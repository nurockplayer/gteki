// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import type { StationBundle } from "@gteki/schema";
import type { Lang } from "../i18n.ts";
import { stationLevelPlan } from "../explorer/stationLevels.ts";
import { surveyAnchors } from "./surveyAnchors.ts";
import type { SurveyFootprint } from "./surveyFootprint.ts";

export type SurveyCaption = {
  id: string;
  kind: "gate" | "exit" | "foot" | "roof";
  x: number;
  y: number;
  ja: string;
  en: string;
};

// E27 names are descriptions. The numbers in the POI ids are internal, never exit numbers.
// The three gate notes describe approximate gate areas. Use the actual network connector,
// never the POI's mapped displayPosition, and keep that qualification in both languages.
const E27 = new Map<string, [string, string]>([
  ["出口（地上・北側・階段に隣接・屋根あり）", ["地上出口（北側）", "Street exit · north"]],
  ["出口（地上・北西側・通路/コンコースに隣接）", ["地上出口（北西側）", "Street exit · NW"]],
  ["出口（地上・南側・エレベーターに隣接）", ["地上出口（南側・エレベーター横）", "Street exit · south, by lift"]],
  ["出口（地上・南側・階段とエスカレーターに隣接）", ["地上出口（南側・階段横）", "Street exit · south, by stairs"]],
  ["出口（地下1階・北側・階段に隣接）", ["B1 出口（北側）", "B1 exit · north"]],
  ["出口（地下1階・南側・通路/コンコースに隣接）", ["B1 出口（南側）", "B1 exit · south"]],
  ["改札（地下1階・北西側）", ["B1 改札付近（北西側）", "B1 gate area · NW"]],
  ["改札（地下1階・北側）", ["B1 改札付近（北側）", "B1 gate area · north"]],
  ["改札（地下2階・南東側）", ["B2 改札付近（南東側）", "B2 gate area · SE"]],
]);

/** Name only the dots present in this footprint. No search-only point, proximity join or generated numbering. */
export function surveyCaptions(base: StationBundle, footprint: SurveyFootprint): SurveyCaption[] {
  const ik = footprint.station === "ikebukuro";
  if ((!ik && footprint.station !== "shinjuku") || base.station.id !== footprint.station || base.station.synthetic !== false) return [];
  const pois = new Map(base.pois.map(p => [p.id, p]));
  const nodes = new Map(base.nodes.map(n => [n.id, n]));
  const anchors = new Map((ik ? surveyAnchors(base) : []).map(a => [a.id, a]));
  const e27 = ik ? [] : stationLevelPlan(base, "mlit-hokonavi-e27-nwd")?.points ?? [];
  const seen = new Set<string>(), result: SurveyCaption[] = [];
  for (const { id, x, y, kind } of footprint.points) {
    if (seen.has(id) || !Number.isFinite(x) || !Number.isFinite(y) || (kind !== "exit" && kind !== "gate")) continue;
    const poi = pois.get(id);
    if (!poi || poi.approximatePosition || poi.paid !== false || poi.category !== (kind === "gate" ? "ticket_gate" : "exit")) continue;
    if (ik) {
      // Includes the surveyed stair-foot and top-step limits, and excludes passage-only gate ties.
      const a = anchors.get(id);
      if (!a || a.east !== x || a.north !== y || (a.kind === "gate") !== (kind === "gate")) continue;
      const { ja, en } = a.label;
      result.push({ id, kind: a.kind, x, y, ja, en: ja === "JR 北改札" ? "JR North Gate" : en });
    } else {
      if (!e27.some(p => p.id === id && p.kind === kind && p.x === x && p.y === y)) continue;
      const words = E27.get(poi.names.find(n => n.lang === "ja")?.text ?? "");
      if (!words || !poi.evidence.sourceIds.includes("mlit-hokonavi-e27-stationmap")) continue;
      const tied = poi.connectorNodeIds.some(key => {
        const n = nodes.get(key);
        return n && n.kind === poi.category && n.floorId === poi.floorId && n.position.x === x && n.position.y === y &&
          n.sourceRefs.some(r => r.sourceId === "mlit-hokonavi-e27-nwd");
      });
      if (!tied) continue;
      result.push({ id, kind, x, y, ja: words[0], en: words[1] });
    }
    seen.add(id);
  }
  return result;
}

