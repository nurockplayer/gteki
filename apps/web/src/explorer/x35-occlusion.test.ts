import * as THREE from "three";
import { expect, it } from "vitest";
import { CameraCut } from "./cameraCut.ts";
import { Explorer } from "./explorer.ts";
import { buildGreybox } from "./greybox.ts";
import { greyboxSceneProbes } from "./greyboxScene.ts";
import { cutPortals, disposePortalCuts, type PortalCutResources } from "./portalCut.ts";
import { floorProbe } from "./routeGaps.ts";
import { explorerTargets } from "./raycast.ts";
import { cutStairwells, stairwellWells } from "./stairwellCut.ts";
import { wallToRenderer } from "./walker.ts";
import { loadBundle } from "../../../../packages/godot/src/load-bundle.ts";
import { loadScene } from "../../../../packages/godot/src/route-clip-audit.ts";
import { createRouter, DEFAULT_PROFILE } from "../../../../packages/navigation/src/index.ts";

it("occludes Exit 22 behind the x35 enclosure from the golden camera", async () => {
  const bundle = await loadBundle("stations/ikebukuro");
  const station = await loadScene("ikebukuro", bundle, "high", false);
  const portal: PortalCutResources = { geometries: [], materials: [], portalMeshes: new Map(), originals: new Map(), clippedMeshes: [], instances: [] };
  let stairwell: ReturnType<typeof cutStairwells> | undefined;
  try {
    const { root, walkable, colliders = [], cameraBlockers = [] } = station;
    const enclosure = root.getObjectByName("ikebukuro-exit-stair-enclosures") as THREE.Mesh | undefined;
    const originalGeometry = enclosure?.geometry;
    const targets = explorerTargets(walkable, colliders, cameraBlockers);
    const router = createRouter(bundle);
    const traversable = (edge: (typeof bundle.edges)[number]) => edge.attributes?.deferredScene !== true && router.isTraversable(edge, DEFAULT_PROFILE);
    const greybox = buildGreybox(bundle, traversable, floorProbe(new THREE.Raycaster(), targets.ground, true),
      greyboxSceneProbes(targets.collider, (station.walls ?? []).map(wallToRenderer)), "high");
    cutPortals(root, [...greybox.openings, ...(station.openings ?? [])], portal, new Set(targets.ground));
    stairwell = cutStairwells(root, stairwellWells(bundle, traversable), {
      tier: "high", walkable: new Set(targets.ground), collision: [...walkable, ...colliders, ...cameraBlockers],
    });

    const scene = new THREE.Scene().add(root);
    const camera = new THREE.PerspectiveCamera(60, 1.6, 0.05, 2000);
    camera.position.set(156.04537, 31.97395, -17.26117);
    const obj = new THREE.Object3D();
    obj.position.set(80, 34.822, -114.5);
    camera.lookAt(obj.position);
    const explorer = Object.assign(Object.create(Explorer.prototype), {
      scene, camera, cameraCut: new CameraCut(), occluders: [], skyTargets: targets.sky, signMeshes: new Set(),
    });
    explorer.buildOccluders(root);
    station.update?.(0, 0, camera);
    scene.updateMatrixWorld(true);
    obj.updateMatrixWorld(true);
    camera.updateMatrixWorld(true);
    explorer.refreshOccluders();

    expect(explorer.labelOccluded({ obj, occluded: "none" })).toBe("geometry");
    expect(enclosure?.geometry).toBe(originalGeometry);
  } finally {
    stairwell?.dispose();
    disposePortalCuts(portal);
    station.dispose();
  }
}, 30_000);
