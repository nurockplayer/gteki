// Exit 32 street cut (2026-12-17 JST). The context opens the surveyed ubld closure and its ring (exit32_mouth.ts):
// - every surface from the flight's foot to 5 cm over the closure;
// - from there to the headroom at TP 34.90, only the vertical building faces.
// The graph rects that bury the flight cut only under the slab (TP 31.755). The street outside the ring, the walls
// beside it and the roof over it stay as shipped. All checks run in ENU: x east, y north, z = TP.
import fs from "node:fs";
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { GLTFLoader, type GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import { glbPrimitivePlugin } from "@gteki/scene-api";
import type { StationBundle } from "@gteki/schema";
import { stairwellWells } from "../../../apps/web/src/explorer/stairwellCut.ts";
import { CONTEXT_GLB, createContextMaterial, cutContextStairOpenings, dressContext } from "./context.ts";
import { ringDistance, ringSides, X32_MOUTH } from "./exit32_mouth.ts";

const GTEKI = new URL("../gteki/", import.meta.url).pathname;
const read = (name: string) => JSON.parse(fs.readFileSync(GTEKI + name, "utf8"));
const bundle = { ...read("station.json"), ...read("graph.json") } as StationBundle;
const { edgeId, top, lowerCeiling, lid: LID, headroom, roof, inner, outer } = X32_MOUTH;
const withoutX32 = { ...bundle, edges: bundle.edges.map(e => e.id === edgeId ? { ...e, closed: true } : e) };
const well = stairwellWells(bundle, e => e.id === edgeId)[0]!;
const lid = top + LID, dOuter = ringDistance(outer), dInner = ringDistance(inner), sides = ringSides(outer);
const E = 1e-3, BIG = 1e4;
type P = [number, number, number];
const R = ([x, y, z]: readonly number[]) => new THREE.Vector3(x!, z!, -y!);

async function cut(uri: string, b: StationBundle): Promise<THREE.Object3D> {
  const buf = fs.readFileSync(GTEKI + uri);
  const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer;
  const { scene } = await new Promise<GLTF>((res, rej) => new GLTFLoader().register(glbPrimitivePlugin).parse(ab, "", res, rej));
  dressContext(scene, createContextMaterial(THREE));
  await cutContextStairOpenings(THREE, scene, b);
  scene.updateMatrixWorld(true);
  return scene;
}

/** Context triangles reaching the window round the opening and the whole graph flight (ENU), keyed by rounded corners. */
const WIN: [P, P] = [[144, 96, -BIG], [174, 128, BIG]];
type Tri = { key: string; mesh: string; p: P[] };
function triangles(scene: THREE.Object3D): Tri[] {
  const out: Tri[] = [], v = new THREE.Vector3();
  scene.traverse(o => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const pos = mesh.geometry.getAttribute("position"), index = mesh.geometry.getIndex(), n = index ? index.count : pos.count;
    for (let i = 0; i < n; i += 3) {
      const r = [0, 1, 2].map(k => v.fromBufferAttribute(pos, index ? index.getX(i + k) : i + k).applyMatrix4(mesh.matrixWorld).toArray());
      const p = r.map(([x, y, z]) => [x!, -z!, y!] as P);
      if ([0, 1].some(k => Math.max(...p.map(q => q[k]!)) < WIN[0][k]! || Math.min(...p.map(q => q[k]!)) > WIN[1][k]!)) continue;
      out.push({ key: `${mesh.name}|${r.map(q => q.map(c => c.toFixed(3)).join(",")).sort().join("|")}`, mesh: mesh.name, p });
    }
  });
  return out;
}

