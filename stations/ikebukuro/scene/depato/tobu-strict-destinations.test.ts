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

// #2241: the Exit 18 approach, the Tobu door, aisles and in-store escalators are authored preview geometry
// (`geometry_only`). Every Tobu destination in the next preview must either reach the strict router from the
// station or be search-only with a note saying what is unverified, never a route that silently fails.
it("gives every Tobu Ikebukuro destination a strict route from the station or a search-only unverified note", () => {
  const station = parseStationFiles(manifest, graph, pois, tenants);
  if (!station.ok) throw new Error("Ikebukuro station files failed validation");
  const bundle = previewBundle(station.bundle);
  const strict = createRouter(bundle);
  const gate = bundle.pois.find(p => p.id === "jr-central-gate-1")!;
  const search = createSearchIndex(bundle);
  const tobu = bundle.pois.filter(p => p.id.startsWith("tobu-ikebukuro-") || p.id.includes("-ikb-tobudept"));
  expect(tobu.map(p => p.id)).toEqual(expect.arrayContaining(["shop-ikb-tobudept", "tobu-ikebukuro-1F", "tobu-ikebukuro-B1"]));

  const failures = tobu.flatMap(poi => {
    const route = routeBetween(strict, { kind: "poi", poi: gate }, poi, PROFILE);
    if (route.ok) return [];
    const en = poi.notes?.find(n => n.lang === "en" && !n.at)?.text ?? "";
    const ja = poi.notes?.find(n => n.lang === "ja" && !n.at)?.text ?? "";
    const searchOnly = poi.connectorNodeIds.length === 0 && route.reason === "unknown_goal";
    const noted = /not verified|unverified/i.test(en) && /未確認/.test(ja);
    const hit = search.search(poi.names[0]!.text, { limit: 500 }).find(h => h.poi.id === poi.id);
    return searchOnly && noted && hit?.routable === false ? [] : [`${poi.id}: ${route.reason}`];
  });
  expect(failures).toEqual([]);
});
