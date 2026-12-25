// @vitest-environment jsdom
// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BufferGeometry, Float32BufferAttribute } from "three";
import type { Poi } from "@gteki/schema";
import { loadShinjukuBundle } from "../../../../stations/shinjuku/data/bundle.ts";
import s03 from "../../../../stations/shinjuku/sources/s03-approx-positions.json" with { type: "json" };

const rail = vi.hoisted(() => ({ load: vi.fn(), draw: vi.fn() }));
vi.mock("./surveyRailPlan.ts", () => ({ N02_CREDIT: "N02-CREDIT", loadSurveyRailPlan: rail.load, drawSurveyRailPlan: rail.draw }));
import { drawApproxArea, H, insetView, W } from "./approxAreaDraw.ts";
import { approxArea, mountApproxArea, PLATEAU_CREDIT, S03_CHANGE, S03_CREDIT, type ApproxArea } from "./searchPosition.ts";

const { bundle } = loadShinjukuBundle();
const sj = { key: "shinjuku", bundle };
const poi = (id: string) => bundle.pois.find(p => p.id === id)!;
const area = (id: string, lang: "ja" | "en" = "ja") => approxArea(sj, poi(id), lang)!;

// A flat 40 m square roof (renderer frame: x east, y up, z = -north) centred on a point, as an owned copy.
function roof(e: number, n: number) {
  const g = new BufferGeometry(), q = [[e - 20, n - 20], [e + 20, n - 20], [e + 20, n + 20], [e - 20, n + 20]] as const;
  const v = (i: number) => [q[i]![0], 10, -q[i]![1]];
  g.setAttribute("position", new Float32BufferAttribute([...v(0), ...v(1), ...v(2), ...v(0), ...v(2), ...v(3)], 3));
  g.userData = { source: "test", coverage: "partial", measurable: false, surveyLandmarks: [] };
  vi.spyOn(g, "dispose");
  return g;
}
type Call = [string, ...unknown[]];
function fakeCtx() {
  const calls: Call[] = [], rec = (n: string) => (...a: unknown[]) => { calls.push([n, ...a]); };
  const ctx = Object.fromEntries(["fillRect", "save", "restore", "beginPath", "arc", "fill", "stroke", "setLineDash", "setTransform", "transform", "moveTo", "lineTo", "closePath"].map(n => [n, rec(n)]));
  return { calls, ctx: { ...ctx, createRadialGradient: (...a: unknown[]) => { calls.push(["gradient", ...a]); return { addColorStop: () => {} }; } } as unknown as CanvasRenderingContext2D };
}
let canvas: ReturnType<typeof fakeCtx>;
const settle = async () => { for (let i = 0; i < 6; i++) await new Promise(r => setTimeout(r, 0)); };
function mount(a: ApproxArea, city?: () => Promise<BufferGeometry | null>, lang: "ja" | "en" = "ja") {
  const host = document.createElement("div"), note = document.createElement("p");
  host.append(note);
  document.body.append(host);
  return { host, note, h: mountApproxArea(note, a, lang, city) };
}
const open = (host: HTMLElement) => host.querySelector<HTMLButtonElement>(".sp-open")!;

beforeEach(() => {
  canvas = fakeCtx();
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation((() => canvas.ctx) as never);
  rail.load.mockResolvedValue(null);
});
afterEach(() => { vi.restoreAllMocks(); rail.load.mockReset(); rail.draw.mockReset(); document.body.replaceChildren(); });

describe("approxArea (#463 records)", () => {
  it("admits exactly the 25 S03 approximate gate/transfer records, unchanged from the source file", () => {
    const got = bundle.pois.map(p => approxArea(sj, p, "ja")).filter(Boolean) as ApproxArea[];
    expect(got).toHaveLength(25);
    expect(new Set(got.map(a => a.id))).toEqual(new Set(s03.positions.map(p => p.poiId)));
    for (const p of s03.positions) {
      const a = got.find(x => x.id === p.poiId)!;
      expect([a.east, a.north, a.radiusM]).toEqual([p.east, p.north, p.uncertaintyM]);
      expect(a.name).toBe(poi(p.poiId).names[0]!.text);
      expect(a.licence.url).toBe("https://creativecommons.org/licenses/by/4.0/");
    }
    // The excluded gate stays name-only; platforms and every routable POI never qualify.
    expect(approxArea(sj, poi("poi:keio-gate:1"), "ja")).toBeNull();
    expect(bundle.pois.filter(p => p.category === "platform" || p.connectorNodeIds.length).some(p => approxArea(sj, p, "ja"))).toBe(false);
  });

  it("fails closed off the base station, on drift from the base record, and without the exact S03 credit", () => {
    const p = poi("poi:keio-gate:6");
    expect(approxArea({ key: "ikebukuro", bundle }, p, "ja")).toBeNull();
    const moved = { ...p, approximatePosition: { ...p.approximatePosition!, east: p.approximatePosition!.east + 1 } } as Poi;
    expect(approxArea({ key: "shinjuku", bundle: { ...bundle, pois: [moved] }, baseBundle: bundle }, moved, "ja")).toBeNull();
    const linked = { ...p, connectorNodeIds: ["n"] } as Poi;
    expect(approxArea({ key: "shinjuku", bundle: { ...bundle, pois: [linked] }, baseBundle: bundle }, linked, "ja")).toBeNull();
    const uncredited = { ...bundle, sources: bundle.sources.map(s => s.id === "tokyo-s03-zip" ? { ...s, attribution: "x" } : s) };
    expect(approxArea({ key: "shinjuku", bundle: uncredited }, p, "ja")).toBeNull();
    expect(approxArea(sj, p, "en")!.licence.name).toBe("CC BY 4.0 (stated at dataset level)");
  });
});

