// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { describe, expect, it } from "vitest";
import { parseStationFiles, type StationBundle } from "@gteki/schema";
import manifest from "../../../../stations/ikebukuro/gteki/station.json";
import graph from "../../../../stations/ikebukuro/gteki/graph.json";
import pois from "../../../../stations/ikebukuro/gteki/pois.json";
import tenants from "../../../../stations/ikebukuro/gteki/tenants.json";
import { previewBundle } from "../../../../stations/ikebukuro/gteki/scene.ts";
import { centralJunctions, junctionNode } from "./centralJunctions.ts";

const parsed = parseStationFiles(manifest, graph, pois, tenants);
if (!parsed.ok) throw new Error(JSON.stringify(parsed.issues));
const base = parsed.bundle, live = await previewBundle(base);

const westStops = ["b1:n_west", "b1:c_w", "b1:w_cj", "b1:w_13j", "b1:w_w"];
type Edge = StationBundle["edges"][number];
type Node = StationBundle["nodes"][number];
const edge = (b: StationBundle, id: string, f: (e: Edge) => Edge) =>
  ({ ...b, edges: b.edges.map(e => e.id === id ? f(e) : e) }) as StationBundle;
const node = (b: StationBundle, id: string, f: (n: Node) => Node) =>
  ({ ...b, nodes: b.nodes.map(n => n.id === id ? f(n) : n) }) as StationBundle;
const ids = (b: StationBundle, l: StationBundle = live) => centralJunctions(b, l).map(s => s.poiId);
const shown = ids(base);
const without = (hidden: string[]) => shown.filter(id => !hidden.includes(id));
const dropSource = (source: string) => (e: Edge) =>
  ({ ...e, accessEvidence: { ...e.accessEvidence!, sourceIds: e.accessEvidence!.sourceIds.filter(s => s !== source) } });

// Which of the five stops rely on each public walk edge.
const links: [string, string[]][] = [
  ["n_west__c_w", ["b1:n_west"]],
  ["n_jr__n_west", ["b1:n_west"]],
  ["n_west__n_20", ["b1:n_west"]],
  ["c_w__or_n", ["b1:c_w"]],
  ["c_w__w_c", ["b1:c_w"]],
  ["w_c__w_cj", ["b1:w_cj"]],
  ["sw_h__w_cj", ["b1:w_cj"]],
  ["w_cj__w_13j", ["b1:w_cj", "b1:w_13j"]],
  ["w_13j__w_w", ["b1:w_13j", "b1:w_w"]],
  ["w_13j__x13f", ["b1:w_13j"]],
  ["w_w__w_nw", ["b1:w_w"]],
];

