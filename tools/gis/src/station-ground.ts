// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors

// Floor support and collision for a walking body over station triangles. glTF metres, Y up. No imports:
// the browser and the offline tools run this same file. No stairs, routing, sliding or snapping between areas.
//
// Support: the plan stadium (footprint disc swept along the step) is flooded over floor seams: exactly
// welded edges, and the parts of an edge that differently divided collinear edges oppose (T-junctions).
// Any other part of an edge inside it is a hole, gap, overlap, step or steep face, and stops the flood.
// So on success the visited floor triangles cover the whole stadium. A stopped flood still counts as supported in
// one case: level floors at exactly the foot's height, however they overlap, leave no part of the stadium bare.
// Clearance: above each visited floor triangle, every other triangle is clipped to the slab the body can occupy,
// and must stay farther than RADIUS from the step. This is a continuous test, not a set of samples.

export type Vec = [number, number, number];
export type Part = {
  kind: 'floor' | 'wall' | 'ceiling' | 'door' | 'window' | 'fitment';
  positions: Float32Array;
  indices: Uint32Array;
};

const RADIUS = 0.22, BODY = 1.75, GRADE = 0.25, REACH = 2;
const SNAP = 0.03; // largest height error of a queried foot point
const CONTACT = 0.01; // geometry this close above the supporting floor is contact, not an obstacle
const EPS = 1e-6; // metres, absorbs rounding only
const GRADE_EPS = 1e-5; // Float32 rounding of a ramp built at exactly GRADE
export const LANDING_LIMITS = { snapM: SNAP, grade: GRADE, radiusM: RADIUS, bodyM: BODY, epsM: EPS, gradeEps: GRADE_EPS } as const;
const PIECES = 128; // most level floors, and most bare pieces between them, examined for one step
const CELL = 2, STRIDE = 11; // floor record: corners a, b, c (xyz), then dy/dx and dy/dz

/** Twice the signed plan area of a, b, p. */
const cross = (ax: number, az: number, bx: number, bz: number, px: number, pz: number) =>
  (bx - ax) * (pz - az) - (bz - az) * (px - ax);

/** Squared plan distance from p to the segment a-b. */
function pointGap(px: number, pz: number, ax: number, az: number, bx: number, bz: number) {
  const ux = bx - ax, uz = bz - az, l2 = ux * ux + uz * uz;
  const t = l2 && Math.min(1, Math.max(0, ((px - ax) * ux + (pz - az) * uz) / l2));
  return (ax + t * ux - px) ** 2 + (az + t * uz - pz) ** 2;
}

/** Whether the plan segments p-q and a-b come within RADIUS of each other. */
function near(px: number, pz: number, qx: number, qz: number, ax: number, az: number, bx: number, bz: number) {
  return Math.min(pointGap(px, pz, ax, az, bx, bz), pointGap(qx, qz, ax, az, bx, bz),
    pointGap(ax, az, px, pz, qx, qz), pointGap(bx, bz, px, pz, qx, qz)) <= RADIUS * RADIUS ||
    (cross(px, pz, qx, qz, ax, az) * cross(px, pz, qx, qz, bx, bz) < 0 &&
     cross(ax, az, bx, bz, px, pz) * cross(ax, az, bx, bz, qx, qz) < 0);
}

/** Keep the part of a convex polygon (flat x, d, z) where kx*x + kd*d + kz*z + k >= 0. */
function clip(poly: number[], kx: number, kd: number, kz: number, k: number) {
  const out: number[] = [], n = poly.length;
  for (let i = 0; i < n; i += 3) {
    const j = (i + 3) % n;
    const x = poly[i]!, d = poly[i + 1]!, z = poly[i + 2]!, X = poly[j]!, D = poly[j + 1]!, Z = poly[j + 2]!;
    const s = kx * x + kd * d + kz * z + k, S = kx * X + kd * D + kz * Z + k;
    if (s >= 0) out.push(x, d, z);
    if ((s >= 0) !== (S >= 0)) {
      const t = s / (s - S);
      out.push(x + t * (X - x), d + t * (D - d), z + t * (Z - z));
    }
  }
  return out;
}

