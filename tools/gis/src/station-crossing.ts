// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors

// How a walking body finds a checked stair link, starts across it and follows it. The offline viewer and
// station-replay run this same code, so a replayed crossing is the one a visitor gets. glTF metres, Y up. Pure, and
// with type imports only, so that the browser can run it.

import type { stationGround, Vec } from './station-ground.ts';
import type { Link } from './station-links.ts';
import type { Flight } from './station-stairs.ts';

type Ground = ReturnType<typeof stationGround>;
/** The points still ahead. While `approaching`, the first of them is reached over the ground. */
export type Crossing = { path: Vec[]; approaching: boolean };

/**
 * The link with the nearest landing in reach, and whether it leads up from there. A landing in reach in plan may be
 * behind glass, across a narrow gap or on another storey.
 */
export function nearbyLink(ground: Ground, links: Link[], foot: Vec) {
  let best = .85, choice: { link: Link; up: boolean } | null = null;
  for (const link of links) {
    for (const end of [link.low, link.high]) {
      const dx = end[0] - foot[0], dz = end[2] - foot[2];
      const distance = Math.hypot(dx, dz);
      if (distance >= best || Math.abs(end[1] - foot[1]) > .25) continue;
      const at = ground.move(foot, dx, dz);
      if (!at || Math.abs(at[1] - end[1]) > .001) continue;
      choice = { link, up: end === link.low };
      best = distance;
    }
  }
  return choice;
}

/** The way over a link from its lower landing, or down from the upper one. */
export function startCrossing(flights: Flight[], link: Link, up: boolean): Crossing {
  // Use the same straight axis as the clearance check, even on mm-rounded treads.
  const [x, , z] = link.low, dx = link.high[0] - x, dz = link.high[2] - z;
  // Between two flights the path stays level from one end of the measured landing to the other.
  const [lower, upper = []] = (link.flights ?? [link.flight]).map((n) => flights[n].treads);
  const centres = [...lower, ...(link.landing ?? []), ...upper].map(([tx, ty, tz]): Vec => {
    const t = ((tx - x) * dx + (tz - z) * dz) / (dx * dx + dz * dz);
    return [x + dx * t, ty, z + dz * t];
  });
  const path = [link.low, ...centres, link.high];
  if (!up) path.reverse();
  return { path, approaching: true };
}

/**
 * Approach on the current ground first. Follow the checked line through each measured
 * tread and landing at constant speed, ending on the opposite standable landing.
 * `crossing` is null once it is over, and also when the approach is `blocked`.
 */
export function advanceCrossing(ground: Ground, foot: Vec, crossing: Crossing | null, distance: number) {
  while (crossing && distance > 0) {
    const [to, ...rest] = crossing.path;
    const delta = to.map((value, i) => value - foot[i]);
    const length = Math.hypot(...delta);
    if (distance < length) {
      const next = foot.map((value, i) => value + delta[i] * distance / length) as Vec;
      const at = crossing.approaching ? ground.move(foot, next[0] - foot[0], next[2] - foot[2]) : next;
      return at ? { foot: at, crossing, blocked: false } : { foot, crossing: null, blocked: true };
    }
    foot = to;
    crossing = rest.length ? { path: rest, approaching: false } : null;
    distance -= length;
  }
  return { foot, crossing, blocked: false };
}
