import { describe, expect, it } from "vitest";
import { Vector2 } from "three";
import { createSearchIndex, searchKey } from "@gteki/search";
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
  it("loads 10 to 12 distinct placeholder bays with bilingual fascia signs in next mode", () => {
    const { openings, shops } = shinjukuShopfronts(true);
    expect(openings.length).toBeGreaterThanOrEqual(10);
    expect(openings.length).toBeLessThanOrEqual(12);
    expect(new Set(openings.map((bay) => bay.opening_id)).size).toBe(openings.length);
    expect(new Set(shops.map((shop) => shop.id)).size).toBe(openings.length);
    expect(shops.every((shop) => shop.kind === "placeholder" && /\p{Script=Katakana}|\p{Script=Han}|\p{Script=Hiragana}/u.test(shop.sign.ja) && /[A-Z]/.test(shop.sign.en))).toBe(true);
    const signs = shopSigns(shops, openings, shopPieces(kit));
    expect(new Set(signs.map((sign) => sign.en)).size).toBe(openings.length);
    expect(shops.flatMap((shop) => shop.openings).sort()).toEqual(openings.map((bay) => bay.opening_id).sort());
  });

  it("keeps the new fascia names out of station POIs and search", () => {
    const { search } = createSearchIndex(bundle);
    const poiNames = bundle.pois.flatMap((poi) => [...poi.names, ...(poi.aliases ?? [])]).map(({ text }) => searchKey(text));
    const { shops } = shinjukuShopfronts(true);
    for (const { sign } of shops.slice(legacyPlacements.shops.length)) {
      for (const name of [sign.ja, sign.en]) {
        const key = searchKey(name);
        expect(poiNames, name).not.toContain(key);
        expect(search(name).map(({ matched }) => searchKey(matched)).filter((text) => text.includes(key)), name).toEqual([]);
      }
    }
  });

  it("varies the preview bay dimensions and dresses the fictional window displays", () => {
    const { openings, shops } = shinjukuShopfronts(true);
    const bays = openings.slice(legacyBays.openings.length);
    expect(new Set(bays.map((bay) => bay.width)).size).toBeGreaterThanOrEqual(3);
    expect(new Set(bays.map((bay) => bay.height)).size).toBeGreaterThanOrEqual(3);
    expect(shops.slice(legacyPlacements.shops.length).every((shop) => shop.openingWindow)).toBe(true);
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
