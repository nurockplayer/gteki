// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { createRouter, routePolyline, type Router, type RouteProfile } from "@gteki/navigation";
import { alpaPlan, aquariumPlan, aquariumWay, passagePlan } from "../../../../stations/ikebukuro/scene/sunshine-passage-plan.ts";
import { alongLink, linkDoor, passageLength } from "../../../../stations/ikebukuro/scene/depato/seibuLinkPlan.ts";
import type { Edge, Node, StationBundle } from "@gteki/schema";
import type { Explorer } from "../explorer/explorer.ts";
import type { TenantHit } from "./storeAtlasPanel.ts";
import { junctionNode } from "./centralJunctions.ts";
import { fitCentralExit } from "./centralExitPaths.ts";

export type CentralStop = {
  poiId: string;
  label: { ja: string; en: string };
  exit?: "foot" | "top";
  hall?: true;
  transfer?: "M25" | "TJ01";
  isp?: true;
  hope?: true;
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

// Only the four B1 seams between a public approach and a JR preview
// landing have been swept. The Metropolitan approach remains separate.
const jrGate = "rail:jr:g_jr_c2__jr-central-2-paid";
export const jrWalkGates = new Map([
  [jrGate, { ja: "中央2改札", en: "Central 2" }],
  ["rail:jr:g_jr_c1__jr-central-1-paid", { ja: "中央1改札", en: "Central 1" }],
  ["rail:jr:g_jr_n__jr-north-paid", { ja: "北改札", en: "North Gate" }],
  ["rail:jr:g_jr_s__jr-south-paid", { ja: "南改札", en: "South Gate" }],
]);
export const centralStart: CentralStop = {
  poiId: "c_g2", label: { ja: "JR 中央2改札外", en: "Outside JR Central 2" },
};

// A view along an existing preview edge, never a public POI or a new access point.
export const sunshineEntry: CentralStop = {
  poiId: "sunshine-60-entry-view", label: { ja: "サンシャイン60通り入口", en: "Sunshine 60 St entrance" },
};
export const sunshineBridge: CentralStop = {
  poiId: "sunshine-60-bridge-view", label: { ja: "首都高の高架下", en: "Under the Shuto Expressway" },
};
export const sunshineWest: CentralStop = {
  poiId: "sunshine-west-view", label: { ja: "サンシャインシティ B1 西入口", en: "Sunshine City · B1 West Entrance" },
};
export const sunshineFountain: CentralStop = {
  poiId: "sunshine-fountain-view", label: { ja: "アルパ B1 噴水広場", en: "ALPA B1 · Fountain Plaza" },
};
export const sunshineAquarium: CentralStop = {
  poiId: "sunshine-aquarium-view", label: { ja: "サンシャイン水族館 入口", en: "Sunshine Aquarium entrance" },
};

/** Only connect the mall rehearsal to the two actual escalator lanes and
 * the dedicated 1F lift. Test both walking surfaces separately. The car
 * travels between them, so there is no walkable ribbon up the shaft. */
export function planAquarium(bundle: StationBundle, profile: RouteProfile, back: boolean,
  scene: Pick<Explorer, "previewWalkLeg">) {
  const extension = aquariumPlan(bundle);
  if (!extension || profile.stepFree) return null;
  const { mart } = aquariumWay;
  const allowed = new Set(["B1-aisle","B1-lower","B1-bypass","B1-upper","B1-takeoff","B1-down-end",
    "1F-landing","1F-upper","1F-bypass","1F-aisle","1F-lower","1F-down-start","1F-lift-1",
    "10F-lift-1","10F-roof"].map(s => mart+s));
  const nodes = [extension.start,...extension.nodes,...bundle.nodes.filter(n => allowed.has(n.id))];
  const edges = [...extension.edges,...bundle.edges.filter(e => allowed.has(e.from) && allowed.has(e.to) &&
    !e.paid && !e.crossesFareBoundary)];
  const model = { ...bundle, station:{...bundle.station,synthetic:true}, nodes,edges,pois:[] };
  const a = extension.start.id, b = extension.end.id;
  const route = createRouter(model).route(back ? b : a,back ? a : b,{...profile,fare:"unpaid_only"});
  if (!route.ok || !route.synthetic || route.crossesFareBoundary || route.steps.some(s=>s.waitSeconds) ||
      route.steps.filter(s=>s.mode==="escalator").length !== 1 || route.steps.filter(s=>s.mode==="elevator").length !== 1) return null;
  const lift = route.steps.findIndex(s=>s.mode==="elevator");
  const step = route.steps[lift]!;
  if (step.fromNodeId !== mart+(back ? "10F" : "1F")+"-lift-1" ||
      step.toNodeId !== mart+(back ? "1F" : "10F")+"-lift-1") return null;
  const path = routePolyline(model, route);
  if (path.length !== route.steps.length + 1) return null;
  const floorWalk = (part: typeof path) => {
    const samples = scene.previewWalkLeg(part[0]!,part.slice(1));
    if (!samples?.length) return null;
    for (const p of part.slice(1)) {
      const end = samples.findLast(s=>s.stepIndex===p.stepIndex);
      if (!end || Math.hypot(end.x-p.x,end.y-p.y,end.z-p.z)>.05) return null;
    }
    return [part[0]!,...samples];
  };
  const points = floorWalk(path.slice(0,lift+1)), beyond = floorWalk(path.slice(lift+1));
  return points && beyond ? {route,points,ride:{id:step.fromNodeId,beyond}} : null;
}

export const seibuAnnex: CentralStop = {
  poiId: "preview:seibu-annex", label: { ja: "西武別館 · B1 書店", en: "Seibu Annex · B1 bookshop" },
};

// A one-leg rehearsal. Never publish these edges to the station router, POI
// index or step-free search. Recheck the actual store approach on both runs.
export function planSeibuWalk(bundle: StationBundle, profile: RouteProfile, back: boolean,
  scene: Pick<Explorer, "previewWalkLeg">) {
  const start = hallNode(bundle, "south-passage");
  if (!start || profile.stepFree || profile.hours === "require_known") return null;
  const prefix = "depato-seibu-ikebukuro-B1-";
  const nodes: Node[] = [start];
  for (const key of ["door0","inside0","approach0","bypass","upper"]) {
    const node = bundle.nodes.find(n => n.id === prefix + key);
    const edge = bundle.edges.find(e => e.from === nodes.at(-1)!.id && e.to === node?.id);
    if (!node || node.floorId !== prefix+"floor" || node.position.z === null ||
        !edge || edge.mode !== "walk" || edge.closed || edge.paid !== false || edge.crossesFareBoundary !== false ||
        edge.direction !== "both" || edge.hours !== null || edge.verification !== "geometry_only" ||
        profile.extraClosedEdgeIds?.includes(edge.id)) return null;
    nodes.push(node);
  }
  const aisle = nodes.at(-1)!;
  const way = [[aisle.position.x,162],linkDoor,alongLink(passageLength),alongLink(passageLength+15)] as const;
  for (const [i,[x,z]] of way.entries()) nodes.push({
    ...aisle, id: "preview-seibu-"+i, position: {x,y:-z,z:aisle.position.z}, sourceRefs: [],
  });
  const edges = nodes.slice(1).map((b,i): Edge => {
    const a = nodes[i]!, p = a.position, q = b.position;
    return { id: a.id+"__"+b.id, from:a.id, to:b.id, mode:"walk", direction:"both",
      geometry:[p,q], geometryZ:"symbolic", lengthM:Math.hypot(q.x-p.x,q.y-p.y,q.z!-p.z!),
      verification:"synthetic", hours:null, paid:false, closed:false, crossesFareBoundary:false,
      steps:false, wheelchair:null, accessEvidence:{
        checkedDate:"2026-12-23", sourceIds:[], method:"No fare gate in the model. Not evidence of real-world access.",
      }, geometryEvidence:{
        checkedDate:"2026-12-23", sourceIds:[], method:"Illustrative Seibu B1 connection. Door, alignment and hours unverified.",
      } };
  });
  const model = { ...bundle, station: { ...bundle.station, synthetic:true }, nodes, edges, pois:[] };
  const end = nodes.at(-1)!.id;
  const route = createRouter(model).route(back ? end : start.id, back ? start.id : end, { ...profile, fare:"unpaid_only" });
  if (!route.ok || !route.synthetic || route.steps.length !== edges.length || route.crossesFareBoundary) return null;
  const path = routePolyline(model,route);
  if (path.length !== nodes.length) return null;
  // As in the existing food-hall preview, turn onto the door centreline
  // four metres before the threshold, on the station side of the jamb.
  const door = path[back ? path.length-2 : 1]!;
  const approach = { ...door, y: door.y+4, stepIndex:back ? edges.length-1 : 0 };
  const walk = path.slice();
  walk.splice(back ? walk.length-1 : 1,0,approach);
  const samples = scene.previewWalkLeg(walk[0]!,walk.slice(1));
  if (!samples?.length || samples.some(p => !(Math.abs(p.z-aisle.position.z!) < .18))) return null;
  for (const [i,target] of path.slice(1).entries()) {
    const p = samples.findLast(p => p.stepIndex === i);
    if (!p || Math.hypot(p.x-target.x,p.y-target.y,p.z-target.z) > .05) return null;
  }
  return { route, points: [path[0]!, ...samples] };
}

/** Rehearse a single, unconnected model. The street handoff must still
 * be permitted under the traveller's actual profile in either direction. */
export function planPassage(bundle: StationBundle, router: Router, profile: RouteProfile,
  back: boolean, scene: Pick<Explorer, "previewWalkLeg">, mall = false) {
  const ends = ["sunshine-expressway-west", "sunshine-expressway-east"];
  if (!back) ends.reverse();
  const unpaid = { ...profile, fare: "unpaid_only" as const };
  const street = router.route(ends[0]!, ends[1]!, unpaid);
  if (!street.ok || street.steps.length !== 1 || street.steps[0]!.mode !== "walk" ||
      street.steps[0]!.waitSeconds || street.crossesFareBoundary !== false) return null;
  const passage = passagePlan();
  const section = mall ? alpaPlan(bundle) : passage;
  if (!section || (mall && profile.stepFree)) return null;
  const { nodes, edges } = section;
  const model = { ...bundle, station: { ...bundle.station, synthetic: true },
    nodes, edges, floors: [...bundle.floors, passage.b1], pois: [] };
  const from = nodes[0]!.id, to = nodes.at(-1)!.id;
  const route = createRouter(model).route(back ? to : from, back ? from : to, unpaid);
  if (!route.ok || !route.synthetic || route.steps.length !== edges.length || route.crossesFareBoundary ||
      route.steps.some(s => s.waitSeconds) || (mall && route.floorChanges !== 0)) return null;
  const path = routePolyline(model, route);
  if (path.length !== nodes.length) return null;
  const sampled = scene.previewWalkLeg(path[0]!, path.slice(1));
  if (!sampled?.length) return null;
  // A continuous surface overhead must never be mistaken for the B1 floor.
  const points = [path[0]!, ...sampled];
  for (const [i, step] of route.steps.entries()) {
    const end = sampled.findLast(p => p.stepIndex === i), target = path[i + 1]!;
    if (!end || Math.hypot(end.x-target.x, end.y-target.y, end.z-target.z) > .05) return null;
    if (step.mode === "escalator") for (const p of sampled) {
      if (p.stepIndex === i && p.z > 27.15 && p.z < 31.55) p.floorId = step.fromFloorId;
    }
  }
  return { route, points };
}

export function planSunshineWalk(bundle: StationBundle, router: Router, profile: RouteProfile,
  back: boolean, scene: Pick<Explorer, "previewWalkLeg">, section: "fiveway" | "shops" = "fiveway") {
  const shared = ["sunshine-60-street", "sunshine-60-street-mid"];
  const nodes = section === "shops" ? [...shared, "sunshine-expressway-west", "sunshine-expressway-east"]
    : ["x35", "sunshine-exit-apron", "sunshine-green-street", "sunshine-green-street-turn", ...shared];
  if (back) nodes.reverse();
  const route = router.route(nodes[0]!, nodes.at(-1)!, { ...profile, fare: "unpaid_only" });
  if (!route.ok || route.crossesFareBoundary !== false || route.nodeIds.length !== nodes.length ||
      route.nodeIds.some((id, i) => id !== nodes[i]) ||
      route.steps.some(s => s.mode !== "walk" || s.waitSeconds || s.fromFloorId !== "street" || s.toFloorId !== "street")) return null;
  const path = routePolyline(bundle, route);
  if (path.length !== nodes.length || path.some(p => p.sceneGap || p.suspectPolyline || !p.zKnown)) return null;
  // Both legs meet one fifth along the same edge (255, -17 ENU). Clip the
  // display only, preserving the direction and the router's full closure checks.
  const at = (i: number) => path[back ? path.length - 1 - i : i]!;
  const clip = (i: number, fraction: number, endpoint: 0 | 1) => {
    const a = at(i), b = at(i + 1), tip = at(i + endpoint);
    for (const k of ["x", "y", "z"] as const) tip[k] = a[k] + fraction * (b[k] - a[k]);
  };
  if (section === "shops") {
    clip(0, .2, 0);
    // Stop under the west lip of the modelled deck, short of the carriageway.
    clip(2, .27, 1);
  } else clip(nodes.length - 2, .2, 1);
  const sampled = scene.previewWalkLeg(path[0]!, path.slice(1));
  const end = sampled?.at(-1);
  if (!sampled || !end || Math.abs(end.z - path.at(-1)!.z) > .2) return null;
  return { route, points: [path[0]!, ...sampled] };
}

function endpoint(bundle: StationBundle, id: string) {
  if (id === centralStart.poiId) return { id, node: id, paid: false };
  if (id.startsWith("b1:")) {
    const node = junctionNode(bundle, id);
    return node ? { id, node: node.id, paid: false } : null;
  }
  const poi = bundle.pois.find(p => p.id === id);
  if (!poi || poi.connectorNodeIds.length !== 1) return null;
  const node = poi.connectorNodeIds[0]!;
  const paid = poi.category === "platform";
  if (poi.paid !== paid) return null;
  if (paid) {
    if (node !== id || !/^jr-platform-[1-8]$/.test(node) ||
        !bundle.nodes.some(n => n.id === node && n.kind === "platform" && n.floorId === poi.floorId)) return null;
  } else if (poi.category !== "exit" && poi.category !== "ticket_gate" && !hallNode(bundle, id)) return null;
  return { id, node, paid };
}

/** Route from the last arrival. Never stitch two tickets or use a public gate as a transfer. */
export function planCentralWalk(bundle: StationBundle, router: Router, profile: RouteProfile,
  poiId: string, back: boolean, scene: Pick<Explorer, "connectorRoutePaths" | "navmeshRoutePaths" | "previewWalkLeg">,
  origin = centralStart.poiId, measureOnly = false) {
  const from = endpoint(bundle, back ? poiId : origin), to = endpoint(bundle, back ? origin : poiId);
  if (!from || !to || from.node === to.node) return null;
  const paid = from.paid || to.paid, crossing = from.paid !== to.paid;
  if (paid && profile.fare !== "ticketed") return null;
  // Keep the dedicated opening journey at Central 2. Elsewhere let the
  // router select a B1 crossing without relaxing any closure or restriction.
  const opening = from.id === centralStart.poiId || to.id === centralStart.poiId;
  const allowedGate = (id: string) => crossing && (opening ? id === jrGate : jrWalkGates.has(id));
  const route = router.route(from.node, to.node, paid ? {
    ...profile, avoidModes: [...(profile.avoidModes ?? []), "elevator", "escalator"],
    extraClosedEdgeIds: [...(profile.extraClosedEdgeIds ?? []),
      ...bundle.edges.filter(e => e.mode === "gate" && !allowedGate(e.id)).map(e => e.id)],
  } : { ...profile, fare: "unpaid_only" });
  if (!route.ok || route.steps.some(s => s.waitSeconds || !["stairs", "walk", "gate"].includes(s.mode) ||
      (s.mode === "gate" && !allowedGate(s.edgeId))) ||
      route.steps.filter(s => s.mode === "gate").length !== Number(crossing) || route.crossesFareBoundary !== crossing) return null;
  const nav = scene.navmeshRoutePaths();
  const edges = nav && { ...nav.edges };
  if (!edges && !(origin === centralStart.poiId && poiId === "exit-35")) return null;
  for (const step of route.steps) {
    if (!edges) break;
    if (!step.edgeId.startsWith("rail:jr:")) {
      if (!fitCentralExit(edges, step.edgeId)) return null;
      continue;
    }
    if (!paid) return null;
    if (edges[step.edgeId]) continue;
    const edge = bundle.edges.find(e => e.id === step.edgeId);
    if (!edge?.geometry || edge.geometry.some(p => p.z === null)) return null;
    const forward = edge.geometry.map((p): [number, number, number] => [p.x, p.y, p.z!]);
    edges[step.edgeId] = { forward, reverse: forward.slice().reverse() };
  }
  const points = routePolyline(bundle, route, scene.connectorRoutePaths(), edges, nav?.joins);
  if (points.length < 2 || points.some(p => p.sceneGap || p.suspectPolyline)) return null;
  for (const [stop, i] of [[from, 0], [to, points.length - 1]] as const) {
    const anchor = bundle.nodes.find(n => n.id === stop.node)?.position, end = points[i]!;
    if (!anchor || anchor.z === null || Math.hypot(end.x - anchor.x, end.y - anchor.y) > .3 ||
        Math.abs(end.z - anchor.z) > .2) return null;
    if (stop.id === centralStart.poiId) points[i] = { ...end, x: anchor.x, y: anchor.y - 1.3 };
  }
  // Keep the swept public bake. Sample only the unbaked JR section and
  // its public approach at runtime, never every exit while listing distances.
  if (!measureOnly && paid) {
    const isApproach = (i: number) => {
      const id = route.steps[points[i]!.stepIndex]?.edgeId;
      return id?.startsWith("rail:jr:") || id === "g_jr_c2__c_g2" || id === "c_mid__g_jr_c1" ||
        id === "g_jr_n__n_jr" || id === "sp_m__g_jr_s";
    };
    let start = 0, end = points.length - 1;
    while (start < end && !isApproach(start + 1)) start++;
    while (end > start && !isApproach(end)) end--;
    if (start === end) return null;
    const sampled = scene.previewWalkLeg(points[start]!, points.slice(start + 1, end + 1));
    const last = sampled?.at(-1);
    if (!sampled || !last || Math.abs(last.z - points[end]!.z) > .25) return null;
    return { points: [...points.slice(0, start + 1), ...sampled, ...points.slice(end + 1)], route };
  }
  return { points, route };
}
