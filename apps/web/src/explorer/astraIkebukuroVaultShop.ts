// The rooms behind the two lit windows of the vaulted North Link (astraIkebukuroVault.ts), 2026-12-23 JST: a gift shop
// 3.1 m deep and a small gallery of glazed ware. Both are modelled in full, in true perspective, but only as an optical
// recess: the solid PLATEAU piers behind the glass stay solid. A fragment is kept only where the eye's line to it passes
// through the window, and takes its depth from just behind the pane, so nothing opens, nothing can be entered and nothing
// shows from the hall beyond. Goods and furnishings are invented; no brand or tenant. One draw for both rooms.
import * as THREE from "three";
import { leafUV, paper, PAPERS, SCROLL } from "./astraIkebukuroVaultArt.ts";
import {
  apple, BRASS, BRONZE, CASES, CELADON, ENAMEL, GLOW, GOLD, GREEN, INK, IVORY, LAMP, METAL, type Mould, parcel, plate, print, PRINT, RED, STONE, TEAL, type V3,
  vaultPoint, WEST, WHITE,
} from "./astraIkebukuroVaultKit.ts";

/** Surfaces of this module's own, beside the kit's. */
const WOOD = 20, PARQUET = 21, LINEN = 22, WALL = 23, JAR = 24, LEAF = 25, RUG = 26;
const GLOBE: V3 = [1.7, 1.32, 0.86], RUST: V3 = [0.46, 0.17, 0.07], OAK: V3 = [0.4, 0.235, 0.115], WALNUT: V3 = [0.2, 0.105, 0.052], PALE: V3 = [0.56, 0.4, 0.235];
const REDS: readonly V3[] = [RED, [0.56, 0.1, 0.03], [0.42, 0.03, 0.03], [0.6, 0.2, 0.05]];
const GLAZES: readonly V3[] = [CELADON, IVORY, TEAL, GOLD, INK, RUST];

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
/** How far the frame stands inside each case's opening. */
const FRAME = 0.04;
/** Glass planes (t) and what can be seen through them: [south, north, foot, head]. */
const PANES = CASES.map(([a, b, h0, h1, depth]) => ({ t: depth + 0.002 - WEST, win: [a + FRAME, b - FRAME, h0, h1] as const }));
/** The rooms' shells: [south, north, floor, ceiling, depth behind the glass]. */
const ROOMS: ReadonlyArray<readonly [number, number, number, number, number]> = [[6.5, 10.93, 0, 2.62, 3.1], [24.16, 26.46, 0.9, 2.66, 1.5]];

/** A light: where, how strong, and for a spot the way it points and how tight it is. */
interface Light { p: V3; power: number; warm: V3; aim?: V3; tight?: number }
interface Block { lo: V3; hi: V3 }

