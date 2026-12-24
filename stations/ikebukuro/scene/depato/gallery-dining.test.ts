// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import * as THREE from "three";
import { expect, it } from "vitest";
import floorData from "../../data/depato-floors.json";
import { diningFamily, galleryDining } from "./gallery-dining.ts";

const FRONT = 0.5875, RISER = 0.71;
const row = floorData.stores.find(s => s.id === "ikebukuro-parco")!.floors.find(f => f.level === "8F")!;
const categories = (row.tenants as { category?: string }[]).map(t => t.category ?? "");
const points = (category: string, facing = 1, x = 0, y = 0, z = 0) =>
  galleryDining(THREE, y, [{ x, z, facing, category }]).geometry.getAttribute("position").array as Float32Array;

type Part = { min: number[]; max: number[] };
/** Bounds of each connected piece: triangles that share a corner. */
function parts(p: Float32Array): Part[] {
  const parent: number[] = [], corners = new Map<string, number>();
  const root = (i: number): number => { while (parent[i] !== i) i = parent[i]!; return i; };
  const ids: number[] = [];
  for (let i = 0; i < p.length; i += 3) {
    const key = [p[i]!, p[i + 1]!, p[i + 2]!].map(v => Math.round(v * 1e5)).join();
    let id = corners.get(key);
    if (id === undefined) { id = parent.length; parent.push(id); corners.set(key, id); }
    ids.push(id);
    if (i % 9 === 6) { const n = ids.length; parent[root(ids[n - 2]!)] = root(ids[n - 3]!); parent[root(ids[n - 1]!)] = root(ids[n - 3]!); }
  }
  const found = new Map<number, Part>();
  ids.forEach((id, i) => {
    const key = root(id), part = found.get(key) ?? { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] };
    for (let a = 0; a < 3; a++) { part.min[a] = Math.min(part.min[a]!, p[i * 3 + a]!); part.max[a] = Math.max(part.max[a]!, p[i * 3 + a]!); }
    found.set(key, part);
  });
  return [...found.values()];
}

it("reads every PARCO main 8F guide category as its own family, and an unknown one as plain cups and plates", () => {
  expect(categories).toHaveLength(10);
  expect(categories.map(diningFamily)).toEqual(
    ["tonkatsu", "tendon", "eel", "spanish", "ramen", "grill", "dimsum", "cafe", "hawaiian", "japanese"]);
  expect(diningFamily("")).toBe("cafe");
});

it("draws all counters once, with finite outward-facing triangles within 1800 a counter", () => {
  const mesh = galleryDining(THREE, 30, categories.map((category, i) => ({ x: i * 5, z: -150, facing: i % 2 ? -1 : 1, category })));
  expect(Array.isArray(mesh.material)).toBe(false);
  expect(mesh.material.map).toBeNull();
  expect(mesh.geometry.groups).toHaveLength(0);
  for (const category of categories) for (const facing of [1, -1]) {
    const { geometry } = galleryDining(THREE, 0, [{ x: 0, z: 0, facing, category }]);
    const p = geometry.getAttribute("position"), n = geometry.getAttribute("normal"), c = geometry.getAttribute("color");
    expect(p.count % 3).toBe(0);
    expect(p.count / 3, category).toBeLessThanOrEqual(1800);
    for (const attribute of [p, n, c]) expect([...attribute.array].every(Number.isFinite), category).toBe(true);
    const at = (a: typeof p, i: number) => new THREE.Vector3().fromBufferAttribute(a as THREE.BufferAttribute, i);
    let inward = 0;
    for (let i = 0; i < p.count; i += 3) {
      const a = at(p, i), face = at(p, i + 1).sub(a).cross(at(p, i + 2).sub(a));
      for (let j = 0; j < 3; j++) if (!(face.dot(at(n, i + j)) > 0)) inward++;
    }
    expect(inward, `${category} facing ${facing}`).toBe(0);
  }
});

it("keeps every sample inside the glass case for either facing", () => {
  for (const category of categories) for (const facing of [1, -1]) {
    const p = points(category, facing, 10, 0, -20);
    for (let i = 0; i < p.length; i += 3) {
      const x = (p[i]! - 10) * facing, y = p[i + 1]!, z = p[i + 2]! + 20;
      // Behind the front glass and between the end posts; tops stay under the 0.93 m rail.
      if (x < -0.47 || x > 0.498 || Math.abs(z) > 1.81 || y < FRONT - 1e-4 || y > 0.9175) expect.fail(`${category} ${facing}: ${x}, ${y}, ${z}`);
      // Over the riser nothing sinks into it.
      if (x < 0.06 && y < RISER - 1e-4) expect.fail(`${category} ${facing} in the riser: ${x}, ${y}, ${z}`);
    }
  }
});

it("rests every piece on the counter, the riser or another resting piece", () => {
  for (const category of categories) {
    const all = parts(points(category)), resting = all.filter(({ min }) => Math.abs(min[1]! - (min[0]! > 0.06 ? FRONT : RISER)) < 1e-4);
    expect(resting.length, category).toBeGreaterThanOrEqual(9);
    let floating = all.filter(part => !resting.includes(part));
    for (let before = -1; before !== floating.length;) {
      before = floating.length;
      floating = floating.filter(part => {
        const held = resting.some(s => part.min[1]! >= s.min[1]! - 1e-4 && part.min[1]! <= s.max[1]! + 1e-4 &&
          [0, 2].every(a => part.min[a]! < s.max[a]! && part.max[a]! > s.min[a]!));
        if (held) resting.push(part);
        return !held;
      });
    }
    expect(floating, category).toEqual([]);
  }
});

it("gives every listing its own silhouettes and colours, on both shelves", () => {
  const shapes = new Set<string>(), palettes = new Set<string>();
  for (const category of categories) {
    const { geometry } = galleryDining(THREE, 0, [{ x: 0, z: 0, facing: 1, category }]);
    const p = geometry.getAttribute("position").array as Float32Array, c = geometry.getAttribute("color");
    // Compare the riser alone: that is the row seen over the trays from the aisle.
    const riser: string[] = [];
    let front = 0;
    for (let i = 0; i < p.length; i += 3) {
      if (p[i]! < 0.06) riser.push(`${p[i]!.toFixed(3)},${p[i + 1]!.toFixed(3)},${p[i + 2]!.toFixed(3)}`);
      else front++;
    }
    expect(front, category).toBeGreaterThan(0);
    expect(riser.length, category).toBeGreaterThan(0);
    shapes.add(riser.join(" "));
    const tones = new Set<string>();
    for (let i = 0; i < c.count; i++) tones.add([c.getX(i), c.getY(i), c.getZ(i)].map(v => v.toFixed(3)).join());
    expect(tones.size, category).toBeGreaterThanOrEqual(10);
    palettes.add([...tones].sort().join(" "));
  }
  expect(shapes.size).toBe(categories.length);
  expect(palettes.size).toBe(categories.length);
});
