// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { readFileSync } from "node:fs";
import { enuToRenderer } from "../../../../packages/geo/src/index.ts";
import { WALKER_BODY, type SceneContext } from "@gteki/scene-api";
import { parseStationFiles } from "@gteki/schema";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { expect, it, vi } from "vitest";
import { bodyBlock, hitNormal, type CastFn } from "../../../../apps/web/src/explorer/bodyCollision.ts";
import * as portalCut from "../../../../apps/web/src/explorer/portalCut.ts";
import { fitCentralExit } from "../../../../apps/web/src/ui/centralExitPaths.ts";
import { navmeshPaths } from "../../gteki/scene.ts";
import graph from "../../gteki/graph.json";
import pois from "../../gteki/pois.json";
import manifest from "../../gteki/station.json";
import tenants from "../../gteki/tenants.json";
import { buildDepatoInterior } from "./interior.ts";
import { buildPilotScene, ikebukuroDepatoLayouts, previewBundle } from "./pilot.ts";

it("protects public passages from room cuts, door cuts through the floor, and all cuts at Northeast B1 storefronts", async () => {
  const station = parseStationFiles(manifest, graph, pois, tenants);
  if (!station.ok) throw new Error("Ikebukuro station files failed validation");
  const ctx = { THREE, bundle: previewBundle(station.bundle), enuToRenderer, quality: "low" } as SceneContext;
  const shellReached = new Error("Station shell cuts captured");
  const cut = vi.spyOn(portalCut, "cutRegions").mockImplementationOnce(() => { throw shellReached; });
  try {
    const base = () => ({ root: new THREE.Group(), walkable: [], dispose() {} });
    await expect(buildPilotScene(ctx, base, [])).rejects.toBe(shellReached);
    const [, regions] = cut.mock.calls[0]!;
    // Seibu's room, annex and entrance precede the rollout. The Tobu landing follows it.
    expect(regions.slice(0, 3).map(r => r.bounds.min.toArray())).toEqual([
      [0, 27.6, 69.9], [13, 27.6, 179.9], [13, 27.6, 60],
    ]);
    const rollout = regions.slice(3, -1);
    const doorCount = ikebukuroDepatoLayouts().slice(1, -1)
      .filter(({ input }) => !["esola-ikebukuro", "ikebukuro-pparco"].includes(input.store.id))
      .flatMap(({ input }) => input.entrances).length;
    const rooms = rollout.slice(0, -doorCount);
    const floorUp = new THREE.Vector3(0, 1, 0);
    const floorDown = new THREE.Vector3(0, -1, 0);
    const floorCuttingDoors = rollout.slice(-doorCount).filter(cut => cut.accepts(floorUp) || cut.accepts(floorDown));
    const isCut = (point: THREE.Vector3) => rollout.some(region =>
      region.bounds.containsPoint(point) && region.planes.every(plane => plane(point) >= 0));
    expect(isCut(new THREE.Vector3(89, 28.45, -119)), "PARCO B1 store interior").toBe(true);

    const overlaps = (cuts: typeof rollout, box: THREE.Box3) => cuts.some(region =>
      !region.bounds.clone().intersect(box).getSize(new THREE.Vector3()).toArray().some(size => size <= 0));
    const conflicts = station.bundle.edges.flatMap(edge => {
      if (edge.paid !== false || edge.closed || (edge.mode !== "walk" && edge.mode !== "stairs")) return [];
      const path = edge.geometry!.map(p => new THREE.Vector3(...enuToRenderer({ ...p, z: p.z! })));
      return path.slice(1).flatMap((end, i) => {
        const box = new THREE.Box3().setFromPoints([path[i]!, end]);
        box.min.sub(new THREE.Vector3(2, 0.1, 2));
        box.max.add(new THREE.Vector3(2, 3.65, 2));
        const conflicts = overlaps(rooms, box) ? [`${edge.id} segment ${i + 1}`] : [];
        const floor = box.clone();
        floor.max.y = Math.max(path[i]!.y, end.y) + 0.1;
        if (overlaps(floorCuttingDoors, floor)) conflicts.push(`${edge.id} segment ${i + 1} floor`);
        return conflicts;
      });
    });
    const northeast = new THREE.Box3(
      new THREE.Vector3(71.7, 28.35, -115.9), new THREE.Vector3(86.4, 32.1, -104.6),
    );
    if (overlaps(rollout, northeast)) conflicts.push("Northeast B1 passage and shopfronts");
    if (isCut(new THREE.Vector3(71.473, 30.249, -110.921))) conflicts.push("Northeast B1 wall beneath the exit sign");
    expect(conflicts).toEqual([]);
  } finally {
    cut.mockRestore();
  }
});

