// @vitest-environment jsdom
// Station level panel in the shell (2026-12-16 JST): opened only from its overview entry, derived from the loaded
// real bundle of both public stations, framed through the explorer, labelled with only the shown level's POIs, and
// dropped cleanly by every flow that moves on.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as THREE from "three";
import { readFileSync } from "node:fs";
import { URL as NodeURL } from "node:url";
import { parseStationFiles, type Edge, type Floor, type Node as GraphNode, type Poi, type StationBundle } from "@gteki/schema";
import { createRouter, floorDisplayName, nodeDisplayZ } from "@gteki/navigation";
import { createSearchIndex } from "@gteki/search";
import type { StationLevel } from "../explorer/stationLevels.ts";
import type { LevelRouteHint } from "./stationLevelPanel.ts";
import { levelSectionY } from "../explorer/stationSection.ts";

/** Per-test overrides of the level module; null runs the real derivation and overlay. */
const hooks = vi.hoisted(() => ({
  levels: null as null | ((...args: unknown[]) => unknown),
  mount: null as null | ((...args: unknown[]) => unknown),
}));
vi.mock("../explorer/stationLevels.ts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../explorer/stationLevels.ts")>();
  return {
    ...actual,
    stationLevels: vi.fn((...args: Parameters<typeof actual.stationLevels>) =>
      (hooks.levels ?? (actual.stationLevels as (...a: unknown[]) => unknown))(...args)),
    mountStationLevel: vi.fn((...args: Parameters<typeof actual.mountStationLevel>) =>
      (hooks.mount ?? (actual.mountStationLevel as (...a: unknown[]) => unknown))(...args)),
  };
});
const levelInk = vi.hoisted(() => ({ route: vi.fn(), mount: vi.fn() }));
vi.mock("../explorer/levelRoute.ts", () => ({ levelRoute: (...args: unknown[]) => levelInk.route(...args) }));
vi.mock("../explorer/levelInk.ts", () => ({ mountLevelInk: (...args: unknown[]) => levelInk.mount(...args) }));
vi.mock("../explorer/explorer.ts", () => ({ Explorer: class {} }));
vi.mock("../registry.ts", () => ({ listStations: vi.fn(), PRIVATE_BUILD: false, StationLoadError: class extends Error {} }));
import { App } from "./app.ts";
import { mountStationLevel as mockedMount, stationLevels as mockedLevels } from "../explorer/stationLevels.ts";

const real = await vi.importActual<typeof import("../explorer/stationLevels.ts")>("../explorer/stationLevels.ts");

type Origin = { kind: "poi"; poi: Poi } | { kind: "node"; nodeId: string; label: string };
type ExplorerMock = {
  scene: THREE.Scene;
  frameAll: ReturnType<typeof vi.fn>;
  focusPoints: ReturnType<typeof vi.fn>;
  setMinimap: ReturnType<typeof vi.fn>;
  walkFrom: ReturnType<typeof vi.fn>;
  clearRoute: ReturnType<typeof vi.fn>;
  showRoute: ReturnType<typeof vi.fn>;
  showPois: ReturnType<typeof vi.fn>;
  setPanel: ReturnType<typeof vi.fn>;
  setLevelSection: ReturnType<typeof vi.fn>;
  setLevelRouteHidden: ReturnType<typeof vi.fn>;
  currentMode: "overview" | "walk" | "guide";
};
type Harness = {
  s: {
    lang: "ja" | "en"; loaded: { key: string; bundle: StationBundle; baseBundle?: StationBundle } | null; router: unknown; origin: Origin | null; destination: Poi | null; route: { ok: boolean } | null;
    profile: { stepFree: boolean; unpaidOnly: boolean; strictHours: boolean }; destinationTenant: unknown; atlasHandoff: unknown; search: unknown;
    entry: { key: string; label: string; synthetic: boolean; load(): Promise<unknown>; loadDirectory(): Promise<StationBundle> } | null;
  };
  coldOpenSampleOrigin: Origin | null;
  coldOpenSampleDestination: Poi | null;
  ui: { levelsEntry: HTMLButtonElement; atlasEntry: HTMLButtonElement; panelEntry: HTMLButtonElement; panel: HTMLElement; sheet: HTMLElement; langBtn: HTMLButtonElement; fromInput: HTMLInputElement; toInput: HTMLInputElement; toResults: HTMLElement; toast: HTMLElement; minimap: unknown; live: { announce: ReturnType<typeof vi.fn> } };
  renderResults: (which: "from" | "to") => void;
  root: HTMLElement;
  stationReady: boolean;
  panelFold: { open(focus?: boolean): void };
  explorer: ExplorerMock;
  levels: unknown;
  layout: () => void;
  onMode: (mode: "overview" | "walk" | "guide") => void;
  openAtlas: (opener: HTMLElement) => void;
  closeAtlas: (opts?: { focus?: boolean; reframe?: boolean }) => void;
  setOrigin: (o: Origin) => void;
  setDestination: (p: Poi, tenant?: unknown, auto?: boolean) => void;
  toast: (text: string, ms?: number) => void;
};

const read = (station: string, file: string) =>
  JSON.parse(readFileSync(new NodeURL(`../../../../stations/${station}/gteki/${file}.json`, import.meta.url), "utf8"));
function bundleOf(station: string): StationBundle {
  const parsed = parseStationFiles(read(station, "station"), read(station, "graph"), read(station, "pois"));
  if (!parsed.ok || !parsed.bundle) throw new Error(JSON.stringify(parsed.issues));
  return parsed.bundle;
}
const STATIONS = [
  { key: "shinjuku", bundle: bundleOf("shinjuku") },
  { key: "ikebukuro", bundle: bundleOf("ikebukuro") },
];
const shinjuku = STATIONS[0]!;

const minimapEl = document.createElement("div");

function app(station = shinjuku): Harness {
  const root = document.createElement("div");
  document.body.append(root);
  const a = new App(root) as unknown as Harness;
  a.s.lang = "ja";
  a.layout();
  a.s.loaded = { key: station.key, bundle: station.bundle };
  a.s.router = createRouter(station.bundle);
  a.stationReady = true;
  a.explorer = {
    scene: new THREE.Scene(),
    frameAll: vi.fn(), setMinimap: vi.fn(), walkFrom: vi.fn(), clearRoute: vi.fn(), showRoute: vi.fn(),
    refitOverview: vi.fn(), focusPoints: vi.fn(), showPois: vi.fn(), setPanel: vi.fn(), setLevelSection: vi.fn(), setLevelRouteHidden: vi.fn(), stopGuide: vi.fn(),
    setArrivalBeacon: vi.fn(), setRouteQuiet: vi.fn(), setOpeningShot: vi.fn(),
    connectorRoutePaths: () => null, navmeshRoutePaths: () => null, currentMode: "overview",
  } as unknown as ExplorerMock;
  a.ui.minimap = { el: minimapEl, setRoute: vi.fn(), setLang: vi.fn(), syncVisibility: vi.fn() };
  a.ui.live = { announce: vi.fn() };
  for (const name of ["renderIdentity", "renderCredit", "renderBanner", "renderSpawnChips", "renderProfile", "syncPanelMascot", "updateUrl", "renderCategoryFilter", "renderHud", "renderStationSelect"])
    vi.spyOn(a as unknown as Record<string, () => void>, name).mockImplementation(() => {});
  return a;
}

const rail = (a: Harness) => a.root.querySelector<HTMLElement>(".station-levels");
const floorButtons = (a: Harness) => [...rail(a)!.querySelectorAll<HTMLButtonElement>(".levels-btn")];
const allFloors = (a: Harness) => rail(a)!.querySelector<HTMLButtonElement>(".levels-all")!;
const pressed = (a: Harness) => [allFloors(a), ...floorButtons(a)]
  .filter((b) => b.getAttribute("aria-pressed") === "true").map((b) => b.dataset.level ?? "all");
const countObjects = (scene: THREE.Scene) => { let n = 0; scene.traverse(() => { n++; }); return n; };
/** The bundle the explorer last drew POI labels from. */
const labelled = (a: Harness) => a.explorer.showPois.mock.lastCall?.[0] as StationBundle | undefined;
/** The connector lists of a bundle's POIs, to prove nothing rewrote the routing data. */
const connectors = (b: StationBundle) => JSON.stringify(b.pois.map((p) => [p.id, p.connectorNodeIds]));
/**
 * Every label drawn for `level` stands on it: its first connector is a node on one of the level's floors, and any
 * POI other than an exit or ticket gate filed on a floor is filed on one of them (no B3 toilet on B7, no street
 * exit on B1). Ids are the bundle's own.
 */
function expectLabelsOn(bundle: StationBundle, shown: StationBundle, level: StationLevel): void {
  const members = new Set(level.id.split("+"));
  const nodes = new Map(bundle.nodes.map((n) => [n.id, n]));
  const ids = new Set(bundle.pois.map((p) => p.id));
  for (const poi of shown.pois) {
    expect(ids.has(poi.id)).toBe(true);
    expect(members.has(nodes.get(poi.connectorNodeIds[0]!)!.floorId)).toBe(true);
    if (poi.category !== "exit" && poi.category !== "ticket_gate" && poi.floorId !== null) expect(members.has(poi.floorId)).toBe(true);
  }
}
const meanHeight = (l: StationLevel) => l.points.reduce((sum, p) => sum + p.y, 0) / l.points.length;
/** The place select's order: gates, then platforms, exits, lifts and toilets; nothing else (no door, shop…) is a place. */
const PLACE_ORDER: Record<string, number> = { ticket_gate: 0, platform: 1, exit: 2, elevator: 3, toilet: 4 };
/** The places `level` labels (its own POI copies, none placed only by an approximate point), in the select's order. */
const placesOn = (bundle: StationBundle, level: StationLevel) =>
  real.stationLevelPois(bundle, level).filter((p) => p.category in PLACE_ORDER && !p.approximatePosition)
    .sort((x, y) => PLACE_ORDER[x.category]! - PLACE_ORDER[y.category]!);
/** The select's group headings per category, in both languages. */
const PLACE_HEADING: Record<"ja" | "en", Record<string, string>> = {
  ja: { ticket_gate: "改札", platform: "ホーム", exit: "出口", elevator: "エレベーター", toilet: "トイレ（位置の目安）" },
  en: { ticket_gate: "Gates", platform: "Platforms", exit: "Exits", elevator: "Lifts", toilet: "Toilets (reference area only)" },
};
const placeSelect = (a: Harness) => rail(a)!.querySelector<HTMLSelectElement>(".levels-place")!;
const choosePlace = (a: Harness, value: string) => {
  placeSelect(a).value = value;
  placeSelect(a).dispatchEvent(new Event("change", { bubbles: true }));
};
/** The POI ids the explorer last drew as selected (kept through declutter). */
const selectedLabels = (a: Harness) => (a.explorer.showPois.mock.lastCall?.[2] ?? []) as string[];

/** The only categories a level place may hand to the planner (never a lift or a toilet). */
const ENDPOINT_CATEGORIES = new Set(["ticket_gate", "exit", "platform"]);
/**
 * The gates, exits and platforms `level` shows whole: its entry is the bundle's own POI (not a copy trimmed to this
 * level's connectors) and every connector is a node on one of the level's floors.
 */
function endpointsOn(bundle: StationBundle, level: StationLevel): Poi[] {
  const members = level.id.split("+");
  const nodes = new Map(bundle.nodes.map((n) => [n.id, n]));
  return placesOn(bundle, level).filter((p) => ENDPOINT_CATEGORIES.has(p.category) && bundle.pois.includes(p)
    && p.connectorNodeIds.every((id) => members.includes(nodes.get(id)!.floorId)));
}
/** Every level's endpoints, each with the level it is on. */
const allEndpoints = (bundle: StationBundle) =>
  real.stationLevels(bundle, "ja").flatMap((level) => endpointsOn(bundle, level).map((poi) => ({ level, poi })));
/** The same place for the planner: the same POI, or a shared connector node. */
const samePlace = (x: Poi, y: Poi) => x.id === y.id || x.connectorNodeIds.some((id) => y.connectorNodeIds.includes(id));
const endpointPair = (a: Harness) => rail(a)!.querySelector<HTMLElement>(".levels-endpoints")!;
const fromHere = (a: Harness) => rail(a)!.querySelector<HTMLButtonElement>(".levels-from")!;
const toHere = (a: Harness) => rail(a)!.querySelector<HTMLButtonElement>(".levels-to")!;
/** Show `level` (nothing happens when it is already shown) and zoom to `poiId` on it. */
const zoomTo = (a: Harness, level: StationLevel, poiId: string) => {
  floorButtons(a).find((b) => b.dataset.level === level.id)!.click();
  choosePlace(a, poiId);
};

const PREVIEW_FLOOR = "floor:test-preview-layer";
const PREVIEW_POI = "poi:ticket_gate:test-preview-only";
const PREVIEW_JA = "プレビュー改札";
const PREVIEW_EN = "Preview gate";
const previewNames = () => [{ lang: "ja", text: PREVIEW_JA }, { lang: "en", text: PREVIEW_EN }] as Poi["names"];

/**
 * A `?next=1`-shaped load (registry: `baseBundle` the parsed original, `bundle` the preview expansion) of a real
 * station, built the way the preview rail builders expand it: an extra floor with an authored trace that looks
 * verified (`verification: "verified"`, a preview `geometryEvidence.method`), a preview-only gate on it, and one real
 * gate of `target` overwritten in place (same id, preview name, connector moved onto the preview floor). Sanity:
 * the expansion on its own does derive a preview level holding both gates.
 */
