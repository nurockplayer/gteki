// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import * as THREE from "three";
import { expect, it } from "vitest";
import { diningFamily } from "./gallery-dining.ts";
import { galleryScreen } from "./gallery-screen.ts";

// The guide categories of the ten PARCO main 8F listings, one for each dining family.
const CATEGORIES = ["Tonkatsu", "Tendon／Chanpon／Shabu-shabu", "Hitsumabushi", "Spanish bar／Spanish cuisine", "Ramen",
  "Hamburger steak／Roast beef bowl", "Xiaolongbao／Chinese cuisine", "Collaboration cafe", "Hawaiian cafe dining", "Creative Japanese restaurant"];
const EPS = 1e-5;
const build = (category: string, facing = 1, x = 0, y = 0, z = 0) => galleryScreen(THREE, y, [{ x, z, facing, category }]);
const values = (mesh: ReturnType<typeof build>, name: string) => Array.from(mesh.geometry.getAttribute(name)!.array);
const points = (mesh: ReturnType<typeof build>, name = "position") => {
  const flat = values(mesh, name);
  return Array.from({ length: flat.length / 3 }, (_, i) => new THREE.Vector3().fromArray(flat, i * 3));
};

it("covers ten different families", () => {
  expect(new Set(CATEGORIES.map(diningFamily)).size).toBe(10);
});

it.each(CATEGORIES)("%s stays above the samples, inside the case and within budget", category => {
  const all = points(build(category));
  expect(all.length % 3).toBe(0);
  expect(all.length / 3).toBeGreaterThan(300);
  expect(all.length / 3).toBeLessThan(650);
  for (const p of all) {
    expect(p.x).toBeGreaterThanOrEqual(-0.5 - EPS);
    expect(p.x).toBeLessThanOrEqual(0.25 + EPS);
    expect(Math.abs(p.z)).toBeLessThan(1.77);
    expect(p.y).toBeGreaterThanOrEqual(0.71 - EPS);
    expect(p.y).toBeLessThanOrEqual(1.99 + EPS);
    // Only the stands at the two back corners come down past the samples.
    if (p.y < 0.94) { expect(Math.abs(p.z)).toBeGreaterThan(1.7); expect(p.x).toBeLessThan(-0.4); }
  }
  const feet = all.filter(p => p.y < 0.71 + EPS);
  expect(feet.some(p => p.z < 0) && feet.some(p => p.z > 0), "both stands on the riser").toBe(true);
  expect(all.some(p => p.x > -0.35 && p.y > 1.99 - EPS), "lantern cords meet the canopy").toBe(true);
});

it.each(CATEGORIES)("%s has unit normals that agree with the winding, for either facing", category => {
  for (const facing of [1, -1]) {
    const mesh = build(category, facing), p = points(mesh), n = points(mesh, "normal");
    let toGlass = 0, away = 0;
    for (let i = 0; i < p.length; i += 3) {
      const cross = p[i + 1]!.clone().sub(p[i]!).cross(p[i + 2]!.clone().sub(p[i]!)), area = cross.length() / 2;
      expect(area).toBeGreaterThan(1e-9);
      for (const normal of n.slice(i, i + 3)) {
        expect(normal.length()).toBeCloseTo(1, 4);
        expect(normal.dot(cross) / (area * 2)).toBeGreaterThan(0.2);
      }
      if (cross.x * facing > 0) toGlass += cross.x * facing / 2; else away -= cross.x * facing / 2;
    }
    // The screen fills the 3.4 × 0.95 m opening toward the glass; only lantern backs face the other way.
    expect(toGlass).toBeGreaterThan(3.2);
    expect(away).toBeLessThan(0.5);
    for (const c of values(mesh, "color")) { expect(c).toBeGreaterThanOrEqual(0); expect(c).toBeLessThanOrEqual(1); }
  }
});

it("gives every family its own form and palette", () => {
  const meshes = CATEGORIES.map(c => build(c));
  expect(new Set(meshes.map(m => values(m, "position").map(v => v.toFixed(3)).join())).size).toBe(10);
  const palettes = meshes.map(m => {
    const c = values(m, "color"), sum = [0, 0, 0];
    c.forEach((v, i) => { sum[i % 3]! += v; });
    return sum.map(v => (v / (c.length / 3)).toFixed(3)).join();
  });
  expect(new Set(palettes).size).toBe(10);
});

it("combines the floor in one mesh and turns each case by its facing", () => {
  const bays = CATEGORIES.map((category, i) => ({ x: i * 5, z: i * -3, facing: i % 2 ? -1 : 1, category }));
  const floor = galleryScreen(THREE, 30, bays), all = points(floor);
  expect(floor.name).toBe("gallery-screen");
  expect(floor.children).toHaveLength(0);
  let start = 0;
  for (const { x, z, facing, category } of bays) {
    const single = points(build(category));
    for (const [i, p] of single.entries()) {
      const placed = all[start + i]!;
      expect(Math.hypot(placed.x - x - facing * p.x, placed.y - 30 - p.y, placed.z - z - facing * p.z)).toBeLessThan(1e-4);
    }
    start += single.length;
  }
  expect(start).toBe(all.length);
});
