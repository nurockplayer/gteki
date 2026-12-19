// @vitest-environment jsdom
// Exhibit floors (2026-12-17 JST): an illustrated plate keeps Inside and Zoom, is marked and keyed, warns, and offers no
// route, entrances or gate (stale clicks included) until a normal floor is chosen again. Fixture names only.
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AtlasStore } from "../explorer/storeAtlas.ts";
import { StoreAtlasPanel, type StoreAtlasPanelOptions } from "./storeAtlasPanel.ts";

const square = [[0, 0], [10, 0], [10, 10], [0, 10]] as const;
const plate = (level: string, elevation: number, exhibit = false) => Object.assign(
  { level, label: { ja: level, en: level }, elevation, footprint: square, tenants: [{ ja: `店${level}`, en: `Shop ${level}` }] },
  exhibit ? { exhibit: true as const } : {});
const floors = [plate("1F", 0), plate("2F", 4, true), plate("3F", 8, true)];
const store: AtlasStore = { id: "s", poiId: "poi:s", name: { ja: "百貨店S", en: "Store S" }, exitPoiId: "poi:exit:1", floors,
  directoryFloors: [floors[0]!, floors[1]!, floors[2]!, { level: "4F", label: { ja: "4F", en: "4F" }, tenants: [] }] };
const plain: AtlasStore = { id: "p", poiId: "poi:p", name: { ja: "百貨店P", en: "Store P" }, exitPoiId: "poi:exit:1", floors: [plate("1F", 0)] };

let opts: StoreAtlasPanelOptions;
let panel: StoreAtlasPanel;
beforeEach(() => {
  document.body.innerHTML = "";
  opts = {
    lang: "ja", exitName: (id) => (id === "poi:exit:1" ? "出口1" : null),
    onSelect: vi.fn(), onRoute: vi.fn(), onClose: vi.fn(), onRetry: vi.fn(), onInside: vi.fn(), onCloseUp: vi.fn(),
    onAccess: vi.fn(), onDoor: vi.fn(), onAccessClose: vi.fn(), onGate: vi.fn(), onDirectoryOnly: vi.fn(),
    gate: () => ({ name: { ja: "中央改札", en: "Central Gate" }, source: "https://example.test/a", advice: { ja: "案内", en: "Advice" } }),
  };
  panel = new StoreAtlasPanel(opts);
  document.body.append(panel.el);
});
const q = <T extends HTMLElement>(sel: string) => panel.el.querySelector<T>(sel)!;
const chip = (row: number) => q<HTMLButtonElement>(`.atlas-chip[data-row="${row}"]`);

describe("exhibit floors", () => {
  it("marks exhibit chips with a key tied to the row, and only for stores that have one", () => {
    panel.setStores([store, plain]);
    expect([0, 1, 2, 3].map((r) => chip(r).classList.contains("is-exhibit"))).toEqual([false, true, true, false]);
    expect(chip(3).classList.contains("is-directory")).toBe(true);
    expect(chip(1).getAttribute("aria-label")).toBe("2F · 展示図・階高と売場位置は推定");
    const key = q(".atlas-exhibit-key");
    expect(key.hidden).toBe(false);
    expect(q(".atlas-floors").getAttribute("aria-describedby")).toBe(key.id);
    const select = q<HTMLSelectElement>(".atlas-store");
    select.value = "p";
    select.dispatchEvent(new Event("change"));
    expect(key.hidden).toBe(true);
    expect(q(".atlas-floors").hasAttribute("aria-describedby")).toBe(false);
  });

  it("keeps Inside and Zoom but drops route, entrances and gate until a normal floor, ignoring stale clicks", () => {
    panel.setStores([store]);
    const route = q<HTMLButtonElement>(".atlas-route"), access = q<HTMLButtonElement>(".atlas-access");
    expect(route.hidden || access.hidden).toBe(false);
    chip(1).click();
    expect(panel.exhibit).toBe(true);
    expect(opts.onSelect).toHaveBeenLastCalledWith("s", "2F");
    expect(q(".atlas-actions").classList.contains("is-exhibit")).toBe(true);
    expect(q(".atlas-exhibit-note").textContent).toBe("展示図・階高と売場位置は推定");
    expect([route.hidden, route.disabled, access.hidden, access.disabled]).toEqual([true, true, true, true]);
    expect(q(".atlas-exit-note").hidden).toBe(true);
    expect(q(".atlas-disclosure").textContent).toContain("PLATEAU");
    expect(q(".atlas-disclosure").textContent).not.toMatch(/出口1|改札/);
    expect(q(".atlas-live").textContent).toContain("展示図・階高と売場位置は推定");
    route.click();
    access.click();
    expect(opts.onRoute).not.toHaveBeenCalled();
    expect(opts.onAccess).not.toHaveBeenCalled();
    expect(panel.accessOpen).toBe(false);
    const inside = q<HTMLButtonElement>(".atlas-inside"), zoom = q<HTMLButtonElement>(".atlas-zoom");
    expect([inside.hidden, inside.disabled, zoom.hidden, zoom.disabled]).toEqual([false, false, false, false]);
    expect(inside.getAttribute("aria-label")).toContain("展示図");
    inside.click();
    zoom.click();
    expect(opts.onInside).toHaveBeenCalledWith("s", "2F");
    expect(opts.onCloseUp).toHaveBeenCalledWith(true);
    // Back from the interior on another exhibit plate stays exhibit; a normal floor restores every action.
    panel.returnFromInterior("s", "3F");
    expect([panel.exhibit, route.hidden]).toEqual([true, true]);
    panel.returnFromInterior("s", "1F");
    expect(panel.exhibit).toBe(false);
    expect([route.hidden, access.hidden, q(".atlas-actions").classList.contains("is-exhibit")]).toEqual([false, false, false]);
    expect(panel.el.querySelector(".atlas-exhibit-note")).toBeNull();
    route.click();
    expect(opts.onRoute).toHaveBeenCalledWith("poi:exit:1");
  });

  it("leaves directory-only rows as they were and tags exhibit search hits", () => {
    panel.setStores([store]);
    chip(3).click();
    expect([panel.directoryOnly, panel.exhibit]).toEqual([true, false]);
    expect(q(".atlas-actions").classList.contains("is-directory")).toBe(true);
    expect(opts.onDirectoryOnly).toHaveBeenCalledWith("s");
    const find = q<HTMLInputElement>(".atlas-find");
    find.value = "shop";
    find.dispatchEvent(new Event("input"));
    expect([...panel.el.querySelectorAll(".atlas-hit")].map((h) => !!h.querySelector(".atlas-exhibit-tag"))).toEqual([false, true, true]);
  });
});
