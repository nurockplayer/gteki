// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
// Search position (2026-12-17 JST, #463): an optional, search-only "Approx. area" figure for one of the 25 S03
// gate/transfer records that carry an approximate representative point. Next preview only, opened by an
// explicit button beside the endpoint note. One diffuse circle of the record's own uncertainty radius at its
// true east/north over north-up context outlines; no pin, no other S03 point, no floor, no route, no link to
// the Explorer. Context is fetched on first open and dropped with the handle; nothing is drawn when no
// context outline reaches the inset (text and credits only, never an empty chart).
import type { Poi, StationBundle } from "@gteki/schema";
import type { BufferGeometry } from "three";
import type { Lang } from "../i18n.ts";
import { drawSurveyRoofs, surveyRoofPlan, type SurveyRoofPlan } from "./surveyRoofPlan.ts";
import { drawSurveyRailPlan, loadSurveyRailPlan, N02_CREDIT, type SurveyRailPlan } from "./surveyRailPlan.ts";
import "./searchPosition.css";

// NOTICE 4.7 (S03): owner credit, recorded licence and modification notice, verbatim.
export const S03_SOURCE = "tokyo-s03-zip";
export const S03_CREDIT = "出典：東京都都市整備局「新宿駅周辺の施設情報等」";
export const S03_CHANGE = "GTEki が名称を抽出し検索用に再構成。改札・乗換の一部に形状から求めたおおよその代表点を付加（経路案内には不使用）";
// NOTICE 4.1 (PLATEAU), shown only when its outlines are drawn.
export const PLATEAU_CREDIT = "出典：国土交通省 Project PLATEAU（3D都市モデル）を加工して作成";

export type ApproxArea = {
  readonly id: string;
  readonly name: string;
  readonly east: number;
  readonly north: number;
  /** The record's own ± radius in metres; text rounds it up, the drawing uses it as is. */
  readonly radiusM: number;
  readonly licence: { readonly name: string; readonly url: string };
};
type Station = { key: string; bundle: StationBundle; baseBundle?: StationBundle | undefined };
type Context = { roofs: SurveyRoofPlan | null; rail: SurveyRailPlan | null };

const T = {
  ja: {
    open: "概略図", openLong: "おおよその範囲の概略図", close: "閉じる",
    facts: (m: number) => `おおよその位置 ±${m} m・階は未確認・経路案内には使いません（NOT FOR ROUTING）`,
    circle: "円は位置の不確かさの範囲です。入口や通路の位置ではありません。北が上。",
    basis: "2020年3月時点の S03 データの形状から GTEki が求めた代表点です。現在とは異なる場合があります。",
    loading: "周辺の図を読み込み中…", none: "この範囲に表示できる周辺の図はありません。",
  },
  en: {
    open: "Approx. area", openLong: "Approximate area figure", close: "Close",
    facts: (m: number) => `Approximate position ±${m} m · floor unverified · NOT FOR ROUTING`,
    circle: "The circle is the position uncertainty, not an entrance or a passage. North is up.",
    basis: "Representative point derived by GTEki from S03 shapes as of March 2020; it may have changed.",
    loading: "Loading surrounding outlines…", none: "No surrounding outlines to show for this area.",
  },
} as const;

/** The base-station record behind a picked POI, or null unless it is one of the S03 approximate gate/transfer points, unchanged. */
export function approxArea(station: Station, poi: Poi, lang: Lang): ApproxArea | null {
  if (station.key !== "shinjuku" || (poi.category !== "ticket_gate" && poi.category !== "transfer")) return null;
  const base = station.baseBundle ?? station.bundle, rec = base.pois.find(p => p.id === poi.id);
  const a = rec?.approximatePosition, b = poi.approximatePosition;
  if (!rec || !a || !b || a.navigationUse !== "NOT_FOR_ROUTING" || a.floor !== "UNVERIFIED" || rec.connectorNodeIds.length || poi.connectorNodeIds.length
    || rec.displayPosition || rec.floorId || a.east !== b.east || a.north !== b.north || a.uncertaintyM !== b.uncertaintyM
    || !Number.isFinite(a.east) || !Number.isFinite(a.north) || !(a.uncertaintyM >= 5 && a.uncertaintyM <= 50) || !rec.evidence.sourceIds.includes(S03_SOURCE)) return null;
  const src = base.sources.find(s => s.id === S03_SOURCE), lic = src?.license;
  if (src?.attribution !== S03_CREDIT || !lic?.url) return null;
  const pick = <X extends { lang: string; text: string }>(xs: readonly X[]) => (xs.find(x => x.lang === lang) ?? xs[0])?.text ?? "";
  const name = pick(rec.names), licence = typeof lic.name === "string" ? lic.name : pick(lic.name);
  return name && licence ? Object.freeze({ id: rec.id, name, east: a.east, north: a.north, radiusM: a.uncertaintyM, licence: Object.freeze({ name: licence, url: lic.url }) }) : null;
}

