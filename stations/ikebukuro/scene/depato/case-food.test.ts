// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { parseStationFiles } from "@gteki/schema";
import * as THREE from "three";
import { expect, it } from "vitest";
import floorData from "../../data/depato-floors.json";
import graph from "../../gteki/graph.json";
import pois from "../../gteki/pois.json";
import manifest from "../../gteki/station.json";
import tenants from "../../gteki/tenants.json";
import { caseFood, caseFoodBoxes, foodSeed, type CaseFood, type FoodBox } from "./case-food.ts";
import { buildFrontageDisplay, retailStyle } from "./frontage-display.ts";
import { depatoFrontages } from "./layout.ts";
import { ikebukuroDepatoLayouts, previewBundle } from "./pilot.ts";

const FAMILIES: CaseFood[] = ["pastry", "wagashi", "bakery", "savoury", "assortment"];
const SPAN = 4 - 0.16, EPS = 1e-9;
const seibuB1 = (floorData.stores.find(s => s.id === "seibu-ikebukuro")!.floors.find(f => f.level === "B1")!.tenants as
  { ja: string; category?: string }[]);
const geometry = (boxes: FoodBox[]) => JSON.stringify(boxes.map(b => [b.lane, ...[b.dx, b.dy, b.dz, b.w, b.h, b.d].map(v => v.toFixed(4))]));
const top = (b: FoodBox) => b.dy + b.h / 2, bottom = (b: FoodBox) => b.dy - b.h / 2;

it("takes a family only from the listing's own directory tokens", () => {
  expect(caseFood("グルメ＆スイーツ")).toBe("assortment");
  expect(caseFood("和菓子")).toBe("wagashi");
  expect(caseFood("Fresh cake")).toBe("pastry");
  expect(caseFood("パン")).toBe("bakery");
  expect(caseFood("惣菜")).toBe("savoury");
  expect(caseFood("和菓子／グルメ＆スイーツ")).toBe("wagashi");
  expect(caseFood("和菓子／洋菓子"), "mixed families").toBe("assortment");
  for (const unknown of [null, undefined, "", "サービス・その他", "ギフトサロン", "ギフトサロン, サービス・その他", "和菓子／サービス・その他", "Japanese Candied apple"]) {
    expect(caseFood(unknown), String(unknown)).toBeNull();
  }
  // Seibu B1 lists every food counter as グルメ＆スイーツ: one neutral assortment, the gift salon and services keep the legacy blocks.
  const families = seibuB1.map(t => caseFood(t.category));
  expect(families.filter(f => f === "assortment")).toHaveLength(103);
  expect(families.filter(f => f === null)).toHaveLength(4);
});

it("keeps every family inside the case, on its trays, with stepped tops and the legacy instance budget", () => {
  const level = [new THREE.Color("#1E4FA3"), new THREE.Color("#443c36"), new THREE.Color("#e6ddcd")];
  // astraDepato.ts GIFT_WRAPS and BEAUTY_PACKS: exact colours its counter shader prints ribbons and labels on.
  const wraps = [0x6f3a3c, 0x2e4a41, 0x34405f, 0xb59a6b, 0x57465e, 0xcfc3aa, 0xe6d2cd, 0xd7cad6, 0xcdd8d2].map(h => new THREE.Color(h));
  const dist = (a: THREE.Color, b: THREE.Color) => Math.abs(a.r - b.r) + Math.abs(a.g - b.g) + Math.abs(a.b - b.b);
  for (const food of FAMILIES) for (const phone of [true, false]) for (let seed = 0; seed < 6; seed++) {
    const label = `${food} ${phone ? "phone" : "high"} ${seed}`;
    const boxes = caseFoodBoxes(food, seed, SPAN, phone);
    expect(boxes.length, label).toBeLessThanOrEqual(phone ? 8 : 28);
    expect(boxes.filter(b => b.lane === "tray"), label).toHaveLength(phone ? 2 : 4);
    for (const b of boxes) {
      expect(Math.abs(b.dz) + b.d / 2, label).toBeLessThanOrEqual(SPAN / 2 - 0.1 + EPS);
      expect(b.dx - b.w / 2, label).toBeGreaterThan(b.dy < 0.7 ? 0.075 : -0.45);
      expect(b.dx + b.w / 2, label).toBeLessThan(b.dy < 0.7 ? 0.5 : 0.06);
      // Glass lane under the riser top's line of sight, riser lane under the legacy rows' 0.83 m and the 0.93 m rail.
      expect(top(b), label).toBeLessThanOrEqual(b.dy > 0.7 ? 0.85 : 0.7);
      expect(Math.abs(Math.max(b.w, b.d) - 0.17) < 0.001 && Math.abs(Math.min(b.w, b.d) - 0.16) < 0.001, `${label} legacy pack size`).toBe(false);
      const c = new THREE.Color(b.color);
      expect(Math.max(c.r, c.g, c.b), label).toBeLessThanOrEqual(1);
      expect(level.every(l => dist(c, l) > 0.02) && wraps.every(w => dist(c, w) > 0.01), `${label} ${b.color}`).toBe(true);
      if (b.lane === "tray") { expect(bottom(b), label).toBeCloseTo(b.dx > 0 ? 0.57 : 0.71, 9); continue; }
      // Stands on a tray or on the tier below it; an upper tier steps in on both axes (chamfer / dome).
      const support = boxes.find(s => s !== b && Math.abs(top(s) - bottom(b)) < EPS &&
        Math.abs(s.dx - b.dx) <= (s.w - b.w) / 2 + EPS && Math.abs(s.dz - b.dz) <= (s.d - b.d) / 2 + EPS);
      expect(support, `${label} floating piece`).toBeDefined();
      if (support!.lane !== "tray") expect(support!.w > b.w && support!.d > b.d, `${label} step`).toBe(true);
    }
    expect(boxes.some(b => b.lane !== "tray" && bottom(b) > 0.7), `${label} riser lane`).toBe(true);
    if (!phone) expect(boxes.some(b => b.lane !== "tray" && boxes.some(s => s.lane === b.lane && s !== b && Math.abs(top(s) - bottom(b)) < EPS)), `${label} stepped tops`).toBe(true);
  }
});

