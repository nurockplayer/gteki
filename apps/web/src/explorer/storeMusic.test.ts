// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { musicDisplay } from "./storeMusic.ts";

const cases = [false, true].flatMap(instruments => ([1, -1] as const).map(facing => ({ instruments, facing })));
const build = (instruments: boolean, facing: 1 | -1) => {
  const counter = { x: 12, z: -7, w: 1.1, d: 4, top: 30.95, front: [facing, 0] as const };
  const display = musicDisplay(counter, instruments);
  display.group.updateMatrixWorld(true);
  return { counter, display, meshes: display.group.children as THREE.Mesh<THREE.BufferGeometry, THREE.Material>[] };
};

describe.each(cases)("musicDisplay instruments=$instruments facing=$facing", ({ instruments, facing }) => {
  it("keeps its name and count, in two draw calls under 9000 triangles", () => {
    const { display, meshes } = build(instruments, facing);
    expect(display.group.name).toBe(instruments ? "parco-instruments" : "parco-records");
    expect(display.count).toBe(instruments ? 5 : 9);
    expect(meshes).toHaveLength(2);
    const triangles = meshes.reduce((n, { geometry: g }) => n + (g.index?.count ?? g.getAttribute("position").count) / 3, 0);
    expect(triangles).toBeGreaterThan(4000);
    expect(triangles).toBeLessThan(9000);
  });

  it("stands on the counter between the sign posts and below the fascia, tallest at the back", () => {
    const { counter, display, meshes } = build(instruments, facing);
    const box = new THREE.Box3().setFromObject(display.group, true);
    // Posts start 0.40 m in front of the counter's centre and 1.65 m to each side; the fascia hangs 1.09 m above its top.
    expect(Math.max(box.max.x - counter.x, counter.x - box.min.x)).toBeLessThan(0.39);
    expect(Math.max(box.max.z - counter.z, counter.z - box.min.z)).toBeLessThan(1.62);
    expect(box.min.y).toBeCloseTo(counter.top, 4);
    expect(box.max.y - counter.top).toBeGreaterThan(0.85);
    expect(box.max.y - counter.top).toBeLessThan(1.03);
    const p = new THREE.Vector3();
    let depth = 0, tall = 0;
    for (const mesh of meshes) {
      const position = mesh.geometry.getAttribute("position");
      for (let i = 0; i < position.count; i++) {
        p.fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld);
        if (p.y < counter.top + 0.8) continue;
        depth += (p.x - counter.x) * facing; tall++;
      }
    }
    expect(depth / tall).toBeLessThan(-0.01);
  });

  it("has unit normals that agree with the visible side of every triangle", () => {
    const corner = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()] as const;
    const normal = new THREE.Vector3(), sum = new THREE.Vector3();
    let bad = 0;
    for (const { geometry } of build(instruments, facing).meshes) {
      const position = geometry.getAttribute("position"), normals = geometry.getAttribute("normal");
      for (let i = 0; i < position.count; i += 3) {
        sum.set(0, 0, 0);
        corner.forEach((c, j) => {
          c.fromBufferAttribute(position, i + j);
          normal.fromBufferAttribute(normals, i + j);
          if (!(Math.abs(normal.length() - 1) < 1e-3)) bad++;
          sum.add(normal);
        });
        const face = corner[1].sub(corner[0]).cross(corner[2].sub(corner[0]));
        if (!(face.length() < 1e-9 || face.dot(sum) > 0)) bad++;
      }
    }
    expect(bad).toBe(0);
  });

  it("leaves the scene and frees both meshes on dispose", () => {
    const { display, meshes } = build(instruments, facing);
    let freed = 0;
    for (const { geometry, material } of meshes) {
      geometry.addEventListener("dispose", () => freed++);
      material.addEventListener("dispose", () => freed++);
    }
    const scene = new THREE.Scene().add(display.group);
    display.dispose();
    expect(scene.children).toHaveLength(0);
    expect(freed).toBe(4);
  });
});
