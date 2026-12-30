// @vitest-environment jsdom
import * as THREE from "three";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { parseStationFiles, type StationBundle } from "@gteki/schema";
import kjStation from "../../../../pilots/koenji/gteki/station.json" with { type: "json" };
import kjGraph from "../../../../pilots/koenji/gteki/graph.json" with { type: "json" };
import kjPois from "../../../../pilots/koenji/gteki/pois.json" with { type: "json" };
import sjStation from "../../../../stations/shinjuku/gteki/station.json" with { type: "json" };
import sjGraph from "../../../../stations/shinjuku/gteki/graph.json" with { type: "json" };
import sjPois from "../../../../stations/shinjuku/gteki/pois.json" with { type: "json" };
import sjTenants from "../../../../stations/shinjuku/gteki/tenants.json" with { type: "json" };
import { rapidDoors, type RapidDoor } from "../../../../pilots/koenji/scene/rapid-line.ts";
import { Explorer } from "../explorer/explorer.ts";
import type { StationEntry } from "../registry.ts";
import { App } from "./app.ts";

vi.mock("../registry.ts", () => ({ PRIVATE_BUILD: false, StationLoadError: class extends Error {} }));

const kj = parseStationFiles(kjStation, kjGraph, kjPois).bundle!;
const sj = parseStationFiles(sjStation, sjGraph, sjPois, sjTenants).bundle!;
function entry(key: string, bundle: StationBundle): StationEntry {
  return { key, label: key, synthetic: false, loadDirectory: async () => bundle,
    load: vi.fn(async () => ({ key, bundle, issues: [], scene: null,
      sceneImportError: null, assetUrls: new Map() })) };
}
type Boarding = { track: number; door: number; service: string };
type Shell = {
  s: { entries: StationEntry[]; entry: StationEntry; lang: string };
  stationReady: boolean; explorer: Explorer;
  layout(): void; renderHud(): void; refreshAll(): void; openStation(e: StationEntry): Promise<void>;
  onWalkPosition(x: number, y: number, z: number): void;
  boardPrompt: Boarding | null; boarded: Boarding | null; dispose(): void;
};

function mount() {
  const root = document.createElement("div");
  document.body.append(root);
  const a = new App(root) as unknown as Shell;
  const home = entry("shinjuku", sj), stop = entry("koenji", kj);
  Object.assign(a.s, { lang: "en", entries: [home, stop], entry: home });
  a.layout();
  a.stationReady = true;
  vi.spyOn(a, "refreshAll").mockImplementation(() => {});
  const pos = new THREE.Vector3(), scene = new THREE.Scene(), world = new THREE.Group();
  const stationCamera = [world];
  // The scene's boarding hook, driven by one track's train doors: opening from the platform edge.
  const train = { ready: false, track: 4 as 3 | 4, phase: "open", service: "stop-1" };
  const boardingAt = ({ x, y, z }: { x: number; y: number; z: number }) => {
    if (!train.ready || train.phase !== "open" || Math.abs(z - 8) > 1) return null;
    const door = rapidDoors.find(d => d.track === train.track && Math.abs(d.x - x) <= 0.65 &&
      Math.abs(-y - (d.z + d.stepOff.facing.z * 0.6)) <= 0.5);
    return door ? { track: door.track, door: door.index, service: train.service } : null;
  };
  const built = { root: world, boardingAt };
  const ex = Object.assign(Object.create(Explorer.prototype), {
    station: {}, previewNext: true, catAvatar: true, camera: { aspect: .5 }, mode: "overview", tier: "run",
    pos, lastAvatarPos: pos.clone(), scene, world, cameraTargets: stationCamera, colliders: [], walls: [],
    groundAt: (_x: number, y: number) => y - 1.5, endLiftRide() {}, clearRouteInk() {},
    setOpeningShot: vi.fn(), setMode(mode: string) { this.mode = mode; a.renderHud(); },
    cancelPendingLoad() { a.explorer.clearRoute(); },
    async loadStation(station: StationEntry) {
      Object.assign(this, { station, stationScene: station.key === "koenji" ? built : null, phase: "ready" });
      return true;
    },
    events: { onWalkPosition: (x: number, y: number, z: number) => a.onWalkPosition(x, y, z) },
    coreEnvMap: new THREE.Texture(), // no renderer here to make the real one
  });
  a.explorer = ex;
  const doors = { 4: rapidDoors.find(d => d.track === 4)!, 3: rapidDoors.find(d => d.track === 3)! };
  /** Stands the walker inward metres from the edge at a door and publishes the walk position. */
  function stand(door: RapidDoor, mode = "walk", inward = 0.6, dx = 0) {
    const z = door.z + door.stepOff.facing.z * inward;
    ex.pos.set(door.x + dx, 8, z);
    ex.setMode(mode);
    ex.events.onWalkPosition(door.x + dx, -z, 8);
    return root.querySelector<HTMLButtonElement>(".rail-launch")!;
  }
  return { a, ex, root, train, home, stop, doors, stand };
}

