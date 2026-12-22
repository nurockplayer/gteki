// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
/**
 * Free lift rides in the generated lift shafts (2026-12-16 JST). Trips come only from the station's public base graph
 * and the ride paths buildConnectors generated for its elevator edges: a car centre in plan and the two stop heights of
 * its one vertical run. Nothing here invents a stop, a floor name or a coordinate; it never claims step-free access.
 */
import type { Edge, LocalizedText, Node, StationBundle } from "@gteki/schema";
import { CONNECTOR_MPS } from "./guidePace.ts";

export interface LiftPoint { x: number; y: number; z: number }
/** One real stop of a shaft: its height (renderer space) and its floor's station-authored names. */
export interface LiftStop { y: number; names: readonly LocalizedText[] }
export interface LiftTrip { from: LiftStop; to: LiftStop }
/**
 * A generated shaft: the car centre in plan, its stops low to high and the trips graph edges allow between them. `ride`
 * is the passenger's riding line when a station moved it off the car centre (greyboxConnectors `liftRideAxes`); the
 * ride settles, travels and lands there, while occupancy and framing keep the car centre.
 */
export interface LiftShaft { x: number; z: number; stops: LiftStop[]; trips: LiftTrip[]; ride?: { x: number; z: number }; express?: boolean }

/** A same-floor car-to-hall stub rises at most this much; a real ride rises more (greyboxConnectors' own rule). */
const RISE_M = 0.5;
/** Stop heights this close are one stop (greyboxConnectors' shaft grouping). */
const STOP_MERGE_M = 0.5;
const PLAN_EPS_M = 1e-3;
/** A station-authored lift interactable this close to a shaft centre owns that lift: no second prompt. */
const AUTHORED_LIFT_M = 3;
/** The walker stands at a stop when its feet are this close to the stop height. */
export const LIFT_LEVEL_M = 0.35;
/** A riding line this far or farther from its car centre (in either plan axis) is not this car's: the run is the centre. */
const RIDE_OFFSET_MAX_M = 0.25;

/** Where the passenger rides: the station's riding line, else the car centre. */
export function liftRideAxis(shaft: LiftShaft): { x: number; z: number } {
  return shaft.ride ?? shaft;
}

/** The single vertical run of a generated ride path (car centre, start and end height), or null for any other shape. */
export function verticalRun(path: readonly LiftPoint[]): { x: number; z: number; fromY: number; toY: number } | null {
  let run: { x: number; z: number; fromY: number; toY: number } | null = null;
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1]!, b = path[i]!;
    if (Math.abs(a.x - b.x) > PLAN_EPS_M || Math.abs(a.z - b.z) > PLAN_EPS_M || Math.abs(b.y - a.y) <= RISE_M) continue;
    if (run) return null;
    run = { x: a.x, z: a.z, fromY: a.y, toY: b.y };
  }
  // The generated ride walks level from the car node to the centre and level out again: no other climb is a lift.
  if (!run || Math.abs(path[0]!.y - run.fromY) > 0.05 || Math.abs(path.at(-1)!.y - run.toY) > 0.05) return null;
  return run;
}

/**
 * A lift edge the walker may ride: verified, open, hours unknown or always, explicit access facts on one fare side (no
 * ticket boundary), traversable by the router and unchanged from the public base graph (a preview expansion cannot
 * add or alter one).
 */
export function publicLiftEdge(edge: Edge, base: Edge | undefined, traversable: (edge: Edge) => boolean): boolean {
  const facts = (e: Edge) => e.mode === "elevator" && e.verification === "verified" && !e.closed && e.accessEvidence !== null &&
    typeof e.paid === "boolean" && e.crossesFareBoundary === false && (e.hours === null || e.hours.kind === "always") &&
    e.attributes?.deferredScene !== true;
  return facts(edge) && !!base && facts(base) && base.from === edge.from && base.to === edge.to &&
    base.direction === edge.direction && base.paid === edge.paid && traversable(edge);
}

const sameNode = (live: Node | undefined, base: Node | undefined): Node | null =>
  live && base && live.floorId === base.floorId && live.kind === base.kind && live.position.x === base.position.x &&
  live.position.y === base.position.y && live.position.z === base.position.z ? base : null;

