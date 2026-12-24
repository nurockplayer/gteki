/**
 * Stair walk detector: moves the visitor's body along each stair or escalator and lists what stands in it, where the
 * floor is missing and where the view leaves the built scene. Pure geometry on whatever the roots draw, in renderer
 * coordinates (y up); the command that builds a station and writes the report is tools/qa/stair-scan.ts.
 * Rows are suspects, not confirmed defects.
 */
import * as THREE from "three";
import { WALKER_BODY } from "@gteki/scene-api";
import { TriangleBvh, type Cull } from "../../../apps/web/src/explorer/triangleBvh.ts";
import { Exclusions, Soup, type Exclusion, type MeshRef, type Vec3 } from "./geometry-defects.ts";

/** Body cross-sections along the walking line. */
const STEP_M = 0.05;
/** How far to the side the clearance table looks. */
export const CLEARANCE_REACH_M = 1.5;
/** A step's front edge may cross the walking line askew: the floor this far ahead and behind counts as the same step. */
const TREAD_WINDOW_M = 0.15;
/** A part that enters the body by less than this only brushes it: the baked line keeps the body's radius from walls, give or take its grid. */
const BRUSH_M = 0.01;
/** Grid of the floor check, and how far to each side it goes when no wall ends it. */
const FLOOR_STEP_M = 0.1, FLOOR_REACH_M = 6;
/** The floor of a flight is checked this far past its first and last step (as stations/ikebukuro/test/drawn-stairs.ts). */
export const LANDING_M = 1.2;
/** Directions per eye: one per 4 degrees. An opening that no such ray enters is not seen. */
const RAY_STEP_DEG = 4;
/** Eyes stand this far apart along a flight. */
const EYE_STEP_M = 1;
const SIGHT_M = 1000;
/** A smaller opening (17 cm square) is a crack: counted, not listed. */
const MIN_OPENING_M2 = 0.03;
/** Missing floor beside the body is looked at from eyes this near. */
const GAP_SIGHT_M = 8;
/** An opening farther than this from the flight belongs to the hall around it, not to the stair. */
export const BESIDE_M = 4;
/** Openings (or missing floor) closer than this are one defect. */
const CLUSTER_M = 1;

export interface StairLine {
  id: string; mode: string;
  /** The line the visitor walks, renderer coordinates. */
  points: readonly THREE.Vector3[];
  /** Height of the street when the connector comes near it: the explorer draws the sky there, so the view may leave the scene above it. */
  streetY: number | null;
}
interface RowBase {
  connector: string; position: Vec3; mesh: MeshRef | null;
  /** 0 to 1, for the order of the list: how deep the part is in the body, or the hole's area up to 1 m² (1 when the body itself has no floor). */
  score: number;
}
export interface ObstructionRow extends RowBase {
  kind: "obstruction";
  /** Smallest plan distance from the walking line to the part. */
  distanceM: number;
  /** Length of the walking line on which the part is inside the body. */
  lengthM: number;
  /** Other meshes of the same object inside the body at the same place. */
  also: string[];
}
export interface FloorGapRow extends RowBase { kind: "floor-gap"; areaM2: number; lengthM: number; widthM: number; /** Drop to the drawn surface under the gap; null when nothing is drawn there. */ dropM: number | null }
export interface VoidRow extends RowBase { kind: "void"; side: "beside" | "above" | "below"; areaM2: number; seenFromM: number; eyes: number }
export type StairRow = ObstructionRow | FloorGapRow | VoidRow;
export interface Clearance { connector: string; mode: string; lengthM: number; clearanceM: number | null; position: Vec3 | null; mesh: MeshRef | null; /** The same for the rails the explorer generates (connectors and stairwell guards), which #2387 lists. */ generatedRailM: number | null; generatedRailAt: Vec3 | null }
export interface StairScan { rows: StairRow[]; clearance: Clearance[]; excluded: Exclusion[]; meshes: number; triangles: number }

interface Hit { t: number; triangle: number }

/**
 * Glass: what lies behind it stays visible. The Astra skin's glass keeps opacity 1 and mixes its 21 to 64 % in the shader
 * (astraSkin.ts), so its name tells. A cut-out texture is not known here: its shape counts as solid.
 */
