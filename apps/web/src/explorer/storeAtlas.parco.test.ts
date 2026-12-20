// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { enuToRenderer } from "@gteki/geo";
import type { SceneContext } from "@gteki/scene-api";
import { parseStationFiles } from "@gteki/schema";
import * as THREE from "three";
import { expect, it } from "vitest";
import directory from "../../../../stations/ikebukuro/data/depato-floors.json";
import graph from "../../../../stations/ikebukuro/gteki/graph.json";
import manifest from "../../../../stations/ikebukuro/gteki/station.json";
import pois from "../../../../stations/ikebukuro/gteki/pois.json";
import tenants from "../../../../stations/ikebukuro/gteki/tenants.json";
import { buildDepatoInterior } from "../../../../stations/ikebukuro/scene/depato/interior.ts";
import { depatoFrontages } from "../../../../stations/ikebukuro/scene/depato/layout.ts";
import { previewBundle } from "../../../../stations/ikebukuro/scene/depato/pilot.ts";
import { upperGalleryPlan } from "../../../../stations/ikebukuro/scene/depato/upper-gallery.ts";
import { loadExhibitPlan, loadStoreAtlas } from "./storeAtlas.ts";
import { planViewpoints, type CounterBox, type PieceBox } from "./storeInteriorViews.ts";

