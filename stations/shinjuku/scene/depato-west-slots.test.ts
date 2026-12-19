// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { readFileSync } from "node:fs";
import { enuToRenderer } from "@gteki/geo";
import type { SceneContext } from "@gteki/scene-api";
import * as THREE from "three";
import { expect, it } from "vitest";
import { buildDepatoInterior } from "../../ikebukuro/scene/depato/interior.ts";
import floorData from "../data/depato-floors.json";
import { depatoFrontages } from "../../ikebukuro/scene/depato/layout.ts";
import { loadShinjukuBundle } from "../data/bundle.ts";
import { depatoPreviewBundle, layouts } from "./depato.ts";

const source = readFileSync(new URL("../data/depato-slot-order/odakyu-shinjuku-1F-slot-order.tsv", import.meta.url), "utf8");
const rows = source.trimEnd().split(/\r?\n/).slice(1).map(line => {
  const [name, run, ordinal, side] = line.split("\t");
  return { name: name!, run: run!, ordinal: Number(ordinal), side: side! };
});
const directoryName = (name: string) => name === "４℃" ? "4℃" : name;
const supported = rows.filter(r => r.run !== "GAP" && r.run !== "rear-boutiques-right")
  .map(r => ({ ...r, name: directoryName(r.name) }));
const plan = layouts.find(l => l.input.store.id === "odakyu-shinjuku")!;
const floor = plan.floors.find(f => f.level === "1F")!;
const order = plan.input.slotOrders!["1F"]!;

it("keeps all 37 HALC directory entries and preserves the seven rear-right ordinals only in the source", () => {
  const directory = readFileSync(new URL("../data/depato-tenants/odakyu-shinjuku.tsv", import.meta.url), "utf8")
    .trimEnd().split(/\r?\n/).filter(line => line.startsWith("1F\t")).map(line => directoryName(line.split("\t")[1]!)).sort();
  expect(directory).toHaveLength(37);
  expect(floor.tenants.map(t => t.ja).sort()).toEqual(directory);
  for (const name of ["グッチ", "サンローラン"]) {
    expect(new Set(floor.tenants.filter(t => t.ja === name).map(t => t.zone_text)).size).toBe(2);
  }
  expect(floorData.slotOrders["odakyu-shinjuku-1F"]).toEqual(rows);
  expect(rows.map(r => directoryName(r.name)).sort()).toEqual(directory);
  const gaps = rows.filter(r => r.run === "GAP"), rear = rows.filter(r => r.run === "rear-boutiques-right");
  expect(gaps).toHaveLength(16);
  expect(rear.map(r => r.ordinal).sort()).toEqual([1, 2, 3, 4, 5, 6, 7]);
  expect(order.withholdGaps).toBe(true);
  expect(order.rows.filter(r => r.run === "GAP").map(r => r.name).sort()).toEqual([...gaps, ...rear].map(r => r.name).sort());
  expect(supported).toHaveLength(14);
  expect(order.rows.filter(r => r.run !== "GAP")).toEqual(supported);
});

it("keeps Odakyu's five supported runs in main-door travel order without moving any fixtures", () => {
  const bundle = depatoPreviewBundle(loadShinjukuBundle().bundle);
  const raw = floorData.stores.find(s => s.id === plan.input.store.id)!.floors.find(f => f.level === "1F")!;
  const before = depatoFrontages({ ...plan, input: { ...plan.input, slotOrders: {} } },
    { ...floor, tenants: raw.tenants }, bundle, plan.counters);
  const after = depatoFrontages(plan, floor, bundle, plan.counters);
  const bays = (front: typeof after) => front.counters.map(c => [c.x, c.z, c.facing, c.kind, c.showcaseWidth, c.dressed]);
  expect(bays(after)).toEqual(bays(before));
  expect(after.width).toBe(before.width);
  expect(after.capacity).toMatchObject({ ...before.capacity, listings: 37, gap: 23, incomplete: true, reason: expect.stringMatching(/23/) });
  const names = after.counters.flatMap(c => c.listing === undefined ? [] : [floor.tenants[c.listing]!.ja]);
  expect(names.sort()).toEqual(supported.map(r => r.name).sort());

  const { point: [x, z], inward } = plan.input.entrances[0]!;
  const [east, south] = inward!;
  for (const run of new Set(supported.map(r => r.run))) {
    const row = supported.filter(r => r.run === run).sort((a, b) => a.ordinal - b.ordinal);
    let depth = 0, distance = 0, line: number | undefined;
    for (const { name, side } of row) {
      const c = after.counters.find(b => b.listing !== undefined && floor.tenants[b.listing]!.ja === name)!;
      const dx = c.x - x, dz = c.z - z;
      const right = side === "right" ? 1 : -1;
      expect((east * dz - south * dx) * right, name).toBeGreaterThan(0);
      expect(c.facing, name).toBe(-right);
      expect(c.x, run).toBe(line ?? c.x);
      expect(east * dx + south * dz, name).toBeGreaterThan(depth);
      expect(Math.hypot(dx, dz), name).toBeGreaterThan(distance);
      line = c.x;
      depth = east * dx + south * dz;
      distance = Math.hypot(dx, dz);
    }
  }
});

it("renders one pickable sign per supported HALC listing, with no extra faces for directory-only names", () => {
  const bundle = depatoPreviewBundle(loadShinjukuBundle().bundle);
  const ctx = { THREE, bundle, enuToRenderer, quality: "low" } as SceneContext;
  const interior = buildDepatoInterior(ctx, plan);
  try {
    const [x, z] = plan.input.entrances[0]!.point;
    interior.setAvatar({ x, y: plan.height("1F"), z });
    interior.update(new THREE.PerspectiveCamera());
    const picked: number[] = [];
    interior.root.traverseVisible(mesh => {
      if (!(mesh instanceof THREE.Mesh)) return;
      expect(mesh.name).not.toBe("retail-tenant-end-signs-1F");
      if (mesh.name !== "retail-tenant-signs-1F") return;
      const indices = mesh.userData.listings as number[];
      expect(mesh.geometry.getAttribute("position").count).toBe(indices.length * 6);
      picked.push(...indices);
    });
    expect(picked.map(index => floor.tenants[index]!.ja).sort()).toEqual(supported.map(r => r.name).sort());
  } finally {
    interior.dispose();
  }
});

it("does not project a main-door guide onto Keio's south-side entrance", () => {
  const plan = layouts.find(l => l.input.store.id === "keio-shinjuku")!;
  expect(plan.input.slotOrders?.["1F"]).toBeUndefined();
});
