// Pure sign-atlas layout and packing (2026-12-17 JST): runs tile a face exactly, identical runs share a key,
// first-fit shelves fill ragged tails, page caps hold, and phone-tier heads split off pixel-exact. No DOM, no three.js.
import { describe, expect, it } from "vitest";
import { cutRuns, faceSpans, leadCut, leadSlotKey, packShelves, runCanvasPx, sharePaddedRuns, splitSpan } from "./sign-atlas.ts";

const G = 8, SIDE = 4096;
const overlap = (a: { x: number; y: number; w: number; h: number }, b: typeof a) =>
  a.x < b.x + b.w + G && b.x < a.x + a.w + G && a.y < b.y + b.h + G && b.y < a.y + a.h + G;

describe("cutRuns / faceSpans", () => {
  it("folds the edge pads into the first and last runs and keys a run by content and place", () => {
    const runs = cutRuns([{ key: "A", w: 300.4 }, { key: "B", w: 200.3 }, { key: "A", w: 300.4 }], 22);
    expect(runs.map((r) => r.key)).toEqual(["<|A", "|B", ">|A"]); // the same block with another pad is another run
    runs.forEach((r, i) => expect(r.w).toBeCloseTo([322.4, 200.3, 322.4][i]!, 9));
    expect(runs[1]!.x).toBe(runs[0]!.x + runs[0]!.w);
    const one = cutRuns([{ key: "A", w: 300.4 }], 22);
    expect(one.map((r) => [r.key, r.x])).toEqual([["<>|A", 0]]);
    expect(one[0]!.w).toBeCloseTo(344.4, 9);
    // The same block in the same place on two faces is one key, which is what lets them share a slot.
    expect(cutRuns([{ key: "C", w: 9 }, { key: "B", w: 1 }], 22)[1]!.key).toBe(cutRuns([{ key: "D", w: 5 }, { key: "B", w: 7 }], 22)[1]!.key);
  });

  it("tiles [0, face px] edge to edge with shared boundary values; the last run absorbs the whole-px rounding unstretched", () => {
    const runs = cutRuns([{ key: "A", w: 412.37 }, { key: "B", w: 233.91 }, { key: "C", w: 101.05 }], 22);
    const facePx = Math.ceil(412.37 + 233.91 + 101.05 + 44);
    const spans = faceSpans(runs, facePx);
    expect(spans).toHaveLength(3);
    expect(spans[0]!.x0).toBe(0);
    expect(spans.at(-1)!.x1).toBe(facePx);
    for (let i = 1; i < spans.length; i++) expect(spans[i]!.x0).toBe(spans[i - 1]!.x1); // same float: no crack
    for (const [i, s] of spans.entries()) {
      // Shown width / canvas width: a run is never stretched, and the canvas always covers the span.
      expect(s.u).toBeCloseTo((s.x1 - s.x0) / runCanvasPx(runs[i]!.w), 12);
      expect(s.u).toBeLessThanOrEqual(1);
      if (i < spans.length - 1) expect(s.x1 - s.x0).toBeCloseTo(runs[i]!.w, 9);
    }
  });

  it("shares the padded twin from the left, retaining the clip, divider and full face in either order", () => {
    const block = { key: "20c", w: 288.37 };
    const pair = cutRuns([block, { ...block, w: block.w + 34 }], 22); // same destination after a divider
    const solo = cutRuns([block], 22);
    for (const order of [[...pair, ...solo], [...solo, ...pair]]) {
      const runs = new Map(order.map(r => [r.key, r]));
      const front = faceSpans(pair, 655), back = faceSpans(solo, 333), clipped = faceSpans(pair, 180);
      const divider = { ...front[1]! }, whole = { ...back[0]! };
      const px = runCanvasPx(solo[0]!.w);
      sharePaddedRuns(runs, [...front, ...back, ...clipped], 22, px);
      expect([...runs.keys()].sort()).toEqual(["<>|20c", ">|20c"]);
      expect(front[1]).toEqual(divider);
      expect(back[0]).toEqual(whole);
      expect(front[0]!.x1).toBe(front[1]!.x0);
      for (const [span, width] of [[front[0]!, 310.37], [clipped[0]!, 180]] as const) {
        expect(span.key).toBe(whole.key);
        expect(span.x0).toBe(0);
        expect(span.x1).toBeCloseTo(width, 9);
        expect(span.u * px).toBeCloseTo(width, 9);
        expect(span.u).toBeLessThan(whole.u);
        expect(px - span.u * px).toBeGreaterThanOrEqual(22);
      }
    }
  });

  it("keeps distinct slots for a different block, inconsistent width or a twin too wide for the page", () => {
    const a = { key: "20c", w: 300 };
    const short = cutRuns([a, { key: "B", w: 120 }], 22);
    for (const [block, limit] of [[{ ...a, key: "20a" }, SIDE], [{ ...a, w: 301 }, SIDE], [a, 344]] as const) {
      const full = cutRuns([block], 22); // 300 + 2 * 22 + the spare column needs 345 px
      const runs = new Map([...short, ...full].map(r => [r.key, r]));
      const spans = faceSpans(short, 464);
      sharePaddedRuns(runs, spans, 22, limit);
      expect(runs.size).toBe(3);
      expect(spans).toEqual(faceSpans(short, 464));
    }
  });

  it("clips like one canvas per face: runs past the page clip are dropped and a straddling run is cut, not squeezed", () => {
    const runs = cutRuns([{ key: "A", w: 3000 }, { key: "B", w: 2000 }, { key: "C", w: 500 }], 22);
    const spans = faceSpans(runs, 4080);
    expect(spans.map((s) => s.key)).toEqual(["<|A", "|B"]);
    expect(spans[1]!.x1).toBe(4080);
    expect(spans[1]!.u).toBeCloseTo((4080 - 3022) / runCanvasPx(2000), 12);
  });
});

