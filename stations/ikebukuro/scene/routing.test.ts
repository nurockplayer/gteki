// G2 evidence: the @gteki/navigation core routing matrix, run on the committed Ikebukuro bundle
// (gteki/station.json + graph.json + pois.json, parsed with parseStationFiles like the web app does).
//
// Already covered elsewhere, not repeated: packages/navigation router/present/review/truth tests on synthetic
// bundles; timed-search.test.ts "station-scale timed queries" (pruned vs unpruned search on this bundle with
// seeded random windows); Lane F goldens I1-I7 / IN1-IN5 (browser). This file adds what those do not: the
// matrix's rows asserted on the real Ikebukuro data.
//
// Mutations (closed link, one-way) are applied to a freshly parsed COPY of the bundle, so they show how the router
// treats the real graph under a changed fact; they are not claims about the real station.
//
// Not applicable to Ikebukuro, so no case here (premise asserted in "matrix rows that do not apply"):
//  - fare-paid boundary: all 82 edges are paid=false / crossesFareBoundary=false (fare-paid concourses are not modelled);
//  - cross-operator: every floor belongs to the single operator "public".
import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { parseStationFiles, type Edge, type StationBundle } from "@gteki/schema";
import { createRouter, describeRoute, routeBetween } from "../../../packages/navigation/src/index.ts";
import { WALKER_BODY } from "@gteki/scene-api";
import navmesh from "../navmesh-paths.json";
import columns from "./columns.json";
import { createSearchIndex } from "../../../packages/search/src/index.ts";

const read = (f: string): unknown => JSON.parse(fs.readFileSync(new URL(`../gteki/${f}`, import.meta.url), "utf8"));
/** A fresh parse each call, so a test may mutate its bundle freely. */
function load(): StationBundle {
  const parsed = parseStationFiles(read("station.json"), read("graph.json"), read("pois.json"));
  if (!parsed.ok || !parsed.bundle) throw new Error("Ikebukuro bundle failed to parse");
  return parsed.bundle;
}
const TICKETED = { fare: "ticketed", stepFree: false } as const;
const edgeOf = (b: StationBundle, id: string): Edge => b.edges.find((e) => e.id === id)!;

// I1 in Lane F's goldens: JR Central Gate 2 -> Exit 35.
const FROM = "g_jr_c2";
const TO = "x35";
const I1_NODES = ["g_jr_c2", "c_g2", "c_c", "c_e1", "c_n", "c_e2", "e_27j", "e_hall", "e_hall_stair_top", "e_hall_stair_foot", "e_low", "x35"];

