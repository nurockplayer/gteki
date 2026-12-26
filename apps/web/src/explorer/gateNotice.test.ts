// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { expect, it } from "vitest";
import { parseStationFiles } from "@gteki/schema";
import manifest from "../../../../stations/ikebukuro/gteki/station.json";
import graph from "../../../../stations/ikebukuro/gteki/graph.json";
import pois from "../../../../stations/ikebukuro/gteki/pois.json";
import tenants from "../../../../stations/ikebukuro/gteki/tenants.json";
import { previewBundle } from "../../../../stations/ikebukuro/gteki/scene.ts";
import { createGateNotice } from "./gateNotice.ts";

const parsed = parseStationFiles(manifest, graph, pois, tenants);
if (!parsed.ok) throw new Error(JSON.stringify(parsed.issues));
const bundle = await previewBundle(parsed.bundle);

/** Walk the Central 2 line x -14 in 5 cm steps. Returns the y of every notice. */
function walker() {
  const notice = createGateNotice(bundle);
  return (from: number, to: number, guided = false) => {
    const seen: number[] = [], steps = Math.max(1, Math.round(Math.abs(to - from) / .05));
    for (let i = 0; i <= steps; i++) {
      const y = from + (to - from) * i / steps;
      if (notice({ x: -14, y, z: 27.91 }, guided)) seen.push(y);
    }
    return seen;
  };
}

it("gives one notice on a free walk through Central 2, and none for standing or turning on the line", () => {
  const walk = walker();
  const [at, ...more] = walk(73, 82.5);
  expect(at).toBeCloseTo(78.5, 1);
  expect(more).toEqual([]);
  expect(walk(82.5, 78.5)).toEqual([]);
  for (let i = 0; i < 20; i++) expect(walk(78.45, 78.55)).toEqual([]);
});

it("gives a second notice after leaving and coming back in", () => {
  const walk = walker();
  expect(walk(73, 82.5)).toHaveLength(1);
  expect(walk(82.5, 73)).toEqual([]);
  expect(walk(73, 82.5)).toHaveLength(1);
});

it("stays silent through the same crossing on a guided walk, and when the visitor takes over past the gate", () => {
  const walk = walker();
  expect(walk(73, 80)).toHaveLength(1);
  walk(80, 73);
  expect(walk(73, 80, true)).toEqual([]);
  expect(walk(80, 82.5)).toEqual([]);
});
