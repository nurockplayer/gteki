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
import type { LoadedStation, StationEntry } from "../registry.ts";
import { App } from "./app.ts";
import type { RailRideDemo } from "./railRideDemo.ts";

vi.mock("../registry.ts", () => ({ PRIVATE_BUILD: false, StationLoadError: class extends Error {} }));
// Leave the real SouthWalk transform, collision, lights, camera and door checks in place.
vi.mock("../grand/station.ts", async original => ({ ...await original<object>(), buildSouthHall: () => {
  const hall = new THREE.Group(), trains = new THREE.Group(); trains.name = "south-trains";
  hall.add(trains);
  return hall;
} }));
vi.mock("../explorer/southLink.ts", async original => ({ ...await original<object>(), buildSouthLink: () => new THREE.Group() }));
// Keep the real south walk but skip fetching the train shells in jsdom.
vi.mock("../grand/southWalk.ts", async original => ({ ...await original<object>(), southBodies: async () => true }));
type Ride = ConstructorParameters<typeof RailRideDemo>;
const rides: Ride[] = [];
vi.mock("./railRideDemo.ts", () => ({ RailRideDemo: class {
  constructor(...args: Ride) { rides.push(args); }
  dispose() {}
} }));

const kj = parseStationFiles(kjStation, kjGraph, kjPois).bundle!;
const sj = parseStationFiles(sjStation, sjGraph, sjPois, sjTenants).bundle!;
function entry(key: string, bundle: StationBundle): StationEntry {
  return { key, label: key, synthetic: false, loadDirectory: async () => bundle,
    load: vi.fn(async () => ({ key, bundle, issues: [], scene: null,
      sceneImportError: null, assetUrls: new Map() })) };
}
type Boarding = { track: number; door: number; car: number; service: string };
type Shell = {
  s: { entries: StationEntry[]; entry: StationEntry; lang: string; loaded: LoadedStation | null };
  stationReady: boolean; explorer: Explorer; railRide: unknown; railRideLoading: boolean; southThrough: unknown;
  loadRailRoutes: () => Promise<typeof import("./railRoutes.ts")>;
  loadRailRideDemo: () => Promise<typeof import("./railRideDemo.ts")>;
  layout(): void; renderHud(): void; refreshAll(): void; openStation(e: StationEntry): Promise<void>;
  startRailRide(walk?: undefined, chosen?: Ride[1]): Promise<void>;
  onWalkPosition(x: number, y: number, z: number): void;
  boardPrompt: Boarding | null; boarded: Boarding | null; dispose(): void;
};
function loadedStation(key: string, bundle: StationBundle, sceneImportError: string | null = null): LoadedStation {
  return { key, bundle, issues: [], scene: null, sceneImportError, assetUrls: new Map() };
}
function deferred<T>() {
  let resolve!: (value: T) => void, reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}
