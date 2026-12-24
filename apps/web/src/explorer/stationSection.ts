// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import * as THREE from "three";
import type { StationLevel } from "./stationLevels.ts";

/**
 * Sectional view of one underground station level in the overview (2026-12-16 JST): the storeys above the
 * selected level are cut away by a horizontal plane a wall's height above it, so the level's own floors, walls and
 * platforms read from above. Render only: the cut is an oblique near plane (Lengyel 2005) written into the live
 * camera's projection for the scene draw alone and put back straight after it. No shader, material, mesh,
 * physics or picking change; labels, raycasts and the orbit always see the camera's own projection.
 *
 * Height, from the level data only (`stationLevels`, public, unrounded renderer coordinates; no station ids):
 *   top       the highest of the level's points (traces, exit/gate anchors, vertical access marks).
 *   slab      another storey's height at one of its points. With both storeys' main render elevations known
 *             (`StationLevel.elevation`), a point of a higher storey more than OVERHEAD_MIN_M under that storey's
 *             own floor is its stair going down, not a slab: there the storey's slab is its complete main floor.
 *             Otherwise the point's own height. A slab under the level's own main floor stays below any cut the
 *             level can have, so it never lowers one (with the main floor unknown, every slab counts).
 *   cut       SECTION_ABOVE_M over `top`, lowered to SECTION_SLAB_M under the nearest overhead storey: a slab of
 *             another non-intermediate level within OVERHEAD_REACH_M (plan) of a level point and OVERHEAD_MIN_M or
 *             more above it. Intermediate landings are stair geometry, never a slab over the level.
 *   landings  a level whose own raised landings rise SECTION_MIN_ABOVE_M or more over its main floor, and so leave
 *             no room for that cut, is cut by measured clearances instead: midway between its highest drawn mark
 *             (`StationLevel.markTop`, the full vertical ticks) and the underside of the lowest slab over it (any
 *             other storey's slab in reach over a level point by OVERHEAD_MIN_M, or over `top` at all), keeping
 *             SECTION_CLEAR_M to both and SECTION_MIN_ABOVE_M over the main floor. The slab is SECTION_SLAB_M thick,
 *             or, only when that leaves no gap and only for the top storey, the declared STREET_SLAB_M.
 *   none      when no other non-intermediate level stands OVERHEAD_MIN_M above `top` (the street or other top
 *             storey: nothing to cut away) and the level has no raised landings under a slab, when the cut would
 *             fall under SECTION_MIN_ABOVE_M (the level's own 1.2 m vertical ticks and a wall stay whole, or there
 *             is no cut) and no landing gap holds it, or when any point is not finite.
 */

/** Wall kept above the level's highest point: a modest, readable cut. */
export const SECTION_ABOVE_M = 2.9;
/**
 * The lowest cut over the highest point: the overlay's 1.2 m vertical ticks (stationLevels SIZE.tick) and headroom.
 * A level with raised landings keeps it over its main floor instead, and its measured marks whole (see the header).
 */
export const SECTION_MIN_ABOVE_M = 2;
/** The cut stays this far under an overhead storey's walking surface, so its slab goes too. */
export const SECTION_SLAB_M = 0.6;
/** Another storey's point this much higher than a nearby level point is overhead (2.1 m headroom plus a slab). */
export const OVERHEAD_MIN_M = 2.4;
/** Plan distance within which another storey's point counts as over the level. */
export const OVERHEAD_REACH_M = 20;

/** Least clearance between a landing cut and the level's highest drawn mark, and between it and a slab underside. */
const SECTION_CLEAR_M = 0.05;
/**
 * Declared street slab thickness: the station scene finishes its exit shafts against a 180 mm street slab
 * underside (stations/shinjuku/scene/layout.ts, finishUnderground). Used for the top storey only, and only when
 * SECTION_SLAB_M leaves no gap over a level's raised landings.
 */
const STREET_SLAB_M = 0.18;

const finite = (p: THREE.Vector3): boolean => Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z);
const known = (y: number | undefined): y is number => typeof y === "number" && Number.isFinite(y);

/**
 * Another storey's slab height at its point `o`, for a level whose main floor is at `main` (null: unknown). A point
 * of a higher storey more than OVERHEAD_MIN_M under that storey's own main floor is its stair going down; its slab
 * there is the storey's complete main floor, never the stair.
 */
function slabY(other: StationLevel, o: THREE.Vector3, main: number | null): number {
  const floor = other.elevation;
  return main !== null && known(floor) && floor > main && o.y < floor - OVERHEAD_MIN_M ? floor : o.y;
}

/**
 * The world height (renderer y) of the selected level's section, or null for no cut. `levels` is the station's
 * level list the level came from (same bundle, any language); the level itself is matched by id and skipped.
 */
