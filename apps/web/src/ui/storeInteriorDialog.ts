/**
 * Full-screen illustrative 3D view of one department-store floor (2026-12-15 JST). Loaded by the app shell on the
 * "look inside" click; the renderer module loads only from here. It is a diagram of the store's published layout,
 * not a measured or located scene, and it never touches the station view, avatar or route underneath.
 */
import type { StationBundle } from "@gteki/schema";
import type { AtlasStore } from "../explorer/storeAtlas.ts";
import { atlasText, icon, type AtlasLang } from "./storeAtlasPanel.ts";
import "./storeInteriorDialog.css";

export type Viewpoint = "aisle" | "display" | "landing" | "entrance";
/** The renderer lane's `mountStoreInterior` result and signature, structurally. */
export type InteriorHandle = { viewpoints: Viewpoint[]; look(id: Viewpoint): void; dispose(): void };
export type MountInterior = (
  host: HTMLElement, stationKey: string, bundle: StationBundle, storeId: string, level: string, signal: AbortSignal,
) => Promise<InteriorHandle>;

const STR = {
  ja: {
    label: (store: string, level: string) => `${store} ${level} 店内（参考再現）`,
    note: "参考再現・実測ではありません",
    noteLong: "百貨店の公開フロア情報をもとにした図示です。実測・現在地・実際の店舗配置ではありません。",
    close: "店内表示を閉じる",
    views: "視点",
    view: { aisle: "通路", display: "売場", landing: "昇降ホール", entrance: "入口" } satisfies Record<Viewpoint, string>,
    drag: "ドラッグで見回す",
    loading: "店内を準備中…",
    failed: "この店内表示は開けませんでした。フロア一覧と入口情報は引き続き使えます。",
    retry: "再試行",
    back: "フロア一覧へ戻る",
  },
  en: {
    label: (store: string, level: string) => `${store} ${level} interior (illustrative)`,
    note: "Illustrative, not measured",
    noteLong: "A diagram built from the store's published floor information, not a measured scene, your location or the real shop layout.",
    close: "Close the interior view",
    views: "Viewpoints",
    view: { aisle: "Aisle", display: "Display", landing: "Landing", entrance: "Entrance" } satisfies Record<Viewpoint, string>,
    drag: "Drag to look around",
    loading: "Preparing the interior…",
    failed: "This interior view couldn't open. The floor list and entrance details still work.",
    retry: "Retry",
    back: "Back to floors",
  },
} as const;

export interface StoreInteriorOptions {
  lang: AtlasLang;
  stationKey: string;
  bundle: StationBundle;
  store: AtlasStore;
  level: string;
  /** Called once when the view closes; `byUser` is false when the shell closed it (station or directory gone). */
  onClose: (byUser: boolean) => void;
  /** The renderer; the default imports it on first use. */
  load?: () => Promise<MountInterior>;
}

const loadRenderer = async (): Promise<MountInterior> => (await import("../explorer/storeInterior.ts")).mountStoreInterior;

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};
const button = (cls: string, text?: string): HTMLButtonElement => {
  const b = el("button", cls, text);
  b.type = "button";
  return b;
};
const frame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

let seq = 0;