describe("shortest path", () => {
  const bundle = load();
  const router = createRouter(bundle);

  it("JR Central Gate 2 -> Exit 35 is the golden route: 11 edges, 199.1 m, one floor change, two stair edges", () => {
    const r = router.route(FROM, TO, TICKETED);
    if (!r.ok) throw new Error(r.message);
    expect(r.nodeIds).toEqual(I1_NODES);
    expect(r.totalLengthM).toBeCloseTo(199.1, 6);
    expect(r.floorChanges).toBe(1);
    expect(r.steps.map((s) => s.mode)).toEqual(["walk", "walk", "walk", "walk", "walk", "walk", "walk", "walk", "stairs", "walk", "stairs"]);
    expect(r.synthetic).toBe(false);
  });

  it("is cheapest: for every pair of routable endpoints the route costs what an independent Dijkstra says (stairs 1.6 x length)", () => {
    const cost = (e: Edge) => e.lengthM! * (e.mode === "stairs" ? 1.6 : 1);
    const adj = new Map<string, { to: string; edge: Edge }[]>();
    for (const e of bundle.edges) {
      expect(e.lengthM, e.id).not.toBeNull();
      expect(e.direction, e.id).toBe("both"); // undirected here; one-way is exercised on a copy below
      for (const [a, b] of [[e.from, e.to], [e.to, e.from]] as const) (adj.get(a) ?? adj.set(a, []).get(a)!).push({ to: b, edge: e });
    }
    const dijkstra = (src: string) => {
      const dist = new Map<string, number>([[src, 0]]);
      const todo = new Set(adj.keys());
      while (todo.size) {
        let u: string | undefined;
        for (const n of todo) if (dist.has(n) && (u === undefined || dist.get(n)! < dist.get(u)!)) u = n;
        if (u === undefined) break;
        todo.delete(u);
        for (const { to, edge } of adj.get(u)!) {
          const d = dist.get(u)! + cost(edge);
          if (d < (dist.get(to) ?? Infinity)) dist.set(to, d);
        }
      }
      return dist;
    };
    const ends = [...new Set(bundle.pois.flatMap((p) => p.connectorNodeIds))];
    expect(ends.length).toBeGreaterThan(30);
    const pathCost = (ids: string[]) => ids.slice(1).reduce((sum, id, i) => {
      const e = bundle.edges.find((x) => (x.from === ids[i] && x.to === id) || (x.to === ids[i] && x.from === id))!;
      return sum + cost(e);
    }, 0);
    let pairs = 0;
    for (const a of ends) {
      const dist = dijkstra(a);
      for (const b of ends) {
        if (a === b) continue;
        const r = router.route(a, b, TICKETED);
        if (!r.ok) throw new Error(`${a} -> ${b}: ${r.reason}`);
        expect(pathCost(r.nodeIds), `${a} -> ${b}`).toBeCloseTo(dist.get(b)!, 6);
        expect(r.nodeIds[0]).toBe(a);
        expect(r.nodeIds.at(-1)).toBe(b);
        pairs++;
      }
    }
    expect(pairs).toBeGreaterThan(900);
  });

  it("connects the opposing 25 and 26 flights only via the surveyed B1 junction", () => {
    const unpaid = { fare: "unpaid_only", stepFree: false } as const;
    const poi = (id: string) => bundle.pois.find(p => p.id === id)!;
    const top = { x: 113.5, y: 122.5, z: 32.323 };
    expect(poi("exit-25")).toMatchObject({ paid: false, floorId: "street", connectorNodeIds: ["x25"], displayPosition: top });
    expect(bundle.nodes.find(n => n.id === "x25")).toMatchObject({ kind: "exit", floorId: "street", position: top });
    const north = edgeOf(bundle, "ne_j__x25"), south = edgeOf(bundle, "ne_j__x26");
    expect(north).toMatchObject({
      from: "ne_j", to: "x25", mode: "stairs", direction: "both", steps: true, wheelchair: false,
      hours: null, verification: "verified", geometryEvidence: { sourceIds: ["plateau-ubld-13116"] },
      accessEvidence: { sourceIds: ["toshima-underground-guide-2022"] },
    });
    expect(north.geometry?.at(-1)).toEqual(top);
    // PLATEAU lower edges of both flights, within one 0.5 m routing cell of the first rising samples.
    const junction = { x: 110, y: 108, z: 26.24 };
    for (const [edge, x, y] of [[north, 110.0815, 111.4955], [south, 106.6315, 102.0145]] as const) {
      const path = edge.geometry ?? [];
      expect(path[0]).toEqual(junction);
      const first = path.find(p => p.z !== null && p.z > junction.z)!;
      expect(Math.hypot(first.x - x, first.y - y), edge.id).toBeLessThan(0.5);
      expect(Math.sign(path.at(-1)!.y - junction.y)).toBe(edge === north ? 1 : -1);
    }
    for (const [a, b] of [["25", "26"], ["26", "25"]] as const) {
      const from = { kind: "poi", poi: poi("exit-" + a) } as const, to = poi("exit-" + b);
      const trip = routeBetween(router, from, to, unpaid);
      if (!trip.ok) throw new Error(trip.message);
      expect(trip.nodeIds).toEqual(["x" + a, "ne_j", "x" + b]);
      expect(trip.steps.map(s => [s.mode, s.fromFloorId, s.toFloorId])).toEqual([["stairs", "street", "b1"], ["stairs", "b1", "street"]]);
      expect(trip.crossesFareBoundary).toBe(false);
      expect(trip.unknowns.find(u => u.kind === "hours")?.edgeIds).toContain(north.id);
      expect(routeBetween(router, from, to, { ...unpaid, stepFree: true })).toMatchObject({ ok: false, reason: "no_path" });
      expect(routeBetween(router, from, to, { ...unpaid, hours: "require_known" }).ok).toBe(false);
    }
    // The opposite-side passage at 24 has no surveyed connector to either flight.
    expect(routeBetween(router, { kind: "poi", poi: poi("exit-24") }, poi("exit-25"), unpaid)).toMatchObject({ ok: false, reason: "unknown_start" });
    expect(routeBetween(router, { kind: "poi", poi: poi("exit-25") }, poi("exit-24"), unpaid)).toMatchObject({ ok: false, reason: "unknown_goal" });
  });

  it("a route is symmetric on an undirected graph: the reverse trip uses the same nodes backwards", () => {
    const fwd = router.route(FROM, TO, TICKETED);
    const back = router.route(TO, FROM, TICKETED);
    if (!fwd.ok || !back.ok) throw new Error("expected both routes");
    expect(back.nodeIds).toEqual([...fwd.nodeIds].reverse());
    expect(back.totalLengthM).toBeCloseTo(fwd.totalLengthM, 6);
  });

  // Exit 35 (E10): reversing the graph nodes alone can still send the walker round another side of a pillar.
  it.each([
    { edge: "c_e2__e_27j", pillar: "col_263", side: "north" },
    { edge: "e_hall__e_hall_stair_top", pillar: "col_276", side: "south" },
  ] as const)("retraces the shorter $side side of $pillar on $edge with room for the walker", ({ edge, pillar, side }) => {
    const { forward, reverse } = navmesh.edges[edge];
    expect(reverse).toEqual([...forward].reverse());

    const col = columns.columns.find(c => c.id === pillar)!;
    const [cx, cy] = col.centre;
    const angle = col.rotation_deg * Math.PI / 180, cos = Math.cos(angle), sin = Math.sin(angle);
    const crossings: string[] = [];
    let clearance = Infinity;
    for (let i = 1; i < forward.length; i++) {
      const a = forward[i - 1]!, b = forward[i]!;
      const dx = b[0]! - a[0]!, dy = b[1]! - a[1]!;
      if (a[0]! <= cx! && b[0]! > cx!) crossings.push(a[1]! + (cx! - a[0]!) * dy / dx > cy! ? "north" : "south");
      // Every point is within 5 mm of a sample. Subtract that bound from distance to the rotated footprint.
      const steps = Math.max(1, Math.ceil(Math.hypot(dx, dy) / 0.01));
      for (let j = 0; j <= steps; j++) {
        const x = a[0]! + dx * j / steps - cx!, y = a[1]! + dy * j / steps - cy!;
        const u = Math.abs(x * cos + y * sin) - col.width / 2;
        const v = Math.abs(y * cos - x * sin) - col.depth / 2;
        clearance = Math.min(clearance, Math.hypot(Math.max(0, u), Math.max(0, v)) - 0.005);
      }
    }
    expect(crossings).toEqual([side]);
    expect(clearance).toBeGreaterThanOrEqual(WALKER_BODY.radiusM);
  });
});

