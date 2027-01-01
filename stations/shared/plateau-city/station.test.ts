import fs from "node:fs";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { WALKER_BODY, type SceneContext, type StationScene } from "../../../packages/scene-api/src/index.ts";
import { parseStationFiles } from "../../../packages/schema/src/index.ts";
import { bodyBlock, hitNormal, type CastFn } from "../../../apps/web/src/explorer/bodyCollision.ts";
import { OverviewLook } from "../../../apps/web/src/explorer/overviewLook.ts";
import { prepareRayTrees } from "../../../apps/web/src/explorer/meshBvh.ts";
import { castAll, explorerTargets } from "../../../apps/web/src/explorer/raycast.ts";
import { acceptGround, DEFAULT_GROUND, resolveWalls, wallToRenderer } from "../../../apps/web/src/explorer/walker.ts";
import * as crowd from "../../ikebukuro/scene/crowd.ts";
import { buildScene as shibuya } from "../../shibuya/gteki/scene.ts";
import { GATES as shibuyaGates, DECK as SHIBUYA_DECK, FLOOR as SHIBUYA_FLOOR, ISLAND, STAIR_RUN as SHIBUYA_RUN, STAIR_W as SHIBUYA_W } from "../../shibuya/scene/layout.ts";
import { Blocks, guideBoard, Signs, SignSheet } from "./parts.ts";
import { buildScene as tokyo } from "../../tokyo/gteki/scene.ts";
import { gateLayout } from "./plan.ts";
import { GATES as tokyoGates, DECK, DOMES, FLOOR, PLATFORMS, STAIR_RUN, STAIR_W } from "../../tokyo/scene/layout.ts";

/** A line along x in the station's axis, walked both ways. */
interface Line { name: string; x: [from: number, to: number]; z: number }
const lanes = (name: string, x: [number, number], zs: number[]): Line[] => zs.map(z => ({ name, x, z }));
const stations = {
  tokyo: {
    build: tokyo, floor: FLOOR, deck: DECK, run: STAIR_RUN, width: STAIR_W,
    stairs: PLATFORMS.map(p => ({ x: p.x, z: p.stairZ, dir: p.dir as number })),
    entrances: [
      ...lanes("Yaesu Central", [113.5, 158], [-4, 0, 4]), ...lanes("Yaesu lobby", [139, 151], [42, 45, 48]),
      ...lanes("Marunouchi Central", [-118, -106], [-3.5, 0, 3.5]), ...DOMES.flatMap(d => lanes(d.en, [-118, -106], [d.z - 2.5, d.z, d.z + 2.5])),
    ],
    solid: [
      ...lanes("Yaesu Central", [146, 158], [-9]), ...lanes("Yaesu lobby", [139, 151], [36, 54, 65]),
      ...lanes("Marunouchi brick facade", [-120, -94], [-44, -24, 24, 44]),
      ...lanes("North canopy", [-137, -130], [-94]), ...lanes("South canopy", [-149, -140], [106]),
    ],
  },
  shibuya: {
    build: shibuya, floor: SHIBUYA_FLOOR, deck: SHIBUYA_DECK, run: SHIBUYA_RUN, width: SHIBUYA_W,
    stairs: [{ x: ISLAND.x, z: ISLAND.stairZ, dir: ISLAND.dir as number }],
    // A PLATEAU building stands 4 m outside the east entrance, so those lines stop short of it.
    entrances: [...lanes("Hachiko", [-29, -19], [-55, -51, -47]), ...lanes("East", [20, 27], [39, 42, 45])],
    solid: lanes("East", [20, 28], [33]),
  },
};

// Nothing is drawn here: signs get a canvas that ignores every call, the crowd an empty environment texture.
const context = new Proxy({}, { get: () => () => ({ width: 0, addColorStop() {} }) });
class Environment { fromScene() { return { texture: new THREE.Texture(), dispose() {} }; } dispose() {} }

