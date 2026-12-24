// @vitest-environment jsdom
// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BufferGeometry } from "three";
import { loadShinjukuBundle } from "../../../../stations/shinjuku/data/bundle.ts";
import type { SurveyFootprint } from "./surveyFootprint.ts";
import * as railDrawing from "./surveyRailPlan.ts";
import { E27_CREDITS, PLATEAU_CREDIT, fitView, niceStep, openSurveyLocator, toScreen, toWorld, zoomAt, type View } from "./surveyLocator.ts";
import { badgeSpots, surveyPick } from "./surveyPinPlan.ts";

// Survey floors north (y ≥ 410), E27 walks and points south (y ≤ 212); the third triangle overlaps with the opposite winding.
const sj = (): SurveyFootprint => ({
  station: "shinjuku",
  triangles: new Float64Array([0, 410, 40, 410, 40, 450, 0, 410, 40, 450, 0, 450, 10, 420, 30, 440, 30, 420]),
  walks: [{ paid: false, xy: [-2.59, 3.56, 3.71, 15.67] }, { paid: true, xy: [0, 100, 20, 120, 20, 200] }],
  points: [{ id: "poi:exit:1", kind: "exit", x: -59.9, y: 211.96 }, { id: "poi:gate:1", kind: "gate", x: -64.26, y: 182.25 }],
});
const ik = (): SurveyFootprint => ({
  station: "ikebukuro", triangles: new Float64Array([0, 0, 50, 0, 0, 50]),
  walks: [{ paid: false, xy: [10, 10, 30, 10] }], points: [{ id: "poi:gate:x", kind: "gate", x: 12, y: 12 }],
});

class FakePath { ops: Array<[string, ...number[]]> = []; moveTo(x: number, y: number) { this.ops.push(["M", x, y]); } lineTo(x: number, y: number) { this.ops.push(["L", x, y]); } closePath() { this.ops.push(["Z"]); } }
let size = { w: 400, h: 300 }, frames: FrameRequestCallback[] = [], ctx: Record<string, unknown> & { calls: Array<[string, ...unknown[]]> };
const flush = () => { const q = frames; frames = []; q.forEach(f => f(0)); };
const fakeContext = () => {
  const calls: Array<[string, ...unknown[]]> = [];
  const rec = (name: string) => (...a: unknown[]) => { calls.push([name, ...a]); };
  return { calls, measureText: (text: string) => ({ width: text.length * 8 }), ...Object.fromEntries(["save", "restore", "fillText", "setTransform", "clearRect", "fill", "stroke", "beginPath", "rect", "arc", "setLineDash"].map(n => [n, rec(n)])) };
};
const mounted: Array<ReturnType<typeof openSurveyLocator>> = [];
const showModal = HTMLDialogElement.prototype.showModal;
beforeEach(() => {
  size = { w: 400, h: 300 };
  ctx = fakeContext();
  vi.stubGlobal("Path2D", FakePath);
  vi.stubGlobal("requestAnimationFrame", (f: FrameRequestCallback) => frames.push(f));
  vi.stubGlobal("cancelAnimationFrame", vi.fn());
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(() => ctx as unknown as CanvasRenderingContext2D);
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    return this.classList.contains("sl-map") ? new DOMRect(0, 0, size.w, size.h) : new DOMRect();
  });
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) { this.open = true; };
});
afterEach(() => {
  mounted.splice(0).forEach(instance => instance.dispose());
  HTMLDialogElement.prototype.showModal = showModal;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  frames = [];
  document.body.replaceChildren();
});

