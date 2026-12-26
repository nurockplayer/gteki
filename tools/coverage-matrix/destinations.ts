// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createRouter, DEFAULT_PROFILE, routeBetween } from "../../packages/navigation/src/index.ts";
import type { Poi, StationBundle } from "../../packages/schema/src/index.ts";
import { createSearchIndex } from "../../packages/search/src/index.ts";
import { loadPublicBundles } from "./report.ts";

// A connector alone says nothing about a usable trip. Try the actual default router both ways,
// using an exit for a gate, or a gate for any other destination. Keep the endpoint IDs as evidence.
export function destinations(bundle: StationBundle) {
  const search = createSearchIndex(bundle);
  const router = createRouter(bundle);
  const connected = (category: Poi["category"]) =>
    bundle.pois.filter(p => p.category === category && p.connectorNodeIds.length);
  const gates = connected("ticket_gate"), exits = connected("exit");
  const leg = (a: Poi, b: Poi) => routeBetween(router, { kind: "poi", poi: a }, b, DEFAULT_PROFILE);

  const rows = bundle.pois.filter(p => ["exit", "ticket_gate", "platform", "toilet"].includes(p.category)).map(poi => {
    const { id, category } = poi;
    const query = (poi.names.find(n => n.lang === "ja") ?? poi.names[0]!).text;
    const index = search.search(query, { limit: 8, lang: "ja" }).findIndex(hit => hit.poi.id === id);
    const anchors = category === "ticket_gate" ? exits : gates;
    let from: string | null = null, to: string | null = null;
    let limited = false;
    if (poi.connectorNodeIds.length) for (const anchor of anchors) {
      const inbound = leg(anchor, poi), outbound = leg(poi, anchor);
      if (inbound.ok && outbound.ok) {
        from = to = anchor.id;
        break;
      }
      if (inbound.ok) from ??= anchor.id;
      else if (inbound.reason === "search_limit") limited = true;
      if (outbound.ok) to ??= anchor.id;
      else if (outbound.reason === "search_limit") limited = true;
    }
    const route = !poi.connectorNodeIds.length ? "missing_connector" : !anchors.length ? "no_anchor"
      : from && from === to ? "round_trip" : limited ? "search_limit" : from && to ? "different_anchors"
      : from ? "inbound_only" : to ? "outbound_only" : "no_route";
    return { id, category, query, rank: index < 0 ? null : index + 1, route, from, to };
  });
  const geometryOnly = bundle.edges.length > 0 && bundle.edges.every(e => e.verification === "geometry_only");
  return { station: bundle.station.id, geometryOnly, rows };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const bundles = loadPublicBundles(["ikebukuro", "shinjuku", "tokyo", "shibuya"]);
  console.log(JSON.stringify({ profile: DEFAULT_PROFILE, stations: bundles.map(destinations) }, null, 2));
}