async function load(id: keyof typeof stations, quality: "low" | "high" = "low", previewNext?: boolean, renderer: Partial<THREE.WebGLRenderer> = {}) {
  vi.stubGlobal("self", globalThis);
  vi.stubGlobal("createImageBitmap", async () => ({ width: 1, height: 1, close() {} }));
  const file = (f: string) => new URL(`../../${id}/gteki/${f}`, import.meta.url), json = (f: string): unknown => JSON.parse(fs.readFileSync(file(f), "utf8"));
  const bundle = parseStationFiles(json("station.json"), json("graph.json"), json("pois.json"), undefined).bundle!;
  const loaded: string[] = [];
  const scene = await stations[id].build({
    THREE: { ...THREE, PMREMGenerator: Environment }, bundle,
    quality, previewNext, renderer, assetUrl: () => null,
    enuToRenderer: p => [p.x, p.z, -p.y],
    loadTexture: () => Promise.resolve(new THREE.Texture()),
    loadGlb: uri => { loaded.push(uri); const b = fs.readFileSync(file(uri)); return new GLTFLoader().parseAsync(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer, ""); },
  } as unknown as SceneContext);
  scene.root.updateMatrixWorld(true);
  return { scene, edges: bundle.edges, loaded, assets: bundle.assets };
}

function e5Mesh(level: THREE.Object3D, name: string) {
  let result: THREE.Mesh<THREE.BufferGeometry, THREE.MeshPhysicalMaterial> | undefined;
  level.traverse(o => {
    const m = o as NonNullable<typeof result>;
    if (m.isMesh && m.material.name === name) result ??= m;
  });
  return result!;
}

// GLB vertices face +Z. Sample the skin around each section, including the turquoise crown.
function e5Profile(model: THREE.Object3D) {
  const points = ["E5 pearl + trim", "E5 finish"].map(name => e5Mesh(model, name).geometry.getAttribute("position"));
  const section = (s: number) => {
    const box = new THREE.Box3();
    for (const p of points) for (let i = 0; i < p.count; i++) {
      if (Math.abs(12.5 - p.getZ(i) - s) < .1) box.expandByPoint(new THREE.Vector3().fromBufferAttribute(p, i));
    }
    expect(box.isEmpty()).toBe(false);
    return box.max;
  };
  expect(section(0).x).toBeLessThan(.6);
  const bill = section(6);
  expect(bill.x).toBeGreaterThan(1);
  expect(bill.y).toBeLessThan(2.5);
  expect(section(24.88).y).toBeCloseTo(3.6, 2);
  return bill.x;
}

it("fits the largest guide lettering without measuring every name at every size", () => {
  const rows = Array.from({ length: 14 }, (_, i) => ({
    floor: String(i + 1), names: Array.from({ length: 40 }, (_, j) => String(1000 + 40 * i + j)),
  }));
  const lines: string[] = [], sizes = new Set<number>();
  let measured = 0;
  const canvas = {
    font: "", save() {}, translate() {}, beginPath() {}, rect() {}, clip() {}, restore() {}, fillRect() {},
    measureText(value: string) { measured++; return { width: value.length * parseFloat(this.font.split(" ")[1]!) }; },
    fillText(value: string) {
      if (this.font.startsWith("600 ")) { lines.push(value); sizes.add(parseFloat(this.font.split(" ")[1]!)); }
    },
  };
  vi.stubGlobal("document", { createElement: () => ({ getContext: () => canvas }) });
  const blocks = new Blocks(THREE, "street"), sheet = new SignSheet(THREE, 1024, 1);
  try {
    guideBoard(blocks, new Signs(sheet, blocks), 0, 0, 0, 0, "test", { ja: "店", en: "Store" }, rows, "note");
    expect(lines).toEqual(rows.flatMap(({ names }) => [0, 18, 36].map(i => names.slice(i, i + 18).join("　"))));
    expect([...sizes]).toEqual([expect.closeTo(9.263276, 5)]);
    expect(measured).toBeLessThanOrEqual(7 * 14 * 40);
  } finally { sheet.dispose(); vi.unstubAllGlobals(); }
});

