// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { expect, it } from "vitest";
import { parseStationFiles } from "@gteki/schema";
import manifest from "../../../../stations/ikebukuro/gteki/station.json";
import graph from "../../../../stations/ikebukuro/gteki/graph.json";
import pois from "../../../../stations/ikebukuro/gteki/pois.json";
import tenants from "../../../../stations/ikebukuro/gteki/tenants.json";
import { previewBundle } from "../../../../stations/ikebukuro/gteki/scene.ts";
import { ikebukuroTrips } from "./ikebukuroTrips.ts";
import { findTrains, foldTrain } from "./centralTrainFind.ts";

// The lines the Trains tab really lists, from the current Ikebukuro rail inventories.
const parsed = parseStationFiles(manifest, graph, pois, tenants);
if (!parsed.ok) throw new Error(JSON.stringify(parsed.issues));
const { lines } = await ikebukuroTrips(parsed.bundle, await previewBundle(parsed.bundle));
const JR = ["JA12", "JS21", "JY13"], ALL = [...JR, "TJ01", "SI01", "M25", "Y09", "F09"];

const find = (q: string) => findTrains(lines, q)!;
const codes = (q: string) => find(q).map(m => m.line.code);
/** `JY13:5,6` for narrowed platforms, `JS21` when the whole line is shown. */
const hits = (q: string) => find(q).map(m => m.line.code + (m.faces.length ? ":" + m.faces.map(f => f.number).join(",") : ""));

it("leaves the tab's own listing alone for an empty query", () => {
  expect(lines.map(l => l.code)).toEqual(ALL);
  for (const q of ["", "   ", "　", "・", "-"]) expect(findTrains(lines, q)).toBeNull();
});

it("finds a line by its English or Japanese name", () => {
  expect(codes("Yamanote")).toEqual(["JY13"]);
  expect(codes("yamanote line")).toEqual(["JY13"]);
  expect(codes("山手線")).toEqual(["JY13"]);
  expect(codes("埼京")).toEqual(["JA12"]);
  expect(codes("Saikyo")).toEqual(["JA12"]);
  expect(codes("shonan-shinjuku")).toEqual(["JS21"]);
  expect(codes("Shonan Shinjuku")).toEqual(["JS21"]);
  expect(codes("湘南新宿ライン")).toEqual(["JS21"]);
  expect(codes("Marunouchi")).toEqual(["M25"]);
  expect(codes("丸ノ内")).toEqual(["M25"]);
  expect(codes("丸の内線")).toEqual(["M25"]);
  expect(codes("yurakucho")).toEqual(["Y09"]);
  expect(codes("有楽町線")).toEqual(["Y09"]);
  expect(codes("Fukutoshin")).toEqual(["F09"]);
  expect(codes("副都心")).toEqual(["F09"]);
  expect(codes("Tobu")).toEqual(["TJ01"]);
  expect(codes("東武東上線")).toEqual(["TJ01"]);
  expect(codes("Seibu Ikebukuro")).toEqual(["SI01"]);
  expect(find("Seibu")).toMatchObject([{ whole: true, faces: [] }]);
  expect(codes("西武")).toEqual(["SI01"]);
  // A name match keeps every platform of the line.
  expect(find("Yamanote")[0]).toMatchObject({ whole: true, faces: [] });
});

it("finds a line by station code in any width, case or spacing, and by its line letters", () => {
  for (const q of ["JY13", "jy13", "ＪＹ１３", "ｊｙ１３", "JY 13", "JY-13", "ＪＹ－１３", "jy1", "JY"]) expect(codes(q), q).toEqual(["JY13"]);
  expect(codes("Ｍ２５")).toEqual(["M25"]);
  expect(codes("ＴＪ０１")).toEqual(["TJ01"]);
  expect(codes("si01")).toEqual(["SI01"]);
  expect(codes("J")).toEqual(JR);
  expect(codes("M")).toEqual(["M25"]);
  expect(codes("y")).toEqual(["Y09"]);
  expect(codes("f")).toEqual(["F09"]);
  expect(codes("T")).toEqual(["TJ01"]);
  // A code is read from its first character: Y09 is not found inside JY13, nor A12 inside JA12.
  expect(codes("Y1")).toEqual([]);
  expect(codes("a12")).toEqual([]);
  expect(codes("jy14")).toEqual([]);
});

