// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
// Survey roof plan (2026-12-17 JST): an optional, north-up building silhouette for the 2D Area map, taken once
// from the caller's scene.surveyCity() copy in local ENU (x = X east, y = -Z north) metres. Context only: never
// a map of paths, entrances or exact footprints. Walls (near-vertical faces) are dropped; every other face is
// projected, oriented counter-clockwise and its shared edges cancelled, so only outlines remain, courtyards
// included. Opaque tones are painted low to high roof, each over its own rim, so no inner edge ever shows.
import type { BufferGeometry } from "three";
import { readLandmarks, type Landmark } from "./roofLabels.ts";

export type RoofBox = { x0: number; y0: number; x1: number; y1: number };
/** Closed outlines of whole bbox-overlap clusters (holes always travel with their outer rings). */
export type RoofTile = { readonly box: RoofBox; readonly xy: Float32Array; readonly starts: Uint32Array };
export type SurveyRoofPlan = {
  readonly station: "ikebukuro" | "shinjuku";
  readonly box: RoofBox;
  /** Shinjuku: exactly readLandmarks(geometry) for a separate label overlay. Ikebukuro: always empty. */
  readonly landmarks: readonly Landmark[];
  /** Non-wall triangles kept. */
  readonly triangles: number;
  /** Tone layers, lowest roofs first. */
  readonly layers: readonly (readonly RoofTile[])[];
};

const STEEP = 0.1;                 // |normal.y| below 10 % of |normal| (steeper than ~84°) is a wall
const RISE = [12, 30, 60];         // metres above the lowest vertex: tone breaks, a depth cue only
const TILE = 120, MAX_V = 3e6, FAR = 2e4, OFF = 2e6, SPAN = 4e6 + 1; // metres, vertices, metres, cm, cm
const cm = (v: number) => Math.round(v * 100) + 0; // + 0 folds -0
const C = { fill: ["#0e1c25", "#12232d", "#162a35", "#1b323e"], rim: "rgba(110,165,180,0.42)", rimPx: 1.6 };