it("is deterministic and varied: families, listings and pieces within a case differ", () => {
  for (const food of FAMILIES) expect(caseFoodBoxes(food, 7, SPAN, false)).toEqual(caseFoodBoxes(food, 7, SPAN, false));
  expect(foodSeed("デメル")).toBe(foodSeed("デメル"));
  expect(new Set(FAMILIES.map(f => geometry(caseFoodBoxes(f, 0, SPAN, false)))).size).toBe(5);
  const listings = seibuB1.filter(t => caseFood(t.category)).map(t => caseFoodBoxes("assortment", foodSeed(t.ja), SPAN, false));
  expect(new Set(listings.map(geometry)).size, "arrangements across Seibu B1").toBeGreaterThanOrEqual(3);
  expect(new Set(listings.map(b => b.map(p => p.color).join())).size, "palettes across Seibu B1").toBeGreaterThanOrEqual(6);
  for (const boxes of listings) {
    const items = boxes.filter(b => b.lane !== "tray");
    expect(new Set(items.map(b => b.h.toFixed(4))).size).toBeGreaterThan(2);
    expect(new Set(items.map(b => b.d.toFixed(4))).size).toBeGreaterThan(2);
    expect(new Set(items.map(b => b.color)).size).toBeGreaterThan(2);
  }
});

it("replaces Seibu B1's food blocks in the same per-floor batch at the legacy instance count on both tiers", () => {
  const station = parseStationFiles(manifest, graph, pois, tenants);
  if (!station.ok) throw new Error("Ikebukuro station files failed validation");
  const plan = ikebukuroDepatoLayouts().find(layout => layout.input.store.id === "seibu-ikebukuro")!;
  const floor = plan.floors.find(f => f.level === "B1")!;
  const { width, counters } = depatoFrontages(plan, floor, previewBundle(station.bundle), plan.counters);
  const anonymous = counters.map(({ listing: _, ...bay }) => bay);
  const food = counters.filter(bay => bay.listing !== undefined && caseFood(floor.tenants[bay.listing]?.category));
  const other = counters.filter(bay => !food.includes(bay));
  expect(food.length).toBeGreaterThan(90);
  const build = (bays: typeof counters, phone: boolean) =>
    buildFrontageDisplay(THREE, retailStyle("seibu-ikebukuro"), floor, plan.height("B1"), 4, width, bays, phone);
  for (const phone of [true, false]) {
    const real = build(counters, phone), legacy = build(anonymous, phone), again = build(counters, phone);
    expect(real.count, "instances").toBe(legacy.count);
    expect(real.geometry.index!.count / 3 * real.count, "triangles").toBe(legacy.geometry.index!.count / 3 * legacy.count);
    expect(Array.from(again.instanceMatrix.array)).toEqual(Array.from(real.instanceMatrix.array));
    expect(Array.from(again.instanceColor!.array)).toEqual(Array.from(real.instanceColor!.array));
    expect(Array.from(real.instanceMatrix.array)).not.toEqual(Array.from(legacy.instanceMatrix.array));
    // Non-food and anonymous cases keep the legacy geometry exactly.
    const kept = build(other, phone), keptLegacy = build(other.map(({ listing: _, ...bay }) => bay), phone);
    expect(Array.from(kept.instanceMatrix.array)).toEqual(Array.from(keptLegacy.instanceMatrix.array));
    for (const mesh of [real, legacy, again, kept, keptLegacy]) { mesh.geometry.dispose(); (mesh.material as THREE.Material).dispose(); mesh.dispose(); }
  }
});
