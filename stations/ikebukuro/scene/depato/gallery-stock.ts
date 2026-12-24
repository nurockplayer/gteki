// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
/**
 * 2026-12-23 JST. Merchandise and display lighting for the detached upper galleries (Seibu, PARCO, P'PARCO, Esola,
 * LUMINE Ikebukuro). The family comes only from the listing's own guide category; a category without goods (clinics,
 * salons, counters) returns null and keeps its plain counter. Everything is generic: no text, brand, product or price.
 *
 * frontage-display.ts adds these boxes to the floor's one instanced batch, so they cost no draw and are released with
 * it. Bay frame: dx toward the shopper, dy up from the floor, dz along the frontage.
 */

export type GalleryDisplay = "food" | "dining" | "fashion" | "accessories" | "beauty" | "neutral";
/** `row` names the shelf, rail or plinth a piece of merchandise stands on ("" for fittings); `item` numbers the piece. */
export type GalleryBox = {
  dx: number; dy: number; dz: number; w: number; h: number; d: number;
  color: string; brightness: number; tilt: number; yaw?: number; row: string; item: number;
};
/** Most boxes one bay may add to the batch. */
export const GALLERY_STOCK_LIMIT = { phone: 64, desktop: 110 } as const;

type Tones = readonly string[];
type Rule<K> = readonly (readonly [RegExp, K])[];
const match = <K>(rules: Rule<K>, category: string): K | undefined => rules.find(([test]) => test.test(category))?.[1];
const pick = <V>(list: readonly V[], i: number): V => list[i % list.length]!;

const CLOTHES = {
  womens: { looks: ["dress", "blouse"], cuts: [0.95, 0.62, 1.06, 0.7], extra: "bag" },
  unisex: { looks: ["coat", "casual"], cuts: [0.7, 0.66, 0.84, 0.62], extra: "shoe" },
  boutique: { looks: ["coat", "dress"], cuts: [1.02, 0.78, 1.12], extra: "bag" },
  vintage: { looks: ["casual", "blouse"], cuts: [0.62, 0.74, 0.58, 0.9], extra: "hat" },
  gown: { looks: ["gown", "dress"], cuts: [1.24, 1.1, 1.18], extra: "shoe" },
  tailor: { looks: ["suit", "coat"], cuts: [0.78, 0.72, 0.8], extra: "bolt" },
  lounge: { looks: ["robe", "swim"], cuts: [0.42, 0.52, 0.36], extra: "bolt" },
  swim: { looks: ["swim", "blouse"], cuts: [0.32, 0.42, 0.28], extra: "hat" },
  sport: { looks: ["track", "swim"], cuts: [0.62, 0.42, 0.66], extra: "shoe" },
} as const;
type Clothes = keyof typeof CLOTHES;
type Look = (typeof CLOTHES)[Clothes]["looks"][number];
type Extra = (typeof CLOTHES)[Clothes]["extra"];

