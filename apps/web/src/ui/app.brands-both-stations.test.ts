// @vitest-environment jsdom
import fs from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parseStationFiles, type StationBundle } from "@gteki/schema";
import { createSearchIndex } from "@gteki/search";
import { createRouter, DEFAULT_PROFILE, routePolyline, type PolylinePoint, type RouteResult } from "@gteki/navigation";
import { polylineLengthM } from "../explorer/guidePace.ts";
import { stationCrossing } from "./stationCrossing.ts";
import type { LoadedStation, StationEntry } from "../registry.ts";
import type { Lang } from "../i18n.ts";
import ikbStation from "../../../../stations/ikebukuro/gteki/station.json" with { type: "json" };
import ikbGraph from "../../../../stations/ikebukuro/gteki/graph.json" with { type: "json" };
import ikbPois from "../../../../stations/ikebukuro/gteki/pois.json" with { type: "json" };
import ikbTenants from "../../../../stations/ikebukuro/gteki/tenants.json" with { type: "json" };
import sjkStation from "../../../../stations/shinjuku/gteki/station.json" with { type: "json" };
import sjkGraph from "../../../../stations/shinjuku/gteki/graph.json" with { type: "json" };
import sjkPois from "../../../../stations/shinjuku/gteki/pois.json" with { type: "json" };
import sjkTenants from "../../../../stations/shinjuku/gteki/tenants.json" with { type: "json" };

vi.mock("../explorer/explorer.ts", () => ({ Explorer: class {} }));
vi.mock("../registry.ts", () => ({ listStations: vi.fn(), PRIVATE_BUILD: false, StationLoadError: class extends Error {} }));
import { App } from "./app.ts";
import { writeRecent } from "./emptySuggestions.ts";

type Harness = {
  s: {
    lang: Lang; entries: StationEntry[]; entry: StationEntry; loaded: LoadedStation;
    search: ReturnType<typeof createSearchIndex>; router: ReturnType<typeof createRouter>;
    origin?: { kind: "poi"; poi: StationBundle["pois"][number] };
    filter: "shop" | "toilet" | "elevator" | null; destination: { id: string } | null; destinationTenant: { id: string } | null;
  };
  ui: { toNote: HTMLElement; fromInput: HTMLInputElement; fromResults: HTMLElement; toInput: HTMLInputElement; toResults: HTMLElement };
  combo: { to: { count: number } };
  stationReady: boolean;
  layout(): void;
  openStation(entry: StationEntry, fromId: string | null, toId: string): Promise<void>;
  explorer: unknown;
};

function bundleOf(manifest: unknown, graph: unknown, pois: unknown, tenants: unknown): StationBundle {
  const parsed = parseStationFiles(manifest, graph, pois, tenants);
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.issues));
  return parsed.bundle;
}
const bundles = {
  ikebukuro: bundleOf(ikbStation, ikbGraph, ikbPois, ikbTenants),
  shinjuku: bundleOf(sjkStation, sjkGraph, sjkPois, sjkTenants),
};
const brands = ["ユニクロ", "スターバックス", "アンタイトル"];
function mounted(key: keyof typeof bundles) {
  const entries: StationEntry[] = Object.entries(bundles).map(([key, bundle]) => ({
    key, label: key === "ikebukuro" ? "池袋" : "新宿", synthetic: false,
    loadDirectory: vi.fn(async () => bundle),
    load: vi.fn(async () => ({ key, bundle, scene: null, sceneImportError: null, issues: [], assetUrls: new Map() })),
  }));
  const root = document.createElement("div");
  document.body.append(root);
  const a = new App(root) as unknown as Harness;
  a.s.lang = "ja";
  a.s.entries = entries;
  a.s.entry = entries.find((entry) => entry.key === key)!;
  a.layout();
  a.s.loaded = { key, bundle: bundles[key], scene: null, sceneImportError: null, issues: [], assetUrls: new Map() };
  a.s.search = createSearchIndex(bundles[key]);
  a.s.router = createRouter(bundles[key]);
  a.stationReady = true;
  a.explorer = {
    getPose: () => ({ mode: "overview" }), cancelPendingLoad: vi.fn(), loadStation: vi.fn(async () => true),
    connectorRoutePaths: () => new Map(), refitOverview: vi.fn(), clearRoute: vi.fn(), showPois: vi.fn(), currentMode: "overview",
  };
  for (const name of ["renderIdentity", "renderCredit", "renderBanner", "renderSpawnChips", "renderProfile", "syncPanelMascot", "releaseMascot", "mascotSay"])
    vi.spyOn(a as unknown as Record<string, () => void>, name).mockImplementation(() => {});
  return { a, entries };
}
function type(input: HTMLInputElement, query: string) {
  input.value = query;
  input.dispatchEvent(new Event("input"));
}
/** Click the planner's own "outside gates only" chip, which `mounted` leaves out. */
function toggleOutsideGates(a: unknown) {
  const app = a as { renderProfile(): void; ui: { profile: HTMLElement } };
  if (vi.isMockFunction(app.renderProfile)) vi.mocked(app.renderProfile).mockRestore();
  app.renderProfile();
  app.ui.profile.querySelectorAll<HTMLButtonElement>("button")[1]!.click();
}
const INSIDE_JA = "出発地は改札内にあります。";
const ENTER_JR = /JR南改札に入|14番線|15番線|京王新線口|JR South Gate|platform 1[45]/;
const options = (box: HTMLElement) => [...box.querySelectorAll<HTMLElement>('[role="option"]')];

// Room for a busy host only: work of 0.3 s here took 5.7 s on one.
vi.setConfig({ testTimeout: 60_000 });
const waitFor = (check: () => void) => vi.waitFor(check, { timeout: 20_000 });

