// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
// Survey locator (2026-12-17 JST): a modal, north-up plan comparing two independent horizontal projections in
// local E, N metres: the PLATEAU 2023 surveyed floors and the station's own network projection. All levels are
// flattened together; nothing here implies a height, a route, a connection or access. Canvas2D, drawn only on change.
// A 3D pin or tape A/B present at open is a static copy drawn on top at its exact E, N (surveyPinPlan.ts).
// Height probe (2026-12-17 JST), only with both sectionAt and onSection: a centre crosshair lists the surveyed PLATEAU
// floor heights (T.P. m) at the drawn centre; only an explicit button press calls onSection with that exact E, N, tp.
import type { StationBundle } from "@gteki/schema";
import type { BufferGeometry } from "three";
import { drawSurveyRailPlan, loadSurveyRailPlan, N02_CREDIT, type SurveyRailPlan } from "./surveyRailPlan.ts";
import { drawSurveyRoofs, surveyRoofPlan, type SurveyRoofPlan } from "./surveyRoofPlan.ts";
import { drawSurveyText, surveyCaptions, type SurveyCaption } from "./surveyPlanText.ts";
import { badgeSpots, pickBox, pickText, planOf, type SurveyPick } from "./surveyPinPlan.ts";
import type { Lang } from "../i18n.ts";
import type { SurveyFootprint } from "./surveyFootprint.ts";
import "./surveyLocator.css";

export type Box = { x0: number; y0: number; x1: number; y1: number };
/** Centre in metres (x east, y north) and scale in CSS px per metre. */
export type View = { cx: number; cy: number; s: number };
type Pad = readonly [top: number, right: number, bottom: number, left: number];

export const toScreen = (v: View, w: number, h: number, x: number, y: number): [number, number] =>
  [w / 2 + (x - v.cx) * v.s, h / 2 - (y - v.cy) * v.s];
export const toWorld = (v: View, w: number, h: number, px: number, py: number): [number, number] =>
  [v.cx + (px - w / 2) / v.s, v.cy - (py - h / 2) / v.s];
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

/** Largest view that shows the whole box inside the padded rectangle (min 10 m span per axis). */
export function fitView(b: Box, w: number, h: number, [t, r, bo, l]: Pad): View {
  const uw = Math.max(w - l - r, 1), uh = Math.max(h - t - bo, 1);
  const s = Math.min(uw / Math.max(b.x1 - b.x0, 10), uh / Math.max(b.y1 - b.y0, 10));
  return { s, cx: (b.x0 + b.x1) / 2 - (l + uw / 2 - w / 2) / s, cy: (b.y0 + b.y1) / 2 + (t + uh / 2 - h / 2) / s };
}
/** Zoom by f keeping the world point under (px, py) fixed, unless the scale limit is reached. */
export function zoomAt(v: View, w: number, h: number, px: number, py: number, f: number, lo: number, hi: number): View {
  const [wx, wy] = toWorld(v, w, h, px, py), s = clamp(v.s * f, lo, hi);
  return { s, cx: wx - (px - w / 2) / s, cy: wy + (py - h / 2) / s };
}
/** Smallest 1-2-5 step ≥ m. */
export function niceStep(m: number): number {
  const p = 10 ** Math.floor(Math.log10(m)), k = m / p;
  return +((k <= 1 ? 1 : k <= 2 ? 2 : k <= 5 ? 5 : 10) * p).toPrecision(6);
}
function boxOf(xy: ArrayLike<number>, b: Box | null = null): Box | null {
  for (let i = 0; i + 1 < xy.length; i += 2) {
    const x = xy[i]!, y = xy[i + 1]!;
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    if (!b) b = { x0: x, y0: y, x1: x, y1: y };
    else { b.x0 = Math.min(b.x0, x); b.y0 = Math.min(b.y0, y); b.x1 = Math.max(b.x1, x); b.y1 = Math.max(b.y1, y); }
  }
  return b;
}
const join = (a: Box | null, b: Box | null): Box | null =>
  !a ? b : !b ? a : { x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) };

export const PLATEAU_CREDIT = "出典：国土交通省 Project PLATEAU（3D都市モデル）を加工して作成";
export const E27_CREDITS = [
  "「歩行空間ネットワークデータ（都営地下鉄大江戸線 新宿駅）」（国土交通省）を加工して作成",
  "「構内地図データ（都営地下鉄大江戸線 新宿駅）」（国土交通省）を加工して作成",
] as const;

