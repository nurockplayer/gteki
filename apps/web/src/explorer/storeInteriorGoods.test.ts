// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { buildContactShadows, buildGoods, goodsFor, goodsGeometry, planGoods, scanCounterTops, type GoodsKind } from "./storeInteriorGoods.ts";

const ALL: GoodsKind[] = ["cake", "puffs", "bento", "sushi", "deli", "fruit", "macarons", "wagashi", "plated", "teaset",
  "perfume", "lipstick", "watch", "bag", "knits", "vase", "trayset", "bowlset", "teatray", "menucard"];
const SAMPLES: GoodsKind[] = ["trayset", "bowlset", "plated", "teatray", "menucard"];
/** Triangles drawn by a goods group: each mesh's triangles times its instances. */
const triangles = (group: THREE.Group) => group.children.reduce((n, o) => {
  const mesh = o as THREE.Mesh, tris = (mesh.geometry.index?.count ?? mesh.geometry.getAttribute("position").count) / 3;
  return n + tris * (mesh instanceof THREE.InstancedMesh ? mesh.count : 1);
}, 0);

describe("goodsFor", () => {
  it("stocks food halls with food, restaurant floors with dishes and cosmetics floors with beauty goods", () => {
    expect(goodsFor("sweets")).toEqual(["cake", "puffs", "macarons", "wagashi"]);
    expect(goodsFor("food-hall")).toContain("cake");
    expect(goodsFor("food-hall")).not.toContain("bag");
    expect(goodsFor("restaurants")).toContain("plated");
    expect(goodsFor("cosmetics")).toContain("perfume");
    expect(goodsFor("accessories")).toContain("bag");
    expect(goodsFor("womens")).toContain("knits");
    expect(goodsFor("living")).toContain("vase");
    expect(goodsFor("").length).toBeGreaterThan(0);
  });

  it("gives restaurant floors (Takashimaya Shinjuku 12F–14F, Keio Shinjuku 8F: `restaurants`) sample sets only, and leaves the others as they were", () => {
    expect(goodsFor("restaurants")).toEqual(SAMPLES);
    expect(goodsFor("food-hall")).toEqual(["cake", "puffs", "bento", "sushi", "deli", "fruit", "macarons", "wagashi"]);
    expect(goodsFor("cosmetics")).toEqual(["perfume", "lipstick", "watch"]);
    expect(goodsFor("living")).toEqual(["vase", "teaset"]);
    expect(goodsFor("other")).toEqual(["vase", "knits"]);
  });
});

describe("goodsGeometry", () => {
  it("builds a small vertex-coloured mesh for every kind", () => {
    for (const kind of ALL) {
      const g = goodsGeometry(kind);
      expect(g.getAttribute("color").count).toBe(g.getAttribute("position").count);
      expect(g.boundingSphere!.radius).toBeLessThan(0.4);
      g.computeBoundingBox();
      expect(g.boundingBox!.min.y).toBeGreaterThanOrEqual(-1e-6);
      g.dispose();
    }
  });

  it("models each restaurant sample at table scale, in about a thousand triangles or fewer", () => {
    const extent: Partial<Record<GoodsKind, [number, number]>> = { trayset: [0.36, 0.27], bowlset: [0.36, 0.27], plated: [0.32, 0.25], teatray: [0.3, 0.22], menucard: [0.17, 0.1] };
    for (const kind of SAMPLES) {
      const g = goodsGeometry(kind), size = new THREE.Vector3();
      g.computeBoundingBox();
      g.boundingBox!.getSize(size);
      expect(g.getAttribute("position").count / 3, kind).toBeLessThanOrEqual(1100);
      expect(size.x, kind).toBeLessThanOrEqual(extent[kind]![0] + 1e-3);
      expect(size.z, kind).toBeLessThanOrEqual(extent[kind]![1] + 1e-3);
      expect(size.y, kind).toBeGreaterThan(0.03);
      expect(size.y, kind).toBeLessThan(0.22);
      g.dispose();
    }
  });
});

