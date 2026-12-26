/**
 * Decorative E27 platform train cars (2026-12-17 JST). Generic design, no livery facts: a stainless shell with real
 * window and door openings, a shallow vertex-lit interior, trim (one restrained magenta band, rubber seals, sills)
 * and two pocket-sliding leaves per door. Car-local metres: x across (+x is the car's left), y up from the car
 * origin (the platform and car floor are at y = FLOOR), z along the track (+z = increasing arc length).
 * The outer envelope is the earlier solid extrusion's exactly. Decorative only: no collision or boarding.
 */
import * as THREE from "three";
import { stableHypot } from "./stable-hypot.ts";

/** The drawn shell, an illustration: len is not the published car length, which is the coupled spacing (CAR_PITCH in build.ts). */
export const CAR = { len: 16.3, w: 2.48, h: 2.39, r: 0.3, base: -0.25 } as const;
export const FLOOR = 0.255;
/** Clear door opening and leaf travel; each leaf slides DOOR.travel into the wall pocket. */
export const DOOR = { w: 1.3, top: 2.055, travel: 0.65 } as const;
/** Outer and inner skin planes (|x|); the leaves run in the 6 cm cavity between them. */
export const SKIN = { out: CAR.w / 2, in: CAR.w / 2 - 0.06 } as const;
/** Leaf faces (|x|), width along z from the meeting edge, closed meeting gap, height, window [u0, u1, y0, y1]. */
export const LEAF = { out: SKIN.out - 0.017, in: SKIN.out - 0.043, w: 0.66, gap: 0.002, bottom: FLOOR + 0.003, top: DOOR.top - 0.003, win: [0.1, 0.52, 1.15, 1.92] } as const;
export const WINDOW = { y0: 1.12, y1: 1.98 } as const;
export const TRIM = { y0: 0.97, y1: 1.03 } as const;
const W = SKIN.out, IN = SKIN.in, END = CAR.len / 2, BULK = END - 0.06, WALL_TOP = 2.08, CEIL = 2.22, COVE = 0.95;

/** The station's door profile (#870): closed until 16 s, 2 s open, 2 s close ending at 37 s. Shared by the
 * platform screen doors and the car leaves so both move on the same frame. */
export const doorOpenFraction = (tt: number) => tt > 16 && tt < 37 ? Math.min(1, (tt - 16) / 2, (37 - tt) / 2) : 0;

type V = [number, number, number];
export type Rgb = readonly [number, number, number];
type Paint = Rgb | ((p: V) => Rgb);
type Hole = { z0: number; z1: number; y0: number; y1: number };
const rgb = (hex: string, k = 1): Rgb => { const c = new THREE.Color(hex).multiplyScalar(k); return [c.r, c.g, c.b]; };
const clamp = (v: number) => Math.min(1, Math.max(0, v));
const span = (s: number, a: number, b: number): [number, number] => [Math.min(s * a, s * b), Math.max(s * a, s * b)];
const uniq = (v: number[]) => v.sort((a, b) => a - b).filter((x, i, a) => i === 0 || x - a[i - 1]! > 1e-6);

