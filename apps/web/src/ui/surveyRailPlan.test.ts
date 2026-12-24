// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
// 2026-12-17 JST: the N02 rail plan reads only the two pinned GLBs, keeps kind + true (E, N) ribbons, fails closed per station.
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import { drawSurveyRailPlan, loadSurveyRailPlan, N02_CREDIT, readSurveyRailGlb, type SurveyRailPlan } from "./surveyRailPlan.ts";

type Station = "shinjuku" | "ikebukuro";
const FILE = {
  shinjuku: new URL("../../../../stations/shinjuku/gteki/context/ksj_n02_2025_r700.glb", import.meta.url),
  ikebukuro: new URL("../../../../stations/ikebukuro/gteki/context/ksj_n02_2025_r700.glb", import.meta.url),
};
const SHA = { shinjuku: "948ccf74fac3db372209d8694b6493d91f6513772dc22dc8b9c8337a4d45c69b", ikebukuro: "28ae48bc9ea9798587d57a9a6649b3ea0a23119ae1705db7530cd4c0b1bf94ec" };
const RECEIPT = {
  shinjuku: "../../../../docs/gis/context/overlay-shinjuku-r700-origin-only-station-railway-3634f797c63e8c721bcf.json",
  ikebukuro: "../../../../docs/gis/context/overlay-ikebukuro-r700-ikebukuro-station-enu-v0-station-railway-70f286365793c8e9acf3.json",
};
// Float32 accessor extents of both meshes, as (E, N) with N = -renderer z.
const BOX = {
  shinjuku: { x0: -664.1298217773438, x1: 594.7406616210938, y0: -646.3565673828125, y1: 699.8374633789062 },
  ikebukuro: { x0: -623.7451171875, x1: 691.0387573242188, y0: -629.2803344726562, y1: 658.4437866210938 },
};
const TRIS = { shinjuku: [360, 64], ikebukuro: [170, 16] };

const bytes = async (s: Station) => { const b = await readFile(FILE[s]); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer; };
const layout = (buf: ArrayBuffer) => {
  const dv = new DataView(buf), jl = dv.getUint32(12, true);
  return { dv, b0: 28 + jl, j: JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 20, jl))) };
};
/** Same-length byte substitution of the first match. */
function swap(buf: ArrayBuffer, from: string, to: string): ArrayBuffer {
  const out = buf.slice(0), u = new Uint8Array(out), f = new TextEncoder().encode(from), t = new TextEncoder().encode(to);
  expect(t.length).toBe(f.length);
  const at = Buffer.from(u).indexOf(Buffer.from(f));
  expect(at).toBeGreaterThan(0);
  u.set(t, at);
  return out;
}
const edit = (buf: ArrayBuffer, fn: (dv: DataView, b0: number, j: any) => void) => {
  const out = buf.slice(0), { b0, j } = layout(out);
  fn(new DataView(out), b0, j);
  return out;
};
const serve = (over: Partial<Record<Station, () => Promise<Response>>> = {}) => vi.fn(async (url: URL | string, init?: RequestInit) => {
  expect(init?.signal).toBeInstanceOf(AbortSignal);
  const path = fileURLToPath(String(url)), s: Station = path.includes("/shinjuku/") ? "shinjuku" : "ikebukuro";
  return over[s] ? over[s]!() : new Response(new Uint8Array(await readFile(path)));
});

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("genuine N02 sources", () => {
  it.each(["shinjuku", "ikebukuro"] as const)("%s: pinned bytes and the receipt credit match", async (s) => {
    const buf = await bytes(s), receipt = JSON.parse(await readFile(new URL(RECEIPT[s], import.meta.url), "utf8"));
    expect(createHash("sha256").update(new Uint8Array(buf)).digest("hex")).toBe(SHA[s]);
    expect(receipt.outputs.glb.sha256).toBe(SHA[s]);
    expect(receipt.credit).toBe(N02_CREDIT);
    expect(layout(buf).j.asset.copyright).toBe(N02_CREDIT);
  });

  it.each(["shinjuku", "ikebukuro"] as const)("%s: kind + true counter-clockwise (E, N) ribbons, nothing else", async (s) => {
    const plan = readSurveyRailGlb(await bytes(s), s)!;
    expect(plan).not.toBeNull();
    expect(Object.keys(plan).sort()).toEqual(["box", "layers", "station"]);
    expect(plan.station).toBe(s);
    expect(plan.layers.map(l => [l.kind, l.tris.length / 6])).toEqual([["railway", TRIS[s][0]], ["station", TRIS[s][1]]]);
    for (const k of ["x0", "x1", "y0", "y1"] as const) expect(plan.box[k]).toBeCloseTo(BOX[s][k], 3);
    // North is +y: the receipt's centre-line ENU bbox lies inside the ribbon extent with the same sign.
    const r = JSON.parse(await readFile(new URL(RECEIPT[s], import.meta.url), "utf8")).bbox_local_ENU;
    expect(plan.box.y1).toBeGreaterThan(r.max[1]); expect(plan.box.y1 - r.max[1]).toBeLessThan(2);
    expect(plan.box.y0).toBeLessThan(r.min[1]); expect(r.min[1] - plan.box.y0).toBeLessThan(2);
    for (const { kind, tris } of plan.layers) {
      expect(Object.keys(plan.layers.find(l => l.kind === kind)!).sort()).toEqual(["kind", "tris"]);
      for (let i = 0; i < tris.length; i += 6) {
        const cr = (tris[i + 2]! - tris[i]!) * (tris[i + 5]! - tris[i + 1]!) - (tris[i + 3]! - tris[i + 1]!) * (tris[i + 4]! - tris[i]!);
        expect(cr).toBeGreaterThan(0);
      }
      for (let i = 0; i < tris.length; i += 2) expect(Math.hypot(tris[i]!, tris[i + 1]!)).toBeLessThan(702);
    }
    const text = JSON.stringify(plan);
    for (const leak of ["出典", "NOT_FOR_ROUTING", "ksj", "ctx_", "z_m", "frame", SHA[s]]) expect(text).not.toContain(leak);
  });

  it("each file is accepted only for its own station", async () => {
    expect(readSurveyRailGlb(await bytes("ikebukuro"), "shinjuku")).toBeNull();
    expect(readSurveyRailGlb(await bytes("shinjuku"), "ikebukuro")).toBeNull();
    expect(readSurveyRailGlb(await bytes("shinjuku"), "yamanote" as Station)).toBeNull();
  });
});

