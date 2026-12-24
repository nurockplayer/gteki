// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { readFileSync } from "node:fs";
import { parseStationFiles, type StationBundle } from "@gteki/schema";
import { describe, expect, it } from "vitest";
import ikbFloors from "../../../../stations/ikebukuro/data/depato-floors.json";
import ikbRollout from "../../../../stations/ikebukuro/data/depato-rollout.json";
import graph from "../../../../stations/ikebukuro/gteki/graph.json";
import pois from "../../../../stations/ikebukuro/gteki/pois.json";
import manifest from "../../../../stations/ikebukuro/gteki/station.json";
import tenants from "../../../../stations/ikebukuro/gteki/tenants.json";
import { previewBundle } from "../../../../stations/ikebukuro/scene/depato/pilot.ts";
import { loadShinjukuBundle } from "../../../../stations/shinjuku/data/bundle.ts";
import sjkFloors from "../../../../stations/shinjuku/data/depato-floors.json";
import sjkRollout from "../../../../stations/shinjuku/data/depato-rollout.json";
import { depatoPreviewBundle } from "../../../../stations/shinjuku/scene/depato.ts";
import { atlasStores, loadStoreAtlas, type AtlasStore, type AtlasText, type AtlasTenant } from "./storeAtlas.ts";

const ikebukuro = (): StationBundle => {
  const station = parseStationFiles(manifest, graph, pois, tenants);
  if (!station.ok) throw new Error("Ikebukuro station files failed validation");
  return station.bundle;
};
const shinjuku = () => loadShinjukuBundle().bundle;
const byId = (stores: AtlasStore[], id: string) => stores.find(s => s.id === id)!;
const exitsOf = (stores: AtlasStore[]) => Object.fromEntries(stores.map(s => [s.id, s.exitPoiId]));
const unique = (rows: readonly AtlasText[]) => [...new Map(rows.map(t => [`${t.ja}\u0000${t.en || t.ja}`, t])).keys()];
const keys = (rows: readonly AtlasText[]) => rows.map(t => `${t.ja}\u0000${t.en}`);
// Names in first-seen order; the atlas keeps same-named listings that differ by zone or side, so names may repeat there.
const names = (rows: readonly AtlasText[]) => [...new Set(keys(rows))];
const fullKeys = (rows: readonly AtlasTenant[]) => rows.map(t => `${t.ja}\u0000${t.en}\u0000${t.zone ?? ""}\u0000${!!t.paid}`);
const levels = (store: AtlasStore) => store.floors.map(f => f.level);
const floor = (store: AtlasStore, level: string) => store.floors.find(f => f.level === level)!;
type FloorData = { stores: readonly { id: string; floors: readonly { level: string; label: AtlasText; tenants: readonly AtlasText[] }[] }[] };
const sourceFloors = (data: FloorData, id: string) => data.stores.find(s => s.id === id)!.floors;

function expectIntegrity(stores: AtlasStore[], bundle: StationBundle) {
  const poiIds = new Set(bundle.pois.map(p => p.id));
  expect(new Set(stores.map(s => s.id)).size).toBe(stores.length);
  for (const store of stores) {
    expect(poiIds.has(store.poiId), store.id).toBe(true);
    expect(store.name.ja && store.name.en, store.id).toBeTruthy();
    expect(new Set(levels(store)).size, store.id).toBe(store.floors.length);
    store.floors.forEach((f, i) => {
      expect(Number.isFinite(f.elevation), `${store.id} ${f.level}`).toBe(true);
      if (i) expect(f.elevation, `${store.id} ${f.level}`).toBeGreaterThan(store.floors[i - 1]!.elevation);
      expect(f.footprint.length, `${store.id} ${f.level}`).toBeGreaterThanOrEqual(3);
      expect(f.footprint.flat().every(Number.isFinite), `${store.id} ${f.level}`).toBe(true);
      expect(f.label.ja && f.label.en, `${store.id} ${f.level}`).toBeTruthy();
      expect(f.tenants.every(t => t.ja && t.en), `${store.id} ${f.level}`).toBe(true);
      expect(new Set(fullKeys(f.tenants)).size, `${store.id} ${f.level}`).toBe(f.tenants.length);
    });
    if (store.exitPoiId === null) continue;
    const exit = bundle.pois.find(p => p.id === store.exitPoiId)!;
    expect(exit.category, store.id).toBe("exit");
    expect(exit.connectorNodeIds.some(id => bundle.nodes.find(n => n.id === id)?.kind === "exit"), store.id).toBe(true);
  }
}

