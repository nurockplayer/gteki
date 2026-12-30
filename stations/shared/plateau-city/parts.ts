// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
/**
 * Building blocks for a station scene over PLATEAU shells: instanced boxes and cylinders by finish, one sign atlas,
 * shopfronts, ticket gates, stairs, shelters and people-scale furniture. Everything here is authored dressing in the
 * group's own local metres (Y up). Nothing is a survey, and no sign shows a logo.
 */
import type * as THREE from "three";
import { GATE_CABINET_ENVELOPE, GATE_CABINET_PARTS, gateCabinetTemplate } from "../gate-cabinet.ts";
import { gateLayout } from "./plan.ts";

type Three = typeof THREE;
export type Finish = "paving" | "wallTiles" | "paint" | "metal" | "lit" | "glass" | "stone" | "leaf";
type Item = { m: THREE.Matrix4; c: THREE.Color };

export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Boxes, cylinders and spheres, one instanced draw per finish and shape. */
export class Blocks {
  readonly root: THREE.Group;
  private readonly items = new Map<string, Item[]>();
  private readonly cabinets: Item[] = [];
  private readonly o: THREE.Object3D;
  /** Frame applied to every later piece: a shopfront or gate is authored around its own origin. */
  private frame: THREE.Matrix4;
  constructor(readonly T: Three, name: string) {
    this.root = new T.Group(); this.root.name = name;
    this.o = new T.Object3D(); this.frame = new T.Matrix4();
  }
  at(x: number, y: number, z: number, yaw: number, draw: () => void): void {
    const before = this.frame.clone();
    this.frame.multiply(new this.T.Matrix4().makeRotationY(yaw).setPosition(x, y, z));
    draw();
    this.frame = before;
  }
  matrix(): THREE.Matrix4 { return this.frame; }
  private put(shape: string, finish: Finish, color: number, x: number, y: number, z: number, w: number, h: number, d: number, rx = 0, ry = 0, rz = 0): void {
    const { o } = this;
    o.position.set(x, y, z); o.scale.set(w, h, d); o.rotation.set(rx, ry, rz, "YXZ"); o.updateMatrix();
    const key = `${shape}:${finish}`;
    let list = this.items.get(key);
    if (!list) this.items.set(key, list = []);
    list.push({ m: new this.T.Matrix4().multiplyMatrices(this.frame, o.matrix), c: new this.T.Color(color) });
  }
  box(x: number, y: number, z: number, w: number, h: number, d: number, color: number, finish: Finish = "paint", rx = 0, ry = 0, rz = 0) { this.put("box", finish, color, x, y, z, w, h, d, rx, ry, rz); }
  rod(x: number, y: number, z: number, r: number, h: number, color: number, finish: Finish = "metal", rx = 0, rz = 0) { this.put("rod", finish, color, x, y, z, r * 2, h, r * 2, rx, 0, rz); }
  ball(x: number, y: number, z: number, w: number, h: number, d: number, color: number, finish: Finish = "paint") { this.put("ball", finish, color, x, y, z, w, h, d); }
  /** Every piece placed so far, in world space, before build() moves them into instanced meshes. */
  placed(): { shape: string; finish: Finish; m: THREE.Matrix4; c: THREE.Color }[] {
    const out: { shape: string; finish: Finish; m: THREE.Matrix4; c: THREE.Color }[] = [];
    for (const [key, list] of this.items) {
      const [shape, finish] = key.split(":") as [string, Finish];
      for (const { m, c } of list) out.push({ shape, finish, m, c });
    }
    return out;
  }
  cabinet(x: number, y: number, z: number, width: number, reverse: boolean, light: number) {
    // Template X follows passenger flow. Rotate the far end cabinet so its service door faces out.
    const { halfLength, halfWidth } = GATE_CABINET_ENVELOPE;
    const m = new this.T.Matrix4().makeRotationY(reverse ? -Math.PI / 2 : Math.PI / 2);
    m.scale(new this.T.Vector3(0.95 / halfLength, 1, width / (2 * halfWidth))).setPosition(x, y, z);
    this.cabinets.push({ m: m.premultiply(this.frame), c: new this.T.Color(light) });
  }
  build(): THREE.Group {
    const { T } = this;
    if (this.cabinets.length) {
      const template = gateCabinetTemplate(1, "bySurface");
      const colors = { body: 0xb2bcc1, top: 0x273039, ic: 0x308fe5 };
      for (const part of GATE_CABINET_PARTS) {
        const finish = part === "body" ? "stone" : part === "top" ? "metal" : "lit";
        const mesh = new T.InstancedMesh(template[part], finishMaterial(T, finish), this.cabinets.length);
        mesh.name = `gate-cabinet:${part}`;
        this.cabinets.forEach(({ m, c }, i) => {
          mesh.setMatrixAt(i, m);
          mesh.setColorAt(i, part === "ok" ? c : new T.Color(colors[part]));
        });
        this.root.add(mesh);
      }
      this.cabinets.length = 0;
    }
    const shapes: Record<string, () => THREE.BufferGeometry> = {
      box: () => new T.BoxGeometry(), rod: () => new T.CylinderGeometry(0.5, 0.5, 1, 12), ball: () => new T.IcosahedronGeometry(0.5, 1),
    };
    for (const [key, list] of this.items) {
      const [shape, finish] = key.split(":") as [string, Finish];
      const mesh = new T.InstancedMesh(shapes[shape]!(), finishMaterial(T, finish), list.length);
      list.forEach(({ m, c }, i) => { mesh.setMatrixAt(i, m); mesh.setColorAt(i, c); });
      mesh.name = `${this.root.name} · ${key}`;
      this.root.add(mesh);
    }
    this.items.clear();
    return this.root;
  }
}