/** Indexed, vertex-coloured triangles. Winding follows the stated facing, so callers only say where a face looks. */
class Builder {
  pos: number[] = []; nrm: number[] = []; col: number[] = []; idx: number[] = [];
  poly(p: V[], n: V, paint: Paint, normals?: V[]) {
    const e1 = p[1]!.map((v, i) => v - p[0]![i]!), e2 = p.at(-1)!.map((v, i) => v - p[0]![i]!);
    if ((e1[1]! * e2[2]! - e1[2]! * e2[1]!) * n[0] + (e1[2]! * e2[0]! - e1[0]! * e2[2]!) * n[1] + (e1[0]! * e2[1]! - e1[1]! * e2[0]!) * n[2] < 0) {
      p = [p[0]!, ...p.slice(1).reverse()];
      if (normals) normals = [normals[0]!, ...normals.slice(1).reverse()];
    }
    const l = stableHypot(...n), base = this.pos.length / 3;
    p.forEach((v, i) => {
      this.pos.push(...v);
      const m = normals?.[i] ?? n, ml = stableHypot(...m);
      this.nrm.push(m[0] / (normals ? ml : l), m[1] / (normals ? ml : l), m[2] / (normals ? ml : l));
      this.col.push(...(typeof paint === "function" ? paint(v) : paint));
    });
    for (let k = 1; k < p.length - 1; k++) this.idx.push(base, base + k, base + k + 1);
  }
  /** Rectangle in the plane coord[axis] = c over the next two axes (x: y,z · y: z,x · z: x,y). */
  rect(axis: 0 | 1 | 2, c: number, u: readonly [number, number], v: readonly [number, number], facing: number, paint: Paint) {
    const P = (a: number, b: number): V => { const q: V = [0, 0, 0]; q[axis] = c; q[(axis + 1) % 3] = a; q[(axis + 2) % 3] = b; return q; };
    const n: V = [0, 0, 0]; n[axis] = facing;
    this.poly([P(u[0], v[0]), P(u[1], v[0]), P(u[1], v[1]), P(u[0], v[1])], n, paint);
  }
  /** Box faces by letter: lower case = min face (looking -axis), upper case = max face. */
  box(lo: V, hi: V, paint: Paint, faces: string) {
    for (const f of faces) {
      const axis = "xyz".indexOf(f.toLowerCase()) as 0 | 1 | 2, up = f !== f.toLowerCase(), u = (axis + 1) % 3, v = (axis + 2) % 3;
      this.rect(axis, up ? hi[axis] : lo[axis], [lo[u]!, hi[u]!], [lo[v]!, hi[v]!], up ? 1 : -1, paint);
    }
  }
  /** Wall plane x = x0 over ys × zs with rectangular holes, emitted as merged row runs. */
  wall(x0: number, facing: number, ys: number[], zs: [number, number], holes: Hole[], paint: Paint, keepRow = (_y0: number, _y1: number) => true) {
    const [yLo, yHi] = [Math.min(...ys), Math.max(...ys)];
    const yb = uniq([...ys, ...holes.flatMap((h) => [h.y0, h.y1])].filter((y) => y >= yLo && y <= yHi));
    const zb = uniq([...zs, ...holes.flatMap((h) => [h.z0, h.z1])].filter((z) => z >= zs[0] && z <= zs[1]));
    for (let j = 0; j + 1 < yb.length; j++) {
      const y0 = yb[j]!, y1 = yb[j + 1]!, ym = (y0 + y1) / 2;
      if (!keepRow(y0, y1)) continue;
      let start: number | null = null;
      for (let k = 0; k < zb.length; k++) {
        const zm = (zb[k]! + (zb[k + 1] ?? zb[k]!)) / 2;
        const solid = k + 1 < zb.length && !holes.some((h) => zm > h.z0 && zm < h.z1 && ym > h.y0 && ym < h.y1);
        if (solid && start === null) start = zb[k]!;
        if (!solid && start !== null) { this.rect(0, x0, [y0, y1], [start, zb[k]!], facing, paint); start = null; }
      }
    }
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(this.nrm, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(this.col, 3));
    g.setIndex(this.idx);
    g.computeBoundingBox();
    g.computeBoundingSphere();
    return g;
  }
}

/** Door openings and side windows (same on both sides). Windows keep clear of each door's leaf pocket. */
export function trainOpenings(doorZ: readonly number[]) {
  const z = [...doorZ].sort((a, b) => a - b), half = DOOR.w / 2, pocket = half + LEAF.w + LEAF.gap + 0.07, pier = 0.18, end = END - 0.3;
  const doors: Hole[] = z.map((c) => ({ z0: c - half, z1: c + half, y0: FLOOR, y1: DOOR.top }));
  const spans: [number, number][] = [[-end, z[0]! - pocket], [z.at(-1)! + pocket, end]];
  for (let i = 1; i < z.length; i++) {
    const a = z[i - 1]! + pocket, b = z[i]! - pocket, m = (a + b) / 2;
    spans.push([a, m - pier / 2], [m + pier / 2, b]);
  }
  const windows: Hole[] = spans.filter(([a, b]) => b - a > 0.3).sort((a, b) => a[0] - b[0]).map(([z0, z1]) => ({ z0, z1, y0: WINDOW.y0, y1: WINDOW.y1 }));
  return { doors, windows };
}

