// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
// 2026-12-17 JST: the roof plan keeps only real outlines and voids, fails closed, and redraws from cached paths.
import { readFile } from "node:fs/promises";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { glbPrimitivePlugin } from "@gteki/scene-api";
import surface from "../../../../stations/shinjuku/data/surface.json" with { type: "json" };
import extra from "../../../../stations/shinjuku/data/survey-city.json" with { type: "json" };
import { surveyCity as shinjukuCity } from "../../../../stations/shinjuku/scene/surveyCity.ts";
import { CONTEXT_GLB } from "../../../../stations/ikebukuro/scene/context.ts";
import { removeLandmarkContext } from "../../../../stations/ikebukuro/scene/landmarks.ts";
import { surveyCity as ikebukuroCity } from "../../../../stations/ikebukuro/scene/surveyCity.ts";
import { readLandmarks } from "./roofLabels.ts";
import { drawSurveyRoofs, surveyRoofPlan, type RoofTile, type SurveyRoofPlan } from "./surveyRoofPlan.ts";

const SJ = { source: "https://example.invalid/plateau", coverage: "partial", measurable: false, surveyLandmarks: [] as unknown[] };
const geo = (xyz: number[] | Float32Array, userData: object = {}) => {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(xyz instanceof Float32Array ? xyz : new Float32Array(xyz), 3));
  g.userData = { ...userData };
  return g;
};
// Axis-aligned prism in (E, N) metres from TP lo to hi as (E, TP, -N): 2 roof, 2 base and 8 wall triangles.
function prism(x0: number, y0: number, x1: number, y1: number, lo: number, hi: number): number[] {
  const c = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]] as const, out: number[] = [];
  const P = (i: number, z: number) => [c[i % 4]![0], z, -c[i % 4]![1]], tri = (...v: number[][]) => v.forEach(p => out.push(...p));
  tri(P(0, hi), P(1, hi), P(2, hi)); tri(P(0, hi), P(2, hi), P(3, hi));
  tri(P(0, lo), P(2, lo), P(1, lo)); tri(P(0, lo), P(3, lo), P(2, lo));
  for (let i = 0; i < 4; i++) { tri(P(i, lo), P(i + 1, lo), P(i + 1, hi)); tri(P(i, lo), P(i + 1, hi), P(i, hi)); }
  return out;
}
function court(hi = 8, station: "ikebukuro" | "shinjuku" = "ikebukuro") {
  const shape = new THREE.Shape().moveTo(0, 0).lineTo(40, 0).lineTo(40, 40).lineTo(0, 40);
  shape.holes.push(new THREE.Path().moveTo(15, 15).lineTo(15, 25).lineTo(25, 25).lineTo(25, 15));
  const g = new THREE.ExtrudeGeometry(shape, { depth: hi, bevelEnabled: false }).rotateX(-Math.PI / 2).translate(0, 35, 0);
  g.deleteAttribute("normal"); g.deleteAttribute("uv");
  if (station === "shinjuku") g.userData = { ...SJ };
  return g;
}
const loops = (t: RoofTile) => Array.from({ length: t.starts.length - 1 }, (_, j) => {
  const pts: [number, number][] = [];
  for (let k = t.starts[j]!; k < t.starts[j + 1]!; k++) pts.push([t.xy[2 * k]!, t.xy[2 * k + 1]!]);
  return pts;
});
// Nonzero winding number of every outline of the plan (all tones) at (x, y).
function winding(plan: SurveyRoofPlan, x: number, y: number, tone?: number) {
  let w = 0;
  plan.layers.forEach((tiles, i) => { if (tone === undefined || tone === i) for (const t of tiles) for (const pts of loops(t)) pts.forEach(([ax, ay], k) => {
    const [bx, by] = pts[(k + 1) % pts.length]!, s = (bx - ax) * (y - ay) - (x - ax) * (by - ay);
    if (ay <= y && by > y && s > 0) w++; else if (ay > y && by <= y && s < 0) w--;
  }); });
  return w;
}
const segments = (plan: SurveyRoofPlan) => plan.layers.flat().flatMap(t => loops(t).flatMap(pts => pts.map((p, k) => [p, pts[(k + 1) % pts.length]!] as const)));

class FakePath { static made = 0; ops: unknown[][] = []; constructor() { FakePath.made++; } moveTo(...a: number[]) { this.ops.push(["M", ...a]); } lineTo(...a: number[]) { this.ops.push(["L", ...a]); } closePath() { this.ops.push(["Z"]); } }
function fakeCtx() {
  const calls: unknown[][] = [], rec = (name: string) => (...a: unknown[]) => { calls.push([name, ...a]); };
  const ctx: Record<string, unknown> = { calls };
  for (const k of ["save", "restore", "transform", "stroke", "beginPath", "moveTo", "lineTo", "closePath"]) ctx[k] = rec(k);
  ctx.fill = (...a: unknown[]) => calls.push(["fill", ctx.fillStyle, ...a]);
  return ctx as unknown as CanvasRenderingContext2D & { calls: unknown[][]; fillStyle: string };
}

