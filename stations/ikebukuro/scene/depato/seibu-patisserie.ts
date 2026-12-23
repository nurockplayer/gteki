// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
/**
 * 2026-12-23 JST. Sculpted sweets for Seibu Ikebukuro B1's existing glazed cases, high tier only.
 *
 * frontage-display.ts fills each case with plain blocks (case-food.ts). Here those blocks give way, in the same two
 * lanes (the tray at the glass, the riser behind it), to modelled pieces: a cut cake and a cream roll under berries,
 * rows of slices and tartlets, a fruit tart, bonbons and Japanese sweets on trays, rolled wafers, ribboned gifts. Rows
 * repeat one piece in one strong colour on dark lacquer, so they read from across the aisle under the bright wash.
 * The case, sign, glass, collider and bay stay as they are, and nothing leaves the case.
 *
 * Which set a case shows comes from the frozen guide only: a listing needs a food category (caseFood), and its row's
 * run decides the rest. The guide's sweets rows get the patisserie set. Rows by the gates mix bakeries and other
 * food, so they get closed gift wrapping, which says nothing about the contents. All of it is illustrative: no text,
 * label, price, brand or named product, and no claim about what a shop sells.
 *
 * Two draws a floor: one lit vertex-coloured mesh, and one blended mesh of contact shadows and warm light pools.
 */
import type * as T from "three";
import { caseFood, foodSeed } from "./case-food.ts";

export type PatisserieSet = "sweets" | "gifts";
/** A case as layout.ts places it (Counter): plan centre, shopper side (±1 along x), listing, own width if authored. */
export interface PatisserieBay { x: number; z: number; facing: number; listing?: number; showcaseWidth?: number; dressed?: boolean; kind?: string }
type Tenant = { ja: string; category?: string | null };
type SlotRow = { name: string; run: string };

/** Most triangles one case may spend over both meshes, and the whole floor. */
export const PATISSERIE_CASE_BUDGET = 660, PATISSERIE_FLOOR_BUDGET = 60_000;
/**
 * The goods space in a case's frame (dx toward the glass, heights above the floor), inside the glass (0.52), the back
 * board (-0.455) and the rail (0.93). Tops stay under 0.90, where storeInteriorGoods.ts starts reading a counter top.
 */
export const PATISSERIE_CASE = { x0: -0.45, x1: 0.505, y0: 0.57, y1: 0.89, endGap: 0.09 } as const;

/** The set the guide supports for a listing, or null: not food, or no row of its own in the guide. */
export function patisserieSet(tenant: Tenant | undefined, rows: readonly SlotRow[]): PatisserieSet | null {
  if (!tenant || !caseFood(tenant.category)) return null;
  const run = rows.find(row => row.name === tenant.ja)?.run;
  if (!run || run === "GAP") return null;
  return run.startsWith("sweets-") ? "sweets" : "gifts";
}

type Rgb = readonly [number, number, number];
type Vec = readonly [number, number, number];
const linear = (hex: string): Rgb => [1, 3, 5].map(i => {
  const c = parseInt(hex.slice(i, i + 2), 16) / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}) as unknown as Rgb;
const shade = (c: Rgb, k: number): Rgb => [c[0] * k, c[1] * k, c[2] * k];
/** Baked grounding: a piece's foot is darker than its top. */
const FOOT = 0.66;

