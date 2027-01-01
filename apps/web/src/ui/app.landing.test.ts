// @vitest-environment jsdom
import { Group } from "three";
import { nextRequested } from "../next.ts";
import { avatarKind } from "../explorer/avatarSelection.ts";
import { afterEach, describe, expect, it, vi } from "vitest";
import { parseStationFiles, type StationBundle } from "@gteki/schema";
import type { LoadedStation, StationEntry } from "../registry.ts";
import ikbStation from "../../../../stations/ikebukuro/gteki/station.json" with { type: "json" };
import ikbGraph from "../../../../stations/ikebukuro/gteki/graph.json" with { type: "json" };
import ikbPois from "../../../../stations/ikebukuro/gteki/pois.json" with { type: "json" };
import sjkStation from "../../../../stations/shinjuku/gteki/station.json" with { type: "json" };
import sjkGraph from "../../../../stations/shinjuku/gteki/graph.json" with { type: "json" };
import sjkPois from "../../../../stations/shinjuku/gteki/pois.json" with { type: "json" };

vi.mock("../explorer/explorer.ts", () => ({ Explorer: class {} }));
vi.mock("../registry.ts", () => ({ listStations: vi.fn(), PRIVATE_BUILD: false, StationLoadError: class extends Error {} }));
import { OPENING_SHOTS } from "../explorer/followCamera.ts";
import { App } from "./app.ts";
import { landingFor } from "./stationLinks.ts";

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
  openStation(entry: StationEntry, from: null, to: null, fromRide: LoadedStation | false, jump?: "central", freshOpening?: boolean): Promise<void>;
};

const originalUrl = location.href;
afterEach(() => {
  history.replaceState(null, "", originalUrl);
  document.body.replaceChildren();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function mount(url: string, landing: "shinjuku" | "ikebukuro" | null, lang: "ja" | "en" = "ja") {
  history.replaceState(null, "", url);
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {} }));
  const raf = vi.fn((_cb: FrameRequestCallback) => 0);
  vi.stubGlobal("requestAnimationFrame", raf);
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
    cancelPendingLoad: vi.fn(), loadStation: vi.fn(async () => true),
    walkFrom: vi.fn((_at: { x: number; y: number; z: number }, _heading?: number) => true),
    setOpeningShot: vi.fn(), frameAll: vi.fn(), setArrivalBeacon: vi.fn(), setRouteQuiet: vi.fn(), startPlayablePresentation: vi.fn(),
  };
  app.explorer = explorer;
  app.layout(new URL(location.href).searchParams.get("next") !== "0");
  for (const name of ["refreshAll", "renderIdentity", "renderCredit", "renderSpawnChips", "positionSearchFilters"])
    vi.spyOn(app as unknown as Record<string, () => void>, name).mockImplementation(() => {});
  vi.spyOn(app.ui.minimap, "setStation").mockImplementation(() => {});
  return { app, root, entries, explorer, raf };
}

const $ = <T extends HTMLElement = HTMLElement>(root: HTMLElement, selector: string) => root.querySelector<T>(selector)!;

/** Frames already run per stubbed requestAnimationFrame, so a callback never runs twice. */
const framesRun = new WeakMap<object, number>();

/** Runs the animation frames the app queued, 16 ms apart as a browser would: each round runs what the last queued. */
function runFrames(raf: { mock: { calls: [FrameRequestCallback][] } }, rounds: number): void {
  let now = performance.now();
  let next = framesRun.get(raf) ?? 0;
  for (let i = 0; i < rounds; i++) {
    const queued = raf.mock.calls.slice(next).map(([callback]) => callback);
    next = raf.mock.calls.length;
    now += 16;
    for (const callback of queued) callback(now);
  }
  framesRun.set(raf, next);
}

/** Lets the boot card lift as it does in a browser: enough settled frames, then its fade-out timer. */
function liftBootCard(raf: { mock: { calls: [FrameRequestCallback][] } }): void {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  runFrames(raf, 8);
  vi.runOnlyPendingTimers();
  runFrames(raf, 1);
}

