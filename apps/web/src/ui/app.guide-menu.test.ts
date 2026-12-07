// @vitest-environment jsdom
import { expect, it, vi } from "vitest";
import { createRouter, DEFAULT_PROFILE, describeRoute, routeBetween, routePolyline, type Instruction } from "@gteki/navigation";
import { loadShinjukuBundle } from "../../../../stations/shinjuku/data/bundle.ts";
import navmesh from "../../../../stations/shinjuku/navmesh-paths.json" with { type: "json" };
import { Explorer } from "../explorer/explorer.ts";
import { instructionStartsM } from "../explorer/guideSteps.ts";
import { labelState } from "../explorer/labelVisibility.ts";
import { cumulativeLengths, samplePolyline } from "../explorer/walker.ts";
import { App } from "./app.ts";

vi.mock("../registry.ts", () => ({ PRIVATE_BUILD: false }));

it("shows the turn drawn on the B1 floor six metres before sign 2d2bc35b", () => {
  const { bundle } = loadShinjukuBundle();
  const origin = bundle.pois.find(p => p.id === "poi:exit:1")!;
  const destination = bundle.pois.find(p => p.id === "poi:platform:oedo")!;
  const route = routeBetween(createRouter(bundle), { kind: "poi", poi: origin }, destination, DEFAULT_PROFILE);
  if (!route.ok) throw new Error(route.message);
  const polyline = routePolyline(bundle, route, undefined, navmesh.edges, navmesh.joins);
  const instructions = describeRoute(bundle, route, "en", destination, origin);
  const sign = bundle.nodes.find(n => n.id === "n:2d2bc35b4043433da2914b2705ef69bb")!.position;
  const atSign = polyline.findIndex(p => Math.hypot(p.x - sign.x, p.y - sign.y) < 0.01);
  const cum = cumulativeLengths(polyline);
  const guideS = cum[atSign]! - 6;
  const stepIndex = polyline[samplePolyline(polyline, cum, guideS).segment + 1]!.stepIndex;
  const activeInstruction = instructions.findIndex(ins => ins.stepIndexes.includes(stepIndex));
  const a = polyline[atSign - 1]!, b = polyline[atSign]!, c = polyline[atSign + 1]!;
  const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
  const app = Object.assign(Object.create(App.prototype), {
    s: { instructions, activeInstruction }, guideS, guideStarts: instructionStartsM(polyline, instructions),
  }) as { guideHudInstruction(): Instruction };

  expect(app.guideHudInstruction().kind).toBe(cross < 0 ? "turn_right" : "turn_left");
});

it("shows the straight-through junction cue in both guide card sizes on the Exit 1 to Exit 3 route", async () => {
  const { bundle } = loadShinjukuBundle();
  const origin = bundle.pois.find(p => p.id === "poi:exit:1")!;
  const destination = bundle.pois.find(p => p.id === "poi:exit:3")!;
  const route = routeBetween(createRouter(bundle), { kind: "poi", poi: origin }, destination, DEFAULT_PROFILE);
  if (!route.ok) throw new Error(route.message);
  const polyline = routePolyline(bundle, route, undefined, navmesh.edges, navmesh.joins);
  const instructions = describeRoute(bundle, route, "en", destination, origin);
  const guideS = 178.7;
  const stepIndex = polyline[samplePolyline(polyline, cumulativeLengths(polyline), guideS).segment + 1]!.stepIndex;
  const activeInstruction = instructions.findIndex(ins => ins.stepIndexes.includes(stepIndex));
  const current = instructions[activeInstruction]!;
  expect(current.junctions).toContainEqual(expect.objectContaining({ action: "straight", stepIndex: stepIndex + 1 }));
  expect(instructions[activeInstruction + 1]?.kind).toBe("turn_right");
  const root = document.createElement("div");
  const app = new App(root) as unknown as {
    explorer: Explorer;
    ui: { hud: HTMLElement };
    s: { instructions: Instruction[]; activeInstruction: number; lang: "en"; polyline: typeof polyline };
    guideS: number;
    guideStarts: number[];
    renderHud(): void;
    onGuideProgress(p: { s: number; stepIndex: number; done: boolean }): void;
  };
  app.explorer = Object.assign(Object.create(Explorer.prototype), { mode: "guide", guide: { paused: false }, tier: "run" });
  Object.assign(app.s, { instructions, activeInstruction, lang: "en", polyline });
  app.guideStarts = instructionStartsM(polyline, instructions);
  app.guideS = app.guideStarts[activeInstruction]!;
  root.append(app.ui.hud);
  document.body.append(root);
  try {
    app.renderHud();
    expect(root.querySelector(".guide-card-line")?.textContent).toBe("Turn left");
    app.onGuideProgress({ s: guideS, stepIndex, done: false });
    await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));

    const card = root.querySelector<HTMLButtonElement>("button.guide-card")!;
    const cue = () => card.querySelector(".guide-card-line")?.textContent;
    card.click();
    expect(cue()).toMatch(/^continue straight/i);
    card.click();
    expect(cue()).toMatch(/^continue straight/i);
  } finally {
    root.remove();
  }
});