function previewLoad(base: StationBundle) {
  const target = real.stationLevels(base, "ja").find((l) => placesOn(base, l).some((p) => p.category === "ticket_gate"))!;
  const gate = placesOn(base, target).find((p) => p.category === "ticket_gate")!;
  const original = base.pois.find((p) => p.id === gate.id)!;
  const nodes = new Map(base.nodes.map((n) => [n.id, n]));
  const candidates = base.edges.filter((e) => e.verification === "verified" && !e.closed && e.mode !== "gate" && e.mode !== "elevator"
    && e.crossesFareBoundary === false && typeof e.paid === "boolean" && (e.geometry?.length ?? 0) >= 2
    && e.attributes?.sceneGap !== true && e.attributes?.displayHeightApprox !== true
    && nodes.has(e.from) && nodes.get(e.from)!.floorId === nodes.get(e.to)?.floorId);
  // The gate's own trace first: its nodes are known public.
  const touches = (e: Edge) => e.from === gate.connectorNodeIds[0] || e.to === gate.connectorNodeIds[0];
  for (const trace of [...candidates.filter(touches), ...candidates.filter((e) => !touches(e))].slice(0, 20)) {
    const from = nodes.get(trace.from)!, to = nodes.get(trace.to)!;
    const floor = base.floors.find((f) => f.id === from.floorId)!;
    const previewFloor: Floor = { ...floor, id: PREVIEW_FLOOR, renderElevationM: floor.renderElevationM + 200 };
    const a: GraphNode = { ...from, id: "node:test-preview-a", floorId: PREVIEW_FLOOR };
    const b: GraphNode = { ...to, id: "node:test-preview-b", floorId: PREVIEW_FLOOR };
    const edge: Edge = {
      ...trace, id: "edge:test-preview", from: a.id, to: b.id, verification: "verified",
      geometryEvidence: trace.geometryEvidence
        ? ({ ...trace.geometryEvidence, method: "Shinjuku rail preview (representative)" } as Edge["geometryEvidence"])
        : trace.geometryEvidence,
    };
    const overwritten: Poi = { ...original, names: previewNames(), connectorNodeIds: [a.id] };
    const extra: Poi = { ...original, id: PREVIEW_POI, names: previewNames(), floorId: PREVIEW_FLOOR, connectorNodeIds: [b.id] };
    const expanded: StationBundle = {
      ...base,
      floors: [...base.floors, previewFloor],
      nodes: [...base.nodes, a, b],
      edges: [...base.edges, edge],
      pois: [...base.pois.map((p) => (p.id === original.id ? overwritten : p)), extra],
    };
    const previewLevel = real.stationLevels(expanded, "ja").find((l) => l.id.split("+").includes(PREVIEW_FLOOR));
    if (!previewLevel) continue;
    const onPreview = real.stationLevelPois(expanded, previewLevel).map((p) => p.id);
    if (onPreview.includes(PREVIEW_POI) && onPreview.includes(original.id)) return { expanded, target, gate, original };
  }
  throw new Error("no public trace to copy into a preview layer");
}

async function openRail(a: Harness): Promise<HTMLElement> {
  a.ui.levelsEntry.click();
  await vi.waitFor(() => expect(rail(a)).not.toBeNull());
  return rail(a)!;
}

async function settle(): Promise<void> {
  await vi.dynamicImportSettled();
  await new Promise((resolve) => setTimeout(resolve, 0));
}

beforeEach(() => {
  vi.stubGlobal("matchMedia", () => ({ matches: false, media: "", addEventListener() {}, removeEventListener() {} }));
  localStorage.clear();
  hooks.levels = null;
  hooks.mount = null;
  levelInk.route.mockReset();
  levelInk.mount.mockReset();
  // The default for tests that draw a route without caring about its ink: an empty level (no runs, no landings).
  levelInk.route.mockReturnValue({ runs: [], landings: [] });
  vi.mocked(mockedLevels).mockClear();
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); document.body.replaceChildren(); });

describe("explicit route on a shown level", () => {
  type Hintable = { panel: { setRouteHint?: ReturnType<typeof vi.fn> } };
  const landings = [{ at: new THREE.Vector3(), mode: "stairs", direction: "up", travel: "leave" }];
  const withRoute = (a: Harness, sample = false) => {
    const h = a as unknown as { s: Record<string, unknown>; coldOpenSampleOrigin: Origin | null };
    const origin: Origin = { kind: "node", nodeId: "n:test", label: "test" };
    h.s.route = { ok: true, steps: [{ id: "step" }] };
    h.s.polyline = [{ x: 0, y: 0, z: 0 }];
    h.s.origin = origin;
    h.s.destination = shinjuku.bundle.pois[0]!;
    if (sample) h.coldOpenSampleOrigin = origin;
  };
  const target = (station = shinjuku) => real.stationLevels(station.bundle, "ja").find((l) => l.points.length > 0)!;
  const hintOf = async (a: Harness) => {
    await openRail(a);
    const panel = (a.levels as Hintable).panel;
    panel.setRouteHint = vi.fn();
    return panel.setRouteHint;
  };

  it("draws only the explicit route's ink, hides the all-level route and drops both with the level", async () => {
    const a = app();
    withRoute(a);
    const dispose = vi.fn();
    levelInk.route.mockReturnValue({ runs: [[new THREE.Vector3(), new THREE.Vector3(1, 0, 0)]], landings });
    levelInk.mount.mockReturnValue({ dispose });
    const hint = await hintOf(a);
    const level = target();
    floorButtons(a).find((b) => b.dataset.level === level.id)!.click();
    await vi.waitFor(() => expect(hint).toHaveBeenLastCalledWith({ visible: true, landings }));
    expect(levelInk.route).toHaveBeenCalledWith(shinjuku.bundle, expect.objectContaining({ id: level.id }), [{ id: "step" }], [{ x: 0, y: 0, z: 0 }]);
    expect(levelInk.mount).toHaveBeenCalledWith(a.explorer.scene, expect.anything(), false);
    expect(a.explorer.setLevelRouteHidden).toHaveBeenLastCalledWith(true);
    allFloors(a).click();
    expect(dispose).toHaveBeenCalledTimes(1);
    expect(a.explorer.setLevelRouteHidden).toHaveBeenLastCalledWith(false);
    expect(hint).toHaveBeenLastCalledWith(null);
  });

  it("redraws an explicit route in the selected place without reframing on language change", async () => {
    const a = app();
    const poi = (id: string) => shinjuku.bundle.pois.find(p => p.id === id)!;
    a.setOrigin({ kind: "poi", poi: poi("poi:gate:1") });
    a.setDestination(poi("poi:platform:oedo"));
    expect(a.s.route?.ok).toBe(true);
    levelInk.route.mockReturnValue({ runs: [], landings });
    const dispose = vi.fn();
    levelInk.mount.mockReturnValue({ dispose });
    await openRail(a);
    const place = "poi:gate:1";
    const level = real.stationLevels(shinjuku.bundle, "ja").find(l => placesOn(shinjuku.bundle, l).some(p => p.id === place))!;
    floorButtons(a).find(b => b.dataset.level === level.id)!.click();
    await vi.waitFor(() => expect(levelInk.mount).toHaveBeenCalledTimes(1));
    choosePlace(a, place);
    await vi.waitFor(() => expect(levelInk.mount).toHaveBeenCalledTimes(2));
    a.explorer.focusPoints.mockClear();
    a.ui.langBtn.click();
    await vi.waitFor(() => expect(levelInk.mount).toHaveBeenCalledTimes(3));
    expect(placeSelect(a).value).toBe(place);
    expect(dispose).toHaveBeenCalledTimes(2);
    expect(levelInk.mount).toHaveBeenLastCalledWith(a.explorer.scene, expect.anything(), true);
    expect(a.explorer.focusPoints).not.toHaveBeenCalled();
    expect(a.explorer.setLevelRouteHidden).toHaveBeenLastCalledWith(true);
  });

  it("hides the full route but draws no ink for the cold-open sample or without a route", async () => {
    const a = app();
    withRoute(a, true);
    const hint = await hintOf(a);
    floorButtons(a).find((b) => b.dataset.level === target().id)!.click();
    await settle();
    expect(a.explorer.setLevelRouteHidden).toHaveBeenLastCalledWith(true);
    expect(levelInk.route).not.toHaveBeenCalled();
    expect(levelInk.mount).not.toHaveBeenCalled();
    expect(hint).toHaveBeenLastCalledWith(null);
  });

  it("reports an explicit route with nothing on this level as not visible, with no strokes", async () => {
    const a = app();
    withRoute(a);
    levelInk.route.mockReturnValue({ runs: [], landings: [] });
    const hint = await hintOf(a);
    floorButtons(a).find((b) => b.dataset.level === target().id)!.click();
    await vi.waitFor(() => expect(hint).toHaveBeenLastCalledWith({ visible: false, landings: [] }));
    expect(levelInk.mount).not.toHaveBeenCalled();
  });

  it("draws a landing-only level (no run, e.g. a street level over an exit whose last edge goes to B1) and reports it visible", async () => {
    const a = app();
    withRoute(a);
    const dispose = vi.fn();
    const data = { runs: [], landings: [{ at: new THREE.Vector3(), mode: "stairs", direction: "down" as const, travel: "leave" as const }] };
    levelInk.route.mockReturnValue(data);
    levelInk.mount.mockReturnValue({ dispose });
    const hint = await hintOf(a);
    floorButtons(a).find((b) => b.dataset.level === target().id)!.click();
    await vi.waitFor(() => expect(hint).toHaveBeenLastCalledWith({ visible: true, landings: data.landings } satisfies LevelRouteHint));
    expect(levelInk.mount).toHaveBeenCalledTimes(1);
    expect(levelInk.mount).toHaveBeenCalledWith(a.explorer.scene, data, false);
    // The dot goes with the level like any other ink, and the panel's hint is cleared.
    allFloors(a).click();
    expect(dispose).toHaveBeenCalledTimes(1);
    expect(hint).toHaveBeenLastCalledWith(null);
  });
});