describe("scanCounterTops", () => {
  const solid = new THREE.MeshBasicMaterial();
  const counter = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.95, 3.6).translate(0, 0.475, 0), solid);
  // A box standing on the counter top at z 0.7–1.7 (a display already there).
  const display = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.5, 1).translate(0, 1.2, 1.2), solid);
  // A glass lid over the whole counter: transparent, so it never blocks.
  const glass = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.02, 3.6).translate(0, 1.3, 0), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.3 }));
  const meshes = [counter, display, glass];

  it("accepts the bare top, rejects a spot under a display and a spot off the counter", () => {
    expect(scanCounterTops(meshes, [
      { x: 0, z: -1, top: 0.95 },
      { x: 0.3, z: 1.2, top: 0.95 },
      { x: 0, z: 3, top: 0.95 },
    ])).toEqual([true, false, false]);
  });

  it("reads instanced counters at their instance transforms", () => {
    const inst = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), solid, 2);
    inst.setMatrixAt(0, new THREE.Matrix4().makeTranslation(5, 0, 0));
    inst.setMatrixAt(1, new THREE.Matrix4().makeTranslation(-5, 0, 0));
    expect(scanCounterTops([inst], [{ x: 5, z: 0, top: 1 }, { x: -5.2, z: 0.2, top: 1 }, { x: 0, z: 0, top: 1 }])).toEqual([true, true, false]);
  });
});

describe("planGoods", () => {
  const counters = [{ x: 0, z: 0, w: 1.1, d: 3.6, top: 0.95 }, { x: 40, z: 0, w: 1.1, d: 3.6, top: 0.95 }];

  it("lines a near counter's top with goods inside its edges, and skips far counters", () => {
    const placed = planGoods(counters, goodsFor("food-hall"), [[0, 1.6, 4]], { maxCounters: 10, maxItems: 100, accept: q => q.map(() => true) });
    expect(placed.length).toBeGreaterThan(6);
    for (const p of placed) {
      expect(Math.abs(p.x)).toBeLessThan(0.55);
      expect(Math.abs(p.z)).toBeLessThan(1.8);
      expect(p.y).toBe(0.95);
    }
  });

  it("places nothing where the scan finds no bare top", () => {
    expect(planGoods(counters, goodsFor("food-hall"), [[0, 1.6, 4]], { maxCounters: 10, maxItems: 100, accept: q => q.map(() => false) })).toEqual([]);
    expect(planGoods(counters, goodsFor("restaurants"), [[0, 1.6, 4]], { maxCounters: 10, maxItems: 100, accept: q => q.map(() => false) })).toEqual([]);
  });
});

