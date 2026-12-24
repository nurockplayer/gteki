// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors

// Straight stair flights found in station triangles. glTF metres, Y up. Unverified geometry only:
// no clearance, landing or access check, and no navigation edge.
//
// 1. Two right triangles on one diagonal make a tread rectangle, so every tread is real surface.
// 2. A tread links to a matching one exactly one depth ahead and one riser up.
// 3. Maximal chains of links with an even riser are the flights.
// 4. The source may cut a tread in other ways. Level triangles joined edge to edge into one whole rectangle are cut in
//    two and go through the same steps. That only appends flights: those of step 3 stay, even inside a longer one.
// 5. A flight can cover part of its steps' width. The widest whole rectangle around each tread tells how far they go on.

import type { Part, Vec } from './station-ground.ts';

/**
 * `treads` are rectangle centres, low to high. `run` is the centre spacing and `rise` one riser. Where the steps are wider
 * than `width`, `sides` is how far all of them reach to the left and right of the centres, seen going up.
 */
export type Flight = { treads: Vec[]; width: number; run: number; rise: number; sides?: [number, number] };

const MIN_TREADS = 4;
const MIN_DEPTH = 0.2, MAX_DEPTH = 0.5, MIN_WIDTH = 0.6; // width always exceeds depth, which fixes the uphill axis
const MIN_RISE = 0.08, MAX_RISE = 0.23;
const TOL = 0.01; // size and position mismatch, metres; mm-rounded corners need about 3 mm
const FLAT = 0.005; // height spread within one tread triangle or patch
const SKEW = 0.03; // sine of the angle error between edges
const STRAIGHT = 0.002; // distance of a point on a straight side from that side
const UNDER = 0.5; // a matching flight this close below another is its underside
const CELL = 0.5;

/** (ux, uz) is the unit plan axis across the depth, with arbitrary sign. */
type Tread = { at: Vec; ux: number; uz: number; width: number; depth: number };
/** (ux, uz) points uphill. */
type Step = { from: Tread; to: Tread; rise: number; ux: number; uz: number };
type Run = { first: Step; treads: Tread[] };

const sameDepth = (a: Tread, b: Tread) => Math.abs(a.depth - b.depth) <= TOL &&
  Math.abs(a.ux * b.uz - a.uz * b.ux) <= SKEW;
const alike = (a: Tread, b: Tread) => Math.abs(a.width - b.width) <= TOL && sameDepth(a, b);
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

/** The first row equal to each row of `n` integers, found with a flat hash table: a station has millions of rows. */
function firstEqual(rows: Int32Array, n: number) {
  const first = new Int32Array(rows.length / n), mask = 2 ** Math.ceil(Math.log2(2 * first.length + 1)) - 1;
  const table = new Int32Array(mask + 1).fill(-1);
  for (let i = 0; i < first.length; i++) {
    let slot = 0;
    for (let k = 0; k < n; k++) {
      slot = Math.imul(slot ^ rows[n * i + k]!, 0x9e3779b1);
      slot ^= slot >>> 15;
    }
    for (slot &= mask; table[slot]! >= 0; slot = (slot + 1) & mask) {
      let k = 0;
      while (k < n && rows[n * table[slot]! + k] === rows[n * i + k]) k++;
      if (k === n) break;
    }
    if (table[slot]! < 0) table[slot] = i;
    first[i] = table[slot]!;
  }
  return first;
}

/**
 * The outline, as a ring of vertices, of each patch of three or more level triangles joined edge to edge, unless it has
 * a hole. Vertices with the same `vertex` entry count as one.
 */
