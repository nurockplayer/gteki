/**
 * Bake-time corner clearance for published walking paths (draft for packages/godot/src). A Detour straight path can
 * bend so close to a collider that the walker's body (WALKER_BODY.radiusM) cannot follow it: the explorer's body
 * check blocks the avatar at a corner the audit's centreline accepts. This nudges only interior bend vertices, by
 * less than 0.32 m, and only where the body's measured clearance near the bend is under its radius and the nudge
 * measurably raises it. Endpoints, vertex count, storey, graph and runtime collision are unchanged; any doubt
 * returns the input path. Clearance is measured on the real collider meshes at body heights 0.5 m and 1.2 m with
 * horizontal radial rays (honouring probe.ignoreColliderHit), plus the scene's analytic walls.
 * Near a bend it is measured where the walker actually goes, not only on the drawn line: the Explorer's follower counts
 * a waypoint reached FOLLOW_TOL_M short of it and walks straight at the next one from there, so in each direction it
 * cuts the bend along a chord up to FOLLOW_TOL_M inside it. Both chords are scored with the two legs.
 * Shallow bends count too (a vertex over 1 cm off its neighbours' chord): a pair of 10 degree Recast vertices can turn
 * a corner as tightly as one 20 degree bend, and the body stalls on the leg just past them.
 */
import * as THREE from "three";
import { enuToRenderer } from "@gteki/geo";
import type { PolylinePoint } from "@gteki/navigation";
import { WALKER_BODY } from "@gteki/scene-api";
import { castCamera } from "../../../apps/web/src/explorer/raycast.ts";
import { auditPolyline, resampleAudit, wallsNear, type AuditCache, type SampleDetail, type SceneProbe } from "./route-clip-audit.ts";

type V3 = { x: number; y: number; z: number };

/** Heights above the path (ENU z) where the body is ray-tested. */
export const CLEARANCE_HEIGHTS_M = [0.5, 1.2] as const;
export const RADIUS_M = WALKER_BODY.radiusM;
/** Aim 2 cm past the radius so centimetre serialization cannot hand the gain back. The radius itself is unchanged. */
export const TARGET_M = RADIUS_M + 0.02;
/** Every correction stays strictly below this, measured in 3D from the input vertex. */
export const MAX_CORRECTION_M = 0.32;
const SHIFTS_M = [0.04, 0.08, 0.12, 0.16, 0.2, 0.24, 0.28, 0.31];
/**
 * The Explorer walker's waypoint reach tolerance (walkPath: a waypoint within 5 cm in plan counts as reached). Turning
 * there, it cuts each bend along a chord that starts this far short of the vertex: the worst case of its live track.
 */
export const FOLLOW_TOL_M = 0.05;
/** Smallest clearance gain that counts as a measurable improvement. */
const MIN_GAIN_M = 0.02;
const BEND_MIN_COS = Math.cos(20 * Math.PI / 180);
/**
 * A vertex more than this off the chord of its neighbours is a bend however shallow its turn. Recast puts shallow
 * vertices at portal corners, often in pairs that share one real turn, and the walker leaves each one aimed along
 * its next leg, so a leg grazing the corner is not covered by the drawn line's turn angle. Within a centimetre it
 * is a straight run (centimetre rounding), owned by the audit.
 */
const BEND_MIN_OFFSET_M = 0.01;
/** Scored stretch on each side of a bend, its sample spacing, and the coarser spacing for the rest of a moved segment. */
const WINDOW_M = 1.5, STEP_M = 0.15, FAR_STEP_M = 0.3;
/** Coarse radial rays per height, then halving refinements around the nearest hit. */
const RAYS = 32, REFINE = 3;
/** Steeper than 1:5 or a vertex step over 0.3 m is a stair or connector, never touched. */
const MAX_GRADE = 0.2, MAX_STEP_M = 0.3;
/** A moved vertex, and every sample of a moved segment, must stay this close to the floor it started on. */
const SAME_STOREY_M = 0.06;

export interface Clearance { m: number; push: { x: number; y: number } }
export interface ClearanceContext {
  readonly probe: SceneProbe;
  readonly targets: readonly { object: THREE.Object3D; box: THREE.Box3 | null }[];
  readonly twoSided: ReadonlySet<THREE.Object3D>;
  readonly cache: Map<string, Clearance>;
  readonly auditCache: AuditCache;
  /** Rays cast so far: the CPU cost the bake can report. */
  rays: number;
}
export interface MovedBend { index: number; from: V3; to: V3; shiftM: number; clearanceBeforeM: number; clearanceAfterM: number }
export interface CornerRefinement<P> {
  points: P[];
  moved: MovedBend[];
  /** Bends whose measured clearance (legs or the follower's chords) was under the radius. */
  flagged: number;
  /** Why a corrected path was dropped for the input, or null. */
  reverted: "audit" | "floor" | "clearance" | null;
}

