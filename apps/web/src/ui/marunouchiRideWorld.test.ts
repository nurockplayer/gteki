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
const isTunnel = (mesh: THREE.Object3D) => mesh.name.startsWith("marunouchi-tunnel-");

type Box = { x0: number; x1: number; y0: number; y1: number; z0: number; z1: number; red: boolean };
/** World-space bounds of every box (36-vertex chunk) of the selected meshes, instanced or merged. */
const boxesOf = (scene: THREE.Scene, pick: (mesh: THREE.Mesh) => boolean): Box[] => {
  const out: Box[] = [], v = new THREE.Vector3(), m4 = new THREE.Matrix4();
  for (const mesh of meshes(scene)) {
    if (!pick(mesh)) continue;
    const pos = mesh.geometry.getAttribute("position") as THREE.BufferAttribute;
    const col = mesh.geometry.getAttribute("color") as THREE.BufferAttribute | undefined;
    const mats: THREE.Matrix4[] = [];
    if (mesh instanceof THREE.InstancedMesh) {
      for (let i = 0; i < mesh.count; i++) { mesh.getMatrixAt(i, m4); mats.push(mesh.matrixWorld.clone().multiply(m4.clone())); }
    } else mats.push(mesh.matrixWorld.clone());
    for (const mat of mats) {
      for (let s = 0; s + 36 <= pos.count; s += 36) {
        let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, z0 = Infinity, z1 = -Infinity;
        for (let k = 0; k < 36; k++) {
          v.fromBufferAttribute(pos, s + k).applyMatrix4(mat);
          if (v.x < x0) x0 = v.x; if (v.x > x1) x1 = v.x;
          if (v.y < y0) y0 = v.y; if (v.y > y1) y1 = v.y;
          if (v.z < z0) z0 = v.z; if (v.z > z1) z1 = v.z;
        }
        const red = !!col && col.getX(s) > 0.3 && col.getY(s) < 0.1 && col.getZ(s) < 0.1;
        out.push({ x0, x1, y0, y1, z0, z1, red });
      }
    }
  }
  return out;
};
/** Closed leaf pairs on one side of the car: the z midpoint of each narrow gap between two red leaves. */
const doorOpenings = (leaves: Box[]): number[] => {
  const sorted = leaves.filter(b => b.y1 - b.y0 > 0.9).sort((a, b) => (a.z0 + a.z1) - (b.z0 + b.z1));
  const openings: number[] = [];
  for (let i = 0; i + 1 < sorted.length; i++) {
    const a = sorted[i]!, b = sorted[i + 1]!;
    const gap = b.z0 - a.z1;
    if (gap > -0.01 && gap < 0.15 && Math.abs((a.x0 + a.x1) / 2 - (b.x0 + b.x1) / 2) < 0.1) {
      openings.push((a.z1 + b.z0) / 2);
    }
  }
  return openings.sort((a, b) => a - b);
};