describe("loadSurveyRailPlan", () => {
  it("fetches nothing at import time", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    vi.resetModules();
    await import("./surveyRailPlan.ts");
    expect(fetch).not.toHaveBeenCalled();
  });

  it("loads each station from its own static sidecar URL", async () => {
    const fetch = serve();
    vi.stubGlobal("fetch", fetch);
    const sj = await loadSurveyRailPlan("shinjuku", new AbortController().signal);
    const ik = await loadSurveyRailPlan("ikebukuro", new AbortController().signal);
    expect(fetch.mock.calls.map(c => fileURLToPath(String(c[0])))).toEqual([fileURLToPath(FILE.shinjuku), fileURLToPath(FILE.ikebukuro)]);
    expect(sj?.layers.map(l => l.tris.length / 6)).toEqual(TRIS.shinjuku);
    expect(ik?.layers.map(l => l.tris.length / 6)).toEqual(TRIS.ikebukuro);
  });

  it("rejects tainted bytes by hash even when the layout still reads, without touching the other station", async () => {
    const tainted = edit(await bytes("shinjuku"), (dv, b0) => dv.setUint32(b0, dv.getUint32(b0, true) ^ 1, true)); // last mantissa bit of vertex 0 x
    expect(readSurveyRailGlb(tainted, "shinjuku")).not.toBeNull();
    vi.stubGlobal("fetch", serve({ shinjuku: async () => new Response(tainted) }));
    expect(await loadSurveyRailPlan("shinjuku", new AbortController().signal)).toBeNull();
    expect(await loadSurveyRailPlan("ikebukuro", new AbortController().signal)).not.toBeNull();
  });

  it("resolves null for HTTP, network, length, abort and unknown station failures", async () => {
    const sig = () => new AbortController().signal;
    vi.stubGlobal("fetch", serve({ shinjuku: async () => new Response("missing", { status: 404 }) }));
    expect(await loadSurveyRailPlan("shinjuku", sig())).toBeNull();
    vi.stubGlobal("fetch", serve({ shinjuku: () => Promise.reject(new TypeError("offline")) }));
    expect(await loadSurveyRailPlan("shinjuku", sig())).toBeNull();
    const long = new Uint8Array((await bytes("ikebukuro")).byteLength + 4);
    long.set(new Uint8Array(await bytes("ikebukuro")));
    vi.stubGlobal("fetch", serve({ ikebukuro: async () => new Response(long) }));
    expect(await loadSurveyRailPlan("ikebukuro", sig())).toBeNull();

    const fetch = serve();
    vi.stubGlobal("fetch", fetch);
    const gone = new AbortController(); gone.abort();
    expect(await loadSurveyRailPlan("ikebukuro", gone.signal)).toBeNull();
    expect(await loadSurveyRailPlan("yamanote" as Station, sig())).toBeNull();
    expect(fetch).not.toHaveBeenCalled();

    const late = new AbortController(), real = await bytes("ikebukuro");
    vi.stubGlobal("fetch", serve({ ikebukuro: async () => { late.abort(); return new Response(real); } }));
    expect(await loadSurveyRailPlan("ikebukuro", late.signal)).toBeNull();
  });
});

