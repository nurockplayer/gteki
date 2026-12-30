/**
 * Renderer-neutral scene layout for Toei Oedo Shinjuku (E27).
 *
 * Turns GSI CAD space polygons (plan.json) + the verified graph (gteki/graph.json)
 * into floors, ceilings, walls, stair/escalator runs, railings, tactile paving
 * and gate lines, all in station ENU metres. Three.js meshes are built from
 * this in build.ts; a Godot importer can consume the same output.
 *
 * Visual-only: nothing here feeds routing. Heights are symbolic (see plan.heightModel).
 */
import type { Edge, StationBundle } from "@gteki/schema";
import polygonClipping, { type Polygon as ClipPolygon } from "polygon-clipping";
import { stableHypot } from "./stable-hypot.ts";

export const RUN_WALL_OFFSET = 0.08;

export interface XY {
  x: number;
  y: number;
}
export interface XYZ extends XY {
  z: number;
}

export interface PlanSpace {
  id: string;
  category: string;
  restricted: boolean;
  toll: "paid" | "free" | null;
  rings: XY[][];
}
export interface PlanLevel {
  label: string;
  ordinal: number;
  floorId: string;
  renderElevationM: number;
  outline: XY[][][];
  spaces: PlanSpace[];
  facilities: { id: string; category: string; x: number; y: number }[];
}
export interface Plan {
  levels: PlanLevel[];
  nodeRenderZ: Record<string, number>;
  attribution: string[];
}

export type SpaceRole = "floor" | "connector" | "elevator" | "room" | "toilet" | "office";
const CONNECTOR = new Set(["B021", "B023"]);
const TOILET = new Set(["B007", "B008", "B009"]);

export function spaceRole(s: PlanSpace): SpaceRole {
  if (s.restricted) return "room";
  if (CONNECTOR.has(s.category)) return "connector";
  if (s.category === "B022") return "elevator";
  if (TOILET.has(s.category)) return "toilet";
  if (s.category === "B018" || s.category === "B026") return "office";
  return "floor";
}

export interface SlabPoly {
  spaceId: string;
  rings: XY[][];
  z: number;
  fare: "paid" | "free" | null;
  /** walkway / slope / platform */
  category: string;
}

export interface WallSeg {
  a: XY;
  b: XY;
  zMin: number;
  zMax: number;
  /** Which side the walkable space is on: +1 = left of a→b. */
  side: 1 | -1;
  kind: "wall" | "room" | "toilet" | "office" | "elevator" | "trackside";
  /** Bodies whose feet are above this height pass (level walls don't block people on landings/runs above). */
  bodyMax?: number;
  /** Bodies whose feet are below this height pass (a stair running under the floor a prop stands on). */
  bodyMin?: number;
  /** Original enclosure finish; collision still uses this segment's conservative height band. */
  finish?: "shaft" | "fascia";
  /** Sloping end heights, used by the renderer for pitched shaft walls. */
  profile?: { bottomA: number; bottomB: number; topA: number; topB: number };
  runEdgeId?: string;
  /** UV datum follows the nosing line, independent of local doorway cut-outs. */
  surfaceBase?: { a: number; b: number };
}

/** A finished underside, horizontal or affine in ENU. Thickness is above this surface. */
export interface Soffit extends SlabPoly {
  floorId: string;
  kind: "shaft" | "landing" | "slab";
  /** Generic enclosure height, used to remove internal roof sheets at shared halls. */
  clearance?: number;
  origin?: XY;
  slope?: XY;
}

export function soffitHeight(s: SlabPoly & { origin?: XY; slope?: XY }, p: XY): number {
  return s.z + (s.slope?.x ?? 0) * (p.x - (s.origin?.x ?? 0)) + (s.slope?.y ?? 0) * (p.y - (s.origin?.y ?? 0));
}

export interface Railing {
  a: XY;
  b: XY;
  z: number;
}

export interface Run {
  edgeId: string;
  mode: "stairs" | "escalator";
  a: XYZ;
  b: XYZ;
  width: number;
  /** escalator travel direction: +1 = a→b, -1 = b→a; stairs: 0 */
  travel: 1 | -1 | 0;
}

export interface TactileLine {
  pts: XYZ[];
}

export interface GateLine {
  edgeId: string;
  center: XYZ;
  /** unit vector along the passenger flow */
  dir: XY;
  width: number;
}

export interface LevelLayout {
  label: string;
  floorId: string;
  z: number;
  ceilingZ: number;
  slabs: SlabPoly[];
  ceilings: SlabPoly[];
  walls: WallSeg[];
  railings: Railing[];
  rooms: { space: PlanSpace; role: SpaceRole }[];
}

export interface Layout {
  levels: LevelLayout[];
  /** Render-only wall pieces that close a corner the near-duplicate check left open; never collision, fences or navigation. */
  cornerFills: (WallSeg & { level: string })[];
  runs: Run[];
  tactile: TactileLine[];
  gates: GateLine[];
  /** Flat landing pads at both ends of runs, so floors and ramps meet. */
  pads: SlabPoly[];
  /** Minimal street-level pavement squares around outdoor exit nodes (non-authoritative, 8 m). */
  streetPads: SlabPoly[];
  /** Walk-only ground strips along flat verified links (not rendered): the graph guarantees passage. */
  linkStrips: SlabPoly[];
  /** Stair/escalator balustrades as ~1 m wall pieces with local height bands (open where a link crosses). */
  runWalls: WallSeg[];
  /** Underground shaft roofs, intermediate landing ceilings and finished slab undersides. */
  soffits: Soffit[];
  /** Visual shaft sheets; soffits retains the original collision caps and enclosure inputs. */
  shaftFinishes: Soffit[];
  /** Render-only closure of height steps; wall bounds the connected polygon when present. */
  shaftFascias: { floorId: string; wall: WallSeg; polygon?: { rings: XY[][]; axis: XY; offset: number } }[];
  /** ?next=1 render view only; original arrays remain the physical/bake inputs. */
  shaftCeilingPreview?: { roofs: Soffit[]; ceilings: SlabPoly[][]; soffits: Soffit[]; fascias: Layout["shaftFascias"] };
  nodeZ: Map<string, number>;
  bounds: { min: XY; max: XY };
}

// ---------------------------------------------------------------- geometry helpers
/** Both side walls of a run, left then right, each from a to b in ~1 m pieces so each only blocks near the run's local height. */
export function runWallPieces(r: Run): WallSeg[] {
  const d = sub(r.b, r.a);
  const L = len(d) || 1;
  const nrm = { x: -d.y / L, y: d.x / L };
  const pieces = Math.max(1, Math.ceil(L));
  return [1, -1].flatMap((sgn) => {
    const off = (r.width / 2 + RUN_WALL_OFFSET) * sgn;
    return Array.from({ length: pieces }, (_, i): WallSeg => {
      const t0 = i / pieces;
      const t1 = (i + 1) / pieces;
      const za = r.a.z + (r.b.z - r.a.z) * t0;
      const zb = r.a.z + (r.b.z - r.a.z) * t1;
      const a = { x: r.a.x + d.x * t0 + nrm.x * off, y: r.a.y + d.y * t0 + nrm.y * off };
      const b = { x: r.a.x + d.x * t1 + nrm.x * off, y: r.a.y + d.y * t1 + nrm.y * off };
      return { a, b, zMin: Math.min(za, zb) - 0.3, zMax: Math.max(za, zb) + 1.1, side: 1, kind: "wall", runEdgeId: r.edgeId };
    });
  });
}

export function pointInRing(p: XY, ring: XY[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i]!;
    const b = ring[j]!;
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}
/** Collision for void-edge railings: block people on that level only. */
export function railingWalls(layout: Layout): WallSeg[] {
  return layout.levels.flatMap((lv) => lv.railings.map((r): WallSeg => ({ a: r.a, b: r.b, zMin: r.z - 0.1, zMax: r.z + 1.1, side: 1, kind: "wall", bodyMin: r.z - 0.5, bodyMax: r.z + 1.0 })));
}

/**
 * Stairwells: a run descending from a slab's level is open where it is 0.25–2.4 m below the slab
 * (otherwise the floor overhangs the stair as a cliff); deeper runs pass under the floor. The cut is
 * real geometry, shared by rendering, the explorer's walk proxies and WalkWorld.
 */
export function cutStairwells(slabs: SlabPoly[], runs: Run[]): SlabPoly[] {
  const out: SlabPoly[] = [];
  for (const s of slabs) {
    const holes: ClipPolygon[] = [];
    for (const r of runs) {
      const dz = r.b.z - r.a.z;
      if (Math.abs(dz) < 1e-6) continue;
      // Any slab over a run, including street floors and unrelated intermediate levels.
      // t where run height = s.z − 0.25 and s.z − 2.4
      const t1 = (s.z - 0.25 - r.a.z) / dz;
      const t2 = (s.z - 2.4 - r.a.z) / dz;
      const lo = Math.max(0, Math.min(t1, t2));
      const hi = Math.min(1, Math.max(t1, t2));
      if (hi <= lo) continue;
      const d = sub(r.b, r.a);
      const L = len(d) || 1;
      const n = { x: (-d.y / L) * (r.width / 2), y: (d.x / L) * (r.width / 2) };
      const p0 = lerp(r.a, r.b, lo);
      const p1 = lerp(r.a, r.b, hi);
      holes.push([[[p0.x + n.x, p0.y + n.y], [p1.x + n.x, p1.y + n.y], [p1.x - n.x, p1.y - n.y], [p0.x - n.x, p0.y - n.y], [p0.x + n.x, p0.y + n.y]]]);
    }
    const ring0 = s.rings[0]!;
    const bbox = { minX: Math.min(...ring0.map((p) => p.x)), maxX: Math.max(...ring0.map((p) => p.x)), minY: Math.min(...ring0.map((p) => p.y)), maxY: Math.max(...ring0.map((p) => p.y)) };
    // bounding-box overlap (a long cut can cross the slab with every corner outside it)
    const hit = holes.filter((h) => {
      const xs = h[0]!.map(([x]) => x!);
      const ys = h[0]!.map(([, y]) => y!);
      return Math.max(...xs) >= bbox.minX && Math.min(...xs) <= bbox.maxX && Math.max(...ys) >= bbox.minY && Math.min(...ys) <= bbox.maxY;
    });
    if (!hit.length) {
      out.push(s);
      continue;
    }
    const subject: ClipPolygon = s.rings.map((ring) => ring.map((p) => [p.x, p.y] as [number, number]));
    const parts = polygonClipping.difference(subject, ...hit);
    parts.forEach((poly, i) => out.push({ ...s, spaceId: parts.length > 1 ? `${s.spaceId}~${i}` : s.spaceId, rings: xyRings(poly) }));
  }
  return out;
}

export function pointInRings(p: XY, rings: XY[][]): boolean {
  if (!rings[0] || !pointInRing(p, rings[0])) return false;
  for (let i = 1; i < rings.length; i++) if (pointInRing(p, rings[i]!)) return false;
  return true;
}
function ringArea(r: XY[]): number {
  let s = 0;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) s += (r[j]!.x - r[i]!.x) * (r[j]!.y + r[i]!.y);
  return s / 2;
}
const sub = (a: XY, b: XY) => ({ x: a.x - b.x, y: a.y - b.y });
const len = (v: XY) => stableHypot(v.x, v.y);
const lerp = (a: XY, b: XY, t: number) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });

/** Width-class → metres (MLIT width code: 1 <1 m, 2 1–2 m, 3 2–3 m, 4 ≥3 m). Visual estimate. */
export function widthFromClass(code: unknown, mode: string): number {
  if (mode === "escalator") return 1.25;
  switch (code) {
    case 1:
      return 0.9;
    case 2:
      return 1.8;
    case 3:
      return 2.6;
    case 4:
      return 3.4;
    default:
      return 2;
  }
}

/** Keep a class-4 stair within its published >=3 m range where the generic 3.4 m
 * estimate would overlap a parallel, same-level walkway beside the foot. */
export function runWidth(code: unknown, mode: string, a: XYZ, b: XYZ, walks: { a: XYZ; b: XYZ }[]): number {
  const width = widthFromClass(code, mode);
  if (code !== 4 || mode !== "stairs") return width;
  const foot = a.z < b.z ? a : b;
  const dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy;
  if (!l2) return width;
  for (const walk of walks) {
    if (Math.abs(walk.a.z - foot.z) > 0.05 || Math.abs(walk.b.z - foot.z) > 0.05) continue;
    const wx = walk.b.x - walk.a.x, wy = walk.b.y - walk.a.y, wl = stableHypot(wx, wy);
    if (wl < 0.5 || Math.abs(dx * wx + dy * wy) / Math.sqrt(l2) / wl < 0.98) continue;
    for (const t of [0, 0.5, 1]) {
      const p = lerp(walk.a, walk.b, t), u = ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2;
      const off = Math.abs((p.x - a.x) * dy - (p.y - a.y) * dx) / Math.sqrt(l2);
      if (u >= 0 && u <= 1 && off >= 1.5 && off < width / 2) return 3;
    }
  }
  return width;
}

// ---------------------------------------------------------------- surveyed lift landing doors
/**
 * A lift stop whose source car-to-hall stub (a same-level `elevator` edge) runs straight through the measured shaft
 * structure instead of out through its surveyed landing door. A receipt names everything the survey and the graph must
 * agree on; `checkLiftDoorApproaches` derives the stub's line car → T → M → hall from that geometry and fails closed (no
 * approach, so the door stays walled and every consumer keeps the source line) on any disagreement. Nothing here adds or
 * moves a node, an edge or access: the stub, its two ends, its level and its fare stay as the source has them.
 */
interface LiftDoorReceipt {
  sourceId: string;
  edgeId: string;
  level: string;
  floorId: string;
  car: { nodeId: string; at: XY };
  hall: { nodeId: string; at: XY };
  /** The car (B022), the shaft structure around it (B019, restricted) and the paid floor the door opens onto. */
  carSpaceId: string;
  structureSpaceId: string;
  floorSpaceId: string;
  /** The landing door line: an edge of both the car and the floor ring, the structure's gap between its two jambs. */
  door: [XY, XY];
}
const LIFT_DOOR_RECEIPTS: readonly LiftDoorReceipt[] = [{
  // MLIT hokonavi E27 (mlit-hokonavi-e27-nwd), B2 paid stop of the toei-nwd-m2 → m3 → m6 lift. Car B022 a0f34010
  // (1.90 × 2.04 m) sits inside structure B019 d4523859 except for its north door (-7.62, 72.16)–(-6.83, 72.40), 0.826 m,
  // which the paid B029 floor 0346988f shares (its ring vertices 18–22 are the reveal notch). Stub e:7c3c runs from car
  // node n:84ae along the car's west wall and out through B019's NW corner to hall node n:0919, 0.6 m west of that door.
  sourceId: "mlit-hokonavi-e27-nwd",
  edgeId: "e:7c3c6af17f3a481183f183b36ba65291",
  level: "B2",
  floorId: "toei-nwd-m2",
  car: { nodeId: "n:84ae033b5f6146ec9cc334da86d09612", at: { x: -7.62, y: 70.9 } },
  hall: { nodeId: "n:0919a5249d6e4dc8b4899750baafa2b3", at: { x: -8, y: 72.35 } },
  carSpaceId: "a0f340105d3145a3a05e87cef96a3106",
  structureSpaceId: "d4523859711343eb8d35ee32580fb7ed",
  floorSpaceId: "0346988f44d94ad0bbb8e3c9735f1741",
  door: [{ x: -7.62, y: 72.16 }, { x: -6.83, y: 72.4 }],
}];
/**
 * M lies this far out along the door's centre normal: one lift door half-width, 0.15 m past the 0.30 m reveal on B2. Nearer
 * (under ~0.34 m) the hall leg's corridor would cut the west jamb; further out the leg from the snapped hall end
 * (-7.86, 72.46) passes closer to that jamb (0.334 m at 0.45, 0.305 m at 0.60, for a 0.30 m body).
 */
export const LIFT_DOOR_STEP_OUT_M = 0.45;
/** fare-fence's VERIFIED_CORRIDOR_M (a test pins the two): no leg's corridor may reach a door jamb toe. */
export const LIFT_DOOR_JAMB_CLEAR_M = 0.32;

export interface LiftDoorApproach {
  edgeId: string;
  from: string;
  to: string;
  level: string;
  floorId: string;
  fare: "paid";
  sourceId: string;
  carSpaceId: string;
  structureSpaceId: string;
  floorSpaceId: string;
  door: [XY, XY];
  /** Station ENU plan points from the stub's `from` (car) to its `to` (hall): car, T (door centre), M (step-out), hall. */
  points: XY[];
}
export type LiftDoorCheck = { edgeId: string; approach: LiftDoorApproach; reason?: undefined } | { edgeId: string; approach?: undefined; reason: string };

const samePoint = (p: XY, q: XY) => Math.abs(p.x - q.x) <= 1e-6 && Math.abs(p.y - q.y) <= 1e-6;
const pointSegmentDistance = (p: XY, a: XY, b: XY) => {
  const ab = sub(b, a), l2 = ab.x * ab.x + ab.y * ab.y;
  const t = l2 ? Math.max(0, Math.min(1, ((p.x - a.x) * ab.x + (p.y - a.y) * ab.y) / l2)) : 0;
  return len(sub(p, lerp(a, b, t)));
};
const ringHasEdge = (ring: XY[], a: XY, b: XY) => ring.some((p, i) => {
  const q = ring[(i + 1) % ring.length]!;
  return (samePoint(p, a) && samePoint(q, b)) || (samePoint(p, b) && samePoint(q, a));
});
const depthIn = (p: XY, rings: XY[][]) => pointInRings(p, rings)
  ? Math.min(...rings.flatMap((r) => r.map((a, i) => pointSegmentDistance(p, a, r[(i + 1) % r.length]!)))) : 0;

