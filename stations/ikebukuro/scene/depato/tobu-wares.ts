// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
/**
 * 2026-12-23 JST. Merchandise for Tobu Ikebukuro's plain counters above the 1F arrival (2F-10F), so a beauty floor, a
 * menswear floor and a homeware floor read differently from the aisle. The restaurant floors (11F-15F) keep their bars.
 *
 * frontage-display.ts gives such a counter a 0.95 m top with either a garment rail over it (a listing that names
 * clothes) or a mirror panel and two plain blocks. Both leave a band along the staff edge and a narrow one at the
 * shopper edge: a low walnut step stands in each, stocked by up to two families the listing's own directory category
 * names, token by token. Nothing leaves the counter's footprint, so collisions, lanes and routes are untouched.
 *
 * Generic, unbranded forms: no text, logos or prices, and no claim about what a shop really sells. A listing that names
 * no such goods (a salon, a café, a repair desk) stays bare. One draw a floor, off the phone tier, TOBU_WARES_BUDGET
 * triangles a counter.
 */
import type * as T from "three";
import {
  CHAMPAGNE, GLAZE, GOLD, LACQUER, LAMP, LEATHER, PAPER, SCENT, TOBU_COUNTER_TOP as TOP, WALNUT,
  along, tobuCounterFrame, tobuDisplayMesh, tobuFoodStock, tobuStockBatch,
  type Kit, type TobuBay, type TobuGoods, type TobuStock, type TobuTenant,
} from "./tobu-display.ts";

export type TobuWares = "beauty" | "jewellery" | "eyewear" | "shoes" | "bags" | "kids" | "table" | "linens" | "clothes";

/** Triangles one counter may spend, whichever two families it pairs. */
export const TOBU_WARES_BUDGET = 300;

// Whole tokens only: 靴ハンドバッグの修理 is a repair desk and シューケアグッズ is not shoes.
const FAMILIES: readonly (readonly [TobuWares, RegExp])[] = [
  ["beauty", /^(化粧品|メンズ化粧品|化粧筆|香水|フレグランス(\(化粧品\))?|アロマオイル)$/u],
  ["jewellery", /^(時計|宝飾|時計[・･]宝飾|ジュエリー|アクセサリー)$/u],
  ["eyewear", /^(メガネ|サングラス|メガネ・補聴器|メガネ・サングラス・コンタクトレンズ.*)$/u],
  ["shoes", /^(婦人靴|紳士靴|靴・バッグ|婦人靴・バッグ|スポーツシューズ|スリッパ)$/u],
  ["bags", /^((婦人|メンズ|トラベル|トラベルメンズ)?バッグ|婦人財布|革小物|バックパック|リュック|ランドセル)$/u],
  ["kids", /^(ベビー|キッズ|ジュニア|キッズ・ジュニア|子供服|子供用品|おもちゃ)$/u],
  ["table", /^(キッチン|食器|和食器|洋食器|漆器)$/u],
  ["linens", /^(タオル|寝具|バス・トイレタリー)$/u],
  ["clothes", /^(婦人服|紳士服|学生服|フォーマル|婦人洋品|紳士洋品|ドレスシャツ|肌着|肌着・パジャマ|パジャマ|ナイティ|インナー|インナーウエア|インナー・ナイティ|スポーツウ[ェエ]ア)$/u],
];

/** The first two merchandise families a listing's directory category names, in its own order. */
export function tobuWares(category: string | null | undefined): TobuWares[] {
  const found = (category ?? "").split(/\s*[/／]\s*/u).flatMap(token => FAMILIES.find(([, test]) => test.test(token.trim()))?.[0] ?? []);
  return [...new Set(found)].slice(0, 2);
}

// The two steps in the counter's frame (dx toward the shopper), clear of the back boards, blocks and fascia posts. Like
// the food step they stand 6 cm proud, so the store preview's goods planner reads the strips as taken.
const REAR = -0.21, REAR_DEPTH = 0.32, FRONT = 0.35, FRONT_DEPTH = 0.09, STEP = 0.06, BASE = TOP + STEP;
/** Goods stay near the middle of a wide 4 m counter instead of thinning out along it. */
const RUN = 1.3;

