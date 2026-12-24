// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors

// Which measured stair flights a body could climb between two real floors. glTF metres, Y up.
// This is unverified geometry: a link is a candidate for preview, not a navigation edge or a right of way.
//
// Each flight is checked in its own frame: s along the straight centreline, y up, t sideways. The corridor from
// the lower to the upper standing point, one body wide, is cut into a cell per landing and tread and a narrow
// cell at each riser. In every cell the source triangles must cover the plan at the step height, and none may
// enter the space from just above the step to the body's head. Both tests clip whole triangles; nothing is sampled.
// Where the centreline of a flight on broad steps fails, lines parallel to it get the same check.
// Two flights in line that meet at a platform instead of a floor are checked as one corridor, platform included.

import type { stationGround, Part, Vec } from './station-ground.ts';
import type { Flight } from './station-stairs.ts';

/** A link over two flights is listed under the lower one. `landing` is where the foot enters and leaves the platform. */
export type Link = { flight: number; low: Vec; high: Vec; flights?: [number, number]; landing?: [Vec, Vec] };
type Crossing = Omit<Link, 'flight'>;
type Line = { flight: number; upper?: number; offset: number }; // offset in t from the centreline

const RADIUS = 0.22, BODY = 1.75; // the station-ground body
const STAND = [0.35, 0.6, 0.9]; // standing distances outside the outer risers, nearest first
const SLACK = 0.05; // spacing, height and alignment error of a measured tread or end riser
const CONTACT = 0.03; // height error of a supporting surface; anything higher is an obstacle
const CONTACT_EPS = 1e-5; // Float32 rounding of a surface built at exactly CONTACT
const NOSE = 0.04; // plan error of a riser, or a nosing overhang
const ASIDE = 0.25; // spacing of the lines tried beside a centreline; less than the body's width, so they overlap
const LANDING = [0.6, 5]; // length of a landing between two flights: deeper than any tread, shorter than a passage
const HOLE = 0.002; // m2 of a cell that may stay uncovered: a slit of about 5 mm across the body
const SEAM = 1e-4, TINY = 1e-9;
const GRID = 4;
const NO_LOW = 'no standable floor at the lower end', NO_HIGH = 'no standable floor at the upper end';

type Polygon = number[]; // convex, flat s, y, t
type Piece = { kind: Part['kind']; poly: Polygon };
type Lane = {
  at(s: number, y: number): Vec;
  local(x: number, y: number, z: number): Vec;
  stations: number[]; // s of each tread centre, and of the two stops on a landing between flights
  start: number; end: number; // s of the outer risers
  box: [number, number, number, number, number, number]; // x, y, z minima, then maxima
};

/** Keep the part of a polygon where ks*s + ky*y + kt*t + k >= 0. */
function cut(poly: Polygon, ks: number, ky: number, kt: number, k: number) {
  const out: Polygon = [];
  for (let i = 0; i < poly.length; i += 3) {
    const j = (i + 3) % poly.length;
    const a = ks * poly[i] + ky * poly[i + 1] + kt * poly[i + 2] + k;
    const b = ks * poly[j] + ky * poly[j + 1] + kt * poly[j + 2] + k;
    if (a >= 0) out.push(poly[i], poly[i + 1], poly[i + 2]);
    if ((a >= 0) !== (b >= 0)) {
      const f = a / (a - b);
      for (let d = 0; d < 3; d++) out.push(poly[i + d] + f * (poly[j + d] - poly[i + d]));
    }
  }
  return out;
}
const alongS = (poly: Polygon, lo: number, hi: number) => cut(cut(poly, 1, 0, 0, -lo), -1, 0, 0, hi);
const alongY = (poly: Polygon, lo: number, hi: number) => cut(cut(poly, 0, 1, 0, -lo), 0, -1, 0, hi);
const alongT = (poly: Polygon, lo: number, hi: number) => cut(cut(poly, 0, 0, 1, -lo), 0, 0, -1, hi);

/** Signed plan area. */
function area(poly: Polygon) {
  let sum = 0;
  for (let i = 0; i < poly.length; i += 3) {
    const j = (i + 3) % poly.length;
    sum += poly[i] * poly[j + 2] - poly[j] * poly[i + 2];
  }
  return sum / 2;
}

