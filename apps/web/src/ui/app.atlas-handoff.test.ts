// @vitest-environment jsdom
// Store atlas → planner handoff (2026-12-15 JST): the selected store's mapped exit label is marked while the
// directory is open, and after an explicit route handoff the planner keeps the store floor beside that exit only.
import { describe, expect, it, onTestFinished, vi } from "vitest";
import * as THREE from "three";
import { readFileSync } from "node:fs";
import { URL as NodeURL } from "node:url";
import { parseStationFiles, type Poi, type StationBundle } from "@gteki/schema";
import { createRouter } from "@gteki/navigation";
import type { AtlasStore } from "../explorer/storeAtlas.ts";
import { storeGateAccess } from "../explorer/storeGates.ts";

vi.mock("../explorer/explorer.ts", () => ({ Explorer: class {} }));
vi.mock("../registry.ts", () => ({ listStations: vi.fn(), PRIVATE_BUILD: false, StationLoadError: class extends Error {} }));
import { App } from "./app.ts";

type Origin = { kind: "poi"; poi: Poi } | { kind: "node"; nodeId: string; label: string };
type Harness = {
  s: {
    lang: "ja" | "en"; loaded: { key?: string; bundle: StationBundle; baseBundle?: StationBundle } | null; router: unknown; origin: Origin | null; destination: Poi | null;
    profile: { stepFree: boolean; unpaidOnly: boolean; strictHours: boolean }; route: unknown;
  };
  ui: { sheet: HTMLElement; hud: HTMLElement; toAtlas: HTMLElement; fromInput: HTMLInputElement; minimap: unknown; live: unknown };
  root: HTMLElement;
  stationReady: boolean;
  explorer: unknown;
  atlas: unknown;
  atlasGeneration: number;
  coldOpenSampleOrigin: Origin | null;
  toast: (msg: string, ms?: number) => void;
  selectAtlas: (generation: number, storeId: string, level: string) => void;
  routeToAtlasExit: (generation: number, exitPoiId: string) => void;
  routeToAtlasGate: (generation: number, storeId: string, poiId?: string) => void;
  atlasGateOptions: (generation: number, storeId: string) => { poiId: string }[];
  atlasGate: (generation: number, storeId: string) => { name: { ja: string; en: string } } | null;
  closeAtlas: (opts?: { focus?: boolean; reframe?: boolean }) => void;
  showAtlasDoor: (a: unknown, index: number, full?: boolean) => void;
  closeAtlasAccess: (generation: number) => void;
  setOrigin: (o: Origin) => void;
  setDestination: (p: Poi) => void;
  swap: () => void;
  reverseRoute: () => void;
  computeRoute: () => void;
  refreshAll: (languageChanged?: boolean) => void;
  renderHud: () => void;
  onGuideProgress: (p: { s: number; stepIndex: number; done: boolean }) => void;
};

const read = (file: string) => JSON.parse(readFileSync(new NodeURL(`../../../../stations/ikebukuro/gteki/${file}.json`, import.meta.url), "utf8"));
const parsed = parseStationFiles(read("station"), read("graph"), read("pois"));
if (!parsed.ok) throw new Error(JSON.stringify(parsed.issues));
const bundle = parsed.bundle;
const poi = (id: string) => bundle.pois.find((p) => p.id === id)!;
// Real exits and gates of the shipped Ikebukuro bundle; the store below is a test fixture, not shipped data.
const [exitA, exitB, exitC] = ["exit-22", "exit-26", "exit-28"].map(poi);
const gate = poi("jr-central-gate-2");
const store: AtlasStore = { id: "fixture-store", poiId: "fixture-poi", name: { ja: "テスト百貨店", en: "Test Store" }, floors: [], exitPoiId: exitA!.id };
const unmapped: AtlasStore = { ...store, id: "fixture-unmapped", exitPoiId: null };

function app(): Harness {
  const root = document.createElement("div");
  document.body.append(root);
  const a = new App(root) as unknown as Harness;
  a.s.lang = "ja";
  a.s.loaded = { key: "ikebukuro", bundle } as Harness["s"]["loaded"];
  a.s.router = createRouter(bundle);
  a.stationReady = true;
  // A real scene with the directory's named world overlay: setAtlasPlatesVisible looks it up by name.
  const scene = new THREE.Scene();
  const plates = new THREE.Group();
  plates.name = "store-atlas";
  scene.add(plates);
  a.explorer = {
    scene,
    refitOverview: vi.fn(), clearRoute: vi.fn(), showRoute: vi.fn(), focusPoints: vi.fn(), showPois: vi.fn(), frameAll: vi.fn(),
    setPanel: vi.fn(), stopGuide: vi.fn(), connectorRoutePaths: () => null, navmeshRoutePaths: () => null, currentMode: "overview",
  };
  a.ui.minimap = { setRoute: vi.fn() };
  a.ui.live = { announce: vi.fn() };
  // layout() is not mounted here; like it, start the store-floor note hidden until a handoff renders it.
  a.ui.toAtlas.hidden = true;
  // refreshAll runs for real; only the parts unrelated to the endpoints and the sheet are stubbed.
  for (const name of ["renderIdentity", "renderCredit", "renderBanner", "renderSpawnChips", "renderProfile", "syncPanelMascot", "updateUrl", "renderCategoryFilter"])
    vi.spyOn(a as unknown as Record<string, () => void>, name).mockImplementation(() => {});
  // The explorer's existing labels: one per exit, as Explorer.showPois builds them.
  const labels = document.createElement("div");
  labels.className = "gteki-labels";
  for (const p of [exitA!, exitB!, exitC!, gate]) {
    const l = document.createElement("button");
    l.className = `poi-label cat-${p.category}`;
    l.dataset.poi = p.id;
    labels.append(l);
  }
  root.append(labels);
  return a;
}

