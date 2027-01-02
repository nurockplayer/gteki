import { readFileSync } from "node:fs";
import { parseStationFiles } from "@gteki/schema";
import { describe, expect, it } from "vitest";
import { createTenantFixtureBundle, syntheticStorePoi } from "../../navigation/src/fixtures.ts";
import { createSearchIndex } from "./index.ts";

function stationSearch(station: string) {
  const read = (name: string) => JSON.parse(readFileSync(new URL(`../../../stations/${station}/gteki/${name}.json`, import.meta.url), "utf8"));
  const parsed = parseStationFiles(read("station"), read("graph"), read("pois"), read("tenants"));
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.issues));
  return createSearchIndex(parsed.bundle).search;
}

describe("exact directory brand with a shop floor", () => {
  const tokyo = stationSearch("tokyo");
  const ikebukuro = stationSearch("ikebukuro");
  const shinjuku = stationSearch("shinjuku");
  const shibuya = stationSearch("shibuya");

  it.each(["渋谷駅 PUPPET SUNSUN STORE 2F", "PUPPET SUNSUN STORE 2F"])("finds a printed brand before its trailing reading for %s", (query) => {
    const hits = shibuya(query);
    expect(hits).toMatchObject([{
      poi: { id: "shop-sby-shibuya-hikarie" },
      tenant: {
        id: "tenant-sby-shinqs-puppet_sunsun_store-2f",
        name: "PUPPET SUNSUN STORE（パペットスンスンストア）",
        floorLabel: "2F",
      },
      routable: false,
    }]);
    expect(hits).toHaveLength(1);
  });

  it("keeps the full printed name with its floor", () => {
    expect(shibuya("渋谷駅 PUPPET SUNSUN STORE（パペットスンスンストア） 2F")[0]).toMatchObject({
      poi: { id: "shop-sby-shibuya-hikarie" },
      tenant: { id: "tenant-sby-shinqs-puppet_sunsun_store-2f", floorLabel: "2F" },
      routable: false,
    });
  });

  it("rejects another floor and unrelated parenthesized qualifiers", () => {
    expect(shibuya("PUPPET SUNSUN STORE 3F")).toEqual([]);
    expect(shibuya("渋谷駅 PUPPET SUNSUN STORE 3F")).toEqual([]);
    expect(shibuya("東急フードショーエッジ 1F")).toEqual([]);
    expect(shibuya("カルティエ 2F")).toEqual([]);
  });

  it("finds another real printed brand before its trailing reading", () => {
    expect(shibuya("CA4LA 2F")).toMatchObject([{
      poi: { id: "shop-sby-shibuya-hikarie" },
      tenant: { id: "tenant-sby-shinqs-ca4la-2f", name: "CA4LA（カシラ）", floorLabel: "2F" },
      routable: false,
    }]);
    expect(shibuya("AXXZIA B1")).toMatchObject([{
      poi: { id: "shop-sby-shibuya-hikarie" },
      tenant: { id: "tenant-sby-shinqs-axxzia-b1", name: "AXXZIA（アクシージア）", floorLabel: "B1" },
      routable: false,
    }]);
  });

  it("keeps the exact plain brand when another store uses the reading form", () => {
    expect(shibuya("POLA 6F")).toMatchObject([{
      poi: { id: "shop-sby-shibuya-scramble-square" },
      tenant: { id: "tenant-sby-square-606-6f", name: "POLA", floorLabel: "6F" },
      routable: false,
    }]);
    expect(shibuya("POLA（ポーラ） B1")).toMatchObject([{
      poi: { id: "shop-sby-shibuya-hikarie" },
      tenant: { id: "tenant-sby-shinqs-pola-b1", name: "POLA（ポーラ）", floorLabel: "B1" },
      routable: false,
    }]);
    expect(shibuya("POLA B1")).toMatchObject([{
      poi: { id: "shop-sby-shibuya-hikarie" },
      tenant: { id: "tenant-sby-shinqs-pola-b1", name: "POLA（ポーラ）", floorLabel: "B1" },
      routable: false,
    }]);
    expect(shibuya("POLA 3F")).toEqual([]);
    expect(shibuya("ACSEINE B1")).toMatchObject([{
      poi: { id: "shop-sby-shibuya-hikarie" },
      tenant: { id: "tenant-sby-shinqs-acseine-b1", name: "ACSEINE（アクセーヌ）", floorLabel: "B1" },
      routable: false,
    }]);
    expect(shibuya("RMK B1")).toMatchObject([{
      poi: { id: "shop-sby-shibuya-hikarie" },
      tenant: { id: "tenant-sby-shinqs-rmk-b1", name: "RMK（アールエムケー）", floorLabel: "B1" },
      routable: false,
    }]);
  });

  it("finds verified Han brands with katakana readings but not qualifiers", () => {
    expect(shibuya("四陸 B3")).toMatchObject([{
      poi: { id: "shop-sby-shibuya-hikarie" },
      tenant: { id: "tenant-sby-shinqs-four_rue-b3", name: "四陸（フォールー）", floorLabel: "B3" },
      routable: false,
    }]);
    expect(shibuya("渋谷駅 四陸 B3")).toMatchObject([{
      poi: { id: "shop-sby-shibuya-hikarie" },
      tenant: { id: "tenant-sby-shinqs-four_rue-b3", floorLabel: "B3" },
    }]);
    expect(shibuya("四陸 2F")).toEqual([]);
    expect(tokyo("雪梅花 B1F")).toMatchObject([{
      poi: { id: "shop-tyo-marunouchi-building" },
      tenant: { id: "tenant-tyo-marunouchi-building-024", name: "雪梅花（シュエメイホァ）", floorLabel: "B1F" },
    }]);
    expect(tokyo("東京駅 雪梅花 B1")).toMatchObject([{
      poi: { id: "shop-tyo-marunouchi-building" },
      tenant: { id: "tenant-tyo-marunouchi-building-024", floorLabel: "B1F" },
    }]);
    expect(tokyo("雪梅花 2F")).toEqual([]);
    expect(tokyo("化粧品 7F")).toEqual([]);
    expect(shinjuku("補聴器 7F")).toEqual([]);
  });

  it.each([["俄", "1F", "本館1階"], ["箸", "6F", "6階"]])("keeps the exact single-character brand %s after a station prefix", (name, level, floorLabel) => {
    expect(shinjuku(`新宿駅 ${name} ${level}`)[0]?.tenant).toMatchObject({ name, floorLabel });
  });

  it.each(["ハンズ 10F", "ハンズ１０Ｆ", "東京駅 ハンズ 10F"])("selects the printed row for %s", (query) => {
    expect(tokyo(query)).toMatchObject([{
      poi: { id: "shop-tyo-daimaru-tokyo" },
      tenant: { id: "tenant-tyo-daimaru-tokyo-507", name: "ハンズ", floorLabel: "10F" },
    }]);
    expect(tokyo(query)[0]!.moreTenants).toBeUndefined();
  });

  it("accepts the basement as the directory prints it", () => {
    for (const floor of ["B1", "Ｂ１", "B1F"])
      expect(tokyo(`mofusand もふもふストア ${floor}`)[0]?.tenant).toMatchObject({ name: "mofusand もふもふストア", floorLabel: "B1" });
    expect(shinjuku("台湾小籠包 地下一階")).toMatchObject([{ tenant: { id: "tenant-sjk-subnade-food-008" } }]);
    expect(ikebukuro("美濃吉 B2")).toMatchObject([{ tenant: { floorLabel: "B2F" } }]);
  });

  it("keeps the floor separate from the brand key", () => {
    expect(tokyo("ハンズ 1F")).toEqual([]);
    expect(tokyo("丸善・丸の内本店 4F")[0]?.tenant?.id).toBe("tenant-tyo-marunouchi-oazo-028");
    expect(ikebukuro("RF1 B2F")[0]?.tenant?.name).toBe("RF1");
    expect(ikebukuro("MUJI 2F")[0]?.tenant?.floorLabel).toBe("別館・書籍館 2F");
  });

  it.each(["美濃吉 15階", "美濃吉15F", "Minokichi 15f", "美濃吉　１５樓"])("matches %s", (query) => {
    expect(ikebukuro(query)).toMatchObject([{ tenant: { id: "tenant-ikb-tobudept-117725501" } }]);
  });

  it("matches aliases across stores only on the requested level", () => {
    expect(ikebukuro("人形町今半 B2F").map((hit) => hit.tenant?.id).sort()).toEqual([
      "tenant-ikb-seibuhonten-ningyocho-imahan", "tenant-ikb-tobudept-101529701",
    ]);
    expect(ikebukuro("人形町今半 15F")).toMatchObject([{ tenant: { id: "tenant-ikb-tobudept-117529701" } }]);
    expect(ikebukuro("美濃吉 地下2階")).toMatchObject([{ tenant: { floorLabel: "B2F" } }]);
    expect(ikebukuro("美濃吉 2F")).toEqual([]);
  });

  it("preserves wing and width, excluding MB and mezzanines", () => {
    expect(shinjuku("フルラ 1F")).toMatchObject([{ tenant: { floorLabel: "本館1階" } }]);
    expect(shinjuku("フルラ 2F")).toMatchObject([{ tenant: { floorLabel: "２階" } }]);
    expect(shinjuku("美濃吉 B1F")).toMatchObject([{ tenant: { floorLabel: "本館地下1階" } }]);
    expect(shinjuku("ジャックバニー 2F")).toEqual([]);
  });

  it("matches 地下一階 only as the first basement and preserves the printed label", () => {
    expect(shinjuku("台湾小籠包 B1F")).toMatchObject([{
      poi: { id: "shop-sjk-subnade" },
      tenant: { id: "tenant-sjk-subnade-food-008", floorLabel: "地下一階" },
    }]);
    expect(shinjuku("台湾小籠包 1F")).toEqual([]);
  });

  it("counts only matching rows and filters the parent independently", () => {
    const bundle = createTenantFixtureBundle();
    const row = bundle.tenants!.find((tenant) => tenant.id === "tenant-store-1")!;
    for (const [i, text] of ["B1", "メンズ館 地下1階", "B1F～2F", "屋上 / 1階", "M1F"].entries()) {
      bundle.tenants!.push({ ...row, id: `copy-${i}`, floorLabel: [{ lang: "ja", text }] });
    }
    bundle.pois.push(syntheticStorePoi("direct", "サンプル薬局 3F"));
    const { search } = createSearchIndex(bundle);
    expect(search("サンプル薬局 B1F", { floorIds: ["concourse"], lang: "en", limit: 1 })).toMatchObject([{
      tenant: { id: "copy-0", name: "Sample Pharmacy", floorLabel: "B1" }, moreTenants: 1, routable: true,
    }]);
    expect(search("サンプル薬局 B1F", { floorIds: ["B1"] })).toEqual([]);
    expect(search("サンプル薬局 B1F", { categories: ["exit"] })).toEqual([]);
    expect(search("サンプル薬局 1F")).toEqual([]);
    expect(search("サンプル薬局 2F")).toEqual([]);
    expect(search("サンプル薬局 3F")[0]?.poi.id).toBe("direct");
  });
});