it("keeps the approach to n_h walkable and opens the PARCO B1 threshold to both walker rays", async () => {
  const station = parseStationFiles(manifest, graph, pois, tenants);
  if (!station.ok) throw new Error("Ikebukuro station files failed validation");
  const ctx = { THREE, bundle: previewBundle(station.bundle), enuToRenderer, quality: "low" } as SceneContext;
  const bytes = readFileSync(new URL("../../gteki/assets/ikebukuro_b1_lit.glb", import.meta.url));
  const loader = new GLTFLoader().register(() => ({
    name: "headless-station-textures",
    loadTexture: async () => new THREE.Texture(),
  }));
  const { scene } = await loader.parseAsync(new Uint8Array(bytes).buffer, "");
  const wall = scene.getObjectByName("wall") as THREE.Mesh;
  const floor = scene.getObjectByName("floor") as THREE.Mesh;
  wall.material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  const entrance = ikebukuroDepatoLayouts().find(plan => plan.input.store.id === "ikebukuro-parco")!
    .input.entrances.find(door => door.level === "B1")!;
  const { position } = station.bundle.nodes.find(node => node.id === "n_h")!;
  const start = new THREE.Vector3(...enuToRenderer({ ...position, z: position.z! }));
  const towardDoor = new THREE.Vector3(entrance.point[0], start.y, entrance.point[1]).sub(start);
  const distanceIntoStore = towardDoor.length() + 2;
  const direction = towardDoor.normalize();

  const shellCut = new Error("Station shell cut completed");
  const realCut = portalCut.cutRegions;
  const cut = vi.spyOn(portalCut, "cutRegions").mockImplementationOnce((...args) => {
    realCut(...args);
    throw shellCut;
  });
  try {
    const base = () => ({ root: scene, walkable: [floor], colliders: [wall], dispose() {} });
    await expect(buildPilotScene(ctx, base, [])).rejects.toBe(shellCut);
    const wallHits = [0.45, 1.25].map(height => {
      const origin = start.clone().add(new THREE.Vector3(0, height, 0));
      const ray = new THREE.Raycaster(origin, direction, 0, distanceIntoStore);
      return { height, distance: ray.intersectObject(wall)[0]?.distance };
    });
    expect(wallHits.filter(hit => hit.distance !== undefined)).toEqual([]);

    // The guide bends just inside the doorway. Both walker rays must clear the wall behind it, too.
    const guidePoint = (part: string) => {
      const node = ctx.bundle.nodes.find(n => n.id === `depato-ikebukuro-parco-B1-${part}`)!;
      return new THREE.Vector3(...enuToRenderer({ ...node.position, z: node.position.z! }));
    };
    const inside = guidePoint("inside0");
    const intoAisle = guidePoint("approach0").sub(inside).normalize();
    for (const height of [0.45, 1.25]) {
      const origin = inside.clone().add(new THREE.Vector3(0, height, 0));
      const ray = new THREE.Raycaster(origin, intoAisle, 0, 2);
      expect.soft(ray.intersectObject(wall)[0]?.distance, `inside PARCO at ${height} m`).toBeUndefined();
    }

    const cast: CastFn = (origin, dir, far) => {
      const hit = new THREE.Raycaster(origin, dir, 0, far).intersectObject(wall)[0];
      return hit ? { distance: hit.distance, normal: hitNormal(hit, dir) } : null;
    };
    // A clear centerline can still catch the walker's shoulder on the angled wall. Check both directions.
    for (let step = 0; step < 40; step++) {
      const from = inside.clone().addScaledVector(intoAisle, step * 0.05);
      const to = from.clone().addScaledVector(intoAisle, 0.05);
      expect(bodyBlock(from, to, cast, WALKER_BODY.radiusM), `PARCO inward step ${step}`).toBeNull();
      expect(bodyBlock(to, from, cast, WALKER_BODY.radiusM), `PARCO outward step ${step}`).toBeNull();
    }

    const approach = station.bundle.edges.find(edge => edge.id === "c_n__n_h")!.geometry!;
    const previous = approach.at(-2)!;
    const back = new THREE.Vector3(...enuToRenderer({ ...previous, z: previous.z! })).sub(start).setY(0).normalize();
    const approachProbes = [
      new THREE.Vector3(65.60, 29.5, -112.08),
      ...[2, 1, 0.5, 0].map(distance => start.clone().addScaledVector(back, distance).setY(29.5)),
    ];
    for (const origin of approachProbes) {
      const ray = new THREE.Raycaster(origin, new THREE.Vector3(0, -1, 0), 0, 1.5);
      const hit = ray.intersectObject(floor)[0];
      expect(hit?.point.y ?? NaN, `ground at ${origin.x}, ${origin.z}`).toBeCloseTo(28.45, 1);
    }
  } finally {
    cut.mockRestore();
  }
});

it("keeps the surveyed Exit 22 steps and the two-way public walk past the PARCO escalators", async () => {
  const nav = (await navmeshPaths())!;
  const edges = { ...nav.edges };
  for (const id of ["n_c__x22", "n_c__n_e"]) {
    expect(fitCentralExit(edges, id)).toBe(true);
    // The original treads and walls now survive the rollout. Both directions must use the public bake.
    expect.soft(edges[id], id).toEqual(nav.edges[id]);
  }

  const station = parseStationFiles(manifest, graph, pois, tenants);
  if (!station.ok) throw new Error("Ikebukuro station files failed validation");
  const ctx = { THREE, bundle: previewBundle(station.bundle), enuToRenderer, quality: "low", previewNext: true } as SceneContext;
  const plan = ikebukuroDepatoLayouts().find(layout => layout.input.store.id === "ikebukuro-parco")!;
  const interior = buildDepatoInterior(ctx, plan);
  try {
    interior.setAvatar({ x: 85.43, y: plan.height("B1"), z: -109.8 });
    interior.update(new THREE.PerspectiveCamera());
    interior.root.updateMatrixWorld(true);
    const cast: CastFn = (origin, dir, far) => {
      const hit = new THREE.Raycaster(origin, dir, 0, far).intersectObjects(interior.colliders, false)[0];
      return hit ? { distance: hit.distance, normal: hitNormal(hit, dir) } : null;
    };
    for (const direction of ["forward", "reverse"] as const) {
      const path = nav.edges.n_c__n_e![direction]!.map(([x, y, z]) => new THREE.Vector3(...enuToRenderer({ x, y, z })));
      for (let i = 1; i < path.length; i++) {
        expect.soft(bodyBlock(path[i - 1]!, path[i]!, cast, WALKER_BODY.radiusM), `PARCO ${direction} segment ${i}`).toBeNull();
      }
    }
  } finally {
    interior.dispose();
  }
});
