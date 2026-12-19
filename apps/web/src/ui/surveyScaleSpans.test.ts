import { describe, expect, it } from "vitest";
import { BufferGeometry, Float32BufferAttribute, Mesh, Vector3 } from "three";
import { surveyEyeGround } from "./surveyEyeGround.ts";
import { surveyScaleSpans, type ScaleSpan } from "./surveyScaleSpans.ts";
import { buildUndergroundSection, surveyEnvelope, type SectionData } from "../../../../stations/shared/undergroundSection.ts";
import i1 from "../../../../stations/ikebukuro/data/plateau-section.json" with { type: "json" };
import i2 from "../../../../stations/ikebukuro/data/plateau-envelope.json" with { type: "json" };
import s1 from "../../../../stations/shinjuku/data/plateau-section.json" with { type: "json" };
import s2 from "../../../../stations/shinjuku/data/plateau-envelope.json" with { type: "json" };

const v = (x: number, y = 0, z = 0) => new Vector3(x, y, z);
type Quad = [number, Vector3, Vector3, Vector3, Vector3];
// Duplicated vertices per quad, as in survey imports; welding happens on exact positions.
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
const rect = (x0: number, x1: number, z0: number, z1: number, y = 0, group = 0, y1 = y): Quad =>
  [group, v(x0, y, z0), v(x1, y1, z0), v(x1, y1, z1), v(x0, y, z1)];
const wallX = (x: number, group = 1, z = 4, h = 3): Quad => [group, v(x, 0, -z), v(x, 0, z), v(x, h, z), v(x, h, -z)];
const postZ = (z: number): Quad => [2, v(-0.1, 0, z), v(0.1, 0, z), v(0.1, 2.5, z), v(-0.1, 2.5, z)];
const ground = (floor: Quad[], over: Quad[] = []) => surveyEyeGround(mesh(...floor), mesh(...over));
const flat = rect(-10, 10, -10, 10);

// Every invariant the people-for-scale view relies on, re-proved on the full swept rectangle.
function check(g: ReturnType<typeof surveyEyeGround>, foot: Vector3, spans: ScaleSpan[]) {
  const box = ({ a, b }: ScaleSpan) => [Math.min(a.x, b.x) - 0.68, Math.max(a.x, b.x) + 0.68,
    Math.min(a.z, b.z) - 0.68, Math.max(a.z, b.z) + 0.68] as const;
  spans.forEach((s, k) => {
    const { a, b } = s, len = a.distanceTo(b);
    expect([a.x, a.y, a.z, b.x, b.y, b.z].every(Number.isFinite)).toBe(true);
    expect((a.x === b.x) !== (a.z === b.z)).toBe(true);
    expect(a.y).toBe(b.y);
    expect(Math.abs(a.y - foot.y)).toBeLessThanOrEqual(0.002);
    expect(len).toBeGreaterThanOrEqual(2.4 - 1e-6);
    expect(len).toBeLessThanOrEqual(8);
    expect(Math.abs(len / 0.6 - Math.round(len / 0.6))).toBeLessThan(1e-6);
    expect(g.sweep(a, b, true)).not.toBeNull();
    for (let i = 0; i <= 20; i++) {
      const point = a.clone().lerp(b, i / 20);
      expect(g.seat(point)).toBe(true);
      expect(g.stand(point)?.y).toBeCloseTo(point.y, 5);
    }
    const d = b.clone().sub(a), t = Math.max(0, Math.min(1, foot.clone().sub(a).dot(d) / d.lengthSq()));
    expect(a.clone().addScaledVector(d, t).distanceTo(foot)).toBeGreaterThanOrEqual(2.5);
    const [x0, x1, z0, z1] = box(s);
    for (const o of spans.slice(k + 1)) {
      const [p0, p1, q0, q1] = box(o);
      expect(x0 - 1.2 >= p1 - 1e-9 || p0 - 1.2 >= x1 - 1e-9 || z0 - 1.2 >= q1 - 1e-9 || q0 - 1.2 >= z1 - 1e-9).toBe(true);
    }
  });
}

