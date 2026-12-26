import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { createSearchIndex } from "@gteki/search";
import type { Poi } from "@gteki/schema";
import { loadShinjukuBundle } from "../data/bundle.ts";
import planJson from "../data/plan.json" with { type: "json" };
import approxPositions from "../sources/s03-approx-positions.json" with { type: "json" };
import facilitiesBatch from "../../../docs/research/merchants/shinjuku-toei-facilities.json" with { type: "json" };
import recoveryBatch from "../../../docs/research/merchants/shinjuku-recovery-batch1.json" with { type: "json" };
import deptStores from "../../../docs/research/merchants/shinjuku-dept-stores.json" with { type: "json" };
import odakyuDept from "../../../docs/research/merchants/shinjuku-odakyu-dept.json" with { type: "json" };

/**
 * Search truth for the Shinjuku (E27) POIs (issue #106): names are distinct, nothing in a name or
 * alias is invented, facilities trace to the GSI facility points, and the expected-results table
 * (docs/stations/shinjuku/search-expected.md) holds against the real search index.
 */
const { bundle, issues } = loadShinjukuBundle();
const pois = bundle.pois;
const floors = new Map(bundle.floors.map((f) => [f.id, f]));
const nodes = new Map(bundle.nodes.map((n) => [n.id, n]));
const text = (p: Poi, lang: string) => p.names.find((n) => n.lang === lang)?.text;
const description = (p: Poi, lang: string) => p.descriptions?.find((n) => n.lang === lang)?.text;
const byCategory = (c: string) => pois.filter((p) => p.category === c);
/** #411: search-only line POIs cite tokyo-s03-zip and nothing else. */
const S03_SOURCE = "tokyo-s03-zip";
// #2512: Impress Watch, 2020-06-02 JST, https://www.watch.impress.co.jp/docs/news/1256405.html
const jrSource = (id: string) => id === "poi:jreast-gate:2"
  ? "itmedia-nlab-shinjuku-shinminami-2016-03-08" // https://nlab.itmedia.co.jp/cont/articles/3252664/
  : "impress-watch-shinjuku-gates-2020-06-02";
const jrDirections = new Map([
  ["poi:jreast-platform:14", ["JR山手線 渋谷方面", "JR山手線 品川方面"]],
  ["poi:jreast-platform:15", ["JR山手線 池袋方面", "JR山手線 上野方面"]],
]);
const jrGates = new Map([
  ["poi:jreast-gate:2", "新南改札"],
  ["poi:jreast-gate:9", "東改札"],
  ["poi:jreast-gate:10", "西改札"],
  ["poi:jreast-gate:5", "中央東改札"],
  ["poi:jreast-gate:7", "南改札"],
  ["poi:jreast-gate:8", "東南改札"],
]);
const isS03 = (p: Poi) => p.evidence.sourceIds.includes(S03_SOURCE);
/** #214: facts-only merchant listings (shops). Search-only like S03, but with their own directory sources. */
const isShop = (p: Poi) => p.category === "shop";
/** #501: WP4 line POIs (Toei station exits, Metro M08 exits/lifts/escalators), facts-only and search-only. */
const WP4_SOURCES = new Set([
  "tokyometro-shinjuku-station-2026-10",
  "tokyometro-shinjuku-accessibility-2026-10",
  "tokyometro-shinjuku-yardmap-print-2026-10",
  "toei-shinjuku-station-2026-10",
  // Line-code and English line-name aliases on the Marunouchi POIs (M08 / Marunouchi Line).
  "tokyometro-shinjuku-station-en-2026-10",
]);
// Non-empty: `every` is true for an empty source list, which would class an unsourced POI as WP4 and skip the E27 checks.
const isWp4 = (p: Poi) => p.category !== "shop" && p.evidence.sourceIds.length > 0 && p.evidence.sourceIds.every((id) => WP4_SOURCES.has(id));
/** The E27 (Toei NWD / station map / GSI) POIs: everything the station itself evidences. */
const isSeparate = (p: Poi) => p.id.startsWith("poi:sep-");
const isDirectoryFacility = (p: Poi) => p.evidence.sourceIds.includes("toei-sjk-facilities-2026-09");
const isE27 = (p: Poi) => !isDirectoryFacility(p) && !isS03(p) && !isShop(p) && !isWp4(p) && !isSeparate(p);
const exits = pois.filter((p) => p.category === "exit" && isE27(p));

interface PlanFacility { id: string; category: string; x: number; y: number }
const plan = planJson as unknown as { levels: { label: string; ordinal: number; floorId: string; facilities: PlanFacility[]; spaces: { category: string; rings: Pt[][] }[] }[] };
const facilities = plan.levels.flatMap((lv) => lv.facilities.map((f) => ({ ...f, level: lv.label, ordinal: lv.ordinal })));
const near = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);