function watchUnhandledRejections() {
  const seen: unknown[] = [];
  const on = (reason: unknown) => { seen.push(reason); };
  process.on("unhandledRejection", on);
  return { seen, stop: () => process.off("unhandledRejection", on) };
}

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
    return door ? { track: door.track, door: door.index, car: door.car, service: train.service } : null;
  };
  const aboardAt = ({ x, y, z }: { x: number; y: number; z: number }) => {
    if (!train.ready || train.track !== 4 || train.phase !== "closed" || Math.abs(z - 8.06) > 0.5) return null;
    const rz = -y; // renderer z
    if (rz > -12.4 || rz < -14.7) return null;
    const door = rapidDoors.filter(d => d.track === 4).reduce((a, b) => Math.abs(b.x - x) < Math.abs(a.x - x) ? b : a);
    return { track: 4, door: door.index, car: door.car, service: train.service };
  };
  const stepOffAt = ({ track, door }: { track: number; door: number }) => {
    const hit = rapidDoors.find(d => d.track === track && d.index === door);
    if (!hit) return null;
    const s = hit.stepOff;
    return { x: hit.x, y: -s.z, z: s.y, headingDeg: Math.atan2(s.facing.x, -s.facing.z) * 180 / Math.PI };
  };
  const built = { root: world, boardingAt, aboardAt, stepOffAt };
  const ex = Object.assign(Object.create(Explorer.prototype), {
    station: {}, previewNext: true, catAvatar: true, camera: { aspect: .5 }, mode: "overview", tier: "run", bodyYaw: 0,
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
  /** Stands the walker inside the car `depth` metres from the edge at a door and publishes the walk position. */
  function inside(door: RapidDoor, depth = 0.6) {
    const z = door.z - door.stepOff.facing.z * depth;
    ex.pos.set(door.x, 8.06, z);
    ex.setMode("walk");
    ex.events.onWalkPosition(door.x, -z, 8.06);
    return root.querySelector<HTMLButtonElement>(".rail-launch")!;
  }
  return { a, ex, root, train, home, stop, doors, stand, inside };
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
  // A valid press records which track, door, car and service were boarded and starts the ride.
  btn.click();
  await vi.dynamicImportSettled();
  expect(a.boarded).toEqual({ track: 4, door: door.index, car: door.car, service: "stop-1" });
  expect(rides).toHaveLength(1);
  expect(ex.pos.toArray()).toEqual(pose.toArray());
  expect(ex.currentMode).toBe("walk");
  expect(root.querySelector(".toast.show")).toBeNull();
  rides[0]![4](); // close the ride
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
  expect(a.boarded).toEqual({ track: 4, door: door.index, car: door.car, service: "stop-1" });
  expect(rides).toHaveLength(1);
  expect(ex.pos.toArray()).toEqual(pose.toArray());
  expect(ex.currentMode).toBe("walk");
  expect(root.querySelector(".toast.show")).toBeNull();
  // The next open train brings the offer back with its own service.
  train.phase = "open"; train.service = "stop-2";
  ex.events.onWalkPosition(door.x, -z, 8);
  expect(btn.hidden).toBe(false);
  expect(a.boardPrompt).toEqual({ track: 4, door: door.index, car: door.car, service: "stop-2" });
});

it("starts one Chuo Rapid ride through Nakano from an open platform 4 door, carrying the car and door", async () => {
  const { a, ex, root, train, stop, stand } = mount();
  await a.openStation(stop);
  train.ready = true; train.track = 4; train.phase = "open"; train.service = "stop-1";
  const door = rapidDoors.find(d => d.track === 4 && d.index === 32)!; // car 8, on the modelled South platform
  const btn = stand(door);
  const pose = ex.pos.clone();
  expect(btn.hidden).toBe(false);
  btn.click();
  btn.click(); // a double press starts one ride
  await vi.dynamicImportSettled();
  expect(rides).toHaveLength(1);
  const [host, link, lang, , , , , boarded, underWay, autoBoard] = rides[0]!;
  expect(host).toBe(root);
  expect(link).toMatchObject({ from: "koenji", to: "shinjuku", lineId: "jr-chuo-rapid", arrivalNode: "platform-8" });
  expect(link!.via?.map(s => [s.ja, s.en])).toEqual([["中野", "Nakano"]]);
  expect(link!.via?.some(s => s.alight)).toBeFalsy();
  expect(lang).toBe("en");
  expect(boarded).toEqual({ track: 4, door: door.index, car: door.car, service: "stop-1" });
  expect(underWay).toBeUndefined();
  expect(autoBoard).toBeUndefined();
  expect(btn.hidden).toBe(true);
  expect(ex.pos.toArray()).toEqual(pose.toArray());
});

it("starts no ride for a press once the doors start closing, or a press raced by closing", async () => {
  const { a, train, stop, doors, stand } = mount();
  await a.openStation(stop);
  train.ready = true; train.track = 4; train.phase = "open"; train.service = "stop-1";
  const door = doors[4];
  train.phase = "closing";
  const btn = stand(door);
  expect(btn.hidden).toBe(true);
  btn.click();
  await vi.dynamicImportSettled();
  expect(rides).toHaveLength(0);
  expect(a.boarded).toBeNull();
  train.phase = "open";
  expect(stand(door).hidden).toBe(false);
  btn.click();
  train.phase = "closing";
  await vi.dynamicImportSettled();
  expect(rides).toHaveLength(0);
  expect(a.railRide).toBeNull();
  expect(a.railRideLoading).toBe(false);
});

