// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
// Car walls for generated lift rides (2026-12-16 JST): fitted to the car buildConnectors generates, clear of every
// shaft door part, closed only with the rider and the camera inside them, and open at both ends of a ride, on the
// reported shaft's coordinates and the ride's own timing.
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { WALKER_BODY } from "@gteki/scene-api";
import { buildConnectors, buildElevator } from "./greyboxConnectors.ts";
import { FOLLOW, FOV } from "./followCamera.ts";
import { LiftRide, planLiftRide, verticalRun, type LiftShaft } from "./walkLift.ts";
import { carCameraBox, carCameraPose } from "./walkLiftCamera.ts";
import { CAB_CLOSE_S, CAB_OPEN_S, buildCabWalls, cabLayout, cabSecure, createLiftCab, deckInstances, measureCar, nearReach, type CabFrame, type LiftCab } from "./walkLiftCab.ts";
import { createSyntheticBundle, syntheticEdge } from "../../../../packages/navigation/src/fixtures.ts";

const RADIUS = WALKER_BODY.radiusM, DT = 1 / 60, TIERS = ["high", "low"] as const;

// One generated shaft with stops at 0 and 4 m (greyboxConnectors.test.ts deckStation).
function deckStation() {
  const station = createSyntheticBundle([
    syntheticEdge("lift", "start", "upper", { mode: "elevator", attributes: { sceneGap: true } }),
    syntheticEdge("hall-low", "start", "a", { mode: "walk" }),
    syntheticEdge("hall-high", "upper", "upper-2", { mode: "walk" }),
  ]);
  const at: Record<string, { x: number; y: number; z: number }> = { start: { x: 0, y: 0, z: 0 }, upper: { x: 0, y: 0, z: 4 }, a: { x: 3, y: 0, z: 0 }, "upper-2": { x: 0.6, y: 3, z: 4 } };
  for (const node of station.nodes) if (at[node.id]) node.position = at[node.id]!;
  return station;
}
const build = (tier: "high" | "low") => buildConnectors(deckStation(), () => true, { hasFloor: () => false, nearMesh: () => false }, tier);
const carOf = (tier: "high" | "low") => measureCar(build(tier).liftDecks!.mesh.geometry.getAttribute("position").array)!;
const cabOf = () => createLiftCab(build("high").liftDecks!.mesh)!;

// The reported ride's shaft (walkLiftCamera.test.ts): renderer centre (-3.94, -3.67), stops 7.8 m apart.
const SHAFT: LiftShaft = { x: -3.94, z: -3.67, stops: [{ y: -9.3, names: [] }, { y: -1.5, names: [] }], trips: [] };
const FIRST_PERSON_NEAR = nearReach(FOV.firstPerson, 16 / 9, 0.05);
const frameOf = (cab: LiftCab, deckY: number, actor: { x: number; z: number }, camera: { x: number; z: number }, remainingS: number, options: { dt?: number; snap?: boolean; near?: number } = {}): CabFrame =>
  Object.assign(cab.frame, { centre: SHAFT, deckY, actor, radius: RADIUS, camera, nearReach: options.near ?? FIRST_PERSON_NEAR, remainingS, dt: options.dt ?? DT, snap: options.snap ?? false });

