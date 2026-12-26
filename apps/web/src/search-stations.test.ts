// Core search regression on a real station (#106): the expected-results tables of
// docs/stations/shinjuku/search-expected.md, run against the real `createSearchIndex` over the Shinjuku (E27) bundle
// as the explorer loads it (the station's gteki/ contract files through parseStationFiles). It lives in apps/web
// because the web app is the layer that already depends on stations; packages/search stays station-free. A ranking
// change in packages/search that breaks a row of the doc fails here; the doc, not this file, is the source of a row.
import { describe, expect, it } from "vitest";
import { parseStationFiles } from "@gteki/schema";
import { createSearchIndex } from "@gteki/search";
import manifest from "../../../stations/shinjuku/gteki/station.json" with { type: "json" };
import graph from "../../../stations/shinjuku/gteki/graph.json" with { type: "json" };
import pois from "../../../stations/shinjuku/gteki/pois.json" with { type: "json" };
import ikbManifest from "../../../stations/ikebukuro/gteki/station.json" with { type: "json" };
import ikbGraph from "../../../stations/ikebukuro/gteki/graph.json" with { type: "json" };
import ikbPois from "../../../stations/ikebukuro/gteki/pois.json" with { type: "json" };

const parsed = parseStationFiles(manifest, graph, pois);
if (!parsed.ok) throw new Error(`Shinjuku station files failed validation: ${parsed.issues.filter((i) => i.level === "error").map((i) => i.message).join("; ")}`);
const index = createSearchIndex(parsed.bundle);
const hits = (q: string) => index.search(q, { limit: 20 });
/** A name or alias match, not ranker fuzz: the doc counts only hits with score >= 30. */
const STRONG = 30;
const strong = (q: string) => hits(q).filter((h) => h.score >= STRONG);
const ids = (list: { poi: { id: string } }[]) => list.map((h) => h.poi.id).sort();

const P = "poi:platform:oedo";
const exit = (...n: number[]) => n.map((k) => `poi:exit:${k}`);
const ALL_EXITS = exit(1, 2, 3, 4, 5, 6);

/**
 * One row per query of the doc. `top`: a single id is the first hit; a list is the set of strong hits (the doc's
 * "all six exits", "exits 1-4", ...). `score`: the score the doc states for the first hit (or for every hit of a set).
 * `among`: the id is one of the strong hits (the doc says another POI also matches). `order`: strong hits in this
 * order, tiers given as sets.
 */
type Case =
  | { q: string; top: string | string[]; score?: number; note?: string }
  | { q: string; among: string; note?: string }
  | { q: string; order: { ids: string[]; score?: number }[]; note?: string };

const CASES: Case[] = [
  // Station-name anchor
  ...["新宿", "新宿駅", "しんじゅく", "シンジュク", "Shinjuku", "shinjuku station", "shinjuku eki", "E27", "e27",
    "大江戸線", "都営大江戸線", "Oedo", "oedo line", "Toei Oedo Line", "新宿站", "大江戶線", "都營大江戶線", "ホーム", "月台"]
    .map((q): Case => ({ q, top: P })),
  // Exits
  ...["でぐち", "deguchi"].map((q): Case => ({ q, top: ALL_EXITS, score: 105, note: "generic aliases on every exit" })),
  { q: "出口 地上", top: exit(1, 2, 3, 4), score: 85, note: "prefix of the ja name" },
  { q: "street level", top: exit(1, 2, 3, 4) },
  { q: "出口 地下1階", top: exit(5, 6) },
  { q: "exit B1", top: exit(5, 6) },
  { q: "屋根あり", top: "poi:exit:1" },
  { q: "roofed", top: "poi:exit:1" },
  { q: "階段", top: exit(1, 4, 5) },
  { q: "stairs", order: [{ ids: exit(5), score: 75 }, { ids: exit(1, 4), score: 65 }], note: "suffix, then the other stairs exits" },
  ...["escalator", "エスカレーター", "手扶梯"].map((q): Case => ({ q, top: "poi:exit:4" })),
  { q: "exit street level south elevator", top: "poi:exit:3", score: 105 },
  { q: "出口 地面 北側", top: "poi:exit:1" },
  { q: "出口 地面 西北側", top: "poi:exit:2" },
  { q: "でぐち ちじょう きたがわ", top: "poi:exit:1" },
  { q: "deguchi kita-gawa", among: "poi:exit:1", note: "exit 5 also matches: it is also on the north side" },
  { q: "northwest", order: [{ ids: ["poi:exit:2", "poi:gate:1"], score: 65 }] },
  // #501: this printed exit name belongs to a search-only WP4 exit; the Metro A10–A18 exits follow at 40 through
  // the number, below the exact match.
  { q: "A1出口", top: "poi:toei-exit:a1", score: 100, note: "printed name of the search-only Toei exit" },
  // Facilities
  ...["トイレ", "廁所", "toilet"].map((q): Case => ({ q, top: ["poi:toilet:1", "poi:toilet:2", "poi:toilet:3"] })),
  ...["電梯", "elevator", "エレベーター"].map((q): Case => ({
    q, order: [{ ids: ["poi:elevator:1", "poi:elevator:2", "poi:elevator:3"] }, { ids: ["poi:exit:3"] }], note: "exit 3's name says elevator",
  })),
  ...["剪票口", "gate"].map((q): Case => ({ q, top: ["poi:gate:1", "poi:gate:2", "poi:gate:3"] })),
];