describe("station levels in the shell", () => {
  it("never opens on its own: the overview shows only the entry, a toggle labelled 階層 / Levels", () => {
    const a = app();
    a.onMode("overview");
    expect(rail(a)).toBeNull();
    expect(mockedLevels).not.toHaveBeenCalled();
    const entry = a.ui.levelsEntry;
    expect(entry.isConnected).toBe(true);
    expect(entry.type).toBe("button");
    expect(entry.getAttribute("aria-expanded")).toBe("false");
    expect(entry.textContent).toBe("階層");
    // Its own control, not the store floor directory's.
    expect(entry).not.toBe(a.ui.atlasEntry);
    expect(entry.classList.contains("store-atlas-open")).toBe(false);
  });

  it.each(STATIONS)("$key: lists the real levels highest first, frames a chosen level and returns to All floors", async (station) => {
    const a = app(station);
    // An open planner: the level view folds it like the store directory, and it stays folded throughout.
    a.panelFold.open();
    expect(a.root.dataset.panel).toBe("open");
    const before = connectors(station.bundle);
    const router = a.s.router;
    const baseline = countObjects(a.explorer.scene);
    const panel = await openRail(a);
    expect(a.root.dataset.panel).toBe("folded");
    const levels = real.stationLevels(station.bundle, "ja");
    expect(levels.length).toBeGreaterThan(0);
    expect(a.ui.levelsEntry.getAttribute("aria-expanded")).toBe("true");
    expect(a.ui.levelsEntry.getAttribute("aria-controls")).toBe(panel.id);
    expect(a.ui.levelsEntry.hasAttribute("aria-busy")).toBe(false);
    // The panel is the overview's occluder while open, through the planner's free-area fit.
    expect(a.explorer.setPanel).toHaveBeenLastCalledWith(panel);
    expect(a.explorer.setMinimap).not.toHaveBeenCalled();
    // Opening draws no labels of its own: All floors keeps every label.
    expect(a.explorer.showPois).not.toHaveBeenCalled();
    expect(floorButtons(a).map((b) => b.textContent)).toEqual(levels.map((l) => l.label));
    // Labels are the station's own floor names (floorDisplayName; an operator note only where two share a name),
    // highest level first.
    for (const l of levels) {
      const ids = l.id.split("+");
      const names = ids.map(id => floorDisplayName(station.bundle.floors.find(f => f.id === id)!, "ja"));
      const name = [...new Set(names)].join("・");
      expect(l.label === name || l.label.startsWith(`${name}（`), l.id).toBe(true);
    }
    const heights = levels.filter((l) => l.points.length > 0).map(meanHeight);
    for (let i = 1; i < heights.length; i++) expect(heights[i]!).toBeLessThanOrEqual(heights[i - 1]!);
    expect(pressed(a)).toEqual(["all"]);
    expect(a.explorer.frameAll).not.toHaveBeenCalled();

    const target = levels.find((l) => l.points.length > 0)!;
    floorButtons(a).find((b) => b.dataset.level === target.id)!.click();
    expect(pressed(a)).toEqual([target.id]);
    const box = a.explorer.frameAll.mock.lastCall?.[0] as THREE.Box3;
    expect(box).toBeInstanceOf(THREE.Box3);
    expect(box.isEmpty()).toBe(false);
    for (const p of target.points) expect(box.containsPoint(p)).toBe(true);
    expect(a.explorer.frameAll.mock.lastCall?.[1]).toEqual({ levelPoints: target.points });
    expect(countObjects(a.explorer.scene)).toBeGreaterThan(baseline);
    // The key: counts for the exit ring, gate square and vertical tick; a line swatch only for a passage kind drawn.
    const keys = () => [...panel.querySelectorAll(".levels-key")].map((k) => k.classList[1]);
    expect([...panel.querySelectorAll(".levels-key-count")].map((d) => Number(d.textContent))).toEqual([target.exits, target.gates, target.vertical]);
    expect(keys()).toEqual([...(target.hasUnpaid ? ["levels-key-unpaid"] : []), ...(target.hasPaid ? ["levels-key-paid"] : []), "levels-key-exits", "levels-key-gates", "levels-key-vertical"]);
    expect(a.ui.live.announce).toHaveBeenLastCalledWith(`${target.label}を表示中`);
    expect(a.root.dataset.panel).toBe("folded");
    // Only the level's own labels are drawn, with the bundle's ids; the bundle itself is left alone.
    expect(a.explorer.showPois).toHaveBeenCalledTimes(1);
    const shown = labelled(a)!;
    expect(shown).not.toBe(station.bundle);
    expect(shown.pois.map((p) => p.id)).toEqual(real.stationLevelPois(station.bundle, target).map((p) => p.id));
    expect(shown.pois.length).toBeLessThan(station.bundle.pois.length);
    expectLabelsOn(station.bundle, shown, target);
    // Every level, not just the first: no label from another storey (the B7 / B3 and street / B1 leaks).
    for (const level of levels) {
      floorButtons(a).find((b) => b.dataset.level === level.id)!.click();
      expect(labelled(a)).not.toBe(station.bundle);
      expectLabelsOn(station.bundle, labelled(a)!, level);
    }
    expect(a.root.dataset.panel).toBe("folded");

    allFloors(a).click();
    expect(pressed(a)).toEqual(["all"]);
    expect(a.explorer.frameAll).toHaveBeenLastCalledWith();
    expect(countObjects(a.explorer.scene)).toBe(baseline);
    expect(labelled(a)).toBe(station.bundle);
    expect(panel.querySelector(".levels-legend")!.hasAttribute("hidden")).toBe(true);

    // Close: the panel goes, the planner is the occluder again (still folded) and every label returns; nothing
    // moved the avatar or rewrote the routing data.
    floorButtons(a).find((b) => b.dataset.level === target.id)!.click();
    expect(labelled(a)).not.toBe(station.bundle);
    rail(a)!.querySelector<HTMLButtonElement>(".levels-close")!.click();
    expect(rail(a)).toBeNull();
    expect(countObjects(a.explorer.scene)).toBe(baseline);
    expect(a.explorer.setPanel).toHaveBeenLastCalledWith(a.ui.panel);
    expect(a.explorer.frameAll).toHaveBeenLastCalledWith();
    expect(labelled(a)).toBe(station.bundle);
    expect(a.ui.levelsEntry.getAttribute("aria-expanded")).toBe("false");
    expect(a.explorer.walkFrom).not.toHaveBeenCalled();
    expect(a.root.dataset.panel).toBe("folded");
    expect(a.s.loaded!.bundle).toBe(station.bundle);
    expect(a.s.router).toBe(router);
    expect(connectors(station.bundle)).toBe(before);
  });

  it.each(STATIONS)("$key: the place select zooms to a level's own gates, platforms, exits, lifts and toilets, and only views", async (station) => {
    const a = app(station);
    const before = connectors(station.bundle);
    const router = a.s.router;
    const ends = { origin: a.s.origin, destination: a.s.destination, route: a.s.route };
    const panel = await openRail(a);
    const select = placeSelect(a);
    expect(select.hidden).toBe(true);
    const levels = real.stationLevels(station.bundle, "ja");
    // The level with the most gates (Ikebukuro's B1 with its JR and Tobu gates).
    const target = [...levels].sort((x, y) => y.gates - x.gates)[0]!;
    const expected = placesOn(station.bundle, target);
    expect(target.gates).toBeGreaterThan(0);
    floorButtons(a).find((b) => b.dataset.level === target.id)!.click();
    const levelBox = a.explorer.frameAll.mock.lastCall?.[0] as THREE.Box3;
    const shown = labelled(a)!;
    expect(select.hidden).toBe(false);
    expect(select.options[0]!.value).toBe("");
    expect(select.options[0]!.textContent).toMatch(/^改札.*を拡大$/);
    const options = [...select.options].slice(1);
    // Verified only: exactly the level's labelled gates/platforms/exits/lifts/toilets, each once, in order; the legend agrees.
    expect(options.map((o) => o.value)).toEqual(expected.map((p) => p.id));
    expect(new Set(options.map((o) => o.value)).size).toBe(options.length);
    const category = (id: string) => station.bundle.pois.find((p) => p.id === id)!.category;
    // One group per kind present, in order, each under its own truthful heading.
    const groups = [...select.querySelectorAll("optgroup")];
    expect(groups.map((g) => g.label)).toEqual([...new Set(expected.map((p) => p.category))].map((c) => PLACE_HEADING.ja[c]));
    for (const g of groups) for (const o of g.querySelectorAll("option")) expect(g.label).toBe(PLACE_HEADING.ja[category(o.value)]);
    expect(options.filter((o) => category(o.value) === "ticket_gate").length).toBe(target.gates);
    expect(options.filter((o) => category(o.value) === "exit").length).toBe(target.exits);
    // Search-only gates and exits (no connector) are never promoted to places.
    const untied = station.bundle.pois.filter((p) => p.category in PLACE_ORDER && p.connectorNodeIds.length === 0);
    expect(untied.length).toBeGreaterThan(0);
    for (const p of untied) expect(options.map((o) => o.value)).not.toContain(p.id);
    // Each place is named as its label on the map.
    const label = a.explorer.showPois.mock.lastCall![1] as (p: Poi) => string;
    for (const o of options) expect(o.textContent).toBe(label(shown.pois.find((p) => p.id === o.value)!));

    // Zoom to a gate: about 22 m around its first connector on this level, its label drawn as selected.
    const pick = options.find((o) => category(o.value) === "ticket_gate")!;
    choosePlace(a, pick.value);
    const node = station.bundle.nodes.find((n) => n.id === shown.pois.find((p) => p.id === pick.value)!.connectorNodeIds[0])!;
    expect(target.id.split("+")).toContain(node.floorId);
    const box = a.explorer.frameAll.mock.lastCall?.[0] as THREE.Box3;
    expect(box).toBeInstanceOf(THREE.Box3);
    const size = box.getSize(new THREE.Vector3());
    for (const m of [size.x, size.z]) { expect(m).toBeGreaterThanOrEqual(18); expect(m).toBeLessThanOrEqual(26); }
    const center = box.getCenter(new THREE.Vector3());
    expect(center.x).toBeCloseTo(node.position.x);
    expect(center.z).toBeCloseTo(-node.position.y);
    expect(selectedLabels(a)).toContain(pick.value);
    expect(labelled(a)!.pois.map((p) => p.id)).toEqual(shown.pois.map((p) => p.id));
    expect(a.ui.live.announce).toHaveBeenLastCalledWith(`${pick.textContent}を表示中`);
    // A view only: no endpoint, route, avatar, router or graph change, and the rail stays.
    expect(a.s.origin).toBe(ends.origin);
    expect(a.s.destination).toBe(ends.destination);
    expect(a.s.route).toBe(ends.route);
    expect(a.explorer.walkFrom).not.toHaveBeenCalled();
    expect(a.explorer.showRoute).not.toHaveBeenCalled();
    expect(a.explorer.clearRoute).not.toHaveBeenCalled();
    expect(a.s.router).toBe(router);
    expect(a.s.loaded!.bundle).toBe(station.bundle);
    expect(connectors(station.bundle)).toBe(before);
    expect(rail(a)).toBe(panel);
    expect(pressed(a)).toEqual([target.id]);

    // The reset option frames the whole level again (the same frame) and the label is no longer held.
    choosePlace(a, "");
    expect(a.explorer.frameAll.mock.lastCall?.[0]).toEqual(levelBox);
    expect(selectedLabels(a)).not.toContain(pick.value);
    expect(a.ui.live.announce).toHaveBeenLastCalledWith(`${target.label}を表示中`);

    // Another level, All floors and closing each drop the place.
    const other = levels.find((l) => l.id !== target.id)!;
    choosePlace(a, pick.value);
    floorButtons(a).find((b) => b.dataset.level === other.id)!.click();
    expect(placeSelect(a).value).toBe("");
    expect(selectedLabels(a)).not.toContain(pick.value);
    floorButtons(a).find((b) => b.dataset.level === target.id)!.click();
    expect(placeSelect(a).value).toBe("");
    choosePlace(a, pick.value);
    allFloors(a).click();
    expect(placeSelect(a).hidden).toBe(true);
    expect(selectedLabels(a)).not.toContain(pick.value);
    floorButtons(a).find((b) => b.dataset.level === target.id)!.click();
    choosePlace(a, pick.value);
    rail(a)!.querySelector<HTMLButtonElement>(".levels-close")!.click();
    expect(labelled(a)).toBe(station.bundle);
    expect(selectedLabels(a)).not.toContain(pick.value);
    expect(a.explorer.walkFrom).not.toHaveBeenCalled();
    expect(a.s.destination).toBe(ends.destination);
  });

  it("a place survives a language switch, and a drawn route drops it with the level", async () => {
    const a = app();
    await openRail(a);
    const levels = real.stationLevels(shinjuku.bundle, "ja");
    const target = levels.find((l) => placesOn(shinjuku.bundle, l).length > 0)!;
    floorButtons(a).find((b) => b.dataset.level === target.id)!.click();
    const place = placesOn(shinjuku.bundle, target)[0]!.id;
    choosePlace(a, place);
    const frames = a.explorer.frameAll.mock.calls.length;
    a.ui.langBtn.click();
    expect(placeSelect(a).value).toBe(place);
    expect(placeSelect(a).options[0]!.textContent).toMatch(/^Zoom to an? /);
    // The group headings switch language too, still one per kind present.
    expect([...placeSelect(a).querySelectorAll("optgroup")].map((g) => g.label))
      .toEqual([...new Set(placesOn(shinjuku.bundle, target).map((p) => p.category))].map((c) => PLACE_HEADING.en[c]));
    expect(selectedLabels(a)).toContain(place);
    const label = a.explorer.showPois.mock.lastCall![1] as (p: Poi) => string;
    expect(placeSelect(a).selectedOptions[0]!.textContent).toBe(label(labelled(a)!.pois.find((p) => p.id === place)!));
    // The camera stays on the place.
    expect(a.explorer.frameAll.mock.calls.length).toBe(frames);

    const pick = (id: string) => shinjuku.bundle.pois.find((p) => p.id === id)!;
    a.setOrigin({ kind: "poi", poi: pick("poi:exit:1") });
    a.setDestination(pick("poi:platform:oedo"));
    expect(a.s.route?.ok).toBe(true);
    expect(pressed(a)).toEqual(["all"]);
    expect(placeSelect(a).hidden).toBe(true);
    expect(labelled(a)).toBe(shinjuku.bundle);
    expect(selectedLabels(a).sort()).toEqual(["poi:exit:1", "poi:platform:oedo"]);
    expect(a.s.destination).toBe(pick("poi:platform:oedo"));
  });

  it("a real public lift on several levels zooms on each level's own connector at its own height; toilets are reference areas", async () => {
    // Public lifts the real data lists as a place on more than one level, across both stations.
    const shared = STATIONS.flatMap((station) => {
      const on = new Map<string, StationLevel[]>();
      for (const level of real.stationLevels(station.bundle, "ja")) {
        for (const p of placesOn(station.bundle, level)) if (p.category === "elevator") on.set(p.id, [...(on.get(p.id) ?? []), level]);
      }
      return [...on].filter(([, levels]) => levels.length > 1).map(([id, levels]) => ({ station, id, levels }));
    });
    expect(shared.length).toBeGreaterThan(0);
    const { station, id, levels } = shared[0]!;
    const a = app(station);
    const router = a.s.router;
    const before = connectors(station.bundle);
    await openRail(a);
    const category = (poiId: string) => station.bundle.pois.find((p) => p.id === poiId)!.category;
    const heights: number[] = [];
    for (const level of levels) {
      floorButtons(a).find((b) => b.dataset.level === level.id)!.click();
      const select = placeSelect(a);
      const options = [...select.options].slice(1);
      expect(options.map((o) => o.value)).toEqual(placesOn(station.bundle, level).map((p) => p.id));
      // The lift sits after every gate, platform and exit, under its own heading, named as its map label.
      const lift = options.find((o) => o.value === id)!;
      expect((lift.parentElement as HTMLOptGroupElement).label).toBe("エレベーター");
      const at = options.indexOf(lift);
      for (const o of options.slice(at)) expect(["elevator", "toilet"]).toContain(category(o.value));
      const label = a.explorer.showPois.mock.lastCall![1] as (p: Poi) => string;
      expect(lift.textContent).toBe(label(labelled(a)!.pois.find((p) => p.id === id)!));
      // Many kinds still make one short prompt.
      const kinds = new Set(options.map((o) => category(o.value)));
      if (kinds.size > 3) expect(select.options[0]!.textContent).toMatch(/^[^・]+・[^・]+などを拡大$/);

      choosePlace(a, id);
      // This level's own first connector: on one of its floors, never the lift's stop on another storey.
      const copy = real.stationLevelPois(station.bundle, level).find((p) => p.id === id)!;
      const node = station.bundle.nodes.find((n) => n.id === copy.connectorNodeIds[0])!;
      expect(level.id.split("+")).toContain(node.floorId);
      const box = a.explorer.frameAll.mock.lastCall?.[0] as THREE.Box3;
      const center = box.getCenter(new THREE.Vector3());
      expect(center.x).toBeCloseTo(node.position.x);
      expect(center.z).toBeCloseTo(-node.position.y);
      // Camera height from the real data: the node's display height on its own floor.
      expect(center.y).toBeCloseTo(nodeDisplayZ(node, station.bundle.floors.find((f) => f.id === node.floorId)).z);
      heights.push(center.y);
      expect(selectedLabels(a)).toContain(id);
      expect(a.ui.live.announce).toHaveBeenLastCalledWith(`${lift.textContent}を表示中`);
    }
    // The same lift is framed at a different height on different storeys.
    expect(new Set(heights.map((h) => h.toFixed(1))).size).toBeGreaterThan(1);

    // English: the lift's heading and name switch, the choice and camera stay.
    const frames = a.explorer.frameAll.mock.calls.length;
    a.ui.langBtn.click();
    expect(placeSelect(a).value).toBe(id);
    expect((placeSelect(a).selectedOptions[0]!.parentElement as HTMLOptGroupElement).label).toBe("Lifts");
    const enLabel = a.explorer.showPois.mock.lastCall![1] as (p: Poi) => string;
    expect(placeSelect(a).selectedOptions[0]!.textContent).toBe(enLabel(labelled(a)!.pois.find((p) => p.id === id)!));
    expect(a.explorer.frameAll.mock.calls.length).toBe(frames);

    // Toilets, where a level lists one: a reference area only (no door, entry, guidance or step-free claim).
    const toiletLevel = real.stationLevels(station.bundle, "en").find((l) => placesOn(station.bundle, l).some((p) => p.category === "toilet"));
    if (toiletLevel) {
      floorButtons(a).find((b) => b.dataset.level === toiletLevel.id)!.click();
      const toilet = [...placeSelect(a).options].find((o) => o.value && category(o.value) === "toilet")!;
      const heading = (toilet.parentElement as HTMLOptGroupElement).label;
      expect(heading).toBe("Toilets (reference area only)");
      expect(heading).not.toMatch(/door|entr|step|accessib|route|guid/i);
      choosePlace(a, toilet.value);
      expect(a.ui.live.announce).toHaveBeenLastCalledWith(`Showing the area around ${toilet.textContent} (reference only)`);
      expect(selectedLabels(a)).toContain(toilet.value);
    }
    expect(PLACE_HEADING.ja.toilet).not.toMatch(/入口|出入口|ドア|段差|バリアフリー|案内/);

    // View only throughout.
    expect(a.explorer.walkFrom).not.toHaveBeenCalled();
    expect(a.explorer.showRoute).not.toHaveBeenCalled();
    expect(a.s.origin).toBeNull();
    expect(a.s.destination).toBeNull();
    expect(a.s.route).toBeNull();
    expect(a.s.router).toBe(router);
    expect(a.s.loaded!.bundle).toBe(station.bundle);
    expect(connectors(station.bundle)).toBe(before);
  });

  it("the search entry takes the overview back: the levels close with every label, and the planner opens", async () => {
    const a = app();
    await openRail(a);
    floorButtons(a)[0]!.click();
    expect(labelled(a)).not.toBe(shinjuku.bundle);
    expect(a.root.dataset.panel).toBe("folded");
    a.ui.panelEntry.click();
    expect(rail(a)).toBeNull();
    expect(a.levels).toBeNull();
    expect(a.root.dataset.panel).toBe("open");
    expect(labelled(a)).toBe(shinjuku.bundle);
    expect(a.explorer.setPanel).toHaveBeenLastCalledWith(a.ui.panel);
  });

  it("a zoomed place redraws the highlight at the close-up scale once, keeps it place to place and restores the whole floor", async () => {
    const a = app();
    const mounts: { detail: unknown; disposed: boolean }[] = [];
    hooks.mount = (...args: unknown[]) => {
      const m = (real.mountStationLevel as (...x: unknown[]) => { bounds: THREE.Box3; dispose(): void })(...args);
      const rec = { detail: args[3], disposed: false };
      mounts.push(rec);
      return { bounds: m.bounds, dispose: () => { rec.disposed = true; m.dispose(); } };
    };
    const overlays = () => a.explorer.scene.children.filter((o) => o.userData.gtekiOverlay === "station-level");
    await openRail(a);
    const levels = real.stationLevels(shinjuku.bundle, "ja");
    const target = levels.find((l) => placesOn(shinjuku.bundle, l).length > 1)!;
    const [first, second] = placesOn(shinjuku.bundle, target);
    floorButtons(a).find((b) => b.dataset.level === target.id)!.click();
    const levelBox = (a.explorer.frameAll.mock.lastCall?.[0] as THREE.Box3).clone();
    expect(mounts.map((m) => m.detail)).toEqual([false]);

    // Entering a place: one close-up redraw of the same level, the whole-floor one freed; the frame is the place's.
    choosePlace(a, first!.id);
    expect(mounts.map((m) => m.detail)).toEqual([false, true]);
    expect(mounts.map((m) => m.disposed)).toEqual([true, false]);
    expect(overlays().length).toBe(1);
    expect(overlays()[0]!.name).toBe(`gteki:station-level:${target.id}`);
    const box = a.explorer.frameAll.mock.lastCall?.[0] as THREE.Box3;
    expect(box.getSize(new THREE.Vector3()).x).toBeCloseTo(22);
    expect(selectedLabels(a)).toContain(first!.id);
    // Place to place: no redraw.
    choosePlace(a, second!.id);
    expect(mounts.length).toBe(2);
    expect(selectedLabels(a)).toContain(second!.id);
    // The reset: the same whole-floor map and frame as before the zoom.
    choosePlace(a, "");
    expect(mounts.map((m) => m.detail)).toEqual([false, true, false]);
    expect(mounts.map((m) => m.disposed)).toEqual([true, true, false]);
    expect(overlays().length).toBe(1);
    expect(a.explorer.frameAll.mock.lastCall?.[0]).toEqual(levelBox);
    expect(selectedLabels(a)).not.toContain(second!.id);
    // Another level after a zoom starts whole-floor; a language switch keeps the zoomed place's close-up as it is.
    choosePlace(a, first!.id);
    a.ui.langBtn.click();
    expect(mounts.length).toBe(4);
    expect(selectedLabels(a)).toContain(first!.id);
    const other = levels.find((l) => l.id !== target.id)!;
    floorButtons(a).find((b) => b.dataset.level === other.id)!.click();
    expect(mounts.at(-1)!.detail).toBe(false);
    expect(mounts.filter((m) => !m.disposed).length).toBe(1);
    expect(overlays().length).toBe(1);
    // A view only: no avatar, route or endpoint change.
    expect(a.explorer.walkFrom).not.toHaveBeenCalled();
    expect(a.explorer.showRoute).not.toHaveBeenCalled();
    // The one clear is the language switch's recompute of the (empty) route.
    expect(a.explorer.clearRoute).toHaveBeenCalledTimes(1);
    expect(a.s.origin).toBeNull();
    expect(a.s.destination).toBeNull();
    expect(a.s.route).toBeNull();
  });

  it("a close-up that fails to draw leaves no highlight, held label or leak, and falls back to All floors", async () => {
    const a = app();
    const toast = vi.spyOn(a, "toast").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const baseline = countObjects(a.explorer.scene);
    await openRail(a);
    const target = real.stationLevels(shinjuku.bundle, "ja").find((l) => placesOn(shinjuku.bundle, l).length > 0)!;
    floorButtons(a).find((b) => b.dataset.level === target.id)!.click();
    expect(countObjects(a.explorer.scene)).toBeGreaterThan(baseline);
    hooks.mount = (...args: unknown[]) => {
      if (args[3] === true) throw new Error("no close-up");
      return (real.mountStationLevel as (...x: unknown[]) => unknown)(...args);
    };
    const frames = a.explorer.frameAll.mock.calls.length;
    const place = placesOn(shinjuku.bundle, target)[0]!.id;
    choosePlace(a, place);
    expect(toast).toHaveBeenCalledWith("階層を開けませんでした", 5000);
    expect(countObjects(a.explorer.scene)).toBe(baseline);
    expect(pressed(a)).toEqual(["all"]);
    expect(labelled(a)).toBe(shinjuku.bundle);
    expect(selectedLabels(a)).not.toContain(place);
    expect(a.explorer.frameAll.mock.calls.length).toBe(frames);
    expect(rail(a)).not.toBeNull();
    // The level still opens whole-floor afterwards.
    floorButtons(a).find((b) => b.dataset.level === target.id)!.click();
    expect(pressed(a)).toEqual([target.id]);
    expect(countObjects(a.explorer.scene)).toBeGreaterThan(baseline);
  });

  it("a level whose highlight fails falls back to All floors with every label", async () => {
    const a = app();
    const toast = vi.spyOn(a, "toast").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
    await openRail(a);
    floorButtons(a)[0]!.click();
    expect(labelled(a)).not.toBe(shinjuku.bundle);
    hooks.mount = () => { throw new Error("no overlay"); };
    floorButtons(a)[1]!.click();
    expect(toast).toHaveBeenCalledWith("階層を開けませんでした", 5000);
    expect(pressed(a)).toEqual(["all"]);
    expect(labelled(a)).toBe(shinjuku.bundle);
    expect(rail(a)).not.toBeNull();
  });

  it.each(STATIONS)("$key: the deepest level is drawn in section and the top storey is not; every way out drops the cut", async (station) => {
    const a = app(station);
    const section = a.explorer.setLevelSection;
    const show = (level: StationLevel) => floorButtons(a).find((b) => b.dataset.level === level.id)!.click();
    await openRail(a);
    expect(section).not.toHaveBeenCalled();
    const levels = real.stationLevels(station.bundle, "ja");
    const deep = levels.at(-1)!;
    const cut = levelSectionY(deep, levels);
    expect(cut).not.toBeNull();
    show(deep);
    expect(section).toHaveBeenLastCalledWith(cut);
    // A zoomed place keeps the level's cut through the close-up redraw, and back to the whole level.
    zoomTo(a, deep, placesOn(station.bundle, deep)[0]!.id);
    expect(section).toHaveBeenLastCalledWith(cut);
    choosePlace(a, "");
    expect(section).toHaveBeenLastCalledWith(cut);
    // The top storey has nothing over it, and All floors shows no level.
    show(levels[0]!);
    expect(levelSectionY(levels[0]!, levels)).toBeNull();
    expect(section).toHaveBeenLastCalledWith(null);
    show(deep);
    allFloors(a).click();
    expect(section).toHaveBeenLastCalledWith(null);
    // Closing the rail, walking and the planner's entry each take the cut with the highlight.
    for (const leave of [
      () => rail(a)!.querySelector<HTMLButtonElement>(".levels-close")!.click(),
      () => a.onMode("walk"),
      () => a.ui.panelEntry.click(),
    ]) {
      if (!rail(a)) { a.onMode("overview"); await openRail(a); }
      show(deep);
      expect(section).toHaveBeenLastCalledWith(cut);
      leave();
      expect(a.levels).toBeNull();
      expect(section).toHaveBeenLastCalledWith(null);
    }
    // Every call was a level's own height or null.
    for (const [y] of section.mock.calls) expect(y === null || y === cut).toBe(true);
  });

  it("a level whose highlight fails leaves no cut; a route drawn over a cut level drops it", async () => {
    const a = app();
    const toast = vi.spyOn(a, "toast").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const section = a.explorer.setLevelSection;
    const levels = real.stationLevels(shinjuku.bundle, "ja");
    const [upper, deep] = [levels.at(-2)!, levels.at(-1)!];
    await openRail(a);
    floorButtons(a).find((b) => b.dataset.level === deep.id)!.click();
    expect(section).toHaveBeenLastCalledWith(levelSectionY(deep, levels));
    hooks.mount = () => { throw new Error("no overlay"); };
    floorButtons(a).find((b) => b.dataset.level === upper.id)!.click();
    expect(toast).toHaveBeenCalledWith("階層を開けませんでした", 5000);
    expect(section).toHaveBeenLastCalledWith(null);
    hooks.mount = null;
    floorButtons(a).find((b) => b.dataset.level === deep.id)!.click();
    expect(section.mock.lastCall?.[0]).not.toBeNull();
    const pick = (id: string) => shinjuku.bundle.pois.find((p) => p.id === id)!;
    a.setOrigin({ kind: "poi", poi: pick("poi:exit:1") });
    a.setDestination(pick("poi:platform:oedo"));
    expect(a.explorer.showRoute).toHaveBeenCalled();
    expect(section).toHaveBeenLastCalledWith(null);
  });

  it("a route drawn while a level is shown keeps the rail open on All floors and keeps the route", async () => {
    const a = app();
    const disposed = vi.fn();
    hooks.mount = (...args: unknown[]) => {
      const m = (real.mountStationLevel as (...x: unknown[]) => { bounds: THREE.Box3; dispose(): void })(...args);
      return { bounds: m.bounds, dispose: () => { disposed(); m.dispose(); } };
    };
    await openRail(a);
    const pick = (id: string) => shinjuku.bundle.pois.find((p) => p.id === id)!;
    floorButtons(a)[0]!.click();
    expect(disposed).not.toHaveBeenCalled();
    a.setOrigin({ kind: "poi", poi: pick("poi:exit:1") });
    a.setDestination(pick("poi:platform:oedo"));
    expect(a.s.route?.ok).toBe(true);
    expect(a.explorer.showRoute).toHaveBeenCalled();
    expect(disposed).toHaveBeenCalledTimes(1);
    expect(rail(a)).not.toBeNull();
    expect(pressed(a)).toEqual(["all"]);
    // Every label is back, and the endpoints are the bundle's own POIs, not a level's label copies.
    expect(labelled(a)).toBe(shinjuku.bundle);
    expect(a.s.destination).toBe(pick("poi:platform:oedo"));
    expect(a.s.origin).toEqual({ kind: "poi", poi: pick("poi:exit:1") });

    // Picking a level over the drawn route frames it without touching the route or the endpoints.
    const route = a.s.route;
    const clears = a.explorer.clearRoute.mock.calls.length;
    floorButtons(a)[0]!.click();
    expect(a.s.route).toBe(route);
    expect(a.s.destination?.id).toBe("poi:platform:oedo");
    expect(a.explorer.clearRoute.mock.calls.length).toBe(clears);
    expect(pressed(a)).toEqual([floorButtons(a)[0]!.dataset.level]);
    expect(labelled(a)).not.toBe(shinjuku.bundle);
    expect(a.s.destination).toBe(pick("poi:platform:oedo"));
    expect((a.s.origin as { poi: Poi }).poi).toBe(pick("poi:exit:1"));
  });

  it("relabels in place on a language switch and keeps the shown level and its highlight", async () => {
    const a = app();
    const disposed = vi.fn();
    hooks.mount = (...args: unknown[]) => {
      const m = (real.mountStationLevel as (...x: unknown[]) => { bounds: THREE.Box3; dispose(): void })(...args);
      return { bounds: m.bounds, dispose: () => { disposed(); m.dispose(); } };
    };
    const panel = await openRail(a);
    const target = floorButtons(a).at(-1)!.dataset.level!;
    floorButtons(a).at(-1)!.click();
    const draws = a.explorer.showPois.mock.calls.length;
    a.ui.langBtn.click();
    // One label redraw for the switch, still only the shown level's labels.
    expect(a.explorer.showPois.mock.calls.length).toBe(draws + 1);
    const en = real.stationLevels(shinjuku.bundle, "en").find((l) => l.id === target)!;
    expect(labelled(a)!.pois.map((p) => p.id)).toEqual(real.stationLevelPois(shinjuku.bundle, en).map((p) => p.id));
    expect(a.s.lang).toBe("en");
    expect(rail(a)).toBe(panel);
    expect(floorButtons(a).map((b) => b.textContent)).toEqual(real.stationLevels(shinjuku.bundle, "en").map((l) => l.label));
    expect(pressed(a)).toEqual([target]);
    expect(disposed).not.toHaveBeenCalled();
    expect(panel.querySelector(".levels-title")!.textContent).toBe("Levels");
    expect(a.ui.levelsEntry.textContent).toBe("Levels");
  });

  it.each([
    ["walking", (a: Harness) => a.onMode("walk")],
    ["the guide", (a: Harness) => a.onMode("guide")],
    ["the store directory", (a: Harness) => { a.openAtlas(a.ui.atlasEntry); a.closeAtlas({ focus: false, reframe: false }); }],
  ])("%s ends the layer: highlight disposed, labels and occluder restored, no reframe", async (name, leave) => {
    const a = app();
    const baseline = countObjects(a.explorer.scene);
    await openRail(a);
    floorButtons(a)[0]!.click();
    const frames = a.explorer.frameAll.mock.calls.length;
    leave(a);
    expect(rail(a)).toBeNull();
    expect(a.levels).toBeNull();
    expect(countObjects(a.explorer.scene)).toBe(baseline);
    expect(a.explorer.setPanel).toHaveBeenLastCalledWith(a.ui.panel);
    expect(labelled(a)).toBe(shinjuku.bundle);
    // The directory frames the station itself; walking keeps the walk camera.
    expect(a.explorer.frameAll.mock.calls.length).toBe(frames + (name === "the store directory" ? 1 : 0));
    expect(a.ui.levelsEntry.getAttribute("aria-expanded")).toBe("false");
    expect(a.explorer.walkFrom).not.toHaveBeenCalled();
  });

  it.each([
    ["a second tap on the entry", (a: Harness) => a.ui.levelsEntry.click()],
    ["walking", (a: Harness) => a.onMode("walk")],
    ["another station loading", (a: Harness) => { a.s.loaded = { key: "ikebukuro", bundle: STATIONS[1]!.bundle }; }],
  ])("a load that lands after %s is dropped", async (_name, interrupt) => {
    const a = app();
    a.ui.levelsEntry.click();
    expect(a.ui.levelsEntry.getAttribute("aria-busy")).toBe("true");
    interrupt(a);
    await settle();
    expect(rail(a)).toBeNull();
    expect(mockedLevels).not.toHaveBeenCalled();
    expect(a.explorer.setPanel).not.toHaveBeenCalled();
    expect(a.explorer.showPois).not.toHaveBeenCalled();
    expect(a.explorer.frameAll).not.toHaveBeenCalled();
  });

  it("a failed load says so and leaves nothing open", async () => {
    const a = app();
    const toast = vi.spyOn(a, "toast").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
    hooks.levels = () => { throw new Error("no levels"); };
    a.ui.levelsEntry.click();
    await vi.waitFor(() => expect(toast).toHaveBeenCalledWith("階層を開けませんでした", 5000));
    expect(rail(a)).toBeNull();
    expect(a.levels).toBeNull();
    expect(a.ui.levelsEntry.getAttribute("aria-expanded")).toBe("false");
    expect(a.ui.levelsEntry.hasAttribute("aria-busy")).toBe(false);
  });

  it("a ?next=1 expansion stays out of the levels: base floors, places and labels only; the full overlay returns on close", async () => {
    const base = shinjuku.bundle;
    const { expanded, target, gate, original } = previewLoad(base);
    const a = app();
    // As the registry loads `?next=1`: the router, search and overview run on the expansion; the base rides along.
    a.s.loaded = { key: shinjuku.key, bundle: expanded, baseBundle: base };
    const router = createRouter(expanded);
    a.s.router = router;
    const loaded = a.s.loaded;
    const before = { base: connectors(base), expanded: connectors(expanded) };
    vi.mocked(mockedMount).mockClear();
    await openRail(a);
    expect(mockedLevels).toHaveBeenLastCalledWith(base, "ja");
    const levels = real.stationLevels(base, "ja");
    // The base's levels exactly: no preview floor (its same-named storey would also add operator notes to labels).
    expect(floorButtons(a).map((b) => b.dataset.level)).toEqual(levels.map((l) => l.id));
    expect(floorButtons(a).map((b) => b.textContent)).toEqual(levels.map((l) => l.label));
    for (const b of floorButtons(a)) expect(b.dataset.level!.split("+")).not.toContain(PREVIEW_FLOOR);

    for (const level of levels) {
      floorButtons(a).find((b) => b.dataset.level === level.id)!.click();
      expect(vi.mocked(mockedMount).mock.lastCall?.[1]).toBe(base);
      // The section height is the base level's, against the base storeys only.
      expect(a.explorer.setLevelSection).toHaveBeenLastCalledWith(levelSectionY(level, levels));
      const shown = labelled(a)!;
      expect(shown).not.toBe(expanded);
      expect(shown.nodes).toBe(base.nodes);
      expect(shown.pois.map((p) => p.id)).toEqual(real.stationLevelPois(base, level).map((p) => p.id));
      expect(shown.pois.map((p) => p.id)).not.toContain(PREVIEW_POI);
      const label = a.explorer.showPois.mock.lastCall![1] as (p: Poi) => string;
      for (const p of shown.pois) expect(label(p)).not.toContain(PREVIEW_JA);
      const options = [...placeSelect(a).options].slice(1);
      expect(options.map((o) => o.value)).toEqual(placesOn(base, level).map((p) => p.id));
      expect(options.map((o) => o.value)).not.toContain(PREVIEW_POI);
      for (const o of options) expect(o.textContent).not.toContain(PREVIEW_JA);
    }

    // The overwritten gate stays the real one on its real level: listed, named and located from the base.
    floorButtons(a).find((b) => b.dataset.level === target.id)!.click();
    expect(labelled(a)!.pois.find((p) => p.id === gate.id)!.names).toEqual(original.names);
    choosePlace(a, gate.id);
    const node = base.nodes.find((n) => n.id === gate.connectorNodeIds[0])!;
    const center = (a.explorer.frameAll.mock.lastCall?.[0] as THREE.Box3).getCenter(new THREE.Vector3());
    expect(center.x).toBeCloseTo(node.position.x);
    expect(center.z).toBeCloseTo(-node.position.y);
    expect(selectedLabels(a)).toContain(gate.id);
    expect(placeSelect(a).selectedOptions[0]!.textContent).not.toContain(PREVIEW_JA);

    // Opening, picking levels and zooming to a place are view only: no route was cleared, drawn or walked.
    expect(a.explorer.clearRoute).not.toHaveBeenCalled();
    expect(a.explorer.showRoute).not.toHaveBeenCalled();
    expect(a.explorer.walkFrom).not.toHaveBeenCalled();
    expect(a.s.origin).toBeNull();
    expect(a.s.destination).toBeNull();
    expect(a.s.route).toBeNull();

    // A language switch relabels from the base as well.
    a.ui.langBtn.click();
    // The shell's own language refresh recomputes the (empty) route once: with no endpoints that is exactly one clear
    // of nothing, no route drawn, the minimap route emptied, and the expansion's router and the shown level kept.
    expect(a.explorer.clearRoute).toHaveBeenCalledTimes(1);
    expect(a.explorer.showRoute).not.toHaveBeenCalled();
    expect((a.ui.minimap as { setRoute: ReturnType<typeof vi.fn> }).setRoute).toHaveBeenLastCalledWith(null, null);
    expect(a.s.origin).toBeNull();
    expect(a.s.destination).toBeNull();
    expect(a.s.route).toBeNull();
    expect(a.s.router).toBe(router);
    expect(mockedLevels).toHaveBeenLastCalledWith(base, "en");
    const en = real.stationLevels(base, "en");
    expect(floorButtons(a).map((b) => b.textContent)).toEqual(en.map((l) => l.label));
    expect(placeSelect(a).value).toBe(gate.id);
    // The relabelled places are still the base level's own (lifts and toilets included), with no preview entry.
    expect([...placeSelect(a).options].slice(1).map((o) => o.value)).toEqual(placesOn(base, en.find((l) => l.id === target.id)!).map((p) => p.id));
    expect(labelled(a)!.pois.map((p) => p.id)).toEqual(real.stationLevelPois(base, en.find((l) => l.id === target.id)!).map((p) => p.id));
    for (const o of [...placeSelect(a).options]) expect(o.textContent).not.toContain(PREVIEW_EN);

    // Close: the full (expanded) overlay labels return, preview layer included; nothing was rerouted or rewritten.
    const clearsBeforeClose = a.explorer.clearRoute.mock.calls.length;
    rail(a)!.querySelector<HTMLButtonElement>(".levels-close")!.click();
    expect(rail(a)).toBeNull();
    expect(labelled(a)).toBe(expanded);
    const label = a.explorer.showPois.mock.lastCall![1] as (p: Poi) => string;
    expect(label(expanded.pois.find((p) => p.id === PREVIEW_POI)!)).toBe(PREVIEW_EN);
    expect(a.s.loaded).toBe(loaded);
    expect(a.s.loaded!.bundle).toBe(expanded);
    expect(a.s.loaded!.baseBundle).toBe(base);
    expect(a.s.router).toBe(router);
    expect(connectors(base)).toBe(before.base);
    expect(connectors(expanded)).toBe(before.expanded);
    expect(a.explorer.walkFrom).not.toHaveBeenCalled();
    expect(a.explorer.showRoute).not.toHaveBeenCalled();
    // The close itself clears nothing; the one clear over the whole flow is the language refresh's empty recompute.
    expect(a.explorer.clearRoute).toHaveBeenCalledTimes(clearsBeforeClose);
    expect(a.explorer.clearRoute).toHaveBeenCalledTimes(1);
    expect(a.s.route).toBeNull();
  });

  it("Escape inside the rail closes it and returns focus to the entry", async () => {
    const a = app();
    vi.spyOn(a.ui.levelsEntry, "getClientRects").mockReturnValue({ length: 1 } as unknown as DOMRectList);
    a.ui.levelsEntry.focus();
    const panel = await openRail(a);
    expect(panel.contains(document.activeElement)).toBe(true);
    document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    expect(rail(a)).toBeNull();
    expect(document.activeElement).toBe(a.ui.levelsEntry);
  });
});

