// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { readFileSync } from "node:fs";
import type { SceneContext } from "@gteki/scene-api";
import { parseStationFiles } from "@gteki/schema";
import * as THREE from "three";
import { expect, it } from "vitest";
import { enuToRenderer } from "../../../../packages/geo/src/index.ts";
import floorData from "../../data/depato-floors.json";
import graph from "../../gteki/graph.json";
import pois from "../../gteki/pois.json";
import manifest from "../../gteki/station.json";
import tenants from "../../gteki/tenants.json";
import { buildDepatoInterior } from "./interior.ts";
import { depatoFrontages, depatoLayout, fitSlotRuns, type DepatoLayout, type PlanPoint } from "./layout.ts";
import { ikebukuroDepatoLayouts, previewBundle } from "./pilot.ts";

const tsv = readFileSync(new URL("../../data/depato-slot-order/seibu-ikebukuro-B1F-slot-order.tsv", import.meta.url), "utf8")
  .trimEnd().split(/\r?\n/).slice(1).map(line => line.split("\t"));
const rows = tsv.map(([name, run, ordinal, side]) => ({ name: name!, run: run!, ordinal: Number(ordinal), side: side! }));
const gaps = ["アトリエ ドゥ ゴディバ", "キャラメル トーキョー ワラクベニヤ", "崎陽軒", "諸国名産「味小路」", "フルーツピークス"];
const runsOf = () => rows.filter(row => row.run !== "GAP")
  .reduce((runs, row) => runs.set(row.run, [...runs.get(row.run) ?? [], row]), new Map<string, typeof rows>());

const setup = () => {
  const station = parseStationFiles(manifest, graph, pois, tenants);
  if (!station.ok) throw new Error("Ikebukuro station files failed validation");
  const ctx = { THREE, bundle: previewBundle(station.bundle), enuToRenderer, quality: "low" } as SceneContext;
  const plan = ikebukuroDepatoLayouts().find(layout => layout.input.store.id === "seibu-ikebukuro")!;
  return { ctx, plan, floor: plan.floors.find(floor => floor.level === "B1")! };
};
const frontages = (plan: DepatoLayout, ctx: SceneContext) =>
  depatoFrontages(plan, plan.floors.find(floor => floor.level === "B1")!, ctx.bundle, plan.counters);

it("loads the official B1F order unchanged: 107 unique listings, 5 unordered gaps, contiguous ordinals per run", () => {
  const { plan, floor } = setup();
  expect(floorData.slotOrders["seibu-ikebukuro-B1F"]).toEqual(rows);
  expect(plan.input.slotOrders?.B1?.rows).toEqual(rows);
  expect(plan.input.slotOrders?.B1?.withholdGaps).toBe(true);
  expect(rows).toHaveLength(107);
  expect(new Set(rows.map(row => row.name)).size).toBe(107);
  expect(rows.map(row => row.name).sort()).toEqual(floor.tenants.map(tenant => tenant.ja).sort());
  expect(tsv.filter(([, run]) => run === "GAP").map(([name, , ordinal, side, reason]) => [name, ordinal, side, Boolean(reason)]))
    .toEqual(rows.filter(row => gaps.includes(row.name)).map(row => [row.name, "", "", true]));
  expect(rows.filter(row => row.run === "GAP").map(row => row.name).sort()).toEqual([...gaps].sort());
  const runs = runsOf();
  expect([...runs.values()].flat()).toHaveLength(102);
  expect(Object.keys(plan.input.slotOrders!.B1!.runs).sort()).toEqual([...runs.keys()].sort());
  for (const [run, list] of runs) {
    expect(list.map(row => row.ordinal).sort((a, b) => a - b), run).toEqual(list.map((_, i) => i + 1));
    expect(list.every(row => run.endsWith(`-${row.side}`)), run).toBe(true);
  }
});

// The fit is recomputed from the unordered counters: the same bays orderCounters receives after every filter.
const fitted = () => {
  const { ctx, plan, floor } = setup();
  const door = plan.input.entrances.find(entrance => entrance.level === "B1")!.point;
  const plain = frontages(depatoLayout({ ...plan.input, slotOrders: undefined }), ctx).counters;
  return { ctx, plan, floor, door, plain, fit: fitSlotRuns(plain, floor.tenants, plan.input.slotOrders!.B1!, door) };
};