function* outlines({ positions: P, indices }: Part, vertex: Int32Array) {
  const corner = new Int32Array(indices.length); // the vertex where each edge of a level triangle starts
  let size = 0;
  for (let i = 0; i + 2 < indices.length; i += 3) {
    const a = indices[i]!, b = indices[i + 1]!, c = indices[i + 2]!;
    const ya = P[3 * a + 1]!, yb = P[3 * b + 1]!, yc = P[3 * c + 1]!;
    if (!(Math.max(ya, yb, yc) - Math.min(ya, yb, yc) <= FLAT)) continue;
    corner[size++] = vertex[a]!;
    corner[size++] = vertex[b]!;
    corner[size++] = vertex[c]!;
  }
  const end = (e: number) => corner[e % 3 === 2 ? e - 2 : e + 1]!;

  // Triangles join across an edge that exactly two of them have. The XOR of its two uses leads from one to the other.
  const ends = new Int32Array(2 * size);
  for (let e = 0; e < size; e++) {
    ends[2 * e] = Math.min(corner[e]!, end(e));
    ends[2 * e + 1] = Math.max(corner[e]!, end(e));
  }
  const edge = firstEqual(ends, 2), uses = new Int32Array(size), both = new Int32Array(size);
  for (let e = 0; e < size; e++) {
    uses[edge[e]!]!++;
    both[edge[e]!]! ^= e;
  }

  const seen = new Uint8Array(size / 3);
  for (let t = 0; t < seen.length; t++) {
    if (seen[t]) continue;
    seen[t] = 1;
    const patch = [t], rim: number[] = [];
    let low = Infinity, high = -Infinity;
    for (const s of patch) {
      for (let e = 3 * s; e < 3 * s + 3; e++) {
        const y = P[3 * corner[e]! + 1]!;
        low = Math.min(low, y);
        high = Math.max(high, y);
        if (uses[edge[e]!] !== 2) { rim.push(e); continue; }
        const next = Math.floor((both[edge[e]!]! ^ e) / 3);
        if (!seen[next]) { seen[next] = 1; patch.push(next); }
      }
    }
    if (patch.length < 3 || high - low > FLAT) continue; // two triangles need no other cut

    const beside = new Map<number, number[]>(); // rim vertex -> the rim vertices next to it
    for (const e of rim) {
      for (const [a, b] of [[corner[e]!, end(e)], [end(e), corner[e]!]] as const) {
        const list = beside.get(a);
        if (list) list.push(b);
        else beside.set(a, [b]);
      }
    }
    if ([...beside.values()].some((list) => list.length !== 2)) continue; // the rim touches itself
    const outline: number[] = [];
    for (let at = corner[rim[0]!]!, from = -1; at !== outline[0];) {
      outline.push(at);
      const [a, b] = beside.get(at)!;
      [from, at] = [at, a === from ? b! : a!];
    }
    if (outline.length === beside.size) yield outline; // a hole has a rim of its own
  }
}

/** The whole rectangles of a part, each cut in two. Points on their sides, or strips, gave them more triangles. */
function recut(part: Part): Part {
  const { kind, positions: P } = part, halves: number[] = [];
  /** Plan distance from vertex v to the segment a-b. */
  const off = (v: number, a: number, b: number) => {
    const ax = P[3 * a]!, az = P[3 * a + 2]!, ux = P[3 * b]! - ax, uz = P[3 * b + 2]! - az;
    const dx = P[3 * v]! - ax, dz = P[3 * v + 2]! - az;
    const t = Math.min(1, Math.max(0, (dx * ux + dz * uz) / (ux * ux + uz * uz || 1)));
    return Math.hypot(dx - t * ux, dz - t * uz);
  };
  // Every source polygon has its own vertices. Take each one alone first, as a tread can share an edge with a landing or
  // with the underside of the next step. Then join polygons at equal positions (+ 0 turns -0 into 0).
  const own = new Int32Array(P.length / 3).map((_, v) => v);
  const welded = firstEqual(new Int32Array(P.map((v) => v + 0).buffer), 3);
  for (const vertex of [own, welded]) for (const outline of outlines(part, vertex)) {
    const corners = [...outline];
    for (let n = 0; n !== corners.length;) {
      n = corners.length;
      for (let i = n - 1; i >= 0; i--) {
        if (off(corners[i]!, corners.at(i - 1)!, corners[(i + 1) % corners.length]!) <= STRAIGHT) corners.splice(i, 1);
      }
    }
    if (corners.length !== 4) continue;
    // Dropping one point after another could straighten a curve, so measure every point against the sides that remain.
    if (!outline.every((v) => corners.some((a, k) => off(v, a, corners[(k + 1) % 4]!) <= STRAIGHT))) continue;
    const [a, b, c, d] = corners;
    halves.push(a!, b!, c!, c!, d!, a!);
  }
  return { kind, positions: P, indices: Uint32Array.from(halves) };
}

