// @vitest-environment jsdom
import * as THREE from "three";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { parseStationFiles, type StationBundle } from "@gteki/schema";
import sjStation from "../../../../stations/shinjuku/gteki/station.json" with { type: "json" };
import sjGraph from "../../../../stations/shinjuku/gteki/graph.json" with { type: "json" };
import sjPois from "../../../../stations/shinjuku/gteki/pois.json" with { type: "json" };
import sjTenants from "../../../../stations/shinjuku/gteki/tenants.json" with { type: "json" };
import yyStation from "../../../../stations/yoyogi/gteki/station.json" with { type: "json" };
import yyGraph from "../../../../stations/yoyogi/gteki/graph.json" with { type: "json" };
import yyPois from "../../../../stations/yoyogi/gteki/pois.json" with { type: "json" };
import tkStation from "../../../../stations/tokyo/gteki/station.json" with { type: "json" };
import tkGraph from "../../../../stations/tokyo/gteki/graph.json" with { type: "json" };
import tkPois from "../../../../stations/tokyo/gteki/pois.json" with { type: "json" };
import tkTenants from "../../../../stations/tokyo/gteki/tenants.json" with { type: "json" };
import { openingPose, type YoyogiScene } from "../../../../stations/yoyogi/gteki/scene.ts";
import { Explorer } from "../explorer/explorer.ts";
import { HALF, S, STAIR, Y, southFlight } from "../grand/plan.ts";
import { southWalk } from "../grand/southWalk.ts";
import type { StationEntry } from "../registry.ts";
import { App } from "./app.ts";
import type { RailRideDemo } from "./railRideDemo.ts";
import * as routes from "./railRoutes.ts";

vi.mock("../registry.ts", () => ({ PRIVATE_BUILD: false, StationLoadError: class extends Error {} }));
// Leave the real SouthWalk transform, collision, lights, camera and door checks in place.
// The hall carries an empty train group so the standing train's walk floor and walls are on, without building meshes.
vi.mock("../grand/station.ts", async original => ({
  ...await original<object>(),
  buildSouthHall: () => { const g = new THREE.Group(), trains = new THREE.Group(); trains.name = "south-trains"; g.add(trains); return g; },
  standSouthTrains: () => {},
}));
vi.mock("../explorer/southLink.ts", async original => ({ ...await original<object>(), buildSouthLink: () => new THREE.Group() }));
// Keep the real south walk but skip fetching the train shells in jsdom.
vi.mock("../grand/southWalk.ts", async original => ({ ...await original<object>(), southBodies: async () => true }));
type Ride = ConstructorParameters<typeof RailRideDemo>;
const rides: Ride[] = [];
vi.mock("./railRideDemo.ts", () => ({ RailRideDemo: class {
  constructor(...args: Ride) { rides.push(args); }
  dispose() {}
} }));

const sj = parseStationFiles(sjStation, sjGraph, sjPois, sjTenants).bundle!;
const yy = parseStationFiles(yyStation, yyGraph, yyPois).bundle!;
const tk = parseStationFiles(tkStation, tkGraph, tkPois, tkTenants).bundle!;
function outward() {
  return southWalk(1, false);
}
function entry(key: string, bundle: StationBundle): StationEntry {
  return { key, label: key, synthetic: false, loadDirectory: async () => bundle,
    load: vi.fn(async () => ({ key, bundle, issues: [], scene: key === "yoyogi" ? { openingPose, buildScene: vi.fn() } : null,
      sceneImportError: null, assetUrls: new Map() })) };
}
type Shell = {
  s: { entries: StationEntry[]; entry: StationEntry; lang: string };
  stationReady: boolean; coldOpen: boolean; explorer: Explorer; southThrough: ReturnType<typeof southWalk>;
  railRide: unknown; railRideLoading: boolean; boarded: unknown;
  layout(): void; renderHud(): void; refreshAll(): void; openStation(e: StationEntry): Promise<void>;
  startRailRide(walk?: undefined, chosen?: Ride[1], track?: 14): Promise<void>;
  chooseRailRide(): Promise<void>;
  loadRailRoutes: () => Promise<typeof routes>; loadRailRideDemo: () => Promise<unknown>;
  onWalkPosition(x: number, y: number, z: number): void; computeRoute(): void; dispose(): void;
};

