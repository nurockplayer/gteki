// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { buildMarunouchiRideWorld } from "./marunouchiRideWorld.ts";
import { frameRideCamera, RIDE_DISTANCE, RIDE_EYE } from "./railRideScene.ts";

const meshes = (scene: THREE.Scene) => {
  const found: THREE.Mesh[] = [];
  scene.traverse(o => { if (o instanceof THREE.Mesh) found.push(o); });
  return found;
};
const cast = (from: THREE.Vector3, to: THREE.Vector3, targets: THREE.Object3D[]) => {
  const span = to.clone().sub(from);
  return new THREE.Raycaster(from, span.clone().normalize(), 0, 200).intersectObjects(targets, false);
};
const isPlatform = (mesh: THREE.Object3D) => mesh.name.startsWith("marunouchi-platform-");

describe("Marunouchi ride world", () => {
  it("puts a platform beside the car at every stop and only tunnel halfway between", () => {
    const scene = new THREE.Scene(), world = buildMarunouchiRideWorld(scene, 5, false);
    try {
      const all = meshes(scene);
      for (let stop = 0; stop <= 5; stop++) {
        world.update(stop * RIDE_DISTANCE);
        scene.updateMatrixWorld(true);
        // Across the aisle to the platform doors, and down onto the platform floor.
        const across = cast(new THREE.Vector3(0.3, 1.0, -0.5), new THREE.Vector3(-1.84, 1.0, -0.5), all);
        expect(across.length, `stop ${stop}`).toBeGreaterThan(0);
        expect(isPlatform(across[0]!.object), `stop ${stop} doors`).toBe(true);
        expect(across[0]!.distance).toBeLessThan(4);
        const down = cast(new THREE.Vector3(-3.2, 2.0, 0.5), new THREE.Vector3(-3.2, -2.0, 0.5), all);
        expect(down.length, `stop ${stop} floor`).toBeGreaterThan(0);
        expect(isPlatform(down[0]!.object), `stop ${stop} floor`).toBe(true);
        expect(down[0]!.point.y).toBeGreaterThan(-0.1);
      }
      for (let leg = 0; leg < 5; leg++) {
        const mid = (leg + 0.5) * RIDE_DISTANCE;
        world.update(mid);
        scene.updateMatrixWorld(true);
        const across = cast(new THREE.Vector3(0.3, 1.0, -0.5), new THREE.Vector3(-1.84, 1.0, -0.5), all);
        expect(across.length, `mid ${leg}`).toBeGreaterThan(0);
        expect(across.some(h => isPlatform(h.object)), `mid ${leg}`).toBe(false);
        expect(across[0]!.object.name, `mid ${leg}`).toMatch(/^marunouchi-tunnel-/);
        expect(across[0]!.distance, `mid ${leg}`).toBeGreaterThan(5);
        const down = cast(new THREE.Vector3(-3.2, 2.0, 0.5), new THREE.Vector3(-3.2, -2.0, 0.5), all);
        expect(down.length, `mid ${leg} floor`).toBeGreaterThan(0);
        expect(isPlatform(down[0]!.object), `mid ${leg} floor`).toBe(false);
      }
    } finally { world.dispose(); }
  });

  it("keeps neighbouring platforms apart and the tunnel closed from RIDE_EYE over the whole ride", () => {
    const scene = new THREE.Scene(), world = buildMarunouchiRideWorld(scene, 5, false);
    try {
      world.update(0);
      scene.updateMatrixWorld(true);
      const platforms = meshes(scene).find(m => m.name === "marunouchi-platform-trim") as THREE.InstancedMesh;
      platforms.geometry.computeBoundingBox();
      const zMin = platforms.geometry.boundingBox!.min.z, zMax = platforms.geometry.boundingBox!.max.z;
      expect(platforms.count).toBe(6);
      const stride = new THREE.Matrix4(), offset = new THREE.Vector3();
      let previous: { near: number; far: number } | null = null;
      const ordered = Array.from({ length: platforms.count }, (_, i) => {
        platforms.getMatrixAt(i, stride);
        return offset.setFromMatrixPosition(stride).z + zMin;
      }).sort((a, b) => a - b);
      for (const near of ordered) {
        const far = near + (zMax - zMin);
        if (previous) expect(near - previous.far, "clear tunnel between platforms").toBeGreaterThan(20);
        previous = { near, far };
      }

      // Every ray of the ride frame from the eye must meet something before the tunnel runs out.
      const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 500), ray = new THREE.Raycaster(), cloth = new THREE.Vector2();
      const all = meshes(scene);
      for (const aspect of [16 / 9, 390 / 844]) {
        camera.position.copy(RIDE_EYE);
        frameRideCamera(camera, aspect);
        camera.updateMatrixWorld(true);
        for (let step = 0; step <= 30; step++) {
          const distance = step * RIDE_DISTANCE / 6;
          world.update(distance);
          scene.updateMatrixWorld(true);
          for (const x of [-0.9, -0.45, 0, 0.45, 0.9]) for (const y of [-0.85, -0.4, 0.05, 0.5, 0.95]) {
            ray.setFromCamera(cloth.set(x, y), camera);
            const hit = ray.intersectObjects(all, false)[0];
            expect(hit, `aspect ${aspect.toFixed(2)} distance ${distance.toFixed(1)} at ${x},${y}`).toBeDefined();
            expect(hit!.distance, `aspect ${aspect.toFixed(2)} distance ${distance.toFixed(1)} at ${x},${y}`).toBeLessThan(80);
          }
        }
      }
    } finally { world.dispose(); }
  });

  it("releases every geometry, material and texture", () => {
    const scene = new THREE.Scene(), world = buildMarunouchiRideWorld(scene, 5, false);
    const held = new Set<object>();
    for (const mesh of meshes(scene)) {
      const material = mesh.material as THREE.MeshBasicMaterial;
      for (const item of [mesh instanceof THREE.InstancedMesh ? mesh : null, mesh.geometry, material, material.map]) {
        if (!item || held.has(item)) continue;
        held.add(item);
        (item as unknown as THREE.EventDispatcher<{ dispose: object }>).addEventListener("dispose", () => held.delete(item));
      }
    }
    expect(held.size).toBeGreaterThan(20);
    world.dispose();
    expect(held.size).toBe(0);
    expect(meshes(scene).length).toBe(0);
  });
});
