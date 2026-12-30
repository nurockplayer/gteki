// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { buildMarunouchiRideCabin, MARUNOUCHI_PASSENGERS } from "./marunouchiRideCabin.ts";
import { frameRideCamera, RIDE_EYE } from "./railRideScene.ts";

const meshes = (scene: THREE.Scene) => {
  const found: THREE.Mesh[] = [];
  scene.traverse(o => { if (o instanceof THREE.Mesh) found.push(o); });
  return found;
};
/** Rays straight across one side wall, from inside the car to beyond the wall thickness. */
const solidsOf = (cabin: THREE.Scene) => meshes(cabin).filter(m => !(m.material as THREE.Material).transparent);
const across = (solids: THREE.Mesh[], side: number, z: number, y: number) => {
  const from = new THREE.Vector3(side * 1.0, y, z), to = new THREE.Vector3(side * 1.6, y, z);
  const span = to.clone().sub(from);
  return new THREE.Raycaster(from, span.clone().normalize(), 0.01, span.length()).intersectObjects(solids, false).length;
};
/**
 * The triangles of every solid that reach the ray corridor across one doorway, baked at the current door pose.
 * Same geometry as the scene, just prefiltered so the doorway sweep stays fast on a loaded host.
 */
const doorZone = (cabin: THREE.Scene, side: number, centre: number): THREE.Mesh => {
  cabin.updateMatrixWorld(true);
  const x0 = side > 0 ? 0.9 : -1.6, x1 = side > 0 ? 1.6 : -0.9;
  const z0 = centre - 0.95, z1 = centre + 0.95;
  const out: number[] = [];
  const tri: THREE.Vector3[] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  for (const mesh of solidsOf(cabin)) {
    const pos = mesh.geometry.getAttribute("position"), idx = mesh.geometry.index;
    const count = idx ? idx.count : pos.count;
    for (let i = 0; i + 2 < count; i += 3) {
      let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
      for (let k = 0; k < 3; k++) {
        const at = idx ? idx.getX(i + k) : i + k;
        const p = tri[k]!.fromBufferAttribute(pos, at).applyMatrix4(mesh.matrixWorld);
        minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
        minZ = Math.min(minZ, p.z); maxZ = Math.max(maxZ, p.z);
      }
      if (maxX < x0 || minX > x1 || maxZ < z0 || minZ > z1) continue;
      for (const p of tri) out.push(p.x, p.y, p.z);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(out, 3));
  return new THREE.Mesh(g, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
};

describe("Marunouchi ride cabin", () => {
  it("opens a 1.4 m doorway at z -6, 0 and 6 on each side", () => {
    const own = buildMarunouchiRideCabin();
    try {
      for (const side of [-1, 1]) {
        own.setDoors(side as -1 | 1, 1);
        for (const centre of [-6, 0, 6]) {
          const zone = doorZone(own.cabin, side, centre);
          for (const y of [0.4, 1.0, 1.6]) {
            for (const dz of [-0.66, -0.33, 0, 0.33, 0.66]) expect(across([zone], side, centre + dz, y), `side ${side} door ${centre} dz ${dz} y ${y}`).toBe(0);
            expect(across([zone], side, centre + 0.76, y), `wall ${side} ${centre} y ${y}`).toBeGreaterThan(0);
            expect(across([zone], side, centre - 0.76, y), `wall ${side} ${centre} y ${y}`).toBeGreaterThan(0);
          }
          // Measure where the clear opening ends on the +z side: between the clear point at 0.66 and the wall at 0.76.
          let lo = 0.66, hi = 0.76;
          for (let i = 0; i < 9; i++) {
            const mid = (lo + hi) / 2;
            if (across([zone], side, centre + mid, 1.0) === 0) lo = mid; else hi = mid;
          }
          expect(Math.abs(lo * 2 - 1.4), `opening side ${side} door ${centre}`).toBeLessThanOrEqual(0.02);
          zone.geometry.dispose();
          (zone.material as THREE.Material).dispose();
        }
        // Closing the side for the next pass restores the leaf wall.
        own.setDoors(side as -1 | 1, 0);
        own.cabin.updateMatrixWorld(true);
      }
    } finally { own.dispose(); }
  }, 20_000);

  it("slides only the opened side's leaves and brings them back on closing", () => {
    const own = buildMarunouchiRideCabin(), solids = solidsOf(own.cabin);
    const blocked = (side: number, z: number) => across(solids, side, z, 0.5) > 0;
    try {
      own.cabin.updateMatrixWorld(true);
      for (const centre of [-6, 0, 6]) for (const side of [-1, 1]) expect(blocked(side, centre), `closed ${side} ${centre}`).toBe(true);

      own.setDoors(-1, 1);
      own.cabin.updateMatrixWorld(true);
      for (const centre of [-6, 0, 6]) {
        expect(blocked(-1, centre), `left open ${centre}`).toBe(false);
        expect(blocked(1, centre), `right stays shut ${centre}`).toBe(true);
      }

      // Half open: only the middle clears; each leaf still blocks its own half of the doorway.
      own.setDoors(-1, 0.5);
      own.cabin.updateMatrixWorld(true);
      expect(blocked(-1, 0)).toBe(false);
      expect(blocked(-1, 0.4)).toBe(true);
      expect(blocked(-1, -0.4)).toBe(true);

      own.setDoors(-1, 0);
      own.cabin.updateMatrixWorld(true);
      for (const centre of [-6, 0, 6]) expect(blocked(-1, centre), `left closed again ${centre}`).toBe(true);

      own.setDoors(1, 1);
      own.cabin.updateMatrixWorld(true);
      for (const centre of [-6, 0, 6]) {
        expect(blocked(1, centre), `right open ${centre}`).toBe(false);
        expect(blocked(-1, centre), `left stays shut ${centre}`).toBe(true);
      }

      own.setDoors(1, 0);
      own.cabin.updateMatrixWorld(true);
      for (const centre of [-6, 0, 6]) for (const side of [-1, 1]) expect(blocked(side, centre), `both closed ${side} ${centre}`).toBe(true);
    } finally { own.dispose(); }
  }, 20_000);

  it("seats the nearest passenger beyond the next doors and cuts nobody at the picture edge", () => {
    expect(MARUNOUCHI_PASSENGERS).toHaveLength(6);
    const ahead = MARUNOUCHI_PASSENGERS.filter(p => p.z < RIDE_EYE.z);
    expect(ahead.length).toBeGreaterThanOrEqual(4);
    for (const p of ahead) expect(p.z, `${p.x} ${p.z}`).toBeLessThan(-0.7);
    for (const aspect of [1440 / 900, 390 / 844]) {
      const camera = new THREE.PerspectiveCamera();
      camera.position.copy(RIDE_EYE);
      frameRideCamera(camera, aspect);
      camera.updateMatrixWorld(true);
      for (const { x, z } of ahead) {
        const inside = [0.65, 1.3].flatMap(reach => [-0.25, 0.25].map(dz =>
          Math.abs(new THREE.Vector3(Math.sign(x) * reach, 0.9, z + dz).project(camera).x) < 1));
        expect(new Set(inside).size, `${aspect.toFixed(2)} ${x} ${z}`).toBe(1);
      }
    }
  });

  it("releases every geometry, material and texture", () => {
    const own = buildMarunouchiRideCabin(), held = new Set<object>();
    for (const mesh of meshes(own.cabin)) {
      const material = mesh.material as THREE.MeshBasicMaterial;
      for (const item of [mesh.geometry as THREE.BufferGeometry, material, material.map]) {
        if (!item || held.has(item)) continue;
        held.add(item);
        (item as unknown as THREE.EventDispatcher<{ dispose: object }>).addEventListener("dispose", () => held.delete(item));
      }
    }
    expect(held.size).toBeGreaterThan(12);
    own.dispose();
    expect(held.size).toBe(0);
    expect(meshes(own.cabin)).toHaveLength(0);
  });
});