/** Half-spaces (>= 0 inside): an axis box, and the outer-ring prism between two heights, grown outwards by `grow`. */
type H = (p: P) => number;
const box = ([min, max]: [P, P]): H[] => [0, 1, 2].flatMap(k => [(p: P) => p[k]! - min[k]!, (p: P) => max[k]! - p[k]!]);
const ring = (z0: number, z1: number, grow: number): H[] => [...sides.map(f => (p: P) => f(p[0], p[1]) + grow), p => p[2] - z0, p => z1 - p[2]];
/** Area of a triangle inside a convex set of half-spaces (Sutherland-Hodgman, then Newell). */
function areaIn(tri: P[], hs: H[]): number {
  let poly = tri;
  for (const h of hs) {
    const next: P[] = [];
    poly.forEach((q, i) => {
      const r = poly[(i + 1) % poly.length]!, dq = h(q), dr = h(r);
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
/** A building face steeper than 60°: the only kind the cut removes between the lid and the headroom. */
const wall = ({ mesh, p: [a, b, c] }: Tri) => {
  const u = [b![0] - a![0], b![1] - a![1], b![2] - a![2]], w = [c![0] - a![0], c![1] - a![1], c![2] - a![2]];
  const n = [u[1]! * w[2]! - u[2]! * w[1]!, u[2]! * w[0]! - u[0]! * w[2]!, u[0]! * w[1]! - u[1]! * w[0]!];
  return /^ctx_bldg_/.test(mesh) && Math.abs(n[2]!) < 0.5 * Math.hypot(...n);
};
// Must not change. Each zone stays 1 mm clear of the cut's own faces.
const ZONES: Record<string, (t: Tri) => number> = {
  // Over the slab's underside, outside the ring: street, kerbs, frontage, and the graph strip west and south of the ring.
  street: t => areaIn(t.p, [...box(WIN), p => p[2] - lowerCeiling - E]) - areaIn(t.p, ring(lowerCeiling + E, BIG, E)),
  // Over the headroom inside the ring: the roof and the fascia under it.
  overHeadroom: t => areaIn(t.p, ring(headroom + E, BIG, E)),
  // Between the lid and the headroom inside the ring: everything but building walls.
  ringNotWall: t => wall(t) ? 0 : areaIn(t.p, ring(lid + E, headroom - E, E)),
};
// Must be removed: the lid (anything in the ring up to 5 cm over the closure) and the walls in the ring up to the headroom.
const LID_ZONE = (t: Tri) => areaIn(t.p, ring(well.lowerY + E, lid - E, -E));
const WALL_ZONE = (t: Tri) => wall(t) ? areaIn(t.p, ring(lid + E, headroom - E, -E)) : 0;
const sum = (list: Tri[], f: (t: Tri) => number) => list.reduce((s, t) => s + f(t), 0);
const areas = (list: Tri[]) => {
  const out: Record<string, number> = {};
  for (const t of list) for (const [zone, f] of Object.entries(ZONES)) out[`${zone} ${t.mesh}`] = (out[`${zone} ${t.mesh}`] ?? 0) + f(t);
  return out;
};

/** The window's triangles as one double-sided mesh, so each ray tests a few thousand triangles, not the district. */
function caster(list: Tri[]) {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(list.flatMap(t => t.p.flatMap(([x, y, z]) => [x, z, -y])), 3));
  const mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })), ray = new THREE.Raycaster();
  mesh.updateMatrixWorld(true);
  return (from: P, dir: P, far: number) => {
    ray.set(R(from), R(dir).normalize()); ray.far = far;
    const hit = ray.intersectObject(mesh)[0];
    return hit ? `${list[hit.faceIndex!]!.mesh} @${hit.point.y.toFixed(3)} d${hit.distance.toFixed(3)}` : null;
  };
}
const DOWN: P = [0, 0, -1];

