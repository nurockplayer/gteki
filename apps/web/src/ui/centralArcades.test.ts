// @vitest-environment jsdom
// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parseStationFiles } from "@gteki/schema";
import manifest from "../../../../stations/ikebukuro/gteki/station.json";
import graph from "../../../../stations/ikebukuro/gteki/graph.json";
import pois from "../../../../stations/ikebukuro/gteki/pois.json";
import tenants from "../../../../stations/ikebukuro/gteki/tenants.json";
import { centralArcades, findArcadeShops, readTime } from "./centralArcades.ts";
import { centralPicker } from "./centralPicker.ts";

const parsed = parseStationFiles(manifest, graph, pois, tenants);
if (!parsed.ok) throw new Error(JSON.stringify(parsed.issues));
const base = parsed.bundle, now = new Date("2026-12-22T05:23:00Z");
const arcades = centralArcades(base, now);
const find = (q: string) => findArcadeShops(arcades, q);
const ids = (q: string) => find(q).map(h => h.shop.id).sort();

describe("station shop data", () => {
  it("lists every unplaced shop once, except the two centres with floor guides", () => {
    const expected = base.pois.filter(p => p.category === "shop" && !p.connectorNodeIds.length &&
      !/^shop-ikb-(?:esola(?:-|$)|lumine-)/.test(p.id)).map(p => p.id);
    expect(arcades.flatMap(a => a.shops.map(s => s.id)).sort()).toEqual(expected.sort());
    expect(arcades.map(a => [a.id, a.shops.length])).toEqual([
      ["isp", 55], ["hope", 43], ["echika", 24], ["emio", 11], ["seibu", 2], ["metro", 3], ["jr", 1],
    ]);
  });

  it("takes halls and areas from the listing and leaves unstated ones empty", () => {
    const zones = (id: string) => [...new Set(arcades.find(a => a.id === id)!.shops.map(s => s.zone?.en ?? null))];
    expect(zones("isp")).toHaveLength(3);
    expect(zones("isp")).toEqual(expect.arrayContaining(["South Hall", "North Hall", "Brick Street"]));
    expect(zones("hope")).toEqual(["South Zone", "Center Zone", "North Zone"]);
    expect(zones("emio")).toEqual([null]);
    const shop = (id: string) => arcades.flatMap(a => a.shops).find(s => s.id === id)!;
    // The Metro page does not say where this one is, although its hours link points at Echika.
    expect(shop("shop-ikb-mr-001").zone).toBeNull();
    expect(shop("shop-ikb-echika-1129").zone).toEqual({ ja: "改札外", en: "Outside the ticket gates" });
    expect(shop("shop-ikb-newdays-ikebukuro").zone?.en).toBe("1F, East Exit side, outside the JR gates");
  });

  it("drops a shop whose notes do not carry the centre's label", () => {
    const id = "shop-ikb-hope-001";
    const changed = { ...base, pois: base.pois.map(p => p.id === id ? { ...p, notes: [] } : p) };
    expect(centralArcades(changed, now).flatMap(a => a.shops).some(s => s.id === id)).toBe(false);
  });

  it("gives read instants in JST and counts JST calendar days", () => {
    expect(arcades[0]!.reads).toEqual([{ publisher: "池袋ショッピングパーク", at: "2026-10-24 09:40 JST", days: 59 }]);
    expect(readTime("2026-12-21T14:59:00Z", now)).toEqual({ at: "2026-12-21 23:59 JST", days: 1 });
    expect(readTime("2026-12-21T15:00:00Z", now)).toEqual({ at: "2026-12-22 00:00 JST", days: 0 });
    expect(readTime("2026-12-20", now)).toEqual({ at: "2026-12-20", days: 2 });
    expect(readTime("2027-01-01", now).days).toBeNull();
  });
});

describe("station shop search", () => {
  it("finds one brand across centres in any width", () => {
    const starbucks = ids("スターバックス");
    expect(starbucks).toHaveLength(4);
    expect(new Set(find("スターバックス").map(h => h.arcade.id))).toEqual(new Set(["isp", "echika", "emio"]));
    expect(ids("ｽﾀｰﾊﾞｯｸｽ")).toEqual(starbucks);
    expect(ids("Starbucks")).toEqual(starbucks);
  });

  it("ignores case and Latin accents but keeps kana voicing", () => {
    expect(ids("ＬÀwson")).toEqual(["shop-ikb-metro-001"]);
    expect(ids("かがり")).toEqual(["shop-ikb-echika-1090"]);
    expect(ids("かかり")).toEqual([]);
  });

  it("finds a centre in both languages, and a hall within it", () => {
    for (const q of ["ＩＳＰ", "池袋ショッピングパーク", "ikebukuro shopping park"]) expect(find(q)).toHaveLength(55);
    expect(ids("Échika")).toEqual(ids("エチカ"));
    expect(find("echika")).toHaveLength(24);
    expect(find("ISP 北館")).toHaveLength(20);
    expect(find("hope center south")).toHaveLength(23);
  });

  it("does not pull in whole centres for one letter or an empty query", () => {
    expect(find("i").every(h => h.shop.terms.some(n => n.normalize("NFKC").toLowerCase().includes("i")))).toBe(true);
    for (const q of ["", "　", "・"]) expect(find(q)).toEqual([]);
  });
});

