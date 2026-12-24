// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
// Sealed lift-ride view (2026-12-16 JST): a ride's frame is drawn from the car's own parts only while the walls are
// fully closed and the camera is inside them, which then hide everything outside the car; the camera's layers are its
// own again after every draw, and every other frame (open car, no ride, picking) is untouched.
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { WALKER_BODY } from "@gteki/scene-api";
import { buildConnectors } from "./greyboxConnectors.ts";
import { FOV } from "./followCamera.ts";
import { LiftRide, planLiftRide, type LiftShaft } from "./walkLift.ts";
import { CAB_CLOSE_S, CAB_OPEN_S, LIFT_CAB_LAYER, createLiftCab, drawCabView, joinCabLights, joinCabView, nearReach, type CabFrame, type LiftCab } from "./walkLiftCab.ts";
import { createSyntheticBundle, syntheticEdge } from "../../../../packages/navigation/src/fixtures.ts";

const RADIUS = WALKER_BODY.radiusM, DT = 1 / 60;

// One generated shaft with stops at 0 and 4 m (walkLiftCab.test.ts, greyboxConnectors.test.ts deckStation).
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
const decksOf = () => buildConnectors(deckStation(), () => true, { hasFloor: () => false, nearMesh: () => false }, "high").liftDecks!.mesh;

// The reported ride's shaft: renderer centre (-3.94, -3.67), stops 7.8 m apart.
const SHAFT: LiftShaft = { x: -3.94, z: -3.67, stops: [{ y: -9.3, names: [] }, { y: -1.5, names: [] }], trips: [] };
const LOW = SHAFT.stops[0]!.y;
/** The explorer camera's near plane (0.05) at the first-person and follow fields of view. */
const NEARS = [nearReach(FOV.firstPerson, 16 / 9, 0.05), nearReach(FOV.follow, 16 / 9, 0.05)];
const NEAR = NEARS[0]!;
const frameOf = (cab: LiftCab, deckY: number, actor: { x: number; z: number }, camera: { x: number; z: number }, remainingS: number, options: { dt?: number; snap?: boolean } = {}): CabFrame =>
  Object.assign(cab.frame, { centre: SHAFT, deckY, actor, radius: RADIUS, camera, nearReach: NEAR, remainingS, dt: options.dt ?? DT, snap: options.snap ?? false });
const closedCab = (decks = decksOf()) => {
  const cab = createLiftCab(decks)!;
  cab.step(frameOf(cab, LOW, SHAFT, SHAFT, 10, { snap: true }));
  return cab;
};
const camera = (dx: number, height: number, dz: number) => ({ x: SHAFT.x + dx, y: LOW + height, z: SHAFT.z + dz });

/** `n` directions spread evenly over the sphere (golden-angle spiral). */
function sphere(n: number): THREE.Vector3[] {
  const out: THREE.Vector3[] = [];
  for (let i = 0; i < n; i++) {
    const y = 1 - (2 * (i + 0.5)) / n, r = Math.sqrt(1 - y * y), a = i * Math.PI * (3 - Math.sqrt(5));
    out.push(new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r));
  }
  return out;
}

/** Rays from `from` that leave the car: no wall, deck or roof (with the deck's own material and sides) in the way. */
function escapes(cab: LiftCab, decks: THREE.InstancedMesh, from: { x: number; y: number; z: number }): number {
  const deck = new THREE.Mesh(decks.geometry, decks.material);
  deck.position.set(SHAFT.x, cab.mesh.position.y, SHAFT.z);
  deck.updateMatrixWorld(true);
  cab.mesh.updateMatrixWorld(true);
  const ray = new THREE.Raycaster(), origin = new THREE.Vector3(from.x, from.y, from.z);
  let out = 0;
  for (const direction of sphere(1500)) {
    ray.set(origin, direction);
    if (!ray.intersectObjects([cab.mesh, deck], false).length) out++;
  }
  return out;
}

