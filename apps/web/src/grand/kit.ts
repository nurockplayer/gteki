// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
/** Instanced parts, procedural world-scale materials and one packed sheet for every sign. */
import * as THREE from "three";
import { material } from "../../../../stations/shared/finish.ts";

export { material };
export type { Finish } from "../../../../stations/shared/finish.ts";

export const clock = { value: 0 };
export const lamp = (power = 2.4) => material("plain", { emit: power, rough: 1 });
let glassMat: THREE.MeshPhysicalMaterial | null = null;
export function glass(): THREE.Material {
  return (glassMat ??= new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.05, metalness: 0, transparent: true, opacity: 0.2, depthWrite: false, side: THREE.DoubleSide, envMapIntensity: 1.6 })) as THREE.Material;
}

const unit = {
  box: new THREE.BoxGeometry(),
  cyl: new THREE.CylinderGeometry(0.5, 0.5, 1, 14),
  cone: new THREE.CylinderGeometry(0.34, 0.5, 1, 14),
  ball: new THREE.SphereGeometry(0.5, 14, 10),
  leaf: new THREE.IcosahedronGeometry(0.5, 1),
  /** A garment on a hanger: narrow shoulders, wide hem. */
  garment: (() => {
    const s = new THREE.Shape([[-0.42, 0.44], [-0.1, 0.5], [0.1, 0.5], [0.42, 0.44], [0.5, 0.12], [0.36, 0.08], [0.34, 0.2], [0.4, -0.5], [-0.4, -0.5], [-0.34, 0.2], [-0.36, 0.08], [-0.5, 0.12]].map(([x, y]) => new THREE.Vector2(x!, y!)));
    return new THREE.ExtrudeGeometry(s, { depth: 1, bevelEnabled: false }).translate(0, 0, -0.5).rotateY(Math.PI / 2);
  })(),
};
export type Shape = keyof typeof unit;
interface Batch { shape: Shape; mat: THREE.Material; m: number[]; c: number[] }
function split(b: Batch, cell: number): Batch[] {
  if (!cell || b.m.length < 16 * 160) return [b];
  const parts = new Map<string, Batch>();
  for (let i = 0; i < b.m.length / 16; i++) {
    const k = `${Math.floor(b.m[i * 16 + 12]! / cell)},${Math.floor(b.m[i * 16 + 14]! / cell)}`; let p = parts.get(k);
    if (!p) parts.set(k, (p = { shape: b.shape, mat: b.mat, m: [], c: [] }));
    for (let j = 0; j < 16; j++) p.m.push(b.m[i * 16 + j]!); for (let j = 0; j < 3; j++) p.c.push(b.c[i * 3 + j]!);
  }
  return [...parts.values()];
}