it("fits every run onto existing same-side bays, next bay by next bay away from the station door, breaks documented", () => {
  const { ctx, plan, floor, door, plain, fit } = fitted();
  const ordered = frontages(plan, ctx).counters;
  const far = ([x, z]: PlanPoint) => Math.hypot(x - door[0], z - door[1]);
  const line = (x: number, facing: number) => plain.filter(bay => bay.x === x && bay.facing === facing).map(bay => far([bay.x, bay.z])).sort((a, b) => a - b);
  const held = (name: string) => ordered.filter(bay => bay.listing !== undefined && floor.tenants[bay.listing]!.ja === name).map(bay => [bay.x, bay.z]);
  const claimed = new Set<string>();
  expect(Object.keys(fit).sort()).toEqual([...runsOf().keys()].sort());
  console.info(JSON.stringify(Object.fromEntries(Object.entries(fit).flatMap(([run, { breaks }]) => breaks.length ? [[run, breaks]] : []))));
  for (const [run, list] of runsOf()) {
    const { side, at, breaks } = fit[run]!, facing = side === "left" ? -1 : 1;
    expect(at, run).toHaveLength(list.length);
    expect(breaks.every(({ after }) => after >= 1 && after < at.length), run).toBe(true);
    at.forEach(([x, z], i) => {
      const bays = plain.filter(bay => Math.abs(bay.x - x) < 0.01 && Math.abs(bay.z - z) < 0.01);
      expect(bays, `${run} ${i + 1} is one existing bay`).toHaveLength(1);
      expect(bays[0]!.facing, `${run} ${i + 1} faces from the ${side}`).toBe(facing);
      expect(Math.sign(plan.aisleX - x), `${run} ${i + 1} stands on the ${side}`).toBe(facing);
      expect(claimed.has(`${x},${z}`), `${run} ${i + 1} shares a bay`).toBe(false);
      claimed.add(`${x},${z}`);
      const kind = breaks.find(({ after }) => after === i)?.kind;
      if (i === 0 || kind === "split") return;
      const [px, pz] = at[i - 1]!, steps = line(px, facing);
      expect(x, `${run} ${i + 1} stays on its counter line`).toBe(px);
      expect(steps[steps.indexOf(far([px, pz])) + 1], `${run} ${i + 1} is the next existing bay away from the door`).toBe(far([x, z]));
      expect(Math.hypot(x - px, z - pz) > 7.01, `${run} ${i + 1} crosses filtered bays only as a documented aisle break`).toBe(kind === "aisle");
    });
    for (const { name, ordinal } of list) expect(held(name), name).toEqual([at[ordinal - 1]]);
    expect(at[0]![1], `${run} starts past the station door`).toBeGreaterThan(door[1]);
  }
  const showcases = ordered.filter(bay => bay.showcaseWidth !== undefined).map(bay => [floor.tenants[bay.listing!]!.ja, bay.x, bay.z].join(" "));
  expect(showcases.sort()).toEqual(plan.input.mainAisleShowcases!.bays.map(({ tenant, point }) => [tenant, ...point].join(" ")).sort());
  expect(showcases).toHaveLength(4);
});

it("signs each of the 102 ordered listings once at its fitted bay and signs none of the 5 GAP listings", () => {
  const { ctx, plan, floor, fit } = fitted();
  const { root, setAvatar, update, dispose } = buildDepatoInterior(ctx, plan);
  try {
    setAvatar({ x: plan.aisleX, y: plan.height("B1"), z: 128.1609 });
    update(new THREE.PerspectiveCamera());
    root.updateMatrixWorld(true);
    const signs = new Map<string, THREE.Vector3[]>(), picked: number[] = [];
    root.traverseVisible(object => {
      if (!(object instanceof THREE.Mesh) || object.name !== "retail-tenant-signs-B1") return;
      const positions = object.geometry.getAttribute("position");
      picked.push(...object.userData.listings as number[]);
      (object.userData.listings as number[]).forEach((listing, i) => {
        const face = new THREE.Box3();
        for (let v = i * 6; v < (i + 1) * 6; v++) face.expandByPoint(new THREE.Vector3().fromBufferAttribute(positions, v));
        const name = floor.tenants[listing]!.ja;
        signs.set(name, [...signs.get(name) ?? [], face.getCenter(new THREE.Vector3())]);
      });
    });
    const ordered = rows.filter(row => row.run !== "GAP").map(row => row.name);
    expect([...signs.keys()].sort()).toEqual(ordered.sort());
    expect(ordered).toHaveLength(102);
    expect(gaps.filter(name => signs.has(name))).toEqual([]);
    expect(picked, "pick identity: one listing index per sign, none for a GAP").toHaveLength(102);
    expect(new Set(picked).size).toBe(102);
    expect(picked.map(listing => floor.tenants[listing]!.ja).sort()).toEqual(ordered);
    let ends = 0;
    root.traverseVisible(object => { if (object instanceof THREE.Mesh && object.name === "retail-tenant-end-signs-B1") ends += object.geometry.getAttribute("position").count / 6; });
    expect(ends).toBe(102);
    expect([...signs].filter(([, list]) => list.length !== 1).map(([name]) => name)).toEqual([]);
    for (const [run, list] of runsOf()) for (const { name, ordinal, side } of list) {
      const [x, z] = fit[run]!.at[ordinal - 1]!, facing = side === "left" ? -1 : 1, sign = signs.get(name)![0]!;
      expect(sign.x, name).toBeCloseTo(x + facing * 0.475, 3);
      expect(sign.z, name).toBeCloseTo(z, 3);
    }
  } finally {
    dispose();
  }
});

