// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
/**
 * 2026-12-22 JST. Merchandise for Tobu Ikebukuro's food-hall kiosks (B1, B2), in the existing counter slots only.
 *
 * Each kiosk is frontage-display.ts's legacy food counter: a 1.04 m deep body with its top at 0.95 m, two fascia
 * posts at the shopper edge, a back board on the staff edge (1.08–1.80 m) and two plain goods blocks on the top.
 * This module stocks the room that counter leaves: two shelves on the back board, a low display step at the shopper
 * edge, a small feature in front of the tall block and a hero piece beside the low one. Nothing is moved, hidden
 * or widened, and nothing leaves the counter's own footprint, so collisions, lanes and routes are untouched.
 *
 * What a kiosk shows comes only from its listing's own directory category, token by token (tobuGoods). A listing
 * whose category names no merchandise (an event space, a catalogue desk) stays as it was. The forms are generic
 * and unbranded: no text, labels, logos, prices or named products, and no claim about what a shop really sells.
 *
 * One indexed mesh per floor (one draw), vertex colours, no textures, bottoms omitted, at most
 * TOBU_DISPLAY_BUDGET triangles a kiosk. The phone tier does not build it (tobu-interior.ts).
 *
 * 2026-12-23 JST: a finish per vertex (glazed, metal, matte, lit) on the same draw, a contact shade where a piece
 * stands on a board, a lit lip under each shelf and a champagne nose on the step. tobu-wares.ts stocks 2F-10F
 * through the same emitter.
 */
import type * as T from "three";
import { foodSeed } from "./case-food.ts";

export type TobuGoods = "yogashi" | "wagashi" | "bakery" | "liquor" | "tea" | "deli" | "produce" | "grocery";

/** Triangles one kiosk may spend; the emitter drops whatever would pass it. */
export const TOBU_DISPLAY_BUDGET = 480;

// Token rules, first hit wins. Anchored where a longer word would otherwise match (喫茶 is a café, not tea;
// カタログギフト is a desk, not gifts; ドライフルーツ is a grocery line).
const FAMILIES: readonly (readonly [TobuGoods, RegExp])[] = [
  ["wagashi", /和菓子|米菓|煎餅|あんみつ/u],
  ["yogashi", /洋菓子|ワッフル|タルト|デザート|ジェラート|ソフトクリーム|^スイーツ$/u],
  ["bakery", /^パン$/u],
  ["liquor", /日本酒|洋酒|^ビール$|^ワイン$/u],
  ["tea", /^(お茶|茶|紅茶|コーヒー|エスプレッソ)$/u],
  ["produce", /野菜|果物/u],
  ["deli", /惣菜|弁当|寿司|おこわ|おむすび|うなぎ|とんかつ|カレー|料理|コロッケ|サラダ|チキン|ローストビーフ|ソーセージ|揚げ物|焼鳥|折詰|^和食$|精肉|鮮魚|^鮪$|塩干|漬魚/u],
  ["grocery", /グロサリー|グロッサリー|^ギフト$|海苔|^だし$|かつお節|はちみつ|ふりかけ|^チーズ$|ドライフルーツ|健康食品|オーガニック食品|^ジュース$|佃煮|梅干|漬け?物|^米$/u],
];

/** The merchandise family a listing's directory category supports: its first token that names one, else null. */
export function tobuGoods(category: string | null | undefined): TobuGoods | null {
  for (const token of (category ?? "").split(/\s*[/／]\s*/u)) {
    const part = token.trim();
    const hit = part && FAMILIES.find(([, test]) => test.test(part));
    if (hit) return hit[0];
  }
  return null;
}

/** A kiosk as tobu-interior.ts holds it (layout.ts Counter): plan centre, shopper side (±1 along x) and listing. */
export interface TobuBay { x: number; z: number; facing: number; listing?: number; dressed?: boolean; kind?: string }
export type TobuTenant = { ja: string; category?: string | null };

/** Counter top above the floor, and the back board's top (frontage-display.ts legacy food counter). */
export const TOBU_COUNTER_TOP = 0.95, TOBU_BOARD_TOP = 1.8;
const SHELVES = [1.3, 1.56] as const, SHELF_X = -0.325, SHELF_DEPTH = 0.15, BOARD = 0.018;
// The shopper-edge row stands on a low step rather than a thin tray: at 6 cm it is a surface over the counter top,
// so the store preview's goods planner (storeInteriorGoods.ts scanCounterTops, 5 cm tolerance) reads the whole strip
// as taken and never sets one of its own vignettes among these pieces.
const TRAY_X = 0.335, TRAY_DEPTH = 0.12, TRAY = 0.06;

/**
 * The legacy counter's own pieces in its frame (dx toward the shopper, dz along the counter, heights above the
 * floor), for a counter `width` wide: the two goods blocks (with the dresser's gift boxes, which stand a few
 * millimetres proud) and the stocked zones this module fills beside them.
 */