/** Furnishes both rooms into one mould, noting what casts shadows and what stands on what. */
class Fitter {
  readonly blocks: Block[] = [];
  readonly lights: Light[] = [];
  /** Things standing on a surface: s, t, radius, height of the surface. */
  readonly feet: Array<readonly [number, number, number, number]> = [];
  /** First vertex of the second room. */
  split = 0;
  private readonly m: Mould;
  private readonly glass: number;
  private readonly wall: number;
  constructor(m: Mould, room: number) {
    this.m = m;
    this.glass = PANES[room]!.t;
    this.wall = CASES[room]![4] + 0.002;
  }
  /** t at z metres behind the glass, and the same as the lining's "metres proud of the wall". */
  readonly T = (z: number): number => this.glass - z;
  readonly D = (z: number): number => this.wall - z;
  box(s: [number, number], z: [number, number], h: [number, number], kind: number, tint: V3, bevel = 0.004, casts = false): void {
    const t: [number, number] = [this.T(z[1]), this.T(z[0])];
    this.m.box(s, t, h, kind, tint, bevel);
    if (casts) this.blocks.push({ lo: [s[0], t[0], h[0]], hi: [s[1], t[1], h[1]] });
  }
  /** A flat face with enough points to carry the light that falls on it. */
  face(a: V3, u: V3, v: V3, n: V3, kind: number, tint: V3, nu: number, nv: number): void {
    this.m.grid(nu, nv, kind, tint, (x, y) => ({ p: [a[0] + u[0] * x + v[0] * y, this.T(a[1] + u[1] * x + v[1] * y), a[2] + u[2] * x + v[2] * y], n: [n[0], -n[1], n[2]], st: [x, y] }));
  }
  foot(s: number, z: number, r: number, h: number): void { this.feet.push([s, this.T(z), r, h]); }
  turned(s: number, z: number, h: number, profile: ReadonlyArray<readonly [number, number]>, kind: number, tint: V3, sides = 14): void {
    const top = Math.max(...profile.map((p) => p[1]));
    this.m.lathe(s, this.T(z), profile.map(([r, y]): [number, number] => [r, h + y]), sides, kind, tint, [0, h + top * 0.45]);
  }
  jar(s: number, z: number, h: number, fill: V3, k = 1): void {
    this.turned(s, z, h, [[0.03 * k, 0], [0.039 * k, 0.008 * k], [0.039 * k, 0.082 * k], [0.03 * k, 0.096 * k]], JAR, fill, 10);
    this.turned(s, z, h, [[0.034 * k, 0.093 * k], [0.034 * k, 0.116 * k], [0.001, 0.119 * k]], METAL, BRASS, 10);
    this.m.box([s - 0.02 * k, s + 0.02 * k], [this.T(z - 0.0385 * k), this.T(z - 0.0405 * k)], [h + 0.028 * k, h + 0.066 * k], ENAMEL, IVORY, 0.001);
    this.foot(s, z, 0.04 * k, h);
  }
  tin(s: number, z: number, h: number, tall: number, skin: V3, band: V3): void {
    const r = 0.047;
    this.turned(s, z, h, [[r, 0], [r, tall]], ENAMEL, skin, 14);
    this.turned(s, z, h, [[r + 0.002, tall], [r + 0.002, tall + 0.028], [0.001, tall + 0.033]], METAL, BRASS, 14);
    this.turned(s, z, h, [[r + 0.001, tall * 0.25], [r + 0.001, tall * 0.6]], ENAMEL, band, 14);
    this.foot(s, z, r, h);
  }
  bottle(s: number, z: number, h: number, skin: V3, k = 1): void {
    this.turned(s, z, h, [[0.03 * k, 0], [0.034 * k, 0.01], [0.034 * k, 0.15 * k], [0.026 * k, 0.185 * k], [0.012 * k, 0.21 * k], [0.012 * k, 0.262 * k]], JAR, skin, 10);
    this.turned(s, z, h, [[0.0145 * k, 0.25 * k], [0.0145 * k, 0.285 * k], [0.001, 0.287 * k]], ENAMEL, RUST, 7);
    this.m.box([s - 0.021 * k, s + 0.021 * k], [this.T(z - 0.034 * k), this.T(z - 0.0355 * k)], [h + 0.045 * k, h + 0.115 * k], ENAMEL, IVORY, 0.001);
    this.foot(s, z, 0.034 * k, h);
  }
  bowls(s: number, z: number, h: number, n: number, glaze: V3, r = 0.07): void {
    // Of the bowls in a stack only the lowest shows more than its rim.
    for (let k = 0; k < n; k++) this.turned(s, z, h + k * 0.03, k ? [[r * 0.84, 0.048], [r, 0.078]] : [[r * 0.4, 0], [r * 0.42, 0.01], [r * 0.78, 0.028], [r * 0.97, 0.056], [r, 0.078]], ENAMEL, glaze, 14);
    this.m.lathe(s, this.T(z), [[r, h + (n - 1) * 0.03 + 0.078], [r * 0.9, h + (n - 1) * 0.03 + 0.052], [r * 0.5, h + (n - 1) * 0.03 + 0.03], [0.001, h + (n - 1) * 0.03 + 0.026]], 14, ENAMEL, glaze === IVORY ? CELADON : IVORY, [r * 1.6, h]);
    this.foot(s, z, r * 0.6, h);
  }
  vase(s: number, z: number, h: number, k: number, glaze: V3, slim = 1): void {
    this.turned(s, z, h, [[0.036, 0], [0.042, 0.008], [0.07 * slim, 0.075], [0.078 * slim, 0.13], [0.06 * slim, 0.19], [0.028, 0.232], [0.024, 0.262], [0.034, 0.286], [0.018, 0.255]].map(([r, y]): [number, number] => [r! * k, y! * k]), ENAMEL, glaze, 15);
    this.foot(s, z, 0.045 * k, h);
  }
  gift(s: number, z: number, h: number, w: number, deep: number, tall: number, wrap: number, band: V3): void {
    const D = this.D;
    // `parcel` measures from the wall outwards: far face first.
    parcel(this.m, s - w / 2, s + w / 2, D(z + deep / 2), D(z - deep / 2), h, h + tall, wrap, band);
    // A bow where the bands cross.
    const x = s - w / 2 + w * (wrap % 2 ? 0.3 : 0.5);
    this.m.box([x - 0.007, x + 0.007], [this.T(z + deep / 2), this.T(z - deep / 2)], [h + tall, h + tall + 0.003], ENAMEL, band, 0.001);
    for (const side of [-1, 1]) this.m.tube([[x, this.T(z), h + tall + 0.004], [x + side * 0.018, this.T(z + 0.004), h + tall + 0.02], [x + side * 0.034, this.T(z), h + tall + 0.016], [x + side * 0.026, this.T(z - 0.006), h + tall + 0.005], [x, this.T(z), h + tall + 0.004]], () => 0.0042, 3, ENAMEL, band);
    this.foot(s, z, Math.min(w, deep) * 0.5, h);
  }
  fruit(s: number, z: number, h: number, r: number, tint: V3, turn: number): void {
    apple(this.m, s, this.T(z), h + r * 0.8, r, tint, false, turn);
    this.foot(s, z, r * 0.7, h);
  }
  /** Branches in a vase: stems that fork and carry fans of ginkgo. */
  branches(s: number, z: number, h: number, reach: number, count: number, leaves: number, tint: V3, tint2: V3): void {
    const m = this.m;
    for (let i = 0; i < count; i++) {
      const a = i * 2.4 + 0.6, out = reach * (0.34 + 0.2 * ((i * 7) % 3) / 2), path = Array.from({ length: 6 }, (_, k): V3 => {
        const v = k / 5;
        return [s + Math.cos(a) * out * v ** 1.5, this.T(z + Math.sin(a) * out * 0.7 * v ** 1.5), h + reach * (0.95 - 0.1 * (i % 3)) * v];
      });
      m.tube(path, (k) => 0.0055 - 0.0035 * k, 5, ENAMEL, [0.11, 0.065, 0.035]);
      for (let k = 0; k < leaves; k++) {
        const v = 0.35 + 0.65 * (k + 0.5) / leaves, at = path[Math.min(5, Math.round(v * 5))]!, w = k * 2.4 + i, r = 0.034 + 0.012 * ((k * 5) % 3), tilt = 0.5 + 0.4 * Math.sin(k * 3.1 + i);
        const c: V3 = [at[0] + Math.cos(w) * 0.03, at[1] + Math.sin(w) * 0.026, at[2] + 0.016 * Math.sin(k * 2.2)], f = (k + i) % 3 ? tint : tint2;
        m.grid(5, 1, LEAF, f, (u, y) => {
          const b = (u - 0.5) * 2.1, x = Math.sin(b) * r * y, e = Math.cos(b) * r * y * (1 - 0.3 * Math.exp(-(((u - 0.5) / 0.09) ** 2)));
          return { p: [c[0] + x * Math.cos(w) - e * Math.sin(w) * 0.6, c[1] + x * Math.sin(w) + e * Math.cos(w) * 0.6, c[2] + e * tilt - 0.01 * y], n: [0.35 * Math.sin(w), 0.9, 0.45], st: [u, y] };
        });
      }
    }
  }
  pendant(s: number, z: number, h: number, r: number, ceiling: number, power: number): void {
    this.turned(s, z, h, Array.from({ length: 11 }, (_, k): [number, number] => { const a = (k / 10) * Math.PI; return [Math.max(0.001, Math.sin(a) * r), -Math.cos(a) * r]; }), LAMP, GLOBE, 20);
    this.turned(s, z, h, [[r * 0.42, r * 0.88], [r * 0.36, r * 1.1], [0.012, r * 1.22], [0.012, r * 1.5]], METAL, BRASS, 14);
    this.m.tube([[s, this.T(z), h + r * 1.4], [s, this.T(z), ceiling]], () => 0.0035, 5, METAL, BRONZE);
    this.lights.push({ p: [s, this.T(z), h], power, warm: [1, 0.8, 0.54] });
  }
  /** A brass spot in the ceiling, aimed at (s, z, h). */
  spot(s: number, z: number, ceiling: number, to: V3, power: number, tight = 7): void {
    this.turned(s, z, ceiling, [[0.045, -0.001], [0.047, -0.016], [0.036, -0.018], [0.03, -0.004]], METAL, BRASS, 14);
    this.turned(s, z, ceiling, [[0.029, -0.006], [0.001, -0.007]], LAMP, GLOBE, 12);
    const p: V3 = [s, this.T(z), ceiling - 0.02], aim: V3 = [to[0] - p[0], this.T(to[1]) - p[1], to[2] - p[2]], l = Math.hypot(...aim);
    this.lights.push({ p, power, warm: [1, 0.87, 0.68], aim: [aim[0] / l, aim[1] / l, aim[2] / l], tight });
  }
}

/** Inside faces of a room, tessellated for its light, and the reveal round the window. */
function shell(fit: Fitter, room: number, back: number, side: V3): void {
  const [a, b, h0, h1, z] = ROOMS[room]!, w = b - a, h = h1 - h0, [s0, s1, f, top] = PANES[room]!.win;
  fit.face([a, z, h0], [w, 0, 0], [0, 0, h], [0, -1, 0], back, room ? [0.2, 0.3, 0.27] : [0.62, 0.5, 0.36], 26, 14);
  fit.face([a, 0, h0], [0, z, 0], [0, 0, h], [1, 0, 0], WALL, side, 18, 14);
  fit.face([b, 0, h0], [0, z, 0], [0, 0, h], [-1, 0, 0], WALL, side, 18, 14);
  fit.face([a, 0, h0], [w, 0, 0], [0, z, 0], [0, 0, 1], room ? WOOD : PARQUET, room ? WALNUT : OAK, room ? 12 : 34, room ? 8 : 26);
  fit.face([a, 0, h1], [w, 0, 0], [0, z, 0], [0, 0, -1], WALL, [0.6, 0.53, 0.42], 18, 12);
  // Front wall seen from within, round the opening, and the opening's own thickness.
  for (const [x0, x1, y0, y1] of [[a, s0, h0, h1], [s1, b, h0, h1], [s0, s1, h0, f], [s0, s1, top, h1]] as const) {
    if (x1 - x0 > 0.001 && y1 - y0 > 0.001) fit.face([x0, 0.1, y0], [x1 - x0, 0, 0], [0, 0, y1 - y0], [0, 1, 0], WALL, side, 6, 3);
  }
  for (const [s, n] of [[s0, 1], [s1, -1]] as const) fit.face([s, 0, f], [0, 0.1, 0], [0, 0, top - f], [n, 0, 0], WOOD, WALNUT, 1, 6);
  fit.face([s0, 0, top], [s1 - s0, 0, 0], [0, 0.1, 0], [0, 0, -1], WOOD, WALNUT, 8, 1);
}