const CLOTH = ["#d9cbb6", "#3a4258", "#7c5a48", "#a9b0a4", "#8f3f45", "#e9e2d6"] as const;
const PILE = ["#ece5d8", "#c9d1c8", "#d8bfb0", "#aebac6", "#b9a88f"] as const;
const NURSERY = ["#e8c9c4", "#c6d8d0", "#efdcae", "#bfcfe2", "#d8a27c"] as const;
const VELVET = "#33252f", LINEN = "#d2c4ad", INK = "#2b2422";

/** Layers of folded cloth, each a little smaller and lighter in the hand than the one below. */
function pile(k: Kit, x: number, z: number, layers: number, rise: number, w: number, d: number, tones: readonly string[]) {
  for (let i = 0; i < layers; i++) k.taper(x, BASE + i * rise, z, w - i * 0.008, rise * 0.94, d - i * 0.01, w - i * 0.008 - 0.012, d - i * 0.01 - 0.014, k.pick(tones));
}
/** A shoe `size` × 25 cm long, toe to the shopper or lying along the counter. */
function shoe(k: Kit, x: number, y: number, z: number, size: number, lengthwise: boolean, hex: string) {
  const part = (u: number, rise: number, l: number, h: number, w: number, tl: number, tw: number, tone: string) => lengthwise
    ? k.taper(x, y + rise * size, z + u * size, w * size, h * size, l * size, tw * size, tl * size, tone)
    : k.taper(x + u * size, y + rise * size, z, l * size, h * size, w * size, tl * size, tw * size, tone);
  part(0, 0, 0.25, 0.018, 0.084, 0.25, 0.084, INK);
  part(0.058, 0.018, 0.13, 0.045, 0.078, 0.07, 0.05, hex);
  part(-0.062, 0.018, 0.115, 0.086, 0.076, 0.095, 0.054, hex);
}
/** Spectacles facing the shopper: two lenses and a bridge. */
function spectacles(k: Kit, x: number, y: number, z: number, hex: string) {
  for (const side of [-1, 1]) k.box(x, y, z + side * 0.034, 0.012, 0.04, 0.052, hex);
  k.strip(x + 0.004, y + 0.024, z, 0.007, 0.02, GOLD);
}

/** One piece group at each of three rear places, and `fronts` small ones along the shopper edge. */
interface Family { rear(k: Kit, z: number, i: number): void; fronts: number; front(k: Kit, z: number, i: number): void }

