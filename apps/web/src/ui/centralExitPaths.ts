// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import type { NavmeshPaths } from "@gteki/scene-api";

type XYZ = [number, number, number];

// Central 2 preview only. The public bake predates the representative JR and
// retail interiors. These are walking lines within existing edges, in ENU
// metres, checked against the preview's ground and body on both quality levels.
// They do not locate new doors, move anchors, or supply missing bake directions.
const turns: Record<string, { from: XYZ; to: XYZ; via: XYZ[] }[]> = {
  // Orange Road passes two separate JR supports, on opposite sides of the lane.
  or_s__or_n: [
    { from: [-97,-37.5,27.58], to: [-64.19,38.95,27.58], via: [[-72.937,19.709,27.58],[-69.394,27.966,27.58]] },
    { from: [-61.77,44.58,27.91], to: [-47,79,27.91], via: [[-58.537,49.959,27.91],[-56.942,53.676,27.91]] },
  ],
  // Keep both directions on the level strip beside the JR approach to 20a and 20c.
  n_west__c_w: [{ from: [-44.17,97.1,27.91], to: [-58.37,82.3,27.91], via: [[-50.3525,85.25,27.91]] }],
  // Stay on the flat public passage south of the preview escalator well.
  n_c__n_e: [{ from: [85.43,109.8,28.45], to: [97,111,28.45], via: [[86,108,28.45],[92,108,28.45]] }],
  // Follow the rendered incline at 22. The baked stair profile starts rising
  // before the foot and would carry the walker up to 41 cm above the floor.
  n_c__x22: [{ from: [72.5,118,28.45], to: [75.52,116.59,30.07], via: [[73.18,117.68,28.45]] }],
  // The return flight at 18 and the level approach to the stair between 38 and 41.
  w_n__x18: [{ from: [-95.33,156.42,29.22], to: [-93.5,155.5,30.38], via: [
    [-94.843,156.563,29.55],[-94.673,156.473,29.55],[-94.453,156.363,29.72],[-94.233,156.253,29.88],
    [-94.003,156.143,30.3],[-93.783,156.033,30.22],[-93.563,155.923,30.38],
  ] }],
  s38_j__s41_j: [{ from: [52,-65,29.05], to: [55,-70,29.05], via: [[53.13,-69.5,29.05]] }],
};

export function fitCentralExit(edges: NavmeshPaths["edges"], id: string): boolean {
  const edge = edges[id];
  if (!edge?.forward || !edge.reverse || edge.suspectPolyline) return false;
  // Exit 26's bake climbs the final joint and stops beside the top tread.
  // Preserve the climb and finish on the measured top tread.
  if (id === "ne_j__x26") {
    const end: XYZ[] = [[101.5,92.5,31.73],[101.33,92.33,31.9],[101.17,92.17,32.07],[101.19,92.05,32.12]];
    if (!end.every((p, i) => p.every((v, k) =>
      edge.forward!.at(i - end.length)?.[k] === v && edge.reverse![end.length - 1 - i]?.[k] === v))) return false;
    const top: XYZ = [101,92,32.246];
    edges[id] = { forward: [...edge.forward.slice(0, -1), top], reverse: [top, ...edge.reverse.slice(1)] };
  }
  for (const turn of turns[id] ?? []) {
    const same = (p: XYZ) => (q: XYZ) => p.every((v, i) => q[i] === v);
    for (const dir of ["forward", "reverse"] as const) {
      const path = edges[id]![dir]!;
      const forward = dir === "forward";
      const a = path.findIndex(same(forward ? turn.from : turn.to));
      const b = path.findIndex(same(forward ? turn.to : turn.from));
      if (a < 0 || b <= a) return false;
      const via = forward ? turn.via : turn.via.slice().reverse();
      edges[id] = { ...edges[id], [dir]: [...path.slice(0, a + 1), ...via, ...path.slice(b)] };
    }
  }
  return true;
}