/**
 * The Explorer's sky light is strongly blue and there is no lamp light indoors. Divide its tint out, and add a
 * little of the surface's own colour (`fill`) for the light a lit hall would return.
 */
export function neutral<M extends THREE.Material>(material: M, fill = 0.16): M {
  const before = material.onBeforeCompile, key = material.customProgramCacheKey();
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    shader.fragmentShader = shader.fragmentShader.replace("#include <aomap_fragment>",
      `#include <aomap_fragment>\nreflectedLight.indirectDiffuse*=vec3(1.22,1.,.78); reflectedLight.indirectDiffuse+=diffuseColor.rgb*${fill.toFixed(2)};`);
  };
  material.customProgramCacheKey = () => `${key}|neutral${fill}`;
  return material;
}

function finishMaterial(T: Three, finish: Finish): THREE.Material {
  if (finish === "paving" || finish === "wallTiles") {
    // Integrate a 9 mm joint over the pixel footprint (as on the Exit 35 pavement).
    // Full tiles meet edge to edge, so there is no second surface inside the joint.
    const mat = neutral(new T.MeshStandardMaterial({ roughness: finish === "paving" ? 0.55 : 0.78 }));
    const before = mat.onBeforeCompile;
    const floor = finish === "paving";
    mat.customProgramCacheKey = () => "tile-joint-" + finish;
    mat.onBeforeCompile = (shader, renderer) => {
      before.call(mat, shader, renderer);
      shader.vertexShader = "varying vec4 vTile;\n" + shader.vertexShader.replace("#include <begin_vertex>", `
        #include <begin_vertex>
        vec2 tileSpan = vec2(length(instanceMatrix[0].xyz), length(instanceMatrix[${floor ? 2 : 1}].xyz));
        vTile = vec4((position.${floor ? "xz" : "xy"} + .5) * tileSpan, ${floor ? "tileSpan" : "vec2(.6,.3)"});
      `);
      shader.fragmentShader = "varying vec4 vTile;\n" + shader.fragmentShader.replace("#include <color_fragment>", `
        #include <color_fragment>
        vec2 span = vTile.zw;
        vec2 fw = max(fwidth(vTile.xy),vec2(.0004));
        vec2 distToLine = abs(fract(vTile.xy/span+.5)-.5)*span;
        vec2 joint = clamp((.0045+.5*fw-distToLine)/fw,vec2(0.),min(vec2(1.),.009/fw));
        joint = mix(joint,.009/span,smoothstep(.3*span,.7*span,fw));
        diffuseColor.rgb = mix(diffuseColor.rgb, ${floor ? "vec3(.086,.091,.095)" : "vec3(.407,.423,.392)"},
          1.-(1.-joint.x)*(1.-joint.y));
      `);
    };
    return mat;
  }
  if (finish === "lit") return new T.MeshBasicMaterial({ toneMapped: true });
  if (finish === "glass") return new T.MeshStandardMaterial({ transparent: true, opacity: 0.32, roughness: 0.06, metalness: 0.1, depthWrite: false });
  const [roughness, metalness] = finish === "metal" ? [0.34, 0.75] : finish === "stone" ? [0.55, 0] : [0.78, 0];
  return neutral(new T.MeshStandardMaterial({ roughness, metalness: Math.min(metalness, 0.45), flatShading: finish === "leaf" }), finish === "leaf" ? 0.05 : 0.16);
}