/** An open directory session on the loaded station, with a panel stub reporting the given selection. */
function openAtlas(a: Harness, selection: { storeId: string | null; level: string | null }, stores: AtlasStore[] = [store, unmapped]) {
  const generation = ++a.atlasGeneration;
  a.atlas = { generation, station: a.s.loaded, opener: null, panel: { el: document.createElement("section"), selection }, view: null, stores, exitPoiId: null };
  return generation;
}

const label = (a: Harness, id: string) => a.root.querySelector<HTMLElement>(`.gteki-labels .poi-label[data-poi="${id}"]`)!;
/** The directory's world overlay in the mock explorer's scene (visible = shown through the station shell). */
const platesVisible = (a: Harness) => (a.explorer as { scene: THREE.Scene }).scene.getObjectByName("store-atlas")!.visible;
const marked = (a: Harness) => [...a.root.querySelectorAll<HTMLElement>(".gteki-labels .atlas-exit-target")].map((l) => l.dataset.poi);

describe("store atlas exit label mark", () => {
  it("clears exit emphasis and declines stale gate and exit actions on isolated exhibit floors", () => {
    const a = app();
    const shop: AtlasStore = { ...store, id: "lumine-ikebukuro", floors: [
      { level: "2F", label: store.name, elevation: 36, footprint: [[0, 0], [1, 0], [0, 1]], tenants: [], exhibit: true },
    ] };
    const current = { storeId: shop.id, level: "1F" };
    const g = openAtlas(a, current, [shop]);
    a.selectAtlas(g, shop.id, current.level);
    expect(marked(a)).toEqual([exitA!.id]);
    expect(a.atlasGate(g, shop.id)).not.toBeNull();
    const session = a.atlas, dest = a.s.destination, route = a.s.route;
    current.level = "2F";
    a.selectAtlas(g, shop.id, current.level);
    expect(marked(a)).toEqual([]);
    expect(a.atlasGateOptions(g, shop.id)).toEqual([]);
    expect(a.atlasGate(g, shop.id)).toBeNull();
    a.routeToAtlasGate(g, shop.id, "jr-south-gate");
    a.routeToAtlasExit(g, exitA!.id);
    expect(a.atlas).toBe(session);
    expect(a.s.destination).toBe(dest);
    expect(a.s.route).toBe(route);
    current.level = "1F";
    a.selectAtlas(g, shop.id, current.level);
    expect(a.atlasGate(g, shop.id)).not.toBeNull();
    expect(marked(a)).toEqual([exitA!.id]);
    a.closeAtlas({ focus: false, reframe: false });
  });

  it("marks only the selected store's mapped exit, clears for an unmapped store and on close", () => {
    const a = app();
    const g = openAtlas(a, { storeId: store.id, level: "1F" });
    a.selectAtlas(g, store.id, "1F");
    expect(marked(a)).toEqual([exitA!.id]);
    expect(a.root.classList.contains("atlas-exit-mapped")).toBe(true);
    expect(label(a, exitB!.id).classList.contains("atlas-exit-target")).toBe(false);

    a.selectAtlas(g, unmapped.id, "1F");
    expect(marked(a)).toEqual([]);
    expect(a.root.classList.contains("atlas-exit-mapped")).toBe(false);

    a.selectAtlas(g, store.id, "1F");
    a.closeAtlas({ focus: false, reframe: false });
    expect(marked(a)).toEqual([]);
    expect(a.root.classList.contains("atlas-exit-mapped")).toBe(false);
  });

  it("marks the explorer's own label before CSS2D attaches it, keeps it across a label rebuild and hands its box to the badge", () => {
    const a = app();
    // The opening selection runs before CSS2D has put the exit's label on the page.
    label(a, exitA!.id).remove();
    const build = () => {
      const l = document.createElement("button");
      l.className = `poi-label cat-${exitA!.category}`;
      l.dataset.poi = exitA!.id;
      return l;
    };
    let unattached = build();
    const box = { at: { x: 1, y: 2, z: 3 }, w: 90, h: 24 };
    Object.assign(a.explorer as object, {
      poiLabelElements: () => [unattached],
      poiLabelBox: vi.fn((id: string) => (id === exitA!.id ? box : null)),
    });
    const g = openAtlas(a, { storeId: store.id, level: "1F" });
    const avoid = vi.fn();
    (a.atlas as { view: unknown }).view = { select: () => ({ isEmpty: () => true }), avoid, dispose: vi.fn() };
    a.selectAtlas(g, store.id, "1F");
    expect(unattached.isConnected).toBe(false);
    expect(unattached.classList.contains("atlas-exit-target")).toBe(true);
    expect(avoid).toHaveBeenLastCalledWith(box);

    // showPois rebuilds every label (language, endpoints): the new one gets the mark back.
    unattached = build();
    a.refreshAll();
    expect(unattached.classList.contains("atlas-exit-target")).toBe(true);
    expect(avoid).toHaveBeenLastCalledWith(box);

    a.selectAtlas(g, unmapped.id, "1F");
    expect(unattached.classList.contains("atlas-exit-target")).toBe(false);
    expect(avoid).toHaveBeenLastCalledWith(null);

    a.selectAtlas(g, store.id, "1F");
    a.closeAtlas({ focus: false, reframe: false });
    expect(unattached.classList.contains("atlas-exit-target")).toBe(false);
  });

  it("ignores a stale generation", () => {
    const a = app();
    const g = openAtlas(a, { storeId: store.id, level: "1F" });
    a.selectAtlas(g - 1, store.id, "1F");
    expect(marked(a)).toEqual([]);
  });
});