export interface LiftSource {
  /** The loaded bundle (may carry a preview expansion) and the public base it was expanded from. */
  bundle: StationBundle;
  base: StationBundle;
  /** buildConnectors' ride paths by edge id, renderer space, from → to. */
  pathByEdge: ReadonlyMap<string, readonly LiftPoint[]>;
  traversable: (edge: Edge) => boolean;
  /** Anchors and arrivals of the scene's own lift interactables (renderer space). */
  authored?: readonly LiftPoint[];
  /** buildConnectors' true car centre by ride edge id (`liftCabins`, renderer plan). Absent: the vertical run is the centre. */
  cabinByEdge?: ReadonlyMap<string, { x: number; z: number }>;
}

/** Every rideable generated shaft, decided once per station load. */
export function liftShafts(source: LiftSource): LiftShaft[] {
  const baseEdges = new Map(source.base.edges.map((edge) => [edge.id, edge]));
  const baseNodes = new Map(source.base.nodes.map((node) => [node.id, node]));
  const liveNodes = new Map(source.bundle.nodes.map((node) => [node.id, node]));
  const floors = new Map(source.base.floors.map((floor) => [floor.id, floor]));
  const shafts = new Map<string, LiftShaft>();
  const edges = source.bundle.edges.filter((edge) => edge.mode === "elevator").sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  for (const edge of edges) {
    if (!publicLiftEdge(edge, baseEdges.get(edge.id), source.traversable)) continue;
    const ends = [edge.from, edge.to].map((id) => sameNode(liveNodes.get(id), baseNodes.get(id)));
    if (ends.some((node) => !node || node.kind === "ticket_gate")) continue;
    const names = ends.map((node) => floors.get(node!.floorId)?.displayNames ?? []);
    if (names.some((list) => !list.length)) continue;
    const path = source.pathByEdge.get(edge.id);
    const run = path && path.length >= 2 ? verticalRun(path) : null;
    if (!run) continue;
    // The car itself (occupancy, framing, grouping) is its generated centre; the vertical run is where the passenger rides.
    const cabin = source.cabinByEdge?.get(edge.id);
    const centre = cabin && Math.abs(cabin.x - run.x) < RIDE_OFFSET_MAX_M && Math.abs(cabin.z - run.z) < RIDE_OFFSET_MAX_M ? cabin : run;
    const offset = Math.abs(centre.x - run.x) > PLAN_EPS_M || Math.abs(centre.z - run.z) > PLAN_EPS_M;
    if (source.authored?.some((p) => Math.hypot(p.x - centre.x, p.z - centre.z) <= AUTHORED_LIFT_M)) continue;
    const key = `${Math.round(centre.x * 100)},${Math.round(centre.z * 100)}`;
    let shaft = shafts.get(key);
    if (!shaft) shafts.set(key, shaft = { x: centre.x, z: centre.z, stops: [], trips: [], ...(offset ? { ride: { x: run.x, z: run.z } } : {}) });
    // One car, one riding line: a ride elsewhere in a car with a moved line (or the reverse) is not offered.
    else if ((shaft.ride || offset) && (Math.abs(liftRideAxis(shaft).x - run.x) > PLAN_EPS_M || Math.abs(liftRideAxis(shaft).z - run.z) > PLAN_EPS_M)) continue;
    const stopAt = (y: number, list: readonly LocalizedText[]): LiftStop => {
      const known = shaft!.stops.find((stop) => Math.abs(stop.y - y) <= STOP_MERGE_M);
      if (known) return known;
      const stop = { y, names: list };
      shaft!.stops.push(stop);
      return stop;
    };
    const a = stopAt(run.fromY, names[0]!), b = stopAt(run.toY, names[1]!);
    const add = (from: LiftStop, to: LiftStop) => { if (!shaft!.trips.some((t) => t.from === from && t.to === to)) shaft!.trips.push({ from, to }); };
    add(a, b);
    if (edge.direction === "both") add(b, a);
  }
  for (const shaft of shafts.values()) {
    shaft.stops.sort((a, b) => a.y - b.y);
    // Top floor first, as on a car's own panel.
    shaft.trips.sort((a, b) => a.from.y - b.from.y || b.to.y - a.to.y);
  }
  return [...shafts.values()];
}

export interface LiftOffer { shaft: LiftShaft; here: LiftStop; trips: LiftTrip[] }

/**
 * The trips offered to a walker standing inside a car: within `insideHalf` of its centre in plan (inside the shaft
 * walls, so never through one) and at one of its stops. Only that stop's own edges are offered.
 */
