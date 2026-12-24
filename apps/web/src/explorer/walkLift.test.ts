// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
// Generated lift rides (2026-12-16 JST): trip safety, in-car lookup and the ride lifecycle on an invented fixture.
import { describe, expect, it } from "vitest";
import type { Edge, StationBundle } from "@gteki/schema";
import { LiftRide, liftOffer, liftRidePose, liftShafts, nearestStop, planLiftRide, publicLiftEdge, verticalRun, type LiftPoint, type LiftSource } from "./walkLift.ts";

// ---- Invented fixture: coordinates, ids and names are made up for tests ----
const names = (ja: string, en: string) => [{ lang: "ja", text: ja }, { lang: "en", text: en }];
const FLOORS = [
  { id: "street", displayNames: names("地上", "Street") },
  { id: "b1", displayNames: names("地下1階", "B1") },
  { id: "b2", displayNames: names("地下2階", "B2") },
  { id: "unnamed" },
];
// [id, floor, renderer x, renderer y, renderer z, kind]
const NODES: [string, string, number, number, number, string?][] = [
  ["s0", "street", 0.1, 0, 0.4], ["b0", "b1", -0.1, -8, 0.5], ["c0", "b2", 0, -16, -0.4],
  ["s1", "street", 20, 0, 0.4], ["b1x", "b1", 20, -8, 0.4],
  ["gate", "b1", 40, -8, 0.4, "ticket_gate"], ["s2", "street", 40, 0, 0.4],
  ["u0", "unnamed", 60, 0, 0.4], ["u1", "b1", 60, -8, 0.4],
];
const at = new Map(NODES.map(([id, , x, y, z]) => [id, { x, y, z }]));
const bundle = (edges: Edge[], nodeOverride: Record<string, Partial<StationBundle["nodes"][number]>> = {}): StationBundle => ({
  floors: FLOORS,
  // Station ENU: renderer (x, y, z) is ENU (x, -z, y).
  nodes: NODES.map(([id, floorId, x, y, z, kind]) => ({ id, floorId, position: { x, y: -z, z: y }, kind: kind ?? "elevator", inOut: "inside", sourceRefs: [], ...nodeOverride[id] })),
  edges,
}) as unknown as StationBundle;
const evidence = { sourceIds: ["fixture"], method: "synthetic-fixture", checkedDate: "2026-12-16" };
const lift = (id: string, from: string, to: string, extra: Partial<Edge> = {}): Edge => ({
  id, from, to, direction: "both", mode: "elevator", lengthM: null, paid: false, crossesFareBoundary: false, wheelchair: true,
  steps: false, hours: null, closed: false, verification: "verified", geometryEvidence: evidence, accessEvidence: evidence, ...extra,
}) as Edge;
// The generated ride: car node → car centre → straight up or down → other car node.
const ride = (from: string, to: string, centre: { x: number; z: number }): LiftPoint[] => {
  const a = at.get(from)!, b = at.get(to)!;
  return [a, { x: centre.x, y: a.y, z: centre.z }, { x: centre.x, y: b.y, z: centre.z }, b];
};
const C0 = { x: 0, z: 0 }, C1 = { x: 20, z: 0 }, C2 = { x: 40, z: 0 }, C3 = { x: 60, z: 0 };
const EDGES = [lift("up", "b0", "s0"), lift("down", "c0", "b0"), lift("one-way", "b1x", "s1", { direction: "forward" })];
const PATHS = new Map([["up", ride("b0", "s0", C0)], ["down", ride("c0", "b0", C0)], ["one-way", ride("b1x", "s1", C1)]]);
const source = (edges: Edge[] = EDGES, extra: Partial<LiftSource> = {}): LiftSource =>
  ({ bundle: bundle(edges), base: bundle(edges), pathByEdge: PATHS, traversable: () => true, ...extra });
const en = (list: readonly { lang: string; text: string }[]) => list.find((t) => t.lang === "en")!.text;
const trips = (shafts: ReturnType<typeof liftShafts>) => shafts.flatMap((s) => s.trips.map((t) => `${en(t.from.names)}>${en(t.to.names)}`));