describe("ここから / ここまで from a zoomed level place", () => {
  it.each(STATIONS)("$key: only a real gate, exit or platform shown whole offers the pair; a press hands over the bundle's own POI", async (station) => {
    const a = app(station);
    const toast = vi.spyOn(a, "toast").mockImplementation(() => {});
    const router = a.s.router;
    const before = connectors(station.bundle);
    const all = allEndpoints(station.bundle);
    expect(all.length).toBeGreaterThan(0);
    await openRail(a);
    const { level, poi: target } = all[0]!;
    const own = station.bundle.pois.find((p) => p.id === target.id)!;

    // The level alone offers nothing; each place shows the pair exactly when it is an endpoint on this level.
    floorButtons(a).find((b) => b.dataset.level === level.id)!.click();
    expect(endpointPair(a).hidden).toBe(true);
    const ends = new Set(endpointsOn(station.bundle, level).map((p) => p.id));
    for (const o of [...placeSelect(a).options].slice(1)) {
      choosePlace(a, o.value);
      expect(endpointPair(a).hidden).toBe(!ends.has(o.value));
    }
    // A lift or a toilet never offers it.
    const reference = real.stationLevels(station.bundle, "ja").flatMap((l) => placesOn(station.bundle, l)
      .filter((p) => p.category === "elevator" || p.category === "toilet").map((p) => ({ l, p })))[0];
    if (reference) {
      zoomTo(a, reference.l, reference.p.id);
      expect(placeSelect(a).value).toBe(reference.p.id);
      expect(endpointPair(a).hidden).toBe(true);
    }
    // Choosing levels and places is a view only.
    expect(a.s.origin).toBeNull();
    expect(a.s.destination).toBeNull();
    expect(a.s.route).toBeNull();
    expect(toast).not.toHaveBeenCalled();

    // ここまで: the levels close, the planner opens on the bundle's own POI and asks where to start.
    zoomTo(a, level, target.id);
    const label = placeSelect(a).selectedOptions[0]!.textContent!;
    expect(endpointPair(a).getAttribute("aria-label")).toBe(`${label}を経路に使う`);
    expect([fromHere(a).textContent, toHere(a).textContent]).toEqual(["ここから", "ここまで"]);
    toHere(a).click();
    expect(rail(a)).toBeNull();
    expect(a.levels).toBeNull();
    expect(a.ui.levelsEntry.getAttribute("aria-expanded")).toBe("false");
    expect(a.root.dataset.panel).toBe("open");
    expect(a.s.destination).toBe(own);
    expect(a.s.origin).toBeNull();
    expect(a.s.route).toBeNull();
    expect(document.activeElement).toBe(a.ui.fromInput);
    expect(toast).toHaveBeenLastCalledWith(`${label}までの出発地を選んでください`, 6000);
    expect(labelled(a)).toBe(station.bundle);

    // Reopened fresh (All floors, no place, no pair). ここから on the same place: it is not also the destination.
    await openRail(a);
    expect(pressed(a)).toEqual(["all"]);
    expect(endpointPair(a).hidden).toBe(true);
    zoomTo(a, level, target.id);
    fromHere(a).click();
    expect(rail(a)).toBeNull();
    expect(a.s.origin).toEqual({ kind: "poi", poi: own });
    expect((a.s.origin as { poi: Poi }).poi).toBe(own);
    expect(a.s.destination).toBeNull();
    expect(a.s.route).toBeNull();
    expect(document.activeElement).toBe(a.ui.toInput);
    expect(toast).toHaveBeenLastCalledWith(`${label}からの目的地を選んでください`, 6000);

    // Nothing walked or drew a route; the router and the data are the loaded station's own.
    expect(a.explorer.walkFrom).not.toHaveBeenCalled();
    expect(a.explorer.showRoute).not.toHaveBeenCalled();
    expect(a.s.router).toBe(router);
    expect(a.s.loaded!.bundle).toBe(station.bundle);
    expect(connectors(station.bundle)).toBe(before);
  });

  it("keeps the visitor's own other endpoint and route options; drops a duplicate with its brand and store floor", async () => {
    const a = app();
    vi.spyOn(a, "toast").mockImplementation(() => {});
    const pick = (id: string) => shinjuku.bundle.pois.find((p) => p.id === id)!;
    const oedo = pick("poi:platform:oedo");
    const start = allEndpoints(shinjuku.bundle).find((e) => !samePlace(e.poi, oedo))!;
    expect(start).toBeDefined();
    const own = pick(start.poi.id);
    a.s.profile.stepFree = true;
    a.setDestination(oedo);

    // ここから keeps the chosen destination and the step-free option; the planner answers as it does for any pick.
    await openRail(a);
    zoomTo(a, start.level, start.poi.id);
    fromHere(a).click();
    expect(a.s.destination).toBe(oedo);
    expect((a.s.origin as { poi: Poi }).poi).toBe(own);
    expect(a.s.profile).toEqual({ stepFree: true, unpaidOnly: false, strictHours: false });
    expect(a.s.route).not.toBeNull();
    expect(a.explorer.walkFrom).not.toHaveBeenCalled();

    // ここまで on the origin's own place: the origin goes (never a zero-length route).
    await openRail(a);
    zoomTo(a, start.level, start.poi.id);
    toHere(a).click();
    expect(a.s.destination).toBe(own);
    expect(a.s.origin).toBeNull();
    expect(a.s.route).toBeNull();
    expect(document.activeElement).toBe(a.ui.fromInput);

    // A node origin on one of its connectors is the same place too.
    a.setDestination(oedo);
    a.setOrigin({ kind: "node", nodeId: own.connectorNodeIds[0]!, label: "node" });
    await openRail(a);
    zoomTo(a, start.level, start.poi.id);
    toHere(a).click();
    expect(a.s.origin).toBeNull();
    expect(a.s.destination).toBe(own);

    // A destination carrying a brand and a store floor, then ここから on that same place: all three go.
    a.s.destinationTenant = { id: "tenant:stale" };
    a.s.atlasHandoff = { poiId: own.id, store: { ja: "店", en: "Store" }, level: "1F", kind: "exit" };
    await openRail(a);
    zoomTo(a, start.level, start.poi.id);
    fromHere(a).click();
    expect((a.s.origin as { poi: Poi }).poi).toBe(own);
    expect(a.s.destination).toBeNull();
    expect(a.s.destinationTenant).toBeNull();
    expect(a.s.atlasHandoff).toBeNull();
    expect(a.s.profile.stepFree).toBe(true);
    expect(a.explorer.walkFrom).not.toHaveBeenCalled();
  });

  it.each(["to", "from"] as const)("on an untouched cold-open sample, '%s here' never routes from or to a sample point", async (end) => {
    const a = app();
    vi.spyOn(a, "toast").mockImplementation(() => {});
    const pick = (id: string) => shinjuku.bundle.pois.find((p) => p.id === id)!;
    const exit1 = pick("poi:exit:1");
    const oedo = pick("poi:platform:oedo");
    // Seeded as openStation seeds the cold open.
    const sample: Origin = { kind: "poi", poi: exit1 };
    a.setOrigin(sample);
    a.coldOpenSampleOrigin = sample;
    a.setDestination(oedo, null, true);
    a.coldOpenSampleDestination = oedo;
    expect(a.s.route?.ok).toBe(true);
    const target = allEndpoints(shinjuku.bundle).find((e) => !samePlace(e.poi, exit1) && !samePlace(e.poi, oedo))!;
    expect(target).toBeDefined();
    await openRail(a);
    zoomTo(a, target.level, target.poi.id);
    (end === "to" ? toHere(a) : fromHere(a)).click();
    const own = pick(target.poi.id);
    if (end === "to") {
      expect(a.s.destination).toBe(own);
      expect(a.s.origin).toBeNull();
      expect(document.activeElement).toBe(a.ui.fromInput);
    } else {
      expect((a.s.origin as { poi: Poi }).poi).toBe(own);
      expect(a.s.destination).toBeNull();
      expect(document.activeElement).toBe(a.ui.toInput);
    }
    expect(a.s.route).toBeNull();
    expect(a.coldOpenSampleOrigin).toBeNull();
    expect(a.coldOpenSampleDestination).toBeNull();
    expect(a.explorer.walkFrom).not.toHaveBeenCalled();
  });

  it("a sample origin the visitor picked again is theirs: ここまで keeps it", async () => {
    const a = app();
    vi.spyOn(a, "toast").mockImplementation(() => {});
    const pick = (id: string) => shinjuku.bundle.pois.find((p) => p.id === id)!;
    const exit1 = pick("poi:exit:1");
    const sample: Origin = { kind: "poi", poi: exit1 };
    a.setOrigin(sample);
    a.coldOpenSampleOrigin = sample;
    a.setDestination(pick("poi:platform:oedo"), null, true);
    a.coldOpenSampleDestination = a.s.destination;
    // The same POI picked from search is a new origin object, so a deliberate choice.
    const chosen: Origin = { kind: "poi", poi: exit1 };
    a.setOrigin(chosen);
    const target = allEndpoints(shinjuku.bundle).find((e) => !samePlace(e.poi, exit1))!;
    await openRail(a);
    zoomTo(a, target.level, target.poi.id);
    toHere(a).click();
    expect(a.s.origin).toBe(chosen);
    expect(a.s.destination).toBe(pick(target.poi.id));
    expect(a.s.route).not.toBeNull();
    expect(a.explorer.walkFrom).not.toHaveBeenCalled();
  });

  it("a stale pair does nothing: after another level, a close, a reopen or a station switch; a relabel keeps it", async () => {
    const a = app();
    const toast = vi.spyOn(a, "toast").mockImplementation(() => {});
    const { level, poi } = allEndpoints(shinjuku.bundle)[0]!;
    const other = real.stationLevels(shinjuku.bundle, "ja").find((l) => l.id !== level.id)!;
    const untouched = () => {
      expect(a.s.origin).toBeNull();
      expect(a.s.destination).toBeNull();
    };
    await openRail(a);
    zoomTo(a, level, poi.id);
    const oldFrom = fromHere(a);
    const oldTo = toHere(a);
    // A language switch keeps the place and relabels its pair.
    a.ui.langBtn.click();
    expect(placeSelect(a).value).toBe(poi.id);
    expect(endpointPair(a).hidden).toBe(false);
    expect([oldFrom.textContent, oldTo.textContent]).toEqual(["From here", "To here"]);
    expect(endpointPair(a).getAttribute("aria-label")).toBe(`Use ${placeSelect(a).selectedOptions[0]!.textContent} for a route`);
    // Another level: the pair goes, and its buttons do nothing.
    floorButtons(a).find((b) => b.dataset.level === other.id)!.click();
    expect(endpointPair(a).hidden).toBe(true);
    oldTo.click();
    oldFrom.click();
    untouched();
    expect(rail(a)).not.toBeNull();
    // Closed, then reopened on the same place: the first panel's buttons are dead.
    zoomTo(a, level, poi.id);
    rail(a)!.querySelector<HTMLButtonElement>(".levels-close")!.click();
    oldTo.click();
    untouched();
    await openRail(a);
    zoomTo(a, level, poi.id);
    expect(toHere(a)).not.toBe(oldTo);
    oldTo.click();
    untouched();
    expect(rail(a)).not.toBeNull();
    // Another station loaded under an open pair: dropped.
    const live = toHere(a);
    a.s.loaded = { key: "ikebukuro", bundle: STATIONS[1]!.bundle };
    live.click();
    untouched();
    expect(toast).not.toHaveBeenCalled();
    expect(a.explorer.walkFrom).not.toHaveBeenCalled();
  });

  it("a ?next=1 overwrite is refused; an untouched place hands over the loaded expansion's own POI", async () => {
    const base = shinjuku.bundle;
    const { expanded, target, gate } = previewLoad(base);
    const a = app();
    vi.spyOn(a, "toast").mockImplementation(() => {});
    a.s.loaded = { key: shinjuku.key, bundle: expanded, baseBundle: base };
    a.s.router = createRouter(expanded);
    await openRail(a);
    // The overwritten gate is still listed and zoomed as the real one, but its id names a preview connector now.
    zoomTo(a, target, gate.id);
    expect(placeSelect(a).value).toBe(gate.id);
    expect(endpointPair(a).hidden).toBe(true);
    const other = allEndpoints(base).find((e) => e.poi.id !== gate.id)!;
    zoomTo(a, other.level, other.poi.id);
    expect(endpointPair(a).hidden).toBe(false);
    toHere(a).click();
    expect(a.s.destination).toBe(expanded.pois.find((p) => p.id === other.poi.id));
    expect(a.s.loaded!.bundle.pois).toContain(a.s.destination);
    expect(a.s.loaded!.bundle).toBe(expanded);
    expect(a.s.origin).toBeNull();
    expect(a.explorer.walkFrom).not.toHaveBeenCalled();
  });

  it("a gate or exit whose connectors reach another level is ambiguous: no pair on either level", async () => {
    const base = shinjuku.bundle;
    const all = allEndpoints(base);
    const one = all.find((e) => e.poi.category !== "platform")!;
    const elsewhere = all.find((e) => e.level.id !== one.level.id && !samePlace(e.poi, one.poi))!;
    expect(one && elsewhere).toBeTruthy();
    // The real place with one more connector, taken from a real endpoint on another level.
    const spread: Poi = { ...one.poi, connectorNodeIds: [...one.poi.connectorNodeIds, elsewhere.poi.connectorNodeIds[0]!] };
    const bundle: StationBundle = { ...base, pois: base.pois.map((p) => (p.id === one.poi.id ? spread : p)) };
    const a = app({ key: "shinjuku", bundle });
    await openRail(a);
    for (const level of [one.level, elsewhere.level]) {
      zoomTo(a, level, spread.id);
      expect(placeSelect(a).value).toBe(spread.id);
      expect(endpointPair(a).hidden).toBe(true);
    }
    // The real endpoint on the other level still offers it.
    zoomTo(a, elsewhere.level, elsewhere.poi.id);
    expect(endpointPair(a).hidden).toBe(false);
    expect(a.s.origin).toBeNull();
    expect(a.s.destination).toBeNull();
  });
});

