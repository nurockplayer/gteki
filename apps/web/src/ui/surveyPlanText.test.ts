// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { describe, expect, it } from "vitest";
import { parseStationFiles, type StationBundle } from "@gteki/schema";
import graph from "../../../../stations/ikebukuro/gteki/graph.json";
import pois from "../../../../stations/ikebukuro/gteki/pois.json";
import manifest from "../../../../stations/ikebukuro/gteki/station.json";
import { loadShinjukuBundle } from "../../../../stations/shinjuku/data/bundle.ts";
import { stationLevelPlan } from "../explorer/stationLevels.ts";
import type { SurveyFootprint } from "./surveyFootprint.ts";
import { drawSurveyText, surveyCaptions, type SurveyCaption } from "./surveyPlanText.ts";

const parsed = parseStationFiles(manifest, graph, pois);
if (!parsed.ok) throw new Error(JSON.stringify(parsed.issues));
const ik = parsed.bundle, sj = loadShinjukuBundle().bundle;
function plan(base: StationBundle): SurveyFootprint {
  const station = base === ik ? "ikebukuro" : "shinjuku";
  const source = base.dataFiles!.find(f => f.id === "plateau-section")!.sourceIds[0]!;
  return { station, triangles: new Float64Array(), ...stationLevelPlan(base, source)! };
}

describe("public connector names on the area plan", () => {
  it("distinguishes Ikebukuro stair feet, last treads, named JR gates and actual numbered exits", () => {
    const labels = surveyCaptions(ik, plan(ik));
    expect(labels.filter(a => a.kind === "gate")).toHaveLength(4);
    expect(labels.filter(a => a.kind === "foot").map(a => a.id).sort()).toEqual(["exit-13", "exit-20c", "exit-36", "exit-4"]);
    expect(labels.filter(a => a.kind === "exit")).toHaveLength(22);
    expect(labels).toContainEqual({ id: "jr-north-gate", kind: "gate", x: 6.5, y: 144.5, ja: "JR 北改札", en: "JR North Gate" });
    expect(labels).toContainEqual({ id: "exit-20c", kind: "foot", x: -52.5, y: 175, ja: "20c番出口（階段下）", en: "Exit 20c (stair foot)" });
    for (const id of ["exit-20a", "exit-25"]) {
      const a = labels.find(p => p.id === id)!;
      expect(a.ja).toContain("最上段");
      expect(a.en).toContain("top step");
    }
  });

  it("uses E27 descriptions and the actual connector, never an internal serial or display centroid", () => {
    const labels = surveyCaptions(sj, plan(sj));
    expect(labels.filter(a => a.kind === "exit")).toHaveLength(6);
    expect(labels.filter(a => a.kind === "gate")).toHaveLength(3);
    expect(new Set(labels.map(a => a.en)).size).toBe(9);
    expect(labels).toContainEqual({ id: "poi:exit:1", kind: "exit", x: -59.9, y: 211.96, ja: "地上出口（北側）", en: "Street exit · north" });
    for (const a of labels) {
      expect(a.ja + a.en).not.toMatch(/poi:|\d番出口|(?:exit|gate)\s*\d/i);
      if (a.kind === "gate") {
        expect(a.ja).toContain("付近");
        expect(a.en).toContain("gate area");
      }
    }
  });

  it("does not borrow nearby, hidden, unconnected, approximate, duplicate or other-station labels", () => {
    const p = plan(ik), good = p.points.find(a => a.id === "exit-22")!;
    p.points = [good, good, { ...good, kind: "gate" }, { ...good, x: Infinity },
      { kind: "gate", id: "tobu-central-gate-2", x: -60, y: 82 },
      { ...good, id: "exit-20b" }, { ...good, id: "exit-24" }, { ...good, id: "shop-ikb-seibu-001261" },
      { ...good, id: "exit-25" }, { ...good, id: "poi:exit:1" }];
    expect(surveyCaptions(ik, p).map(a => a.id)).toEqual(["exit-22"]);
    expect(surveyCaptions(sj, p)).toEqual([]);
    expect(surveyCaptions({ ...ik, station: { ...ik.station, synthetic: true } }, p)).toEqual([]);
    expect(surveyCaptions({ ...ik, pois: ik.pois.map(a => a.id === good.id ? { ...a, approximatePosition: {
      east: good.x, north: good.y, uncertaintyM: 4, method: "fixture", navigationUse: "NOT_FOR_ROUTING", floor: "UNVERIFIED",
    } } : a) }, p)).toEqual([]);
    const hidden: StationBundle = { ...sj, sources: sj.sources.map(s => s.id === "mlit-hokonavi-e27-stationmap" ? { ...s, notes: "[preview]" } : s) };
    expect(surveyCaptions(hidden, plan(sj))).toEqual([]);
  });
});

