// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { describe, expect, it } from "vitest";
import {
  EYE_HEIGHT, angleDiff, counterFronts, forward, planViewpoints, yawOf,
  type CounterBox, type PieceBox, type ViewPlanInput, type ViewPose, type ViewProbe, type Vec3,
} from "./storeInteriorViews.ts";

/** A walled 40 × 60 m floor at y = 10, an escalator well on the aisle, counters in rows either side, a door on the south wall. */
const Y = 10, LEFT = 0, RIGHT = 40, FRONT = 0, BACK = 60;
const well = { minX: 17.9, maxX: 22.1, minZ: 26, maxZ: 38 };
const counters: CounterBox[] = [];
for (let z = 8; z < 56; z += 7) for (const x of [16.6, 23.4, 10.6, 29.4]) {
  if (z > well.minZ - 5 && z < well.maxZ + 5 && Math.abs(x - 20) < 6) continue;
  counters.push({ x, z, w: 1.1, d: 3.6, top: Y + 0.95 });
}
/** Shopper side of each counter in the fixture: towards the main aisle, so the side aisles show one row of backs. */
const facing = (c: CounterBox) => Math.sign(20 - c.x);
/**
 * Display boards as the frontage kit builds them: a fascia band high over the front edge, a full-height opaque back
 * panel on the staff side (the dining counter that filled the 14F frame), goods on the top. None are colliders.
 */
const boardsFor = (flip: number) => counters.flatMap((c): PieceBox[] => {
  const f = facing(c) * flip;
  return [
    { min: [c.x + f * 0.43 - 0.04, Y + 2.07, c.z - 0.9], max: [c.x + f * 0.43 + 0.04, Y + 2.53, c.z + 0.9] },
    { min: [c.x - f * 0.43 - 0.035, Y, c.z - 1.6], max: [c.x - f * 0.43 + 0.035, Y + 2.3, c.z + 1.6] },
    { min: [c.x + f * 0.05 - 0.2, c.top, c.z - 0.6], max: [c.x + f * 0.05 + 0.2, c.top + 0.22, c.z - 0.2] },
    { min: [c.x + f * 0.05 - 0.2, c.top, c.z + 0.2], max: [c.x + f * 0.05 + 0.2, c.top + 0.16, c.z + 0.6] },
  ];
});
const pieces = boardsFor(1);
type Box = { min: Vec3; max: Vec3 };
const counterBox = (c: CounterBox): Box => ({ min: [c.x - c.w / 2, Y, c.z - c.d / 2], max: [c.x + c.w / 2, c.top, c.z + c.d / 2] });
const boxes: Box[] = [
  ...counters.map(counterBox),
  // Balustrades either side of the well.
  { min: [well.minX - 0.05, Y, well.minZ], max: [well.minX + 0.05, Y + 1.1, well.maxZ] },
  { min: [well.maxX - 0.05, Y, well.minZ], max: [well.maxX + 0.05, Y + 1.1, well.maxZ] },
];
const door = { x0: 18, x1: 22 };

