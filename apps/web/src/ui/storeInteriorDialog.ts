/**
 * Full-screen illustrative 3D view of one department-store floor at a time (2026-12-15 JST). Loaded by the app shell on the
 * "look inside" click; the renderer module loads only from here. It is a diagram of the store's published layout,
 * not a measured or located scene, and it never touches the station view, avatar or route underneath.
 */
import type { StationBundle } from "@gteki/schema";
import type { AtlasStore } from "../explorer/storeAtlas.ts";
import { atlasText, icon, isExhibit, type AtlasLang } from "./storeAtlasPanel.ts";
import { seibuLevels, wingCaption, type SeibuWing } from "./seibuAnnex.ts";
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
    floors: "3Dフロアの切り替え（移動経路ではありません）",
    lower: (to: string) => to ? `下のフロアを表示：${to}` : "下のフロアはありません",
    upper: (to: string) => to ? `上のフロアを表示：${to}` : "上のフロアはありません",
    views: "視点",
    view: { aisle: "通路", display: "売場", landing: "昇降ホール", entrance: "入口" } satisfies Record<Viewpoint, string>,
    drag: "ドラッグで見回す",
    loading: "店内を準備中…",
    failed: "この店内表示は開けませんでした。フロア一覧と入口情報は引き続き使えます。",
    retry: "再試行",
    back: "フロア一覧へ戻る",
    exhibit: "展示図・階高と売場位置は推定",
    exhibitLong: "展示図です。フロアと掲載は公開フロア情報、建物の範囲はPLATEAUの外形によります。階高・動線・売場の位置は不明で、図の値は推定です。",
    exhibitTag: "展示図",
    exhibitMark: "（展示図）",
  },
  en: {
    label: (store: string, level: string) => `${store} ${level} interior (illustrative)`,
    note: "Illustrative, not measured",
    noteLong: "A diagram built from the store's published floor information, not a measured scene, your location or the real shop layout.",
    close: "Close the interior view",
    floors: "Floor previews only. No route between floors is shown.",
    lower: (to: string) => to ? `Preview lower floor · ${to}` : "No lower floor preview",
    upper: (to: string) => to ? `Preview upper floor · ${to}` : "No upper floor preview",
    views: "Viewpoints",
    view: { aisle: "Aisle", display: "Display", landing: "Landing", entrance: "Entrance" } satisfies Record<Viewpoint, string>,
    drag: "Drag to look around",
    loading: "Preparing the interior…",
    failed: "This interior view couldn't open. The floor list and entrance details still work.",
    retry: "Retry",
    back: "Back to floors",
    exhibit: "Illustration · estimated height and layout",
    exhibitLong: "An illustration. Floors and listings are from the published guide, bounded by the PLATEAU building shell; floor heights, circulation and shop positions are unknown and drawn as estimates.",
    exhibitTag: "illustration",
    exhibitMark: " (illustration)",
  },
} as const;

export interface StoreInteriorOptions {
  lang: AtlasLang;
  stationKey: string;
  bundle: StationBundle;
  store: AtlasStore;
  wing?: SeibuWing;
  level: string;
  /** Called once when the view closes; `byUser` is false when the shell closed it (station or directory gone). */
  onClose: (byUser: boolean) => void;
  /** After the first frames of each successful preview, including the initial one. */
  onLevelReady?: (level: string) => void;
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
  const { wing } = opts, ja = opts.lang === "ja";
  const store = wing === "books" ? (ja ? "旧書籍館" : "Book Wing")
    : wing === "annex" ? (ja ? "西武別館" : "Seibu Annex") : atlasText(opts.store.name, opts.lang);
  const dialog = el("dialog", "atlas-interior");
  dialog.lang = opts.lang;
  if (wing) dialog.dataset.wing = wing;
  dialog.setAttribute("aria-label", t.label(store, opts.level));
  dialog.setAttribute("aria-describedby", `${id}-note`);

