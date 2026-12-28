import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseStationFiles } from "@gteki/schema";
import { createSearchIndex } from "./index.ts";

function load(station: string) {
  const read = (name: string) => JSON.parse(readFileSync(new URL(`../../../stations/${station}/gteki/${name}.json`, import.meta.url), "utf8"));
  const parsed = parseStationFiles(read("station"), read("graph"), read("pois"), read("tenants"));
  if (!parsed.ok) throw new Error(`${station}: ${JSON.stringify(parsed.issues)}`);
  return { bundle: parsed.bundle, search: createSearchIndex(parsed.bundle).search };
}

const ikebukuro = load("ikebukuro");
const shinjuku = load("shinjuku");

describe("printed brand aliases on the real public bundles", () => {
  it.each(["フルラ", "ReD"])("ranks the exact Shinjuku brand %s above longer shop names", (query) => {
    expect(shinjuku.search(query, { limit: 1 })[0]).toMatchObject({ matched: query, tenant: { name: query } });
  });

  it("keeps the exact Ikebukuro exit alias first", () => {
    expect(ikebukuro.search("C3")[0]?.poi.id).toBe("exit-c3");
  });

  it.each([
    ["ikebukuro", "アールエフワン", "shop-ikb-tobudept", "tenant-ikb-tobudept-101119301", "RF1", "B2F"],
    ["ikebukuro", "ASAKUSA IMAHAN", "shop-ikb-tobudept", "tenant-ikb-tobudept-101113101", "浅草今半", "B2F"],
    ["shinjuku", "ANNA SUI", "shop-sjk-odakyudept", "tenant-sjk-odakyudept-013", "アナ スイ", "１階"],
    ["shinjuku", "アップル", "shop-sjk-marui-honkan", "tenant-sjk-marui-003-5876", "Apple", "1F"],
  ])("%s: %s finds the tenant with its printed name and floor", (station, query, poiId, id, name, floorLabel) => {
    const { search } = station === "ikebukuro" ? ikebukuro : shinjuku;
    expect(search(query).find((hit) => hit.poi.id === poiId)).toMatchObject({
      matched: query,
      tenant: { id, name, floorLabel },
    });
  });

  it("does not invent an RF1 reading for Odakyu by copying Tobu's printed reading", () => {
    const tenant = shinjuku.bundle.tenants!.find((row) => row.id === "tenant-sjk-odakyudept-020")!;
    expect(tenant.names).toEqual([{ lang: "ja", text: "RF1" }]);
    expect(tenant.aliases).toEqual([]);
    expect(shinjuku.search("アールエフワン").some((hit) => hit.tenant?.id === tenant.id)).toBe(false);
  });
});