export const W = 320, H = 180;
/** Inset view: centred on the point, at least 160 m across, the circle never wider than a quarter of it. */
export const insetView = (a: ApproxArea) => ({ cx: a.east, cy: a.north, s: W / Math.max(160, a.radiusM * 8) });
const STEPS = [10, 20, 50, 100, 200];

/** Draw the inset; returns which context layers reached it, or null (nothing painted) when none did. */
export function drawApproxArea(g: CanvasRenderingContext2D, a: ApproxArea, c: Context): { roofs: boolean; rail: boolean } | null {
  const v = insetView(a), x0 = v.cx - W / 2 / v.s, x1 = v.cx + W / 2 / v.s, y0 = v.cy - H / 2 / v.s, y1 = v.cy + H / 2 / v.s;
  const hit = (b: { x0: number; y0: number; x1: number; y1: number }) => b.x1 >= x0 && b.x0 <= x1 && b.y1 >= y0 && b.y0 <= y1;
  const roofs = !!c.roofs?.layers.some(l => l.some(t => hit(t.box)));
  let rail = false;
  if (c.rail && hit(c.rail.box)) outer: for (const { tris } of c.rail.layers) for (let i = 0; i + 1 < tris.length; i += 2)
    if (tris[i]! >= x0 && tris[i]! <= x1 && tris[i + 1]! >= y0 && tris[i + 1]! <= y1) { rail = true; break outer; }
  if (!roofs && !rail) return null;
  g.fillStyle = "#08131b";
  g.fillRect(0, 0, W, H);
  if (roofs) drawSurveyRoofs(g, c.roofs!, v, W, H);
  if (rail) drawSurveyRailPlan(g, c.rail!, v, W, H);
  // The point sits at the view centre, i.e. at its true east/north. One soft disc and a dashed rim; no pin.
  const r = a.radiusM * v.s, fill = g.createRadialGradient(W / 2, H / 2, 0, W / 2, H / 2, r);
  fill.addColorStop(0, "rgba(255,207,112,0.32)");
  fill.addColorStop(1, "rgba(255,207,112,0.08)");
  g.save();
  g.beginPath();
  g.arc(W / 2, H / 2, r, 0, Math.PI * 2);
  g.fillStyle = fill;
  g.fill();
  g.setLineDash([4, 3]);
  g.lineWidth = 1.5;
  g.strokeStyle = "rgba(255,207,112,0.85)";
  g.stroke();
  g.restore();
  return { roofs, rail };
}

let seq = 0;
function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, parent?: Element, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  e.className = cls;
  if (text) e.textContent = text;
  parent?.append(e);
  return e;
}

/**
 * Mount the button right after `anchor` (the endpoint note). `city` is the explorer's optional owned-copy
 * producer, read only on first open; its geometry is disposed as soon as it is projected.
 */
