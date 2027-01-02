// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import type { SceneContext, StationBoarding } from "../../../packages/scene-api/src/index.ts";
import { buildMarunouchiRideCabin } from "../../../apps/web/src/ui/marunouchiRideCabin.ts";
import { catalogPart, disposePlacement } from "../../../stations/shared/catalog-placement.ts";
import { platformDoorMotion, type DoorMotionOptions } from "./platform-door-motion.ts";
import { canBoardReturnTrain, platformOpenings } from "./return-boarding.ts";
import { bend, HEADWAY, TRACK, trainAt } from "./train.ts";

const openings = platformOpenings(2);
const deck = -4, carZ = -TRACK.z, halfDoor = 0.7;
type Three = SceneContext["THREE"];
type Position = { x: number; y: number; z: number };

/** Platform 2 faces +z. The lead car points along +x and the doors face -z. */
export function platformTwo(T: Three, parts: DoorMotionOptions["parts"], low: boolean) {
  const gates = platformDoorMotion({ THREE: T, parts });
  let fitted = false, loaded = false, disposed = false;
  let pending: Promise<void> | undefined;
  let passengers: InstanceType<Three["Group"]> | null = null;
  const root = new T.Group();
  root.name = "M03 platform 2";
  const cars = Array.from({ length: 6 }, () => {
    const car = new T.Group();
    car.visible = false;
    root.add(car);
    return car;
  });
  const box = new T.BoxGeometry();
  const material = (color: number) => new T.MeshStandardMaterial({ color, roughness: 0.6, metalness: 0.14 });
  const red = material(0xc21b32), band = material(0xffffff), trim = material(0x343537);
  band.emissive.setHex(0x676460);
  const glass = new T.MeshStandardMaterial({ color: 0x274855, transparent: true, opacity: 0.72, roughness: 0.19, depthWrite: false });
  function slab(parent: InstanceType<Three["Group"]>, mat: typeof red, x: number, y: number, z: number, w: number, h: number, d: number) {
    const mesh = new T.Mesh(box, mat);
    mesh.scale.set(w, h, d);
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  }
  const leaves = new Map<InstanceType<Three["Object3D"]>, number>();
  for (const [i, car] of cars.entries()) {
    // Keep the interior clear of the curved nose and the windscreen.
    const cab = i === 0 ? 1 : i === 5 ? -1 : 0;
    for (const side of [-1, 1]) {
      for (const bay of [-3, 3]) slab(car, glass, bay, 2.39, side * 1.365, 2.94, 1.03, 0.008);
      for (const end of [-1, 1]) if (end !== cab) slab(car, glass, end * 7.82, 2.39, side * 1.365, 1.48, 1.04, 0.008);
      for (const centre of [-6, 0, 6]) {
        const stripe = centre === cab * 6 && cab ? red : band;
        slab(car, stripe, centre, 3.0575, side * 1.385, 1.406, 0.185, 0.026);
        for (const sign of [-1, 1]) {
          const node = new T.Group();
          node.position.set(centre + sign * 0.35, 1.065, side * 1.345);
          car.add(node);
          // Red outside, pale interior door liner inside. The pane is clear through both.
          slab(node, red, 0, 0.4, 0, 0.701, 0.8, 0.042);
          slab(node, red, 0, 1.7375, 0, 0.701, 0.155, 0.042);
          for (const jamb of [-1, 1]) slab(node, red, jamb * 0.275, 1.23, 0, 0.151, 0.86, 0.042);
          slab(node, stripe, 0, 1.8575, 0, 0.701, 0.085, 0.043);
          slab(node, trim, -sign * 0.342, 0.905, 0, 0.019, 1.81, 0.049);
          slab(node, glass, 0, 1.23, 0, 0.405, 0.866, 0.008);
          if (side === -1) leaves.set(node, sign);
        }
      }
    }
  }
  const sliding: { batch: InstanceType<Three["InstancedMesh"]>; sign: number }[] = [];
  // Batch the repeated fittings and both sets of moving leaves by material within each car.
  // Per-car transforms keep the cars on the tunnel curve.
  for (const car of cars) {
    const fittings = [...car.children];
    const batches = new Map<string, { sign: number; mat: typeof red; transforms: InstanceType<Three["Matrix4"]>[] }>();
    for (const fitting of fittings) {
      const sign = leaves.get(fitting) ?? 0;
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
  // Reuse the travel cabin's meshes and textures, without adding its separate scene lights to the station.
  const ride = buildMarunouchiRideCabin(low, true);
  const liningDoors: { mesh: InstanceType<Three["Mesh"]>; dir: number }[] = [];
  for (const part of [...ride.cabin.children]) {
    if (!(part instanceof T.Mesh)) continue;
    part.removeFromParent();
    const positions = part.geometry.getAttribute("position");
    for (let i = 0; i < positions.count; i++) {
      // Match the exterior's 1.90 m lintel and keep the crown inside the shell.
      const y = positions.getY(i);
      if (y > 1.66) positions.setY(i, y <= 1.86 ? 1.66 + (y - 1.66) * 1.2 : 1.9 + (y - 1.86) * 0.61);
      if (y > 1.86) {
        const x = positions.getX(i);
        const limit = 1.47 - (y - 1.86) * 0.92;
        positions.setX(i, Math.sign(x) * Math.min(Math.abs(x), limit));
      }
    }
    const layouts = new Map<number, typeof part.geometry>();
    for (const [i, car] of cars.entries()) {
      const mesh = part.clone();
      const cab = i === 0 ? -1 : i === 5 ? 1 : 0;
      // Compress only the end bay past the last doorway, leaving all six door centres fixed.
      if (layouts.has(cab)) mesh.geometry = layouts.get(cab)!;
      else if (!part.name.startsWith("door-")) {
        // The last cab can take the source geometry once both other layouts exist.
        mesh.geometry = cab === 1 ? part.geometry : part.geometry.clone();
        layouts.set(cab, mesh.geometry);
        const v = mesh.geometry.getAttribute("position");
        for (let j = 0; j < v.count; j++) {
          const z = v.getZ(j), end = Math.sign(z);
          if (Math.abs(z) > 6.7) v.setZ(j, end * (6.7 + (Math.abs(z) - 6.7) * (end === cab ? 0.42 : 0.79)));
        }
      }
      mesh.scale.x = 0.88;
      mesh.rotation.y = -Math.PI / 2;
      mesh.position.y = 1.065;
      car.add(mesh);
      if (mesh.name.startsWith("door-left")) liningDoors.push({ mesh, dir: mesh.name.endsWith("-a") ? 1 : -1 });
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
    for (const bay of [-3, 3]) for (const side of [-1, 1]) volume(x + bay, carZ + side * 1.02, 4.14, 0.54, "car");
    for (const sign of [-1, 1]) volume(x + sign * ((i === 0 && sign === 1) || (i === 5 && sign === -1) ? 7.71 : 8.26), carZ, 0.1, 2.78, "car");
  }
  let clock = 0, open = false, standing = false, service = "";
  function update(elapsed: number) {
    clock = elapsed;
    const scheduled = trainAt(elapsed, -1);
    // A late shell must wait offstage for the next approach, with the platform sealed.
    if (!scheduled && fitted && !loaded) {
      loaded = true;
      gates.setReady(-1, true);
    }
    const pose = loaded ? scheduled : null;
    // Never reveal a new group of passengers during a stop or approach.
    if (!scheduled && passengers) {
      cars[2]!.add(passengers);
      passengers = null;
    }
    gates.update(elapsed);
    const opening = openings[0]!;
    open = canBoardReturnTrain({ elapsed, platform: 2, opening, trainLoaded: loaded, gate: { opening, open: gates.opened(-1) } });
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
    for (const { mesh, dir } of liningDoors) mesh.position.x = dir * 0.71 * (pose?.open ?? 0);
    for (const { batch, sign } of sliding) batch.position.x = sign * 0.71 * (pose?.open ?? 0);
  }
  async function load() {
    const [lead, middle] = await Promise.all([
      catalogPart(new URL("../gteki/assets/m2000-lead.glb", import.meta.url)),
      catalogPart(new URL("../gteki/assets/m2000-mid.glb", import.meta.url)),
    ]);
    if (disposed) {
      disposePlacement(lead);
      disposePlacement(middle);
      return;
    }
    cars.forEach((car, i) => {
      const shell = (i === 0 || i === 5 ? lead : middle).clone();
      shell.rotation.y = i === 5 ? -Math.PI / 2 : Math.PI / 2;
      car.add(shell);
    });
    fitted = true;
    update(clock);
    const group = await ride.loadPassengers();
    if (group && !disposed) {
      group.scale.x = 0.88;
      group.rotation.y = -Math.PI / 2;
      group.position.y = 1.065;
      passengers = group;
    }
  }
  function start() {
    return pending ??= load().catch(error => console.error("M03 platform 2 presentation", error));
  }
  update(0);
  const nearest = (x: number) => Math.round((51 - x) / 6);
  function boarding(p: Position, inside: boolean) {
    const door = nearest(p.x), x = openings[door];
    if (!loaded || x === undefined || Math.abs(p.z - deck) > 0.15) return null;
    if (inside) {
      if (trainAt(clock, -1)?.phase !== "closed" || p.y < 1.16 || p.y > 3.86) return null;
    } else if (!open || Math.abs(p.x - x) > halfDoor || p.y < 3.86 || p.y > 4.65) return null;
    return { track: 2, door, car: Math.floor(door / 3), service };
  }
  return {
    root, walkable, colliders, update, start,
    dispose() { disposed = true; ride.dispose(); },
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
