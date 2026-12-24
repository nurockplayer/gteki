// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
// Three illustrative bookshop rooms (2026-12-23 JST): the annex's B1 books and café, and interpretations of the former
// Book Wing's B1 and 1F as they might have looked before closure. Layouts, book designs and decor are invented for the
// scene; nothing here is a survey. Light is baked into vertex colours from each room's own lamps, so the materials are
// unlit and ignore the renderer's lights.
import * as THREE from "three";

type V3 = [number, number, number];
type V4 = [number, number, number, number];
type Zone = "annex" | "bookB1" | "book1";
type PartName = "wood" | "wall" | "plain" | "print" | "plate" | "floor" | "shade" | "glass";
interface View { eye: V3; target: V3 }
/** A strip light from a to b, or with `to` a spot at a aimed there. Reach is where it has faded out. */
interface Lamp { a: V3; b?: V3; to?: V3; cone?: number; power: number; reach: number }
interface Part { pos: number[]; uv: number[]; col: number[]; idx: number[] }
interface Look { wood: V3; steel: V3; led: V3; levels: number; height: number; depth: number }

const WHITE: V3 = [1, 1, 1], FULL: V4 = [1, 1, 1, 1], NO_UV: readonly number[] = [0, 0, 0, 0, 0, 0, 0, 0];
const PAPER: V3 = [0.8, 0.72, 0.57], BLACK: V3 = [0.012, 0.011, 0.01], BRASS: V3 = [0.62, 0.41, 0.17], IVORY: V3 = [0.78, 0.72, 0.62];
const STEEL: V3 = [0.05, 0.051, 0.054], LAMP: V3 = [1.25, 1.12, 0.92];
const WARM: V3 = [1, 0.92, 0.79];
const X: V3 = [1, 0, 0], Y: V3 = [0, 1, 0], Z: V3 = [0, 0, 1];
const scale = (c: V3, s: number): V3 => [c[0] * s, c[1] * s, c[2] * s];
const smooth = (t: number): number => { const c = Math.min(1, Math.max(0, t)); return c * c * (3 - 2 * c); };

function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------- modelling

class Kit {
  readonly parts = new Map<PartName, Part>();
  tris = 0;
  private frame = new THREE.Matrix4();
  private readonly p = new THREE.Vector3();
  private readonly n = new THREE.Vector3();

  constructor(readonly rnd: () => number, private readonly lamps: readonly Lamp[], private readonly ambient: number, readonly richLimit: number) {}

  pick(count: number): number { return Math.floor(this.rnd() * count) % count; }

  /** Runs fn in a frame at (x, y, z), turned by yaw, then pitch, then roll. */
  at(x: number, y: number, z: number, yaw: number, fn: () => void, pitch = 0, roll = 0): void {
    const outer = this.frame;
    const local = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(pitch, yaw, roll, "YXZ")).setPosition(x, y, z);
    this.frame = outer.clone().multiply(local);
    fn();
    this.frame = outer;
  }

  private light(): number {
    const { p, n } = this;
    let sum = this.ambient * (0.8 + 0.2 * n.y);
    for (const { a, b, to, cone = 0.8, power, reach } of this.lamps) {
      let qx = a[0], qy = a[1], qz = a[2];
      if (b) {
        const ex = b[0] - qx, ey = b[1] - qy, ez = b[2] - qz;
        const t = Math.min(1, Math.max(0, ((p.x - qx) * ex + (p.y - qy) * ey + (p.z - qz) * ez) / (ex * ex + ey * ey + ez * ez)));
        qx += ex * t; qy += ey * t; qz += ez * t;
      }
      const dx = qx - p.x, dy = qy - p.y, dz = qz - p.z, d2 = dx * dx + dy * dy + dz * dz;
      if (d2 > reach * reach) continue;
      const d = Math.sqrt(d2) + 1e-4, fade = (1 - d2 / (reach * reach)) ** 2;
      let w = power * fade * Math.max(0, ((n.x * dx + n.y * dy + n.z * dz) / d) * 0.86 + 0.14);
      if (to) {
        const ax = to[0] - a[0], ay = to[1] - a[1], az = to[2] - a[2];
        const c = -(ax * dx + ay * dy + az * dz) / (d * Math.hypot(ax, ay, az));
        w *= smooth((c - cone) / (1 - cone) * 1.7);
      }
      sum += w;
    }
    return sum < 1 ? sum : 1 + 0.35 * (1 - Math.exp((1 - sum) / 0.35));
  }

  private part(name: PartName): Part {
    let part = this.parts.get(name);
    if (!part) this.parts.set(name, part = { pos: [], uv: [], col: [], idx: [] });
    return part;
  }

  /** ao scales the baked light; on shade and glass it is the opacity instead. */
  private vertex(name: PartName, part: Part, at: V3, normal: V3, tint: V3, ao: number, u: number, v: number, lit: boolean): number {
    const p = this.p.set(at[0], at[1], at[2]).applyMatrix4(this.frame);
    part.pos.push(p.x, p.y, p.z);
    part.uv.push(u, v);
    if (name === "shade" || name === "glass") part.col.push(tint[0], tint[1], tint[2], ao);
    else if (!lit) part.col.push(tint[0] * ao, tint[1] * ao, tint[2] * ao, 1);
    else {
      this.n.set(normal[0], normal[1], normal[2]).transformDirection(this.frame);
      const l = this.light() * ao;
      part.col.push(tint[0] * l * WARM[0], tint[1] * l * (WARM[1] + 0.03), tint[2] * l * (WARM[2] + 0.08), 1);
    }
    return part.pos.length / 3 - 1;
  }

  /** Corners run round the face; it is wound to face n. */
  quad(name: PartName, a: V3, b: V3, c: V3, d: V3, n: V3, tint: V3, ao: V4 = FULL, uv: readonly number[] = NO_UV, lit = true): void {
    const part = this.part(name);
    const i = this.vertex(name, part, a, n, tint, ao[0], uv[0]!, uv[1]!, lit);
    this.vertex(name, part, b, n, tint, ao[1], uv[2]!, uv[3]!, lit);
    this.vertex(name, part, c, n, tint, ao[2], uv[4]!, uv[5]!, lit);
    this.vertex(name, part, d, n, tint, ao[3], uv[6]!, uv[7]!, lit);
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const facing = (uy * vz - uz * vy) * n[0] + (uz * vx - ux * vz) * n[1] + (ux * vy - uy * vx) * n[2];
    if (facing > 0) part.idx.push(i, i + 1, i + 2, i, i + 2, i + 3);
    else part.idx.push(i, i + 2, i + 1, i, i + 3, i + 2);
    this.tris += 2;
  }

  /** A subdivided plane from o along u and v, so baked light can vary across it. Texture repeats every `tile` metres. */
  sheet(name: PartName, o: V3, u: V3, v: V3, n: V3, nu: number, nv: number, tint: V3, tile: number, ao: (s: number, t: number) => number): void {
    const at = (s: number, t: number): V3 => [o[0] + u[0] * s + v[0] * t, o[1] + u[1] * s + v[1] * t, o[2] + u[2] * s + v[2] * t];
    const lu = Math.hypot(...u) / tile, lv = Math.hypot(...v) / tile;
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
      const s0 = i / nu, s1 = (i + 1) / nu, t0 = j / nv, t1 = (j + 1) / nv;
      this.quad(name, at(s0, t0), at(s1, t0), at(s1, t1), at(s0, t1), n, tint, [ao(s0, t0), ao(s1, t0), ao(s1, t1), ao(s0, t1)],
        [s0 * lu, t0 * lv, s1 * lu, t0 * lv, s1 * lu, t1 * lv, s0 * lu, t1 * lv]);
    }
  }

  /** Box standing on y0, centred on x and z; grain follows its longest side. A bevel gives arrises that catch light. */
  box(name: PartName, cx: number, y0: number, cz: number, sx: number, sy: number, sz: number, tint: V3, bevel = 0, ao: V4 = FULL, lit = true): void {
    const h: V3 = [sx / 2, sy / 2, sz / 2], o: V3 = [cx, y0 + sy / 2, cz];
    const long = sx >= sy && sx >= sz ? 0 : sy >= sz ? 1 : 2;
    const ou = this.rnd(), ov = this.rnd();
    const corner = (axis: number, s: V3): V3 => [0, 1, 2].map((k) => o[k]! + s[k]! * (h[k]! - (k === axis ? 0 : bevel))) as V3;
    const face = (pts: [V3, V3, V3, V3], axis: number, n: V3, c: V3): void => {
      const uv: number[] = [];
      if (name === "wood") {
        const across = axis === long ? (axis + 1) % 3 : 3 - axis - long, along = axis === long ? (axis + 2) % 3 : long;
        for (const p of pts) uv.push(p[across]! / 0.6 + ou, p[along]! / 2.4 + ov);
      }
      // ao runs [bottom, bottom, top, top] on upright faces.
      const shade = pts.map((p) => (p[1] > o[1] ? ao[2] : ao[0])) as V4;
      this.quad(name, pts[0], pts[1], pts[2], pts[3], n, c, shade, uv.length ? uv : NO_UV, lit);
    };
    const bright = scale(tint, 1.25);
    for (let axis = 0; axis < 3; axis++) {
      const e = (axis + 1) % 3, f = (axis + 2) % 3;
      for (const sign of [-1, 1]) {
        const at = (se: number, sf: number): V3 => { const s: V3 = [0, 0, 0]; s[axis] = sign; s[e] = se; s[f] = sf; return corner(axis, s); };
        const n: V3 = [0, 0, 0];
        n[axis] = sign;
        face([at(-1, -1), at(1, -1), at(1, 1), at(-1, 1)], axis, n, tint);
      }
      if (bevel) for (const se of [-1, 1]) for (const sf of [-1, 1]) {
        const at = (on: number, run: number): V3 => { const s: V3 = [0, 0, 0]; s[axis] = run; s[e] = se; s[f] = sf; return corner(on, s); };
        const n: V3 = [0, 0, 0];
        n[e] = se; n[f] = sf;
        face([at(e, -1), at(e, 1), at(f, 1), at(f, -1)], e === long ? f : e, n, bright);
      }
    }
    if (bevel) for (const a of [-1, 1]) for (const b of [-1, 1]) for (const c of [-1, 1]) {
      const s: V3 = [a, b, c], tip = corner(2, s);
      face([corner(0, s), corner(1, s), tip, tip], 0, s, bright);
    }
  }

  /** Turned profile of [radius, height] pairs; travelling up the outside faces outwards. */
  lathe(name: PartName, x: number, y: number, z: number, profile: ReadonlyArray<[number, number]>, seg: number, tint: V3, lit = true, ao = 1): void {
    const part = this.part(name);
    for (let i = 0; i + 1 < profile.length; i++) {
      const [r0, h0] = profile[i]!, [r1, h1] = profile[i + 1]!;
      const dr = r1 - r0, dh = h1 - h0, flat = Math.abs(dr) > Math.abs(dh) * 2;
      const first = part.pos.length / 3;
      for (let k = 0; k <= seg; k++) {
        const t = (k / seg) * Math.PI * 2, c = Math.cos(t), s = Math.sin(t), n: V3 = [dh * c, -dr, dh * s];
        for (const [r, h] of [[r0, h0], [r1, h1]] as const) {
          const px = x + r * c, pz = z + r * s;
          this.vertex(name, part, [px, y + h, pz], n, tint, ao, flat ? px / 0.6 : (t * r) / 0.6, flat ? pz / 2.4 : h / 2.4, lit);
        }
      }
      for (let k = 0; k < seg; k++) {
        const a = first + k * 2, d = a + 1, b = a + 2, c = a + 3;
        part.idx.push(a, c, b, a, d, c);
      }
      this.tris += seg * 2;
    }
  }

  /** Soft contact shadow (or, with a tint, a pool of light) lying on y. */
  shadow(x: number, y: number, z: number, w: number, d: number, alpha: number, tint: V3 = BLACK): void {
    const a = w / 2, b = d / 2;
    this.quad("shade", [x - a, y + 0.003, z + b], [x + a, y + 0.003, z + b], [x + a, y + 0.003, z - b], [x - a, y + 0.003, z - b], Y, tint,
      [alpha, alpha, alpha, alpha], [0, 0, 1, 0, 1, 1, 0, 1]);
  }
}

