// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import * as THREE from "three";
import { expect, it, vi } from "vitest";
import { FLIGHTS, ISLANDS, S, TRACK, WELL, Y } from "./plan.ts";

/** The built station with a canvas whose 2D context does nothing. */
async function built() {
  const ctx: unknown = new Proxy(function () {}, { get: (_, k) => (k === "then" ? undefined : ctx), apply: () => ctx, set: () => true });
  vi.stubGlobal("document", { createElement: () => ({ getContext: () => ctx, width: 1, height: 1 }) });
  const { buildStation, FINISH } = await import("./station.ts");
  const station = buildStation();
  station.group.updateMatrixWorld(true);
  const ballast: THREE.Mesh[] = [];
  station.group.traverse(o => { if (o instanceof THREE.Mesh && o.material === FINISH.ballast) ballast.push(o); });
  return ballast;
}

it("keeps ballast out of every B1 stair well and under both tracks beside the island", async () => {
  const ballast = await built();
  expect(ballast.length).toBeGreaterThan(0);
  const ray = new THREE.Raycaster();
  const down = new THREE.Vector3(0, -1, 0);
  const hitsAt = (u: number, w: number) => {
    const [x, z] = S.to(u, w);
    ray.set(new THREE.Vector3(x, Y.platform + 0.5, z), down);
    ray.far = Y.platform + 0.5 + 1;
    return ray.intersectObjects(ballast, false);
  };
  const wells = FLIGHTS.filter(f => f.y0 === Y.b1 || f.y1 === Y.b1);
  expect(wells.length).toBe(10);
  for (const f of wells) {
    const u = ISLANDS[f.island]!.u, mid = u + (WELL[0] + WELL[1]) / 2;
    for (const t of [0.15, 0.4, 0.65, 0.85]) {
      const w = f.w0 + (f.w1 - f.w0) * t;
      expect(hitsAt(mid, w).map(h => +h.point.y.toFixed(3)), `well ${f.island} w=${w}`).toEqual([]);
      for (const side of [-1, 1]) {
        const hits = hitsAt(u + side * TRACK, w);
        expect(hits.length, `track ${side} of island ${f.island} w=${w}`).toBeGreaterThan(0);
        expect(hits[0]!.point.y).toBeCloseTo(-0.24, 2);
      }
    }
  }
});
