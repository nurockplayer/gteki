// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import type { SceneContext } from "@gteki/scene-api";
import { parseStationFiles } from "@gteki/schema";
import * as THREE from "three";
import { expect, it } from "vitest";
import { enuToRenderer } from "../../../../packages/geo/src/index.ts";
import graph from "../../gteki/graph.json";
import pois from "../../gteki/pois.json";
import manifest from "../../gteki/station.json";
import tenants from "../../gteki/tenants.json";
import { buildDepatoInterior } from "./interior.ts";
import { seibuLink } from "./seibuLink.ts";
import { depatoFrontages } from "./layout.ts";
import { ikebukuroDepatoLayouts, previewBundle } from "./pilot.ts";

it("keeps the Seibu phone kit within budget and mounts the four sourced B1 names on their fascias, signing 102 of 107 listings", () => {
  const station = parseStationFiles(manifest, graph, pois, tenants);
  if (!station.ok) throw new Error("Ikebukuro station files failed validation");
  const ctx = { THREE, bundle: previewBundle(station.bundle), enuToRenderer, quality: "low" } as SceneContext;
  const plan = ikebukuroDepatoLayouts().find(layout => layout.input.store.id === "seibu-ikebukuro")!;
  const floor = plan.floors.find(floor => floor.level === "B1")!;
  const { counters, capacity } = depatoFrontages(plan, floor, ctx.bundle, plan.counters);
  expect(capacity.listings).toBe(107);
  expect(capacity.gap, "5 GAP listings are withheld from the 3D storefronts").toBe(5);
  const dressedListings = counters.flatMap(bay => bay.dressed && bay.listing !== undefined ? [bay.listing] : []);
  expect(dressedListings).toHaveLength(102);
  expect(new Set(dressedListings).size).toBe(102);
  for (const side of [-1, 1]) {
    const continuation = counters.filter(bay => bay.showcaseWidth === undefined && bay.z > 140 &&
      Math.abs(bay.x - (plan.aisleX + side * 2.3)) < 0.01);
    expect(continuation.length, `stock counters beyond the dressed rows on side ${side}`).toBeGreaterThan(1);
    expect(continuation.every(bay => bay.dressed), `aisle-facing counters on side ${side}`).toBe(true);
  }
  expect(counters.filter(bay => !bay.dressed), "old fascias visible across the B1 aisles").toHaveLength(0);
  const { root, setAvatar, update, dispose } = buildDepatoInterior(ctx, plan);
  const camera = new THREE.PerspectiveCamera();
  const b1 = plan.height("B1"), first = plan.height("1F");
  try {
    for (const [state, x, y, z, maxTriangles, maxDraws] of [
      ["B1 standing", plan.aisleX, b1, 128.1609, 35_000, 29],
      ["B1 to 1F riding", plan.aisleX - 0.95, (b1 + first) / 2, 102, 36_000, 30],
      ["1F standing", plan.aisleX, first, 113.5, 15_000, 26],
    ] as const) {
      setAvatar({ x, y, z });
      update(camera);
      let triangles = 0, draws = 0;
      root.traverseVisible(object => {
        if (!(object instanceof THREE.Mesh)) return;
        const geometry = object.geometry;
        triangles += (geometry.index?.count ?? geometry.getAttribute("position").count) / 3 *
          (object instanceof THREE.InstancedMesh ? object.count : 1);
        draws += 1;
      });
      console.info(`${state}: ${triangles} triangles / ${draws} draws`);
      expect(triangles, state).toBeLessThanOrEqual(maxTriangles);
      expect(draws, state).toBeLessThanOrEqual(maxDraws);
      if (state === "1F standing") {
        const listings: number[] = [];
        let eastmost = -Infinity;
        root.traverseVisible(object => {
          if (!(object instanceof THREE.Mesh) || object.name !== "retail-tenant-signs-1F") return;
          listings.push(...object.userData.listings);
          object.geometry.computeBoundingBox();
          eastmost = Math.max(eastmost, object.geometry.boundingBox!.max.x);
        });
        expect(listings).toHaveLength(14);
        expect(new Set(listings).size).toBe(14);
        const streetDoor = plan.input.entrances.find(entrance => entrance.level === "1F")!;
        expect(streetDoor.point[0] - eastmost, "signed frontage within 10 m of the street door").toBeLessThan(10);
      }
    }

    setAvatar({ x: plan.aisleX, y: b1, z: 128.1609 });
    update(camera);
    root.updateMatrixWorld(true);
    const signs: { name: string; x: number; y: number; z: number }[] = [];
    let endSignCount = 0;
    const instances: THREE.InstancedMesh[] = [];
    root.traverseVisible(object => {
      if (object instanceof THREE.InstancedMesh) instances.push(object);
      if (!(object instanceof THREE.Mesh)) return;
      if (object.name === "retail-tenant-end-signs-B1") {
        endSignCount += object.geometry.getAttribute("position").count / 6;
      }
      if (object.name !== "retail-tenant-signs-B1") return;
      const positions = object.geometry.getAttribute("position");
      const listings = object.userData.listings as number[];
      listings.forEach((listing, i) => {
        const face = new THREE.Box3();
        for (let v = i * 6; v < (i + 1) * 6; v++) {
          face.expandByPoint(new THREE.Vector3().fromBufferAttribute(positions, v));
        }
        const { x, y, z } = face.getCenter(new THREE.Vector3());
        const { ja, en } = floor.tenants[listing]!;
        signs.push({ name: `${ja} / ${en}`, x, y, z });
      });
    });
    expect(signs).toHaveLength(102);
    expect(endSignCount).toBe(102);
    expect(signs.filter(sign => /ゴディバ|ワラクベニヤ|崎陽軒|味小路|フルーツピークス/u.test(sign.name))).toEqual([]);
    for (const [name, bayX, z] of [
      ["デメル / DEMEL", 24.6055, 131],
      ["ドンク / DONQ", 29.2055, 131],
      ["CC's Cookie / CC's Cookie", 24.6055, 138],
      ["メゾンカイザー / MAISON KAYSER", 29.2055, 138],
    ] as const) {
      const facing = Math.sign(plan.aisleX - bayX);
      const x = bayX + facing * 0.475;
      const matching = signs.filter(sign => sign.name === name);
      expect(matching, name).toHaveLength(1);
      expect(matching[0]!.x, name).toBeCloseTo(x, 4);
      expect(matching[0]!.y, name).toBeCloseTo(b1 + 2.25, 2);
      expect(matching[0]!.z, name).toBeCloseTo(z, 4);
      const toFascia = new THREE.Raycaster(new THREE.Vector3(x, matching[0]!.y, z), new THREE.Vector3(-facing, 0, 0), 0, 0.02);
      expect(toFascia.intersectObjects(instances, false).length, `${name} has a physical fascia`).toBeGreaterThan(0);
    }
  } finally {
    dispose();
  }
});