export class Kit {
  readonly group = new THREE.Group();
  readonly signs: Signs;
  private readonly batches = new Map<string, Batch>();
  private readonly stack: THREE.Matrix4[] = [new THREE.Matrix4()];
  private readonly t = new THREE.Object3D();
  private readonly out = new THREE.Matrix4();
  private readonly color = new THREE.Color();
  /** `cell`: split big batches into squares this wide, so what is out of view is not drawn. */
  constructor(name: string, signs?: Signs, private readonly cell = 0) { this.group.name = name; this.signs = signs ?? new Signs(this.group); }
  /** Draw `fn` in a local frame. */
  in(x: number, y: number, z: number, ry: number, fn: () => void) {
    this.t.position.set(x, y, z); this.t.rotation.set(0, ry, 0); this.t.scale.set(1, 1, 1); this.t.updateMatrix();
    this.stack.push(new THREE.Matrix4().multiplyMatrices(this.top, this.t.matrix));
    fn(); this.stack.pop();
  }
  get top() { return this.stack[this.stack.length - 1]!; }
  put(shape: Shape, mat: THREE.Material, color: number, x: number, y: number, z: number, w: number, h: number, d: number, ry = 0, rx = 0, rz = 0) {
    const key = shape + mat.uuid;
    let b = this.batches.get(key);
    if (!b) this.batches.set(key, (b = { shape, mat, m: [], c: [] }));
    this.t.position.set(x, y, z); this.t.rotation.set(rx, ry, rz, "YXZ"); this.t.scale.set(w, h, d); this.t.updateMatrix();
    this.out.multiplyMatrices(this.top, this.t.matrix);
    for (let i = 0; i < 16; i++) b.m.push(this.out.elements[i]!);
    this.color.set(color); b.c.push(this.color.r, this.color.g, this.color.b);
  }
  box(mat: THREE.Material, color: number, x: number, y: number, z: number, w: number, h: number, d: number, ry = 0, rx = 0, rz = 0) { this.put("box", mat, color, x, y, z, w, h, d, ry, rx, rz); }
  /** Box from its min/max extents. */
  span(mat: THREE.Material, color: number, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number) { this.put("box", mat, color, (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, x1 - x0, y1 - y0, z1 - z0); }
  rod(mat: THREE.Material, color: number, x: number, y: number, z: number, r: number, h: number, rx = 0, rz = 0) { this.put("cyl", mat, color, x, y, z, r * 2, h, r * 2, 0, rx, rz); }
  sign(x: number, y: number, z: number, w: number, h: number, ry: number, key: string, draw: Draw, o: SignOptions = {}) {
    this.t.position.set(x, y, z); this.t.rotation.set(o.pitch ?? 0, ry, 0, "YXZ"); this.t.scale.set(w, h, 1); this.t.updateMatrix();
    this.signs.add(new THREE.Matrix4().multiplyMatrices(this.top, this.t.matrix), w, h, key, draw, o);
  }
  mesh(geometry: THREE.BufferGeometry, mat: THREE.Material, shadow = true) {
    const m = new THREE.Mesh(geometry, mat); m.applyMatrix4(this.top); m.castShadow = shadow; m.receiveShadow = true;
    this.group.add(m); return m;
  }
  build(shadow = true): THREE.Group {
    const pieces = [...this.batches.values()].flatMap(b => split(b, this.cell));
    for (const b of pieces) {
      const n = b.m.length / 16, mesh = new THREE.InstancedMesh(unit[b.shape], b.mat, n);
      (mesh.instanceMatrix.array as Float32Array).set(b.m);
      mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(b.c), 3);
      const clear = b.mat.transparent, lit = (b.mat as THREE.MeshStandardMaterial).emissiveIntensity > 1.5;
      mesh.castShadow = shadow && !clear && !lit; mesh.receiveShadow = !clear;
      if (clear) mesh.renderOrder = 4;
      mesh.computeBoundingSphere();
      this.group.add(mesh);
    }
    this.batches.clear();
    this.signs.flush();
    return this.group;
  }
}

export type G = CanvasRenderingContext2D;
/** Draws in millimetre-like units: the sign is 1000 units wide. */
export type Draw = (g: G, w: number, h: number) => void;
/** `guide`: people find their way by it, so it keeps its full size on the low tier. */
export interface SignOptions { lit?: number; density?: number; both?: boolean; pitch?: number; guide?: boolean }
export const JP = `"GTEki Sign JP","Hiragino Sans","Noto Sans JP","Noto Sans CJK JP",sans-serif`;
export function text(g: G, s: string, x: number, y: number, size: number, color: string, o: { align?: CanvasTextAlign; weight?: number; max?: number; font?: string } = {}) {
  g.font = `${o.weight ?? 600} ${size}px ${o.font ?? JP}`; g.fillStyle = color; g.textAlign = o.align ?? "left"; g.textBaseline = "middle";
  if (o.max) g.fillText(s, x, y, o.max); else g.fillText(s, x, y);
}
const PAGE = 2048;
interface Slot { page: Page; u0: number; v0: number; u1: number; v1: number }
interface Page { canvas: HTMLCanvasElement; g: G; x: number; y: number; row: number; map: THREE.CanvasTexture; lit: Quads; paper: Quads }
interface Quads { pos: number[]; uv: number[]; col: number[]; idx: number[]; nor: number[] }
const quads = (): Quads => ({ pos: [], uv: [], col: [], idx: [], nor: [] });

