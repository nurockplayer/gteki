// B2 paid lift, MLIT hokonavi E27 (mlit-hokonavi-e27-nwd): car B022 a0f34010 inside shaft structure B019 d4523859, whose
// only gap is the landing door (-7.62, 72.16)–(-6.83, 72.40). Stub e:7c3c keeps its ends, level and fare, but its line
// follows that door (car → T → M → hall): the layout opens exactly the door, the verified corridor no longer cuts the
// structure's NW corner, and the fare fence's lift door sits on the real door. Any receipt disagreement fails closed.
import { describe, expect, it } from "vitest";
import type { Edge, StationBundle } from "@gteki/schema";
import { WALKER_BODY } from "@gteki/scene-api";
import { loadShinjukuBundle } from "../data/bundle.ts";
import planJson from "../data/plan.json" with { type: "json" };
import generated from "../scene/fare-restricted.generated.json" with { type: "json" };
import { buildLayout, checkLiftDoorApproaches, liftDoorApproaches, pointInRings, LIFT_DOOR_JAMB_CLEAR_M, type Layout, type Plan, type PlanSpace, type WallSeg, type XY } from "../scene/layout.ts";
import { deriveRestrictedAccess, liftClearances, restrictedDepth, restrictionAt, verifiedFloorSegments, withLiftDoorApproaches, VERIFIED_CORRIDOR_M } from "../scene/fare-fence.ts";

const { bundle } = loadShinjukuBundle(), plan = planJson as unknown as Plan;
const STUB = "e:7c3c6af17f3a481183f183b36ba65291", HALL_WALK = "e:45d9f015ee1e46f79bef7fa49bff6f9a";
const CAR_NODE = "n:84ae033b5f6146ec9cc334da86d09612", HALL_NODE = "n:0919a5249d6e4dc8b4899750baafa2b3";
const STRUCTURE_ID = "d4523859711343eb8d35ee32580fb7ed", CAR_ID = "a0f340105d3145a3a05e87cef96a3106", FLOOR_ID = "0346988f44d94ad0bbb8e3c9735f1741";
const B2 = -16.2, DOOR: [XY, XY] = [{ x: -7.62, y: 72.16 }, { x: -6.83, y: 72.4 }];
const CAR = { x: -7.62, y: 70.9 }, HALL = { x: -8, y: 72.35 }, T = { x: -7.225, y: 72.28 };
// The pre-change guide's snapped ends of e:7c3c (navmesh-paths.json).
const SNAPPED_HALL = { x: -7.86, y: 72.46 }, SNAPPED_CAR = { x: -7.52, y: 70.92 };
const level = plan.levels.find((l) => l.label === "B2")!;
const rings = (id: string) => level.spaces.find((s) => s.id === id)!.rings;

const distance = (p: XY, a: XY, b: XY) => {
  const dx = b.x - a.x, dy = b.y - a.y, t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(p.x - a.x - dx * t, p.y - a.y - dy * t);
};
const crosses = (a: XY, b: XY, c: XY, d: XY) => {
  const side = (p: XY, q: XY, r: XY) => Math.sign((q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x));
  return side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0;
};
const segmentGap = (a: XY, b: XY, c: XY, d: XY) => crosses(a, b, c, d) ? 0 : Math.min(distance(a, c, d), distance(b, c, d), distance(c, a, b), distance(d, a, b));
const along = (a: XY, b: XY, inset: number, step = 0.02) => {
  const length = Math.hypot(b.x - a.x, b.y - a.y), points: XY[] = [];
  for (let s = inset; s <= length - inset + 1e-9; s += step) points.push({ x: a.x + (b.x - a.x) * s / length, y: a.y + (b.y - a.y) * s / length });
  return points;
};
const legs = (points: readonly XY[]) => points.slice(1).map((b, i) => [points[i]!, b] as const);
const withStub = (change: (edge: Edge) => Edge): StationBundle => ({ ...bundle, edges: bundle.edges.map((e) => e.id === STUB ? change(e) : e) });
const withNode = (id: string, at: XY): StationBundle => ({ ...bundle, nodes: bundle.nodes.map((n) => n.id === id ? { ...n, position: { ...n.position, ...at } } : n) });
const withSpace = (id: string, change: (s: PlanSpace) => PlanSpace): Plan => ({ ...plan, levels: plan.levels.map((l) => l.label !== "B2" ? l : { ...l, spaces: l.spaces.map((s) => s.id === id ? change(s) : s) }) });
// The fail-closed control: the same data with the stub no longer verified, so no receipt holds.
const failClosed = withStub((e) => ({ ...e, verification: "unverified" }));
const blocking = (layout: Layout) => layout.levels.flatMap((lv) => lv.walls).filter((w) => w.zMin < B2 + 1.7 && w.zMax > B2 + 0.3);

