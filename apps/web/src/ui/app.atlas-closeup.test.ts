// @vitest-environment jsdom
// Store atlas floor close-up in the shell (2026-12-16 JST): the whole store is framed unless the panel's close-up is on;
// the highlight always comes from select, and the door card returns to whichever framing was chosen.
import { describe, expect, it, vi } from "vitest";
import * as THREE from "three";
import type { AtlasStore } from "../explorer/storeAtlas.ts";

vi.mock("../explorer/explorer.ts", () => ({ Explorer: class {} }));
vi.mock("../registry.ts", () => ({ listStations: vi.fn(), PRIVATE_BUILD: false, StationLoadError: class extends Error {} }));
import { App } from "./app.ts";

type Harness = {
  s: { lang: "ja" | "en"; loaded: unknown };
  stationReady: boolean;
  explorer: { scene: THREE.Scene; frameAll: ReturnType<typeof vi.fn>; setPanel: ReturnType<typeof vi.fn> };
  atlas: unknown;
  atlasGeneration: number;
  selectAtlas: (generation: number, storeId: string, level: string | null) => void;
  closeAtlasAccess: (generation: number) => void;
  closeAtlas: (opts?: { focus?: boolean; reframe?: boolean }) => void;
};

// A test fixture, not shipped data: no mapped exit, so no exit label is involved.
const store: AtlasStore = { id: "fixture-store", poiId: "fixture-poi", name: { ja: "テスト百貨店", en: "Test Store" }, floors: [], exitPoiId: null };
const whole = new THREE.Box3(new THREE.Vector3(0, 0, 0), new THREE.Vector3(100, 60, 200));
const plate = new THREE.Box3(new THREE.Vector3(70, 49, 10), new THREE.Vector3(97, 50, 37));

function open(closeUp: boolean | undefined) {
  const root = document.createElement("div");
  document.body.append(root);
  const a = new App(root) as unknown as Harness;
  const station = { key: "fixture", bundle: { pois: [] } };
  a.s.lang = "ja";
  a.s.loaded = station;
  a.stationReady = true;
  const scene = new THREE.Scene();
  const plates = new THREE.Group();
  plates.name = "store-atlas";
  scene.add(plates);
  a.explorer = { scene, frameAll: vi.fn(), setPanel: vi.fn() };
  const select = vi.fn(() => whole);
  const floorBox = vi.fn(() => plate);
  const generation = ++a.atlasGeneration;
  // A panel stub without `closeUp` stands for one built before this change: it must read as the whole store.
  const panel = { el: document.createElement("section"), selection: { storeId: store.id, level: "15F" }, ...(closeUp === undefined ? {} : { closeUp }) };
  a.atlas = { generation, station, opener: null, panel, view: { select, floorBox, avoid: vi.fn(), dispose: vi.fn() }, stores: [store], exitPoiId: null, access: null, interior: null };
  return { a, g: generation, select, floorBox, panel, plates };
}

describe("store atlas floor close-up framing", () => {
  it("frames the whole store by default, with the single-argument overview fit", () => {
    for (const closeUp of [undefined, false]) {
      const { a, g, select, floorBox } = open(closeUp);
      a.selectAtlas(g, store.id, "15F");
      expect(select).toHaveBeenLastCalledWith(store.id, "15F");
      expect(floorBox).not.toHaveBeenCalled();
      expect(a.explorer.frameAll).toHaveBeenLastCalledWith(whole);
      expect(a.explorer.frameAll.mock.lastCall).toHaveLength(1);
    }
  });

  it("frames the chosen plate when the close-up is on, still highlighting through select", () => {
    const { a, g, select, floorBox, panel } = open(true);
    a.selectAtlas(g, store.id, "15F");
    expect(select).toHaveBeenLastCalledWith(store.id, "15F");
    expect(floorBox).toHaveBeenLastCalledWith(store.id, "15F");
    expect(a.explorer.frameAll).toHaveBeenLastCalledWith(plate);
    expect(a.explorer.frameAll.mock.lastCall).toHaveLength(1);
    // Turned off again: back to the whole store.
    (panel as { closeUp: boolean }).closeUp = false;
    a.selectAtlas(g, store.id, "15F");
    expect(a.explorer.frameAll).toHaveBeenLastCalledWith(whole);
  });

  it("returns from the door card to the close-up it left, with the plates shown again", () => {
    const { a, g, plates } = open(true);
    plates.visible = false;
    (a.atlas as { access: unknown }).access = { data: null, mount: null, view: null, door: 0, full: false };
    a.closeAtlasAccess(g);
    expect(plates.visible).toBe(true);
    expect(a.explorer.frameAll).toHaveBeenLastCalledWith(plate);
  });

  it("keeps the main plate off an annex listing, including when returning from a door", () => {
    const { a, g, plates, panel, select } = open(true);
    Object.assign(panel, { directoryOnly: true });
    a.selectAtlas(g, store.id, null);
    expect(plates.visible).toBe(false);
    expect(a.explorer.frameAll).toHaveBeenLastCalledWith();
    a.closeAtlasAccess(g);
    expect(plates.visible).toBe(false);
    expect(select).not.toHaveBeenCalled();
    Object.assign(panel, { directoryOnly: false });
    a.selectAtlas(g, store.id, panel.selection.level);
    expect(plates.visible).toBe(true);
    expect(select).toHaveBeenCalledExactlyOnceWith(store.id, panel.selection.level);
    expect(a.explorer.frameAll).toHaveBeenLastCalledWith(plate);
  });

  it("ignores a stale generation and leaves the overview fit to closeAtlas", () => {
    const { a, g, floorBox } = open(true);
    a.selectAtlas(g - 1, store.id, "15F");
    expect(floorBox).not.toHaveBeenCalled();
    expect(a.explorer.frameAll).not.toHaveBeenCalled();
    a.closeAtlas({ focus: false });
    // Closing frames the station overview (no box) and drops the session; nothing keeps the close-up.
    expect(a.explorer.frameAll).toHaveBeenLastCalledWith();
    expect(a.atlas).toBeNull();
  });
});
