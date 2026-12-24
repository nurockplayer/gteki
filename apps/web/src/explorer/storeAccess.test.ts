// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { parseStationFiles, type StationBundle } from "@gteki/schema";
import { describe, expect, it } from "vitest";
import ikbRollout from "../../../../stations/ikebukuro/data/depato-rollout.json";
import graph from "../../../../stations/ikebukuro/gteki/graph.json";
import pois from "../../../../stations/ikebukuro/gteki/pois.json";
import manifest from "../../../../stations/ikebukuro/gteki/station.json";
import tenants from "../../../../stations/ikebukuro/gteki/tenants.json";
import { ikebukuroDepatoLayouts, previewBundle } from "../../../../stations/ikebukuro/scene/depato/pilot.ts";
import { loadShinjukuBundle } from "../../../../stations/shinjuku/data/bundle.ts";
import sjkRollout from "../../../../stations/shinjuku/data/depato-rollout.json";
import { depatoPreviewBundle, layouts as shinjukuLayouts } from "../../../../stations/shinjuku/scene/depato.ts";
import { previewBundle as ikebukuroNext } from "../../../../stations/ikebukuro/gteki/scene.ts";
import { previewBundle as shinjukuNext } from "../../../../stations/shinjuku/gteki/scene.ts";
import { loadStoreAtlas, type AtlasStore } from "./storeAtlas.ts";
import { loadStoreAccess, storeAccess, type AccessPoint, type StoreAccess } from "./storeAccess.ts";

const ikebukuro = (): StationBundle => {
  const station = parseStationFiles(manifest, graph, pois, tenants);
  if (!station.ok) throw new Error("Ikebukuro station files failed validation");
  return station.bundle;
};
const shinjuku = () => loadShinjukuBundle().bundle;

type Layout = { input: { store: { id: string }; entrances: readonly { level: string; point: readonly number[]; outsideNode: string; inward?: readonly number[] }[] }; bounds: { front: number }; height(level: string): number };
const LAYOUTS: Record<string, () => readonly Layout[]> = { ikebukuro: ikebukuroDepatoLayouts, shinjuku: () => shinjukuLayouts };
const PREVIEW: Record<string, (b: StationBundle) => StationBundle> = { ikebukuro: previewBundle, shinjuku: depatoPreviewBundle };
const BUNDLES: Record<string, () => StationBundle> = { ikebukuro, shinjuku };
/** The `?next=1` bundle each station's explorer runs on: the preview already merged in. */
const NEXT: Record<string, (b: StationBundle) => Promise<StationBundle>> = { ikebukuro: ikebukuroNext, shinjuku: shinjukuNext };

