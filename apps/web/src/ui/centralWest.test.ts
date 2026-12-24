// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { expect, it } from "vitest";
import { parseStationFiles, type StationBundle } from "@gteki/schema";
import manifest from "../../../../stations/ikebukuro/gteki/station.json";
import graph from "../../../../stations/ikebukuro/gteki/graph.json";
import pois from "../../../../stations/ikebukuro/gteki/pois.json";
import tenants from "../../../../stations/ikebukuro/gteki/tenants.json";
import { previewBundle } from "../../../../stations/ikebukuro/gteki/scene.ts";
import { centralStart } from "./centralWalk.ts";
import { westStops } from "./centralWest.ts";

const parsed = parseStationFiles(manifest, graph, pois, tenants);
if (!parsed.ok) throw new Error(JSON.stringify(parsed.issues));
const base = parsed.bundle, live = await previewBundle(base);

type Edge = StationBundle["edges"][number];
type Node = StationBundle["nodes"][number];
type Poi = StationBundle["pois"][number];
type Change = (b: StationBundle) => StationBundle;
const edge = (id: string, f: (e: Edge) => object): Change => b =>
  ({ ...b, edges: b.edges.map(e => e.id === id ? { ...e, ...f(e) } : e) }) as StationBundle;
const node = (id: string, f: (n: Node) => object): Change => b =>
  ({ ...b, nodes: b.nodes.map(n => n.id === id ? { ...n, ...f(n) } : n) }) as StationBundle;
const poi = (id: string, f: (p: Poi) => object): Change => b =>
  ({ ...b, pois: b.pois.map(p => p.id === id ? { ...p, ...f(p) } : p) }) as StationBundle;

/** The strip disappears whole, whichever bundle carries the change. */
function hides(change: Change, why: string) {
  expect(westStops(base, change(live)), why + " in live").toEqual([]);
  expect(westStops(change(base), live), why + " in base").toEqual([]);
}

it("lists the west corridor in walking order", () => {
  const stops = westStops(base, live);
  expect(stops.map(s => s.poiId)).toEqual([
    "c_g2", "b1:c_w", "west-exit-b1", "b1:w_cj", "b1:w_13j", "exit-13", "b1:w_w",
  ]);
  expect(stops[0]).toBe(centralStart);
  expect(stops.filter(s => s.hope).map(s => s.poiId)).toEqual(["west-exit-b1"]);
  expect(stops.filter(s => s.exit)).toEqual([
    { poiId: "exit-13", label: { ja: "13番出口", en: "Exit 13" }, exit: "foot" },
  ]);
  for (const stop of stops) {
    for (const key of ["transfer", "store", "isp"]) expect(stop).not.toHaveProperty(key);
  }
});

it("hides the strip when either link from Central 2 to Orange Road is in doubt", () => {
  for (const id of ["c_mid__c_g2", "or_n__c_mid"]) {
    expect(base.edges.some(e => e.id === id)).toBe(true);
    for (const change of [
      { closed: true }, { paid: true }, { paid: null }, { crossesFareBoundary: true }, { crossesFareBoundary: null },
      { verification: "unverified" }, { direction: "forward" }, { mode: "stairs" }, { accessEvidence: null },
    ]) hides(edge(id, () => change), id + " " + JSON.stringify(change));
    hides(edge(id, e => ({ from: e.to, to: e.from })), id + " reversed");
    hides(edge(id, e => ({ geometryEvidence: { ...e.geometryEvidence, sourceIds: [] } })), id + " unmeasured");
    for (const source of ["toshima-underground-guide-2022", "tokyometro-ikebukuro-yardmap-2026-03"]) {
      hides(edge(id, e => ({ accessEvidence: { ...e.accessEvidence,
        sourceIds: e.accessEvidence!.sourceIds.filter(s => s !== source) } })), id + " without " + source);
    }
    hides(b => ({ ...b, edges: b.edges.filter(e => e.id !== id) }), id + " removed");
  }
});

it("hides the strip when any later link closes", () => {
  for (const id of ["c_w__or_n", "c_w__w_c", "w_c__w_cj", "w_cj__w_13j", "w_13j__x13f", "w_13j__w_w"]) {
    expect(base.edges.some(e => e.id === id)).toBe(true);
    hides(edge(id, () => ({ closed: true })), id);
  }
});

it("hides the strip when any anchor on the corridor drifts or loses its B1 height", () => {
  for (const id of ["c_g2", "c_mid", "or_n", "c_w", "w_c", "w_cj", "w_13j", "x13f", "w_w"]) {
    expect(base.nodes.some(n => n.id === id)).toBe(true);
    for (const axis of ["x", "y", "z"] as const) {
      hides(node(id, n => ({ position: { ...n.position, [axis]: n.position[axis]! + 1 } })), id + " " + axis);
    }
    hides(node(id, () => ({ floorId: "street" })), id + " floor");
    hides(node(id, () => ({ kind: "exit" })), id + " kind");
    // Unknown in both bundles is agreement, not evidence.
    const unknown = node(id, n => ({ position: { ...n.position, z: null } }));
    expect(westStops(unknown(base), unknown(live)), id + " no height").toEqual([]);
  }
});

it("hides the strip when the hall or the Exit 13 foot loses its public POI", () => {
  for (const id of ["west-exit-b1", "exit-13"]) {
    for (const change of [{ paid: true }, { paid: null }, { floorId: "street" }, { category: "shop" }, { connectorNodeIds: [] }]) {
      hides(poi(id, () => change), id + " " + JSON.stringify(change));
    }
    hides(b => ({ ...b, pois: b.pois.filter(p => p.id !== id) }), id + " removed");
  }
  hides(poi("exit-13", () => ({ connectorNodeIds: ["x13"] })), "exit-13 at street level");
});
