// @vitest-environment jsdom
// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
// Height probe (2026-12-17 JST): surveyed T.P. heights at the drawn centre, explicit selection only.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadShinjukuBundle } from "../../../../stations/shinjuku/data/bundle.ts";
import type { SurveyFootprint } from "./surveyFootprint.ts";
import { openSurveyLocator, toWorld, type View } from "./surveyLocator.ts";

const sj = (): SurveyFootprint => ({
  station: "shinjuku",
  triangles: new Float64Array([0, 410, 40, 410, 40, 450, 0, 410, 40, 450, 0, 450]),
  walks: [{ paid: true, xy: [0, 100, 20, 120, 20, 200] }],
  points: [{ id: "poi:gate:1", kind: "gate", x: -64.26, y: 182.25 }],
});
const base = loadShinjukuBundle().bundle;
class FakePath { moveTo() {} lineTo() {} closePath() {} }
let frames: FrameRequestCallback[] = [];
const flush = () => { const q = frames; frames = []; q.forEach(f => f(0)); };
const mounted: Array<ReturnType<typeof openSurveyLocator>> = [];
const showModal = HTMLDialogElement.prototype.showModal;
beforeEach(() => {
  const rec = () => {};
  const ctx = { measureText: (t: string) => ({ width: t.length * 8 }), ...Object.fromEntries(["save", "restore", "fillText", "setTransform", "clearRect", "fill", "stroke", "beginPath", "rect", "arc", "setLineDash"].map(n => [n, rec])) };
  vi.stubGlobal("Path2D", FakePath);
  vi.stubGlobal("requestAnimationFrame", (f: FrameRequestCallback) => frames.push(f));
  vi.stubGlobal("cancelAnimationFrame", vi.fn());
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(() => ctx as unknown as CanvasRenderingContext2D);
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    return this.classList.contains("sl-map") ? new DOMRect(0, 0, 400, 300) : new DOMRect();
  });
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) { this.open = true; };
});
afterEach(() => {
  mounted.splice(0).forEach(m => m.dispose());
  HTMLDialogElement.prototype.showModal = showModal;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  frames = [];
  document.body.replaceChildren();
});

type Ctx = NonNullable<Parameters<typeof openSurveyLocator>[4]>;
function open(extra: Partial<Ctx> = {}, lang: "ja" | "en" = "en") {
  const sectionAt = vi.fn((_e: number, _n: number): readonly number[] => [31.25, 27.9]), onSection = vi.fn(), leave = vi.fn();
  const api = openSurveyLocator(document.body, sj(), lang, leave, { base, sectionAt, onSection, ...extra });
  mounted.push(api);
  flush();
  const dialog = document.querySelector<HTMLDialogElement>("dialog.survey-locator")!, map = dialog.querySelector<HTMLElement>(".sl-map")!;
  const q = <T extends HTMLElement = HTMLElement>(s: string) => dialog.querySelector<T>(s);
  const heights = () => [...dialog.querySelectorAll<HTMLButtonElement>(".sl-probe-list button")];
  const view = (): View => { const [cx, cy, s] = map.dataset.view!.split(",").map(Number); return { cx: cx!, cy: cy!, s: s! }; };
  return { api, dialog, map, q, heights, view, sectionAt, onSection, leave, toggle: q<HTMLButtonElement>(".sl-probe-btn")! };
}
const key = (el: Element, k: string, shiftKey = false) => el.dispatchEvent(new KeyboardEvent("keydown", { key: k, shiftKey, bubbles: true, cancelable: true }));
function point(el: Element, type: string, id: number, x: number, y: number) {
  const e = new MouseEvent(type, { clientX: x, clientY: y, button: 0, bubbles: true, cancelable: true });
  Object.defineProperty(e, "pointerId", { value: id });
  el.dispatchEvent(e);
}
const last = (f: { mock: { calls: readonly unknown[][] } }) => f.mock.calls.at(-1) as [number, number];

