// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import type { SceneContext } from "@gteki/scene-api";
import { parseStationFiles } from "@gteki/schema";
import * as THREE from "three";
import { expect, it } from "vitest";
import { enuToRenderer } from "../../../../packages/geo/src/index.ts";
import floorData from "../../data/depato-floors.json";
import graph from "../../gteki/graph.json";
import pois from "../../gteki/pois.json";
import manifest from "../../gteki/station.json";
import stationTenants from "../../gteki/tenants.json";
import { caseFood } from "./case-food.ts";
import { buildFrontageDisplay, retailStyle } from "./frontage-display.ts";
import { buildDepatoInterior } from "./interior.ts";
import { depatoFrontages } from "./layout.ts";
import { ikebukuroDepatoLayouts, previewBundle } from "./pilot.ts";
import { PATISSERIE_CASE, PATISSERIE_CASE_BUDGET, PATISSERIE_FLOOR_BUDGET, clearCaseBlocks, patisserieBatch, patisserieSet } from "./seibu-patisserie.ts";

const rows = floorData.slotOrders["seibu-ikebukuro-B1F"];
const station = parseStationFiles(manifest, graph, pois, stationTenants);
if (!station.ok) throw new Error("Ikebukuro station files failed validation");
const bundle = previewBundle(station.bundle);
const plan = ikebukuroDepatoLayouts().find(layout => layout.input.store.id === "seibu-ikebukuro")!;
const floor = plan.floors.find(f => f.level === "B1")!, y = plan.height("B1");
const { width, counters } = depatoFrontages(plan, floor, bundle, plan.counters);
const batch = patisserieBatch(floor.tenants, rows, y, width, counters)!;

it("stocks a case only from the guide's food category and row", () => {
  const sweets = { ja: "あ", category: "グルメ＆スイーツ" };
  expect(patisserieSet(sweets, [{ name: "あ", run: "sweets-inner-east-left" }])).toBe("sweets");
  expect(patisserieSet(sweets, [{ name: "あ", run: "gate-bakery-left" }]), "a bakery row shows closed gifts, not cakes").toBe("gifts");
  expect(patisserieSet(sweets, [{ name: "あ", run: "GAP" }])).toBeNull();
  expect(patisserieSet(sweets, [])).toBeNull();
  expect(patisserieSet({ ja: "あ", category: "サービス・その他" }, [{ name: "あ", run: "sweets-inner-east-left" }])).toBeNull();
  expect(patisserieSet(undefined, rows)).toBeNull();

  const stocked = new Set(batch.bays.map(({ bay }) => bay.listing));
  expect(stocked.size, "one case a listing").toBe(batch.bays.length);
  const foodBays = counters.filter(bay => bay.listing !== undefined && caseFood(floor.tenants[bay.listing]!.category));
  expect(batch.bays.map(({ bay }) => bay)).toEqual(foodBays);
  for (const name of ["日比谷花壇", "ギフトサロン", "香 仏具", "リンベルブティック"]) {
    expect(stocked, name).not.toContain(floor.tenants.findIndex(tenant => tenant.ja === name));
  }
});

it("keeps every piece inside its own case and the floor inside its budget", () => {
  for (const { bay, span, triangles, goods, glow } of batch.bays) {
    const label = floor.tenants[bay.listing!]!.ja;
    expect(triangles, label).toBeLessThanOrEqual(PATISSERIE_CASE_BUDGET);
    for (const [{ position }, [from, to]] of [[batch.goods, goods], [batch.glow, glow]] as const) {
      const low = [Infinity, Infinity, Infinity], high = [-Infinity, -Infinity, -Infinity];
      for (let v = from; v < to; v++) {
        const local = [(position[v * 3]! - bay.x) * bay.facing, position[v * 3 + 1]! - y, position[v * 3 + 2]! - bay.z];
        local.forEach((value, axis) => { low[axis] = Math.min(low[axis]!, value); high[axis] = Math.max(high[axis]!, value); });
      }
      expect(low[0], label).toBeGreaterThan(PATISSERIE_CASE.x0);
      expect(high[0], label).toBeLessThan(PATISSERIE_CASE.x1);
      expect(low[1], label).toBeGreaterThan(PATISSERIE_CASE.y0 - 1e-4);
      expect(high[1], label).toBeLessThan(PATISSERIE_CASE.y1);
      expect(Math.max(-low[2]!, high[2]!), label).toBeLessThan(span / 2 - PATISSERIE_CASE.endGap);
    }
  }
  const triangles = (batch.goods.index.length + batch.glow.index.length) / 3;
  console.info(`Seibu B1 sweets: ${batch.bays.length} cases, ${triangles} triangles`);
  expect(triangles).toBeLessThan(PATISSERIE_FLOOR_BUDGET);
});

