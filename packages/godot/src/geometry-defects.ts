/**
 * Geometry defect detector for a built scene: coplanar overlaps (two drawn faces in one plane, which depth-fight)
 * and detached parts (solid pieces that touch nothing). Pure geometry on whatever the roots hold, in renderer
 * coordinates; the command that builds a station and writes the report is tools/qa/geometry-scan.ts.
 * Rows are suspects ranked by how large they look from the given viewpoints, not confirmed defects.
 */
import * as THREE from "three";
import { prepareRayTrees } from "../../../apps/web/src/explorer/meshBvh.ts";
import { castAll } from "../../../apps/web/src/explorer/raycast.ts";
import { AMBIENT_ROLES } from "./scene-roles.ts";

export { THREE };

/**
 * Faces closer than this count as one plane. The explorer's camera (near 0.05 m, 24-bit depth) resolves
 * z² / (near × 2^24) metres: 0.5 mm at 20 m, the length of an ordinary indoor view. A larger gap does not fight there.
 */
export const COPLANAR_GAP_M = 0.0005;
/** Parallel faces up to this far apart are reported as deliberate thin layers (paving, markings, sign faces sit 1–10 mm proud). */
export const LAYER_GAP_M = 0.01;
/** Pre-filter only (0.8°): the plane test itself measures the overlap's corners against both planes. */
const PARALLEL_COS = 0.9999;
/** A row smaller than 1 cm² covers under 20 pixels from 2 m away on a phone or a laptop. */
export const MIN_OVERLAP_M2 = 1e-4;
/** Overlap pieces of one mesh pair and plane within half a metre are one defect (a flight's steps, a wall's panels). */
const CLUSTER_GAP_M = 0.5;
/**
 * A joint up to 2 cm wide (about 1° from the nearest a walker gets) reads as contact: rails, escalator steps and
 * panels in both stations keep 10–18 mm of clearance on purpose.
 */
export const TOUCH_GAP_M = 0.02;
/** Thinner than this is a sheet (sign face, decal, light quad), which is drawn without a visible body to float. */
export const SOLID_THICKNESS_M = 0.01;
/** An unconnected piece longer than this is a structure of its own (a street block, a platform level), not a part. */
export const STRUCTURE_SPAN_M = 20;
/** How far a suspect is looked for from a viewpoint, and the nearest a walker's eye gets to it. */
const SIGHT_M = 30, NEAREST_EYE_M = 1;
/** Nearest viewpoints tried per sample, and samples per suspect: enough to find one clear view without casting for minutes. */
const EYES_PER_SAMPLE = 4, SAMPLES = 3;
/** Vertex and instance colours or texture coordinates that differ by less than this (0–1) at the same point show no visible change. */
const SAME_LOOK = 0.02;

export type Vec3 = [number, number, number];
export interface MeshRef { name: string; material: string; path: string }
interface Ranked {
  /** Apparent size (area × cos / distance², about steradians) from the best viewpoint with a clear view; 0 when none has one. */
  score: number;
  /** Distance to that viewpoint. */
  seenFromM: number | null;
}
export interface CoplanarRow extends Ranked {
  kind: "coplanar"; a: MeshRef; b: MeshRef;
  /** Summed over triangle pairs, so where one mesh already stacks its own faces the shared patch counts more than once. */
  areaM2: number;
  position: Vec3; min: Vec3; max: Vec3;
  /** Each face's plane: unit normal · p = offset, both along `a`'s normal. */
  planeA: { normal: Vec3; offset: number }; planeB: { normal: Vec3; offset: number };
  /** Largest distance measured between the faces over the overlap. */
  separationM: number;
}
export interface DetachedRow extends Ranked {
  kind: "detached"; part: MeshRef;
  /** Every mesh with a face in this piece, largest first. */
  meshes: string[];
  position: Vec3; min: Vec3; max: Vec3;
  gapM: number | null; nearest: MeshRef | null;
}
export interface Exclusion { kind: "coplanar" | "detached" | "mesh" | "obstruction" | "floor-gap" | "void"; reason: string; count: number; areaM2: number; examples: string[] }
export interface ScanResult { rows: (CoplanarRow | DetachedRow)[]; excluded: Exclusion[]; meshes: number; triangles: number; /** Path of every scanned mesh. */ scanned: string[] }

