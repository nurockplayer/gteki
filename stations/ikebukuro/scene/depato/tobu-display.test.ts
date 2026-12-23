// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import type { SceneContext } from "@gteki/scene-api";
import { parseStationFiles } from "@gteki/schema";
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { scanCounterTops } from "../../../../apps/web/src/explorer/storeInteriorGoods.ts";
import { enuToRenderer } from "../../../../packages/geo/src/index.ts";
import floorData from "../../data/depato-floors.json";
import manifest from "../../gteki/station.json";
import graph from "../../gteki/graph.json";
import pois from "../../gteki/pois.json";
import tenants from "../../gteki/tenants.json";
import { ikebukuroDepatoLayouts, previewBundle } from "./pilot.ts";
import {
  TOBU_COUNTER_TOP, TOBU_DISPLAY_BUDGET, buildTobuDisplay, tobuCounterFrame, tobuDisplayBatch, tobuDisplayMaterial, tobuGoods,
  type TobuBay, type TobuGoods,
} from "./tobu-display.ts";
import { buildTobuInterior } from "./tobu-interior.ts";

const sourced = (level: string) => floorData.stores.find(store => store.id === "tobu-ikebukuro")!.floors.find(floor => floor.level === level)!.tenants;

describe("tobuGoods", () => {
  it("takes a kiosk's goods from the first token of its own category that names merchandise", () => {
    expect(tobuGoods("洋菓子")).toBe("yogashi");
    expect(tobuGoods("和菓子 / 米菓")).toBe("wagashi");
    expect(tobuGoods("煎餅")).toBe("wagashi");
    expect(tobuGoods("パン / 喫茶・軽食")).toBe("bakery");
    expect(tobuGoods("日本酒 / 洋酒 / ビール")).toBe("liquor");
    expect(tobuGoods("ワイン / チーズ / グラス")).toBe("liquor");
    expect(tobuGoods("お茶")).toBe("tea");
    expect(tobuGoods("エスプレッソ / エスプレッソマシーン")).toBe("tea");
    expect(tobuGoods("寿司・イートイン")).toBe("deli");
    expect(tobuGoods("タイ料理 / イートイン")).toBe("deli");
    expect(tobuGoods("野菜・果物")).toBe("produce");
    expect(tobuGoods("グロサリー / 健康食品 / ギフト / はちみつ")).toBe("grocery");
    // A later token decides when the first names none.
    expect(tobuGoods("フルーツ / デザート / タルト")).toBe("yogashi");
    expect(tobuGoods("洋菓子 / 和菓子 / 催事場")).toBe("yogashi");
    expect(tobuGoods("コーヒー / 軽食（ホットケーキ、スイーツ等） / イートイン")).toBe("tea");
  });

  it("leaves a listing bare when its category names no merchandise", () => {
    // A café is not a tea counter, a catalogue desk is not a gift counter, dried fruit is not produce.
    expect(tobuGoods("喫茶・軽食")).toBeNull();
    expect(tobuGoods("カタログギフト")).toBeNull();
    expect(tobuGoods("特設会場")).toBeNull();
    expect(tobuGoods("ドライフルーツ")).toBe("grocery");
    for (const none of [undefined, null, "", " / "]) expect(tobuGoods(none)).toBeNull();
  });

  it("resolves the sourced food-hall directories, leaving only event and service listings bare", () => {
    expect(sourced("B1").filter(tenant => !tobuGoods(tenant.category)).map(tenant => tenant.category)).toEqual(["特設会場"]);
    const families = new Set(sourced("B1").map(tenant => tobuGoods(tenant.category)));
    for (const family of ["yogashi", "wagashi", "bakery", "liquor", "tea", "deli", "grocery"]) expect(families, family).toContain(family);
    const service = new Set(["イートイン", "カタログギフト", "催事場", "特設会場", "化粧品", "喫茶・軽食", "グラス", "エスプレッソマシーン", "フルーツ", "軽食（ホットケーキ、スイーツ等）"]);
    for (const { category } of sourced("B2")) {
      if (tobuGoods(category)) continue;
      for (const token of (category ?? "").split(" / ")) expect(service, `${category}: ${token}`).toContain(token);
    }
  });
});