describe("first-screen HUD", () => {
  it("distinguishes a manual reversal from guided retracing and explains a blocked return from 35", async () => {
    const { app, root, entries, explorer, raf } = mount("/?station=ikebukuro&next=1&lang=en", "ikebukuro", "en");
    const { sunshineBundle } = await import("../../../../stations/ikebukuro/scene/sunshine.ts");
    const entry = entries[1]!;
    const load = vi.mocked(entry.load);
    load.mockResolvedValueOnce({ ...await load(), bundle: sunshineBundle(bundles.ikebukuro) });
    explorer.previewNext = true;
    await app.openStation(entry, null, null, false, "central");
    liftBootCard(raf);
    const actor = Object.assign(explorer, {
      avatarEnu: explorer.walkFrom.mock.calls[0]![0], startGuide: vi.fn(), showRoute: vi.fn(), clearRoute: vi.fn(),
      connectorRoutePaths: () => undefined, navmeshRoutePaths: () => undefined,
      previewWalkLeg: (_: unknown, path: unknown[]) => path,
    });
    const update = () => (app as unknown as { exitWalk: { update(done?: boolean): void } }).exitWalk.update();
    const click = (name: string) => $<HTMLButtonElement>(root, ".exit35-" + name).click();
    const cue = () => $(root, ".exit35-cue").textContent;
    click("free");
    const exit = bundles.ikebukuro.nodes.find(n => n.id === "x35")!.position;
    actor.avatarEnu = { x: exit.x, y: exit.y, z: exit.z! };
    update();
    click("onward");
    // Walk alongside the line, turn around, then have the guide retrace that detour.
    const stand = (x: number) => {
      actor.avatarEnu = { x, y: 13 - (x - 161) * 25 / 34 + 1, z: 31.6 };
      update();
    };
    stand(166);
    stand(176);
    stand(173);
    expect(cue()).toContain("Moving away");
    click("action");
    actor.currentMode = "guide";
    stand(171);
    expect(cue()).toBe("Returning to the route");
    actor.currentMode = "walk";
    actor.avatarEnu = { x: 255, y: -17, z: 31.6 };
    update();
    click("action");
    actor.avatarEnu = { x: exit.x, y: exit.y, z: exit.z! };
    update();
    expect($(root, ".exit35-onward").textContent).toBe("Return to Central 2");
    vi.spyOn((app.s as unknown as { router: { route(): unknown } }).router, "route").mockReturnValueOnce({ ok: false });
    click("onward");
    expect($(root, ".toast.show").textContent).toContain("No verified route");
    expect($(root, ".exit35-action").textContent).toBe("Go again");
  });

  it.each([["route", "ja"], ["path", "ja"], ["route", "en"], ["path", "en"]] as const)("keeps a free walker uncommitted if the return %s fails at Exit 35 (%s)", async (failure, lang) => {
    const ja = lang === "ja";
    const { app, root, entries, explorer, raf } = mount(`/?station=ikebukuro&lang=${lang}`, "ikebukuro", lang);
    await app.openStation(entries[1]!, null, null, false, "central");
    liftBootCard(raf);
    const actor = Object.assign(explorer, {
      avatarEnu: explorer.walkFrom.mock.calls[0]![0], startGuide: vi.fn(), showRoute: vi.fn(), clearRoute: vi.fn(),
      connectorRoutePaths: () => undefined, navmeshRoutePaths: () => undefined, previewWalkLeg: vi.fn((): unknown[] | null => []),
    });
    $<HTMLButtonElement>(root, ".exit35-free").click();
    const walk = (app as unknown as { exitWalk: { update(): void } }).exitWalk;
    const action = $<HTMLButtonElement>(root, ".exit35-action"), cue = $(root, ".exit35-cue");
    const { x, y, z } = bundles.ikebukuro.nodes.find(n => n.id === "x35")!.position;
    actor.avatarEnu = { x, y, z: z! };
    walk.update();
    const retry = ja ? "中央2改札に戻る" : "Return to Central 2";
    expect(action.textContent).toBe(retry);
    if (failure === "route") vi.spyOn((app.s as unknown as { router: { route(): unknown } }).router, "route")
      .mockReturnValueOnce({ ok: false });
    else actor.previewWalkLeg.mockReturnValueOnce(null);
    action.click();
    expect(cue.hidden).toBe(false);
    expect(cue.textContent).toContain(failure === "route"
      ? (ja ? "経路がありません" : "No route found")
      : (ja ? "通行未確認" : "Path unconfirmed"));
    expect(cue.textContent).toContain(ja ? "「戻る」を再度押す" : "Press Return again");
    if (failure === "path") expect(cue.textContent).not.toMatch(/線|line/i);
    expect(action.hidden).toBe(false);
    expect(action.textContent).toBe(retry);
    expect(actor.startGuide).not.toHaveBeenCalled();

    actor.avatarEnu = { x: x + 2, y, z: z! };
    walk.update();
    expect($(root, ".exit35-label").textContent).toBe(ja ? "自由に歩く" : "Walk freely");
    expect(action.textContent).toBe(ja ? "35番出口へ案内 →" : "Guide to Exit 35 →");
    expect(cue.hidden).toBe(true);
    expect($(root, ".exit35-meter").hidden).toBe(true);
    expect(actor.showRoute).not.toHaveBeenCalled();

    actor.avatarEnu = { x, y, z: z! };
    walk.update();
    action.click();
    expect(actor.showRoute).toHaveBeenCalledOnce();
    expect(actor.startGuide).toHaveBeenCalledOnce();
    expect(actor.startGuide.mock.calls[0]![0][0]).toMatchObject(actor.avatarEnu);
    expect(actor.startGuide.mock.calls[0]![4].at(-1)).toBe("c_g2");
    actor.currentMode = "guide";
    actor.avatarEnu = { x: x + 2, y, z: z! };
    walk.update();
    expect(cue.textContent).toBe(ja ? "案内線に戻っています" : "Returning to the route");
  });

  it("guides from the actual Central 2 public-side pose to Exit 35 and replans back without a respawn", async () => {
    const { app, root, entries, explorer, raf } = mount("/?station=ikebukuro&next=1&lang=en", "ikebukuro", "en");
    explorer.previewNext = true;
    await app.openStation(entries[1]!, null, null, false, "central");
    liftBootCard(raf);
    const start = explorer.walkFrom.mock.calls[0]![0];
    const exit = bundles.ikebukuro.nodes.find(n => n.id === "x35")!.position;
    const startGuide = vi.fn();
    const actor = Object.assign(explorer, {
      avatarEnu: start, guidePaused: false, startGuide, showRoute: vi.fn(), clearRoute: vi.fn(),
      connectorRoutePaths: () => undefined, navmeshRoutePaths: () => undefined, previewWalkLeg: vi.fn((): unknown[] | null => []),
    });
    $<HTMLButtonElement>(root, ".exit35-free").click();
    expect(startGuide).not.toHaveBeenCalled();
    const walk = (app as unknown as { exitWalk: { update(done?: boolean): void } }).exitWalk;
    const action = $<HTMLButtonElement>(root, ".exit35-action");
    for (let i = 1; i <= 12; i++) {
      actor.avatarEnu = { ...start, x: start.x - i * .2 };
      walk.update();
    }
    expect(actor.showRoute).not.toHaveBeenCalled();
    expect($(root, ".exit35-cue").hidden).toBe(true);
    expect($(root, ".exit35-meter").hidden).toBe(true);
    expect(action.textContent).toBe("Guide to Exit 35 →");
    actor.previewWalkLeg.mockReturnValueOnce(null);
    action.click();
    expect(startGuide).not.toHaveBeenCalled();
    expect(actor.showRoute).toHaveBeenCalledOnce();
    expect($(root, ".exit35-meter").hidden).toBe(false);
    expect($(root, ".exit35-cue").hidden).toBe(false);
    expect($(root, ".exit35-cue").textContent).toContain("Path unclear");
    expect(action.textContent).toBe("Guide me back");
    action.click();
    const [out, , , , nodes] = startGuide.mock.calls[0]!;
    expect(out[0]).toMatchObject(actor.avatarEnu);
    expect(out.at(-1)).toMatchObject({ x: exit.x, y: exit.y, z: exit.z });
    expect(nodes[0]).toBe("c_g2");
    expect(nodes.at(-1)).toBe("x35");
    expect(nodes).not.toContain("g_jr_c2");
    actor.currentMode = "guide";
    walk.update();
    expect($(root, ".exit35-cue").textContent).toBe("Returning to the route");
    actor.guidePaused = true;
    walk.update();
    expect($(root, ".exit35-cue").textContent).toBe("Return paused");
    actor.guidePaused = false;
    walk.update(true);
    expect(action.textContent).not.toBe("Return to Central 2");
    actor.avatarEnu = out.at(-1);
    walk.update(true);
    expect(action.textContent).toBe("Return to Central 2");
    const route = vi.spyOn((app.s as unknown as { router: { route(): unknown } }).router, "route");
    route.mockReturnValueOnce({ ok: false });
    action.click();
    walk.update();
    expect($(root, ".exit35-cue").textContent).toContain("No route");
    actor.avatarEnu = { ...out.at(-1)!, x: exit.x + .25 };
    walk.update();
    expect($(root, ".exit35-cue").textContent).not.toContain("No route");
    actor.avatarEnu = out.at(-1);
    expect(startGuide).toHaveBeenCalledOnce();
    actor.previewWalkLeg.mockReturnValueOnce(null);
    action.click();
    walk.update();
    expect($(root, ".exit35-cue").textContent).toContain("Path unclear");
    expect(action.textContent).toBe("Return to Central 2");
    expect(startGuide).toHaveBeenCalledOnce();
    action.click();
    const [back, , , , reverse] = startGuide.mock.calls[1]!;
    expect(back[0]).toMatchObject({ x: exit.x, y: exit.y, z: exit.z });
    expect(back.at(-1)).toMatchObject(start);
    expect(reverse[0]).toBe("x35");
    expect(reverse.at(-1)).toBe("c_g2");
    expect(explorer.walkFrom).toHaveBeenCalledOnce();
    $<HTMLButtonElement>(root, ".exit35-close").click();
    expect(root.querySelector(".exit35")).toBeNull();
    expect(actor.clearRoute).toHaveBeenCalledOnce();
  });

  it.each([
    ["old walk", "/?station=ikebukuro&next=0&jump=central&lang=en", false],
    ["default", "/?station=ikebukuro&jump=central&lang=en", true],
  ] as const)("lands on Ikebukuro's Central gate pose with the planner folded and no route (%s)", async (_name, url, previewNext) => {
    const { app, root, entries, explorer, raf } = mount(url, "ikebukuro", "en");
    explorer.previewNext = previewNext;
    await app.openStation(entries[1]!, null, null, false, "central");

    // The walk starts at JR Central 2 (c_g2), facing the way that gate's own opening shot looks, with no sample route.
    // The preview layer lands on the same physical spot: nothing overrides the gate's own position.
    expect(explorer.walkFrom).toHaveBeenCalledOnce();
    const gate = bundles.ikebukuro.nodes.find((n) => n.id === "c_g2")!;
    const expectedAt = { x: gate.position.x, y: gate.position.y - 1.3, z: gate.position.z };
    const [at, heading] = explorer.walkFrom.mock.calls[0]!;
    expect(at).toEqual(expectedAt);
    expect(at.x).toBe(gate.position.x);
    expect(at.z).toBe(gate.position.z);
    expect(Math.hypot(at.x - gate.position.x, at.y - gate.position.y)).toBeLessThan(2);
    expect(heading).toBe(OPENING_SHOTS.c_g2!.desktop.heading);
    expect(explorer.setOpeningShot).toHaveBeenCalledWith("c_g2");
    expect(app.s.route).toBeNull();
    expect(app.s.origin).toBeNull();
    expect(app.s.destination).toBeNull();
    expect(root.dataset.panel).toBe("folded");
    expect(explorer.coldOpenStreet).toBe(false);

    // The boot card stays up until the walk settles; the landing card waits for its lift and never shows beside it.
    const boot = $(root, ".boot-card");
    const dock = $(root, ".cold-open");
    expect(boot.hidden).toBe(false);
    expect(dock.hidden).toBe(true);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    runFrames(raf, 8);
    expect(boot.classList.contains("lifting")).toBe(true);
    expect(dock.hidden).toBe(true);
    expect(explorer.startPlayablePresentation).not.toHaveBeenCalled();
    vi.runOnlyPendingTimers();
    expect(boot.hidden).toBe(true);
    expect(dock.hidden).toBe(false);
    runFrames(raf, 1);
    expect(explorer.startPlayablePresentation).toHaveBeenCalledOnce();
    // Lifting changes nothing else: still folded at Central 2 with no sample route.
    expect(root.dataset.panel).toBe("folded");
    expect(app.s.route).toBeNull();
    expect(explorer.walkFrom).toHaveBeenCalledOnce();
    expect(explorer.walkFrom.mock.calls[0]![0]).toEqual(expectedAt);
    expect(explorer.setOpeningShot).toHaveBeenCalledWith("c_g2");

    expect(dock.dataset.station).toBe("ikebukuro");
    expect(dock.getAttribute("role")).toBe("group");
    expect(document.getElementById(dock.getAttribute("aria-labelledby")!)?.textContent).toBe(previewNext ? "B1 · Outside JR Central 2" : "Ikebukuro Station · Central Passage");
    expect(!!dock.querySelector(".exit35-entry")).toBe(previewNext);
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

  it.each([0, 1])("offers the directory after a gate search only at the original feet (moved %i m)", async moved => {
    const { app, root, entries, explorer, raf } = mount("/?station=ikebukuro&next=1&lang=en", "ikebukuro", "en");
    await app.openStation(entries[1]!, null, null, false, "central");
    liftBootCard(raf);
    const feet = { ...explorer.walkFrom.mock.calls[0]![0] };
    Object.assign(explorer, { avatarEnu: feet });
    const picker = vi.spyOn(app as unknown as { openCentralPicker: () => Promise<void> }, "openCentralPicker").mockResolvedValue();
    $<HTMLButtonElement>(root, ".cold-open-search").click();
    const back = $<HTMLButtonElement>(root, ".central-back");
    expect(back.hidden).toBe(false);
    feet.x += moved;
    back.click();
    expect(picker).toHaveBeenCalledTimes(moved ? 0 : 1);
    expect($(root, ".cold-open").hidden).toBe(!!moved);
    expect(root.dataset.panel).toBe(moved ? "open" : "folded");
    expect(explorer.walkFrom).toHaveBeenCalledTimes(1);
    expect(app.s.route).toBeNull();
  });

  it("opens the west sign card from a destination search without routing to the gate", async () => {
    const { app, root, entries, explorer, raf } = mount("/?station=ikebukuro&next=1&lang=en", "ikebukuro", "en");
    await app.openStation(entries[1]!, null, null, false, "central");
    liftBootCard(raf);
    Object.assign(explorer, { avatarEnu: explorer.walkFrom.mock.calls[0]![0] });
    const picker = vi.spyOn(app as unknown as { openCentralPicker: () => Promise<void> }, "openCentralPicker").mockResolvedValue();
    $<HTMLButtonElement>(root, ".cold-open-search").click();
    const input = $<HTMLInputElement>(root, "#gteki-to");
    input.value = "Marunouchi";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    $<HTMLButtonElement>(root, '[data-poi="metro-m-central-west-gate"]').click();
    expect(picker).toHaveBeenCalledWith($(root, ".central-open"), "M25");
    expect(app.s.route).toBeNull();
    expect(explorer.walkFrom).toHaveBeenCalledTimes(1);
  });

  it("distinguishes the three M25 signs in English search without enabling gate routes", async () => {
    const { app, root, entries, raf } = mount("/?station=ikebukuro&next=1&lang=en", "ikebukuro", "en");
    await app.openStation(entries[1]!, null, null, false, "central");
    liftBootCard(raf);
    $<HTMLButtonElement>(root, ".cold-open-search").click();
    const input = $<HTMLInputElement>(root, "#gteki-to");
    input.value = "Marunouchi";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    for (const [id, en, ja] of [["east-", "East", "東"], ["", "Central", "中央"], ["west-", "West", "西"]]) {
      const row = $(root, `[data-poi="metro-m-central-${id}gate"]`);
      expect(row.classList.contains("disabled")).toBe(true);
      expect($(row, ".result-name").textContent).toBe(`M25 · Marunouchi Line Central Passage ${en} Gate`);
      expect($(row, ".result-meta").textContent).toContain(`丸ノ内線 中央通路${ja}改札`);
      expect(row.getAttribute("aria-label")).toContain("Search only");
    }
    expect(app.s.route).toBeNull();
  });

  it("frames the whole Ikebukuro station from its landing", async () => {
    const { app, root, entries, explorer, raf } = mount("/?station=ikebukuro&jump=central&lang=ja", "ikebukuro");
    await app.openStation(entries[1]!, null, null, false, "central");
    liftBootCard(raf);
    expect($(root, ".cold-open").hidden).toBe(false);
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

  it.each(["open=world", "open=search"])("keeps an Ikebukuro link with %s on its own view instead of the Central 2 landing", async (open) => {
    const url = `/?station=ikebukuro&${open}`;
    // A bare `?station=ikebukuro` lands at Central 2; an explicit `open=` asks for its own view.
    expect(landingFor(new URLSearchParams("station=ikebukuro"))).toBe("ikebukuro");
    const landing = landingFor(new URL(url, location.href).searchParams);
    expect(landing).toBeNull();
    const { app, root, entries, explorer } = mount(url, landing);
    // As App.start opens it: no arrival, a fresh opening unless the link asks for search.
    await app.openStation(entries[1]!, null, null, false, undefined, open !== "open=search");
    expect(explorer.walkFrom).not.toHaveBeenCalled();
    expect(root.querySelector(".boot-card")).toBeNull();
    expect($(root, ".cold-open").hidden).toBe(true);
    expect(root.dataset.panel).toBe("open");
  });

  it.each([
    ["ja", "/?station=shinjuku&lang=ja", "新宿", "池袋", "JR・百貨店 3D (プレビュー)", "百貨店フロア", "百貨店"],
    ["en", "/?station=shinjuku&lang=en", "Shinjuku", "Ikebukuro", "JR & stores · Preview", "Store floors", "Stores"],
  ] as const)("offers all four stations and the preview layer in %s", (lang, url, shinjuku, ikebukuro, layer, storeLabel, storeShort) => {
    const { root } = mount(url, "shinjuku", lang);
    const links = [...root.querySelectorAll<HTMLAnchorElement>(".topbar .station-switch a.station-switch-link")];
    expect(links.map((a) => [a.dataset.station, a.textContent, a.getAttribute("href"), a.getAttribute("aria-current")])).toEqual([
      ["tokyo", lang === "ja" ? "東京" : "Tokyo", `?station=tokyo&lang=${lang}`, null],
      ["ikebukuro", ikebukuro, `?station=ikebukuro&jump=central&lang=${lang}`, null],
      ["shinjuku", shinjuku, `?station=shinjuku&lang=${lang}`, "page"],
      ["shibuya", lang === "ja" ? "渋谷" : "Shibuya", `?station=shibuya&lang=${lang}`, null],
    ]);
    const preview = $<HTMLAnchorElement>(root, ".topbar a.layer-preview");
    expect(preview.hidden).toBe(false);
    expect(preview.textContent).toBe(layer);
    expect(preview.dataset.on).toBe("1");
    expect(preview.getAttribute("href")).toBe(`?station=shinjuku&next=0&lang=${lang}`);
    expect(preview.getAttribute("aria-label")).toBe(`${layer} — ${lang === "ja" ? "終了して標準マップへ" : "leave, back to verified map"}`);
    expect($(root, ".cold-open .primary").hidden).toBe(false);
    expect($(root, ".cold-open").dataset.station).toBe("shinjuku");
    // Search & route leads; the map and the guide (.primary) follow in display and Tab order, each named by its full text.
    const buttons = [...root.querySelectorAll<HTMLButtonElement>(".cold-open button")];
    expect(buttons.map((b) => b.className)).toEqual(["journal-link", "cold-open-search", "cold-open-overview", "primary", "store-atlas-open"]);
    for (const b of buttons.slice(1)) {
      const label = $(b, ".hud-label");
      expect(b.getAttribute("aria-label")).toBe(label.textContent);
      expect(label.dataset.short).toMatch(/\S/);
    }
    const store = $(root, ".cold-open .store-atlas-open");
    expect($(store, ".hud-label").textContent).toBe(storeLabel);
    expect($(store, ".hud-label").dataset.short).toBe(storeShort);
  });

  it("offers the ride in a station opened straight into the overview", async () => {
    const { app, root, entries, explorer } = mount("/?open=search&station=ikebukuro", null);
    explorer.currentMode = "overview";
    await app.openStation(entries[1]!, null, null, false);
    expect($<HTMLButtonElement>(root, ".hud .rail-launch").hidden).toBe(false);
  });

  it.each([["1&next=0", ""], ["0&next=1", "0"]])("keeps the first walk selection for next=%s on reload", async (query, expected) => {
    const { app, entries } = mount(`/?station=shinjuku&next=${query}&lang=en`, "shinjuku", "en");
    await app.openStation(entries[0]!, null, null, false);
    const url = new URL(location.href);
    expect(url.searchParams.getAll("next")).toEqual(expected ? [expected] : []);
    expect(url.searchParams.get("lang")).toBe("en");
  });

  it("returns from the preview layer to the verified landing", () => {
    const { root } = mount("/?station=ikebukuro&next=1&jump=central&lang=en", "ikebukuro", "en");
    const preview = $<HTMLAnchorElement>(root, "a.layer-preview");
    expect(preview.dataset.on).toBe("1");
    expect(preview.getAttribute("href")).toBe("?station=ikebukuro&next=0&jump=central&lang=en");
    expect(preview.getAttribute("aria-label")).toBe("JR & stores · Preview — leave, back to verified map");
    expect($<HTMLAnchorElement>(root, 'a.station-switch-link[data-station="shinjuku"]').getAttribute("href")).toBe("?station=shinjuku&lang=en");
    // The preview layer alone is not a rally visit.
    expect(root.querySelectorAll("a.jy-play")).toHaveLength(0);
  });

  it("keeps the old walk in every address it writes", () => {
    const { root } = mount("/?station=ikebukuro&next=0&jump=central&lang=en&returnLang=en", "ikebukuro", "en");
    expect($<HTMLAnchorElement>(root, "a.layer-preview").dataset.on).toBe("0");
    expect($<HTMLAnchorElement>(root, "a.layer-preview").getAttribute("href")).toBe("?station=ikebukuro&jump=central&lang=en");
    for (const a of root.querySelectorAll<HTMLAnchorElement>("a.station-switch-link, a.logo, a.jy-play, .landmark-picker a"))
      expect(new URL(a.href).searchParams.get("next"), a.className).toBe("0");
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

vi.mock("../explorer/streetBackdrop.ts", () => ({ StreetBackdrop: class { group = new Group(); } }));
vi.mock("three", async (original) => ({
  ...await original<typeof import("three")>(),
  WebGLRenderer: class {
    domElement = document.createElement("canvas");
    shadowMap = {};
    getContext() { return {}; }
    setPixelRatio() {}
    setAnimationLoop() {}
  },
}));

it.each([["tokyo", true], ["tokyo", false], ["shibuya", true], ["shibuya", false]] as const)(
  "keeps Shinjuku cat controls from %s (fromRide=%s)", async (station, fromRide) => {
    const { app, root, entries, explorer } = mount("/?station=" + station, null);
    const { Explorer } = await vi.importActual<typeof import("../explorer/explorer.ts")>("../explorer/explorer.ts");
    const params = new URLSearchParams(location.search);
    vi.stubGlobal("ResizeObserver", class { observe() {} });
    for (const method of ["buildAvatar", "defaultEnvironment", "applyLighting", "resize"])
      vi.spyOn(Explorer.prototype as any, method).mockImplementation(() => {});
    const view = new Explorer(root, {}, { previewNext: nextRequested(params), avatarKind: avatarKind(params) }) as any;
    Object.assign(view, { mode: "walk", cancelPendingLoad: explorer.cancelPendingLoad, loadStation: explorer.loadStation });
    app.explorer = view;
    app.s.entry = { ...entries[0]!, key: station };
    const entry = entries[0]!;
    await app.openStation(entry, null, null, fromRide ? await entry.load(view.previewNext, view.requestedLook) : false);
    Object.assign(view, { station: app.s.entry, phase: "ready" });
    expect(view.station.key).toBe("shinjuku");
    const action = vi.spyOn(view, "catVerb").mockImplementation(() => {});
    try {
      expect(root.querySelector(".cat-verbs")).not.toBeNull();
      view.stepCatVerbs(0, 0);
      expect($(root, ".cat-verbs").hidden).toBe(false);
      for (const [key, verb] of [["M", "meow"], ["G", "sit"], ["R", "rub"]]) {
        expect(root.querySelector(`[data-verb="${verb}"][aria-keyshortcuts="${key}"]`)).not.toBeNull();
        document.body.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, code: "Key" + key }));
        expect(action).toHaveBeenLastCalledWith(verb);
      }
    } finally {
      view.input.dispose();
    }
  },
);

it("drops next=1 from shared addresses and links while keeping language and stamps", async () => {
  const { app, entries, root } = mount("/?station=shinjuku&next=1&lang=en#stamps=13", null, "en");
  await app.openStation(entries[0]!, null, null, false);
  expect(location.search + location.hash).toBe("?station=shinjuku&lang=en#stamps=13");
  expect(root.querySelector('a[href*="next=1"]')).toBeNull();
});
