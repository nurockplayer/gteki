// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
// Preview exhibit halls (2026-12-17 JST): the opt-in upper floors of storeAtlas and their standalone interior plans.
import { parseStationFiles, type StationBundle } from "@gteki/schema";
import { afterEach, describe, expect, it, vi } from "vitest";
import ikbFloors from "../../../../stations/ikebukuro/data/depato-floors.json";
import graph from "../../../../stations/ikebukuro/gteki/graph.json";
import pois from "../../../../stations/ikebukuro/gteki/pois.json";
import manifest from "../../../../stations/ikebukuro/gteki/station.json";
import tenants from "../../../../stations/ikebukuro/gteki/tenants.json";
import { previewBundle } from "../../../../stations/ikebukuro/scene/depato/pilot.ts";
import { loadShinjukuBundle } from "../../../../stations/shinjuku/data/bundle.ts";
import { depatoPreviewBundle } from "../../../../stations/shinjuku/scene/depato.ts";
import { loadExhibitPlan, loadStoreAtlas, type AtlasFloor, type AtlasStore } from "./storeAtlas.ts";

type Upper = typeof import("../../../../stations/ikebukuro/scene/depato/upper-gallery.ts");
type Gallery = Upper["upperGalleryPlan"];
type Plan = NonNullable<ReturnType<Gallery>>;
const UPPER = "../../../../stations/ikebukuro/scene/depato/upper-gallery.ts";
const CANDIDATES: Record<string, readonly string[]> = {
  "seibu-ikebukuro": ["2F", "3F", "4F", "5F", "6F", "7F"],
  "ikebukuro-parco": ["2F", "3F", "4F", "5F", "6F", "7F", "8F"],
  "ikebukuro-pparco": ["2F", "3F", "4F", "5F", "6F", "7F", "8F"],
  "esola-ikebukuro": ["2F", "3F", "4F", "5F", "6F", "7F", "8F"],
  "lumine-ikebukuro": ["2F", "3F", "4F", "5F", "6F", "7F", "8F", "9F", "10F"],
};

const ikebukuro = (): StationBundle => {
  const station = parseStationFiles(manifest, graph, pois, tenants);
  if (!station.ok) throw new Error("Ikebukuro station files failed validation");
  return station.bundle;
};
const shinjuku = () => loadShinjukuBundle().bundle;
const json = (v: unknown) => JSON.stringify(v);
const ordinaryOf = (stores: readonly AtlasStore[]) => stores.map(s => ({ ...s, floors: s.floors.filter(f => !f.exhibit) }));
const exhibitsOf = (stores: readonly AtlasStore[]) => stores.flatMap(store => store.floors.filter(f => f.exhibit).map(floor => ({ store, floor })));
const listing = ({ elevation: _e, footprint: _f, exhibit: _x, ...row }: AtlasFloor) => row;
// Of the exhibit levels, the annex guide has tenants on 2F only; its 3F–6F rows are parking.
const ANNEX_2F = { coverage: "partial", tenants: [
  { ja: "無印良品", en: "MUJI" }, { ja: "同仁堂薬局", en: "DOJINDO-PHARMACY" }, { ja: "免税手続きのご案内", en: "TAX REFUND COUNTER" },
] };
const sourceRows = (id: string, level: string) => ikbFloors.stores.find(s => s.id === id)!.floors.filter(f => f.level === level);

