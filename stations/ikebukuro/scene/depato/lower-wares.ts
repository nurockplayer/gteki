// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
/**
 * 2026-12-23 JST. Sculpted stock for the lower floors (B2, B1, 1F) of Seibu Main, Esola, LUMINE and both PARCO
 * buildings, high tier only, inside the fixtures frontage-display.ts already builds there. Seibu B1 keeps its own
 * module (seibu-patisserie.ts) and Tobu is not handled here.
 *
 * The fixture and the listing's own directory category decide the goods. Seibu's B2 guide files all sixty food
 * listings under one category, so there an explicit food word in the listed name (サラダ, 水産, 餃子) picks the
 * counter; a name without one gets a neutral prepared-food counter, stable by name. Everything is generic and
 * illustrative: no text, logo, price or named product, and no claim about what a shop really sells.
 *
 * Each bay lists the free air it may use (`zones`), measured from frontage-display.ts, and every piece stays in it:
 * over a counter's collider, or against a portal's back wall where the wall already stops the walker. Nothing here
 * adds a collider, a sign or a light. One indexed vertex-coloured mesh, so one draw, per floor.
 */
import type * as T from "three";
import { foodSeed } from "./case-food.ts";
import type { depatoFrontages, DepatoLayout } from "./layout.ts";

/** Most triangles one bay and one floor may spend. */
export const LOWER_WARES_BAY_BUDGET = 3_200, LOWER_WARES_FLOOR_BUDGET = 64_000;

export type WareFixture = "kiosk" | "counter" | "rail" | "vanity" | "portal" | "case" | "lidded" | "open" | "ledge" | "shelved";
/** Free air in a bay's frame: x toward the shopper, y above the floor, z along the frontage. */
export interface WareZone { x0: number; x1: number; y0: number; y1: number; z0: number; z1: number }
type Bay = ReturnType<typeof depatoFrontages>["counters"][number];
type Floor = DepatoLayout["floors"][number];
type P = readonly [number, number, number];

const STORES = new Set(["seibu-ikebukuro", "esola-ikebukuro", "lumine-ikebukuro", "ikebukuro-parco", "ikebukuro-pparco"]);

/** The fixture frontage-display.ts builds for this bay, or null where this module has nothing to add. */
export function wareFixture(store: string, level: string, bay: Bay, category: string, palette: boolean): WareFixture | null {
  if (!STORES.has(store) || !["B2", "B1", "1F"].includes(level) || (store === "seibu-ikebukuro" && level === "B1")) return null;
  if (bay.kind) return bay.kind === "fragrance" ? "vanity" : bay.kind === "island" ? null : "portal";
  if (!palette) return store === "seibu-ikebukuro" ? "kiosk" : /ファッション/u.test(category) ? "rail" : "counter";
  if (bay.dressed) return store === "lumine-ikebukuro" ? "lidded" : "case";
  if (bay.display === "fashion") return "open";
  if (bay.display === "accessories" || bay.display === "beauty") return "ledge";
  return /characters? goods|smart phone case|travel agency/i.test(category) ? "shelved" : null;
}

export type FreshFood = "seafood" | "meat" | "grill" | "fried" | "rice" | "dumpling" | "salad" | "bento" | "deli";
const FRESH: readonly (readonly [FreshFood, RegExp])[] = [
  ["fried", /とんかつ|コロッケ|天ぷら/u], ["dumpling", /餃子/u], ["rice", /寿司|キンパ|俵|弁当|むすび/u],
  ["salad", /サラダ|菜|オーガニック/u], ["seafood", /水産|魚|かに|まぐろ|鰻/u],
  ["grill", /鳥|鶏|串/u], ["meat", /肉|ミート|ステーキ/u],
];
/** A Seibu B2 counter's food: the first explicit food word in the listed name, else a neutral family by name. */
export function freshFood(name: string): FreshFood {
  return FRESH.find(([, word]) => word.test(name))?.[0] ?? (["bento", "deli", "salad"] as const)[foodSeed(name) % 3]!;
}

const linear = (hex: string): P => [1, 3, 5].map(i => {
  const c = parseInt(hex.slice(i, i + 2), 16) / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}) as unknown as P;
const sub = (a: P, b: P): P => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: P, b: P) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a: P): P => { const l = Math.hypot(...a); return [a[0] / l, a[1] / l, a[2] / l]; };
const cross = (a: P, b: P): P => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
/** Baked grounding: a piece's foot is darker than its top. */
const FOOT = 0.7;

interface Buffers { position: number[]; normal: number[]; color: number[]; index: number[] }