  let stage = el("div", "atlas-interior-stage");
  const bar = el("header", "atlas-interior-bar");
  const name = el("h2", "atlas-interior-store", store);
  // Never cross into a namesake floor in a different building.
  const floors = wing ? seibuLevels(opts.store, wing) : opts.store.floors;
  let index = floors.findIndex((floor) => floor.level === opts.level);
  const levels = el("div", "atlas-interior-levels");
  levels.setAttribute("role", "group");
  levels.setAttribute("aria-label", t.floors);
  const level = el("span", "atlas-interior-level", opts.level);
  level.tabIndex = -1;
  level.setAttribute("aria-live", "polite");
  const prev = button("atlas-interior-prev");
  const next = button("atlas-interior-next");
  prev.setAttribute("aria-keyshortcuts", "PageDown");
  next.setAttribute("aria-keyshortcuts", "PageUp");
  prev.addEventListener("click", () => step(-1));
  next.addEventListener("click", () => step(1));
  levels.append(prev, level, next);
  const note = el("p", "atlas-interior-note");
  note.id = `${id}-note`;
  const noteShort = el("span"), noteLong = el("span", "sr-only");
  note.append(noteShort, noteLong);
  const close = button("atlas-inside-close");
  close.setAttribute("aria-label", t.close);
  close.title = t.close;
  close.append(icon("M5.5 5.5l9 9M14.5 5.5l-9 9", "atlas-close-icon"));
  const ident = el("div", "atlas-interior-id");
  ident.append(name, levels);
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
  let preferred: Viewpoint | undefined;
  let visit: { close(): void } | undefined;

  function step(delta: -1 | 1): void {
    if (closed || dialog.dataset.state === "loading" || index < 0 || !floors[index + delta]) return;
    index += delta;
    void load();
  }

  const current = () => floors[index]?.level ?? opts.level;
  // Every render (each load, step and retry) re-marks the shown plate: an exhibit floor's warning stays until a normal one.
  const renderLevels = (loading: boolean) => {
    const ex = isExhibit(floors[index]);
    dialog.toggleAttribute("data-exhibit", ex);
    level.classList.toggle("is-exhibit", ex);
    level.replaceChildren(current(), ...(ex ? [el("span", "sr-only", ` ${t.exhibitTag}`)] : []));
    dialog.setAttribute("aria-label", `${t.label(store, current())}${ex ? ` · ${t.exhibit}` : ""}`);
    noteShort.textContent = wing ? wingCaption(wing, current(), opts.lang) : ex ? t.exhibit : t.note;
    noteLong.textContent = ` ${ex ? t.exhibitLong : t.noteLong}`;
    note.title = ex ? t.exhibitLong : t.noteLong;
    for (const [b, delta, describe, path] of [
      [prev, -1, t.lower, "M5 7.5l5 5 5-5"],
      [next, 1, t.upper, "M5 12.5l5-5 5 5"],
    ] as const) {
      const target = floors[index + delta], to = target?.level ?? "";
      b.hidden = floors.length < 2 || index < 0;
      b.disabled = loading || !to || b.hidden;
      b.dataset.level = to;
      b.classList.toggle("is-exhibit", isExhibit(target));
      b.title = `${describe(to)}${isExhibit(target) ? t.exhibitMark : ""}`;
      b.setAttribute("aria-label", b.title);
      b.replaceChildren(icon(path, "atlas-close-icon"), to);
    }
  };

  const setState = (state: "loading" | "ready" | "error") => {
    dialog.dataset.state = state;
    renderLevels(state === "loading");
    dialog.setAttribute("aria-busy", String(state === "loading"));
    views.hidden = hint.hidden = state !== "ready";
    status.replaceChildren();
    status.hidden = state === "ready";
    if (state === "loading") status.append(el("span", "atlas-interior-spinner"), el("p", undefined, `${current()} · ${t.loading}`));
    if (state === "error") {
      const retry = button("atlas-interior-retry", t.retry);
      retry.hidden = index < 0;
      retry.addEventListener("click", () => { if (dialog.dataset.state === "error") void load(); });
      const back = button("atlas-interior-back", t.back);
      back.addEventListener("click", () => finish(true));
      const row = el("div", "atlas-interior-actions");
      row.append(retry, back);
      status.append(el("p", undefined, `${current()} · ${t.failed}`), row);
      (retry.hidden ? back : retry).focus({ preventScroll: true });
    }
  };

