// Surveyed riding line of the unpaid NWD lift 1F–B1–B2 (MLIT hokonavi E27): the generated ride must stand a 0.30 m body
// clear of the car's west wall and its B2 access fence at all three stops, in both directions, and every straight leg
// from a car node to that line must keep the body clear of every generated fence of its level, without moving any node,
// edge, fence or wall. The expected point is derived here from survey literals, independently of lift-ride-axis.ts.
//
// Walk replay (last real-station test): the walker runs on the scene the explorer actually walks, i.e. the station scene
// after Explorer.loadStation's live step (apps/web/src/explorer/liveScene.ts via packages/godot/src/navmesh-greybox.ts
// makeGreybox): stairwell cut, runtime greybox, and the generated lift shafts with their walk-only stop squares, door
// openings and collision walls (greyboxConnectors.ts, fed by the scene root's liftDoorApproaches and liftRideAxes).
// fence-slide-probe.ts openStation loads the station alone: it has no runtime connector floor, so a B1 car node has no
// ground there and the walker can never leave it. Nothing is added to that scene here.
import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";
import { WALKER_BODY, type StationScene } from "@gteki/scene-api";
import type { StationBundle } from "@gteki/schema";
import { loadShinjukuBundle } from "../data/bundle.ts";
import planJson from "../data/plan.json" with { type: "json" };
import generated from "../scene/fare-restricted.generated.json" with { type: "json" };
import { buildStation } from "../scene/build.ts";
import { buildScene } from "../gteki/scene.ts";
import type { Plan, XY } from "../scene/layout.ts";
import { checkLiftRideAxes, LIFT_RIDE_MARGIN_M, LIFT_RIDE_SHIFT_MAX_M, liftRideAxes } from "../scene/lift-ride-axis.ts";
import { prepareRayTrees } from "../../../apps/web/src/explorer/meshBvh.ts";
import { makeGreybox } from "../../../packages/godot/src/navmesh-greybox.ts";
import { replayEnvironment } from "./fare-replay-audit.ts";

// ---- Survey literals (graph.json, plan.json), pinned here rather than read from the receipt ----
const SOURCE = "mlit-hokonavi-e27-nwd";
const UP_B2_B1 = "e:02f4e95f96b745f586ce2fa10929f40e", UP_B1_1F = "e:ed7e56a8e6234197be06280fcb24aecc";
const STOPS = [
  { level: "B2", z: -16.2, node: "n:8f02ce2fdd65421e8c6b5b6e7a36aa5f", at: { x: -4.04, y: 4.12 }, car: "bde84aaa74d84a209ccd153fe0404f17" },
  { level: "B1", z: -7.8, node: "n:cbaeded02c114348a1bd8d0c0590584c", at: { x: -3.95, y: 3.68 }, car: "36e38f0570354533a62a03df2b52e9bf" },
  { level: "1", z: 0, node: "n:5b824a37524e4fd8abbe9cfa07654556", at: { x: -3.84, y: 3.22 }, car: "f1d162d0c5274ff2b535c99b2850fcde" },
] as const;
/** The car's west wall on every stop, shared with the restricted B019 structure. */
const WALL: readonly [XY, XY] = [{ x: -4.38, y: 4.36 }, { x: -3.97, y: 2.91 }];
/** Required clearance R = body radius 0.30 + margin 0.08 = 0.38 m, written as the pair and as the sum. */
const BODY_M = 0.3, MARGIN_M = 0.08, CLEAR_M = 0.38;
/** The previous, illustrative 5 cm margin: its riding line left the raw B2 leg 1.2 mm inside the body. */
const OLD_MARGIN_M = 0.05;
/** Generated fence vertices carry micrometre snapping; nothing here is a body tolerance. */
const SNAP_M = 1e-4;

