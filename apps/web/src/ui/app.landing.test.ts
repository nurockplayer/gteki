// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { parseStationFiles, type StationBundle } from "@gteki/schema";
import type { StationEntry } from "../registry.ts";
import ikbStation from "../../../../stations/ikebukuro/gteki/station.json" with { type: "json" };
import ikbGraph from "../../../../stations/ikebukuro/gteki/graph.json" with { type: "json" };
import ikbPois from "../../../../stations/ikebukuro/gteki/pois.json" with { type: "json" };
import sjkStation from "../../../../stations/shinjuku/gteki/station.json" with { type: "json" };
import sjkGraph from "../../../../stations/shinjuku/gteki/graph.json" with { type: "json" };
import sjkPois from "../../../../stations/shinjuku/gteki/pois.json" with { type: "json" };

vi.mock("../explorer/explorer.ts", () => ({ Explorer: class {} }));
vi.mock("../registry.ts", () => ({ listStations: vi.fn(), PRIVATE_BUILD: false, StationLoadError: class extends Error {} }));
import { App } from "./app.ts";

function bundleOf(manifest: unknown, graph: unknown, pois: unknown): StationBundle {
  const parsed = parseStationFiles(manifest, graph, pois);
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.issues));
  return parsed.bundle;
}
const bundles = { ikebukuro: bundleOf(ikbStation, ikbGraph, ikbPois), shinjuku: bundleOf(sjkStation, sjkGraph, sjkPois) };

type Harness = {
  s: { lang: "ja" | "en"; entries: StationEntry[]; entry: StationEntry | null; route: unknown; origin: unknown; destination: unknown };
  coldOpen: boolean;
  coldStation: "shinjuku" | "ikebukuro" | null;
  explorer: Record<string, unknown>;
  ui: { minimap: { setStation(): void } };
  layout(previewNext?: boolean): void;
  openStation(entry: StationEntry, from: null, to: null, fromRide: boolean, jump?: "central"): Promise<void>;
};