/** Every receipt with its derived approach, or the first disagreement that rejected it. */
export function checkLiftDoorApproaches(bundle: StationBundle, plan: Plan): LiftDoorCheck[] {
  return LIFT_DOOR_RECEIPTS.map((receipt): LiftDoorCheck => {
    const fail = (reason: string): LiftDoorCheck => ({ edgeId: receipt.edgeId, reason });
    const edge = bundle.edges.find((e) => e.id === receipt.edgeId);
    if (!edge) return fail("stub missing");
    if (edge.mode !== "elevator" || edge.verification !== "verified" || edge.closed || edge.paid !== true || edge.crossesFareBoundary !== false)
      return fail("stub is not an open, verified, paid lift edge inside the fare line");
    if (edge.from !== receipt.car.nodeId || edge.to !== receipt.hall.nodeId) return fail("stub ends differ");
    if (!edge.geometryEvidence?.sourceIds.includes(receipt.sourceId)) return fail("stub geometry source differs");
    const car = bundle.nodes.find((n) => n.id === receipt.car.nodeId), hall = bundle.nodes.find((n) => n.id === receipt.hall.nodeId);
    if (!car || !hall || car.floorId !== receipt.floorId || hall.floorId !== receipt.floorId) return fail("stub ends are not on the receipt floor");
    if (!samePoint(car.position, receipt.car.at) || !samePoint(hall.position, receipt.hall.at)) return fail("stub end positions differ");
    const level = plan.levels.find((l) => l.floorId === receipt.floorId);
    if (!level || level.label !== receipt.level) return fail("level differs");
    if ([car.id, hall.id].some((id) => plan.nodeRenderZ[id] === undefined || Math.abs(plan.nodeRenderZ[id]! - level.renderElevationM) > 0.05))
      return fail("stub is not level with its floor");
    const space = (id: string) => level.spaces.find((s) => s.id === id);
    const carSpace = space(receipt.carSpaceId), structure = space(receipt.structureSpaceId), floor = space(receipt.floorSpaceId);
    if (!carSpace || carSpace.category !== "B022" || carSpace.restricted || carSpace.toll !== "paid") return fail("car space differs");
    if (!structure || structure.category !== "B019" || !structure.restricted) return fail("shaft structure differs");
    if (!floor || spaceRole(floor) !== "floor" || floor.restricted || floor.toll !== "paid") return fail("paid floor differs");
    const [a, b] = receipt.door;
    if (!carSpace.rings.some((r) => ringHasEdge(r, a, b)) || !floor.rings.some((r) => ringHasEdge(r, a, b))) return fail("door line is not shared by the car and the floor");
    if (structure.rings.some((r) => ringHasEdge(r, a, b)) || ![a, b].every((p) => structure.rings.some((r) => r.some((q) => samePoint(p, q)))))
      return fail("door line is not the structure's gap between its jambs");
    const C = { x: car.position.x, y: car.position.y }, H = { x: hall.position.x, y: hall.position.y };
    const T = lerp(a, b, 0.5), doorLength = len(sub(b, a));
    let n = { x: -(b.y - a.y) / doorLength, y: (b.x - a.x) / doorLength };
    if (pointInRings({ x: T.x + n.x * 0.01, y: T.y + n.y * 0.01 }, carSpace.rings)) n = { x: -n.x, y: -n.y };
    const M = { x: T.x + n.x * LIFT_DOOR_STEP_OUT_M, y: T.y + n.y * LIFT_DOOR_STEP_OUT_M };
    const points = [C, T, M, H];
    // The source line, or (for a view that already carries it) exactly this approach; any other drawn line disagrees.
    const g = edge.geometry ?? [];
    if (g.length && !(g.length === 2 && samePoint(g[0]!, C) && samePoint(g[1]!, H)) && !(g.length === points.length && g.every((p, i) => samePoint(p, points[i]!))))
      return fail("stub geometry is neither its source line nor this approach");
    // Car leg: inside the car up to the threshold. Threshold leg: out of the car and clear of the structure, onto the paid floor.
    if (!pointInRings(C, carSpace.rings) || [0.25, 0.5, 0.75, 0.99].some((t) => !pointInRings(lerp(C, T, t), carSpace.rings))) return fail("car leg leaves the car");
    if (!pointInRings(M, floor.rings) || pointInRings(M, carSpace.rings) || pointInRings(M, structure.rings)) return fail("step-out is not on the paid floor");
    if ([0.02, 0.25, 0.5, 0.75].some((t) => pointInRings(lerp(T, M, t), carSpace.rings) || pointInRings(lerp(T, M, t), structure.rings))) return fail("threshold leg crosses the car or the structure");
    // No leg's verified corridor reaches a jamb toe, and the hall leg enters the structure no deeper than the hall node does.
    for (const [p, q] of [[C, T], [T, M], [M, H]] as const) if ([a, b].some((toe) => pointSegmentDistance(toe, p, q) < LIFT_DOOR_JAMB_CLEAR_M)) return fail("a leg's corridor reaches a door jamb");
    const hallDepth = depthIn(H, structure.rings);
    for (let k = 0; k <= 100; k++) if (depthIn(lerp(M, H, k / 100), structure.rings) > hallDepth + 1e-3) return fail("hall leg cuts the shaft structure");
    return { edgeId: receipt.edgeId, approach: { edgeId: edge.id, from: edge.from, to: edge.to, level: level.label, floorId: level.floorId, fare: "paid", sourceId: receipt.sourceId,
      carSpaceId: carSpace.id, structureSpaceId: structure.id, floorSpaceId: floor.id, door: [{ ...a }, { ...b }], points } };
  });
}

/** The receipts that hold, with their derived approaches (see checkLiftDoorApproaches). */
export function liftDoorApproaches(bundle: StationBundle, plan: Plan): LiftDoorApproach[] {
  return checkLiftDoorApproaches(bundle, plan).flatMap((check) => check.approach ? [check.approach] : []);
}

// ---------------------------------------------------------------- main
const SUBSEG = 0.5;
export const STREET_PAD = 8;
const PROBE = 0.18;

/** Groups underground runs using the shaft enclosure rules. */
/** Walking datum of a parallel escalator bank's side walls, which their stripe and skirt follow; null for any
 * other shaft. The mouth collars are flat landing finishes: the datum stays level there and is interpolated
 * along the flight between the two inner collar edges. The walls are cut in WALL_PIECE pieces, so their drawn
 * datum rounds each collar edge off across one piece; `bends` holds the ends of those two pieces, on the shaft axis. */
export function escalatorWallSurface(group: Run[]): { surface: (p: XY) => number; axis: XY; bends: [XY, XY][] } | null {
  const ends = (r: Run) => r.a.z < r.b.z ? [r.a, r.b] as const : [r.b, r.a] as const;
  // Pairwise, undirected axes: a shared plane must accommodate every lane.
  const parallel = group.every((a) => a.mode === "escalator" && group.every((b) => {
    const da = sub(a.b, a.a), db = sub(b.b, b.a), la = len(da), lb = len(db);
    const angle = Math.acos(Math.min(1, Math.abs(da.x * db.x + da.y * db.y) / (la * lb)));
    const pitch = (r: Run, l: number) => Math.atan2(Math.abs(r.b.z - r.a.z), l);
    return angle <= Math.PI / 180 && Math.abs(pitch(a, la) - pitch(b, lb)) <= Math.PI / 180;
  }));
  if (!parallel) return null;
  const [lo, hi] = ends(group[0]!);
  const d = sub(hi, lo), l2 = d.x * d.x + d.y * d.y;
  const u = { x: d.x / Math.sqrt(l2), y: d.y / Math.sqrt(l2) };
  const along = (p: XY) => (p.x - lo.x) * u.x + (p.y - lo.y) * u.y;
  const stripeStart = Math.max(...group.map((r) => along(ends(r)[0]))) + COLLAR_HALF_LENGTH;
  const stripeEnd = Math.min(...group.map((r) => along(ends(r)[1]))) - COLLAR_HALF_LENGTH;
  const at = (s: number): XY => ({ x: lo.x + u.x * s, y: lo.y + u.y * s });
  const stations = group.flatMap((r) => [r.a, r.b].map(along));
  const minS = Math.min(...stations) - HULL_OVERHANG, length = Math.max(...stations) + HULL_OVERHANG - minS;
  const piece = length / Math.ceil(length / WALL_PIECE);
  return { surface: (p) => lo.z + (hi.z - lo.z) * Math.max(0, Math.min(1, (along(p) - stripeStart) / (stripeEnd - stripeStart))),
    axis: u, bends: [stripeStart, stripeEnd].map((s) => {
      const i = Math.floor((s - minS) / piece);
      return [at(minS + i * piece), at(minS + (i + 1) * piece)];
    }) };
}

/** Half the length of the flat collar around each shaft mouth. */
const COLLAR_HALF_LENGTH = 0.85;
/** How far a shaft hull runs past its outermost mouths. */
const HULL_OVERHANG = 0.25;
/** Longest piece a finished wall is cut into. */
const WALL_PIECE = 0.4;

export function stairShaftGroups(runs: Run[]): Run[][] {
  const shafts: Run[][] = [];
  const ends = (r: Run) => r.a.z < r.b.z ? [r.a, r.b] as const : [r.b, r.a] as const;
  const undergroundRuns = runs.filter((r) => Math.min(r.a.z, r.b.z) < -0.5);
  const similarAxis = (a: Run, b: Run) => {
    if (a.mode !== b.mode) return false;
    const [al, ah] = ends(a), [bl, bh] = ends(b);
    const ad = sub(ah, al), bd = sub(bh, bl), an = len(ad), bn = len(bd);
    if (an < 1e-6 || bn < 1e-6 || (ad.x * bd.x + ad.y * bd.y) / (an * bn) < 0.995) return false;
    const as = { x: ad.x * (ah.z - al.z) / (an * an), y: ad.y * (ah.z - al.z) / (an * an) };
    const bs = { x: bd.x * (bh.z - bl.z) / (bn * bn), y: bd.y * (bh.z - bl.z) / (bn * bn) };
    return stableHypot(as.x - bs.x, as.y - bs.y) < 0.025;
  };
  const joined = (a: Run, b: Run) => {
    if (!similarAxis(a, b)) return false;
    const [al, ah] = ends(a), [bl, bh] = ends(b);
    // Same-level opposing mouths indicate serial flights; corresponding nearby endpoints
    // preserve the existing shared-envelope behavior for parallel lanes.
    const serial = (Math.abs(ah.z - bl.z) < 0.3 && len(sub(ah, bl)) < 1.65) || (Math.abs(bh.z - al.z) < 0.3 && len(sub(bh, al)) < 1.65);
    const lanes = Math.abs(al.z - bl.z) < 0.35 && Math.abs(ah.z - bh.z) < 0.35 && len(sub(al, bl)) < 3.6 && len(sub(ah, bh)) < 3.6;
    return serial || lanes;
  };
  const remaining = new Set(undergroundRuns);
  while (remaining.size) {
    const seed = remaining.values().next().value as Run;
    remaining.delete(seed);
    const group = [seed];
    for (let i = 0; i < group.length; i++) for (const candidate of [...remaining]) {
      if (group.some((member) => joined(member, candidate))) {
        group.push(candidate);
        remaining.delete(candidate);
      }
    }
    shafts.push(group);
  }
  return shafts;
}