describe("lift trip safety", () => {
  it("offers both directions of a two-way generated ride and one of a one-way ride, from the graph and generated path only", () => {
    const shafts = liftShafts(source());
    expect(shafts.map((s) => [s.x, s.z, s.stops.map((stop) => stop.y)])).toEqual([[0, 0, [-16, -8, 0]], [20, 0, [-8, 0]]]);
    expect(trips(shafts)).toEqual(["B2>B1", "B1>Street", "B1>B2", "Street>B1", "B1>Street"]);
  });

  it("skips door stubs and other path shapes: one vertical run of more than 0.5 m, level legs at its ends", () => {
    expect(verticalRun([{ x: 0, y: 0, z: 0 }, { x: 0, y: 0.3, z: 0 }])).toBeNull();
    expect(verticalRun([{ x: 0, y: 0, z: 0 }, { x: 1, y: 4, z: 0 }])).toBeNull();
    expect(verticalRun([{ x: 0, y: 0, z: 0 }, { x: 0, y: 4, z: 0 }, { x: 0, y: 8, z: 0 }])).toBeNull();
    expect(verticalRun([{ x: 1, y: 1, z: 0 }, { x: 0, y: 0, z: 0 }, { x: 0, y: 4, z: 0 }])).toBeNull();
    expect(verticalRun(ride("b0", "s0", C0))).toEqual({ x: 0, z: 0, fromY: -8, toY: 0 });
    // No generated path (the scene modelled it, or a stub): no trip.
    expect(liftShafts(source(EDGES, { pathByEdge: new Map() }))).toEqual([]);
  });

  it.each<[string, Partial<Edge>]>([
    ["unverified", { verification: "unverified" }],
    ["closed", { closed: true }],
    ["unknown fare side", { paid: null }],
    ["ticket boundary", { crossesFareBoundary: true }],
    ["unknown boundary", { crossesFareBoundary: null }],
    ["no access evidence", { accessEvidence: null }],
    ["hours window", { hours: { kind: "window", open: "05:00", close: "24:00", evidence } }],
    ["scene deferred", { attributes: { deferredScene: true } }],
  ])("refuses a lift edge with %s", (_why, extra) => {
    expect(publicLiftEdge(lift("x", "b0", "s0", extra), lift("x", "b0", "s0"), () => true)).toBe(false);
    expect(publicLiftEdge(lift("x", "b0", "s0"), lift("x", "b0", "s0", extra), () => true)).toBe(false);
  });

  it("refuses what the router refuses, ticket-gate ends, unnamed floors and preview-only or altered edges", () => {
    expect(liftShafts(source(EDGES, { traversable: (edge) => edge.id !== "up" })).flatMap((s) => s.trips).length).toBe(3);
    const gate = [lift("g", "gate", "s2")], unnamed = [lift("u", "u1", "u0")];
    const paths = new Map([...PATHS, ["g", ride("gate", "s2", C2)], ["u", ride("u1", "u0", C3)]]);
    expect(liftShafts(source([...EDGES, ...gate, ...unnamed], { pathByEdge: paths })).length).toBe(2);
    // A preview expansion adds an edge, reverses one and moves an end node: none of those rides.
    const live = bundle([...EDGES.map((e) => e.id === "one-way" ? { ...e, direction: "both" as const } : e), lift("extra", "b1x", "s1")], { c0: { position: { x: 0.5, y: 0.4, z: -16 } } });
    const shafts = liftShafts({ ...source(), bundle: live, pathByEdge: new Map([...PATHS, ["extra", ride("b1x", "s1", C1)]]) });
    expect(trips(shafts)).toEqual(["B1>Street", "Street>B1"]);
  });

  it("leaves a lift with a station-authored interactable to the scene", () => {
    expect(liftShafts(source(EDGES, { authored: [{ x: 0.5, y: -8, z: 0 }] })).map((s) => s.x)).toEqual([20]);
  });
});

