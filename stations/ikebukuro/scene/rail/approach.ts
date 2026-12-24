import type { Edge } from "@gteki/schema";

export type ApproachPosition = [number, number, number];
export type ApproachSegment = [ApproachPosition, ApproachPosition];

/** Distance from a walking position to a real walk segment that loads the lane. */
export const WALK_TRIGGER_M = 2;

/**
 * Real walk segments (ENU) for one rail lane: consecutive authored geometry points (from, `via` bends, to)
 * of that lane's own `walk` edges. Nothing joins separate edges. A segment with a missing or non-finite
 * coordinate, or with zero length, is skipped rather than given a made-up Z.
 */
export function walkSegments(edges: readonly Edge[], prefix: string): ApproachSegment[] {
  const out: ApproachSegment[] = [];
  for (const edge of edges) {
    if (!edge.id.startsWith(`rail:${prefix}:`) || edge.mode !== "walk" || !edge.geometry) continue;
    const points = edge.geometry;
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1]!, b = points[i]!;
      const av = [a.x, a.y, a.z], bv = [b.x, b.y, b.z];
      if (!av.every(Number.isFinite) || !bv.every(Number.isFinite)) continue;
      if (av.every((v, k) => v === bv[k])) continue;
      out.push([av as ApproachPosition, bv as ApproachPosition]);
    }
  }
  return out;
}

/**
 * Predicate for `mountRailChunks`: exact point-to-segment distance (renderer metres) within `radiusM`.
 * Segments must already be in the renderer frame. One scratch vector, no per-call allocation.
 */
export function walkProximity(
  THREE: Pick<typeof import("three"), "Line3" | "Vector3">,
  segments: readonly ApproachSegment[],
  radiusM = WALK_TRIGGER_M,
) {
  const lines = segments.map(([a, b]) => new THREE.Line3(new THREE.Vector3(...a), new THREE.Vector3(...b)));
  const scratch = new THREE.Vector3();
  const limit = radiusM * radiusM;
  return (position: import("three").Vector3) => lines.some(line => {
    line.closestPointToPoint(position, true, scratch);
    return scratch.distanceToSquared(position) <= limit;
  });
}