interface Surface { ref: MeshRef; mesh: THREE.Mesh; material: THREE.Material; colored: boolean; mapped: boolean }

/** Median-split tree over axis-aligned boxes (min xyz, max xyz). TriangleBvh answers rays only; both passes here need box queries. */
class BoxTree {
  private readonly order: Uint32Array;
  private readonly bounds: number[] = [];
  /** First child, or -1 for a leaf; then the range in `order`. */
  private readonly nodes: number[] = [];
  constructor(private readonly boxes: Float64Array) {
    const n = boxes.length / 6;
    this.order = Uint32Array.from({ length: n }, (_, i) => i);
    const stack: [number, number, number][] = [[this.add(), 0, n]];
    while (stack.length) {
      const [node, start, end] = stack.pop()!;
      const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity], clo = [...lo], chi = [...hi];
      for (let i = start; i < end; i++) for (let k = 0, at = this.order[i]! * 6; k < 3; k++) {
        const a = boxes[at + k]!, b = boxes[at + 3 + k]!, c = a + b;
        if (a < lo[k]!) lo[k] = a;
        if (b > hi[k]!) hi[k] = b;
        if (c < clo[k]!) clo[k] = c;
        if (c > chi[k]!) chi[k] = c;
      }
      for (let k = 0; k < 3; k++) { this.bounds[node * 6 + k] = lo[k]!; this.bounds[node * 6 + 3 + k] = hi[k]!; }
      this.nodes[node * 3 + 1] = start; this.nodes[node * 3 + 2] = end;
      if (end - start <= 8) continue;
      const size = [0, 1, 2].map((k) => chi[k]! - clo[k]!), axis = size.indexOf(Math.max(...size)), mid = (clo[axis]! + chi[axis]!) / 2;
      let split = start;
      for (let i = start; i < end; i++) {
        const id = this.order[i]!;
        if (boxes[id * 6 + axis]! + boxes[id * 6 + 3 + axis]! < mid) { this.order[i] = this.order[split]!; this.order[split++] = id; }
      }
      if (split === start || split === end) split = (start + end) >> 1;
      const left = this.add(), right = this.add();
      this.nodes[node * 3] = left;
      stack.push([left, start, split], [right, split, end]);
    }
  }
  private add(): number { this.nodes.push(-1, 0, 0); this.bounds.push(0, 0, 0, 0, 0, 0); return this.nodes.length / 3 - 1; }
  /** Calls `visit` with every box within `pad` of box `at` of `from`. */
  near(from: Float64Array, at: number, pad: number, visit: (id: number) => void): void {
    const x0 = from[at]! - pad, y0 = from[at + 1]! - pad, z0 = from[at + 2]! - pad, x1 = from[at + 3]! + pad, y1 = from[at + 4]! + pad, z1 = from[at + 5]! + pad;
    const apart = (b: ArrayLike<number>, i: number) => b[i]! > x1 || b[i + 3]! < x0 || b[i + 1]! > y1 || b[i + 4]! < y0 || b[i + 2]! > z1 || b[i + 5]! < z0;
    const stack = [0];
    while (stack.length) {
      const node = stack.pop()!;
      if (apart(this.bounds, node * 6)) continue;
      const child = this.nodes[node * 3]!;
      if (child >= 0) { stack.push(child, child + 1); continue; }
      for (let i = this.nodes[node * 3 + 1]!; i < this.nodes[node * 3 + 2]!; i++) if (!apart(this.boxes, this.order[i]! * 6)) visit(this.order[i]!);
    }
  }
}

class Sets {
  private readonly parent: Int32Array;
  constructor(n: number) { this.parent = Int32Array.from({ length: n }, (_, i) => i); }
  find(i: number): number { while (this.parent[i] !== i) i = this.parent[i] = this.parent[this.parent[i]!]!; return i; }
  join(a: number, b: number): void { this.parent[this.find(a)] = this.find(b); }
}

export class Exclusions {
  private readonly byReason = new Map<string, Exclusion>();
  add(kind: Exclusion["kind"], reason: string, areaM2: number, example: string | (() => string)): void {
    const key = `${kind}|${reason}`, e = this.byReason.get(key) ?? { kind, reason, count: 0, areaM2: 0, examples: [] };
    e.count++; e.areaM2 += areaM2;
    if (e.examples.length < 5) { const name = typeof example === "string" ? example : example(); if (!e.examples.includes(name)) e.examples.push(name); }
    this.byReason.set(key, e);
  }
  list(): Exclusion[] { return [...this.byReason.values()].sort((a, b) => b.count - a.count); }
}

