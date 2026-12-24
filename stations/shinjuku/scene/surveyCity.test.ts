// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors

import * as THREE from "three";
import { expect, it, vi } from "vitest";
import surface from "../data/surface.json" with { type: "json" };
import extra from "../data/survey-city.json" with { type: "json" };
import section from "../data/plateau-section.json" with { type: "json" };
import manifest from "../gteki/station.json" with { type: "json" };
import type { SurfaceData } from "./surface-data.ts";
import { surveyCity } from "./surveyCity.ts";

// Exercise the original 529-part contract with a rejected extension or a repeated part.
async function withExtra(data: unknown) {
  vi.resetModules();
  vi.doMock("../data/survey-city.json", () => ({ default: data }));
  try {
    return (await import("./surveyCity.ts")).surveyCity()!;
  } finally {
    vi.doUnmock("../data/survey-city.json");
    vi.resetModules();
  }
}

it("uses the station and underground survey origin with source TP heights, never street zero", async () => {
  const { station } = manifest;
  const { lat, lon, h } = surface.origin;
  expect(station.origin).toMatchObject({ lat, lon, datum: "JGD2011" });
  expect(station.frame).toBe("ENU");
  expect(section.origin).toEqual([lat, lon, h]);
  expect(surface.buildings).toHaveLength(529);
  expect(surface.buildings.filter(b => b.heightSource === "measuredHeight")).toHaveLength(503);
  expect(surface.buildings.filter(b => b.heightSource === "lod1Solid")).toHaveLength(26);
  const g = await withExtra({ ...extra, origin: { ...extra.origin, lat: 35.7297 } });
  try {
    expect(g.userData).toMatchObject({ source: "https://www.geospatial.jp/ckan/dataset/plateau-13104-shinjuku-ku-2025",
      coverage: "partial", measurable: false });
    expect(g.index).toBeNull();
    expect(g.groups).toEqual([]);
    expect(Object.keys(g.attributes)).toEqual(["position"]);
    const p = g.getAttribute("position");
    expect(p.itemSize).toBe(3);
    expect(p.array).toBeInstanceOf(Float32Array);
    expect(p.array.every(Number.isFinite)).toBe(true);
    expect(g.boundingBox!.min.toArray()).toEqual([-365.4, 27.7, -595.1].map(Math.fround));
    expect(g.boundingBox!.max.toArray()).toEqual([346.6, 211.8, 474].map(Math.fround));
    expect(g.boundingSphere!.radius).toBeGreaterThan(0);
    expect(Number.isFinite(g.boundingSphere!.radius)).toBe(true);
  } finally {
    g.dispose();
  }
});

it("matches every outer and courtyard wall with outward winding and only upward roofs net of all eight openings", async () => {
  // Integer decimetres avoid magnifying GPU rounding errors in the independent area check.
  const expected: string[] = [], actual: string[] = [];
  const edge = (a: THREE.Vector3, b: THREE.Vector3, oppositeTP: number) =>
    [a.x, a.y, a.z, b.x, b.y, b.z, oppositeTP].join(",");
  const corner = ([east, north]: [number, number], tp: number) =>
    new THREE.Vector3(east, tp, -north).multiplyScalar(10).round();
  let holes = 0;
  for (const { rings, groundHeight: lo, height } of (surface as SurfaceData).buildings) {
    const hi = lo + height;
    holes += rings.length - 1;
    // PLATEAU base rings run clockwise on the outside and counterclockwise around holes.
    // Thus a wall's top horizontal edge follows the source and its lower one reverses it.
    for (const ring of rings) for (let i = 1; i < ring.length; i++) {
      const a = ring[i - 1]!, b = ring[i]!;
      expected.push(edge(corner(a, hi), corner(b, hi), Math.round(lo * 10)));
      expected.push(edge(corner(b, lo), corner(a, lo), Math.round(hi * 10)));
    }
  }
  expect(holes).toBe(8);
  expect(expected).toHaveLength(7528);

  const g = await withExtra({ ...extra, buildings: [surface.buildings[0]!] });
  try {
    const p = g.getAttribute("position");
    const point = (i: number) => new THREE.Vector3().fromBufferAttribute(p, i).multiplyScalar(10).round();
    let roofTwice = 0;
    for (let i = 0; i < p.count; i += 3) {
      const a = point(i), b = point(i + 1), c = point(i + 2);
      if (a.y === b.y && a.y === c.y) {
        const normal = b.sub(a).cross(c.sub(a));
        expect(normal.y).toBeGreaterThan(0);
        roofTwice += normal.y;
      } else if (a.y === b.y) actual.push(edge(a, b, c.y));
      else if (b.y === c.y) actual.push(edge(b, c, a.y));
      else if (c.y === a.y) actual.push(edge(c, a, b.y));
      else throw new Error("Unexpected sloped surface");
    }
    expect(actual.sort()).toEqual(expected.sort());
    // Sum of all 529 absolute exterior areas minus their internal rings from the source.
    expect(roofTwice / 200).toBe(216310.185);
  } finally {
    g.dispose();
  }
});

it("omits broken parts without sealing a bad interior ring or inventing a fallback height", async () => {
  const part = surface.buildings[0]!;
  const buildings = [
    { ...part, height: 0 }, { ...part, groundHeight: Number.NaN },
    { ...part, rings: [part.rings[0]!.slice(1)] },
    { ...part, rings: [...part.rings, [[0, 0], [1, 0], [2, 0], [0, 0]]] },
    { ...part, rings: [...part.rings, [[0, 0], [1, 0], [1, 1], [0, 0]]] }, // outside this part
  ];
  vi.resetModules();
  vi.doMock("../data/surface.json", () => ({ default: { ...surface, buildings } }));
  try {
    const bad = await import("./surveyCity.ts");
    expect(bad.surveyCity()).toBeNull();
  } finally {
    vi.doUnmock("../data/surface.json");
    vi.resetModules();
  }
});

