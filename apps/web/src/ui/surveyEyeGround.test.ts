import { describe, expect, it } from "vitest";
import { BufferGeometry, Float32BufferAttribute, Group, Mesh, Vector3 } from "three";
import { surveyEyeGround } from "./surveyEyeGround.ts";

const v = (x: number, y = 0, z = 0) => new Vector3(x, y, z);
// Duplicate every vertex, including the diagonal, and reverse one winding as in survey imports.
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
const slab = (l = -3, r = 3, y = 0, end = y, group = 0, w = 2): Quad =>
  [group, v(l, y, -w), v(r, end, -w), v(r, end, w), v(l, y, w)];
const screen = (group: number, x = 0): Quad =>
  [group, v(x, 0, -2), v(x, 0, 2), v(x, 3, 2), v(x, 3, -2)];

describe("survey camera footing in measured world space", () => {
  it("follows a welded ramp through a cell boundary and applies both parent transforms without editing the input", () => {
    const section = mesh(slab(-3, 0), slab(0, 3, 0, 0.375)), cover = mesh(screen(1, 2));
    const parent = new Group();
    parent.position.set(108, 28, -112);
    parent.rotation.y = Math.PI / 2;
    parent.add(section, cover);
    parent.updateMatrixWorld();
    const world = (p: Vector3) => p.applyMatrix4(section.matrixWorld);
    const g = surveyEyeGround(section, cover), p = world(v(-1, 0.001)), delta = v(0, 123, -2);
    const from = g.stand(p)!;
    expect(p.y).toBeCloseTo(28.001);
    expect(from.distanceTo(world(v(-1)))).toBeLessThan(1e-6);
    const to = g.move(from, delta);
    expect(to.distanceTo(world(v(1, 0.125)))).toBeLessThan(1e-6);
    expect(from.distanceTo(world(v(-1)))).toBeLessThan(1e-6);
    expect(delta).toEqual(v(0, 123, -2));
    expect(g.move(to, v(0, 0, -1.5)).z).toBeGreaterThanOrEqual(-113.8);
    expect(g.stand(world(v(2, 0.25)))).toBeNull();
    expect(section.geometry.getAttribute("position").getX(0)).toBe(-3);
  });

  it("never snaps to a different tier, protrudes over an open edge or counts overhead floors as clearance", () => {
    const g = surveyEyeGround(mesh(slab(), slab(-3, 3, 3), slab(1, 3, 1.65)), mesh());
    expect(g.stand(v(-1, 0))?.y).toBeCloseTo(0);
    expect(g.stand(v(-1, 3))?.y).toBeCloseTo(3);
    for (const p of [v(-1, 0.01), v(-1, 2.5), v(2), v(1.5, 1.65), v(-2.85), v(4)]) {
      expect(g.stand(p), p.toArray().join(",")).toBeNull();
    }
    expect(g.move(v(0, 3), v(5, -3)).y).toBeCloseTo(3);
    expect(g.move(v(0, 3), v(5, -3)).x).toBeLessThanOrEqual(2.8);
    expect(g.move(v(-1), v(3)).x).toBeLessThanOrEqual(0.8);
    expect(surveyEyeGround(mesh(slab(-3, 3, 0, 2)), mesh()).stand(v(0, 1))).toBeNull();
    expect(surveyEyeGround(mesh(slab(-3, 3, 0, 0, 2)), mesh(slab())).stand(v(0))).toBeNull();
  });

  it.each(["millimetre gap", "height break", "unjoined T seam"])("stops before a %s even on a long frame", kind => {
    const other = kind === "unjoined T seam" ? slab(0, 3, 0, 0, 0, 1.4)
      : slab(kind === "millimetre gap" ? 0.001 : 0, 3, kind === "height break" ? 0.001 : 0);
    const g = surveyEyeGround(mesh(slab(-3, 0), other), mesh());
    expect(g.stand(v(-0.1))).toBeNull();
    const end = g.move(v(-1.02), v(2));
    expect(end.x).toBeLessThanOrEqual(-0.2);
    expect(end.x).toBeGreaterThan(-0.35);
    expect(g.stand(end)!.distanceTo(end)).toBeLessThan(1e-7);
  });

  it.each([
    ["wall", 1, false], ["fitment", 2, false], ["door", 3, false], ["window", 4, false],
    ["ceiling", 0, true], ["closure", 1, true],
  ] as const)("blocks a zero-thickness %s including the frame across a grid boundary", (_name, group, envelope) => {
    const plane = screen(group, 0.005);
    const g = envelope ? surveyEyeGround(mesh(slab()), mesh(plane)) : surveyEyeGround(mesh(slab(), plane), mesh());
    expect(g.stand(v(-0.19))).toBeNull();
    expect(g.stand(v(0.22))).not.toBeNull();
    const end = g.move(v(-0.97), v(2.13));
    expect(end.x).toBeLessThanOrEqual(-0.195);
    expect(end.x).toBeGreaterThan(-0.33);
    expect(g.move(end, v(0.125))).toEqual(end);
    expect(g.move(v(0.97), v(-2.13)).x).toBeGreaterThan(0.20);
  });

  it("checks the swept corners even when both endpoints are clear", () => {
    const post: Quad = [2, v(0.19, 0, 0.19), v(0.19, 2, 0.19), v(0.19, 2, 0.20), v(0.19, 0, 0.20)];
    const g = surveyEyeGround(mesh(slab(), post), mesh());
    const a = v(-0.04, 0, 0.04), b = v(0.04, 0, -0.04);
    expect(g.stand(a)).not.toBeNull();
    expect(g.stand(b)).not.toBeNull();
    expect(g.move(a, b.clone().sub(a))).toEqual(a);
  });

  it("tests entire faces at eye height and above, including sloping soffits and thin non-floor overhangs", () => {
    const g = surveyEyeGround(mesh(slab()), mesh(slab(-3, 3, 2.3, 1.1)));
    expect(g.stand(v(-1))).not.toBeNull();
    expect(g.stand(v(0))).toBeNull(); // centre is just clear, one side is below 1.70 m
    expect(g.move(v(-1), v(3)).x).toBeLessThanOrEqual(-0.19);
    expect(surveyEyeGround(mesh(slab()), mesh(slab(-3, 3, 1.8))).stand(v(0))).not.toBeNull();
    const beam = slab(0.015, 0.017, 1.62, 1.62, 2);
    expect(surveyEyeGround(mesh(slab(), beam), mesh()).move(v(-1), v(3)).x).toBeLessThan(-0.18);
  });

  it("rejects bad picks and leaves the last safe point intact for invalid moves or stalled input", () => {
    const g = surveyEyeGround(mesh(slab()), mesh()), from = v(1);
    expect(g.stand(v(NaN))).toBeNull();
    expect(g.stand(v(0, Infinity))).toBeNull();
    for (const delta of [v(NaN), v(1, 0, Infinity), v(1e90), v(0, 2)]) {
      const end = g.move(from, delta);
      expect(end).toEqual(v(1));
      expect(end).not.toBe(from);
    }
  });
});