describe("store atlas exhibit halls: default and gating", () => {
  it("is byte-identical to the ordinary atlas by default, and whenever the bundle is not the Ikebukuro preview", async () => {
    const cases: [string, StationBundle][] = [
      ["ikebukuro", ikebukuro()], ["ikebukuro", previewBundle(ikebukuro())], ["shinjuku", shinjuku()], ["shinjuku", depatoPreviewBundle(shinjuku())],
    ];
    for (const [key, bundle] of cases) {
      const plain = json(await loadStoreAtlas(key, bundle));
      expect(json(await loadStoreAtlas(key, bundle, false))).toBe(plain);
      expect(exhibitsOf(JSON.parse(plain))).toEqual([]);
    }
    // Opted in, only the Ikebukuro preview may change anything.
    for (const [key, bundle] of [cases[0]!, cases[2]!, cases[3]!]) expect(json(await loadStoreAtlas(key, bundle, true))).toBe(json(await loadStoreAtlas(key, bundle)));
    expect(await loadStoreAtlas("unknown", cases[1]![1], true)).toEqual([]);
  });

  it("refuses a bundle that is not the real Ikebukuro preview, even opted in", async () => {
    const preview = previewBundle(ikebukuro());
    const notIkebukuro = { ...preview, station: { ...preview.station, id: "elsewhere" } };
    const missingAisle = { ...preview, nodes: preview.nodes.filter(n => n.id !== "depato-esola-ikebukuro-1F-aisle") };
    for (const bundle of [notIkebukuro, missingAisle]) {
      expect(json(await loadStoreAtlas("ikebukuro", bundle, true))).toBe(json(await loadStoreAtlas("ikebukuro", bundle)));
      expect(await loadExhibitPlan("ikebukuro", bundle, "esola-ikebukuro", "2F")).toBeNull();
    }
    expect(await loadExhibitPlan("ikebukuro", ikebukuro(), "esola-ikebukuro", "2F")).toBeNull();
  });
});