const seeThrough = (m: THREE.Material) => (m.transparent && m.opacity < 1) || (m as THREE.MeshPhysicalMaterial).transmission > 0 || m.name.startsWith("astra-glass");

/** Every drawn triangle in one ray tree. */
class Drawn {
  private readonly tree: TriangleBvh;
  /** The triangles that stop a view, by the side they are drawn from, for `blocked`. */
  private readonly sided: readonly (readonly [Cull, TriangleBvh])[];
  private readonly found: number[] = [];
  constructor(readonly soup: Soup) {
    const { p, count } = soup, position = { count: count * 3, getX: (i: number) => p[i * 3]!, getY: (i: number) => p[i * 3 + 1]!, getZ: (i: number) => p[i * 3 + 2]! };
    this.tree = TriangleBvh.build(position, null);
    this.sided = ([[THREE.FrontSide, "front-only"], [THREE.BackSide, "back-only"], [THREE.DoubleSide, "both"]] as const).map(([side, cull]) => {
      const corners: number[] = [];
      for (let t = 0; t < count; t++) if (soup.of(t).material.side === side && !seeThrough(soup.of(t).material)) corners.push(t * 3, t * 3 + 1, t * 3 + 2);
      return [cull, TriangleBvh.build(position, { count: corners.length, getX: (i) => corners[i]! })] as const;
    });
  }
  /** Whether anything drawn stops the view, without looking for the nearest. */
  blocked(o: THREE.Vector3, d: THREE.Vector3): boolean {
    return this.sided.some(([cull, tree]) => tree.anyHit(o.x, o.y, o.z, d.x * SIGHT_M, d.y * SIGHT_M, d.z * SIGHT_M, cull));
  }
  box(min: THREE.Vector3, max: THREE.Vector3): readonly number[] {
    this.found.length = 0;
    this.tree.boxCandidates(min.x, min.y, min.z, max.x, max.y, max.z, this.found);
    return this.found;
  }
  /** Hits along o + t·d (d of unit length), nearest first. A face seen from its culled side is not drawn, so it is no hit unless `anySide`. */
  hits(o: THREE.Vector3, d: THREE.Vector3, far: number, anySide = false): Hit[] {
    const { p, n } = this.soup, out: Hit[] = [];
    this.found.length = 0;
    this.tree.rayCandidates(o.x, o.y, o.z, d.x, d.y, d.z, far, this.found);
    for (const i of this.found) {
      const facing = n[i * 3]! * d.x + n[i * 3 + 1]! * d.y + n[i * 3 + 2]! * d.z;
      if (Math.abs(facing) < 1e-9) continue;
      const side = this.soup.of(i).material.side;
      if (!anySide && side !== THREE.DoubleSide && (side === THREE.BackSide ? facing < 0 : facing > 0)) continue;
      const a = i * 9, t = (n[i * 3]! * (p[a]! - o.x) + n[i * 3 + 1]! * (p[a + 1]! - o.y) + n[i * 3 + 2]! * (p[a + 2]! - o.z)) / facing;
      if (t < 0 || t > far) continue;
      if (inTriangle(p, n, i, o.x + d.x * t, o.y + d.y * t, o.z + d.z * t)) out.push({ t, triangle: i });
    }
    return out.sort((a, b) => a.t - b.t);
  }
  /** The first hit, looked for in growing distances so a clear view does not collect the whole station. */
  first(o: THREE.Vector3, d: THREE.Vector3, far: number, throughGlass = false): Hit | null {
    for (let reach = Math.min(2, far); ; reach = Math.min(far, reach * 4)) {
      const hit = this.hits(o, d, reach).find((h) => !throughGlass || !seeThrough(this.soup.of(h.triangle).material));
      if (hit) return hit;
      if (reach >= far) return null;
    }
  }
}

/** Whether a point of triangle `i`'s plane lies inside it, with room for rounding at a shared edge. */
function inTriangle(p: Float64Array, n: Float64Array, i: number, x: number, y: number, z: number): boolean {
  const nx = n[i * 3]!, ny = n[i * 3 + 1]!, nz = n[i * 3 + 2]!;
  for (let k = 0; k < 3; k++) {
    const a = i * 9 + k * 3, b = i * 9 + ((k + 1) % 3) * 3;
    const ex = p[b]! - p[a]!, ey = p[b + 1]! - p[a + 1]!, ez = p[b + 2]! - p[a + 2]!, qx = x - p[a]!, qy = y - p[a + 1]!, qz = z - p[a + 2]!;
    if (nx * (ey * qz - ez * qy) + ny * (ez * qx - ex * qz) + nz * (ex * qy - ey * qx) < -1e-5 * Math.hypot(ex, ey, ez)) return false;
  }
  return true;
}