describe("synthetic geometry", () => {
  it("keeps the outer edge and the courtyard void, never triangulation lines or walls", () => {
    const plan = surveyRoofPlan(court(), "ikebukuro")!;
    expect(plan.station).toBe("ikebukuro");
    expect(plan.landmarks).toEqual([]);
    expect(plan.box).toEqual({ x0: 0, y0: 0, x1: 40, y1: 40 });
    expect(plan.triangles).toBe(16); // 8 roof + 8 base; all wall quads dropped
    expect(winding(plan, 5, 5)).toBeGreaterThan(0);
    expect(winding(plan, 20, 20)).toBe(0); // the court stays open
    expect(winding(plan, 41, 20)).toBe(0);
    for (const [[ax, ay], [bx, by]] of segments(plan)) {
      // Every remaining segment runs along a ring side: the outer square or the court square.
      expect((ax === bx && [0, 40, 15, 25].includes(ax)) || (ay === by && [0, 40, 15, 25].includes(ay))).toBe(true);
    }
    expect(segments(plan)).toHaveLength(16); // 8 ring sides × roof and base
  });

  it("paints by roof height so a tower sits over its podium", () => {
    const plan = surveyRoofPlan(geo([...prism(0, 0, 40, 40, 30, 38), ...prism(15, 15, 25, 25, 30, 110)]), "ikebukuro")!;
    expect(plan.layers.map(l => l.length)).toEqual([1, 0, 0, 1]);
    expect(winding(plan, 20, 20, 3)).toBe(1);
    expect(winding(plan, 5, 5, 3)).toBe(0);
    expect(winding(plan, 20, 20, 0)).toBeGreaterThan(0); // the podium base under the tower, hidden by order
  });

  it("drops vertical and near-vertical faces", () => {
    const wall = [0, 30, 0, 10, 30, 0, 10, 40, 0, 0, 30, 0, 10, 40, 0, 0, 40, 0];
    expect(surveyRoofPlan(geo(wall), "ikebukuro")).toBeNull();
    const lean = Math.tan(5 * Math.PI / 180) * 10; // 85°
    expect(surveyRoofPlan(geo([0, 30, 0, 10, 30, 0, 10, 40, -lean]), "ikebukuro")).toBeNull();
    expect(surveyRoofPlan(geo([0, 30, 0, 10, 30, 0, 10, 31, -10]), "ikebukuro")).not.toBeNull();
  });

  it("fails closed on foreign stations, malformed positions and producer mismatch", () => {
    const ok = prism(0, 0, 10, 10, 30, 40);
    expect(surveyRoofPlan(geo(ok), "yamanote" as never)).toBeNull();
    expect(surveyRoofPlan(null as never, "ikebukuro")).toBeNull();
    for (const bad of [NaN, Infinity, 3e4]) { const a = ok.slice(); a[7] = bad; expect(surveyRoofPlan(geo(a), "ikebukuro")).toBeNull(); }
    expect(surveyRoofPlan(geo(ok.slice(0, -3)), "ikebukuro")).toBeNull();
    const indexed = geo(ok); indexed.setIndex([0, 1, 2]);
    expect(surveyRoofPlan(indexed, "ikebukuro")).toBeNull();
    const ints = new THREE.BufferGeometry(); ints.setAttribute("position", new THREE.BufferAttribute(new Int16Array(ok), 3));
    expect(surveyRoofPlan(ints, "ikebukuro")).toBeNull();
    const partial = geo(ok); partial.setDrawRange(0, 9);
    expect(surveyRoofPlan(partial, "ikebukuro")).toBeNull();
    expect(surveyRoofPlan(new THREE.BufferGeometry(), "ikebukuro")).toBeNull();
    expect(surveyRoofPlan(geo(ok, { surveyLandmarks: [] }), "ikebukuro")).toBeNull();
    expect(surveyRoofPlan(geo(ok), "shinjuku")).toBeNull();
    expect(surveyRoofPlan(geo(ok, { ...SJ, measurable: true }), "shinjuku")).toBeNull();
    expect(surveyRoofPlan(geo(ok, SJ), "shinjuku")).not.toBeNull();
  });

  it("attaches exactly readLandmarks for Shinjuku and none for Ikebukuro", () => {
    const marks = [{ id: "a", e: 5, n: 5, tp: 40, ja: "甲", en: "A" }, { id: "a", e: 1, n: 1, tp: 1, ja: "x", en: "x" }, { id: "b", e: NaN, n: 0, tp: 0, ja: "乙", en: "B" }];
    const g = geo(prism(0, 0, 10, 10, 30, 40), { ...SJ, surveyLandmarks: marks });
    const plan = surveyRoofPlan(g, "shinjuku")!;
    expect(plan.landmarks).toEqual(readLandmarks(g));
    expect(plan.landmarks.map(l => l.id)).toEqual(["a"]);
    expect(surveyRoofPlan(geo(prism(0, 0, 10, 10, 30, 40)), "ikebukuro")!.landmarks).toEqual([]);
  });

  it("is detached from the caller's geometry", () => {
    const g = court(), plan = surveyRoofPlan(g, "ikebukuro")!, before = plan.layers.flat().map(t => Array.from(t.xy));
    (g.getAttribute("position").array as Float32Array).fill(0);
    g.dispose();
    expect(plan.layers.flat().map(t => Array.from(t.xy))).toEqual(before);
    expect(JSON.stringify(Object.keys(plan))).not.toContain("geometry");
  });
});

