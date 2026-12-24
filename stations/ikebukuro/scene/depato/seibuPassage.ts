// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
/**
 * 2026-12-23 JST. An illustrated shopping connector for the Seibu B1 through walk: visual surfaces only.
 *
 * Local metres: x across (walls at ±2.6), y up from the floor, z from the food hall end (0) to the annex end (length).
 * Both ends are open. Nothing below the ceiling comes nearer the centre line than |x| = 2.3. The caller owns collision,
 * placement, the joins and disposal. All of it is invented decoration, with no claim about the real passage.
 * Light is baked into vertex colours, so no lamps. Six draws: floor, stone, wood, painted, contact shadows, glass.
 */
import type * as Three from "three";

type V = readonly [number, number, number];
type Paint = (p: V, n: V, i: number, j: number) => readonly number[];

const HALF = 2.6, TOP = 3.345, SOFFIT = 3.08, TRAY = 1.5;
/** Depths out from the wall plane: niche back, glass, panel face, trim face. */
const BACK = 0.01, GLASS = 0.252, FACE = 0.26, TRIM = 0.285;
/** Heights of the display opening, and half a pilaster's width along the walk. */
const SILL = 0.66, HEAD = 2.42, PIER = 0.28;
const WARM: V = [1, 0.945, 0.86];
const STONE = "#e2d8c8", PLASTER = "#efe7db", OAK = "#c3a37e", BRONZE = "#4a382c", BRASS = "#785a3f", CREAM = "#fbf1df";

const linear = (hex: string): V => {
  const c = [1, 3, 5].map(i => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return [c[0]!, c[1]!, c[2]!];
};
const ramp = (from: number, to: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - from) / (to - from)));
  return t * t * (3 - 2 * t);
};
const unit = (x: number, y: number, z: number, l = Math.hypot(x, y, z)): V => [x / l, y / l, z / l];
/** Film-like shoulder: straight to 0.7, then easing into white. */
const film = (x: number) => (x < 0.7 ? x : 0.7 + 0.3 * (1 - Math.exp((0.7 - x) / 0.3)));
const tint = (c: V, e: number, add = 0): V =>
  [film(c[0] * e * WARM[0] + add), film(c[1] * e * WARM[1] + add * 0.93), film(c[2] * e * WARM[2] + add * 0.8)];

type Rand = () => number;
const pick = <X>(rand: Rand, list: readonly X[]): X => list[Math.floor(rand() * list.length)]!;
const mulberry = (a: number): Rand => () => {
  a = (a + 0x6d2b79f5) >>> 0;
  let t = Math.imul(a ^ (a >>> 15), a | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

/** Buffers for one draw. Triangles turn themselves to their normals, so mirrored sides need no second winding. */
function sheet(channels: 3 | 4, module = 0) {
  const position: number[] = [], normal: number[] = [], color: number[] = [], uv: number[] = [], index: number[] = [];
  const triangle = (a: number, b: number, c: number) => {
    const at = (list: number[], v: number, k: number) => list[v * 3 + k]!;
    const e = [0, 1, 2].map(k => at(position, b, k) - at(position, a, k)), f = [0, 1, 2].map(k => at(position, c, k) - at(position, a, k));
    const n = [e[1]! * f[2]! - e[2]! * f[1]!, e[2]! * f[0]! - e[0]! * f[2]!, e[0]! * f[1]! - e[1]! * f[0]!];
    if (Math.hypot(n[0]!, n[1]!, n[2]!) < 1e-10) return;
    let facing = 0;
    for (let k = 0; k < 3; k++) facing += n[k]! * (at(normal, a, k) + at(normal, b, k) + at(normal, c, k));
    if (facing > 0) index.push(a, b, c); else index.push(a, c, b);
  };
  return {
    channels, position, color, uv, index,
    grid(nu: number, nv: number, at: (i: number, j: number) => V, facing: V | ((i: number, j: number) => V), paint: Paint) {
      const first = position.length / 3;
      for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
        const p = at(i, j), n = typeof facing === "function" ? facing(i, j) : facing;
        position.push(...p); normal.push(...n); color.push(...paint(p, n, i, j));
        if (module) uv.push(...(n[1] > 0.7 ? [p[0], p[2]] : n[1] < -0.7 ? [p[2], p[0]] : [p[0] + p[2], p[1]]).map(x => x / module));
      }
      for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
        const a = first + j * (nu + 1) + i, d = a + nu + 1;
        triangle(a, a + 1, d + 1); triangle(a, d + 1, d);
      }
    },
  };
}
type Sheet = ReturnType<typeof sheet>;