it("finds the platforms for a direction in either language", () => {
  expect(hits("Shinjuku")).toEqual(["JA12:1", "JS21:2", "JY13:5,6"]);
  expect(hits("新宿")).toEqual(["JA12:1", "JS21:2", "JY13:5,6"]);
  expect(hits("新宿方面")).toEqual(["JA12:1", "JS21:2", "JY13:5,6"]);
  expect(hits("Ueno")).toEqual(["JY13:7,8"]);
  expect(hits("上野")).toEqual(["JY13:7,8"]);
  expect(hits("outer loop")).toEqual(["JY13:7,8"]);
  expect(hits("内回り")).toEqual(["JY13:5,6"]);
  for (const q of ["Omiya", "Ōmiya", "ōmiya", "大宮", "Akabane", "赤羽"]) expect(hits(q), q).toEqual(["JA12:4", "JS21:3"]);
  expect(hits("Shibuya")).toEqual(["F09:5"]);
  expect(hits("渋谷")).toEqual(["F09:5"]);
  expect(hits("Wakoshi")).toEqual(["Y09:4", "F09:6"]);
  expect(hits("和光市")).toEqual(["Y09:4", "F09:6"]);
  expect(hits("Shin-kiba")).toEqual(["Y09:3"]);
  expect(hits("shinkiba")).toEqual(["Y09:3"]);
  expect(hits("Ogikubo")).toEqual(["M25:1,2"]);
  expect(hits("荻窪")).toEqual(["M25:1,2"]);
  expect(hits("Kawagoe")).toEqual(["TJ01:1,2"]);
  expect(hits("川越")).toEqual(["TJ01:1,2"]);
  expect(hits("Tokorozawa")).toEqual(["SI01:2,3,5,7"]);
  expect(hits("飯能")).toEqual(["SI01:2,3,5,7"]);
  expect(hits("TJ Liner")).toEqual(["TJ01:5"]);
  expect(hits("TJライナー")).toEqual(["TJ01:5"]);
  // English starts at a word, and "toward" is not a place.
  expect(codes("toward")).toEqual([]);
  expect(codes("juku")).toEqual([]);
  expect(codes("ine")).toEqual([]);
});

it("finds a line by a gate name printed on its signs", () => {
  expect(codes("中央通路西改札")).toEqual(["M25"]);
  expect(codes("Central Passage West Gate")).toEqual(["M25"]);
  expect(find("中央通路西改札")[0]).toMatchObject({ whole: false, faces: [], signs: [{ ja: "中央通路西改札", en: "Central Passage · West Gate" }] });
  expect(codes("南通路")).toEqual(["Y09"]);
  expect(codes("South Passage")).toEqual(["Y09"]);
  expect(codes("西通路東改札")).toEqual(["F09"]);
  expect(codes("West Passage")).toEqual(["F09"]);
  expect(codes("西武南口")).toEqual(["SI01"]);
  expect(codes("Seibu South Gate")).toEqual(["SI01"]);
  expect(codes("B1F改札口")).toEqual(["SI01"]);
  expect(codes("北改札")).toEqual([...JR, "TJ01"]);
  expect(codes("North Gate")).toEqual([...JR, "TJ01"]);
  // Central 2 is the JR opening and the Tobu gate of that number. Central 1 stays out.
  for (const q of ["Central 2", "central2", "中央2", "中央２"]) {
    const found = find(q);
    expect(found.map(m => m.line.code), q).toEqual([...JR, "TJ01"]);
    for (const m of found) {
      const names = [...m.signs, ...m.approaches.map(a => a.label)].flatMap(l => [l.ja, l.en]).join(" ");
      expect(names).toMatch(/2/);
      expect(names).not.toMatch(/1/);
    }
  }
});

it("keeps gate numbers with the operator, and street gates separate from basement gates", () => {
  for (const q of ["Tobu Central 1", "Tobu Central Gate 1", "Tobu Central 1 Gate", "東武 中央１"]) {
    expect(find(q), q).toMatchObject([{ line: { code: "TJ01" }, signs: [{ ja: "中央1改札口" }], approaches: [], faces: [] }]);
  }
  expect(find("Tobu Central 3")).toEqual([]);
  expect(find("Tobu North Gate")).toMatchObject([{ signs: [{ ja: "北改札口" }], approaches: [], faces: [] }]);
  expect(find("Central 2 Gate")).toEqual(find("Central 2"));
  expect(codes("JR Central 1")).toEqual(JR);
  expect(find("1F")).toMatchObject([{ signs: [{ ja: "1F改札口" }] }]);
  expect(find("B1F")).toMatchObject([{ signs: [{ ja: "B1F改札口" }] }]);
});