// Plan samples. The opening on a 0.25 m grid. The ring band on its mid-line every 0.1 m (each outer corner paired with
// its nearest inner corner). The graph rects on a 0.25 m grid, 2 cm in from their sides.
const grid: [number, number][] = [];
for (let x = 156.4; x < 161.1; x += 0.25) for (let y = 107.7; y < 116.4; y += 0.25) if (dOuter(x, y) >= 0.02) grid.push([x, y]);
const mid = outer.map(o => {
  const i = inner.reduce((a, b) => Math.hypot(b[0] - o[0], b[1] - o[1]) < Math.hypot(a[0] - o[0], a[1] - o[1]) ? b : a);
  return [(o[0] + i[0]) / 2, (o[1] + i[1]) / 2] as const;
});
const band = mid.flatMap((a, k) => {
  const b = mid[(k + 1) % mid.length]!, n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.1);
  return Array.from({ length: n }, (_, i) => [a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n] as [number, number]);
});
const rectPoints = well.rects.flatMap(r => {
  const out: [number, number][] = [];
  for (let s = -r.halfLength + 0.02; s <= r.halfLength - 0.02; s += 0.25) for (let t = -r.halfWidth + 0.02; t <= r.halfWidth - 0.02; t += 0.25) {
    out.push([r.center.x + r.along.x * s + r.across.x * t, -(r.center.z + r.along.z * s + r.across.z * t)]);
  }
  return out;
});
// Eye points inside the opening: its centre, the x32 node, the f140/f147 follow-camera positions from the arrival log
// (isp32 audit), and the four inner corners pulled 0.8 m towards the centre.
const centre = [inner.reduce((s, p) => s + p[0], 0) / 4, inner.reduce((s, p) => s + p[1], 0) / 4] as const;
const eyes: [number, number, number | null][] = [[centre[0], centre[1], null], [157, 115.5, null], [157.99, 111.48, 33.1], [158.95, 114.06, 33.56],
  ...inner.map(([x, y]) => { const d = Math.hypot(centre[0] - x, centre[1] - y); return [x + (centre[0] - x) * 0.8 / d, y + (centre[1] - y) * 0.8 / d, null] as [number, number, null]; })];