describe("fit to the generated car", () => {
  it("measures the car's deck top, roof underside and plan halves from its own deck geometry", () => {
    for (const tier of TIERS) {
      const car = carOf(tier);
      expect(car.deckHalf, tier).toBeCloseTo(1.04, 5);
      expect(car.deckTop, tier).toBeCloseTo(0.003, 5);
      expect(car.roofHalf, tier).toBeCloseTo(1, 5);
      expect(car.roofUnder, tier).toBeCloseTo(2.26, 5);
      expect(car.top, tier).toBeCloseTo(2.32, 5);
    }
    expect(measureCar([])).toBeNull();
    expect(createLiftCab(undefined)).toBeNull();
    expect(createLiftCab({})).toBeNull();
  });

  it("stays inside the roof edge and over the deck, clear of every jamb, header, threshold and post of the shaft", () => {
    for (const tier of TIERS) {
      const car = carOf(tier), layout = cabLayout(car)!, p = buildCabWalls(layout).position;
      let extent = 0, inner = Infinity, low = Infinity, high = -Infinity;
      for (let i = 0; i < p.length; i += 3) {
        const plan = Math.max(Math.abs(p[i]!), Math.abs(p[i + 2]!));
        extent = Math.max(extent, plan); inner = Math.min(inner, plan);
        low = Math.min(low, p[i + 1]!); high = Math.max(high, p[i + 1]!);
      }
      expect(extent, tier).toBeLessThan(car.roofHalf);
      expect(low, tier).toBeGreaterThanOrEqual(car.deckTop - 1e-9);
      // Tucked up into the roof slab (no slit of the shaft under it) and never above its top.
      expect(high, tier).toBeGreaterThan(car.roofUnder);
      expect(high, tier).toBeLessThanOrEqual(car.top);
      // The handrail's inner face is the walls' innermost reach.
      expect(inner, tier).toBeCloseTo(layout.reach, 9);
      // A door on every face at the largest offset the shaft allows: every shaft part lies wholly beyond the walls.
      const parts = buildElevator(new THREE.Vector3(0, 0, 0), [{ y: 0, face: 0, offset: 0.65 }, { y: 4, face: 1, offset: -0.65 }, { y: 8, face: 2, offset: 0.65 }, { y: 12, face: 3, offset: -0.65 }], tier);
      for (const part of parts) {
        let clear = -Infinity;
        for (const [axis, sign] of [[0, 1], [0, -1], [2, 1], [2, -1]] as const) {
          let near = Infinity;
          for (let i = axis; i < part.position.length; i += 3) near = Math.min(near, sign * part.position[i]!);
          clear = Math.max(clear, near);
        }
        expect(clear, `${tier} ${part.material}`).toBeGreaterThan(extent + 0.02);
      }
    }
  });

  it("finds a ride's deck instance by the ride's own shaft centre, and none for a shaft without one", () => {
    const result = build("high"), run = verticalRun(result.pathByEdge.get("lift")!)!;
    const here = { x: run.x, z: run.z }, elsewhere = { x: run.x + 5, z: run.z };
    const found = deckInstances([here, elsewhere], result.liftDecks!.mesh);
    expect(found.get(here)).toBe(0);
    expect(found.has(elsewhere)).toBe(false);
    expect(deckInstances([here], undefined).size).toBe(0);
  });
});

