// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { parseStationFiles } from "@gteki/schema";
import * as THREE from "three";
import { expect, it } from "vitest";
import graph from "../../gteki/graph.json";
import pois from "../../gteki/pois.json";
import manifest from "../../gteki/station.json";
import stationTenants from "../../gteki/tenants.json";
import { foodSeed } from "./case-food.ts";
import { buildFrontageDisplay, retailStyle } from "./frontage-display.ts";
import { GALLERY_STOCK_LIMIT, galleryFixture, galleryStock, type GalleryBox, type GalleryDisplay } from "./gallery-stock.ts";
import { depatoFrontages } from "./layout.ts";
import { previewBundle } from "./pilot.ts";
import { upperGalleryPlan } from "./upper-gallery.ts";

const station = parseStationFiles(manifest, graph, pois, stationTenants);
if (!station.ok) throw new Error("Ikebukuro station files failed validation");
const bundle = previewBundle(station.bundle);
const STORES = ["seibu-ikebukuro", "ikebukuro-parco", "ikebukuro-pparco", "esola-ikebukuro", "lumine-ikebukuro"];

const stock = (category: string, display: GalleryDisplay, { phone = false, listing = 0, seed = 0, riser = 0.71, canopy = 1.99 } = {}) =>
  galleryStock({ category, display, listing, seed, phone, metal: "#34363d", riser, canopy });
/** Every listed bay of the five stores' rooms. */
const bays = STORES.flatMap(store => Array.from({ length: 9 }, (_, i) => `${i + 2}F`).flatMap(level => {
  const plan = upperGalleryPlan(store, level);
  return (plan?.input.floorTreatments?.[level]?.features ?? []).map(({ listing, display }) => {
    const { ja, category = "" } = plan!.floors[0]!.tenants[listing]!;
    return { label: `${store} ${level} ${ja}`, category, display: display!, listing, seed: foodSeed(ja), lumine: store === "lumine-ikebukuro" };
  });
}));
const extent = ({ dx, dy, dz, w, h, d, tilt, yaw }: GalleryBox) => {
  const c = Math.abs(Math.cos(tilt)), s = Math.abs(Math.sin(tilt)), turn = yaw === undefined ? null : (w + d) / 2 * Math.SQRT1_2;
  const half = [turn ?? w / 2, (c * h + s * d) / 2, turn ?? (c * d + s * h) / 2] as const;
  return { x0: dx - half[0], x1: dx + half[0], y0: dy - half[1], y1: dy + half[1], z: Math.abs(dz) + half[2] };
};

it.each([true, false])("keeps every bay's goods inside its shop and the box budget (phone %s)", phone => {
  expect(bays.length).toBeGreaterThan(200);
  const seen = new Set<string>();
  for (const { label, category, display, listing, seed, lumine } of bays) {
    const riser = lumine ? 0.74 : 0.71, canopy = lumine ? 2.11 : 1.99;
    const boxes = stock(category, display, { phone, listing, seed, riser, canopy });
    if (!boxes) continue;
    seen.add(display);
    expect(boxes.length, label).toBeLessThanOrEqual(GALLERY_STOCK_LIMIT[phone ? "phone" : "desktop"]);
    // Portal between its panels; case under its canopy; lit back over the cosmetics lid; shelves on the counter.
    const [x0, x1, y0, y1, z]: readonly [number, number, number, number, number] = display === "fashion" || display === "accessories" ? [-1.41, 0.35, 0, 1.99, 1.81] :
      display === "beauty" ? [-0.391, -0.2, 1.1, 1.62, 1.72] : display === "neutral" ? [-0.46, 0.2, 0.95, 1.96, 1.62] :
        [-0.47, 0.498, 0.5875, canopy, 1.81];
    for (const box of boxes) {
      const e = extent(box), slack = 0.002;
      const inside = e.x0 >= x0 - slack && e.x1 <= x1 + slack && e.y0 >= y0 - slack && e.y1 <= y1 + slack && e.z <= z + slack;
      if (!inside) expect.fail(`${label}: ${JSON.stringify({ box, e })}`);
      // Dishes clear the glass rail, and the viewer's own trays must not land on them.
      if (box.row === "glass" || box.row === "riser") expect(e.y1, label).toBeLessThan(0.9);
    }
  }
  expect([...seen].sort()).toEqual(["accessories", "beauty", "dining", "fashion", "food", "neutral"]);
});