/** Repeating value noise; `px`, `py` are the lattice cells in one tile of the texture. */
function noise(u: number, v: number, px: number, py: number, seed: number) {
  const cell = (x: number, y: number) => {
    let h = Math.imul(((x % px) + px) % px + 1, 374761393) ^ Math.imul(((y % py) + py) % py + 1, 668265263) ^ Math.imul(seed, 1274126177);
    h = Math.imul(h ^ (h >>> 13), 1103515245);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
  };
  const x = u * px, y = v * py, ix = Math.floor(x), iy = Math.floor(y), fx = ramp(0, 1, x - ix), fy = ramp(0, 1, y - iy);
  const low = cell(ix, iy) * (1 - fx) + cell(ix + 1, iy) * fx, high = cell(ix, iy + 1) * (1 - fx) + cell(ix + 1, iy + 1) * fx;
  return low * (1 - fy) + high * fy;
}
/** Honed slabs in running bond, two courses to a tile: a fine grain, faint clouding and a hairline joint. */
const slabs = (u: number, v: number, texel: number) => {
  const row = Math.floor(v * 2), along = u * 2 + (row % 2) / 2, slab = Math.floor(along) % 2;
  const tone = noise((slab + 0.5) / 2, (row + 0.5) / 2, 8, 8, 7), cloud = noise(u, v, 5, 7, 1) * 0.6 + noise(u, v, 13, 17, 2) * 0.4;
  const edge = Math.min((along - Math.floor(along)) / 2, (v * 2 - row) / 2);
  return (0.935 + 0.04 * tone + 0.035 * (cloud - 0.5) + 0.03 * (noise(u, v, 90, 90, 3) - 0.5)) * (edge < texel ? 0.86 : 1);
};
const travertine = (u: number, v: number) => {
  const bed = v + 0.03 * noise(u, v, 3, 3, 4);
  return 0.98 - 0.05 * noise(u, bed, 2, 14, 5) - 0.03 * noise(u, bed, 7, 48, 6);
};
const veneer = (u: number, v: number) => {
  const drift = u + 0.025 * noise(u, v, 3, 2, 9);
  return 0.98 - 0.08 * noise(drift, v, 14, 1, 10) - 0.08 * noise(drift, v, 72, 3, 11);
};
export function seibuPassage(T: typeof import("three"), length: number, low: boolean): Three.Group {
  const bays = Math.max(1, Math.round(length / 3.7)), pitch = length / bays;
  const floor = sheet(3, 1.3), stone = sheet(3, 1.2), wood = sheet(3, 0.8), painted = sheet(3), shadow = sheet(4), glass = sheet(4);
  const sheets = [floor, stone, wood, painted, shadow, glass];
  const triangles = () => sheets.reduce((sum, s) => sum + s.index.length / 3, 0);
  const q = (high: number, small: number) => (low ? small : high);
  /** Warm light reaching a surface: the ceiling panels, the downlights over the windows, cove and bounce, corners. */
  const light = (p: V, n: V) => {
    let panel = 0, spot = 0;
    const bay = Math.floor(p[2] / pitch), ax = Math.abs(p[0]);
    for (let b = bay - 1; b <= bay + 1; b++) {
      const mid = (b + 0.5) * pitch, y = 3.3 - p[1], z = mid - p[2], r = p[0] * p[0] + y * y + z * z + 0.6;
      panel += Math.max(0, -p[0] * n[0] + y * n[1] + z * n[2]) / (r * Math.sqrt(r));
      for (const side of [-1, 1]) for (const along of [-0.24, 0.24]) {
        const dx = side * 1.97 - p[0], dy = SOFFIT - p[1], dz = mid + along * pitch - p[2], d = Math.hypot(dx, dy, dz) + 1e-3;
        spot += Math.max(0, dx * n[0] + dy * n[1] + dz * n[2]) / d * Math.max(0, dy / d) ** 6 / (d * d + 0.15);
      }
    }
    let e = 0.44 + 3.2 * panel + 1.9 * spot;
    if (n[1] < -0.5) e += 0.26 + (p[1] > 3.2 ? 0.36 * Math.exp((ax - TRAY) / 0.32) : 0);
    if (Math.abs(n[1]) < 0.5) e *= 1 - 0.3 * Math.exp(-p[1] / 0.12);
    return e;
  };
  const bake = (hex: string): Paint => { const c = linear(hex); return (p, n) => tint(c, light(p, n)); };
  const plain = (hex: string, e = 1): Paint => { const c = tint(linear(hex), e); return () => c; };
  // Floor: honed stone inside a continuous bronze inlay. Each bay's lamp and lit windows leave a soft pool on it.
  const honed = (hex: string, gloss: number): Paint => {
    const c = linear(hex);
    return p => {
      const ax = Math.abs(p[0]), off = Math.abs(p[2] / pitch - Math.floor(p[2] / pitch) - 0.5);
      const pool = Math.exp(-((ax / 1.05) ** 2) - (off / 0.24) ** 2), wash = ramp(0.9, 2.1, ax) * ramp(0.5, 0.2, off);
      const foot = 1 - 0.4 * Math.exp(-Math.max(0, 2.35 - ax) / 0.13);
      return tint(c, (0.64 + 0.42 * pool + 0.28 * wash) * foot, (0.09 * pool + 0.07 * wash) * gloss);
    };
  };
  const strip = (x0: number, x1: number, nx: number, paint: Paint, nz = bays * q(8, 4)) =>
    floor.grid(nx, nz, (i, j) => [x0 + (x1 - x0) * i / nx, 0, length * j / nz], [0, 1, 0], paint);
  strip(-1.78, 1.78, q(10, 6), honed("#ddd2c1", 1));
  for (const s of [-1, 1]) {
    strip(s * 1.78, s * 1.85, 1, honed(BRONZE, 0.5), bays * 4);
    strip(s * 1.85, s * 1.87, 1, honed("#c9a677", 0.8), bays * 4);
    strip(s * 1.87, s * HALF, q(3, 2), honed("#a89581", 0.8));
  }
  // Ceiling: a raised plaster tray washed by its cove, side soffits, oak ribs and downlights. Lamps alternate between a halo and a slim bar.
  {
    const nz = bays * q(6, 4), nx = q(10, 6), plaster = bake(PLASTER), cove = linear("#fff0d2");
    painted.grid(nx, nz, (i, j) => [TRAY * (2 * i / nx - 1), TOP, length * j / nz], [0, -1, 0], plaster);
    for (const s of [-1, 1]) {
      const along = bays * q(8, 4), across = q(4, 2);
      painted.grid(across, along, (i, j) => [s * (TRAY + (HALF - TRAY) * i / across), SOFFIT, length * j / along], [0, -1, 0], plaster);
      painted.grid(1, 2, (i, j) => [s * TRAY, SOFFIT + (TOP - SOFFIT) * j / 2, length * i], [-s, 0, 0], (_p, _n, _i, j) => tint(cove, 0.7 + 0.26 * j));
      painted.grid(1, 1, (i, j) => [s * (TRAY + 0.028 * i), SOFFIT - 0.003, length * j], [0, -1, 0], plain(BRASS, 0.95));
      painted.grid(1, 1, (i, j) => [s * (1.16 + 0.012 * i), TOP - 0.003, length * j], [0, -1, 0], plain("#c9b596", 0.9));
      for (const end of [0, 1]) painted.grid(1, 1, (i, j) => [s * (TRAY + (HALF - TRAY) * i), SOFFIT + (TOP - SOFFIT) * j, length * end], [0, 0, end * 2 - 1], plain(PLASTER, 0.82));
    }
    const rim = q(24, 12), dots = q(10, 6);
    const oval = (i: number, k: number, z: number, y: number, wide: number): V => {
      const a = i / rim * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
      return [wide * k * Math.sign(c) * Math.sqrt(Math.abs(c)), y, z + 0.3 * pitch * k * Math.sign(s) * Math.sqrt(Math.abs(s))];
    };
    for (let b = 0; b < bays; b++) {
      const z = (b + 0.5) * pitch;
      const wide = b % 2 ? 0.075 : 0.46, inner = b % 2 ? 0 : 0.88;
      painted.grid(rim, 1, (i, j) => oval(i, inner + (1 - inner) * j, z, 3.28, wide), [0, -1, 0], plain("#fff3dc", 1.1));
      painted.grid(rim, 1, (i, j) => oval(i, 1, z, 3.28 + 0.065 * j, wide), i => { const p = oval(i, 1, 0, 0, wide); return unit(p[0], 0, p[2]); }, plain(BRASS, 0.9));
      for (const x of [-1.97, 1.97]) for (const along of [-0.24, 0.24]) {
        const spot = (i: number, r: number, y: number): V => [x + r * Math.cos(i / dots * Math.PI * 2), y, z + along * pitch + r * Math.sin(i / dots * Math.PI * 2)];
        painted.grid(dots, 1, (i, j) => spot(i, 0.052 * j, SOFFIT - 0.004), [0, -1, 0], (_p, _n, _i, j) => (j ? [1, 0.86, 0.62] : [1, 0.99, 0.93]));
        painted.grid(dots, 1, (i, j) => spot(i, 0.052 + 0.02 * j, SOFFIT - 0.004), [0, -1, 0], plain(BRASS, 0.8));
      }
      if (!b) continue;
      const at = b * pitch, oak = bake(OAK);
      wood.grid(q(6, 2), 1, (i, j) => [TRAY * (2 * i / q(6, 2) - 1), 3.25, at - 0.06 + 0.12 * j], [0, -1, 0], oak);
      for (const f of [-1, 1]) wood.grid(q(6, 2), 1, (i, j) => [TRAY * (2 * i / q(6, 2) - 1), 3.25 + 0.095 * j, at + 0.06 * f], [0, 0, f], plain(OAK, 0.95));
    }
  }
  for (const s of [-1, 1]) for (let b = 0; b <= bays; b++) {
    const wall = side(s);
    wall.pier(Math.max(0, b * pitch - PIER), Math.min(length, b * pitch + PIER));
    if (b < bays) wall.bay(b);
  }
  /** One wall, worked in (depth out from the wall plane, height, z). */
  function side(s: number) {
    /** Goods are modelled small. `scaled` enlarges one about its foot, with less depth where the niche is shallow. */
    let zoom = { k: 1, deep: 1, y: 0, z: 0 };
    const at = (d: number, y: number, z: number): V => zoom.k === 1 ? [s * (HALF - d), y, z]
      : [s * (HALF - Math.min(GLASS - 0.008, Math.max(BACK + 0.004, 0.128 + (d - 0.128) * zoom.deep))), zoom.y + (y - zoom.y) * zoom.k, zoom.z + (z - zoom.z) * zoom.k];
    const scaled = (k: number, z: number, y: number, make: () => void, deep = 1.08) => {
      zoom = { k, deep, y, z };
      make();
      zoom = { k: 1, deep: 1, y: 0, z: 0 };
    };
    const dir = (d: number, y: number, z: number): V => [-s * d, y, z];
    /** A flat patch from corner `a` to `b` one way and to `c` the other. */
    const patch = (to: Sheet, a: V, b: V, c: V, n: V, nu: number, nv: number, paint: Paint) => to.grid(nu, nv, (i, j) => {
      const u = i / nu, v = j / nv, k = (axis: 0 | 1 | 2) => a[axis] + (b[axis] - a[axis]) * u + (c[axis] - a[axis]) * v;
      return at(k(0), k(1), k(2));
    }, dir(n[0], n[1], n[2]), paint);
    /** A bar with no back; `lean` slides its top along z. */
    const bar = (d0: number, d1: number, y0: number, y1: number, z0: number, z1: number, paint: Paint, base = true, lean = 0, top = paint) => {
      patch(painted, [d1, y0, z0], [d1, y0, z1], [d1, y1, z0 + lean], [1, 0, 0], 1, 1, paint);
      patch(painted, [d0, y1, z0 + lean], [d0, y1, z1 + lean], [d1, y1, z0 + lean], [0, 1, 0], 1, 1, top);
      if (base) patch(painted, [d0, y0, z0], [d0, y0, z1], [d1, y0, z0], [0, -1, 0], 1, 1, paint);
      patch(painted, [d0, y0, z0], [d1, y0, z0], [d0, y1, z0 + lean], [0, 0, -1], 1, 1, paint);
      patch(painted, [d0, y0, z1], [d1, y0, z1], [d0, y1, z1 + lean], [0, 0, 1], 1, 1, paint);
    };
    // Goods carry their own studio light: a strip above and in front, a highlight, and a darker foot.
    const ware = (hex: string, foot: number): Paint => {
      const c = linear(hex);
      return (p, n) => {
        const out = -s * n[0], shine = Math.max(0, out * 0.6 + n[1] * 0.74 + n[2] * 0.3) ** 14;
        const e = (0.56 + 0.34 * Math.max(0, n[1]) + 0.32 * Math.max(0, out) + 0.07 * n[2]) * (0.7 + 0.3 * ramp(0, 0.07, p[1] - foot));
        return tint(c, e, 0.12 * shine);
      };
    };
    /** Turned shapes: [radius, height] from the foot up, one colour per band. */
    const turned = (z: number, y: number, profile: readonly (readonly [number, number])[], colors: readonly string[], segments: number, d = 0.128, foot = y) => {
      for (let k = 0; k + 1 < profile.length; k++) {
        const [r0, h0] = profile[k]!, [r1, h1] = profile[k + 1]!, rise = unit(h1 - h0, r0 - r1, 0);
        const angle = (i: number) => i / segments * Math.PI * 2;
        painted.grid(segments, 1, (i, j) => {
          const r = j ? r1 : r0;
          return at(d + r * Math.cos(angle(i)), y + (j ? h1 : h0), z + r * Math.sin(angle(i)));
        }, i => dir(rise[0] * Math.cos(angle(i)), rise[1], rise[0] * Math.sin(angle(i))), ware(colors[k % colors.length]!, foot));
      }
    };
    const ground = (z: number, y: number, rz: number, rd = 0.105) => {
      const segments = q(8, 4);
      shadow.grid(segments, 1, (i, j) => {
        const a = i / segments * Math.PI * 2;
        return at(0.128 + j * rd * Math.cos(a), y + 0.003, z + j * rz * Math.sin(a));
      }, [0, 1, 0], (_p, _n, _i, j) => [0.09, 0.045, 0.02, j ? 0 : 0.62]);
    };
    const berries = (z: number, y: number, r: number, count: number, color: string) => {
      for (let i = 0; i < count; i++) {
        const a = i / count * Math.PI * 2 + 0.4;
        turned(z + r * Math.sin(a), y, [[0.013, 0], [0.015, 0.012], [0, 0.024]], [color], 4, 0.128 + r * Math.cos(a), y - 0.05);
      }
    };
    const cake = (z: number, y: number, rand: Rand) => {
      const round = q(12, 6), icing = pick(rand, ["#f7e7d3", "#5a3020", "#f0c3bd", "#dfe3bd"]);
      turned(z, y, [[0.056, 0], [0.013, 0.024], [0.013, 0.07], [0.108, 0.094], [0.084, 0.094]], [BRASS], round);
      turned(z, y + 0.094, [[0.088, 0], [0.088, 0.074], [0.078, 0.084], [0, 0.084]], [icing, icing, icing === "#5a3020" ? "#6d3c28" : CREAM], round);
      berries(z, y + 0.178, 0.054, q(6, 3), pick(rand, ["#c02a34", "#53355f", "#e69a35"]));
      ground(z, y, 0.1);
    };
    const tart = (z: number, y: number, rand: Rand) => {
      turned(z, y, [[0.07, 0], [0.096, 0.034], [0.086, 0.038], [0, 0.036]], ["#c78443", "#dba35e", pick(rand, ["#f2d183", "#a93440", "#f4e3c0"])], q(10, 6));
      berries(z, y + 0.034, 0.047, q(5, 3), pick(rand, ["#c02a34", "#53355f", "#8aa044"]));
      ground(z, y, 0.12);
    };
    const macarons = (z: number, y: number, rand: Rand) => {
      const shades = ["#e9a7a4", "#b9c78c", "#e8c069", "#c9a0c4", "#a86a48", "#f0dcc0"], first = Math.floor(rand() * 6), r = 0.047;
      for (let i = 0; i < 3; i++) {
        const c = shades[(first + i) % 6]!, foot = y + i * 0.04, shell: readonly (readonly [number, number])[] = low
          ? [[r * 0.86, 0], [r, 0.02], [r * 0.8, 0.04], [0, 0.04]] : [[r * 0.84, 0], [r, 0.014], [r, 0.025], [r * 0.8, 0.04], [0, 0.041]];
        turned(z + (i % 2) * 0.007, foot, shell, low ? [c] : [c, CREAM, c, c], q(8, 6), 0.128, y);
      }
      ground(z, y, 0.075, 0.075);
    };
    const parfait = (z: number, y: number, rand: Rand) => {
      turned(z, y, [[0.024, 0], [0.034, 0.045], [0.039, 0.095], [0.024, 0.125], [0, 0.137]],
        [pick(rand, ["#a8323c", "#6a3a26", "#d99a3c"]), CREAM, pick(rand, ["#eab9ac", "#e6d59b"]), "#fffaf0"], q(8, 6));
      ground(z, y, 0.06, 0.06);
    };
    const eclairs = (z: number, y: number, rand: Rand) => {
      const glaze = pick(rand, ["#54291b", "#e7a49c", "#d9a44c"]), arc = q(4, 3), count = q(4, 3);
      for (let i = 0; i < count; i++) {
        const mid = z + (i - (count - 1) / 2) * 0.064, a = (k: number) => Math.PI * k / arc;
        const turn = (k: number, j: number): V => at(j ? 0.21 : 0.05, y + 0.012 + 0.036 * Math.sin(a(k)), mid + 0.025 * Math.cos(a(k)));
        const dough = ware("#c98a4b", y), top = ware(glaze, y - 0.05);
        painted.grid(arc, 1, turn, k => dir(0, Math.sin(a(k)) + 0.01, Math.cos(a(k))), (p, n, k, j) => (n[1] > 0.6 ? top : dough)(p, n, k, j));
        painted.grid(arc, 1, (k, j) => (j ? turn(k, 1) : at(0.215, y + 0.012, mid)), dir(1, 0, 0), dough);
      }
      ground(z, y, 0.15);
    };
    const gift = (z: number, y: number, rand: Rand) => {
      const [box, ribbon] = pick(rand, [["#f3e4cf", "#a8323c"], ["#58735f", "#ecd9a6"], ["#d8a79a", "#fbf3e6"], ["#3f4a63", "#dcb36c"]] as const);
      const w = 0.075 + rand() * 0.03, h = 0.07 + rand() * 0.07, r = ware(ribbon, y - 0.05);
      bar(0.05, 0.2, y, y + h, z - w, z + w, ware(box, y), false);
      patch(painted, [0.202, y, z - 0.011], [0.202, y, z + 0.011], [0.202, y + h, z - 0.011], [1, 0, 0], 1, 1, r);
      patch(painted, [0.05, y + h + 0.002, z - 0.011], [0.05, y + h + 0.002, z + 0.011], [0.202, y + h + 0.002, z - 0.011], [0, 1, 0], 1, 1, r);
      for (const f of [-1, 1]) patch(painted, [0.12, y + h, z], [0.12, y + h + 0.036, z + f * 0.045], [0.15, y + h, z + f * 0.012], unit(0.8, 0.6, 0), 1, 1, r);
      ground(z, y, w + 0.05, 0.12);
    };
    const CLOTH = ["#8d3b32", "#2f4a55", "#d9b36a", "#4d6b57", "#e7d8bd", "#6b4a63", "#b86b45", "#27364d", "#c9a9a0"];
    const spines = (z: number, y: number, rand: Rand, width: number) => {
      const count = q(7, 6);
      let from = z - width * 0.4;
      for (let i = 0; i < count; i++) {
        const thick = width * (0.085 + rand() * 0.04), h = 0.2 + rand() * 0.1, front = 0.185 + rand() * 0.03, lean = i === count - 1 ? -0.03 : 0;
        bar(0.03, front, y, y + h, from - lean, from - lean + thick - 0.003, ware(pick(rand, CLOTH), y), false, lean, ware(CREAM, y));
        if (!low) patch(painted, [front + 0.002, y + h * 0.76, from - lean * 0.24], [front + 0.002, y + h * 0.76, from - lean * 0.24 + thick - 0.003],
          [front + 0.002, y + h * 0.79, from - lean * 0.21], [1, 0, 0], 1, 1, ware("#e8c883", y - 0.1));
        from += thick;
      }
    };
    const pile = (z: number, y: number, rand: Rand) => {
      let foot = y;
      for (let i = 0; i < 3; i++) {
        const w = 0.125 - i * 0.014, h = 0.026 + rand() * 0.016, shift = (rand() - 0.5) * 0.02;
        bar(0.045, 0.215 - i * 0.01, foot, foot + h, z - w + shift, z + w + shift, ware(pick(rand, CLOTH), y), false);
        foot += h;
      }
      ground(z, y, 0.17, 0.12);
      return foot;
    };
    /** A book facing out with an abstract cover: a sun over a band of colour, and no lettering. */
    const cover = (z: number, y: number, rand: Rand) => {
      const base = ware(pick(rand, CLOTH), y), sun = pick(rand, ["#f1c56b", "#f3e6cd", "#dd7f5a"]), w = 0.095;
      bar(0.09, 0.115, y, y + 0.27, z - w, z + w, base, false);
      patch(painted, [0.118, y + 0.02, z - w + 0.014], [0.118, y + 0.02, z + w - 0.014], [0.118, y + 0.1, z - w + 0.014], [1, 0, 0], 1, 1, ware(pick(rand, CLOTH), y - 0.1));
      painted.grid(q(10, 8), 1, (i, j) => at(0.118, y + 0.175 + j * 0.042 * Math.sin(i / q(5, 4) * Math.PI), z + j * 0.042 * Math.cos(i / q(5, 4) * Math.PI)), dir(1, 0, 0), ware(sun, y - 0.1));
      ground(z, y, 0.13, 0.08);
    };
    const openBook = (z: number, y: number) => {
      bar(0.05, 0.2, y, y + 0.045, z - 0.13, z + 0.13, ware(OAK, y), false);
      for (const f of [-1, 1]) painted.grid(4, 1, (i, j) => {
        const u = i / 4;
        return at(0.19 - 0.13 * j, y + 0.052 + 0.1 * j + 0.022 * Math.sin(Math.PI * Math.sqrt(u)), z + f * 0.155 * u);
      }, i => { const n = unit(0.6, 0.8, f * (i / 4 - 0.35) * 0.7); return dir(n[0], n[1], n[2]); }, ware("#fff6e6", y));
      ground(z, y, 0.17, 0.12);
    };
    const vase = (z: number, y: number, rand: Rand) => {
      const bloom = pick(rand, ["#f3c4c0", "#fff3e2", "#e58f7b"]);
      turned(z, y, [[0.034, 0], [0.058, 0.05], [0.05, 0.1], [0.018, 0.14], [0.024, 0.16]], [pick(rand, ["#e9e0d2", "#7f9a93", "#b9684a"])], q(10, 6));
      for (let i = 0; i < 4; i++) {
        const reach = (i - 1.5) * 0.07, h = 0.13 + rand() * 0.09;
        patch(painted, [0.128, y + 0.155, z - 0.002], [0.128, y + 0.155, z + 0.003], [0.15, y + 0.155 + h, z + reach], [1, 0, 0], 1, 1, ware("#6b4c34", y));
        for (const k of [0.55, 0.8, 1]) {
          const r = 0.013 + rand() * 0.007, by = y + 0.155 + h * k, bz = z + reach * k;
          patch(painted, [0.155, by - r, bz], [0.155, by, bz + r], [0.155, by, bz - r], [1, 0, 0], 1, 1, ware(bloom, y));
        }
      }
      ground(z, y, 0.08, 0.08);
    };
    /** Niche surfaces glow under the nearest light strip above them. */
    const inside = (hex: string, strips: readonly number[]): Paint => {
      const c = linear(hex);
      return p => tint(c, 0.5 + 0.7 * strips.reduce((most, y) => (p[1] <= y + 1e-3 ? Math.max(most, Math.exp((p[1] - y) / 0.24)) : most), 0));
    };
    const pane = (y0: number, y1: number, z0: number, z1: number) =>
      patch(glass, [GLASS, y0, z0], [GLASS, y0, z1], [GLASS, y1, z0], [1, 0, 0], q(8, 4), 1, p =>
        [1, 0.96, 0.88, 0.015 + 0.07 * Math.max(0, Math.sin(p[2] * 2.3 + p[1] * 1.4)) ** 3]);
    /** A framed picture in three layers of relief: a sun over two hills, with no lettering. */
    const relief = (z: number, y0: number, y1: number, books: boolean, rand: Rand) => {
      const w = 0.4, n = q(12, 6), round = q(16, 10), h = y1 - y0;
      const [sky, sun, far, near] = pick<readonly [string, string, string, string]>(rand, books
        ? [["#e6dcc6", "#c9774f", "#6f8a80", "#2f4a4d"], ["#31475a", "#ecd6a4", "#7690a0", "#d9cbb0"]]
        : [["#f3e2d0", "#c7705a", "#dda58c", "#8a4a3c"], ["#e9ddc3", "#d99a4e", "#b9b48c", "#6f7355"]]);
      bar(BACK, 0.04, y0 - 0.02, y1 + 0.02, z - w - 0.02, z + w + 0.02, plain(BRONZE, 1.1));
      patch(painted, [0.042, y0, z - w], [0.042, y0, z + w], [0.042, y1, z - w], [1, 0, 0], 1, 2, (_p, _n, _i, j) => tint(linear(sky), 0.82 + 0.13 * j));
      painted.grid(round, 1, (i, j) => at(0.05, y0 + h * 0.68 + j * 0.13 * Math.sin(i / round * Math.PI * 2), z - 0.1 + j * 0.13 * Math.cos(i / round * Math.PI * 2)), dir(1, 0, 0), plain(sun, 0.98));
      for (const [d, hex, high, phase] of [[0.058, far, 0.46, 0.5], [0.07, near, 0.28, 2.6]] as const)
        painted.grid(n, 1, (i, j) => at(d, y0 + j * h * (high + 0.13 * Math.sin(phase + i / n * 4)), z - w + 2 * w * i / n), dir(1, 0, 0), (_p, _n, _i, j) => tint(linear(hex), 0.74 + 0.24 * j));
    };
    /** A picture over a stepped plinth, between two stacks of shelves. Detailed pieces go in while the window's triangle share lasts. */
    const shelves = (z0: number, z1: number, books: boolean, rand: Rand, spare: () => number) => {
      const levels = [1.26, SILL + 0.012, 1.84], a = z0 + 0.035, b = z1 - 0.035, mid = (a + b) / 2, half = 0.52;
      const lining = inside(books ? pick(rand, ["#6a4c39", "#4b5d56", "#6d5846"]) : pick(rand, ["#a98270", "#8f8b74", "#a3796c"]), [1.24, 1.82, HEAD]);
      const brass = bake(BRASS), board = plain(books ? OAK : "#e8dcc8", 0.9);
      bar(0, TRIM, SILL - 0.04, SILL, z0, z1, brass); bar(0, TRIM, HEAD, HEAD + 0.04, z0, z1, brass);
      bar(FACE - 0.01, TRIM, SILL, HEAD, z0, a, brass); bar(FACE - 0.01, TRIM, SILL, HEAD, b, z1, brass);
      patch(painted, [BACK, SILL, a], [BACK, SILL, b], [BACK, HEAD, a], [1, 0, 0], 2, q(12, 6), lining);
      for (const [z, f] of [[a, 1], [b, -1]] as const) patch(painted, [BACK, SILL, z], [FACE, SILL, z], [BACK, HEAD, z], [0, 0, f], 1, q(6, 3), lining);
      patch(painted, [BACK, SILL + 0.012, a], [BACK, SILL + 0.012, b], [FACE, SILL + 0.012, a], [0, 1, 0], 1, 1, board);
      patch(painted, [BACK, HEAD - 0.004, a], [BACK, HEAD - 0.004, b], [FACE, HEAD - 0.004, a], [0, -1, 0], 1, 1, plain("#fff2d8", 1.15));
      const stacks = [[a, mid - half], [mid + half, b]] as const;
      for (const [from, to] of stacks) {
        for (const y of [1.26, 1.84]) {
          bar(BACK, 0.232, y - 0.018, y, from, to, board);
          patch(painted, [0.2, y - 0.02, from], [0.2, y - 0.02, to], [0.226, y - 0.02, from], [0, -1, 0], 1, 1, plain("#fff2d8", 1.2));
        }
        const post = from === a ? to : from;
        bar(BACK, 0.11, SILL, HEAD, post - 0.008, post + 0.008, plain(BRASS, 0.85), false);
      }
      const base = SILL + 0.012, step = base + 0.1, top = base + 0.24, tier = ware(books ? "#b7946d" : "#eadfce", base);
      relief(mid, 1.24, 2.26, books, rand);
      bar(0.02, 0.236, base, step, mid - 0.46, mid + 0.46, tier, false);
      bar(0.02, 0.215, step, top, mid - 0.2, mid + 0.2, tier, false);
      if (books) {
        scaled(1.75, mid, top, () => cover(mid, top, rand));
        scaled(1.05, mid - 0.335, step, () => pile(mid - 0.335, step, rand));
        scaled(1.3, mid + 0.335, step, () => vase(mid + 0.335, step, rand));
      } else {
        scaled(1.75, mid, top, () => cake(mid, top, rand));
        for (const f of [-1, 1]) scaled(1.15, mid + f * 0.335, step, () => gift(mid + f * 0.335, step, rand));
      }
      const across = 2, reserve = books ? q(84, 60) : q(40, 32);
      let left = across * 6;
      levels.forEach((y, level) => stacks.forEach(([from, to], stack) => { // eye level first, so it gets the detailed pieces
        const gap = (to - from) / across;
        for (let i = 0; i < across; i++) {
          left--;
          const z = from + gap * (i + 0.5), turn = (i * 2 + stack * 4 + level * 3) % 7, fits = (cost: number) => spare() > cost + left * reserve;
          const put = (k: number, make: () => void, deep?: number) => scaled(k, z, y, make, deep);
          if (books) {
            if (turn === 1 || turn === 5) put(1.5, () => cover(z, y, rand));
            else if (turn === 4) put(1.35, () => pile(z, y, rand));
            else if (turn === 6) put(1.25, () => openBook(z, y));
            else put(1.35, () => spines(z, y, rand, gap / 1.35));
          } else if (turn === 0 && fits(q(248, 132))) put(1.5, () => cake(z, y, rand));
          else if (turn === 2 && fits(q(176, 94))) put(2.3, () => macarons(z, y, rand), 2);
          else if (turn === 5 && fits(q(118, 70))) put(1.7, () => tart(z, y, rand));
          else if (turn === 3 && fits(q(130, 90))) put(1.9, () => { parfait(z - 0.055, y, rand); parfait(z + 0.055, y, rand); }, 1.9);
          else if (turn === 4 && fits(q(60, 50))) put(1.45, () => eclairs(z, y, rand));
          else put(1.6, () => gift(z, y, rand));
        }
      }));
      pane(SILL, HEAD, a, b);
    };
    /** Three arched vitrines, one piece on a plinth in each. */
    const arches = (z0: number, z1: number, books: boolean, rand: Rand) => {
      const width = (z1 - z0) / 3, half = Math.min(0.34, width * 0.36), sill = 0.98, spring = 1.82, arc = q(14, 8);
      const face = bake(STONE), panel = books ? wood : stone, skin = books ? bake(OAK) : face;
      const lining = inside(pick(rand, books ? ["#4b5d56", "#6a4c39"] : ["#a98270", "#9c8a68", "#8f8b74"]), [spring + half * 0.8]);
      patch(panel, [FACE, SILL - 0.04, z0], [FACE, SILL - 0.04, z1], [FACE, sill, z0], [1, 0, 0], q(6, 3), 1, skin);
      for (let n = 0; n < 3; n++) {
        const left = z0 + width * n, mid = left + width / 2;
        for (const [from, to] of [[left, mid - half], [mid + half, left + width]] as const)
          patch(panel, [FACE, sill, from], [FACE, sill, to], [FACE, HEAD + 0.04, from], [1, 0, 0], 1, q(4, 2), skin);
        const turn = (i: number) => Math.PI * (1 - i / arc);
        panel.grid(arc, 1, (i, j) => at(FACE, j ? HEAD + 0.04 : spring + half * Math.sin(turn(i)), mid + half * Math.cos(turn(i))), dir(1, 0, 0), skin);
        /** The opening's outline: foot, up one side, over the arch and down. `grow` widens it. */
        const line = (i: number, grow: number, d: number) => i === 0 || i === arc + 2
          ? at(d, sill, mid + (i ? 1 : -1) * (half + grow))
          : at(d, spring + (half + grow) * Math.sin(turn(i - 1)), mid + (half + grow) * Math.cos(turn(i - 1)));
        painted.grid(arc + 2, 1, (i, j) => line(i, j * 0.022, FACE + 0.006), dir(1, 0, 0), bake(BRASS));
        painted.grid(arc + 2, 1, (i, j) => line(i, 0, j ? FACE + 0.006 : BACK), i => {
          const a = turn(Math.min(arc, Math.max(0, i - 1)));
          return dir(0, -Math.sin(a), -Math.cos(a));
        }, lining);
        patch(painted, [BACK, sill, mid - half], [BACK, sill, mid + half], [BACK, spring + half, mid - half], [1, 0, 0], 2, q(8, 4), lining);
        patch(painted, [BACK, sill, mid - half], [BACK, sill, mid + half], [FACE + 0.006, sill, mid - half], [0, 1, 0], 1, 1, plain("#f4e8d8", 0.9));
        const top = sill + 0.26;
        bar(0.02, 0.24, sill, top, mid - 0.2, mid + 0.2, ware(books ? "#b7946d" : "#eadfce", sill), false);
        ground(mid, sill, 0.27, 0.12);
        if (n === 1) scaled(1.65, mid, top, () => vase(mid, top, rand));
        else if (!books) scaled(n ? 2.4 : 1.8, mid, top, () => (n ? macarons : cake)(mid, top, rand), n ? 2 : 1.08);
        else if (n) scaled(1.35, mid, top, () => openBook(mid, top));
        else scaled(1.4, mid, top, () => cover(mid, pile(mid, top, rand), rand));
        pane(sill, spring + half, mid - half, mid + half);
      }
    };
    return {
      /** Reeded oak between bays; an end one closes the wall's thickness. */
      pier(z0: number, z1: number) {
        const reeds = Math.max(2, Math.round((z1 - z0) / q(0.093, 0.14))), arc = q(3, 2), tall = q(5, 3), w = (z1 - z0) / reeds, oak = bake("#a98863");
        for (let r = 0; r < reeds; r++) wood.grid(arc, tall, (i, j) =>
          at(0.262 + 0.03 * Math.sin(Math.PI * i / arc), 0.13 + (SOFFIT - 0.13) * j / tall, z0 + w * (r + i / arc)),
        i => { const n = unit(0.35 + Math.sin(Math.PI * i / arc), 0, -Math.cos(Math.PI * i / arc)); return dir(n[0], n[1], n[2]); }, oak);
        bar(0, 0.296, 0, 0.13, z0, z1, bake(BRONZE), false);
        bar(0.25, 0.296, 2.99, 3.02, z0, z1, bake(BRASS));
        for (const [z, f] of [[z0, -1], [z1, 1]] as const) if (z === 0 || z === length)
          patch(wood, [0, 0.13, z], [0.262, 0.13, z], [0, SOFFIT, z], [0, 0, f], 1, 1, plain(OAK, 0.9));
      },
      bay(b: number) {
        const z0 = b * pitch + PIER, z1 = (b + 1) * pitch - PIER, slot = b * 2 + (s > 0 ? 1 : 0), rand = mulberry(slot * 7919 + 23);
        // Sweets thin out and books take over along the walk; every third window is a set of arches.
        const books = (slot * 0.618034 + 0.5) % 1 <= (b + 0.5) / bays, arched = (b + (s > 0 ? 1 : 0)) % 3 === 2;
        const start = triangles(), spare = () => q(1500, 860) - (triangles() - start);
        const dado = books ? wood : stone, joint = plain(BRONZE, 0.7);
        patch(painted, [0.235, 0, z0], [0.235, 0, z1], [0.235, 0.14, z0], [1, 0, 0], 1, 1, bake(BRONZE));
        patch(dado, [FACE, 0.13, z0], [FACE, 0.13, z1], [FACE, SILL - 0.04, z0], [1, 0, 0], q(8, 4), q(3, 2), bake(books ? OAK : STONE));
        patch(wood, [FACE, HEAD + 0.04, z0], [FACE, HEAD + 0.04, z1], [FACE, SOFFIT, z0], [1, 0, 0], q(10, 5), q(4, 2), bake(OAK));
        for (const k of [1 / 3, 2 / 3]) for (const [y0, y1] of [[0.13, SILL - 0.04], [HEAD + 0.04, SOFFIT]] as const) {
          const z = z0 + (z1 - z0) * k;
          patch(painted, [FACE + 0.002, y0, z - 0.003], [FACE + 0.002, y0, z + 0.003], [FACE + 0.002, y1, z - 0.003], [1, 0, 0], 1, 1, joint);
        }
        if (arched) arches(z0, z1, books, rand); else shelves(z0, z1, books, rand, spare);
      },
    };
  }
  const map = (texel: (u: number, v: number, size: number) => number) => {
    const size = q(256, 128), pixels = new Uint8Array(size * size * 4);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const k = Math.min(1, texel(x / size, y / size, 1 / size)), o = (y * size + x) * 4;
      pixels.set([255 * k, 255 * k ** 1.08, 255 * k ** 1.2, 255], o);
    }
    const texture = new T.DataTexture(pixels, size, size, T.RGBAFormat, T.UnsignedByteType, T.UVMapping,
      T.RepeatWrapping, T.RepeatWrapping, T.LinearFilter, T.LinearMipmapLinearFilter, q(8, 4), T.SRGBColorSpace);
    texture.generateMipmaps = true;
    texture.needsUpdate = true;
    return texture;
  };
  const group = new T.Group();
  group.name = "seibu-passage";
  const add = (name: string, from: Sheet, texture: Three.Texture | null, order = 0) => {
    const geometry = new T.BufferGeometry();
    geometry.setAttribute("position", new T.Float32BufferAttribute(from.position, 3));
    geometry.setAttribute("color", new T.Float32BufferAttribute(from.color, from.channels));
    if (texture) geometry.setAttribute("uv", new T.Float32BufferAttribute(from.uv, 2));
    geometry.setIndex(from.index);
    geometry.computeBoundingSphere();
    // The bake already holds the exposure, so the renderer's tone mapping stays off.
    const material = new T.MeshBasicMaterial({ vertexColors: true, map: texture, toneMapped: false, transparent: order > 0, depthWrite: order === 0 });
    const mesh = new T.Mesh(geometry, material);
    mesh.name = `seibu-passage-${name}`;
    mesh.renderOrder = order;
    group.add(mesh);
  };
  add("floor", floor, map(slabs));
  add("stone", stone, map(travertine));
  add("wood", wood, map(veneer));
  add("painted", painted, null);
  add("shadows", shadow, null, 1);
  add("glass", glass, null, 2);
  return group;
}
