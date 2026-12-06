import * as THREE from "three";
import { expect, it } from "vitest";
import { buildGreybox } from "../../../apps/web/src/explorer/greybox.ts";
import { greyboxSceneProbes } from "../../../apps/web/src/explorer/greyboxScene.ts";
import { buildLiveScene } from "../../../apps/web/src/explorer/liveScene.ts";
import { prepareRayTrees } from "../../../apps/web/src/explorer/meshBvh.ts";
import { cutPortals, disposePortalCuts, type PortalCutResources } from "../../../apps/web/src/explorer/portalCut.ts";
import { castAll, explorerTargets } from "../../../apps/web/src/explorer/raycast.ts";
import { floorProbe } from "../../../apps/web/src/explorer/routeGaps.ts";
import { acceptGround, DEFAULT_GROUND, resolveWalls, wallToRenderer } from "../../../apps/web/src/explorer/walker.ts";
import { loadBundle } from "../../../packages/godot/src/load-bundle.ts";
import { loadScene } from "../../../packages/godot/src/route-clip-audit.ts";
import { createRouter, DEFAULT_PROFILE } from "../../../packages/navigation/src/index.ts";
import { WALKER_BODY, WALKER_SPEED } from "@gteki/scene-api";

it("keeps the x39 lower turn visible beside the upper landing", async () => {
  const bundle = await loadBundle("stations/ikebukuro");
  const scene = await loadScene("ikebukuro", bundle, "low");
  try {
    // Renderer coordinates from the main phone golden camera and the lower turn.
    const camera = new THREE.Vector3(176.473, 34.875, 181.675);
    const lowerTurn = new THREE.Vector3(172.83, 29.84, 178.51);
    const ray = new THREE.Raycaster(camera, lowerTurn.clone().sub(camera).normalize(), 0, camera.distanceTo(lowerTurn) + 0.01);
    const meshes: THREE.Mesh[] = [];
    scene.root.traverseVisible(object => {
      if (object instanceof THREE.Mesh && ray.layers.test(object.layers)) meshes.push(object);
    });
    const [hit] = ray.intersectObjects(meshes, false);
    expect(hit?.point.y, hit?.object.name).toBeCloseTo(lowerTurn.y, 2);
  } finally {
    scene.dispose?.();
  }
}, 30_000);

it.each(["high", "low"] as const)("walks the surveyed x39 surfaces and stops at the flight rail at %s quality", async tier => {
  const bundle = await loadBundle("stations/ikebukuro");
  const scene = await loadScene("ikebukuro", bundle, tier, false);
  const portal: PortalCutResources = { geometries: [], materials: [], portalMeshes: new Map(), originals: new Map(), clippedMeshes: [], instances: [] };
  const { root, walkable, colliders = [], cameraBlockers = [] } = scene;
  const walls = (scene.walls ?? []).map(wallToRenderer);
  const originalTargets = explorerTargets(walkable, colliders, cameraBlockers);
  prepareRayTrees(originalTargets.camera);
  const hasFloor = floorProbe(new THREE.Raycaster(), originalTargets.ground, true);
  const router = createRouter(bundle);
  const traversable = (edge: (typeof bundle.edges)[number]) => edge.attributes?.deferredScene !== true && router.isTraversable(edge, DEFAULT_PROFILE);
  const greybox = buildGreybox(bundle, traversable, hasFloor, greyboxSceneProbes(originalTargets.collider, walls), tier);
  const openings = [...greybox.openings, ...(scene.openings ?? [])];
  cutPortals(root, openings, portal, new Set(originalTargets.ground));
  const live = buildLiveScene({
    root, bundle, traversable, hasFloor, greybox, openings, originalTargets, walkable, colliders, cameraBlockers,
    walls, tier, recipe: null, portalInstances: portal.instances, envMap: scene.generatedMeshEnvMap,
  });
  try {
    root.updateMatrixWorld(true);
    greybox.root.updateMatrixWorld(true);
    live.connectors.root.updateMatrixWorld(true);
    const ground = explorerTargets(live.walkable, live.colliders, live.cameraBlockers).ground;
    for (const [x, z, height] of [[172.856, 180.597, 29.673], [172.780, 180.700, 29.673], [173.850, 181.800, 29.840]] as const) {
      const ray = new THREE.Raycaster(new THREE.Vector3(x, height + 0.32, z), new THREE.Vector3(0, -1, 0), 0, 0.7);
      expect.soft(castAll(ray, ground)[0]?.point.y, `ground at ${x}, ${z}`).toBeCloseTo(height, 2);
    }
    const start = new THREE.Vector3(171.715, 30.540, 181.119);
    const across = new THREE.Vector3(172.267, start.y, 180.384);
    const position = start.clone();
    const dt = 1 / 30;
    const frames = Math.ceil(start.distanceTo(across) / (WALKER_SPEED.walkMps * dt));
    const step = across.clone().sub(start).divideScalar(frames);
    const down = new THREE.Vector3(0, -1, 0);
    for (let i = 0; i < frames; i++) {
      const { x, z } = resolveWalls(position.x + step.x, position.z + step.z, WALKER_BODY.radiusM, position.y, WALKER_BODY.bodyTopM, live.walls);
      const ray = new THREE.Raycaster(new THREE.Vector3(x, position.y + DEFAULT_GROUND.stepUp + 0.05, z), down, 0, DEFAULT_GROUND.stepUp + DEFAULT_GROUND.stepDown + 0.1);
      const height = castAll(ray, ground)[0]?.point.y ?? null;
      if (acceptGround(position.y, height)) position.set(x, THREE.MathUtils.damp(position.y, height!, 18, dt), z);
    }
    expect.soft(position.y, "sideways walk stays on the middle flight").toBeCloseTo(start.y, 2);
    expect(position.distanceTo(across), "walker stops before crossing the rail").toBeGreaterThan(WALKER_BODY.radiusM);
  } finally {
    live.stairwellCut.dispose();
    disposePortalCuts(portal);
    scene.dispose?.();
  }
}, 30_000);

it("closes the x39 enclosure and slab edge in the golden view", async () => {
  const bundle = await loadBundle("stations/ikebukuro");
  const scene = await loadScene("ikebukuro", bundle);
  try {
    const enclosure = scene.root.getObjectByName("ikebukuro-exit-stair-enclosures")!;
    const desktop = new THREE.Vector3(176.5203, 34.8748, 181.585);
    // The two missing desktop bottom rays cross the north wall below its upper panel.
    const eastWall = [[175.425, 29.633, 178.31], [176.114, 30.905, 178.31]];
    const westWall = [172.387, 30.706, 178.31];
    // The sliver beside the upper slab looks through its exposed 0.32 m edge.
    const slabEdge = [174.405, 32.63, 180.035];
    // Between bottom probes, a ray passes below the east return beyond the surveyed floor.
    const floorEdge = [175.308, 29.29, 178.442];
    const points = [...eastWall, westWall, slabEdge, floorEdge].map(point => new THREE.Vector3(...point as [number, number, number]));
    const covered = points.map(point => {
      const distance = desktop.distanceTo(point);
      const ray = new THREE.Raycaster(desktop, point.clone().sub(desktop).normalize(), 0, distance + 0.01);
      const [hit] = ray.intersectObject(enclosure, false);
      return !!hit && hit.point.distanceTo(point) < 0.01;
    });
    expect(covered, "east return, east return, west return, upper slab fascia, floor edge").toEqual([true, true, true, true, true]);
  } finally {
    scene.dispose?.();
  }
}, 30_000);
