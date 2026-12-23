// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors

// Sampled connectivity of station floors for a walking body. A diagnostic of the model's geometry, UNVERIFIED:
// it grants no navigation rights, writes no graph edges, and never joins two surfaces across a gap.
//
// Sampling: an axis-aligned plan lattice, one sample per PITCH cell and floor level. A cell tries nine points, centre
// first, and keeps the first one the body can stand on. Neighbouring cells connect only when stationGround.move
// succeeds in both directions, directly or along one of three parallel lanes (this finds doors beside the centre line).
// Different levels connect only through the given stair links.
//
// Repairs: a second pass looks for short bent or oblique ways between components that lie close together, on a finer
// lattice of sweeps checked in both directions. Its waypoints are not samples. A way counts only if a body can also walk
// all of it in small steps, there and back. A probe budget bounds the pass, and the merges that could recover the most
// floor are tried first. More batches, on request, each get the same budget again and take up the same queue where the
// last one stopped.
//
// Limits: every reported connection is a checked sweep, but a missing one is not proof of a barrier.
// Passages with less than about PITCH / 6 of free width beyond the body, or with more than REPAIR_SPAN between the
// samples at their ends, can be missed. Time grows linearly with floor area.

import type { stationGround, Part, Vec } from './station-ground.ts';
import type { Link } from './station-links.ts';

const PITCH = 1; // metres; at most 1.1, so the longest sweep between neighbouring cells stays under the 2 m move cap
const FINE = PITCH / 3; // spacing of the nine candidate points of a cell
const SLOTS = [4, 1, 3, 5, 7, 0, 2, 6, 8]; // candidate order (3 * row + column), centre first
const GRADE = 0.25; // steepest floor stationGround supports
const ROUNDING = 1e-6; // lattice steps
const LAYER = 0.3; // heights this close within one cell are one level (a GRADE ramp spans 0.24 m)
const LANDED = 0.01; // a sweep must end this close to the target's height, so it cannot alias another level
const TIP_STEPS = 6; // a dead end is a spur at least about this many cells deep
const TIP_WIDTH = 4; // metres; its only way out is no wider than this. Room corners open wider
const BREAK_REACH = 2; // metres, the longest sweep stationGround can test
const BREAK_STEP = 0.35; // largest height difference across a reported break
const DETOUR = 8; // steps; a shorter way round means an ordinary corner or pillar, not a break
const BREAK_MERGE = 3; // steps; breaks to the same component this close together are reported once
const REPAIR_STEP = FINE / 2; // the lattice samples lie on this finer lattice too
const REPAIR_SPAN = 2.5; // metres, the longest plan distance between two samples a repair may connect
const REPAIR_SLACK = 1; // metres a repair may be longer than that distance
const WALK_STEP = 0.05; // metres, the longest step when a whole repair is walked
const WALK_LANDED = 0.001; // that walk must pass each waypoint this close to its height, so it cannot change floors
const REPAIR_PROBES = 600_000; // no further search starts in a batch of repairs that has used this many probes
const WALL_HEIGHTS = [0.5, 1.2]; // metres above the floor at which geometry between two samples counts as a wall
const WALL_CELL = 2;
const DETAILS = 200; // longest detail array; the totals are always complete

type Layer = { y: number; at: (number | undefined)[] };
type Sample = { foot: Vec; cell?: { i: number; j: number; u: number; v: number; at: Layer['at'] } };
type Gap = { a: number; b: number };

/** The sampled graph behind a report. The id of a sample is its index in `feet`. */
export type Graph = {
  feet: Vec[];
  /** The samples each one connects to, in the order the connections were found. */
  adjacent: number[][];
  start: number | null;
  /** The samples at the low and high end of each link, null where the body does not fit. */
  ends: [number | null, number | null][];
  /** Every connection that is not one straight sweep: its checked waypoints, both samples included, under `from:to` each way. */
  bends: Map<string, Vec[]>;
};