const labelOf = (o: THREE.Object3D) => o.name || o.type;
function refOf(mesh: THREE.Mesh, material: THREE.Material): MeshRef {
  const path: string[] = [];
  for (let o: THREE.Object3D | null = mesh; o; o = o.parent) {
    // The child index tells unnamed objects and siblings of one name apart.
    const { name, parent } = o, unique = !!name && !parent?.children.some((c) => c !== o && c.name === name);
    path.unshift(unique || !parent ? labelOf(o) : `${labelOf(o)}[${parent.children.indexOf(o)}]`);
  }
  return { name: labelOf(mesh), material: material.name || material.type, path: path.join("/") };
}

/** World-space triangles of everything drawn, wound as the renderer sees them. */
export class Soup {
  readonly surfaces: Surface[] = [];
  readonly targets: THREE.Object3D[] = [];
  readonly count: number;
  /** 9 per triangle. */
  readonly p: Float64Array;
  /** 3 per triangle: unit normal of the front face. */
  readonly n: Float64Array;
  readonly area: Float64Array;
  readonly surface: Uint32Array;
  readonly boxes: Float64Array;
  /** 15 per triangle: r g b u v of each corner. */
  readonly look: Float32Array;

  constructor(roots: readonly THREE.Object3D[], excluded: Exclusions) {
    const p: number[] = [], surface: number[] = [], look: number[] = [];
    const v = new THREE.Vector3(), instance = new THREE.Matrix4(), world = new THREE.Matrix4();
    const collect = (mesh: THREE.Mesh) => {
      const g = mesh.geometry, position = g.getAttribute("position"), index = g.index, vertexColor = g.getAttribute("color"), uv = g.getAttribute("uv");
      const total = index ? index.count : position?.count ?? 0, from = g.drawRange.start, to = Math.min(total, from + g.drawRange.count);
      const parts = Array.isArray(mesh.material)
        ? g.groups.map((group) => ({ material: (mesh.material as THREE.Material[])[group.materialIndex ?? 0], start: Math.max(from, group.start), end: Math.min(to, group.start + group.count) }))
        : [{ material: mesh.material, start: from, end: to }];
      const instances = (mesh as THREE.InstancedMesh).isInstancedMesh ? (mesh as THREE.InstancedMesh).count : 1;
      const tinted = !!(mesh as THREE.InstancedMesh).instanceColor, tint = new THREE.Color(1, 1, 1);
      const mirrored = mesh.matrixWorld.determinant() < 0;
      let solid = false;
      for (const { material, start, end } of parts) {
        if (!material?.visible || material.opacity === 0 && material.transparent || !material.colorWrite) continue;
        if (!material.transparent) solid = true;
        const shade = material.vertexColors ? vertexColor : undefined;
        const id = this.surfaces.push({ ref: refOf(mesh, material), mesh, material, colored: !!shade || tinted, mapped: !!uv && !!(material as THREE.MeshStandardMaterial).map }) - 1;
        for (let i = 0; i < instances; i++) {
          world.copy(mesh.matrixWorld);
          if ((mesh as THREE.InstancedMesh).isInstancedMesh) { (mesh as THREE.InstancedMesh).getMatrixAt(i, instance); world.multiply(instance); }
          if (tinted) (mesh as THREE.InstancedMesh).getColorAt(i, tint);
          for (let t = start; t + 2 < end; t += 3) {
            for (let k = 0; k < 3; k++) {
              const at = t + (mirrored ? 2 - k : k), vertex = index ? index.getX(at) : at;
              v.fromBufferAttribute(position!, vertex).applyMatrix4(world);
              p.push(v.x, v.y, v.z);
              look.push(tint.r * (shade?.getX(vertex) ?? 1), tint.g * (shade?.getY(vertex) ?? 1), tint.b * (shade?.getZ(vertex) ?? 1), uv?.getX(vertex) ?? 0, uv?.getY(vertex) ?? 0);
            }
            surface.push(id);
          }
        }
      }
      if (solid) this.targets.push(mesh);
    };
    const walk = (o: THREE.Object3D) => {
      const mesh = o as THREE.Mesh, name = labelOf(o);
      if (!o.visible) { let hidden = false; o.traverse((c) => { hidden ||= (c as THREE.Mesh).isMesh === true; }); if (hidden) excluded.add("mesh", "hidden when the scene loads", 0, name); return; }
      if ((o as THREE.SkinnedMesh).isSkinnedMesh || AMBIENT_ROLES.includes(o.userData.gteki_role)) { excluded.add("mesh", "animated people", 0, name); return; }
      if (mesh.isMesh) collect(mesh);
      for (const child of o.children) walk(child);
    };
    for (const root of roots) { root.updateMatrixWorld(true); walk(root); }

    // Zero-area triangles (collapsed instances, degenerate caps) are not drawn.
    const keep: number[] = [], normals: number[] = [], areas: number[] = [];
    for (let t = 0; t < surface.length; t++) {
      const a = t * 9, ux = p[a + 3]! - p[a]!, uy = p[a + 4]! - p[a + 1]!, uz = p[a + 5]! - p[a + 2]!, wx = p[a + 6]! - p[a]!, wy = p[a + 7]! - p[a + 1]!, wz = p[a + 8]! - p[a + 2]!;
      const x = uy * wz - uz * wy, y = uz * wx - ux * wz, z = ux * wy - uy * wx, l = Math.hypot(x, y, z);
      if (!(l > 1e-10)) continue;
      keep.push(t); normals.push(x / l, y / l, z / l); areas.push(l / 2);
    }
    this.count = keep.length;
    this.p = new Float64Array(this.count * 9); this.n = Float64Array.from(normals); this.area = Float64Array.from(areas);
    this.surface = new Uint32Array(this.count); this.look = new Float32Array(this.count * 15); this.boxes = new Float64Array(this.count * 6);
    keep.forEach((t, i) => {
      for (let k = 0; k < 9; k++) this.p[i * 9 + k] = p[t * 9 + k]!;
      for (let k = 0; k < 3; k++) {
        this.boxes[i * 6 + k] = Math.min(p[t * 9 + k]!, p[t * 9 + 3 + k]!, p[t * 9 + 6 + k]!);
        this.boxes[i * 6 + 3 + k] = Math.max(p[t * 9 + k]!, p[t * 9 + 3 + k]!, p[t * 9 + 6 + k]!);
      }
      for (let k = 0; k < 15; k++) this.look[i * 15 + k] = look[t * 15 + k]!;
      this.surface[i] = surface[t]!;
    });
  }
  of(t: number): Surface { return this.surfaces[this.surface[t]!]!; }
  /** n · p of the triangle's plane. */
  offset(t: number): number { return this.n[t * 3]! * this.p[t * 9]! + this.n[t * 3 + 1]! * this.p[t * 9 + 1]! + this.n[t * 3 + 2]! * this.p[t * 9 + 2]!; }
}