describe("no path / refusals", () => {
  const bundle = load();
  const router = createRouter(bundle);

  it("unknown ids and start == goal fail with their own reasons", () => {
    expect(router.route("nope", TO, TICKETED)).toMatchObject({ ok: false, reason: "unknown_start" });
    expect(router.route(FROM, "nope", TICKETED)).toMatchObject({ ok: false, reason: "unknown_goal" });
    expect(router.route(FROM, FROM, TICKETED)).toMatchObject({ ok: false, reason: "start_equals_goal" });
  });

  it("a search-only POI (no verified connector) refuses to route rather than guessing an entrance", () => {
    const searchOnly = bundle.pois.filter((p) => p.connectorNodeIds.length === 0);
    expect(searchOnly.length).toBe(501); // 20c reaches only its B1 stair foot. 20b, 24 and NewDays stay search-only.
    expect(searchOnly.filter((p) => p.category === "exit")).toHaveLength(31);
    // Central Gate 2 now has a printed passage approach; Central Gate 1 remains search-only.
    const exit35 = bundle.pois.find((p) => p.id === "exit-35")!;
    const gate = bundle.pois.find((p) => p.id === "jr-central-gate-2")!;
    const tobu = bundle.pois.find((p) => p.id === "tobu-central-gate-1")!;
    expect(routeBetween(router, { kind: "poi", poi: gate }, tobu, TICKETED)).toMatchObject({ ok: false, reason: "unknown_goal" });
    expect(routeBetween(router, { kind: "poi", poi: tobu }, exit35, TICKETED)).toMatchObject({ ok: false, reason: "unknown_start" });
    expect(routeBetween(router, { kind: "poi", poi: gate }, exit35, TICKETED)).toMatchObject({ ok: true });
  });

  it("Yurakucho South Passage West Gate is searchable but has no edge, so it refuses to route to Exit 4", () => {
    const gate = bundle.pois.find((p) => p.id === "metro-y-south-west-gate")!;
    const exit4 = bundle.pois.find((p) => p.id === "exit-4")!;
    expect(gate.names.some((n) => n.text === "有楽町線 南通路西改札")).toBe(true);
    expect(gate.connectorNodeIds).toEqual([]);
    expect(routeBetween(router, { kind: "poi", poi: gate }, exit4, TICKETED)).toMatchObject({ ok: false, reason: "unknown_start" });
    expect(routeBetween(router, { kind: "poi", poi: exit4 }, gate, TICKETED)).toMatchObject({ ok: false, reason: "unknown_goal" });
  });

  it("an unreachable goal is no_path, not search_limit (the only way to Exit 35's stair foot is cut)", () => {
    const b = load();
    edgeOf(b, "e_low__x35").closed = true;
    expect(createRouter(b).route(FROM, TO, TICKETED)).toMatchObject({ ok: false, reason: "no_path" });
  });
});

