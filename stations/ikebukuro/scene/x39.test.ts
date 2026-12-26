import * as THREE from "three";
import { assert, expect, it } from "vitest";
import { stubRenderer } from "../../../packages/godot/src/headless-dom.ts";
import { buildGreybox } from "../../../apps/web/src/explorer/greybox.ts";
import { greyboxSceneProbes } from "../../../apps/web/src/explorer/greyboxScene.ts";
import { buildLiveScene } from "../../../apps/web/src/explorer/liveScene.ts";
import { prepareRayTrees } from "../../../apps/web/src/explorer/meshBvh.ts";
import { cutPortals, disposePortalCuts, type PortalCutResources } from "../../../apps/web/src/explorer/portalCut.ts";
import { castAll, explorerTargets } from "../../../apps/web/src/explorer/raycast.ts";
import { floorProbe } from "../../../apps/web/src/explorer/routeGaps.ts";
import { acceptGround, cumulativeLengths, DEFAULT_GROUND, resolveWalls, samplePolyline, wallToRenderer } from "../../../apps/web/src/explorer/walker.ts";
import { loadBundle } from "../../../packages/godot/src/load-bundle.ts";
import { loadScene } from "../../../packages/godot/src/route-clip-audit.ts";
import { createRouter, DEFAULT_PROFILE, routePolyline } from "../../../packages/navigation/src/index.ts";
import { WALKER_BODY, WALKER_SPEED } from "@gteki/scene-api";
import { navmeshPaths } from "../gteki/scene.ts";

it("keeps the x39 lower turn visible beside the upper landing", async () => {
  const bundle = await loadBundle("stations/ikebukuro");
  const scene = await loadScene("ikebukuro", bundle, "low");
  try {
    // Renderer coordinates from the main phone golden camera and the lower turn.
    const camera = new THREE.Vector3(176.473, 34.875, 181.675);
    const lowerTurn = new THREE.Vector3(172.83, 29.3, 178.51);
    const ray = new THREE.Raycaster(camera, lowerTurn.clone().sub(camera).normalize(), 0, camera.distanceTo(lowerTurn) + 0.01);
    const meshes: THREE.Mesh[] = [];
    scene.root.traverseVisible(object => {
      if (object instanceof THREE.Mesh && ray.layers.test(object.layers)) meshes.push(object);
    });
    const [hit] = ray.intersectObjects(meshes, false);
    expect(hit?.point.y, hit?.object.name).toBeCloseTo(lowerTurn.y, 2);

    // Feed the street camera to the scene's render hook so it attaches the overlay.
    const world = new THREE.Scene();
    world.fog = new THREE.Fog(0, 25, 180);
    world.add(scene.root);
    const streetCamera = new THREE.PerspectiveCamera();
    streetCamera.position.copy(camera);
    streetCamera.updateMatrixWorld();
    const floor = meshes.find(mesh => mesh.userData.gteki_source === "plateau"
      && (mesh.userData.gteki_role ?? mesh.name) === "floor");
    assert(floor instanceof THREE.Mesh && floor.material instanceof THREE.Material, "Expected the station floor render probe");
    floor.onBeforeRender(stubRenderer(), world, streetCamera, floor.geometry, floor.material, null as never);
    scene.update?.(0, 0);

    const railway = scene.root.getObjectByName("ctx_rail_all");
    assert(railway instanceof THREE.Mesh && railway.material instanceof THREE.Material, "Expected the built railway overlay");
    // CPU raycasts ignore clipping. For intersection clipping, every plane must clip this point.
    const { clippingPlanes, clipIntersection } = railway.material;
    const clipsLowerTurn = clipIntersection && clippingPlanes != null && clippingPlanes.length > 0
      && clippingPlanes.every(plane => plane.distanceToPoint(lowerTurn) < 0);
    expect(clipsLowerTurn, "Railway overlay must clip the x39 lower turn").toBe(true);
  } finally {
    scene.dispose?.();
  }
}, 30_000);