describe("public brand search across stations", () => {
  beforeEach(() => {
    vi.stubGlobal("matchMedia", () => ({ matches: false, media: "", addEventListener() {}, removeEventListener() {} }));
    // Switching station starts the minimap's refresh interval; keep it fake so it cannot fire after the jsdom teardown.
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  });
  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    document.body.replaceChildren();
  });

  it.each(["ikebukuro", "shinjuku"] as const)("%s lists its own stores first for three shared brands", async (key) => {
    const { a, entries } = mounted(key);
    const other = entries.find((entry) => entry.key !== key)!;
    type(a.ui.toInput, brands[0]!);
    expect(a.ui.toResults.querySelector('[data-station]')).toBeNull();
    a.ui.toInput.focus();
    await waitFor(() => expect(a.ui.toResults.querySelector('[data-station]')).not.toBeNull());
    for (const brand of brands) {
      type(a.ui.toInput, brand);
      const own = createSearchIndex(bundles[key]).search(brand, { limit: 8, lang: "ja" });
      const foreign = createSearchIndex(bundles[other.key as keyof typeof bundles]).search(brand, { limit: 9999, lang: "ja" })
        .filter((hit) => hit.tenant).slice(0, 3);
      expect(own.length).toBeGreaterThan(0);
      expect(foreign.length).toBeGreaterThan(0);
      const rows = options(a.ui.toResults);
      expect(rows.slice(0, own.length).every((row) => !row.dataset.station)).toBe(true);
      const others = rows.slice(own.length);
      expect(others.length).toBeLessThanOrEqual(3);
      expect(others.map((row) => row.dataset.station)).toEqual(foreign.map(() => other.key));
      const header = a.ui.toResults.querySelector('.result-group')!;
      expect(header.textContent).toBe(`${other.label}にもあります`);
      expect(header.getAttribute("role")).toBe("presentation");
      expect(rows[own.length - 1]!.nextElementSibling).toBe(header);
      expect(header.nextElementSibling).toBe(others[0]);
      foreign.forEach((hit, i) => {
        expect(others[i]!.querySelector(".result-name")?.textContent).toBe(hit.poi.names.find((n) => n.lang === "ja")?.text);
        expect(others[i]!.querySelector(".result-meta")?.textContent).toContain(hit.tenant!.floorLabel);
        expect(others[i]!.querySelector(".result-meta")?.textContent).toContain(hit.tenant!.name);
        const tenant = bundles[other.key as keyof typeof bundles].tenants!.find((tenant) => tenant.id === hit.tenant!.id)!;
        expect(others[i]!.querySelector(".result-asof")?.textContent).toBe(`店舗情報（${tenant.evidence.checkedDate} 時点・未確認）`);
      });
      expect(a.combo.to.count).toBe(rows.length);
      rows.forEach((row, i) => expect(row.id).toBe(`gteki-to-listbox-opt-${i}`));
      a.ui.toInput.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp" }));
      expect(a.ui.toInput.getAttribute("aria-activedescendant")).toBe(rows.at(-1)!.id);
      type(a.ui.fromInput, brand);
      expect(a.ui.fromResults.querySelector('[data-station], .result-group')).toBeNull();
    }
    a.ui.toInput.blur();
    a.ui.toInput.focus();
    expect(other.loadDirectory).toHaveBeenCalledTimes(1);
    expect(other.load).not.toHaveBeenCalled();
    a.s.filter = "toilet";
    type(a.ui.toInput, brands[0]!);
    expect(a.ui.toResults.querySelector('[data-station]')).toBeNull();
    a.s.filter = null;
    a.s.lang = "en";
    type(a.ui.toInput, brands[0]!);
    expect(a.ui.toResults.querySelector('.result-group')?.textContent).toBe(`Also at ${other.label}`);
  });

  it("ranks the lift serving the origin platform first for a generic elevator search", () => {
    const { a } = mounted("shinjuku");
    a.s.origin = { kind: "poi", poi: bundles.shinjuku.pois.find(p => p.id === "poi:platform:oedo")! };
    for (const query of ["エレベーター", "電梯", "elevator", "新宿 エレベーター", "erebeta", "Shinjuku Station lift"]) {
      type(a.ui.toInput, query);
      expect(options(a.ui.toResults)[0]?.dataset.poi).toBe("poi:elevator:3");
    }
  });

  it("shows gate side and the lift level discrepancy in results and picked fields", () => {
    const { a } = mounted("shinjuku");
    for (const [query, note] of [["トイレ", "改札内"], ["B7 エレベーター", "経路図ではB2"]] as const) {
      type(a.ui.toInput, query);
      const row = options(a.ui.toResults)[0]!;
      expect(row.textContent).toContain(note);
      row.click();
      expect(a.ui.toNote.textContent).toContain(note);
    }
  });

  it("does not offer unverified source floor numbers as confirmed elevator stops", () => {
    const { a } = mounted("shinjuku");
    type(a.ui.toInput, "エレベーター");
    const row = options(a.ui.toResults).find(r => r.dataset.poi === "poi:elevator:2")!;
    expect(row.textContent).toContain("構内地図で停止を確認できません");
    row.click();
    expect(a.ui.toNote.textContent).toContain("経路図ではB4");
  });

  it("preserves recent lift suggestions when the destination query is empty", () => {
    const { a } = mounted("shinjuku");
    a.s.origin = { kind: "poi", poi: bundles.shinjuku.pois.find(p => p.id === "poi:platform:oedo")! };
    a.s.filter = "elevator";
    writeRecent(localStorage, "shinjuku", ["poi:elevator:1"]);
    try {
      a.ui.toInput.focus();
      type(a.ui.toInput, "");
      expect(options(a.ui.toResults)[0]?.dataset.poi).toBe("poi:elevator:1");
    } finally {
      writeRecent(localStorage, "shinjuku", []);
    }
  });

  it("also resolves the main building after switching to Ikebukuro", () => {
    const { a } = mounted("ikebukuro");
    type(a.ui.toInput, "池袋パルコ 本館");
    expect(options(a.ui.toResults)[0]?.dataset.poi).toBe("shop-ikb-parco");
    type(a.ui.toInput, "P’PARCO");
    expect(options(a.ui.toResults)[0]?.dataset.poi).toBe("shop-ikb-pparco");
  });

  it.each(["池袋パルコ 本館", "池袋 PARCO", "池袋PARCO本館"])("opens the main building for %s from Shinjuku", async (query) => {
    const { a } = mounted("shinjuku");
    const open = vi.spyOn(a, "openStation").mockResolvedValue(undefined);
    a.ui.toInput.focus();
    type(a.ui.toInput, query);
    const rows = () => options(a.ui.toResults).filter(row => row.dataset.station === "ikebukuro");
    await waitFor(() => expect(rows().map(row => row.dataset.poi)).toEqual(["shop-ikb-parco"]));
    rows()[0]!.click();
    expect(open).toHaveBeenCalledWith(expect.objectContaining({ key: "ikebukuro" }), null, "shop-ikb-parco");
  });

  it("keeps the second local keyboard choice when a matching directory arrives", async () => {
    const { a, entries } = mounted("ikebukuro");
    let resolve!: (bundle: StationBundle) => void;
    const pending = new Promise<StationBundle>((done) => { resolve = done; });
    vi.spyOn(entries[1]!, "loadDirectory").mockReturnValue(pending);
    a.ui.toInput.focus();
    type(a.ui.toInput, "スターバックス");
    const local = createSearchIndex(bundles.ikebukuro).search("スターバックス", { limit: 8, lang: "ja" });
    expect(local.length).toBeGreaterThanOrEqual(2);
    for (let i = 0; i < 2; i++) a.ui.toInput.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown" }));
    expect(a.ui.toInput.getAttribute("aria-activedescendant")).toBe(options(a.ui.toResults)[1]!.id);
    resolve(bundles.shinjuku);
    await waitFor(() => expect(a.ui.toResults.querySelector('[data-station="shinjuku"]')).not.toBeNull());
    expect(a.ui.toInput.getAttribute("aria-activedescendant")).toBe(options(a.ui.toResults)[1]!.id);
    a.ui.toInput.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
    expect(a.s.destination?.id).toBe(local[1]!.poi.id);
    expect(a.s.entry.key).toBe("ikebukuro");
  });

  it.each(["", "トイレ"])("does not rebuild for query '%s' when a directory adds no brand rows", async (query) => {
    const { a, entries } = mounted("ikebukuro");
    let resolve!: (bundle: StationBundle) => void;
    const pending = new Promise<StationBundle>((done) => { resolve = done; });
    vi.spyOn(entries[1]!, "loadDirectory").mockReturnValue(pending);
    a.s.filter = "toilet";
    a.ui.toInput.focus();
    type(a.ui.toInput, query);
    const first = options(a.ui.toResults)[0]!;
    expect(first).toBeDefined();
    a.ui.toInput.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown" }));
    const active = a.ui.toInput.getAttribute("aria-activedescendant");
    resolve(bundles.shinjuku);
    await pending;
    expect(options(a.ui.toResults)[0]).toBe(first);
    expect(a.ui.toInput.getAttribute("aria-activedescendant")).toBe(active);
    expect(a.ui.toResults.querySelector('[data-station]')).toBeNull();
  });

  it("names the other station in each foreign option's accessible label", async () => {
    const { a, entries } = mounted("ikebukuro");
    const other = entries.find((entry) => entry.key === "shinjuku")!;
    a.ui.toInput.focus();
    type(a.ui.toInput, "ユニクロ");
    await waitFor(() => expect(a.ui.toResults.querySelector('[data-station="shinjuku"]')).not.toBeNull());
    for (const row of a.ui.toResults.querySelectorAll('[data-station="shinjuku"]'))
      expect(row.getAttribute("aria-label")).toContain(`${other.label}にもあります`);
  });

  it("selecting a Shinjuku store opens it as the destination and keeps the brand", async () => {
    const { a, entries } = mounted("ikebukuro");
    a.ui.toInput.focus();
    type(a.ui.toInput, "アンタイトル");
    await waitFor(() => expect(a.ui.toResults.querySelector('[data-station="shinjuku"]')).not.toBeNull());
    const hit = createSearchIndex(bundles.shinjuku).search("アンタイトル", { limit: 9999, lang: "ja" }).find((hit) => hit.tenant)!;
    const open = vi.spyOn(a, "openStation");
    a.ui.toInput.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp" }));
    // Click the first other-station row through the mounted result handler.
    a.ui.toResults.querySelector<HTMLElement>('[data-station="shinjuku"]')!.click();
    await waitFor(() => expect(a.s.destinationTenant?.id).toBe(hit.tenant!.id));
    expect(open).toHaveBeenCalledWith(entries[1], null, hit.poi.id);
    expect(a.s.entry.key).toBe("shinjuku");
    expect(a.s.destination?.id).toBe(hit.poi.id);
    expect(a.ui.toInput.value).toContain("アンタイトル");
  });

  it("silently skips a failed directory and synthetic entries without retrying", async () => {
    const { a, entries } = mounted("ikebukuro");
    const load = vi.spyOn(entries[1]!, "loadDirectory").mockRejectedValue(new Error("unreadable"));
    const synthetic = { ...entries[1]!, key: "demo", synthetic: true, loadDirectory: vi.fn() };
    entries.push(synthetic);
    a.ui.toInput.focus();
    type(a.ui.toInput, brands[0]!);
    await waitFor(() => expect(load).toHaveBeenCalledTimes(1));
    await Promise.resolve();
    a.ui.toInput.blur();
    a.ui.toInput.focus();
    expect(a.ui.toResults.querySelector('[data-station]')).toBeNull();
    expect(load).toHaveBeenCalledTimes(1);
    expect(synthetic.loadDirectory).not.toHaveBeenCalled();
  });

  it("continues the Exit 1 guide at Gate 1 through the illustrative JR South walk to platform 14", async () => {
    const a = mounted("shinjuku").a as Harness & {
      crossing: ReturnType<typeof stationCrossing>;
      s: { route: RouteResult; profile: { stepFree: boolean; unpaidOnly: boolean } };
      renderHud(): void;
      onGuideProgress(p: { s: number; stepIndex: number; done: boolean }): void;
    };
    a.crossing = stationCrossing("shinjuku", bundles.shinjuku)!;
    const startGuide = vi.fn((line: PolylinePoint[], from: number) => {
      Object.assign(a.explorer as object, { currentMode: "guide" });
      return { line: line.slice(), from };
    });
    const mountSouthWalk = vi.fn();
    Object.assign(a.explorer as object, { showRoute: vi.fn(), focusPoints: vi.fn(), navmeshRoutePaths: () => null,
      startGuide, guideTier: "run", setArrivalBeacon: vi.fn(), catScreenBox: () => null, mountSouthWalk });
    const action = () => document.querySelector<HTMLButtonElement>(".hud-line button.south-continue");
    const arrive = (line: PolylinePoint[]) => a.onGuideProgress({ s: polylineLengthM(line), stepIndex: -1, done: true });
    const gate = bundles.shinjuku.pois.find(p => p.id === "poi:gate:1")!;
    type(a.ui.fromInput, "出口（地上・北側・階段に隣接・屋根あり）");
    options(a.ui.fromResults).find(row => row.dataset.poi === "poi:exit:1")!.click();
    type(a.ui.toInput, gate.names[0]!.text);
    options(a.ui.toResults).find(row => row.dataset.poi === gate.id)!.click();
    document.querySelector<HTMLButtonElement>(".route .actions .primary")!.click();
    const original = startGuide.mock.results[0]!.value.line;
    const route = a.s.route;
    expect(gate.connectorNodeIds).toContain(route.nodeIds.at(-1));
    expect(action()).toBeNull();
    arrive(original);
    expect(a.s.destination?.id).toBe(gate.id);
    const distance = polylineLengthM(original);
    expect(action(), `Gate 1 at ${distance} m, ${JSON.stringify(original.at(-1))}`).not.toBeNull();
    expect(action()!.textContent).toMatch(/JR南改札.*3Dイメージ/);
    action()!.click();
    for (const filter of ["stepFree", "unpaidOnly"] as const) {
      a.s.profile[filter] = true;
      a.renderHud();
      expect(action()).toBeNull();
      a.s.profile[filter] = false;
    }
    const { southWalk } = await import("../grand/southWalk.ts");
    expect(startGuide).toHaveBeenCalledOnce();
    a.s.lang = "en";
    a.renderHud();
    expect(action()?.textContent).toMatch(/JR South Gate.*3D preview/);
    expect(document.querySelector(".hud-line")?.textContent).toMatch(/guidance ends.*B1/i);
    action()!.click();
    await waitFor(() => expect(startGuide).toHaveBeenCalledTimes(2));
    const south = startGuide.mock.results[1]!.value;
    // Gate 1 → the public dead end where the passage starts, on the station's own graph.
    const link = createRouter(bundles.shinjuku).route([route.nodeIds.at(-1)!], ["n:c01041e096fe4f6c8ed23520375ef2fd"], DEFAULT_PROFILE);
    if (!link.ok) throw new Error(link.reason);
    const expected = southWalk(route.steps.length + link.steps.length, false);
    const entry = mountSouthWalk.mock.calls[0]![1] as number;
    expect(a.s.route).toBe(route);
    expect(south.from).toBe(distance);
    expect(south.line.slice(0, original.length)).toEqual(original);
    expect(south.line.slice(-expected.points.length)).toEqual(expected.points);
    const mouth = south.line.at(-expected.points.length - 1)!;
    expect(Math.hypot(mouth.x + 47.57, mouth.y - 224)).toBeLessThan(0.05);
    expect(entry).toBe(polylineLengthM(south.line.slice(0, -expected.points.length)));
    expect(entry - distance).toBeGreaterThan(50);
    expect(document.querySelector(".hud-line")?.textContent).toContain("Illustrative beyond B1 gates");
    arrive(south.line);
    document.querySelector<HTMLButtonElement>('[data-south-track="14"]')!.click();
    const track = startGuide.mock.results[2]!.value;
    expect(track.from).toBe(polylineLengthM(south.line));
    expect(track.line).toEqual([...south.line, ...expected.platform(14).points]);
    expect(mountSouthWalk).toHaveBeenCalledOnce();
    arrive(track.line);
    expect(document.querySelector(".hud-instruction")?.textContent).toContain("Platform 14");
  });

  describe("first directions from the Oedo platform", () => {
    const poi = (id: string) => bundles.shinjuku.pois.find(p => p.id === id)!;
    type Planner = Omit<Harness, "ui"> & {
      setOrigin(origin: unknown): void; setDestination(destination: unknown): void; renderSheet(): void;
      ui: Harness["ui"] & { sheet: HTMLElement; live: { announce(text: string): void } };
    };
    /** Start from the default gate-to-platform route and swap it. */
    function swapped(): Planner {
      const a = mounted("shinjuku").a as unknown as Planner;
      Object.assign(a.explorer as object, { showRoute: vi.fn(), focusPoints: vi.fn(), navmeshRoutePaths: () => null });
      a.setOrigin({ kind: "poi", poi: poi("poi:gate:1") });
      a.setDestination(poi("poi:platform:oedo"));
      document.querySelector<HTMLButtonElement>(".swap")!.click();
      expect(a.s.origin?.poi.id).toBe("poi:platform:oedo");
      return a;
    }
    const card = (a: Planner) => a.ui.sheet.querySelector<HTMLElement>(".card.first-direction");

    it.each([
      ["コインロッカー", "toei-sjk-locker-a1", ["マインズタワー口", "改札は出ません", "駅務室", "階の対応は未確認"], ["A1", "Stay inside", "station office", "unconfirmed"]],
      ["みずほ銀行ATM", "toei-sjk-atm-exit4", ["4出口", "B1の改札外"], ["Exit 4", "B1, outside the gates"]],
      ["JR南改札", "poi:jreast-gate:7", ["南口方面・JR線", "「南改札」の外"], ["南口方面・JR線", "outside JR South Gate"]],
      ["JR山手線 渋谷方面", "poi:jreast-platform:14", ["南口方面・JR線", "JR南改札に入り", "14番線", "渋谷"], ["Enter JR South Gate", "platform 14", "Shibuya"]],
      ["B12b", "poi:tokyometro-exit:b12b", ["京王モール", "丸ノ内線", "つながりは未確認"], ["Keio Mall", "Marunouchi Line", "not confirmed"]],
    ] as const)("%s gives a first direction, the next signs and the limit", (query, id, ja, en) => {
      const a = swapped();
      const announce = vi.spyOn(a.ui.live, "announce");
      type(a.ui.toInput, query);
      options(a.ui.toResults).find(row => row.dataset.poi === id)!.click();
      expect(a.s.destination?.id).toBe(id);
      const text = card(a)?.textContent ?? "";
      const spoken = announce.mock.calls.map(([message]) => message).join();
      for (const part of [...ja, "確認済みの道順はありません"]) {
        expect(text).toContain(part);
        expect(spoken).toContain(part);
      }
      for (const shown of [a.ui.sheet.textContent, spoken]) expect(shown).not.toContain("データ上で確認できた");
      expect(a.ui.sheet.querySelector(".no-route, .mascot, .preview-walk")).toBeNull();
      // Everywhere but the A1 locker starts by way of B4 to the Keio New Line Gate on B1, before any exit.
      const step = () => card(a)!.querySelector(".direction-step")!.textContent!;
      const viaKeio = id !== "toei-sjk-locker-a1";
      expect(/京王新線・都営新宿線.*B4.*B1.*京王新線口/.test(step())).toBe(viaKeio);
      // The destination's own location and fare note stays.
      const note = poi(id).notes!.find(n => n.lang === "ja")!.text;
      expect(a.ui.toNote.textContent).toContain(note);
      expect(text).toContain(note);
      a.s.lang = "en";
      a.renderSheet();
      for (const part of [...en, "No verified turn-by-turn route"]) expect(card(a)!.textContent).toContain(part);
      expect(/京王新線・都営新宿線.*B4.*京王新線口.*B1/.test(step())).toBe(viaKeio);
    });

    it.each(["poi:jreast-gate:7", "poi:jreast-platform:14", "toei-sjk-atm-exit4", "poi:tokyometro-exit:b12b"])("offers a separate walk only to the B1 gate for %s", id => {
      const a = swapped();
      a.setDestination(poi(id));
      const button = card(a)?.querySelector("button");
      expect(button?.textContent).toContain("北西側");
      button!.click();
      expect(a.s.destination?.id).toBe("poi:gate:1");
      const route = a.s as unknown as { route: { ok: boolean; nodeIds: string[] }; polyline: unknown[] };
      expect(route.route.ok).toBe(true);
      expect(poi("poi:gate:1").connectorNodeIds).toContain(route.route.nodeIds.at(-1));
      expect(route.polyline.length).toBeGreaterThan(1);
      const back = a.ui.sheet.querySelector<HTMLButtonElement>(".route .resume-directions");
      expect(back?.textContent).toContain(poi(id).names[0]!.text);
      back!.click();
      expect(a.s.destination?.id).toBe(id);
      expect(card(a)).not.toBeNull();
      a.setDestination(poi("toei-sjk-locker-a1"));
      expect(card(a)?.querySelector("button")).toBeNull();
    });

    it("restores the onward destination from the B1 walk URL and clears it on return", async () => {
      const a = swapped();
      a.setDestination(poi("poi:jreast-gate:7"));
      card(a)!.querySelector("button")!.click();
      const params = new URLSearchParams(location.search);
      const fresh = mounted("shinjuku").a as unknown as Planner;
      Object.assign(fresh.explorer as object, { showRoute: vi.fn(), focusPoints: vi.fn(), navmeshRoutePaths: () => null });
      await fresh.openStation(fresh.s.entry, params.get("from"), params.get("to")!);
      const back = fresh.ui.sheet.querySelector<HTMLButtonElement>(".resume-directions");
      expect(back?.textContent).toContain("JR南口");
      back!.click();
      expect(fresh.s.destination?.id).toBe("poi:jreast-gate:7");
      expect(new URLSearchParams(location.search).has("beyondGate")).toBe(false);
    });

    it("keeps the Oedo walk through B1 and finishes outside JR South Gate in one preview", async () => {
      const a = swapped() as Planner & { onGuideProgress(p: { s: number; stepIndex: number; done: boolean }): void };
      a.setDestination(poi("poi:jreast-gate:7"));
      const startGuide = vi.fn((points: { z: number; floorId: string }[]) => Object.assign(a.explorer as object, { currentMode: "guide" }));
      Object.assign(a.explorer as object, { startGuide, setArrivalBeacon: vi.fn(), mountSouthWalk: vi.fn() });
      const through = card(a)!.querySelector<HTMLButtonElement>(".south-through");
      expect(through?.textContent).toContain("3D");
      through!.click();
      await waitFor(() => expect(startGuide).toHaveBeenCalledTimes(1));
      const line = startGuide.mock.calls[0]![0];
      expect(line[0]!.floorId).toBe("toei-nwd-m6");
      const gate = line.findLast(p => p.floorId === "toei-nwd-m1")!;
      expect(line.at(-1)!.z - gate.z).toBeCloseTo(14.8);
      a.onGuideProgress({ s: 300, stepIndex: -1, done: true });
      expect(document.querySelector(".hud-line")?.textContent).toMatch(/JR南改札.*改札外/);
      expect(document.querySelector(".hud-line a")).toBeNull();
    });

    it.each(["ja", "en"] as const)("gives the direction the route takes at the passage mouth and at its corner (%s)", async lang => {
      const a = swapped() as Planner & { s: { lang: string }; onGuideProgress(p: { s: number; stepIndex: number; done: boolean }): void };
      a.s.lang = lang;
      const startGuide = vi.fn((_points: PolylinePoint[]) => Object.assign(a.explorer as object, { currentMode: "guide" }));
      const mountSouthWalk = vi.fn();
      Object.assign(a.explorer as object, { startGuide, guideTier: "run", setArrivalBeacon: vi.fn(), mountSouthWalk });
      a.setDestination(poi("poi:jreast-gate:7"));
      card(a)!.querySelector<HTMLButtonElement>(".south-through")!.click();
      await waitFor(() => expect(startGuide).toHaveBeenCalledTimes(1));
      const line = startGuide.mock.calls[0]![0], entry = mountSouthWalk.mock.calls[0]![1] as number;
      const at = line.map((_, i) => polylineLengthM(line.slice(0, i + 1)));
      /** The route's bend within the next 10 m, from its own points. */
      const ahead = (s: number) => {
        for (let i = 1; i < line.length - 1; i++) if (at[i]! > s && at[i]! < s + 10) {
          const [p, q, r] = [line[i - 1]!, line[i]!, line[i + 1]!];
          const turn = Math.atan2((q.x - p.x) * (r.y - q.y) - (q.y - p.y) * (r.x - q.x), (q.x - p.x) * (r.x - q.x) + (q.y - p.y) * (r.y - q.y));
          if (Math.abs(turn) > Math.PI / 6) return turn > 0 ? "left" : "right";
        }
        return "straight";
      };
      const corner = at.find(s => s > entry + 1)!;
      const said = { left: /左へ|left/i, right: /右へ|right/i, straight: /直進|straight/i };
      for (const [s, way] of [[entry - 5, "straight"], [entry + 5, "straight"], [corner - 8.6, "right"]] as const) {
        expect(ahead(s)).toBe(way);
        a.onGuideProgress({ s, stepIndex: line[at.findIndex(m => m > s)]!.stepIndex, done: false });
        const text = document.querySelector(".hud-line .guide-card-line")!.textContent!;
        for (const [other, pattern] of Object.entries(said)) expect(pattern.test(text), `${s.toFixed(1)} m: ${text}`).toBe(other === way);
        expect(document.querySelector(".hud-line")!.textContent).toMatch(/B1改札から先はイメージ|Illustrative beyond B1 gates/);
      }
    });

    it.each([14, 15])("continues from JR South without resetting the guide, or plans to platform %i directly", async no => {
      const a = swapped() as Planner & { onGuideProgress(p: { s: number; stepIndex: number; done: boolean }): void };
      const startGuide = vi.fn((line: { z: number }[], from: number) => {
        Object.assign(a.explorer as object, { currentMode: "guide" });
        return { line: line.slice(), from };
      });
      const mountSouthWalk = vi.fn();
      Object.assign(a.explorer as object, { startGuide, guideTier: "run", setArrivalBeacon: vi.fn(), mountSouthWalk });
      a.setDestination(poi("poi:jreast-gate:7"));
      card(a)!.querySelector<HTMLButtonElement>(".south-through")!.click();
      await waitFor(() => expect(startGuide).toHaveBeenCalledTimes(1));
      a.onGuideProgress({ s: 300, stepIndex: -1, done: true });
      expect(document.querySelector(".south-board")).toBeNull();
      document.querySelector<HTMLButtonElement>(`[data-south-track="${no}"]`)!.click();
      const [gate, continued] = startGuide.mock.results.map(r => r.value);
      expect(continued.from).toBeGreaterThan(200);
      expect(continued.line.slice(0,gate.line.length)).toEqual(gate.line);
      expect(continued.line.at(-1).z).toBeCloseTo(gate.line.at(-1).z - 5.9);
      expect(mountSouthWalk).toHaveBeenCalledTimes(1);
      const id = "poi:jreast-platform:" + no;
      expect(a.s.destination?.id).toBe(id);
      a.setDestination(poi(id));
      a.ui.sheet.querySelector<HTMLButtonElement>(".south-through")!.click();
      await waitFor(() => expect(startGuide).toHaveBeenCalledTimes(3));
      expect(startGuide.mock.results[2]!.value).toEqual({ from: 0, line: continued.line });
    });

    it.each([14, 15])("never proposes stairs or paid entry with conflicting filters for platform %i", no => {
      const a = swapped() as Planner & { s: { profile: { stepFree: boolean } } };
      const target = poi("poi:jreast-platform:" + no);
      a.s.profile.stepFree = true;
      a.setDestination(target);
      expect(a.ui.sheet.querySelector(".south-through")).toBeNull();
      a.s.profile.stepFree = false;
      toggleOutsideGates(a);
      expect(a.ui.sheet.querySelector(".south-through")).toBeNull();
      expect(a.ui.sheet.textContent).toContain(INSIDE_JA);
    });

    it("continues at the B1 gates through the south walk in place, keeping the illustrative notice", async () => {
      const a = swapped() as Planner & {
        onGuideProgress(p: { s: number; stepIndex: number; done: boolean }): void;
        renderHud(): void;
        s: {
          profile: { stepFree: boolean; unpaidOnly: boolean };
          route: RouteResult;
          instructions: { stepIndexes: number[] }[];
        };
      };
      const startGuide = vi.fn((line: PolylinePoint[], from: number) => {
        Object.assign(a.explorer as object, { currentMode: "guide" });
        return { line: line.slice(), from };
      });
      const mountSouthWalk = vi.fn();
      Object.assign(a.explorer as object, { startGuide, guideTier: "run", setArrivalBeacon: vi.fn(), catScreenBox: () => null, mountSouthWalk });
      a.setDestination(poi("poi:jreast-gate:7"));
      card(a)!.querySelector("button")!.click();
      expect(a.s.destination?.id).toBe("poi:gate:1");
      a.ui.sheet.querySelector<HTMLButtonElement>(".route .actions .primary")!.click();
      expect(startGuide).toHaveBeenCalledOnce();
      const announce = vi.spyOn(a.ui.live, "announce");
      a.onGuideProgress({ s: 152, stepIndex: -1, done: true });
      const gateLine = startGuide.mock.results[0]!.value.line as PolylinePoint[];
      const fromGate = polylineLengthM(gateLine);
      const continueButton = () => document.querySelector<HTMLButtonElement>(".hud-line button.south-continue");
      expect(document.querySelector('a[href*="grand.html"]')).toBeNull();
      expect(document.querySelectorAll(".hud-line button")).toHaveLength(1);
      expect(continueButton()).not.toBeNull();
      expect(announce).toHaveBeenCalledWith(expect.stringMatching(/小田急.*南改札.*改札外/));
      for (const filter of ["stepFree", "unpaidOnly"] as const) {
        a.s.profile[filter] = true;
        a.renderHud();
        expect(continueButton()).toBeNull();
        expect(document.querySelector('a[href*="grand.html"]')).toBeNull();
        expect(document.querySelector(".hud-line")?.textContent).toContain("小田急");
        a.s.profile[filter] = false;
        a.renderHud();
      }
      expect(document.querySelector(".hud-line")?.textContent).toMatch(/B1改札までです。ここから先はイメージで、現地の道案内には使えません。/);
      a.s.lang = "en";
      a.renderHud();
      expect(document.querySelector(".hud-line")?.textContent).toMatch(/Guidance ends at the B1 gates\. The walk beyond is illustrative and cannot be used for navigation\./);
      a.s.lang = "ja";
      a.renderHud();
      const path = new URL(location.href).pathname;
      const leg = a.s.route;
      const legInstructions = a.s.instructions.length;
      continueButton()!.click();
      await waitFor(() => expect(startGuide).toHaveBeenCalledTimes(2));
      const south = startGuide.mock.results[1]!.value;
      expect(south.from).toBe(fromGate);
      expect(south.from).toBeGreaterThan(0);
      expect(mountSouthWalk).toHaveBeenCalledOnce();
      expect(a.s.destination?.id).toBe("poi:jreast-gate:7");
      expect(new URL(location.href).pathname).toBe(path);
      expect(location.href).not.toContain("grand.html");
      expect(document.querySelector('a[href*="grand.html"]')).toBeNull();
      // The second leg starts with the whole first leg, then follows the graph from its own last node.
      expect(south.line.slice(0, gateLine.length)).toEqual(gateLine);
      const startNode = leg.nodeIds.at(-1)!;
      expect(startNode).toBe("n:ada95f9dcb5a4adbae032ce241c8a105");
      const link = createRouter(bundles.shinjuku).route([startNode], ["n:c01041e096fe4f6c8ed23520375ef2fd"], DEFAULT_PROFILE);
      if (!link.ok) throw new Error(link.reason);
      const expected = routePolyline(bundles.shinjuku, link, new Map());
      const added = expected.slice(1).map(p => ({ ...p, stepIndex: p.stepIndex + leg.steps.length }));
      expect(south.line.slice(gateLine.length, gateLine.length + added.length)).toEqual(added);
      const next = south.line[gateLine.length] as PolylinePoint;
      expect([next.x, next.y, next.z]).toEqual([expected[1]!.x, expected[1]!.y, expected[1]!.z]);
      expect(next.stepIndex).toBe(leg.steps.length);
      const { southWalk } = await import("../grand/southWalk.ts");
      const walk = southWalk(leg.steps.length + link.steps.length, true);
      expect(south.line.slice(-walk.points.length)).toEqual(walk.points);
      const addedInstructions = a.s.instructions.slice(legInstructions - 1);
      expect(addedInstructions.length).toBeGreaterThan(0);
      expect(Math.min(...addedInstructions.flatMap((ins) => ins.stepIndexes))).toBe(leg.steps.length);
      a.onGuideProgress({ s: polylineLengthM(south.line), stepIndex: -1, done: true });
      expect(document.querySelector('[data-south-track="14"]')).not.toBeNull();
      expect(document.querySelector('[data-south-track="15"]')).not.toBeNull();
    });

    it("starts the guide and announces the visible onward notice at the gate", () => {
      const a = swapped() as Planner & { onGuideProgress(p: { s: number; stepIndex: number; done: boolean }): void };
      a.setDestination(poi("poi:jreast-platform:14"));
      card(a)!.querySelector("button")!.click();
      const startGuide = vi.fn(() => Object.assign(a.explorer as object, { currentMode: "guide" }));
      Object.assign(a.explorer as object, { startGuide, setArrivalBeacon: vi.fn() });
      a.ui.sheet.querySelector<HTMLButtonElement>(".route .actions .primary")!.click();
      expect(startGuide).toHaveBeenCalledOnce();
      const announce = vi.spyOn(a.ui.live, "announce");
      a.onGuideProgress({ s: 152, stepIndex: -1, done: true });
      const notice = document.querySelector(".hud-line .guide-provisional-note")?.textContent;
      expect(notice).toMatch(/案内はここまで。14.*現地の表示/);
      expect(announce).toHaveBeenCalledWith(expect.stringContaining(notice!));
    });

    it.each(["before", "after"])("shows the fare conflict, not JR directions, when outside gates only is set %s picking", (when) => {
      const a = swapped();
      const announce = vi.spyOn(a.ui.live, "announce");
      const spoken = () => announce.mock.calls.map(([message]) => message).join();
      if (when === "before") toggleOutsideGates(a);
      type(a.ui.toInput, "JR山手線 渋谷方面");
      if (when === "after") {
        options(a.ui.toResults).find(row => row.dataset.poi === "poi:jreast-platform:14")!.click();
        expect(card(a)).not.toBeNull();
        announce.mockClear();
        toggleOutsideGates(a);
      } else {
        announce.mockClear();
        options(a.ui.toResults).find(row => row.dataset.poi === "poi:jreast-platform:14")!.click();
      }
      expect(card(a)).toBeNull();
      expect(a.ui.sheet.querySelector(".no-route")!.textContent).toContain(INSIDE_JA);
      expect(spoken()).toContain(INSIDE_JA);
      for (const shown of [a.ui.sheet.textContent, spoken()]) expect(shown).not.toMatch(ENTER_JR);
      a.s.lang = "en";
      a.renderSheet();
      expect(a.ui.sheet.textContent).toContain("The start is inside the ticket gates.");
      a.s.lang = "ja";
      a.renderSheet();
      announce.mockClear();
      a.ui.sheet.querySelector<HTMLButtonElement>(".no-route .actions button")!.click();
      expect(card(a)!.textContent).toContain("14番線");
      expect(spoken()).toContain("14番線");
      expect(spoken()).not.toContain(INSIDE_JA);
    });

    it("leaves similar destinations, other origins and real routes alone", () => {
      const a = swapped();
      a.setDestination(poi("toei-sjk-locker-a1"));
      expect(card(a)).not.toBeNull();
      for (const id of ["toei-sjk-locker-exit4", "toei-sjk-photo-a1", "poi:jreast-gate:2", "poi:jreast-gate:8", "poi:jreast-platform:15", "poi:tokyometro-exit:b12a"]) {
        expect(poi(id), id).toBeDefined();
        a.setDestination(poi(id));
        expect(card(a), id).toBeNull();
        expect(a.ui.sheet.querySelector(".no-route"), id).not.toBeNull();
      }
      a.setDestination(poi("poi:jreast-gate:7"));
      expect(card(a)).not.toBeNull();
      for (const origin of [{ poi: poi("poi:gate:1") }, { poi: poi("poi:jreast-platform:14") }, { poi: poi("poi:platform:oedo"), atPreviewEntrance: true }]) {
        a.setOrigin({ kind: "poi", ...origin });
        expect(card(a)).toBeNull();
      }
      a.setOrigin({ kind: "poi", poi: poi("poi:platform:oedo") });
      expect(card(a)).not.toBeNull();
      a.setDestination(poi("poi:gate:2"));
      expect(card(a)).toBeNull();
      expect(a.ui.sheet.querySelector(".card.route")).not.toBeNull();
    });

    it("keeps the overview ride button clear of the B1 gate button on a phone", () => {
      const a = swapped();
      a.setDestination(poi("poi:jreast-gate:7"));
      a.s.lang = "en";
      a.renderSheet();
      (a as unknown as { renderHud(): void }).renderHud();
      const ride = document.querySelector<HTMLButtonElement>(".hud .rail-launch")!;
      expect(ride.closest(".hud")).not.toBeNull();
      expect(ride.closest<HTMLElement>(".app")!.dataset.mode).toBe("overview");
      expect(a.ui.sheet.classList.contains("open")).toBe(true);
      expect(card(a)!.classList.contains("first-direction")).toBe(true);
      const gateButton = card(a)!.querySelector<HTMLButtonElement>("button.primary")!;
      expect(gateButton.textContent).toBe("Route to B1 northwest gates only");
      expect(ride.textContent).toMatch(/Ride train|電車に乗る/);
      // jsdom has no layout, so hold the phone CSS rule that lifts the HUD above the sheet's 38vh band. Both
      // buttons stay visible, and the band's height cap separates them however the card text wraps or scrolls.
      const css = fs.readFileSync("apps/web/src/styles.css", "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
      const phoneBlocks: string[] = [];
      const at = "@media (max-width: 720px) {";
      for (let i = css.indexOf(at); i >= 0; i = css.indexOf(at, i + 1)) {
        let depth = 0, j = i + at.length - 1;
        for (; j < css.length; j++) {
          if (css[j] === "{") depth++;
          else if (css[j] === "}" && --depth === 0) break;
        }
        phoneBlocks.push(css.slice(i + at.length, j));
      }
      const phone = phoneBlocks.join("\n");
      const rule = phone.match(/\.app\[data-mode="overview"\]:has\(\.sheet\.open > \.card\.first-direction\) \.hud\s*\{([^}]*)\}/);
      expect(rule?.[1]).toMatch(/bottom:\s*calc\(38vh \+ (\d+)px \+ env\(safe-area-inset-bottom\) \+ var\(--credit-extra\)\)/);
      const gap = Number(rule![1]!.match(/\+ (\d+)px/)![1]);
      expect(gap).toBeGreaterThanOrEqual(8);
      expect(phone).toMatch(/\.sheet\s*\{[^}]*max-height:\s*38vh/);
      expect(phone).not.toMatch(/\.card\.first-direction[^{]*\.rail-launch\s*\{[^}]*display:\s*none/);
      const hide = css.match(/\.app\[data-mode="overview"\]:has\(\.sheet\.open > \.card:is\(([^)]*)\)\) \.hud \.rail-launch \{ display: none; \}/);
      expect(hide?.[1]).toBe(".route, .onward");
      for (const [width, height] of [[390, 844], [360, 740]] as const) {
        expect(width).toBeLessThanOrEqual(720);
        const credit = 38, band = height * 0.38;
        // Sheet sits at the credit strip and its height is capped at the band, so its top is at least this high.
        const sheetTop = height - credit - band;
        const hudBottom = height - (band + gap + credit);
        expect(sheetTop - hudBottom, `${width}x${height}`).toBeGreaterThanOrEqual(gap);
      }
    });
  });

  describe("a destination at another station", () => {
    const poi = (id: string) => bundles.shinjuku.pois.find(p => p.id === id)!;
    type Planner = Omit<Harness, "ui"> & {
      setOrigin(origin: unknown): void; setDestination(destination: unknown): void; swap(): void; refreshAll(languageChanged?: boolean): void;
      coldOpenSampleOrigin: unknown;
      ui: Harness["ui"] & { sheet: HTMLElement; tripBack: HTMLElement; live: { announce(text: string): void } };
    };
    function from(origin: unknown = { kind: "poi", poi: poi("poi:platform:oedo") }) {
      const { a: harness, entries } = mounted("shinjuku");
      const a = harness as unknown as Planner;
      entries[0]!.label = "池袋駅 · Ikebukuro Station";
      entries[1]!.label = "新宿駅（都営大江戸線） · Shinjuku Station (Toei Oedo Line)";
      Object.assign(a.explorer as object, { showRoute: vi.fn(), focusPoints: vi.fn(), navmeshRoutePaths: () => null });
      if (origin) a.setOrigin(origin);
      return { a, entries, open: vi.spyOn(a, "openStation") };
    }
    async function rows(a: Planner, query: string) {
      a.ui.toInput.focus();
      type(a.ui.toInput, query);
      await waitFor(() => expect(a.ui.toResults.querySelector('[data-station="ikebukuro"]')).not.toBeNull());
      return options(a.ui.toResults);
    }
    const parco = async (a: Planner) => (await rows(a, "池袋パルコ 本館")).find(row => row.dataset.poi === "shop-ikb-parco")!;
    const card = (a: Planner) => a.ui.sheet.querySelector<HTMLElement>(".card.onward");
    const originId = (a: Planner) => a.s.origin?.poi.id;

    it("names the matched store, its floor and its station in one Shinjuku row", async () => {
      const { a } = from();
      const found = await rows(a, "紀伊國屋");
      const local = found[0]!;
      expect(local.dataset.poi).toBe("shop-sjk-takashimaya");
      expect(local.querySelector(".result-match")?.textContent).toBe("紀伊國屋書店 · 南館 6F");
      expect(local.querySelector(".result-station")?.textContent).toBe("新宿駅");
      expect(local.querySelector(".result-meta")?.textContent).toContain("Books Kinokuniya Tokyo");
      for (const part of ["新宿駅", "紀伊國屋書店", "南館 6F", "Books Kinokuniya Tokyo"]) expect(local.getAttribute("aria-label")).toContain(part);
      const other = found.find(row => row.dataset.station)!;
      expect(other.classList).toContain("other-station");
      expect(other.querySelector(".result-station")?.textContent).toBe("池袋駅");
      local.click();
      expect(a.s.destinationTenant?.id).toBe("tenant-sjk-takashimaya-ts-s6f-001");
      type(a.ui.toInput, "紀伊國屋サザンシアター");
      const theatre = options(a.ui.toResults)[0]!;
      expect(theatre.querySelector(".result-meta")?.textContent).toContain("南館 7F");
      expect(theatre.querySelector(".result-match")).toBeNull();
    });

    it.each(["click", "Enter"])("keeps the departure beside the destination until the station is opened (%s)", async (how) => {
      const { a, entries, open } = from();
      const announce = vi.spyOn(a.ui.live, "announce");
      const row = await parco(a);
      if (how === "click") row.click();
      else for (const key of ["ArrowUp", "Enter"]) a.ui.toInput.dispatchEvent(new KeyboardEvent("keydown", { key }));
      expect(open).not.toHaveBeenCalled();
      expect(a.s.entry.key).toBe("shinjuku");
      expect(originId(a)).toBe("poi:platform:oedo");
      expect(a.ui.fromInput.value).not.toBe("");
      expect(a.ui.toInput.value).toContain("池袋パルコ 本館");
      const spoken = announce.mock.calls.map(([message]) => message).join();
      for (const part of [a.ui.fromInput.value, "新宿駅", "池袋パルコ 本館", "池袋駅", "B4", "京王新線口", "南口方面・JR線", "JR南改札", "15番線", "池袋・上野方面", "池袋駅で降りるところまで", "確認済みの道順ではありません"]) {
        expect(card(a)!.textContent).toContain(part);
        expect(spoken).toContain(part);
      }
      expect(a.ui.sheet.querySelector(".card.route, .no-route")).toBeNull();
      a.s.lang = "en";
      a.refreshAll(true);
      for (const part of ["Ikebukuro PARCO Main Building", "B4", "JR South Gate", "platform 15", "Ueno", "not a verified route"]) expect(card(a)!.textContent).toContain(part);
      a.s.lang = "ja";
      a.refreshAll(true);

      card(a)!.querySelector<HTMLButtonElement>("button")!.click();
      expect(open).toHaveBeenCalledWith(entries[0], null, "shop-ikb-parco");
      await waitFor(() => expect(a.s.destination?.id).toBe("shop-ikb-parco"));
      expect(a.s.entry.key).toBe("ikebukuro");
      expect(a.s.origin).toBeNull();
      expect(card(a)).toBeNull();
      const back = a.ui.tripBack.querySelector<HTMLButtonElement>("button")!;
      expect(back.textContent).toContain("新宿駅");
      back.click();
      await waitFor(() => expect(originId(a)).toBe("poi:platform:oedo"));
      expect(a.s.entry.key).toBe("shinjuku");
      expect(card(a)!.textContent).toContain("池袋パルコ 本館");
      expect(a.ui.tripBack.hidden).toBe(true);
    });

    it("drops the JR signs while outside gates only is on, also after coming back", async () => {
      const { a } = from();
      const announce = vi.spyOn(a.ui.live, "announce");
      const spoken = () => announce.mock.calls.map(([message]) => message).join();
      const conflict = () => {
        for (const shown of [card(a)!.textContent, spoken()]) {
          for (const part of [INSIDE_JA, "確認済みの道順はありません", "池袋パルコ 本館"]) expect(shown).toContain(part);
          expect(shown).not.toMatch(ENTER_JR);
        }
      };
      (await parco(a)).click();
      expect(card(a)!.textContent).toContain("15番線");
      announce.mockClear();
      toggleOutsideGates(a);
      conflict();
      a.s.lang = "en";
      a.refreshAll(true);
      expect(card(a)!.textContent).toContain("The start is inside the ticket gates.");
      expect(card(a)!.textContent).not.toMatch(ENTER_JR);
      a.s.lang = "ja";
      a.refreshAll(true);

      card(a)!.querySelector<HTMLButtonElement>("button")!.click();
      await waitFor(() => expect(a.s.destination?.id).toBe("shop-ikb-parco"));
      announce.mockClear();
      a.ui.tripBack.querySelector<HTMLButtonElement>("button")!.click();
      await waitFor(() => expect(card(a)).not.toBeNull());
      conflict();
      announce.mockClear();
      card(a)!.querySelector<HTMLButtonElement>(".chip")!.click();
      for (const shown of [card(a)!.textContent, spoken()]) {
        expect(shown).toContain("15番線");
        expect(shown).not.toContain(INSIDE_JA);
      }
      card(a)!.querySelector<HTMLButtonElement>("button")!.click();
      await waitFor(() => expect(a.s.destination?.id).toBe("shop-ikb-parco"));
      toggleOutsideGates(a);
      announce.mockClear();
      a.ui.tripBack.querySelector<HTMLButtonElement>("button")!.click();
      await waitFor(() => expect(card(a)).not.toBeNull());
      conflict();
    });

    it("returns to a node departure and to an avatar entrance as they were", async () => {
      const node = bundles.shinjuku.nodes[0]!.id;
      for (const origin of [{ kind: "node", nodeId: node, label: "ここ" }, { kind: "poi", poi: poi("poi:platform:oedo"), atPreviewEntrance: true }]) {
        const { a } = from(origin);
        (await parco(a)).click();
        expect(card(a)!.textContent).not.toContain("15番線");
        card(a)!.querySelector<HTMLButtonElement>("button")!.click();
        await waitFor(() => expect(a.s.destination?.id).toBe("shop-ikb-parco"));
        a.ui.tripBack.querySelector<HTMLButtonElement>("button")!.click();
        await waitFor(() => expect(a.s.origin).toEqual(origin));
        document.body.replaceChildren();
      }
    });

    it("gives the signs only from the Oedo platform and follows edits", async () => {
      const { a } = from({ kind: "poi", poi: poi("poi:gate:1") });
      (await parco(a)).click();
      expect(card(a)).not.toBeNull();
      expect(card(a)!.textContent).not.toMatch(/15番線|B4/);
      expect(document.querySelector<HTMLButtonElement>(".swap")!.disabled).toBe(true);
      a.setOrigin({ kind: "poi", poi: poi("poi:platform:oedo") });
      expect(card(a)!.textContent).toContain("15番線");
      type(a.ui.toInput, "トイレ");
      expect(card(a)).toBeNull();
      expect(document.querySelector<HTMLButtonElement>(".swap")!.disabled).toBe(false);
      expect(a.ui.toInput.value).toBe("トイレ");
      (await parco(a)).click();
      a.setDestination(poi("poi:gate:2"));
      expect(card(a)).toBeNull();
      expect(a.ui.sheet.querySelector(".card.route")).not.toBeNull();
    });

    it("still opens the station at once without a chosen departure", async () => {
      for (const sample of [false, true]) {
        const { a, open } = from(sample ? undefined : null);
        if (sample) a.coldOpenSampleOrigin = a.s.origin;
        open.mockResolvedValue(undefined);
        (await parco(a)).click();
        expect(open).toHaveBeenCalledTimes(1);
        expect(card(a)).toBeNull();
        document.body.replaceChildren();
      }
    });
  });
});