describe("Marunouchi ride world", () => {
  it("puts a platform beside the car at every stop, doors on line, and only tunnel halfway between", () => {
    const scene = new THREE.Scene(), world = buildMarunouchiRideWorld(scene, 5, false);
    try {
      const all = meshes(scene);
      for (let stop = 0; stop <= 5; stop++) {
        const side = stop === 5 ? 1 : -1;
        world.update(stop * RIDE_DISTANCE);
        scene.updateMatrixWorld(true);
        // Across the aisle to the platform doors, and down onto the platform floor.
        const across = cast(new THREE.Vector3(0.3, 1.0, -0.5), new THREE.Vector3(side * 1.84, 1.0, -0.5), all);
        expect(across.length, `stop ${stop}`).toBeGreaterThan(0);
        expect(isPlatform(across[0]!.object), `stop ${stop} doors`).toBe(true);
        expect(across[0]!.distance, `stop ${stop} doors`).toBeLessThan(4);
        const down = cast(new THREE.Vector3(side * 3.2, 2.0, 0.5), new THREE.Vector3(side * 3.2, -2.0, 0.5), all);
        expect(down.length, `stop ${stop} floor`).toBeGreaterThan(0);
        expect(isPlatform(down[0]!.object), `stop ${stop} floor`).toBe(true);
        expect(down[0]!.point.y, `stop ${stop} floor`).toBeGreaterThan(-0.1);
        // Door leaves beside the car: openings on the stop's side at z = -6, 0 and +6, none on the other.
        const leaves = boxesOf(scene, m => m.name === "marunouchi-platform-gates").filter(b => b.red && Math.abs((b.z0 + b.z1) / 2) < 20);
        const onSide = leaves.filter(b => (side < 0 ? b.x1 < 0 : b.x0 > 0));
        const otherSide = leaves.filter(b => (side < 0 ? b.x0 > 0 : b.x1 < 0));
        expect(otherSide.length, `stop ${stop} leaves on the wrong side`).toBe(0);
        const openings = doorOpenings(onSide);
        for (const target of [-6, 0, 6]) {
          const nearest = openings.reduce((best, z) => Math.abs(z - target) < Math.abs(best - target) ? z : best, Infinity);
          expect(Math.abs(nearest - target), `stop ${stop} opening at ${target} (nearest ${nearest})`).toBeLessThanOrEqual(0.02);
        }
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

  it("shows only tunnel straight out to either side from anywhere along the car halfway between stops", () => {
    const scene = new THREE.Scene(), world = buildMarunouchiRideWorld(scene, 5, false);
    try {
      const all = meshes(scene);
      const platforms = all.filter(isPlatform), tunnel = all.filter(isTunnel);
      for (let leg = 0; leg < 5; leg++) {
        world.update((leg + 0.5) * RIDE_DISTANCE);
        scene.updateMatrixWorld(true);
        for (let z = -9; z <= 9.001; z += 0.25) {
          for (const side of [-1, 1]) {
            const from = new THREE.Vector3(0, 1.1, z), to = new THREE.Vector3(side * 8, 1.1, z);
            const label = `leg ${leg} z ${z.toFixed(2)} side ${side}`;
            const platformHits = cast(from, to, platforms);
            expect(platformHits.length, `${label} platform`).toBe(0);
            const hit = cast(from, to, tunnel)[0];
            expect(hit, `${label} tunnel`).toBeDefined();
            expect(hit!.object.name, label).toMatch(/^marunouchi-tunnel-/);
            expect(hit!.distance, `${label} tunnel`).toBeGreaterThan(5);
          }
        }
      }
    } finally { world.dispose(); }
  });

  it("stands the M08 platform on +x with no track or tunnel part through it", () => {
    const scene = new THREE.Scene(), world = buildMarunouchiRideWorld(scene, 5, false);
    try {
      world.update(5 * RIDE_DISTANCE);
      scene.updateMatrixWorld(true);
      const all = meshes(scene);
      const platforms = all.filter(isPlatform), tunnel = all.filter(isTunnel);
      // Looking straight out from anywhere along the car: platform on +x, tunnel only on -x.
      for (let z = -9; z <= 9.001; z += 0.25) {
        const label = `M08 z ${z.toFixed(2)}`;
        const right = cast(new THREE.Vector3(0, 1.1, z), new THREE.Vector3(8, 1.1, z), all);
        expect(right.length, `${label} right`).toBeGreaterThan(0);
        expect(isPlatform(right[0]!.object), `${label} right is platform`).toBe(true);
        expect(right[0]!.distance, `${label} right close`).toBeLessThan(7);
        const left = cast(new THREE.Vector3(0, 1.1, z), new THREE.Vector3(-8, 1.1, z), all);
        expect(left.some(h => isPlatform(h.object)), `${label} left platform`).toBe(false);
        expect(left[0]!.object.name, `${label} left tunnel`).toMatch(/^marunouchi-tunnel-/);
        expect(left[0]!.distance, `${label} left tunnel`).toBeGreaterThan(5);
      }
      // Nothing of the platform is on -x; the platform stands on +x.
      const nearM08 = boxesOf(scene, isPlatform).filter(b => b.z1 > -40 && b.z0 < 24);
      expect(nearM08.length, "M08 platform boxes").toBeGreaterThan(50);
      expect(nearM08.every(b => b.x0 > 0.5), "M08 platform all on +x").toBe(true);
      expect(nearM08.some(b => b.x1 > 3), "M08 platform reaches into +x").toBe(true);
      // No tunnel part cuts through the platform body, and no track runs under its footprint.
      const overlaps = (b: Box, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number) =>
        b.x1 > x0 && b.x0 < x1 && b.y1 > y0 && b.y0 < y1 && b.z1 > z0 && b.z0 < z1;
      const tunnelBoxes = boxesOf(scene, isTunnel);
      const inBody = tunnelBoxes.filter(b => overlaps(b, 1.66, 5.84, -0.28, 3.39, -39.98, 23.98));
      expect(inBody.length, "tunnel parts inside the M08 platform body").toBe(0);
      const underFoot = tunnelBoxes.filter(b => overlaps(b, 1.66, 5.84, -1.2, -0.29, -39.98, 23.98));
      expect(underFoot.length, "track or tunnel parts under the M08 platform footprint").toBe(0);
    } finally { world.dispose(); }
  });

  it("keeps neighbouring platforms apart and the tunnel closed from RIDE_EYE over the whole ride", () => {
    const scene = new THREE.Scene(), world = buildMarunouchiRideWorld(scene, 5, false);
    try {
      world.update(0);
      scene.updateMatrixWorld(true);
      const spans = boxesOf(scene, isPlatform)
        .map(b => ({ near: b.z0, far: b.z1 }))
        .sort((a, b) => a.near - b.near);
      const platforms: { near: number; far: number }[] = [];
      for (const s of spans) {
        const last = platforms[platforms.length - 1];
        if (last && s.near - last.far < 20) last.far = Math.max(last.far, s.far);
        else platforms.push({ ...s });
      }
      expect(platforms.length).toBe(6);
      for (let i = 1; i < platforms.length; i++) {
        expect(platforms[i]!.near - platforms[i - 1]!.far, "clear tunnel between platforms").toBeGreaterThan(20);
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
  }, 30_000); // 2 aspects × 31 steps × 25 rays against merged platform meshes; slow on background-QoS host cores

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