describe("drawing", () => {
  beforeEach(() => { FakePath.made = 0; vi.stubGlobal("Path2D", FakePath); });
  afterEach(() => vi.unstubAllGlobals());
  const twoSites = () => surveyRoofPlan(geo([...prism(0, 0, 40, 40, 30, 38), ...prism(1000, 0, 1040, 40, 30, 38)]), "ikebukuro")!;

  it("draws north-up in metres inside save/restore, rims before fills, culled, from reused paths", () => {
    const plan = twoSites(), ctx = fakeCtx(), view = { cx: 20, cy: 20, s: 4 };
    drawSurveyRoofs(ctx, plan, view, 400, 300);
    const names = ctx.calls.map(c => c[0]);
    expect(names[0]).toBe("save");
    expect(ctx.calls[1]).toEqual(["transform", 4, 0, 0, -4, 200 - 80, 150 + 80]);
    expect(names.at(-1)).toBe("restore");
    expect(names.filter(n => n === "stroke")).toHaveLength(1); // the far site is culled
    expect(names.filter(n => n === "fill")).toHaveLength(1);
    expect(names.indexOf("stroke")).toBeLessThan(names.indexOf("fill"));
    expect(ctx.calls.find(c => c[0] === "fill")!.at(-1)).toBe("nonzero");
    expect(FakePath.made).toBe(1);
    const first = ctx.calls.find(c => c[0] === "fill")![2];
    drawSurveyRoofs(ctx, plan, { cx: 22, cy: 18, s: 5 }, 400, 300);
    expect(FakePath.made).toBe(1);
    expect(ctx.calls.filter(c => c[0] === "fill").at(-1)![2]).toBe(first);
    const ops = (first as FakePath).ops;
    expect(ops.filter(o => o[0] === "Z")).toHaveLength(2); // roof + base outlines only
  });

  it("paints lower tones first and does nothing off screen or for a bad view", () => {
    const plan = surveyRoofPlan(geo([...prism(0, 0, 40, 40, 30, 38), ...prism(15, 15, 25, 25, 30, 110)]), "ikebukuro")!, ctx = fakeCtx();
    drawSurveyRoofs(ctx, plan, { cx: 20, cy: 20, s: 2 }, 200, 200);
    const fills = ctx.calls.filter(c => c[0] === "fill").map(c => c[1] as string);
    expect(fills).toHaveLength(2);
    expect(fills[0]).not.toBe(fills[1]);
    for (const v of [{ cx: 5000, cy: 0, s: 2 }, { cx: 0, cy: 0, s: 0 }, { cx: NaN, cy: 0, s: 1 }]) {
      const quiet = fakeCtx();
      drawSurveyRoofs(quiet, plan, v, 200, 200);
      expect(quiet.calls).toEqual([]);
    }
  });

  it("traces into the context when Path2D is unavailable", () => {
    vi.stubGlobal("Path2D", undefined);
    const ctx = fakeCtx();
    drawSurveyRoofs(ctx, surveyRoofPlan(court(), "ikebukuro")!, { cx: 20, cy: 20, s: 4 }, 400, 300);
    const names = ctx.calls.map(c => c[0]);
    expect(names.filter(n => n === "beginPath")).toHaveLength(2);
    expect(names.filter(n => n === "closePath")).toHaveLength(8);
    const fill = ctx.calls.find(c => c[0] === "fill")!;
    expect([fill.length, fill.at(-1)]).toEqual([3, "nonzero"]);
  });
});

