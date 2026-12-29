// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { readFileSync } from "node:fs";
import * as THREE from "three";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { Nav, type Spot } from "../grand/nav.ts";
import { EXPLORER_SOUTH, S, southApproach } from "../grand/plan.ts";
import { SOUTH_LINK, SOUTH_LINK_M, buildSouthLink, southLinkNav, southLinkRoute } from "./southLink.ts";

const [start, corner, end] = SOUTH_LINK as [Spot, Spot, Spot];
const gap = (a: Spot, x: number, z: number) => Math.hypot(a.x - x, a.z - z);
function ground() {
  const nav = new Nav();
  southLinkNav(nav);
  southApproach(nav, true, 0.5, EXPLORER_SOUTH);
  return nav;
}
/** Steps of 8 cm; every step stays on the B1 height. */
function walk(nav: Nav, p: Spot, to: Spot) {
  const n = Math.ceil(gap(p, to.x, to.z) / 0.08), dx = (to.x - p.x) / n, dz = (to.z - p.z) / n;
  for (let i = 0; i < n; i++) {
    expect(nav.move(p, dx, dz)).toBeTruthy();
    expect(Math.abs(p.y + 7.8)).toBeLessThanOrEqual(0.01);
  }
  expect(gap(p, to.x, to.z)).toBeLessThan(0.01);
}

describe("the illustrative passage to the south hall", () => {
  it("runs 51.8 m from the B1 north end to the first edge of the approach", () => {
    const graph: { nodes: { id: string; position: { x: number; y: number }; renderZ: number }[] } =
      JSON.parse(readFileSync(new URL("../../../../stations/shinjuku/gteki/graph.json", import.meta.url), "utf8"));
    const node = graph.nodes.find(n => n.id === "n:c01041e096fe4f6c8ed23520375ef2fd")!;
    expect(gap(start, node.position.x, -node.position.y)).toBeLessThanOrEqual(0.05);
    expect(start.y).toBe(node.renderZ);
    const [x, z] = EXPLORER_SOUTH.frame.to(EXPLORER_SOUTH.runs[0]!.a, 140);
    expect(gap(end, x, z)).toBeLessThan(0.001);
    expect(gap(end, -35.49, -261.91)).toBeLessThanOrEqual(0.05);
    expect(Math.abs(SOUTH_LINK_M - 51.8)).toBeLessThanOrEqual(0.1);
    const { points, instructions } = southLinkRoute(4, false);
    expect(instructions.reduce((m, i) => m + i.distanceM, 0)).toBeCloseTo(SOUTH_LINK_M);
    expect(points.map(p => [p.stepIndex, p.zKnown, p.z])).toEqual([[4, false, -7.8], [5, false, -7.8]]);
  });

  it("walks both ways and on to the approach without a gap or a step", () => {
    const nav = ground(), p = { ...start }, [x, z] = EXPLORER_SOUTH.frame.to(-80, 140), beyond = { x, y: -7.8, z };
    for (const to of [corner, end, beyond, end, corner, start]) walk(nav, p, to);
  });

  it("holds a walker who pushes 200 steps into either wall", () => {
    const nav = ground();
    for (const [a, b] of [[start, corner], [corner, end]] as const) for (const side of [-1, 1]) {
      const d = gap(a, b.x, b.z), nx = side * (b.z - a.z) / d, nz = -side * (b.x - a.x) / d;
      const p = { x: a.x + (b.x - a.x) * 0.7, y: -7.8, z: a.z + (b.z - a.z) * 0.7 }, from = { ...p };
      for (let i = 0; i < 200; i++) nav.move(p, nx * 0.05, nz * 0.05);
      expect(gap(p, from.x, from.z)).toBeGreaterThan(2.5);
      expect(gap(p, from.x, from.z)).toBeLessThan(3);
    }
  });

  describe("drawn", () => {
    let group: THREE.Group;
    beforeAll(() => {
      const ctx: unknown = new Proxy(function () {}, { get: (_, k) => (k === "then" ? undefined : ctx), apply: () => ctx, set: () => true });
      vi.stubGlobal("document", { createElement: () => ({ getContext: () => ctx, width: 1, height: 1 }) });
      group = buildSouthLink();
      group.updateMatrixWorld(true);
    });
    afterAll(() => { vi.unstubAllGlobals(); });

    it("adds at most 30 draws and 60,000 triangles", () => {
      let draws = 0, triangles = 0;
      group.traverse(o => {
        if (!(o instanceof THREE.Mesh)) return;
        draws++;
        triangles += (o.geometry.index ?? o.geometry.attributes.position).count / 3 * (o instanceof THREE.InstancedMesh ? o.count : 1);
      });
      expect(draws).toBeGreaterThan(0);
      expect(draws).toBeLessThanOrEqual(30);
      expect(triangles).toBeLessThanOrEqual(60_000);
      expect(group.userData.illustrative).toBe(true);
    });

    it("shows a floor under the whole walk and nothing across it at body height", () => {
      const ray = new THREE.Raycaster();
      const [sx, sz] = S.to(S.from(start.x, start.z)[0], S.from(start.x, start.z)[1] - 1.6);
      for (const [a, b] of [[{ x: sx, y: -7.8, z: sz }, corner], [corner, end]] as const) {
        const d = gap(a, b.x, b.z);
        for (let s = 0.1; s < d; s += 0.5) {
          ray.set(new THREE.Vector3(a.x + (b.x - a.x) * s / d, -6.5, a.z + (b.z - a.z) * s / d), new THREE.Vector3(0, -1, 0));
          const hit = ray.intersectObject(group, true)[0];
          expect(Math.abs((hit?.point.y ?? 99) + 7.8), `${s}`).toBeLessThan(0.03);
        }
        for (const y of [-7.3, -6.8, -6.2]) {
          ray.set(new THREE.Vector3(a.x, y, a.z), new THREE.Vector3(b.x - a.x, 0, b.z - a.z).normalize());
          ray.far = d;
          expect(ray.intersectObject(group, true)).toEqual([]);
          ray.far = Infinity;
        }
      }
    });
  });
});