describe("surveyed height probe", () => {
  it("is absent unless both callbacks exist, leaving the plan as it was", () => {
    for (const extra of [{ sectionAt: undefined }, { onSection: undefined }, { sectionAt: undefined, onSection: undefined }]) {
      const { dialog, api } = open(extra);
      expect(dialog.querySelector(".sl-probe, .sl-probe-btn, .sl-cross")).toBeNull();
      expect(dialog.querySelectorAll(".sl-zoom button")).toHaveLength(3);
      api.dispose();
    }
  });

  it("stays idle until toggled, then lists heights at the exact centre and calls back only on an explicit press", () => {
    const { dialog, map, q, heights, toggle, sectionAt, onSection, leave } = open();
    expect(toggle.getAttribute("aria-pressed")).toBe("false");
    expect(q(".sl-probe")!.hidden).toBe(true);
    expect(q(".sl-cross")!.hidden).toBe(true);
    expect(sectionAt).not.toHaveBeenCalled();
    toggle.click();
    expect(q(".sl-probe")!.parentElement).toBe(dialog);
    expect(map.contains(q(".sl-probe"))).toBe(false); // presses on the panel never start a pan
    expect(q(".sl-cross")!.hidden).toBe(false);
    expect(sectionAt).toHaveBeenCalledOnce();
    const [e, n] = last(sectionAt);
    expect(q(".sl-probe h3")!.textContent).toBe("PLATEAU floors · height T.P. m · view in 3D");
    expect(q(".sl-probe-note")!.textContent).toContain("not a named level, a route or directions");
    expect(heights().map(b => b.textContent)).toEqual(["T.P. 31.3 m", "T.P. 27.9 m"]);
    expect(heights()[1]!.getAttribute("aria-label")).toBe("View the surveyed floor at T.P. 27.9 m in 3D");
    flush();
    expect(onSection).not.toHaveBeenCalled();
    heights()[1]!.click();
    expect(onSection).toHaveBeenCalledExactlyOnceWith(e, n, 27.9);
    expect(leave).not.toHaveBeenCalled(); // the parent closes the modal itself
    expect(dialog.isConnected).toBe(true);
  });

  it("disables targets while dragging, recomputes on release and recentres on a still tap", () => {
    const { map, heights, toggle, sectionAt, onSection, view } = open();
    toggle.click();
    point(map, "pointerdown", 1, 200, 150);
    point(map, "pointermove", 1, 215, 160); // an 18 px drag, inside the pan limits
    flush();
    expect(heights().every(b => b.disabled)).toBe(true);
    heights()[0]!.click();
    expect(onSection).not.toHaveBeenCalled();
    expect(sectionAt).toHaveBeenCalledOnce();
    point(map, "pointerup", 1, 215, 160);
    expect(sectionAt).toHaveBeenCalledTimes(2);
    expect(heights().some(b => b.disabled)).toBe(false);
    flush();
    const before = view(), [te, tn] = toWorld(before, 400, 300, 220, 140);
    point(map, "pointerdown", 2, 220, 140);
    point(map, "pointermove", 2, 222, 141);
    point(map, "pointerup", 2, 222, 141);
    flush();
    const [e, n] = last(sectionAt);
    expect(e).toBeCloseTo(te, 0);
    expect(n).toBeCloseTo(tn, 0);
    heights()[0]!.click();
    expect(onSection).toHaveBeenCalledExactlyOnceWith(e, n, 31.25);
  });

  it("ignores a stale target after a view change until the new centre is read", () => {
    const { map, heights, toggle, sectionAt, onSection } = open();
    toggle.click();
    map.focus();
    key(map, "ArrowRight");
    heights()[0]!.click();
    expect(onSection).not.toHaveBeenCalled();
    flush();
    const [e, n] = last(sectionAt);
    heights()[0]!.click();
    expect(onSection).toHaveBeenCalledExactlyOnceWith(e, n, 31.25);
  });

  it("says when nothing is surveyed, when the layer is hidden or unreadable, and keeps near heights distinct", () => {
    const { map, q, heights, toggle, sectionAt } = open();
    sectionAt.mockReturnValue([]);
    toggle.click();
    expect(q(".sl-probe-status")!.textContent).toBe("No surveyed floor at this point");
    expect(heights()).toHaveLength(0);
    const calls = sectionAt.mock.calls.length;
    q<HTMLButtonElement>(".sl-layer")!.click(); // hide the surveyed floors
    flush();
    expect(sectionAt).toHaveBeenCalledTimes(calls);
    expect(q(".sl-probe-status")!.textContent).toContain("layer is hidden");
    sectionAt.mockReturnValue([27.94, 27.91]);
    q<HTMLButtonElement>(".sl-layer")!.click();
    flush();
    expect(heights().map(b => b.textContent)).toEqual(["T.P. 27.94 m", "T.P. 27.91 m"]);
    sectionAt.mockImplementation(() => { throw new Error("geometry"); });
    key(map, "ArrowUp"); // zoom keeps the centre, so move it
    flush();
    expect(q(".sl-probe-status")!.textContent).toContain("could not be read");
    expect(heights()).toHaveLength(0);
  });

  it("supports keyboard: fine Shift pan, Enter to the heights, and relabels in place", () => {
    const { api, map, q, heights, toggle, view, onSection, sectionAt } = open({}, "ja");
    expect(toggle.getAttribute("aria-label")).toBe("この地点の調査床の高さ");
    toggle.click();
    map.focus();
    const v0 = view();
    key(map, "ArrowRight", true);
    flush();
    expect((view().cx - v0.cx) * v0.s).toBeCloseTo(300 * 0.02, 0);
    key(map, "Enter");
    expect(document.activeElement).toBe(heights()[0]);
    expect(onSection).not.toHaveBeenCalled();
    api.relabel("en");
    expect(document.activeElement).toBe(heights()[0]);
    expect(toggle.getAttribute("aria-label")).toBe("Surveyed floor heights here");
    expect(q(".sl-probe-status")!.textContent).toBe("2 heights");
    (document.activeElement as HTMLButtonElement).click();
    expect(onSection).toHaveBeenCalledExactlyOnceWith(...last(sectionAt), 31.25);
  });

  it("turns off and disposes cleanly: no reads, targets or callbacks afterwards", () => {
    const { api, dialog, map, q, heights, toggle, sectionAt, onSection, leave } = open();
    toggle.click();
    const stale = heights()[0]!;
    toggle.click();
    expect(q(".sl-probe")!.hidden).toBe(true);
    expect(q(".sl-cross")!.hidden).toBe(true);
    expect(heights()).toHaveLength(0);
    stale.click();
    const calls = sectionAt.mock.calls.length;
    key(map, "ArrowRight");
    point(map, "pointerdown", 1, 200, 150);
    point(map, "pointerup", 1, 200, 150);
    flush();
    expect(sectionAt).toHaveBeenCalledTimes(calls);
    toggle.click();
    key(map, "Escape");
    expect(leave).toHaveBeenCalledOnce();
    const kept = heights()[0]!;
    api.dispose();
    kept.click();
    toggle.click();
    expect(onSection).not.toHaveBeenCalled();
    expect(dialog.isConnected).toBe(false);
  });

  it("is unavailable without a 2D context", () => {
    vi.mocked(HTMLCanvasElement.prototype.getContext).mockReturnValue(null);
    expect(open().toggle.disabled).toBe(true);
  });
});