export function tobuCounterFrame(width: number) {
  const span = width - 0.16, fascia = Math.min(1.8, span), post = Math.min(span / 2 - 0.07, fascia / 2);
  const low = { x0: -0.105 - 0.02, x1: 0.245 + 0.02, z0: -span * 0.23 - fascia * 0.155 - 0.01, z1: -span * 0.23 + fascia * 0.155 + 0.01, top: 1.11 };
  const tall = { x0: -0.31 - 0.02, x1: 0.09 + 0.02, z0: span * 0.19 - fascia * 0.18 - 0.01, z1: span * 0.19 + fascia * 0.18 + 0.01, top: 1.21 };
  return {
    span, blocks: [low, tall] as const,
    shelf: fascia * 0.83 - 0.06,
    tray: 2 * post - 0.1,
    feature: { x: 0.185, z: span * 0.19, length: fascia * 0.36 - 0.04 },
    hero: { x: -0.27, z: -span * 0.23 },
    // Everything stays over the counter top, behind the fascia posts and in front of the back board's face.
    envelope: { x0: -0.405, x1: 0.4, z: span / 2, y0: TOBU_COUNTER_TOP, y1: TOBU_BOARD_TOP },
  };
}

const tones = new Map<string, readonly [number, number, number]>();
/** A palette colour in linear space, worked out once: every vertex asks for it. */
function linear(hex: string) {
  const known = tones.get(hex);
  if (known) return known;
  const tone = [1, 3, 5].map(i => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  tones.set(hex, tone);
  return tone;
}

function mulberry(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const WALNUT = "#5a3b2a", CHAMPAGNE = "#b39b76", LACQUER = "#3a261c", GOLD = "#c8a867", LAMP = "#ffe3b3";
const TIMBER = "#a9824f", SLATE = "#262422", CREAM = "#efe6d4";

/** Primitives in one kiosk's frame; every call spends from that kiosk's triangle budget and returns false once it is gone. */
export interface Kit {
  /** Axis-aligned box standing on `y` (above the floor): w toward the shopper, d along the counter. No bottom face. */
  box(dx: number, y: number, dz: number, w: number, h: number, d: number, hex: string): boolean;
  /** A box whose top face is `tw` × `td`, centred over its foot. No bottom face. */
  taper(dx: number, y: number, dz: number, w: number, h: number, d: number, tw: number, td: number, hex: string): boolean;
  /** One upright face looking at the shopper (two triangles): a lit lip or an edge trim. */
  strip(dx: number, y: number, dz: number, h: number, d: number, hex: string): boolean;
  /** Upright frustum standing on `y`, radius r0 at the foot and r1 at the top; `cap` closes the top. No bottom face. */
  cyl(dx: number, y: number, dz: number, r0: number, r1: number, h: number, hex: string, seg?: number, cap?: boolean): boolean;
  pick<V>(list: readonly V[]): V;
  rand(): number;
}

// Shapes -------------------------------------------------------------------------------------------------------

/** A wrapped box: body, a lid a few millimetres proud and one band across both. */
function gift(k: Kit, dx: number, y: number, dz: number, w: number, h: number, d: number, wrap: string, band: string) {
  k.box(dx, y, dz, w, h * 0.72, d, wrap);
  k.box(dx, y + h * 0.72, dz, w + 0.008, h * 0.28, d + 0.008, wrap);
  k.box(dx, y, dz, w + 0.012, h + 0.002, Math.min(0.024, d * 0.2), band);
}
/** A lidded box with no band (a plain pack, a boxed bottle). */
function pack(k: Kit, dx: number, y: number, dz: number, w: number, h: number, d: number, body: string, lid: string) {
  k.box(dx, y, dz, w, h * 0.8, d, body);
  k.box(dx, y + h * 0.8, dz, w + 0.006, h * 0.2, d + 0.006, lid);
}
/** A round canister with a shallow lid. */
function tin(k: Kit, dx: number, y: number, dz: number, r: number, h: number, body: string, lid: string, seg = 6) {
  k.cyl(dx, y, dz, r, r, h * 0.82, body, seg, false);
  k.cyl(dx, y + h * 0.82, dz, r * 1.05, r * 1.05, h * 0.18, lid, seg, true);
}
/** A bottle: body, shoulder and a foil-capped neck. */
function bottle(k: Kit, dx: number, y: number, dz: number, r: number, h: number, glass: string, foil: string) {
  k.cyl(dx, y, dz, r, r, h * 0.56, glass, 5, false);
  k.cyl(dx, y + h * 0.56, dz, r, r * 0.36, h * 0.13, glass, 5, false);
  k.cyl(dx, y + h * 0.69, dz, r * 0.36, r * 0.34, h * 0.31, foil, 5, true);
}
/** A soft mound in two steps (a round loaf, a fruit, a steamed bun). */
function dome(k: Kit, dx: number, y: number, dz: number, r: number, h: number, hex: string, top = hex) {
  k.cyl(dx, y, dz, r, r * 0.68, h * 0.6, hex, 6, false);
  k.cyl(dx, y + h * 0.6, dz, r * 0.68, r * 0.22, h * 0.4, top, 6, true);
}
/** A small single-step piece (a confection, a roll). */
function bun(k: Kit, dx: number, y: number, dz: number, r: number, h: number, hex: string) {
  k.cyl(dx, y, dz, r, r * 0.55, h, hex, 6, true);
}
const disc = (k: Kit, dx: number, y: number, dz: number, r: number, h: number, hex: string, seg = 8) => k.cyl(dx, y, dz, r, r, h, hex, seg, true);
/** A tin loaf: a block with a narrower crown. */
function loaf(k: Kit, dx: number, y: number, dz: number, w: number, h: number, d: number, crust: string, crown: string) {
  k.box(dx, y, dz, w, h * 0.7, d, crust);
  k.box(dx, y + h * 0.7, dz, w * 0.72, h * 0.3, d * 0.9, crown);
}

/** n evenly spaced centres along a run `length` long. */
export const along = (n: number, length: number) => Array.from({ length: n }, (_, i) => (i - (n - 1) / 2) * length / n);

// Families -----------------------------------------------------------------------------------------------------

type Frame = ReturnType<typeof tobuCounterFrame>;
/** Shelf rows low then high (item base heights) and the top of the shopper-edge step. */
type Stock = (k: Kit, f: Frame, shelf: readonly [number, number], tray: number) => void;

const PASTEL = ["#e9c9cf", "#cfe0d2", "#f1e2bd", "#c9d6e8", "#e8d5c0", "#b9495a"] as const;
export const PAPER = ["#7d2f33", "#2f4a3f", "#313c5c", "#b89a62", "#5a4660", "#d8ccb2"] as const;
const CRUST = ["#b5793d", "#9a5f2e", "#c89254", "#d8b07a"] as const;
const GLASS = ["#2f4a2c", "#4a2a1c", "#1f2f3f", "#cfcab6", "#3a5a50"] as const;
const FOIL = ["#c8a867", "#7a1f25", "#1c1c1c", "#e6e1d5"] as const;
const CADDY = ["#2f4a3f", "#7d2f33", "#c8a867", "#1f2f3f", "#d8ccb2", "#3a261c"] as const;
const SAVOURY = ["#c98f4f", "#7f8f4e", "#b5553a", "#e2d3b0", "#8b5a3a", "#d9a441"] as const;
export const GLAZE = ["#ece6da", "#8fa3a0", "#34506b", "#a65f3f", "#d9cdb4"] as const;
export const SCENT = ["#d9b48c", "#c98f8f", "#9fb0a2", "#a99bb8", "#e2cfc0"] as const;
export const LEATHER = ["#6b3f2a", "#2b2422", "#8a2f35", "#b58a5e", "#3b4a5c", "#d6c3a5"] as const;
const HARVEST = ["#c0392b", "#e08a2c", "#d8c13a", "#6f9a3e", "#7b3f6e", "#d9643a"] as const;
const PANTRY = ["#c98a2b", "#7a2f25", "#5e6b2f", "#d9c48a", "#4a2f1f"] as const;
const TOP = TOBU_COUNTER_TOP;

/** Finish by colour: roughness, metalness, glow. Anything not listed is matte paper, crumb or cloth. */
const MATTE = [0.72, 0, 0] as const;
const FINISH = new Map<string, readonly [number, number, number]>([
  ...[...LEATHER, WALNUT].map(hex => [hex, [0.4, 0, 0]] as const),
  ...[...GLAZE, CREAM, LACQUER].map(hex => [hex, [0.2, 0, 0]] as const),
  ...[...GLASS, ...SCENT].map(hex => [hex, [0.12, 0, 0]] as const),
  ...[CHAMPAGNE, GOLD].map(hex => [hex, [0.32, 0.55, 0]] as const),
  [LAMP, [1, 0, 1]],
]);
/** Boards goods stand on, and how dark a piece's foot is where it meets one. */
const BOARDS = [TOP, TOP + TRAY, ...SHELVES], CONTACT = 0.7;

const STOCK: Record<TobuGoods, Stock> = {
  // Boxed assortments and tins behind; petits fours on a metal tray; a whole cake on a stand; a tiered centrepiece.
  yogashi(k, f, [low, high], tray) {
    for (const dz of along(3, f.shelf)) gift(k, SHELF_X, low, dz, 0.11, 0.07 + k.rand() * 0.05, 0.24, k.pick(PASTEL), "#fff6e6");
    const slots = along(3, f.shelf);
    tin(k, SHELF_X, high, slots[0]!, 0.055, 0.13, k.pick(PASTEL), CHAMPAGNE);
    gift(k, SHELF_X, high, slots[1]!, 0.11, 0.1, 0.22, k.pick(PASTEL), "#c8a867");
    tin(k, SHELF_X, high, slots[2]!, 0.05, 0.16, k.pick(PASTEL), CHAMPAGNE);
    k.box(TRAY_X, TOP, 0, TRAY_DEPTH, TRAY, f.tray, CHAMPAGNE);
    along(6, f.tray).forEach((dz, i) => i % 2
      ? bun(k, TRAY_X, tray, dz, 0.032, 0.03, k.pick(["#f0c9d0", "#cfe0b8", "#f1e2bd", "#d9c2e0"]))
      : k.box(TRAY_X, tray, dz, 0.06, 0.036, 0.06, k.pick(["#5e3728", "#f3e7d0", "#c98a3c", "#7a2f3a"])));
    const body = k.pick(["#f3e7d0", "#5e3728", "#f0c9d0", "#e7d28f"]), glaze = k.pick(["#7a2f3a", "#43261b", "#fff4e4", "#c98a3c"]);
    disc(k, f.feature.x, TOP, f.feature.z, 0.068, 0.014, CREAM);
    k.cyl(f.feature.x, TOP + 0.014, f.feature.z, 0.056, 0.056, 0.05, body, 8, false);
    disc(k, f.feature.x, TOP + 0.064, f.feature.z, 0.058, 0.012, glaze);
    let y = TOP;
    for (const [r, h] of [[0.105, 0.075], [0.08, 0.07], [0.055, 0.065]] as const) { disc(k, f.hero.x, y, f.hero.z, r, h, body); y += h; }
  },
  // Paper-wrapped sets and a round tin behind; small pieces and bars on lacquer; a dish of three; a wrapped stack.
  wagashi(k, f, [low, high], tray) {
    for (const dz of along(3, f.shelf)) gift(k, SHELF_X, low, dz, 0.11, 0.06 + k.rand() * 0.04, 0.26, k.pick(PAPER), "#e8dcc4");
    const slots = along(3, f.shelf);
    pack(k, SHELF_X, high, slots[0]!, 0.07, 0.2, 0.1, k.pick(PAPER), "#d8ccb2");
    tin(k, SHELF_X, high, slots[1]!, 0.058, 0.11, k.pick(CADDY), "#d9d4c6");
    pack(k, SHELF_X, high, slots[2]!, 0.07, 0.18, 0.1, k.pick(PAPER), "#d8ccb2");
    k.box(TRAY_X, TOP, 0, TRAY_DEPTH, TRAY, f.tray, LACQUER);
    along(6, f.tray).forEach((dz, i) => i % 2
      ? k.box(TRAY_X, tray, dz, 0.05, 0.035, 0.11, k.pick(["#3b2220", "#5b3332", "#7d8a55"]))
      : bun(k, TRAY_X, tray, dz, 0.034, 0.034, k.pick(["#ece3d1", "#8a9a5b", "#e3b9bf", "#c9a05a"])));
    disc(k, f.feature.x, TOP, f.feature.z, 0.07, 0.014, "#6f5a3c");
    for (const [dx, dz] of [[-0.028, -0.026], [0.03, -0.002], [-0.02, 0.034]] as const) {
      bun(k, f.feature.x + dx, TOP + 0.014, f.feature.z + dz, 0.027, 0.03, k.pick(["#ece3d1", "#e3b9bf", "#8a9a5b"]));
    }
    gift(k, f.hero.x, TOP, f.hero.z, 0.2, 0.08, 0.28, k.pick(PAPER), "#e8dcc4");
    gift(k, f.hero.x, TOP + 0.082, f.hero.z + 0.01, 0.17, 0.07, 0.23, k.pick(PAPER), "#c8a867");
  },
  // Round loaves and tin loaves behind; rolls on a board; a pair of loaves; a basket of baguettes.
  bakery(k, f, [low, high], tray) {
    for (const dz of along(3, f.shelf)) dome(k, SHELF_X, low, dz, 0.068, 0.085, k.pick(CRUST), "#e2c18f");
    for (const dz of along(3, f.shelf)) loaf(k, SHELF_X, high, dz, 0.1, 0.1, 0.2, k.pick(CRUST), "#8c5226");
    k.box(TRAY_X, TOP, 0, TRAY_DEPTH, TRAY, f.tray, TIMBER);
    for (const dz of along(5, f.tray)) bun(k, TRAY_X, tray, dz, 0.045, 0.045, k.pick(CRUST));
    for (const dz of along(2, f.feature.length)) loaf(k, f.feature.x, TOP, f.feature.z + dz, 0.11, 0.09, 0.17, k.pick(CRUST), "#8c5226");
    k.cyl(f.hero.x, TOP, f.hero.z, 0.08, 0.1, 0.13, "#8a6a45", 8, false);
    for (const [dx, dz, h] of [[-0.035, -0.03, 0.27], [0.03, -0.025, 0.24], [0, 0.04, 0.29], [-0.04, 0.03, 0.22]] as const) {
      k.cyl(f.hero.x + dx, TOP + 0.03, f.hero.z + dz, 0.024, 0.016, h - 0.03, k.pick(CRUST), 5, true);
    }
  },
  // Bottles behind; boxed minis on a slate tray; a boxed bottle beside an open one; a banded cask.
  liquor(k, f, [low, high], tray) {
    const lower = along(4, f.shelf);
    lower.slice(0, 3).forEach(dz => bottle(k, SHELF_X, low, dz, 0.03, 0.215, k.pick(GLASS), k.pick(FOIL)));
    k.box(SHELF_X, low, lower[3]!, 0.08, 0.2, 0.08, k.pick(PAPER));
    for (const dz of along(4, f.shelf)) bottle(k, SHELF_X, high, dz, 0.028, 0.21, k.pick(GLASS), k.pick(FOIL));
    k.box(TRAY_X, TOP, 0, TRAY_DEPTH, TRAY, f.tray, SLATE);
    for (const dz of along(3, f.tray)) pack(k, TRAY_X, tray, dz, 0.07, 0.075, 0.07, k.pick(PAPER), "#c8a867");
    pack(k, f.feature.x, TOP, f.feature.z - 0.09, 0.085, 0.23, 0.085, k.pick(PAPER), "#c8a867");
    bottle(k, f.feature.x, TOP, f.feature.z + 0.08, 0.031, 0.225, k.pick(GLASS), k.pick(FOIL));
    k.cyl(f.hero.x, TOP, f.hero.z, 0.095, 0.108, 0.1, "#d9c9a3", 8, false);
    k.cyl(f.hero.x, TOP + 0.1, f.hero.z, 0.108, 0.095, 0.1, "#d9c9a3", 8, true);
    for (const y of [0.035, 0.15]) k.cyl(f.hero.x, TOP + y, f.hero.z, 0.111, 0.111, 0.014, "#8a6a45", 8, false);
  },
  // Caddies behind; small packs on a tray; a pair of pouches; stacked canisters.
  tea(k, f, [low, high], tray) {
    for (const dz of along(3, f.shelf)) tin(k, SHELF_X, low, dz, 0.058, 0.15 + k.rand() * 0.04, k.pick(CADDY), CHAMPAGNE, 8);
    for (const dz of along(4, f.shelf)) tin(k, SHELF_X, high, dz, 0.046, 0.12 + k.rand() * 0.05, k.pick(CADDY), "#d9d4c6");
    k.box(TRAY_X, TOP, 0, TRAY_DEPTH, TRAY, f.tray, WALNUT);
    for (const dz of along(6, f.tray)) k.box(TRAY_X, tray, dz, 0.075, 0.05 + k.rand() * 0.03, 0.1, k.pick(CADDY));
    for (const dz of along(2, f.feature.length)) pack(k, f.feature.x, TOP, f.feature.z + dz, 0.06, 0.17, 0.12, k.pick(CADDY), "#d8ccb2");
    tin(k, f.hero.x, TOP, f.hero.z, 0.085, 0.13, k.pick(CADDY), CHAMPAGNE, 8);
    tin(k, f.hero.x, TOP + 0.13, f.hero.z, 0.07, 0.11, k.pick(CADDY), CHAMPAGNE, 8);
  },
  // Packed boxes behind; portions in dishes on a dark tray; two open boxes; a stack of lidded containers.
  deli(k, f, [low, high], tray) {
    for (const dz of along(3, f.shelf)) pack(k, SHELF_X, low, dz, 0.11, 0.07 + k.rand() * 0.04, 0.24, "#e6e2d8", k.pick(SAVOURY));
    for (const dz of along(3, f.shelf)) gift(k, SHELF_X, high, dz, 0.11, 0.08, 0.2, k.pick(["#e6e2d8", "#d8ccb2", "#3a261c"]), k.pick(SAVOURY));
    k.box(TRAY_X, TOP, 0, TRAY_DEPTH, TRAY, f.tray, SLATE);
    for (const dz of along(4, f.tray)) {
      disc(k, TRAY_X, tray, dz, 0.05, 0.014, "#e9e4d8", 6);
      bun(k, TRAY_X, tray + 0.014, dz, 0.04, 0.03, k.pick(SAVOURY));
    }
    for (const dz of along(2, f.feature.length)) {
      const z = f.feature.z + dz;
      k.box(f.feature.x, TOP, z, 0.13, 0.03, 0.19, LACQUER);
      k.box(f.feature.x - 0.03, TOP + 0.03, z, 0.055, 0.012, 0.17, "#f2efe6");
      k.box(f.feature.x + 0.03, TOP + 0.03, z - 0.045, 0.055, 0.016, 0.08, k.pick(SAVOURY));
      k.box(f.feature.x + 0.03, TOP + 0.03, z + 0.045, 0.055, 0.014, 0.08, k.pick(SAVOURY));
    }
    for (const layer of [0, 1, 2]) pack(k, f.hero.x, TOP + layer * 0.077, f.hero.z, 0.19, 0.075, 0.26, k.pick(SAVOURY), "#e6e2d8");
  },
  // Baskets and punnets behind; loose pieces on timber; a crate; a stacked crate.
  produce(k, f, [low, high], tray) {
    for (const dz of along(3, f.shelf)) {
      k.cyl(SHELF_X, low, dz, 0.052, 0.066, 0.06, "#8a6a45", 6, false);
      dome(k, SHELF_X, low + 0.035, dz, 0.058, 0.075, k.pick(HARVEST));
    }
    for (const dz of along(3, f.shelf)) {
      k.box(SHELF_X, high, dz, 0.1, 0.045, 0.16, TIMBER);
      bun(k, SHELF_X, high + 0.045, dz, 0.042, 0.05, k.pick(HARVEST));
    }
    k.box(TRAY_X, TOP, 0, TRAY_DEPTH, TRAY, f.tray, TIMBER);
    for (const dz of along(5, f.tray)) bun(k, TRAY_X, tray, dz, 0.04, 0.055, k.pick(HARVEST));
    k.box(f.feature.x, TOP, f.feature.z, 0.13, 0.06, 0.3, TIMBER);
    for (const dz of along(3, 0.27)) bun(k, f.feature.x, TOP + 0.06, f.feature.z + dz, 0.04, 0.05, k.pick(HARVEST));
    k.box(f.hero.x, TOP, f.hero.z, 0.2, 0.1, 0.28, TIMBER);
    k.box(f.hero.x, TOP + 0.1, f.hero.z, 0.18, 0.09, 0.25, "#8a6a45");
    for (const dz of along(2, 0.22)) dome(k, f.hero.x, TOP + 0.19, f.hero.z + dz, 0.05, 0.06, k.pick(HARVEST));
  },
  // Jars and tins behind; small jars and packs on a tray; two gift sets; a hamper.
  grocery(k, f, [low, high], tray) {
    for (const dz of along(4, f.shelf)) tin(k, SHELF_X, low, dz, 0.042, 0.13 + k.rand() * 0.04, k.pick(PANTRY), k.pick(["#c8a867", "#2a2622"]));
    const slots = along(4, f.shelf);
    slots.forEach((dz, i) => i % 2
      ? pack(k, SHELF_X, high, dz, 0.08, 0.17, 0.12, k.pick(PAPER), "#d8ccb2")
      : tin(k, SHELF_X, high, dz, 0.05, 0.14, k.pick(CADDY), CHAMPAGNE));
    k.box(TRAY_X, TOP, 0, TRAY_DEPTH, TRAY, f.tray, WALNUT);
    along(6, f.tray).forEach((dz, i) => i % 2
      ? k.box(TRAY_X, tray, dz, 0.07, 0.06, 0.09, k.pick(PAPER))
      : bun(k, TRAY_X, tray, dz, 0.032, 0.07, k.pick(PANTRY)));
    for (const dz of along(2, f.feature.length)) gift(k, f.feature.x, TOP, f.feature.z + dz, 0.12, 0.07, 0.18, k.pick(PAPER), "#c8a867");
    k.box(f.hero.x, TOP, f.hero.z, 0.2, 0.09, 0.28, TIMBER);
    tin(k, f.hero.x, TOP + 0.09, f.hero.z - 0.07, 0.05, 0.13, k.pick(PANTRY), "#c8a867");
    tin(k, f.hero.x, TOP + 0.09, f.hero.z + 0.07, 0.045, 0.1, k.pick(CADDY), CHAMPAGNE);
  },
};

// Batch --------------------------------------------------------------------------------------------------------

export interface TobuDisplayBatch<G extends string = TobuGoods> {
  position: Float32Array; normal: Float32Array; color: Float32Array; index: Uint32Array;
  /** Roughness, metalness and glow per vertex, 0-255 (the fourth byte pads). */
  finish: Uint8Array;
  /** One entry per stocked kiosk, in counter order: its vertex and index ranges in the buffers above. */
  bays: {
    bay: TobuBay; goods: G; triangles: number; vertices: [first: number, count: number]; indices: [first: number, count: number];
    /** Pieces the triangle budget refused: 0 for every family as authored. */
    dropped: number;
  }[];
}

/** What one kiosk shows: its family, the sourced name its picks come from, its triangle budget and its pieces. */
export interface TobuStock<G extends string> { goods: G; seed: string; budget: number; draw(kit: Kit): void }

/** A food kiosk's stock, or null when its category names no merchandise or its counter is too short for the shelves. */
export function tobuFoodStock(tenant: TobuTenant, width: number): TobuStock<TobuGoods> | null {
  const frame = tobuCounterFrame(width), goods = tobuGoods(tenant.category);
  // A counter too short for two shelf rows of three keeps its legacy top.
  if (!goods || frame.shelf < 0.7 || frame.tray < 0.7 || frame.feature.length < 0.3) return null;
  return { goods, seed: tenant.ja, budget: TOBU_DISPLAY_BUDGET, draw(kit) {
    // The shelf boards with their lit lips and the step's nose first: the display's structure never falls to the budget.
    for (const shelf of SHELVES) {
      kit.box(SHELF_X, shelf - BOARD, 0, SHELF_DEPTH, BOARD, frame.shelf, WALNUT);
      kit.strip(SHELF_X + SHELF_DEPTH / 2 + 0.0015, shelf - BOARD, 0, 0.008, frame.shelf, LAMP);
    }
    kit.strip(TRAY_X + TRAY_DEPTH / 2 + 0.0015, TOP + TRAY - 0.014, 0, 0.012, frame.tray, CHAMPAGNE);
    STOCK[goods](kit, frame, SHELVES, TOP + TRAY);
  } };
}

/**
 * The floor's merchandise as plain buffers in the renderer frame: every plain food kiosk (no showcase, boutique or
 * island treatment) whose listing's category names a family, standing on the counter top at `y` + 0.95 m.
 * Deterministic: a kiosk's picks come from its listing's sourced name, not from its position in the roster.
 */
export const tobuDisplayBatch = (tenants: readonly TobuTenant[], y: number, width: number, counters: readonly TobuBay[]) =>
  tobuStockBatch(tenants, y, counters, tenant => tobuFoodStock(tenant, width));

/** The emitter behind every Tobu kiosk: `stock` says what a plain listed counter shows, or null to leave it bare. */
export function tobuStockBatch<G extends string>(
  tenants: readonly TobuTenant[], y: number, counters: readonly TobuBay[], stock: (tenant: TobuTenant) => TobuStock<G> | null,
): TobuDisplayBatch<G> | null {
  const position: number[] = [], normal: number[] = [], color: number[] = [], finish: number[] = [], index: number[] = [];
  const bays: TobuDisplayBatch<G>["bays"] = [];
  for (const bay of counters) {
    const tenant = bay.listing === undefined || bay.dressed || bay.kind ? undefined : tenants[bay.listing];
    const plan = tenant && stock(tenant);
    if (!plan) continue;
    const facing = bay.facing < 0 ? -1 : 1, firstVertex = position.length / 3, firstIndex = index.length;
    let left = plan.budget, dropped = 0;
    const rand = mulberry(foodSeed(plan.seed));
    const vertex = (dx: number, py: number, dz: number, nx: number, ny: number, nz: number, hex: string, shade = 1) => {
      const c = linear(hex), [rough, metal, glow] = FINISH.get(hex) ?? MATTE;
      position.push(bay.x + facing * dx, y + py, bay.z + dz);
      normal.push(facing * nx, ny, nz);
      color.push(c[0] * shade, c[1] * shade, c[2] * shade);
      finish.push(rough * 255, metal * 255, glow * 255, 255);
      return position.length / 3 - 1;
    };
    const contact = (py: number) => BOARDS.some(board => Math.abs(py - board) < 1e-6) ? CONTACT : 1;
    // A planar quad with its flat normal; corners run anticlockwise seen from outside.
    type Corner = readonly [number, number, number];
    const quad = (hex: string, foot: number, shade: number, a: Corner, b: Corner, c: Corner, e: Corner) => {
      const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]] as const, v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]] as const;
      const nx = u[1] * v[2] - u[2] * v[1], ny = u[2] * v[0] - u[0] * v[2], nz = u[0] * v[1] - u[1] * v[0], unit = 1 / Math.hypot(nx, ny, nz);
      const at = (p: Corner) => vertex(p[0], p[1], p[2], nx * unit, ny * unit, nz * unit, hex, p[1] === foot ? shade : 1);
      const i = at(a), j = at(b), k = at(c), l = at(e);
      tri(i, j, k); tri(i, k, l);
    };
    // Mirroring a shopper side of −1 reverses the winding, so the corners are emitted the other way round.
    const tri = (a: number, b: number, c: number) => facing > 0 ? index.push(a, b, c) : index.push(a, c, b);
    const kit: Kit = {
      rand,
      pick: list => list[Math.floor(rand() * list.length)]!,
      box: (dx, py, dz, w, h, d, hex) => kit.taper(dx, py, dz, w, h, d, w, d, hex),
      taper(dx, py, dz, w, h, d, tw, td, hex) {
        if (left < 10) { dropped++; return false; }
        left -= 10;
        const x0 = dx - w / 2, x1 = dx + w / 2, z0 = dz - d / 2, z1 = dz + d / 2, y1 = py + h, shade = contact(py);
        const X0 = dx - tw / 2, X1 = dx + tw / 2, Z0 = dz - td / 2, Z1 = dz + td / 2;
        quad(hex, py, 1, [X0, y1, Z0], [X0, y1, Z1], [X1, y1, Z1], [X1, y1, Z0]);
        quad(hex, py, shade, [x1, py, z0], [X1, y1, Z0], [X1, y1, Z1], [x1, py, z1]);
        quad(hex, py, shade, [x0, py, z1], [X0, y1, Z1], [X0, y1, Z0], [x0, py, z0]);
        quad(hex, py, shade, [x1, py, z1], [X1, y1, Z1], [X0, y1, Z1], [x0, py, z1]);
        quad(hex, py, shade, [x0, py, z0], [X0, y1, Z0], [X1, y1, Z0], [x1, py, z0]);
        return true;
      },
      strip(dx, py, dz, h, d, hex) {
        if (left < 2) { dropped++; return false; }
        left -= 2;
        quad(hex, py, 1, [dx, py, dz - d / 2], [dx, py + h, dz - d / 2], [dx, py + h, dz + d / 2], [dx, py, dz + d / 2]);
        return true;
      },
      cyl(dx, py, dz, r0, r1, h, hex, seg = 6, cap = true) {
        const cost = seg * (cap ? 3 : 2);
        if (left < cost) { dropped++; return false; }
        left -= cost;
        const shade = contact(py), slope = (r0 - r1) / h, unit = 1 / Math.hypot(1, slope), y1 = py + h;
        const foot: number[] = [], head: number[] = [];
        for (let i = 0; i <= seg; i++) {
          const a = i / seg * Math.PI * 2, cos = Math.cos(a), sin = Math.sin(a);
          foot.push(vertex(dx + r0 * cos, py, dz + r0 * sin, cos * unit, slope * unit, sin * unit, hex, shade));
          head.push(vertex(dx + r1 * cos, y1, dz + r1 * sin, cos * unit, slope * unit, sin * unit, hex));
        }
        for (let i = 0; i < seg; i++) { tri(foot[i]!, head[i]!, head[i + 1]!); tri(foot[i]!, head[i + 1]!, foot[i + 1]!); }
        if (cap) {
          const centre = vertex(dx, y1, dz, 0, 1, 0, hex), rim: number[] = [];
          for (let i = 0; i <= seg; i++) {
            const a = i / seg * Math.PI * 2;
            rim.push(vertex(dx + r1 * Math.cos(a), y1, dz + r1 * Math.sin(a), 0, 1, 0, hex));
          }
          for (let i = 0; i < seg; i++) tri(centre, rim[i + 1]!, rim[i]!);
        }
        return true;
      },
    };
    plan.draw(kit);
    bays.push({ bay, goods: plan.goods, dropped, triangles: (index.length - firstIndex) / 3,
      vertices: [firstVertex, position.length / 3 - firstVertex], indices: [firstIndex, index.length - firstIndex] });
  }
  if (!bays.length) return null;
  return { position: new Float32Array(position), normal: new Float32Array(normal), color: new Float32Array(color), finish: new Uint8Array(finish), index: new Uint32Array(index), bays };
}