// #529 store entrance: ルミネ池袋's access page prints 「JR池袋駅南改札、正面右手よりすぐ」, so the store routes to
// the JR South Gate's own public-side connector and the arrival note quotes that wording without claiming a door.
describe("store entrance: ルミネ池袋 (#529)", () => {
  const bundle = load();
  const store = bundle.pois.find((p) => p.id === "shop-ikb-lumine")!;

  it("routes from a street-level exit to the store, ending on the gate's node, and brand search keeps working", () => {
    expect(store.connectorNodeIds).toEqual(["g_jr_s"]);
    const exit22 = bundle.pois.find((p) => p.id === "exit-22")!;
    const r = routeBetween(createRouter(bundle), { kind: "poi", poi: exit22 }, store, TICKETED);
    if (!r.ok) throw new Error(r.message);
    expect(r.nodeIds.at(-1)).toBe("g_jr_s");
    const arrive = describeRoute(bundle, r, "ja", store).at(-1)!;
    expect(arrive.kind).toBe("arrive");
    expect(arrive.text).toContain("JR池袋駅南改札、正面右手よりすぐ");
    expect(arrive.text).toContain("店内の階は未確認");
    // No tenant listing is attached to the store, and the LUMINE listings still search to their own POIs.
    const parsed = parseStationFiles(read("station.json"), read("graph.json"), read("pois.json"), read("tenants.json"));
    if (!parsed.ok || !parsed.bundle) throw new Error("Ikebukuro bundle with tenants failed to parse");
    expect((parsed.bundle.tenants ?? []).filter((t) => t.poiId === "shop-ikb-lumine")).toEqual([]);
    const index = createSearchIndex(parsed.bundle);
    expect(index.search("ルミネ池袋")[0]?.poi.id).toBe("shop-ikb-lumine");
    expect(index.search("HARBS")[0]?.poi.id).toBe("shop-ikb-lumine-000539");
  });
});

