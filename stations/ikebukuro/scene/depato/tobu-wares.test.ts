// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import type { SceneContext } from "@gteki/scene-api";
import { parseStationFiles } from "@gteki/schema";
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { enuToRenderer } from "../../../../packages/geo/src/index.ts";
import manifest from "../../gteki/station.json";
import graph from "../../gteki/graph.json";
import pois from "../../gteki/pois.json";
import tenants from "../../gteki/tenants.json";
import { ikebukuroDepatoLayouts, previewBundle } from "./pilot.ts";
import { TOBU_COUNTER_TOP, TOBU_DISPLAY_BUDGET, type TobuBay } from "./tobu-display.ts";
import { buildTobuInterior } from "./tobu-interior.ts";
import { TOBU_WARES_BUDGET, tobuWares, tobuWaresBatch } from "./tobu-wares.ts";

describe("tobuWares", () => {
  it("reads up to two families from the listing's own category, in its order", () => {
    expect(tobuWares("化粧品 / メンズ化粧品")).toEqual(["beauty"]);
    expect(tobuWares("婦人服 / 婦人靴 / バッグ / 洋品雑貨")).toEqual(["clothes", "shoes"]);
    expect(tobuWares("時計･宝飾")).toEqual(["jewellery"]);
    expect(tobuWares("メガネ・補聴器 / サングラス")).toEqual(["eyewear"]);
    expect(tobuWares("ベビー / キッズ")).toEqual(["kids"]);
    expect(tobuWares("食器 / キッチン / 日用品")).toEqual(["table"]);
    expect(tobuWares("洋品雑貨 / アクセサリー")).toEqual(["jewellery"]);
  });

  it("leaves services, cafés and unnamed goods bare", () => {
    for (const none of ["靴ハンドバッグの修理", "シューケアグッズ", "貸衣装", "カフェ", "エステ / フィットネス", "補聴器", "洋品雑貨", "", null, undefined])
      expect(tobuWares(none), String(none)).toEqual([]);
  });
});

describe("tobuWaresBatch", () => {
  const categories = ["化粧品", "時計・宝飾", "メガネ", "婦人靴", "バッグ", "ベビー", "食器", "タオル", "婦人服"];
  // Every ordered pair of families, so the dearest rear and front rows meet.
  const listings = categories.flatMap(a => categories.map(b => ({ ja: `${a}|${b}`, category: `${a} / ${b}` })));
  const bays: TobuBay[] = listings.map((_, listing) => ({ x: listing * 3, z: 2, facing: listing % 2 ? -1 : 1, listing }));

  it.each([1.5, 4])("keeps every pairing on a %s m counter's two free bands, within budget", width => {
    const y = 10, batch = tobuWaresBatch(listings, y, width, bays)!;
    expect(batch.bays).toHaveLength(listings.length);
    const reach = Math.min((width - 0.16) / 2 - 0.07, 0.9);
    for (const { bay, dropped, triangles, vertices: [first, count] } of batch.bays) {
      const { ja } = listings[bay.listing!]!;
      expect(dropped, ja).toBe(0);
      expect(triangles, ja).toBeLessThanOrEqual(TOBU_WARES_BUDGET);
      for (let i = first; i < first + count; i++) {
        const dx = (batch.position[i * 3]! - bay.x) * bay.facing, up = batch.position[i * 3 + 1]! - y, dz = batch.position[i * 3 + 2]! - bay.z;
        // Staff band: off the back board and mirror (-0.392), behind the garment run (-0.03). Shopper band: clear of the
        // stock block (0.295) and fascia posts (0.4), and under the shortest hem.
        const rear = dx > -0.38 && dx < -0.04 && up < 1.4, front = dx > 0.3 && dx < 0.4 && up < 1.11;
        expect(rear || front, `${ja} at ${dx.toFixed(3)}, ${up.toFixed(3)}`).toBe(true);
        expect(up, ja).toBeGreaterThan(TOBU_COUNTER_TOP - 1e-4);
        expect(Math.abs(dz), ja).toBeLessThan(reach);
      }
    }
  });

  it("faces every triangle outward", () => {
    const { position, normal, index } = tobuWaresBatch(listings, 0, 1.5, bays)!;
    const at = (buffer: Float32Array, i: number) => new THREE.Vector3().fromArray(buffer, i * 3);
    for (let t = 0; t < index.length; t += 3) {
      const [a, b, c] = [index[t]!, index[t + 1]!, index[t + 2]!], origin = at(position, a);
      const face = at(position, b).sub(origin).cross(at(position, c).sub(origin));
      expect(face.dot(at(normal, a).add(at(normal, b)).add(at(normal, c))), `triangle ${t / 3}`).toBeGreaterThan(0);
    }
  });
});