/** null for any unknown station, foreign or malformed geometry, or nothing left to draw. */
export function surveyRoofPlan(geometry: BufferGeometry, station: "ikebukuro" | "shinjuku"): SurveyRoofPlan | null {
  if ((station !== "ikebukuro" && station !== "shinjuku") || !geometry?.isBufferGeometry || geometry.index) return null;
  const u = geometry.userData ?? {}, p = geometry.getAttribute("position") as { array?: ArrayLike<number>; itemSize?: number; count?: number } | undefined;
  // The Shinjuku producer marks its copy partial, unmeasurable and labelled; Ikebukuro's carries no labels.
  if (station === "shinjuku" ? !(u.coverage === "partial" && u.measurable === false && typeof u.source === "string" && Array.isArray(u.surveyLandmarks))
    : "surveyLandmarks" in u) return null;
  const a = p?.array, n = p?.count ?? 0, r = geometry.drawRange;
  if (!(a instanceof Float32Array || a instanceof Float64Array) || p!.itemSize !== 3 || a.length !== n * 3 || !n || n % 3 || n > MAX_V || r.start !== 0 || r.count < n) return null;
  let floor = Infinity;
  for (let i = 0; i < a.length; i += 3) {
    const x = a[i]!, y = a[i + 1]!, z = a[i + 2]!;
    if (!(Math.abs(x) <= FAR && Math.abs(y) <= FAR && Math.abs(z) <= FAR)) return null; // also rejects NaN
    floor = Math.min(floor, y);
  }

  // Shared vertex ids on a 1 cm grid; one signed edge multiset per tone.
  const ids = new Map<number, number>(), qx: number[] = [], qy: number[] = [];
  const id = (x: number, y: number) => {
    const k = (x + OFF) * SPAN + y + OFF;
    let v = ids.get(k);
    if (v === undefined) { ids.set(k, v = qx.length); qx.push(x); qy.push(y); }
    return v;
  };
  const edges = RISE.concat(0).map(() => new Map<number, number>());
  const add = (m: Map<number, number>, s: number, t: number) => {
    const back = t * n + s, c = m.get(back);
    if (c) { if (c > 1) m.set(back, c - 1); else m.delete(back); } else m.set(s * n + t, (m.get(s * n + t) ?? 0) + 1);
  };
  let kept = 0;
  for (let i = 0; i < a.length; i += 9) {
    const ax = a[i]!, ay = -a[i + 2]!, ux = a[i + 3]! - ax, uy = -a[i + 5]! - ay, uz = a[i + 4]! - a[i + 1]!;
    const vx = a[i + 6]! - ax, vy = -a[i + 8]! - ay, vz = a[i + 7]! - a[i + 1]!;
    const up = ux * vy - uy * vx, len = Math.hypot(up, uy * vz - uz * vy, uz * vx - ux * vz);
    if (!(Math.abs(up) >= STEEP * len) || !len) continue;
    kept++;
    const x0 = cm(a[i]!), y0 = cm(-a[i + 2]!), x1 = cm(a[i + 3]!), y1 = cm(-a[i + 5]!), x2 = cm(a[i + 6]!), y2 = cm(-a[i + 8]!);
    // A collapsed corner adds nothing but a self-loop; a collinear sliver stays so its chord still cancels.
    if ((x0 === x1 && y0 === y1) || (x1 === x2 && y1 === y2) || (x2 === x0 && y2 === y0)) continue;
    // Snapping to centimetres can flatten a thin real triangle. Keep the original winding
    // in that case, or its internal edges will reinforce their neighbours instead of cancelling.
    const cross = (x1 - x0) * (y2 - y0) - (y1 - y0) * (x2 - x0) || up;
    const top = Math.max(a[i + 1]!, a[i + 4]!, a[i + 7]!) - floor;
    let tone = 0;
    while (tone < RISE.length && top >= RISE[tone]!) tone++;
    const m = edges[tone]!, s = id(x0, y0), b = id(x1, y1), c = id(x2, y2), t = cross > 0 ? b : c, w = cross > 0 ? c : b;
    add(m, s, t); add(m, t, w); add(m, w, s);
  }

  const box: RoofBox = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity }, layers: RoofTile[][] = [];
  for (const m of edges) {
    // Every vertex keeps in = out, so each walk returns to its start: closed loops with the original winding.
    const out = new Map<number, number[]>();
    for (const [k, c] of m) { const s = Math.floor(k / n), list = out.get(s) ?? []; for (let j = 0; j < c; j++) list.push(k - s * n); out.set(s, list); }
    const loops: { pts: number[]; b: RoofBox }[] = [];
    for (const [start, list] of out) while (list.length) {
      const pts = [start], b = { x0: qx[start]!, y0: qy[start]!, x1: qx[start]!, y1: qy[start]! };
      for (let v = list.pop()!; v !== start; ) {
        pts.push(v);
        b.x0 = Math.min(b.x0, qx[v]!); b.y0 = Math.min(b.y0, qy[v]!); b.x1 = Math.max(b.x1, qx[v]!); b.y1 = Math.max(b.y1, qy[v]!);
        const next = out.get(v)?.pop();
        if (next === undefined) return null; // unbalanced: cannot happen for whole triangles
        v = next;
      }
      if (pts.length > 2) loops.push({ pts, b });
    }
    // Union loops whose boxes touch; a point's winding only depends on loops whose boxes contain it.
    const root = loops.map((_, i) => i), find = (i: number): number => root[i] === i ? i : (root[i] = find(root[i]!));
    const order = root.slice().sort((i, j) => loops[i]!.b.x0 - loops[j]!.b.x0);
    order.forEach((i, o) => {
      const bi = loops[i]!.b;
      for (let k = o + 1; k < order.length && loops[order[k]!]!.b.x0 <= bi.x1; k++) {
        const bj = loops[order[k]!]!.b;
        if (bj.y0 <= bi.y1 && bj.y1 >= bi.y0) root[find(i)] = find(order[k]!);
      }
    });
    const clusters = new Map<number, number[]>();
    loops.forEach((_, i) => { const c = clusters.get(find(i)) ?? []; c.push(i); clusters.set(find(i), c); });
    const tiles = new Map<string, { b: RoofBox; ls: number[] }>();
    for (const c of clusters.values()) {
      const b = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
      for (const i of c) { const l = loops[i]!.b; b.x0 = Math.min(b.x0, l.x0); b.y0 = Math.min(b.y0, l.y0); b.x1 = Math.max(b.x1, l.x1); b.y1 = Math.max(b.y1, l.y1); }
      const key = `${Math.floor((b.x0 + b.x1) / 200 / TILE)},${Math.floor((b.y0 + b.y1) / 200 / TILE)}`, t = tiles.get(key) ?? { b: { ...b }, ls: [] };
      t.b.x0 = Math.min(t.b.x0, b.x0); t.b.y0 = Math.min(t.b.y0, b.y0); t.b.x1 = Math.max(t.b.x1, b.x1); t.b.y1 = Math.max(t.b.y1, b.y1);
      t.ls.push(...c); tiles.set(key, t);
    }
    layers.push([...tiles.values()].map(({ b, ls }) => {
      const xy = new Float32Array(ls.reduce((s, i) => s + loops[i]!.pts.length * 2, 0)), starts = new Uint32Array(ls.length + 1);
      let o = 0;
      ls.forEach((i, j) => { starts[j] = o / 2; for (const v of loops[i]!.pts) { xy[o++] = qx[v]! / 100; xy[o++] = qy[v]! / 100; } });
      starts[ls.length] = o / 2;
      const tb = { x0: b.x0 / 100, y0: b.y0 / 100, x1: b.x1 / 100, y1: b.y1 / 100 };
      box.x0 = Math.min(box.x0, tb.x0); box.y0 = Math.min(box.y0, tb.y0); box.x1 = Math.max(box.x1, tb.x1); box.y1 = Math.max(box.y1, tb.y1);
      return Object.freeze({ box: tb, xy, starts });
    }));
  }
  if (!kept || !layers.some(l => l.length)) return null;
  const landmarks = Object.freeze(station === "shinjuku" ? readLandmarks(geometry).map(l => Object.freeze(l)) : []);
  return Object.freeze({ station, box, landmarks, triangles: kept, layers: Object.freeze(layers.map(l => Object.freeze(l))) });
}