describe("planGoods on a restaurant floor", () => {
  type Probe = { x: number; z: number };
  const all = (q: Probe[]) => q.map(() => true);
  /** No bare top in one 0.8 m band of every 2.4 m along z: rows with gaps. */
  const sparse = (q: Probe[]) => q.map(p => Math.floor((p.z + 20) / 0.8) % 3 !== 1);
  const opts = (accept: (q: Probe[]) => boolean[]) => ({ maxCounters: 10, maxItems: 100, accept });
  const noRepeats = (kinds: GoodsKind[]) => kinds.every((k, i) => i === 0 || k !== kinds[i - 1] && k !== kinds[i - 2]);

  it("sets one row of 2–4 samples a metre along the shopper edge, each facing the aisle, no neighbour alike", () => {
    for (const [counter, front] of [
      [{ x: 0, z: 0, w: 1.1, d: 3.6, top: 0.95, front: [1, 0] as const }, [1, 0]],
      [{ x: 0, z: 0, w: 3.6, d: 1.1, top: 0.95, front: [0, -1] as const }, [0, -1]],
      // No caller front: toward the viewpoints beyond its long edge.
      [{ x: 0, z: 0, w: 1.1, d: 3.6, top: 0.95 }, [-1, 0]],
    ] as const) {
      const placed = planGoods([counter], goodsFor("restaurants"), [[-3, 1.6, 0.5], [0, 1.6, 6]], opts(all));
      expect(placed.length / 3.6).toBeGreaterThanOrEqual(2);
      expect(placed.length / 3.6).toBeLessThanOrEqual(4);
      expect(noRepeats(placed.map(p => p.kind))).toBe(true);
      expect(new Set(placed.map(p => p.kind)).size).toBeGreaterThanOrEqual(3);
      for (const p of placed) {
        expect(SAMPLES).toContain(p.kind);
        // Shopper half of the top only, and the set's +z (its diner side) toward the aisle.
        expect((p.x - counter.x) * front[0] + (p.z - counter.z) * front[1]).toBeGreaterThan(0.2);
        expect(Math.sin(p.yaw) * front[0] + Math.cos(p.yaw) * front[1]).toBeGreaterThan(0.99);
        expect(p.y).toBe(0.95);
      }
    }
  });

  it("gives identical results on every run, also where the scan leaves gaps, and keeps neighbours apart there too", () => {
    const counters = [{ x: 0, z: 0, w: 1.1, d: 3.6, top: 0.95 }, { x: 3, z: 1, w: 1.1, d: 5.2, top: 0.95 }];
    const a = planGoods(counters, goodsFor("restaurants"), [[1.5, 1.6, 0]], opts(sparse));
    expect(a).toEqual(planGoods(counters, goodsFor("restaurants"), [[1.5, 1.6, 0]], opts(sparse)));
    const full = planGoods(counters, goodsFor("restaurants"), [[1.5, 1.6, 0]], opts(all));
    expect(a.length).toBeLessThan(full.length);
    // Both rows face the focus in the aisle between them: the left counter's on its +x side, the right one's on -x.
    expect(a.filter(p => p.x < 1.5).every(p => Math.abs(p.x - 0.25) < 0.01)).toBe(true);
    expect(a.filter(p => p.x > 1.5).every(p => Math.abs(p.x - 2.75) < 0.01)).toBe(true);
    for (const right of [false, true]) expect(noRepeats(a.filter(p => p.x > 1.5 === right).map(p => p.kind))).toBe(true);
    expect(planGoods(counters, goodsFor("restaurants"), [[1.5, 1.6, 0]], { ...opts(all), maxItems: 5 })).toHaveLength(5);
  });

  it("keeps off a dining counter's own fittings: the thin pale board on its top and the fascia posts at its front", () => {
    const solid = new THREE.MeshBasicMaterial();
    const counter = new THREE.Mesh(new THREE.BoxGeometry(1.08, 0.95, 3.6).translate(0, 0.475, 0), solid);
    // frontage-display.ts dining branch, shopper side +x: a pale board 45 mm thick, 34 cm tall and 27 cm wide standing
    // 4 cm over the top at x 0.27, z span × 0.27; posts 6 cm deep at x 0.43 (vertical only, so the scan cannot see them).
    const board = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.34, 0.27).translate(0.27, 1.16, 0.972), solid);
    const placed = planGoods([{ x: 0, z: 0, w: 1.08, d: 3.6, top: 0.95, front: [1, 0] }], goodsFor("restaurants"), [[3, 1.6, 0]],
      { maxCounters: 10, maxItems: 100, accept: q => scanCounterTops([counter, board], q) });
    expect(placed.length).toBeGreaterThan(4);
    for (const p of placed) {
      expect(Math.abs(p.z - 0.972)).toBeGreaterThan(0.135 + 0.17);
      expect(p.x + 0.15).toBeLessThan(0.4);
    }
  });
});