describe("the planner after a level handoff (2026-12-16 JST)", () => {
  /** The phone layout: only the shell's own 720 px query matches. */
  const phone = () => vi.stubGlobal("matchMedia", (q: string) =>
    ({ matches: q === "(max-width: 720px)", media: q, addEventListener() {}, removeEventListener() {} }));
  /** The toast text on screen, or null. */
  const toastShown = (a: Harness) => (a.ui.toast.classList.contains("show") ? a.ui.toast.textContent : null);
  /** Two level endpoints, each shown whole on its level, that the planner routes between with the default options. */
  function routedPair() {
    const probe = app();
    const all = allEndpoints(shinjuku.bundle);
    for (const start of all) {
      probe.setOrigin({ kind: "poi", poi: start.poi });
      for (const target of all) {
        if (samePlace(start.poi, target.poi)) continue;
        probe.setDestination(target.poi);
        if (probe.s.route?.ok) { probe.root.remove(); return { start, target }; }
      }
    }
    throw new Error("no routed pair of level endpoints");
  }
  /** ここから on `start` from a freshly opened rail; returns the place's label. */
  async function fromLevel(a: Harness, start: { level: StationLevel; poi: Poi }): Promise<string> {
    await openRail(a);
    zoomTo(a, start.level, start.poi.id);
    const label = placeSelect(a).selectedOptions[0]!.textContent!;
    fromHere(a).click();
    return label;
  }

  it("on a phone: a missing end stays editable, reopening the levels takes the prompt down, and a completed route folds the planner over the open sheet", async () => {
    phone();
    const { start, target } = routedPair();
    const a = app();
    const router = a.s.router;
    const label = await fromLevel(a, start);
    // Incomplete: the planner stays open on the missing field, with the level's own prompt.
    expect(a.s.route).toBeNull();
    expect(a.root.dataset.panel).toBe("open");
    expect(document.activeElement).toBe(a.ui.toInput);
    expect(toastShown(a)).toBe(`${label}からの目的地を選んでください`);

    // Opening the levels again retires that prompt.
    await openRail(a);
    expect(toastShown(a)).toBeNull();
    zoomTo(a, target.level, target.poi.id);
    toHere(a).click();
    expect(a.s.route?.ok).toBe(true);
    expect((a.s.origin as { poi: Poi }).poi).toBe(start.poi);
    expect(a.s.destination).toBe(target.poi);
    expect(toastShown(a)).toBeNull();
    // The planner folds; the real result sheet stays open on the route, and the Search button holds focus.
    expect(a.root.dataset.panel).toBe("folded");
    expect(a.ui.panelEntry.getAttribute("aria-expanded")).toBe("false");
    expect(a.ui.sheet.classList.contains("open")).toBe(true);
    expect(a.ui.sheet.querySelector(".card.route")).not.toBeNull();
    expect(document.activeElement).toBe(a.ui.panelEntry);
    // Nothing walked, no mode change, the options and the router as they were.
    expect(a.explorer.walkFrom).not.toHaveBeenCalled();
    expect(a.explorer.currentMode).toBe("overview");
    expect(a.s.profile).toEqual({ stepFree: false, unpaidOnly: false, strictHours: false });
    expect(a.s.router).toBe(router);

    // The normal Search button reopens the planner with both ends and the route kept.
    a.ui.panelEntry.click();
    expect(a.root.dataset.panel).toBe("open");
    expect(a.ui.panel.contains(document.activeElement)).toBe(true);
    expect(a.ui.fromInput.value).not.toBe("");
    expect(a.ui.toInput.value).not.toBe("");
    expect(a.s.route?.ok).toBe(true);
    expect(a.s.destination).toBe(target.poi);
  });

  /** A short touch landscape wider than 720 px (844 x 390): only the coarse, short-height query matches. */
  const shortTouch = () => vi.stubGlobal("matchMedia", (q: string) =>
    ({ matches: q === "(pointer: coarse) and (max-height: 480px)", media: q, addEventListener() {}, removeEventListener() {} }));

  it("on a short touch landscape: opening the levels folds the planner and dismisses the sheet, keeping the route; a handoff folds over the open sheet", async () => {
    shortTouch();
    const { start, target } = routedPair();
    const a = app();
    a.setOrigin({ kind: "poi", poi: start.poi });
    a.setDestination(target.poi);
    expect(a.s.route?.ok).toBe(true);
    expect(a.ui.sheet.classList.contains("open")).toBe(true);
    await openRail(a);
    expect(a.root.dataset.panel).toBe("folded");
    expect(a.ui.sheet.classList.contains("open")).toBe(false);
    a.ui.langBtn.click();
    expect(a.ui.sheet.classList.contains("open")).toBe(false);
    expect(a.s.route?.ok).toBe(true);
    expect((a.s.origin as { poi: Poi }).poi).toBe(start.poi);
    expect(a.s.destination).toBe(target.poi);
    // A handoff that completes the route from the rail folds the planner and leaves the sheet open, as on a phone.
    a.root.remove();
    const b = app();
    await fromLevel(b, start);
    await openRail(b);
    zoomTo(b, target.level, target.poi.id);
    toHere(b).click();
    expect(b.s.route?.ok).toBe(true);
    expect(b.root.dataset.panel).toBe("folded");
    expect(b.ui.sheet.classList.contains("open")).toBe(true);
    expect(document.activeElement).toBe(b.ui.panelEntry);
  });

  it("on a wide fine pointer (844 x 390 with a mouse) opening the levels keeps the sheet and the desktop planner handoff", async () => {
    const { start, target } = routedPair();
    const a = app();
    a.setOrigin({ kind: "poi", poi: start.poi });
    a.setDestination(target.poi);
    await openRail(a);
    expect(a.ui.sheet.classList.contains("open")).toBe(true);
    expect(a.s.route?.ok).toBe(true);
  });

  it("on a desktop the same handoff keeps the planner open, and the stale prompt is gone", async () => {
    const { start, target } = routedPair();
    const a = app();
    await fromLevel(a, start);
    expect(toastShown(a)).not.toBeNull();
    await openRail(a);
    zoomTo(a, target.level, target.poi.id);
    toHere(a).click();
    expect(a.s.route?.ok).toBe(true);
    expect(toastShown(a)).toBeNull();
    expect(a.root.dataset.panel).toBe("open");
    expect(a.ui.sheet.classList.contains("open")).toBe(true);
    expect(a.explorer.walkFrom).not.toHaveBeenCalled();
  });

  it("a normal search filling the asked-for end takes only the level prompt down; a newer message stays", async () => {
    const { start } = routedPair();
    // As production holds it once a station is loaded (the registry is mocked here): the opened entry, whose key the
    // destination field's on-focus suggestions read recent picks under.
    const entry = {
      key: shinjuku.key, label: shinjuku.key, synthetic: false,
      load: () => Promise.resolve({ key: shinjuku.key, bundle: shinjuku.bundle }),
      loadDirectory: () => Promise.resolve(shinjuku.bundle),
    };
    const a = app();
    a.s.entry = entry;
    a.s.search = createSearchIndex(shinjuku.bundle);
    await fromLevel(a, start);
    expect(toastShown(a)).toMatch(/からの目的地を選んでください$/);
    // A language switch with the end still missing keeps it.
    a.ui.langBtn.click();
    a.ui.langBtn.click();
    expect(toastShown(a)).toMatch(/からの目的地を選んでください$/);
    // The destination picked from the normal search list.
    const oedo = shinjuku.bundle.pois.find((p) => p.id === "poi:platform:oedo")!;
    a.ui.toInput.value = oedo.names.find((n) => n.lang === "ja")!.text;
    a.renderResults("to");
    const rows = [...a.ui.toResults.querySelectorAll<HTMLButtonElement>("button.result[data-poi]")]
      .filter((b) => !b.classList.contains("disabled"));
    const row = rows.find((b) => !samePlace(start.poi, shinjuku.bundle.pois.find((p) => p.id === b.dataset.poi)!))!;
    expect(row).toBeDefined();
    row.click();
    expect(a.s.destination?.id).toBe(row.dataset.poi);
    expect(toastShown(a)).toBeNull();

    // Again, with another message after the prompt: filling the end leaves that message alone.
    const b = app();
    b.s.entry = entry;
    b.s.search = createSearchIndex(shinjuku.bundle);
    await fromLevel(b, start);
    b.toast("別のお知らせ", 5000);
    b.setDestination(oedo);
    expect(toastShown(b)).toBe("別のお知らせ");
  });
});

