// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { expect, it } from "vitest";
import { parseStationFiles } from "@gteki/schema";
import { createRouter, type RouteProfile } from "@gteki/navigation";
import manifest from "../../../../stations/ikebukuro/gteki/station.json";
import graph from "../../../../stations/ikebukuro/gteki/graph.json";
import pois from "../../../../stations/ikebukuro/gteki/pois.json";
import tenants from "../../../../stations/ikebukuro/gteki/tenants.json";
import { navmeshPaths, previewBundle } from "../../../../stations/ikebukuro/gteki/scene.ts";
import { ikebukuroTrips } from "./ikebukuroTrips.ts";
import { centralJunctions } from "./centralJunctions.ts";
import { centralHalls, jrWalkGates, planAquarium, planSeibuWalk, planCentralWalk, planPassage, planSunshineWalk, sunshineBridge, sunshineEntry, sunshineWest } from "./centralWalk.ts";
import { passageMap } from "../../../../stations/ikebukuro/scene/sunshine-passage-plan.ts";
import { currentFloorId } from "./minimapGeometry.ts";
import { canGuideListing, findTenants, rowTitle } from "./storeAtlasPanel.ts";
import { loadStoreAtlas } from "../explorer/storeAtlas.ts";
import { storeGateOptions } from "../explorer/storeGates.ts";

const parsed = parseStationFiles(manifest, graph, pois, tenants);
if (!parsed.ok) throw new Error(JSON.stringify(parsed.issues));
const base = parsed.bundle, bundle = await previewBundle(base), router = createRouter(bundle);
const { lines, stores, exits } = await ikebukuroTrips(base, bundle);
const faces = lines.flatMap(l => l.faces);
const publicStops = [...lines, ...stores].flatMap(l => l.approaches);
const profile: RouteProfile = { fare: "ticketed", stepFree: false };
const nav = await navmeshPaths();
const scene = {
  navmeshRoutePaths: () => nav, connectorRoutePaths: () => new Map(),
  previewWalkLeg: (_start: import("@gteki/navigation").PolylinePoint, path: readonly import("@gteki/navigation").PolylinePoint[]) => path.slice(),
};
const plan = (id: string, back = false, options = profile) => planCentralWalk(bundle, router, options, id, back, scene);

it("stops beyond the five-way crossing and retraces the same preview street without opening public access", () => {
  const out = planSunshineWalk(bundle, router, profile, false, scene)!;
  const xyz = ({ x, y, z }: { x: number; y: number; z: number }) => [x, y, z];
  expect(out.points.at(-1)).toMatchObject({ x: 255, y: -17, z: 31.6 });
  expect(out.points.map(xyz)).toContainEqual([218, -27, 31.6]);
  expect(planSunshineWalk(bundle, router, profile, true, scene)!.points.map(xyz)).toEqual(out.points.map(xyz).reverse());
  expect(plan(sunshineEntry.poiId)).toBeNull();
  for (const back of [true, false]) {
    expect(planSunshineWalk(base, createRouter(base), profile, back, scene)).toBeNull();
    expect(planSunshineWalk(bundle, router, profile, back, { previewWalkLeg: () => null })).toBeNull();
    for (const step of out.route.steps) {
      expect(planSunshineWalk(bundle, router, { ...profile, extraClosedEdgeIds: [step.edgeId] }, back, scene)).toBeNull();
    }
    expect(planSunshineWalk(bundle, router, { ...profile, hours: "require_known" }, back, scene)).toBeNull();
  }
});

it("hands off on the same feet, stops under the west lip and respects every street restriction on return", () => {
  const entry = planSunshineWalk(bundle, router, profile, false, scene)!.points.at(-1)!;
  const out = planSunshineWalk(bundle, router, profile, false, scene, "shops")!;
  const xyz = ({ x, y, z }: { x: number; y: number; z: number }) => [x, y, z];
  expect(out.points.map(xyz)).toEqual([xyz(entry), [351, 11, 31.6], [470, 53, 31.6], [480.53, 56.51, 31.6]]);
  expect(out.route.profile.fare).toBe("unpaid_only");
  expect(planSunshineWalk(bundle, router, profile, true, scene, "shops")!.points.map(xyz)).toEqual(out.points.map(xyz).reverse());
  expect(plan(sunshineBridge.poiId)).toBeNull();
  for (const back of [true, false]) {
    expect(planSunshineWalk(base, createRouter(base), profile, back, scene, "shops")).toBeNull();
    expect(planSunshineWalk(bundle, router, profile, back, { previewWalkLeg: () => null }, "shops")).toBeNull();
    for (const step of out.route.steps) {
      expect(planSunshineWalk(bundle, router, { ...profile, extraClosedEdgeIds: [step.edgeId] }, back, scene, "shops")).toBeNull();
    }
    expect(planSunshineWalk(bundle, router, { ...profile, hours: "require_known" }, back, scene, "shops")).toBeNull();
  }
});