// ---------------------------------------------------------------- printed art

const ATLAS = 2048, SPINES = 128, GROUPS = 16, COVERS = 24;
const INKS: Record<Zone, string[]> = {
  annex: ["#f4efe2", "#e8dcc0", "#d8432f", "#f0b63c", "#3d7fa6", "#79a86a", "#f3f3ee", "#e98b8b", "#2f4460", "#f7e7c6", "#7b5a94", "#ffffff"],
  bookB1: ["#5a2420", "#1f3340", "#2f4034", "#d9ceb4", "#3a2b24", "#8a6a3a", "#e9e2d1", "#40303c", "#13191f", "#b9a98a", "#6d3a26", "#516066"],
  book1: ["#f6f4ee", "#ebe7dd", "#ffffff", "#c9c3b6", "#26282a", "#d5532f", "#e6c74e", "#33617a", "#a9b8a4", "#efe3d4", "#f4f1ea", "#7f8d94"],
};
interface Art { atlas: THREE.CanvasTexture; plate: THREE.CanvasTexture; spine: V3[]; cover: V3[] }

const cell = (x: number, y: number, w: number, h: number, size: number): number[] => {
  const u0 = (x + 1) / size, u1 = (x + w - 1) / size, v0 = 1 - (y + h - 1) / size, v1 = 1 - (y + 1) / size;
  return [u0, v0, u1, v0, u1, v1, u0, v1];
};
const spineUV = (id: number): number[] => cell((id % 64) * 32, (id >> 6) * 256, 32, 256, ATLAS);
const groupUV = (id: number, part: number): number[] => cell((id % 8) * 256, 512 + (id >> 3) * 256, 256 * part, 256, ATLAS);
const coverUV = (id: number): number[] => cell((id % 8) * 256, 1024 + Math.floor(id / 8) * 341, 256, 341, ATLAS);
/** Plate cells: 0–3 text pages, 4–7 illustrated pages, 8–11 prints. */
const plateUV = (id: number): number[] => cell((id % 4) * 256, Math.floor(id / 4) * 341, 256, 341, 1024);

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const el = document.createElement("canvas");
  el.width = w;
  el.height = h;
  return [el, el.getContext("2d")!];
}

function texture(el: HTMLCanvasElement, repeat = false): THREE.CanvasTexture {
  const map = new THREE.CanvasTexture(el);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  if (repeat) map.wrapS = map.wrapT = THREE.RepeatWrapping;
  return map;
}

const dark = (hex: string): boolean => { const c = new THREE.Color(hex); return c.r * 0.3 + c.g * 0.6 + c.b * 0.1 < 0.28; };
const linear = (hex: string): V3 => { const c = new THREE.Color(hex); return [c.r, c.g, c.b]; };

/** A made-up mark with the density of a printed character. */
function mark(g: CanvasRenderingContext2D, x: number, y: number, s: number, rnd: () => number): void {
  g.lineWidth = Math.max(0.8, s * 0.1);
  g.beginPath();
  const rows = 2 + Math.floor(rnd() * 3);
  for (let i = 0; i < rows; i++) {
    const h = y + s * (0.12 + (0.74 * i) / rows), inset = rnd() * 0.25 * s;
    g.moveTo(x + inset, h);
    g.lineTo(x + s * 0.92 - inset * rnd(), h + s * 0.03);
  }
  const v = x + s * (0.25 + rnd() * 0.5);
  g.moveTo(v, y + rnd() * s * 0.3);
  g.lineTo(v, y + s * 0.9);
  g.moveTo(v, y + s * 0.5);
  g.lineTo(x + s * (rnd() < 0.5 ? 0.06 : 0.94), y + s * 0.92);
  g.stroke();
}

function drawSpine(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, bg: string, accent: string, rnd: () => number): void {
  g.fillStyle = bg;
  g.fillRect(x, y, w, h);
  const ink = dark(bg) ? (rnd() < 0.5 ? "#d9bd7c" : "#efe8d8") : rnd() < 0.7 ? "#26221f" : "#8c2b22";
  if (rnd() < 0.4) {
    g.fillStyle = accent;
    g.fillRect(x, y + h * (rnd() < 0.5 ? 0 : 0.72), w, h * (0.06 + rnd() * 0.22));
  }
  g.strokeStyle = g.fillStyle = ink;
  const s = w * (0.4 + rnd() * 0.18), count = 4 + Math.floor(rnd() * 6);
  for (let i = 0; i < count; i++) mark(g, x + (w - s) / 2, y + h * 0.1 + i * s * 1.12, s, rnd);
  for (let i = 0; i < 3; i++) mark(g, x + w * 0.36, y + h * 0.74 + i * w * 0.31, w * 0.28, rnd);
  if (rnd() < 0.6) { g.beginPath(); g.arc(x + w / 2, y + h * 0.94, w * 0.13, 0, 7); g.fill(); }
  const round = g.createLinearGradient(x, 0, x + w, 0);
  round.addColorStop(0, "rgba(0,0,0,.55)");
  round.addColorStop(0.16, "rgba(0,0,0,.12)");
  round.addColorStop(0.4, "rgba(255,255,255,.16)");
  round.addColorStop(0.7, "rgba(0,0,0,.06)");
  round.addColorStop(1, "rgba(0,0,0,.6)");
  g.fillStyle = round;
  g.fillRect(x, y, w, h);
}

/** An original picture: sun and ridges, arcs, stems, colour fields, halftone panels or a photographic horizon. */
function picture(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, kind: number, inks: string[], rnd: () => number): void {
  const ink = (): string => inks[Math.floor(rnd() * inks.length)]!;
  g.save();
  g.beginPath();
  g.rect(x, y, w, h);
  g.clip();
  if (kind === 0 || kind === 5) {
    const sky = g.createLinearGradient(0, y, 0, y + h);
    sky.addColorStop(0, kind ? "#7f98a6" : ink());
    sky.addColorStop(0.65, kind ? "#ecd9bd" : "#f3e7cf");
    g.fillStyle = sky;
    g.fillRect(x, y, w, h);
    g.fillStyle = kind ? "#fff3d6" : "#d8492f";
    g.beginPath(); g.arc(x + w * (0.3 + rnd() * 0.4), y + h * 0.38, w * (kind ? 0.07 : 0.2), 0, 7); g.fill();
    for (let r = 0; r < 4; r++) {
      const base = y + h * (0.52 + r * 0.12), phase = rnd() * 6;
      g.fillStyle = `rgba(${70 - r * 14},${92 - r * 17},${98 - r * 18},${0.45 + r * 0.17})`;
      g.beginPath();
      g.moveTo(x, y + h);
      for (let i = 0; i <= 24; i++) g.lineTo(x + (w * i) / 24, base + Math.sin(i * 0.42 + phase) * h * 0.05 + Math.sin(i * 1.13 + phase) * h * 0.018);
      g.lineTo(x + w, y + h);
      g.fill();
    }
  } else if (kind === 1) {
    g.fillStyle = ink(); g.fillRect(x, y, w, h);
    const s = w / 4;
    for (let j = 0; j * s < h; j++) for (let i = 0; i < 4; i++) {
      g.fillStyle = ink();
      const cx = x + (i + (rnd() < 0.5 ? 0 : 1)) * s, cy = y + (j + (rnd() < 0.5 ? 0 : 1)) * s;
      g.save(); g.beginPath(); g.rect(x + i * s, y + j * s, s, s); g.clip();
      g.beginPath(); g.arc(cx, cy, s, 0, 7); g.fill(); g.restore();
    }
  } else if (kind === 2) {
    g.fillStyle = "#efe9da"; g.fillRect(x, y, w, h);
    for (let i = 0; i < 6; i++) {
      const bx = x + w * (0.2 + rnd() * 0.6), lean = (rnd() - 0.5) * w * 0.4, top = y + h * (0.12 + rnd() * 0.3);
      g.strokeStyle = g.fillStyle = ["#40583f", "#6d8259", "#2f4540"][i % 3]!;
      g.lineWidth = 1.6;
      g.beginPath(); g.moveTo(bx, y + h); g.quadraticCurveTo(bx, y + h * 0.6, bx + lean, top); g.stroke();
      for (let k = 1; k < 9; k++) {
        const t = k / 9, lx = bx + lean * t * t, ly = y + h + (top - y - h) * t;
        g.beginPath(); g.ellipse(lx + (k % 2 ? 9 : -9), ly, 11, 3.6, k % 2 ? -0.6 : 0.6, 0, 7); g.fill();
      }
      if (i % 2) { g.fillStyle = "#c8543a"; g.beginPath(); g.arc(bx + lean, top, 9, 0, 7); g.fill(); }
    }
  } else if (kind === 3) {
    g.fillStyle = ink(); g.fillRect(x, y, w, h);
    for (let i = 0; i < 3; i++) {
      g.fillStyle = ink(); g.globalAlpha = 0.86;
      g.fillRect(x + w * 0.1, y + h * (0.08 + i * 0.3), w * 0.8, h * (0.14 + rnd() * 0.14));
    }
  } else {
    g.fillStyle = ink(); g.fillRect(x, y, w, h);
    g.fillStyle = ink();
    g.beginPath(); g.moveTo(x, y + h * 0.7); g.lineTo(x + w, y + h * 0.25); g.lineTo(x + w, y + h); g.lineTo(x, y + h); g.fill();
    g.fillStyle = "rgba(20,18,30,.5)";
    for (let j = 0; j < 22; j++) for (let i = 0; i < 18; i++) {
      g.beginPath(); g.arc(x + (i + (j % 2) / 2) * w / 17, y + (j * h) / 21, Math.max(0.3, 5.5 * (1 - j / 16)), 0, 7); g.fill();
    }
    g.fillStyle = "#fffdf4";
    g.beginPath();
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2, r = w * (i % 2 ? 0.19 : 0.32);
      g.lineTo(x + w * 0.5 + Math.cos(a) * r, y + h * 0.52 + Math.sin(a) * r);
    }
    g.fill();
  }
  g.restore();
}