describe("store atlas route handoff", () => {
  const card = (a: Harness) => a.ui.sheet.querySelector(".card.route .atlas-handoff")?.textContent ?? null;

  it("keeps the store floor beside the real exit through origin and profile changes, null origin included", () => {
    const a = app();
    a.s.origin = { kind: "poi", poi: exitA! };
    a.routeToAtlasExit(openAtlas(a, { storeId: store.id, level: "14F" }), exitA!.id);
    // The origin was the exit itself: dropped, and the reminder still shows with no route.
    expect(a.s.origin).toBeNull();
    expect(a.s.destination?.id).toBe(exitA!.id);
    expect(a.ui.toAtlas.hidden).toBe(false);
    expect(a.ui.toAtlas.textContent).toBe("テスト百貨店 14F · 駅の出口まで");

    a.setOrigin({ kind: "poi", poi: gate });
    expect(a.s.destination?.id).toBe(exitA!.id);
    expect(a.ui.toAtlas.textContent).toBe("テスト百貨店 14F · 駅の出口まで");
    expect(card(a)).toBe("テスト百貨店 14F · 駅の出口まで");

    a.s.profile.stepFree = !a.s.profile.stepFree;
    a.computeRoute();
    expect(a.ui.toAtlas.hidden).toBe(false);

    a.s.lang = "en";
    a.refreshAll(true);
    expect(a.ui.toAtlas.textContent).toBe("Test Store 14F · Station exit only");
  });

  it("resets on a different destination and is not revived by picking the exit again", () => {
    const a = app();
    a.s.origin = { kind: "poi", poi: gate };
    a.routeToAtlasExit(openAtlas(a, { storeId: store.id, level: "14F" }), exitA!.id);
    expect(card(a)).not.toBeNull();
    a.setDestination(exitB!);
    expect(a.ui.toAtlas.hidden).toBe(true);
    expect(card(a)).toBeNull();
    a.setDestination(exitA!);
    expect(a.ui.toAtlas.hidden).toBe(true);
    expect(card(a)).toBeNull();
  });

  it("resets on swap and on reverse", () => {
    for (const action of ["swap", "reverseRoute"] as const) {
      const a = app();
      a.s.origin = { kind: "poi", poi: gate };
      a.routeToAtlasExit(openAtlas(a, { storeId: store.id, level: "14F" }), exitA!.id);
      a[action]();
      expect(a.s.destination?.id).toBe(gate.id);
      expect(a.ui.toAtlas.hidden).toBe(true);
      // Swapping back to the same exit is a new choice: still no store context.
      a.swap();
      expect(a.s.destination?.id).toBe(exitA!.id);
      expect(a.ui.toAtlas.hidden).toBe(true);
      expect(card(a)).toBeNull();
    }
  });

  it("attaches nothing when the selection does not map to the routed exit", () => {
    const a = app();
    a.s.origin = { kind: "poi", poi: gate };
    a.routeToAtlasExit(openAtlas(a, { storeId: unmapped.id, level: "1F" }), exitA!.id);
    expect(a.s.destination?.id).toBe(exitA!.id);
    expect(a.ui.toAtlas.hidden).toBe(true);
    expect(card(a)).toBeNull();
  });

  // Cold open seeds a sample origin (2026-12-15 JST QA: Shinjuku Exit 1 → Oedo); it is not where the visitor is.
  const seedSample = (a: Harness, p: Poi) => {
    const sample: Origin = { kind: "poi", poi: p };
    a.setOrigin(sample);
    a.coldOpenSampleOrigin = sample;
  };

  it("drops the untouched cold-open sample origin and asks for a starting point", () => {
    const a = app();
    const toast = vi.spyOn(a, "toast");
    seedSample(a, gate);
    // The lightweight fixture mounts no layout; attach the real input so it can take focus.
    a.root.append(a.ui.fromInput);
    a.routeToAtlasExit(openAtlas(a, { storeId: store.id, level: "14F" }), exitA!.id);
    expect(a.s.origin).toBeNull();
    expect(a.s.destination?.id).toBe(exitA!.id);
    expect(a.s.route).toBeNull();
    expect(document.activeElement).toBe(a.ui.fromInput);
    expect(toast).toHaveBeenCalledWith(expect.any(String), 6000);
    expect(a.ui.toAtlas.textContent).toBe("テスト百貨店 14F · 駅の出口まで");
    // A later handoff does not revive the sample either.
    a.routeToAtlasExit(openAtlas(a, { storeId: store.id, level: "14F" }), exitA!.id);
    expect(a.s.origin).toBeNull();
  });

  it("keeps an origin the visitor chose after the sample, the same POI included", () => {
    for (const chosen of [gate, exitB!]) {
      const a = app();
      seedSample(a, gate);
      a.setOrigin({ kind: "poi", poi: chosen });
      expect(a.coldOpenSampleOrigin).toBeNull();
      a.routeToAtlasExit(openAtlas(a, { storeId: store.id, level: "14F" }), exitA!.id);
      expect(a.s.origin).toEqual({ kind: "poi", poi: chosen });
      expect(a.s.destination?.id).toBe(exitA!.id);
    }
  });

  it("keeps a node origin the visitor chose after the sample", () => {
    const a = app();
    seedSample(a, gate);
    const nodeId = gate.connectorNodeIds[0]!;
    a.setOrigin({ kind: "node", nodeId, label: "here" });
    a.routeToAtlasExit(openAtlas(a, { storeId: store.id, level: "14F" }), exitA!.id);
    expect(a.s.origin).toEqual({ kind: "node", nodeId, label: "here" });
  });
});

