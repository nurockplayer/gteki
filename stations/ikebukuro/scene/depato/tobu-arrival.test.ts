// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { readFileSync } from "node:fs";
import { enuToRenderer } from "../../../../packages/geo/src/index.ts";
import type { SceneContext } from "@gteki/scene-api";
import { parseStationFiles } from "@gteki/schema";
import * as THREE from "three";
import { expect, it, vi } from "vitest";
import floorData from "../../data/depato-floors.json";
import graph from "../../gteki/graph.json";
import pois from "../../gteki/pois.json";
import manifest from "../../gteki/station.json";
import tenants from "../../gteki/tenants.json";
import { depatoFrontages } from "./layout.ts";
import { ikebukuroDepatoLayouts, previewBundle } from "./pilot.ts";
import { tobuArrivalBays, tobuZonePlaques } from "./tobu-arrival.ts";
import { buildTobuInterior } from "./tobu-interior.ts";

const id = "tobu-ikebukuro", level = "1F";
const sourced = floorData.stores.find(store => store.id === id)!.floors.find(floor => floor.level === level)!.tenants;
const station = () => {
  const parsed = parseStationFiles(manifest, graph, pois, tenants);
  if (!parsed.ok) throw new Error("Ikebukuro station files failed validation");
  return previewBundle(parsed.bundle);
};

it("groups every sourced Tobu 1F listing by its 番地 and keeps aisle sides unclaimed", () => {
  // Every slot-order row stays GAP: the directory gives zones, not side or order.
  const rows = readFileSync(new URL("../../data/depato-slot-order/tobu-ikebukuro-1F-slot-order.tsv", import.meta.url), "utf8")
    .trim().split("\n").slice(1).map(line => line.split("\t"));
  expect(rows.map(([name]) => name).sort()).toEqual(sourced.map(t => t.ja).sort());
  expect(rows.every(([, run, ordinal, side]) => run === "GAP" && !ordinal && !side)).toBe(true);

  const plan = ikebukuroDepatoLayouts().find(layout => layout.input.store.id === id)!;
  expect(plan.input.slotOrders?.[level]).toBeUndefined();
  const { counters, capacity } = depatoFrontages(plan, plan.floors.find(f => f.level === level)!, station(), plan.counters);
  expect(capacity.gap).toBe(0);
  expect(counters.map(c => c.listing).sort((a, b) => a! - b!)).toEqual(sourced.map((_, i) => i));
  expect(new Set(counters.map(c => `${c.x},${c.z}`)).size).toBe(sourced.length);

  // Each 番地 is one unbroken run of the walk; 1–5番地 (the accessories wing) all precede 9–11番地.
  const walk = tobuArrivalBays(sourced);
  const zones = walk.map(bay => bay.tenant.zone_text!);
  for (const zone of new Set(zones)) expect(zones.lastIndexOf(zone) - zones.indexOf(zone) + 1, zone).toBe(zones.filter(z => z === zone).length);
  const n = (zone: string) => Number(zone.match(/(\d+)番地$/u)![1]);
  expect(Math.max(...zones.filter(z => n(z) <= 5).map(z => zones.lastIndexOf(z)))).toBeLessThan(Math.min(...zones.filter(z => n(z) >= 9).map(z => zones.indexOf(z))));
  // The walk is what the layout places.
  for (const bay of walk) expect(counters.find(c => c.listing === bay.listing), bay.tenant.ja).toMatchObject({ x: bay.point[0], z: bay.point[1], facing: bay.facing });

  // Guide pairs share a face with no bay between them; アークテリクス (11) stands apart from デサント (10).
  const at = (ja: string) => counters.find(c => sourced[c.listing!]!.ja === ja)!;
  const neighbours = (a: string, b: string) => {
    const [p, q] = [at(a), at(b)];
    return p.x === q.x && p.facing === q.facing && !counters.some(c => c.x === p.x && c.facing === p.facing &&
      c.z > Math.min(p.z, q.z) && c.z < Math.max(p.z, q.z));
  };
  expect(neighbours("サンリオショップ", "ティファニー")).toBe(true);
  expect(neighbours("サロモン", "デサント")).toBe(true);
  expect(at("アークテリクス").x).not.toBe(at("デサント").x);
  expect(["マックスマーラ", "サロモン", "デサント", "アークテリクス"].map(ja => at(ja).display)).toEqual(Array(4).fill("fashion"));

  // Plaques quote zone_text verbatim and cover every zone.
  const plaques = tobuZonePlaques(sourced);
  expect(new Set(plaques.map(p => p.ja))).toEqual(new Set(sourced.map(t => t.zone_text)));
  expect(plaques.length).toBeLessThanOrEqual(12);
});

it("paints the zone plaques into the Tobu board atlas beside all 37 fascia names", () => {
  const plan = ikebukuroDepatoLayouts().find(layout => layout.input.store.id === id)!;
  const ink: string[] = [];
  vi.stubGlobal("document", {
    createElement: () => ({
      width: 1, height: 1,
      getContext: () => ({
        font: "",
        measureText(text: string) { return { width: text.length * Number(this.font.match(/([\d.]+)px/)![1]) }; },
        fillRect() {},
        fillText(text: string) { ink.push(text); },
      }),
    }),
  });
  const interior = buildTobuInterior({ THREE, bundle: station(), enuToRenderer, quality: "high" } as SceneContext, plan, new THREE.Texture());
  try {
    const { point: [x, z] } = plan.input.entrances.find(e => e.level === level)!;
    interior.setAvatar({ x, y: plan.height(level), z });
    interior.update(new THREE.PerspectiveCamera());
    for (const plaque of tobuZonePlaques(sourced)) expect(ink).toEqual(expect.arrayContaining([plaque.ja, plaque.en]));
    const listings = new Set<number>();
    let atlas = 0;
    interior.root.traverseVisible(object => {
      if (object.name === `retail-tenant-signs-${level}`) object.userData.listings.forEach((i: number) => listings.add(i));
      if (object.name === `retail-board-${level}-atlas`) atlas++;
    });
    expect([...listings].sort((a, b) => a - b)).toEqual(sourced.map((_, i) => i));
    expect(atlas).toBe(1);
  } finally {
    interior.dispose();
    vi.unstubAllGlobals();
  }
}, 30_000);