it("Tokyo prioritizes the city and avoids train requests when the city fails", async () => {
  const pending = new Promise<never>(() => {});
  const requests: string[] = [];
  const failed = new Error("city unavailable");
  const building = tokyo({
    THREE, quality: "low",
    loadTexture: () => pending,
    loadGlb: (uri: string) => {
      requests.push(uri);
      return uri === "assets/city.glb" ? Promise.reject(failed) : pending;
    },
  } as unknown as SceneContext);
  await expect(building).rejects.toBe(failed);
  expect(requests).toEqual(["assets/city.glb", "assets/under.glb"]);
});

it.each([false, true])("Tokyo warms shared phone resources and restores the previous cube face on render failure=%s", async fail => {
  vi.stubGlobal("document", { createElement: () => ({ width: 1, height: 1, getContext: () => context }) });
  const previous = new THREE.WebGLCubeRenderTarget(16);
  const setRenderTarget = vi.fn(), initTexture = vi.fn();
  const geometries = new Set<THREE.BufferGeometry>();
  const instances = new Set<THREE.InstancedBufferAttribute>();
  const disposeTarget = vi.fn(), disposeMaterial = vi.fn();
  const render = vi.fn((upload: THREE.Scene) => {
    const target = setRenderTarget.mock.calls[0]![0] as THREE.WebGLRenderTarget;
    expect([target.width, target.height]).toEqual([1, 1]);
    target.addEventListener("dispose", disposeTarget);
    const meshes = upload.children as THREE.Mesh<THREE.BufferGeometry, THREE.Material>[];
    meshes[0]!.material.addEventListener("dispose", disposeMaterial);
    for (const mesh of meshes) {
      expect(mesh.frustumCulled).toBe(false);
      expect(mesh.geometry.drawRange).toEqual({ start: 0, count: 3 });
      geometries.add(mesh.geometry);
      if (mesh instanceof THREE.InstancedMesh) {
        expect(mesh.count).toBe(1);
        instances.add(mesh.instanceMatrix);
        if (mesh.instanceColor) instances.add(mesh.instanceColor);
      }
    }
    expect(geometries.size).toBe(meshes.length);
    if (fail) throw new Error("upload failed");
  });
  const renderer = Object.assign(Object.create(THREE.WebGLRenderer.prototype), {
    getRenderTarget: () => previous, getActiveCubeFace: () => 4, getActiveMipmapLevel: () => 2,
    setRenderTarget, render, initTexture,
  });
  let scene: StationScene | undefined;
  try {
    const building = load("tokyo", "low", false, renderer);
    if (fail) await expect(building).rejects.toThrow("upload failed");
    else scene = (await building).scene;
    expect(render).toHaveBeenCalledTimes(1);
    expect(setRenderTarget).toHaveBeenLastCalledWith(previous, 4, 2);
    expect(disposeTarget).toHaveBeenCalledTimes(1);
    expect(disposeMaterial).toHaveBeenCalledTimes(1);
    for (const g of geometries) expect(g.drawRange).toEqual({ start: 0, count: Infinity });
    if (scene) {
      const structure = scene.root.getObjectByName("tokyo-structure")!;
      expect(structure.children.length).toBeGreaterThan(0);
      for (const batch of structure.children as THREE.InstancedMesh[]) {
        expect(instances.has(batch.instanceMatrix)).toBe(true);
        expect(instances.has(batch.instanceColor!)).toBe(true);
      }
      const cab = scene.root.getObjectByName("E5-10") as THREE.LOD;
      for (const level of cab.levels) {
        const paint = e5Mesh(level.object, "E5 pearl + trim");
        expect(geometries.has(paint.geometry)).toBe(true);
        expect(initTexture).toHaveBeenCalledWith(paint.material.map);
      }
      const e7 = scene.root.getObjectByName("E7-12") as THREE.LOD;
      e7.levels.forEach(({ object }, i) => object.traverse(o => {
        if (o instanceof THREE.Mesh) expect(geometries.has(o.geometry)).toBe(i === 1);
      }));
      expect(e7.children.map(o => o.visible)).toEqual([true, false]);
      expect(geometries.has((scene.root.getObjectByName("dome-hall") as THREE.Mesh).geometry)).toBe(true);
      const textures = initTexture.mock.calls.map(([t]) => t as THREE.Texture);
      expect(textures.some(t => t.isRenderTargetTexture)).toBe(false);
      expect(new Set(textures).size).toBe(textures.length);
    }
  } finally { scene?.dispose(); previous.dispose(); vi.unstubAllGlobals(); }
}, 60_000);

