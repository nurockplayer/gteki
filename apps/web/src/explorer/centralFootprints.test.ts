// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { expect, it, vi } from "vitest";
import * as THREE from "three";
import { CentralTrail } from "../ui/centralTrail.ts";
import { centralFootprints } from "./centralFootprints.ts";

it("points down the ground already walked, bounds the batch and removes it on exit", () => {
  const scene = new THREE.Scene(), trail = new CentralTrail(), marks = centralFootprints(scene);
  const foot = { x: 0, y: 5, z: 27.91, floorId: "b1", stepIndex: 0, zKnown: true };
  const mesh = scene.children[0] as THREE.InstancedMesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  expect(mesh.visible).toBe(false);
  for (let i = 2; i < 102; i++) trail.update({ ...foot, x: i / 5 }, foot, i / 5, true);
  marks.update(trail);
  expect(mesh.visible).toBe(true);
  expect(mesh.count).toBe(40);
  expect(mesh.material.depthWrite).toBe(false);
  expect(mesh.material.depthTest).toBe(true);
  const mat = new THREE.Matrix4();
  for (let i = 0; i < mesh.count; i++) {
    mesh.getMatrixAt(i, mat);
    const p = new THREE.Vector3().setFromMatrixPosition(mat);
    expect(p.x).toBeCloseTo(trail.sample(-1 - 2 * i)!.x);
    expect(p.y).toBeCloseTo(27.945);
    expect(p.z).toBe(-5);
    expect(new THREE.Vector3(0, 0, -1).transformDirection(mat).x).toBeCloseTo(-1);
  }
  trail.clear();
  marks.update(trail);
  expect(mesh.visible).toBe(false);
  const dispose = [mesh, mesh.geometry, mesh.material].map(o => vi.spyOn(o, "dispose"));
  marks.dispose();
  expect(scene.children).toHaveLength(0);
  for (const fn of dispose) expect(fn).toHaveBeenCalledOnce();
});