describe("Tobu upper floors", () => {
  const station = parseStationFiles(manifest, graph, pois, tenants);
  if (!station.ok) throw new Error("Ikebukuro station files failed validation");
  const bundle = previewBundle(station.bundle);
  const plan = ikebukuroDepatoLayouts().find(layout => layout.input.store.id === "tobu-ikebukuro")!;

  it("dresses 2F-10F over their own counters in one draw each, off the phone tier", () => {
    const camera = new THREE.PerspectiveCamera(), bank = plan.bank("2F");
    const stand = { x: bank.x, y: plan.height("2F"), z: bank.from - 2 };
    const named = (root: THREE.Object3D) => {
      const out: THREE.Mesh[] = [];
      root.traverse(o => { if (o.name.startsWith("tobu-wares-")) out.push(o as THREE.Mesh); });
      return out;
    };
    const phone = buildTobuInterior({ THREE, bundle, enuToRenderer, quality: "low", previewNext: true } as SceneContext, plan);
    try {
      phone.setAvatar(stand);
      phone.update(camera);
      expect(phone.root.getObjectByName("retail-display-2F")).toBeDefined();
      expect(named(phone.root)).toEqual([]);
    } finally {
      phone.dispose();
    }
    const interior = buildTobuInterior({ THREE, bundle, enuToRenderer, quality: "high", previewNext: true } as SceneContext, plan);
    try {
      interior.setAvatar(stand);
      interior.update(camera);
      const floors = named(interior.root);
      // One mesh a floor, none on the 1F arrival or the restaurant floors. The small 9F and 10F plates may place no such listing.
      const names = floors.map(mesh => mesh.name), upper = ["2F", "3F", "4F", "5F", "6F", "7F", "8F", "9F", "10F"].map(level => `tobu-wares-${level}`);
      expect(names).toEqual(upper.filter(name => names.includes(name)));
      expect(names).toEqual(expect.arrayContaining(upper.slice(0, 7)));
      const p = new THREE.Vector3();
      for (const mesh of floors) {
        const top = plan.height(mesh.name.slice("tobu-wares-".length)) + TOBU_COUNTER_TOP;
        const tops = interior.colliders.flatMap(({ geometry }) => {
          if (!geometry.boundingBox) geometry.computeBoundingBox();
          return Math.abs(geometry.boundingBox!.max.y - top) < 1e-3 ? [geometry.boundingBox!] : [];
        });
        const position = mesh.geometry.getAttribute("position");
        for (let i = 0; i < position.count; i += 23) {
          p.fromBufferAttribute(position, i);
          expect(tops.some(box => p.x >= box.min.x && p.x <= box.max.x && p.z >= box.min.z && p.z <= box.max.z), `${mesh.name} ${p.toArray()}`).toBe(true);
        }
        const { triangles, bays } = mesh.userData.tobuWares as { triangles: number; bays: unknown[] };
        expect(triangles).toBeLessThanOrEqual(bays.length * TOBU_DISPLAY_BUDGET);
        expect(triangles, mesh.name).toBeLessThanOrEqual(40_000);
      }
      let freed = 0;
      for (const mesh of floors) mesh.geometry.addEventListener("dispose", () => { freed++; });
      interior.update(camera, 0, 0, false);
      expect(freed).toBe(floors.length);
    } finally {
      interior.dispose();
    }
  }, 60_000);
});