/** Build once per bake, after the probe's colliders are final (the colliders' world boxes are cached here). */
export function clearanceContext(probe: SceneProbe, auditCache: AuditCache = { floor: new Map(), wall: new Map() }): ClearanceContext {
  const targets = probe.collider.map((object) => {
    const box = new THREE.Box3().setFromObject(object);
    const finite = [box.min.x, box.min.y, box.min.z, box.max.x, box.max.y, box.max.z].every(Number.isFinite);
    return { object, box: finite && !box.isEmpty() ? box : null };
  });
  // The same two-sided set the route audit's wall check uses.
  return { probe, targets, twoSided: new Set(probe.collider), cache: new Map(), auditCache, rays: 0 };
}

const ray = new THREE.Raycaster(), origin = new THREE.Vector3(), direction = new THREE.Vector3();
/** The bake's centimetre rounding (never -0). */
const round2 = (v: number) => Math.round(v * 100) / 100 + 0;
const plan = (a: V3, b: V3) => Math.hypot(b.x - a.x, b.y - a.y);
const lerp = (a: V3, b: V3, t: number): V3 => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t });

/**
 * The body's plan clearance at p (feet at p.z), capped at TARGET_M, and a push away from what is nearer than that
 * (sum over rays and walls of the shortfall along the away direction).
 */
export function clearanceAt(ctx: ClearanceContext, p: V3): Clearance {
  const key = `${p.x.toFixed(4)},${p.y.toFixed(4)},${p.z.toFixed(3)}`;
  const cached = ctx.cache.get(key);
  if (cached) return cached;
  const [lo, hi] = [CLEARANCE_HEIGHTS_M[0], CLEARANCE_HEIGHTS_M[CLEARANCE_HEIGHTS_M.length - 1]!];
  const [rx, ry, rz] = enuToRenderer({ x: p.x, y: p.y, z: p.z });
  // Spatial cull: only colliders whose world box reaches the body's cylinder are ray-tested.
  const near = ctx.targets.filter(({ box }) => !box || (box.min.x <= rx + TARGET_M && box.max.x >= rx - TARGET_M &&
    box.min.z <= rz + TARGET_M && box.max.z >= rz - TARGET_M && box.min.y <= ry + hi && box.max.y >= ry + lo)).map((t) => t.object);
  let m = TARGET_M;
  const push = { x: 0, y: 0 };
  if (near.length) for (const h of CLEARANCE_HEIGHTS_M) {
    origin.set(rx, ry + h, rz);
    const cast = (theta: number) => {
      // ENU plan direction (cos, sin) is renderer (cos, 0, -sin).
      direction.set(Math.cos(theta), 0, -Math.sin(theta));
      ray.set(origin, direction); ray.near = 0; ray.far = TARGET_M; ctx.rays++;
      const hit = castCamera(ray, near, ctx.twoSided).find((x) => !ctx.probe.ignoreColliderHit?.(x, ray.ray.direction));
      return hit ? hit.distance : Infinity;
    };
    let best = Infinity, bestTheta = 0;
    for (let k = 0; k < RAYS; k++) {
      const theta = 2 * Math.PI * k / RAYS, d = cast(theta);
      if (d < TARGET_M) { push.x -= (TARGET_M - d) * Math.cos(theta); push.y -= (TARGET_M - d) * Math.sin(theta); }
      if (d < best) { best = d; bestTheta = theta; }
    }
    // A corner between two coarse rays: home in on the nearest direction.
    if (best < Infinity) for (let r = 0, step = Math.PI / RAYS; r < REFINE; r++, step /= 2) {
      const around = bestTheta;
      for (const theta of [around - step, around + step]) { const d = cast(theta); if (d < best) { best = d; bestTheta = theta; } }
    }
    m = Math.min(m, best);
  }
  const walls = ctx.probe.walls;
  for (const wi of wallsNear(walls, p.x - TARGET_M, p.y - TARGET_M, p.x + TARGET_M, p.y + TARGET_M)) {
    const w = walls[wi]!;
    if (w.zMax <= p.z + lo || w.zMin >= p.z + hi) continue;
    const dx = w.b.x - w.a.x, dy = w.b.y - w.a.y, len2 = dx * dx + dy * dy;
    const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - w.a.x) * dx + (p.y - w.a.y) * dy) / len2));
    const ox = p.x - (w.a.x + dx * t), oy = p.y - (w.a.y + dy * t), d = Math.hypot(ox, oy);
    if (d >= TARGET_M) continue;
    m = Math.min(m, d);
    if (d > 1e-9) { push.x += (TARGET_M - d) * ox / d; push.y += (TARGET_M - d) * oy / d; }
  }
  const out = { m, push };
  ctx.cache.set(key, out);
  return out;
}

