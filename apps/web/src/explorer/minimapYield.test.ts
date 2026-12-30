import { describe, expect, it } from "vitest";
import { anySampleClear, faceEligible, overlapSamples, rayOnQuad, insideCameraCut, minimapYield, type YieldRect } from "./minimapYield.ts";

describe("minimapYield", () => {
  it("gives way after 0.4 seconds of coverage, holds 1.5 seconds and ignores signs behind or beyond 15 m", () => {
    const map = { left: 0, right: 100, top: 0, bottom: 100 };
    const sign: YieldRect = { left: 50, right: 150, top: 50, bottom: 150, behind: false, distance: 15 };
    const state = { lastOverlap: -Infinity };
    expect(minimapYield([sign], map, 1, state)).toBe(false);
    expect(minimapYield([sign], map, 1.5, state)).toBe(true);
    expect(minimapYield([], map, 2.99, state)).toBe(true);
    expect(minimapYield([], map, 3, state)).toBe(false);
    sign.behind = true;
    expect(minimapYield([sign], map, 4, state)).toBe(false);
    sign.behind = false;
    sign.distance = 15.01;
    expect(minimapYield([sign], map, 4, state)).toBe(false);
  });

  it("keeps one steady look while signs pass under the map one after another", () => {
    const map = { left: 0, right: 100, top: 0, bottom: 100 };
    const sign: YieldRect = { left: 50, right: 150, top: 50, bottom: 150, behind: false, distance: 5 };
    // 0.3 s covered, 0.7 s gap, 0.3 s covered, 1.2 s gap, over 4 s.
    const coveredAt = (t: number) => {
      const phase = t % 2.5;
      return phase < 0.3 || (phase >= 1 && phase < 1.3);
    };
    for (const fps of [60, 30]) {
      const state = { lastOverlap: -Infinity };
      let yielded = false;
      let changes = 0;
      for (let frame = 0; frame <= 4 * fps; frame++) {
        const t = frame / fps;
        const next = minimapYield(coveredAt(t) ? [sign] : [], map, t, state);
        if (next !== yielded) changes++;
        yielded = next;
      }
      expect(changes).toBeLessThanOrEqual(2);
    }
  });

  it("gives way within 0.5 s of sustained coverage and turns solid within 2 s of it ending", () => {
    const map = { left: 0, right: 100, top: 0, bottom: 100 };
    const sign: YieldRect = { left: 50, right: 150, top: 50, bottom: 150, behind: false, distance: 5 };
    const state = { lastOverlap: -Infinity };
    let yielded = false;
    for (let frame = 0; frame <= 30; frame++) {
      yielded = minimapYield([sign], map, frame / 60, state);
      if (frame === 0 || frame === 18) expect(yielded).toBe(false);
    }
    expect(yielded).toBe(true);
    // Covered until 0.5 s; nothing covered from 0.5 s on.
    let solidAt = -1;
    for (let frame = 31; frame <= 180; frame++) {
      const t = frame / 60;
      yielded = minimapYield([], map, t, state);
      if (!yielded && solidAt < 0) solidAt = t;
      if (t > 1.5 && t <= 2.5 && solidAt >= 0) expect(yielded).toBe(false);
    }
    expect(solidAt).toBeGreaterThanOrEqual(0);
    expect(solidAt).toBeLessThanOrEqual(2.5);
    expect(yielded).toBe(false);
  });
});

describe("faceEligible", () => {
  it("rejects faces facing away, crossing the near plane, or beyond range", () => {
    const face = { centre: { x: 0, y: 0, z: 0 }, normal: { x: 0, y: 0, z: 1 }, cameraPos: { x: 0, y: 0, z: 15 }, viewZ: [-1, -1, -1, -1], near: 0.1, maxDistance: 15 };
    expect(faceEligible(face)).toBe(true);
    face.normal.z = -1;
    expect(faceEligible(face)).toBe(false);
    face.normal.z = 1;
    face.viewZ[0] = -0.05;
    expect(faceEligible(face)).toBe(false);
    face.viewZ[0] = -1;
    face.cameraPos.z = 15.01;
    expect(faceEligible(face)).toBe(false);
  });
});