/** Seat bays between the door draft screens and up to the end bulkheads. */
function seatBays(doorZ: readonly number[]): [number, number][] {
  const z = [...doorZ].sort((a, b) => a - b), m = DOOR.w / 2 + 0.12;
  const bays: [number, number][] = [[-(BULK - 0.02), z[0]! - m], [z.at(-1)! + m, BULK - 0.02]];
  for (let i = 1; i < z.length; i++) bays.push([z[i - 1]! + m, z[i]! - m]);
  return bays;
}

/** Roof profile from the right side top over to the left (the extrusion's quadratic corners, 6 segments each). */
function roofProfile() {
  const pts: [number, number][] = [];
  const arc = (p0: [number, number], c: [number, number], p1: [number, number]) => {
    for (let i = 0; i <= 6; i++) {
      const t = i / 6, a = (1 - t) ** 2, b = 2 * (1 - t) * t, d = t * t;
      pts.push([a * p0[0] + b * c[0] + d * p1[0], a * p0[1] + b * c[1] + d * p1[1]]);
    }
  };
  const { h, r } = CAR;
  arc([W, h - r], [W, h], [W - r, h]);
  arc([-W + r, h], [-W, h], [-W, h - r]);
  return pts.map((p, i) => {
    const a = pts[Math.max(0, i - 1)]!, b = pts[Math.min(pts.length - 1, i + 1)]!, tx = b[0] - a[0], ty = b[1] - a[1], l = stableHypot(tx, ty);
    return { p, n: [ty / l, -tx / l] as [number, number] };
  });
}

/** Stainless shell: outer skins with openings (the trim band row is left to the trim), roof, end caps, underside. */
export function trainShell(doorZ: readonly number[]) {
  const b = new Builder(), { doors, windows } = trainOpenings(doorZ), top = CAR.h - CAR.r;
  const steel = (p: V): Rgb => { const k = 0.84 + 0.16 * clamp((p[1] - CAR.base) / (top - CAR.base)); return [k, k, k]; };
  for (const s of [-1, 1]) {
    b.wall(s * W, s, [CAR.base, top, TRIM.y0, TRIM.y1], [-END, END], [...doors, ...windows], steel, (y0, y1) => !(y0 >= TRIM.y0 - 1e-9 && y1 <= TRIM.y1 + 1e-9));
  }
  const prof = roofProfile();
  const roof = (p: V): Rgb => { const k = p[1] > CAR.h - 0.01 ? 0.8 : 0.94; return [k, k, k]; };
  for (let i = 0; i + 1 < prof.length; i++) {
    const { p: a, n: na } = prof[i]!, { p: c, n: nc } = prof[i + 1]!;
    if (stableHypot(c[0] - a[0], c[1] - a[1]) < 1e-9) continue;
    const A: V = [na[0], na[1], 0], C: V = [nc[0], nc[1], 0];
    b.poly([[a[0], a[1], -END], [c[0], c[1], -END], [c[0], c[1], END], [a[0], a[1], END]], [A[0] + C[0], A[1] + C[1], 0], roof, [A, C, C, A]);
  }
  const outline: [number, number][] = [[W, CAR.base], ...prof.map((q) => q.p).filter((p, i, a) => i === 0 || stableHypot(p[0] - a[i - 1]![0], p[1] - a[i - 1]![1]) > 1e-9), [-W, CAR.base]];
  const cy = (CAR.base + CAR.h) / 2, cap: Rgb = [0.74, 0.74, 0.74];
  for (const f of [-1, 1]) for (let i = 0; i < outline.length; i++) {
    const p = outline[i]!, q = outline[(i + 1) % outline.length]!;
    b.poly([[0, cy, f * END], [p[0], p[1], f * END], [q[0], q[1], f * END]], [0, 0, f], cap);
  }
  b.rect(1, CAR.base, [-END, END], [-W, W], -1, [0.5, 0.5, 0.5]);
  return b.geometry();
}

