// @vitest-environment jsdom
// Store interior view (2026-12-15 JST): loading, ready after the first frames, viewpoints, Escape, load failure
// with retry, and abort plus dispose on every close. The renderer is a stub; no station data is needed.
import { beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import type { StationBundle } from "@gteki/schema";
import type { AtlasStore } from "../explorer/storeAtlas.ts";
import { openStoreInterior, type InteriorHandle, type MountInterior } from "./storeInteriorDialog.ts";

const store: AtlasStore = { id: "store-a", poiId: "poi:a", name: { ja: "百貨店A", en: "Store A" }, floors: [], exitPoiId: null };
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