it("rehearses the B1 passage both ways on a separate model, with the same street handoff and restricted access", () => {
  const street = planSunshineWalk(bundle, router, profile, false, scene, "shops")!;
  const out = planPassage(bundle, router, profile, false, scene)!;
  const xyz = ({ x, y, z }: { x: number; y: number; z: number }) => [x, y, z];
  expect(xyz(out.points[0]!)).toEqual(xyz(street.points.at(-1)!));
  expect(out.points.at(-1)).toMatchObject({ x: 584, y: 29, z: 27.1, floorId: "sunshine-passage-b1" });
  expect(out.route).toMatchObject({ synthetic: true, floorChanges: 1, crossesFareBoundary: false });
  expect(out.route.steps.filter(s => s.mode === "escalator")).toHaveLength(1);
  expect(planPassage(bundle, router, profile, true, scene)!.points.map(xyz)).toEqual(out.points.map(xyz).reverse());
  expect(passageMap(base)).toBe(base);
  expect(currentFloorId(passageMap(bundle), 27.1, 512, 29)).toBe("sunshine-passage-b1");
  expect(currentFloorId(passageMap(bundle), 31.6, 512, 29)).toBe("street");
  expect(bundle.nodes.some(n => out.route.nodeIds.includes(n.id))).toBe(false);
  expect(plan(sunshineWest.poiId)).toBeNull();
  for (const back of [true, false]) {
    expect(planPassage(base, createRouter(base), profile, back, scene)).toBeNull();
    expect(planPassage(bundle, router, profile, back, { previewWalkLeg: () => null })).toBeNull();
    for (const p of [{ stepFree: true }, { hours: "require_known" as const }, { avoidModes: ["escalator" as const] },
      ...[...out.route.steps, street.route.steps.at(-1)!].map(s => ({ extraClosedEdgeIds: [s.edgeId] }))])
      expect(planPassage(bundle, router, { ...profile, ...p }, back, scene)).toBeNull();
  }
});

it("continues at the desk onto the existing B1 plaza walk without adding a station shortcut", () => {
  const west = planPassage(bundle, router, profile, false, scene)!.points.at(-1)!;
  const out = planPassage(bundle, router, profile, false, scene, true)!;
  const xyz = ({ x, y, z }: { x: number; y: number; z: number }) => [x,y,z];
  expect(xyz(out.points[0]!)).toEqual(xyz(west));
  expect(out.route).toMatchObject({ synthetic: true, floorChanges: 0, crossesFareBoundary: false });
  expect(out.route.nodeIds.at(-1)).toBe("depato-sunshine-city-alpa-B1-fountain-audience");
  expect(out.points.every(p => p.floorId === "depato-sunshine-city-alpa-B1-floor" && p.z === 27.1)).toBe(true);
  expect(planPassage(bundle,router,profile,true,scene,true)!.points.map(xyz)).toEqual(out.points.map(xyz).reverse());
  expect(bundle.nodes.some(n => n.id === "alpa-west")).toBe(false);
  expect(currentFloorId(passageMap(bundle),27.1,584,37.5)).toBe("depato-sunshine-city-alpa-B1-floor");
  for (const back of [true,false]) {
    expect(planPassage(base,createRouter(base),profile,back,scene,true)).toBeNull();
    expect(planPassage(bundle,router,profile,back,{previewWalkLeg:()=>null},true)).toBeNull();
    for (const p of [{stepFree:true},{hours:"require_known" as const},{avoidModes:["walk" as const]},
      ...out.route.steps.map(s=>({extraClosedEdgeIds:[s.edgeId]}))])
      expect(planPassage(bundle,router,{...profile,...p},back,scene,true)).toBeNull();
  }
});

it("keeps the six named B1 areas on public walking links, in both directions", () => {
  const places = centralHalls(base, bundle);
  expect(places.map(p => p.label.ja)).toEqual(["中央通路","北通路","南通路","東口（地下）","西口（地下）","西口（南）（地下）"]);
  for (const { poiId } of places) {
    const poi = base.pois.find(p => p.id === poiId)!;
    const target = base.nodes.find(n => n.id === poi.connectorNodeIds[0])!.position;
    const out = plan(poiId)!, back = plan(poiId, true)!;
    for (const leg of [out, back]) {
      expect(leg.route.profile.fare).toBe("unpaid_only");
      expect(leg.route.steps.every(s => s.mode === "walk" && !s.waitSeconds)).toBe(true);
    }
    expect(out.points.at(-1)).toMatchObject(target);
    expect(back.points[0]).toMatchObject(target);
    expect(back.points.at(-1)).toMatchObject({ x: -14, y: 70.2, z: 27.91 });
    expect(plan(poiId, false, { ...profile, hours: "require_known" })).toBeNull();
    expect(planCentralWalk(bundle, router, profile, poiId, true, { ...scene, navmeshRoutePaths: () => null })).toBeNull();
  }
});

