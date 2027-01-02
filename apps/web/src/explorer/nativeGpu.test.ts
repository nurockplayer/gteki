// @vitest-environment jsdom
import { expect, it, vi } from "vitest";
import { StandardNodeLibrary, WebGPUBackend } from "three/webgpu";
import { createNativeRenderer } from "./nativeGpu.ts";

it("creates a synchronous native WebGPU renderer without any WebGL fallback", () => {
  const canvas = document.createElement("canvas");
  const renderer = createNativeRenderer({ antialias: true, powerPreference: "low-power", canvas });
  expect(renderer.isWebGPURenderer).toBe(true);
  expect(renderer.library).toBeInstanceOf(StandardNodeLibrary);
  expect(renderer.backend).toBeInstanceOf(WebGPUBackend);
  expect((renderer.backend as { isWebGLBackend?: boolean }).isWebGLBackend).toBeUndefined();
  expect(renderer.domElement).toBe(canvas);
  const parameters = (renderer.backend as unknown as { parameters: { antialias?: boolean; powerPreference?: string; canvas?: unknown } }).parameters;
  expect(parameters.antialias).toBe(true);
  expect(parameters.powerPreference).toBe("low-power");
  expect(parameters.canvas).toBe(canvas);
});

it("rejects init without a WebGPU adapter and never requests a WebGL context", async () => {
  const canvas = document.createElement("canvas");
  const getContext = vi.spyOn(canvas, "getContext");
  const renderer = createNativeRenderer({ antialias: true, powerPreference: "high-performance", canvas });
  await expect(renderer.init()).rejects.toThrow();
  const requested = getContext.mock.calls.map(([type]) => String(type));
  expect(requested).not.toContain("webgl");
  expect(requested).not.toContain("webgl2");
  expect(renderer.backend).toBeInstanceOf(WebGPUBackend);
  expect((renderer.backend as { isWebGLBackend?: boolean }).isWebGLBackend).toBeUndefined();
});

it("passes the power preference to the WebGPU adapter request", async () => {
  const requestAdapter = vi.fn(async (_options?: { powerPreference?: string }) => null);
  Object.defineProperty(navigator, "gpu", { value: { requestAdapter }, configurable: true });
  try {
    const renderer = createNativeRenderer({ antialias: true, powerPreference: "high-performance", canvas: document.createElement("canvas") });
    await expect(renderer.init()).rejects.toThrow(/Unable to create WebGPU adapter/);
    expect(requestAdapter).toHaveBeenCalledOnce();
    expect(requestAdapter.mock.calls[0]![0]).toMatchObject({ powerPreference: "high-performance" });
  } finally {
    Reflect.deleteProperty(navigator, "gpu");
  }
});
