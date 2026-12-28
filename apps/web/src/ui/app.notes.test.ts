// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { URL as NodeURL } from "node:url";
import { parseStationFiles, type Poi, type StationBundle } from "@gteki/schema";
import { createSearchIndex } from "@gteki/search";
import { createRouter, type Router } from "@gteki/navigation";
import { createSyntheticBundle } from "../../../../packages/navigation/src/fixtures.ts";
import { strings, type Lang } from "../i18n.ts";
import { publicBundle } from "../publicBundle.ts";
import sjkStation from "../../../../stations/shinjuku/gteki/station.json" with { type: "json" };
import sjkGraph from "../../../../stations/shinjuku/gteki/graph.json" with { type: "json" };
import sjkPois from "../../../../stations/shinjuku/gteki/pois.json" with { type: "json" };
import sjkTenants from "../../../../stations/shinjuku/gteki/tenants.json" with { type: "json" };

vi.mock("../explorer/explorer.ts", () => ({ Explorer: class {} }));
vi.mock("../registry.ts", () => ({ listStations: vi.fn(), PRIVATE_BUILD: false, StationLoadError: class extends Error {} }));
import { App } from "./app.ts";
import { createLabelSearch, poiLabel } from "./labels.ts";

type Harness = {
  s: {
    lang: Lang; entry?: { key: string }; loaded: { bundle: ReturnType<typeof createSyntheticBundle> } | unknown; route: unknown; noPath: null; origin: unknown;
    destination: Poi | null; search?: unknown; router?: Router | null; profile?: { stepFree: boolean; unpaidOnly: boolean; strictHours: boolean };
    polyline?: unknown[]; instructions?: unknown[]; activeInstruction?: number;
  };
  ui: {
    sheet: HTMLElement; fromNote: HTMLElement; toNote: HTMLElement; fromInput: HTMLInputElement; toInput: HTMLInputElement;
    fromResults: HTMLElement; toResults: HTMLElement; minimap?: { setRoute: ReturnType<typeof vi.fn> }; live?: { announce: ReturnType<typeof vi.fn> };
    coverage: HTMLDialogElement; hud: HTMLElement;
  };
  stationReady: boolean;
  renderEndpointNote: (box: HTMLElement, poi: Poi | null) => void;
  renderResults: (which: "from" | "to") => void;
  renderSheet: () => void;
  computeRoute: () => void;
  renderHud: () => void;
  onGuideProgress: (progress: { s: number; stepIndex: number; done: boolean }) => void;
  openCoverage: () => void;
  releaseMascot: () => void;
  mascotSay: () => void;
  openStation: (e: { key: string; label: string; synthetic: boolean; load: () => Promise<never> }) => Promise<void>;
  explorer: unknown;
  field: (which: "from" | "to", input: HTMLInputElement, results: HTMLElement, note: HTMLElement) => HTMLElement;
};

const NOTE_JA = "2020年3月時点の名称。現在の状況は不明";
const NOTE_EN = "Name as of March 2020; current status unknown";
function poi(id: string, routable: boolean, notes = [{ lang: "ja", text: NOTE_JA }, { lang: "en", text: NOTE_EN }]): Poi {
  return {
    id, category: "ticket_gate", names: [{ lang: "ja", text: "京王新線口（出口専用）" }], aliases: [], floorId: null,
    displayPosition: null, connectorNodeIds: routable ? ["a"] : [], paid: null,
    evidence: { sourceIds: [], method: "test", checkedDate: "2026-10-24" }, notes,
  } as Poi;
}
function app(lang: Lang = "ja") {
  const root = document.createElement("div"); document.body.append(root);
  const a = new App(root) as unknown as Harness;
  a.s.lang = lang;
  a.s.loaded = { bundle: createSyntheticBundle([]) };
  // renderSheet refits an automatic overview after the sheet opens or closes (#385); the real App always has one.
  a.explorer = { refitOverview: vi.fn() } as unknown;
  for (const name of ["releaseMascot", "mascotSay"] as const) vi.spyOn(a, name).mockImplementation(() => {});
  return a;
}
afterEach(() => { vi.restoreAllMocks(); document.body.replaceChildren(); });

