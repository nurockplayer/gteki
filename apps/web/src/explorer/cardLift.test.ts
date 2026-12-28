// @vitest-environment jsdom
// The loading card's lift (#2442): App's own frame loop over the real station pieces that arrive after the walk starts.
import { readFileSync } from "node:fs";
import * as THREE from "three";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { SceneContext, StationScene } from "@gteki/scene-api";
import { streamHeroZones } from "@gteki/scene-api/hero-zones";
import { mountRailChunks, type RailBuilder, type RailLane } from "@gteki/scene-api/rail-registry";
import { parseStationFiles } from "@gteki/schema";
import { b1HeroZone } from "../../../../stations/shinjuku/scene/b1-lightmap.ts";
import { buildRailScene, railBundle } from "../../../../stations/ikebukuro/scene/rail.ts";
import { App } from "../ui/app.ts";
import { dressShinjukuProps } from "./astraShinjukuDress.ts";
import { catAvatarFixture } from "./avatarGlb.fixture.ts";
import { createAvatarRig } from "./avatarSelection.ts";
import { Explorer } from "./explorer.ts";

vi.mock("../registry.ts", () => ({ PRIVATE_BUILD: false }));

const FRAME = 16;
/** The existing limit from the start of the walk to the lift (FrameReadiness). */
const LIMIT = 3000;
/** A 2D context that draws nothing. */
const ink = new Proxy({}, {
  get: (_, key) => key === "measureText" ? (() => ({ width: 10 })) : (() => ({ addColorStop() {} })),
  set: () => true,
}) as never;
let now = 0;
let queue: FrameRequestCallback[] = [];

beforeEach(() => {
  now = 0;
  queue = [];
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => queue.push(callback));
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(ink);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

/** A landing with its card up, on the real App loop and the real Explorer's lift state. */
function landing() {
  const explorer = Object.assign(Object.create(Explorer.prototype), {
    latePieces: new Set(), cardUp: true, phase: "ready", setOpeningShot() {},
  });
  const root = document.createElement("div");
  document.body.append(root);
  const app = Object.assign(new App(root), { coldOpen: true, coldStation: "shinjuku", explorer }) as unknown as { layout(): void; bootWalkAt: number | null };
  app.layout();
  const card = root.querySelector<HTMLElement>(".boot-card")!;
  return {
    explorer,
    lifted: () => card.classList.contains("lifting"),
    walk: () => { app.bootWalkAt = now; },
    frame() { now += FRAME; for (const callback of queue.splice(0)) callback(now); },
    ctx: (rest: object) => ({ THREE, previewNext: true, enuToRenderer: ({ x, y, z }: THREE.Vector3Like) => [x, z, -y],
      holdLift: (piece: Promise<unknown>) => explorer.holdLift(piece), ...rest }) as unknown as SceneContext,
  };
}
type Landing = ReturnType<typeof landing>;
const frames = (at: Landing, count: number) => { for (let i = 0; i < count; i++) at.frame(); };

/** Shinjuku's B1 floor light, requested by the walker at gate 1; `loadGlb` decides when it arrives. */
function b1Floor(at: Landing, loadGlb: () => Promise<unknown>) {
  const level = new THREE.Group();
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(200, 400).rotateX(-Math.PI / 2).translate(-45, -7.8, -178), new THREE.MeshStandardMaterial({ name: "mat.floor" }));
  floor.name = "walkable";
  level.add(floor);
  const ctx = at.ctx({ loadGlb, loadTexture: async () => new THREE.Texture() });
  const scene = streamHeroZones(ctx, { root: level, walkable: [] } as unknown as StationScene, [b1HeroZone(ctx, level)]);
  scene.approach!(new THREE.Vector3(-45.93, -7.8, -178.07));
  return level;
}
const b1Glb = () => {
  const scene = new THREE.Group(), projection = new THREE.Object3D();
  projection.userData.projection = { origin: [0, 0], span: [1, 1], inset: 0, ceilingHeight: 0 };
  return { scene: scene.add(projection) };
};

