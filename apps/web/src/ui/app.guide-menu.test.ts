// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { URL as NodeURL } from "node:url";
import { gunzipSync } from "node:zlib";
import { createRouter, DEFAULT_PROFILE, describeRoute, routeBetween, routePolyline, ROUTE_PACE, type Instruction, type PolylinePoint, type RouteResult } from "@gteki/navigation";
import { parseStationFiles } from "@gteki/schema";
import * as THREE from "three";
import { Group, PerspectiveCamera, Quaternion, Vector3 } from "three";
import type { CSS2DObject } from "three/addons/renderers/CSS2DRenderer.js";
import { expect, it, vi } from "vitest";
import { loadShinjukuBundle } from "../../../../stations/shinjuku/data/bundle.ts";
import navmesh from "../../../../stations/shinjuku/navmesh-paths.json" with { type: "json" };
import { depatoPreviewBundle } from "../../../../stations/shinjuku/scene/depato.ts";
import { openingPose } from "../../../../stations/shinjuku/gteki/scene.ts";
import plan from "../../../../stations/shinjuku/data/plan.json";
import { slabGeometry } from "../../../../stations/shinjuku/scene/build.ts";
import { layoutInputKey, readLayoutBake } from "../../../../stations/shinjuku/scene/layout-bake.ts";
import { railingWalls, type Plan } from "../../../../stations/shinjuku/scene/layout.ts";
import { Explorer } from "../explorer/explorer.ts";
import { instructionStartsM } from "../explorer/guideSteps.ts";
import { labelState, OcclusionSweep } from "../explorer/labelVisibility.ts";
import { cumulativeLengths, samplePolyline, wallToRenderer } from "../explorer/walker.ts";
import { App } from "./app.ts";
import type { Minimap } from "./minimap.ts";
import { advanceRouteSeg, routeOnFloor } from "./minimapGeometry.ts";

vi.mock("../registry.ts", () => ({ PRIVATE_BUILD: false }));