export function buildLayout(bundle: StationBundle, plan: Plan, options: { pitchedCeilings?: boolean } = {}): Layout {
  const nodeZ = new Map<string, number>(Object.entries(plan.nodeRenderZ));
  const nodeById = new Map(bundle.nodes.map((n) => [n.id, n]));
  const zOf = (id: string) => nodeZ.get(id) ?? 0;
  const liftDoors = liftDoorApproaches(bundle, plan);

  const flatWalks = bundle.edges.filter((e) => ["walk", "gate", "ramp"].includes(e.mode) && Math.abs(zOf(e.from) - zOf(e.to)) < 0.05).flatMap((e) => {
    const pts = e.geometry?.length ? e.geometry : [nodeById.get(e.from)!.position, nodeById.get(e.to)!.position];
    return pts.slice(1).map((p, i) => ({ a: { ...pts[i]!, z: zOf(e.from) }, b: { ...p, z: zOf(e.to) } }));
  });
  // Runs: one per stair/escalator edge.
  const runs: Run[] = [];
  for (const e of bundle.edges) {
    if (e.mode !== "stairs" && e.mode !== "escalator") continue;
    // Stairs whose two ends sit on the same (symbolic) level can't be drawn as a slope; they become
    // flat walk strips below (documented simplification).
    if (Math.abs(zOf(e.to) - zOf(e.from)) < 0.2) continue;
    const A = nodeById.get(e.from)!;
    const B = nodeById.get(e.to)!;
    runs.push({
      edgeId: e.id,
      mode: e.mode,
      a: { x: A.position.x, y: A.position.y, z: zOf(e.from) },
      b: { x: B.position.x, y: B.position.y, z: zOf(e.to) },
      width: runWidth(e.attributes?.width, e.mode, { ...A.position, z: zOf(e.from) }, { ...B.position, z: zOf(e.to) }, flatWalks),
      travel: e.mode === "escalator" ? (e.direction === "forward" ? 1 : 0) : 0,
    });
  }
  /** Height of the run surface at its closest point to p (and distance to the run axis). */
  const runAt = (r: Run, p: XY) => {
    const ab = sub(r.b, r.a);
    const L2 = ab.x * ab.x + ab.y * ab.y || 1;
    const t = Math.max(0, Math.min(1, ((p.x - r.a.x) * ab.x + (p.y - r.a.y) * ab.y) / L2));
    const q = lerp(r.a, r.b, t);
    return { z: r.a.z + (r.b.z - r.a.z) * t, d: len(sub(p, q)), t };
  };

  const levels: LevelLayout[] = plan.levels.map((lv, li) => {
    const z = lv.renderElevationM;
    const isPlatform = lv.ordinal === -6;
    const ceilingH = isPlatform ? 3.6 : lv.ordinal >= 0 ? 3.4 : 3.1;
    const above = plan.levels[li - 1];
    const ceilingZ = above ? Math.min(z + ceilingH, above.renderElevationM - 0.6) : z + ceilingH;
    const roles = lv.spaces.map((s) => {
      const outer = s.rings[0]!;
      return { s, role: spaceRole(s), minX: Math.min(...outer.map((p) => p.x)), maxX: Math.max(...outer.map((p) => p.x)), minY: Math.min(...outer.map((p) => p.y)), maxY: Math.max(...outer.map((p) => p.y)) };
    });
    const contains = (p: XY, r: typeof roles[number]) => p.x >= r.minX && p.x <= r.maxX && p.y >= r.minY && p.y <= r.maxY && pointInRings(p, r.s.rings);
    const slabs: SlabPoly[] = [];
    const ceilings: SlabPoly[] = [];
    const rooms: LevelLayout["rooms"] = [];
    /** connector spaces whose runs go DOWN from this level are voids in the slab. */
    const voidIds = new Set<string>();
    for (const { s, role } of roles) {
      if (role === "floor") {
        const poly = { spaceId: s.id, rings: s.rings, z, fare: s.toll, category: s.category };
        slabs.push(poly);
        ceilings.push({ ...poly, z: ceilingZ });
      } else if (role === "connector") {
        // classify by the runs crossing this polygon
        const c = centroid(s.rings[0]!);
        let below = 0;
        let aboveN = 0;
        for (const r of runs) {
          const h = runAt(r, c);
          if (h.d > r.width) continue;
          if (h.z < z - 0.5) below++;
          else if (h.z > z + 0.5) aboveN++;
        }
        if (below > 0) voidIds.add(s.id);
        else slabs.push({ spaceId: s.id, rings: s.rings, z, fare: s.toll, category: s.category });
        if (aboveN === 0) ceilings.push({ spaceId: s.id, rings: s.rings, z: ceilingZ, fare: s.toll, category: s.category });
      } else rooms.push({ space: s, role });
    }

    // Walls & railings: subdivide each walkable polygon edge; probe outward.
    const walkable = roles.filter(({ role }) => role === "floor" || role === "connector");
    const isOpenAt = (p: XY, self: PlanSpace) => walkable.some((r) => r.s !== self && contains(p, r));
    const roomAt = (p: XY) => roles.find((r) => r.role !== "floor" && r.role !== "connector" && contains(p, r));
    const walls: WallSeg[] = [];
    const railings: Railing[] = [];
    // Corridors where a stair/escalator run leaves this level: a plan outline crossing the run
    // there is the step-on mouth, not a wall (the run's own balustrades bound it laterally).
    const mouths = runs.flatMap((r) =>
      ([[r.a, r.b], [r.b, r.a]] as const)
        .filter(([m]) => Math.abs(m.z - z) < 0.3)
        .map(([m, o]) => {
          const d = sub(o, m);
          const L = len(d) || 1;
          return { m, u: { x: d.x / L, y: d.y / L }, half: r.width / 2 + 0.1, reach: Math.min(4, L) };
        }),
    );
    const inMouth = (p: XY) =>
      mouths.some(({ m, u, half, reach }) => {
        const v = sub(p, m);
        const t = v.x * u.x + v.y * u.y;
        return t > -0.6 && t < reach && Math.abs(v.x * u.y - v.y * u.x) < half;
      });
    for (const { s } of walkable) {
      const isVoid = voidIds.has(s.id);
      for (const ring of s.rings) {
        const ccw = ringArea(ring) > 0; // positive = CCW with this formula
        for (let i = 0; i < ring.length - 1; i++) {
          const a = ring[i]!;
          const b = ring[i + 1]!;
          const L = len(sub(b, a));
          if (L < 1e-3) continue;
          const n = Math.max(1, Math.ceil(L / SUBSEG));
          const dir = { x: (b.x - a.x) / L, y: (b.y - a.y) / L };
          // outward normal: right of travel for CCW rings
          const out = ccw ? { x: dir.y, y: -dir.x } : { x: -dir.y, y: dir.x };
          // A surveyed landing door with a derived approach (liftDoorApproaches): this exact floor edge, toward its car only.
          const liftDoor = liftDoors.find((d) => d.floorId === lv.floorId && d.floorSpaceId === s.id &&
            ((samePoint(a, d.door[0]) && samePoint(b, d.door[1])) || (samePoint(a, d.door[1]) && samePoint(b, d.door[0]))));
          let runStart: XY | null = null;
          let runKind: WallSeg["kind"] | "rail" | null = null;
          const flush = (end: XY) => {
            if (runStart && runKind) {
              if (runKind === "rail") railings.push({ a: runStart, b: end, z });
              else walls.push({ a: runStart, b: end, zMin: z, zMax: ceilingZ, side: ccw ? 1 : -1, kind: runKind });
            }
            runStart = null;
            runKind = null;
          };
          for (let k = 0; k < n; k++) {
            const p0 = lerp(a, b, k / n);
            const p1 = lerp(a, b, (k + 1) / n);
            const mid = lerp(p0, p1, 0.5);
            const probe = { x: mid.x + out.x * PROBE, y: mid.y + out.y * PROBE };
            let kind: WallSeg["kind"] | "rail" | null;
            if (isOpenAt(probe, s)) {
              // boundary between a void stairwell and floor → railing on the floor side
              const other = walkable.find((r) => r.s !== s && contains(probe, r));
              kind = isVoid !== (other ? voidIds.has(other.s.id) : false) && isVoid ? "rail" : null;
            } else {
              const room = roomAt(probe);
              kind = room ? (room.role === "room" ? (room.s.category === "B029" && isPlatform ? "trackside" : "room") : (room.role as WallSeg["kind"])) : "wall";
              if (isVoid) kind = "rail";
              else if (kind === "wall" && inMouth(mid)) kind = null;
              else if (liftDoor && room?.s.id === liftDoor.carSpaceId) kind = null;
            }
            if (kind !== runKind) {
              flush(p0);
              if (kind) {
                runStart = p0;
                runKind = kind;
              }
            }
          }
          flush(b);
        }
      }
    }
    // Do not put railings across the mouth of a run (where people step on).
    const runMouths = runs.flatMap((r) => [r.a, r.b].filter((p) => Math.abs(p.z - z) < 0.3).map((p) => ({ p, w: r.width })));
    const keptRails = railings.filter((rl) => {
      const m = lerp(rl.a, rl.b, 0.5);
      return !runMouths.some(({ p, w }) => len(sub(m, p)) < w * 0.9 + len(sub(rl.b, rl.a)) / 2);
    });
    return { label: lv.label, floorId: lv.floorId, z, ceilingZ, slabs, ceilings, walls: mergeCollinear(walls), railings: keptRails, rooms };
  });

  // Landing pads at run ends.
  const pads: SlabPoly[] = [];
  for (const r of runs) {
    const d = sub(r.b, r.a);
    const L = len(d) || 1;
    const u = { x: d.x / L, y: d.y / L };
    const nrm = { x: -u.y, y: u.x };
    const hw = r.width / 2;
    for (const [p, s] of [
      [r.a, -1],
      [r.b, 1],
    ] as const) {
      const far = { x: p.x + u.x * s * 1.4, y: p.y + u.y * s * 1.4 };
      pads.push({
        spaceId: `pad:${r.edgeId}:${s}`,
        rings: [[
          { x: p.x + nrm.x * hw, y: p.y + nrm.y * hw },
          { x: far.x + nrm.x * hw, y: far.y + nrm.y * hw },
          { x: far.x - nrm.x * hw, y: far.y - nrm.y * hw },
          { x: p.x - nrm.x * hw, y: p.y - nrm.y * hw },
        ]],
        z: p.z,
        fare: null,
        category: "pad",
      });
    }
  }

  // Tactile paving along links flagged brail_tile=2 (walk/ramp/gate only).
  const tactile: TactileLine[] = [];
  for (const e of bundle.edges) {
    if (e.attributes?.brail_tile !== 2) continue;
    if (e.mode === "stairs" || e.mode === "escalator" || e.mode === "elevator") continue;
    const pts = (e.geometry ?? []).map((g, i, arr) => ({ x: g.x, y: g.y, z: i === 0 ? zOf(e.from) : i === arr.length - 1 ? zOf(e.to) : zOf(e.from) }));
    if (pts.length >= 2) tactile.push({ pts });
  }

  // Gate lines.
  const gates: GateLine[] = bundle.edges
    .filter((e: Edge) => e.mode === "gate")
    .map((e) => {
      const A = nodeById.get(e.from)!.position;
      const B = nodeById.get(e.to)!.position;
      const d = sub(B, A);
      const L = len(d) || 1;
      return {
        edgeId: e.id,
        center: { ...lerp(A, B, 0.5), z: zOf(e.from) },
        dir: { x: d.x / L, y: d.y / L },
        width: widthFromClass(e.attributes?.width, "walk"),
      };
    });

  let min = { x: Infinity, y: Infinity };
  let max = { x: -Infinity, y: -Infinity };
  for (const lv of plan.levels)
    for (const o of lv.outline)
      for (const r of o)
        for (const p of r) {
          min = { x: Math.min(min.x, p.x), y: Math.min(min.y, p.y) };
          max = { x: Math.max(max.x, p.x), y: Math.max(max.y, p.y) };
        }

  // The verified graph is the truth for connectivity; the CAD plan is approximate. Wherever a
  // routable link passes through (or hugs) a plan wall at walking height, open that wall locally.
  const segs: { a: XY & { z: number }; b: XY & { z: number }; edgeId: string; halfWidth: number }[] = [];
  for (const e of bundle.edges) {
    if (e.mode === "elevator") continue;
    const pts = (e.geometry?.length ? e.geometry : [nodeById.get(e.from)!.position, nodeById.get(e.to)!.position]).map((p) => ({ x: p.x, y: p.y }));
    let total = 0;
    for (let i = 1; i < pts.length; i++) total += len(sub(pts[i]!, pts[i - 1]!));
    const za = zOf(e.from);
    const zb = zOf(e.to);
    let acc = 0;
    for (let i = 1; i < pts.length; i++) {
      const l = len(sub(pts[i]!, pts[i - 1]!));
      const z0 = za + (zb - za) * (total ? acc / total : 0);
      acc += l;
      const z1 = za + (zb - za) * (total ? acc / total : 1);
      const halfWidth = e.mode === "stairs" || e.mode === "escalator" ? widthFromClass(e.attributes?.width, e.mode) / 2 + 0.35 : 0.6;
      segs.push({ a: { ...pts[i - 1]!, z: z0 }, b: { ...pts[i]!, z: z1 }, edgeId: e.id, halfWidth });
    }
  }
  const CLEAR = 0.5;
  // Source walls contain thousands of samples. Reject distant links before the
  // closest-point calculation; the exact distance/height checks still decide.
  const boundedSegs = segs.map((s) => ({ ...s,
    minX: Math.min(s.a.x, s.b.x) - CLEAR, maxX: Math.max(s.a.x, s.b.x) + CLEAR,
    minY: Math.min(s.a.y, s.b.y) - CLEAR, maxY: Math.max(s.a.y, s.b.y) + CLEAR,
    minZ: Math.min(s.a.z, s.b.z), maxZ: Math.max(s.a.z, s.b.z),
  }));
  /** A verified link passes within CLEAR of p with walking height in [zLo, zHi]. */
  const clearAt = (p: XY, zLo: number, zHi: number, exceptEdge?: string) =>
    boundedSegs.some(({ a, b, edgeId, minX, maxX, minY, maxY, minZ, maxZ }) => {
      if (edgeId === exceptEdge || p.x < minX || p.x > maxX || p.y < minY || p.y > maxY || maxZ <= zLo || minZ >= zHi) return false;
      const ab = sub(b, a);
      const L2 = ab.x * ab.x + ab.y * ab.y;
      const t = L2 ? Math.max(0, Math.min(1, ((p.x - a.x) * ab.x + (p.y - a.y) * ab.y) / L2)) : 0;
      const q = lerp(a, b, t);
      if (len(sub(p, q)) >= CLEAR) return false;
      const zq = a.z + (b.z - a.z) * t;
      return zq > zLo && zq < zHi;
    });
  for (const lv of levels) {
    const out: WallSeg[] = [];
    for (const w of lv.walls) {
      // #1192: B3 concourse edge 104 of space 50087e69e33040668f2c117d073fab3c.
      // Walk e:a4ed9fc953984c52a914f0cbe73cd318 hugs this wall without crossing it:
      // its nearest approach is 0.435 m, clear of the 0.3 m walker. The generic
      // 0.5 m clearance cut otherwise deletes 1.10 m of enclosure at slice-09.
      const b3ConcourseWall = lv.floorId === "toei-nwd-m3" &&
        w.a.x === -55.51 && w.a.y === 158.39 && w.b.x === -53.21 && w.b.y === 152.76;
      if (w.kind === "trackside" || b3ConcourseWall) {
        out.push(w);
        continue;
      }
      const L = len(sub(w.b, w.a));
      const n = Math.max(1, Math.ceil(L / 0.1));
      let start: number | null = null;
      for (let k = 0; k <= n; k++) {
        // open locally wherever a verified link's walker would touch this wall: the band in which
        // resolveWalls blocks (feet ∈ [zMin − 1.7, zMax − 0.3]) plus 0.3 m for the body radius on a steep
        // flight. Rendering uses the same cut walls, so what you see is what blocks you.
        const closed = k < n && !clearAt(lerp(w.a, w.b, (k + 0.5) / n), lv.z - 2.0, w.zMax);
        if (closed && start === null) start = k;
        if (!closed && start !== null) {
          out.push({ ...w, a: lerp(w.a, w.b, start / n), b: lerp(w.a, w.b, k / n) });
          start = null;
        }
      }
    }
    lv.walls = mergeCollinear(out);
  }

  const runWalls: WallSeg[] = [];
  for (const r of runs) for (const w of runWallPieces(r)) {
    // open where another verified link's walker body (feet .. +1.7 m) would intersect this piece
    if ([0.1, 0.5, 0.9].some((f) => clearAt(lerp(w.a, w.b, f), w.zMin - 1.7, w.zMax, r.edgeId))) continue;
    runWalls.push(w);
  }

  // Strips extend 0.5 m past their ends to fill corners, except into a run mouth (the extension
  // would float over a steep stair and leave a cliff at its tip).
  const runEnds = new Set(bundle.edges.filter((e) => (e.mode === "stairs" || e.mode === "escalator") && Math.abs(zOf(e.to) - zOf(e.from)) >= 0.2).flatMap((e) => [e.from, e.to]));
  const linkStrips: SlabPoly[] = [];
  for (const e of bundle.edges) {
    if (e.mode === "elevator") continue;
    const za = zOf(e.from);
    if (Math.abs(zOf(e.to) - za) > 0.05) continue;
    const pts = (e.geometry?.length ? e.geometry : [nodeById.get(e.from)!.position, nodeById.get(e.to)!.position]).map((p) => ({ x: p.x, y: p.y }));
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1]!;
      const b = pts[i]!;
      const dd = sub(b, a);
      const l = len(dd);
      if (l < 0.05) continue;
      const u = { x: dd.x / l, y: dd.y / l };
      // A generic 2.8 m passage sleeve where CAD and the graph do not quite meet. These
      // strips are shared by the renderer, WalkWorld and the shared explorer's ground proxies.
      const h = za < -0.5 ? 1.4 : 0.5;
      const n = { x: -u.y * h, y: u.x * h };
      const ha = i === 1 && runEnds.has(e.from) ? 0 : h;
      const hb = i === pts.length - 1 && runEnds.has(e.to) ? 0 : h;
      const a2 = { x: a.x - u.x * ha, y: a.y - u.y * ha };
      const b2 = { x: b.x + u.x * hb, y: b.y + u.y * hb };
      linkStrips.push({ spaceId: `link:${e.id}:${i}`, rings: [[{ x: a2.x + n.x, y: a2.y + n.y }, { x: b2.x + n.x, y: b2.y + n.y }, { x: b2.x - n.x, y: b2.y - n.y }, { x: a2.x - n.x, y: a2.y - n.y }, { x: a2.x + n.x, y: a2.y + n.y }]], z: za, fare: null, category: "link" });
    }
  }

  const streetPads: SlabPoly[] = bundle.nodes
    .filter((n) => n.inOut === "outside" && zOf(n.id) > -0.5)
    .map((n) => {
      const { x, y } = n.position;
      const h = STREET_PAD / 2;
      return { spaceId: `street:${n.id}`, rings: [[{ x: x - h, y: y - h }, { x: x + h, y: y - h }, { x: x + h, y: y + h }, { x: x - h, y: y + h }, { x: x - h, y: y - h }]], z: zOf(n.id), fare: null, category: "street" };
    });

  const elevatorPassages = bundle.edges.filter((e) => e.mode === "elevator").map((e) => ({ a: { ...nodeById.get(e.from)!.position, z: zOf(e.from) }, b: { ...nodeById.get(e.to)!.position, z: zOf(e.to) } }));
  const liftCuts = elevatorPassages.filter((p) => Math.abs(p.a.z - p.b.z) > 0.05).map((p) => ({ ...p, halfWidth: 0.6, extend: 0.05 }));
  // Landing links can sit under another level too: cut their full passage band, even
  // when neither adjoining run ends at the slab elevation (e.g. a street switchback).
  const cutWalkingSlabs = (slabs: SlabPoly[]) => cutStairwells(slabs, runs).flatMap((s) => clearSoffit(s, [...segs.filter((s) => Math.abs(s.a.z - s.b.z) < 0.05), ...liftCuts], 0.25));
  for (const lv of levels) lv.slabs = cutWalkingSlabs(lv.slabs);
  const cutPads = cutWalkingSlabs(pads);
  const cutStreet = cutWalkingSlabs(streetPads);
  const layout: Layout = { levels, cornerFills: [], runs, tactile, gates, pads: cutPads, streetPads: cutStreet, linkStrips: cutWalkingSlabs(linkStrips), runWalls, soffits: [], shaftFinishes: [], shaftFascias: [], nodeZ, bounds: { min, max } };
  const elevatorLandings = bundle.nodes.filter((n) => n.kind === "elevator" && zOf(n.id) < -0.5).map((n) => ({ ...n.position, z: zOf(n.id) }));
  finishUnderground(layout, plan, [...segs, ...elevatorPassages], elevatorLandings, elevatorPassages, options.pitchedCeilings);
  return layout;
}

type Passage = { a: XYZ; b: XYZ; halfWidth?: number; extend?: number };
// Micrometre snapping prevents nearly coincident generated boundaries from defeating the
// polygon sweep, while retaining far more precision than either source data or walker needs.
const clipPoly = (rings: XY[][]): ClipPolygon => rings.map((ring) => ring.map((p) => [Math.round(p.x * 1e6) / 1e6, Math.round(p.y * 1e6) / 1e6]));
// Construction output uses millimetres (source XY is centimetres). This removes nearly
// coincident boolean slivers before downstream street buffers and mesh triangulation.
const xyRings = (p: ClipPolygon): XY[][] => p.map((ring) => ring.map(([x, y]) => ({ x: Math.round(x! * 1e3) / 1e3, y: Math.round(y! * 1e3) / 1e3 })));

function passageRing(a: XY, b: XY, half: number, extend = 0): XY[] {
  const d = sub(b, a);
  if (len(d) < 1e-8) return [{ x: a.x - half, y: a.y - half }, { x: a.x + half, y: a.y - half }, { x: a.x + half, y: a.y + half }, { x: a.x - half, y: a.y + half }, { x: a.x - half, y: a.y - half }];
  const L = len(d);
  const u = { x: d.x / L, y: d.y / L }, n = { x: -u.y * half, y: u.x * half };
  const p = { x: a.x - u.x * extend, y: a.y - u.y * extend };
  const q = { x: b.x + u.x * extend, y: b.y + u.y * extend };
  return [{ x: p.x + n.x, y: p.y + n.y }, { x: q.x + n.x, y: q.y + n.y }, { x: q.x - n.x, y: q.y - n.y }, { x: p.x - n.x, y: p.y - n.y }, { x: p.x + n.x, y: p.y + n.y }];
}

/** Portion of [0,1] where a linearly varying value lies in [lo,hi]. */
function parameterBand(a: number, b: number, lo: number, hi: number): [number, number] | null {
  if (Math.abs(b - a) < 1e-9) return a >= lo && a <= hi ? [0, 1] : null;
  const x = (lo - a) / (b - a), y = (hi - a) / (b - a);
  const start = Math.max(0, Math.min(x, y)), end = Math.min(1, Math.max(x, y));
  return end > start ? [start, end] : null;
}

/**
 * Carve the entire walker envelope, not just the centreline, out of a new underside.
 * The affine height difference gives exact cut extents even on very long/steep shafts.
 * 2.4 m reserves room for the 2.1 m head band plus recessed light housings.
 */
export function clearSoffit<T extends SlabPoly & { origin?: XY; slope?: XY }>(s: T, passages: Passage[], minClearance = 0.025, maxClearance = 2.4): T[] {
  const cuts: ClipPolygon[] = [];
  const points = s.rings.flat();
  const minX = Math.min(...points.map((p) => p.x)), maxX = Math.max(...points.map((p) => p.x));
  const minY = Math.min(...points.map((p) => p.y)), maxY = Math.max(...points.map((p) => p.y));
  for (const { a, b, halfWidth = 0.6, extend = 0.6 } of passages) {
    const reach = halfWidth + 0.6;
    if (Math.max(a.x, b.x) + reach < minX || Math.min(a.x, b.x) - reach > maxX || Math.max(a.y, b.y) + reach < minY || Math.min(a.y, b.y) - reach > maxY) continue;
    // Account for transverse roof pitch across the walker's radius as well.
    const pitch = stableHypot(s.slope?.x ?? 0, s.slope?.y ?? 0);
    const safeBand = parameterBand(soffitHeight(s, a) - a.z, soffitHeight(s, b) - b.z, minClearance - pitch * 0.35, maxClearance + pitch * 0.35);
    if (!safeBand) continue;
    cuts.push(clipPoly([passageRing(lerp(a, b, safeBand[0]), lerp(a, b, safeBand[1]), halfWidth, extend)]));
  }
  if (!cuts.length) return [s];
  return polygonClipping.difference(clipPoly(s.rings), ...cuts).map((poly, i) => ({ ...s, spaceId: `${s.spaceId}:clear${i}`, rings: xyRings(poly) }));
}

/**
 * Generic procedural enclosure of the source-backed spaces. Nothing changes the routing graph.
 * Flat roofs cover the complete source outline and graph sleeves; pitched roofs cover runs.
 * New vertical panels are in lv.walls so both consumers use the same physical enclosure.
 */