it("lands on Shinjuku platform 8 beside the boarded door, on its walkable floor with camera and controls", async () => {
  const { a, ex, train, stop, stand } = mount();
  await a.openStation(stop);
  train.ready = true; train.track = 4; train.phase = "open"; train.service = "stop-1";
  const door = rapidDoors.find(d => d.track === 4 && d.index === 32)!; // car 8 door on platform 8's floor
  const btn = stand(door);
  btn.click();
  await vi.dynamicImportSettled();
  expect(rides).toHaveLength(1);
  const [, link, , arrive, , , , boarded] = rides[0]!;
  expect(link!.to).toBe("shinjuku");
  expect(boarded).toEqual({ track: 4, door: door.index, car: door.car, service: "stop-1" });
  // The simple E233 doors need a 2D canvas, which jsdom does not draw.
  const ctx: unknown = new Proxy(function () {}, { get: (_, k) => k === "then" ? undefined : ctx, apply: () => ctx, set: () => true });
  const drawing = vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(ctx as never);
  try {
    expect(await arrive("shinjuku", "platform-8", boarded)).toBe(true);
  } finally {
    drawing.mockRestore();
  }
  expect(a.s.entry.key).toBe("shinjuku");
  const plan = await import("../grand/plan.ts");
  const t8 = plan.trackNo(8), flight = plan.southFlight(8);
  const fullDoors = plan.carCentres(t8).flatMap((c, i, all) =>
    plan.doorOffsets(t8.line, plan.carEnd(i, all.length)).map(d => c + d));
  const w = fullDoors[door.index]!;
  expect(flight.doors).toContain(w);
  const [x, z] = plan.S.to(flight.island.u + flight.t.side * 2.6, w);
  expect(ex.pos.x).toBeCloseTo(x);
  expect(ex.pos.z).toBeCloseTo(z);
  expect(ex.pos.y).toBeCloseTo(plan.Y.platform);
  const leg = ex.southWalk.leg;
  expect(leg.inside).toBe(true);
  expect(leg.group.visible).toBe(true);
  expect(leg.walled).toBe(true);
  expect(ex.world.visible).toBe(false);
  expect(ex.cameraTargets).toBe(leg.camera);
  expect(ex.currentMode).toBe("walk");
  // An E233 stands at platform 8 with the boarded door open behind the player, and no ride button yet.
  expect(leg.group.getObjectByName("south-e233")).toBeDefined();
  expect(leg.boarding(ex.pos)).toBeNull();
  expect(leg.boardingAt(ex.pos)).toEqual({ track: 8, door: door.index, car: door.car, service: expect.any(String) });
  // Walk from the platform into that car and back.
  const [ax, az] = plan.S.to(0, 0), [bx, bz] = plan.S.to(flight.t.side, 0), d = Math.hypot(bx - ax, bz - az);
  const across = () => (plan.S.from(ex.pos.x, ex.pos.z)[0] - flight.island.u) * flight.t.side;
  for (let i = 0; i < 40; i++) expect(leg.move(ex.pos, ((bx - ax) / d) * 0.08, ((bz - az) / d) * 0.08, 0)).toBe(true);
  expect(across()).toBeGreaterThan(5.2);
  expect(ex.pos.y).toBeCloseTo(plan.Y.train, 3);
  for (let i = 0; i < 40; i++) expect(leg.move(ex.pos, -((bx - ax) / d) * 0.08, -((bz - az) / d) * 0.08, 0)).toBe(true);
  expect(across()).toBeLessThan(2.8);
  expect(ex.pos.y).toBeCloseTo(plan.Y.platform, 3);
  // Controls work on the platform floor.
  const before = ex.pos.clone();
  expect(leg.move(ex.pos, 0.1, 0, 1 / 60)).toBe(true);
  expect(ex.pos.distanceTo(before)).toBeGreaterThan(0.09);
});

