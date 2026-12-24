// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
/**
 * Illustrative parking interior for the Seibu Ikebukuro parking floors (2026-12-23 JST).
 *
 * The published guide confirms only that B2 and 3F–6F are parking. The room size, bays, cars, colours, services and
 * openings here are authored, in local metres with no site coordinates. Nothing marks a stall, route or entrance.
 *
 * Light is baked: room surfaces are unlit materials whose colours come from the lamp and daylight sum in `light`,
 * and the floor carries a light map with car, column and wall contact shade. Cars and metalwork use the host's lights
 * plus a small traced environment. The floor sheen is a second copy of the room drawn upside down below a floor whose
 * opacity falls at grazing angles, so the group's bounds reach below y = 0.
 *
 * All textures are DataTextures (no canvas). The caller disposes geometries, materials, `map`, `lightMap` and `envMap`.
 */
import * as THREE from "three";
import { toCreasedNormals } from "three/examples/jsm/utils/BufferGeometryUtils.js";

type V3 = [number, number, number];
type P2 = [number, number];
type Level = "B2" | "3F" | "4F" | "5F" | "6F";
type CarKind = "k" | "h" | "t" | "w";
type Tint = V3 | ((x: number, y: number, z: number) => V3);

/** Growing vertex lists; `k` is 1 where baked light applies and 0 for surfaces that glow by themselves. */
interface Batch { p: number[]; n: number[]; c: number[]; k: number[]; i: number[] }

interface Look {
  seed: number;
  accent: number;
  aisle: number;
  stall: number;
  wall: number;
  lamp: V3;
  ambient: number;
  direct: number;
  /** Sides open to daylight above a parapet: -1 left, 1 right. */
  open: readonly number[];
  sky: V3;
  day: number;
  /** Floor reflectance looking down and at a grazing angle. */
  sheen: P2;
  wear: number;
  /** Stalls from the near end to the far end; "." is empty. */
  right: string;
  left: string;
  paints: readonly number[];
}

const LOOKS: Record<Level, Look> = {
  B2: {
    seed: 11, accent: 0x24476b, aisle: 0x76877f, stall: 0x8b8e8a, wall: 0xdedbd0, lamp: [1.0, 0.985, 0.9], ambient: 0.17, direct: 0.7,
    open: [], sky: [0, 0, 0], day: 0, sheen: [0.05, 0.62], wear: 0.7, right: "h...hk.tw.k.", left: "k.t.w.k.h..t",
    paints: [0xb3261e, 0xe9e7df, 0x7f97a3, 0x23282d, 0xd8cdb4, 0x41627e],
  },
  "3F": {
    seed: 23, accent: 0xb9552b, aisle: 0x9b9a93, stall: 0xa5a39b, wall: 0xc2beb3, lamp: [1.0, 0.98, 0.93], ambient: 0.23, direct: 0.5,
    open: [-1], sky: [0.93, 0.98, 1.06], day: 3.0, sheen: [0.02, 0.3], wear: 1.0, right: "k...tw.h.kk.", left: ".h..k.w..t.h",
    paints: [0xe8e3d3, 0x6d8f86, 0xf0efea, 0x53585c, 0xc58b3a, 0x2c3f5c],
  },
  "4F": {
    seed: 37, accent: 0x3e7355, aisle: 0x8d9791, stall: 0xa3a49d, wall: 0xcbc9bf, lamp: [0.97, 1.0, 0.96], ambient: 0.24, direct: 0.48,
    open: [1], sky: [0.97, 1.0, 1.03], day: 3.2, sheen: [0.03, 0.4], wear: 0.8, right: ".w..wh..k.t.", left: "t.k.h..wk..h",
    paints: [0x35506e, 0xeceae2, 0xa9b0b2, 0x8c2f2b, 0xb7c4a1, 0x2b2e30],
  },
  "5F": {
    seed: 53, accent: 0x2f78a0, aisle: 0xa3a39f, stall: 0xaeaca5, wall: 0xc9c6bd, lamp: [0.96, 0.99, 1.0], ambient: 0.27, direct: 0.42,
    open: [-1], sky: [0.9, 0.98, 1.1], day: 4.0, sheen: [0.02, 0.25], wear: 1.25, right: "t...k..hk..w", left: "..w.h.k...k.",
    paints: [0x8fb8c6, 0xefeee9, 0x2d3134, 0xd6c79f, 0x9c9fa1, 0x6a2f3b],
  },
  "6F": {
    seed: 71, accent: 0x7a4a6b, aisle: 0xaaa69c, stall: 0xb4b0a6, wall: 0xd0ccc1, lamp: [1.0, 0.97, 0.9], ambient: 0.28, direct: 0.36,
    open: [-1, 1], sky: [1.08, 1.0, 0.9], day: 3.3, sheen: [0.03, 0.34], wear: 1.1, right: "....hk....h.", left: "k....t..w...",
    paints: [0xf1eee4, 0x3f6d5e, 0xb8bcbd, 0x3a3d42, 0xc9a04a, 0x54708a],
  },
};

/** Room half width, slab height, near and far walls. */
const HX = 8.4, CEIL = 3.1, Z0 = 8.9, Z1 = -25.7, LEN = Z0 - Z1;
const BAY = 8.4, COL_X = 3.6, COL_Z = [8.4, 0, -8.4, -16.8, -25.2] as const;
const BEAM_Y = 2.65, SILL = 1.05, LINTEL = 2.5;
/** World sizes covered by one repeat of the floor and wall textures. */
const FLOOR_TILE = 2.8, WALL_TILE = 1.8;
const LIGHT_MAX = 1.6;
/** Cars reverse in: rear axle distance from the room's centre line, just ahead of the wheel stops. */
const REAR_AXLE = 6.75;

const clamp = (v: number, a = 0, b = 1): number => Math.min(b, Math.max(a, v));
const smooth = (a: number, b: number, v: number): number => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
const hex = (h: number): V3 => { const c = new THREE.Color(h); return [c.r, c.g, c.b]; };
const scale = (c: V3, k: number): V3 => [c[0] * k, c[1] * k, c[2] * k];
const newBatch = (): Batch => ({ p: [], n: [], c: [], k: [], i: [] });

const hash = (x: number, y: number, seed: number): number => {
  let h = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(seed | 0, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
/** Value noise that repeats every `per` cells. */
const noise = (x: number, y: number, per: number, seed: number): number => {
  const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  const w = (n: number): number => ((n % per) + per) % per;
  return mix(mix(hash(w(xi), w(yi), seed), hash(w(xi + 1), w(yi), seed), u), mix(hash(w(xi), w(yi + 1), seed), hash(w(xi + 1), w(yi + 1), seed), u), v);
};

// ---- batch primitives -------------------------------------------------------------------------------------------

function vert(b: Batch, p: V3, n: V3, c: V3, k: number): number {
  b.p.push(p[0], p[1], p[2]); b.n.push(n[0], n[1], n[2]); b.c.push(c[0], c[1], c[2]); b.k.push(k);
  return b.k.length - 1;
}

/** A flat patch from `o` spanned by `du` and `dv`, facing `du` × `dv`, divided for baked light. */
function quad(b: Batch, o: V3, du: V3, dv: V3, col: Tint, nu = 1, nv = 1, k = 1): void {
  const n = new THREE.Vector3(...du).cross(new THREE.Vector3(...dv)).normalize();
  const nn: V3 = [n.x, n.y, n.z], base = b.k.length;
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
    const s = i / nu, t = j / nv;
    const p: V3 = [o[0] + du[0] * s + dv[0] * t, o[1] + du[1] * s + dv[1] * t, o[2] + du[2] * s + dv[2] * t];
    vert(b, p, nn, typeof col === "function" ? col(...p) : col, k);
  }
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
    const a = base + j * (nu + 1) + i, d = a + nu + 1;
    b.i.push(a, a + 1, d + 1, a, d + 1, d);
  }
}

/** Axis-aligned box about its centre. Long sides split every `seg` metres. */
function box(b: Batch, cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, col: Tint, seg = 50, k = 1): void {
  const x0 = cx - sx / 2, x1 = cx + sx / 2, y0 = cy - sy / 2, y1 = cy + sy / 2, z0 = cz - sz / 2, z1 = cz + sz / 2;
  const nx = Math.ceil(sx / seg), ny = Math.ceil(sy / seg), nz = Math.ceil(sz / seg);
  quad(b, [x1, y0, z1], [0, 0, -sz], [0, sy, 0], col, nz, ny, k);
  quad(b, [x0, y0, z0], [0, 0, sz], [0, sy, 0], col, nz, ny, k);
  quad(b, [x0, y1, z1], [sx, 0, 0], [0, 0, -sz], col, nx, nz, k);
  quad(b, [x0, y0, z0], [sx, 0, 0], [0, 0, sz], col, nx, nz, k);
  quad(b, [x0, y0, z1], [sx, 0, 0], [0, sy, 0], col, nx, ny, k);
  quad(b, [x1, y0, z0], [-sx, 0, 0], [0, sy, 0], col, nx, ny, k);
}

