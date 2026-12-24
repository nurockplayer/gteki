// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors

import * as THREE from "three";
import surface from "../data/surface.json" with { type: "json" };
import extra from "../data/survey-city.json" with { type: "json" };
import type { SurfaceBuilding, SurfaceData } from "./surface-data.ts";
import { surveyCityNames } from "./surveyCityNames.ts";

interface Landmark { id: string; e: number; n: number; tp: number; ja: string; en: string }

// Area-weight the actual roof triangles, including the effects of courtyards and
// float32 rounding. A centre outside this part or inside a hole gets no label.
function labelRoof(id: string, vertices: number[], start: number, area: number, labels: Landmark[]) {
  const source = surveyCityNames.get(id);
  if (!source) return;
  const tri = new THREE.Triangle(), centre = new THREE.Vector3(), midpoint = new THREE.Vector3();
  const read = (i: number) => {
    tri.a.fromArray(vertices, i);
    tri.b.fromArray(vertices, i + 3);
    tri.c.fromArray(vertices, i + 6);
  };
  for (let i = start; i < vertices.length; i += 9) {
    read(i);
    centre.addScaledVector(tri.getMidpoint(midpoint), tri.getArea());
  }
  centre.divideScalar(area);
  centre.y = vertices[start + 1]!;
  for (let i = start; i < vertices.length; i += 9) {
    read(i);
    if (!tri.containsPoint(centre)) continue;
    labels.push({ id, e: centre.x, n: -centre.z, tp: centre.y, ja: source.ja ?? source.name, en: source.en });
    return;
  }
}

// MLIT Project PLATEAU, Shinjuku FY2025, EPSG:6697. tools/import-surface.ts keeps only
// LOD1 bases near E27 exits (300 m bounding-box test). tools/import-survey-city.ts
// adds parts within 130 m of the projected ubld floors, using the same four tiles.
// The common JGD2011 origin is horizontal only. Y is orthometric TP here, never the
// symbolic street at zero. These flat-roof masses are partial context, not for measurement.
function appendBuilding(out: number[], building: SurfaceBuilding, labels: Landmark[]): void {
  if (!building || !Array.isArray(building.rings)) return;
  const { groundHeight, height, rings } = building;
  const low = Math.fround(groundHeight), high = Math.fround(groundHeight + height);
  if (![groundHeight, height, low, high].every(Number.isFinite) || high <= low || !rings.length) return;

  // Work in the same precision as the GPU. The solid stays on the left of every
  // oriented edge in (east, north), including the opposite winding around a court.
  const outlines: THREE.Vector2[][] = [];
  let area = 0;
  for (const ring of rings) {
    if (!Array.isArray(ring) || ring.length < 4 ||
      ring.some(p => !Array.isArray(p) || p.length !== 2 || !p.every(Number.isFinite))) return;
    const points = ring.map(([e, n]) => new THREE.Vector2(Math.fround(e), Math.fround(n)));
    if (!points.pop()!.equals(points[0]!)) return;
    if (points.some((p, i) => p.equals(points[(i + 1) % points.length]!))) return;
    const signed = THREE.ShapeUtils.area(points);
    if (!Number.isFinite(signed) || signed === 0) return;
    const outer = outlines.length === 0;
    if ((signed > 0) !== outer) points.reverse();
    area += outer ? Math.abs(signed) : -Math.abs(signed);
    outlines.push(points);
  }
  if (area <= 0) return;

  const faces = THREE.ShapeUtils.triangulateShape(outlines[0]!, outlines.slice(1));
  const points = outlines.flat();
  const start = out.length;
  const vertex = (p: THREE.Vector2, tp: number) => out.push(p.x, tp, -p.y);
  let covered = 0;
  for (const face of faces) {
    const a = points[face[0]!]!, b = points[face[1]!]!, c = points[face[2]!]!;
    const cross = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
    if (!cross) continue;
    covered += Math.abs(cross) / 2;
    vertex(a, high);
    vertex(cross > 0 ? b : c, high);
    vertex(cross > 0 ? c : b, high);
  }
  // A partial triangulation or a lost hole invalidates the entire part.
  if (out.length === start || Math.abs(covered - area) > 1e-6) {
    out.length = start;
    return;
  }
  labelRoof(building.id, out, start, covered, labels);
  for (const ring of outlines) for (let i = 0; i < ring.length; i++) {
    const a = ring[i]!, b = ring[(i + 1) % ring.length]!;
    vertex(a, low); vertex(b, low); vertex(b, high);
    vertex(a, low); vertex(b, high); vertex(a, high);
  }
}

/** Optional survey-view context only. World metres (E, TP, -N), with no roads, bases or walk surfaces. */
export function surveyCity(): THREE.BufferGeometry | null {
  const { origin, buildings } = surface as SurfaceData;
  if (surface.version !== 1 || !Array.isArray(buildings) || origin?.lat !== 35.687 || origin.lon !== 139.6994 || origin.h !== 0) return null;
  const positions: number[] = [], surveyLandmarks: Landmark[] = [];
  const seen = new Set<string>();
  const include = (part: SurfaceBuilding) => {
    if (!part?.id || seen.has(part.id)) return;
    seen.add(part.id);
    appendBuilding(positions, part, surveyLandmarks);
  };
  for (const building of buildings) include(building);
  if (!positions.length) return null;
  // Keep the original E27 set intact. An incompatible extension must never displace it.
  const ring = extra as Pick<SurfaceData, "version" | "origin" | "buildings">;
  if (ring.version === 1 && ring.origin?.lat === origin.lat && ring.origin.lon === origin.lon &&
      ring.origin.h === origin.h && Array.isArray(ring.buildings)) {
    for (const part of ring.buildings) include(part);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  geometry.userData = { source: surface.source, coverage: "partial", measurable: false, surveyLandmarks };
  return geometry;
}