function finishUnderground(layout: Layout, plan: Plan, passages: Passage[], elevatorLandings: XYZ[], elevatorPassages: Passage[], pitchedCeilings = true) {
  const cross = (a: XY, b: XY) => a.x * b.y - a.y * b.x;
  // Finish exit shafts against the 180 mm street slab underside, rather than
  // stopping 330 mm below it. This remains below the surface canopy and its walls.
  const streetUnderside = -0.18;
  const streetSurface = streetUnderside + 0.18;
  const landingClearance = 3.2;
  const underground = layout.levels.filter((lv) => lv.z < -0.5);
  const levelAt = (z: number) => underground.reduce((a, b) => Math.abs(a.z - z) < Math.abs(b.z - z) ? a : b);
  const union = (polys: XY[][][]) => polys.length ? polygonClipping.union(clipPoly(polys[0]!), ...polys.slice(1).map(clipPoly)).map(xyRings) : [];
  const addRoof = (s: Soffit) => layout.soffits.push(...clearSoffit(s, passages));
  // Only visible sheets use the full rendered flat-link sleeve. The original passages
  // still determine floors, physical caps and walls, including run-underside finishes.
  const finishPassages = passages.map((p) => p.halfWidth === 0.6 && Math.abs(p.a.z - p.b.z) < 0.05 ? { ...p, halfWidth: 1.4 } : p);
  const addFinish = (s: Soffit) => {
    for (const panel of cropUndergroundRoof(s, streetUnderside)) {
      layout.shaftFinishes.push(...clearSoffit(panel, finishPassages, 0.025, s.kind === "slab" ? 2.1 : 2.4));
    }
  };
  const shaftVoids: { rings: XY[][]; bottom: (p: XY) => number; top: (p: XY) => number; ceilingTop: (p: XY) => number }[] = [];

  // Generic landing/back-of-house envelope around the very small source elevator footprints.
  // The CAD outline stops at the lift wall; a following camera otherwise sees the entire
  // station floating outside that wall. These 6 m sleeves are deliberate visual fill, shared
  // with ground/collision, and do not introduce any graph connection or facility claim.
  for (const z of new Set(elevatorLandings.map((p) => p.z))) {
    const envelopes = union(elevatorLandings.filter((p) => p.z === z).map((p) => [passageRing(p, p, 3)]));
    for (const [i, rings] of envelopes.entries()) {
      const pad: SlabPoly = { spaceId: `elevator-envelope:${z}:${i}`, rings, z, fare: null, category: "pad" };
      layout.pads.push(...cutStairwells([pad], layout.runs).flatMap((s) => clearSoffit(s, elevatorPassages.filter((p) => Math.abs(p.a.z - p.b.z) > 0.05).map((p) => ({ ...p, halfWidth: 0.6, extend: 0.05 })), 0.25)));
    }
  }

  const boundedPassages = passages.map((s) => {
    // Intermediate landings have their own enclosure below. Open its full height
    // at a flat connection, rather than leaving a synthetic header across the join.
    const clearance = Math.abs(s.a.z - s.b.z) < 0.05 && s.a.z < -0.5 &&
      !underground.some((lv) => Math.abs(lv.z - s.a.z) < 0.1) ? landingClearance : 2.45;
    return { ...s, clearance,
      minX: Math.min(s.a.x, s.b.x) - 0.65, maxX: Math.max(s.a.x, s.b.x) + 0.65,
      minY: Math.min(s.a.y, s.b.y) - 0.65, maxY: Math.max(s.a.y, s.b.y) + 0.65,
      minZ: Math.min(s.a.z, s.b.z) - 0.6, maxZ: Math.max(s.a.z, s.b.z) + clearance,
    };
  });

  // Floor heights where a passage runs through a wall piece; none when it passes by.
  const floorsThrough = (p: XY, q: XY, s: Passage): number[] => {
    const d = sub(s.b, s.a), l2 = d.x * d.x + d.y * d.y || 1;
    const zs: number[] = [];
    for (const f of [0, 0.5, 1]) {
      const v = lerp(p, q, f);
      const t = Math.max(0, Math.min(1, ((v.x - s.a.x) * d.x + (v.y - s.a.y) * d.y) / l2));
      if (len(sub(v, lerp(s.a, s.b, t))) < 0.65) zs.push(s.a.z + (s.b.z - s.a.z) * t);
    }
    if (zs.length && len(d) < 1e-8) zs.push(s.b.z); // elevator travel is a vertical opening
    return zs;
  };
  const pieceKey = (p: XY) => `${p.x},${p.y}`;
  // One opening in a landing's enclosure has one lintel, however many passages and wall pieces meet in it (#2378).
  // A flat link opens the wall to its full height. Where it reaches only part of an opening, the flights set the
  // lintel instead: the head height over the highest tread there, across the whole width. A lintel that a shaft's
  // volume would cut into pieces is left out, below, and its opening is full height too.
  type Lintel = { z: number };
  const lintelOf = new Map<WallSeg, Lintel>();
  const landingLintels = (rings: XY[][], z: number) => {
    const lintels = new Map<string, Lintel>();
    for (const ring of rings) {
      const pieces = ring.flatMap((a, i) => {
        const b = ring[(i + 1) % ring.length]!, count = Math.max(1, Math.ceil(len(sub(b, a)) / WALL_PIECE));
        if (len(sub(b, a)) <= 0.01) return [];
        return Array.from({ length: count }, (_, k) => {
          const p = lerp(a, b, k / count), q = lerp(a, b, (k + 1) / count);
          const through = passages.map((s) => ({ s, floors: floorsThrough(p, q, s) }))
            .filter(({ floors }) => floors.length && Math.min(...floors) - 0.6 < z + 1 && Math.max(...floors) + 2.45 > z + 1);
          return { key: pieceKey(p), flat: through.some(({ s }) => Math.abs(s.a.z - s.b.z) < 0.05), top: Math.max(...through.map(({ floors }) => Math.max(...floors) + 2.45)) };
        });
      });
      const start = pieces.findIndex((piece) => piece.top === -Infinity) + 1;
      let opening: typeof pieces = [];
      for (const piece of [...pieces.slice(start), ...pieces.slice(0, start)]) {
        if (piece.top !== -Infinity) { opening.push(piece); continue; }
        if (opening.some((o) => !o.flat)) {
          const lintel = { z: Math.max(...opening.map((o) => o.top)) };
          for (const o of opening) lintels.set(o.key, lintel);
        }
        opening = [];
      }
    }
    return lintels;
  };

  // Split only new walls; preserve all existing source wall/railing openings. Each kept piece
  // has the same conservative z band in collision and the rendered trapezoid fits inside it.
  // A passage inside the same shaft, parallel to a face, is part of the enclosed
  // volume and must not open a doorway through its own wall.
  const addWall = (lv: LevelLayout, a: XY, b: XY, bottom: (p: XY) => number, top: (p: XY) => number, finish: "shaft" | "fascia", skipExisting = false, cap: (p: XY) => number = () => streetUnderside, inside?: (p: XY) => boolean, surface = bottom, lintels?: Map<string, Lintel>, headroom = 0) => {
    const count = Math.max(1, Math.ceil(len(sub(b, a)) / WALL_PIECE));
    const minX = Math.min(a.x, b.x), maxX = Math.max(a.x, b.x), minY = Math.min(a.y, b.y), maxY = Math.max(a.y, b.y);
    const wallMinZ = Math.min(bottom(a), bottom(b)), wallMaxZ = Math.min(Math.max(cap(a), cap(b)), Math.max(top(a), top(b)));
    const nearbyPassages = boundedPassages.filter((s) => s.maxX >= minX && s.minX <= maxX && s.maxY >= minY && s.minY <= maxY && s.maxZ > wallMinZ && s.minZ < wallMaxZ);
    const existing = skipExisting ? lv.walls.filter((w) => w.finish !== "fascia" &&
      Math.max(w.a.x, w.b.x) + 0.12 >= minX && Math.min(w.a.x, w.b.x) - 0.12 <= maxX &&
      Math.max(w.a.y, w.b.y) + 0.12 >= minY && Math.min(w.a.y, w.b.y) - 0.12 <= maxY) : [];
    for (let i = 0; i < count; i++) {
      const p = lerp(a, b, i / count), q = lerp(a, b, (i + 1) / count), mid = lerp(p, q, 0.5);
      const minZ = Math.min(bottom(p), bottom(q)), maxZ = Math.min(Math.max(cap(p), cap(q)), Math.max(top(p), top(q)));
      if (maxZ <= minZ + 0.015) continue;
      const carveBands = (corners: boolean): [number, number][] => {
        let bands: [number, number][] = [[minZ, maxZ]];
        if (skipExisting) for (const w of existing) {
          if (w.finish === "fascia") continue;
          const d = sub(w.b, w.a), l2 = d.x * d.x + d.y * d.y || 1;
          const raw = ((mid.x - w.a.x) * d.x + (mid.y - w.a.y) * d.y) / l2;
          const t = Math.max(0, Math.min(1, raw));
          if (len(sub(mid, lerp(w.a, w.b, t))) >= 0.12) continue;
          if (w.kind === "trackside") {
            bands = [];
            break;
          }
          const piece = sub(q, p);
          if (corners && (raw <= 0 || raw >= 1) && Math.abs(piece.x * d.x + piece.y * d.y) < Math.cos(20 * Math.PI / 180) * len(piece) * len(d)) continue;
          bands = bands.flatMap(([lo, hi]): [number, number][] => hi <= w.zMin || lo >= w.zMax
            ? [[lo, hi]]
            : [[lo, Math.min(hi, w.zMin)], [Math.max(lo, w.zMax), hi]].filter(([x, y]) => y! - x! > 0.015) as [number, number][]);
          if (!bands.length) break;
        }
        if (!bands.length) return bands;
        for (const s of nearbyPassages) {
          if (s.maxX < Math.min(p.x, q.x) || s.minX > Math.max(p.x, q.x) || s.maxY < Math.min(p.y, q.y) || s.minY > Math.max(p.y, q.y) || s.maxZ <= minZ || s.minZ >= maxZ) continue;
          if (inside && inside(s.a) && inside(s.b)) {
            const w = sub(q, p);
            const sa = w.x * (s.a.y - p.y) - w.y * (s.a.x - p.x);
            const sb = w.x * (s.b.y - p.y) - w.y * (s.b.x - p.x);
            // A passage endpoint on the wall line still opens a doorway at that end; a
            // vertical opening has no side at all.
            const vertical = stableHypot(s.b.x - s.a.x, s.b.y - s.a.y) < 1e-6;
            if (!(vertical || Math.abs(sa) < 1e-6 || Math.abs(sb) < 1e-6 || (sa < 0) !== (sb < 0))) continue;
          }
          const zs = floorsThrough(p, q, s);
          if (!zs.length) continue;
          const lintel = lintels?.get(pieceKey(p))?.z;
          const lo = Math.min(...zs) - 0.6, hi = lintel !== undefined && Math.max(...zs) + 2.45 <= lintel ? lintel : Math.max(...zs) + Math.max(s.clearance, headroom);
          bands = bands.flatMap(([a, b]): [number, number][] => b <= lo || a >= hi ? [[a, b]] : [[a, Math.min(b, lo)], [Math.max(a, hi), b]].filter(([x, y]) => y! - x! > 0.015) as [number, number][]);
        }
        return bands;
      };
      const bands = carveBands(false);
      let extra = carveBands(true);
      for (const [lo, hi] of bands) {
        extra = extra.flatMap(([a, b]): [number, number][] => b <= lo || a >= hi ? [[a, b]] : [[a, Math.min(b, lo)], [Math.max(a, hi), b]].filter(([x, y]) => y! - x! > 0.015) as [number, number][]);
      }
      const surfaceA = surface(p), surfaceB = surface(q);
      // Legacy structural datums lower pitched finishes by 180 mm; flat end walls do not.
      const offset = surface === bottom && finish === "shaft" && Math.abs(surfaceA - surfaceB) > 1e-5 ? 0.18 : 0;
      for (const [lo, hi] of extra) {
        const profile = { bottomA: Math.max(lo, bottom(p)), bottomB: Math.max(lo, bottom(q)), topA: Math.min(hi, top(p)), topB: Math.min(hi, top(q)) };
        if (profile.topA <= profile.bottomA || profile.topB <= profile.bottomB) continue;
        layout.cornerFills.push({ a: p, b: q, zMin: lo, zMax: hi, side: 1, kind: "wall", finish, profile, surfaceBase: { a: surfaceA - offset, b: surfaceB - offset }, level: lv.label });
      }
      for (const [lo, hi] of bands) {
        const profile = { bottomA: Math.max(lo, bottom(p)), bottomB: Math.max(lo, bottom(q)), topA: Math.min(hi, top(p)), topB: Math.min(hi, top(q)) };
        if (profile.topA <= profile.bottomA || profile.topB <= profile.bottomB) continue;
        const previous = lv.walls.at(-1);
        // Rejoin flat uninterrupted panels after carving. Keep pitched pieces' local height
        // bands intact because the shared explorer consumes those conservative bands too.
        const pp = previous?.profile;
        if (previous?.finish === finish && pp && len(sub(previous.b, p)) < 1e-6 && Math.abs(previous.zMin - lo) < 1e-6 && Math.abs(previous.zMax - hi) < 1e-6 && Math.abs(pp.bottomA - pp.bottomB) < 1e-6 && Math.abs(pp.topA - pp.topB) < 1e-6 && Math.abs(profile.bottomA - profile.bottomB) < 1e-6 && Math.abs(profile.topA - profile.topB) < 1e-6) {
          const d = sub(previous.b, previous.a), e = sub(q, p);
          if (Math.abs(d.x * e.y - d.y * e.x) < 1e-8 && d.x * e.x + d.y * e.y > 0) {
            previous.b = q;
            previous.profile = { ...pp, bottomB: profile.bottomB, topB: profile.topB };
            continue;
          }
        }
        const wall: WallSeg = { a: p, b: q, zMin: lo, zMax: hi, side: 1, kind: "wall", finish, profile, surfaceBase: { a: surfaceA - offset, b: surfaceB - offset } };
        lv.walls.push(wall);
        const lintel = lintels?.get(pieceKey(p));
        if (lintel && lo === lintel.z) lintelOf.set(wall, lintel);
        // Preserve the original sequential overlap behavior for later pieces.
        if (skipExisting) existing.push(wall);
      }
    }
  };
  const enclose = (lv: LevelLayout, rings: XY[][], bottom: (p: XY) => number, top: (p: XY) => number, finish: "shaft" | "fascia", skipExisting = false, cap?: (p: XY) => number, inside?: (p: XY) => boolean, surface = bottom, hallFace?: (a: XY, b: XY) => boolean, lintels?: Map<string, Lintel>, headroom?: number) => {
    for (const ring of rings) for (let i = 0; i < ring.length; i++) {
      const a = ring[i]!, b = ring[(i + 1) % ring.length]!;
      if (len(sub(b, a)) <= 0.01) continue;
      if (hallFace?.(a, b)) {
        addWall(lv, a, b, (p) => Math.min(bottom(p), lv.z - 0.2), (p) => Math.max(top(p), lv.ceilingZ),
          finish, skipExisting, cap, inside, () => lv.z);
      } else {
        addWall(lv, a, b, bottom, top, finish, skipExisting, cap, inside, surface, lintels, headroom);
      }
    }
  };

  for (const lv of underground) {
    const source = plan.levels.find((p) => p.floorId === lv.floorId)!;
    const extras = [...layout.pads, ...layout.linkStrips].filter((p) => Math.abs(p.z - lv.z) < 0.1);
    const envelope = union([...source.outline, ...extras.map((p) => p.rings)]);
    lv.ceilings = envelope.flatMap((rings, i) => clearSoffit({ spaceId: `ceiling:${lv.floorId}:${i}`, rings, z: lv.ceilingZ, fare: null, category: "ceiling" }, passages));
    for (const rings of envelope) enclose(lv, rings, () => lv.z - 0.2, () => lv.ceilingZ, "shaft", true, undefined, undefined, () => lv.z);
  }

  // The symbolic model spreads switchback landings across non-source elevations. They need
  // their own short ceiling/wall sleeves, otherwise the source-level ceilings miss them.
  const landingZ = [...new Set([...layout.pads, ...layout.linkStrips].map((p) => p.z))].filter((z) => z < -0.5 && !underground.some((lv) => Math.abs(lv.z - z) < 0.1));
  for (const z of landingZ) {
    const lv = levelAt(z);
    const roofZ = Math.min(z + landingClearance, streetUnderside);
    const envelope = union([...layout.pads, ...layout.linkStrips].filter((p) => Math.abs(p.z - z) < 0.1).map((p) => p.rings));
    for (const [i, rings] of envelope.entries()) {
      addRoof({ spaceId: `landing-roof:${z}:${i}`, floorId: lv.floorId, kind: "landing", rings, z: roofZ, fare: null, category: "ceiling" });
      enclose(lv, rings, () => z - 0.18, () => roofZ, "shaft", false, undefined, undefined, undefined, undefined, landingLintels(rings, z));
    }
  }

  // Parallel lanes and near-collinear serial flights form one continuous shaft. In particular,
  // enclosing every stair flight separately creates crossing walls at the shared landing.
  const shaftHulls: Soffit[] = [];
  const shaftEndFaces: Layout["shaftFascias"] = [];
  const pitchedRoofs: Soffit[] = [];
  const streetPitchedRoofs = new Set<Soffit>();
  const shaftRoofCuts: { prefix: string; rings: XY[][] }[] = [];
  const ends = (r: Run) => r.a.z < r.b.z ? [r.a, r.b] as const : [r.b, r.a] as const;
  // Which shaft (index, highest endpoint) left each void and end face. Only the stacked-landing trim
  // below reads this; no shaft geometry depends on it.
  const voidShaft = new Map<(typeof shaftVoids)[number], { si: number; high: number }>();
  const faceShaft = new Map<Layout["shaftFascias"][number], number>();
  const wallShaft = new Map<WallSeg, number>();
  const shafts = stairShaftGroups(layout.runs);
  for (const [si, group] of shafts.entries()) {
    const firstVoid = shaftVoids.length, firstFace = shaftEndFaces.length;
    const [lo, hi] = ends(group[0]!);
    const d = sub(hi, lo), l2 = d.x * d.x + d.y * d.y;
    const slope = { x: d.x * (hi.z - lo.z) / l2, y: d.y * (hi.z - lo.z) / l2 };
    const base = (p: XY) => lo.z + slope.x * (p.x - lo.x) + slope.y * (p.y - lo.y);
    // Follow cameras can sit above the nominal 3 m stair cover near level-change mouths.
    // Give stairs a slightly taller shared hall envelope; escalator clearances stay at 3 m.
    const roofClearance = group[0]!.mode === "stairs" ? 4.5 : 3.0;
    const wallMargin = group[0]!.mode === "stairs" ? 1.8 : 0.35;
    const collarClearance = roofClearance + 0.4;
    const offsets = group.flatMap((r) => [r.a.z - base(r.a), r.b.z - base(r.b)]);
    const rise = Math.max(...offsets) + roofClearance;
    // Flat intermediate landings lower a later flight relative to the continued pitch.
    // Carry the common side plane below every flight instead of exposing a diagonal slit.
    const bottom = (p: XY) => base(p) + Math.min(...offsets) - 0.3;
    // A landing closer to the street than a head band cannot carry a wall cap at the
    // street underside: a person standing there already reaches above it, so every
    // closure at -0.18 is cut away as a walk void. Such a shaft (and only such a
    // shaft) carries its shell up to its roof, capped at the street floor top.
    const capToRoof = group.some((r) => [r.a, r.b].some((p) => Math.abs(p.z) > 0.1 && streetUnderside - p.z < 2.1));
    const lv = levelAt(lo.z), firstWall = lv.walls.length;
    const u = { x: d.x / Math.sqrt(l2), y: d.y / Math.sqrt(l2) }, n = { x: -u.y, y: u.x };
    const along = (p: XY) => (p.x - lo.x) * u.x + (p.y - lo.y) * u.y;
    const across = (p: XY) => (p.x - lo.x) * n.x + (p.y - lo.y) * n.y;
    const corners = group.flatMap((r) => [r.a, r.b].flatMap((p) => [across(p) - r.width / 2 - wallMargin, across(p) + r.width / 2 + wallMargin]));
    const stations = group.flatMap((r) => [r.a, r.b].map(along));
    const minS = Math.min(...stations) - HULL_OVERHANG, maxS = Math.max(...stations) + HULL_OVERHANG;
    const collarHalfLength = COLLAR_HALF_LENGTH;
    const minN = Math.min(...corners), maxN = Math.max(...corners);
    const at = (s: number, c: number): XY => ({ x: lo.x + u.x * s + n.x * c, y: lo.y + u.y * s + n.y * c });
    // Exit 1's generic stair shoulder projects into the B1 concourse. Its CAD
    // partition (B019) bounds the shaft on this side and carries the level stripe.
    const exit1 = group.some((r) => r.edgeId === "e:03bd24ff9bc0412b92016f57625f0ba5");
    // The B3 foot of these escalators opens higher, so its header clears the Exit row of sign 453ea111 from the
    // platform side (#1976). Opening heights are construction defaults, not a survey.
    const signMouth = group.some((r) => r.edgeId === "e:2692fe08625f4a3f92d69a1380a58ccd");
    const partition = exit1 ? plan.levels.find((l) => l.floorId === lv.floorId)!.spaces
      .find((s) => s.id === "7bb4b421d5e74e26ba168e239c06c8e9")!.rings[0]! : null;
    const hallDirection = partition && sub(partition[1]!, partition[0]!);
    const hallNormal = hallDirection && { x: -hallDirection.y / len(hallDirection), y: hallDirection.x / len(hallDirection) };
    const hallSide = hallNormal && ((p: XY) => (p.x - partition![0]!.x) * hallNormal.x + (p.y - partition![0]!.y) * hallNormal.y);
    const hallFace = hallSide ? (a: XY, b: XY) => Math.abs(hallSide(a)) < 1e-6 && Math.abs(hallSide(b)) < 1e-6 : undefined;
    const fitShell = (rings: XY[][]) => hallSide && hallNormal ? affineMask(rings, hallSide).map((poly) => poly.map((ring) => ring.map((p) => {
      // Polygon clipping snaps to millimetres. Put the cut edge back on the CAD wall plane.
      const distance = hallSide(p);
      return Math.abs(distance) < 0.001 ? { x: p.x - distance * hallNormal.x, y: p.y - distance * hallNormal.y } : p;
    }))) : [rings];
    const nearEnd = (s: number) => {
      const p = at(s, minN);
      if (!hallSide || hallSide(p) >= 0) return p;
      return lerp(p, at(s, maxN), hallSide(p) / (hallSide(p) - hallSide(at(s, maxN))));
    };
    // One hull spans intermediate landings and parallel lanes without interior walls.
    const envelope = fitShell([[at(minS, minN), at(maxS, minN), at(maxS, maxN), at(minS, maxN), at(minS, minN)]]);
    const parallel = escalatorWallSurface(group);
    const wallSurface = parallel?.surface ?? (group[0]!.mode === "stairs" ? bottom : base);
    if (pitchedCeilings && parallel) {
      // The maximum endpoint offset bounds every affine flight roof, including
      // transverse pitch differences. Never lower any existing flight ceiling.
      const roofRise = 3 + Math.max(...group.flatMap((r) => {
        const rd = sub(r.b, r.a), length = len(rd);
        return [r.a, r.b].flatMap((p) => [-1, 1].map((side) => p.z - base({
          x: p.x - rd.y / length * r.width / 2 * side, y: p.y + rd.x / length * r.width / 2 * side })));
      }));
      const roof: Soffit = { spaceId: `pitched-shaft:${si}`, floorId: lv.floorId, kind: "shaft", clearance: 3,
        rings: envelope[0]!, origin: lo, slope, z: lo.z + roofRise, fare: null, category: "ceiling" };
      pitchedRoofs.push(roof);
      if (group.some((r) => Math.max(r.a.z, r.b.z) >= -0.01)) streetPitchedRoofs.add(roof);
    }
    // The hull remains the physical enclosure. Its visible inclined sheets belong
    // to individual flights only, with no endpoint extension or shared pitch.
    const strips = group.map((r) => [passageRing(r.a, r.b, r.width / 2)]);
    for (const [ri, r] of group.entries()) {
      const dx = r.b.x - r.a.x, dy = r.b.y - r.a.y, length2 = dx * dx + dy * dy;
      const flightSlope = { x: dx * (r.b.z - r.a.z) / length2, y: dy * (r.b.z - r.a.z) / length2 };
      for (const kind of ["roof", "invert"] as const) {
        addFinish({ spaceId: `shaft-${kind}:${si}:flight:${ri}`, floorId: lv.floorId,
          kind: kind === "roof" ? "shaft" : "slab", clearance: kind === "roof" ? roofClearance : undefined,
          rings: strips[ri]!, origin: r.a, slope: flightSlope, z: r.a.z + (kind === "roof" ? roofClearance : -0.3), fare: null, category: "ceiling" });
      }
    }
    // Landings, lateral shoulders and end overhangs take the nearest adjoining
    // endpoint's flat plane. Equal-height serial mouths therefore share one datum.
    const shoulders = polygonClipping.difference(clipPoly(envelope[0]!), ...strips.map(clipPoly)).map(xyRings);
    const mouths = [...new Map(group.flatMap((r) => [r.a, r.b]).map((p) => [`${p.x},${p.y}`, p])).values()];
    for (const [mi, mouth] of mouths.entries()) {
      let panels = shoulders;
      for (const other of mouths) {
        if (mouth === other) continue;
        panels = panels.flatMap((rings) => affineMask(rings, (p) =>
          (p.x - other.x) ** 2 + (p.y - other.y) ** 2 - (p.x - mouth.x) ** 2 - (p.y - mouth.y) ** 2));
      }
      const ceilingZ = Math.min(layout.levels.find((level) => Math.abs(level.z - mouth.z) < 0.1)?.ceilingZ ?? mouth.z + 3.2, streetUnderside);
      for (const [pi, rings] of panels.entries()) for (const kind of ["roof", "invert"] as const) {
        const z = kind === "roof" ? ceilingZ : mouth.z - 0.18;
        addFinish({ spaceId: `shaft-${kind}:${si}:landing:${mi}:${pi}`, floorId: lv.floorId,
          kind: kind === "roof" ? "landing" : "slab", clearance: kind === "roof" ? ceilingZ - mouth.z : undefined,
          rings, z, fare: null, category: "ceiling" });
        // Structural shoulder covers close the volume above/below a finish
        // opened by a crossing flight. They stop at the flight endpoints and
        // leave serial flat landings on their own datum.
        const coverHeights = kind === "roof"
          ? [Math.min(Math.max(...mouths.map((p) => layout.levels.find((level) => Math.abs(level.z - p.z) < 0.1)?.ceilingZ ?? p.z + 3.2)), streetUnderside)]
          : [Math.min(...mouths.map((p) => p.z)) - 0.18, Math.max(...mouths.map((p) => p.z)) - 0.18];
        let covers = affineMask(rings, (p) => along(p) - Math.min(...stations))
          .flatMap((r) => affineMask(r, (p) => Math.max(...stations) - along(p)));
        for (const p of finishPassages.filter(({ a, b }) => Math.abs(a.z - b.z) < 0.05
          && mouths.some((m) => len(sub(m, a)) < 0.01) && mouths.some((m) => len(sub(m, b)) < 0.01))) {
          covers = covers.flatMap((r) => polygonClipping.difference(clipPoly(r), clipPoly([passageRing(p.a, p.b, p.halfWidth ?? 1.4)])).map(xyRings));
        }
        for (const [zi, coverZ] of coverHeights.entries()) {
          if (Math.abs(coverZ - z) < 0.01) continue;
          for (const [ci, coverRings] of covers.entries()) {
            const cover: Soffit = { spaceId: `shaft-${kind}:${si}:landing:${mi}:${pi}:cover:${zi}:${ci}`, floorId: lv.floorId,
              kind: "slab", rings: coverRings, z: coverZ, fare: null, category: "ceiling" };
            layout.shaftFinishes.push(...clearSoffit(cover, finishPassages, 0.025, kind === "roof" ? 2.4 : 2.1));
          }
        }
      }
    }
    for (const [i, rings] of envelope.entries()) {
      // Surface exits hand off at the street slab underside; the canopy stays above it.
      const roof: Soffit = { spaceId: `shaft-roof:${si}:${i}`, floorId: lv.floorId, kind: "shaft", clearance: rise, rings, origin: lo, slope, z: lo.z + rise, fare: null, category: "ceiling" };
      shaftHulls.push(roof);
      const cropped = cropUndergroundRoof(roof, streetUnderside);
      // A tall shaft cover reaches street before the walking head band does. Continue
      // it as a flat soffit at the surface handoff height, without exposing a roof gap.
      // Retain the shoulder roof beside the opening even where the run's head band
      // reaches street. clearSoffit cuts the actual swept run footprint out of this
      // sheet; clipping the entire shaft width by pitch leaves two black side slots.
      const transitions = affineMask(rings, (p) => base(p) + rise - streetUnderside);
      for (const [j, panel] of transitions.entries()) addRoof({ spaceId: `street-transition:${si}:${i}:${j}`, rings: panel,
        z: streetUnderside, floorId: lv.floorId, kind: "landing", fare: null, category: "ceiling" });
      for (const s of cropped) {
        addRoof(s);
        shaftVoids.push({ rings: s.rings, bottom, top: (p) => base(p) + rise, ceilingTop: (p) => base(p) + rise });
      }
      // The run occupies only the middle of the wider shaft. Looking through its
      // railing must meet a finished structural invert, rather than see below the
      // pitched side walls into black. This underside is 0.3 m below the lowest
      // flight datum, not an additional walk surface; crossing paths retain their
      // full head clearance through the same exact affine cuts as other soffits.
      const invert: Soffit = { ...roof, spaceId: `shaft-invert:${si}:${i}`, kind: "slab", clearance: undefined,
        z: lo.z + Math.min(...offsets) - 0.3 };
      shaftHulls.push(invert);
      for (const panel of cropUndergroundRoof(invert, streetUnderside)) layout.soffits.push(...clearSoffit(panel, passages, 0.025, 2.1));
      enclose(lv, rings, bottom, (p) => base(p) + rise, "shaft", false, capToRoof ? (p) => Math.min(base(p) + rise, streetSurface) : undefined, capToRoof ? (p) => pointInRings(p, rings) : undefined, wallSurface, hallFace);
    }
    // Raised short collars bridge the clearance cut at the tangent change between an
    // inclined shaft and a flat hall. Without this step, two individually safe cut roofs
    // can leave a thin open slit immediately above the first/last tread.
    for (const end of [0, 1]) {
      // Keep sleeves only at exposed outer mouths, never at a serial landing inside the hull.
      const mouths = group.flatMap((r) => {
        const p = ends(r)[end]!;
        const paired = group.some((other) => other !== r && (end === 0
          ? Math.abs(ends(other)[1]!.z - p.z) < 0.3 && len(sub(ends(other)[1]!, p)) < 1.65
          : Math.abs(ends(other)[0]!.z - p.z) < 0.3 && len(sub(ends(other)[0]!, p)) < 1.65));
        return paired ? [] : [{ p, width: r.width }];
      });
      if (!mouths.length) continue;
      const z = mouths[0]!.p.z;
      if (z + collarClearance >= -0.5) continue;
      const L = Math.sqrt(l2), u = { x: d.x / L, y: d.y / L };
      const collars = union(mouths.map(({ p, width }) => {
        return [passageRing({ x: p.x - u.x * collarHalfLength, y: p.y - u.y * collarHalfLength }, { x: p.x + u.x * collarHalfLength, y: p.y + u.y * collarHalfLength }, width / 2 + wallMargin)];
      })).flatMap(fitShell);
      for (const [i, rings] of collars.entries()) {
        // The collar is the higher of the two roof surfaces. Keep its raised panel only
        // where it actually rises above the pitched shaft roof, then remove the hidden
        // pitched patch beneath it to avoid a coplanar/interior overlap.
        const raised = affineMask(rings, (p) => z + collarClearance - (base(p) + rise) - 0.025);
        for (const [j, panel] of raised.entries()) {
          addRoof({ spaceId: `shaft-collar:${si}:${end}:${i}:${j}`, floorId: lv.floorId, kind: "landing", clearance: collarClearance, rings: panel, z: z + collarClearance, fare: null, category: "ceiling" });
          shaftHulls.push({ spaceId: `shaft-roof:${si}:collar:${end}:${i}:${j}`, floorId: lv.floorId,
            kind: "landing", rings: panel, z: z + collarClearance, fare: null, category: "ceiling" });
          // The collar's outer volume survives physically. Finish its exposed
          // landing footprint flat, while the flight itself keeps its own roof.
          const ceilingZ = Math.min(layout.levels.find((level) => Math.abs(level.z - z) < 0.1)?.ceilingZ ?? z + 3.2, streetUnderside);
          for (const [k, flat] of polygonClipping.difference(clipPoly(panel), ...strips.map(clipPoly)).entries()) {
            addFinish({ spaceId: `shaft-roof:${si}:mouth:${end}:${i}:${j}:${k}`, floorId: lv.floorId,
              kind: "landing", clearance: ceilingZ - z, rings: xyRings(flat), z: ceilingZ, fare: null, category: "ceiling" });
            // A crossing landing may clear this lower mouth finish. Its own
            // local hall plane closes that opening above the crossing head band.
            for (const { a, b, halfWidth = 0.6, extend = 0.6 } of finishPassages) {
              const band = parameterBand(ceilingZ - a.z, ceilingZ - b.z, 0.025, 2.4);
              if (!band) continue;
              const mask = clipPoly([passageRing(lerp(a, b, band[0]), lerp(a, b, band[1]), halfWidth, extend)]);
              for (const [ci, cover] of polygonClipping.intersection(flat, mask).entries()) {
                const dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy;
                const floor = (p: XY) => a.z + (b.z - a.z) * ((p.x - a.x) * dx + (p.y - a.y) * dy) / (l2 || 1);
                const coverZ = Math.min(Math.max(...xyRings(cover).flat().map(floor)) + 3.2, streetUnderside);
                const finish: Soffit = { spaceId: `shaft-roof:${si}:mouth:${end}:${i}:${j}:${k}:cover:${ci}`,
                  floorId: lv.floorId, kind: "slab", rings: xyRings(cover), z: coverZ, fare: null, category: "ceiling" };
                layout.shaftFinishes.push(...clearSoffit(finish, finishPassages, 0.025, 2.4));
              }
            }
          }
          shaftRoofCuts.push({ prefix: `shaft-roof:${si}:`, rings: panel });
          shaftVoids.push({ rings: panel, bottom: () => z - 0.18, top: () => z + collarClearance, ceilingTop: () => z + collarClearance });
          enclose(lv, panel, () => z - 0.18, () => z + collarClearance, "shaft", false, undefined, undefined,
            () => group[0]!.mode === "stairs" ? z - 0.18 : z, hallFace, undefined, signMouth && end === 0 ? 2.85 : undefined);
        }
      }
    }

    // Join the structural covers to the mouth finishes at the flight endpoints,
    // rather than continuing a high sheet out above the adjoining low hall.
    const ceilingHeights = mouths.map((p) => Math.min(layout.levels.find((level) => Math.abs(level.z - p.z) < 0.1)?.ceilingZ ?? p.z + 3.2, streetUnderside));
    for (const s of [Math.min(...stations), Math.max(...stations)]) {
      // Near-street end faces share the hull cap at the street floor top.
      const endTop = capToRoof ? Math.min(base(at(s, 0)) + rise, streetSurface) : Math.max(...ceilingHeights);
      // Keep the closure below the street continuous from the landing mouth.
      const endBottom = capToRoof ? Math.min(...mouths.map((p) => p.z)) - 0.18 : Math.min(...ceilingHeights);
      for (const [bottom, top] of [[endBottom, endTop],
        [Math.min(...mouths.map((p) => p.z)) - 0.18, Math.max(...mouths.map((p) => p.z)) - 0.18]]) {
        if (top! - bottom! < 0.005) continue;
        shaftEndFaces.push({ floorId: lv.floorId, wall: { a: nearEnd(s), b: at(s, maxN), side: 1, kind: "wall",
          zMin: bottom!, zMax: top!, profile: { bottomA: bottom!, bottomB: bottom!, topA: top!, topB: top! } } });
      }
    }
    const high = Math.max(...group.flatMap((r) => [r.a.z, r.b.z]));
    for (const v of shaftVoids.slice(firstVoid)) voidShaft.set(v, { si, high });
    for (const f of shaftEndFaces.slice(firstFace)) faceShaft.set(f, si);
    for (const w of lv.walls.slice(firstWall)) wallShaft.set(w, si);
  }

  // Preserve the legacy collar cuts in physical caps. The rendered per-flight
  // roofs stay intact: their replacement collars are not rendered.
  for (const cut of shaftRoofCuts) {
    layout.soffits = layout.soffits.flatMap((s) => {
      if (!s.spaceId.startsWith(cut.prefix)) return [s];
      return polygonClipping.difference(clipPoly(s.rings), clipPoly(cut.rings)).map((poly, i) => ({ ...s, spaceId: `${s.spaceId}:collar${i}`, rings: xyRings(poly) }));
    });
  }

  // #2258: a switchback landing can sit right over a lower flight of the same exit (Exit 2's -1.68 m landing
  // over its -6.24 m one). That landing's slab closes the lower shaft. Inside the landing, and the 2 cm band
  // where its sleeve stands, nothing of the lower shaft stays above the slab underside: its voids no longer
  // cut the landing's walls there from below, and its walls, fins, caps and finishes end at the slab
  // underside. The voids, collars and ceilings themselves are unchanged. Walls and sheets outside that
  // column, and everything inside it below the slab underside, are cut exactly as before.
  const boxOf = (rings: XY[][]) => {
    const p = rings.flat();
    return { minX: Math.min(...p.map((q) => q.x)), maxX: Math.max(...p.map((q) => q.x)), minY: Math.min(...p.map((q) => q.y)), maxY: Math.max(...p.map((q) => q.y)) };
  };
  const stackedColumns = landingZ.flatMap((z) => {
    const cap = z - 0.18;
    return union([...layout.pads, ...layout.linkStrips].filter((p) => Math.abs(p.z - z) < 0.1).map((p) => p.rings)).flatMap((rings) => {
      const column = union([rings, ...rings.flatMap((r) => r.map((a, i) => [passageRing(a, r[(i + 1) % r.length]!, 0.02, 0.02)]))]);
      const box = boxOf(column.flat());
      const stacked = new Set(shaftVoids.filter((v) => {
        const owner = voidShaft.get(v), b = boxOf(v.rings);
        if (!owner || owner.high >= z - 0.5 || b.maxX < box.minX || b.minX > box.maxX || b.maxY < box.minY || b.minY > box.maxY) return false;
        return column.some((c) => polygonClipping.intersection(clipPoly(v.rings), clipPoly(c))
          .some((poly) => affineMask(xyRings(poly), (p) => v.top(p) - cap - 0.015).length > 0));
      }));
      if (!stacked.size) return [];
      const fins = { rings, bottom: () => cap, top: () => streetSurface };
      return [{ cap, rings, column, box, shafts: new Set([...stacked].map((v) => voidShaft.get(v)!.si)),
        cutUpper: wallVoidCutter([...shaftVoids.filter((v) => !stacked.has(v)), fins]), cutFins: wallVoidCutter([fins]) }];
    });
  });
  const cutShaftWalls = wallVoidCutter(shaftVoids);
  const wallBand = (w: WallSeg) => w.profile ?? { bottomA: w.zMin, bottomB: w.zMin, topA: w.zMax, topB: w.zMax };
  const sliceWall = (w: WallSeg, from: number, to: number): WallSeg => {
    if (from <= 0 && to >= 1) return w;
    const p = wallBand(w), at = (a: number, b: number, t: number) => a + (b - a) * t;
    const s: WallSeg = { ...w, a: lerp(w.a, w.b, from), b: lerp(w.a, w.b, to) };
    if (w.profile) s.profile = { bottomA: at(p.bottomA, p.bottomB, from), bottomB: at(p.bottomA, p.bottomB, to), topA: at(p.topA, p.topB, from), topB: at(p.topA, p.topB, to) };
    if (w.surfaceBase) s.surfaceBase = { a: at(w.surfaceBase.a, w.surfaceBase.b, from), b: at(w.surfaceBase.a, w.surfaceBase.b, to) };
    return s;
  };
  // Plan pieces of a wall that reaches above a column's slab underside, split at the column outline.
  const splitByColumn = (w: WallSeg, c: (typeof stackedColumns)[number]) => {
    const band = wallBand(w);
    if (Math.max(band.topA, band.topB) <= c.cap || Math.max(w.a.x, w.b.x) < c.box.minX || Math.min(w.a.x, w.b.x) > c.box.maxX
      || Math.max(w.a.y, w.b.y) < c.box.minY || Math.min(w.a.y, w.b.y) > c.box.maxY) return null;
    const d = sub(w.b, w.a), ts = [0, 1];
    for (const rings of c.column) for (const ring of rings) for (let i = 1; i < ring.length; i++) {
      const e0 = ring[i - 1]!, e = sub(ring[i]!, e0), den = cross(d, e);
      if (Math.abs(den) < 1e-12) continue;
      const o = sub(e0, w.a), t = cross(o, e) / den, u = cross(o, d) / den;
      if (t > 1e-9 && t < 1 - 1e-9 && u >= 0 && u <= 1) ts.push(t);
    }
    ts.sort((a, b) => a - b);
    const parts: { from: number; to: number; inside: boolean }[] = [];
    for (let i = 1; i < ts.length; i++) {
      if (ts[i]! - ts[i - 1]! < 1e-9) continue;
      const mid = lerp(w.a, w.b, (ts[i - 1]! + ts[i]!) / 2), inside = c.column.some((rings) => pointInRings(mid, rings));
      const last = parts.at(-1);
      if (last && last.inside === inside) last.to = ts[i]!;
      else parts.push({ from: ts[i - 1]!, to: ts[i]!, inside });
    }
    return parts.some((part) => part.inside) ? parts.map((part) => ({ wall: sliceWall(w, part.from, part.to), inside: part.inside })) : null;
  };
  // Inside a column: below the slab underside every shaft void cuts as before; above it the lower shaft's
  // voids do not, and the landing itself clears loose fins strictly inside its outline.
  const cutInColumn = (w: WallSeg, c: (typeof stackedColumns)[number]): WallSeg[] => {
    const band = wallBand(w);
    if (Math.max(band.topA, band.topB) <= c.cap) return cutShaftWalls([w]);
    if (Math.min(band.bottomA, band.bottomB) >= c.cap) return c.cutUpper([w]);
    const ts = [0, 1];
    for (const [a, b] of [[band.bottomA, band.bottomB], [band.topA, band.topB]] as const) {
      if ((a - c.cap) * (b - c.cap) < 0) ts.push((a - c.cap) / (a - b));
    }
    ts.sort((a, b) => a - b);
    const lower: WallSeg[] = [], upper: WallSeg[] = [];
    for (let i = 1; i < ts.length; i++) {
      if (ts[i]! - ts[i - 1]! < 1e-9) continue;
      const s = sliceWall(w, ts[i - 1]!, ts[i]!), q = wallBand(s);
      const keep = (out: WallSeg[], bottomA: number, bottomB: number, topA: number, topB: number) => {
        if (topA < bottomA - 1e-9 || topB < bottomB - 1e-9 || Math.max(topA - bottomA, topB - bottomB) <= 1e-9) return;
        out.push({ ...s, zMin: Math.min(bottomA, bottomB), zMax: Math.max(topA, topB), profile: { bottomA, bottomB, topA, topB } });
      };
      keep(lower, q.bottomA, q.bottomB, Math.min(q.topA, c.cap), Math.min(q.topB, c.cap));
      keep(upper, Math.max(q.bottomA, c.cap), Math.max(q.bottomB, c.cap), q.topA, q.topB);
    }
    return [...cutShaftWalls(lower), ...c.cutUpper(upper)];
  };
  const cutStacked = (w: WallSeg, from = 0): WallSeg[] => {
    for (let ci = from; ci < stackedColumns.length; ci++) {
      const c = stackedColumns[ci]!, parts = splitByColumn(w, c);
      if (parts) return parts.flatMap((part) => part.inside ? cutInColumn(part.wall, c) : cutStacked(part.wall, ci + 1));
    }
    return cutShaftWalls([w]);
  };
  // A flight that leaves a stacked landing runs on over the lower shafts. Their end walls stop at its underside
  // across the stair and its side walls. Their side walls run along the flight and still divide the two shafts.
  const stackedFlights = layout.runs.flatMap((r) => {
    const under = stackedColumns.filter((c) => [r.a, r.b].some((p) => Math.abs(p.z - 0.18 - c.cap) < 0.1 && c.column.some((rings) => pointInRings(p, rings))));
    if (!under.length) return [];
    const d = sub(r.b, r.a), l2 = d.x * d.x + d.y * d.y;
    const tread = (p: XY) => r.a.z + (r.b.z - r.a.z) * ((p.x - r.a.x) * d.x + (p.y - r.a.y) * d.y) / l2;
    return [{ d, shafts: new Set(under.flatMap((c) => [...c.shafts])),
      cut: wallVoidCutter([{ rings: [passageRing(r.a, r.b, r.width / 2 + RUN_WALL_OFFSET, 0)], bottom: (p) => tread(p) - 0.18, top: () => streetSurface }]) }];
  });
  const cutFlights = (walls: WallSeg[], si: number | undefined): WallSeg[] => si === undefined ? walls
    : stackedFlights.filter((f) => f.shafts.has(si)).reduce((parts, f) => parts.flatMap((w) => {
      const e = sub(w.b, w.a);
      return Math.abs(cross(f.d, e)) > Math.abs(f.d.x * e.x + f.d.y * e.y) ? f.cut([w]) : [w];
    }), walls);
  // Render-only closures and sheets of a lower shaft get the same treatment inside the landing.
  const shaftOf = (id: string) => {
    const m = /^(?:shaft-(?:roof|invert|collar)|street-transition):(\d+):/.exec(id);
    return m ? Number(m[1]) : undefined;
  };
  const stackedFins = (si: number | undefined, wall: WallSeg): WallSeg[] => si === undefined ? [wall]
    : stackedColumns.reduce((parts, c) => c.shafts.has(si) ? c.cutFins(parts) : parts, [wall]);
  // Pieces of a wall strictly inside a stacked landing's outline (inner) or not, split where it crosses the
  // outline. Heights are interpolated (sliceWall), never re-evaluated, so a piece keeps its parent's profile.
  const strictlyInside = (p: XY, rings: XY[][]) => pointInRings(p, rings) && rings.every((ring) => ring.every((a, i) => {
    const b = ring[(i + 1) % ring.length]!, e = sub(b, a), t = Math.max(0, Math.min(1, ((p.x - a.x) * e.x + (p.y - a.y) * e.y) / (e.x * e.x + e.y * e.y || 1)));
    return len(sub(p, lerp(a, b, t))) > 1e-5;
  }));
  const byOutline = (w: WallSeg, inner: boolean): WallSeg[] => {
    const d = sub(w.b, w.a), ts = [0, 1], out: { from: number; to: number }[] = [];
    for (const c of stackedColumns) for (const ring of c.rings) for (let i = 0; i < ring.length; i++) {
      const e0 = ring[i]!, e = sub(ring[(i + 1) % ring.length]!, e0), den = cross(d, e);
      if (Math.abs(den) < 1e-10) continue;
      const o = sub(e0, w.a), t = cross(o, e) / den, u = cross(o, d) / den;
      if (t > 1e-8 && t < 1 - 1e-8 && u >= -1e-8 && u <= 1 + 1e-8) ts.push(t);
    }
    ts.sort((a, b) => a - b);
    for (let i = 1; i < ts.length; i++) {
      if (ts[i]! - ts[i - 1]! < 1e-7) continue;
      const mid = lerp(w.a, w.b, (ts[i - 1]! + ts[i]!) / 2);
      if (stackedColumns.some((c) => strictlyInside(mid, c.rings)) !== inner) continue;
      const last = out.at(-1);
      if (last && ts[i - 1]! - last.to < 1e-7) last.to = ts[i]!;
      else out.push({ from: ts[i - 1]!, to: ts[i]! });
    }
    return out.map((p) => sliceWall(w, p.from, p.to));
  };

  // A shaft is a continuous open volume. Remove overhead source surfaces only where the
  // shaft volume crosses them; retain existing passage cuts elsewhere. A surface below the
  // shaft bottom belongs to a lower floor and must not be removed by an upper shaft roof.
  for (const lv of underground) {
    let ceilings = lv.ceilings;
    for (const [vi, v] of shaftVoids.entries()) {
      const aboveBottom = affineMask(v.rings, (p) => lv.ceilingZ - v.bottom(p) - 0.025);
      const belowTop = affineMask(v.rings, (p) => v.ceilingTop(p) - lv.ceilingZ - 0.025);
      const mask = aboveBottom.flatMap((a) => belowTop.flatMap((b) => polygonClipping.intersection([clipPoly(a)], [clipPoly(b)]).map(xyRings)));
      if (!mask.length) continue;
      ceilings = ceilings.flatMap((s) => polygonClipping.difference(clipPoly(s.rings), ...mask.map((rings) => clipPoly(rings)))
        .map((poly, i) => ({ ...s, spaceId: `${s.spaceId}:shaft${vi}-${i}`, rings: xyRings(poly) })));
    }
    lv.ceilings = ceilings;
    if (stackedColumns.length) {
      const cut = lv.walls.map((w) => ({ lintel: lintelOf.get(w), w, parts: cutFlights(cutStacked(w), wallShaft.get(w)) }));
      const broken = new Set(cut.flatMap(({ lintel, w, parts }) => lintel && (parts.length !== 1 || parts[0]!.zMin !== w.zMin || parts[0]!.zMax !== w.zMax
        || len(sub(parts[0]!.a, w.a)) > 1e-6 || len(sub(parts[0]!.b, w.b)) > 1e-6) ? [lintel] : []));
      lv.walls = cut.flatMap(({ lintel, parts }) => lintel && broken.has(lintel) ? [] : parts);
    } else lv.walls = cutWallsByVoids(lv.walls, shaftVoids);
  }
  trimInteriorRoofs(layout);

  // The routing lift path is a vertical clearance opening, not an unbounded black void.
  // Line each connected lift shaft and cap it 2.6 m above its highest landing. The cap
  // above a street landing is a concealed generic hood; it never becomes walkable ground.
  const lifts = new Set(elevatorPassages);
  let liftIndex = 0;
  while (lifts.size) {
    const first = lifts.values().next().value!;
    lifts.delete(first);
    const group = [first];
    for (let i = 0; i < group.length; i++) for (const candidate of [...lifts]) {
      if (group.some((s) => [s.a, s.b].some((a) => [candidate.a, candidate.b].some((b) => stableHypot(a.x - b.x, a.y - b.y, a.z - b.z) < 0.02)))) {
        group.push(candidate); lifts.delete(candidate);
      }
    }
    const low = Math.min(...group.flatMap((s) => [s.a.z, s.b.z]));
    if (low >= -0.5) continue;
    const top = Math.max(...group.flatMap((s) => [s.a.z, s.b.z])) + 2.6;
    const lv = levelAt(low);
    const panels = union(group.map((s) => [passageRing(s.a, s.b, 0.9, 0.25)]));
    for (const [i, rings] of panels.entries()) {
      layout.soffits.push({ spaceId: `elevator-cap:${liftIndex}:${i}`, floorId: lv.floorId, kind: "shaft", clearance: top - low, rings, z: top, fare: null, category: "ceiling" });
      const wallStart = lv.walls.length;
      enclose(lv, rings, () => low - 0.18, () => top, "shaft");
      // The generic lift landing sleeve is an occupied hall, including its following
      // camera volume. Line only the shaft between halls; retain the source portal walls.
      const shaftWalls = lv.walls.splice(wallStart);
      lv.walls.push(...cutWallsByVoids(shaftWalls, elevatorLandings.map((p) => ({ rings: [passageRing(p, p, 3.2)],
        bottom: () => p.z - 0.2, top: () => p.z + 3.2 }))));
    }
    liftIndex++;
  }

  // Use the actual cut slabs, including hole rings: all exposed edges get a 180 mm fascia,
  // and the underside has its own finish rather than showing a reversed floor material.
  for (const lv of underground) {
    const slabs = [...lv.slabs, ...layout.pads.filter((p) => p.z < -0.5 && levelAt(p.z) === lv), ...layout.linkStrips.filter((p) => p.z < -0.5 && levelAt(p.z) === lv)];
    for (const s of slabs) {
      layout.soffits.push(...clearSoffit({ ...s, spaceId: `underside:${s.spaceId}`, z: s.z - 0.18, floorId: lv.floorId, kind: "slab" as const }, passages, 0.025, 2.1));
      enclose(lv, s.rings, () => s.z - 0.18, () => s.z - 0.008, "fascia");
    }
  }
  // A lower path can pass beneath an upper flight or the street floor. Both need a
  // finished underside too; these surfaces retain the actual 180 mm slab thickness.
  for (const r of layout.runs) {
    const d = sub(r.b, r.a), l2 = d.x * d.x + d.y * d.y;
    if (l2 < 1e-8) continue;
    const roof: Soffit = { spaceId: `run-underside:${r.edgeId}`, rings: [passageRing(r.a, r.b, r.width / 2)], z: r.a.z - 0.18,
      origin: r.a, slope: { x: d.x * (r.b.z - r.a.z) / l2, y: d.y * (r.b.z - r.a.z) / l2 },
      floorId: levelAt(Math.min(r.a.z, r.b.z)).floorId, kind: "slab", fare: null, category: "ceiling" };
    layout.soffits.push(...clearSoffit(roof, passages, 0.025, 2.1));
  }
  const streetSlabs = [...layout.levels.filter((lv) => Math.abs(lv.z) < 0.1).flatMap((lv) => lv.slabs), ...layout.pads, ...layout.linkStrips, ...layout.streetPads].filter((s) => Math.abs(s.z) < 0.1);
  for (const s of streetSlabs) layout.soffits.push(...clearSoffit({ ...s, spaceId: `street-underside:${s.spaceId}`, z: s.z - 0.18,
    floorId: underground[0]!.floorId, kind: "slab" as const }, passages, 0.025, 2.1));
  // Trim hidden visual roof sheets without modifying the physical ceilings/caps.
  const visible = { ...layout, levels: layout.levels.map((lv) => ({ ...lv })),
    soffits: [...layout.soffits.filter((s) => !/^shaft-(roof|invert|collar):/.test(s.spaceId)), ...layout.shaftFinishes] };
  trimInteriorRoofs(visible);
  layout.shaftFinishes = visible.soffits.filter((s) => /^shaft-(roof|invert):/.test(s.spaceId));
  // Close internal finish steps without adding anything to the physical wall lists.
  const voids = finishPassages.map(({ a, b, halfWidth = 0.6, extend = 0.6 }) => {
    const dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy;
    const height = (p: XY) => a.z + (b.z - a.z) * ((p.x - a.x) * dx + (p.y - a.y) * dy) / (l2 || 1);
    return { rings: [passageRing(a, b, halfWidth, extend)],
      // Keep the rendered slab edge: the walking void starts at its top,
      // not 20 cm below it, which would cut a slot through the invert join.
      bottom: (p: XY) => (l2 ? height(p) : Math.min(a.z, b.z)) - 0.008,
      top: (p: XY) => (l2 ? height(p) : Math.max(a.z, b.z)) + 2.4 };
  });
  // A finish step must not become a partition across an adjoining platform's
  // occupied volume, including the signs and hangers above the walking band.
  const platformVoids = underground.flatMap((lv) => lv.slabs.filter((s) => s.category === "B029")
    .map((s) => ({ rings: s.rings, bottom: () => lv.z, top: () => lv.ceilingZ })));
  // Joins enter the fascia compaction uncut, so every span and its void cut stay as before. A lower shaft's
  // join that its stacked landing clips (stackedFins) is recorded with its clipped pieces instead.
  const joins: Layout["shaftFascias"] = [], finned = new Map<Layout["shaftFascias"][number], WallSeg[]>();
  const addJoin = (f: Layout["shaftFascias"][number], si: number | undefined) => {
    const parts = stackedFins(si, f.wall);
    joins.push(f);
    if (parts.length !== 1 || parts[0] !== f.wall) finned.set(f, parts);
  };
  for (const f of shaftEndFaces) addJoin(f, faceShaft.get(f));
  // A patch edge may end inside another finish's footprint, not only on
  // another polygon edge. Join every such height step to the unchanged hull
  // datum so T junctions and overlapping flight/shoulder planes stay closed.
  const hullsByShaft = new Map<string, Soffit[]>();
  for (const hull of [...shaftHulls, ...layout.shaftFinishes]) {
    const key = hull.spaceId.split(":").slice(0, 2).join(":");
    const hulls = hullsByShaft.get(key);
    if (hulls) hulls.push(hull);
    else hullsByShaft.set(key, [hull]);
  }
  for (const sheet of layout.shaftFinishes) for (const hull of hullsByShaft.get(sheet.spaceId.split(":").slice(0, 2).join(":"))!) {
    if (sheet === hull) continue;
    for (const ring of sheet.rings) for (let i = 1; i < ring.length; i++) {
      const a = ring[i - 1]!, b = ring[i]!, direction = sub(b, a), length = len(direction);
      if (length < 0.002) continue;
      const breaks = [0, 1];
      for (const boundary of hull.rings) for (let k = 1; k < boundary.length; k++) {
        const c = boundary[k - 1]!, edge = sub(boundary[k]!, c), denominator = cross(direction, edge);
        if (Math.abs(denominator) < 1e-10) continue;
        const t = cross(sub(c, a), edge) / denominator, u = cross(sub(c, a), direction) / denominator;
        if (t > 1e-8 && t < 1 - 1e-8 && u >= -1e-8 && u <= 1 + 1e-8) breaks.push(t);
      }
      breaks.sort((a, b) => a - b);
      for (let bi = 1; bi < breaks.length; bi++) {
        const lo = breaks[bi - 1]!, hi = breaks[bi]!, mid = lerp(a, b, (lo + hi) / 2);
        const onBoundary = hull.rings.some((boundary) => boundary.some((c, k) => {
          const d = boundary[(k + 1) % boundary.length]!, edge = sub(d, c), l2 = edge.x * edge.x + edge.y * edge.y;
          const t = l2 ? Math.max(0, Math.min(1, ((mid.x - c.x) * edge.x + (mid.y - c.y) * edge.y) / l2)) : 0;
          return len(sub(mid, lerp(c, d, t))) < 0.002;
        }));
        if (hi <= lo || !pointInRings(mid, hull.rings) && !onBoundary) continue;
        const ref = (p: XY) => Math.min(soffitHeight(hull, p), streetUnderside);
        const p = lerp(a, b, lo), q = lerp(a, b, hi);
        const d0 = soffitHeight(sheet, p) - ref(p), d1 = soffitHeight(sheet, q) - ref(q);
        if (Math.max(Math.abs(d0), Math.abs(d1)) < 0.005) continue;
        const cuts = d0 * d1 < 0 ? [lo, lo + (hi - lo) * d0 / (d0 - d1), hi] : [lo, hi];
        for (let k = 1; k < cuts.length; k++) {
          const x = lerp(a, b, cuts[k - 1]!), y = lerp(a, b, cuts[k]!);
          const xa = soffitHeight(sheet, x), xb = ref(x), ya = soffitHeight(sheet, y), yb = ref(y);
          const wall: WallSeg = { a: x, b: y, side: 1, kind: "wall", zMin: Math.min(xa, xb, ya, yb), zMax: Math.max(xa, xb, ya, yb),
            profile: { bottomA: Math.min(xa, xb), bottomB: Math.min(ya, yb), topA: Math.max(xa, xb), topB: Math.max(ya, yb) } };
          addJoin({ floorId: sheet.floorId, wall }, shaftOf(sheet.spaceId));
        }
      }
    }
  }
  // Flat invert sheets finish the underside of a landing slab. Close its
  // exposed 180 mm edge as well as the larger changes of finish height.
  for (const sheet of layout.shaftFinishes.filter((s) => s.spaceId.startsWith("shaft-invert:") && !s.slope)) {
    for (const ring of sheet.rings) for (let i = 1; i < ring.length; i++) {
      const wall: WallSeg = { a: ring[i - 1]!, b: ring[i]!, side: 1, kind: "wall", zMin: sheet.z, zMax: sheet.z + 0.172 };
      joins.push({ floorId: sheet.floorId, wall });
    }
  }
  // A platform clearance opens a finish step into the adjoining hall. Finish
  // the hall/sleeve union at its perimeter inside the shaft. Flat links at the
  // same level belong to that union; inclined mouths still cut its side panels.
  for (const lv of underground) {
    const envelopes = union([...lv.slabs, ...layout.linkStrips.filter((s) => Math.abs(s.z - lv.z) < 0.05)].map((s) => s.rings));
    const cutBoundaryWalls = wallVoidCutter(voids.filter((_, i) => Math.abs(finishPassages[i]!.a.z - lv.z) > 0.05 || Math.abs(finishPassages[i]!.b.z - lv.z) > 0.05));
    for (const rings of envelopes) for (const ring of rings) for (let i = 1; i < ring.length; i++) {
      const a = ring[i - 1]!, b = ring[i]!, d = sub(b, a), breaks = [0, 1];
      for (const hull of shaftHulls) for (const boundary of hull.rings) for (let k = 1; k < boundary.length; k++) {
        const c = boundary[k - 1]!, edge = sub(boundary[k]!, c), denominator = cross(d, edge);
        if (Math.abs(denominator) < 1e-10) continue;
        const t = cross(sub(c, a), edge) / denominator, u = cross(sub(c, a), d) / denominator;
        if (t > 0 && t < 1 && u >= 0 && u <= 1) breaks.push(t);
      }
      breaks.sort((a, b) => a - b);
      for (let k = 1; k < breaks.length; k++) {
        if (breaks[k]! - breaks[k - 1]! < 1e-8) continue;
        const mid = lerp(a, b, (breaks[k - 1]! + breaks[k]!) / 2);
        if (!shaftHulls.some((h) => pointInRings(mid, h.rings))) continue;
        const wall: WallSeg = { a: lerp(a, b, breaks[k - 1]!), b: lerp(a, b, breaks[k]!), side: 1, kind: "wall", zMin: lv.z, zMax: lv.ceilingZ };
        for (const part of cutBoundaryWalls([wall])) layout.shaftFascias.push({ floorId: lv.floorId, wall: part });
      }
    }
  }
  // Union the repeated references before cutting: difference distributes over
  // this union, so the same openings survive without clipping each copy.
  const cutFasciaWalls = wallVoidCutter([...voids, ...platformVoids]);
  // A clipped join's plane takes its fascia outside the landing outline from the uncut pass and only the part
  // strictly inside from a pass over that plane's joins with the clipped pieces. Splitting a span at the outline
  // would re-evaluate the void cut there and move the fascia top outside the landing. Plane keys as in compactShaftFascias.
  const planeKey = (u: XY, offset: number) => `${u.x.toFixed(5)},${u.y.toFixed(5)},${offset.toFixed(4)}`;
  const planeOf = (w: WallSeg) => {
    const dx = w.b.x - w.a.x, dy = w.b.y - w.a.y, length = stableHypot(dx, dy), sign = (Math.abs(dx) > Math.abs(dy) ? dx : dy) >= 0 ? 1 : -1;
    const u = { x: dx / length * sign, y: dy / length * sign };
    return planeKey(u, -w.a.x * u.y + w.a.y * u.x);
  };
  const finPlanes = new Set([...finned.keys()].map((f) => planeOf(f.wall)));
  const finJoins = joins.filter((f) => finPlanes.has(planeOf(f.wall))).flatMap((f) => finned.get(f)?.map((wall) => ({ floorId: f.floorId, wall })) ?? [f]);
  for (const f of compactShaftFascias(joins)) {
    const walls = cutFasciaWalls(fasciaSpans(f));
    for (const wall of finPlanes.has(planeKey(f.polygon!.axis, f.polygon!.offset)) ? walls.flatMap((w) => byOutline(w, false)) : walls) {
      layout.shaftFascias.push({ floorId: f.floorId, wall });
    }
  }
  for (const f of compactShaftFascias(finJoins)) for (const wall of cutFasciaWalls(fasciaSpans(f)).flatMap((w) => byOutline(w, true))) {
    layout.shaftFascias.push({ floorId: f.floorId, wall });
  }
  layout.shaftFascias = compactShaftFascias(layout.shaftFascias, layout.levels.flatMap((lv) => lv.walls.filter((w) => w.kind !== "trackside" && w.finish !== "fascia")));
  // A lower shaft's caps and finishes stop at the stacked landing's slab underside inside its outline. The
  // landing's own slab underside already closes that shaft there. This runs after the closures above, so
  // the cut adds no fascia of its own; the landing's sleeve stands on that outline.
  if (stackedColumns.length) {
    const trimStacked = <T extends Soffit>(sheet: T): T[] => {
      const si = shaftOf(sheet.spaceId);
      let pieces = [sheet];
      for (const c of stackedColumns) {
        if (si === undefined || !c.shafts.has(si)) continue;
        pieces = pieces.flatMap((s) => {
          const masks = affineMask(c.rings, (p) => soffitHeight(s, p) - c.cap - 0.005);
          if (!masks.some((m) => polygonClipping.intersection(clipPoly(s.rings), clipPoly(m)).length)) return [s];
          return polygonClipping.difference(clipPoly(s.rings), ...masks.map(clipPoly))
            .map((poly, i) => ({ ...s, spaceId: `${s.spaceId}:stack${i}`, rings: xyRings(poly) }));
        });
      }
      return pieces;
    };
    layout.soffits = layout.soffits.flatMap(trimStacked);
    layout.shaftFinishes = layout.shaftFinishes.flatMap(trimStacked);
  }
  if (pitchedRoofs.length) {
    // Clipping snaps flight corners to millimetres. Bound those final corners too,
    // so rounding cannot leave the preview plane below an existing flight roof.
    for (const roof of pitchedRoofs) {
      const prefix = roof.spaceId.replace("pitched-shaft", "shaft-roof") + ":flight:";
      const offsets = layout.shaftFinishes.filter((s) => s.spaceId.startsWith(prefix))
        .flatMap((s) => s.rings.flat().map((p) => soffitHeight(s, p) - soffitHeight(roof, p)));
      roof.z += Math.max(0, ...offsets);
    }
    // At street mouths the walkable landing extends back under the inclined roof.
    // Lift that short section to street clearance and taper back to the original plane.
    const renderedRoofs = pitchedRoofs.flatMap((roof) => {
      if (!streetPitchedRoofs.has(roof)) return [roof];
      const floor = 2.901, taper = floor - 0.5, join = floor - 0.3;
      const height = (p: XY) => soffitHeight(roof, p);
      const band = (low: number, high: number) => affineMask(roof.rings, (p) => height(p) - low)
        .flatMap((rings) => affineMask(rings, (p) => high - height(p)));
      const part = (rings: XY[][], z: number, factor: number): Soffit => ({ ...roof, rings,
        z, slope: { x: roof.slope!.x * factor, y: roof.slope!.y * factor } });
      const ratio = (floor - taper) / (join - taper);
      return [
        ...affineMask(roof.rings, (p) => taper - height(p)).map((rings) => ({ ...roof, rings })),
        ...band(taper, join).map((rings) => part(rings, taper + (roof.z - taper) * ratio, ratio)),
        ...band(join, floor).map((rings) => part(rings, floor, 0)),
        ...affineMask(roof.rings, (p) => height(p) - floor).map((rings) => ({ ...roof, rings })),
      ];
    });
    const voids = renderedRoofs.map((roof) => ({ rings: roof.rings,
      bottom: (p: XY) => soffitHeight(roof, p) - 3.3, top: (p: XY) => soffitHeight(roof, p) + 0.01 }));
    const trim = <T extends SlabPoly & { origin?: XY; slope?: XY }>(sheet: T): T[] => {
      let panels = [sheet];
      for (const v of voids) panels = panels.flatMap((s) => {
        const masks = affineMask(v.rings, (p) => soffitHeight(s, p) - v.bottom(p))
          .flatMap((rings) => affineMask(rings, (p) => v.top(p) - soffitHeight(s, p)));
        if (!masks.length) return [s];
        return polygonClipping.difference(clipPoly(s.rings), ...masks.map(clipPoly)).map((poly) => ({ ...s, rings: xyRings(poly) }));
      });
      return panels;
    };
    const cutPreviewWalls = wallVoidCutter(voids);
    const fascias = layout.shaftFascias.flatMap((f) => cutPreviewWalls(fasciaSpans(f)).map((wall) => ({ floorId: f.floorId, wall })));
    // Close the two tangent changes against their unchanged flat hall datum.
    for (const roof of pitchedRoofs) {
      const ring = roof.rings[0]!;
      for (const [a, b] of [[ring[0]!, ring[3]!], [ring[1]!, ring[2]!]]) {
        const datum = soffitHeight(roof, a!) - 3;
        const hall = Math.min(levelAt(datum).ceilingZ, streetUnderside);
        const za = soffitHeight(roof, a!), zb = soffitHeight(roof, b!);
        fascias.push({ floorId: roof.floorId, wall: { a: a!, b: b!, side: 1, kind: "wall",
          zMin: Math.min(za, zb, hall), zMax: Math.max(za, zb, hall),
          profile: { bottomA: Math.min(za, hall), bottomB: Math.min(zb, hall), topA: Math.max(za, hall), topB: Math.max(zb, hall) } } });
      }
    }
    layout.shaftCeilingPreview = { roofs: renderedRoofs, ceilings: layout.levels.map((lv) => lv.ceilings.flatMap(trim)),
      soffits: [...layout.soffits.filter((s) => !/^shaft-(roof|invert|collar):/.test(s.spaceId)), ...layout.shaftFinishes].flatMap(trim), fascias };
  }
}

