// @vitest-environment jsdom
import * as THREE from "three";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { parseStationFiles, type StationBundle } from "@gteki/schema";
import { nodeDisplayZ } from "@gteki/navigation";
import sjStation from "../../../../stations/shinjuku/gteki/station.json" with { type: "json" };
import sjGraph from "../../../../stations/shinjuku/gteki/graph.json" with { type: "json" };
import sjPois from "../../../../stations/shinjuku/gteki/pois.json" with { type: "json" };
import sjTenants from "../../../../stations/shinjuku/gteki/tenants.json" with { type: "json" };
import yyStation from "../../../../stations/yoyogi/gteki/station.json" with { type: "json" };
import yyGraph from "../../../../stations/yoyogi/gteki/graph.json" with { type: "json" };
import yyPois from "../../../../stations/yoyogi/gteki/pois.json" with { type: "json" };
import { openingPose } from "../../../../stations/yoyogi/gteki/scene.ts";
import { Explorer } from "../explorer/explorer.ts";
import { southWalk } from "../grand/southWalk.ts";
import type { StationEntry } from "../registry.ts";
import { App } from "./app.ts";
import type { RailRideDemo } from "./railRideDemo.ts";
import * as routes from "./railRoutes.ts";
import { stationCrossing } from "./stationCrossing.ts";

vi.mock("../registry.ts", () => ({ PRIVATE_BUILD: false, StationLoadError: class extends Error {} }));
// Leave the real SouthWalk transform, collision, lights, camera and door checks in place.
vi.mock("../grand/station.ts", () => ({ buildSouthHall: () => new THREE.Group() }));
type Ride = ConstructorParameters<typeof RailRideDemo>;
const rides: Ride[] = [];
vi.mock("./railRideDemo.ts", () => ({ RailRideDemo: class {
  constructor(...args: Ride) { rides.push(args); }
  dispose() {}
} }));

const sj = parseStationFiles(sjStation, sjGraph, sjPois, sjTenants).bundle!;
const yy = parseStationFiles(yyStation, yyGraph, yyPois).bundle!;
function outward() {
  const crossing = stationCrossing("shinjuku", sj)!;
  const gate = sj.nodes.find(n => n.id === crossing.node)!;
  const height = nodeDisplayZ(gate, sj.floors.find(f => f.id === gate.floorId));
  return southWalk({ ...gate.position, z: height.z, zKnown: height.known, floorId: gate.floorId, stepIndex: 0 }, crossing.heading, 1, false);
}
function entry(key: string, bundle: StationBundle): StationEntry {
  return { key, label: key, synthetic: false, loadDirectory: async () => bundle,
    load: vi.fn(async () => ({ key, bundle, issues: [], scene: key === "yoyogi" ? { openingPose, buildScene: vi.fn() } : null,
      sceneImportError: null, assetUrls: new Map() })) };
}
type Shell = {
  s: { entries: StationEntry[]; entry: StationEntry; lang: string };
  stationReady: boolean; explorer: Explorer; southThrough: ReturnType<typeof southWalk>;
  layout(): void; renderHud(): void; refreshAll(): void; openStation(e: StationEntry): Promise<void>;
  startRailRide(walk?: undefined, chosen?: Ride[1], track?: 14): Promise<void>;
  chooseRailRide(): Promise<void>;
};

function mount() {
  const root = document.createElement("div");
  document.body.append(root);
  const a = new App(root) as unknown as Shell;
  const home = entry("shinjuku", sj), stop = entry("yoyogi", yy);
  const tokyo = entry("tokyo", sj), shibuya = entry("shibuya", sj);
  Object.assign(a.s, { lang: "en", entries: [home, stop, tokyo, shibuya], entry: home });
  a.layout();
  a.stationReady = true;
  vi.spyOn(a, "refreshAll").mockImplementation(() => {});
  const pos = new THREE.Vector3(), scene = new THREE.Scene(), world = new THREE.Group();
  const stationCamera = [world];
  const ex = Object.assign(Object.create(Explorer.prototype), {
    station: {}, previewNext: true, catAvatar: true, camera: { aspect: .5 }, mode: "overview",
    pos, lastAvatarPos: pos.clone(), scene, world, cameraTargets: stationCamera, colliders: [], walls: [],
    groundAt: (_x: number, y: number) => y - 1.5, endLiftRide() {}, clearRouteInk() {},
    setOpeningShot: vi.fn(), setMode(mode: string) { this.mode = mode; a.renderHud(); },
    cancelPendingLoad() { a.explorer.clearRoute(); }, loadStation: async () => true,
  });
  a.explorer = ex;
  const door = yy.nodes.find(n => n.id === "platform-1")!.position;
  function stand(dx = 0, dz = 0, mode = "walk") {
    pos.set(door.x + dx, door.z! + dz, -door.y);
    ex.setMode(mode);
    return root.querySelector<HTMLButtonElement>(".rail-launch")!;
  }
  return { a, ex, home, stop, tokyo, shibuya, stand, root, stationCamera };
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

it.each(["tokyo", "shibuya"])("loads only Yoyogi when leaving the %s ride at its first stop", async to => {
  const { a, ex, stop, shibuya, tokyo, root } = mount();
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
  const [, link, , arrive, , , canAlight] = rides[0]!;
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
  expect(ex.setOpeningShot).toHaveBeenCalledWith(openingPose);
  expect(root.querySelector<HTMLButtonElement>(".rail-launch")!.hidden).toBe(true);
  expect(ex.southBoardingTrack).toBeNull();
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

it("checks the return door on foot, on click and after loading routes", async () => {
  const { a, stop, stand, ex } = mount();
  await a.openStation(stop);
  expect(stand(1.5, .75).hidden).toBe(false);
  expect(stand(1.51).hidden).toBe(true);
  expect(stand(0, -.76).hidden).toBe(true);
  expect(stand(0, -4).hidden).toBe(true);
  expect(stand(0, 0, "overview").hidden).toBe(true);
  const btn = stand();
  expect(btn.hidden).toBe(false);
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
});

it("returns to the same SouthWalk 15 door, walks inland and releases the hall on station change", async () => {
  const { a, ex, stop, stand, root, stationCamera } = mount();
  await a.openStation(stop);
  stand().click();
  await vi.dynamicImportSettled();
  const [, link, , arrive, close] = rides[0]!;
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