function slab(o: Vec3, d: Vec3, b: Box, max: number) {
  let t0 = 0, t1 = max;
  for (let k = 0; k < 3; k++) {
    if (Math.abs(d[k]!) < 1e-9) { if (o[k]! < b.min[k]! || o[k]! > b.max[k]!) return max; continue; }
    let a = (b.min[k]! - o[k]!) / d[k]!, c = (b.max[k]! - o[k]!) / d[k]!;
    if (a > c) [a, c] = [c, a];
    t0 = Math.max(t0, a); t1 = Math.min(t1, c);
    if (t0 > t1) return max;
  }
  return t0;
}
const makeProbe = (solid: readonly Box[]): ViewProbe => ({
  floorAt(x, z, y) {
    if (x < LEFT || x > RIGHT || z < FRONT || z > BACK) return null;
    if (x > well.minX && x < well.maxX && z > well.minZ && z < well.maxZ) return null;
    return Math.abs(y - Y) < 0.35 ? Y : null;
  },
  distance(o, d, max) {
    let best = max;
    for (const b of solid) best = Math.min(best, slab(o, d, b, max));
    // Outer walls, open only through the door on the south (z = BACK) wall.
    for (const [axis, plane] of [[0, LEFT], [0, RIGHT], [2, FRONT], [2, BACK]] as const) {
      if (Math.abs(d[axis]) < 1e-9) continue;
      const t = (plane - o[axis]) / d[axis];
      if (t <= 0 || t >= best) continue;
      const hx = o[0] + d[0] * t;
      if (plane === BACK && axis === 2 && hx > door.x0 && hx < door.x1) continue;
      best = t;
    }
    return best;
  },
});
const probe = makeProbe(boxes);
const input: ViewPlanInput = {
  y: Y, clear: 4.2,
  footprint: [[LEFT, FRONT], [RIGHT, FRONT], [RIGHT, BACK], [LEFT, BACK]],
  aisleX: 20, counters,
  flights: [{ x: 19.05, zMin: 26, zMax: 38, yMin: Y - 4.5, yMax: Y }, { x: 20.95, zMin: 26, zMax: 38, yMin: Y - 4.5, yMax: Y }],
  entrances: [{ point: [20, BACK], inward: [0, -1] }],
  pieces,
};

const insideAny = (p: Vec3) => boxes.some(b => [0, 1, 2].every(k => p[k]! > b.min[k]! - 0.3 && p[k]! < b.max[k]! + 0.3));
const yawOfPose = (p: ViewPose) => yawOf(p.target[0] - p.eye[0], p.target[2] - p.eye[2]);
/** Plan distance from a point to a counter body. */
const gap = (c: CounterBox, x: number, z: number) =>
  Math.hypot(Math.max(Math.abs(x - c.x) - c.w / 2, 0), Math.max(Math.abs(z - c.z) - c.d / 2, 0));
/** First display board on a ray, as a viewer would see it. */
const boardHit = (boards: readonly PieceBox[], o: Vec3, d: Vec3, max: number) => Math.min(max, ...boards.map(b => slab(o, d, b, max)));
const tall = (boards: readonly PieceBox[]) => boards.filter(b => b.max[1] - b.min[1] > 1);
/** Counters in the 16:9 frame (±0.8 rad) within `far`: how many show their open front, how many their back. */
const framed = (pose: ViewPose, front: (c: CounterBox) => number, far = 14) => {
  const yaw = yawOfPose(pose);
  let fronts = 0, backs = 0;
  for (const c of counters) {
    const dx = c.x - pose.eye[0], dz = c.z - pose.eye[2], dist = Math.hypot(dx, dz);
    if (dist > far || Math.abs(angleDiff(yawOf(dx, dz), yaw)) > 0.8) continue;
    if (-front(c) * dx / dist > 0.05) fronts++; else if (-front(c) * dx / dist < -0.2) backs++;
  }
  return { fronts, backs };
};

describe("counterFronts", () => {
  it("reads each counter's shopper side from its fascia and back panel", () => {
    expect(counterFronts(input, probe)).toEqual(counters.map(c => [facing(c), 0]));
  });

  it("follows the boards, not the aisle, when a counter turns its back to the main aisle", () => {
    expect(counterFronts({ ...input, pieces: boardsFor(-1) }, probe)).toEqual(counters.map(c => [-facing(c), 0]));
  });

  it("reads a deep counter (a staff zone behind it) along its depth when its boards say so", () => {
    // 2.1 m deep across x, 1.5 m along z; the fascia hangs over the +x edge.
    const deep: CounterBox = { x: 5, z: 5, w: 2.1, d: 1.5, top: Y + 0.95 };
    const fascia: PieceBox = { min: [5.93 - 0.04, Y + 2.07, 4.33], max: [5.93 + 0.04, Y + 2.53, 5.67] };
    expect(counterFronts({ ...input, counters: [deep], pieces: [fascia] }, probe)).toEqual([[1, 0]]);
  });

  it("without boards, turns away from a shared back, else towards the main aisle", () => {
    const pair: CounterBox[] = [{ x: 12, z: 30, w: 1.1, d: 3.6, top: Y + 0.95 }, { x: 13.1, z: 30, w: 1.1, d: 3.6, top: Y + 0.95 }];
    const lone: CounterBox = { x: 5, z: 50, w: 1.1, d: 3.6, top: Y + 0.95 };
    const all = [...pair, lone];
    expect(counterFronts({ ...input, counters: all, pieces: [] }, makeProbe(all.map(counterBox)))).toEqual([[-1, 0], [1, 0], [1, 0]]);
  });
});