const originalUrl = location.href;
afterEach(() => {
  history.replaceState(null, "", originalUrl);
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function mount(url: string, landing: "shinjuku" | "ikebukuro" | null, lang: "ja" | "en" = "ja") {
  history.replaceState(null, "", url);
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal("requestAnimationFrame", vi.fn());
  const entries: StationEntry[] = (["shinjuku", "ikebukuro"] as const).map((key) => ({
    key, label: key === "ikebukuro" ? "池袋 · Ikebukuro" : "新宿 · Shinjuku", synthetic: false,
    loadDirectory: vi.fn(async () => bundles[key]),
    load: vi.fn(async () => ({ key, bundle: bundles[key], scene: null, sceneImportError: null, issues: [], assetUrls: new Map() })),
  } as unknown as StationEntry));
  const root = document.createElement("div");
  document.body.append(root);
  const app = new App(root) as unknown as Harness;
  app.s.lang = lang;
  app.s.entries = entries;
  app.coldStation = landing;
  app.coldOpen = landing !== null;
  const explorer = {
    previewNext: false, requestedLook: undefined, sceneError: null, currentMode: "walk",
    coldOpenStreet: landing === "shinjuku", coldOpenStreetEnding: false,
    cancelPendingLoad: vi.fn(), loadStation: vi.fn(async () => true), walkFrom: vi.fn(() => true),
    setOpeningShot: vi.fn(), frameAll: vi.fn(), setArrivalBeacon: vi.fn(), setRouteQuiet: vi.fn(),
  };
  app.explorer = explorer;
  app.layout();
  for (const name of ["refreshAll", "renderIdentity", "renderCredit", "renderSpawnChips", "positionSearchFilters"])
    vi.spyOn(app as unknown as Record<string, () => void>, name).mockImplementation(() => {});
  vi.spyOn(app.ui.minimap, "setStation").mockImplementation(() => {});
  return { app, root, entries, explorer };
}

const $ = <T extends HTMLElement = HTMLElement>(root: HTMLElement, selector: string) => root.querySelector<T>(selector)!;

describe("first-screen HUD", () => {
  it("lands on Ikebukuro's Central gate pose with the planner folded and no route", async () => {
    const { app, root, entries, explorer } = mount("/?station=ikebukuro&jump=central&lang=en", "ikebukuro", "en");
    await app.openStation(entries[1]!, null, null, false, "central");

    expect(explorer.walkFrom).toHaveBeenCalledOnce();
    expect(explorer.setOpeningShot).toHaveBeenCalledWith("c_g2");
    expect(app.s.route).toBeNull();
    expect(app.s.origin).toBeNull();
    expect(app.s.destination).toBeNull();
    expect(root.dataset.panel).toBe("folded");
    expect(explorer.coldOpenStreet).toBe(false);
    const dock = $(root, ".cold-open");
    expect(dock.hidden).toBe(false);
    expect(dock.dataset.station).toBe("ikebukuro");
    expect(dock.getAttribute("role")).toBe("group");
    expect(document.getElementById(dock.getAttribute("aria-labelledby")!)?.textContent).toBe("Ikebukuro Station · Central Passage");
    expect($(dock, ".primary").hidden).toBe(true);
    expect($(dock, ".cold-open-overview").textContent).toBe("Full station 3D map");
    expect($(dock, ".cold-open-search").textContent).toBe("Search & route");
    expect(new URL(location.href).searchParams.get("jump")).toBe("central");

    $<HTMLButtonElement>(dock, ".cold-open-search").click();
    expect(dock.hidden).toBe(true);
    expect(root.dataset.panel).toBe("open");
    expect(document.activeElement?.id).toBe("gteki-to");
    // The Exit 1 street belongs to Shinjuku; leaving Ikebukuro's landing must not start its fade.
    expect(explorer.coldOpenStreetEnding).toBe(false);
  });

  it("frames the whole Ikebukuro station from its landing", async () => {
    const { app, root, entries, explorer } = mount("/?station=ikebukuro&jump=central&lang=ja", "ikebukuro");
    await app.openStation(entries[1]!, null, null, false, "central");
    $<HTMLButtonElement>(root, ".cold-open-overview").click();
    expect(explorer.frameAll).toHaveBeenCalledOnce();
    expect($(root, ".cold-open").hidden).toBe(true);
    // The map is not covered: planner folded, route sheet closed, nothing blocks the canvas.
    expect(root.dataset.panel).toBe("folded");
    expect($(root, ".sheet").classList.contains("open")).toBe(false);
    expect(root.classList.contains("cold-opening")).toBe(false);
    // One click on the panel entry brings Search & route back.
    $<HTMLButtonElement>(root, ".panel-entry").click();
    expect(root.dataset.panel).toBe("open");
    expect(document.activeElement?.id).toBe("gteki-to");
  });

  it("keeps a bare Ikebukuro link on the legacy overview", async () => {
    const { app, root, entries, explorer } = mount("/?station=ikebukuro", null);
    await app.openStation(entries[1]!, null, null, false);
    expect(explorer.walkFrom).not.toHaveBeenCalled();
    expect($(root, ".cold-open").hidden).toBe(true);
    expect(root.dataset.panel).toBe("open");
  });

  it.each([
    ["ja", "/?lang=ja", "新宿", "池袋", "JR・百貨店 3D (プレビュー)", "百貨店フロア", "百貨店"],
    ["en", "/?lang=en", "Shinjuku", "Ikebukuro", "JR & stores · Preview", "Store floors", "Stores"],
  ] as const)("offers both station landings and the preview layer in %s", (lang, url, shinjuku, ikebukuro, layer, storeLabel, storeShort) => {
    const { root } = mount(url, "shinjuku", lang);
    const links = [...root.querySelectorAll<HTMLAnchorElement>(".topbar .station-switch a.station-switch-link")];
    expect(links.map((a) => [a.dataset.station, a.textContent, a.getAttribute("href"), a.getAttribute("aria-current")])).toEqual([
      ["shinjuku", shinjuku, `?station=shinjuku&lang=${lang}`, "page"],
      ["ikebukuro", ikebukuro, `?station=ikebukuro&jump=central&lang=${lang}`, null],
    ]);
    const preview = $<HTMLAnchorElement>(root, ".topbar a.layer-preview");
    expect(preview.hidden).toBe(false);
    expect(preview.textContent).toBe(layer);
    expect(preview.dataset.on).toBe("0");
    expect(preview.getAttribute("href")).toBe(`?station=shinjuku&next=1&lang=${lang}`);
    expect(preview.getAttribute("aria-label")).toBe(layer);
    expect($(root, ".cold-open .primary").hidden).toBe(false);
    expect($(root, ".cold-open").dataset.station).toBe("shinjuku");
    // Search & route leads; the map and the guide (.primary) follow in display and Tab order, each named by its full text.
    const buttons = [...root.querySelectorAll<HTMLButtonElement>(".cold-open button")];
    expect(buttons.map((b) => b.className)).toEqual(["cold-open-search", "cold-open-overview", "primary", "store-atlas-open"]);
    for (const b of buttons) {
      const label = $(b, ".hud-label");
      expect(b.getAttribute("aria-label")).toBe(label.textContent);
      expect(label.dataset.short).toMatch(/\S/);
    }
    const store = $(root, ".cold-open .store-atlas-open");
    expect($(store, ".hud-label").textContent).toBe(storeLabel);
    expect($(store, ".hud-label").dataset.short).toBe(storeShort);
  });

  it("returns from the preview layer to the verified landing", () => {
    const { root } = mount("/?station=ikebukuro&next=1&jump=central&lang=en", "ikebukuro", "en");
    const preview = $<HTMLAnchorElement>(root, "a.layer-preview");
    expect(preview.dataset.on).toBe("1");
    expect(preview.getAttribute("href")).toBe("?station=ikebukuro&jump=central&lang=en");
    expect(preview.getAttribute("aria-label")).toBe("JR & stores · Preview — leave, back to verified map");
    expect($<HTMLAnchorElement>(root, 'a.station-switch-link[data-station="shinjuku"]').getAttribute("href")).toBe("?station=shinjuku&next=1&lang=en");
    // The preview layer alone is not a rally visit.
    expect(root.querySelectorAll("a.jy-play")).toHaveLength(0);
  });

  it("sends the logo home and keeps the rally link out of the normal app", () => {
    const { root } = mount("/?station=shinjuku&lang=en", "shinjuku", "en");
    expect($<HTMLAnchorElement>(root, "a.logo").getAttribute("href")).toBe("./?lang=en");
    expect(root.querySelectorAll("a.jy-play")).toHaveLength(0);
    expect([...root.querySelectorAll("a")].some((a) => /play=|tour=/.test(a.getAttribute("href") ?? ""))).toBe(false);
  });

  it("keeps the rally link for a visit that came from the rally", () => {
    const { root } = mount("/?station=ikebukuro&next=1&jump=central&lang=ja&returnLang=ja", "ikebukuro");
    expect($<HTMLAnchorElement>(root, ".top-more a.jy-play").getAttribute("href")).toBe("./?play=shinjuku&lang=ja");
    expect($<HTMLAnchorElement>(root, "a.logo").getAttribute("href")).toBe("./?lang=ja");
  });

  it("keeps the in-place station select in the menu", async () => {
    const { app, root, entries } = mount("/?station=shinjuku&lang=ja", "shinjuku");
    const select = $<HTMLSelectElement>(root, ".top-more .station-select");
    expect(select.getAttribute("aria-label")).toBe("すべての駅");
    const open = vi.spyOn(app, "openStation").mockResolvedValue();
    app.s.entry = entries[0]!;
    select.append(new Option("池袋", "ikebukuro"));
    select.value = "ikebukuro";
    select.dispatchEvent(new Event("change"));
    expect(open).toHaveBeenCalledWith(entries[1]);
    expect($(root, ".cold-open").hidden).toBe(true);
  });
});
