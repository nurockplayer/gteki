// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { Group, Mesh, Triangle, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { parseStationFiles, type StationBundle } from "@gteki/schema";
import manifest from "../../../../stations/ikebukuro/gteki/station.json";
import graph from "../../../../stations/ikebukuro/gteki/graph.json";
import pois from "../../../../stations/ikebukuro/gteki/pois.json";
import ikData from "../../../../stations/ikebukuro/data/plateau-section.json";
import sjData from "../../../../stations/shinjuku/data/plateau-section.json";
import { loadShinjukuBundle } from "../../../../stations/shinjuku/data/bundle.ts";
import { buildUndergroundSection, type SectionData } from "../../../../stations/shared/undergroundSection.ts";
import { surveyFootprint } from "./surveyFootprint.ts";

const parsed = parseStationFiles(manifest, graph, pois);
if (!parsed.ok) throw new Error(JSON.stringify(parsed.issues));
const ik = parsed.bundle, sj = loadShinjukuBundle().bundle;
const model = (s: "shinjuku" | "ikebukuro") =>
  buildUndergroundSection((s === "shinjuku" ? sjData : ikData) as unknown as SectionData, s);

describe("registered horizontal footprints", () => {
  for (const [station, data, bundle] of [["shinjuku", sjData, sj], ["ikebukuro", ikData, ik]] as const) {
    it(`matches every ${station} FloorSurface index before first draw, irrespective of cut, without mutating scene state`, () => {
      const m = model(station);
      try {
        m.slice(-2, -1);
        const mesh = m.root.children.find(o => o instanceof Mesh)!;
        const before = mesh.matrixWorld.clone(), dirty = mesh.matrixWorldNeedsUpdate;
        const plan = surveyFootprint(m.root, m.origin, station, bundle)!;
        expect(plan.station).toBe(station);
        expect(plan.triangles).toBeInstanceOf(Float64Array);
        expect(plan.triangles.length).toBe(data.floor.length * 2);
        let error = 0;
        for (const [i, v] of data.floor.entries()) for (let k = 0; k < 2; k++) {
          error = Math.max(error, Math.abs(plan.triangles[2 * i + k]! - data.xyz[3 * v + k]! / 1000));
        }
        expect(error).toBeLessThan(0.00005); // recentred float32 positions, millimetre source
        expect(mesh.matrixWorld).toEqual(before);
        expect(mesh.matrixWorldNeedsUpdate).toBe(dirty);
        expect(plan.walks.every(w => w.xy.length >= 4 && !(w.xy.length % 2) && w.xy.every(Number.isFinite))).toBe(true);
        expect(plan.points.every(p => Number.isFinite(p.x) && Number.isFinite(p.y))).toBe(true);
        if (station === "shinjuku") {
          const north = plan.walks.flatMap(w => w.xy.filter((_, i) => i % 2 === 1));
          const southEdge = Math.min(...plan.triangles.filter((_, i) => i % 2 === 1));
          expect(southEdge).toBeCloseTo(410.576, 3);
          expect(southEdge - Math.max(...north, ...plan.points.map(p => p.y))).toBeGreaterThan(186.57);
          expect(plan.walks.some(w => w.paid)).toBe(true);
          expect(plan.walks).toContainEqual({ paid: false, xy: [-2.59, 3.56, 3.71, 15.67] });
          expect(plan.points).toContainEqual({ id: "poi:exit:1", kind: "exit", x: -59.9, y: 211.96 });
          expect(plan.points).toContainEqual({ id: "poi:gate:1", kind: "gate", x: -64.26, y: 182.25 });
        } else {
          expect(plan.walks.every(w => !w.paid)).toBe(true);
          expect(plan.walks).toContainEqual({ paid: false, xy: [-25, 70, -15, 70.5, -14, 71.5] });
          expect(plan.walks).toContainEqual({ paid: false, xy: [-25, 70, -24, 59.5] });
          const at = (i: number) => new Vector3(plan.triangles[i], plan.triangles[i + 1], 0);
          const center = new Vector3(-25, 70, 0); // c_mid actually overlaps a surveyed triangle in plan
          let inside = false;
          for (let i = 0; i < plan.triangles.length && !inside; i += 6) {
            inside = new Triangle(at(i), at(i + 2), at(i + 4)).containsPoint(center);
          }
          expect(inside).toBe(true);
          expect(plan.points).toContainEqual({ id: "jr-north-gate", kind: "gate", x: 6.5, y: 144.5 });
          expect(plan.points).toContainEqual({ id: "exit-20c", kind: "exit", x: -52.5, y: 175 });
          expect(plan.points.some(p => p.id === "tobu-central-gate-2")).toBe(false);
        }
      } finally { m.dispose(); }
    });
  }

  it("accumulates the actual parent and mesh transforms, leaving graph coordinates and cached traces alone", () => {
    const m = model("ikebukuro"), scene = new Group();
    try {
      scene.add(m.root);
      scene.position.set(100, 0, -10);
      m.root.position.set(-2, 0, 1);
      const read = () => surveyFootprint(m.root, m.origin, "ikebukuro", ik)!;
      const a = read();
      expect(a.triangles[0]).toBeCloseTo(-23.972 + 98, 3);
      expect(a.triangles[1]).toBeCloseTo(-132.641 + 9, 3);
      const original = a.walks[0]!.xy[0];
      a.walks[0]!.xy[0] = NaN;
      expect(read().walks[0]!.xy[0]).toBe(original);
      expect(scene.matrix.elements[12]).toBe(0);
      expect(m.root.parent).toBe(scene);
    } finally { m.dispose(); }
  });

  it("requires both data sets, a common horizontal reference, a matching source and finite geometry", () => {
    const m = model("ikebukuro");
    try {
      const read = (base: StationBundle, origin: readonly number[] = m.origin) => surveyFootprint(m.root, origin, "ikebukuro", base);
      expect(read(sj)).toBeNull();
      expect(surveyFootprint(m.root, sjData.origin, "shinjuku", sj)).toBeNull();
      expect(read(ik, [m.origin[0], m.origin[1] + 0.001, 0])).toBeNull();
      expect(read(ik, [m.origin[0], m.origin[1], NaN])).toBeNull();
      expect(read({ ...ik, station: { ...ik.station, synthetic: true } })).toBeNull();
      expect(read({ ...ik, station: { ...ik.station, origin: { ...ik.station.origin, crs: "EPSG:6668" } } })).toBeNull();
      expect(read({ ...ik, edges: [] })).toBeNull();
      expect(read({ ...ik, nodes: ik.nodes.map(n => n.id === "c_mid" ? { ...n, position: { ...n.position, x: Infinity } } : n) })).toBeNull();
      const bent = ik.edges.find(e => e.id === "c_mid__c_g2")!;
      expect(read({ ...ik, edges: ik.edges.map(e => e === bent ? { ...e, geometry: e.geometry!.map((p, i) => i === 1 ? { ...p, y: NaN } : p) } : e) })).toBeNull();
      const mesh = m.root.children.find((o): o is Mesh => o instanceof Mesh)!;
      mesh.geometry.getAttribute("position").setZ(ikData.floor[0]!, Infinity);
      expect(read(ik)).toBeNull();
    } finally { m.dispose(); }
  });

  it("keeps public filters on each overlay, including verified-looking hidden edges and approximate pins", () => {
    const m = model("ikebukuro");
    try {
      const hidden = "toshima-terminal-sign-guideline-draft-v1.3";
      const base: StationBundle = {
        ...ik,
        sources: ik.sources.map(s => s.id === hidden ? { ...s, notes: "[preview] fixture" } : s),
        edges: ik.edges.map(e => {
          if (e.id === "c_mid__c_g2") return { ...e, attributes: { displayHeightApprox: true } };
          if (e.id === "c_mid__g_jr_c1") return { ...e, accessEvidence: { ...e.geometryEvidence, sourceIds: [hidden] } };
          return e;
        }),
        pois: ik.pois.map(p => p.id === "exit-25" ? { ...p, approximatePosition: {
          east: 1, north: 2, uncertaintyM: 6, method: "fixture", navigationUse: "NOT_FOR_ROUTING", floor: "UNVERIFIED",
        } } : p),
      };
      const read = (base: StationBundle) => surveyFootprint(m.root, m.origin, "ikebukuro", base);
      const { walks, points } = read(base)!;
      expect(walks).not.toContainEqual({ paid: false, xy: [-25, 70, -15, 70.5, -14, 71.5] });
      expect(walks).not.toContainEqual({ paid: false, xy: [-25, 70, -24, 59.5] });
      expect(points.some(p => p.id === "exit-25" || p.id === "exit-22" || p.id === "jr-central-gate-1")).toBe(false);
      expect(points.some(p => p.id === "jr-north-gate")).toBe(true);
      expect(read({ ...ik, sources: ik.sources.map(s => s.id === "plateau-ubld-13116" ? { ...s, rights: "RESTRICTED" } : s) })).toBeNull();
      expect(read({ ...ik, nodes: [...ik.nodes, { ...ik.nodes[0]!, id: "preview-only", sourceRefs: [] }] })).toBeNull();
      m.root.userData.sourceSha256 = sjData.sourceSha256;
      expect(read(ik)).toBeNull();
    } finally { m.dispose(); }
  });
});
