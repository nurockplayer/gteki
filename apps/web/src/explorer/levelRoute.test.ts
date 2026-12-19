// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import type * as THREE from "three";
import { describe, expect, it } from "vitest";
import { DEFAULT_PROFILE, createRouter, routeBetween, routePolyline, type PolylinePoint, type RouteResult, type RouteStep } from "@gteki/navigation";
import type { Edge, StationBundle } from "@gteki/schema";
import { createSyntheticBundle, syntheticEdge, syntheticEvidence } from "../../../../packages/navigation/src/fixtures.ts";
import { loadShinjukuBundle } from "../../../../stations/shinjuku/data/bundle.ts";
import { loadGuidePaths } from "../../../../tools/coverage-matrix/journeys.ts";
import { loadPublicBundles } from "../../../../tools/coverage-matrix/report.ts";
import { levelRoute, type LevelRoute } from "./levelRoute.ts";
import { R } from "./geometry.ts";
import { stationLevels } from "./stationLevels.ts";

// ---- Invented fixture: coordinates are made up for tests ----

type P = readonly [number, number, number];
const NODES: [string, string, P][] = [
  ["c0", "concourse", [0, 0, 0]], ["c1", "concourse", [10, 0, 0]], ["c2", "concourse", [20, 0, 0]],
  ["u0", "upper", [20, 10, 4]], ["u1", "upper", [30, 10, 4]],
  ["d0", "concourse", [40, 0, 0]], ["d1", "concourse", [50, 0, 0]], ["m0", "mid", [20, 5, 2]],
];
const EDGES: [string, string, string, Edge["mode"], P[]][] = [
  ["w1", "c0", "c1", "walk", [[0, 0, 0], [5, 2, 0], [10, 0, 0]]],
  ["w2", "c1", "c2", "walk", [[10, 0, 0], [15, -1, 0], [20, 0, 0]]],
  ["up", "c2", "u0", "stairs", [[20, 0, 0], [20, 5, 2], [20, 10, 4]]],
  ["w3", "u0", "u1", "walk", [[20, 10, 4], [25, 12, 4], [30, 10, 4]]],
  ["dn", "u1", "d0", "escalator", [[30, 10, 4], [35, 5, 2], [40, 0, 0]]],
  ["w4", "d0", "d1", "walk", [[40, 0, 0], [45, 1, 0], [50, 0, 0]]],
  ["a", "c2", "m0", "stairs", [[20, 0, 0], [20, 2.5, 1], [20, 5, 2]]],
  ["b", "m0", "u0", "stairs", [[20, 5, 2], [20, 7.5, 3], [20, 10, 4]]],
];

function fixture(): StationBundle {
  const b = createSyntheticBundle([]);
  b.sources.push({ ...b.sources[0]!, id: "private-src", notes: "[tier P] invented private addition" });
  b.floors.push({ ...b.floors[1]!, id: "mid", intermediate: true, elevationM: 2, renderElevationM: 2,
    sourceLabels: [{ operatorId: "operator-a", label: "B1–1F", sourceId: "fixture-geometry" }] });
  b.nodes = NODES.map(([id, floorId, [x, y, z]]) => ({ id, floorId, position: { x, y, z }, kind: "junction" as const, inOut: null, sourceRefs: [] }));
  b.edges = EDGES.map(([id, from, to, mode, pts]) =>
    syntheticEdge(id, from, to, { mode, verification: "verified", geometry: pts.map(([x, y, z]) => ({ x, y, z })) }));
  b.pois = [];
  return b;
}

/** Steps along the named edges; a leading "~" walks the edge backwards. */
function route(b: StationBundle, ...ids: string[]): { steps: RouteStep[]; line: PolylinePoint[] } {
  const nodes = new Map(b.nodes.map((n) => [n.id, n]));
  const steps = ids.map((raw): RouteStep => {
    const reversed = raw.startsWith("~");
    const e = b.edges.find((x) => x.id === raw.replace("~", ""))!;
    const [from, to] = reversed ? [e.to, e.from] : [e.from, e.to];
    return { edgeId: e.id, fromNodeId: from, toNodeId: to, reversed, mode: e.mode, lengthM: 10,
      fromFloorId: nodes.get(from)!.floorId, toFloorId: nodes.get(to)!.floorId };
  });
  const nodeIds = [steps[0]!.fromNodeId, ...steps.map((s) => s.toNodeId)];
  return { steps, line: routePolyline(b, { nodeIds, steps } as unknown as RouteResult) };
}