/** The gift shop: a display deck at the glass, an island under three globes, and fitted shelves on every wall. */
function giftShop(m: Mould): Fitter {
  const fit = new Fitter(m, 0), [a, b, , top, deep] = ROOMS[0]!, [s0, s1, sill] = PANES[0]!.win, c = (s0 + s1) / 2;
  shell(fit, 0, WALL, [0.045, 0.15, 0.135]);
  // Ceiling: walnut beams across, a cornice.
  for (let z = 0.45; z < deep; z += 0.62) fit.box([a, b], [z, z + 0.09], [top - 0.11, top], WOOD, WALNUT, 0.008);
  for (const [x0, x1] of [[a, a + 0.05], [b - 0.05, b]] as const) fit.box([x0, x1], [0.1, deep], [top - 0.17, top - 0.11], WOOD, WALNUT, 0.01);

  // ---- The deck behind the glass.
  fit.box([s0 - 0.02, s1 + 0.02], [0.012, 0.64], [0.02, sill - 0.03], WOOD, WALNUT, 0.004, true);
  fit.face([s0 - 0.02, 0.006, sill - 0.004], [s1 - s0 + 0.04, 0, 0], [0, 0.65, 0], [0, 0, 1], STONE, WHITE, 70, 13);
  fit.box([s0 - 0.02, s1 + 0.02], [0.004, 0.656], [sill - 0.03, sill - 0.005], METAL, BRASS, 0.003);
  const deck = sill - 0.004;
  // South: two raked crates of apples on linen, one taller than the other.
  for (const [s, z, lift, rows, cols] of [[s0 + 0.44, 0.19, 0.0, 2, 6], [s0 + 0.5, 0.45, 0.13, 2, 6]] as const) {
    const w = 0.76, d = 0.21, h = deck + lift;
    if (lift) fit.box([s - w / 2 + 0.03, s + w / 2 - 0.03], [z - 0.09, z + 0.1], [deck, h], WOOD, WALNUT, 0.004, true);
    for (const side of [-1, 1]) {
      fit.box([s - w / 2, s + w / 2], [z + side * d / 2 - 0.006, z + side * d / 2 + 0.006], [h + 0.008, h + 0.05], WOOD, PALE, 0.002);
      fit.box([s - w / 2, s + w / 2], [z + side * d / 2 - 0.006, z + side * d / 2 + 0.006], [h + 0.058, h + 0.086], WOOD, PALE, 0.002);
      fit.box([s + side * w / 2 - 0.007, s + side * w / 2 + 0.007], [z - d / 2, z + d / 2], [h, h + 0.1], WOOD, PALE, 0.002);
    }
    fit.box([s - w / 2, s + w / 2], [z - d / 2, z + d / 2], [h, h + 0.03], LINEN, IVORY, 0.004, true);
    for (let r = 0; r < rows; r++) for (let k = 0; k < cols; k++) {
      fit.fruit(s - w / 2 + 0.075 + k * 0.122 + (r % 2) * 0.012, z - 0.05 + r * 0.1, h + 0.034, 0.05, lift ? (k + r) % 4 === 1 ? GREEN : GOLD : REDS[(k * 5 + r) % 4]!, k * 0.37 + r);
    }
    for (let k = 0; k < 4; k++) fit.fruit(s - w / 2 + 0.16 + k * 0.125, z, h + 0.108, 0.047, lift ? GOLD : REDS[(k * 3 + 1) % 4]!, k * 0.61);
  }
  // Middle: gifts on round plinths, a glass-domed apple.
  for (const [s, z, r, h] of [[c - 0.36, 0.38, 0.17, 0.2], [c + 0.02, 0.22, 0.15, 0.07], [c + 0.4, 0.4, 0.18, 0.12]] as const) {
    fit.turned(s, z, deck, [[r, 0], [r, h - 0.012], [r - 0.006, h - 0.004], [r - 0.012, h], [0.001, h]], ENAMEL, h > 0.15 ? TEAL : h > 0.1 ? IVORY : CELADON, 30);
    fit.turned(s, z, deck, [[r + 0.002, 0.01], [r + 0.002, 0.018]], METAL, BRASS, 30);
    fit.foot(s, z, r, deck);
    fit.blocks.push({ lo: [s - r * 0.75, fit.T(z + r * 0.75), deck], hi: [s + r * 0.75, fit.T(z - r * 0.75), deck + h] });
  }
  fit.gift(c - 0.38, 0.39, deck + 0.2, 0.2, 0.15, 0.1, 0, RED); fit.gift(c - 0.36, 0.38, deck + 0.3, 0.14, 0.11, 0.08, 5, GOLD);
  fit.gift(c + 0.42, 0.41, deck + 0.12, 0.24, 0.17, 0.09, 3, INK); fit.gift(c + 0.4, 0.4, deck + 0.21, 0.18, 0.13, 0.1, 9, RED); fit.gift(c + 0.42, 0.4, deck + 0.31, 0.11, 0.09, 0.07, 14, GOLD);
  fit.gift(c - 0.17, 0.12, deck, 0.13, 0.1, 0.06, 12, TEAL); fit.gift(c + 0.23, 0.13, deck, 0.15, 0.11, 0.05, 2, RED);
  fit.turned(c + 0.02, 0.22, deck + 0.07, [[0.05, 0], [0.046, 0.008], [0.009, 0.014], [0.009, 0.05], [0.06, 0.064], [0.062, 0.07], [0.001, 0.071]], METAL, BRASS, 20);
  fit.fruit(c + 0.02, 0.22, deck + 0.142, 0.058, RED, 0.4);
  // North: tea things on a tray, stacked bowls, a tall flask.
  const n = s1 - 0.52;
  fit.box([n - 0.28, n + 0.16], [0.09, 0.35], [deck, deck + 0.014], WOOD, WALNUT, 0.005); fit.foot(n - 0.06, 0.22, 0.19, deck);
  fit.turned(n - 0.14, 0.23, deck + 0.014, [[0.04, 0], [0.062, 0.02], [0.074, 0.06], [0.06, 0.1], [0.03, 0.112], [0.028, 0.12], [0.01, 0.126], [0.012, 0.142], [0.001, 0.148]], ENAMEL, TEAL, 22);
  m.tube([[n - 0.08, fit.T(0.22), deck + 0.064], [n - 0.04, fit.T(0.21), deck + 0.088], [n - 0.018, fit.T(0.205), deck + 0.122]], (k) => 0.013 - 0.006 * k, 8, ENAMEL, TEAL);
  m.tube(Array.from({ length: 9 }, (_, k): V3 => { const w = (k / 8) * Math.PI; return [n - 0.14 + Math.cos(w) * 0.062, fit.T(0.23), deck + 0.1 + Math.sin(w) * 0.092]; }), () => 0.005, 6, METAL, BRASS);
  for (const [x, z, g] of [[0.03, 0.16, IVORY], [0.1, 0.27, CELADON]] as const) fit.turned(n + x, z, deck + 0.014, [[0.02, 0], [0.032, 0.02], [0.035, 0.055], [0.031, 0.052], [0.001, 0.018]], ENAMEL, g, 16);
  fit.box([n - 0.3, n + 0.36], [0.43, 0.6], [deck, deck + 0.12], WOOD, WALNUT, 0.004, true);
  fit.bowls(n - 0.2, 0.51, deck + 0.12, 4, CELADON); fit.bowls(n - 0.02, 0.52, deck + 0.12, 2, INK); fit.bowls(n + 0.14, 0.51, deck + 0.12, 3, IVORY, 0.062);
  fit.vase(n + 0.29, 0.5, deck + 0.12, 1.05, RUST, 0.8); fit.jar(n + 0.27, 0.2, deck, GOLD, 1.1); fit.jar(n + 0.36, 0.26, deck, RED, 1.1);
  plate(m, n + 0.03, deck + 0.3, 0.1, fit.D(0.585), IVORY, TEAL);

  // ---- The island, on a rug: linen runner, tiers, preserves, gifts, a vase of ginkgo.
  fit.face([c - 1.35, 0.95, 0.006], [2.7, 0, 0], [0, 1.35, 0], [0, 0, 1], RUG, RED, 26, 14);
  const i0 = c - 0.98, i1 = c + 0.98, z0 = 1.2, z1 = 1.98, t1 = 0.8;
  fit.box([i0 + 0.06, i1 - 0.06], [z0 + 0.06, z1 - 0.06], [0.08, t1 - 0.05], ENAMEL, TEAL, 0.004, true);
  for (let k = 0; k < 6; k++) fit.box([i0 + 0.1 + k * 0.298, i0 + 0.36 + k * 0.298], [z0 + 0.046, z0 + 0.066], [0.14, t1 - 0.1], ENAMEL, [0.04, 0.21, 0.195], 0.008);
  for (let k = 0; k < 6; k++) m.lathe(i0 + 0.23 + k * 0.298, fit.T(z0 + 0.036), [[0.001, 0.602], [0.012, 0.606], [0.014, 0.615], [0.012, 0.624], [0.001, 0.628]], 8, METAL, BRASS, [0, 0.615]);
  fit.box([i0, i1], [z0, z1], [t1 - 0.045, t1 - 0.004], WOOD, OAK, 0.008, true);
  fit.face([i0 + 0.008, z0 + 0.008, t1 - 0.0035], [i1 - i0 - 0.016, 0, 0], [0, z1 - z0 - 0.016, 0], [0, 0, 1], WOOD, OAK, 44, 18);
  fit.face([c - 0.86, z0 + 0.16, t1], [1.72, 0, 0], [0, 0.44, 0], [0, 0, 1], LINEN, [0.6, 0.53, 0.42], 38, 10);
  fit.box([c - 0.84, c - 0.24], [z0 + 0.36, z0 + 0.62], [t1, t1 + 0.17], WOOD, PALE, 0.004, true);
  for (let k = 0; k < 6; k++) fit.jar(c - 0.79 + k * 0.1, z0 + 0.23, t1 + 0.001, [GOLD, RED, RUST][k % 3]!, 1.15);
  for (let k = 0; k < 5; k++) fit.jar(c - 0.75 + k * 0.105, z0 + 0.47, t1 + 0.17, [RED, GOLD, GREEN][k % 3]!, 1.1);
  for (let k = 0; k < 4; k++) fit.jar(c - 0.7 + k * 0.105, z0 + 0.47, t1 + 0.302, [RUST, GOLD, RED, GOLD][k]!, 1.05);
  fit.vase(c + 0.02, z0 + 0.42, t1, 1.25, IVORY, 1.05); fit.branches(c + 0.02, z0 + 0.42, t1 + 0.33, 0.62, 6, 9, GOLD, [0.62, 0.5, 0.12]);
  fit.gift(c + 0.42, z0 + 0.42, t1, 0.34, 0.26, 0.12, 6, GOLD); fit.gift(c + 0.4, z0 + 0.43, t1 + 0.12, 0.26, 0.2, 0.1, 4, RED); fit.gift(c + 0.42, z0 + 0.42, t1 + 0.22, 0.17, 0.14, 0.1, 13, INK);
  fit.gift(c + 0.76, z0 + 0.4, t1, 0.2, 0.22, 0.2, 10, TEAL); fit.gift(c + 0.75, z0 + 0.4, t1 + 0.2, 0.14, 0.14, 0.12, 8, GOLD);
  fit.gift(c + 0.24, z0 + 0.14, t1, 0.13, 0.1, 0.06, 7, RED); fit.gift(c + 0.62, z0 + 0.13, t1, 0.16, 0.1, 0.05, 1, GOLD);
  for (const [x, r] of [[0.84, 0.047], [0.93, 0.044]] as const) fit.fruit(c + x, z0 + 0.14, t1, r, x > 0.9 ? GREEN : RED, x);
  fit.pendant(c - 0.68, 1.55, 1.9, 0.105, top - 0.02, 0.62); fit.pendant(c, 1.62, 2.02, 0.12, top - 0.02, 0.62); fit.pendant(c + 0.68, 1.55, 1.9, 0.105, top - 0.02, 0.62);

  // ---- The back wall: drawers below, three arched bays of lit shelves above, the scroll in the middle one.
  const base = deep - 0.46, shelfZ = deep - 0.29, bays = 3, bayW = (b - a - 0.16) / bays;
  fit.box([a, b], [base, deep], [0.08, 0.84], WOOD, WALNUT, 0.004, true);
  fit.box([a, b], [base - 0.02, deep], [0.84, 0.875], STONE, WHITE, 0.006, true);
  for (let k = 0; k < 9; k++) for (const [y0, y1] of [[0.12, 0.44], [0.47, 0.63], [0.66, 0.81]] as const) {
    const x = a + 0.05 + k * ((b - a - 0.1) / 9), w = (b - a - 0.1) / 9;
    fit.box([x + 0.012, x + w - 0.012], [base - 0.014, base + 0.01], [y0, y1], WOOD, [0.25, 0.135, 0.068], 0.006);
    m.box([x + w / 2 - 0.045, x + w / 2 + 0.045], [fit.T(base - 0.018), fit.T(base - 0.032)], [y1 - 0.05, y1 - 0.038], METAL, BRASS, 0.004);
  }
  for (let j = 0; j < bays; j++) {
    const x0 = a + 0.08 + j * bayW, x1 = x0 + bayW, mid = (x0 + x1) / 2, w = bayW - 0.12, crown = 2.2, r = 0.2;
    // Piers and an arched head, cut from one panel.
    for (const x of [x0, x1 - 0.06]) fit.box([x, x + 0.06], [shelfZ, deep], [0.875, top - 0.11], WOOD, WALNUT, 0.006, true);
    m.grid(16, 1, WOOD, WALNUT, (u, v) => {
      const x = u * 2 - 1, edge = Math.abs(x) * w / 2, over = Math.max(0, edge - (w / 2 - r)), y = crown + 0.13 - (r - Math.sqrt(Math.max(0, r * r - over * over)));
      return { p: [mid + x * w / 2, fit.T(shelfZ), y + (top - 0.11 - y) * v], n: [0, 1, 0], st: [u, v] };
    });
    fit.face([x0 + 0.06, deep - 0.012, 0.88], [w, 0, 0], [0, 0, crown + 0.12 - 0.88], [0, -1, 0], GLOW, j === 1 ? [0.92, 0.94, 0.9] : WHITE, 10, 12);
    if (j === 1) {
      print(m, -1, mid - 0.25, mid + 0.25, fit.D(deep - 0.03), 1.42, 2.128, SCROLL);
      for (const y of [1.412, 2.136]) m.tube([[mid - 0.29, fit.T(deep - 0.036), y], [mid + 0.29, fit.T(deep - 0.036), y]], () => 0.011, 8, ENAMEL, OAK);
      fit.vase(mid - 0.42, deep - 0.2, 0.875, 1.45, CELADON); fit.vase(mid + 0.44, deep - 0.18, 0.875, 1.1, INK, 0.72); fit.vase(mid + 0.28, deep - 0.23, 0.875, 0.7, GOLD, 1.1);
      fit.gift(mid - 0.1, deep - 0.2, 0.875, 0.3, 0.2, 0.12, 0, RED); fit.gift(mid - 0.08, deep - 0.2, 0.995, 0.22, 0.16, 0.1, 11, GOLD);
      fit.branches(mid - 0.42, deep - 0.2, 1.26, 0.5, 4, 7, GREEN, GOLD);
      continue;
    }
    for (const [row, y] of [0.875, 1.2, 1.53, 1.86].entries()) {
      if (row) {
        fit.box([x0 + 0.06, x1 - 0.06], [shelfZ + 0.02, deep - 0.012], [y - 0.022, y], WOOD, PALE, 0.003, true);
        fit.box([x0 + 0.06, x1 - 0.06], [shelfZ + 0.012, shelfZ + 0.02], [y - 0.024, y + 0.002], METAL, BRASS, 0.002);
        fit.box([x0 + 0.08, x1 - 0.08], [shelfZ + 0.03, shelfZ + 0.044], [y - 0.028, y - 0.023], LAMP, [1.5, 1.2, 0.8], 0.001);
      }
      const z = deep - 0.16, from = x0 + 0.13, room = w - 0.14, kind = (row * 2 + j) % 5;
      if (kind === 0) for (let k = 0; k < 9; k++) fit.tin(from + room * k / 8, z + 0.02 * (k % 2), y, [0.15, 0.19, 0.12, 0.21, 0.16][k % 5]!, GLAZES[(k * 5 + row) % 6]!, k % 2 ? GOLD : IVORY);
      else if (kind === 1) for (let k = 0; k < 9; k++) fit.bottle(from + room * k / 8, z + 0.015 * (k % 2), y, [RUST, GOLD, GREEN, RED][(k >> 1) % 4]!, 0.86);
      else if (kind === 2) for (let k = 0, x = from - 0.03; k < 7; k++) {
        const wide = [0.13, 0.1, 0.16, 0.12, 0.15, 0.11, 0.14][k]!, tall = [0.2, 0.15, 0.23, 0.12, 0.19, 0.22, 0.14][k]!;
        fit.gift(x + wide / 2, z, y, wide, 0.13, tall, k * 3 + row, [GOLD, RED, TEAL][k % 3]!);
        x += wide + 0.034;
      } else if (kind === 3) for (let k = 0; k < 6; k++) fit.bowls(from + 0.02 + (room - 0.04) * k / 5, z, y, [3, 1, 4, 2, 3, 1][k]!, GLAZES[(k + row) % 6]!, 0.068);
      else for (let k = 0; k < 10; k++) fit.jar(from + room * k / 9, z + 0.02 * (k % 2), y, [GOLD, RED, RUST, GREEN][(k * 3) % 4]!, 1.15);
    }
  }

  // ---- South wall: printed cotton on a brass rail over a chest of folded cloth.
  m.tube([[a + 0.13, fit.T(0.78), 2.06], [a + 0.13, fit.T(2.5), 2.06]], () => 0.009, 8, METAL, BRASS);
  for (let k = 0; k < 6; k++) {
    const z = 0.86 + k * 0.27, tall = 0.86 + 0.08 * (k % 3), leaf = leafUV(PAPERS, paper(k * 5 + 1));
    m.grid(8, 8, PRINT, WHITE, (u, v) => {
      const sway = 0.018 * Math.sin(u * 9 + k * 2) * (0.35 + v * 0.65);
      return { p: [a + 0.142 + sway, fit.T(z + 0.22 * u), 2.06 - tall * v], n: [1, -0.16 * Math.cos(u * 9 + k * 2), 0.03], st: [lerp(leaf[0], leaf[2], u), lerp(leaf[1], leaf[3], v)] };
    });
  }
  fit.box([a, a + 0.44], [0.8, 2.52], [0.06, 0.72], WOOD, WALNUT, 0.006, true);
  fit.box([a, a + 0.46], [0.78, 2.54], [0.72, 0.75], WOOD, OAK, 0.006, true);
  for (let k = 0; k < 4; k++) for (let j = 0; j < 3 + (k % 2); j++) fit.box([a + 0.1, a + 0.4 - 0.01 * j], [0.9 + k * 0.4, 1.2 + k * 0.4], [0.75 + j * 0.04, 0.787 + j * 0.04], LINEN, [CELADON, IVORY, RUST, TEAL, GOLD][(k * 2 + j) % 5]!, 0.014);

  // ---- North wall: open shelves of ware on brass brackets, a tree in the corner.
  for (const [row, y] of [0.86, 1.24, 1.62, 2.0].entries()) {
    fit.box([b - 0.27, b], [0.72, 2.36], [y - 0.026, y], WOOD, PALE, 0.004, true);
    fit.box([b - 0.262, b - 0.25], [0.74, 2.34], [y - 0.032, y - 0.026], LAMP, [1.4, 1.1, 0.72], 0.001);
    for (const z of [0.86, 1.54, 2.22]) m.tube([[b - 0.23, fit.T(z), y - 0.03], [b - 0.1, fit.T(z), y - 0.05], [b - 0.01, fit.T(z), y - 0.17]], () => 0.006, 6, METAL, BRASS);
    for (let k = 0; k < 6; k++) {
      const z = 0.86 + k * 0.265, s = b - 0.135;
      if (row === 0) fit.vase(s, z, y, 0.85 + 0.2 * (k % 2), GLAZES[(k * 5 + 2) % 6]!, 0.8 + 0.25 * (k % 3) / 2);
      else if (row === 1) fit.bowls(s, z, y, 2 + (k % 3), GLAZES[(k + 1) % 6]!, 0.078);
      else if (row === 2) fit.tin(s, z, y, 0.13 + 0.05 * (k % 3), GLAZES[(k * 2 + 3) % 6]!, k % 2 ? IVORY : RED);
      else fit.gift(s, z, y, 0.16, 0.18, 0.12 + 0.05 * (k % 2), k + 4, [RED, GOLD, TEAL][k % 3]!);
    }
  }
  fit.turned(b - 0.4, 2.5, 0, [[0.11, 0], [0.15, 0.16], [0.17, 0.3], [0.155, 0.3], [0.14, 0.26], [0.001, 0.26]], ENAMEL, INK, 22);
  fit.branches(b - 0.4, 2.5, 0.26, 1.32, 7, 13, [0.2, 0.31, 0.075], [0.4, 0.4, 0.1]);

  // Spots: along the deck, on the scroll and across the cloth.
  for (const [s, to] of [[c - 1.15, c - 1.2], [c - 0.36, c - 0.34], [c + 0.42, c + 0.4], [c + 1.2, c + 1.2]] as const) fit.spot(s, 0.72, top, [to, 0.3, deck + 0.05], 3.1, 9);
  fit.spot(c, 2.25, top, [c, deep, 1.72], 2.2, 10);
  fit.spot(a + 1.05, 1.65, top, [a + 0.12, 1.65, 1.4], 2.3, 4);
  fit.spot(b - 1.05, 1.5, top, [b - 0.1, 1.5, 1.3], 2.1, 4);
  return fit;
}

