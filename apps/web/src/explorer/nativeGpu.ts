/**
 * Shared synchronous WebGPU renderer factory. There is no WebGL fallback:
 * when WebGPU cannot initialize, `.init()` rejects and the caller reports it.
 */
import { Renderer, StandardNodeLibrary, WebGPUBackend } from "three/webgpu";

export interface NativeRendererOptions {
  antialias?: boolean;
  powerPreference?: "high-performance" | "low-power";
  canvas?: HTMLCanvasElement;
}

export interface NativeRenderer extends Renderer {
  readonly isWebGPURenderer: true;
  library: StandardNodeLibrary;
}

class NativeGpuRenderer extends Renderer {
  readonly isWebGPURenderer = true as const;
  override library = new StandardNodeLibrary();

  constructor(options: NativeRendererOptions) {
    super(new WebGPUBackend(options), options);
  }
}

export function createNativeRenderer(options: NativeRendererOptions = {}): NativeRenderer {
  return new NativeGpuRenderer(options);
}
