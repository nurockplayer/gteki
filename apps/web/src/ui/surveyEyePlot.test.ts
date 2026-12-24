// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { BufferGeometry, Float32BufferAttribute, Group, Mesh, Vector3 } from "three";
import { surveyEyePlot, surveyPlotCutter, type PlanCut } from "./surveyEyePlot.ts";
import { buildUndergroundSection, surveyEnvelope, type SectionData } from "../../../../stations/shared/undergroundSection.ts";
import i1 from "../../../../stations/ikebukuro/data/plateau-section.json" with { type: "json" };
import i2 from "../../../../stations/ikebukuro/data/plateau-envelope.json" with { type: "json" };
import s1 from "../../../../stations/shinjuku/data/plateau-section.json" with { type: "json" };
import s2 from "../../../../stations/shinjuku/data/plateau-envelope.json" with { type: "json" };

const v = (x: number, y = 0, z = 0) => new Vector3(x, y, z);
type Quad = [number, Vector3, Vector3, Vector3, Vector3];
function mesh(...quads: Quad[]) {
  const g = new BufferGeometry(), pos: number[] = [], ix: number[] = [];
  for (const [group, a, b, c, d] of quads) {
    g.addGroup(ix.length, 6, group);
    for (const p of [a, b, c, d, c, a]) { pos.push(p.x, p.y, p.z); ix.push(ix.length); }
  }
  g.setAttribute("position", new Float32BufferAttribute(pos, 3));
  g.setIndex(ix);
  return new Mesh(g);
}
const deck = (l: number, r: number, y: number, end = y, n = -5, s = 5, group = 0): Quad =>
  [group, v(l, y, n), v(r, end, n), v(r, end, s), v(l, y, s)];
const wallX = (x: number, lo: number, hi: number, group = 1, n = -5, s = 5): Quad =>
  [group, v(x, lo, n), v(x, lo, s), v(x, hi, s), v(x, hi, n)];
const area = (f: number[]) => f.reduce((sum, _, i) => i % 2 ? sum : sum + f[i]! * f[(i + 3) % f.length]! - f[(i + 2) % f.length]! * f[i + 1]!, 0) / 2;
const total = (cut: PlanCut) => cut.floor.reduce((sum, f) => sum + area(f), 0);
function inside(cut: PlanCut, x: number, z: number) {
  return cut.floor.some(f => {
    let odd = false;
    for (let i = 0, j = f.length - 2; i < f.length; j = i, i += 2) {
      if ((f[i + 1]! > z) !== (f[j + 1]! > z) && x < f[i]! + (z - f[i + 1]!) * (f[j]! - f[i]!) / (f[j + 1]! - f[i + 1]!)) odd = !odd;
    }
    return odd;
  });
}

describe("survey plan cut from measured triangles", () => {
  it("paints only the deck at the foot's level and clips a ramp to the +-0.5 m band", () => {
    const section = mesh(deck(-10, 0, 0), deck(0, 10, 3), deck(20, 25, 0), deck(0, 10, 0, 2, 10, 14), deck(-10, 0, 3.6),
      wallX(-10, -3, 6), wallX(10, 3, 6), wallX(-4, 0, 2.2, 2), wallX(-6, 0, 2.2, 3), wallX(-8, 0, 2.2, 4), [0, v(-3, 0, 0), v(-3, 0, 1), v(-3, 3, 1), v(-3, 3, 0)]);
    const envelope = mesh(wallX(-9, -1, 5, 1), [0, v(-10, 0.5, -5), v(0, 2, -5), v(0, 2, 5), v(-10, 0.5, 5)]);
    const cut = surveyPlotCutter(section, envelope);
    const low = cut(-5, 0, 0), high = cut(5, 3, 0);
    expect(total(low)).toBeCloseTo(100 + 50 + 2.5 * 4, 4);
    expect(low.floor.every(f => area(f) > 0)).toBe(true);
    expect(inside(low, -5, 0)).toBe(true);
    expect(inside(low, 5, 0)).toBe(false);
    expect(total(high)).toBeCloseTo(100, 4);
    expect(inside(high, -5, 0)).toBe(false);
    expect(low.lines[1]).toEqual(expect.arrayContaining([-10, -5, -10, 5].map(n => expect.closeTo(n, 5))));
    expect(low.lines[1]).toHaveLength(8); // x=-10 wall (two triangles), the x=10 parapet sits on the upper deck
    expect(high.lines[1]!.filter((_, i) => i % 2 === 0 && Math.abs(_ - 10) < 1e-5)).toHaveLength(4);
    expect([low.lines[2]!.length, low.lines[3]!.length, low.lines[4]!.length, low.lines[5]!.length]).toEqual([8, 8, 8, 8]);
    expect(low.lines[5]!.filter((x, i) => i % 2 === 0 && Math.abs(x + 9) > 1e-5)).toEqual([]); // ceiling group is never drawn
    expect(low.lines[0]).toEqual([]);
  });

  it("applies non-identity world transforms of both meshes", () => {
    const section = mesh(deck(-10, 0, 0), wallX(-8, 0, 3)), envelope = mesh(wallX(-2, 0, 3, 1));
    const parent = new Group();
    parent.position.set(108, 28, -112);
    parent.rotation.y = Math.PI / 2;
    parent.add(section);
    envelope.position.set(110, 28, -107);
    parent.updateMatrixWorld();
    envelope.updateMatrixWorld();
    const foot = v(-5).applyMatrix4(section.matrixWorld), cut = surveyPlotCutter(section, envelope)(foot.x, foot.y, foot.z);
    expect(total(cut)).toBeCloseTo(100, 3);
    expect(inside(cut, foot.x, foot.z)).toBe(true);
    const w = [v(-8, 1, -5), v(-8, 1, 5)].map(p => p.applyMatrix4(section.matrixWorld));
    for (const p of w) expect(cut.lines[1]).toEqual(expect.arrayContaining([expect.closeTo(p.x, 4), expect.closeTo(p.z, 4)]));
    expect(cut.lines[5]!.filter((x, i) => i % 2 === 0)).toEqual([108, 108, 108, 108].map(n => expect.closeTo(n, 5)));
    expect(section.geometry.getAttribute("position").getX(0)).toBe(-10);
  });

  for (const [id, source, cover, start] of [
    ["shinjuku", s1, s2, v(71, 33.333, -486)],
    ["ikebukuro", i1, i2, v(-161, 27.91, -129)],
  ] as const) {
    it(`finds the measured floor under the real ${id} start and walls within the 64 m view`, () => {
      const d = source as unknown as SectionData, model = buildUndergroundSection(d, id);
      const section = model.root.children.find((o): o is Mesh<BufferGeometry> => o instanceof Mesh)!;
      section.updateWorldMatrix(true, false);
      const envelope = new Mesh(surveyEnvelope(cover as unknown as Parameters<typeof surveyEnvelope>[0], d, id));
      try {
        const cut = surveyPlotCutter(section, envelope)(start.x, start.y, start.z);
        expect(inside(cut, start.x, start.z)).toBe(true);
        const near = (s: number[]) => s.some((x, i) => i % 2 === 0 && Math.abs(x - start.x) < 32 && Math.abs(s[i + 1]! - start.z) < 32);
        expect(near(cut.lines[1]!)).toBe(true);
        expect(cut.floor.length).toBeGreaterThan(0);
      } finally { envelope.geometry.dispose(); model.dispose(); }
    });
  }
});