describe("buildGoods", () => {
  const counter = { x: 0, z: 0, w: 1.1, d: 3.6, top: 0.95 };
  const plan = (category: string) =>
    planGoods([counter], goodsFor(category), [[0, 1.6, 4]], { maxCounters: 10, maxItems: 100, accept: q => q.map(() => true) });
  const displays = (group: THREE.Group) => group.children.filter(o => o.name.startsWith("store-interior-display-"));

  it("keeps every fixture, card and glass case on the counter top, below the scanned clearance", () => {
    for (const category of ["food-hall", "restaurants", "cosmetics", "accessories", "womens", "living"]) {
      const placed = plan(category);
      expect(placed.length).toBeGreaterThan(4);
      const built = buildGoods(placed, true, null);
      const bounds = new THREE.Box3();
      for (const mesh of displays(built.group) as THREE.Mesh[]) {
        mesh.geometry.computeBoundingBox();
        bounds.union(mesh.geometry.boundingBox!);
      }
      expect(bounds.min.x).toBeGreaterThanOrEqual(-0.55);
      expect(bounds.max.x).toBeLessThanOrEqual(0.55);
      expect(bounds.min.z).toBeGreaterThanOrEqual(-1.8);
      expect(bounds.max.z).toBeLessThanOrEqual(1.8);
      expect(bounds.min.y).toBeGreaterThanOrEqual(0.95);
      expect(bounds.max.y).toBeLessThan(0.95 + 0.6);
      built.dispose();
    }
  });

  it("sets goods on their fixture: lifted above the counter, never sunk into it", () => {
    const built = buildGoods(plan("food-hall"), true, null);
    const m = new THREE.Matrix4(), p = new THREE.Vector3();
    const goods = built.group.children.filter(o => o instanceof THREE.InstancedMesh && /goods-(?!pools)/.test(o.name)) as THREE.InstancedMesh[];
    expect(goods.length).toBeGreaterThan(1);
    for (const mesh of goods) for (let i = 0; i < mesh.count; i++) {
      mesh.getMatrixAt(i, m);
      p.setFromMatrixPosition(m);
      expect(p.y).toBeGreaterThan(0.95 + 0.012);
    }
    built.dispose();
  });

  it("adds a fixed handful of draws over the goods, and drops case glass and strip lights on the phone tier", () => {
    const placed = plan("food-hall");
    const high = buildGoods(placed, true, null), low = buildGoods(placed, false, null);
    const names = (g: THREE.Group) => displays(g).map(o => o.name);
    expect(names(high.group)).toEqual(expect.arrayContaining(["store-interior-display-glass", "store-interior-display-glow", "store-interior-display-metal"]));
    expect(names(low.group)).not.toContain("store-interior-display-glass");
    expect(names(low.group)).not.toContain("store-interior-display-glow");
    expect(high.group.children.length).toBeLessThanOrEqual(high.kinds + 6);
    const glass = high.group.getObjectByName("store-interior-display-glass") as THREE.Mesh;
    expect((glass.material as THREE.Material).depthWrite).toBe(false);
    high.dispose(); low.dispose();
  });

  it("grounds restaurant samples on timber plinths inside the counter top, in a few draws and under half a food hall's triangles", () => {
    const placed = plan("restaurants"), food = buildGoods(plan("food-hall"), true, null);
    for (const highQuality of [true, false]) {
      const built = buildGoods(placed, highQuality, null);
      // Goods draws, one timber/base draw and the pools: no metal, mirror, glass or strip light.
      expect(displays(built.group).map(o => o.name)).toEqual(["store-interior-display-base"]);
      expect(built.group.children.length).toBeLessThanOrEqual(built.kinds + 2);
      // The old restaurant mix could reach 11 draws (5 kinds, 5 fixture finishes, pools).
      expect(built.group.children.length).toBeLessThanOrEqual(SAMPLES.length + 2);
      expect(triangles(built.group) / 3.6).toBeLessThan(2500);
      expect(triangles(built.group)).toBeLessThan(triangles(food.group) / 2);
      const m = new THREE.Matrix4(), box = new THREE.Box3();
      for (const mesh of built.group.children.filter(o => o instanceof THREE.InstancedMesh && /goods-(?!pools)/.test(o.name)) as THREE.InstancedMesh[]) {
        mesh.geometry.computeBoundingBox();
        for (let i = 0; i < mesh.count; i++) {
          mesh.getMatrixAt(i, m);
          box.copy(mesh.geometry.boundingBox!).applyMatrix4(m);
          // On its plinth (at least 2 cm up), inside the top's edges and well under the scanned clearance.
          expect(box.min.y).toBeGreaterThan(0.95 + 0.02);
          expect(box.max.y).toBeLessThan(0.95 + 0.4);
          expect(Math.abs(box.min.x) <= 0.55 && Math.abs(box.max.x) <= 0.55 && Math.abs(box.min.z) <= 1.8 && Math.abs(box.max.z) <= 1.8).toBe(true);
        }
      }
      built.dispose();
    }
    food.dispose();
  });

  it("disposes every geometry and material it made", () => {
    const built = buildGoods(plan("cosmetics"), true, null);
    const parent = new THREE.Group().add(built.group);
    let made = 0, freed = 0;
    const seen = new Set<object>();
    built.group.traverse(o => {
      if (!(o instanceof THREE.Mesh)) return;
      const geometry = o.geometry as THREE.BufferGeometry, material = o.material as THREE.Material;
      if (!seen.has(geometry)) { seen.add(geometry); made++; geometry.addEventListener("dispose", () => freed++); }
      if (!seen.has(material)) { seen.add(material); made++; material.addEventListener("dispose", () => freed++); }
    });
    built.dispose();
    expect(parent.children).toHaveLength(0);
    expect(freed).toBe(made);
  });
});

describe("buildContactShadows", () => {
  it("writes the pool falloff where alphaMap reads it (green): solid centre, clear rim", () => {
    const pools = buildContactShadows([{ x: 0, z: 0, w: 1, d: 2, top: 0.95 }], 0)!;
    const image = (pools.mesh.material as THREE.MeshBasicMaterial).alphaMap!.image as { data: Uint8Array; width: number };
    const g = (x: number, y: number) => image.data[(y * image.width + x) * 4 + 1]!;
    expect(g(image.width / 2, image.width / 2)).toBe(255);
    expect(g(0, 0)).toBe(0);
    pools.dispose();
    expect(buildContactShadows([], 0)).toBeNull();
  });
});