/** Lit trim: the magenta band row, window seals and liners, door jambs with the leaf seal, headers and sills. */
export function trainTrim(doorZ: readonly number[], magenta: Rgb) {
  const b = new Builder(), { doors, windows } = trainOpenings(doorZ);
  const rubber = rgb("#16171a"), liner = rgb("#c9c4ba"), jamb = rgb("#8d9399"), alu = rgb("#7d8084"), groove = rgb("#0c0c0d");
  for (const s of [-1, 1]) {
    b.wall(s * W, s, [TRIM.y0, TRIM.y1], [-END, END], doors, magenta);
    for (const h of windows) for (const [x0, x1, paint] of [[W - 0.022, W, rubber], [IN, W - 0.022, liner]] as const) {
      const X = span(s, x0, x1);
      b.rect(1, h.y0, [h.z0, h.z1], X, 1, paint);
      b.rect(1, h.y1, [h.z0, h.z1], X, -1, paint);
      b.rect(2, h.z0, X, [h.y0, h.y1], 1, paint);
      b.rect(2, h.z1, X, [h.y0, h.y1], -1, paint);
    }
    for (const h of doors) {
      for (const [x0, x1, paint] of [[LEAF.out, W, jamb], [LEAF.in, LEAF.out, rubber], [IN, LEAF.in, liner]] as const) {
        b.rect(2, h.z0, span(s, x0, x1), [h.y0, h.y1], 1, paint);
        b.rect(2, h.z1, span(s, x0, x1), [h.y0, h.y1], -1, paint);
      }
      b.rect(1, h.y1, [h.z0, h.z1], span(s, IN, W), -1, jamb);
      // Sill flush with the car floor and platform; the dark groove is the leaves' guide channel.
      for (const [x0, x1, paint] of [[LEAF.out, W, alu], [LEAF.in, LEAF.out, groove], [IN, LEAF.in, alu]] as const) b.rect(1, FLOOR, [h.z0, h.z1], span(s, x0, x1), 1, paint);
    }
  }
  return b.geometry();
}

/** Unlit interior with its lighting baked into vertex colours: warm neutral walls, coved ceiling with two light
 * lines, floor with door-zone bands, longitudinal seats, draft screens, stanchions, grab rails, racks and straps.
 * Nothing stands in a doorway's clear width. */
