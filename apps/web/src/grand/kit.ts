// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
/** Instanced parts, procedural world-scale materials and one packed sheet for every sign. */
import * as THREE from "three";

const NOISE = /* glsl */ `
float h21(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+1.),f.x),f.y);}
float seam(vec2 g,float w){vec2 d=(.5-abs(fract(g)-.5));vec2 px=max(fwidth(g),vec2(.0004));vec2 e=smoothstep(vec2(w),vec2(w)+px*1.5,d);return 1.-min(e.x,e.y)*1.;}
`;
/** Each finish edits `c` (albedo), `r` (roughness) and `e` (emission) from plan metres `p`. */
const FINISH = {
  plain: `float m=vn(p*2.3)*.06+vn(p*17.)*.05;c*=.95+m;r+=m*.4;`,
  metal: `float b=vn(vec2(p.x*2.,p.y*160.));c*=.9+.13*b;r=clamp(r+.16*(b-.5),.08,1.);`,
  tile: `vec2 g=p/.6;float s=seam(g,.008);float t=h21(floor(g));float sp=h21(floor(p*210.));c*=.9+.1*t+.08*(sp-.5)+.07*(vn(p*1.3)-.5);c*=1.-.42*s;r+=.06*(t-.5)+.35*s+.05*vn(p*.7);`,
  marble: `vec2 g=p/.9;float s=seam(g,.004);vec2 q=p*.8+h21(floor(g))*7.;float v=abs(vn(vec2(q.x*.7+q.y*.5,q.y*2.3-q.x)+vn(q*2.6)*.9)-.5);c*=.94+.08*h21(floor(g));c*=.95+.07*vn(q*3.);c=mix(c*.84,c,smoothstep(.0,.045,v));c*=1.-.28*s;r+=.25*s;`,
  granite: `vec2 g=p/vec2(.9,.45);float s=seam(g,.007);float sp=h21(floor(p*160.));c*=.78+.34*sp;c*=.9+.16*h21(floor(g));c*=1.-.4*s;r+=.12*sp;`,
  ballast: `float a=vn(p*22.),b=h21(floor(p*38.));c*=.5+.55*a+.28*b;c*=.85+.3*vn(p*.9);r+=.08;`,
  asphalt: `float sp=h21(floor(p*95.));float w=vn(p*.35);c*=.62+.5*sp;c*=.8+.32*w;r-=.18*smoothstep(.55,.75,w);`,
  wood: `vec2 g=p/vec2(.12,1.4);g.y+=floor(g.x)*.37;float s=seam(g,.012);float gr=vn(vec2(p.x*46.,p.y*2.1)+vn(p*2.)*3.);c*=.72+.34*gr+.2*(h21(floor(g))-.5);c*=1.-.35*s;r+=.1*gr;`,
  carpet: `float w=h21(floor(p*260.));float k=smoothstep(.45,.5,abs(fract((p.x+p.y)*.42)-.5))+smoothstep(.45,.5,abs(fract((p.x-p.y)*.42)-.5));c*=.8+.3*w;c*=1.+.22*k;`,
  panel: `vec2 g=p/vec2(1.2,.8);float s=seam(g,.006);c*=.95+.07*h21(floor(g));c*=1.-.45*s;r+=.08*(h21(floor(g)+3.)-.5);`,
  whitetile: `vec2 g=p/vec2(.2,.1);g.x+=.5*mod(floor(g.y),2.);float s=seam(g,.03);c*=.93+.1*h21(floor(g));c*=1.-.3*s;r+=.5*s;`,
  brick: `vec2 g=p/vec2(.23,.075);g.x+=.5*mod(floor(g.y),2.);float s=seam(g,.05);c*=.74+.42*h21(floor(g));c=mix(c,vec3(.56,.5,.44),s*.7);r+=.05;`,
  ceiling: `vec2 g=p/vec2(1.2,.6);float s=seam(g,.01);c*=1.-.32*s;c*=.96+.05*h21(floor(g));`,
  louver: `float b=smoothstep(.22,.3,abs(fract(p.x/.15)-.5));c*=mix(.2,1.,b);`,
  grass: `float n=vn(p*34.)*.6+vn(p*3.)*.5;c*=.55+.75*n;`,
  /** Ceiling with its own light field, for imported halls that have no luminaires. */
  lumen: `vec2 g=p/vec2(3.6,2.4);vec2 q=abs(fract(g)-.5)*vec2(3.6,2.4);float s=seam(p/.6,.01);c*=1.-.25*s;float k=(1.-smoothstep(.1,.14,q.y))*(1.-smoothstep(1.05,1.1,q.x));e+=k*vec3(1.,.94,.84)*3.2;`,
} as const;
export type Finish = keyof typeof FINISH;

