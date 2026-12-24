// A generated car whose passenger rides off its centre (greyboxConnectors liftRideAxes / liftCabins): the ride settles,
// travels and lands on the riding line, while occupancy (the offer) and framing keep the true car centre. Without a
// cabin centre, everything is as before. Invented fixture: coordinates, ids and names are made up for tests.
import { describe, expect, it } from "vitest";
import type { Edge, StationBundle } from "@gteki/schema";
import { LiftRide, liftOffer, liftRideAxis, liftRidePose, liftShafts, planLiftRide, type LiftPoint, type LiftSource } from "./walkLift.ts";

const names = (ja: string, en: string) => [{ lang: "ja", text: ja }, { lang: "en", text: en }];
const FLOORS = [{ id: "street", displayNames: names("地上", "Street") }, { id: "b1", displayNames: names("地下1階", "B1") }, { id: "b2", displayNames: names("地下2階", "B2") }];
// [id, floor, renderer x, renderer y, renderer z]
const NODES: [string, string, number, number, number][] = [["s0", "street", 0.1, 0, 0.4], ["b0", "b1", -0.1, -8, 0.5], ["c0", "b2", 0, -16, -0.4]];
const at = new Map(NODES.map(([id, , x, y, z]) => [id, { x, y, z }]));
const bundle = (edges: Edge[]): StationBundle => ({
  floors: FLOORS,
  nodes: NODES.map(([id, floorId, x, y, z]) => ({ id, floorId, position: { x, y: -z, z: y }, kind: "elevator", inOut: "inside", sourceRefs: [] })),
  edges,
}) as unknown as StationBundle;
const evidence = { sourceIds: ["fixture"], method: "synthetic-fixture", checkedDate: "2026-12-16" };
const lift = (id: string, from: string, to: string): Edge => ({
  id, from, to, direction: "both", mode: "elevator", lengthM: null, paid: false, crossesFareBoundary: false, wheelchair: true,
  steps: false, hours: null, closed: false, verification: "verified", geometryEvidence: evidence, accessEvidence: evidence,
}) as Edge;
const ride = (from: string, to: string, axis: { x: number; z: number }): LiftPoint[] => {
  const a = at.get(from)!, b = at.get(to)!;
  return [a, { x: axis.x, y: a.y, z: axis.z }, { x: axis.x, y: b.y, z: axis.z }, b];
};
// The car centre and the riding line 0.13 m from it, as greyboxConnectors writes them.
const CABIN = { x: 0, z: 0 }, AXIS = { x: 0.12, z: 0.05 };
const EDGES = [lift("up", "b0", "s0"), lift("down", "c0", "b0")];
const source = (paths: Map<string, LiftPoint[]>, cabins?: Map<string, { x: number; z: number }>): LiftSource =>
  ({ bundle: bundle(EDGES), base: bundle(EDGES), pathByEdge: paths, traversable: () => true, ...(cabins ? { cabinByEdge: cabins } : {}) });
const MOVED = new Map([["up", ride("b0", "s0", AXIS)], ["down", ride("c0", "b0", AXIS)]]);
const CABINS = new Map([["up", CABIN], ["down", CABIN]]);
const en = (list: readonly { lang: string; text: string }[]) => list.find((t) => t.lang === "en")!.text;
const HALF = 0.74; // explorer.ts liftHalf: DECK_HALF 1.04 less the 0.30 m body.

describe("lift riding line off the car centre", () => {
  it("keeps the car at its centre and the passenger on the riding line", () => {
    const shafts = liftShafts(source(MOVED, CABINS));
    expect(shafts.map((s) => ({ x: s.x, z: s.z, ride: s.ride, stops: s.stops.map((stop) => stop.y) }))).toEqual([{ ...CABIN, ride: AXIS, stops: [-16, -8, 0] }]);
    expect(liftRideAxis(shafts[0]!)).toEqual(AXIS);
    expect(shafts[0]!.trips.map((t) => `${en(t.from.names)}>${en(t.to.names)}`)).toEqual(["B2>B1", "B1>Street", "B1>B2", "Street>B1"]);
  });

  it("is unchanged without a cabin centre, or with one that is not this car's", () => {
    for (const cabins of [undefined, new Map([["up", { x: 0.4, z: 0 }], ["down", { x: 0.4, z: 0 }]])]) {
      const [shaft] = liftShafts(source(MOVED, cabins));
      expect({ x: shaft!.x, z: shaft!.z }).toEqual(AXIS);
      expect("ride" in shaft!).toBe(false);
      expect(liftRideAxis(shaft!)).toBe(shaft);
    }
  });

  it("offers the car by its true footprint, not by the riding line", () => {
    const shafts = liftShafts(source(MOVED, CABINS));
    // 0.70 m west of the centre (0.82 m from the line): inside the car.
    expect(liftOffer(shafts, { x: -0.7, y: -8, z: 0 }, HALF)?.here.y).toBe(-8);
    // 0.80 m east of the centre (0.68 m from the line): outside the car's reach.
    expect(liftOffer(shafts, { x: 0.8, y: -8, z: 0 }, HALF)).toBeNull();
  });

  it("settles onto the riding line, rides on it and lands there, in both directions", () => {
    const [shaft] = liftShafts(source(MOVED, CABINS));
    for (const [from, to, landing] of [["B1", "Street", 0], ["B1", "B2", -16]] as const) {
      const trip = shaft!.trips.find((t) => en(t.from.names) === from && en(t.to.names) === to)!;
      const start = { x: -0.5, y: -8, z: 0.3 }, plan = planLiftRide(shaft!, trip, start, landing);
      // The settle covers the distance to the riding line (0.67 m at 0.9 m/s), not to the centre (0.58 m).
      expect(plan.settleS).toBeCloseTo(Math.hypot(AXIS.x - start.x, AXIS.z - start.z) / 0.9, 9);
      for (const t of [plan.settleS, plan.settleS + plan.rampS, plan.totalS - 1e-3, plan.totalS]) {
        const pose = liftRidePose(plan, t);
        expect(Math.hypot(pose.x - AXIS.x, pose.z - AXIS.z), `${from}>${to} at ${t}`).toBeLessThanOrEqual(1e-9);
      }
      expect(liftRidePose(plan, plan.totalS).y).toBe(landing);
      const running = new LiftRide();
      running.start(plan);
      running.step(plan.settleS / 2);
      expect(running.cancel()).toEqual({ x: AXIS.x, y: landing, z: AXIS.z });
    }
  });

  it("offers no ride elsewhere in a car whose riding line moved", () => {
    // "down" rides on the centre, "up" on the moved line: one car, two lines. Only the first (by edge id) is kept.
    const [shaft] = liftShafts(source(new Map([["up", ride("b0", "s0", AXIS)], ["down", ride("c0", "b0", CABIN)]]), CABINS));
    expect("ride" in shaft!).toBe(false);
    expect(shaft!.trips.map((t) => `${en(t.from.names)}>${en(t.to.names)}`)).toEqual(["B2>B1", "B1>B2"]);
  });
});