const corner = new THREE.Triangle(), weights = new THREE.Vector3();
/** Whether triangles i and j draw the same thing at `p`: one material, vertex and instance colour and place in the texture. */
function sameLook(s: Soup, i: number, j: number, p: THREE.Vector3): boolean {
  const surface = s.of(i);
  if (surface.material !== s.of(j).material) return false;
  const [a, b] = [i, j].map((t) => {
    corner.a.fromArray(s.p, t * 9); corner.b.fromArray(s.p, t * 9 + 3); corner.c.fromArray(s.p, t * 9 + 6);
    corner.getBarycoord(p, weights);
    return [0, 1, 2, 3, 4].map((k) => weights.x * s.look[t * 15 + k]! + weights.y * s.look[t * 15 + 5 + k]! + weights.z * s.look[t * 15 + 10 + k]!);
  }) as [number[], number[]];
  // A texture repeats every whole coordinate.
  const off = (k: number) => { const d = Math.abs(a[k]! - b[k]!); return k < 3 ? d : Math.abs(d - Math.round(d)); };
  return [...(surface.colored || s.of(j).colored ? [0, 1, 2] : []), ...(surface.mapped || s.of(j).mapped ? [3, 4] : [])].every((k) => off(k) < SAME_LOOK);
}

/** Triangle i clipped to triangle j in i's plane: its corners (xyz triples), empty when they do not overlap. */
function overlap(s: Soup, i: number, j: number): number[] {
  const nx = s.n[i * 3]!, ny = s.n[i * 3 + 1]!, nz = s.n[i * 3 + 2]!, facing = nx * s.n[j * 3]! + ny * s.n[j * 3 + 1]! + nz * s.n[j * 3 + 2]! > 0 ? 1 : -1;
  let poly = Array.from(s.p.subarray(i * 9, i * 9 + 9));
  for (let e = 0; e < 3 && poly.length; e++) {
    const a = j * 9 + e * 3, b = j * 9 + ((e + 1) % 3) * 3;
    const ax = s.p[a]!, ay = s.p[a + 1]!, az = s.p[a + 2]!, ex = s.p[b]! - ax, ey = s.p[b + 1]! - ay, ez = s.p[b + 2]! - az;
    // Inward edge normal in the plane.
    const ix = (ny * ez - nz * ey) * facing, iy = (nz * ex - nx * ez) * facing, iz = (nx * ey - ny * ex) * facing;
    const out: number[] = [];
    for (let k = 0; k < poly.length; k += 3) {
      const m = (k + 3) % poly.length, x = poly[k]!, y = poly[k + 1]!, z = poly[k + 2]!, X = poly[m]!, Y = poly[m + 1]!, Z = poly[m + 2]!;
      const d = (x - ax) * ix + (y - ay) * iy + (z - az) * iz, D = (X - ax) * ix + (Y - ay) * iy + (Z - az) * iz;
      if (d >= 0) out.push(x, y, z);
      if (d >= 0 !== D >= 0) { const f = d / (d - D); out.push(x + (X - x) * f, y + (Y - y) * f, z + (Z - z) * f); }
    }
    poly = out;
  }
  return poly;
}