const FONT = '"GTEki Sign JP","Hiragino Sans","Yu Gothic","Noto Sans JP",sans-serif';
export type Draw = (g: CanvasRenderingContext2D, w: number, h: number) => void;
export function text(g: CanvasRenderingContext2D, s: string, x: number, y: number, size: number, color: string, align: CanvasTextAlign = "left", max?: number, weight = 700): void {
  g.font = `${weight} ${size}px ${FONT}`; g.fillStyle = color; g.textAlign = align; g.textBaseline = "middle";
  g.fillText(s, x, y, max);
}

interface Cell { page: number; uv: [number, number, number, number] }
/** Sign pictures on shared canvas pages. Repeated keys share one picture, across every `Signs` that uses the sheet. */
export class SignSheet {
  private page = -1; private x = 0; private y = 0; private row = 0;
  private readonly canvases: HTMLCanvasElement[] = [];
  private readonly materials: THREE.MeshBasicMaterial[] = [];
  private readonly cells = new Map<string, Cell>();
  constructor(readonly T: Three, private readonly size: number, private readonly aniso: number) {}
  cell(key: string, w: number, h: number, pxPerM: number, draw: Draw): Cell {
    const old = this.cells.get(key); if (old) return old;
    const s = this.size, cw = Math.min(s - 4, Math.max(8, Math.round(w * pxPerM))), ch = Math.min(s - 4, Math.max(8, Math.round(h * pxPerM)));
    if (this.page < 0 || this.x + cw + 4 > s) { this.x = 0; this.y += this.row; this.row = 0; }
    if (this.page < 0 || this.y + ch + 4 > s) {
      this.page++; this.x = this.y = this.row = 0;
      const c = document.createElement("canvas"); c.width = c.height = s; this.canvases.push(c);
    }
    const g = this.canvases[this.page]!.getContext("2d");
    if (g) { g.save(); g.translate(this.x + 2, this.y + 2); g.beginPath(); g.rect(0, 0, cw, ch); g.clip(); draw(g, cw, ch); g.restore(); }
    const cell: Cell = { page: this.page, uv: [(this.x + 2.5) / s, 1 - (this.y + ch + 1.5) / s, (this.x + cw + 1.5) / s, 1 - (this.y + 2.5) / s] };
    this.cells.set(key, cell); this.x += cw + 4; this.row = Math.max(this.row, ch + 4);
    const map = this.materials[this.page]?.map; if (map) map.needsUpdate = true;
    return cell;
  }
  material(page: number): THREE.MeshBasicMaterial {
    if (!this.materials[page]) {
      const map = new this.T.CanvasTexture(this.canvases[page]!); map.colorSpace = this.T.SRGBColorSpace; map.anisotropy = this.aniso;
      this.materials[page] = new this.T.MeshBasicMaterial({ map });
    }
    return this.materials[page]!;
  }
  dispose(): void { for (const m of this.materials) { m?.map?.dispose(); m?.dispose(); } }
}