describe("planViewpoints", () => {
  const poses = planViewpoints(input, probe);
  const byId = new Map(poses.map(p => [p.id, p]));

  it("finds all four viewpoints in order on a floor with a flight and a door", () => {
    expect(poses.map(p => p.id)).toEqual(["aisle", "display", "landing", "entrance"]);
  });

  it("stands every eye at eye height on the floor, clear of counters, walls and the well", () => {
    for (const p of poses) {
      expect(p.eye[1] - Y).toBeGreaterThan(EYE_HEIGHT - 0.1);
      expect(p.eye[1] - Y).toBeLessThanOrEqual(EYE_HEIGHT);
      expect(probe.floorAt(p.eye[0], p.eye[2], Y)).toBe(Y);
      expect(insideAny(p.eye)).toBe(false);
      for (let k = 0; k < 8; k++) expect(probe.distance(p.eye, forward(k * Math.PI / 4), 1)).toBeGreaterThanOrEqual(0.5);
    }
  });

  it("aims the aisle view down the floor, not at a wall, a back panel or out of the door", () => {
    const aisle = byId.get("aisle")!, dir = forward(yawOfPose(aisle));
    expect(probe.distance(aisle.eye, dir, 60)).toBeGreaterThan(8);
    expect(probe.distance(aisle.eye, dir, 60)).toBeLessThan(60);
    expect(boardHit(tall(pieces), aisle.eye, dir, 60)).toBeGreaterThan(5);
  });

  it("frames the aisle at three quarters from the shopper side, a near counter off-centre showing its front", () => {
    const aisle = byId.get("aisle")!, yaw = yawOfPose(aisle);
    // Not square to the plan: a turned view converges instead of a flat, symmetric shot.
    const square = Math.min(...[0, 1, 2, 3, 4].map(q => Math.abs(angleDiff(yaw, q * Math.PI / 2))));
    expect(square).toBeGreaterThan(0.15);
    const inFrame = counters.filter(c => Math.abs(angleDiff(yawOf(c.x - aisle.eye[0], c.z - aisle.eye[2]), yaw)) < 0.8);
    const near = inFrame.sort((a, b) => gap(a, aisle.eye[0], aisle.eye[2]) - gap(b, aisle.eye[0], aisle.eye[2]))[0]!;
    expect(gap(near, aisle.eye[0], aisle.eye[2])).toBeGreaterThan(1.2);
    expect(gap(near, aisle.eye[0], aisle.eye[2])).toBeLessThan(3.5);
    expect(facing(near) * (aisle.eye[0] - near.x)).toBeGreaterThan(0);
    expect(Math.abs(angleDiff(yawOf(near.x - aisle.eye[0], near.z - aisle.eye[2]), yaw))).toBeGreaterThan(0.12);
    const shown = framed(aisle, facing);
    expect(shown.fronts).toBeGreaterThanOrEqual(2);
    expect(shown.fronts).toBeGreaterThan(shown.backs);
  });

  it("keeps the escalator well out of the near aisle view", () => {
    const aisle = byId.get("aisle")!, yaw = yawOfPose(aisle);
    for (const f of input.flights) for (const z of [f.zMin, (f.zMin + f.zMax) / 2, f.zMax]) {
      const dx = f.x - aisle.eye[0], dz = z - aisle.eye[2];
      if (Math.hypot(dx, dz) < 14) expect(Math.abs(angleDiff(yawOf(dx, dz), yaw))).toBeGreaterThan(0.6);
    }
  });

  it("looks obliquely along a counter top from its public side, past no back panel", () => {
    const display = byId.get("display")!;
    const c = counters.find(c => Math.abs(display.target[0] - c.x) <= c.w / 2 && Math.abs(display.target[2] - c.z) <= c.d / 2);
    expect(c).toBeDefined();
    expect(display.target[1]).toBeCloseTo(c!.top + 0.18, 5);
    // On the open front, a step or two off the counter, not at arm's length and not across it.
    expect(facing(c!) * (display.eye[0] - c!.x)).toBeGreaterThan(c!.w / 2 + 0.5);
    expect(gap(c!, display.eye[0], display.eye[2])).toBeGreaterThan(1.2);
    expect(gap(c!, display.eye[0], display.eye[2])).toBeLessThan(3.5);
    // Oblique: neither square to the counter front nor straight along it.
    const yaw = yawOfPose(display), square = Math.abs(angleDiff(yaw, yawOf(-facing(c!), 0)));
    expect(square).toBeGreaterThan(0.35);
    expect(square).toBeLessThan(1.3);
    // Nothing opaque between the eye and the goods, and no board filling the middle of the frame.
    const to = display.target.map((v, k) => v - display.eye[k]!) as [number, number, number];
    const len = Math.hypot(...to);
    expect(boardHit(tall(pieces), display.eye, [to[0] / len, to[1] / len, to[2] / len], len)).toBe(len);
    expect(boardHit(tall(pieces), display.eye, forward(yaw), 6)).toBeGreaterThan(2.2);
  });

  it("moves the display view to the other side when the boards say the front is there", () => {
    const flipped = boardsFor(-1);
    const display = planViewpoints({ ...input, pieces: flipped }, probe).find(p => p.id === "display")!;
    const c = counters.find(c => Math.abs(display.target[0] - c.x) <= c.w / 2 && Math.abs(display.target[2] - c.z) <= c.d / 2)!;
    expect(-facing(c) * (display.eye[0] - c.x)).toBeGreaterThan(c.w / 2 + 0.5);
    const to = display.target.map((v, k) => v - display.eye[k]!) as [number, number, number];
    const len = Math.hypot(...to);
    expect(boardHit(tall(flipped), display.eye, [to[0] / len, to[1] / len, to[2] / len], len)).toBe(len);
    const aisle = planViewpoints({ ...input, pieces: flipped }, probe).find(p => p.id === "aisle")!;
    const shown = framed(aisle, c => -facing(c));
    expect(shown.fronts).toBeGreaterThan(shown.backs);
  });

  it("stands off the escalator mouth and looks back at the flights for the landing", () => {
    const landing = byId.get("landing")!;
    expect(Math.abs(landing.eye[2] - 38)).toBeGreaterThan(3);
    expect(Math.abs(landing.eye[2] - 38)).toBeLessThan(7);
    expect(Math.sign(landing.target[2] - landing.eye[2])).toBe(-1);
  });

  it("stands just inside the door looking into the store for the entrance", () => {
    const entrance = byId.get("entrance")!;
    expect(entrance.eye[2]).toBeLessThan(BACK);
    expect(BACK - entrance.eye[2]).toBeLessThan(3.5);
    expect(entrance.target[2]).toBeLessThan(entrance.eye[2]);
  });

  it("omits the landing and entrance on a floor with no flight or door here", () => {
    const ids = planViewpoints({ ...input, flights: [], entrances: [] }, probe).map(p => p.id);
    expect(ids).toEqual(["aisle", "display"]);
  });

  it("still finds an aisle and a display without display boards", () => {
    const ids = planViewpoints({ ...input, pieces: undefined }, probe).map(p => p.id);
    expect(ids).toEqual(["aisle", "display", "landing", "entrance"]);
  });

  it("offers nothing where the floor cannot be stood on", () => {
    expect(planViewpoints(input, { ...probe, floorAt: () => null })).toEqual([]);
  });

  it("keeps its ray budget bounded", () => {
    let calls = 0;
    planViewpoints(input, { floorAt: probe.floorAt, distance: (o, d, m) => { calls++; return probe.distance(o, d, m); } });
    expect(calls).toBeLessThan(30000);
  });
});
