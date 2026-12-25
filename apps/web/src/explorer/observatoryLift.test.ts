import * as THREE from "three";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { enuToRenderer } from "@gteki/geo";
import type { InteractableSpec, SceneContext } from "@gteki/scene-api";
import { parseStationFiles } from "@gteki/schema";
import graph from "../../../../stations/ikebukuro/gteki/graph.json";
import pois from "../../../../stations/ikebukuro/gteki/pois.json";
import manifest from "../../../../stations/ikebukuro/gteki/station.json";
import tenants from "../../../../stations/ikebukuro/gteki/tenants.json";
import { buildScene, previewBundle } from "../../../../stations/ikebukuro/gteki/scene.ts";
import { buildDepatoInterior } from "../../../../stations/ikebukuro/scene/depato/interior.ts";
import { buildObservatoryArcade, observatoryArcadePlan, observatoryLanding } from "../../../../stations/ikebukuro/scene/sunshine-observatory-arcade.ts";
import { sunshineLayouts } from "../../../../stations/ikebukuro/scene/sunshine.ts";
import { Explorer } from "./explorer.ts";
import { CAT_SCALE, NO_SLOPE } from "./followCamera.ts";
import { InteractionController } from "./interaction.ts";

// The whole station needs its GLBs. Keep the real store streaming (gteki/scene.ts) and the real tower, and leave out
// the rail and street scenes around them.
vi.mock("../../../../stations/ikebukuro/scene/rail.ts", async importOriginal => ({
  ...await importOriginal<object>(),
  buildRailScene: (ctx: SceneContext, base: (ctx: SceneContext) => unknown) => base(ctx),
}));
vi.mock("../../../../stations/ikebukuro/scene/sunshine.ts", async importOriginal => {
  const actual = await importOriginal<typeof import("../../../../stations/ikebukuro/scene/sunshine.ts")>();
  return { ...actual, buildSunshineScene: async (ctx: SceneContext, _base: unknown, stores: ReturnType<typeof buildDepatoInterior>[]) => {
    const tower = buildDepatoInterior(ctx, actual.sunshineLayouts()[0]!);
    stores.push(tower);
    return { root: tower.root, walkable: [], dispose: () => tower.dispose() };
  } };
});

beforeEach(() => {
  const paint = new Proxy({ createLinearGradient: () => ({ addColorStop() {} }), measureText: (text: string) => ({ width: text.length * 20 }) },
    { get: (target, key) => Reflect.get(target, key) ?? (() => undefined), set: () => true });
  vi.stubGlobal("document", { createElement: () => ({ width: 1, height: 1, getContext: () => paint }) });
});
afterEach(() => vi.unstubAllGlobals());

const floor = 27.1;

/** The real follow camera and lift handover on a preview cat, with no renderer. */
function catAtDoors(overrides: object = {}) {
  const avatar = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.3, 0.6).translate(0, 0.15, 0));
  const state = {
    pos: new THREE.Vector3(observatoryLanding.x, floor + 0.021, 21.2), lastAvatarPos: new THREE.Vector3(), avatar,
    camera: new THREE.PerspectiveCamera(55, 1.6, 0.05, 2000), mode: "walk", firstPerson: false, previewNext: true, catAvatar: true,
    yaw: 0, bodyYaw: 0, pitch: CAT_SCALE.pitch, camDistance: CAT_SCALE.distance, slope: { ...NO_SLOPE }, slopeY: 0, descentDrop: 0,
    stairsFraming: { progress: 0, weight: 0 }, escalatorProgress: 0, escalatorWeight: 0, escalatorAxis: new THREE.Vector3(0, 0, -1),
    boomRaise: 0, boomActual: 0, bodyRaiseHold: { seconds: 0, target: 0 }, cameraFade: 1, guide: null, ray: new THREE.Raycaster(),
    cameraTargets: [] as THREE.Object3D[], cameraSides: new Set<THREE.Object3D>(), blockerTargets: new Set<THREE.Object3D>(),
    qaCamera: {}, qaAvatarFade: null, avatarRig: { setFade() {} }, events: {}, interactionSnapshot: "",
    ...overrides,
  };
  return Object.assign(Object.create(Explorer.prototype) as typeof state & { interact(): void; placeCamera(dt: number, snap: boolean): void }, state);
}