it("rejects a different B1 junction, floor, location, paid side or unrelated area", () => {
  const id = "west-exit-b1";
  for (const change of [{ connectorNodeIds: ["sw_h"] }, { floorId: "street" }, { paid: true }]) {
    const moved = { ...bundle, pois: bundle.pois.map(p => p.id === id ? { ...p, ...change } : p) };
    expect(centralHalls(base, moved).some(p => p.poiId === id)).toBe(false);
    expect(planCentralWalk(moved, router, profile, id, false, scene)).toBeNull();
  }
  const drift = { ...bundle, nodes: bundle.nodes.map(n => n.id === "w_c" ? { ...n, position: { ...n.position, x: -108 } } : n) };
  expect(centralHalls(base, drift)).toHaveLength(5);
  const other = { ...bundle, pois: bundle.pois.map(p => p.id === id ? { ...p, id: "another-area" } : p) };
  expect(planCentralWalk(other, router, profile, "another-area", false, scene)).toBeNull();
});

it("lets the walker stop inside B1 before every mapped upper exit and cross Orange Road both ways", () => {
  const stops = centralJunctions(base, bundle);
  expect(stops).toHaveLength(23);
  expect(stops.flatMap(s => s.codes).sort()).toEqual(exits.filter(e => e.stop?.exit === "top").map(e => e.code).sort());
  for (const { poiId, codes } of stops) {
    const node = poiId.slice(3);
    const out = plan(poiId)!, back = plan(poiId, true)!;
    expect(out.route.nodeIds.at(-1)).toBe(node);
    expect(back.route.nodeIds[0]).toBe(node);
    expect(out.route.crossesFareBoundary).toBe(false);
    expect(plan(poiId, false, { ...profile, hours: "require_known" })).toBeNull();
    for (const code of codes) {
      const leg = planCentralWalk(bundle, router, profile, "exit-" + code, false, scene, poiId)!;
      expect(leg.route.nodeIds).toEqual([node, "x" + code]);
      expect(leg.points[0]).toMatchObject({ x: out.points.at(-1)!.x, y: out.points.at(-1)!.y, z: out.points.at(-1)!.z });
      expect(planCentralWalk(bundle, router, { ...profile, stepFree: true }, "exit-" + code, false, scene, poiId)).toBeNull();
    }
  }
  for (const back of [false,true]) {
    const apple = plan("b1:n_west", back)!;
    expect(apple.route.steps.map(s => s.edgeId)).toContain("n_west__c_w");
    expect(apple.route.steps.every(s => s.mode === "walk")).toBe(true);
    const trip = planCentralWalk(bundle, router, profile, "b1:or_s", back, scene, "b1:or_n")!;
    expect(trip.route.steps.map(s => s.edgeId)).toEqual(["or_s__or_n"]);
    const detour = planCentralWalk(bundle, router, { ...profile, extraClosedEdgeIds: ["or_s__or_n"] }, "b1:or_s", back, scene, "b1:or_n");
    expect(detour?.route.steps.some(s => s.edgeId === "or_s__or_n")).not.toBe(true);
  }
});

it("hides a mismatched branch and refuses unverified, closed or reclassified landmark links", () => {
  for (const id of ["or_n", "b1:c_g2", "b1:jr-platform-6", "b1:x35", "b1:constructor"]) expect(plan(id)).toBeNull();
  for (const change of [{ paid: true }, { closed: true }, { verification: "unverified" as const },
    { crossesFareBoundary: true }, { to: "x26" }, { direction: "forward" as const }]) {
    const broken = { ...bundle, edges: bundle.edges.map(e => e.id === "e_low__x35" ? { ...e, ...change } : e) } as typeof bundle;
    expect(centralJunctions(base, broken).some(p => p.codes.includes("34"))).toBe(false);
    expect(planCentralWalk(broken, router, profile, "b1:e_low", false, scene)).toBeNull();
  }
  const shifted = { ...bundle, nodes: bundle.nodes.map(n => n.id === "or_n" ? { ...n, position: { ...n.position, x: 9 } } : n) };
  expect(centralJunctions(base, shifted).filter(p => p.poiId.startsWith("b1:or_"))).toHaveLength(0);
  for (const id of ["ne_j","x25"]) {
    const drift = { ...bundle, nodes: bundle.nodes.map(n => n.id === id ? { ...n, position: { ...n.position, x: 9 } } : n) };
    expect(centralJunctions(base, drift).some(p => p.codes.includes("26"))).toBe(false);
  }
});

