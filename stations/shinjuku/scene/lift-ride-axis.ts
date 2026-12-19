/**
 * Surveyed riding lines for generated lift cars (2026-12-16 JST).
 *
 * The explorer's generated shaft is an axis-aligned 2.2 m square on the plan centroid of its car nodes, and its ride
 * runs car node → that centroid → straight up or down → car node. The real car can be narrower than that square. When
 * the shared centroid then lies closer than one walker body to the car's own wall, the walker cannot stand on it: the
 * source-restricted access fence on that wall holds the body back, and the ride drags it through the fence.
 *
 * A receipt names a shaft, its source evidence and the one car wall involved. `checkLiftRideAxes` takes the shared
 * centroid P and projects it onto the half-plane that keeps a body of WALKER_BODY.radiusM plus LIFT_RIDE_MARGIN_M clear
 * of that wall: Q = P + max(0, R - s(P)) n, where n is the wall's unit normal into the car and s the signed distance.
 * R = 0.30 + 0.08 = 0.38 m. The margin is not decoration: it is the smallest round value that also keeps the raw B2
 * boarding leg (car node → Q, a straight line) at least one body radius from every generated fence of that level, as
 * lift-ride-axis.test.ts proves with exact segment-to-segment distances.
 * Q is the riding line only. The shaft, its walls, doors, stop squares and moving car stay on P. Nothing here moves or
 * adds a node, an edge, a fence, a wall or access. Any disagreement with the survey or the graph fails closed: no hint,
 * and the runtime keeps the centroid.
 */
import type { StationBundle } from "@gteki/schema";
import { WALKER_BODY } from "@gteki/scene-api";
import { pointInRings, type Plan, type XY } from "./layout.ts";
import { stableHypot } from "./stable-hypot.ts";

/** Body clearance beyond WALKER_BODY.radiusM kept between the riding line and the receipt wall (R = 0.38 m in total). */
export const LIFT_RIDE_MARGIN_M = 0.08;
/** A riding line never leaves the car centre by more than this. It is a small correction, not a new shaft. */
export const LIFT_RIDE_SHIFT_MAX_M = 0.25;

interface LiftRideStop {
  level: string;
  floorId: string;
  nodeId: string;
  at: XY;
  /** The car (B022) at this stop and the restricted shaft structure (B019) behind the receipt wall. */
  carSpaceId: string;
  structureSpaceId: string;
}
interface LiftRideReceipt {
  sourceId: string;
  fare: "free" | "paid";
  /** Every vertical lift edge of the shaft, as the source draws it. */
  edges: readonly { id: string; from: string; to: string }[];
  stops: readonly LiftRideStop[];
  /** The car wall: an edge of every stop's car ring and of the structure ring beside it. */
  wall: readonly [XY, XY];
}

const LIFT_RIDE_RECEIPTS: readonly LiftRideReceipt[] = [{
  // MLIT hokonavi E27 (mlit-hokonavi-e27-nwd), the unpaid NWD lift 1F–B1–B2. The car is B022 on every stop (f1d162d0,
  // 36e38f05, bde84aaa) and all three rings share the west wall (-4.38, 4.36)–(-3.97, 2.91) with the restricted
  // B019 structure (b3d75c3c, 2502bd98, 93c01472). The centroid of the three car nodes, (-3.9433, 3.6733), is
  // 0.2334 m from that wall. On B2 the wall carries a source-restricted access fence, so a 0.30 m body cannot stand there.
  sourceId: "mlit-hokonavi-e27-nwd",
  fare: "free",
  edges: [
    { id: "e:02f4e95f96b745f586ce2fa10929f40e", from: "n:8f02ce2fdd65421e8c6b5b6e7a36aa5f", to: "n:cbaeded02c114348a1bd8d0c0590584c" },
    { id: "e:ed7e56a8e6234197be06280fcb24aecc", from: "n:cbaeded02c114348a1bd8d0c0590584c", to: "n:5b824a37524e4fd8abbe9cfa07654556" },
  ],
  stops: [
    { level: "B2", floorId: "toei-nwd-m2", nodeId: "n:8f02ce2fdd65421e8c6b5b6e7a36aa5f", at: { x: -4.04, y: 4.12 },
      carSpaceId: "bde84aaa74d84a209ccd153fe0404f17", structureSpaceId: "93c01472a41a43eabf6402cd73da01de" },
    { level: "B1", floorId: "toei-nwd-m1", nodeId: "n:cbaeded02c114348a1bd8d0c0590584c", at: { x: -3.95, y: 3.68 },
      carSpaceId: "36e38f0570354533a62a03df2b52e9bf", structureSpaceId: "2502bd9868ca49459088984c6ac6316f" },
    { level: "1", floorId: "toei-nwd-1", nodeId: "n:5b824a37524e4fd8abbe9cfa07654556", at: { x: -3.84, y: 3.22 },
      carSpaceId: "f1d162d0c5274ff2b535c99b2850fcde", structureSpaceId: "b3d75c3c07e74bad9c6a155810c31888" },
  ],
  wall: [{ x: -4.38, y: 4.36 }, { x: -3.97, y: 2.91 }],
}];

