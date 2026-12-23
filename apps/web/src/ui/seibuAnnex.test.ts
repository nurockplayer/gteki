// @vitest-environment jsdom
import { expect, it, vi } from "vitest";
import type { AtlasStore } from "../explorer/storeAtlas.ts";
import { annexGuide, bookNotice, seibuLevels } from "./seibuAnnex.ts";
import { StoreAtlasPanel } from "./storeAtlasPanel.ts";

const main = { level: "1F", label: { ja: "本館", en: "Main" }, tenants: [], source: "main" };
const side = { ...main, label: { ja: "別館", en: "Annex" }, source: annexGuide };
const store: AtlasStore = {
  id: "seibu-ikebukuro", name: main.label, poiId: "store", exitPoiId: "exit",
  floors: [{ ...main, footprint: [[0, 0], [1, 0], [1, 1]], elevation: 0 }],
  directoryFloors: [main, side, { ...side, level: "2F" }, { ...side, level: "7F" }],
};

it("requires unique Seibu guide rows and limits the historical rooms to the closed floors", () => {
  expect(seibuLevels(store, "annex").map(r => r.level)).toEqual(["1F", "2F"]);
  expect(seibuLevels(store, "books")).toEqual([side]);
  expect(seibuLevels({ ...store, id: "other" }, "annex")).toEqual([]);
  for (const rows of [[side, side], [{ ...side, source: "other" }], [{ ...main, source: annexGuide }]]) {
    expect(seibuLevels({ ...store, directoryFloors: rows }, "books")).toEqual([]);
  }
});

it("never borrows main building controls and rechecks stale clicks on a different floor", () => {
  const onAnnex = vi.fn(), onInside = vi.fn(), onRoute = vi.fn();
  const panel = new StoreAtlasPanel({
    lang: "en", exitName: () => "Station exit", onSelect: vi.fn(), onRoute, onClose: vi.fn(), onRetry: vi.fn(),
    onInside, onAnnex, onAccess: vi.fn(), onDoor: vi.fn(), onAccessClose: vi.fn(), onCloseUp: vi.fn(),
  });
  document.body.append(panel.el);
  panel.setStores([store]);
  const button = (key: string) => panel.el.querySelector<HTMLButtonElement>(".atlas-" + key)!;
  const chips = panel.el.querySelectorAll<HTMLButtonElement>(".atlas-chip");
  expect(button("books").hidden).toBe(true);
  chips[1]!.click();
  expect(button("access").hidden && button("inside").hidden).toBe(true);
  expect(panel.el.querySelector(`a[href="${bookNotice}"]`)).toBeTruthy();
  button("annex").click();
  button("books").click();
  expect(onAnnex.mock.calls).toEqual([["annex", "1F"], ["books", "1F"]]);
  chips[2]!.click();
  expect(button("books").hidden).toBe(true);
  button("books").click();
  chips[0]!.click();
  button("annex").click();
  expect(onAnnex).toHaveBeenCalledTimes(2);
  expect(onRoute).not.toHaveBeenCalled();
  expect(onInside).not.toHaveBeenCalled();
  panel.el.remove();
});