describe("splitSpan / leadCut (phone tier heads)", () => {
  const runs = cutRuns([{ key: "A", w: 412.37 }, { key: "B", w: 233.91 }], 22);
  const spans = faceSpans(runs, Math.ceil(412.37 + 233.91 + 44));

  it("shares equal leads only across the same painted-width parity, including the spare column", () => {
    // Observed phone-tier sources: 839 vs 1146 px (sign font), 846 vs 1203 px (system).
    const key = (sourcePx: number) => leadSlotKey("left + exit", sourcePx - 1.25);
    expect(key(839)).not.toBe(key(1146));
    expect(key(846)).not.toBe(key(1203));
    expect(key(839)).toBe(key(1203));
    expect(key(846)).toBe(key(1146));
    expect(key(839)).not.toBe(leadSlotKey("right + exit", 837.75));
    expect(leadSlotKey("up", 837)).not.toBe(leadSlotKey("up", 837.001));
    expect(leadSlotKey("up", 837.001)).toBe(leadSlotKey("up", 838));
  });

  it("cuts a span into head and tail that sample exactly the canvas columns the whole span did, with no crack", () => {
    for (const [i, span] of spans.entries()) {
      const px = runCanvasPx(runs[i]!.w), s = 150;
      const [head, tail] = splitSpan(span, s, px, "^h");
      expect(head!.key).toBe("^h");
      expect(tail!.key).toBe(span.key);
      expect([head!.x0, tail!.x0, tail!.x1]).toEqual([span.x0, head!.x1, span.x1]); // same floats: the quads meet
      expect(head!.u * s).toBeCloseTo(head!.x1 - head!.x0, 9); // head: canvas columns 0..s, one per face px
      expect(s + tail!.u * (px - s)).toBeCloseTo(span.u * px, 9); // tail ends on the same column as the whole span
      expect(head!.u).toBe(1);
      expect(tail!.u).toBeLessThanOrEqual(1);
    }
  });

  it("keeps only the head when a clip ends inside it, and leaves a span whole without a cut (the full-resolution path)", () => {
    const clipped = faceSpans(runs, 100)[0]!;
    const out = splitSpan(clipped, 150, runCanvasPx(runs[0]!.w), "^h");
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ key: "^h", x0: 0, x1: 100 });
    expect(out[0]!.u).toBeCloseTo(100 / 150, 12);
    for (const s of [0, runCanvasPx(runs[0]!.w)]) expect(splitSpan(spans[0]!, s, runCanvasPx(runs[0]!.w), "^h")).toEqual([spans[0]]);
  });

  it("cuts at least 7 px from ink on both sides: 18 px after the caption ink, 2.5 px after a side arrow, 14 px before an item", () => {
    for (let xs = 100; xs < 102; xs += 0.03) {
      const cap = leadCut(xs, true), arrow = leadCut(xs, false);
      expect(cap - (xs - 18)).toBeGreaterThanOrEqual(7); // the caption's ink ends 18 px before its part edge
      expect(xs - cap).toBeGreaterThanOrEqual(7); // a badge may start right at the part edge
      expect(arrow - (xs - 0.02 * 126)).toBeGreaterThanOrEqual(7);
      expect(xs + 14 - arrow).toBeGreaterThanOrEqual(7);
      expect(Number.isInteger(cap) && Number.isInteger(arrow)).toBe(true); // whole canvas columns: pixel-exact pieces
      // Negative control: cutting at the part edge itself could cut a badge's antialiased left edge.
      expect(xs - Math.floor(xs)).toBeLessThan(7);
    }
  });

  it("a shared head costs its texels once: forty runs with one head need fewer shelves cut than whole", () => {
    const whole = packShelves(Array.from({ length: 40 }, (_, i) => ({ w: 500 + i, h: 71 })), SIDE, G).rowsUsed[0]!;
    const split = packShelves([{ w: 103, h: 71 }, ...Array.from({ length: 40 }, (_, i) => ({ w: 500 + i - 103, h: 71 }))], SIDE, G).rowsUsed[0]!;
    expect(split).toBeLessThan(whole);
  });
});