/** Sign faces of one group, drawn with one mesh per sheet page. */
export class Signs {
  private readonly faces = new Map<number, { p: number[]; uv: number[] }>();
  constructor(private readonly sheet: SignSheet, private readonly blocks: Blocks, private readonly yieldMinimap = false) {}
  /** A sign `w` × `h` metres, centred at x, y, z in the current frame, facing `yaw` (0 = +Z). */
  add(key: string, w: number, h: number, x: number, y: number, z: number, yaw: number, pxPerM: number, draw: Draw): void {
    const cell = this.sheet.cell(key, w, h, pxPerM, draw), { T } = this.sheet;
    const m = this.blocks.matrix().clone().multiply(new T.Matrix4().makeRotationY(yaw).setPosition(x, y, z));
    let f = this.faces.get(cell.page); if (!f) this.faces.set(cell.page, f = { p: [], uv: [] });
    const [u0, v0, u1, v1] = cell.uv, v = new T.Vector3();
    // Explorer reads each sign-faces quad as origin, up, right, opposite.
    const corners = [[-1, -1, u0, v0], [-1, 1, u0, v1], [1, -1, u1, v0], [1, 1, u1, v1]] as const;
    for (const i of this.yieldMinimap ? [0, 1, 2, 3] : [0, 2, 3, 0, 3, 1]) {
      const [sx, sy, u, t] = corners[i]!;
      v.set(sx * w / 2, sy * h / 2, 0).applyMatrix4(m); f.p.push(v.x, v.y, v.z); f.uv.push(u, t);
    }
  }
  build(): THREE.Group {
    const { T } = this.sheet, root = new T.Group(); root.name = "signs";
    for (const [page, f] of this.faces) {
      const g = new T.BufferGeometry();
      g.setAttribute("position", new T.Float32BufferAttribute(f.p, 3)); g.setAttribute("uv", new T.Float32BufferAttribute(f.uv, 2));
      if (this.yieldMinimap) {
        const indices: number[] = [];
        for (let i = 0; i < f.p.length / 3; i += 4) indices.push(i, i + 2, i + 3, i, i + 3, i + 1);
        g.setIndex(indices);
      }
      const mesh = new T.Mesh(g, this.sheet.material(page));
      mesh.name = this.yieldMinimap ? "sign-faces:" + page : "sheet-" + page;
      root.add(mesh);
    }
    return root;
  }
}

/** Generic shop kinds. The wording is ours: a bay never names a real shop, because no source gives shop positions. */
export const TRADES = [
  { ja: "和菓子", en: "Japanese sweets", tone: 0x7b2d3a, kind: "case", goods: [0xe7b7b0, 0xf2e2bb, 0x9db07a, 0x6d3a30] },
  { ja: "洋菓子", en: "Cakes & pastry", tone: 0xc99a5b, kind: "case", goods: [0xf4e3c8, 0xc6663f, 0xf6f1e8, 0x7b4a2b] },
  { ja: "お弁当", en: "Bento", tone: 0x2f4a3a, kind: "case", goods: [0xc9432e, 0xe7c25d, 0x2a2523, 0x6d8c4a] },
  { ja: "らーめん", en: "Ramen", tone: 0xa8261d, kind: "dining", goods: [0xe9dcc3, 0xb8332a] },
  { ja: "カフェ", en: "Café", tone: 0x5b4331, kind: "dining", goods: [0x8a5a3a, 0xe9e1d3] },
  { ja: "おみやげ", en: "Souvenirs", tone: 0x23527c, kind: "shelf", goods: [0xd9503f, 0xf0c94c, 0x3f7fb5, 0xeeeae0] },
  { ja: "雑貨", en: "Gifts & goods", tone: 0x51606b, kind: "shelf", goods: [0x8fb1b8, 0xd7b58b, 0xe7e2d7, 0xb16e6a] },
  { ja: "キャラクター", en: "Character goods", tone: 0xd9672b, kind: "shelf", goods: [0xf3c623, 0xe85d75, 0x59b0d9, 0x7bc67e] },
  { ja: "本・文具", en: "Books & stationery", tone: 0x2b3d58, kind: "shelf", goods: [0xc84c3e, 0x3c6aa0, 0xe8dcc0, 0x4b8b6f] },
  { ja: "寿司", en: "Sushi", tone: 0x1f3a5f, kind: "dining", goods: [0xe8734f, 0xf4efe6] },
  { ja: "パン", en: "Bakery", tone: 0x9a6a35, kind: "case", goods: [0xc98a45, 0xe0b06c, 0x8d5527, 0xf0d9a8] },
  { ja: "ファッション", en: "Fashion", tone: 0x2a2a2e, kind: "rail", goods: [0x35405a, 0xb9a88e, 0x7d3b43, 0xe3dfd6] },
] as const;