describe("store atlas entrance card and interior cleanup", () => {
  // A real Box3 per door (showAtlasDoor clones it before framing), distinct so door 0 and door 1 frame differently.
  // Like the real overlay, each one carries its own selected close-up; the test only follows that object by identity.
  type Overlay = { box: THREE.Box3; closeUp: { center: THREE.Vector3; radius: number; offset: THREE.Vector3 } | null; dispose: ReturnType<typeof vi.fn> };
  const overlay = (door = 0): Overlay => ({
    box: new THREE.Box3(new THREE.Vector3(door, 0, 0), new THREE.Vector3(door + 1, 1, 1)),
    closeUp: { center: new THREE.Vector3(door, 1, 0), radius: 2, offset: new THREE.Vector3(0, 0, 1) },
    dispose: vi.fn(),
  });
  const access = { doors: [{ level: "1F", name: { ja: "入口A", en: "Door A" }, point: [0, 0, 0] }, { level: "B1", name: { ja: "入口B", en: "Door B" }, point: [1, 0, 1] }] };

  it("swaps the door overlay, frames it, and on return disposes it and frames the kept floor without touching the route", () => {
    const a = app();
    const g = openAtlas(a, { storeId: store.id, level: "3F" });
    const made: Overlay[] = [];
    const mount = vi.fn((_scene: unknown, _data: unknown, door: number) => { const o = overlay(door); made.push(o); return o; });
    const floorBox = { isEmpty: () => false };
    const select = vi.fn(() => floorBox);
    Object.assign(a.atlas as object, { view: { select, avoid: vi.fn(), dispose: vi.fn() }, access: { data: access, mount, view: null, door: 0 } });
    const frameAll = (a.explorer as { frameAll: ReturnType<typeof vi.fn> }).frameAll;
    const before = { origin: a.s.origin, destination: a.s.destination, route: a.s.route };
    expect(platesVisible(a)).toBe(true);
    a.showAtlasDoor(a.atlas, 0);
    a.showAtlasDoor(a.atlas, 1);
    // Close up, the directory's plates step aside.
    expect(platesVisible(a)).toBe(false);
    expect(mount.mock.calls.map((c) => (c as unknown[])[2])).toEqual([0, 1]);
    expect(made[0]!.dispose).toHaveBeenCalledTimes(1);
    // The door alone is framed with its own selected close-up (the same object the overlay supplied).
    const doorCall = frameAll.mock.lastCall as unknown[];
    expect(doorCall[0]).toEqual(made[1]!.box);
    expect(doorCall[1]).toBe(made[1]!.closeUp);
    expect(doorCall[1]).not.toBe(made[0]!.closeUp);
    a.closeAtlasAccess(g);
    expect(platesVisible(a)).toBe(true);
    expect(made[1]!.dispose).toHaveBeenCalledTimes(1);
    expect((a.atlas as { access: unknown }).access).toBeNull();
    expect(select).toHaveBeenLastCalledWith(store.id, "3F");
    // The kept floor returns to the ordinary one-argument framing: no door close-up carried over.
    expect(frameAll).toHaveBeenLastCalledWith(floorBox);
    expect((frameAll.mock.lastCall as unknown[]).length).toBe(1);
    expect({ origin: a.s.origin, destination: a.s.destination, route: a.s.route }).toEqual(before);
  });

  it("frames the full approach with the ordinary overview, not the door close-up", () => {
    const a = app();
    const g = openAtlas(a, { storeId: store.id, level: "3F" });
    const made: Overlay[] = [];
    const mount = vi.fn((_scene: unknown, _data: unknown, door: number) => { const o = overlay(door); made.push(o); return o; });
    const approach = [[0, 0, 0], [0, 0, -12]];
    Object.assign(a.atlas as object, { view: { select: vi.fn(() => ({ isEmpty: () => false })), avoid: vi.fn(), dispose: vi.fn() }, access: { data: { ...access, approach }, mount, view: null, door: 0, full: false } });
    const frameAll = (a.explorer as { frameAll: ReturnType<typeof vi.fn> }).frameAll;
    const before = { origin: a.s.origin, destination: a.s.destination, route: a.s.route };
    a.showAtlasDoor(a.atlas, 0, true);
    const call = frameAll.mock.lastCall as unknown[];
    expect(call[1]).toBeUndefined();
    expect(call[1]).not.toBe(made[0]!.closeUp);
    // The full approach keeps the plates visible; the near door hides them again.
    expect(platesVisible(a)).toBe(true);
    // The whole approach joins the framed box.
    expect((call[0] as THREE.Box3).containsPoint(new THREE.Vector3(0, 0, -12))).toBe(true);
    // Back to the door alone: the close-up applies again.
    a.showAtlasDoor(a.atlas, 0);
    expect((frameAll.mock.lastCall as unknown[])[1]).toBe(made[1]!.closeUp);
    expect(platesVisible(a)).toBe(false);
    a.closeAtlasAccess(g);
    expect(platesVisible(a)).toBe(true);
    expect({ origin: a.s.origin, destination: a.s.destination, route: a.s.route }).toEqual(before);
  });

  it("a failing mount or frame disposes the new overlay, shows the retry state and keeps the session and route", () => {
    const a = app();
    openAtlas(a, { storeId: store.id, level: "3F" });
    const setAccess = vi.fn();
    (a.atlas as { panel: unknown }).panel = { setAccess, setLang: vi.fn(), selection: null };
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    onTestFinished(() => { warn.mockRestore(); });
    const bad = overlay();
    bad.dispose.mockImplementation(() => { throw new Error("dispose"); });
    const mount = vi.fn().mockImplementationOnce(() => { throw new Error("mount"); }).mockImplementationOnce(() => bad);
    const session = { data: access, mount, view: null as unknown, door: 0 };
    Object.assign(a.atlas as object, { access: session });
    const before = { origin: a.s.origin, destination: a.s.destination, route: a.s.route };
    a.showAtlasDoor(a.atlas, 0);
    expect(setAccess).toHaveBeenLastCalledWith("error");
    expect(session.view).toBeNull();
    (a.explorer as { frameAll: ReturnType<typeof vi.fn> }).frameAll.mockImplementationOnce(() => { throw new Error("frame"); });
    a.showAtlasDoor(a.atlas, 0);
    expect(bad.dispose).toHaveBeenCalledTimes(1);
    expect(session.view).toBeNull();
    expect(setAccess).toHaveBeenCalledTimes(2);
    expect((a.atlas as { access: unknown }).access).toBe(session);
    expect({ origin: a.s.origin, destination: a.s.destination, route: a.s.route }).toEqual(before);
  });

  it("closing the directory disposes the door overlay and closes the interior; a later open starts clean", () => {
    const a = app();
    openAtlas(a, { storeId: store.id, level: "1F" });
    const view = overlay();
    const interior = { close: vi.fn() };
    Object.assign(a.atlas as object, { access: { data: access, mount: vi.fn(), view, door: 0 }, interior });
    (a.explorer as { scene: THREE.Scene }).scene.getObjectByName("store-atlas")!.visible = false;
    a.closeAtlas({ focus: false, reframe: false });
    expect(platesVisible(a)).toBe(true);
    expect(view.dispose).toHaveBeenCalledTimes(1);
    expect(interior.close).toHaveBeenCalledTimes(1);
    expect(a.atlas).toBeNull();
    const g = openAtlas(a, { storeId: store.id, level: "1F" });
    expect((a.atlas as { access?: unknown }).access ?? null).toBeNull();
    // A stale generation does nothing.
    a.closeAtlasAccess(g - 1);
    expect(a.atlas).not.toBeNull();
  });
});