describe("drawApproxArea", () => {
  it("paints nothing when no context reaches the inset", () => {
    expect(drawApproxArea(canvas.ctx, area("poi:jreast-gate:1"), { roofs: null, rail: null })).toBeNull();
    expect(canvas.calls).toEqual([]);
  });
});

describe("mountApproxArea", () => {
  it("shows the facts once, rounded up, with the exact S03 credit, and no chart without context", async () => {
    const { host, note } = mount(area("poi:keio-gate:6"));
    expect(note.nextElementSibling?.className).toBe("sp");
    expect(open(host).textContent).toBe("概略図");
    open(host).click();
    await settle();
    const fig = host.querySelector("figure")!;
    expect(fig.textContent!.split("京王線　京王西口")).toHaveLength(2); // the name once
    expect(fig.textContent).toContain("±15 m"); // 14.1 rounded up
    expect(fig.textContent).toContain("階は未確認");
    expect(fig.textContent).toContain("NOT FOR ROUTING");
    expect(fig.textContent).toContain("2020年3月時点");
    const credit = fig.querySelector(".sp-credit")!;
    expect(credit.textContent).toBe(`${S03_CREDIT}（CC BY 4.0（データセット単位の表示））。${S03_CHANGE}`);
    expect(credit.querySelector("a")!.href).toBe("https://creativecommons.org/licenses/by/4.0/");
    expect(fig.querySelector("canvas")).toBeNull();
    expect(fig.querySelector<HTMLElement>(".sp-map")!.hidden).toBe(true);
    expect(fig.textContent).not.toContain(PLATEAU_CREDIT);
    expect(fig.textContent).not.toContain("N02-CREDIT");
    expect(rail.load).toHaveBeenCalledWith("shinjuku", expect.any(AbortSignal));
  });

  it("draws one uncertainty disc at the true point over the owned city copy, then disposes the copy", async () => {
    const a = area("poi:jreast-gate:10", "en"), geo = roof(a.east, a.north), city = vi.fn(async () => geo);
    const { host } = mount(a, city, "en");
    expect(city).not.toHaveBeenCalled(); // nothing loads before the click
    open(host).click();
    await settle();
    const arcs = canvas.calls.filter(c => c[0] === "arc"), s = insetView(a).s;
    expect(arcs).toEqual([["arc", W / 2, H / 2, a.radiusM * s, 0, Math.PI * 2]]);
    expect(canvas.calls.some(c => c[0] === "setLineDash")).toBe(true);
    expect(geo.dispose).toHaveBeenCalledTimes(1);
    const fig = host.querySelector("figure")!;
    expect(fig.textContent).toContain("±13 m");
    expect(fig.textContent).toContain(PLATEAU_CREDIT);
    expect(fig.textContent).not.toContain("N02-CREDIT");
    expect(fig.querySelector(".sp-scale")!.textContent).toMatch(/^\d+ m$/);
    // Close and reopen: one figure, context reused, no second load.
    open(host).click();
    expect(host.querySelector("figure")).toBeNull();
    open(host).click();
    await settle();
    expect(host.querySelectorAll("figure")).toHaveLength(1);
    expect(city).toHaveBeenCalledTimes(1);
  });

  it("credits N02 only when its ribbons reach the inset", async () => {
    const a = area("poi:jreast-gate:2");
    rail.load.mockResolvedValue({ station: "shinjuku", box: { x0: a.east - 5, y0: a.north - 5, x1: a.east + 5, y1: a.north + 5 },
      layers: [{ kind: "railway", tris: new Float32Array([a.east, a.north, a.east + 1, a.north, a.east, a.north + 1]) }] });
    const { host } = mount(a);
    open(host).click();
    await settle();
    expect(rail.draw).toHaveBeenCalledTimes(1);
    expect(host.querySelector("figure")!.textContent).toContain("N02-CREDIT");
  });

  it("closes with Escape and the close button, returning focus to the opener", async () => {
    const { host } = mount(area("poi:odakyu-gate:3"));
    open(host).click();
    expect(open(host).getAttribute("aria-expanded")).toBe("true");
    host.querySelector("figure")!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(host.querySelector("figure")).toBeNull();
    expect(document.activeElement).toBe(open(host));
    open(host).click();
    host.querySelector<HTMLButtonElement>(".sp-close")!.click();
    expect(host.querySelector("figure")).toBeNull();
    expect(open(host).getAttribute("aria-expanded")).toBe("false");
  });

  it("drops a late city copy and the rail request after dispose, leaving no DOM", async () => {
    const a = area("poi:jreast-gate:5"), geo = roof(a.east, a.north);
    let resolve!: (g: BufferGeometry) => void;
    const { host, h } = mount(a, () => new Promise(r => { resolve = r; }));
    open(host).click();
    await settle();
    const signal = rail.load.mock.calls[0]![1] as AbortSignal;
    h.dispose();
    expect(signal.aborted).toBe(true);
    expect(host.querySelector(".sp")).toBeNull();
    resolve(geo);
    await settle();
    expect(geo.dispose).toHaveBeenCalledTimes(1);
    expect(canvas.calls.filter(c => c[0] === "arc")).toEqual([]);
  });
});