/** All signs share a few canvas pages and two materials, so a thousand names cost a handful of draws. */
export class Signs {
  private pages: Page[] = [];
  private readonly slots = new Map<string, Slot>();
  readonly textures: THREE.Texture[] = [];
  constructor(private readonly root: THREE.Object3D, private readonly size = PAGE) {}
  private page(): Page {
    const canvas = document.createElement("canvas"); canvas.width = canvas.height = this.size;
    const map = new THREE.CanvasTexture(canvas); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
    this.textures.push(map);
    const p: Page = { canvas, g: canvas.getContext("2d")!, x: 2, y: 2, row: 0, map, lit: quads(), paper: quads() };
    this.pages.push(p); return p;
  }
  private slot(key: string, w: number, h: number, draw: Draw, density: number, guide = false): Slot {
    const hit = this.slots.get(key);
    if (hit) return hit;
    const k = Math.min(density, 1000 / w, 1000 / h) * (this.size === PAGE || guide ? 1 : 0.32), pw = Math.max(8, Math.round(w * k)), ph = Math.max(8, Math.round(h * k));
    let p = this.pages[this.pages.length - 1] ?? this.page();
    if (p.x + pw + 4 > this.size) { p.x = 2; p.y += p.row + 4; p.row = 0; }
    if (p.y + ph + 4 > this.size) p = this.page();
    p.g.save(); p.g.translate(p.x, p.y); p.g.beginPath(); p.g.rect(0, 0, pw, ph); p.g.clip(); p.g.scale(pw / 1000, pw / 1000);
    draw(p.g, 1000, (1000 * ph) / pw); p.g.restore();
    const e = 0.7, slot = { page: p, u0: (p.x + e) / this.size, u1: (p.x + pw - e) / this.size, v0: 1 - (p.y + ph - e) / this.size, v1: 1 - (p.y + e) / this.size };
    p.x += pw + 4; p.row = Math.max(p.row, ph);
    this.slots.set(key, slot); return slot;
  }
  add(m: THREE.Matrix4, w: number, h: number, key: string, draw: Draw, o: SignOptions) {
    const s = this.slot(key, w, h, draw, o.density ?? 170, o.guide), v = new THREE.Vector3(), light = Math.min(o.lit ?? 1, 0.94); // under the bloom threshold, or a pale board washes out its own text
    const n = new THREE.Vector3(0, 0, 1).transformDirection(m), q = light > 0 ? s.page.lit : s.page.paper, k = light || 1;
    for (const back of o.both ? [false, true] : [false]) {
      const i = q.pos.length / 3, d = back ? -1 : 1;
      for (const [x, y, a, b] of [[-0.5, -0.5, s.u0, s.v0], [0.5, -0.5, s.u1, s.v0], [0.5, 0.5, s.u1, s.v1], [-0.5, 0.5, s.u0, s.v1]] as const) {
        v.set(x * d, y, 0).applyMatrix4(m).addScaledVector(n, back ? -0.004 : 0.004);
        q.pos.push(v.x, v.y, v.z); q.uv.push(a, b); q.col.push(k, k, k); q.nor.push(n.x * d, n.y * d, n.z * d);
      }
      q.idx.push(i, i + 1, i + 2, i, i + 2, i + 3);
    }
  }
  flush() {
    for (const p of this.pages) {
      // A page keeps only the rows its signs drew on: WebGL2 mips an atlas that is not a power of two high.
      const used = Math.min(this.size, p.y + p.row + 2);
      if (used < this.size) {
        const canvas = document.createElement("canvas"); canvas.width = this.size; canvas.height = used;
        canvas.getContext("2d")!.drawImage(p.canvas, 0, 0, this.size, used, 0, 0, this.size, used);
        p.canvas = canvas; p.map.image = canvas;
        for (const kind of ["lit", "paper"] as const) {
          const q = p[kind], k = this.size / used;
          for (let i = 1; i < q.uv.length; i += 2) q.uv[i] = 1 - (1 - q.uv[i]!) * k;
        }
      }
      p.map.needsUpdate = true;
      for (const kind of ["lit", "paper"] as const) {
        const q = p[kind];
        if (!q.idx.length) continue;
        const g = new THREE.BufferGeometry();
        g.setAttribute("position", new THREE.Float32BufferAttribute(q.pos, 3)); g.setAttribute("normal", new THREE.Float32BufferAttribute(q.nor, 3));
        g.setAttribute("uv", new THREE.Float32BufferAttribute(q.uv, 2)); g.setAttribute("color", new THREE.Float32BufferAttribute(q.col, 3)); g.setIndex(q.idx);
        const mat = kind === "lit" ? new THREE.MeshBasicMaterial({ map: p.map, vertexColors: true, alphaTest: 0.35 }) : new THREE.MeshStandardMaterial({ map: p.map, roughness: 0.6, alphaTest: 0.35 });
        const mesh = new THREE.Mesh(g, mat); mesh.name = `signs-${kind}`; this.root.add(mesh);
        p[kind] = quads();
      }
    }
  }
}

export function seeded(seed: number) {
  let s = seed >>> 0 || 1;
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
export const hash = (s: string) => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; };
/** Free what a scene owns; shared materials and unit shapes stay. */
export function dispose(root: THREE.Object3D) {
  const shared = new Set<THREE.BufferGeometry>(Object.values(unit));
  root.traverse(o => {
    if (!(o instanceof THREE.Mesh)) return;
    if (!shared.has(o.geometry) && !o.geometry.userData.shared) o.geometry.dispose();
    if (o instanceof THREE.InstancedMesh) o.dispose();
    for (const m of [o.material].flat() as THREE.MeshStandardMaterial[]) if (o.name.startsWith("signs-")) { m.map?.dispose(); m.dispose(); }
  });
}