function drawArt(zone: Zone, low: boolean, rnd: () => number): Art {
  const inks = INKS[zone], spine: V3[] = [], cover: V3[] = [];
  const res = low ? 0.5 : 1;
  const [el, g] = canvas(ATLAS * res, ATLAS * res);
  g.scale(res, res);
  const ink = (): string => inks[Math.floor(rnd() * inks.length)]!;
  for (let i = 0; i < SPINES; i++) {
    const bg = ink();
    spine.push(linear(bg));
    drawSpine(g, (i % 64) * 32, (i >> 6) * 256, 32, 256, bg, ink(), rnd);
  }
  for (let i = 0; i < GROUPS; i++) {
    const x0 = (i % 8) * 256, y0 = 512 + (i >> 3) * 256;
    g.fillStyle = "#1c140e";
    g.fillRect(x0, y0, 256, 256);
    let x = x0, run = 0, w = 0, h = 0, bg = "", band = "";
    while (x < x0 + 256) {
      if (run-- <= 0) { run = Math.floor(rnd() * 4); w = 13 + rnd() * 19; h = 175 + rnd() * 66; bg = ink(); band = ink(); }
      const fit = Math.min(w, x0 + 256 - x);
      drawSpine(g, x, y0 + 256 - h, fit, h, bg, band, rnd);
      x += fit;
    }
  }
  for (let i = 0; i < COVERS; i++) {
    const x = (i % 8) * 256, y = 1024 + Math.floor(i / 8) * 341, bg = ink();
    cover.push(linear(bg));
    g.fillStyle = bg;
    g.fillRect(x, y, 256, 341);
    const kinds = zone === "annex" ? [4, 0, 4, 1, 2, 5] : zone === "bookB1" ? [5, 3, 2, 0, 5, 1] : [1, 3, 5, 2, 3, 0];
    const bleed = i % 3 === 0;
    picture(g, x + (bleed ? 0 : 30), y + (bleed ? 0 : 74), bleed ? 256 : 196, bleed ? 341 : 200, kinds[(i + Math.floor(i / 8)) % 6]!, inks, rnd);
    g.strokeStyle = bleed ? "#fffaf0" : dark(bg) ? "#e7d5a8" : "#2a2522";
    const s = 25 + rnd() * 9, count = 3 + Math.floor(rnd() * 3);
    if (bleed) for (let k = 0; k < count; k++) mark(g, x + 206, y + 24 + k * s * 1.15, s, rnd);
    else for (let k = 0; k < count; k++) mark(g, x + 32 + k * s * 1.15, y + 26, s, rnd);
    for (let k = 0; k < 5; k++) mark(g, x + 32 + k * 14, y + 300, 11, rnd);
    if (zone === "annex" && i % 2) {
      g.fillStyle = i % 4 === 1 ? "#f7e04b" : "#fbf8ef";
      g.fillRect(x, y + 262, 256, 79);
      g.strokeStyle = "#a32a20";
      for (let k = 0; k < 8; k++) mark(g, x + 22 + k * 26, y + 280, 21, rnd);
    }
    const hinge = g.createLinearGradient(x, 0, x + 256, 0);
    hinge.addColorStop(0, "rgba(0,0,0,.3)");
    hinge.addColorStop(0.03, "rgba(255,255,255,.2)");
    hinge.addColorStop(0.06, "rgba(0,0,0,.16)");
    hinge.addColorStop(0.1, "rgba(0,0,0,0)");
    hinge.addColorStop(0.55, "rgba(255,255,255,.1)");
    hinge.addColorStop(1, "rgba(0,0,0,.08)");
    g.fillStyle = hinge;
    g.fillRect(x, y, 256, 341);
  }
  const [plateEl, q] = canvas(1024, 1024);
  for (let i = 0; i < 12; i++) {
    const x = (i % 4) * 256, y = Math.floor(i / 4) * 341;
    q.fillStyle = "#f3ecdc";
    q.fillRect(x, y, 256, 342);
    if (i < 4) {
      q.strokeStyle = "#3a3430";
      for (let c = 0; c < 13; c++) for (let r = 0; r < 22 - (rnd() < 0.2 ? 8 : 0); r++) mark(q, x + 216 - c * 15, y + 34 + r * 12, 8, rnd);
    } else if (i < 8) {
      picture(q, x + 22, y + 26, 212, 212, [5, 2, 0, 1][i - 4]!, inks, rnd);
      q.strokeStyle = "#5a524a";
      for (let c = 0; c < 4; c++) for (let r = 0; r < 14; r++) mark(q, x + 24 + r * 12, y + 256 + c * 15, 7, rnd);
    } else picture(q, x + 26, y + 30, 204, 281, [0, 3, 2, 1][i - 8]!, inks, rnd);
  }
  return { atlas: texture(el), plate: texture(plateEl), spine, cover };
}

/** Oak: wandering grain that meets itself at every edge, with open pores. */
function oakMap(rnd: () => number): THREE.CanvasTexture {
  const [el, g] = canvas(512, 1024);
  g.fillStyle = "#c9a67c";
  g.fillRect(0, 0, 512, 1024);
  for (let i = 0; i < 300; i++) {
    const x = rnd() * 512, sway = 3 + rnd() * 12, phase = rnd() * 7, k = rnd() < 0.6 ? 1 : 2;
    g.strokeStyle = rnd() < 0.55 ? `rgba(104,66,34,${0.06 + rnd() * 0.17})` : `rgba(240,212,168,${0.05 + rnd() * 0.15})`;
    g.lineWidth = 0.6 + rnd() * rnd() * 7;
    for (const wrap of [-512, 0, 512]) {
      g.beginPath();
      for (let j = 0; j <= 32; j++) g.lineTo(x + wrap + Math.sin((j / 32) * Math.PI * 2 * k + phase) * sway, j * 32);
      g.stroke();
    }
  }
  g.fillStyle = "rgba(70,42,20,.34)";
  for (let i = 0; i < 1500; i++) g.fillRect(rnd() * 512, rnd() * 1024, 1, 5 + rnd() * 20);
  return texture(el, true);
}

function plasterMap(rnd: () => number): THREE.CanvasTexture {
  const [el, g] = canvas(256, 256);
  g.fillStyle = "#f6f2ea";
  g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 900; i++) {
    const x = rnd() * 256, y = rnd() * 256, a = rnd() * 3, l = 6 + rnd() * 22;
    g.strokeStyle = rnd() < 0.5 ? "rgba(120,104,84,.055)" : "rgba(255,255,255,.13)";
    g.lineWidth = 1 + rnd() * 4;
    for (const dx of [-256, 0, 256]) for (const dy of [-256, 0, 256]) {
      g.beginPath(); g.moveTo(x + dx, y + dy); g.lineTo(x + dx + Math.cos(a) * l, y + dy + Math.sin(a) * l); g.stroke();
    }
  }
  return texture(el, true);
}

/** Terrazzo (annex), smoked oak boards running down the aisle (bookB1) or honed limestone (book1); one tile is 2.4 m. */
function floorMap(zone: Zone, low: boolean, rnd: () => number): THREE.CanvasTexture {
  const res = low ? 0.5 : 1;
  const [el, g] = canvas(1024 * res, 1024 * res);
  g.scale(res, res);
  if (zone === "bookB1") {
    for (let i = 0; i < 16; i++) {
      const x = i * 64, joint = rnd() * 1024;
      for (const [from, length] of [[joint, 1024], [joint - 1024, 1024]] as const) {
        g.fillStyle = "#6a4c37";
        g.fillRect(x, from, 64, length);
      }
      g.fillStyle = `rgba(${rnd() < 0.5 ? "30,16,8" : "176,130,92"},${0.05 + rnd() * 0.2})`;
      g.fillRect(x, 0, 64, 1024);
      for (let k = 0; k < 26; k++) {
        const gx = x + 2 + rnd() * 60, phase = rnd() * 7;
        g.strokeStyle = rnd() < 0.6 ? "rgba(34,18,9,.2)" : "rgba(190,146,106,.13)";
        g.lineWidth = 0.6 + rnd() * 2;
        g.beginPath();
        for (let j = 0; j <= 16; j++) g.lineTo(Math.min(x + 63, Math.max(x + 1, gx + Math.sin((j / 16) * Math.PI * 2 + phase) * 3)), j * 64);
        g.stroke();
      }
      g.fillStyle = "rgba(14,8,4,.75)";
      g.fillRect(x, 0, 1.6, 1024);
      g.fillRect(x, joint, 64, 1.8);
    }
  } else {
    const stone = zone === "book1", span = stone ? 512 : 256;
    g.fillStyle = stone ? "#ddd5c6" : "#dcd4c5";
    g.fillRect(0, 0, 1024, 1024);
    for (let y = 0; y < 1024; y += span) for (let x = 0; x < 1024; x += span) {
      g.fillStyle = `rgba(${rnd() < 0.5 ? "120,100,76" : "255,250,238"},${rnd() * 0.09})`;
      g.fillRect(x, y, span, span);
      if (stone) for (let k = 0; k < 16; k++) {
        g.save(); g.beginPath(); g.rect(x, y, span, span); g.clip();
        g.strokeStyle = rnd() < 0.5 ? "rgba(150,130,104,.13)" : "rgba(255,252,244,.22)";
        g.lineWidth = 1 + rnd() * 9;
        const vy = y + rnd() * span;
        g.beginPath(); g.moveTo(x, vy); g.bezierCurveTo(x + span * 0.3, vy + 22 - rnd() * 44, x + span * 0.7, vy + 22 - rnd() * 44, x + span, vy + 10); g.stroke();
        g.restore();
      }
    }
    if (!stone) for (let i = 0; i < 5200; i++) {
      g.fillStyle = ["#a8977d", "#c2b299", "#f5efe2", "#8d7f6d", "#c79c76"][i % 5]!;
      g.globalAlpha = 0.6;
      g.beginPath(); g.ellipse(rnd() * 1024, rnd() * 1024, 0.8 + rnd() * 3.6, 0.7 + rnd() * 2, rnd() * 3, 0, 7); g.fill();
    }
    g.globalAlpha = 1;
    g.fillStyle = "rgba(96,82,64,.55)";
    for (let i = 0; i < 1024; i += span) { g.fillRect(i, 0, 1.8, 1024); g.fillRect(0, i, 1024, 1.8); }
  }
  return texture(el, true);
}

function softMap(): THREE.CanvasTexture {
  const [el, g] = canvas(64, 64), image = g.createImageData(64, 64);
  for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) {
    const edge = (v: number): number => smooth(Math.min(v, 63 - v) / 20);
    image.data.set([255, 255, 255, 255 * edge(x) * edge(y)], (y * 64 + x) * 4);
  }
  g.putImageData(image, 0, 0);
  return texture(el);
}

// ---------------------------------------------------------------- books

/** A closed book standing up, cover to +z, leaning back by `lean`. */
function facing(k: Kit, art: Art, id: number, x: number, y: number, z: number, w: number, h: number, t: number, lean = 0.13, yaw = 0): void {
  k.at(x, y, z, yaw, () => {
    const a = w / 2, tint = scale(art.cover[id]!, 0.9);
    k.quad("print", [-a, 0, t], [a, 0, t], [a, h, t], [-a, h, t], Z, WHITE, [0.86, 0.86, 1.06, 1.06], coverUV(id));
    k.quad("plain", [-a, 0, 0], [-a, 0, t], [-a, h, t], [-a, h, 0], [-1, 0, 0], tint, [0.5, 0.8, 0.9, 0.6]);
    k.quad("plain", [a, 0, t], [a, 0, 0], [a, h, 0], [a, h, t], X, PAPER, [0.8, 0.5, 0.6, 0.9]);
    k.quad("plain", [-a, h, t], [a, h, t], [a, h, 0], [-a, h, 0], Y, PAPER, [1, 1, 0.75, 0.75]);
  }, -lean);
}

/** n copies lying flat, cover up, its foot towards +z. Returns the height of the pile. */
function pile(k: Kit, art: Art, id: number, x: number, y: number, z: number, n: number, w: number, d: number, t: number, yaw = 0): number {
  k.shadow(x, y, z, w + 0.11, d + 0.11, 0.62);
  const tint = art.cover[id]!;
  for (let i = 0; i < n; i++) {
    k.at(x + (k.rnd() - 0.5) * 0.007, y + i * t, z + (k.rnd() - 0.5) * 0.007, yaw + (k.rnd() - 0.5) * 0.035, () => {
      const a = w / 2, b = d / 2, ao: V4 = [0.5, 0.5, 1, 1];
      k.quad("plain", [-a, 0, b], [a, 0, b], [a, t, b], [-a, t, b], Z, PAPER, ao);
      k.quad("plain", [a, 0, b], [a, 0, -b], [a, t, -b], [a, t, b], X, PAPER, ao);
      k.quad("plain", [-a, 0, -b], [-a, 0, b], [-a, t, b], [-a, t, -b], [-1, 0, 0], tint, ao);
      k.quad("plain", [a, 0, -b], [-a, 0, -b], [-a, t, -b], [a, t, -b], [0, 0, -1], PAPER, ao);
      if (i === n - 1) k.quad("print", [-a, t, b], [a, t, b], [a, t, -b], [-a, t, -b], Y, WHITE, FULL, coverUV(id));
    });
  }
  return n * t;
}

