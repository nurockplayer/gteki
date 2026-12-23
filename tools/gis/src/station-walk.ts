// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors

import { stationGround, type Part, type Vec } from './station-ground.js';
import { stationStairs } from './station-stairs.js';
import { stationLinks } from './station-links.js';
import { stationReach } from './station-reach.js';

type Heading = [number, number];
type Entry = { spawn: Vec; direction: Heading; clearMetres: number };

/** Prefer wide floor patches. The incenter is farther from narrow edges than the centroid. */
function seeds({ positions: p, indices: ix }: Part) {
  const list: { point: Vec; radius: number; angles: number[] }[] = [];
  const length = (a: number, b: number) => Math.hypot(p[a] - p[b], p[a + 2] - p[b + 2]);
  for (let i = 0; i < ix.length; i += 3) {
    const a = 3 * ix[i], b = 3 * ix[i + 1], c = 3 * ix[i + 2];
    const bc = length(b, c), ca = length(c, a), ab = length(a, b);
    const perimeter = bc + ca + ab;
    const cross = (p[b] - p[a]) * (p[c + 2] - p[a + 2]) - (p[c] - p[a]) * (p[b + 2] - p[a + 2]);
    if (!cross) continue;
    const axis = (d: number) => (bc * p[a + d] + ca * p[b + d] + ab * p[c + d]) / perimeter;
    // The longest edge of a floor triangle is often the diagonal of a long corridor.
    // Try the actual perimeter directions too, so the initial view follows the walls.
    const angle = (u: number, v: number) => Math.atan2(p[v + 2] - p[u + 2], p[v] - p[u]);
    list.push({ point: [axis(0), axis(1), axis(2)], radius: Math.abs(cross) / perimeter,
      angles: [angle(a, b), angle(b, c), angle(c, a)] });
  }
  return list.sort((a, b) => b.radius - a.radius);
}

/** Search only for a preview spawn. Never infer a route or connectivity between separate patches. */
export function stationWalk(parts: Part[], repairBatches?: number) {
  const ground = stationGround(parts);
  const floor = parts.find(part => part.kind === 'floor');
  let entry: Entry | null = null;
  let checked = 0;
  // Probe in both directions using the same continuous collision checks as the viewer.
  // Prefer a long clear view with some space either side. Cap search on complex surveys.
  let best = 0;
  search: for (const { point, angles } of floor ? seeds(floor) : []) {
    const spawn = ground.stand(point);
    if (!spawn) continue;
    if (++checked > 48) break;
    const headings = angles.flatMap(angle => [angle, angle + Math.PI]);
    for (let i = 0; i < 16; ++i) headings.push(i * Math.PI / 8);
    for (const yaw of headings) {
      const dx = Math.cos(yaw), dz = Math.sin(yaw);
      let at = spawn;
      let clearMetres = 0;
      for (; clearMetres < 24; ++clearMetres) {
        const next = ground.move(at, dx, dz);
        if (!next) break;
        const back = ground.move(next, -dx, -dz);
        if (!back || Math.abs(back[1] - at[1]) > 0.001) break;
        at = next;
      }
      if (clearMetres < 2) continue;
      const wide = [-1, 1].every(side => ground.move(spawn, side * dz, -side * dx));
      const score = clearMetres + (wide ? 4 : 0);
      if (score > best) {
        best = score;
        entry = { spawn, direction: [dx, dz], clearMetres };
        if (wide && clearMetres === 24) break search;
      }
    }
  }
  const flights = stationStairs(parts);
  const { links, rejected } = stationLinks(parts, ground, flights);
  const reach = stationReach(parts, ground, entry?.spawn ?? null, links, repairBatches);
  return { stats: ground.stats, entry, analysis: { flights, links, rejected, reach } };
}