export function mountApproxArea(anchor: HTMLElement, a: ApproxArea, lang: Lang, city?: () => (Promise<BufferGeometry | null> | null | undefined)): { readonly root: HTMLElement; dispose(): void } {
  const t = T[lang], id = `sp-${++seq}`, ac = new AbortController();
  const root = el("div", "sp");
  anchor.after(root);
  const open = el("button", "sp-open", root, t.open);
  open.type = "button";
  open.title = t.openLong;
  open.setAttribute("aria-expanded", "false");
  open.setAttribute("aria-controls", id);
  let fig: HTMLElement | null = null, ready: Promise<Context> | null = null, disposed = false;

  const load = () => ready ??= (async (): Promise<Context> => {
    const [geo, rail] = await Promise.all([
      Promise.resolve().then(() => city?.() ?? null).catch(() => null),
      loadSurveyRailPlan("shinjuku", ac.signal),
    ]);
    let roofs: SurveyRoofPlan | null = null;
    try { if (geo && !disposed) roofs = surveyRoofPlan(geo, "shinjuku"); } catch { roofs = null; } finally { geo?.dispose(); }
    return disposed ? { roofs: null, rail: null } : { roofs, rail };
  })();

  const close = (focus = false) => {
    if (!fig) return;
    fig.remove();
    fig = null;
    open.setAttribute("aria-expanded", "false");
    if (focus) open.focus();
  };
  const show = () => {
    const f = fig = el("figure", "sp-fig", root);
    f.id = id;
    f.tabIndex = -1;
    f.setAttribute("aria-labelledby", `${id}-n`);
    const head = el("div", "sp-head", f), name = el("strong", "sp-name", head, a.name);
    name.id = `${id}-n`;
    const x = el("button", "sp-close", head, "×");
    x.type = "button";
    x.setAttribute("aria-label", t.close);
    const map = el("div", "sp-map", f);
    map.hidden = true;
    const cap = el("figcaption", "sp-cap", f);
    el("p", "sp-facts", cap, t.facts(Math.ceil(a.radiusM)));
    const circle = el("p", "sp-muted", cap, t.circle);
    circle.hidden = true;
    el("p", "sp-muted", cap, t.basis);
    const status = el("p", "sp-muted", cap, t.loading);
    status.setAttribute("role", "status");
    const credit = el("p", "sp-credit", cap, `${S03_CREDIT}（`), link = el("a", "", credit, a.licence.name);
    link.href = a.licence.url;
    link.target = "_blank";
    link.rel = "noopener noreferrer license";
    credit.append(`）。${S03_CHANGE}`);
    x.addEventListener("click", () => close(true));
    f.addEventListener("keydown", e => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(true); } });
    open.setAttribute("aria-expanded", "true");
    f.focus({ preventScroll: true });
    f.scrollIntoView?.({ block: "start", inline: "nearest" });
    void load().then(c => {
      if (fig !== f || disposed) return;
      if (!c.roofs && !c.rail) { status.textContent = t.none; return; }
      const canvas = el("canvas", "", map), dpr = Math.min(2, globalThis.devicePixelRatio || 1);
      canvas.width = W * dpr;
      canvas.height = H * dpr;
      canvas.setAttribute("aria-hidden", "true");
      const g = canvas.getContext("2d");
      g?.setTransform(dpr, 0, 0, dpr, 0, 0);
      const drew = g ? drawApproxArea(g, a, c) : null;
      if (!drew) { canvas.remove(); status.textContent = t.none; return; }
      const s = insetView(a).s, step = STEPS.filter(m => m * s <= W / 3).at(-1) ?? 10;
      el("span", "sp-north", map, "N").setAttribute("aria-hidden", "true");
      const bar = el("span", "sp-scale", map, `${step} m`);
      bar.style.setProperty("--w", `${(step * s / W) * 100}%`);
      bar.setAttribute("aria-hidden", "true");
      map.hidden = circle.hidden = false;
      // Mobile search is a short scroll panel. Keep the heading and map together on first reveal.
      if (document.activeElement === f) f.scrollIntoView?.({ block: "start", inline: "nearest" });
      status.remove();
      if (drew.roofs) el("p", "sp-credit", cap, PLATEAU_CREDIT);
      if (drew.rail) el("p", "sp-credit", cap, N02_CREDIT);
    });
  };
  open.addEventListener("click", () => fig ? close() : show());
  return {
    root,
    dispose() {
      if (disposed) return;
      disposed = true;
      ac.abort();
      close();
      root.remove();
      ready = null;
    },
  };
}