/** Plain numbers, +0 for -0, so expectations read as renderer (x, z, -y) triples. */
const xyz = (v: THREE.Vector3): number[] => [v.x + 0, v.y + 0, v.z + 0];
const runs = (r: ReturnType<typeof levelRoute>) => r.runs.map((run) => run.map(xyz));
const landings = (r: ReturnType<typeof levelRoute>) => r.landings.map((l) => ({ at: xyz(l.at), mode: l.mode, direction: l.direction, travel: l.travel }));
const EMPTY = { runs: [], landings: [] };
const FORWARD = ["w1", "w2", "up", "w3", "dn", "w4"];

describe("levelRoute on an invented fixture", () => {
  it("splits a crossing and return into disjoint runs with exact landings, never a chord across floors", () => {
    const b = fixture();
    const { steps, line } = route(b, ...FORWARD);
    const conc = levelRoute(b, { id: "concourse" }, steps, line);
    expect(runs(conc)).toEqual([
      [[0, 0, 0], [5, 0, -2], [10, 0, 0], [15, 0, 1], [20, 0, 0]],
      [[40, 0, 0], [45, 0, -1], [50, 0, 0]],
    ]);
    expect(landings(conc)).toEqual([
      { at: [20, 0, 0], mode: "stairs", direction: "up", travel: "leave" },
      { at: [40, 0, 0], mode: "escalator", direction: "down", travel: "enter" },
    ]);
    const upper = levelRoute(b, { id: "upper" }, steps, line);
    expect(runs(upper)).toEqual([[[20, 4, -10], [25, 4, -12], [30, 4, -10]]]);
    expect(landings(upper)).toEqual([
      { at: [20, 4, -10], mode: "stairs", direction: "up", travel: "enter" },
      { at: [30, 4, -10], mode: "escalator", direction: "down", travel: "leave" },
    ]);
    for (const p of [...conc.runs.flat(), ...conc.landings.map((l) => l.at)]) expect(p.y).toBe(0);
    for (const p of [...upper.runs.flat(), ...upper.landings.map((l) => l.at)]) expect(p.y).toBe(4);
  });

  it("follows the route's orientation on the reverse trip", () => {
    const b = fixture();
    const { steps, line } = route(b, "~w4", "~dn", "~w3", "~up", "~w2", "~w1");
    const conc = levelRoute(b, { id: "concourse" }, steps, line);
    expect(runs(conc)).toEqual([
      [[50, 0, 0], [45, 0, -1], [40, 0, 0]],
      [[20, 0, 0], [15, 0, 1], [10, 0, 0], [5, 0, -2], [0, 0, 0]],
    ]);
    expect(landings(conc)).toEqual([
      { at: [40, 0, 0], mode: "escalator", direction: "up", travel: "leave" },
      { at: [20, 0, 0], mode: "stairs", direction: "down", travel: "enter" },
    ]);
    expect(landings(levelRoute(b, { id: "upper" }, steps, line)).map((l) => [l.mode, l.direction, l.travel]))
      .toEqual([["escalator", "up", "enter"], ["stairs", "down", "leave"]]);
  });

  it("draws only the ends on a level for a chain through an intermediate landing, which is no level of its own", () => {
    const b = fixture();
    const { steps, line } = route(b, "w1", "w2", "a", "b", "w3");
    const conc = levelRoute(b, { id: "concourse" }, steps, line);
    expect(runs(conc)).toEqual([[[0, 0, 0], [5, 0, -2], [10, 0, 0], [15, 0, 1], [20, 0, 0]]]);
    expect(landings(conc)).toEqual([{ at: [20, 0, 0], mode: "stairs", direction: "up", travel: "leave" }]);
    const upper = levelRoute(b, { id: "upper" }, steps, line);
    expect(landings(upper)).toEqual([{ at: [20, 4, -10], mode: "stairs", direction: "up", travel: "enter" }]);
    expect(runs(upper)).toEqual([[[20, 4, -10], [25, 4, -12], [30, 4, -10]]]);
    expect(stationLevels(b, "ja").map((l) => l.id)).not.toContain("mid");
    expect(levelRoute(b, { id: "mid" }, steps, line)).toEqual(EMPTY);
  });

  it("returns nothing for a level the bundle does not list", () => {
    const b = fixture();
    const { steps, line } = route(b, ...FORWARD);
    for (const id of ["nowhere", "other-concourse", "concourse+upper"]) expect(levelRoute(b, { id }, steps, line)).toEqual(EMPTY);
  });

  type Mutation = [name: string, apply: (b: StationBundle, r: { steps: RouteStep[]; line: PolylinePoint[] }) => void, ids?: string[]];
  const edgeOf = (b: StationBundle, id: string) => b.edges.find((e) => e.id === id)!;
  const MUTATIONS: Mutation[] = [
    ["one-way edge walked backwards", (b) => { edgeOf(b, "up").direction = "forward"; }, ["~w4", "~dn", "~w3", "~up", "~w2", "~w1"]],
    ["closed edge", (b) => { edgeOf(b, "w2").closed = true; }],
    ["unverified edge", (b) => { edgeOf(b, "w3").verification = "unverified"; }],
    ["scene-gap edge", (b) => { edgeOf(b, "up").attributes = { sceneGap: true }; }],
    ["approximate-height edge", (b) => { edgeOf(b, "w4").attributes = { displayHeightApprox: true }; }],
    ["walk edge chorded across floors", (b, r) => { edgeOf(b, "up").mode = "walk"; r.steps[2] = { ...r.steps[2]!, mode: "walk" }; }],
    ["private geometry source", (b) => { edgeOf(b, "w2").geometryEvidence = syntheticEvidence("private-src"); }],
    ["private node source", (b) => { b.nodes.find((n) => n.id === "c1")!.sourceRefs = [{ sourceId: "private-src", featureId: "c1" }]; }],
    ["missing edge", (b) => { b.edges = b.edges.filter((e) => e.id !== "w3"); }],
    ["edge mode differs from the step", (_, r) => { r.steps[2] = { ...r.steps[2]!, mode: "ramp" }; }],
    ["step nodes not the edge's pair", (_, r) => { r.steps[3] = { ...r.steps[3]!, toNodeId: "u0" }; }],
    ["step floor not its node's", (_, r) => { r.steps[0] = { ...r.steps[0]!, toFloorId: "upper" }; }],
    ["steps that do not chain", (_, r) => { r.steps[1] = { ...r.steps[1]!, fromNodeId: "c0" }; }],
    ["nonfinite sample", (_, r) => { r.line[2] = { ...r.line[2]!, x: Number.NaN }; }],
    ["scene-gap sample", (_, r) => { r.line[3] = { ...r.line[3]!, sceneGap: true }; }],
    ["suspect sample", (_, r) => { r.line[4] = { ...r.line[4]!, suspectPolyline: true }; }],
    ["omitted leg", (_, r) => { r.line = r.line.filter((p) => p.stepIndex !== 3); }],
    ["polyline not ending at its node", (_, r) => { r.line[r.line.length - 1] = { ...r.line.at(-1)!, x: 99 }; }],
    ["no explicit height anchor for the flight", (b) => {
      b.nodes.find((n) => n.id === "u0")!.position.z = null;
      b.floors.find((f) => f.id === "upper")!.renderElevationM = Number.NaN;
    }],
    ["flight with no rise", (b) => { b.nodes.find((n) => n.id === "u0")!.position.z = 0.1; }],
  ];
  it.each(MUTATIONS)("returns nothing on either level for %s", (_name, apply, ids) => {
    const b = fixture();
    const r = route(b, ...(ids ?? FORWARD));
    apply(b, r);
    for (const id of ["concourse", "upper"]) expect(levelRoute(b, { id }, r.steps, r.line), id).toEqual(EMPTY);
  });

  /** Makes the named edges lifts that stay on one floor, as the real door stubs beside a ride are. */
  function withStubs(b: StationBundle, r: { steps: RouteStep[] }, ...ids: string[]) {
    for (const id of ids) edgeOf(b, id).mode = "elevator";
    r.steps = r.steps.map((s) => (ids.includes(s.edgeId) ? { ...s, mode: "elevator" as const } : s));
  }

  it("skips a same-floor lift stub on every level: the run ends there, nothing is landed, other strokes stay", () => {
    const b = fixture();
    const r = route(b, ...FORWARD);
    const base = { conc: levelRoute(b, { id: "concourse" }, r.steps, r.line), upper: levelRoute(b, { id: "upper" }, r.steps, r.line) };
    withStubs(b, r, "w2");
    const conc = levelRoute(b, { id: "concourse" }, r.steps, r.line);
    // The first run stops at the stub's start (c1) and never reaches c2; the stair landing still opens at the true point.
    expect(runs(conc)).toEqual([[[0, 0, 0], [5, 0, -2], [10, 0, 0]], [[40, 0, 0], [45, 0, -1], [50, 0, 0]]]);
    expect(landings(conc)).toEqual(landings(base.conc));
    expect(levelRoute(b, { id: "upper" }, r.steps, r.line)).toEqual(base.upper);
    for (const id of ["concourse", "upper"]) {
      expect(levelRoute(b, { id }, r.steps, r.line).landings.some((l) => l.mode === "elevator"), id).toBe(false);
    }
  });

  it("skips a same-floor lift stub on the upper level too, without hiding its landings or the other level", () => {
    const b = fixture();
    const r = route(b, ...FORWARD);
    const base = { conc: levelRoute(b, { id: "concourse" }, r.steps, r.line), upper: levelRoute(b, { id: "upper" }, r.steps, r.line) };
    withStubs(b, r, "w3");
    const upper = levelRoute(b, { id: "upper" }, r.steps, r.line);
    expect(upper.runs).toEqual([]);
    expect(upper.landings).toEqual(base.upper.landings);
    expect(levelRoute(b, { id: "concourse" }, r.steps, r.line)).toEqual(base.conc);
  });

  it("splits exactly at a stub on the reverse trip with no false landing", () => {
    const b = fixture();
    const r = route(b, "~w4", "~dn", "~w3", "~up", "~w2", "~w1");
    withStubs(b, r, "w2");
    const conc = levelRoute(b, { id: "concourse" }, r.steps, r.line);
    expect(runs(conc)).toEqual([[[50, 0, 0], [45, 0, -1], [40, 0, 0]], [[10, 0, 0], [5, 0, -2], [0, 0, 0]]]);
    expect(landings(conc)).toEqual([
      { at: [40, 0, 0], mode: "escalator", direction: "up", travel: "leave" },
      { at: [20, 0, 0], mode: "stairs", direction: "down", travel: "enter" },
    ]);
  });

  it("keeps a public route whose geometry or node heights are symbolic display heights", () => {
    const base = fixture();
    const baseline = route(base, ...FORWARD);
    const expected = { conc: levelRoute(base, { id: "concourse" }, baseline.steps, baseline.line), upper: levelRoute(base, { id: "upper" }, baseline.steps, baseline.line) };
    expect(expected.conc.landings.length + expected.upper.landings.length).toBe(4);
    const b = fixture();
    const r = route(b, ...FORWARD);
    for (const e of b.edges) e.geometryZ = "symbolic";
    const u0 = b.nodes.find((n) => n.id === "u0")!;
    u0.position.z = null;
    u0.renderZ = 4;
    expect(levelRoute(b, { id: "concourse" }, r.steps, r.line)).toEqual(expected.conc);
    expect(levelRoute(b, { id: "upper" }, r.steps, r.line)).toEqual(expected.upper);
  });

  it("returns nothing for an empty route or polyline", () => {
    const b = fixture();
    const { steps, line } = route(b, ...FORWARD);
    expect(levelRoute(b, { id: "concourse" }, [], line)).toEqual(EMPTY);
    expect(levelRoute(b, { id: "concourse" }, steps, [])).toEqual(EMPTY);
  });
});