it("lands at every open platform 8 door facing the way to the foot of the 7/8 stairs", async () => {
  const plan = await import("../grand/plan.ts");
  const t8 = plan.trackNo(8), flight = plan.southFlight(8);
  const axis = flight.island.u, uDoor = axis + flight.t.side * 2.6;
  const uStair = axis + (plan.STAIR[0] + plan.STAIR[1]) / 2, wFoot = flight.flight.w0;
  const fullDoors = plan.carCentres(t8).flatMap((c, i, all) =>
    plan.doorOffsets(t8.line, plan.carEnd(i, all.length)).map(d => c + d));
  expect(flight.doors).toHaveLength(6);
  const ctx: unknown = new Proxy(function () {}, { get: (_, k) => k === "then" ? undefined : ctx, apply: () => ctx, set: () => true });
  const drawing = vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(ctx as never);
  try {
    for (const w of flight.doors) {
      const index = fullDoors.findIndex(x => Math.abs(x - w) < 1e-6);
      const door = rapidDoors.find(d => d.track === 4 && d.index === index);
      expect(door, `rapid door at platform 8 w ${w}`).toBeDefined();
      const { a, ex, root, train, stop, stand } = mount();
      await a.openStation(stop);
      train.ready = true; train.track = 4; train.phase = "open"; train.service = "stop-1";
      const btn = stand(door!);
      btn.click();
      await vi.dynamicImportSettled();
      const [, , , arrive, , , , boarded] = rides.at(-1)!;
      expect(await arrive("shinjuku", "platform-8", boarded)).toBe(true);
      // The way from the door to the stair foot: straight across when the line to the foot stays clear of the
      // stair well; from a door beside the flight (past its foot along +w) back along the platform to the foot.
      const side = axis + plan.WELL[0], k = (side - uDoor) / (uStair - uDoor);
      const wSide = w + k * (wFoot - w);
      const beside = k > 0 && k < 1 && wSide > wFoot + 1e-6 && wSide < flight.flight.w1;
      const aim = beside ? { u: uDoor, w: wFoot } : { u: uStair, w: wFoot };
      const [x0, z0] = plan.S.to(uDoor, w), [x1, z1] = plan.S.to(aim.u, aim.w);
      const dx = x1 - x0, dz = z1 - z0, d = Math.hypot(dx, dz);
      const fx = -Math.sin(ex.bodyYaw), fz = -Math.cos(ex.bodyYaw);
      expect(fx * dx / d + fz * dz / d, `landing facing from the door at w ${w}`).toBeGreaterThan(0.999);
      root.remove(); rides.length = 0;
    }
  } finally {
    drawing.mockRestore();
  }
});

it("starts one ride already under way when the platform 4 train's doors have closed with the player inside it", async () => {
  const { a, root, train, stop, inside } = mount();
  await a.openStation(stop);
  train.ready = true; train.track = 4; train.phase = "closed"; train.service = "stop-7";
  const door = rapidDoors.find(d => d.track === 4 && d.index === 32)!; // car 8, on the modelled South platform
  const btn = inside(door);
  await vi.dynamicImportSettled();
  expect(rides).toHaveLength(1);
  const [host, link, lang, , , , , boarded, underWay, autoBoard] = rides[0]!;
  expect(host).toBe(root);
  expect(link).toMatchObject({ from: "koenji", to: "shinjuku", lineId: "jr-chuo-rapid", arrivalNode: "platform-8" });
  expect(lang).toBe("en");
  expect(boarded).toEqual({ track: 4, door: door.index, car: door.car, service: "stop-7" });
  expect(underWay).toBe(true);
  expect(autoBoard).toBe(true);
  expect(a.boarded).toEqual({ track: 4, door: door.index, car: door.car, service: "stop-7" });
  expect(btn.hidden).toBe(true);
  // Further frames inside the same closed train start no second ride, with no press.
  inside(door);
  await vi.dynamicImportSettled();
  expect(rides).toHaveLength(1);
});

it("starts no ride from the platform beside the door through a full cycle or when stepping out before closing", async () => {
  const { a, ex, train, stop, doors, stand, inside } = mount();
  await a.openStation(stop);
  train.ready = true; train.track = 4; train.service = "stop-1";
  const door = doors[4];
  for (const phase of ["stopped", "opening", "open", "closing", "closed", "leaving", "away", "approach"] as const) {
    train.phase = phase;
    stand(door);
    await vi.dynamicImportSettled();
  }
  expect(rides).toHaveLength(0);
  expect(a.boarded).toBeNull();
  // Inside while the doors are open, stepping out onto the platform before they close: no ride.
  train.phase = "open";
  inside(door);
  await vi.dynamicImportSettled();
  expect(rides).toHaveLength(0);
  train.phase = "closing";
  stand(door);
  train.phase = "closed";
  stand(door);
  await vi.dynamicImportSettled();
  expect(rides).toHaveLength(0);
  expect(a.boarded).toBeNull();
  expect(ex.currentMode).toBe("walk");
});

