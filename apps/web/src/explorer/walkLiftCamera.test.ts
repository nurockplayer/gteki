// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
// In-car lift framing (2026-12-16 JST): the camera box, the bounded boom, the framing weight and the route column mask.
import { describe, expect, it } from "vitest";
import { carCameraBox, carCameraPose, carRouteClip, stepCarFraming, type CarCameraBox, type CarPoint, type ClipPlane } from "./walkLiftCamera.ts";
import { LiftRide, planLiftRide, type LiftShaft } from "./walkLift.ts";

// The generated car as greyboxConnectors builds it: deck half 1.04 m, roof top 2.32 m over the deck. The follow rig's
// wall clearance is 0.3 m and its fade starts at 1.0 m (followCamera FOLLOW); the cat's pivot is 0.56 m over its feet.
const DECK_HALF = 1.04, CAR_TOP = 2.32, CLEARANCE = 0.3, FADE_START = 1, PIVOT = 0.56;
// Boom elevations of the cat rig at its default pitch and at the steepest look-down (LOOK_PITCH.min = -1.1, lift 0.138).
const boomElevation = (pitch: number, lift = 0.138) => Math.atan2(-Math.sin(pitch) + lift, Math.cos(pitch));
const E0 = boomElevation(-0.069), E_MAX = boomElevation(-1.1);

const inside = (box: CarCameraBox, p: CarPoint, eps = 1e-9) =>
  Math.abs(p.x - box.x) <= box.half + eps && Math.abs(p.z - box.z) <= box.half + eps && p.y >= box.floorY - eps && p.y <= box.topY + eps;
const distance = (a: CarPoint, b: CarPoint) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const clipped = (planes: ClipPlane[], p: CarPoint) => planes.every(([x, y, z, c]) => x * p.x + y * p.y + z * p.z + c < 0);

describe("car camera box", () => {
  it("is the car less the rig's clearance: 0.74 m plan half, 0.3 m over the deck to 0.3 m under the roof top", () => {
    const box = carCameraBox({ x: -3.94, z: -3.67 }, -1.5, DECK_HALF, CAR_TOP, CLEARANCE)!;
    expect(box.half).toBeCloseTo(0.74, 9);
    expect(box.floorY).toBeCloseTo(-1.2, 9);
    expect(box.topY).toBeCloseTo(0.52, 9);
    expect(carCameraBox({ x: 0, z: 0 }, 0, 0.2, CAR_TOP, CLEARANCE)).toBeNull();
  });
});

describe("in-car boom", () => {
  const box = carCameraBox({ x: -3.94, z: -3.67 }, -1.5, DECK_HALF, CAR_TOP, CLEARANCE)!;
  const headY = -1.5 + PIVOT;

  it("never leaves the car for any yaw, pitch or zoom, and never goes steeper than the user's own steepest boom", () => {
    for (let yaw = -Math.PI; yaw <= Math.PI; yaw += Math.PI / 37) {
      for (const e of [-0.4, 0, E0, 0.6, 1, E_MAX]) {
        for (const wanted of [0.8, 1.9, 4, 9]) {
          const pose = carCameraPose(box, headY, yaw, e, wanted, FADE_START, E_MAX);
          expect(inside(box, pose.position)).toBe(true);
          expect(pose.elevation).toBeLessThanOrEqual(Math.max(e, E_MAX) + 1e-12);
          expect(pose.length).toBeLessThanOrEqual(wanted + 1e-12);
        }
      }
    }
  });

  it("the reported escapes cannot happen: the downward and upward ride cameras both stay in the car", () => {
    // Upward ride camera seen 1.74 m off the shaft centre in plan, outside the car: the boom is held to the car instead.
    const up = carCameraPose(box, headY, Math.atan2(-2.2 + 3.94, -4.42 + 3.67), E0, 1.9, FADE_START, E_MAX);
    expect(inside(box, up.position)).toBe(true);
    expect(Math.max(Math.abs(up.position.x - box.x), Math.abs(up.position.z - box.z))).toBeLessThanOrEqual(0.74 + 1e-9);
  });

  it("keeps the cat unfaded: facing a wall square on it rises to a 1 m boom, across a corner it keeps the user's elevation", () => {
    const square = carCameraPose(box, headY, 0, E0, 1.9, FADE_START, E_MAX);
    expect(square.length).toBeCloseTo(1, 9);
    expect(square.elevation).toBeCloseTo(Math.acos(0.74), 9);
    // The user's yaw is kept: the camera is straight behind the car centre along it.
    expect(square.position.x).toBeCloseTo(box.x, 9);
    expect(square.position.z - box.z).toBeCloseTo(0.74, 9);
    const corner = carCameraPose(box, headY, Math.PI / 4, E0, 1.9, FADE_START, E_MAX);
    expect(corner.elevation).toBeCloseTo(E0, 9);
    expect(corner.length).toBeGreaterThan(1);
    // A short zoom is honoured as is, without a raise.
    expect(carCameraPose(box, headY, 0, E0, 0.6, FADE_START, E_MAX)).toMatchObject({ length: expect.closeTo(0.6, 9), elevation: E0 });
  });

  it("moves continuously as the yaw, pitch and zoom sweep: under 2 cm per fine step, no jump anywhere", () => {
    let last: CarPoint | null = null;
    for (let i = 0; i <= 3600; i++) {
      const yaw = -Math.PI + (2 * Math.PI * i) / 3600;
      const p = carCameraPose(box, headY, yaw, E0, 1.9, FADE_START, E_MAX).position;
      if (last) expect(distance(p, last)).toBeLessThan(0.02);
      last = p;
    }
    last = null;
    for (let i = 0; i <= 2000; i++) {
      const e = -0.5 + (1.7 * i) / 2000;
      const p = carCameraPose(box, headY, 0.3, e, 1.9, FADE_START, E_MAX).position;
      if (last) expect(distance(p, last)).toBeLessThan(0.02);
      last = p;
    }
    last = null;
    for (let i = 0; i <= 8000; i++) {
      const p = carCameraPose(box, headY, 0.3, E0, 0.5 + (8.5 * i) / 8000, FADE_START, E_MAX).position;
      if (last) expect(distance(p, last)).toBeLessThan(0.02);
      last = p;
    }
  });
});

