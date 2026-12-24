// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
// Store atlas framing on a phone (2026-12-16 JST): the whole store (`select`) against the floor close-up (`floorBox`),
// fitted the way the explorer's overview fits a box (`frameBounds` inside the panel-free area, the phone's minimum share).
import { parseStationFiles, type StationBundle } from "@gteki/schema";
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import graph from "../../../../stations/ikebukuro/gteki/graph.json";
import pois from "../../../../stations/ikebukuro/gteki/pois.json";
import manifest from "../../../../stations/ikebukuro/gteki/station.json";
import tenants from "../../../../stations/ikebukuro/gteki/tenants.json";
import { loadShinjukuBundle } from "../../../../stations/shinjuku/data/bundle.ts";
import { FOV } from "./followCamera.ts";
import { frameBounds, freeArea, OVERVIEW_MIN_VIEWPORT_SHARE } from "./overviewFraming.ts";
import { loadStoreAtlas, type AtlasStore } from "./storeAtlas.ts";
import { mountStoreAtlas } from "./storeAtlasView.ts";

const ikebukuro = (): StationBundle => {
  const station = parseStationFiles(manifest, graph, pois, tenants);
  if (!station.ok) throw new Error("Ikebukuro station files failed validation");
  return station.bundle;
};

// GPU v73, 390×844 phone, ja: the atlas panel settled at x8..382, y96..467. The credit line is left out (0 px band).
const VIEW = { w: 390, h: 844 };
const FREE = freeArea(VIEW, { x: 8, y: 96, w: 374, h: 371 });
const mid = { x: FREE.x + FREE.w / 2, y: FREE.y + FREE.h / 2 };

/** Screen px (top-left origin) of a world point, with the camera on the overview fit of `box`. */
function shoot(box: THREE.Box3): (x: number, y: number, z: number) => [number, number] {
  const pose = frameBounds(box, { fovDeg: FOV.overview, aspect: VIEW.w / VIEW.h, near: 0.1, viewport: VIEW, free: FREE, minViewportShare: OVERVIEW_MIN_VIEWPORT_SHARE });
  const cam = new THREE.PerspectiveCamera(FOV.overview, VIEW.w / VIEW.h, 0.1, 1e6);
  cam.position.copy(pose.position);
  cam.lookAt(pose.target);
  cam.updateMatrixWorld(true);
  const v = new THREE.Vector3();
  return (x, y, z) => { v.set(x, y, z).project(cam); return [((v.x + 1) / 2) * VIEW.w, ((1 - v.y) / 2) * VIEW.h]; };
}

/** The chosen plate on screen: its outline's px box and where its footprint box's centre lands. */
function plate(store: AtlasStore, level: string, box: THREE.Box3) {
  const f = store.floors.find((x) => x.level === level)!;
  const at = shoot(box);
  const pts = f.footprint.map(([x, z]) => at(x, f.elevation, z));
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const fx = f.footprint.map((p) => p[0]), fz = f.footprint.map((p) => p[1]);
  const [cx, cy] = at((Math.min(...fx) + Math.max(...fx)) / 2, f.elevation, (Math.min(...fz) + Math.max(...fz)) / 2);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  return { x0, x1, y0, y1, w: x1 - x0, h: y1 - y0, cx, cy };
}

const inFree = (p: { x0: number; x1: number; y0: number; y1: number }) =>
  p.x0 >= FREE.x - 0.5 && p.x1 <= FREE.x + FREE.w + 0.5 && p.y0 >= FREE.y - 0.5 && p.y1 <= FREE.y + FREE.h + 0.5;
const centred = (p: { cx: number; cy: number }) => Math.abs(p.cx - mid.x) <= 0.1 * FREE.w && Math.abs(p.cy - mid.y) <= 0.1 * FREE.h;

describe("store atlas floor close-up on a phone", () => {
  it("leaves the free area below the observed panel", () => {
    expect(FREE).toEqual({ x: 0, y: 467, w: 390, h: 377 });
  });

  it("Tobu 15F and B1: a speck in the whole store, centred and inspectable close up, on their own authored plates", async () => {
    const stores = await loadStoreAtlas("ikebukuro", ikebukuro());
    const tobu = stores.find((s) => s.id === "tobu-ikebukuro")!;
    const scene = new THREE.Scene();
    const view = mountStoreAtlas(scene, stores);
    for (const level of ["15F", "B1"]) {
      const whole = view.select(tobu.id, level);
      const geometries = () => ["store-atlas-lower", "store-atlas-slab", "store-atlas-edges", "store-atlas-spine", "store-atlas-badge"].map((n) => (scene.getObjectByName(n) as THREE.Mesh).geometry);
      const drawn = geometries();
      const near = view.floorBox(tobu.id, level);
      // Pure: the overlay is untouched and the whole-store box (overview, sources) is still what select returns.
      geometries().forEach((g, i) => expect(g).toBe(drawn[i]));
      expect(view.select(tobu.id, level).equals(whole)).toBe(true);
      // The close-up is the floor's own footprint at its authored elevation; only the slab's visual depth hangs below.
      const f = tobu.floors.find((x) => x.level === level)!;
      expect([near.min.x, near.max.x, near.min.z, near.max.z]).toEqual([
        Math.min(...f.footprint.map((p) => p[0])), Math.max(...f.footprint.map((p) => p[0])),
        Math.min(...f.footprint.map((p) => p[1])), Math.max(...f.footprint.map((p) => p[1])),
      ]);
      expect(near.max.y).toBe(f.elevation);
      expect(near.min.y).toBeLessThan(f.elevation);
      expect(near.min.y).toBeGreaterThan(f.elevation - 1);
      expect(whole.containsBox(near)).toBe(true);

      const far = plate(tobu, level, whole);
      const close = plate(tobu, level, near);
      // Whole store: the plate is a few dozen px (GPU v73 saw 15F as ~23×20 px).
      expect(Math.max(far.w, far.h)).toBeLessThan(60);
      // Close-up: centred in the area the panel leaves, wholly inside it, and several times larger.
      expect(inFree(close)).toBe(true);
      expect(centred(close)).toBe(true);
      expect(close.w).toBeGreaterThan(180);
      expect(Math.min(close.w, close.h)).toBeGreaterThan(2.5 * Math.max(far.w, far.h));
    }
  });

  it("frames every floor of every store at both stations centred and whole inside the free area", async () => {
    const sets = [await loadStoreAtlas("ikebukuro", ikebukuro()), await loadStoreAtlas("shinjuku", loadShinjukuBundle().bundle)];
    let floors = 0;
    for (const stores of sets) {
      const view = mountStoreAtlas(new THREE.Scene(), stores);
      for (const store of stores) for (const f of store.floors) {
        view.select(store.id, f.level);
        const p = plate(store, f.level, view.floorBox(store.id, f.level));
        expect(inFree(p), `${store.id} ${f.level}`).toBe(true);
        expect(centred(p), `${store.id} ${f.level}`).toBe(true);
        floors++;
      }
      view.dispose();
    }
    expect(floors).toBeGreaterThan(40);
  });

  it("rejects an unknown store or level, like select", async () => {
    const view = mountStoreAtlas(new THREE.Scene(), await loadStoreAtlas("ikebukuro", ikebukuro()));
    expect(() => view.floorBox("zz", "1F")).toThrow();
    expect(() => view.floorBox("tobu-ikebukuro", "99F")).toThrow();
  });
});
