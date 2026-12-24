// @vitest-environment jsdom
import { BufferAttribute, Mesh, Vector3, type BufferGeometry, type Material, type Scene } from "three";
import { describe, expect, it, vi } from "vitest";
import * as plan from "./surveyEyePlot.ts";
import { surveyLens } from "./surveyEye.ts";
import { DOOR, REVEAL_GLSL, WINDOW, surveyEyeReveal } from "./surveyEyeReveal.ts";
import { buildUndergroundSection, surveyEnvelope, type SectionData } from "../../../../stations/shared/undergroundSection.ts";
import i1 from "../../../../stations/ikebukuro/data/plateau-section.json" with { type: "json" };
import i2 from "../../../../stations/ikebukuro/data/plateau-envelope.json" with { type: "json" };
import s1 from "../../../../stations/shinjuku/data/plateau-section.json" with { type: "json" };
import s2 from "../../../../stations/shinjuku/data/plateau-envelope.json" with { type: "json" };

const meshOf = (m: ReturnType<typeof buildUndergroundSection>) => m.root.children.find((o): o is Mesh<BufferGeometry> => o instanceof Mesh)!;
const segDist = (u: number, v: number, s: number[]) => {
  const bx = s[2]! - s[0]!, by = s[3]! - s[1]!, l = bx * bx + by * by;
  const t = l ? Math.min(1, Math.max(0, ((u - s[0]!) * bx + (v - s[1]!) * by) / l)) : 0;
  return Math.hypot(u - s[0]! - t * bx, v - s[1]! - t * by);
};
// Exact distance to the measured boundary that the shader rebuilds at vertex o.
function edgeAt(g: BufferGeometry, o: number) {
  const p = g.getAttribute("aPanel");
  return Math.min(...[0, 1, 2, 3, 4, 5].map(k => {
    const s = g.getAttribute(`aSeg${k}`);
    return segDist(p.getX(o), p.getY(o), [s.getX(o), s.getY(o), s.getZ(o), s.getW(o)]);
  }));
}
// Borrowed index and position, in the order surveyEyeReveal copies them (Door group, then Window).
function borrowed(g: BufferGeometry) {
  const out: number[] = [], pos = g.getAttribute("position");
  for (const slot of [DOOR, WINDOW]) for (const r of g.groups) if (r.materialIndex === slot)
    for (let i = r.start; i < r.start + r.count; i++) { const v = g.index!.getX(i); out.push(pos.getX(v), pos.getY(v), pos.getZ(v)); }
  return out;
}
function guard(g: BufferGeometry) {
  const pos = g.getAttribute("position");
  if (!(pos instanceof BufferAttribute)) throw new Error("Expected a packed survey position buffer");
  const before = [Float32Array.from(pos.array as Float32Array), g.index!.array.slice(), pos.version, g.index!.version];
  const disposed = vi.fn();
  g.addEventListener("dispose", disposed);
  return () => {
    expect(pos.array).toEqual(before[0]);
    expect(g.index!.array).toEqual(before[1]);
    expect([pos.version, g.index!.version]).toEqual([before[2], before[3]]);
    expect(Object.keys(g.attributes)).toEqual(["position", "aShade"]);
    expect(disposed).not.toHaveBeenCalled();
  };
}