function open(data = sj(), lang: "ja" | "en" = "ja", context?: Parameters<typeof openSurveyLocator>[4]) {
  document.body.innerHTML = '<main class="app"><button class="opener">map</button></main>';
  const owner = document.querySelector<HTMLElement>(".app")!, leave = vi.fn(), leak = vi.fn();
  owner.addEventListener("keydown", leak);
  owner.addEventListener("wheel", leak);
  const api = openSurveyLocator(owner, data, lang, leave, context);
  mounted.push(api);
  const dialog = owner.querySelector<HTMLDialogElement>("dialog.survey-locator")!, map = dialog.querySelector<HTMLElement>(".sl-map")!;
  flush();
  const view = (): View => { const [cx, cy, s] = map.dataset.view!.split(",").map(Number); return { cx: cx!, cy: cy!, s: s! }; };
  return { owner, api, dialog, map, leave, leak, view, q: (s: string) => dialog.querySelector<HTMLElement>(s)! };
}
const key = (el: Element, k: string) => el.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true }));
function point(el: Element, type: string, id: number, x: number, y: number) {
  const e = new MouseEvent(type, { clientX: x, clientY: y, button: 0, bubbles: true, cancelable: true });
  Object.defineProperty(e, "pointerId", { value: id });
  el.dispatchEvent(e);
}

describe("plan math", () => {
  it("projects north up and inverts exactly", () => {
    const v = { cx: 10, cy: 20, s: 2 };
    expect(toScreen(v, 400, 300, 10, 20)).toEqual([200, 150]);
    expect(toScreen(v, 400, 300, 10, 30)[1]).toBe(130); // 10 m north is 20 px up
    expect(toScreen(v, 400, 300, 15, 20)[0]).toBe(210); // east is right
    const [x, y] = toWorld(v, 400, 300, ...toScreen(v, 400, 300, -63.5, 411.25));
    expect(x).toBeCloseTo(-63.5, 9);
    expect(y).toBeCloseTo(411.25, 9);
  });
  it("fits a tall and a wide box inside the padded rectangle, touching the limiting axis", () => {
    const pad = [20, 60, 44, 20] as const;
    for (const [w, h, box] of [[390, 700, { x0: -60, y0: 0, x1: 40, y1: 450 }], [900, 320, { x0: 0, y0: 0, x1: 800, y1: 50 }]] as const) {
      const v = fitView(box, w, h, pad), [l, t] = toScreen(v, w, h, box.x0, box.y1), [r, b] = toScreen(v, w, h, box.x1, box.y0);
      for (const [got, lim] of [[t, pad[0]], [w - r, pad[1]], [h - b, pad[2]], [l, pad[3]]]) expect(got).toBeGreaterThanOrEqual(lim! - 1e-6);
      const touch = Math.min(Math.abs(t - pad[0]) + Math.abs(h - b - pad[2]), Math.abs(l - pad[3]) + Math.abs(w - r - pad[1]));
      expect(touch).toBeLessThan(1e-6);
    }
  });
  it("keeps the world point under the anchor while zooming and respects limits", () => {
    const v = { cx: 0, cy: 0, s: 1 }, z = zoomAt(v, 400, 300, 50, 60, 3, 0.1, 10);
    expect(z.s).toBe(3);
    const a = toWorld(v, 400, 300, 50, 60), b = toWorld(z, 400, 300, 50, 60);
    expect(b[0]).toBeCloseTo(a[0], 9);
    expect(b[1]).toBeCloseTo(a[1], 9);
    expect(zoomAt(v, 400, 300, 0, 0, 100, 0.1, 10).s).toBe(10);
    expect([niceStep(0.13), niceStep(3), niceStep(7), niceStep(100)]).toEqual([0.2, 5, 10, 100]);
  });
});

