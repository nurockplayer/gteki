import type { Renderer, RenderTarget } from "three/webgpu";

/** Bytes per row in a native WebGPU RGBA8 readback: every row is padded to a 256-byte boundary. */
export function nativeReadbackStride(width: number): number {
  return Math.ceil((width * 4) / 256) * 256;
}

/**
 * Convert a native WebGPU RGBA8 readback (`Renderer.readRenderTargetPixelsAsync`) into tightly packed
 * RGBA rows in WebGL `readPixels` orientation: row tails are dropped and top-down rows are flipped bottom-up.
 */
export function unpackNativeReadback(raw: ArrayBufferView, width: number, height: number): Uint8Array {
  const rowBytes = width * 4, stride = nativeReadbackStride(width);
  const source = new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength);
  const pixels = new Uint8Array(rowBytes * height);
  for (let y = 0; y < height; y++) pixels.set(source.subarray(y * stride, y * stride + rowBytes), (height - 1 - y) * rowBytes);
  return pixels;
}

/** Read an RGBA8 render target region through native WebGPU readback, returned bottom-up like WebGL readPixels. */
export async function readNativePixels(renderer: Renderer, target: RenderTarget, x: number, y: number, width: number, height: number): Promise<Uint8Array> {
  return unpackNativeReadback(await renderer.readRenderTargetPixelsAsync(target, x, y, width, height), width, height);
}
