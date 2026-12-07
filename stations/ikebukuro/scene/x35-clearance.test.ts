import { readFileSync } from "node:fs";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { expect, it } from "vitest";
import { CameraCut } from "../../../apps/web/src/explorer/cameraCut.ts";
import { Explorer } from "../../../apps/web/src/explorer/explorer.ts";
import { buildGreybox } from "../../../apps/web/src/explorer/greybox.ts";
import { greyboxSceneProbes } from "../../../apps/web/src/explorer/greyboxScene.ts";
import { cutPortals, disposePortalCuts, type PortalCutResources } from "../../../apps/web/src/explorer/portalCut.ts";
import { floorProbe } from "../../../apps/web/src/explorer/routeGaps.ts";
import { explorerTargets } from "../../../apps/web/src/explorer/raycast.ts";
import { cutStairwells, stairwellWells } from "../../../apps/web/src/explorer/stairwellCut.ts";
import { wallToRenderer } from "../../../apps/web/src/explorer/walker.ts";
import { loadBundle } from "../../../packages/godot/src/load-bundle.ts";
import { loadScene } from "../../../packages/godot/src/route-clip-audit.ts";
import { createRouter, DEFAULT_PROFILE } from "../../../packages/navigation/src/index.ts";
import { loadKitCatalog, type CatalogPlacement } from "./kit_catalog_loader.ts";
import kitPlacements from "./kit_placements.json";

const toRenderer = (x: number, y: number, z: number) => new THREE.Vector3(x, z, -y);
const loader = new GLTFLoader().register(() => ({
  name: "headless-catalog-textures",
  loadTexture: async () => new THREE.Texture(),
}));
const loadGlb = (uri: string) => {
  const bytes = readFileSync(new URL(`../gteki/${uri}`, import.meta.url));
  return loader.parseAsync(new Uint8Array(bytes).buffer, "");
};

it("keeps the x35 escalator dressing out of the surveyed stair divider", async () => {
  const lane = (kitPlacements.placements as unknown as CatalogPlacement[]).find(p => p.anchor === "esc01_l2")!;
  const kit = await loadKitCatalog(THREE, {
    assetUrl: uri => uri.endsWith(".glb") ? uri : null,
    loadGlb,
    loadTexture: async () => new THREE.Texture(),
  }, [lane], false);
  const { group } = kit.build(THREE, new THREE.Texture(), toRenderer);
  const station = await loadGlb("assets/ikebukuro_b1_lit.glb");
  const barriers = station.scene.getObjectByName("barriers") as THREE.Mesh;
  const position = barriers.geometry.getAttribute("position");
  const point = new THREE.Vector3();
  const frame = new THREE.Matrix4().makeRotationY(Math.atan2(0.792, 0.611))
    .setPosition(154, 0, -18.5).invert();
  const divider = new THREE.Box3();
  for (let i = 0; i < position.count; i++) {
    point.fromBufferAttribute(position, i).applyMatrix4(frame);
    if (point.z >= -4.55 && point.z <= 0.13 && point.x > -1.03 && point.x < -0.90 &&
        point.y > 29.95 && point.y < 32.40) divider.expandByPoint(point);
  }

  const dressing = new THREE.Box3();
  const matrix = new THREE.Matrix4();
  let handrailTop = -Infinity;
  let balustradeTop = -Infinity;
  for (const object of group.children as THREE.InstancedMesh[]) {
    const material = object.material as THREE.Material;
    object.getMatrixAt(0, matrix);
    matrix.premultiply(frame);
    const vertices = object.geometry.getAttribute("position");
    for (let i = 0; i < vertices.count; i++) {
      dressing.expandByPoint(point.fromBufferAttribute(vertices, i).applyMatrix4(matrix));
      if (vertices.getX(i) >= 0) continue; // Only the divider-side belt and glass.
      if (material.name === "gteki_rubber_black") handrailTop = Math.max(handrailTop, point.y);
      if (material.name === "gteki_glass_clear") balustradeTop = Math.max(balustradeTop, point.y);
    }
  }
  const overlap = dressing.isEmpty() || divider.isEmpty() || dressing.intersectsBox(divider);
  expect(overlap, `x35 dressing max X ${dressing.max.x}, divider min X ${divider.min.x}`).toBe(false);
  expect(handrailTop, "x35 divider-side handrail must crest above the balustrade").toBeGreaterThan(balustradeTop);
});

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
