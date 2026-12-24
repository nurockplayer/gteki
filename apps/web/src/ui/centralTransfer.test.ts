// @vitest-environment jsdom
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
import { findTrains, type TrainMatch } from "./centralTrainFind.ts";
import type { CentralStop } from "./centralWalk.ts";
import { centralTransfer, transferCard } from "./centralTransfer.ts";

const parsed = parseStationFiles(manifest, graph, pois, tenants);
if (!parsed.ok) throw new Error(JSON.stringify(parsed.issues));
const { lines } = await ikebukuroTrips(parsed.bundle, await previewBundle(parsed.bundle));

// The neutral free junction as `centralJunctions` lists it, beside two stops that must never be taken.
const west: CentralStop = { poiId: "b1:c_w", label: { ja: "中央通路 西側", en: "Central Passage west" }, hall: true };
const junctions: CentralStop[] = [
  { poiId: "b1:or_n", label: { ja: "オレンジロード・中央通路側", en: "Orange Road · Central Passage end" }, hall: true },
  west,
  { poiId: "central-passage", label: { ja: "中央通路", en: "Central Passage" }, hall: true },
];
const whole = (code: string): TrainMatch => {
  const line = lines.find(l => l.code === code)!;
  return { line, whole: true, faces: [], signs: [], approaches: [] };
};
const tie = lines.find(l => l.code === "TJ01")!.approaches[0]!;
const TOBU = "TJ01>" + tie.poiId;
/** `M25>b1:c_w` for each row that offers a transfer walk for this search. */
const offers = (q: string, stops = junctions) => findTrains(lines, q)!.flatMap(m => {
  const guide = centralTransfer(m, stops);
  return guide ? [m.line.code + ">" + guide.stop.poiId] : [];
});

it("offers one passage walk on M25 and TJ01, and none on any other line", () => {
  expect(tie.poiId).toBe("b1:c_w");
  expect(lines.flatMap(l => centralTransfer(whole(l.code), junctions)?.stop.poiId ?? [])).toEqual([tie.poiId, "b1:c_w"]);
  expect(centralTransfer(whole("M25"), junctions)!.stop).toBe(west);
  // TJ01 keeps its own limited tie. It is the row's existing approach, not a second button.
  const tobu = whole("TJ01");
  expect(centralTransfer(tobu, junctions)!.stop).toBe(tie);
  expect(centralTransfer(tobu, [])!.stop).toBe(tie);
});

it("accepts the TJ01 tie only from the row's own validated passage approaches", () => {
  const tobu = whole("TJ01");
  expect(centralTransfer({ ...tobu, approaches: [tie] }, junctions)!.stop).toBe(tie);
  const gate1 = tobu.line.signs.filter(s => s.ja === "中央1改札口");
  expect(gate1).toHaveLength(1);
  expect(centralTransfer({ ...tobu, signs: gate1 }, junctions)).toBeNull();
  // The junction list alone never gives TJ01 a walk, nor does another approach.
  expect(centralTransfer({ ...tobu, line: { ...tobu.line, approaches: [] } }, junctions)).toBeNull();
  const other = { ...tie, poiId: "tobu-central-gate-1" };
  expect(centralTransfer({ ...tobu, line: { ...tobu.line, approaches: [other] } }, junctions)).toBeNull();
});

it("takes the M25 walk only from the free B1 junction, never from a gate", () => {
  expect(centralTransfer(whole("M25"), [])).toBeNull();
  expect(centralTransfer(whole("M25"), junctions.filter(j => j !== west))).toBeNull();
  const { hall: _, ...unmarked } = west;
  expect(centralTransfer(whole("M25"), [unmarked])).toBeNull();
  expect(centralTransfer(whole("M25"), [{ ...west, exit: "foot" }])).toBeNull();
  for (const poiId of ["metro-m-central-west-gate", "tobu-central-gate-2", "c_w", "central-passage"]) {
    expect(centralTransfer(whole("M25"), [{ ...west, poiId }]), poiId).toBeNull();
  }
  // Without the printed West Gate sign there is nothing to tie the walk to.
  const m25 = whole("M25");
  const unsigned = { ...m25, line: { ...m25.line, signs: m25.line.signs.filter(s => s.ja !== "中央通路西改札") } };
  expect(centralTransfer(unsigned, junctions)).toBeNull();
});

