// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
/**
 * 2026-12-17 JST. Small depachika case contents for frontage-display.ts's dressed cases without a palette (today
 * only Seibu Ikebukuro B1; the builder is shared by both stations). The case's two rows of plain goods blocks become
 * a depth stack: low trays at the glass, a liner on the riser behind with taller pieces in one or two lanes, and
 * tops that step in once (a subtle chamfer) or twice (a soft dome). The family comes only from the listing's own
 * directory category, token by token: one specific family, else one neutral wrapped assortment for generic or mixed
 * food; an unknown or non-food token returns null and the builder keeps its legacy blocks. No text, brand, product,
 * price or shop. Per case it spends no more instances than the legacy rows: 8 on the phone tier, 28 otherwise.
 */
export type CaseFood = "pastry" | "wagashi" | "bakery" | "savoury" | "assortment";
/** One piece in buildFrontageDisplay's case frame: dx toward the glass (before facing), dy its centre above the floor, dz along the case; w along x, d along z. */
export type FoodBox = { lane: "tray" | "front" | "back"; dx: number; dy: number; dz: number; w: number; h: number; d: number; color: string };

const SPECIFIC: readonly (readonly [CaseFood, RegExp])[] = [
  ["pastry", /^(洋菓子|ケーキ|フレッシュケーキ|チョコレート|fresh cakes?|cakes?|chocolates?|pastry|patisserie)$/iu],
  ["wagashi", /^(和菓子|japanese sweets|wagashi)$/iu],
  ["bakery", /^(パン|ベーカリー|bakery|bread)$/iu],
  ["savoury", /^(惣菜|弁当|デリ|deli|delicatessen|bento|savou?ry|savou?ries)$/iu],
];
const GENERIC = /^(food|foods|食品|菓子|スイーツ|sweets|グルメ＆スイーツ|gourmet ?[&＆] ?sweets)$/iu;

/** The case family a listing's directory category supports, or null (keep the legacy blocks). */
export function caseFood(category: string | null | undefined): CaseFood | null {
  const parts = (category ?? "").split(/\s*[／/、,，]\s*/u).map(part => part.trim()).filter(Boolean);
  const kinds = new Set<CaseFood>();
  for (const part of parts) {
    const hit = SPECIFIC.find(([, test]) => test.test(part));
    if (hit) kinds.add(hit[0]);
    else if (!GENERIC.test(part)) return null;
  }
  return kinds.size === 1 ? [...kinds][0]! : parts.length ? "assortment" : null;
}

/** Stable by the sourced listing name, independent of roster position. */
export function foodSeed(name: string) {
  let hash = 0;
  for (const letter of name) hash = (Math.imul(hash, 31) + letter.codePointAt(0)!) >>> 0;
  return hash;
}

