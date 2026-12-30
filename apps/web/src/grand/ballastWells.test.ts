// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import * as THREE from "three";
import polygonClipping from "polygon-clipping";
import { expect, it, vi } from "vitest";
import { CORRIDOR, FLIGHTS, GROUND, ISLANDS, S, TRACK, TRACKS, WELL, Y, inCorridor, seesB1 } from "./plan.ts";
import { inside } from "./nav.ts";
import { groundGeometry, groundHoles } from "./city.ts";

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

it("leaves no city ground in the corridor, wells or other openings, and keeps the street around them", () => {
  const geometry = groundGeometry();
  const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial());
  mesh.updateMatrixWorld(true);
  const pos = geometry.getAttribute("position"), index = geometry.index;
  const at = (i: number) => [pos.getX(index ? index.getX(i) : i), pos.getY(index ? index.getY(i) : i), pos.getZ(index ? index.getZ(i) : i)] as const;
  const count = index ? index.count : pos.count;
  const ray = new THREE.Raycaster(), down = new THREE.Vector3(0, -1, 0);
  const hitsAt = (x: number, z: number) => {
    ray.set(new THREE.Vector3(x, 1, z), down);
    ray.far = 2;
    return ray.intersectObject(mesh, false);
  };

  // Nothing below the stair wells.
  const wells = FLIGHTS.filter(f => f.y0 === Y.b1 || f.y1 === Y.b1);
  expect(wells.length).toBe(10);
  for (const f of wells) {
    const u = ISLANDS[f.island]!.u;
    for (const off of [0.4, 1.5, 3.6 - 0.4]) for (const t of [0.15, 0.4, 0.65, 0.85]) {
      const [x, z] = S.to(u + WELL[0] + off, f.w0 + (f.w1 - f.w0) * t);
      expect(hitsAt(x, z), `well ${f.island} off=${off} t=${t}`).toEqual([]);
    }
  }
  // Nor along the tracks inside the corridor.
  let onTracks = 0;
  for (const t of TRACKS) {
    const s = ISLANDS[t.island]!;
    for (let w = s.w0; w <= s.w1; w += 5) {
      const [x, z] = S.to(t.u, w);
      if (!inCorridor(x, z)) continue;
      onTracks++;
      expect(hitsAt(x, z), `track ${t.no} w=${w}`).toEqual([]);
    }
  }
  expect(onTracks).toBeGreaterThan(100);

  // The street is still there just outside each opening.
  const holes = groundHoles();
  expect(holes[0]).toEqual(CORRIDOR);
  for (const h of holes) {
    let tested = 0;
    for (let i = 0; i < h.length; i++) {
      const a = h[i]!, b = h[(i + 1) % h.length]!, len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (len < 0.2) continue;
      const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], n = [-(b[1] - a[1]) / len, (b[0] - a[0]) / len];
      for (const s of [-0.4, 0.4]) {
        const x = m[0]! + n[0]! * s, z = m[1]! + n[1]! * s;
        if (!inside(GROUND, x, z) || holes.some(q => inside(q, x, z))) continue;
        tested++;
        const hits = hitsAt(x, z);
        expect(hits.length, `street at ${x.toFixed(1)}, ${z.toFixed(1)}`).toBeGreaterThan(0);
        expect(hits[0]!.point.y).toBeCloseTo(0, 3);
      }
    }
    expect(tested, "street points around each opening").toBeGreaterThan(0);
  }

  // The covered area is the ground less the union of the openings.
  let covered = 0;
  for (let i = 0; i < count; i += 3) {
    const a = at(i), b = at(i + 1), c = at(i + 2);
    covered += Math.abs((b[0] - a[0]) * (c[2] - a[2]) - (c[0] - a[0]) * (b[2] - a[2])) / 2;
  }
  const shoelace = (r: readonly (readonly [number, number])[]) => Math.abs(r.reduce((acc, p, i) => { const q = r[(i + 1) % r.length]!; return acc + p[0] * q[1] - q[0] * p[1]; }, 0)) / 2;
  type Poly = [number, number][][];
  const poly = (r: readonly (readonly [number, number])[]): Poly => [r.map(p => [p[0], p[1]])];
  const cut = holes.map(poly), merged = polygonClipping.union(cut[0]!, ...cut.slice(1));
  const inGround = polygonClipping.intersection(merged, poly(GROUND));
  const holeArea = inGround.reduce((acc, p) => acc + shoelace(p[0]!) - p.slice(1).reduce((a, h) => a + shoelace(h), 0), 0);
  expect(Math.abs(covered - (shoelace(GROUND) - holeArea))).toBeLessThan(1);
});

it("shows B1 to a player beside a stair well, and hides it along the rest of the platform", () => {
  const at = (u: number, y: number, w: number) => { const [x, z] = S.to(u, w); return seesB1(x, y, z); };
  for (const f of FLIGHTS.filter(f => f.y0 === Y.b1 || f.y1 === Y.b1)) {
    const u = ISLANDS[f.island]!.u, top = f.y0 === Y.platform ? f.w0 : f.w1, away = Math.sign(top - (f.w0 + f.w1) / 2);
    for (const d of [0.3, 3, 8, 28]) expect(at(u - 1, Y.platform, top + away * d)).toBe(true);
    expect(at(u - 1, Y.b1, (f.w0 + f.w1) / 2)).toBe(true);
    expect(at(u, Y.platform, 60)).toBe(false);
  }
});
