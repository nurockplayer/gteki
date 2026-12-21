import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { sun60Bridge } from "./astraSun60Bridge.ts";

const GRADE = 31.6;
const ea = new THREE.Vector2(470, -53), eb = new THREE.Vector2(509, -66);
const mid = ea.clone().lerp(eb, 0.5), u = eb.clone().sub(ea).normalize();

interface Tri { p: [THREE.Vector3, THREE.Vector3, THREE.Vector3]; color: THREE.Color; seed: number | undefined }

/** Records what the street's Batch would, with the same quad split. */
const tris: Tri[] = [];
const batch = {
  tri(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, color: THREE.Color, seed?: number) { tris.push({ p: [a, b, c], color: color.clone(), seed }); },
  quad(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3, color: THREE.Color, seed?: number) {
    this.tri(a, b, c, color, seed);
    this.tri(a, c, d, color, seed);
  },
};
sun60Bridge(batch, ea, eb, GRADE);

/** Renderer point in the deck's frame: along the walk, over the grade, along the expressway. */
const local = (v: THREE.Vector3) => {
  const x = v.x - mid.x, z = v.z - mid.y;
  return new THREE.Vector3(x * u.x + z * u.y, v.y - GRADE, z * u.x - x * u.y);
};
const locals = tris.map((t) => t.p.map(local) as Tri["p"]);

/** Lowest height over the grade of any surface within `half` of the walk from p to q (Infinity if there is none). */
function lowest(p: [number, number], q: [number, number], half: number): number {
  const length = Math.hypot(q[0] - p[0], q[1] - p[1]), dx = (q[0] - p[0]) / length, dz = (q[1] - p[1]) / length;
  const along = (v: THREE.Vector3) => (v.x - p[0]) * dx + (v.z - p[1]) * dz, side = (v: THREE.Vector3) => (v.z - p[1]) * dx - (v.x - p[0]) * dz;
  const inside = [along, (v: THREE.Vector3) => length - along(v), (v: THREE.Vector3) => half - side(v), (v: THREE.Vector3) => half + side(v)];
  let low = Infinity;
  for (const t of tris) {
    let poly: THREE.Vector3[] = t.p;
    for (const d of inside) poly = poly.flatMap((a, i) => {
      const b = poly[(i + 1) % poly.length]!, da = d(a), db = d(b), out = da >= 0 ? [a] : [];
      if ((da >= 0) !== (db >= 0)) out.push(a.clone().lerp(b, da / (da - db)));
      return out;
    });
    for (const v of poly) low = Math.min(low, v.y - GRADE);
  }
  return low;
}

/** Solid height ranges on the vertical line through (a, o), overlapping solids merged. */
function solidAt(a: number, o: number): Array<[number, number]> {
  const hits: Array<[h: number, step: number]> = [];
  for (const [p, q, r] of locals) {
    // Twice the plan area, positive where the face looks up.
    const cross = (s: THREE.Vector3, t: THREE.Vector3, x: number, z: number) => (t.z - s.z) * (x - s.x) - (t.x - s.x) * (z - s.z);
    const area = cross(p, q, r.x, r.z);
    if (Math.abs(area) < 1e-9) continue;
    const [wr, wp, wq] = [cross(p, q, a, o) / area, cross(q, r, a, o) / area, cross(r, p, a, o) / area];
    if (wr < 0 || wp < 0 || wq < 0) continue;
    hits.push([wp * p.y + wq * q.y + wr * r.y, area > 0 ? -1 : 1]);
  }
  hits.sort((x, y) => x[0] - y[0] || y[1] - x[1]);
  const ranges: Array<[number, number]> = [];
  let depth = 0, from = 0;
  for (const [h, step] of hits) {
    if (!depth) from = h;
    depth += step;
    expect(depth).toBeGreaterThanOrEqual(0);
    if (!depth) ranges.push([from, h]);
  }
  expect(depth).toBe(0);
  return ranges;
}
const holds = (ranges: Array<[number, number]>, h0: number, h1: number) => ranges.some(([a, b]) => a <= h0 && b >= h1);