it("includes the B1 shop-row approach in the next-mode cold-open guide and keeps the route after changing language", () => {
  const { bundle: baseBundle } = loadShinjukuBundle();
  const bundle = depatoPreviewBundle(baseBundle);
  const origin = bundle.pois.find(p => p.id === "poi:exit:1")!;
  const destination = bundle.pois.find(p => p.id === "poi:platform:oedo")!;
  // The guide needs real collision geometry, but it does not need to rebuild the station layout.
  const bake = new NodeURL("../../../../stations/shinjuku/data/layout-baked.bin", import.meta.url);
  const snapshot = readLayoutBake(gunzipSync(readFileSync(bake)).toString("utf8"), layoutInputKey(baseBundle, plan as Plan), true);
  if (!snapshot) throw new Error("Shinjuku layout bake is stale; run bake:layout");
  const { layout } = snapshot;
  const level = layout.levels.find(l => l.floorId === "toei-nwd-m1")!;
  const material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  const ground = [...level.slabs, ...layout.pads, ...layout.linkStrips].filter(p => p.z === level.z)
    .map(p => new THREE.Mesh(slabGeometry(p.rings, p.z, 1), material));
  const explorer = Object.assign(Object.create(Explorer.prototype), {
    previewNext: true, navmeshPaths: navmesh, walkable: ground, groundTargets: ground,
    colliders: [], walls: [...level.walls, ...layout.runWalls, ...railingWalls(layout)].map(wallToRenderer),
    ray: new THREE.Raycaster(),
    mode: "walk", showRoute() {}, showPois() {}, setCreditLine() {},
    renderer: { setOpaqueSort() {} }, routeGroup: new Group(), greyboxSegments: [],
    camera: new PerspectiveCamera(), orbit: {}, avatar: new Group(), input: {}, events: {},
    overviewLook: { set() {} }, identityPlaced: true, arrivalBeaconTime: null,
    pos: new Vector3(), lastAvatarPos: new Vector3(), tier: "run",
  });
  const root = document.createElement("div");
  const originalUrl = location.href;
  const originalLang = document.documentElement.lang;
  history.replaceState(null, "", "/?next=1&lang=ja");
  const app = new App(root) as unknown as {
    coldOpen: boolean;
    explorer: Explorer;
    s: { lang: string; polyline: PolylinePoint[]; instructions: Instruction[]; route: RouteResult };
    ui: { minimap: Minimap };
    layout(): void;
    computeRoute(): void;
  };
  app.explorer = explorer;
  Object.assign(app.s, {
    loaded: { key: "shinjuku", bundle, scene: { openingPose } }, router: createRouter(bundle),
    origin: { kind: "poi", poi: origin }, destination,
  });
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  try {
    app.layout();
    app.coldOpen = true;
    const setRoute = vi.spyOn(app.ui.minimap, "setRoute");
    app.computeRoute();
    const { position } = openingPose;
    const first = app.s.polyline[0]!;
    expect(first).toBeDefined();
    expect(Math.hypot(first.x - position.x, first.y - position.y, first.z - position.z)).toBeLessThan(0.01);

    const { polyline, instructions, route } = app.s;
    const lengths = cumulativeLengths(polyline);
    const walkedM = lengths.at(-1)!;
    const junctionRoute = routePolyline(bundle, route, undefined, navmesh.edges, navmesh.joins);
    const junctionIndex = polyline.length - junctionRoute.length;
    const approachM = lengths[junctionIndex]!;
    const firstDirection = ".instructions .ins:nth-child(2) .ins-text";
    expect(root.querySelector(firstDirection)?.textContent).toBe(`階段を回り込んで約${Math.round(approachM)}m 進む`);
    const seconds = route.steps.reduce((total, step, index) => {
      if (step.mode === "elevator") return total + ROUTE_PACE.elevatorSeconds;
      const pace = step.mode === "stairs" ? ROUTE_PACE.stairsMps
        : step.mode === "escalator" ? ROUTE_PACE.escalatorMps : ROUTE_PACE.walkMps;
      const distance = junctionRoute.reduce((sum, point, j) => point.stepIndex === index && j > 0
        ? sum + lengths[junctionIndex + j]! - lengths[junctionIndex + j - 1]! : sum, 0);
      return total + distance / pace;
    }, route.waitSeconds + approachM / ROUTE_PACE.walkMps);
    expect.soft(Math.abs(route.totalLengthM - walkedM)).toBeLessThanOrEqual(1);
    expect.soft(route.estimatedSeconds).toBeCloseTo(seconds);
    expect.soft(instructions[1]?.distanceM).toBeCloseTo(approachM);
    expect(instructionStartsM(polyline, instructions).slice(1, 3)).toEqual([0, approachM]);

    // The minimap draws the approach from the opening position and follows the visitor along it (#2193).
    const { points, steps } = setRoute.mock.lastCall![0]!;
    const drawn = routeOnFloor(points, first.floorId, steps)[0]!;
    expect(drawn.slice(0, junctionIndex + 1)).toEqual(polyline.slice(0, junctionIndex + 1).map(({ x, y }) => ({ x, y })));
    const junction = polyline[junctionIndex]!;
    const atJunction = advanceRouteSeg(points, steps, first.floorId, junction.x, junction.y, 0, false);
    expect(atJunction).toBeGreaterThan(0);
    const after = polyline[junctionIndex + 1]!;
    expect(advanceRouteSeg(points, steps, first.floorId, after.x, after.y, atJunction, false)).toBeGreaterThanOrEqual(junctionIndex);
    // The planner's own route keeps only graph steps.
    expect(route.steps).toEqual(steps.slice(0, -1));

    root.querySelector<HTMLButtonElement>(".cold-open .primary")!.click();
    expect(explorer.currentMode).toBe("guide");
    explorer.seekGuide(5);
    const pose = explorer.avatarEnu;
    const lang = app.s.lang;
    const instructionText = app.s.instructions.map(ins => ins.text);
    root.dispatchEvent(new Event("transitionend"));
    root.querySelector<HTMLButtonElement>(".top-more .lang")!.click();

    expect(app.s.lang).not.toBe(lang);
    expect(app.s.polyline[0]).toEqual(first);
    expect(explorer.currentMode).toBe("guide");
    expect(explorer.avatarEnu).toEqual(pose);
    expect(app.s.instructions.map(ins => ins.text)).not.toEqual(instructionText);
    const translatedApproach = `Go around the stairwell for ~${Math.round(approachM)} m`;
    expect.soft(root.querySelector(firstDirection)?.textContent).toBe(translatedApproach);
    expect(root.querySelector(".hud-instruction .guide-card-line")?.textContent).toBe(translatedApproach);
  } finally {
    history.replaceState(null, "", originalUrl);
    document.documentElement.lang = originalLang;
    vi.unstubAllGlobals();
    for (const mesh of ground) mesh.geometry.dispose();
    material.dispose();
  }
}, 15_000);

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