it("keeps the walk for a search naming its own gate, line or platform", () => {
  for (const q of ["中央通路西改札", "Central Passage West Gate", "West Gate", "M25", "丸ノ内線", "Marunouchi", "Ogikubo"]) {
    expect(offers(q), q).toEqual(["M25>b1:c_w"]);
  }
  for (const q of ["中央2改札口", "Tobu Central 2", "Tobu Central Gate 2", "東武 中央2", "TJ01", "東武東上線", "Kawagoe"]) {
    expect(offers(q), q).toEqual([TOBU]);
  }
  // The JR rows that share the number have no transfer guide.
  expect(offers("Central 2")).toEqual([TOBU]);
});

it("offers no walk for a search naming any other gate", () => {
  for (const q of ["中央通路中央改札", "Central Passage Central Gate", "中央通路東改札", "Central Passage East Gate", "East Gate",
    "中央1改札口", "Central Gate 1", "Tobu Central 1", "東武 中央１", "Tobu North Gate", "北改札", "North Gate",
    "Tobu South Gate", "南改札", "South Gate", "南通路西改札", "西通路東改札", "Seibu South Gate", "B1F改札口"]) {
    expect(findTrains(lines, q)!.length, q).toBeGreaterThan(0);
    expect(offers(q), q).toEqual([]);
  }
});

it("never hands either row a platform or the other row's stop", () => {
  const platforms = new Set(lines.flatMap(l => l.faces.map(f => f.id)));
  const faces = lines.flatMap(l => l.faces.map(f => ({ poiId: f.id, label: f.label, hall: true as const })));
  for (const q of ["", "1", "2", "Platform 5", "Ogikubo", "Kawagoe", "Ikebukuro", "改札", "Central", "中央通路"]) {
    const rows = findTrains(lines, q) ?? lines.map(l => whole(l.code));
    for (const m of rows) {
      const stop = centralTransfer(m, [...faces, ...junctions])?.stop.poiId;
      expect(platforms.has(stop!), q).toBe(false);
      expect(stop, q + " " + m.line.code).toBe(m.line.code === "M25" ? "b1:c_w" : m.line.code === "TJ01" ? tie.poiId : undefined);
    }
  }
});

it("puts the walk first, then the Japanese gate name, the end point, a staff request and the operator map", () => {
  const cases = [
    ["M25", "丸ノ内線 中央通路西改札", "丸ノ内線の中央通路西改札はどこですか。",
      "https://www.tokyometro.jp/station/ikebukuro/yardmap/index_print.html"],
    ["TJ01", "東武東上線 中央2改札口", "東武東上線の中央2改札口はどこですか。",
      "https://www.tobu.co.jp/railway/guide/station/info/7105.html"],
  ] as const;
  for (const [code, gate, ask, url] of cases) for (const lang of ["en", "ja"] as const) {
    const guide = centralTransfer(whole(code), junctions)!;
    const go = document.createElement("button");
    go.dataset.stop = guide.stop.poiId;
    go.textContent = guide.stop.label[lang] + "\u00a0→";
    const card = transferCard(guide, lang, go);
    expect(card.dataset.transfer).toBe(code);
    expect(card.firstElementChild).toBe(go);
    expect(card.querySelectorAll("button, [data-stop]")).toHaveLength(1);
    expect(go.textContent).toContain(lang === "ja" ? "中央通路まで" : "Central Passage only");
    expect(go.textContent).not.toContain(west.label[lang]);
    expect(card.querySelector(".ct-ends")!.textContent).toMatch(lang === "ja" ? /改札外.*ホームへは案内しません/ : /outside the gates.*does not reach the gate or the platforms/);
    const name = card.querySelector<HTMLElement>(".ct-name")!, shown = card.querySelector<HTMLElement>(".ct-ask")!;
    expect([name.textContent, name.lang, shown.textContent, shown.lang]).toEqual([gate, "ja", ask, "ja"]);
    expect(card.querySelectorAll(".ct-en")).toHaveLength(lang === "en" ? 2 : 0);
    const links = [...card.querySelectorAll("a")];
    expect(links.map(a => [a.href, a.target, a.rel])).toEqual([[url, "_blank", "noopener noreferrer"]]);
  }
});

it("keeps the reason on a walk that cannot start", () => {
  const guide = centralTransfer(whole("M25"), junctions)!;
  const go = document.createElement("button");
  go.disabled = true;
  go.textContent = west.label.en + " · You are here";
  transferCard(guide, "en", go);
  expect(go.textContent).toBe("Central Passage only · toward Marunouchi West Gate · You are here");
});
