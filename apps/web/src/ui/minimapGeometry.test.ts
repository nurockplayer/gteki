import { describe, expect, it } from "vitest";
import type { PolylinePoint, RouteStep } from "@gteki/navigation";
import type { Poi } from "@gteki/schema";
import { createSyntheticBundle, syntheticEdge } from "../../../../packages/navigation/src/fixtures.ts";
import type { ExplorerPose } from "../explorer/explorer.ts";
import { advanceRouteSeg, arrowRotationDeg, currentFloorId, floorPois, floorWalkGraph, rimBearing, routeOnFloor, toMinimap } from "./minimapGeometry.ts";

const pose: ExplorerPose = { east: 10, north: 20, up: 0, headingDeg: 0, mode: "walk" };

describe("minimap orientation and player translation", () => {
  const turns = [
    { heading: 0, north: [0, -20], east: [20, 0] },
    { heading: 90, north: [-20, 0], east: [0, -20] },
    { heading: 180, north: [0, 20], east: [-20, 0] },
    { heading: 270, north: [20, 0], east: [0, 20] },
  ];
  for (const turn of turns) {
    it(`rotates around the body at ${turn.heading} degrees`, () => {
      const p = { ...pose, headingDeg: turn.heading };
      const north = toMinimap(10, 30, p, "player-up", .5);
      const east = toMinimap(20, 20, p, "player-up", .5);
      expect(north.x).toBeCloseTo(turn.north[0]!);
      expect(north.y).toBeCloseTo(turn.north[1]!);
      expect(east.x).toBeCloseTo(turn.east[0]!);
      expect(east.y).toBeCloseTo(turn.east[1]!);
      expect(arrowRotationDeg(p, "player-up")).toBe(0);
    });
    it(`keeps north fixed while the arrow faces ${turn.heading} degrees`, () => {
      const p = { ...pose, headingDeg: turn.heading };
      expect(toMinimap(10, 30, p, "north-up", .5)).toEqual({ x: 0, y: -20 });
      const east = toMinimap(20, 20, p, "north-up", .5);
      expect(east.x).toBe(20);
      expect(east.y).toBeCloseTo(0);
      expect(arrowRotationDeg(p, "north-up")).toBe(turn.heading);
    });
  }
  it("follows the player without changing scale in both modes", () => {
    for (const orientation of ["north-up", "player-up"] as const) {
      const a = toMinimap(15, 28, pose, orientation, .5);
      expect(toMinimap(115, -22, { ...pose, east: 110, north: -30 }, orientation, .5)).toEqual(a);
      const centre = toMinimap(pose.east, pose.north, pose, orientation, .5);
      expect(centre.x).toBeCloseTo(0);
      expect(centre.y).toBeCloseTo(0);
    }
  });
});

describe("current floor", () => {
  it("ignores nodes beyond the horizontal floor cap", () => {
    const bundle = createSyntheticBundle([]);
    bundle.nodes = [bundle.nodes[0]!];
    expect(currentFloorId(bundle, 0, 30, 0)).toBe("concourse");
    expect(currentFloorId(bundle, 0, 30.01, 0)).toBeNull();
  });
  it("selects B1F versus 1F by display height and nearest 3D node, not floor order", () => {
    const bundle = createSyntheticBundle([]);
    bundle.floors = bundle.floors.slice(0, 2);
    bundle.floors[0]!.renderElevationM = -4;
    bundle.nodes = bundle.nodes.filter((n) => ["start", "a", "upper"].includes(n.id));
    for (const n of bundle.nodes) n.position.z = null;
    expect(currentFloorId(bundle, -4, 0, 0)).toBe("concourse");
    expect(currentFloorId(bundle, 4, 10, 0)).toBe("upper");
    expect(currentFloorId(bundle, 0, 0, 0)).toBeNull();
    bundle.nodes[0]!.position.z = 3;
    // Within the same vertical band, horizontal proximity matters too.
    expect(currentFloorId(bundle, 4, 0, 0)).toBe("concourse");
    expect(currentFloorId(bundle, 4, 10, 0)).toBe("upper");
  });
  it("uses node renderZ before floor elevation, includes the 2.5m boundary, and handles no nodes", () => {
    const bundle = createSyntheticBundle([]);
    bundle.nodes = [bundle.nodes[0]!];
    bundle.nodes[0]!.position.z = null;
    bundle.nodes[0]!.renderZ = -8;
    expect(currentFloorId(bundle, -5.5, 0, 0)).toBe("concourse");
    expect(currentFloorId(bundle, -5.49, 0, 0)).toBeNull();
    bundle.nodes = [];
    expect(currentFloorId(bundle, -8, 0, 0)).toBeNull();
  });
});

