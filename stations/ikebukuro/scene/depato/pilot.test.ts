// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { readFileSync } from "node:fs";
import { enuToRenderer } from "../../../../packages/geo/src/index.ts";
import type { SceneContext } from "@gteki/scene-api";
import { parseStationFiles } from "@gteki/schema";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { expect, it, vi } from "vitest";
import * as portalCut from "../../../../apps/web/src/explorer/portalCut.ts";
import graph from "../../gteki/graph.json";
import pois from "../../gteki/pois.json";
import manifest from "../../gteki/station.json";
import tenants from "../../gteki/tenants.json";
import { buildPilotScene, ikebukuroDepatoLayouts, previewBundle } from "./pilot.ts";

it("keeps rollout room cuts out of public passages and all rollout cuts out of Northeast B1 storefronts", async () => {
  const station = parseStationFiles(manifest, graph, pois, tenants);
  if (!station.ok) throw new Error("Ikebukuro station files failed validation");
  const ctx = { THREE, bundle: previewBundle(station.bundle), enuToRenderer, quality: "low" } as SceneContext;
  const shellReached = new Error("Station shell cuts captured");
  const cut = vi.spyOn(portalCut, "cutRegions").mockImplementationOnce(() => { throw shellReached; });
  try {
    const base = () => ({ root: new THREE.Group(), walkable: [], dispose() {} });
    await expect(buildPilotScene(ctx, base, [])).rejects.toBe(shellReached);
    const [, regions] = cut.mock.calls[0]!;
    // The Seibu room/entrance and the Tobu escalator landing are separate cuts.
    const rollout = regions.slice(2, -1);
    const doorCount = ikebukuroDepatoLayouts().slice(1, -1)
      .filter(({ input }) => !["esola-ikebukuro", "ikebukuro-pparco"].includes(input.store.id))
      .flatMap(({ input }) => input.entrances).length;
    const rooms = rollout.slice(0, -doorCount);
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
        return overlaps(rooms, box) ? [`${edge.id} segment ${i + 1}`] : [];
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

it("opens the PARCO B1 threshold to both walker rays from n_h", async () => {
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
    const base = () => ({ root: scene, walkable: [], colliders: [wall], dispose() {} });
    await expect(buildPilotScene(ctx, base, [])).rejects.toBe(shellCut);
    const wallHits = [0.45, 1.25].map(height => {
      const origin = start.clone().add(new THREE.Vector3(0, height, 0));
      const ray = new THREE.Raycaster(origin, direction, 0, distanceIntoStore);
      return { height, distance: ray.intersectObject(wall)[0]?.distance };
    });
    expect(wallHits.filter(hit => hit.distance !== undefined)).toEqual([]);
  } finally {
    cut.mockRestore();
  }
});
