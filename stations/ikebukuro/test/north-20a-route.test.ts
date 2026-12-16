import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { parseStationFiles, type Edge, type Node, type StationBundle } from "@gteki/schema";
// Relative: this station package does not depend on navigation/search (so `@gteki/*` would not resolve here).
import { createRouter, DEFAULT_PROFILE, describeRoute, routeBetween, type RouteFailure, type RouteProfile, type RouteResult } from "../../../packages/navigation/src/index.ts";
import { createSearchIndex } from "../../../packages/search/src/index.ts";

it("ships the authored POIs with no stale entrance, dropped record or hand edit after a rebuild", () => {
  expect(read("pois.json").pois).toEqual(read("../data/graph.src.json").pois);
});

// Real public B1 connection: North Passage (east) -> stairs down -> JR north corridor, OUTSIDE the unpaid north gate
// -> stairs up to street Exit 20a (the PLATEAU stair top near x=-29, y=184, z=32.794).
// No new node/edge id is named: the route is proven by what it touches and where its polyline runs.
const read = (name: string) => JSON.parse(fs.readFileSync(new URL(`../gteki/${name}`, import.meta.url), "utf8"));
const parsed = parseStationFiles(read("station.json"), read("graph.json"), read("pois.json"));
if (!parsed.ok) throw new Error(JSON.stringify(parsed.issues));
const bundle: StationBundle = parsed.bundle;
const router = createRouter(bundle);
const poi = (id: string) => bundle.pois.find(p => p.id === id)!;
const node = (id: string): Node => bundle.nodes.find(n => n.id === id)!;
const edge = (id: string): Edge => bundle.edges.find(e => e.id === id)!;
const go = (from: string, to: string, profile: Partial<RouteProfile> = {}) =>
  routeBetween(router, { kind: "poi", poi: poi(from) }, poi(to), { ...DEFAULT_PROFILE, ...profile });
const ok = (r: RouteResult | RouteFailure): RouteResult => { if (!r.ok) throw new Error(`${r.reason}: ${r.message}`); return r; };

type P = { x: number; y: number; z: number };
const TOP: P = { x: -29, y: 184, z: 32.794 }; // MLIT/PLATEAU stair top of Exit 20a
const TOP_TOL_M = 3;
// Samples along the public North corridor (survey, east -> west on B1). Wide tolerance: any honest line stays near them.
const CORRIDOR: P[] = [{ x: 42, y: 133, z: 27.58 }, { x: 26.5, y: 147, z: 27.58 }, { x: -4.5, y: 158.5, z: 27.65 }, { x: -34.5, y: 172.5, z: 27.91 }];
const CORRIDOR_TOL_M = 7;

const dxy = (a: P, b: P) => Math.hypot(a.x - b.x, a.y - b.y);
function segDist(p: P, a: P, b: P): number {
  const vx = b.x - a.x, vy = b.y - a.y, len2 = vx * vx + vy * vy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * vx + (p.y - a.y) * vy) / len2));
  return Math.hypot(p.x - (a.x + t * vx), p.y - (a.y + t * vy));
}
/** The route's walked polyline, each edge's geometry in travel direction. */
function polyline(route: RouteResult): P[] {
  const out: P[] = [];
  for (const s of route.steps) {
    const g = [...edge(s.edgeId).geometry];
    if (s.reversed) g.reverse();
    out.push(...g);
  }
  return out;
}
const nearPolyline = (line: P[], p: P) => Math.min(...line.slice(1).map((q, i) => segDist(p, line[i]!, q)));
const polyLen = (line: P[]) => line.slice(1).reduce((s, q, i) => s + Math.hypot(q.x - line[i]!.x, q.y - line[i]!.y, q.z - line[i]!.z), 0);
const floorOf = (id: string) => node(id).floorId;
const touchesStreet = (s: RouteResult["steps"][number]) => s.fromFloorId === "street" || s.toFloorId === "street";

const exit22 = poi("exit-22"), exit20a = poi("exit-20a"), centralGate2 = poi("jr-central-gate-2");