describe("coverage dialog source deduplication", () => {
  it.each([
    ["en", "not used for directions"],
    ["ja", "経路案内には不使用"],
  ] as const)("retains distinct links once and words routing restrictions plainly in %s", (lang, restriction) => {
    const a = app(lang);
    const bundle = createSyntheticBundle([]);
    const source = { ...bundle.sources[0]!, title: "Shared source", attribution: "", license: null };
    const first = "https://example.invalid/source-a";
    const second = "https://example.invalid/source-b";
    bundle.sources = [
      { ...source, id: "a", url: first },
      { ...source, id: "b", url: second },
      { ...source, id: "a-copy", url: first },
    ];
    bundle.coverage.gaps = [{ id: "gap:position", floorId: null, zone: "NOT_FOR_ROUTING", missingFact: "Position unknown", fieldWorkNeeded: "Verify on site" }];
    a.s.loaded = { bundle };
    a.ui.coverage.showModal = vi.fn();
    a.openCoverage();

    const heading = [...a.ui.coverage.querySelectorAll("h3")].find((h) => h.textContent === strings(lang).sources)!;
    const rows = heading.nextElementSibling!.querySelectorAll("li");
    expect(rows).toHaveLength(1);
    expect([...rows[0]!.querySelectorAll("a")].map((link) => link.getAttribute("href"))).toEqual([first, second]);
    expect(a.ui.coverage.textContent).toContain(restriction);
    expect(a.ui.coverage.textContent).not.toContain("NOT_FOR_ROUTING");
  });
});

describe("search-only POI notes outside a route", () => {
  it("shows a picked search-only endpoint's note under its field, in the UI language, and hides it otherwise", () => {
    const a = app("en");
    a.renderEndpointNote(a.ui.toNote, poi("p1", false));
    expect(a.ui.toNote.hidden).toBe(false);
    expect(a.ui.toNote.textContent).toBe(NOTE_EN);
    a.renderEndpointNote(a.ui.toNote, poi("p2", false, [{ lang: "ja", text: NOTE_JA }]));
    expect(a.ui.toNote.textContent).toBe(NOTE_JA);
    a.renderEndpointNote(a.ui.toNote, poi("p3", true));
    expect(a.ui.toNote.hidden).toBe(true);
    a.renderEndpointNote(a.ui.toNote, null);
    expect(a.ui.toNote.hidden).toBe(true);
    expect(a.ui.toNote.textContent).toBe("");
  });

  it("shows the selected language description under a routable endpoint", () => {
    const a = app("en");
    const p = poi("p", true);
    p.descriptions = [{ lang: "en", text: "North exit" }];
    a.renderEndpointNote(a.ui.toNote, p);
    expect(a.ui.toNote.textContent).toBe("North exit");
    expect(a.ui.toNote.hidden).toBe(false);
  });

  it("describes each field with its note element", () => {
    const a = app();
    for (const which of ["from", "to"] as const) {
      const input = which === "from" ? a.ui.fromInput : a.ui.toInput;
      const note = which === "from" ? a.ui.fromNote : a.ui.toNote;
      const row = a.field(which, input, which === "from" ? a.ui.fromResults : a.ui.toResults, note);
      expect(row.contains(note)).toBe(true);
      expect(note.hidden).toBe(true);
      expect(note.id).toBe(`gteki-${which}-note`);
      expect(input.getAttribute("aria-describedby")).toBe(note.id);
    }
  });

  it.each([
    ["unknown_goal", "destination"],
    ["unknown_start", "origin"],
  ] as const)("adds the %s endpoint's note to the failed route card", (reason, side) => {
    const a = app();
    const p = poi("p1", false);
    if (side === "destination") a.s.destination = p; else a.s.origin = { kind: "poi", poi: p };
    a.s.route = { ok: false, reason, message: "" };
    a.renderSheet();
    const card = a.ui.sheet.querySelector(".no-route");
    expect(card?.textContent).toContain(NOTE_JA);
  });

  it("clears a previous station's endpoint notes as soon as another station starts loading, even if it fails", async () => {
    const a = app();
    a.explorer = { currentMode: "overview", sceneError: null, cancelPendingLoad: vi.fn(), loadStation: vi.fn(async () => true) };
    for (const name of ["renderCredit", "renderSpawnChips", "renderHud", "updateUrl"] as const)
      vi.spyOn(a as unknown as Record<string, () => void>, name).mockImplementation(() => {});
    a.renderEndpointNote(a.ui.fromNote, poi("p1", false));
    a.renderEndpointNote(a.ui.toNote, poi("p2", false));
    const opening = a.openStation({ key: "next", label: "next", synthetic: true, load: () => Promise.reject(new Error("missing station")) });
    expect(a.ui.fromNote.hidden).toBe(true);
    expect(a.ui.toNote.hidden).toBe(true);
    await opening;
    expect(a.ui.toNote.textContent).toBe("");
  });

  it("adds no note for other failures", () => {
    const a = app();
    a.s.destination = poi("p1", false);
    a.s.route = { ok: false, reason: "no_path", message: "" };
    a.renderSheet();
    expect(a.ui.sheet.textContent).not.toContain(NOTE_JA);
  });
});