describe("expressway over Sunshine 60-dori", () => {
  it("keeps the old deck's plan and a small, plain triangle budget", () => {
    const box = new THREE.Box3().setFromPoints(locals.flat());
    for (const [value, bound] of [[box.min.x, -11], [box.max.x, 11], [box.min.z, -45], [box.max.z, 45]] as const) expect(value).toBeCloseTo(bound, 4);
    expect(box.max.y).toBeLessThan(13.5);
    expect(Math.max(...tris.flatMap((t) => t.p.map((v) => v.x)))).toBeLessThan(535);
    expect(tris.length).toBeLessThan(4500);
    expect(tris.every((t) => t.seed === -1)).toBe(true);
    expect(tris.every((t) => new THREE.Triangle(...t.p).getArea() > 1e-6)).toBe(true);
  });

  it("leaves 8 m over the walk under it and over the next leg, which runs out beneath the deck", () => {
    const under = lowest([470, -53], [509, -66], 9);
    expect(under).toBeGreaterThanOrEqual(8);
    expect(under).toBeLessThan(10);
    expect(lowest([351, -11], [470, -53], 9)).toBe(Infinity);
    // sunshine-expressway-east to sunshine-crossing-north: a 4.2 m walk strip.
    const next = lowest([509, -66], [512, 25], 3);
    expect(next).toBeGreaterThanOrEqual(8);
    expect(next).toBeLessThan(10);
  });

  it("is made of closed, outward-facing solids that all hang together from the ground", () => {
    const key = (v: THREE.Vector3) => `${v.x.toFixed(4)},${v.y.toFixed(4)},${v.z.toFixed(4)}`;
    const parent = new Map<string, string>();
    const find = (k: string): string => {
      let root = k;
      while ((parent.get(root) ?? root) !== root) root = parent.get(root)!;
      parent.set(k, root);
      return root;
    };
    const edges = new Map<string, number>();
    for (const t of tris) {
      const k = t.p.map(key);
      for (let i = 0; i < 3; i++) {
        const a = k[i]!, b = k[(i + 1) % 3]!;
        parent.set(find(a), find(b));
        const forward = a < b, edge = forward ? `${a}|${b}` : `${b}|${a}`;
        edges.set(edge, (edges.get(edge) ?? 0) + (forward ? 1 : -1));
      }
    }
    // Every edge is walked as often one way as the other: no open side to look into.
    expect([...edges.values()].filter((n) => n !== 0)).toHaveLength(0);

    const solids = new Map<string, { box: THREE.Box3; volume: number; origin: THREE.Vector3 }>();
    for (const [i, t] of tris.entries()) {
      const root = find(key(t.p[0])), [a, b, c] = locals[i]!;
      let solid = solids.get(root);
      if (!solid) solids.set(root, solid = { box: new THREE.Box3(), volume: 0, origin: a.clone() });
      for (const v of [a, b, c]) solid.box.expandByPoint(v);
      const [x, y, z] = [a, b, c].map((v) => v.clone().sub(solid.origin));
      solid.volume += x!.dot(y!.cross(z!)) / 6;
    }
    const all = [...solids.values()];
    expect(Math.min(...all.map((s) => s.volume))).toBeGreaterThan(0);

    // The city ground plane lies 0.6 m under the grade.
    const reached = new Set(all.filter((s) => s.box.min.y < -0.6));
    expect(reached.size).toBe(4);
    for (const s of reached) for (const other of all) if (s.box.intersectsBox(other.box)) reached.add(other);
    expect(reached.size).toBe(all.length);
  });

  it("carries every girder down to the ground at each pier", () => {
    for (const o of [-36, -18, 18, 36]) {
      expect(holds(solidAt(0.543, o + 0.037), -0.9, 9.1)).toBe(true);
      for (const a of [-7.5, -2.5, 2.5, 7.5]) expect(holds(solidAt(a + 0.043, o + 0.037), 9, 11.1)).toBe(true);
    }
  });

  it("has lamps on both sides of the walk line with nothing hung beneath them", () => {
    const lamps = locals.filter((_, i) => tris[i]!.color.r > 5);
    expect(lamps.length).toBeGreaterThan(0);
    for (const [p, q, r] of lamps) {
      // Off the centroid, which lies on the diagonal of the lens's top face.
      const c = p.clone().multiplyScalar(0.5).addScaledVector(q, 0.3).addScaledVector(r, 0.2);
      expect(q.clone().sub(p).cross(r.clone().sub(p)).y).toBeLessThan(0);
      expect(solidAt(c.x, c.z)[0]![0]).toBeCloseTo(c.y, 4);
    }
    for (const side of [-1, 1]) expect(lamps.some(([p]) => p.z * side > 0 && Math.abs(p.z) < 9)).toBe(true);
  });
});