/** Samples from vertex v toward its fixed neighbour n at fraction t: within WINDOW_M of v, or beyond it. */
function sideSamples(v: V3, n: V3, far: boolean): { p: V3; t: number }[] {
  const length = plan(v, n), out: { p: V3; t: number }[] = [];
  for (let k = far ? 1 : 0; ; k++) {
    const s = far ? WINDOW_M + k * FAR_STEP_M : k * STEP_M;
    if (s >= length - 1e-6 || (!far && s > WINDOW_M + 1e-9)) break;
    out.push({ p: lerp(v, n, s / length), t: s / length });
  }
  return out;
}

/**
 * Lowest clearance on both sides of a bend, with the summed push of the samples: on both legs within WINDOW_M of v, and
 * on the follower's chord in each direction (arriving from one neighbour it turns FOLLOW_TOL_M short of v, or at that
 * neighbour if the leg is shorter, and walks straight at the other). Both directions are scored, so it is direction-free.
 */
function windowClearance(ctx: ClearanceContext, v: V3, neighbours: readonly V3[]): Clearance {
  let m = TARGET_M;
  const push = { x: 0, y: 0 };
  const add = (p: V3) => { const c = clearanceAt(ctx, p); m = Math.min(m, c.m); push.x += c.push.x; push.y += c.push.y; };
  for (const n of neighbours) for (const { p } of sideSamples(v, n, false)) add(p);
  for (const [from, to] of [[neighbours[0]!, neighbours[1]!], [neighbours[1]!, neighbours[0]!]] as const) {
    const l = plan(v, from), turn = l > FOLLOW_TOL_M ? lerp(v, from, FOLLOW_TOL_M / l) : from;
    for (const { p } of sideSamples(turn, to, false)) add(p);
  }
  return { m, push };
}

/** Beyond the window a moved segment may sit anywhere up to the shift from where it was: no sample there may lose clearance it needs. */
function farSidesHold(ctx: ClearanceContext, from: V3, to: V3, neighbours: readonly V3[]): boolean {
  const shift = plan(from, to);
  for (const n of neighbours) for (const { p, t } of sideSamples(to, n, true)) {
    if (shift * (1 - t) < 0.01) break;
    const now = clearanceAt(ctx, p).m;
    if (now < TARGET_M && now < clearanceAt(ctx, lerp(from, n, t)).m - 1e-3) return false;
  }
  return true;
}

/**
 * A walking bend at i (not a stair, not a degenerate kink): a turn of 20 degrees or more, or a vertex more than
 * BEND_MIN_OFFSET_M off its neighbours' chord. Returns its outward bisector, the same in either direction.
 */
function bendAt(points: readonly V3[], i: number): { x: number; y: number } | null {
  const a = points[i - 1]!, v = points[i]!, b = points[i + 1]!;
  const la = plan(a, v), lb = plan(v, b);
  if (la < 0.05 || lb < 0.05) return null;
  const da = Math.abs(v.z - a.z), db = Math.abs(b.z - v.z);
  if (da > MAX_STEP_M || db > MAX_STEP_M || da > MAX_GRADE * la || db > MAX_GRADE * lb) return null;
  const ix = (v.x - a.x) / la, iy = (v.y - a.y) / la, ox = (b.x - v.x) / lb, oy = (b.y - v.y) / lb;
  const ab = plan(a, b), offset = ab > 1e-9 ? Math.abs((v.x - a.x) * (b.y - a.y) - (v.y - a.y) * (b.x - a.x)) / ab : Infinity;
  if (ix * ox + iy * oy > BEND_MIN_COS && offset <= BEND_MIN_OFFSET_M) return null;
  const bx = ix - ox, by = iy - oy, l = Math.hypot(bx, by);
  return l > 1e-9 ? { x: bx / l, y: by / l } : null;
}

/** Floor height under p on the storey of z, from the route audit's own floor probe, or null. */
function floorNear(ctx: ClearanceContext, p: V3, z: number): number | null {
  const detail: SampleDetail[] = [];
  auditPolyline(ctx.probe, [{ ...p, z }] as unknown as PolylinePoint[], { alreadySampled: true, detail, cache: ctx.auditCache });
  const f = detail[0]?.floorZ;
  return f !== undefined && Math.abs(f - z) <= SAME_STOREY_M ? f : null;
}

