// @vitest-environment jsdom
// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { afterEach, expect, it, vi } from "vitest";
import { parseStationFiles, type StationBundle } from "@gteki/schema";
import manifest from "../../../../stations/ikebukuro/gteki/station.json";
import graph from "../../../../stations/ikebukuro/gteki/graph.json";
import pois from "../../../../stations/ikebukuro/gteki/pois.json";
import tenants from "../../../../stations/ikebukuro/gteki/tenants.json";
import type { Lang } from "../i18n.ts";
import { centralServices } from "./centralServices.ts";

const parsed = parseStationFiles(manifest, graph, pois, tenants);
if (!parsed.ok) throw new Error(JSON.stringify(parsed.issues));
const bundle = parsed.bundle;
const COUNTS = { toilet: 24, elevator: 8, escalator: 15, locker: 7, atm: 12, service: 29 };
const records = bundle.pois.filter(p => p.category in COUNTS);

function open(base: StationBundle = bundle, lang: Lang = "en") {
  const root = centralServices(base, lang);
  const input = root.querySelector("input")!;
  const items = () => [...root.querySelectorAll<HTMLElement>(".cs-item")];
  const ids = () => items().map(e => e.dataset.facility!);
  const type = (id: string) => root.querySelector<HTMLButtonElement>(`[data-type="${id}"]`)!;
  const find = (q: string) => {
    input.value = q;
    input.dispatchEvent(new Event("input"));
    return ids();
  };
  /** Each type in turn, from an empty search. */
  const everything = () => {
    find("");
    return Object.keys(COUNTS).flatMap(id => { type(id).click(); return items(); });
  };
  return { root, input, items, ids, type, find, everything };
}
const text = (e: Element, selector: string) => e.querySelector(selector)?.textContent ?? "";

it("starts with six counted types and no listings", () => {
  const { root, ids, type } = open();
  expect(ids()).toEqual([]);
  for (const [id, n] of Object.entries(COUNTS)) {
    expect(type(id).querySelector(".cs-number")!.textContent).toBe(String(n));
    type(id).click();
    expect(type(id).getAttribute("aria-pressed")).toBe("true");
    expect(ids().sort()).toEqual(records.filter(p => p.category === id).map(p => p.id).sort());
  }
  type("service").click();
  expect(ids()).toEqual([]);
  expect(root.querySelectorAll('[aria-pressed="true"]')).toHaveLength(0);
});

it("keeps the exact Japanese, source and dated check on all 95 records in both languages", () => {
  for (const lang of ["en", "ja"] as const) {
    const listed = open(bundle, lang).everything();
    expect(listed).toHaveLength(95);
    for (const e of listed) {
      const poi = records.find(p => p.id === e.dataset.facility)!;
      expect(text(e, ".cs-staff-name")).toBe(poi.names.find(n => n.lang === "ja")!.text);
      expect(text(e, ".cs-date")).toContain(`${poi.evidence.checkedDate} JST`);
      for (const id of poi.evidence.sourceIds) {
        const source = bundle.sources.find(s => s.id === id)!;
        expect(text(e, ".cs-source")).toContain(source.publisher);
        expect(text(e, ".cs-source")).toContain(source.title);
      }
      // Whatever area the record prints is on the card shown to staff.
      const printed = /^(.*?)。未確認・案内ルートなし/.exec(poi.notes!.find(n => n.lang === "ja")!.text)?.[1];
      if (printed) for (const part of printed.split(/[ 　]+/)) expect(text(e, ".cs-staff")).toContain(part);
    }
  }
});