it("has the observatory showing when the lift ride hands over, before the first frame is drawn", async () => {
  const parsed = parseStationFiles(manifest, graph, pois, tenants);
  if (!parsed.ok) throw new Error("Ikebukuro bundle failed to parse");
  const ctx = { THREE, bundle: await previewBundle(parsed.bundle), enuToRenderer, quality: "low", previewNext: true } as SceneContext;
  const stationScene = await buildScene(ctx);
  const tower = sunshineLayouts()[0]!, { x, z, walkZ } = observatoryLanding;
  const lift: InteractableSpec = {
    id: "observatory", kind: "elevator", layer: "fictional", simulated: true, anchor: { x, y: tower.height("B1"), z: walkZ }, radiusM: 1.25,
    steps: [], lift: { level: "60F", arrival: { x, y: tower.height("60F"), z: z - 2.6 } },
  };
  const cat = catAtDoors({ stationScene: { ...stationScene, interactables: [lift] }, interactionController: new InteractionController([lift]) });
  cat.pos.set(x, tower.height("B1"), walkZ);
  cat.avatar.position.copy(cat.pos);
  const floors = () => {
    const names = new Set<string>();
    stationScene.root.traverseVisible(object => { if (/^retail-signs-/.test(object.name)) names.add(object.name); });
    return [...names];
  };
  // Explorer.step runs the station's update before it poses the camera, then the frame is drawn.
  cat.placeCamera(0, true);
  stationScene.update!(0, 0, cat.camera);
  expect(floors()).toEqual(["retail-signs-B1"]);
  (cat as unknown as { interactionController: InteractionController }).interactionController.update(0, { position: cat.pos, moving: false, mode: "walk" });

  cat.interact();
  expect(cat.pos.y).toBe(tower.height("60F"));
  stationScene.approach?.(cat.pos);
  stationScene.update!(1 / 60, 0, cat.camera);
  expect(floors()).toEqual(["retail-signs-60F"]);
  stationScene.dispose();
}, 30_000);

it("keeps the view level when the follow camera is pushed in at the observatory lift doors", () => {
  const arcade = buildObservatoryArcade({ THREE, quality: "high" } as never, observatoryArcadePlan(), floor);
  arcade.root.updateMatrixWorld(true);
  const targets = [...arcade.colliders, ...arcade.cameraBlockers];
  const stand = (z: number, cameraTargets: THREE.Object3D[]) => {
    const cat = catAtDoors({ cameraTargets, cameraSides: new Set(cameraTargets) });
    cat.pos.z = z;
    cat.avatar.position.copy(cat.pos);
    cat.placeCamera(0, true);
    return cat;
  };
  const view = (cat: ReturnType<typeof stand>) =>
    ({ boom: cat.boomActual, pitch: Math.asin(cat.camera.getWorldDirection(new THREE.Vector3()).y) });
  const open = view(stand(21.2, []));
  expect(open.boom).toBeGreaterThan(1.8);
  for (const z of [20.8, 21.2, 21.8]) {
    const cat = stand(z, targets);
    const pushed = view(cat);
    expect(pushed.boom).toBeLessThan(1.4);
    expect(pushed.pitch).toBeCloseTo(open.pitch, 2);
    // Standing still, ordinary frames start from the lens the wall has already pulled in.
    for (let frame = 1; frame <= 120; frame++) {
      cat.placeCamera(1 / 60, false);
      const { boom, pitch } = view(cat);
      expect(boom, `z ${z}, frame ${frame}`).toBeLessThan(1.4);
      expect(Math.abs(pitch - open.pitch), `z ${z}, frame ${frame}`).toBeLessThan(0.01);
    }
  }
  arcade.dispose();
});
