// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { expect, it } from "vitest";
import type { Edge, Poi } from "../../packages/schema/src/index.ts";
import { createSyntheticBundle, syntheticEdge } from "../../packages/navigation/src/fixtures.ts";
import { formatJourneys, guideCoverage, journeys, loadGuidePaths, type GuidePaths } from "./journeys.ts";
import { loadPublicBundles } from "./report.ts";

const template = createSyntheticBundle().pois[1]!;
const poi = (id: string, category: string, connectors: string[], paid: boolean): Poi =>
  ({ ...template, id, category: category as Poi["category"], connectorNodeIds: connectors, paid });
const build = (edges: Edge[], pois: Poi[]) => ({ ...createSyntheticBundle(edges), pois });
const zero = { exits: 0, platforms: 0, gates: 0 };
// Synthetic nodes: start x=0, a x=10, goal x=20. Baked paths are invented test data.
const both = (from: number, to: number) => ({ forward: [[from, 0, 0], [to, 0, 0]], reverse: [[to, 0, 0], [from, 0, 0]] });
const line = (edges: Edge[] = [syntheticEdge("e1", "start", "a"), syntheticEdge("e2", "a", "goal")]) =>
  build(edges, [poi("E", "exit", ["start"], false), poi("G", "ticket_gate", ["goal"], false)]);
const guide = (bundle: ReturnType<typeof build>, nav: GuidePaths) => journeys(bundle, nav).guide!;
const gap = (direction: string | null, reason: string, ids: Partial<Record<"missing" | "suspect" | "joins", string[]>> = {}) =>
  ({ poi: "E", gate: direction ? "G" : null, direction, reason, missing: [], suspect: [], joins: [], ...ids });

it("counts a continuous baked guide both ways, shortest unpaid gate for exits and ticketed gate for platforms", () => {
  const bundle = build([syntheticEdge("e1", "start", "a"), syntheticEdge("e2", "a", "goal")], [poi("E", "exit", ["start"], false),
    poi("G1", "ticket_gate", ["a"], false), poi("G2", "ticket_gate", ["goal"], false), poi("P", "platform", ["goal"], true)]);
  expect(guide(bundle, { edges: { e1: both(0, 10), e2: both(10, 20) } }))
    .toEqual({ reachable: { exits: 1, platforms: 1 }, bothWays: { exits: 1, platforms: 1 }, gaps: [] });
  // G1 is the shortest gate, so the exit stays covered; the platform's graph fallback never counts as baked.
  expect(guide(bundle, { edges: { e1: both(0, 10) } })).toEqual({ reachable: { exits: 1, platforms: 1 }, bothWays: { exits: 1, platforms: 0 },
    gaps: [{ ...gap("toward", "guide", { missing: ["e2:forward"] }), poi: "P", gate: "G1" },
      { ...gap("away", "guide", { missing: ["e2:reverse"] }), poi: "P", gate: "G1" }] });
});

it("never counts a failed join, a suspect edge, a missing return or a paid-only gate", () => {
  const shifted = { e1: both(0, 10), e2: { ...both(10, 20), forward: [[10, 1, 0], [20, 0, 0]] } };
  expect(guide(line(), { edges: shifted }).gaps).toEqual([gap("toward", "guide", { joins: ["e1:forward>e2:forward"] })]);
  expect(guide(line(), { edges: shifted, joins: { "e1:forward>e2:forward": [[10, 0, 0], [10, 1, 0]] } }).bothWays.exits).toBe(1);
  const suspect = guide(line(), { edges: { e1: { ...both(0, 10), suspectPolyline: true }, e2: both(10, 20) } });
  expect(suspect.bothWays.exits).toBe(0);
  expect(suspect.gaps).toEqual([gap("toward", "guide", { suspect: ["e1"] }), gap("away", "guide", { suspect: ["e1"] })]);
  const full = { edges: { e1: both(0, 10), e2: both(10, 20) } };
  const oneWay = guide(line([syntheticEdge("e1", "start", "a", { direction: "forward" }), syntheticEdge("e2", "a", "goal")]), full);
  expect(oneWay).toEqual({ reachable: { exits: 1, platforms: 0 }, bothWays: { exits: 0, platforms: 0 }, gaps: [gap("away", "no_return")] });
  const paid = guide(line([syntheticEdge("e1", "start", "a"), syntheticEdge("e2", "a", "goal", { paid: true })]), full);
  expect(paid).toEqual({ reachable: { exits: 0, platforms: 0 }, bothWays: { exits: 0, platforms: 0 }, gaps: [gap(null, "no_gate")] });
  expect(journeys(line()).guide).toBeNull();
});

