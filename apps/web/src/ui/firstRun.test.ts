// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { parseStationFiles } from "@gteki/schema";
import { createRouter, DEFAULT_PROFILE, routeBetween, routePolyline } from "@gteki/navigation";
import ikebukuroManifest from "../../../../stations/ikebukuro/gteki/station.json" with { type: "json" };
import ikebukuroGraph from "../../../../stations/ikebukuro/gteki/graph.json" with { type: "json" };
import ikebukuroPois from "../../../../stations/ikebukuro/gteki/pois.json" with { type: "json" };
import shinjukuManifest from "../../../../stations/shinjuku/gteki/station.json" with { type: "json" };
import shinjukuGraph from "../../../../stations/shinjuku/gteki/graph.json" with { type: "json" };
import shinjukuPois from "../../../../stations/shinjuku/gteki/pois.json" with { type: "json" };
import navmesh from "../../../../stations/shinjuku/navmesh-paths.json" with { type: "json" };
import { strings } from "../i18n.ts";
import { stationClock } from "../stationClock.ts";
import { App } from "./app.ts";
import { coldOpenPair, demoPair, FIRST_RUN_KEY, markFirstRunDone, shouldShowFirstRun } from "./firstRun.ts";
import { OPENING_SHOTS } from "../explorer/followCamera.ts";
import { spawnHeading } from "./spawnHeading.ts";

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
  ["ja", "駅全体 3D マップ", "検索・ルート"],
  ["en", "Full station 3D map", "Search & route"],
] as const)("offers all three cold-open choices in %s", (lang, overview, search) => {
  const coldOpen = strings(lang).coldOpen;
  expect(coldOpen.overview).toBe(overview);
  expect(coldOpen.guide).toMatch(/\S/);
  expect(coldOpen.search).toBe(search);
});

it.each([721, 720])("frames the whole station from cold open at %i px with the planner folded", (width) => {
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
  expect(root.dataset.panel).toBe("folded");
  expect(sheet.classList.contains("open")).toBe(false);
  expect(openPanel).not.toHaveBeenCalled();
  root.querySelector<HTMLButtonElement>(".panel-entry")!.click();
  expect(root.dataset.panel).toBe("open");
});

/** Shinjuku's cold-open route as the app draws it: the graph route laid on the baked public navmesh paths. */
function shinjukuColdOpenRoute() {
  const parsed = parseStationFiles(shinjukuManifest, shinjukuGraph, shinjukuPois);
  if (!parsed.ok) throw new Error("station files failed validation");
  const { bundle } = parsed;
  const pair = coldOpenPair("shinjuku", bundle.pois);
  if (!pair) throw new Error("Shinjuku has no routable cold-open pair");
  const route = routeBetween(createRouter(bundle), { kind: "poi", poi: pair.from }, pair.to, appDefaultProfile);
  if (!route.ok) throw new Error("gate 1 to the Oedo platform has no route");
  const gate = bundle.nodes.find((n) => n.id === route.steps[0]!.fromNodeId)!;
  const polyline = routePolyline(bundle, route, undefined, navmesh.edges, navmesh.joins);
  return { bundle, pair, route, gate, polyline };
}

/** Smallest angle between two compass headings, in degrees. */
const headingOff = (a: number, b: number) => Math.abs(((a - b) % 360 + 540) % 360 - 180);

it("selects the routable Shinjuku cold-open pair from ticket gate 1 on B1 and rejects a missing endpoint", () => {
  const { bundle, pair, route, gate, polyline } = shinjukuColdOpenRoute();
  expect([pair.from.id, pair.to.id]).toEqual(["poi:gate:1", "poi:platform:oedo"]);
  // The landing is the Shinjuku demo route itself, not a second copy of it.
  expect(pair).toEqual(demoPair("shinjuku", bundle.pois));
  // The route's first graph node is MLIT's raw gate 1 node: on gate 1's B1 floor, with no surveyed height (B1 render
  // height inferred).
  expect(pair.from.connectorNodeIds).toContain(gate.id);
  expect(gate).toMatchObject({ kind: "ticket_gate", floorId: pair.from.floorId, position: { x: -45.53, y: 178.14, z: null }, renderZ: -7.8 });
  // A graph-only guide would start on that raw node.
  const graphStart = routePolyline(bundle, route)[0]!;
  expect([graphStart.x, graphStart.y, graphStart.z]).toEqual([gate.position.x, gate.position.y, gate.renderZ]);
  // The app lays the route on the baked public navmesh paths, so the walk lands on their first point: walkable B1
  // floor at the gate, a few decimetres from the raw node, at the same height. This is the point the GPU check framed.
  const landing = polyline[0]!;
  expect(landing.sceneGap).not.toBe(true);
  expect(landing.x).toBeCloseTo(-45.93, 2);
  expect(landing.y).toBeCloseTo(178.07, 2);
  expect(landing.z).toBeCloseTo(gate.renderZ!, 2);
  const offset = Math.hypot(landing.x - gate.position.x, landing.y - gate.position.y);
  expect(offset).toBeGreaterThan(0.1);
  expect(offset).toBeLessThan(1);
  expect(coldOpenPair("shinjuku", bundle.pois.filter((p) => p.id !== "poi:gate:1"))).toBeNull();
  expect(coldOpenPair("shinjuku", bundle.pois.filter((p) => p.id !== "poi:platform:oedo"))).toBeNull();
});