describe("current-floor schematic walk graph", () => {
  it("uses supplied polylines or straight endpoints, retaining mode and excluding elevators and cross-floor edges", () => {
    const bundle = createSyntheticBundle([
      syntheticEdge("straight", "start", "a"),
      syntheticEdge("bent", "a", "goal", { mode: "stairs", geometry: [{ x: 10, y: 0, z: null }, { x: 15, y: 3, z: null }, { x: 20, y: 0, z: null }] }),
      syntheticEdge("gate", "start", "b", { mode: "gate" }),
      syntheticEdge("lift", "start", "a", { mode: "elevator" }),
      syntheticEdge("up", "a", "upper", { mode: "stairs" }),
      syntheticEdge("other", "goal", "other"),
      syntheticEdge("missing", "start", "absent"),
      syntheticEdge("upper", "upper", "upper-2", { mode: "escalator" }),
    ]);
    expect(floorWalkGraph(bundle, "concourse")).toEqual([
      { mode: "walk", points: [{ east: 0, north: 0 }, { east: 10, north: 0 }] },
      { mode: "stairs", points: [{ east: 10, north: 0 }, { east: 15, north: 3 }, { east: 20, north: 0 }] },
      { mode: "gate", points: [{ east: 0, north: 0 }, { east: 0, north: 10 }] },
    ]);
    expect(floorWalkGraph(bundle, "upper").map((s) => s.mode)).toEqual(["escalator"]);
    expect(floorWalkGraph(bundle, "unknown")).toEqual([]);
  });
  it("normalises degenerate polylines to the node endpoints and pins offset ends to the nodes", () => {
    const bundle = createSyntheticBundle([
      syntheticEdge("empty", "start", "a", { geometry: [] }),
      syntheticEdge("single", "start", "b", { geometry: [{ x: 42, y: 42, z: null }] }),
      syntheticEdge("offset", "a", "goal", { geometry: [{ x: 11, y: 1, z: null }, { x: 15, y: 3, z: null }, { x: 19, y: 1, z: null }] }),
    ]);
    expect(floorWalkGraph(bundle, "concourse").map((s) => s.points)).toEqual([
      [{ east: 0, north: 0 }, { east: 10, north: 0 }],
      [{ east: 0, north: 0 }, { east: 0, north: 10 }],
      [{ east: 10, north: 0 }, { east: 15, north: 3 }, { east: 20, north: 0 }],
    ]);
  });
});

const point = (x: number, y: number, floorId: string, stepIndex: number): PolylinePoint =>
  ({ x, y, z: floorId === "upper" ? 4 : 0, zKnown: true, stepIndex, floorId });

const step = (fromFloorId: string, toFloorId: string, mode: RouteStep["mode"] = "walk"): RouteStep =>
  ({ edgeId: `${fromFloorId}-${toFloorId}-${mode}`, fromNodeId: "from", toNodeId: "to", reversed: false, mode, lengthM: 10, fromFloorId, toFloorId });

/** B1F → 1F → B1F → 1F: leaves the concourse twice and re-enters once. */
const B1F = "concourse", F1 = "upper";
const zigzag: PolylinePoint[] = [
  point(0, 0, B1F, -1),
  point(10, 0, B1F, 0),
  point(10, 0, F1, 1),
  point(10, 10, F1, 2),
  point(10, 10, B1F, 3),
  point(20, 10, B1F, 4),
  point(20, 10, F1, 5),
];
const zigzagSteps: RouteStep[] = [
  step(B1F, B1F),
  step(B1F, F1, "stairs"),
  step(F1, F1),
  step(F1, B1F, "stairs"),
  step(B1F, B1F),
  step(B1F, F1, "escalator"),
];

