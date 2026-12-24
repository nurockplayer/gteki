// Exit 25 (2026-12-17 JST). The ubld closure is narrower than the old graph cut in some places
// and wider in others. Keep the actual stair hut intact, including the west wall by the inner rim.
import fs from "node:fs";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { expect, it } from "vitest";
import { glbPrimitivePlugin } from "@gteki/scene-api";
import type { StationBundle } from "@gteki/schema";
import { CONTEXT_GLB, cutContextStairOpenings } from "./context.ts";
import { X25_MOUTH } from "./exit25_mouth.ts";
import { ringDistance, ringSides } from "./exit32_mouth.ts";

const base = new URL("../gteki/", import.meta.url);
const read = (file: string) => JSON.parse(fs.readFileSync(new URL(file, base), "utf8"));
const bundle = { ...read("station.json"), ...read("graph.json") } as StationBundle;
const { edgeId, inner, outer, lowerCeiling, top } = X25_MOUTH;
const only25 = { ...bundle, edges: bundle.edges.filter(edge => edge.id === edgeId) };
type Plane = (p: THREE.Vector3) => number;
const sides = (ring: typeof inner | typeof outer): Plane[] => ringSides(ring).map(f => p => f(p.x, -p.z));
const inside = sides(inner), rim = sides(outer);
const slab: Plane[] = [p => p.y - lowerCeiling, p => top - p.y];
// Covers both the surveyed opening and the entire old graph strip (including the buried approach).
const windowPlanes: Plane[] = [p => p.x - 107, p => 117 - p.x, p => -p.z - 109, p => 126 + p.z, ...slab];

// Clip in world coordinates. Project to EN to measure exactly how much of each layer changed,
// independent of the road gradient, the order of triangle splits and the GLB's triangulation.
function area(triangle: THREE.Vector3[], planes: Plane[]): number {
  let poly = triangle;
  for (const h of planes) {
    const next: THREE.Vector3[] = [];
    poly.forEach((p, i) => {
      const q = poly[(i + 1) % poly.length]!, a = h(p), b = h(q);
      if (a >= 0) next.push(p);
      if (a * b < 0) next.push(p.clone().lerp(q, a / (a - b)));
    });
    if ((poly = next).length < 3) return 0;
  }
  return Math.abs(poly.reduce((sum, p, i) => {
    const q = poly[(i + 1) % poly.length]!;
    return sum + p.x * q.z - p.z * q.x;
  }, 0)) / 2;
}

function measure(mesh: THREE.Mesh) {
  const pos = mesh.geometry.getAttribute("position"), idx = mesh.geometry.index;
  const tri = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  const roof: string[] = [], walls: string[] = [];
  let opening = 0, band = 0, outside = 0;
  for (let i = 0; i < (idx?.count ?? pos.count); i += 3) {
    tri.forEach((p, k) => p.fromBufferAttribute(pos, idx ? idx.getX(i + k) : i + k).applyMatrix4(mesh.matrixWorld));
    if (windowPlanes.slice(0, 4).some(h => tri.every(p => h(p) < 0))) continue;
    // All four walls and both roof triangles of the shipped 3.24 × 8.93 m hut, in both LODs.
    if (tri.every(p => p.x > 109 && p.x < 115 && -p.z > 114 && -p.z < 124 && p.y < 35.3)
      && tri.some(p => p.y > 35.1)) {
      (tri.every(p => p.y > 35.1) ? roof : walls).push(JSON.stringify(tri.map(p => p.toArray())));
    }
    const hole = area(tri, [...inside, ...slab]), ring = area(tri, [...rim, ...slab]);
    opening += hole;
    band += ring - hole;
    outside += area(tri, windowPlanes) - ring;
  }
  return { opening, band, outside, walls: walls.sort(), roof: roof.sort() };
}

it("uses the inner PLATEAU closure, including the exit and the road witnessed over the west flight", () => {
  expect(only25.edges).toHaveLength(1);
  expect([lowerCeiling, top]).toEqual([31.618, 32.323]);
  const distance = ringDistance(inner);
  expect(distance(113.5, 122.5)).toBeCloseTo(0.208, 2);
  expect(distance(111.547, 120.896)).toBeGreaterThan(0.1);
  expect(distance(111.517, 123.385)).toBeLessThan(0);
});

for (const [tier, uri] of Object.entries(CONTEXT_GLB)) {
  it(`${tier}: removes the two lids only inside the surveyed opening and preserves the four walls and roof`, async () => {
    const bytes = fs.readFileSync(new URL(uri, base));
    const { scene } = await new GLTFLoader().register(glbPrimitivePlugin).parseAsync(
      bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), "");
    scene.updateMatrixWorld(true);
    const road = scene.getObjectByName("ctx_road_t01_01") as THREE.Mesh;
    const hut = scene.getObjectByName("ctx_bldg_t01_01") as THREE.Mesh;
    const street = measure(road), shell = measure(hut);
    expect(street.opening).toBeCloseTo(21.802, 2);
    expect(street.band).toBeCloseTo(2.075, 2);
    // The GLB west wall diverges from the surveyed edge by a few millimetres.
    expect(shell.opening).toBeGreaterThan(21.7);
    expect(shell.walls).toHaveLength(8);
    expect(shell.roof).toHaveLength(2);
    await cutContextStairOpenings(THREE, scene, only25);
    const kept = measure(hut);
    expect(kept.walls).toEqual(shell.walls);
    expect(kept.roof).toEqual(shell.roof);
    for (const [before, after] of [[street, measure(road)], [shell, kept]] as const) {
      // Float32 interpolation of cut vertices at E 110 m / N 120 m.
      expect(after.opening).toBeLessThan(1e-4);
      expect(Math.abs(after.band - before.band)).toBeLessThan(0.001);
      expect(Math.abs(after.outside - before.outside)).toBeLessThan(0.001);
    }
  }, 60_000);
}