it("keeps the straight-through junction hint before the next right turn on the Exit 1 to Exit 2 guide", () => {
  const { bundle } = loadShinjukuBundle();
  const origin = bundle.pois.find(p => p.id === "poi:exit:1")!;
  const destination = bundle.pois.find(p => p.id === "poi:exit:2")!;
  const route = routeBetween(createRouter(bundle), { kind: "poi", poi: origin }, destination, DEFAULT_PROFILE);
  if (!route.ok) throw new Error(route.message);
  const polyline = routePolyline(bundle, route, undefined, navmesh.edges, navmesh.joins);
  const instructions = describeRoute(bundle, route, "en", destination, origin);
  const guideS = 27.0;
  const stepIndex = polyline[samplePolyline(polyline, cumulativeLengths(polyline), guideS).segment + 1]!.stepIndex;
  const activeInstruction = instructions.findIndex(ins => ins.stepIndexes.includes(stepIndex));
  const current = instructions[activeInstruction]!;
  expect(current.junctions).toContainEqual(expect.objectContaining({ action: "straight", stepIndex: stepIndex + 1 }));
  expect(instructions[activeInstruction + 1]?.kind).toBe("turn_right");
  const app = Object.assign(Object.create(App.prototype), {
    s: { instructions, activeInstruction }, guideS, guideStarts: instructionStartsM(polyline, instructions),
  }) as { guideHudInstruction(): Instruction };

  expect(app.guideHudInstruction()).toBe(current);
});

function compactLineAt(polyline: PolylinePoint[], instructions: Instruction[], guideS: number): string | null | undefined {
  const stepIndex = polyline[samplePolyline(polyline, cumulativeLengths(polyline), guideS).segment + 1]!.stepIndex;
  const activeInstruction = instructions.findIndex(ins => ins.stepIndexes.includes(stepIndex));
  const guideStarts = instructionStartsM(polyline, instructions);

  const app = new App(document.createElement("div")) as unknown as {
    explorer: Explorer;
    s: { lang: string; polyline: typeof polyline; instructions: Instruction[]; activeInstruction: number };
    guideStarts: number[];
    guideS: number;
    ui: { hud: HTMLElement };
    renderHud(): void;
    onGuideProgress(p: { s: number; stepIndex: number; done: boolean }): void;
  };
  app.explorer = Object.assign(Object.create(Explorer.prototype), {
    mode: "guide", guide: { paused: false }, tier: "run",
  });
  Object.assign(app.s, { lang: "en", polyline, instructions, activeInstruction });
  app.guideStarts = guideStarts;
  app.guideS = guideStarts[activeInstruction]!;
  app.renderHud();
  app.onGuideProgress({ s: guideS, stepIndex, done: false });
  return app.ui.hud.querySelector(".guide-card-line")?.textContent;
}

