// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { galleryReception } from "./gallery-reception.ts";

// One category per finish, as listed for LUMINE 10F.
const CATEGORIES = ["旅行代理店", "内科", "ネイルサロン", "iPhone修理"] as const;
const TOP = 0.95;
const at = (category: string, x = 0, z = 0, facing = 1) => ({ x, z, facing, category });
const data = (mesh: THREE.Mesh, name = "position") => Array.from(mesh.geometry.getAttribute(name)!.array);
const single = (category: string) => galleryReception(THREE, 0, [at(category)]);

type Part = { min: number[]; max: number[] };
/** Bounds of every piece of geometry joined by shared corners. */
function parts(p: number[]): Part[] {
  const parent = Array.from({ length: p.length / 9 }, (_, i) => i);
  const root = (i: number): number => parent[i] === i ? i : (parent[i] = root(parent[i]!));
  const owner = new Map<string, number>();
  for (let v = 0; v < p.length / 3; v++) {
    const key = [0, 1, 2].map(k => Math.round(p[v * 3 + k]! * 1e5)).join(), triangle = Math.floor(v / 3);
    const seen = owner.get(key);
    if (seen === undefined) owner.set(key, triangle); else parent[root(triangle)] = root(seen);
  }
  const found = new Map<number, Part>();
  for (let v = 0; v < p.length / 3; v++) {
    const id = root(Math.floor(v / 3));
    const part = found.get(id) ?? { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] };
    found.set(id, part);
    for (let k = 0; k < 3; k++) {
      part.min[k] = Math.min(part.min[k]!, p[v * 3 + k]!);
      part.max[k] = Math.max(part.max[k]!, p[v * 3 + k]!);
    }
  }
  return [...found.values()];
}

describe("gallery reception", () => {
  it.each(CATEGORIES)("%s stays on the counter, between the posts and below the sign", category => {
    const p = data(single(category));
    for (let i = 0; i < p.length; i += 3) {
      expect(Math.abs(p[i]!)).toBeLessThan(0.54);
      expect(p[i + 1]!).toBeGreaterThanOrEqual(TOP - 1e-6);
      expect(p[i + 1]!).toBeLessThan(1.89);
      expect(Math.abs(p[i + 2]!)).toBeLessThan(1.6);
    }
  });

  it.each(CATEGORIES)("%s has no floating piece", category => {
    const all = parts(data(single(category)));
    // Resting on the counter, or touching (within 2 mm) something that does.
    const held = all.filter(part => part.min[1]! < TOP + 1e-5);
    expect(held.length).toBeGreaterThan(8);
    const loose = new Set(all.filter(part => !held.includes(part)));
    for (let i = 0; i < held.length; i++) for (const part of loose) {
      if ([0, 1, 2].every(k => part.min[k]! <= held[i]!.max[k]! + 0.002 && part.max[k]! >= held[i]!.min[k]! - 0.002)) {
        loose.delete(part);
        held.push(part);
      }
    }
    expect([...loose]).toEqual([]);
  });

  it.each(CATEGORIES)("%s has unit normals on the visible side of every triangle", category => {
    const mesh = single(category), p = data(mesh), n = data(mesh, "normal");
    const corner = (from: number[], i: number) => new THREE.Vector3().fromArray(from, i);
    for (let i = 0; i < p.length; i += 9) {
      const a = corner(p, i), face = corner(p, i + 3).sub(a).cross(corner(p, i + 6).sub(a));
      expect(face.length()).toBeGreaterThan(1e-8);
      face.normalize();
      for (const k of [0, 3, 6]) {
        const normal = corner(n, i + k);
        expect(normal.length()).toBeCloseTo(1, 4);
        expect(normal.dot(face)).toBeGreaterThan(0.5);
      }
    }
  });

  it("varies shape and colour by category, and only by category", () => {
    const shapes = CATEGORIES.map(category => data(single(category)).join());
    const colours = CATEGORIES.map(category => data(single(category), "color").join());
    expect(new Set(shapes).size).toBe(CATEGORIES.length);
    expect(new Set(colours).size).toBe(CATEGORIES.length);
    for (const [listed, same] of [["眼科", "内科"], ["歯科", "clinic"], ["理容室", "salon"], ["旅行代理店", "travel"], ["料理教室", "iPhone修理"]] as const) {
      expect(data(single(listed)), listed).toEqual(data(single(same)));
    }
  });

  it("turns the whole counter for the opposite facing and places it at its bay", () => {
    const here = single("内科"), there = galleryReception(THREE, 40, [at("内科", 8, -16, -1)]);
    const p = data(here), q = data(there), n = data(here, "normal"), m = data(there, "normal");
    expect(q).toHaveLength(p.length);
    let worst = 0;
    for (let i = 0; i < p.length; i += 3) {
      worst = Math.max(worst, Math.abs(q[i]! - (8 - p[i]!)), Math.abs(q[i + 1]! - (40 + p[i + 1]!)), Math.abs(q[i + 2]! - (-16 - p[i + 2]!)),
        Math.abs(m[i]! + n[i]!), Math.abs(m[i + 1]! - n[i + 1]!), Math.abs(m[i + 2]! + n[i + 2]!));
    }
    expect(worst).toBeLessThan(1e-5);
  });

  it("is one untextured mesh under 1250 triangles a counter", () => {
    for (const category of CATEGORIES) expect(data(single(category)).length / 9, category).toBeLessThan(1250);
    const all = galleryReception(THREE, 0, CATEGORIES.map((category, i) => at(category, 0, i * 4.1)));
    expect(all.name).toBe("gallery-reception");
    expect(all.children).toHaveLength(0);
    expect(all.material.map).toBeNull();
    expect(all.material.vertexColors).toBe(true);
    expect(data(all).length).toBe(CATEGORIES.reduce((sum, category) => sum + data(single(category)).length, 0));
  });
});