describe("swept human-scale rectangle on measured FloorSurface", () => {
  it("needs the floor to reach 0.68 m past both endpoints on X and Z", () => {
    const g = ground([flat]);
    expect(g.sweep(v(-2), v(2))).toBeCloseTo(0, 6);
    expect(g.sweep(v(6), v(9.3))).toBeCloseTo(0, 6);
    expect(g.sweep(v(6), v(9.4))).toBeNull();
    expect(g.sweep(v(0, 0, 9.3), v(2, 0, 9.3))).toBeCloseTo(0, 6);
    expect(g.sweep(v(0, 0, 9.4), v(2, 0, 9.4))).toBeNull();
    expect(g.sweep(v(0, 0, -9.4), v(0, 0, -6))).toBeNull();
  });

  it("rejects bad input, diagonal or overlong sweeps and any level off by more than 2 mm", () => {
    const g = ground([flat]);
    expect(g.sweep(v(-2, 0.002), v(2, 0.002))).toBeCloseTo(0, 6);
    for (const [a, b] of [[v(-2, 0.0025), v(2, 0.0025)], [v(-2), v(2, 0, 1)], [v(-6.1), v(6)], [v(NaN), v(2)],
      [v(-2), v(2, Infinity)], [v(-2), v(2, 0.003)], [v(-2, 1), v(2, 1)]] as const) expect(g.sweep(a, b)).toBeNull();
  });

  it("stops at walls, doors, windows and columns inside the margin but not just outside it", () => {
    for (const group of [1, 2, 3, 4]) {
      const g = ground([flat, wallX(3, group)]);
      expect(g.sweep(v(-2), v(2.3))).toBeCloseTo(0, 6);
      expect(g.sweep(v(-2), v(2.4))).toBeNull();
    }
    expect(ground([flat, postZ(0.75)]).sweep(v(-2), v(2))).toBeCloseTo(0, 6);
    expect(ground([flat, postZ(0.66)]).sweep(v(-2), v(2))).toBeNull();
    expect(ground([flat], [wallX(3, 1)]).sweep(v(-2), v(2.4))).toBeNull(); // envelope closure
  });

  it("requires 2.06 m headroom and refuses an extra floor or soffit above the foot", () => {
    expect(ground([flat], [rect(-3, 3, -3, 3, 2.07)]).sweep(v(-2), v(2))).toBeCloseTo(0, 6);
    expect(ground([flat], [rect(-3, 3, -3, 3, 2.05)]).sweep(v(-2), v(2))).toBeNull();
    expect(ground([flat, rect(-3, 3, -3, 3, 1.9)]).sweep(v(-2), v(2))).toBeNull();
    expect(ground([flat, rect(-3, 3, -3, 3, 0)]).sweep(v(-2), v(2))).toBeNull(); // overlapping duplicate floor
  });

  it("crosses welded seams but not ramps, gaps, unjoined T seams or openings", () => {
    const ramp = ground([rect(-10, 0, -10, 10), rect(0, 10, -10, 10, 0, 0, 0.01)]);
    expect(ramp.sweep(v(-6), v(-1))).toBeCloseTo(0, 6);
    expect(ramp.sweep(v(-6), v(-0.5))).toBeNull();
    expect(ground([rect(-10, 0, -10, 10), rect(0.001, 10, -10, 10)]).sweep(v(-3), v(3))).toBeNull();
    expect(ground([rect(-10, 0, -10, 10), rect(0, 10, -5, 5)]).sweep(v(-3), v(3))).toBeNull();
    expect(ground([rect(-10, 0, -10, 10), rect(0, 10, -10, 10)]).sweep(v(-3), v(3))).toBeCloseTo(0, 6);
    const lines = [-10, -1, 1, 10], ring: Quad[] = [];
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
      if (i !== 1 || j !== 1) ring.push(rect(lines[i]!, lines[i + 1]!, lines[j]!, lines[j + 1]!));
    }
    const hole = ground(ring);
    expect(hole.sweep(v(-6, 0, -5), v(6, 0, -5))).toBeCloseTo(0, 6);
    expect(hole.sweep(v(-6), v(-2))).toBeCloseTo(0, 6);
    expect(hole.sweep(v(-6), v(-1.2))).toBeNull();
  });

  it("tracks gentle surveyed pitch without treating a ramp or a second floor as a lane", () => {
    const g = ground([rect(-10, 10, -4, 4, -.02, 0, .02)]);
    expect(g.sweep(v(-4), v(4), true)).not.toBeNull();
    const p = v(4);
    expect(g.seat(p)).toBe(true);
    expect(p.y).toBeCloseTo(.008, 5);
    expect(ground([rect(-3, 3, -4, 4, -.03, 0, .03)]).sweep(v(-2), v(2), true)).toBeNull();
    expect(ground([flat, rect(-4, 4, -4, 4, .02)]).sweep(v(-2), v(2), true)).toBeNull();
  });

  it("leaves stand and move unchanged", () => {
    const g = ground([flat, wallX(3)]);
    expect(g.stand(v(1))!.distanceTo(v(1))).toBeLessThan(1e-6);
    expect(g.move(v(0), v(5)).x).toBeLessThanOrEqual(2.8);
  });
});

