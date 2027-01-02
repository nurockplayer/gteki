// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import * as THREE from "three";
import type { StationScene } from "@gteki/scene-api";
import { expect, it } from "vitest";
import { wireIkebukuroFilmGrade } from "./film-grade-wiring.ts";

function walk(previewNext: boolean, initialExposure: number) {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera();
  const root = new THREE.Group();
  scene.add(root);
  const originalFog = new THREE.Fog(0x1b1915, 25, 180);
  scene.fog = originalFog;
  const renderer = {
    toneMapping: THREE.AgXToneMapping,
    toneMappingExposure: initialExposure,
  } as THREE.WebGLRenderer;
  const station: StationScene = { root, walkable: [], dispose() {} };
  const wired = wireIkebukuroFilmGrade(station, previewNext, ({ x }) =>
    x < 10 ? "concourse" : x < 20 ? "retail" : "plaza");
  const geometry = new THREE.BufferGeometry();
  const material = new THREE.MeshBasicMaterial();
  return (x: number, dt = 1, precompile = false) => {
    wired.approach?.(new THREE.Vector3(x, 0, 0));
    wired.update?.(dt, dt, camera);
    // Three r186 compileAsync calls onBeforeRender without onAfterRender.
    if (precompile) scene.onBeforeRender(renderer, scene, camera, geometry, material, root);
    scene.onBeforeRender(renderer, scene, camera, geometry, material, root);
    const fog = scene.fog;
    const rendered = { fog, exposure: renderer.toneMappingExposure, toneMapping: renderer.toneMapping };
    scene.onAfterRender(renderer, scene, camera, geometry, material, root);
    return { ...rendered, originalFog, restoredFog: scene.fog };
  };
}

it("renders the concourse, retail and plaza moods with a continuous grade and tier parity", () => {
  const desktop = walk(true, 1.265);
  const phone = walk(true, 1.15);
  const concourse = desktop(0);
  expect(concourse.toneMapping).toBe(THREE.ACESFilmicToneMapping);
  expect(concourse.fog).toMatchObject({ isFogExp2: true, density: 0.00175 });
  expect(concourse.exposure).toBeCloseTo(1.272);
  expect(phone(0)).toEqual(concourse);

  const between = desktop(10, 0.25);
  const retail = desktop(10);
  expect(retail.fog).toMatchObject({ isFogExp2: true, density: 0.00325 });
  expect(retail.exposure).toBeCloseTo(1.224);
  expect(between.exposure).toBeGreaterThan(retail.exposure);
  expect(between.exposure).toBeLessThan(concourse.exposure);
  expect(phone(10)).toEqual(retail);

  const plaza = desktop(20);
  expect(plaza.fog).toMatchObject({ isFog: true, near: 55, far: 220 });
  expect(plaza.exposure).toBeCloseTo(1.32);
  expect(phone(20)).toEqual(plaza);
});

it("leaves the host fog, tone mapping and exposure alone without next", () => {
  const result = walk(false, 1.15)(10);
  expect(result.fog).toBe(result.originalFog);
  expect(result.toneMapping).toBe(THREE.AgXToneMapping);
  expect(result.exposure).toBe(1.15);
});

it("keeps WebGPU fog bindings stable across frames and same-kind mood changes", () => {
  const frame = walk(true, 1.265);
  const { fog, originalFog } = frame(0);
  expect(fog).not.toBe(originalFog);
  expect(frame(0).fog).toBe(fog);
  expect(frame(10, 0.25).fog).toBe(fog);
  expect(frame(10).fog).toBe(fog);
  expect(fog).toMatchObject({ density: 0.00325 });
  const plaza = frame(20).fog;
  expect(plaza).not.toBe(fog);
  expect(frame(20).fog).toBe(plaza);
});

it("restores the host fog after a precompile followed by the landing draw", () => {
  const frame = walk(true, 1.265)(0, 0, true);
  expect(frame.restoredFog).toBe(frame.originalFog);
});