/** Buffers for one mesh; faces turn themselves to their normal, so the mirrored side needs no second winding. */
function surface(channels: 3 | 4) {
  const position: number[] = [], normal: number[] = [], color: number[] = [], index: number[] = [];
  return {
    position, normal, color, index, channels,
    /** A convex polygon as a fan, in one case's frame. */
    face(bay: { x: number; y: number; z: number; facing: number }, points: readonly Vec[], n: Vec, colors: readonly (readonly number[])[]) {
      const first = position.length / 3;
      points.forEach((p, i) => {
        position.push(bay.x + bay.facing * p[0], bay.y + p[1], bay.z + p[2]);
        normal.push(bay.facing * n[0], n[1], n[2]);
        color.push(...colors[i]!);
      });
      const [a, b, c] = [points[0]!, points[1]!, points[2]!];
      const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]] as const, v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]] as const;
      const side = (u[1] * v[2] - u[2] * v[1]) * n[0] + (u[2] * v[0] - u[0] * v[2]) * n[1] + (u[0] * v[1] - u[1] * v[0]) * n[2];
      const forward = side * bay.facing > 0;
      for (let i = 1; i < points.length - 1; i++) {
        if (forward) index.push(first, first + i, first + i + 1); else index.push(first, first + i + 1, first + i);
      }
    },
  };
}
type Surface = ReturnType<typeof surface>;

