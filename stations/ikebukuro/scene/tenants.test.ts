// #419: the Tobu Department Store brand directory (facts-only, OD-34) makes a brand search return the
// store's own card with the printed floor. Runs on the real bundle with the real search engine.
import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { parseStationFiles, validateBundle, type StationBundle } from "@gteki/schema";
import { createSearchIndex } from "../../../packages/search/src/index.ts";

const read = (f: string): unknown => JSON.parse(fs.readFileSync(new URL(`../gteki/${f}`, import.meta.url), "utf8"));

const bundle: StationBundle = (() => {
  const parsed = parseStationFiles(read("station.json"), read("graph.json"), read("pois.json"), read("tenants.json"));
  if (!parsed.ok || !parsed.bundle) throw new Error("Ikebukuro bundle failed to parse");
  return parsed.bundle;
})();

describe("西武池袋本店 brand directory (OD-35)", () => {
  it("returns shop-ikb-seibu-honten's card with the printed floor for a Seibu-only brand", () => {
    expect(createSearchIndex(bundle).search("ACQUA DI PARMA")[0]).toMatchObject({
      poi: { id: "shop-ikb-seibu-honten", category: "shop" },
      tenant: { name: "ACQUA DI PARMA", floorLabel: "1F", category: "コスメ＆ビューティー" },
    });
  });

  const seibu = bundle.tenants!.filter((t) => t.poiId === "shop-ikb-seibu-honten");
  const index = createSearchIndex(bundle);
  const card = (query: string) => index.search(query).find((hit) => hit.poi.id === "shop-ikb-seibu-honten");

  it("finds the 14 shops on 7F by both printed names, with the page and date they were read from", () => {
    // The checked-in read of the main-building guide: floor, ja, latin, category, zone, page, time (JST).
    const rows = fs.readFileSync(new URL("../data/depato-tenants/seibu-ikebukuro.tsv", import.meta.url), "utf8")
      .split("\n").map((line) => line.split("\t")).filter(([floor]) => floor === "7F");
    expect(rows).toHaveLength(14);
    for (const [floorLabel, ja, latin, category, , page, read] of rows) {
      for (const query of [ja!, latin!]) expect(card(query)?.tenant, query).toMatchObject({ name: latin, floorLabel, category });
      const { evidence } = seibu.find((t) => t.names[0]!.text === latin)!;
      expect(evidence.checkedDate, latin).toBe(read!.slice(0, 10));
      expect(evidence.sourceIds.map((id) => bundle.sources.find((s) => s.id === id)!.url), latin).toEqual([page]);
    }
    expect(new Set(seibu.filter((t) => t.floorLabel[0]!.text !== "7F").map((t) => t.evidence.checkedDate))).toEqual(new Set(["2026-10-27"]));
  });

  it("lists the Annex B1F bookshop, not the Book Wing 1F one that closed on 2026-10-04", () => {
    for (const query of ["三省堂書店", "BOOKS SANSEIDO"]) expect(card(query)?.tenant?.floorLabel, query).toBe("別館・書籍館 B1F");
    expect(seibu.filter((t) => t.names[0]!.text === "BOOKS SANSEIDO").map((t) => t.floorLabel[0]!.text)).toEqual(["別館・書籍館 B1F"]);
  });
});

describe("池袋PARCO brand directory (OD-35)", () => {
  it("returns shop-ikb-parco's card with the printed floor for a PARCO-only brand", () => {
    expect(createSearchIndex(bundle).search("Onitsuka Tiger")[0]).toMatchObject({
      poi: { id: "shop-ikb-parco", category: "shop" },
      tenant: { name: "Onitsuka Tiger", floorLabel: "本館 2F", category: "Shoes／Women's／Men's" },
    });
  });
});

describe("Tobu Department Store brand directory (#419)", () => {
  it("returns shop-ikb-tobudept's card with the printed floor for a real brand", () => {
    expect(validateBundle(bundle).filter((issue) => issue.level === "error")).toEqual([]);
    const index = createSearchIndex(bundle);
    for (const brand of [
      { name: "浅草今半", floorLabel: "B2F", category: "食品" },
      { name: "紀伊國屋書店", floorLabel: "7F", category: "文具・書籍" },
      { name: "とらや", floorLabel: "B1F", category: "食品" },
    ]) {
      // A brand may also be in 西武池袋本店, so look for Tobu's card among the hits.
      expect(index.search(brand.name).find((hit) => hit.poi.id === "shop-ikb-tobudept")).toMatchObject({
        poi: { id: "shop-ikb-tobudept", category: "shop" },
        matched: brand.name,
        tenant: { name: brand.name, floorLabel: brand.floorLabel, category: brand.category },
      });
    }
  });
});
