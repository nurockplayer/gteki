// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { parseStationFiles } from "@gteki/schema";
import { expect, it } from "vitest";
import { createRouter, routeBetween } from "../../../../packages/navigation/src/index.ts";
import { createSearchIndex } from "../../../../packages/search/src/index.ts";
import graph from "../../gteki/graph.json";
import pois from "../../gteki/pois.json";
import manifest from "../../gteki/station.json";
import tenants from "../../gteki/tenants.json";
import { previewBundle } from "./pilot.ts";

const PROFILE = { fare: "ticketed", stepFree: false } as const;
const node = (nodeId: string) => ({ kind: "node" as const, nodeId });
const nodes = (...nodeIds: string[]) => ({ kind: "nodes" as const, nodeIds });

// #2238: Tobu's floor guide (1F, B1F and service pages, read 2026-12-14 17:47 JST) states no 1F–B1 escalator or
// lift in text, and the Exit 18 approach, door and aisles are authored preview geometry. Until a public source
// verifies them, the strict router has no path and the B1 destination must say so instead of failing silently.
it("marks the Tobu B1 food hall search-only with an unverified-route note while no strict 1F→B1 path exists", () => {
  const station = parseStationFiles(manifest, graph, pois, tenants);
  if (!station.ok) throw new Error("Ikebukuro station files failed validation");
  const bundle = previewBundle(station.bundle);
  const strict = createRouter(bundle), loose = createRouter(bundle, { allowUnverified: true });
  const b1 = "depato-tobu-ikebukuro-B1-aisle";

  for (const from of ["depato-tobu-ikebukuro-1F-aisle", "x18"]) {
    expect(routeBetween(strict, node(from), nodes(b1), PROFILE), from).toMatchObject({ ok: false, reason: "no_path" });
    // The authored in-store flight still exists: the private build and the cat on foot can take it.
    expect(routeBetween(loose, node(from), nodes(b1), PROFILE).ok, from).toBe(true);
  }

  const poi = bundle.pois.find(p => p.id === "tobu-ikebukuro-B1")!;
  expect(poi.connectorNodeIds).toEqual([]);
  expect(poi.displayPosition).not.toBeNull();
  expect(poi.notes?.find(n => n.lang === "en")?.text).toMatch(/route .*B1.* not verified/i);
  expect(poi.notes?.find(n => n.lang === "ja")?.text).toMatch(/未確認/);
  const hit = createSearchIndex(bundle).search(`${poi.names[0]!.text}`).find(h => h.poi.id === poi.id);
  expect(hit?.routable).toBe(false);
  const gate = bundle.pois.find(p => p.id === "jr-central-gate-1")!;
  expect(routeBetween(strict, { kind: "poi", poi: gate }, poi, PROFILE)).toMatchObject({ ok: false, reason: "unknown_goal" });
});