// #2361: エソラ池袋's access page prints 「JR線南改札から徒歩1分」, so it ties to the same gate node. Its Exit 5 has no node.
describe("station-level tie: エソラ池袋 (#2361)", () => {
  it("walks from search to the JR South Gate, says so, and names Exit 5 as unconnected", () => {
    const bundle = load();
    const store = createSearchIndex(bundle).search("エソラ池袋")[0]!.poi;
    expect(store.id).toBe("shop-ikb-esola");
    const exit22 = bundle.pois.find((p) => p.id === "exit-22")!;
    const r = routeBetween(createRouter(bundle), { kind: "poi", poi: exit22 }, store, { fare: "unpaid_only", stepFree: false });
    if (!r.ok) throw new Error(r.message);
    expect(r.nodeIds.at(-1)).toBe("g_jr_s");
    const text = (lang: "ja" | "en") => describeRoute(bundle, r, lang, store).at(-1)!.text;
    expect(text("ja")).toContain("案内は JR 南改札（改札外側）までです。");
    expect(text("ja")).toMatch(/出口は5番出口です.*経路はありません。/);
    expect(text("en")).toContain("Directions end at the JR South Gate");
    expect(text("en")).toMatch(/Its exit is Exit 5 .*there is no route to them\./);
  });
});

// #213 station-level tie: 西武池袋本店 prints 「南改札口から徒歩すぐ」 and routes to the same public-side node; both
// stores sit outside the fare gates, so 改札外のみ (unpaid_only) must still reach them.
describe("station-level tie: 西武池袋本店 (#213)", () => {
  const bundle = load();
  it("routes with unpaid_only to the JR South Gate's public side", () => {
    const exit22 = bundle.pois.find((p) => p.id === "exit-22")!;
    for (const [id, exit] of [["shop-ikb-seibu-honten", "x38"], ["shop-ikb-lumine", "g_jr_s"]]) {
      const store = bundle.pois.find((p) => p.id === id)!;
      const r = routeBetween(createRouter(bundle), { kind: "poi", poi: exit22 }, store, { fare: "unpaid_only", stepFree: false });
      if (!r.ok) throw new Error(`${id}: ${r.message}`);
      expect(r.nodeIds.at(-1)).toBe(exit);
    }
  });
});

describe("one-way (wrong-way) edges", () => {
  it("Ikebukuro publishes no one-way edges, so wrong-way cannot arise from the real data", () => {
    expect(load().edges.filter((e) => e.direction !== "both")).toEqual([]);
  });

  it("on a copy where Exit 35's last stair is made one-way, the forward trip works and the reverse refuses", () => {
    const b = load();
    const last = edgeOf(b, "e_low__x35");
    expect([last.from, last.to]).toEqual(["e_low", "x35"]);
    last.direction = "forward";
    const router = createRouter(b);
    expect(router.route(FROM, TO, TICKETED)).toMatchObject({ ok: true });
    expect(router.route(TO, FROM, TICKETED)).toMatchObject({ ok: false, reason: "no_path" });
    // the stair's own traversal direction is never reported as reversed on the forward trip
    const fwd = router.route("e_low", TO, TICKETED);
    if (!fwd.ok) throw new Error(fwd.message);
    expect(fwd.steps.map((s) => s.reversed)).toEqual([false]);
  });
});

describe("closed link", () => {
  const baseline = (() => {
    const r = createRouter(load()).route(FROM, TO, TICKETED);
    if (!r.ok) throw new Error(r.message);
    return r;
  })();

  it("a closed edge on a loop is rerouted around, at a longer length, and is never entered", () => {
    const b = load();
    edgeOf(b, "c_c__c_e1").closed = true; // on the central passage; the station's public loops give a way round
    const r = createRouter(b).route(FROM, TO, TICKETED);
    if (!r.ok) throw new Error(r.message);
    expect(r.steps.map((s) => s.edgeId)).not.toContain("c_c__c_e1");
    expect(r.nodeIds[0]).toBe(FROM);
    expect(r.nodeIds.at(-1)).toBe(TO);
    expect(r.totalLengthM).toBeGreaterThan(baseline.totalLengthM * 2);
  });

  it("closing it for the query (profile.extraClosedEdgeIds) gives the identical route as closing it in the data", () => {
    const b = load();
    edgeOf(b, "c_c__c_e1").closed = true;
    const inData = createRouter(b).route(FROM, TO, TICKETED);
    const perQuery = createRouter(load()).route(FROM, TO, { ...TICKETED, extraClosedEdgeIds: ["c_c__c_e1"] });
    if (!inData.ok || !perQuery.ok) throw new Error("expected reroutes");
    expect(perQuery.nodeIds).toEqual(inData.nodeIds);
    expect(perQuery.totalLengthM).toBe(inData.totalLengthM);
  });

  it("a closed edge with no way round (a spur) is no_path", () => {
    const b = load();
    edgeOf(b, "e_27j__e_hall").closed = true;
    expect(createRouter(b).route(FROM, TO, TICKETED)).toMatchObject({ ok: false, reason: "no_path" });
    expect(createRouter(load()).route(FROM, TO, { ...TICKETED, extraClosedEdgeIds: ["e_27j__e_hall"] })).toMatchObject({ ok: false, reason: "no_path" });
  });
});

