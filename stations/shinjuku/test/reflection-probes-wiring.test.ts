// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import * as THREE from "three";
import { expect, it, vi } from "vitest";
import { loadShinjukuBundle } from "../data/bundle.ts";
import { assembleScene } from "../gteki/scene.ts";
import { withCanvasStub } from "./helpers/scene-digest.ts";

const { bundle } = loadShinjukuBundle();

function build(search: string, quality: "low" | "high") {
  const captures: THREE.WebGLRenderTarget[] = [];
  class PMREMGenerator {
    fromScene() {
      const target = new THREE.WebGLRenderTarget(192, 256);
      target.texture.mapping = THREE.CubeUVReflectionMapping;
      captures.push(target);
      return target;
    }
    dispose() {}
  }
  const scene = withCanvasStub(() => assembleScene({
    THREE: { ...THREE, PMREMGenerator } as unknown as typeof THREE,
    renderer: {} as THREE.WebGLRenderer,
    bundle,
    quality,
    previewNext: new URLSearchParams(search).get("next") === "1",
    enuToRenderer: ({ x, y, z }) => [x, z, -y],
  } as Parameters<typeof assembleScene>[0]));
  return { scene, captures };
}

function finish(root: THREE.Object3D, name: string) {
  let result: THREE.MeshStandardMaterial | undefined;
  root.traverse((object) => {
    if (object instanceof THREE.Mesh && object.material instanceof THREE.MeshStandardMaterial &&
        object.material.name === name) result ??= object.material;
  });
  expect(result, name).toBeDefined();
  return result!;
}

it("attaches bright B1 and escalator probes with matching finishes on phone and desktop and disposes them", () => {
  const finishes = (["high", "low"] as const).map((quality) => {
    const { scene, captures } = build("?next=1", quality);
    const released = captures.map((target) => {
      const listener = vi.fn();
      target.addEventListener("dispose", listener);
      return listener;
    });
    try {
      expect(captures).toHaveLength(3);
      const floor = finish(scene.root.getObjectByName("level-B1")!, "mat.floor");
      const treads = finish(scene.root, "mat.escStep");
      const sharedSteel = finish(scene.root, "mat.steel");
      const trim = finish(scene.root, "mat.escSteel");
      const releaseTrim = vi.fn();
      trim.addEventListener("dispose", releaseTrim);
      released.push(releaseTrim);
      expect(treads.envMap).toBe(captures[0]!.texture);
      expect([treads.roughness, treads.metalness, treads.envMapIntensity]).toEqual([0.51, 0.3, 0.55]);
      expect(sharedSteel.envMap).toBe(captures[0]!.texture);
      expect([sharedSteel.roughness, sharedSteel.metalness, sharedSteel.envMapIntensity]).toEqual([0.58, 0.6, 0.55]);
      expect(floor.envMap).toBe(captures[1]!.texture);
      expect(floor.roughness).toBeGreaterThanOrEqual(0.26);
      expect(floor.roughness).toBeLessThanOrEqual(0.34);
      expect(floor.envMapIntensity).toBeGreaterThanOrEqual(1.15);
      expect(floor.envMapIntensity).toBeLessThanOrEqual(1.35);
      expect(trim.envMap).toBe(captures[2]!.texture);
      expect(trim.roughness).toBeGreaterThanOrEqual(0.20);
      expect(trim.roughness).toBeLessThanOrEqual(0.26);
      expect(trim.metalness).toBeGreaterThanOrEqual(0.82);
      expect(trim.metalness).toBeLessThanOrEqual(0.88);
      expect(trim.envMapIntensity).toBeGreaterThanOrEqual(1.35);
      expect(trim.envMapIntensity).toBeLessThanOrEqual(1.50);
      return [floor, treads, trim].map(({ color, roughness, metalness, envMapIntensity }) =>
        [color.getHex(), roughness, metalness, envMapIntensity]);
    } finally {
      scene.dispose();
      for (const listener of released) expect(listener).toHaveBeenCalledOnce();
    }
  });
  expect(finishes[0]).toEqual(finishes[1]);
}, 60_000);

it("keeps flag-off surfaces on the existing room environment and allocates no probes", () => {
  const { scene, captures } = build("", "low");
  try {
    expect(captures).toHaveLength(1);
    const floor = finish(scene.root.getObjectByName("level-B1")!, "mat.floor");
    const deck = finish(scene.root, "mat.escStep");
    const steel = finish(scene.root, "mat.steel");
    for (const material of [floor, deck, steel]) {
      expect(material.envMap).toBe(captures[0]!.texture);
      expect(material.envMapIntensity).toBe(0.55);
    }
    expect([floor.roughness, deck.roughness, steel.roughness]).toEqual([0.72, 0.51, 0.58]);
    expect([floor.metalness, deck.metalness, steel.metalness]).toEqual([0, 0.3, 0.6]);
  } finally {
    scene.dispose();
  }
}, 60_000);