describe("POI names", () => {
  it("passes the shared contract validator with no errors", () => {
    expect(issues.filter((i) => i.level === "error")).toEqual([]);
  });

  it("gives every E27 POI a unique ja name and en description, and every S03 or shop POI one ja name", () => {
    // #411: S03 search-only POIs carry a ja name only (copied as printed; no English is invented).
    // #214: merchant listings are printed names too; they carry no invented English either.
    const e27 = pois.filter(isE27);
    for (const p of pois.filter(isShop)) expect(text(p, "ja"), p.id).toBeTruthy();
    for (const lang of ["ja", "en"]) {
      const names = e27.map((p) => lang === "en" ? description(p, lang) : text(p, lang));
      expect(names.every(Boolean), lang).toBe(true);
      expect(new Set(names).size, lang).toBe(names.length);
    }
    const s03Ja = pois.filter(isS03).map((p) => text(p, "ja"));
    expect(s03Ja.every(Boolean)).toBe(true);
    // the source lists two gates under one name (S03 has two entities with this name); kept as printed.
    // Asserted by id: S03 names stay out of Apache-2.0 files.
    const s03 = pois.filter(isS03);
    expect(s03.filter((p, i) => s03Ja.indexOf(s03Ja[i]) !== s03Ja.lastIndexOf(s03Ja[i])).map((p) => p.id)).toEqual(["poi:keio-gate:1", "poi:keio-gate:2"]);
    for (const lang of ["ja", "en", "zh-Hant"]) {
      const names = e27.map((p) => text(p, lang)).filter(Boolean);
      expect(new Set(names).size, lang).toBe(names.length);
    }
  });

  it("keeps the level in every exit name (a B1 exit never says street level)", () => {
    for (const p of exits) {
      const ordinal = floors.get(p.floorId!)!.ordinal!;
      const ja = text(p, "ja")!, en = description(p, "en")!;
      if (ordinal >= 0) {
        expect(ja, p.id).toMatch(/地上/);
        expect(en, p.id).toMatch(/street level/);
      } else {
        expect(ja, p.id).toContain(`地下${-ordinal}階`);
        expect(en, p.id).toContain(`B${-ordinal}`);
        expect(`${ja} ${en}`, p.id).not.toMatch(/地上|street/i);
      }
    }
  });

  it("never shows a number that could be read as an official exit number", () => {
    // Official exit numbers are a coverage gap (gap:exit-numbers); the only digit allowed is the level itself.
    expect(bundle.coverage.gaps.some((g) => g.id === "gap:exit-numbers")).toBe(true);
    for (const p of exits) {
      const ja = text(p, "ja")!.replace("地下1階", ""), en = description(p, "en")!.replace("B1", "");
      expect(ja, p.id).not.toMatch(/[0-9０-９]|番|第|No\./);
      expect(en, p.id).not.toMatch(/[0-9]|#|\bno\.|\bnumber\b/i);
      for (const a of p.aliases) {
        const t = a.text.replace(/地下1階|地下1樓|ちかいっかい|chika ikkai|underground level B1/gi, "");
        expect(t, `${p.id} ${a.text}`).not.toMatch(/[0-9０-９]|番|第|#|\bno\./i);
      }
      expect(p.evidence.note, p.id).toContain("not official exit numbers");
    }
  });

  it("builds every exit name from descriptors recomputed here from coordinates, plan.json and the graph", () => {
    // Nothing is read back out of the names: level, compass, adjacent space and roof come from the
    // POI position, the node centroid, plan.json spaces and the E27 link roof attribute.
    for (const p of exits) {
      const d = describeExit(p);
      const wordsJa = d.spaces.map((c) => SPACE_BY_CATEGORY[c]!.ja).join("と");
      const wordsEn = d.spaces.map((c) => SPACE_BY_CATEGORY[c]!.en).join(" and ");
      const ja = [d.street ? "地上" : "地下1階", `${COMPASS_BY_EN[d.compass]!.ja}側`, ...(wordsJa ? [`${wordsJa}に隣接`] : []), ...(d.roof ? [d.roof === "roofed" ? "屋根あり" : "屋根なし"] : [])].join("・");
      const en = [d.street ? "street level" : "underground level B1", `${d.compass} side`, ...(wordsEn ? [`next to ${wordsEn}`] : []), ...(d.roof ? [d.roof === "roofed" ? "roofed" : "no roof"] : [])].join(", ");
      expect(text(p, "ja"), p.id).toBe(`出口（${ja}）`);
      expect(description(p, "en"), p.id).toBe(`Exit (${en})`);
      if (!d.street) expect(d.roof, p.id).toBeNull();
      expect(p.evidence.method, p.id).toContain("E27 屋根の有無");
    }
    // The descriptors tell all six exits apart.
    expect(new Set(exits.map((p) => JSON.stringify(describeExit(p)))).size).toBe(exits.length);
  });

  it("says roofed / no roof only when every nearby E27 link agrees and none is 不明 (99)", () => {
    const byId = Object.fromEntries(exits.map((p) => [p.id, describeExit(p)]));
    // exit 4: its 3 m approach link is roof=1 (なし) but the stair link 0.8 m away and the escalator link 1.1 m away are roof=2 (あり)
    expect(byId["poi:exit:4"]!.roofCodes).toEqual([1, 2]);
    expect(byId["poi:exit:4"]!.roof).toBeNull();
    expect(text(exits.find((p) => p.id === "poi:exit:4")!, "ja")).not.toMatch(/屋根/);
    expect(byId["poi:exit:2"]!.roof).toBeNull(); // open approach link at 1.4 m, roofed links at 1.0 m and 1.3 m
    expect(byId["poi:exit:1"]!.roof).toBe("roofed");
    for (const d of Object.values(byId)) if (d.street && d.roof) expect(d.roofCodes).toHaveLength(1);
    for (const d of Object.values(byId)) if (d.roofCodes.includes(99)) expect(d.roof).toBeNull();
  });
});

const ROOF_RADIUS_M = 1.5, ADJACENT_RADIUS_M = 0.5;
const SPACE_BY_CATEGORY: Record<string, { ja: string; en: string }> = {
  B021: { ja: "階段", en: "stairs" }, B022: { ja: "エレベーター", en: "elevator" }, B023: { ja: "エスカレーター", en: "escalator" }, B029: { ja: "通路/コンコース", en: "walkway/concourse" },
};
const SECTORS = [["north", "北"], ["northeast", "北東"], ["east", "東"], ["southeast", "南東"], ["south", "南"], ["southwest", "南西"], ["west", "西"], ["northwest", "北西"]] as const;
const COMPASS_BY_EN = Object.fromEntries(SECTORS.map(([en, ja]) => [en, { ja }])) as Record<string, { ja: string }>;
type Pt = { x: number; y: number };
const segDist = (p: Pt, a: Pt, b: Pt) => {
  const dx = b.x - a.x, dy = b.y - a.y;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(a.x + t * dx - p.x, a.y + t * dy - p.y);
};
const ringDist = (p: Pt, ring: Pt[]) => Math.min(...ring.slice(0, -1).map((a, i) => segDist(p, a, ring[i + 1]!)));
const inRing = (p: Pt, ring: Pt[]) => {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i]!, b = ring[j]!;
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
};
const centroid = {
  x: bundle.nodes.reduce((s, n) => s + n.position.x, 0) / bundle.nodes.length,
  y: bundle.nodes.reduce((s, n) => s + n.position.y, 0) / bundle.nodes.length,
};
/** Everything an exit name may say, recomputed independently of the importer. */
function describeExit(p: Poi) {
  const pos = p.displayPosition!;
  const ordinal = floors.get(p.floorId!)!.ordinal!;
  const street = ordinal >= 0;
  // compass: bearing of the POI from the node centroid, 8 sectors clockwise from north
  const bearing = (Math.atan2(pos.x - centroid.x, pos.y - centroid.y) * 180) / Math.PI;
  const compass = SECTORS[Math.round(((bearing + 360) % 360) / 45) % 8]![0];
  // adjacent space: plan.json spaces of the exit's map level that contain or touch the point
  const level = plan.levels.find((l) => l.label === (street ? "1" : "B1"))!;
  const adj = level.spaces.filter((sp) => sp.category in SPACE_BY_CATEGORY && (inRing(pos, sp.rings[0]!) || sp.rings.some((r) => ringDist(pos, r) <= ADJACENT_RADIUS_M)));
  const spaces = Object.keys(SPACE_BY_CATEGORY).filter((c) => adj.some((sp) => sp.category === c));
  // roof: every graph link within ROOF_RADIUS_M of the point, plus links inside a cited stairs / lift / escalator space
  const equivalent = street ? [1, 0] : [ordinal];
  const codes = new Set<number>();
  for (const e of bundle.edges) {
    const from = nodes.get(e.from)!, to = nodes.get(e.to)!;
    const line: Pt[] = (e.geometry ?? [from.position, to.position]).map((g) => ({ x: g.x, y: g.y }));
    let hit = line.slice(0, -1).some((a, i) => segDist(pos, a, line[i + 1]!) <= ROOF_RADIUS_M);
    if (!hit && [from, to].some((n) => equivalent.includes(floors.get(n.floorId)!.ordinal!))) {
      const f = (line.length - 1) * 0.5;
      const a = line[Math.floor(f)]!, b = line[Math.ceil(f)]!;
      const mid = { x: a.x + (b.x - a.x) * (f - Math.floor(f)), y: a.y + (b.y - a.y) * (f - Math.floor(f)) };
      hit = adj.some((sp) => ["B021", "B022", "B023"].includes(sp.category) && inRing(mid, sp.rings[0]!));
    }
    if (hit) codes.add(e.attributes!.roof as number);
  }
  const roofCodes = street ? [...codes].sort((a, b) => a - b) : [];
  const roof = roofCodes.length === 1 && roofCodes[0] === 2 ? "roofed" : roofCodes.length === 1 && roofCodes[0] === 1 ? "open" : null;
  return { street, compass, spaces, roofCodes, roof };
}

/** Source behind a hand-written alias; the allow-list is deliberately small and cited. */
const STATION_RECORD = "station.json: station.names (新宿駅（都営大江戸線） / Shinjuku Station (Toei Oedo Line) / 新宿站（都營大江戶線）) and codes E27";
const PLATFORM_ALIASES: Record<string, string> = {
  "ja-Hrkt:おおえどせん ほーむ": "reading of 大江戸線 ホーム (the platform's previous display name)",
  "ja-Latn:oedo sen platform": "romaji of 大江戸線 ホーム (previous display name)",
  "en:E27": "station.json codes[toei] = E27",
  "zh-Hant:大江戶線 月台": "zh-Hant of the previous display name; line name as in station.json zh-Hant",
  "ja:都庁前・光が丘方面": "pre-existing alias (fe8d3b6), confirmed on Toei E27 timetable pages E27BD/E27BH 2026-12-17 JST; no track or side assignment is claimed (evidence note)",
  "ja:六本木・大門方面": "Toei E27 timetable pages E27AD/E27AH (kotsu.metro.tokyo.jp/subway/timetable/oedo/), checked 2026-12-17 JST; replaces the wrong 六本木・両国方面",
  "en:Tochomae / Hikarigaoka": "English printed with 都庁前・光が丘方面 on Toei E27BD/E27BH",
  "en:Roppongi / Daimon": "English printed with 六本木・大門方面 on Toei E27AD/E27AH",
  "ja:新宿": STATION_RECORD,
  "ja:新宿駅": STATION_RECORD,
  "ja:都営大江戸線": STATION_RECORD + " (operator + line)",
  "ja:大江戸線": STATION_RECORD + " (line name inside the station name)",
  "ja:大江戸線 ホーム": "previous display name of the platform POI (pre-#106 pois.json)",
  "ja-Hrkt:しんじゅく": "reading of 新宿 (station name in " + STATION_RECORD + ")",
  "ja-Hrkt:しんじゅくえき": "reading of 新宿駅",
  "ja-Hrkt:とえいおおえどせん": "reading of 都営大江戸線",
  "ja-Hrkt:おおえどせん": "reading of 大江戸線",
  "ja-Latn:shinjuku": "romaji of 新宿 (en station name: Shinjuku Station)",
  "ja-Latn:shinjuku eki": "romaji of 新宿駅",
  "ja-Latn:toei oedo sen": "romaji of 都営大江戸線",
  "ja-Latn:oedo sen": "romaji of 大江戸線",
  "en:Shinjuku": "station.json en name: Shinjuku Station (Toei Oedo Line)",
  "en:Shinjuku Station": "station.json en name",
  "en:Toei Oedo Line": "station.json en name (operator + line)",
  "en:Oedo Line": "station.json en name (line)",
  "en:Oedo": "station.json en name (line)",
  "en:Oedo Line platform": "previous display name of the platform POI (pre-#106 pois.json)",
  "zh-Hant:新宿": "station.json zh-Hant name 新宿站（都營大江戶線）",
  "zh-Hant:新宿站": "station.json zh-Hant name",
  "zh-Hant:都營大江戶線": "station.json zh-Hant name (operator + line)",
  "zh-Hant:大江戶線": "station.json zh-Hant name (line)",
};
/** Category-wide generic words: the plain word for the thing, in each script (no claim about the place). */
const GENERIC_ALIASES: Record<string, Record<string, string>> = {
  exit: { "ja-Hrkt:でぐち": "reading of 出口", "ja-Latn:deguchi": "romaji of 出口", "en:exit": "English for 出口", "zh-Hant:出口": "zh-Hant for 出口" },
  ticket_gate: { "ja-Hrkt:かいさつ": "reading of 改札", "ja-Latn:kaisatsu": "romaji of 改札", "en:gate": "English for 改札", "zh-Hant:剪票口": "zh-Hant for 改札" },
  toilet: { "ja-Hrkt:といれ": "reading of トイレ", "ja:お手洗い": "synonym of トイレ", "ja-Latn:toire": "romaji of トイレ", "en:restroom": "English for トイレ", "en:wc": "English for トイレ", "zh-Hant:廁所": "zh-Hant for トイレ", "zh-Hant:洗手間": "zh-Hant synonym of トイレ" },
  elevator: { "ja-Hrkt:えれべーたー": "reading of エレベーター", "ja-Latn:erebeta": "romaji of エレベーター", "en:lift": "English for エレベーター", "zh-Hant:電梯": "zh-Hant for エレベーター" },
};
/** Descriptor words → (reading, romaji, en, zh-Hant). Each key is a word that must appear in the exit's ja name. */
const WORDS: Record<string, { kana: string; romaji: string; en: string; zh: string; field: string }> = {
  地上: { kana: "ちじょう", romaji: "chijo", en: "street level", zh: "地面", field: "GSI map level 1 of the F108 point" },
  地下1階: { kana: "ちかいっかい", romaji: "chika ikkai", en: "underground level B1", zh: "地下1樓", field: "GSI map level B1 of the F108 point" },
  階段: { kana: "かいだん", romaji: "kaidan", en: "stairs", zh: "樓梯", field: "GSI space B021 (階段の範囲) at the F108 point" },
  エレベーター: { kana: "えれべーたー", romaji: "erebeta", en: "elevator", zh: "電梯", field: "GSI space B022 (エレベーターの範囲) at the F108 point" },
  エスカレーター: { kana: "えすかれーたー", romaji: "esukareta", en: "escalator", zh: "手扶梯", field: "GSI space B023 (エスカレーターの範囲) at the F108 point" },
  "通路/コンコース": { kana: "つうろ こんこーす", romaji: "tsuro konkosu", en: "walkway/concourse", zh: "通道", field: "GSI space B029 (通路/コンコース) at the F108 point" },
  屋根あり: { kana: "やねあり", romaji: "yane ari", en: "roofed", zh: "有屋頂", field: "E27 link attribute roof = 2 (あり)" },
  屋根なし: { kana: "やねなし", romaji: "yane nashi", en: "no roof", zh: "無屋頂", field: "E27 link attribute roof = 1 (なし)" },
};
const COMPASS: Record<string, { kana: string; romaji: string; en: string; zh: string }> = {
  北: { kana: "きた", romaji: "kita", en: "north", zh: "北" },
  北東: { kana: "ほくとう", romaji: "hokuto", en: "northeast", zh: "東北" },
  東: { kana: "ひがし", romaji: "higashi", en: "east", zh: "東" },
  南東: { kana: "なんとう", romaji: "nanto", en: "southeast", zh: "東南" },
  南: { kana: "みなみ", romaji: "minami", en: "south", zh: "南" },
  南西: { kana: "なんせい", romaji: "nansei", en: "southwest", zh: "西南" },
  西: { kana: "にし", romaji: "nishi", en: "west", zh: "西" },
  北西: { kana: "ほくせい", romaji: "hokusei", en: "northwest", zh: "西北" },
};
const tokens = (s: string) => s.split(" ").sort().join(" ");

describe("POI aliases", () => {
  it("traces every alias to a source field or a cited fact", () => {
    for (const p of pois) {
      const allowed = new Map<string, string>();
      const gate = jrGates.get(p.id);
      if (gate) {
        allowed.set(`ja:${gate}`, jrSource(p.id));
        allowed.set(`ja:JR${gate}`, "S03 operator + " + jrSource(p.id));
      }
      const add = (k: string, why: string) => allowed.set(k, why);
      for (const direction of jrDirections.get(p.id) ?? []) add("ja:" + direction, "S03 JR operator, line and direction");
      if (p.id === "poi:elevator:3") {
        add("ja:B7 エレベーター", "Toei E27 lift table, June 2026, B7");
      }
      if (p.category === "platform") for (const [k, why] of Object.entries(PLATFORM_ALIASES)) add(k, why);
      for (const [k, why] of Object.entries(GENERIC_ALIASES[p.category] ?? {})) add(k, why);
      if (p.id === "poi:tokyometro-gate:1" || p.id === "poi:tokyometro-gate:2") {
        add("en:M08", "printed station number on the Tokyo Metro English Shinjuku page");
        add("en:Marunouchi Line", "printed English line name on the Tokyo Metro English Shinjuku page");
      }
      if (p.category === "exit" && isE27(p)) {
        // Distinguishing aliases are rebuilt from the independently recomputed descriptors (not from the name).
        const d = describeExit(p);
        const lw = WORDS[d.street ? "地上" : "地下1階"]!;
        const rest = [...d.spaces.map((c) => WORDS[SPACE_BY_CATEGORY[c]!.ja]!), ...(d.roof ? [WORDS[d.roof === "roofed" ? "屋根あり" : "屋根なし"]!] : [])];
        const c = COMPASS[SECTORS.find(([en]) => en === d.compass)![1]]!;
        add("ja-Hrkt:" + tokens(["でぐち", lw.kana, `${c.kana}がわ`, ...rest.map((w) => w.kana)].join(" ")), "readings of the recomputed descriptors");
        add("ja-Latn:" + tokens(["deguchi", `${c.romaji}-gawa`, ...rest.map((w) => w.romaji), lw.romaji].join(" ")), "romaji of the recomputed descriptors");
        add("en:" + tokens(["exit", lw.en, c.en, ...rest.map((w) => w.en)].join(" ")), "English of the recomputed descriptors");
        add("zh-Hant:" + tokens(["出口", lw.zh, `${c.zh}側`, ...rest.map((w) => w.zh)].join(" ")), "zh-Hant of the recomputed descriptors");
      }
      const norm = (k: string) => {
        const i = k.indexOf(":");
        const lang = k.slice(0, i), t = k.slice(i + 1);
        // composite aliases are compared as unordered word sets; single words compare as written
        return p.category === "exit" && t.includes(" ") ? `${lang}:${tokens(t)}` : k;
      };
      const allowedNorm = new Map([...allowed].map(([k, v]) => [norm(k), v]));
      // Recovery aliases are the shop-page names in the research hand-off; directory aliases are kana readings.
      for (const a of p.aliases) {
        if (p.id.startsWith("shop-sjk-rec-")) {
          expect(recoveryBatch.pois.find((shop) => shop.id === p.id)?.aliases).toContainEqual(a);
        } else if ([...deptStores.pois, ...odakyuDept.pois, ...facilitiesBatch.pois].some((shop) => shop.id === p.id)) {
          expect([...deptStores.pois, ...odakyuDept.pois, ...facilitiesBatch.pois].find((shop) => shop.id === p.id)?.aliases).toContainEqual(a);
        } else if (isShop(p)) expect(a.lang, `${p.id} alias ${a.text}`).toBe("ja-Hrkt");
        else if (isSeparate(p)) {
          expect(["ja"], `${p.id} alias ${a.lang}`).toContain(a.lang);
        } else if (isWp4(p)) {
          // The two letter-suffixed exits also need a Traditional Chinese 號 spelling.
          const suffix = /^B12[ab]番出口$/.test(p.names[0]!.text);
          expect(suffix ? ["ja", "en", "zh-Hant"] : ["ja", "en"], p.id).toContain(a.lang);
        } else expect(allowedNorm.has(norm(`${a.lang}:${a.text}`)), `${p.id} alias ${a.lang}:${a.text}`).toBe(true);
      }
    }
  });

  it("lets nobody read a JR or other-operator claim out of a name or alias", () => {
    const other = /JR|ＪＲ|山手|京王|小田急|メトロ|丸ノ内|丸ノ内線|新宿線|中央線|Yamanote|Keio|Odakyu|Metro|Marunouchi|西口|南口|東口|Nishiguchi/i;
    // S03 search-only POIs (#411) and merchant listings (#214) carry other operators' printed names by design;
    // both are checked for having no route in their own blocks.
    for (const p of pois.filter(isE27)) for (const t of [...p.names, ...p.aliases]) expect(t.text, `${p.id} ${t.lang}`).not.toMatch(other);
  });

  it("makes the station-name anchor say it is the Toei Oedo Line station, and says what is not modelled", () => {
    const platform = pois.find((p) => p.id === "poi:platform:oedo")!;
    expect(text(platform, "ja")).toContain("都営大江戸線");
    expect(text(platform, "ja")).toContain("新宿");
    expect(description(platform, "en")).toContain("Toei Oedo Line");
    expect(description(platform, "en")).toContain("Shinjuku");
    expect(platform.notes!.map((n) => n.text).join(" ")).toMatch(/JR/);
    // the names reuse the station record's own wording
    const stationJa = bundle.station.names.find((n) => n.lang === "ja")!.text;
    expect(stationJa).toContain("都営大江戸線");
    expect(bundle.station.codes!.map((c) => c.code)).toContain("E27");
    expect(description(platform, "en")).toContain("E27");
  });

  it("never says PDL covers E27", () => {
    expect(JSON.stringify(pois)).not.toMatch(/PDL/i);
  });

  it("names the two Toei E27 directions as printed, bilingual, with no side, track or time (2026-12-17 JST)", () => {
    const platform = pois.find((p) => p.id === "poi:platform:oedo")!;
    const dirs = platform.aliases.filter((a) => /方面$| \/ /.test(a.text)).map((a) => `${a.lang}:${a.text}`);
    expect(dirs).toEqual(["ja:都庁前・光が丘方面", "ja:六本木・大門方面", "en:Tochomae / Hikarigaoka", "en:Roppongi / Daimon"]);
    const gap = bundle.coverage.gaps.find((g) => g.id === "gap:platform-sides")!;
    expect(JSON.stringify([platform, gap])).not.toMatch(/両国/);
    expect((gap.missingFact as { text: string }[]).map((t) => t.text)).toEqual(["Which side serves which direction (Tochomae / Hikarigaoka or Roppongi / Daimon)", "どちら側のホームがどの方面か（都庁前・光が丘方面 / 六本木・大門方面）"]);
    expect(platform.evidence.note).toMatch(/not in source/);
  });
});

describe("facility POIs trace to the GSI facility points", () => {
  it("keeps to the five E27 categories Shinjuku has a source anchor for (no kiosks, benches or vending)", () => {
    // #214 adds shops, but only as facts-only listings from the merchant directories (their own block below).
    expect([...new Set(pois.filter(isE27).map((p) => p.category))].sort()).toEqual(["elevator", "exit", "platform", "ticket_gate", "toilet"]);
  });

  it("has one exit POI per GSI exit point (F108)", () => {
    const pts = facilities.filter((f) => f.category === "F108");
    expect(pts.length).toBe(exits.length);
    for (const p of exits) expect(pts.some((f) => near(f, p.displayPosition!) < 0.02), p.id).toBe(true);
  });

  it("has one toilet POI per GSI toilet point (F001–F003), and says it is a space point, not a door", () => {
    const pts = facilities.filter((f) => ["F001", "F002", "F003"].includes(f.category));
    const toilets = byCategory("toilet");
    expect(toilets.length).toBe(pts.length);
    for (const p of toilets) {
      expect(pts.some((f) => near(f, p.displayPosition!) < 0.02), p.id).toBe(true);
      const notes = p.notes!.map((n) => n.text).join(" ");
      expect(notes, p.id).toMatch(/代表点/);
      expect(notes, p.id).toMatch(/not the door/);
      expect(notes, p.id).not.toMatch(/F\d{3}/);
      expect(p.evidence!.method, p.id).toContain(`GSI ${pts.find((f) => near(f, p.displayPosition!) < 0.02)!.category}`);
    }
  });

  it("cross-checks every lift POI against the GSI lift points (F012) and reports any mismatch", () => {
    const pts = facilities.filter((f) => f.category === "F012");
    const lifts = byCategory("elevator").filter(isE27);
    // every GSI lift point lies within 4 m of one E27 lift POI, and no E27 lift POI lacks one
    for (const f of pts) expect(lifts.some((p) => near(f, p.displayPosition!) <= 4), `F012 ${f.level} ${f.x},${f.y}`).toBe(true);
    const mismatched: string[] = [];
    for (const p of lifts) {
      const own = pts.filter((f) => near(f, p.displayPosition!) <= 4);
      expect(own.length, p.id).toBeGreaterThan(0);
      const e27 = new Set([...new Set(p.connectorNodeIds.map((id) => floors.get(nodes.get(id)!.floorId)!.ordinal!))].map((o) => (o === 0 ? 1 : o)));
      const gsi = new Set(own.map((f) => f.ordinal));
      const agree = [...e27].every((o) => gsi.has(o)) && [...gsi].every((o) => e27.has(o));
      const jaNote = p.notes!.find((n) => n.lang === "ja")!.text;
      const enNote = p.notes!.find((n) => n.lang === "en")!.text;
      expect(/確認できません|停止がありません/.test(jaNote), `${p.id} ja`).toBe(!agree);
      expect(/not confirmed by the station map|has no stop there/.test(enNote), `${p.id} en`).toBe(!agree);
      expect(p.evidence!.method, p.id).toContain("F012");
      if (!agree) mismatched.push(p.id);
    }
    // Known result at import time: the B1–B3 lift has no F012 point on B3.
    expect(mismatched).toEqual(["poi:elevator:2"]);
    expect(byCategory("elevator").find((p) => p.id === "poi:elevator:2")!.notes!.find((n) => n.lang === "ja")!.text).toContain("B3の停止は構内地図で確認できません");
    expect(byCategory("elevator").find((p) => p.id === "poi:elevator:2")!.notes!.find((n) => n.lang === "en")!.text).toContain("the B3 stop is not confirmed by the station map");
  });

  it("names ticket gates per E27 gate cluster and counts every F106 point once, for its nearest cluster", () => {
    const pts = facilities.filter((f) => f.category === "F106");
    const gates = byCategory("ticket_gate").filter((p) => !isS03(p));
    expect(gates.length).toBeGreaterThan(0);
    expect(gates.length).toBeLessThanOrEqual(pts.length);
    const counts = gates.map((g) => {
      const level = floors.get(g.floorId!)!.ordinal!;
      const sameLevel = gates.filter((o) => floors.get(o.floorId!)!.ordinal === level);
      const n = pts.filter((f) => f.ordinal === level && sameLevel.reduce((best, o) => (near(f, o.displayPosition!) < near(f, best.displayPosition!) ? o : best)) === g).length;
      const suffix = `F106 points nearest this cluster on this level: ${n}`;
      expect(g.evidence!.method.endsWith(suffix), `${g.id} evidence should end with "${suffix}"`).toBe(true);
      return n;
    });
    expect(counts.reduce((a, b) => a + b, 0)).toBe(pts.length); // no overlap, none lost
    expect(counts).toEqual([1, 4, 1]);
  });

  it("keeps internal facility codes and cross-check jargon out of user-visible notes", () => {
    for (const p of pois) {
      for (const n of p.notes ?? []) {
        expect(n.text, `${p.id} ${n.lang}`).not.toMatch(/\b[FB]\d{3}\b/);
        expect(n.text, `${p.id} ${n.lang}`).not.toContain("GSI");
        expect(n.text, `${p.id} ${n.lang}`).not.toContain("E27 gate link");
        expect(n.text, `${p.id} ${n.lang}`).not.toContain("NWD");
      }
    }
  });

  it("matches the old POI count plus only source-backed additions", () => {
    const OLD_COUNT = 16; // pois.json at fe8d3b6: 6 exits, 3 gates, 1 platform, 3 lifts, 3 toilets
    // #106 adds no POI: station-name hits ride on the Oedo platform, and the GSI toilet / lift / gate
    // points were already modelled (and are now cross-checked). A new entry must be listed here with its source.
    const ADDED: { id: string; source: string }[] = [];
    // #411: 45 search-only line POIs from tokyo-s03-zip, appended after every E27 POI (see the S03 block below).
    const S03_COUNT = 45;
    // #214: 6 Toei/Tokyo Metro + 576 LUMINE/NEWoMan listings + the Odakyu department store, plus the 12 store
    // POIs for the printed buildings (LUMINE 1/2, LUMINE EST, NEWoMan, 新宿マルイ 本館/アネックス/メン,
    // 伊勢丹新宿店 本館/メンズ館, 京王百貨店, 高島屋タイムズスクエア, サブナード).
    const SHOP_COUNT = 595 + 15; // plus the recovery batch's shop-page POIs
    // #501: 9 Toei station exits + 28 Metro M08 exits + 4 lifts + 2 escalators (see the WP4 block); the 2 M08 gates are held.
    const WP4_COUNT = 43;
    expect(pois.length).toBe(OLD_COUNT + ADDED.length + S03_COUNT + SHOP_COUNT + WP4_COUNT + 3 + 4); // separate exits and Toei directory facilities
    const e27Pois = pois.filter(isE27);
    expect(e27Pois.length).toBe(OLD_COUNT + ADDED.length);
    const bySource = { exit: 6, ticket_gate: 3, platform: 1, elevator: 3, toilet: 3 } as const;
    for (const [c, n] of Object.entries(bySource)) expect(e27Pois.filter((p) => p.category === c).length, c).toBe(n);
  });
});

describe("expected search results (docs/stations/shinjuku/search-expected.md)", () => {
  const index = createSearchIndex(bundle);
  /** Hits that are a name or alias match, not ranker fuzz (the ranker gives subsequence noise < 30). */
  const strong = (q: string) => index.search(q, { limit: 10 }).filter((h) => h.score >= 30);
  const top = (q: string) => {
    const hits = strong(q);
    const best = hits[0]?.score;
    return hits.filter((h) => h.score === best).map((h) => h.poi.id).sort();
  };
  const P = "poi:platform:oedo";

  it.each([
    // station-name hits (the Toei Oedo Line station, anchored on the platform POI)
    ["新宿", [P]], ["しんじゅく", [P]], ["シンジュク", [P]], ["Shinjuku", [P]], ["shinjuku station", [P]], ["shinjuku eki", [P]],
    ["新宿駅", [P]], ["E27", [P]], ["e27", [P]], ["大江戸線", [P]], ["都営大江戸線", [P]], ["Oedo", [P]], ["oedo line", [P]], ["Toei Oedo Line", [P]],
    ["新宿站", [P]], ["大江戶線", [P]], ["都營大江戶線", [P]],
    // #539: the 京王百貨店 store POI is not a substring of the longer gate name, so the S03 gate still ranks first.
    ["京王百貨店口", ["poi:keio-gate:5"]],
    // exits told apart by descriptor
    ["屋根あり", ["poi:exit:1"]], ["roofed", ["poi:exit:1"]], 
    ["escalator", ["poi:exit:4"]], ["エスカレーター", ["poi:exit:4"]], ["手扶梯", ["poi:exit:4"]],
    ["stairs", ["poi:exit:5"]], ["階段", ["poi:exit:1", "poi:exit:4", "poi:exit:5"]],
    ["street level", ["poi:exit:1", "poi:exit:2", "poi:exit:3", "poi:exit:4"]],
    ["出口 地上", ["poi:exit:1", "poi:exit:2", "poi:exit:3", "poi:exit:4"]],
    ["出口 地下1階", ["poi:exit:5", "poi:exit:6"]],
    ["exit B1", ["poi:exit:5", "poi:exit:6"]],
    ["northwest", ["poi:exit:2", "poi:gate:1"]],
    ["出口 地面 北側", ["poi:exit:1"]],
    ["exit street level south elevator", ["poi:exit:3"]],
    // generic words still list the whole category
    ["出口", ["poi:exit:1", "poi:exit:2", "poi:exit:3", "poi:exit:4", "poi:exit:5", "poi:exit:6"]],
    ["でぐち", ["poi:exit:1", "poi:exit:2", "poi:exit:3", "poi:exit:4", "poi:exit:5", "poi:exit:6"]],
    ["exit", ["poi:exit:1", "poi:exit:2", "poi:exit:3", "poi:exit:4", "poi:exit:5", "poi:exit:6"]],
    ["トイレ", ["poi:toilet:1", "poi:toilet:2", "poi:toilet:3"]], ["廁所", ["poi:toilet:1", "poi:toilet:2", "poi:toilet:3"]],
    ["電梯", ["poi:elevator:1", "poi:elevator:2", "poi:elevator:3"]],
    ["改札", ["poi:gate:1", "poi:gate:2", "poi:gate:3"]], ["剪票口", ["poi:gate:1", "poi:gate:2", "poi:gate:3"]],
    ["ホーム", [P]], ["月台", [P]],
    // Toei E27 timetable direction labels (2026-12-17 JST)
    ["都庁前・光が丘方面", [P]], ["六本木・大門方面", [P]], ["Tochomae / Hikarigaoka", [P]], ["Roppongi / Daimon", [P]],
  ] as [string, string[]][])("%s → top hit(s) %j", (query, expected) => {
    expect(top(query)).toEqual([...expected].sort());
  });

  it.each([
    ["でぐち ちじょう きたがわ", "poi:exit:1"], ["deguchi kita-gawa", "poi:exit:1"], ["出口 地面 西北側", "poi:exit:2"],
  ] as [string, string][])("reading query %s finds %s among the strong hits", (query, id) => {
    expect(strong(query).map((h) => h.poi.id)).toContain(id);
  });

  it.each(["東京メトロ", "Tokyo Metro", "都営新宿線", "Yamanote", "屋根なし"])(
    "%s returns no Shinjuku POI claim",
    (query) => {
      expect(strong(query)).toEqual([]);
    },
  );

  it.each(["3番出口", "Exit 3"])("%s means Toei exit 3, never the internal E27 id", (q) => {
    const results = strong(q);
    expect(results[0]).toMatchObject({ poi: { id: "poi:toei-exit:3", connectorNodeIds: [] }, score: 100, routable: false });
    expect(results[0]!.poi.notes!.find(n => n.lang === "ja")!.text).toContain("都営地下鉄");
    expect(results.map(h => h.poi.id)).not.toContain("poi:exit:3");
  });

  // #411: other operators' names resolve only to the search-only S03 POIs, since #214 the facts-only merchant
  // listings (e.g. 小田急百貨店, or a shop whose printed name names an exit) and, since #501, the WP4 line
  // POIs (Toei station exits, Metro M08 exits/lifts/escalators). None has a route.
  it.each(["JR", "山手線", "中央線", "京王", "京王線", "小田急", "小田急線", "丸ノ内線", "西口", "南口", "東口", "新宿西口", "A1出口"])(
    "%s returns only search-only S03, shop or WP4 line POIs (no route)",
    (query) => {
      const hits = strong(query);
      expect(hits.length).toBeGreaterThan(0);
      for (const h of hits) {
        expect(isS03(h.poi) || isShop(h.poi) || isWp4(h.poi) || isSeparate(h.poi), h.poi.id).toBe(true);
        expect(h.poi.connectorNodeIds, h.poi.id).toEqual([]);
      }
    },
  );

  it("returns nothing at all (not even fuzz) for Yamanote and 都営新宿線", () => {
    for (const q of ["Yamanote", "都営新宿線"]) expect(index.search(q, { limit: 10 })).toEqual([]);
  });
});

describe("S03 search-only line POIs (#411)", () => {
  const s03Pois = pois.filter(isS03);
  const index = createSearchIndex(bundle);
  const srcEntry = bundle.sources.find((s) => s.id === S03_SOURCE);

  it("has 45 S03 POIs, after every E27 POI and before the #214 shops", () => {
    expect(s03Pois.length).toBe(45);
    const lastE27 = Math.max(...pois.flatMap((p, i) => (isE27(p) ? [i] : [])));
    const firstS03 = Math.min(...pois.flatMap((p, i) => (isS03(p) ? [i] : [])));
    const lastS03 = Math.max(...pois.flatMap((p, i) => (isS03(p) ? [i] : [])));
    const firstShop = Math.min(...pois.flatMap((p, i) => (isShop(p) ? [i] : [])));
    expect(firstS03).toBeGreaterThan(lastE27);
    expect(firstShop).toBeGreaterThan(lastS03);
  });

  it("gives each S03 POI no floor, position, connector or paid value", () => {
    for (const p of s03Pois) {
      expect(p.floorId, p.id).toBeNull();
      expect(p.displayPosition, p.id).toBeNull();
      expect(p.paid, p.id).toBeNull();
      expect(p.connectorNodeIds, p.id).toEqual([]);
    }
  });

  it("cites tokyo-s03-zip, plus only the applicable Metro or JR alias source", () => {
    for (const p of s03Pois) {
      const lineAlias = p.id === "poi:tokyometro-gate:1" || p.id === "poi:tokyometro-gate:2";
      expect(p.evidence.sourceIds, p.id).toEqual(lineAlias ? [S03_SOURCE, "tokyometro-shinjuku-station-en-2026-10"] : jrGates.has(p.id) ? [S03_SOURCE, jrSource(p.id)] : [S03_SOURCE]);
    }
  });

  it("carries the March 2020 ja and en notes", () => {
    for (const p of s03Pois) {
      const ja = p.notes?.find((n) => n.lang === "ja")?.text ?? "";
      const en = p.notes?.find((n) => n.lang === "en")?.text ?? "";
      expect(ja, `${p.id} ja`).toContain("2020年3月時点");
      expect(en, `${p.id} en`).toContain("As of March 2020");
    }
  });

  it("limits aliases to the two Marunouchi gates, six JR gates and two Yamanote platforms", () => {
    for (const p of s03Pois) {
      const metro = p.id === "poi:tokyometro-gate:1" || p.id === "poi:tokyometro-gate:2";
      const gate = jrGates.get(p.id);
      expect(p.aliases, p.id).toEqual(
        gate ? [{ lang: "ja", text: gate }, { lang: "ja", text: `JR${gate}` }] :
        jrDirections.has(p.id) ? jrDirections.get(p.id)!.map(text => ({ lang: "ja", text })) :
        metro ? [{ lang: "en", text: "M08" }, { lang: "en", text: "Marunouchi Line" }] : [],
      );
    }
  });

  it("registers tokyo-s03-zip as a modified source with the exact attribution", () => {
    expect(srcEntry).toBeDefined();
    expect(srcEntry!.modified).toBe(true);
    expect(srcEntry!.attribution).toBe("出典：東京都都市整備局「新宿駅周辺の施設情報等」");
    // CC BY 4.0, not facts-only: the app would otherwise say the source has no licence.
    expect(srcEntry!.usage).not.toBe("facts-only");
    expect(srcEntry!.license).toEqual({
      name: [
        { lang: "ja", text: "CC BY 4.0（データセット単位の表示）" },
        { lang: "en", text: "CC BY 4.0 (stated at dataset level)" },
      ],
      url: "https://creativecommons.org/licenses/by/4.0/",
    });
  });

  it("keeps the S03 credit out of plan.json, which S03 does not feed", () => {
    expect((planJson as unknown as { attribution: string[] }).attribution).not.toContain("出典：東京都都市整備局「新宿駅周辺の施設情報等」");
  });

  it("uses no poi:toei ids", () => {
    for (const p of s03Pois) expect(p.id.startsWith("poi:toei"), p.id).toBe(false);
  });

  it("keeps a routable POI as the top hit for 新宿 and Shinjuku", () => {
    for (const q of ["新宿", "Shinjuku"]) {
      const top = index.search(q, { limit: 10 })[0];
      expect(top, q).toBeDefined();
      expect(top!.poi.connectorNodeIds.length, `${q} → ${top!.poi.id}`).toBeGreaterThan(0);
    }
  });

  const visitor = (q: string) => index.search(q, { lang: "ja", limit: 8 });
  it.each([...jrGates])("finds %s by both current forms and its S03 name", (id, gate) => {
    for (const q of [gate, `JR${gate}`]) {
      const hits = visitor(q);
      expect.soft(hits.find((h) => h.poi.category === "ticket_gate")?.poi.id, q).toBe(id);
      if (id === "poi:jreast-gate:2") expect.soft(hits[0]?.poi.id, q).toBe(id);
      if (q === "JR南改札") expect.soft(hits[0]?.poi.id, q).toBe("poi:jreast-gate:7");
    }
    const oldName = text(s03Pois.find((p) => p.id === id)!, "ja")!;
    expect(visitor(oldName).map((h) => h.poi.id)).toContain(id);
  });

  it("keeps Miraina Tower separate from the New South Gate", () => {
    expect(visitor("ミライナタワー改札")[0]?.poi.id).toBe("poi:jreast-gate:3");
  });

  it("keeps Metro equipment in the visitor results", () => {
    expect(visitor("東改札").map((h) => h.poi.id)).toEqual(expect.arrayContaining([
      "poi:tokyometro-lift:1", "poi:tokyometro-lift:3", "poi:tokyometro-lift:4",
      "poi:tokyometro-escalator:1", "poi:tokyometro-escalator:2",
    ]));
    expect(visitor("西改札").map((h) => h.poi.id)).toContain("poi:tokyometro-lift:2");
  });

  it("finds an S03 gate by its own name (read from pois.json, not written here)", () => {
    const name = text(pois.find((p) => p.id === "poi:jreast-gate:7")!, "ja")!;
    expect(index.search(name, { limit: 10 }).map((h) => h.poi.id)).toContain("poi:jreast-gate:7");
  });

  it("S03 approximate points (#463)", () => {
    // The ids come from the derived input, never from literals: this file is Apache-2.0 and the points are
    // S03-derived (NOTICE 4.7). Search display only: no connector, no displayPosition, no floor, no routing.
    const approxPois = pois.filter((p) => p.approximatePosition !== undefined);
    expect(approxPois.length).toBe(25);
    expect(approxPois.filter((p) => p.category === "ticket_gate").length).toBe(22);
    expect(approxPois.filter((p) => p.category === "transfer").length).toBe(3);
    const derivedIds = approxPositions.positions.map((r) => r.poiId);
    expect(approxPois.map((p) => p.id).sort()).toEqual([...derivedIds].sort());
    for (const p of approxPois) {
      expect(isS03(p), p.id).toBe(true);
      expect(["ticket_gate", "transfer"], p.id).toContain(p.category);
      expect(p.connectorNodeIds, p.id).toEqual([]);
      expect(p.displayPosition, p.id).toBeNull();
      expect(p.floorId, p.id).toBeNull();
      const a = p.approximatePosition!;
      expect(a.navigationUse, p.id).toBe("NOT_FOR_ROUTING");
      expect(a.floor, p.id).toBe("UNVERIFIED");
      expect(a.uncertaintyM, p.id).toBeGreaterThanOrEqual(5);
      expect(Number.isFinite(a.east) && Number.isFinite(a.north), p.id).toBe(true);
    }
  });

  it("leaves the unpointed Keio gate and every platform name-only (#463)", () => {
    const keio = pois.find((p) => p.id === "poi:keio-gate:1");
    expect(keio, "poi:keio-gate:1 is in the bundle").toBeDefined();
    expect(keio!.approximatePosition).toBeUndefined();
    for (const p of pois.filter((x) => x.category === "platform")) expect(p.approximatePosition, p.id).toBeUndefined();
  });

  it("never gives an E27 POI a point, and keeps the points out of the graph (#463)", () => {
    for (const p of pois.filter((x) => !isS03(x))) expect(p.approximatePosition, p.id).toBeUndefined();
    const graphText = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", "gteki/graph.json"), "utf8");
    for (const p of pois.filter((x) => x.approximatePosition !== undefined)) expect(graphText.includes(p.id), `${p.id} appears in graph.json`).toBe(false);
  });
});

describe("WP4 line POIs (#501)", () => {
  const wp4 = pois.filter(isWp4);
  const index = createSearchIndex(bundle);
  const TOEI_SOURCE = "toei-shinjuku-station-2026-10";
  const isToei = (p: Poi) => p.evidence.sourceIds.includes(TOEI_SOURCE);

  it("imports the 43 rows the gap table lists: 9 Toei exits, 28 Metro exits, 4 lifts, 2 escalators", () => {
    expect(wp4.length).toBe(43);
    const toei = wp4.filter(isToei);
    expect(toei.length).toBe(9);
    for (const p of toei) expect(p.category, p.id).toBe("exit");
    const metro = wp4.filter((p) => !isToei(p));
    expect(metro.filter((p) => p.category === "exit").length).toBe(28);
    expect(metro.filter((p) => p.category === "elevator").length).toBe(4);
    expect(metro.filter((p) => p.category === "escalator").length).toBe(2);
  });

  it("holds the two WP4 Metro gates for the WP10 field check, and keeps the S03 pair", () => {
    expect(pois.some((p) => p.id === "poi:tokyometro-gate:3" || p.id === "poi:tokyometro-gate:4")).toBe(false);
    expect(pois.some((p) => p.id === "poi:tokyometro-gate:1" && isS03(p))).toBe(true);
    expect(pois.some((p) => p.id === "poi:tokyometro-gate:2" && isS03(p))).toBe(true);
  });

  it("gives each WP4 POI no floor, position, connector, paid value or approximate point", () => {
    for (const p of wp4) {
      expect(p.floorId, p.id).toBeNull();
      expect(p.displayPosition, p.id).toBeNull();
      expect(p.connectorNodeIds, p.id).toEqual([]);
      expect(p.paid, p.id).toBeNull();
      expect(p.approximatePosition, p.id).toBeUndefined();
    }
  });

  it("keeps the printed ja name, the printed exit code, the printed line code and name, and the unverified note", () => {
    for (const p of wp4) {
      expect(p.names.length, p.id).toBe(1);
      expect(p.names[0]!.lang, p.id).toBe("ja");
      // Keep #506: a number alone would match unrelated places. Only a lettered code stands alone.
      const metro = p.evidence.sourceIds.includes("tokyometro-shinjuku-station-en-2026-10");
      const expected: string[] = [];
      if (p.category === "exit") {
        const code = p.names[0]!.text.replace(/番?出口$/, "");
        if (/^[AB]/.test(code)) expected.push("ja:" + code);
        expected.push("ja:" + code + (metro ? "出口" : "番出口"), "ja:出口" + code);
        if (!metro) expected.push("en:Exit " + code, "en:" + code + " Exit");
        if (code === "B12a" || code === "B12b") expected.push("ja:" + code + "号出口", "zh-Hant:" + code + "號出口");
      }
      if (metro) expected.push("en:M08", "en:Marunouchi Line");
      expect(p.aliases.map(a => a.lang + ":" + a.text), p.id).toEqual(expected);
      const ja = p.notes?.find((n) => n.lang === "ja")?.text ?? "";
      const en = p.notes?.find((n) => n.lang === "en")?.text ?? "";
      expect(ja, `${p.id} ja`).toContain("位置・入口は未確認");
      expect(en, `${p.id} en`).toContain("Location and entrance not verified");
    }
  });

  const signedExits = wp4.filter(p => p.category === "exit");
  it.each(signedExits)("finds $id first in either word order with its operator and any closure notice", (exit) => {
    const code = exit.names[0]!.text.replace(/番?出口$/, "");
    const queries = [code, code + "出口", code + "番出口", "出口" + code, code + "号出口", code + "號出口",
      "Exit " + code, code + " Exit", "新宿駅 " + code + "出口"];
    for (const q of queries) {
      const hit = index.search(q, { limit: 8 })[0];
      expect(hit?.poi.id, q).toBe(exit.id);
      expect(hit?.routable, q).toBe(false);
    }
    const result = index.search("Exit " + code)[0]!.poi;
    const ja = result.notes!.find(n => n.lang === "ja")!.text;
    const en = result.notes!.find(n => n.lang === "en")!.text;
    expect(ja).toContain(isToei(exit) ? "都営地下鉄" : "東京メトロ");
    expect(en).toContain(isToei(exit) ? "Toei Subway" : "Tokyo Metro");
    if (["1", "2", "A10", "A11", "A13", "A14", "A15", "A18", "B9"].includes(code)) {
      expect(ja).toContain("閉鎖中");
      expect(en).toMatch(/closed/i);
    }
  });

  it("keeps 6 ahead of A6 and B6 with the operator visible for each result", () => {
    const results = index.search("6番出口", { limit: 8 });
    expect(results.map(h => h.poi.id)).toEqual(["poi:toei-exit:6", "poi:tokyometro-exit:a6", "poi:tokyometro-exit:b6"]);
    expect(results.map(h => h.poi.notes!.find(n => n.lang === "ja")!.text)).toEqual([
      expect.stringContaining("都営地下鉄"), expect.stringContaining("東京メトロ"), expect.stringContaining("東京メトロ"),
    ]);
    expect(results.every(h => !h.routable)).toBe(true);
  });

  it("keeps Toei exits 1 and 2 printed as closed, with no route", () => {
    for (const id of ["poi:toei-exit:1", "poi:toei-exit:2"]) {
      const p = pois.find((x) => x.id === id)!;
      expect(p, id).toBeDefined();
      expect(p.notes!.find((n) => n.lang === "ja")!.text, id).toMatch(/閉鎖中/);
      expect(p.notes!.find((n) => n.lang === "en")!.text, id).toContain("closed");
      expect(p.connectorNodeIds, id).toEqual([]);
    }
  });

  it("registers the five WP4 sources as facts-only with their clearance decision", () => {
    for (const id of WP4_SOURCES) {
      const src = bundle.sources.find((s) => s.id === id);
      expect(src, id).toBeDefined();
      expect(src!.usage, id).toBe("facts-only");
      expect(src!.decision, id).toBeDefined();
      expect(src!.retrievedAt, id).toBeTruthy();
    }
  });

  it("finds a WP4 exit by its own printed name (read from pois.json, not written here)", () => {
    const exit = wp4.find((p) => p.category === "exit" && p.names[0]!.text.length >= 4)!;
    expect(index.search(exit.names[0]!.text, { limit: 10 }).map((h) => h.poi.id)).toContain(exit.id);
  });

  it("keeps a routable POI as the top hit for 出口 and Exit", () => {
    for (const q of ["出口", "Exit"]) expect(index.search(q, { limit: 10 })[0]!.poi.connectorNodeIds.length, q).toBeGreaterThan(0);
  });
});

describe("line-code and English line-name aliases (M08 / Marunouchi Line)", () => {
  const index = createSearchIndex(bundle);
  const ALIAS_SOURCE = "tokyometro-shinjuku-station-en-2026-10";
  const metro = pois.filter((p) => p.evidence.sourceIds.includes(ALIAS_SOURCE));

  it("puts M08 and Marunouchi Line on the 36 Marunouchi POIs only", () => {
    expect(metro.length).toBe(36);
    expect(metro.filter((p) => p.id.startsWith("poi:tokyometro-exit:")).length).toBe(28);
    expect(metro.filter((p) => p.category === "ticket_gate").length).toBe(2);
    expect(metro.filter((p) => p.category === "elevator").length).toBe(4);
    expect(metro.filter((p) => p.category === "escalator").length).toBe(2);
    for (const p of metro) {
      expect(p.aliases, p.id).toContainEqual({ lang: "en", text: "M08" });
      expect(p.aliases, p.id).toContainEqual({ lang: "en", text: "Marunouchi Line" });
    }
    for (const p of pois) {
      if (metro.includes(p)) continue;
      expect(p.aliases.some((a) => a.text === "M08" || a.text === "Marunouchi Line"), p.id).toBe(false);
    }
  });

  it("finds every Marunouchi POI by M08, m08 and Marunouchi Line", () => {
    for (const q of ["M08", "m08", "Marunouchi Line"]) {
      const ids = index.search(q, { limit: 100 }).map((h) => h.poi.id);
      for (const p of metro) expect(ids, `${q} -> ${p.id}`).toContain(p.id);
    }
  });

  it("gives the Toei exits, JR, Keio and Odakyu no line code or English line name", () => {
    for (const id of ["poi:toei-exit:a1", "poi:toei-exit:1", "poi:jreast-gate:1", "poi:jreast-platform:14", "poi:keio-gate:1", "poi:odakyu-gate:1", "poi:odakyu-platform:2"]) {
      const p = pois.find((x) => x.id === id)!;
      const code = p.names[0]!.text.replace(/出口$/, "");
      expect(p.aliases.filter(a => a.lang === "en").map(a => a.text), id).toEqual(
        id.startsWith("poi:toei-exit:") ? ["Exit " + code, code + " Exit"] : [],
      );
    }
  });
});

describe("merchant shops (#214)", () => {
  const shops = pois.filter(isShop);
  const index = createSearchIndex(bundle);

  it("imports directory listings, store POIs and recovery shops as search-only shops", () => {
    expect(shops.length).toBe(610);
    for (const p of shops) {
      expect(p.evidence.sourceIds.length, p.id).toBe(1);
      expect(bundle.sources.some((s) => s.id === p.evidence.sourceIds[0]), p.id).toBe(true);
      // No position, floor, fare-gate value or connector: a directory listing is not route evidence.
      expect(p.floorId, p.id).toBeNull();
      expect(p.displayPosition, p.id).toBeNull();
      expect(p.connectorNodeIds, p.id).toEqual([]);
      expect(p.paid, p.id).toBeNull();
      expect(p.approximatePosition, p.id).toBeUndefined();
    }
  });

  it("keeps one store POI per printed building, with its floor range and operator where the source prints them", () => {
    // The 伊勢丹 rows carry no operator: the terms record does not print the operating company. The
    // 京王百貨店 / 高島屋タイムズスクエア / サブナード rows print neither a floor nor an operator.
    const store: [string, string, string | undefined, string | undefined][] = [
      ["shop-sjk-lumine1", "ルミネ新宿 ルミネ1", "B2F〜8F", "運営: 株式会社ルミネ"],
      ["shop-sjk-lumine2", "ルミネ新宿 ルミネ2", "1F〜7F", "運営: 株式会社ルミネ"],
      ["shop-sjk-lumineest", "ルミネエスト新宿", "B2F〜8F", "運営: 株式会社ルミネ"],
      ["shop-sjk-newoman", "ニュウマン新宿", "1F〜7F", "運営: 株式会社ルミネ"],
      ["shop-sjk-marui-honkan", "新宿マルイ 本館", "B1F〜8F", "運営: 株式会社丸井"],
      ["shop-sjk-marui-annex", "新宿マルイ アネックス", "B1F〜8F", "運営: 株式会社丸井"],
      ["shop-sjk-marui-men", "新宿マルイ メン", "1F〜8F", "運営: 株式会社丸井"],
      ["shop-sjk-isetan-honkan", "伊勢丹新宿店 本館", "B2F・B1F・1F〜7F・RF", undefined],
      ["shop-sjk-isetan-mens", "伊勢丹新宿店 メンズ館", "B1F・1F〜8F・RF", undefined],
      ["shop-sjk-keio", "京王百貨店", undefined, undefined],
      ["shop-sjk-takashimaya", "高島屋タイムズスクエア", undefined, undefined],
      ["shop-sjk-subnade", "サブナード", undefined, undefined],
    ];
    expect(store.filter(([id]) => shops.some((p) => p.id === id)).length).toBe(store.length);
    for (const [id, name, floors, operator] of store) {
      const p = pois.find((x) => x.id === id)!;
      expect(p.names[0]!.text, id).toBe(name);
      expect(p.aliases, id).toEqual(deptStores.pois.find((shop) => shop.id === id)?.aliases ?? []);
      const ja = p.notes!.find((n) => n.lang === "ja")!.text;
      if (floors) expect(ja, id).toContain(floors);
      else expect(ja, id).not.toMatch(/\d+F/);
      if (operator) expect(ja, id).toContain(operator);
      else expect(ja, id).not.toMatch(/運営: /);
    }
  });

  it("keeps the printed name and says the location is unverified", () => {
    for (const p of shops) {
      expect(p.names.length, p.id).toBe(1);
      expect(p.names[0]!.lang, p.id).toBe("ja");
      expect(p.names[0]!.text.trim(), p.id).not.toBe("");
      const ja = p.notes?.find((n) => n.lang === "ja")?.text ?? "";
      const en = p.notes?.find((n) => n.lang === "en")?.text ?? "";
      expect(ja, `${p.id} ja`).toContain("未確認");
      expect(en, `${p.id} en`).toContain("not verified");
    }
  });

  it("keeps the S03 and merchant credit out of plan.json, which neither feeds", () => {
    const attribution = (planJson as unknown as { attribution: string[] }).attribution;
    for (const s of bundle.sources.filter((s) => isShopSource(s.id))) expect(attribution, s.id).not.toContain(s.attribution);
  });

  it("finds a shop by its own printed name (read from pois.json, not written here)", () => {
    const shop = shops.find((p) => p.names[0]!.text.length >= 4)!;
    expect(index.search(shop.names[0]!.text, { limit: 10 }).map((h) => h.poi.id)).toContain(shop.id);
  });
});

describe("department store search", () => {
  const search = createSearchIndex(bundle);
  it.each([
    ["Isetan", "shop-sjk-isetan-honkan"],
    ["Isetan", "shop-sjk-isetan-mens"],
    ["Takashimaya", "shop-sjk-takashimaya"],
  ])("matches %s directly to %s", (query, id) => {
    const hit = search.search(query, { limit: 3 }).find((result) => result.poi.id === id);
    expect(hit).toBeDefined();
    expect(hit?.tenant).toBeUndefined();
  });
  it.each([
    ["shop-sjk-isetan-honkan", ["伊勢丹", "Isetan"]],
    ["shop-sjk-isetan-mens", ["伊勢丹", "Isetan"]],
    ["shop-sjk-marui-honkan", ["マルイ", "Marui", "OIOI"]],
    ["shop-sjk-marui-annex", ["マルイ", "Marui", "OIOI"]],
    ["shop-sjk-marui-men", ["マルイ", "Marui", "OIOI"]],
    ["shop-sjk-takashimaya", ["高島屋", "Takashimaya"]],
    ["shop-sjk-keio", ["京王", "Keio"]],
    ["shop-sjk-odakyudept", ["小田急", "Odakyu"]],
    ["shop-sjk-lumine1", ["ルミネ", "Lumine", "ルミネ1"]],
    ["shop-sjk-lumine2", ["ルミネ", "Lumine", "ルミネ2"]],
    ["shop-sjk-lumineest", ["ルミネ", "Lumine", "ルミネエスト"]],
  ])("finds %s in the top three", (id, queries) => {
    for (const query of [pois.find((p) => p.id === id)!.names[0]!.text, ...queries]) expect(search.search(query, { limit: 3 }).map((hit) => hit.poi.id), query).toContain(id);
  });

  it.each([
    ["shop-sjk-marui-honkan", ["アップル", "Apple", "ビヨンドザバインズ", "Beyond The Vines"]],
    ["shop-sjk-marui-annex", ["エディテッド　ジャパン　シンジュク", "EDITed JAPAN  SHINJUKU", "トップトイ", "TOP TOY"]],
    ["shop-sjk-marui-men", ["ライオンハート", "LION HEART", "レネンバイハルプ", "RENNEN by HALB"]],
    ["shop-sjk-odakyudept", ["アクセーヌ", "ACSEINE", "アタオ", "ATAO"]],
  ])("finds tenant cards for %s", (id, queries) => {
    for (const query of queries) expect(search.search(query, { limit: 1000 }).find((hit) => hit.poi.id === id)?.tenant, query).toBeDefined();
  });
});

/** The merchant sources (#214): the shops' own directory sources, whatever the batch. */
function isShopSource(id: string): boolean {
  return pois.some((p) => isShop(p) && p.evidence.sourceIds.includes(id));
}


it("finds separate-station connection endpoints without a route", () => {
  const index = createSearchIndex(bundle);
  for (const [query, id] of [["西武新宿", "poi:sep-seibu-shinjuku"], ["新宿三丁目", "poi:sep-shinjuku-sanchome"], ["新宿西口", "poi:sep-shinjuku-nishiguchi"], ["E01", "poi:sep-shinjuku-nishiguchi"]]) {
    const hit = index.search(query!, { limit: 20 }).find((h) => h.poi.id === id);
    expect(hit, query).toBeDefined();
    expect(hit!.poi.floorId).toBeNull();
    expect(hit!.poi.displayPosition).toBeNull();
    expect(hit!.poi.connectorNodeIds).toEqual([]);
    expect(hit!.routable).toBe(false);
  }
  expect(index.search("JR新宿", { limit: 20 }).filter((h) => isSeparate(h.poi))).toEqual([]);
});

describe("Toei Shinjuku facility directory", () => {
  const index = createSearchIndex(bundle);
  it("finds the bank and both locker areas without borrowing shop or exit matches", () => {
    for (const q of ["ATM", "ＡＴＭ", "みずほ", "みずほ銀行", "銀行", "提款機", "瑞穗銀行", "Mizuho"])
      expect(index.search(q)[0]?.poi.id, q).toBe("toei-sjk-atm-exit4");
    for (const q of ["コインロッカー", "ロッカー", "荷物", "locker", "coin locker", "寄物櫃"])
      expect(index.search(q).slice(0, 2).map(h => h.poi.id).sort(), q).toEqual(["toei-sjk-locker-a1", "toei-sjk-locker-exit4"]);
    for (const q of ["証明写真機", "證件照", "photo booth"])
      expect(index.search(q)[0]?.poi.id, q).toBe("toei-sjk-photo-a1");
    expect(index.search("EATME")[0]?.poi.names[0]?.text).toContain("EATME");
  });
  it("keeps the printed locations and gate sides separate from route geometry", () => {
    const entries = pois.filter(p => p.id.startsWith("toei-sjk-"));
    expect(entries.map(p => p.category).sort()).toEqual(["atm", "locker", "locker", "service"]);
    for (const p of entries) {
      const inside = p.id === "toei-sjk-locker-a1";
      expect(p).toMatchObject({ floorId: null, displayPosition: null, paid: null, connectorNodeIds: [],
        evidence: { sourceIds: ["toei-sjk-facilities-2026-09"] } });
      const ja = p.notes!.find(n => n.lang === "ja")!.text;
      const en = p.notes!.find(n => n.lang === "en")!.text;
      expect(ja).toContain(inside ? "B2階改札内" : p.category === "service" ? "B2階改札外" : "B1階改札外");
      expect(ja).toContain(p.id.endsWith("a1") ? "A1出口" : "4出口");
      expect(ja).toContain("案内ルートなし");
      expect(en).toContain(inside ? "inside" : "outside");
      expect(en).toContain("no route");
      for (const note of [ja, en]) expect(note).toMatch(/東京都交通局.*CC BY 4\.0.*2026-09-04/);
    }
  });
});

it("uses the route floor and records the gate side for toilet search", () => {
  const hits = createSearchIndex(bundle).search("洗手間");
  expect(hits.slice(0, 3).map(h => h.poi.id).sort()).toEqual(["poi:toilet:1", "poi:toilet:2", "poi:toilet:3"]);
  for (const p of byCategory("toilet")) {
    const names = floors.get(p.floorId!)!.displayNames!;
    expect(text(p, "ja")).toContain(names.find(n => n.lang === "ja")!.text);
    expect(description(p, "en")).toContain(names.find(n => n.lang === "en")!.text);
    expect(p.paid).toBe(true);
    expect(p.notes!.find(n => n.lang === "ja")!.text).toContain("改札内");
  }
});

it("identifies the platform lift by passenger stops in Toei's June 2026 E27 table", () => {
  const lift = byCategory("elevator").find(p => p.connectorNodeIds.some(id => nodes.get(id)?.floorId === "toei-nwd-m6"))!;
  expect(text(lift, "ja")).toContain("B3・B4・B7");
  expect(description(lift, "en")).toContain("B7");
  expect(lift.notes!.find(n => n.lang === "ja")!.text).toContain("B7 ホーム");
  expect(lift.notes!.find(n => n.lang === "en")!.text).toContain("B7 platform");
  expect(createSearchIndex(bundle).search("B7 エレベーター")[0]?.poi.id).toBe(lift.id);
});

it("finds JR Yamanote platforms by line and direction, without a route", () => {
  const search = createSearchIndex(bundle);
  for (const [q, number] of [["JR山手線 渋谷", 14], ["JR山手線 池袋", 15]] as const)
    expect(search.search(q)[0]).toMatchObject({ poi: { id: "poi:jreast-platform:" + number }, routable: false });
});