type Pen = { moveTo(x: number, y: number): void; lineTo(x: number, y: number): void; closePath(): void };
function trace(pen: Pen, { xy, starts }: RoofTile) {
  for (let j = 0; j + 1 < starts.length; j++) {
    const s = starts[j]!, e = starts[j + 1]!;
    pen.moveTo(xy[2 * s]!, xy[2 * s + 1]!);
    for (let k = s + 1; k < e; k++) pen.lineTo(xy[2 * k]!, xy[2 * k + 1]!);
    pen.closePath();
  }
}
const paths = new WeakMap<RoofTile, Path2D>();

/**
 * Paint the silhouettes behind everything else. ctx is already scaled to CSS px (DPR set by the caller);
 * view is centre in metres and CSS px per metre. Path2D objects are built once per tile and reused; only
 * tiles meeting the viewport are touched. No text, no state left behind.
 */
export function drawSurveyRoofs(ctx: CanvasRenderingContext2D, plan: SurveyRoofPlan, view: { cx: number; cy: number; s: number }, width: number, height: number): void {
  const { cx, cy, s } = view;
  if (!(s > 0) || !Number.isFinite(cx + cy + s) || !(width > 0 && height > 0)) return;
  const pad = C.rimPx / s, x0 = cx - width / 2 / s - pad, x1 = cx + width / 2 / s + pad, y0 = cy - height / 2 / s - pad, y1 = cy + height / 2 / s + pad;
  const seen = (b: RoofBox) => b.x1 >= x0 && b.x0 <= x1 && b.y1 >= y0 && b.y0 <= y1;
  if (!seen(plan.box)) return;
  const shared = typeof Path2D === "function";
  const use = (t: RoofTile, draw: (p?: Path2D) => void) => {
    if (!seen(t.box)) return;
    if (!shared) { ctx.beginPath(); trace(ctx, t); return draw(); }
    let p = paths.get(t);
    if (!p) { trace(p = new Path2D(), t); paths.set(t, p); }
    draw(p);
  };
  ctx.save();
  ctx.transform(s, 0, 0, -s, width / 2 - cx * s, height / 2 + cy * s);
  ctx.lineJoin = "round";
  ctx.lineWidth = C.rimPx / s;
  ctx.strokeStyle = C.rim;
  plan.layers.forEach((tiles, i) => {
    // All rims of a tone, then all its fills: the opaque fill hides every inner half and any inner edge.
    for (const t of tiles) use(t, p => p ? ctx.stroke(p) : ctx.stroke());
    ctx.fillStyle = C.fill[Math.min(i, C.fill.length - 1)]!;
    for (const t of tiles) use(t, p => p ? ctx.fill(p, "nonzero") : ctx.fill("nonzero"));
  });
  ctx.restore();
}