it("keeps the numbered directory separate from the swept, unpaid round trips", () => {
  expect(new Set(exits.map(e => e.code)).size).toBe(57);
  expect(exits.filter(e => !e.stop)).toHaveLength(31);
  expect(exits.find(e => e.code === "C4")?.stop).toBeNull();
  expect(exits.filter(e => e.stop?.exit === "foot").map(e => e.code)).toEqual(["4", "13", "20c", "36"]);
  const original = JSON.stringify(nav);
  for (const { code, stop } of exits) {
    if (!stop) continue;
    const out = plan(stop.poiId), back = plan(stop.poiId, true);
    expect(out && back, code).toBeTruthy();
    expect(out!.route.profile.fare).toBe("unpaid_only");
    expect(back!.route.profile.fare).toBe("unpaid_only");
    const end = out!.points.at(-1)!, node = base.nodes.find(n => n.id === back!.route.nodeIds[0])!;
    if (code === "26") {
      expect(end).toMatchObject(node.position);
      const last = out!.points.slice(-4).map(p => p.z);
      expect(last).toEqual([31.73,31.9,32.07,32.246]);
    }
    expect(node.floorId).toBe(stop.exit === "foot" ? "b1" : "street");
    expect(Math.hypot(end.x-node.position.x, end.y-node.position.y, end.z-node.position.z!), code).toBeLessThan(.35);
    expect(back!.points[0]).toMatchObject({ x: end.x, y: end.y, z: end.z });
    expect(back!.points.at(-1)).toMatchObject({ x: -14, y: 70.2, z: 27.91 });
    expect(plan(stop.poiId, false, { ...profile, hours: "require_known" })).toBeNull();
    if (stop.exit === "top") expect(plan(stop.poiId, false, { ...profile, stepFree: true })).toBeNull();
  }
  expect(JSON.stringify(nav)).toBe(original);
});

it("rejects drift in the landing, connector, return bake or fitted window", async () => {
  const moved = { ...bundle, nodes: bundle.nodes.map(n => n.id === "x13f" ? { ...n, position: { ...n.position, z: 32 } } : n) };
  const misaligned = await ikebukuroTrips(base, moved);
  expect(misaligned.exits.find(e => e.code === "13")?.stop).toBeNull();
  expect(planCentralWalk(moved, router, profile, "exit-13", false, scene)).toBeNull();
  const id = "or_s__or_n";
  const original = nav!.edges[id]!;
  for (const edge of [{ forward: original.forward }, { ...original, reverse: original.reverse!.slice(1) },
    { ...original, suspectPolyline: true as const }]) {
    const changed = { ...nav!, edges: { ...nav!.edges, [id]: edge } };
    expect(planCentralWalk(bundle, router, profile, "exit-4", false, { ...scene, navmeshRoutePaths: () => changed })).toBeNull();
  }
  const next = structuredClone(nav!);
  const approach = next.edges.ne_j__x26!;
  approach.forward!.at(-2)![0] = approach.reverse![1]![0] = 102;
  for (const back of [false, true]) {
    expect(planCentralWalk(bundle, router, profile, "exit-26", back, { ...scene, navmeshRoutePaths: () => next })).toBeNull();
  }
});

it("only offers station directions from a matched, public main-building listing on a modeled floor", async () => {
  const preview = await loadStoreAtlas("ikebukuro", bundle, true);
  const esola = stores.find(s => s.id === "esola-ikebukuro")!.atlas;
  const hit = findTenants(esola, "Timberland")[0]!;
  expect(canGuideListing(esola, hit)).toBe(true);
  expect(canGuideListing(esola, { ...hit, index: -1 })).toBe(false);
  expect(canGuideListing(esola, { ...hit, source: "other" })).toBe(false);
  const seibu = preview.find(a => a.id === "seibu-ikebukuro")!;
  for (const q of ["無印良品", "DIOR BEAUTY"]) {
    expect(canGuideListing(seibu, findTenants(seibu, q)[0]!)).toBe(false);
  }
  for (const [name, level] of [["書籍館", "1F"], ["DOJINDO-PHARMACY", "2F"], ["TAX REFUND COUNTER", "2F"], ["IKEBUKURO COMMUNITY COLLEGE", "8F"]] as const) {
    const hits = findTenants(seibu, name).filter(h => h.source?.endsWith("/annex-bookstore"));
    expect(hits.map(h => h.level), name).toEqual([level]);
    expect(canGuideListing(seibu, hits[0]!)).toBe(false);
  }
  const restricted = structuredClone(esola);
  const inside = findTenants(restricted, "Timberland")[0]!;
  inside.tenant.paid = true;
  expect(canGuideListing(restricted, inside)).toBe(false);
});

