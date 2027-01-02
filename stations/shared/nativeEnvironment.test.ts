// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { describe, expect, it, vi } from "vitest";
import * as THREE from "three";
import { PMREMGenerator, RenderTarget } from "three/webgpu";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { nativeEnvironment, nativeRenderer, nativeRoomEnvironment, nativeSignLimits, submittedWorkDone } from "./nativeEnvironment.ts";

/** A native WebGPU backend mock: device limits/queue plus a getContext that fails if anything asks for WebGL. */
function nativeMock() {
  const getContext = vi.fn(() => { throw new Error("WebGL context requested"); });
  const capabilities = { getMaxAnisotropy: vi.fn(() => 8), maxTextureSize: 4096 };
  const device = {
    limits: { maxTextureDimension2D: 8192 },
    queue: { onSubmittedWorkDone: vi.fn(() => Promise.resolve()) },
  };
  const renderer = {
    backend: { isWebGPUBackend: true, device },
    getMaxAnisotropy: () => 16,
    getContext,
    capabilities,
  };
  return { renderer, device, getContext, capabilities };
}

describe("nativeRenderer boundary", () => {
  it("narrows a WebGPU backend renderer without requesting a WebGL context", () => {
    const { renderer, getContext, capabilities } = nativeMock();
    expect(nativeRenderer(renderer as never)).toBe(renderer);
    expect(getContext).not.toHaveBeenCalled();
    expect(capabilities.getMaxAnisotropy).not.toHaveBeenCalled();
  });

  it("returns null with no renderer or a WebGL-shaped one, reading no WebGL capabilities or context", () => {
    expect(nativeRenderer(undefined)).toBeNull();
    const getContext = vi.fn(() => { throw new Error("WebGL context requested"); });
    const capabilities = { getMaxAnisotropy: vi.fn(() => 8), maxTextureSize: 4096 };
    expect(nativeRenderer({ capabilities, getContext } as never)).toBeNull();
    expect(getContext).not.toHaveBeenCalled();
    expect(capabilities.getMaxAnisotropy).not.toHaveBeenCalled();
  });
});

describe("native PMREM environments", () => {
  it("generates a scene environment with three/webgpu PMREMGenerator into a RenderTarget, then disposes the generator", () => {
    const { renderer, getContext } = nativeMock();
    const target = new RenderTarget(1, 1);
    const fromScene = vi.spyOn(PMREMGenerator.prototype, "fromScene").mockReturnValue(target);
    const dispose = vi.spyOn(PMREMGenerator.prototype, "dispose").mockImplementation(() => {});
    const scene = new THREE.Scene();
    try {
      expect(nativeEnvironment(renderer as never, scene, 0.02)).toBe(target);
      expect(fromScene).toHaveBeenCalledTimes(1);
      expect(fromScene.mock.contexts[0]).toBeInstanceOf(PMREMGenerator);
      expect((fromScene.mock.contexts[0] as unknown as { _renderer: unknown })._renderer).toBe(renderer);
      expect(fromScene.mock.calls[0]!.slice(0, 2)).toEqual([scene, 0.02]);
      expect(dispose).toHaveBeenCalledTimes(1);
      expect(getContext).not.toHaveBeenCalled();
    } finally {
      fromScene.mockRestore();
      dispose.mockRestore();
    }
  });

  it("builds the room environment through the same native generator and disposes the room", () => {
    const { renderer, getContext } = nativeMock();
    const target = new RenderTarget(1, 1);
    const fromScene = vi.spyOn(PMREMGenerator.prototype, "fromScene").mockReturnValue(target);
    const dispose = vi.spyOn(PMREMGenerator.prototype, "dispose").mockImplementation(() => {});
    const roomDispose = vi.spyOn(RoomEnvironment.prototype, "dispose");
    try {
      expect(nativeRoomEnvironment(renderer as never)).toBe(target);
      expect(fromScene).toHaveBeenCalledTimes(1);
      expect(fromScene.mock.contexts[0]).toBeInstanceOf(PMREMGenerator);
      expect((fromScene.mock.contexts[0] as unknown as { _renderer: unknown })._renderer).toBe(renderer);
      expect(fromScene.mock.calls[0]![0]).toBeInstanceOf(RoomEnvironment);
      expect(fromScene.mock.calls[0]![1]).toBe(0.04);
      expect(roomDispose).toHaveBeenCalledTimes(1);
      expect(dispose).toHaveBeenCalledTimes(1);
      expect(getContext).not.toHaveBeenCalled();
    } finally {
      fromScene.mockRestore();
      dispose.mockRestore();
      roomDispose.mockRestore();
    }
  });
});

describe("native sign limits and submit ordering", () => {
  it("reads anisotropy from the native renderer and maxTextureDimension2D from the device limits", () => {
    const { renderer, getContext, capabilities } = nativeMock();
    expect(nativeSignLimits(renderer as never)).toEqual({ anisotropy: 16, maxTextureDimension2D: 8192 });
    expect(getContext).not.toHaveBeenCalled();
    expect(capabilities.getMaxAnisotropy).not.toHaveBeenCalled();
  });

  it("awaits device.queue.onSubmittedWorkDone without blocking", async () => {
    const { renderer, device } = nativeMock();
    await expect(submittedWorkDone(renderer as never)).resolves.toBeUndefined();
    expect(device.queue.onSubmittedWorkDone).toHaveBeenCalledTimes(1);
  });
});