/** Plan area of the corridor between s0 and s1 that no cover lies over. Overlapping covers count once. */
function uncovered(s0: number, s1: number, covers: Polygon[]) {
  let open: Polygon[] = [[s0, 0, -RADIUS, s1, 0, -RADIUS, s1, 0, RADIUS, s0, 0, RADIUS]];
  for (const cover of covers) {
    const turn = area(cover);
    if (Math.abs(turn) < TINY) continue;
    const left: Polygon[] = [];
    for (let rest of open) {
      for (let i = 0; i < cover.length && rest.length; i += 3) {
        const j = (i + 3) % cover.length, ds = cover[j] - cover[i], dt = cover[j + 2] - cover[i + 2];
        const length = Math.hypot(ds, dt) * Math.sign(turn);
        if (Math.abs(length) < TINY) continue;
        const ks = -dt / length, kt = ds / length, k = SEAM - ks * cover[i] - kt * cover[i + 2];
        const outside = cut(rest, -ks, 0, -kt, -k);
        if (Math.abs(area(outside)) > TINY) left.push(outside);
        rest = cut(rest, ks, 0, kt, k);
      }
    }
    open = left;
  }
  return open.reduce((sum, poly) => sum + Math.abs(area(poly)), 0);
}

/** The straight frame of a line up one flight or two, or null when the treads of each are not evenly spaced along it. */
function lane(runs: Flight[], offset: number): Lane | null {
  if (runs.some(({ treads }) => treads.length < 2)) return null;
  const lower = runs[0], upper = runs[runs.length - 1];
  const [x0, oy, z0] = lower.treads[0], last = upper.treads[upper.treads.length - 1];
  const length = Math.hypot(last[0] - x0, last[2] - z0), ux = (last[0] - x0) / length, uz = (last[2] - z0) / length;
  const ox = x0 - offset * uz, oz = z0 + offset * ux;
  const local = (x: number, y: number, z: number): Vec =>
    [(x - ox) * ux + (z - oz) * uz, y, (z - oz) * ux - (x - ox) * uz];
  const at = (s: number, y: number): Vec => [ox + s * ux, y, oz + s * uz];
  const stations: number[] = [];
  for (const { treads, run, rise } of runs) {
    const points = treads.map(tread => local(...tread));
    const even = points.every(([s, y, t], i) => Math.abs(t + offset) <= SLACK && (!i ||
      (Math.abs(s - points[i - 1][0] - run) <= SLACK && Math.abs(y - points[i - 1][1] - rise) <= SLACK)));
    if (!even) return null;
    // The body comes level half a step onto a landing and leaves it half a step before the next riser.
    if (stations.length) stations.push(stations[stations.length - 1] + lower.run, points[0][0] - run);
    stations.push(...points.map(([s]) => s));
  }
  const start = -lower.run / 2, end = length + upper.run / 2, reach = STAND[STAND.length - 1] + RADIUS;
  const a = at(start - reach, 0), b = at(end + reach, 0);
  return { at, local, stations, start, end, box: [
    Math.min(a[0], b[0]) - RADIUS, oy - lower.rise - 2 * SLACK, Math.min(a[2], b[2]) - RADIUS,
    Math.max(a[0], b[0]) + RADIUS, last[1] + upper.rise + 2 * SLACK + BODY, Math.max(a[2], b[2]) + RADIUS,
  ] };
}

/** One pass over the station: the triangles inside each lane's corridor, in that lane's frame. */
function gather(parts: Part[], lanes: (Lane | null)[]) {
  const pieces = lanes.map((): Piece[] => []);
  const cellOf = (v: number) => Math.floor(v / GRID), key = (c: number, r: number) => c * 2 ** 22 + r;
  const grid = new Map<number, number[]>();
  lanes.forEach((l, i) => {
    if (!l) return;
    for (let c = cellOf(l.box[0]); c <= cellOf(l.box[3]); c++) {
      for (let r = cellOf(l.box[2]); r <= cellOf(l.box[5]); r++) {
        const list = grid.get(key(c, r));
        if (list) list.push(i); else grid.set(key(c, r), [i]);
      }
    }
  });
  const all = lanes.map((_, i) => i), seen = new Int32Array(lanes.length);
  let stamp = 0;
  for (const { kind, positions: p, indices } of parts) {
    for (let n = 0; n < indices.length; n += 3) {
      const a = 3 * indices[n], b = 3 * indices[n + 1], c = 3 * indices[n + 2];
      const x0 = Math.min(p[a], p[b], p[c]), x1 = Math.max(p[a], p[b], p[c]);
      const y0 = Math.min(p[a + 1], p[b + 1], p[c + 1]), y1 = Math.max(p[a + 1], p[b + 1], p[c + 1]);
      const z0 = Math.min(p[a + 2], p[b + 2], p[c + 2]), z1 = Math.max(p[a + 2], p[b + 2], p[c + 2]);
      stamp++;
      const visit = (list: number[]) => {
        for (const i of list) {
          const l = lanes[i];
          if (!l || seen[i] === stamp) continue;
          seen[i] = stamp;
          const { box } = l;
          if (x1 < box[0] || y1 < box[1] || z1 < box[2] || x0 > box[3] || y0 > box[4] || z0 > box[5]) continue;
          const poly = alongT([a, b, c].flatMap(v => l.local(p[v], p[v + 1], p[v + 2])), -RADIUS, RADIUS);
          if (poly.length) pieces[i].push({ kind, poly });
        }
      };
      const c0 = cellOf(x0), c1 = cellOf(x1), r0 = cellOf(z0), r1 = cellOf(z1);
      // A triangle wider than the set of flights is cheaper to test against each flight.
      if ((c1 - c0 + 1) * (r1 - r0 + 1) > lanes.length) visit(all);
      else for (let col = c0; col <= c1; col++) for (let row = r0; row <= r1; row++) visit(grid.get(key(col, row)) ?? []);
    }
  }
  return pieces;
}