it("keeps every platform face visible but separates illustrated paid access from missing coordinates", () => {
  expect(lines.map(l => l.code).sort()).toEqual(["F09", "JA12", "JS21", "JY13", "M25", "SI01", "TJ01", "Y09"]);
  expect(faces).toHaveLength(27);
  expect(new Set(faces.map(f => f.id)).size).toBe(27);
  expect(faces.filter(f => f.poiId).map(f => f.poiId).sort()).toEqual(Array.from({length: 8}, (_, i) => "jr-platform-" + (i+1)));
  expect(faces.filter(f => f.label.en.includes("Alighting only")).map(f => f.id)).toEqual(["seibu-platform-1", "seibu-platform-4", "seibu-platform-6"]);
  expect(faces.find(f => f.id === "tobu-tj-platform-5")?.label.en).toContain("TJ Liner");
  expect(faces.find(f => f.id === "metro-f09-platform-5")?.label.en).toContain("Shibuya");
  expect(lines.find(l => l.code === "TJ01")!.approaches[0]?.label.en).toContain("Passage");
});

it("keeps 14 public sign names separate from paid transfers and navigation endpoints", () => {
  const signs = (code: string) => lines.find(l => l.code === code)!.signs;
  expect(lines.flatMap(l => l.signs)).toHaveLength(14);
  expect(signs("M25").map(s => s.ja)).toEqual(["中央通路西改札", "中央通路中央改札", "中央通路東改札"]);
  expect(signs("Y09").map(s => s.en)).toEqual(["South Passage · West Gate", "South Passage · East Gate"]);
  expect(signs("F09").map(s => s.en)).toEqual(["West Passage · West Gate", "West Passage · East Gate"]);
  expect(signs("SI01").map(s => s.ja)).toEqual(["1F改札口", "B1F改札口", "西武南口改札"]);
  expect(signs("TJ01").map(s => s.en)).toEqual(["Central Gate 1", "Central Gate 2", "North Gate", "South Gate"]);
  for (const line of lines.filter(l => l.signs.length)) {
    for (const sign of line.signs) {
      expect(Object.keys(sign).sort()).toEqual(["en", "ja"]);
      expect(sign.en.trim().length).toBeGreaterThan(0);
    }
    expect(line.approaches.map(a => a.poiId)).toEqual(line.code === "TJ01" ? ["b1:c_w"] : []);
  }
});

it("matches the public handoffs and never treats the preview sidewalks as public routes", () => {
  const ids = (id: string) => stores.find(s => s.id === id)!.approaches.map(a => a.poiId).sort();
  expect(stores).toHaveLength(6);
  expect(ids("ikebukuro-parco")).toEqual(["exit-22"]);
  expect(ids("ikebukuro-pparco")).toEqual(["exit-22"]);
  expect(ids("esola-ikebukuro")).toEqual(["jr-south-gate"]);
  expect(ids("tobu-ikebukuro")).toEqual(["jr-central-gate-1", "jr-central-gate-2", "jr-north-gate", "jr-south-gate"]);
  for (const id of ["seibu-ikebukuro", "lumine-ikebukuro"]) expect(ids(id)).toEqual(["jr-south-gate"]);
});

it("names Exit 5 for Esola in the shopping list and the store atlas, and ends any offered walk at the same unpaid place (#2361)", async () => {
  const listed = stores.find(s => s.id === "esola-ikebukuro")!;
  expect(listed.namedExit).toEqual({ poiId: "exit-5", label: { ja: "5番出口", en: "Exit 5" } });
  for (const [live, next] of [[base, false], [bundle, true]] as const) {
    const atlas = (await loadStoreAtlas("ikebukuro", live, next)).find(s => s.id === "esola-ikebukuro")!;
    expect(atlas.namedExitPoiId).toBe(listed.namedExit!.poiId);
    // No exit walk on either screen; the store itself is tied to the JR South Gate, as LUMINE is.
    expect(atlas.exitPoiId).toBeNull();
    expect(live.pois.find(p => p.id === atlas.poiId)!.connectorNodeIds).toEqual(["g_jr_s"]);
    // The floor guide's gates are the shopping list's whole offer. The app reads them from the public bundle in both modes.
    const gates = storeGateOptions("ikebukuro", base, "esola-ikebukuro").map(g => g.poiId);
    expect(gates).toEqual(["jr-south-gate"]);
    expect(listed.approaches.map(a => a.poiId)).toEqual(gates);
    for (const id of gates) {
      const { route } = plan(id)!;
      expect(route.nodeIds.at(-1)).toBe(live.pois.find(p => p.id === id)!.connectorNodeIds[0]);
      expect(route.profile.fare).toBe("unpaid_only");
      expect(route.crossesFareBoundary).toBe(false);
    }
  }
});

