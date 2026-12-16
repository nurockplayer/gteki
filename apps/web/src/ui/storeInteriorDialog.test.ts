// @vitest-environment jsdom
// Store interior view (2026-12-15 JST): loading, ready after the first frames, viewpoints, Escape, load failure
// with retry, and abort plus dispose on every close. The renderer is a stub; no station data is needed.
import { beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import type { StationBundle } from "@gteki/schema";
import type { AtlasStore } from "../explorer/storeAtlas.ts";
import { openStoreInterior, type InteriorHandle, type MountInterior } from "./storeInteriorDialog.ts";

const plates = (...levels: string[]): AtlasStore["floors"] => levels.map((level, i) => ({
  level, label: { ja: level, en: level }, elevation: i * 4.5, footprint: [[0, 0], [4, 0], [4, 4]] as const, tenants: [],
}));
const store: AtlasStore = { id: "store-a", poiId: "poi:a", name: { ja: "百貨店A", en: "Store A" }, floors: plates("3F"), exitPoiId: null };
const bundle = {} as StationBundle;
const frames = async () => { for (let i = 0; i < 4; i++) await new Promise((r) => setTimeout(r, 20)); };

type TestHandle = Omit<InteriorHandle, "look" | "dispose"> & {
  look: Mock<InteriorHandle["look"]>;
  dispose: Mock<InteriorHandle["dispose"]>;
};
let handle: TestHandle;
let mount: ReturnType<typeof vi.fn<MountInterior>>;
let onClose: ReturnType<typeof vi.fn<(byUser: boolean) => void>>;
let root: HTMLElement;
beforeEach(() => {
  document.body.innerHTML = "";
  root = document.createElement("div");
  document.body.append(root);
  handle = { viewpoints: ["aisle", "display", "entrance"], look: vi.fn<InteriorHandle["look"]>(), dispose: vi.fn<InteriorHandle["dispose"]>() };
  mount = vi.fn<MountInterior>(async () => handle);
  onClose = vi.fn<(byUser: boolean) => void>();
});
const open = (lang: "ja" | "en" = "ja") =>
  openStoreInterior(root, { lang, stationKey: "shinjuku", bundle, store, level: "3F", onClose, load: async () => mount });
const q = <T extends HTMLElement>(sel: string) => document.querySelector<T>(sel)!;

describe("store interior view", () => {
  it("mounts into an empty stage, turns ready after a frame and switches viewpoints", async () => {
    open();
    const dialog = q<HTMLDialogElement>(".atlas-interior");
    expect(dialog.dataset.state).toBe("loading");
    expect(dialog.hasAttribute("open")).toBe(true);
    expect(document.activeElement).toBe(q(".atlas-inside-close"));
    expect(q(".atlas-interior-note").textContent).toContain("参考再現・実測ではありません");
    expect(q(".atlas-interior-store").textContent).toBe("百貨店A");
    expect(q(".atlas-interior-prev").hidden && q(".atlas-interior-next").hidden).toBe(true);
    await frames();
    expect(mount).toHaveBeenCalledTimes(1);
    const [host, key, , storeId, level, signal] = mount.mock.calls[0]!;
    expect(host).toBe(q(".atlas-interior-stage"));
    expect([key, storeId, level, signal.aborted]).toEqual(["shinjuku", "store-a", "3F", false]);
    expect(dialog.dataset.state).toBe("ready");
    const views = [...document.querySelectorAll<HTMLButtonElement>(".atlas-viewpoint")];
    expect(views.map((b) => [b.dataset.viewpoint, b.getAttribute("aria-pressed")])).toEqual([["aisle", "true"], ["display", "false"], ["entrance", "false"]]);
    views[2]!.click();
    expect(handle.look).toHaveBeenCalledWith("entrance");
    expect(views[2]!.getAttribute("aria-pressed")).toBe("true");
    expect(views[0]!.getAttribute("aria-pressed")).toBe("false");
  });

  it("keeps keys from the station underneath and closes on Escape, disposing once", async () => {
    open("en");
    await frames();
    const windowKeys = vi.fn();
    window.addEventListener("keydown", windowKeys);
    q(".atlas-viewpoint").dispatchEvent(new KeyboardEvent("keydown", { key: "w", code: "KeyW", bubbles: true }));
    expect(windowKeys).not.toHaveBeenCalled();
    q(".atlas-viewpoint").dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    window.removeEventListener("keydown", windowKeys);
    expect(handle.dispose).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledWith(true);
    expect(document.querySelector(".atlas-interior")).toBeNull();
    // Reopening builds a fresh view.
    open("en");
    await frames();
    expect(q(".atlas-interior").dataset.state).toBe("ready");
    expect(mount).toHaveBeenCalledTimes(2);
  });

  it("shows a fallback on load failure, retries into a fresh stage and closes from the bar", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    mount.mockRejectedValueOnce(new Error("unsupported"));
    open();
    await frames();
    const dialog = q(".atlas-interior");
    expect(dialog.dataset.state).toBe("error");
    expect(q(".atlas-interior-status").textContent).toContain("開けませんでした");
    expect(q(".atlas-interior-views").hidden).toBe(true);
    const firstStage = mount.mock.calls[0]![0];
    q<HTMLButtonElement>(".atlas-interior-retry").click();
    await frames();
    expect(dialog.dataset.state).toBe("ready");
    expect(mount.mock.calls[1]![0]).not.toBe(firstStage);
    expect(mount.mock.calls[1]![0].childElementCount).toBe(0);
    expect(document.querySelector(".atlas-interior-retry")).toBeNull();
    q<HTMLButtonElement>(".atlas-inside-close").click();
    expect(handle.dispose).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledWith(true);
    warn.mockRestore();
  });

  it("aborts a pending load when the shell closes it, disposing a late renderer and not moving focus", async () => {
    let resolve!: (h: InteriorHandle) => void;
    mount.mockImplementationOnce((_h, _k, _b, _s, _l, signal) => new Promise((r) => { resolve = r; expect(signal.aborted).toBe(false); }));
    const view = open();
    await frames();
    const signal = mount.mock.calls[0]![5];
    view.close();
    expect(signal.aborted).toBe(true);
    expect(onClose).toHaveBeenCalledWith(false);
    resolve(handle);
    await frames();
    expect(handle.dispose).toHaveBeenCalledTimes(1);
    expect(document.querySelector(".atlas-interior")).toBeNull();
    view.close();
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe("interior floor previews", () => {
  const floors = plates("B2", "B1", "1F");
  const main: AtlasStore = { ...store, floors, directoryFloors: [
    floors[0]!, floors[1]!, { level: "B1", label: { ja: "別館", en: "Annex" }, tenants: [] },
    floors[2]!, { level: "2F", label: { ja: "衣料品", en: "Clothing" }, tenants: [] },
  ] };
  const travel = (ready: (level: string) => void, level = "B1", selected = main, lang: "en" | "ja" = "en") =>
    openStoreInterior(root, { lang, stationKey: "ikebukuro", bundle, store: selected, level, onClose, onLevelReady: ready, load: async () => mount });
  const page = (key: string) => q(".atlas-interior").dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
  const prev = () => q<HTMLButtonElement>(".atlas-interior-prev");
  const next = () => q<HTMLButtonElement>(".atlas-interior-next");

  it("skips directory entries, releases before mounting and retains an available viewpoint", async () => {
    const ready = vi.fn();
    const upper: TestHandle = { ...handle, look: vi.fn<InteriorHandle["look"]>(), dispose: vi.fn<InteriorHandle["dispose"]>() };
    const lower: TestHandle = { ...handle, viewpoints: ["aisle"], look: vi.fn<InteriorHandle["look"]>(), dispose: vi.fn<InteriorHandle["dispose"]>() };
    mount.mockResolvedValueOnce(handle).mockImplementationOnce(async () => {
      expect(handle.dispose).toHaveBeenCalledTimes(1);
      return upper;
    }).mockResolvedValueOnce(lower);
    const view = travel(ready);
    await frames();
    expect([prev().dataset.level, q(".atlas-interior-level").textContent, next().dataset.level]).toEqual(["B2", "B1", "1F"]);
    expect(next().getAttribute("aria-label")).toContain("Preview upper floor");
    q<HTMLButtonElement>('[data-viewpoint="display"]').click();
    next().focus();
    next().click();
    expect(prev().disabled && next().disabled).toBe(true);
    expect(mount.mock.calls[0]![5].aborted).toBe(true);
    await frames();
    expect(upper.look).toHaveBeenCalledWith("display");
    expect(q('.atlas-viewpoint[aria-pressed="true"]').dataset.viewpoint).toBe("display");
    expect(document.activeElement).toBe(prev());
    expect(q(".atlas-interior").getAttribute("aria-label")).toContain("1F");
    expect(next().disabled).toBe(true);
    page("PageUp");
    page("PageDown");
    await frames();
    expect(q('.atlas-viewpoint[aria-pressed="true"]').dataset.viewpoint).toBe("aisle");
    expect(lower.look).not.toHaveBeenCalled();
    expect(ready.mock.calls).toEqual([["B1"], ["1F"], ["B1"]]);
    expect(mount.mock.calls.map((args) => args[4])).toEqual(["B1", "1F", "B1"]);
    view.close();
    for (const h of [handle, upper, lower]) expect(h.dispose).toHaveBeenCalledTimes(1);
  });

  it("previews all seventeen ordered plates, keeping just one renderer mounted", async () => {
    const names = ["B2", "B1", ...Array.from({ length: 15 }, (_, i) => `${i + 1}F`)];
    const ready = vi.fn();
    let live = 0, peak = 0;
    mount.mockImplementation(async () => {
      peak = Math.max(peak, ++live);
      return { ...handle, dispose: () => { live--; } };
    });
    const view = travel(ready, "B2", { ...store, floors: plates(...names) }, "ja");
    for (const [i, level] of names.entries()) {
      await vi.waitFor(() => expect(q(".atlas-interior").dataset.state).toBe("ready"), { interval: 10 });
      expect(q(".atlas-interior-level").textContent).toBe(level);
      expect(prev().disabled).toBe(i === 0);
      if (i === names.length - 1) break;
      expect(next().getAttribute("aria-label")).toContain(`上のフロアを表示：${names[i + 1]}`);
      page("PageUp");
    }
    expect(next().disabled).toBe(true);
    expect(ready.mock.calls.flat()).toEqual(names);
    view.close();
    expect([peak, live]).toEqual([1, 0]);
  });

  it("retries the failed target and only reports successful previews", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const ready = vi.fn();
      mount.mockResolvedValueOnce(handle).mockRejectedValueOnce(new Error("failed floor")).mockResolvedValueOnce({ ...handle, dispose: vi.fn() });
      const view = travel(ready);
      await frames();
      prev().click();
      await frames();
      expect(ready.mock.calls).toEqual([["B1"]]);
      expect(q(".atlas-interior-status").textContent).toContain("B2");
      q<HTMLButtonElement>(".atlas-interior-retry").click();
      await frames();
      expect(mount.mock.calls.map((args) => args[4])).toEqual(["B1", "B2", "B2"]);
      expect(ready.mock.calls).toEqual([["B1"], ["B2"]]);
      view.close();
    } finally { warn.mockRestore(); }
  });

  it("ignores repeat actions while mounting and disposes a late floor after Escape", async () => {
    const ready = vi.fn();
    let finish!: (value: InteriorHandle) => void;
    const late = { ...handle, dispose: vi.fn() };
    mount.mockResolvedValueOnce(handle).mockImplementationOnce(() => new Promise<InteriorHandle>((resolve) => { finish = resolve; }));
    const view = travel(ready);
    await frames();
    next().click();
    prev().click();
    page("PageDown");
    await frames();
    expect(mount).toHaveBeenCalledTimes(2);
    page("Escape");
    expect(mount.mock.calls[1]![5].aborted).toBe(true);
    finish(late);
    await frames();
    expect(ready.mock.calls).toEqual([["B1"]]);
    expect(late.dispose).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledWith(true);
    view.close();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("never mounts a directory-only initial level", () => {
    const view = travel(vi.fn(), "2F");
    expect(q(".atlas-interior").dataset.state).toBe("error");
    expect(q(".atlas-interior-retry").hidden).toBe(true);
    expect(mount).not.toHaveBeenCalled();
    view.close();
  });
});