describe("route on one floor", () => {
  it("splits into separate runs when the route leaves and re-enters the floor", () => {
    expect(routeOnFloor(zigzag, B1F, zigzagSteps)).toEqual([
      [{ x: 0, y: 0 }, { x: 10, y: 0 }],
      [{ x: 10, y: 10 }, { x: 20, y: 10 }],
    ]);
    expect(routeOnFloor(zigzag, F1, zigzagSteps)).toEqual([[{ x: 10, y: 0 }, { x: 10, y: 10 }]]);
    expect(routeOnFloor(zigzag, "missing", zigzagSteps)).toEqual([]);
  });
  it("never draws a level change or a single point as a run", () => {
    expect(routeOnFloor([point(0, 0, B1F, -1), point(0, 0, F1, 0)], B1F, [step(B1F, F1)])).toEqual([]);
    // A lone on-floor point between two off-floor points has no pair to draw.
    const isolated = [point(0, 0, F1, 0), point(5, 0, B1F, 1), point(6, 0, F1, 2)];
    expect(routeOnFloor(isolated, B1F, [step(F1, B1F)])).toEqual([]);
    expect(routeOnFloor([], B1F, [])).toEqual([]);
  });
  it("does not flatten a cross-floor stair's drawn vertices into the floor line", () => {
    const points = [
      point(0, 0, B1F, -1),
      point(10, 0, B1F, 0),
      point(11, 2, B1F, 1), // stair interior, tagged with the floor it leaves
      point(12, 4, F1, 1),
    ];
    const steps = [step(B1F, B1F), step(B1F, F1, "stairs")];
    expect(routeOnFloor(points, B1F, steps)).toEqual([[{ x: 0, y: 0 }, { x: 10, y: 0 }]]);
    expect(routeOnFloor(points, F1, steps)).toEqual([]);
    // Losing the step evidence drops the segment instead of assuming it stays on the floor.
    expect(routeOnFloor(points, B1F, [])).toEqual([]);
  });
  it("drops a segment whose ending point has no step at all, rather than assuming a same-floor walk", () => {
    const points = [point(0, 0, B1F, -1), point(10, 0, B1F, 2)];
    // The second point claims step 2, but only steps 0 and 1 were supplied.
    expect(routeOnFloor(points, B1F, [step(B1F, B1F), step(B1F, B1F)])).toEqual([]);
  });
});