// ---- Preview-only underground survey (2026-12-17 JST) ------------------------------------------------------------
// A detached, non-routable PLATEAU section: only a `?next=1` rail that holds a `surveySection` loader gets
// the entry; the model loads on its own click and lives in a separate THREE.Scene, never in the station's.

type SurveyModel = ReturnType<typeof surveyModel>;
type SurveyExplorer = ExplorerMock & { previewNext: boolean; setSurveyScene: ReturnType<typeof vi.fn>; renderer: { domElement: HTMLCanvasElement }; camera: THREE.Camera };
type Private = { toggleLevels(survey?: boolean): void; openSurvey(l: unknown): Promise<void>; closeLevels(o?: { focus?: boolean; reframe?: boolean }): void };

/** A tiny fake model: one mesh, TP 10-35 m, and spies for the two calls the shell makes. */
function surveyModel(slice = vi.fn<(lo: number, hi: number) => void>()) {
  const root = new THREE.Group();
  root.add(new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2), new THREE.MeshBasicMaterial()));
  const bounds = new THREE.Box3(new THREE.Vector3(-20, 10, -20), new THREE.Vector3(20, 35, 20));
  return { root, bounds, bandBounds: vi.fn<() => THREE.Box3 | null>(() => bounds), bandOutline: vi.fn<(low: number, high: number) => THREE.Vector3[]>(() => []), slice, dispose: vi.fn() };
}
function deferred<T>() {
  let resolve!: (v: T) => void, reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}
