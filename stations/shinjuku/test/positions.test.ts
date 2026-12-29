import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { loadShinjukuBundle } from "../data/bundle.ts";
import { passages, positions } from "../data/rail/positions.ts";
import { pointInRing } from "../scene/layout.ts";
import { mergeRailBundle } from "../scene/rail-registry.ts";
import { segmentDistance2 } from "./fare-boundary-audit.ts";

it("locates the four gates on their surveyed floors and keeps both blocked passages out of navigation", () => {
  const { levels }: { levels: Record<string, [string, number, number[]][]> } =
    JSON.parse(readFileSync(new URL("../data/rail/evidence/underground.json", import.meta.url), "utf8"));
  const floors = new Map(Object.entries(levels).flatMap(([z, rows]) =>
    rows.map(([id, , xy]) => [id, { height: Number(z), xy }] as const)));
  const measured = positions.filter(p => p.enu !== null);
  expect(measured).toHaveLength(4);
  for (const point of measured) {
    const [x, y, z] = point.enu;
    const { height, xy } = floors.get(point.sourceIds[0])!;
    expect(Math.abs(z - height), point.id).toBeLessThanOrEqual(0.2);
    const ring: { x: number; y: number }[] = [];
    for (let i = 0; i < xy.length; i += 2) ring.push({ x: xy[i]! / 10, y: xy[i + 1]! / 10 });
    // The evidence manifest gives 0.071 m as the maximum rounding error of the decimetre grid.
    const p = { x, y };
    expect(pointInRing(p, ring) || ring.some((a, i) =>
      segmentDistance2(p, p, a, ring[(i + 1) % ring.length]!) <= 0.071 ** 2), point.id).toBe(true);
  }

  const { edges } = mergeRailBundle(loadShinjukuBundle().bundle);
  expect(passages).toHaveLength(2);
  for (const passage of passages) {
    const refs = [passage.id, ...passage.sourceIds];
    expect(edges.filter(edge => refs.some(ref => [edge.id, edge.from, edge.to,
      ...edge.geometryEvidence?.sourceIds ?? [], ...edge.accessEvidence?.sourceIds ?? [],
    ].some(value => value.includes(ref)))), passage.id).toEqual([]);
  }
});