// Integer mm (E, N, TP). Panels in the plane N = 0 unless stated; every shape is written here, not sampled.
const xyz = [
  0, 0, 0, 900, 0, 0, 900, 0, 2100, 0, 0, 2100,                           // 0-3 door 0.9 × 2.1 m
  2000, 0, 0, 4000, 0, 0, 4000, 0, 2100, 2000, 60, 2100,                  // 4-7 door bent 60 mm: 1.7° crease, ~20 mm off plane
  4000, -500, 0, 5000, -500, 0, 6000, -500, 0,                            // 8-10 collinear
  7000, 0, 0, 9000, 0, 0, 9000, 0, 50, 7000, 0, 50,                       // 11-14 sliver 2 m × 50 mm
  0, 1000, 0, 900, 1000, 0, 900, 2000, 0,                                 // 15-17 lying flat
  12000, 0, 0, 13200, 0, 0, 13200, 0, 1000, 12600, 0, 1000, 12600, 0, 2100, 12000, 0, 2100, // 18-23 L door
  10000, 0, 900, 11200, 0, 900, 11200, 0, 2100, 10600, 0, 2100, 10000, 0, 2100,              // 24-28 window, split top
  0, -5000, 0, 5000, -5000, 0, 0, -9000, 0,                               // 29-31 floor
];
const synthetic: SectionData = {
  schema: "gteki.plateau.section/1", sourceSha256: "0".repeat(64), origin: [35.687, 139.6994, 0], xyz,
  floor: [29, 30, 31], wall: [], fitment: [],
  door: [0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7, 8, 9, 10, 11, 12, 13, 11, 13, 14, 15, 16, 17, 18, 19, 20, 18, 20, 21, 18, 21, 22, 18, 22, 23],
  window: [24, 25, 26, 24, 26, 27, 24, 27, 28],
};