const cache = new Map<string, THREE.MeshStandardMaterial>();
export const clock = { value: 0 };
/** Tilt of the plan the seams follow, so station floors line up with the tracks. */
export function material(finish: Finish, o: { rough?: number; metal?: number; angle?: number; local?: boolean; emit?: number; side?: THREE.Side } = {}): THREE.MeshStandardMaterial {
  const key = finish + JSON.stringify(o), hit = cache.get(key);
  if (hit) return hit;
  const m = new THREE.MeshStandardMaterial({ roughness: o.rough ?? 0.7, metalness: o.metal ?? 0, side: o.side ?? THREE.FrontSide });
  if (o.emit) { m.emissive.set(0xffffff); m.emissiveIntensity = o.emit; }
  m.customProgramCacheKey = () => key;
  const cs = Math.cos(o.angle ?? 0).toFixed(6), sn = Math.sin(o.angle ?? 0).toFixed(6);
  m.onBeforeCompile = s => {
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 gW;varying vec3 gN;")
      .replace("#include <project_vertex>", `#include <project_vertex>
      {vec4 q=vec4(transformed,1.);vec3 n=objectNormal;
      #ifdef USE_INSTANCING
      q=instanceMatrix*q;n=mat3(instanceMatrix)*n;
      #endif
      ${o.local ? "gW=q.xyz;gN=normalize(n);" : "gW=(modelMatrix*q).xyz;gN=normalize(mat3(modelMatrix)*n);"}}`);
    s.fragmentShader = s.fragmentShader.replace("#include <common>", `#include <common>\nvarying vec3 gW;varying vec3 gN;${NOISE}
      void finish(inout vec3 c,inout float r,inout vec3 e){vec3 n=abs(gN);vec2 h=vec2(gW.x*${cs}-gW.z*${sn},gW.x*${sn}+gW.z*${cs});
      vec2 t=normalize(vec2(-gN.z,gN.x)+1e-5);vec2 p=n.y>.6?h:vec2(dot(gW.xz,t),gW.y);{${FINISH[finish]}}}`)
      .replace("#include <color_fragment>", "#include <color_fragment>\nfloat gR=0.;vec3 gE=vec3(0.);finish(diffuseColor.rgb,gR,gE);")
      .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nroughnessFactor=clamp(roughnessFactor+gR,.05,1.);")
      .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>\n${o.emit ? "totalEmissiveRadiance*=diffuseColor.rgb;" : ""}totalEmissiveRadiance+=gE;`);
  };
  cache.set(key, m);
  return m;
}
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
export interface SignOptions { lit?: number; density?: number; both?: boolean; pitch?: number }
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
  constructor(private readonly root: THREE.Object3D) {}
  private page(): Page {
    const canvas = document.createElement("canvas"); canvas.width = canvas.height = PAGE;
    const map = new THREE.CanvasTexture(canvas); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
    this.textures.push(map);
    const p: Page = { canvas, g: canvas.getContext("2d")!, x: 2, y: 2, row: 0, map, lit: quads(), paper: quads() };
    this.pages.push(p); return p;
  }
  private slot(key: string, w: number, h: number, draw: Draw, density: number): Slot {
    const hit = this.slots.get(key);
    if (hit) return hit;
    const k = Math.min(density, 1000 / w, 1000 / h), pw = Math.max(8, Math.round(w * k)), ph = Math.max(8, Math.round(h * k));
    let p = this.pages[this.pages.length - 1] ?? this.page();
    if (p.x + pw + 4 > PAGE) { p.x = 2; p.y += p.row + 4; p.row = 0; }
    if (p.y + ph + 4 > PAGE) p = this.page();
    p.g.save(); p.g.translate(p.x, p.y); p.g.beginPath(); p.g.rect(0, 0, pw, ph); p.g.clip(); p.g.scale(pw / 1000, pw / 1000);
    draw(p.g, 1000, (1000 * ph) / pw); p.g.restore();
    const e = 0.7, slot = { page: p, u0: (p.x + e) / PAGE, u1: (p.x + pw - e) / PAGE, v0: 1 - (p.y + ph - e) / PAGE, v1: 1 - (p.y + e) / PAGE };
    p.x += pw + 4; p.row = Math.max(p.row, ph);
    this.slots.set(key, slot); return slot;
  }
  add(m: THREE.Matrix4, w: number, h: number, key: string, draw: Draw, o: SignOptions) {
    const s = this.slot(key, w, h, draw, o.density ?? 170), v = new THREE.Vector3(), light = Math.min(o.lit ?? 1, 0.94); // under the bloom threshold, or a pale board washes out its own text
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