it("starts the automatic ride when the chunks arrive after the train has left the closed doors", async () => {
  const { a, train, stop, inside } = mount();
  await a.openStation(stop);
  train.ready = true; train.track = 4; train.phase = "closed"; train.service = "stop-7";
  const door = rapidDoors.find(d => d.track === 4 && d.index === 32)!; // car 8, on the modelled South platform
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const routes = a.loadRailRoutes, demo = a.loadRailRideDemo;
  a.loadRailRoutes = async () => { await gate; return routes(); };
  a.loadRailRideDemo = async () => { await gate; return demo(); };
  inside(door);
  await vi.dynamicImportSettled();
  expect(rides).toHaveLength(0);
  // Ten seconds later the doors have shut and the train is already leaving.
  train.phase = "leaving";
  release();
  await vi.dynamicImportSettled();
  expect(a.railRideLoading).toBe(false);
  expect(rides).toHaveLength(1);
  const [, link, , , , , , boarded, underWay, autoBoard] = rides[0]!;
  expect(link).toMatchObject({ from: "koenji", to: "shinjuku", lineId: "jr-chuo-rapid", arrivalNode: "platform-8" });
  expect(boarded).toEqual({ track: 4, door: door.index, car: door.car, service: "stop-7" });
  expect(underWay).toBe(true);
  expect(autoBoard).toBe(true);
  // One ride for this train.
  inside(door);
  await vi.dynamicImportSettled();
  expect(rides).toHaveLength(1);
});

it.each(["routes", "demo"] as const)("gets the load error and stands on platform 4 beside the door when the %s chunk fails", async which => {
  const { a, ex, root, train, stop, inside } = mount();
  await a.openStation(stop);
  train.ready = true; train.track = 4; train.phase = "closed"; train.service = "stop-7";
  const door = rapidDoors.find(d => d.track === 4 && d.index === 32)!;
  if (which === "routes") a.loadRailRoutes = async () => { train.phase = "leaving"; throw new Error("404 railRoutes"); };
  else a.loadRailRideDemo = async () => { train.phase = "leaving"; throw new Error("404 railRideDemo"); };
  inside(door);
  await vi.dynamicImportSettled();
  expect(rides).toHaveLength(0);
  expect(a.railRideLoading).toBe(false);
  expect(root.querySelector(".toast.show")?.textContent).toMatch(/load the train demo/i);
  expect(ex.currentMode).toBe("walk");
  expect(ex.getPose()).toMatchObject({ east: door.x, north: -door.stepOff.z, up: door.stepOff.y, mode: "walk" });
});

it.each(["closed", "leaving"] as const)("sets the rider on platform 4 beside the door when the automatic ride closes before arrival (%s)", async phase => {
  const { a, ex, train, stop, inside } = mount();
  await a.openStation(stop);
  train.ready = true; train.track = 4; train.phase = "closed"; train.service = "stop-7";
  const door = rapidDoors.find(d => d.track === 4 && d.index === 32)!;
  inside(door);
  await vi.dynamicImportSettled();
  expect(rides).toHaveLength(1);
  train.phase = phase;
  rides[0]![4](); // Exit or Escape closes the ride
  expect(a.railRide).toBeNull();
  expect(ex.currentMode).toBe("walk");
  expect(ex.getPose()).toMatchObject({ east: door.x, north: -door.stepOff.z, up: door.stepOff.y, mode: "walk" });
  // Frames on the platform start no second ride for this train.
  a.onWalkPosition(door.x, -door.stepOff.z, door.stepOff.y);
  await vi.dynamicImportSettled();
  expect(rides).toHaveLength(1);
});