const families: [TobuGoods, string][] = [
  ["yogashi", "洋菓子"], ["wagashi", "和菓子"], ["bakery", "パン"], ["liquor", "日本酒 / 洋酒 / ビール"],
  ["tea", "お茶"], ["deli", "惣菜 / グロサリー"], ["produce", "野菜・果物"], ["grocery", "グロサリー"],
];
const listings = families.map(([, category], i) => ({ ja: `listing ${i}`, category }));
const WIDTH = 1.5, FLOOR = 10;
const bays: TobuBay[] = families.flatMap((_, i) => [{ x: i * 3, z: 2, facing: 1, listing: i }, { x: i * 3, z: -4, facing: -1, listing: i }]);

describe("tobuDisplayBatch", () => {
  const batch = tobuDisplayBatch(listings, FLOOR, WIDTH, bays)!;
  const frame = tobuCounterFrame(WIDTH);
  const at = (buffer: Float32Array, i: number) => new THREE.Vector3(buffer[i * 3]!, buffer[i * 3 + 1]!, buffer[i * 3 + 2]!);

  it("stocks every family on both shopper sides inside the per-kiosk triangle budget", () => {
    expect(batch.bays.map(b => b.goods)).toEqual(families.flatMap(([goods]) => [goods, goods]));
    for (const b of batch.bays) {
      expect(b.dropped, b.goods).toBe(0);
      expect(b.triangles, b.goods).toBeGreaterThan(300);
      expect(b.triangles, b.goods).toBeLessThanOrEqual(TOBU_DISPLAY_BUDGET);
    }
    expect(batch.index.length / 3).toBe(batch.bays.reduce((sum, b) => sum + b.triangles, 0));
    expect(Math.max(...batch.index)).toBe(batch.position.length / 3 - 1);
  });

  it("keeps every piece on its own counter top, behind the posts, off the back board and clear of the two legacy blocks", () => {
    const { envelope, blocks } = frame;
    for (const { bay, goods, vertices: [first, count] } of batch.bays) {
      for (let i = first; i < first + count; i++) {
        const p = at(batch.position, i), dx = (p.x - bay.x) * bay.facing, dz = p.z - bay.z, up = p.y - FLOOR;
        expect(dx, goods).toBeGreaterThanOrEqual(envelope.x0 - 1e-6);
        expect(dx, goods).toBeLessThanOrEqual(envelope.x1 + 1e-6);
        expect(Math.abs(dz), goods).toBeLessThanOrEqual(envelope.z + 1e-6);
        expect(up, goods).toBeGreaterThanOrEqual(envelope.y0 - 1e-6);
        expect(up, goods).toBeLessThanOrEqual(envelope.y1 + 1e-6);
        for (const block of blocks) {
          const inside = dx > block.x0 && dx < block.x1 && dz > block.z0 && dz < block.z1 && up < block.top;
          expect(inside, `${goods} in a legacy block at ${dx.toFixed(3)}, ${up.toFixed(3)}, ${dz.toFixed(3)}`).toBe(false);
        }
      }
    }
  });

  it("faces every triangle outward with unit normals, mirrored kiosks included", () => {
    const a = new THREE.Vector3(), b = new THREE.Vector3(), n = new THREE.Vector3();
    for (let i = 0; i < batch.normal.length / 3; i++) expect(at(batch.normal, i).length()).toBeCloseTo(1, 5);
    for (let t = 0; t < batch.index.length; t += 3) {
      const [i0, i1, i2] = [batch.index[t]!, batch.index[t + 1]!, batch.index[t + 2]!];
      const p0 = at(batch.position, i0);
      n.crossVectors(a.subVectors(at(batch.position, i1), p0), b.subVectors(at(batch.position, i2), p0));
      expect(n.length(), "no degenerate triangle").toBeGreaterThan(1e-9);
      const shading = at(batch.normal, i0).add(at(batch.normal, i1)).add(at(batch.normal, i2));
      expect(n.dot(shading), `triangle ${t / 3}`).toBeGreaterThan(0);
    }
  });

  it("finishes each piece on the one draw: lit shelf lips, metal trims and a shaded foot", () => {
    expect(batch.finish).toHaveLength(batch.position.length / 3 * 4);
    for (const { goods, vertices: [first, count] } of batch.bays) {
      const at = (channel: number) => Array.from({ length: count }, (_, i) => batch.finish[(first + i) * 4 + channel]!);
      expect(at(2).filter(glow => glow === 255), `${goods} lit lips`).toHaveLength(8);
      expect(at(1).some(metal => metal > 0), `${goods} metal`).toBe(true);
    }
  });

  it("picks by the listing's sourced name, not by its place in the roster", () => {
    const alone = tobuDisplayBatch(listings, FLOOR, WIDTH, [bays[6]!])!;
    const { vertices: [first, count] } = batch.bays[6]!;
    expect(Array.from(alone.color)).toEqual(Array.from(batch.color.subarray(first * 3, (first + count) * 3)));
    expect(Array.from(alone.position)).toEqual(Array.from(batch.position.subarray(first * 3, (first + count) * 3)));
    expect(tobuDisplayBatch(listings, FLOOR, WIDTH, bays)).toEqual(batch);
  });

  it("stocks only plain listed food counters wide enough for the shelves", () => {
    const skipped: TobuBay[] = [
      { x: 0, z: 0, facing: 1 }, { x: 0, z: 0, facing: 1, listing: 0, dressed: true }, { x: 0, z: 0, facing: 1, listing: 0, kind: "island" },
    ];
    expect(tobuDisplayBatch(listings, FLOOR, WIDTH, skipped)).toBeNull();
    expect(tobuDisplayBatch([{ ja: "event", category: "特設会場" }], FLOOR, WIDTH, [{ x: 0, z: 0, facing: 1, listing: 0 }])).toBeNull();
    expect(tobuDisplayBatch(listings, FLOOR, 1, bays)).toBeNull();
    // The wide 4 m counter has the same top: its zones follow its own blocks.
    const wide = tobuDisplayBatch(listings, FLOOR, 4, bays)!;
    expect(wide.bays.every(b => b.dropped === 0 && b.triangles <= TOBU_DISPLAY_BUDGET)).toBe(true);
  });

  it("is one indexed draw with a compact index", () => {
    const material = tobuDisplayMaterial(THREE);
    const mesh = buildTobuDisplay(THREE, material, "B1", listings, FLOOR, WIDTH, bays)!;
    expect(mesh.name).toBe("tobu-goods-B1");
    expect(mesh.geometry.index!.array).toBeInstanceOf(Uint16Array);
    expect(mesh.geometry.index!.count / 3).toBe(mesh.userData.tobuGoods.triangles);
    expect(mesh.geometry.boundingSphere).not.toBeNull();
    expect(material.vertexColors && !material.fog && !material.transparent).toBe(true);
    mesh.geometry.dispose();
    material.dispose();
  });
});

