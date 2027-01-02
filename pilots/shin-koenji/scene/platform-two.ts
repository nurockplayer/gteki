// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import type { SceneContext, StationBoarding } from "../../../packages/scene-api/src/index.ts";
import { catalogPart } from "../../../stations/shared/catalog-placement.ts";
import { platformDoorMotion, type DoorMotionOptions } from "./platform-door-motion.ts";
import { canBoardReturnTrain, platformOpenings } from "./return-boarding.ts";
import { bend, HEADWAY, TRACK, trainAt } from "./train.ts";

const openings = platformOpenings(2);
const deck = -4, carZ = -TRACK.z, halfDoor = 0.7;
type Three = SceneContext["THREE"];
type Position = { x: number; y: number; z: number };

/** Platform 2 faces +z. The lead car points along +x and the doors face -z. */
export async function platformTwo(T: Three, parts: DoorMotionOptions["parts"]) {
  const [lead, middle] = await Promise.all([
    catalogPart(new URL("../gteki/assets/m2000-lead.glb", import.meta.url)),
    catalogPart(new URL("../gteki/assets/m2000-mid.glb", import.meta.url)),
  ]);
  const gates = platformDoorMotion({ THREE: T, parts, ready: { [-1]: true } });
  const root = new T.Group();
  root.name = "M03 platform 2";
  const cars = Array.from({ length: 6 }, (_, i) => {
    const car = new T.Group(), shell = (i === 0 || i === 5 ? lead : middle).clone();
    shell.rotation.y = i === 5 ? -Math.PI / 2 : Math.PI / 2;
    car.add(shell);
    root.add(car);
    return car;
  });
  const box = new T.BoxGeometry();
  const material = (color: number) => new T.MeshStandardMaterial({ color, roughness: 0.6, metalness: 0.14 });
  const red = material(0xc21b32), band = material(0xf7f4ec), glass = material(0x28353e);
  const floor = material(0x79787a), lining = material(0xd5d1c8), trim = material(0x343537);
  function slab(parent: InstanceType<Three["Group"]>, mat: typeof red, x: number, y: number, z: number, w: number, h: number, d: number) {
    const mesh = new T.Mesh(box, mat);
    mesh.scale.set(w, h, d);
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  }
  const leaves: { node: InstanceType<Three["Group"]>; x: number; sign: number }[] = [];
  for (const [i, car] of cars.entries()) {
    // Keep the interior clear of the curved nose and the windscreen.
    const cab = i === 0 ? 1 : i === 5 ? -1 : 0;
    slab(car, floor, -cab * 0.48, 1.015, 0, cab ? 16.42 : 17.36, 0.1, 2.68);
    slab(car, lining, -cab * 0.48, 3.22, 0, cab ? 16.42 : 17.36, 0.06, 2.36);
    for (const side of [-1, 1]) {
      slab(car, lining, side * (side === cab ? 7.71 : 8.26), 2.1, 0, 0.05, 2.06, 2.28);
      for (const centre of [-6, 0, 6]) {
        // Only the upper part of the stripe is fixed. The lower 85 mm travels with the leaves.
        slab(car, band, centre, 3.0575, side * 1.38, 1.4, 0.185, 0.027);
        for (const sign of [-1, 1]) {
          const node = new T.Group(), x = centre + sign * 0.35;
          node.position.set(x, 1.065, side * 1.345);
          car.add(node);
          slab(node, red, 0, 0.908, 0, 0.699, 1.815, 0.046);
          slab(node, band, 0, 1.8575, 0, 0.699, 0.085, 0.046);
          slab(node, trim, -sign * 0.339, 0.905, 0, 0.02, 1.81, 0.049);
          slab(node, trim, 0, 1.22, 0, 0.46, 0.82, 0.05);
          slab(node, glass, 0, 1.22, 0, 0.417, 0.777, 0.052);
          if (side === -1) leaves.push({ node, x, sign });
        }
      }
    }
  }
  const sliding: { batch: InstanceType<Three["InstancedMesh"]>; sign: number }[] = [];
  // Batch the repeated fittings and both sets of moving leaves by material within each car.
  // Per-car transforms keep the cars on the tunnel curve.
  for (const car of cars) {
    const fittings = car.children.slice(1);
    const batches = new Map<string, { sign: number; mat: typeof red; transforms: InstanceType<Three["Matrix4"]>[] }>();
    for (const fitting of fittings) {
      const sign = leaves.find(l => l.node === fitting)?.sign ?? 0;
      fitting.updateMatrixWorld(true);
      fitting.traverse(item => {
        if (!(item instanceof T.Mesh)) return;
        const key = item.material.uuid + "/" + sign;
        if (!batches.has(key)) batches.set(key, { sign, mat: item.material, transforms: [] });
        batches.get(key)!.transforms.push(item.matrixWorld.clone());
      });
      fitting.removeFromParent();
    }
    for (const { sign, mat, transforms } of batches.values()) {
      const batch = new T.InstancedMesh(box, mat, transforms.length);
      transforms.forEach((m, i) => batch.setMatrixAt(i, m));
      car.add(batch);
      if (sign) sliding.push({ batch, sign });
    }
  }
  // As in the JR walk-in, park inactive collision volumes below all station floors.
  const invisible = new T.MeshBasicMaterial({ side: T.DoubleSide });
  const walkable: InstanceType<Three["Mesh"]>[] = [], colliders: typeof walkable = [];
  const moving: { mesh: typeof walkable[number]; y: number; when: "car" | "shut" | "open" }[] = [];
  function volume(x: number, z: number, w: number, d: number, when?: typeof moving[number]["when"], ground = false) {
    const mesh = new T.Mesh(box, invisible), y = ground ? deck - 0.05 : deck + 1.1;
    mesh.scale.set(w, ground ? 0.1 : 2.4, d);
    mesh.position.set(x, y, z);
    mesh.visible = false;
    root.add(mesh);
    (ground ? walkable : colliders).push(mesh);
    if (when) moving.push({ mesh, y, when });
  }
  for (const x of openings) {
    volume(x, -4.15, 1.4, 0.2, "shut");
    volume(x, -4, 1.4, 0.6, "open", true);
    for (const sign of [-1, 1]) volume(x + sign * 1.85, -4.15, 2.3, 0.2);
  }
  for (const sign of [-1, 1]) volume(57 * sign, -4.15, 6, 0.2);
  for (let i = 0; i < 6; i++) {
    const x = 45 - i * 18;
    volume(x, carZ, 17.5, 2.78, "car", true);
    volume(x, -1.16, 17.5, 0.1, "car");
    for (const sign of [-1, 1]) volume(x + sign * ((i === 0 && sign === 1) || (i === 5 && sign === -1) ? 7.71 : 8.26), carZ, 0.1, 2.78, "car");
  }
  let clock = 0, open = false, standing = false, service = "";
  function update(elapsed: number) {
    clock = elapsed;
    const pose = trainAt(elapsed, -1);
    gates.update(elapsed);
    const opening = openings[0]!;
    open = canBoardReturnTrain({ elapsed, platform: 2, opening, trainLoaded: true, gate: { opening, open: gates.opened(-1) } });
    standing = pose?.along === 0;
    service = "M03-2-" + Math.floor((elapsed + HEADWAY / 2) / HEADWAY);
    for (const { mesh, y, when } of moving) {
      const active = when === "car" ? standing : when === "open" ? open : !open;
      const next = active ? y : y - 1000;
      if (mesh.position.y === next) continue;
      mesh.position.y = next;
      mesh.updateMatrixWorld(true);
    }
    cars.forEach((car, i) => {
      car.visible = !!pose;
      if (!pose) return;
      const x = pose.along + 45 - i * 18;
      car.position.set(x, TRACK.railTop, carZ - bend(x));
      car.rotation.y = Math.atan2(bend(x + 9) - bend(x - 9), 18);
    });
    for (const { batch, sign } of sliding) batch.position.x = sign * 0.71 * (pose?.open ?? 0);
  }
  update(0);
  const nearest = (x: number) => Math.round((51 - x) / 6);
  function boarding(p: Position, inside: boolean) {
    const door = nearest(p.x), x = openings[door];
    if (x === undefined || Math.abs(p.z - deck) > 0.15) return null;
    if (inside) {
      if (trainAt(clock, -1)?.phase !== "closed" || p.y < 1.16 || p.y > 3.86) return null;
    } else if (!open || Math.abs(p.x - x) > halfDoor || p.y < 3.86 || p.y > 4.65) return null;
    return { track: 2, door, car: Math.floor(door / 3), service };
  }
  return {
    root, walkable, colliders, update,
    boardingAt: (p: Position) => boarding(p, false),
    aboardAt: (p: Position) => boarding(p, true),
    stepOffAt(b: StationBoarding) {
      const x = openings[b.door];
      return b.track === 2 && x !== undefined ? { x, y: 4.9, z: deck, headingDeg: 0 } : null;
    },
    carryWalker(p: Position) {
      if (open || Math.abs(p.y - deck) > 0.15 || p.z < -4.6 || p.z > -1 || Math.abs(p.x) > 54) return false;
      const x = openings[nearest(p.x)]!;
      // A walker astride the sill belongs to the side their centre reached before closing.
      if (!standing) { if (p.z > -4) p.x = x; p.z = -4.65; }
      else if (p.z <= -4) p.z = Math.min(p.z, -4.6);
      else p.z = Math.max(p.z, -3.5);
      return false;
    },
  };
}