it("Tokyo phone prepares the two dome finishes once each for walking and overview, before they enter the frustum", async () => {
  vi.stubGlobal("document", { createElement: () => ({ width: 1, height: 1, getContext: () => context }) });
  const { scene } = await load("tokyo");
  const world = new THREE.Scene(), camera = new THREE.PerspectiveCamera();
  world.add(scene.root);
  const shell = scene.root.getObjectByName("dome-hall") as THREE.Mesh<THREE.BufferGeometry, THREE.Material>;
  const floor = scene.root.getObjectByName("dome-floor") as THREE.Mesh;
  const look = new OverviewLook();
  const fog = world.fog = new THREE.Fog(0xffffff, 260, 900);
  const views: [string, THREE.Side, boolean][] = [];
  const compile = vi.fn((group: THREE.Object3D, lens: THREE.Camera, target: THREE.Scene) => {
    expect(lens).toBe(camera);
    expect(target).toBe(world);
    if (group === scene.root) {
      expect(group.getObjectByName("dome-hall")).toBe(shell);
      expect(group.getObjectByName("dome-floor")).toBe(floor);
    }
    views.push([group.name, shell.material.side, target.fog === fog]);
  });
  try {
    look.prepareStation({ compile } as unknown as THREE.WebGLRenderer, world, scene.root, camera);
    expect(views).toEqual([
      ["tokyo", THREE.FrontSide, false],
      ["overview-metric-grid", THREE.FrontSide, false],
      ["tokyo", THREE.DoubleSide, true],
    ]);
    expect(world.children).toEqual([scene.root]);
    expect(world.fog).toBe(fog);
    expect(look.isActive).toBe(false);
  } finally { scene.dispose(); vi.unstubAllGlobals(); }
}, 60_000);