type Box = [number, number, number, number];
function canvas() {
  const boxes: Box[] = [], ink: Array<[string, number, number]> = [];
  let depth = 0;
  const ctx = {
    save() { depth++; }, restore() { depth--; }, beginPath() {}, stroke() {}, fill() {},
    measureText(t: string) { return { width: [...t].length * 8 }; },
    roundRect(x: number, y: number, w: number, h: number) { boxes.push([x, y, x + w, y + h]); },
    fillText(t: string, x: number, y: number) { ink.push([t, x, y]); },
  } as unknown as CanvasRenderingContext2D;
  return { ctx, ink, boxes, depth: () => depth };
}
const dot = (kind: SurveyCaption["kind"], x: number, y: number, en: string): SurveyCaption =>
  ({ id: en, kind, x, y, en, ja: "和 " + en });
const view = { cx: 0, cy: 0, s: 2 };

describe("screen-space survey captions", () => {
  it("draws landmarks first on the overview, adds intact exit names on zoom, and respects north-up projection", () => {
    const dots = [dot("exit", 0, -54, "Exit 20a (top step)"), dot("gate", -32, 55, "Gate"), dot("roof", 91, -43, "Roof")];
    const far = canvas(), near = canvas(), reordered = canvas();
    drawSurveyText(far.ctx, dots, { ...view, s: .5 }, 600, 360, "en", []);
    expect(far.ink.map(t => t[0])).toEqual(["Gate", "Roof"]);
    drawSurveyText(near.ctx, dots, view, 600, 360, "ja", []);
    drawSurveyText(reordered.ctx, [...dots].reverse(), view, 600, 360, "ja", []);
    expect(near.ink).toEqual(reordered.ink);
    expect(near.ink.map(t => t[0])).toEqual(["和 Gate", "和 Roof", "和 Exit 20a (top step)"]);
    expect(near.ink[0]![2]).toBeLessThan(100);
    expect(near.ink[1]![2]).toBeGreaterThan(230);
    expect(near.depth()).toBe(0);
  });

  it("never covers another point, a label or reserved controls, even for a dense cluster", () => {
    const reserve: Box[] = [[142, 95, 260, 143], [328, 160, 400, 300]];
    const pts = [dot("gate", 0, 0, "Central"), dot("exit", 12, 0, "Exit 11"), dot("exit", -29, -15, "Exit 12"),
      dot("foot", -61, 22, "Exit 4 (stair foot)"), dot("roof", 80, -20, "Under controls")];
    const c = canvas();
    drawSurveyText(c.ctx, pts, view, 400, 300, "en", reserve);
    expect(c.ink[0]![0]).toBe("Central");
    expect(c.ink.map(t => t[0])).not.toContain("Under controls");
    expect(c.boxes.length).toBeGreaterThan(1);
    for (const [i, [l, t, r, b]] of c.boxes.entries()) {
      expect(l > 0 && t > 0 && r < 400 && b < 300).toBe(true);
      for (const [x, y, x2, y2] of [...reserve, ...c.boxes.slice(0, i)]) expect(r < x || l > x2 || b < y || t > y2).toBe(true);
      for (const p of pts) {
        const x = 200 + p.x * view.s, y = 150 - p.y * view.s;
        expect(r < x - 4 || l > x + 4 || b < y - 4 || t > y + 4).toBe(true);
      }
    }
  });

  it("skips offscreen or invalid points, bad views and names that do not fit instead of abbreviating", () => {
    const c = canvas(), valid = dot("roof", 0, 0, "Landmark");
    drawSurveyText(c.ctx, [valid], { ...view, s: NaN }, 400, 300, "en", []);
    drawSurveyText(c.ctx, [valid], view, 400, 300, "en", [[0, 0, 400, 300]]);
    drawSurveyText(c.ctx, [dot("roof", -1000, 0, "Far"), dot("exit", NaN, 0, "Bad"), dot("exit", 0, 0, "X".repeat(100))], view, 400, 300, "en", []);
    expect(c.ink).toEqual([]);
    expect(c.depth()).toBe(0);
  });
});