it("sets the rider on platform 4 beside the door when the automatic ride closes after a failed Shinjuku load", async () => {
  const { a, ex, train, stop, inside, home } = mount();
  await a.openStation(stop);
  train.ready = true; train.track = 4; train.phase = "closed"; train.service = "stop-7";
  const door = rapidDoors.find(d => d.track === 4 && d.index === 32)!;
  // The background load and the arrival retry both fail.
  vi.mocked(home.load).mockRejectedValueOnce(new Error("404 shinjuku/graph")).mockRejectedValueOnce(new Error("404 shinjuku/graph"));
  inside(door);
  await vi.dynamicImportSettled();
  expect(rides).toHaveLength(1);
  const [, , , arrive, close] = rides[0]!;
  train.phase = "leaving";
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  try {
    expect(await arrive("shinjuku", "platform-8", { track: 4, door: door.index, car: door.car, service: "stop-7" })).toBe(false);
    close();
    expect(a.railRide).toBeNull();
    expect(ex.currentMode).toBe("walk");
    expect(ex.getPose()).toMatchObject({ east: door.x, north: -door.stepOff.z, up: door.stepOff.y, mode: "walk" });
  } finally { warn.mockRestore(); }
});

it.each(["station file", "platform floor"] as const)("returns to Koenji platform 4 when Shinjuku fails (%s), keeps walking and boards the next open train", async failure => {
  const { a, ex, train, stop, stand } = mount();
  await a.openStation(stop);
  train.ready = true; train.track = 4; train.phase = "open"; train.service = "stop-1";
  const door = rapidDoors.find(d => d.track === 4 && d.index === 32)!;
  const btn = stand(door);
  const pose = ex.getPose();
  const home = a.s.entries[0]!; // Shinjuku
  // A station-file failure fails both the background load and the arrival retry.
  if (failure === "station file") vi.mocked(home.load).mockRejectedValueOnce(new Error("404 shinjuku/graph")).mockRejectedValueOnce(new Error("404 shinjuku/graph"));
  btn.click();
  await vi.dynamicImportSettled();
  expect(rides).toHaveLength(1);
  const [, , , arrive, close, , , boarded] = rides[0]!;
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  try {
    if (failure === "platform floor") vi.spyOn(ex, "walkFromSouthFloor").mockReturnValueOnce(false);
    expect(await arrive("shinjuku", "platform-8", boarded)).toBe(false);
    expect(a.s.entry).toBe(stop);
    expect(a.stationReady).toBe(true);
    expect(ex.getPose()).toEqual(pose);
    expect(ex.currentMode).toBe("walk");
    expect(a.s.entry.key).toBe("koenji");
    expect(warn).toHaveBeenCalled();
    close();
    expect(a.railRide).toBeNull();
    expect(ex.currentMode).toBe("walk");
    // The walker is still at the platform 4 door and the next open train can be boarded.
    train.service = "stop-2";
    const next = stand(door);
    expect(next.hidden).toBe(false);
    next.click();
    await vi.dynamicImportSettled();
    expect(rides).toHaveLength(2);
    expect(rides[1]![7]).toEqual({ track: 4, door: door.index, car: door.car, service: "stop-2" });
  } finally { warn.mockRestore(); }
});

it("starts loading Shinjuku once the Koenji ride starts and reuses that in-flight load on arrival", async () => {
  const { a, ex, train, stop, home, doors, stand } = mount();
  await a.openStation(stop);
  const loaded = loadedStation("shinjuku", sj);
  const pending = deferred<LoadedStation>();
  vi.mocked(home.load).mockReset().mockReturnValue(pending.promise);
  train.ready = true; train.track = 4; train.phase = "open"; train.service = "stop-1";
  const door = doors[4], btn = stand(door);
  btn.click();
  await vi.dynamicImportSettled();
  expect(rides).toHaveLength(1);
  expect(home.load).toHaveBeenCalledTimes(1);
  expect(home.load).toHaveBeenCalledWith(true, undefined);
  const [, , , arrive, , , , boarded] = rides[0]!;
  vi.spyOn(ex, "walkFromSouthFloor").mockReturnValue(true);
  let settled = false;
  const attempt = arrive("shinjuku", "platform-8", boarded).then((ok: boolean) => { settled = true; return ok; });
  await Promise.resolve();
  await Promise.resolve();
  expect(settled).toBe(false);
  expect(home.load).toHaveBeenCalledTimes(1);
  pending.resolve(loaded);
  expect(await attempt).toBe(true);
  expect(home.load).toHaveBeenCalledTimes(1);
  expect(a.s.entry).toBe(home);
  expect(a.s.loaded?.key).toBe("shinjuku");
  expect(a.stationReady).toBe(true);
});