describe("search-only brand aliases on public directories", () => {
  const tokyo = load("tokyo");
  const stations = { shinjuku, ikebukuro, tokyo };
  it.each([
    ["shinjuku", "Kinokuniya", "Books Kinokuniya Tokyo"],
    ["tokyo", "HANDS", "ハンズ"],
    ["shinjuku", "Nitori", "ニトリ"],
    ["ikebukuro", "Sanrio", "サンリオショップ"],
    ["ikebukuro", "Yuzawaya", "ユザワヤ"],
    ["shinjuku", "Itoya", "伊東屋"],
    ["shinjuku", "Starbucks", "スターバックスコーヒー"],
    ["tokyo", "Tully's", "タリーズコーヒー"],
    ["tokyo", "Yoku Moku", "ヨックモック"],
    ["tokyo", "Toraya", "とらや"],
    ["tokyo", "Lupicia", "ルピシア"],
    ["tokyo", "Shiseido", "資生堂"],
    ["tokyo", "Shu Uemura", "シュウ ウエムラ"],
    ["tokyo", "Chanel", "シャネル"],
    ["tokyo", "Dior", "ディオール"],
    ["shinjuku", "ASICS", "アシックス"],
    ["tokyo", "Adidas", "アディダス"],
    ["tokyo", "New Balance", "ニューバランス"],
  ] as const)("%s: %s returns the printed brand first", (station, query, name) => {
    expect(stations[station].search(query, { lang: "en" })[0]?.tenant?.name).toBe(name);
  });

  it.each([
    ["Godiva", "shop-sjk-lumineest-002101", "ゴディバ"],
    ["Onitsuka Tiger", "shop-sjk-lumineest-002158", "オニツカタイガー"],
  ])("keeps the exact %s shop first and includes the Isetan counter", (query, shop, name) => {
    const hits = shinjuku.search(query, { lang: "en" });
    expect(hits[0]?.poi.id).toBe(shop);
    expect(hits.find((hit) => hit.poi.id === "shop-sjk-isetan-honkan")?.tenant?.name).toBe(name);
  });

  it("keeps the bookstore distinct from similarly named food shops", () => {
    for (const query of ["紀伊国屋書店", "Kinokuniya bookstore", "新宿 Kinokuniya"]) {
      expect(shinjuku.search(query)[0]?.tenant).toMatchObject({ name: "Books Kinokuniya Tokyo", floorLabel: "南館 6F" });
    }
    expect(shinjuku.search("KINOKUNIYA entrée")[0]?.poi.id).toBe("shop-sjk-lumine-000181");
    expect(ikebukuro.search("Kinokuniya")[0]?.tenant).toMatchObject({ name: "紀伊國屋書店", floorLabel: "7F" });
    expect(ikebukuro.search("紀ノ国屋")[0]?.tenant).toMatchObject({ name: "紀ノ国屋", floorLabel: "B2F" });
  });

  it("finds all three first-floor Starbucks branches by the brand name", () => {
    for (const query of ["Starbucks Coffee 1F", "Starbucks 1F"]) {
      expect(tokyo.search(query).map((hit) => hit.poi.id).sort()).toEqual([
        "shop-tyo-kitte-marunouchi", "shop-tyo-marunouchi-oazo", "shop-tyo-tokyo-ichibangai",
      ]);
    }
  });

  it.each(["ja", "en"])("finds the Tokyo Starbucks branches by the full Japanese brand name (%s)", (lang) => {
    const ids = (query: string) => tokyo.search(query, { lang }).map((hit) => hit.poi.id).sort();
    for (const brand of ["スターバックス コーヒー", "スターバックスコーヒー"]) {
      for (const floor of ["1F", "1階"]) {
        expect(ids(`${brand} ${floor}`), `${brand} ${floor}`).toEqual([
          "shop-tyo-kitte-marunouchi", "shop-tyo-marunouchi-oazo", "shop-tyo-tokyo-ichibangai",
        ]);
      }
      expect(ids(brand), brand).toEqual([
        "shop-tyo-kitte-marunouchi", "shop-tyo-marunouchi-brick-square", "shop-tyo-marunouchi-building",
        "shop-tyo-marunouchi-oazo", "shop-tyo-shin-marunouchi-building", "shop-tyo-tokyo-ichibangai",
        "shop-tyo-tokyo-midtown-yaesu",
      ]);
    }
  });

  it("matches floors within the printed Nitori range and keeps the original label", () => {
    for (const query of ["Nitori 1F", "Nitori 3F", "ニトリ5階"]) {
      expect(shinjuku.search(query)[0]?.tenant).toMatchObject({ name: "ニトリ", floorLabel: "南館 1F～5F" });
    }
    expect(shinjuku.search("Nitori 6F")).toEqual([]);
    expect(shinjuku.search("Nitori B1F")).toEqual([]);
  });

  it("finds the Daimaru coffee shop separately from the Tokyo Torch branch", () => {
    expect(tokyo.search("Tully’s 4F")[0]).toMatchObject({
      poi: { id: "shop-tyo-daimaru-tokyo" }, tenant: { name: "タリーズコーヒー", floorLabel: "4F" },
    });
  });

  it("uses the requested floor for Hands and groups the three rows otherwise", () => {
    expect(tokyo.search("HANDS")[0]).toMatchObject({ poi: { id: "shop-tyo-daimaru-tokyo" }, moreTenants: 2 });
    for (const floorLabel of ["8F", "9F", "10F"]) {
      expect(tokyo.search(`HANDS ${floorLabel}`)[0]?.tenant).toMatchObject({ name: "ハンズ", floorLabel });
    }
    expect(tokyo.search("HANDS 1F")).toEqual([]);
  });
});
