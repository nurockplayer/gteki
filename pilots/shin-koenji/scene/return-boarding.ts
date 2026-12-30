// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
/**
 * Whether a player standing at a platform opening of Shin-koenji can enter the Ikebukuro-bound train on platform 2.
 * A pure decision on train.ts' clock: no second clock, geometry, gate motion or transfer lives here. The caller says
 * which platform the player is on, which opening the player stands at, that the train body is loaded, and what it
 * confirmed for that opening's gate.
 *
 * The kit turns platform 2 half a turn: an opening at door d of DOORS in the platform's own frame sits at world
 * x = side * d, so platform 2 (side -1, the north bank) mirrors DOORS to -d. Its train runs in that same frame, so
 * the standing doors line up with those openings. Platform 2 runs half a 120 s headway after platform 1 (train.ts).
 */
import { DOORS, trainAt } from "./train.ts";

/** Platform 1 is the south bank (side 1); platform 2 is the north bank (side -1), the Ikebukuro-bound side. */
export type BoardingPlatform = 1 | 2;

/** World x of the 18 openings on `platform`, in DOORS order. Platform 2's half-turn frame mirrors x. */
export function platformOpenings(platform: BoardingPlatform): readonly number[] {
  const side = platform === 1 ? 1 : -1;
  return DOORS.map(door => side * door);
}

export interface ReturnBoardingQuery {
  /** Seconds on train.ts' clock. */
  elapsed: number;
  /** Platform the player stands on. Only platform 2 boards the Ikebukuro-bound train. */
  platform: BoardingPlatform;
  /** World x of the platform opening the player is at. */
  opening: number;
  /** True while the Ikebukuro-bound train body is loaded in the scene. */
  trainLoaded: boolean;
  /** The opening's gate state the caller confirmed this frame: its opening in world x and how open, 0 shut to 1 fully
   * open. Null when the caller has none. */
  gate: { opening: number; open: number } | null;
}

/**
 * True only when the player is on platform 2 at one of its 18 openings, the caller confirmed that same opening's gate
 * fully open, the train body is loaded, and trainAt(elapsed, -1) stands there fully open and boarding. The far
 * platform, a wrong opening, a closed or partial gate, an unloaded train, partial opening, the closing phase (whose
 * `open` still reads 1 at its start), a moving train and an absent train all fail.
 */
export function canBoardReturnTrain(query: ReturnBoardingQuery): boolean {
  const { elapsed, platform, opening, trainLoaded, gate } = query;
  if (platform !== 2 || !platformOpenings(2).includes(opening) || !trainLoaded) return false;
  if (!gate || gate.opening !== opening || gate.open !== 1) return false;
  const train = trainAt(elapsed, -1);
  return !!train && train.boarding && train.phase === "open" && train.along === 0 && train.open === 1;
}