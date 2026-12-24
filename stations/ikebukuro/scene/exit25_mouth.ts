// Exit 25 street opening (2026-12-17 JST): surveyed closure and upper flight. Display data only. Nothing here is walkable,
// a collider, a camera blocker or a route. context.ts (street cut) belongs to another owner.
import type { EnuXY } from "./exit32_mouth.ts";

/**
 * PLATEAU ubld 53394576 (`53394576_ubld_6697_op.gml`, sha256 38f17964…ac09; room ubld_6115731d-…-4fcc1b7a332e_room1),
 * reprojected to station ENU (x east, y north, m; z = TP). Read 2026-12-17 JST from `.qa/opengml17/ubld_enu.json`.
 * - inner: ClosureSurface poly-e679d174… + poly-f9e326b5…, flat at TP 32.323, SW→SE→NE→NW (CCW), 3.0535 × 7.1408 m.
 *   Its four sides are the room's InteriorWallSurface: the south side (b39194d9, 4d9e83d1) is the street slab edge,
 *   TP 31.618–32.323. The long sides (9691fe15/0910a3a6 W, 08d6658d/718838e6 E) and the north side (eb03f42b/15af5a8a)
 *   run down to the stair. The north side lies under the top step.
 * - outer: the PLATEAU ClosureSurface ring, 0.10 m round it, same order (CCW), 23.877 m².
 * - kiosk: the street surface GLB's 12-triangle cover. Base TP 32.164/32.20 (high/low), roof TP 35.228/35.20. Its west wall
 *   stands on the inner west plane (−9…+10 mm) and its east wall 0.18–0.20 m east of the inner east side.
 * - stair: EF_35 treads in the opening frame (w across SW→SE, s along SW→NW, m). The tread of flight 1 is at TP 29.049
 *   for s −0.043…0.258. Above it the landing is at TP 29.225 for s 0.258…1.745. Flight 2 has 18 risers of 0.17211 m every
 *   0.29971 m from s 1.745; its last riser is at s 6.84, then the TP 32.323 top step runs to the north side. Each tread spans
 *   w 0…3.053, the full width of the opening.
 */
export const X25_MOUTH = {
  edgeId: "ne_j__x25",
  top: 32.323,
  lowerCeiling: 31.618,
  inner: [[109.65, 116.288], [112.621, 115.583], [114.269, 122.531], [111.298, 123.235]] as readonly EnuXY[],
  outer: [[109.53, 116.214], [112.695, 115.463], [114.389, 122.605], [111.224, 123.356]] as readonly EnuXY[],
  kiosk: [[109.335, 114.998], [112.485, 114.242], [114.565, 122.929], [111.415, 123.683]] as readonly EnuXY[],
  kioskRoof: 35.2,
  stair: { lowTread: 29.049, landing: 29.225, landingFrom: 0.258, riserFrom: 1.745, going: 0.29971, rise: 0.17211, risers: 18 },
} as const;

const [sw, se, ne, nw] = X25_MOUTH.inner as [EnuXY, EnuXY, EnuXY, EnuXY];
/** Mean width and length of the opening, m. */
export const X25_W = 3.0535, X25_L = 7.1403;

/** Opening frame → ENU. Bilinear, so (0,0), (W,0), (W,L), (0,L) are the surveyed corners exactly. */
export function x25Enu(w: number, s: number): EnuXY {
  const a = w / X25_W, b = s / X25_L;
  const f = (i: 0 | 1) => (1 - a) * (1 - b) * sw[i] + a * (1 - b) * se[i] + a * b * ne[i] + (1 - a) * b * nw[i];
  return [f(0), f(1)];
}

/** ENU → opening frame (orthogonal projection; within 1 mm of the bilinear frame inside the opening). */
export function x25Local(e: number, n: number): [w: number, s: number] {
  const ux = (se[0] - sw[0]) / X25_W, uy = (se[1] - sw[1]) / X25_W, len = Math.hypot(nw[0] - sw[0], nw[1] - sw[1]);
  const vx = (nw[0] - sw[0]) / len, vy = (nw[1] - sw[1]) / len, dx = e - sw[0], dy = n - sw[1];
  return [dx * ux + dy * uy, dx * vx + dy * vy];
}

/** Surveyed walking surface (TP) under station s inside the opening. */
export function x25Tread(s: number): number {
  const { lowTread, landing, landingFrom, riserFrom, going, rise, risers } = X25_MOUTH.stair;
  if (s < landingFrom) return lowTread;
  if (s < riserFrom) return landing;
  return landing + rise * Math.min(risers, Math.floor((s - riserFrom) / going + 1e-3) + 1);
}

/** Nosing line (TP) at station s: the line through the tread front edges, level across the landing. */
export function x25Pitch(s: number): number {
  const { lowTread, landing, landingFrom, riserFrom, going, rise } = X25_MOUTH.stair;
  if (s < landingFrom) return landing + (s - landingFrom) * (landing - lowTread) / 0.301;
  return Math.max(landing, Math.min(X25_MOUTH.top, landing + rise + (s - riserFrom) * rise / going));
}