export function trainInterior(doorZ: readonly number[]) {
  const b = new Builder(), { doors, windows } = trainOpenings(doorZ);
  const wallC = rgb("#ded6c7");
  const wall = (p: V): Rgb => { const k = 0.6 + 0.36 * clamp((p[1] - FLOOR) / (WALL_TOP - FLOOR)); return [wallC[0] * k, wallC[1] * k, wallC[2] * k]; };
  const ceil = (p: V): Rgb => { const k = 0.74 + 0.22 * Math.exp(-(((Math.abs(p[0]) - 0.62) / 0.3) ** 2)); return [wallC[0] * k, wallC[1] * k, wallC[2] * k]; };
  const lamp = rgb("#fff3de"), lampSide = rgb("#e9dfcc", 0.9), floorC = rgb("#8f877b", 0.62), doorZone = rgb("#b8ae95", 0.66);
  const seat = rgb("#5e6673"), seatFront = rgb("#5e6673", 0.72), kick = rgb("#4a4641", 0.7), screen = rgb("#e6e2da", 0.8);
  const metal = rgb("#d4d6d8", 0.9), rack = rgb("#b6b8ba", 0.8), strap = rgb("#c9c6bd", 0.8), handle = rgb("#efebe0", 0.92);
  const darkWin = rgb("#1b1d20"), gangway = rgb("#ded6c7", 0.62);
  const bays = seatBays(doorZ);
  for (const s of [-1, 1]) {
    const fx = s > 0 ? "x" : "X";
    b.wall(s * IN, -s, [FLOOR, WALL_TOP], [-BULK, BULK], [...doors, ...windows], wall);
    b.poly([[s * IN, WALL_TOP, -BULK], [s * IN, WALL_TOP, BULK], [s * COVE, CEIL, BULK], [s * COVE, CEIL, -BULK]], [-s * (CEIL - WALL_TOP), -(IN - COVE), 0], ceil);
    const [lx0, lx1] = span(s, 0.55, 0.69);
    b.box([lx0, 2.19, -(BULK - 0.4)], [lx1, CEIL, BULK - 0.4], lampSide, "xXzZ");
    b.rect(1, 2.19, [-(BULK - 0.4), BULK - 0.4], span(s, 0.55, 0.69), -1, lamp);
    for (const [za, zb] of bays) {
      const [cx0, cx1] = span(s, IN - 0.46, IN), [bx0, bx1] = span(s, IN - 0.09, IN);
      b.box([cx0, FLOOR + 0.33, za], [cx1, FLOOR + 0.43, zb], seat, "Y");
      b.box([cx0, FLOOR + 0.33, za], [cx1, FLOOR + 0.43, zb], seatFront, fx + "zZ");
      b.rect(0, s * (IN - 0.4), [FLOOR + 0.04, FLOOR + 0.33], [za + 0.04, zb - 0.04], -s, kick);
      b.box([bx0, FLOOR + 0.43, za], [bx1, FLOOR + 0.81, zb], seatFront, fx + "YzZ");
      const [rx0, rx1] = span(s, 0.77, 0.8), [kx0, kx1] = span(s, 0.86, IN);
      b.box([rx0, 1.96, za], [rx1, 1.99, zb], metal, "xXyY");
      b.box([kx0, 2.02, za], [kx1, 2.035, zb], rack, fx + "yY");
      const n = Math.max(1, Math.floor((zb - za - 0.2) / 0.5) + 1), step = (zb - za) / n;
      for (let i = 0; i < n; i++) {
        const zc = za + step * (i + 0.5), [sx0, sx1] = span(s, 0.775, 0.795), [hx0, hx1] = span(s, 0.74, 0.83);
        b.box([sx0, 1.75, zc - 0.01], [sx1, 1.96, zc + 0.01], strap, "xXzZ");
        b.box([hx0, 1.67, zc - 0.012], [hx1, 1.75, zc + 0.012], handle, "xXyzZ");
      }
    }
    for (const dz of doorZ) for (const d of [-1, 1]) {
      const z = dz + d * (DOOR.w / 2 + 0.06), [px0, px1] = span(s, IN - 0.45, IN), [tx0, tx1] = span(s, IN - 0.48, IN - 0.45);
      b.box([px0, FLOOR + 0.08, z - 0.015], [px1, FLOOR + 1.0, z + 0.015], screen, "YzZ"); // the stanchion is its front edge
      b.box([tx0, FLOOR, z - 0.015], [tx1, CEIL, z + 0.015], metal, "xXzZ");
    }
  }
  b.rect(1, CEIL, [-BULK, BULK], [-COVE, -0.69], -1, ceil);
  b.rect(1, CEIL, [-BULK, BULK], [-0.69, -0.55], -1, ceil);
  b.rect(1, CEIL, [-BULK, BULK], [-0.55, 0.55], -1, ceil);
  b.rect(1, CEIL, [-BULK, BULK], [0.55, 0.69], -1, ceil);
  b.rect(1, CEIL, [-BULK, BULK], [0.69, COVE], -1, ceil);
  // Floor: door-zone bands inside each doorway, plain elsewhere.
  const zb = uniq([-BULK, BULK, ...doors.flatMap((h) => [h.z0, h.z1])]), xb = [-IN, -(IN - 0.3), IN - 0.3, IN];
  for (let i = 0; i + 1 < zb.length; i++) for (let j = 0; j + 1 < xb.length; j++) {
    const zm = (zb[i]! + zb[i + 1]!) / 2, inDoor = j !== 1 && doors.some((h) => zm > h.z0 && zm < h.z1);
    b.rect(1, FLOOR, [zb[i]!, zb[i + 1]!], [xb[j]!, xb[j + 1]!], 1, inDoor ? doorZone : floorC);
  }
  // End bulkheads with a closed gangway door (dark window into the next car).
  for (const f of [-1, 1]) {
    const z = f * BULK;
    b.rect(2, z, [-IN, -0.42], [FLOOR, CEIL], -f, wall);
    b.rect(2, z, [0.42, IN], [FLOOR, CEIL], -f, wall);
    for (const [y0, y1, paint] of [[FLOOR, 1.15, gangway], [1.15, 1.85, darkWin], [1.85, 2.05, gangway], [2.05, CEIL, wall]] as const) b.rect(2, z, [-0.42, 0.42], [y0, y1], -f, paint);
  }
  return b.geometry();
}