it("winds every face to its normal on both sides of the aisle", () => {
  expect(new Set(batch.bays.map(({ bay }) => bay.facing))).toEqual(new Set([-1, 1]));
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3();
  let wrong = 0;
  for (const { position, normal, index } of [batch.goods, batch.glow]) for (let t = 0; t < index.length; t += 3) {
    const [i, j, k] = [index[t]!, index[t + 1]!, index[t + 2]!];
    a.fromArray(position, i * 3); b.fromArray(position, j * 3).sub(a); c.fromArray(position, k * 3).sub(a);
    if (b.cross(c).dot(n.fromArray(normal, i * 3)) <= 0) wrong++;
  }
  expect(wrong).toBe(0);
});

it("takes the plain blocks out of the stocked cases and leaves the rest of the fittings", () => {
  const keys = (mesh: THREE.InstancedMesh) => {
    const m = new THREE.Matrix4(), colour = new THREE.Color();
    return Array.from({ length: mesh.count }, (_, i) => {
      mesh.getMatrixAt(i, m); mesh.getColorAt(i, colour);
      return [...m.elements, ...colour.toArray()].join();
    });
  };
  const build = (bays: typeof counters) => buildFrontageDisplay(THREE, retailStyle("seibu-ikebukuro"), floor, y, 4, width, bays);
  const display = build(counters), before = keys(display);
  const removed = clearCaseBlocks(THREE, display, y, batch.bays), after = keys(display);
  // case-food.ts places 28 pieces in a case on the high tier: 4 trays, 8 packs, 8 boxes and their 8 lids.
  expect(removed).toBe(batch.bays.length * 28);
  expect(after).toHaveLength(before.length - removed);
  const kept = new Set(before);
  expect(after.every(key => kept.has(key))).toBe(true);
  // Cases without sweets keep every box (an unlisted case's colours follow its index, so compare the boxes alone).
  const boxOnly = (key: string) => key.split(",").slice(0, 16).join();
  const others = build(counters.filter(bay => !batch.bays.some(stocked => stocked.bay === bay)));
  const left = new Set(after.map(boxOnly));
  expect(keys(others).every(key => left.has(boxOnly(key)))).toBe(true);
  for (const mesh of [display, others]) { mesh.geometry.dispose(); (mesh.material as THREE.Material).dispose(); mesh.dispose(); }
});

it("adds two draws on Seibu B1's high tier, none on the phone tier, and releases them", () => {
  const sweetsIn = (root: THREE.Object3D) => {
    const found: THREE.Mesh[] = [];
    root.traverse(object => { if (object.name.startsWith("seibu-patisserie")) found.push(object as THREE.Mesh); });
    return found;
  };
  const open = (quality: "low" | "high", id = "seibu-ikebukuro") => {
    const layout = ikebukuroDepatoLayouts().find(l => l.input.store.id === id)!;
    const interior = buildDepatoInterior({ THREE, bundle, enuToRenderer, quality, previewNext: true } as SceneContext, layout);
    interior.setAvatar({ x: layout.aisleX, y: layout.height("B1"), z: layout.stair.to + 2 });
    interior.update(new THREE.PerspectiveCamera());
    return interior;
  };
  const high = open("high"), found = sweetsIn(high.root);
  try {
    expect(found.map(mesh => mesh.name)).toEqual(["seibu-patisserie-B1", "seibu-patisserie-pools-B1"]);
    let released = 0;
    for (const mesh of found) {
      mesh.geometry.addEventListener("dispose", () => { released++; });
      (mesh.material as THREE.Material).addEventListener("dispose", () => { released++; });
    }
    high.update(new THREE.PerspectiveCamera(), 0, 0, false);
    expect(released).toBe(4);
    expect(sweetsIn(high.root)).toHaveLength(0);
  } finally { high.dispose(); }
  for (const other of [open("low"), open("high", "ikebukuro-parco")]) {
    try {
      expect(other.root.getObjectByName("retail-display-B1")).toBeDefined();
      expect(sweetsIn(other.root)).toHaveLength(0);
    } finally { other.dispose(); }
  }
});