describe("B2 paid lift door receipt", () => {
  it("derives car → door centre → step-out → hall from the survey, keeping the stub's own ends", () => {
    const [approach, ...others] = liftDoorApproaches(bundle, plan);
    expect(others).toEqual([]);
    expect(approach).toMatchObject({ edgeId: STUB, from: CAR_NODE, to: HALL_NODE, level: "B2", floorId: "toei-nwd-m2", fare: "paid",
      carSpaceId: CAR_ID, structureSpaceId: STRUCTURE_ID, floorSpaceId: FLOOR_ID, door: DOOR });
    const [c, t, m, h] = approach!.points;
    expect(c).toEqual(CAR); expect(h).toEqual(HALL);
    expect(t!.x).toBeCloseTo(T.x, 9); expect(t!.y).toBeCloseTo(T.y, 9);
    // 0.45 m out along the door normal (-0.2907, 0.9568), away from the car.
    expect(m!.x).toBeCloseTo(-7.3558, 4); expect(m!.y).toBeCloseTo(72.7106, 4);
  });

  it("pins the jamb clearance to fare-fence's verified corridor", () => expect(LIFT_DOOR_JAMB_CLEAR_M).toBe(VERIFIED_CORRIDOR_M));

  it("keeps the derived line in the car, the door and the paid floor, never through the shaft structure", () => {
    const [c, t, m, h] = liftDoorApproaches(bundle, plan)[0]!.points as [XY, XY, XY, XY];
    const structure = rings(STRUCTURE_ID), car = rings(CAR_ID), floor = rings(FLOOR_ID);
    expect(distance(t, ...DOOR)).toBeLessThan(1e-9);
    for (const p of along(c, t, 0.01)) expect(pointInRings(p, car), `car leg ${p.x.toFixed(2)},${p.y.toFixed(2)}`).toBe(true);
    for (const p of along(t, m, 0.01)) expect(pointInRings(p, car) || pointInRings(p, structure), `threshold leg ${p.x.toFixed(2)},${p.y.toFixed(2)}`).toBe(false);
    expect(pointInRings(m, floor)).toBe(true);
    // The hall node itself sits 5 mm inside B019's outer face; the hall leg goes no deeper.
    const hallDepth = restrictedDepth(h, structure);
    expect(hallDepth).toBeLessThan(0.01);
    for (const p of along(m, h, 0)) expect(restrictedDepth(p, structure)).toBeLessThanOrEqual(hallDepth + 1e-3);
    for (const [p, q] of legs([c, t, m, h])) for (const toe of DOOR) expect(distance(toe, p, q)).toBeGreaterThanOrEqual(VERIFIED_CORRIDOR_M);
  });

  it("validates the adapted view it produces (idempotent)", () => {
    const view = withLiftDoorApproaches(bundle, plan);
    expect(checkLiftDoorApproaches(view, plan)[0]!.approach?.points).toEqual(liftDoorApproaches(bundle, plan)[0]!.points);
    expect(withLiftDoorApproaches(view, plan)).toBe(view);
  });

  const disagreements: [string, StationBundle, Plan][] = [
    ["stub not verified", failClosed, plan],
    ["stub crosses the fare line", withStub((e) => ({ ...e, crossesFareBoundary: true })), plan],
    ["stub closed", withStub((e) => ({ ...e, closed: true })), plan],
    ["stub reversed", withStub((e) => ({ ...e, from: e.to, to: e.from })), plan],
    ["stub ends at another node", withStub((e) => ({ ...e, to: "n:daac8332929f40aa83f433b6c667e577" })), plan],
    ["stub drawn through another line", withStub((e) => ({ ...e, geometry: [{ ...CAR, z: null }, { x: -7.9, y: 72, z: null }, { ...HALL, z: null }] })), plan],
    ["hall node moved 1 cm", withNode(HALL_NODE, { x: -8.01, y: 72.35 }), plan],
    ["car node moved 1 cm", withNode(CAR_NODE, { x: -7.62, y: 70.91 }), plan],
    ["hall on another level", bundle, { ...plan, nodeRenderZ: { ...plan.nodeRenderZ, [HALL_NODE]: -23.74 } }],
    ["car space free", bundle, withSpace(CAR_ID, (s) => ({ ...s, toll: "free" }))],
    ["structure not restricted", bundle, withSpace(STRUCTURE_ID, (s) => ({ ...s, restricted: false }))],
    ["floor space unpaid", bundle, withSpace(FLOOR_ID, (s) => ({ ...s, toll: "free" }))],
    ["door line moved 1 cm in the car", bundle, withSpace(CAR_ID, (s) => ({ ...s, rings: s.rings.map((r) => r.map((p) => p.x === -6.83 && p.y === 72.4 ? { x: -6.84, y: 72.4 } : p)) }))],
  ];
  it.each(disagreements)("fails closed: %s", (_name, b, p) => {
    const [check] = checkLiftDoorApproaches(b, p);
    expect(check!.approach).toBeUndefined();
    expect(check!.reason).toEqual(expect.any(String));
    expect(withLiftDoorApproaches(b, p)).toBe(b);
  });
});