/**
 * The goods' one lit material, shared by every floor of a load: vertex colours, each piece's own roughness, metalness
 * and glow (the `tobuFinish` attribute), and a share of its colour as emission so shelves read where no lamp reaches.
 */
export function tobuDisplayMaterial(THREE: typeof T, envMap?: T.Texture | null) {
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0, envMap: envMap ?? null, envMapIntensity: 0.55, fog: false });
  material.name = "tobu-goods";
  material.onBeforeCompile = shader => {
    shader.vertexShader = "attribute vec4 tobuFinish;\nvarying vec4 vTobuFinish;\n" +
      shader.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\n\tvTobuFinish = tobuFinish;");
    shader.fragmentShader = "varying vec4 vTobuFinish;\n" + shader.fragmentShader
      .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\n\troughnessFactor = vTobuFinish.x;")
      .replace("#include <metalnessmap_fragment>", "#include <metalnessmap_fragment>\n\tmetalnessFactor = vTobuFinish.y;")
      .replace("#include <emissivemap_fragment>",
        "#include <emissivemap_fragment>\n\ttotalEmissiveRadiance += diffuseColor.rgb * (0.14 + 1.1 * vTobuFinish.z);");
  };
  material.customProgramCacheKey = () => "tobu-goods-finish";
  return material;
}

