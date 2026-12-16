// Exit 18 street cut (2026-12-16 JST): the context opens the surveyed closure with its mouth ring, and keeps #1592's 3 m
// pad round the graph flight only below the street slab (TP 32.77) and behind the mouth's end wall. The street surface,
// the frontage in front of the mouth and everything over the slab stay as shipped.
import fs from "node:fs";
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { GLTFLoader, type GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import { glbPrimitivePlugin } from "@gteki/scene-api";
import type { StationBundle } from "@gteki/schema";
import { CONTEXT_GLB, createContextMaterial, cutContextStairOpenings, dressContext } from "./context.ts";
import { fromLocal, toLocal, X18_FRAME, X18_MOUTH } from "./exit18_mouth.ts";

const GTEKI = new URL("../gteki/", import.meta.url).pathname;
const read = (name: string) => JSON.parse(fs.readFileSync(GTEKI + name, "utf8"));
const bundle = { ...read("station.json"), ...read("graph.json") } as StationBundle;
const withoutX18 = { ...bundle, edges: bundle.edges.map(e => e.id === "w_n__x18" ? { ...e, closed: true } : e) };
const { length: L, width: Wd } = X18_FRAME, { top, wall: t, lowerCeiling, b1Floor } = X18_MOUTH;
const R = ([x, y, z]: readonly number[]) => new THREE.Vector3(x!, z!, -y!);
const E = 1e-3, BIG = 1e4;

async function cut(uri: string, b: StationBundle): Promise<THREE.Object3D> {
  const buf = fs.readFileSync(GTEKI + uri);
  const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer;
  const { scene } = await new Promise<GLTF>((res, rej) => new GLTFLoader().register(glbPrimitivePlugin).parse(ab, "", res, rej));
  dressContext(scene, createContextMaterial(THREE));
  await cutContextStairOpenings(THREE, scene, b);
  scene.updateMatrixWorld(true);
  return scene;
}

type P = [number, number, number]; // closure frame: u from the mouth, w across, TP
type Tri = { key: string; mesh: string; p: P[] };
/** Context triangles that reach the 12 m window round the closure, keyed by their rounded world corners. */
function triangles(scene: THREE.Object3D): Tri[] {
  const out: Tri[] = [], v = new THREE.Vector3();
  scene.traverse(o => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const pos = mesh.geometry.getAttribute("position"), index = mesh.geometry.getIndex(), n = index ? index.count : pos.count;
    for (let i = 0; i < n; i += 3) {
      const r = [0, 1, 2].map(k => v.fromBufferAttribute(pos, index ? index.getX(i + k) : i + k).applyMatrix4(mesh.matrixWorld).toArray());
      const tri = { key: `${mesh.name}|${r.map(q => q.map(c => c.toFixed(3)).join(",")).sort().join("|")}`, mesh: mesh.name, p: r.map(([x, y, z]) => toLocal([x!, -z!, y!])) };
      if (hi(tri, 0) >= -12 && lo(tri, 0) <= L + 12 && hi(tri, 1) >= -12 && lo(tri, 1) <= Wd + 12) out.push(tri);
    }
  });
  return out;
}
const lo = (tri: Tri, k: 0 | 1 | 2) => Math.min(...tri.p.map(q => q[k]));
const hi = (tri: Tri, k: 0 | 1 | 2) => Math.max(...tri.p.map(q => q[k]));
const outsideRing = (tri: Tri) => hi(tri, 0) < -t - E || lo(tri, 0) > L + t + E || hi(tri, 1) < -t - E || lo(tri, 1) > Wd + t + E;

/** Area of a triangle inside an axis box of the closure frame (Sutherland-Hodgman, then Newell). */
function areaIn(tri: P[], [min, max]: [P, P]): number {
  let poly = tri;
  for (const k of [0, 1, 2] as const) for (const [b, s] of [[min[k], 1], [max[k], -1]] as const) {
    const next: P[] = [];
    poly.forEach((q, i) => {
      const r = poly[(i + 1) % poly.length]!, dq = (q[k] - b) * s, dr = (r[k] - b) * s;
      if (dq >= 0) next.push(q);
      if (dq * dr < 0) next.push(q.map((c, j) => c + (r[j]! - c) * dq / (dq - dr)) as P);
    });
    if ((poly = next).length < 3) return 0;
  }
  const n: P = [0, 0, 0];
  poly.forEach((q, i) => {
    const r = poly[(i + 1) % poly.length]!;
    n[0] += (q[1] - r[1]) * (q[2] + r[2]); n[1] += (q[2] - r[2]) * (q[0] + r[0]); n[2] += (q[0] - r[0]) * (q[1] + r[1]);
  });
  return Math.hypot(...n) / 2;
}
// Where the x18 cut must change nothing (12 m window): over the slab outside the opened closure and ring, and in front of
// the mouth's end wall at every height (frontage, kerbs, roads). Each box keeps 1 mm off the cut's own faces.
const ZONES: Record<string, (p: P[]) => number> = {
  overSlab: p => areaIn(p, [[-12, -12, lowerCeiling + E], [L + 12, Wd + 12, BIG]])
    - areaIn(p, [[-t - E, -t - E, lowerCeiling + E], [L + t + E, Wd + t + E, top + 0.05 + E]]),
  frontOfMouth: p => areaIn(p, [[-12, -12, -BIG], [-t - E, Wd + 12, BIG]]),
};
const areas = (list: Tri[]) => {
  const out: Record<string, number> = {};
  for (const tri of list) for (const [zone, f] of Object.entries(ZONES)) out[`${zone} ${tri.mesh}`] = (out[`${zone} ${tri.mesh}`] ?? 0) + f(tri.p);
  return out;
};