/** The gallery: ware on stepped plinths before a wall of plates. */
function gallery(m: Mould): Fitter {
  const fit = new Fitter(m, 1), [a, b, , top, deep] = ROOMS[1]!, [s0, s1, sill] = PANES[1]!.win, c = (s0 + s1) / 2;
  shell(fit, 1, WALL, [0.2, 0.3, 0.27]);
  const steps = [[0.012, 0.36, sill - 0.004], [0.36, 0.74, sill + 0.14], [0.74, 1.12, sill + 0.3]] as const;
  for (const [z0, z1, h] of steps) {
    fit.box([a, b], [z0, z1], [0.9, h - 0.006], WOOD, WALNUT, 0.002, true);
    fit.face([a, z0, h - 0.001], [b - a, 0, 0], [0, z1 - z0, 0], [0, 0, 1], z0 < 0.1 ? STONE : WOOD, z0 < 0.1 ? WHITE : WALNUT, 40, 8);
    fit.box([a, b], [z0 - 0.004, z0 + 0.004], [h - 0.02, h - 0.004], METAL, BRASS, 0.002);
  }
  const [h0, h1, h2] = steps.map((s) => s[2]) as V3;
  fit.bowls(c - 0.56, 0.2, h0, 1, CELADON, 0.105); fit.bowls(c + 0.1, 0.17, h0, 2, INK, 0.085); fit.bowls(c + 0.58, 0.21, h0, 3, RUST, 0.075);
  fit.vase(c - 0.22, 0.2, h0, 0.62, GOLD, 1.15); fit.jar(c + 0.34, 0.17, h0, GOLD, 0.9);
  fit.vase(c - 0.66, 0.55, h1, 1.25, TEAL, 0.95); fit.vase(c - 0.3, 0.56, h1, 0.85, IVORY, 1.25); fit.vase(c + 0.06, 0.54, h1, 1.1, RUST, 0.7); fit.bowls(c + 0.4, 0.55, h1, 1, IVORY, 0.12); fit.vase(c + 0.72, 0.56, h1, 1.35, CELADON, 0.85);
  fit.vase(c - 0.86, 0.93, h2, 1.2, INK, 0.7); fit.vase(c - 0.45, 0.94, h2, 1.5, CELADON); fit.vase(c + 0.42, 0.93, h2, 1.15, GOLD, 0.9); fit.vase(c + 0.84, 0.94, h2, 1.4, TEAL, 0.75);
  fit.branches(c - 0.45, 0.94, h2 + 0.4, 0.5, 4, 7, GOLD, [0.6, 0.26, 0.06]);
  // Plates on two brass rails against lit paper.
  fit.face([a + 0.12, deep - 0.012, 1.52], [b - a - 0.24, 0, 0], [0, 0, 1.0], [0, -1, 0], GLOW, WHITE, 12, 8);
  for (const y of [1.625, 2.09]) fit.box([a + 0.12, b - 0.12], [deep - 0.09, deep - 0.05], [y, y + 0.012], METAL, BRASS, 0.003);
  const sets: ReadonlyArray<readonly [V3, V3]> = [[TEAL, GOLD], [IVORY, RED], [CELADON, IVORY], [GOLD, TEAL], [RED, IVORY], [INK, GOLD], [IVORY, TEAL], [CELADON, INK], [RUST, IVORY]];
  for (let k = 0; k < 5; k++) plate(m, c + (k - 2) * 0.41, 1.825, k % 2 ? 0.185 : 0.165, fit.D(deep - 0.04), ...sets[k]!);
  for (let k = 0; k < 4; k++) plate(m, c + (k - 1.5) * 0.44, 2.285, 0.165, fit.D(deep - 0.04), ...sets[5 + k]!);
  for (const [s, x0, x1] of [[a, a, a + 0.17], [b, b - 0.17, b]] as const) for (const y of [1.72, 2.12]) {
    fit.box([x0, x1], [0.3, 1.2], [y - 0.02, y], WOOD, PALE, 0.003, true);
    for (let k = 0; k < 3; k++) fit.vase(s + (s === a ? 0.09 : -0.09), 0.45 + k * 0.28, y, 0.62 + 0.12 * (k % 2), GLAZES[(k * 2 + (y > 2 ? 1 : 0)) % 6]!, 0.9);
  }
  for (const [s, z] of [[c - 0.55, 0.5], [c + 0.55, 0.5]] as const) fit.spot(s, z, top, [s * 0.98 + c * 0.02, 0.6, h1], 2.0, 5);
  fit.spot(c, 0.55, top, [c, deep, 1.95], 1.7, 3);
  fit.lights.push({ p: [c, fit.T(1.1), 2.45], power: 0.4, warm: [1, 0.85, 0.62] });
  return fit;
}