/** Stores whose committed approach reaches the door from the atlas's mapped exit. */
const WITH_APPROACH = new Set([
  "tobu-ikebukuro", "esola-ikebukuro", "ikebukuro-pparco",
  "keio-shinjuku", "lumine-1-shinjuku", "lumine-2-shinjuku", "newoman-shinjuku", "takashimaya-shinjuku",
  "lumine-est-shinjuku", "odakyu-shinjuku", "shinjuku-marui-main", "shinjuku-marui-annex",
]);
const OFFICIAL: Record<string, string> = {
  "tobu-ikebukuro": "https://www.tobu-dept.jp/sp/ikebukuro/access/",
  "takashimaya-shinjuku": "https://www.takashimaya.co.jp/shinjuku/access/",
  "keio-shinjuku": "https://www.keionet.com/info/shinjuku/access/",
  "seibu-ikebukuro": "https://www.sogo-seibu.jp/ikebukuro/access/",
  "lumine-ikebukuro": "https://www.lumine.ne.jp/ikebukuro/access/",
  "esola-ikebukuro": "https://www.metropro-sc.jp/esola-ikebukuro/shop/page.jsp?id=2",
  "lumine-1-shinjuku": "https://www.lumine.ne.jp/shinjuku/access/index.html",
  "lumine-2-shinjuku": "https://www.lumine.ne.jp/shinjuku/access/index.html",
  "newoman-shinjuku": "https://www.newoman.jp/shinjuku/access/",
  "isetan-shinjuku-main": "https://www.mistore.jp/store/shinjuku/access.html",
  "isetan-shinjuku-mens": "https://www.mistore.jp/store/shinjuku/access.html",
  "shinjuku-marui-main": "https://www.0101.co.jp/003/access/",
  "shinjuku-marui-annex": "https://www.0101.co.jp/005/access/",
};
/** Shinjuku official advice read 2026-12-17 JST, exactly as shown; `line` rows end with TOEI_LINE while their approach is drawn. */
const TOEI_LINE = ["点線は都営線の出口からの参考経路です。起点は公式案内の指定ではありません。", "The dashed line is illustrative. Its starting point at a Toei exit was chosen for this preview."] as const;
const LUMINE = ["公式案内（ルミネ新宿1・2共通）：JR・小田急線・京王線の南口、京王線ルミネ口（直結）、京王新線・都営新宿線・大江戸線の京王新線口から。", "Official access (shared LUMINE Shinjuku 1/2 guide): the JR, Odakyu or Keio South Exit; the Keio Line LUMINE Exit (direct); or the Keio New Line Exit from the Keio New Line and Toei Shinjuku and Oedo lines."] as const;
const ISETAN = ["公式案内（伊勢丹新宿店への案内で、特定の入口ではありません）：新宿三丁目駅の丸ノ内線伊勢丹方面改札、または副都心線新宿三丁目交差点改札から。", "Official access (to the Isetan Shinjuku store, not a specific door): at Shinjuku-sanchome, the Marunouchi Line Isetan-side gate or the Fukutoshin Line Shinjuku-sanchome Crossing gate."] as const;
const ADVICE_1217: Record<string, { ja: string; en: string; line: boolean }> = {
  "keio-shinjuku": { line: true, ja: "公式案内：京王線は「京王百貨店口」、都営線は「JR新宿駅寄り出口」から。JR中央西口（京王口）、小田急線地下西口改札からも。", en: "Official access: from the Keio Department Store gate on the Keio Line, or the exit toward JR Shinjuku Station on the Toei lines. Also from JR's Central West Exit (Keio Exit) or the Odakyu Underground West Gate." },
  "lumine-1-shinjuku": { line: true, ja: LUMINE[0], en: LUMINE[1] },
  "lumine-2-shinjuku": { line: true, ja: LUMINE[0], en: LUMINE[1] },
  "newoman-shinjuku": { line: true, ja: "公式案内：JRミライナタワー改札・甲州街道改札・新南改札から。", en: "Official access: from the JR Miraina Tower, Koshu-kaido or New South gates." },
  "isetan-shinjuku-main": { line: false, ja: ISETAN[0], en: ISETAN[1] },
  "isetan-shinjuku-mens": { line: false, ja: ISETAN[0], en: ISETAN[1] },
  "shinjuku-marui-main": { line: true, ja: "公式案内：新宿三丁目駅からはメトロプロムナードの地下1階入口へ（この地図には入口がありません）。", en: "Official access: from Shinjuku-sanchome, the B1 entrance on the Metro Promenade (not on this map)." },
  "shinjuku-marui-annex": { line: true, ja: "公式案内（エレベーター利用の経路）：新宿三丁目駅（丸ノ内線・副都心線）B4出口から地上へ出て、新宿三丁目交差点を渡り新宿通りのアネックスへ。", en: "Official access (its lift-user route): from Shinjuku-sanchome (Marunouchi/Fukutoshin lines), Exit B4 to the street, then cross at the Shinjuku-sanchome intersection to the annex on Shinjuku-dori." },
};
/** Every sourced door's name: the entrance its committed source names, level first. Modeled doors are not listed. */
const NAMES: Record<string, [ja: string, en: string]> = {
  "takashimaya-shinjuku 1F": ["1F 明治通り口", "1F Meiji-dori entrance"],
  "keio-shinjuku 1F": ["1F 南側入口", "1F south entrance"],
  "odakyu-shinjuku 1F": ["1F 正面入口", "1F front entrance"],
  "isetan-shinjuku-main 1F": ["1F A入口", "1F Door A"],
  "isetan-shinjuku-mens 1F": ["1F N入口", "1F Door N"],
  "newoman-shinjuku 1F": ["1F 入口（ブルーボトルコーヒー横）", "1F entrance by Blue Bottle Coffee"],
  "lumine-1-shinjuku 1F": ["1F 入口（エレベーター横）", "1F entrance by the lift"],
  "lumine-2-shinjuku 1F": ["1F 通り側入口", "1F street entrance"],
  "lumine-est-shinjuku 1F": ["1F 東側入口", "1F east-side entrance"],
  "shinjuku-marui-main 1F": ["1F 入口（Apple横）", "1F entrance by Apple"],
  "shinjuku-marui-annex 1F": ["1F 入口（ゴジラ・ストア横）", "1F entrance by the Godzilla Store"],
  "esola-ikebukuro 1F": ["1F 西側入口", "1F west entrance"],
  "lumine-ikebukuro 1F": ["1F 通り側入口", "1F street entrance"],
  "ikebukuro-pparco 1F": ["1F 通り側入口", "1F street entrance"],
};
/** The words in each Shinjuku placement note the name is read from. */
const CUES: Record<string, string> = {
  "takashimaya-shinjuku": "Meiji-dori entrance", "keio-shinjuku": "south-side entrance", "odakyu-shinjuku": "front entrance",
  "isetan-shinjuku-main": "door A", "isetan-shinjuku-mens": "door N", "newoman-shinjuku": "Blue Bottle Coffee",
  "lumine-1-shinjuku": "beside the lift", "lumine-2-shinjuku": "street entrance", "lumine-est-shinjuku": "east side",
  "shinjuku-marui-main": "beside Apple", "shinjuku-marui-annex": "Godzilla Store",
};