it("handles a failed background destination load with no unhandled rejection and retries it on arrival", async () => {
  const { a, ex, train, stop, home, doors, stand } = mount();
  await a.openStation(stop);
  const loaded = loadedStation("shinjuku", sj);
  const pending = deferred<LoadedStation>();
  vi.mocked(home.load).mockReset().mockReturnValueOnce(pending.promise).mockResolvedValueOnce(loaded);
  const unhandled = watchUnhandledRejections();
  try {
    train.ready = true; train.track = 4; train.phase = "open"; train.service = "stop-1";
    const door = doors[4], btn = stand(door);
    btn.click();
    await vi.dynamicImportSettled();
    expect(rides).toHaveLength(1);
    expect(home.load).toHaveBeenCalledTimes(1);
    pending.reject(new Error("404 shinjuku/graph"));
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(unhandled.seen).toEqual([]);
    vi.spyOn(ex, "walkFromSouthFloor").mockReturnValue(true);
    const [, , , arrive, , , , boarded] = rides[0]!;
    expect(await arrive("shinjuku", "platform-8", boarded)).toBe(true);
    expect(home.load).toHaveBeenCalledTimes(2);
    expect(home.load).toHaveBeenNthCalledWith(2, true, undefined);
    expect(a.s.entry).toBe(home);
  } finally { unhandled.stop(); }
});

it("keeps the loaded destination for a retry after a late arrival failure", async () => {
  const { a, ex, train, stop, home, doors, stand } = mount();
  await a.openStation(stop);
  const loaded = loadedStation("shinjuku", sj);
  vi.mocked(home.load).mockReset().mockResolvedValue(loaded);
  train.ready = true; train.track = 4; train.phase = "open"; train.service = "stop-1";
  const door = doors[4], btn = stand(door);
  btn.click();
  await vi.dynamicImportSettled();
  expect(rides).toHaveLength(1);
  expect(home.load).toHaveBeenCalledTimes(1);
  const walk = vi.spyOn(ex, "walkFromSouthFloor").mockReturnValueOnce(false).mockReturnValue(true);
  const [, , , arrive, , , , boarded] = rides[0]!;
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  try {
    expect(await arrive("shinjuku", "platform-8", boarded)).toBe(false);
    expect(a.s.entry).toBe(stop);
    expect(a.stationReady).toBe(true);
    expect(ex.currentMode).toBe("walk");
    expect(home.load).toHaveBeenCalledTimes(1);
    expect(await arrive("shinjuku", "platform-8", boarded)).toBe(true);
    expect(home.load).toHaveBeenCalledTimes(1);
    expect(walk).toHaveBeenCalled();
    expect(a.s.entry).toBe(home);
  } finally { warn.mockRestore(); }
});

it("keeps the scene import error on arrival and loads again on retry", async () => {
  const { a, ex, train, stop, home, doors, stand } = mount();
  await a.openStation(stop);
  const broken = loadedStation("shinjuku", sj, "scene module failed"), loaded = loadedStation("shinjuku", sj);
  vi.mocked(home.load).mockReset().mockResolvedValueOnce(broken).mockResolvedValueOnce(loaded);
  train.ready = true; train.track = 4; train.phase = "open"; train.service = "stop-1";
  const door = doors[4], btn = stand(door);
  btn.click();
  await vi.dynamicImportSettled();
  expect(rides).toHaveLength(1);
  expect(home.load).toHaveBeenCalledTimes(1);
  vi.spyOn(ex, "walkFromSouthFloor").mockReturnValue(true);
  const [, , , arrive, , , , boarded] = rides[0]!;
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  try {
    expect(await arrive("shinjuku", "platform-8", boarded)).toBe(false);
    expect(home.load).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls.join(" ")).toMatch(/scene import threw.*scene module failed/i);
    expect(a.s.entry).toBe(stop);
    expect(await arrive("shinjuku", "platform-8", boarded)).toBe(true);
    expect(home.load).toHaveBeenCalledTimes(2);
    expect(a.s.entry).toBe(home);
  } finally { warn.mockRestore(); }
});