/** Tier: [d along the case, w toward the glass, h]; tier 0 stands on the tray, each later one on the last. */
type Tier = readonly [d: number, w: number, h: number];
type Lane = readonly [count: number, tiers: readonly Tier[]];
// LACQUER and CHAMPAGNE are astraDepato.ts finish codes (lacquer sheen, brushed metal); without the skin they are flat paint.
const LACQUER = "#3a261c", CHAMPAGNE = "#b39b76";
const SPECS: Record<CaseFood, { trays: readonly [string, string]; front: Lane; back: Lane; body: readonly string[]; cap: readonly string[] }> = {
  // Flat wrapped packs on lacquer at the glass; lidded boxes (an inset lid) on warm paper behind.
  assortment: { trays: [LACQUER, "#c9b48e"], front: [8, [[0.15, 0.19, 0.045]]], back: [8, [[0.19, 0.15, 0.07], [0.165, 0.125, 0.016]]],
    body: ["#7d5a4f", "#5d6b5a", "#4f5a6e", "#a88a63", "#6e5566", "#9b8f78"], cap: ["#e8dcc4", "#d7c7a8", "#c3ae8a"] },
  // Small pieces on a metal tray; whole cakes behind with a cream shoulder and a glazed top.
  pastry: { trays: [CHAMPAGNE, "#efe8da"], front: [12, [[0.085, 0.085, 0.045]]], back: [4, [[0.21, 0.2, 0.05], [0.18, 0.17, 0.022], [0.12, 0.11, 0.012]]],
    body: ["#e6d3b1", "#5e3728", "#d8b896", "#c9a06a"], cap: ["#f2ebde", "#43261b", "#8e3b46", "#b98a4c"] },
  // Domed mounds on lacquer; long bars behind on light timber.
  wagashi: { trays: [LACQUER, "#b49b73"], front: [6, [[0.09, 0.09, 0.028], [0.065, 0.065, 0.016]]], back: [4, [[0.22, 0.12, 0.05], [0.19, 0.095, 0.014], [0.12, 0.06, 0.01]]],
    body: ["#ece3d1", "#7d8a55", "#5b3332", "#d6b2ab", "#b88a4a"], cap: ["#f4efe4", "#93a06a", "#6c3d3a", "#e3c4bd"] },
  // Loaves with a crown at the glass, rolls behind, on timber.
  bakery: { trays: ["#8a6a45", "#76593a"], front: [4, [[0.3, 0.15, 0.055], [0.26, 0.11, 0.024]]], back: [8, [[0.13, 0.13, 0.05], [0.1, 0.1, 0.02]]],
    body: ["#b5793d", "#9a5f2e", "#c89254", "#d8b07a"], cap: ["#8c5226", "#a86a34", "#c18545", "#e2c18f"] },
  // Open portions on a dark tray; lidded containers (a pale clear lid) behind.
  savoury: { trays: ["#1f1d1c", "#6d6a64"], front: [8, [[0.16, 0.18, 0.032]]], back: [8, [[0.19, 0.15, 0.052], [0.175, 0.135, 0.01]]],
    body: ["#c98f4f", "#7f8f4e", "#b5553a", "#e2d3b0", "#8b5a3a"], cap: ["#dfe3df", "#d5dbd8", "#e6e2d8"] },
};

const mix = (a: string, b: string, t: number) => "#" + [1, 3, 5].map(i => {
  const v = Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - t) + parseInt(b.slice(i, i + 2), 16) * t);
  return v.toString(16).padStart(2, "0");
}).join("");

/**
 * The case contents for one listing: lanes [x, shelf y, tray depth, tray thickness] at the glass (on the case base)
 * and on the riser (frontage-display.ts: base top 0.57 m, riser top 0.71 m, back board at x −0.48, glass at 0.52).
 */
export function caseFoodBoxes(food: CaseFood, seed: number, caseSpan: number, phone: boolean): FoodBox[] {
  const { trays, front, back, body, cap } = SPECS[food];
  const variant = seed % 3, half = caseSpan / 2 - 0.1, out: FoodBox[] = [];
  const pieces = phone ? 1 : 2, gap = phone ? 0 : 0.12, length = (2 * half - gap) / pieces;
  const lanes = [["front", 0.285, 0.57, 0.32, 0.014, front], ["back", -0.21, 0.71, 0.42, 0.01, back]] as const;
  lanes.forEach(([lane, x, y, depth, thick, [n, tiers]], li) => {
    const stack: readonly Tier[] = phone ? [[tiers[0]![0], tiers[0]![1], tiers.reduce((sum, t) => sum + t[2], 0)]] : tiers;
    const per = (phone ? 3 : n) / pieces;
    for (let t = 0; t < pieces; t++) {
      const centre = pieces === 1 ? 0 : (t ? 1 : -1) * (length + gap) / 2;
      out.push({ lane: "tray", dx: x, dy: y + thick / 2, dz: centre, w: depth, h: thick, d: length, color: trays[li]! });
      for (let j = 0; j < per; j++) {
        const k = t * per + j, step = (k + variant) % 3, alt = (k + variant) % 2;
        // Variants: an even row; the riser in two depths; the glass lane staggered as well.
        const dx = x + (variant && li ? (alt ? 0.08 : -0.08) : variant === 2 ? (alt ? 0.035 : -0.035) : 0);
        const dz = centre + (j - (per - 1) / 2) * length / per;
        const rise = 1 + 0.1 * (step - 1), narrow = alt ? 0.86 : 1;
        const base = body[(k * 2 + seed) % body.length]!, top = cap[(k + seed) % cap.length]!;
        let at = y + thick;
        stack.forEach(([d, w, h], i) => {
          const color = i === 0 ? base : i < stack.length - 1 ? mix(base, top, 0.5) : top;
          out.push({ lane, dx, dy: at + h * rise / 2, dz, w, h: h * rise, d: d * narrow, color });
          at += h * rise;
        });
      }
    }
  });
  return out;
}