it.each(["high", "low"] as const)("walks and guides over surveyed x39 surfaces with station-owned guards at %s quality", async tier => {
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
    // Probe both edges from the supported centre of each surveyed switchback flight.
    const stationGround = explorerTargets(walkable, [], []).ground;
    for (const [x, z, y, dx, dz] of [
      [171.979, 179.125, 32.183, 0.224, 0.557],
      [171.417, 180.996, 30.717, 0.362, -0.478],
      [173.415, 181.033, 29.673, 0.477, 0.363],
    ] as const) {
      const ray = new THREE.Raycaster(new THREE.Vector3(x, y + 0.2, z), new THREE.Vector3(0, -1, 0), 0, 0.4);
      expect.soft(castAll(ray, stationGround)[0]?.point.y, `station support at ${x}, ${z}`).toBeCloseTo(y, 2);
      for (const side of [-1, 1]) {
        const target = { x: x + side * dx, z: z + side * dz };
        const blocked = resolveWalls(target.x, target.z, WALKER_BODY.radiusM, y, WALKER_BODY.bodyTopM, walls);
        const pushInward = side * ((target.x - blocked.x) * dx + (target.z - blocked.z) * dz);
        expect.soft(pushInward, `station guard at ${x}, ${z}, side ${side}`).toBeGreaterThan(0.04);
      }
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
    expect.soft(position.distanceTo(across), "walker stops before crossing the rail").toBeGreaterThan(WALKER_BODY.radiusM);

    const route = router.route("s40_j", "x39", DEFAULT_PROFILE);
    if (!route.ok) throw new Error("No guide route from the B1 concourse to x39");
    const stairStep = route.steps.findIndex(step => step.edgeId === "s39_f__x39");
    expect(stairStep).toBeGreaterThan(0);
    const nav = (await navmeshPaths())!;
    const line = routePolyline(bundle, route, undefined, nav.edges, nav.joins);
    expect(line.some(point => point.sceneGap)).toBe(false);
    const points = line.map(p => ({ x: p.x, y: p.z, z: -p.y }));
    const lengths = cumulativeLengths(points);
    let worst = { error: -1, x: 0, z: 0, feet: 0, surface: 0 };
    const ray = new THREE.Raycaster();
    ray.far = 1.5;
    for (let s = 0; s < lengths.at(-1)!; s += 0.01) {
      const foot = samplePolyline(points, lengths, s);
      if (line[foot.segment + 1]?.stepIndex !== stairStep) continue;
      ray.set(new THREE.Vector3(foot.x, foot.y + 0.75, foot.z), down);
      const surface = castAll(ray, ground)[0]?.point.y ?? NaN;
      const error = Math.abs(foot.y - surface);
      if (!Number.isFinite(error) || error > worst.error) worst = { error, x: foot.x, z: foot.z, feet: foot.y, surface };
      if (!Number.isFinite(error)) break;
    }
    console.log(`x39 guide ${tier}: ${JSON.stringify(worst)}`);
    expect(worst.error, "maximum guided foot-to-surface error (including stair nosings)").toBeLessThan(0.20);
  } finally {
    live.stairwellCut.dispose();
    disposePortalCuts(portal);
    scene.dispose?.();
  }
}, 30_000);

it("keeps the x39 walk route and collision on the flights and level landings", async () => {
  const bundle = await loadBundle("stations/ikebukuro");
  const scene = await loadScene("ikebukuro", bundle, "low", false);
  try {
    const ground = explorerTargets(scene.walkable, [], []).ground;
    prepareRayTrees(ground);
    const inAuthoredFootprint = (point: THREE.Vector3) => {
      // The lower landing apron meets the surveyed floor behind the short flight.
      if (Math.abs(point.y - 29.84) < 0.04 && point.x <= 173.94) return true;
      // Two existing walk bridges fill missing patches on the middle flight's top treads.
      const dx = point.x - 170.414, dz = point.z - 181.159;
      const downFlight = dx * 0.797 + dz * 0.604;
      const acrossFlight = dx * 0.604 - dz * 0.797;
      if (acrossFlight >= -0.04 && acrossFlight <= 1.51 && (
        (Math.abs(point.y - 31.07) < 0.04 && downFlight >= -0.04 && downFlight <= 0.30)
        || (Math.abs(point.y - 30.893) < 0.04 && downFlight >= 0.22 && downFlight <= 0.56)
      )) return true;
      // The upper landing may continue behind the surveyed top tread, within its width.
      const across = (point.z - 178.354) / (179.753 - 178.354);
      const lip = THREE.MathUtils.lerp(172.431, 172.993, across);
      return across >= -0.03 && across <= 1.03 && point.x >= lip - 0.04
        && point.x <= lip + 1.24 && Math.abs(point.y - 32.646) < 0.04;
    };
    const inStairwell = (p: THREE.Vector3) => p.x >= 168.09 && p.x < 176.36
      && p.z >= 178.30 && p.z < 182.56 && p.y >= 29.29 && p.y < 35.05;
    const surveyed = ground.filter(mesh => mesh.userData.gteki_source === "plateau");
    const ray = new THREE.Raycaster();
    const down = new THREE.Vector3(0, -1, 0);
    const supported = (point: THREE.Vector3, targets: readonly THREE.Object3D[], tolerance: number) => {
      ray.set(point.clone().addScaledVector(down, -tolerance), down);
      ray.far = 2 * tolerance;
      return castAll(ray, targets).length > 0;
    };
    const stray: number[][] = [];
    const point = new THREE.Vector3();
    for (const mesh of ground) {
      if (!(mesh instanceof THREE.Mesh) || surveyed.includes(mesh)) continue;
      const vertices = mesh.geometry.getAttribute("position");
      for (let i = 0; i < vertices.count; i++) {
        point.fromBufferAttribute(vertices, i).applyMatrix4(mesh.matrixWorld);
        if (inStairwell(point) && !inAuthoredFootprint(point) && !supported(point, surveyed, 0.04)) {
          stray.push(point.toArray());
        }
      }
    }
    expect.soft(stray, "walkable geometry in the switchback must stay on the flights and level landings").toEqual([]);

    const route = createRouter(bundle).route("s40_j", "x39", DEFAULT_PROFILE);
    assert(route.ok, "Expected the real route to the x39 street exit");
    const stairStep = route.steps.findIndex(step => step.edgeId === "s39_f__x39");
    expect(stairStep).toBeGreaterThan(0);
    const nav = (await navmeshPaths())!;
    const stairPoints = routePolyline(bundle, route, undefined, nav.edges, nav.joins).filter(p => p.stepIndex === stairStep);
    expect(stairPoints.length).toBeGreaterThan(0);
    const unsupported = stairPoints.filter(p => {
      point.set(p.x, p.z, -p.y);
      return p.sceneGap || !supported(point, ground, 0.19)
        || (inStairwell(point) && !inAuthoredFootprint(point) && !supported(point, surveyed, 0.19));
    });
    expect(unsupported, "street-to-concourse guide points must have stair or landing support").toEqual([]);
  } finally {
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
    // The new landing's east face closes the exposed edge below the top tread.
    const landingFascia = [173.712, 32.50, 179.0535];
    // Between bottom probes, a ray passes below the east return beyond the surveyed floor.
    const floorEdge = [175.308, 29.29, 178.442];
    const points = [...eastWall, westWall, landingFascia, floorEdge].map(point => new THREE.Vector3(...point as [number, number, number]));
    const covered = points.map(point => {
      const distance = desktop.distanceTo(point);
      const ray = new THREE.Raycaster(desktop, point.clone().sub(desktop).normalize(), 0, distance + 0.01);
      const [hit] = ray.intersectObject(enclosure, false);
      return !!hit && hit.point.distanceTo(point) < 0.01;
    });
    expect(covered, "east return, east return, west return, upper landing fascia, floor edge").toEqual([true, true, true, true, true]);

    // The landing guard crosses this line to the surveyed upper flight in the golden frame.
    const upperTread = new THREE.Vector3(171.228, 31.719, 179.008);
    const stairView = new THREE.Raycaster(desktop, upperTread.clone().sub(desktop).normalize(), 0, desktop.distanceTo(upperTread));
    const panels = stairView.intersectObject(enclosure).filter(hit => hit.object instanceof THREE.Mesh
      && hit.object.material instanceof THREE.Material && hit.object.material.transparent);
    expect(panels.map(hit => hit.point.toArray()), "translucent panels over the upper flight").toEqual([]);
  } finally {
    scene.dispose?.();
  }
}, 30_000);