/** Whether a convex polygon (flat x, d, z; possibly a line or point in plan) comes within RADIUS of p-q. */
function polygonNear(poly: number[], px: number, pz: number, qx: number, qz: number) {
  let left = false, right = false, x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (let i = 0; i < poly.length; i += 3) {
    const j = (i + 3) % poly.length, ax = poly[i]!, az = poly[i + 2]!, bx = poly[j]!, bz = poly[j + 2]!;
    if (near(px, pz, qx, qz, ax, az, bx, bz)) return true;
    const side = cross(ax, az, bx, bz, px, pz);
    if (side > 0) left = true;
    if (side < 0) right = true;
    x0 = Math.min(x0, ax); x1 = Math.max(x1, ax);
    z0 = Math.min(z0, az); z1 = Math.max(z1, az);
  }
  // No edge is near, so the step is either wholly inside or wholly outside.
  return left !== right && px >= x0 && px <= x1 && pz >= z0 && pz <= z1;
}

/** Index the parts in place; do not modify their arrays afterwards. Throws on malformed geometry. */
export function stationGround(parts: Part[]): {
  stand(point: Vec): Vec | null;
  move(foot: Vec, dx: number, dz: number): Vec | null;
  stats: Record<string, number>;
} {
  const base: number[] = [];
  let total = 0;
  for (const { indices } of parts) {
    base.push(total);
    total += Math.ceil(indices.length / 3); // an incomplete last triangle fails the finite check below
  }
  const owner = new Uint32Array(total); // triangle id -> part
  const floorOf = new Int32Array(total).fill(-1); // triangle id -> floor record
  const T = new Float64Array(9); // corners of the loaded triangle
  function load(id: number) {
    const p = owner[id]!, { positions, indices } = parts[p]!, first = (id - base[p]!) * 3;
    for (let k = 0; k < 3; k++) {
      const v = indices[first + k]! * 3;
      T[3 * k] = positions[v]!;
      T[3 * k + 1] = positions[v + 1]!;
      T[3 * k + 2] = positions[v + 2]!;
    }
  }

  // Bounds, and gentle floor triangles wound to a positive plan area whatever their source winding.
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  const records: number[] = [];
  parts.forEach(({ kind }, p) => {
    const end = base[p + 1] ?? total;
    for (let id = base[p]!; id < end; id++) {
      owner[id] = p;
      load(id);
      if (!T.every(Number.isFinite)) throw new Error(`station ground: bad triangle ${id - base[p]!} in part ${p}`);
      x0 = Math.min(x0, T[0]!, T[3]!, T[6]!); x1 = Math.max(x1, T[0]!, T[3]!, T[6]!);
      z0 = Math.min(z0, T[2]!, T[5]!, T[8]!); z1 = Math.max(z1, T[2]!, T[5]!, T[8]!);
      if (kind !== 'floor') continue;
      const ux = T[3]! - T[0]!, uy = T[4]! - T[1]!, uz = T[5]! - T[2]!;
      const vx = T[6]! - T[0]!, vy = T[7]! - T[1]!, vz = T[8]! - T[2]!;
      const area = ux * vz - uz * vx;
      const gx = (uy * vz - vy * uz) / area, gz = (ux * vy - vx * uy) / area;
      if (!area || !(Math.hypot(gx, gz) <= GRADE + GRADE_EPS)) continue;
      floorOf[id] = records.length / STRIDE;
      const b = area > 0 ? 3 : 6, c = 9 - b;
      records.push(T[0]!, T[1]!, T[2]!, T[b]!, T[b + 1]!, T[b + 2]!, T[c]!, T[c + 1]!, T[c + 2]!, gx, gz);
    }
  });
  const F = Float64Array.from(records), floors = F.length / STRIDE;

  // next[3f+k] is the floor across the whole of edge k, or -1. Only one pair of opposite, exactly equal edges is a seam;
  // since all floors wind the same way, that also puts the two triangles on opposite sides of it.
  const next = new Int32Array(floors * 3).fill(-1);
  let seams = 0;
  {
    const vertexIds = new Map<string, number>(), corner = new Uint32Array(floors * 3);
    for (let e = 0; e < corner.length; e++) {
      const o = Math.floor(e / 3) * STRIDE + (e % 3) * 3, key = `${F[o]!},${F[o + 1]!},${F[o + 2]!}`;
      let v = vertexIds.get(key);
      if (v === undefined) vertexIds.set(key, v = vertexIds.size);
      corner[e] = v;
    }
    const head = (e: number) => corner[e % 3 === 2 ? e - 2 : e + 1]!;
    const directed = new Map<number, number>(); // from-to vertex pair -> edge, or -1 when used twice
    for (let e = 0; e < corner.length; e++) {
      const key = corner[e]! * vertexIds.size + head(e);
      directed.set(key, directed.has(key) ? -1 : e);
    }
    for (let e = 0; e < corner.length; e++) {
      const twin = directed.get(head(e) * vertexIds.size + corner[e]!) ?? -1;
      if (twin < 0 || directed.get(corner[e]! * vertexIds.size + head(e)) !== e) continue;
      next[e] = Math.floor(twin / 3);
      if (e < twin) seams++;
    }
  }

  // Dense plan grid in compressed rows: refs[start[c] .. start[c+1]] are the triangle ids touching cell c.
  if (!total) x0 = x1 = z0 = z1 = 0;
  const width = x1 - x0, depth = z1 - z0;
  const cell = Math.max(CELL, Math.sqrt(width * depth) / 1024, width / 2 ** 20, depth / 2 ** 20);
  const cols = Math.floor(width / cell) + 1, rows = Math.floor(depth / cell) + 1;
  const col = (x: number) => Math.min(cols - 1, Math.max(0, Math.floor((x - x0) / cell)));
  const row = (z: number) => Math.min(rows - 1, Math.max(0, Math.floor((z - z0) / cell)));
  /** Visit the cells of the loaded triangle, row by row, so long diagonal slivers do not fill their whole box. */
  function eachCell(visit: (c: number) => void) {
    const last = row(Math.max(T[2]!, T[5]!, T[8]!) + EPS);
    for (let r = row(Math.min(T[2]!, T[5]!, T[8]!) - EPS); r <= last; r++) {
      const lo = z0 + r * cell - EPS, hi = z0 + (r + 1) * cell + EPS;
      let min = Infinity, max = -Infinity;
      for (let a = 0; a < 9; a += 3) {
        const b = (a + 3) % 9, ax = T[a]!, az = T[a + 2]!, dx = T[b]! - ax, dz = T[b + 2]! - az;
        let s = 0, t = 1;
        if (dz) {
          const p = (lo - az) / dz, q = (hi - az) / dz;
          s = Math.max(0, Math.min(p, q));
          t = Math.min(1, Math.max(p, q));
        } else if (az < lo || az > hi) continue;
        if (s > t) continue;
        min = Math.min(min, ax + s * dx, ax + t * dx);
        max = Math.max(max, ax + s * dx, ax + t * dx);
      }
      if (min > max) continue;
      for (let c = col(min - EPS), end = col(max + EPS); c <= end; c++) visit(r * cols + c);
    }
  }
  const start = new Uint32Array(cols * rows + 1);
  for (let id = 0; id < total; id++) {
    load(id);
    eachCell(c => { start[c + 1]!++; });
  }
  for (let c = 0; c < cols * rows; c++) start[c + 1]! += start[c]!;
  const refs = new Uint32Array(start[cols * rows]!), cursor = start.slice();
  for (let id = 0; id < total; id++) {
    load(id);
    eachCell(c => { refs[cursor[c]!++] = id; });
  }

  // T-junctions. partial[3f+k] divides an edge without a whole twin into pieces: from, to (fractions of the edge)
  // and the floor across, or -1. A piece has a floor only where exactly one other edge lies on it in 3D and runs
  // the opposite way. EPS applies across the edge, never along it: pieces meet without any gap or overlap, as they
  // do at a shared vertex, and an edge that overlaps another at all is unusable along its whole length here.
  const partial = new Map<number, number[]>();
  let closed = 0;
  const seen = new Uint32Array(floors); // floor -> last edge + 1 that examined it
  for (let e = 0; e < next.length; e++) {
    if (next[e]! >= 0) continue;
    const f = Math.floor(e / 3), a = f * STRIDE + (e % 3) * 3, b = f * STRIDE + ((e + 1) % 3) * 3;
    const ax = F[a]!, ay = F[a + 1]!, az = F[a + 2]!;
    const ux = F[b]! - ax, uy = F[b + 1]! - ay, uz = F[b + 2]! - az, l2 = ux * ux + uy * uy + uz * uz;
    const along = (o: number) => ((F[o]! - ax) * ux + (F[o + 1]! - ay) * uy + (F[o + 2]! - az) * uz) / l2;
    const spans: Vec[] = []; // from, to, opposing floor or -1 for an edge running the same way
    T.set([ax, ay, az, F[b]!, F[b + 1]!, F[b + 2]!, ax, ay, az]);
    eachCell(cellId => {
      for (let i = start[cellId]!; i < start[cellId + 1]!; i++) {
        const g = floorOf[refs[i]!]!;
        if (g < 0 || g === f || seen[g] === e + 1) continue;
        seen[g] = e + 1;
        for (let k = 0; k < 3; k++) {
          const c = g * STRIDE + k * 3, d = g * STRIDE + ((k + 1) % 3) * 3, s = along(c), t = along(d);
          const from = Math.max(0, Math.min(s, t)), to = Math.min(1, Math.max(s, t));
          if (!(from < to)) continue;
          // Both edges are straight, so closeness at the two ends of the overlap holds all along it.
          const apart = (r: number) => {
            const w = (r - s) / (t - s);
            return Math.hypot(F[c]! + w * (F[d]! - F[c]!) - ax - r * ux,
              F[c + 1]! + w * (F[d + 1]! - F[c + 1]!) - ay - r * uy,
              F[c + 2]! + w * (F[d + 2]! - F[c + 2]!) - az - r * uz);
          };
          if (apart(from) <= EPS && apart(to) <= EPS) spans.push([from, to, s > t ? g : -1]);
        }
      }
    });
    spans.sort((p, q) => p[0] - q[0]);
    const pieces: number[] = [];
    let covered = 0, reach = 0; // ends of the last usable span and of all spans so far
    spans.forEach(([from, to, g], i) => {
      const alone = from >= reach && (spans[i + 1]?.[0] ?? 1) >= to;
      reach = Math.max(reach, to);
      if (g < 0 || !alone) return;
      if (from > covered) pieces.push(covered, from, -1);
      pieces.push(from, to, g);
      covered = to;
    });
    if (!pieces.length) continue;
    if (covered < 1) pieces.push(covered, 1, -1);
    partial.set(e, pieces);
    if (pieces.every((g, i) => i % 3 < 2 || g >= 0)) closed++;
  }

  const height = (f: number, x: number, z: number) => {
    const o = f * STRIDE;
    return F[o + 1]! + (x - F[o]!) * F[o + 9]! + (z - F[o + 2]!) * F[o + 10]!;
  };
  /** Inward half-plane of floor edge k, moved out by EPS: kx*x + kz*z + k0 >= 0. */
  function side(f: number, k: number): Vec {
    const a = f * STRIDE + k * 3, b = f * STRIDE + ((k + 1) % 3) * 3;
    const dx = F[b]! - F[a]!, dz = F[b + 2]! - F[a + 2]!;
    return [-dz, dx, dz * F[a]! - dx * F[a + 2]! + EPS * Math.hypot(dx, dz)];
  }
  const contains = (f: number, x: number, z: number) => [0, 1, 2].every(k => {
    const [kx, kz, k0] = side(f, k);
    return kx * x + kz * z + k0 >= 0;
  });

  /**
   * Whether level floors at exactly the seed's height together cover the step's stadium, whatever their edges.
   * Subtracts each of them, moved out by EPS as in side(), and accepts only if nothing left is under the body.
   * open is the edge that stopped the flood; box bounds the stadium (min x, max x, min z, max z).
   */
  function paved(seed: number, open: number, x: number, z: number, ex: number, ez: number,
    [minX, maxX, minZ, maxZ]: [number, number, number, number]) {
    const base = seed * STRIDE, y = F[base + 1]!;
    if (F[base + 4] !== y || F[base + 7] !== y) return false;
    const level = new Map<number, Vec[]>(); // floor -> its sides
    for (let r = row(minZ); r <= row(maxZ); r++) {
      const from = start[r * cols + col(minX)]!, to = start[r * cols + col(maxX) + 1]!;
      for (let i = from; i < to; i++) {
        const f = floorOf[refs[i]!]!, o = f * STRIDE;
        if (f < 0 || F[o + 1] !== y || F[o + 4] !== y || F[o + 7] !== y || level.has(f)) continue;
        if (!polygonNear(Array.from(F.subarray(o, o + 9)), x, z, ex, ez)) continue;
        if (level.size === PIECES) return false;
        level.set(f, [side(f, 0), side(f, 1), side(f, 2)]);
      }
    }
    /** Whether the level floors other than skip cover all of a convex region that is under the body. */
    const covered = (region: number[], skip: number) => {
      let bare = [region];
      for (const [f, sides] of level) {
        if (f === skip) continue;
        const rest: number[][] = [];
        for (const piece of bare) {
          if (!sides.reduce((poly, [kx, kz, k0]) => clip(poly, kx, 0, kz, k0), piece).length) {
            rest.push(piece);
            continue;
          }
          let inside = piece;
          for (const [kx, kz, k0] of sides) {
            const outside = clip(inside, -kx, 0, -kz, -k0);
            if (outside.length && polygonNear(outside, x, z, ex, ez)) rest.push(outside);
            inside = clip(inside, kx, 0, kz, k0);
          }
        }
        if (rest.length > PIECES) return false;
        bare = rest;
      }
      return !bare.length;
    };
    // The edge is cheap to test and fails at once where nothing continues the floor, as at an ordinary outer edge.
    const f = Math.floor(open / 3), a = f * STRIDE + (open % 3) * 3, b = f * STRIDE + ((open + 1) % 3) * 3;
    return covered([F[a]!, 0, F[a + 2]!, F[b]!, 0, F[b + 2]!], f) &&
      covered([minX, 0, minZ, minX, 0, maxZ, maxX, 0, maxZ, maxX, 0, minZ], -1);
  }

  function sweep([x, y, z]: Vec, dx: number, dz: number): Vec | null {
    const ex = x + dx, ez = z + dz, length = Math.hypot(dx, dz);
    if (!Number.isFinite(y + ex + ez) || !(length <= REACH + EPS)) return null;

    // The nearest floor under the foot. An overlapping floor above it is an obstacle like any other.
    let seed = -1, error = SNAP + EPS;
    const here = row(z) * cols + col(x);
    for (let i = start[here]!; i < start[here + 1]!; i++) {
      const f = floorOf[refs[i]!]!;
      if (f < 0) continue;
      const gap = Math.abs(height(f, x, z) - y);
      if (gap <= error && contains(f, x, z)) { seed = f; error = gap; }
    }
    if (seed < 0) return null;
    let end = sweepFrom(seed, x, z, ex, ez, length);
    // Floors that overlap at one height are equally near, and the one found last may end within the step. So before
    // giving up, start on each of the others. Compare the floors' own heights here, not their distances from y:
    // a floor above the foot and one as far below it are different levels.
    const ground = height(seed, x, z);
    for (let i = start[here]!; !end && i < start[here + 1]!; i++) {
      const f = floorOf[refs[i]!]!;
      if (f < 0 || f === seed || Math.abs(height(f, x, z) - ground) > EPS || !contains(f, x, z)) continue;
      end = sweepFrom(f, x, z, ex, ez, length);
    }
    return end;
  }

  /** The end of the step from x, z to ex, ez for a body standing on the floor seed, or null. */
  function sweepFrom(seed: number, x: number, z: number, ex: number, ez: number, length: number): Vec | null {
    // Iterating the set also visits the neighbours added on the way.
    const patch = new Set([seed]);
    let grade = 0, ey: number | undefined, open = -1; // open: the edge that stops the flood
    flood: for (const f of patch) {
      const o = f * STRIDE;
      grade = Math.max(grade, Math.hypot(F[o + 9]!, F[o + 10]!));
      if (ey === undefined && contains(f, ex, ez)) ey = height(f, ex, ez);
      for (let k = 0; k < 3; k++) {
        const a = o + k * 3, b = o + ((k + 1) % 3) * 3;
        if (!near(x, z, ex, ez, F[a]!, F[a + 2]!, F[b]!, F[b + 2]!)) continue;
        const other = next[3 * f + k]!;
        if (other >= 0) { patch.add(other); continue; }
        const pieces = partial.get(3 * f + k);
        if (!pieces) { open = 3 * f + k; break flood; }
        const ax = F[a]!, az = F[a + 2]!, ux = F[b]! - ax, uz = F[b + 2]! - az;
        for (let i = 0; i < pieces.length; i += 3) {
          const from = pieces[i]!, to = pieces[i + 1]!, across = pieces[i + 2]!;
          if (!near(x, z, ex, ez, ax + from * ux, az + from * uz, ax + to * ux, az + to * uz)) continue;
          if (across < 0) { open = 3 * f + k; break flood; }
          patch.add(across);
        }
      }
    }
    const minX = Math.min(x, ex) - RADIUS, maxX = Math.max(x, ex) + RADIUS;
    const minZ = Math.min(z, ez) - RADIUS, maxZ = Math.max(z, ez) + RADIUS;
    const level = open >= 0;
    if (level) {
      if (!paved(seed, open, x, z, ex, ez, [minX, maxX, minZ, maxZ])) return null;
      // The whole stadium is at the seed's height, so the seed's plane stands in for the patch below.
      patch.clear();
      patch.add(seed);
      grade = 0;
      ey = F[seed * STRIDE + 1]!;
    }
    if (ey === undefined) return null;

    // Heights are measured from the local floor. Downhill of the foot that floor is up to grade*RADIUS lower,
    // so the head reaches that much further above it. drift bounds all floor heights in the stadium.
    const top = BODY + grade * RADIUS, drift = grade * (length + RADIUS) + EPS, ground = height(seed, x, z);
    for (let r = row(minZ); r <= row(maxZ); r++) {
      const from = start[r * cols + col(minX)]!, to = start[r * cols + col(maxX) + 1]!;
      for (let i = from; i < to; i++) {
        load(refs[i]!);
        if (Math.max(T[1]!, T[4]!, T[7]!) < ground - drift + CONTACT ||
            Math.min(T[1]!, T[4]!, T[7]!) > ground + drift + top ||
            Math.max(T[0]!, T[3]!, T[6]!) < minX || Math.min(T[0]!, T[3]!, T[6]!) > maxX ||
            Math.max(T[2]!, T[5]!, T[8]!) < minZ || Math.min(T[2]!, T[5]!, T[8]!) > maxZ) continue;
        for (const f of patch) {
          let poly: number[] = [];
          for (let k = 0; k < 9; k += 3) poly.push(T[k]!, T[k + 1]! - height(f, T[k]!, T[k + 2]!), T[k + 2]!);
          poly = clip(clip(poly, 0, 1, 0, -CONTACT), 0, -1, 0, top);
          for (let k = 0; k < 3 && poly.length && !level; k++) {
            const [kx, kz, k0] = side(f, k);
            poly = clip(poly, kx, 0, kz, k0);
          }
          if (poly.length && polygonNear(poly, x, z, ex, ez)) return null;
        }
      }
    }
    return [ex, ey, ez];
  }

  return {
    /** The exact foot point on the floor within SNAP of the point, or null when the body does not fit there. */
    stand: point => sweep(point, 0, 0),
    /** The supported end of a straight step up to REACH, or null. The sweep includes the standing body at foot. */
    move: (foot, dx, dz) => sweep(foot, dx, dz),
    stats: {
      triangles: total, floorTriangles: floors, blockerTriangles: total - floors,
      floorSeams: seams, openFloorEdges: floors * 3 - seams * 2,
      // Of the open edges: opposed along some of their length by T-junction seams, and along all of it.
      partialSeamEdges: partial.size, closedSeamEdges: closed,
      gridCells: cols * rows, gridRefs: refs.length, cellMetres: cell,
    },
  };
}