/** The part of a polygon (xyz triples) where a·p >= c. */
function clip(q: number[], ax: number, ay: number, az: number, c: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < q.length; i += 3) {
    const j = (i + 3) % q.length, di = ax * q[i]! + ay * q[i + 1]! + az * q[i + 2]! - c, dj = ax * q[j]! + ay * q[j + 1]! + az * q[j + 2]! - c;
    if (di >= 0) out.push(q[i]!, q[i + 1]!, q[i + 2]!);
    if (di >= 0 !== dj >= 0) { const t = di / (di - dj); out.push(q[i]! + (q[j]! - q[i]!) * t, q[i + 1]! + (q[j + 1]! - q[i + 1]!) * t, q[i + 2]! + (q[j + 2]! - q[i + 2]!) * t); }
  }
  return out;
}

/** Nearest point of a polygon to (x, z) in plan, with its height; distance 0 when the point is inside it. */
function nearestInPlan(q: readonly number[], x: number, z: number): { d: number; at: Vec3 } {
  let d = Infinity, at: Vec3 = [x, q[1]!, z], left = false, right = false, area = 0;
  for (let i = 0; i < q.length; i += 3) {
    const j = (i + 3) % q.length, ex = q[j]! - q[i]!, ez = q[j + 2]! - q[i + 2]!, l2 = ex * ex + ez * ez;
    const t = l2 ? Math.min(1, Math.max(0, ((x - q[i]!) * ex + (z - q[i + 2]!) * ez) / l2)) : 0, px = q[i]! + ex * t, pz = q[i + 2]! + ez * t;
    const e = Math.hypot(px - x, pz - z);
    if (e < d) { d = e; at = [px, q[i + 1]! + (q[j + 1]! - q[i + 1]!) * t, pz]; }
    const side = ex * (z - q[i + 2]!) - ez * (x - q[i]!);
    if (side > 1e-12) left = true; else if (side < -1e-12) right = true;
    area += q[i]! * q[j + 2]! - q[j]! * q[i + 2]!;
  }
  return left !== right && Math.abs(area) > 1e-9 ? { d: 0, at: [x, at[1], z] } : { d, at };
}

interface Section { at: THREE.Vector3; /** Plan direction of the walk. */ along: THREE.Vector3; s: number; /** Drawn floor under the line; the line's own height where there is none. */ floor: number; hasFloor: boolean }

/** Cross-sections of the walk every STEP_M. */
function sections(points: readonly THREE.Vector3[]): Section[] {
  const at: THREE.Vector3[] = [points[0]!.clone()], s = [0];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!, b = points[i]!, plan = Math.hypot(b.x - a.x, b.z - a.z), n = Math.ceil(plan / STEP_M);
    for (let k = 1; k <= n; k++) { at.push(a.clone().lerp(b, k / n)); s.push(s.at(-1)! + plan / n); }
  }
  // The direction over 0.3 m each way: the baked line has short jogs, and a corner turns through its sections one by one.
  const reach = Math.round(WALKER_BODY.radiusM / STEP_M);
  return at.map((p, i) => {
    const along = at[Math.min(at.length - 1, i + reach)]!.clone().sub(at[Math.max(0, i - reach)]!).setY(0).normalize();
    return { at: p, along, s: s[i]!, floor: p.y, hasFloor: false };
  });
}

const DOWN = new THREE.Vector3(0, -1, 0);
const vec3 = (v: THREE.Vector3): Vec3 => [v.x, v.y, v.z];

