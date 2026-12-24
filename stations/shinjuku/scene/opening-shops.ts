import shopBays from "./shop_bays.json" with { type: "json" };
import shopPlacements from "./shop_placements.json" with { type: "json" };
import type { Opening, Shop } from "../../ikebukuro/scene/kit_shops.ts";
import { bayPlateLabels } from "../../shared/shuttered-bay.ts";
import { stableHypot } from "./stable-hypot.ts";

// West B1 perimeter from the CAD layout. The row stops short of the Exit 1 stair return.
const wallStart = { x: -59.63, y: 222.52 };
const wallEnd = { x: -57.21, y: 202.47 };
const wallLength = stableHypot(wallEnd.x - wallStart.x, wallEnd.y - wallStart.y);
const dx = (wallEnd.x - wallStart.x) / wallLength;
const dy = (wallEnd.y - wallStart.y) / wallLength;
const floorZ = -7.8;

// The bays of the preview row, north to south: id slug, width and height (m). No tenant at any of these bays is in
// the station's POI data, so every bay is shuttered (digital-twin standard §3, lead-decision #2255, 2026-12-16 JST):
// no name, display or lit interior, only the shared shutter and its bay number plate.
const bays = [
  ["onigiri", 1.8, 2.18],
  ["goods", 1.65, 2.04],
  ["mart", 2.15, 2.2],
  ["gifts", 1.7, 2.1],
  ["fashion", 2.05, 2.2],
  ["cosmetics", 1.75, 2.1],
  ["sweets", 1.8, 2.1],
  ["bakery", 2.1, 2.2],
  ["coffee", 2, 2.04],
  ["soba", 1.8, 2.18],
] as const;
/** The B1 wall's ivory, which the shutters take. */
const B1_WALL = "#d9d4c6";

let bayStart = 0.75;
const arcadeBays: Opening[] = bays.map(([slug, width, height]) => {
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

const plates = bayPlateLabels(arcadeBays.length);
const arcadeShops: Shop[] = arcadeBays.map((bay, index) => ({
  id: `ph-${bay.opening_id}`,
  kind: "placeholder",
  openings: bay.polygon_ids,
  front: "open",
  sign: { ja: "", en: "" },
  accent: B1_WALL,
  display: "none",
  shutter: { plate: plates[index]!, wall: B1_WALL },
}));

export function shinjukuShopfronts(previewNext: boolean | undefined) {
  const openings = shopBays.openings as Opening[];
  const shops = shopPlacements.shops as Shop[];
  return previewNext
    ? { openings: [...openings, ...arcadeBays], shops: [...shops, ...arcadeShops] }
    : { openings, shops };
}
