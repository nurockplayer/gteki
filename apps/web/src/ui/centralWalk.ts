// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { routePolyline, type Router, type RouteProfile } from "@gteki/navigation";
import type { StationBundle } from "@gteki/schema";
import type { Explorer } from "../explorer/explorer.ts";
import type { TenantHit } from "./storeAtlasPanel.ts";
import { fitCentralExit } from "./centralExitPaths.ts";

export type CentralStop = {
  poiId: string;
  label: { ja: string; en: string };
  exit?: "foot" | "top";
  hall?: true;
  store?: { id: string; name: { ja: string; en: string }; hit?: TenantHit };
};

// The printed names refer to areas. Each existing public connector is a
// junction inside that area, never an entrance to a shop or a street exit.
const halls = [
  ["central-passage", "c_mid", "Central Passage"],
  ["north-passage", "n_h", "North Passage"],
  ["south-passage", "sp_e", "South Passage"],
  ["east-exit-b1", "c_e2", "East Exit hall"],
  ["west-exit-b1", "w_c", "West Exit hall"],
  ["west-exit-south-b1", "sw_h", "West Exit hall (South)"],
] as const;

function hallNode(bundle: StationBundle, id: string) {
  const row = halls.find(h => h[0] === id);
  if (!row) return null;
  const poi = bundle.pois.find(p => p.id === id);
  const node = bundle.nodes.find(n => n.id === row[1]);
  if (poi?.category !== "other" || poi.paid !== false || poi.floorId !== "b1" ||
      poi.connectorNodeIds.length !== 1 || poi.connectorNodeIds[0] !== row[1] ||
      node?.kind !== "junction" || node.floorId !== "b1" || node.position.z === null) return null;
  return node;
}

export function centralHalls(base: StationBundle, live: StationBundle): CentralStop[] {
  return halls.flatMap(([poiId, , en]) => {
    const a = hallNode(base, poiId)?.position, b = hallNode(live, poiId)?.position;
    const ja = base.pois.find(p => p.id === poiId)?.names.find(n => n.lang === "ja")?.text;
    if (!ja || !a || !b || a.x !== b.x || a.y !== b.y || a.z !== b.z) return [];
    return [{ poiId, label: { ja, en }, hall: true as const }];
  });
}

/** Start at the public-side camera, never the gate. Only explicit platform picks can enter paid space. */
export function planCentralWalk(bundle: StationBundle, router: Router, profile: RouteProfile,
  poiId: string, back: boolean, scene: Pick<Explorer, "connectorRoutePaths" | "navmeshRoutePaths" | "previewWalkLeg">) {
  const poi = bundle.pois.find(p => p.id === poiId);
  if (!poi || poi.connectorNodeIds.length !== 1) return null;
  const hall = hallNode(bundle, poiId);
  if (!hall && !["exit", "ticket_gate", "platform"].includes(poi.category)) return null;
  const paid = poi.category === "platform", node = poi.connectorNodeIds[0]!;
  if (poi.paid !== paid || (paid && (profile.fare !== "ticketed" || !/^jr-platform-[1-8]$/.test(node) || node !== poiId))) return null;
  const route = router.route(back ? node : "c_g2", back ? "c_g2" : node, {
    ...profile, fare: paid ? "ticketed" : "unpaid_only",
  });
  if (!route.ok || route.steps.some(s => s.waitSeconds || !["stairs", "walk", "gate"].includes(s.mode)) ||
    route.steps.filter(s => s.mode === "gate").length !== Number(paid) || route.crossesFareBoundary !== paid) return null;
  const nav = scene.navmeshRoutePaths();
  // The public bake ends at the gates. Only the explicit Central 2 lane can
  // extend it here, and only on a loaded deck that passes a full body sweep.
  const edges = nav && { ...nav.edges };
  if (poi.category === "exit" || hall) {
    if (hall && route.steps.some(step => step.mode !== "walk")) return null;
    // Keep the original Exit 35 landing available in the graph-only viewer.
    // The additional walks require both directions of the public bake.
    if (!edges && poi.id !== "exit-35") return null;
    for (const step of route.steps) {
      if (edges && !fitCentralExit(edges, step.edgeId)) return null;
    }
  }
  if (paid) {
    if (!edges || !route.steps.some(s => s.edgeId === "rail:jr:g_jr_c2__jr-central-2-paid")) return null;
    for (const step of route.steps) {
      if (!step.edgeId.startsWith("rail:jr:") || edges[step.edgeId]) continue;
      const edge = bundle.edges.find(e => e.id === step.edgeId);
      if (!edge?.geometry || edge.geometry.some(p => p.z === null)) return null;
      const forward = edge.geometry.map((p): [number, number, number] => [p.x, p.y, p.z!]);
      edges[step.edgeId] = { forward, reverse: forward.slice().reverse() };
    }
  }
  const points = routePolyline(bundle, route, scene.connectorRoutePaths(), edges, nav?.joins);
  if (points.length < 2 || points.some(p => p.sceneGap || p.suspectPolyline)) return null;
  if (poi.category === "exit" || hall) {
    const anchor = bundle.nodes.find(n => n.id === node)?.position;
    const end = back ? points[0]! : points.at(-1)!;
    if (!anchor || anchor.z === null || Math.hypot(end.x - anchor.x, end.y - anchor.y) > .3 ||
        Math.abs(end.z - anchor.z) > .2) return null;
  }
  const gate = bundle.nodes.find(n => n.id === "c_g2")!;
  const at = back ? points.length - 1 : 0;
  points[at] = { ...points[at]!, x: gate.position.x, y: gate.position.y - 1.3 };
  if (paid) {
    const sampled = scene.previewWalkLeg(points[0]!, points.slice(1));
    const last = sampled?.at(-1);
    if (!sampled || !last || Math.abs(last.z - points.at(-1)!.z) > .25) return null;
    return { points: [points[0]!, ...sampled], route };
  }
  return { points, route };
}