/** An open tube between two points. */
function pipe(b: Batch, from: V3, to: V3, r: number, col: V3, sides: number, along = 1, k = 1): void {
  const a = new THREE.Vector3(...from), d = new THREE.Vector3(...to).sub(a), len = d.length();
  d.divideScalar(len);
  const e = new THREE.Vector3().crossVectors(d, Math.abs(d.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0)).normalize();
  const f = new THREE.Vector3().crossVectors(d, e), base = b.k.length;
  for (let j = 0; j <= along; j++) for (let i = 0; i <= sides; i++) {
    const q = (i / sides) * Math.PI * 2, c = Math.cos(q), s = Math.sin(q), t = (len * j) / along;
    const n: V3 = [e.x * c + f.x * s, e.y * c + f.y * s, e.z * c + f.z * s];
    vert(b, [a.x + d.x * t + n[0] * r, a.y + d.y * t + n[1] * r, a.z + d.z * t + n[2] * r], n, col, k);
  }
  for (let j = 0; j < along; j++) for (let i = 0; i < sides; i++) {
    const v = base + j * (sides + 1) + i, w = v + sides + 1;
    b.i.push(v, v + 1, w + 1, v, w + 1, w);
  }
}

/** A mitred stroke along a 2D path; `at` lifts it into the room so that its two axes make a frame facing `n`. */
function stroke(b: Batch, path: readonly P2[], half: number, at: (u: number, v: number) => V3, n: V3, col: (step: number) => V3): void {
  const base = b.k.length, last = path.length - 1;
  const dir = (i: number): P2 => {
    const p = path[i]!, q = path[i + 1]!, l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
    return [(q[0] - p[0]) / l, (q[1] - p[1]) / l];
  };
  path.forEach((p, i) => {
    const d0 = dir(Math.max(0, i - 1)), d1 = dir(Math.min(last - 1, i));
    let mx = -(d0[1] + d1[1]), my = d0[0] + d1[0];
    const l = Math.hypot(mx, my) || 1;
    mx /= l; my /= l;
    const w = half / Math.max(0.5, mx * -d1[1] + my * d1[0]), c = col(i);
    vert(b, at(p[0] - mx * w, p[1] - my * w), n, c, 1);
    vert(b, at(p[0] + mx * w, p[1] + my * w), n, c, 1);
  });
  for (let i = 0; i < last; i++) { const a = base + i * 2; b.i.push(a, a + 2, a + 3, a, a + 3, a + 1); }
}

const arc = (cx: number, cy: number, rx: number, ry: number, from: number, to: number, steps = 14): P2[] =>
  Array.from({ length: steps + 1 }, (_, i): P2 => {
    const a = (mix(from, to, i / steps) * Math.PI) / 180;
    return [cx + Math.cos(a) * rx, cy + Math.sin(a) * ry];
  });

/** Original stroke numerals, one unit high and 0.54 wide. */
const GLYPHS: Record<string, readonly P2[][]> = {
  B: [
    [[0.075, 0], [0.075, 1]],
    [[0.075, 0.925], ...arc(0.27, 0.7275, 0.185, 0.1975, 90, -90), [0.075, 0.53]],
    [[0.075, 0.53], ...arc(0.26, 0.3025, 0.205, 0.2275, 90, -90), [0.075, 0.075]],
  ],
  "2": [[...arc(0.27, 0.72, 0.195, 0.205, 165, -35), [0.1, 0.075], [0.5, 0.075]]],
  "3": [[...arc(0.265, 0.725, 0.19, 0.2, 150, -90), [0.19, 0.525]], [[0.19, 0.525], ...arc(0.265, 0.3, 0.2, 0.225, 90, -150)]],
  "4": [[[0.36, 0.96], [0.075, 0.28], [0.53, 0.28]], [[0.385, 0], [0.385, 1]]],
  "5": [[[0.47, 0.925], [0.12, 0.925], [0.1, 0.5], ...arc(0.265, 0.325, 0.2, 0.25, 125, -150)]],
  "6": [arc(0.27, 0.31, 0.195, 0.235, 0, 360, 22), [[0.44, 0.9], [0.27, 0.87], [0.145, 0.68], [0.08, 0.42], [0.075, 0.31]]],
  F: [[[0.075, 0], [0.075, 0.925], [0.5, 0.925]], [[0.075, 0.5], [0.43, 0.5]]],
};

// ---- cars -------------------------------------------------------------------------------------------------------

interface CarSpec {
  length: number; width: number;
  /** Height of the bonnet, windscreen and roof line along the car, front to rear. */
  top: readonly P2[];
  belt: readonly P2[];
  cowl: number; header: number;
  pillars: readonly P2[];
  /** How far the tailgate leans forward over the glass. */
  lean: number;
  axles: P2;
  doors: readonly number[];
  kei: boolean;
}

/** Generic small-car proportions; no make or model. */
const CARS: Record<CarKind, CarSpec> = {
  k: {
    length: 3.395, width: 1.475, top: [[0, 0.8], [0.12, 0.89], [0.62, 1.0], [1.22, 1.66], [1.7, 1.77], [2.6, 1.78], [3.2, 1.745], [3.395, 1.66]],
    belt: [[0, 0.95], [0.8, 0.97], [3.395, 1.02]], cowl: 0.62, header: 1.24, pillars: [[1.7, 1.82], [2.7, 2.79]], lean: 0.06, axles: [0.52, 3.02], doors: [0.94, 1.76, 2.62], kei: true,
  },
  h: {
    length: 3.95, width: 1.695, top: [[0, 0.68], [0.15, 0.78], [1.0, 0.97], [1.85, 1.42], [2.35, 1.5], [3.0, 1.49], [3.6, 1.42], [3.95, 1.33]],
    belt: [[0, 0.9], [1.2, 0.93], [3.95, 1.03]], cowl: 1.0, header: 1.87, pillars: [[2.2, 2.31], [3.05, 3.2]], lean: 0.42, axles: [0.76, 3.32], doors: [1.24, 2.25, 3.02], kei: false,
  },
  t: {
    length: 3.7, width: 1.67, top: [[0, 0.79], [0.14, 0.89], [0.78, 1.03], [1.42, 1.62], [1.9, 1.73], [2.8, 1.735], [3.5, 1.69], [3.7, 1.6]],
    belt: [[0, 0.96], [0.9, 0.98], [3.7, 1.04]], cowl: 0.78, header: 1.44, pillars: [[1.95, 2.07], [2.9, 3.0]], lean: 0.12, axles: [0.66, 3.14], doors: [1.1, 2.01, 2.78], kei: false,
  },
  w: {
    length: 4.15, width: 1.695, top: [[0, 0.74], [0.16, 0.86], [1.08, 1.02], [1.95, 1.49], [2.5, 1.56], [3.4, 1.54], [3.95, 1.46], [4.15, 1.38]],
    belt: [[0, 0.94], [1.2, 0.97], [4.15, 1.08]], cowl: 1.08, header: 1.97, pillars: [[2.32, 2.43], [3.22, 3.38]], lean: 0.36, axles: [0.8, 3.42], doors: [1.32, 2.37, 3.12], kei: false,
  },
};

/** Monotone cubic through sorted points. */
function curve(pts: readonly P2[], x: number): number {
  let i = 0;
  while (i < pts.length - 2 && x > pts[i + 1]![0]) i++;
  const sec = (k: number): number => (pts[k + 1]![1] - pts[k]![1]) / (pts[k + 1]![0] - pts[k]![0]);
  const slope = (k: number): number => {
    if (k === 0) return sec(0);
    if (k === pts.length - 1) return sec(k - 1);
    const a = sec(k - 1), c = sec(k);
    return a * c <= 0 ? 0 : (2 * a * c) / (a + c);
  };
  const [x0, y0] = pts[i]!, [x1, y1] = pts[i + 1]!, h = x1 - x0, t = clamp((x - x0) / h);
  const t2 = t * t, t3 = t2 * t;
  return y0 * (2 * t3 - 3 * t2 + 1) + slope(i) * h * (t3 - 2 * t2 + t) + y1 * (3 * t2 - 2 * t3) + slope(i + 1) * h * (t3 - t2);
}