/** An open volume lying on y with leaves arching from the gutter; w is one page. */
function openBook(k: Kit, x: number, y: number, z: number, w: number, h: number, left: number, right: number, yaw = 0, lean = 0): void {
  k.at(x, y, z, yaw, () => {
    const seg = 7, b = h / 2, swell = w * 0.13;
    const rise = (t: number): number => 0.012 + swell * Math.sin(Math.PI * (0.06 + 0.8 * Math.sqrt(t))) * (1 - 0.35 * t);
    k.shadow(0, 0, 0, w * 2 + 0.16, h + 0.15, 0.6);
    k.box("plain", 0, 0.002, 0, w * 2 + 0.014, 0.006, h + 0.012, [0.16, 0.1, 0.07]);
    for (const side of [-1, 1]) {
      const [u0, v0, u1, , , v1] = plateUV(side < 0 ? left : right) as [number, number, number, number, number, number];
      for (let i = 0; i < seg; i++) {
        const t0 = i / seg, t1 = (i + 1) / seg, x0 = side * w * t0, x1 = side * w * t1, y0 = rise(t0), y1 = rise(t1);
        const u = (t: number): number => (side > 0 ? u0 + (u1 - u0) * t : u1 - (u1 - u0) * t);
        const s0 = 0.6 + 0.4 * smooth(t0 * 4), s1 = 0.6 + 0.4 * smooth(t1 * 4);
        k.quad("plate", [x0, y0, b], [x1, y1, b], [x1, y1, -b], [x0, y0, -b], [-(y1 - y0) / (x1 - x0), 1, 0], WHITE, [s0, s1, s1, s0],
          [u(t0), v0, u(t1), v0, u(t1), v1, u(t0), v1]);
        k.quad("plain", [x0, 0.008, b], [x1, 0.008, b], [x1, y1, b], [x0, y0, b], Z, PAPER, [0.55, 0.55, 0.9, 0.9]);
      }
      k.quad("plain", [side * w, 0.008, b], [side * w, 0.008, -b], [side * w, rise(1), -b], [side * w, rise(1), b], [side, 0, 0], PAPER, [0.6, 0.6, 0.95, 0.95]);
    }
  }, lean);
}

/** One shelf of spines: runs of a series share size and design, with a gap or a cover turned out now and then. */
function spines(k: Kit, art: Art, x0: number, x1: number, y: number, room: number, front: number): void {
  if (k.tris > k.richLimit) {
    for (let x = x0; x1 - x > 0.02;) {
      const w = Math.min(0.26, x1 - x), z = front - 0.012;
      k.quad("print", [x, y, z], [x + w, y, z], [x + w, y + room, z], [x, y + room, z], Z, WHITE, [0.7, 0.7, 1, 1], groupUV(k.pick(GROUPS), w / 0.26));
      x += w;
    }
    return;
  }
  const end = x1 - (k.rnd() < 0.3 ? 0.04 + k.rnd() * 0.14 : 0), back = front - 0.14;
  let x = x0, prev = 0, was: V3 = WHITE, run = 0, id = 0, t = 0, h = 0, inset = 0;
  const side = (at: number, from: number, to: number, n: number, tint: V3): void =>
    k.quad("plain", [at, y + from, front - 0.006], [at, y + from, back], [at, y + to, back], [at, y + to, front - 0.006], [n, 0, 0], tint, [0.62, 0.2, 0.25, 0.75]);
  while (x < end - 0.012) {
    if (run <= 0) {
      if (k.rnd() < 0.045 && end - x > 0.3) {
        const w = Math.min(0.19, room * 0.7);
        if (prev) side(x, 0, prev, 1, was);
        facing(k, art, k.pick(COVERS), x + w / 2 + 0.008, y, front - 0.07, w, w * 1.36, 0.02);
        x += w + 0.018;
        prev = 0;
        continue;
      }
      run = 1 + Math.floor(k.rnd() ** 2 * 8);
      id = k.pick(SPINES);
      t = 0.013 + k.rnd() ** 2 * 0.029;
      h = room * (0.64 + 0.32 * k.rnd());
      inset = k.rnd() * 0.016;
    }
    if (x + t > end) break;
    const z = front - inset, tint = art.spine[id]!;
    k.quad("print", [x, y, z], [x + t, y, z], [x + t, y + h, z], [x, y + h, z], Z, WHITE, [0.66, 0.66, 1.04, 1.04], spineUV(id));
    if (y + h < 1.72) k.quad("plain", [x, y + h, z], [x + t, y + h, z], [x + t, y + h, back], [x, y + h, back], Y, PAPER, [0.85, 0.85, 0.28, 0.28]);
    if (h > prev + 0.004) side(x, prev, h, -1, tint);
    else if (prev > h + 0.004) side(x, h, prev, 1, was);
    x += t;
    prev = h;
    was = tint;
    run--;
  }
  if (prev) side(x, 0, prev, 1, was);
  const slim = 0.016, tall = room * 0.72, roll = 0.2;
  if (x1 - x > tall * roll + slim + 0.01 && prev) {
    const lean = k.pick(SPINES);
    k.at(x + tall * Math.sin(roll) + 0.002, y, front - 0.008, 0, () => {
      k.quad("print", [0, 0, 0], [slim, 0, 0], [slim, tall, 0], [0, tall, 0], Z, WHITE, [0.6, 0.6, 1, 1], spineUV(lean));
      k.quad("plain", [slim, 0, 0], [slim, 0, -0.14], [slim, tall, -0.14], [slim, tall, 0], X, art.spine[lean]!, [0.6, 0.2, 0.3, 0.85]);
      k.quad("plain", [0, tall, 0], [slim, tall, 0], [slim, tall, -0.14], [0, tall, -0.14], Y, PAPER, [0.85, 0.85, 0.28, 0.28]);
    }, 0, roll);
  }
}

/** n bookcases side by side, backs on the local z = 0 plane, facing +z. Levels in `out` show covers instead of spines. */
function cases(k: Kit, art: Art, look: Look, x: number, z: number, yaw: number, n: number, w: number, out: readonly number[] = []): void {
  k.at(x, 0, z, yaw, () => {
    const { wood, steel, led, levels, height: h, depth: d } = look, half = (n * w) / 2, foot = 0.14, pitch = (h - foot - 0.026) / levels;
    k.shadow(0, 0, d * 0.62, n * w + 0.35, d + 0.75, 0.62);
    k.box("plain", 0, 0, d / 2 - 0.03, n * w, foot, d - 0.06, BLACK);
    for (let i = 0; i <= n; i++) k.box("plain", -half + i * w, 0, d / 2, 0.024, h + 0.02, d + 0.012, steel, k.tris < k.richLimit ? 0.003 : 0);
    k.box("wood", 0, h, d / 2, n * w + 0.03, 0.045, d + 0.03, wood, 0.004);
    for (let i = 0; i < n; i++) {
      const x0 = -half + i * w + 0.013, x1 = x0 + w - 0.026, cx = (x0 + x1) / 2;
      k.quad("wood", [x0, foot, 0.012], [x1, foot, 0.012], [x1, h, 0.012], [x0, h, 0.012], Z, scale(wood, 0.8), [0.4, 0.4, 0.45, 0.45],
        [i * 0.37, 0, i * 0.37 + 1.5, 0, i * 0.37 + 1.5, 1, i * 0.37, 1]);
      for (let j = 0; j < levels; j++) {
        const y = foot + j * pitch, top = y + 0.024, room = pitch - 0.052;
        k.box("wood", cx, y, d / 2, w - 0.026, 0.024, d - 0.012, wood, k.tris < k.richLimit ? 0.0025 : 0);
        k.quad("shade", [x0, top + 0.001, d - 0.05], [x1, top + 0.001, d - 0.05], [x1, top + 0.001, 0.014], [x0, top + 0.001, 0.014], Y, BLACK, [0.1, 0.1, 0.75, 0.75],
          [0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5]);
        // Light line let into the front of the board above.
        const ly = y + pitch - 0.004;
        k.quad("plain", [x0, ly, d - 0.022], [x1, ly, d - 0.022], [x1, ly, d - 0.034], [x0, ly, d - 0.034], [0, -1, 0], led, FULL, NO_UV, false);
        if (out.includes(j)) {
          const count = Math.floor((w - 0.05) / 0.215), step = (x1 - x0) / count, bh = Math.min(0.265, room * 0.94);
          for (let c = 0; c < count; c++) {
            const bx = x0 + (c + 0.5) * step;
            facing(k, art, k.pick(COVERS), bx, top, d - 0.085, bh * 0.74, bh, 0.022, 0.16);
          }
          k.box("plain", cx, top, d - 0.018, w - 0.03, 0.014, 0.004, scale(BRASS, 0.8));
        } else spines(k, art, x0, x1, top, room, d - 0.035);
      }
    }
  });
}

/** Panelled end of a double-sided run, with covers on brass ledges. */
function endPanel(k: Kit, art: Art, look: Look, x: number, z: number, yaw: number, w: number): void {
  k.at(x, 0, z, yaw, () => {
    k.shadow(0, 0, 0.1, w + 0.4, 0.75, 0.55);
    k.box("wood", 0, 0, 0.015, w, look.height + 0.045, 0.03, look.wood, 0.005, [0.75, 0.75, 1, 1]);
    for (let j = 0; j < 4; j++) {
      const y = 0.66 + j * 0.37;
      k.box("plain", 0, y - 0.012, 0.06, w - 0.1, 0.012, 0.07, BRASS, 0.002);
      for (const s of [-1, 1]) facing(k, art, k.pick(COVERS), s * w * 0.225, y, 0.066, 0.2, 0.275, 0.018, 0.1);
    }
  });
}

/** Rows of piles across a table top centred on the local origin. */
function spread(k: Kit, art: Art, y: number, w: number, d: number, cols: number, rows: number, tallest: number): void {
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const x = ((i + 0.5) / cols - 0.5) * w, z = ((j + 0.5) / rows - 0.5) * d, id = k.pick(COVERS);
    const top = pile(k, art, id, x, y, z, 2 + k.pick(tallest), 0.182, 0.248, 0.017 + k.rnd() * 0.008, (k.rnd() - 0.5) * 0.05);
    if (k.rnd() < 0.18) facing(k, art, id, x, y + top, z - 0.04, 0.182, 0.248, 0.02, 0.25);
  }
}

function table(k: Kit, wood: V3, x: number, z: number, w: number, d: number, h: number): void {
  k.shadow(x, 0, z, w + 0.5, d + 0.5, 0.72);
  k.box("wood", x, h - 0.045, z, w, 0.045, d, wood, 0.006);
  k.box("plain", x, h - 0.075, z, w - 0.12, 0.03, d - 0.12, STEEL);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.box("plain", x + sx * (w / 2 - 0.09), 0, z + sz * (d / 2 - 0.09), 0.036, h - 0.075, 0.036, STEEL, 0.004);
  k.box("wood", x, 0.17, z, w - 0.2, 0.028, d - 0.2, scale(wood, 0.7), 0.003);
}

// ---------------------------------------------------------------- room and fittings

function wall(k: Kit, x0: number, z0: number, x1: number, z1: number, h: number, n: [number, number], tint: V3, skirt: V3): void {
  const length = Math.hypot(x1 - x0, z1 - z0);
  k.sheet("wall", [x0, 0, z0], [x1 - x0, 0, z1 - z0], [0, h, 0], [n[0], 0, n[1]], Math.ceil(length / 0.6), 7, tint, 1.2, (_s, t) => 0.68 + 0.32 * smooth(Math.min(t, 1 - t) * 5));
  k.at((x0 + x1) / 2, 0, (z0 + z1) / 2, Math.atan2(n[0], n[1]), () => {
    k.box("plain", 0, 0, 0.009, length, 0.1, 0.018, skirt, 0.003);
    k.box("plain", 0, h - 0.03, 0.006, length, 0.03, 0.012, BLACK);
  });
}