describe("Exit 18 street cut", () => {
  for (const [tier, uri] of Object.entries(CONTEXT_GLB)) {
    it(`${tier}: keeps the street, frontage and everything over the slab, and clears the closure and the buried flights`, async () => {
      const [before, after] = await Promise.all([cut(uri, withoutX18), cut(uri, bundle)]);
      const ref = triangles(before), got = triangles(after), gotKeys = new Set(got.map(tri => tri.key));
      // Roads: every road triangle outside the ring and over the slab is untouched (same corners). None reaches below
      // 32.77 inside the pad or the ring, so the cut never splits them. Five lie 4.36-9.66 m in front of the mouth.
      const roads = ref.filter(tri => tri.mesh.startsWith("ctx_road_") && outsideRing(tri) && lo(tri, 2) > lowerCeiling + E);
      const within10 = (tri: Tri) => hi(tri, 0) > -t - 10 && lo(tri, 0) < L + t + 10 && hi(tri, 1) > -t - 10 && lo(tri, 1) < Wd + t + 10;
      expect(roads.filter(tri => within10(tri) && lo(tri, 2) <= top).length, "street round the mouth").toBeGreaterThanOrEqual(5);
      expect(roads.filter(tri => !gotKeys.has(tri.key)).map(tri => tri.key)).toEqual([]);
      // Everything else by area: the cut splits a triangle along a box face's plane even where the triangle passes the
      // box, and re-emits the pieces as a fan, so a kept surface can come back with new corners. The cut only removes,
      // so equal area per mesh and zone means nothing was lost (to 0.01 m², the float32 rounding of split corners).
      const a = areas(ref), b = areas(got);
      const keys = [...new Set([...Object.keys(a), ...Object.keys(b)])].sort();
      expect(keys.filter(k => Math.abs((a[k] ?? 0) - (b[k] ?? 0)) > 0.01).map(k => `${k}: ${(a[k] ?? 0).toFixed(3)} -> ${(b[k] ?? 0).toFixed(3)} sq m`)).toEqual([]);
      expect(a["overSlab ctx_road_t00_01"], "street area").toBeGreaterThan(40);
      expect(a["frontOfMouth ctx_bldg_t00_01"], "frontage area").toBeGreaterThan(100);

      const ray = new THREE.Raycaster(), down = new THREE.Vector3(0, -1, 0), hits: string[] = [];
      const probe = (origin: THREE.Vector3, far: number, label: string) => {
        ray.set(origin, down); ray.far = far;
        for (const hit of ray.intersectObject(after)) hits.push(`${label}: ${hit.object.name} @${hit.point.y.toFixed(2)}`);
      };
      // The open stair top: nothing from 2.5 m over the closure down to the B1 floor (no lid, roof, wall or road in it).
      for (let u = 0.05; u < L; u += 0.4) for (let w = 0.05; w < Wd; w += 0.4) probe(R(fromLocal(u, w, top + 2.5)), top + 2.5 - b1Floor, `open ${u.toFixed(2)},${w.toFixed(2)}`);
      // The buried flights: nothing between the slab's underside and the B1 floor at the graph's own points...
      const flight = bundle.edges.find(e => e.id === "w_n__x18")!.geometry!.filter(p => p.z! > b1Floor + 1e-3 || p.x === -98);
      for (const p of flight) probe(new THREE.Vector3(p.x, lowerCeiling - 0.01, -p.y), lowerCeiling - 0.01 - b1Floor, `buried ${p.x},${p.y}`);
      expect(flight.length).toBeGreaterThan(8);
      // ...nor on a 0.5 m grid (offset from the graph's points) within 2.9 m of the flight behind the mouth's end wall, which
      // the 3 m pad covers: left of the top flight and behind the head wall, where the surveyed lower flights run. A
      // pad-less cut leaves the 31.3 m building base in there, and wedges of it at every turn outside the ring.
      const line = flight.map(p => toLocal([p.x, p.y, p.z!]));
      const dist = (u: number, w: number) => Math.min(...line.slice(1).map((q, i) => {
        const p = line[i]!, du = q[0] - p[0], dw = q[1] - p[1];
        const s = Math.max(0, Math.min(1, ((u - p[0]) * du + (w - p[1]) * dw) / (du * du + dw * dw || 1)));
        return Math.hypot(u - p[0] - s * du, w - p[1] - s * dw);
      }));
      const grid: [number, number][] = [];
      for (let u = -t + 0.07; u < L + 6; u += 0.5) for (let w = -4.13; w < Wd + 3; w += 0.5) if (dist(u, w) <= 2.9) grid.push([u, w]);
      for (const [u, w] of grid) probe(R(fromLocal(u, w, lowerCeiling - 0.01)), lowerCeiling - 0.02 - b1Floor, `under slab ${u.toFixed(2)},${w.toFixed(2)}`);
      expect(grid.filter(([u]) => u > L + t).length, "behind the head wall").toBeGreaterThanOrEqual(10);
      expect(grid.filter(([, w]) => w < -t).length, "left of the top flight").toBeGreaterThanOrEqual(10);
      expect(hits).toEqual([]);
    }, 120_000);
  }
});
