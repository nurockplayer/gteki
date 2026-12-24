// @vitest-environment jsdom
// Closing Store floors returns to the view it was opened from (#2366).
import { afterEach, expect, it, vi } from "vitest";
import * as THREE from "three";
import { parseStationFiles } from "@gteki/schema";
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

type Key = "ikebukuro" | "shinjuku";
const files: Record<Key, [unknown, unknown, unknown]> = { ikebukuro: [ikbStation, ikbGraph, ikbPois], shinjuku: [sjkStation, sjkGraph, sjkPois] };
type Mode = "overview" | "walk" | "guide";
type Harness = {
  s: { lang: string; entries: StationEntry[] };
  coldOpen: boolean;
  coldStation: Key;
  explorer: unknown;
  ui: { minimap: { setStation(): void; setRoute(): void } };
  onMode(mode: Mode): void;
  layout(previewNext: boolean): void;
  openStation(entry: StationEntry, from: null, to: null, fromRide: boolean, jump?: "central"): Promise<void>;
};

const originalUrl = location.href;
afterEach(() => {
  history.replaceState(null, "", originalUrl);
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** A station's landing with its first panel up. The explorer stand-in keeps the walker and mode as the real one does. */
async function land(key: Key) {
  history.replaceState(null, "", `/?station=${key}&next=1&lang=en`);
  vi.stubGlobal("matchMedia", (media: string) => ({ matches: false, media, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal("requestAnimationFrame", () => 0);
  const parsed = parseStationFiles(...files[key]);
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.issues));
  const entry = {
    key, label: key, synthetic: false, loadDirectory: async () => parsed.bundle,
    load: async () => ({ key, bundle: parsed.bundle, scene: null, sceneImportError: null, issues: [], assetUrls: new Map() }),
  } as unknown as StationEntry;
  const root = document.createElement("div");
  document.body.append(root);
  const app = new App(root) as unknown as Harness;
  Object.assign(app.s, { lang: "en", entries: [entry] });
  app.coldStation = key;
  app.coldOpen = true;
  const explorer = {
    previewNext: true, sceneError: null, scene: new THREE.Scene(), currentMode: "overview" as Mode,
    avatarEnu: { x: 0, y: 0, z: 0 }, heading: 0, openingShot: null as unknown,
    setMode(mode: Mode) { if (mode !== this.currentMode) { this.currentMode = mode; app.onMode(mode); } },
    frameAll() { this.setMode("overview"); },
    walkFrom(at: { x: number; y: number; z: number }, heading = 0) {
      this.avatarEnu = { ...at };
      this.heading = heading;
      this.setMode("walk");
      return true;
    },
    setOpeningShot(shot: unknown) { this.openingShot = shot; },
    cancelPendingLoad() {}, loadStation: async () => true, setArrivalBeacon() {}, setRouteQuiet() {}, setPanel() {},
    startPlayablePresentation() {}, showPois() {}, clearRoute() {}, showRoute() {}, focusPoints() {}, refitOverview() {},
    connectorRoutePaths: () => undefined, navmeshRoutePaths: () => null, previewWalkLeg: () => null,
  };
  app.explorer = explorer;
  app.layout(true);
  for (const name of ["renderIdentity", "renderCredit", "renderSpawnChips", "renderHud", "positionSearchFilters"])
    vi.spyOn(app as unknown as Record<string, () => void>, name).mockImplementation(() => {});
  for (const name of ["setStation", "setRoute"] as const) vi.spyOn(app.ui.minimap, name).mockImplementation(() => {});
  await app.openStation(entry, null, null, false, key === "ikebukuro" ? "central" : undefined);
  const button = (selector: string) => root.querySelector<HTMLButtonElement>(selector)!;
  const panel = button(".cold-open");
  panel.hidden = false; // the boot card has lifted
  const closeFloors = async () => {
    await vi.waitFor(() => expect(button(".atlas-close")).not.toBeNull(), { timeout: 20_000 });
    button(".atlas-close").click();
    expect(button(".atlas-close")).toBeNull();
  };
  return { explorer, panel, button, closeFloors };
}

it.each(["ikebukuro", "shinjuku"] as const)("%s: opened from the walk without a named store, closes back to the same spot, heading and first panel", async (key) => {
  const { explorer, panel, button, closeFloors } = await land(key);
  expect(explorer.currentMode).toBe("walk");
  const before = { at: { ...explorer.avatarEnu }, heading: explorer.heading, shot: explorer.openingShot };
  button(".cold-open .store-atlas-open").click();
  expect(explorer.currentMode).toBe("overview");
  await closeFloors();
  expect(explorer.currentMode).toBe("walk");
  expect({ at: explorer.avatarEnu, heading: explorer.heading, shot: explorer.openingShot }).toEqual(before);
  expect(panel.hidden).toBe(false);
}, 60_000);

it.each(["ikebukuro", "shinjuku"] as const)("%s: opened from the overview the visitor chose, closes back to the overview", async (key) => {
  const { explorer, panel, button, closeFloors } = await land(key);
  button(".cold-open-overview").click();
  button(".store-atlas-entry").click();
  await closeFloors();
  expect(explorer.currentMode).toBe("overview");
  expect(panel.hidden).toBe(true);
}, 60_000);