export interface Bay { x: number; y: number; z: number; yaw: number; w: number }

/** A lit shallow shopfront standing `DEPTH` off its wall. The frame's +Z looks into the passage. */
export const DEPTH = 0.62;
export function shopfront(b: Blocks, s: Signs, bay: Bay, index: number, height = 2.5): void {
  const r = rng(index * 7919 + 17), t = TRADES[Math.floor(r() * TRADES.length)]!, w = bay.w - 0.16, h = height;
  b.at(bay.x, bay.y, bay.z, bay.yaw, () => {
    // Back wall washed from above, piers, fascia, soffit light.
    b.box(0, h / 2, 0.03, w, h, 0.05, 0xf1ead9, "lit");
    b.box(0, h * 0.21, 0.07, w, h * 0.42, 0.05, 0x6d5a48);
    for (const e of [-1, 1]) b.box(e * (w / 2 + 0.04), (h + 0.55) / 2, DEPTH / 2, 0.1, h + 0.55, DEPTH, 0x3b3d42, "metal");
    b.box(0, h + 0.27, DEPTH / 2, w + 0.16, 0.56, DEPTH, t.tone, "stone");
    b.box(0, h - 0.03, DEPTH * 0.55, w - 0.1, 0.05, 0.12, 0xfff3d8, "lit");
    b.box(0, 0.05, DEPTH / 2, w, 0.1, DEPTH, 0x2c2c30, "stone");
    const css = `#${t.tone.toString(16).padStart(6, "0")}`, sw = Math.min(w - 0.1, 3.4);
    s.add(`trade:${t.ja}`, sw, 0.46, 0, h + 0.27, DEPTH + 0.012, 0, 150, (g, W, H) => {
      g.fillStyle = css; g.fillRect(0, 0, W, H);
      text(g, t.ja, W / 2, H * 0.4, H * 0.5, "#fffaf0", "center", W * 0.92, 800);
      text(g, t.en, W / 2, H * 0.8, H * 0.21, "#f0e3cc", "center", W * 0.9, 600);
    });
    if (t.kind === "case") {
      const n = Math.max(1, Math.round(w / 1.25)), cw = w / n - 0.05;
      for (let i = 0; i < n; i++) {
        const x = -w / 2 + (i + 0.5) * (w / n);
        b.box(x, 0.36, DEPTH - 0.22, cw, 0.52, 0.42, 0xe9e4da, "stone");
        b.box(x, 0.98, DEPTH - 0.2, cw, 0.7, 0.4, 0xd8eef2, "glass");
        for (const y of [0.68, 0.96]) {
          b.box(x, y, DEPTH - 0.21, cw - 0.06, 0.02, 0.34, 0xfff7e6, "lit");
          const m = Math.floor((cw - 0.1) / 0.13);
          for (let k = 0; k < m; k++) b.box(x - cw / 2 + 0.12 + k * 0.13, y + 0.05, DEPTH - 0.2, 0.09, 0.05 + 0.05 * r(), 0.2, t.goods[(k + i + (y > 0.8 ? 1 : 0)) % t.goods.length]!);
        }
        b.box(x, 1.35, DEPTH - 0.2, cw, 0.035, 0.42, 0xd9dde0, "metal");
      }
      for (let k = 0; k < Math.floor(w / 0.34); k++) b.box(-w / 2 + 0.24 + k * 0.34, 1.86, 0.16, 0.26, 0.2 + 0.1 * r(), 0.18, t.goods[k % t.goods.length]!);
      b.box(0, 1.72, 0.17, w - 0.1, 0.035, 0.24, 0x8b6a49);
    } else if (t.kind === "dining") {
      // Noren over a half-open door, menu case and stools seen through the glass.
      b.box(-w * 0.27, h * 0.5, DEPTH - 0.12, w * 0.42, h - 0.1, 0.04, 0xcfe3e6, "glass");
      for (let k = 0; k <= 6; k++) b.box(-w * 0.48 + k * w * 0.07, h * 0.5, DEPTH - 0.1, 0.04, h - 0.1, 0.05, 0x5a3b26);
      const n = 4;
      for (let k = 0; k < n; k++) b.box(w * 0.08 + (k + 0.5) * w * 0.4 / n, h - 0.42, DEPTH - 0.06, w * 0.4 / n - 0.02, 0.62, 0.02, t.tone, "paint");
      b.box(w * 0.28, 0.6, 0.3, w * 0.4, 0.95, 0.3, 0x7a4e2f);
      for (let k = 0; k < 5; k++) b.rod(w * 0.1 + k * w * 0.09, 1.15, 0.3, 0.075, 0.07, t.goods[k % 2]!, "stone");
      b.box(w * 0.28, 1.75, 0.12, w * 0.38, 0.5, 0.05, 0x3a2a20);
    } else if (t.kind === "rail") {
      for (const e of [-1, 1]) {
        b.rod(e * w * 0.26, 1.55, 0.3, 0.018, w * 0.42, 0xb9bcc0, "metal", 0, Math.PI / 2);
        const m = Math.floor(w * 0.4 / 0.09);
        for (let k = 0; k < m; k++) b.box(e * w * 0.26 - w * 0.2 + k * 0.09, 1.12, 0.3, 0.05, 0.78, 0.36, t.goods[Math.floor(r() * t.goods.length)]!);
      }
      b.rod(0, 0.85, 0.36, 0.13, 0.75, t.goods[0]!, "paint"); b.box(0, 1.34, 0.36, 0.4, 0.5, 0.2, t.goods[3]!); b.ball(0, 1.75, 0.36, 0.2, 0.26, 0.22, 0xe9e2d6);
    } else {
      for (const y of [0.32, 0.78, 1.24, 1.7]) {
        b.box(0, y, 0.25, w - 0.1, 0.035, 0.4, 0xe4ddcf);
        const m = Math.floor((w - 0.2) / 0.19);
        for (let k = 0; k < m; k++) { const q = 0.16 + 0.19 * r(); b.box(-w / 2 + 0.2 + k * 0.19, y + q / 2 + 0.02, 0.25, 0.15, q, 0.26, t.goods[Math.floor(r() * t.goods.length)]!); }
      }
    }
  });
}