describe("sealed view", () => {
  it("holds only while the walls are fully closed and the camera's near sphere is inside them, over the deck and under the roof", () => {
    const cab = createLiftCab(decksOf())!, inside = camera(0.2, 1.3, -0.1);
    expect(cab.sealedView(inside, NEAR)).toBe(false);
    const closing: boolean[] = [];
    while (cab.closure < 1) {
      cab.step(frameOf(cab, LOW, SHAFT, inside, 10));
      closing.push(cab.sealedView(inside, NEAR));
    }
    // Every partly closed frame draws the station; the frame the leaves meet is the first sealed one.
    expect(closing.length).toBeGreaterThan(1);
    expect(closing.slice(0, -1).every((s) => !s)).toBe(true);
    expect(closing.at(-1)).toBe(true);

    const reach = cab.layout.reach;
    for (const near of NEARS) {
      const edge = reach - near;
      expect(cab.sealedView(camera(edge - 0.01, 1.3, edge - 0.01), near)).toBe(true);
      expect(cab.sealedView(camera(edge + 0.01, 1.3, 0), near)).toBe(false);
      expect(cab.sealedView(camera(0, 1.3, -(edge + 0.01)), near)).toBe(false);
      // Over the deck top and under the roof's underside by the near sphere (deck top 0.003, roof underside 2.26).
      expect(cab.sealedView(camera(0, 0.003 + near + 0.01, 0), near)).toBe(true);
      expect(cab.sealedView(camera(0, 0.003 + near - 0.01, 0), near)).toBe(false);
      expect(cab.sealedView(camera(0, 2.26 - near - 0.01, 0), near)).toBe(true);
      expect(cab.sealedView(camera(0, 2.26 - near + 0.01, 0), near)).toBe(false);
    }
    // The camera is measured against the car where it is this frame, not where the ride began.
    cab.step(frameOf(cab, LOW + 3, SHAFT, inside, 10));
    expect(cab.sealedView(inside, NEAR)).toBe(false);
    expect(cab.sealedView({ ...inside, y: inside.y + 3 }, NEAR)).toBe(true);
    // Opening for the landing, and a cancelled ride, end it on that frame.
    cab.step(frameOf(cab, LOW + 3, SHAFT, inside, CAB_OPEN_S / 2));
    expect(cab.closure).toBeLessThan(1);
    expect(cab.sealedView({ ...inside, y: inside.y + 3 }, NEAR)).toBe(false);
    const again = closedCab();
    expect(again.sealedView(inside, NEAR)).toBe(true);
    again.hide();
    expect(again.sealedView(inside, NEAR)).toBe(false);
  });

  it("closed, hides everything outside the car from every sealed camera; partly closed, it does not (control)", () => {
    const decks = decksOf(), cab = closedCab(decks), edge = cab.layout.reach - NEAR - 0.005;
    const cameras = [camera(0.013, 1.3, -0.021), camera(0.07, 0.25, 0.05), camera(-0.05, 2.05, 0.11), camera(edge, 1.2, edge), camera(-edge, 0.6, edge), camera(edge, 1.9, -edge)];
    for (const at of cameras) {
      expect(cab.sealedView(at, NEAR)).toBe(true);
      expect(escapes(cab, decks, at)).toBe(0);
    }
    // Half closed: the middle of every face is open, so the station must still be drawn.
    const half = createLiftCab(decks)!;
    half.step(frameOf(half, LOW, SHAFT, cameras[0]!, 10, { dt: CAB_CLOSE_S / 2 }));
    expect(half.closure).toBeCloseTo(0.5, 6);
    expect(half.sealedView(cameras[0]!, NEAR)).toBe(false);
    expect(escapes(half, decks, cameras[0]!)).toBeGreaterThan(100);
  });

  it.each([["up", 0, 1], ["down", 1, 0]] as const)("rides %s sealed from the frame the walls meet until they part, at two camera heights", (_name, from, to) => {
    for (const lift of [1.25, 1.8]) {
      const cab = createLiftCab(decksOf())!, trip = { from: SHAFT.stops[from]!, to: SHAFT.stops[to]! };
      const plan = planLiftRide(SHAFT, trip, { x: SHAFT.x + 0.4, y: trip.from.y, z: SHAFT.z - 0.3 }, trip.to.y), rider = new LiftRide();
      rider.start(plan);
      const frames: { closure: number; sealed: boolean; remainingS: number }[] = [];
      for (let released = false; !released;) {
        const at = rider.step(DT)!;
        released = !rider.plan;
        const remainingS = released ? 0 : plan.totalS * (1 - rider.progress);
        // The deck follows the rider between the stops (greyboxConnectors' deck update); the camera rides over it.
        const deckY = Math.min(SHAFT.stops[1]!.y, Math.max(LOW, at.y)), view = { x: SHAFT.x - 0.35, y: deckY + lift, z: SHAFT.z + 0.4 };
        const closure = released ? cab.step(null) : cab.step(frameOf(cab, deckY, at, view, remainingS));
        frames.push({ closure, sealed: cab.sealedView(view, NEAR), remainingS });
      }
      for (const f of frames) expect(f.sealed).toBe(f.closure === 1);
      expect(frames.filter((f) => f.remainingS > CAB_OPEN_S + 0.5).slice(60).every((f) => f.sealed)).toBe(true);
      expect(frames.at(-1)).toMatchObject({ closure: 0, sealed: false });
    }
  });
});