it("can reopen the same directory rows in the preview, including the unmodeled Seibu annex", async () => {
  const preview = await loadStoreAtlas("ikebukuro", bundle, true);
  const search = (query: string) => stores.flatMap(({ atlas }) => findTenants(atlas, query));
  const listings = stores.flatMap(({ atlas }) => (atlas.directoryFloors ?? atlas.floors).flatMap(f => f.tenants));
  // The same GAP counter appears twice on the Tobu 2F source row.
  expect(search("gap").filter(h => h.storeId === "tobu-ikebukuro" && h.tenant.zone === "11番地" && h.level === "2F")).toHaveLength(1);
  expect(listings).toHaveLength(1569);
  for (const { atlas } of stores) {
    const target = preview.find(s => s.id === atlas.id)!;
    const rows = (s: typeof atlas) => (s.directoryFloors ?? s.floors).map(({ level, source, tenants }) => ({ level, source, tenants }));
    expect(rows(atlas)).toEqual(rows(target));
  }
  expect(search("ＳｔａｒＢｕｃｋｓ").map(h => h.storeId + "/" + h.level).sort()).toEqual([
    "lumine-ikebukuro/2F", "lumine-ikebukuro/9F", "tobu-ikebukuro/7F",
  ]);
  const muji = search("無印良品").find(h => h.storeId === "seibu-ikebukuro")!;
  expect(muji.level).toBe("1F");
  expect(rowTitle(preview.find(a => a.id === muji.storeId)!, muji.row, "en")).toBe("Annex 1F");
  expect(search(" 　 ").length).toBe(0);
});

it("routes every offered stop both ways, respecting ticket, hours and access restrictions", () => {
  const ids = new Set([...publicStops.map(s => s.poiId), "exit-35", ...faces.flatMap(f => f.poiId ?? [])]);
  for (const id of ids) {
    const paid = id.startsWith("jr-platform-");
    const out = plan(id), back = plan(id, true);
    for (const trip of [out, back]) {
      expect(trip, id).not.toBeNull();
      expect(trip!.route.steps.filter(s => s.mode === "gate"), id).toHaveLength(paid ? 1 : 0);
      expect(trip!.route.profile.fare).toBe(paid ? "ticketed" : "unpaid_only");
      expect(trip!.points.every(p => !p.sceneGap && !p.suspectPolyline)).toBe(true);
    }
    // Baked ground heights are in centimetres, while graph coordinates include millimetres.
    const end = out!.points.at(-1)!, target = bundle.nodes.find(n => n.id === back!.route.nodeIds[0])!.position;
    // Exit 35's baked landing is inset from the source anchor at the street edge.
    if (id === "exit-35") expect(end).toMatchObject({ x: 153.85, y: 18.62, z: 31.27 });
    else expect(end).toMatchObject({ x: target.x, y: target.y });
    expect(end.z).toBeCloseTo(target.z!, 2);
    expect(back!.points[0]).toMatchObject({ x: end.x, y: end.y, z: end.z });
    expect(out!.points[0]).toMatchObject({ x: -14, y: 70.2, z: 27.91 });
    expect(back!.points.at(-1)).toMatchObject({ x: -14, y: 70.2, z: 27.91 });
    if (paid) expect(plan(id, false, { ...profile, fare: "unpaid_only" })).toBeNull();
    expect(plan(id, false, { ...profile, hours: "require_known" })).toBeNull();
  }
  expect(plan("exit-35", false, { ...profile, stepFree: true })).toBeNull();
  expect(plan("metro-m25-platform-1")).toBeNull();
  expect(plan("shop-ikb-parco")).toBeNull();
});

it("rejects missing public paths and a blocked or unbuilt JR leg", () => {
  const face = "jr-platform-6";
  expect(planCentralWalk(bundle, router, profile, face, false, { ...scene, previewWalkLeg: () => null })).toBeNull();
  expect(planCentralWalk(bundle, router, profile, face, true, {
    ...scene, navmeshRoutePaths: () => ({ ...nav!, edges: {} }),
  })).toBeNull();
});