// ---- Independent derivation: line a·x + b·y = c through the wall, normalised, signed positive inside the car ----
const P = { x: (STOPS[0].at.x + STOPS[1].at.x + STOPS[2].at.x) / 3, y: (STOPS[0].at.y + STOPS[1].at.y + STOPS[2].at.y) / 3 };
const line = (() => {
  const a = WALL[1].y - WALL[0].y, b = WALL[0].x - WALL[1].x, k = Math.hypot(a, b);
  const c = (a * WALL[0].x + b * WALL[0].y) / k;
  // The car lies east of its west wall: flip the line so east is positive.
  const sign = a / k > 0 ? 1 : -1;
  return { a: sign * a / k, b: sign * b / k, c: sign * c };
})();
const signed = (p: XY) => line.a * p.x + line.b * p.y - line.c;
const projectTo = (clear: number) => ({ x: P.x + (clear - signed(P)) * line.a, y: P.y + (clear - signed(P)) * line.b });
const EXPECTED = projectTo(CLEAR_M);
const OLD_EXPECTED = projectTo(BODY_M + OLD_MARGIN_M);

// ---- The same numbers in closed form, from exact decimal survey literals (no rounded constants) ----
// Wall direction d = (0.41, -1.45); |d|² = 0.41² + 1.45² = 2.2706; unit normal into the car n = (1.45, 0.41) / |d|.
// P = (-11.83/3, 11.02/3), so P - W0 = (1.31/3, -2.06/3) and (P - W0)·(1.45, 0.41) = (1.8995 - 0.8446)/3 = 1.0549/3.
// Hence s(P) = 1.0549 / (3|d|), and Q = P + (R - s(P)) n, a shift of R - s(P) = 0.38 - 1.0549 / (3|d|) along n.
const D_LEN = Math.sqrt(0.41 * 0.41 + 1.45 * 1.45);
const S_P = 1.0549 / (3 * D_LEN), SHIFT = CLEAR_M - S_P;
const CLOSED = { x: -11.83 / 3 + SHIFT * 1.45 / D_LEN, y: 11.02 / 3 + SHIFT * 0.41 / D_LEN };

// ---- Exact (analytic) distance between two segments, no sampling ----
const cross = (o: XY, a: XY, b: XY) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
const segmentDistance = (p: XY, a: XY, b: XY) => {
  const dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy, t = l2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2)) : 0;
  return Math.hypot(p.x - (a.x + dx * t), p.y - (a.y + dy * t));
};
/** Minimum distance between segments ab and cd: zero when they meet (touching included), else attained at an endpoint. */
const segmentSegmentDistance = (a: XY, b: XY, c: XY, d: XY) => {
  const d1 = cross(a, b, c), d2 = cross(a, b, d), d3 = cross(c, d, a), d4 = cross(c, d, b);
  if (d1 * d2 < 0 && d3 * d4 < 0) return 0;
  return Math.min(segmentDistance(a, c, d), segmentDistance(b, c, d), segmentDistance(c, a, b), segmentDistance(d, a, b));
};
const plan = planJson as Plan;
const carRing = (level: string, id: string) => plan.levels.find((l) => l.label === level)!.spaces.find((s) => s.id === id)!.rings;
const ringClearance = (p: XY, rings: XY[][]) => Math.min(...rings.flatMap((r) => r.map((a, i) => segmentDistance(p, a, r[(i + 1) % r.length]!))));
const fences = (generated as unknown as { fences: { id: string; level: string; reason: string; a: XY; b: XY }[] }).fences;
const levelFences = (level: string) => fences.filter((f) => f.level === level);
const fenceClearance = (p: XY, level: string) => Math.min(...levelFences(level).map((f) => segmentDistance(p, f.a, f.b)));
/** Closest approach of the straight leg from..to to any generated access or fare fence of the level. */
const legClearance = (from: XY, to: XY, level: string) => Math.min(...levelFences(level).map((f) => segmentSegmentDistance(from, to, f.a, f.b)));

/**
 * The real Shinjuku station and scene as the explorer walks them: fence-slide-probe.ts openStation's build (the same
 * low-tier buildStation and buildScene), then the explorer's live step (makeGreybox → buildLiveScene: stairwell cut,
 * runtime greybox, generated lift shafts, stop squares, doors, collision and the final wall split). The replay's
 * walkable, colliders and walls are exactly the live lists; no floor, wall or collider is added or changed here.
 */
