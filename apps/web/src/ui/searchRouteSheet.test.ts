// #2365: a route chosen through Search & route while walking could not be started: its sheet was open but invisible.
// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createRouter } from "@gteki/navigation";
import { parseStationFiles } from "@gteki/schema";
import { createSearchIndex } from "@gteki/search";
import * as THREE from "three";
import { afterEach, expect, it, vi } from "vitest";
import { railBundle } from "../../../../stations/ikebukuro/scene/rail.ts";
import { Explorer } from "../explorer/explorer.ts";
import { PanelFold } from "./panelFold.ts";

vi.mock("../registry.ts", () => ({ PRIVATE_BUILD: false }));
import { App } from "./app.ts";

const repo = join(import.meta.dirname, "../../../..");
const read = (file: string) => JSON.parse(readFileSync(join(repo, `stations/ikebukuro/gteki/${file}.json`), "utf8"));
const parsed = parseStationFiles(read("station"), read("graph"), read("pois"));
if (!parsed.ok) throw new Error("Ikebukuro bundle failed to parse");
const bundle = railBundle(parsed.bundle);

type Harness = {
  explorer: Explorer;
  panelFold: PanelFold;
  stationReady: boolean;
  s: Record<string, unknown>;
  ui: { panel: HTMLElement; panelEntry: HTMLButtonElement; toInput: HTMLInputElement; toResults: HTMLElement; spawnChips: HTMLElement };
  layout(): void;
  onMode(mode: string): void;
  renderSpawnChips(b: typeof bundle): void;
};

/** The app in the walk view at Central 2 with the search panel open, under the shipped stylesheet (desktop rules). */
function walkingApp() {
  const style = document.createElement("style");
  style.textContent = readFileSync(join(repo, "apps/web/src/styles.css"), "utf8");
  document.head.append(style);
  const root = document.createElement("div");
  root.className = "app";
  document.body.append(root);
  history.replaceState(null, "", "/?station=ikebukuro&next=1&lang=en");
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  const app = new App(root) as unknown as Harness;
  const at = bundle.nodes.find((n) => n.id === "c_g2")!.position;
  app.explorer = Object.assign(Object.create(Explorer.prototype), {
    previewNext: true, navmeshPaths: null, stationScene: null, mode: "overview",
    walkable: [], groundTargets: [], colliders: [], walls: [], greyboxSegments: [],
    showRoute() {}, showPois() {}, setCreditLine() {}, refitOverview() {},
    renderer: { setOpaqueSort() {} }, routeGroup: new THREE.Group(), camera: new THREE.PerspectiveCamera(),
    orbit: {}, avatar: new THREE.Group(), input: {}, overviewLook: { set() {} }, arrivalBeaconTime: null,
    identityPlaced: true, tier: "run",
    pos: new THREE.Vector3(at.x, at.z!, -at.y), lastAvatarPos: new THREE.Vector3(),
    events: { onMode: (mode: string) => app.onMode(mode) },
  });
  app.layout();
  app.panelFold = new PanelFold(root, app.ui.panel, app.ui.panelEntry, () => false);
  Object.assign(app.s, {
    loaded: { key: "ikebukuro", bundle, scene: null }, entry: { key: "ikebukuro", label: "Ikebukuro" },
    router: createRouter(bundle), search: createSearchIndex(bundle),
  });
  app.stationReady = true;
  app.explorer.setMode("walk");
  return { app, root };
}

/** To: a Yamanote platform from the result list; From: the avatar's position chip. */
function chooseRoute({ app }: ReturnType<typeof walkingApp>) {
  app.ui.toInput.value = "Platform 6";
  app.ui.toInput.dispatchEvent(new Event("input"));
  [...app.ui.toResults.querySelectorAll<HTMLElement>('[role="option"]')]
    .find((option) => option.textContent!.includes("Yamanote Line platform 6"))!.click();
  [...app.ui.spawnChips.querySelectorAll<HTMLElement>("button")]
    .find((chip) => chip.textContent === "Current avatar position (virtual)")!.click();
}

afterEach(() => {
  vi.unstubAllGlobals();
  document.head.replaceChildren();
  document.body.replaceChildren();
  history.replaceState(null, "", "/");
});

it("shows a pressable route sheet when To and From are chosen in the walk view", () => {
  const view = walkingApp();
  chooseRoute(view);
  expect(view.root.dataset.mode).toBe("walk");
  const sheet = view.root.querySelector<HTMLElement>(".sheet")!;
  expect(sheet.querySelector("button.primary")?.textContent).toBe("Start guide");
  const style = getComputedStyle(sheet);
  expect(style.display).toBe("block");
  expect(style.opacity || "1").toBe("1");
  expect(style.pointerEvents || "auto").toBe("auto");
});

it("takes the sheet out of the way once the guide has started", () => {
  const view = walkingApp();
  chooseRoute(view);
  const sheet = view.root.querySelector<HTMLElement>(".sheet")!;
  // Red before the fix: the sheet never took pointer events, so there was nothing to press.
  expect(getComputedStyle(sheet).pointerEvents).not.toBe("none");
  sheet.querySelector<HTMLButtonElement>("button.primary")!.click();
  expect(view.root.dataset.mode).toBe("guide");
  expect(getComputedStyle(sheet).pointerEvents).toBe("none");
});

it("finds the Yamanote platforms by the station code JY13", () => {
  const hits = createSearchIndex(bundle).search("JY13");
  expect(hits[0]?.poi.names.find((n) => n.lang === "en")?.text).toMatch(/^Yamanote Line platform/);
});
