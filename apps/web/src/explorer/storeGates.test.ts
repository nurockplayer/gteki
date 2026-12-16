// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { createRouter, routeBetween } from "@gteki/navigation";
import { parseStationFiles, type StationBundle } from "@gteki/schema";
import { describe, expect, it } from "vitest";
import graph from "../../../../stations/ikebukuro/gteki/graph.json";
import pois from "../../../../stations/ikebukuro/gteki/pois.json";
import manifest from "../../../../stations/ikebukuro/gteki/station.json";
import tenants from "../../../../stations/ikebukuro/gteki/tenants.json";
import { storeGateAccess, storeGateOptions } from "./storeGates.ts";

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
// The reviewed North Gate case (jr-north-gate, g_jr_n, one verified unpaid walk edge to n_jr). The public base may not carry it yet.
const withNorth = (b: StationBundle): StationBundle => {
  const n = structuredClone(b), tpl = n.nodes.find(x => x.id === "g_jr_s")!, edge = n.edges.find(e => e.from === "g_jr_s" || e.to === "g_jr_s")!;
  const poi = n.pois.find(p => p.id === "jr-north-gate")!;
  poi.connectorNodeIds = ["g_jr_n"]; poi.paid = false; poi.floorId = "b1";
  n.nodes = n.nodes.filter(x => x.id !== "g_jr_n").concat({ ...structuredClone(tpl), id: "g_jr_n" });
  n.edges = n.edges.filter(e => e.id !== "g_jr_n__n_jr").concat({ ...structuredClone(edge), id: "g_jr_n__n_jr", from: "g_jr_n", to: "n_jr" });
  return n;
};
const ids = (b: StationBundle, store = "tobu-ikebukuro") => storeGateOptions("ikebukuro", b, store).map(o => o.poiId);
const ORDER = ["jr-central-gate-2", "jr-central-gate-1", "jr-north-gate", "jr-south-gate"];
const TOBU_SOURCE = "https://www.tobu-dept.jp/ikebukuro/access/";