it.each(["low", "high"] as const)("Tokyo E5 %s loads one shared fleet, changes LOD and releases the palette", async quality => {
  vi.stubGlobal("document", { createElement: () => ({ width: 1, height: 1, getContext: () => context }) });
  const { scene, loaded, assets } = await load("tokyo", quality);
  try {
    const fleet = scene.root.getObjectByName("tokyo-station")!.getObjectByName("E5")!;
    expect(fleet.children).toHaveLength(10);
    const tiers = quality === "low" ? ["mid", "far"] : ["near", "mid", "far"];
    expect(loaded.filter(uri => uri.includes("E5-"))).toEqual(tiers.map(t => `assets/E5-${t}.glb`));
    const asset = assets!.find(a => a.id === "tokyo-e5")!;
    expect([asset.uri, asset.uriMobile, ...asset.files!]).toEqual(["assets/E5-near.glb", "assets/E5-mid.glb", "assets/E5-far.glb"]);
    const car = (n: number) => fleet.getObjectByName(`E5-${n}`) as THREE.LOD;
    for (let n = 1; n <= 10; n++) {
      const lod = car(n);
      expect(lod.position.toArray()).toEqual([34.75, 8.2, 127.5 - 25 * (n - 1)]);
      expect(lod.levels.map(l => l.distance)).toEqual(quality === "high" ? [0, 22, 48] : [0, 48]);
      expect(lod.levels.every(l => l.hysteresis === .1)).toBe(true);
      expect(lod.children.filter(o => o.visible)).toHaveLength(1);
      if (n > 1 && n < 10) {
        const level = lod.levels[0]!.object;
        expect(!!level.getObjectByName("E5-pantograph")).toBe(n === 3 || n === 7);
        const ink = level.getObjectByName(`E5-number-${n}`) as THREE.Mesh;
        ink.geometry.computeBoundingBox();
        expect(ink.geometry.boundingBox!.min.x).toBeLessThan(-1.4);
        expect(ink.geometry.boundingBox!.max.x).toBeGreaterThan(1.4);
        const paint = e5Mesh(level, "E5 finish").geometry;
        const pos = paint.getAttribute("position"), uv = paint.getAttribute("uv");
        const stripe = new THREE.Box3();
        for (let i = 0; i < pos.count; i++) {
          if (Math.floor(uv.getX(i) * 22) === 1) stripe.expandByPoint(new THREE.Vector3().fromBufferAttribute(pos, i));
        }
        expect(stripe.min.y).toBeCloseTo(1.749, 3);
        expect(stripe.max.y).toBeCloseTo(1.937, 3);
        expect(level.name).toBe(n === 9 ? "E5-Green" : "E5-ordinary");
        const body = level.getObjectByName("E5-coach-body") as THREE.Mesh;
        body.geometry.computeBoundingBox();
        expect(body.geometry.boundingBox!.min.y).toBeCloseTo(0, 3);
        expect(body.geometry.boundingBox!.max.y).toBeCloseTo(3.6, 2);
        expect(body.geometry.boundingBox!.max.z).toBeCloseTo(12.5, 2);
      }
    }
    const front = car(10), rear = car(1);
    const ordinary = (n: number) => (car(n).children[0]!.getObjectByName("E5-coach-body") as THREE.Mesh).geometry;
    expect(ordinary(2)).toBe(ordinary(8));
    expect(ordinary(9)).not.toBe(ordinary(8));
    expect(front.rotation.y).toBeCloseTo(Math.PI);
    expect(rear.rotation.y).toBe(0);
    for (const [i, { object }] of front.levels.entries()) {
      e5Profile(object);
      for (const name of ["E5 pearl + trim", "Daylight • quartz", "Optics • clear polycarbonate", "E5 finish"]) {
        expect(e5Mesh(object, name).material === e5Mesh(front.levels[0]!.object, name).material, name).toBe(true);
      }
      const tail = rear.levels[i]!.object;
      expect(e5Mesh(object, "Daylight • quartz").material.emissive.g).toBeGreaterThan(0);
      const red = e5Mesh(tail, "E5 tail markers");
      expect(red.material.emissive.r).toBeGreaterThan(0);
      red.geometry.computeBoundingBox();
      expect(red.geometry.boundingBox!.min.x).toBeLessThan(-.55);
      expect(red.geometry.boundingBox!.max.x).toBeGreaterThan(.55);
      const rearSkin = e5Mesh(tail, "E5 finish").geometry;
      const position = rearSkin.getAttribute("position"), uv = rearSkin.getAttribute("uv");
      const digit = new THREE.Box3();
      for (let v = 0; v < position.count; v++) {
        if (Math.floor(uv.getX(v) * 22) === 16 && position.getZ(v) < -3) digit.expandByPoint(new THREE.Vector3().fromBufferAttribute(position, v));
      }
      expect(digit.min.x).toBeLessThan(-1.4);
      expect(digit.max.x).toBeGreaterThan(1.4);
      expect(digit.max.z - digit.min.z).toBeLessThan(.09); // the master's 10 spans .164 m
      expect(e5Mesh(tail, "Daylight • quartz")).toBeUndefined();
      expect(e5Mesh(tail, "E5 pearl + trim").geometry).toBe(e5Mesh(object, "E5 pearl + trim").geometry);
      expect(e5Mesh(object, "E5 finish").material.map!.magFilter).toBe(THREE.NearestFilter);
    }
    const camera = new THREE.PerspectiveCamera();
    for (const [d, tier] of [[21, "near"], [22, "mid"], [20, "mid"], [19, "near"], [48, "far"], [44, "far"], [43, "mid"]] as const) {
      camera.position.copy(front.getWorldPosition(new THREE.Vector3())).y += d;
      camera.updateMatrixWorld();
      front.update(camera);
      expect(front.children.filter(o => o.visible)).toHaveLength(1);
      expect(front.getCurrentLevel()).toBe(Math.max(0, tiers.indexOf(tier)));
    }
    const material = e5Mesh(front.children[0]!, "E5 pearl + trim").material;
    const released = [material, material.map!, material.metalnessMap!, material.clearcoatMap!].map(o => vi.spyOn(o, "dispose"));
    scene.dispose();
    for (const dispose of released) expect(dispose).toHaveBeenCalledTimes(1);
  } finally {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  }
}, 60_000);

