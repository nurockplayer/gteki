import earcut, { deviation, refine } from 'earcut';
import type { Point3 } from './crs.js';

const sub = (a: Point3, b: Point3): Point3 => a.map((v, i) => v - b[i]) as Point3;
const dot = (a: Point3, b: Point3) => a.reduce((s, v, i) => s + v * b[i], 0);
const cross = (a: Point3, b: Point3): Point3 => [a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const unit = (p: Point3): Point3 => p.map(v => v / Math.hypot(...p)) as Point3;
export interface Triangulation { positions: Point3[]; indices: number[]; normal: Point3; max_plane_deviation_m: number }

const GRADE = 0.25; // steepest floor the station walker supports, as in station-ground.ts
const NOISE = 0.03; // metres; the most a nearly flat floor's corners spread across its plane, and the widest needle
const TREAD = 0.5; // metres; the deepest stair tread, as in station-stairs.ts

/**
 * Corners along a wall are rarely quite in line or quite level. Earcut may cut one off as a needle, metres long and
 * under a millimetre wide, in which 2 mm of height makes a steep face across the floor that no source edge has.
 * Re-cut each needle of a nearly flat floor by constrained Delaunay, together with the fewest triangles beyond its
 * longest side that leave nothing steep. Where none do, the slope is in the source and the cut stays.
 * No corner or ring edge ever changes.
 */
function recutNeedles(indices: number[], flat: number[], positions: Point3[], n: Point3) {
  const heights = positions.map(p => dot(p, n));
  if (Math.max(...heights) - Math.min(...heights) > NOISE) return;
  const stored = positions.map(p => p.map(Math.fround) as Point3); // as in the GLB, which the walker uses
  /** Plan area, and the length and ends of the longest plan side. */
  const measure = (triangle: number[]) => {
    const [a, b, c] = triangle.map(i => stored[i]), [x, y, z] = cross(sub(b, a), sub(c, a));
    const sides = triangle.map((p, k) => {
      const q = triangle[(k + 1) % 3], [dx, dy] = sub(stored[p], stored[q]);
      return { ends: [p, q], length: Math.hypot(dx, dy) };
    });
    return { steep: Math.hypot(x, y) > GRADE * Math.abs(z), level: a[2] === b[2] && b[2] === c[2], area: Math.abs(z) / 2,
      ...sides.reduce((s, t) => t.length > s.length ? t : s) };
  };
  const corners = (slot: number) => indices.slice(3 * slot, 3 * slot + 3);
  const slots = Array.from({ length: indices.length / 3 }, (_, slot) => slot), sizes = slots.map(slot => measure(corners(slot)));
  // station-stairs.ts finds a tread by the two halves earcut cuts it into, so leave strips this narrow alone.
  if (sizes.reduce((sum, { area }) => sum + area, 0) <= TREAD * Math.max(...sizes.map(({ length }) => length))) return;

  for (const first of slots) {
    const { steep, area, length } = measure(corners(first)); // not from sizes: an earlier re-cut may have changed it
    if (!steep || 2 * area > NOISE * length) continue;
    const patch = [first];
    for (;;) {
      const { ends } = measure(corners(patch.at(-1)!));
      const next = slots.find(slot => !patch.includes(slot) && ends.every(i => corners(slot).includes(i)));
      if (next === undefined) break; // the side is a ring edge, or the patch has been here already
      if (measure(corners(next)).level) break; // level floors may overlap in station-ground.ts, tilted ones may not
      patch.push(next);
      const cut = patch.flatMap(corners);
      refine(cut, flat); // turns only sides that two triangles of the patch share
      const recut = patch.map((_, i) => cut.slice(3 * i, 3 * i + 3));
      if (recut.some(triangle => measure(triangle).steep)) continue;
      patch.forEach((slot, i) => indices.splice(3 * slot, 3, ...recut[i]));
      break;
    }
  }
}

/** `floor` re-cuts the false steep needles of a station floor, given with z up. */
export function triangulate(rings: number[][][], floor = false): Triangulation | null {
  if (!rings.length) return null;
  const clean: Point3[][] = [];
  for (const ring of rings) {
    if (ring.length < 4 || ring.some(p => p.length !== 3 || !p.every(Number.isFinite)) || ring[0].some((v, i) => v !== ring.at(-1)![i])) return null;
    const points = ring.slice(0, -1) as Point3[];
    if (new Set(points.map(p => p.join(','))).size < 3) return null;
    clean.push(points);
  }
  const outer = clean[0], normal: Point3 = [0,0,0];
  for (let i=0; i<outer.length; i++) {
    const a=outer[i], b=outer[(i+1)%outer.length];
    normal[0]+=(a[1]-b[1])*(a[2]+b[2]); normal[1]+=(a[2]-b[2])*(a[0]+b[0]); normal[2]+=(a[0]-b[0])*(a[1]+b[1]);
  }
  if (Math.hypot(...normal) < 1e-10) return null;
  const n=unit(normal), origin=outer[0], edge=outer.slice(1).map(p=>sub(p,origin)).find(p=>Math.hypot(...p)>1e-9)!;
  const u=unit(sub(edge,n.map(v=>v*dot(edge,n)) as Point3)), v=cross(n,u);
  const positions=clean.flat(), flat:number[]=[], holes:number[]=[];
  let total=0;
  for (let r=0;r<clean.length;r++) { if(r) holes.push(total); for(const p of clean[r]) { const d=sub(p,origin); flat.push(dot(d,u),dot(d,v)); total++; } }
  const indices=earcut(flat,holes,2);
  if (!indices.length || !Number.isFinite(deviation(flat,holes,2,indices)) || deviation(flat,holes,2,indices)>1e-6) return null;
  if (floor) recutNeedles(indices, flat, positions, n);
  // Earcut may reverse input winding. Reorient each triangle to the source Newell normal.
  for(let i=0;i<indices.length;i+=3) if(dot(cross(sub(positions[indices[i+1]],positions[indices[i]]),sub(positions[indices[i+2]],positions[indices[i]])),n)<0)
    [indices[i+1],indices[i+2]]=[indices[i+2],indices[i+1]];
  return { positions, indices, normal:n, max_plane_deviation_m:Math.max(...positions.map(p=>Math.abs(dot(sub(p,origin),n)))) };
}
