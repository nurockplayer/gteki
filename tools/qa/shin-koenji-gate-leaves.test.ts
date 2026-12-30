// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { expect, it } from "vitest";
import { catalogPart } from "../../stations/shared/catalog-placement.ts";
import { gateLeaves } from "../../pilots/shin-koenji/scene/gate-leaves.ts";

type Tier = "full" | "mobile";

const expectedFaces: Record<Tier, { fixed: number; left: number; right: number }> = {
  full: { fixed: 874, left: 180, right: 180 },
  mobile: { fixed: 246, left: 36, right: 36 },
};
/** Faces of the two end posts (steel frame, red skin, hinge block and cap) inside the post volume. */
const expectedPostFaces: Record<Tier, number> = { full: 116, mobile: 44 };

let threePromise: Promise<any> | undefined;
function three() {
  const url = new URL("../../stations/shared/node_modules/three/build/three.module.js", import.meta.url);
  return (threePromise ??= import(/* @vite-ignore */ url.href));
}

async function load(tier: Tier) {
  const url = new URL(`../../assets/library/platform-half/${tier}/glb/gteki_platform_half_gate_l6000.glb`, import.meta.url);
  return catalogPart(url);
}

function meshes(group: any): any[] {
  const list: any[] = [];
  group.traverse((node: any) => {
    if (node.isMesh) list.push(node);
  });
  return list;
}

function triangles(geometry: any): number[][] {
  const pos = geometry.getAttribute("position"), index = geometry.index;
  const count = index ? index.count : pos.count, out: number[][] = [];
  for (let i = 0; i < count; i += 3) {
    out.push([0, 1, 2].map(k => (index ? index.getX(i + k) : i + k)));
  }
  return out;
}

function faceCount(group: any) {
  return meshes(group).reduce((n, mesh) => n + triangles(mesh.geometry).length, 0);
}

/** Part-frame bounds (x, y, s = -z) over indexed triangles, so shared attribute buffers keep their own faces. */
function bounds(group: any) {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const mesh of meshes(group)) {
    const pos = mesh.geometry.getAttribute("position"), index = mesh.geometry.index;
    const count = index ? index.count : pos.count;
    for (let i = 0; i < count; i++) {
      const j = index ? index.getX(i) : i;
      const point = [pos.getX(j), pos.getY(j), -pos.getZ(j)];
      for (let k = 0; k < 3; k++) {
        lo[k] = Math.min(lo[k]!, point[k]!);
        hi[k] = Math.max(hi[k]!, point[k]!);
      }
    }
  }
  return [...lo, ...hi] as number[];
}

/** End posts of the opening: outside both leaf windows, spanning the cabinet depth at the opening edge. */
function postFaces(group: any) {
  const ranges = [[1.929, 2.069], [3.929, 4.069]], eps = 1e-5;
  let count = 0;
  for (const mesh of meshes(group)) {
    const pos = mesh.geometry.getAttribute("position"), index = mesh.geometry.index;
    const n = index ? index.count : pos.count;
    for (let i = 0; i < n; i += 3) {
      const points = [0, 1, 2].map(k => {
        const j = index ? index.getX(i + k) : i + k;
        return [pos.getX(j), pos.getY(j), -pos.getZ(j)];
      });
      const span = (k: number) => [Math.min(...points.map(p => p[k]!)), Math.max(...points.map(p => p[k]!))] as const;
      const x = span(0), y = span(1), s = span(2);
      if (s[0] < ranges[0]![0] - eps || s[1] > ranges[1]![1] + eps) continue;
      const inPostSpan = ranges.some(([a, b]) => s[0] >= a - eps && s[1] <= b + eps);
      if (inPostSpan && y[0] >= 0.15 - eps && y[1] <= 1.255 + eps && (x[0] <= 0.059 + eps || x[1] >= 0.243 - eps)) count++;
    }
  }
  return count;
}

