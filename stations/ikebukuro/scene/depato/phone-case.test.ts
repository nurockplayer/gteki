// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { parseStationFiles } from "@gteki/schema";
import * as THREE from "three";
import { beforeEach, expect, it, vi } from "vitest";
import floorData from "../../data/depato-floors.json";
import graph from "../../gteki/graph.json";
import pois from "../../gteki/pois.json";
import manifest from "../../gteki/station.json";
import stationTenants from "../../gteki/tenants.json";
import { buildFrontageDisplay, retailStyle } from "./frontage-display.ts";
import { depatoFrontages } from "./layout.ts";
import { phoneCase } from "./phone-case.ts";
import { ikebukuroDepatoLayouts, previewBundle } from "./pilot.ts";
import { buildSeibuPatisserie, clearCaseBlocks, patisserieBatch } from "./seibu-patisserie.ts";
import { buildTobuJewels, tobuJewelBatch, type TobuJewelBay } from "./tobu-jewels.ts";

// The real builders, counted.
vi.mock("./seibu-patisserie.ts", async original => {
  const real = await original<typeof import("./seibu-patisserie.ts")>();
  return { ...real, buildSeibuPatisserie: vi.fn(real.buildSeibuPatisserie) };
});
vi.mock("./tobu-jewels.ts", async original => {
  const real = await original<typeof import("./tobu-jewels.ts")>();
  return { ...real, buildTobuJewels: vi.fn(real.buildTobuJewels) };
});
beforeEach(() => { vi.clearAllMocks(); });

const station = parseStationFiles(manifest, graph, pois, stationTenants);
if (!station.ok) throw new Error("Ikebukuro station files failed validation");
const plan = ikebukuroDepatoLayouts().find(layout => layout.input.store.id === "seibu-ikebukuro")!;
const floor = plan.floors.find(f => f.level === "B1")!, y = plan.height("B1");
const { width, counters } = depatoFrontages(plan, floor, previewBundle(station.bundle), plan.counters);
const rows = floorData.slotOrders["seibu-ikebukuro-B1F"];
const desktop = patisserieBatch(floor.tenants, rows, y, width, counters)!;

/** The phone tier's own display, in a group as the interior holds it. */
function phoneDisplay() {
  const display = buildFrontageDisplay(THREE, retailStyle("seibu-ikebukuro"), floor, y, 4, width, counters, true);
  const group = new THREE.Group();
  group.add(display);
  return { display, group };
}
const extras = (group: THREE.Object3D) => group.children.slice(1) as THREE.Mesh<THREE.BufferGeometry, THREE.Material>[];
/** Every instance that still has a volume, matrix and colour. */
const solidBoxes = (mesh: THREE.InstancedMesh) => {
  const m = new THREE.Matrix4(), colour = new THREE.Color(), out: string[] = [];
  for (let i = 0; i < mesh.count; i++) {
    mesh.getMatrixAt(i, m);
    mesh.getColorAt(i, colour);
    if (m.determinant() !== 0) out.push([...m.elements, ...colour.toArray()].join());
  }
  return out;
};
const countDisposals = (meshes: readonly THREE.Mesh<THREE.BufferGeometry, THREE.Material>[]) => {
  const freed = { count: 0 };
  for (const mesh of meshes) {
    mesh.geometry.addEventListener("dispose", () => { freed.count++; });
    mesh.material.addEventListener("dispose", () => { freed.count++; });
  }
  return freed;
};

it("lists the desktop's Seibu cases and builds nothing until one is shown", () => {
  const { display, group } = phoneDisplay(), version = display.instanceMatrix.version;
  const cases = phoneCase(THREE, display, floor.tenants, y, counters, null, { rows, width });
  expect(cases.bays).toEqual(desktop.bays.map(({ bay }) => ({ x: bay.x, z: bay.z, facing: bay.facing < 0 ? -1 : 1, listing: bay.listing })));
  cases.show(null);
  expect(buildSeibuPatisserie).not.toHaveBeenCalled();
  expect(group.children).toEqual([display]);
  expect(display.instanceMatrix.version).toBe(version);

  cases.show(cases.bays[0]!.listing);
  cases.show(cases.bays[0]!.listing);
  expect(buildSeibuPatisserie).toHaveBeenCalledTimes(1);
  expect(vi.mocked(buildSeibuPatisserie).mock.calls[0]![6]).toEqual([desktop.bays[0]!.bay]);
  expect(buildTobuJewels).not.toHaveBeenCalled();
  cases.dispose();
});

