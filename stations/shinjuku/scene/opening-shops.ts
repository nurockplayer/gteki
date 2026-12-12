import shopBays from "./shop_bays.json" with { type: "json" };
import shopPlacements from "./shop_placements.json" with { type: "json" };
import type { Opening, Shop } from "../../ikebukuro/scene/kit_shops.ts";
import { stableHypot } from "./stable-hypot.ts";

// West B1 perimeter from the CAD layout. The row stops short of the Exit 1 stair return.
const wallStart = { x: -59.63, y: 222.52 };
const wallEnd = { x: -57.21, y: 202.47 };
const wallLength = stableHypot(wallEnd.x - wallStart.x, wallEnd.y - wallStart.y);
const dx = (wallEnd.x - wallStart.x) / wallLength;
const dy = (wallEnd.y - wallStart.y) / wallLength;
const floorZ = -7.8;

// Keio Mall B1 shops in modeled north-to-south order. See the opening-row merchant receipt for the source ordinals.
const fascias = [
  ["cafe", "カフェルノアーレ", "CAFE RENOIRE", "#654188", "cafe", 1.8, 2.18, { ja: "珈琲", en: "COFFEE" }],
  ["tsukemen", "つけめんテズ", "TSUKEMEN TEZU", "#3a6d55", "deli", 1.65, 2.04, { ja: "つけ麺", en: "TSUKEMEN" }],
  ["sushi", "立食い寿司みさと", "STANDING SUSHI MISATO", "#24685f", "deli", 2.15, 2.2, { ja: "寿司", en: "SUSHI" }],
  ["ramen", "どうとんぼり神倉", "DOTONBORI KAMIKURA", "#9a3439", "deli", 1.7, 2.1, { ja: "ラーメン", en: "RAMEN" }],
  ["fashion", "ロペピクニッコ", "ROPE PICNICCO", "#803b72", "fashion", 2.05, 2.2],
  ["pharmacy", "サンドラッコ", "SUNDRACCO", "#326444", "pharmacy", 1.75, 2.1],
  ["curry", "カレーハウス11イマセ", "CURRY HOUSE 11 IMASE", "#963d5b", "deli", 1.8, 2.1, { ja: "カレー", en: "CURRY" }],
  ["congee", "かゆさんてん", "KAYU SANTEN", "#8c4620", "deli", 2.1, 2.2, { ja: "お粥", en: "CONGEE" }],
  ["resale", "大黒堂", "DAIKOKUDO", "#2d6270", "homeware", 2, 2.04],
  ["jewelry", "ジュエリーツツメ", "JEWELRY TSUTSUME", "#a03629", "homeware", 1.8, 2.18],
] as const;

let bayStart = 0.75;
const arcadeBays: Opening[] = fascias.map(([slug, , , , , width, height]) => {
  const along = bayStart + width / 2;
  bayStart += width + 0.04;
  const id = `sjk-b1-${slug}`;
  return {
    type: "Door",
    opening_id: id,
    polygon_ids: [id],
    base_z: floorZ,
    height,
    width,
    centre: [wallStart.x + along * dx, wallStart.y + along * dy, floorZ],
    normal_deg: Math.atan2(dx, -dy) * 180 / Math.PI,
    nearest_edge: null,
    edge_distance_m: 0,
  };
});

const arcadeShops: Shop[] = fascias.map(([slug, ja, en, accent, display, , , goods], index) => ({
  id: `ph-${arcadeBays[index]!.opening_id}`,
  kind: "placeholder",
  openings: arcadeBays[index]!.polygon_ids,
  front: "open",
  sign: { ja, en },
  accent,
  display,
  accentFascia: true,
  openingWindow: true,
  goods,
  // AD 2026-12-11 (#2081 c7615935951): the opening phone frame put this board over the cat's head; shift it ~0.8 m.
  ...(slug === "curry" ? { stackedFascia: true, aBoardAlongM: arcadeBays[index]!.width * 0.3 - 0.8 } : {}),
}));

export function shinjukuShopfronts(previewNext: boolean | undefined) {
  const openings = shopBays.openings as Opening[];
  const shops = shopPlacements.shops as Shop[];
  return previewNext
    ? { openings: [...openings, ...arcadeBays], shops: [...shops, ...arcadeShops] }
    : { openings, shops };
}