function shell(k: Kit, x0: number, x1: number, z0: number, z1: number, h: number, ceiling: V3): void {
  const w = x1 - x0, d = z1 - z0, nu = Math.ceil(w / 0.5), nv = Math.ceil(d / 0.5);
  k.sheet("floor", [x0, 0, z1], [w, 0, 0], [0, 0, -d], Y, nu, nv, WHITE, 2.4, () => 1);
  k.sheet("wall", [x0, h, z1], [w, 0, 0], [0, 0, -d], [0, -1, 0], nu, nv, ceiling, 1.2, () => 1);
}

/** Slim suspended light line along z. */
function strip(k: Kit, x: number, y: number, z0: number, z1: number, drop: number): void {
  const mid = (z0 + z1) / 2, length = z1 - z0;
  k.box("plain", x, y + 0.004, mid, 0.042, 0.05, length, STEEL, 0.003);
  k.box("plain", x, y, mid, 0.034, 0.006, length - 0.01, LAMP, 0, FULL, false);
  if (drop > 0) for (const z of [z0 + 0.3, mid, z1 - 0.3]) k.box("plain", x, y + 0.054, z, 0.004, drop, 0.004, STEEL);
}

/** Small cylindrical spot hanging from y, its mouth aimed at `to`. */
function spot(k: Kit, x: number, y: number, z: number, to: V3): void {
  k.box("plain", x, y - 0.07, z, 0.012, 0.07, 0.012, STEEL);
  const dx = to[0] - x, dy = to[1] - y, dz = to[2] - z, yaw = Math.atan2(dx, dz), pitch = -Math.atan2(Math.hypot(dx, dz), -dy);
  k.at(x, y - 0.09, z, yaw, () => {
    k.lathe("plain", 0, 0, 0, [[0.036, -0.12], [0.038, 0.02], [0.03, 0.03], [0, 0.03]], 12, STEEL);
    k.lathe("plain", 0, 0, 0, [[0, -0.108], [0.034, -0.112]], 12, scale(LAMP, 1.1), false);
  }, pitch);
}

const VASE: ReadonlyArray<[number, number]> = [[0.07, 0], [0.13, 0.1], [0.135, 0.17], [0.08, 0.27], [0.035, 0.32], [0.042, 0.36], [0.028, 0.355], [0.026, 0.28]];

/** Bare branch with small leaves in a thrown vase. */
function branch(k: Kit, x: number, y: number, z: number, size: number, glaze: V3): void {
  k.shadow(x, y, z, size * 0.5, size * 0.5, 0.6);
  k.lathe("plain", x, y, z, VASE.map(([r, h]): [number, number] => [r * size, h * size]), 24, glaze);
  const grow = (length: number, depth: number): void => {
    k.box("plain", 0, 0, 0, 0.004 + depth * 0.0035, length, 0.004 + depth * 0.0035, [0.13, 0.085, 0.055]);
    for (let i = 0; i < 5; i++) k.at(0, length * (0.3 + i * 0.16), 0, i * 2.4 + depth, () => {
      const s = 0.034 * size, tint: V3 = i % 2 ? [0.2, 0.28, 0.1] : [0.29, 0.34, 0.13];
      for (const n of [Z, [0, 0, -1] as V3]) k.quad("plain", [0, 0, 0], [s * 0.6, s, 0.004], [0, s * 2.4, 0], [-s * 0.6, s, 0.004], n, tint, [0.7, 1, 1.1, 1]);
    }, 0.8);
    if (depth > 0) for (const turn of [0.5, -0.62]) k.at(0, length * (turn > 0 ? 0.92 : 0.6), 0, depth * 1.3 + turn, () => grow(length * 0.68, depth - 1), turn * 0.35, turn);
  };
  k.at(x, y + 0.3 * size, z, 0.4, () => grow(0.36 * size, 3), 0, -0.12);
}

/** Framed original print on a wall, facing local +z. */
function framed(k: Kit, x: number, y: number, z: number, w: number, h: number, id: number, frame: V3): void {
  const a = w / 2;
  k.quad("shade", [x - a - 0.07, y - 0.12, z + 0.003], [x + a + 0.07, y - 0.12, z + 0.003], [x + a + 0.07, y + h + 0.03, z + 0.003], [x - a - 0.07, y + h + 0.03, z + 0.003], Z, BLACK, [0.5, 0.5, 0.5, 0.5], [0, 0, 1, 0, 1, 1, 0, 1]);
  k.box("wood", x, y, z + 0.02, w, h, 0.032, frame, 0.004);
  const b = a - 0.022, f = z + 0.0375;
  k.quad("plate", [x - b, y + 0.022, f], [x + b, y + 0.022, f], [x + b, y + h - 0.022, f], [x - b, y + h - 0.022, f], Z, WHITE, FULL, plateUV(id));
}

const CUP: ReadonlyArray<[number, number]> = [[0.022, 0], [0.037, 0.022], [0.042, 0.062], [0.039, 0.062], [0.034, 0.05], [0, 0.05]];
const SAUCER: ReadonlyArray<[number, number]> = [[0.035, 0], [0.072, 0.012], [0.07, 0.015], [0.036, 0.005], [0, 0.005]];

function coffee(k: Kit, x: number, y: number, z: number): void {
  k.shadow(x, y, z, 0.21, 0.21, 0.5);
  k.lathe("plain", x, y + 0.003, z, SAUCER, 20, IVORY);
  k.lathe("plain", x, y + 0.009, z, CUP, 20, IVORY);
  k.lathe("plain", x, y + 0.062, z, [[0.037, 0], [0, 0.001]], 20, [0.16, 0.07, 0.03]);
}

function croissant(k: Kit, x: number, y: number, z: number, yaw: number): void {
  k.at(x, y, z, yaw, () => {
    for (let i = -3; i <= 3; i++) {
      const a = i * 0.36, r = 0.031 - Math.abs(i) * 0.0055;
      k.at(Math.sin(a) * 0.06, r * 0.86, 0.05 - Math.cos(a) * 0.06, -a, () =>
        k.lathe("plain", 0, 0, 0, [[r * 0.72, -0.014], [r, -0.006], [r * 0.98, 0.006], [r * 0.7, 0.015]], 10, i % 2 ? [0.6, 0.29, 0.09] : [0.72, 0.4, 0.14]), 0, Math.PI / 2);
    }
  });
}

function chair(k: Kit, wood: V3, x: number, z: number, yaw: number): void {
  k.shadow(x, 0, z, 0.72, 0.72, 0.55);
  k.at(x, 0, z, yaw, () => {
    for (const sx of [-1, 1]) {
      k.box("wood", sx * 0.185, 0, 0.17, 0.028, 0.43, 0.028, wood, 0.004, [0.7, 0.7, 1, 1]);
      k.box("wood", sx * 0.185, 0, -0.18, 0.028, 0.74, 0.028, wood, 0.004, [0.7, 0.7, 1, 1]);
      k.box("wood", sx * 0.185, 0.36, -0.005, 0.02, 0.04, 0.33, wood);
    }
    k.box("wood", 0, 0.425, 0, 0.43, 0.022, 0.42, wood, 0.005);
    k.box("plain", 0, 0.447, 0.005, 0.39, 0.032, 0.38, [0.31, 0.27, 0.21], 0.012);
    for (let i = -2; i <= 2; i++) k.at(i * 0.082, 0.66, -0.205 + i * i * 0.006, -i * 0.13, () => k.box("wood", 0, 0, 0, 0.09, 0.12, 0.018, wood, 0.003));
  });
}

function pendant(k: Kit, x: number, y: number, z: number, h: number, tint: V3): void {
  k.box("plain", x, y + 0.2, z, 0.005, h - y - 0.2, 0.005, STEEL);
  k.lathe("plain", x, y, z, [[0.15, 0], [0.145, 0.035], [0.095, 0.12], [0.03, 0.17], [0.018, 0.21], [0, 0.21]], 28, tint);
  k.lathe("plain", x, y, z, [[0.09, 0.115], [0.142, 0.034], [0.15, 0]], 28, [1.05, 0.9, 0.66], false);
  k.lathe("plain", x, y + 0.05, z, [[0, -0.035], [0.028, -0.02], [0.034, 0.005], [0.02, 0.04]], 14, scale(LAMP, 1.2), false);
}

// ---------------------------------------------------------------- the three rooms

