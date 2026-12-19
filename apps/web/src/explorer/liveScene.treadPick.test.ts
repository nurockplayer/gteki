import * as THREE from "three";
import { expect, it, vi } from "vitest";
import { buildLiveScene } from "./liveScene.ts";
import { castAll, explorerTargets } from "./raycast.ts";

// ik18-pick (2026-12-16 JST): buildLiveScene opts in exactly the station's modelledStairTreadEdges walk supports, against the
// station's own ground (sceneGroundTargets, later chunks included), at either tier; nothing else changes.
const built = vi.hoisted(() => ({ walkable: [] as unknown[] }));
vi.mock("./stairwellCut.ts", () => ({
  stairwellWells: () => [], walkLinkRects: () => [],
  cutStairwells: () => ({ resources: { instances: [] }, colliders: [], cameraBlockers: [], walls: [] }),
}));
vi.mock("./greyboxConnectors.ts", () => ({ buildConnectors: () => ({ walkable: built.walkable, colliders: [], wallSegments: [] }) }));
vi.mock("./greybox.ts", async (original) => ({ ...(await original<typeof import("./greybox.ts")>()), splitWallsAtOpenings: () => [] }));

const MAT = new THREE.MeshBasicMaterial();
const level = (y: number, x0: number, x1: number, userData: Record<string, unknown> = {}) => {
  const g = new THREE.PlaneGeometry(x1 - x0, 2, 8, 8).rotateX(-Math.PI / 2).translate((x0 + x1) / 2, y, 0);
  const m = new THREE.Mesh(g, MAT); Object.assign(m.userData, userData); m.updateMatrixWorld(true);
  return m;
};
const support = (edgeId: unknown, extra: Record<string, unknown> = {}) => level(0.164, -2, 2, { greybox: true, connector: true, gtekiStairWalkSupport: true, edgeId, ...extra });

function live(tier: "high" | "low", treadEdges: unknown, ground: THREE.Object3D[]) {
  const root = new THREE.Group();
  if (treadEdges !== undefined) root.userData.modelledStairTreadEdges = treadEdges;
  return buildLiveScene({
    root, bundle: {}, traversable: () => true, hasFloor: () => false,
    greybox: { root: new THREE.Group(), walkable: [], colliders: [], wallSegments: [] }, openings: [],
    originalTargets: { ground, collider: [], blockers: new Set(), camera: [], sky: [] },
    walkable: ground, colliders: [], cameraBlockers: [], walls: [], tier, recipe: null, portalInstances: [],
  } as unknown as Parameters<typeof buildLiveScene>[0]);
}
const groundAt = (targets: THREE.Object3D[], x: number, feet: number) => {
  const hit = castAll(new THREE.Raycaster(new THREE.Vector3(x, feet + 0.5, 0.3), new THREE.Vector3(0, -1, 0), 0, 1.45), targets)[0];
  return hit ? Math.round(hit.point.y * 1000) / 1000 : null;
};
const own = (o: THREE.Object3D) => Object.prototype.hasOwnProperty.call(o, "raycast");

for (const tier of ["high", "low"] as const) {
  it(`${tier}: only the listed edge's own walk support yields to the station's ground under it`, () => {
    const floor = level(0, -2, 0.5);
    const x18 = support("w_n__x18"), other = support("e_low__x35"), shared = support(["w_n__x18", "s39_f__x39"]), pad = level(0.164, -2, 2, { connector: true, edgeId: "w_n__x18" });
    built.walkable = [x18, other, shared, pad];
    const scene = live(tier, ["w_n__x18"], [floor]);
    expect([x18, other, shared, pad].map(own)).toEqual([true, false, false, false]);
    const ground = explorerTargets(scene.walkable, scene.colliders, scene.cameraBlockers).ground;
    expect(groundAt(ground.filter((o) => o !== other && o !== shared && o !== pad), -0.9, 0)).toBe(0);
    expect(groundAt(ground.filter((o) => o !== other && o !== shared && o !== pad), 1.4, 0.164)).toBe(0.164);
    expect(groundAt(ground, -0.9, 0)).toBe(0.164);
    // A chunk mounted later lands in the same sceneGroundTargets list (Explorer.mountChunk) and counts.
    scene.sceneGroundTargets.push(level(0, 0.5, 2));
    expect(groundAt([x18, ...scene.sceneGroundTargets], 1.4, 0)).toBe(0);
  });

  it(`${tier}: no station list, an empty list or a list of other edges changes nothing`, () => {
    for (const listed of [undefined, [], ["e_low__x35"]]) {
      const x18 = support("w_n__x18");
      built.walkable = [x18];
      live(tier, listed, [level(0, -2, 2)]);
      expect(own(x18), JSON.stringify(listed)).toBe(false);
    }
  });
}