it("only permutes listings over the unchanged counter envelope and fails closed on duplicates, missing bays or wrong sides", () => {
  const { ctx, plan, plain, fit } = fitted();
  const ordered = frontages(plan, ctx);
  const envelope = (counters: typeof ordered.counters) => counters
    .map(({ x, z, facing, showcaseWidth, dressed }) => `${x.toFixed(3)},${z.toFixed(3)},${facing},${showcaseWidth},${dressed}`).sort();
  expect(envelope(ordered.counters)).toEqual(envelope(plain));
  const b1 = plan.floors.find(f => f.level === "B1")!;
  const gapIndex = gaps.map(name => b1.tenants.findIndex(tenant => tenant.ja === name));
  expect(gapIndex.every(i => i >= 0)).toBe(true);
  const listings = ordered.counters.flatMap(bay => bay.listing === undefined ? [] : [bay.listing]);
  expect(listings.sort((a, b) => a - b)).toEqual(Array.from({ length: 107 }, (_, i) => i).filter(i => !gapIndex.includes(i)));
  expect(ordered.counters).toHaveLength(plain.length);
  expect(ordered.capacity).toEqual({ ...frontages(depatoLayout({ ...plan.input, slotOrders: undefined }), ctx).capacity, gap: 5,
    reason: "5 listings without a supported bay in this layout, listed without a 3D storefront" });
  expect(b1.tenants).toHaveLength(107);
  // Opt-in: without the flag every GAP listing still keeps one bay and the capacity is unchanged.
  const open = frontages(depatoLayout({ ...plan.input, slotOrders: { B1: { ...plan.input.slotOrders!.B1!, withholdGaps: false } } }), ctx);
  expect(open.counters.flatMap(bay => bay.listing === undefined ? [] : [bay.listing]).sort((a, b) => a - b)).toEqual(Array.from({ length: 107 }, (_, i) => i));
  expect(open.capacity.gap).toBe(0);
  // Existing generic stock is independent of the five withheld names.
  const masked = open.counters.map(bay => {
    if (bay.listing === undefined || !gapIndex.includes(bay.listing)) return bay;
    const { listing: _, ...stock } = bay;
    expect(stock.dressed).toBe(true);
    return stock;
  });
  expect(ordered.counters).toEqual(masked);

  const order = plan.input.slotOrders!.B1!;
  const first = order.rows.find(row => row.run !== "GAP")!, other = order.rows.find(row => row.run !== "GAP" && row.run !== first.run)!;
  const run = order.runs[first.run]!;
  const variant = (input: Partial<typeof plan.input>) => () => frontages(depatoLayout({ ...plan.input, ...input }), ctx);
  const rowsWith = (extra: typeof first) => variant({ slotOrders: { B1: { ...order, rows: [...order.rows, extra] } } });
  const runAs = (next: typeof run) => variant({ slotOrders: { B1: { ...order, runs: { ...order.runs, [first.run]: next } } } });
  expect(rowsWith({ ...first })).toThrow(/Duplicate bay or listing/);
  expect(rowsWith({ ...first, run: other.run, ordinal: other.ordinal, side: other.side })).toThrow(/Duplicate bay or listing/);
  expect(runAs({ side: run.side, at: fit[first.run]!.at.map(([x, z]): PlanPoint => [x + 1, z]) })).toThrow(/No .* bay for/);
  expect(runAs({ ...run, side: run.side === "left" ? "right" : "left" })).toThrow(/No .* bay for/);
  const showcase = plan.input.mainAisleShowcases!;
  expect(variant({ mainAisleShowcases: { ...showcase, bays: showcase.bays.map(bay => bay.tenant === "CC's Cookie" ? { ...bay, tenant: "花一会" } : bay) } }))
    .toThrow(/No left bay for 花一会 at sweets-inner-east-left 6/);
});