it.each(["low", "high"] as const)("Tokyo %s keeps complete E7 and N700S sets with shared parts", async quality => {
  vi.stubGlobal("document", { createElement: () => ({ width: 1, height: 1, getContext: () => context }) });
  const { scene, loaded, assets } = await load("tokyo", quality);
  try {
    const station = scene.root.getObjectByName("tokyo-station")!;
    for (const [series, count, sets, premium, collectors] of [
      ["E7", 12, 1, [11], [3, 7]], ["N700S", 16, 3, [8, 9, 10], [5, 12]],
    ] as const) {
      const tiers = quality === "low" ? ["mid", "far"] : ["near", "mid", "far"];
      expect(loaded.filter(uri => uri.includes(series))).toEqual(tiers.map(t => `kit/express/${series}-${t}.glb`));
      expect(assets!.find(a => a.id === "tokyo-" + series.toLowerCase())?.uriMobile).toBe(`kit/express/${series}-mid.glb`);
      const trains = station.children.filter(o => o.name === series);
      expect(trains).toHaveLength(sets);
      let shared: THREE.BufferGeometry | undefined;
      for (const train of trains) {
        expect(train.children).toHaveLength(count);
        for (const [index, pivot] of train.children.entries()) {
          const n = count - index, cab = n === 1 || n === count;
          const lod = pivot as THREE.LOD;
          expect(lod.name).toBe(`${series}-${n}`);
          expect(lod.position.z).toBe((index - (count - 1) / 2) * 25);
          expect(lod.levels.map(l => l.distance)).toEqual(quality === "high" ? [0, 22, 48] : [0, 48]);
          for (const {object} of lod.levels) {
            expect(object.getObjectByName(cab ? "cab" : premium.some(x => x === n) ? "green" : "coach")).toBeDefined();
            expect(!!(object.getObjectByName("pantograph") || object.getObjectByName("pantograph_folded"))).toBe(collectors.some(x => x === n));
            if (cab) {
              const material = e5Mesh(object, n === count ? "headlamp" : "tail-marker").material;
              expect(material.emissive.r).toBeGreaterThan(0);
              if (n === 1) expect(material.emissive.g).toBeLessThan(.1);
            }
          }
          if (n === 2 || n === 4) {
            const body = e5Mesh(lod.levels[0]!.object, series + " finish");
            shared ??= body.geometry;
            expect(body.geometry).toBe(shared);
          }
        }
      }
    }
  } finally { scene.dispose(); vi.unstubAllGlobals(); }
}, 60_000);