describe("segment route progress", () => {
  /** B1F out → up to 1F → back down over the same coordinates → on to the escalator. */
  const loop: PolylinePoint[] = [
    point(0, 0, B1F, -1),
    point(10, 0, B1F, 0),
    point(10, 0, F1, 1),
    point(10, 10, F1, 2),
    point(10, 10, B1F, 3),
    point(10, 0, B1F, 4), // the return leg passes over (10, 0) again
    point(20, 0, B1F, 5),
    point(20, 0, F1, 6),
  ];
  const loopSteps: RouteStep[] = [
    step(B1F, B1F), step(B1F, F1, "stairs"), step(F1, F1),
    step(F1, B1F, "stairs"), step(B1F, B1F), step(B1F, B1F), step(B1F, F1, "escalator"),
  ];
  const progress = (floorId: string, east: number, north: number, seg: number, floorChanged = false) =>
    advanceRouteSeg(loop, loopSteps, floorId, east, north, seg, floorChanged);

  it("stays forward over a revisited coordinate", () => {
    // Outbound on B1F: segment 0 stays selected.
    expect(progress(B1F, 0, 0, 0)).toBe(0);
    expect(progress(B1F, 10, 0, 0)).toBe(0);
    // Only the floor change may cross the stairs step.
    expect(progress(F1, 10, 0, 0, true)).toBe(2);
    expect(progress(F1, 10, 10, 2)).toBe(2);
    // Back on B1F, progress jumps past the down-stairs to the return leg.
    expect(progress(B1F, 10, 10, 2, true)).toBe(4);
    // The same coordinates as the outbound leg keep the later segment.
    expect(progress(B1F, 10, 0, 4)).toBe(4);
    expect(progress(B1F, 20, 0, 4)).toBe(5);
  });

  it("crosses a floor change only at the connector it starts from", () => {
    // Climbed at (10,0) onto 1F; the reading falls back to B1F while still standing there, 10 m
    // from the return stairs' own start: the later connector must not pull progress forward.
    expect(progress(B1F, 10, 0, 2, true)).toBe(2);
  });

  it("counts a long ramp's whole run, not only the point it starts from", () => {
    // A ramp from (0,0) to (8,0): the floor reading flips near the landing, 8 m from its start.
    const ramp = [point(0, 0, B1F, -1), point(0, 0, B1F, 0), point(8, 0, F1, 1), point(8, 10, F1, 2)];
    const rampSteps = [step(B1F, B1F), step(B1F, F1, "ramp"), step(F1, F1)];
    expect(advanceRouteSeg(ramp, rampSteps, F1, 8, 0, 0, true)).toBe(2);
  });

  it("does not fall back to an earlier vertex when a long segment passes 1.4 m from it", () => {
    const longLeg = [
      point(0, 0, B1F, -1),
      point(100, 0, B1F, 0),
      point(100, 50, B1F, 1),
      point(0, 1.4, B1F, 2),
      point(0, 10, B1F, 3),
    ];
    const longSteps = [step(B1F, B1F), step(B1F, B1F), step(B1F, B1F), step(B1F, B1F)];
    const segAt = (east: number, north: number, seg: number) => advanceRouteSeg(longLeg, longSteps, B1F, east, north, seg, false);
    // The return leg passes 1.4 m from the start vertex; the covered segment itself is the match.
    expect(segAt(0, 1.4, 2)).toBe(2);
    expect(segAt(0, 0, 2)).toBe(2);
    expect(segAt(50, 0, 0)).toBe(0);
  });

  it("holds progress while more than 3 m off the route and resumes when back on it", () => {
    const straight = [point(0, 0, B1F, -1), point(100, 0, B1F, 0), point(100, 100, B1F, 1)];
    const straightSteps = [step(B1F, B1F), step(B1F, B1F)];
    const segAt = (east: number, north: number, seg: number) => advanceRouteSeg(straight, straightSteps, B1F, east, north, seg, false);
    expect(segAt(50, 10, 0)).toBe(0);
    expect(segAt(50, 0, 0)).toBe(0);
    expect(segAt(100, 50, 0)).toBe(1);
    expect(segAt(90, 10, 1)).toBe(1);
  });

  it("does not move onto a floor the route never reaches, and survives an empty route", () => {
    expect(advanceRouteSeg(loop, loopSteps, "attic", 10, 0, 0, true)).toBe(0);
    expect(advanceRouteSeg([], [], B1F, 0, 0, 4, true)).toBe(0);
  });
});

describe("rim bearing", () => {
  const radius = 93;
  it("measures screen bearings with 0 up and clockwise", () => {
    expect(rimBearing({ x: 0, y: -50 }, radius).angleDeg).toBeCloseTo(0);
    expect(rimBearing({ x: 50, y: -50 }, radius).angleDeg).toBeCloseTo(45);
    expect(rimBearing({ x: 50, y: 0 }, radius).angleDeg).toBeCloseTo(90);
    expect(rimBearing({ x: 0, y: 50 }, radius).angleDeg).toBeCloseTo(180);
    expect(rimBearing({ x: -50, y: 0 }, radius).angleDeg).toBeCloseTo(270);
  });
  it("keeps a margin inside the rim and reports outside points", () => {
    expect(rimBearing({ x: 0, y: -50 }, radius).inside).toBe(true);
    expect(rimBearing({ x: 0, y: -(radius - 8) }, radius).inside).toBe(true);
    expect(rimBearing({ x: 0, y: -(radius - 7) }, radius).inside).toBe(false);
    expect(rimBearing({ x: 100, y: 0 }, radius).inside).toBe(false);
    expect(rimBearing({ x: 0, y: 0 }, radius)).toEqual({ inside: true, angleDeg: 0 });
  });
});