it("explains printed areas in English and leaves unestablished names in Japanese", () => {
  const listed = open().everything();
  const clue = (id: string) => text(listed.find(e => e.dataset.facility === id)!, ".cs-clue");
  for (const e of listed) {
    expect(text(e, "summary strong")).toMatch(/^[\x20-\x7e·’]+$/);
    expect(text(e, ".cs-clue")).toMatch(/[A-Za-z0-9]/);
  }
  const left = new Set(listed.flatMap(e => [...e.querySelectorAll(".cs-clue [lang=ja]")].map(x => x.textContent!))
    .filter(s => !/^\d+番地$/.test(s)));
  expect(left).toEqual(new Set(["南東口", "南西口", "中央口", "東口", "西口", "西武南口"]));
  expect(clue("metro-f-lift-1")).toBe("Platform, center – Mezzanine – West Passage East Gate");
  expect(clue("metro-f-lift-3")).toBe("West Passage East Gate – Exit C1b");
  expect(clue("metro-m-escalator-2")).toBe("Up · Platform, Ogikubo end – Central Passage East Gate");
  expect(clue("toilet-ikb-metro-001")).toBe("Marunouchi Line · Plaza outside Central Passage East Gate");
  expect(clue("toilet-ikb-tobudept-012")).toBe("11–15F");
  expect(clue("atm-ikb-metro-011")).toBe("Tokyo Metro Ikebukuro Station · Beside the ticket machines · Near C8");
  expect(clue("tobu-tj-lift-1")).toBe("No area stated");
});

it("shows the side of the gates only where the source prints it", () => {
  const listed = open().everything();
  const gate = (id: string) => text(listed.find(e => e.dataset.facility === id)!, ".cs-gate");
  expect(gate("toilet-ikb-metro-001")).toBe("Outside the fare gates");
  expect(gate("toilet-ikb-metro-003")).toBe("Inside the fare gates");
  expect(gate("metro-m-lift-1")).toBe("Inside the fare gates");
  for (const id of ["metro-m-escalator-1", "tobu-tj-toilet-1", "atm-ikb-metro-007"]) expect(gate(id)).toBe("");
});

afterEach(() => { vi.useRealTimers(); });

it("shows printed hours with the day they were read", () => {
  vi.useFakeTimers({ toFake: ["Date"] }).setSystemTime(new Date("2026-11-01T00:00:00Z"));
  const listed = open().everything();
  const hours = (id: string) => text(listed.find(e => e.dataset.facility === id)!, ".cs-hours");
  expect(hours("service-ikb-seibu-003")).toBe("Printed hours: 7:00～22:30 (read 2026-10-25 JST)");
  expect(hours("metro-f-escalator-4")).toBe("Printed hours: First train～24：15 · 始発～24：15 (read 2026-10-24 JST)");
  expect(listed.filter(e => e.querySelector(".cs-hours"))).toHaveLength(6);
});

it.each(["en", "ja"] as const)("ages structured and escalator readings independently in %s", lang => {
  vi.useFakeTimers({ toFake: ["Date"] });
  const ids = ["metro-f-escalator-4", "service-ikb-seibu-003"];
  const base = { ...bundle, pois: records.filter(p => ids.includes(p.id)) };
  const shown = (utc: string) => {
    vi.setSystemTime(new Date(utc));
    const rows = open(base, lang).everything();
    return ids.map(id => {
      const row = rows.find(e => e.dataset.facility === id)!;
      const date = row.querySelector(".cs-source .cs-date");
      expect(date).toBeTruthy();
      expect([...row.querySelectorAll(".cs-date")]).toEqual([date]);
      return row.querySelector(".cs-hours")?.textContent ?? null;
    });
  };
  expect(shown("2026-10-23T23:59:59Z")).toEqual([null, null]);
  expect(shown("2026-10-24T00:00:00Z")).toEqual([expect.stringContaining("始発"), null]);
  const stale = lang === "ja" ? "90日" : "90 days";
  const warning = expect.stringContaining(stale);
  expect(shown("2027-01-23T00:00:00Z")).toEqual([warning, expect.not.stringContaining(stale)]);
  expect(shown("2027-04-22T00:00:00Z")).toEqual([warning, warning]);
  expect(shown("2027-04-22T00:00:01Z")).toEqual([null, warning]);
  expect(shown("2027-04-23T00:00:01Z")).toEqual([null, null]);
});

