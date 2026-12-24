import { describe, expect, it } from "vitest";
import { Vector2 } from "three";
import { shopPieces, shopSigns, type Opening } from "../../ikebukuro/scene/kit_shops.ts";
import { loadShinjukuBundle } from "../data/bundle.ts";
import plan from "../data/plan.json";
import { buildLayout, type Plan } from "../scene/layout.ts";
import { shinjukuShopfronts } from "../scene/opening-shops.ts";
import kit from "../scene/shop_kit.json";
import legacyBays from "../scene/shop_bays.json";
import legacyPlacements from "../scene/shop_placements.json";

const { bundle } = loadShinjukuBundle();
const layout = buildLayout(bundle, plan as Plan);
const b1 = layout.levels.find((level) => level.floorId === "toei-nwd-m1")!;

function bayLine(bay: Opening) {
  const angle = bay.normal_deg * Math.PI / 180;
  const normal = new Vector2(Math.cos(angle), Math.sin(angle));
  const half = new Vector2(-normal.y, normal.x).multiplyScalar(bay.width / 2);
  const centre = new Vector2(bay.centre[0], bay.centre[1]);
  return { a: centre.clone().sub(half), b: centre.clone().add(half), normal };
}

function pointDistance(p: Vector2, a: Vector2, b: Vector2) {
  const delta = b.clone().sub(a);
  const t = delta.lengthSq() ? p.clone().sub(a).dot(delta) / delta.lengthSq() : 0;
  return p.distanceTo(a.clone().addScaledVector(delta, Math.max(0, Math.min(1, t))));
}

function segmentDistance(a: Vector2, b: Vector2, c: Vector2, d: Vector2) {
  const ab = b.clone().sub(a), cd = d.clone().sub(c), ac = c.clone().sub(a);
  const cross = ab.cross(cd);
  if (cross) {
    const t = ac.cross(cd) / cross, u = ac.cross(ab) / cross;
    if (t >= 0 && t <= 1 && u >= 0 && u <= 1) return 0;
  }
  return Math.min(pointDistance(a, c, d), pointDistance(b, c, d),
    pointDistance(c, a, b), pointDistance(d, a, b));
}