describe("store gate access", () => {
  it.each(expected)("%s names %s with a source and bilingual advice", (store, poiId) => {
    const hit = storeGateAccess("ikebukuro", ikebukuro(), store)!;
    expect(hit.poiId).toBe(poiId);
    expect(hit.source).toMatch(/^https:\/\//);
    for (const t of [hit.name, hit.advice]) { expect(t.ja).not.toBe(""); expect(t.en).not.toBe(""); }
  });

  it.each([...expected, ["tobu-ikebukuro", "jr-central-gate-1", "g_jr_c1"] as const])("%s gate %s is reachable by unpaid verified walking from a public exit", (store, poiId, nodeId) => {
    const bundle = ikebukuro();
    const gate = bundle.pois.find(p => p.id === storeGateAccess("ikebukuro", bundle, store, poiId)!.poiId)!;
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
    expect(storeGateOptions("ikebukuro", b, "ikebukuro-parco")).toEqual([]);
    expect(storeGateOptions("ikebukuro", b, "__proto__")).toEqual([]);
    expect(storeGateOptions("__proto__", b, "tobu-ikebukuro")).toEqual([]);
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
    ["one bad edge among good ones", (b: StationBundle) => { const e = b.edges.find(x => x.from === "g_jr_s" || x.to === "g_jr_s")!; b.edges.push({ ...structuredClone(e), id: "extra-paid", paid: true }); }],
    ["non-walk edge", (b: StationBundle) => { for (const e of b.edges) if (e.from === "g_jr_s" || e.to === "g_jr_s") e.mode = "stairs"; }],
    ["renamed gate", (b: StationBundle) => { b.pois.find(p => p.id === "jr-south-gate")!.names = [{ lang: "ja", text: "JR 西改札" }]; }],
    ["stale alias", (b: StationBundle) => { const p = b.pois.find(p => p.id === "jr-south-gate")!; p.aliases = p.aliases.filter(a => a.text !== "南改札"); }],
  ])("fails closed on %s", (_, mutate) => {
    const b = edit(mutate);
    for (const store of ["seibu-ikebukuro", "lumine-ikebukuro", "esola-ikebukuro"]) {
      expect(storeGateAccess("ikebukuro", b, store)).toBeNull();
      expect(storeGateOptions("ikebukuro", b, store)).toEqual([]);
    }
    expect(storeGateAccess("ikebukuro", b, "tobu-ikebukuro")).not.toBeNull();
    expect(storeGateAccess("ikebukuro", b, "tobu-ikebukuro", "jr-south-gate")).toBeNull();
    expect(ids(b)).not.toContain("jr-south-gate");
    expect(ids(b)).toContain("jr-central-gate-2");
  });

  it("fails closed on a synthetic bundle", () => {
    const b = edit(x => { x.station.synthetic = true; });
    for (const [store] of expected) { expect(storeGateAccess("ikebukuro", b, store)).toBeNull(); expect(storeGateOptions("ikebukuro", b, store)).toEqual([]); }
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
    expect(ids(b)).not.toContain("jr-central-gate-2");
  });
});

describe("Tobu gate choices", () => {
  it("lists the validated choices in Central 2, Central 1, North, South order, and North only once its data is verified", () => {
    const base = ikebukuro();
    const northReady = base.pois.find(p => p.id === "jr-north-gate")!.connectorNodeIds.length > 0;
    expect(ids(base)).toEqual(northReady ? ORDER : ORDER.filter(i => i !== "jr-north-gate"));
    expect(ids(withNorth(base))).toEqual(ORDER);
  });

  it("defaults to Central 2 and gives each option the Tobu source with bilingual copy", () => {
    const b = withNorth(ikebukuro());
    expect(storeGateAccess("ikebukuro", b, "tobu-ikebukuro")!.poiId).toBe("jr-central-gate-2");
    for (const o of storeGateOptions("ikebukuro", b, "tobu-ikebukuro")) {
      expect(storeGateAccess("ikebukuro", b, "tobu-ikebukuro", o.poiId)).toEqual(o);
      expect(o.source).toBe(TOBU_SOURCE);
      for (const t of [o.name, o.advice]) { expect(t.ja).not.toBe(""); expect(t.en).not.toBe(""); }
      expect(o.advice.ja).not.toMatch(/約|直結|\d/);
      expect(o.advice.en).not.toMatch(/\d+ ?m\b|directly/);
    }
  });

  it("names the gates in Japanese and English", () => {
    const names = Object.fromEntries(storeGateOptions("ikebukuro", withNorth(ikebukuro()), "tobu-ikebukuro").map(o => [o.poiId, o.name]));
    expect(names["jr-central-gate-2"]).toEqual({ ja: "JR 中央2改札", en: "JR Central Gate 2" });
    expect(names["jr-central-gate-1"]).toEqual({ ja: "JR 中央1改札", en: "JR Central Gate 1" });
    expect(names["jr-north-gate"]).toEqual({ ja: "JR 北改札", en: "JR North Gate" });
    expect(names["jr-south-gate"]).toEqual({ ja: "JR 南改札", en: "JR South Gate" });
  });

  it("never falls back from an invalid or unlisted explicit id", () => {
    const b = withNorth(ikebukuro());
    for (const bad of ["", "nope", "__proto__", "jr-metropolitan-gate", "tobu-central-gate-2", "metro-m-central-gate"]) {
      expect(storeGateAccess("ikebukuro", b, "tobu-ikebukuro", bad)).toBeNull();
    }
    expect(storeGateAccess("ikebukuro", b, "seibu-ikebukuro", "jr-central-gate-2")).toBeNull();
    expect(storeGateAccess("ikebukuro", edit(x => { x.pois.find(p => p.id === "jr-central-gate-1")!.paid = true; }), "tobu-ikebukuro", "jr-central-gate-1")).toBeNull();
  });

  it("does not fall back to another gate when the default Central 2 is gone", () => {
    const b = withNorth(edit(x => { x.pois = x.pois.filter(p => p.id !== "jr-central-gate-2"); }));
    expect(storeGateAccess("ikebukuro", b, "tobu-ikebukuro")).toBeNull();
    expect(ids(b)).toEqual(["jr-central-gate-1", "jr-north-gate", "jr-south-gate"]);
    expect(storeGateAccess("ikebukuro", b, "tobu-ikebukuro", "jr-central-gate-1")).not.toBeNull();
  });

  it.each([
    ["jr-central-gate-1", "g_jr_c1"],
    ["jr-north-gate", "g_jr_n"],
  ])("drops only %s when its own data fails", (poiId, nodeId) => {
    const keep = ORDER.filter(i => i !== poiId);
    for (const mutate of [
      (b: StationBundle) => { b.pois = b.pois.filter(p => p.id !== poiId); },
      (b: StationBundle) => { b.pois.find(p => p.id === poiId)!.paid = null; },
      (b: StationBundle) => { b.nodes = b.nodes.filter(n => n.id !== nodeId); },
      (b: StationBundle) => { for (const e of b.edges) if (e.from === nodeId || e.to === nodeId) e.verification = "geometry_only"; },
      (b: StationBundle) => { for (const e of b.edges) if (e.from === nodeId || e.to === nodeId) e.closed = true; },
      (b: StationBundle) => { b.pois.find(p => p.id === poiId)!.aliases = []; },
    ]) {
      const b = withNorth(ikebukuro()); mutate(b);
      expect(ids(b)).toEqual(keep);
      expect(storeGateAccess("ikebukuro", b, "tobu-ikebukuro", poiId)).toBeNull();
    }
  });

  it("keeps the other stores on the South Gate only", () => {
    const b = withNorth(ikebukuro());
    for (const store of ["seibu-ikebukuro", "lumine-ikebukuro", "esola-ikebukuro"]) {
      expect(ids(b, store)).toEqual(["jr-south-gate"]);
      expect(storeGateOptions("ikebukuro", b, store)[0]).toEqual(storeGateAccess("ikebukuro", b, store));
    }
  });
});