/** The wall that bounds a fascia polygon. The layout bake leaves it out and calls this again on read. */
export function fasciaWall({ rings, axis, offset }: NonNullable<Layout["shaftFascias"][number]["polygon"]>): WallSeg {
  const points = rings.flat(), xs = points.map((p) => p.x), ys = points.map((p) => p.y);
  const at = (x: number): XY => ({ x: axis.x * x - axis.y * offset, y: axis.y * x + axis.x * offset });
  return { a: at(Math.min(...xs)), b: at(Math.max(...xs)), zMin: Math.min(...ys), zMax: Math.max(...ys), side: 1, kind: "wall" };
}

/** Union vertical finish panels in their own plane, retaining openings and
 * affine top/bottom edges. Physical wall lists never enter the result. */
function compactShaftFascias(fascias: Layout["shaftFascias"], covered: WallSeg[] = []): Layout["shaftFascias"] {
  type Plane = { floorId: string; u: XY; offset: number; min: number; max: number; panels: ClipPolygon[]; covered: ClipPolygon[] };
  const planes = new Map<string, Plane>();
  const snap = (v: number) => Math.round(v * 1e4) / 1e4;
  const add = (wall: WallSeg, floorId?: string, target?: Plane) => {
    const dx = wall.b.x - wall.a.x, dy = wall.b.y - wall.a.y, length = stableHypot(dx, dy);
    const p = wall.profile ?? { bottomA: wall.zMin, bottomB: wall.zMin, topA: wall.zMax, topB: wall.zMax };
    if (length < 1e-6 || Math.max(p.topA - p.bottomA, p.topB - p.bottomB) < 1e-6) return;
    const sign = (Math.abs(dx) > Math.abs(dy) ? dx : dy) >= 0 ? 1 : -1;
    const u = { x: dx / length * sign, y: dy / length * sign }, offset = -wall.a.x * u.y + wall.a.y * u.x;
    const key = `${u.x.toFixed(5)},${u.y.toFixed(5)},${offset.toFixed(4)}`;
    let plane = target ?? planes.get(key);
    if (!plane && floorId !== undefined) { plane = { floorId, u, offset, min: Infinity, max: -Infinity, panels: [], covered: [] }; }
    if (!plane) return;
    const a = snap(wall.a.x * plane.u.x + wall.a.y * plane.u.y), b = snap(wall.b.x * plane.u.x + wall.b.y * plane.u.y);
    if (Math.abs(a - b) < 1e-6) return;
    // Covered walls outside this plane's panel extent cannot remove any finish.
    if (floorId === undefined && (Math.max(a, b) < plane.min || Math.min(a, b) > plane.max)) return;
    if (Math.max(snap(p.topA) - snap(p.bottomA), snap(p.topB) - snap(p.bottomB)) < 1e-6) return;
    const polygon: ClipPolygon = [[[a, snap(p.bottomA)], [b, snap(p.bottomB)], [b, snap(p.topB)], [a, snap(p.topA)], [a, snap(p.bottomA)]]];
    if (floorId !== undefined) {
      plane.min = Math.min(plane.min, a, b);
      plane.max = Math.max(plane.max, a, b);
      planes.set(key, plane);
    }
    (floorId === undefined ? plane.covered : plane.panels).push(polygon);
  };
  for (const f of fascias) add(f.wall, f.floorId);
  // Only planes near a covered wall can pass the distance and span checks.
  // Include the 2 mm plane tolerance and projection snapping at cell edges.
  const cells = new Map<string, Set<Plane>>();
  for (const plane of planes.values()) {
    const ax = plane.u.x * plane.min - plane.u.y * plane.offset, bx = plane.u.x * plane.max - plane.u.y * plane.offset;
    const ay = plane.u.y * plane.min + plane.u.x * plane.offset, by = plane.u.y * plane.max + plane.u.x * plane.offset;
    for (let x = Math.floor((Math.min(ax, bx) - 0.01) / 8); x <= Math.floor((Math.max(ax, bx) + 0.01) / 8); x++) {
      for (let y = Math.floor((Math.min(ay, by) - 0.01) / 8); y <= Math.floor((Math.max(ay, by) + 0.01) / 8); y++) {
        const key = `${x},${y}`, cell = cells.get(key);
        if (cell) cell.add(plane);
        else cells.set(key, new Set([plane]));
      }
    }
  }
  for (const w of covered) {
    const nearby = new Set<Plane>();
    for (let x = Math.floor(Math.min(w.a.x, w.b.x) / 8); x <= Math.floor(Math.max(w.a.x, w.b.x) / 8); x++) {
      for (let y = Math.floor(Math.min(w.a.y, w.b.y) / 8); y <= Math.floor(Math.max(w.a.y, w.b.y) / 8); y++) {
        for (const plane of cells.get(`${x},${y}`) ?? []) nearby.add(plane);
      }
    }
    for (const plane of nearby) {
      const distance = (p: XY) => Math.abs(-p.x * plane.u.y + p.y * plane.u.x - plane.offset);
      if (distance(w.a) < 0.002 && distance(w.b) < 0.002) add(w, undefined, plane);
    }
  }
  const out: Layout["shaftFascias"] = [];
  for (const plane of planes.values()) {
    // Exact copies are common when a shoulder is referenced by several flights.
    const unique = [...new Map(plane.panels.map((p) => [JSON.stringify(p), p])).values()];
    let polygons = polygonClipping.union(unique[0]!, ...unique.slice(1));
    if (plane.covered.length) polygons = polygonClipping.difference(polygons, ...plane.covered);
    for (const polygon of polygons) {
      const points = polygon.flat(), min = Math.min(...points.map((p) => p[0]!)), max = Math.max(...points.map((p) => p[0]!));
      const bottom = Math.min(...points.map((p) => p[1]!)), top = Math.max(...points.map((p) => p[1]!));
      const area = polygon.reduce((sum, ring) => sum + ring.slice(1).reduce((a, p, i) => a + ring[i]![0]! * p[1]! - p[0]! * ring[i]![1]!, 0), 0);
      if (max - min < 1e-6 || top - bottom < 1e-6 || Math.abs(area) < 1e-10) continue;
      const panel = { rings: polygon.map((r) => r.map(([x, y]) => ({ x: x!, y: y! }))), axis: plane.u, offset: plane.offset };
      out.push({ floorId: plane.floorId, wall: fasciaWall(panel), polygon: panel });
    }
  }
  return out;
}