it.each([
  ["tokyo", false], ["tokyo", true], ["shibuya", false], ["shibuya", true],
] as const)("%s next=%s forwards crowd camera protection across overview", async (id, previewNext) => {
  vi.stubGlobal("document", { createElement: () => ({ width: 1, height: 1, getContext: () => context }) });
  const build = vi.spyOn(crowd, "buildCrowd");
  let scene: StationScene | undefined;
  try {
    scene = (await load(id, id === "tokyo" ? "low" : "high", previewNext)).scene;
    const people = build.mock.results[0]!.value as ReturnType<typeof crowd.buildCrowd>;
    const fade = vi.spyOn(people, "setCameraNearFade"), focus = vi.spyOn(people, "setCameraFocus");
    const cat = new THREE.Vector3(1, 2, 3), avatar = new THREE.Vector3(1, 1, 3);
    const opening = { camera: new THREE.PerspectiveCamera(), floorY: 0 };
    scene.setCameraNearFade!(1.4, 2.6);
    scene.setCameraFocus!(cat, null, opening, avatar);
    scene.setCameraFocus!(null, null, null, avatar);
    scene.setCameraFocus!(cat, null, null, avatar);
    scene.setCameraNearFade!(0, 0);
    expect(fade.mock.calls).toEqual([[1.4, 2.6, true], [0, 0, true]]);
    expect(focus.mock.calls).toEqual([
      [1, 2, 3, null, opening, avatar],
      [null, undefined, undefined, null, null, avatar],
      [1, 2, 3, null, null, avatar],
    ]);
  } finally {
    scene?.dispose(); vi.restoreAllMocks(); vi.unstubAllGlobals();
  }
}, 60_000);

/** The Explorer's walking step (explorer.ts, without the slide): walls, body collision, then ground. */
function walker(scene: StationScene) {
  const { ground, collider } = explorerTargets(scene.walkable, scene.colliders!, scene.cameraBlockers), walls = scene.walls!.map(wallToRenderer), ray = new THREE.Raycaster();
  prepareRayTrees([...ground, ...collider]);
  const cast: CastFn = (origin, dir, far) => {
    ray.set(origin, dir); ray.far = far;
    const hit = castAll(ray, collider)[0];
    return hit ? { distance: hit.distance, normal: hitNormal(hit, dir) } : null;
  };
  const groundAt = (x: number, y: number, z: number) => {
    ray.set(new THREE.Vector3(x, y + DEFAULT_GROUND.stepUp + 0.05, z), new THREE.Vector3(0, -1, 0)); ray.far = DEFAULT_GROUND.stepUp + DEFAULT_GROUND.stepDown + 0.1;
    return castAll(ray, ground)[0]?.point.y ?? null;
  };
  /** Walks a straight line from `a` toward `b`; returns where the walker ends and what stopped it, if anything did. */
  return (a: THREE.Vector3, b: THREE.Vector3): { at: THREE.Vector3; stop: "wall" | "collider" | "ground" | null } => {
    const at = a.clone(), n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.05);
    at.y = groundAt(a.x, a.y, a.z) ?? NaN;
    for (let i = 1; i <= n; i++) {
      const to = a.clone().lerp(b, i / n).setY(at.y), clear = resolveWalls(to.x, to.z, WALKER_BODY.radiusM, at.y, WALKER_BODY.bodyTopM, walls);
      if (Math.hypot(clear.x - to.x, clear.z - to.z) > 1e-6) return { at, stop: "wall" };
      if (bodyBlock(at, to, cast, WALKER_BODY.radiusM)) return { at, stop: "collider" };
      const y = groundAt(to.x, at.y, to.z);
      if (!acceptGround(at.y, y)) return { at, stop: "ground" };
      at.copy(to).setY(y!);
    }
    return { at, stop: null };
  };
}