/** Light arriving at every vertex: each lamp with the shadows of the furniture, lit paper, and what the room gives back. */
function bake(m: Mould, fit: Fitter, room: number, from: number, to: number, out: Float32Array): void {
  const [a, b, floor, ceiling, deep] = ROOMS[room]!, back = PANES[room]!.t - deep, front = PANES[room]!.t, { blocks, lights, feet } = fit;
  const blocked = (p: V3, d: V3, skip: (k: Block) => boolean): boolean => {
    for (const k of blocks) {
      let t0 = 0.0, t1 = 0.985;
      for (let i = 0; i < 3 && t0 < t1; i++) {
        const v = Math.abs(d[i]!) < 1e-9 ? 1e-9 : d[i]!, x = (k.lo[i]! - p[i]!) / v, y = (k.hi[i]! - p[i]!) / v;
        t0 = Math.max(t0, Math.min(x, y)); t1 = Math.min(t1, Math.max(x, y));
      }
      if (t1 - t0 > 0.004 && !skip(k)) return true;
    }
    return false;
  };
  for (let i = from; i < to; i++) {
    const n: V3 = [m.nrm[i * 3]!, m.nrm[i * 3 + 1]!, m.nrm[i * 3 + 2]!], q: V3 = [0, 1, 2].map((k) => m.pos[i * 3 + k]! + n[k]! * 0.012) as V3;
    const inside = (k: Block) => [0, 1, 2].every((j) => q[j]! > k.lo[j]! - 0.002 && q[j]! < k.hi[j]! + 0.002);
    // The room's own return: brighter upward and near the lit back wall, dim in corners.
    const up = 0.5 + 0.5 * n[2], near = Math.exp(-(q[1] - back) / 0.45), corner = Math.min(q[0] - a, b - q[0], q[1] - back, ceiling - q[2], q[2] - floor + 0.05);
    const shut = 0.52 + 0.48 * Math.min(1, Math.max(0, corner) / 0.4);
    const E: V3 = [0.25, 0.205, 0.15].map((x, k) => (x + 0.1 * up * [1, 0.88, 0.68][k]! + 0.3 * near * Math.max(0, 0.6 - n[1] * 0.4) * [1, 0.84, 0.6][k]!) * shut) as V3;
    // A little of the passage through the glass.
    const day = 0.16 * Math.max(0, n[1]) * Math.exp(-(front - q[1]) / 0.9);
    E[0] += day; E[1] += day * 0.9; E[2] += day * 0.74;
    for (const l of lights) {
      const d: V3 = [l.p[0] - q[0], l.p[1] - q[1], l.p[2] - q[2]], r2 = d[0] ** 2 + d[1] ** 2 + d[2] ** 2, r = Math.sqrt(r2), cos = (n[0] * d[0] + n[1] * d[1] + n[2] * d[2]) / r;
      if (cos <= 0.01 || r < 0.13) continue;
      let k = l.power * cos / (r2 + 0.12);
      if (l.aim) k *= Math.max(0, -(d[0] * l.aim[0] + d[1] * l.aim[1] + d[2] * l.aim[2]) / r) ** l.tight!;
      if (k < 0.012 || blocked(q, d, inside)) continue;
      for (let j = 0; j < 3; j++) E[j]! += k * l.warm[j]!;
    }
    // Contact: things darken the surface they stand on, and their own feet.
    let rest = 1;
    for (const [s, t, radius, h] of feet) {
      const over = q[2] - h;
      if (over < -0.01 || over > 0.07) continue;
      const gap = Math.hypot(q[0] - s, q[1] - t) - radius;
      if (gap > 0.11) continue;
      rest *= n[2] > 0.8 && over < 0.02 ? 1 - 0.55 * Math.exp(-((Math.max(0, gap) / 0.045) ** 2)) : gap < 0.03 ? 0.62 + 0.38 * Math.min(1, over / 0.06) : 1;
    }
    out.set([E[0] * rest, E[1] * rest, E[2] * rest], i * 3);
  }
}

