// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors

// Floor support and collision for a walking body over station triangles. glTF metres, Y up. No imports:
// the browser and the offline tools run this same file. No stairs, routing, sliding or snapping between areas.
//
// Support: the plan stadium (footprint disc swept along the step) is flooded over exactly welded floor edges.
// An unwelded edge inside it is a hole, gap, T-junction, fold, step or steep face, and stops the body.
// So on success the visited floor triangles cover the whole stadium.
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

  // next[3f+k] is the floor across edge k, or -1. Only one pair of opposite, exactly equal edges is a seam;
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

    // Iterating the set also visits the neighbours added on the way.
    const patch = new Set([seed]);
    let grade = 0, ey: number | undefined;
    for (const f of patch) {
      const o = f * STRIDE;
      grade = Math.max(grade, Math.hypot(F[o + 9]!, F[o + 10]!));
      if (ey === undefined && contains(f, ex, ez)) ey = height(f, ex, ez);
      for (let k = 0; k < 3; k++) {
        const a = o + k * 3, b = o + ((k + 1) % 3) * 3;
        if (!near(x, z, ex, ez, F[a]!, F[a + 2]!, F[b]!, F[b + 2]!)) continue;
        const other = next[3 * f + k]!;
        if (other < 0) return null;
        patch.add(other);
      }
    }
    if (ey === undefined) return null;

    // Heights are measured from the local floor. Downhill of the foot that floor is up to grade*RADIUS lower,
    // so the head reaches that much further above it. drift bounds all floor heights in the stadium.
    const top = BODY + grade * RADIUS, drift = grade * (length + RADIUS) + EPS, ground = height(seed, x, z);
    const minX = Math.min(x, ex) - RADIUS, maxX = Math.max(x, ex) + RADIUS;
    const minZ = Math.min(z, ez) - RADIUS, maxZ = Math.max(z, ez) + RADIUS;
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
          for (let k = 0; k < 3 && poly.length; k++) {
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
      gridCells: cols * rows, gridRefs: refs.length, cellMetres: cell,
    },
  };
}