it("shows one Seibu case as the desktop does, frees it on a switch and restores the display exactly", () => {
  const { display, group } = phoneDisplay(), reference = phoneDisplay().display;
  const matrices = display.instanceMatrix.array.slice(), colours = display.instanceColor!.array.slice(), count = display.count;
  const cases = phoneCase(THREE, display, floor.tenants, y, counters, null, { rows, width });
  const restored = () => {
    expect(display.instanceMatrix.array).toEqual(matrices);
    expect(display.instanceColor!.array).toEqual(colours);
    expect(display.count).toBe(count);
  };
  const shows = (stocked: (typeof desktop.bays)[number]) => {
    const pair = extras(group);
    expect(pair.map(mesh => mesh.name)).toEqual(["seibu-patisserie-B1", "seibu-patisserie-pools-B1"]);
    for (const [i, part] of (["goods", "glow"] as const).entries()) {
      const [first, end] = stocked[part];
      expect(pair[i]!.geometry.getAttribute("position").array).toEqual(desktop[part].position.slice(first * 3, end * 3));
    }
    return pair;
  };
  const [first, second] = [desktop.bays[0]!, desktop.bays.at(-1)!];

  display.instanceMatrix.clearUpdateRanges();
  cases.show(first.bay.listing!);
  const old = shows(first), freed = countDisposals(old);
  // case-food.ts puts 8 plain pieces in a phone case. Only they are uploaded, and what is left is what the desktop leaves.
  expect(clearCaseBlocks(THREE, reference, y, [first])).toBe(8);
  expect(solidBoxes(display)).toEqual(solidBoxes(reference));
  expect(display.instanceMatrix.updateRanges.reduce((sum, range) => sum + range.count, 0)).toBe(8 * 16);

  cases.show(second.bay.listing!);
  expect(freed.count).toBe(4);
  const last = countDisposals(shows(second)), again = phoneDisplay().display;
  clearCaseBlocks(THREE, again, y, [second]);
  expect(solidBoxes(display), "the first case has its blocks back").toEqual(solidBoxes(again));

  cases.show(null);
  expect(last.count).toBe(4);
  expect(group.children).toEqual([display]);
  restored();

  cases.show(first.bay.listing!);
  const final = countDisposals(extras(group));
  cases.dispose();
  cases.dispose();
  expect(final.count).toBe(4);
  expect(group.children).toEqual([display]);
  restored();
});

it("shows one Tobu jewellery bay at a time and leaves the display alone", () => {
  const listings = [{ ja: "見本い", category: "アクセサリー" }, { ja: "見本ろ", category: "洋品雑貨 / アクセサリー" }, { ja: "傘", category: "洋品雑貨" }];
  const bay = (listing: number | undefined, more: Partial<TobuJewelBay> = {}) =>
    ({ x: 0, z: (listing ?? 0) * 5, facing: listing === 1 ? -1 : 1, listing, kind: "accessories", showcaseWidth: 4, ...more });
  const bays = [bay(0), bay(1), bay(2), bay(undefined), bay(0, { kind: "boutique" }), bay(1, { showcaseWidth: undefined })];
  const floorBatch = tobuJewelBatch(listings, 10, bays)!;
  const { display, group } = phoneDisplay(), matrices = display.instanceMatrix.array.slice(), version = display.instanceMatrix.version;
  const cases = phoneCase(THREE, display, listings, 10, bays, null);
  expect(cases.bays).toEqual([{ x: 0, z: 0, facing: 1, listing: 0 }, { x: 0, z: 5, facing: -1, listing: 1 }]);
  expect(buildTobuJewels).not.toHaveBeenCalled();

  let freed = { count: 0 };
  for (const [i, { listing }] of cases.bays.entries()) {
    cases.show(listing);
    expect(freed.count).toBe(i ? 4 : 0);
    const pair = extras(group);
    expect(pair.map(mesh => mesh.name)).toEqual(["tobu-jewels-1F", "tobu-jewels-glass-1F"]);
    for (const [j, part] of (["solid", "clear"] as const).entries()) {
      const [first, count] = floorBatch.bays[i]![part];
      expect(pair[j]!.geometry.getAttribute("position").array).toEqual(new Float32Array(floorBatch[part].position.slice(first * 3, (first + count) * 3)));
    }
    freed = countDisposals(pair);
  }
  expect(vi.mocked(buildTobuJewels).mock.calls.map(call => call[4])).toEqual([[bays[0]], [bays[1]]]);
  expect(buildSeibuPatisserie).not.toHaveBeenCalled();
  cases.show(2);
  expect(freed.count).toBe(4);
  expect(group.children, "a listing with no dressed bay shows nothing").toEqual([display]);
  cases.dispose();
  expect(display.instanceMatrix.array).toEqual(matrices);
  expect(display.instanceMatrix.version).toBe(version);
});
