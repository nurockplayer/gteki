import { createRouter, DEFAULT_PROFILE } from "@gteki/navigation";
import * as THREE from "three";
import { expect, it, vi } from "vitest";
import { dressAstraB1 } from "../../../apps/web/src/explorer/astraB1.ts";
import { buildGreybox, splitWallsAtOpenings } from "../../../apps/web/src/explorer/greybox.ts";
import { greyboxSceneProbes } from "../../../apps/web/src/explorer/greyboxScene.ts";
import { cutPortals, disposePortalCuts, type PortalCutResources } from "../../../apps/web/src/explorer/portalCut.ts";
import { explorerTargets } from "../../../apps/web/src/explorer/raycast.ts";
import { floorProbe } from "../../../apps/web/src/explorer/routeGaps.ts";
import { wallToRenderer } from "../../../apps/web/src/explorer/walker.ts";
import { loadShinjukuBundle } from "../data/bundle.ts";
import { assembleScene, previewBundle } from "../gteki/scene.ts";
import { attachRailScene } from "../scene/rail-registry.ts";
import { withCanvasStub } from "./helpers/scene-digest.ts";

it("opens the B1 north end into the South Gate passage, and only there", async () => {
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  const bundle = await previewBundle(loadShinjukuBundle().bundle);
  const ctx = { THREE, bundle, quality: "low", previewNext: true, enuToRenderer: (p: { x: number; y: number; z: number }) => [p.x, p.z, -p.y], mountChunk() {} } as never;
  const station = withCanvasStub(() => attachRailScene(ctx, assembleScene(ctx)));
  const { root, walkable, colliders = [], cameraBlockers = [] } = station;
  const undress = withCanvasStub(() => dressAstraB1(root, new THREE.PerspectiveCamera(), "", false));
  root.updateMatrixWorld(true);
  const portal: PortalCutResources = { geometries: [], materials: [], portalMeshes: new Map(), originals: new Map(), clippedMeshes: [], instances: [] };
  try {
    const targets = explorerTargets(walkable, colliders, cameraBlockers);
    const router = createRouter(bundle);
    const traversable = (edge: (typeof bundle.edges)[number]) => edge.attributes?.deferredScene !== true && router.isTraversable(edge, DEFAULT_PROFILE);
    const segments = (station.walls ?? []).map(wallToRenderer);
    const greybox = buildGreybox(bundle, traversable, floorProbe(new THREE.Raycaster(), targets.ground, true), greyboxSceneProbes(targets.collider, segments), "low");
    // The end veil and its "not mapped" sign hung 1.2 m past the node, in front of the end wall. Neither is there, cut or not.
    const uncut: THREE.Object3D[] = [];
    root.traverseVisible(o => { if (o instanceof THREE.Mesh) uncut.push(o); });
    const end = new THREE.Raycaster(new THREE.Vector3(-47.57, -5.8, -224).addScaledVector(new THREE.Vector3(-0.0749, 0, -0.9972), 0.3), new THREE.Vector3(-0.0749, 0, -0.9972), 0, 1);
    expect(end.intersectObjects(uncut, false)).toHaveLength(0);
    // As Explorer.loadStation does it: the greybox openings, then the station's own.
    const openings = [...greybox.openings, ...(station.openings ?? [])];
    cutPortals(root, openings, portal, new Set(targets.ground));
    root.updateMatrixWorld(true);
    const walls = splitWallsAtOpenings(segments, openings);

    // The public dead end; the passage goes on 4.3 degrees west of north, on B1 at -7.8 m. Rays start 0.6 m before it, in front of the concourse wall.
    const along = new THREE.Vector3(-0.0749, 0, -0.9972), across = new THREE.Vector3(0.9972, 0, -0.0749);
    const ray = new THREE.Raycaster();
    ray.far = 3;
    const drawn: THREE.Object3D[] = [];
    root.traverseVisible(o => { if (o instanceof THREE.Mesh) drawn.push(o); });
    const hits = (side: number, h: number) => {
      const from = new THREE.Vector3(-47.57, -7.8 + h, -224).addScaledVector(across, side).addScaledVector(along, -0.6);
      ray.set(from, along);
      const meshes = ray.intersectObjects(drawn, false).map(hit => hit.object.name || hit.object.parent?.name || "mesh");
      const to = from.clone().addScaledVector(along, ray.far);
      const cross = (ax: number, az: number, bx: number, bz: number, px: number, pz: number) => Math.sign((bx - ax) * (pz - az) - (bz - az) * (px - ax));
      const cut = walls.filter(w => w.yMin < from.y && w.yMax > from.y
        && cross(from.x, from.z, to.x, to.z, w.ax, w.az) !== cross(from.x, from.z, to.x, to.z, w.bx, w.bz)
        && cross(w.ax, w.az, w.bx, w.bz, from.x, from.z) !== cross(w.ax, w.az, w.bx, w.bz, to.x, to.z));
      return { meshes, walls: cut.map(w => `${w.source ?? "wall"}/${w.role ?? ""}`) };
    };
    for (const side of [-0.9, 0, 0.9]) for (const h of [0.5, 1, 1.6])
      expect(hits(side, h), `${side} m across, ${h} m up`).toEqual({ meshes: [], walls: [] });
    for (const side of [-1.6, 1.6]) for (const h of [0.5, 1, 1.6]) {
      expect(hits(side, h).meshes.length, `${side} m across, ${h} m up`).toBeGreaterThan(0);
      expect(hits(side, h).walls.length, `${side} m across, ${h} m up`).toBeGreaterThan(0);
    }
  } finally {
    disposePortalCuts(portal);
    undress();
    station.dispose();
    vi.unstubAllGlobals();
  }
}, 60_000);