describe("Ikebukuro endpoint notes in search and the route panel (#787, #799)", () => {
  /** The real Ikebukuro bundle, routed through the app's own computeRoute. */
  function ikebukuro(lang: Lang) {
    const read = (file: string) => JSON.parse(readFileSync(new NodeURL(`../../../../stations/ikebukuro/gteki/${file}.json`, import.meta.url), "utf8"));
    const parsed = parseStationFiles(read("station"), read("graph"), read("pois"));
    if (!parsed.ok) throw new Error(JSON.stringify(parsed.issues));
    const a = app(lang);
    a.s.loaded = { bundle: parsed.bundle };
    a.s.router = createRouter(parsed.bundle);
    a.explorer = {
      refitOverview: vi.fn(), clearRoute: vi.fn(), showRoute: vi.fn(), focusPoints: vi.fn(),
      connectorRoutePaths: () => null, navmeshRoutePaths: () => null, currentMode: "overview",
    };
    a.ui.minimap = { setRoute: vi.fn() };
    a.ui.live = { announce: vi.fn() };
    return a;
  }
  const instructions = (a: Harness) => [...a.ui.sheet.querySelectorAll(".ins-text")].map((n) => n.textContent ?? "");

  function planner(lang: Lang) {
    const a = ikebukuro(lang);
    const { bundle } = a.s.loaded as { bundle: ReturnType<typeof createSyntheticBundle> };
    a.s.entry = { key: "ikebukuro" };
    a.s.search = createSearchIndex(bundle);
    a.stationReady = true;
    a.explorer = { showPois: vi.fn() };
    for (const name of ["updatePanelCollapse", "renderIdentity", "renderCredit", "renderBanner", "renderSpawnChips",
      "renderProfile", "computeRoute", "syncPanelMascot", "updateUrl"] as const)
      vi.spyOn(a as unknown as Record<string, () => void>, name).mockImplementation(() => {});
    return { a, bundle };
  }

  it.each(["ja", "en"] as const)("gives both directions of each limited exit in %s before and after picking, including the accessible name", lang => {
    const { a, bundle } = planner(lang);
    const ja = lang === "ja";
    for (const which of ["to", "from"] as const) for (const id of ["exit-4", "exit-13", "exit-36", "exit-20c", "exit-25", "exit-20a", "exit-26"]) {
      const exit = bundle.pois.find(p => p.id === id)!;
      const { fromInput, toInput, fromResults, toResults, fromNote, toNote } = a.ui;
      const [input, results, field] = which === "from" ? [fromInput, fromResults, fromNote] as const : [toInput, toResults, toNote] as const;
      a.s.origin = a.s.destination = null;
      input.value = exit.names[0]!.text;
      a.renderResults(which);
      const option = results.querySelector<HTMLButtonElement>('[data-poi="' + id + '"]')!;
      const note = option.querySelector(".result-note")?.textContent;
      const top = id === "exit-20a" || id === "exit-25";
      if (id === "exit-26") {
        expect(note, id).toBeUndefined();
      } else {
        expect(option.getAttribute("aria-label"), id).toContain(note);
        if (which === "to" && exit.notes?.length) {
          expect(note, id).toBe(exit.notes.find(n => n.lang === lang && n.at === (top ? "modeled_end" : undefined))!.text);
          if (top) expect(note, id).toContain(ja ? "階段の最上段まで" : "Directions end at the top step");
        } else if (which === "from") {
          expect(note, id).toContain(top
            ? ja ? "最上段から出発" : "Start at the top step"
            : ja ? "階段下から出発" : "Start at the foot of the stairs on B1");
          expect(note, id).not.toContain(ja ? "までです" : "Directions end");
        } else {
          expect(note, id).toContain(ja ? "ここから先は階段" : "The stairs start here on B1");
        }
        if (!top) expect(note, id).toContain(ja ? "階段と地上出口は経路に含まれません" : "The stairs and street exit are not included");
        if (id === "exit-20c" || top) expect(note, id).toContain(ja ? "利用時間は未確認" : "access and hours are unconfirmed");
      }
      option.click();
      expect(field.hidden, id).toBe(!note);
      expect(field.textContent, id).toBe(note ?? "");
      if (!ja && id === "exit-20c") expect(input.value).toBe("Exit 20c (stair foot)");
      a.renderResults(which);
      expect(results.querySelector(".result-note")?.textContent, id).toBe(note);
    }
  });

  it.each(["ja", "en"] as const)("keeps the two top-step limits on the correct side of the route in %s", lang => {
    const a = ikebukuro(lang);
    const { bundle } = a.s.loaded as { bundle: ReturnType<typeof createSyntheticBundle> };
    const gate = bundle.pois.find(p => p.id === "jr-north-gate")!;
    for (const id of ["exit-20a", "exit-25"]) {
      const exit = bundle.pois.find(p => p.id === id)!;
      const end = exit.notes!.find(n => n.lang === lang && n.at === "modeled_end")!.text;
      const start = exit.notes!.find(n => n.lang === lang && n.at === "origin")!.text;
      a.s.origin = { kind: "poi", poi: gate };
      a.s.destination = exit;
      a.computeRoute();
      expect(a.s.instructions?.at(-1)).toMatchObject({ kind: "arrive", modeledEnd: true, text: end });
      expect(instructions(a).at(-1)).toBe(end);
      expect(instructions(a).join("\n")).not.toContain(start);

      a.s.origin = { kind: "poi", poi: exit };
      a.s.destination = gate;
      a.computeRoute();
      expect(instructions(a)[0]).toBe(start);
      expect(instructions(a).join("\n")).not.toContain(end);
    }
  });

  it.each(["ja", "en"] as const)("opens only a completed, public top-step card and keeps the guide and return controls in %s", lang => {
    const a = ikebukuro(lang);
    const { bundle } = a.s.loaded as { bundle: ReturnType<typeof createSyntheticBundle> };
    const gate = bundle.pois.find(p => p.id === "jr-north-gate")!;
    const pose = { east: 0, north: 0, up: 0, headingDeg: 28, mode: "guide" };
    const getPose = vi.fn(() => pose), stopGuide = vi.fn(), seekGuide = vi.fn();
    vi.stubGlobal("requestAnimationFrame", () => 0);
    try {
      a.stationReady = true;
      document.body.append(a.ui.hud);
      const state = a as Harness & { arrived: boolean };
      for (const [id, neighbours] of [["exit-20a", ["18", "17", "15"]], ["exit-25", ["28", "26", "22"]]] as const) {
        const destination = bundle.pois.find(p => p.id === id)!;
        const node = bundle.nodes.find(n => n.id === destination.connectorNodeIds[0])!;
        const note = destination.notes!.find(n => n.lang === lang && n.at === "modeled_end")!.text;
        a.s.origin = { kind: "poi", poi: gate };
        a.s.destination = destination;
        Object.assign(a.explorer as object, { currentMode: "overview" });
        a.computeRoute();
        const route = a.s.route;
        Object.assign(a.explorer as object, { currentMode: "guide", guideTier: "run", getPose, stopGuide, seekGuide });
        Object.assign(pose, { east: node.position.x, north: node.position.y, up: node.position.z });
        state.arrived = false;
        a.renderHud();
        expect(a.ui.hud.querySelector(".top-step-info")).toBeNull();
        state.arrived = true;
        a.renderHud();
        const card = a.ui.hud.querySelector<HTMLElement>(".top-step-info")!;
        const button = card.querySelector("button")!, body = card.querySelector<HTMLElement>('[role="region"]')!;
        expect(button.textContent).toContain(lang === "ja" ? "最上段" : "top step");
        expect(button.textContent).toContain(lang === "ja" ? "周辺" : "Nearby");
        expect(button.getAttribute("aria-controls")).toBe(body.id);
        expect(body.hidden).toBe(true);
        button.click();
        expect(button.getAttribute("aria-expanded")).toBe("true");
        expect(body.hidden).toBe(false);
        expect(body.textContent).toContain(note);
        expect(body.textContent).toContain(lang === "ja" ? "地上の経路案内はありません" : "No street route");
        expect(body.querySelector(".top-step-player path")?.getAttribute("transform")).toBe("rotate(28)");
        expect(body.querySelectorAll(".top-step-map polyline, a, button")).toHaveLength(0);
        const pins = [...body.querySelectorAll("g[data-exit]")];
        expect(pins.map(p => p.textContent)).toEqual(neighbours);
        // The two west-side exits only 11.7 m apart must remain distinct, including their 21-unit badges.
        const coords = pins.map(p => p.getAttribute("transform")!.slice(10, -1).split(" ").map(Number));
        for (const [i, p] of coords.entries()) for (const q of coords.slice(i + 1)) {
          expect(Math.hypot(p[0]! - q[0]!, p[1]! - q[1]!)).toBeGreaterThan(21);
        }
        expect(body.querySelector("li")?.textContent).toContain(id === "exit-20a" ? "75 m" : "31 m");
        body.focus();
        body.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
        expect(body.hidden).toBe(true);
        expect(document.activeElement).toBe(button);
        expect(a.ui.hud.querySelector<HTMLButtonElement>(".reverse-route")!.disabled).toBe(false);
        expect(a.s.route).toBe(route);
        expect(state.arrived).toBe(true);
        expect(stopGuide).not.toHaveBeenCalled();
        expect(seekGuide).not.toHaveBeenCalled();
        pose.up -= 5;
        button.click();
        expect(body.querySelector("svg")).toBeNull();
        expect(body.textContent).toBe(note);
        // A preview replacement at a different connector position cannot inherit a public top-step map.
        const nodes = bundle.nodes.map(n => n === node ? { ...n, position: { ...n.position, x: n.position.x + 1 } } : n);
        a.s.loaded = { bundle: { ...bundle, nodes }, baseBundle: bundle };
        a.renderHud();
        expect(a.ui.hud.querySelector(".top-step-info")).toBeNull();
        a.s.loaded = { bundle };
      }
      for (const id of ["exit-20c", "exit-18"]) {
        a.s.destination = bundle.pois.find(p => p.id === id)!;
        Object.assign(a.explorer as object, { currentMode: "overview" });
        a.computeRoute();
        Object.assign(a.explorer as object, { currentMode: "guide" });
        a.s.activeInstruction = a.s.instructions!.length - 1;
        a.renderHud();
        expect(a.ui.hud.querySelector(".top-step-info")).toBeNull();
      }
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("relabels a stair endpoint after a swap and when the avatar starts at its node", () => {
    const { a, bundle } = planner("en");
    const actions = a as unknown as { swap(): void; refreshAll(): void };
    const exit = bundle.pois.find(p => p.id === "exit-20c")!;
    a.s.destination = exit;
    actions.swap();
    expect(a.ui.fromNote.textContent).toContain("Start at the foot of the stairs on B1");
    expect(a.ui.toNote.hidden).toBe(true);
    a.s.origin = { kind: "node", nodeId: exit.connectorNodeIds[0], label: "Here" };
    a.s.lang = "ja";
    actions.refreshAll();
    expect(a.ui.fromNote.textContent).toContain("地下1階の階段下から出発");
  });

  it("uses only the matching public connector in a preview and clears a previous exit's limit on a new selection", () => {
    const { a, bundle } = planner("en");
    const exit = bundle.pois.find(p => p.id === "exit-25")!;
    const changed = { ...exit, notes: [{ lang: "en", at: "modeled_end" as const, text: "Preview only" }] };
    const preview = { ...bundle, pois: bundle.pois.map(p => p === exit ? changed : p) };
    a.s.loaded = { bundle: preview, baseBundle: bundle };
    a.renderEndpointNote(a.ui.toNote, changed);
    expect(a.ui.toNote.textContent).toContain("Directions end at the top step");
    expect(a.ui.toNote.textContent).not.toContain("Preview only");
    const routed = ikebukuro("en");
    routed.s.loaded = a.s.loaded;
    routed.s.origin = { kind: "poi", poi: preview.pois.find(p => p.id === "exit-26")! };
    routed.s.destination = changed;
    routed.computeRoute();
    expect(instructions(routed).at(-1)).toBe(a.ui.toNote.textContent);
    a.renderEndpointNote(a.ui.toNote, exit);
    expect(a.ui.toNote.hidden).toBe(true);

    const foot = preview.pois.find(p => p.id === "exit-36")!;
    a.renderEndpointNote(a.ui.toNote, foot);
    expect(a.ui.toNote.textContent).toContain("The stairs start here");
    const shared = preview.pois.find(p => p.id === "shop-ikb-isp")!;
    expect(shared.connectorNodeIds).toEqual(foot.connectorNodeIds);
    a.renderEndpointNote(a.ui.toNote, shared);
    expect(a.ui.toNote.hidden).toBe(true);
    const nodes = preview.nodes.map(n => n.id === foot.connectorNodeIds[0] ? { ...n, kind: "junction" as const } : n);
    a.s.loaded = { bundle: { ...preview, nodes }, baseBundle: bundle };
    a.renderEndpointNote(a.ui.toNote, foot);
    expect(a.ui.toNote.hidden).toBe(true);

    a.s.loaded = { bundle };
    a.renderEndpointNote(a.ui.toNote, changed);
    expect(a.ui.toNote.hidden).toBe(true);
    a.renderEndpointNote(a.ui.toNote, exit);
    expect(a.ui.toNote.textContent).toContain("Directions end at the top step");
  });

  it("shows the destination note when routing to 中央2改札 and the origin note when routing from it", () => {
    for (const lang of ["ja", "en"] as const) {
      const a = ikebukuro(lang);
      const bundle = (a.s.loaded as { bundle: ReturnType<typeof createSyntheticBundle> }).bundle;
      const gate = bundle.pois.find((p) => p.id === "tobu-central-gate-2")!;
      const jr = bundle.pois.find((p) => p.id === "jr-central-gate-2")!;
      const destinationNote = gate.notes!.find((n) => n.lang === lang && !n.at)!.text;
      const originNote = gate.notes!.find((n) => n.lang === lang && n.at === "origin")!.text;

      a.s.origin = { kind: "poi", poi: jr };
      a.s.destination = gate;
      a.computeRoute();
      expect(instructions(a).at(-1)).toContain(destinationNote);
      expect(instructions(a).join("\n")).not.toContain(originNote);

      a.s.origin = { kind: "poi", poi: gate };
      a.s.destination = jr;
      a.computeRoute();
      expect(instructions(a)[0]).toContain(originNote);
      expect(instructions(a).join("\n")).not.toContain(destinationNote);
    }
  });
});

it("names the substitute exit in the route and guide and keeps the entrance warning visible", () => {
  const a = app("en");
  const bundle = createSyntheticBundle();
  const [origin, exit, store] = bundle.pois;
  exit!.id = "poi:exit:1";
  store!.id = "shop-sjk-isetan-honkan";
  a.s.entry = { key: "shinjuku" };
  a.s.loaded = { bundle };
  a.s.origin = { kind: "poi", poi: origin };
  a.s.destination = store!;
  a.s.router = createRouter(bundle);
  a.ui.minimap = { setRoute: vi.fn() };
  a.ui.live = { announce: vi.fn() };
  const explorer = {
    currentMode: "overview", refitOverview: vi.fn(), clearRoute: vi.fn(), showRoute: vi.fn(), focusPoints: vi.fn(),
    connectorRoutePaths: () => null, navmeshRoutePaths: () => null, guideTier: "run", setArrivalBeacon: vi.fn(),
  };
  a.explorer = explorer;
  vi.spyOn(window, "requestAnimationFrame").mockReturnValue(0);

  const warning = "Provisional: nearest modeled exit; store entrance unverified.";
  a.computeRoute();
  expect(a.ui.sheet.querySelector(".ins-arrive .ins-text")?.textContent).toBe(`Arrived · Exit A1. ${warning}`);

  explorer.currentMode = "guide";
  a.renderHud();
  expect(a.ui.hud.querySelector(".guide-provisional-note")?.textContent).toBe(warning);
  a.onGuideProgress({ s: 10, stepIndex: 0, done: true });
  expect(a.ui.hud.querySelector(".guide-card-line")?.textContent).toBe("Arrived · Exit A1");
  expect(a.ui.hud.querySelector(".guide-provisional-note")?.textContent).toBe(warning);
});

describe("approximate positions are search display only (#463)", () => {
  const approximate = { east: 12, north: -4, uncertaintyM: 24.2, method: "area_weighted_centroid", navigationUse: "NOT_FOR_ROUTING", floor: "UNVERIFIED" } as const;

  it("shows the ± radius rounded up, in the UI language, under a picked endpoint", () => {
    const a = app("en");
    a.renderEndpointNote(a.ui.toNote, { ...poi("p1", false, []), approximatePosition: approximate });
    expect(a.ui.toNote.hidden).toBe(false);
    expect(a.ui.toNote.textContent).toBe("Approximate position (±25 m) · not used for directions");

    const ja = app("ja");
    ja.renderEndpointNote(ja.ui.fromNote, { ...poi("p2", false, []), approximatePosition: approximate });
    expect(ja.ui.fromNote.textContent).toBe("おおよその位置（±25 m）・経路案内には使いません");
  });

  it("keeps the station note and the approximate line together", () => {
    const a = app();
    a.renderEndpointNote(a.ui.fromNote, { ...poi("p3", false), approximatePosition: approximate });
    expect(a.ui.fromNote.textContent).toBe(`${NOTE_JA} · おおよその位置（±25 m）・経路案内には使いません`);
  });

  it("names the approximate radius the same way in both languages", () => {
    expect(strings("ja").approximatePosition(25)).toBe("おおよその位置（±25 m）・経路案内には使いません");
    expect(strings("en").approximatePosition(25)).toBe("Approximate position (±25 m) · not used for directions");
  });
});

describe("approximate positions in search results (#463)", () => {
  const approximate = { east: 12, north: -4, uncertaintyM: 24.2, method: "area_weighted_centroid", navigationUse: "NOT_FOR_ROUTING", floor: "UNVERIFIED" } as const;
  const LINE = "おおよその位置（±25 m）・経路案内には使いません";

  /** The synthetic bundle plus one searchable POI that has only an approximate, search-display point. */
  function searchable() {
    const bundle = createSyntheticBundle();
    bundle.pois.push({
      id: "approx-shop", category: "shop",
      names: [{ lang: "ja", text: "おおよそ商店" }, { lang: "en", text: "Approximate Shop" }],
      aliases: [], floorId: "concourse", displayPosition: null, approximatePosition: approximate,
      connectorNodeIds: [], paid: null,
      evidence: { sourceIds: ["fixture-geometry"], method: "synthetic-fixture", checkedDate: "2026-10-20" },
    });
    return bundle;
  }

  it("shows the approximate line and the unverified floor in the row and its accessible name", () => {
    const a = app();
    const bundle = searchable();
    a.s.loaded = { bundle };
    a.s.search = createSearchIndex(bundle);
    a.ui.toInput.value = "おおよそ";
    a.renderResults("to");
    const option = a.ui.toResults.querySelector('[role="option"]')!;
    expect(option.querySelector(".result-approx")?.textContent).toBe(LINE);
    expect(option.querySelector(".result-meta")?.textContent).toContain("B1（階は未確認）");
    const label = option.getAttribute("aria-label") ?? "";
    expect(label).toContain(LINE);
    expect(label).toContain("B1（階は未確認）");
  });

  it("keeps the warning under the picked endpoint's field", () => {
    const a = app();
    const bundle = searchable();
    a.s.loaded = { bundle };
    a.s.search = createSearchIndex(bundle);
    a.stationReady = true;
    a.explorer = { showPois: vi.fn() };
    // Only the parts the pick triggers after the field note are stubbed; renderEndpointNote runs for real.
    for (const name of ["updatePanelCollapse", "renderIdentity", "renderCredit", "renderBanner", "renderSpawnChips", "renderProfile", "computeRoute", "syncPanelMascot"] as const)
      vi.spyOn(a as unknown as Record<string, () => void>, name).mockImplementation(() => {});
    a.ui.toInput.value = "おおよそ";
    a.renderResults("to");
    (a.ui.toResults.querySelector('[role="option"]') as HTMLElement).click();
    expect(a.s.destination?.id).toBe("approx-shop");
    expect(a.ui.toNote.hidden).toBe(false);
    expect(a.ui.toNote.textContent).toContain("B1（階は未確認）");
    expect(a.ui.toNote.textContent).toContain(LINE);
  });
});

describe("printed shop hours on the destination card (OD-32)", () => {
  it("loads batch 5 Esola building hours onto its real destination card with the read-date label", () => {
    const pois: Poi[] = JSON.parse(readFileSync(new NodeURL("../../../../stations/ikebukuro/gteki/pois.json", import.meta.url), "utf8")).pois;
    const a = app("ja");
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date("2026-11-03T00:00:00Z"));
      a.s.destination = pois.find((p) => p.id === "shop-ikb-esola")!;
      a.s.route = { ok: false, reason: "unknown_goal", message: "" };
      a.renderSheet();
      expect([
        a.ui.sheet.querySelector(".hours-text")?.textContent,
        a.ui.sheet.querySelector(".hours-asof")?.textContent,
        a.ui.sheet.querySelector<HTMLAnchorElement>(".hours-source")?.href,
      ]).toEqual([
        "物販・サービス店舗　10:30～21:30\n飲食店舗　11:00～23:00\n※店舗により一部異なります",
        "GT-Eki 確認日 2026-11-02 時点の公式表記。変更されている場合があります · 公式ページ",
        "https://www.metropro-sc.jp/esola-ikebukuro/event/item_eventnews.jsp?id=12",
      ]);
    } finally {
      vi.useRealTimers();
    }
  });

  const HOURS = {
    text: "月～土 10:00～21:00\n日・祝 10:00～19:30", sourceUrl: "https://example.org/shop",
    retrievedAt: "2026-10-24", basis: "undated-official", status: "OK",
  } as const;

  /** A search-only shop (no verified entrance) whose page printed hours: the case OD-32 imports. */
  function shop(over: Partial<Poi> = {}): Poi {
    return { ...poi("p1", false), hours: HOURS, ...over };
  }

  function cardAt(a: Harness, when: string): HTMLElement {
    vi.setSystemTime(new Date(`${when}T00:00:00Z`));
    a.s.destination = shop();
    a.s.route = { ok: false, reason: "unknown_goal", message: "" };
    a.renderSheet();
    return a.ui.sheet;
  }

  it("shows the page's wording and the date it was read, then hides it once the reading is over 180 days old", () => {
    vi.useFakeTimers();
    try {
      const fresh = cardAt(app("ja"), "2026-10-24");
      expect(fresh.querySelector(".poi-hours")?.textContent).toContain(HOURS.text);
      expect(fresh.querySelector(".hours-asof")?.textContent).toBe("GT-Eki 確認日 2026-10-24 時点の公式表記。変更されている場合があります · 公式ページ");
      expect(fresh.querySelector<HTMLAnchorElement>(".hours-source")?.href).toBe(HOURS.sourceUrl);
      // 180 days later it is still shown; 181 days later it is not.
      expect(cardAt(app("ja"), "2027-04-22").querySelector(".poi-hours")).not.toBeNull();
      expect(cardAt(app("ja"), "2027-04-23").querySelector(".poi-hours")).toBeNull();
      // Over 90 days old: still shown, with the staleness line; at 90 days, no line.
      expect(cardAt(app("ja"), "2027-01-22").querySelector(".hours-stale")).toBeNull();
      const stale = cardAt(app("ja"), "2027-01-23");
      expect(stale.querySelector(".hours-text")?.textContent).toBe(HOURS.text);
      expect(stale.querySelector(".hours-stale")?.textContent).toBe("確認日から90日以上たっています。公式ページで最新の情報をご確認ください");
      expect(cardAt(app("en"), "2027-01-23").querySelector(".hours-stale")?.textContent).toBe("Read over 90 days ago; check the official page for current hours");
    } finally {
      vi.useRealTimers();
    }
  });

  it("hides hours the page never printed", () => {
    const a = app();
    a.s.destination = shop({ hours: { ...HOURS, status: "UNKNOWN" } });
    a.s.route = { ok: false, reason: "unknown_goal", message: "" };
    a.renderSheet();
    expect(a.ui.sheet.querySelector(".poi-hours")).toBeNull();
  });

  it("loads batch 4's printed building hours and read-date label onto the real store card", () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date("2026-11-03T00:00:00Z"));
      const parsed = parseStationFiles(sjkStation, sjkGraph, sjkPois, sjkTenants);
      if (!parsed.ok || !parsed.bundle) throw new Error(JSON.stringify(parsed.issues));
      const a = app("ja");
      a.s.loaded = { bundle: parsed.bundle };
      a.s.destination = parsed.bundle.pois.find((p) => p.id === "shop-sjk-keio")!;
      a.s.route = { ok: false, reason: "unknown_goal", message: "" };
      a.renderSheet();
      expect([
        a.ui.sheet.querySelector(".hours-text")?.textContent,
        a.ui.sheet.querySelector(".hours-asof")?.textContent,
      ]).toEqual([
        "B1～2階\n午前10時～午後8時30分\n※日・祝は午後8時まで\n3階以上\n午前10時～午後8時",
        "GT-Eki 確認日 2026-11-02 時点の公式表記。変更されている場合があります · 公式ページ",
      ]);
      a.s.destination = parsed.bundle.pois.find((p) => p.id === "shop-sjk-odakyudept")!;
      a.renderSheet();
      expect([
        a.ui.sheet.querySelector(".hours-text")?.textContent,
        a.ui.sheet.querySelector(".hours-asof")?.textContent,
      ]).toEqual([
        "■地下2階～2階\n10：00→20：30\n※日曜・祝日は20：00まで\n■7階\n10：00→20：00",
        "GT-Eki 確認日 2026-11-02 時点の公式表記。変更されている場合があります · 公式ページ",
      ]);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("a shown place label typed into search (#2570)", () => {
  /** The bundle the default page searches: the public record of the walk with the preview (`load` in registry.ts). */
  async function station(key: string) {
    const read = (file: string) => JSON.parse(readFileSync(new NodeURL(`../../../../stations/${key}/gteki/${file}.json`, import.meta.url), "utf8"));
    const parsed = parseStationFiles(read("station"), read("graph"), read("pois"), key === "shibuya" ? undefined : read("tenants"));
    if (!parsed.ok) throw new Error(JSON.stringify(parsed.issues));
    const scene: { previewBundle?: (bundle: StationBundle) => Promise<StationBundle> } = await import(`../../../../stations/${key}/gteki/scene.ts`);
    const bundle = scene.previewBundle ? publicBundle(await scene.previewBundle(parsed.bundle), parsed.bundle) : parsed.bundle;
    return { base: parsed.bundle, bundle, search: createLabelSearch(bundle).search };
  }

  it.each(["ikebukuro", "shinjuku", "tokyo", "shibuya"])("finds every labelled place of %s first", async (key) => {
    const { base, bundle } = await station(key);
    const missed: string[] = [];
    // The old walk (next=0) searches the base bundle.
    for (const [walk, searched] of new Map([["old", base], ["default", bundle]])) {
      if (walk === "old" && base === bundle) continue;
      const { search } = createLabelSearch(searched);
      for (const lang of ["ja", "en"] as const) {
        const label = (poi: Poi) => poiLabel(searched, poi, lang, strings(lang));
        for (const poi of searched.pois) {
          // Places that show the same label may answer for each other.
          const first = search(label(poi), { lang, limit: 1 })[0]?.poi;
          if (!first || label(first) !== label(poi)) missed.push(`${walk} ${lang} ${label(poi)} -> ${first?.id}`);
        }
      }
    }
    expect(missed).toEqual([]);
  }, 30_000); // loads the preview scene and searches every label

  it("finds the Ikebukuro stair-foot exits by their English, Japanese and Chinese labels", async () => {
    const { search } = await station("ikebukuro");
    for (const n of ["4", "13", "20c", "36"])
      for (const label of [`Exit ${n} (stair foot)`, `${n}番出口（階段下）`, `${n}號出口（樓梯下）`])
        expect(search(label)[0]?.poi.id, label).toBe(`exit-${n}`);
  });

  it("finds the bilingual Exit 35 guide label without diverting searches for exits 3 and 5", async () => {
    const { search } = await station("ikebukuro");
    expect(search("Exit 35 · 35番出口")[0]).toMatchObject({ poi: { id: "exit-35" }, routable: true });
    for (const n of [3, 5]) {
      expect(search(`${n} Exit`)[0]).toMatchObject({ poi: { id: `exit-${n}` }, routable: false });
    }
  }, 30_000); // A focused run loads the full preview scene here.

  it("keeps the first results of the shorter forms", async () => {
    const { search } = await station("ikebukuro");
    for (const query of ["Exit 13", "13", "13番出口", "13號出口"]) expect(search(query)[0]?.poi.id, query).toBe("exit-13");
    expect(search("Exit 2a")[0]?.poi.id).toBe("exit-2a");
    expect((await station("tokyo")).search("ハンズ 10F")[0]?.tenant?.name).toBe("ハンズ");
  });
});