/**
 * `repairBatches` is the total number of repair batches; giving it adds their receipt. Tests lower `repairProbes`.
 * `observe` gets the finished graph, for station-replay. It changes nothing in the report, and without it no graph is kept.
 */
export function stationReach(parts: Part[], ground: ReturnType<typeof stationGround>, spawn: Vec | null, links: Link[],
  repairBatches?: number, repairProbes = REPAIR_PROBES, observe?: (graph: Graph) => void) {
  let probes = 0;
  /** Whether the body can walk straight from p to q and back, staying on one surface. */
  function sweeps(p: Vec, q: Vec) {
    const dx = q[0] - p[0], dz = q[2] - p[2];
    probes++;
    const there = ground.move(p, dx, dz);
    if (!there || Math.abs(there[1] - q[1]) > LANDED) return false;
    probes++;
    const back = ground.move(q, -dx, -dz);
    return !!back && Math.abs(back[1] - p[1]) <= LANDED;
  }

  // Floor heights at the candidate points, found by scanning each floor triangle row by row.
  let x0 = Infinity, z0 = Infinity, z1 = -Infinity;
  for (const { kind, positions: p, indices } of parts) {
    if (kind !== 'floor') continue;
    for (const v of indices) {
      x0 = Math.min(x0, p[3 * v]);
      z0 = Math.min(z0, p[3 * v + 2]);
      z1 = Math.max(z1, p[3 * v + 2]);
    }
  }
  const rows = Math.max(0, Math.floor((z1 - z0) / PITCH)) + 3; // one empty row on each side keeps the keys unique
  const key = (i: number, j: number) => (i + 1) * rows + j + 1;
  const layers = new Map<number, { i: number; j: number; list: Layer[] }>();
  for (const { kind, positions: p, indices } of parts) {
    if (kind !== 'floor') continue;
    for (let t = 0; t < indices.length; t += 3) {
      const [a, b, c] = [3 * indices[t], 3 * indices[t + 1], 3 * indices[t + 2]];
      const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2];
      const vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
      const area = ux * vz - uz * vx;
      const gx = (uy * vz - vy * uz) / area, gz = (ux * vy - vx * uy) / area;
      if (!area || Math.hypot(gx, gz) > GRADE + 1e-4) continue;
      // Rounding must not drop a point on an edge from both of its triangles, so widen each range slightly.
      const near = Math.min(p[a + 2], p[b + 2], p[c + 2]), far = Math.max(p[a + 2], p[b + 2], p[c + 2]);
      const last = Math.floor((far - z0) / FINE - 0.5 + ROUNDING);
      for (let n = Math.ceil((near - z0) / FINE - 0.5 - ROUNDING); n <= last; n++) {
        const z = Math.min(far, Math.max(near, z0 + (n + 0.5) * FINE));
        let min = Infinity, max = -Infinity;
        for (const [s, e] of [[a, b], [b, c], [c, a]]) {
          const sz = p[s + 2], ez = p[e + 2];
          if (sz === ez || (sz - z) * (ez - z) > 0) continue;
          const x = p[s] + (p[e] - p[s]) * (z - sz) / (ez - sz);
          min = Math.min(min, x);
          max = Math.max(max, x);
        }
        const end = Math.floor((max - x0) / FINE - 0.5 + ROUNDING);
        for (let m = Math.ceil((min - x0) / FINE - 0.5 - ROUNDING); m <= end; m++) {
          const y = p[a + 1] + (x0 + (m + 0.5) * FINE - p[a]) * gx + (z - p[a + 2]) * gz;
          const i = Math.floor(m / 3), j = Math.floor(n / 3), slot = (n - 3 * j) * 3 + m - 3 * i;
          let cell = layers.get(key(i, j));
          if (!cell) layers.set(key(i, j), cell = { i, j, list: [] });
          let layer = cell.list.find(l => Math.abs(l.y - y) <= LAYER);
          if (!layer) cell.list.push(layer = { y, at: [] });
          layer.at[slot] = Math.max(layer.at[slot] ?? -Infinity, y);
        }
      }
    }
  }

  const samples: Sample[] = [], adjacent: number[][] = [];
  const at = new Map<number, number[]>(); // cell -> its samples, including the spawn and link ends
  function add(sample: Sample, i: number, j: number) {
    const id = samples.push(sample) - 1, here = at.get(key(i, j));
    adjacent.push([]);
    if (here) here.push(id);
    else at.set(key(i, j), [id]);
    return id;
  }
  function join(a: number, b: number) {
    adjacent[a].push(b);
    adjacent[b].push(a);
  }

  const candidate = (i: number, j: number, u: number, v: number, y: number): Vec =>
    [x0 + (3 * i + u + 0.5) * FINE, y, z0 + (3 * j + v + 0.5) * FINE];
  for (const { i, j, list } of layers.values()) {
    for (const layer of list) {
      for (const slot of SLOTS) {
        const y = layer.at[slot], u = slot % 3, v = Math.floor(slot / 3);
        if (y === undefined) continue;
        probes++;
        const foot = ground.stand(candidate(i, j, u, v, y));
        if (!foot) continue;
        add({ foot, cell: { i, j, u, v, at: layer.at } }, i, j);
        break;
      }
    }
  }
  const gridSamples = samples.length;
  const bends: Graph['bends'] | undefined = observe && new Map();

  /** Connect samples of neighbouring cells directly, or side-step to a lane, cross, and side-step back. */
  function connected(id: number, other: number) {
    const p = samples[id], q = samples[other], a = p.cell!, b = q.cell!, alongX = a.i !== b.i;
    const dy = Math.abs(p.foot[1] - q.foot[1]);
    if (dy > GRADE * Math.hypot(p.foot[0] - q.foot[0], p.foot[2] - q.foot[2]) + LANDED) return false;
    if (sweeps(p.foot, q.foot)) return true;
    return [0, 1, 2].some(lane => {
      const [au, av, bu, bv] = alongX ? [a.u, lane, b.u, lane] : [lane, a.v, lane, b.v];
      if (au === a.u && av === a.v && bu === b.u && bv === b.v) return false;
      const ya = a.at[3 * av + au], yb = b.at[3 * bv + bu];
      if (ya === undefined || yb === undefined) return false;
      const from = candidate(a.i, a.j, au, av, ya), to = candidate(b.i, b.j, bu, bv, yb);
      if (!sweeps(from, to) || !sweeps(p.foot, from) || !sweeps(to, q.foot)) return false;
      // Each sweep starts at a stored height. A body carries its own along the bend, so walk all of it like a repair.
      const path = [p.foot, from, to, q.foot], back = [...path].reverse();
      if (!walks(path) || !walks(back)) return false;
      bends?.set(`${id}:${other}`, path).set(`${other}:${id}`, back);
      return true;
    });
  }
  for (let id = 0; id < gridSamples; id++) {
    const { i, j } = samples[id].cell!;
    for (const k of [key(i + 1, j), key(i, j + 1)]) {
      for (const other of at.get(k) ?? []) if (connected(id, other)) join(id, other);
    }
  }

  /** Add an exact point as a sample, connected to every nearby sample it can sweep to. Null if nobody fits there. */
  function attach(point: Vec) {
    probes++;
    const foot = ground.stand(point);
    if (!foot) return null;
    const i = Math.floor((foot[0] - x0) / PITCH), j = Math.floor((foot[2] - z0) / PITCH);
    const nearby: number[] = [];
    for (let di = -1; di <= 1; di++) {
      for (let dj = -1; dj <= 1; dj++) {
        for (const other of at.get(key(i + di, j + dj)) ?? []) {
          if (Math.abs(samples[other].foot[1] - foot[1]) <= GRADE * BREAK_REACH + LANDED &&
              sweeps(foot, samples[other].foot)) nearby.push(other);
        }
      }
    }
    const id = add({ foot }, i, j);
    for (const other of nearby) join(id, other);
    return id;
  }
  const start = spawn && attach(spawn);
  const ends = links.map(({ low, high }): Graph['ends'][number] => [attach(low), attach(high)]);
  const stair = new Set<number>();
  for (const [low, high] of ends) {
    if (low === null || high === null) continue;
    join(low, high);
    stair.add(low).add(high);
  }

  let component = new Int32Array(0), groups: number[][] = [];
  function label() {
    component = new Int32Array(samples.length).fill(-1);
    groups = [];
    for (let id = 0; id < samples.length; id++) {
      if (component[id] >= 0) continue;
      const group = [id];
      component[id] = groups.length;
      for (const from of group) {
        for (const to of adjacent[from]) {
          if (component[to] >= 0) continue;
          component[to] = groups.length;
          group.push(to);
        }
      }
      groups.push(group);
    }
  }
  label();

  /** A short walkable polyline between two samples, every segment swept both ways as stored, or null. */
  function detour(from: Vec, to: Vec) {
    const left = (x: number, z: number) => Math.hypot(to[0] - x, to[2] - z);
    const longest = left(from[0], from[2]) + REPAIR_SLACK;
    const nodes = [{ foot: from, m: 0, n: 0, left: left(from[0], from[2]), back: -1 }];
    const open = [0], taken = new Set(['0,0']);
    let nearest = Infinity;
    while (open.length) {
      // Nearest to the target first. The ellipse of allowed points keeps the list short.
      let pick = 0;
      for (let k = 1; k < open.length; k++) if (nodes[open[k]].left < nodes[open[pick]].left) pick = k;
      const [id] = open.splice(pick, 1), node = nodes[id];
      if (node.left <= BREAK_REACH && node.left < nearest) {
        nearest = node.left;
        if (sweeps(node.foot, to)) {
          const steps = [to];
          for (let n = id; n >= 0; n = nodes[n].back) steps.unshift(nodes[n].foot);
          return shortened(steps);
        }
      }
      for (let dm = -1; dm <= 1; dm++) {
        for (let dn = -1; dn <= 1; dn++) {
          const m = node.m + dm, n = node.n + dn, spot = `${m},${n}`;
          if (taken.has(spot)) continue;
          const x = from[0] + m * REPAIR_STEP, z = from[2] + n * REPAIR_STEP;
          if (Math.hypot(x - from[0], z - from[2]) + left(x, z) > longest) continue;
          const dx = x - node.foot[0], dz = z - node.foot[2];
          probes++;
          const foot = ground.move(node.foot, dx, dz);
          if (!foot) continue;
          probes++;
          const back = ground.move(foot, -dx, -dz);
          if (!back || Math.abs(back[1] - node.foot[1]) > LANDED) continue;
          taken.add(spot);
          open.push(nodes.push({ foot, m, n, left: left(x, z), back: id }) - 1);
        }
      }
    }
    return null;
  }
  function shortened(steps: Vec[]) {
    const path = [steps[0]];
    for (let i = 0; i < steps.length - 1;) {
      let j = steps.length - 1;
      while (j > i && !(Math.hypot(steps[j][0] - steps[i][0], steps[j][2] - steps[i][2]) <= BREAK_REACH &&
        sweeps(steps[i], steps[j]))) j--;
      if (j === i) return null;
      path.push(steps[i = j]);
    }
    // A waypoint must also work as a stationary body, independent of the
    // triangle from which we approached it.
    for (const point of path) {
      probes++;
      const foot = ground.stand(point);
      if (!foot || Math.abs(foot[1] - point[1]) > LANDED) return null;
    }
    return path;
  }

  /** Whether a body can walk the whole path in small steps, each from where the last one ended, not from a waypoint. */
  function walks(path: Vec[]) {
    let foot = path[0];
    for (const to of path.slice(1)) {
      const steps = Math.max(1, Math.ceil(Math.hypot(to[0] - foot[0], to[2] - foot[2]) / WALK_STEP));
      for (let left = steps; left > 0; left--) {
        probes++;
        const next = ground.move(foot, (to[0] - foot[0]) / left, (to[2] - foot[2]) / left);
        if (!next) return false;
        foot = next;
      }
      if (Math.abs(foot[1] - to[1]) > WALK_LANDED) return false;
    }
    return true;
  }

  /** Join components that a short checked detour connects. Sizes are those before any repair, in path order. */
  function repair() {
    const size = (c: number) => groups[c].length;
    const largest = groups.reduce((best, group, c) => group.length >= size(best) ? c : best, 0); // the last, as ties go upwards
    // For each sample, the nearest sample of each larger component around it. Searching from the smaller side
    // exhausts pockets quickly.
    const tries: { a: number; b: number; gap: number }[] = [];
    const around = new Map<number, Set<number>>(); // component -> larger components beside it
    for (let a = 0; a < samples.length; a++) {
      const ca = component[a], { foot } = samples[a];
      if (ca === largest) continue;
      const i = Math.floor((foot[0] - x0) / PITCH), j = Math.floor((foot[2] - z0) / PITCH);
      const best = new Map<number, { a: number; b: number; gap: number }>();
      for (let di = -2; di <= 2; di++) {
        for (let dj = -2; dj <= 2; dj++) {
          if (j + dj < -1 || j + dj > rows - 2) continue; // outside the rows the cell keys cover
          for (const b of at.get(key(i + di, j + dj)) ?? []) {
            const cb = component[b], other = samples[b].foot;
            if (ca === cb || size(cb) < size(ca) || (size(cb) === size(ca) && cb < ca)) continue;
            const gap = Math.hypot(other[0] - foot[0], other[2] - foot[2]);
            if (gap > REPAIR_SPAN || Math.abs(other[1] - foot[1]) > GRADE * gap + LANDED) continue;
            if (gap < (best.get(cb)?.gap ?? Infinity)) best.set(cb, { a, b, gap });
          }
        }
      }
      if (!best.size) continue;
      const beside = around.get(ca) ?? new Set<number>();
      around.set(ca, beside);
      for (const [cb, found] of best) {
        beside.add(cb);
        tries.push(found);
      }
    }

    // A small component between two large ones may be the way from one to the other, so it counts for as much as
    // the smaller of those. Each further try at the same pair of components counts for less.
    const origin = start === null ? -1 : component[start];
    // Candidate pairs are stored smaller-side first. The spawn room can be
    // on either side, so collect its neighbours in both directions.
    const besideStart = new Set(around.get(origin));
    for (const [c, neighbours] of around) if (neighbours.has(origin)) besideStart.add(c);
    const gain = (ca: number, cb: number) => {
      if (ca === origin || cb === origin) {
        const next = ca === origin ? cb : ca;
        let best = size(next);
        for (const c of around.get(next) ?? []) if (c !== origin) best = Math.max(best, size(c));
        return best;
      }
      if (besideStart.has(ca)) return size(cb);
      let other = 0;
      for (const c of around.get(ca)!) if (c !== cb) other = Math.max(other, size(c));
      return Math.max(size(ca), Math.min(size(cb), other));
    };
    const blocked = walled(parts, tries.map(({ a, b }) => [samples[a].foot, samples[b].foot]));
    const count = new Map<number, number>(), gains = new Map<number, number>();
    const queue = tries.map((t, n) => ({ ...t, blocked: Number(blocked[n]), worth: 0 }))
      .sort((p, q) => p.blocked - q.blocked || p.gap - q.gap || p.a - q.a || p.b - q.b);
    for (const t of queue) {
      const ca = component[t.a], cb = component[t.b], pair = ca * groups.length + cb, n = (count.get(pair) ?? 0) + 1;
      count.set(pair, n);
      if (n === 1) gains.set(pair, gain(ca, cb));
      t.worth = gains.get(pair)! / n;
    }
    queue.sort((p, q) => q.worth - p.worth); // stable, so ties keep the order above

    const parent = groups.map((_, c) => c);
    const root = (c: number) => {
      while (parent[c] !== c) c = parent[c] = parent[parent[c]];
      return c;
    };
    const repairs: { path: Vec[]; sizes: [number, number] }[] = [];
    const batches: { tried: number; merges: number; probes: number; remaining: number }[] = [];
    let untried = queue;
    do {
      const before = probes, merged = repairs.length, left: typeof queue = [];
      let tried = 0;
      for (const pair of untried) {
        const { a, b } = pair, ca = component[a], cb = component[b];
        if (root(ca) === root(cb)) continue;
        if (probes - before >= repairProbes) {
          left.push(pair);
          continue;
        }
        tried++;
        const path = detour(samples[a].foot, samples[b].foot);
        if (!path || !walks(path) || !walks([...path].reverse())) continue;
        parent[root(ca)] = root(cb);
        join(a, b);
        bends?.set(`${a}:${b}`, path).set(`${b}:${a}`, [...path].reverse());
        repairs.push({ path, sizes: [size(ca), size(cb)] });
      }
      untried = left;
      batches.push({ tried, merges: repairs.length - merged, probes: probes - before, remaining: left.length });
    } while (untried.length && batches.length < (repairBatches ?? 1));
    return { repairs, batches, untried: untried.length };
  }
  const { repairs, batches, untried } = repair();
  if (repairs.length) label();
  observe?.({ feet: samples.map(({ foot }) => foot), adjacent, start, ends, bends: bends! });
  // Include recovered approaches, excluding each flight's own vertical edge.
  const grounded = ends.map(pair => pair.map((id, i) =>
    id !== null && adjacent[id].some(other => other !== pair[1 - i])));
  const home = start === null ? -1 : component[start];
  const reached = home < 0 ? [] : groups[home];
  const isolated = groups.filter((_, g) => g !== home).sort((a, b) => b.length - a.length);

  // Inspect every sampled island, even when the default spawn is in a small room.
  // Keep its group first, then the largest unconnected areas, when details are capped.
  const order = new Map([home, ...isolated.map(group => component[group[0]])].map((id, i) => [id, i]));
  const rank = (id: number) => order.get(component[id])!;

  const seen = new Uint32Array(samples.length);
  let stamp = 0;
  /** Samples within a number of steps, nearest first; those at exactly `steps` start at index `ring`. */
  function ball(from: number, steps: number) {
    const found = [from];
    let ring = 0;
    seen[from] = ++stamp;
    for (let s = 0; s < steps; s++) {
      for (const end = found.length; ring < end; ring++) {
        for (const to of adjacent[found[ring]]) {
          if (seen[to] === stamp) continue;
          seen[to] = stamp;
          found.push(to);
        }
      }
    }
    return { found, ring };
  }

  // A corridor tip has one narrow way out: everything TIP_STEPS away lies close together, and the floor goes on
  // beyond it. The middle of a corridor has two ways out and a room corner a wide one. The smallest neighbourhood
  // of a spur is at its end. Ends near a stair link are not reported.
  const tips: { id: number; size: number }[] = [];
  for (let id = 0; id < samples.length; id++) {
    const { found, ring } = ball(id, TIP_STEPS);
    if (ring === found.length || found.some(n => stair.has(n))) continue;
    let ax = Infinity, bx = -Infinity, az = Infinity, bz = -Infinity;
    for (let n = ring; n < found.length; n++) {
      const [x, , z] = samples[found[n]].foot;
      ax = Math.min(ax, x); bx = Math.max(bx, x);
      az = Math.min(az, z); bz = Math.max(bz, z);
    }
    if (Math.hypot(bx - ax, bz - az) > TIP_WIDTH) continue;
    const far = ball(id, 2 * TIP_STEPS);
    if (far.ring < far.found.length) tips.push({ id, size: found.length });
  }
  tips.sort((a, b) => rank(a.id) - rank(b.id) || a.size - b.size || a.id - b.id);
  const covered = new Set<number>();
  const deadEnds = tips.filter(({ id }) => {
    if (covered.has(id)) return false;
    for (const n of ball(id, TIP_STEPS).found) covered.add(n);
    return true;
  });

  // Breaks: from a sample, the nearest unconnected sample one or two cells away along an axis, at a similar
  // height, where the direct sweep fails and there is no short way round.
  const gaps: Gap[] = [];
  const pairs = new Set<string>();
  for (let a = 0; a < gridSamples; a++) {
    const { foot, cell } = samples[a];
    if (!cell) continue;
    const facing: number[] = [];
    for (const [di, dj] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) {
      const level = (steps: number): number[] => (at.get(key(cell.i + di * steps, cell.j + dj * steps)) ?? []).filter(n =>
        n < gridSamples && Math.abs(samples[n].foot[1] - foot[1]) <= BREAK_STEP);
      const beside = level(1);
      if (beside.some(n => adjacent[a].includes(n))) continue;
      const b = (beside.length ? beside : level(2)).find(n =>
        Math.hypot(samples[n].foot[0] - foot[0], samples[n].foot[2] - foot[2]) <= BREAK_REACH);
      if (b !== undefined) facing.push(b);
    }
    if (!facing.length) continue;
    ball(a, DETOUR);
    for (const b of facing) {
      if (seen[b] === stamp) continue;
      const key = a < b ? a + ":" + b : b + ":" + a;
      if (pairs.has(key)) continue;
      pairs.add(key);
      if (!sweeps(foot, samples[b].foot)) gaps.push(rank(a) <= rank(b) ? { a, b } : { a: b, b: a });
    }
  }
  const walls = walled(parts, gaps.map(({ a, b }) => [samples[a].foot, samples[b].foot]));
  const size = ({ a, b }: Gap) => component[b] === component[a] ? 0 : groups[component[b]].length;
  const merged = new Set<string>();
  // Breaks towards the largest unreached component first; both sides reached last.
  const breaks = gaps.filter((_, n) => !walls[n]).sort((p, q) => rank(p.a) - rank(q.a) || size(q) - size(p)).filter(({ a, b }) => {
    if (merged.has(`${a}:${component[b]}`)) return false;
    for (const n of ball(a, BREAK_MERGE).found) merged.add(`${n}:${component[b]}`);
    return true;
  });

  // Multiple failed crossings can face the very same island. Count it once, and
  // put each distinct target ahead of repeated approaches and long detours.
  const targets = new Set<number>();
  const priority: Gap[] = [], alternatives: Gap[] = [], elsewhere: Gap[] = [];
  let targetSamples = 0;
  for (const gap of breaks) {
    const { a, b } = gap;
    if (component[a] !== home) elsewhere.push(gap);
    else if (component[b] === home || targets.has(component[b])) alternatives.push(gap);
    else {
      targets.add(component[b]);
      targetSamples += size(gap);
      priority.push(gap);
    }
  }

  return {
    /** Lattice samples plus the spawn and the link ends where the body fits. */
    samples: samples.length,
    components: groups.length,
    /** Samples in the spawn's component; 0 without a usable spawn. */
    reachable: reached.length,
    /** The best connected sample of each unreached component, largest component first. */
    isolated: isolated.slice(0, DETAILS).map(group =>
      samples[group.reduce((best, id) => adjacent[id].length > adjacent[best].length ? id : best)].foot),
    /** Reachable observations lead each list, followed by other components. */
    fromStart: {
      deadEnds: deadEnds.filter(({ id }) => component[id] === home).length,
      breaks: priority.length + alternatives.length,
      targets: targets.size, targetSamples,
    },
    deadEnds: deadEnds.slice(0, DETAILS).map(({ id }) => samples[id].foot),
    /** A and B are disconnected or separated by a detour. Never join across the gap. */
    breaks: [...priority, ...alternatives, ...elsewhere].slice(0, DETAILS).map(gap => ({
      a: samples[gap.a].foot, b: samples[gap.b].foot,
      // One-based position in the full, size-sorted isolated list. Null means a detour.
      target: size(gap) ? rank(gap.b) : null, targetSamples: size(gap),
    })),
    /** Sample counts matching `isolated`; small ones are often pockets between fittings. */
    isolatedSamples: isolated.slice(0, DETAILS).map(group => group.length),
    /** Every pair of components joined by the second pass: the checked polyline, and both sizes before any repair. */
    repairs,
    /** On request, for each batch: pairs searched, components merged, probes used, and pairs left unsearched. */
    ...(repairBatches === undefined ? {} : { repairBatches: batches }),
    /** `low` and `high`: that end stands on its landing and connects to other samples there. */
    links: links.map(({ flight }, n) => ({
      flight, low: grounded[n][0], high: grounded[n][1],
      reachable: home >= 0 && ends[n].every(id => id !== null && component[id] === home),
    })),
    spawnStands: start !== null,
    totals: {
      gridSamples, probes, isolated: isolated.length, deadEnds: deadEnds.length, breaks: breaks.length,
      walledGaps: walls.filter(Boolean).length, // sample pairs left out of `breaks` because a wall lies between them
      untriedRepairs: untried, // sample pairs still apart that the probe budget left unsearched
    },
    limits: { pitchMetres: PITCH, details: DETAILS },
  };
}