describe("framing weight", () => {
  const dt = 1 / 60;
  it("eases in over the follow lens time, is whole before the car has moved by the clearance, and eases out after", () => {
    let w = 0;
    w = stepCarFraming(w, true, 0, dt, 0.25, CLEARANCE, false);
    expect(w).toBeGreaterThan(0);
    expect(w).toBeLessThan(0.1);
    expect(stepCarFraming(0, true, CLEARANCE, dt, 0.25, CLEARANCE, false)).toBe(1);
    expect(stepCarFraming(0, true, -CLEARANCE, dt, 0.25, CLEARANCE, false)).toBe(1);
    const steps: number[] = [];
    w = 1;
    for (let i = 0; i < 120 && w > 0; i++) steps.push(w = stepCarFraming(w, false, 0, dt, 0.25, CLEARANCE, false));
    expect(w).toBe(0);
    // No explosive release: each frame gives up at most dt/settle of the weight.
    for (let i = 1; i < steps.length; i++) expect(steps[i - 1]! - steps[i]!).toBeLessThanOrEqual(dt / 0.25 + 1e-3);
    expect(stepCarFraming(0.5, true, 0, dt, 0.25, CLEARANCE, true)).toBe(1);
    expect(stepCarFraming(0.5, false, 0, dt, 0.25, CLEARANCE, true)).toBe(0);
  });
});

describe("a whole ride", () => {
  // An invented two-stop shaft 7.8 m tall (the size of the reported ride), ridden down and up from an off-centre stance.
  const shaft: LiftShaft = { x: -3.94, z: -3.67, stops: [{ y: -9.3, names: [] }, { y: -1.5, names: [] }], trips: [] };
  for (const [from, to] of [[1, 0], [0, 1]] as const) {
    it(`frames the car every frame of the ${from ? "down" : "up"} ride, glued to the deck, with no jump`, () => {
      const trip = { from: shaft.stops[from]!, to: shaft.stops[to]! };
      const rider = new LiftRide();
      rider.start(planLiftRide(shaft, trip, { x: shaft.x + 0.5, y: trip.from.y, z: shaft.z - 0.3 }, trip.to.y));
      const dt = 1 / 60, start = rider.plan!.start.y;
      let w = 0, last: CarPoint | null = null, feet = start;
      for (let frame = 0; rider.plan; frame++) {
        feet = rider.step(dt)!.y;
        w = stepCarFraming(w, rider.plan !== null, feet - start, dt, 0.25, CLEARANCE, false);
        const box = carCameraBox(shaft, feet, DECK_HALF, CAR_TOP, CLEARANCE)!;
        const pose = carCameraPose(box, feet + PIVOT, 0.4, E0, 1.9, FADE_START, E_MAX);
        expect(inside(box, pose.position)).toBe(true);
        // Once the car is moving the camera is wholly the in-car one.
        if (rider.plan && Math.abs(feet - start) >= CLEARANCE) expect(w).toBe(1);
        // It moves with the car: never faster than the car's own top speed plus nothing.
        if (last) expect(distance(pose.position, last)).toBeLessThan(1.6 * dt);
        last = pose.position;
        expect(frame).toBeLessThan(60 * 30);
      }
      expect(feet).toBe(trip.to.y);
    });
  }
});

describe("route column mask", () => {
  const column = { x: -3.94, z: -3.67, half: DECK_HALF, lowY: -9.3 - 0.35, highY: -1.5 + CAR_TOP };
  it("clips the ride's own bands inside the shaft column and nothing outside it", () => {
    const planes = carRouteClip(column);
    // The vertical run of the ride at the car centre, top to bottom, and the downward report's camera point.
    for (let y = -9.5; y <= 0.8; y += 0.1) expect(clipped(planes, { x: column.x, y, z: column.z })).toBe(true);
    expect(clipped(planes, { x: -3.56, y: -0.34, z: -2.87 })).toBe(true);
    // The hall just past the car's footprint, and anything over the top car's roof or under the lowest stop, keeps its band.
    expect(clipped(planes, { x: column.x + DECK_HALF + 0.01, y: -1.4, z: column.z })).toBe(false);
    expect(clipped(planes, { x: column.x, y: -1.4, z: column.z - DECK_HALF - 0.01 })).toBe(false);
    expect(clipped(planes, { x: column.x, y: 0.83, z: column.z })).toBe(false);
    expect(clipped(planes, { x: column.x, y: -9.7, z: column.z })).toBe(false);
    expect(clipped(planes, { x: 40, y: -5, z: 12 })).toBe(false);
  });

  it("with no car clips nothing, and keeps six planes so the shader never recompiles between rides", () => {
    const none = carRouteClip(null);
    expect(none).toHaveLength(6);
    expect(carRouteClip(column)).toHaveLength(6);
    for (const p of [{ x: 0, y: 0, z: 0 }, { x: column.x, y: -5, z: column.z }, { x: -1e5, y: 1e5, z: 3 }]) expect(clipped(none, p)).toBe(false);
  });
});