describe("rider and camera inside", () => {
  it("keeps every in-car follow pose's near sphere inside the walls' reach", () => {
    const car = carOf("high"), layout = cabLayout(car)!;
    const box = carCameraBox(SHAFT, -9.3, car.deckHalf, car.top, FOLLOW.clearance)!;
    const views: [number, number][] = [[FOV.follow, 0.46], [FOV.follow, 1], [FOV.follow, 16 / 9], [FOV.follow, 2.6], [FOV.firstPerson, 2.4]];
    for (const [fov, aspect] of views) for (const near of [0.05, 0.1]) {
      const reach = nearReach(fov, aspect, near);
      for (let yaw = -Math.PI; yaw <= Math.PI; yaw += Math.PI / 29) for (const elevation of [-0.4, 0, 0.3, 1]) for (const wanted of [0.8, 1.9, 9]) {
        const pose = carCameraPose(box, -9.3 + 0.56, yaw, elevation, wanted, FOLLOW.fadeStart, 1.2);
        expect(cabSecure(layout, SHAFT, pose.position, reach), `${fov} ${aspect} ${near} ${yaw}`).toBe(true);
      }
    }
    // The rider settled on the car centre is inside; at the edge of where the floor buttons are offered it is not yet.
    expect(cabSecure(layout, SHAFT, SHAFT, RADIUS)).toBe(true);
    expect(cabSecure(layout, SHAFT, { x: SHAFT.x + 0.74, z: SHAFT.z }, RADIUS)).toBe(false);
  });

  it("closed, has nothing between any in-car camera and the rider's head; a camera outside is blocked (control)", () => {
    const car = carOf("high"), cab = cabOf(), deckY = -9.3;
    cab.step(frameOf(cab, deckY, SHAFT, SHAFT, 5, { snap: true }));
    expect(cab.closure).toBe(1);
    cab.mesh.updateMatrixWorld(true);
    const ray = new THREE.Raycaster();
    const blocked = (from: THREE.Vector3, to: THREE.Vector3) => {
      ray.set(from, to.clone().sub(from).normalize());
      ray.near = 0; ray.far = from.distanceTo(to);
      return ray.intersectObject(cab.mesh, false).length > 0;
    };
    const box = carCameraBox(SHAFT, deckY, car.deckHalf, car.top, FOLLOW.clearance)!;
    for (const sx of [-1, 0, 1]) for (const sz of [-1, 0, 1]) for (const y of [box.floorY, (box.floorY + box.topY) / 2, box.topY]) for (const head of [0.56, WALKER_BODY.eyeM]) {
      expect(blocked(new THREE.Vector3(box.x + sx * box.half, y, box.z + sz * box.half), new THREE.Vector3(SHAFT.x, deckY + head, SHAFT.z))).toBe(false);
    }
    expect(blocked(new THREE.Vector3(SHAFT.x + 0.3, deckY + 1.2, SHAFT.z + 1.6), new THREE.Vector3(SHAFT.x, deckY + 0.56, SHAFT.z))).toBe(true);
  });

  it("stays open while the follow camera is outside, closes once it is inside, and opens at once if it leaves", () => {
    const cab = cabOf(), outside = { x: SHAFT.x + 0.3, z: SHAFT.z + 1.6 }, inside = { x: SHAFT.x + 0.74, z: SHAFT.z - 0.74 };
    const near = nearReach(FOV.follow, 16 / 9, 0.1);
    for (let i = 0; i < 60; i++) cab.step(frameOf(cab, -9.3, SHAFT, outside, 5, { near }));
    expect(cab.closure).toBe(0);
    expect(cab.mesh.visible).toBe(false);
    for (let i = 0; i <= Math.ceil(CAB_CLOSE_S / DT); i++) cab.step(frameOf(cab, -9.3, SHAFT, inside, 5, { near }));
    expect(cab.closure).toBe(1);
    expect(cab.mesh.visible).toBe(true);
    expect(cab.step(frameOf(cab, -9.3, SHAFT, outside, 5, { near }))).toBe(0);
    expect(cab.mesh.visible).toBe(false);
  });

  it("is open in the middle of every face until fully closed, and rewrites its vertices only while it moves", () => {
    const cab = cabOf(), deckY = -9.3, ray = new THREE.Raycaster();
    // Level rays from the car centre through each face, 5 cm off its middle (where the two leaves meet).
    const through = () => {
      cab.mesh.updateMatrixWorld(true);
      return [[1, 0.05], [-1, 0.05], [0.05, 1], [0.05, -1]].map(([dx, dz]) => {
        ray.set(new THREE.Vector3(SHAFT.x, deckY + 1.2, SHAFT.z), new THREE.Vector3(dx!, 0, dz!).normalize());
        ray.near = 0; ray.far = 2;
        return ray.intersectObject(cab.mesh, false).length > 0;
      });
    };
    for (const step of [0.5, 0.4]) cab.step(frameOf(cab, deckY, SHAFT, SHAFT, 5, { dt: step * CAB_CLOSE_S }));
    expect(cab.closure).toBeCloseTo(0.9, 9);
    expect(through()).toEqual([false, false, false, false]);
    cab.step(frameOf(cab, deckY, SHAFT, SHAFT, 5, { dt: CAB_CLOSE_S }));
    expect(cab.closure).toBe(1);
    expect(through()).toEqual([true, true, true, true]);
    const position = cab.mesh.geometry.getAttribute("position") as THREE.BufferAttribute, version = position.version;
    for (let i = 0; i < 30; i++) cab.step(frameOf(cab, deckY + i * 0.02, SHAFT, SHAFT, 5));
    expect(position.version).toBe(version);
    expect(cab.mesh.position.y).toBeCloseTo(deckY + 29 * 0.02, 9);
  });
});