it("never counts a fallback-marked edge in either direction, even with a fully baked or stale one-way path", () => {
  const edges = { e1: both(0, 10), e2: both(10, 20) };
  expect(guide(line(), { edges }).bothWays.exits).toBe(1);
  const marked = guide(line(), { edges, fallback: ["e2"] });
  expect(marked.bothWays.exits).toBe(0);
  expect(marked.gaps).toEqual([gap("toward", "guide", { missing: ["e2:forward"] }), gap("away", "guide", { missing: ["e2:reverse"] })]);
  const stale = guide(line(), { edges: { e1: both(0, 10), e2: { forward: both(10, 20).forward } }, fallback: ["e2"] });
  expect(stale.bothWays.exits).toBe(0);
  expect(stale.gaps.map((x) => x.missing)).toEqual([["e2:forward"], ["e2:reverse"]]);
  // Other edges keep their metrics.
  expect(guide(line(), { edges, fallback: ["unrelated"] }).bothWays.exits).toBe(1);
});

it("keeps real guide coverage consistent with the public routes and never counts graph fallback as baked", () => {
  let reachable = 0;
  for (const bundle of loadPublicBundles()) {
    const result = journeys(bundle, loadGuidePaths(bundle.station.id)), g = result.guide!;
    expect(g.reachable.exits).toBe(result.unpaid.toward.exits);
    expect(g.reachable.platforms).toBe(result.routes.toward.platforms);
    for (const [kind, category] of [["exits", "exit"], ["platforms", "platform"]] as const) {
      const ids = new Set(bundle.pois.filter((p) => p.category === category).map((p) => p.id));
      const broken = new Set(g.gaps.filter((x) => x.reason !== "no_gate" && ids.has(x.poi)).map((x) => x.poi));
      expect(g.bothWays[kind] + broken.size).toBe(g.reachable[kind]);
    }
    for (const x of g.gaps.filter((x) => x.reason !== "no_gate")) expect(x.gate && x.direction).toBeTruthy();
    const bare = guideCoverage(bundle, { edges: {} });
    expect(bare.bothWays).toEqual({ exits: 0, platforms: 0 });
    expect(bare.gaps.filter((x) => x.direction === "toward" && x.missing.length > 0).length).toBe(bare.reachable.exits + bare.reachable.platforms);
    expect(formatJourneys(result)).toContain("continuous baked guide");
    reachable += g.reachable.exits + g.reachable.platforms;
  }
  expect(reachable).toBeGreaterThan(0);
});

// Floors for the shipped guides baked with NAVMESH_BAKE (minRegionArea 3). Raise them as coverage grows; never lower them.
// `full` POIs must guide both ways to their nearest eligible gate (strict unpaid for exits, ticketed for platforms);
// `edges` are the small islands the island filter has to keep: E27 B022 lift edges and the Ikebukuro north passage and stair connections.
const GUIDE_FLOOR: Record<string, { exits: number; platforms?: number; full: string[]; edges: string[] }> = {
  shinjuku: { exits: 6, platforms: 1, full: ["poi:exit:2", "poi:exit:3", "poi:platform:oedo"],
    edges: ["e:65edd7ca50844b609d4dcb25bd296936", "e:ed7e56a8e6234197be06280fcb24aecc"] },
  ikebukuro: { exits: 26, full: ["exit-25", "exit-26", "exit-20a", "exit-20c"], edges: ["n_20a__n_20c", "n_20c__x20cf", "ne_j__x25", "ne_j__x26", "n_top__n_low", "n_20a__x20a", "n_west__c_w"] },
};

it("keeps the real covered journeys continuously guided both ways in both public stations", () => {
  const seen: string[] = [];
  for (const bundle of loadPublicBundles()) {
    const floor = GUIDE_FLOOR[bundle.station.id];
    if (!floor) continue;
    seen.push(bundle.station.id);
    const nav = loadGuidePaths(bundle.station.id), g = journeys(bundle, nav).guide!;
    expect(g.bothWays.exits).toBeGreaterThanOrEqual(floor.exits);
    if (floor.platforms !== undefined) expect(g.bothWays.platforms).toBeGreaterThanOrEqual(floor.platforms);
    const nodeIds = new Set(bundle.nodes.map((node) => node.id));
    for (const id of floor.full) {
      const target = bundle.pois.find((p) => p.id === id);
      // Present and routable, so guideCoverage measures it; no gap of any kind means both legs via the same nearest gate.
      expect(target?.connectorNodeIds.some((node) => nodeIds.has(node)), id).toBe(true);
      expect(g.gaps.filter((x) => x.poi === id), id).toEqual([]);
    }
    for (const id of floor.edges) {
      expect(nav.fallback ?? [], id).not.toContain(id);
      const paths = nav.edges[id];
      expect(paths?.suspectPolyline, id).toBeUndefined();
      expect(paths?.forward?.length ?? 0, `${id}:forward`).toBeGreaterThanOrEqual(2);
      expect(paths?.reverse?.length ?? 0, `${id}:reverse`).toBeGreaterThanOrEqual(2);
    }
  }
  expect(seen.sort()).toEqual(["ikebukuro", "shinjuku"]);
});