beforeEach(() => {
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {} }));
  HTMLDialogElement.prototype.showModal ??= function () { this.open = true; };
  HTMLDialogElement.prototype.close ??= function () { this.dispatchEvent(new Event("close")); };
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
});
afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

it.each(["en", "ja"])("offers boarding at a fully open platform 4 door, labelled for Shinjuku (%s)", async lang => {
  const { a, train, stop, doors, stand } = mount();
  a.s.lang = lang;
  await a.openStation(stop);
  train.ready = true; train.track = 4; train.phase = "open"; train.service = "stop-1";
  const btn = stand(doors[4]);
  expect(btn.hidden).toBe(false);
  expect(btn.textContent).toMatch(lang === "ja" ? /新宿/ : /Shinjuku/);
  expect(btn.textContent).toMatch(/4/);
});

it("never offers boarding at platform 3, away from a door, while not fully open, before loading, or outside walk mode", async () => {
  const { a, train, stop, doors, stand } = mount();
  await a.openStation(stop);
  train.ready = false; train.track = 4; train.phase = "open"; train.service = "stop-1";
  expect(stand(doors[4]).hidden, "before the trains load").toBe(true);
  train.ready = true; train.track = 3; train.service = "3:stop-1";
  expect(stand(doors[3]).hidden, "platform 3").toBe(true);
  train.track = 4; train.service = "stop-1";
  expect(stand(doors[4], "walk", 0.6, 1.5).hidden, "beside a door").toBe(true);
  expect(stand(doors[4], "walk", 2).hidden, "steps back from the edge").toBe(true);
  for (const phase of ["opening", "closing", "closed", "away"]) {
    train.phase = phase;
    expect(stand(doors[4]).hidden, phase).toBe(true);
  }
  train.phase = "open";
  for (const mode of ["overview", "guide"]) expect(stand(doors[4], mode).hidden, mode).toBe(true);
  expect(stand(doors[4]).hidden).toBe(false);
});

it("removes the offer on stepping back or closing, ignores a late press and records the board", async () => {
  const { a, ex, root, train, stop, doors, stand } = mount();
  await a.openStation(stop);
  train.ready = true; train.track = 4; train.phase = "open"; train.service = "stop-1";
  const door = doors[4], btn = stand(door), pose = ex.pos.clone();
  expect(btn.hidden).toBe(false);
  // A valid press records which track, door and service were boarded and leaves the walker where they stand.
  btn.click();
  await vi.dynamicImportSettled();
  expect(a.boarded).toEqual({ track: 4, door: door.index, service: "stop-1" });
  expect(ex.pos.toArray()).toEqual(pose.toArray());
  expect(ex.currentMode).toBe("walk");
  expect(root.querySelector(".toast.show")).toBeNull();
  // Controls still work.
  ex.setMode("overview");
  expect(btn.hidden).toBe(true);
  expect(stand(door).hidden).toBe(false);
  // Stepping back removes the offer.
  expect(stand(door, "walk", 2).hidden).toBe(true);
  expect(stand(door).hidden).toBe(false);
  // Doors start to close: the offer disappears, and a press after that does nothing.
  train.phase = "closing";
  const z = door.z + door.stepOff.facing.z * 0.6;
  ex.pos.set(door.x, 8, z);
  ex.events.onWalkPosition(door.x, -z, 8);
  expect(btn.hidden).toBe(true);
  btn.click();
  await vi.dynamicImportSettled();
  expect(a.boarded).toEqual({ track: 4, door: door.index, service: "stop-1" });
  expect(ex.pos.toArray()).toEqual(pose.toArray());
  expect(ex.currentMode).toBe("walk");
  expect(root.querySelector(".toast.show")).toBeNull();
  // The next open train brings the offer back with its own service.
  train.phase = "open"; train.service = "stop-2";
  ex.events.onWalkPosition(door.x, -z, 8);
  expect(btn.hidden).toBe(false);
  expect(a.boardPrompt).toEqual({ track: 4, door: door.index, service: "stop-2" });
});