it("changes the compact Exit 1 to Exit 5 guide from the left turn to the straight-through cue", () => {
  const { bundle } = loadShinjukuBundle();
  const origin = bundle.pois.find(p => p.id === "poi:exit:1")!;
  const destination = bundle.pois.find(p => p.id === "poi:exit:5")!;
  const route = routeBetween(createRouter(bundle), { kind: "poi", poi: origin }, destination, DEFAULT_PROFILE);
  if (!route.ok) throw new Error(route.message);
  const polyline = routePolyline(bundle, route, undefined, navmesh.edges, navmesh.joins);
  const instructions = describeRoute(bundle, route, "en", destination, origin);
  expect(compactLineAt(polyline, instructions, 24.6)).toMatch(/^Turn left/);
  expect(compactLineAt(polyline, instructions, 27)).toMatch(/^Continue straight/);
});

// The fare rules now reject Exit 1 → Exit 3. Replay its two measured legs from 08b4e94f2
// in guide metres, so these regressions do not depend on a route through the paid area.
function capturedLeg(distances: number[], firstStep: number, ins: Instruction, s: number) {
  const polyline = distances.map((x, i) => ({
    x, y: 0, z: 0, zKnown: true, stepIndex: i === 0 ? -1 : firstStep + i - 2, floorId: ins.toFloorId!,
  }));
  return compactLineAt(polyline, [ins], s);
}

it("shows the straight-through cue on the compact Exit 1 to Exit 3 guide at 178.7 m", () => {
  const leg: Instruction = {
    kind: "turn_left", stepIndexes: [20, 21], distanceM: 9.1, vertical: null, toFloorId: "toei-nwd-m3",
    text: "Turn left, ~9 m. After ~4 m, continue straight through the junction.",
    junctions: [{ nodeId: "n:739b48540e42449d80464e2590de95b4", stepIndex: 21, atM: 4, action: "straight", name: null }],
  };
  expect(capturedLeg([0, 175.564, 179.633, 184.684], 20, leg, 178.7)).toMatch(/^Continue straight/);
});

it("keeps the compact turn cue until after the last turn of a combined instruction", () => {
  const leg: Instruction = {
    kind: "turn_left", leadTurns: ["right"], stepIndexes: [26, 27, 28], distanceM: 12.7, vertical: null, toFloorId: "toei-nwd-m2",
    text: "Turn right, then left, ~8 m. After ~2 m, continue straight through the junction.",
    junctions: [{ nodeId: "n:2ca2e5022f854975a517802623b7f6bc", stepIndex: 28, atM: 2, action: "straight", name: null }],
  };
  const metres = [0, 247.802, 252.335, 254.594, 260.528];
  expect(capturedLeg(metres, 26, leg, 250)).toMatch(/^Turn right/);
  expect(capturedLeg(metres, 26, leg, 253.8)).toMatch(/^Continue straight/);
});