/** A line of IC gates across a passage running along local Z, with walkable lanes. Returns the solid cabinets as x ranges. */
export function gateLine(b: Blocks, s: Signs, x0: number, x1: number, y: number, z: number, name: { ja: string; en: string }, fence = true): [number, number][] {
  const { cab, pitch, n } = gateLayout(x1 - x0), left = (x0 + x1) / 2 - n * pitch / 2;
  const solid: [number, number][] = [];
  for (let i = 0; i <= n; i++) {
    const x = left + i * pitch;
    b.cabinet(x, y, z, cab, i === n, i % 4 === 3 ? 0xd04437 : 0x44b865);
    solid.push([x - cab / 2, x + cab / 2]);
  }
  if (fence) for (const [a, c] of [[x0, left - cab / 2], [left + n * pitch + cab / 2, x1]] as const) if (c - a > 0.05) {
    b.box((a + c) / 2, y + 0.55, z, c - a, 1.1, 0.06, 0xbfd6dc, "glass"); b.box((a + c) / 2, y + 1.1, z, c - a, 0.05, 0.08, 0xa9b0b5, "metal"); solid.push([a, c]);
  }
  const w = Math.min(7.6, x1 - x0 - 0.6);
  b.box((x0 + x1) / 2, y + 2.72, z, w + 0.1, 0.62, 0.16, 0x20262b, "metal");
  for (const e of [-1, 1]) s.add(`gate:${name.ja}`, w, 0.54, (x0 + x1) / 2, y + 2.72, z + e * 0.09, e > 0 ? 0 : Math.PI, 110, (g, W, H) => {
    g.fillStyle = "#14181c"; g.fillRect(0, 0, W, H); g.fillStyle = "#1c8f4d"; g.fillRect(0, 0, W * 0.012, H);
    text(g, name.ja, W * 0.04, H * 0.42, H * 0.56, "#fff", "left", W * 0.6, 800); text(g, name.en, W * 0.96, H * 0.55, H * 0.32, "#d5dde2", "right", W * 0.36, 600);
  });
  return solid;
}