/** For each pair of points, whether geometry other than a door crosses the line between them at a wall height. */
function walled(parts: Part[], pairs: [Vec, Vec][]) {
  const hit = pairs.map(() => false);
  if (!pairs.length) return hit;
  const index = new Map<string, number[]>(), cell = (v: number) => Math.floor(v / WALL_CELL);
  pairs.forEach(([a, b], n) => {
    for (let i = cell(Math.min(a[0], b[0])); i <= cell(Math.max(a[0], b[0])); i++) {
      for (let j = cell(Math.min(a[2], b[2])); j <= cell(Math.max(a[2], b[2])); j++) {
        const list = index.get(`${i},${j}`);
        if (list) list.push(n);
        else index.set(`${i},${j}`, [n]);
      }
    }
  });
  const all = pairs.map((_, n) => n);
  const side = (ax: number, az: number, bx: number, bz: number, px: number, pz: number) =>
    (bx - ax) * (pz - az) - (bz - az) * (px - ax);

  for (const { kind, positions: p, indices } of parts) {
    if (kind === 'door') continue;
    for (let t = 0; t < indices.length; t += 3) {
      const [a, b, c] = [3 * indices[t], 3 * indices[t + 1], 3 * indices[t + 2]];
      const minY = Math.min(p[a + 1], p[b + 1], p[c + 1]), maxY = Math.max(p[a + 1], p[b + 1], p[c + 1]);
      if (minY === maxY) continue; // a level face cannot cross a level line
      const test = (n: number) => {
        if (hit[n]) return;
        const [from, to] = pairs[n];
        for (const above of WALL_HEIGHTS) {
          const h = Math.max(from[1], to[1]) + above;
          if (h < minY || h > maxY) continue;
          // The triangle cuts the plane at h in a segment; compare it with from-to in plan.
          const cut: number[] = [];
          for (const [s, e] of [[a, b], [b, c], [c, a]]) {
            const sy = p[s + 1], ey = p[e + 1];
            if ((sy < h) === (ey < h)) continue;
            const k = (h - sy) / (ey - sy);
            cut.push(p[s] + k * (p[e] - p[s]), p[s + 2] + k * (p[e + 2] - p[s + 2]));
          }
          if (cut.length < 4) continue;
          const [px, pz, qx, qz] = cut;
          if (side(from[0], from[2], to[0], to[2], px, pz) * side(from[0], from[2], to[0], to[2], qx, qz) <= 0 &&
              side(px, pz, qx, qz, from[0], from[2]) * side(px, pz, qx, qz, to[0], to[2]) <= 0) {
            hit[n] = true;
            return;
          }
        }
      };
      const i0 = cell(Math.min(p[a], p[b], p[c])), i1 = cell(Math.max(p[a], p[b], p[c]));
      const j0 = cell(Math.min(p[a + 2], p[b + 2], p[c + 2])), j1 = cell(Math.max(p[a + 2], p[b + 2], p[c + 2]));
      if ((i1 - i0 + 1) * (j1 - j0 + 1) > pairs.length) all.forEach(test);
      else for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) index.get(`${i},${j}`)?.forEach(test);
    }
  }
  return hit;
}