describe("fitted Door and Window panels on the measured polygons", () => {
  it("frames real flat panels and leaves bent, collinear, thin and level ones on the previous finish", () => {
    const model = buildUndergroundSection(synthetic, "shinjuku"), g = meshOf(model).geometry, check = guard(g);
    const reveal = surveyEyeReveal(meshOf(model))!;
    try {
      expect(reveal.stats).toMatchObject({ panels: 7, fitted: 3, triangles: 15, fittedTriangles: 9,
        fallback: { degenerate: 1, tilted: 1, nonPlanar: 1, sliver: 1, nonManifold: 0, crowded: 0 } });
      const r = reveal.geometry, p = r.getAttribute("aPanel");
      expect(Array.from(r.getAttribute("position").array)).toEqual(borrowed(g));
      expect(r.groups).toEqual([{ start: 0, count: 36, materialIndex: 0 }, { start: 36, count: 9, materialIndex: 1 }]);
      const tri = (t: number) => [0, 1, 2].map(k => 3 * t + k);
      // Door rectangle: 42 mm channel, base edge known to both triangles, frame spans the full measured size.
      for (const o of [...tri(0), ...tri(1)]) { expect(p.getZ(o)).toBeCloseTo(.042, 6); expect(p.getW(o)).toBe(1); expect(edgeAt(r, o)).toBeLessThan(1e-6); }
      expect(Math.max(...[...tri(0), ...tri(1)].map(o => p.getX(o)))).toBeCloseTo(.9, 5);
      expect(Math.max(...[...tri(0), ...tri(1)].map(o => p.getY(o)))).toBeCloseTo(2.1, 5);
      // Bent, collinear, thin and level panels carry no frame.
      for (const t of [2, 3, 4, 5, 6, 7]) for (const o of tri(t)) expect(p.getZ(o)).toBe(0);
      // L door: six edges, still fitted; every vertex sits on its own measured boundary.
      for (const t of [8, 9, 10, 11]) for (const o of tri(t)) { expect(p.getZ(o)).toBeGreaterThan(0); expect(edgeAt(r, o)).toBeLessThan(1e-6); }
      // Window: the split top edge is one straight segment, 30 mm channel, no plinth.
      for (const t of [12, 13, 14]) for (const o of tri(t)) { expect(p.getZ(o)).toBeCloseTo(.03, 6); expect(p.getW(o)).toBe(0); }
      const segs = new Set<string>();
      for (const o of [...tri(12), ...tri(13), ...tri(14)]) for (let k = 0; k < 6; k++) {
        const s = r.getAttribute(`aSeg${k}`);
        if (s.getX(o) < 100) segs.add([s.getX(o), s.getY(o), s.getZ(o), s.getW(o)].map(x => x.toFixed(4)).join());
      }
      expect(segs.size).toBe(4);
    } finally {
      reveal.dispose();
      check();
      model.dispose();
    }
  });

  it("keeps the shader path free of the entry datum, heading and plan wash", () => {
    expect(REVEAL_GLSL).not.toMatch(/\b(datum|axis|plan|wash|wallU|surveyOcc)\b/);
  });

  for (const [id, source, cover] of [["shinjuku", s1, s2], ["ikebukuro", i1, i2]] as const) {
    it(`fits the real ${id} panels without touching the section, within the seven draws, same from two entries`, () => {
      const d = source as unknown as SectionData, model = buildUndergroundSection(d, id), section = meshOf(model);
      const g = section.geometry, check = guard(g);
      const reveal = surveyEyeReveal(section)!;
      const tris = ((d.door ?? []).length + (d.window ?? []).length) / 3;
      try {
        expect(reveal.stats.triangles).toBe(tris);
        expect(Array.from(reveal.geometry.getAttribute("position").array)).toEqual(borrowed(g));
        const s = reveal.stats, f = s.fallback;
        expect(s.fitted + Object.values(f).reduce((a, b) => a + b, 0)).toBe(s.panels);
        // Both surveyed shells fit over 98% of the panel area. Slivers and warped panels keep their old finish.
        expect(s.fittedAreaM2 / s.areaM2).toBeGreaterThan(.98);
        const p = reveal.geometry.getAttribute("aPanel");
        // Earcut adds no interior points: each fitted vertex lies on its panel's measured boundary
        // (a merged straight run may bow by a few mm), inside the panel's own bounding frame.
        let worst = 0, low = 0;
        for (let o = 0; o < p.count; o++) if (p.getZ(o) > 0) {
          worst = Math.max(worst, edgeAt(reveal.geometry, o));
          low = Math.min(low, p.getX(o), p.getY(o));
        }
        expect(worst).toBeLessThan(.004);
        expect(low).toBeGreaterThanOrEqual(-1e-6);
      } finally { reveal.dispose(); }
      check();

      const plot = { available: false, update: vi.fn(), dispose: vi.fn() } as const;
      vi.spyOn(plan, "surveyEyePlot").mockReturnValue(plot);
      const lens = surveyLens(model.root, surveyEnvelope(cover as unknown as Parameters<typeof surveyEnvelope>[0], d, id));
      const host = document.createElement("div");
      document.body.append(host);
      const enter = (v: Vector3 | null) => lens.open(host, "en", id === "ikebukuro", v, () => {})!;
      type Part = Mesh<BufferGeometry, Material[]>;
      const parts = (scene: Scene) => scene.children.filter((o): o is Part => o instanceof Mesh);
      // Groups that have a material are the draws three.js issues for this scene.
      const draws = (scene: Scene) => parts(scene).reduce((n, o) => n + o.geometry.groups.filter(r => o.material[r.materialIndex ?? 0]).length, 0);
      const opening = (scene: Scene) => parts(scene).find(o => o.geometry.name === "survey-eye-reveal")!;
      try {
        const a = enter(null), first = a.frame(0).position.clone();
        const key = (code: string, down: boolean) => window.dispatchEvent(new KeyboardEvent(down ? "keydown" : "keyup", { code }));
        key("KeyW", true);
        for (let i = 0; i < 200; i++) a.frame(.05);
        key("KeyW", false);
        const second = a.frame(0).position.clone().setY(a.frame(0).position.y - 1.58);
        expect(second.distanceTo(first)).toBeGreaterThan(5);
        const geometryA = opening(a.scene).geometry, matsA = opening(a.scene).material.map(m => m.name);
        expect(draws(a.scene)).toBeLessThanOrEqual(7);
        a.dispose();
        const b = enter(second);
        expect(opening(b.scene).geometry).toBe(geometryA);
        expect(opening(b.scene).material.map(m => m.name)).toEqual(matsA);
        expect(matsA).toEqual(["survey-finish-3-fitted", "survey-finish-4-fitted"]);
        expect(draws(b.scene)).toBeLessThanOrEqual(7);
        b.dispose();
        expect(opening(b.scene).material).toEqual([]);
      } finally {
        lens.dispose();
        host.remove();
        vi.restoreAllMocks();
      }
      check();
      model.dispose();
    });
  }
});