  const renderViews = (list: readonly Viewpoint[], active: Viewpoint | undefined) => {
    views.replaceChildren(...list.map((v) => {
      const title = v === "aisle" ? (ja ? "全景" : "Overview") : (ja ? "近景" : "Detail");
      const b = button("atlas-viewpoint", wing ? title : t.view[v]);
      b.dataset.viewpoint = v;
      b.setAttribute("aria-pressed", String(v === active));
      b.addEventListener("click", () => {
        if (!handle || !b.isConnected || views.hidden) return;
        preferred = v;
        handle.look(v);
        for (const other of views.querySelectorAll<HTMLElement>("[data-viewpoint]")) other.setAttribute("aria-pressed", String(other === b));
      });
      return b;
    }));
    if (wing === "annex" && opts.stationKey === "ikebukuro" &&
        ["B1", "1F", "2F"].every(id => floors.some(f => f.level === id))) {
      const ride = button("atlas-viewpoint atlas-ride", ja ? "各階へ" : "Ride floors");
      ride.setAttribute("aria-haspopup", "dialog");
      ride.onclick = async () => {
        if (ride.disabled || visit) return;
        ride.disabled = true;
        try {
          const { openAnnexVisit } = await import("./annexVisit.ts");
          if (!ride.isConnected || closed || views.hidden) return;
          visit = openAnnexVisit(root, opts.store, current(), opts.lang, () => {
            visit = undefined;
            ride.focus({ preventScroll: true });
          });
        } catch (error) {
          console.warn("Annex preview unavailable", error);
          ride.textContent = t.retry;
        } finally { ride.disabled = false; }
      };
      views.append(ride);
    }
  };

  const release = () => {
    visit?.close();
    visit = undefined;
    ctrl?.abort();
    ctrl = null;
    const h = handle;
    handle = null;
    try { h?.dispose(); } catch (error) { console.warn("store interior dispose failed", error); }
  };

  async function load(): Promise<void> {
    if (closed) return;
    const floor = floors[index];
    if (!floor) { setState("error"); return; }
    // Keep keyboard focus inside the dialog while the previous canvas, views or retry button go away.
    const focus = document.activeElement;
    const stepButton = focus === prev ? prev : focus === next ? next : null;
    if (focus !== close && dialog.contains(focus)) level.focus({ preventScroll: true });
    release();
    // The renderer gets a fresh, empty host every time.
    const fresh = el("div", "atlas-interior-stage");
    stage.replaceWith(fresh);
    stage = fresh;
    const c = (ctrl = new AbortController());
    setState("loading");
    try {
      const mount = opts.load ? await opts.load() : wing
        ? (await import("../explorer/seibuInterior.ts")).seibuRenderer(wing) : await loadRenderer();
      if (c.signal.aborted) return;
      const h = await mount(fresh, opts.stationKey, opts.bundle, opts.store.id, floor.level, c.signal);
      if (c.signal.aborted) { h.dispose(); return; }
      handle = h;
      const active = preferred && h.viewpoints.includes(preferred) ? preferred : h.viewpoints[0];
      if (active && active !== h.viewpoints[0]) h.look(active);
      renderViews(h.viewpoints, active);
      // Ready once the renderer has had its first frame.
      await frame();
      await frame();
      if (c.signal.aborted) return;
      setState("ready");
      if (document.activeElement === level) {
        const target = stepButton ? (!stepButton.disabled ? stepButton : prev.disabled ? next : prev)
          : focus instanceof HTMLCanvasElement ? stage.querySelector("canvas")
          : views.querySelector<HTMLElement>('[aria-pressed="true"]');
        (target ?? close).focus({ preventScroll: true });
      }
    } catch (error) {
      if (c.signal.aborted) return;
      console.warn("store interior failed to load", error);
      release();
      setState("error");
      return;
    }
    if (!c.signal.aborted) opts.onLevelReady?.(floor.level);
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
    if (e.isComposing) return;
    if (e.key === "Escape") { e.preventDefault(); finish(true); }
    if ((e.key === "PageDown" || e.key === "PageUp") && !e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
      e.preventDefault();
      if (!e.repeat) step(e.key === "PageUp" ? 1 : -1);
    }
  });

  root.append(dialog);
  if (typeof dialog.showModal === "function") dialog.showModal();
  else dialog.setAttribute("open", "");
  close.focus({ preventScroll: true });
  void load();
  return { close: () => finish(false) };
}
