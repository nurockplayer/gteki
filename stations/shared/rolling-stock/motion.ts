// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
/** Where a stopping train is in its cycle, and how far its doors are open. Pure, so every station clock tells it the same way. */

/** Phases from the start of a cycle. */
export type StopPhase = "away" | "approach" | "stopped" | "opening" | "open" | "closing" | "closed" | "leaving";

/** Seconds from the start of a cycle at which each phase ends, in order. */
export type StopEnds = readonly (readonly [StopPhase, number])[];

/** Where a train is `seconds` into a cycle: its phase, metres travelled past the stop (+ in the running direction) and door opening 0 to 1. */
export function stopPose(ends: StopEnds, seconds: number, travel: number): { phase: StopPhase; along: number; open: number } {
  const i = ends.findIndex(e => seconds < e[1]), [phase, end] = ends[i]!, start = i ? ends[i - 1]![1] : 0, p = (seconds - start) / (end - start);
  const along = phase === "approach" ? -travel * (1 - p) ** 2 : phase === "leaving" ? travel * p ** 2 : 0;
  return { phase, along, open: phase === "opening" ? p : phase === "open" ? 1 : phase === "closing" ? 1 - p : 0 };
}