const close = (a: AccessPoint, b: readonly number[]) => a.every((v, i) => Math.abs(v - b[i]!) < 1e-6);
const pathLength = (pts: ReadonlyArray<AccessPoint>) => pts.slice(1).reduce((m, p, i) => m + Math.hypot(p[0] - pts[i]![0], p[1] - pts[i]![1], p[2] - pts[i]![2]), 0);

const segmentKey = (a: readonly number[], b: readonly number[]) => [a, b].map(p => p.map(v => v.toFixed(5)).join(",")).sort().join("|");
/** Every segment an authored preview edge draws: consecutive geometry points, or its two nodes when it has none. */
function authoredSegments(preview: StationBundle, bundle: StationBundle): Set<string> {
  const publicEdges = new Set(bundle.edges.map(e => e.id));
  const at = new Map(preview.nodes.map(n => [n.id, n.position]));
  const keys = new Set<string>();
  for (const e of preview.edges.filter(e => !publicEdges.has(e.id))) {
    const run = (e.geometry && e.geometry.length >= 2 ? e.geometry : [at.get(e.from)!, at.get(e.to)!]).map(p => [p.x, p.z ?? Number.NaN, -p.y]);
    for (let i = 1; i < run.length; i++) keys.add(segmentKey(run[i - 1]!, run[i]!));
  }
  return keys;
}

async function everyStore(next = false) {
  const rows: { station: string; bundle: StationBundle; store: AtlasStore; access: StoreAccess | null; layout: Layout }[] = [];
  for (const station of ["ikebukuro", "shinjuku"]) {
    const base = BUNDLES[station]!();
    const bundle = next ? await NEXT[station]!(base) : base;
    const layouts = LAYOUTS[station]!();
    // The atlas's own stores from the public bundle, so both modes are asked about the same store records.
    for (const store of await loadStoreAtlas(station, base)) {
      rows.push({ station, bundle, store, access: await loadStoreAccess(station, bundle, store), layout: layouts.find(l => l.input.store.id === store.id)! });
    }
  }
  return rows;
}