describe("west B1 junction stops", () => {
  it("lists the five neutral stops on the measured anchors in both bundles", () => {
    const stops = centralJunctions(base, live).filter(s => westStops.includes(s.poiId));
    expect(stops.map(s => s.poiId)).toEqual(westStops);
    expect(stops.map(s => s.label.en)).toEqual([
      "Apple Road · North Passage end", "Central Passage · west side", "West Exit hall · south junction",
      "West Exit hall · junction for Exit 13", "West Exit hall · west side",
    ]);
    expect(stops.map(s => s.label.ja)).toEqual([
      "アップルロード・北通路側", "中央通路・西側", "西口（地下）・南側の分岐", "西口（地下）・13番出口方面の分岐", "西口（地下）・西側",
    ]);
    for (const stop of stops) {
      expect(stop).toMatchObject({ hall: true, codes: [] });
      expect(stop).not.toHaveProperty("exit");
      const a = junctionNode(base, stop.poiId)!, b = junctionNode(live, stop.poiId)!;
      expect(a.id).toBe(stop.poiId.slice(3));
      expect(a).toMatchObject({ kind: "junction", floorId: "b1" });
      expect(b.position).toEqual(a.position);
      expect(a.position.z).not.toBeNull();
    }
    // The existing junctions are untouched.
    expect(shown.filter(id => !westStops.includes(id))).toHaveLength(18);
  });

  it("hides exactly the stops whose public walk edge stops being a verified unpaid two-way link", () => {
    const changes: Partial<Edge>[] = [
      { paid: true }, { closed: true }, { verification: "unverified" }, { crossesFareBoundary: true },
      { direction: "forward" }, { mode: "stairs" },
    ];
    for (const [id, hidden] of links) {
      expect(base.edges.find(e => e.id === id)).toBeDefined();
      for (const change of changes) {
        const broken = edge(live, id, e => ({ ...e, ...change }) as Edge);
        expect(ids(base, broken), id + " " + JSON.stringify(change)).toEqual(without(hidden));
        for (const stop of hidden) expect(junctionNode(broken, stop)).toBeUndefined();
      }
      const reversed = edge(base, id, e => ({ ...e, from: e.to, to: e.from }));
      expect(ids(reversed), id + " reversed").toEqual(without(hidden));
      const gone = { ...live, edges: live.edges.filter(e => e.id !== id) };
      expect(ids(base, gone), id + " removed").toEqual(without(hidden));
      const flat = edge(live, id, e => ({ ...e, geometryEvidence: { ...e.geometryEvidence!, sourceIds: [] } }));
      expect(ids(base, flat), id + " unmeasured").toEqual(without(hidden));
      expect(ids(base, edge(live, id, dropSource("toshima-underground-guide-2022"))), id + " unread").toEqual(without(hidden));
    }
  });

  it("guards the Central Passage link by its own papers, not Orange Road's", () => {
    const cw = base.edges.find(e => e.id === "c_w__or_n")!, or = base.edges.find(e => e.id === "or_s__or_n")!;
    expect(cw.accessEvidence!.sourceIds).not.toContain("toshima-guide-2025-ja");
    expect(or.accessEvidence!.sourceIds).toContain("toshima-guide-2025-ja");
    expect(ids(base, edge(live, "c_w__or_n", dropSource("tokyometro-ikebukuro-yardmap-2026-03"))))
      .toEqual(without(["b1:c_w"]));
    // Orange Road losing the 2025 guide hides its two ends but not the Central Passage stop.
    const orange = ids(base, edge(live, "or_s__or_n", dropSource("toshima-guide-2025-ja")));
    expect(orange).toEqual(without(["b1:or_n", "b1:or_s"]));
    expect(orange).toContain("b1:c_w");
    // The Exit 13 foot keeps its own map reading.
    expect(ids(base, edge(live, "w_13j__x13f", dropSource("tokyometro-ikebukuro-yardmap-2026-03"))))
      .toEqual(without(["b1:w_13j"]));
  });

  it("hides a stop when any adjacent anchor moves, changes floor or kind in either bundle", () => {
    const anchors: [string, string[]][] = [
      ["or_n", ["b1:or_n", "b1:or_s", "b1:c_w"]],
      ["c_w", ["b1:c_w", "b1:n_west"]],
      ["n_west", ["b1:n_west"]],
      ["n_jr", ["b1:n_west"]],
      ["n_20", ["b1:n_west"]],
      ["w_c", ["b1:c_w", "b1:w_cj"]],
      ["sw_h", ["b1:w_cj"]],
      ["w_cj", ["b1:w_cj", "b1:w_13j"]],
      ["w_13j", ["b1:w_cj", "b1:w_13j", "b1:w_w"]],
      ["x13f", ["b1:w_13j"]],
      ["w_w", ["b1:w_13j", "b1:w_w"]],
      ["w_nw", ["b1:w_w", "b1:w_nw"]],
    ];
    for (const [id, hidden] of anchors) {
      const moved = node(live, id, n => ({ ...n, position: { ...n.position, x: n.position.x + 1 } }));
      expect(ids(base, moved), id + " moved").toEqual(without(hidden));
      expect(ids(moved, base), id + " moved in base").toEqual(without(hidden));
      const westOnly = hidden.filter(h => westStops.includes(h));
      const lifted = node(live, id, n => ({ ...n, floorId: "street" }));
      for (const stop of westOnly) expect(ids(base, lifted), id + " floor").not.toContain(stop);
      const unknown = node(live, id, n => ({ ...n, position: { ...n.position, z: null } }));
      for (const stop of westOnly) expect(ids(base, unknown), id + " no height").not.toContain(stop);
    }
    const retyped = node(live, "x13f", n => ({ ...n, kind: "junction" }) as Node);
    expect(ids(base, retyped)).toEqual(without(["b1:w_13j"]));
    expect(ids(base, node(live, "w_w", n => ({ ...n, kind: "stair_end" }) as Node))).not.toContain("b1:w_w");
  });

  it("names Exit 13 only while its POI still ends at the measured stair foot", () => {
    const poi = (f: (p: StationBundle["pois"][number]) => StationBundle["pois"][number]) =>
      ({ ...live, pois: live.pois.map(p => p.id === "exit-13" ? f(p) : p) }) as StationBundle;
    for (const change of [{ paid: true }, { floorId: "street" }, { category: "shop" }, { connectorNodeIds: ["x13"] },
      { connectorNodeIds: ["x13f", "w_13j"] }]) {
      expect(ids(base, poi(p => ({ ...p, ...change }) as typeof p)), JSON.stringify(change)).toEqual(without(["b1:w_13j"]));
    }
    expect(ids(base, { ...live, pois: live.pois.filter(p => p.id !== "exit-13") })).toEqual(without(["b1:w_13j"]));
  });

  it("does not resolve unknown or unprefixed west keys", () => {
    for (const key of ["c_w", "w_cj", "b1:w_c", "b1:x13f", "b1:w_13", "b1:sw_h"]) expect(junctionNode(live, key)).toBeUndefined();
  });
});
