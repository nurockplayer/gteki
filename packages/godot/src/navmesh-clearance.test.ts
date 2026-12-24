import * as THREE from "three";
import { describe, expect, it } from "vitest";
import type { WallSegment } from "@gteki/scene-api";
import { clearanceAt, clearanceContext, refineCornerClearance, FOLLOW_TOL_M, MAX_CORRECTION_M, RADIUS_M, type ClearanceContext } from "./navmesh-clearance.ts";
import type { SceneProbe } from "./route-clip-audit.ts";

type V3 = { x: number; y: number; z: number };
const material = () => new THREE.MeshBasicMaterial();
/** A solid ENU box (renderer frame x, z up as y, -y as z), floor to 3 m. */
function pillar(x0: number, y0: number, x1: number, y1: number, z0 = 0, z1 = 3): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, z1 - z0, y1 - y0), material());
  mesh.position.set((x0 + x1) / 2, (z0 + z1) / 2, -(y0 + y1) / 2);
  mesh.updateMatrixWorld(true);
  return mesh;
}
/** An upward-facing ENU floor rectangle at height z. */
function floor(x0: number, y0: number, x1: number, y1: number, z = 0): THREE.Mesh {
  const geometry = new THREE.PlaneGeometry(x1 - x0, y1 - y0);
  geometry.rotateX(-Math.PI / 2);
  const mesh = new THREE.Mesh(geometry, material());
  mesh.position.set((x0 + x1) / 2, z, -(y0 + y1) / 2);
  mesh.updateMatrixWorld(true);
  return mesh;
}
const hall = () => floor(-20, -20, 30, 30);
function context(collider: THREE.Mesh[], opts: Partial<SceneProbe> = {}): ClearanceContext {
  return clearanceContext({ ground: [hall()], collider, walls: [], ...opts });
}
const corner = (): V3[] => [{ x: 0, y: 0, z: 0 }, { x: 5, y: 0, z: 0 }, { x: 5, y: 5, z: 0 }];
/** Lowest measured body clearance along the whole drawn line, every 5 cm. */
function minClearance(ctx: ClearanceContext, points: readonly V3[]): number {
  let m = Infinity;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!, b = points[i]!, n = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 0.05);
    for (let k = 0; k <= n; k++) m = Math.min(m, clearanceAt(ctx, { x: a.x + (b.x - a.x) * k / n, y: a.y + (b.y - a.y) * k / n, z: a.z + (b.z - a.z) * k / n }).m);
  }
  return m;
}
const shift = (a: V3, b: V3) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
/**
 * Lowest body clearance along the live follower's track, every 5 cm: it counts a waypoint reached FOLLOW_TOL_M short
 * of it and walks straight at the next one from wherever it is. Both directions of the path.
 */
function followerClearance(ctx: ClearanceContext, points: readonly V3[]): number {
  const one = (path: readonly V3[]) => {
    let m = Infinity, at = path[0]!;
    for (const target of path.slice(1)) {
      const l = Math.hypot(target.x - at.x, target.y - at.y);
      if (l <= FOLLOW_TOL_M) continue;
      const k = 1 - FOLLOW_TOL_M / l, end = { x: at.x + (target.x - at.x) * k, y: at.y + (target.y - at.y) * k, z: at.z + (target.z - at.z) * k };
      m = Math.min(m, minClearance(ctx, [at, end]));
      at = end;
    }
    return m;
  };
  return Math.min(one(points), one(points.slice().reverse()));
}

