// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors

// Reads text with Apple Vision, on this Mac only. floor-ocr-vision.ts starts it as `swift floor-ocr-vision.swift <width> <height>`
// followed by the left, top, width and height of every region to read, all in pixels. It writes the opaque pixels to stdin,
// four bytes each (red, green, blue, unused), rows from the top. This prints JSON. A box is [x, y, width, height] as Vision
// gives it: shares of its region, from the bottom left corner.

import Foundation
import Vision

struct Engine: Encodable { let name: String, revision: Int, languages: [String], os: String }
struct Line: Encodable { let text: String, confidence: Float, box: [Double] }
struct Reading: Encodable { let engine: Engine, regions: [[Line]] }

func fail(_ reason: String) -> Never {
  FileHandle.standardError.write(Data((reason + "\n").utf8))
  exit(1)
}

let revision = VNRecognizeTextRequestRevision3, languages = ["ja-JP", "en-US"]
let numbers = CommandLine.arguments.dropFirst().compactMap { Int($0) }, width = numbers[0], height = numbers[1]
let pixels = FileHandle.standardInput.readDataToEndOfFile()
guard pixels.count == 4 * width * height,
      let provider = CGDataProvider(data: pixels as CFData),
      let image = CGImage(width: width, height: height, bitsPerComponent: 8, bitsPerPixel: 32, bytesPerRow: 4 * width,
                          space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.noneSkipLast.rawValue),
                          provider: provider, decode: nil, shouldInterpolate: false, intent: .defaultIntent)
else { fail("The pixels do not make an image of \(width) x \(height)") }

do {
  guard VNRecognizeTextRequest.supportedRevisions.contains(revision) else { fail("This macOS has no text recognition revision \(revision)") }
  let request = VNRecognizeTextRequest()
  request.revision = revision
  request.recognitionLevel = .accurate
  let missing = Set(languages).subtracting(try request.supportedRecognitionLanguages())
  guard missing.isEmpty else { fail("This macOS cannot read \(missing.sorted().joined(separator: " or "))") }
  request.recognitionLanguages = languages
  // The pixels are upright as they are. Orientation notes in the file play no part.
  let handler = VNImageRequestHandler(cgImage: image, orientation: .up), unit = CGRect(x: 0, y: 0, width: 1, height: 1)
  let regions = try stride(from: 2, to: numbers.count, by: 4).map { at in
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
  let engine = Engine(name: "Apple Vision VNRecognizeTextRequest, accurate", revision: request.revision, languages: request.recognitionLanguages,
                      os: ProcessInfo.processInfo.operatingSystemVersionString)
  FileHandle.standardOutput.write(try JSONEncoder().encode(Reading(engine: engine, regions: regions)))
} catch {
  fail("Text recognition failed: \(error.localizedDescription)")
}