export interface LiftRideAxis {
  sourceId: string;
  /** The shaft's vertical lift edges and car nodes, each sorted. */
  edgeIds: string[];
  nodeIds: string[];
  wall: [XY, XY];
  /** Station ENU plan: the centroid of the car nodes (the generated shaft centre) and the riding line. */
  centre: XY;
  ride: XY;
  /** Required clearance from the wall: WALKER_BODY.radiusM + LIFT_RIDE_MARGIN_M. */
  clearanceM: number;
}
export type LiftRideCheck = { edgeIds: string[]; axis: LiftRideAxis; reason?: undefined } | { edgeIds: string[]; axis?: undefined; reason: string };

const samePoint = (p: XY, q: XY) => Math.abs(p.x - q.x) <= 1e-6 && Math.abs(p.y - q.y) <= 1e-6;
const segmentDistance = (p: XY, a: XY, b: XY) => {
  const dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2)) : 0;
  return stableHypot(p.x - (a.x + dx * t), p.y - (a.y + dy * t));
};
const ringEdges = (rings: XY[][]) => rings.flatMap((r) => r.map((a, i) => [a, r[(i + 1) % r.length]!] as const));
const ringsHaveEdge = (rings: XY[][], a: XY, b: XY) => ringEdges(rings).some(([p, q]) => (samePoint(p, a) && samePoint(q, b)) || (samePoint(p, b) && samePoint(q, a)));