/**
 * Nudge the interior bends of one floor-snapped walking path whose body clearance is under the radius. Bends are
 * handled worst first (ties by position), so a path and its reverse get the same corrections. Moved vertices are
 * written at centimetre precision with their floor height; the corrected path is then rounded as the bake commits it
 * and audited (floor, walls, floor following on the moved segments, clearance gain): any failure returns the input.
 */
export function refineCornerClearance<P extends V3>(ctx: ClearanceContext, input: readonly P[]): CornerRefinement<P> {
  const keep = (flagged: number, reverted: CornerRefinement<P>["reverted"] = null): CornerRefinement<P> => ({ points: input.slice(), moved: [], flagged, reverted });
  if (input.length < 3) return keep(0);
  const points = input.slice();
  const flagged: { i: number; m: number }[] = [];
  for (let i = 1; i < points.length - 1; i++) {
    if (!bendAt(points, i)) continue;
    const m = windowClearance(ctx, points[i]!, [points[i - 1]!, points[i + 1]!]).m;
    if (m < RADIUS_M) flagged.push({ i, m });
  }
  flagged.sort((a, b) => a.m - b.m || points[a.i]!.x - points[b.i]!.x || points[a.i]!.y - points[b.i]!.y);
  const moved: MovedBend[] = [];
  for (const { i } of flagged) {
    const outward = bendAt(points, i);
    if (!outward) continue;
    const v = points[i]!, neighbours = [points[i - 1]!, points[i + 1]!];
    const before = windowClearance(ctx, v, neighbours);
    if (before.m >= RADIUS_M) continue; // a neighbour's correction already cleared it
    const dirs: { x: number; y: number }[] = [];
    for (const [x, y] of [[before.push.x, before.push.y], [outward.x, outward.y], [-outward.x, -outward.y]] as const) {
      const l = Math.hypot(x, y);
      if (l > 1e-6 && !dirs.some((d) => d.x * x / l + d.y * y / l > 0.98)) dirs.push({ x: x / l, y: y / l });
    }
    let chosen: { c: V3; m: number } | null = null;
    const partial: { c: V3; m: number }[] = [];
    search: for (const shift of SHIFTS_M) for (const d of dirs) {
      const x = round2(v.x + d.x * shift), y = round2(v.y + d.y * shift);
      const floor = floorNear(ctx, { x, y, z: v.z }, v.z);
      if (floor === null) continue;
      const c = { x, y, z: round2(floor) };
      if (Math.hypot(c.x - v.x, c.y - v.y, c.z - v.z) >= MAX_CORRECTION_M) continue;
      const after = windowClearance(ctx, c, neighbours).m;
      if (after < before.m + MIN_GAIN_M) continue;
      if (after >= TARGET_M) { if (farSidesHold(ctx, v, c, neighbours)) { chosen = { c, m: after }; break search; } continue; }
      partial.push({ c, m: after });
    }
    // No tiny shift reaches the target: take the best measurable gain whose far sides hold (stable sort keeps the smaller shift).
    if (!chosen) chosen = partial.sort((a, b) => b.m - a.m).find(({ c }) => farSidesHold(ctx, v, c, neighbours)) ?? null;
    if (!chosen) continue;
    points[i] = { ...v, ...chosen.c };
    moved.push({ index: i, from: { x: v.x, y: v.y, z: v.z }, to: chosen.c, shiftM: plan(v, chosen.c), clearanceBeforeM: before.m, clearanceAfterM: chosen.m });
  }
  if (!moved.length) return keep(flagged.length);
  // Strict check of what the bake will write: every vertex rounded as committed.
  const committed = points.map((p) => ({ ...p, x: round2(p.x), y: round2(p.y), z: round2(p.z) }));
  const audit = (line: readonly V3[]) => {
    const samples = resampleAudit(line as unknown as PolylinePoint[]), detail: SampleDetail[] = [];
    auditPolyline(ctx.probe, samples, { alreadySampled: true, detail, cache: ctx.auditCache });
    return { samples, detail };
  };
  if (audit(committed).detail.some((d) => d.floor !== "ok" || d.wallBefore)) return keep(flagged.length, "audit");
  for (const k of new Set(moved.flatMap((b) => [b.index - 1, b.index]))) {
    const { samples, detail } = audit([committed[k]!, committed[k + 1]!]);
    if (detail.some((d, j) => d.floorZ === undefined || Math.abs(samples[j]!.z - d.floorZ) > SAME_STOREY_M)) return keep(flagged.length, "floor");
  }
  for (const b of moved) {
    if (windowClearance(ctx, committed[b.index]!, [committed[b.index - 1]!, committed[b.index + 1]!]).m < b.clearanceBeforeM + MIN_GAIN_M / 2) return keep(flagged.length, "clearance");
  }
  return { points, moved, flagged: flagged.length, reverted: null };
}