/** Negative cases: no hit with score >= 30 (other operators, other stations, 屋根なし). */
const NO_STRONG_HIT = ["JR新宿", "Yamanote", "東京メトロ", "Tokyo Metro", "都営新宿線", "屋根なし"];
/** #501: the WP4 line POIs (Toei exits, Metro M08 exits/lifts/escalators): printed names, facts-only, no route. */
const WP4_SOURCES = new Set([
  "tokyometro-shinjuku-station-2026-10",
  "tokyometro-shinjuku-accessibility-2026-10",
  "tokyometro-shinjuku-yardmap-print-2026-10",
  "toei-shinjuku-station-2026-10",
]);
/** #526: the facts-only English line-alias source adds M08 / "Marunouchi Line" to a POI without changing its own source. */
const LINE_ALIAS_SOURCE = "tokyometro-shinjuku-station-en-2026-10";
const RENAMED_JR_GATES = new Set([5, 7, 8, 9, 10].map((id) => `poi:jreast-gate:${id}`));
// Non-empty: `every` is true for an empty source list, which would class an unsourced POI as WP4.
const isWp4 = (p: { category: string; evidence: { sourceIds: string[] } }) =>
  p.category !== "shop" &&
  p.evidence.sourceIds.length > 0 &&
  p.evidence.sourceIds.every((id) => WP4_SOURCES.has(id) || id === LINE_ALIAS_SOURCE);
/**
 * #411: other operators' names match only search-only POIs (no connector, so never routable): the S03 names, since
 * #214 the merchant listings and, since #501, the WP4 line POIs. Every strong hit must be one of them; the E27
 * platform must not be among them.
 */
const SEARCH_ONLY = ["新南改札", "JR新南改札", "JR", "山手線", "中央線", "京王", "京王線", "小田急", "小田急線", "丸ノ内線", "西口", "南口", "東口", "新宿西口"];
/** The doc's stronger rule for these: no hit at all, not even fuzz. */
const NO_HIT = ["Yamanote", "都営新宿線"];