/** The drawn floor nearest to height `y` at a plan point, within one step up or down. */
function floorAt(drawn: Drawn, x: number, y: number, z: number): number | null {
  const reach = WALKER_BODY.stepUpM;
  let best: number | null = null;
  for (const hit of drawn.hits(new THREE.Vector3(x, y + reach, z), DOWN, 2 * reach)) {
    const h = y + reach - hit.t;
    if (Math.abs(drawn.soup.n[hit.triangle * 3 + 1]!) > 0.5 && (best === null || Math.abs(h - y) < Math.abs(best - y))) best = h;
  }
  return best;
}

/** First and last section of the climb, a landing past each end; null for a line that stays level. */
function flightRange(walk: readonly Section[]): [number, number] | null {
  const reach = Math.round(0.3 / STEP_M);
  let first = -1, last = -1;
  walk.forEach((_, i) => {
    if (Math.abs(walk[Math.min(walk.length - 1, i + reach)]!.at.y - walk[Math.max(0, i - reach)]!.at.y) < 0.08) return;
    if (first < 0) first = i;
    last = i;
  });
  if (first < 0) return null;
  const from = walk[first]!.s - LANDING_M, to = walk[last]!.s + LANDING_M;
  return [walk.findIndex((w) => w.s >= from), walk.findLastIndex((w) => w.s <= to)];
}

/** Connector steel and stairwell guards; the treads merged with the steel lie under the body. */
const GENERATED_RAIL = /(^|\/)connectors\/|greybox-stairwell-rail/;

function bodyClearance(drawn: Drawn, line: StairLine, walk: readonly Section[], excluded: Exclusions): { rows: ObstructionRow[]; clearance: Clearance } {
  const { soup } = drawn, window = Math.round(TREAD_WINDOW_M / STEP_M), min = new THREE.Vector3(), max = new THREE.Vector3();
  type Near = { d: number; at: Vec3; mesh: MeshRef };
  const parts = new Map<string, (Near & { to: number; sections: number; names: Set<string> })[]>();
  let near: Near | undefined, rail: Near | undefined;
  walk.forEach((w, i) => {
    const around = walk.slice(Math.max(0, i - window), i + window + 1).map((x) => x.floor);
    // The next step's edge may already be under the body, but its top is over the step the visitor stands on.
    const low = Math.max(...around) + WALKER_BODY.bodyBottomM, high = w.floor + WALKER_BODY.bodyTopM;
    if (high <= low) return;
    min.set(w.at.x - CLEARANCE_REACH_M, low, w.at.z - CLEARANCE_REACH_M); max.set(w.at.x + CLEARANCE_REACH_M, high, w.at.z + CLEARANCE_REACH_M);
    const { along } = w, here = along.x * w.at.x + along.z * w.at.z;
    const inside = new Map<string, Near & { names: Set<string> }>();
    for (const t of drawn.box(min, max)) {
      let q = Array.from(soup.p.subarray(t * 9, t * 9 + 9));
      for (const [x, y, z, c] of [[0, 1, 0, low], [0, -1, 0, -high], [along.x, 0, along.z, here - STEP_M], [-along.x, 0, -along.z, -here - STEP_M]] as const) if (q.length) q = clip(q, x, y, z, c);
      if (!q.length) continue;
      const { d, at } = nearestInPlan(q, w.at.x, w.at.z), mesh = soup.of(t).ref;
      if (d >= CLEARANCE_REACH_M) continue;
      if (!near || d < near.d) near = { d, at, mesh };
      if (GENERATED_RAIL.test(mesh.path) && (!rail || d < rail.d)) rail = { d, at, mesh };
      if (d >= WALKER_BODY.radiusM) continue;
      // One object (a kit stair, an escalator) is several meshes, one per finish: they make one row.
      const key = mesh.path.slice(0, mesh.path.lastIndexOf("/")), known = inside.get(key), names = known?.names ?? new Set();
      names.add(mesh.path);
      if (!known || d < known.d) inside.set(key, { d, at, mesh, names });
    }
    for (const [key, { d, at, mesh, names }] of inside) {
      const list = parts.get(key) ?? [], part = list.at(-1);
      if (!part || w.s - part.to > CLUSTER_M) list.push({ mesh, d, at, to: w.s, sections: 1, names: new Set(names) });
      else { part.to = w.s; part.sections++; for (const name of names) part.names.add(name); if (d < part.d) Object.assign(part, { d, at, mesh }); }
      parts.set(key, list);
    }
  });
  return {
    rows: [...parts.values()].flat().flatMap((p): ObstructionRow[] => {
      if (p.d > WALKER_BODY.radiusM - BRUSH_M) { excluded.add("obstruction", `enters the body by less than ${BRUSH_M * 100} cm`, 0, `${line.id} ${p.mesh.path}`); return []; }
      return [{ kind: "obstruction", connector: line.id, position: p.at, mesh: p.mesh, score: 1 - p.d / WALKER_BODY.radiusM, distanceM: p.d, lengthM: p.sections * STEP_M, also: [...p.names].filter((name) => name !== p.mesh.path) }];
    }),
    clearance: { connector: line.id, mode: line.mode, lengthM: walk.at(-1)!.s, clearanceM: near?.d ?? null, position: near?.at ?? null, mesh: near?.mesh ?? null, generatedRailM: rail?.d ?? null, generatedRailAt: rail?.at ?? null },
  };
}