it.each(Object.keys(expectedFaces) as Tier[])("splits %s gait into fixed cabinet, left and right leaves", async tier => {
  const THREE = await three(), part = await load(tier);
  const { fixed, left, right, slide } = gateLeaves(THREE, part);
  const expected = expectedFaces[tier];
  expect([faceCount(fixed), faceCount(left), faceCount(right)]).toEqual([expected.fixed, expected.left, expected.right]);
  expect(faceCount(part)).toBe(expected.fixed + expected.left + expected.right);
  expect(slide).toBeCloseTo(1.02, 5);

  // Every face of every source mesh lands in exactly one part, and attributes stay shared rather than copied.
  const sourceByPosition = new Map<any, any>();
  for (const mesh of meshes(part)) sourceByPosition.set(mesh.geometry.getAttribute("position"), mesh);
  const splits = [fixed, left, right].flatMap(group => meshes(group));
  for (const mesh of splits) {
    const position = mesh.geometry.getAttribute("position"), source = sourceByPosition.get(position);
    expect(source, "split mesh shares its source position buffer").toBeDefined();
    expect(mesh.material).toBe(source.material);
    for (const name of Object.keys(source.geometry.attributes)) {
      expect(mesh.geometry.getAttribute(name), name).toBe(source.geometry.getAttribute(name));
    }
  }
  for (const [position, source] of sourceByPosition) {
    const original = triangles(source.geometry).map(t => t.join(",")).sort();
    const partition = splits
      .filter(mesh => mesh.geometry.getAttribute("position") === position)
      .flatMap(mesh => triangles(mesh.geometry).map(t => t.join(",")))
      .sort();
    expect(partition).toEqual(original);
  }

  // Both end posts (red skin and the steel frame, hinge and cap around them) stay fixed.
  expect(postFaces(part)).toBe(expectedPostFaces[tier]);
  expect(postFaces(fixed)).toBe(expectedPostFaces[tier]);
  expect([postFaces(left), postFaces(right)]).toEqual([0, 0]);

  // Closed, the three parts cover the original bounds together.
  const original = bounds(part), closed = [fixed, left, right].map(bounds);
  const union = [0, 3].flatMap(offset => [0, 1, 2].map(k => {
    const values = closed.map(b => b[offset + k]!);
    return offset === 0 ? Math.min(...values) : Math.max(...values);
  }));
  union.forEach((value, i) => expect(value).toBeCloseTo(original[i]!, 6));
});

it.each(Object.keys(expectedFaces) as Tier[])("opens %s gates to the measured passages", async tier => {
  const THREE = await three(), part = await load(tier);
  const { fixed, left, right, slide } = gateLeaves(THREE, part);
  const groups: { tris: any[][]; shift: number }[] = [fixed, left, right].map(group => ({
    tris: meshes(group).flatMap(mesh => {
      const pos = mesh.geometry.getAttribute("position"), index = mesh.geometry.index;
      const n = index ? index.count : pos.count, out: any[][] = [];
      for (let i = 0; i < n; i += 3) {
        out.push([0, 1, 2].map(k => {
          const j = index ? index.getX(i + k) : i + k;
          return new THREE.Vector3(pos.getX(j), pos.getY(j), pos.getZ(j));
        }));
      }
      return out;
    }),
    shift: group === left ? -1 : group === right ? 1 : 0,
  }));
  const centre = 2.999, ray = new THREE.Ray(new THREE.Vector3(), new THREE.Vector3(-1, 0, 0)), hit = new THREE.Vector3();
  const blocked = (offset: number, y: number, s: number) => groups.some(({ tris, shift }) => {
    ray.origin.set(0.7, y, offset * shift - s);
    return tris.some(tri => ray.intersectTriangle(tri[0], tri[1], tri[2], false, hit));
  });
  function passage(offset: number, y: number) {
    expect(blocked(offset, y, centre), "centre of the opening").toBe(false);
    const side = (direction: number) => {
      let clear = 0, blockedAt = 1.4;
      expect(blocked(offset, y, centre + direction * blockedAt)).toBe(true);
      for (let i = 0; i < 22; i++) {
        const q = (clear + blockedAt) / 2;
        if (blocked(offset, y, centre + direction * q)) blockedAt = q;
        else clear = q;
      }
      return direction * blockedAt;
    };
    return side(1) - side(-1);
  }
  const heights = [0.08, 0.23, 0.64, 1.03, 1.175];
  const narrowest = (offset: number) => Math.min(...heights.map(y => passage(offset, y)));

  expect(blocked(0, 0.64, centre), "closed centre").toBe(true);
  expect(narrowest(0.3)).toBeCloseTo(0.56, 3);
  expect(narrowest(0.72)).toBeCloseTo(1.4, 3);
  expect(narrowest(slide)).toBeCloseTo(1.86, 3);
});