/**
 * One real itinerary through the shipped baked guide paths and joins (the fallback edges dropped, as the journey
 * report does). Asserts non-empty output, the exact level landings of every real change of storey, and that no run
 * ever contains a chord: each consecutive pair is a real sample pair of a non-vertical step on the level's own floors.
 */
function itinerary(bundle: StationBundle, stationId: string, fromPoi: string, toPoi: string) {
  const poi = (id: string) => { const p = bundle.pois.find((x) => x.id === id); expect(p, id).toBeDefined(); return p!; };
  const found = routeBetween(createRouter(bundle), { kind: "poi", poi: poi(fromPoi) }, poi(toPoi), DEFAULT_PROFILE);
  expect(found.ok, `${fromPoi} -> ${toPoi}`).toBe(true);
  if (!found.ok) throw new Error("unreachable");
  const shipped = loadGuidePaths(stationId);
  const fallback = new Set(shipped.fallback ?? []);
  const edges = Object.fromEntries(Object.entries(shipped.edges).filter(([id]) => !fallback.has(id)));
  const line = routePolyline(bundle, found, undefined, edges, shipped.joins);
  expect(line.length).toBeGreaterThan(1);
  expect(line[0]!.stepIndex).toBe(-1);
  // A guide with a fallback or suspect step is outside this check: it must be wholly baked.
  expect(line.some((p) => p.sceneGap || p.suspectPolyline)).toBe(false);

  const key = (v: { x: number; y: number; z: number }) => `${v.x + 0},${v.y + 0},${v.z + 0}`;
  const at = (k: number) => R(line[k]!.x, line[k]!.y, line[k]!.z);
  const indexes = (i: number) => {
    const ks = line.flatMap((p, k) => (p.stepIndex === i ? [k] : []));
    expect(ks.length, `step ${i} has samples`).toBeGreaterThan(0);
    return { first: ks[0]!, last: ks.at(-1)! };
  };
  const pairSteps = new Map<string, number[]>();
  const floorsAt = new Map<string, Set<string>>();
  line.forEach((p, k) => {
    const sample = key(at(k));
    floorsAt.set(sample, (floorsAt.get(sample) ?? new Set()).add(p.floorId));
    if (k) { const pair = `${key(at(k - 1))}>${sample}`; pairSteps.set(pair, [...(pairSteps.get(pair) ?? []), p.stepIndex]); }
  });

  const levels = stationLevels(bundle, "ja");
  const vertical = new Set<string>(["stairs", "escalator", "elevator", "ramp"]);
  const stepFloors = (s: RouteStep) => [s.fromFloorId, s.toFloorId];
  let landingsSeen = 0, outputs = 0;
  for (const level of levels) {
    const members = new Set(level.id.split("+"));
    const lr = levelRoute(bundle, level, found.steps, line);
    outputs += lr.runs.length + lr.landings.length;

    const expected: LevelRoute["landings"] = [];
    found.steps.forEach((s, i) => {
      const [a, b] = stepFloors(s).map((f) => members.has(f)) as [boolean, boolean];
      if (a === b) return;
      // Nothing may jump levels except a real flight or lift between two different floors.
      expect(vertical.has(s.mode) && s.fromFloorId !== s.toFloorId, `${s.edgeId} crosses ${level.id}`).toBe(true);
      const { first, last } = indexes(i);
      // Display heights only: the floors' own renderElevationM, never a surveyed elevation.
      const floorZ = (id: string) => bundle.floors.find((f) => f.id === id)!.renderElevationM;
      const rise = floorZ(s.toFloorId) - floorZ(s.fromFloorId);
      expect(Number.isFinite(rise), `${s.edgeId} floor display elevations`).toBe(true);
      expected.push({ at: at(a ? first - 1 : last), mode: s.mode, direction: rise > 0 ? "up" : "down", travel: a ? "leave" : "enter" });
      expect(Math.abs(rise)).toBeGreaterThan(0.3);
    });
    expect(lr.landings.map((l) => ({ ...l, at: key(l.at) }))).toEqual(expected.map((l) => ({ ...l, at: key(l.at) })));
    landingsSeen += lr.landings.length;

    for (const run of lr.runs) {
      expect(run.length).toBeGreaterThan(1);
      run.slice(1).forEach((p, k) => {
        const steps = pairSteps.get(`${key(run[k]!)}>${key(p)}`);
        expect(steps, `${level.id} chord`).toBeDefined();
        // Some real sample pair of a non-vertical step: never the sample pair of a flight itself.
        expect(steps!.some((i) => !vertical.has(found.steps[i]!.mode)), `${level.id} pair rides a flight`).toBe(true);
      });
      for (const p of run) expect([...floorsAt.get(key(p))!].some((f) => members.has(f)), `${level.id} sample on its floors`).toBe(true);
    }
    // The itinerary's own start opens the first run of its level when it does not begin with a flight.
    if (members.has(found.steps[0]!.fromFloorId) && !vertical.has(found.steps[0]!.mode)) {
      expect(lr.runs[0], `${level.id} first run`).toBeDefined();
      expect(key(lr.runs[0]![0]!)).toBe(key(at(0)));
    }
  }
  expect(outputs).toBeGreaterThan(0);
  // At least one real change of storey, seen as a landing on a level the station lists.
  expect(found.steps.some((s) => vertical.has(s.mode) && s.fromFloorId !== s.toFloorId)).toBe(true);
  expect(landingsSeen).toBeGreaterThanOrEqual(1);
  return { found, line };
}

