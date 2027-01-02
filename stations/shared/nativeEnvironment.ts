// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
/** Native WebGPU renderer resources shared by station scenes: PMREM environments, sign limits and submit ordering. */
import type * as THREE from "three";
import { PMREMGenerator, type RenderTarget, type Renderer } from "three/webgpu";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";

/** The device surface three's WebGPUBackend keeps once the renderer has initialised. */
export interface NativeGpuDevice {
  limits: { maxTextureDimension2D: number };
  queue: { onSubmittedWorkDone(): Promise<void> };
}

export interface NativeGpuBackend {
  isWebGPUBackend: true;
  device: NativeGpuDevice;
}

export type NativeRenderer = Renderer & { backend: Renderer["backend"] & NativeGpuBackend };

export interface NativeSignLimits {
  anisotropy: number;
  maxTextureDimension2D: number;
}

/**
 * The one boundary from `SceneContext.renderer` (still typed WebGLRenderer until the host migrates) to the
 * native three/webgpu Renderer. Null for a headless host or any WebGL renderer: callers have no WebGL path.
 */
export function nativeRenderer(renderer: THREE.WebGLRenderer | undefined): NativeRenderer | null {
  const candidate = renderer as unknown as { backend?: { isWebGPUBackend?: unknown; device?: NativeGpuDevice | null } } | undefined;
  const backend = candidate?.backend;
  if (backend?.isWebGPUBackend !== true || !backend.device) return null;
  return candidate as unknown as NativeRenderer;
}

/** Render a scene's PMREM environment with the native WebGPU generator. The caller disposes the target. */
export function nativeEnvironment(renderer: NativeRenderer, scene: THREE.Scene, sigma: number): RenderTarget {
  const pmrem = new PMREMGenerator(renderer);
  const target = pmrem.fromScene(scene, sigma);
  pmrem.dispose();
  return target;
}

/** A neutral room for metal to reflect, rendered with the native PMREM generator. The caller disposes the target. */
export function nativeRoomEnvironment(renderer: NativeRenderer): RenderTarget {
  const room = new RoomEnvironment();
  try {
    return nativeEnvironment(renderer, room, 0.04);
  } finally {
    room.dispose();
  }
}

/** Anisotropy and the largest texture side the native backend supports (maxTextureDimension2D). */
export function nativeSignLimits(renderer: NativeRenderer): NativeSignLimits {
  return {
    anisotropy: renderer.getMaxAnisotropy(),
    maxTextureDimension2D: renderer.backend.device.limits.maxTextureDimension2D,
  };
}

/** Resolves once the device has finished all work submitted so far, without blocking the main thread. */
export function submittedWorkDone(renderer: NativeRenderer): Promise<void> {
  return renderer.backend.device.queue.onSubmittedWorkDone();
}