it("holds the lift for Shinjuku's late B1 floor light", async () => {
  const at = landing();
  let arrive!: (glb: unknown) => void;
  const level = b1Floor(at, () => new Promise((resolve) => { arrive = resolve; }));
  at.walk();
  frames(at, 60);
  expect(at.lifted(), "the floor is still dark").toBe(false);
  arrive(b1Glb());
  await vi.waitFor(() => expect(level.userData.b1Cycles).toBe(true));
  frames(at, 8);
  expect(at.lifted()).toBe(true);
  expect(now).toBeLessThan(LIMIT);
});

it("holds the lift for the walk data behind Shinjuku's posters", async () => {
  const at = landing();
  const root = new THREE.Group();
  dressShinjukuProps(root, (piece) => at.explorer.holdLift(piece));
  at.walk();
  frames(at, 60);
  expect(at.lifted(), "no poster yet").toBe(false);
  await vi.waitFor(() => expect(root.getObjectByName("astra-dress-ready")).toBeTruthy(), { timeout: 20_000 });
  frames(at, 8);
  expect(at.lifted()).toBe(true);
}, 30_000);

it("holds the lift for the JR stairs behind Ikebukuro's Central 2 gates", async () => {
  const at = landing();
  const read = (file: string) => JSON.parse(readFileSync(`stations/ikebukuro/gteki/${file}.json`, "utf8"));
  const parsed = parseStationFiles(read("station"), read("graph"), read("pois"));
  if (!parsed.ok) throw new Error("Ikebukuro bundle failed to parse");
  const bundle = railBundle(parsed.bundle);
  const root = new THREE.Group();
  const scene = await buildRailScene(at.ctx({ bundle }), async () => ({ root, walkable: [] }) as unknown as StationScene);
  const { x, y, z } = bundle.nodes.find((node) => node.id === "c_g2")!.position;
  scene.approach!(new THREE.Vector3(x, z!, -y));
  at.walk();
  frames(at, 60);
  expect(at.lifted(), "no stairs yet").toBe(false);
  await vi.waitFor(() => expect(root.children.length).toBeGreaterThan(0), { timeout: 20_000 });
  frames(at, 8);
  expect(at.lifted()).toBe(true);
}, 30_000);

it("lifts at once when a piece fails, and at the existing limit when it never arrives", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const failed = landing();
  b1Floor(failed, () => Promise.reject(new Error("offline")));
  failed.walk();
  await vi.waitFor(() => expect(console.error).toHaveBeenCalled());
  frames(failed, 8);
  expect(failed.lifted()).toBe(true);

  const never = landing();
  b1Floor(never, () => new Promise(() => {}));
  const start = now;
  never.walk();
  while (now + FRAME < start + LIMIT) never.frame();
  expect(never.lifted()).toBe(false);
  never.frame();
  expect(never.lifted()).toBe(true);
});

it("keeps the cat standing under the card and sits it 4 s after the lift", async () => {
  const at = landing();
  const asset = catAvatarFixture();
  const rig = createAvatarRig({ quality: "low", kind: "cat", loader: { loadAsync: async () => asset } });
  await rig.loadGlb();
  Object.assign(at.explorer, { avatarRig: rig, mode: "walk", catRidingEscalator: () => false });
  const run = (until: () => boolean) => {
    while (!until()) {
      at.frame();
      at.explorer.stepAvatarRig(FRAME / 1000, 0);
    }
  };
  const [idle, sit] = [0.1, 0.5];
  run(() => now >= 10_000);
  at.walk();
  run(at.lifted);
  const lift = now;
  expect(asset.spine.rotation.z).toBeCloseTo(idle);
  run(() => now >= lift + 3900);
  expect(asset.spine.rotation.z).toBeCloseTo(idle);
  run(() => now >= lift + 4400);
  expect(asset.spine.rotation.z).toBeCloseTo(sit);
  rig.dispose();
});