const STOCK: Record<TobuWares, Family> = {
  // Scent bottles beside lidded cream jars; a row of small capped flacons.
  beauty: {
    rear(k, z) {
      const glass = k.pick(SCENT), h = 0.13 + k.rand() * 0.05;
      k.taper(REAR, BASE, z - 0.07, 0.08, h, 0.1, 0.07, 0.085, glass);
      k.box(REAR, BASE + h, z - 0.07, 0.034, 0.045, 0.036, GOLD);
      k.cyl(REAR + 0.03, BASE, z + 0.075, 0.05, 0.052, 0.055, k.pick(GLAZE), 6, false);
      k.cyl(REAR + 0.03, BASE + 0.055, z + 0.075, 0.054, 0.052, 0.022, CHAMPAGNE, 6, true);
    },
    fronts: 5,
    front(k, z) {
      k.box(FRONT, BASE, z, 0.036, 0.052, 0.046, k.pick(SCENT));
      k.box(FRONT, BASE + 0.052, z, 0.022, 0.032, 0.026, k.pick([GOLD, INK]));
    },
  },
  // Velvet necklace forms with a gold collar and drop; a ring on each pad.
  jewellery: {
    rear(k, z, i) {
      const h = i === 1 ? 0.22 : 0.17;
      k.box(REAR, BASE, z, 0.22, 0.02, 0.26, LACQUER);
      k.taper(REAR, BASE + 0.02, z, 0.1, h, 0.2, 0.06, 0.09, VELVET);
      k.box(REAR, BASE + 0.02 + h * 0.8, z, 0.082, 0.009, 0.125, GOLD);
      k.box(REAR + 0.045, BASE + 0.02 + h * 0.5, z, 0.016, 0.026, 0.018, GOLD);
    },
    fronts: 5,
    front(k, z) {
      k.taper(FRONT, BASE, z, 0.08, 0.026, 0.13, 0.07, 0.12, VELVET);
      k.box(FRONT, BASE + 0.026, z, 0.008, 0.02, 0.022, GOLD);
    },
  },
  // Frames on lacquer risers and along the shopper edge.
  eyewear: {
    rear(k, z, i) {
      const h = i === 1 ? 0.17 : 0.11;
      k.taper(REAR, BASE, z, 0.2, h, 0.24, 0.14, 0.2, LACQUER);
      spectacles(k, REAR + 0.02, BASE + h, z, k.pick(LEATHER));
    },
    fronts: 4,
    front: (k, z) => spectacles(k, FRONT, BASE, z, k.pick(LEATHER)),
  },
  // Pairs with their toes to the aisle, one shoe raised on its box; single shoes in profile.
  shoes: {
    rear(k, z, i) {
      const hex = k.pick(LEATHER);
      if (i === 1) {
        k.box(REAR, BASE, z, 0.28, 0.09, 0.2, k.pick(PAPER));
        k.box(REAR, BASE + 0.09, z, 0.288, 0.025, 0.208, LINEN);
        shoe(k, REAR, BASE + 0.115, z, 1, false, hex);
      } else for (const side of [-1, 1]) shoe(k, REAR, BASE, z + side * 0.052, 1, false, hex);
    },
    fronts: 3,
    front: (k, z) => shoe(k, FRONT, BASE, z, 0.8, true, k.pick(LEATHER)),
  },
  // Structured handbags with a flap, clasp and handle; small leather goods.
  bags: {
    rear(k, z, i) {
      const hex = k.pick(LEATHER), h = i === 1 ? 0.21 : 0.17;
      k.taper(REAR, BASE, z, 0.14, h, 0.27, 0.09, 0.23, hex);
      k.taper(REAR + 0.012, BASE + h * 0.55, z, 0.13, h * 0.47, 0.258, 0.092, 0.236, hex);
      k.strip(REAR + 0.079, BASE + h * 0.56, z, 0.02, 0.03, GOLD);
      for (const side of [-1, 1]) k.box(REAR, BASE + h, z + side * 0.055, 0.014, 0.075, 0.014, hex);
      k.box(REAR, BASE + h + 0.075, z, 0.016, 0.014, 0.124, hex);
    },
    fronts: 5,
    front(k, z) {
      k.box(FRONT, BASE, z, 0.03, 0.075, 0.13, k.pick(LEATHER));
      k.strip(FRONT + 0.0165, BASE + 0.04, z, 0.012, 0.02, GOLD);
    },
  },
  // Small folded sets either side of a ring stacker; building blocks.
  kids: {
    rear(k, z, i) {
      if (i !== 1) return pile(k, REAR, z, 3, 0.034, 0.2, 0.2, NURSERY);
      [0.085, 0.066, 0.047].forEach((r, ring) => k.cyl(REAR, BASE + ring * 0.05, z, r, r * 0.92, 0.048, k.pick(NURSERY), 6, true));
    },
    fronts: 5,
    front(k, z) {
      k.box(FRONT, BASE, z, 0.045, 0.045, 0.045, k.pick(NURSERY));
      k.box(FRONT, BASE + 0.045, z + 0.004, 0.038, 0.038, 0.038, k.pick(NURSERY));
    },
  },
  // A stack of plates, a teapot and nested bowls; cups.
  table: {
    rear(k, z, i) {
      const glaze = k.pick(GLAZE);
      if (i === 1) {
        k.cyl(REAR, BASE, z, 0.062, 0.078, 0.06, glaze, 8, false);
        k.cyl(REAR, BASE + 0.06, z, 0.078, 0.03, 0.045, glaze, 8, true);
        k.box(REAR, BASE + 0.105, z, 0.018, 0.018, 0.018, GOLD);
        k.box(REAR, BASE + 0.04, z + 0.092, 0.018, 0.022, 0.05, glaze);
      } else if (i) for (const layer of [0, 1]) k.cyl(REAR, BASE + layer * 0.045, z, 0.045, 0.09, 0.06, glaze, 8, true);
      else for (const layer of [0, 1]) k.cyl(REAR, BASE + layer * 0.018, z, 0.085, 0.135, 0.016, glaze, 8, true);
    },
    fronts: 5,
    front: (k, z) => k.cyl(FRONT, BASE, z, 0.024, 0.034, 0.06, k.pick(GLAZE), 6, true),
  },
  // Deep stacks of towels; rolled ones standing on end.
  linens: {
    rear: (k, z) => pile(k, REAR, z, 3, 0.062, 0.26, 0.29, PILE),
    fronts: 5,
    front: (k, z) => k.cyl(FRONT, BASE, z, 0.04, 0.038, 0.085, k.pick(PILE), 6, true),
  },
  // Folded knits either side of a linen dress form; rolled scarves.
  clothes: {
    rear(k, z, i) {
      if (i !== 1) return pile(k, REAR, z, 4, 0.036, 0.27, 0.29, CLOTH);
      k.taper(REAR, BASE, z, 0.12, 0.17, 0.17, 0.15, 0.24, LINEN);
      k.taper(REAR, BASE + 0.17, z, 0.15, 0.07, 0.24, 0.06, 0.09, LINEN);
      k.cyl(REAR, BASE + 0.24, z, 0.027, 0.025, 0.045, CHAMPAGNE, 5, true);
    },
    fronts: 5,
    front(k, z) {
      const hex = k.pick(CLOTH);
      k.taper(FRONT, BASE, z, 0.076, 0.045, 0.16, 0.05, 0.152, hex);
      k.box(FRONT, BASE, z, 0.08, 0.047, 0.022, CHAMPAGNE);
    },
  },
};