interface Missing { at: THREE.Vector3; drop: number | null; onLine: boolean; s: number; w: number }

/** Plan distance to the first wall beside a section: something that stands at both knee and head height. */
function wallBeside(drawn: Drawn, from: THREE.Vector3, out: THREE.Vector3): number {
  const at = (h: number) => drawn.hits(from.clone().setY(from.y + h), out, FLOOR_REACH_M, true).map((hit) => hit.t);
  const knee = at(0.6);
  return at(1.6).find((d) => knee.some((k) => Math.abs(k - d) < 0.4)) ?? Infinity;
}

function floorGaps(drawn: Drawn, line: StairLine, walk: readonly Section[], range: readonly [number, number], excluded: Exclusions): FloorGapRow[] {
  const missing: Missing[] = [], out = new THREE.Vector3();
  const eyes = walk.slice(range[0], range[1] + 1).filter((_, i) => i % Math.round(EYE_STEP_M / STEP_M) === 0).map((w) => w.at.clone().setY(w.floor + WALKER_BODY.eyeM));
  /** Whether a visitor on the flight looks through this point past the built scene. */
  const seenThrough = (p: THREE.Vector3) => eyes.some((eye) => eye.y > p.y && eye.distanceTo(p) < GAP_SIGHT_M && !drawn.blocked(eye, p.clone().sub(eye).normalize()));
  const drop = (p: THREE.Vector3): number | null => drawn.first(p, DOWN, SIGHT_M)?.t ?? null;
  for (let i = range[0]; i <= range[1]; i += Math.round(FLOOR_STEP_M / STEP_M)) {
    const w = walk[i]!, base = w.at.clone().setY(w.floor);
    if (!w.hasFloor) missing.push({ at: base, drop: drop(base), onLine: true, s: w.s, w: 0 });
    for (const side of [1, -1]) {
      out.set(-w.along.z * side, 0, w.along.x * side);
      const wall = wallBeside(drawn, base, out);
      let height = w.floor, run: Missing[] = [];
      const close = () => { missing.push(...run); run = []; };
      for (let d = FLOOR_STEP_M; ; d += FLOOR_STEP_M) {
        if (d >= wall) { close(); break; }
        if (d > FLOOR_REACH_M) break;
        const p = base.clone().addScaledVector(out, d), h = floorAt(drawn, p.x, height, p.z);
        if (h !== null) { height = h; close(); continue; }
        p.y = height;
        run.push({ at: p, drop: drop(p), onLine: d < WALKER_BODY.radiusM, s: w.s, w: d * side });
      }
      // Missing floor that neither more floor nor a wall ends is an open side of the flight, not a hole in it, except under the body.
      missing.push(...run.filter((m) => m.onLine));
      run = run.filter((m) => !m.onLine);
      if (run.length) excluded.add("floor-gap", "open side: no floor and no wall further out", run.length * FLOOR_STEP_M ** 2, line.id);
    }
  }
  return groups(missing, (a, b) => Math.abs(a.s - b.s) < 0.25 && Math.abs(a.w - b.w) < 0.25).flatMap((group): FloorGapRow[] => {
    const areaM2 = group.length * FLOOR_STEP_M ** 2, drops = group.map((m) => m.drop);
    const span = (values: number[]) => Math.max(...values) - Math.min(...values) + FLOOR_STEP_M;
    if (!group.some((m) => m.onLine) && !drops.includes(null)) {
      excluded.add("floor-gap", "beside the body, a drawn surface below: an open stairwell or a lower floor", areaM2, line.id);
      return [];
    }
    if (!group.some((m) => m.onLine) && !group.some((m) => seenThrough(m.at))) {
      excluded.add("floor-gap", "beside the body, nothing straight below, but every view through it ends on a drawn face", areaM2, line.id);
      return [];
    }
    const at = group.reduce((sum, m) => sum.add(m.at), new THREE.Vector3()).divideScalar(group.length);
    return [{ kind: "floor-gap", connector: line.id, position: vec3(at), mesh: null, score: group.some((m) => m.onLine) ? 1 : Math.min(1, areaM2), areaM2, lengthM: span(group.map((m) => m.s)), widthM: span(group.map((m) => m.w)), dropM: drops.includes(null) ? null : Math.max(...(drops as number[])) }];
  });
}

