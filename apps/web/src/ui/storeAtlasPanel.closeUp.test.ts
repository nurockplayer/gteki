// @vitest-environment jsdom
// Floor close-up toggle of the store directory (2026-12-16 JST): off on open and on every store change, kept across
// floors, a real toggle button (aria-pressed) labelled in ja and en, out of the way while the entrance card is open.
import { beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import type { AtlasStore } from "../explorer/storeAtlas.ts";
import { StoreAtlasPanel, type StoreAtlasPanelOptions } from "./storeAtlasPanel.ts";

const square = [[0, 0], [10, 0], [10, 10], [0, 10]] as const;
const floor = (level: string, elevation: number) => ({ level, label: { ja: level, en: level }, elevation, footprint: square, tenants: [] });
// Fixture stores, not shipped data.
const stores: AtlasStore[] = [
  { id: "store-a", poiId: "poi:a", name: { ja: "百貨店A", en: "Store A" }, exitPoiId: null, floors: [floor("B1", -5), floor("1F", 0), floor("15F", 63)] },
  { id: "store-b", poiId: "poi:b", name: { ja: "百貨店B", en: "Store B" }, exitPoiId: null, floors: [floor("1F", 0), floor("2F", 4)] },
];

let opts: StoreAtlasPanelOptions & { onSelect: Mock<(storeId: string, level: string) => void>; onCloseUp: Mock<(on: boolean) => void> };
let panel: StoreAtlasPanel;
const q = <T extends HTMLElement>(sel: string) => panel.el.querySelector<T>(sel)!;
const zoom = () => q<HTMLButtonElement>(".atlas-zoom");
const chip = (level: string) => q<HTMLButtonElement>(`.atlas-chip[data-level="${level}"]`);
const pickStore = (id: string) => { const s = q<HTMLSelectElement>(".atlas-store"); s.value = id; s.dispatchEvent(new Event("change")); };

beforeEach(() => {
  document.body.innerHTML = "";
  opts = {
    lang: "ja", exitName: () => null,
    onSelect: vi.fn(), onRoute: vi.fn(), onClose: vi.fn(), onRetry: vi.fn(), onInside: vi.fn(), onAccess: vi.fn(), onDoor: vi.fn(), onAccessClose: vi.fn(),
    onCloseUp: vi.fn(),
  };
  panel = new StoreAtlasPanel(opts);
  document.body.append(panel.el);
});

describe("floor close-up toggle", () => {
  it("starts on the whole store, disabled until a floor is chosen", () => {
    expect(zoom().disabled).toBe(true);
    panel.setStores(stores);
    expect(panel.closeUp).toBe(false);
    expect(zoom().disabled).toBe(false);
    expect(zoom().type).toBe("button");
    expect(zoom().getAttribute("aria-pressed")).toBe("false");
    expect(opts.onCloseUp).not.toHaveBeenCalled();
    // The last of the floor actions, beside look-inside and entrances.
    expect([...q(".atlas-actions").children].map((b) => b.className)).toEqual(["atlas-inside", "atlas-access", "atlas-zoom"]);
  });

  it("toggles with a constant name, announces the framing and tells the shell", () => {
    panel.setStores(stores);
    chip("15F").click();
    expect(zoom().textContent).toBe("拡大");
    expect(zoom().getAttribute("aria-label")).toBe("15Fを拡大表示（オフで百貨店全体）");
    zoom().click();
    expect(panel.closeUp).toBe(true);
    expect(zoom().getAttribute("aria-pressed")).toBe("true");
    expect(opts.onCloseUp).toHaveBeenLastCalledWith(true);
    expect(q(".atlas-live").textContent).toBe("15Fを拡大表示しています");
    expect(panel.selection).toEqual({ storeId: "store-a", level: "15F" });
    zoom().click();
    expect(panel.closeUp).toBe(false);
    expect(opts.onCloseUp).toHaveBeenLastCalledWith(false);
    expect(q(".atlas-live").textContent).toBe("百貨店全体を表示しています");
    // Toggling only reframes: it is never a floor selection of its own.
    expect(opts.onSelect).toHaveBeenLastCalledWith("store-a", "15F");
    expect(opts.onSelect).toHaveBeenCalledTimes(2);
  });

  it("keeps the close-up across floors, drops it on a store change or a reload", () => {
    panel.setStores(stores);
    zoom().click();
    chip("B1").click();
    expect(panel.closeUp).toBe(true);
    expect(zoom().getAttribute("aria-pressed")).toBe("true");
    expect(zoom().getAttribute("aria-label")).toContain("B1");
    pickStore("store-b");
    expect(panel.closeUp).toBe(false);
    expect(zoom().getAttribute("aria-pressed")).toBe("false");
    // Retry and reload start on the whole store too.
    zoom().click();
    panel.setStores(stores);
    expect(panel.closeUp).toBe(false);
  });

  it("hides with the floor actions while the entrance card is open and keeps its state for the way back", () => {
    panel.setStores(stores);
    zoom().click();
    q<HTMLButtonElement>(".atlas-access").click();
    expect(q(".atlas-actions").hidden).toBe(true);
    panel.closeAccess();
    expect(q(".atlas-actions").hidden).toBe(false);
    expect(panel.closeUp).toBe(true);
    expect(zoom().getAttribute("aria-pressed")).toBe("true");
  });

  it("relabels in English without changing state, and Escape still closes the directory", () => {
    panel.setStores(stores);
    zoom().click();
    panel.setLang("en");
    expect(zoom().textContent).toBe("Zoom");
    expect(zoom().getAttribute("aria-label")).toBe("Close-up of 1F (off: whole store)");
    expect(zoom().getAttribute("aria-pressed")).toBe("true");
    zoom().click();
    expect(q(".atlas-live").textContent).toBe("Showing the whole store");
    zoom().focus();
    zoom().dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    expect(opts.onClose).toHaveBeenCalledTimes(1);
  });

  it("works without an onCloseUp handler", () => {
    const { onCloseUp: _omit, ...rest } = opts;
    panel.el.remove();
    panel = new StoreAtlasPanel(rest);
    document.body.append(panel.el);
    panel.setStores(stores);
    expect(() => zoom().click()).not.toThrow();
    expect(panel.closeUp).toBe(true);
  });
});
