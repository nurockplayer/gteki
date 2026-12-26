import fs from "node:fs";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { WALKER_BODY, type SceneContext, type StationScene } from "../../../packages/scene-api/src/index.ts";
import { parseStationFiles } from "../../../packages/schema/src/index.ts";
import { bodyBlock, hitNormal, type CastFn } from "../../../apps/web/src/explorer/bodyCollision.ts";
import { prepareRayTrees } from "../../../apps/web/src/explorer/meshBvh.ts";
import { castAll, explorerTargets } from "../../../apps/web/src/explorer/raycast.ts";
import { acceptGround, DEFAULT_GROUND, resolveWalls, wallToRenderer } from "../../../apps/web/src/explorer/walker.ts";
import * as crowd from "../../ikebukuro/scene/crowd.ts";
import { buildScene as shibuya } from "../../shibuya/gteki/scene.ts";
import { DECK as SHIBUYA_DECK, FLOOR as SHIBUYA_FLOOR, ISLAND, STAIR_RUN as SHIBUYA_RUN, STAIR_W as SHIBUYA_W } from "../../shibuya/scene/layout.ts";
import { buildScene as tokyo } from "../../tokyo/gteki/scene.ts";
import { DECK, DOMES, FLOOR, PLATFORMS, STAIR_RUN, STAIR_W } from "../../tokyo/scene/layout.ts";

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

async function load(id: keyof typeof stations, quality: "low" | "high" = "low", previewNext?: boolean) {
  const file = (f: string) => new URL(`../../${id}/gteki/${f}`, import.meta.url), json = (f: string): unknown => JSON.parse(fs.readFileSync(file(f), "utf8"));
  const bundle = parseStationFiles(json("station.json"), json("graph.json"), json("pois.json"), undefined).bundle!;
  const scene = await stations[id].build({
    THREE: { ...THREE, PMREMGenerator: Environment }, bundle,
    quality, previewNext, renderer: {}, assetUrl: () => null,
    enuToRenderer: p => [p.x, p.z, -p.y],
    loadTexture: () => Promise.resolve(new THREE.Texture()),
    loadGlb: uri => { const b = fs.readFileSync(file(uri)); return new GLTFLoader().parseAsync(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer, ""); },
  } as unknown as SceneContext);
  scene.root.updateMatrixWorld(true);
  return { scene, edges: bundle.edges };
}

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

  it("lets a walker in and out of every drawn street entrance", () => {
    for (const line of spec.entrances) expect.soft(stops(line), `${line.name}, z ${line.z}`).toEqual([null, null]);
  });

  it("still stops a walker at the walls beside them", () => {
    for (const line of spec.solid) expect.soft(stops(line), `${line.name}, z ${line.z}`).toEqual([expect.any(String), expect.any(String)]);
  });
});
