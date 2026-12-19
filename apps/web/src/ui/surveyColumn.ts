// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import type { SurveyFootprint } from "./surveyFootprint.ts";

/** Vertical intersections with the registered FloorSurface triangles only.
 * Both windings count. No lateral tolerance, snapping or use of the station network. */
export function sectionAt(plan: SurveyFootprint, east: number, north: number): number[] {
  const { triangles: xy, heights: h } = plan;
  if (!h || h.length % 3 !== 0 || xy.length !== h.length * 2 || !Number.isFinite(east) || !Number.isFinite(north)) return [];
  const hits: number[] = [];
  for (let i = 0, j = 0; i < xy.length; i += 6, j += 3) {
    const ax = xy[i]!, ay = xy[i + 1]!, bx = xy[i + 2]!, by = xy[i + 3]!, cx = xy[i + 4]!, cy = xy[i + 5]!;
    if (east < Math.min(ax, bx, cx) || east > Math.max(ax, bx, cx) ||
        north < Math.min(ay, by, cy) || north > Math.max(ay, by, cy)) continue;
    // A vertical face has no area in plan. Discard determinants within their roundoff error.
    const left = (bx - ax) * (cy - ay), right = (by - ay) * (cx - ax), det = left - right;
    if (Math.abs(det) <= 8 * Number.EPSILON * (Math.abs(left) + Math.abs(right))) continue;
    const a = (bx - east) * (cy - north) - (by - north) * (cx - east);
    const b = (cx - east) * (ay - north) - (cy - north) * (ax - east);
    const c = (ax - east) * (by - north) - (ay - north) * (bx - east);
    if (det > 0 ? a < 0 || b < 0 || c < 0 : a > 0 || b > 0 || c > 0) continue;
    const tp = h[j]! + (b * (h[j + 1]! - h[j]!) + c * (h[j + 2]! - h[j]!)) / det;
    if (Number.isFinite(tp)) hits.push(tp);
  }
  // The same edge may be evaluated in two local bases. Merge only numerical noise in T.P.
  hits.sort((a, b) => b - a);
  return hits.filter((tp, i) => !i || hits[i - 1]! - tp > 1e-9);
}