/** Straight stairs from (x, y0, z0) rising to y1 along `dir` (+1 or −1 in Z). Returns the run length. */
export function stairs(b: Blocks, x: number, w: number, y0: number, y1: number, z0: number, dir: 1 | -1): number {
  const n = Math.round((y1 - y0) / 0.165), rise = (y1 - y0) / n, run = 0.31, len = n * run;
  for (let i = 0; i < n; i++) {
    const z = z0 + dir * (i + 0.5) * run, top = y0 + (i + 1) * rise;
    b.box(x, top - rise / 2 - 0.04, z, w, rise + 0.08, run + 0.01, 0xb9b5ac, "stone");
    b.box(x, top + 0.004, z - dir * (run / 2 - 0.03), w, 0.012, 0.05, 0xe5b93a);
  }
  const slope = Math.atan2(y1 - y0, len), mid = (y0 + y1) / 2, cz = z0 + dir * len / 2, L = Math.hypot(len, y1 - y0);
  for (const e of [-1, 0, 1]) {
    if (e === 0 && w < 3.4) continue;
    b.box(x + e * (w / 2 - 0.06), mid + 0.86, cz, 0.045, 0.045, L, 0xc9cdd0, "metal", -dir * slope);
    b.box(x + e * (w / 2 - 0.06), mid + 0.66, cz, 0.035, 0.035, L, 0xc9cdd0, "metal", -dir * slope);
  }
  for (const e of [-1, 1]) b.box(x + e * (w / 2 + 0.05), mid + 0.1, cz, 0.1, 1.5, L, 0xe9e6de, "stone", -dir * slope);
  return len;
}

export function tree(b: Blocks, x: number, y: number, z: number, r: () => number): void {
  const h = 5.4 + r() * 2.6, k = h / 7;
  b.rod(x, y + h * 0.24, z, 0.13 * k, h * 0.48, 0x6a5645, "paint");
  b.box(x, y + 0.02, z, 1.3, 0.05, 1.3, 0x5d5a50);
  for (let i = 0; i < 5; i++) {
    const a = i * 2.4 + r(), q = i ? 0.9 * k : 0;
    b.ball(x + Math.cos(a) * q, y + h * (0.62 + 0.09 * (i % 3)), z + Math.sin(a) * q, 2.9 * k * (0.8 + 0.3 * r()), 2.4 * k, 2.9 * k * (0.8 + 0.3 * r()), [0x587b3f, 0x6a8c48, 0x4d6e3a, 0x7a9650][Math.floor(r() * 4)]!, "leaf");
  }
}

export function lamp(b: Blocks, x: number, y: number, z: number): void {
  b.rod(x, y + 2.6, z, 0.07, 5.2, 0x2d3431); b.rod(x, y + 0.35, z, 0.16, 0.7, 0x2d3431); b.box(x, y + 5.05, z, 1.5, 0.06, 0.08, 0x2d3431, "metal");
  for (const e of [-1, 1]) b.ball(x + e * 0.72, y + 4.78, z, 0.42, 0.46, 0.42, 0xfff4da, "lit");
}