it("shows the surveyed 29.30 m floor beside the lower landing and closes the step up to the slab", async () => {
  const bundle = await loadBundle("stations/ikebukuro");
  const scene = await loadScene("ikebukuro", bundle, "low", false);
  try {
    const ray = new THREE.Raycaster(), visible: THREE.Mesh[] = [];
    scene.root.traverseVisible(o => { if (o instanceof THREE.Mesh && ray.layers.test(o.layers)) visible.push(o); });
    const ground = explorerTargets(scene.walkable, [], []).ground;
    const down = new THREE.Vector3(0, -1, 0);
    for (const [x, y] of [[172.6, -178.5], [172.5, -179.2], [172.8, -179.65]] as const) {
      ray.set(new THREE.Vector3(x, 31, -y), down);
      for (const [name, targets] of [["seen", visible], ["walked", ground]] as const) {
        const height = castAll(ray, targets)[0]?.point.y ?? NaN;
        expect.soft(Math.abs(height - 29.3), `${name} floor at ${x}, ${y}: ${height}`).toBeLessThan(0.02);
      }
    }
    // The surveyed edge between the floor and our slab, west and south, in ENU. Look at it from 0.3 m inside the floor.
    const enclosure = scene.root.getObjectByName("ikebukuro-exit-stair-enclosures")!;
    const edge = [[172.402, -178.31], [172.447, -178.665], [172.281, -178.687], [172.407, -179.839], [172.9, -179.78]] as const;
    for (let i = 1; i < edge.length; i++) {
      const [x0, y0] = edge[i - 1]!, [x1, y1] = edge[i]!, length = Math.hypot(x1 - x0, y1 - y0);
      const inward = new THREE.Vector3(-(y1 - y0) / length, 0, -(x1 - x0) / length);
      for (const t of [0.1, 0.5, 0.9]) for (const height of [29.32, 29.57, 29.82]) {
        const point = new THREE.Vector3(x0 + (x1 - x0) * t, height, -(y0 + (y1 - y0) * t));
        ray.set(point.clone().addScaledVector(inward, 0.3), inward.clone().negate());
        const hit = castAll(ray, visible)[0];
        expect.soft(hit?.point.distanceTo(point), `step face at ${point.toArray()}`).toBeLessThan(0.02);
        expect.soft(hit?.object.uuid, `stone edge at ${point.toArray()}`).toBe(enclosure.uuid);
      }
    }
  } finally {
    scene.dispose?.();
  }
}, 30_000);