/** Both rooms, in renderer world coordinates, with their light baked in. */
export function shopGeometry(m: Mould): THREE.BufferGeometry {
  const first = giftShop(m), split = m.kind.length, second = gallery(m), count = m.kind.length;
  const lit = new Float32Array(count * 3), pos = new Float32Array(count * 3), nrm = new Float32Array(count * 3), room = new Float32Array(count).fill(1, split);
  bake(m, first, 0, 0, split, lit);
  bake(m, second, 1, split, count, lit);
  for (let i = 0; i < count; i++) {
    pos.set(vaultPoint(m.pos[i * 3]!, m.pos[i * 3 + 1]!, m.pos[i * 3 + 2]!), i * 3);
    nrm.set([m.nrm[i * 3]!, m.nrm[i * 3 + 1]!, m.nrm[i * 3 + 2]!], i * 3);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  // Kept in passage coordinates: nothing but this module's shader reads them.
  geometry.setAttribute("normal", new THREE.BufferAttribute(nrm, 3));
  geometry.setAttribute("lit", new THREE.BufferAttribute(lit, 3));
  geometry.setAttribute("st", new THREE.Float32BufferAttribute(m.st, 2));
  geometry.setAttribute("tint", new THREE.Float32BufferAttribute(m.tint, 3));
  geometry.setAttribute("kind", new THREE.Float32BufferAttribute(m.kind, 1));
  geometry.setAttribute("room", new THREE.BufferAttribute(room, 1));
  geometry.setIndex(m.index);
  return geometry;
}

const f = (v: number) => v.toFixed(5);
/** `local`: the passage frame's GLSL; `noises`: hash and noise. */
export function shopMaterial(sheet: THREE.Texture, local: string, noises: string): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    name: "astra-ikb-vault-shop",
    uniforms: { sheet: { value: sheet } },
    vertexShader: /* glsl */ `
      attribute float kind, room;
      attribute vec3 tint, lit;
      attribute vec2 st;
      varying float part, pane;
      varying vec3 col, light, q, n, eye, clip;
      varying vec2 uvs;
      ${local}
      void main(){
        vec3 world = (modelMatrix*vec4(position,1.)).xyz;
        part = kind; pane = room; col = tint; light = lit; uvs = st; n = normal;
        q = toLocal(world-ORIGIN);
        eye = toLocal(cameraPosition-ORIGIN);
        gl_Position = projectionMatrix*viewMatrix*vec4(world,1.);
        // Depth and w are linear along a line of sight: with the eye's own depth the pane's can be had per pixel.
        clip = vec3(gl_Position.zw,projectionMatrix[3][2]);
        // Seen only from in front of its glass, and from near enough to be more than a glow.
        vec4 win = room<.5 ? vec4(${PANES[0]!.win.map(f).join(",")}) : vec4(${PANES[1]!.win.map(f).join(",")});
        float glass = room<.5 ? ${f(PANES[0]!.t)} : ${f(PANES[1]!.t)};
        if (eye.y<glass+.02 || eye.z>3.7 || eye.z<-2. || length(eye.xy-vec2(.5*(win.x+win.y),glass))>38.) gl_Position = vec4(0.,0.,2.,1.);
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D sheet;
      varying float part, pane;
      varying vec3 col, light, q, n, eye, clip;
      varying vec2 uvs;
      ${noises}
      float line(float d, float w, float px){ return (1.-smoothstep(w,w+px,d))*min(1.,2.*w/max(px,1e-5)+.1); }
      void main(){
        vec3 ink = texture2D(sheet,uvs).rgb;
        vec3 V = eye-q;
        float dist = length(V), px = max(length(fwidth(q)),1e-5);
        V /= max(dist,1e-4);
        // Where this line of sight meets the glass. Outside the opening there is wall.
        vec4 win = pane<.5 ? vec4(${PANES[0]!.win.map(f).join(",")}) : vec4(${PANES[1]!.win.map(f).join(",")});
        float glass = pane<.5 ? ${f(PANES[0]!.t)} : ${f(PANES[1]!.t)};
        float k = (eye.y-glass)/max(eye.y-q.y,1e-4);
        vec2 w = mix(eye.xz,q.xz,k);
        if (k<=0. || w.x<win.x || w.x>win.y || w.y<win.z || w.y>win.w) discard;
        // Sit just behind the pane (at most 10 cm), keeping the order of things along the line.
        float m = min(1.,k+(1.-min(k,1.))*.03);
        gl_FragDepth = clamp(.5+.5*(clip.z+m*(clip.x-clip.z))/max(m*clip.y,1e-5),0.,1.);

        vec3 N = normalize(n), albedo = col, E = light, extra = vec3(0.);
        float gloss = .04, sharp = 30., near = 1.-smoothstep(.0015,.008,px);
        int what = int(part+.5);
        if (what==${LAMP}) {
          float face = abs(dot(N,V));
          extra = col*(.62+.55*face)*mix(vec3(1.,.80,.56),vec3(1.),face); albedo = vec3(0.);
        } else if (what==${GLOW}) {
          // Lit washi: each shelf's strip washes down it, long fibres in the sheet.
          float fibre = noise(vec2(q.x*24.+3.*noise(q.xz*8.),q.z*170.))*.5+noise(vec2(q.x*150.,q.z*20.))*.5;
          float row = pane<.5 ? fract((1.86-q.z)/.33) : clamp((2.5-q.z),0.,1.);
          extra = col*vec3(1.,.80,.53)*(.40+.62*exp(-2.6*row))*(.92+.12*noise(q.xz*4.)+.12*(mix(fibre,.5,smoothstep(.002,.012,px))-.5));
          albedo = vec3(.5,.42,.3);
        } else if (what==${WOOD}) {
          // Grain along the longer way of the piece: upright faces of posts run up, boards run along.
          vec2 g = abs(N.z)>.6 ? vec2(q.x,q.y) : abs(N.x)>.6 ? vec2(q.y,q.z) : vec2(q.x,q.z);
          float warp = noise(g*vec2(1.3,4.)+col.r*31.), grain = noise(vec2(g.x*2.2+col.r*50.,g.y*46.+6.*warp))*.62+noise(vec2(g.x*7.,g.y*190.))*.38;
          albedo *= .62+.72*mix(.5,grain,smoothstep(.02,.004,px));
          gloss = .045; sharp = 26.;
        } else if (what==${PARQUET}) {
          // Oak laid in herringbone.
          const float W = .085;
          vec2 p = mat2(.70711,.70711,-.70711,.70711)*q.xy/W, cell = floor(p), g = p-cell;
          float mm = mod(cell.x-cell.y,4.);
          vec4 t = mm<.5 ? vec4(g,cell) : mm<1.5 ? vec4(g.x+1.,g.y,cell-vec2(1.,0.)) : mm<2.5 ? vec4(g.y+1.,g.x,cell-vec2(0.,1.)+.5) : vec4(g.y,g.x,cell+.5);
          float e = min(min(t.x,2.-t.x),min(t.y,1.-t.y))*W, id = hash(t.zw+3.);
          float grain = noise(vec2(t.x*1.6+id*40.,t.y*11.+id*9.))*.6+noise(vec2(t.x*5.+id*7.,t.y*38.))*.4;
          albedo *= (.66+.5*id)*(.74+.5*mix(.5,grain,near));
          albedo *= 1.-.65*line(e,.0009,px);
          gloss = .06; sharp = 18.;
        } else if (what==${RUG}) {
          vec2 r = (uvs-.5)*vec2(2.7,1.35), a = vec2(1.35,.675)-abs(r);
          float e = min(a.x,a.y), pile = noise(q.xy*420.), d = abs(fract((abs(r.x)+abs(r.y))*3.2)-.5);
          albedo = mix(vec3(.23,.035,.028),vec3(.03,.085,.10),step(e,.16)*step(.05,e));
          albedo = mix(albedo,vec3(.50,.36,.18),max(step(e,.18)*step(.165,e),max(step(e,.05)*step(.035,e),step(d,.07)*step(.18,e)*.75)));
          albedo *= .78+.4*mix(.5,pile,near); gloss = .0;
        } else if (what==${LINEN}) {
          vec2 t = (abs(N.z)>.5 ? q.xy : abs(N.x)>.5 ? q.yz : q.xz)*620.;
          float weave = mix(.5,(.5+.5*sin(t.x))*(.5+.5*sin(t.y))*2.,smoothstep(.0022,.0007,px));
          albedo *= .80+.22*weave+.12*noise(q.xy*9.+q.z*30.); gloss = .01;
        } else if (what==${WALL}) {
          vec2 p = abs(N.z)>.6 ? q.xy : abs(N.x)>.6 ? q.yz : q.xz;
          albedo *= .86+.2*noise(p*1.4)+.08*noise(p*vec2(7.,13.)); gloss = .02; sharp = 8.;
          if (abs(N.z)<.5 && pane<.5) {
            // Panelling below a rail.
            float x = abs(fract(p.x/.52)-.5)*.52;
            albedo *= 1.-.5*line(abs(x-.215),.003,px)*step(1.0,3.-p.y);
          }
        } else if (what==${JAR}) {
          // Thick glass over a coloured fill: bright rim, the light behind coming through.
          float rim = 1.-abs(dot(N,V));
          extra = col*vec3(1.,.85,.6)*(.22+.30*light)+vec3(.9,.86,.74)*.16*smoothstep(.55,.95,rim);
          albedo *= .75; gloss = .09; sharp = 130.;
        } else if (what==${LEAF}) {
          albedo *= .75+.4*uvs.y+.1*sin(uvs.x*60.)*near; E = max(light,vec3(.34,.28,.2)); extra = col*.12;
        } else if (what==${PRINT}) {
          albedo = ink; gloss = .025; sharp = 14.;
        } else if (what==${STONE}) {
          vec2 p = vec2(q.x*1.2+q.y*2.1,q.z)+.35*vec2(noise(q.xy*2.3),noise(q.xy*2.1+7.));
          float v1 = 1.-smoothstep(0.,.035+px*2.,abs(noise(p*3.1+q.y)-.5));
          albedo = mix(vec3(.034,.062,.052),vec3(.085,.135,.107),noise(q.xy*6.))+vec3(.36,.39,.32)*v1*.34;
          gloss = .07; sharp = 90.;
        } else if (what==${METAL}) {
          vec3 R = reflect(-V,N);
          float env = .30+.55*smoothstep(-.1,.8,R.z)+.55*exp(-9.*(R.y+.75)*(R.y+.75));
          extra = col*vec3(1.,.90,.72)*(env*.62+.45*light); albedo = vec3(0.); gloss = .3; sharp = 60.;
        } else {
          // Glazes, lacquer, fruit skin (st set) and ribbon.
          if (uvs.y>0.) {
            float streak = mix(noise(vec2(uvs.x*70.,uvs.y*5.)),.5,smoothstep(.4,1.4,fwidth(uvs.x*70.)));
            albedo = mix(col*(.72+.56*streak),vec3(.66,.44,.10),(1.-smoothstep(.06,.30,uvs.y+.10*streak))*.65);
          } else albedo *= .9+.2*noise(q.xz*29.+q.yy*17.);
          gloss = .06; sharp = 110.;
        }
        float ndv = clamp(dot(N,V),0.,1.), fr = gloss+(1.-gloss)*step(.015,gloss)*.6*pow(1.-ndv,5.);
        vec3 R = reflect(-V,N), c = albedo*E+extra;
        // Highlights: the globes and the row of spots, wherever the walker's eye finds them; then the lit back wall.
        float shut = clamp(dot(light,vec3(.8)),0.,1.);
        for (int i=0;i<3;i++) {
          vec3 L = pane<.5 ? vec3(8.035+.68*float(i),glass-1.57,1.94) : vec3(24.76+.55*float(i),glass-.5,2.6);
          float s = max(dot(R,normalize(L-q)),0.);
          c += vec3(1.,.80,.54)*gloss*shut*(5.*pow(s,sharp*2.2)+.7*pow(s,sharp*.3));
        }
        c += vec3(.62,.50,.34)*fr*(.35+.65*smoothstep(.2,-.9,R.y))*(.4+.6*shut);
        gl_FragColor = vec4(mix(c,vec3(.26,.256,.247),smoothstep(5.,48.,dist)*.33),1.);
        #include <colorspace_fragment>
      }`,
  });
}

/** Keeps the recess out of GTAO: its normals pass would otherwise draw the rooms where they really stand, behind the wall. */
export function shopDepthTwin(): THREE.ShaderMaterial {
  const twin = new THREE.ShaderMaterial({ name: "astra-ikb-vault-shop-depth", vertexShader: "void main(){ gl_Position = vec4(0.,0.,2.,1.); }", fragmentShader: "void main(){ discard; }" });
  twin.allowOverride = false;
  return twin;
}
