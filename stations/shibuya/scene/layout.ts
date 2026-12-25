// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
/**
 * Authored plan of Shibuya Station's Yamanote island and the halls under it, in the station's own axis: x across the tracks
 * (west to east), −z along them (north-north-west), metres; heights are Tokyo Peil. It sits in the gap the PLATEAU shells
 * leave for the tracks. One island serves both directions since January 2023; its width, stairs, gates and halls here are
 * illustrative and unsurveyed. The square and the crossing are placed between the surveyed stair heads.
 */
import { outline, wallBays, type Gate, type HallBay, type Rect } from "../../shared/plateau-city/plan.ts";

/** Station axis and its origin in station ENU. */
export const AXIS_DEG = -12, ORIGIN = { x: 22, y: 10 };
export const FLOOR = 15.1, CEILING = 18.7, DECK = 21, VIADUCT = 19.85;
export const HALLS: readonly Rect[] = [[-24, -58, 16, -44], [-14, -44, -5, 48], [5, -44, 14, 48], [-14, 36, 24, 48]];
export const STAIR_W = 4, PLATFORM_LENGTH = 140;
export const STAIR_RUN = Math.round((DECK - FLOOR) / 0.165) * 0.31;
/** The island: outer loop on its west edge, inner loop on its east edge (trains keep left). */
export const ISLAND = { x: 0, width: 13, stairZ: -44, dir: 1 } as const;
export const GATES: readonly Gate[] = [
  { id: "hachiko", x: -17.5, z: -51, half: 6, ja: "ハチ公改札", en: "Hachiko Gate" },
  { id: "east", x: 18.5, z: 42, half: 5, ja: "東側改札（イメージ）", en: "East Gate (illustrative)" },
];
export const DOORWAYS: readonly Rect[] = [[-28, -58, -24, -44], [24, 36, 28, 48], [-STAIR_W / 2, -44, STAIR_W / 2, -43]];
export const sides = () => outline(HALLS, DOORWAYS);
export const hallBays = (width = 4.4): HallBay[] => wallBays(sides(), width, (x, z) => GATES.some(g => Math.abs(x - g.x) < 4.5 && Math.abs(z - g.z) < 9) || x < -20 || x > 20);

/** Corners of the scramble crossing, station ENU: Hachiko side, then clockwise seen from above. */
export const CROSSING: Record<"se" | "sw" | "nw" | "ne", readonly [number, number]> = { se: [-57, 96], sw: [-93, 97], nw: [-91, 124], ne: [-56, 121] };
export const HACHIKO = { x: -60, y: 72 } as const;
/** Paved square in front of the gate, station ENU. */
export const SQUARE = { x0: -76, y0: 52, x1: -13, y1: 91 } as const;

const c = Math.cos(AXIS_DEG * Math.PI / 180), s = Math.sin(AXIS_DEG * Math.PI / 180);
export const toEnu = (x: number, z: number): [number, number] => [ORIGIN.x + x * c - z * s, ORIGIN.y - x * s - z * c];