describe("a ride on the reported shaft", () => {
  /** Ride one trip at 60 fps in first person (camera over the feet); the walls follow the deck as greyboxConnectors moves it. */
  function ride(from: number, to: number, offset: { x: number; z: number }, snap = false) {
    const cab = cabOf(), trip = { from: SHAFT.stops[from]!, to: SHAFT.stops[to]! };
    const start = { x: SHAFT.x + offset.x, y: trip.from.y, z: SHAFT.z + offset.z };
    const plan = planLiftRide(SHAFT, trip, start, trip.to.y), rider = new LiftRide();
    rider.start(plan);
    const low = SHAFT.stops[0]!.y, high = SHAFT.stops.at(-1)!.y;
    const frames: { y: number; remainingS: number; closure: number; secure: boolean; visible: boolean }[] = [];
    for (let released = false; !released;) {
      const at = rider.step(DT)!;
      released = !rider.plan;
      const remainingS = released ? 0 : plan.totalS * (1 - rider.progress);
      const closure = released ? cab.step(null) : cab.step(frameOf(cab, Math.min(high, Math.max(low, at.y)), at, at, remainingS, { snap }));
      frames.push({ y: at.y, remainingS, closure, secure: cabSecure(cab.layout, SHAFT, at, RADIUS), visible: cab.mesh.visible });
    }
    return { plan, start, landing: trip.to.y, frames };
  }

  const cases: [string, number, number, { x: number; z: number }, number][] = [
    // From the car centre (as after an earlier ride) there is no settle: closed within the ramp's first 0.08 m.
    ["up from the centre", 0, 1, { x: 0, z: 0 }, 0.08],
    ["down from the centre", 1, 0, { x: 0, z: 0 }, 0.08],
    // From where the walker pressed the button, closed during the settle to the centre, before the car moves.
    ["up from the corner of the button reach", 0, 1, { x: 0.74, z: 0.74 }, 0],
    ["down from an off-centre stance", 1, 0, { x: 0.5, z: -0.3 }, 0],
  ];
  it.each(cases)("%s: closes with the rider inside, stays closed in transit and is open at the landing", (_name, from, to, offset, travel) => {
    const { plan, start, landing, frames } = ride(from, to, offset);
    expect(plan.totalS).toBeGreaterThan(CAB_CLOSE_S + CAB_OPEN_S);
    for (const f of frames) {
      expect(f.closure === 0 || f.secure).toBe(true);
      expect(f.closure).toBeLessThanOrEqual(f.remainingS / CAB_OPEN_S + 1e-9);
      expect(f.visible).toBe(f.closure > 0);
    }
    const closed = frames.findIndex((f) => f.closure === 1);
    expect(closed).toBeGreaterThan(0);
    expect(Math.abs(frames[closed]!.y - start.y)).toBeLessThanOrEqual(travel + 1e-12);
    // Closed through the whole transit: nothing reopens them before the ride's last CAB_OPEN_S.
    expect(frames.slice(closed).filter((f) => f.remainingS > CAB_OPEN_S).every((f) => f.closure === 1)).toBe(true);
    const reopen = frames.findIndex((f, i) => i > closed && f.closure < 1);
    expect(Math.abs(landing - frames[reopen]!.y)).toBeLessThanOrEqual(0.08);
    // Released on the landing with the walls open and hidden.
    expect(frames.at(-1)).toMatchObject({ y: landing, closure: 0, visible: false });
  });

  it("with reduced motion, closes at once and opens at once CAB_OPEN_S before the landing", () => {
    const { frames } = ride(0, 1, { x: 0, z: 0 }, true);
    expect(frames[0]!.closure).toBe(1);
    for (const f of frames) expect(f.closure).toBe(f.remainingS > CAB_OPEN_S ? 1 : 0);
  });

  it("is hidden at once when a ride is cancelled", () => {
    const cab = cabOf();
    for (let i = 0; i < 60; i++) cab.step(frameOf(cab, -9.3, SHAFT, SHAFT, 5));
    expect(cab.mesh.visible).toBe(true);
    cab.hide();
    expect(cab.closure).toBe(0);
    expect(cab.mesh.visible).toBe(false);
    cab.dispose();
    expect(cab.mesh.parent).toBeNull();
  });
});