describe("Ikebukuro store atlas", () => {
  it("leads with Tobu B2–15F on its authored plates, elevations and directories, reached from Exit 18", async () => {
    const bundle = ikebukuro();
    const stores = await loadStoreAtlas("ikebukuro", bundle);
    expect(stores.map(s => s.id)).toEqual([
      "tobu-ikebukuro", "seibu-ikebukuro", "ikebukuro-parco", "esola-ikebukuro", "ikebukuro-pparco", "lumine-ikebukuro",
    ]);
    const tobu = stores[0]!;
    expect(tobu).toMatchObject({ poiId: "shop-ikb-tobudept", exitPoiId: "exit-18", name: { ja: "東武百貨店 池袋店" } });
    expect(levels(tobu)).toEqual(["B2", "B1", ...Array.from({ length: 15 }, (_, i) => `${i + 1}F`)]);
    // Rollout gives 1F and B1; the rest step 4.5 m from 1F.
    expect(floor(tobu, "1F").elevation).toBeCloseTo(32.41, 6);
    expect(floor(tobu, "B1").elevation).toBeCloseTo(27.91, 6);
    expect(floor(tobu, "B2").elevation).toBeCloseTo(23.41, 6);
    expect(floor(tobu, "15F").elevation).toBeCloseTo(32.41 + 14 * 4.5, 6);
    // B1 hall, the 9F+ tower and the rollout plate everywhere else.
    const row = ikbRollout.stores.find(s => s.id === "tobu-ikebukuro")!;
    expect(floor(tobu, "B1").footprint).toEqual([[-105.5, -147.5], [-65, -147.5], [-65, -124], [-105.5, -124]]);
    for (const level of ["9F", "10F", "15F"]) expect(floor(tobu, level).footprint).toEqual([[-78, -145], [-51, -145], [-52, -118], [-78, -118]]);
    for (const level of ["B2", "1F", "8F"]) expect(floor(tobu, level).footprint).toEqual(row.footprint);
    for (const source of sourceFloors(ikbFloors, "tobu-ikebukuro")) {
      const atlas = floor(tobu, source.level);
      expect(atlas.label).toEqual({ ja: source.label.ja, en: source.label.en });
      expect(names(atlas.tenants), source.level).toEqual(unique(source.tenants));
    }
    expect(floor(tobu, "B2").tenants.length).toBeGreaterThan(100);
    expectIntegrity(stores, bundle);
  });

  it("keeps Tobu 1F's real zone text and provenance, e.g. AGETE in 2番地", async () => {
    const tobu = byId(await loadStoreAtlas("ikebukuro", ikebukuro()), "tobu-ikebukuro");
    const f = floor(tobu, "1F");
    expect(f.tenants.find(t => t.en === "AGETE")).toEqual({ ja: "アガット", en: "AGETE", zone: "2番地" });
    expect(f).toMatchObject({ coverage: "complete", source: "https://www.tobu-dept.jp/ikebukuro/floormap/detail/1F", read: "2026-11-22" });
    expect(f.tenants.every(t => !t.paid)).toBe(true);
    // Zones are verbatim, including source spacing.
    const zones = new Set(sourceFloors(ikbFloors, "tobu-ikebukuro").flatMap(r => r.tenants as unknown as { zone_text?: string }[]).map(t => t.zone_text).filter(Boolean));
    for (const level of tobu.floors) for (const t of level.tenants) if (t.zone) expect(zones.has(t.zone), t.zone).toBe(true);
  });

  it("keeps Seibu's main building only and maps exits only where approach and POI agree", async () => {
    const bundle = ikebukuro();
    const stores = await loadStoreAtlas("ikebukuro", bundle);
    const seibu = byId(stores, "seibu-ikebukuro");
    // The annex repeats B2/B1/1F; only the first (main building) listing of each level is used.
    expect(levels(seibu)).toEqual(["B2", "B1", "1F"]);
    const main = sourceFloors(ikbFloors, "seibu-ikebukuro");
    for (const level of ["B2", "B1", "1F"]) expect(names(floor(seibu, level).tenants)).toEqual(unique(main.find(f => f.level === level)!.tenants));
    expect(levels(byId(stores, "ikebukuro-parco"))).toEqual(["B2", "B1", "1F"]);
    expect(levels(byId(stores, "ikebukuro-pparco"))).toEqual(["B2", "B1", "1F"]);
    expect(levels(byId(stores, "esola-ikebukuro"))).toEqual(["B1", "1F"]);
    expect(levels(byId(stores, "lumine-ikebukuro"))).toEqual(["B1", "1F"]);
    expect(exitsOf(stores)).toEqual({
      "tobu-ikebukuro": "exit-18", "ikebukuro-pparco": "exit-22",
      "esola-ikebukuro": null, "seibu-ikebukuro": null, "ikebukuro-parco": null, "lumine-ikebukuro": null,
    });
    // The committed sources behind the mapping.
    const esola = ikbRollout.stores.find(s => s.id === "esola-ikebukuro")!, pparco = ikbRollout.stores.find(s => s.id === "ikebukuro-pparco")!;
    expect(esola.streetApproach).not.toHaveProperty("exitNode"); // #2361: Exit 5 is beside it, and has no node
    expect(pparco.streetApproach!.exit).toBe("x22");
    const connector = (id: string) => bundle.pois.find(p => p.id === id)!.connectorNodeIds;
    expect(connector("shop-ikb-tobudept")).toEqual(["x18"]);
    expect(connector("shop-ikb-esola")).toEqual(["g_jr_s"]); // a gate tie, as for LUMINE → null
    expect(connector("shop-ikb-pparco")).toEqual(["x22"]);
    expect(connector("shop-ikb-lumine")).toEqual(["g_jr_s"]); // a gate tie, not a street exit → null
  });

  it("maps the same exits against the preview bundle", async () => {
    const base = ikebukuro();
    const preview = previewBundle(base);
    const stores = await loadStoreAtlas("ikebukuro", preview);
    expect(exitsOf(stores)).toEqual(exitsOf(await loadStoreAtlas("ikebukuro", base)));
    expectIntegrity(stores, preview);
  });

  it("drops the exit when the bundle cannot confirm it", async () => {
    const base = ikebukuro();
    const tobuExit = async (bundle: StationBundle) => byId(await loadStoreAtlas("ikebukuro", bundle), "tobu-ikebukuro")?.exitPoiId;
    const exit18 = base.pois.find(p => p.id === "exit-18")!;
    const cases: [string, StationBundle][] = [
      ["connector node missing", { ...base, nodes: base.nodes.filter(n => n.id !== "x18") }],
      ["exit POI missing", { ...base, pois: base.pois.filter(p => p.id !== "exit-18") }],
      ["exit POI not an exit", { ...base, pois: base.pois.map(p => p === exit18 ? { ...p, category: "shop" as const } : p) }],
      ["connector node not an exit", { ...base, nodes: base.nodes.map(n => n.id === "x18" ? { ...n, kind: "junction" as const } : n) }],
      ["two exit POIs on one connector", { ...base, pois: [...base.pois, { ...exit18, id: "exit-18-copy" }] }],
      ["store POI names another exit", { ...base, pois: base.pois.map(p => p.id === "shop-ikb-tobudept" ? { ...p, connectorNodeIds: ["x37"] } : p) }],
    ];
    for (const [name, bundle] of cases) expect(await tobuExit(bundle), name).toBeNull();
    // The store itself stays, with every floor.
    expect(levels(byId(await loadStoreAtlas("ikebukuro", cases[0]![1]), "tobu-ikebukuro"))).toHaveLength(17);
    // A store whose POI is absent from the loaded bundle is left out.
    const noEsola = await loadStoreAtlas("ikebukuro", { ...base, pois: base.pois.filter(p => p.id !== "shop-ikb-esola") });
    expect(noEsola.map(s => s.id)).not.toContain("esola-ikebukuro");
  });
});

