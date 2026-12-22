// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { enuToRenderer } from "@gteki/geo";
import type { SceneContext } from "@gteki/scene-api";
import { parseStationFiles } from "@gteki/schema";
import * as THREE from "three";
import { expect, it, vi } from "vitest";
import directory from "../../../../stations/ikebukuro/data/depato-floors.json";
import graph from "../../../../stations/ikebukuro/gteki/graph.json";
import manifest from "../../../../stations/ikebukuro/gteki/station.json";
import pois from "../../../../stations/ikebukuro/gteki/pois.json";
import tenants from "../../../../stations/ikebukuro/gteki/tenants.json";
import { buildDepatoInterior } from "../../../../stations/ikebukuro/scene/depato/interior.ts";
import { depatoFrontages } from "../../../../stations/ikebukuro/scene/depato/layout.ts";
import { previewBundle } from "../../../../stations/ikebukuro/scene/depato/pilot.ts";
import { upperGalleryPlan } from "../../../../stations/ikebukuro/scene/depato/upper-gallery.ts";
import { loadExhibitPlan, loadStoreAtlas } from "./storeAtlas.ts";

const id = "seibu-ikebukuro", source = "https://www.sogo-seibu.jp/ikebukuro/floor-guide";
const counts = [7, 48, 17, 23, 19, 14];
const levels = counts.map((_, i) => (i + 2) + "F");

it("offers only the six complete main-building rows in the opted-in preview and keeps each annex entry separate", async () => {
  const station = parseStationFiles(manifest, graph, pois, tenants);
  if (!station.ok) throw new Error("Invalid station");
  const bundle = previewBundle(station.bundle), before = JSON.stringify(bundle);
  const ordinary = (await loadStoreAtlas("ikebukuro", bundle)).find(s => s.id === id)!;
  const preview = (await loadStoreAtlas("ikebukuro", bundle, true)).find(s => s.id === id)!;
  expect(ordinary.floors.map(f => f.level)).toEqual(["B2", "B1", "1F"]);
  expect(preview.floors.slice(0, 3)).toEqual(ordinary.floors);
  expect(preview.floors.filter(f => f.exhibit).map(f => f.level)).toEqual(levels);
  expect(preview.exitPoiId).toBeNull();
  expect(preview.directoryFloors).toEqual(ordinary.directoryFloors);
  const annex = preview.directoryFloors!.filter(f => f.source === source + "/annex-bookstore" && levels.includes(f.level));
  expect(annex.map(f => f.level)).toEqual(levels.slice(0, 5));
  expect(annex[0]).toMatchObject({ coverage: "partial", read: "2026-12-23" });
  expect(annex[0]!.tenants).toEqual([
    { ja: "無印良品", en: "MUJI" }, { ja: "同仁堂薬局", en: "DOJINDO-PHARMACY" }, { ja: "免税手続きのご案内", en: "TAX REFUND COUNTER" },
  ]);
  for (const f of annex.slice(1)) expect(f).toMatchObject({ coverage: "unknown", tenants: [] });
  expect(await loadExhibitPlan("ikebukuro", station.bundle, id, "2F")).toBeNull();
  for (const level of ["B2", "B1", "1F", "8F", "9F", "RF", "2f"]) expect(upperGalleryPlan(id, level)).toBeNull();

  const ctx = { THREE, enuToRenderer, bundle, quality: "low" } as SceneContext;
  const guide = directory.stores.find(s => s.id === id)!.floors;
  const layouts = new Set<string>();
  for (const [i, level] of levels.entries()) {
    const row = guide.find(f => f.level === level && f.source === source)!;
    const floor = preview.floors[i + 3]!;
    const plan = (await loadExhibitPlan("ikebukuro", bundle, id, level))!;
    expect(plan.floors).toEqual([row]);
    expect(plan.input.entrances).toEqual([]);
    expect(floor).toMatchObject({ source, level, coverage: "complete", read: row.read, label: row.label, exhibit: true });
    expect(floor.footprint).toEqual(plan.plate(level).footprint);
    expect(floor.tenants).toHaveLength(counts[i]!);
    expect(floor.tenants).toEqual(row.tenants.map(({ ja, en }) => ({ ja, en })));
    expect(bundle.nodes.some(n => n.id.startsWith(`depato-${id}-${level}-`))).toBe(false);
    const { counters, capacity } = depatoFrontages(plan, plan.floors[0]!, bundle, []);
    expect(capacity.gap).toBe(0);
    expect(counters.map(c => c.listing)).toEqual(row.tenants.map((_, j) => j));
    layouts.add(JSON.stringify(counters.map(c => [c.x, c.z])));
    const room = buildDepatoInterior(ctx, plan);
    try {
      expect(room.walkable).toHaveLength(1);
      expect(room.connectorRoot.children).toHaveLength(0);
      const ray = new THREE.Raycaster(), y = floor.elevation;
      for (const c of counters) {
        const tenant = plan.floors[0]!.tenants[c.listing!]!, category = tenant.category!;
        expect(c.display, tenant.ja).toBe(category.startsWith("カフェ") ? "dining" :
          category === "サービス・その他" ? "neutral" : level === "5F" ? "accessories" : level === "3F" ? "beauty" : "fashion");
        const portal = c.kind === "boutique" || c.kind === "accessories";
        const back = c.x - c.facing * (portal ? 1.57 : 0.55), front = c.x + c.facing * (portal ? 0.51 : 0.55);
        for (const x of [back - 0.25 * c.facing, front + 2.65 * c.facing]) {
          for (const dz of [-2.25, 2.25]) expect(plan.contains([x, c.z + dz]), tenant.ja).toBe(true);
        }
        // Every sign has its own unobstructed, eye-level close-up in the public aisle.
        const x = front + c.facing * 2.4;
        ray.set(new THREE.Vector3(x, y + 1, c.z), new THREE.Vector3(0, -1, 0));
        ray.far = 1.4;
        expect(ray.intersectObjects(room.walkable)[0]?.point.y).toBeCloseTo(y, 3);
        for (const h of [0.45, 1.58]) for (let k = 0; k < 8; k++) {
          const angle = k * Math.PI / 4;
          ray.set(new THREE.Vector3(x, y + h, c.z), new THREE.Vector3(Math.sin(angle), 0, Math.cos(angle)));
          ray.far = k === (c.facing > 0 ? 6 : 2) ? 2.39 : 0.5;
          expect(ray.intersectObjects(room.colliders), tenant.ja).toEqual([]);
        }
        room.setAvatar({ x, y, z: c.z });
      }
      room.update(new THREE.PerspectiveCamera());
      const signs: number[] = [];
      room.root.traverseVisible(obj => {
        if (obj.name === `retail-tenant-signs-${level}`) signs.push(...obj.userData.listings);
      });
      expect(signs.sort((a, b) => a - b)).toEqual(row.tenants.map((_, j) => j));
      const display = room.root.getObjectByName(`retail-display-${level}`) as THREE.InstancedMesh;
      expect(display.count).toBeGreaterThan(counters.length);
    } finally { room.dispose(); }
  }
  expect(layouts.size).toBe(6);
  expect(JSON.stringify(bundle)).toBe(before);
});

