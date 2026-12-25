// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
// The drawing half of the approximate-area figure (searchPosition.ts), loaded when the figure is first opened.
import type { ApproxArea } from "./searchPosition.ts";
import { drawSurveyRoofs, surveyRoofPlan, type SurveyRoofPlan } from "./surveyRoofPlan.ts";
import { drawSurveyRailPlan, loadSurveyRailPlan, N02_CREDIT, type SurveyRailPlan } from "./surveyRailPlan.ts";

export { loadSurveyRailPlan, N02_CREDIT, surveyRoofPlan };
export type Context = { roofs: SurveyRoofPlan | null; rail: SurveyRailPlan | null };

export const W = 320, H = 180;
/** Inset view: centred on the point, at least 160 m across, the circle never wider than a quarter of it. */
export const insetView = (a: ApproxArea) => ({ cx: a.east, cy: a.north, s: W / Math.max(160, a.radiusM * 8) });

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