describe("Tobu interior", () => {
  const station = parseStationFiles(manifest, graph, pois, tenants);
  if (!station.ok) throw new Error("Ikebukuro station files failed validation");
  const bundle = previewBundle(station.bundle);
  const plan = ikebukuroDepatoLayouts().find(layout => layout.input.store.id === "tobu-ikebukuro")!;
  const y = plan.height("B1"), bank = plan.bank("B1");
  const stand = { x: bank.x, y, z: bank.from - 2 };
  type Stocked = { triangles: number; bays: { x: number; z: number; facing: number; goods: TobuGoods }[] };
  const named = (root: THREE.Object3D) => { const out: THREE.Mesh[] = []; root.traverse(o => { if (o.name.startsWith("tobu-goods-")) out.push(o as THREE.Mesh); }); return out; };

  // The store preview (apps/web/src/explorer/storeInterior.ts) mounts this same builder, places the avatar on the
  // floor and calls update(): what loads here is what the visitor opens from Shopping.
  it("stocks the B1 food hall in the builder the preview mounts, on real counters, in one draw", () => {
    const interior = buildTobuInterior({ THREE, bundle, enuToRenderer, quality: "high", previewNext: true } as SceneContext, plan);
    const camera = new THREE.PerspectiveCamera();
    try {
      interior.setAvatar(stand);
      interior.update(camera);
      interior.root.updateMatrixWorld(true);
      const food = new Set(plan.floors.filter(floor => floor.category === "food-hall" || floor.category === "sweets").map(floor => `tobu-goods-${floor.level}`));
      const all = named(interior.root);
      expect(all.map(mesh => mesh.name)).toContain("tobu-goods-B1");
      for (const mesh of all) expect(food, mesh.name).toContain(mesh.name);
      expect(all.filter(mesh => mesh.name === "tobu-goods-B1")).toHaveLength(1);

      const goods = interior.root.getObjectByName("tobu-goods-B1") as THREE.Mesh;
      const rendered: THREE.Mesh[] = [];
      interior.root.traverseVisible(o => { if (o instanceof THREE.Mesh) rendered.push(o); });
      expect(rendered, "drawn on the floor the visitor stands on").toContain(goods);
      const stocked = goods.userData.tobuGoods as Stocked;
      const listed = sourced("B1").filter(tenant => tobuGoods(tenant.category)).length;
      expect(stocked.bays.length).toBeGreaterThan(20);
      expect(stocked.bays.length).toBeLessThanOrEqual(listed);
      expect(stocked.triangles).toBeLessThanOrEqual(stocked.bays.length * TOBU_DISPLAY_BUDGET);
      expect(new Set(stocked.bays.map(bay => bay.goods)).size, "more than one kind of counter").toBeGreaterThan(2);

      // Every piece stands over one of the floor's own counter colliders, at or above its top.
      const counters = interior.colliders.flatMap(mesh => {
        if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
        const box = mesh.geometry.boundingBox!;
        return Math.abs(box.min.y - y) < 1e-3 && Math.abs(box.max.y - (y + TOBU_COUNTER_TOP)) < 1e-3 ? [box] : [];
      });
      const position = goods.geometry.getAttribute("position"), p = new THREE.Vector3();
      for (let i = 0; i < position.count; i += 7) {
        p.fromBufferAttribute(position, i);
        const on = counters.some(box => p.x >= box.min.x && p.x <= box.max.x && p.z >= box.min.z && p.z <= box.max.z && p.y >= box.max.y - 1e-3);
        expect(on, `vertex ${i} at ${p.toArray().map(v => v.toFixed(2))}`).toBe(true);
      }

      // The preview's own goods planner scans the rendered floor for bare counter top: it yields where a tray now
      // stands, so its generic vignettes never cut through the kiosk's merchandise.
      const trays = stocked.bays.map(bay => ({ x: bay.x + bay.facing * 0.335, z: bay.z, top: y + TOBU_COUNTER_TOP }));
      expect(scanCounterTops(rendered, trays).some(Boolean)).toBe(false);
      const bare = scanCounterTops(rendered.filter(mesh => mesh !== goods), trays).filter(Boolean).length;
      expect(bare).toBeGreaterThan(trays.length * 0.8);

      // Change floors in the same loaded interior. Only the active floor submits its batch.
      const lower = plan.bank("B2");
      interior.setAvatar({ x: lower.x, z: lower.from - 2, y: plan.height("B2") });
      interior.update(camera);
      const visible: string[] = [];
      interior.root.traverseVisible(o => { if (o.name.startsWith("tobu-goods-")) visible.push(o.name); });
      expect(visible).toEqual(["tobu-goods-B2"]);
      const b2 = interior.root.getObjectByName("tobu-goods-B2") as THREE.Mesh;
      expect(b2.material).toBe(goods.material);
      expect(b2.userData.tobuGoods.bays.length).toBeGreaterThan(0);
      expect(b2.userData.tobuGoods.triangles).toBeLessThanOrEqual(b2.userData.tobuGoods.bays.length * TOBU_DISPLAY_BUDGET);
      interior.setAvatar(stand);

      // Unloading frees the floor's buffers and the shared material; walking back in builds them again.
      let freed = 0;
      goods.geometry.addEventListener("dispose", () => { freed++; });
      (goods.material as THREE.Material).addEventListener("dispose", () => { freed++; });
      interior.update(camera, 0, 0, false);
      expect(freed).toBe(2);
      expect(named(interior.root)).toEqual([]);
      interior.update(camera);
      expect(interior.root.getObjectByName("tobu-goods-B1")).toBeInstanceOf(THREE.Mesh);
      expect(interior.root.getObjectByName("tobu-goods-B1")).not.toBe(goods);
    } finally {
      interior.dispose();
    }
    expect(named(interior.root)).toEqual([]);
  }, 60_000);

  it("leaves the phone tier as it was", () => {
    const phone = buildTobuInterior({ THREE, bundle, enuToRenderer, quality: "low", previewNext: true } as SceneContext, plan);
    try {
      phone.setAvatar(stand);
      phone.update(new THREE.PerspectiveCamera());
      expect(phone.root.getObjectByName("retail-display-B1")).toBeDefined();
      expect(named(phone.root)).toEqual([]);
    } finally {
      phone.dispose();
    }
  }, 60_000);
});
