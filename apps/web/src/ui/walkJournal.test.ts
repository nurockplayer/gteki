// @vitest-environment jsdom
/// <reference types="vitest/jsdom" />
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { loadShinjukuBundle } from "../../../../stations/shinjuku/data/bundle.ts";
import { createRouter } from "@gteki/navigation";
import { App } from "./app.ts";

vi.mock("../registry.ts", () => ({ PRIVATE_BUILD: false }));
vi.mock("../explorer/explorer.ts", () => ({ Explorer: class {} }));

const { bundle } = loadShinjukuBundle();
const root = document.createElement("div");
const get = <T extends HTMLElement = HTMLButtonElement>(selector: string) => root.querySelector<T>(selector)!;
const apps: App[] = [];
beforeEach(() => {
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {} }));
  vi.stubGlobal("requestAnimationFrame", () => 0);
  // jsdom has the open property but no native dialog methods.
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new Event("close")); };
});

function mount(lang: "ja" | "en") {
  document.body.append(root);
  const instance = new App(root);
  apps.push(instance);
  const app = instance as unknown as {
    layout(): void; bindGuideKeys(): void; renderHud(): void; stationReady: boolean;
    onGuideProgress(p: { s: number; stepIndex: number; done: boolean }): void;
    s: { destination: { id: string }; instructions: { stepIndexes: number[] }[] };
    explorer: unknown;
  };
  const entry = { key: "shinjuku", label: "新宿" };
  Object.assign(app.s, { lang, entries: [entry, { key: "ikebukuro" }], entry, loaded: { key: entry.key, bundle }, router: createRouter(bundle) });
  app.stationReady = true;
  const explorer = {
    currentMode: "overview", guideTier: "walk", guidePaused: false, setOpeningShot() {}, getPose: () => null,
    showPois() {}, clearRoute() {}, showRoute() {}, focusPoints() {}, refitOverview() {}, setArrivalBeacon() {},
    stopGuide() {}, frameAll() {}, setCreditLine() {}, setRouteQuiet() {},
    connectorRoutePaths: () => new Map(), navmeshRoutePaths: () => null, catScreenBox: () => null,
    startGuide: vi.fn(() => { explorer.currentMode = "guide"; app.renderHud(); }),
    setGuidePaused: (v: boolean) => { explorer.guidePaused = v; },
  };
  app.explorer = explorer;
  app.layout();
  return { app, explorer };
}

afterEach(() => {
  for (const app of apps.splice(0)) app.dispose();
  root.remove();
  localStorage.clear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it.each([[390, 844, 366], [1280, 800, 680]])("fits %i × %i and keeps all four touch targets reachable by scrolling", (width, height, expected) => {
  // jsdom resolves vw against its own Window, separate from Vitest's global proxy.
  Object.assign(jsdom.window, { innerWidth: width, innerHeight: height });
  mount("en");
  const style = document.createElement("style");
  style.textContent = readFileSync("apps/web/src/ui/walkJournal.css", "utf8");
  root.append(style);
  get(".top-more .journal-link").click();
  const dialog = getComputedStyle(get(".walk-journal"));
  expect(dialog.width).toBe(`${expected}px`);
  const rule = [...style.sheet!.cssRules].find(r => (r as CSSStyleRule).selectorText === ".walk-journal") as CSSStyleRule;
  expect(rule.style.maxHeight).toContain("100dvh");
  expect(dialog.overflow).toBe("auto");
  const cards = root.querySelectorAll("[data-walk]");
  expect(cards).toHaveLength(4);
  for (const card of cards) expect(parseFloat(getComputedStyle(card).minHeight)).toBeGreaterThanOrEqual(44);
});

it("launches the first walk, shows progress, awards the ticket on arrival and pins the stop", () => {
  const { app, explorer } = mount("en");
  get(".cold-open .journal-link").click();
  expect(get("dialog.walk-journal").textContent).toContain("Shinjuku");
  get("[data-walk='S1']").click();
  expect(explorer.startGuide).toHaveBeenCalledOnce();
  expect(app.s.destination.id).toBe("poi:platform:oedo");
  expect(get<HTMLProgressElement>(".hud-line progress").value).toBe(1);
  expect(get(".walk-reward")).toBeNull();
  app.onGuideProgress({ s: 300, stepIndex: -1, done: true });
  expect(get(".hud-instruction").textContent).toContain("Shinjuku Station (Toei Oedo Line) platform");
  expect(get(".walk-reward").textContent).toContain("1/4");
  get(".walk-reward").click();
  expect(get("[data-walk='S1']").textContent).toContain("✓");
  expect(get(".walk-journal").textContent).toContain("50%");
  get(".journal-places").click();
  get(".journal-pin").click();
  expect(get(".journal-pin").getAttribute("aria-pressed")).toBe("true");
  get(".journal-close").click();
  expect(explorer.guidePaused).toBe(false);
});

it("opens localized controls with ? outside text fields and keeps guide shortcuts inside the dialog", () => {
  const { app, explorer } = mount("ja");
  app.bindGuideKeys();
  const press = (target: EventTarget, key: string) => target.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
  press(get("input"), "?");
  expect(get("dialog[open]")).toBeNull();
  explorer.currentMode = "guide";
  press(document.body, "?");
  expect(get("dialog[open]").textContent).toContain("操作方法");
  expect(explorer.guidePaused).toBe(true);
  const jump = vi.spyOn(app as unknown as { jumpGuide(): void }, "jumpGuide");
  press(get(".journal-close"), "]");
  expect(jump).not.toHaveBeenCalled();
  get(".journal-close").click();
  expect(explorer.guidePaused).toBe(false);
});