const T = {
  ja: {
    title: "調査範囲と駅の位置", st: { shinjuku: "新宿", ikebukuro: "池袋" }, close: "閉じる",
    survey: "PLATEAU 2023 地下調査床面", station: { shinjuku: "大江戸線 E27 駅データの投影", ikebukuro: "池袋駅 歩行網データの投影" },
    unpaid: "改札外", paid: "改札内", gate: "改札", exit: "出口・階段下",
    layers: "データ", view: "表示範囲", fit: ["全体", "駅", "調査範囲"], fitLong: ["全体を表示", "駅データに合わせる", "調査範囲に合わせる"],
    zin: "拡大", zout: "縮小", north: "北が上",
    map: "平面図。ドラッグで移動、ピンチやホイールで拡大縮小。キーボードは矢印で移動、＋と−で拡大縮小、0 で全体表示。",
    plane: "すべての階を一つの水平面に重ねた投影図です。高さや経路は示さず、道案内には使えません。",
    sj: "新宿：PLATEAU 2023 の調査床面は北側にまとまり、大江戸線 E27 のデータは南側にあります。データには両者を結ぶ通路は含まれていません。",
    ik: "池袋：調査床面と駅データが重なって見えても、そこを通行できることを示すものではありません。",
    any: "重なって見えても、通行できることを示すものではありません。",
    sources: "出典", drawn: "GTEki がデータから描画した図で、元の図面や地図画像は含みません。",
    noCanvas: "この環境では地図を描画できません。",
  },
  en: {
    title: "Station and survey coverage", st: { shinjuku: "Shinjuku", ikebukuro: "Ikebukuro" }, close: "Close",
    survey: "PLATEAU 2023 surveyed underground floors", station: { shinjuku: "Oedo E27 station data, projected", ikebukuro: "Ikebukuro station network, projected" },
    unpaid: "Unpaid area", paid: "Paid area", gate: "Ticket gate", exit: "Exit or stair foot",
    layers: "Data", view: "View", fit: ["All", "Station", "Survey"], fitLong: ["Show everything", "Fit the station data", "Fit the survey coverage"],
    zin: "Zoom in", zout: "Zoom out", north: "North up",
    map: "Plan view. Drag to pan; pinch or scroll to zoom. Keys: arrows pan, + and − zoom, 0 shows everything.",
    plane: "A horizontal projection of all levels together. It shows no heights or routes and is not for navigation.",
    sj: "Shinjuku: the PLATEAU 2023 surveyed floors cluster to the north and the Oedo E27 data lie to the south. The data contain no passage connecting them.",
    ik: "Ikebukuro: where surveyed floors and station data overlap, that does not establish access.",
    any: "An overlap does not establish access.",
    sources: "Sources", drawn: "Drawn by GTEki from the data; no source drawings or map images are included.",
    noCanvas: "The map cannot be drawn in this environment.",
  },
} as const;

const P = {
  ja: {
    toggle: "この地点の調査床の高さ", head: "PLATEAU 調査床 · 標高 T.P. m · 3Dで表示", at: "中心", none: "この地点に調査床はありません",
    count: (n: number) => `${n} 件の高さ`, hidden: "調査床レイヤーが非表示です。表示すると高さを選べます。", error: "この地点の調査床を読み取れませんでした",
    go: (tp: string) => `T.P. ${tp} m の調査床を3Dで表示`, note: "測量された床の高さのみで、階の名前・経路・道案内ではありません。",
    keys: "矢印で十字を移動（Shift で微調整）· 地図をタップで中心へ · Enter で高さへ",
  },
  en: {
    toggle: "Surveyed floor heights here", head: "PLATEAU floors · height T.P. m · view in 3D", at: "Centre", none: "No surveyed floor at this point",
    count: (n: number) => `${n} height${n === 1 ? "" : "s"}`, hidden: "The surveyed floors layer is hidden. Show it to choose a height.", error: "The surveyed floors could not be read here",
    go: (tp: string) => `View the surveyed floor at T.P. ${tp} m in 3D`, note: "Measured floor heights only; not a named level, a route or directions.",
    keys: "Arrows move the crosshair (Shift: fine) · tap the map to centre · Enter: heights",
  },
} as const;

const C = { pin: "#8fdcff", ruler: "#f05a28", a: "#3fc1b0", b: "#f0a830", ink: "#10272c", floor: "rgba(64,214,200,0.25)", halo: "rgba(80,230,215,0.3)", amber: "#ffcf70", magenta: "#ff5fcf", casing: "rgba(4,14,26,0.9)", mark: "#e9eef2", minor: "rgba(150,200,225,0.055)", major: "rgba(150,200,225,0.12)" };

let seq = 0;
function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, parent?: Element): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  parent?.append(e);
  return e;
}
function icon(d: string): SVGSVGElement {
  const ns = "http://www.w3.org/2000/svg", s = document.createElementNS(ns, "svg"), p = document.createElementNS(ns, "path");
  s.setAttribute("viewBox", "0 0 20 20");
  s.setAttribute("aria-hidden", "true");
  p.setAttribute("d", d);
  s.append(p);
  return s;
}

