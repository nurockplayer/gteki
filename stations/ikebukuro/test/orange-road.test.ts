import { expect, it } from "vitest";
import { parseStationFiles } from "@gteki/schema";
import { createRouter, routeBetween, type RouteProfile } from "../../../packages/navigation/src/index.ts";
import { R, inPoly, read, routable } from "../pipeline/access_seal.ts";
import { ReplayWalker, SPEED, buildWorld, nearby, yawToward } from "../pipeline/walker_replay.ts";

const parsed = parseStationFiles(read("gteki/station.json"), read("gteki/graph.json"), read("gteki/pois.json"));
if (!parsed.ok) throw new Error(JSON.stringify(parsed.issues));
const bundle = parsed.bundle, router = createRouter(bundle);
const poi = (id: string) => bundle.pois.find(p => p.id === id)!;
const edge = (id: string) => bundle.edges.find(e => e.id === id)!;
const lane = edge("or_s__or_n"), south = "jr-south-gate";
const unpaid = { fare: "unpaid_only", stepFree: false } as const;
const go = (a: string, b: string, profile: Partial<RouteProfile> = {}) =>
  routeBetween(router, { kind: "poi", poi: poi(a) }, poi(b), { ...unpaid, ...profile });

function outside(from: string, to: string) {
  const r = go(from, to);
  if (!r.ok) throw new Error(r.message);
  expect(r.crossesFareBoundary).toBe(false);
  expect(r.steps.every(s => edge(s.edgeId).paid === false && edge(s.edgeId).crossesFareBoundary === false)).toBe(true);
  expect(r.nodeIds.slice(1, -1).some(id => bundle.nodes.find(n => n.id === id)!.kind === "ticket_gate")).toBe(false);
  expect(go(from, to, { fare: "ticketed" })).toMatchObject({ ok: true, nodeIds: r.nodeIds });
  return r;
}

it.each(["jr-north-gate", "jr-central-gate-1", "jr-central-gate-2", "exit-20a"])(
  "%s ↔ JR South uses the shorter public east lane, never a paid passage", from => {
    const there = outside(from, south), back = outside(south, from);
    expect(back.nodeIds).toEqual([...there.nodeIds].reverse());
    expect(there.steps.find(s => s.edgeId === lane.id)).toMatchObject({ fromNodeId: "or_n", toNodeId: "or_s", reversed: true });
    expect(back.steps.find(s => s.edgeId === lane.id)).toMatchObject({ fromNodeId: "or_s", toNodeId: "or_n", reversed: false });
    const detour = go(from, south, { extraClosedEdgeIds: [lane.id] });
    if (!detour.ok) throw new Error(detour.message);
    expect(there.totalLengthM).toBeLessThan(detour.totalLengthM);
    for (const r of [there, back]) {
      expect(r.floorChanges).toBe(from === "exit-20a" ? 1 : 0);
      for (const kind of ["wheelchair", "hours"]) expect(r.unknowns.find(u => u.kind === kind)?.edgeIds).toContain(lane.id);
    }
  },
);

it("keeps street-to-street trips outside the gates and keeps unknown approaches unplaced", () => {
  for (const [a, b] of [["exit-20a", "exit-38"], ["exit-38", "exit-20a"]] as const) {
    expect(outside(a, b).floorChanges).toBe(2);
  }
  for (const id of ["metro-y-south-west-gate", "metro-m-central-west-gate", "metro-m-central-gate",
    "metro-m-central-east-gate", "tobu-central-gate-1", "tobu-south-gate"]) {
    expect(poi(id), id).toMatchObject({ connectorNodeIds: [], displayPosition: null });
    expect(go(id, south)).toMatchObject({ ok: false, reason: "unknown_start" });
    expect(go(south, id)).toMatchObject({ ok: false, reason: "unknown_goal" });
  }
  expect(poi("tobu-central-gate-2")).toMatchObject({ connectorNodeIds: ["c_w"], displayPosition: null });
  expect(bundle.pois.some(p => p.connectorNodeIds.some(id => id === "or_s" || id === "or_n"))).toBe(false);
});

