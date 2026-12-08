// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import * as THREE from "three";
import { expect, it, vi } from "vitest";
import { REFLECTION_PROBE_PALETTES } from "../../shared/reflection-probes.ts";
import { loadShinjukuBundle } from "../data/bundle.ts";
import { assembleScene } from "../gteki/scene.ts";
import { withCanvasStub } from "./helpers/scene-digest.ts";

const renderer = {} as THREE.WebGLRenderer;
const { bundle } = loadShinjukuBundle();

function build(search: string) {
  const captures: { target: THREE.WebGLRenderTarget; dispose: ReturnType<typeof vi.fn>; fixture?: THREE.Color }[] = [];
  class PMREMGenerator {
    fromScene(scene: THREE.Scene) {
      const target = new THREE.WebGLRenderTarget(768, 1024);
      const dispose = vi.fn();
      target.addEventListener("dispose", dispose);
      const card = scene.children[1] as THREE.Mesh | undefined;
      const fixture = card?.material instanceof THREE.MeshBasicMaterial ? card.material.color.clone() : undefined;
      captures.push({ target, dispose, fixture });
      return target;
    }
    dispose() {}
  }
  const previewNext = new URLSearchParams(search).get("next") === "1";
  const scene = withCanvasStub(() => assembleScene({
    THREE: { ...THREE, PMREMGenerator } as unknown as typeof THREE,
    renderer, bundle, quality: "low", previewNext,
    enuToRenderer: ({ x, y, z }) => [x, z, -y],
  } as Parameters<typeof assembleScene>[0]));
  return { scene, captures };
}

function materialOn(root: THREE.Object3D, name: string): THREE.MeshStandardMaterial {
  let result: THREE.MeshStandardMaterial | undefined;
  root.traverse((object) => {
    if (object instanceof THREE.Mesh && object.material instanceof THREE.MeshStandardMaterial &&
        object.material.name === name) result ??= object.material;
  });
  expect(result, name).toBeDefined();
  return result!;
}

function compile(material: THREE.MeshStandardMaterial) {
  const shader = { ...THREE.ShaderLib.standard, uniforms: {} as Record<string, THREE.IUniform> };
  material.onBeforeCompile(shader as Parameters<typeof material.onBeforeCompile>[0], renderer);
  return shader;
}

it("adds bounded zoned specular light to preview finishes and releases both PMREMs on teardown", () => {
  const { scene, captures } = build("?next=1");
  try {
    expect(captures).toHaveLength(3);
    const [room, concourse, platform] = captures;
    for (const [capture, palette] of [
      [concourse!, REFLECTION_PROBE_PALETTES["concourse-cool"]],
      [platform!, REFLECTION_PROBE_PALETTES["platform-deep"]],
    ] as const) {
      expect(capture.fixture).toEqual(new THREE.Color(palette.fixture).multiplyScalar(palette.radiance));
      expect(capture.dispose).not.toHaveBeenCalled();
    }
    const b1 = scene.root.getObjectByName("level-B1")!;
    for (const material of [
      materialOn(b1, "mat.floor"),
      materialOn(scene.root.getObjectByName("level-B6")!, "mat.floorPlatform"),
      materialOn(scene.root, "mat.steel"),
      materialOn(scene.root, "mat.escStep"),
    ]) {
      expect(material.envMap).toBe(room!.target.texture);
      expect(material.envMapIntensity).toBe(0.55);
      const { uniforms, fragmentShader } = compile(material);
      expect(uniforms.shinjukuConcourseMap!.value).toBe(concourse!.target.texture);
      expect(uniforms.shinjukuPlatformMap!.value).toBe(platform!.target.texture);
      expect(uniforms.shinjukuProbeIntensity!.value).toBeGreaterThan(0);
      expect(uniforms.shinjukuProbeIntensity!.value).toBeLessThanOrEqual(0.35);
      expect(fragmentShader).toContain("radiance += shinjukuProbeRadiance");
    }
    for (const name of ["mat.wall", "mat.ceiling"]) {
      const material = materialOn(b1, name);
      expect(material.envMap).toBe(room!.target.texture);
      expect(material.envMapIntensity).toBe(0.55);
      expect(compile(material).uniforms).not.toHaveProperty("shinjukuProbeIntensity");
    }
  } finally {
    scene.dispose();
  }
  for (const { dispose } of captures) expect(dispose).toHaveBeenCalledOnce();
}, 60_000);

it("keeps the flag-off materials on the existing room response and allocates no zone probes", () => {
  const { scene, captures } = build("");
  try {
    expect(captures).toHaveLength(1);
    for (const [name, roughness] of [
      ["mat.floor", 0.72], ["mat.floorPlatform", 0.82], ["mat.steel", 0.58], ["mat.escStep", 0.51],
      ["mat.wall", 0.76], ["mat.ceiling", 0.96],
    ] as const) {
      const material = materialOn(scene.root, name);
      expect(material.envMap).toBe(captures[0]!.target.texture);
      expect(material.envMapIntensity).toBe(0.55);
      expect(material.roughness).toBe(roughness);
      expect(compile(material).uniforms).not.toHaveProperty("shinjukuProbeIntensity");
    }
  } finally {
    scene.dispose();
  }
}, 60_000);