type Rect = readonly [number, number, number, number];
const overlaps = (a: Rect, b: Rect, gap: number) => a[0] < b[2] + gap && a[2] > b[0] - gap &&
  a[1] < b[3] + gap && a[3] > b[1] - gap;

const plates = {
  gate: { priority: 0, ink: "#0a1b27", fill: "#eef6f6", rim: "#071521" },
  roof: { priority: 1, ink: "#c0f8ee", fill: "#093039", rim: "#559c97" },
  foot: { priority: 2, ink: "#ffdc98", fill: "#132233", rim: "#967444" },
  exit: { priority: 3, ink: "#eff4f6", fill: "#0b1a2b", rim: "#506579" },
} as const;

/** The host has already set the DPR transform. Rectangles, text and offsets here are in CSS pixels. */
export function drawSurveyText(ctx: CanvasRenderingContext2D, items: readonly SurveyCaption[],
  view: { cx: number; cy: number; s: number }, width: number, height: number, lang: Lang,
  avoid: readonly Rect[]): void {
  const { cx, cy, s } = view;
  if (!items.length || ![cx, cy, s, width, height].every(Number.isFinite) || s <= 0 || width <= 0 || height <= 0) return;
  const blocked = avoid.filter(r => r.every(Number.isFinite) && r[0] < r[2] && r[1] < r[3]);
  const occupied: Rect[] = [...blocked];
  const dots = [];
  for (const item of items) {
    if (!Number.isFinite(item.x) || !Number.isFinite(item.y)) continue;
    const x = width / 2 + (item.x - cx) * s, y = height / 2 - (item.y - cy) * s;
    if (!Number.isFinite(x) || !Number.isFinite(y) || x < -6 || x > width + 6 || y < -6 || y > height + 6) continue;
    const point: Rect = [x - 5, y - 5, x + 5, y + 5];
    occupied.push(point); // even unlabelled dots and those just clipping the viewport
    if (x < 4 || y < 4 || x > width - 4 || y > height - 4 || blocked.some(b => overlaps(point, b, 0))) continue;
    const text = item[lang];
    if (typeof text !== "string" || !text.trim() || !Object.hasOwn(plates, item.kind)) continue;
    const plate = plates[item.kind];
    if (s < .72 && plate.priority > 1) continue; // area overview: gate areas and building names only
    dots.push({ item, text, x, y, plate });
  }
  if (!dots.length) return;
  dots.sort((a, b) => a.plate.priority - b.plate.priority ||
    (a.item.id < b.item.id ? -1 : a.item.id > b.item.id ? 1 : 0));

  ctx.save();
  try {
    ctx.textBaseline = "middle";
    ctx.textAlign = "center";
    ctx.lineWidth = 1;
    const h = 22, gap = 10;
    let area = width * height * (s < .72 ? .065 : s < 1.5 ? .10 : .15);
    for (const { text, x, y, plate } of dots) {
      ctx.font = (plate.priority < 2 ? "700" : "600") + ' 12px system-ui, "Hiragino Sans", "Yu Gothic", sans-serif';
      const measured = ctx.measureText(text).width;
      if (!Number.isFinite(measured) || measured <= 0) continue;
      const w = Math.ceil(measured) + 16;
      if (w * h > area) continue;
      // Try the near side away from the map centre first, then either vertical slot and the opposite side.
      const above = y - gap - h, below = y + gap, left = x - gap - w, right = x + gap;
      const sides = x < width / 2 ? [left, right] as const : [right, left] as const;
      const slots = [[sides[0], y - h / 2], [x - w / 2, above], [x - w / 2, below], [sides[1], y - h / 2]] as const;
      for (const [px, py] of slots) {
        const l = Math.floor(px) + .5, t = Math.floor(py) + .5;
        const box: Rect = [l, t, l + w, t + h];
        if (l < 5 || t < 5 || l + w > width - 5 || t + h > height - 5 || occupied.some(b => overlaps(box, b, 4))) continue;
        occupied.push(box);
        area -= w * h;
        ctx.fillStyle = plate.fill;
        ctx.strokeStyle = plate.rim;
        ctx.beginPath();
        if (typeof ctx.roundRect === "function") ctx.roundRect(l, t, w, h, plate.priority < 2 ? 6 : 10);
        else ctx.rect(l, t, w, h);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = plate.ink;
        ctx.fillText(text, l + w / 2, t + h / 2 + .5);
        break;
      }
    }
  } finally { ctx.restore(); }
}