it("separates the measured floor from the two passage sources and makes no accessibility or hours claim", () => {
  expect(lane).toMatchObject({
    mode: "walk", direction: "both", steps: false, wheelchair: null, hours: null, verification: "verified",
    geometryEvidence: { sourceIds: ["plateau-ubld-13116"] },
    accessEvidence: { sourceIds: ["toshima-guide-2025-ja", "toshima-underground-guide-2022"] },
  });
  for (const option of [{ stepFree: true }, { hours: "require_known" }] as const) {
    expect(router.route(lane.from, lane.to, { ...unpaid, ...option })).toMatchObject({ ok: false, reason: "no_path" });
  }
});

// Local metres from the JR-side wall poly-065fe108-381d-46e0-8bc5-d1bb9537500b.
// s goes NNE along the wall, u points ESE. East ramp faces poly-5ddd0833 and
// poly-2274f133 rise at s=64.735..69.310. The earlier western ramp is outside the strip.
const length = Math.hypot(14.922, 34.708), dx = 14.922 / length, dy = 34.708 / length;
const stationing = (x: number, y: number) => (x + 87.535) * dx + (y + 20.144) * dy;
const offset = (x: number, y: number) => (x + 87.535) * dy - (y + 20.144) * dx;
const height = (s: number) => 27.58 + .33 * Math.max(0, Math.min(1, (s - 64.735) / 4.575));

it("walks the real east ramp both ways on continuous fenced ground and leaves the west ramp outside", async () => {
  const strip = bundle.coverage.areas.find(a => a.id === "slice7-orange")!;
  expect(strip).toMatchObject({ floorId: "b1", status: "routable" });
  for (const { x, y } of strip.polygon!) {
    expect(offset(x, y)).toBeGreaterThanOrEqual(-3.101);
    expect(offset(x, y)).toBeLessThanOrEqual(-.599);
  }
  const areas = routable(), covered = (x: number, y: number) => areas.some(p => inPoly(x, y, p));
  const world = nearby(await buildWorld(), R(-72, 20.75, 27.75), 68);
  const at = (u: number) => R(-87.535 + 60 * dx + u * dy, -20.144 + 60 * dy - u * dx, 27.58);
  for (const u of [-7, -3.3, -.4]) {
    const q = at(u);
    expect(covered(q.x, -q.z)).toBe(false);
    expect(new ReplayWalker(world).blockedByColliders(at(-2), q)).toBe(true);
  }
  const path = lane.geometry!.map(p => ({ ...p, z: p.z! }));
  expect(path[0]).toEqual({ x: -97, y: -37.5, z: 27.58 });
  expect(path.at(-1)).toEqual({ x: -47, y: 79, z: 27.91 });
  for (const g of [path, [...path].reverse()]) {
    const w = new ReplayWalker(world);
    expect(w.spawn(g[0]!)).toBe(true);
    let lateral = 0, feet = 0, line = 0;
    for (let i = 1; i < g.length; i++) {
      const a = g[i - 1]!, b = g[i]!, x = b.x - a.x, y = b.y - a.y;
      const run = Math.hypot(x, y), n = Math.ceil(run / .05), yaw = yawToward(x, y);
      for (let j = 1; j <= n; j++) {
        if (!w.stepWalk(yaw, SPEED.walk, run / n / SPEED.walk)) throw new Error("Blocked at " + w.enu());
        const [e, north, tp] = w.enu(), s = stationing(e, north);
        if (!covered(e, north)) throw new Error("Outside public coverage at " + w.enu());
        lateral = Math.max(lateral, Math.abs(offset(e, north) + 2));
        feet = Math.max(feet, Math.abs(tp - height(s)));
        line = Math.max(line, Math.abs(a.z + (b.z - a.z) * j / n - height(s)));
      }
      expect(Math.hypot(w.pos.x - b.x, -w.pos.z - b.y)).toBeLessThan(.001);
    }
    expect(lateral).toBeLessThan(.62); // 0.45 m A* band plus <0.17 m endpoint grid snap
    expect(feet).toBeLessThan(.01); // includes the walker's foot smoothing
    expect(line).toBeLessThanOrEqual(.08); // grid.simplify's surveyed-height budget
  }
}, 60_000);