function polygonArea(q: readonly number[]): number {
  let x = 0, y = 0, z = 0;
  for (let k = 3; k + 5 < q.length; k += 3) {
    const ax = q[k]! - q[0]!, ay = q[k + 1]! - q[1]!, az = q[k + 2]! - q[2]!, bx = q[k + 3]! - q[0]!, by = q[k + 4]! - q[1]!, bz = q[k + 5]! - q[2]!;
    x += ay * bz - az * by; y += az * bx - ax * bz; z += ax * by - ay * bx;
  }
  return Math.hypot(x, y, z) / 2;
}

/** Sides of a face that are drawn, along `n`: bit 1 in front, bit 2 behind. */
const drawnSides = (side: THREE.Side) => (side === THREE.DoubleSide ? 3 : side === THREE.BackSide ? 2 : 1);
const flip = (sides: number) => ((sides & 1) << 1) | (sides >> 1);

interface Sample { point: THREE.Vector3; normal: THREE.Vector3; sides: number; weight: number }

/** Rank by apparent size from the nearest viewpoints that see a drawn side with nothing opaque in the way. */
function rank(samples: Sample[], area: number, viewpoints: readonly THREE.Vector3[], targets: readonly THREE.Object3D[], ray: THREE.Raycaster): Ranked {
  let best: Ranked = { score: 0, seenFromM: null };
  const to = new THREE.Vector3();
  for (const s of samples.sort((a, b) => b.weight - a.weight).slice(0, SAMPLES)) {
    const eyes: { eye: THREE.Vector3; d: number; cos: number }[] = [];
    for (const eye of viewpoints) {
      const d = to.copy(eye).sub(s.point).length();
      if (d > SIGHT_M || d === 0) continue;
      const cos = to.dot(s.normal) / d;
      if (s.sides & (cos > 0 ? 1 : 2) && Math.abs(cos) > 0.05) eyes.push({ eye, d, cos: Math.abs(cos) });
    }
    eyes.sort((a, b) => a.d - b.d);
    for (const { eye, d, cos } of eyes.slice(0, EYES_PER_SAMPLE)) {
      const score = area * cos / Math.max(d, NEAREST_EYE_M) ** 2;
      if (score <= best.score) continue;
      ray.set(eye, to.copy(s.point).sub(eye).normalize());
      ray.far = d - 0.02;
      if (castAll(ray, targets).length === 0) best = { score, seenFromM: d };
    }
  }
  return best;
}

const vec = (a: ArrayLike<number>, at: number) => new THREE.Vector3(a[at], a[at + 1], a[at + 2]);