describe("Ikebukuro floor directory", () => {
  type GuideRow = { level: string; order: number; label: AtlasText; tenants: AtlasText[]; tenant_coverage: string; source: string; read: string };
  const guide = (id: string) => sourceFloors(ikbFloors, id) as unknown as GuideRow[];
  const dirStores = ["seibu-ikebukuro", "ikebukuro-parco", "esola-ikebukuro", "ikebukuro-pparco", "lumine-ikebukuro"];
  const strip = ({ elevation: _e, footprint: _f, ...row }: AtlasStore["floors"][number]) => row;
  const listings = (rows: readonly { tenants: readonly unknown[] }[]) => rows.reduce((n, f) => n + f.tenants.length, 0);

  it("lists every committed guide row low to high, each modeled floor once and verbatim, Tobu needing none", async () => {
    const stores = await loadStoreAtlas("ikebukuro", ikebukuro());
    expect(byId(stores, "tobu-ikebukuro").directoryFloors).toBeUndefined();
    expect(stores.filter(s => s.directoryFloors).map(s => s.id)).toEqual(dirStores);
    for (const id of dirStores) {
      const store = byId(stores, id), dir = store.directoryFloors!, rows = guide(id);
      // Source order sorted by the guide's own order (stable), so annex sections follow the main one.
      const sorted = rows.map((r, i) => ({ r, i })).sort((a, b) => a.r.order - b.r.order || a.i - b.i).map(({ r }) => r);
      expect(dir.map(f => f.level), id).toEqual(sorted.map(r => r.level));
      sorted.forEach((r, i) => {
        expect(dir[i]!.label, `${id} ${r.level}`).toEqual(r.label);
        expect(names(dir[i]!.tenants), `${id} ${r.level}`).toEqual(unique(r.tenants));
        expect(dir[i], `${id} ${r.level}`).toMatchObject({ coverage: r.tenant_coverage, source: r.source, read: r.read });
        expect(dir[i]!.tenants.every(t => t.ja && t.en && !t.paid), `${id} ${r.level}`).toBe(true);
      });
      for (const f of store.floors) {
        const at = dir.findIndex(d => d.level === f.level);
        expect(dir[at], `${id} ${f.level}`).toEqual(strip(f));
        expect(dir.filter(d => JSON.stringify(d) === JSON.stringify(strip(f))), `${id} ${f.level}`).toHaveLength(1);
      }
      expect(Object.keys(store).sort(), id).toEqual(["directoryFloors", "exitPoiId", "floors", "id", "name",
        ...(id === "esola-ikebukuro" ? ["namedExitPoiId"] : []), "poiId"]);
    }
  });

  it("adds 49 unmodeled rows and 424 searchable listings across the five stores", async () => {
    const stores = await loadStoreAtlas("ikebukuro", ikebukuro());
    const extra = Object.fromEntries(dirStores.map(id => {
      const s = byId(stores, id);
      return [id, [s.directoryFloors!.length - s.floors.length, listings(s.directoryFloors!) - listings(s.floors)] as [number, number]] as const;
    }));
    expect(extra).toEqual({
      "seibu-ikebukuro": [17, 136], "esola-ikebukuro": [8, 24], "lumine-ikebukuro": [9, 150],
      "ikebukuro-parco": [8, 95], "ikebukuro-pparco": [7, 19],
    });
    expect(Object.values(extra).reduce(([a, b], [c, d]) => [a + c, b + d], [0, 0])).toEqual([49, 424]);
  });

  it("finds Esola 7F 利久, Lumine 7F 無印良品, PARCO M2F, P'PARCO 8F and Seibu's annex B, 1F, 2F, 8F, 9F and RF rows as sourced", async () => {
    const stores = await loadStoreAtlas("ikebukuro", ikebukuro());
    const dir = (id: string, level: string) => byId(stores, id).directoryFloors!.filter(f => f.level === level);
    const [esola7] = dir("esola-ikebukuro", "7F");
    expect(esola7!.tenants).toContainEqual({ ja: "牛たん炭焼 利久", en: "牛たん炭焼 利久", zone: "1" });
    expect(esola7).toMatchObject({ coverage: "complete", read: "2026-11-22", source: "https://www.metropro-sc.jp/esola-ikebukuro/shop/index.jsp?bf=8" });
    expect(dir("esola-ikebukuro", "9F")[0]).toMatchObject({ coverage: "partial", source: "https://www.metropro-sc.jp/esola-ikebukuro/shop/gourmet/" });
    const [lumine7] = dir("lumine-ikebukuro", "7F");
    expect(lumine7!.tenants).toContainEqual({ ja: "無印良品", en: "無印良品", zone: "1" });
    expect(lumine7!.source).toBe("https://www.lumine.ne.jp/ikebukuro/floorguide/?area=area01store01&floor=7f");
    expect(byId(stores, "lumine-ikebukuro").directoryFloors!.map(f => f.level).at(-1)).toBe("10F");
    // M2F sits between 1F and 2F by the guide's order, not by parsing its name.
    const parco = byId(stores, "ikebukuro-parco").directoryFloors!.map(f => f.level);
    expect(parco.slice(2, 5)).toEqual(["1F", "M2F", "2F"]);
    expect(dir("ikebukuro-parco", "M2F")[0]!.tenants).toContainEqual({ ja: "プラザ", en: "PLAZA", zone: "3" });
    expect(dir("ikebukuro-pparco", "8F")[0]!.tenants).toEqual([{ ja: "ムラサキスポーツ", en: "MURASAKI SPORTS", zone: "1" }]);
    // Seibu: main building B2–7F, then the annex guide repeats B2–6F and adds 8F, 9F and RF.
    const seibu = byId(stores, "seibu-ikebukuro");
    const annex = "https://www.sogo-seibu.jp/ikebukuro/floor-guide/annex-bookstore";
    for (const level of ["B2", "B1", "1F"]) {
      const [main, side] = dir("seibu-ikebukuro", level);
      expect(main).toEqual(strip(floor(seibu, level)));
      expect(side!.source, level).toBe(annex);
    }
    expect(dir("seibu-ikebukuro", "B2")[1]).toEqual({ level: "B2", label: { ja: "別館・書籍館 駐車場", en: "Annex and bookstore parking" }, tenants: [], coverage: "unknown", source: annex, read: "2026-11-22" });
    expect(dir("seibu-ikebukuro", "1F")[1]).toEqual({
      level: "1F", label: { ja: "別館 無印良品・駐車場／旧書籍館", en: "Annex MUJI and parking · Former Book Wing" },
      tenants: [{ ja: "無印良品", en: "MUJI" }, { ja: "三省堂書店（2026年10月4日閉鎖）", en: "BOOKS SANSEIDO · closed 4 Oct 2026", zone: "書籍館" }], coverage: "partial", source: annex, read: "2026-12-23",
    });
    expect(dir("seibu-ikebukuro", "2F")[1]).toEqual({
      level: "2F", label: { ja: "別館 無印良品・薬局・駐車場", en: "Annex MUJI, pharmacy and parking" },
      tenants: [{ ja: "無印良品", en: "MUJI" }, { ja: "同仁堂薬局", en: "DOJINDO-PHARMACY" }, { ja: "免税手続きのご案内", en: "TAX REFUND COUNTER" }],
      coverage: "partial", source: annex, read: "2026-12-23",
    });
    expect(dir("seibu-ikebukuro", "7F")).toHaveLength(1);
    expect(dir("seibu-ikebukuro", "8F")).toEqual([{
      level: "8F", label: { ja: "別館 池袋コミュニティ・カレッジ", en: "Annex Ikebukuro Community College" },
      tenants: [{ ja: "池袋コミュニティ・カレッジ", en: "IKEBUKURO COMMUNITY COLLEGE" }], coverage: "partial", source: annex, read: "2026-12-23",
    }]);
    expect(dir("seibu-ikebukuro", "9F")).toEqual([{
      level: "9F", label: { ja: "別館 池袋コミュニティ・カレッジ", en: "Annex Ikebukuro Community College" },
      tenants: [], coverage: "unknown", source: annex, read: "2026-11-22",
    }]);
    expect(seibu.directoryFloors!.at(-1)).toMatchObject({ level: "RF", label: { en: "Annex rooftop tennis courts" }, tenants: [], coverage: "unknown" });
    // The 3D side is untouched.
    expect(levels(seibu)).toEqual(["B2", "B1", "1F"]);
  });

  it("leaves the directory out rather than guess", () => {
    const base = ikebukuro();
    const square = [[0, 0], [10, 0], [10, 10], [0, 10]] as const;
    const row = (level: string, order?: number) => ({ level, ...(order === undefined ? {} : { order }), label: { ja: level, en: level }, tenants: [{ ja: "店", en: "" }] });
    const layout = {
      input: { store: { id: "fake", name: { ja: "テスト", en: "Test" } }, poiId: "shop-ikb-tobudept", paidListings: { "2F": 1 } },
      floors: [row("1F")], height: () => 0, plate: () => ({ footprint: square }),
    };
    const dir = (rows: ReturnType<typeof row>[]) => atlasStores([layout], new Map(), [], base, new Map(), new Map([["fake", rows]]))[0]!.directoryFloors;
    expect(dir([row("1F", 1)])).toBeUndefined(); // all modeled
    expect(dir([row("1F", 1), row("2F")])).toBeUndefined(); // no order
    expect(dir([row("2F", 2), row("3F", 3)])).toBeUndefined(); // modeled level missing from the guide
    // Paid counts follow the level's first section only, as the modeled floors do.
    expect(dir([row("2F", 2), row("1F", 1), row("2F", 2)])).toEqual([
      { level: "1F", label: { ja: "1F", en: "1F" }, tenants: [{ ja: "店", en: "店" }] },
      { level: "2F", label: { ja: "2F", en: "2F" }, tenants: [{ ja: "店", en: "店", paid: true }] },
      { level: "2F", label: { ja: "2F", en: "2F" }, tenants: [{ ja: "店", en: "店" }] },
    ]);
  });
});

