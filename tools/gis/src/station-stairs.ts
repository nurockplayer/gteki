// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors

// Straight stair flights found in station triangles. glTF metres, Y up. Unverified geometry only:
// no clearance, landing or access check, and no navigation edge.
//
// 1. Two right triangles on one diagonal make a tread rectangle, so every tread is real surface.
// 2. A tread links to a matching one exactly one depth ahead and one riser up.
// 3. Maximal chains of links with an even riser are the flights.

import type { Part, Vec } from './station-ground.ts';

/** `treads` are rectangle centres, low to high. `run` is the centre spacing and `rise` one riser. */
export type Flight = { treads: Vec[]; width: number; run: number; rise: number };

const MIN_TREADS = 4;
const MIN_DEPTH = 0.2, MAX_DEPTH = 0.5, MIN_WIDTH = 0.6; // width always exceeds depth, which fixes the uphill axis
const MIN_RISE = 0.08, MAX_RISE = 0.23;
const TOL = 0.01; // size and position mismatch, metres; mm-rounded corners need about 3 mm
const FLAT = 0.005; // height spread within one tread triangle
const SKEW = 0.03; // sine of the angle error between edges
const UNDER = 0.5; // a matching flight this close below another is its underside
const CELL = 0.5;

/** (ux, uz) is the unit plan axis across the depth, with arbitrary sign. */
type Tread = { at: Vec; ux: number; uz: number; width: number; depth: number };
/** (ux, uz) points uphill. */
type Step = { from: Tread; to: Tread; rise: number; ux: number; uz: number };

const alike = (a: Tread, b: Tread) => Math.abs(a.width - b.width) <= TOL && Math.abs(a.depth - b.depth) <= TOL &&
  Math.abs(a.ux * b.uz - a.uz * b.ux) <= SKEW;
const sameWay = (a: Step, b: Step) => a.ux * b.ux + a.uz * b.uz > 0;

/** Treads bucketed by plan position. */
function treadIndex() {
  const cells = new Map<string, Tread[]>(), treads: Tread[] = [];
  const cell = (v: number) => Math.floor(v / CELL);
  /** Treads whose centre is within TOL of (x, z) in plan. */
  function near(x: number, z: number) {
    const found: Tread[] = [];
    for (let i = cell(x - TOL); i <= cell(x + TOL); i++) {
      for (let j = cell(z - TOL); j <= cell(z + TOL); j++) {
        for (const t of cells.get(`${i},${j}`) ?? []) {
          if (Math.hypot(t.at[0] - x, t.at[2] - z) <= TOL) found.push(t);
        }
      }
    }
    return found;
  }
  /** Coincident copies (double-sided or repeated surfaces) are kept once. */
  function add(tread: Tread) {
    const [x, y, z] = tread.at;
    if (near(x, z).some((t) => Math.abs(t.at[1] - y) <= TOL && alike(t, tread))) return;
    const key = `${cell(x)},${cell(z)}`, bucket = cells.get(key);
    if (bucket) bucket.push(tread);
    else cells.set(key, [tread]);
    treads.push(tread);
  }
  return { treads, near, add };
}

function findTreads(parts: Part[]) {
  const index = treadIndex();
  // Hypotenuse end sum (twice the rectangle centre) -> plan positions of the right-angled corners seen there.
  const halves = new Map<string, [number, number][]>();
  for (const { kind, positions: P, indices } of parts) {
    if (kind !== 'floor' && kind !== 'fitment') continue;
    const gap = (a: number, b: number) => Math.hypot(P[a]! - P[b]!, P[a + 2]! - P[b + 2]!);
    for (let i = 0; i + 2 < indices.length; i += 3) {
      const a = indices[i]! * 3, b = indices[i + 1]! * 3, c = indices[i + 2]! * 3;
      const ya = P[a + 1]!, yb = P[b + 1]!, yc = P[c + 1]!;
      if (!(Math.max(ya, yb, yc) - Math.min(ya, yb, yc) <= FLAT)) continue;

      // Corner p faces the longest edge q-r; the long leg p-q runs along the tread.
      const ab = gap(a, b), bc = gap(b, c), ca = gap(c, a);
      let p = b, q = a, r = c, pq = ab, pr = bc;
      if (ab >= bc && ab >= ca) [p, q, r, pq, pr] = [c, a, b, ca, bc];
      else if (bc >= ca) [p, q, r, pq, pr] = [a, b, c, ab, ca];
      if (pq < pr) [q, r, pq, pr] = [r, q, pr, pq];
      if (!(pq >= MIN_WIDTH && pr >= MIN_DEPTH && pr <= MAX_DEPTH)) continue;
      const px = P[p]!, pz = P[p + 2]!;
      const lx = (P[q]! - px) / pq, lz = (P[q + 2]! - pz) / pq;
      if (Math.abs(lx * (P[r]! - px) + lz * (P[r + 2]! - pz)) > SKEW * pr) continue;

      const sx = P[q]! + P[r]!, sy = P[q + 1]! + P[r + 1]!, sz = P[q + 2]! + P[r + 2]!;
      const key = `${sx},${sy},${sz}`, corners = halves.get(key);
      if (!corners) {
        halves.set(key, [[px, pz]]);
      } else if (corners.some(([x, z]) => Math.hypot(x + px - sx, z + pz - sz) <= TOL)) {
        index.add({ at: [sx / 2, sy / 2, sz / 2], ux: -lz, uz: lx, width: pq, depth: pr });
      } else {
        corners.push([px, pz]);
      }
    }
  }
  return index;
}

