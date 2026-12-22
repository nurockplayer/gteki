// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import type { SceneContext } from "@gteki/scene-api";
import { parseStationFiles } from "@gteki/schema";
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { scanCounterTops } from "../../../../apps/web/src/explorer/storeInteriorGoods.ts";
import { enuToRenderer } from "../../../../packages/geo/src/index.ts";
import graph from "../../gteki/graph.json";
import pois from "../../gteki/pois.json";
import manifest from "../../gteki/station.json";
import tenants from "../../gteki/tenants.json";
import { ikebukuroDepatoLayouts, previewBundle } from "./pilot.ts";
import { buildTobuInterior } from "./tobu-interior.ts";
import { TOBU_JEWEL_BUDGET, TOBU_JEWEL_ENVELOPE, tobuJewelBatch, tobuJewelCategory, type TobuJewelBay } from "./tobu-jewels.ts";

const E = TOBU_JEWEL_ENVELOPE, FLOOR = 10;
const bay = (listing: number | undefined, facing = 1, more: Partial<TobuJewelBay> = {}): TobuJewelBay =>
  ({ x: 0, z: (listing ?? 0) * 5, facing, listing, kind: "accessories", showcaseWidth: 4, ...more });
const point = (list: ArrayLike<number>, i: number) => new THREE.Vector3(list[i * 3]!, list[i * 3 + 1]!, list[i * 3 + 2]!);

it("reads accessories from a listing's own category tokens only", () => {
  for (const yes of ["アクセサリー", "洋品雑貨 / アクセサリー", "アクセサリー／時計"]) expect(tobuJewelCategory(yes), yes).toBe(true);
  for (const no of ["洋品雑貨", "キャラクター雑貨 / 衣料 / おもちゃ", "イベントスペース", "スマホケース / テックアクセサリー", "", null, undefined]) {
    expect(tobuJewelCategory(no), String(no)).toBe(false);
  }
});

describe("tobuJewelBatch", () => {
  // Twelve names reach every arrangement switch (necklace order, slender bust, third counter piece, metal).
  const listings = Array.from({ length: 12 }, (_, i) => ({ ja: `見本${"いろはにほへとちりぬるを"[i]}`, category: "アクセサリー" }));
  const bays = listings.map((_, i) => bay(i, i % 2 ? 1 : -1));
  const batch = tobuJewelBatch(listings, FLOOR, bays)!;

  it("keeps every piece in the bay's free air and inside its triangle budget, mirrored bays included", () => {
    expect(batch.bays.map(b => b.bay)).toEqual(bays);
    for (const { bay: b, triangles, ...ranges } of batch.bays) {
      expect(triangles).toBeGreaterThan(1500);
      expect(triangles).toBeLessThanOrEqual(TOBU_JEWEL_BUDGET);
      for (const part of ["solid", "clear"] as const) {
        const [first, count] = ranges[part], box = new THREE.Box3();
        for (let i = first; i < first + count; i++) {
          const p = point(batch[part].position, i);
          box.expandByPoint(p.set((p.x - b.x) * b.facing, p.y - FLOOR, p.z - b.z));
        }
        expect(box.min.x, part).toBeGreaterThan(E.x0);
        expect(box.max.x, part).toBeLessThan(E.x1);
        expect(box.min.y, part).toBeGreaterThan(E.y0);
        expect(box.max.y, part).toBeLessThan(E.y1);
        expect(Math.max(-box.min.z, box.max.z), part).toBeLessThan(E.z);
      }
    }
  });

  it("faces every triangle the way its unit normals point, with no sliver of zero area", () => {
    for (const part of ["solid", "clear"] as const) {
      const { position, normal, index } = batch[part];
      for (let i = 0; i < normal.length / 3; i++) if (Math.abs(point(normal, i).length() - 1) > 1e-6) throw new Error(`${part} normal ${i}`);
      for (let t = 0; t < index.length; t += 3) {
        const [a, b, c] = [0, 1, 2].map(k => point(position, index[t + k]!)) as [THREE.Vector3, THREE.Vector3, THREE.Vector3];
        const area = b.sub(a).cross(c.sub(a)), shading = [0, 1, 2].reduce((sum, k) => sum.add(point(normal, index[t + k]!)), new THREE.Vector3());
        if (!(area.length() > 1e-9) || !(area.dot(shading) > 0)) throw new Error(`${part} triangle ${t / 3}`);
      }
    }
  });

  it("dresses listed accessories portals only, the same way wherever the bay stands", () => {
    const mixed = [{ ja: "見本い", category: "アクセサリー" }, { ja: "傘", category: "洋品雑貨" }, { ja: "無", category: null }];
    expect(tobuJewelBatch(mixed, FLOOR, [bay(1), bay(2), bay(undefined), bay(9), bay(0, 1, { kind: "boutique" }), bay(0, 1, { kind: undefined }),
      bay(0, 1, { showcaseWidth: undefined })])).toBeNull();
    const [here, there] = [bay(0), bay(0, 1, { x: 8, z: -3 })].map(b => tobuJewelBatch(mixed, FLOOR, [b])!) as [typeof batch, typeof batch];
    expect(there.solid.color).toEqual(here.solid.color);
    expect(there.solid.index).toEqual(here.solid.index);
    expect(there.solid.position[0]! - here.solid.position[0]!).toBeCloseTo(8, 9);
  });
});