describe("insideCameraCut", () => {
  it("recognizes the fully discarded core while retaining the dithered rim and disabled cut", () => {
    const end = { x: 0, y: 0, z: -2 };
    const radii = { x: 1, y: 1.2, z: 0.5, w: 0.7 };
    expect(insideCameraCut({ x: 0.7, y: 0, z: -1 }, end, radii)).toBe(true);
    expect(insideCameraCut({ x: 0.8, y: 0, z: -1 }, end, radii)).toBe(false);
    radii.y = 0;
    expect(insideCameraCut({ x: 0, y: 0, z: -1 }, end, radii)).toBe(false);
  });
});

describe("sign samples", () => {
  it("samples the clipped sign covering the minimap", () => {
    const out = Array.from({ length: 9 }, () => ({ x: 0, y: 0 }));
    const quad = [{ x: 0, y: 0 }, { x: 400, y: 0 }, { x: 400, y: 400 }, { x: 0, y: 400 }];
    const n = overlapSamples(quad, { left: 250, right: 350, top: 170, bottom: 230 }, out);
    expect(n).toBe(5);
    expect(out[0]).toEqual({ x: 300, y: 200 });
    for (const expected of [{ x: 260, y: 176 }, { x: 340, y: 176 }, { x: 340, y: 224 }, { x: 260, y: 224 }]) {
      expect(out.slice(1, n).some((point) => Math.abs(point.x - expected.x) < 1e-9 && Math.abs(point.y - expected.y) < 1e-9)).toBe(true);
    }
  });

  it("keeps samples inside a thin angled sign and the minimap", () => {
    const dx = -0.6 * 7.5 / Math.sqrt(1.36), dy = 7.5 / Math.sqrt(1.36);
    const quad = [{ x: -50 + dx, y: -38 + dy }, { x: 150 + dx, y: 82 + dy }, { x: 150 - dx, y: 82 - dy }, { x: -50 - dx, y: -38 - dy }];
    const map = { left: 0, right: 100, top: 0, bottom: 60 };
    const out = Array.from({ length: 9 }, () => ({ x: 0, y: 0 }));
    const n = overlapSamples(quad, map, out);
    expect(n).toBeGreaterThanOrEqual(3);
    for (const point of out.slice(0, n)) {
      expect(point.x).toBeGreaterThanOrEqual(map.left); expect(point.x).toBeLessThanOrEqual(map.right);
      expect(point.y).toBeGreaterThanOrEqual(map.top); expect(point.y).toBeLessThanOrEqual(map.bottom);
      const cross = quad.map((a, i) => { const b = quad[(i + 1) % 4]!; return (b.x - a.x) * (point.y - a.y) - (b.y - a.y) * (point.x - a.x); });
      expect(cross.every((v) => v >= -1e-9) || cross.every((v) => v <= 1e-9)).toBe(true);
    }
  });

  it("returns no samples for a sign outside the minimap", () => {
    const quad = [{ x: 200, y: 200 }, { x: 300, y: 200 }, { x: 300, y: 300 }, { x: 200, y: 300 }];
    expect(overlapSamples(quad, { left: 0, right: 100, top: 0, bottom: 60 }, [])).toBe(0);
  });

  it("maps a ray onto the sign face and rejects rays beside or behind it", () => {
    const a = { x: -1, y: 1, z: -5 }, b = { x: 1, y: 1, z: -5 }, c = { x: -1, y: -1, z: -5 }, o = { x: 0, y: 0, z: 0 }, p = { x: 0, y: 0, z: 0 };
    expect(rayOnQuad(o, { x: 0.1, y: 0.1, z: -1 }, a, b, c, p)).toBe(true);
    expect(p.x).toBeCloseTo(0.5); expect(p.y).toBeCloseTo(0.5); expect(p.z).toBeCloseTo(-5);
    expect(rayOnQuad(o, { x: 0.5, y: 0, z: -1 }, a, b, c, p)).toBe(false);
    expect(rayOnQuad(o, { x: 0, y: 0, z: 1 }, a, b, c, p)).toBe(false);
  });

  it("yields when any sample is clear", () => {
    expect(anySampleClear(5, (i) => i !== 3)).toBe(true);
    expect(anySampleClear(5, () => true)).toBe(false);
    expect(anySampleClear(0, () => false)).toBe(false);
  });
});