/** Open the modal view over the app; `close()` disposes everything without moving focus. */
export function openStoreInterior(root: HTMLElement, opts: StoreInteriorOptions): { close(): void } {
  const t = STR[opts.lang];
  const id = `atlas-interior-${++seq}`;
  const store = atlasText(opts.store.name, opts.lang);
  const dialog = el("dialog", "atlas-interior");
  dialog.lang = opts.lang;
  dialog.setAttribute("aria-label", t.label(store, opts.level));
  dialog.setAttribute("aria-describedby", `${id}-note`);

  let stage = el("div", "atlas-interior-stage");
  const bar = el("header", "atlas-interior-bar");
  const name = el("h2", "atlas-interior-store", store);
  const level = el("span", "atlas-interior-level", opts.level);
  const note = el("p", "atlas-interior-note");
  note.id = `${id}-note`;
  note.title = t.noteLong;
  note.append(el("span", undefined, t.note), el("span", "sr-only", ` ${t.noteLong}`));
  const close = button("atlas-inside-close");
  close.setAttribute("aria-label", t.close);
  close.title = t.close;
  close.append(icon("M5.5 5.5l9 9M14.5 5.5l-9 9", "atlas-close-icon"));
  const ident = el("div", "atlas-interior-id");
  ident.append(name, level);
  bar.append(ident, note, close);
  const views = el("div", "atlas-interior-views");
  views.setAttribute("role", "group");
  views.setAttribute("aria-label", t.views);
  const hint = el("p", "atlas-interior-hint", t.drag);
  hint.setAttribute("aria-hidden", "true");
  const status = el("div", "atlas-interior-status");
  status.setAttribute("role", "status");
  dialog.append(stage, bar, views, hint, status);

  let handle: InteriorHandle | null = null;
  let ctrl: AbortController | null = null;
  let closed = false;

  const setState = (state: "loading" | "ready" | "error") => {
    dialog.dataset.state = state;
    dialog.setAttribute("aria-busy", String(state === "loading"));
    views.hidden = hint.hidden = state !== "ready";
    status.replaceChildren();
    status.hidden = state === "ready";
    if (state === "loading") status.append(el("span", "atlas-interior-spinner"), el("p", undefined, t.loading));
    if (state === "error") {
      const retry = button("atlas-interior-retry", t.retry);
      retry.addEventListener("click", () => void load());
      const back = button("atlas-interior-back", t.back);
      back.addEventListener("click", () => finish(true));
      const row = el("div", "atlas-interior-actions");
      row.append(retry, back);
      status.append(el("p", undefined, t.failed), row);
      retry.focus({ preventScroll: true });
    }
  };

  const renderViews = (list: readonly Viewpoint[], active: Viewpoint | undefined) => {
    views.replaceChildren(...list.map((v) => {
      const b = button("atlas-viewpoint", t.view[v]);
      b.dataset.viewpoint = v;
      b.setAttribute("aria-pressed", String(v === active));
      b.addEventListener("click", () => {
        if (!handle) return;
        handle.look(v);
        for (const other of views.querySelectorAll<HTMLElement>(".atlas-viewpoint")) other.setAttribute("aria-pressed", String(other === b));
      });
      return b;
    }));
  };

  const release = () => {
    ctrl?.abort();
    ctrl = null;
    const h = handle;
    handle = null;
    try { h?.dispose(); } catch (error) { console.warn("store interior dispose failed", error); }
  };

  async function load(): Promise<void> {
    release();
    // The renderer gets a fresh, empty host every time.
    const fresh = el("div", "atlas-interior-stage");
    stage.replaceWith(fresh);
    stage = fresh;
    const c = (ctrl = new AbortController());
    setState("loading");
    try {
      const mount = await (opts.load ?? loadRenderer)();
      if (c.signal.aborted) return;
      const h = await mount(stage, opts.stationKey, opts.bundle, opts.store.id, opts.level, c.signal);
      if (c.signal.aborted) { h.dispose(); return; }
      handle = h;
      renderViews(h.viewpoints, h.viewpoints[0]);
      // Ready once the renderer has had its first frame.
      await frame();
      await frame();
      if (c.signal.aborted) return;
      setState("ready");
    } catch (error) {
      if (c.signal.aborted) return;
      console.warn("store interior failed to load", error);
      release();
      setState("error");
    }
  }

  function finish(byUser: boolean): void {
    if (closed) return;
    closed = true;
    release();
    if (dialog.open && typeof dialog.close === "function") dialog.close();
    dialog.remove();
    opts.onClose(byUser);
  }

  close.addEventListener("click", () => finish(true));
  dialog.addEventListener("cancel", (e) => { e.preventDefault(); finish(true); });
  // Keys stay in the view: nothing reaches the station's walk keys, guide shortcuts or planner underneath.
  dialog.addEventListener("keydown", (e) => {
    e.stopPropagation();
    if (e.key === "Escape" && !e.isComposing) { e.preventDefault(); finish(true); }
  });

  root.append(dialog);
  if (typeof dialog.showModal === "function") dialog.showModal();
  else dialog.setAttribute("open", "");
  close.focus({ preventScroll: true });
  void load();
  return { close: () => finish(false) };
}
