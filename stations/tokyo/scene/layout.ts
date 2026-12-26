// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
/**
 * Authored plan of Tokyo Station's ground floor and Yamanote platforms, in the station's own axis: x across the tracks
 * (west to east), −z along them (north-north-east), metres; heights are Tokyo Peil. The outline follows the PLATEAU shells
 * (domes, canopies, frontage); passage widths, gates and stairs are illustrative and unsurveyed.
 */
import { outline, wallBays, type HallBay, type Rect } from "../../shared/plateau-city/plan.ts";

export const AXIS_DEG = 17;
export const FLOOR = 3.4, CEILING = 7, DECK = 9.2, VIADUCT = 8.05;

export const DOMES = [
  { id: "north", x: -97, z: -89.7, ja: "丸の内北口", en: "Marunouchi North" },
  { id: "south", x: -97, z: 110.4, ja: "丸の内南口", en: "Marunouchi South" },
] as const;
/** Inside radius of the dome halls. */
export const DOME_R = 8.6;

export const CENTRAL: Rect = [-112, -5.5, 152, 5.5];
export const HALLS: readonly Rect[] = [
  CENTRAL,
  ...DOMES.flatMap((d): Rect[] => [[-112, d.z - 4.5, 100, d.z + 4.5], [d.x - DOME_R, d.z - DOME_R, d.x + DOME_R, d.z + DOME_R]]),
  [-82, -94.2, -72, 114.9], [100, -94.2, 110, 114.9],
  // Yaesu lobby, over the head of the surveyed stairs down to B1.
  [113, 5.5, 145, 62],
];

/** Yamanote faces: track 4 (inner loop) east of island 3/4, track 5 (outer loop) west of island 5/6. */
export const PLATFORMS = [
  { track: 4, x: -53.5, width: 8, turn: false, stairZ: 5.5, dir: 1 },
  { track: 5, x: -37.13, width: 10, turn: true, stairZ: 105.9, dir: -1 },
] as const;
export const PLATFORM_LENGTH = 140, STAIR_W = 3.2;
const steps = Math.round((DECK - FLOOR) / 0.165);
export const STAIR_RUN = steps * 0.31;
/** Platform z range from the stair head outward. */
export const platformSpan = (p: (typeof PLATFORMS)[number]): [number, number] => {
  const head = p.stairZ + p.dir * STAIR_RUN;
  return p.dir > 0 ? [head, head + PLATFORM_LENGTH] : [head - PLATFORM_LENGTH, head];
};

/** Fare gates, across a passage running along x. */
export const GATES = [
  { id: "marunouchi-north", x: -85.4, z: -89.7, half: 4.5, ja: "丸の内北口改札", en: "Marunouchi North Gate" },
  { id: "marunouchi-central", x: -85.4, z: 0, half: 5.5, ja: "丸の内中央口改札", en: "Marunouchi Central Gate" },
  { id: "marunouchi-south", x: -85.4, z: 110.4, half: 4.5, ja: "丸の内南口改札", en: "Marunouchi South Gate" },
  { id: "yaesu-central", x: 111.5, z: 0, half: 5.5, ja: "八重洲中央口改札", en: "Yaesu Central Gate" },
] as const;

/** Street doors and stair feet left open in the outline. */
export const DOORWAYS: readonly Rect[] = [
  [-116, -5.5, -112, 5.5], [152, -5.5, 156, 5.5],
  ...DOMES.map((d): Rect => [-116, d.z - 4.5, -112, d.z + 4.5]),
  ...PLATFORMS.map((p): Rect => [p.x - STAIR_W / 2, Math.min(p.stairZ, p.stairZ + p.dir), p.x + STAIR_W / 2, Math.max(p.stairZ, p.stairZ + p.dir)]),
  [145, 40, 149, 50],
];

export const sides = () => outline(HALLS, DOORWAYS);
/** Shopfront bays along the hall walls, clear of doors, stairs, gates and junctions. */
export const hallBays = (width = 4.6): HallBay[] => wallBays(sides(), width, (x, z) => x < -88 || GATES.some(g => Math.abs(x - g.x) < 5 && Math.abs(z - g.z) < 9));

/** Other islands under their PLATEAU canopies, for the view from the platform: deck only, no access. */
export const ISLANDS = [
  { x: -16.5, w: 9, y: DECK, top: 14.2, look: "local" }, { x: 2, w: 10, y: DECK, top: 16, look: "local" },
  { x: 22.6, w: 10, y: DECK, top: 16.6, look: "east" }, { x: 43.1, w: 10, y: DECK, top: 16.4, look: "east" },
  { x: 64.3, w: 9, y: DECK, top: 19, look: "central" }, { x: 84.3, w: 9, y: DECK, top: 18.5, look: "central" }, { x: 103.3, w: 9, y: DECK, top: 17.8, look: "central" },
] as const;
