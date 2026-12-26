// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors

// Reads text with Apple Vision, on this Mac only. floor-ocr-vision.ts starts it as `swift floor-ocr-vision.swift` and writes
// one or more images to stdin. Each is a frame: width, height and the number of regions to read, then the left, top, width and
// height of every region, all in pixels and as four bytes, little endian. The opaque pixels follow, four bytes each (red,
// green, blue, unused), rows from the top. The input may end only after a whole frame. This answers every frame before it
// reads the next one: the length of the JSON in four bytes, little endian, then the JSON. A box is [x, y, width, height] as
// Vision gives it: shares of its region, from the bottom left corner.

import Foundation
import Vision

struct Engine: Encodable { let name: String, revision: Int, languages: [String], os: String }
struct Line: Encodable { let text: String, confidence: Float, box: [Double] }
struct Reading: Encodable { let engine: Engine, regions: [[Line]] }
struct Frame { let width: Int, height: Int, regions: [Int], image: CGImage }

func fail(_ reason: String) -> Never {
  FileHandle.standardError.write(Data((reason + "\n").utf8))
  exit(1)
}

/// The next `count` bytes, or fewer if the input ends before.
func take(_ count: Int) -> Data {
  var data = Data(count: count), filled = 0
  data.withUnsafeMutableBytes { bytes in
    while filled < count {
      let got = read(STDIN_FILENO, bytes.baseAddress! + filled, count - filled)
      if got < 0 && errno == EINTR { continue }
      if got <= 0 { break }
      filled += got
    }
  }
  return data.prefix(filled)
}
func integers(_ data: Data) -> [Int] {
  data.withUnsafeBytes { bytes in stride(from: 0, to: bytes.count - 3, by: 4).map { Int(UInt32(littleEndian: bytes.loadUnaligned(fromByteOffset: $0, as: UInt32.self))) } }
}

/// The next image and its regions, or nil after the last one.
func nextFrame() -> Frame? {
  let head = take(12)
  if head.isEmpty { return nil }
  guard head.count == 12 else { fail("The input ended inside a frame") }
  let sizes = integers(head), (width, height, count) = (sizes[0], sizes[1], sizes[2])
  // One read takes at most Int32.max bytes.
  guard width > 0, height > 0, width <= Int(Int32.max) / 4 / height, count <= 1 << 16 else { fail("There is no image of \(width) x \(height) with \(count) regions") }
  let regions = take(16 * count), pixels = take(4 * width * height)
  guard regions.count == 16 * count, pixels.count == 4 * width * height else { fail("The input ended inside a frame of \(width) x \(height)") }
  guard let provider = CGDataProvider(data: pixels as CFData),
        let image = CGImage(width: width, height: height, bitsPerComponent: 8, bitsPerPixel: 32, bytesPerRow: 4 * width,
                            space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.noneSkipLast.rawValue),
                            provider: provider, decode: nil, shouldInterpolate: false, intent: .defaultIntent)
  else { fail("The pixels do not make an image of \(width) x \(height)") }
  return Frame(width: width, height: height, regions: integers(regions), image: image)
}

let revision = VNRecognizeTextRequestRevision3, languages = ["ja-JP", "en-US"]
do {
  guard VNRecognizeTextRequest.supportedRevisions.contains(revision) else { fail("This macOS has no text recognition revision \(revision)") }
  let request = VNRecognizeTextRequest()
  request.revision = revision
  request.recognitionLevel = .accurate
  let missing = Set(languages).subtracting(try request.supportedRecognitionLanguages())
  guard missing.isEmpty else { fail("This macOS cannot read \(missing.sorted().joined(separator: " or "))") }
  request.recognitionLanguages = languages
  let engine = Engine(name: "Apple Vision VNRecognizeTextRequest, accurate", revision: request.revision, languages: request.recognitionLanguages,
                      os: ProcessInfo.processInfo.operatingSystemVersionString)
  let unit = CGRect(x: 0, y: 0, width: 1, height: 1)

  // The pool frees the pixels of each image, and what Vision made of them, before the next one.
  while try autoreleasepool(invoking: {
    guard let frame = nextFrame() else { return false }
    let (width, height, numbers) = (frame.width, frame.height, frame.regions)
    // The pixels are upright as they are. Orientation notes in the file play no part.
    let handler = VNImageRequestHandler(cgImage: frame.image, orientation: .up)
    let regions = try stride(from: 0, to: numbers.count, by: 4).map { at in
      let (left, top, w, h) = (numbers[at], numbers[at + 1], numbers[at + 2], numbers[at + 3])
      request.regionOfInterest = CGRect(x: Double(left) / Double(width), y: Double(height - top - h) / Double(height),
                                        width: Double(w) / Double(width), height: Double(h) / Double(height)).intersection(unit)
      try handler.perform([request])
      return (request.results ?? []).compactMap { found in
        found.topCandidates(1).first.map { best in
          let box = found.boundingBox
          return Line(text: best.string, confidence: best.confidence, box: [box.minX, box.minY, box.width, box.height])
        }
      }
    }
    let json = try JSONEncoder().encode(Reading(engine: engine, regions: regions))
    FileHandle.standardOutput.write(withUnsafeBytes(of: UInt32(json.count).littleEndian) { Data($0) } + json)
    return true
  }) {}
} catch {
  fail("Text recognition failed: \(error.localizedDescription)")
}