describe("Shinjuku B1 opening shops", () => {
  it("shutters 10 to 12 distinct preview bays in next mode: no sign or display, one numbered plate each", () => {
    const { openings, shops } = shinjukuShopfronts(true);
    expect(openings.length).toBeGreaterThanOrEqual(10);
    expect(openings.length).toBeLessThanOrEqual(12);
    expect(new Set(openings.map((bay) => bay.opening_id)).size).toBe(openings.length);
    expect(new Set(shops.map((shop) => shop.id)).size).toBe(openings.length);
    expect(shops.flatMap((shop) => shop.openings).sort()).toEqual(openings.map((bay) => bay.opening_id).sort());
    const preview = shops.slice(legacyPlacements.shops.length);
    expect(preview.map((shop) => shop.shutter?.plate)).toEqual(preview.map((_, i) => String(i + 1).padStart(2, "0")));
    expect(preview.every((shop) => shop.kind === "placeholder" && shop.display === "none" && !shop.openingWindow)).toBe(true);
    expect(shopSigns(preview, openings, shopPieces(kit))).toEqual([]);
  });

  it("names no preview bay unless a verified station POI is the tenant at that bay", () => {
    // 2026-12-16 JST (lead-decision #2255): the row's invented fascia names must not come back.
    const removed = ["ぼたんむすび", "カプセル横丁", "まちあいマート", "都ひな鳥", "フロレッタ", "アクアセーヌ", "赤坂柿の丘", "ポルカの窯", "鍵豆珈琲", "箱庭そば茶屋",
      "BOTAN MUSUBI", "CAPSULE ALLEY", "PORCH MART", "MIYAKO CHICK", "FLORETTA", "AQUA SEINE", "KAKI HILL", "POLKA OVEN", "KEYBEAN", "HAKONIWA SOBA"];
    const verified = new Map(bundle.pois.filter((poi) => !/UNVERIFIED/i.test(poi.evidence.method)).map((poi) => [poi.id, poi]));
    const { shops } = shinjukuShopfronts(true);
    const preview = shops.slice(legacyPlacements.shops.length);
    expect(JSON.stringify(preview)).not.toMatch(new RegExp(removed.join("|")));
    for (const shop of preview) {
      if (!shop.sign.ja && !shop.sign.en) continue;
      expect(shop.kind, shop.id).toBe("real");
      expect(verified.has(shop.poiId ?? ""), shop.id).toBe(true);
    }
  });

  it("varies the preview bay dimensions and shutters every preview bay", () => {
    const { openings, shops } = shinjukuShopfronts(true);
    const bays = openings.slice(legacyBays.openings.length);
    expect(new Set(bays.map((bay) => bay.width)).size).toBeGreaterThanOrEqual(3);
    expect(new Set(bays.map((bay) => bay.height)).size).toBeGreaterThanOrEqual(3);
    expect(shops.slice(legacyPlacements.shops.length).every((shop) => shop.shutter)).toBe(true);
  });

  it("fits the B1 perimeter and clears other bays, walk edges and tactile paving", () => {
    const { openings } = shinjukuShopfronts(true);
    const isB1 = new Set(bundle.nodes.filter((node) => node.floorId === b1.floorId).map((node) => node.id));
    const walk = bundle.edges.filter((edge) => edge.mode === "walk" && (isB1.has(edge.from) || isB1.has(edge.to)))
      .map((edge) => ({ points: edge.geometry ?? [], clearance: 2.5 }));
    const tactile = layout.tactile.filter(({ pts }) => pts.some((p) => p.z === b1.z))
      .map(({ pts }) => ({ points: pts, clearance: 2.65 }));
    const bays = openings.filter((bay) => bay.opening_id !== "sjk-bay-1");
    expect(bays.length).toBeGreaterThan(0);
    for (const [index, bay] of bays.entries()) {
      const { a, b, normal } = bayLine(bay);
      expect(bay.base_z, bay.opening_id).toBe(b1.z);
      expect(bay.centre[2], bay.opening_id).toBe(b1.z);
      expect(b1.walls.some((wall) => {
        if (wall.kind !== "wall" || wall.zMin !== b1.z) return false;
        const start = new Vector2(wall.a.x, wall.a.y), end = new Vector2(wall.b.x, wall.b.y);
        const tangent = end.clone().sub(start).normalize();
        const inward = new Vector2(-tangent.y, tangent.x).multiplyScalar(wall.side);
        return inward.dot(normal) > 0.9999 && pointDistance(a, start, end) < 0.01 && pointDistance(b, start, end) < 0.01;
      }), bay.opening_id).toBe(true);
      for (const other of [...bays.slice(index + 1), ...legacyBays.openings as Opening[]]) {
        const line = bayLine(other);
        expect(segmentDistance(a, b, line.a, line.b), `${bay.opening_id} / ${other.opening_id}`).toBeGreaterThan(0.01);
      }
      // Allow 1 m ahead of the wall for the kit's small A-boards.
      for (const { points, clearance } of [...walk, ...tactile]) {
        for (let i = 1; i < points.length; i++) {
          const c = points[i - 1]!, d = points[i]!;
          expect(segmentDistance(a, b, new Vector2(c.x, c.y), new Vector2(d.x, d.y)), bay.opening_id).toBeGreaterThanOrEqual(clearance);
        }
      }
    }
  });

  it("uses the original single bookshop with the flag absent or off", () => {
    for (const flag of [undefined, false]) {
      expect(shinjukuShopfronts(flag)).toEqual({ openings: legacyBays.openings, shops: legacyPlacements.shops });
      expect(shinjukuShopfronts(flag).shops).toHaveLength(1);
    }
  });
});