describe("lift lookup", () => {
  const shafts = liftShafts(source());
  it("offers only the current stop's own links, inside the car", () => {
    const offer = liftOffer(shafts, { x: 0.3, y: -8.02, z: -0.2 }, 0.74)!;
    expect(en(offer.here.names)).toBe("B1");
    expect(offer.trips.map((t) => en(t.to.names))).toEqual(["Street", "B2"]);
    // From B2 the shaft's only edge goes to B1: the street is not inferred as a stop of it.
    expect(liftOffer(shafts, { x: 0, y: -16, z: 0 }, 0.74)!.trips.map((t) => en(t.to.names))).toEqual(["B1"]);
    // The top of a one-way ride offers nothing.
    expect(liftOffer(shafts, { x: 20, y: 0, z: 0 }, 0.74)).toBeNull();
  });

  it("offers nothing outside the car footprint (through a shaft wall), between stops or with no reach", () => {
    expect(liftOffer(shafts, { x: 1.2, y: -8, z: 0 }, 0.74)).toBeNull();
    expect(liftOffer(shafts, { x: 0, y: -8, z: -0.8 }, 0.74)).toBeNull();
    expect(liftOffer(shafts, { x: 0, y: -4, z: 0 }, 0.74)).toBeNull();
    expect(liftOffer(shafts, { x: 0, y: -8, z: 0 }, 0)).toBeNull();
    expect(en(nearestStop(shafts[0]!, -5).names)).toBe("B1");
  });
});

describe("lift ride lifecycle", () => {
  const shaft = liftShafts(source())[0]!;
  const trip = shaft.trips.find((t) => en(t.from.names) === "B1" && en(t.to.names) === "Street")!;
  const start = { x: 0.5, y: -8, z: -0.3 };

  it("settles to the car centre, eases in, cruises at the guide's lift pace and eases out over several seconds", () => {
    const plan = planLiftRide(shaft, trip, start, 0.002);
    expect(plan.mps).toBe(1.5);
    expect(plan.totalS).toBeGreaterThan(5);
    expect(liftRidePose(plan, 0)).toEqual(start);
    expect(liftRidePose(plan, plan.settleS)).toMatchObject({ x: 0, y: -8, z: 0 });
    expect(liftRidePose(plan, plan.totalS)).toEqual({ x: 0, y: 0.002, z: 0 });
    // Speed starts and ends near zero and never exceeds the cruise.
    const dt = 1 / 60;
    expect(liftRidePose(plan, plan.settleS + dt).y + 8).toBeLessThan(0.002);
    expect(0.002 - liftRidePose(plan, plan.totalS - dt).y).toBeLessThan(0.002);
    let last = liftRidePose(plan, 0);
    for (let t = dt; t <= plan.totalS + dt; t += dt) {
      const p = liftRidePose(plan, t);
      expect(p.y).toBeGreaterThanOrEqual(last.y - 1e-9);
      expect(Math.hypot(p.x - last.x, p.y - last.y, p.z - last.z)).toBeLessThan(1.6 * dt);
      last = p;
    }
  });

  it("a short rise never reaches full speed and still lands exactly", () => {
    const plan = planLiftRide(shaft, trip, { x: 0, y: -8, z: 0 }, -7);
    expect(plan.settleS).toBe(0);
    expect(plan.cruiseS).toBe(0);
    expect(plan.mps).toBeLessThan(1.5);
    expect(liftRidePose(plan, plan.totalS / 2).y).toBeCloseTo(-7.5, 6);
  });

  it("steps one ride to its landing, then frees the walker; cancel returns the landing and leaves nothing running", () => {
    const rider = new LiftRide();
    expect(rider.step(1)).toBeNull();
    rider.start(planLiftRide(shaft, trip, start, 0));
    const total = rider.plan!.totalS;
    let p: LiftPoint | null = null;
    for (let i = 0; i < Math.ceil(total * 60) - 1; i++) p = rider.step(1 / 60);
    expect(rider.plan).not.toBeNull();
    expect(p!.y).toBeLessThan(0);
    p = rider.step(1);
    expect(p).toEqual({ x: 0, y: 0, z: 0 });
    expect(rider.plan).toBeNull();
    expect(rider.step(1 / 60)).toBeNull();
    rider.start(planLiftRide(shaft, trip, start, 0));
    rider.step(1);
    expect(rider.progress).toBeGreaterThan(0);
    expect(rider.cancel()).toEqual({ x: 0, y: 0, z: 0 });
    expect(rider.plan).toBeNull();
    expect(rider.progress).toBe(0);
    expect(rider.cancel()).toBeNull();
  });
});