/** Whether every tread sits on the evenly spaced line from the first to the last. */
function even(chain: Tread[]) {
  const a = chain[0]!.at, b = chain.at(-1)!.at, n = chain.length - 1;
  return chain.every(({ at }, i) =>
    Math.hypot(...at.map((v, k) => v - a[k]! - (b[k]! - a[k]!) * i / n)) <= TOL);
}

/** Straight flights of at least four matching, touching, evenly rising treads. Each is reported once. */
export function stationStairs(parts: Part[]): Flight[] {
  const { treads, near } = findTreads(parts);

  const up = new Map<Tread, Step[]>(), down = new Map<Tread, Step[]>(), steps: Step[] = [];
  const push = (map: Map<Tread, Step[]>, tread: Tread, step: Step) => {
    const list = map.get(tread);
    if (list) list.push(step);
    else map.set(tread, [step]);
  };
  for (const from of treads) {
    for (const sign of [1, -1]) {
      const ux = from.ux * sign, uz = from.uz * sign;
      for (const to of near(from.at[0] + ux * from.depth, from.at[2] + uz * from.depth)) {
        const rise = to.at[1] - from.at[1];
        if (rise < MIN_RISE || rise > MAX_RISE || !alike(from, to)) continue;
        const step = { from, to, rise, ux, uz };
        steps.push(step);
        push(up, from, step);
        push(down, to, step);
      }
    }
  }

  // A chain starts at a step that continues no other, and always climbs, so none is reversed or repeated.
  const continues = (a: Step, b: Step) => sameWay(a, b) && Math.abs(a.rise - b.rise) <= TOL;
  const chains: { first: Step; treads: Tread[] }[] = [];
  const used = new Map<Tread, Step[]>(); // tread -> first step of each flight through it
  for (const first of steps) {
    if (down.get(first.from)?.some((step) => continues(step, first))) continue;
    const chain = [first.from];
    for (let step: Step | undefined = first; step;) {
      const last: Step = step;
      chain.push(last.to);
      step = up.get(last.to)?.find((next) => continues(last, next));
    }
    if (chain.length < MIN_TREADS || !even(chain)) continue;
    chains.push({ first, treads: chain });
    for (const tread of chain) push(used, tread, first);
  }

  // Steps modelled as slabs or boxes have a second, parallel flight on their undersides: keep the top one.
  const covered = (tread: Tread, first: Step) => near(tread.at[0], tread.at[2]).some((over) => {
    const above = over.at[1] - tread.at[1];
    return above > 0 && above < UNDER && used.get(over)?.some((other) => sameWay(other, first));
  });
  return chains.filter(({ first, treads: chain }) => !chain.every((tread) => covered(tread, first)))
    .map(({ treads: chain }) => {
      const a = chain[0]!.at, b = chain.at(-1)!.at, n = chain.length - 1;
      return {
        treads: chain.map(({ at }) => at),
        width: chain.reduce((sum, { width }) => sum + width, 0) / chain.length,
        run: Math.hypot(b[0] - a[0], b[2] - a[2]) / n,
        rise: (b[1] - a[1]) / n,
      };
    });
}