describe("packShelves", () => {
  const rows = (dims: { w: number; h: number }[], heights?: number[]) => packShelves(dims, SIDE, G, heights);
  const items = (...ws: number[]) => ws.map((w) => ({ w, h: 71 }));

  it("first fit fills an earlier shelf's tail where next fit would open a third shelf", () => {
    const p = rows(items(2500, 2000, 1500, 1000, 500));
    expect(p.rowsUsed).toEqual([2]);
    // Negative control: the next-fit order (2500 | 2000 1500 | 1000 500) needs three shelves for the same items.
    let x = G, n = 1;
    for (const w of [2500, 2000, 1500, 1000, 500]) if (x + w + G > SIDE) { n++; x = G + w + G; } else x += w + G;
    expect(n).toBe(3);
  });

  it("never overlaps slots or their gutters and keeps every slot inside its page", () => {
    const ws = Array.from({ length: 300 }, (_, i) => 60 + ((i * 977) % 1900));
    const p = rows(items(...ws), [2048, 1024]);
    for (const [i, a] of p.slots.entries()) {
      const page = p.pages[a.page]!;
      expect(a.x).toBeGreaterThanOrEqual(G);
      expect(a.x + a.w + G).toBeLessThanOrEqual(page.w);
      expect(a.y + a.h + G).toBeLessThanOrEqual(page.h);
      for (const b of p.slots.slice(i + 1)) if (b.page === a.page) expect(overlap(a, b)).toBe(false);
    }
  });

  it("caps pages in turn (the last cap repeats), opens an overflow page only on demand, power-of-two tall", () => {
    const full = (n: number) => rows(items(...Array.from({ length: n }, () => SIDE - 2 * G)), [2048, 512]).pages;
    expect(full(25)).toEqual([{ w: SIDE, h: 2048 }]); // 8 + 25 x 79 = 1983
    expect(full(26)).toEqual([{ w: SIDE, h: 2048 }, { w: SIDE, h: 128 }]);
    expect(full(31)).toEqual([{ w: SIDE, h: 2048 }, { w: SIDE, h: 512 }]); // 8 + 6 x 79 = 482
    expect(full(32)).toEqual([{ w: SIDE, h: 2048 }, { w: SIDE, h: 512 }, { w: SIDE, h: 128 }]);
    expect(rows(items(100, 200)).pages).toEqual([{ w: 512, h: 128 }]); // one shelf narrows: 8 + 200 + 8 + 100 + 8
    expect(rows([]).pages).toEqual([{ w: 64, h: G }]);
  });
});
