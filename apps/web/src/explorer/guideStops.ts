import type { Instruction, PolylinePoint } from "@gteki/navigation";
import { instructionPoints } from "@gteki/navigation";
import { Line3, Vector3 } from "three";

/** Project the branch mouth onto the running guide, including its navmesh-snapped path. */
export function guideDetourJoin(points: readonly Vector3[], lengths: readonly number[], entrance: Vector3) {
  const line = new Line3(), point = new Vector3();
  let distanceSq = Infinity;
  let join: { point: Vector3; s: number } | undefined;
  for (let i = 1; i < points.length; i++) {
    line.set(points[i - 1]!, points[i]!);
    if (lengths[i] === lengths[i - 1]) continue;
    const t = line.closestPointToPointParameter(entrance, true);
    line.at(t, point);
    const gapSq = point.distanceToSquared(entrance);
    if (gapSq >= distanceSq) continue;
    distanceSq = gapSq;
    join = { point: point.clone(), s: lengths[i - 1]! + (lengths[i]! - lengths[i - 1]!) * t };
  }
  return join;
}

/** Where the guide must stop for each wait instruction: its index and the polyline point it happens at. */
export function guideStops(polyline: readonly PolylinePoint[], instructions: readonly Instruction[]): { instruction: number; point: number }[] {
  return instructions.flatMap((ins, instruction) => {
    const point = ins.kind === "wait" ? polyline.indexOf(instructionPoints(polyline, ins)[0]!) : -1;
    return point >= 0 ? [{ instruction, point }] : [];
  });
}

/**
 * Move the guide `distance` along a path of length `total`, but never past the next stop (sorted by `s`):
 * reaching one consumes it and returns its index, so stops at one spot are each reached in turn.
 */
export function advanceGuide(g: { s: number; stops: { s: number; index: number }[] }, distance: number, total: number): number | null {
  const next = Math.min(total, g.s + distance);
  const stop = g.stops[0];
  if (stop && stop.s <= next) {
    g.stops.shift();
    g.s = stop.s;
    return stop.index;
  }
  g.s = next;
  return null;
}

/**
 * Put a running guide at distance `s` (clamped to the path, `total` long): stops numbered below `firstStop` count as
 * passed, the others (including one at `s`) apply again, and a hold on an earlier stop is released. Pure guide state;
 * Explorer.seekGuide calls it, then places the avatar and camera.
 */
export function seekGuideState(
  g: { s: number; stops: { s: number; index: number }[]; holding: boolean },
  allStops: readonly { s: number; index: number }[],
  total: number,
  s: number,
  firstStop = 0,
): void {
  g.s = s >= total - 1e-6 ? total : Math.max(0, s);
  g.stops = allStops.filter((x) => x.index >= firstStop);
  g.holding = false;
}