describe("B2 paid lift landing door in the layout", () => {
  const layout = buildLayout(bundle, plan), control = buildLayout(failClosed, plan);
  it("leaves the measured 0.83 m door line open at body height", () => {
    expect(along(...DOOR, 0.02).filter((p) => blocking(layout).some((w) => distance(p, w.a, w.b) < 0.01))).toEqual([]);
  });
  it("keeps the east reveal of the shaft structure walled", () => {
    expect(along(DOOR[1], { x: -6.87, y: 72.7 }, 0.05).every((p) => blocking(layout).some((w) => distance(p, w.a, w.b) < 0.01))).toBe(true);
  });
  it("walls the door line when the receipt does not hold (negative control)", () => {
    expect(along(...DOOR, 0.02).some((p) => blocking(control).some((w) => distance(p, w.a, w.b) < 0.01))).toBe(true);
  });
  it("changes no wall but the door line", () => {
    const key = (w: WallSeg) => JSON.stringify([w.a, w.b, w.zMin, w.zMax, w.kind, w.side]);
    const added: WallSeg[] = [], removed: { label: string; w: WallSeg }[] = [];
    expect(layout.levels.map((lv) => lv.label)).toEqual(control.levels.map((lv) => lv.label));
    layout.levels.forEach((lv, i) => {
      const before = new Set(control.levels[i]!.walls.map(key)), after = new Set(lv.walls.map(key));
      added.push(...lv.walls.filter((w) => !before.has(key(w))));
      removed.push(...control.levels[i]!.walls.filter((w) => !after.has(key(w))).map((w) => ({ label: lv.label, w })));
    });
    expect(added).toEqual([]);
    expect(removed.length).toBeGreaterThan(0);
    for (const { label, w } of removed) {
      expect(label).toBe("B2");
      expect(w.kind).toBe("elevator");
      expect(Math.max(distance(w.a, ...DOOR), distance(w.b, ...DOOR))).toBeLessThan(1e-6);
    }
    for (const part of ["runWalls", "pads", "linkStrips"] as const) expect(JSON.stringify(layout[part])).toBe(JSON.stringify(control[part]));
  });
});