describe("Exit 32 street cut", () => {
  it("survey: the ring encloses the inner opening, the exit node and every sample", () => {
    expect(Math.hypot(inner[1]![0] - inner[0]![0], inner[1]![1] - inner[0]![1])).toBeCloseTo(3.055, 3);
    expect(Math.hypot(inner[2]![0] - inner[1]![0], inner[2]![1] - inner[1]![1])).toBeCloseTo(7.737, 3);
    for (const [x, y] of inner) expect(dOuter(x, y)).toBeGreaterThan(0.1);
    expect(dInner(157, 115.5)).toBeCloseTo(0.19, 2);
    expect(well.lowerY).toBeLessThan(lowerCeiling);
    expect(grid.length).toBeGreaterThanOrEqual(300);
    expect(band.length).toBeGreaterThanOrEqual(200);
    expect(band.filter(([x, y]) => !(dOuter(x, y) > 0.04 && dInner(x, y) < -0.04))).toEqual([]);
    expect(eyes.filter(([x, y]) => dOuter(x, y) < 0.25)).toEqual([]);
    expect(rectPoints.filter(([x, y]) => dOuter(x, y) < -0.05).length, "graph strip outside the ring").toBeGreaterThanOrEqual(150);
  });

  for (const [tier, uri] of Object.entries(CONTEXT_GLB)) {
    it(`${tier}: opens the ring to the headroom, keeps the street, walls outside and roof, and clears the buried flight`, async () => {
      const [before, after] = await Promise.all([cut(uri, withoutX32), cut(uri, bundle)]);
      const ref = triangles(before), got = triangles(after), gotKeys = new Set(got.map(t => t.key));

      // Removed: the street lid over the ring (10.9 m² in the isp32 probe) and the block's walls standing in it (47 m²).
      expect(sum(ref, LID_ZONE), "lid before").toBeGreaterThan(5);
      expect(sum(ref, WALL_ZONE), "walls in the ring before").toBeGreaterThan(5);
      expect(sum(got, LID_ZONE) + sum(got, WALL_ZONE), "lid and walls after").toBeLessThan(1e-3);

      // Kept: road triangles over the slab that lie wholly beyond one side of the ring come back with the same corners.
      const apart = (t: Tri) => sides.some(f => t.p.every(q => f(q[0], q[1]) < -E));
      const roads = ref.filter(t => t.mesh.startsWith("ctx_road_") && apart(t) && Math.min(...t.p.map(q => q[2])) > lowerCeiling + E);
      expect(roads.length).toBeGreaterThan(5);
      expect(roads.filter(t => !gotKeys.has(t.key)).map(t => t.key)).toEqual([]);
      // Kept, by area per mesh and zone (the cut can re-fan a kept surface; to 0.01 m², float32 rounding of split corners).
      const a = areas(ref), b = areas(got);
      const keys = [...new Set([...Object.keys(a), ...Object.keys(b)])].sort();
      expect(keys.filter(k => Math.abs((a[k] ?? 0) - (b[k] ?? 0)) > 0.01).map(k => `${k}: ${(a[k] ?? 0).toFixed(3)} -> ${(b[k] ?? 0).toFixed(3)} sq m`)).toEqual([]);
      expect(Object.entries(a).filter(([k]) => k.startsWith("street ctx_road_")).reduce((s, [, v]) => s + v, 0), "street area").toBeGreaterThan(40);

      const was = caster(ref), now = caster(got), hits: string[] = [];
      const none = (label: string, hit: string | null) => { if (hit) hits.push(`${label}: ${hit}`); };
      // No lid and no ledge: straight down from just under the headroom to the flight's foot, over the opening and the ring.
      for (const [x, y] of [...grid, ...band]) none(`down ${x.toFixed(2)},${y.toFixed(2)}`, now([x, y, headroom - 0.01], DOWN, headroom - 0.01 - well.lowerY));
      // No wall: level rays from each eye, every 4°, at six heights, up to where the ray leaves the outer ring (less 5 mm).
      for (const [ex, ey, ez] of eyes) for (const z of ez === null ? [lid + 0.05, 33, 33.5, 34, 34.5, headroom - 0.05] : [ez]) {
        for (let k = 0; k < 90; k++) {
          const d: P = [Math.cos(k * Math.PI / 45), Math.sin(k * Math.PI / 45), 0];
          const exit = Math.min(...sides.map(f => {
            const rate = f(ex + d[0], ey + d[1]) - f(ex, ey);
            return rate < 0 ? f(ex, ey) / -rate : Infinity;
          }));
          none(`level ${ex.toFixed(2)},${ey.toFixed(2)},${z.toFixed(2)} ${k * 4} deg`, now([ex, ey, z], d, exit - 0.005));
        }
      }
      // The buried flight: nothing under the slab inside the graph rects, down to the flight's foot.
      for (const [x, y] of rectPoints) none(`under slab ${x.toFixed(2)},${y.toFixed(2)}`, now([x, y, lowerCeiling - 0.01], DOWN, lowerCeiling - 0.02 - well.lowerY));
      expect(hits).toEqual([]);

      // The graph strip outside the ring keeps its street: the first surface under 1 m over the closure, down to the
      // slab's underside, is the one the context had without any x32 cut. Most of it is road.
      const strip = rectPoints.filter(([x, y]) => dOuter(x, y) < -0.05);
      const top1 = (c: typeof was, [x, y]: [number, number]) => c([x, y, top + 1], DOWN, top + 1 - lowerCeiling - 0.01);
      expect(strip.filter(q => top1(was, q) !== top1(now, q)).map(q => `${q} ${top1(was, q)} -> ${top1(now, q)}`)).toEqual([]);
      expect(strip.filter(q => top1(now, q)?.startsWith("ctx_road_")).length, "road over the graph strip").toBeGreaterThanOrEqual(10);
      // The roof: from 1.5 m over it down to the headroom, the first surface is the one the context had before.
      const roofHit = (c: typeof was, [x, y]: [number, number]) => c([x, y, roof + 1.5], DOWN, roof + 1.5 - headroom);
      const opening = grid.filter(([x, y]) => dInner(x, y) >= 0.02);
      expect(opening.filter(q => roofHit(was, q) !== roofHit(now, q))).toEqual([]);
      expect(opening.filter(q => roofHit(now, q)?.startsWith("ctx_bldg_")).length, "roof over the opening").toBeGreaterThan(0);
    }, 180_000);
  }
});