describe("real producers", () => {
  it("Shinjuku: ring edges only, open courts, and labels exactly as read, inside the roofs", () => {
    const g = shinjukuCity()!, plan = surveyRoofPlan(g, "shinjuku")!;
    expect(plan).not.toBeNull();
    expect(plan.landmarks).toEqual(readLandmarks(g));
    expect(plan.landmarks.length).toBeGreaterThan(0);
    for (const l of plan.landmarks) expect(winding(plan, l.e, l.n)).toBeGreaterThan(0);
    const b = g.boundingBox!;
    expect(plan.box.x0).toBeGreaterThanOrEqual(b.min.x - 0.01); expect(plan.box.x1).toBeLessThanOrEqual(b.max.x + 0.01);
    expect(plan.box.y0).toBeGreaterThanOrEqual(-b.max.z - 0.01); expect(plan.box.y1).toBeLessThanOrEqual(-b.min.z + 0.01);
    type Part = { rings: [number, number][][] };
    const parts = [...surface.buildings, ...extra.buildings] as unknown as Part[], q = (v: number) => Math.round(Math.fround(v) * 100);
    const sides = new Set<string>();
    for (const { rings } of parts) for (const r of rings) r.forEach(([e, n], k) => {
      const [f, m] = r[(k + 1) % r.length]!, a = `${q(e)},${q(n)}`, z = `${q(f)},${q(m)}`;
      sides.add(`${a}|${z}`); sides.add(`${z}|${a}`);
    });
    const odd = segments(plan).filter(([[ax, ay], [bx, by]]) => !sides.has(`${Math.round(ax * 100)},${Math.round(ay * 100)}|${Math.round(bx * 100)},${Math.round(by * 100)}`));
    expect(odd).toEqual([]);
    const a = g.getAttribute("position").array;
    let roofs = 0;
    for (let i = 0; i < a.length; i += 9) if (a[i + 1] === a[i + 4] && a[i + 4] === a[i + 7]) roofs++;
    expect(plan.triangles).toBe(roofs); // every flat roof face, no wall face
    const courts = (surface.buildings as unknown as Part[]).filter(p => p.rings.length > 1).flatMap(p => p.rings.slice(1).map(r => {
      const s = r.slice(0, -1);
      return [s.reduce((t, p) => t + p[0], 0) / s.length, s.reduce((t, p) => t + p[1], 0) / s.length] as const;
    }));
    expect(courts.length).toBeGreaterThan(0);
    expect(courts.some(([x, y]) => winding(plan, x, y) === 0)).toBe(true);
    g.dispose();
  });

  async function load(uri: string) {
    const buf = await readFile(new URL("../../../../stations/ikebukuro/gteki/" + uri, import.meta.url));
    return (await new GLTFLoader().register(glbPrimitivePlugin).parseAsync(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), "")).scene;
  }

  it("Ikebukuro: PLATEAU plus authored landmark shells, walls dropped, never labels", async () => {
    const context = await load(CONTEXT_GLB.low);
    removeLandmarkContext(THREE, context, "low");
    const shells = await load("assets/ikebukuro_landmarks_next.glb");
    shells.name = "landmarks-next";
    for (const s of shells.children) s.name = "ctx_bldg_landmark_" + s.name;
    context.add(shells);
    const g = ikebukuroCity(context)!, plan = surveyRoofPlan(g, "ikebukuro")!;
    expect(plan).not.toBeNull();
    expect(plan.landmarks).toEqual([]);
    expect(surveyRoofPlan(g, "shinjuku")).toBeNull();
    const n = g.getAttribute("position").count / 3, b = g.boundingBox!;
    expect(plan.triangles).toBeGreaterThan(0);
    expect(plan.triangles).toBeLessThan(n);
    expect(plan.box.x0).toBeGreaterThanOrEqual(b.min.x - 0.01); expect(plan.box.x1).toBeLessThanOrEqual(b.max.x + 0.01);
    expect(plan.box.y0).toBeGreaterThanOrEqual(-b.max.z - 0.01); expect(plan.box.y1).toBeLessThanOrEqual(-b.min.z + 0.01);
    expect(plan.layers.flat().length).toBeGreaterThan(1); // more than one cull tile
    vi.stubGlobal("Path2D", FakePath);
    try {
      const ctx = fakeCtx();
      drawSurveyRoofs(ctx, plan, { cx: 0, cy: 0, s: 1 }, 640, 640);
      expect(ctx.calls.filter(c => c[0] === "fill").length).toBeGreaterThan(0);
    } finally { vi.unstubAllGlobals(); }
    g.dispose();
  });
});