function cafe(k: Kit, art: Art, oak: V3): void {
  k.at(5, 0, -3, 0, () => {
    const stone: V3 = [0.62, 0.57, 0.49];
    k.shadow(0, 0, 0.1, 4.1, 1.3, 0.72);
    k.box("plain", 0, 0, 0, 3.5, 0.1, 0.6, BLACK);
    k.box("wood", 0, 0.1, 0, 3.56, 0.8, 0.64, scale(oak, 0.62));
    for (let i = 0; i < 71; i++) k.box("wood", -1.75 + i * 0.05, 0.1, 0.33, 0.032, 0.8, 0.026, oak, 0, [0.68, 0.68, 1.05, 1.05]);
    k.box("plain", 0, 0.9, 0.01, 3.7, 0.045, 0.78, stone, 0.006);
    // Pastry case: glass on a stone base, two lit shelves.
    k.shadow(-0.85, 0.945, 0, 1.75, 0.72, 0.5);
    k.box("plain", -0.85, 0.945, 0, 1.6, 0.03, 0.56, STEEL, 0.004);
    k.box("plain", -0.85, 1.375, -0.02, 1.6, 0.022, 0.52, STEEL, 0.004);
    k.box("plain", -0.85, 1.365, 0.18, 1.5, 0.008, 0.02, LAMP, 0, FULL, false);
    for (const sx of [-1, 1]) k.box("plain", -0.85 + sx * 0.792, 0.975, 0.262, 0.012, 0.4, 0.012, BRASS);
    k.box("glass", -0.85, 1.165, 0, 1.56, 0.008, 0.46, [0.72, 0.85, 0.8], 0, [0.32, 0.32, 0.32, 0.32]);
    k.quad("glass", [-1.64, 0.975, 0.272], [-0.06, 0.975, 0.272], [-0.06, 1.375, 0.272], [-1.64, 1.375, 0.272], Z, [1, 0.98, 0.94], [0.02, 0.05, 0.2, 0.06]);
    k.quad("glass", [-1.65, 0.975, -0.26], [-1.65, 0.975, 0.27], [-1.65, 1.375, 0.27], [-1.65, 1.375, -0.26], [-1, 0, 0], WHITE, [0.05, 0.05, 0.14, 0.14]);
    k.quad("glass", [-0.05, 0.975, 0.27], [-0.05, 0.975, -0.26], [-0.05, 1.375, -0.26], [-0.05, 1.375, 0.27], X, WHITE, [0.05, 0.05, 0.14, 0.14]);
    for (const [y, row] of [[0.978, 0], [1.176, 1]] as const) for (let t = 0; t < 3; t++) {
      const cx = -1.38 + t * 0.53;
      k.box("plain", cx, y, 0, 0.46, 0.01, 0.38, row ? IVORY : [0.13, 0.1, 0.08], 0.003);
      for (let i = 0; i < 6; i++) {
        const x = cx - 0.15 + (i % 3) * 0.15, z = i < 3 ? 0.1 : -0.09, kind = (t + row * 2) % 4;
        k.shadow(x, y + 0.01, z, 0.15, 0.15, 0.4);
        if (kind === 0) croissant(k, x, y + 0.01, z, 0.35);
        else if (kind === 1) {
          k.box("plain", x, y + 0.01, z, 0.055, 0.02, 0.11, [0.66, 0.42, 0.18], 0.003);
          k.box("plain", x, y + 0.03, z, 0.055, 0.022, 0.11, [0.82, 0.74, 0.58], 0.003);
          k.box("plain", x, y + 0.052, z, 0.055, 0.009, 0.11, i % 2 ? [0.13, 0.05, 0.025] : [0.3, 0.37, 0.1], 0.003);
          k.lathe("plain", x, y + 0.061, z + 0.025, [[0.012, 0], [0.015, 0.009], [0.008, 0.02], [0, 0.022]], 10, [0.55, 0.04, 0.03]);
        } else if (kind === 2) k.lathe("plain", x, y + 0.01, z, [[0.042, 0], [0.054, 0.014], [0.05, 0.036], [0.03, 0.053], [0, 0.058]], 16, [0.64, 0.33, 0.11]);
        else k.lathe("plain", x, y + 0.01, z, [[0.03, 0], [0.04, 0.008], [0.034, 0.05], [0.027, 0.054], [0.014, 0.046], [0, 0.044]], 14, [0.27, 0.1, 0.035]);
      }
    }
    // Espresso machine, seen from its guest side, with warming cups on top.
    k.shadow(0.95, 0.945, 0, 1.05, 0.72, 0.6);
    for (const sx of [-1, 1]) k.box("plain", 0.95 + sx * 0.32, 0.945, 0, 0.05, 0.06, 0.4, STEEL);
    k.box("plain", 0.95, 1, 0, 0.8, 0.33, 0.48, [0.5, 0.49, 0.46], 0.03, [0.62, 0.62, 1.1, 1.1]);
    k.box("wood", 0.95, 1.07, 0.243, 0.62, 0.15, 0.012, oak, 0.004);
    k.box("plain", 0.95, 1.33, 0, 0.74, 0.012, 0.42, [0.66, 0.64, 0.6], 0.004);
    for (let i = 0; i < 12; i++) k.lathe("plain", 0.66 + (i % 6) * 0.115, 1.342, i < 6 ? 0.1 : -0.03, CUP, 14, i % 4 ? IVORY : [0.24, 0.34, 0.31]);
    k.lathe("plain", 1.56, 0.945, 0.03, [[0.075, 0], [0.08, 0.2], [0.1, 0.24], [0.115, 0.42], [0.105, 0.43], [0, 0.43]], 20, STEEL);
    pile(k, art, 3, 0.25, 0.945, 0.12, 3, 0.15, 0.2, 0.016, 0.2);
  });
  // Back bar.
  k.at(4.95, 0, -4.6, 0, () => {
    k.box("wood", 0, 0, 0.2, 4.4, 0.86, 0.4, scale(oak, 0.7), 0.004);
    k.box("plain", 0, 0.86, 0.21, 4.44, 0.035, 0.43, [0.5, 0.46, 0.4], 0.005);
    for (let i = 0; i < 74; i++) k.box("wood", -2.19 + i * 0.06, 0.9, 0.012, 0.042, 1.75, 0.022, scale(oak, 0.86));
    for (const y of [1.42, 1.84]) {
      k.box("wood", 0, y, 0.15, 3.8, 0.032, 0.22, oak, 0.004);
      k.box("plain", 0, y - 0.007, 0.235, 3.7, 0.007, 0.012, LAMP, 0, FULL, false);
      for (let i = 0; i < 22; i++) {
        const x = -1.78 + i * 0.17;
        if (i % 7 === 3) k.lathe("plain", x, y + 0.032, 0.15, [[0.045, 0], [0.05, 0.01], [0.05, 0.17], [0.036, 0.19], [0.036, 0.21], [0, 0.21]], 16, i % 2 ? [0.27, 0.15, 0.075] : [0.34, 0.38, 0.31]);
        else k.lathe("plain", x, y + 0.032, 0.15, CUP.map(([r, h]) => [r * 1.12, h * 1.35] as [number, number]), 14, i % 3 ? IVORY : [0.33, 0.29, 0.23]);
      }
    }
  });
  for (const x of [3.9, 5, 6.1]) pendant(k, x, 1.95, -2.85, 2.95, [0.19, 0.25, 0.22]);
  for (const [x, z, turn] of [[3.3, -1.2, 0.4], [6, -0.75, -0.5], [5.9, 1.9, 0.2]] as const) {
    k.shadow(x, 0, z, 0.95, 0.95, 0.5);
    k.lathe("plain", x, 0, z, [[0.24, 0], [0.24, 0.012], [0.03, 0.024], [0.022, 0.05], [0.022, 0.69], [0.12, 0.7]], 24, STEEL);
    k.lathe("wood", x, 0.7, z, [[0.33, 0], [0.35, 0.012], [0.35, 0.026], [0.343, 0.032], [0, 0.032]], 40, oak);
    coffee(k, x + 0.14, 0.732, z + 0.12);
    openBook(k, x - 0.08, 0.732, z - 0.08, 0.12, 0.17, 1, 5, turn);
    k.at(x, 0, z, turn, () => { chair(k, oak, 0, -0.62, 0); chair(k, oak, 0.03, 0.64, Math.PI); });
  }
  // Banquette and prints on the east wall.
  k.at(7.4, 0, 0.3, -Math.PI / 2, () => {
    k.shadow(0, 0, 0.3, 4.6, 0.95, 0.55);
    k.box("wood", 0, 0, 0.24, 4.2, 0.36, 0.46, scale(oak, 0.75), 0.004);
    for (let i = 0; i < 6; i++) {
      k.box("plain", -1.75 + i * 0.7, 0.36, 0.26, 0.69, 0.1, 0.5, [0.23, 0.29, 0.25], 0.025);
      k.box("plain", -1.75 + i * 0.7, 0.47, 0.07, 0.69, 0.42, 0.11, [0.23, 0.29, 0.25], 0.025);
    }
    for (let i = 0; i < 3; i++) framed(k, -1.2 + i * 1.2, 1.25, 0, 0.62, 0.84, 8 + i, oak);
  });
}

function annex(k: Kit, art: Art): { aisle: View; display: View } {
  const oak: V3 = [1.06, 1.02, 0.95], cream: V3 = [0.84, 0.79, 0.7], h = 2.95;
  const look: Look = { wood: oak, steel: [0.42, 0.38, 0.32], led: LAMP, levels: 6, height: 2.2, depth: 0.29 };
  shell(k, -4.6, 7.4, -7.6, 4, h, [0.9, 0.87, 0.8]);
  wall(k, -4.6, -7.6, -4.6, 4, h, [1, 0], cream, oak);
  wall(k, -4.6, 4, 7.4, 4, h, [0, -1], cream, oak);
  wall(k, 7.4, -4.6, 7.4, 4, h, [-1, 0], [0.62, 0.62, 0.53], oak);
  wall(k, 1.95, -4.6, 7.4, -4.6, h, [0, 1], cream, oak);
  wall(k, 1.95, -7.6, 1.95, -4.6, h, [-1, 0], cream, oak);
  wall(k, -4.6, -7.6, 1.95, -7.6, h, [0, 1], cream, oak);
  cases(k, art, look, 1.95, -2.2, -Math.PI / 2, 5, 0.95, [3]);
  cases(k, art, look, -1.95, -2.2, Math.PI / 2, 5, 0.95, [3]);
  // Comics: a wall of covers closing the aisle.
  cases(k, art, { ...look, levels: 6, height: 2.3 }, -1.32, -7.6, 0, 6, 1.08, [1, 2, 3, 4, 5]);
  cases(k, art, look, 1.95, -2.2, Math.PI / 2, 5, 0.95, [4]);
  endPanel(k, art, look, 1.95, 0.18, 0, 0.6);
  endPanel(k, art, look, -1.95, 0.18, 0, 0.6);
  endPanel(k, art, look, -1.95, -4.58, Math.PI, 0.6);
  // New arrivals: a stepped table in the aisle and a low plinth in front of the comics.
  table(k, oak, 0, -1.5, 0.98, 1.9, 0.72);
  k.at(0, 0, -1.5, 0, () => {
    spread(k, art, 0.72, 0.94, 0.56, 4, 2, 4);
    k.at(0, 0, 0.62, 0, () => spread(k, art, 0.72, 0.94, 0.58, 4, 2, 5));
    k.box("wood", 0, 0.72, -0.62, 0.9, 0.18, 0.56, oak, 0.005);
    k.at(0, 0, -0.62, 0, () => spread(k, art, 0.9, 0.86, 0.52, 4, 2, 5));
  });
  table(k, oak, -0.1, -5.5, 1.9, 0.8, 0.64);
  k.at(-0.1, 0, -5.5, 0, () => spread(k, art, 0.64, 1.84, 0.76, 8, 2, 7));
  cafe(k, art, oak);
  cases(k, art, look, -1.95, -2.2, -Math.PI / 2, 5, 0.95);
  cases(k, art, look, -4.6, -1.8, Math.PI / 2, 10, 1.08, [3]);
  cases(k, art, look, 0.6, 4, Math.PI, 6, 1.08, [3]);
  for (const x of [-0.95, 0.95]) strip(k, x, 2.6, -6.6, 2.2, 0.3);
  strip(k, -3.2, 2.6, -6.6, 2.2, 0.3);
  for (const x of [2.9, 4.4, 5.9]) spot(k, x, h, 0.1, [x, 0.7, -0.7]);
  for (let i = 0; i < 5; i++) spot(k, -3.6 + i * 1.2, h, -5.9, [-3.6 + i * 1.2, 1.3, -7.5]);
  return {
    aisle: { eye: [0.12, 1.58, 2.55], target: [-0.12, 1.24, -5.4] },
    display: { eye: [4.15, 1.55, 1.05], target: [4.85, 1.02, -3.1] },
  };
}

