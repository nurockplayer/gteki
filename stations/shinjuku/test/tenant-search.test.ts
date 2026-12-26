import { describe, expect, it } from "vitest";
import { createSearchIndex } from "@gteki/search";
import { loadShinjukuBundle } from "../data/bundle.ts";
import { merchantCardModel } from "../../../apps/web/src/ui/merchantCard.ts";

/**
 * #419: the Odakyu Department Store and 新宿マルイ brand directories ship as gteki/tenants.json.
 * Searching a brand returns its store's own card with the floor label the store prints; there is no
 * per-brand POI.
 */
const { bundle, issues } = loadShinjukuBundle();
const search = createSearchIndex(bundle).search;

describe("Department store brand search (#419)", () => {
  it("finds Books Kinokuniya Tokyo by its Japanese name and keeps the theatre distinct", () => {
    const opts = { lang: "ja", limit: 8 };
    const poi = { id: "shop-sjk-takashimaya" };
    const book = search("紀伊國屋書店", opts)[0];
    expect(book).toMatchObject({
      poi,
      tenant: { id: "tenant-sjk-takashimaya-ts-s6f-001", name: "Books Kinokuniya Tokyo", floorLabel: "南館 6F" },
      routable: false,
    });
    expect(bundle.tenants!.find((t) => t.id === book?.tenant?.id)?.evidence).toMatchObject({
      sourceIds: ["takashimaya-shinjuku-floorguide-2026-10", "takashimaya-kinokuniya-2016-11"],
      checkedDate: "2026-10-28",
    });
    expect(search("紀伊國屋", opts)).toMatchObject([{ poi, moreTenants: 1 }]);
    expect(search("紀伊國屋サザンシアター", opts)[0]).toMatchObject({
      poi,
      tenant: { id: "tenant-sjk-takashimaya-ts-s7f-001", name: "紀伊國屋サザンシアターTAKASHIMAYA", floorLabel: "南館 7F" },
    });
  });

  it("finds a recovery shop and excludes the removed candidates", () => {
    expect(search("ゼッテリア")).toEqual(expect.arrayContaining([
      expect.objectContaining({ poi: expect.objectContaining({ id: "shop-sjk-rec-001", floorId: null }) }),
    ]));
    const ids = new Set(bundle.pois.map((poi) => poi.id));
    for (const id of ["shop-sjk-rec-005", "shop-sjk-rec-006", "shop-sjk-rec-015"]) {
      expect(ids.has(id)).toBe(false);
    }
  });

  it("loads the brand directories with no validation errors", () => {
    expect(issues.filter((i) => i.level === "error")).toEqual([]);
    expect(bundle.tenants).toHaveLength(3017);
    expect(new Set(bundle.tenants!.map((t) => t.poiId))).toEqual(
      new Set([
        "shop-sjk-odakyudept",
        "shop-sjk-marui-honkan",
        "shop-sjk-marui-annex",
        "shop-sjk-marui-men",
        "shop-sjk-isetan-honkan",
        "shop-sjk-isetan-mens",
        "shop-sjk-takashimaya",
        "shop-sjk-keio",
        "shop-sjk-subnade",
      ]),
    );
  });

  it.each([
    ["赤坂柿山", "地下１階"],
    ["アナ スイ", "１階"],
    ["アクセーヌ", "地下１階"],
  ])("returns the Odakyu card with the printed floor for %s", (brand, floor) => {
    // 京王百貨店 also prints some of these brands, so the card is looked up rather than assumed first.
    const hits = search(brand).filter((hit) => hit.poi.id === "shop-sjk-odakyudept");
    expect(hits[0]).toMatchObject({
      poi: { id: "shop-sjk-odakyudept" },
      matched: brand,
      tenant: { name: brand, floorLabel: floor },
    });
  });

  it.each([
    ["新宿三丁目ロフト", "shop-sjk-marui-honkan", "3F"],
    ["駿河屋", "shop-sjk-marui-annex", "5F"],
    ["RENNEN by HALB", "shop-sjk-marui-men", "3F"],
  ])("returns the right Marui building for %s", (brand, poiId, floor) => {
    const hits = search(brand);
    expect(hits[0]).toMatchObject({
      poi: { id: poiId },
      matched: brand,
      tenant: { name: brand, floorLabel: floor },
    });
  });

  it("returns the 伊勢丹 メンズ館 card with the printed floor for a 売場 section", () => {
    const section = "レザーグッズ / ベルト / 帽子・傘";
    expect(search(section)[0]).toMatchObject({
      poi: { id: "shop-sjk-isetan-mens" },
      matched: section,
      tenant: { name: section, floorLabel: "1F" },
    });
  });

  it.each([
    ["魚勢", "shop-sjk-isetan-honkan", "本館地下1階"],
    ["ジョンロブ", "shop-sjk-isetan-mens", "メンズ館 地下1階"],
  ])("returns the right Isetan building with the printed floor for %s", (brand, poiId, floor) => {
    const hits = search(brand).filter((hit) => hit.poi.id === poiId);
    expect(hits[0]).toMatchObject({
      poi: { id: poiId },
      matched: brand,
      tenant: { name: brand, floorLabel: floor },
    });
  });

  it.each([
    ["うなぎ つきじ宮川本廛", "つきじ宮川本廛"],
    ["すき焼 浅草今半 きらく亭", "浅草今半きらく亭"],
    ["とんかつ　とんかつ和幸 匠庵", "とんかつ和幸"],
    ["カジュアルフレンチ メロワール 海と大地のめぐみ", "メロワール"],
    ["カジュアルレストラン　イセタンダイニング", "イセタンダイニング"],
    ["ステーキと洋食 西櫻亭", "西櫻亭"],
    ["中国料理 純中華 南国酒家", "南国酒家"],
    ["中国料理 銀座アスター", "銀座アスター"],
    ["京懐石 正月屋𠮷兆", "京懐石 正月屋𠮷兆"],
    ["南欧料理 マーケットレストラン AGIO", "アジオ"],
    ["天ぷら 銀座天一", "銀座天一"],
    ["日本そば おらがそば信州", "おらがそば信州"],
    ["板前割烹 分とく山", "分とく山"],
    ["江戸前寿司 鮨 魯山", "鮨魯山"],
    ["自然派イタリアン グリーンイタリアン トルチャ", "グリーンイタリアントルチャ"],
    ["韓国料理 韓食　古家", "古家"],
  ])("finds the 伊勢丹 本館 7F restaurant under its restaurant-list name %s", (name, listing) => {
    expect(search(name)[0]).toMatchObject({
      poi: { id: "shop-sjk-isetan-honkan" },
      matched: name,
      tenant: { name: listing, floorLabel: "本館7階", category: "イートパラダイス" },
    });
  });

  it("dates each Isetan reading of the 7F restaurants separately and lists none twice", () => {
    const [brands, list] = ["isetan-shinjuku-brands-2026-11", "isetan-shinjuku-restaurants-2026-12"];
    const honkan = bundle.tenants!.filter((tenant) => tenant.poiId === "shop-sjk-isetan-honkan");
    const restaurants = honkan.filter((tenant) => tenant.category?.[0]?.text === "イートパラダイス");
    const named = (name: string) => restaurants.filter((tenant) => tenant.names[0]!.text === name);
    // 16 Brand Search rows, 15 of them also on the restaurant list, and the one restaurant only that list prints.
    expect(restaurants).toHaveLength(17);
    expect(new Set(restaurants.map((tenant) => tenant.names[0]!.text)).size).toBe(17);
    const paired = restaurants.filter((tenant) => tenant.aliases.length > 0);
    expect(paired).toHaveLength(15);
    for (const tenant of paired) {
      expect(tenant.evidence).toMatchObject({ sourceIds: [brands, list], checkedDate: "2026-11-02" });
      expect(tenant.evidence.note).toBe(`alias as printed by ${list}, checked 2026-12-24`);
    }
    expect(named("京懐石 正月屋𠮷兆")).toEqual([expect.objectContaining({
      aliases: [], evidence: expect.objectContaining({ sourceIds: [list], checkedDate: "2026-12-24" }),
    })]);
    // No source says 東京吉兆 and 正月屋𠮷兆 are one restaurant, so the Brand Search row stays as it was read.
    expect(named("東京吉兆")).toEqual([expect.objectContaining({
      aliases: [], evidence: expect.objectContaining({ sourceIds: [brands], checkedDate: "2026-11-02" }),
    })]);
    const card = merchantCardModel(bundle.pois.find((poi) => poi.id === "shop-sjk-isetan-honkan")!, bundle.sources, "ja", null, honkan);
    expect(card.floors.find((floor) => floor.label === "本館7階")).toMatchObject({
      sourceIds: [brands, list], checkedDate: "2026-11-02, 2026-12-24",
    });
  });

  it.each([
    ["アロマセラピーアソシエイツ", "2F"],
    ["ニトリ", "南館 1F～5F"],
  ])("returns the 高島屋 card with the printed floor for %s", (brand, floor) => {
    const hits = search(brand).filter((hit) => hit.poi.id === "shop-sjk-takashimaya");
    expect(hits[0]).toMatchObject({
      poi: { id: "shop-sjk-takashimaya" },
      matched: brand,
      tenant: { name: brand, floorLabel: floor },
    });
  });

  it.each([
    ["AFURI 辛紅", "らーめん"],
    ["金沢治与門窯 スッポン堂", "健康補助食品"],
    ["フットマンカメラ", "中古カメラ専門店"],
  ])("returns the サブナード card with its printed shopping floor for %s", (brand, category) => {
    const hit = search(brand).find((result) => result.poi.id === "shop-sjk-subnade")!;
    expect(hit).toMatchObject({
      poi: { id: "shop-sjk-subnade", floorId: null, connectorNodeIds: [] },
      routable: false,
      matched: brand,
      tenant: { name: brand, floorLabel: "地下一階" },
    });
    const card = merchantCardModel(hit.poi, bundle.sources, "ja", null,
      bundle.tenants!.filter((tenant) => tenant.poiId === hit.poi.id));
    expect(card.floors).toEqual([
      expect.objectContaining({
        label: "地下一階",
        brands: expect.arrayContaining([{ name: brand, category }]),
        sourceIds: ["subnade-shinjuku-floorguide-2026-11"],
        checkedDate: "2026-11-03",
      }),
    ]);
  });

  it.each([
    ["東京ひよ子", "ＭＢ"],
    ["フィールアフィール", "1階"],
  ])("returns the 京王百貨店 card with the printed floor for %s", (brand, floor) => {
    expect(search(brand)[0]).toMatchObject({
      poi: { id: "shop-sjk-keio" },
      matched: brand,
      tenant: { name: brand, floorLabel: floor },
    });
  });

  it("2026-11-10 refresh: added brands are found at their store and floor, removed ones are gone (#1140)", () => {
    for (const [brand, poiId, floorLabel] of [
      ["ビック・ママ", "shop-sjk-marui-annex", "7F"],
      ["サボン", "shop-sjk-keio", "1階"],
      ["小樽茶房", "shop-sjk-keio", "4階"],
    ] as const) {
      expect(search(brand).find((hit) => hit.poi.id === poiId)).toMatchObject({
        poi: { id: poiId },
        matched: brand,
        tenant: { name: brand, floorLabel },
      });
    }

    for (const [brand, poiId] of [
      ["HealthyTOKYO CBD Shop ＆ Cafe", "shop-sjk-marui-honkan"],
      ["ヴィヴィアン・ウエストウッド マン", "shop-sjk-marui-men"],
      ["ジューススタンド バブルス", "shop-sjk-odakyudept"],
      ["パステル", "shop-sjk-odakyudept"],
      ["フレグランス", "shop-sjk-odakyudept"],
    ] as const) {
      expect(bundle.tenants!.some((tenant) => tenant.poiId === poiId
        && tenant.names.some((name) => name.text === brand))).toBe(false);
      // Partial matches stay (e.g. アイフレグランス at Odakyu); only the removed brand itself must be gone.
      expect(search(brand).some((hit) => hit.poi.id === poiId && hit.tenant?.name === brand)).toBe(false);
    }
  });
});