export function levelSectionY(level: StationLevel, levels: readonly StationLevel[]): number | null {
  const own = level.points;
  if (!own.length || !own.every(finite)) return null;
  let top = -Infinity, bottom = Infinity;
  for (const p of own) { top = Math.max(top, p.y); bottom = Math.min(bottom, p.y); }
  const main = known(level.elevation) ? level.elevation : null;
  // With the main floor known, a point under it stays below any cut this level can have: never a slab over it.
  const floorY = main ?? -Infinity;
  const nominal = top + SECTION_ABOVE_M;
  const reach2 = OVERHEAD_REACH_M * OVERHEAD_REACH_M;
  // Another storey stands a storey above the whole level: the level is under something, so there is something to cut.
  let covered = false;
  let overhead = Infinity;
  for (const other of levels) {
    if (other.id === level.id || other.intermediate) continue;
    for (const o of other.points) {
      if (!finite(o)) return null;
      const y = slabY(other, o, main);
      if (y - top >= OVERHEAD_MIN_M) covered = true;
      // Only a point that could hold the cut under the nominal height, over some level point, is a constraint.
      if (y < floorY || y - bottom < OVERHEAD_MIN_M || y - SECTION_SLAB_M >= nominal || y >= overhead) continue;
      for (const p of own) {
        const dx = o.x - p.x, dz = o.z - p.z;
        if (y - p.y >= OVERHEAD_MIN_M && dx * dx + dz * dz <= reach2) { overhead = y; break; }
      }
    }
  }
  if (covered) {
    const cut = Math.min(nominal, overhead - SECTION_SLAB_M);
    if (cut >= top + SECTION_MIN_ABOVE_M) return cut;
  }
  return landingSectionY(level, levels, main, top, nominal);
}

/**
 * The cut for a level whose own raised landings rise through the usual clearance (see the header), or null. Its
 * highest drawn mark stays whole with SECTION_CLEAR_M to spare, its main floor keeps SECTION_MIN_ABOVE_M, and every
 * slab over it goes with SECTION_CLEAR_M under its underside. No real gap: no cut.
 */
function landingSectionY(level: StationLevel, levels: readonly StationLevel[], main: number | null, top: number, nominal: number): number | null {
  const marks = level.markTop;
  if (main === null || !known(marks) || marks < top || top - main < SECTION_MIN_ABOVE_M) return null;
  let highest = -Infinity;
  for (const other of levels) if (!other.intermediate && known(other.elevation)) highest = Math.max(highest, other.elevation);
  const reach2 = OVERHEAD_REACH_M * OVERHEAD_REACH_M;
  // Lowest slab underside over the level: with the standard slab, and with the declared street slab for the top storey.
  let standard = Infinity, declared = Infinity;
  for (const other of levels) {
    if (other.id === level.id || other.intermediate) continue;
    const slab = known(other.elevation) && other.elevation >= highest ? STREET_SLAB_M : SECTION_SLAB_M;
    for (const o of other.points) {
      const y = slabY(other, o, main);
      if (y < main || (y - SECTION_SLAB_M >= standard && y - slab >= declared)) continue;
      for (const p of level.points) {
        const dx = o.x - p.x, dz = o.z - p.z;
        if (dx * dx + dz * dz <= reach2 && (y - p.y >= OVERHEAD_MIN_M || y > top)) {
          standard = Math.min(standard, y - SECTION_SLAB_M);
          declared = Math.min(declared, y - slab);
          break;
        }
      }
    }
  }
  // Nothing over the level (the street, or a top storey's own raised parts): nothing to cut away.
  if (standard === Infinity) return null;
  const lo = Math.max(marks + SECTION_CLEAR_M, main + SECTION_MIN_ABOVE_M);
  for (const underside of [standard, declared]) {
    const hi = Math.min(nominal, underside - SECTION_CLEAR_M);
    if (hi >= lo) return Math.min(hi, Math.max(lo, (marks + underside) / 2));
  }
  return null;
}

/**
 * Lengyel's scale for the far plane: just under 2, so the far frustum corner the far plane is fitted through stays
 * inside it (z_ndc 0.995) rather than on it. Every point of the original frustum on the kept side stays in range.
 */
export const SECTION_FAR_SCALE = 1.995;
/** Rigid camera: the world-y components of its three axes form a unit vector within this. */
const RIGID_EPS = 1e-4;

/**
 * Writes the oblique near plane for the world plane y = `cutY` (keeping y <= cutY) into `p`, the elements of a
 * standard WebGL perspective projection (any view offset), for a camera with world matrix elements `m`. Rows 0, 1
 * and 3 (clip x, y, w) are untouched, so the image and its pixels stay where they were; only depth changes.
 * Returns false, with `p` untouched, when:
 *   - `p` is not a standard perspective layout (orthographic, already oblique, reversed or degenerate),
 *   - the camera is not rigid, or not at least `minGap` above the cut (below, on or too near it),
 *   - the far frustum corner on the kept side is not strictly below the plane (nothing below to show), or the
 *     terms are not finite,
 *   - depth along any view ray would be coarser than the standard projection's (|q·w| < |p14|): there the plain
 *     perspective is drawn instead.
 */