/** Paint is stored white and tinted per car; the other parts keep their own colours. */
interface CarParts { paint: Batch; glass: Batch; dark: Batch; bright: Batch }
const WHEEL_R = 0.29, ARCH_R = 0.335, ROWS = 12;

/** One car, front at x = 0 facing -X, centred on z = 0, wheels on y = 0. */
function carParts(spec: CarSpec, low: boolean): CarParts {
  const { length: L, axles } = spec, out: CarParts = { paint: newBatch(), glass: newBatch(), dark: newBatch(), bright: newBatch() };
  const white: V3 = [1, 1, 1], black: V3 = [0.012, 0.012, 0.013], tint: V3 = [0.02, 0.028, 0.03];

  /** Half section at `s`: rows 0–5 door side, 5–8 window, 8–12 roof or bonnet to the centre line. */
  const ring = (s: number): V3[] => {
    const T = curve(spec.top, s), belt = Math.min(curve(spec.belt, s), T - 0.02), g = T - belt, gf = Math.min(1, g / 0.3);
    const end = Math.min(s, L - s), q = 1 - clamp(end / 0.24);
    const hw = spec.width / 2 - 0.19 * (1 - Math.sqrt(1 - q * q)) - 0.045 * (1 - clamp(s / 0.9)) ** 2;
    let yb = 0.2;
    for (const a of axles) { const d = Math.abs(s - a); if (d < ARCH_R) yb = Math.max(yb, WHEEL_R + Math.sqrt(ARCH_R * ARCH_R - d * d)); }
    const rail = hw * (0.955 - 0.2 * Math.max(0, g - 0.05));
    const side = (y: number): number => hw * (1 - 0.05 * clamp((0.62 - y) / 0.42) ** 2);
    const rows: P2[] = [0, 0.25, 0.5, 0.72, 0.9].map((f): P2 => { const y = mix(yb, belt, f); return [y, side(y) * (f === 0.9 ? 0.992 : 1)]; });
    rows.push([belt, hw * 0.972], [belt + 0.024 * gf, hw * 0.955], [mix(belt, T - 0.075 * gf, 0.52), mix(hw * 0.955, rail, 0.42)], [T - 0.075 * gf - 0.004, rail]);
    rows.push([T - 0.024 * gf - 0.003, rail - 0.065], [T - 0.006 * gf - 0.001, rail * 0.62], [T + 0.004, rail * 0.31], [T + 0.007, 0]);
    const wr = smooth(L - 1.1, L, s), wf = 1 - smooth(0, 0.5, s);
    return rows.map(([y, z]): V3 => [
      s - spec.lean * wr * Math.max(0, (y - belt) / 0.55) + wf * (0.07 * clamp((y - 0.5) / 0.35) ** 2 + 0.05 * clamp((0.4 - y) / 0.2)), y, z,
    ]);
  };

  const keys: number[] = [0, L, spec.cowl - 0.07, spec.cowl, spec.header, ...spec.pillars.flat()];
  for (const c of low ? [0.03, 0.12, 0.24] : [0.01, 0.035, 0.08, 0.15, 0.24]) keys.push(c, L - c);
  for (const a of axles) for (const c of low ? [-1, -0.8, 0, 0.8, 1] : [-1.002, -0.985, -0.88, -0.65, -0.33, 0, 0.33, 0.65, 0.88, 0.985, 1.002]) keys.push(a + c * ARCH_R);
  for (let i = 1, n = low ? 7 : 11; i < n; i++) keys.push((L * i) / n);
  const stations = keys.filter((s) => s >= 0 && s <= L).sort((a, b) => a - b).filter((s, i, all) => i === 0 || s - all[i - 1]! > 0.004);
  const rings = stations.map(ring);

  // The shell goes in as one triangle soup so that normals run across paint and glass, then splits by part.
  const soup: number[] = [], part: ("paint" | "glass" | "dark")[] = [];
  const face = (a: V3, b: V3, c: V3, d: V3, flip: boolean, to: "paint" | "glass" | "dark"): void => {
    soup.push(...(flip ? [...a, ...c, ...b, ...a, ...d, ...c] : [...a, ...b, ...c, ...a, ...c, ...d]));
    part.push(to, to);
  };
  const flipZ = (p: V3): V3 => [p[0], p[1], -p[2]];
  for (let i = 0; i < stations.length - 1; i++) {
    const s = (stations[i]! + stations[i + 1]!) / 2, r0 = rings[i]!, r1 = rings[i + 1]!, g = curve(spec.top, s) - curve(spec.belt, s);
    const pillar = spec.pillars.some(([a, b]) => s > a && s < b);
    for (let j = 0; j < ROWS; j++) {
      let to: "paint" | "glass" | "dark" = "paint";
      if (j === 5 && g > 0.12) to = "dark";
      if ((j === 6 || j === 7) && g > 0.1 && s < L - 0.3) to = pillar ? "dark" : "glass";
      if (j >= 9 && s > spec.cowl && s < spec.header) to = "glass";
      if (j >= 9 && s > spec.cowl - 0.07 && s < spec.cowl) to = "dark";
      const q: [V3, V3, V3, V3] = [r0[j]!, r1[j]!, r1[j + 1]!, r0[j + 1]!];
      face(...q, false, to);
      face(flipZ(q[0]), flipZ(q[1]), flipZ(q[2]), flipZ(q[3]), true, to);
    }
  }
  const nose = rings[0]!, tail = rings[rings.length - 1]!, across = low ? 6 : 12;
  const cap = (r: V3[], j: number, t: number, front: boolean): V3 => {
    const p = r[j]!;
    return [p[0] + (front ? -0.1 : 0.05) * (1 - t * t), p[1], p[2] * t];
  };
  for (const front of [true, false]) for (let j = 0; j < ROWS; j++) for (let i = 0; i < across; i++) {
    const r = front ? nose : tail, t0 = (i / across) * 2 - 1, t1 = ((i + 1) / across) * 2 - 1;
    const to = !front && (j === 6 || j === 7) && Math.abs(t0 + t1) < 1.72 ? "glass" : !front && j === 5 ? "dark" : "paint";
    face(cap(r, j, t0, front), cap(r, j, t1, front), cap(r, j + 1, t1, front), cap(r, j + 1, t0, front), !front, to);
  }
  const shell = toCreasedNormals(new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute(soup, 3)), 0.6);
  const sp = shell.getAttribute("position"), sn = shell.getAttribute("normal");
  part.forEach((to, f) => {
    const b = out[to], col = to === "paint" ? white : to === "glass" ? tint : black;
    for (let v = f * 3; v < f * 3 + 3; v++) b.i.push(vert(b, [sp.getX(v), sp.getY(v), sp.getZ(v)], [sn.getX(v), sn.getY(v), sn.getZ(v)], col, 1));
  });

  // Lamps, grille, intakes and plates follow the curved nose and tail.
  const onCap = (front: boolean, y: number, t: number, off: number): V3 => {
    const r = front ? nose : tail;
    let j = 0;
    while (j < 7 && y > r[j + 1]![1]) j++;
    const a = r[j]!, b = r[j + 1]!, f = clamp((y - a[1]) / (b[1] - a[1] || 1));
    return [mix(a[0], b[0], f) + (front ? -0.1 : 0.05) * (1 - t * t) + (front ? -off : off), y, mix(a[2], b[2], f) * t];
  };
  const patch = (b: Batch, front: boolean, t0: number, t1: number, y0: number, y1: number, off: number, col: V3, k = 1, slant = 0): void => {
    const nt = Math.max(1, Math.ceil(Math.abs(t1 - t0) * (low ? 4 : 9))), base = b.k.length;
    for (let j = 0; j <= 2; j++) for (let i = 0; i <= nt; i++) {
      const t = mix(t0, t1, i / nt);
      vert(b, onCap(front, mix(y0, y1, j / 2) + slant * Math.abs(t), t, off), [front ? -0.93 : 0.93, 0.1, t * 0.35], col, k);
    }
    for (let j = 0; j < 2; j++) for (let i = 0; i < nt; i++) {
      const a = base + j * (nt + 1) + i, d = a + nt + 1;
      if (front === t1 > t0) b.i.push(a, a + 1, d + 1, a, d + 1, d); else b.i.push(a, d + 1, a + 1, a, d, d + 1);
    }
  };
  const lead = nose[5]![1], waist = tail[5]![1];
  patch(out.dark, true, -0.52, 0.52, lead - 0.15, lead - 0.075, 0.005, black);
  patch(out.dark, true, -0.72, 0.72, 0.25, 0.35, 0.006, black);
  patch(out.bright, true, -0.5, 0.5, lead - 0.117, lead - 0.108, 0.01, [0.55, 0.56, 0.57]);
  for (const s of [-1, 1]) {
    patch(out.dark, true, s * 0.54, s * 0.99, lead - 0.205, lead - 0.045, 0.004, [0.03, 0.032, 0.035]);
    patch(out.bright, true, s * 0.57, s * 0.97, lead - 0.19, lead - 0.06, 0.008, [0.42, 0.46, 0.49]);
    patch(out.bright, true, s * 0.62, s * 0.92, lead - 0.082, lead - 0.07, 0.012, [0.95, 0.97, 1]);
    patch(out.dark, true, s * 0.68, s * 0.8, lead - 0.165, lead - 0.1, 0.011, [0.06, 0.065, 0.075]);
    patch(out.bright, true, s * 0.78, s * 0.9, 0.29, 0.325, 0.01, [0.6, 0.62, 0.62]);
    patch(out.bright, false, s * 0.8, s * 0.99, waist - 0.27, waist - 0.02, 0.006, [0.3, 0.012, 0.01]);
    patch(out.bright, false, s * 0.82, s * 0.97, waist - 0.12, waist - 0.09, 0.01, [0.75, 0.72, 0.68]);
  }
  // Blank plates: kei cars carry yellow, the rest white.
  const plate: V3 = spec.kei ? [0.68, 0.46, 0.035] : [0.72, 0.73, 0.7];
  box(out.bright, onCap(true, 0.44, 0, 0.014)[0], 0.44, 0, 0.014, 0.165, 0.33, plate);
  box(out.bright, onCap(false, 0.6, 0, 0.014)[0], 0.6, 0, 0.014, 0.165, 0.33, plate);

  // Underbody, door gaps, handles, mirrors.
  box(out.dark, L / 2, 0.44, 0, L - 0.36, 0.5, spec.width * 0.68, black);
  for (const z of [-1, 1]) {
    for (const d of spec.doors) {
      const a = ring(d - 0.005), b = ring(d + 0.005);
      for (let j = 0; j < 5; j++) {
        const p = [a[j]!, b[j]!, b[j + 1]!, a[j + 1]!].map((q) => vert(out.dark, [q[0], q[1], z * (q[2] + 0.002)], [0, 0, z], black, 1)) as [number, number, number, number];
        if (z > 0) out.dark.i.push(p[0], p[1], p[2], p[0], p[2], p[3]); else out.dark.i.push(p[0], p[2], p[1], p[0], p[3], p[2]);
      }
    }
    for (const d of spec.doors.slice(1)) {
      const r = ring(d - 0.16)[4]!;
      box(out.dark, d - 0.16, r[1] - 0.03, z * (r[2] - 0.002), 0.17, 0.04, 0.012, [0.03, 0.03, 0.03]);
      box(out.paint, d - 0.16, r[1] - 0.026, z * (r[2] + 0.014), 0.15, 0.022, 0.016, white);
    }
    const m = ring(spec.cowl + 0.34)[5]!, ball = new THREE.SphereGeometry(1, low ? 7 : 10, low ? 5 : 6);
    const bp = ball.getAttribute("position"), start = out.paint.k.length;
    for (let v = 0; v < bp.count; v++) {
      const x = bp.getX(v), y = bp.getY(v), w = bp.getZ(v), n = new THREE.Vector3(x / 0.075, y / 0.07, w / 0.105).normalize();
      vert(out.paint, [m[0] + x * 0.075, m[1] + 0.105 + y * 0.07, z * (m[2] + 0.09) + w * 0.105], [n.x, n.y, n.z], white, 1);
    }
    for (const v of ball.getIndex()!.array) out.paint.i.push(start + v);
    box(out.dark, m[0], m[1] + 0.045, z * (m[2] + 0.03), 0.05, 0.03, 0.1, black);
  }

  // Wheels: tyre, dished rim and ten slim spokes.
  const segs = low ? 10 : 14, rubber: V3 = [0.018, 0.018, 0.019], alloy: V3 = spec.kei ? [0.42, 0.43, 0.44] : [0.5, 0.51, 0.53];
  const turned: [Batch, V3, P2, P2][] = [
    [out.dark, rubber, [WHEEL_R, -0.165], [WHEEL_R, -0.012]], [out.dark, rubber, [WHEEL_R, -0.012], [WHEEL_R - 0.014, 0]],
    [out.dark, rubber, [WHEEL_R - 0.014, 0], [0.205, 0.004]], [out.bright, alloy, [0.207, 0.006], [0.192, 0.004]],
    [out.dark, [0.03, 0.03, 0.032], [0.192, 0.004], [0.17, -0.05]], [out.dark, [0.035, 0.035, 0.037], [0.17, -0.05], [0, -0.05]],
    [out.bright, alloy, [0.042, 0.002], [0, 0.004]],
  ];
  for (const ax of axles) for (const z of [-1, 1]) {
    const hub = spec.width / 2 - 0.025;
    const put = (x: number, y: number, w: number): V3 => [ax + z * x, WHEEL_R + y, z * (hub + w)];
    for (const [b, col, p, q] of turned) {
      const nl = Math.hypot(q[0] - p[0], q[1] - p[1]), nr = (q[1] - p[1]) / nl, nw = (p[0] - q[0]) / nl, base = b.k.length;
      for (let i = 0; i <= segs; i++) {
        const a = (i / segs) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), n: V3 = [z * c * nr, s * nr, z * nw];
        vert(b, put(p[0] * c, p[0] * s, p[1]), n, col, 1); vert(b, put(q[0] * c, q[0] * s, q[1]), n, col, 1);
      }
      for (let i = 0; i < segs; i++) { const v = base + i * 2; b.i.push(v, v + 2, v + 3, v, v + 3, v + 1); }
    }
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2 + 0.17, c = Math.cos(a), s = Math.sin(a), n: V3 = [z * c * 0.15, s * 0.15, z * 0.98];
      const at = (r: number, h: number, w: number): number => vert(out.bright, put(r * c - h * s, r * s + h * c, w), n, alloy, 1);
      const v = at(0.035, -0.014, 0.001);
      at(0.196, -0.011, 0.003); at(0.196, 0.011, 0.003); at(0.035, 0.014, 0.001);
      out.bright.i.push(v, v + 1, v + 2, v, v + 2, v + 3);
    }
  }
  return out;
}