describe("level transition", () => {
  const bundle = load();
  const route = (() => {
    const r = createRouter(bundle).route(FROM, TO, TICKETED);
    if (!r.ok) throw new Error(r.message);
    return r;
  })();

  it("the route climbs by stairs from B1 to street level: step floors change on the last edge, floorChanges counts it", () => {
    const stairs = route.steps.filter((s) => s.mode === "stairs");
    expect(stairs.map((s) => s.edgeId)).toEqual(["e_hall_stair_top__e_hall_stair_foot", "e_low__x35"]);
    const last = route.steps.at(-1)!;
    expect([last.fromFloorId, last.toFloorId]).toEqual(["b1", "street"]);
    expect(route.floorChanges).toBe(1);
    // stairs are costed and timed as stairs: 0.5 m/s on the stairs, 1.2 m/s walking
    const walkM = route.steps.filter((s) => s.mode === "walk").reduce((m, s) => m + s.lengthM, 0);
    const stairM = stairs.reduce((m, s) => m + s.lengthM, 0);
    expect(route.estimatedSeconds).toBeCloseTo(walkM / 1.2 + stairM / 0.5, 0);
  });

  it("the narration names the stairs in both languages, down-then-up (the dip is real) and ends at street level", () => {
    const ja = describeRoute(bundle, route, "ja");
    const en = describeRoute(bundle, route, "en");
    const stairsJa = ja.filter((i) => i.kind === "stairs");
    expect(stairsJa.map((i) => i.vertical)).toEqual(["down", "up"]);
    expect(stairsJa.at(-1)!.toFloorId).toBe("street");
    expect(stairsJa.at(-1)!.text).toContain("地上");
    const stairsEn = en.filter((i) => i.kind === "stairs");
    expect(stairsEn).toHaveLength(2);
    expect(stairsEn.map((i) => i.text.toLowerCase()).join(" ")).toMatch(/stairs/);
    expect(en[0]!.kind).toBe("start");
    expect(en.at(-1)!.kind).toBe("arrive");
    // every route step is narrated exactly once
    const covered = en.flatMap((i) => i.stepIndexes).sort((a, b) => a - b);
    expect(covered).toEqual(route.steps.map((_, i) => i));
  });
});

describe("freshness (stale data)", () => {
  const router = createRouter(load());
  const at = (today?: string, staleAfterDays?: number) => {
    const r = router.route(FROM, TO, { ...TICKETED, ...(today ? { today } : {}), ...(staleAfterDays ? { staleAfterDays } : {}) });
    if (!r.ok) throw new Error(r.message);
    return r;
  };

  it("reports its evidence dates: oldest source 2022-01 (Toshima guide), checked 2026-12-24, no undated or expired source", () => {
    const r = at("2026-12-24");
    expect(r.oldestSourceDate).toBe("2022-01");
    expect(r.evidenceCheckedDate).toBe("2026-12-24");
    expect(r.undatedSourceIds).toEqual([]);
    expect(r.expiredSourceIds).toEqual([]);
  });

  it("is stale on 2026-10-22 under the default 730 days (a 2022 guide), fresh when the guide is recent, and not evaluable with no date", () => {
    expect(at("2026-10-22").stale).toBe(true);
    expect(at("2023-06-01").stale).toBe(false);
    expect(at(undefined).stale).toBeNull();
    expect(at("2026-10-22", 3650).stale).toBe(false);
  });
});