/** Passage clipping consumes trapezoids; the final render keeps connected polygons. */
function fasciaSpans(fascia: Layout["shaftFascias"][number]): WallSeg[] {
  const panel = fascia.polygon!, plane = { u: panel.axis, offset: panel.offset };
  const polygon = panel.rings.map((r) => r.map((p) => [p.x, p.y]));
  const out: WallSeg[] = [];
  const xs = [...new Set(polygon.flat().map((p) => p[0]!))].sort((a, b) => a - b);
  let previous: WallSeg[] = [];
  for (let i = 1; i < xs.length; i++) {
    const lo = xs[i - 1]!, hi = xs[i]!, mid = (lo + hi) / 2;
    if (hi - lo < 1e-6) continue;
    const crossings: { at: (x: number) => number; y: number }[] = [];
    for (const ring of polygon) for (let k = 1; k < ring.length; k++) {
      const a = ring[k - 1]!, b = ring[k]!;
      if (!(Math.min(a[0]!, b[0]!) < mid && mid < Math.max(a[0]!, b[0]!))) continue;
      const at = (x: number) => a[1]! + (b[1]! - a[1]!) * (x - a[0]!) / (b[0]! - a[0]!);
      crossings.push({ at, y: at(mid) });
    }
    crossings.sort((a, b) => a.y - b.y);
    const next: WallSeg[] = [];
    for (let k = 1; k < crossings.length; k += 2) {
      const bottom = crossings[k - 1]!.at, top = crossings[k]!.at;
      if (top(mid) - bottom(mid) < 1e-6) continue;
      const profile = { bottomA: bottom(lo), bottomB: bottom(hi), topA: top(lo), topB: top(hi) };
      const at = (x: number): XY => ({ x: plane.u.x * x - plane.u.y * plane.offset, y: plane.u.y * x + plane.u.x * plane.offset });
      const a = at(lo), b = at(hi);
      const same = previous.find((w) => {
        const p = w.profile!, l = len(sub(w.b, w.a)), m = hi - lo;
        return len(sub(w.b, a)) < 1e-6 && Math.abs(p.bottomB - profile.bottomA) < 1e-5 && Math.abs(p.topB - profile.topA) < 1e-5
          && Math.abs((p.bottomB - p.bottomA) * m - (profile.bottomB - profile.bottomA) * l) < 1e-5
          && Math.abs((p.topB - p.topA) * m - (profile.topB - profile.topA) * l) < 1e-5;
      });
      if (same) { same.b = b; same.profile!.bottomB = profile.bottomB; same.profile!.topB = profile.topB;
        same.zMin = Math.min(same.zMin, profile.bottomB); same.zMax = Math.max(same.zMax, profile.topB); next.push(same); }
      else { const wall: WallSeg = { a, b, side: 1, kind: "wall", zMin: Math.min(profile.bottomA, profile.bottomB), zMax: Math.max(profile.topA, profile.topB), profile };
        out.push(wall); next.push(wall); }
    }
    previous = next;
  }
  return out;
}