/** Links for the flights with a real floor at both ends and a supported, clear body corridor between them. */
export function stationLinks(parts: Part[], ground: ReturnType<typeof stationGround>, flights: Flight[]): {
  links: Link[];
  rejected: { flight: number; reason: string }[];
} {
  const links: Link[] = [], rejected: { flight: number; reason: string }[] = [];

  function check(runs: Flight[], l: Lane | null, pieces: Piece[]): Crossing | string {
    if (!l) return 'treads are not one straight, even flight';
    const [lower, second] = runs, upper = second ?? lower, steps = lower.treads.length;

    /** The topmost floor within reach of the end step, at the nearest distance where the body can stand. */
    function landing(edge: number, out: number, lo: number, hi: number) {
      for (const distance of STAND) {
        const s = edge + out * distance;
        let top = -Infinity;
        for (const { kind, poly } of pieces) {
          if (kind !== 'floor') continue;
          const spot = alongT(alongS(poly, s - SEAM, s + SEAM), -SEAM, SEAM);
          for (let i = 1; i < spot.length; i += 3) if (spot[i] >= lo && spot[i] <= hi) top = Math.max(top, spot[i]);
        }
        const foot = top > -Infinity && ground.stand(l!.at(s, top));
        if (foot) return { s, foot };
      }
      return null;
    }
    const first = lower.treads[0][1], last = upper.treads[upper.treads.length - 1][1];
    const low = landing(l.start, -1, first - lower.rise - SLACK, first + CONTACT);
    if (!low) return NO_LOW;
    const high = landing(l.end, 1, last - CONTACT, last + upper.rise + SLACK);
    if (!high) return NO_HIGH;

    // Level k runs from riser k-1 to riser k. Levels 0 and top are the landings. One between two flights counts as two
    // equal levels, parted where the body starts to need headroom for the next step.
    const risers = [l.start, ...l.stations.slice(1).map((s, i) =>
      i === steps ? s - RADIUS - NOSE : (s + l.stations[i]) / 2), l.end];
    const heights = lower.treads.map(tread => tread[1]);
    if (second) {
      // The platform is measured: its topmost surface, no further from either flight than an outer floor may be.
      const below = heights[steps - 1], above = second.treads[0][1];
      const lo = Math.max(below - CONTACT, above - second.rise - SLACK);
      const hi = Math.min(below + lower.rise + SLACK, above + CONTACT);
      let y = -Infinity;
      for (const { kind, poly } of pieces) {
        if (kind !== 'floor' && kind !== 'fitment') continue;
        const part = alongY(alongS(poly, risers[steps] + NOSE, risers[steps + 2] - NOSE), lo, hi);
        for (let i = 1; i < part.length; i += 3) y = Math.max(y, part[i]);
      }
      if (y === -Infinity) return 'no landing between the flights';
      heights.push(y, y, ...second.treads.map(tread => tread[1]));
    }
    const levels = [low.foot[1], ...heights, high.foot[1]], top = levels.length - 1;
    const centres = [low.s, ...l.stations, high.s];

    /** Highest foot with the body centre at s, for a body that steps at each riser or glides between tread centres. */
    function foot(s: number) {
      let y = levels[0];
      for (let k = 1; k <= top; k++) {
        if (s >= risers[k - 1]) y = Math.max(y, levels[k]);
        const f = Math.min(1, (s - centres[k - 1]) / (centres[k] - centres[k - 1]));
        if (f > 0) y = Math.max(y, levels[k - 1] + f * (levels[k] - levels[k - 1]));
      }
      return y;
    }

    /** Test one cell. Around a riser either adjoining level supports, and all below the upper one is contact. */
    function fault(s0: number, s1: number, steps: number[]) {
      const here = pieces.map(({ kind, poly }) => ({ kind, poly: alongS(poly, s0, s1) })).filter(({ poly }) => poly.length);
      const covers = here.filter(({ kind }) => kind === 'floor' || kind === 'fitment')
        .flatMap(({ poly }) => steps.map(y => alongY(poly, y - CONTACT, y + CONTACT)));
      if (uncovered(s0, s1, covers) > HOLE) return 'unsupported';
      // The centre can be RADIUS further up than the far end of the cell while the body still overlaps it.
      const floor = Math.max(...steps) + CONTACT + CONTACT_EPS, head = foot(s1 + RADIUS) + BODY;
      return here.some(({ poly }) => alongY(poly, floor, head).length) ? 'blocked' : null;
    }
    for (let k = 0; k <= top; k++) {
      const s0 = k ? risers[k - 1] + NOSE : low.s, s1 = k < top ? risers[k] - NOSE : high.s;
      const problem = fault(s0, s1, [levels[k]]) ??
        (k < top ? fault(risers[k] - NOSE, risers[k] + NOSE, [levels[k], levels[k + 1]]) : null);
      if (problem) return `${problem} at ${!k ? 'the lower landing' : k === top ? 'the upper landing' : `tread ${k - 1}`}`;
    }
    if (!second) return { low: low.foot, high: high.foot };
    const stop = (n: number) => l.at(l.stations[n], heights[n]);
    return { low: low.foot, high: high.foot, landing: [stop(steps), stop(steps + 1)] };
  }
  function survey(lines: Line[]) {
    const runs = lines.map(({ flight, upper }) =>
      upper === undefined ? [flights[flight]] : [flights[flight], flights[upper]]);
    const lanes = lines.map(({ offset }, n) => lane(runs[n], offset)), gathered = gather(parts, lanes);
    return runs.map((run, n) => check(run, lanes[n], gathered[n]));
  }

  const centre = survey(flights.map((_, flight) => ({ flight, offset: 0 })));
  // Lines beside each failed centreline, nearest first, as far out as its steps are measured. The two sides alternate,
  // so the next line out on the same side comes two places later.
  const beside = flights.flatMap(({ width, sides = [width / 2, width / 2] }, flight) => {
    const lines: Line[] = [], widest = typeof centre[flight] === 'string' ? Math.max(...sides) - RADIUS - SLACK : 0;
    for (let offset = ASIDE; offset <= widest; offset += ASIDE) lines.push({ flight, offset }, { flight, offset: -offset });
    return lines;
  });
  const tried = survey(beside);
  /** The first of those lines that is clear and keeps the body on steps that reach so far to the left and right. */
  function aside(flight: number, left: number, right: number) {
    const clear = (i: number) => beside[i]?.flight === flight && typeof tried[i] !== 'string' &&
      Math.abs(beside[i].offset) <= (beside[i].offset < 0 ? left : right) - RADIUS - SLACK;
    // A line counts only if the next one out is clear too: a slot that just fits the body is no way up the stairs.
    const n = beside.findIndex((_, i) => clear(i) && clear(i + 2));
    return n < 0 ? null : tried[n];
  }
  const results = centre.map((result, flight) => aside(flight, flights[flight].width / 2, flights[flight].width / 2) ?? result);

  // Flights that miss only the floor between them, where the upper one carries on along the lower one's own line.
  const pairs = flights.flatMap((lower, flight) => results[flight] !== NO_HIGH ? [] : flights.flatMap((next, upper) => {
    if (results[upper] !== NO_LOW) return [];
    const { local, end } = lane([lower], 0)!, length = local(...next.treads[0])[0] - next.run / 2 - end;
    const inLine = next.treads.every(tread => Math.abs(local(...tread)[2]) <= SLACK);
    return inLine && length >= LANDING[0] && length <= LANDING[1] ? [{ flight, upper, offset: 0 }] : [];
  }));
  const joined = new Set<number>(); // upper flights that a link already takes
  survey(pairs).forEach((result, n) => {
    const { flight, upper } = pairs[n];
    if (typeof result === 'string' || results[flight] !== NO_HIGH || joined.has(upper)) return;
    results[flight] = { ...result, flights: [flight, upper] };
    joined.add(upper);
  });

  // Steps that go on beside a flight are tried last, and only if no flight on them has a link: one crossing is enough.
  flights.forEach(({ treads, sides }, flight) => {
    if (!sides || typeof results[flight] !== 'string' || joined.has(flight)) return;
    const link = aside(flight, ...sides);
    if (!link) return;
    const { local, stations } = lane([flights[flight]], 0)!;
    const crossed = flights.some((other, n) => (typeof results[n] !== 'string' || joined.has(n)) && other.treads.some((tread) => {
      const [s, y, t] = local(...tread);
      return t > -sides[0] && t < sides[1] &&
        treads.some(([, h], i) => Math.abs(stations[i] - s) <= SLACK && Math.abs(h - y) <= SLACK);
    }));
    if (!crossed) results[flight] = link;
  });

  results.forEach((result, flight) => {
    if (typeof result !== 'string') links.push({ flight, ...result });
    else if (!joined.has(flight)) rejected.push({ flight, reason: result });
  });
  return { links, rejected };
}
