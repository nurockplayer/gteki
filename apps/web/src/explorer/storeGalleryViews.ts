// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
/**
 * Straight-on close-ups of the upper gallery frontages (PARCO, P'PARCO, LUMINE Ikebukuro, Esola; 2026-12-23 JST).
 * One pose per authored feature, paired with the directory only through that feature's own `listing` index. A pose
 * needs ground and body room where the visitor stands, the whole sign in sight and the middle of the goods in sight,
 * past both colliders and display pieces. A frontage without such a spot is left out. Pure: the caller supplies the
 * probe. Renderer frame: x east, y up, z south, metres.
 */
import { EYE_HEIGHT, forward, type PieceBox, type PlanXZ, type Vec3, type ViewPose, type ViewProbe } from "./storeInteriorViews.ts";

export const GALLERY_STORES: ReadonlySet<string> =
  new Set(["ikebukuro-parco", "ikebukuro-pparco", "lumine-ikebukuro", "esola-ikebukuro"]);

/** The parts of a floor treatment's feature this module reads. */
export interface GalleryFeature { point: PlanXZ; listing: number; facing?: number; display?: string }
export interface GalleryView { listing: number; pose: ViewPose }

/** Eye to frontage. The aisles reserve 2.4 m; PARCO's diagonal dining hall needs a step in from the counter behind. */
const DISTANCES = [2.4, 2.2, 2];
const BODY = 0.3;
/** 55° frames the 4 m frontage from 2.4 m; closer spots widen the lens to the same frame. */
const FRAME = Math.tan(55 * Math.PI / 360) * 2.4;

/** Whether the segment a–b touches the box, an end inside it included. */
function crosses(a: Vec3, b: Vec3, { min, max }: PieceBox) {
  let t0 = 0, t1 = 1;
  for (let k = 0; k < 3; k++) {
    const d = b[k]! - a[k]!;
    if (Math.abs(d) < 1e-9) { if (a[k]! < min[k]! || a[k]! > max[k]!) return false; continue; }
    const p = (min[k]! - a[k]!) / d, q = (max[k]! - a[k]!) / d;
    t0 = Math.max(t0, Math.min(p, q)); t1 = Math.min(t1, Math.max(p, q));
    if (t0 > t1) return false;
  }
  return true;
}

export function planGalleryViews(
  { y, aisleX, features, pieces }: { y: number; aisleX: number; features: readonly GalleryFeature[]; pieces: readonly PieceBox[] },
  probe: ViewProbe,
): GalleryView[] {
  const standable = (x: number, z: number) => probe.floorAt(x, z, y) !== null && Array.from({ length: 8 }, (_, k) => forward(k * Math.PI / 4))
    .every(dir => probe.floorAt(x + dir[0] * BODY, z + dir[2] * BODY, y) !== null &&
      [0.45, EYE_HEIGHT].every(h => probe.distance([x, y + h, z], dir, BODY) >= BODY));
  const sees = (eye: Vec3, point: Vec3) => {
    const v = [point[0] - eye[0], point[1] - eye[1], point[2] - eye[2]] as const, far = Math.hypot(...v);
    return probe.distance(eye, [v[0] / far, v[1] / far, v[2] / far], far) >= far && !pieces.some(p => crosses(eye, point, p));
  };
  return features.flatMap(({ point: [x, z], listing, facing = Math.sign(aisleX - x), display }): GalleryView[] => {
    // Boutique and accessory portals open 0.51 m before the bay point, showcases and counters 0.55 m.
    const portal = display === "fashion" || display === "accessories";
    const front = x + facing * (portal ? 0.51 : 0.55);
    // Fragrance fascias hang lower than the rest. Sight lines end just before the frontage, clear of its own parts.
    const sign = y + (display === "beauty" ? 1.88 : 2.25);
    const shown = [[-1.9, sign], [0, sign], [1.9, sign], [-1, y + 0.8], [0, y + 0.8], [1, y + 0.8]]
      .map(([dz, h]): Vec3 => [front + facing * 0.03, h!, z + dz!]);
    for (const distance of DISTANCES) {
      const ex = front + facing * distance, eye: Vec3 = [ex, y + EYE_HEIGHT, z];
      if (!standable(ex, z) || !shown.every(p => sees(eye, p))) continue;
      const fov = Math.atan(FRAME / distance) * 360 / Math.PI;
      return [{ listing, pose: { id: "display", eye, target: [portal ? x - facing * 0.53 : x, y + 1.42, z], fov, score: 0 } }];
    }
    return [];
  });
}