describe("B2 paid lift in the fare fence", () => {
  const layout = buildLayout(bundle, plan);
  it("reads only the stub through the door; every other edge and node is the source's own", () => {
    const view = withLiftDoorApproaches(bundle, plan);
    expect(view.nodes).toBe(bundle.nodes);
    expect(view.edges.filter((e, i) => e !== bundle.edges[i]).map((e) => e.id)).toEqual([STUB]);
    const stub = view.edges.find((e) => e.id === STUB)!, source = bundle.edges.find((e) => e.id === STUB)!;
    expect({ ...stub, geometry: source.geometry }).toEqual(source);
    expect(stub.geometry).toEqual(liftDoorApproaches(bundle, plan)[0]!.points.map((p) => ({ ...p, z: null })));
  });

  it("follows the door with the stub's verified floor segments and closes the old line through the NW corner", () => {
    const segments = verifiedFloorSegments(layout, plan, bundle).filter((s) => s.edgeId === STUB && s.floor === "B2");
    const expected = legs(liftDoorApproaches(bundle, plan)[0]!.points);
    expect(segments.length).toBe(expected.length);
    segments.forEach((s, i) => { for (const [p, q] of [[s.a, expected[i]![0]], [s.b, expected[i]![1]]]) expect(Math.hypot(p!.x - q!.x, p!.y - q!.y)).toBeLessThan(1e-9); });
    const access = deriveRestrictedAccess(layout, plan, bundle);
    const region = access.regions.find((r) => r.spaceId === STRUCTURE_ID && r.floor === "B2")!;
    // The source's straight line runs up to 0.15 m deep through B019 between the car and the hall: none of it is open.
    const deep = along(CAR, HALL, 0, 0.01).filter((p) => restrictedDepth(p, region.source) > 0.02);
    expect(deep.length).toBeGreaterThan(10);
    for (const p of deep) expect(restrictionAt(p, region).permitted, `${p.x.toFixed(2)},${p.y.toFixed(2)}`).toBe(false);
    // The stub now overlaps the structure no deeper than the hall walk that starts at the same node.
    const depth = (edgeId: string) => access.conflicts.find((c) => c.spaceId === STRUCTURE_ID && c.edgeId === edgeId)!.maxEdgeDepthM;
    expect(depth(STUB)).toBeLessThanOrEqual(depth(HALL_WALK) + 1e-6);
  }, 120_000);

  it("puts the B2 paid lift door clearance on the surveyed door, not in the NW corner", () => {
    const doorClearance = (b: StationBundle) => {
      const stop = liftClearances(b, plan, layout).find((l) => Math.abs(l.z - B2) < 0.05 && l.inside(CAR))!;
      const ring = stop.rings[1]!;
      return { minX: Math.min(...ring.map((p) => p.x)), maxX: Math.max(...ring.map((p) => p.x)), minY: Math.min(...ring.map((p) => p.y)) };
    };
    const derived = doorClearance(bundle), source = doorClearance(failClosed);
    expect(derived.minX).toBeLessThanOrEqual(DOOR[0].x); expect(derived.maxX).toBeGreaterThanOrEqual(DOOR[1].x);
    expect(derived.minY).toBeLessThanOrEqual(DOOR[0].y);
    // Negative control: the source stub's door is clamped into the NW corner and misses the door's east half.
    expect(source.maxX).toBeLessThan(T.x);
  });

  it("leaves a 0.30 m body clear along the derived line and its snapped ends, and walls the old line", () => {
    const fences = (generated as unknown as { fences: { level: string; a: XY; b: XY }[] }).fences.filter((f) => f.level === "B2");
    const blockers = [...fences, ...blocking(layout)];
    const [, t, m] = liftDoorApproaches(bundle, plan)[0]!.points as [XY, XY, XY, XY];
    const clearance = (points: readonly XY[]) => Math.min(...legs(points).flatMap(([a, b]) => blockers.map((w) => segmentGap(a, b, w.a, w.b))));
    expect(clearance([SNAPPED_HALL, m, t, SNAPPED_CAR])).toBeGreaterThan(WALKER_BODY.radiusM);
    expect(clearance([HALL, m, t, CAR])).toBeGreaterThan(WALKER_BODY.radiusM);
    expect(clearance([SNAPPED_HALL, SNAPPED_CAR])).toBeLessThan(WALKER_BODY.radiusM);
    expect(clearance([HALL, CAR])).toBeLessThan(WALKER_BODY.radiusM);
  });
});