it("routes between arrivals in both directions without a fare shortcut or a detour to the opening pose", () => {
  const ids = [...new Set(["c_g2", ...centralHalls(base, bundle).map(h => h.poiId),
    ...centralJunctions(base, bundle).map(h => h.poiId),
    ...exits.flatMap(e => e.stop ? [e.stop.poiId] : []), ...lines.flatMap(l => l.approaches.map(a => a.poiId)),
    ...faces.flatMap(f => f.poiId ? [f.poiId] : [])])];
  expect(ids).toHaveLength(68);
  const jr = (id: string) => id.startsWith("jr-platform-");
  const starts = new Map<string, number[]>();
  for (const a of ids) for (const b of ids) {
    const leg = planCentralWalk(bundle, router, profile, b, false, scene, a);
    if (a === b) { expect(leg).toBeNull(); continue; }
    if (!leg) throw new Error(a + " → " + b);
    const { steps, crossesFareBoundary, profile: used } = leg.route;
    const crossing = jr(a) !== jr(b);
    expect(used.fare).toBe(jr(a) || jr(b) ? "ticketed" : "unpaid_only");
    expect(crossesFareBoundary).toBe(crossing);
    const gates = steps.filter(s => s.mode === "gate");
    expect(gates).toHaveLength(crossing ? 1 : 0);
    if (crossing) expect(jrWalkGates.has(gates[0]!.edgeId)).toBe(true);
    for (const [id, point] of [[a, leg.points[0]!], [b, leg.points.at(-1)!]] as const) {
      const pos = [point.x, point.y, point.z];
      if (starts.has(id)) expect(pos, id).toEqual(starts.get(id));
      else starts.set(id, pos);
    }
  }
  const direct = planCentralWalk(bundle, router, profile, "exit-35", false, scene, "east-exit-b1")!;
  expect(direct.route.nodeIds).not.toContain("c_g2");
  expect(direct.route.nodeIds[0]).toBe("c_e2");
}, 20_000);

it("uses the nearer JR gate for an onward journey and reroutes when it closes", () => {
  for (const [id, gate] of [["exit-22", "jr-north-paid"], ["exit-4", "jr-south-paid"],
    ["jr-central-gate-1", "jr-central-1-paid"], ["exit-35", "jr-central-2-paid"]] as const) {
    for (const back of [false, true]) {
      const trip = (p: RouteProfile) => planCentralWalk(bundle, router, p, id, back, scene, "jr-platform-6");
      const crossing = trip(profile)!.route.steps.find(s => s.mode === "gate")!;
      expect(crossing.edgeId).toMatch(new RegExp("__" + gate + "$"));
      const detour = trip({ ...profile, extraClosedEdgeIds: [crossing.edgeId] })!;
      expect(detour.route.steps.some(s => s.edgeId === crossing.edgeId)).toBe(false);
      expect(detour.route.steps.filter(s => s.mode === "gate")).toHaveLength(1);
    }
  }
});

it("keeps the opening journey at Central 2 even when a different gate would still work", () => {
  const crossing = "rail:jr:g_jr_c2__jr-central-2-paid";
  const closed = { ...profile, extraClosedEdgeIds: [crossing] };
  for (const { poiId } of faces) {
    if (!poiId) continue;
    for (const back of [false, true]) {
      expect(plan(poiId, back)!.route.steps.find(s => s.mode === "gate")?.edgeId).toBe(crossing);
      expect(plan(poiId, back, closed)).toBeNull();
      expect(planCentralWalk(bundle, router, closed, poiId, back, scene, "north-passage")).not.toBeNull();
    }
  }
});

it("fails closed on a changed profile, inaccessible crossing, blocked floor or unsupported starting point", () => {
  const from = "jr-platform-6", to = "exit-35";
  for (const p of [{ fare: "unpaid_only" }, { stepFree: true }, { hours: "require_known" },
    { avoidModes: ["stairs"] }, { extraClosedEdgeIds: [...jrWalkGates.keys()] }] as const) {
    for (const back of [false,true]) {
      expect(planCentralWalk(bundle, router, { ...profile, ...p } as RouteProfile, to, back, scene, from)).toBeNull();
    }
  }
  for (const id of ["exit-C4", "shop-ikb-isp", "metro-m25-platform-1", "x35"]) {
    expect(planCentralWalk(bundle, router, profile, to, false, scene, id)).toBeNull();
  }
  const blocked = { ...scene, previewWalkLeg: () => null };
  expect(planCentralWalk(bundle, router, profile, to, false, blocked, "exit-4")).not.toBeNull();
  expect(planCentralWalk(bundle, router, profile, to, false, blocked, from)).toBeNull();
  expect(planCentralWalk(bundle, router, profile, to, false, blocked, from, true)).not.toBeNull();
});