/** Shape every public 20a route shares, whatever the direction. */
function expectNorthStairRoute(route: RouteResult, exitNodeId: string) {
  const ids = new Set(route.nodeIds);
  const line = polyline(route);
  // Unpaid all the way: no gate node, no paid / fare-boundary edge, no detour via the Central-Passage link c_n.
  expect(route.crossesFareBoundary).toBe(false);
  for (const id of route.nodeIds) {
    if (id === exitNodeId) continue;
    expect(node(id).kind, id).not.toBe("ticket_gate");
  }
  for (const s of route.steps) { expect(edge(s.edgeId).paid, s.edgeId).toBe(false); expect(edge(s.edgeId).crossesFareBoundary, s.edgeId).toBe(false); }
  expect(ids.has("c_n")).toBe(false);
  expect(route.steps.some(s => s.edgeId === "c_n__n_h")).toBe(false);
  // It really runs the North corridor: past each survey sample, on B1 height.
  for (const p of CORRIDOR) expect(nearPolyline(line, p), `${p.x},${p.y}`).toBeLessThan(CORRIDOR_TOL_M);
  expect(line.some(p => p.y >= 165 && p.z > 27 && p.z < 28.7)).toBe(true);
  // Terminal stair groups at both ends (street <-> B1), at least one short internal B1->B1 stair between them.
  const street = route.steps.map(touchesStreet);
  const first = street.indexOf(false), last = street.lastIndexOf(false);
  expect(street[0]).toBe(true); expect(street.at(-1)).toBe(true);
  expect(first).toBeGreaterThan(-1);
  const internal = route.steps.slice(first, last + 1);
  expect(internal.every(s => !touchesStreet(s))).toBe(true);
  const internalStairs = internal.filter(s => s.mode === "stairs");
  expect(internalStairs.length).toBeGreaterThanOrEqual(1);
  for (const s of internalStairs) {
    expect(s.fromFloorId).toBe("b1"); expect(s.toFloorId).toBe("b1");
    expect(s.lengthM).toBeLessThan(15);
    const dz = Math.abs(node(s.toNodeId).position.z - node(s.fromNodeId).position.z);
    expect(dz).toBeGreaterThan(0.3); expect(dz).toBeLessThan(2);
  }
  // Every street-touching step is a stair (mode may split, so no exact count).
  for (const s of route.steps.filter(touchesStreet)) expect(s.mode).toBe("stairs");
  // Not a roundabout: walked length stays near the straight line between the two street ends.
  const a = line[0]!, b = line[line.length - 1]!;
  expect(polyLen(line) / Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)).toBeLessThan(1.5);
}

