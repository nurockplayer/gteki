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
  const measured = positions.filter(p => p.geometryEvidence === "measured-floor-and-opening");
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

it("records the South Gate hall and platforms 14 and 15 as inferred, near their evidence and outside navigation", () => {
  const read = (path: string) => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));
  const surface: { buildings: { id: string; rings: number[][][] }[] } = read("../data/surface.json");
  const pois: { id: string; approximatePosition?: { east: number; north: number } }[] = read("../gteki/pois.json").pois;
  const within = (id: string, x: number, y: number) => pointInRing({ x, y },
    surface.buildings.find(b => b.id.startsWith(`bldg_${id}`))!.rings[0]!.map(([x, y]) => ({ x: x!, y: y! })));
  const at = (id: string) => {
    const point = positions.find(p => p.id === id)!;
    expect(point, id).toMatchObject({ geometryEvidence: "inferred", use: "illustrative-only" });
    return point as Extract<typeof positions[number], { geometryEvidence: "inferred" }>;
  };
  for (const [id, poi] of [["jr-south-gate", "poi:jreast-gate:7"], ["odakyu-south-gate", "poi:odakyu-gate:1"]] as const) {
    const point = at(id), s03 = pois.find(p => p.id === poi)!.approximatePosition!;
    expect(Math.hypot(point.enu[0] - s03.east, point.enu[1] - s03.north), id).toBeCloseTo(point.residualM, 1);
  }
  expect(within("df40b0c1", at("jr-south-gate").enu[0], at("jr-south-gate").enu[1])).toBe(true);
  expect(at("odakyu-south-gate").residualM).toBeLessThanOrEqual(5);
  for (const [id, canopy] of [["jr-platform-14", "4712e66f"], ["jr-platform-15", "b1a6073a"]] as const)
    expect(within(canopy, at(id).enu[0], at(id).enu[1]), id).toBe(true);

  const { edges } = mergeRailBundle(loadShinjukuBundle().bundle);
  const ids = positions.filter(p => p.geometryEvidence === "inferred").map(p => p.id);
  expect(ids).toHaveLength(4);
  expect(edges.filter(e => ids.some(id => [e.id, e.from, e.to].some(ref => ref.includes(id))))).toEqual([]);
});
