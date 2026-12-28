// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { StationEntry } from "../registry.ts";

// Every method the shell calls while it starts; the station itself is not opened here.
vi.mock("../explorer/explorer.ts", () => ({
  Explorer: class {
    constructor() {
      return new Proxy({ currentMode: "overview", previewNext: true } as Record<string, unknown>, {
        get: (own, key: string) => key in own ? own[key] : own[key] = vi.fn(),
      });
    }
  },
}));
vi.mock("../registry.ts", () => ({ listStations: vi.fn(), PRIVATE_BUILD: false, StationLoadError: class extends Error {} }));
import { listStations } from "../registry.ts";
import { App } from "./app.ts";

const entry = (key: string, label: string, more: Partial<StationEntry> = {}) => ({
  key, label, synthetic: false, load: vi.fn(() => new Promise(() => {})), loadDirectory: vi.fn(() => new Promise(() => {})), ...more,
}) as unknown as StationEntry;
let stations: StationEntry[];
const originalUrl = location.href;

beforeEach(() => {
  localStorage.clear();
  stations = [entry("ikebukuro", "池袋 · Ikebukuro"), entry("shinjuku", "新宿 · Shinjuku"),
    entry("shin-koenji", "新高円寺駅（模式図） · Shin-koenji · illustrative", { trial: true }),
    entry("koenji", "高円寺駅（模式図） · Koenji · illustrative", { trial: true })];
  vi.mocked(listStations).mockResolvedValue(stations);
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  vi.stubGlobal("requestAnimationFrame", () => 0);
});
afterEach(() => {
  history.replaceState(null, "", originalUrl);
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

type Shell = { s: { entries: StationEntry[]; entry: StationEntry | null }; openStation(e: StationEntry): Promise<void>; loadOtherDirectories(): void; updateUrl(): void };
async function open(search: string) {
  history.replaceState(null, "", "/" + search);
  const root = document.createElement("div");
  document.body.append(root);
  const app = new App(root) as unknown as Shell & { start(): Promise<void> };
  void app.start();
  await vi.waitFor(() => expect(app.s.entry).not.toBeNull());
  return { app, root, opened: () => app.s.entry!.key, note: () => root.querySelector(".trial-note")?.textContent ?? null,
    menu: () => [...root.querySelectorAll<HTMLOptionElement>(".station-select option")].map(o => o.value) };
}

it.each(["shin-koenji", "koenji"])("opens only %s by exact link and keeps the notice on reload", async key => {
  const first = await open(`?station=${key}`);
  expect(first.opened()).toBe(key);
  expect(first.note()).toMatch(/試験公開.*案内/);
  expect(first.menu()).toEqual([key, "ikebukuro", "shinjuku"]);
  expect(first.root.querySelector<HTMLSelectElement>(".station-select")!.value).toBe(key);
  first.app.updateUrl();
  expect(new URLSearchParams(location.search).get("station")).toBe(key);
  expect((await open(location.search)).opened()).toBe(key);
  expect((await open(`?station=${key}&lang=en`)).note()).toMatch(/Trial.*[Nn]ot/);
  const other = stations.find(e => e.trial && e.key !== key)!;
  first.app.loadOtherDirectories();
  expect(other.loadDirectory).not.toHaveBeenCalled();
  expect(other.load).not.toHaveBeenCalled();
});

it.each(["", "?lang=en", "?station=shinjuku", "?station=Shin-Koenji", "?station=shin-koenji2", "?station=Koenji", "?station=koenji2", "?station=nowhere"])("never lists or loads it at %j", async search => {
  // A visit to the trial first must leave nothing behind.
  await open("?station=shin-koenji");
  document.body.replaceChildren();
  const { app, opened, note, menu } = await open(search);
  expect(opened()).toBe(search === "?station=shinjuku" ? "shinjuku" : "ikebukuro");
  expect(note()).toBeNull();
  expect(menu()).toEqual(["ikebukuro", "shinjuku"]);
  vi.mocked(stations[2]!.load).mockClear();
  app.loadOtherDirectories();
  expect(stations[2]!.loadDirectory).not.toHaveBeenCalled();
  expect(stations[2]!.load).not.toHaveBeenCalled();
  expect(stations[3]!.loadDirectory).not.toHaveBeenCalled();
  expect(stations[3]!.load).not.toHaveBeenCalled();
  expect(Object.values({ ...localStorage }).join()).not.toContain("koenji");
});

it.each(["shin-koenji", "koenji"])("drops the notice and menu entry when leaving %s", async key => {
  const { app, note, menu } = await open(`?station=${key}`);
  expect(menu()).toEqual([key, "ikebukuro", "shinjuku"]);
  void app.openStation(stations[1]!);
  expect(note()).toBeNull();
  expect(menu()).toEqual(["ikebukuro", "shinjuku"]);
});