/** The shell on `key`; `loader` is the station scene's `surveySection` (absent for a scene without one). */
function surveyApp({ key = "shinjuku", preview = true, loader }: { key?: string; preview?: boolean; loader?: () => Promise<SurveyModel> } = {}) {
  const station = STATIONS.find((s) => s.key === key)!;
  const a = app(station);
  Object.assign(a.explorer, { previewNext: preview, setSurveyScene: vi.fn(), renderer: { domElement: document.createElement("canvas") }, camera: new THREE.PerspectiveCamera() });
  a.s.loaded = { key, bundle: station.bundle, scene: { buildScene: vi.fn(), ...(loader ? { surveySection: loader } : {}) } } as never;
  return a;
}
const ex = (a: Harness) => a.explorer as SurveyExplorer;
const priv = (a: Harness) => a as unknown as Private;
const entryOf = (a: Harness) => a.root.querySelector<HTMLButtonElement>(".survey-entry");
const tools = (a: Harness) => a.root.querySelector<HTMLElement>(".survey-tools");
const toolButtons = (a: Harness) => [...tools(a)!.querySelectorAll<HTMLButtonElement>("button")];
/** The five elevation tabs; then "fit" and "back to the station map" close the list. */
const tabs = (a: Harness) => toolButtons(a).slice(0, 5);
const tabNamed = (a: Harness, text: string) => tabs(a).find((b) => b.textContent === text)!;
const backBtn = (a: Harness) => toolButtons(a).at(-1)!;
const cutText = (a: Harness) => tools(a)!.querySelector("output")!.value;
/** Scenes handed to the explorer as the survey view (null = detached). */
const surveyScenes = (a: Harness) => ex(a).setSurveyScene.mock.calls.map((c) => c[0] as THREE.Scene | null);
const shown = (a: Harness) => surveyScenes(a).filter((s): s is THREE.Scene => s !== null);
const noSurveyLeft = (a: Harness, model: SurveyModel) => {
  expect(tools(a)).toBeNull();
  expect(model.root.parent).toBeNull();
  expect(surveyScenes(a).at(-1) ?? null).toBeNull();
};
async function mountSurvey(a: Harness) {
  await openRail(a);
  entryOf(a)!.click();
  await vi.waitFor(() => expect(tools(a)).not.toBeNull());
}
const floorLabels = (a: Harness) => floorButtons(a).map((b) => b.textContent);

