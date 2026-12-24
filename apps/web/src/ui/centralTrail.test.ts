// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { describe, expect, it } from "vitest";
import type { PolylinePoint } from "@gteki/navigation";
import { CentralTrail } from "./centralTrail.ts";

type XY = [number, number];
const at = (x: number, y: number): PolylinePoint => ({ x, y, z: 0, zKnown: true, stepIndex: 0, floorId: "B1" });
const distance = (a: PolylinePoint, b: PolylinePoint) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

/** The line runs along y = 0. */
function update(trail: CentralTrail, p: PolylinePoint, walking: boolean) {
  trail.update({ x: p.x, y: p.y, z: p.z }, at(p.x, 0), Math.abs(p.y), walking);
}

function walk(trail: CentralTrail, way: XY[], step = 0.05) {
  let here = at(...way[0]!);
  update(trail, here, true);
  for (let i = 1; i < way.length; i++) {
    const [ax, ay] = way[i - 1]!, [bx, by] = way[i]!, n = Math.ceil(Math.hypot(bx - ax, by - ay) / step);
    for (let k = 1; k <= n; k++) {
      here = at(ax + (bx - ax) * k / n, ay + (by - ay) * k / n);
      update(trail, here, true);
    }
  }
  return here;
}

/** The path a caller builds from the trail, with the join onto the line. */
function wayBack(trail: CentralTrail, here: PolylinePoint) {
  const crumbs = trail.reverse();
  const path = [here, ...crumbs, at((crumbs.at(-1) ?? here).x, 0)];
  const total = path.slice(1).reduce((sum, p, i) => sum + distance(path[i]!, p), 0);
  const sample = (s: number) => {
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1]!, b = path[i]!, length = distance(a, b);
      if (s <= length && length) return at(a.x + (b.x - a.x) * s / length, a.y + (b.y - a.y) * s / length);
      s -= length;
    }
    return path.at(-1)!;
  };
  return { total, sample };
}

const near = (trail: CentralTrail, x: number, y: number) => Math.min(...trail.reverse().map(p => distance(p, at(x, y))));

describe("CentralTrail", () => {
  it("records only off the line and lists the newest crumb first", () => {
    const trail = new CentralTrail();
    walk(trail, [[0, 0], [5, 0], [5, 0.3]]);
    expect(trail.length).toBe(0);
    const here = walk(trail, [[5, 0.3], [5, 3]]);
    const ys = trail.reverse().map(p => p.y);
    expect(ys).toEqual(ys.slice().sort((a, b) => b - a));
    expect(ys.at(-1)).toBeLessThan(0.45);
    expect(trail.meters(here)).toBeCloseTo(3, 5);
    trail.reverse().pop();
    trail.reverse()[0]!.y = 99;
    expect(trail.reverse().map(p => p.y)).toEqual(ys);
  });

  it("keeps bends, parallel passages and sharp turns", () => {
    const u = new CentralTrail();
    const end = walk(u, [[5, 0], [5, 3], [5.5, 3], [5.5, 1]]);
    expect(near(u, 5, 3)).toBeLessThan(0.2);
    expect(near(u, 5.5, 3)).toBeLessThan(0.2);
    expect(u.meters(end)).toBeGreaterThan(5.25);

    const sharp = new CentralTrail();
    const tip = walk(sharp, [[5, 0], [5, 3], [6.5, 1.5]]);
    expect(near(sharp, 5, 3)).toBeLessThan(0.2);
    expect(sharp.meters(tip)).toBeGreaterThan(4.85);
  });

  it("keeps a loop whose end crosses its start", () => {
    const trail = new CentralTrail();
    const here = walk(trail, [[5, 0], [5, 3], [7, 3], [7, 1.5], [4, 1.5]]);
    expect(trail.meters(here)).toBeGreaterThan(9.1);
  });

  it("drops what was walked back by hand", () => {
    const trail = new CentralTrail();
    const here = walk(trail, [[5, 0], [5, 2], [8, 2], [5, 2], [5, 1]]);
    expect(trail.meters(here)).toBeCloseTo(1, 5);
    expect(trail.reverse().every(p => p.y <= 1.01)).toBe(true);
  });

  it("accepts a small sideways drift when retracing by hand", () => {
    const trail = new CentralTrail();
    const here = walk(trail, [[5, 0], [5, 6], [5.1, 6], [5.1, 1]]);
    expect(trail.meters(here)).toBeLessThan(1.3);
    expect(trail.length).toBeGreaterThan(0);
  });

  it.each([0.02, 0.17, 0.5, 0.9])("shortens on every guided frame of %s m, also when interrupted", (step) => {
    for (const interrupt of [false, true]) {
      const trail = new CentralTrail();
      const start = walk(trail, [[5, 0], [5, 3], [7, 3], [7, 1.5], [4, 1.5]]);
      const { total, sample } = wayBack(trail, start);
      expect(trail.meters(start)).toBeCloseTo(total, 5);
      let previous = total;
      for (let s = step; ; s += step) {
        const here = sample(s);
        update(trail, here, false);
        if (here.y < 0.35) break;
        if (interrupt) update(trail, here, true);
        const left = trail.meters(here);
        expect(left).toBeLessThan(previous);
        expect(left).toBeCloseTo(total - s, 5);
        previous = left;
      }
      expect(trail.length).toBe(0);
      expect(trail.meters(at(5, 0))).toBe(0);
    }
  });

  it("resumes from a detour made after the interruption", () => {
    const trail = new CentralTrail();
    const start = walk(trail, [[5, 0], [5, 2], [8, 2]]);
    const { sample } = wayBack(trail, start);
    for (let s = 0.3; s < 2.05; s += 0.3) update(trail, sample(s), false);
    const taken = sample(1.8);
    const left = trail.meters(taken);
    const here = walk(trail, [[taken.x, taken.y], [taken.x, 3]]);
    // Nothing beyond the takeover comes back, and the detour is retraced in full.
    expect(trail.reverse().every(p => p.x <= taken.x + 1e-6)).toBe(true);
    expect(trail.meters(here)).toBeLessThanOrEqual(left + 1 + 1e-6);
    expect(trail.meters(here)).toBeGreaterThan(left + 0.8);
    const again = wayBack(trail, here);
    let previous = again.total;
    for (let s = 0.3; s < again.total - 0.4; s += 0.3) {
      const p = again.sample(s);
      update(trail, p, false);
      expect(trail.meters(p)).toBeLessThan(previous);
      previous = trail.meters(p);
    }
    update(trail, at(5, 0.1), false);
    expect(trail.length).toBe(0);
  });

  it("starts afresh after a reset", () => {
    const trail = new CentralTrail();
    walk(trail, [[5, 0], [5, 2]]);
    trail.clear();
    expect(trail.length).toBe(0);
    expect(trail.reverse()).toEqual([]);
    expect(trail.meters(at(5, 2))).toBe(0);
    const here = walk(trail, [[9, 0], [9, 1]]);
    expect(trail.reverse().every(p => p.x === 9)).toBe(true);
    expect(trail.meters(here)).toBeCloseTo(1, 5);
  });
});