describe("Shinjuku store atlas", () => {
  it("leads with Takashimaya B1–14F and Keio, with Exit 4, Exit 3 and Exit 1 approaches", async () => {
    const bundle = shinjuku();
    const stores = await loadStoreAtlas("shinjuku", bundle);
    const rest = sjkRollout.stores.map(s => s.id).filter(id => id !== "takashimaya-shinjuku" && id !== "keio-shinjuku");
    expect(stores.map(s => s.id)).toEqual(["takashimaya-shinjuku", "keio-shinjuku", ...rest]);
    const takashimaya = stores[0]!, keio = stores[1]!;
    expect(levels(takashimaya)).toEqual(["B1", ...Array.from({ length: 14 }, (_, i) => `${i + 1}F`)]);
    expect(levels(keio)).toEqual(["B1", "MB", "1F", "2F", "3F", "4F", "5F", "6F", "7F", "8F", "RF"]);
    const street = sjkRollout.stores.find(s => s.id === "keio-shinjuku")!.entrance.elevation;
    expect(floor(keio, "1F").elevation).toBeCloseTo(street, 6);
    expect(floor(keio, "MB").elevation).toBeCloseTo(street - 3.2, 6);
    expect(floor(keio, "8F").elevation).toBeCloseTo(street + 7 * 4.1, 6);
    expect(floor(keio, "RF").elevation).toBeCloseTo(street + 36, 6);
    for (const store of [takashimaya, keio]) {
      const row = sjkRollout.stores.find(s => s.id === store.id)!;
      for (const f of store.floors) expect(f.footprint, `${store.id} ${f.level}`).toEqual(row.footprint);
      for (const source of sourceFloors(sjkFloors, store.id)) {
        const shown = floor(store, source.level).tenants;
        if (store === keio && source.level === "1F") {
          // Reconstruct the directory independently of the scene's alias list.
          const expected = new Map(sjkFloors.slotOrders["keio-shinjuku-1階"].map(r => [r.name.normalize("NFKC"), r.name]));
          for (const extra of ["レインシューズ", "ベティクラブ", "モード・エ・ジャコモ", "ストロバー"]) expected.set(extra, extra);
          expect(source.tenants).toHaveLength(113);
          expect(shown).toHaveLength(104);
          expect(keys(shown)).toEqual(keys(source.tenants.flatMap(t => {
            const ja = expected.get(t.ja.normalize("NFKC"));
            return ja ? [{ ja, en: ja === "サボン" ? "SABON" : t.en }] : [];
          })));
        } else expect(names(shown)).toEqual(unique(source.tenants));
      }
    }
    // Same exits as the app's provisional nearest-exit table; each from the rollout approach exitNode.
    expect(exitsOf(stores)).toEqual({
      "takashimaya-shinjuku": "poi:exit:4", "newoman-shinjuku": "poi:exit:3",
      ...Object.fromEntries(rest.filter(id => id !== "newoman-shinjuku").map(id => [id, "poi:exit:1"])),
      "keio-shinjuku": "poi:exit:1",
    });
    expectIntegrity(stores, bundle);
  });

  it("lists NEWoMan 2F once with every directory section, paid side included once", async () => {
    const stores = await loadStoreAtlas("shinjuku", shinjuku());
    const newoman = byId(stores, "newoman-shinjuku");
    expect(levels(newoman).filter(l => l === "2F")).toHaveLength(1);
    const sections = sourceFloors(sjkFloors, "newoman-shinjuku").filter(f => f.level === "2F");
    expect(sections.length).toBeGreaterThan(1);
    const atlas = keys(floor(newoman, "2F").tenants);
    expect(new Set(atlas)).toEqual(new Set(unique(sections.flatMap(s => s.tenants))));
    expect(floor(newoman, "M2").elevation).toBeGreaterThan(floor(newoman, "1F").elevation);
    expect(floor(newoman, "2F").elevation).toBeGreaterThan(floor(newoman, "M2").elevation);
  });

  it("marks NEWoMan 2F's inside-gates listings paid, keeps outside-gates ones, and refs each section separately", async () => {
    const newoman = byId(await loadStoreAtlas("shinjuku", shinjuku()), "newoman-shinjuku");
    const f = floor(newoman, "2F");
    const sections = sourceFloors(sjkFloors, "newoman-shinjuku").filter(s => s.level === "2F") as unknown as { label: AtlasText; source: string; tenant_coverage: string; tenants: AtlasText[] }[];
    const inside = sections.find(s => s.label.en === "Inside ticket gates")!, outside = sections.find(s => s.label.en === "Outside ticket gates")!;
    const paid = f.tenants.filter(t => t.paid);
    expect(paid.map(t => t.ja)).toEqual(inside.tenants.map(t => t.ja));
    expect(paid.every(t => t.zone)).toBe(true);
    const free = f.tenants.filter(t => !t.paid);
    for (const t of outside.tenants) expect(free.some(x => x.ja === t.ja && x.en === (t.en || t.ja)), t.ja).toBe(true);
    expect(f.tenants.some(t => t.zone === "MAP｜1")).toBe(true);
    expect(f.refs).toEqual(sections.map(s => ({ label: { ja: s.label.ja, en: s.label.en }, source: s.source })));
    expect(new Set(f.refs!.map(r => r.source)).size).toBe(sections.length);
    expect(f.source).toBeUndefined();
    expect(f.coverage).toBe("complete");
    expect(f.read).toBe("2026-11-22");
    expect(floor(newoman, "1F").refs).toBeUndefined();
  });

  it("carries Takashimaya's partial coverage, source and read date", async () => {
    const takashimaya = byId(await loadStoreAtlas("shinjuku", shinjuku()), "takashimaya-shinjuku");
    const src = sourceFloors(sjkFloors, "takashimaya-shinjuku") as unknown as { level: string; tenant_coverage: string; source: string; read: string }[];
    for (const level of ["B1", "1F", "2F"]) {
      const row = src.find(r => r.level === level)!;
      expect(row.tenant_coverage).toBe("partial");
      expect(floor(takashimaya, level)).toMatchObject({ coverage: "partial", source: row.source, read: row.read });
      expect(floor(takashimaya, level).source).toMatch(/^https:\/\//);
    }
  });

  it("maps the same exits against the preview bundle and drops an unconfirmed one", async () => {
    const base = shinjuku();
    const preview = depatoPreviewBundle(base);
    const stores = await loadStoreAtlas("shinjuku", preview);
    expect(exitsOf(stores)).toEqual(exitsOf(await loadStoreAtlas("shinjuku", base)));
    expectIntegrity(stores, preview);
    const exit4 = base.pois.find(p => p.id === "poi:exit:4")!;
    const missing = await loadStoreAtlas("shinjuku", { ...base, nodes: base.nodes.filter(n => !exit4.connectorNodeIds.includes(n.id)) });
    expect(byId(missing, "takashimaya-shinjuku").exitPoiId).toBeNull();
    expect(byId(missing, "keio-shinjuku").exitPoiId).toBe("poi:exit:1");
  });
});

describe("store atlas guards", () => {
  it("returns nothing for stations without modeled stores", async () => {
    expect(await loadStoreAtlas("_synthetic-demo", ikebukuro())).toEqual([]);
    expect(await loadStoreAtlas("toString", ikebukuro())).toEqual([]);
  });

  it("drops non-finite, degenerate and duplicate floor planes and sorts low to high", () => {
    const base = ikebukuro();
    const square = [[0, 0], [10, 0], [10, 10], [0, 10]] as const;
    const plates: Record<string, readonly (readonly [number, number])[]> = {
      "2F": square, "1F": square, B1: square, NaN: square, Line: [[0, 0], [10, 0]], Flat: [[0, 0], [5, 0], [10, 0]],
      Hole: [[0, 0], [Number.NaN, 0], [10, 10]], Twin: square,
    };
    const heights: Record<string, number> = { "2F": 4.5, "1F": 0, B1: -4.5, NaN: Number.NaN, Line: 9, Flat: 13.5, Hole: 18, Twin: 4.5 };
    const tenant = { ja: "店", en: "" };
    const layout = {
      input: { store: { id: "fake", name: { ja: "テスト", en: "Test" } }, poiId: "shop-ikb-tobudept" },
      floors: ["2F", "1F", "B1", "1F", "NaN", "Line", "Flat", "Hole", "Twin"].map(level => ({ level, label: { ja: level, en: level }, tenants: [tenant, tenant] })),
      height: (level: string) => heights[level]!,
      plate: (level: string) => ({ footprint: plates[level]! }),
    };
    const [store] = atlasStores([layout, layout], new Map([["fake", "x18"]]), [], base);
    expect(levels(store!)).toEqual(["B1", "1F", "2F"]);
    expect(floor(store!, "1F").tenants).toEqual([{ ja: "店", en: "店" }]);
    expect(store!.exitPoiId).toBe("exit-18");
    expect(atlasStores([{ ...layout, floors: [] }], new Map(), [], base)).toEqual([]);
  });

  it("keeps station data out of the cold boot", () => {
    const source = readFileSync(new URL("./storeAtlas.ts", import.meta.url), "utf8");
    expect(source.match(/^import\s+(?!type\b).*$/gm) ?? []).toEqual([]);
    expect(source).toContain('import("../../../../stations/shinjuku/scene/depato.ts")');
    expect(source).toContain('import("../../../../stations/ikebukuro/scene/depato/pilot.ts")');
    expect(source).toContain('import("../../../../stations/ikebukuro/data/depato-floors.json")');
  });
});