describe("openSurveyLocator", () => {
  it("releases a partially opened modal if observation fails", () => {
    const disconnect = vi.fn();
    vi.stubGlobal("ResizeObserver", class {
      disconnect = disconnect;
      observe() { throw new Error("observer failed"); }
    });
    expect(() => open()).toThrow("observer failed");
    expect(disconnect).toHaveBeenCalledOnce();
    expect(document.querySelector(".survey-locator")).toBeNull();
  });
  it("loads rail context on demand, credits it only while shown and leaves the map fit intact", async () => {
    const base = loadShinjukuBundle().bundle;
    const plan = { station: "shinjuku", box: { x0: -700, x1: 700, y0: -700, y1: 700 }, layers: [] } as const;
    const load = vi.spyOn(railDrawing, "loadSurveyRailPlan").mockResolvedValueOnce(null).mockResolvedValue(plan);
    const paint = vi.spyOn(railDrawing, "drawSurveyRailPlan").mockImplementation(() => {});
    const api = openSurveyLocator(document.body, sj(), "en", vi.fn(), { base });
    mounted.push(api);
    const rail = document.querySelector<HTMLButtonElement>(".sl-layer:has(.rail)")!;
    const info = document.querySelector<HTMLElement>(".sl-rail-info")!;
    const view = () => document.querySelector<HTMLElement>(".sl-map")!.dataset.view;
    flush();
    const before = view();
    expect(rail.getAttribute("aria-pressed")).toBe("false");
    expect(info.hidden).toBe(true);
    expect(load).not.toHaveBeenCalled();
    rail.click(); await Promise.resolve(); await Promise.resolve(); flush();
    expect(rail.textContent).toBe("Retry rail");
    expect(paint).not.toHaveBeenCalled();
    rail.click(); await Promise.resolve(); await Promise.resolve(); flush();
    expect(paint).toHaveBeenCalledOnce();
    expect(info.hidden).toBe(false);
    expect(info.textContent).toContain(railDrawing.N02_CREDIT);
    expect(info.textContent).toContain("No levels");
    api.relabel("ja");
    expect(info.textContent).toContain("階層");
    rail.click(); flush();
    expect(info.hidden).toBe(true);
    expect(paint).toHaveBeenCalledOnce();
    rail.click(); flush();
    expect(view()).toEqual(before);
    expect(load).toHaveBeenCalledTimes(2);
    expect(paint).toHaveBeenCalledTimes(2);
  });

  it("cancels rail downloads on hide or disposal and ignores stale completions", async () => {
    const base = loadShinjukuBundle().bundle;
    let finish!: () => void;
    const load = vi.spyOn(railDrawing, "loadSurveyRailPlan").mockImplementation(
      () => new Promise(resolve => { finish = () => resolve(null); }));
    const api = openSurveyLocator(document.body, sj(), "ja", vi.fn(), { base });
    mounted.push(api);
    const rail = document.querySelector<HTMLButtonElement>(".sl-layer:has(.rail)")!;
    rail.click();
    const stale = finish;
    rail.click();
    expect(load.mock.calls[0]![1].aborted).toBe(true);
    rail.click();
    stale(); await Promise.resolve(); await Promise.resolve();
    expect(rail.getAttribute("aria-busy")).toBe("true");
    api.dispose();
    expect(load.mock.calls[1]![1].aborted).toBe(true);
    finish(); await Promise.resolve(); await Promise.resolve(); flush();
    expect(document.querySelector(".survey-locator")).toBeNull();
  });

  it("retries unavailable buildings and releases a late copy without restoring a closed map", async () => {
    const base = loadShinjukuBundle().bundle, geometry = new BufferGeometry();
    const dispose = vi.spyOn(geometry, "dispose");
    let finish!: (g: BufferGeometry) => void;
    const city = vi.fn((): Promise<BufferGeometry | null> => Promise.resolve(null))
      .mockImplementationOnce(() => Promise.reject(new Error("context unavailable")))
      .mockImplementationOnce(() => new Promise<BufferGeometry>(ok => { finish = ok; }));
    const api = openSurveyLocator(document.body, sj(), "en", vi.fn(), { base, city });
    mounted.push(api);
    await Promise.resolve();
    const control = document.querySelector<HTMLButtonElement>(".sl-layer:has(.buildings)")!;
    expect(control.textContent).toBe("Retry buildings");
    expect(control.getAttribute("aria-pressed")).toBe("false");
    control.click();
    control.click();
    expect(city).toHaveBeenCalledTimes(2);
    expect(control.getAttribute("aria-pressed")).toBe("false");
    api.relabel("ja");
    expect(control.textContent).toContain("建物");
    api.dispose();
    finish(geometry);
    await Promise.resolve();
    expect(dispose).toHaveBeenCalledOnce();
    expect(document.querySelector(".survey-locator")).toBeNull();
  });
  it("opens a modal in the owner with the close button focused, notes and exact credits, and no ids", () => {
    const { owner, dialog, q } = open();
    expect(dialog.parentElement).toBe(owner);
    expect(dialog.open).toBe(true);
    expect(document.activeElement).toBe(q(".sl-close"));
    expect(q(".sl-title").textContent).toContain("新宿");
    expect(q(".sl-title").textContent).toContain("調査範囲と駅の位置");
    expect(q(".sl-note").textContent).toContain("北側");
    expect(q(".sl-note").textContent).toContain("結ぶ通路は含まれていません");
    expect(q(".sl-note").textContent).toContain("水平面");
    const lines = [...dialog.querySelectorAll(".sl-credits p[lang=ja]")].map(p => p.textContent);
    expect(lines).toEqual([PLATEAU_CREDIT, ...E27_CREDITS]);
    expect(dialog.textContent).not.toMatch(/poi:|PDL/);
    expect([...dialog.querySelectorAll(".sl-key li")].map(li => li.className)).toEqual(["unpaid", "paid", "gate", "exit"]);
  });
  it("draws north up in one floor fill with a single winding, and toggles layers", () => {
    const { q } = open();
    const world = ctx.calls.filter(c => c[0] === "setTransform" && (c[4] as number) < 0);
    expect(world.length).toBeGreaterThan(0);
    expect(world.every(c => c[4] === -(c[1] as number) && (c[1] as number) > 0 && c[2] === 0 && c[3] === 0)).toBe(true);
    const fills = ctx.calls.filter(c => c[0] === "fill" && c[1] instanceof FakePath);
    expect(fills).toHaveLength(1);
    const ops = (fills[0]![1] as FakePath).ops;
    expect(ops.filter(o => o[0] === "M")).toHaveLength(3);
    for (let i = 0; i < ops.length; i += 4) {
      type P = [string, number, number];
      const [[, ax, ay], [, bx, by], [, cx, cy]] = ops.slice(i, i + 3) as [P, P, P];
      expect((bx - ax) * (cy - ay) - (by - ay) * (cx - ax)).toBeGreaterThan(0);
    }
    expect(ctx.calls.filter(c => c[0] === "rect")).toHaveLength(1);
    expect(ctx.calls.filter(c => c[0] === "arc")).toHaveLength(1);
    const [surveyBtn, stationBtn] = [...q(".sl-layers").querySelectorAll("button")];
    ctx.calls.length = 0;
    surveyBtn!.click();
    stationBtn!.click();
    flush();
    expect(surveyBtn!.getAttribute("aria-pressed")).toBe("false");
    expect(stationBtn!.getAttribute("aria-pressed")).toBe("false");
    expect(ctx.calls.some(c => c[0] === "fill" || c[0] === "rect" || c[0] === "arc")).toBe(false);
    expect(ctx.calls.filter(c => c[0] === "stroke")).toHaveLength(2); // grid only
    surveyBtn!.click();
    flush();
    expect(ctx.calls.filter(c => c[0] === "fill" && c[1] instanceof FakePath)).toHaveLength(1);
  });
  it("zooms under the cursor, pans by drag and keys, fits, and keeps input from the app", () => {
    const { map, view, leak, q } = open();
    const fitted = view();
    const at = toWorld(fitted, 400, 300, 220, 140);
    map.dispatchEvent(new WheelEvent("wheel", { deltaY: -200, clientX: 220, clientY: 140, bubbles: true, cancelable: true }));
    flush();
    const z = view(), after = toWorld(z, 400, 300, 220, 140);
    expect(z.s).toBeGreaterThan(fitted.s);
    expect(after[0]).toBeCloseTo(at[0], 1);
    expect(after[1]).toBeCloseTo(at[1], 1);
    point(map, "pointerdown", 1, 200, 150);
    point(map, "pointermove", 1, 230, 170);
    point(map, "pointerup", 1, 230, 170);
    flush();
    const d = view();
    expect(d.cx).toBeCloseTo(z.cx - 30 / z.s, 1); // dragged east: view moves west
    expect(d.cy).toBeCloseTo(z.cy + 20 / z.s, 1); // dragged down: view moves north
    map.focus();
    key(map, "+");
    flush();
    expect(view().s).toBeCloseTo(d.s * 1.25, 3);
    const k = view();
    key(map, "ArrowRight");
    flush();
    expect(view().cx).toBeGreaterThan(k.cx);
    key(map, "0");
    flush();
    expect(view()).toEqual(fitted);
    q(".sl-zoom button").click();
    flush();
    expect(view().s).toBeCloseTo(fitted.s * 1.4, 3);
    const [, stationFit, surveyFit] = [...q(".sl-fits").querySelectorAll("button")];
    surveyFit!.click();
    flush();
    expect(view().cy).toBeGreaterThan(400);
    stationFit!.click();
    flush();
    expect(view().cy).toBeLessThan(250);
    expect(leak).not.toHaveBeenCalled();
  });
  it("preserves the user's view across resize and relabel, and refits an untouched fit", () => {
    const { api, map, view, q } = open();
    key(map, "+");
    flush();
    const before = view();
    size = { w: 390, h: 500 };
    window.dispatchEvent(new Event("resize"));
    flush();
    expect(view()).toEqual(before);
    api.relabel("en");
    flush();
    expect(view()).toEqual(before);
    expect(q(".sl-title").textContent).toContain("Station and survey coverage");
    expect(q(".sl-note").textContent).toContain("no passage connecting them");
    expect(q(".sl-close").getAttribute("aria-label")).toBe("Close");
    q(".sl-fits button").click();
    flush();
    const fitted = view();
    size = { w: 900, h: 320 };
    window.dispatchEvent(new Event("resize"));
    flush();
    expect(view()).toEqual((({ cx, cy, s }) => ({ cx: +cx.toFixed(2), cy: +cy.toFixed(2), s: +s.toFixed(4) }))(
      fitView({ x0: -64.26, y0: 3.56, x1: 40, y1: 450 }, 900, 320, [26, 66, 50, 26])));
    expect(view()).not.toEqual(fitted);
  });
  it("calls leave once for Escape, cancel, backdrop or close, and disposes without leaks or leave", () => {
    const { api, dialog, map, leave, leak, q } = open();
    key(map, "Escape");
    dialog.dispatchEvent(new Event("cancel", { cancelable: true }));
    dialog.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    q(".sl-close").click();
    expect(leave).toHaveBeenCalledTimes(1);
    expect(leak).not.toHaveBeenCalled();
    frames.length = 0;
    key(map, "+");
    api.dispose();
    api.dispose();
    api.relabel("en");
    expect(dialog.isConnected).toBe(false);
    expect(frames).toHaveLength(1);
    expect(cancelAnimationFrame).toHaveBeenCalled();
    flush();
    window.dispatchEvent(new Event("resize"));
    expect(frames).toHaveLength(0);
    expect(leave).toHaveBeenCalledTimes(1);
    const second = open();
    second.api.dispose();
    expect(second.leave).not.toHaveBeenCalled();
  });
  it("explains Ikebukuro overlap, and Shinjuku without a north/south split, without claiming one", () => {
    const a = open(ik(), "en");
    expect(a.q(".sl-note").textContent).toContain("does not establish access");
    expect([...a.dialog.querySelectorAll(".sl-credits p[lang=ja]")].map(p => p.textContent)).toEqual([PLATEAU_CREDIT]);
    expect([...a.dialog.querySelectorAll(".sl-key li")].map(li => li.className)).toEqual(["unpaid", "gate"]);
    a.api.dispose();
    const b = open({ ...sj(), points: [{ id: "x", kind: "exit", x: 0, y: 430 }] }, "en");
    expect(b.q(".sl-note").textContent).not.toContain("north");
    expect(b.q(".sl-note").textContent).toContain("An overlap does not establish access.");
    b.api.dispose();
  });
  it("degrades without a 2D context but keeps controls and the scale", () => {
    vi.mocked(HTMLCanvasElement.prototype.getContext).mockReturnValue(null);
    const { api, view, q, map } = open();
    expect(q(".sl-fallback").hidden).toBe(false);
    expect(q(".sl-len").textContent).toMatch(/^\d+(\.\d+)? m$/);
    const s = view().s;
    key(map, "+");
    flush();
    expect(view().s).toBeGreaterThan(s);
    expect(() => api.dispose()).not.toThrow();
  });
});