describe("readSurveyRailGlb fails closed", () => {
  const cases: [string, (b: ArrayBuffer) => ArrayBuffer][] = [
    ["truncated", b => b.slice(0, b.byteLength - 4)],
    ["bad magic", b => edit(b, dv => dv.setUint32(0, 0x46546c68, true))],
    ["bad GLB length", b => edit(b, dv => dv.setUint32(8, 1, true))],
    ["invalid UTF-8 JSON", b => edit(b, dv => dv.setUint8(21, 0xff))],
    ["credit altered", b => swap(b, "国土交通省国土数値", "国土交通局国土数値")],
    ["routing flag altered", b => swap(b, "NOT_FOR_ROUTING", "NOT_FOR_ROUTINX")],
    ["kind swapped", b => swap(b, '"kind":"railway"', '"kind":"station"')],
    ["not triangles", b => swap(b, '"mode":4', '"mode":1')],
    ["NaN vertex", b => edit(b, (dv, b0) => dv.setFloat32(b0, NaN, true))],
    ["vertex off the symbolic z", b => edit(b, (dv, b0) => dv.setFloat32(b0 + 4, dv.getFloat32(b0 + 4, true) + 1, true))],
    ["vertex outside the 700 m clip", b => edit(b, (dv, b0) => dv.setFloat32(b0, 5000, true))],
    ["index out of range", b => edit(b, (dv, b0, j) => dv.setUint32(b0 + j.bufferViews[1].byteOffset, 0xffffffff, true))],
  ];
  it.each(["shinjuku", "ikebukuro"] as const)("%s", async (s) => {
    const real = await bytes(s);
    for (const [name, corrupt] of cases) expect(readSurveyRailGlb(corrupt(real), s), name).toBeNull();
    expect(readSurveyRailGlb(real, s)).not.toBeNull();
  });
});

function fakeCtx() {
  const calls: unknown[][] = [], t: Record<string | symbol, unknown> = {};
  return Object.assign(new Proxy(t, {
    get: (_, k) => k in t ? t[k] : (...a: unknown[]) => { calls.push([k, ...a, ...(k === "fill" ? [t.fillStyle] : k === "stroke" ? [t.strokeStyle, t.lineWidth] : [])]); },
    set: (_, k, v) => { t[k] = v; return true; },
  }), { calls }) as unknown as CanvasRenderingContext2D & { calls: unknown[][] };
}

describe("drawSurveyRailPlan", () => {
  const plan = async () => readSurveyRailGlb(await bytes("ikebukuro"), "ikebukuro") as SurveyRailPlan;

  it("fills true ribbons north-up and widens thin ones to a minimum on-screen width, with no text", async () => {
    const p = await plan(), ctx = fakeCtx();
    drawSurveyRailPlan(ctx, p, { cx: 10, cy: 20, s: 0.5 }, 800, 600);
    const names = ctx.calls.map(c => c[0]);
    expect(names[0]).toBe("save"); expect(names.at(-1)).toBe("restore");
    expect(ctx.calls[1]).toEqual(["transform", 0.5, 0, 0, -0.5, 400 - 5, 300 + 10]);
    expect(names.filter(n => String(n).includes("Text"))).toEqual([]);
    expect(names.filter(n => n === "moveTo")).toHaveLength(TRIS.ikebukuro[0]! + TRIS.ikebukuro[1]!);
    const fills = ctx.calls.filter(c => c[0] === "fill"), strokes = ctx.calls.filter(c => c[0] === "stroke");
    expect(fills.map(c => c.slice(1))).toEqual([["nonzero", "#566f88"], ["nonzero", "#9db3c9"]]);
    expect(strokes.map(c => [c[1], Number(c[2]).toFixed(3)])).toEqual([["#566f88", "1.100"], ["#9db3c9", "3.000"]]);
    for (const [, , color] of fills) {
      const [r, g, b] = [1, 3, 5].map(i => parseInt(String(color).slice(i, i + 2), 16)) as [number, number, number];
      expect(b).toBeGreaterThan(g); expect(g).toBeGreaterThan(r); // blue-grey, never amber or magenta
    }
  });

  it("draws true width only once ribbons are wider than the minimum", async () => {
    const ctx = fakeCtx();
    drawSurveyRailPlan(ctx, await plan(), { cx: 0, cy: 0, s: 2 }, 800, 600);
    expect(ctx.calls.filter(c => c[0] === "fill")).toHaveLength(2);
    expect(ctx.calls.filter(c => c[0] === "stroke")).toHaveLength(0);
  });

  it("does nothing off-screen or for a bad view", async () => {
    const p = await plan();
    for (const [v, w, h] of [[{ cx: 5000, cy: 0, s: 1 }, 800, 600], [{ cx: 0, cy: 0, s: 0 }, 800, 600], [{ cx: NaN, cy: 0, s: 1 }, 800, 600], [{ cx: 0, cy: 0, s: 1 }, 0, 600]] as const) {
      const ctx = fakeCtx();
      drawSurveyRailPlan(ctx, p, v, w, h);
      expect(ctx.calls).toEqual([]);
    }
  });
});