function coplanarRows(s: Soup, tree: BoxTree, excluded: Exclusions, see: (samples: Sample[], area: number) => Ranked): CoplanarRow[] {
  interface Piece { i: number; j: number; area: number; center: THREE.Vector3; separation: number; sides: number }
  const pieces: Piece[] = [], boxes: number[] = [];
  for (let i = 0; i < s.count; i++) {
    const si = s.of(i), nx = s.n[i * 3]!, ny = s.n[i * 3 + 1]!, nz = s.n[i * 3 + 2]!, di = s.offset(i);
    tree.near(s.boxes, i * 6, LAYER_GAP_M, (j) => {
      if (j <= i) return;
      const cos = nx * s.n[j * 3]! + ny * s.n[j * 3 + 1]! + nz * s.n[j * 3 + 2]!;
      if (Math.abs(cos) < PARALLEL_COS) return;
      const q = overlap(s, i, j), area = polygonArea(q);
      if (area < 1e-7) return;
      const dj = s.offset(j);
      let separation = 0, apart = Infinity;
      const center = new THREE.Vector3(), lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
      for (let k = 0; k < q.length; k += 3) {
        const d = Math.abs(q[k]! * s.n[j * 3]! + q[k + 1]! * s.n[j * 3 + 1]! + q[k + 2]! * s.n[j * 3 + 2]! - dj);
        separation = Math.max(separation, d); apart = Math.min(apart, d);
        center.x += q[k]! * 3 / q.length; center.y += q[k + 1]! * 3 / q.length; center.z += q[k + 2]! * 3 / q.length;
        for (let c = 0; c < 3; c++) { lo[c] = Math.min(lo[c]!, q[k + c]!); hi[c] = Math.max(hi[c]!, q[k + c]!); }
      }
      if (apart > LAYER_GAP_M) return;
      const sj = s.of(j), names = () => `${si.ref.name} (${si.ref.material}) / ${sj.ref.name} (${sj.ref.material})`;
      const sides = drawnSides(si.material.side) & (cos > 0 ? drawnSides(sj.material.side) : flip(drawnSides(sj.material.side)));
      const skip = (reason: string) => excluded.add("coplanar", reason, area, names);
      if (!sides) return skip("faces point apart: no side draws both");
      if (separation > COPLANAR_GAP_M) return skip(`thin layer lifted ${COPLANAR_GAP_M * 1000}–${LAYER_GAP_M * 1000} mm off the face behind it (paving, markings, decals, sign faces)`);
      const offset = (m: THREE.Material) => (m.polygonOffset ? `${m.polygonOffsetFactor},${m.polygonOffsetUnits}` : "0,0");
      if (offset(si.material) !== offset(sj.material)) return skip("polygon offset separates the layers");
      if (!si.material.depthTest || !sj.material.depthTest) return skip("overlay drawn without a depth test");
      if (sameLook(s, i, j, center)) return skip("both faces look the same there (one material, colour and texture position)");
      pieces.push({ i, j, area, center, separation, sides });
      boxes.push(...lo, ...hi);
    });
  }
  const pieceBoxes = Float64Array.from(boxes), sets = new Sets(pieces.length);
  if (pieces.length) {
    const pieceTree = new BoxTree(pieceBoxes);
    pieces.forEach((a, at) => pieceTree.near(pieceBoxes, at * 6, CLUSTER_GAP_M, (other) => {
      if (other <= at || sets.find(other) === sets.find(at)) return;
      const b = pieces[other]!, pair = (x: Piece) => [s.surface[x.i]!, s.surface[x.j]!].sort((m, n) => m - n).join();
      if (pair(a) !== pair(b)) return;
      const n = vec(s.n, a.i * 3);
      if (Math.abs(n.dot(vec(s.n, b.i * 3))) > PARALLEL_COS && Math.abs(n.dot(b.center.clone().sub(a.center))) < 2 * COPLANAR_GAP_M) sets.join(at, other);
    }));
  }
  const groups = new Map<number, number[]>();
  pieces.forEach((_, at) => { const root = sets.find(at), g = groups.get(root); if (g) g.push(at); else groups.set(root, [at]); });
  const rows: CoplanarRow[] = [];
  for (const members of groups.values()) {
    const areaM2 = members.reduce((sum, at) => sum + pieces[at]!.area, 0), main = pieces[members.reduce((m, at) => (pieces[at]!.area > pieces[m]!.area ? at : m))]!;
    if (areaM2 < MIN_OVERLAP_M2) { excluded.add("coplanar", `overlap under ${MIN_OVERLAP_M2 * 1e4} cm²`, areaM2, `${s.of(main.i).ref.name} / ${s.of(main.j).ref.name}`); continue; }
    const box = new THREE.Box3();
    for (const at of members) box.expandByPoint(vec(pieceBoxes, at * 6)).expandByPoint(vec(pieceBoxes, at * 6 + 3));
    const n = vec(s.n, main.i * 3), m = vec(s.n, main.j * 3), facing = n.dot(m) > 0 ? 1 : -1;
    rows.push({
      kind: "coplanar", a: s.of(main.i).ref, b: s.of(main.j).ref, areaM2, position: main.center.toArray(), min: box.min.toArray(), max: box.max.toArray(),
      planeA: { normal: n.toArray(), offset: s.offset(main.i) }, planeB: { normal: m.multiplyScalar(facing).toArray(), offset: s.offset(main.j) * facing },
      separationM: Math.max(...members.map((at) => pieces[at]!.separation)),
      ...see(members.map((at) => ({ point: pieces[at]!.center, normal: vec(s.n, pieces[at]!.i * 3), sides: pieces[at]!.sides, weight: pieces[at]!.area })), areaM2),
    });
  }
  return rows;
}