it("reads a number as a whole platform number, never as part of a station code or gate name", () => {
  for (const q of ["5", "５", "5番線", "５番線", "5番", "Platform 5", "platform5", "ホーム5", "5番ホーム", "track 5"]) {
    expect(hits(q), q).toEqual(["JY13:5", "TJ01:5", "SI01:5", "F09:5"]);
  }
  // Not JY13, SI01, TJ01, "Central 1", "1F" or "B1".
  expect(hits("1")).toEqual(["JA12:1", "TJ01:1", "SI01:1", "M25:1"]);
  expect(hits("2")).toEqual(["JS21:2", "TJ01:2", "SI01:2", "M25:2"]);
  expect(hits("8")).toEqual(["JY13:8"]);
  expect(hits("9")).toEqual([]);
  expect(hits("0")).toEqual([]);
  // The full number of a station code finds that line. There is no platform 13.
  expect(hits("13")).toEqual(["JY13"]);
  expect(hits("25")).toEqual(["M25"]);
  expect(hits("12")).toEqual(["JA12"]);
  expect(hits("21")).toEqual(["JS21"]);
  expect(hits("09")).toEqual(["Y09", "F09"]);
  expect(hits("01")).toEqual(["TJ01", "SI01"]);
  expect(hits("Platform 13")).toEqual([]);
  expect(hits("13番線")).toEqual([]);
  expect(hits("3")).toEqual(["JS21:3", "TJ01:3", "SI01:3", "Y09:3"]);
  // A change to the display language must not change a platform number.
  for (const face of lines.flatMap(l => l.faces)) {
    if (face.id === "seibu-platform-limited-express") expect(face.number).toBeNull();
    else expect(face.id.endsWith("-" + face.number)).toBe(true);
  }
});

it("combines words that each match the same line", () => {
  expect(hits("Seibu 1")).toEqual(["SI01:1"]);
  expect(find("Seibu Limited Express")).toMatchObject([{ faces: [{ id: "seibu-platform-limited-express" }] }]);
  expect(hits("Shonan Shinjuku 3")).toEqual(["JS21:3"]);
  expect(hits("Toward Shibuya")).toEqual(["F09:5"]);
  expect(hits("Toward Ogikubo")).toEqual(["M25:1,2"]);
  expect(hits("Yamanote to Ueno")).toEqual(["JY13:7,8"]);
  expect(hits("Yamanote Ueno")).toEqual(["JY13:7,8"]);
  expect(hits("山手線 上野")).toEqual(["JY13:7,8"]);
  expect(hits("Saikyo 1")).toEqual(["JA12:1"]);
  expect(hits("JY 5")).toEqual(["JY13:5"]);
  expect(hits("Shinjuku 5")).toEqual(["JY13:5"]);
  expect(hits("Shinjuku 3")).toEqual([]);
  expect(hits("JS21 3")).toEqual(["JS21:3"]);
  expect(hits("Omiya 3")).toEqual(["JS21:3"]);
  expect(hits("JR 7")).toEqual(["JY13:7"]);
  expect(hits("Yamanote 3")).toEqual([]);
  expect(hits("Yamanote 13")).toEqual([]);
  expect(hits("line 25")).toEqual([]);
  expect(hits("Yamanote Shibuya")).toEqual([]);
});

it("recognises a line before or after a destination, including Japanese without spaces", () => {
  for (const q of ["JR Yamanote Ueno", "Ueno Yamanote", "上野 山手線", "上野山手線", "JR山手線上野"]) {
    expect(hits(q), q).toEqual(["JY13:7,8"]);
  }
  for (const q of ["JR Yamanote 5", "Platform 5 Yamanote", "山手線5番線"]) expect(hits(q), q).toEqual(["JY13:5"]);
  expect(hits("Shinjuku Yamanote")).toEqual(["JY13:5,6"]);
  expect(hits("山手線内回り")).toEqual(["JY13:5,6"]);
  expect(hits("西武秩父 3")).toEqual(["SI01:3"]);
  expect(find("東武中央1改札")).toMatchObject([{ signs: [{ ja: "中央1改札口" }], approaches: [], faces: [] }]);
  expect(hits("3 Shinjuku")).toEqual([]);
  expect(hits("JR Yamanote 13")).toEqual([]);
});

it("keeps short line names usable with a destination or a platform", () => {
  for (const [name, place, full] of [
    ["山手", "上野", "Yamanote"], ["埼京", "1", "Saikyo"], ["副都心", "渋谷", "Fukutoshin"],
    ["東上線", "川越", "Tobu"], ["有楽町", "和光市", "Yurakucho"], ["丸の内", "荻窪", "Marunouchi"],
    ["湘南新宿", "3番線", "Shonan Shinjuku"], ["西武", "飯能", "Seibu"],
  ] as const) {
    const expected = hits(full + " " + place);
    expect(expected, name).toHaveLength(1);
    for (const q of [name + " " + place, place + " " + name, name + place]) expect(hits(q), q).toEqual(expected);
  }
  expect(hits("Tojo Kawagoe")).toEqual(["TJ01:1,2"]);
  expect(hits("Yamano Ueno")).toEqual(["JY13:7,8"]);
  expect(hits("JY 13 Ueno")).toEqual(["JY13:7,8"]);
  expect(hits("JY13上野")).toEqual(["JY13:7,8"]);
  expect(hits("湘南 新宿 3")).toEqual(["JS21:3"]);
  expect(hits("湘南 新宿 大宮")).toEqual(["JS21:3"]);
  for (const q of ["JR湘南 新宿 3", "湘南 新宿3番線", "JR湘南 新宿3番線"]) expect(hits(q), q).toEqual(["JS21:3"]);
});