// ---- room -------------------------------------------------------------------------------------------------------

interface Parked { kind: CarKind; side: number; z: number; front: number; paint: V3; yaw: number }

/** Stall centres along the aisle: three 2.5 m stalls between column lines. */
const stallZ = (i: number): number => BAY - Math.floor(i / 3) * BAY - 1.7 - (i % 3) * 2.5;

export function seibuGarage(level: "B2" | "3F" | "4F" | "5F" | "6F", low: boolean): {
  group: THREE.Group;
  aisle: { eye: [number, number, number]; target: [number, number, number] };
  display: { eye: [number, number, number]; target: [number, number, number] };
} {
  const look = LOOKS[level], under = level === "B2", seed = look.seed;
  const accent = hex(look.accent), wall = hex(look.wall);
  const isOpen = (side: number): boolean => look.open.includes(side);

  const parked: Parked[] = [];
  for (const side of [1, -1]) [...(side > 0 ? look.right : look.left)].forEach((kind, i) => {
    if (kind === ".") return;
    const id = i * 2 + (side > 0 ? 0 : 1), spec = CARS[kind as CarKind];
    parked.push({
      kind: kind as CarKind, side, z: stallZ(i) + (hash(id, 1, seed) - 0.5) * 0.14, front: REAR_AXLE - spec.axles[1] + (hash(id, 2, seed) - 0.5) * 0.08,
      paint: hex(look.paints[(i + (side > 0 ? 2 : 0) + (seed % 5)) % look.paints.length]!), yaw: (hash(id, 3, seed) - 0.5) * 0.03,
    });
  });
  // Phones keep the cars nearest the two views.
  if (low) parked.sort((a, b) => Math.abs(a.z + 3) - Math.abs(b.z + 3)).splice(7);

  // ---- baked light: suspended tubes, daylight through open sides, ambient with corner occlusion ----
  const lampRows: { x: number; z: number }[] = [];
  for (let i = 0; i < 12; i++) for (const x of [-1.7, 1.7]) lampRows.push({ x, z: 7 - 2.8 * i });
  for (let i = 0; i < 8; i++) for (const x of [-6, 6]) if (!isOpen(Math.sign(x)) || i % 2 === 0) lampRows.push({ x, z: 6.3 - 4.2 * i });
  const LAMP_Y = 2.44;
  const direct = (x: number, y: number, z: number, nx: number, ny: number, nz: number): number => {
    let sum = 0;
    for (const l of lampRows) {
      if (Math.abs(l.z - z) > 8) continue;
      for (const o of [-0.35, 0.35]) {
        const dx = l.x - x, dy = LAMP_Y - y, dz = l.z + o - z, r2 = dx * dx + dy * dy + dz * dz + 0.35, inv = 1 / Math.sqrt(r2);
        const c = (nx * dx + ny * dy + nz * dz) * inv;
        if (c > 0) sum += (c * (0.28 + 0.72 * Math.max(0, dy * inv))) / r2;
      }
    }
    return sum;
  };
  const gain = look.direct / direct(0, 0, -5.2, 0, 1, 0);
  const light = (x: number, y: number, z: number, nx: number, ny: number, nz: number): V3 => {
    let day = 0;
    for (const side of look.open) for (let wz = Z0 - 1.4; wz > Z1; wz -= 2.1) {
      const dx = side * HX - x, dy = 1.85 - y, dz = wz - z, r2 = dx * dx + dy * dy + dz * dz + 1, inv = 1 / Math.sqrt(r2);
      const c = (nx * dx + ny * dy + nz * dz) * inv;
      if (c > 0) day += (c * Math.abs(dx) * inv) / r2;
    }
    const near = (d: number, amount: number, reach: number): number => 1 - amount * Math.exp(-Math.max(0, d) / reach);
    let ao = 1;
    if (ny < 0.5) ao *= near(y, 0.4, 0.22);
    if (ny > -0.5) ao *= near(CEIL - y, 0.34, 0.3);
    if (Math.abs(nx) < 0.9) ao *= near(HX - Math.abs(x), 0.36, 0.4);
    if (Math.abs(nz) < 0.9) ao *= near(Math.min(Z0 - z, z - Z1), 0.36, 0.4);
    const lamps = look.ambient * ao + direct(x, y, z, nx, ny, nz) * gain * (0.45 + 0.55 * ao), sun = day * look.day * (0.5 + 0.5 * ao);
    return [0, 1, 2].map((i) => Math.min(LIGHT_MAX, lamps * look.lamp[i]! + sun * look.sky[i]!)) as V3;
  };

  const shell = newBatch(), trim = newBatch(), steel = newBatch(), floor = newBatch();
  const seg = low ? 1.3 : 0.7, round = low ? 7 : 10, cuts = (d: number): number => Math.ceil(d / seg);

  // ---- slab, beams, walls ----
  const soffit = hex(under ? 0xd6d4ca : 0xc4c1b8);
  quad(shell, [-HX, CEIL, Z1], [HX * 2, 0, 0], [0, 0, LEN], soffit, cuts(HX * 2), cuts(LEN));
  for (const z of COL_Z) box(shell, 0, (BEAM_Y + CEIL) / 2, z, HX * 2, CEIL - BEAM_Y, 0.6, soffit, seg);
  for (let i = 0; i < 4; i++) box(shell, 0, CEIL - 0.14, 4.2 - BAY * i, HX * 2, 0.28, 0.3, soffit, seg);
  for (const x of [-COL_X, COL_X]) box(shell, x, (BEAM_Y + CEIL) / 2 + 0.01, (Z0 + Z1) / 2, 0.46, CEIL - BEAM_Y - 0.02, LEN, soffit, seg);
  // Basement walls have a dark skirting and a painted dado; the decks above stay bare with one thin stripe.
  const bands: [number, number, V3][] = under
    ? [[0, 0.12, hex(0x4a4f50)], [0.12, 1.0, scale(accent, 1.15)], [1.0, 1.035, hex(0xf0eee6)], [1.035, CEIL, wall]]
    : [[0, 0.1, scale(wall, 0.55)], [0.1, 1.02, wall], [1.02, 1.09, accent], [1.09, CEIL, wall]];
  for (const [y0, y1, col] of bands) {
    const h: V3 = [0, y1 - y0, 0], rows = Math.max(1, cuts(y1 - y0));
    quad(shell, [-HX, y0, Z1], [HX * 2, 0, 0], h, col, cuts(HX * 2), rows);
    quad(shell, [HX, y0, Z0], [-HX * 2, 0, 0], h, col, cuts(HX * 2), rows);
    if (!isOpen(1)) quad(shell, [HX, y0, Z1], [0, 0, LEN], h, col, cuts(LEN), rows);
    if (!isOpen(-1)) quad(shell, [-HX, y0, Z0], [0, 0, -LEN], h, col, cuts(LEN), rows);
  }
  for (const side of look.open) {
    const x = side * (HX + 0.1), mid = (Z0 + Z1) / 2;
    box(shell, x, SILL / 2, mid, 0.2, SILL, LEN, wall, seg);
    box(shell, x, (LINTEL + CEIL) / 2, mid, 0.2, CEIL - LINTEL, LEN, wall, seg);
    for (const z of COL_Z) box(shell, x - side * 0.04, (SILL + LINTEL) / 2, z, 0.28, LINTEL - SILL, 0.9, wall, seg);
    box(trim, side * (HX + 0.08), SILL + 0.012, mid, 0.26, 0.024, LEN, hex(0x9a9b98), 2);
    // Plain sky behind slim fins: no street or skyline is implied.
    const sky = (_x: number, y: number): V3 => scale(look.sky, mix(0.72, 1.0, clamp((y - 0.8) / 1.8)));
    if (side > 0) quad(trim, [side * (HX + 1), 0.2, Z1 - 1], [0, 0, LEN + 2], [0, 3.2, 0], sky, 1, 4, 0);
    else quad(trim, [side * (HX + 1), 0.2, Z0 + 1], [0, 0, -LEN - 2], [0, 3.2, 0], sky, 1, 4, 0);
    const step = low ? 0.42 : 0.28;
    for (let z = Z0 - 0.2; z > Z1; z -= step) box(trim, side * (HX + 0.42), 1.8, z, 0.15, 1.9, 0.035, (_a, y) => scale(look.sky, 0.36 + 0.1 * y), 50, 0);
    pipe(steel, [side * (HX - 0.07), 1.22, Z0], [side * (HX - 0.07), 1.22, Z1], 0.024, hex(0xaeb2b2), round, cuts(LEN));
    for (let z = Z0 - 0.5; z > Z1; z -= 1.4) box(steel, side * (HX - 0.05), 1.13, z, 0.03, 0.18, 0.03, hex(0x9da1a1));
  }

  // ---- columns: chamfered, painted low band, level-colour band, striped rubber corner guards ----
  const levels: [number, number, V3][] = [
    [0, 0.1, hex(0x3d4040)], [0.1, 1.14, hex(under ? 0xe2dfd2 : 0xd6d2c4)], [1.14, 1.27, wall], [1.27, 2.23, accent], [2.23, BEAM_Y, wall],
  ];
  const yellow = hex(0xe0a816), rubberBlack: V3 = [0.022, 0.022, 0.023];
  for (const cx of [-COL_X, COL_X]) for (const cz of COL_Z) {
    for (let f = 0; f < 8; f++) {
      const a = (f * Math.PI) / 4, n: V3 = [Math.cos(a), 0, Math.sin(a)], flat = f % 2 === 0;
      const reach = flat ? 0.4 : 0.74 * Math.SQRT1_2, half = flat ? 0.34 : 0.03 * Math.SQRT2;
      const at = (t: number, y: number, off: number): V3 => [cx + n[0] * (reach + off) + n[2] * t, y, cz + n[2] * (reach + off) - n[0] * t];
      const du: V3 = [n[2] * half * 2, 0, -n[0] * half * 2];
      for (const [y0, y1, col] of levels) quad(shell, at(-half, y0, 0), du, [0, y1 - y0, 0], col, 1, Math.max(1, Math.ceil((y1 - y0) / 0.5)));
      for (const [t0, t1] of flat ? [[-half, -half + 0.1], [half - 0.1, half]] as P2[] : [[-half, half]] as P2[]) for (let s = 0; s < 8; s++) {
        const y0 = 0.14 + s * 0.12, tilt = 0.06, base = trim.k.length, col = s % 2 ? rubberBlack : yellow;
        for (const p of [at(t0, y0, 0.012), at(t1, y0 + tilt, 0.012), at(t1, y0 + tilt + 0.12, 0.012), at(t0, y0 + 0.12, 0.012)]) vert(trim, p, n, col, 1);
        trim.i.push(base, base + 1, base + 2, base, base + 2, base + 3);
      }
    }
    // Rainwater pipe behind each column.
    const px = cx + Math.sign(cx) * 0.475;
    pipe(trim, [px, 0, cz], [px, CEIL, cz], 0.052, hex(0xb9bab4), round, 5);
    for (const y of [0.45, 1.5, 2.4]) pipe(steel, [px, y, cz], [px, y + 0.035, cz], 0.059, hex(0x8d9191), round);
  }
  // The scene's only lettering: the level itself, once.
  [...level].forEach((ch, i) => {
    for (const path of GLYPHS[ch]!) stroke(trim, path, 0.075, (u, v) => [COL_X - 0.31 + i * 0.335 + u * 0.53, 1.5 + v * 0.5, 0.406], [0, 0, 1], () => [0.86, 0.85, 0.8]);
  });

  // ---- suspended tubes ----
  const enamel = hex(0xe9e8e2), glow: V3 = [1, 1, 1];
  for (const { x, z } of lampRows) {
    box(trim, x, 2.505, z, 0.085, 0.05, 1.26, enamel);
    box(trim, x, 2.476, z, 0.17, 0.01, 1.24, (_x, _y, pz) => scale([1, 0.99, 0.95], Math.abs(pz - z) > 0.55 ? 0.62 : 0.86), low ? 2 : 0.35, 0);
    pipe(trim, [x, LAMP_Y, z - 0.585], [x, LAMP_Y, z + 0.585], 0.018, glow, low ? 5 : 8, 1, 0);
    for (const e of [-1, 1]) {
      box(trim, x, LAMP_Y + 0.004, z + e * 0.6, 0.036, 0.055, 0.03, enamel);
      box(steel, x, (2.53 + CEIL) / 2, z + e * 0.42, 0.008, CEIL - 2.53, 0.008, hex(0x9a9d9d));
    }
  }
  for (const x of [-1.7, 1.7]) box(steel, x, 2.555, -8.4, 0.045, 0.035, 32.2, hex(0xb6b9b8), seg * 2);

  // ---- ducts, pipes, cable tray ----
  const zinc = hex(0xb4b9ba);
  if (under) {
    for (let i = 0; i < 23; i++) {
      const z = 7.7 - i * 1.42, tone = scale(zinc, 0.86 + 0.2 * hash(i, 5, seed));
      box(steel, -4.78, 2.4, z, 0.92, 0.4, 1.38, tone, seg);
      box(steel, -4.78, 2.4, z + 0.71, 0.99, 0.47, 0.035, scale(zinc, 0.8));
      if (i % 2 === 0) for (const e of [-1, 1]) box(steel, -4.78 + e * 0.48, 2.86, z + 0.5, 0.01, 0.5, 0.01, zinc);
      if (i % 3 === 1) {
        quad(trim, [-4.317, 2.29, z + 0.35], [0, 0, -0.7], [0, 0.22, 0], [0.02, 0.022, 0.023]);
        for (let s = 0; s < 6; s++) box(steel, -4.308, 2.305 + s * 0.038, z, 0.022, 0.009, 0.7, scale(zinc, 1.1));
      }
    }
  } else {
    pipe(steel, [-4.72, 2.44, Z0], [-4.72, 2.44, Z1], 0.17, zinc, low ? 10 : 18, cuts(LEN));
    for (let z = Z0 - 0.4; z > Z1; z -= low ? 1.2 : 0.6) pipe(steel, [-4.72, 2.44, z], [-4.72, 2.44, z - 0.025], 0.177, scale(zinc, 0.86), low ? 10 : 18);
    for (const x of [-2.92, -2.6]) box(steel, x, 2.58, (Z0 + Z1) / 2, 0.02, 0.07, LEN, zinc, seg * 2);
    for (let z = Z0 - 0.2; z > Z1; z -= low ? 0.9 : 0.45) box(steel, -2.76, 2.56, z, 0.32, 0.015, 0.03, zinc);
    for (const [x, col] of [[-2.84, 0x2c2e30], [-2.79, 0x3b3e40], [-2.72, 0x2c2e30]] as P2[]) pipe(trim, [x, 2.585, Z0], [x, 2.585, Z1], 0.018, hex(col), 5, cuts(LEN));
  }
  for (const [x, r, col] of [[2.5, 0.055, 0x8f3f31], [2.7, 0.04, 0xc9cac4], [2.85, 0.028, 0xa9b4ae]] as V3[]) {
    pipe(trim, [x, 2.56, Z0], [x, 2.56, Z1], r, hex(col), round, cuts(LEN));
    for (let z = 6.2; z > Z1; z -= 4.2) pipe(steel, [x, 2.56, z], [x, 2.56, z - 0.09], r * 1.22, scale(hex(col), 0.8), round);
  }
  for (let z = 7.7; z > Z1; z -= 2.8) {
    box(steel, 2.68, 2.495, z - 0.6, 0.5, 0.022, 0.03, zinc);
    pipe(trim, [2.5, 2.6, z - 1.1], [-2.3, 2.6, z - 1.1], 0.014, hex(0x9c5347), 5, 5);
    for (const x of [0, -2.3]) pipe(steel, [x, 2.6, z - 1.1], [x, 2.53, z - 1.1], 0.013, hex(0xc7b27a), 6);
  }
  // Conduit drops and junction boxes on the far wall.
  for (const x of [-6.2, -1.4, 1.9, 6.4]) {
    pipe(steel, [x, 1.3, Z1 + 0.03], [x, CEIL, Z1 + 0.03], 0.013, zinc, 6, 3);
    box(steel, x, 1.24, Z1 + 0.045, 0.16, 0.2, 0.09, scale(zinc, 0.9));
  }

  // ---- floor: coated aisle, bare stalls, double lines, joints, drains ----
  const texGain = 1 / 0.62, aisleCol = scale(hex(look.aisle), texGain), stallCol = scale(hex(look.stall), texGain), up: V3 = [0, 1, 0];
  const ground = (x0: number, x1: number, z0: number, z1: number, y: number, col: V3): void =>
    quad(floor, [x0, y, z0], [x1 - x0, 0, 0], [0, 0, z1 - z0], col);
  ground(-HX, -3, Z0, Z1, 0, stallCol); ground(-3, 3, Z0, Z1, 0, aisleCol); ground(3, HX, Z0, Z1, 0, stallCol);
  for (let z = 6.3; z > Z1; z -= 4.2) ground(-HX, HX, z, z - 0.011, 0.002, scale(stallCol, 0.36));
  const onFloor = (u: number, v: number): V3 => [u, 0.004, -v];
  const paintTone = (salt: number) => (step: number): V3 => scale([0.8, 0.79, 0.75], texGain * (1 - look.wear * 0.34 * hash(step, salt, seed)));
  for (const side of [-1, 1]) for (let bay = 0; bay < 4; bay++) {
    const top = BAY - bay * BAY - 0.45, straight = (z: number, from: number, to: number): P2[] =>
      Array.from({ length: 9 }, (_, i): P2 => [side * mix(from, to, i / 8), -z]);
    for (const [i, z] of [top - 0.02, top - 7.48].entries()) stroke(floor, straight(z, 3.12, 8.05), 0.045, onFloor, up, paintTone(bay * 9 + i + side));
    for (const i of [1, 2]) {
      const z = top - 2.5 * i, r = 0.17, bend = arc(side * 3.3, -z, -side * r, r, 90, -90, 10);
      stroke(floor, [...straight(z - r, 8.05, 3.45), ...bend, ...straight(z + r, 3.45, 8.05)], 0.04, onFloor, up, paintTone(bay * 9 + i * 3 + side));
    }
  }
  const slot: V3 = [0.018, 0.019, 0.02], bar = scale(hex(0x8b9090), texGain), grateZ = 1.05;
  ground(-3, 3, grateZ + 0.17, grateZ - 0.17, 0.003, bar);
  ground(-2.97, 2.97, grateZ + 0.14, grateZ - 0.14, 0.005, slot);
  for (let x = -2.95; x < 2.95; x += low ? 0.09 : 0.05) ground(x, x + (low ? 0.034 : 0.019), grateZ + 0.14, grateZ - 0.14, 0.007, bar);
  for (const side of [-1, 1]) {
    ground(side * 8.2 - 0.08, side * 8.2 + 0.08, Z0, Z1, 0.003, slot);
    for (let z = Z0 - 0.05; z > Z1; z -= low ? 0.4 : 0.2) ground(side * 8.2 - 0.08, side * 8.2 + 0.08, z, z - (low ? 0.24 : 0.12), 0.006, scale(bar, 0.8));
  }

  // ---- wheel stops ----
  const stops: P2[] = [];
  for (const side of [-1, 1]) for (let i = 0; i < 12; i++) for (const e of [-1, 1]) {
    const z = stallZ(i) + e * 0.55, x = side * (REAR_AXLE + WHEEL_R + 0.09);
    stops.push([x, z]);
    box(trim, x, 0.05, z, 0.15, 0.1, 0.56, scale(hex(0xb7b4aa), 0.86 + 0.24 * hash(i, e + side * 3, seed)));
    box(trim, x, 0.104, z, 0.09, 0.012, 0.5, hex(0xc4c1b7));
    for (const o of [-1, 1]) box(trim, x - side * 0.077, 0.062, z + o * 0.19, 0.004, 0.035, 0.08, yellow);
  }

  // ---- parked cars ----
  const cars: CarParts = { paint: newBatch(), glass: newBatch(), dark: newBatch(), bright: newBatch() };
  const models = new Map<CarKind, CarParts>();
  for (const car of parked) {
    if (!models.has(car.kind)) models.set(car.kind, carParts(CARS[car.kind], low));
    const model = models.get(car.kind)!, spin = new THREE.Matrix4().makeRotationY(car.yaw + (car.side > 0 ? 0 : Math.PI));
    const mid = CARS[car.kind].length / 2, v = new THREE.Vector3();
    for (const name of ["paint", "glass", "dark", "bright"] as const) {
      const from = model[name], to = cars[name], base = to.k.length;
      for (let i = 0; i < from.k.length; i++) {
        v.set(from.p[i * 3]! - mid, from.p[i * 3 + 1]!, from.p[i * 3 + 2]!).applyMatrix4(spin);
        const p: V3 = [v.x + car.side * (car.front + mid), v.y, v.z + car.z];
        v.set(from.n[i * 3]!, from.n[i * 3 + 1]!, from.n[i * 3 + 2]!).applyMatrix4(spin);
        const own: V3 = [from.c[i * 3]!, from.c[i * 3 + 1]!, from.c[i * 3 + 2]!];
        vert(to, p, [v.x, v.y, v.z], name === "paint" ? [own[0] * car.paint[0], own[1] * car.paint[1], own[2] * car.paint[2]] : own, 1);
      }
      for (const i of from.i) to.i.push(base + i);
    }
  }

  // ---- textures ----
  const texture = (data: Uint8Array, w: number, h: number, repeat: boolean): THREE.DataTexture => {
    const t = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
    t.magFilter = THREE.LinearFilter;
    t.minFilter = repeat ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter;
    t.generateMipmaps = repeat;
    t.anisotropy = repeat ? 8 : 1;
    t.needsUpdate = true;
    return t;
  };
  const size = low ? 256 : 512;
  const floorData = new Uint8Array(size * size * 4), wallData = new Uint8Array(size * size * 4);
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
    const u = i / size, v = j / size, o = (j * size + i) * 4;
    const cloud = noise(u * 5, v * 5, 5, seed) * 0.5 + noise(u * 13, v * 13, 13, seed + 1) * 0.3 + noise(u * 37, v * 37, 37, seed + 2) * 0.2;
    const grit = hash(i, j, seed + 3), fine = noise(u * 110, v * 110, 110, seed + 4);
    // Floor: trowelled cloudiness, sand, sparse dark aggregate and scuffs. Alpha holds gloss for the sheen.
    const speck = grit > 0.985 ? -26 : grit < 0.012 ? 15 : 0, scuff = smooth(0.7, 0.86, noise(u * 9, v * 48, 48, seed + 6)) * 9;
    const g = 206 + (cloud - 0.5) * 34 * look.wear + (fine - 0.5) * 13 + (grit - 0.5) * 9 + (under ? speck * 0.4 : speck) - scuff * look.wear;
    floorData[o] = clamp(g + 1, 0, 255); floorData[o + 1] = clamp(g, 0, 255); floorData[o + 2] = clamp(g - 3, 0, 255);
    floorData[o + 3] = 255 * clamp((under ? 0.72 : 0.35) + (cloud - 0.45) * (under ? 0.9 : 1.9) - (fine - 0.5) * 0.16);
    // Wall: fair-faced concrete with panel joints and tie holes, softened under the basement's paint.
    const relief = under ? 0.35 : 1, streak = noise(u * 34, v * 3, 34, seed + 7) - 0.5;
    const joint = Math.min(Math.min(u, 1 - u), Math.min(v, Math.abs(v - 0.5), 1 - v)) * WALL_TILE;
    let hole = 9;
    for (const hu of [1 / 6, 0.5, 5 / 6]) for (const hv of [0.25, 0.75]) hole = Math.min(hole, Math.hypot(u - hu, v - hv) * WALL_TILE);
    const pit = grit > 0.994 ? 24 : 0, dent = (1 - smooth(0.013, 0.018, hole)) * 78 + (1 - smooth(0.002, 0.006, joint)) * 48;
    const w = 238 + relief * ((cloud - 0.5) * 30 + streak * 13 - pit - dent) + (fine - 0.5) * 7;
    wallData[o] = clamp(w, 0, 255); wallData[o + 1] = clamp(w - 1, 0, 255); wallData[o + 2] = clamp(w - 3, 0, 255); wallData[o + 3] = 255;
  }
  const floorMap = texture(floorData, size, size, true), wallMap = texture(wallData, size, size, true);

  // Floor light: lamp and daylight pools on a coarse grid, then fine contact shade, tyre marks and damp patches.
  const mw = low ? 256 : 512, mh = low ? 512 : 1024, gw = 40, gh = 88;
  const pool: V3[] = [];
  for (let j = 0; j <= gh; j++) for (let i = 0; i <= gw; i++) pool.push(light(-HX + (i / gw) * HX * 2, 0, Z1 + (j / gh) * LEN, 0, 1, 0));
  const shade = new Float32Array(mw * mh);
  const px = (x: number): number => ((x + HX) / (HX * 2)) * mw - 0.5, pz = (z: number): number => ((z - Z1) / LEN) * mh - 0.5;
  for (let j = 0; j < mh; j++) for (let i = 0; i < mw; i++) {
    const x = -HX + ((i + 0.5) / mw) * HX * 2, z = Z1 + ((j + 0.5) / mh) * LEN;
    const broad = noise(x * 0.7 + 40, z * 0.7 + 40, 997, seed + 8) * 0.6 + noise(x * 2.3 + 40, z * 2.3 + 40, 997, seed + 9) * 0.4;
    let s = 1 - look.wear * 0.3 * smooth(0.45, 0.85, broad);
    for (const t of [-2.05, -0.75, 0.75, 2.05]) s *= 1 - look.wear * 0.1 * Math.exp(-(((x - t) / 0.16) ** 2)) * (0.5 + broad);
    shade[j * mw + i] = s;
  }
  const darken = (x0: number, x1: number, z0: number, z1: number, by: (x: number, z: number) => number): void => {
    for (let j = Math.max(0, Math.floor(pz(z0))); j <= Math.min(mh - 1, Math.ceil(pz(z1))); j++) for (let i = Math.max(0, Math.floor(px(x0))); i <= Math.min(mw - 1, Math.ceil(px(x1))); i++) {
      shade[j * mw + i]! *= 1 - by(-HX + ((i + 0.5) / mw) * HX * 2, Z1 + ((j + 0.5) / mh) * LEN);
    }
  };
  /** Shade around a rectangle, full inside and fading over `soft`. */
  const pad = (cx: number, cz: number, hx: number, hz: number, soft: number, amount: number): void =>
    darken(cx - hx - soft, cx + hx + soft, cz - hz - soft, cz + hz + soft, (x, z) => {
      const d = Math.hypot(Math.max(0, Math.abs(x - cx) - hx), Math.max(0, Math.abs(z - cz) - hz));
      return amount * (1 - smooth(0, soft, d));
    });
  for (const car of parked) {
    const spec = CARS[car.kind], cx = car.side * (car.front + spec.length / 2);
    pad(cx, car.z, spec.length / 2 - 0.34, spec.width / 2 - 0.2, 0.62, 0.62);
    pad(cx, car.z, spec.length / 2 - 0.3, spec.width / 2 - 0.16, 0.24, 0.66);
    for (const a of spec.axles) for (const e of [-1, 1]) pad(car.side * (car.front + a), car.z + e * (spec.width / 2 - 0.11), 0.06, 0.07, 0.14, 0.75);
    // Turning marks from the aisle into the stall.
    for (const r of [1.75, 3.1]) darken(Math.min(car.side * 3.4, 0), Math.max(car.side * 3.4, 0), car.z - 0.8, car.z + 3.4, (x, z) =>
      0.2 * look.wear * Math.exp(-(((Math.hypot(x - car.side * 3.4, z - car.z - 2.42) - r) / 0.075) ** 2)) * noise(x * 6 + 60, z * 6 + 60, 997, seed + 10));
  }
  for (const x of [-COL_X, COL_X]) for (const z of COL_Z) { pad(x, z, 0.37, 0.37, 0.5, 0.42); pad(x, z, 0.39, 0.39, 0.12, 0.4); }
  for (const [x, z] of stops) pad(x, z, 0.07, 0.27, 0.13, 0.5);
  const lightData = new Uint8Array(mw * mh * 4);
  for (let j = 0; j < mh; j++) for (let i = 0; i < mw; i++) {
    const gx = ((i + 0.5) / mw) * gw, gz = ((j + 0.5) / mh) * gh, xi = Math.floor(gx), zi = Math.floor(gz), at = zi * (gw + 1) + xi, o = (j * mw + i) * 4;
    const a = pool[at]!, b = pool[at + 1]!, c = pool[at + gw + 1]!, d = pool[at + gw + 2]!, s = shade[j * mw + i]!;
    for (let k = 0; k < 3; k++) {
      const e = mix(mix(a[k]!, b[k]!, gx - xi), mix(c[k]!, d[k]!, gx - xi), gz - zi) * s;
      lightData[o + k] = 255 * clamp(e / LIGHT_MAX) ** (1 / 2.2) + hash(i, j, k);
    }
    lightData[o + 3] = 255;
  }
  const lightMap = texture(lightData, mw, mh, false);
  lightMap.channel = 1;

  // A traced panorama from the middle of the aisle gives paint, glass and metal their lamp streaks.
  const ew = 256, eh = 128, envData = new Uint16Array(ew * eh * 4);
  for (let j = 0; j < eh; j++) for (let i = 0; i < ew; i++) {
    const el = ((j + 0.5) / eh - 0.5) * Math.PI, az = ((i + 0.5) / ew - 0.5) * Math.PI * 2;
    const dx = Math.cos(el) * Math.cos(az), dy = Math.sin(el), dz = Math.cos(el) * Math.sin(az), eye = 1.0;
    const tx = HX / Math.max(1e-4, Math.abs(dx)), tz = 14 / Math.max(1e-4, Math.abs(dz)), ty = dy > 0 ? (LAMP_Y - eye) / dy : eye / Math.max(1e-4, -dy);
    const t = Math.min(tx, tz, ty), x = dx * t, y = eye + dy * t, z = dz * t;
    let c: V3;
    if (t === ty && dy < 0) c = scale(hex(Math.abs(x) < 3 ? look.aisle : look.stall), 0.6);
    else if (t === ty) {
      const row = Math.min(Math.abs(Math.abs(x) - 1.7), Math.abs(Math.abs(x) - 6)), along = Math.abs((((z + 1.4) % 2.8) + 2.8) % 2.8 - 1.4);
      c = scale(look.lamp, 0.24 + 9 * (1 - smooth(0.05, 0.16, row)) * (1 - smooth(0.55, 0.66, along)));
    } else if (t === tx && isOpen(Math.sign(dx)) && y > SILL && y < LINTEL) c = scale(look.sky, 2.4);
    else c = scale(y < 1 && under ? accent : wall, 0.42);
    const o = (j * ew + i) * 4;
    for (let k = 0; k < 3; k++) envData[o + k] = THREE.DataUtils.toHalfFloat(c[k]!);
    envData[o + 3] = THREE.DataUtils.toHalfFloat(1);
  }
  const envMap = new THREE.DataTexture(envData, ew, eh, THREE.RGBAFormat, THREE.HalfFloatType, THREE.EquirectangularReflectionMapping);
  envMap.magFilter = envMap.minFilter = THREE.LinearFilter;
  envMap.wrapS = THREE.RepeatWrapping;
  envMap.needsUpdate = true;

  // ---- meshes ----
  const group = new THREE.Group(), sheen = new THREE.Group();
  group.name = `seibu_garage_${level}`;
  sheen.name = "floor_sheen";
  sheen.scale.y = -1;
  group.add(sheen);

  /** `baked` surfaces take their whole light from `light`; the others keep the host lights and only dim with it. */
  const build = (name: string, b: Batch, material: THREE.Material, baked: boolean): void => {
    const g = new THREE.BufferGeometry(), count = b.k.length, col = new Float32Array(count * 3), uv = material === shellMat ? new Float32Array(count * 2) : null;
    for (let i = 0; i < count; i++) {
      const o = i * 3, x = b.p[o]!, y = b.p[o + 1]!, z = b.p[o + 2]!, nx = b.n[o]!, ny = b.n[o + 1]!, nz = b.n[o + 2]!;
      const e: V3 = b.k[i] ? light(x, y, z, nx, ny, nz) : [1, 1, 1];
      const skirt = baked ? 1 : mix(0.55, 1, smooth(0.1, 0.8, y));
      for (let k = 0; k < 3; k++) col[o + k] = b.c[o + k]! * (baked ? e[k]! : Math.min(1, 0.26 + 0.5 * e[k]!) * skirt);
      if (uv) {
        uv[i * 2] = (Math.abs(nx) > 0.7 ? z : x) / WALL_TILE;
        uv[i * 2 + 1] = (Math.abs(ny) > 0.7 ? z : y) / WALL_TILE;
      }
    }
    g.setAttribute("position", new THREE.Float32BufferAttribute(b.p, 3));
    g.setAttribute("color", new THREE.BufferAttribute(col, 3));
    if (!baked) g.setAttribute("normal", new THREE.Float32BufferAttribute(b.n, 3));
    if (uv) g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
    g.setIndex(b.i);
    const mesh = new THREE.Mesh(g, material), twin = new THREE.Mesh(g, material);
    mesh.name = name; twin.name = `${name}_sheen`;
    group.add(mesh); sheen.add(twin);
  };
  const shellMat = new THREE.MeshBasicMaterial({ map: wallMap, vertexColors: true });
  build("shell", shell, shellMat, true);
  build("trim", trim, new THREE.MeshBasicMaterial({ vertexColors: true }), true);
  build("steel", steel, new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.55, roughness: 0.42, envMap }), false);
  build("car_paint", cars.paint, low
    ? new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.1, roughness: 0.24, envMap })
    : new THREE.MeshPhysicalMaterial({ vertexColors: true, metalness: 0.15, roughness: 0.42, clearcoat: 1, clearcoatRoughness: 0.05, envMap }), false);
  build("car_glass", cars.glass, new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0, roughness: 0.06, envMap, envMapIntensity: 1.5 }), false);
  build("car_dark", cars.dark, new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0, roughness: 0.72, envMap, envMapIntensity: 0.6 }), false);
  build("car_bright", cars.bright, new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.3, roughness: 0.22, envMap }), false);

  const floorMat = new THREE.MeshBasicMaterial({ map: floorMap, lightMap, lightMapIntensity: Math.PI * LIGHT_MAX, vertexColors: true, transparent: true });
  floorMat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vGarageWorld;")
      .replace("#include <project_vertex>", "#include <project_vertex>\nvGarageWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vGarageWorld;")
      .replace("#include <map_fragment>", `#include <map_fragment>
        float garageUp = clamp(normalize(cameraPosition - vGarageWorld).y, 0.0, 1.0);
        diffuseColor.a = 1.0 - diffuseColor.a * mix(${look.sheen[0].toFixed(3)}, ${look.sheen[1].toFixed(3)}, pow(1.0 - garageUp, 2.6));`);
  };
  floorMat.customProgramCacheKey = () => `seibu-garage-floor-${level}`;
  const floorGeo = new THREE.BufferGeometry(), fu: number[] = [], fl: number[] = [];
  for (let i = 0; i < floor.p.length; i += 3) {
    const x = floor.p[i]!, z = floor.p[i + 2]!;
    fu.push(x / FLOOR_TILE, z / FLOOR_TILE);
    fl.push((x + HX) / (HX * 2), (z - Z1) / LEN);
  }
  floorGeo.setAttribute("position", new THREE.Float32BufferAttribute(floor.p, 3));
  floorGeo.setAttribute("color", new THREE.Float32BufferAttribute(floor.c, 3));
  floorGeo.setAttribute("uv", new THREE.Float32BufferAttribute(fu, 2));
  floorGeo.setAttribute("uv1", new THREE.Float32BufferAttribute(fl, 2));
  floorGeo.setIndex(floor.i);
  const floorMesh = new THREE.Mesh(floorGeo, floorMat);
  floorMesh.name = "floor";
  group.add(floorMesh);

  return {
    group,
    aisle: { eye: [0.9, 1.56, 7], target: [2.4, 1.32, -5] },
    display: { eye: [-0.3, 1.54, -1.7], target: [4.7, 0.78, -5.3] },
  };
}
