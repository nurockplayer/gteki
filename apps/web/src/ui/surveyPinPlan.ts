// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
// Survey pins on the area plan (2026-12-17 JST): a static copy of the 3D pin or tape A/B taken when the plan
// opens, projected straight down to E = x, N = −z. Marks never move; only their badges spread apart.
// The A–B line is the straight plan distance from surveyMeasure, never a walking distance or a route.
import type { Lang } from "../i18n.ts";
import { measure, where } from "./surveyMeasure.ts";

type P = { x: number; y: number; z: number };
export type SurveyPick = { readonly tape: boolean; readonly pts: readonly Readonly<P>[] };

/** Copy of the current selection: tape A/B while measuring, else the single pin. Nothing selected → null. */
export function surveyPick(tape: boolean, sel: readonly P[], pin: P | null): SurveyPick | null {
  const pts = (tape ? sel.slice(0, 2) : pin ? [pin] : []).map(({ x, y, z }) => Object.freeze({ x, y, z }));
  return pts.length && pts.every(p => [p.x, p.y, p.z].every(Number.isFinite)) ? Object.freeze({ tape, pts: Object.freeze(pts) }) : null;
}

/** Plan E, N exactly as the 3D readout (renderer x, −z). */
export const planOf = (p: P): [number, number] => [p.x, -p.z];

/** Points plus world context for "fit selection" (at least `around` m each side). */
export function pickBox(pick: SurveyPick, around = 30) {
  const e = pick.pts.map(p => p.x), n = pick.pts.map(p => -p.z);
  const x0 = Math.min(...e), x1 = Math.max(...e), y0 = Math.min(...n), y1 = Math.max(...n);
  const m = Math.max(around, 0.25 * Math.max(x1 - x0, y1 - y0));
  return { x0: x0 - m, y0: y0 - m, x1: x1 + m, y1: y1 + m };
}

/** Badge centres (CSS px): lifted above each exact mark; two close or identical marks split left/right. */
export function badgeSpots(xy: readonly (readonly [number, number])[], r = 11, lift = 26): [number, number][] {
  const out = xy.map(([x, y]) => [x, y - lift] as [number, number]);
  const [a, b] = xy;
  if (a && b && Math.hypot(b[0] - a[0], b[1] - a[1]) < 2 * r + 6) {
    const mx = (a[0] + b[0]) / 2, my = Math.min(a[1], b[1]) - lift, half = r + 3, u = b[0] >= a[0] ? 1 : -1;
    out[0] = [mx - u * half, my];
    out[1] = [mx + u * half, my];
  }
  return out;
}

const signed = (v: number) => { const s = Math.abs(v).toFixed(2); return Number(s) === 0 ? `±${s}` : `${v > 0 ? "+" : "−"}${s}`; };
const W = {
  ja: { pin: "3D で選んだ地点", tape: "3D の計測 A–B", plan: "直線距離（平面）", rise: "TP 差", route: "直線で結んだだけで、経路ではありません。",
    fit: ["この地点を表示", "選択地点に合わせる"], proj: "測量面上の点を真上から投影した位置です。階や通行の可否は示しません。" },
  en: { pin: "Point picked in 3D", tape: "3D measure A–B", plan: "Straight plan distance", rise: "TP change", route: "A straight line only, not a route.",
    fit: ["Show this place", "Fit selection"], proj: "Survey surface points, projected straight down. No level or access is implied." },
} as const;

/** Side-panel copy. Values come from the same helpers as the 3D readout. */
export function pickText(pick: SurveyPick, lang: Lang) {
  const t = W[lang], [a, b] = pick.pts;
  const lines = !pick.tape ? [where(a!, null)] : pick.pts.map((p, i) => `${"AB"[i]}  ${where(p, null)}`);
  let ruler: string | null = null;
  if (pick.tape && a && b) { const m = measure(a, b); ruler = `${t.plan} ${m.plan.toFixed(2)} m · ${t.rise} ${signed(m.rise)} m`; }
  return { head: pick.tape ? t.tape : t.pin, lines, ruler, route: ruler ? t.route : null, fit: t.fit[pick.tape ? 1 : 0], note: t.proj };
}