describe("store atlas exhibit halls: the Ikebukuro preview, opted in", () => {
  it("adds only complete upper guide floors of Esola, LUMINE, Seibu main and both PARCO buildings, from the real directory, above the modeled plates", async () => {
    const bundle = previewBundle(ikebukuro());
    const before = json(bundle);
    const ordinary = await loadStoreAtlas("ikebukuro", bundle);
    const opted = await loadStoreAtlas("ikebukuro", bundle, true);
    // No graph write: the bundle is untouched and no node of an exhibit level exists.
    expect(json(bundle)).toBe(before);
    // Same stores, order, exits, modeled floors and directory rows; exhibit floors are the only addition.
    expect(json(ordinaryOf(opted))).toBe(json(ordinary));
    const found = exhibitsOf(opted);
    expect(found.map(({ store, floor }) => `${store.id} ${floor.level}`)).toContain("esola-ikebukuro 2F");
    for (const { store, floor } of found) {
      expect(CANDIDATES[store.id]).toContain(floor.level);
      expect(floor.exhibit).toBe(true);
      expect(bundle.nodes.some(n => n.id.startsWith(`depato-${store.id}-${floor.level}-`))).toBe(false);
      // The guide's own row, once, complete, sourced; listed exactly as the directory already lists it.
      const seibu = store.id === "seibu-ikebukuro";
      const hasAnnex = seibu && ["2F", "3F", "4F", "5F", "6F"].includes(floor.level);
      const all = sourceRows(store.id, floor.level);
      const [src, annex] = all;
      // Account for *every* row, including an unknown or wrongly labelled extra wing.
      expect(all).toHaveLength(hasAnnex ? 2 : 1);
      if (seibu) expect(src!.source).toBe("https://www.sogo-seibu.jp/ikebukuro/floor-guide");
      const side = floor.level === "2F" ? ANNEX_2F : { coverage: "unknown", tenants: [] };
      if (hasAnnex) expect(annex).toMatchObject({
        source: "https://www.sogo-seibu.jp/ikebukuro/floor-guide/annex-bookstore",
        label: { ja: expect.stringMatching(/^別館/), en: expect.stringMatching(/^Annex\b/) },
        tenant_coverage: side.coverage, tenants: side.tenants,
      });
      expect(src!.tenant_coverage).toBe("complete");
      expect(floor).toMatchObject({ label: { ja: src!.label.ja, en: src!.label.en || src!.label.ja }, source: src!.source, read: src!.read, coverage: "complete" });
      expect(new Set(floor.tenants.map(t => `${t.ja}\u0000${t.en}`))).toEqual(new Set(src!.tenants.map(t => `${t.ja}\u0000${t.en || t.ja}`)));
      const rows = store.directoryFloors!.filter(r => r.level === floor.level);
      expect(rows).toEqual(hasAnnex ? [listing(floor), {
        level: floor.level, label: annex!.label, source: annex!.source, read: annex!.read,
        coverage: side.coverage, tenants: side.tenants,
      }] : [listing(floor)]);
      expect(floor.footprint.length).toBeGreaterThanOrEqual(3);
      expect(floor.footprint.flat().every(Number.isFinite)).toBe(true);
    }
    for (const store of opted) {
      const levels = store.floors.map(f => f.level), heights = store.floors.map(f => f.elevation);
      expect(new Set(levels).size).toBe(levels.length);
      expect(heights.every(Number.isFinite)).toBe(true);
      heights.slice(1).forEach((h, i) => expect(h).toBeGreaterThan(heights[i]! + 0.01));
      // Exhibits sit above every modeled plate and rise in guide order.
      const firstExhibit = store.floors.findIndex(f => f.exhibit);
      if (firstExhibit >= 0) expect(store.floors.slice(firstExhibit).every(f => f.exhibit)).toBe(true);
      const order = (l: string) => sourceRows(store.id, l)[0]!.order;
      const added = store.floors.filter(f => f.exhibit).map(f => order(f.level));
      added.slice(1).forEach((o, i) => expect(o).toBeGreaterThan(added[i]!));
    }
    expect(found.some(({ store, floor }) => store.id === "esola-ikebukuro" && floor.level === "9F")).toBe(false);
  });

  it("hands the interior one standalone room per exhibit floor and nothing else", async () => {
    const bundle = previewBundle(ikebukuro());
    const opted = await loadStoreAtlas("ikebukuro", bundle, true);
    for (const { store, floor } of exhibitsOf(opted)) {
      const plan = await loadExhibitPlan("ikebukuro", bundle, store.id, floor.level);
      expect(plan).not.toBeNull();
      expect(plan!.input.store.id).toBe(store.id);
      expect(plan!.floors.map(f => f.level)).toEqual([floor.level]);
      expect(plan!.input.entrances).toEqual([]);
      expect([plan!.input.lift, plan!.input.lifts?.length || undefined, plan!.input.tobuLift, plan!.input.upperBank]).toEqual([undefined, undefined, undefined, undefined]);
      expect(plan!.height(floor.level)).toBe(floor.elevation);
    }
    // Both former refusal cases now have rooms only in the opted-in preview.
    for (const id of ["seibu-ikebukuro", "ikebukuro-parco"]) {
      expect(await loadExhibitPlan("ikebukuro", ikebukuro(), id, "2F")).toBeNull();
      const room = await loadExhibitPlan("ikebukuro", bundle, id, "2F");
      expect(room?.input.store.id).toBe(id);
      expect(room?.floors).toEqual([sourceRows(id, "2F")[0]]);
    }
    const refused: [string, string, string][] = [
      ["ikebukuro", "esola-ikebukuro", "9F"], ["ikebukuro", "esola-ikebukuro", "1F"], ["ikebukuro", "lumine-ikebukuro", "B1"],
      ["ikebukuro", "seibu-ikebukuro", "8F"], ["ikebukuro", "tobu-ikebukuro", "2F"], ["ikebukuro", "ikebukuro-parco", "M2F"], ["ikebukuro", "ikebukuro-pparco", "9F"], ["shinjuku", "esola-ikebukuro", "2F"],
    ];
    for (const [key, id, level] of refused) expect(await loadExhibitPlan(key, bundle, id, level)).toBeNull();
    expect(json(bundle)).toBe(json(previewBundle(ikebukuro())));
  });
});