it("counts a true one-way connection separately from the reverse and round trips only with the same peer", () => {
  const result = journeys(build([
    syntheticEdge("exit-gate", "start", "a", { direction: "forward" }),
    syntheticEdge("gate-platform", "a", "goal", { mode: "stairs" }),
  ], [poi("E", "exit", ["start"], false), poi("G", "ticket_gate", ["a"], false), poi("P", "platform", ["goal"], true)]));
  expect(result.routes.toward).toEqual({ exits: 1, platforms: 1, gates: 1 });
  expect(result.routes.away).toEqual({ exits: 0, platforms: 1, gates: 1 });
  expect(result.routes.roundTrip).toEqual({ exits: 0, platforms: 1, gates: 1 });
  expect(result.unpaid.toward).toEqual({ exits: 1, platforms: 0, gates: 1 });
  expect(result.unpaid.away).toEqual(zero);
  // Stairs are routable but never strict step-free.
  expect(result.stepFree.toward).toEqual({ exits: 1, platforms: 0, gates: 1 });
  expect(result.stepFree.away).toEqual(zero);
  expect(result.oneWay).toEqual(["E (toward only)"]);
  expect(result.example).toMatchObject({ roundTrip: true });
});

it("does not pair a round trip across different gates", () => {
  const result = journeys(build([
    syntheticEdge("e-g1", "start", "a", { direction: "forward" }),
    syntheticEdge("g2-e", "b", "start", { direction: "forward" }),
  ], [poi("E", "exit", ["start"], false), poi("G1", "ticket_gate", ["a"], false), poi("G2", "ticket_gate", ["b"], false)]));
  expect(result.routes.toward.exits).toBe(1);
  expect(result.routes.away.exits).toBe(1);
  expect(result.routes.roundTrip).toEqual(zero);
});

it("reports missing connectors apart from POIs with no route, and ignores preview-only edges", () => {
  const result = journeys(build([
    syntheticEdge("preview", "start", "a", { verification: "geometry_only" }),
  ], [poi("E", "exit", ["start"], false), poi("E-none", "exit", [], false), poi("E-ghost", "exit", ["nowhere"], false),
    poi("G", "ticket_gate", ["a"], false), poi("P", "platform", ["isolated"], true)]));
  expect(result.missingConnector).toEqual(["E-none", "E-ghost"]);
  expect(result.noRoute).toEqual(["E", "G", "P"]);
  expect(result.routes.toward).toEqual(zero);
  expect(result.example).toBeNull();
});

it("never counts coincident endpoints and tolerates an empty station", () => {
  const same = journeys(build([syntheticEdge("loop", "start", "a")],
    [poi("E", "exit", ["a"], false), poi("G", "ticket_gate", ["a"], false)]));
  expect(same.routes.toward).toEqual(zero);
  expect(same.noRoute).toEqual(["E", "G"]);
  const empty = journeys(build([], []));
  expect(empty).toMatchObject({ totals: zero, routes: { roundTrip: zero }, missingConnector: [], noRoute: [], example: null });
  expect(formatJourneys(empty)).toContain("example: none");
});

it("summarises both public Explorers consistently without changing the bundles", () => {
  for (const bundle of loadPublicBundles()) {
    const before = JSON.stringify([bundle.pois, bundle.edges]);
    const result = journeys(bundle);
    expect(JSON.stringify([bundle.pois, bundle.edges])).toBe(before);
    expect(result.station).toBe(bundle.station.id);
    for (const key of ["exits", "platforms", "gates"] as const) {
      for (const metric of [result.routes, result.unpaid, result.stepFree]) {
        for (const way of ["toward", "away"] as const) {
          expect(metric.roundTrip[key]).toBeLessThanOrEqual(metric[way][key]);
          expect(metric[way][key]).toBeLessThanOrEqual(result.totals[key]);
        }
      }
      expect(result.stepFree.toward[key]).toBeLessThanOrEqual(result.routes.toward[key]);
      expect(result.stepFree.away[key]).toBeLessThanOrEqual(result.routes.away[key]);
    }
    expect(result.unpaid.toward.platforms + result.unpaid.away.platforms).toBe(0);
    const text = formatJourneys(result);
    expect(text).toContain(result.station);
    expect(text).toContain("missing connectors");
  }
});