export function liftOffer(shafts: readonly LiftShaft[], at: LiftPoint, insideHalf: number): LiftOffer | null {
  if (!(insideHalf > 0)) return null;
  for (const shaft of shafts) {
    if (Math.abs(at.x - shaft.x) > insideHalf || Math.abs(at.z - shaft.z) > insideHalf) continue;
    const here = shaft.stops.find((stop) => Math.abs(at.y - stop.y) <= LIFT_LEVEL_M);
    const trips = here ? shaft.trips.filter((trip) => trip.from === here) : [];
    if (here && trips.length) return { shaft, here, trips };
  }
  return null;
}

/** The shaft stop nearest a height: the car's floor readout. */
export function nearestStop(shaft: LiftShaft, y: number): LiftStop {
  return shaft.stops.reduce((best, stop) => Math.abs(stop.y - y) < Math.abs(best.y - y) ? stop : best);
}

export interface LiftRidePlan {
  shaft: LiftShaft;
  trip: LiftTrip;
  start: LiftPoint;
  /** The probed landing surface at the destination stop: where the ride releases the walker. */
  landingY: number;
  settleS: number;
  rampS: number;
  cruiseS: number;
  mps: number;
  totalS: number;
}

const smooth = (t: number) => t * t * (3 - 2 * t);

/**
 * Settle to the riding line (the car centre unless a station moved it), then ease in, cruise at the guide's lift pace
 * and ease out onto the landing. The ramps are raised-cosine, so speed starts and ends at zero; a short rise never
 * reaches full speed.
 */
export function planLiftRide(shaft: LiftShaft, trip: LiftTrip, start: LiftPoint, landingY: number, rampS = 1.2): LiftRidePlan {
  const axis = liftRideAxis(shaft), offset = Math.hypot(axis.x - start.x, axis.z - start.z);
  const settleS = offset > 0.01 ? Math.min(1.2, Math.max(0.35, offset / 0.9)) : 0;
  const rise = Math.abs(landingY - start.y);
  // Compress the long, non-stop preview ride. This is a simulation speed.
  let mps = shaft.express ? 6 : CONNECTOR_MPS.elevator ?? 1.5;
  let cruiseS = rise / mps - rampS;
  if (cruiseS < 0) { cruiseS = 0; mps = rise / rampS; }
  return { shaft, trip, start: { x: start.x, y: start.y, z: start.z }, landingY, settleS, rampS, cruiseS, mps, totalS: settleS + 2 * rampS + cruiseS };
}

/** The walker's feet `t` seconds into a ride. */
export function liftRidePose(plan: LiftRidePlan, t: number): LiftPoint {
  const { start, rampS: ta, cruiseS: tc, mps: v } = plan, axis = liftRideAxis(plan.shaft);
  if (t >= plan.totalS) return { x: axis.x, y: plan.landingY, z: axis.z };
  const h = plan.settleS > 0 ? smooth(Math.min(1, Math.max(0, t / plan.settleS))) : 1;
  const u = Math.max(0, t - plan.settleS);
  const ramp = (s: number) => v * (s / 2 - ta / (2 * Math.PI) * Math.sin(Math.PI * s / ta));
  const rise = Math.abs(plan.landingY - start.y);
  const s = u <= ta ? ramp(u) : u <= ta + tc ? v * ta / 2 + v * (u - ta) : rise - ramp(2 * ta + tc - u);
  return { x: start.x + (axis.x - start.x) * h, y: start.y + Math.sign(plan.landingY - start.y) * Math.min(rise, Math.max(0, s)), z: start.z + (axis.z - start.z) * h };
}

/** One ride at a time, stepped by the frame loop (no timers): it ends by itself at the landing or by `cancel`. */
export class LiftRide {
  private ride: LiftRidePlan | null = null;
  private t = 0;

  get plan(): LiftRidePlan | null { return this.ride; }
  get progress(): number { return this.ride ? Math.min(1, this.t / this.ride.totalS) : 0; }

  start(plan: LiftRidePlan): void {
    this.ride = plan;
    this.t = 0;
  }

  /** Advance and return the walker's feet; the final step lands exactly and frees the walker. Null when idle. */
  step(dt: number): LiftPoint | null {
    const ride = this.ride;
    if (!ride) return null;
    this.t = Math.min(ride.totalS, this.t + Math.max(0, dt));
    if (this.t >= ride.totalS) this.ride = null;
    return liftRidePose(ride, this.t);
  }

  /** Stop now; returns the landing the ride was heading for (null when idle). */
  cancel(): LiftPoint | null {
    const ride = this.ride;
    this.ride = null;
    return ride && { x: liftRideAxis(ride.shaft).x, y: ride.landingY, z: liftRideAxis(ride.shaft).z };
  }
}
