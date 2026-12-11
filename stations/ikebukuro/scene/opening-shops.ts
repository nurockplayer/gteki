import type { Opening, Shop } from "./kit_shops.ts";

const north = [
  ["bento", "あさひ弁当", "ASAHI BENTO", "#88382d", "deli"],
  ["sweets", "青葉もち", "AOBA MOCHI", "#4a6437", "sweets"],
  ["goods", "コマねこ堂", "KOMANEKO", "#714875", "homeware"],
  ["fashion", "パルネ服飾", "PARUNE", "#245d76", "fashion"],
  ["bakery", "トーワパン", "TOWA BREAD", "#8e4d22", "bakery"],
  ["cafe", "コトリ珈琲", "KOTORI CAFE", "#176858", "cafe"],
] as const;

const west = [
  ["pharmacy", "アオズ薬局", "AOZU DRUG", "#305c87", "pharmacy"],
  ["cosmetics", "マルク化粧品", "MARUKU", "#984e66", "department"],
  ["flowers", "日比野花房", "HIBINO BLOOM", "#427052", "homeware"],
  ["gifts", "トワギフト", "TOWA GIFTS", "#776026", "department"],
] as const;

// ENU endpoints on the north alcove's B1 wall mesh. Both runs face into the
// alcove, with 20 cm left at each end for wall returns and finish tolerances.
const walls = [
  { start: [17.441, 74.358], end: [27.565, 70.003], tenants: north },
  { start: [9.084, 68.921], end: [12.333, 76.471], tenants: west },
] as const;

const arcade = walls.flatMap(({ start, end, tenants }) => {
  const dx = end[0] - start[0], dy = end[1] - start[1];
  const length = Math.hypot(dx, dy);
  const width = (length - 0.4) / tenants.length;
  const normal_deg = (Math.atan2(dy, dx) * 180 / Math.PI + 270) % 360;
  return tenants.map(([key, ja, en, accent, display], index) => {
    const t = (0.2 + (index + 0.5) * width) / length;
    const id = `ikb-opening-${key}`;
    const opening: Opening = {
      type: "Window", opening_id: id, polygon_ids: [id],
      base_z: 27.91, height: 1.98, width,
      centre: [start[0] + dx * t, start[1] + dy * t, 27.91],
      normal_deg, nearest_edge: null, edge_distance_m: 0,
    };
    const shop: Shop = { id, kind: "placeholder", openings: [id], front: "glazing", sign: { ja, en }, accent, display };
    return { opening, shop };
  });
});

export function withOpeningArcade(previewNext: boolean, shops: readonly Shop[], openings: readonly Opening[]) {
  return previewNext
    ? { shops: [...shops, ...arcade.map(bay => bay.shop)], openings: [...openings, ...arcade.map(bay => bay.opening)] }
    : { shops, openings };
}