describe("Tobu 1F", () => {
  const station = parseStationFiles(manifest, graph, pois, tenants);
  if (!station.ok) throw new Error("Ikebukuro station files failed validation");
  const bundle = previewBundle(station.bundle);
  const plan = ikebukuroDepatoLayouts().find(layout => layout.input.store.id === "tobu-ikebukuro")!;
  const y = plan.height("1F"), [doorX, doorZ] = plan.input.entrances.find(e => e.level === "1F")!.point;
  const floor = plan.floors.find(f => f.level === "1F")!;
  const jewels = (root: THREE.Object3D) => { const out: THREE.Mesh[] = []; root.traverse(o => { if (o.name.startsWith("tobu-jewels")) out.push(o as THREE.Mesh); }); return out; };
  // The store preview and the detached room (apps/web/src/explorer/storeInterior.ts) mount this same builder.
  const build = (quality: "low" | "high") => buildTobuInterior({ THREE, bundle, enuToRenderer, quality, previewNext: true } as SceneContext, plan);

  it("dresses the 22 アクセサリー bays in two draws, clear of every existing fitting, and frees them on unload", () => {
    const interior = build("high"), camera = new THREE.PerspectiveCamera();
    try {
      interior.setAvatar({ x: doorX, y, z: doorZ });
      interior.update(camera);
      interior.root.updateMatrixWorld(true);
      const meshes = jewels(interior.root);
      expect(meshes.map(m => m.name)).toEqual(["tobu-jewels-1F", "tobu-jewels-glass-1F"]);
      const spent = meshes[0]!.userData.tobuJewels as { triangles: number; bays: { x: number; z: number; facing: number; listing: number }[] };
      expect(spent.bays.map(b => b.listing).sort((a, b) => a - b)).toEqual(floor.tenants.flatMap((t, i) => tobuJewelCategory(t.category) ? [i] : []));
      expect(spent.bays).toHaveLength(22);
      expect(spent.triangles).toBe(meshes.reduce((sum, m) => sum + m.geometry.index!.count / 3, 0));
      expect(spent.triangles).toBeLessThanOrEqual(40_000);

      // The free air each vignette fills holds no box of the bay's own display: portal, fascia, rails or case stock.
      const display = interior.root.getObjectByName("retail-display-1F") as THREE.InstancedMesh, matrix = new THREE.Matrix4();
      const air = spent.bays.map(b => {
        const xs = [b.x + b.facing * E.x0, b.x + b.facing * E.x1];
        return new THREE.Box3(new THREE.Vector3(Math.min(...xs), y + E.y0, b.z - E.z), new THREE.Vector3(Math.max(...xs), y + E.y1, b.z + E.z));
      });
      const unit = new THREE.Box3(new THREE.Vector3(-0.5, -0.5, -0.5), new THREE.Vector3(0.5, 0.5, 0.5)), box = new THREE.Box3();
      for (let i = 0; i < display.count; i++) {
        display.getMatrixAt(i, matrix);
        box.copy(unit).applyMatrix4(matrix);
        if (air.some(a => a.intersectsBox(box))) throw new Error(`display box ${i} reaches into a vignette`);
      }
      // It also stays within the bay's existing collider in plan, so lanes and routes keep their width.
      const bodies = interior.colliders.map(m => new THREE.Box3().setFromBufferAttribute(m.geometry.getAttribute("position") as THREE.BufferAttribute))
        .filter(b => Math.abs(b.min.y - y) < 1e-3 && Math.abs(b.max.y - y - 0.95) < 1e-3);
      for (const a of air) expect(bodies.some(b => a.min.x >= b.min.x && a.max.x <= b.max.x && a.min.z >= b.min.z && a.max.z <= b.max.z)).toBe(true);

      // The preview's goods planner finds no bare counter among the pieces.
      const spots = spent.bays.flatMap(b => Array.from({ length: 13 * 35 }, (_, i) => ({
        x: b.x + b.facing * (-1.05 + (i % 13) * 0.1), z: b.z - 1.7 + Math.floor(i / 13) * 0.1, top: y + 0.95,
      })));
      expect(scanCounterTops(meshes, spots).some(Boolean)).toBe(false);

      // The picture pose: 1.6 m eyes 2.4 m out from the generic アクセサリー（婦人） bay, on the floor with a clear view.
      const shown = spent.bays.find(b => floor.tenants[b.listing]!.ja === "アクセサリー（婦人）")!;
      expect(shown).toMatchObject({ x: -109.75, z: -37.2, facing: 1 });
      const eye = new THREE.Vector3(-107.35, y + 1.6, -36.6);
      expect(plan.plate("1F").contains([eye.x, eye.z])).toBe(true);
      const toward = new THREE.Vector3(shown.x - 0.7, y + 1.25, shown.z).sub(eye).normalize();
      expect(new THREE.Raycaster(eye, toward, 0, 1.7).intersectObjects(interior.colliders, false)).toHaveLength(0);

      let freed = 0;
      for (const m of meshes) {
        m.geometry.addEventListener("dispose", () => { freed++; });
        (m.material as THREE.Material).addEventListener("dispose", () => { freed++; });
      }
      interior.update(camera, 0, 0, false);
      expect(freed).toBe(4);
      expect(jewels(interior.root)).toEqual([]);
      interior.update(camera);
      expect(jewels(interior.root)).toHaveLength(2);
    } finally {
      interior.dispose();
    }
    expect(jewels(interior.root)).toEqual([]);
  }, 60_000);

  it("leaves the phone tier as it was", () => {
    const phone = build("low");
    try {
      phone.setAvatar({ x: doorX, y, z: doorZ });
      phone.update(new THREE.PerspectiveCamera());
      expect(phone.root.getObjectByName("retail-display-1F")).toBeDefined();
      expect(jewels(phone.root)).toEqual([]);
    } finally {
      phone.dispose();
    }
  }, 60_000);
});
