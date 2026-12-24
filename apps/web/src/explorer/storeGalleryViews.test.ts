// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { enuToRenderer } from "@gteki/geo";
import type { SceneContext } from "@gteki/scene-api";
import { parseStationFiles } from "@gteki/schema";
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import graph from "../../../../stations/ikebukuro/gteki/graph.json";
import manifest from "../../../../stations/ikebukuro/gteki/station.json";
import pois from "../../../../stations/ikebukuro/gteki/pois.json";
import tenants from "../../../../stations/ikebukuro/gteki/tenants.json";
import { buildDepatoInterior } from "../../../../stations/ikebukuro/scene/depato/interior.ts";
import { previewBundle } from "../../../../stations/ikebukuro/scene/depato/pilot.ts";
import { upperGalleryPlan } from "../../../../stations/ikebukuro/scene/depato/upper-gallery.ts";
import { GALLERY_STORES, planGalleryViews } from "./storeGalleryViews.ts";
import type { PieceBox, ViewProbe } from "./storeInteriorViews.ts";

const open: ViewProbe = { floorAt: (_x, _z, y) => y, distance: (_o, _d, max) => max };
const feature = (z: number, listing: number) => ({ point: [0, z] as const, listing, facing: 1, display: "neutral" });
const plan = (features: ReturnType<typeof feature>[], probe = open, pieces: PieceBox[] = []) =>
  planGalleryViews({ y: 10, aisleX: 5, features, pieces }, probe);

describe("gallery close-ups", () => {
  it("pairs poses by the feature's listing, whatever the order or gaps", () => {
    const views = plan([feature(20, 7), feature(0, 2), feature(10, 4)]);
    expect(views.map(v => [v.listing, v.pose.eye[2], v.pose.target[2]])).toEqual([[7, 20, 20], [2, 0, 0], [4, 10, 10]]);
    expect(plan([])).toEqual([]);
  });

  it("leaves out only the frontage without ground, body room or a clear sign", () => {
    const features = [feature(0, 0), feature(10, 1), feature(20, 2)], left = (probe: ViewProbe, pieces?: PieceBox[]) =>
      plan(features, probe, pieces).map(v => v.listing);
    expect(left({ ...open, floorAt: (_x, z, y) => Math.abs(z - 10) < 2 ? null : y })).toEqual([0, 2]);
    expect(left({ ...open, distance: (o, _d, max) => Math.abs(o[2] - 10) < 2 ? 0.1 : max })).toEqual([0, 2]);
    // A display piece that is no collider, across one end of the middle sign.
    expect(left(open, [{ min: [1, 11.5, 11], max: [1.1, 13, 12] }])).toEqual([0, 2]);
  });

  it("steps in from a counter close behind and widens the lens to keep the frontage", () => {
    const [far] = plan([feature(0, 0)]), wall = 0.55 + 2.4 + 0.2;
    const [near] = plan([feature(0, 0)], { ...open, distance: (o, d, max) => d[0] > 0 ? Math.min(max, (wall - o[0]) / d[0]) : max });
    expect(far!.pose.eye[0]).toBeCloseTo(2.95);
    expect(near!.pose.eye[0]).toBeCloseTo(2.75);
    expect(near!.pose.fov).toBeGreaterThan(far!.pose.fov);
  });
});

describe("gallery close-ups in the built rooms", () => {
  const station = parseStationFiles(manifest, graph, pois, tenants);
  if (!station.ok) throw new Error("Invalid station");
  const bundle = previewBundle(station.bundle);
  for (const quality of ["high", "low"] as const) for (const id of GALLERY_STORES) {
    it(`${id} offers every frontage of every upper floor straight on (${quality})`, () => {
      const ctx = { THREE, enuToRenderer, bundle, quality } as SceneContext;
      let floors = 0;
      for (let n = 2; n <= 10; n++) {
        const level = `${n}F`, gallery = upperGalleryPlan(id, level);
        if (!gallery) continue;
        floors++;
        const y = gallery.height(level), { features } = gallery.input.floorTreatments![level]!;
        const room = buildDepatoInterior(ctx, gallery);
        try {
          room.setAvatar({ x: features[0]!.point[0], y, z: features[0]!.point[1] });
          room.update(new THREE.PerspectiveCamera());
          room.root.updateMatrixWorld(true);
          const batch = room.root.getObjectByName(`retail-display-${level}`) as THREE.InstancedMesh;
          const optics = (id === "esola-ikebukuro" && level === "4F") || (id === "lumine-ikebukuro" && level === "6F");
          const dining = id === "ikebukuro-parco" && level === "8F";
          for (const [name, expected] of [["gallery-eyewear", optics], ["gallery-dining-samples", dining]] as const) {
            const meshes = room.root.getObjectsByProperty("name", name);
            expect(meshes, id + " " + level + " " + name).toHaveLength(expected ? 1 : 0);
            if (expected) {
              const stock = meshes[0] as THREE.Mesh;
              expect(stock.geometry.getAttribute("position").count).toBeGreaterThan(0);
              expect(room.colliders).not.toContain(stock);
              expect(room.walkable).not.toContain(stock);
            }
          }
          batch.geometry.computeBoundingBox();
          const matrix = new THREE.Matrix4(), ray = new THREE.Raycaster();
          const pieces = Array.from({ length: batch.count }, (_, i): PieceBox => {
            batch.getMatrixAt(i, matrix);
            const { min, max } = batch.geometry.boundingBox!.clone().applyMatrix4(matrix.premultiply(batch.matrixWorld));
            return { min: [min.x, min.y, min.z], max: [max.x, max.y, max.z] };
          });
          const views = planGalleryViews({ y, aisleX: gallery.bank(level).x, features, pieces }, {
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
          expect(views.map(v => v.listing), level).toEqual(features.map(f => f.listing));
          views.forEach(({ pose: { eye, target } }, i) => {
            const { point: [x, z], facing } = features[i]!;
            expect([eye[2], target[2]], level).toEqual([z, z]);
            expect(Math.sign(eye[0] - x), level).toBe(facing);
            expect(gallery.plate(level).contains([eye[0], eye[2]]), level).toBe(true);
          });
        } finally { room.dispose(); }
      }
      expect(floors).toBeGreaterThan(0);
    }, 30_000);
  }
});
