import { describe, expect, it, vi } from "vitest";
import { readNativePixels, unpackNativeReadback } from "./nativeRead.ts";

describe("native WebGPU readback", () => {
  it("unpacks padded WebGPU rows bottom-up like WebGL readPixels", () => {
    const width = 65, height = 3, stride = 512;
    const row = (value: number) => Uint8Array.from({ length: width * 4 }, (_, i) => (value + i) & 0xff);
    // WebGPU rows are top-down and each row is padded to 256 bytes; the last row ends after its pixels.
    const raw = new Uint8Array((height - 1) * stride + width * 4).fill(0xee);
    for (let y = 0; y < height; y++) raw.set(row(y + 1), y * stride);
    const pixels = unpackNativeReadback(raw, width, height);
    expect(pixels).toHaveLength(width * height * 4);
    expect(Array.from(pixels.slice(0, 8))).toEqual(Array.from(row(3).slice(0, 8)));
    expect(Array.from(pixels.slice(width * 4, width * 4 + 8))).toEqual(Array.from(row(2).slice(0, 8)));
    expect(Array.from(pixels.slice(width * 8, width * 8 + 8))).toEqual(Array.from(row(1).slice(0, 8)));
  });

  it("reads the requested region asynchronously and flips exact 256-byte rows", async () => {
    const width = 64, height = 2, stride = 256;
    const raw = new Uint8Array(height * stride);
    raw.set([255, 0, 0, 255, 0, 255, 0, 255], 0);
    raw.set([0, 0, 255, 255, 255, 255, 255, 255], stride);
    const readRenderTargetPixelsAsync = vi.fn(async () => raw);
    const target = { width, height } as unknown as Parameters<typeof readNativePixels>[1];
    const renderer = { readRenderTargetPixelsAsync } as unknown as Parameters<typeof readNativePixels>[0];
    const pixels = await readNativePixels(renderer, target, 4, 1, width, height);
    expect(readRenderTargetPixelsAsync).toHaveBeenCalledWith(target, 4, 1, width, height);
    expect(Array.from(pixels.slice(0, 8))).toEqual([0, 0, 255, 255, 255, 255, 255, 255]);
    expect(Array.from(pixels.slice(width * 4, width * 4 + 8))).toEqual([255, 0, 0, 255, 0, 255, 0, 255]);
  });
});