describe("refineCornerClearance", () => {
  it("clears a 90 degree corner the body cannot round, with a tiny move of the bend only", () => {
    // The pillar's corner sits 0.28 m from the bend and 0.2 m off both legs.
    const ctx = context([pillar(3.8, 0.2, 4.8, 1.2)]);
    const input = corner();
    expect(minClearance(ctx, input)).toBeLessThan(RADIUS_M);
    const out = refineCornerClearance(ctx, input);
    expect(out.reverted).toBeNull();
    expect(out.flagged).toBe(1);
    expect(out.moved.map((m) => m.index)).toEqual([1]);
    expect(out.points).toHaveLength(3);
    expect(out.points[0]).toEqual(input[0]);
    expect(out.points[2]).toEqual(input[2]);
    const moved = out.points[1]!;
    expect(shift(moved, input[1]!)).toBeGreaterThan(0);
    expect(shift(moved, input[1]!)).toBeLessThan(MAX_CORRECTION_M);
    // Away from the pillar (south-east), on the same floor, written at centimetres.
    expect(moved.x).toBeGreaterThan(5);
    expect(moved.y).toBeLessThan(0);
    expect(moved.z).toBeCloseTo(0, 6);
    expect(Math.round(moved.x * 100) / 100).toBe(moved.x);
    expect(Math.round(moved.y * 100) / 100).toBe(moved.y);
    expect(minClearance(ctx, out.points)).toBeGreaterThanOrEqual(RADIUS_M);
    expect(followerClearance(ctx, out.points)).toBeGreaterThanOrEqual(RADIUS_M);
  });

  it("clears the follower's corner cut where the drawn line itself clears the radius, in both directions", () => {
    // Inside the bend, 0.31 m off both legs: the line clears, but turning 5 cm short of the bend the walker passes ~0.26 m.
    const ctx = context([pillar(3.69, 0.31, 4.69, 1.31)]);
    const input = corner();
    expect(minClearance(ctx, input)).toBeGreaterThanOrEqual(RADIUS_M);
    expect(followerClearance(ctx, input)).toBeLessThan(RADIUS_M);
    const out = refineCornerClearance(ctx, input);
    expect(out).toMatchObject({ flagged: 1, reverted: null });
    expect(out.moved.map((m) => m.index)).toEqual([1]);
    expect([out.points[0], out.points[2]]).toEqual([input[0], input[2]]);
    const moved = out.points[1]!;
    // Outward (south-east), small, on the same floor.
    expect(moved.x).toBeGreaterThan(5);
    expect(moved.y).toBeLessThan(0);
    expect(moved.z).toBeCloseTo(0, 6);
    expect(shift(moved, input[1]!)).toBeLessThan(MAX_CORRECTION_M);
    expect(followerClearance(ctx, out.points)).toBeGreaterThanOrEqual(RADIUS_M);
    const reverse = refineCornerClearance(ctx, corner().reverse()).points;
    expect(reverse.slice().reverse()).toEqual(out.points);
  });

  it("leaves a bend alone when its follower cut runs away from the nearby collider (safe path)", () => {
    // Outside the bend, 0.31 m south of the first leg: the chords swing north, away from it.
    const ctx = context([pillar(3.5, -1.31, 4.9, -0.31)]);
    expect(followerClearance(ctx, corner())).toBeGreaterThanOrEqual(RADIUS_M);
    expect(refineCornerClearance(ctx, corner())).toMatchObject({ points: corner(), moved: [], flagged: 0, reverted: null });
  });

  it("moves a legal bend vertex when an adjacent leg clips a pillar near the corner", () => {
    const ctx = context([pillar(4, 0.22, 4.5, 2)]);
    const input = corner();
    expect(clearanceAt(ctx, input[1]!).m).toBeGreaterThanOrEqual(RADIUS_M);
    expect(minClearance(ctx, input)).toBeLessThan(RADIUS_M);
    const out = refineCornerClearance(ctx, input);
    expect(out.moved).toHaveLength(1);
    expect(out.points[1]!.y).toBeLessThan(0);
    expect(shift(out.points[1]!, input[1]!)).toBeLessThan(MAX_CORRECTION_M);
    expect(minClearance(ctx, out.points)).toBeGreaterThanOrEqual(RADIUS_M);
  });

  it("gives a path and its reverse the same correction", () => {
    const ctx = context([pillar(3.8, 0.2, 4.8, 1.2)]);
    const forward = refineCornerClearance(ctx, corner()).points;
    const reverse = refineCornerClearance(ctx, corner().reverse()).points;
    expect(reverse.slice().reverse()).toEqual(forward);
  });

  it("reads analytic scene walls as well as collider meshes", () => {
    const walls: WallSegment[] = [{ a: { x: 3.8, y: 0.2 }, b: { x: 4.8, y: 0.2 }, zMin: 0, zMax: 3 }, { a: { x: 4.8, y: 0.2 }, b: { x: 4.8, y: 1.2 }, zMin: 0, zMax: 3 }];
    const ctx = context([], { walls });
    const out = refineCornerClearance(ctx, corner());
    expect(out.moved).toHaveLength(1);
    expect(minClearance(ctx, out.points)).toBeGreaterThanOrEqual(RADIUS_M);
  });

  it("leaves an open corner, a straight run and an endpoint alone (negative controls)", () => {
    const open = context([]);
    expect(refineCornerClearance(open, corner())).toMatchObject({ points: corner(), moved: [], flagged: 0, reverted: null });
    // Sub-radius beside a straight run and beside the start: no bend there, so nothing to move; the audit owns it.
    const ctx = context([pillar(-0.5, 0.2, 2, 1)]);
    const straight = [{ x: 0, y: 0, z: 0 }, { x: 2.5, y: 0, z: 0 }, { x: 5, y: 0, z: 0 }, { x: 5, y: 5, z: 0 }];
    const out = refineCornerClearance(ctx, straight);
    expect(out.points).toEqual(straight);
    expect(out.moved).toEqual([]);
  });

  it("returns the input when no tiny shift gains clearance (narrow corridor)", () => {
    // A 30 degree bend out of a 0.5 m corridor. Gaining 2 cm on the returning chord (about 2 cm off-centre beside the
    // north wall) would need the leg kept within 3 mm of the centre, i.e. the bend unmoved: no candidate gains enough.
    const ctx = context([pillar(0, 0.25, 4.6, 1), pillar(0, -1, 6, -0.25)]);
    const bend = [{ x: 0, y: 0, z: 0 }, { x: 5, y: 0, z: 0 }, { x: 9.33, y: 2.5, z: 0 }];
    const out = refineCornerClearance(ctx, bend);
    expect(out.flagged).toBe(1);
    expect(out.moved).toEqual([]);
    expect(out.points).toEqual(bend);
  });

  it("clears a shallow bend whose next leg grazes a pillar just past the vertex, in both directions", () => {
    // A 2.3 degree turn, 10 cm off its chord; the pillar sits 0.27 m north of the second leg from 10 cm past the bend.
    const ctx = context([pillar(5.1, 0.47, 6, 1.5)]);
    const input = [{ x: 0, y: 0, z: 0 }, { x: 5, y: 0.2, z: 0 }, { x: 10, y: 0.2, z: 0 }];
    expect(minClearance(ctx, input)).toBeLessThan(RADIUS_M);
    const out = refineCornerClearance(ctx, input);
    expect(out).toMatchObject({ flagged: 1, reverted: null });
    expect(out.moved.map((m) => m.index)).toEqual([1]);
    expect([out.points[0], out.points[2]]).toEqual([input[0], input[2]]);
    expect(out.points[1]!.y).toBeLessThan(0.2);
    expect(out.points[1]!.z).toBeCloseTo(0, 6);
    expect(shift(out.points[1]!, input[1]!)).toBeLessThan(MAX_CORRECTION_M);
    expect(minClearance(ctx, out.points)).toBeGreaterThanOrEqual(RADIUS_M);
    expect(followerClearance(ctx, out.points)).toBeGreaterThanOrEqual(RADIUS_M);
    expect(refineCornerClearance(ctx, input.slice().reverse()).points.reverse()).toEqual(out.points);
  });

  it("clears two adjacent shallow bends that together round a pillar corner, in both directions", () => {
    // Two left turns of about 10 degrees each, 1.2 m apart (each under 20 degrees); the pillar's corner is 0.27 m inside.
    const ctx = context([pillar(4, 0.38, 5.6, 1.5)]);
    const input = [{ x: 0, y: 0, z: 0 }, { x: 5, y: 0, z: 0 }, { x: 6.2, y: 0.21, z: 0 }, { x: 11, y: 1.9, z: 0 }];
    expect(minClearance(ctx, input)).toBeLessThan(RADIUS_M);
    const out = refineCornerClearance(ctx, input);
    expect(out.reverted).toBeNull();
    expect(out.flagged).toBeGreaterThanOrEqual(1);
    expect(out.moved.length).toBeGreaterThanOrEqual(1);
    expect(out.points).toHaveLength(4);
    expect([out.points[0], out.points[3]]).toEqual([input[0], input[3]]);
    for (const m of out.moved) expect(shift(m.to, m.from)).toBeLessThan(MAX_CORRECTION_M);
    expect(minClearance(ctx, out.points)).toBeGreaterThanOrEqual(RADIUS_M);
    expect(followerClearance(ctx, out.points)).toBeGreaterThanOrEqual(RADIUS_M);
    expect(refineCornerClearance(ctx, input.slice().reverse()).points.reverse()).toEqual(out.points);
  });

  it("treats a vertex within a centimetre of its chord as a straight run", () => {
    // Half a centimetre off the chord beside a sub-radius pillar: rounding noise, not a bend, so nothing moves.
    const ctx = context([pillar(2, 0.2, 3, 1)]);
    const line = [{ x: 0, y: 0, z: 0 }, { x: 2.5, y: 0.005, z: 0 }, { x: 5, y: 0, z: 0 }];
    expect(refineCornerClearance(ctx, line)).toMatchObject({ points: line, moved: [], flagged: 0, reverted: null });
  });

  it("never moves a bend off its storey", () => {
    // Floor only under the drawn line, a lower level everywhere else: every outward shift lands 1 m down.
    const strips = [floor(-1, -0.02, 5.02, 0.02), floor(4.98, -0.02, 5.02, 6), floor(-20, -20, 30, 30, -1)];
    const ctx = clearanceContext({ ground: strips, collider: [pillar(3.8, 0.2, 4.8, 1.2)], walls: [] });
    const out = refineCornerClearance(ctx, corner());
    expect(out.flagged).toBe(1);
    expect(out.moved).toEqual([]);
    expect(out.points).toEqual(corner());
  });

  it("honours the probe's ignoreColliderHit", () => {
    const post = pillar(3.8, 0.2, 4.8, 1.2);
    const ctx = context([post], { ignoreColliderHit: (hit) => hit.object === post });
    expect(refineCornerClearance(ctx, corner())).toMatchObject({ points: corner(), moved: [], flagged: 0 });
  });

  it("never touches a stair bend", () => {
    const ctx = context([pillar(3.8, 0.2, 4.8, 1.2)]);
    const stair = [{ x: 0, y: 0, z: 0 }, { x: 5, y: 0, z: 0 }, { x: 5, y: 2, z: 1.2 }];
    expect(refineCornerClearance(ctx, stair)).toMatchObject({ points: stair, moved: [], flagged: 0 });
  });

  it("casts no rays at bends far from every collider, however long the path", () => {
    const ctx = context([pillar(500, 500, 501, 501)]);
    const zigzag = Array.from({ length: 51 }, (_, i) => ({ x: i * 20, y: i % 2 ? 20 : 0, z: 0 }));
    const out = refineCornerClearance(ctx, zigzag);
    expect(out.moved).toEqual([]);
    expect(ctx.rays).toBe(0);
  });
});
