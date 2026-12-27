import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { parseStationFiles, validateBundle, type StationBundle } from "@gteki/schema";
import { createSearchIndex } from "../../../packages/search/src/index.ts";
import directory from "../data/directory.json" with { type: "json" };
import { tokyoAtlasLayouts, tokyoLayouts, trade } from "../scene/depato.ts";

const read = (f: string): unknown => JSON.parse(fs.readFileSync(new URL(`../gteki/${f}`, import.meta.url), "utf8"));
const load = (): StationBundle => {
  const parsed = parseStationFiles(read("station.json"), read("graph.json"), read("pois.json"), read("tenants.json"));
  if (!parsed.ok || !parsed.bundle) throw new Error(JSON.stringify(parsed).slice(0, 400));
  return parsed.bundle;
};
const bundle = load();

describe("Tokyo Station data", () => {
  it("has no validation errors", () => {
    expect(validateBundle(bundle).filter(i => i.level === "error")).toEqual([]);
  });

  it("lists every row of the committed shop table, each on a store that exists", () => {
    const rows = directory.stores.flatMap(s => s.floors.flatMap(f => f.tenants));
    expect(bundle.tenants).toHaveLength(rows.length);
    const ids = new Set(bundle.pois.map(p => p.id));
    expect(bundle.tenants!.filter(t => !ids.has(t.poiId))).toEqual([]);
  });

  // docs/map/data-rights.md: these operators' lists are private-only, so no public file may name them as a source.
  it("carries nothing sourced from GRANSTA or Yaechika", () => {
    const publicFiles = ["gteki/station.json", "gteki/pois.json", "gteki/tenants.json", "data/shops.tsv", "data/directory.json"];
    for (const f of publicFiles) expect(fs.readFileSync(new URL(`../${f}`, import.meta.url), "utf8"), f).not.toMatch(/gransta\.|tokyoinfo\.com|yaechika\.com|p:tokyo:|\[tier P\]/iu);
  });

  it("distinguishes Marunouchi exits from ticket gates in Traditional Chinese", () => {
    const index = createSearchIndex(bundle);
    const ids = (query: string) => index.search(query).map(hit => hit.poi.id);
    for (const [id, name] of Object.entries({ north: "丸之內北口", central: "丸之內中央口", south: "丸之內南口" })) {
      const gate = `gate-marunouchi-${id}`;
      expect(ids(name)).toEqual([`exit-marunouchi-${id}`, gate]);
      expect(ids(`${name}改札`)).toEqual([gate]);
      expect(ids(`${name}剪票口`)).toEqual([gate]);
    }
  });

  it("finds a shop by name and answers with its building and floor", () => {
    const store = directory.stores.find(s => s.id === "daimaru-tokyo")!, floor = store.floors.find(f => f.level === "8F")!, shop = floor.tenants[0]!;
    const hit = createSearchIndex(bundle).search(shop.ja).find(h => h.poi.id === store.poiId);
    expect(hit?.tenant).toMatchObject({ name: shop.ja, floorLabel: "8F" });
  });
});

describe("Tokyo store plans", () => {
  it("plans every building that has a PLATEAU outline, floor by floor", () => {
    expect(tokyoLayouts.map(l => l.input.store.id).sort()).toEqual(directory.stores.map(s => s.id).filter(id => id !== "nijubashi-square").sort());
    const nodes = new Set(bundle.nodes.map(n => n.id)), pois = new Set(bundle.pois.map(p => p.id));
    for (const l of tokyoLayouts) {
      expect(pois.has(l.input.poiId), l.input.store.id).toBe(true);
      expect(l.input.entrances.filter(e => !nodes.has(e.outsideNode)), l.input.store.id).toEqual([]);
      const heights = l.floors.map(f => l.height(f.level));
      heights.slice(1).forEach((h, i) => expect(h - heights[i]!, `${l.input.store.id} ${l.floors[i]!.level}`).toBeCloseTo(4.5));
    }
  });

  it("has a counter for every listed shop and keeps the escalators inside the outline", () => {
    for (const l of tokyoLayouts) {
      for (const f of l.floors) expect(l.plate(f.level).counters.length, `${l.input.store.id} ${f.level}`).toBeGreaterThanOrEqual(f.tenants.length);
      for (const dx of [-2.1, 2.1]) for (const z of [l.stair.from, l.stair.to]) expect(l.contains([l.stair.x + dx, z]), l.input.store.id).toBe(true);
    }
  });

  it("draws each atlas floor at its building, not at the station origin", () => {
    for (const l of tokyoAtlasLayouts) {
      const ring = l.plate().footprint, poi = bundle.pois.find(p => p.id === l.input.poiId)!.displayPosition!;
const xs = ring.map(p => p[0]), ns = ring.map(p => -p[1]), near = (v: number, side: number[]) => v > Math.min(...side) - 5 && v < Math.max(...side) + 5;
      expect(near(poi.x, xs) && near(poi.y, ns), l.input.store.id).toBe(true);
      const centre = [0, 1].map(i => ring.reduce((sum, p) => sum + p[i]!, 0) / ring.length);
      expect(Math.hypot(centre[0]!, centre[1]!), l.input.store.id).toBeGreaterThan(40);
    }
  });

  it("gives each trade its own kind of goods", () => {
    expect(["洋菓子", "ラーメン", "婦人靴", "メンズファッション", "レディスコスメ"].map(trade)).toEqual(
      ["洋菓子／食品", "ラーメン／レストラン", "婦人靴／ファッション雑貨", "メンズファッション／ファッション", "レディスコスメ／コスメ＆ビューティー"]);
    expect(trade("ATM")).toBe("ATM");
  });
});