describe("store access", () => {
  it("gives all 17 modeled buildings exactly the builder's entrances, at their authored heights and inward directions", async () => {
    const rows = await everyStore();
    expect(rows.map(r => r.store.id).sort()).toEqual([
      ...ikbRollout.stores.map(s => s.id), "seibu-ikebukuro", "lumine-ikebukuro", ...sjkRollout.stores.map(s => s.id),
    ].sort());
    expect(rows).toHaveLength(17);
    for (const { store, access, layout } of rows) {
      expect(access, store.id).not.toBeNull();
      const doors = access!.doors;
      expect(doors.length, store.id).toBe(layout.input.entrances.length);
      expect(doors.length).toBeLessThanOrEqual(2);
      for (const e of layout.input.entrances) {
        const door = doors.find(d => d.level === e.level && close(d.point, [e.point[0]!, layout.height(e.level), e.point[1]!]));
        expect(door, `${store.id} ${e.level}`).toBeDefined();
        const front = Math.abs(e.point[1]! - layout.bounds.front) < 0.1;
        expect(door!.inward).toEqual(e.inward ? [e.inward[0], e.inward[1]] : front ? [0, 1] : [-1, 0]);
        expect(door!.point.every(Number.isFinite)).toBe(true);
      }
    }
    const tobu = rows.find(r => r.store.id === "tobu-ikebukuro")!;
    expect(tobu.access!.doors.map(d => d.level)).toEqual(["1F"]);
    // No B1 point for Takashimaya: its official B1 subway entrance is not modeled.
    expect(rows.find(r => r.store.id === "takashimaya-shinjuku")!.access!.doors.map(d => d.level)).toEqual(["1F"]);
  });

  it("draws an approach only from the atlas's own mapped exit to doors[0], along authored preview geometry", async () => {
    const rows = await everyStore();
    expect(new Set(rows.filter(r => r.access!.approach).map(r => r.store.id))).toEqual(WITH_APPROACH);
    for (const { station, bundle, store, access } of rows) {
      const approach = access!.approach;
      if (!approach) {
        // Seibu, PARCO main and LUMINE stay unmapped; Isetan's doors sit past an unmodeled section.
        if (["seibu-ikebukuro", "ikebukuro-parco", "lumine-ikebukuro"].includes(store.id)) expect(store.exitPoiId).toBeNull();
        continue;
      }
      expect(store.exitPoiId, store.id).not.toBeNull();
      const exitPoi = bundle.pois.find(p => p.id === store.exitPoiId)!;
      expect(exitPoi.category).toBe("exit");
      const starts = bundle.nodes.filter(n => exitPoi.connectorNodeIds.includes(n.id) && n.kind === "exit")
        .map(n => [n.position.x, n.position.z ?? n.renderZ ?? Number.NaN, -n.position.y]);
      expect(starts.some(s => close(approach[0]!, s)), `${store.id} starts at its exit`).toBe(true);
      expect(close(approach.at(-1)!, access!.doors[0]!.point), `${store.id} ends at doors[0]`).toBe(true);
      // Every vertex is an authored preview node or an authored preview edge's geometry point: nothing invented.
      const preview = PREVIEW[station]!(bundle);
      const publicEdges = new Set(bundle.edges.map(e => e.id));
      const authored = [
        ...preview.nodes.map(n => n.position),
        ...preview.edges.filter(e => !publicEdges.has(e.id)).flatMap(e => e.geometry ?? []),
      ].map(p => [p.x, p.z ?? Number.NaN, -p.y]);
      for (const p of approach) expect(authored.some(q => close(p, q)), `${store.id} vertex ${p.join(",")}`).toBe(true);
      // Continuous: each drawn segment is a segment of one authored edge, so no line bridges a break.
      const segments = authoredSegments(preview, bundle);
      for (let i = 1; i < approach.length; i++) {
        expect(segments.has(segmentKey(approach[i - 1]!, approach[i]!)), `${store.id} segment ${i}`).toBe(true);
      }
      expect(approach.length).toBeLessThanOrEqual(40);
      expect(pathLength(approach)).toBeLessThan(1200);
      expect(approach.every(p => p.every(Number.isFinite))).toBe(true);
    }
  });

  it("puts official access pages on top and door sources on doors; modeled doors say so", async () => {
    const rows = await everyStore();
    const named = new Set<string>();
    for (const { store, access } of rows) {
      expect(access!.source, store.id).toBe(OFFICIAL[store.id]);
      expect(!!access!.advice, store.id).toBe(!!OFFICIAL[store.id]);
      for (const door of access!.doors) {
        if (door.source) {
          expect(new URL(door.source).protocol).toBe("https:");
          // Esola's 1F door and its official access read from the same operator page.
          if (store.id !== "esola-ikebukuro") expect(door.source).not.toBe(access!.source);
          const key = `${store.id} ${door.level}`;
          expect(NAMES[key], key).toBeDefined();
          expect(door.name, key).toEqual({ ja: NAMES[key]![0], en: NAMES[key]![1] });
          named.add(key);
          // Level first, short enough for the overlay pill.
          expect(door.name.ja.startsWith(`${door.level} `) && door.name.en.startsWith(`${door.level} `), key).toBe(true);
          expect(door.name.ja.length, key).toBeLessThanOrEqual(20);
          expect(door.name.en.length, key).toBeLessThanOrEqual(36);
          expect(door.checked).toMatch(/^\d{4}-\d{2}-\d{2} JST$/);
        } else {
          expect(door.name).toEqual({ ja: `${door.level} 入口（参考位置）`, en: `${door.level} entrance (modeled)` });
          expect(door.checked).toBeUndefined();
        }
      }
    }
    expect([...named].sort()).toEqual(Object.keys(NAMES).sort());
    for (const row of sjkRollout.stores) {
      const door = rows.find(r => r.store.id === row.id)!.access!.doors[0]!;
      expect([door.source, door.checked, door.placement]).toEqual([row.entrance.source, row.entrance.checkedAt, row.entrance.placement]);
      expect(row.entrance.placement, row.id).toContain(CUES[row.id]!);
    }
    const esola = rows.find(r => r.store.id === "esola-ikebukuro")!.access!;
    expect(esola.doors[0]!.placement).toContain("west facade");
    expect(esola.advice).toEqual({
      ja: "公式案内：JR南改札を出て右へ約70m。有楽町線は南通路西改札が入口のそば。",
      en: "Official access: from the JR South Gate, go right about 70 m. On the Yurakucho Line, the South Passage West gate is near the entrance.",
    });
    // Unsourced doors keep the modeled label, whatever the store.
    for (const id of ["tobu-ikebukuro", "seibu-ikebukuro", "ikebukuro-parco"]) {
      for (const door of rows.find(r => r.store.id === id)!.access!.doors) expect(door.name.en, id).toBe(`${door.level} entrance (modeled)`);
    }
    const pparco = ikbRollout.stores.find(s => s.id === "ikebukuro-pparco")!;
    expect(rows.find(r => r.store.id === "ikebukuro-pparco")!.access!.doors[0]!.source).toBe(pparco.streetApproach!.frontage);
    // Tobu's advice keeps the official West Exit wording and calls the Exit 18 line a preview drawing.
    const tobu = rows.find(r => r.store.id === "tobu-ikebukuro")!.access!;
    expect(tobu.advice!.ja).toContain("西口");
    expect(tobu.advice!.en).toContain("not an official route");
    expect(tobu.doors[0]!.source).toBeUndefined();
  });

  it("shows the 2026-12-17 JST Shinjuku official advice exactly, in both bundles, with the Toei line note only where a line is drawn", async () => {
    for (const next of [false, true]) {
      const rows = await everyStore(next);
      for (const { store, access } of rows) {
        const want = ADVICE_1217[store.id];
        if (!want) {
          // Every other store keeps its own advice, or none, and never gets the Toei line note.
          expect(access!.advice?.ja ?? "", store.id).not.toContain(TOEI_LINE[0]);
          expect(access!.advice?.en ?? "", store.id).not.toContain(TOEI_LINE[1]);
          continue;
        }
        expect(!!access!.approach, store.id).toBe(want.line);
        expect(access!.advice, `${store.id} next=${next}`).toEqual(want.line
          ? { ja: want.ja + TOEI_LINE[0], en: `${want.en} ${TOEI_LINE[1]}` } : { ja: want.ja, en: want.en });
      }
      expect(rows.filter(r => ADVICE_1217[r.store.id]).map(r => r.station)).toEqual(Array(8).fill("shinjuku"));
      // Stores without an official page here stay without advice.
      for (const id of ["odakyu-shinjuku", "lumine-est-shinjuku", "ikebukuro-pparco", "ikebukuro-parco"]) {
        expect(rows.find(r => r.store.id === id)!.access!.advice, id).toBeUndefined();
      }
      // Limits the pages set: no time-limited front gate for Isetan, no JR exit number for Keio, no nearest-exit claim.
      const by = (id: string) => rows.find(r => r.store.id === id)!.access!.advice!;
      expect(by("isetan-shinjuku-main").ja).not.toContain("正面");
      expect(by("keio-shinjuku").ja).not.toMatch(/[0-9０-９]/);
      expect(`${by("shinjuku-marui-annex").ja}${by("shinjuku-marui-annex").en}`).not.toMatch(/最寄|すぐ|nearest|closest|next to/i);
    }
  });

  it("leaves the public bundle untouched", async () => {
    for (const station of ["ikebukuro", "shinjuku"]) {
      const bundle = BUNDLES[station]!();
      const before = JSON.stringify(bundle);
      for (const store of await loadStoreAtlas(station, bundle)) await loadStoreAccess(station, bundle, store);
      expect(JSON.stringify(bundle)).toBe(before);
    }
  });

  it("gives the ?next=1 bundle the same doors and approaches as the public bundle, and leaves it untouched", async () => {
    const base = await everyStore();
    const next = await everyStore(true);
    expect(next.map(r => r.store.id)).toEqual(base.map(r => r.store.id));
    for (const [i, row] of next.entries()) expect(row.access, row.store.id).toEqual(base[i]!.access);
    expect(new Set(next.filter(r => r.access!.approach).map(r => r.store.id))).toEqual(WITH_APPROACH);
    // Both Isetan doors stay detached past the unmodeled section: mapped exit, door node present, no line.
    for (const id of ["isetan-shinjuku-main", "isetan-shinjuku-mens"]) {
      const row = next.find(r => r.store.id === id)!;
      expect(row.store.exitPoiId, id).not.toBeNull();
      expect(row.bundle.nodes.some(n => n.id === row.layout.input.entrances[0]!.outsideNode), id).toBe(true);
      expect(row.access!.approach, id).toBeUndefined();
    }
    for (const station of ["ikebukuro", "shinjuku"]) {
      const bundle = await NEXT[station]!(BUNDLES[station]!());
      const before = JSON.stringify(bundle);
      for (const store of await loadStoreAtlas(station, BUNDLES[station]!())) await loadStoreAccess(station, bundle, store);
      expect(JSON.stringify(bundle)).toBe(before);
    }
  });

  it("draws no approach across a break, a gap or a missing node in the authored geometry", async () => {
    const bundle = shinjuku();
    const store = (await loadStoreAtlas("shinjuku", bundle)).find(s => s.id === "keio-shinjuku")!;
    const layout = shinjukuLayouts.find(l => l.input.store.id === store.id)!;
    const preview = depatoPreviewBundle(bundle);
    const before = JSON.stringify(preview);
    const intact = storeAccess(layout, preview, bundle, store)!.approach!;
    expect(intact.length).toBeGreaterThan(3);
    const middle = "depato-keio-shinjuku-approach-1__depato-keio-shinjuku-approach-2";
    const edit = (change: (b: StationBundle) => void) => {
      const copy = structuredClone(preview);
      change(copy);
      return storeAccess(layout, copy, bundle, store)!;
    };
    // An edge walked against its stored direction draws the same line.
    expect(edit(b => {
      const e = b.edges.find(e => e.id === middle)!;
      [e.from, e.to] = [e.to, e.from];
      e.geometry = [...e.geometry!].reverse();
    }).approach).toEqual(intact);
    // Geometry that no longer meets the next edge: a break, so doors only. (Geometry points share node position
    // objects, so each change swaps in a new point instead of moving a shared one.)
    const broken = edit(b => {
      const e = b.edges.find(e => e.id === middle)!;
      e.geometry = [e.geometry![0]!, { ...e.geometry![1]!, x: e.geometry![1]!.x + 4 }];
    });
    expect(broken.approach).toBeUndefined();
    // The Toei line note goes with the line; the official advice stays.
    expect(storeAccess(layout, preview, bundle, store)!.advice!.ja.endsWith(TOEI_LINE[0])).toBe(true);
    expect(broken.advice).toEqual({ ja: ADVICE_1217["keio-shinjuku"]!.ja, en: ADVICE_1217["keio-shinjuku"]!.en });
    expect(broken.doors).toEqual(storeAccess(layout, preview, bundle, store)!.doors);
    // A missing node with no geometry to stand in for it.
    expect(edit(b => {
      b.nodes = b.nodes.filter(n => n.id !== "depato-keio-shinjuku-approach-1");
      for (const e of b.edges) if (e.from === "depato-keio-shinjuku-approach-1" || e.to === "depato-keio-shinjuku-approach-1") delete e.geometry;
    }).approach).toBeUndefined();
    // A missing edge leaves a gap.
    expect(edit(b => { b.edges = b.edges.filter(e => e.id !== middle); }).approach).toBeUndefined();
    // Non-finite geometry.
    expect(edit(b => {
      const e = b.edges.find(e => e.id === middle)!;
      e.geometry = [{ ...e.geometry![0]!, z: Number.NaN }, e.geometry![1]!];
    }).approach).toBeUndefined();
    expect(JSON.stringify(preview)).toBe(before);
  });

  it("drops the approach when the store's mapped exit is not where the authored walk starts", async () => {
    const bundle = ikebukuro();
    const stores = await loadStoreAtlas("ikebukuro", bundle);
    const tobu = stores.find(s => s.id === "tobu-ikebukuro")!;
    const other = stores.find(s => s.id === "esola-ikebukuro")!.exitPoiId!;
    expect(other).not.toBe(tobu.exitPoiId);
    const layout = ikebukuroDepatoLayouts().find(l => l.input.store.id === tobu.id)!;
    const preview = previewBundle(bundle);
    expect(storeAccess(layout, preview, bundle, tobu)!.approach).toBeDefined();
    expect(storeAccess(layout, preview, bundle, { ...tobu, exitPoiId: other })!.approach).toBeUndefined();
    expect(storeAccess(layout, preview, bundle, { ...tobu, exitPoiId: null })!.approach).toBeUndefined();
  });

  it("returns null for a station without an adapter", async () => {
    const bundle = ikebukuro();
    const [store] = await loadStoreAtlas("ikebukuro", bundle);
    expect(await loadStoreAccess("ueno", bundle, store!)).toBeNull();
  });
});
