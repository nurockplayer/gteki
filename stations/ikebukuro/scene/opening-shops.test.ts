import { describe, expect, it } from "vitest";
import { withOpeningArcade } from "./opening-shops.ts";
import { type Opening, type Shop } from "./kit_shops.ts";
import graph from "../gteki/graph.json";
import shopOpenings from "./shop_openings.json";
import shopPlacements from "./shop_placements.json";

const shops = shopPlacements.shops as Shop[];
const openings = shopOpenings.openings as Opening[];
const inputs = (query: string) => withOpeningArcade(new URLSearchParams(query).get("next") === "1", shops, openings);

describe("Ikebukuro opening arcade", () => {
  it("adds 10–12 distinct bays with bilingual fictional shop names in the preview", () => {
    const preview = inputs("?next=1");
    const added = preview.shops.slice(shops.length);
    const bays = preview.openings.slice(openings.length);
    expect(added.length).toBeGreaterThanOrEqual(10);
    expect(added.length).toBeLessThanOrEqual(12);
    expect(bays).toHaveLength(added.length);
    expect(new Set(preview.shops.map(shop => shop.id)).size).toBe(preview.shops.length);
    expect(new Set(bays.map(bay => bay.opening_id)).size).toBe(bays.length);
    expect(bays.some(bay => openings.some(existing => existing.opening_id === bay.opening_id))).toBe(false);
    expect(added.map(shop => shop.openings)).toEqual(bays.map(bay => bay.polygon_ids));
    for (const shop of added) {
      expect(shop.kind).toBe("placeholder");
      expect(shop.sign.ja).toMatch(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u);
      expect(shop.sign.en).toMatch(/[A-Z]/);
    }
  });

  it("anchors each bay at B1, facing into clear concourse space", () => {
    const bays = inputs("?next=1").openings.slice(openings.length);
    expect(bays).toHaveLength(10);
    for (const bay of bays) {
      const [x, y, z] = bay.centre;
      const angle = bay.normal_deg * Math.PI / 180;
      const nx = Math.cos(angle), ny = Math.sin(angle);
      expect(bay.base_z).toBe(27.91);
      expect(z).toBe(bay.base_z);
      expect(bay.normal_deg).toBeGreaterThanOrEqual(0);
      expect(bay.normal_deg).toBeLessThan(360);
      expect(nx * (20 - x) + ny * (66 - y)).toBeGreaterThan(0);

      // Enclose the entire bay, including the front and glass sign offset.
      const radius = Math.hypot(bay.width / 2, 0.16);
      for (const existing of openings) {
        if (existing.base_z > z + 2.59 || existing.base_z + existing.height < z) continue;
        expect(Math.hypot(x - existing.centre[0], y - existing.centre[1]))
          .toBeGreaterThan(radius + existing.width / 2);
      }
      for (const edge of graph.edges) {
        for (let i = 1; i < edge.geometry.length; i++) {
          const a = edge.geometry[i - 1]!, b = edge.geometry[i]!;
          if (a.z === null || b.z === null || Math.min(a.z, b.z) > z + 2.59 || Math.max(a.z, b.z) < z - 0.1) continue;
          const dx = b.x - a.x, dy = b.y - a.y;
          const t = dx || dy ? Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / (dx * dx + dy * dy))) : 0;
          expect(Math.hypot(x - a.x - t * dx, y - a.y - t * dy) - radius).toBeGreaterThanOrEqual(1.5);
        }
      }
    }
  });

  it("keeps the authored shop inputs intact with the preview off", () => {
    const legacy = inputs("");
    expect(legacy.shops).toBe(shops);
    expect(legacy.openings).toBe(openings);
  });
});