/** Items joined through neighbours. */
function groups<T>(items: readonly T[], near: (a: T, b: T) => boolean): T[][] {
  const left = new Set(items), out: T[][] = [];
  for (const item of items) {
    if (!left.delete(item)) continue;
    const group = [item];
    for (const a of group) for (const b of left) if (near(a, b)) { left.delete(b); group.push(b); }
    out.push(group);
  }
  return out;
}

const COLUMNS = 360 / RAY_STEP_DEG, ROWS = 180 / RAY_STEP_DEG;
/** Unit directions on a longitude and latitude grid, and the solid angle of each. */
const DIRECTIONS = Array.from({ length: COLUMNS * ROWS }, (_, i) => {
  const lat = ((Math.floor(i / COLUMNS) + 0.5) / ROWS - 0.5) * Math.PI, lon = ((i % COLUMNS) / COLUMNS) * 2 * Math.PI;
  return { d: new THREE.Vector3(Math.cos(lat) * Math.cos(lon), Math.sin(lat), Math.cos(lat) * Math.sin(lon)), sr: Math.cos(lat) * (Math.PI / ROWS) ** 2 };
});
const neighbours = (i: number): number[] => {
  const row = Math.floor(i / COLUMNS), column = i % COLUMNS;
  return [row * COLUMNS + (column + 1) % COLUMNS, row * COLUMNS + (column + COLUMNS - 1) % COLUMNS, ...(row > 0 ? [i - COLUMNS] : []), ...(row < ROWS - 1 ? [i + COLUMNS] : [])];
};

interface Opening { at: THREE.Vector3; area: number; seenFrom: number; mesh: MeshRef; side: VoidRow["side"] }