it("offers ISP only at the common B1 stair foot with its documented station tie", async () => {
  expect((await ikebukuroTrips(base, bundle)).isp).toMatchObject({ poiId: "exit-36", exit: "foot" });
  for (const change of [{ connectorNodeIds: ["x4f"] }, { floorId: "street" }, { paid: true }, { evidence: { ...base.pois[0]!.evidence, sourceIds: [] } }]) {
    const moved = { ...bundle, pois: bundle.pois.map(p => p.id === "shop-ikb-isp" ? { ...p, ...change } : p) };
    expect((await ikebukuroTrips(base, moved)).isp).toBeNull();
  }
});

it("keeps the Aquarium rehearsal on opposite escalators, the dedicated 1F car and the pre-admission side", () => {
  const out = planAquarium(bundle, profile, false, scene)!;
  const back = planAquarium(bundle, profile, true, scene)!;
  expect(out.points[0]).toMatchObject({x:678.655,y:-54.84,z:27.1});
  expect(back.ride.beyond.at(-1)).toMatchObject({x:678.655,y:-54.84,z:27.1});
  expect(out.ride.beyond.at(-1)).toMatchObject({x:795,y:-40,z:79.6});
  expect(back.points[0]).toMatchObject({x:795,y:-40,z:79.6});
  expect(out.ride.id).toMatch(/-1F-lift-1$/);
  expect(back.ride.id).toMatch(/-10F-lift-1$/);
  expect(out.route.steps.find(s=>s.mode==="escalator")?.fromNodeId).toMatch(/-B1-takeoff$/);
  expect(back.route.steps.find(s=>s.mode==="escalator")?.fromNodeId).toMatch(/-1F-down-start$/);
  for (const [reverse,leg] of [[false,out],[true,back]] as const) {
    expect(leg.route).toMatchObject({synthetic:true,crossesFareBoundary:false});
    for (const step of leg.route.steps) {
      expect(planAquarium(bundle,{...profile,extraClosedEdgeIds:[step.edgeId]},reverse,scene)).toBeNull();
    }
    expect(planAquarium(base,profile,reverse,scene)).toBeNull();
    expect(planAquarium(bundle,{...profile,stepFree:true},reverse,scene)).toBeNull();
    expect(planAquarium(bundle,{...profile,hours:"require_known"},reverse,scene)).toBeNull();
    expect(planAquarium(bundle,profile,reverse,{previewWalkLeg:()=>null})).toBeNull();
    expect(planAquarium(bundle,profile,reverse,{previewWalkLeg:(p,rest)=>p.z===79.6 ? null : rest.slice()})).toBeNull();
  }
  expect(bundle.nodes.some(n=>n.id==="aquarium-entrance")).toBe(false);
  expect(currentFloorId(passageMap(bundle),79.6,795,-40)).toMatch(/-10F-floor$/);
});

it("joins South Passage to the Seibu Annex only in a reversible B1 simulation", () => {
  const to = planSeibuWalk(bundle, profile, false, scene);
  const back = planSeibuWalk(bundle, profile, true, scene);
  const at = plan("south-passage")!.points.at(-1)!;
  expect(to?.points[0]).toMatchObject({x:at.x, y:at.y, z:at.z});
  expect(to?.points.at(-1)?.y).toBeLessThan(-220);
  expect(to?.route.synthetic).toBe(true);
  expect(back?.route.nodeIds).toEqual(to!.route.nodeIds.slice().reverse());
  expect(bundle.nodes.some(n => n.id === to!.route.nodeIds.at(-1))).toBe(false);
  for (const reverse of [false,true]) {
    expect(planSeibuWalk(base, profile, reverse, scene)).toBeNull();
    expect(planSeibuWalk(bundle, {...profile, stepFree:true}, reverse, scene)).toBeNull();
    expect(planSeibuWalk(bundle, {...profile, hours:"require_known"}, reverse, scene)).toBeNull();
    expect(planSeibuWalk(bundle, {...profile, extraClosedEdgeIds:[to!.route.steps[0]!.edgeId]}, reverse, scene)).toBeNull();
    expect(planSeibuWalk(bundle, profile, reverse, {previewWalkLeg:()=>null})).toBeNull();
    expect(planSeibuWalk(bundle, profile, reverse, {previewWalkLeg:(_,path)=>path.map(p=>({...p,z:32.2}))})).toBeNull();
  }
});