export interface LeafSet {
  geometry: THREE.BufferGeometry;
  /** Closed z of every vertex and its z travel at full opening (0 on the tunnel side, which never opens). */
  baseZ: Float32Array;
  slide: Float32Array;
  open: number;
}
export type LeafRange = { door: number; side: number; dir: number; start: number; count: number };

/** Two leaves per door on both sides; the platform side (car-local x sign) slides into the pockets. Each leaf has a
 * real window opening with rubber reveals and a rubber nose. geometry.userData.leaves lists vertex ranges. */
export function trainLeaves(doorZ: readonly number[], platformSide: number): LeafSet {
  const b = new Builder(), leaves: LeafRange[] = [];
  const steel: Rgb = [1, 1, 1], inner: Rgb = [0.9, 0.9, 0.9], rubber = rgb("#141518");
  const [w0, w1, h0, h1] = LEAF.win, u0 = LEAF.gap, u1 = LEAF.gap + LEAF.w;
  for (const dz of doorZ) for (const s of [-1, 1]) for (const d of [-1, 1]) {
    const start = b.pos.length / 3, Z = (a: number, c: number) => span(d, a, c).map((v) => dz + v) as [number, number], X = span(s, LEAF.in, LEAF.out);
    for (const [x, f, paint] of [[s * LEAF.out, s, steel], [s * LEAF.in, -s, inner]] as const) {
      b.rect(0, x, [LEAF.bottom, h0], Z(u0, u1), f, paint);
      b.rect(0, x, [h1, LEAF.top], Z(u0, u1), f, paint);
      b.rect(0, x, [h0, h1], Z(u0, w0), f, paint);
      b.rect(0, x, [h0, h1], Z(w1, u1), f, paint);
    }
    b.rect(1, h0, Z(w0, w1), X, 1, rubber);
    b.rect(1, h1, Z(w0, w1), X, -1, rubber);
    b.rect(2, dz + d * w0, X, [h0, h1], d, rubber);
    b.rect(2, dz + d * w1, X, [h0, h1], -d, rubber);
    b.rect(2, dz + d * u0, X, [LEAF.bottom, LEAF.top], -d, rubber);
    leaves.push({ door: dz, side: s, dir: d, start, count: b.pos.length / 3 - start });
  }
  const geometry = b.geometry();
  geometry.userData.leaves = leaves;
  const position = geometry.getAttribute("position") as THREE.BufferAttribute;
  position.setUsage(THREE.DynamicDrawUsage);
  const baseZ = new Float32Array(position.count), slide = new Float32Array(position.count);
  for (const l of leaves) for (let v = l.start; v < l.start + l.count; v++) {
    baseZ[v] = position.getZ(v);
    slide[v] = l.side === platformSide ? l.dir * DOOR.travel : 0;
  }
  // Bounds cover both end states exactly as setLeafOpen stores them (float32), so they never need recomputing while
  // the doors move: x and y are fixed and the squared distance to c is convex in z, so every intermediate frame lies inside too. The
  // sphere is the tight one around the box centre, widened 1 ppm so sqrt(r^2)^2 rounding can't drop the extreme vertex.
  const box = geometry.boundingBox!.makeEmpty(), c = new THREE.Vector3(), p = new THREE.Vector3();
  const end = (v: number, open: number) => p.set(position.getX(v), position.getY(v), Math.fround(baseZ[v]! + slide[v]! * open));
  for (const open of [0, 1]) for (let v = 0; v < position.count; v++) box.expandByPoint(end(v, open));
  box.getCenter(c);
  let r2 = 0;
  for (const open of [0, 1]) for (let v = 0; v < position.count; v++) r2 = Math.max(r2, c.distanceToSquared(end(v, open)));
  geometry.boundingSphere!.set(c, Math.sqrt(r2) * (1 + 1e-6));
  return { geometry, baseZ, slide, open: 0 };
}

/** Writes the leaves for an opening fraction in [0, 1]; uploads only when it changed. */
export function setLeafOpen(set: LeafSet, open: number) {
  if (set.open === open) return;
  set.open = open;
  const position = set.geometry.getAttribute("position") as THREE.BufferAttribute, a = position.array as Float32Array;
  for (let v = 0; v < set.baseZ.length; v++) a[v * 3 + 2] = set.baseZ[v]! + set.slide[v]! * open; // = trainLeaves' fround
  position.needsUpdate = true;
}