/** What an upper-floor counter shows: its listing's families, or a food listing's own kiosk stock (tobu-display.ts). */
function stock(tenant: TobuTenant & { zone_text?: string | null }, width: number): TobuStock<TobuWares | TobuGoods> | null {
  // frontage-display.ts picks the fixture by these words; a food listing gets its shelves' blocks and back board.
  if (/food|sweets|食品|菓子|弁当|惣菜|青果|和洋酒|生鮮/i.test(`${tenant.category ?? ""} ${tenant.zone_text ?? ""}`)) return tobuFoodStock(tenant, width);
  const [main, second = main] = tobuWares(tenant.category), length = tobuCounterFrame(width).tray;
  if (!main || !second || length < 1) return null;
  return { goods: main, seed: tenant.ja, budget: TOBU_WARES_BUDGET, draw(k) {
    for (const [dx, depth, nose] of [[REAR, REAR_DEPTH, LAMP], [FRONT, FRONT_DEPTH, CHAMPAGNE]] as const) {
      k.box(dx, TOP, 0, depth, STEP, length, WALNUT);
      k.strip(dx + depth / 2 + 0.0015, TOP + STEP - 0.014, 0, 0.01, length, nose);
    }
    const run = Math.min(length, RUN);
    along(3, run).forEach((z, i) => STOCK[main].rear(k, z, i));
    along(STOCK[second].fronts, run).forEach((z, i) => STOCK[second].front(k, z, i));
  } };
}

export const tobuWaresBatch = (tenants: readonly TobuTenant[], y: number, width: number, counters: readonly TobuBay[]) =>
  tobuStockBatch(tenants, y, counters, tenant => stock(tenant, width));

/** One mesh (one draw) of an upper floor's merchandise, or null when no counter on it is stocked. The caller owns the geometry. */
export function buildTobuWares(
  THREE: typeof T, material: T.Material, level: string, tenants: readonly TobuTenant[], y: number, width: number, counters: readonly TobuBay[],
) {
  const batch = tobuWaresBatch(tenants, y, width, counters);
  return batch && tobuDisplayMesh(THREE, material, "tobuWares", `tobu-wares-${level}`, batch);
}