it.each([true, false])("never repeats a piece on one shelf, rail or plinth (phone %s)", phone => {
  for (const { label, category, display, listing, seed } of bays) {
    const items = new Map<string, GalleryBox[]>();
    for (const box of stock(category, display, { phone, listing, seed }) ?? []) {
      if (!box.row) continue;
      const key = `${box.row}/${box.item}`;
      items.set(key, [...items.get(key) ?? [], box]);
    }
    const shapes = new Set<string>();
    for (const [key, boxes] of items) {
      const origin = boxes[0]!.dz;
      const shape = key.split("/")[0] + boxes.map(b => [b.dx, b.dy, b.dz - origin, b.w, b.h, b.d].map(v => v.toFixed(5)).join() + b.color).join(" ");
      expect(shapes.has(shape), `${label} ${key}`).toBe(false);
      shapes.add(shape);
    }
  }
});

it("stands each sample dish on its own lane", () => {
  for (const { label, category, display, listing, seed } of bays) {
    if (display !== "dining" && display !== "food") continue;
    const low = new Map<string, number>();
    for (const { row, item, dy, h } of stock(category, display, { listing, seed })!) {
      if (row) low.set(`${row}/${item}`, Math.min(low.get(`${row}/${item}`) ?? Infinity, dy - h / 2));
    }
    expect(low.size, label).toBe(10);
    for (const [key, base] of low) expect(base, `${label} ${key}`).toBeCloseTo(key.startsWith("glass") ? 0.5875 : 0.71, 4);
  }
});

it("gives different guide categories different goods, and none to services", () => {
  const families: [string, GalleryDisplay][] = [
    ["レディスファッション", "fashion"], ["Men's", "fashion"], ["呉服・和装小物", "fashion"], ["水着", "fashion"], ["Socks", "fashion"],
    ["オーダースーツ", "fashion"], ["シューズ", "accessories"], ["バッグ", "accessories"], ["ジュエリー・アクセサリー", "accessories"],
    ["コスメショップ", "beauty"], ["フレグランス", "beauty"], ["Glasses／Sunglasses", "neutral"], ["Watch", "neutral"],
    ["Character goods", "neutral"], ["Trading card games", "neutral"], ["Soft vinyl figure／Capsule toy", "neutral"], ["書籍", "neutral"],
    ["江戸前寿司", "dining"], ["自家製うどん", "dining"], ["ハンバーガー", "dining"], ["パンケーキ", "dining"], ["カフェ", "dining"],
  ];
  const outlines = families.map(([category, display]) =>
    JSON.stringify(stock(category, display)!.filter(b => b.row).map(({ dx, dy, dz, w, h, d }) => [dx, dy, dz, w, h, d])));
  expect(new Set(outlines).size).toBe(families.length);
  for (const category of ["歯科", "旅行代理店", "Fortune-telling", "Ophthalmology／Clinic", "Credit card counter", "Music／CD／DVD", ""]) {
    expect(stock(category, "neutral"), category).toBeNull();
  }
  // These already have their own fittings: the optical mesh and the glazed jewel case.
  for (const category of ["メガネ・サングラス", "Jewelry"]) expect(stock(category, "accessories"), category).toBeNull();
});

it("adds the goods to the room's one batch only on the detached floors", () => {
  const plan = upperGalleryPlan("ikebukuro-parco", "2F")!, floor = plan.floors[0]!;
  const { width, counters } = depatoFrontages(plan, floor, bundle, [], () => true);
  const palette = plan.input.floorTreatments?.["2F"]?.palette ?? plan.input.palette;
  const build = (level: string, figures: [number, number][] = [], racks: [number, number][] = []) => {
    const mesh = buildFrontageDisplay(THREE, retailStyle("ikebukuro-parco"), { ...floor, level }, 0, 4, width, counters, true, palette, true, [], racks, figures);
    const { count } = mesh;
    expect(mesh.children).toHaveLength(0);
    mesh.geometry.dispose();
    (mesh.material as THREE.Material).dispose();
    return count;
  };
  const goods = counters.reduce((sum, { listing, display }) => {
    const { ja, category = "" } = floor.tenants[listing!]!;
    return sum + (stock(category, display!, { phone: true, listing: listing!, seed: foodSeed(ja) })?.length ?? 0);
  }, 0);
  const room = build("2F");
  expect(room).toBeGreaterThan(goods);
  expect(build("1F"), "a station floor keeps its own stock").not.toBe(room);
  expect(build("2F", [[92.5, -136]]) - room).toBe(galleryFixture("figure", 0, true, "").length);
  expect(build("2F", [], [[92.5, -131]]) - room).toBe(galleryFixture("rack", 0, true, "").length);
});