describe("reserved short scale spans", () => {
  it("spreads 8–16 disjoint spans around the foot on a spacious floor, deterministically and boundedly", () => {
    const g = ground([rect(-15, 15, -15, 15)]), foot = v(0);
    let calls = 0;
    const counted = { ...g, sweep: (...args: Parameters<typeof g.sweep>) => (calls++, g.sweep(...args)) };
    const spans = surveyScaleSpans(counted, foot, 24);
    expect(spans.length).toBeGreaterThanOrEqual(8);
    expect(spans.length).toBeLessThanOrEqual(16);
    expect(calls).toBeLessThanOrEqual(81 * 81 + 100);
    check(g, foot, spans);
    expect(surveyScaleSpans(g, foot, 24)).toEqual(spans);
    const sides = new Set(spans.map(({ a, b }) => Math.sign(Math.round(a.x + b.x)) + 3 * Math.sign(Math.round(a.z + b.z))));
    expect(sides.size).toBeGreaterThanOrEqual(4);
  });

  it("keeps clear of columns, raised platforms and other levels", () => {
    const g = ground([rect(-15, 5, -15, 15), rect(5, 15, -15, 15, 0.3), postZ(4), postZ(-4)]), foot = v(-5);
    const spans = surveyScaleSpans(g, foot, 20);
    expect(spans.length).toBeGreaterThan(0);
    check(g, foot, spans);
    for (const { a, b } of spans) {
      expect(Math.max(a.x, b.x)).toBeLessThanOrEqual(5 - 0.68);
      for (const z of [4, -4]) {
        const near = Math.min(a.x, b.x) - 0.68 <= 0.1 && Math.max(a.x, b.x) + 0.68 >= -0.1 &&
          Math.min(a.z, b.z) - 0.68 <= z && Math.max(a.z, b.z) + 0.68 >= z;
        expect(near).toBe(false);
      }
    }
  });

  it("returns E-W spans only in a 1.5 m corridor and nothing narrower, elsewhere or for bad input", () => {
    const hall = ground([rect(-15, 15, -0.75, 0.75)]), spans = surveyScaleSpans(hall, v(0), 20);
    expect(spans.length).toBeGreaterThan(0);
    check(hall, v(0), spans);
    for (const { a, b } of spans) expect(a.z === b.z && a.z === 0).toBe(true);
    expect(surveyScaleSpans(ground([rect(-15, 15, -0.6, 0.6)]), v(0), 20)).toEqual([]);
    expect(surveyScaleSpans(ground([rect(-1, 1, -1, 1)]), v(0), 20)).toEqual([]);
    const g = ground([rect(-15, 15, -15, 15)]);
    for (const [foot, max] of [[v(50), 20], [v(0, 0.5), 20], [v(0), 0], [v(0), NaN], [v(NaN), 20], [v(0), -3]] as const) {
      expect(surveyScaleSpans(g, foot, max)).toEqual([]);
    }
  });
});

describe("scale spans on the real PLATEAU floors", () => {
  for (const [id, source, cover, start, yaw] of [
    ["shinjuku", s1, s2, v(71, 33.333, -486), 90],
    ["ikebukuro", i1, i2, v(-161, 27.91, -129), 120],
  ] as const) {
    it(`finds level, clear spans around and ahead of the ${id} survey origin`, () => {
      const d = source as unknown as SectionData, model = buildUndergroundSection(d, id);
      const envelope = surveyEnvelope(cover as unknown as Parameters<typeof surveyEnvelope>[0], d, id);
      try {
        const section = model.root.children.find((o): o is Mesh<BufferGeometry> => o instanceof Mesh)!;
        section.updateWorldMatrix(true, false);
        const g = surveyEyeGround(section, new Mesh(envelope)), foot = g.stand(start)!;
        expect(foot).not.toBeNull();
        const t0 = performance.now(), spans = surveyScaleSpans(g, foot, 24), ms = performance.now() - t0;
        check(g, foot, spans);
        expect(surveyScaleSpans(g, foot, 24)).toEqual(spans);
        const f = v(Math.sin(yaw * Math.PI / 180), 0, -Math.cos(yaw * Math.PI / 180));
        const ahead = spans.filter(({ a, b }) => {
          const m = a.clone().add(b).multiplyScalar(0.5).sub(foot).setY(0);
          return m.normalize().dot(f) >= Math.cos(34.5 * Math.PI / 180);
        });
        console.info(`[scale spans] ${id}: ${spans.length} found, ${ahead.length} in the 69° view, ${ms.toFixed(0)} ms`,
          spans.map(({ a, b }) => `${a.x.toFixed(2)},${a.z.toFixed(2)}→${b.x.toFixed(2)},${b.z.toFixed(2)}`).join(" "));
        expect(spans.length).toBeGreaterThanOrEqual(4);
        expect(spans.length).toBeLessThanOrEqual(16);
        expect(ahead.length).toBeGreaterThanOrEqual(1);
      } finally {
        envelope.dispose();
        model.dispose();
      }
    });
  }
});
