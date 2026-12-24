import { describe, expect, it } from "vitest";
import { BufferGeometry, Float32BufferAttribute, Group, Mesh, Vector3, type DataTexture } from "three";
import { surveyEyeOcclusion } from "./surveyEyeOcclusion.ts";

const v = (x: number, y = 0, z = 0) => new Vector3(x, y, z);
type Tri = [number, Vector3, Vector3, Vector3];
function mesh(...tris: Tri[]) {
  const g = new BufferGeometry(), pos: number[] = [], ix: number[] = [];
  for (const [group, ...pts] of tris) {
    g.addGroup(ix.length, 3, group);
    for (const p of pts) { pos.push(p.x, p.y, p.z); ix.push(ix.length); }
  }
  g.setAttribute("position", new Float32BufferAttribute(pos, 3));
  g.setIndex(ix);
  return new Mesh(g);
}
const quad = (g: number, a: Vector3, b: Vector3, c: Vector3, d: Vector3): Tri[] => [[g, a, b, c], [g, a, c, d]];
// Square column (or box) of half width r between heights y0 and y1.
const column = (g: number, x: number, z: number, y0: number, y1: number, r = 0.3): Tri[] =>
  [[-1, -1, 1, -1], [1, -1, 1, 1], [1, 1, -1, 1], [-1, 1, -1, -1]].flatMap(([a, b, c, d]) =>
    quad(g, v(x + a! * r, y0, z + b! * r), v(x + c! * r, y0, z + d! * r), v(x + c! * r, y1, z + d! * r), v(x + a! * r, y1, z + b! * r)));
type Occ = ReturnType<typeof surveyEyeOcclusion>;
function at(o: Occ, p: Vector3) {
  const t = o.uniforms.surveyOcc.value as DataTexture, f = o.uniforms.surveyOccFrame.value, n = t.image.width;
  const i = Math.floor((p.x - f.x) * f.z * n), j = Math.floor((p.z - f.y) * f.z * n);
  return i < 0 || j < 0 || i >= n || j >= n ? 0 : (t.image.data as Uint8Array)[j * n + i]!;
}

describe("survey eye contact occlusion from measured faces", () => {
  it("applies the full parent transform and orientation", () => {
    const section = mesh(...column(2, 2, 0, 0, 3));
    const parent = new Group();
    parent.position.set(108, 28, -112);
    parent.rotation.y = Math.PI / 2;
    parent.add(section);
    parent.updateMatrixWorld();
    const world = (p: Vector3) => p.applyMatrix4(section.matrixWorld);
    const o = surveyEyeOcclusion(section);
    expect(o.update(world(v(0)))).toBe(true);
    expect(o.uniforms.surveyOccFrame.value.w).toBeCloseTo(28);
    expect(at(o, world(v(2.31, 0, 0)))).toBeGreaterThan(200);
    const mid = at(o, world(v(2.9, 0, 0)));
    expect(mid).toBeGreaterThan(15);
    expect(mid).toBeLessThan(120);
    expect(at(o, world(v(3.9, 0, 0)))).toBe(0);
    expect(at(o, v(110.31, 28, -112))).toBe(0); // where the column would be without the rotation
    o.dispose();
  });

  it("keeps stacked levels, hanging fitments, floors and the level below private", () => {
    const o = surveyEyeOcclusion(mesh(
      ...column(2, 2, 0, 0, 3),
      ...column(1, -2, 0, 5, 8),          // upper level, directly above clear lower floor
      ...column(2, 0, 3, 2.2, 3),         // hanging equipment
      ...column(0, 0, -3, -1, 3),         // vertical faces in group 0 never count
      ...column(4, 4, 0, -3.3, -0.3),     // window on the level below, ending under the slab
    ));
    o.update(v(0));
    expect(at(o, v(2.31))).toBeGreaterThan(200);
    for (const p of [v(-2.31), v(0, 0, 3.31), v(0, 0, -3.31), v(4.31)]) expect(at(o, p), p.toArray().join()).toBe(0);
    expect(o.update(v(0, 5))).toBe(true);
    expect(at(o, v(-2.31))).toBeGreaterThan(200);
    for (const p of [v(2.31), v(0, 0, 3.31), v(4.31)]) expect(at(o, p), p.toArray().join()).toBe(0);
  });

  it("never fills under flat or wide faces; a long wall leaves only a contact band", () => {
    const o = surveyEyeOcclusion(mesh(
      [2, v(-10, 0, -10), v(10, 0, -10), v(0, 0.6, 10)], // tilted, floor-like fitment through all cuts
      [3, v(-12, 0.1, 9), v(12, 0.1, 9), v(0, 0.1, 30)], // horizontal door face on a cut
      [1, v(-20, 0, 6.0625), v(20, 0, 6.0625), v(0, 3, 6.0625)], // one wide measured wall on a texel centre
    ));
    o.update(v(0));
    const t = o.uniforms.surveyOcc.value as DataTexture, data = t.image.data as Uint8Array;
    expect(at(o, v(0, 0, 6.07))).toBeGreaterThan(200);
    expect(at(o, v(0, 0, 3))).toBe(0);
    expect(at(o, v(0))).toBe(0);
    expect(at(o, v(0, 0, 9.5))).toBe(0);
    const area = data.reduce((s, x) => s + (x ? 1 : 0), 0) * (96 / t.image.width) ** 2;
    expect(area).toBeGreaterThan(80);
    expect(area).toBeLessThan(2 * 40 * 1.3 + 8);
  });

  it("recentres only on a long move or level change, fades to zero at the border and disposes", () => {
    const o = surveyEyeOcclusion(mesh(...column(1, 2, 0, 0, 3), ...column(1, 47, 0, 0, 3), ...column(1, 60, 0, 0, 3)));
    const t = o.uniforms.surveyOcc.value as DataTexture, f = o.uniforms.surveyOccFrame.value, n = t.image.width;
    expect(t.image.data?.byteLength).toBeLessThanOrEqual(1 << 20);
    expect(o.update(v(0))).toBe(true);
    const version = t.version;
    expect(at(o, v(46.69))).toBeLessThan(64);   // inside the border fade
    expect(at(o, v(59.69))).toBe(0);            // outside the patch
    const data = t.image.data as Uint8Array;
    for (let k = 0; k < n; k++) expect(data[k]! + data[(n - 1) * n + k]! + data[k * n]! + data[k * n + n - 1]!).toBe(0);
    expect(o.update(v(20))).toBe(false);
    expect(o.update(v(0, 0.2))).toBe(false);
    expect(t.version).toBe(version);
    expect(o.update(v(30))).toBe(true);
    expect(f.x).toBeCloseTo(-18);
    expect(t.version).toBeGreaterThan(version);
    expect(at(o, v(59.69))).toBeGreaterThan(200);
    expect(at(o, v(2.31))).toBeGreaterThan(200);
    expect(o.update(v(30, 0.3))).toBe(true);
    let gone = false;
    t.addEventListener("dispose", () => { gone = true; });
    o.dispose();
    expect(gone).toBe(true);
    expect(o.update(v(200))).toBe(false);
  });
});
