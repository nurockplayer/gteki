// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { buildContactShadows, buildGoods, goodsFor, goodsGeometry, planGoods, scanCounterTops, type GoodsKind } from "./storeInteriorGoods.ts";

const ALL: GoodsKind[] = ["cake", "puffs", "bento", "sushi", "deli", "fruit", "macarons", "wagashi", "plated", "teaset",
  "perfume", "lipstick", "watch", "bag", "knits", "vase"];

describe("goodsFor", () => {
  it("stocks food halls with food, restaurant floors with dishes and cosmetics floors with beauty goods", () => {
    expect(goodsFor("food-hall")).toContain("cake");
    expect(goodsFor("food-hall")).not.toContain("bag");
    expect(goodsFor("restaurants")).toContain("plated");
    expect(goodsFor("cosmetics")).toContain("perfume");
    expect(goodsFor("accessories")).toContain("bag");
    expect(goodsFor("womens")).toContain("knits");
    expect(goodsFor("living")).toContain("vase");
    expect(goodsFor("").length).toBeGreaterThan(0);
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