describe("Shopping tab", () => {
  const { showModal, close } = HTMLDialogElement.prototype;
  const take = vi.fn(() => true), directory = vi.fn();
  const $$ = (q: string) => [...document.querySelectorAll<HTMLElement>(q)];
  const open = async (lang: "ja" | "en") => {
    await centralPicker(document.body, base, base, lang, () => true, take, directory, () => 100);
    $$(".cp-tabs button")[1]!.click();
  };
  const type = (q: string) => {
    const box = document.querySelector<HTMLInputElement>(".cp-find")!;
    box.value = q;
    box.dispatchEvent(new Event("input"));
  };
  const unfold = (id: string) => {
    const d = document.querySelector<HTMLDetailsElement>(`[data-arcade="${id}"]`)!;
    d.open = true;
    d.dispatchEvent(new Event("toggle"));
    return d;
  };
  beforeEach(() => {
    vi.clearAllMocks();
    document.body.replaceChildren();
    HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) { this.open = true; };
    HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) { this.open = false; };
  });
  afterEach(() => { Object.assign(HTMLDialogElement.prototype, { showModal, close }); });

  it("keeps the six buildings and ISP directions, and builds no shop rows until a centre opens", async () => {
    await open("en");
    expect($$("[data-store]")).toHaveLength(6);
    expect($$('[data-stop="exit-36"]')).toHaveLength(1);
    expect($$(".cp-arcade")).toHaveLength(7);
    expect($$(".cp-tenant")).toHaveLength(0);
  });

  it("browses a centre by hall, twenty rows at a time, with no way to walk or open a floor guide", async () => {
    await open("en");
    const isp = unfold("isp");
    expect(isp.querySelector(".cp-arcade-read")!.textContent).toContain("2026-10-24 09:40 JST");
    const chips = [...isp.querySelectorAll<HTMLButtonElement>(".cp-zone")];
    expect(chips[0]!.textContent).toBe("All 55");
    expect(chips.map(c => c.textContent)).toEqual(expect.arrayContaining(["South Hall 33", "North Hall 20", "Brick Street 2"]));
    expect(isp.querySelectorAll(".cp-tenant")).toHaveLength(20);
    isp.querySelector<HTMLButtonElement>(".cp-rest")!.click();
    expect(isp.querySelectorAll(".cp-tenant")).toHaveLength(40);
    expect(document.activeElement).toBe(isp.querySelectorAll(".cp-tenant")[20]);
    chips.find(c => c.textContent === "Brick Street 2")!.click();
    expect(isp.querySelectorAll(".cp-tenant")).toHaveLength(2);
    expect(isp.querySelector<HTMLButtonElement>(".cp-rest")!.hidden).toBe(true);
    for (const row of isp.querySelectorAll<HTMLElement>(".cp-tenant")) {
      expect(row.textContent).toContain("Location and status unverified");
      expect(row.querySelector("button, a, [data-stop]")).toBeNull();
      row.click();
    }
    expect(take).not.toHaveBeenCalled();
    expect(directory).not.toHaveBeenCalled();
  });

  it("keeps one ISP summary and stop when searching ＩＳＰ, with its shops listed below", async () => {
    await open("en");
    type("ＩＳＰ");
    expect($$(".cp-row summary")).toHaveLength(1);
    expect($$('[data-stop="exit-36"]')).toHaveLength(1);
    expect($$(".cp-tenant")).toHaveLength(20);
    expect($$(".cp-arcade")).toHaveLength(0);
    expect(document.querySelector(".cp-count")!.textContent).toContain("55 station listings, location unverified");
  });

  it("separates station listings from the floor-guide results for the same brand", async () => {
    await open("ja");
    type("スターバックス");
    expect($$(".cp-hit").length).toBeGreaterThan(0);
    expect($$(".cp-tenant")).toHaveLength(4);
    expect($$(".cp-guides .cp-tenant, .cp-arcades .cp-hit")).toHaveLength(0);
    expect(document.querySelector(".cp-arcades")!.textContent).toContain("位置・営業状況は未確認");
    $$(".cp-hit")[0]!.click();
    expect(directory).toHaveBeenCalledTimes(1);
  });

  it("shows station listings when no floor guide matches, and says so when nothing does", async () => {
    await open("en");
    type("NewDays");
    expect($$(".cp-hit")).toHaveLength(0);
    expect($$(".cp-tenant")).toHaveLength(1);
    expect($$(".cp-tenant")[0]!.textContent).toContain("JR Ikebukuro Station · 1F, East Exit side, outside the JR gates");
    type("zzzz");
    expect($$(".cp-tenant")).toHaveLength(0);
    expect(document.querySelector(".cp-count")!.textContent).toBe("No matching listings in these guides.");
  });
});