it("advances from straight to keep left within one compact Ikebukuro Exit 22 to Exit 41 instruction", async () => {
  const read = (file: string) => JSON.parse(readFileSync(new NodeURL(`../../../../stations/ikebukuro/${file}.json`, import.meta.url), "utf8"));
  const parsed = parseStationFiles(read("gteki/station"), read("gteki/graph"), read("gteki/pois"));
  if (!parsed.ok) throw new Error("Invalid Ikebukuro station");
  const { bundle } = parsed;
  const origin = bundle.pois.find(p => p.id === "exit-22")!;
  const destination = bundle.pois.find(p => p.id === "exit-41")!;
  const route = routeBetween(createRouter(bundle), { kind: "poi", poi: origin }, destination, DEFAULT_PROFILE);
  if (!route.ok) throw new Error(route.message);
  const paths = read("navmesh-paths");
  const polyline = routePolyline(bundle, route, undefined, paths.edges, paths.joins);
  const instructions = describeRoute(bundle, route, "ja", destination, origin);
  const lengths = cumulativeLengths(polyline);
  const stepAt = (s: number) => polyline[samplePolyline(polyline, lengths, s).segment + 1]!.stepIndex;
  const activeInstruction = instructions.findIndex(ins => ins.stepIndexes.includes(stepAt(205)));
  const current = instructions[activeInstruction]!;
  expect(current.junctions?.map(j => j.action)).toContain("keep_left");
  const hud = new App(document.createElement("div")) as unknown as {
    explorer: Explorer;
    s: { lang: string; instructions: Instruction[]; activeInstruction: number; polyline: PolylinePoint[] };
    guideStarts: number[];
    guideS: number;
    ui: { hud: HTMLElement };
    renderHud(): void;
    onGuideProgress(p: { s: number; stepIndex: number; done: boolean }): void;
  };
  hud.explorer = Object.assign(Object.create(Explorer.prototype), {
    mode: "guide", guide: { paused: false }, tier: "run", previewNext: true, arrivalBeaconTime: null,
  });
  Object.assign(hud.s, { lang: "ja", polyline, instructions, activeInstruction });
  hud.guideStarts = instructionStartsM(polyline, instructions);
  hud.guideS = 124;
  const root = hud.ui.hud;
  document.body.append(root);
  try {
    hud.renderHud();
    await new Promise(requestAnimationFrame);
    const card = root.querySelector<HTMLButtonElement>("button.guide-card")!;
    const line = () => card.querySelector(".guide-card-line")?.textContent;
    const advance = (s: number) => hud.onGuideProgress({ s, stepIndex: stepAt(s), done: false });
    expect(line()).toBe("そのまま直進");
    advance(205);
    expect(line()).toBe("左寄りに進む");
    card.click();
    expect(line()).toBe(current.text);
    advance(124);
    expect(line()).toBe(current.text);
    card.click();
    expect(line()).toBe("そのまま直進");
    expect(root.querySelector("button.guide-card")).toBe(card);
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

it("hides only the destination world label on a truncated Isetan preview guide", () => {
  const bundle = depatoPreviewBundle(loadShinjukuBundle().bundle);
  const origin = bundle.pois.find(p => p.id === "shop-sjk-isetan-mens")!;
  const destination = bundle.pois.find(p => p.id === "shop-sjk-isetan-honkan")!;
  const route = createRouter(bundle).route(origin.connectorNodeIds, destination.connectorNodeIds);
  if (!route.ok) throw new Error(route.message);
  const instructions = describeRoute(bundle, route, "ja", destination, origin);
  const polyline = routePolyline(bundle, route);

  const visibility = (previewNext: boolean) => {
    const camera = new PerspectiveCamera(50, 16 / 9, 0.05, 1000);
    camera.position.set(464, 200, -539);
    camera.lookAt(464, 0, -540);
    const poiGroup = new Group();
    // Headless Explorer setup: use the real guide and label updates without WebGL.
    const explorer = Object.assign(Object.create(Explorer.prototype), {
      previewNext, camera, poiGroup, station: { key: "shinjuku" },
      mode: "walk", pos: new Vector3(), lastAvatarPos: new Vector3(), identityPlaced: true,
      routeGroup: new Group(), orbit: {}, avatar: new Group(), input: {}, events: {}, overviewLook: { set() {} },
      arrivalBeaconTime: null, poiLabels: [], occluders: [], identityBoards: [], identityProtectBoards: [], platformPanels: [], quality: "low",
      labelAt: new Vector3(), labelCamPos: new Vector3(), labelCamQuat: new Quaternion(),
      labelSweep: new OcclusionSweep(), viewSize: { w: 1280, h: 720 },
    }) as Explorer;
    const app = new App(document.createElement("div")) as unknown as {
      explorer: Explorer;
      s: { instructions: typeof instructions; polyline: typeof polyline; route: typeof route; destination: typeof destination };
      startGuide(): void;
    };
    app.explorer = explorer;
    Object.assign(app.s, { instructions, polyline, route, destination });
    explorer.showPois({ ...bundle, pois: [origin, destination] }, p => p.id, [origin.id, destination.id]);
    app.startGuide();
    (explorer as unknown as { updateLabels(dt: number): void }).updateLabels(1 / 60);
    return Object.fromEntries((poiGroup.children as CSS2DObject[]).map(obj => [obj.element.dataset.poi, obj.visible]));
  };

  expect(visibility(false)).toEqual({ [origin.id]: true, [destination.id]: true });
  expect(visibility(true)).toEqual({ [origin.id]: true, [destination.id]: false });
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

it("counts the preview leg's distance down in place, back up on rewind, and not while paused", () => {
  const frames: FrameRequestCallback[] = [];
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => frames.push(cb));
  const flush = () => { for (const cb of frames.splice(0)) cb(0); };
  let mounted: HTMLElement | undefined;
  try {
    const explorer = Object.assign(Object.create(Explorer.prototype), {
      mode: "guide", guide: { paused: false }, tier: "run", previewNext: true, arrivalBeaconTime: null,
    }) as Explorer;
    const app = new App(document.createElement("div"));
    const hud = app as unknown as {
      explorer: Explorer;
      ui: { hud: HTMLElement; live: { announce(text: string): void } };
      s: { lang: string; instructions: Instruction[]; activeInstruction: number };
      guidePace: { totalM: number; spans: [] };
      guideStarts: number[];
      guideS: number;
      renderHud(): void;
      updateGuideHud(): void;
      onGuideProgress(p: { s: number; stepIndex: number; done: boolean }): void;
    };
    hud.explorer = explorer;
    // The card swaps in its compact button only while connected.
    mounted = hud.ui.hud;
    document.body.append(mounted);
    hud.s.lang = "en";
    // Ikebukuro Exit 35 → Sunshine 60: "~306 m" stated, drawn from 85 m to 374 m of the guide, then a right turn.
    hud.s.instructions = [
      { kind: "start", stepIndexes: [], distanceM: 0, vertical: null, toFloorId: "B1", text: "Start" },
      { kind: "turn_left", stepIndexes: [0], distanceM: 306, vertical: null, toFloorId: "B1", text: "Turn left, ~306 m. After ~120 m, continue straight through the junction." },
      { kind: "turn_right", stepIndexes: [1], distanceM: 46, vertical: null, toFloorId: "B1", text: "Turn right, ~46 m" },
      { kind: "arrive", stepIndexes: [], distanceM: 0, vertical: null, toFloorId: "B1", text: "Arrive at destination" },
    ];
    hud.s.activeInstruction = 1;
    hud.guideStarts = [0, 85, 374, 420];
    hud.guidePace = { totalM: 420, spans: [] };
    hud.guideS = 85;
    const announce = vi.spyOn(hud.ui.live, "announce");
    hud.renderHud();
    flush();

    const root = hud.ui.hud;
    const distance = () => [...root.querySelectorAll(".guide-card-distance")].map((n) => n.textContent);
    const line = () => root.querySelector(".guide-card .guide-card-line")?.textContent;
    const advance = (s: number, stepIndex = 0) => hud.onGuideProgress({ s, stepIndex, done: false });
    const card = root.querySelector("button.guide-card");
    const pause = root.querySelector("button.guide-pause");
    expect(distance()).toEqual(["~306 m"]);

    const writes = new MutationObserver(() => {});
    writes.observe(root, { subtree: true, childList: true, characterData: true, attributes: true });
    const shown: number[] = [];
    let frameCount = 0;
    for (let s = 85; s < 368; s += 0.25, frameCount++) {
      advance(s);
      const m = Number(distance()[0]!.match(/\d+/)![0]);
      if (m !== shown.at(-1)) shown.push(m);
    }
    // One text write per changed metre: no rebuild of the card or the controls, no write on frames that change nothing.
    expect(writes.takeRecords()).toHaveLength(shown.length - 1);
    expect(shown.length).toBeLessThan(frameCount / 3);
    expect(shown[0]).toBe(306);
    expect(shown.every((m, i) => i === 0 || m < shown[i - 1]!)).toBe(true);
    expect(shown.at(-1)).toBe(7);
    expect(root.querySelector("button.guide-card")).toBe(card);
    expect(root.querySelector("button.guide-pause")).toBe(pause);

    advance(300);
    expect(line()).toBe("Turn left, ~78 m");
    advance(150);
    expect(line()).toBe("Turn left, ~237 m");

    // Paused: the figure holds and nothing is written; a rebuild (pause, language) shows the current figure, not the stated one.
    (explorer as unknown as { guide: { paused: boolean } }).guide.paused = true;
    hud.updateGuideHud();
    flush();
    expect(distance()).toEqual(["~237 m"]);
    writes.takeRecords();
    for (let i = 0; i < 120; i++) advance(150);
    expect(writes.takeRecords()).toHaveLength(0);
    hud.renderHud();
    flush();
    expect(distance()).toEqual(["~237 m"]);
    (explorer as unknown as { guide: { paused: boolean } }).guide.paused = false;

    // The short opposite turn is previewed six metres out with its own stated figure, which counts down from its start.
    advance(368.5);
    flush();
    expect(line()).toBe("Turn right, ~46 m");
    advance(374, 1);
    flush();
    expect(line()).toBe("Turn right, ~46 m");
    advance(397, 1);
    expect(line()).toBe("Turn right, ~23 m");
    expect(distance()).toEqual(["~23 m"]);
    expect(announce.mock.calls.map(([text]) => text)).toEqual([
      "Turn left, ~306 m. After ~120 m, continue straight through the junction.",
      "Turn right, ~46 m",
    ]);
    writes.disconnect();
  } finally {
    mounted?.remove();
    vi.unstubAllGlobals();
  }
});

it("wraps the moving walkway action beside its distance in the phone preview guide card", async () => {
  const root = document.createElement("div");
  const app = new App(root);
  const hud = app as unknown as {
    explorer: Explorer;
    ui: { hud: HTMLElement };
    s: { lang: "en"; instructions: import("@gteki/navigation").Instruction[] };
    renderHud(): void;
  };
  hud.explorer = Object.assign(Object.create(Explorer.prototype), {
    mode: "guide", previewNext: true, guide: { paused: true }, tier: "run",
  });
  hud.s.lang = "en";
  hud.s.instructions = [{
    kind: "turn_left", stepIndexes: [0], distanceM: 10, vertical: null, toFloorId: "B1",
    text: "Turn left, then take the moving walkway ~10 m",
  }];
  root.classList.add("app", "next");
  root.dataset.mode = "guide";
  root.append(hud.ui.hud);
  const style = document.createElement("style");
  style.textContent = readFileSync("apps/web/src/styles.css", "utf8");
  document.head.append(style);
  document.body.append(root);
  try {
    hud.renderHud();
    await new Promise(requestAnimationFrame);
    const card = root.querySelector('.guide-card[aria-expanded="false"]')!;
    const action = card.querySelector(".guide-card-action")!;
    expect(action.textContent).toContain("moving walkway");
    expect(card.querySelector(".guide-card-distance")?.textContent).toBe("~10 m");

    // jsdom exposes the media rules but does not apply a viewport layout.
    const phoneRules = Array.from(style.sheet!.cssRules)
      .filter((rule): rule is CSSMediaRule => (rule as CSSMediaRule).media?.mediaText.includes("(max-width: 720px)"))
      .flatMap((rule) => Array.from(rule.cssRules));
    const actionRule = phoneRules.find((rule): rule is CSSStyleRule => typeof (rule as CSSStyleRule).selectorText === "string" && action.matches((rule as CSSStyleRule).selectorText));
    expect(actionRule?.style.getPropertyValue("white-space")).toBe("pre-wrap");
  } finally {
    root.remove();
    style.remove();
  }
});