it("appends the survey neighbourhood exactly once, with source TP walls beyond the original northern extent", async () => {
  expect(extra.version).toBe(1);
  expect(extra.origin).toEqual(surface.origin);
  const parts = extra.buildings as SurfaceData["buildings"];
  expect(parts).toHaveLength(682);
  expect(parts.reduce((holes, p) => holes + p.rings.length - 1, 0)).toBe(1);
  const ids = [...surface.buildings, ...parts].map(b => b.id);
  expect(new Set(ids).size).toBe(ids.length);

  const base = await withExtra({ ...extra, buildings: [] }), city = surveyCity()!;
  try {
    const p = city.getAttribute("position"), original = base.getAttribute("position");
    expect(original.array.every((value, i) => p.array[i] === value)).toBe(true);
    expect(p.array.every(Number.isFinite)).toBe(true);
    expect(city.userData).toMatchObject({ coverage: "partial", measurable: false });
    expect(Object.keys(city.attributes)).toEqual(["position"]);
    expect(city.index).toBeNull();
    // The published FloorSurface projection extends farther north than the E27 context.
    const north = Math.max(...section.floor.map(i => section.xyz[3 * i + 1]!)) / 1000;
    expect(north).toBeGreaterThan(-base.boundingBox!.min.z);
    expect(-city.boundingBox!.min.z).toBeGreaterThan(north);
    expect(city.boundingBox!.containsBox(base.boundingBox!)).toBe(true);

    // Each oriented edge contributes one lower triangle. Compare every footprint corner,
    // including courtyard corners, with its lower and upper TP in integer decimetres.
    const key = (...values: number[]) => values.map(v => Math.round(v * 10)).join(",");
    const walls = parts.flatMap(b => b.rings.flatMap(r => r.slice(1).map(([e, n]) =>
      key(e, -n, b.groundHeight, b.groundHeight + b.height))));
    const built: string[] = [];
    for (let i = original.count; i < p.count; i += 3) {
      const low = p.getY(i), high = p.getY(i + 2);
      if (low === p.getY(i + 1) && high > low) built.push(key(p.getX(i), p.getZ(i), low, high));
    }
    expect(built.sort()).toEqual(walls.sort());
  } finally {
    base.dispose();
    city.dispose();
  }
});

const labels = [
  ["bldg_a72cedc4-b63f-4a3a-8c00-80b3411912f8:0", "新宿駅（一部）", "Shinjuku Station (part)", 19.026, 466.466, 79.4],
  ["bldg_94211378-6710-4ea1-8533-d6f3bbb6b9f7:0", "新宿エルタワー", "Shinjuku L Tower", -176.490, 581.573, 129.1],
  ["bldg_c09928a2-a356-4c76-9f8f-4fb1fb97475c:0", "新宿区役所", "Shinjuku City Office", 365.227, 764.615, 61.6],
  ["bldg_5b878542-8872-4724-a49e-c5c3a3a2e698:0", "新宿三郵便局", "Shinjuku San Post Office", 404.588, 530.889, 49.8],
  ["bldg_079901fb-4c17-4429-a5f3-9777d0370871:0", "西武新宿駅", "Seibu-Shinjuku Station", 56.556, 1036.650, 43.0],
] as const;

it("centres only the five named parts on their own rendered roofs, once each", () => {
  const city = surveyCity()!;
  try {
    const points = city.userData.surveyLandmarks as { id: string; e: number; n: number; tp: number; ja: string; en: string }[];
    expect(points.map(p => p.id).sort()).toEqual(labels.map(row => row[0]).sort());
    const roofs = city.getAttribute("position"), tri = new THREE.Triangle();
    for (const [id, ja, en, e, n, tp] of labels) {
      const point = points.find(p => p.id === id)!;
      expect(point).toMatchObject({ id, ja, en, tp: Math.fround(tp) });
      // Independent shoelace centroids of the simplified base rings in E,N metres.
      expect(point.e).toBeCloseTo(e, 2);
      expect(point.n).toBeCloseTo(n, 2);
      const target = new THREE.Vector3(point.e, point.tp, -point.n);
      let onRoof = false;
      for (let i = 0; i < roofs.count; i += 3) {
        if (roofs.getY(i) !== target.y || roofs.getY(i + 1) !== target.y || roofs.getY(i + 2) !== target.y) continue;
        if (tri.setFromAttributeAndIndices(roofs, i, i + 1, i + 2).containsPoint(target)) { onRoof = true; break; }
      }
      expect(onRoof, id).toBe(true);
    }
  } finally {
    city.dispose();
  }
});

it("omits absent, unselected and repeated parts, a courtyard centre and an exterior centre", async () => {
  const station = surface.buildings.find(b => b.id === labels[0][0])!;
  const tower = extra.buildings.find(b => b.id === labels[1][0])!;
  const court = [[[0, 0], [0, 10], [10, 10], [10, 0], [0, 0]], [[2, 2], [8, 2], [8, 8], [2, 8], [2, 2]]];
  const arch = [[[0, 0], [0, 10], [10, 10], [10, 0], [9, 0], [9, 9], [1, 9], [1, 0], [0, 0]]];
  const city = await withExtra({ ...extra, buildings: [
    station, tower, tower, { ...tower, id: labels[4][0].replace(":0", ":1") },
    { ...tower, id: labels[2][0], rings: court }, { ...tower, id: labels[3][0], rings: arch },
  ] });
  try {
    expect(city.userData.surveyLandmarks).toEqual([
      expect.objectContaining({ id: station.id }), expect.objectContaining({ id: tower.id }),
    ]);
  } finally {
    city.dispose();
  }
});