describe("survey plan canvas", () => {
  afterEach(() => { vi.restoreAllMocks(); });
  function fake(log: string[]) {
    const t: Record<string | symbol, unknown> = {};
    const ctx: unknown = new Proxy(t, {
      get: (o, k) => k in o ? o[k] : (..._: unknown[]) => { log.push(String(k)); return ctx; },
      set: (o, k, value) => { o[k] = value; return true; },
    });
    return ctx;
  }

  it("draws at fixed 2x size, recuts only on real movement or transform change, redraws for yaw", () => {
    const logs = new Map<HTMLCanvasElement, string[]>();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(function (this: HTMLCanvasElement) {
      const log: string[] = [];
      logs.set(this, log);
      return fake(log) as never;
    });
    const parent = new Group(), section = mesh(deck(-30, 30, 0, 0, -30, 30), wallX(4, 0, 3)), envelope = mesh();
    parent.add(section);
    parent.updateMatrixWorld();
    const canvas = document.createElement("canvas"), plot = surveyEyePlot(section, envelope, canvas, true);
    expect(plot.available).toBe(true);
    const layer = [...logs.keys()].find(k => k !== canvas)!;
    const count = () => [logs.get(layer)!.filter(n => n === "clearRect").length, logs.get(canvas)!.filter(n => n === "drawImage").length];
    expect([canvas.width, canvas.height, canvas.style.width, canvas.style.pointerEvents]).toEqual([360, 360, "180px", "none"]);
    expect(layer.width * layer.height * 4 + 360 * 360 * 4).toBeLessThan(2 * 1024 * 1024);
    plot.update(v(0), 0);
    expect(count()).toEqual([1, 1]);
    plot.update(v(0), 0.001);
    expect(count()).toEqual([1, 1]);
    plot.update(v(0), 0.5);
    expect(count()).toEqual([1, 2]);
    plot.update(v(1), 0.5);
    expect(count()).toEqual([1, 3]);
    plot.update(v(1, 0.2), 0.5);
    expect(count()).toEqual([1, 3]);
    plot.update(v(7), 0.5);
    expect(count()).toEqual([2, 4]);
    plot.update(v(7, 0.45), 0.5);
    expect(count()).toEqual([3, 5]);
    parent.position.x = 0.5;
    parent.updateMatrixWorld();
    plot.update(v(7, 0.45), 0.5);
    expect(count()).toEqual([4, 6]);
    plot.update(v(Number.NaN), 0);
    expect(count()).toEqual([4, 6]);
    plot.dispose();
    plot.update(v(20), 1);
    expect(count()).toEqual([4, 6]);
    expect(layer.width).toBe(0);
  });

  it("reports the plot as unavailable if the second drawing surface failed", () => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValueOnce(fake([]) as never).mockReturnValue(null);
    const plot = surveyEyePlot(mesh(), mesh(), document.createElement("canvas"), true);
    expect(plot.available).toBe(false);
    plot.dispose();
  });

  it("is a no-op without a 2D context", () => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
    const plot = surveyEyePlot(mesh(deck(-1, 1, 0)), mesh(), document.createElement("canvas"), false);
    expect(plot.available).toBe(false);
    expect(() => { plot.update(v(0), 0); plot.dispose(); }).not.toThrow();
  });
});
