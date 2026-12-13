import type { SceneContext } from "@gteki/scene-api";
import * as THREE from "three";
import { expect, it, vi } from "vitest";
import { loadExitOpening } from "./exit-look.ts";

it("retries the deferred Exit 1 lightmap on the next trigger and applies it", async () => {
  vi.stubGlobal("document", {
    createElement: () => ({ getContext: () => ({ fillRect() {}, fillText() {} }) }),
  });
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  try {
    const geometry = new THREE.PlaneGeometry();
    geometry.setAttribute("uv1", geometry.getAttribute("uv"));
    const material = new THREE.MeshStandardMaterial();
    const scene = new THREE.Group();
    scene.add(new THREE.Mesh(geometry, material));

    const image = { width: 1, height: 1 };
    const error = new Error("interrupted lightmap request");
    const loadTexture = vi.fn<SceneContext["loadTexture"]>()
      .mockRejectedValueOnce(error)
      .mockResolvedValueOnce(new THREE.Texture(image));
    const opening = await loadExitOpening({
      loadGlb: async () => ({ scene }),
      loadTexture,
    } as unknown as SceneContext, "day", true);

    opening.prepareLightMap!();
    await vi.waitFor(() => expect(warn).toHaveBeenCalledWith("[shinjuku] Exit 1 lightmap load failed", error));
    expect(loadTexture).toHaveBeenCalledTimes(1);

    opening.prepareLightMap!();
    expect(loadTexture).toHaveBeenCalledTimes(2);
    await vi.waitFor(() => expect(material.lightMap?.image).toBe(image));
    opening.dispose();
  } finally {
    warn.mockRestore();
    vi.unstubAllGlobals();
  }
});
