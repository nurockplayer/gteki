import { expect, it } from "vitest";
import * as THREE from "three";
import { EscalatorRider, PAWS_AHEAD_M, SETTLE, StepWalker, stepUnder } from "./escalatorRider.ts";
import { cumulativeLengths } from "./walker.ts";

const STEP = 0.4, MPS = 0.5, DT = 1 / 60;

/** A 5 m floor, a 28° ride down and a 5 m floor, over a tread band moving at the guide's speed from phase `phase`. */
function ride(phase: number, frame: (r: { s: number; t: number; stance: ReturnType<EscalatorRider["place"]>; tread: THREE.Vector3 | null }) => void) {
  const top = new THREE.Vector3(5, 0, 0), along = new THREE.Vector3(Math.cos(0.49), -Math.sin(0.49), 0), length = 12;
  const foot = top.clone().addScaledVector(along, length);
  const pts = [new THREE.Vector3(), top, foot, foot.clone().setX(foot.x + 5)], cum = cumulativeLengths(pts);
  const spans = [{ fromS: 5, toS: 11, maxMps: MPS, scales: false, mode: "escalator" as const }, { fromS: 11, toS: 17, maxMps: MPS, scales: false, mode: "escalator" as const }];
  const rider = new EscalatorRider();
  for (let i = 0, s = 4.5; s < 20; i++, s += MPS * DT) {
    const t = i * DT;
    const stance = rider.place({ pts, cum, spans }, s, DT, (near) => {
      const d = near.clone().sub(top).dot(along), offset = (phase + t * MPS) % STEP;
      const tread = top.clone().addScaledVector(along, offset + STEP * Math.round((d - offset) / STEP));
      tread.y -= 0.03;
      return tread;
    });
    const near = stance && top.clone().addScaledVector(along, (phase + t * MPS) % STEP + STEP * Math.round((stance.position.clone().sub(top).dot(along) - (phase + t * MPS) % STEP) / STEP));
    if (near) near.y -= 0.03;
    frame({ s, t, stance, tread: near });
  }
}

it.each([0, 0.1, 0.2, 0.3, 0.39])("keeps the paws centred on one tread for the whole ride (step phase %s m)", (phase) => {
  let settled = 0;
  ride(phase, ({ s, stance, tread }) => {
    if (s < 5 + SETTLE.boardM || s > 17 - SETTLE.leaveM - STEP - 0.05) return;
    settled++;
    expect(stance!.descending).toBe(true);
    if (s > 6.5) expect(stance!.position.y).toBeCloseTo(tread!.y, 2);
    if (s > 6.5) expect(Math.abs(stance!.pitch)).toBeLessThan(0.01);
    expect(stance!.position.x + PAWS_AHEAD_M).toBeCloseTo(tread!.x, 5);
  });
  expect(settled).toBeGreaterThan(1000);
});

it("steps forward on boarding and leaves without a jump", () => {
  let last: THREE.Vector3 | null = null, ended = false;
  ride(0.3, ({ s, stance }) => {
    if (!stance) { ended ||= s > 17; return; }
    expect(stance.aheadM).toBeGreaterThanOrEqual(0);
    if (last) {
      expect(stance.position.x).toBeGreaterThan(last.x);
      expect(stance.position.distanceTo(last)).toBeLessThan(0.03);
    }
    last = stance.position.clone();
  });
  expect(ended).toBe(true);
});

it("tilts nose down while its paws are on two steps, and stands level once both are on one", () => {
  let steepest = 0;
  ride(0.35, ({ s, stance }) => {
    if (stance && s < 5 + SETTLE.boardM) steepest = Math.min(steepest, stance.pitch);
    if (s > 7 && s < 15) expect(Math.abs(stance!.pitch)).toBeLessThan(0.01);
  });
  expect(steepest).toBeLessThan(-0.25);
  expect(steepest).toBeGreaterThan(-0.62);
});

it("finds the step under a free walker, but not beside or past the end of the band", () => {
  const top = new THREE.Vector3(0, 0, 0), stepNear = () => ({ top, velocity: new THREE.Vector3(0.45, 0, 0) });
  expect(stepUnder(new THREE.Vector3(0.15, 0.1, 0.4), stepNear)?.top).toBe(top);
  expect(stepUnder(new THREE.Vector3(0.3, 0, 0), stepNear)).toBeNull();
  expect(stepUnder(new THREE.Vector3(0, 0, 0.8), stepNear)).toBeNull();
  expect(stepUnder(new THREE.Vector3(0, 2, 0), stepNear)).toBeNull();
});

it("stands a still free walker on the steps under its paws, tilted only when they differ", () => {
  // Level steps 0.4 m deep and 0.16 m apart, rising along +X, under a walker on the smooth incline.
  const stepNear = (near: THREE.Vector3) => {
    const k = Math.round(near.x / 0.4);
    return { top: new THREE.Vector3(k * 0.4, k * 0.16, 0), velocity: new THREE.Vector3(0.45, 0, 0) };
  };
  const rest = (x: number, speed: number) => new StepWalker().place(new THREE.Vector3(x, x * 0.4, 0), -Math.PI / 2, speed, 0, stepNear)!;
  const one = rest(1.95, 0), two = rest(2.1, 0);
  expect(one.pitch).toBeCloseTo(0, 6);
  expect(1.95 * 0.4 + one.lift).toBeCloseTo(0.8, 6);
  expect(two.pitch).toBeGreaterThan(0.4);
  expect(rest(2.1, 1).pitch).toBeNull();
});