/** Convex solids in one bay's frame, standing on `y`. */
function kitFor(out: Buffers, bay: { x: number; z: number; facing: number }, floorY: number, seed: number) {
  const f = bay.facing < 0 ? -1 : 1;
  let state = seed;
  /** A convex polygon of a solid that holds `inside`; `smooth` gives each corner its own normal. */
  const face = (points: readonly P[], inside: P, hex: string, foot: number, smooth?: readonly P[]) => {
    const tone = linear(hex), first = out.position.length / 3;
    let n = unit(cross(sub(points[1]!, points[0]!), sub(points[2]!, points[0]!)));
    const flip = dot(n, sub(points[0]!, inside)) < 0;
    if (flip) n = [-n[0], -n[1], -n[2]];
    points.forEach((p, i) => {
      const m = smooth?.[i] ?? n, shade = p[1] <= foot + 1e-6 ? FOOT : 1;
      out.position.push(bay.x + f * p[0], floorY + p[1], bay.z + p[2]);
      out.normal.push(f * m[0], m[1], m[2]);
      out.color.push(tone[0] * shade, tone[1] * shade, tone[2] * shade);
    });
    // The mirrored shopper side turns the winding over.
    for (let i = 1; i < points.length - 1; i++) {
      if (flip !== f < 0) out.index.push(first, first + i + 1, first + i); else out.index.push(first, first + i, first + i + 1);
    }
  };
  const ring = (seg: number) => Array.from({ length: seg + 1 }, (_, i): readonly [number, number] => {
    const a = i / seg * Math.PI * 2;
    return [Math.cos(a), Math.sin(a)];
  });
  const kit = {
    /** Deterministic 0..1, seeded by the listed name. */
    rand() {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      return state / 4294967296;
    },
    pick: <V>(list: readonly V[]): V => list[Math.floor(kit.rand() * list.length)]!,
    /** w toward the shopper, d along the frontage; `taper` scales the top. */
    box(x: number, y: number, z: number, w: number, h: number, d: number, hex: string, taper = 1, yaw = 0) {
      const c = Math.cos(yaw), s = Math.sin(yaw), inside: P = [x, y + h / 2, z];
      const at = (sx: number, up: number, sz: number): P => {
        const k = up ? taper : 1, lx = sx * w / 2 * k, lz = sz * d / 2 * k;
        return [x + lx * c + lz * s, y + up * h, z + lz * c - lx * s];
      };
      for (const up of [0, 1]) face([at(-1, up, -1), at(-1, up, 1), at(1, up, 1), at(1, up, -1)], inside, hex, y);
      for (const side of [-1, 1]) {
        face([at(side, 0, -1), at(side, 1, -1), at(side, 1, 1), at(side, 0, 1)], inside, hex, y);
        face([at(-1, 0, side), at(-1, 1, side), at(1, 1, side), at(1, 0, side)], inside, hex, y);
      }
    },
    /** Upright frustum, r0 at the foot and r1 at the closed top. */
    can(x: number, y: number, z: number, r0: number, r1: number, h: number, hex: string, seg = 8) {
      const points = ring(seg), slope = (r0 - r1) / h, inside: P = [x, y + h / 2, z];
      for (let i = 0; i < seg; i++) {
        const [a, b] = [points[i]!, points[i + 1]!], na = unit([a[0], slope, a[1]]), nb = unit([b[0], slope, b[1]]);
        face([[x + r0 * a[0], y, z + r0 * a[1]], [x + r1 * a[0], y + h, z + r1 * a[1]],
          [x + r1 * b[0], y + h, z + r1 * b[1]], [x + r0 * b[0], y, z + r0 * b[1]]], inside, hex, y, [na, na, nb, nb]);
      }
      face(points.slice(0, seg).map(([c, s]): P => [x + r1 * c, y + h, z + r1 * s]), inside, hex, y);
    },
    /** Upper half of an ellipsoid. */
    dome(x: number, y: number, z: number, rx: number, h: number, rz: number, hex: string, seg = 6) {
      const points = ring(seg), inside: P = [x, y, z], tiers = [0, 0.6, 1.1].map(a => [Math.cos(a), Math.sin(a)] as const);
      const at = (t: readonly [number, number], p: readonly [number, number]): P => [x + rx * t[0] * p[0], y + h * t[1], z + rz * t[0] * p[1]];
      const n = (t: readonly [number, number], p: readonly [number, number]) => unit([t[0] * p[0] / rx, t[1] / h, t[0] * p[1] / rz]);
      for (let i = 0; i < seg; i++) {
        const a = points[i]!, b = points[i + 1]!;
        for (let k = 0; k < 2; k++) {
          const low = tiers[k]!, high = tiers[k + 1]!;
          face([at(low, a), at(high, a), at(high, b), at(low, b)], inside, hex, y, [n(low, a), n(high, a), n(high, b), n(low, b)]);
        }
        const last = tiers[2]!;
        face([at(last, a), [x, y + h, z], at(last, b)], inside, hex, y, [n(last, a), [0, 1, 0], n(last, b)]);
      }
    },
    /** A thin square rod between two points. */
    bar(a: P, b: P, r: number, hex: string) {
      const along = unit(sub(b, a)), s = unit(cross(along, Math.abs(along[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0])), t = cross(along, s);
      const inside: P = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
      const corner = (p: P, k: number): P => {
        const u = k === 0 || k === 3 ? r : -r, v = k < 2 ? r : -r;
        return [p[0] + s[0] * u + t[0] * v, p[1] + s[1] * u + t[1] * v, p[2] + s[2] * u + t[2] * v];
      };
      for (let k = 0; k < 4; k++) face([corner(a, k), corner(b, k), corner(b, (k + 1) % 4), corner(a, (k + 1) % 4)], inside, hex, -Infinity);
    },
    /** A disc on edge facing the shopper: a dial or a mirror. `y` is its centre. */
    wheel(x: number, y: number, z: number, r: number, w: number, hex: string, seg = 12) {
      const points = ring(seg), inside: P = [x, y, z];
      const at = (side: number, p: readonly [number, number]): P => [x + side * w / 2, y + r * p[0], z + r * p[1]];
      for (let i = 0; i < seg; i++) {
        const a = points[i]!, b = points[i + 1]!;
        face([at(-1, a), at(1, a), at(1, b), at(-1, b)], inside, hex, -Infinity);
      }
      face(points.slice(0, seg).map(p => at(1, p)), inside, hex, -Infinity);
    },
    /** A carrying handle over `z`, along the frontage. */
    arch(x: number, y: number, z: number, half: number, rise: number, hex: string, r = 0.006): void {
      const at = (i: number): P => [x, y + rise * Math.sin(Math.PI * i / 5), z - half * Math.cos(Math.PI * i / 5)];
      for (let i = 0; i < 5; i++) kit.bar(at(i), at(i + 1), r, hex);
    },
  };
  return kit;
}
type Kit = ReturnType<typeof kitFor>;

/** Even centres between z0 and z1, as many as `pitch` allows. */
const fit = (z0: number, z1: number, pitch: number) => {
  const n = Math.max(1, Math.floor((z1 - z0) / pitch));
  return Array.from({ length: n }, (_, i) => z0 + (i + 0.5) * (z1 - z0) / n);
};

const WALNUT = "#5a3b2a", LACQUER = "#2c1d19", BRASS = "#b39b76", CREAM = "#f4eee1", STONE = "#e6ded2", INK = "#292729";
const GREENS = ["#5f8a3f", "#7fa34a", "#3f7044"], CRUST = ["#c58238", "#b4702c", "#d29a50"], SAVOURY = ["#c98f4f", "#7f8f4e", "#b5553a", "#d9a441", "#8b5a3a"];
const HARVEST = ["#c8402f", "#e0892c", "#6f9a3e", "#7b3f6e", "#e2c13f"], PAPER = ["#7d2f33", "#2f4a3f", "#313c5c", "#b89a62", "#d8ccb2"];
const CLOTH = [["#efe6d8", "#c9a28f", "#8b6b61", "#d9c6b5"], ["#2f3b52", "#6f829a", "#d8dcdf", "#a89a86"], ["#d8aeb8", "#f0e2e3", "#8f7f9c", "#b8c0a8"], ["#3c3b3a", "#8a8378", "#c4b8a2", "#5d6b58"]] as const;
const LEATHER = ["#8b4b2f", "#2f2b2c", "#c79a6b", "#7a2f36", "#59664d", "#d9c7ac"], BLOOM = ["#e58ba0", "#f1c75b", "#f6efe6", "#c65a6b", "#a98bc9", "#ec9a62"];
const LIQUID = ["#d99a5b", "#c77f86", "#7f9f98", "#e3c98d", "#8d86ad"];

// Pieces -------------------------------------------------------------------------------------------------------

function jar(k: Kit, x: number, y: number, z: number, r: number, h: number, body: string, lid: string) {
  k.can(x, y, z, r, r, h * 0.84, body, 7);
  k.can(x, y + h * 0.84, z, r * 1.06, r * 1.06, h * 0.16, lid, 7);
}
function pack(k: Kit, x: number, y: number, z: number, w: number, h: number, d: number, body: string, lid: string) {
  k.box(x, y, z, w, h * 0.78, d, body);
  k.box(x, y + h * 0.78, z, w + 0.006, h * 0.22, d + 0.006, lid);
}
function bottle(k: Kit, x: number, y: number, z: number, r: number, h: number, body: string, cap: string) {
  k.can(x, y, z, r, r * 0.92, h * 0.72, body, 7);
  k.can(x, y + h * 0.72, z, r * 0.42, r * 0.42, h * 0.28, cap, 5);
}
/** A square perfume flacon with a collar and a block stopper. */
function flacon(k: Kit, x: number, y: number, z: number, h: number, d: number, body: string, cap: string) {
  k.box(x, y, z, 0.05, h * 0.68, d, body, 0.94);
  k.box(x, y + h * 0.68, z, 0.022, h * 0.06, 0.026, BRASS);
  k.box(x, y + h * 0.74, z, 0.034, h * 0.26, 0.04, cap);
}
/** A structured handbag, its handle up to 0.1 m over `h`. */
function bag(k: Kit, x: number, y: number, z: number, w: number, h: number, d: number, tone: string, flap: boolean) {
  k.box(x, y, z, w, h, d, tone, 0.82);
  if (flap) k.box(x, y + h * 0.5, z, w * 0.98, h * 0.51, d * 0.72, tone, 0.88);
  else k.box(x, y + h * 0.12, z, w * 1.0, h * 0.1, d * 0.5, INK);
  k.box(x + w * 0.46, y + h * 0.46, z, 0.014, 0.034, 0.05, "#d8b468");
  k.arch(x, y + h - 0.004, z, d * 0.26, 0.09, flap ? tone : LACQUER);
}
/** A pair of shoes, toes to the shopper; `s` 1 is 0.24 m long. */
function shoes(k: Kit, x: number, y: number, z: number, tone: string, sole: string, s = 1) {
  for (const side of [-1, 1]) {
    const c = z + side * 0.05 * s;
    k.box(x, y, c, 0.24 * s, 0.018 * s, 0.08 * s, sole);
    k.dome(x + 0.05 * s, y + 0.018 * s, c, 0.068 * s, 0.05 * s, 0.038 * s, tone);
    k.box(x - 0.05 * s, y + 0.018 * s, c, 0.13 * s, 0.072 * s, 0.07 * s, tone, 0.8);
  }
}
function folded(k: Kit, x: number, y: number, z: number, tones: readonly string[], n: number) {
  for (let i = 0; i < n; i++) k.box(x, y + i * 0.044, z, 0.23 - (i % 2) * 0.012, 0.042, 0.25 - (i % 3) * 0.012, tones[i % tones.length]!, 0.97);
}
/** A vase of blooms no wider than `r` × 1.03 either way and no taller than `h`. */
function bouquet(k: Kit, x: number, y: number, z: number, r: number, h: number) {
  const tone = k.pick(BLOOM), second = k.pick(BLOOM), vase = h * 0.4;
  k.can(x, y, z, r * 0.42, r * 0.58, vase, k.pick(["#8fa3a3", "#d9d2c4", "#6d7f78"]));
  k.dome(x, y + vase, z, r * 0.62, h * 0.24, r * 0.62, k.pick(GREENS));
  for (let i = 0; i < 6; i++) {
    const a = i / 6 * Math.PI * 2, bx = x + Math.cos(a) * r * 0.7, bz = z + Math.sin(a) * r * 0.7, by = y + h * (0.66 + 0.14 * (i % 2));
    k.bar([x + Math.cos(a) * r * 0.25, y + vase, z + Math.sin(a) * r * 0.25], [bx, by, bz], 0.005, GREENS[2]!);
    k.dome(bx, by, bz, r * 0.32, h * 0.13, r * 0.32, i % 2 ? tone : second);
  }
  k.dome(x, y + h * 0.84, z, r * 0.34, h * 0.15, r * 0.34, tone);
}
/** A generic soft toy: body, head and two ears, 0.24 m tall. */
function plush(k: Kit, x: number, y: number, z: number, tone: string) {
  k.dome(x, y, z, 0.075, 0.14, 0.075, tone);
  k.dome(x, y + 0.1, z, 0.08, 0.115, 0.088, tone);
  for (const side of [-1, 1]) k.dome(x, y + 0.185, z + side * 0.05, 0.022, 0.05, 0.026, tone, 5);
  k.dome(x + 0.045, y + 0.012, z, 0.038, 0.09, 0.044, CREAM, 5);
}
/** A round layer cake with berries, up to `r` wide and 0.19 m tall. */
function cake(k: Kit, x: number, y: number, z: number, r: number, body: string, glaze: string) {
  k.can(x, y, z, r, r * 0.98, 0.1, body, 10);
  k.can(x, y + 0.1, z, r, r * 0.94, 0.022, glaze, 10);
  for (let i = 0; i < 4; i++) {
    const a = i / 4 * Math.PI * 2;
    k.dome(x + Math.cos(a) * r * 0.55, y + 0.122, z + Math.sin(a) * r * 0.55, 0.026, 0.036, 0.026, "#b5303f", 5);
  }
}
function cup(k: Kit, x: number, y: number, z: number, h: number, body: string, top: string) {
  k.can(x, y, z, h * 0.32, h * 0.44, h * 0.8, body);
  k.dome(x, y + h * 0.8, z, h * 0.42, h * 0.2, h * 0.42, top);
}
/** A coated apple on its stick, r × 1.5 + 0.08 m tall. */
function apple(k: Kit, x: number, y: number, z: number, r: number, tone: string) {
  k.can(x, y, z, r * 0.55, r, r * 0.75, tone);
  k.dome(x, y + r * 0.75, z, r, r * 0.75, r, tone, 8);
  k.bar([x, y + r * 1.45, z], [x, y + r * 1.5 + 0.08, z], 0.005, "#d8bd8d");
}
function bust(k: Kit, x: number, y: number, z: number, h: number, velvet: string, metal: string) {
  k.can(x, y, z, h * 0.32, h * 0.22, h * 0.72, velvet);
  k.dome(x, y + h * 0.7, z, h * 0.22, h * 0.28, h * 0.22, velvet);
  const front = x + h * 0.32;
  for (const side of [-1, 1]) k.bar([front, y + h * 0.78, z + side * h * 0.2], [front, y + h * 0.42, z], 0.003, metal);
  k.box(front, y + h * 0.32, z, 0.012, h * 0.1, h * 0.08, k.pick(["#e9eef2", "#7f2f45", "#2f5b6d"]));
}

// Counter goods ------------------------------------------------------------------------------------------------

/** The stepped bed over a legacy counter top (0.95 m): front step, rear step, back-board shelf. */
const FRONT = 1.02, REAR = 1.11, SHELF = 1.42;
type Spread = (k: Kit, h: number) => void;
const FRESH_BED: Record<FreshFood, string> = { seafood: "#dcecf0", meat: INK, grill: LACQUER, fried: "#8a6a45", rice: WALNUT, dumpling: "#7a4a30", salad: "#a9824f", bento: LACQUER, deli: "#3b4440" };
// Sixty counters share B2. Space the individual samples across the entire
// tray and leave room between them for the contrasting display bed.
const samples = (h: number, pitch: number) => fit(-h, h, pitch * 2.6);
const FRESH_SPREAD: Record<FreshFood, Spread> = {
  // Fillets on ice; whole fish on the bank behind.
  seafood(k, h) {
    for (const z of samples(h, 0.2)) {
      k.box(0.2, FRONT, z, 0.26, 0.034, 0.13, k.pick(["#e8805f", "#c9434b", "#f0d9cc"]), 0.92, 0.12);
      for (const dx of [-0.06, 0.05]) k.box(0.2 + dx, FRONT + 0.032, z, 0.012, 0.005, 0.11, "#f8e7dc", 1, 0.12);
    }
    for (const z of samples(h, 0.42)) {
      const skin = k.pick(["#9fb0b8", "#c96a5c", "#75899a"]);
      k.dome(-0.19, REAR, z - 0.02, 0.06, 0.075, 0.15, skin, 8);
      k.box(-0.19, REAR + 0.014, z + 0.155, 0.1, 0.016, 0.06, skin, 0.7);
      for (const [dx, dz] of [[-0.12, -0.08], [0.12, 0.06]] as const) k.dome(-0.19 + dx, REAR, z + dz, 0.05, 0.045, 0.07, "#f3fafc", 5);
    }
  },
  // Sliced trays with green dividers; joints and thick cuts behind.
  meat(k, h) {
    for (const z of samples(h, 0.3)) {
      const cut = k.pick(["#b23a3f", "#c5525a", "#9c2f38"]);
      k.box(0.2, FRONT, z, 0.34, 0.014, 0.25, "#e9e5dc");
      for (let j = 0; j < 4; j++) {
        k.box(0.08 + j * 0.08, FRONT + 0.014, z, 0.07, 0.024, 0.21, cut, 0.94);
        k.box(0.08 + j * 0.08, FRONT + 0.037, z, 0.018, 0.004, 0.19, "#f3d9cf");
      }
      k.box(0.2, FRONT, z + 0.14, 0.3, 0.055, 0.006, GREENS[0]!);
    }
    samples(h, 0.36).forEach((z, i) => {
      if (i % 2) { for (let j = 0; j < 3; j++) k.box(-0.19, REAR + j * 0.046, z, 0.24, 0.044, 0.27, j % 2 ? "#f0d3c8" : "#a83a40", 0.95); }
      else k.dome(-0.19, REAR, z, 0.11, 0.13, 0.15, "#8e4033", 9);
    });
  },
  // Glazed skewers; whole roast birds behind.
  grill(k, h) {
    for (const z of samples(h, 0.105)) {
      const glaze = k.pick(["#8f4a22", "#a65a2a", "#74391c"]);
      k.box(0.2, FRONT + 0.012, z, 0.36, 0.006, 0.006, "#d9bd86");
      for (let j = 0; j < 3; j++) k.box(0.13 + j * 0.08, FRONT, z, 0.066, 0.034, 0.055, glaze, 0.84);
    }
    for (const z of samples(h, 0.4)) {
      k.dome(-0.19, REAR, z, 0.11, 0.14, 0.15, "#b9702f", 9);
      for (const side of [-1, 1]) k.dome(-0.1, REAR, z + side * 0.11, 0.07, 0.07, 0.042, "#a55f26");
    }
  },
  // Croquettes; sliced cutlets on cabbage behind.
  fried(k, h) {
    for (const z of samples(h, 0.13)) for (const x of [0.11, 0.29]) k.dome(x, FRONT, z, 0.068, 0.056, 0.05, k.pick(CRUST));
    for (const z of samples(h, 0.31)) {
      const crust = k.pick(CRUST);
      for (let j = 0; j < 5; j++) k.box(-0.27 + j * 0.054, REAR, z, 0.044, 0.05, 0.22, crust, 0.9);
      k.dome(-0.335, REAR, z, 0.036, 0.06, 0.11, "#c9d99a");
    }
  },
  // Lacquer trays of nigiri; cut rolls and wrapped sets behind.
  rice(k, h) {
    for (const z of samples(h, 0.4)) {
      k.box(0.2, FRONT, z, 0.36, 0.016, 0.37, LACQUER);
      for (const dx of [-0.085, 0.085]) for (const dz of [-0.115, 0, 0.115]) {
        k.box(0.2 + dx, FRONT + 0.016, z + dz, 0.13, 0.032, 0.06, "#f7f4ea", 0.88);
        k.box(0.2 + dx, FRONT + 0.047, z + dz, 0.142, 0.014, 0.066, k.pick(["#e8805f", "#c33f4a", "#f2dccb", "#e8b93f"]), 0.9);
      }
    }
    for (const z of samples(h, 0.16)) {
      k.can(-0.08, REAR, z, 0.055, 0.055, 0.06, "#1d2a22");
      k.can(-0.08, REAR + 0.06, z, 0.047, 0.047, 0.004, "#f7f4ea");
      k.can(-0.08, REAR + 0.064, z, 0.018, 0.018, 0.005, k.pick(HARVEST), 5);
    }
    for (const z of samples(h, 0.27)) pack(k, -0.27, REAR, z, 0.16, 0.1 + k.rand() * 0.08, 0.22, k.pick(PAPER), CREAM);
  },
  // Pleated dumplings; stacked bamboo steamers behind.
  dumpling(k, h) {
    for (const z of samples(h, 0.14)) for (const x of [0.11, 0.29]) k.dome(x, FRONT, z, 0.07, 0.055, 0.05, k.pick(["#f0e2c8", "#e6c894", "#efe8da"]));
    samples(h, 0.4).forEach((z, i) => {
      const layers = 1 + i % 2;
      for (let j = 0; j < layers; j++) {
        k.can(-0.19, REAR + j * 0.075, z, 0.168, 0.168, 0.062, "#c79a5c", 12);
        k.can(-0.19, REAR + j * 0.075 + 0.062, z, 0.172, 0.172, 0.013, "#a87a42", 12);
      }
      for (const [dx, dz] of [[-0.07, -0.07], [0.07, -0.07], [-0.07, 0.07], [0.07, 0.07]] as const) k.dome(-0.19 + dx, REAR + layers * 0.075, z + dz, 0.055, 0.055, 0.055, "#f6f0e4");
    });
  },
  // Bowls of leaves; crates of vegetables behind.
  salad(k, h) {
    for (const z of samples(h, 0.3)) {
      k.can(0.2, FRONT, z, 0.075, 0.13, 0.065, CREAM, 10);
      k.dome(0.2, FRONT + 0.06, z, 0.112, 0.07, 0.112, k.pick(GREENS), 8);
      for (const [dx, dz] of [[0.05, 0.045], [-0.02, -0.055]] as const) k.dome(0.2 + dx, FRONT + 0.1, z + dz, 0.03, 0.036, 0.03, k.pick(HARVEST), 5);
    }
    for (const z of samples(h, 0.4)) {
      const crop = k.pick(HARVEST);
      k.box(-0.19, REAR, z, 0.36, 0.075, 0.36, "#b58d58");
      for (const dx of [-0.085, 0.085]) for (const dz of [-0.11, 0, 0.11]) k.dome(-0.19 + dx, REAR + 0.07, z + dz, 0.07, 0.08, 0.055, crop, 5);
    }
  },
  // Open boxed meals; tied stacks behind.
  bento(k, h) {
    for (const z of samples(h, 0.3)) {
      k.box(0.2, FRONT, z, 0.35, 0.04, 0.27, "#7b2f28");
      k.box(0.11, FRONT + 0.035, z, 0.13, 0.014, 0.23, "#f7f4ea");
      k.dome(0.11, FRONT + 0.048, z, 0.016, 0.014, 0.016, "#b5303f", 5);
      for (let j = 0; j < 4; j++) k.box(0.275, FRONT + 0.035, z + (j - 1.5) * 0.058, 0.16, 0.022 + (j % 2) * 0.012, 0.05, k.pick(SAVOURY), 0.9);
    }
    for (const z of samples(h, 0.3)) {
      for (let j = 0; j < 3; j++) pack(k, -0.19, REAR + j * 0.066, z, 0.27, 0.064, 0.24, k.pick(PAPER), LACQUER);
      k.box(-0.19, REAR, z, 0.284, 0.202, 0.03, "#e8dcc4");
    }
  },
  // Mounded platters; deep pots behind.
  deli(k, h) {
    for (const z of samples(h, 0.3)) {
      k.can(0.2, FRONT, z, 0.11, 0.138, 0.022, CREAM, 12);
      k.dome(0.2, FRONT + 0.02, z, 0.112, 0.08, 0.112, k.pick(SAVOURY), 9);
      for (const [dx, dz] of [[0.06, 0.03], [-0.03, -0.06]] as const) k.dome(0.2 + dx, FRONT + 0.06, z + dz, 0.03, 0.035, 0.03, k.pick([...GREENS, "#d9553a"]), 5);
    }
    for (const z of samples(h, 0.36)) {
      k.can(-0.19, REAR, z, 0.13, 0.155, 0.11, k.pick(["#4a3a33", "#34555a", "#7a4632"]), 12);
      k.dome(-0.19, REAR + 0.108, z, 0.138, 0.05, 0.138, k.pick(SAVOURY), 9);
      k.bar([-0.15, REAR + 0.13, z], [-0.05, REAR + 0.24, z + 0.05], 0.007, "#c9cdcc");
    }
  },
};

type Shelf = "pudding" | "cafe" | "cosmetics" | "salon" | "grocery" | "flower";
const shelfGoods = (category: string): Shelf | null => /プリン/u.test(category) ? "pudding" : /カフェ/u.test(category) ? "cafe" : /コスメ/u.test(category) ? "cosmetics" :
  /ヘアメイク/u.test(category) ? "salon" : /コンビニ/u.test(category) ? "grocery" : /フラワー/u.test(category) ? "flower" : null;
const SHELF_BED: Record<Shelf, string> = { pudding: "#ead9b4", cafe: "#8a6a45", cosmetics: STONE, salon: "#e9d4d2", grocery: "#4f7f9a", flower: "#66725e" };
const SHELF_SPREAD: Record<Shelf, Spread> = {
  pudding(k, h) {
    for (const z of fit(-h, h, 0.17)) {
      k.can(0.2, FRONT, z, 0.045, 0.052, 0.09, "#f1d487");
      k.can(0.2, FRONT + 0.09, z, 0.053, 0.053, 0.014, "#8c4b2d");
    }
    for (const z of fit(-h, h, 0.5)) {
      k.can(-0.19, REAR, z, 0.175, 0.18, 0.012, CREAM, 12);
      k.can(-0.19, REAR + 0.012, z, 0.14, 0.105, 0.11, "#efcf7c", 12);
      k.can(-0.19, REAR + 0.122, z, 0.11, 0.104, 0.012, "#7e3f1f", 12);
      k.dome(-0.19, REAR + 0.134, z, 0.045, 0.05, 0.045, CREAM);
      k.dome(-0.19, REAR + 0.176, z, 0.02, 0.03, 0.02, "#b5303f", 5);
    }
  },
  cafe(k, h) {
    for (const z of fit(-h, h, 0.27)) {
      k.can(0.2, FRONT, z, 0.075, 0.09, 0.012, CREAM, 10);
      cup(k, 0.2, FRONT + 0.012, z, 0.11, k.pick(["#f4eee1", "#5e7fa0", "#cf8f7a"]), "#c9955f");
    }
    fit(-h, h, 0.36).forEach((z, i) => {
      if (i % 3 === 0) bouquet(k, -0.19, REAR, z, 0.12, 0.27);
      else if (i % 3 === 1) for (let j = 0; j < 4; j++) k.can(-0.19, REAR + j * 0.04, z, 0.09, 0.14 - j * 0.012, 0.038, k.pick(["#5e7fa0", "#f4eee1", "#cfae7d"]), 10);
      else pack(k, -0.19, REAR, z, 0.2, 0.2, 0.24, k.pick(["#5e7fa0", "#cf8f7a", "#90a08a"]), CREAM);
    });
  },
  cosmetics(k, h) {
    for (const z of fit(-h, h, 0.19)) jar(k, 0.2, FRONT, z, 0.05, 0.07, k.pick(["#f0d5d6", "#e6e2ef", "#dbe7de"]), BRASS);
    for (const z of fit(-h, h, 0.17)) bottle(k, -0.17, REAR, z, 0.045, 0.16 + k.rand() * 0.08, k.pick(LIQUID), CREAM);
  },
  salon(k, h) {
    for (const z of fit(-h, h, 0.46)) {
      k.can(0.14, FRONT, z, 0.05, 0.055, 0.08, "#cdaeb0");
      for (const [dx, dz, up] of [[-0.02, -0.03, 0.17], [0.02, 0, 0.2], [-0.01, 0.03, 0.18]] as const) {
        k.bar([0.14 + dx * 0.5, FRONT + 0.075, z + dz * 0.5], [0.14 + dx, FRONT + up, z + dz], 0.006, LACQUER);
        k.dome(0.14 + dx, FRONT + up, z + dz, 0.018, 0.04, 0.018, "#c98b78", 5);
      }
      k.box(0.22, FRONT, z + 0.15, 0.2, 0.018, 0.12, "#b98f94");
    }
    for (const z of fit(-h, h, 0.62)) {
      k.can(-0.24, REAR, z, 0.08, 0.05, 0.02, BRASS);
      k.wheel(-0.24, REAR + 0.145, z, 0.128, 0.02, BRASS, 16);
      k.wheel(-0.226, REAR + 0.145, z, 0.112, 0.012, "#d3e0e2", 16);
      bottle(k, -0.14, REAR, z + 0.21, 0.035, 0.19, k.pick(LIQUID), LACQUER);
    }
  },
  grocery(k, h) {
    for (const z of fit(-h, h, 0.24)) for (let j = 0; j < 2; j++) pack(k, 0.2, FRONT + j * 0.062, z, 0.26 - j * 0.03, 0.06, 0.19, k.pick(HARVEST), CREAM);
    for (const z of fit(-h, h, 0.13)) bottle(k, -0.12, REAR, z, 0.04, 0.23, k.pick(["#7fa34a", "#e0892c", "#8fb6c9", "#5a3b2a"]), CREAM);
    for (const z of fit(-h, h, 0.3)) k.box(-0.28, REAR, z, 0.14, 0.24, 0.24, k.pick(["#c8402f", "#e2c13f", "#2f6f8a", "#6f9a3e"]), 0.94);
  },
  flower(k, h) {
    for (const z of fit(-h, h, 0.42)) {
      k.can(0.2, FRONT, z, 0.06, 0.08, 0.09, "#b3694a");
      k.dome(0.2, FRONT + 0.085, z, 0.12, 0.09, 0.12, k.pick(GREENS), 7);
      for (const [dx, dz] of [[0.05, 0.04], [-0.04, 0.05], [0, -0.06]] as const) k.dome(0.2 + dx, FRONT + 0.135, z + dz, 0.035, 0.04, 0.035, k.pick(BLOOM), 5);
    }
    for (const z of fit(-h, h, 0.56)) bouquet(k, -0.19, REAR, z, 0.17, 0.56);
  },
};

/** The bed, its goods and, unless the goods need the height, one stocked shelf on the back board. */
function counterTop(k: Kit, span: number, board: number, bed: string, spread: Spread, shelf: boolean): WareZone[] {
  const h = span / 2 - 0.06;
  k.box(0.195, 0.95, 0, 0.39, 0.07, 2 * h, bed);
  k.box(-0.19, 0.95, 0, 0.38, 0.16, 2 * h, bed);
  spread(k, h - 0.01);
  if (shelf) {
    const s = Math.min(h, board / 2 - 0.02);
    k.box(-0.315, SHELF - 0.02, 0, 0.145, 0.02, 2 * s, WALNUT);
    fit(-s, s, 0.22).forEach((z, i) => {
      if (i % 3 === 0) jar(k, -0.315, SHELF, z, 0.05, 0.13, k.pick(SAVOURY), INK);
      else if (i % 3 === 1) pack(k, -0.315, SHELF, z, 0.11, 0.16, 0.12, k.pick(PAPER), CREAM);
      else bottle(k, -0.315, SHELF, z, 0.036, 0.2, k.pick(["#3a4a2c", "#5a2f1f", "#c9a05a"]), CREAM);
    });
  }
  return [{ x0: -0.389, x1: 0.392, y0: 0.95, y1: 1.8, z0: -h, z1: h }];
}

// Beauty -------------------------------------------------------------------------------------------------------

type Beauty = "perfume" | "skincare" | "makeup" | "supplement";
function beauty(name: string, category: string): Beauty {
  if (/フレグランス|fragrance|香水/iu.test(category) || /フレグランス|パルファン|パルファム|パフューマリー/u.test(name)) return "perfume";
  if (/健康食品|サプリ/u.test(category)) return "supplement";
  return (["skincare", "perfume", "makeup"] as const)[foodSeed(name) % 3]!;
}
/** One row of beauty stock, at most 0.17 m deep and 0.25 m tall. */
function beautyRow(k: Kit, kind: Beauty, x: number, y: number, z0: number, z1: number) {
  if (kind === "perfume") {
    const tone = k.pick(LIQUID);
    fit(z0, z1, 0.17).forEach((z, i) => flacon(k, x, y, z, i % 3 ? 0.16 : 0.22, i % 3 ? 0.09 : 0.07, tone, i % 3 ? BRASS : INK));
  } else if (kind === "skincare") {
    const tone = k.pick(["#7a4a2a", "#e8e4da", "#50665a"]);
    fit(z0, z1, 0.14).forEach((z, i) => i % 5 === 4 ? jar(k, x, y, z, 0.05, 0.08, CREAM, BRASS) : bottle(k, x, y, z, 0.034, 0.21, tone, i % 5 > 1 ? CREAM : INK));
  } else if (kind === "makeup") {
    for (const z of fit(z0, z1, 0.25)) {
      const shell = k.pick([INK, "#c78f92", "#b39b76"]);
      k.box(x + 0.01, y, z, 0.1, 0.016, 0.16, shell);
      k.box(x - 0.045, y + 0.016, z, 0.01, 0.1, 0.16, shell);
      k.box(x - 0.038, y + 0.026, z, 0.006, 0.08, 0.14, "#d3e0e2");
      for (const [j, tone] of ["#d98a88", "#b9616a", "#e8c1a8"].entries()) k.box(x + 0.012, y + 0.016, z + (j - 1) * 0.048, 0.07, 0.004, 0.04, tone);
    }
  } else {
    fit(z0, z1, 0.2).forEach((z, i) => i % 2 ? k.box(x, y, z, 0.07, 0.2, 0.14, k.pick(["#b9c79c", "#ead9b4", "#c98f7a"]), 0.86)
      : jar(k, x, y, z, 0.058, 0.17, k.pick(["#e8e4da", "#6d8a5b"]), CREAM));
  }
}
/** Over a glazed beauty case: a stone shelf below the sign and three tester trays that leave the case readable. */
function vanity(k: Kit, span: number, kind: Beauty): WareZone[] {
  const z0 = -span / 2 + 0.13, z1 = span / 2 - 0.25, mid = (z0 + z1) / 2, top = 1.096;
  k.box(-0.29, 1.3, mid, 0.17, 0.016, z1 - z0, STONE);
  for (const z of [z0 + 0.01, mid, z1 - 0.01]) k.box(-0.29, top, z, 0.15, 0.204, 0.018, BRASS);
  beautyRow(k, kind, -0.29, 1.316, z0 + 0.03, z1 - 0.03);
  fit(z0, z1, 1.1).forEach((z, i) => {
    k.box(0.2, top, z, 0.28, 0.012, 0.42, i % 2 ? "#cfbfae" : STONE);
    const y = top + 0.012;
    if (kind === "makeup" && i % 2 === 0) {
      k.can(0.16, y, z, 0.05, 0.03, 0.02, BRASS);
      k.wheel(0.16, y + 0.125, z, 0.11, 0.018, BRASS, 16);
      k.wheel(0.173, y + 0.125, z, 0.095, 0.012, "#d3e0e2", 16);
      for (const side of [-1, 1]) for (const dx of [0.02, 0.1]) {
        k.can(0.16 + dx, y, z + side * 0.16, 0.014, 0.014, 0.05, INK, 6);
        k.can(0.16 + dx, y + 0.05, z + side * 0.16, 0.01, 0.007, 0.03, "#b5303f", 6);
      }
    } else if (kind === "skincare" && i % 2 === 0) {
      folded(k, 0.2, y, z - 0.07, [CREAM, "#d9d2c4"], 3);
      jar(k, 0.2, y, z + 0.14, 0.052, 0.09, "#e8e4da", BRASS);
    } else beautyRow(k, kind, 0.2, y, z - 0.2, z + 0.2);
  });
  return [{ x0: -0.385, x1: 0.42, y0: 1.095, y1: 1.6, z0, z1 }];
}

// Shop portals -------------------------------------------------------------------------------------------------

type Rail = "knit" | "bags" | "shoes" | "hats";
/** One shelf cell of clothing stock, at most 0.25 m deep and 0.37 m tall. */
function wardrobe(k: Kit, kind: Rail, x: number, y: number, z0: number, z1: number, tones: readonly string[]) {
  if (kind === "knit") fit(z0, z1, 0.32).forEach((z, i) => folded(k, x, y, z, [tones[i % tones.length]!, tones[(i + 1) % tones.length]!], 4 + i % 2));
  else if (kind === "bags") for (const z of fit(z0, z1, 0.42)) bag(k, x, y, z, 0.14, 0.22, 0.28, k.pick(LEATHER), k.rand() > 0.5);
  else if (kind === "shoes") for (const z of fit(z0, z1, 0.34)) shoes(k, x, y, z, k.pick(LEATHER), CREAM);
  else for (const z of fit(z0, z1, 0.32)) {
    const tone = k.pick(tones);
    k.can(x, y, z, 0.12, 0.12, 0.01, tone, 12);
    k.dome(x, y + 0.01, z, 0.075, 0.11, 0.085, tone, 8);
  }
}
const railOrder = (name: string): readonly Rail[] => ([["knit", "bags", "hats"], ["bags", "knit", "shoes"], ["shoes", "hats", "knit"]] as const)[foodSeed(name) % 3]!;
const clothOf = (name: string) => CLOTH[(foodSeed(name) >>> 3) % CLOTH.length]!;

/** Free air against a portal's back wall (face at -1.41 m): within the walker's radius of that wall's collider. */
const WALL = -1.26, WALL_X0 = -1.4, WALL_X1 = -1.12;
/** A clothes shop's back wall: drawers under three shelves whose stock steps from cell to cell. */
function wallShelves(k: Kit, z0: number, z1: number, name: string): WareZone[] {
  const order = railOrder(name), cloth = clothOf(name), length = z1 - z0, mid = (z0 + z1) / 2;
  const timber = [WALNUT, "#b08a5c", "#d9d4cb", "#4a4c50"][(foodSeed(name) >>> 5) % 4]!;
  const cells = Math.max(1, Math.round(length / 1.2)), cell = length / cells;
  for (let i = 0; i <= cells; i++) k.box(WALL, 0.04, Math.min(z1 - 0.0125, Math.max(z0 + 0.0125, z0 + i * cell)), 0.26, 1.42, 0.025, timber);
  [0.46, 0.94, 1.42].forEach((y, row) => {
    k.box(WALL, y, mid, 0.272, 0.022, length, timber);
    for (let i = 0; i < cells; i++) wardrobe(k, order[(row + i) % 3]!, WALL, y + 0.022, z0 + i * cell + 0.03, z0 + (i + 1) * cell - 0.03, cloth);
  });
  for (let i = 0; i < cells; i++) {
    const z = z0 + (i + 0.5) * cell;
    k.box(WALL - 0.005, 0.05, z, 0.24, 0.4, cell - 0.05, i % 2 ? STONE : timber);
    k.box(WALL + 0.123, 0.28, z, 0.02, 0.018, cell * 0.4, BRASS);
  }
  return [{ x0: WALL_X0, x1: WALL_X1, y0: 0.04, y1: 1.88, z0, z1 }];
}
/** Bags on the portal's own two shelves (tops at 0.6525 and 1.2925 m) and cases on the floor behind them. */
function bagShop(k: Kit, span: number, name: string): WareZone[] {
  const h = span / 2 - 0.32, style = foodSeed(name) % 3;
  [0.654, 1.294].forEach((y, row) => fit(-h, h, 0.46).forEach((z, i) => {
    const big = (i + row) % 3 === 0;
    bag(k, -0.92, y, z, big ? 0.2 : 0.15, big ? 0.3 : 0.23, big ? 0.38 : 0.29, LEATHER[(i + row * 2 + style) % LEATHER.length]!, (i + style) % 2 === 0);
  }));
  for (const z of fit(-h, h, 0.62)) {
    const shell = k.pick(["#47505c", "#8b4b2f", "#c9bda8", "#5f6f62"]);
    k.box(WALL, 0.04, z, 0.22, 0.4, 0.32, shell, 0.97);
    for (const dz of [-0.1, 0, 0.1]) k.box(WALL, 0.07, z + dz, 0.236, 0.33, 0.014, shell);
    k.arch(WALL, 0.436, z, 0.07, 0.06, INK);
  }
  const z0 = -h, z1 = h, x0 = -1.28, x1 = -0.6;
  return [{ x0, x1, y0: 0.6535, y1: 1.22, z0, z1 }, { x0, x1, y0: 1.2935, y1: 1.88, z0, z1 }, { x0: WALL_X0, x1: WALL_X1, y0: 0.04, y1: 0.57, z0, z1 }];
}
/** Behind a jewel or watch case: a cabinet, a row of busts or dials, and boxed pieces on the shelf over it. */
function jewelWall(k: Kit, z0: number, z1: number, watch: boolean): WareZone[] {
  const mid = (z0 + z1) / 2, length = z1 - z0, velvet = watch ? "#2f3a48" : k.pick(["#5b2f3d", "#e6ddd2", "#33474a"]), metal = k.pick(["#d9ae62", "#dcdfe2"]);
  k.box(WALL, 0.04, mid, 0.26, 0.9, length, watch ? WALNUT : STONE);
  k.box(WALL, 0.94, mid, 0.272, 0.014, length, BRASS);
  k.box(WALL, 1.45, mid, 0.24, 0.018, length, BRASS);
  for (const z of fit(z0, z1, 0.42)) {
    if (watch) {
      k.box(WALL, 0.954, z, 0.16, 0.05, 0.24, velvet);
      k.box(WALL, 1.004, z, 0.05, 0.3, 0.09, k.pick(LEATHER));
      k.wheel(WALL + 0.035, 1.154, z, 0.1, 0.03, metal, 16);
      k.wheel(WALL + 0.054, 1.154, z, 0.084, 0.01, CREAM, 16);
      k.box(WALL + 0.062, 1.15, z, 0.004, 0.065, 0.008, INK);
      k.box(WALL + 0.062, 1.15, z + 0.022, 0.004, 0.008, 0.044, INK);
    } else bust(k, WALL, 0.954, z, 0.32, velvet, metal);
  }
  for (const z of fit(z0, z1, 0.36)) pack(k, WALL, 1.468, z, 0.15, 0.1 + k.rand() * 0.12, 0.2, velvet, metal);
  return [{ x0: WALL_X0, x1: WALL_X1, y0: 0.04, y1: 1.88, z0, z1 }];
}
function portal(k: Kit, bay: Bay, span: number, name: string, category: string, palette: boolean): WareZone[] {
  const z0 = -span / 2 + 0.17, z1 = span / 2 - 0.17;
  // The legacy boutique's own bag shelf starts at 0.795 m along the frontage.
  if (bay.kind === "boutique") {
    // Esola rack feet straddle the centre at ±1.22 m.
    return palette ? wallShelves(k, Math.max(-1.15, z0), Math.min(z1, 1.15), name)
      : wallShelves(k, z0, Math.min(z1, 0.74), name);
  }
  if (bay.goods && /^Shoes(?:／|$)/u.test(category)) {
    for (const z of fit(z0, z1, 0.4)) for (let j = 0; j < 2; j++) pack(k, WALL, 0.03 + j * 0.155, z, 0.25, 0.15, 0.35, k.pick(["#c9bda8", "#a5522f", "#3d4147"]), CREAM);
    return [{ x0: WALL_X0, x1: WALL_X1, y0: 0.03, y1: 0.38, z0, z1 }];
  }
  if (bay.goods && /^(Jewelry|ジュエリー・アクセサリー|時計)$/u.test(category)) return jewelWall(k, z0, z1, category === "時計");
  if (bay.goods && category === "フラワー") {
    k.box(-1.21, 1.16, 0, 0.37, 0.025, z1 - z0, "#a9824f");
    for (const z of fit(z0, z1, 0.46)) bouquet(k, -1.21, 1.185, z, 0.17, 0.62);
    return [{ x0: WALL_X0, x1: -1.02, y0: 1.16, y1: 1.88, z0, z1 }];
  }
  if (bay.goods && category === "Toy／Japanese POP culture goods") {
    for (const z of fit(z0, z1, 0.44)) {
      k.box(WALL, 0.04, z, 0.26, 0.16, 0.38, "#a9824f");
      for (let j = 0; j < 6; j++) k.box(WALL, 0.2, z + (j - 2.5) * 0.056, 0.2, 0.11 + k.rand() * 0.07, 0.05, k.pick([...HARVEST, "#2f6f8a"]));
    }
    return [{ x0: WALL_X0, x1: WALL_X1, y0: 0.04, y1: 0.4, z0, z1 }];
  }
  return bagShop(k, span, name);
}

// Cases --------------------------------------------------------------------------------------------------------

type Sweet = "apple" | "cake" | "crepe" | "coffee" | "soy" | "bowls" | "character";
const sweetOf = (category: string): Sweet => /apple/i.test(category) ? "apple" : /character/i.test(category) ? "character" : /cake|ケーキ/iu.test(category) ? "cake" :
  /クレープ/u.test(category) ? "crepe" : /豆乳/u.test(category) ? "soy" : /台湾/u.test(category) ? "bowls" : "coffee";

/** One filled lane of a glazed case; pieces stay within 0.17 m of `x` and 0.26 m tall. */
function sweetLane(k: Kit, kind: Sweet, x: number, y: number, z0: number, z1: number, rear: boolean) {
  if (kind === "apple") for (const z of fit(z0, z1, rear ? 0.27 : 0.24)) apple(k, x, y, z, 0.062, k.pick(["#b3202e", "#d2453a", "#6d2a1c", "#e5b04a"]));
  else if (kind === "cake" && rear) for (const z of fit(z0, z1, 0.44)) cake(k, x, y, z, 0.15, k.pick(["#f3e7d0", "#6b3f2c", "#f0cfd0"]), k.pick([CREAM, "#43261b", "#c98a3c"]));
  else if (kind === "cake") for (const z of fit(z0, z1, 0.19)) {
    k.box(x, y, z, 0.2, 0.05, 0.1, "#e9c78e", 1, 0.2);
    k.box(x, y + 0.05, z, 0.2, 0.03, 0.1, CREAM, 0.98, 0.2);
    k.dome(x + 0.04, y + 0.08, z, 0.026, 0.036, 0.026, "#b5303f", 5);
  } else if (kind === "bowls") for (const z of fit(z0, z1, rear ? 0.5 : 0.4)) {
    k.can(x, y, z, 0.07, 0.125, 0.07, rear ? "#6f4a78" : CREAM, 10);
    k.dome(x, y + 0.066, z, 0.105, 0.03, 0.105, "#e8dccb", 8);
    for (const [dx, dz] of [[0.05, 0.03], [-0.045, 0.035], [0, -0.055]] as const) k.dome(x + dx, y + 0.08, z + dz, 0.032, 0.04, 0.032, k.pick(["#8567a0", "#e5ae64", "#c98f5a", "#f3e7d0"]), 5);
  } else if (kind === "character" && rear) for (const z of fit(z0, z1, 0.34)) plush(k, x, y, z, k.pick(["#e3bdca", "#d9a66e", "#f0e2c8", "#b9a08a"]));
  else {
    const [body, top] = kind === "soy" ? ["#f6f0e2", "#d9bc92"] as const : kind === "character" ? ["#f0cfd8", "#fff4ec"] as const : [CREAM, "#8a5a3a"] as const;
    fit(z0, z1, rear ? 0.24 : 0.2).forEach((z, i) => kind === "soy" && rear ? bottle(k, x, y, z, 0.05, 0.25, body, "#b98156")
      : i % 4 === 3 ? k.can(x, y, z, 0.08, 0.075, 0.04, "#c8894a", 10) : cup(k, x, y, z, 0.17, body, top));
  }
}
/** A three-plate stand at the case's end, 0.2 m round and 1.0 m tall. */
function tower(k: Kit, kind: Sweet, x: number, y: number, z: number) {
  k.can(x, y, z, 0.012, 0.012, 0.8, BRASS, 6);
  for (const [up, r, n] of [[0.02, 0.19, 4], [0.3, 0.15, 3], [0.57, 0.11, 2]] as const) {
    k.can(x, y + up, z, r * 0.9, r, 0.014, CREAM, 14);
    for (let i = 0; i < n; i++) {
      const a = i / n * Math.PI * 2, px = x + Math.cos(a) * r * 0.66, pz = z + Math.sin(a) * r * 0.66, py = y + up + 0.014;
      if (kind === "apple") apple(k, px, py, pz, 0.045, k.pick(["#b3202e", "#d2453a", "#6d2a1c"]));
      else {
        k.can(px, py, pz, 0.03, 0.04, 0.045, k.pick(["#e9c78e", "#8a5a3a", "#f0cfd8"]), 7);
        k.dome(px, py + 0.045, pz, 0.036, 0.04, 0.036, k.pick([CREAM, "#c97f8d", "#8567a0"]), 5);
      }
    }
  }
}
/** Refills a glazed case whose plain rows are withheld: a tray at the glass, a row on the riser, a stand at each end. */
function glassCase(k: Kit, span: number, kind: Sweet): WareZone[] {
  const h = span / 2 - 0.13, wide = h > 1.2, rear = wide ? h - 0.46 : h;
  k.box(0.295, 0.589, 0, 0.38, 0.011, 2 * h, WALNUT);
  k.box(-0.18, 0.711, 0, 0.42, 0.009, 2 * h, STONE);
  sweetLane(k, kind, 0.295, 0.6, -h, h, false);
  sweetLane(k, kind, -0.18, 0.72, -rear, rear, true);
  const zones: WareZone[] = [
    { x0: 0.1, x1: 0.49, y0: 0.588, y1: 0.9, z0: -h, z1: h }, { x0: -0.398, x1: 0.04, y0: 0.7105, y1: 1.1, z0: -h, z1: h }];
  if (wide) for (const side of [-1, 1]) {
    const z = side * (h - 0.21);
    tower(k, kind, -0.18, 0.72, z);
    zones.push({ x0: -0.398, x1: 0.04, y0: 0.7105, y1: 1.6, z0: z - 0.21, z1: z + 0.21 });
  }
  return zones;
}
/** LUMINE's cases keep their two rows: a service shelf on the staff side, clear of the menu board. */
function serviceShelf(k: Kit, span: number, kind: Sweet): WareZone[] {
  const z0 = -span / 2 + 0.13, z1 = Math.min(0.66, span / 2 - 0.13), mid = (z0 + z1) / 2, top = 1.005;
  k.box(-0.24, 0.985, mid, 0.38, 0.02, z1 - z0, WALNUT);
  for (const z of [z0 + 0.03, mid, z1 - 0.03]) k.box(-0.41, 0.745, z, 0.03, 0.24, 0.03, BRASS);
  if (kind === "cake") for (const z of fit(z0, z1, 0.42)) {
    k.can(-0.24, top, z, 0.07, 0.035, 0.09, BRASS);
    k.can(-0.24, top + 0.09, z, 0.165, 0.175, 0.012, CREAM, 14);
    cake(k, -0.24, top + 0.102, z, 0.14, k.pick(["#f3e7d0", "#6b3f2c", "#f0cfd0"]), k.pick([CREAM, "#43261b", "#c98a3c"]));
  } else if (kind === "crepe") {
    const split = z0 + (z1 - z0) * 0.45;
    for (const z of fit(z0, split, 0.42)) {
      k.can(-0.24, top, z, 0.175, 0.18, 0.06, INK, 16);
      k.can(-0.24, top + 0.06, z, 0.162, 0.162, 0.005, "#e2b36a", 16);
      k.bar([-0.24, top + 0.074, z - 0.08], [-0.24, top + 0.074, z + 0.08], 0.006, "#c79a5c");
    }
    for (const z of fit(split, z1, 0.24)) {
      jar(k, -0.33, top, z, 0.06, 0.2, k.pick(["#b5303f", "#6b3f2c", "#e2c13f", "#f3e7d0"]), BRASS);
      k.can(-0.15, top, z, 0.07, 0.095, 0.06, CREAM, 10);
      k.dome(-0.15, top + 0.055, z, 0.082, 0.045, 0.082, k.pick(HARVEST), 7);
    }
  } else {
    const machine = z0 + 0.4;
    k.box(-0.24, top, machine, 0.35, 0.32, 0.66, "#c6cac8", 0.97);
    k.box(-0.06, top + 0.09, machine, 0.028, 0.12, 0.54, INK);
    for (const dz of [-0.16, 0.16]) k.can(-0.075, top + 0.16, machine + dz, 0.03, 0.03, 0.05, BRASS);
    for (const z of fit(machine - 0.3, machine + 0.3, 0.12)) k.can(-0.24, top + 0.32, z, 0.032, 0.046, 0.07, CREAM);
    for (const z of [machine + 0.46, machine + 0.68]) {
      k.box(-0.24, top, z, 0.2, 0.24, 0.15, INK, 0.9);
      k.can(-0.24, top + 0.24, z, 0.05, 0.085, 0.14, "#6b4a35", 10);
    }
    for (const z of fit(machine + 0.8, z1, 0.18)) jar(k, -0.24, top, z, 0.075, 0.2, "#5a3b2a", BRASS);
  }
  return [{ x0: -0.44, x1: -0.38, y0: 0.744, y1: 0.99, z0, z1 }, { x0: -0.44, x1: -0.04, y0: 0.98, y1: 1.7, z0, z1 }];
}

// PARCO's open counters ----------------------------------------------------------------------------------------

/** Round frontage-display.ts's open clothes display: shelves on its back board, and stock below or beside it. */
function openShop(k: Kit, span: number, name: string): WareZone[] {
  const fascia = Math.min(3.35, span), h = fascia / 2 - 0.1, spread = Math.min(1, span / 3), variant = foodSeed(name) % 3;
  const order = railOrder(name), cloth = clothOf(name), x = -0.3;
  const boards = (levels: readonly number[], z0: number, z1: number) => levels.forEach((y, row) => {
    k.box(x, y, (z0 + z1) / 2, 0.27, 0.022, z1 - z0, row % 2 ? WALNUT : STONE);
    wardrobe(k, variant === 1 && row ? "knit" : order[row % 3]!, x, y + 0.022, z0 + 0.02, z1 - 0.02, cloth);
  });
  const back = { x0: -0.45, x1: -0.16 };
  if (variant === 0) {
    const low = 1.08 * spread;
    boards([0.62, 1.06, 1.5], -h, h);
    k.box(0, 0.004, 0, 0.76, 0.14, 2 * low, STONE);
    fit(-low, low, 0.42).forEach((z, i) => i % 2 ? bag(k, 0.14, 0.144, z, 0.16, 0.22, 0.3, k.pick(LEATHER), true) : shoes(k, 0.14, 0.144, z, k.pick(LEATHER), CREAM));
    return [{ ...back, y0: 0.6, y1: 1.9, z0: -h, z1: h }, { x0: -0.4, x1: 0.4, y0: 0, y1: 0.51, z0: -low, z1: low }];
  }
  if (variant === 1) {
    const low = 0.88 * spread;
    boards([1.2, 1.62], -h, h);
    for (const z of fit(-low, low, 0.44)) for (let j = 0; j < 2; j++) pack(k, 0, 0.01 + j * 0.31, z, 0.6 - j * 0.06, 0.3, 0.36, k.pick(cloth), CREAM);
    return [{ ...back, y0: 1.18, y1: 1.9, z0: -h, z1: h }, { x0: -0.4, x1: 0.4, y0: 0.01, y1: 0.8, z0: -low, z1: low }];
  }
  const z1 = Math.min(0.48 * spread - 0.42, -0.03 * spread - 0.06);
  boards([0.62, 1.06, 1.5], -h, z1);
  k.box(0.02, 0.004, (z1 - h) / 2, 0.76, 0.34, z1 + h, WALNUT);
  for (const z of fit(-h, z1, 0.4)) bag(k, 0.16, 0.344, z, 0.16, 0.24, 0.3, k.pick(LEATHER), true);
  return [{ ...back, y0: 0.6, y1: 1.9, z0: -h, z1 }, { x0: -0.4, x1: 0.41, y0: 0, y1: 0.61, z0: -h, z1 },
    { x0: 0, x1: 0.41, y0: 0.6, y1: 0.7, z0: -h, z1 }];
}
/** Two shelves on an accessory or beauty counter's back panel. */
function backLedge(k: Kit, span: number, name: string, category: string): WareZone[] {
  const h = Math.min(3.35, span) * 0.435 - 0.03, x = -0.28;
  const cosmetics = /cosmetic|fragrance|beauty/i.test(category), kind = beauty(name, category), velvet = k.pick(["#5b2f3d", "#33474a", "#e0d2c4"]);
  for (const side of [-1, 1]) k.box(x, 0.95, side * (h - 0.01), 0.18, 0.566, 0.02, BRASS);
  for (const y of [1.2, 1.5]) {
    k.box(x, y, 0, 0.2, 0.016, 2 * h, STONE);
    const z0 = -h + 0.03, z1 = h - 0.03;
    if (cosmetics) beautyRow(k, kind, x, y + 0.016, z0, z1);
    else if (/shoes/i.test(category)) for (const z of fit(z0, z1, 0.27)) shoes(k, x, y + 0.016, z, k.pick(LEATHER), INK, 0.76);
    else for (const z of fit(z0, z1, 0.24)) bust(k, x, y + 0.016, z, 0.2, velvet, "#d9ae62");
  }
  return [{ x0: -0.39, x1: -0.16, y0: 0.95, y1: 1.79, z0: -h, z1: h }];
}
/** The counter top in front of the stocked shelves: soft toys, phone cases on easels, or globes and cases. */
function topStep(k: Kit, span: number, category: string): WareZone[] {
  const h = span / 2 - 0.1, top = 1.01;
  k.box(0.225, 0.95, 0, 0.33, 0.06, 2 * h, STONE);
  if (/character/i.test(category)) for (const z of fit(-h, h, 0.32)) plush(k, 0.225, top, z, k.pick(["#f0e2c8", "#8fb6c9", "#e3a9a0", "#e2c15f", "#a9b98a"]));
  else if (/phone/i.test(category)) for (const z of fit(-h, h, 0.2)) {
    const shell = k.pick(["#d9553a", "#2f6f8a", "#e2c13f", "#7f6aa8", "#2b2927", "#e58ba0"]);
    k.box(0.2, top, z, 0.1, 0.014, 0.1, BRASS);
    k.box(0.21, top + 0.014, z, 0.016, 0.17, 0.088, shell);
    k.box(0.222, top + 0.13, z - 0.018, 0.012, 0.042, 0.042, INK);
  } else fit(-h, h, 0.42).forEach((z, i) => {
    if (i % 2) {
      k.box(0.225, top, z, 0.13, 0.19, 0.28, k.pick(LEATHER), 0.97);
      k.arch(0.225, top + 0.186, z, 0.05, 0.045, INK);
    } else {
      k.can(0.225, top, z, 0.06, 0.03, 0.04, BRASS);
      k.can(0.225, top + 0.04, z, 0.045, 0.095, 0.07, "#3f7ba0", 12);
      k.dome(0.225, top + 0.11, z, 0.095, 0.095, 0.095, "#4a8fae", 12);
      k.dome(0.262, top + 0.13, z + 0.02, 0.058, 0.06, 0.05, "#7fa35c", 6);
    }
  });
  return [{ x0: 0.055, x1: 0.394, y0: 0.95, y1: 1.27, z0: -h, z1: h }];
}

// Floor --------------------------------------------------------------------------------------------------------

export interface LowerWaresBay {
  x: number; z: number; facing: number; listing: number; fixture: WareFixture; zones: WareZone[];
  vertices: [first: number, count: number]; triangles: number;
}

function dress(k: Kit, fixture: WareFixture, bay: Bay, span: number, tenant: Floor["tenants"][number], palette: boolean): WareZone[] | null {
  const name = tenant.ja, category = tenant.category ?? "";
  switch (fixture) {
    case "kiosk": {
      const food = freshFood(name);
      return counterTop(k, span, Math.min(1.8, span) * 0.83, FRESH_BED[food], FRESH_SPREAD[food], false);
    }
    case "counter": {
      const goods = shelfGoods(category);
      return goods && counterTop(k, span, Math.min(1.8, span) * 0.75, SHELF_BED[goods], SHELF_SPREAD[goods], goods !== "flower");
    }
    case "rail": {
      const h = span / 2 - 0.06;
      for (const z of fit(-h, h, 0.32)) shoes(k, 0.16, 0.951, z, k.pick(["#b9772f", "#6b4428", "#3a3330"]), CREAM);
      return [{ x0: -0.05, x1: 0.392, y0: 0.95, y1: 1.1, z0: -h, z1: h }];
    }
    case "vanity": return vanity(k, span, beauty(name, category));
    case "portal": return portal(k, bay, span, name, category, palette);
    case "case": return glassCase(k, span, sweetOf(category));
    case "lidded": return serviceShelf(k, span, sweetOf(category));
    case "open": return openShop(k, span, name);
    case "ledge": return backLedge(k, span, name, category);
    case "shelved": return topStep(k, span, category);
  }
}

/**
 * The floor's stock, or null where nothing applies. `restocked` lists the bays whose plain goods the caller withholds
 * from buildFrontageDisplay; `settle` then flattens the legacy counters' two plain blocks into the beds that cover
 * them. The caller owns the geometry and the material.
 */
export function buildLowerWares(
  THREE: typeof T, store: string, floor: Floor, y: number, width: number, counters: readonly Bay[], palette: boolean, envMap?: T.Texture,
) {
  const out: Buffers = { position: [], normal: [], color: [], index: [] };
  const bays: LowerWaresBay[] = [], restocked = new Set<number>();
  for (const bay of counters) {
    const { listing } = bay, tenant = listing === undefined ? undefined : floor.tenants[listing];
    if (listing === undefined || !tenant) continue;
    const fixture = wareFixture(store, floor.level, bay, tenant.category ?? "", palette);
    if (!fixture) continue;
    const first = out.position.length / 3, start = out.index.length;
    const zones = dress(kitFor(out, bay, y, foodSeed(tenant.ja)), fixture, bay, (bay.showcaseWidth ?? width) - 0.16, tenant, palette);
    if (!zones) continue;
    if (fixture === "case" || (bay.kind === "accessories" && !bay.goods)) restocked.add(listing);
    bays.push({ x: bay.x, z: bay.z, facing: bay.facing < 0 ? -1 : 1, listing, fixture, zones,
      vertices: [first, out.position.length / 3 - first], triangles: (out.index.length - start) / 3 });
  }
  if (!bays.length) return null;
  const geometry = new THREE.BufferGeometry();
  for (const name of ["position", "normal", "color"] as const) geometry.setAttribute(name, new THREE.Float32BufferAttribute(out[name], 3));
  geometry.setIndex(out.index);
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  // Lit like Tobu's and Seibu B1's goods. The shader hook also keeps the vertex colours through the station skin.
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0, envMap: envMap ?? null, envMapIntensity: 0.55, fog: false });
  material.name = "lower-wares";
  material.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace("#include <emissivemap_fragment>",
      "#include <emissivemap_fragment>\n\ttotalEmissiveRadiance += diffuseColor.rgb * 0.3;");
  };
  material.customProgramCacheKey = () => "lower-wares-shelf-light";
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = `lower-wares-${floor.level}`;
  mesh.userData.lowerWares = { triangles: out.index.length / 3, bays };
  const settle = (display: T.InstancedMesh) => {
    const beds = bays.filter(({ fixture }) => fixture === "kiosk" || fixture === "counter");
    const matrix = new THREE.Matrix4(), e = matrix.elements;
    for (let i = 0; i < display.count; i++) {
      display.getMatrixAt(i, matrix);
      const h = e[5]!, middle = e[13]! - y;
      // Only the two goods blocks stand on the 0.95 m top and end below 1.2 m.
      if (Math.abs(middle - h / 2 - 0.95) > 0.004 || middle + h / 2 > 1.2) continue;
      if (!beds.some(({ x, z, zones: [zone] }) => Math.abs(e[12]! - x) < 0.4 && Math.abs(e[14]! - z) < zone!.z1)) continue;
      e[5] = 0.004;
      e[13] = y + 0.96;
      display.setMatrixAt(i, matrix);
    }
    display.instanceMatrix.needsUpdate = true;
  };
  return { mesh, restocked, settle };
}