/** One mesh (one draw) of the floor's merchandise, or null when no kiosk on it is stocked. The caller owns the geometry. */
export function buildTobuDisplay(
  THREE: typeof T, material: T.Material, level: string, tenants: readonly TobuTenant[], y: number, width: number, counters: readonly TobuBay[],
) {
  const batch = tobuDisplayBatch(tenants, y, width, counters);
  return batch && tobuDisplayMesh(THREE, material, "tobuGoods", `tobu-goods-${level}`, batch);
}

/** A batch as its one mesh. `userData[key]` holds, for inspection and tests, what the floor spends and which kiosks it stocks. */
export function tobuDisplayMesh(THREE: typeof T, material: T.Material, key: string, name: string, batch: TobuDisplayBatch<string>) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(batch.position, 3));
  geometry.setAttribute("normal", new THREE.BufferAttribute(batch.normal, 3));
  geometry.setAttribute("color", new THREE.BufferAttribute(batch.color, 3));
  geometry.setAttribute("tobuFinish", new THREE.BufferAttribute(batch.finish, 4, true));
  const vertices = batch.position.length / 3;
  geometry.setIndex(new THREE.BufferAttribute(vertices > 65535 ? batch.index : new Uint16Array(batch.index), 1));
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = name;
  mesh.userData[key] = { triangles: batch.index.length / 3, bays: batch.bays.map(({ bay, goods }) => ({ x: bay.x, z: bay.z, facing: bay.facing < 0 ? -1 : 1, goods })) };
  return mesh;
}