export function sectionProjection(p: number[], m: readonly number[], cutY: number, minGap: number): boolean {
  if (p[1] !== 0 || p[2] !== 0 || p[3] !== 0 || p[4] !== 0 || p[6] !== 0 || p[7] !== 0 || p[11] !== -1
    || p[12] !== 0 || p[13] !== 0 || p[15] !== 0) return false;
  const p0 = p[0]!, p5 = p[5]!, p8 = p[8]!, p9 = p[9]!, p10 = p[10]!, p14 = p[14]!;
  if (!(p0 > 0 && p5 > 0 && p10 < -1 && p14 < 0) || !Number.isFinite(p0 + p5 + p8 + p9 + p10 + p14)) return false;
  // The plane in view space: the world y of a view point is m1·x + m5·y + m9·z + m13; keep cutY − y >= 0.
  const cx = -m[1]!, cy = -m[5]!, cz = -m[9]!, cw = cutY - m[13]!;
  if (!Number.isFinite(cx + cy + cz + cw) || Math.abs(cx * cx + cy * cy + cz * cz - 1) > RIGID_EPS) return false;
  if (!(cw <= -Math.max(minGap, 0))) return false;
  // Dot of the plane with the far frustum corner opposite it (view-space homogeneous: w = 1/far).
  const d = (Math.abs(cx) + cx * p8) / p0 + (Math.abs(cy) + cy * p9) / p5 - cz + cw * (p10 + 1) / p14;
  if (!Number.isFinite(d) || d <= 1e-9) return false;
  const q = SECTION_FAR_SCALE / d;
  // z_ndc along a ray is q(C·r) − 1 + q·w/t against the standard −p10 + p14/t: keep the finer of the two slopes.
  if (!Number.isFinite(q) || q * cw > p14) return false;
  p[2] = q * cx;
  p[6] = q * cy;
  p[10] = q * cz + 1;
  p[14] = q * cw;
  return true;
}

/** Astra ceiling luminaires (astraKit `luminaires`): their backs show as black bars through the open cut. */
export const SECTION_HIDDEN_FIXTURES: readonly string[] = ["astra-b1-luminaires", "astra-ikb-luminaires"];

/** The luminaire objects under `root`; traverses once, so callers cache the result. */
export function sectionFixtures(root: THREE.Object3D): THREE.Object3D[] {
  const found: THREE.Object3D[] = [];
  root.traverse((o) => { if (SECTION_HIDDEN_FIXTURES.includes(o.name)) found.push(o); });
  return found;
}

/** Hides the visible ones for one section draw and returns exactly those, so one that was hidden stays hidden. */
export function hideSectionFixtures(fixtures: readonly THREE.Object3D[]): THREE.Object3D[] {
  const hidden = fixtures.filter((o) => o.visible);
  for (const o of hidden) o.visible = false;
  return hidden;
}

export function restoreSectionFixtures(hidden: readonly THREE.Object3D[]): void {
  for (const o of hidden) o.visible = true;
}

/**
 * Applies a level section to one live camera for one draw and puts it back exactly. Holds no per-frame
 * allocations: the saved matrices are its own. `begin` refuses (changing nothing) for a non-WebGL, reversed-depth or
 * non-perspective camera, or any `sectionProjection` guard; `end` restores the camera's own projection and its own
 * inverse, unless the owner rebuilt the projection during the draw (updateProjectionMatrix), which is then kept.
 */
export class LevelSection {
  private readonly saved = new THREE.Matrix4();
  private readonly savedInverse = new THREE.Matrix4();
  private camera: THREE.PerspectiveCamera | null = null;
  private w2 = 0;
  private w6 = 0;
  private w10 = 0;
  private w14 = 0;

  /** True while a section is applied (between a successful `begin` and its `end`). */
  get active(): boolean {
    return this.camera !== null;
  }

  begin(camera: THREE.PerspectiveCamera, cutY: number): boolean {
    this.end();
    if (!camera.isPerspectiveCamera || camera.coordinateSystem !== THREE.WebGLCoordinateSystem || camera.reversedDepth || !Number.isFinite(cutY)) return false;
    // The renderer updates a parentless camera's world matrix at the start of the draw; the plane needs it now.
    if (camera.parent === null && camera.matrixWorldAutoUpdate) camera.updateMatrixWorld();
    const projection = camera.projectionMatrix;
    this.saved.copy(projection);
    this.savedInverse.copy(camera.projectionMatrixInverse);
    if (!sectionProjection(projection.elements, camera.matrixWorld.elements, cutY, camera.near)) return false;
    const p = projection.elements;
    this.w2 = p[2]!; this.w6 = p[6]!; this.w10 = p[10]!; this.w14 = p[14]!;
    camera.projectionMatrixInverse.copy(projection).invert();
    this.camera = camera;
    return true;
  }

  end(): void {
    const camera = this.camera;
    if (!camera) return;
    this.camera = null;
    const p = camera.projectionMatrix.elements;
    if (p[2] !== this.w2 || p[6] !== this.w6 || p[10] !== this.w10 || p[14] !== this.w14) return;
    camera.projectionMatrix.copy(this.saved);
    camera.projectionMatrixInverse.copy(this.savedInverse);
  }
}