describe("selected 3D points", () => {
  type Call = [string, ...unknown[]];
  const base = loadShinjukuBundle().bundle;
  const near = (v: View, x: number, y: number) => (c: Call) => { const [e, n] = toWorld(v, 400, 300, c[1] as number, c[2] as number); return Math.hypot(e - x, n - y) < 0.1; };
  const sinceFirst = (pred: (c: Call) => boolean) => ctx.calls.slice(ctx.calls.findIndex(pred));
  const strip = (html: string) => html.replace(/survey-locator-\d+/g, "#");

  it("keeps layout, view and drawing identical without a selection", () => {
    const plain = open(sj(), "en", { base }), html = strip(plain.dialog.innerHTML), calls = JSON.stringify(ctx.calls), v = plain.view();
    plain.api.dispose();
    ctx.calls.length = 0;
    const none = open(sj(), "en", { base, pick: surveyPick(true, [], null) });
    expect(strip(none.dialog.innerHTML)).toBe(html);
    expect(JSON.stringify(ctx.calls)).toBe(calls);
    expect(none.view()).toEqual(v);
    expect(none.dialog.querySelector(".sl-pick")).toBeNull();
    expect(none.map.hasAttribute("aria-describedby")).toBe(false);
  });

  it("marks one pin in light blue at exactly (x, −z), above every layer, and fits it only on request", () => {
    const ref = open(sj(), "en", { base }), all = ref.view();
    ref.api.dispose();
    ctx.calls.length = 0;
    const pin = { x: 20.25, y: 27.9, z: -430.5 };
    const { view, q, map, leave, api, dialog } = open(sj(), "en", { base, pick: surveyPick(false, [], pin) });
    expect(view()).toEqual(all); // initial extents unchanged
    const at = near(all, 20.25, 430.5), ring = (c: Call) => c[0] === "arc" && at(c);
    expect(ctx.calls.filter(ring).map(c => c[3])).toEqual([15, 6.5, 2]);
    expect(sinceFirst(ring).every(c => ["beginPath", "arc", "fill", "stroke"].includes(c[0]) && c.length <= (c[0] === "arc" ? 6 : 1))).toBe(true);
    const [surveyBtn, stationBtn] = [...q(".sl-layers").querySelectorAll("button")];
    surveyBtn!.click(); stationBtn!.click();
    ctx.calls.length = 0;
    flush();
    expect(ctx.calls.filter(ring)).toHaveLength(3); // layer toggles never hide the selection
    const sel = q(".sl-side").firstElementChild as HTMLElement;
    expect(sel.className).toBe("sl-group sl-pick pin");
    expect(sel.querySelector("h3")!.textContent).toBe("Point picked in 3D");
    expect(sel.querySelector(".xy")!.textContent).toBe("E 20.3  N 430.5  TP 27.9 m");
    expect(sel.querySelector(".ruler")).toBeNull();
    expect(document.getElementById(map.getAttribute("aria-describedby")!)).toBe(sel.querySelector(".sl-pick-lines"));
    const fitBtn = sel.querySelector<HTMLButtonElement>(".sl-pick-fit")!;
    expect(fitBtn.textContent).toBe("Show this place");
    expect(dialog.querySelectorAll(".sl-pick-fit")).toHaveLength(1);
    fitBtn.click();
    flush();
    const f = view(), [px, py] = toScreen(f, 400, 300, 20.25, 430.5);
    expect(f.s).toBeGreaterThan(all.s * 2);
    expect(px).toBeCloseTo(24 + 312 / 2, 0);
    expect(py).toBeCloseTo(24 + 228 / 2, 0);
    expect(toWorld(f, 400, 300, 0, 0)[0]).toBeLessThan(20.25 - 25); // world context around it
    api.relabel("ja");
    expect(fitBtn.textContent).toBe("この地点を表示");
    expect(sel.querySelector("h3")!.textContent).toBe("3D で選んだ地点");
    q(".sl-close").click();
    expect(leave).toHaveBeenCalledOnce();
    expect(pin).toEqual({ x: 20.25, y: 27.9, z: -430.5 });
  });

  it("draws tape A/B as lettered badges with a dashed straight ruler and the measured readout", () => {
    const { view, q } = open(sj(), "en", { base, pick: surveyPick(true, [{ x: 0, y: 28, z: -410 }, { x: 30, y: 30.004, z: -450 }], null) });
    const v = view(), isA = near(v, 0, 410), isB = near(v, 30, 450);
    const marks = ctx.calls.filter(c => c[0] === "arc" && c[3] === 4);
    expect(marks).toHaveLength(2);
    expect(isA(marks[0]!) && isB(marks[1]!)).toBe(true);
    const xy = marks.map(c => [c[1], c[2]] as [number, number]);
    const ruler = ctx.calls.filter(c => c[0] === "stroke" && c[1] instanceof FakePath && JSON.stringify((c[1] as FakePath).ops) === JSON.stringify([["M", ...xy[0]!], ["L", ...xy[1]!]]));
    expect(ruler).toHaveLength(2); // casing + dash
    expect(ctx.calls.filter(c => c[0] === "setLineDash" && JSON.stringify(c[1]) === "[8,5]")).toHaveLength(1);
    const letters = ctx.calls.filter(c => c[0] === "fillText").slice(-2);
    expect(letters.map(c => c[1])).toEqual(["A", "B"]);
    badgeSpots(xy).forEach(([x, y], i) => { expect(letters[i]![2]).toBe(x); expect(letters[i]![3]).toBe(y + 0.5); });
    expect(q(".sl-pick").className).toBe("sl-group sl-pick tape");
    expect(q(".sl-pick .ruler").textContent).toBe("Straight plan distance 50.00 m · TP change +2.00 m");
    expect(q(".sl-pick .route").textContent).toContain("not a route");
    expect([...q(".sl-pick").querySelectorAll(".xy")].map(s => s.textContent)).toEqual(["A  E 0.0  N 410.0  TP 28.0 m", "B  E 30.0  N 450.0  TP 30.0 m"]);
    expect(q(".sl-pick-fit").textContent).toBe("Fit selection");
    q(".sl-pick-fit").click();
    flush();
    const f = view();
    for (const [e, n] of [[0, 410], [30, 450]]) {
      const [x, y] = toScreen(f, 400, 300, e!, n!);
      expect(x > 24 && x < 336 && y > 24 && y < 252).toBe(true);
    }
  });

  it("separates identical A/B badges without moving either mark, and draws no ruler", () => {
    const p = { x: 5, y: 28, z: -420 };
    const { q } = open(sj(), "ja", { base, pick: surveyPick(true, [p, { ...p }], null) });
    const marks = ctx.calls.filter(c => c[0] === "arc" && c[3] === 4);
    expect(marks[0]!.slice(1, 3)).toEqual(marks[1]!.slice(1, 3));
    const [a, b] = ctx.calls.filter(c => c[0] === "fillText").slice(-2);
    expect(Math.hypot((a![2] as number) - (b![2] as number), (a![3] as number) - (b![3] as number))).toBeGreaterThanOrEqual(22);
    expect(ctx.calls.some(c => c[0] === "setLineDash" && JSON.stringify(c[1]) === "[8,5]")).toBe(false);
    expect(q(".sl-pick .ruler").textContent).toBe("直線距離（平面） 0.00 m · TP 差 ±0.00 m");
    expect(q(".sl-pick .route").textContent).toContain("経路ではありません");
  });
});