describe("core search on the real Shinjuku POIs (docs/stations/shinjuku/search-expected.md)", () => {
  it("loads the bundle the explorer loads, without validation errors", () => {
    expect(parsed.issues.filter((i) => i.level === "error")).toEqual([]);
    expect(parsed.bundle.pois.some((p) => p.id === P)).toBe(true);
  });

  it.each(CASES.map((c) => [c.q, c] as const))("%s", (_q, c) => {
    const s = strong(c.q);
    if ("top" in c) {
      if (typeof c.top === "string") {
        expect(hits(c.q)[0]?.poi.id).toBe(c.top);
        if (c.score !== undefined) expect(hits(c.q)[0]?.score).toBe(c.score);
      } else {
        expect(ids(s)).toEqual([...c.top].sort());
        if (c.score !== undefined) expect(s.map((h) => h.score)).toEqual(c.top.map(() => c.score));
      }
    } else if ("among" in c) {
      expect(s.map((h) => h.poi.id)).toContain(c.among);
    } else {
      let at = 0;
      for (const tier of c.order) {
        const part = s.slice(at, at + tier.ids.length);
        expect(ids(part)).toEqual([...tier.ids].sort());
        if (tier.score !== undefined) expect(part.map((h) => h.score)).toEqual(tier.ids.map(() => tier.score));
        at += tier.ids.length;
      }
    }
  });

  it("the reverse word order 地下1階 出口 returns nothing", () => {
    expect(hits("地下1階 出口")).toEqual([]);
  });

  it.each(NO_STRONG_HIT)("%s returns no strong hit", (q) => {
    expect(strong(q)).toEqual([]);
  });

  it.each(["3番出口", "Exit 3"])("%s means Toei exit 3, never the internal E27 id", (q) => {
    const results = strong(q);
    expect(results[0]).toMatchObject({ poi: { id: "poi:toei-exit:3", connectorNodeIds: [] }, score: 100, routable: false });
    expect(results[0]!.poi.notes!.find(n => n.lang === "ja")!.text).toContain("都営地下鉄");
    expect(results.map(h => h.poi.id)).not.toContain("poi:exit:3");
  });

  it("keeps the six E27 exits first for exit, then only the 37 signed exits", () => {
    const results = index.search("exit", { limit: 100 });
    expect(results.slice(0, 6).map(h => [h.poi.id, h.score, h.routable])).toEqual(ALL_EXITS.map(id => [id, 105, true]));
    const signed = results.slice(6);
    const recorded = pois.pois.filter(p => p.category === "exit" && isWp4(p));
    expect(recorded).toHaveLength(37);
    expect(ids(signed)).toEqual(recorded.map(p => p.id).sort());
    // Toei has explicit English aliases. Metro matches the category and printed code.
    expect(signed.map(h => h.score)).toEqual([...Array(9).fill(80), ...Array(28).fill(24)]);
    for (const h of signed) {
      expect(h.score, h.poi.id).toBe(h.poi.id.startsWith("poi:toei-exit:") ? 80 : 24);
      expect(h.routable, h.poi.id).toBe(false);
      expect(h.poi.connectorNodeIds, h.poi.id).toEqual([]);
    }
  });

  // #501: A1出口 is the printed name of the search-only Toei exit poi:toei-exit:a1; it also matches the Metro
  // A10–A18 exits at 40 through the number (search-expected.md). Nothing here is routable.
  it("A1出口 returns the printed WP4 exit first and only search-only POIs", () => {
    const s = strong("A1出口");
    expect(s.length).toBeGreaterThan(0);
    expect(hits("A1出口")[0]?.poi.id).toBe("poi:toei-exit:a1");
    expect(hits("A1出口")[0]?.score).toBe(100);
    for (const h of s) expect(h.poi.connectorNodeIds, h.poi.id).toEqual([]);
  });

  // #411/#501: S03 and WP4 names that contain 出口 or 改札 also match (search only). The E27 hits stay as the doc
  // has them.
  it.each([
    ["出口", ALL_EXITS],
    ["改札", ["poi:gate:1", "poi:gate:2", "poi:gate:3"]],
  ] as const)("%s keeps the E27 hits and adds only search-only S03 and WP4 POIs", (q, e27Ids) => {
    const s = strong(q);
    const isSearchOnlyHit = (h: { poi: { category: string; evidence: { sourceIds: string[] } } }) =>
      h.poi.evidence.sourceIds.includes("tokyo-s03-zip") || isWp4(h.poi);
    const e27 = s.filter((h) => !isSearchOnlyHit(h));
    expect(ids(e27)).toEqual([...e27Ids].sort());
    for (const h of s.filter(isSearchOnlyHit)) expect(h.poi.connectorNodeIds, h.poi.id).toEqual([]);
    // Search-only hits never push a routable E27 hit down: every E27 hit ranks before the first search-only hit.
    const firstSearchOnly = s.findIndex(isSearchOnlyHit);
    const lastE27 = s.map((h) => !isSearchOnlyHit(h)).lastIndexOf(true);
    expect(firstSearchOnly, `${q}: search-only hits are expected`).toBeGreaterThanOrEqual(0);
    expect(firstSearchOnly, q).toBeGreaterThan(lastE27);
    if (q === "出口") expect(e27.map((h) => h.score)).toEqual(e27Ids.map(() => 105));
  });

  /**
   * #214: a merchant directory listing whose printed name contains the operator matches these queries too
   * (小田急百貨店 新宿店, ミスターミニット 新宿東口店, 京王百貨店 from #539). Such a hit is a shop POI: one
   * facts-only directory source, no connector and no route, exactly like an S03 name.
   */
  const SHOP_ONLY_HITS: Record<string, string[]> = {
    小田急: ["shop-sjk-odakyudept", ...["001", "002", "003", "010", "011", "013", "014", "018"].map((n) => `shop-sjk-rec-${n}`)],
    東口: ["shop-sjk-metro-004"],
    京王: ["shop-sjk-keio", ...["004", "007", "008", "009", "012", "016", "017"].map((n) => `shop-sjk-rec-${n}`)],
  };

  it.each(SEARCH_ONLY)("%s returns only search-only POIs (S03 names, merchant listings and WP4 line POIs; no route)", (q) => {
    const s = strong(q);
    const shops = SHOP_ONLY_HITS[q] ?? [];
    expect(s.length).toBeGreaterThan(0);
    expect(ids(s.filter((h) => h.poi.category === "shop")), q).toEqual([...shops].sort());
    for (const h of s) {
      // Neither an S03 name, a WP4 line name nor a merchant listing is ever routable.
      expect(h.poi.connectorNodeIds, h.poi.id).toEqual([]);
      if (h.poi.category === "shop") {
        // Only the recorded listing may appear, and it cites its own single directory source.
        expect(shops, `${q}: unexpected shop hit ${h.poi.id}`).toContain(h.poi.id);
        expect(h.poi.evidence.sourceIds, h.poi.id).toHaveLength(1);
      } else if (h.poi.id.startsWith("poi:sep-")) {
        expect(h.routable).toBe(false);
      } else if (h.poi.id === "poi:jreast-gate:2") {
        expect(h.poi.evidence.sourceIds, h.poi.id).toEqual(["tokyo-s03-zip", "itmedia-nlab-shinjuku-shinminami-2016-03-08"]);
      } else if (RENAMED_JR_GATES.has(h.poi.id)) {
        // #2512 retains the original name alongside the evidence for the current gate name.
        expect(h.poi.evidence.sourceIds, h.poi.id).toEqual(["tokyo-s03-zip", "impress-watch-shinjuku-gates-2020-06-02"]);
      } else {
        // Other S03 names cite the S03 dataset. A WP4 line name cites only its operator sources (station
        // page, plus the yard map for a Metro exit). Either may also cite the facts-only English line-alias
        // source (#526), which adds the M08 / Marunouchi Line aliases to those POIs.
        const sources = h.poi.evidence.sourceIds.filter((id) => id !== LINE_ALIAS_SOURCE);
        // The alias source never replaces the original citation: every hit still cites its S03 or WP4 source.
        expect(sources.length, `${h.poi.id}: cites no original source`).toBeGreaterThan(0);
        if (sources.includes("tokyo-s03-zip")) expect(sources, h.poi.id).toEqual(["tokyo-s03-zip"]);
        else for (const id of sources) expect(WP4_SOURCES.has(id), `${h.poi.id}: unexpected source ${id}`).toBe(true);
      }
    }
    expect(s.filter((h) => h.poi.category !== "shop").length, `${q}: the search-only names are still expected`).toBeGreaterThan(0);
  });

  it.each(NO_HIT)("%s returns no hit at all", (q) => {
    expect(hits(q)).toEqual([]);
  });
});

describe("English queries after the verbatim-name audit (#595)", () => {
  const ikb = parseStationFiles(ikbManifest, ikbGraph, ikbPois);
  if (!ikb.ok) throw new Error("Ikebukuro station files failed validation");
  const ikbIndex = createSearchIndex(ikb.bundle);
  const ikbIds = (q: string) => ikbIndex.search(q, { limit: 20 }).filter((h) => h.score >= STRONG).map((h) => h.poi.id);

  it("still finds lockers and Metro gates that have no English name", () => {
    expect(ikbIds("Coin lockers").filter((id) => id.startsWith("locker-ikb-tobudept-"))).toEqual(expect.arrayContaining(["locker-ikb-tobudept-001", "locker-ikb-tobudept-007"]));
    expect(ikbIds("Marunouchi")).toContain("metro-m-central-west-gate");
    expect(ikbIds("West Gate")).toContain("metro-m-central-west-gate");
    expect(ikbIds("Marunouchi Line Central Passage West Gate")).toContain("metro-m-central-west-gate");
  });
});