describe("preview-only underground survey section", () => {
  beforeEach(() => { vi.mocked(mockedMount).mockClear(); });

  it.each([
    ["public Shinjuku (no ?next=1) even though its scene has the loader", { key: "shinjuku", preview: false, withLoader: true }],
    ["public Ikebukuro", { key: "ikebukuro", preview: false, withLoader: true }],
    ["Ikebukuro ?next=1 with no loader", { key: "ikebukuro", preview: true, withLoader: false }],
  ])("%s: no entry, nothing loads, not by the deep link or a direct call either", async (_name, c) => {
    const load = vi.fn(async () => surveyModel());
    const a = surveyApp({ key: c.key, preview: c.preview, ...(c.withLoader ? { loader: load } : {}) });
    const router = a.s.router;
    await openRail(a);
    expect(entryOf(a)).toBeNull();
    // A stub entry on the live session: the shell's own guard still refuses.
    (a.levels as { surveyEntry?: HTMLElement }).surveyEntry = document.createElement("button");
    await priv(a).openSurvey(a.levels);
    // The deep link's auto-open (`open=search&jump=section`) is the same guard, from a cold rail.
    a.ui.levelsEntry.click();
    expect(rail(a)).toBeNull();
    priv(a).toggleLevels(true);
    await vi.waitFor(() => expect(rail(a)).not.toBeNull());
    await settle();
    expect(entryOf(a)).toBeNull();
    expect(load).not.toHaveBeenCalled();
    expect(tools(a)).toBeNull();
    expect(ex(a).setSurveyScene).not.toHaveBeenCalled();
    expect(a.s.router).toBe(router);
    // The ordinary floors still work.
    floorButtons(a)[0]!.click();
    expect(pressed(a)).toEqual([floorButtons(a)[0]!.dataset.level]);
  });

  it("the scene contract: both scene modules export surveySection", () => {
    const src = (k: string) => readFileSync(new NodeURL(`../../../../stations/${k}/gteki/scene.ts`, import.meta.url), "utf8");
    expect(src("shinjuku")).toMatch(/export async function surveySection\b/);
    expect(src("ikebukuro")).toMatch(/export async function surveySection\b/);
  });

  it("uses the Ikebukuro ranges and fits only surfaces in the selected band", async () => {
    const model = surveyModel();
    const band = new THREE.Box3(new THREE.Vector3(-5, 28, -2), new THREE.Vector3(3, 29, 7));
    const a = surveyApp({ key: "ikebukuro", loader: async () => model });
    await mountSurvey(a);
    expect(tabs(a).map(b => b.textContent)).toEqual(["全体", "26", "28", "30", "32"]);
    expect(tools(a)!.querySelector("a")!.href).toContain("13116-toshima");
    expect(tools(a)!.querySelector("strong")!.textContent).toContain("池袋");
    model.bandBounds.mockReturnValueOnce(band);
    const outline = [band.min.clone(), band.max.clone()];
    model.bandOutline.mockReturnValueOnce(outline);
    tabNamed(a, "28").click();
    expect(model.bandOutline).toHaveBeenLastCalledWith(...model.slice.mock.lastCall!);
    expect(ex(a).frameAll).toHaveBeenLastCalledWith(band, { levelPoints: outline });
    const frames = ex(a).frameAll.mock.calls.length;
    model.bandBounds.mockReturnValueOnce(null);
    tabNamed(a, "26").click();
    expect(tools(a)!.textContent).toContain("この標高帯に測量面はありません");
    expect(ex(a).frameAll.mock.calls).toHaveLength(frames);
    tabNamed(a, "全体").click();
    expect(ex(a).frameAll).toHaveBeenLastCalledWith(model.bounds);
    backBtn(a).click();
    noSurveyLeft(a, model);
  });

  it("Shinjuku ?next=1: the entry only offers it; the data loads on the click, and goes with the leave", async () => {
    const model = surveyModel();
    const pending = deferred<SurveyModel>();
    const load = vi.fn(() => pending.promise);
    const a = surveyApp({ loader: load });
    const baseline = countObjects(a.explorer.scene);
    const before = { bundle: connectors(shinjuku.bundle), router: a.s.router, loaded: a.s.loaded };
    await openRail(a);
    // Opening the rail, picking a floor and a language switch never touch the data.
    floorButtons(a)[0]!.click();
    allFloors(a).click();
    await settle();
    vi.mocked(mockedMount).mockClear();
    expect(entryOf(a)!.textContent).toBe("地下空間の3D断面 · 2023");
    expect(entryOf(a)!.disabled).toBe(false);
    expect(load).not.toHaveBeenCalled();
    expect(ex(a).setSurveyScene).not.toHaveBeenCalled();

    entryOf(a)!.click();
    await vi.waitFor(() => expect(load).toHaveBeenCalledTimes(1));
    // Busy: the entry cannot start a second load.
    expect(entryOf(a)!.disabled).toBe(true);
    expect(entryOf(a)!.getAttribute("aria-busy")).toBe("true");
    entryOf(a)!.click();
    await priv(a).openSurvey(a.levels);
    expect(load).toHaveBeenCalledTimes(1);
    expect(tools(a)).toBeNull();
    pending.resolve(model);
    await vi.waitFor(() => expect(tools(a)).not.toBeNull());
    expect(entryOf(a)!.disabled).toBe(false);
    expect(entryOf(a)!.hasAttribute("aria-busy")).toBe(false);

    // Isolation: its own THREE.Scene; the station's scene, graph, route and level highlight are untouched.
    const [own] = shown(a);
    expect(own).toBeInstanceOf(THREE.Scene);
    expect(own).not.toBe(a.explorer.scene);
    expect(own!.children).toContain(model.root);
    expect(a.explorer.scene.getObjectById(model.root.id)).toBeUndefined();
    expect(countObjects(a.explorer.scene)).toBe(baseline);
    expect(a.root.querySelector(".station-levels")!.classList.contains("survey-open")).toBe(true);
    expect(mockedMount).not.toHaveBeenCalled();
    expect(a.s.loaded).toBe(before.loaded);
    expect(a.s.router).toBe(before.router);
    expect(connectors(shinjuku.bundle)).toBe(before.bundle);
    expect([a.s.origin, a.s.destination, a.s.route]).toEqual([null, null, null]);
    expect(pressed(a)).toEqual(["all"]);
    expect(model.dispose).not.toHaveBeenCalled();
    expect(ex(a).frameAll).toHaveBeenLastCalledWith(model.bounds);

    // Back to the station map: everything detached once, the entry gets the focus back, the floors are the normal ones.
    backBtn(a).click();
    expect(model.dispose).toHaveBeenCalledTimes(1);
    noSurveyLeft(a, model);
    expect(rail(a)!.classList.contains("survey-open")).toBe(false);
    expect(own!.children).not.toContain(model.root);
    expect(document.activeElement).toBe(entryOf(a));
    expect(pressed(a)).toEqual(["all"]);
    expect(floorLabels(a)).toEqual(real.stationLevels(shinjuku.bundle, "ja").map((l) => l.label));
    expect(countObjects(a.explorer.scene)).toBe(baseline);
    // A normal floor works again afterwards and the survey stays gone.
    floorButtons(a)[0]!.click();
    expect(mockedMount).toHaveBeenCalledTimes(1);
    expect(pressed(a)).toEqual([floorButtons(a)[0]!.dataset.level]);
    expect(model.dispose).toHaveBeenCalledTimes(1);
    expect(load).toHaveBeenCalledTimes(1);
    // Each opening loads afresh (no model is kept across a leave).
    entryOf(a)!.click();
    await vi.waitFor(() => expect(tools(a)).not.toBeNull());
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("picking a normal floor over an open survey disposes it first", async () => {
    const model = surveyModel();
    const a = surveyApp({ loader: async () => model });
    await mountSurvey(a);
    const baseline = countObjects(a.explorer.scene);
    floorButtons(a)[0]!.click();
    expect(model.dispose).toHaveBeenCalledTimes(1);
    noSurveyLeft(a, model);
    expect(rail(a)!.classList.contains("survey-open")).toBe(false);
    expect(pressed(a)).toEqual([floorButtons(a)[0]!.dataset.level]);
    expect(countObjects(a.explorer.scene)).toBeGreaterThan(baseline);
  });

  it("?next=1 deep link (open=search&jump=section) is the one opt-in without a click: it opens the rail and the survey together", async () => {
    const model = surveyModel();
    const load = vi.fn(async () => model);
    const a = surveyApp({ loader: load });
    priv(a).toggleLevels(true);
    await vi.waitFor(() => expect(tools(a)).not.toBeNull());
    expect(load).toHaveBeenCalledTimes(1);
    expect(shown(a)).toHaveLength(1);
    expect(pressed(a)).toEqual(["all"]);
    backBtn(a).click();
    expect(model.dispose).toHaveBeenCalledTimes(1);
    expect(floorLabels(a)).toEqual(real.stationLevels(shinjuku.bundle, "ja").map((l) => l.label));
  });

  it("lower and upper T.P. bands cut the model by elevation, not by a station floor; the label follows the language", async () => {
    const model = surveyModel();
    const a = surveyApp({ loader: async () => model });
    await mountSurvey(a);
    expect(tabs(a).map((b) => b.textContent)).toEqual(["全体", "16", "25", "30", "33"]);
    // Opens on the whole model (its own bounds), not on a band.
    expect(model.slice).toHaveBeenLastCalledWith(10, 35);
    expect(cutText(a)).toBe("T.P. 10.0 – 35.0 m");
    const pressedTab = () => tabs(a).filter((b) => b.getAttribute("aria-pressed") === "true").map((b) => b.textContent);
    expect(pressedTab()).toEqual(["全体"]);

    // Lower bands (16, 25) then upper bands (30, 33): -0.8 / +1.6 m around the key.
    for (const [text, lo, hi] of [["16", 15.2, 17.6], ["25", 24.2, 26.6], ["30", 29.2, 31.6], ["33", 32.2, 34.6]] as const) {
      tabNamed(a, text).click();
      const [l, h] = model.slice.mock.lastCall!;
      expect(l).toBeCloseTo(lo, 6);
      expect(h).toBeCloseTo(hi, 6);
      expect(cutText(a)).toBe(`T.P. ${lo.toFixed(1)} – ${hi.toFixed(1)} m`);
      expect(pressedTab()).toEqual([text]);
      expect(ex(a).frameAll).toHaveBeenLastCalledWith(model.bounds);
    }
    // The slider is the same cut, by any height inside the bounds.
    const slider = tools(a)!.querySelector<HTMLInputElement>("input[type=range]")!;
    slider.value = "20";
    slider.dispatchEvent(new Event("input"));
    expect(model.slice.mock.lastCall![0]).toBeCloseTo(19.2, 6);
    expect(cutText(a)).toBe("T.P. 19.2 – 21.6 m");
    expect(slider.getAttribute("aria-label")).toBe("断面の標高");
    // Cutting never selects a station floor or touches its overlay.
    expect(pressed(a)).toEqual(["all"]);
    expect(mockedMount).not.toHaveBeenCalled();

    // English, in place: same model, same cut and band, nothing reloaded or disposed.
    tabNamed(a, "33").click();
    const draws = shown(a).length;
    a.ui.langBtn.click();
    expect(a.s.lang).toBe("en");
    expect(tools(a)!.querySelector("strong")!.textContent).toBe("Underground Shinjuku");
    expect(tabs(a).map((b) => b.textContent)).toEqual(["All", "16", "25", "30", "33"]);
    expect(backBtn(a).textContent).toBe("Station map");
    expect(slider.getAttribute("aria-label")).toBe("Section elevation");
    expect(entryOf(a)!.textContent).toBe("Underground survey · 2023");
    expect(cutText(a)).toBe("T.P. 32.2 – 34.6 m");
    expect(pressedTab()).toEqual(["33"]);
    expect(shown(a)).toHaveLength(draws);
    expect(model.dispose).not.toHaveBeenCalled();
    backBtn(a).click();
    expect(floorLabels(a)).toEqual(real.stationLevels(shinjuku.bundle, "en").map((l) => l.label));
    expect(model.dispose).toHaveBeenCalledTimes(1);
  });

  it("a language switch while the survey is loading mounts it in the new language", async () => {
    const pending = deferred<SurveyModel>();
    const model = surveyModel();
    const a = surveyApp({ loader: () => pending.promise });
    const poi = (id: string) => shinjuku.bundle.pois.find(p => p.id === id)!;
    a.setOrigin({ kind: "poi", poi: poi("poi:gate:1") });
    a.setDestination(poi("poi:platform:oedo"));
    a.coldOpenSampleOrigin = a.s.origin;
    a.coldOpenSampleDestination = a.s.destination;
    expect(a.s.route?.ok).toBe(true);
    await openRail(a);
    entryOf(a)!.click();
    a.ui.langBtn.click();
    expect(entryOf(a)!.textContent).toBe("Underground survey · 2023");
    pending.resolve(model);
    await vi.waitFor(() => expect(tools(a)).not.toBeNull());
    expect(tools(a)!.querySelector("strong")!.textContent).toBe("Underground Shinjuku");
    a.ui.langBtn.click();
    expect(tools(a)).not.toBeNull();
    expect(model.dispose).not.toHaveBeenCalled();
  });

  it.each([
    ["the rail's own toggle", (a: Harness) => a.ui.levelsEntry.click()],
    ["walking", (a: Harness) => a.onMode("walk")],
    ["the guide", (a: Harness) => a.onMode("guide")],
    ["the store directory", (a: Harness) => { a.openAtlas(a.ui.atlasEntry); a.closeAtlas({ focus: false, reframe: false }); }],
    ["a station switch (openStation closes the rail first)", (a: Harness) => priv(a).closeLevels({ focus: false, reframe: false })],
  ])("%s leaves no survey mounted", async (_name, leave) => {
    const model = surveyModel();
    const a = surveyApp({ loader: async () => model });
    const baseline = countObjects(a.explorer.scene);
    await mountSurvey(a);
    leave(a);
    expect(rail(a)).toBeNull();
    expect(a.levels).toBeNull();
    expect(model.dispose).toHaveBeenCalledTimes(1);
    noSurveyLeft(a, model);
    expect(countObjects(a.explorer.scene)).toBe(baseline);
    expect(a.ui.levelsEntry.getAttribute("aria-expanded")).toBe("false");
  });

  it("a route drawn over an open survey drops it, keeps the rail on the normal floors and the route's endpoints", async () => {
    const model = surveyModel();
    const a = surveyApp({ loader: async () => model });
    await mountSurvey(a);
    const pick = (id: string) => shinjuku.bundle.pois.find((p) => p.id === id)!;
    a.setOrigin({ kind: "poi", poi: pick("poi:exit:1") });
    a.setDestination(pick("poi:platform:oedo"));
    expect(a.s.route?.ok).toBe(true);
    expect(model.dispose).toHaveBeenCalledTimes(1);
    noSurveyLeft(a, model);
    expect(rail(a)).not.toBeNull();
    expect(rail(a)!.classList.contains("survey-open")).toBe(false);
    expect(pressed(a)).toEqual(["all"]);
    expect(entryOf(a)!.disabled).toBe(false);
    expect(a.s.destination).toBe(pick("poi:platform:oedo"));
  });

  describe("a load still pending cannot leave the survey mounted", () => {
    const interruptions: [string, (a: Harness) => void][] = [
      ["the rail closed", (a) => a.ui.levelsEntry.click()],
      ["walking", (a) => a.onMode("walk")],
      ["another station loading", (a) => { a.s.loaded = { key: "ikebukuro", bundle: STATIONS[1]!.bundle }; }],
      ["a route drawn", (a) => {
        const pick = (id: string) => shinjuku.bundle.pois.find((p) => p.id === id)!;
        a.setOrigin({ kind: "poi", poi: pick("poi:exit:1") });
        a.setDestination(pick("poi:platform:oedo"));
      }],
    ];
    it.each(interruptions)("%s: the late model is disposed, never shown", async (_name, interrupt) => {
      const pending = deferred<SurveyModel>();
      const model = surveyModel();
      const load = vi.fn(() => pending.promise);
      const a = surveyApp({ loader: load });
      const baseline = countObjects(a.explorer.scene);
      await openRail(a);
      entryOf(a)!.click();
      await vi.waitFor(() => expect(load).toHaveBeenCalledTimes(1));
      interrupt(a);
      pending.resolve(model);
      await settle();
      await settle();
      expect(model.dispose).toHaveBeenCalledTimes(1);
      expect(shown(a)).toEqual([]);
      noSurveyLeft(a, model);
      expect(model.slice).not.toHaveBeenCalled();
      expect(countObjects(a.explorer.scene)).toBe(baseline);
      // Where the rail stays (a route), its entry is usable again and the floors are normal.
      if (a.levels && a.s.loaded?.key === "shinjuku") {
        expect(entryOf(a)!.disabled).toBe(false);
        expect(pressed(a)).toEqual(["all"]);
      }
    });

    it("closed before the module even arrives: the data is never requested", async () => {
      const load = vi.fn(async () => surveyModel());
      const a = surveyApp({ loader: load });
      await openRail(a);
      entryOf(a)!.click();
      a.ui.levelsEntry.click();
      await settle();
      expect(load).not.toHaveBeenCalled();
      expect(shown(a)).toEqual([]);
      expect(tools(a)).toBeNull();
    });

    it("a stale model from a closed rail cannot mount into the reopened one", async () => {
      const first = deferred<SurveyModel>();
      const stale = surveyModel();
      const load = vi.fn().mockReturnValueOnce(first.promise);
      const a = surveyApp({ loader: load });
      await openRail(a);
      entryOf(a)!.click();
      await vi.waitFor(() => expect(load).toHaveBeenCalledTimes(1));
      a.ui.levelsEntry.click();
      expect(rail(a)).toBeNull();
      await openRail(a);
      expect(entryOf(a)!.disabled).toBe(false);
      first.resolve(stale);
      await settle();
      await settle();
      expect(stale.dispose).toHaveBeenCalledTimes(1);
      expect(shown(a)).toEqual([]);
      expect(tools(a)).toBeNull();
      expect(entryOf(a)!.disabled).toBe(false);
      expect(load).toHaveBeenCalledTimes(1);
    });
  });

  describe("failures recover to the normal floors", () => {
    it("a load that rejects says so, frames the station again and can be retried", async () => {
      const model = surveyModel();
      const load = vi.fn().mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce(model);
      const a = surveyApp({ loader: load });
      const toast = vi.spyOn(a, "toast").mockImplementation(() => {});
      vi.spyOn(console, "warn").mockImplementation(() => {});
      await openRail(a);
      const frames = a.explorer.frameAll.mock.calls.length;
      entryOf(a)!.click();
      await vi.waitFor(() => expect(toast).toHaveBeenCalledWith("階層を開けませんでした", 5000));
      expect(a.explorer.frameAll.mock.calls.length).toBeGreaterThan(frames);
      expect(tools(a)).toBeNull();
      expect(shown(a)).toEqual([]);
      expect(entryOf(a)!.disabled).toBe(false);
      expect(entryOf(a)!.hasAttribute("aria-busy")).toBe(false);
      expect(pressed(a)).toEqual(["all"]);
      expect(rail(a)).not.toBeNull();
      // Retry works and the normal floors work around it.
      entryOf(a)!.click();
      await vi.waitFor(() => expect(tools(a)).not.toBeNull());
      expect(shown(a)).toHaveLength(1);
      backBtn(a).click();
      noSurveyLeft(a, model);
      floorButtons(a)[0]!.click();
      expect(pressed(a)).toEqual([floorButtons(a)[0]!.dataset.level]);
    });

    it("a model that fails while mounting is disposed and leaves no panel residue or survey scene", async () => {
      const bad = surveyModel(vi.fn<(lo: number, hi: number) => void>(() => { throw new Error("bad cut"); }));
      const a = surveyApp({ loader: async () => bad });
      const toast = vi.spyOn(a, "toast").mockImplementation(() => {});
      vi.spyOn(console, "warn").mockImplementation(() => {});
      await openRail(a);
      entryOf(a)!.click();
      await vi.waitFor(() => expect(toast).toHaveBeenCalledWith("階層を開けませんでした", 5000));
      expect(bad.dispose).toHaveBeenCalledTimes(1);
      expect(tools(a)).toBeNull();
      expect(rail(a)!.classList.contains("survey-open")).toBe(false);
      expect(surveyScenes(a).at(-1) ?? null).toBeNull();
      expect(entryOf(a)!.disabled).toBe(false);
      expect(pressed(a)).toEqual(["all"]);
      floorButtons(a)[0]!.click();
      expect(pressed(a)).toEqual([floorButtons(a)[0]!.dataset.level]);
      expect(a.s.loaded?.key).toBe("shinjuku");
    });
  });

  describe("Shinjuku quick-start chips (#2841)", () => {
    it("sets the Oedo platform POI origin for its quick-start chip while keeping other quick-start chips as node origins", () => {
      const a = app();
      a.s.entry = { key: "shinjuku", label: "新宿駅", synthetic: false, load: async () => shinjuku, loadDirectory: async () => shinjuku.bundle };
      const raw = a as unknown as {
        ui: { spawnChips: HTMLElement; sheet: HTMLElement };
        renderSpawnChips: (b: StationBundle | undefined) => void;
        updateUrl: () => void;
      };
      vi.mocked(raw.renderSpawnChips).mockRestore();
      vi.mocked(raw.updateUrl).mockRestore();
      history.replaceState(null, "", "/?station=shinjuku&lang=ja&to=poi:jreast-gate:7");

      const southGate = shinjuku.bundle.pois.find((p) => p.id === "poi:jreast-gate:7")!;
      const oedo = shinjuku.bundle.pois.find((p) => p.id === "poi:platform:oedo")!;
      a.setDestination(southGate);
      raw.renderSpawnChips(shinjuku.bundle);

      const chips = [...raw.ui.spawnChips.querySelectorAll<HTMLButtonElement>("button.chip")];
      const oedoChip = chips.find((c) => c.textContent?.includes("ホーム"));
      const gateChip = chips.find((c) => c.textContent?.includes("改札"));
      expect(oedoChip).toBeDefined();
      expect(gateChip).toBeDefined();

      // Clicking Oedo quick-start gives the exact same origin, URL `from`, first directions, and south walk button as picking Oedo.
      oedoChip!.click();
      expect(a.s.origin).toEqual({ kind: "poi", poi: oedo });
      expect(new URLSearchParams(location.search).get("from")).toBe("poi:platform:oedo");
      const chipSheetHtml = raw.ui.sheet.innerHTML;
      expect(raw.ui.sheet.querySelector(".card.first-direction")).not.toBeNull();
      expect(raw.ui.sheet.querySelector(".south-through")).not.toBeNull();
      expect(chipSheetHtml).toContain("B1北西側の改札まで案内");

      // Compare against picking the Oedo platform POI directly.
      a.setOrigin({ kind: "poi", poi: oedo });
      expect(raw.ui.sheet.innerHTML).toBe(chipSheetHtml);

      // Other quick-start buttons still use a node origin and keep no `from` parameter in the URL.
      gateChip!.click();
      expect(a.s.origin?.kind).toBe("node");
      expect(new URLSearchParams(location.search).get("from")).toBeNull();
    });
  });
});
