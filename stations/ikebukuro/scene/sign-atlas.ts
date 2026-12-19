// Pure layout and packing for the overhead sign atlas (no DOM, no three.js); signs.ts paints and draws with it.
// A face is cut into runs, one per arrow block: the first run carries the left edge pad, a later run starts with
// its divider, the last run carries the right edge pad. Runs with the same key (theme and drawn content) share one
// atlas slot, so a block repeated on many signs costs its texels once; each face still shows every run at its own
// place and size, painted at the face's density. Below full resolution a run is also cut after its lead (arrow
// and caption), so the lead's texels are stored once for every run that starts the same way (2026-12-17 JST).

/** A run in its face: start and width (face px) and the key of what it paints. */
export interface Run { key: string; x: number; w: number }
/** A run as drawn on a face: face px range [x0, x1] and the share of the run canvas it shows, from the left. */
export interface Span { key: string; x0: number; x1: number; u: number }
export interface Slot { page: number; x: number; y: number; w: number; h: number }

/** Run canvas width (px): one spare panel column, so the last run can absorb the face's whole-px rounding unstretched. */
export const runCanvasPx = (w: number) => Math.ceil(w) + 1;

/** Cut a face's blocks (key and painted width, a later block including its divider) into runs, folding in the edge pads. */
export function cutRuns(blocks: { key: string; w: number }[], pad: number): Run[] {
  let x = 0;
  return blocks.map((b, i) => {
    const first = i === 0, last = i === blocks.length - 1;
    const run = { key: `${first ? "<" : ""}${last ? ">" : ""}|${b.key}`, x, w: (first ? pad : 0) + b.w + (last ? pad : 0) };
    x += run.w;
    return run;
  });
}

/** Quads of a face `facePx` wide (whole px, already clipped to the page): runs tile [0, facePx] edge to edge with
 *  shared boundaries; the last run ends at facePx, and anything past a clip is not shown, as with one canvas per face. */
export function faceSpans(runs: Run[], facePx: number): Span[] {
  const spans: Span[] = [];
  runs.forEach((r, i) => {
    const x1 = Math.min(facePx, runs[i + 1]?.x ?? facePx);
    if (r.x < x1) spans.push({ key: r.key, x0: r.x, x1, u: Math.min(1, (x1 - r.x) / runCanvasPx(r.w)) });
  });
  return spans;
}

/** A leading block and its single-block twin paint from the same left edge. The twin
 *  continues with empty panel and top rule, so a short span can end inside that pad.
 *  Keep the full canvas, its gutters and the original face coordinates. Skip any
 *  twin that would have to be squeezed to fit the GPU's page width. */
export function sharePaddedRuns(runs: Map<string, Run>, spans: Span[], pad: number, maxCanvasPx: number) {
  const shared = new Map<string, Run>();
  for (const [key, run] of runs) {
    if (!key.startsWith("<|")) continue; // a later block starts with a divider
    const full = runs.get("<>" + key.slice(1));
    if (!full || full.w !== run.w + pad || runCanvasPx(full.w) > maxCanvasPx) continue;
    shared.set(key, full);
    runs.delete(key);
  }
  for (const s of spans) {
    const full = shared.get(s.key);
    if (!full) continue;
    s.key = full.key;
    s.u = (s.x1 - s.x0) / runCanvasPx(full.w);
  }
}

/** Run canvas column where a block's lead (divider, arrow, 出口 / Exit caption) gives way to its items, `xs` px in.
 *  It sits mid-way in blank panel. The caption's part ends 18 px past its ink, and a badge may start at the part
 *  edge, so the cut is 9-10 px before xs. A left or right arrow's ink ends 2.5 px before its part edge (0.31 h +
 *  0.29 h of 0.62 h), and a gate's or place's ink starts 14 px past it, so the cut is 5-6 px after xs. Either way the
 *  nearest ink is at least 7 px away. */
export const leadCut = (xs: number, caption: boolean) => Math.floor(xs) + (caption ? -9 : 6);

/** On the phone tier Canvas 2D downsamples from a whole run. Even when two heads
 *  have identical pixels, a full source canvas of odd width can round differently
 *  from an even one. Key on the painted canvas, including its spare column. */
export const leadSlotKey = (art: string, runWidth: number) => `^${runCanvasPx(runWidth) % 2}:${art}`;

/** Draw a span as two quads: the run canvas head [0, s), which runs with the same lead share, and its tail [s, px).
 *  Face px still map one to one onto canvas columns from the span's start, so the quads sample the same columns
 *  the whole span did. A span that ends inside the head keeps only the head. */
export function splitSpan(span: Span, s: number, px: number, head: string): Span[] {
  if (s <= 0 || s >= px) return [span];
  const cut = Math.min(span.x1, span.x0 + s);
  const out = [{ key: head, x0: span.x0, x1: cut, u: (cut - span.x0) / s }];
  if (span.x1 > cut) out.push({ key: span.key, x0: cut, x1: span.x1, u: (span.x1 - cut) / (px - s) });
  return out;
}

/** First-fit-decreasing shelf packing of equal-height items into pages `side` px wide. Widest first, each item goes
 *  to the first shelf with room (tails of earlier shelves fill up), else a new shelf; `heights` caps each page's
 *  height in turn (the last cap repeats), a capped page keeping its last shelf's bottom gutter inside it. Pages
 *  are power-of-two tall; a one-shelf page also narrows. Zero items give one empty 64 x gutter page, as before. */
export function packShelves(dims: { w: number; h: number }[], side: number, gutter: number, heights?: number[]) {
  const rowH = dims[0] ? dims[0].h + gutter : 0;
  const cap = (pi: number) => (heights ? Math.min(side, heights[Math.min(pi, heights.length - 1)]!) : side);
  const rowsOn = (pi: number) => Math.max(1, Math.floor((heights ? cap(pi) - gutter : side) / Math.max(1, rowH)));
  const ends: number[] = [], at: { page: number; row: number }[] = [], rowsUsed = [0];
  const slots: Slot[] = new Array(dims.length);
  const order = dims.map((_, i) => i).sort((p, q) => dims[q]!.w - dims[p]!.w || p - q);
  for (const i of order) {
    const d = dims[i]!;
    let r = ends.findIndex((x) => x + d.w + gutter <= side);
    if (r < 0) {
      const last = at[at.length - 1];
      const next = !last ? { page: 0, row: 0 } : last.row + 1 < rowsOn(last.page) ? { page: last.page, row: last.row + 1 } : { page: last.page + 1, row: 0 };
      at.push(next);
      rowsUsed[next.page] = next.row + 1;
      r = ends.push(gutter) - 1;
    }
    slots[i] = { page: at[r]!.page, x: ends[r]!, y: gutter + at[r]!.row * rowH, ...d };
    ends[r]! += d.w + gutter;
  }
  const pow2 = (n: number) => 2 ** Math.ceil(Math.log2(n));
  const pages = rowsUsed.map((rows, pi) => ({
    w: rows > 1 ? side : pow2(Math.max(64, ...slots.filter((s) => s.page === pi).map((s) => s.x + s.w + gutter))),
    h: Math.min(cap(pi), pow2(gutter + rows * rowH)),
  }));
  return { slots, pages, rowsUsed, rowsPerPage: rowsUsed.map((_, pi) => rowsOn(pi)), rowH };
}