/** `pick` is a static copy of the 3D pin or tape A/B at open; the plan never writes back to the explorer. */
type Context = {
  base: StationBundle; city?: (() => Promise<BufferGeometry | null>) | undefined; pick?: SurveyPick | null | undefined;
  sectionAt?: ((east: number, north: number) => readonly number[]) | undefined; onSection?: ((east: number, north: number, tp: number) => void) | undefined;
};
export function openSurveyLocator(owner: HTMLElement, data: SurveyFootprint, lang: Lang, leave: () => void, context?: Context): { relabel(next: Lang): void; dispose(): void } {
  const id = `survey-locator-${++seq}`, ac = new AbortController(), on = { signal: ac.signal };
  const survey = boxOf(data.triangles), station = boxOf(data.points.flatMap(p => [p.x, p.y]), boxOf(data.walks.flatMap(w => w.xy)));
  const all = join(survey, station) ?? { x0: -50, y0: -50, x1: 50, y1: 50 };
  const apart = !!survey && !!station && survey.y0 > station.y1; // survey wholly north of every station feature
  const pick = context?.pick?.pts.length ? context.pick : null, room = pick ? join(all, pickBox(pick, 0))! : all;
  const has = { unpaid: data.walks.some(w => !w.paid), paid: data.walks.some(w => w.paid), gate: data.points.some(p => p.kind === "gate"), exit: data.points.some(p => p.kind === "exit") };

  const dialog = el("dialog", "survey-locator");
  dialog.setAttribute("aria-labelledby", `${id}-t`);
  dialog.setAttribute("aria-describedby", `${id}-n`);
  const head = el("header", "sl-head", dialog), title = el("h2", "sl-title", head);
  title.id = `${id}-t`;
  const tStation = el("span", "", title), tWhat = el("span", "", title);
  const close = el("button", "sl-close", head);
  close.type = "button";
  close.append(icon("M5 5l10 10M15 5L5 15"));

  const map = el("div", "sl-map", dialog);
  map.tabIndex = 0;
  map.setAttribute("role", "application");
  const canvas = el("canvas", "", map);
  canvas.setAttribute("aria-hidden", "true");
  const fallback = el("p", "sl-fallback", map);
  const north = el("div", "sl-north", map), northN = el("span", "", north);
  north.setAttribute("role", "img");
  northN.setAttribute("aria-hidden", "true");
  const scale = el("div", "sl-scale", map), bar = el("span", "sl-bar", scale), len = el("span", "sl-len", scale);
  const zoom = el("div", "sl-zoom", map);
  const [zin, zout, zfit] = ["M10 4v12M4 10h12", "M4 10h12", "M3 7V3h4M13 3h4v4M17 13v4h-4M7 17H3v-4"].map(d => {
    const b = el("button", "", zoom);
    b.type = "button";
    b.append(icon(d));
    return b;
  }) as [HTMLButtonElement, HTMLButtonElement, HTMLButtonElement];
  // Height probe: absent unless both callbacks exist. The panel sits outside .sl-map so it never starts a pan.
  const sectionAt = context?.sectionAt, onSection = context?.onSection;
  const probe = sectionAt && onSection ? {
    on: false, stale: false, key: "", at: [0, 0] as [number, number], tps: [] as number[] | null | undefined,
    btn: el("button", "sl-probe-btn"), cross: el("div", "sl-cross", map), box: el("section", "sl-probe"),
  } : null;
  const probeEls = probe && (() => {
    const { btn, cross, box } = probe;
    btn.type = "button";
    btn.setAttribute("aria-pressed", "false");
    btn.setAttribute("aria-controls", box.id = `${id}-h`);
    btn.append(icon("M10 2v5M10 13v5M2 10h5M13 10h5"));
    zoom.prepend(btn);
    cross.hidden = box.hidden = true;
    cross.setAttribute("aria-hidden", "true");
    map.after(box);
    const head = el("h3", "", box), at = el("p", "sl-probe-at", box), status = el("p", "sl-probe-status", box);
    status.setAttribute("aria-live", "polite");
    const list = el("div", "sl-probe-list", box), foot = el("p", "sl-probe-note", box), keys = el("p", "sl-probe-keys", box);
    return { head, at, status, list, foot, keys };
  })();

  const side = el("aside", "sl-side", dialog);
  const layers = el("section", "sl-group sl-layers", side), layersH = el("h3", "", layers);
  const layerBtn = (cls: string, avail: boolean) => {
    const b = el("button", "sl-layer", layers);
    b.type = "button";
    b.disabled = !avail;
    b.setAttribute("aria-pressed", String(avail));
    el("span", `sl-sw ${cls}`, b).setAttribute("aria-hidden", "true");
    return [b, el("span", "", b)] as const;
  };
  const [surveyBtn, surveyTxt] = layerBtn("survey", !!survey), [stationBtn, stationTxt] = layerBtn("station", !!station);
  const captions = context ? surveyCaptions(context.base, data) : [];
  const loadCity = context?.city;
  const city = loadCity && layerBtn("buildings", true);
  const rail = context && layerBtn("rail", true);
  const railInfo = rail && el("section", "sl-rail-info", layers);
  if (railInfo) {
    el("span", "", railInfo);
    const line = el("small", "", railInfo);
    line.lang = "ja";
    line.textContent = N02_CREDIT;
  }
  const key = el("ul", "sl-key", layers), keyTxt: Partial<Record<keyof typeof has, HTMLElement>> = {};
  for (const k of ["unpaid", "paid", "gate", "exit"] as const) if (has[k]) {
    const li = el("li", k, key);
    el("i", "", li);
    keyTxt[k] = el("span", "", li);
  }
  if (!station) key.hidden = true;
  const views = el("section", "sl-group", side), viewsH = el("h3", "", views), fits = el("div", "sl-fits", views);
  const fitBtns = [all, station, survey].map(b => {
    const x = el("button", "", fits);
    x.type = "button";
    x.disabled = !b;
    return x;
  });
  // Selected points come first so phones see them without scrolling. No selection → no element at all.
  const sel = pick && el("section", "sl-group sl-pick");
  const selH = sel && el("h3", "", sel), selLines = sel && el("p", "sl-pick-lines", sel), selFit = sel && el("button", "sl-pick-fit", sel);
  if (sel && selLines && selFit) {
    side.prepend(sel);
    sel.classList.add(pick!.tape ? "tape" : "pin");
    selLines.id = `${id}-p`;
    map.setAttribute("aria-describedby", selLines.id);
    selFit.type = "button";
    selFit.append(icon("M10 2v4M10 14v4M2 10h4M14 10h4M10 7a3 3 0 1 0 0 6a3 3 0 1 0 0-6"));
    el("span", "", selFit);
  }
  const note = el("p", "sl-note", side), notePlane = el("span", "", note), noteData = el("span", "", note);
  note.id = `${id}-n`;
  const credits = el("details", "sl-credits", side), summary = el("summary", "", credits);
  for (const line of [PLATEAU_CREDIT, ...(data.station === "shinjuku" ? E27_CREDITS : [])]) el("p", "", credits).textContent = line;
  const drawn = el("p", "sl-drawn", credits);
  for (const p of credits.querySelectorAll<HTMLElement>("p:not(.sl-drawn)")) p.lang = "ja";

  const show = { survey: !!survey, station: !!station, city: !!city, rail: false };
  let track: SurveyRailPlan | null = null, request: AbortController | null = null, railFailed = false;
  let roofs: SurveyRoofPlan | null = null, names: SurveyCaption[] = [];
  let pending = false, failed = false;
  let ctx: CanvasRenderingContext2D | null = null;
  try { ctx = typeof Path2D === "function" ? canvas.getContext("2d") : null; } catch { ctx = null; }
  fallback.hidden = !!ctx;
  if (probe) probe.btn.disabled = !survey || !ctx; // heights only over floors the user can see
  let w = 0, h = 0, dpr = 1, lo = 0.01, hi = 100, view: View = { cx: (all.x0 + all.x1) / 2, cy: (all.y0 + all.y1) / 2, s: 1 };
  let auto: Box | null = all, frame = 0, disposed = false, left = false, cur: Lang = lang;
  let paths: { floor: Path2D; unpaid: Path2D; paid: Path2D } | null = null;

  const pad = (): Pad => { const p = Math.round(clamp(Math.min(w, h) * 0.08, 16, 56)); return [p, p + 40, p + 24, p]; };
  const limit = (v: View): View => {
    const s = clamp(v.s, lo, hi);
    return { s, cx: clamp(v.cx, room.x0, room.x1), cy: clamp(v.cy, room.y0, room.y1) };
  };
  const fit = (b: Box | null) => { if (!b || !w || !h) return; auto = b; view = limit(fitView(b, w, h, pad())); schedule(); };
  const set = (v: View) => { auto = null; view = limit(v); schedule(); };
  const zoomBy = (f: number, px = w / 2, py = h / 2) => { if (w && h) set(zoomAt(view, w, h, px, py, f, lo, hi)); };
  const pan = (dx: number, dy: number) => set({ ...view, cx: view.cx - dx / view.s, cy: view.cy + dy / view.s }); // screen px

  function measure() {
    if (disposed) return;
    const r = map.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return;
    dpr = clamp(window.devicePixelRatio || 1, 1, 3);
    w = r.width; h = r.height;
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    const whole = fitView(all, w, h, pad());
    lo = whole.s / 4; hi = Math.max(whole.s * 2, 40);
    if (auto) fit(auto); else set(view);
  }
  function schedule() {
    if (frame || disposed) return;
    frame = window.requestAnimationFrame ? window.requestAnimationFrame(render) : window.setTimeout(render, 16);
  }
  function build() {
    const floor = new Path2D(), unpaid = new Path2D(), paid = new Path2D(), t = data.triangles;
    for (let i = 0; i + 5 < t.length; i += 6) {
      const ax = t[i]!, ay = t[i + 1]!; let bx = t[i + 2]!, by = t[i + 3]!, cx = t[i + 4]!, cy = t[i + 5]!;
      const cr = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
      if (!Number.isFinite(cr) || cr === 0) continue;
      if (cr < 0) [bx, by, cx, cy] = [cx, cy, bx, by]; // one winding: nonzero fill is the union, overlap never cancels
      floor.moveTo(ax, ay); floor.lineTo(bx, by); floor.lineTo(cx, cy); floor.closePath();
    }
    for (const walk of data.walks) {
      const p = walk.paid ? paid : unpaid;
      let pen = false;
      for (let i = 0; i + 1 < walk.xy.length; i += 2) {
        const x = walk.xy[i]!, y = walk.xy[i + 1]!;
        if (!Number.isFinite(x) || !Number.isFinite(y)) { pen = false; continue; }
        if (pen) p.lineTo(x, y); else p.moveTo(x, y);
        pen = true;
      }
    }
    return { floor, unpaid, paid };
  }
  function render() {
    frame = 0;
    if (disposed || !w || !h) return;
    map.dataset.view = `${view.cx.toFixed(2)},${view.cy.toFixed(2)},${view.s.toFixed(4)}`;
    syncProbe();
    const L = niceStep(80 / view.s);
    bar.style.width = `${(L * view.s).toFixed(1)}px`;
    len.textContent = L >= 1000 ? `${L / 1000} km` : `${L} m`;
    if (!ctx) return;
    const g = ctx, v = view;
    paths ??= build();
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, canvas.width, canvas.height);
    // Grid in CSS px, snapped to device pixels; major every 5 (or 4 after a 5 step).
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const step = niceStep(28 / v.s), major = niceStep(step * 3.5), [wx0, wy1] = toWorld(v, w, h, 0, 0), [wx1, wy0] = toWorld(v, w, h, w, h);
    const lines = [new Path2D(), new Path2D()], snap = (n: number) => (Math.round(n * dpr) + 0.5) / dpr;
    for (let x = Math.ceil(wx0 / step) * step; x <= wx1; x += step) {
      const p = lines[Math.abs(x / major - Math.round(x / major)) < 1e-6 ? 1 : 0]!, sx = snap(toScreen(v, w, h, x, 0)[0]);
      p.moveTo(sx, 0); p.lineTo(sx, h);
    }
    for (let y = Math.ceil(wy0 / step) * step; y <= wy1; y += step) {
      const p = lines[Math.abs(y / major - Math.round(y / major)) < 1e-6 ? 1 : 0]!, sy = snap(toScreen(v, w, h, 0, y)[1]);
      p.moveTo(0, sy); p.lineTo(w, sy);
    }
    g.lineWidth = 1 / dpr;
    g.strokeStyle = C.minor; g.stroke(lines[0]!);
    g.strokeStyle = C.major; g.stroke(lines[1]!);
    if (show.city && roofs) drawSurveyRoofs(g, roofs, v, w, h);
    if (show.rail && track) drawSurveyRailPlan(g, track, v, w, h);
    // World layers: metres, north up (negative y scale). Line widths are given in CSS px.
    g.setTransform(dpr * v.s, 0, 0, -dpr * v.s, dpr * (w / 2 - v.cx * v.s), dpr * (h / 2 + v.cy * v.s));
    if (show.survey) {
      g.shadowColor = C.halo; g.shadowBlur = 10 * dpr;
      g.fillStyle = C.floor; g.fill(paths.floor); // one fill: union coverage, no seams, no double alpha
      g.shadowBlur = 0; g.shadowColor = "transparent";
    }
    if (show.station) {
      g.lineJoin = "round"; g.lineCap = "round";
      g.strokeStyle = C.casing; g.lineWidth = 4.2 / v.s;
      g.stroke(paths.unpaid); g.stroke(paths.paid);
      g.lineWidth = 1.7 / v.s;
      g.strokeStyle = C.amber; g.stroke(paths.unpaid);
      g.strokeStyle = C.magenta; g.stroke(paths.paid);
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.lineWidth = 1.4;
      for (const p of data.points) {
        const [x, y] = toScreen(v, w, h, p.x, p.y);
        if (!Number.isFinite(x) || !Number.isFinite(y) || x < -8 || y < -8 || x > w + 8 || y > h + 8) continue;
        g.beginPath();
        if (p.kind === "gate") { g.rect(x - 3, y - 3, 6, 6); g.fillStyle = C.mark; g.strokeStyle = C.casing; }
        else { g.arc(x, y, 3.2, 0, Math.PI * 2); g.fillStyle = C.casing; g.strokeStyle = C.mark; }
        g.fill(); g.stroke();
      }
    }
    const marks = pick ? pick.pts.map(p => toScreen(v, w, h, ...planOf(p))) : [], spots = pick?.tape ? badgeSpots(marks) : [];
    if ((show.station && captions.length) || (show.city && names.length)) {
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      const items = [...(show.station ? captions : []), ...(show.city ? names : [])];
      const keep = [...marks, ...spots, ...(probe?.on ? [[w / 2, h / 2] as [number, number]] : [])].map(([x, y]) => [x - 16, y - 16, x + 16, y + 16] as [number, number, number, number]);
      drawSurveyText(g, items, v, w, h, cur, [[0, 0, 64, 78], [0, h - 58, L * v.s + 36, h], [w - 68, h - (probe ? 215 : 173), w, h], ...keep]);
    }
    if (pick) drawPick(g, marks, spots);
  }
  // Selected points draw last, above every layer, at their exact projected place. Layer toggles never hide them.
  function drawPick(g: CanvasRenderingContext2D, marks: [number, number][], spots: [number, number][]) {
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.lineCap = "round";
    const disc = (x: number, y: number, r: number, fill: string, ring?: string, lw = 2) => {
      g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fillStyle = fill; g.fill();
      if (ring) { g.lineWidth = lw; g.strokeStyle = ring; g.stroke(); }
    };
    if (!pick!.tape) {
      const [x, y] = marks[0]!;
      disc(x, y, 15, "rgba(143,220,255,0.2)", C.pin, 1.5); // signal ring
      disc(x, y, 6.5, C.pin, C.casing, 2.5);
      disc(x, y, 2, "#ffffff");
      return;
    }
    const line = (a: [number, number], b: [number, number], color: string, width: number, dash: number[]) => {
      const p = new Path2D();
      p.moveTo(...a); p.lineTo(...b);
      g.setLineDash?.(dash); g.strokeStyle = color; g.lineWidth = width; g.stroke(p); g.setLineDash?.([]);
    };
    const [a, b] = marks;
    if (a && b && Math.hypot(b[0] - a[0], b[1] - a[1]) > 0.5) { line(a, b, C.casing, 5, []); line(a, b, C.ruler, 2.4, [8, 5]); }
    marks.forEach((m, i) => { line(m, spots[i]!, C.casing, 3.5, []); line(m, spots[i]!, C.mark, 1.2, []); });
    marks.forEach(([x, y]) => disc(x, y, 4, C.mark, C.casing, 2));
    g.font = "700 12px system-ui, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
    spots.forEach(([x, y], i) => {
      disc(x, y, 11, i ? C.b : C.a, C.casing, 2.5);
      g.fillStyle = C.ink; g.fillText("AB"[i]!, x, y + 0.5);
    });
  }
  function railLabel() {
    if (!rail || !railInfo) return;
    const [button, text] = rail, ja = cur === "ja";
    text.textContent = request ? (ja ? "鉄道を読込中…" : "Loading rail…")
      : railFailed ? (ja ? "鉄道を再読込" : "Retry rail") : (ja ? "鉄道参考図 · 700 m" : "Rail context · 700 m");
    button.setAttribute("aria-pressed", String(show.rail));
    button.setAttribute("aria-busy", String(!!request));
    railInfo.hidden = !(show.rail && track);
    railInfo.firstElementChild!.textContent = ja
      ? "駅と線路の概略位置です。階層や乗換経路は示しません。"
      : "Approximate station and rail outlines. No levels or transfer paths.";
  }
  async function toggleRail() {
    show.rail = !show.rail;
    if (!show.rail || track) {
      request?.abort();
      request = null;
      railLabel();
      schedule();
      return;
    }
    railFailed = false;
    const load = request = new AbortController();
    railLabel();
    const result = await loadSurveyRailPlan(data.station, load.signal).catch(() => null);
    if (disposed || load !== request) return;
    request = null;
    track = result;
    railFailed = !track;
    show.rail = !!track;
    railLabel();
    schedule();
  }
  function cityLabel() {
    if (!city) return;
    const [button, text] = city, ja = cur === "ja";
    text.textContent = pending ? (ja ? "建物を読込中…" : "Loading buildings…")
      : failed ? (ja ? "建物を再読込" : "Retry buildings") : (ja ? "建物（参考）" : "Building context");
    button.title = ja ? "周辺建物の概形です。出入口や通路は示しません" : "Partial building silhouettes, not entrances or passages";
    button.setAttribute("aria-pressed", String(show.city && !failed));
    button.setAttribute("aria-busy", String(pending));
  }
  // The city producer returns an owned copy in the same horizontal frame. The plan never holds
  // its buffers, borrows the visible 3D city, or includes it in its fit or survey extents.
  async function prepareCity() {
    if (!loadCity || pending || roofs || disposed) return;
    pending = true;
    failed = false;
    cityLabel();
    try {
      const geometry = await loadCity();
      if (!geometry) return;
      try {
        if (disposed) return;
        roofs = surveyRoofPlan(geometry, data.station);
        names = roofs?.landmarks.map(({ id, e, n, ja, en }) => ({ kind: "roof", id, x: e, y: n, ja, en })) ?? [];
      } finally {
        geometry.dispose();
      }
    } catch {
      roofs = null;
    } finally {
      if (!disposed) {
        pending = false;
        failed = !roofs;
        if (failed) show.city = false;
        cityLabel();
        schedule();
      }
    }
  }
  // The probe reads the drawn centre only after user-driven view changes (render runs on change, never on a timer).
  // While a pointer is down the old heights are shown dimmed and disabled; release recomputes at the new centre.
  const keyNow = () => `${view.cx},${view.cy},${show.survey}`;
  const fmt = (n: number) => n.toFixed(1).replace(/^-(0\.0)$/, "$1");
  function syncProbe() {
    if (!probe?.on || disposed || !w || !h) return;
    const k = keyNow();
    if (pts.size) { if (k !== probe.key && !probe.stale) { probe.stale = true; paintProbe(); } return; }
    if (k === probe.key && !probe.stale) return;
    probe.key = k; probe.at = [view.cx, view.cy]; probe.stale = false;
    try { probe.tps = show.survey ? sectionAt!(view.cx, view.cy).filter(Number.isFinite) : null; } catch { probe.tps = undefined; }
    paintProbe();
  }
  function paintProbe() {
    if (!probe?.on || !probeEls) return;
    const t = P[cur], { tps, stale, at: [e, n] } = probe, { head, at, status, list, foot, keys } = probeEls;
    const dp = tps && new Set(tps.map(v => v.toFixed(1))).size < tps.length ? 2 : 1; // keep distinct heights distinct
    const focused = [...list.children].indexOf(document.activeElement as Element);
    head.textContent = t.head;
    at.textContent = `${t.at} E ${fmt(e)} m · N ${fmt(n)} m`;
    status.textContent = tps === null ? t.hidden : tps === undefined ? t.error : tps.length ? t.count(tps.length) : t.none;
    list.replaceChildren(...(tps ?? []).map((tp, i) => {
      const b = el("button", ""), s = tp.toFixed(dp);
      b.type = "button"; b.dataset.i = String(i); b.disabled = stale; b.textContent = `T.P. ${s} m`;
      b.setAttribute("aria-label", t.go(s));
      return b;
    }));
    foot.textContent = t.note; keys.textContent = t.keys;
    probe.box.classList.toggle("stale", stale);
    probe.box.setAttribute("aria-busy", String(stale));
    (list.children[focused] as HTMLElement | undefined)?.focus({ preventScroll: true });
  }
  function setProbe(next: boolean) {
    if (!probe || !probeEls || disposed) return;
    Object.assign(probe, { on: next, key: "", stale: false, tps: [] });
    probe.btn.setAttribute("aria-pressed", String(next));
    probe.cross.hidden = probe.box.hidden = !next;
    if (next) syncProbe(); else probeEls.list.replaceChildren();
    schedule(); // re-place captions clear of the crosshair
  }
  function label(l: Lang) {
    railLabel();
    cityLabel();
    if (probe && probeEls) {
      probe.btn.setAttribute("aria-label", P[l].toggle); probe.btn.title = P[l].toggle;
      probe.box.setAttribute("aria-label", P[l].head);
      paintProbe();
    }
    const t = T[l];
    dialog.lang = l;
    tStation.textContent = t.st[data.station];
    tWhat.textContent = t.title;
    close.setAttribute("aria-label", t.close); close.title = t.close;
    map.setAttribute("aria-label", t.map);
    north.setAttribute("aria-label", t.north); northN.textContent = l === "ja" ? "北" : "N";
    for (const [b, s] of [[zin, t.zin], [zout, t.zout], [zfit, t.fitLong[0]]] as const) { b.setAttribute("aria-label", s); b.title = s; }
    layersH.textContent = t.layers; viewsH.textContent = t.view;
    surveyTxt.textContent = t.survey; stationTxt.textContent = t.station[data.station];
    for (const k of ["unpaid", "paid", "gate", "exit"] as const) if (keyTxt[k]) keyTxt[k]!.textContent = t[k];
    fitBtns.forEach((b, i) => { b.textContent = t.fit[i]!; b.setAttribute("aria-label", t.fitLong[i]!); });
    notePlane.textContent = t.plane;
    noteData.textContent = data.station === "shinjuku" && apart ? t.sj : data.station === "ikebukuro" ? t.ik : t.any;
    summary.textContent = t.sources; drawn.textContent = t.drawn; fallback.textContent = t.noCanvas;
    if (pick && selH && selLines && selFit) {
      const p = pickText(pick, l), rows: Array<[string, string | null]> = [...p.lines.map(s => ["xy", s] as [string, string]), ["ruler", p.ruler], ["route", p.route], ["note", p.note]];
      selH.textContent = p.head;
      selLines.replaceChildren(...rows.filter(([, s]) => s).map(([k, s]) => { const x = el("span", k); x.textContent = s; return x; }));
      selFit.lastElementChild!.textContent = p.fit;
    }
  }
  const quit = () => { if (left || disposed) return; left = true; leave(); };

  close.addEventListener("click", quit, on);
  dialog.addEventListener("cancel", e => { e.preventDefault(); quit(); }, on);
  dialog.addEventListener("close", quit, on);
  dialog.addEventListener("click", e => { if (e.target === dialog) quit(); }, on);
  // Nothing reaches the station's walk keys, camera drags or wheel zoom underneath.
  for (const type of ["keydown", "pointerdown", "pointermove", "wheel", "dblclick", "contextmenu"]) dialog.addEventListener(type, e => e.stopPropagation(), on);
  dialog.addEventListener("keydown", e => { if (e.key === "Escape" && !e.isComposing) { e.preventDefault(); quit(); } }, on);
  for (const [b, k] of [[surveyBtn, "survey"], [stationBtn, "station"]] as const) b.addEventListener("click", () => {
    show[k] = !show[k]; b.setAttribute("aria-pressed", String(show[k])); schedule();
  }, on);
  rail?.[0].addEventListener("click", () => void toggleRail(), on);
  city?.[0].addEventListener("click", () => {
    show.city = !show.city;
    if (show.city) void prepareCity();
    cityLabel();
    schedule();
  }, on);
  fitBtns.forEach((b, i) => b.addEventListener("click", () => {
    if (i === 1 && station && !show.station) stationBtn.click();
    if (i === 2 && survey && !show.survey) surveyBtn.click();
    fit([all, station, survey][i]!);
  }, on));
  zin.addEventListener("click", () => zoomBy(1.4), on);
  zout.addEventListener("click", () => zoomBy(1 / 1.4), on);
  zfit.addEventListener("click", () => fit(all), on);
  // Moves only this plan's view; the explorer's camera, cut, mode and selection are never touched from here.
  selFit?.addEventListener("click", () => fit(pickBox(pick!)), on);
  map.addEventListener("keydown", e => {
    if (e.target !== map || e.altKey || e.ctrlKey || e.metaKey) return;
    const d = Math.min(w, h) * (probe?.on && e.shiftKey ? 0.02 : 0.15), act: Record<string, () => void> = {
      ArrowLeft: () => pan(d, 0), ArrowRight: () => pan(-d, 0), ArrowUp: () => pan(0, d), ArrowDown: () => pan(0, -d),
      "+": () => zoomBy(1.25), "=": () => zoomBy(1.25), "-": () => zoomBy(0.8), _: () => zoomBy(0.8), "0": () => fit(all), Home: () => fit(all),
    };
    const f = act[e.key];
    if (f) { e.preventDefault(); f(); }
  }, on);
  const pts = new Map<number, [number, number]>();
  const local = (e: PointerEvent | WheelEvent): [number, number] => { const r = map.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  map.addEventListener("pointerdown", e => {
    if ((e.target as Element).closest?.("button") || (e.pointerType === "mouse" && e.button !== 0)) return;
    e.preventDefault();
    map.focus({ preventScroll: true });
    try { map.setPointerCapture(e.pointerId); } catch { /* synthetic or already released */ }
    pts.set(e.pointerId, local(e));
  }, on);
  map.addEventListener("pointermove", e => {
    const prev = pts.get(e.pointerId);
    if (!prev) return;
    const now = local(e), other = [...pts].find(([k]) => k !== e.pointerId)?.[1];
    pts.set(e.pointerId, now);
    if (pts.size === 1) return pan(now[0] - prev[0], now[1] - prev[1]);
    if (pts.size !== 2 || !other) return;
    const d0 = Math.hypot(prev[0] - other[0], prev[1] - other[1]), d1 = Math.hypot(now[0] - other[0], now[1] - other[1]);
    const mx = (now[0] + other[0]) / 2, my = (now[1] + other[1]) / 2;
    pan((now[0] - prev[0]) / 2, (now[1] - prev[1]) / 2);
    if (d0 > 4 && d1 > 4) zoomBy(d1 / d0, mx, my);
  }, on);
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"] as const) map.addEventListener(type, e => { pts.delete(e.pointerId); }, on);
  if (probe && probeEls) {
    // A short, still, single-pointer press (≤ 6 px, < 600 ms) recentres the crosshair there; anything else stays a pan.
    let tap: { id: number; x: number; y: number; t: number } | null = null;
    const still = (e: PointerEvent) => !!tap && tap.id === e.pointerId && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) <= 6;
    probe.btn.addEventListener("click", () => setProbe(!probe.on), on);
    map.addEventListener("pointerdown", e => {
      tap = probe.on && pts.size === 1 && pts.has(e.pointerId) ? { id: e.pointerId, x: e.clientX, y: e.clientY, t: e.timeStamp } : null;
    }, on);
    map.addEventListener("pointermove", e => { if (tap?.id === e.pointerId && !still(e)) tap = null; }, on);
    map.addEventListener("pointerup", e => {
      const hit = still(e) && e.timeStamp - tap!.t < 600;
      tap = null;
      if (hit && probe.on && w && h) { const [cx, cy] = toWorld(view, w, h, ...local(e)); set({ ...view, cx, cy }); } else syncProbe();
    }, on);
    map.addEventListener("pointercancel", () => { tap = null; syncProbe(); }, on);
    map.addEventListener("keydown", e => {
      if (e.key !== "Enter" || e.target !== map || !probe.on) return;
      const first = probeEls.list.querySelector<HTMLButtonElement>("button:not(:disabled)");
      if (first) { e.preventDefault(); first.focus(); }
    }, on);
    // Only a deliberate press on a current, settled height calls back, with the exact queried E, N and T.P. value.
    probeEls.list.addEventListener("click", e => {
      const b = (e.target as Element).closest?.<HTMLButtonElement>("button[data-i]"), tp = b ? probe.tps?.[Number(b.dataset.i)] : undefined;
      if (!b || b.disabled || tp === undefined || !probe.on || probe.stale || pts.size || probe.key !== keyNow()) return;
      onSection!(probe.at[0], probe.at[1], tp);
    }, on);
  }
  map.addEventListener("wheel", e => {
    e.preventDefault();
    const dy = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? h : 1), [px, py] = local(e);
    zoomBy(Math.exp(clamp(-dy * (e.ctrlKey ? 0.01 : 0.0015), -0.7, 0.7)), px, py);
  }, { signal: ac.signal, passive: false });

  let ro: ResizeObserver | undefined;
  function dispose() {
    if (disposed) return;
    disposed = true;
    ac.abort();
    request?.abort();
    request = null;
    track = null;
    ro?.disconnect();
    pts.clear();
    if (frame) {
      if (window.cancelAnimationFrame) window.cancelAnimationFrame(frame);
      else window.clearTimeout(frame);
      frame = 0;
    }
    try { if (dialog.open && typeof dialog.close === "function") dialog.close(); } catch { /* already closed */ }
    dialog.remove();
    canvas.width = canvas.height = 0;
    paths = null;
    roofs = null;
    names = [];
    ctx = null;
  }
  try {
    label(cur);
    owner.append(dialog);
    if (typeof dialog.showModal === "function") dialog.showModal();
    else dialog.setAttribute("open", "");
    close.focus({ preventScroll: true });
    if (typeof ResizeObserver === "function") {
      ro = new ResizeObserver(measure);
      ro.observe(map);
    } else window.addEventListener("resize", measure, on);
    measure();
    if (ctx && show.city) void prepareCity();
  } catch (error) {
    dispose();
    throw error;
  }
  return {
    relabel(next: Lang) { if (!disposed && next !== cur) { cur = next; label(next); schedule(); } },
    dispose,
  };
}