describe("Ikebukuro Exit 20a North-corridor public route", () => {
  it("JR North Gate ends outside the surveyed southern threshold and never enters the fare area", () => {
    const gate = poi("jr-north-gate");
    expect(gate.connectorNodeIds).toEqual(["g_jr_n"]);
    expect(gate.floorId).toBe("b1");
    expect(gate.paid).toBe(false);
    const n = node("g_jr_n");
    expect(n.kind).toBe("ticket_gate");
    // PLATEAU poly-fdf16b9c-7d18-4139-bc39-ed67bd63b462, east-going bottom edge. Left is public.
    const signed = ((n.position.y - 146.123) * 14.538 + (n.position.x + 1.541) * 6.251) / Math.hypot(14.538, 6.251);
    expect(signed).toBeGreaterThan(1);
    expect(signed).toBeLessThan(2);
    expect(Math.hypot(n.position.x - 5.728, n.position.y - 142.9975)).toBeLessThan(2);
    expect(n.position.z).toBeCloseTo(27.58, 2);
    expect(createSearchIndex(bundle).search("JR 北改札")[0]?.routable).toBe(true);
    for (const other of ["exit-22", "exit-20a", "jr-central-gate-2"]) {
      for (const [from, to] of [[other, gate.id], [gate.id, other]] as const) {
        const path = ok(go(from, to, { fare: "unpaid_only" }));
        expect(path.nodeIds).toContain("n_jr");
        expect(path.steps.every(s => !edge(s.edgeId).crossesFareBoundary && !edge(s.edgeId).paid)).toBe(true);
        if (other === "exit-22") expect(path.steps.some(s => s.mode === "stairs")).toBe(true);
      }
    }
  });

  it("20a is a street exit at the surveyed stair top", () => {
    expect(exit20a.connectorNodeIds).toHaveLength(1);
    const n = node(exit20a.connectorNodeIds[0]!);
    expect(n.kind).toBe("exit"); expect(n.floorId).toBe("street");
    expect(dxy(n.position, TOP)).toBeLessThan(TOP_TOL_M);
    expect(Math.abs(n.position.z - TOP.z)).toBeLessThan(0.35);
    expect(exit20a.paid).toBe(false);
  });

  it("exit-22 -> exit-20a goes down, along the North corridor, up; ends at the stair top", () => {
    const route = ok(go("exit-22", "exit-20a"));
    expect(route.nodeIds[0]).toBe(exit22.connectorNodeIds[0]);
    expect(route.nodeIds.at(-1)).toBe(exit20a.connectorNodeIds[0]);
    expectNorthStairRoute(route, route.nodeIds[0]!);
    const line = polyline(route), end = line.at(-1)!;
    expect(dxy(end, TOP)).toBeLessThan(TOP_TOL_M); expect(Math.abs(end.z - TOP.z)).toBeLessThan(0.35);
    expect(nearPolyline(line, node(exit22.connectorNodeIds[0]!).position)).toBeLessThan(0.5);
    expect(floorOf(route.nodeIds[0]!)).toBe("street");
  });

  it("exit-20a -> exit-22 is the same public route reversed", () => {
    const fwd = ok(go("exit-22", "exit-20a")), back = ok(go("exit-20a", "exit-22"));
    expectNorthStairRoute(back, back.nodeIds[0]!);
    expect([...back.nodeIds].reverse()).toEqual(fwd.nodeIds);
    expect(back.steps.map(s => s.edgeId).reverse()).toEqual(fwd.steps.map(s => s.edgeId));
    expect(back.steps.every((s, i) => s.reversed !== fwd.steps[fwd.steps.length - 1 - i]!.reversed)).toBe(true);
    expect(back.nodeIds[0]).toBe(exit20a.connectorNodeIds[0]);
  });

  it("exit-20a -> jr-central-gate-2 is unpaid, stairs first, and ends at the public side of the gate", () => {
    const route = ok(go("exit-20a", "jr-central-gate-2"));
    const gateNode = centralGate2.connectorNodeIds[0]!;
    expect(route.nodeIds[0]).toBe(exit20a.connectorNodeIds[0]);
    expect(route.nodeIds.at(-1)).toBe(gateNode);
    expect(route.steps[0]!.mode).toBe("stairs");
    expect(route.steps[0]!.fromFloorId).toBe("street");
    expect(route.steps.slice(1).every(s => !touchesStreet(s))).toBe(true);
    expect(route.crossesFareBoundary).toBe(false);
    for (const id of route.nodeIds.slice(0, -1)) expect(node(id).kind, id).not.toBe("ticket_gate");
    for (const s of route.steps) expect(edge(s.edgeId).paid, s.edgeId).toBe(false);
    // Both the opening stair and the whole walk start at the surveyed stair top.
    expect(dxy(polyline(route)[0]!, TOP)).toBeLessThan(TOP_TOL_M);
  });

  it("the unpaid-only fare policy still finds the public routes (both POIs are unpaid)", () => {
    expect(ok(go("exit-22", "exit-20a", { fare: "unpaid_only" })).nodeIds).toEqual(ok(go("exit-22", "exit-20a")).nodeIds);
    ok(go("exit-20a", "jr-central-gate-2", { fare: "unpaid_only" }));
  });

  it.each([["exit-22", "exit-20a"], ["exit-20a", "exit-22"], ["exit-20a", "jr-central-gate-2"]])(
    "step-free %s -> %s never succeeds (stairs only; wheelchair is not claimed)", (from, to) => {
      const r = go(from, to, { stepFree: true });
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.reason).toBe("no_path");
      // The unrestricted route exists and its stairs are never marked wheelchair-passable.
      for (const s of ok(go(from, to)).steps.filter(s => s.mode === "stairs")) expect(edge(s.edgeId).wheelchair, s.edgeId).not.toBe(true);
    });

  it("unknown hours and width stay unknown: warned, never invented, and fail-closed on request", () => {
    for (const [from, to] of [["exit-22", "exit-20a"], ["exit-20a", "jr-central-gate-2"]] as const) {
      const route = ok(go(from, to));
      const ids = route.steps.map(s => s.edgeId);
      for (const id of ids) {
        const e = edge(id);
        expect(e.hours, id).toBeNull();
        expect(e.closed, id).toBe(false);
        expect(Object.keys(e.attributes ?? {}).filter(k => /width|幅/i.test(k)), id).toEqual([]);
        expect(e.accessEvidence, id).not.toBeNull();
      }
      expect(route.unknowns.find(u => u.kind === "hours")?.edgeIds.sort()).toEqual([...ids].sort());
      expect(route.timeRestricted).toEqual([]);
      const strict = go(from, to, { hours: "require_known" });
      expect(strict.ok).toBe(false);
    }
  });

  it("turns toward the B1 foot of 20c, never through the stair or the opposite arm", () => {
    const exit = poi("exit-20c"), gate = poi("jr-north-gate");
    const index = createSearchIndex(bundle);
    for (const q of ["20c", "20c番出口", "20c號出口"]) {
      expect(index.search(q)[0], q).toMatchObject({ routable: true, poi: { id: exit.id } });
    }
    expect(exit).toMatchObject({ floorId: "b1", paid: false, displayPosition: null, connectorNodeIds: ["x20cf"] });
    expect(exit.notes?.find(n => n.lang === "ja")?.text).toContain("現在の通行可否と利用時間は未確認");
    expect(exit.notes?.find(n => n.lang === "en")?.text).toContain("The stairs and street exit are not included");
    const foot = node("x20cf");
    expect(foot).toMatchObject({ kind: "stair_end", floorId: "b1", inOut: "inside", position: { x: -52.5, y: 175, z: 27.91 } });
    // Positive normal points into the hall from the bottom edge of EF_35 poly-cdbaecbc.
    const x = foot.position.x + 52.6495, y = foot.position.y - 174.423;
    const width = Math.hypot(2.089, 1.27);
    expect((x * 1.27 + y * 2.089) / width).toBeCloseTo(0.57, 2);
    expect(Math.abs(x * 2.089 - y * 1.27) / width).toBeLessThan(0.2);
    expect(bundle.edges.filter(e => e.from === foot.id || e.to === foot.id).map(e => e.id)).toEqual(["n_20c__x20cf"]);

    const fwd = ok(go(gate.id, exit.id, { fare: "unpaid_only" }));
    const back = ok(go(exit.id, gate.id, { fare: "unpaid_only" }));
    expect(fwd.nodeIds.slice(-3)).toEqual(["n_20a", "n_20c", foot.id]);
    expect(back.nodeIds).toEqual([...fwd.nodeIds].reverse());
    expect(fwd.steps.every(s => s.mode === "walk" && s.fromFloorId === "b1" && s.toFloorId === "b1")).toBe(true);
    for (const s of fwd.steps.slice(-2)) {
      const leg = edge(s.edgeId);
      expect(leg).toMatchObject({
        mode: "walk", direction: "both", steps: false, hours: null, wheelchair: null,
        paid: false, crossesFareBoundary: false, verification: "verified",
        geometryEvidence: { sourceIds: ["plateau-ubld-13116"] },
        accessEvidence: { sourceIds: ["toshima-underground-guide-2022"] },
      });
      expect(leg.geometry.every(p => p.z === 27.91)).toBe(true);
      expect(fwd.unknowns.find(u => u.kind === "hours")?.edgeIds).toContain(leg.id);
    }
    expect(go(gate.id, exit.id, { hours: "require_known" }).ok).toBe(false);
    expect(go(gate.id, exit.id, { stepFree: true })).toMatchObject({ ok: false, reason: "no_path" });
    const to = describeRoute(bundle, fwd, "ja", exit, gate), from = describeRoute(bundle, back, "ja", gate, exit);
    expect(to.at(-1)).toMatchObject({ kind: "arrive", connector: "stair_end", toFloorId: "b1", text: "20c番出口への階段はここから" });
    expect(from[0]).toMatchObject({ kind: "start", connector: "stair_end", text: "20c番出口の階段の下から出発（階段は経路に含まれません）" });
    expect(to.at(-2)!.text).toContain("左");
    expect(from.slice(1, 3).map(i => i.text).join("")).toContain("右");
    expect(describeRoute(bundle, fwd, "en", exit, gate).at(-1)?.text).toMatch(/^Stairs to .*20c.* start here$/);
    expect(describeRoute(bundle, back, "en", gate, exit)[0]?.text).toContain("the stairs are not part of this route");
  });

  it("prefers Orange Road between the 20c stair foot and JR South Gate, preserving the two longer B1 alternatives", () => {
    const profile = { fare: "unpaid_only" } as const;
    const north = ["x20cf", "n_20c", "n_20a", "n_20", "n_west"];
    const south = ["sp_j", "sp_m", "g_jr_s"];
    const choose = (closed: string[], via: string[], metres: number) => {
      const query = { ...profile, extraClosedEdgeIds: closed };
      const fwd = ok(go("exit-20c", "jr-south-gate", query));
      const back = ok(go("jr-south-gate", "exit-20c", query));
      expect(fwd.nodeIds).toEqual([...north, ...via]);
      expect(back.nodeIds).toEqual([...fwd.nodeIds].reverse());
      for (const r of [fwd, back]) {
        expect(r.totalLengthM).toBeCloseTo(metres, 6);
        expect(r.crossesFareBoundary).toBe(false);
        expect(r.steps.every(s => s.fromFloorId === "b1" && s.toFloorId === "b1" && !closed.includes(s.edgeId))).toBe(true);
        expect(r.unknowns.find(u => u.kind === "wheelchair")?.edgeIds).toContain("n_20c__x20cf");
      }
      return [fwd, back] as const;
    };
    const direct = choose([], ["c_w", "or_n", "or_s", "sp_m", "g_jr_s"], 316.1);
    for (const r of direct) {
      expect(r.steps.map(s => s.edgeId)).toContain("or_s__or_n");
      expect(r.unknowns.find(u => u.kind === "wheelchair")?.edgeIds).toContain("or_s__or_n");
    }

    // Removing only Orange Road recovers the old all-walk Central Passage route. Its former 37.3 m
    // c_w to c_mid trace now uses 13.4 + 24.3 m through the surveyed split at or_n.
    const central = choose(["or_s__or_n"], ["c_w", "or_n", "c_mid", "c_g2", "c_c", "c_e1", "c_s", ...south], 412.3);
    expect(central[0].totalLengthM - edge("c_w__or_n").lengthM! - edge("or_n__c_mid").lengthM! + 37.3).toBeCloseTo(411.9, 6);
    for (const r of [...direct, ...central]) {
      expect(r.steps.map(s => s.edgeId)).toContain("n_west__c_w");
      expect(r.steps.every(s => s.mode === "walk")).toBe(true);
    }

    // Closing the north-west link forces the eastern route. Its shorter distance than Central Passage
    // is outweighed by the 6.5 m flight at 1.6 per metre. None of these comparisons imply wheelchair access.
    const east = choose(["n_west__c_w"], ["n_jr", "n_low", "n_top", "n_h", "c_n", "c_e1", "c_s", ...south], 408.5);
    for (const r of east) {
      expect(r.steps.filter(s => s.mode === "stairs")).toMatchObject([{ edgeId: "n_top__n_low", lengthM: 6.5 }]);
      const cost = r.steps.reduce((sum, s) => sum + s.lengthM * (s.mode === "stairs" ? 1.6 : 1), 0);
      expect(cost).toBeCloseTo(412.4, 6);
      expect(direct[0].totalLengthM).toBeLessThan(r.totalLengthM);
      expect(r.totalLengthM).toBeLessThan(central[0].totalLengthM);
      expect(cost - central[0].totalLengthM).toBeCloseTo(0.1, 6);
    }
    for (const [from, to] of [["exit-20c", "jr-south-gate"], ["jr-south-gate", "exit-20c"]] as const) {
      expect(go(from, to, { ...profile, stepFree: true })).toMatchObject({ ok: false, reason: "no_path" });
    }
  });

  it("20b and Tobu North Gate stay search-only: findable, never routable", () => {
    const search = createSearchIndex(bundle);
    for (const [id, query] of [["exit-20b", "20b"], ["tobu-north-gate", "東武東上線 北改札"]] as const) {
      const p = poi(id);
      expect(p.connectorNodeIds, id).toEqual([]);
      expect(p.floorId, id).toBeNull();
      expect(p.displayPosition, id).toBeNull();
      const hit = search.search(query).find(h => h.poi.id === id);
      expect(hit, id).toBeDefined();
      expect(hit!.routable, id).toBe(false);
      for (const other of ["exit-22", "exit-20a", "exit-20c", "jr-central-gate-2"]) {
        const to = go(other, id), from = go(id, other);
        expect(to.ok, `${other}->${id}`).toBe(false);
        expect(from.ok, `${id}->${other}`).toBe(false);
        if (!to.ok) expect(to.reason).toBe("unknown_goal");
        if (!from.ok) expect(from.reason).toBe("unknown_start");
      }
    }
    // No node anywhere claims to be one of them either.
    const claimed = new Set(bundle.pois.flatMap(p => p.connectorNodeIds));
    for (const id of ["exit-20b", "tobu-north-gate"]) expect(poi(id).connectorNodeIds.some(n => claimed.has(n))).toBe(false);
    expect(search.search("20a").find(h => h.poi.id === "exit-20a")?.routable).toBe(true);
  });
});