it("finds facilities by English, Japanese, line, exit and full-width text", () => {
  const { find } = open();
  for (const q of ["restrooms", "トイレ", "お手洗い", "toilet"]) expect(find(q), q).toHaveLength(24);
  for (const q of ["lifts", "エレベーター"]) expect(find(q), q).toHaveLength(8);
  for (const q of ["Seven Bank", "ｾﾌﾞﾝ銀行", "セブン銀行"]) expect(find(q), q).toHaveLength(5);
  for (const q of ["AED", "ａｅｄ", "defibrillator"]) expect(find(q), q).toHaveLength(5);
  expect(find("luggage")).toHaveLength(7);
  expect(find("currency exchange")).toHaveLength(3);
  expect(find("Fukutoshin elevator")).toEqual(["metro-f-lift-1", "metro-f-lift-2", "metro-f-lift-3"]);
  for (const q of ["有楽町線トイレ", "Ｙ０９ toilet"]) expect(find(q), q).toEqual(["toilet-ikb-metro-002"]);
  for (const q of ["exit 34", "３４番出口", "34番出入口", "出口34"]) expect(find(q), q).toEqual(["metro-m-lift-2"]);
  for (const q of ["Exit C9", "Ｃ９"]) expect(find(q), q).toEqual(["metro-f-lift-2"]);
  expect(find("lost property")).toEqual(["service-ikb-seibu-003"]);
  expect(find("Seibu South Exit lost property")).toEqual(["service-ikb-seibu-003"]);
  expect(find("women’s toilet")).toEqual(["toilet-ikb-esola-001"]);
  expect(find("toilet 12F")).toEqual(["toilet-ikb-tobudept-012"]);
});

it("searches every type, narrows by type, and recovers from no match", () => {
  const { root, input, find, type, ids } = open();
  type("toilet").click();
  expect(find("Tobu Department lockers")).toHaveLength(5);
  find("C6");
  type("service").click();
  expect(ids()).toEqual(["service-ikb-metro-004"]);
  expect(find("zzzz")).toEqual([]);
  expect(text(root, "[role=status]")).toContain("No matches");
  expect(type("toilet").disabled).toBe(true);
  root.querySelector<HTMLButtonElement>(".cs-clear")!.click();
  expect(input.value).toBe("");
  expect(type("toilet").disabled).toBe(false);
  expect(ids()).toEqual([]);
});

it("offers no route, position or in-app link", () => {
  const { root, everything } = open();
  const urls = new Set(bundle.sources.map(s => s.url));
  for (const e of everything()) {
    expect(e.querySelector("button, [data-stop], [data-route]")).toBeNull();
    for (const a of e.querySelectorAll("a")) expect(urls.has(a.getAttribute("href")!)).toBe(true);
  }
  expect([...root.querySelectorAll("button")].every(b => b.matches(".cs-type, .cs-clear"))).toBe(true);
});

it("leaves out records that gain a place and survives missing data", () => {
  const placed = structuredClone(bundle);
  const [a, b, c] = placed.pois.filter(p => p.category === "toilet");
  Object.assign(a!, { displayPosition: [0, 0, 0] });
  Object.assign(b!, { connectorNodeIds: [placed.nodes[0]!.id] });
  Object.assign(c!, { approximatePosition: { x: 0, y: 0 } });
  const view = open(placed);
  view.type("toilet").click();
  expect(view.ids()).toHaveLength(21);
  for (const p of [a!, b!, c!]) expect(view.ids()).not.toContain(p.id);

  const bare = { ...bundle, sources: [], pois: [{ ...records[0]!, names: [], notes: undefined, aliases: [] }] };
  const [only] = open(bare).everything();
  expect(text(only!, ".cs-source")).toContain("not recorded");
  for (const base of [{ ...bundle, pois: [] }, {} as StationBundle]) {
    expect(centralServices(base, "en").textContent).toContain("No facility listings available.");
  }
});