describe("levelRoute on real baked itineraries", () => {
  const shinjuku = () => loadShinjukuBundle().bundle;
  const ikebukuro = () => {
    const b = loadPublicBundles().find((x) => x.station.id === "ikebukuro");
    expect(b, "ikebukuro bundle by station.id").toBeDefined();
    return b!;
  };

  it("Shinjuku gate 1 to the Oedo platform", () => {
    itinerary(shinjuku(), "shinjuku", "poi:gate:1", "poi:platform:oedo");
  });

  it("Shinjuku gate 1 to exit 1", () => {
    itinerary(shinjuku(), "shinjuku", "poi:gate:1", "poi:exit:1");
  });

  it.each([["poi:exit:3", "poi:gate:3"], ["poi:gate:3", "poi:exit:3"]])(
    "Shinjuku %s to %s keeps the real route around its same-floor lift stubs",
    (from, to) => {
      const bundle = shinjuku();
      const { found, line } = itinerary(bundle, "shinjuku", from, to);
      const stubs = found.steps.filter((s) => s.mode === "elevator" && s.fromFloorId === s.toFloorId);
      const rides = found.steps.filter((s) => s.mode === "elevator" && s.fromFloorId !== s.toFloorId);
      expect(stubs.length, "same-floor lift stubs").toBeGreaterThan(0);
      expect(rides.length, "real lift ride").toBeGreaterThan(0);
      const key = (v: THREE.Vector3) => `${v.x + 0},${v.y + 0},${v.z + 0}`;
      for (const level of stationLevels(bundle, "ja")) {
        const lr = levelRoute(bundle, level, found.steps, line);
        const members = new Set(level.id.split("+"));
        // A lift landing exists only for a real ride, at that ride's own polyline end on this level.
        const lifts = lr.landings.filter((l) => l.mode === "elevator");
        const expectedAt = rides.flatMap((s) => {
          const i = found.steps.indexOf(s);
          const ks = line.flatMap((p, k) => (p.stepIndex === i ? [k] : []));
          const a = members.has(s.fromFloorId), b = members.has(s.toFloorId);
          return a === b ? [] : [key(a ? R(line[ks[0]! - 1]!.x, line[ks[0]! - 1]!.y, line[ks[0]! - 1]!.z) : R(line[ks.at(-1)!]!.x, line[ks.at(-1)!]!.y, line[ks.at(-1)!]!.z))];
        });
        expect(lifts.map((l) => key(l.at)), `${level.id} lift landings`).toEqual(expectedAt);
        // No stroke runs through a stub's own samples.
        const stubPairs = new Set<string>();
        line.forEach((p, k) => {
          if (k && found.steps[p.stepIndex] && stubs.includes(found.steps[p.stepIndex]!)) {
            stubPairs.add(`${key(R(line[k - 1]!.x, line[k - 1]!.y, line[k - 1]!.z))}>${key(R(p.x, p.y, p.z))}`);
          }
        });
        const walked = new Set<string>();
        line.forEach((p, k) => {
          if (k && found.steps[p.stepIndex] && !stubs.includes(found.steps[p.stepIndex]!)) {
            walked.add(`${key(R(line[k - 1]!.x, line[k - 1]!.y, line[k - 1]!.z))}>${key(R(p.x, p.y, p.z))}`);
          }
        });
        for (const run of lr.runs) {
          run.slice(1).forEach((p, k) => {
            const pair = `${key(run[k]!)}>${key(p)}`;
            if (stubPairs.has(pair)) expect(walked.has(pair), `${level.id} stroke along a stub`).toBe(true);
          });
        }
      }
    },
  );

  it("Ikebukuro Central gate 2 to exit 22", () => {
    itinerary(ikebukuro(), "ikebukuro", "jr-central-gate-2", "exit-22");
  });
});