/** Every receipt with its derived riding line, or the first disagreement that rejected it. */
export function checkLiftRideAxes(bundle: StationBundle, plan: Plan): LiftRideCheck[] {
  return LIFT_RIDE_RECEIPTS.map((receipt): LiftRideCheck => {
    const edgeIds = receipt.edges.map((e) => e.id).sort();
    const fail = (reason: string): LiftRideCheck => ({ edgeIds, reason });
    const nodes = new Map(bundle.nodes.map((n) => [n.id, n]));
    const stopIds = new Set(receipt.stops.map((s) => s.nodeId));
    const z = (id: string) => plan.nodeRenderZ[id];
    // The lift edges: open, verified, on one fare side, drawn as the source's own straight line between the receipt nodes.
    for (const want of receipt.edges) {
      const edge = bundle.edges.find((e) => e.id === want.id);
      if (!edge) return fail("lift edge missing");
      if (edge.mode !== "elevator" || edge.verification !== "verified" || edge.closed || edge.paid !== (receipt.fare === "paid") || edge.crossesFareBoundary !== false)
        return fail("lift edge is not an open, verified lift on the receipt fare side");
      if (edge.from !== want.from || edge.to !== want.to) return fail("lift edge ends differ");
      if (!edge.geometryEvidence?.sourceIds.includes(receipt.sourceId)) return fail("lift edge geometry source differs");
      const from = nodes.get(edge.from), to = nodes.get(edge.to), g = edge.geometry ?? [];
      if (!from || !to) return fail("lift edge end missing");
      if (g.length && !(g.length === 2 && samePoint(g[0]!, from.position) && samePoint(g[1]!, to.position))) return fail("lift edge geometry is not its source line");
      const za = z(edge.from), zb = z(edge.to);
      if (za === undefined || zb === undefined || Math.abs(za - zb) <= 0.5) return fail("lift edge does not join two stops");
    }
    if (new Set(receipt.edges.flatMap((e) => [e.from, e.to])).size !== stopIds.size || !receipt.edges.every((e) => stopIds.has(e.from) && stopIds.has(e.to)))
      return fail("lift edges and stops differ");
    // No other vertical lift edge reaches these cars: the shaft is exactly the receipt's.
    const vertical = bundle.edges.filter((e) => e.mode === "elevator" && (stopIds.has(e.from) || stopIds.has(e.to)) &&
      !(z(e.from) !== undefined && z(e.to) !== undefined && Math.abs(z(e.from)! - z(e.to)!) <= 0.5)).map((e) => e.id).sort();
    if (vertical.join() !== edgeIds.join()) return fail("another lift edge joins the shaft");
    // Each stop: its car node, level and spaces, and the wall shared by the car and the restricted structure.
    const [w0, w1] = receipt.wall;
    const stops: { at: XY; car: XY[][] }[] = [];
    for (const stop of receipt.stops) {
      const node = nodes.get(stop.nodeId), level = plan.levels.find((l) => l.floorId === stop.floorId);
      if (!node || node.floorId !== stop.floorId || node.kind !== "elevator" || !samePoint(node.position, stop.at)) return fail("car node differs");
      if (!level || level.label !== stop.level) return fail("level differs");
      if (z(stop.nodeId) === undefined || Math.abs(z(stop.nodeId)! - level.renderElevationM) > 0.05) return fail("car node is not level with its floor");
      const car = level.spaces.find((s) => s.id === stop.carSpaceId), structure = level.spaces.find((s) => s.id === stop.structureSpaceId);
      if (!car || car.category !== "B022" || car.restricted || car.toll !== receipt.fare) return fail("car space differs");
      if (!structure || structure.category !== "B019" || !structure.restricted) return fail("shaft structure differs");
      if (!ringsHaveEdge(car.rings, w0, w1) || !ringsHaveEdge(structure.rings, w0, w1)) return fail("wall is not shared by the car and the structure");
      if (!pointInRings(stop.at, car.rings)) return fail("car node is outside its car");
      stops.push({ at: stop.at, car: car.rings });
    }
    // The shared point: the centroid of the car nodes, as the runtime shaft computes it.
    const P = { x: stops.reduce((s, p) => s + p.at.x, 0) / stops.length, y: stops.reduce((s, p) => s + p.at.y, 0) / stops.length };
    const length = stableHypot(w1.x - w0.x, w1.y - w0.y), u = { x: (w1.x - w0.x) / length, y: (w1.y - w0.y) / length };
    let n = { x: -u.y, y: u.x };
    const mid = { x: (w0.x + w1.x) / 2, y: (w0.y + w1.y) / 2 }, into = (sign: number) => ({ x: mid.x + sign * n.x * 0.01, y: mid.y + sign * n.y * 0.01 });
    if (!stops.every((s) => pointInRings(into(1), s.car))) {
      if (!stops.every((s) => pointInRings(into(-1), s.car))) return fail("the cars are not on one side of the wall");
      n = { x: -n.x, y: -n.y };
    }
    const side = (p: XY) => (p.x - w0.x) * n.x + (p.y - w0.y) * n.y, along = (p: XY) => (p.x - w0.x) * u.x + (p.y - w0.y) * u.y;
    if (!stops.every((s) => side(s.at) > 0)) return fail("a car node is behind the wall");
    // The half-plane is the wall's own clearance only where P's foot lies on the wall.
    if (!(along(P) > 0 && along(P) < length)) return fail("the shared point is not beside the wall");
    const R = WALKER_BODY.radiusM + LIFT_RIDE_MARGIN_M, s = side(P);
    if (!(s > 0)) return fail("the shared point is behind the wall");
    const Q = s >= R ? { ...P } : { x: P.x + (R - s) * n.x, y: P.y + (R - s) * n.y };
    if (stableHypot(Q.x - P.x, Q.y - P.y) > LIFT_RIDE_SHIFT_MAX_M) return fail("the riding line would leave the car centre by too much");
    // At every stop the riding line stands in the car with the full clearance from every one of its walls.
    for (const stop of stops) {
      if (!pointInRings(Q, stop.car)) return fail("the riding line leaves a car");
      if (ringEdges(stop.car).some(([a, b]) => segmentDistance(Q, a, b) < R - 1e-9)) return fail("the riding line is too close to a car wall");
    }
    return { edgeIds, axis: { sourceId: receipt.sourceId, edgeIds, nodeIds: [...stopIds].sort(), wall: [{ ...w0 }, { ...w1 }], centre: P, ride: Q, clearanceM: R } };
  });
}

/** The receipts that hold, with their riding lines (see checkLiftRideAxes). */
export function liftRideAxes(bundle: StationBundle, plan: Plan): LiftRideAxis[] {
  return checkLiftRideAxes(bundle, plan).flatMap((check) => check.axis ? [check.axis] : []);
}