describe.each(["tokyo", "shibuya"] as const)("%s, as a walker meets it", id => {
  const spec = stations[id];
  let scene: StationScene, edges: Awaited<ReturnType<typeof load>>["edges"], walk: ReturnType<typeof walker>, frame: THREE.Object3D;
  const local = (x: number, y: number, z: number) => frame.localToWorld(new THREE.Vector3(x, y, z));
  beforeAll(async () => {
    vi.stubGlobal("document", { createElement: () => ({ width: 1, height: 1, getContext: () => context }) });
    ({ scene, edges } = await load(id)); walk = walker(scene); frame = scene.root.getObjectByName(`${id}-station`)!;
  }, 60_000);
  afterAll(() => { scene?.dispose(); vi.unstubAllGlobals(); });

  it("slopes each stair the way its steps are drawn", () => {
    const ramps = scene.walkable.filter(o => o.name === "stair-walk");
    expect(ramps).toHaveLength(spec.stairs.length);
    spec.stairs.forEach((stair, i) => {
      const height = (along: number) => new THREE.Raycaster(local(stair.x, spec.deck + 20, stair.z + stair.dir * along), new THREE.Vector3(0, -1, 0)).intersectObject(ramps[i]!)[0]?.point.y ?? NaN;
      expect.soft(Math.abs(height(0.01) - spec.floor), `foot of stair at x ${stair.x}, dir ${stair.dir}`).toBeLessThanOrEqual(0.05);
      expect.soft(Math.abs(height(spec.run - 0.01) - spec.deck), `head of stair at x ${stair.x}, dir ${stair.dir}`).toBeLessThanOrEqual(0.05);
    });
  });

  it("lets a walker up and down each stair", () => {
    for (const s of spec.stairs) {
      const x = s.x + spec.width / 4, foot = local(x, spec.floor, s.z - s.dir), head = local(x, spec.deck, s.z + s.dir * (spec.run + 1));
      const up = walk(foot, head), down = walk(head, foot);
      expect.soft({ stop: up.stop, y: up.at.y.toFixed(1) }, `up, stair at x ${s.x}`).toEqual({ stop: null, y: spec.deck.toFixed(1) });
      expect.soft({ stop: down.stop, y: down.at.y.toFixed(1) }, `down, stair at x ${s.x}`).toEqual({ stop: null, y: spec.floor.toFixed(1) });
    }
  });

  it("lets the walker follow every graph edge in both directions", () => {
    for (const edge of edges) {
      const path = edge.geometry!.map(p => new THREE.Vector3(p.x, p.z!, -p.y));
      for (const line of [path, [...path].reverse()]) {
        let at = line[0]!;
        for (const next of line.slice(1)) {
          const step = walk(at, next);
          expect.soft(step.stop, `${edge.id} ${line === path ? "forward" : "reverse"}`).toBeNull();
          if (step.stop) break;
          at = step.at;
        }
      }
    }
  }, 60_000);

  /** What stops the walker on a line, going +x and going -x. */
  const stops = ({ x: [x0, x1], z }: Line) => {
    const a = local(x0, spec.floor, z), b = local(x1, spec.floor, z);
    return [walk(a, b), walk(b, a)].map(r => { const p = frame.worldToLocal(r.at.clone()); return r.stop && `${r.stop} at x ${p.x.toFixed(2)}`; });
  };

  it("fits the detailed cabinets to every blocked span and leaves every aisle open both ways", () => {
    const gates = id === "tokyo" ? tokyoGates : shibuyaGates;
    let count = 0;
    for (const gate of gates) {
      const { pitch, n } = gateLayout(gate.half * 2);
      const cross = (i: number) => stops({ name: gate.id, x: [gate.x - 1.6, gate.x + 1.6], z: gate.z + (i - n / 2) * pitch });
      for (let i = 0; i <= n; i++) {
        expect.soft(cross(i), `${gate.id} cabinet ${i}`).toEqual([expect.any(String), expect.any(String)]);
        if (i < n) expect.soft(cross(i + 0.5), `${gate.id} aisle ${i}`).toEqual([null, null]);
      }
      count += n + 1;
    }
    const body = scene.root.getObjectByName("gate-cabinet:body") as THREE.InstancedMesh;
    expect(body?.count).toBe(count);
  });

  it("lets a walker in and out of every drawn street entrance", () => {
    for (const line of spec.entrances) expect.soft(stops(line), `${line.name}, z ${line.z}`).toEqual([null, null]);
  });

  it("still stops a walker at the walls beside them", () => {
    for (const line of spec.solid) expect.soft(stops(line), `${line.name}, z ${line.z}`).toEqual([expect.any(String), expect.any(String)]);
  });
});