function bookB1(k: Kit, art: Art): { aisle: View; display: View } {
  const smoked: V3 = [0.62, 0.47, 0.36], stone: V3 = [0.3, 0.28, 0.255], h = 3.35, night: V3 = [0.075, 0.072, 0.068];
  const look: Look = { wood: smoked, steel: STEEL, led: [1.3, 1.04, 0.7], levels: 8, height: 2.72, depth: 0.31 };
  shell(k, -4.4, 7, -8.6, 4.4, h, night);
  wall(k, -4.4, -8.6, -4.4, 4.4, h, [1, 0], stone, STEEL);
  wall(k, -4.4, 4.4, 7, 4.4, h, [0, -1], stone, STEEL);
  wall(k, 7, -6, 7, 4.4, h, [-1, 0], stone, STEEL);
  wall(k, 1.62, -6, 7, -6, h, [0, 1], stone, STEEL);
  wall(k, 1.62, -8.6, 1.62, -6, h, [-1, 0], stone, STEEL);
  wall(k, -4.4, -8.6, 1.62, -8.6, h, [0, 1], stone, STEEL);
  // The canyon: two tall steel runs under timber baffles.
  cases(k, art, look, 1.62, -2.4, -Math.PI / 2, 8, 0.9, [4]);
  cases(k, art, look, -1.62, -2.4, Math.PI / 2, 8, 0.9, [4]);
  cases(k, art, look, 4.46, -6, 0, 5, 1, [3]);
  cases(k, art, look, 1.62, -2.4, Math.PI / 2, 8, 0.9, [4]);
  for (const x of [-1.62, 1.62]) endPanel(k, art, look, x, 1.22, 0, 0.64);
  endPanel(k, art, look, -1.62, -6.02, Math.PI, 0.64);
  for (let i = 0; i < 19; i++) k.box("wood", 0, h - 0.27, 1.4 - i * 0.54, 2.7, 0.2, 0.045, scale(smoked, 0.85), 0, [1.35, 1.35, 0.5, 0.5]);
  for (const x of [-0.72, 0.72]) strip(k, x, h - 0.36, -7.9, 2.2, 0.04);
  // Rolling ladder on its rail.
  k.at(-1.31, 0, -2.75, Math.PI / 2, () => {
    k.box("plain", 0, 2.44, 0.045, 6.4, 0.022, 0.022, BRASS, 0.003);
    k.shadow(0, 0, 0.5, 0.75, 0.4, 0.5);
    k.at(0, 0, 0.5, 0, () => {
      for (const sx of [-1, 1]) {
        k.box("wood", sx * 0.2, 0.05, 0, 0.032, 2.5, 0.06, [0.95, 0.72, 0.52], 0.005);
        k.lathe("plain", sx * 0.2, 0, 0, [[0.028, 0], [0.034, 0.02], [0.028, 0.055], [0, 0.055]], 12, BRASS);
      }
      for (let i = 0; i < 8; i++) k.box("wood", 0, 0.3 + i * 0.285, 0, 0.38, 0.024, 0.078, [0.95, 0.72, 0.52], 0.004);
    }, -0.18);
  });
  // Lit niche closing the aisle: a folio on a plinth beside a branch.
  k.at(0, 0, -8.6, 0, () => {
    k.quad("wall", [-0.95, 0.12, 0.02], [0.95, 0.12, 0.02], [0.95, 2.55, 0.02], [-0.95, 2.55, 0.02], Z, [1.02, 0.83, 0.6], [0.55, 0.55, 1.1, 1.1], [0, 0, 1.6, 0, 1.6, 2, 0, 2]);
    for (const sx of [-1, 1]) k.box("wood", sx * 1.01, 0, 0.16, 0.12, 2.67, 0.32, smoked, 0.006);
    k.box("wood", 0, 2.55, 0.16, 1.9, 0.12, 0.32, smoked, 0.006);
    k.box("plain", 0, 2.535, 0.07, 1.86, 0.014, 0.03, LAMP, 0, FULL, false);
    k.box("wood", 0, 0, 0.42, 1.5, 0.78, 0.5, smoked, 0.006, [0.6, 0.6, 1, 1]);
    k.shadow(0, 0, 0.5, 2, 1.1, 0.7);
    k.at(-0.28, 0.88, 0.42, 0, () => {
      k.box("plain", 0, -0.03, 0, 0.62, 0.014, 0.4, STEEL, 0.003);
      openBook(k, 0, -0.012, 0, 0.27, 0.37, 0, 4);
    }, 0.42);
    branch(k, 0.42, 0.78, 0.4, 1.15, [0.12, 0.17, 0.165]);
  });
  // Reading table: folios under brass lamps, larger volumes between them.
  const top = 0.78;
  table(k, [0.86, 0.64, 0.47], 4.55, -2.3, 1.2, 3.4, top);
  k.at(4.55, 0, -2.3, 0, () => {
    openBook(k, -0.1, top, 1.2, 0.25, 0.35, 0, 4, 0.12);
    k.at(0.2, 0, 0.42, 0, () => {
      const tall = pile(k, art, 4, 0.12, top, 0, 4, 0.26, 0.34, 0.034, -0.08);
      pile(k, art, 9, 0.12, top + tall, 0, 2, 0.22, 0.3, 0.026, 0.14);
      pile(k, art, 12, -0.36, top, 0.02, 3, 0.25, 0.33, 0.036, 0.06);
    });
    for (const z of [0.78, -0.72]) {
      k.shadow(0.42, top, z, 0.3, 0.3, 0.55);
      k.shadow(0.12, top, z, 0.95, 0.8, 0.2, [1, 0.75, 0.42]);
      k.lathe("plain", 0.42, top, z, [[0.085, 0], [0.085, 0.012], [0.02, 0.026], [0.009, 0.04], [0.009, 0.4], [0, 0.4]], 20, BRASS);
      k.at(0.32, top + 0.4, z, 0, () => {
        k.box("plain", 0.045, -0.008, 0, 0.13, 0.012, 0.012, BRASS);
        k.lathe("plain", 0, -0.09, 0, [[0.115, 0], [0.105, 0.05], [0.055, 0.092], [0, 0.098]], 24, [0.07, 0.13, 0.1]);
        k.lathe("plain", 0, -0.09, 0, [[0, 0.03], [0.1, 0.045], [0.113, 0]], 24, [1.25, 0.95, 0.56], false);
      });
    }
    openBook(k, -0.12, top, -0.4, 0.27, 0.37, 6, 2, -0.1);
    k.at(0, 0, -1.25, 0, () => {
      k.box("wood", 0, top, 0, 1, 0.14, 0.62, [0.86, 0.64, 0.47], 0.005);
      for (let i = 0; i < 3; i++) {
        const pileTop = pile(k, art, 6 + i * 5, -0.32 + i * 0.32, top + 0.14, 0.12, 2 + i, 0.23, 0.31, 0.03, (i - 1) * 0.05);
        facing(k, art, 6 + i * 5, -0.32 + i * 0.32, top + 0.14, -0.2, 0.25, 0.34, 0.035, 0.2);
        if (i === 1) k.lathe("plain", 0, top + 0.14 + pileTop, 0.12, [[0.03, 0], [0.05, 0.02], [0.052, 0.045], [0.044, 0.045], [0, 0.02]], 18, [0.3, 0.37, 0.33]);
      }
    });
  });
  for (const z of [-3.1, -1.2]) for (const side of [-1, 1]) k.at(4.55 + side * 1.02, 0, z, 0, () => {
    k.shadow(0, 0, 0, 0.65, 0.65, 0.6);
    k.lathe("wood", 0, 0.42, 0, [[0.16, 0], [0.18, 0.01], [0.18, 0.03], [0.17, 0.036], [0, 0.03]], 28, [0.86, 0.64, 0.47]);
    for (let i = 0; i < 4; i++) k.at(Math.sin(i * 1.571 + 0.78) * 0.11, 0, Math.cos(i * 1.571 + 0.78) * 0.11, i * 1.571 + 0.78, () => k.box("plain", 0, 0, 0, 0.02, 0.425, 0.02, STEEL));
  });
  k.at(7, 0, -1, -Math.PI / 2, () => { for (let i = 0; i < 4; i++) framed(k, -3 + i * 1.5, 1.05, 0, 0.9, 1.2, 8 + i, smoked); });
  cases(k, art, look, -4.4, -2.5, Math.PI / 2, 12, 0.98, [4]);
  cases(k, art, look, -1.62, -2.4, -Math.PI / 2, 8, 0.9);
  cases(k, art, look, 1.3, 4.4, Math.PI, 10, 1.08, [4]);
  strip(k, 3.4, 2.75, -5.2, 2.6, 0.55);
  strip(k, 5.7, 2.75, -5.2, 2.6, 0.55);
  strip(k, -3, 2.75, -7.9, 2.6, 0.55);
  for (const z of [-3.4, -2.3, -1.1]) spot(k, 4.55, h, z + 0.4, [4.45, top, z]);
  return {
    aisle: { eye: [0.16, 1.58, 2.75], target: [-0.06, 1.42, -6.5] },
    display: { eye: [3.3, 1.6, 0.95], target: [4.6, 0.98, -2.6] },
  };
}