it("ignores only the documented annex, never substitutes it for a missing, ambiguous or incomplete main row", async () => {
  const data = structuredClone(directory);
  const guide: (typeof directory.stores)[number]["floors"][number][] = data.stores.find(s => s.id === id)!.floors;
  const main = (level: string) => guide.find(f => f.level === level && f.source === source)!;
  const annex = guide.find(f => f.level === "2F" && f.source !== source)!;
  annex.tenant_coverage = "complete";
  annex.tenants = structuredClone(main("2F").tenants);
  guide.splice(guide.indexOf(main("2F")), 1);
  guide.push(structuredClone(main("3F")));
  main("4F").tenant_coverage = "partial";
  main("5F").tenant_coverage = "unknown";
  // A row that looks like an annex but has a different source is ambiguous.
  guide.push({ ...structuredClone(annex), level: "7F", order: 7, source: source + "/unknown" });
  const sixth = guide.find(f => f.level === "6F" && f.source !== source)!;
  guide.unshift(guide.splice(guide.indexOf(sixth), 1)[0]!);
  vi.resetModules();
  vi.doMock("../../../../stations/ikebukuro/data/depato-floors.json", () => ({ default: data }));
  try {
    const { upperGalleryPlan: plan } = await import("../../../../stations/ikebukuro/scene/depato/upper-gallery.ts");
    for (const level of ["2F", "3F", "4F", "5F", "7F"]) expect(plan(id, level), level).toBeNull();
    expect(plan(id, "6F")?.floors).toEqual([main("6F")]);
    // With only one 7F row left, its provenance alone must prevent admission.
    guide.pop();
    expect(plan(id, "7F")?.floors).toEqual([main("7F")]);
    main("7F").source = source + "/unknown";
    expect(plan(id, "7F")).toBeNull();
  } finally {
    vi.doUnmock("../../../../stations/ikebukuro/data/depato-floors.json");
    vi.resetModules();
  }
});