async function openLiveStation(bundle: StationBundle) {
  const context = new Proxy({}, { get: (_t, k) => k === "createLinearGradient" || k === "createRadialGradient" ? () => ({ addColorStop() {} }) : () => undefined });
  vi.stubGlobal("document", { createElement: () => ({ width: 1, height: 1, getContext: () => context }) });
  const built = buildStation(bundle, plan, { quality: "low" });
  const station: StationScene = await buildScene({ THREE, bundle, quality: "low" } as never);
  station.root.updateMatrixWorld(true);
  const live = makeGreybox(bundle, station, false);
  station.root.updateMatrixWorld(true);
  live.grey.root.updateMatrixWorld(true);
  const walkable = [...live.targets.ground, ...live.grey.walkable];
  const colliders = [...live.targets.collider, ...live.grey.colliders];
  prepareRayTrees([...walkable, ...colliders]);
  const scene: StationScene = { ...station, walkable, colliders, cameraBlockers: [], walls: live.walls };
  const env = replayEnvironment(built, scene, plan);
  return { built, station, scene, live, env, close() { built.dispose(); station.dispose(); vi.unstubAllGlobals(); } };
}

describe("Shinjuku unpaid NWD lift riding line", () => {
  const { bundle } = loadShinjukuBundle();

  it("pins the body, the margin and the independent derivation", () => {
    expect(WALKER_BODY.radiusM).toBe(BODY_M);
    expect(LIFT_RIDE_MARGIN_M).toBe(MARGIN_M);
    expect(Math.abs(BODY_M + MARGIN_M - CLEAR_M)).toBeLessThanOrEqual(1e-12);
    // The shared point is the generated shaft centre (SJSTOP: x -3.94333, n 3.67333), 0.2334 m from the wall.
    expect(Math.abs(P.x + 11.83 / 3)).toBeLessThanOrEqual(1e-12); expect(Math.abs(P.y - 11.02 / 3)).toBeLessThanOrEqual(1e-12);
    // Line-equation derivation against the closed form above.
    expect(Math.abs(signed(P) - S_P)).toBeLessThanOrEqual(1e-12);
    expect(Math.abs(EXPECTED.x - CLOSED.x)).toBeLessThanOrEqual(1e-12); expect(Math.abs(EXPECTED.y - CLOSED.y)).toBeLessThanOrEqual(1e-12);
    expect(Math.abs(Math.hypot(EXPECTED.x - P.x, EXPECTED.y - P.y) - SHIFT)).toBeLessThanOrEqual(1e-12);
    // Q stands exactly R from the wall line and its offset from P is along the wall normal only.
    expect(Math.abs(signed(EXPECTED) - CLEAR_M)).toBeLessThanOrEqual(1e-12);
    expect(SHIFT).toBeGreaterThan(0); expect(SHIFT).toBeLessThan(LIFT_RIDE_SHIFT_MAX_M);
  });

  it("derives exactly one riding line, the projection of the shared point at body clearance", () => {
    const axes = liftRideAxes(bundle, plan);
    expect(axes.map(({ sourceId, edgeIds, nodeIds, wall }) => ({ sourceId, edgeIds, nodeIds, wall }))).toEqual([{
      sourceId: SOURCE, edgeIds: [UP_B2_B1, UP_B1_1F].sort(), nodeIds: STOPS.map((s) => s.node).sort(), wall: WALL,
    }]);
    const [axis] = axes;
    expect(Math.abs(axis!.clearanceM - CLEAR_M)).toBeLessThanOrEqual(1e-12);
    expect(Math.abs(axis!.centre.x - P.x)).toBeLessThanOrEqual(1e-12); expect(Math.abs(axis!.centre.y - P.y)).toBeLessThanOrEqual(1e-12);
    expect(Math.abs(axis!.ride.x - EXPECTED.x)).toBeLessThanOrEqual(1e-9); expect(Math.abs(axis!.ride.y - EXPECTED.y)).toBeLessThanOrEqual(1e-9);
    expect(Math.abs(axis!.ride.x - CLOSED.x)).toBeLessThanOrEqual(1e-9); expect(Math.abs(axis!.ride.y - CLOSED.y)).toBeLessThanOrEqual(1e-9);
    expect(Math.hypot(axis!.ride.x - axis!.centre.x, axis!.ride.y - axis!.centre.y)).toBeLessThanOrEqual(LIFT_RIDE_SHIFT_MAX_M);
    // Deterministic: a second derivation is identical.
    expect(liftRideAxes(bundle, plan)).toEqual(axes);
  });

  it("keeps the full clearance from every car wall at all three stops, where the shared point does not", () => {
    for (const stop of STOPS) {
      const rings = carRing(stop.level, stop.car);
      expect(ringClearance(EXPECTED, rings), `ride clearance at ${stop.level}`).toBeGreaterThanOrEqual(CLEAR_M - 1e-9);
      // Control: the shared centroid is inside the body radius of the same wall on every stop.
      expect(ringClearance(P, rings), `centroid clearance at ${stop.level}`).toBeLessThan(BODY_M);
    }
  });

  it("keeps the full clearance from every generated fence on the three stop levels", () => {
    for (const stop of STOPS) {
      expect(levelFences(stop.level).length, `fences at ${stop.level}`).toBeGreaterThan(0);
      expect(fenceClearance(EXPECTED, stop.level), `fences at ${stop.level}`).toBeGreaterThanOrEqual(CLEAR_M - SNAP_M);
    }
    // Control: on B2 the shared centroid is inside the body radius of an access fence.
    expect(fenceClearance(P, "B2")).toBeLessThan(BODY_M);
  });

  it("measures segment-to-segment distance exactly", () => {
    const o = { x: 0, y: 0 };
    // Crossing, touching at an end, and a crossing through the middle of one segment: zero.
    expect(segmentSegmentDistance(o, { x: 2, y: 2 }, { x: 0, y: 2 }, { x: 2, y: 0 })).toBe(0);
    expect(segmentSegmentDistance(o, { x: 1, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 3 })).toBe(0);
    expect(segmentSegmentDistance(o, { x: 2, y: 0 }, { x: 1, y: -1 }, { x: 1, y: 1 })).toBe(0);
    // Parallel offset, collinear gap, and a perpendicular end approach.
    expect(segmentSegmentDistance(o, { x: 2, y: 0 }, { x: 0, y: 0.5 }, { x: 2, y: 0.5 })).toBe(0.5);
    expect(segmentSegmentDistance(o, { x: 1, y: 0 }, { x: 3, y: 0 }, { x: 4, y: 0 })).toBe(2);
    expect(segmentSegmentDistance(o, { x: 1, y: 0 }, { x: 4, y: 1 }, { x: 4, y: 5 })).toBeCloseTo(Math.hypot(3, 1), 12);
    // Segments whose lines cross outside both: the closest pair is an endpoint and the perpendicular foot of the other.
    expect(segmentSegmentDistance(o, { x: 1, y: 1 }, { x: 3, y: 0 }, { x: 3, y: 4 })).toBeCloseTo(2, 12);
    expect(segmentSegmentDistance(o, { x: 1, y: 1 }, { x: 3, y: 5 }, { x: 5, y: 3 })).toBeCloseTo(3 * Math.SQRT2, 12); // Line x + y = 8 is 6/√2 from (1, 1); its foot (4, 4) lies on the segment.
  });

  it("keeps every full car-node leg to the riding line a body radius clear of every generated fence of its level", () => {
    // The ride paths of e:02f4 (B2 → B1) and e:ed7e (B1 → 1F) are node → Q, up or down, node. Each stop's leg is a
    // straight segment on its own level, taken whole (not sampled), against all access and fare fences of that level.
    // The B2 leg is the raw graph leg from n:8f02, not only the navmesh guide leg from the snapped end.
    for (const stop of STOPS) expect(legClearance(stop.at, EXPECTED, stop.level), `${stop.level} leg from ${stop.node}`).toBeGreaterThanOrEqual(BODY_M);
    // Controls: the shared centroid and the previous 5 cm margin both leave the B2 leg inside the body radius.
    expect(legClearance(STOPS[0].at, P, "B2")).toBeLessThan(BODY_M);
    expect(legClearance(STOPS[0].at, OLD_EXPECTED, "B2"), "the 5 cm margin grazed a fence vertex").toBeLessThan(BODY_M);
    // The exact distance never exceeds the distance of any sampled point on the leg (the analytic value is the minimum).
    for (const stop of STOPS) {
      const exact = legClearance(stop.at, EXPECTED, stop.level);
      for (let k = 0; k <= 200; k++) {
        const p = { x: stop.at.x + (EXPECTED.x - stop.at.x) * k / 200, y: stop.at.y + (EXPECTED.y - stop.at.y) * k / 200 };
        expect(fenceClearance(p, stop.level), `${stop.level} sample ${k}`).toBeGreaterThanOrEqual(exact - 1e-9);
      }
    }
  });

  it("leaves the B2 access fence on the car wall in place, beside the riding line", () => {
    // The generated fence the old ride was dragged through still lies on the wall line and spans the ride's foot point.
    const foot = { x: EXPECTED.x - signed(EXPECTED) * line.a, y: EXPECTED.y - signed(EXPECTED) * line.b };
    const onWall = fences.filter((f) => f.level === "B2" && f.reason === "access" && Math.abs(signed(f.a)) < SNAP_M && Math.abs(signed(f.b)) < SNAP_M);
    expect(onWall.some((f) => segmentDistance(foot, f.a, f.b) < SNAP_M)).toBe(true);
  });

  it("lets a 0.30 m walker reach the riding line at B2 and B1 and leave it again, but not the old shared point", async () => {
    const station = await openLiveStation(bundle);
    try {
      // explorer.ts WALK pace, 60 fps; the last step lands exactly, so only a wall can keep the walker short.
      // `mapped` is asserted on every frame unless a control opts out because its target is deliberately off the map.
      const walk = (from: XY, to: XY, z: number, mapped = true) => {
        let p = { ...from, z };
        expect(station.env.labels(p).mapped).toBe(true);
        for (let i = 0; i < 240; i++) {
          const dx = to.x - p.x, dy = to.y - p.y, d = Math.hypot(dx, dy);
          if (d < 1e-6) break;
          p = station.env.explorer.step(p, { x: dx / d, y: dy / d }, Math.min(1.45, d * 60), 1 / 60);
          if (mapped) expect(station.env.labels(p).mapped).toBe(true);
        }
        return Math.hypot(p.x - to.x, p.y - to.y);
      };
      // Diagnostics for a stuck walk, in the failure message only: the walking surface under the node and under the line.
      const under = (p: XY, z: number) => { const g = station.env.explorer.ground({ ...p, z }); return g === null ? "none" : g.toFixed(3); };
      const diag = (stop: typeof STOPS[number]) => `ground under node ${under(stop.at, stop.z)}, under ride line ${under(EXPECTED, stop.z)}, expected ${stop.z}; connector floors ${station.live.connectors.walkable.length}`;
      // The live scene's lift stops are real walking surface at the car node and at the riding line on the walked stops.
      for (const stop of STOPS.slice(0, 2)) for (const p of [stop.at, EXPECTED]) {
        const ground = station.env.explorer.ground({ ...p, z: stop.z });
        expect(ground, `walking surface at ${stop.level} (${p.x.toFixed(3)}, ${p.y.toFixed(3)}): ${diag(stop)}`).not.toBeNull();
        expect(Math.abs(ground! - stop.z), `walking surface height at ${stop.level}: ${diag(stop)}`).toBeLessThanOrEqual(0.05);
      }
      for (const stop of STOPS.slice(0, 2)) {
        expect(walk(stop.at, EXPECTED, stop.z), `board at ${stop.level}: ${diag(stop)}`).toBeLessThan(0.01);
        expect(walk(EXPECTED, stop.at, stop.z), `alight at ${stop.level}: ${diag(stop)}`).toBeLessThan(0.01);
      }
      // Control (the SJSTOP hold): the B2 fence keeps the body more than the 0.05 m route tolerance short of the centroid.
      expect(walk(STOPS[0].at, P, STOPS[0].z)).toBeGreaterThan(0.05);
      // Controls: a target far outside the station has no floor on either level, so the same walk must stop at the start.
      for (const stop of STOPS.slice(0, 2)) {
        const away = { x: stop.at.x - 200, y: stop.at.y };
        expect(walk(stop.at, away, stop.z, false), `out-of-bounds target at ${stop.level}`).toBeGreaterThan(100);
      }
    } finally { station.close(); }
  }, 120_000);

  // ---- Fail closed: any disagreement with the survey or the graph gives no riding line ----
  const edit = (change: (b: StationBundle, p: Plan) => void) => {
    const b = structuredClone(bundle), p = structuredClone(plan);
    change(b, p);
    return { b, p };
  };
  const edge = (b: StationBundle, id: string) => b.edges.find((e) => e.id === id)!;
  const node = (b: StationBundle, id: string) => b.nodes.find((n) => n.id === id)!;
  const space = (p: Plan, level: string, id: string) => p.levels.find((l) => l.label === level)!.spaces.find((s) => s.id === id)!;
  const controls: [string, (b: StationBundle, p: Plan) => void][] = [
    ["a car node 1 cm off", (b) => { node(b, STOPS[0].node).position.x += 0.01; }],
    ["a lift edge made paid", (b) => { edge(b, UP_B2_B1).paid = true; }],
    ["an unverified lift edge", (b) => { edge(b, UP_B1_1F).verification = "unverified" as never; }],
    ["a closed lift edge", (b) => { edge(b, UP_B1_1F).closed = true; }],
    ["a lift edge without the MLIT source", (b) => { edge(b, UP_B2_B1).geometryEvidence = { ...edge(b, UP_B2_B1).geometryEvidence, sourceIds: ["other"] }; }],
    ["a lift edge drawn through a bend", (b) => { const e = edge(b, UP_B2_B1); e.geometry = [e.geometry![0]!, { x: -3.9, y: 3.9, z: null }, e.geometry![1]!]; }],
    ["swapped lift edge ends", (b) => { const e = edge(b, UP_B2_B1); [e.from, e.to] = [e.to, e.from]; }],
    ["another lift edge into the car", (b) => { const { geometry: _drawn, ...rest } = edge(b, UP_B2_B1); b.edges.push({ ...rest, id: "e:extra", from: STOPS[2].node, to: STOPS[0].node }); }],
    ["a car node off its floor height", (_b, p) => { p.nodeRenderZ[STOPS[1].node] = -7.5; }],
    ["a restricted car", (_b, p) => { space(p, "B1", STOPS[1].car).restricted = true; }],
    ["a paid car", (_b, p) => { space(p, "1", STOPS[2].car).toll = "paid"; }],
    ["an unrestricted structure", (_b, p) => { space(p, "B2", "93c01472a41a43eabf6402cd73da01de").restricted = false; }],
    ["a wall corner 1 cm off on one stop", (_b, p) => { for (const r of space(p, "B2", STOPS[0].car).rings) for (const q of r) if (q.x === WALL[1].x && q.y === WALL[1].y) q.x += 0.01; }],
  ];
  it.each(controls)("derives nothing for %s", (_name, change) => {
    const { b, p } = edit(change);
    expect(liftRideAxes(b, p)).toEqual([]);
    expect(checkLiftRideAxes(b, p).map((c) => typeof c.reason)).toEqual(["string"]);
  });
});