const triangles = [new THREE.Triangle(), new THREE.Triangle()] as const;
const edges = [new THREE.Line3(), new THREE.Line3()] as const;
const point = new THREE.Vector3(), hitRay = new THREE.Ray(), hitAt = new THREE.Vector3();
/** Shortest distance between triangles i and j; 0 when they cross. */
function triangleDistance(s: Soup, i: number, j: number): number {
  // Neighbours in one mesh share a corner: most calls end here.
  for (let a = i * 9; a < i * 9 + 9; a += 3) for (let b = j * 9; b < j * 9 + 9; b += 3)
    if (s.p[a] === s.p[b] && s.p[a + 1] === s.p[b + 1] && s.p[a + 2] === s.p[b + 2]) return 0;
  const [a, b] = triangles;
  [a, b].forEach((t, k) => { const at = (k ? j : i) * 9; t.a.fromArray(s.p, at); t.b.fromArray(s.p, at + 3); t.c.fromArray(s.p, at + 6); });
  const corners = (t: THREE.Triangle) => [t.a, t.b, t.c] as const;
  let best = Infinity;
  for (const [t, other] of [[a, b], [b, a]] as const) {
    const c = corners(t);
    for (let k = 0; k < 3; k++) {
      best = Math.min(best, other.closestPointToPoint(c[k]!, point).distanceToSquared(c[k]!));
      const length = hitRay.origin.copy(c[k]!).distanceTo(c[(k + 1) % 3]!);
      hitRay.direction.copy(c[(k + 1) % 3]!).sub(c[k]!).divideScalar(length);
      if (hitRay.intersectTriangle(other.a, other.b, other.c, false, hitAt) && hitAt.distanceTo(hitRay.origin) <= length) return 0;
    }
  }
  for (let k = 0; k < 3; k++) for (let m = 0; m < 3; m++) {
    edges[0].set(corners(a)[k]!, corners(a)[(k + 1) % 3]!); edges[1].set(corners(b)[m]!, corners(b)[(m + 1) % 3]!);
    best = Math.min(best, edges[0].distanceSqToLine3(edges[1]));
  }
  return Math.sqrt(best);
}