it("does not turn the station name into a Seibu qualifier", () => {
  for (const q of ["To Ikebukuro", "Toward Ikebukuro", "to Ikebukuro Station"]) expect(hits(q), q).toEqual(ALL);
  for (const station of ["池袋", "池袋駅", "Ikebukuro", "Ikebukuro Station"]) {
    expect(codes(station)).toEqual(ALL);
    for (const n of [1, 2, 3, 4, 5, 6, 7, 8]) {
      expect(hits(station + " " + n + "番線")).toEqual(hits(String(n)));
      expect(hits("Platform " + n + " " + station)).toEqual(hits(String(n)));
    }
  }
  expect(hits("池袋5番線")).toEqual(hits("5番線"));
  expect(hits("Ikebukuro Platform 5")).toEqual(hits("5番線"));
  expect(hits("JR 池袋 5番線")).toEqual(["JY13:5"]);
  expect(hits("池袋線 5番線")).toEqual(["SI01:5"]);
  expect(hits("Ikebukuro Line 5")).toEqual(["SI01:5"]);
});

it("round-trips every numbered face under its own code and both displayed line names", () => {
  for (const { name, code, faces } of lines) for (const face of faces) {
    if (face.number === null) continue;
    const n = face.number;
    for (const query of [code + " " + n, name.en + " " + n, "Platform " + n + " " + name.en,
      name.ja + n + "番線", n + "番線 " + name.ja]) {
      expect(hits(query), query).toEqual([code + ":" + n]);
    }
  }
});

it("intersects independent Japanese platform and direction terms in either order", () => {
  for (const [a, b, expected] of [
    ["7番線", "上野", ["JY13:7"]], ["5番線", "新宿", ["JY13:5"]], ["4番線", "大宮", ["JA12:4"]],
    ["上野", "外回り", ["JY13:7,8"]], ["大宮", "赤羽", ["JA12:4", "JS21:3"]],
    ["所沢", "西武", ["SI01:2,3,5,7"]], ["3番線", "新宿", []], ["上野", "内回り", []],
  ] as const) {
    for (const query of [a + " " + b, b + "　" + a]) expect(hits(query), query).toEqual(expected);
  }
  for (const { code, faces } of lines) for (const face of faces) {
    if (face.number === null) continue;
    const number = face.number + "番線";
    const detail = face.label.ja.split(" · ")[1];
    for (const word of detail?.split("・") ?? []) {
      for (const q of [number + " " + word, word + " " + number]) {
        const results = find(q);
        expect(results.find(m => m.line.code === code)?.faces, q).toContain(face);
        for (const result of results) expect(result.faces.every(f => f.number === face.number), q).toBe(true);
      }
    }
  }
});

it("returns nothing for text the inventories do not contain", () => {
  for (const q of ["Narita", "新幹線", "Tokyo", "zzz", "100", "Exit 35", "池袋駅前"]) expect(codes(q), q).toEqual([]);
});

it("adds no stop: every result is the listed line with a subset of its own platforms, signs and approaches", () => {
  for (const q of ["Shinjuku", "5", "中央2", "North Gate", "JY13", "Yamanote Ueno", "J", "改札", "線", "platform"]) {
    for (const m of find(q)) {
      expect(lines).toContain(m.line);
      for (const f of m.faces) expect(m.line.faces).toContain(f);
      for (const s of m.signs) expect(m.line.signs).toContain(s);
      for (const a of m.approaches) expect(m.line.approaches).toContain(a);
    }
  }
  // Only JR faces can be walked to. The five other operators stay previews under any query.
  for (const m of find("platform")) {
    expect(m.line.faces.some(f => f.poiId !== null)).toBe(JR.includes(m.line.code));
    if (!JR.includes(m.line.code)) expect(m.line.approaches.length).toBe(m.line.code === "TJ01" ? 1 : 0);
  }
  expect(codes("platform")).toEqual(ALL);
});

it("folds width, case, macrons, katakana and separators", () => {
  expect(foldTrain("ＪＹ－１３")).toBe("jy13");
  expect(foldTrain(" Ōmiya ")).toBe("omiya");
  expect(foldTrain("丸ノ内線")).toBe("丸の内線");
  expect(foldTrain("Shonan–Shinjuku Line")).toBe("shonanshinjukuline");
  expect(foldTrain("ガード")).toBe("がーど");
});