describe("floor POIs by evidence", () => {
  const poi = (over: Partial<Poi>): Poi => ({ ...createSyntheticBundle().pois[0]!, ...over });
  it("keeps only POIs with a position, the current floor and a verified connector", () => {
    const bundle = createSyntheticBundle();
    bundle.pois = [
      poi({ id: "ok", floorId: "concourse", displayPosition: { x: 1, y: 2, z: 0 }, connectorNodeIds: ["a"] }),
      poi({ id: "search-only", floorId: "concourse", displayPosition: { x: 1, y: 2, z: 0 }, connectorNodeIds: [] }),
      poi({ id: "no-position", floorId: "concourse", displayPosition: null, connectorNodeIds: ["a"] }),
      poi({ id: "other-floor", floorId: "upper", displayPosition: { x: 10, y: 0, z: 4 }, connectorNodeIds: ["upper"] }),
      poi({ id: "null-floor", floorId: null, displayPosition: { x: 1, y: 2, z: 0 }, connectorNodeIds: ["a"] }),
    ];
    expect(floorPois(bundle, "concourse").map((p) => p.id)).toEqual(["ok"]);
    expect(floorPois(bundle, "upper").map((p) => p.id)).toEqual(["other-floor"]);
    expect(floorPois(bundle, "missing")).toEqual([]);
  });
  it("applies the rule to the synthetic fixture's own POIs", () => {
    expect(floorPois(createSyntheticBundle(), "concourse").map((p) => p.id)).toEqual(["toilet", "exit-a1"]);
    // The shop has a position but no connector: search-only, so it never gets a dot.
    expect(floorPois(createSyntheticBundle(), "upper")).toEqual([]);
  });
  it("never gives search-only or area-only evidence a precise dot even with a connector", () => {
    const bundle = createSyntheticBundle();
    const located = bundle.pois[0]!;
    bundle.pois = ["SEARCH_ONLY", "AREA_ONLY"].map((method) => ({
      ...located, id: method, evidence: { ...located.evidence, method },
    }));
    expect(floorPois(bundle, located.floorId!)).toEqual([]);
  });
});

it("shows only evidenced Ikebukuro POIs on their floor", async () => {
  const fs = await import("node:fs");
  const { parseStationFiles } = await import("@gteki/schema");
  const read = (f: string): unknown => JSON.parse(fs.readFileSync(new URL(`../../../../stations/ikebukuro/gteki/${f}`, import.meta.url), "utf8"));
  const parsed = parseStationFiles(read("station.json"), read("graph.json"), read("pois.json"));
  if (!parsed.ok || !parsed.bundle) throw new Error("Ikebukuro bundle failed to parse");
  const expected: Record<string, string[]> = {
    street: ["exit-10", "exit-11", "exit-15", "exit-17", "exit-18", "exit-20a", "exit-22", "exit-25", "exit-26", "exit-27", "exit-28", "exit-32", "exit-33", "exit-34", "exit-35", "exit-37", "exit-38", "exit-39", "exit-40", "exit-41", "exit-42", "exit-43"],
  };
  for (const floor of parsed.bundle.floors) {
    const pins = floorPois(parsed.bundle, floor.id);
    expect(pins.map((p) => p.id).sort()).toEqual(expected[floor.id] ?? []);
    expect(pins.map((p) => p.id)).not.toContain("tobu-central-gate-2");
    // Stair-foot endpoints are searchable, but have no evidenced street pin.
    for (const id of ["exit-4", "exit-13", "exit-20c", "exit-36"]) expect(pins.map((p) => p.id)).not.toContain(id);
    for (const pin of pins) expect(pin.displayPosition).toEqual(parsed.bundle.nodes.find((n) => n.id === pin.connectorNodeIds[0])?.position);
  }
});

it("finds the floor at the midpoint of Ikebukuro's long B1 walkway", async () => {
  const fs = await import("node:fs");
  const { parseStationFiles } = await import("@gteki/schema");
  const { nodeDisplayZ } = await import("@gteki/navigation");
  const read = (f: string): unknown => JSON.parse(fs.readFileSync(new URL(`../../../../stations/ikebukuro/gteki/${f}`, import.meta.url), "utf8"));
  const parsed = parseStationFiles(read("station.json"), read("graph.json"), read("pois.json"));
  if (!parsed.ok || !parsed.bundle) throw new Error("Ikebukuro bundle failed to parse");
  const bundle = parsed.bundle;
  const edge = bundle.edges.find((e) => e.id === "sw_h__w_cj")!;
  const node = bundle.nodes.find((n) => n.id === edge.from)!;
  const floor = bundle.floors.find((f) => f.id === node.floorId);
  const a = edge.geometry![2]!, b = edge.geometry![3]!;
  expect(currentFloorId(bundle, nodeDisplayZ(node, floor).z, (a.x + b.x) / 2, (a.y + b.y) / 2)).toBe(node.floorId);
});