it("mounts the delayed Ikebukuro JR floor before placing a passenger on the 7/8 island", async () => {
  const at = landing(), root = new THREE.Group();
  const read = (file: string) => JSON.parse(readFileSync(`stations/ikebukuro/gteki/${file}.json`, "utf8"));
  const parsed = parseStationFiles(read("station"), read("graph"), read("pois"));
  if (!parsed.ok) throw new Error("Ikebukuro bundle failed to parse");
  const bundle = railBundle(parsed.bundle);
  at.explorer.stationScene = await buildRailScene(at.ctx({ bundle }), async () => ({ root, walkable: [] }) as unknown as StationScene);
  at.explorer.walkFromNode = vi.fn(() => root.children.length > 0);
  expect(await at.explorer.walkFromTrain(bundle, "jr-island-7-8", 0)).toBe(true);
  expect(at.explorer.walkFromNode).toHaveBeenCalledWith(bundle, "jr-island-7-8", 0, "railArrival");
}, 30_000);

it("waits for an already streaming JR island before alighting", async () => {
  const at = landing(), root = new THREE.Group();
  const read = (file: string) => JSON.parse(readFileSync(`stations/ikebukuro/gteki/${file}.json`, "utf8"));
  const parsed = parseStationFiles(read("station"), read("graph"), read("pois"));
  if (!parsed.ok) throw new Error("Ikebukuro bundle failed to parse");
  const bundle = railBundle(parsed.bundle);
  const scene = await buildRailScene(at.ctx({ bundle }), async () => ({ root, walkable: [] }) as unknown as StationScene);
  at.explorer.stationScene = scene;
  at.explorer.walkFromNode = vi.fn(() => root.children.length > 0);
  const { x, y, z } = bundle.nodes.find(node => node.id === "jr-island-7-8")!.position;
  scene.approach!(new THREE.Vector3(x, z!, -y));
  expect(at.explorer.openingLate).toBe(true);
  expect(await at.explorer.walkFromTrain(bundle, "jr-island-7-8", 0)).toBe(true);
  expect(at.explorer.walkFromNode).toHaveBeenCalledTimes(1);
}, 30_000);

it("alights only after every streaming chunk at the landing has mounted, not a distant one", async () => {
  const at = landing(), root = new THREE.Group();
  const here = new THREE.Vector3(), away = new THREE.Vector3(1000, 0, 0);
  const chunk = (anchor: THREE.Vector3) => {
    let arrive!: () => void;
    const load = () => new Promise<RailBuilder>((resolve) => {
      arrive = () => resolve(() => ({ root: new THREE.Group(), walkable: [], dispose() {} }));
    });
    return { entry: { anchors: [anchor], lane: {} as RailLane, load }, arrive: () => arrive() };
  };
  const distant = chunk(away), first = chunk(here), second = chunk(here);
  const scene = mountRailChunks(at.ctx({}), { root, walkable: [] } as unknown as StationScene, [distant.entry, first.entry, second.entry], 12);
  at.explorer.stationScene = scene;
  at.explorer.walkFromNode = vi.fn(() => true);
  const bundle = { nodes: [{ id: "island", floorId: "p", position: { x: 0, y: 0, z: 0 } }], floors: [] } as never;
  scene.approach!(away);
  scene.approach!(here); // the first chunk is already streaming; alighting starts the second
  expect(scene.railLoadingAt!(new THREE.Vector3(500, 0, 0))).toBeUndefined();
  const landed = at.explorer.walkFromTrain(bundle, "island", 0);
  const settle = () => new Promise((resolve) => setTimeout(resolve));

  first.arrive();
  await settle();
  expect(root.children).toHaveLength(1);
  expect(at.explorer.walkFromNode, "the second chunk is still loading").not.toHaveBeenCalled();

  second.arrive();
  await settle();
  expect(root.children, "the distant chunk is still loading").toHaveLength(2);
  expect(at.explorer.walkFromNode).toHaveBeenCalledTimes(1);
  expect(await landed).toBe(true);
});