/** Roofs at a shared landing are the outside of the union of the rooms' air volumes.
 * Remove sheets inside a taller adjoining room, while retaining roofs beneath another floor.
 */
function trimInteriorRoofs(layout: Layout) {
  const roofs: Soffit[] = [
    ...layout.levels.filter((lv) => lv.z < -0.5).flatMap((lv) => lv.ceilings.map((s): Soffit => ({ ...s, floorId: lv.floorId, kind: "landing", clearance: s.z - lv.z }))),
    ...layout.soffits.filter((s) => s.kind !== "slab").map((s) => ({ ...s, clearance: s.clearance ?? 3.2 })),
  ];
  const bounds = roofs.map((s) => {
    const p = s.rings.flat();
    return { minX: Math.min(...p.map((p) => p.x)), maxX: Math.max(...p.map((p) => p.x)), minY: Math.min(...p.map((p) => p.y)), maxY: Math.max(...p.map((p) => p.y)) };
  });
  const clean = new Map<string, Soffit[]>();
  for (const [i, s] of roofs.entries()) {
    let pieces: Soffit[] = [s];
    const a = bounds[i]!;
    for (const [j, v] of roofs.entries()) {
      if (i === j || !pieces.length) continue;
      // A flight's restored roof must not lift an existing flat landing or
      // shoulder ceiling where the two shafts overlap in plan.
      if (s.spaceId.startsWith("shaft-roof:") && !s.slope && v.spaceId.startsWith("shaft-roof:") && v.slope) continue;
      const b = bounds[j]!;
      if (a.maxX < b.minX || a.minX > b.maxX || a.maxY < b.minY || a.minY > b.maxY) continue;
      const corners = [
        { x: Math.max(a.minX, b.minX), y: Math.max(a.minY, b.minY) },
        { x: Math.min(a.maxX, b.maxX), y: Math.max(a.minY, b.minY) },
        { x: Math.min(a.maxX, b.maxX), y: Math.min(a.maxY, b.maxY) },
        { x: Math.max(a.minX, b.minX), y: Math.min(a.maxY, b.maxY) },
      ];
      const top = (p: XY) => soffitHeight(v, p) - soffitHeight(s, p);
      const bottom = (p: XY) => soffitHeight(s, p) - (soffitHeight(v, p) - v.clearance!) - 0.1;
      const samePlane = corners.every((p) => Math.abs(top(p)) < 1e-5);
      if (samePlane && j > i) continue;
      if (!samePlane && corners.every((p) => top(p) < 0.01)) continue;
      if (corners.every((p) => bottom(p) <= 0)) continue;
      const high = samePlane ? [v.rings] : affineMask(v.rings, (p) => top(p) - 0.01);
      const masks = high.flatMap((r) => affineMask(r, bottom));
      if (!masks.length) continue;
      pieces = pieces.flatMap((s) => polygonClipping.difference(clipPoly(s.rings), ...masks.map(clipPoly)).map((r) => ({ ...s, rings: xyRings(r) })));
    }
    clean.set(s.spaceId, pieces);
  }
  for (const lv of layout.levels) lv.ceilings = lv.ceilings.flatMap((s) => clean.get(s.spaceId) ?? [s]);
  layout.soffits = layout.soffits.flatMap((s) => clean.get(s.spaceId) ?? [s]);
}

/** Intersection of rings with the part of the plane where value(p) >= 0. */
function affineMask(rings: XY[][], value: (p: XY) => number): XY[][][] {
  const pts = rings.flat();
  if (!pts.length) return [];
  const minX = Math.min(...pts.map((p) => p.x)), maxX = Math.max(...pts.map((p) => p.x));
  const minY = Math.min(...pts.map((p) => p.y)), maxY = Math.max(...pts.map((p) => p.y));
  const rect = [
    { x: minX - 1, y: minY - 1 }, { x: maxX + 1, y: minY - 1 },
    { x: maxX + 1, y: maxY + 1 }, { x: minX - 1, y: maxY + 1 },
  ];
  let halfPlane: XY[] = [];
  for (let i = 0; i < rect.length; i++) {
    const a = rect[i]!, b = rect[(i + 1) % rect.length]!, va = value(a), vb = value(b);
    if (va >= 0) halfPlane.push(a);
    if ((va < 0 && vb > 0) || (va > 0 && vb < 0)) {
      const t = va / (va - vb);
      halfPlane.push(lerp(a, b, t));
    }
  }
  if (halfPlane.length < 3) return [];
  const result = polygonClipping.intersection([clipPoly(rings)], [clipPoly([halfPlane])]);
  return result.map(xyRings);
}