function mulberry(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The shapes, in one case's frame. Every piece stands on `y` and has no underside. */
function kitFor(goods: Surface, glow: Surface, bay: { x: number; y: number; z: number; facing: number }, rand: () => number) {
  const put = (points: readonly Vec[], n: Vec, colors: readonly Rgb[]) => goods.face(bay, points, n, colors);
  const flat = (points: readonly Vec[], n: Vec, c: Rgb) => put(points, n, points.map(() => c));
  const kit = {
    pick: <V>(list: readonly V[]): V => list[Math.floor(rand() * list.length)]!,
    /** w toward the shopper, d along the case; `lean` tips the top toward the back, `yaw` turns the piece. */
    box(dx: number, y: number, dz: number, w: number, h: number, d: number, hex: string, yaw = 0, lean = 0) {
      const c = linear(hex), foot = shade(c, FOOT), cl = Math.cos(lean), sl = Math.sin(lean), cy = Math.cos(yaw), sy = Math.sin(yaw);
      const turn = (px: number, py: number, pz: number): Vec => {
        const lx = px * cl - py * sl, ly = px * sl + py * cl;
        return [lx * cy + pz * sy, ly, pz * cy - lx * sy];
      };
      const at = (sx: number, sh: number, sz: number): Vec => {
        const p = turn(sx * w / 2, sh * h, sz * d / 2);
        return [dx + p[0], y + p[1], dz + p[2]];
      };
      flat([at(-1, 1, -1), at(-1, 1, 1), at(1, 1, 1), at(1, 1, -1)], turn(0, 1, 0), c);
      for (const s of [-1, 1]) {
        put([at(s, 0, -1), at(s, 1, -1), at(s, 1, 1), at(s, 0, 1)], turn(s, 0, 0), [foot, c, c, foot]);
        put([at(-1, 0, s), at(-1, 1, s), at(1, 1, s), at(1, 0, s)], turn(0, 0, s), [foot, c, c, foot]);
      }
    },
    /** A ribbon round a box, `across` its w or its d: top and the two long drops, standing 3 mm proud. */
    strap(dx: number, y: number, dz: number, w: number, h: number, d: number, hex: string, across: boolean) {
      const c = linear(hex), foot = shade(c, FOOT), half = 0.011, reach = (across ? w : d) / 2 + 0.003, top = h + 0.003;
      const at = (l: number, v: number, t: number): Vec => across ? [dx + l, y + v, dz + t] : [dx + t, y + v, dz + l];
      flat([at(-reach, top, -half), at(-reach, top, half), at(reach, top, half), at(reach, top, -half)], [0, 1, 0], c);
      for (const s of [-1, 1]) put([at(s * reach, 0, -half), at(s * reach, top, -half), at(s * reach, top, half), at(s * reach, 0, half)], across ? [s, 0, 0] : [0, 0, s], [foot, c, c, foot]);
    },
    /** A turned piece: [radius, height] rings from the foot up, one colour a band. A sweep under a full turn leaves it open. */
    lathe(dx: number, y: number, dz: number, rings: readonly (readonly [r: number, h: number])[], colors: readonly string[], seg: number, from = 0, sweep = Math.PI * 2) {
      const top = rings.at(-1)![1] || 1;
      for (let k = 0; k < rings.length - 1; k++) {
        const [r0, h0] = rings[k]!, [r1, h1] = rings[k + 1]!, c = linear(colors[Math.min(k, colors.length - 1)]!);
        const length = Math.hypot(h1 - h0, r0 - r1), out = (h1 - h0) / length, up = (r0 - r1) / length;
        const low = shade(c, FOOT + (1 - FOOT) * h0 / top), high = shade(c, FOOT + (1 - FOOT) * h1 / top);
        for (let i = 0; i < seg; i++) {
          const a = from + sweep * i / seg, b = from + sweep * (i + 1) / seg, mid = (a + b) / 2;
          const at = (r: number, h: number, t: number): Vec => [dx + r * Math.cos(t), y + h, dz + r * Math.sin(t)];
          const n: Vec = [out * Math.cos(mid), up, out * Math.sin(mid)];
          if (r1 === 0) put([at(r0, h0, a), at(r0, h0, b), at(0, h1, a)], n, [low, low, high]);
          else put([at(r0, h0, a), at(r1, h1, a), at(r1, h1, b), at(r0, h0, b)], n, [low, high, high, low]);
        }
      }
    },
    /** The upright cut face of a round cake at angle `a`: sponge and cream strata from the centre out to `r`. */
    cut(dx: number, y: number, dz: number, r: number, a: number, side: 1 | -1, layers: readonly (readonly [h: number, hex: string])[]) {
      let low = 0;
      const at = (d: number, h: number): Vec => [dx + d * Math.cos(a), y + h, dz + d * Math.sin(a)];
      for (const [i, [h, hex]] of layers.entries()) {
        // The top layer follows the coat's bevel.
        const rim = i === layers.length - 1 ? r - 0.012 : r;
        flat([at(0, low), at(r, low), at(rim, low + h), at(0, low + h)], [-side * Math.sin(a), 0, side * Math.cos(a)], linear(hex));
        low += h;
      }
    },
    /** A slice on its base, point to the glass: two layered cuts and a frosted back visible over the riser. */
    slice(dx: number, y: number, dz: number, length: number, width: number, layers: readonly (readonly [h: number, hex: string])[]) {
      const plan: readonly (readonly [number, number])[] = [[dx + length * 0.55, dz], [dx - length * 0.45, dz + width / 2], [dx - length * 0.45, dz - width / 2]];
      let low = y;
      for (const [h, hex] of layers) {
        const c = linear(hex);
        for (const i of [0, 2]) {
          const p = plan[i]!, q = plan[(i + 1) % 3]!, nx = q[1] - p[1], nz = p[0] - q[0], l = Math.hypot(nx, nz);
          flat([[p[0], low, p[1]], [q[0], low, q[1]], [q[0], low + h, q[1]], [p[0], low + h, p[1]]], [nx / l, 0, nz / l], c);
        }
        low += h;
      }
      const icing = linear(layers.at(-1)![1]), back = plan[1]![0];
      flat([[back, y, dz - width / 2], [back, low, dz - width / 2],
        [back, low, dz + width / 2], [back, y, dz + width / 2]], [-1, 0, 0], icing);
      flat(plan.map(p => [p[0], low, p[1]] as const), [0, 1, 0], icing);
      return low;
    },
    /** A cut fruit round, pale at the heart and saturated at the rim, tipped by `tilt` toward plan angle `a`. */
    round(dx: number, y: number, dz: number, r: number, a: number, tilt: number, rim: string, heart: string, seg = 6) {
      const out = Math.sin(tilt), up = Math.cos(tilt), ca = Math.cos(a), sa = Math.sin(a), n: Vec = [out * ca, up, out * sa];
      const at = (t: number): Vec => {
        const u = r * Math.cos(t), v = r * Math.sin(t);
        return [dx + u * up * ca - v * sa, y - u * out, dz + u * up * sa + v * ca];
      };
      const edge = linear(rim), core = linear(heart);
      for (let i = 0; i < seg; i++) put([[dx, y, dz], at(i / seg * Math.PI * 2), at((i + 1) / seg * Math.PI * 2)], n, [core, edge, edge]);
    },
    /** A half-round bar lying along the case or, `across`, toward the glass: a rolled wafer, a bow loop. */
    bar(dx: number, y: number, dz: number, length: number, r: number, h: number, hex: string, end: string, across: boolean, strips = 3) {
      const at = (l: number, t: number): Vec => {
        const side = r * Math.cos(t), rise = h * Math.sin(t);
        return across ? [dx + l, y + rise, dz + side] : [dx + side, y + rise, dz + l];
      };
      const c = linear(hex), cap = linear(end), angles = Array.from({ length: strips + 1 }, (_, i) => i / strips * Math.PI);
      for (let i = 0; i < strips; i++) {
        const a = angles[i]!, b = angles[i + 1]!, mid = (a + b) / 2, nh = Math.cos(mid) / r, nv = Math.sin(mid) / h, l = Math.hypot(nh, nv);
        const tone = (t: number) => shade(c, FOOT + (1 - FOOT) * Math.sin(t));
        put([at(-length / 2, a), at(length / 2, a), at(length / 2, b), at(-length / 2, b)],
          across ? [0, nv / l, nh / l] : [nh / l, nv / l, 0], [tone(a), tone(a), tone(b), tone(b)]);
      }
      for (const s of across ? [1] : [-1, 1]) flat(angles.map(t => at(s * length / 2, t)), across ? [s, 0, 0] : [0, 0, s], cap);
    },
    /** A soft-edged ellipse lying on a surface: a contact shadow, or a warm pool of case light. */
    pool(dx: number, y: number, dz: number, rx: number, rz: number, tone: "shadow" | "light") {
      const [r, g, b, alpha] = tone === "shadow" ? [0.05, 0.028, 0.016, 0.62] : [1, 0.8, 0.5, 0.42], seg = 6;
      const at = (t: number): Vec => [dx + rx * Math.cos(t), y, dz + rz * Math.sin(t)];
      for (let i = 0; i < seg; i++) {
        glow.face(bay, [[dx, y, dz], at(i / seg * Math.PI * 2), at((i + 1) / seg * Math.PI * 2)], [0, 1, 0],
          [[r!, g!, b!, alpha!], [r!, g!, b!, 0], [r!, g!, b!, 0]]);
      }
    },
  };
  return kit;
}
type Kit = ReturnType<typeof kitFor>;

// Palettes: clear, food-true tones kept apart in lightness, so the wash does not level them; no colour stands for a brand.
const LACQUER = ["#2a1410", "#48140f"] as const, VERMILION = "#9c2218", IVORY = "#fbecd0", GOLD = "#dba94c";
const CREAM = "#fff5e4", CRUST = "#d98f3a", COCOA = "#3d1a0e", STRAWBERRY = "#d81e30";
/** `coat` is the side, `top` the lit bevel and top; the first is the shortcake, the second the ganache. */
const CAKES = [
  { coat: "#fbeacb", top: "#fffaf0", sponge: "#f2c46c", fill: "#dc2a3a", berry: STRAWBERRY },
  { coat: COCOA, top: "#6e351c", sponge: "#8a4a26", fill: "#fbe4ba", berry: STRAWBERRY },
  { coat: "#9dbb3e", top: "#c5db70", sponge: "#f0d184", fill: CREAM, berry: CREAM },
  { coat: "#f0959c", top: "#fcc5c3", sponge: "#f4cd82", fill: CREAM, berry: "#b8152f" },
] as const;
const FRUIT = [
  { rim: STRAWBERRY, heart: "#ff9a84" }, { rim: "#f59a12", heart: "#ffe58c" },
  { rim: "#7db526", heart: "#eff6ac" }, { rim: "#f06f10", heart: "#ffcb62" },
] as const;
const WAGASHI = ["#f59db0", CREAM, "#9fc040"] as const;
/** Paper and ribbon, one light and one dark in every pair. */
const WRAPS = [
  { paper: "#b01c2c", band: "#fdeac6" }, { paper: "#fbecd2", band: "#c81d31" }, { paper: "#1d3b74", band: "#eebd58" },
  { paper: "#f3a6ae", band: "#8c1732" }, { paper: "#17604a", band: "#f6d588" },
] as const;

const TRAY = 0.014, RISER = 0.71, GLASS = 0.57, BACK_X = -0.205, FRONT_X = 0.29;
/** A berry, tip up, seated on `y`. */
const berry = (k: Kit, dx: number, y: number, dz: number, r: number, hex: string) => k.lathe(dx, y, dz, [[r, 0], [0, r * 1.5]], [hex], 5);

/** A box with one or two bands and, if asked, a bow. Its height leaves out the bow. */
function gift(k: Kit, dx: number, y: number, dz: number, w: number, h: number, d: number, bands: 1 | 2, bow: boolean, { paper, band } = k.pick(WRAPS)) {
  k.box(dx, y, dz, w, h, d, paper);
  k.strap(dx, y, dz, w, h, d, band, true);
  if (bands === 2) k.strap(dx, y, dz, w, h + 0.001, d, band, false);
  if (bow) for (const s of [-1, 1]) k.bar(dx, y + h + 0.003, dz + s * 0.032, 0.056, 0.017, 0.024, band, band, false, 2);
}

/** One section of a case: `s` is its centre along the case, `y` the riser and glass surfaces. */
type Section = (k: Kit, s: number, riser: number, glass: number) => void;
/** Four places in a row at the glass. */
const ROW = [-0.405, -0.135, 0.135, 0.405] as const;

const cakes: Section = (k, s, riser, glass) => {
  const cake = k.pick(CAKES), r = 0.155, gap = 0.95, dz = s - 0.27, base = riser + 0.014, h = 0.1;
  k.pool(BACK_X, riser + 0.002, dz, 0.225, 0.24, "shadow");
  k.box(BACK_X, riser, dz, 0.35, 0.014, 0.35, GOLD);
  // The opening faces the shopper, so the strata read from the aisle.
  k.lathe(BACK_X, base, dz, [[r, 0], [r, h - 0.014], [r - 0.016, h], [0, h + 0.0001]], [cake.coat, cake.top, cake.top], 8, gap / 2, Math.PI * 2 - gap);
  const strata = [[0.034, cake.sponge], [0.02, cake.fill], [0.046, cake.top]] as const;
  k.cut(BACK_X, base, dz, r - 0.004, gap / 2, -1, strata);
  k.cut(BACK_X, base, dz, r - 0.004, -gap / 2, 1, strata);
  for (let i = 0; i < 5; i++) {
    const a = 0.95 + i * 1.096;
    berry(k, BACK_X + 0.1 * Math.cos(a), base + h, dz + 0.1 * Math.sin(a), 0.027, cake.berry);
  }
  // A roll beside it, dark by a pale cake and pale by any other.
  const roll = cake === CAKES[0] ? CAKES[1] : CAKES[0], z = s + 0.27;
  k.pool(BACK_X, riser + 0.002, z, 0.17, 0.25, "shadow");
  k.box(BACK_X, riser, z, 0.23, 0.012, 0.4, GOLD);
  k.bar(BACK_X, riser + 0.012, z, 0.34, 0.085, 0.09, roll.top, roll.sponge, false, 4);
  for (const i of [-1, 0, 1]) berry(k, BACK_X, riser + 0.1, z + i * 0.1, 0.027, roll.berry);
  // Two shortcakes, then two of another kind.
  const other = k.pick(CAKES.slice(1));
  k.pool(FRONT_X, glass + 0.002, s, 0.16, 0.54, "shadow");
  for (const [i, at] of ROW.entries()) {
    const kind = i < 2 ? CAKES[0] : other;
    const top = k.slice(FRONT_X, glass, s + at, 0.21, 0.15, [[0.032, kind.sponge], [0.016, kind.fill], [0.04, kind.top]]);
    berry(k, FRONT_X - 0.035, top, s + at, 0.029, kind.berry);
  }
};

const fruit: Section = (k, s, riser, glass) => {
  const dz = s + 0.25, lead = k.pick(FRUIT), other = FRUIT[(FRUIT.indexOf(lead) + 1) % FRUIT.length]!;
  k.pool(BACK_X, riser + 0.002, dz, 0.235, 0.25, "shadow");
  k.lathe(BACK_X, riser, dz, [[0.15, 0], [0.182, 0.046], [0, 0.056]], [CRUST, CREAM], 7);
  for (let i = 0; i < 6; i++) {
    const a = i / 6 * Math.PI * 2, f = i % 2 ? other : lead;
    k.round(BACK_X + 0.105 * Math.cos(a), riser + 0.078, dz + 0.105 * Math.sin(a), 0.054, a, 0.42, f.rim, f.heart, 5);
  }
  berry(k, BACK_X, riser + 0.05, dz, 0.055, CREAM);
  gift(k, BACK_X, riser, s - 0.27, 0.24, 0.08, 0.34, 1, false);
  k.pool(BACK_X, riser + 0.002, s - 0.27, 0.19, 0.24, "shadow");
  // Tartlets in flared crusts, a glazed dome in each and a dot of cream on it: two of a colour, then two of the next.
  k.pool(FRONT_X, glass + 0.002, s, 0.15, 0.54, "shadow");
  for (const [i, at] of ROW.entries()) {
    k.lathe(FRONT_X, glass, s + at, [[0.062, 0], [0.088, 0.036], [0, 0.066]], [CRUST, (i < 2 ? lead : other).rim], 6);
    berry(k, FRONT_X, glass + 0.058, s + at, 0.024, CREAM);
  }
};

const wafers: Section = (k, s, riser, glass) => {
  const { paper } = k.pick(WRAPS), dz = s - 0.22;
  // An open box, its lid leaning behind it, rolled wafers standing proud of the paper edge.
  k.box(BACK_X + 0.03, riser, dz, 0.26, 0.05, 0.4, paper);
  k.box(BACK_X - 0.14, riser, dz, 0.016, 0.15, 0.4, paper, 0, 0.24);
  k.pool(BACK_X + 0.03, riser + 0.002, dz, 0.2, 0.29, "shadow");
  for (let i = 0; i < 4; i++) k.bar(BACK_X + 0.03, riser + 0.049, dz + (i - 1.5) * 0.092, 0.225, 0.041, 0.042, i % 2 ? "#f0b65a" : "#d98e36", COCOA, true);
  gift(k, BACK_X, riser, s + 0.28, 0.22, 0.09, 0.28, 1, true);
  k.pool(BACK_X, riser + 0.002, s + 0.28, 0.17, 0.2, "shadow");
  // At the glass, Japanese sweets on red lacquer and bevelled bonbons on a pale board.
  k.pool(FRONT_X, glass + 0.002, s, 0.17, 0.54, "shadow");
  k.box(FRONT_X, glass, s - 0.25, 0.23, 0.02, 0.45, VERMILION);
  k.box(FRONT_X, glass, s + 0.25, 0.23, 0.02, 0.45, IVORY);
  for (const [i, sweet] of WAGASHI.entries()) {
    const at = (i - 1) * 0.145;
    k.lathe(FRONT_X, glass + 0.02, s - 0.25 + at, [[0.056, 0], [0.05, 0.034], [0, 0.056]], [sweet], 6);
    k.lathe(FRONT_X, glass + 0.02, s + 0.25 + at, [[0.076, 0], [0.056, 0.04], [0, 0.0402]], [COCOA, "#84431f"], 4, Math.PI / 4);
  }
};

const wrapped: Section = (k, s, riser, glass) => {
  // Neighbours take the next pair, so no two boxes side by side match.
  const lead = WRAPS.indexOf(k.pick(WRAPS)), wrap = (i: number) => WRAPS[(lead + i) % WRAPS.length]!;
  gift(k, BACK_X, riser, s - 0.27, 0.27, 0.075, 0.38, 2, false, wrap(0));
  gift(k, BACK_X, riser + 0.079, s - 0.27, 0.19, 0.055, 0.27, 1, true, wrap(1));
  k.pool(BACK_X, riser + 0.002, s - 0.27, 0.21, 0.27, "shadow");
  // A cloth-wrapped box: four gathered sides, a waist and a flared knot.
  k.lathe(BACK_X, riser, s + 0.25, [[0.17, 0], [0.165, 0.075], [0.03, 0.11], [0.065, 0.15], [0, 0.135]], [wrap(2).paper], 4, Math.PI / 4);
  k.pool(BACK_X, riser + 0.002, s + 0.25, 0.2, 0.2, "shadow");
  for (const i of [-1, 0, 1]) {
    gift(k, FRONT_X, glass, s + i * 0.35, 0.22, 0.055 + (i + 1) * 0.012, 0.27, 1, false, wrap(i + 4));
  }
  k.pool(FRONT_X, glass + 0.002, s, 0.15, 0.6, "shadow");
};

export interface PatisserieBatch {
  goods: { position: Float32Array; normal: Float32Array; color: Float32Array; index: Uint32Array };
  glow: { position: Float32Array; normal: Float32Array; color: Float32Array; index: Uint32Array };
  /** One entry per stocked case, in counter order, with its vertex ranges in both meshes. */
  bays: { bay: PatisserieBay; set: PatisserieSet; span: number; triangles: number; goods: readonly [first: number, end: number]; glow: readonly [first: number, end: number] }[];
}

/** The floor's sweets as plain buffers in the renderer frame. A case's picks follow its listing's name, not its position. */
export function patisserieBatch(
  tenants: readonly Tenant[], rows: readonly SlotRow[], y: number, width: number, counters: readonly PatisserieBay[],
): PatisserieBatch | null {
  const goods = surface(3), glow = surface(4), bays: PatisserieBatch["bays"] = [];
  for (const bay of counters) {
    const tenant = bay.listing === undefined ? undefined : tenants[bay.listing];
    const set = bay.dressed && !bay.kind ? patisserieSet(tenant, rows) : null;
    if (!tenant || !set) continue;
    const seed = foodSeed(tenant.ja), span = (bay.showcaseWidth ?? width) - 0.16, run = span - 2 * PATISSERIE_CASE.endGap - 0.02;
    const first = [goods.position.length / 3, glow.position.length / 3, goods.index.length + glow.index.length] as const;
    const k = kitFor(goods, glow, { x: bay.x, y, z: bay.z, facing: bay.facing < 0 ? -1 : 1 }, mulberry(seed));
    const tray = k.pick(LACQUER);
    k.box(BACK_X, RISER, 0, 0.46, TRAY, run, tray);
    k.box(FRONT_X, GLASS, 0, 0.36, TRAY, run, tray);
    // The case light falls between the riser's pieces, warmest at its middle.
    k.pool(BACK_X, RISER + TRAY + 0.001, 0, 0.23, run / 2, "light");
    const sections = set === "gifts" ? [wrapped, wrapped, wrapped] : [cakes, fruit, wafers];
    // Neighbouring cases start on a different section.
    sections.forEach((_, i) => sections[(i + seed) % 3]!(k, (i - 1) * run / 3, RISER + TRAY, GLASS + TRAY));
    bays.push({ bay, set, span, triangles: (goods.index.length + glow.index.length - first[2]) / 3,
      goods: [first[0], goods.position.length / 3], glow: [first[1], glow.position.length / 3] });
  }
  if (!bays.length) return null;
  const pack = (s: Surface) => ({ position: new Float32Array(s.position), normal: new Float32Array(s.normal), color: new Float32Array(s.color), index: new Uint32Array(s.index) });
  return { goods: pack(goods), glow: pack(glow), bays };
}

/**
 * Remove case-food.ts's plain pieces from the stocked cases only, by closing the instance list up over them: every box
 * whose centre is in a case's goods space and whose length fits between the end gaps. The riser, back board, lip,
 * glow and rails run to within 3 cm of the case's ends, so none of them qualifies. Returns how many went.
 */
export function clearCaseBlocks(THREE: typeof T, display: T.InstancedMesh, y: number, bays: PatisserieBatch["bays"]) {
  const matrix = new THREE.Matrix4(), color = new THREE.Color();
  let kept = 0;
  const total = display.count;
  for (let i = 0; i < total; i++) {
    display.getMatrixAt(i, matrix);
    const e = matrix.elements, x = e[12]!, h = e[13]! - y, z = e[14]!, depth = Math.abs(e[10]!);
    const piece = h > 0.575 && h < 0.86 && bays.some(({ bay, span }) =>
      Math.abs(x - bay.x) < 0.5 && Math.abs(z - bay.z) + depth / 2 < span / 2 - 0.095);
    if (piece) continue;
    if (kept !== i) {
      display.getColorAt(i, color);
      display.setMatrixAt(kept, matrix);
      display.setColorAt(kept, color);
    }
    kept++;
  }
  display.count = kept;
  display.instanceMatrix.needsUpdate = true;
  if (display.instanceColor) display.instanceColor.needsUpdate = true;
  return total - kept;
}

/** The floor's two meshes (lit goods, then blended shadows and light), or null when no case is stocked. The caller owns geometry and materials. */
export function buildSeibuPatisserie(
  THREE: typeof T, level: string, tenants: readonly Tenant[], rows: readonly SlotRow[], y: number, width: number,
  counters: readonly PatisserieBay[], envMap?: T.Texture | null,
) {
  const batch = patisserieBatch(tenants, rows, y, width, counters);
  if (!batch) return null;
  const geometry = (part: PatisserieBatch["goods"], channels: number) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(part.position, 3));
    g.setAttribute("normal", new THREE.BufferAttribute(part.normal, 3));
    g.setAttribute("color", new THREE.BufferAttribute(part.color, channels));
    g.setIndex(new THREE.BufferAttribute(part.index, 1));
    g.computeBoundingBox();
    g.computeBoundingSphere();
    return g;
  };
  // Lit like Tobu's kiosks: a soft sheen, and part of each piece's own colour as warm case light. The shader hook
  // also keeps the vertex colours through the station skin (astraSkin.ts leaves hooked materials alone).
  const sheen = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0, envMap: envMap ?? null, envMapIntensity: 0.6, fog: false });
  sheen.name = "seibu-patisserie";
  sheen.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace("#include <emissivemap_fragment>",
      "#include <emissivemap_fragment>\n\ttotalEmissiveRadiance += diffuseColor.rgb * vec3(0.62, 0.54, 0.45);");
  };
  sheen.customProgramCacheKey = () => "seibu-patisserie-case-light";
  const blend = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, fog: false });
  blend.name = "seibu-patisserie-pools";
  const goods = new THREE.Mesh(geometry(batch.goods, 3), sheen), glow = new THREE.Mesh(geometry(batch.glow, 4), blend);
  goods.name = `seibu-patisserie-${level}`;
  glow.name = `seibu-patisserie-pools-${level}`;
  // Before the case glass, which is blended too.
  glow.renderOrder = -1;
  goods.userData.seibuPatisserie = {
    triangles: (batch.goods.index.length + batch.glow.index.length) / 3,
    bays: batch.bays.map(({ bay, set }) => ({ x: bay.x, z: bay.z, facing: bay.facing < 0 ? -1 : 1, listing: bay.listing!, set })),
  };
  return { meshes: [goods, glow] as const, bays: batch.bays };
}