/** One floor-guide board: facts only (names and floors as each building's own page prints them), no map or arrows. */
export function guideBoard(b: Blocks, s: Signs, x: number, y: number, z: number, yaw: number, key: string, title: { ja: string; en: string }, rows: { floor: string; names: string[] }[], note: string): void {
  const w = 2.6, h = 1.9;
  b.at(x, y, z, yaw, () => {
    b.box(0, 1.35, 0, w + 0.12, h + 0.12, 0.1, 0x2b2f33, "metal");
    for (const e of [-1, 1]) b.box(e * (w / 2 - 0.1), 0.2, 0, 0.08, 0.42, 0.08, 0x2b2f33, "metal");
    for (const side of [0, Math.PI]) s.add(`guide:${key}`, w, h, 0, 1.35, side ? -0.056 : 0.056, side, 380, (g, W, H) => {
      g.fillStyle = "#f7f5ef"; g.fillRect(0, 0, W, H); g.fillStyle = "#1f2a33"; g.fillRect(0, 0, W, H * 0.12);
      text(g, title.ja, W * 0.02, H * 0.06, H * 0.066, "#fff", "left", W * 0.62, 800); text(g, title.en, W * 0.98, H * 0.064, H * 0.036, "#cfd8de", "right", W * 0.34);
      // Search the same 5% size steps. A smaller font fits at least as many
      // names per line and needs less height. Small directories usually fit at once.
      const top = H * 0.145, bottom = H * 0.945, sizes: number[] = [];
      for (let size = H * 0.034; size > 5; size *= 0.95) sizes.push(size);
      function layout(size: number) {
        const line = size * 1.34; let yy = top; const out: [string, number, number, boolean][] = [];
        g.font = `600 ${size}px ${FONT}`;
        for (const row of rows) {
          out.push([row.floor, W * 0.02, yy, true]);
          let cur = "";
          for (const name of row.names) {
            const next = cur ? `${cur}　${name}` : name;
            if (g.measureText(next).width > W * 0.84 && cur) { out.push([cur, W * 0.13, yy, false]); yy += line; cur = name; } else cur = next;
          }
          out.push([cur, W * 0.13, yy, false]); yy += line * 1.3;
        }
        return { out, fits: yy <= bottom };
      }
      let i = 0, result = layout(sizes[0]!);
      if (!result.fits) {
        let lo = 1, hi = sizes.length - 1;
        while (lo < hi) {
          const mid = (lo + hi) >> 1, trial = layout(sizes[mid]!);
          if (trial.fits) { hi = mid; result = trial; } else lo = mid + 1;
        }
        i = lo;
        if (!result.fits) result = layout(sizes[i]!);
      }
      const size = sizes[i]!;
      for (const [t, px, py, head] of result.out) text(g, t, px, py + size / 2, head ? size * 1.15 : size, head ? "#b5452c" : "#20272c", "left", head ? W * 0.1 : W * 0.86, head ? 800 : 600);
      text(g, note, W * 0.02, H * 0.972, H * 0.02, "#6a6f73", "left", W * 0.96, 500);
    });
  });
}

/** A static coach body for trains on other tracks. Colours are plain bands, no lettering. */
export function coaches(b: Blocks, x: number, y: number, z0: number, cars: number, body: number, bands: [number, number, number][], opts: { len: number; nose: boolean }): void {
  const { len, nose } = opts;
  for (let i = 0; i < cars; i++) {
    const z = z0 + (i + 0.5) * len, w = 2.94;
    b.box(x, y + 1.95, z, w, 2.55, len - 0.5, body, "metal"); b.box(x, y + 3.3, z, w - 0.35, 0.22, len - 0.6, 0xc9ccd0, "metal"); b.box(x, y + 0.45, z, w - 0.3, 0.5, len - 1.6, 0x34383c);
    for (const [yy, hh, c] of bands) b.box(x, y + yy, z, w + 0.02, hh, len - 0.48, c);
    const n = Math.floor(len / (nose ? 1.05 : 2.45));
    for (let k = 0; k < n; k++) b.box(x, y + 2.42, z - len / 2 + (k + 0.5) * len / n, w + 0.03, nose ? 0.42 : 0.82, nose ? 0.62 : 1.7, 0x1f2a33, "metal");
    if (!nose) for (let k = 0; k < 4; k++) b.box(x, y + 1.85, z - len / 2 + (k + 0.5) * len / 4, w + 0.05, 1.95, 1.3, 0xb9bec2, "metal");
    b.box(x, y + 3.62, z, 1.7, 0.4, 3.1, 0x9aa0a5, "metal");
  }
}
