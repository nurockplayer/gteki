import shopBays from "./shop_bays.json" with { type: "json" };
import shopPlacements from "./shop_placements.json" with { type: "json" };
import type { Opening, Shop } from "../../ikebukuro/scene/kit_shops.ts";

// West B1 perimeter from the CAD layout. The row stops short of the Exit 1 stair return.
const wallStart = { x: -59.63, y: 222.52 };
const wallEnd = { x: -57.21, y: 202.47 };
const wallLength = Math.hypot(wallEnd.x - wallStart.x, wallEnd.y - wallStart.y);
const dx = (wallEnd.x - wallStart.x) / wallLength;
const dy = (wallEnd.y - wallStart.y) / wallLength;
const floorZ = -7.8;
const width = 1.88;

// West-side tenants inspire the fascias. Keep Ace North first, then Keio and Ace South.
const fascias = [
  ["onigiri", "ぼたんむすび", "BOTAN MUSUBI", "#654188", "deli"],
  ["goods", "カプセル横丁", "CAPSULE ALLEY", "#3a6d55", "homeware"],
  ["mart", "まちあいマート", "PORCH MART", "#24685f", "homeware"],
  ["gifts", "都ひな鳥", "MIYAKO CHICK", "#9a3439", "homeware"],
  ["fashion", "フロレッタ", "FLORETTA", "#803b72", "fashion"],
  ["cosmetics", "アクアセーヌ", "AQUA SEINE", "#326444", "pharmacy"],
  ["sweets", "赤坂柿の丘", "KAKI HILL", "#963d5b", "sweets"],
  ["bakery", "ポルカの窯", "POLKA OVEN", "#8c4620", "bakery"],
  ["coffee", "鍵豆珈琲", "KEYBEAN", "#2d6270", "cafe"],
  ["soba", "箱庭そば茶屋", "HAKONIWA SOBA", "#a03629", "deli"],
] as const;

const arcadeBays: Opening[] = fascias.map(([slug], index) => {
  const along = 0.75 + width / 2 + index * (width + 0.04);
  const id = `sjk-b1-${slug}`;
  return {
    type: "Door",
    opening_id: id,
    polygon_ids: [id],
    base_z: floorZ,
    height: 2.2,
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
}));

export function shinjukuShopfronts(previewNext: boolean | undefined) {
  const openings = shopBays.openings as Opening[];
  const shops = shopPlacements.shops as Shop[];
  return previewNext
    ? { openings: [...openings, ...arcadeBays], shops: [...shops, ...arcadeShops] }
    : { openings, shops };
}