it("loads the actual arrival station when it differs from the preloaded one", async () => {
  const { a, ex, home, stop } = mount();
  const ikebukuro = entry("ikebukuro", sj);
  a.s.entries.push(ikebukuro);
  const loadedIke = loadedStation("ikebukuro", sj), loadedKj = loadedStation("koenji", kj);
  vi.mocked(ikebukuro.load).mockReset().mockResolvedValue(loadedIke);
  vi.mocked(stop.load).mockReset().mockResolvedValue(loadedKj);
  const link = (await a.loadRailRoutes()).southPlatformRide(15);
  await a.startRailRide(undefined, link);
  await vi.dynamicImportSettled();
  expect(rides).toHaveLength(1);
  expect(ikebukuro.load).toHaveBeenCalledTimes(1);
  expect(ikebukuro.load).toHaveBeenCalledWith(true, undefined);
  const [, , , arrive] = rides[0]!;
  vi.spyOn(ex, "walkFromNode").mockReturnValue(true);
  const arrivalNode = kj.nodes[0]!.id;
  expect(await arrive("koenji", arrivalNode)).toBe(true);
  expect(stop.load).toHaveBeenCalledTimes(1);
  expect(stop.load).toHaveBeenCalledWith(true, undefined);
  expect(ikebukuro.load).toHaveBeenCalledTimes(1);
  expect(a.s.entry).toBe(stop);
});

it("cancels a pending destination load without side effects and starts a fresh load next ride", async () => {
  const { a, ex, train, stop, home, doors, stand } = mount();
  await a.openStation(stop);
  const loaded = loadedStation("shinjuku", sj);
  const pending = deferred<LoadedStation>();
  vi.mocked(home.load).mockReset().mockReturnValueOnce(pending.promise).mockResolvedValue(loaded);
  const unhandled = watchUnhandledRejections();
  try {
    train.ready = true; train.track = 4; train.phase = "open"; train.service = "stop-1";
    const door = doors[4], btn = stand(door);
    btn.click();
    await vi.dynamicImportSettled();
    expect(rides).toHaveLength(1);
    expect(home.load).toHaveBeenCalledTimes(1);
    const loadStation = vi.spyOn(ex, "loadStation");
    const [, , , arrive, close] = rides[0]!;
    close();
    expect(a.railRide).toBeNull();
    expect(await arrive("shinjuku", "platform-8", undefined)).toBe(false);
    pending.reject(new Error("cancelled load"));
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(unhandled.seen).toEqual([]);
    expect(loadStation).not.toHaveBeenCalled();
    expect(a.s.entry).toBe(stop);
    expect(a.stationReady).toBe(true);
    expect(home.load).toHaveBeenCalledTimes(1);
    train.service = "stop-2";
    const next = stand(door);
    expect(next.hidden).toBe(false);
    next.click();
    await vi.dynamicImportSettled();
    expect(rides).toHaveLength(2);
    expect(home.load).toHaveBeenCalledTimes(2);
    rides[1]![4]();
  } finally { unhandled.stop(); }
});

it("drops a pending destination load on a station switch without touching the new station", async () => {
  const { a, ex, train, stop, home, doors, stand } = mount();
  await a.openStation(stop);
  const loaded = loadedStation("shinjuku", sj);
  const pending = deferred<LoadedStation>();
  vi.mocked(home.load).mockReset().mockReturnValueOnce(pending.promise).mockResolvedValue(loaded);
  const unhandled = watchUnhandledRejections();
  try {
    train.ready = true; train.track = 4; train.phase = "open"; train.service = "stop-1";
    const door = doors[4], btn = stand(door);
    btn.click();
    await vi.dynamicImportSettled();
    expect(rides).toHaveLength(1);
    expect(home.load).toHaveBeenCalledTimes(1);
    const ride = a.railRide;
    const arrive = rides[0]![3];
    await a.openStation(stop);
    expect(a.railRide).toBeNull();
    const loadStation = vi.spyOn(ex, "loadStation");
    pending.resolve(loaded);
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(unhandled.seen).toEqual([]);
    expect(loadStation).not.toHaveBeenCalled();
    expect(a.s.entry).toBe(stop);
    expect(a.s.loaded?.key).toBe("koenji");
    expect(a.stationReady).toBe(true);
    expect(await arrive("shinjuku", "platform-8", undefined)).toBe(false);
    expect(ride).not.toBe(a.railRide);
    expect(home.load).toHaveBeenCalledTimes(1);
  } finally { unhandled.stop(); }
});
