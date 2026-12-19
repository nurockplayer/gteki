// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { expect, it } from "vitest";
import { parseStationFiles } from "@gteki/schema";
import manifest from "../../../../stations/ikebukuro/gteki/station.json";
import graph from "../../../../stations/ikebukuro/gteki/graph.json";
import pois from "../../../../stations/ikebukuro/gteki/pois.json";
import ikData from "../../../../stations/ikebukuro/data/plateau-section.json";
import sjData from "../../../../stations/shinjuku/data/plateau-section.json";
import { loadShinjukuBundle } from "../../../../stations/shinjuku/data/bundle.ts";
import { buildUndergroundSection, type SectionData } from "../../../../stations/shared/undergroundSection.ts";
import { surveyFootprint, type SurveyFootprint } from "./surveyFootprint.ts";
import { sectionAt } from "./surveyColumn.ts";

const fixture = (xy: number[], tp: number[]): SurveyFootprint => ({
  station: "ikebukuro", triangles: Float64Array.from(xy), heights: Float64Array.from(tp), walks: [], points: [],
});

it("interpolates slopes of either winding, deduplicates the diagonal and preserves distinct heights", () => {
  const triangle = [0, 0, 2, 0, 0, 2];
  const plan = fixture([...triangle, ...triangle, 2, 0, 0, 2, 2, 2, ...triangle],
    [3, 3, 3, 5, 7, 9, 7, 9, 11, 3.001, 3.001, 3.001]);
  expect(sectionAt(plan, 0.5, 0.25)).toEqual([6, 3.001, 3]);
  expect(sectionAt(plan, 1, 1)).toEqual([8, 3.001, 3]);
  expect(sectionAt(plan, 2, 2)).toEqual([11]);
  expect(sectionAt(plan, 2 + 1e-12, 2)).toEqual([]);
  expect(sectionAt(plan, 1, 1 + 1e-12)).toHaveLength(1);
  expect(sectionAt(plan, 1, 1 - 1e-12)).toHaveLength(3);
});

it("rejects vertical faces, gaps, absent or corrupt data, even on a projected station walk", () => {
  const plan = fixture([0, 0, 1, 0, 0, 1, 2, 2, 1, 2, 2, 1, 0, 0, 1, 1, 1, 1], [4, 4, 4, 5, 5, 5, 2, 2, 8]);
  plan.walks.push({ paid: false, xy: [0, 0, 2, 2] });
  expect(sectionAt(plan, 1, 1)).toEqual([]);
  expect(sectionAt(plan, NaN, 0)).toEqual([]);
  expect(sectionAt({ ...plan, heights: undefined }, 0, 0)).toEqual([]);
  expect(sectionAt({ ...plan, heights: new Float64Array(3) }, 0, 0)).toEqual([]);
  plan.heights![1] = Infinity;
  expect(sectionAt(plan, 0.25, 0.25)).toEqual([]);
  plan.triangles[6] = NaN;
  expect(sectionAt(plan, 1.75, 1.75)).toEqual([]);
});

const ik = parseStationFiles(manifest, graph, pois);
if (!ik.ok) throw new Error(JSON.stringify(ik.issues));
for (const [id, data, base, east, north, expected] of [
  // Native floor triangles 3382, 3389 and 1915, 2057, 2578 respectively (zero-based).
  ["ikebukuro", ikData, ik.bundle, -97, 155, [32.070915, 27.91]],
  ["shinjuku", sjData, loadShinjukuBundle().bundle, -20, 650, [28.018, 25.093, 16.668206]],
] as const) {
  it(`reads the full ${id} stack in T.P. regardless of the active cut`, () => {
    const model = buildUndergroundSection(data as unknown as SectionData, id);
    try {
      model.slice(-2, -1);
      const project = () => surveyFootprint(model.root, model.origin, id, base)!;
      const plan = project();
      expect(plan.heights).toBeInstanceOf(Float64Array);
      expect(plan.heights!.length).toBe(data.floor.length);
      const hits = sectionAt(plan, east, north);
      expect(hits).toHaveLength(expected.length);
      expected.forEach((tp, i) => expect(hits[i]).toBeCloseTo(tp, 4));
      expect(sectionAt(plan, -59.9, 211.96)).toEqual([]); // E27 Exit 1 lies outside both survey extents
      model.root.position.y += 1.25;
      expect(sectionAt(project(), east, north)[0]).toBeCloseTo(expected[0] + 1.25, 4);
    } finally { model.dispose(); }
  });
}