// The official gate handoff (2026-12-15 JST): the store id is resolved here through storeGateAccess on the live
// bundle; the shipped seibu-ikebukuro association names the real JR South Gate. The atlas store is a fixture.
describe("store atlas gate handoff", () => {
  const southGate = poi("jr-south-gate");
  const seibu: AtlasStore = { id: "seibu-ikebukuro", poiId: "fixture-seibu", name: { ja: "西武池袋本店", en: "Seibu Ikebukuro" }, floors: [], exitPoiId: null };
  const parco: AtlasStore = { ...seibu, id: "ikebukuro-parco", name: { ja: "パルコ", en: "PARCO" } };
  const card = (a: Harness) => a.ui.sheet.querySelector(".card.route .atlas-handoff")?.textContent ?? null;
  const openStores = (a: Harness, storeId: string) => openAtlas(a, { storeId, level: "1F" }, [seibu, parco, store]);

  it("keeps the selected official Tobu gate all the way to the route card, and never substitutes another", () => {
    const tobu: AtlasStore = { ...seibu, id: "tobu-ikebukuro", name: { ja: "東武百貨店", en: "Tobu" } };
    const a = app();
    a.s.origin = { kind: "poi", poi: exitB! };
    const g = openAtlas(a, { storeId: tobu.id, level: "15F" }, [tobu]);
    const ids = a.atlasGateOptions(g, tobu.id).map((hit) => hit.poiId);
    expect(ids).toEqual(["jr-central-gate-2", "jr-central-gate-1", "jr-north-gate", "jr-south-gate"]);
    expect(a.atlasGateOptions(g - 1, tobu.id)).toEqual([]);
    a.routeToAtlasGate(g, tobu.id, "tobu-central-gate-2");
    expect(a.atlas).not.toBeNull();
    expect(a.s.destination).toBeNull();
    a.routeToAtlasGate(g, tobu.id, "jr-north-gate");
    expect(a.s.destination?.id).toBe("jr-north-gate");
    expect(card(a)).toBe("東武百貨店 15F · 改札まで（店舗内は案内なし）");
    a.s.lang = "en";
    a.refreshAll(true);
    expect(a.ui.toAtlas.textContent).toContain("Tobu 15F");
  });

  it("routes from the visitor's own origin to the real gate, says gate only, and closes the directory", () => {
    const a = app();
    a.s.origin = { kind: "poi", poi: exitB! };
    const g = openStores(a, seibu.id);
    expect(a.atlasGate(g, seibu.id)?.name.ja).toBe("JR 南改札");
    a.routeToAtlasGate(g, seibu.id);
    expect(a.atlas).toBeNull();
    expect(a.s.origin).toEqual({ kind: "poi", poi: exitB! });
    expect(a.s.destination?.id).toBe(southGate.id);
    expect(southGate.category).toBe("ticket_gate");
    expect(a.ui.toAtlas.textContent).toBe("西武池袋本店 1F · 改札まで（店舗内は案内なし）");
    expect(card(a)).toBe("西武池袋本店 1F · 改札まで（店舗内は案内なし）");
    expect(card(a)).not.toContain("出口");
    a.s.lang = "en";
    a.refreshAll(true);
    expect(a.ui.toAtlas.textContent).toBe("Seibu Ikebukuro 1F · To gate only (no in-store directions)");
  });

  it("asks for an origin when there is none, it is the gate itself or the untouched sample", () => {
    for (const seed of ["none", "gate", "sample"] as const) {
      const a = app();
      const toast = vi.spyOn(a, "toast");
      a.root.append(a.ui.fromInput);
      if (seed === "gate") a.s.origin = { kind: "node", nodeId: southGate.connectorNodeIds[0]!, label: "here" };
      if (seed === "sample") { const s: Origin = { kind: "poi", poi: exitA! }; a.setOrigin(s); a.coldOpenSampleOrigin = s; }
      a.routeToAtlasGate(openStores(a, seibu.id), seibu.id);
      expect(a.s.origin).toBeNull();
      expect(a.s.destination?.id).toBe(southGate.id);
      expect(a.s.route).toBeNull();
      expect(document.activeElement).toBe(a.ui.fromInput);
      expect(toast).toHaveBeenCalledWith(expect.stringContaining("JR 南改札"), 6000);
      a.root.remove();
    }
  });

  it("does nothing for a stale generation, another selected store, a store without an association or a gate that fails validation", () => {
    const a = app();
    a.s.origin = { kind: "poi", poi: exitB! };
    let g = openStores(a, seibu.id);
    a.routeToAtlasGate(g - 1, seibu.id);
    expect(a.atlasGate(g - 1, seibu.id)).toBeNull();
    g = openStores(a, store.id);
    a.routeToAtlasGate(g, seibu.id);
    g = openStores(a, parco.id);
    expect(a.atlasGate(g, parco.id)).toBeNull();
    a.routeToAtlasGate(g, parco.id);
    expect(a.s.destination).toBeNull();
    expect(a.atlas).not.toBeNull();

    // The live bundle no longer carries a valid gate: nothing is resolved or routed.
    const broken = structuredClone(bundle);
    broken.pois.find((p) => p.id === southGate.id)!.category = "exit";
    a.s.loaded = { key: "ikebukuro", bundle: broken } as Harness["s"]["loaded"];
    g = openStores(a, seibu.id);
    expect(a.atlasGate(g, seibu.id)).toBeNull();
    a.routeToAtlasGate(g, seibu.id);
    expect(a.s.destination).toBeNull();
    expect(a.ui.toAtlas.hidden).toBe(true);
  });

  it("keeps the exit handoff wording for a mapped exit", () => {
    const a = app();
    a.s.origin = { kind: "poi", poi: gate };
    a.routeToAtlasExit(openAtlas(a, { storeId: store.id, level: "14F" }), exitA!.id);
    expect(card(a)).toBe("テスト百貨店 14F · 駅の出口まで");
    expect(card(a)).not.toContain("改札まで");
  });
});

