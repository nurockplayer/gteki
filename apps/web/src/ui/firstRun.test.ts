// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { parseStationFiles } from "@gteki/schema";
import { createRouter, DEFAULT_PROFILE, routeBetween } from "@gteki/navigation";
import ikebukuroManifest from "../../../../stations/ikebukuro/gteki/station.json" with { type: "json" };
import ikebukuroGraph from "../../../../stations/ikebukuro/gteki/graph.json" with { type: "json" };
import ikebukuroPois from "../../../../stations/ikebukuro/gteki/pois.json" with { type: "json" };
import shinjukuManifest from "../../../../stations/shinjuku/gteki/station.json" with { type: "json" };
import shinjukuGraph from "../../../../stations/shinjuku/gteki/graph.json" with { type: "json" };
import shinjukuPois from "../../../../stations/shinjuku/gteki/pois.json" with { type: "json" };
import { strings } from "../i18n.ts";
import { stationClock } from "../stationClock.ts";
import { App } from "./app.ts";
import { coldOpenPair, demoPair, FIRST_RUN_KEY, markFirstRunDone, shouldShowFirstRun } from "./firstRun.ts";

vi.mock("../explorer/explorer.ts", () => ({ Explorer: class {} }));
vi.mock("../registry.ts", () => ({ PRIVATE_BUILD: false }));

afterEach(() => vi.unstubAllGlobals());

const tokyo = stationClock(new Date(), "Asia/Tokyo");
const appDefaultProfile = {
  ...DEFAULT_PROFILE,
  hours: "warn_unknown" as const,
  at: { weekday: tokyo.weekday, minutes: tokyo.minutes },
  today: tokyo.date,
  timeZone: "Asia/Tokyo",
};

describe("first visit guide card state", () => {
  it("shows without storage, when storage throws, or until storage says 1", () => {
    expect(shouldShowFirstRun(null)).toBe(true);
    expect(shouldShowFirstRun({ getItem: () => { throw new Error("unavailable"); } })).toBe(true);
    expect(shouldShowFirstRun({ getItem: () => null })).toBe(true);
    expect(shouldShowFirstRun({ getItem: () => "0" })).toBe(true);
    expect(shouldShowFirstRun({ getItem: () => "1" })).toBe(false);
  });

  it("marks done and tolerates unavailable storage", () => {
    const values = new Map<string, string>();
    markFirstRunDone({ setItem: (key, value) => { values.set(key, value); } });
    expect(values.get(FIRST_RUN_KEY)).toBe("1");
    expect(() => markFirstRunDone(null)).not.toThrow();
    expect(() => markFirstRunDone({ setItem: () => { throw new Error("unavailable"); } })).not.toThrow();
  });

  it("has no pair for an unknown station", () => {
    expect(demoPair("unknown", [])).toBeNull();
  });

  it.each([
    ["ikebukuro", parseStationFiles(ikebukuroManifest, ikebukuroGraph, ikebukuroPois)],
    ["shinjuku", parseStationFiles(shinjukuManifest, shinjukuGraph, shinjukuPois)],
  ] as const)("provides a routable demo pair for %s", (key, parsed) => {
    if (!parsed.ok) throw new Error(`${key} station files failed validation`);
    const pair = demoPair(key, parsed.bundle.pois);
    expect(pair).not.toBeNull();
    if (!pair) throw new Error(`${key} has no routable demo pair`);
    const route = routeBetween(createRouter(parsed.bundle), { kind: "poi", poi: pair.from }, pair.to, appDefaultProfile);
    expect(route).toMatchObject({ ok: true });
  });
});

it.each([
  ["ja", "駅全体マップを見る"],
  ["en", "View full 3D map"],
] as const)("offers all three cold-open choices in %s", (lang, overview) => {
  const coldOpen = strings(lang).coldOpen;
  expect(coldOpen.overview).toBe(overview);
  expect(coldOpen.guide).toMatch(/\S/);
  expect(coldOpen.search).toMatch(/\S/);
});

it.each([
  [721, "open", true],
  [720, "folded", false],
] as const)("frames the whole station from cold open at %i px", (width, panel, sheetOpen) => {
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: query === "(max-width: 720px)" && width <= 720 }));
  vi.stubGlobal("requestAnimationFrame", vi.fn());
  const root = document.createElement("div");
  const explorer = {
    currentMode: "overview",
    frameAll: vi.fn((): void => app.onMode("overview")),
    setOpeningShot: vi.fn(),
    setArrivalBeacon: vi.fn(),
    setRouteQuiet: vi.fn(),
  };
  const app = new App(root) as unknown as {
    coldOpen: boolean;
    explorer: typeof explorer;
    layout(): void;
    onMode(mode: "overview"): void;
    panelFold: { fold(): void; open(): void };
  };
  app.coldOpen = true;
  app.explorer = explorer;
  app.panelFold.fold();
  const openPanel = vi.spyOn(app.panelFold, "open");
  app.layout();
  const card = root.querySelector<HTMLElement>(".cold-open")!;
  card.hidden = false;
  const sheet = root.querySelector<HTMLElement>(".sheet")!;
  sheet.classList.add("open");

  card.querySelector<HTMLButtonElement>(".cold-open-overview")!.click();

  expect(explorer.frameAll).toHaveBeenCalledOnce();
  expect(card.hidden).toBe(true);
  expect(root.dataset.panel).toBe(panel);
  expect(sheet.classList.contains("open")).toBe(sheetOpen);
  if (panel === "folded") {
    expect(openPanel).not.toHaveBeenCalled();
    root.querySelector<HTMLButtonElement>(".panel-entry")!.click();
    expect(root.dataset.panel).toBe("open");
  }
});

it("selects the routable Shinjuku cold-open pair and rejects a missing endpoint", () => {
  const parsed = parseStationFiles(shinjukuManifest, shinjukuGraph, shinjukuPois);
  if (!parsed.ok) throw new Error("station files failed validation");
  const pair = coldOpenPair("shinjuku", parsed.bundle.pois);
  expect([pair?.from.id, pair?.to.id]).toEqual(["poi:exit:1", "poi:platform:oedo"]);
  expect(routeBetween(createRouter(parsed.bundle), { kind: "poi", poi: pair!.from }, pair!.to, appDefaultProfile)).toMatchObject({ ok: true });
  expect(coldOpenPair("shinjuku", parsed.bundle.pois.filter((p) => p.id !== "poi:exit:1"))).toBeNull();
});