describe("strict hours and step-free", () => {
  const bundle = load();
  const router = createRouter(bundle);

  it("opening hours are unknown on every edge: the default warns (hours unknown), strict require_known fails closed", () => {
    expect(bundle.edges.every((e) => e.hours === null)).toBe(true);
    const warn = router.route(FROM, TO, TICKETED);
    if (!warn.ok) throw new Error(warn.message);
    expect(warn.unknowns.find((u) => u.kind === "hours")!.edgeIds).toHaveLength(warn.steps.length);
    expect(warn.timeRestricted).toEqual([]);
    expect(router.route(FROM, TO, { ...TICKETED, hours: "require_known" })).toMatchObject({ ok: false, reason: "no_path" });
  });

  it("a departure time cannot open unknown hours: with `at` and the default it still routes with hours unknown, never as open", () => {
    const r = router.route(FROM, TO, { ...TICKETED, at: { weekday: "mon", minutes: 600 } });
    if (!r.ok) throw new Error(r.message);
    expect(r.unknowns.some((u) => u.kind === "hours")).toBe(true);
    expect(r.waitSeconds).toBe(0);
  });

  it("step-free fails closed: wheelchair access is false on stairs and unknown (null) on every other edge, so even the flat walk to the gate stair foot has none", () => {
    expect(bundle.edges.filter((e) => e.wheelchair !== (e.mode === "stairs" ? false : null)).map((e) => e.id)).toEqual([]);
    expect(bundle.edges.some((e) => e.wheelchair === false)).toBe(true);
    expect(router.route(FROM, TO, { ...TICKETED, stepFree: true })).toMatchObject({ ok: false, reason: "no_path" });
    expect(router.route(FROM, "c_e2", { ...TICKETED, stepFree: true })).toMatchObject({ ok: false, reason: "no_path" });
  });

  it("avoiding stairs removes every exit stair: Exit 35 is unreachable, the flat passage still routes", () => {
    expect(router.route(FROM, TO, { ...TICKETED, avoidModes: ["stairs"] })).toMatchObject({ ok: false, reason: "no_path" });
    expect(router.route(FROM, "c_e2", { ...TICKETED, avoidModes: ["stairs"] })).toMatchObject({ ok: true });
  });
});

describe("matrix rows that do not apply to Ikebukuro (premise asserted, no routing case)", () => {
  const bundle = load();
  it("fare-paid boundary: no edge is paid or crosses a fare boundary, so unpaid_only changes nothing", () => {
    expect(bundle.nodes).toHaveLength(79);
    expect(bundle.edges).toHaveLength(82);
    expect(bundle.edges.every(e => e.verification === "verified")).toBe(true);
    expect(bundle.edges.filter((e) => e.paid !== false || e.crossesFareBoundary !== false)).toEqual([]);
    const router = createRouter(bundle);
    const a = router.route(FROM, TO, TICKETED);
    const b = router.route(FROM, TO, { fare: "unpaid_only", stepFree: false });
    expect(JSON.stringify({ ...b, profile: null })).toBe(JSON.stringify({ ...a, profile: null }));
  });

  it("cross-operator: every floor belongs to the one operator 'public'", () => {
    expect(new Set(bundle.floors.map((f) => f.operatorId))).toEqual(new Set(["public"]));
    const r = createRouter(bundle).route(FROM, TO, TICKETED);
    if (!r.ok) throw new Error(r.message);
    expect(r.operatorIds).toEqual(["public"]);
  });
});

// #161: the in-app PLATEAU credit is the Owner's Q10 Option A string (Ikebukuro keeps real TP heights, so no
// base-adjustment parenthetical), and the unverified "CC BY 4.0" label is never shown.
describe("PLATEAU source credit (#161)", () => {
  const source = load().sources.find((s) => s.id === "plateau-ubld-13116")!;

  it("uses the Option A string, with no CC BY label and no Shinjuku base-adjustment parenthetical", () => {
    expect(source.attribution).toBe("出典：国土交通省 Project PLATEAU（3D都市モデル）を加工して作成");
    expect(source.attribution).not.toMatch(/CC[ -]?BY/i);
    expect(source.attribution).not.toContain("建物の基部");
    expect(source.license?.name ?? "").not.toMatch(/CC[ -]?BY/i);
    expect(source.license?.url).toBe("https://www.mlit.go.jp/plateau/site-policy/");
  });
});