function book1(k: Kit, art: Art, low: boolean): { aisle: View; display: View } {
  const oak: V3 = [1.12, 1.05, 0.95], chalk: V3 = [0.93, 0.91, 0.86], h = 3.6, radius = 4.6, hub = -1.2, step = 0.2;
  const look: Look = { wood: oak, steel: [0.72, 0.7, 0.65], led: LAMP, levels: 7, height: 2.5, depth: 0.29 };
  const [ex, ez] = [Math.sin(1.1) * radius * 1.005, hub - Math.cos(1.1) * radius * 1.005];
  shell(k, -5.6, 5.6, -6, 4.6, h, chalk);
  wall(k, -5.6, ez, -5.6, 4.6, h, [1, 0], chalk, oak);
  wall(k, 5.6, ez, 5.6, 4.6, h, [-1, 0], chalk, oak);
  wall(k, -5.6, 4.6, 5.6, 4.6, h, [0, -1], chalk, oak);
  wall(k, -5.6, ez, -ex, ez, h, [0, 1], chalk, oak);
  wall(k, ex, ez, 5.6, ez, h, [0, 1], chalk, oak);
  // The curved wall of art books: covers on lit oak ledges under a plaster frieze.
  const width = 2 * radius * Math.tan(step / 2), foot = 0.62, pitch = 0.385;
  for (let i = -5; i <= 5; i++) k.at(Math.sin(i * step) * radius, 0, hub - Math.cos(i * step) * radius, -i * step, () => {
    const a = width / 2, top = foot + pitch * 5;
    k.shadow(0, 0, 0.3, width + 0.15, 0.95, 0.42);
    k.sheet("wall", [-a, top, 0], [width, 0, 0], [0, h - top, 0], Z, 2, 4, chalk, 1.2, (_s, t) => 1.1 - 0.25 * t);
    k.sheet("wood", [-a, foot, 0.01], [width, 0, 0], [0, top - foot, 0], Z, 1, 5, oak, 1.4, () => 0.86);
    k.box("wood", 0, 0.08, 0.17, width, foot - 0.1, 0.34, oak, 0.004, [0.72, 0.72, 1, 1]);
    k.box("plain", 0, 0, 0.14, width, 0.08, 0.28, BLACK);
    k.box("wood", 0, foot - 0.02, 0.18, width + 0.03, 0.03, 0.37, oak, 0.004);
    k.box("plain", 0, top, 0.075, width, 0.045, 0.15, chalk, 0.004);
    for (let j = 0; j < 5; j++) {
      const y = foot + 0.012 + j * pitch, wide = (i + j + 10) % 4 === 0;
      if (j) k.box("wood", 0, y - 0.022, 0.07, width, 0.022, 0.12, oak, 0.003);
      k.box("plain", 0, y, 0.124, width, 0.012, 0.005, BRASS);
      k.quad("plain", [-a, y + pitch - 0.026, 0.06], [a, y + pitch - 0.026, 0.06], [a, y + pitch - 0.026, 0.045], [-a, y + pitch - 0.026, 0.045], [0, -1, 0], LAMP, FULL, NO_UV, false);
      // Light spilling down the panel from the line above.
      k.quad("shade", [-a, y + 0.12, 0.013], [a, y + 0.12, 0.013], [a, y + pitch - 0.024, 0.013], [-a, y + pitch - 0.024, 0.013], Z, [1, 0.88, 0.66], [0, 0, 0.5, 0.5], [0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5]);
      const count = wide ? 2 : 3, bh = wide ? 0.33 : 0.29, bw = wide ? 0.25 : 0.215;
      for (let c = 0; c < count; c++) {
        const x = ((c + 0.5) / count - 0.5) * (width - 0.06);
        k.quad("shade", [x - bw / 2 - 0.05, y - 0.01, 0.016], [x + bw / 2 + 0.07, y - 0.01, 0.016], [x + bw / 2 + 0.07, y + bh, 0.016], [x - bw / 2 - 0.05, y + bh, 0.016], Z, BLACK, [0.5, 0.5, 0.4, 0.4], [0, 0, 1, 0, 1, 1, 0, 1]);
        facing(k, art, (i * 7 + j * 5 + c * 11 + 140) % COVERS, x, y, 0.075, bw, bh, 0.028, 0.13);
      }
    }
  });
  // Round stepped table with a drift of loose leaves turning above it.
  const tz = -1.75;
  k.shadow(0, 0, tz, 3.2, 3.2, 0.62);
  k.lathe("plain", 0, 0, tz, [[1.02, 0], [1.02, 0.09]], 56, BLACK);
  k.lathe("wood", 0, 0.09, tz, [[1.16, 0], [1.2, 0.03], [1.2, 0.5], [1.19, 0.51], [0.7, 0.51]], 72, oak);
  k.lathe("wood", 0, 0.6, tz, [[0.75, 0], [0.75, 0.21], [0.74, 0.22], [0.3, 0.22]], 60, oak);
  k.lathe("plain", 0, 0.6, tz, [[0.765, 0.17], [0.765, 0.178]], 60, BRASS);
  k.lathe("wood", 0, 0.82, tz, [[0.36, 0], [0.36, 0.17], [0.35, 0.18], [0, 0.18]], 44, oak);
  for (const [r, y, count] of [[0.975, 0.6, 18], [0.55, 0.82, 10]] as const) for (let i = 0; i < count; i++) {
    const a = ((i + 0.5) / count) * Math.PI * 2, id = (i * 5 + count) % COVERS, x = Math.sin(a) * r, z = tz + Math.cos(a) * r;
    const lift = pile(k, art, id, x, y, z, 1 + (i * 3) % 4, 0.215, 0.285, 0.026, a);
    if (i % 5 === 2) facing(k, art, id, x - Math.sin(a) * 0.04, y + lift, z - Math.cos(a) * 0.04, 0.2, 0.27, 0.024, 0.28, a);
  }
  branch(k, 0, 1, tz, 0.95, [0.8, 0.76, 0.68]);
  const leaves = low ? 90 : 170;
  for (let i = 0; i < leaves; i++) {
    const t = i / leaves, a = i * 0.36, r = 0.5 + 1.05 * t + (k.rnd() - 0.5) * 0.14, y = 2.08 + 1.18 * t + (k.rnd() - 0.5) * 0.1;
    const x = Math.sin(a) * r, z = tz + Math.cos(a) * r, w = 0.075, tall = 0.1, fold = 0.018 + k.rnd() * 0.022;
    k.at(x, y, z, a + 1.2 + k.rnd() * 0.6, () => {
      for (const side of [-1, 1]) for (const face of [-1, 1]) {
        const n: V3 = [side * fold * face, 0, w * face], uv = plateUV((i + side + 1) % 8);
        k.quad("plate", [0, -tall / 2, 0], [side * w, -tall / 2, -fold], [side * w, tall / 2, -fold], [0, tall / 2, 0], n, WHITE, [0.92, 1.06, 1.12, 0.98], uv);
      }
    }, 0.5 + k.rnd() * 0.7, (k.rnd() - 0.5) * 1.2);
    if (i % 4 === 0) k.box("plain", x, y, z, 0.002, h - y, 0.002, [0.45, 0.43, 0.4]);
  }
  // Ring of light in the ceiling.
  k.lathe("plain", 0, h - 0.07, tz, [[2.02, 0.07], [2.02, 0], [2.14, 0], [2.14, 0.07]], 72, LAMP, false);
  k.lathe("plain", 0, h - 0.075, tz, [[2.14, 0], [2.17, 0], [2.17, 0.075]], 72, chalk);
  // Leaf-through counter down the west wall: slanted folios, large volumes below, prints above.
  k.at(-5.6, 0, 0.3, Math.PI / 2, () => {
    const length = 4.8;
    k.shadow(0, 0, 0.4, length + 0.4, 1.2, 0.62);
    k.box("plain", 0, 0, 0.24, length - 0.1, 0.08, 0.44, BLACK);
    for (let i = 0; i <= 6; i++) k.box("wood", -length / 2 + 0.015 + (i * (length - 0.03)) / 6, 0.08, 0.27, 0.03, 0.7, 0.54, oak, 0.003);
    for (const y of [0.08, 0.76]) k.box("wood", 0, y, 0.27, length, 0.028, 0.54, oak, 0.004);
    k.quad("wood", [-length / 2, 0.1, 0.02], [length / 2, 0.1, 0.02], [length / 2, 0.76, 0.02], [-length / 2, 0.76, 0.02], Z, oak, [0.35, 0.35, 0.35, 0.35], [0, 0, 8, 0, 8, 0.3, 0, 0.3]);
    for (let i = 0; i < 6; i++) {
      const x = -length / 2 + ((i + 0.5) * length) / 6;
      if (i % 2) pile(k, art, (i * 7) % COVERS, x, 0.108, 0.28, 7, 0.3, 0.38, 0.042);
      else spines(k, art, x - 0.36, x + 0.3, 0.108, 0.42, 0.48);
    }
    k.at(0, 0.87, 0.29, 0, () => {
      k.box("wood", 0, -0.03, 0, length + 0.04, 0.035, 0.6, oak, 0.006);
      k.box("plain", 0, 0.005, 0.285, length, 0.016, 0.01, BRASS, 0.002);
      for (let i = 0; i < 4; i++) openBook(k, -1.75 + i * 1.17, 0.006, 0.02, 0.32, 0.42, (i * 3) % 4, 4 + i);
    }, 0.3);
    for (let i = 0; i < 4; i++) {
      framed(k, -1.75 + i * 1.17, 1.42, 0, 0.84, 1.14, 8 + i, oak);
      k.box("plain", -1.75 + i * 1.17, 2.72, 0.16, 0.6, 0.02, 0.026, BRASS, 0.003);
      k.box("plain", -1.75 + i * 1.17, 2.715, 0.16, 0.57, 0.005, 0.018, LAMP, 0, FULL, false);
      k.box("plain", -1.75 + i * 1.17, 2.735, 0.08, 0.012, 0.012, 0.16, BRASS);
    }
  });
  // Upholstered bench facing the prints.
  k.at(-3.55, 0, -0.5, Math.PI / 2, () => {
    k.shadow(0, 0, 0, 1.9, 0.95, 0.62);
    for (const sx of [-1, 1]) k.box("wood", sx * 0.62, 0, 0, 0.05, 0.34, 0.42, oak, 0.005);
    k.box("wood", 0, 0.33, 0, 1.5, 0.035, 0.48, oak, 0.005);
    for (const sx of [-1, 1]) k.box("plain", sx * 0.37, 0.365, 0, 0.73, 0.085, 0.47, [0.45, 0.4, 0.33], 0.025);
  });
  cases(k, art, look, 5.6, 0.7, -Math.PI / 2, 7, 1, [3, 4]);
  cases(k, art, look, 0, 4.6, Math.PI, 9, 1.08, [3, 4]);
  for (let i = -4; i <= 4; i += 2) {
    const a = i * step, x = Math.sin(a) * 3.4, z = hub - Math.cos(a) * 3.4;
    spot(k, x, h, z, [Math.sin(a) * radius, 1.5, hub - Math.cos(a) * radius]);
  }
  for (const z of [-1.4, 0.3, 2]) spot(k, -4.1, h, z, [-5.3, 1, z]);
  return {
    aisle: { eye: [0.62, 1.58, 3], target: [-0.1, 1.42, -3.6] },
    display: { eye: [-2.75, 1.58, 2.75], target: [-4.75, 1.12, -0.75] },
  };
}

const LAMPS: Record<Zone, Lamp[]> = {
  annex: [
    ...[-0.95, 0.95, -3.2].map((x): Lamp => ({ a: [x, 2.6, -6.6], b: [x, 2.6, 2.2], power: 0.44, reach: 3.7 })),
    { a: [-3.4, 2.8, -5.9], b: [1.2, 2.8, -5.9], power: 0.45, reach: 3.4 },
    ...[3.9, 5, 6.1].map((x): Lamp => ({ a: [x, 1.98, -2.85], power: 0.36, reach: 2 })),
    { a: [3.2, 1.8, -4.3], b: [6.7, 1.8, -4.3], power: 0.3, reach: 1.7 },
    ...[2.9, 4.4, 5.9].map((x): Lamp => ({ a: [x, 2.85, 0.1], to: [x, 0.7, -0.7], cone: 0.74, power: 0.55, reach: 4.6 })),
    { a: [6.6, 2.8, -1.5], b: [6.6, 2.8, 2.6], power: 0.32, reach: 3 },
  ],
  bookB1: [
    ...[-0.72, 0.72].map((x): Lamp => ({ a: [x, 2.99, -7.9], b: [x, 2.99, 2.2], power: 0.42, reach: 3.7 })),
    ...[-3, 3.4, 5.7].map((x): Lamp => ({ a: [x, 2.75, -5.4], b: [x, 2.75, 2.6], power: 0.34, reach: 3.3 })),
    ...[-3.4, -2.3, -1.1].map((z): Lamp => ({ a: [4.55, 3.3, z + 0.4], to: [4.45, 0.78, z], cone: 0.88, power: 0.6, reach: 4.4 })),
    ...[-1.52, -3.02].map((z): Lamp => ({ a: [4.87, 1.12, z], power: 0.5, reach: 0.95 })),
    { a: [-0.8, 2.5, -8.2], b: [0.8, 2.5, -8.2], power: 0.75, reach: 2.9 },
  ],
  book1: [
    ...[0, 1, 2, 3, 4, 5].map((i): Lamp => {
      const at = (n: number): V3 => [Math.sin((n * Math.PI) / 3) * 2.05, 3.5, -1.75 + Math.cos((n * Math.PI) / 3) * 2.05];
      return { a: at(i), b: at(i + 1), power: 0.13, reach: 5.2 };
    }),
    ...[-4, -2, 0, 2, 4].map((i): Lamp => ({
      a: [Math.sin(i * 0.2) * 3.4, 3.5, -1.2 - Math.cos(i * 0.2) * 3.4], to: [Math.sin(i * 0.2) * 4.6, 1.5, -1.2 - Math.cos(i * 0.2) * 4.6], cone: 0.8, power: 0.5, reach: 4.4,
    })),
    ...[-1.4, 0.3, 2].map((z): Lamp => ({ a: [-4.1, 3.5, z], to: [-5.3, 1, z], cone: 0.82, power: 0.5, reach: 4.4 })),
    { a: [4.4, 3.4, -2], b: [4.4, 3.4, 3.4], power: 0.3, reach: 4 },
    { a: [-4, 3.4, 3.2], b: [4, 3.4, 3.2], power: 0.3, reach: 4 },
  ],
};
const AMBIENT: Record<Zone, number> = { annex: 0.56, bookB1: 0.4, book1: 0.64 };
/** Share of the polished floor's colour that is its own; the rest is the room mirrored in it. */
const MATTE: Record<Zone, number> = { annex: 0.9, bookB1: 0.84, book1: 0.89 };

export function seibuBooks(zone: Zone, low: boolean): { group: THREE.Group; aisle: View; display: View } {
  const seed = zone === "annex" ? 2311 : zone === "bookB1" ? 4177 : 6529;
  const paint = seeded(seed + 1), art = drawArt(zone, low, paint);
  const k = new Kit(seeded(seed), LAMPS[zone], AMBIENT[zone], low ? 26_000 : 50_000);
  const views = zone === "annex" ? annex(k, art) : zone === "bookB1" ? bookB1(k, art) : book1(k, art, low);

  // The floor's reflection is the room itself, drawn again upside down, where the triangle budget has room for it.
  const mirrored = !low && k.tris < 84_000;
  const basic = (options: THREE.MeshBasicMaterialParameters): THREE.MeshBasicMaterial => new THREE.MeshBasicMaterial({ vertexColors: true, ...options });
  const materials: Record<PartName, THREE.MeshBasicMaterial> = {
    wood: basic({ map: oakMap(paint) }),
    wall: basic({ map: plasterMap(paint) }),
    plain: basic({}),
    print: basic({ map: art.atlas }),
    plate: basic({ map: art.plate }),
    floor: basic({ map: floorMap(zone, low, paint), transparent: mirrored, opacity: mirrored ? MATTE[zone] : 1 }),
    shade: basic({ map: softMap(), transparent: true, depthWrite: false }),
    glass: basic({ transparent: true, depthWrite: false }),
  };
  const order: Partial<Record<PartName, number>> = { floor: 1, shade: 2, glass: 3 };
  const group = new THREE.Group();
  group.name = `seibu-books-${zone}`;
  for (const [name, part] of k.parts) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(part.pos, 3));
    geometry.setAttribute("uv", new THREE.Float32BufferAttribute(part.uv, 2));
    geometry.setAttribute("color", new THREE.Float32BufferAttribute(part.col, 4));
    geometry.setIndex(part.idx);
    const mesh = new THREE.Mesh(geometry, materials[name]);
    mesh.name = `seibu-books-${name}`;
    mesh.renderOrder = order[name] ?? 0;
    group.add(mesh);
    if (!mirrored || order[name]) continue;
    const reflection = new THREE.Mesh(geometry, materials[name]);
    reflection.name = `${mesh.name}-reflection`;
    reflection.scale.y = -1;
    group.add(reflection);
  }
  if (!k.parts.has("glass")) materials.glass.dispose();
  return { group, ...views };
}