it("frames the Shinjuku landing with gate 1's own registered opening shot, facing the gate along the route", () => {
  const { pair, gate, polyline, bundle } = shinjukuColdOpenRoute();
  const shots = OPENING_SHOTS[pair.from.id];
  expect(shots).toBeDefined();
  // The walker spawns facing along the route (as the app does); the lens looks the same way, through the gate.
  const walkHeading = spawnHeading(bundle, { kind: "poi" }, polyline);
  const landing = polyline[0]!;
  const toGate = (Math.atan2(gate.position.x - landing.x, gate.position.y - landing.y) * 180 / Math.PI + 360) % 360;
  for (const shot of [shots!.desktop, shots!.phone]) {
    expect(headingOff(shot.heading, walkHeading)).toBeLessThanOrEqual(45);
    expect(headingOff(shot.heading, toGate)).toBeLessThan(90);
    // A physically plausible follow shot: behind and above the walker under a B1 ceiling, looking level or down.
    expect(shot.distance).toBeGreaterThan(Math.abs(shot.shoulder));
    expect(shot.height).toBeGreaterThan(0);
    expect(shot.height).toBeLessThan(2.5);
    expect(shot.pitch).toBeLessThanOrEqual(0);
    expect(shot.pitch).toBeGreaterThan(-45);
    expect(shot.fov).toBeGreaterThan(30);
    expect(shot.fov).toBeLessThan(100);
  }
});

it("has no cold-open sample route at Ikebukuro or an unknown station", () => {
  const parsed = parseStationFiles(ikebukuroManifest, ikebukuroGraph, ikebukuroPois);
  if (!parsed.ok) throw new Error("station files failed validation");
  // Ikebukuro still has a routable demo pair; its landing just doesn't offer it as a sample.
  expect(demoPair("ikebukuro", parsed.bundle.pois)).not.toBeNull();
  expect(coldOpenPair("ikebukuro", parsed.bundle.pois)).toBeNull();
  expect(coldOpenPair("unknown", parsed.bundle.pois)).toBeNull();
});

describe("landing boot card", () => {
  type BootApp = { coldOpen: boolean; coldStation: string | null; explorer: { setOpeningShot(): void }; s: { lang: string }; layout(): void; dismissColdOpen(): void };
  const makeApp = (coldOpen: boolean, coldStation: string | null, lang = "ja") => {
    vi.stubGlobal("matchMedia", () => ({ matches: false }));
    vi.stubGlobal("requestAnimationFrame", vi.fn());
    const root = document.createElement("div");
    document.body.append(root);
    const app = new App(root) as unknown as BootApp;
    app.coldOpen = coldOpen;
    app.coldStation = coldStation;
    app.explorer = { setOpeningShot: vi.fn() };
    app.s.lang = lang;
    app.layout();
    return { app, root };
  };
  const paintPoster = () => {
    document.documentElement.dataset.coldOpen = "1";
    const poster = document.createElement("div");
    poster.id = "cold-open-poster";
    for (const cls of ["boot-brand", "boot-title", "boot-sub", "boot-track", "boot-status"]) poster.append(Object.assign(document.createElement("div"), { className: cls }));
    poster.querySelector(".boot-track")!.append(Object.assign(document.createElement("div"), { className: "boot-fill" }));
    document.body.append(poster);
    return poster;
  };

  afterEach(() => {
    delete document.documentElement.dataset.coldOpen;
    document.getElementById("cold-open-poster")?.remove();
    document.body.replaceChildren();
  });

  it.each([
    ["ja", "池袋", "中央2改札"],
    ["en", "Ikebukuro", "Central 2 Gate"],
  ] as const)("puts up one %s Ikebukuro boot card and clears it on dismissal", (lang, title, sub) => {
    const { app, root } = makeApp(true, "ikebukuro", lang);
    const boots = root.querySelectorAll<HTMLElement>(".boot-card");
    expect(boots).toHaveLength(1);
    expect(boots[0]!.querySelector(".boot-title")?.textContent).toBe(title);
    expect(boots[0]!.querySelector(".boot-sub")?.textContent).toBe(sub);
    expect(boots[0]!.hidden).toBe(false);
    // The landing card waits for the lift: never on screen together with the boot card.
    expect(root.querySelector<HTMLElement>(".cold-open")!.hidden).toBe(true);
    // No sample guide is offered at Ikebukuro.
    expect(root.querySelector<HTMLElement>(".cold-open .primary")!.hidden).toBe(true);
    app.dismissColdOpen();
    expect(boots[0]!.hidden).toBe(true);
  });

  it("adopts the first-paint poster as the only Ikebukuro boot card and hides it on dismissal", () => {
    const poster = paintPoster();
    const { app, root } = makeApp(true, "ikebukuro", "en");
    expect(root.querySelectorAll(".boot-card")).toHaveLength(1);
    expect(root.querySelector(".boot-card")).toBe(poster);
    expect(poster.querySelector(".boot-title")?.textContent).toBe("Ikebukuro");
    expect(poster.querySelector(".boot-sub")?.textContent).toBe("Central 2 Gate");
    app.dismissColdOpen();
    expect(poster.hidden).toBe(true);
  });

  it("keeps the Shinjuku boot text and hides a painted poster on a non-landing view", () => {
    const { root } = makeApp(true, "shinjuku", "ja");
    expect(root.querySelector(".boot-card .boot-title")?.textContent).toBe(strings("ja").boot.title);
    document.body.replaceChildren();
    const poster = paintPoster();
    const other = makeApp(false, null, "ja");
    expect(other.root.querySelector(".boot-card")).toBeNull();
    expect(poster.hidden).toBe(true);
  });
});
