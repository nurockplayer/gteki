// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { buildMarunouchiRideCabin } from "./marunouchiRideCabin.ts";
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
const leafBoxes = (scene: THREE.Scene) => boxesOf(scene, m => m.name === "marunouchi-platform-gates").filter(b => b.red);
const fixedGateBoxes = (scene: THREE.Scene) => boxesOf(scene, m => m.name === "marunouchi-platform-gates-fixed");
const nearCar = (b: Box) => Math.abs((b.z0 + b.z1) / 2) < 9;
const onPlatform = (b: Box) => Math.abs((b.z0 + b.z1) / 2) < 21;
const sortZ = (bs: Box[]) => [...bs].sort((a, b) => (a.z0 + a.z1) - (b.z0 + b.z1));
const sameBox = (a: Box, b: Box, tol = 1e-9) =>
  Math.abs(a.x0 - b.x0) <= tol && Math.abs(a.x1 - b.x1) <= tol &&
  Math.abs(a.y0 - b.y0) <= tol && Math.abs(a.y1 - b.y1) <= tol &&
  Math.abs(a.z0 - b.z0) <= tol && Math.abs(a.z1 - b.z1) <= tol;
const clearAtDoor = (leaves: Box[], door: number): number => {
  const near = leaves.filter(b => Math.abs((b.z0 + b.z1) / 2 - door) < 2);
  const leftInner = Math.max(...near.filter(b => b.z1 <= door + 0.02).map(b => b.z1));
  const rightInner = Math.min(...near.filter(b => b.z0 >= door - 0.02).map(b => b.z0));
  return rightInner - leftInner;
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
  describe.each([false, true])("door passage (low %s)", low => {
    it("keeps every platform slab below its floor tiles", () => {
      const scene = new THREE.Scene(), world = buildMarunouchiRideWorld(scene, 5, low);
      try {
        const slab = scene.getObjectByName("marunouchi-platform-trim")!;
        const tiles = scene.getObjectByName("marunouchi-platform-tiles")!;
        for (let stop = 0; stop <= 5; stop++) {
          world.update(stop * RIDE_DISTANCE);
          scene.updateMatrixWorld(true);
          const ray = new THREE.Raycaster(new THREE.Vector3(stop === 5 ? 3.2 : -3.2, 0.2, 0), new THREE.Vector3(0, -1, 0));
          const top = (mesh: THREE.Object3D) => ray.intersectObject(mesh, false)[0]!.point.y;
          expect.soft(top(slab), `stop ${stop}`).toBeLessThan(top(tiles));
        }
      } finally { world.dispose(); }
    });

    it.each([0, 1, 2, 3, 4, 5])("clears the passage and supports each step at stop %i", stop => {
      const scene = new THREE.Scene(), world = buildMarunouchiRideWorld(scene, 5, low);
      const car = buildMarunouchiRideCabin(low);
      const gates = meshes(scene).filter(m => m.name.startsWith("marunouchi-platform-gates"));
      const passage = [...meshes(car.cabin), ...meshes(scene).filter(isPlatform)];
      // Let Three reject meshes outside the ray before checking their triangles.
      for (const mesh of passage) mesh.geometry.computeBoundingBox();
      const floor = [car.cabin.getObjectByName("floor")!, scene.getObjectByName("marunouchi-platform-trim")!];
      try {
        const side = stop === 5 ? 1 : -1;
        world.update(stop * RIDE_DISTANCE);
        world.setPlatformDoors(stop, 0);
        scene.updateMatrixWorld(true);
        const across = (z: number, y: number, direction: number) => new THREE.Raycaster(
          new THREE.Vector3(direction * 1.16, y, z), new THREE.Vector3(direction, 0, 0), 0, 1.18,
        );
        let leaks = 0;
        for (let door = -36; door <= 18; door += 6) {
          for (const dz of [-0.64, 0, 0.64]) for (const y of [0.54, 1.23]) {
            if (!across(door + dz, y, side).intersectObjects(gates, false).length) leaks++;
          }
        }
        world.setPlatformDoors(stop, 1);
        car.setDoors(-1, side < 0 ? 1 : 0);
        car.setDoors(1, side > 0 ? 1 : 0);
        scene.updateMatrixWorld(true);
        car.cabin.updateMatrixWorld(true);
        let blocked = 0, maxGap = 0, maxStep = 0;
        for (const door of [-6, 0, 6]) for (const dz of [-0.64, 0, 0.64]) {
          const z = door + dz;
          for (const y of [0.06, 0.54, 1.23, 1.68]) {
            if (across(z, y, side).intersectObjects(passage, false).length) blocked++;
          }
          expect(across(z, 0.54, -side).intersectObjects(passage, false).length).toBeGreaterThan(0);
          let previous = 0, gap = 0;
          for (let cm = 138; cm <= 182; cm += 2) {
            const ray = new THREE.Raycaster(new THREE.Vector3(side * cm / 100, 0.25, z), new THREE.Vector3(0, -1, 0), 0, 0.35);
            const hit = ray.intersectObjects(floor, false)[0];
            if (!hit) {
              gap += 2;
              maxGap = Math.max(maxGap, gap);
            } else {
              gap = 0;
              maxStep = Math.max(maxStep, Math.abs(hit.point.y - previous));
              previous = hit.point.y;
            }
          }
        }
        expect.soft(blocked, `stop ${stop} blocked rays`).toBe(0);
        expect.soft(maxGap, `stop ${stop} floor gap in cm`).toBeLessThanOrEqual(4);
        expect.soft(maxStep, `stop ${stop} step in m`).toBeLessThanOrEqual(0.03);
        expect.soft(leaks, `stop ${stop} closed gate leaks`).toBe(0);
      } finally { car.dispose(); world.dispose(); }
    });
  });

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

  it("opens 1.40 m or more at the three doors of one stop and leaves every other door shut", () => {
    const scene = new THREE.Scene(), world = buildMarunouchiRideWorld(scene, 5, false);
    try {
      for (let stop = 0; stop <= 5; stop++) {
        const side = stop === 5 ? 1 : -1;
        world.update(stop * RIDE_DISTANCE);
        world.setPlatformDoors(stop, 0);
        scene.updateMatrixWorld(true);
        const closed = sortZ(leafBoxes(scene));
        const fixedBefore = sortZ(fixedGateBoxes(scene));
        world.setPlatformDoors(stop, 1);
        scene.updateMatrixWorld(true);
        const open = sortZ(leafBoxes(scene));
        expect(open.length, `stop ${stop} leaf count`).toBe(closed.length);
        const fixedAfter = sortZ(fixedGateBoxes(scene));
        expect(fixedAfter.length, `stop ${stop} fixed count`).toBe(fixedBefore.length);
        fixedAfter.forEach((b, i) => expect(sameBox(b, fixedBefore[i]!), `stop ${stop} fixed part ${i} moved`).toBe(true));

        // Only the six leaves beside the car on this stop's platform side move; every other door stays shut.
        let moved = 0;
        for (let i = 0; i < closed.length; i++) {
          const c = closed[i]!, o = open[i]!;
          const active = nearCar(c) && (side < 0 ? c.x1 < 0 : c.x0 > 0);
          if (active) {
            moved++;
            expect(o.x0, `stop ${stop} leaf ${i} slides along z only`).toBeCloseTo(c.x0, 9);
            expect(o.x1, `stop ${stop} leaf ${i} slides along z only`).toBeCloseTo(c.x1, 9);
            const mid = (c.z0 + c.z1) / 2;
            const door = [-6, 0, 6].reduce((best, d) => Math.abs(mid - d) < Math.abs(mid - best) ? d : best, 0);
            const dir = Math.sign(mid - door);
            expect(o.z0 - c.z0, `stop ${stop} leaf ${i} opens outward`).toBeCloseTo(dir * 1.35, 4);
            expect(o.z1 - c.z1, `stop ${stop} leaf ${i} opens outward`).toBeCloseTo(dir * 1.35, 4);
          } else {
            expect(sameBox(o, c), `stop ${stop} leaf ${i} stays shut`).toBe(true);
          }
        }
        expect(moved, `stop ${stop} moving leaves`).toBe(6);

        const gates = [scene.getObjectByName("marunouchi-platform-gates")!, scene.getObjectByName("marunouchi-platform-gates-fixed")!];
        for (const door of [-6, 0, 6]) {
          const clear = clearAtDoor(open.filter(b => (side < 0 ? b.x1 < 0 : b.x0 > 0)), door);
          expect(clear, `stop ${stop} door ${door} clear width`).toBeGreaterThanOrEqual(1.4 - 1e-9);
          // Straight out from the car through the 1.40 m window meets no gate part.
          for (const dz of [-0.7 + 1e-3, 0, 0.7 - 1e-3]) {
            const hits = cast(new THREE.Vector3(0.3, 0.8, door + dz), new THREE.Vector3(side * 3, 0.8, door + dz), gates);
            expect(hits.length, `stop ${stop} door ${door} offset ${dz.toFixed(3)} blocked`).toBe(0);
          }
        }
      }
    } finally { world.dispose(); }
  });

  it.each([false, true])("shows no sliding leaf inside an open car door, seen from the ride eye or straight on (low %s)", low => {
    const scene = new THREE.Scene(), world = buildMarunouchiRideWorld(scene, 5, low);
    try {
      for (let stop = 0; stop <= 5; stop++) {
        const side = stop === 5 ? 1 : -1;
        world.update(stop * RIDE_DISTANCE);
        world.setPlatformDoors(stop, 1);
        scene.updateMatrixWorld(true);
        const gates = [scene.getObjectByName("marunouchi-platform-gates")!, scene.getObjectByName("marunouchi-platform-gates-fixed")!];
        const views = [{ eye: RIDE_EYE, door: 0 }, ...[-6, 0, 6].map(door => ({ eye: new THREE.Vector3(0, RIDE_EYE.y, door), door }))];
        for (const { eye, door } of views) {
          let seen = 0;
          for (let cm = -69; cm <= 69; cm += 3) for (const y of [0.3, 0.8, 1.2]) {
            const hits = cast(eye, new THREE.Vector3(side * 1.4, y, door + cm / 100), gates);
            if (hits[0]?.object.name === "marunouchi-platform-gates") seen++;
          }
          expect.soft(seen, `stop ${stop} door ${door} from x ${eye.x} z ${eye.z}: rays that meet a leaf`).toBe(0);
        }
      }
    } finally { world.dispose(); }
  });

  it("keeps every sliding leaf behind its fixed panels at each tenth of the opening, never through them", () => {
    const scene = new THREE.Scene(), world = buildMarunouchiRideWorld(scene, 5, false);
    try {
      for (let stop = 0; stop <= 5; stop++) {
        const side = stop === 5 ? 1 : -1;
        world.update(stop * RIDE_DISTANCE);
        for (let step = 0; step <= 10; step++) {
          world.setPlatformDoors(stop, step / 10);
          scene.updateMatrixWorld(true);
          const leaves = leafBoxes(scene).filter(nearCar);
          const fixed = fixedGateBoxes(scene).filter(onPlatform);
          expect(leaves.length, `stop ${stop} step ${step} leaves`).toBe(6);
          for (const leaf of leaves) for (const part of fixed) {
            const through = leaf.x0 < part.x1 - 1e-9 && leaf.x1 > part.x0 + 1e-9 &&
              leaf.y0 < part.y1 - 1e-9 && leaf.y1 > part.y0 + 1e-9 &&
              leaf.z0 < part.z1 - 1e-9 && leaf.z1 > part.z0 + 1e-9;
            expect(through, `stop ${stop} step ${step} leaf through fixed part`).toBe(false);
            const coverY = leaf.y0 < part.y1 - 1e-9 && leaf.y1 > part.y0 + 1e-9;
            const coverZ = leaf.z0 < part.z1 - 1e-9 && leaf.z1 > part.z0 + 1e-9;
            if (coverY && coverZ) {
              const hidden = side < 0 ? leaf.x1 <= part.x0 + 1e-9 : leaf.x0 >= part.x1 - 1e-9;
              expect(hidden, `stop ${stop} step ${step} leaf overlaps fixed part without being behind it`).toBe(true);
            }
          }
        }
      }
    } finally { world.dispose(); }
  });

  it("starts shut and returns every leaf to its start position at 0", () => {
    const scene = new THREE.Scene(), world = buildMarunouchiRideWorld(scene, 5, false);
    try {
      world.update(0);
      scene.updateMatrixWorld(true);
      const start = sortZ(leafBoxes(scene));
      for (const door of [-6, 0, 6]) expect(clearAtDoor(start, door), `default shut at ${door}`).toBeLessThan(0.1);
      for (let stop = 0; stop <= 5; stop++) {
        world.update(stop * RIDE_DISTANCE);
        world.setPlatformDoors(stop, 1);
        scene.updateMatrixWorld(true);
        expect(clearAtDoor(sortZ(leafBoxes(scene)).filter(b => Math.abs((b.z0 + b.z1) / 2) < 20 && Math.sign((b.x0 + b.x1) / 2) === (stop === 5 ? 1 : -1)), 0), `stop ${stop} opened`).toBeGreaterThanOrEqual(1.4 - 1e-9);
        world.setPlatformDoors(stop, 0);
      }
      world.update(0);
      scene.updateMatrixWorld(true);
      const end = sortZ(leafBoxes(scene));
      expect(end.length).toBe(start.length);
      end.forEach((b, i) => expect(sameBox(b, start[i]!), `leaf ${i} back at start`).toBe(true));
    } finally { world.dispose(); }
  });

  it("closes every other door opening of the platform at every stop, open or shut beside the car", () => {
    const scene = new THREE.Scene(), world = buildMarunouchiRideWorld(scene, 5, false);
    try {
      const gates = [scene.getObjectByName("marunouchi-platform-gates")!, scene.getObjectByName("marunouchi-platform-gates-fixed")!];
      for (let stop = 0; stop <= 5; stop++) {
        const side = stop === 5 ? 1 : -1;
        world.update(stop * RIDE_DISTANCE);
        for (let opened = -1; opened <= 5; opened++) {
          world.setPlatformDoors(opened, opened < 0 ? 0 : 1);
          scene.updateMatrixWorld(true);
          for (let k = 0; k < 10; k++) {
            const zc = -36 + k * 6;
            const carDoor = opened === stop && [-6, 0, 6].includes(zc);
            // Offsets within 0.22 m of the opening's middle; the passage test covers the centre seam.
            for (const step of [-4, -3, -2, -1, 1, 2, 3, 4]) {
              const z = zc + step * 0.055;
              const hits = cast(new THREE.Vector3(0.3, 0.63, z), new THREE.Vector3(side * 3, 0.63, z), gates);
              const label = `stop ${stop} opened ${opened} opening ${zc} offset ${(step * 0.055).toFixed(3)}`;
              if (carDoor) expect(hits.length, `${label} car door open`).toBe(0);
              else {
                expect(hits.length, `${label} shut`).toBeGreaterThan(0);
                expect(hits[0]!.object.name, `${label} leaf`).toBe("marunouchi-platform-gates");
                expect(hits[0]!.distance, `${label} at the door line`).toBeLessThan(2.6);
                expect(hits[0]!.distance, `${label} at the door line`).toBeGreaterThan(1.3);
              }
            }
          }
        }
        world.setPlatformDoors(stop, 0);
      }
    } finally { world.dispose(); }
  });

  it("stays within the draw-call and triangle budget on both tiers", () => {
    for (const low of [false, true]) {
      const scene = new THREE.Scene(), world = buildMarunouchiRideWorld(scene, 5, low);
      try {
        world.update(0);
        let calls = 0, triangles = 0;
        for (const mesh of meshes(scene)) {
          calls++;
          const geo = mesh.geometry;
          const vertices = geo.index ? geo.index.count : geo.getAttribute("position").count;
          const instances = mesh instanceof THREE.InstancedMesh ? mesh.count : 1;
          triangles += (vertices / 3) * instances;
        }
        expect(calls, `low ${low} draw calls`).toBeLessThanOrEqual(10);
        expect(triangles, `low ${low} triangles`).toBeLessThanOrEqual(low ? 25000 : 60000);
      } finally { world.dispose(); }
    }
  });
});