it("hides the destination world label during a truncated guide", () => {
  const label = { occluded: "none", distance: 200, onFocusFloor: true, selected: true, overview: false } as const;
  const truncated = { ...label, modeledEnd: true };
  expect(labelState(truncated)).toBe("hidden");
  expect(labelState(label)).toBe("shown");
});

it("keeps the phone guide paused when changing speed inside the menu", () => {
  const explorer = Object.assign(Object.create(Explorer.prototype), {
    mode: "guide",
    guide: { paused: false },
    tier: "run",
  }) as Explorer;
  const root = document.createElement("div");
  const app = new App(root);
  const guideHud = app as unknown as { explorer: Explorer; ui: { hud: HTMLElement }; renderHud(): void };
  guideHud.explorer = explorer;
  guideHud.renderHud();
  root.append(guideHud.ui.hud);

  const menu = root.querySelector<HTMLButtonElement>(".guide-more")!;
  // jsdom does not apply the app's viewport media query.
  menu.querySelector<HTMLElement>(".guide-more-pause")!.style.display = "inline";
  const speed = root.querySelector<HTMLButtonElement>(".guide-speed")!;
  menu.click();
  expect(explorer.guidePaused).toBe(true);
  speed.click();
  expect(explorer.guideTier).toBe("fast");
  expect(explorer.guidePaused).toBe(true);
  menu.click();
  expect(explorer.guidePaused).toBe(false);
});

it("shows the entrance notice over the final 10 m of a modeled-end guide", () => {
  const explorer = Object.assign(Object.create(Explorer.prototype), {
    mode: "guide",
    guide: { paused: true },
    tier: "run",
  }) as Explorer;
  const app = new App(document.createElement("div"));
  const hud = app as unknown as {
    explorer: Explorer;
    ui: { hud: HTMLElement };
    s: { instructions: import("@gteki/navigation").Instruction[]; activeInstruction: number };
    guidePace: { totalM: number; spans: [] };
    arrived: boolean;
    renderHud(): void;
    onGuideProgress(p: { s: number; stepIndex: number; done: boolean }): void;
  };
  const notice = "入口は北東 約302m（未整備区間）";
  hud.explorer = explorer;
  hud.s.instructions = [
    { kind: "turn_left", stepIndexes: [0], distanceM: 227, vertical: null, toFloorId: "GL", text: "左へ曲がり約227m" },
    { kind: "arrive", stepIndexes: [], distanceM: 0, vertical: null, toFloorId: "GL", text: notice, modeledEnd: true },
  ];
  hud.guidePace = { totalM: 227, spans: [] };
  hud.renderHud();

  const advance = (s: number) => hud.onGuideProgress({ s, stepIndex: 0, done: false });
  const cue = () => hud.ui.hud.querySelector(".guide-card-line")?.textContent;
  advance(216);
  expect(cue()).not.toBe(notice);
  advance(217);
  expect(cue()).toBe(notice);
  expect(hud.s.activeInstruction).toBe(0);
  expect(hud.arrived).toBe(false);
  advance(216);
  expect(cue()).not.toBe(notice);
});