function detachedRows(s: Soup, tree: BoxTree, excluded: Exclusions, see: (samples: Sample[], area: number) => Ranked): DetachedRow[] {
  const sets = new Sets(s.count);
  for (let i = 0; i < s.count; i++) tree.near(s.boxes, i * 6, TOUCH_GAP_M, (j) => {
    if (j > i && sets.find(i) !== sets.find(j) && triangleDistance(s, i, j) <= TOUCH_GAP_M) sets.join(i, j);
  });
  const islands = new Map<number, number[]>();
  for (let i = 0; i < s.count; i++) { const root = sets.find(i), g = islands.get(root); if (g) g.push(i); else islands.set(root, [i]); }
  const measured = [...islands].map(([root, members]) => {
    const box = new THREE.Box3();
    let area = 0;
    for (const t of members) { box.expandByPoint(vec(s.boxes, t * 6)).expandByPoint(vec(s.boxes, t * 6 + 3)); area += s.area[t]!; }
    return { root, members, box, area, span: box.min.distanceTo(box.max) };
  });
  // The widest connected piece is what everything else would be attached to.
  const main = measured.reduce<(typeof measured)[number] | null>((m, x) => (!m || x.span > m.span ? x : m), null);
  const rows: DetachedRow[] = [];
  for (const island of measured) {
    const { root, members, box, area, span } = island;
    const byMesh = new Map<Surface, number>();
    let widest = members[0]!;
    for (const t of members) { byMesh.set(s.of(t), (byMesh.get(s.of(t)) ?? 0) + s.area[t]!); if (s.area[t]! > s.area[widest]!) widest = t; }
    const surfaces = [...byMesh].sort((a, b) => b[1] - a[1]).map(([x]) => x), part = surfaces[0]!.ref, name = `${part.name} (${part.material})`;
    if (island === main) { excluded.add("detached", "the widest connected piece (the station itself)", area, name); continue; }
    if (span > STRUCTURE_SPAN_M) { excluded.add("detached", `longer than ${STRUCTURE_SPAN_M} m: a structure of its own`, area, name); continue; }
    const n = vec(s.n, widest * 3);
    let lo = Infinity, hi = -Infinity;
    for (const t of members) for (let k = 0; k < 9; k += 3) { const d = n.x * s.p[t * 9 + k]! + n.y * s.p[t * 9 + k + 1]! + n.z * s.p[t * 9 + k + 2]!; lo = Math.min(lo, d); hi = Math.max(hi, d); }
    if (hi - lo < SOLID_THICKNESS_M) { excluded.add("detached", `flat sheet under ${SOLID_THICKNESS_M * 100} cm thick (sign face, decal, light)`, area, name); continue; }
    let gap = Infinity, nearest = -1;
    for (const r of [0.05, 0.25, 1, 5, 20]) {
      for (const t of members) tree.near(s.boxes, t * 6, Math.min(r, gap), (j) => {
        if (sets.find(j) === root) return;
        const d = triangleDistance(s, t, j);
        if (d < gap) { gap = d; nearest = j; }
      });
      if (gap <= r) break;
    }
    const size = box.getSize(new THREE.Vector3());
    rows.push({
      kind: "detached", part, meshes: [...new Set(surfaces.map((x) => `${x.ref.name} (${x.ref.material})`))], position: box.getCenter(new THREE.Vector3()).toArray(), min: box.min.toArray(), max: box.max.toArray(),
      gapM: nearest < 0 ? null : gap, nearest: nearest < 0 ? null : s.of(nearest).ref,
      ...see([...members].sort((a, b) => s.area[b]! - s.area[a]!).slice(0, SAMPLES * 4).map((t) => ({
        point: vec(s.p, t * 9).add(vec(s.p, t * 9 + 3)).add(vec(s.p, t * 9 + 6)).divideScalar(3), normal: vec(s.n, t * 3), sides: drawnSides(s.of(t).material.side), weight: s.area[t]! })),
      // The silhouette a walker sees is at most the largest side of the bounds.
      Math.max(size.x * size.y, size.y * size.z, size.x * size.z)),
    });
  }
  return rows;
}

/** Scan everything drawn under `roots`; `viewpoints` are eye positions a player can have, used only to rank. */
export function scanGeometry(roots: readonly THREE.Object3D[], viewpoints: readonly THREE.Vector3[] = []): ScanResult {
  const excluded = new Exclusions(), soup = new Soup(roots, excluded), tree = new BoxTree(soup.boxes);
  prepareRayTrees(soup.targets);
  const ray = new THREE.Raycaster();
  const see = (samples: Sample[], area: number) => rank(samples, area, viewpoints, soup.targets, ray);
  const rows = [...coplanarRows(soup, tree, excluded, see), ...detachedRows(soup, tree, excluded, see)];
  const size = (r: CoplanarRow | DetachedRow) => (r.kind === "coplanar" ? r.areaM2 : new THREE.Vector3(...r.max).distanceToSquared(new THREE.Vector3(...r.min)));
  rows.sort((a, b) => b.score - a.score || size(b) - size(a));
  return { rows, excluded: excluded.list(), meshes: new Set(soup.surfaces.map((x) => x.mesh)).size, triangles: soup.count, scanned: [...new Set(soup.surfaces.map((x) => x.ref.path))].sort() };
}
