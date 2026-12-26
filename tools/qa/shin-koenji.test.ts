// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { expect, it } from "vitest";
import { parseStationFiles, validateBundle } from "../../packages/schema/src/index.ts";
import { createRouter } from "../../packages/navigation/src/index.ts";
import { route } from "../../pilots/shin-koenji/scene/route.ts";
import { manifest, graph, places } from "../../pilots/shin-koenji/pipeline/data.ts";

it("keeps the entire illustrative walk outside real guidance", () => {
  const parsed = parseStationFiles(manifest, graph, places);
  expect(parsed.ok, JSON.stringify(parsed.issues)).toBe(true);
  const bundle = parsed.bundle!;
  expect(validateBundle(bundle).filter(i => i.level === "error")).toEqual([]);
  expect(bundle.station.synthetic).toBe(false);
  expect(bundle.floors.every(f => f.elevationM === null)).toBe(true);
  expect(bundle.pois.map(p => p.connectorNodeIds[0])).toEqual([
    "exit1", "gate1", "platform1", "underpass", "platform2", "gate2", "exit2",
  ]);
  expect(bundle.nodes.map(n => n.position)).toEqual(route.map(p => ({ x: p.x, y: -p.z || 0, z: p.y })));
  expect(bundle.edges.map(e => [e.from, e.to])).toEqual(route.slice(1).map((p, i) => [route[i]!.id, p.id]));
  expect(bundle.edges.filter(e => e.mode === "gate")).toHaveLength(2);
  expect(bundle.edges.every(e => e.verification === "geometry_only" && e.accessEvidence === null && e.wheelchair === null)).toBe(true);
  const router = createRouter(bundle);
  for (const stepFree of [true, false]) for (const e of bundle.edges) {
    expect(router.isTraversable(e, { fare: "ticketed", stepFree })).toBe(false);
  }
  for (const [a, b] of [["exit1", "platform1"], ["exit2", "platform2"], ["exit1", "exit2"]] as const) {
    expect(router.route(a, b).ok).toBe(false);
    expect(router.route(b, a).ok).toBe(false);
  }
});