const levels = ["2F", "3F", "4F", "5F", "6F", "7F", "8F"];
for (const [id, wing, counts] of [
  ["ikebukuro-parco", "type1", [11, 8, 15, 16, 17, 14, 10]],
  ["ikebukuro-pparco", "type2", [5, 8, 2, 1, 1, 1, 1]],
] as const) {
  it(`${id} shows each guide listing once in a detached 3D gallery, only in the opted-in preview`, async () => {
    const station = parseStationFiles(manifest, graph, pois, tenants);
    if (!station.ok) throw new Error("Invalid station");
    const bundle = previewBundle(station.bundle), before = JSON.stringify(bundle);
    const ctx = { THREE, enuToRenderer, bundle, quality: "low" } as SceneContext;
    const ordinary = (await loadStoreAtlas("ikebukuro", bundle)).find(s => s.id === id)!;
    const preview = (await loadStoreAtlas("ikebukuro", bundle, true)).find(s => s.id === id)!;
    expect(ordinary.floors.map(f => f.level)).toEqual(["B2", "B1", "1F"]);
    expect(preview.floors.slice(0, 3)).toEqual(ordinary.floors);
    expect(preview.floors.filter(f => f.exhibit).map(f => f.level)).toEqual(levels);
    expect(preview.directoryFloors).toEqual(ordinary.directoryFloors);
    expect(await loadExhibitPlan("ikebukuro", station.bundle, id, "2F")).toBeNull();
    for (const level of ["B2", "B1", "1F", "M2F", "9F"]) expect(upperGalleryPlan(id, level)).toBeNull();
    if (wing === "type1") expect(preview.directoryFloors!.find(f => f.level === "M2F")!.tenants).toHaveLength(4);

    const treatments = new Set<string>();
    for (const [index, level] of levels.entries()) {
      const floor = preview.floors[index + 3]!;
      const plan = (await loadExhibitPlan("ikebukuro", bundle, id, level))!;
      const row = directory.stores.find(s => s.id === id)!.floors.find(f => f.level === level)!;
      expect(plan.floors).toEqual([row]);
      expect(plan.input.entrances).toEqual([]);
      expect(plan.plate(level).footprint).toEqual(floor.footprint);
      expect(floor.source).toBe(`https://ikebukuro.parco.jp/floor/detail/?f=${level.toLowerCase()}&ft=${wing}`);
      expect(floor.tenants).toHaveLength(counts[index]!);
      expect(floor.tenants.map(t => t.ja)).toEqual(row.tenants.map(t => t.ja));
      const { counters, capacity } = depatoFrontages(plan, plan.floors[0]!, bundle, []);
      expect(capacity.gap).toBe(0);
      const t = plan.input.floorTreatments![level]!;
      treatments.add(JSON.stringify([counters.map(c => [c.x, c.z, c.display]), t.tables, t.racks, t.figures, t.seating]));
      if (wing === "type1" && level === "7F") {
        const dining = counters.filter(c => c.display === "dining").map(c => row.tenants[c.listing!]!.ja);
        expect(dining).toContain("洋麺屋五右衛門");
        expect(dining).not.toContain("パルコファクトリー");
        expect(dining).not.toContain("池袋東口アイクリニック");
      }
      const room = buildDepatoInterior(ctx, plan);
      try {
        expect(room.walkable).toHaveLength(1);
        expect(room.connectorRoot.children).toHaveLength(0);
        expect(room.cameraBlockers).toHaveLength(0);
        const y = floor.elevation, ray = new THREE.Raycaster();
        for (const c of counters) {
          const portal = c.kind === "boutique" || c.kind === "accessories";
          const back = c.x - c.facing * (portal ? 1.57 : 0.55);
          const front = c.x + c.facing * (portal ? 0.51 : 0.55);
          // All these plates are convex. The four corners cover the whole bay plus
          // its 2.4 m aisle, with 0.25 m clearance from the perimeter.
          for (const cx of [back - c.facing * 0.25, front + c.facing * 2.65]) {
            for (const dz of [-2.25, 2.25]) expect(plan.contains([cx, c.z + dz]), level).toBe(true);
          }
          const x = front + c.facing * 1.4;
          ray.set(new THREE.Vector3(x, y + 1, c.z), new THREE.Vector3(0, -1, 0));
          ray.far = 1.4;
          expect(ray.intersectObjects(room.walkable, false)[0]?.point.y).toBeCloseTo(y, 3);
          for (const h of [0.45, 1.58]) for (let k = 0; k < 8; k++) {
            const angle = k * Math.PI / 4;
            ray.set(new THREE.Vector3(x, y + h, c.z), new THREE.Vector3(Math.sin(angle), 0, Math.cos(angle)));
            ray.far = 0.5;
            expect(ray.intersectObjects(room.colliders, false)).toEqual([]);
          }
          room.setAvatar({ x, y, z: c.z });
        }
        room.update(new THREE.PerspectiveCamera());
        const display = room.root.getObjectByName(`retail-display-${level}`);
        expect(display).toBeInstanceOf(THREE.InstancedMesh);
        expect((display as THREE.InstancedMesh).count).toBeGreaterThan(counters.length);
        // Exercise the same ray planner against real walls, shop frames and display boards.
        room.root.updateMatrixWorld(true);
        const pieces: PieceBox[] = [], matrix = new THREE.Matrix4();
        const batch = display as THREE.InstancedMesh;
        batch.geometry.computeBoundingBox();
        for (let i = 0; i < batch.count; i++) {
          batch.getMatrixAt(i, matrix);
          const b = batch.geometry.boundingBox!.clone().applyMatrix4(matrix.premultiply(batch.matrixWorld));
          pieces.push({ min: [b.min.x, b.min.y, b.min.z], max: [b.max.x, b.max.y, b.max.z] });
        }
        const fronts = counters.map((c): CounterBox => {
          const portal = c.kind === "boutique" || c.kind === "accessories";
          return { x: portal ? c.x - 0.53 * c.facing : c.x, z: c.z, front: [c.facing, 0],
            w: portal ? 2.08 : 1.1, d: c.showcaseWidth!, top: y + (portal ? 2.34 : 0.95) };
        });
        const poses = planViewpoints({ y, clear: 3.8, footprint: floor.footprint, aisleX: plan.aisleX,
          counters: fronts, flights: [], entrances: [], pieces }, {
          floorAt(x, z, at) {
            ray.set(new THREE.Vector3(x, at + 1, z), new THREE.Vector3(0, -1, 0));
            ray.far = 1.4;
            return ray.intersectObjects(room.walkable, false)[0]?.point.y ?? null;
          },
          distance(origin, direction, far) {
            ray.set(new THREE.Vector3(...origin), new THREE.Vector3(...direction));
            ray.far = far;
            return ray.intersectObjects(room.colliders, false)[0]?.distance ?? far;
          },
        });
        expect(poses.length, level).toBeGreaterThan(0);
        expect(poses.every(p => p.id === "aisle" || p.id === "display")).toBe(true);
        const signs: number[] = [];
        room.root.traverseVisible(obj => {
          if (obj.name === `retail-tenant-signs-${level}`) signs.push(...obj.userData.listings);
        });
        expect(signs.sort((a, b) => a - b)).toEqual(row.tenants.map((_, i) => i));
      } finally { room.dispose(); }
    }
    expect(treatments.size).toBe(levels.length);
    expect(JSON.stringify(bundle)).toBe(before);
  });
}
