// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { URL as NodeURL } from "node:url";
import { gunzipSync } from "node:zlib";
import { createRouter, DEFAULT_PROFILE, describeRoute, routeBetween, routePolyline, ROUTE_PACE, type Instruction, type PolylinePoint, type RouteResult } from "@gteki/navigation";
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

it("keeps the straight-through junction hint before the next right turn on the Exit 1 to Exit 3 guide", () => {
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
  const app = Object.assign(Object.create(App.prototype), {
    s: { instructions, activeInstruction }, guideS, guideStarts: instructionStartsM(polyline, instructions),
  }) as { guideHudInstruction(): Instruction };

  expect(app.guideHudInstruction()).toBe(current);
});

function compactExit1ToExit3LineAt(guideS: number): string | null | undefined {
  const { bundle } = loadShinjukuBundle();
  const origin = bundle.pois.find(p => p.id === "poi:exit:1")!;
  const destination = bundle.pois.find(p => p.id === "poi:exit:3")!;
  const route = routeBetween(createRouter(bundle), { kind: "poi", poi: origin }, destination, DEFAULT_PROFILE);
  if (!route.ok) throw new Error(route.message);
  const polyline = routePolyline(bundle, route, undefined, navmesh.edges, navmesh.joins);
  const instructions = describeRoute(bundle, route, "en", destination, origin);
  const stepIndex = polyline[samplePolyline(polyline, cumulativeLengths(polyline), guideS).segment + 1]!.stepIndex;
  const activeInstruction = instructions.findIndex(ins => ins.stepIndexes.includes(stepIndex));
  const guideStarts = instructionStartsM(polyline, instructions);

  const app = new App(document.createElement("div")) as unknown as {
    explorer: Explorer;
    s: { lang: string; destination: typeof destination; polyline: typeof polyline; instructions: Instruction[]; activeInstruction: number };
    guideStarts: number[];
    guideS: number;
    ui: { hud: HTMLElement };
    renderHud(): void;
    onGuideProgress(p: { s: number; stepIndex: number; done: boolean }): void;
  };
  app.explorer = Object.assign(Object.create(Explorer.prototype), {
    mode: "guide", guide: { paused: false }, tier: "run",
  });
  Object.assign(app.s, { lang: "en", destination, polyline, instructions, activeInstruction });
  app.guideStarts = guideStarts;
  app.guideS = guideStarts[activeInstruction]!;
  app.renderHud();
  app.onGuideProgress({ s: guideS, stepIndex, done: false });
  return app.ui.hud.querySelector(".guide-card-line")?.textContent;
}

it("shows the straight-through cue on the compact Exit 1 to Exit 3 guide at 178.7 m", () => {
  expect(compactExit1ToExit3LineAt(178.7)).toMatch(/^Continue straight/);
});

it("keeps the compact left-turn cue before the last turn of a combined Exit 1 to Exit 3 instruction (250 m)", () => {
  // Instruction "Turn right, then left" starts at 247.8 m; the left is at 252.3 m and the straight-through junction at 254.6 m.
  expect(compactExit1ToExit3LineAt(250)).toMatch(/^Turn right/);
  expect(compactExit1ToExit3LineAt(253.8)).toMatch(/^Continue straight/);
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
      arrivalBeaconTime: null, poiLabels: [], occluders: [], identityBoards: [], quality: "low",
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