// Arrival at the official gate (2026-12-16 JST): the arrival card keeps the store (and floor) as context, says the guide
// ends at the gate and adds the operator's own onward directions as text, only on the handed-off route to that gate.
describe("store atlas gate arrival card", () => {
  const southGate = poi("jr-south-gate");
  const seibu: AtlasStore = { id: "seibu-ikebukuro", poiId: "fixture-seibu", name: { ja: "西武池袋本店", en: "Seibu Ikebukuro" }, floors: [], exitPoiId: null };
  const esola: AtlasStore = { ...seibu, id: "esola-ikebukuro", name: { ja: "エソラ池袋", en: "Esola Ikebukuro" } };
  const official = (storeId: string) => storeGateAccess("ikebukuro", bundle, storeId)!.advice;
  const notes = (a: Harness) => [...a.ui.hud.querySelectorAll(".atlas-gate-arrival, .atlas-gate-advice")].map((n) => n.textContent);
  const line = (a: Harness) => a.ui.hud.querySelector(".guide-card-line")?.textContent ?? "";

  /** Guide mode on the computed route, as the explorer reports it; the guide itself is the test's to drive. */
  function guide(a: Harness) {
    vi.spyOn(window, "requestAnimationFrame").mockReturnValue(0);
    Object.assign(a.explorer as object, { guideTier: "run", guidePaused: false, setArrivalBeacon: vi.fn(), setRouteQuiet: vi.fn(), currentMode: "guide" });
    a.renderHud();
  }
  const arrive = (a: Harness) => a.onGuideProgress({ s: 1e4, stepIndex: 0, done: true });
  const handOff = (a: Harness, storeId: string, level: string | null) => {
    a.s.origin = { kind: "poi", poi: exitB! };
    a.routeToAtlasGate(openAtlas(a, { storeId, level }, [seibu, esola, store]), storeId);
  };

  it("shows nothing before arrival or while paused, then gate-only arrival with the store floor and official directions in ja and en", () => {
    const a = app();
    handOff(a, seibu.id, "1F");
    // Nothing starts walking on the handoff itself: the planner only shows the route.
    expect((a.explorer as { currentMode: string }).currentMode).toBe("overview");
    expect(a.s.destination?.id).toBe(southGate.id);
    guide(a);
    expect(notes(a)).toEqual([]);
    (a.explorer as { guidePaused: boolean }).guidePaused = true;
    a.renderHud();
    expect(notes(a)).toEqual([]);
    (a.explorer as { guidePaused: boolean }).guidePaused = false;

    arrive(a);
    expect(line(a)).toContain("JR 南改札");
    expect(line(a)).not.toContain("西武");
    expect(notes(a)).toEqual(["西武池袋本店 1F · 案内はこの改札まで（店舗内は案内なし）", `店舗公式の案内：${official(seibu.id).ja}`]);
    // Pausing at arrival changes nothing about it.
    (a.explorer as { guidePaused: boolean }).guidePaused = true;
    a.renderHud();
    expect(notes(a)).toHaveLength(2);

    // The language button: planner refresh, then the HUD.
    a.s.lang = "en";
    a.refreshAll(true);
    a.renderHud();
    expect(notes(a)).toEqual(["Seibu Ikebukuro 1F · The guide ends at this gate (no in-store directions)", `Store's official directions: ${official(seibu.id).en}`]);
    a.s.lang = "ja";
    a.refreshAll(true);
    a.renderHud();
    expect(notes(a)[0]).toBe("西武池袋本店 1F · 案内はこの改札まで（店舗内は案内なし）");
  });

  it("supports a handoff with no floor picked and keeps the operator's written distance as text only", () => {
    const a = app();
    handOff(a, esola.id, null);
    expect(a.s.destination?.id).toBe(southGate.id);
    expect(a.ui.toAtlas.textContent).toBe("エソラ池袋 · 改札まで（店舗内は案内なし）");
    guide(a);
    arrive(a);
    expect(notes(a)).toEqual(["エソラ池袋 · 案内はこの改札まで（店舗内は案内なし）", `店舗公式の案内：${official(esola.id).ja}`]);
    expect(notes(a)[1]).toContain("約70m");
    expect(line(a)).not.toContain("70");
  });

  it("never shows on a route to the same gate that did not come from the handoff, nor after swap or reverse", () => {
    const plain = app();
    plain.s.origin = { kind: "poi", poi: exitB! };
    plain.setDestination(southGate);
    guide(plain);
    arrive(plain);
    expect(line(plain)).toContain("JR 南改札");
    expect(notes(plain)).toEqual([]);

    for (const action of ["swap", "reverseRoute"] as const) {
      const a = app();
      handOff(a, seibu.id, "1F");
      a[action]();
      a.swap();
      expect(a.s.destination?.id).toBe(southGate.id);
      guide(a);
      arrive(a);
      expect(notes(a)).toEqual([]);
    }
  });

  it("drops the note once the station, the gate or the base bundle no longer checks out", () => {
    // A different loaded station object (a reload or station switch) leaves the old handoff stale.
    const stale = app();
    handOff(stale, seibu.id, "1F");
    guide(stale);
    arrive(stale);
    expect(notes(stale)).toHaveLength(2);
    stale.s.loaded = { ...stale.s.loaded! };
    stale.renderHud();
    expect(notes(stale)).toEqual([]);

    // The live gate fails the official rule after the handoff.
    const own = structuredClone(bundle);
    const a = app();
    a.s.loaded = { key: "ikebukuro", bundle: own };
    a.s.router = createRouter(own);
    a.s.origin = { kind: "poi", poi: own.pois.find((p) => p.id === exitB!.id)! };
    a.routeToAtlasGate(openAtlas(a, { storeId: seibu.id, level: "1F" }, [seibu]), seibu.id);
    guide(a);
    arrive(a);
    expect(notes(a)).toHaveLength(2);
    own.pois.find((p) => p.id === southGate.id)!.paid = true;
    a.renderHud();
    expect(notes(a)).toEqual([]);
    a.refreshAll();
    expect(a.ui.toAtlas.hidden).toBe(true);

    // The public base bundle decides, not a preview expansion layered over it; and the routed gate must be that same
    // public gate on the same connector node.
    const cloneWith = (mutate: (x: StationBundle) => void) => { const x = structuredClone(bundle); mutate(x); return x; };
    for (const [live, base] of [
      [bundle, cloneWith((x) => { x.pois.find((p) => p.id === southGate.id)!.category = "exit"; })],
      [bundle, cloneWith((x) => { x.station.synthetic = true; })],
      [cloneWith((x) => { x.pois.find((p) => p.id === southGate.id)!.connectorNodeIds = ["g_jr_c2"]; }), bundle],
      [cloneWith((x) => { x.pois.push(structuredClone(x.pois.find((p) => p.id === southGate.id)!)); }), bundle],
    ] as const) {
      const b = app();
      b.s.loaded = { key: "ikebukuro", bundle: live, baseBundle: base };
      b.s.origin = { kind: "poi", poi: exitB! };
      const g = openAtlas(b, { storeId: seibu.id, level: "1F" }, [seibu]);
      expect(b.atlasGate(g, seibu.id)).toBeNull();
      b.routeToAtlasGate(g, seibu.id);
      expect(b.s.destination).toBeNull();
    }
  });

  it("does not carry over an origin the live bundle no longer has", () => {
    const a = app();
    const toast = vi.spyOn(a, "toast");
    a.root.append(a.ui.fromInput);
    a.s.origin = { kind: "poi", poi: structuredClone(exitB!) };
    a.routeToAtlasGate(openAtlas(a, { storeId: seibu.id, level: null }, [seibu]), seibu.id);
    expect(a.s.origin).toBeNull();
    expect(a.s.destination?.id).toBe(southGate.id);
    expect(toast).toHaveBeenCalledWith(expect.stringContaining("JR 南改札"), 6000);
    a.root.remove();
  });

  it("groups the two notes in one panel and names the official gate in English on the arrival line", () => {
    const a = app();
    handOff(a, seibu.id, "1F");
    guide(a);
    arrive(a);
    const panels = a.ui.hud.querySelectorAll(".atlas-gate-notes");
    expect(panels).toHaveLength(1);
    expect(panels[0]!.querySelectorAll(".atlas-gate-arrival, .atlas-gate-advice")).toHaveLength(2);
    expect(line(a)).toContain("JR 南改札");
    a.s.lang = "en";
    a.refreshAll(true);
    a.renderHud();
    const name = storeGateAccess("ikebukuro", bundle, seibu.id)!.name.en;
    expect(name).toBe("JR South Gate");
    expect(line(a)).toContain(name);
    expect(line(a)).not.toContain("南改札");
    expect(a.ui.hud.querySelector(".guide-more")?.textContent).toBe("…");
    // A route to the same gate that is not the handoff keeps the station's own label.
    const plain = app();
    plain.s.lang = "en";
    plain.s.origin = { kind: "poi", poi: exitB! };
    plain.setDestination(southGate);
    guide(plain);
    arrive(plain);
    expect(plain.ui.hud.querySelector(".atlas-gate-notes")).toBeNull();
  });

  it("retires only its own origin prompt once an origin is picked, and leaves other messages alone", () => {
    const shown = (a: Harness) => (a.ui as unknown as { toast: HTMLElement }).toast;
    const a = app();
    a.root.append(a.ui.fromInput);
    // No origin: handOff() would set one, so open the directory session directly.
    a.routeToAtlasGate(openAtlas(a, { storeId: seibu.id, level: null }, [seibu, esola, store]), seibu.id);
    expect(shown(a).classList.contains("show")).toBe(true);
    a.setOrigin({ kind: "poi", poi: exitB! });
    expect(shown(a).classList.contains("show")).toBe(false);

    // Another message replaced the prompt: picking an origin leaves it up.
    const b = app();
    b.root.append(b.ui.fromInput);
    b.routeToAtlasGate(openAtlas(b, { storeId: seibu.id, level: null }, [seibu, esola, store]), seibu.id);
    b.toast("other message", 6000);
    b.setOrigin({ kind: "poi", poi: exitB! });
    expect(shown(b).classList.contains("show")).toBe(true);
    expect(shown(b).textContent).toBe("other message");
  });

  it("keeps the exit handoff working with no floor picked", () => {
    const a = app();
    a.s.origin = { kind: "poi", poi: gate };
    a.routeToAtlasExit(openAtlas(a, { storeId: store.id, level: null }), exitA!.id);
    expect(a.ui.toAtlas.textContent).toBe("テスト百貨店 · 駅の出口まで");
  });
});
