// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import * as THREE from "three";
import { afterAll, describe, expect, it } from "vitest";
import { buildRailRideScene, frameRideCamera, RIDE_DISTANCE, RIDE_EYE, RIDE_SECONDS, rideMotion } from "./railRideScene.ts";

const ride = buildRailRideScene();
const meshes = (scene: THREE.Scene) => {
  const found: THREE.Mesh[] = [];
  scene.traverse(o => { if (o instanceof THREE.Mesh) found.push(o); });
  return found;
};
const solids = () => meshes(ride.cabin).filter(m => !(m.material as THREE.Material).transparent);
const pose = (doors: number) => {
  ride.update({ distance: 0, doors, lean: 0, roll: 0 });
  ride.cabin.updateMatrixWorld(true);
};
const hits = (from: THREE.Vector3, to: THREE.Vector3) => {
  const span = to.clone().sub(from);
  return new THREE.Raycaster(from, span.clone().normalize(), 0.01, span.length()).intersectObjects(solids(), false);
};
afterAll(() => ride.dispose());

describe("rail ride scene", () => {
  it("stays within the draw-call and triangle budget with finite geometry", () => {
    const all = [...meshes(ride.cabin), ...meshes(ride.world)];
    expect(all.length).toBeLessThanOrEqual(45);
    let triangles = 0;
    for (const mesh of all) {
      const g = mesh.geometry as THREE.BufferGeometry, p = g.getAttribute("position");
      triangles += (g.index?.count ?? p.count) / 3 * (mesh instanceof THREE.InstancedMesh ? mesh.count : 1);
      expect(Array.from(p.array).every(Number.isFinite), mesh.name).toBe(true);
    }
    expect(triangles).toBeLessThan(400_000);
  });

  it("reduces submitted triangles on the low tier without removing a scene batch", () => {
    const low = buildRailRideScene(undefined, true);
    const count = (scene: THREE.Scene) => meshes(scene).reduce((sum, mesh) => {
      const g = mesh.geometry as THREE.BufferGeometry;
      return sum + (g.index?.count ?? g.getAttribute("position").count) / 3 * (mesh instanceof THREE.InstancedMesh ? mesh.count : 1);
    }, 0);
    try {
      const full = count(ride.cabin) + count(ride.world), light = count(low.cabin) + count(low.world);
      console.info("Ride triangles", { full, light });
      expect(meshes(low.cabin).map(m => m.name)).toEqual(meshes(ride.cabin).map(m => m.name));
      expect(count(low.world)).toBeLessThan(count(ride.world));
      expect(light).toBeLessThan(full * 0.8);
    } finally { low.dispose(); }
  });

  it.each([["phone", 390 / 844], ["desktop", 16 / 9]])("frames a clear window across the aisle on %s", (_name, aspect) => {
    pose(0);
    const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 500);
    camera.position.copy(RIDE_EYE);
    frameRideCamera(camera, aspect);
    camera.updateMatrixWorld(true);
    let seen = 0, clear = 0;
    for (let z = -1; z <= 1; z += 0.1) for (let y = 1; y <= 1.75; y += 0.15) {
      const target = new THREE.Vector3(-1.6, y, z), screen = target.clone().project(camera);
      if (Math.abs(screen.x) > 1 || Math.abs(screen.y) > 1) continue;
      seen++;
      if (!hits(RIDE_EYE, target).length) clear++;
    }
    expect(seen).toBeGreaterThan(80);
    expect(clear / seen).toBeGreaterThan(0.7);
  });

  it("opens a passable doorway on the platform side only", () => {
    const through = (side: number) => hits(new THREE.Vector3(0, 0.5, -2.3), new THREE.Vector3(side * 1.6, 0.5, -2.3)).length;
    pose(0);
    expect(through(-1)).toBeGreaterThan(0);
    pose(1);
    expect(through(-1)).toBe(0);
    expect(through(1)).toBeGreaterThan(0);
  });

  it("starts and stops at rest without ever running backwards", () => {
    expect(rideMotion(0)).toMatchObject({ distance: 0, speed: 0 });
    let last = 0;
    for (let t = 0; t <= RIDE_SECONDS; t += 0.05) {
      const { distance } = rideMotion(t);
      expect(distance).toBeGreaterThanOrEqual(last - 1e-9);
      last = distance;
    }
    expect(rideMotion(RIDE_SECONDS).speed).toBeCloseTo(0);
    expect(rideMotion(RIDE_SECONDS + 5).distance).toBe(RIDE_DISTANCE);
  });

  it("releases every geometry, material and texture", () => {
    const own = buildRailRideScene(), held = new Set<object>();
    for (const mesh of [...meshes(own.cabin), ...meshes(own.world)]) {
      const material = mesh.material as THREE.MeshBasicMaterial;
      for (const item of [mesh.geometry as THREE.BufferGeometry, material, material.map]) {
        if (!item || held.has(item)) continue;
        held.add(item);
        (item as unknown as THREE.EventDispatcher<{ dispose: object }>).addEventListener("dispose", () => held.delete(item));
      }
    }
    expect(held.size).toBeGreaterThan(20);
    own.dispose();
    expect(held.size).toBe(0);
  });
});