describe("drawing the sealed view", () => {
  function scene() {
    const root = new THREE.Scene(), station = new THREE.Mesh(new THREE.BoxGeometry()), cab = closedCab();
    const avatar = new THREE.Group(), body = new THREE.Mesh(new THREE.BoxGeometry()), paw = new THREE.Mesh(new THREE.PlaneGeometry());
    const hemi = new THREE.HemisphereLight(), lamp = new THREE.PointLight(), off = new THREE.PointLight(), decks = decksOf();
    // A light the explorer camera does not see (another view's layer) stays out of the sealed frame as well.
    off.layers.set(2);
    avatar.add(body, paw);
    station.add(lamp, off);
    root.add(station, avatar, hemi, cab.mesh, decks);
    return { root, station, cab, avatar, body, paw, hemi, lamp, off, decks };
  }

  it("draws the car, its rider and every light alone, and nothing of the station", () => {
    const s = scene(), view = new THREE.PerspectiveCamera();
    joinCabLights(s.root, view.layers);
    joinCabView(s.cab.mesh);
    joinCabView(s.decks);
    joinCabView(s.avatar);
    const drawn = drawCabView(view, true, () => [s.station, s.cab.mesh, s.decks, s.avatar, s.body, s.paw, s.hemi, s.lamp, s.off].map((o) => o.layers.test(view.layers)));
    expect(drawn).toEqual([false, true, true, true, true, true, true, true, false]);
  });

  it("changes nothing for any other frame: the camera, picking and the joined parts' own layer stay as they were", () => {
    const s = scene(), view = new THREE.PerspectiveCamera(), pick = new THREE.Raycaster();
    view.layers.enable(3);
    const mask = view.layers.mask;
    joinCabLights(s.root, view.layers);
    joinCabView(s.avatar);
    joinCabView(s.cab.mesh);
    for (const o of [s.station, s.cab.mesh, s.avatar, s.body, s.hemi, s.lamp]) {
      expect(o.layers.test(view.layers)).toBe(true);
      expect(o.layers.isEnabled(0)).toBe(true);
      if ((o as THREE.Mesh).isMesh) expect(o.layers.test(pick.layers)).toBe(true);
    }
    expect(drawCabView(view, false, () => view.layers.mask)).toBe(mask);
    expect(drawCabView(view, true, () => view.layers.mask)).toBe(1 << LIFT_CAB_LAYER);
    expect(view.layers.mask).toBe(mask);
    expect(() => drawCabView(view, true, () => { throw new Error("lost context"); })).toThrow("lost context");
    expect(view.layers.mask).toBe(mask);
  });
});