it("keeps the Annex sign clear of the cove lights and the B1 floor lists visible from both approaches", () => {
  const station = parseStationFiles(manifest, graph, pois, tenants);
  if (!station.ok) throw new Error("Ikebukuro station files failed validation");
  const ctx = { THREE, bundle: previewBundle(station.bundle), enuToRenderer, quality: "low", previewNext: true } as SceneContext;
  const plan = ikebukuroDepatoLayouts().find(layout => layout.input.store.id === "seibu-ikebukuro")!;
  const y = plan.height("B1"), link = seibuLink(THREE, y, true);
  const hall = buildDepatoInterior(ctx, plan, undefined, undefined, undefined, link);
  try {
    hall.setAvatar({ x: plan.aisleX, y, z: plan.stair.to + 2 });
    hall.update(new THREE.PerspectiveCamera());
    const lamps = hall.root.getObjectByName("retail-lit-B1") as THREE.Mesh;
    const bounds = new THREE.Box3().setFromObject(lamps);
    expect(bounds.max.z).toBeGreaterThan(plan.stair.to);
    expect(bounds.max.z).toBeLessThan(link.door[1] - .17);
    hall.root.updateMatrixWorld(true);
    const panels = hall.root.getObjectsByProperty("name", "retail-signs-B1");
    panels.push(hall.root.getObjectByName("retail-frames-B1")!);
    let stands = 0;
    for (const body of hall.colliders) {
      const box = new THREE.Box3().setFromObject(body), size = box.getSize(new THREE.Vector3());
      if (Math.abs(box.min.y - y) > .001 || size.distanceTo(new THREE.Vector3(1.56, 1.96, .085)) > .001) continue;
      stands++;
      for (const side of [-1, 1]) {
        const eye = box.getCenter(new THREE.Vector3());
        eye.y = y + 1.35;
        eye.z += side;
        const ray = new THREE.Raycaster(eye, new THREE.Vector3(0, 0, -side));
        const [hit] = ray.intersectObjects(panels);
        expect(hit?.object.name).toBe("retail-signs-B1");
        expect(hit!.distance).toBeCloseTo(1 - .055, 3);
      }
    }
    expect(stands).toBe(2);
  } finally { hall.dispose(); }
});
