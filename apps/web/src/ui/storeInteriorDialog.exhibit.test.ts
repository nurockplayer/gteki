// @vitest-environment jsdom
// Exhibit floors in the interior view (2026-12-17 JST): the bar marks an exhibit plate while loading and ready, through
// arrow paging, and drops the mark on a normal floor. The renderer is a stub.
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { StationBundle } from "@gteki/schema";
import type { AtlasStore } from "../explorer/storeAtlas.ts";
import { openStoreInterior, type InteriorHandle, type MountInterior } from "./storeInteriorDialog.ts";

const plate = (level: string, i: number, exhibit = false) => Object.assign(
  { level, label: { ja: level, en: level }, elevation: i * 4.5, footprint: [[0, 0], [4, 0], [4, 4]] as const, tenants: [] },
  exhibit ? { exhibit: true as const } : {});
const store: AtlasStore = { id: "s", poiId: "poi:s", name: { ja: "百貨店S", en: "Store S" }, exitPoiId: null,
  floors: [plate("1F", 0), plate("2F", 1, true), plate("3F", 2, true)] };
const frames = async () => { for (let i = 0; i < 4; i++) await new Promise((r) => setTimeout(r, 20)); };
const q = <T extends HTMLElement>(sel: string) => document.querySelector<T>(sel)!;
const page = (key: string) => q(".atlas-interior").dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));

let mount: ReturnType<typeof vi.fn<MountInterior>>;
beforeEach(() => {
  document.body.innerHTML = "";
  mount = vi.fn<MountInterior>(async (): Promise<InteriorHandle> => ({ viewpoints: ["aisle"], look: vi.fn(), dispose: vi.fn() }));
});
const open = (level: string, lang: "ja" | "en" = "ja") => openStoreInterior(document.body,
  { lang, stationKey: "ikebukuro", bundle: {} as StationBundle, store, level, onClose: vi.fn(), load: async () => mount });

describe("exhibit interior", () => {
  it("marks an exhibit plate from loading through paging and clears it on a normal floor", async () => {
    open("2F");
    const dialog = q(".atlas-interior"), note = q(".atlas-interior-note");
    expect(dialog.dataset.state).toBe("loading");
    expect(dialog.hasAttribute("data-exhibit")).toBe(true);
    expect(note.textContent).toContain("展示図・階高と売場位置は推定");
    expect(note.textContent).toContain("PLATEAU");
    expect(note.textContent).not.toContain("参考再現・実測ではありません");
    expect(dialog.getAttribute("aria-label")).toContain("展示図");
    expect(q(".atlas-interior-level").classList.contains("is-exhibit")).toBe(true);
    expect(q(".atlas-interior-status").textContent).toBe("2F · 店内を準備中…");
    expect(q(".atlas-interior-next").classList.contains("is-exhibit")).toBe(true);
    expect(q(".atlas-interior-next").title).toContain("（展示図）");
    expect(q(".atlas-interior-prev").classList.contains("is-exhibit")).toBe(false);
    await frames();
    page("PageUp");
    expect(dialog.dataset.state).toBe("loading");
    expect([q(".atlas-interior-level").firstChild!.textContent, dialog.hasAttribute("data-exhibit")]).toEqual(["3F", true]);
    await frames();
    page("PageDown");
    await frames();
    page("PageDown");
    expect(q(".atlas-interior-level").textContent).toBe("1F");
    expect(dialog.hasAttribute("data-exhibit")).toBe(false);
    expect(note.textContent).toContain("参考再現・実測ではありません");
    expect(q(".atlas-interior-level").classList.contains("is-exhibit")).toBe(false);
    await frames();
    expect(dialog.dataset.state).toBe("ready");
    expect(mount.mock.calls.map((c) => c[4])).toEqual(["2F", "3F", "2F", "1F"]);
  });

  it("leaves a normal floor unmarked in English", async () => {
    open("1F", "en");
    await frames();
    expect(q(".atlas-interior").hasAttribute("data-exhibit")).toBe(false);
    expect(q(".atlas-interior-note").textContent).toContain("Illustrative, not measured");
    expect(q(".atlas-interior-next").title).toBe("Preview upper floor · 2F (illustration)");
  });
});