/** Whether every tread sits on the evenly spaced line from the first to the last. */
function even(chain: Tread[]) {
  const a = chain[0]!.at, b = chain.at(-1)!.at, n = chain.length - 1;
  return chain.every(({ at }, i) =>
    Math.hypot(...at.map((v, k) => v - a[k]! - (b[k]! - a[k]!) * i / n)) <= TOL);
}

/** Straight runs of at least four matching, touching, evenly rising treads. Each is found once. */
function climbs({ treads, near }: ReturnType<typeof treadIndex>) {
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
  const chains: Run[] = [];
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
  return chains.filter(({ first, treads: chain }) => !chain.every((tread) => covered(tread, first)));
}

/** Whether the plan point (x, z) is on a tread, give or take TOL. */
const holds = ({ at, ux, uz, width, depth }: Tread, x: number, z: number) => {
  const dx = x - at[0], dz = z - at[2];
  return Math.abs(dx * ux + dz * uz) <= depth / 2 + TOL && Math.abs(dx * uz - dz * ux) <= width / 2 + TOL;
};

/** How far all steps of a flight reach to the left and right of its centreline, each in the widest of these cuts of it. */
function reach({ first: { ux, uz }, treads }: Run, cuts: Tread[]): [number, number] {
  let left = Infinity, right = Infinity;
  for (const tread of treads) {
    const [x, y, z] = tread.at;
    let l = 0, r = 0;
    for (const cut of cuts) {
      if (Math.abs(cut.at[1] - y) > TOL || !sameDepth(cut, tread) || !holds(cut, x, z)) continue;
      const t = (cut.at[2] - z) * ux - (cut.at[0] - x) * uz; // to the right
      l = Math.max(l, cut.width / 2 - t);
      r = Math.max(r, cut.width / 2 + t);
    }
    left = Math.min(left, l);
    right = Math.min(right, r);
  }
  return [left, right];
}

/** Straight flights of at least four matching, touching, evenly rising treads. Each is reported once. */
export function stationStairs(parts: Part[]): Flight[] {
  const halves = findTreads(parts), flights = climbs(halves);

  // Look again with the recut treads. They go in first, because the index keeps the first of two matching treads and two
  // triangles of a recut one can pass for a slightly smaller tread.
  const all = findTreads(parts.filter(({ kind }) => kind === 'floor' || kind === 'fitment').map(recut));
  for (const tread of halves.treads) all.add(tread);
  // Longest first, as a shorter one can repeat a part of it. Then narrowest: the sections of a divided stair, which may
  // have a rail between them, go before its whole width.
  const longest = (a: Run, b: Run) => b.treads.length - a.treads.length || a.treads[0]!.width - b.treads[0]!.width;
  for (const climb of climbs(all).sort(longest)) {
    // Skip another width of a listed flight, or its underside: every tread centre is on that flight or just below it.
    const listed = flights.some(({ first, treads }) => sameWay(first, climb.first) && climb.treads.every(({ at: [x, y, z] }) =>
      treads.some((tread) => tread.at[1] - y > -TOL && tread.at[1] - y < UNDER && holds(tread, x, z))));
    if (!listed) flights.push(climb);
  }
  return flights.map((flight) => {
    const chain = flight.treads, a = chain[0]!.at, b = chain.at(-1)!.at, n = chain.length - 1;
    const width = chain.reduce((sum, tread) => sum + tread.width, 0) / chain.length, sides = reach(flight, all.treads);
    return {
      treads: chain.map(({ at }) => at),
      width,
      run: Math.hypot(b[0] - a[0], b[2] - a[2]) / n,
      rise: (b[1] - a[1]) / n,
      ...(Math.max(...sides) > width / 2 + TOL ? { sides } : {}),
    };
  });
}
