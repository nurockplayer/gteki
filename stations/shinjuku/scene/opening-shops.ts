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

// West-side tenants inspire the fascias. Keep Ace North first, then Keio and Ace South.
const fascias = [
  ["onigiri", "ぼたんむすび", "BOTAN MUSUBI", "#654188", "deli", 1.8, 2.18],
  ["goods", "カプセル横丁", "CAPSULE ALLEY", "#3a6d55", "homeware", 1.65, 2.04],
  ["mart", "まちあいマート", "PORCH MART", "#24685f", "homeware", 2.15, 2.2],
  ["gifts", "都ひな鳥", "MIYAKO CHICK", "#9a3439", "sweets", 1.7, 2.1],
  ["fashion", "フロレッタ", "FLORETTA", "#803b72", "fashion", 2.05, 2.2],
  ["cosmetics", "アクアセーヌ", "AQUA SEINE", "#326444", "pharmacy", 1.75, 2.1],
  ["sweets", "赤坂柿の丘", "KAKI HILL", "#963d5b", "sweets", 1.8, 2.1],
  ["bakery", "ポルカの窯", "POLKA OVEN", "#8c4620", "bakery", 2.1, 2.2],
  ["coffee", "鍵豆珈琲", "KEYBEAN", "#2d6270", "cafe", 2, 2.04],
  ["soba", "箱庭そば茶屋", "HAKONIWA SOBA", "#a03629", "deli", 1.8, 2.18],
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

const arcadeShops: Shop[] = fascias.map(([, ja, en, accent, display], index) => ({
  id: `ph-${arcadeBays[index]!.opening_id}`,
  kind: "placeholder",
  openings: arcadeBays[index]!.polygon_ids,
  front: "open",
  sign: { ja, en },
  accent,
  display,
  accentFascia: true,
  openingWindow: true,
  // AD 2026-12-11 (#2081 c7615935951): the opening phone frame put this board over the cat's head; shift it ~0.8 m.
  ...(index === fascias.findIndex(([slug]) => slug === "sweets") ? { aBoardAlongM: arcadeBays[index]!.width * 0.3 - 0.8 } : {}),
}));

export function shinjukuShopfronts(previewNext: boolean | undefined) {
  const openings = shopBays.openings as Opening[];
  const shops = shopPlacements.shops as Shop[];
  return previewNext
    ? { openings: [...openings, ...arcadeBays], shops: [...shops, ...arcadeShops] }
    : { openings, shops };
}