function openings(drawn: Drawn, line: StairLine, walk: readonly Section[], range: readonly [number, number], excluded: Exclusions): VoidRow[] {
  const found: Opening[] = [], flight = walk.slice(range[0], range[1] + 1);
  for (let i = 0; i < flight.length; i += Math.round(EYE_STEP_M / STEP_M)) {
    const w = flight[i]!, eye = w.at.clone().setY(w.floor + WALKER_BODY.eyeM);
    const open = new Set<number>(), leaves = new Set<number>();
    DIRECTIONS.forEach(({ d }, k) => {
      if (drawn.blocked(eye, d)) return;
      leaves.add(k);
      if (line.streetY !== null && leavesAtStreet(eye, d, line.streetY, flight)) { excluded.add("void", "the exit to the street: the view leaves above street level", 0, line.id); return; }
      open.add(k);
    });
    for (const first of open) {
      open.delete(first);
      const cluster = [first], rim: Hit[] = [];
      for (const k of cluster) for (const m of neighbours(k)) {
        if (open.delete(m)) cluster.push(m);
        else if (!leaves.has(m)) { const hit = drawn.first(eye, DIRECTIONS[m]!.d, SIGHT_M, true); if (hit) rim.push(hit); }
      }
      if (!rim.length) continue;
      // The opening is as far away as the drawn parts around it.
      rim.sort((a, b) => a.t - b.t);
      const edge = rim[rim.length >> 1]!, centre = new THREE.Vector3();
      for (const k of cluster) centre.addScaledVector(DIRECTIONS[k]!.d, DIRECTIONS[k]!.sr);
      const direction = centre.normalize(), at = eye.clone().addScaledVector(direction, edge.t);
      const area = cluster.reduce((sum, k) => sum + DIRECTIONS[k]!.sr, 0) * edge.t ** 2;
      const beside = Math.min(...flight.map((f) => Math.hypot(f.at.x - at.x, f.at.z - at.z)));
      if (beside > BESIDE_M) { excluded.add("void", `an opening more than ${BESIDE_M} m from the flight: the hall, platform or street around it`, area, line.id); continue; }
      const nearest = flight.reduce((a, b) => (Math.hypot(b.at.x - at.x, b.at.z - at.z) < Math.hypot(a.at.x - at.x, a.at.z - at.z) ? b : a));
      found.push({ at, area, seenFrom: edge.t, mesh: drawn.soup.of(edge.triangle).ref, side: at.y > nearest.floor + 2 ? "above" : at.y < nearest.floor + 0.1 ? "below" : "beside" });
    }
  }
  return groups(found, (a, b) => a.at.distanceTo(b.at) < CLUSTER_M).flatMap((group): VoidRow[] => {
    const best = group.reduce((a, b) => (b.seenFrom < a.seenFrom ? b : a));
    const areaM2 = Math.max(...group.map((o) => o.area));
    if (areaM2 < MIN_OPENING_M2) { excluded.add("void", `a crack under ${MIN_OPENING_M2 * 1e4} cm²`, areaM2, line.id); return []; }
    return [{ kind: "void", connector: line.id, position: vec3(best.at), mesh: best.mesh, score: Math.min(1, areaM2), side: best.side, areaM2, seenFromM: best.seenFrom, eyes: group.length }];
  });
}

/** Whether a view that meets nothing rises over street level before it is BESIDE_M away from the flight. */
function leavesAtStreet(eye: THREE.Vector3, d: THREE.Vector3, streetY: number, flight: readonly Section[]): boolean {
  if (eye.y >= streetY) return true;
  if (d.y <= 0) return false;
  const t = (streetY - eye.y) / d.y, x = eye.x + d.x * t, z = eye.z + d.z * t;
  return flight.some((f) => Math.hypot(f.at.x - x, f.at.z - z) < BESIDE_M);
}

/** Walk every line through everything drawn under `roots`. A connector with a line for each direction gives each finding once. */
export function scanStairs(roots: readonly THREE.Object3D[], lines: readonly StairLine[]): StairScan {
  const excluded = new Exclusions(), soup = new Soup(roots, excluded), drawn = new Drawn(soup), rows: StairRow[] = [], clearance: Clearance[] = [];
  for (const line of lines) {
    const walk = sections(line.points);
    // The baked line can run up to half a metre over the steps; then the visitor stands on what is a step from the last floor.
    walk.forEach((w, i) => {
      const h = floorAt(drawn, w.at.x, w.at.y, w.at.z) ?? (walk[i - 1]?.hasFloor ? floorAt(drawn, w.at.x, walk[i - 1]!.floor, w.at.z) : null);
      if (h !== null) { w.floor = h; w.hasFloor = true; }
    });
    const body = bodyClearance(drawn, line, walk, excluded), range = flightRange(walk);
    clearance.push(body.clearance);
    rows.push(...body.rows);
    if (range) rows.push(...floorGaps(drawn, line, walk, range, excluded), ...openings(drawn, line, walk, range, excluded));
    else excluded.add("floor-gap", "the walking line stays level: no flight to check", 0, line.id);
  }
  const once = <T>(items: T[], same: (a: T, b: T) => boolean) => items.filter((item, i) => !items.slice(0, i).some((earlier) => same(earlier, item)));
  rows.sort((a, b) => b.score - a.score);
  clearance.sort((a, b) => (a.clearanceM ?? Infinity) - (b.clearanceM ?? Infinity));
  const apart = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  return {
    rows: once(rows, (a, b) => a.kind === b.kind && a.connector === b.connector && a.mesh?.path === b.mesh?.path && apart(a.position, b.position) < CLUSTER_M / 2),
    clearance: once(clearance, (a, b) => a.connector === b.connector), excluded: excluded.list(), meshes: new Set(soup.surfaces.map((s) => s.mesh)).size, triangles: soup.count,
  };
}
