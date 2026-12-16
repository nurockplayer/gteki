// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { createRouter, routeBetween } from "@gteki/navigation";
import { parseStationFiles, type StationBundle } from "@gteki/schema";
import { describe, expect, it } from "vitest";
import graph from "../../../../stations/ikebukuro/gteki/graph.json";
import pois from "../../../../stations/ikebukuro/gteki/pois.json";
import manifest from "../../../../stations/ikebukuro/gteki/station.json";
import tenants from "../../../../stations/ikebukuro/gteki/tenants.json";
import { storeGateAccess } from "./storeGates.ts";

const ikebukuro = (): StationBundle => {
  const station = parseStationFiles(manifest, graph, pois, tenants);
  if (!station.ok) throw new Error("Ikebukuro station files failed validation");
  return station.bundle;
};
const expected = [
  ["seibu-ikebukuro", "jr-south-gate", "g_jr_s"],
  ["lumine-ikebukuro", "jr-south-gate", "g_jr_s"],
  ["esola-ikebukuro", "jr-south-gate", "g_jr_s"],
  ["tobu-ikebukuro", "jr-central-gate-2", "g_jr_c2"],
] as const;
const edit = (fn: (b: StationBundle) => void): StationBundle => { const b = structuredClone(ikebukuro()); fn(b); return b; };

describe("store gate access", () => {
  it.each(expected)("%s names %s with a source and bilingual advice", (store, poiId) => {
    const hit = storeGateAccess("ikebukuro", ikebukuro(), store)!;
    expect(hit.poiId).toBe(poiId);
    expect(hit.source).toMatch(/^https:\/\//);
    for (const t of [hit.name, hit.advice]) { expect(t.ja).not.toBe(""); expect(t.en).not.toBe(""); }
  });

  it.each(expected)("%s gate is reachable by unpaid verified walking from a public exit", (store, poiId, nodeId) => {
    const bundle = ikebukuro();
    const gate = bundle.pois.find(p => p.id === storeGateAccess("ikebukuro", bundle, store)!.poiId)!;
    expect(gate.connectorNodeIds).toEqual([nodeId]);
    const router = createRouter(bundle);
    const exit = bundle.pois.find(p => p.id === "exit-22")!;
    const route = routeBetween(router, { kind: "poi", poi: exit }, gate, { fare: "unpaid_only", stepFree: false });
    expect(route.ok).toBe(true);
    if (!route.ok) return;
    expect(route.nodeIds.at(-1)).toBe(nodeId);
    const used = new Set(route.steps.map(s => s.edgeId));
    for (const e of bundle.edges.filter(e => used.has(e.id))) {
      expect(e).toMatchObject({ verification: "verified", paid: false, crossesFareBoundary: false, closed: false });
    }
  });

  it("does not conflate Tobu with the JR South Gate", () => {
    expect(storeGateAccess("ikebukuro", ikebukuro(), "tobu-ikebukuro")!.poiId).not.toBe("jr-south-gate");
  });

  it("returns null for unknown stores, stations and prototype keys", () => {
    const b = ikebukuro();
    expect(storeGateAccess("ikebukuro", b, "ikebukuro-parco")).toBeNull();
    expect(storeGateAccess("ikebukuro", b, "__proto__")).toBeNull();
    expect(storeGateAccess("shinjuku", b, "seibu-ikebukuro")).toBeNull();
    expect(storeGateAccess("__proto__", b, "seibu-ikebukuro")).toBeNull();
    expect(storeGateAccess("ikebukuro", edit(x => { x.station.id = "shinjuku"; }), "seibu-ikebukuro")).toBeNull();
  });

  it.each([
    ["missing poi", (b: StationBundle) => { b.pois = b.pois.filter(p => p.id !== "jr-south-gate"); }],
    ["duplicate poi", (b: StationBundle) => { b.pois.push(structuredClone(b.pois.find(p => p.id === "jr-south-gate")!)); }],
    ["wrong category", (b: StationBundle) => { b.pois.find(p => p.id === "jr-south-gate")!.category = "exit"; }],
    ["paid gate", (b: StationBundle) => { b.pois.find(p => p.id === "jr-south-gate")!.paid = true; }],
    ["unknown paid", (b: StationBundle) => { b.pois.find(p => p.id === "jr-south-gate")!.paid = null; }],
    ["wrong node", (b: StationBundle) => { b.pois.find(p => p.id === "jr-south-gate")!.connectorNodeIds = ["g_jr_c2"]; }],
    ["two nodes", (b: StationBundle) => { b.pois.find(p => p.id === "jr-south-gate")!.connectorNodeIds = ["g_jr_s", "g_jr_c2"]; }],
    ["missing node", (b: StationBundle) => { b.nodes = b.nodes.filter(n => n.id !== "g_jr_s"); }],
    ["duplicate node", (b: StationBundle) => { b.nodes.push(structuredClone(b.nodes.find(n => n.id === "g_jr_s")!)); }],
    ["node not a gate", (b: StationBundle) => { b.nodes.find(n => n.id === "g_jr_s")!.kind = "junction"; }],
    ["unverified edge", (b: StationBundle) => { for (const e of b.edges) if (e.from === "g_jr_s" || e.to === "g_jr_s") e.verification = "geometry_only"; }],
    ["closed edge", (b: StationBundle) => { for (const e of b.edges) if (e.from === "g_jr_s" || e.to === "g_jr_s") e.closed = true; }],
    ["paid edge", (b: StationBundle) => { for (const e of b.edges) if (e.from === "g_jr_s" || e.to === "g_jr_s") e.paid = true; }],
    ["fare-crossing edge", (b: StationBundle) => { for (const e of b.edges) if (e.from === "g_jr_s" || e.to === "g_jr_s") e.crossesFareBoundary = true; }],
    ["no edge", (b: StationBundle) => { b.edges = b.edges.filter(e => e.from !== "g_jr_s" && e.to !== "g_jr_s"); }],
  ])("fails closed on %s", (_, mutate) => {
    const b = edit(mutate);
    for (const store of ["seibu-ikebukuro", "lumine-ikebukuro", "esola-ikebukuro"]) expect(storeGateAccess("ikebukuro", b, store)).toBeNull();
    expect(storeGateAccess("ikebukuro", b, "tobu-ikebukuro")).not.toBeNull();
  });

  it("fails closed on a synthetic bundle", () => {
    const b = edit(x => { x.station.synthetic = true; });
    for (const [store] of expected) expect(storeGateAccess("ikebukuro", b, store)).toBeNull();
  });

  it("paraphrases Esola's official walk from the JR South Gate and stops at its B1 entrance", () => {
    const { advice, source } = storeGateAccess("ikebukuro", ikebukuro(), "esola-ikebukuro")!;
    expect(source).toBe("https://www.metropro-sc.jp/esola-ikebukuro/shop/page.jsp?id=2");
    expect(advice.ja).toMatch(/^JR南改札を出て右へ約70m。.*点字ブロック.*東武.*エスカレーター.*B1入口です。$/);
    expect(advice.en).toMatch(/^From the JR South Gate, go right about 70 m\. .*tactile paving past Tobu.*escalator.*B1 entrance\.$/);
  });

  it("fails closed on Tobu's own gate data", () => {
    const b = edit(x => { x.pois.find(p => p.id === "jr-central-gate-2")!.category = "other"; });
    expect(storeGateAccess("ikebukuro", b, "tobu-ikebukuro")).toBeNull();
    expect(storeGateAccess("ikebukuro", b, "seibu-ikebukuro")).not.toBeNull();
  });
});