/**
 * Clip rendered and collidable wall bands out of shaft interiors. Side planes remain on
 * the shaft boundary; crossing source/envelope walls are split at that boundary and only
 * their portions inside the swept head/body volume are removed.
 */
export function cutWallsByVoids(walls: WallSeg[], voids: { rings: XY[][]; bottom: (p: XY) => number; top: (p: XY) => number }[]): WallSeg[] {
  return wallVoidCutter(voids)(walls);
}

// Prepare immutable void geometry once when several batches share the same openings.
function wallVoidCutter(voids: Parameters<typeof cutWallsByVoids>[1]) {
  const cross = (a: XY, b: XY) => a.x * b.y - a.y * b.x;
  const distanceToSegment = (p: XY, a: XY, b: XY) => {
    const d = sub(b, a), l2 = d.x * d.x + d.y * d.y || 1;
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * d.x + (p.y - a.y) * d.y) / l2));
    return len(sub(p, lerp(a, b, t)));
  };
  const inside = (p: XY, rings: XY[][]) => pointInRings(p, rings) && rings.every((ring) =>
    ring.every((a, i) => distanceToSegment(p, a, ring[(i + 1) % ring.length]!) > 1e-5));
  const boundedVoids = voids.map((v) => {
    const pts = v.rings.flat();
    return { ...v, minX: Math.min(...pts.map((p) => p.x)), maxX: Math.max(...pts.map((p) => p.x)), minY: Math.min(...pts.map((p) => p.y)), maxY: Math.max(...pts.map((p) => p.y)) };
  });
  const profileAt = (w: WallSeg, t: number) => ({
    bottom: w.profile ? w.profile.bottomA + (w.profile.bottomB - w.profile.bottomA) * t : w.zMin,
    top: w.profile ? w.profile.topA + (w.profile.topB - w.profile.topA) * t : w.zMax,
  });
  const surfaceAt = (w: WallSeg, t: number) => w.surfaceBase ? w.surfaceBase.a + (w.surfaceBase.b - w.surfaceBase.a) * t : w.zMin;
  const positiveInterval = (a: number, b: number, threshold = 0.015): [number, number] | null => {
    const da = a - threshold, db = b - threshold;
    if (da > 0 && db > 0) return [0, 1];
    if (da <= 0 && db <= 0) return null;
    const t = da / (da - db);
    return da > 0 ? [0, t] : [t, 1];
  };
  return (walls: WallSeg[]): WallSeg[] => {
    const result: WallSeg[] = [];
    for (const w of walls) {
      const direction = sub(w.b, w.a), cuts = [0, 1];
      const minX = Math.min(w.a.x, w.b.x), maxX = Math.max(w.a.x, w.b.x), minY = Math.min(w.a.y, w.b.y), maxY = Math.max(w.a.y, w.b.y);
      const candidates = boundedVoids.filter((v) => v.maxX >= minX && v.minX <= maxX && v.maxY >= minY && v.minY <= maxY);
      if (!candidates.length) {
        result.push(w);
        continue;
      }
      for (const v of candidates) for (const ring of v.rings) for (let i = 0; i < ring.length; i++) {
        const c = ring[i]!, edge = sub(ring[(i + 1) % ring.length]!, c), denominator = cross(direction, edge);
        if (Math.abs(denominator) < 1e-10) continue;
        const offset = sub(c, w.a), t = cross(offset, edge) / denominator, u = cross(offset, direction) / denominator;
        if (t > 1e-8 && t < 1 - 1e-8 && u >= -1e-8 && u <= 1 + 1e-8) cuts.push(t);
      }
      // min/max of two affine heights is piecewise affine. Split at each height
      // crossing before clipping bands; interpolating endpoint min/max over the
      // whole wall otherwise removes a long triangular wedge outside the void.
      const wa = profileAt(w, 0), wb = profileAt(w, 1);
      for (const v of candidates) for (const height of [v.bottom, v.top]) {
        const va = height(w.a), vb = height(w.b);
        for (const [a, b] of [[wa.bottom - va, wb.bottom - vb], [wa.top - va, wb.top - vb]]) {
          if (a! * b! < 0) cuts.push(a! / (a! - b!));
        }
      }
      cuts.sort((a, b) => a - b);
      const unique = cuts.filter((t, i) => !i || t - cuts[i - 1]! > 1e-7);
      const intervals = unique.slice(0, -1).map((from, i) => {
        const to = unique[i + 1]!, mid = lerp(w.a, w.b, (from + to) / 2);
        const p = lerp(w.a, w.b, from), q = lerp(w.a, w.b, to), ba = profileAt(w, from), bb = profileAt(w, to);
        const active = candidates.filter((v) => {
          if (!inside(mid, v.rings)) return false;
          const aboveBottom = positiveInterval(ba.top - v.bottom(p), bb.top - v.bottom(q));
          const belowTop = positiveInterval(v.top(p) - ba.bottom, v.top(q) - bb.bottom);
          return !!aboveBottom && !!belowTop && Math.min(aboveBottom[1], belowTop[1]) - Math.max(aboveBottom[0], belowTop[0]) > 1e-8;
        });
        return { from, to, active };
      });
      // Preserve untouched source walls exactly: no subdivision, profile conversion, or UV drift.
      if (!intervals.some((part) => part.active.length)) {
        result.push(w);
        continue;
      }
      const appendUncut = (from: number, to: number) => {
        const a = profileAt(w, from), b = profileAt(w, to), u0 = surfaceAt(w, from), u1 = surfaceAt(w, to);
        const slice: WallSeg = { ...w, a: lerp(w.a, w.b, from), b: lerp(w.a, w.b, to), zMin: w.zMin, zMax: w.zMax };
        if (w.profile) slice.profile = { bottomA: a.bottom, bottomB: b.bottom, topA: a.top, topB: b.top };
        if (u0 !== undefined && u1 !== undefined) slice.surfaceBase = { a: u0, b: u1 };
        result.push(slice);
      };
      for (let ci = 0; ci + 1 < unique.length; ci++) {
        const part = intervals[ci]!, from = part.from, to = part.to;
        if (!part.active.length) {
          appendUncut(from, to);
          continue;
        }
        {
          const t0 = from, t1 = to;
          const p = lerp(w.a, w.b, t0), q = lerp(w.a, w.b, t1), mid = lerp(p, q, 0.5);
          type Band = { u0: number; u1: number; bottomA: number; bottomB: number; topA: number; topB: number };
          let pieces: Band[] = [{ u0: 0, u1: 1, bottomA: profileAt(w, t0).bottom, bottomB: profileAt(w, t1).bottom, topA: profileAt(w, t0).top, topB: profileAt(w, t1).top }];
          const valid = (band: Band): Band[] => {
            const ha = band.topA - band.bottomA - 0.015, hb = band.topB - band.bottomB - 0.015;
            if (ha > 0 && hb > 0) return [band];
            if (ha <= 0 && hb <= 0) return [];
            const crossAt = ha / (ha - hb), lo = ha > 0 ? 0 : crossAt, hi = ha > 0 ? crossAt : 1;
            const lerpBand = (a: number, b: number, t: number) => a + (b - a) * t;
            return [{
              u0: lerpBand(band.u0, band.u1, lo), u1: lerpBand(band.u0, band.u1, hi),
              bottomA: lerpBand(band.bottomA, band.bottomB, lo), bottomB: lerpBand(band.bottomA, band.bottomB, hi),
              topA: lerpBand(band.topA, band.topB, lo), topB: lerpBand(band.topA, band.topB, hi),
            }];
          };
          for (const v of part.active) {
            if (!inside(mid, v.rings)) continue;
            pieces = pieces.flatMap((piece) => {
              const pa = lerp(p, q, piece.u0), pb = lerp(p, q, piece.u1);
              const vbA = v.bottom(pa), vbB = v.bottom(pb), vtA = v.top(pa), vtB = v.top(pb);
              const lower = { ...piece, topA: Math.min(piece.topA, vbA), topB: Math.min(piece.topB, vbB) };
              const upper = { ...piece, bottomA: Math.max(piece.bottomA, vtA), bottomB: Math.max(piece.bottomB, vtB) };
              return [...valid(lower), ...valid(upper)];
            });
          }
          for (const piece of pieces) {
            const s0 = t0 + (t1 - t0) * piece.u0, s1 = t0 + (t1 - t0) * piece.u1;
            const a = lerp(w.a, w.b, s0), b = lerp(w.a, w.b, s1);
            const surfaceA = surfaceAt(w, s0), surfaceB = surfaceAt(w, s1);
            result.push({ ...w, a, b, zMin: Math.min(piece.bottomA, piece.bottomB), zMax: Math.max(piece.topA, piece.topB), finish: w.finish ?? "shaft", profile: { bottomA: piece.bottomA, bottomB: piece.bottomB, topA: piece.topA, topB: piece.topB }, surfaceBase: { a: surfaceA, b: surfaceB } });
          }
        }
      }
    }
    return result;
  };
}

/** Clip an affine roof at the street underside without changing its pitch. */
function cropUndergroundRoof(s: Soffit, top: number): Soffit[] {
  const out: XY[][] = [];
  // Shaft footprints have no interior holes before clearance carving.
  for (const ring of s.rings) {
    const result: XY[] = [];
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i]!, b = ring[(i + 1) % ring.length]!;
      const za = soffitHeight(s, a), zb = soffitHeight(s, b);
      if (za <= top) result.push(a);
      if ((za <= top) !== (zb <= top)) result.push(lerp(a, b, (top - za) / (zb - za)));
    }
    if (result.length >= 3) out.push(result);
  }
  return out.length ? [{ ...s, rings: out }] : [];
}

/**
 * Floor under rooms carved out of a walkable floor outline (#221). The source outline has the room
 * as an inner ring, but a room (restricted, office, toilet) is not a walkable slab, so the hole showed
 * as a black void. This returns the part of each such room that no walkable polygon at its level covers,
 * minus stair/escalator openings. Render-only: it is not in lv.slabs, so WalkWorld and the walk proxies
 * are unchanged. Not called by buildLayout, so the layout output itself is byte-identical.
 */
export function roomFloorFill(layout: Layout, plan: Plan): SlabPoly[] {
  const out: SlabPoly[] = [];
  for (const lv of layout.levels) {
    const rooms = lv.rooms.filter((r) => r.role === "room" || r.role === "office" || r.role === "toilet");
    if (!rooms.length) continue;
    const planLevel = plan.levels.find((p) => p.label === lv.label);
    // linkStrips are drawn only underground (build.ts pads mesh), so only those count as cover.
    // Only rooms inside a public floor outline: a room outside every floor outline is not a hole.
    const floorOutlines = (planLevel?.spaces ?? []).filter((s) => spaceRole(s) === "floor").map((s) => s.rings[0]!);
    const walk = [...lv.slabs, ...layout.pads, ...layout.linkStrips.filter((s) => s.z < -0.5), ...layout.streetPads].filter((s) => Math.abs(s.z - lv.z) < 0.01);
    const cover: ClipPolygon[] = walk.map((s) => clipPoly(s.rings));
    for (const { space } of rooms) {
      const room = clipPoly(space.rings);
      const c = centroid(space.rings[0]!);
      if (!floorOutlines.some((ring) => pointInRing(c, ring))) continue;
      const gap = cover.length ? polygonClipping.difference(room, ...cover) : [room];
      const pieces: SlabPoly[] = gap.map((poly, i) => ({ spaceId: `room-floor:${space.id}:${i}`, rings: xyRings(poly), z: lv.z, kind: "slab", fare: null, category: space.category }));
      out.push(...cutStairwells(pieces, layout.runs));
    }
  }
  return out;
}

export function centroid(r: XY[]): XY {
  let x = 0;
  let y = 0;
  const n = r.length - (r.length > 1 && r[0]!.x === r[r.length - 1]!.x && r[0]!.y === r[r.length - 1]!.y ? 1 : 0);
  for (let i = 0; i < n; i++) (x += r[i]!.x), (y += r[i]!.y);
  return { x: x / n, y: y / n };
}

function mergeCollinear(walls: WallSeg[]): WallSeg[] {
  return walls.filter((w) => len(sub(w.b, w.a)) > 0.05);
}

// ---------------------------------------------------------------- walk surfaces (analytic collision)
export interface WalkSurface {
  kind: "slab" | "run";
  /** for slabs */
  rings?: XY[][];
  z?: number;
  /** for runs */
  run?: Run;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export class WalkWorld {
  private readonly surfaces: WalkSurface[] = [];
  private readonly walls: WallSeg[] = [];
  private readonly cell = 4;
  private readonly grid = new Map<string, number[]>();
  private readonly wallGrid = new Map<string, number[]>();

  constructor(layout: Layout) {
    for (const lv of layout.levels) for (const s of lv.slabs) this.addSlab(s);
    for (const p of layout.pads) this.addSlab(p);
    for (const r of layout.runs) {
      const hw = r.width / 2 + 0.05;
      this.add({ kind: "run", run: r, minX: Math.min(r.a.x, r.b.x) - hw, minY: Math.min(r.a.y, r.b.y) - hw, maxX: Math.max(r.a.x, r.b.x) + hw, maxY: Math.max(r.a.y, r.b.y) + hw });
    }
    for (const lv of layout.levels) for (const w of lv.walls) this.addWall(w);
    for (const w of layout.runWalls) this.addWall(w);
    for (const w of railingWalls(layout)) this.addWall(w);
    for (const st of layout.linkStrips) this.addSlab(st);
    for (const st of layout.streetPads) this.addSlab(st);
  }

  addWalls(ws: WallSeg[]) {
    for (const w of ws) this.addWall(w);
  }

  addSlab(s: SlabPoly) {
    const ring = s.rings[0]!;
    this.add({ kind: "slab", rings: s.rings, z: s.z, minX: Math.min(...ring.map((p) => p.x)), minY: Math.min(...ring.map((p) => p.y)), maxX: Math.max(...ring.map((p) => p.x)), maxY: Math.max(...ring.map((p) => p.y)) });
  }
  private add(s: WalkSurface) {
    const i = this.surfaces.push(s) - 1;
    for (let gx = Math.floor(s.minX / this.cell); gx <= Math.floor(s.maxX / this.cell); gx++)
      for (let gy = Math.floor(s.minY / this.cell); gy <= Math.floor(s.maxY / this.cell); gy++) {
        const k = `${gx},${gy}`;
        const l = this.grid.get(k);
        if (l) l.push(i);
        else this.grid.set(k, [i]);
      }
  }
  private addWall(w: WallSeg) {
    const i = this.walls.push(w) - 1;
    for (let gx = Math.floor(Math.min(w.a.x, w.b.x) / this.cell); gx <= Math.floor(Math.max(w.a.x, w.b.x) / this.cell); gx++)
      for (let gy = Math.floor(Math.min(w.a.y, w.b.y) / this.cell); gy <= Math.floor(Math.max(w.a.y, w.b.y) / this.cell); gy++) {
        const k = `${gx},${gy}`;
        const l = this.wallGrid.get(k);
        if (l) l.push(i);
        else this.wallGrid.set(k, [i]);
      }
  }

  /** All ground heights under p. */
  heightsAt(p: XY): number[] {
    const slabs: number[] = [];
    const runs: number[] = [];
    for (const i of this.grid.get(`${Math.floor(p.x / this.cell)},${Math.floor(p.y / this.cell)}`) ?? []) {
      const s = this.surfaces[i]!;
      if (p.x < s.minX || p.x > s.maxX || p.y < s.minY || p.y > s.maxY) continue;
      if (s.kind === "slab") {
        if (pointInRings(p, s.rings!)) slabs.push(s.z!);
      } else {
        const r = s.run!;
        const ab = sub(r.b, r.a);
        const L2 = ab.x * ab.x + ab.y * ab.y || 1;
        const t = ((p.x - r.a.x) * ab.x + (p.y - r.a.y) * ab.y) / L2;
        if (t < 0 || t > 1) continue;
        const q = lerp(r.a, r.b, t);
        if (len(sub(p, q)) <= r.width / 2) runs.push(r.a.z + (r.b.z - r.a.z) * t);
      }
    }
    // stairwells are cut into the slab geometry itself (cutStairwells)
    return [...slabs, ...runs];
  }
  groundAt(p: XY, z: number, up = 0.45, down = 0.7): number | null {
    let best: number | null = null;
    for (const h of this.heightsAt(p)) if (h <= z + up && h >= z - down && (best === null || h > best)) best = h;
    return best;
  }

  /** Fraction t∈[0,1] along a→b of the first wall crossing at height z (camera occlusion), or 1. */
  firstWallHit(a: XY, b: XY, z: number): number {
    let best = 1;
    const minX = Math.min(a.x, b.x);
    const maxX = Math.max(a.x, b.x);
    const minY = Math.min(a.y, b.y);
    const maxY = Math.max(a.y, b.y);
    const seen = new Set<number>();
    for (let gx = Math.floor(minX / this.cell); gx <= Math.floor(maxX / this.cell); gx++)
      for (let gy = Math.floor(minY / this.cell); gy <= Math.floor(maxY / this.cell); gy++)
        for (const i of this.wallGrid.get(`${gx},${gy}`) ?? []) {
          if (seen.has(i)) continue;
          seen.add(i);
          const w = this.walls[i]!;
          if (z < w.zMin || z > w.zMax) continue;
          const rx = b.x - a.x;
          const ry = b.y - a.y;
          const sx = w.b.x - w.a.x;
          const sy = w.b.y - w.a.y;
          const den = rx * sy - ry * sx;
          if (Math.abs(den) < 1e-9) continue;
          const t = ((w.a.x - a.x) * sy - (w.a.y - a.y) * sx) / den;
          const u = ((w.a.x - a.x) * ry - (w.a.y - a.y) * rx) / den;
          if (t >= 0 && t < best && u >= 0 && u <= 1) best = t;
        }
    return best;
  }

  /** Push circle (p, radius) out of walls overlapping height band [z, z+1.7]. */
  resolveWalls(p: XY, z: number, radius: number): XY {
    let q = { ...p };
    for (let iter = 0; iter < 3; iter++) {
      const seen = new Set<number>();
      for (let gx = Math.floor((q.x - radius) / this.cell); gx <= Math.floor((q.x + radius) / this.cell); gx++)
        for (let gy = Math.floor((q.y - radius) / this.cell); gy <= Math.floor((q.y + radius) / this.cell); gy++)
          for (const i of this.wallGrid.get(`${gx},${gy}`) ?? []) {
            if (seen.has(i)) continue;
            seen.add(i);
            const w = this.walls[i]!;
            if (z + 1.7 < w.zMin || z + 0.3 > w.zMax || (w.bodyMax !== undefined && z > w.bodyMax) || (w.bodyMin !== undefined && z < w.bodyMin)) continue;
            const ab = sub(w.b, w.a);
            const L2 = ab.x * ab.x + ab.y * ab.y || 1;
            const t = Math.max(0, Math.min(1, ((q.x - w.a.x) * ab.x + (q.y - w.a.y) * ab.y) / L2));
            const c = lerp(w.a, w.b, t);
            const dv = sub(q, c);
            const d = len(dv);
            if (d < radius && d > 1e-6) q = { x: c.x + (dv.x / d) * radius, y: c.y + (dv.y / d) * radius };
          }
    }
    return q;
  }
}