function mount() {
  const root = document.createElement("div");
  document.body.append(root);
  const a = new App(root) as unknown as Shell;
  const home = entry("shinjuku", sj), stop = entry("yoyogi", yy);
  const tokyo = entry("tokyo", tk), shibuya = entry("shibuya", sj);
  Object.assign(a.s, { lang: "en", entries: [home, stop, tokyo, shibuya], entry: home });
  a.layout();
  a.stationReady = true;
  vi.spyOn(a, "refreshAll").mockImplementation(() => {});
  const pos = new THREE.Vector3(), scene = new THREE.Scene(), world = new THREE.Group();
  const stationCamera = [world];
  // Drive only the built scene's capability. Explorer still steps the scene and publishes the walk position.
  const train = { service: Symbol() as symbol | null, door: 8, time: 0 };
  const alight = vi.fn(() => { train.service = Symbol(); return train.time; });
  const yoyogi: YoyogiScene["yoyogi"] = {
    alight,
    boardingAt({ x, y, z }) {
      if (!train.service) return null;
      for (const platform of [1, 2] as const) {
        const p = yy.nodes.find(n => n.id === "platform-" + platform)!.position;
        if (x === p.x && y === p.y && z === p.z) return { platform, door: train.door, service: train.service };
      }
      return null;
    },
    waitingAt({ x, y, z }) {
      if (train.service) return null;
      for (const platform of [1, 2] as const) {
        const p = yy.nodes.find(n => n.id === "platform-" + platform)!.position;
        if (x === p.x && y === p.y && z === p.z) return { platform, door: train.door };
      }
      return null;
    },
  };
  const built = { root: world, yoyogi, update(_dt: number, t: number) { train.time = t; } };
  const ex = Object.assign(Object.create(Explorer.prototype), {
    station: {}, previewNext: true, catAvatar: true, camera: { aspect: .5 }, mode: "overview",
    pos, lastAvatarPos: pos.clone(), scene, world, cameraTargets: stationCamera, colliders: [], walls: [],
    groundAt: (_x: number, y: number) => y - 1.5, endLiftRide() {}, clearRouteInk() {},
    setOpeningShot: vi.fn(), setMode(mode: string) { this.mode = mode; a.renderHud(); },
    cancelPendingLoad() { a.explorer.clearRoute(); },
    async loadStation(station: StationEntry) {
      Object.assign(this, { station, stationScene: station.key === "yoyogi" ? built : null, phase: "ready" });
      return true;
    },
    events: { onWalkPosition: (x: number, y: number, z: number) => a.onWalkPosition(x, y, z) },
    coreEnvMap: new THREE.Texture(), // no renderer here to make the real one
  });
  a.explorer = ex;
  function stand(platform = 1, mode = "walk") {
    const p = yy.nodes.find(n => n.id === "platform-" + platform)!.position;
    pos.set(p.x, p.z!, -p.y);
    ex.setMode(mode);
    return root.querySelector<HTMLButtonElement>(".rail-launch")!;
  }
  function frame(t: number, service: symbol | null) {
    // No input or rendering. Run Explorer.step with the service changing inside the scene update.
    Object.assign(ex, {
      arrivalBeaconTime: null, routeGroup: world, routeStairCat: new THREE.Vector4(), street: { update() {} },
      camera: new THREE.PerspectiveCamera(), cameraCut: { update() {} }, streetProbe: { at: new THREE.Vector3() },
      avatar: new THREE.Group(), pawShadows: [], interactionController: { state: {} },
      updateLiftPrompt() {}, updateLiftRouteClip() {}, updateGreyboxLegend() {}, placeCamera() {},
      updateStreetProbe() {}, classify() {}, updateZone() {}, updateMinimapYield() {}, stepCatTap() {},
      stepPaws() {}, stepLiftCab() {}, stepAvatarRig() {}, updateShadows() {}, catRidingEscalator: () => false,
    });
    built.update = (_dt, time) => { train.time = time; train.service = service; };
    ex.step(1 / 60, t);
  }
  return { a, ex, home, stop, tokyo, shibuya, stand, root, stationCamera, train, frame, alight };
}
beforeEach(() => {
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {} }));
  HTMLDialogElement.prototype.showModal ??= function () { this.open = true; };
  HTMLDialogElement.prototype.close ??= function () { this.dispatchEvent(new Event("close")); };
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
});
afterEach(() => {
  rides.length = 0;
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

async function atSouthDoor(track: 14 | 15) {
  const shell = mount();
  const { a, ex, home, root } = shell;
  a.s.entries.push(entry("ikebukuro", sj));
  await a.openStation(home);
  Object.assign(ex, { quality: "low", camera: { aspect: 390 / 844 }, bodyYaw: .6 });
  const hall = outward();
  const door = hall.platform(track).points.at(-1)!;
  ex.pos.set(door.x, door.z, -door.y);
  ex.mountSouthWalk(hall, Infinity).update(ex.pos, 0, true);
  ex.setMode("walk");
  ex.events.onWalkPosition(door.x, door.y, door.z);
  const button = root.querySelector<HTMLButtonElement>(".south-board")!;
  expect(button.hidden).toBe(false);
  return { ...shell, button };
}

it.each(["station file", "platform floor"])("keeps a walk and retries Yoyogi 2 after a failed %s", async failure => {
  const { a, ex, button, home, stop } = await atSouthDoor(14);
  const pose = ex.getPose();
  button.click();
  await vi.dynamicImportSettled();
  const [, , , arrive, close] = rides[0]!;
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  try {
    if (failure === "station file") vi.mocked(stop.load).mockRejectedValueOnce(new Error("404 yoyogi/graph"));
    else vi.spyOn(ex, "groundAt").mockReturnValueOnce(null);
    expect(await arrive("yoyogi", "platform-2")).toBe(false);
    expect(a.s.entry).toBe(home);
    expect(a.stationReady).toBe(true);
    expect(ex.getPose()).toEqual(pose);
    expect(ex.southBoardingTrack).toBe(14);
    expect(warn).toHaveBeenCalledOnce();
    expect(warn.mock.calls[0]!.join(" ")).toMatch(failure === "station file"
      ? /yoyogi.*load.*threw.*404 yoyogi\/graph/i : /yoyogi.*walkFromNode.*false/i);
    if (failure === "station file") {
      close();
      expect(ex.currentMode).toBe("walk");
      expect(ex.southWalk.leg.move(ex.pos, .05, 0, 1 / 30)).toBe(true);
      return;
    }
    expect(await arrive("yoyogi", "platform-2")).toBe(true);
    close();
    expect(ex.currentMode).toBe("walk");
    expect(ex.avatarEnu).toEqual(yy.nodes.find(n => n.id === "platform-2")!.position);
  } finally { warn.mockRestore(); }
});

it.each(["tokyo", "shibuya"])("loads only Yoyogi when leaving the %s ride at its first stop", async to => {
  const { a, ex, stop, shibuya, tokyo, root, frame, alight } = mount();
  if (to === "tokyo") {
    a.southThrough = outward();
    ex.mountSouthWalk(a.southThrough, 0);
    const p = a.southThrough.platform(14).points.at(-1)!;
    ex.pos.set(p.x, p.z, -p.y);
    ex.southWalk.leg.update(ex.pos, 0, true);
    await a.startRailRide(undefined, undefined, 14);
  } else {
    await a.chooseRailRide();
    root.querySelector<HTMLButtonElement>('[data-to="shibuya"]')!.click();
    await vi.dynamicImportSettled();
  }
  const [, link, , arrive, close, , canAlight] = rides[0]!;
  expect(link.to).toBe(to);
  const { to: key, arrivalNode } = link.via![0]!.alight!;
  expect(await arrive(key, arrivalNode)).toBe(true);
  expect(stop.load).toHaveBeenCalledOnce();
  expect(tokyo.load).not.toHaveBeenCalled();
  expect(shibuya.load).not.toHaveBeenCalled();
  expect(canAlight!(key, arrivalNode)).toBe(true);
  expect(ex.currentMode).toBe("walk");
  expect(ex.avatarEnu).toEqual(yy.nodes.find(n => n.id === arrivalNode)!.position);
  expect(ex.getPose()?.headingDeg).toBeCloseTo(yy.spawnHeadings![arrivalNode]!);
  expect(ex.setOpeningShot).not.toHaveBeenCalledWith(openingPose);
  expect(ex.southBoardingTrack).toBeNull();
  const button = root.querySelector<HTMLButtonElement>(".rail-launch")!;
  frame(42, null);
  expect(button.hidden).toBe(true);
  expect(alight).not.toHaveBeenCalled();
  close();
  expect(alight).toHaveReturnedWith(42);
  expect(button.hidden).toBe(false);
  a.renderHud();
  frame(73, null);
  expect(button.hidden).toBe(true);
  frame(102, Symbol());
  expect(button.hidden).toBe(false);
  expect(alight).toHaveBeenCalledOnce();
  expect(rides).toHaveLength(1);
});

it("does not offer an absent station or substitute a spawn for a missing platform", async () => {
  const { a, stop, ex } = mount();
  const link = routes.railRides("shinjuku").find(r => r.to === "shibuya")!;
  a.s.entries = a.s.entries.filter(e => e !== stop);
  await a.startRailRide(undefined, link);
  const [, , , arrive, , , canAlight] = rides[0]!;
  expect(canAlight!("yoyogi", "platform-2")).toBe(false);
  a.s.entries.push(stop);
  expect(await arrive("yoyogi", "missing")).toBe(false);
  expect(ex.currentMode).toBe("overview");
});

it("does not restart a train on cancel, failed load or disposal during the arrival sheet", async () => {
  const { a, ex, alight } = mount();
  const link = routes.southPlatformRide(14);
  await a.startRailRide(undefined, link);
  rides[0]![4]();
  expect(alight).not.toHaveBeenCalled();
  await a.startRailRide(undefined, link);
  vi.spyOn(ex, "loadStation").mockResolvedValueOnce(false);
  expect(await rides[1]![3]("yoyogi", "platform-2")).toBe(false);
  rides[1]![4]();
  expect(alight).not.toHaveBeenCalled();
  const next = mount();
  await next.a.startRailRide(undefined, link);
  expect(await rides[2]![3]("yoyogi", "platform-2")).toBe(true);
  next.a.dispose();
  rides[2]![4]();
  expect(next.alight).not.toHaveBeenCalled();

  const released = mount();
  await released.a.startRailRide(undefined, link);
  expect(await rides[3]![3]("yoyogi", "platform-2")).toBe(true);
  rides[3]![4]();
  expect(released.alight).toHaveBeenCalledOnce();
});

it("requires a live walk prompt on click and rejects a changed door or service across both imports", async () => {
  const { a, stop, stand, ex, train, home } = mount();
  await a.openStation(stop);
  expect(stand(1, "overview").hidden).toBe(true);
  const btn = stand();
  expect(btn.hidden).toBe(false);
  train.service = null;
  btn.click();
  await vi.dynamicImportSettled();
  expect(rides).toHaveLength(0);
  train.service = Symbol();
  stand();
  ex.pos.x += 2;
  btn.click();
  await vi.dynamicImportSettled();
  expect(rides).toHaveLength(0);
  stand();
  const pending = a.chooseRailRide();
  ex.pos.y -= 1;
  await pending;
  expect(rides).toHaveLength(0);
  expect(stand().hidden).toBe(false);
  const moving = a.chooseRailRide();
  train.door++;
  a.renderHud();
  await moving;
  expect(rides).toHaveLength(0);
  vi.spyOn(a, "loadRailRoutes").mockResolvedValue(routes);
  const loading = a.chooseRailRide();
  await Promise.resolve();
  train.service = Symbol();
  a.renderHud();
  await loading;
  expect(rides).toHaveLength(0);
  ex.sceneError = "failed";
  expect(stand().hidden).toBe(true);
  ex.sceneError = null;
  a.s.entries = a.s.entries.filter(e => e !== home);
  expect(stand().hidden).toBe(true);
});

it("boards once on 2 via Harajuku, checks the endpoint before leaving and lands at Tokyo 4", async () => {
  const { a, ex, stand, stop, tokyo, root } = mount();
  await a.openStation(stop);
  a.s.entries = a.s.entries.filter(e => e !== tokyo);
  expect(stand(2).hidden).toBe(true);
  a.s.entries.push(tokyo);
  const btn = stand(2);
  expect(btn.hidden).toBe(false);
  expect(btn.textContent).toMatch(/Shibuya/);
  root.querySelector<HTMLButtonElement>(".lang")!.click();
  expect(btn.textContent).toMatch(/渋谷/);
  btn.click();
  btn.click();
  await vi.dynamicImportSettled();
  expect(rides).toHaveLength(1);
  const [, link, , arrive, close] = rides[0]!;
  expect(link).toEqual(routes.yoyogiOnwardRide("platform-2"));
  expect(link.via![0]!.en).toBe("Harajuku");
  expect(link.via!.some(s => s.en === "Yoyogi")).toBe(false);
  expect(await arrive("shinjuku", "platform-15")).toBe(false);
  expect(await arrive("tokyo", "platform-5")).toBe(false);
  expect(a.s.entry).toBe(stop);
  expect(await arrive("tokyo", "platform-4")).toBe(true);
  close();
  expect(ex.avatarEnu).toEqual(tk.nodes.find(n => n.id === "platform-4")!.position);
  expect(a.southThrough).toBeNull();
  expect(btn.textContent).not.toMatch(/渋谷/);
});

it("does not substitute the default spawn if Tokyo 4 is missing", async () => {
  const { a, stop, stand, ex, tokyo } = mount();
  await a.openStation(stop);
  a.s.entries = a.s.entries.filter(e => e !== tokyo).concat(entry("tokyo", sj));
  stand(2).click();
  await vi.dynamicImportSettled();
  expect(rides).toHaveLength(1);
  const walk = vi.spyOn(ex, "walkFromNode");
  expect(await rides[0]![3]("tokyo", "platform-4")).toBe(false);
  expect(walk).not.toHaveBeenCalled();
});

it("returns to the same SouthWalk 15 door, walks inland and releases the hall on station change", async () => {
  const { a, ex, stop, stand, root, stationCamera } = mount();
  await a.openStation(stop);
  const btn = stand();
  expect(btn.textContent).toMatch(/Shinjuku/);
  btn.click();
  await vi.dynamicImportSettled();
  const [, link, , arrive, close] = rides[0]!;
  expect(link).toEqual(routes.yoyogiReturnRide("platform-1"));
  expect(await arrive("tokyo", "platform-4")).toBe(false);
  expect(a.s.entry).toBe(stop);
  expect(await arrive(link.to, link.arrivalNode)).toBe(true);
  close();
  const path = outward().platform(15).points, door = path.at(-1)!, aisle = path.at(-2)!;
  expect(ex.avatarEnu).toEqual({ x: door.x, y: door.y, z: door.z });
  expect(ex.currentMode).toBe("walk");
  expect(ex.southBoardingTrack).toBe(15);
  const { leg } = ex.southWalk;
  expect(leg.group.visible).toBe(true);
  expect(leg.group.children.some((c: THREE.Object3D) => c instanceof THREE.HemisphereLight && c.visible && c.intensity > 0)).toBe(true);
  expect(ex.world.visible).toBe(false);
  expect(ex.cameraTargets).toBe(leg.camera);
  expect(root.querySelector(".guide-provisional-note")?.textContent).toMatch(/illustrative/i);
  expect(ex.yaw).toBeCloseTo(-Math.atan2(aisle.x - door.x, aisle.y - door.y));
  for (let i = 0; i < 12; i++) expect(leg.move(ex.pos, -.08 * Math.sin(ex.yaw), -.08 * Math.cos(ex.yaw), 1 / 30)).toBe(true);
  expect(ex.southBoardingTrack).toBeNull();
  await a.openStation(stop);
  expect(leg.group.parent).toBeNull();
  expect(ex.world.visible).toBe(true);
  expect(ex.cameraTargets).toBe(stationCamera);
  expect(root.querySelector(".south-board")).toBeNull();
});

it("opens the passage to a walker without a route at the B1 north end, and only on the default page", async () => {
  const { ex, home } = mount();
  const inner = ex as unknown as { pos: THREE.Vector3; previewNext: boolean; mode: string; updateSouthWalk(dt: number): void;
    southWalk?: { leg: { inside: boolean; move(p: THREE.Vector3, dx: number, dz: number, dt: number): boolean } } };
  const settle = async () => { inner.updateSouthWalk(0); await new Promise(done => setTimeout(done, 20)); };
  Object.assign(ex, { station: home, mode: "walk", previewNext: false });
  inner.pos.set(-47.57, -7.8, -223);
  await settle();
  expect(inner.southWalk).toBeUndefined();
  inner.previewNext = true;
  inner.pos.set(-47.57, -7.8, -200);
  await settle();
  expect(inner.southWalk).toBeUndefined();
  inner.pos.set(-47.57, -7.8, -223);
  await settle();
  expect(inner.southWalk!.leg.inside).toBe(false);
  // One metre past the junction, along the passage.
  inner.pos.set(-47.645, -7.8, -225);
  inner.updateSouthWalk(0);
  expect(inner.southWalk!.leg.inside).toBe(true);
  expect(ex["world" as never]).toMatchObject({ visible: true });
  ex.clearRoute();
  expect(inner.southWalk).toBeUndefined();
});

it.each(["en", "ja"])("lets a walker without a route board at any open door of 14 and 15 (%s)", async lang => {
  const { a, ex, root } = mount();
  a.s.lang = lang;
  a.s.entries.push(entry("ikebukuro", sj));
  ex.setMode("walk");
  /** A frame of the walk: the hall follows the walker, then the App hears the position. */
  const at = (x: number, y: number, z: number) => {
    ex.pos.set(x, y, z);
    ex.updateSouthWalk(0);
    ex.events.onWalkPosition(x, -z, y);
  };
  const board = () => {
    const b = root.querySelector<HTMLButtonElement>(".south-board");
    return b && !b.hidden ? b : null;
  };
  const note = () => root.querySelector(".guide-provisional-note")?.textContent;
  Object.assign(ex, { station: a.s.entry });
  // The ordinary page opens on the cold-open card, which covers the HUD and stays up for the first steps.
  a.coldOpen = true;
  root.classList.add("cold-opening");
  at(-47.57, -7.8, -223);
  await vi.waitFor(() => expect(ex.southWalk).toBeDefined());
  at(-47.57, -7.8, -223);
  expect(note()).toBeUndefined();
  expect(root.classList.contains("cold-opening")).toBe(true);
  at(-47.645, -7.8, -225);
  at(-47.645, -7.8, -225);
  expect(root.classList.contains("cold-opening")).toBe(false);
  expect(note()).toMatch(lang === "ja" ? /3Dイメージ/ : /illustrative/i);
  expect(board()).toBeNull();
  expect(a.southThrough).toBeNull();

  const everyDoor = async () => {
    for (const no of [14, 15] as const) {
      const points = outward().platform(no).points, door = points.at(-1)!, aisle = points.at(-2)!;
      at(aisle.x, aisle.z, -aisle.y);
      expect(board()).toBeNull();
      at(door.x, door.z, -door.y);
      expect(board()?.textContent).toMatch(no === 14 ? /14.*代々木.*東京|Yoyogi.*Tokyo · 14/ : /15.*池袋|Ikebukuro · 15/);
      at(aisle.x, aisle.z, -aisle.y);
      expect(board()).toBeNull();
      at(door.x, door.z, -door.y);
      rides.length = 0;
      board()!.click();
      await vi.dynamicImportSettled();
      expect(rides).toHaveLength(1);
      expect(rides[0]![1].to).toBe(no === 14 ? "tokyo" : "ikebukuro");
      rides[0]![4]();
    }
  };
  await everyDoor();
  // Cancelling a route while standing there leaves the walker on the platform, not over an overview.
  a.southThrough = outward();
  a.s.lang = lang;
  a.computeRoute();
  expect(a.southThrough).toBeNull();
  expect(ex.currentMode).toBe("walk");
  expect(ex.southWalk.leg.inside).toBe(true);
  expect(note()).toMatch(lang === "ja" ? /3Dイメージ/ : /illustrative/i);
  await everyDoor();
  // Back out of the passage, the station's own HUD returns.
  ex.southWalk.leg.update(ex.pos, 0, false);
  at(-47.57, -7.8, -223);
  expect(note()).toBeUndefined();
  expect(root.querySelector(".south-board")).toBeNull();
  expect(root.querySelector(".rail-launch")).not.toBeNull();
});

it.each([
  [14, "./railRoutes.ts"], [15, "./railRoutes.ts"],
  [14, "./railRideDemo.ts"], [15, "./railRideDemo.ts"],
] as const)("can board again at %i after a missing %s", async (track, chunk) => {
  const { a, ex, root, button } = await atSouthDoor(track);
  a.s.lang = track === 14 ? "ja" : "en";
  const pose = ex.getPose();
  const demo = await import("./railRideDemo.ts");
  const blocked = () => { throw new Error("404 train chunk"); };
  vi.doMock(chunk, blocked);
  vi.doMock("./railRideDemo.ts?retry", () => demo);
  try {
    button.click();
    await vi.dynamicImportSettled();
    expect(root.querySelector(".toast.show")?.textContent).toMatch(track === 14
      ? /電車.*読み込めません.*もう一度.*再読み込み/ : /load the train.*try again.*refresh/i);
    expect(ex.getPose()).toEqual(pose);
    expect(ex.southBoardingTrack).toBe(track);
    expect(button.disabled).toBe(false);
    expect(rides).toHaveLength(0);
    button.click();
    await vi.dynamicImportSettled();
    expect(rides).toHaveLength(1);
    expect(rides[0]![1]).toEqual(routes.southPlatformRide(track));
  } finally {
    vi.doUnmock("./railRoutes.ts");
    vi.doMock("./railRideDemo.ts", () => demo);
    vi.doUnmock("./railRideDemo.ts?retry");
  }
});

/** The guide door on a South track and the unit direction across it towards the car (renderer coordinates). */
function doorForward(track: 14 | 15) {
  const path = outward().platform(track).points, door = path.at(-1)!, foot = path.at(-2)!;
  const dir = { x: door.x - foot.x, z: foot.y - door.y };
  const m = Math.hypot(dir.x, dir.z);
  return { door, dir: { x: dir.x / m, z: dir.z / m } };
}

it("walks across the track 15 lip within 4.7 seconds at five rendered frames per second", async () => {
  const { ex } = await atSouthDoor(15);
  ex.pos.set(56.889, 1.1, -345.472);
  Object.assign(ex, {
    yaw: -1.495432617408777, presentationDeferred: true,
    timer: { update() {}, getDelta: () => .2, getElapsed: () => 0 },
    input: { consumeLook: () => ({}), move: () => ({ x: 0, y: 1 }) },
    applyWalkLook() {}, publishInteraction() {}, interactionController: { update() {} },
    render() {},
    step(dt: number) {
      ex.events.onWalkPosition(ex.pos.x, -ex.pos.z, ex.pos.y);
      ex.stepWalk(dt);
    },
  });
  for (let i = 0; i < 23; i++) ex.frame();
  await vi.dynamicImportSettled();
  expect(rides).toHaveLength(1);
  expect(rides[0]![1].to).toBe("ikebukuro");
});

it("starts the track 15 ride on a step through the open door, under way and staying aboard, with no click", async () => {
  const { a, ex, button, root } = await atSouthDoor(15);
  const { leg } = ex.southWalk;
  const { door, dir } = doorForward(15);
  const doorW = S.from(door.x, -door.y)[1];
  const doorIndex = southFlight(15).doors.findIndex(d => Math.abs(d - doorW) < 1e-6);
  expect(doorIndex).toBeGreaterThanOrEqual(0);
  const pos = ex.pos.clone();
  for (let i = 0; i < 40; i++) {
    expect(leg.move(pos, dir.x * .08, dir.z * .08, 1 / 30)).toBe(true);
    ex.events.onWalkPosition(pos.x, -pos.z, pos.y);
  }
  await vi.dynamicImportSettled();
  expect(rides).toHaveLength(1);
  const [host, link, lang, , , , , boarded, underWay, autoBoard] = rides[0]!;
  expect(host).toBe(root);
  expect(lang).toBe("en");
  expect(link).toEqual(routes.southPlatformRide(15));
  expect(link.to).toBe("ikebukuro");
  expect(link.via?.map(v => v.en)).toEqual(["Shin-Okubo", "Takadanobaba", "Mejiro"]);
  expect(link.arrivalNode).toBe("jr-island-7-8");
  expect(boarded).toEqual({ track: 15, door: doorIndex, service: leg.service });
  expect(underWay).toBe(true);
  expect(autoBoard).toBe(true);
  expect(a.boarded).toEqual(boarded);
  expect(button.hidden).toBe(false);
  rides[0]![4]();
});

it("boards at 15 on very short manual steps across the open door lip, after landing on the lip", async () => {
  const { ex } = await atSouthDoor(15);
  const { leg } = ex.southWalk;
  const { dir } = doorForward(15);
  const pos = ex.pos.clone();
  const step = (len: number) => {
    expect(leg.move(pos, dir.x * len, dir.z * len, 1 / 30)).toBe(true);
    ex.events.onWalkPosition(pos.x, -pos.z, pos.y);
  };
  // The guide door stands 2.6 m from the island axis and the lip at 4.3 m: 1.7 m to cross.
  // 138 steps of ~12.3 mm land on the lip before the next step crosses into the car.
  const lip = 4.3 - 2.6, n = Math.round(lip / .0123), small = lip / n;
  for (let i = 0; i < n - 1; i++) step(small);
  await vi.dynamicImportSettled();
  expect(rides).toHaveLength(0);
  // Idle and backward then forward on the platform do not board.
  ex.events.onWalkPosition(pos.x, -pos.z, pos.y);
  step(-small);
  step(small);
  await vi.dynamicImportSettled();
  expect(rides).toHaveLength(0);
  // Land on the lip, then cross with one more short forward step.
  step(small);
  step(small);
  await vi.dynamicImportSettled();
  expect(rides).toHaveLength(1);
  const [, link, , , , , , , underWay, autoBoard] = rides[0]!;
  expect(link).toEqual(routes.southPlatformRide(15));
  expect(underWay).toBe(true);
  expect(autoBoard).toBe(true);
  rides[0]![4]();
});

it("does not board at 15 beside the door or at the closed car side between doors", async () => {
  const { ex } = await atSouthDoor(15);
  const { leg } = ex.southWalk;
  const { dir } = doorForward(15);
  const pos = ex.pos.clone();
  const walk = (dx: number, dz: number, n: number) => {
    for (let i = 0; i < n; i++) {
      expect(leg.move(pos, dx, dz, 1 / 30)).toBe(true);
      ex.events.onWalkPosition(pos.x, -pos.z, pos.y);
    }
  };
  // Along the platform beside the train, parallel to it.
  walk(-dir.z * .08, dir.x * .08, 10);
  await vi.dynamicImportSettled();
  expect(rides).toHaveLength(0);
  // Straight at the closed car side halfway between two open doors.
  const { t, island, doors } = southFlight(15);
  const wMid = (doors[0]! + doors[1]!) / 2;
  const [mx, mz] = S.to(island.u + t.side * 2.6, wMid);
  pos.set(mx, Y.platform, mz);
  ex.events.onWalkPosition(pos.x, -pos.z, pos.y);
  walk(dir.x * .08, dir.z * .08, 40);
  await vi.dynamicImportSettled();
  expect(rides).toHaveLength(0);
  expect(pos.y).toBeCloseTo(Y.platform, 3);
  const [u] = S.from(pos.x, pos.z);
  expect((u - island.u) * t.side).toBeLessThan(HALF + 1e-6);
  expect(ex.currentMode).toBe("walk");
});

it("does not board at 15 when the standing train is replaced before the ride starts", async () => {
  const { a, ex } = await atSouthDoor(15);
  const { leg } = ex.southWalk;
  const { dir } = doorForward(15);
  const pos = ex.pos.clone();
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const loadRoutes = a.loadRailRoutes, loadDemo = a.loadRailRideDemo;
  a.loadRailRoutes = async () => { await gate; return loadRoutes(); };
  a.loadRailRideDemo = async () => { await gate; return loadDemo(); };
  for (let i = 0; i < 40; i++) {
    expect(leg.move(pos, dir.x * .08, dir.z * .08, 1 / 30)).toBe(true);
    ex.events.onWalkPosition(pos.x, -pos.z, pos.y);
  }
  await vi.dynamicImportSettled();
  expect(rides).toHaveLength(0);
  expect(a.railRideLoading).toBe(true);
  // The train at the doors is replaced while the ride chunks load.
  const fresh = ex.mountSouthWalk(outward(), Infinity);
  fresh.update(ex.pos, 0, true);
  expect(typeof fresh.service).toBe("symbol");
  expect(fresh.service).not.toBe(leg.service);
  expect(ex.southBoardingTrack).toBe(15);
  release();
  await vi.dynamicImportSettled();
  expect(a.railRideLoading).toBe(false);
  expect(rides).toHaveLength(0);
  expect(a.railRide).toBeNull();
});

it("keeps track 14 on its button: a step through the open 14 doorway starts no ride", async () => {
  const { ex } = await atSouthDoor(14);
  const { leg } = ex.southWalk;
  const { dir } = doorForward(14);
  const pos = ex.pos.clone();
  for (let i = 0; i < 40; i++) {
    expect(leg.move(pos, dir.x * .08, dir.z * .08, 1 / 30)).toBe(true);
    ex.events.onWalkPosition(pos.x, -pos.z, pos.y);
  }
  await vi.dynamicImportSettled();
  expect(rides).toHaveLength(0);
  expect(pos.y).toBeCloseTo(Y.train, 3);
  expect(ex.southBoardingTrack).toBe(14);
  expect(ex.currentMode).toBe("walk");
});

it("sets a rider leaving 15 early beside the same door on the platform and does not board again", async () => {
  const { a, ex } = await atSouthDoor(15);
  const { leg } = ex.southWalk;
  const { door, dir } = doorForward(15);
  const usedW = S.from(door.x, -door.y)[1];
  const pos = ex.pos.clone();
  for (let i = 0; i < 40; i++) {
    expect(leg.move(pos, dir.x * .08, dir.z * .08, 1 / 30)).toBe(true);
    ex.events.onWalkPosition(pos.x, -pos.z, pos.y);
  }
  await vi.dynamicImportSettled();
  expect(rides).toHaveLength(1);
  const [, , , , close, , , boarded] = rides[0]!;
  expect(boarded).toMatchObject({ track: 15 });
  close();
  await vi.dynamicImportSettled();
  expect(a.railRide).toBeNull();
  expect(ex.currentMode).toBe("walk");
  // Beside the same doorway on the platform, never in the car wall or on the track.
  const { t, island } = southFlight(15);
  const enu = ex.avatarEnu;
  expect(enu.z).toBeCloseTo(Y.platform, 3);
  const [u, w] = S.from(ex.pos.x, ex.pos.z);
  expect((u - island.u) * t.side).toBeCloseTo(2.6, 2);
  expect(Math.abs(w - usedW)).toBeLessThanOrEqual(.3);
  // Facing in along the aisle towards the stairs.
  const stair = island.u + (STAIR[0] + STAIR[1]) / 2;
  const [ax, az] = S.to(stair, w);
  expect(ex.yaw).toBeCloseTo(-Math.atan2(ax - enu.x, -az - enu.y));
  // The first frames after being set down do not board again.
  ex.events.onWalkPosition(enu.x, enu.y, enu.z);
  ex.events.onWalkPosition(enu.x, enu.y, enu.z);
  await vi.dynamicImportSettled();
  expect(rides).toHaveLength(1);
  expect(a.railRide).toBeNull();
});

/** The real Explorer's opening-shot state machine, kept by the fake that has no camera. */
function holdOpeningShot(ex: Explorer) {
  let held: unknown = null;
  const set = vi.fn((origin: string | typeof openingPose | null) => { held = origin === null ? null : origin; });
  ex.setOpeningShot = set;
  Object.defineProperty(ex, "openingShot", { configurable: true, get: () => held });
  return { held: () => held };
}

it("returns to the follow camera when the track 14 ride arrives at Yoyogi platform 2", async () => {
  const { a, ex, stop, shibuya, tokyo } = mount();
  const shot = holdOpeningShot(ex);
  a.southThrough = outward();
  ex.mountSouthWalk(a.southThrough, 0);
  const p = a.southThrough.platform(14).points.at(-1)!;
  ex.pos.set(p.x, p.z, -p.y);
  ex.southWalk.leg.update(ex.pos, 0, true);
  await a.startRailRide(undefined, undefined, 14);
  const [, link, , arrive, close] = rides[0]!;
  expect(link.via![0]!.alight).toEqual({ to: "yoyogi", arrivalNode: "platform-2" });
  expect(await arrive("yoyogi", "platform-2")).toBe(true);
  expect(stop.load).toHaveBeenCalledOnce();
  expect(tokyo.load).not.toHaveBeenCalled();
  expect(shibuya.load).not.toHaveBeenCalled();
  expect(ex.currentMode).toBe("walk");
  expect(ex.avatarEnu).toEqual(yy.nodes.find(n => n.id === "platform-2")!.position);
  expect(ex.openingShot).toBeNull();
  expect(shot.held()).toBeNull();
  expect(ex.setOpeningShot).toHaveBeenLastCalledWith(null);
  close();
});

it("keeps Yoyogi's opening pose when the station is opened directly at its start", async () => {
  const { a, ex, stop } = mount();
  const shot = holdOpeningShot(ex);
  vi.spyOn(ex, "walkFrom").mockReturnValue(true);
  const open = a.openStation as unknown as (entry: StationEntry, from: string | null, to: string | null, fromRide: false, jump: undefined, fresh: boolean) => Promise<void>;
  await open.call(a, stop, null, null, false, undefined, true);
  expect(ex.setOpeningShot).toHaveBeenCalledWith(openingPose);
  expect(ex.openingShot).toBe(openingPose);
  expect(shot.held()).toBe(openingPose);
  expect(ex.setOpeningShot).toHaveBeenLastCalledWith(openingPose);
});

it("also leaves the follow camera on the ride into Shinjuku platform 15", async () => {
  const { a, ex, stop, stand } = mount();
  const shot = holdOpeningShot(ex);
  await a.openStation(stop);
  stand(1, "overview");
  stand().click();
  await vi.dynamicImportSettled();
  const [, ride, , arrive, close] = rides[0]!;
  expect(ride).toEqual(routes.yoyogiReturnRide("platform-1"));
  (ex as unknown as { walkFromSouthTrain(walk: unknown): boolean }).walkFromSouthTrain = () => true;
  expect(await arrive(ride.to, ride.arrivalNode)).toBe(true);
  expect(ride.to).toBe("shinjuku");
  expect(ride.arrivalNode).toBe("platform-15");
  expect(ex.currentMode).toBe("walk");
  expect(ex.openingShot).toBeNull();
  expect(shot.held()).toBeNull();
  expect(ex.setOpeningShot).not.toHaveBeenCalledWith(openingPose);
  close();
});

it("shows a polite waiting hint at closed Yoyogi doors and hides it when doors open or on leaving", async () => {
  const { a, ex, stop, home, tokyo, stand, root, train, frame } = mount();
  await a.openStation(stop);
  train.service = null;
  const btn = stand(1);
  const wait = root.querySelector<HTMLElement>(".rail-wait")!;
  expect(btn.hidden).toBe(true);
  expect(wait.hidden).toBe(false);
  expect(wait.getAttribute("role")).toBe("status");
  expect(wait.getAttribute("aria-live")).toBe("polite");
  expect(wait.textContent).toMatch(/Track 1.*Wait/i);

  // Language switch updates the waiting hint in place.
  root.querySelector<HTMLButtonElement>(".lang")!.click();
  expect(wait.hidden).toBe(false);
  expect(wait.textContent).toMatch(/1番線.*新宿.*お待ちください/);

  // Platform 2 also hints while its train doors are closed.
  stand(2);
  expect(btn.hidden).toBe(true);
  expect(wait.hidden).toBe(false);
  expect(wait.textContent).toMatch(/2番線.*渋谷.*お待ちください/);

  // When doors open, the boarding button replaces the waiting hint.
  frame(60, Symbol());
  expect(btn.hidden).toBe(false);
  expect(wait.hidden).toBe(true);

  // Closing again restores the waiting hint; overview, stepping away, or missing destination hides it.
  frame(91, null);
  expect(btn.hidden).toBe(true);
  expect(wait.hidden).toBe(false);
  ex.setMode("overview");
  expect(wait.hidden).toBe(true);
  stand(1, "walk");
  expect(wait.hidden).toBe(false);
  ex.pos.x += 2;
  a.onWalkPosition(ex.pos.x, -ex.pos.z, ex.pos.y);
  expect(wait.hidden).toBe(true);
  stand(1, "walk");
  a.s.entries = a.s.entries.filter(e => e !== home);
  a.renderHud();
  expect(wait.hidden).toBe(true);
  a.s.entries = a.s.entries.filter(e => e !== tokyo);
  stand(2, "walk");
  expect(wait.hidden).toBe(true);
});