const FASHION: Rule<Clothes | "kimono" | "socks"> = [
  [/呉服|和装|kimono/iu, "kimono"], [/ドレス/u, "gown"], [/スーツ|suit/iu, "tailor"], [/水着/u, "swim"],
  [/ランジェリー|インナー|ルームウェア|lingerie/iu, "lounge"], [/socks/iu, "socks"], [/sportswear/iu, "sport"],
  [/古着/u, "vintage"], [/プレステージ/u, "boutique"], [/レディスファッション|^women['’]s$/iu, "womens"], [/./u, "unisex"],
];
// Optical shelves have their own mesh (gallery-eyewear.ts), and PARCO's "Jewelry" its glazed case.
const SMALL_GOODS: Rule<"shoes" | "jewel" | "bags" | "sundries" | null> = [
  [/メガネ|^Jewelry$/u, null], [/shoes|シューズ/iu, "shoes"], [/jewelry|ジュエリー|^accessories|プレステージ/iu, "jewel"],
  [/^bag|バッグ/iu, "bags"], [/./u, "sundries"],
];

type Dish = "sushi" | "donburi" | "noodles" | "soup" | "dumplings" | "hotpot" | "meat" | "grill" | "fried" | "pasta" | "pizza" | "burger" | "fries" |
  "beer" | "curry" | "bread" | "salad" | "pancake" | "parfait" | "cake" | "tart" | "coffee" | "sandwich" | "teishoku" | "tin" | "packet" | "jar";
const MENUS: Rule<readonly Dish[]> = [
  [/パスタ|ピッツァ|ピザ|spaghetti/iu, ["pasta", "pizza", "salad"]],
  [/しゃぶ|火鍋|韓国|hotpot/iu, ["hotpot", "meat", "soup"]],
  [/寿司|海鮮/u, ["sushi", "donburi", "soup"]],
  [/ちゃんぽん|担々麺|うどん|中国|中華/u, ["noodles", "dumplings", "soup"]],
  [/ハンバーガー/u, ["burger", "fries", "salad"]],
  [/牛たん|鉄板|ドイツ|beef/iu, ["grill", "beer", "teishoku"]],
  [/天ぷら|串揚|カツ丼/u, ["fried", "donburi", "soup"]],
  [/カレー|タイ料理|ドリア|茶漬け/u, ["curry", "soup", "donburi"]],
  [/スープ/u, ["soup", "bread", "salad"]],
  [/タルト/u, ["tart", "cake"]],
  [/パンケーキ|スイーツ/u, ["pancake", "parfait", "cake"]],
  [/コーヒー豆|お茶|ハーブ|食品/u, ["tin", "packet", "jar"]],
  [/定食|食堂|デリ|バイキング|bowl|egg/iu, ["teishoku", "salad", "donburi"]],
  [/カフェ|cafe/iu, ["coffee", "cake", "sandwich", "parfait"]],
  [/欧風|western/iu, ["grill", "pasta", "bread"]],
  [/./u, ["teishoku", "beer", "salad"]],
];

const SHELF_FAMILIES = {
  optical: ["frames"], watches: ["watch"], character: ["plush", "figure", "stand"], cards: ["booster", "card"], books: ["book"],
  home: ["vase", "candle", "plant", "mug", "lantern"], art: ["paint", "brushes", "canvas"], phone: ["handset"],
  care: ["pump", "carton", "tube", "jar"], uniform: ["folded", "shoe"],
} as const;
type ShelfFamily = keyof typeof SHELF_FAMILIES;
type Small = (typeof SHELF_FAMILIES)[ShelfFamily][number];
const COUNTERS: Rule<ShelfFamily | "capsules"> = [
  [/capsule toy/iu, "capsules"], [/trading card/iu, "cards"], [/characters? goods/iu, "character"],
  [/^(glasses|sunglasses)/iu, "optical"], [/^watch/iu, "watches"], [/本|書籍|BOOK/u, "books"], [/art supplies/iu, "art"],
  [/smart ?phone accessories|携帯電話/iu, "phone"], [/contact lens|コンタクトレンズ|wellness/iu, "care"], [/nurse/iu, "uniform"],
  [/インテリア|interior|variety goods/iu, "home"],
];

const WARDROBE: readonly Tones[] = [
  ["#d6aca6", "#7f4b54", "#ece1d2", "#62748a", "#b88760", "#3d4250"],
  ["#23354f", "#c9b79c", "#7c8a78", "#efe9de", "#8c4634", "#55606b"],
  ["#5e6b4d", "#e2d5bd", "#a9673c", "#42484a", "#c7a24e", "#8d9aa0"],
  ["#8d6f9f", "#f0dfe2", "#425a86", "#c36f7e", "#d9cfc0", "#4a3d4c"],
  ["#a53d38", "#ebe0cf", "#2c2e35", "#86a0ad", "#cfae80", "#5b4a41"],
];
const BRIGHTS: Tones = ["#e2574c", "#f0b440", "#4c9fc0", "#7fb069", "#e58fb0", "#8067b0"];
const LEATHER: Tones = ["#2b2523", "#9a5b33", "#cbb294", "#5d2530", "#2f3f58", "#7d7466"];
const COSMETIC: readonly Tones[] = [
  ["#e7b1a8", "#b34a5c", "#f2dccb", "#c98a78", "#7c2f42", "#ead0d6"],
  ["#a9c9b8", "#ece5d3", "#5d8f80", "#d9c28d", "#7da2a6", "#f3efe6"],
  ["#b9a7d6", "#f0dfe8", "#6d6fa8", "#e4a9be", "#4b4468", "#d6d0ea"],
];
const STONES: Tones = ["#dfeaf0", "#2f56a0", "#b2304a", "#2f8a68", "#ecdcc4", "#8d5fb0"];
const NETA: Tones = ["#d9573f", "#f0a070", "#f3e3cf", "#efbf4a", "#b93a3f", "#e88f86"];
const SKIN = "#e4d8c8", RICE = "#f7f2e6", LEAF = "#6c9447", GOLD = "#c79a4b", STEEL = "#aeb4b8", INK = "#2b2a2e";
const PORCELAIN = "#f0ebe0", OAK = "#b28a5c", BOARD = "#cdbda5", PLINTH = "#ddd3c4", VELVET = "#33263a", GLASS = "#d3e0e2";

type Shelf = { row: string; dx: number; top: number; dz: number; length: number; count: number };

/** The bay being dressed: raw boxes plus the shared fittings and goods. `s` stretches a piece so no two on a row match. */
function bench(phone: boolean, metal: string) {
  const boxes: GalleryBox[] = [];
  let row = "", item = 0;
  /** A block standing on `base`. */
  const put = (dx: number, base: number, dz: number, w: number, h: number, d: number, color: string, brightness = 1, tilt = 0) => {
    boxes.push({ dx, dy: base + h / 2, dz, w, h, d, color, brightness, tilt, row, item });
  };
  /** A round form: two turned blocks, or one on the phone. */
  const round = (dx: number, base: number, dz: number, r: number, h: number, color: string, brightness = 1) => {
    put(dx, base, dz, r * 1.56, h, r * 1.56, color, brightness);
    if (!phone) boxes.push({ ...boxes.at(-1)!, yaw: Math.PI / 4 });
  };
  const goods = (on: string, make: () => void) => { row = on; item++; make(); row = ""; };
  const stretch = (i: number) => 1 + ((i * 3) % 7 - 3) * 0.035;
  /** Above 1, the colour reads as a lamp in the gallery finish too. */
  const lamp = (dx: number, base: number, dz: number, w: number, h: number, d: number) => put(dx, base, dz, w, h, d, "#fff1dc", 1.12);
  /** Spreads `count` pieces evenly on a surface. */
  const spread = ({ row: on, dx, top, dz, length, count }: Shelf, make: (dx: number, top: number, dz: number, i: number) => void) => {
    for (let i = 0; i < count; i++) goods(on, () => make(dx, top, dz + (i - (count - 1) / 2) * length / count, i));
  };
  /** A shelf with a lit front edge, its top at `top`. */
  const board = (dx: number, top: number, dz: number, depth: number, length: number) => {
    put(dx, top - 0.03, dz, depth, 0.03, length, BOARD);
    lamp(dx + depth / 2 - 0.02, top - 0.042, dz, 0.022, 0.012, length - 0.06);
  };

  const rail = (dx: number, dz: number, length: number, height: number, cuts: readonly number[], tones: Tones, density = 4.6) => {
    put(dx, height, dz, 0.03, 0.03, length, metal);
    for (const side of [-1, 1]) put(dx, 0, dz + side * (length / 2 - 0.02), 0.035, height, 0.035, metal);
    const count = Math.round(length * (phone ? density * 0.6 : density)), pitch = (length - 0.14) / count;
    spread({ row: `rail ${dz}`, dx, top: height, dz, length: length - 0.14, count }, (x, top, z, i) => {
      const cut = pick(cuts, i) * stretch(i), tone = pick(tones, i);
      put(x, top - 0.09 - cut, z, 0.4 - i % 3 * 0.03, cut, Math.min(0.09, pitch * 0.6), tone, 1 - i % 2 * 0.08);
      if (!phone) put(x, top - 0.09, z, 0.18, 0.09, 0.02, OAK);
    });
  };

  const mannequin = (dx: number, dz: number, look: Look, [main, second, accent]: readonly [string, string, string]) => goods(`stand ${dz}`, () => {
    const legs = (tone: string, h: number, w: number) => { for (const side of [-1, 1]) put(dx, 0.06, dz + side * 0.095, w, h, w, tone); };
    const arms = (tone: string, base: number, h: number, w: number) => {
      for (const side of [-1, 1]) put(dx, base, dz + side * 0.27, w, h, w * 0.9, tone, 0.94, -side * 0.14);
    };
    put(dx, 0, dz, 0.62, 0.06, 0.66, PLINTH);
    put(dx, 1.36, dz, 0.09, 0.1, 0.09, SKIN);
    put(dx, 1.45, dz, 0.19, 0.24, 0.16, SKIN);
    switch (look) {
      case "gown":
        put(dx, 0.06, dz, 0.54, 0.3, 0.66, main, 0.86);
        put(dx, 0.36, dz, 0.44, 0.3, 0.52, main, 0.93);
        put(dx, 0.66, dz, 0.34, 0.26, 0.38, main);
        put(dx, 0.92, dz, 0.27, 0.06, 0.28, accent);
        put(dx, 0.98, dz, 0.28, 0.3, 0.35, main);
        put(dx, 1.28, dz, 0.2, 0.08, 0.3, SKIN);
        arms(SKIN, 0.84, 0.46, 0.08);
        break;
      case "dress":
        legs(SKIN, 0.42, 0.09);
        put(dx, 0.44, dz, 0.42, 0.22, 0.54, main, 0.88);
        put(dx, 0.66, dz, 0.34, 0.24, 0.42, main, 0.95);
        put(dx, 0.9, dz, 0.27, 0.06, 0.29, accent);
        put(dx, 0.96, dz, 0.28, 0.4, 0.37, main);
        arms(main, 1.02, 0.32, 0.12);
        break;
      case "swim":
        legs(SKIN, 0.68, 0.12);
        put(dx, 0.72, dz, 0.27, 0.18, 0.35, main);
        put(dx, 0.9, dz, 0.22, 0.2, 0.28, SKIN);
        put(dx, 1.1, dz, 0.27, 0.17, 0.36, second);
        put(dx, 1.27, dz, 0.2, 0.09, 0.32, SKIN);
        arms(SKIN, 0.82, 0.48, 0.08);
        break;
      default: {
        // Trousers or a skirt, then a top whose length and front make the look.
        const hem = { coat: 0.5, robe: 0.34, suit: 0.76, track: 0.84, casual: 0.82, blouse: 0.9 }[look];
        if (look === "blouse") { legs(SKIN, 0.42, 0.09); put(dx, 0.46, dz, 0.34, 0.46, 0.44, second); }
        else legs(second, 0.8, 0.16);
        put(dx, hem, dz, 0.31, 1.36 - hem, 0.44, main);
        arms(main, 0.8, 0.54, 0.13);
        // The open front, belt or stripe stands just proud of the cloth.
        if (look === "robe") put(dx, 0.92, dz, 0.33, 0.07, 0.46, accent);
        else if (look === "track") put(dx, 1.12, dz, 0.325, 0.06, 0.452, accent);
        else put(dx + 0.156, look === "blouse" ? 1.2 : 1, dz, 0.012, look === "blouse" ? 0.14 : 0.34, look === "suit" ? 0.13 : 0.1, accent);
        if (look === "suit") put(dx + 0.166, 1.04, dz, 0.012, 0.28, 0.04, second);
      }
    }
  });

  const folded = (dx: number, top: number, dz: number, tone: string, s: number) => {
    const layers = phone ? 2 : 4;
    for (let k = 0; k < layers; k++) put(dx, top + k * 0.05 * s, dz, 0.33 - k * 0.008, 0.046 * s, 0.32 - k * 0.012, tone, 0.8 + k * 0.06);
  };
  const shoe = (dx: number, top: number, dz: number, tone: string, s: number, form: number) => {
    // Present the silhouette to the aisle. The inclined vamp meets both
    // the toe box and the raised quarter, with a dark inset at the collar.
    const collar = [0.102, 0.144, 0.208][form]! * s, sole = form === 2 ? INK : PORCELAIN;
    put(dx, top, dz, 0.112, 0.024, 0.305, sole);
    put(dx, top + 0.024, dz + 0.064, 0.107, 0.044 * s, 0.152, tone);
    put(dx, top + 0.024, dz - 0.077, 0.106, collar - 0.024, 0.13, tone, 0.94);
    put(dx, top + 0.054 * s, dz + 0.023, 0.104, 0.038 * s, 0.134, tone, 1, 0.38);
    put(dx, top + collar, dz - 0.08, 0.073, 0.005, 0.082, INK, 0.65);
    if (!phone) put(dx, top + 0.091 * s, dz + 0.021, 0.068, 0.007, 0.055, PORCELAIN, 0.92, 0.38);
  };
  const bag = (dx: number, top: number, dz: number, tone: string, s: number, form: number) => {
    const [w, h, d] = ([[0.16, 0.27, 0.32], [0.2, 0.19, 0.37], [0.1, 0.17, 0.23], [0.17, 0.33, 0.26]] as const)[form]!;
    put(dx, top, dz, w, h * s, d, tone);
    if (form === 2) put(dx + w / 2, top + h * s * 0.42, dz, 0.016, h * s * 0.58, d * 0.98, tone, 0.8);
    else put(dx + w / 2, top + (form === 3 ? 0.04 : h * s * 0.55), dz, 0.016, form === 3 ? 0.14 : 0.035, d * (form === 3 ? 0.7 : 0.94), form === 3 ? tone : GOLD, 0.86);
    for (const side of [-1, 1]) put(dx, top + h * s, dz + side * 0.065, 0.02, 0.08, 0.02, tone, 0.75);
    put(dx, top + h * s + 0.07, dz, 0.02, 0.02, 0.15, tone, 0.75);
  };
  const hat = (dx: number, top: number, dz: number, tone: string, s: number) => {
    put(dx, top, dz, 0.05, 0.12 * s, 0.05, metal);
    round(dx, top + 0.12 * s, dz, 0.16, 0.016, tone, 0.92);
    round(dx, top + 0.136 * s, dz, 0.095, 0.035, INK);
    round(dx, top + 0.17 * s, dz, 0.092, 0.075, tone);
  };
  const bolt = (dx: number, top: number, dz: number, tone: string, s: number) => {
    put(dx, top, dz, 0.32, 0.1 * s, 0.15, tone);
    put(dx + 0.05, top - 0.001, dz, 0.045, 0.1 * s + 0.006, 0.156, PORCELAIN);
  };
  const extra = (kind: Extra, dx: number, top: number, dz: number, i: number, tones: Tones) => {
    const s = stretch(i);
    if (kind === "bag") bag(dx, top, dz, pick(LEATHER, i), s, i % 4);
    else if (kind === "shoe") shoe(dx, top, dz, pick(LEATHER, i + 1), s, i % 3);
    else if (kind === "hat") hat(dx, top, dz, pick(tones, i + 1), s);
    else bolt(dx, top, dz, pick(tones, i), s);
  };

  const bust = (dx: number, top: number, dz: number, stone: string, s: number) => {
    put(dx, top, dz, 0.1, 0.19 * s, 0.22, VELVET);
    put(dx, top + 0.19 * s, dz, 0.07, 0.06, 0.075, VELVET);
    for (const side of [-1, 1]) put(dx + 0.055, top + 0.095 * s, dz + side * 0.036, 0.008, 0.1, 0.01, GOLD, 1, side * 0.7);
    put(dx + 0.06, top + 0.06 * s, dz, 0.014, 0.035, 0.03, stone);
  };
  const rings = (dx: number, top: number, dz: number, i: number, s: number) => {
    put(dx, top, dz, 0.24, 0.04 * s, 0.34, VELVET);
    for (const k of [-1, 0, 1]) {
      put(dx, top + 0.04 * s, dz + k * 0.1, 0.014, 0.04, 0.045, GOLD);
      put(dx, top + 0.04 * s + 0.04, dz + k * 0.1, 0.022, 0.02, 0.022, pick(STONES, i + k + 1));
    }
  };
  const watch = (dx: number, top: number, dz: number, i: number, s: number) => {
    put(dx, top, dz, 0.1, 0.12 * s, 0.13, PORCELAIN);
    put(dx, top - 0.001, dz, 0.108, 0.12 * s + 0.004, 0.036, pick(LEATHER, i));
    put(dx + 0.056, top + 0.028, dz, 0.016, 0.062, 0.062, i % 2 ? GOLD : STEEL);
    put(dx + 0.063, top + 0.035, dz, 0.008, 0.048, 0.048, i % 3 ? PORCELAIN : "#263a63");
  };

  /** One shelf piece at least 0.1 m and at most 0.26 m tall. */
  const small = (kind: Small, dx: number, top: number, dz: number, i: number, tones: Tones) => {
    const tone = pick(tones, i), other = pick(tones, i + 2), s = stretch(i);
    switch (kind) {
      case "frames":
        put(dx - 0.06, top, dz, 0.016, 0.13 * s, 0.016, STEEL);
        for (const side of [-1, 1]) {
          put(dx - 0.05, top + 0.1 * s, dz + side * 0.062, 0.012, 0.08, 0.108, pick(LEATHER, i));
          put(dx - 0.043, top + 0.1 * s + 0.012, dz + side * 0.062, 0.01, 0.056, 0.084, i % 2 ? "#4b4f55" : GLASS);
          if (!phone) put(dx - 0.1, top + 0.1 * s + 0.055, dz + side * 0.112, 0.1, 0.01, 0.01, pick(LEATHER, i));
        }
        break;
      case "watch": watch(dx, top, dz, i, s); break;
      case "plush":
        put(dx, top, dz, 0.15, 0.12 * s, 0.17, tone);
        put(dx + 0.01, top + 0.12 * s, dz, 0.15, 0.1, 0.19, tone, 0.95);
        for (const side of [-1, 1]) put(dx, top + 0.12 * s + 0.1, dz + side * 0.065, 0.05, 0.04, 0.05, tone, 0.85);
        put(dx + 0.087, top + 0.02, dz, 0.012, 0.075, 0.1, PORCELAIN);
        break;
      case "figure":
        put(dx, top, dz, 0.15, 0.24 * s, 0.18, tone);
        put(dx + 0.076, top + 0.03, dz, 0.01, 0.17 * s, 0.14, PORCELAIN);
        put(dx + 0.084, top + 0.035, dz, 0.012, 0.09, 0.055, other);
        put(dx + 0.084, top + 0.125, dz, 0.014, 0.045, 0.05, SKIN);
        break;
      case "stand":
        put(dx, top, dz, 0.09, 0.014, 0.13, GLASS);
        put(dx, top + 0.014, dz, 0.012, 0.2 * s, 0.13, GLASS);
        put(dx + 0.008, top + 0.03, dz, 0.01, 0.11 * s, 0.08, tone);
        put(dx + 0.008, top + 0.03 + 0.11 * s, dz, 0.012, 0.05, 0.06, other);
        break;
      case "booster":
        put(dx, top, dz, 0.16, 0.11 * s, 0.17, tone);
        put(dx + 0.076, top + 0.03, dz, 0.012, 0.05, 0.172, other);
        put(dx - 0.02, top + 0.11 * s, dz, 0.09, 0.07, 0.13, other, 0.92);
        break;
      case "card":
        put(dx - 0.02, top, dz, 0.07, 0.02, 0.12, INK);
        put(dx, top + 0.02, dz, 0.012, 0.185 * s, 0.13, PORCELAIN);
        put(dx + 0.007, top + 0.09, dz, 0.01, 0.09 * s, 0.108, tone);
        put(dx + 0.007, top + 0.038, dz, 0.01, 0.035, 0.108, other);
        break;
      case "book":
        // Every fifth title faces out from the run of spines.
        if (i % 5 === 2) { put(dx + 0.06, top, dz, 0.03, 0.24 * s, 0.17, tone); put(dx + 0.076, top + 0.13, dz, 0.006, 0.05, 0.13, PORCELAIN); }
        else for (const k of [-1, 0, 1]) put(dx, top, dz + k * 0.045, 0.16, (0.2 + (k + 1) * 0.018) * s, 0.04, pick(tones, i + k + 1), 0.9);
        break;
      case "vase":
        round(dx, top, dz, 0.065, 0.13 * s, tone);
        round(dx, top + 0.13 * s, dz, 0.032, 0.06, tone, 0.88);
        break;
      case "candle":
        round(dx, top, dz, 0.05, 0.1 * s, PORCELAIN);
        put(dx + 0.041, top + 0.03, dz, 0.012, 0.045, 0.06, tone);
        lamp(dx, top + 0.1 * s, dz, 0.014, 0.03, 0.014);
        break;
      case "plant":
        round(dx, top, dz, 0.06, 0.085 * s, tone);
        for (const k of [-1, 0, 1]) put(dx + k * 0.02, top + 0.08 * s, dz + k * 0.03, 0.05, 0.13 + (k ? 0 : 0.03), 0.04, LEAF, 0.9 + k * 0.08, -k * 0.4);
        break;
      case "mug":
        round(dx, top, dz, 0.05, 0.1 * s, tone);
        put(dx, top + 0.025, dz + 0.055, 0.02, 0.055, 0.035, tone, 0.86);
        round(dx, top + 0.1 * s, dz, 0.047, 0.09, other);
        break;
      case "lantern":
        round(dx, top, dz, 0.055, 0.02, metal);
        put(dx, top + 0.02, dz, 0.018, 0.1 * s, 0.018, metal);
        lamp(dx, top + 0.02 + 0.1 * s, dz, 0.13, 0.1, 0.13);
        break;
      case "paint":
        for (const k of [-1, 0, 1]) {
          put(dx, top + 0.025, dz + k * 0.06, 0.03, 0.12 * s, 0.045, pick(BRIGHTS, i + k + 1));
          put(dx, top, dz + k * 0.06, 0.034, 0.026, 0.03, INK);
        }
        break;
      case "brushes":
        round(dx, top, dz, 0.05, 0.1 * s, tone);
        for (const k of [-1, 0, 1]) put(dx, top + 0.09, dz + k * 0.026, 0.012, 0.13, 0.014, OAK, 1, k * 0.16);
        break;
      case "canvas":
        put(dx, top, dz, 0.025, 0.23 * s, 0.2, OAK);
        put(dx + 0.011, top + 0.018, dz, 0.012, 0.23 * s - 0.036, 0.165, PORCELAIN);
        put(dx + 0.016, top + 0.03, dz, 0.01, 0.06, 0.13, tone);
        put(dx + 0.016, top + 0.12, dz + 0.02, 0.01, 0.05, 0.06, other);
        break;
      case "handset":
        put(dx, top, dz, 0.08, 0.02, 0.09, STEEL);
        put(dx, top + 0.02, dz, 0.016, 0.18 * s, 0.092, tone);
        put(dx + 0.007, top + 0.028, dz, 0.008, 0.18 * s - 0.016, 0.08, i % 2 ? INK : GLASS);
        break;
      case "pump":
        round(dx, top, dz, 0.038, 0.11 * s, tone);
        put(dx, top + 0.11 * s, dz, 0.02, 0.03, 0.02, metal);
        put(dx + 0.015, top + 0.11 * s + 0.028, dz, 0.06, 0.012, 0.022, metal);
        break;
      case "carton":
        put(dx, top, dz, 0.06, 0.13 * s, 0.09, tone);
        put(dx + 0.027, top + 0.035, dz, 0.01, 0.035, 0.092, other);
        break;
      case "tube":
        put(dx, top, dz, 0.034, 0.03, 0.04, INK);
        put(dx, top + 0.03, dz, 0.042, 0.1 * s, 0.056, tone);
        put(dx, top + 0.03 + 0.1 * s, dz, 0.012, 0.014, 0.064, tone, 0.85);
        break;
      case "jar":
        round(dx, top, dz, 0.046, 0.055 * s, tone);
        round(dx, top + 0.055 * s, dz, 0.048, 0.03, metal);
        break;
      case "folded": folded(dx, top, dz, tone, s); break;
      case "shoe": shoe(dx, top, dz, tone, s, 0); break;
    }
  };

  const bowl = (dx: number, top: number, dz: number, r: number, tone: string) => {
    round(dx, top, dz, r * 0.6, 0.018, tone, 0.8);
    round(dx, top + 0.018, dz, r, 0.055, tone);
  };
  const plate = (dx: number, top: number, dz: number, tone = PORCELAIN) => round(dx, top, dz, 0.145, 0.014, tone);
  /** A sample dish on the case's glass lane or riser, never over 0.145 m so that it clears the rail. */
  const dish = (kind: Dish, dx: number, top: number, dz: number, i: number, tones: Tones) => {
    const tone = pick(tones, i), s = stretch(i), topping = (k: number) => pick(NETA, i + k);
    const triple = (base: number, reach: number, w: number, h: number, d: number, color: (k: number) => string) => {
      for (const k of [0, 1, 2]) put(dx + (k === 1 ? reach * 0.5 : -reach * 0.4), top + base, dz + (k - 1) * reach, w, h, d, color(k));
    };
    switch (kind) {
      case "sushi":
        put(dx, top, dz, 0.2, 0.022, 0.42, tone);
        for (const k of [0, 1, 2, 3].slice(0, phone ? 3 : 4)) {
          put(dx, top + 0.022, dz + (k - 1.5) * 0.096, 0.13, 0.032, 0.05, RICE);
          put(dx, top + 0.054, dz + (k - 1.5) * 0.096, 0.15, 0.02 * s, 0.058, topping(k));
        }
        break;
      case "donburi":
        bowl(dx, top, dz, 0.115, tone);
        round(dx, top + 0.073, dz, 0.092, 0.014, RICE);
        triple(0.085, 0.05, 0.075, 0.024 * s, 0.045, k => k === 1 ? LEAF : topping(k));
        break;
      case "noodles":
        bowl(dx, top, dz, 0.12, tone);
        round(dx, top + 0.073, dz, 0.1, 0.006, pick(["#c4853f", "#b9482c", "#e6d6ac"], i));
        triple(0.077, 0.05, 0.06, 0.02 * s, 0.042, k => pick([LEAF, "#a86a4c", "#efc04f"], i + k));
        put(dx - 0.08, top + 0.07, dz, 0.012, 0.06, 0.07, "#26332b");
        break;
      case "soup":
        bowl(dx, top, dz, 0.095, tone);
        round(dx, top + 0.073, dz, 0.078, 0.006 * s, pick(["#d98a3c", "#b8472f", "#dfc98a", "#7d9450"], i));
        put(dx, top + 0.076, dz, 0.035, 0.01, 0.035, i % 2 ? LEAF : RICE);
        break;
      case "dumplings":
        round(dx, top, dz, 0.13, 0.05 * s, OAK);
        round(dx, top + 0.05 * s, dz, 0.108, 0.004, "#e6d5ae");
        for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) put(dx + x * 0.04, top + 0.05 * s, dz + z * 0.04, 0.056, 0.036, 0.056, "#f3e9d6");
        break;
      case "hotpot":
        round(dx, top, dz, 0.14, 0.08 * s, "#3a322e");
        round(dx, top + 0.08 * s, dz, 0.118, 0.006, pick(["#c05230", "#e2d1a4"], i));
        for (const side of [-1, 1]) put(dx, top + 0.05, dz + side * 0.135, 0.06, 0.018, 0.04, "#3a322e");
        triple(0.08 * s, 0.055, 0.06, 0.026, 0.05, k => pick([LEAF, RICE, "#d9873e"], i + k));
        break;
      case "meat":
        plate(dx, top, dz, tone);
        for (const k of [-1.5, -0.5, 0.5, 1.5]) put(dx, top + 0.014, dz + k * 0.05, 0.16, 0.028 * s, 0.036, k > 0 ? "#c9787a" : "#a8434a", 1, 0.3);
        break;
      case "grill":
        round(dx, top, dz, 0.145, 0.018, INK);
        for (const k of [-1, 0, 1]) put(dx + 0.025, top + 0.018, dz + k * 0.062, 0.12, 0.03 * s, 0.052, k ? "#7c432c" : "#95543a", 1, 0.14);
        put(dx - 0.075, top + 0.018, dz - 0.045, 0.045, 0.036, 0.055, LEAF);
        put(dx - 0.075, top + 0.018, dz + 0.045, 0.04, 0.026, 0.06, topping(1));
        break;
      case "fried":
        plate(dx, top, dz, tone);
        put(dx - 0.055, top + 0.014, dz, 0.075, 0.058, 0.14, "#c2d596");
        for (const k of [-1.5, -0.5, 0.5, 1.5]) put(dx + 0.045, top + 0.014, dz + k * 0.045, 0.1, 0.036 * s, 0.036, Math.abs(k) > 1 ? "#c98639" : "#b8702e");
        break;
      case "pasta":
        plate(dx, top, dz);
        round(dx, top + 0.014, dz, 0.082, 0.04 * s, "#e8c878");
        round(dx, top + 0.014 + 0.04 * s, dz, 0.055, 0.018, pick(["#b93f2b", "#efe4cd", "#5f8a45"], i));
        put(dx, top + 0.032 + 0.04 * s, dz, 0.03, 0.008, 0.035, i % 3 === 2 ? "#d9573f" : LEAF);
        break;
      case "pizza":
        put(dx, top, dz, 0.29, 0.012, 0.34, OAK);
        round(dx, top + 0.012, dz, 0.135, 0.018 * s, "#d39a52");
        round(dx, top + 0.012 + 0.018 * s, dz, 0.112, 0.006, i % 2 ? "#f0dc9c" : "#c5472f");
        triple(0.018 + 0.018 * s, 0.055, 0.035, 0.01, 0.035, k => k === 1 ? LEAF : topping(k));
        break;
      case "burger":
        round(dx, top, dz, 0.082, 0.026, "#c98a45");
        round(dx, top + 0.026, dz, 0.094, 0.012, LEAF);
        round(dx, top + 0.038, dz, 0.086, 0.026 * s, "#5d3423");
        put(dx, top + 0.038 + 0.026 * s, dz, 0.145, 0.007, 0.145, "#f0b440");
        round(dx, top + 0.045 + 0.026 * s, dz, 0.08, 0.042, "#d69a52");
        break;
      case "fries":
        put(dx, top, dz, 0.08, 0.085 * s, 0.12, tone);
        for (const k of [-1.5, -0.5, 0.5, 1.5]) put(dx, top + 0.05, dz + k * 0.026, 0.018, 0.075 + (k > 0 ? 0.012 : 0), 0.018, "#edc25c", 1, -k * 0.08);
        break;
      case "beer":
        round(dx, top, dz, 0.05, 0.1 * s, i % 2 ? "#d9942f" : "#7a4322");
        round(dx, top + 0.1 * s, dz, 0.053, 0.026, "#fbf5e6");
        put(dx, top + 0.025, dz + 0.062, 0.022, 0.065, 0.04, GLASS);
        break;
      case "curry":
        plate(dx, top, dz, tone);
        put(dx, top + 0.014, dz - 0.05, 0.15, 0.042 * s, 0.09, RICE);
        put(dx, top + 0.014, dz + 0.045, 0.16, 0.022, 0.095, pick(["#8a4f22", "#c8791f", "#5f7f3b"], i));
        put(dx + 0.02, top + 0.03, dz + 0.05, 0.05, 0.022, 0.04, topping(0));
        break;
      case "bread":
        put(dx, top, dz, 0.2, 0.04, 0.34, OAK, 0.8);
        for (const k of [-1, 0, 1]) put(dx, top + 0.03, dz + k * 0.1, 0.15, (0.055 + (k + 1) * 0.008) * s, 0.085, pick(["#b97434", "#d9a860", "#95562a"], i + k + 1));
        break;
      case "salad":
        bowl(dx, top, dz, 0.105, tone);
        round(dx, top + 0.073, dz, 0.085, 0.024 * s, "#8bb055");
        triple(0.09, 0.045, 0.036, 0.024, 0.036, k => topping(k * 2));
        break;
      case "pancake":
        plate(dx, top, dz, tone);
        for (const k of [0, 1, 2]) round(dx, top + 0.014 + k * 0.026 * s, dz, 0.09 - k * 0.005, 0.024 * s, k % 2 ? "#dba75a" : "#c98a43");
        put(dx, top + 0.014 + 0.078 * s, dz, 0.05, 0.022, 0.05, topping(2));
        break;
      case "parfait":
        round(dx, top, dz, 0.034, 0.04 * s, topping(0));
        round(dx, top + 0.04 * s, dz, 0.045, 0.034, "#f6eedf");
        round(dx, top + 0.034 + 0.04 * s, dz, 0.055, 0.032, topping(2));
        put(dx, top + 0.066 + 0.04 * s, dz, 0.055, 0.026, 0.055, "#fdf7ea");
        break;
      case "cake":
        plate(dx, top, dz, tone);
        for (const [k, color] of ["#e0b977", "#fbf3e2", pick(["#5a3222", "#e0b977", "#b8606f"], i)].entries()) put(dx, top + 0.014 + k * 0.024, dz, 0.1, 0.025, 0.16, color);
        put(dx, top + 0.087, dz, 0.102, 0.012 * s, 0.162, "#fbf3e2");
        put(dx, top + 0.095, dz + 0.04, 0.034, 0.03, 0.034, topping(0));
        break;
      case "tart":
        round(dx, top, dz, 0.13, 0.034 * s, "#c08540");
        round(dx, top + 0.034 * s, dz, 0.108, 0.008, "#f5e2ae");
        for (const [k, [x, z]] of ([[0, 0], [-1, -1], [1, -1], [-1, 1], [1, 1]] as const).entries()) {
          put(dx + x * 0.045, top + 0.038 * s, dz + z * 0.045, 0.046, 0.03, 0.046, i % 2 ? topping(k) : topping(0), k % 2 ? 0.9 : 1);
        }
        break;
      case "coffee":
        round(dx, top, dz, 0.085, 0.012, tone);
        round(dx, top + 0.012, dz, 0.05, 0.062 * s, tone);
        round(dx, top + 0.012 + 0.062 * s, dz, 0.042, 0.004, i % 2 ? "#5b3420" : "#c69a68");
        put(dx, top + 0.026, dz + 0.054, 0.018, 0.036, 0.034, tone, 0.88);
        break;
      case "sandwich":
        put(dx, top, dz, 0.2, 0.014, 0.34, OAK);
        for (const side of [-1, 1]) for (const [k, color] of ["#efd9ac", topping(side + 1), "#efd9ac"].entries()) {
          put(dx, top + 0.014 + k * 0.03 * s, dz + side * 0.08, 0.13, 0.031 * s, 0.11, color);
        }
        break;
      case "teishoku":
        put(dx, top, dz, 0.29, 0.012, 0.46, "#4a2a24");
        round(dx + 0.03, top + 0.012, dz - 0.15, 0.058, 0.045, tone);
        put(dx + 0.03, top + 0.052, dz - 0.15, 0.07, 0.022, 0.07, RICE);
        put(dx, top + 0.012, dz + 0.06, 0.2, 0.012, 0.24, PORCELAIN);
        for (const k of [-1, 0, 1]) put(dx, top + 0.024, dz + 0.06 + k * 0.062, 0.12, 0.034 * s, 0.052, k ? pick(["#a65f32", "#d9824c", "#7c432c"], i) : LEAF);
        break;
      case "tin":
        round(dx, top, dz, 0.062, 0.1 * s, tone);
        round(dx, top + 0.1 * s, dz, 0.064, 0.026, metal);
        put(dx + 0.046, top + 0.026, dz, 0.012, 0.045, 0.08, PORCELAIN);
        break;
      case "packet":
        put(dx, top, dz, 0.075, 0.11 * s, 0.13, tone);
        put(dx, top + 0.11 * s, dz, 0.03, 0.018, 0.132, tone, 0.8);
        put(dx + 0.035, top + 0.03, dz, 0.012, 0.05, 0.085, PORCELAIN);
        break;
      case "jar":
        round(dx, top, dz, 0.056, 0.095 * s, pick(["#a8632c", "#6d8448", "#c79a3c", "#7e3b34"], i));
        round(dx, top + 0.095 * s, dz, 0.058, 0.026, tone);
        break;
    }
  };
  return { boxes, put, goods, stretch, lamp, spread, board, rail, mannequin, folded, shoe, bag, hat, extra, bolt, bust, rings, watch, small, dish };
}
type Bench = ReturnType<typeof bench>;

/** Portal bays: the open shop between the side panels, dx −1.40…0.30, clear below the 1.99 m soffit. */
function portalLights({ put, lamp }: Bench, back: string) {
  put(-1.395, 0.3, 0, 0.02, 1.56, 3.3, back);
  lamp(-1.37, 1.88, 0, 0.03, 0.03, 3.3);
  // A lit line down each jamb marks the shop from along the aisle.
  for (const side of [-1, 1]) lamp(0.33, 0.1, side * 1.8, 0.02, 1.84, 0.014);
}

function clothes(b: Bench, kind: Clothes, layout: number, side: 1 | -1, tones: Tones, phone: boolean) {
  const { looks, cuts, extra } = CLOTHES[kind];
  const outfit = (k: number) => [pick(tones, k), pick(tones, k + 2), pick(tones, k + 1)] as const;
  const density = kind === "vintage" ? 6 : 4.6;
  portalLights(b, "#d9cfc0");
  if (layout === 0) {
    b.rail(-0.5, side * -0.78, 1.7, 1.62, cuts, tones, density);
    b.mannequin(-0.12, side * 0.72, looks[0], outfit(0));
    b.board(-1.14, 0.92, side * 0.86, 0.42, 1.55);
    b.board(-1.14, 1.42, side * 0.86, 0.42, 1.55);
    b.spread({ row: "low", dx: -1.14, top: 0.92, dz: side * 0.86, length: 1.5, count: 3 }, (x, y, z, i) => b.folded(x, y, z, pick(tones, i + 1), b.stretch(i)));
    b.spread({ row: "high", dx: -1.14, top: 1.42, dz: side * 0.86, length: 1.5, count: 3 }, (x, y, z, i) => b.extra(extra, x, y, z, i, tones));
  } else if (layout === 1) {
    b.rail(-0.98, 0, 3.1, 1.62, cuts, tones, density * 0.8);
    b.mannequin(-0.1, side * -1.08, looks[0], outfit(0));
    b.mannequin(-0.1, side * 1.08, looks[1], outfit(3));
    b.put(-0.1, 0, 0, 0.5, 0.46, 1.05, PLINTH);
    b.spread({ row: "plinth", dx: -0.1, top: 0.46, dz: 0, length: 1.02, count: 2 }, (x, y, z, i) => b.extra(extra, x, y, z, i + 1, tones));
  } else {
    b.board(-1.14, 0.86, 0, 0.42, 3.3);
    b.board(-1.14, 1.4, 0, 0.42, 3.3);
    b.spread({ row: "low", dx: -1.14, top: 0.86, dz: 0, length: 3.2, count: phone ? 4 : 5 }, (x, y, z, i) => b.folded(x, y, z, pick(tones, i), b.stretch(i)));
    b.spread({ row: "high", dx: -1.14, top: 1.4, dz: 0, length: 3.2, count: phone ? 3 : 4 }, (x, y, z, i) => b.extra(extra, x, y, z, i, tones));
    b.mannequin(-0.12, side * -0.98, looks[1], outfit(1));
    b.rail(-0.36, side * 0.72, 1.6, 1.46, cuts, tones, density);
  }
}

function kimono(b: Bench, side: 1 | -1, tones: Tones) {
  portalLights(b, "#cfc2ae");
  for (const [k, dz] of [-0.86, 0.86].entries()) {
    b.put(-0.78, 1.52, dz, 0.035, 0.035, 1.56, OAK);
    for (const end of [-1, 1]) b.put(-0.82, 0, dz + end * 0.74, 0.04, 1.56, 0.04, OAK);
    b.goods(`stand ${dz}`, () => {
      const tone = pick(tones, k * 2), band = pick(tones, k * 2 + 1);
      b.put(-0.78, 0.26, dz, 0.05, 1.26, 0.62, tone);
      for (const end of [-1, 1]) {
        b.put(-0.78, 0.82, dz + end * 0.5, 0.045, 0.7, 0.38, tone, 0.94);
        b.put(-0.748, 1.08, dz + end * 0.06, 0.014, 0.42, 0.05, PORCELAIN, 1, end * 0.2);
        b.put(-0.75, 0.86, dz + end * 0.5, 0.012, 0.12, 0.2, band);
      }
      b.put(-0.75, 0.84, dz, 0.014, 0.2, 0.62, GOLD);
      for (const [j, [z, h]] of ([[-0.18, 0.36], [0.02, 0.5], [0.2, 0.4]] as const).entries()) b.put(-0.75, h, dz + z * side, 0.012, 0.1, 0.1, j === 1 ? PORCELAIN : band, 1, 0.78);
    });
  }
  b.put(-0.06, 0, 0, 0.5, 0.44, 2.9, "#59443a");
  b.spread({ row: "plinth", dx: -0.06, top: 0.44, dz: 0, length: 2.8, count: 6 }, (x, y, z, i) => b.bolt(x, y, z, pick(tones, i), b.stretch(i)));
}

function socks(b: Bench, tones: Tones, phone: boolean) {
  portalLights(b, "#e3ddd2");
  for (const [k, top] of [0.62, 1.02, 1.42].entries()) {
    b.put(-1.34, top + 0.3, 0, 0.08, 0.02, 3.1, STEEL);
    b.spread({ row: `pegs ${k}`, dx: -1.3, top, dz: 0, length: 3.1, count: phone ? 5 : 9 }, (x, y, z, i) => {
      const s = b.stretch(i), tone = pick(tones, i + k);
      b.put(x, y + 0.07, z, 0.04, 0.22 * s, 0.09, tone);
      b.put(x, y, z + 0.035, 0.04, 0.075, 0.16, tone, 0.92);
      if (!phone) b.put(x + 0.018, y + 0.12, z, 0.01, 0.03, 0.092, pick(tones, i + k + 3));
    });
  }
  b.put(-0.3, 0, 0, 0.6, 0.62, 2.2, PLINTH);
  b.spread({ row: "plinth", dx: -0.3, top: 0.62, dz: 0, length: 2.1, count: 4 }, (x, y, z, i) => b.folded(x, y, z, pick(tones, i + 1), b.stretch(i)));
}

function smallGoods(b: Bench, kind: "shoes" | "bags" | "sundries", variant: number, tones: Tones, phone: boolean) {
  portalLights(b, "#d9cfc0");
  const piece = (x: number, y: number, z: number, i: number) => {
    const s = b.stretch(i);
    if (kind === "shoes") b.shoe(x, y, z, pick(i % 2 ? tones : LEATHER, i + variant), s, (i + variant) % 3);
    else if (kind === "bags" || i % 2 === 0) b.bag(x, y, z, pick(LEATHER, i + variant), s, (i + variant) % 4);
    else b.hat(x, y, z, pick(tones, i + variant), s);
  };
  const tops = kind === "shoes" ? [0.46, 0.94, 1.42] : [0.66, 1.26];
  for (const [k, top] of tops.entries()) {
    b.board(-1.12, top, 0, 0.46, 3.3);
    b.spread({ row: `shelf ${k}`, dx: -1.12, top, dz: 0, length: 3.2, count: kind === "shoes" ? (phone ? 2 : 4) : (phone ? 4 : 5) }, (x, y, z, i) => piece(x, y, z, i + k));
  }
  // Low plinths of two heights in front, the taller one lit under its top.
  for (const [k, [dz, h]] of ([[-0.8, 0.3], [0.8, 0.46]] as const).entries()) {
    b.put(-0.14, 0, dz, 0.56, h, 1.1, k ? PLINTH : "#b9aa95");
    b.spread({ row: `plinth ${k}`, dx: -0.14, top: h, dz, length: 1, count: phone ? 1 : 2 }, (x, y, z, i) => piece(x, y, z, i + k * 2 + 1));
  }
}

function jewels(b: Bench, variant: number, watches: boolean, phone: boolean) {
  portalLights(b, "#c9bfb4");
  b.put(-0.42, 0, 0, 0.92, 0.8, 2.9, PLINTH);
  b.put(-0.42, 0.8, 0, 0.86, 0.02, 2.84, "#57455c");
  b.lamp(0.02, 0.8, 0, 0.012, 0.012, 2.84);
  b.spread({ row: "case", dx: -0.3, top: 0.82, dz: 0, length: 2.8, count: phone ? 4 : 5 }, (x, y, z, i) => {
    const s = b.stretch(i), form = (i + variant) % 2;
    if (form) b.bust(x, y, z, pick(STONES, i + variant), s);
    else b.rings(x, y, z, i + variant, s);
  });
  b.board(-1.2, 1.3, 0, 0.3, 3.2);
  b.spread({ row: "niche", dx: -1.2, top: 1.3, dz: 0, length: 3.1, count: phone ? 4 : 7 }, (x, y, z, i) => {
    if (watches && i % 2 === 0) b.watch(x, y, z, i + variant, b.stretch(i));
    else b.bust(x, y, z, pick(STONES, i + variant + 1), b.stretch(i));
  });
}

/** Shelves against the counter's back, behind the fascia posts: dx −0.45…0.02, 0.95 m to 1.95 m. */
function counterShelves(b: Bench, family: ShelfFamily | "capsules", variant: number, tones: Tones, phone: boolean) {
  if (family === "capsules") {
    for (const [k, top] of [0.95, 1.42].entries()) {
      b.spread({ row: `machines ${k}`, dx: -0.24, top, dz: 0, length: 3.1, count: phone ? 3 : 5 }, (x, y, z, i) => {
        const tone = pick(BRIGHTS, i + k * 2);
        b.put(x, y, z, 0.32, 0.45, 0.46, tone);
        b.put(x + 0.156, y + 0.2, z, 0.012, 0.21, 0.38, "#e8eef0");
        for (const j of [0, 1, 2, 3].slice(0, phone ? 2 : 4)) b.put(x + 0.162, y + 0.215 + (j % 2) * 0.085, z + (j - 1.5) * 0.088, 0.016, 0.074, 0.074, pick(BRIGHTS, i + j + 1));
        b.put(x + 0.158, y + 0.05, z, 0.012, 0.1, 0.2, PORCELAIN);
        b.put(x + 0.17, y + 0.075, z - 0.04, 0.02, 0.045, 0.045, INK);
      });
    }
    return;
  }
  b.put(-0.44, 0.96, 0, 0.03, 0.97, 3.16, family === "character" || family === "cards" ? "#46506a" : "#d5cabb");
  b.lamp(-0.4, 1.9, 0, 0.03, 0.022, 3.1);
  const forms: readonly Small[] = SHELF_FAMILIES[family];
  const count = family === "optical" ? (phone ? 3 : 4) : phone ? 4 : family === "watches" || family === "phone" ? 7 : family === "books" || family === "cards" ? 8 : 6;
  for (const [k, top] of [0.95, 1.28, 1.6].entries()) {
    if (k) b.board(-0.27, top, 0, 0.3, 3.1);
    b.spread({ row: `shelf ${k}`, dx: -0.26, top, dz: 0, length: 3, count }, (x, y, z, i) => b.small(pick(forms, i + k + variant), x, y, z, i + k, tones));
  }
}

/** Two lit shelves on the lit back over a cosmetics case: above the glass lid (1.09 m), under the name (1.62 m). */
function cosmetics(b: Bench, category: string, variant: number, phone: boolean) {
  const forms: readonly Small[] = /フレグランス/u.test(category) ? ["pump", "carton", "vase"] :
    /スキンケア|ヘアケア|美容機器/u.test(category) ? ["pump", "jar", "tube"] : ["jar", "tube", "carton", "pump"];
  const tones = pick(COSMETIC, variant);
  for (const [k, top] of [1.16, 1.41].entries()) {
    b.board(-0.31, top, 0, 0.15, 3.3);
    b.spread({ row: `shelf ${k}`, dx: -0.31, top, dz: 0, length: 3.2, count: phone ? 5 : 9 }, (x, y, z, i) => {
      const form = pick(forms, i + k + variant);
      if (form === "vase") { b.put(x, y, z, 0.05, 0.1 * b.stretch(i), 0.09, pick(tones, i + k)); b.put(x, y + 0.1 * b.stretch(i), z, 0.03, 0.035, 0.035, GOLD); }
      else b.small(form, x, y, z, i + k, tones);
    });
  }
}

/** Sample dishes in the glass case: the lane at the glass and the riser behind (its top at `riser`), under pendants. */
function samples(b: Bench, menu: readonly Dish[], tones: Tones, riser: number, canopy: number, phone: boolean) {
  const ware = [PORCELAIN, ...tones];
  const lane = { dz: 0, length: 3.5, count: phone ? 3 : 5 };
  b.spread({ ...lane, row: "glass", dx: 0.285, top: 0.5875 }, (x, y, z, i) => b.dish(pick(menu, i), x, y, z, i, ware));
  b.spread({ ...lane, row: "riser", dx: -0.21, top: riser }, (x, y, z, i) => b.dish(pick(menu, i + 1), x, y, z, i + 2, ware));
  for (const dz of phone ? [-0.9, 0.9] : [-1.2, 0, 1.2]) {
    b.put(-0.04, 1.86, dz, 0.014, canopy - 1.86, 0.014, INK);
    b.put(-0.04, 1.77, dz, 0.2, 0.1, 0.2, pick(tones, 0));
    b.lamp(-0.04, 1.75, dz, 0.13, 0.022, 0.13);
  }
}

/** Every box for one listed bay, or null when its category supports no goods. `listing` only alternates the palettes. */
export function galleryStock(
  { category, display, listing, seed, phone, metal, riser, canopy }:
  { category: string; display: GalleryDisplay; listing: number; seed: number; phone: boolean; metal: string; riser: number; canopy: number },
): GalleryBox[] | null {
  const b = bench(phone, metal), tones = pick(WARDROBE, listing), side = seed % 2 ? 1 : -1;
  switch (display) {
    case "fashion": {
      const kind = match(FASHION, category);
      if (!kind) return null;
      if (kind === "kimono") kimono(b, side, tones);
      else if (kind === "socks") socks(b, tones, phone);
      else clothes(b, kind, seed % 3, side, kind === "sport" || kind === "swim" ? BRIGHTS : tones, phone);
      break;
    }
    case "accessories": {
      const kind = match(SMALL_GOODS, category);
      if (!kind) return null;
      if (kind === "jewel") jewels(b, listing, /プレステージ/u.test(category), phone);
      else smallGoods(b, kind, listing, tones, phone);
      break;
    }
    case "beauty": cosmetics(b, category, listing, phone); break;
    case "neutral": {
      const family = match(COUNTERS, category);
      if (!family) return null;
      const bright = family === "character" || family === "cards" || family === "phone";
      counterShelves(b, family, listing, bright ? BRIGHTS : family === "care" ? pick(COSMETIC, listing) : tones, phone);
      break;
    }
    default: samples(b, match(MENUS, category) ?? ["teishoku"], tones, riser, canopy, phone);
  }
  return b.boxes;
}

/** A free-standing rail (`rack`) or dressed figure for the room's middle aisle, in its own frame. */
export function galleryFixture(kind: "rack" | "figure", index: number, phone: boolean, metal: string): GalleryBox[] {
  const b = bench(phone, metal), tones = pick(WARDROBE, index + 1);
  if (kind === "figure") b.mannequin(0, 0, pick(["coat", "dress", "suit", "blouse"] as const, index), [pick(tones, 0), pick(tones, 2), pick(tones, 1)]);
  else {
    b.rail(0, 0, 2.44, 1.62, [0.8, 0.66, 0.98, 0.72], tones);
    for (const side of [-1, 1]) b.put(0, 0, side * 1.2, 0.62, 0.04, 0.06, metal);
  }
  return b.boxes;
}