describe("store atlas exhibit halls: plans that must not attach", () => {
  afterEach(() => { vi.doUnmock(UPPER); vi.resetModules(); });
  const mocked = async (tamper: (real: Gallery) => Gallery) => {
    vi.resetModules();
    const calls: string[] = [];
    vi.doMock(UPPER, async () => {
      const real = (await vi.importActual<Upper>(UPPER)).upperGalleryPlan;
      const plan = tamper(real);
      return { upperGalleryPlan: (id: string, level: string) => { calls.push(`${id} ${level}`); return plan(id, level); } };
    });
    const atlas: typeof import("./storeAtlas.ts") = await import("./storeAtlas.ts");
    const bundle = previewBundle(ikebukuro());
    const ordinary = await atlas.loadStoreAtlas("ikebukuro", bundle);
    const opted = await atlas.loadStoreAtlas("ikebukuro", bundle, true);
    expect(json(ordinaryOf(opted))).toBe(json(ordinary));
    return { found: exhibitsOf(opted).map(({ store, floor }) => `${store.id} ${floor.level}`), calls, ordinary };
  };
  const edit = (change: (p: Plan, id: string, level: string) => Plan) => (real: Gallery): Gallery => (id, level) => {
    const p = real(id, level);
    return p && change(p, id, level);
  };

  it("asks only for candidate levels the ordinary preview does not model", async () => {
    const { calls } = await mocked(real => real);
    expect(calls.length).toBeGreaterThan(0);
    for (const call of calls) {
      const [id, level] = call.split(" ");
      expect(CANDIDATES[id!]).toContain(level);
    }
  });

  it.each<[string, (real: Gallery) => Gallery]>([
    ["no plan", () => () => null],
    ["another store's plan", real => (id, level) => real(id === "esola-ikebukuro" ? "lumine-ikebukuro" : "esola-ikebukuro", level)],
    ["a tenant the guide does not list", edit(p => ({ ...p, floors: [{ ...p.floors[0]!, tenants: [...p.floors[0]!.tenants, { ja: "検証用", en: "probe" }] }] }))],
    ["a relabelled floor", edit(p => ({ ...p, floors: [{ ...p.floors[0]!, label: { ja: "検証用", en: "probe" } }] }))],
    ["a door", edit(p => ({ ...p, input: { ...p.input, entrances: [{ level: p.floors[0]!.level, point: [0, 0], outsideNode: "x15" }] } }))],
    ["a lift", edit(p => ({ ...p, input: { ...p.input, lift: [0, 0] } }))],
    ["two floors", edit(p => ({ ...p, floors: [p.floors[0]!, p.floors[0]!] }))],
    ["a non-finite elevation", edit(p => ({ ...p, height: () => NaN }))],
    ["a degenerate plate", edit(p => ({ ...p, plate: (l: string) => ({ ...p.plate(l), footprint: [[0, 0], [1, 0]] }) }))],
  ])("attaches nothing for %s", async (_, tamper) => {
    expect((await mocked(tamper)).found).toEqual([]);
  });

  it("refuses a level offered as another level's plan", async () => {
    const { found } = await mocked(real => (id, level) => real(id, level === "2F" ? "3F" : level));
    expect(found.filter(f => f.endsWith(" 2F"))).toEqual([]);
  });

  it("refuses a plate on or below a modeled floor, and a repeat on one plane", async () => {
    const tops = new Map((await loadStoreAtlas("ikebukuro", previewBundle(ikebukuro()))).map(s => [s.id, Math.max(...s.floors.map(f => f.elevation))]));
    expect((await mocked(edit((p, id) => ({ ...p, height: () => tops.get(id)! })))).found).toEqual([]);
    const flat = (await mocked(edit((p, id) => ({ ...p, height: () => tops.get(id)! + 20 })))).found;
    for (const id of Object.keys(CANDIDATES)) expect(flat.filter(f => f.startsWith(`${id} `)).length).toBeLessThanOrEqual(1);
  });
});
