import { expect, it } from "vitest";
import * as THREE from "three";
import { ROUTE_RIBBON_WIDTH_OVERVIEW, ROUTE_RIBBON_WIDTH_WALK, clipFlatGeometry, ribbonGeometry, routeRunsOutsideSpans, routeSegmentProfile, steppedProfile } from "./geometry.ts";

it("preserves vertical endpoints and ignores ground far below a connector", () => {
  const start = new THREE.Vector3(0, 0, 0), end = new THREE.Vector3(0, 4, 0);
  expect(routeSegmentProfile(start, end, () => 0)).toEqual([start, end]);
  const slope = routeSegmentProfile(new THREE.Vector3(0, 3, 0), new THREE.Vector3(1, 4, 0), () => 0);
  expect(slope[0]!.y).toBe(3);
  expect(slope[slope.length - 1]!.y).toBe(4);
});

it("steps the ribbon over stair treads and leaves flat input unchanged", () => {
  const samples = Array.from({ length: 19 }, (_, i) => new THREE.Vector3(i * 0.05, Math.min(2, Math.floor((i * 0.05 + 1e-6) / 0.3)) * 0.18, 0));
  const profile = steppedProfile(samples);
  for (const p of profile) expect(Math.abs(p.y / 0.18 - Math.round(p.y / 0.18)) * 0.18).toBeLessThan(0.001);
  const positions = ribbonGeometry(profile, 0.4, 0.07).getAttribute("position");
  for (let i = 0; i < positions.count; i++) {
    const x = positions.getX(i), tread = Math.min(2, Math.floor((x + 1e-6) / 0.3)) * 0.18;
    expect(positions.getY(i)).toBeGreaterThanOrEqual(tread - 0.001);
  }
  const flat = [new THREE.Vector3(0, 0, 0), new THREE.Vector3(1, 0, 0)];
  expect(steppedProfile(flat)).toEqual(flat);
});

it("clips the flat segment of a cross-level ribbon and keeps the rise", () => {
  const points = [new THREE.Vector3(1, 0, 5), new THREE.Vector3(9, 0, 5), new THREE.Vector3(9, 4, 6)];
  const ring = [{ x: 3, z: 3 }, { x: 7, z: 3 }, { x: 7, z: 7 }, { x: 3, z: 7 }];
  const geometry = clipFlatGeometry(ribbonGeometry(points, 0.5), [{ level: "concourse", y: 0, triangles: [ring] }], ["concourse", "upper"], [0, 4]);
  const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  const hits = (x: number, z: number) => new THREE.Raycaster(new THREE.Vector3(x, 10, z), new THREE.Vector3(0, -1, 0)).intersectObject(mesh).length;
  expect(hits(5, 5)).toBe(0);
  expect(hits(2, 5)).toBeGreaterThan(0);
  expect(hits(9, 5.7)).toBeGreaterThan(0);
});

it("keeps the capped ribbon miter finite at a near reversal", () => {
  const geometry = ribbonGeometry([
    new THREE.Vector3(-63.815000000000005, -7.8, -182.410625),
    new THREE.Vector3(-64.26, -7.8, -182.25),
    new THREE.Vector3(-63.78969960905145, -7.8, -182.4197573040362),
  ], 0.12, 0.15);
  const positions = geometry.getAttribute("position");
  expect(positions.count).toBe(6);
  expect(positions.array.every(Number.isFinite)).toBe(true);
  geometry.computeBoundingSphere();
  expect(Number.isFinite(geometry.boundingSphere!.radius)).toBe(true);
  const left = new THREE.Vector3().fromBufferAttribute(positions, 2);
  const right = new THREE.Vector3().fromBufferAttribute(positions, 3);
  expect(Math.abs(left.distanceTo(right) - 0.24)).toBeLessThanOrEqual(0.0001);
});

it("draws the walking ribbon 0.40 m wide and the overview ribbon 1.1 m wide", () => {
  const points = [new THREE.Vector3(0, 0, 0), new THREE.Vector3(10, 0, 0)];
  const width = (w: number) => {
    const g = ribbonGeometry(points, w);
    g.computeBoundingBox();
    return g.boundingBox!.max.z - g.boundingBox!.min.z;
  };
  expect(width(ROUTE_RIBBON_WIDTH_WALK)).toBeCloseTo(0.4, 6);
  expect(width(ROUTE_RIBBON_WIDTH_OVERVIEW)).toBeCloseTo(1.1, 6);
});

 it("omits escalator spans at both ends with half-metre margins", () => {
  const points = [0, 2, 5, 8, 10].map((x) => new THREE.Vector3(x, 0, 0));
  const runs = routeRunsOutsideSpans(points, [{ fromS: 0, toS: 2 }, { fromS: 8, toS: 10 }]);
  expect(runs.map((run) => run.map((p) => p.x))).toEqual([[2.5, 5, 7.5]]);
  const positions = ribbonGeometry(runs[0]!, 0.4).getAttribute("position");
  for (let i = 0; i < positions.count; i++) {
    expect(positions.getX(i)).toBeGreaterThanOrEqual(2.5);
    expect(positions.getX(i)).toBeLessThanOrEqual(7.5);
  }
});

it("keeps a route with no escalator as one run across its corners", () => {
  const points = [[0, 0], [1.3, 2.7], [4.9, 8.1], [8.4, 3.6], [11.8, 9.1]].map(([x, z]) => new THREE.Vector3(x, 0, z));
  const runs = routeRunsOutsideSpans(points, []);
  expect(runs).toHaveLength(1);
  expect(runs[0]).toEqual(points);
});
