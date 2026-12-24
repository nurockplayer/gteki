import * as T from "three";
import { fill, lampE28, roundel, type Draw, type Square } from "./arrivalSquare.ts";

// Night squares on the Oedo branch north of Tochomae: Shinjuku-nishiguchi
// (E01), Higashi-shinjuku (E02) and Wakamatsu-kawada (E03). Same frame as
// arrivalSquare.ts: the stair landing is the origin and the square opens
// toward +Z. |x| < 14, 0 < z < 32 stays clear apart from the solid island
// |x| < 3.6, 9 < z < 19; beyond z = 32.4 the night ground drops to y = -3.
// The four sights are the island (entrance), the -X shop, the vista down +Z
// and the +X shop. finish() supplies sky, ground, crowd, Kit batches and the
// sign atlas; these builders add geometry, signs, walkers and tickers.
// Shops, people, trains and buildings are invented illustrations.

type V3 = readonly [number, number, number];
type XZ = readonly [number, number];
type Finish = "paint" | "alloy" | "lit" | "glass" | "asphalt";
type Stop = { code: string; ja: string; en: string; led: number };

const FACADE = 16.6;
const LOW = -3;
const TAU = Math.PI * 2;
const OEDO = "#c91359";
const STEEL = 0x5a626e;
const GRANITE = 0x4a4f58;
const BRICK = 0x6a3a2c;
const WINDOWS = [0xb88a5a, 0xd8b480, 0x8aa0b8, 0xc8a070];
const GOODS = [0xd84a3a, 0x3a6ad8, 0xf0c030, 0x3aa86a, 0xe8e4dc, 0x8a4ac8, 0x1a1a1e];
const pick = <V>(list: readonly V[], i: number): V => list[((Math.round(i) % list.length) + list.length) % list.length]!;

const HASH = `float hash(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}`;
// The same night haze the square's own shaders use, by view distance.
const HAZE = `vec3 haze(vec3 c,float d){return mix(c,vec3(.05,.088,.165),(1.-exp(-d*.0098))*.9);}`;

// ---------------------------------------------------------------------------
// Lettering. Canvas blur is in device pixels, so halos scale with the cell.
const SANS = '"Hiragino Sans","Yu Gothic","Noto Sans JP",sans-serif';
const SERIF = '"Hiragino Mincho ProN","Yu Mincho","Noto Serif JP",serif';
type Ink = { align?: CanvasTextAlign; serif?: boolean; weight?: number; glow?: string; max?: number };
function text(g: CanvasRenderingContext2D, s: string, x: number, y: number, size: number, color: string, o: Ink = {}) {
  g.save();
  g.font = `${o.weight ?? 700} ${size}px ${o.serif ? SERIF : SANS}`;
  g.textAlign = o.align ?? "center";
  g.textBaseline = "middle";
  if (o.glow) {
    g.shadowColor = o.glow;
    g.shadowBlur = size * 0.35 * Math.abs(g.getTransform().a);
  }
  g.fillStyle = color;
  g.fillText(s, x, y, o.max ?? 1000);
  if (o.glow) g.fillText(s, x, y, o.max ?? 1000);
  g.restore();
}
const down = (g: CanvasRenderingContext2D, s: string, x: number, y0: number, step: number, size: number, color: string, o: Ink = {}) =>
  Array.from(s).forEach((c, i) => text(g, c, x, y0 + i * step, size, color, o));
function disc(g: CanvasRenderingContext2D, x: number, y: number, r: number, color: string) {
  g.fillStyle = color;
  g.beginPath();
  g.arc(x, y, r, 0, TAU);
  g.fill();
}
// A shop fascia: name on the left, a small line on the right.
const board =
  (bg: string, main: string, sub: string, ink: string, o: { serif?: boolean; glow?: string; accent?: string } = {}): Draw =>
  (g, h) => {
    fill(g, bg, 0, 0, 1000, h);
    if (o.accent) {
      fill(g, o.accent, 0, 0, 1000, h * 0.08);
      fill(g, o.accent, 0, h * 0.92, 1000, h * 0.08);
    }
    text(g, main, 40, h * 0.52, h * 0.58, ink, { align: "left", serif: o.serif, glow: o.glow, max: 600 });
    text(g, sub, 965, h * 0.53, h * 0.24, ink, { align: "right", weight: 600, max: 340 });
  };
// Split curtain: one panel per character, gaps cut out by the atlas alpha test.
const noren =
  (label: string, bg: string): Draw =>
  (g, h) => {
    const chars = Array.from(label),
      w = 1000 / chars.length;
    fill(g, bg, 0, 0, 1000, h * 0.14);
    chars.forEach((c, i) => {
      fill(g, bg, i * w + 8, 0, w - 16, h);
      text(g, c, i * w + w / 2, h * 0.56, Math.min(w * 0.6, h * 0.48), "#f4efe4", { serif: true });
    });
  };
// Vertical neon on a dark blade.
const neonBlade =
  (label: string, color: string): Draw =>
  (g, h) => {
    fill(g, "#0c0a10", 0, 0, 1000, h);
    g.save();
    g.strokeStyle = color;
    g.lineWidth = 40;
    g.shadowColor = color;
    g.shadowBlur = 30 * Math.abs(g.getTransform().a);
    g.strokeRect(70, 70, 860, h - 140);
    g.restore();
    const chars = Array.from(label),
      step = Math.min(820, (h - 300) / chars.length);
    down(g, label, 500, 150 + step / 2, step, step * 0.78, "#ffffff", { glow: color, weight: 900 });
  };
// Price slips on a wall, read top to bottom.
const slips =
  (items: string[], bg: string, ink: string): Draw =>
  (g, h) => {
    fill(g, "#2a1c12", 0, 0, 1000, h);
    const w = 1000 / items.length;
    items.forEach((it, i) => {
      fill(g, bg, i * w + 6, 6, w - 12, h - 12);
      const [name, price] = it.split("|") as [string, string | undefined];
      const n = Array.from(name).length;
      down(g, name, i * w + w / 2, h * 0.12, Math.min(h * 0.64 / n, w * 0.7), Math.min(h * 0.6 / n, w * 0.6), ink, { serif: true });
      if (price) text(g, price, i * w + w / 2, h * 0.88, w * 0.3, "#b81a1a", { weight: 800 });
    });
  };

// ---------------------------------------------------------------------------
// A local frame: u to the right of someone facing it, v toward them, y up.
type Frame = ReturnType<typeof frame>;
function frame(s: Square, x: number, z: number, ry: number) {
  const c = Math.cos(ry),
    n = Math.sin(ry);
  const P = (u: number, v: number): [number, number] => [x + u * c + v * n, z - u * n + v * c];
  return {
    ry,
    P,
    at: (u: number, y: number, v: number): V3 => {
      const [a, b] = P(u, v);
      return [a, y, b];
    },
    box(u: number, y: number, v: number, w: number, h: number, d: number, color: number, finish: Finish = "paint", round = false, tilt = 0) {
      const [a, b] = P(u, v);
      s.kit.box(a, y, b, w, h, d, color, finish, 0, ry, round, tilt);
    },
    // A cylinder whose axis points along v (a dial, lens or drum facing the viewer).
    disc(u: number, y: number, v: number, r: number, t: number, color: number, finish: Finish = "paint") {
      const [a, b] = P(u, v);
      s.kit.box(a, y, b, r * 2, t, r * 2, color, finish, 0, ry, true, Math.PI / 2);
    },
    sign(u: number, y: number, v: number, w: number, h: number, draw: Draw, px = 512, turn = 0) {
      const [a, b] = P(u, v);
      s.sign(a, y, b, w, h, ry + turn, draw, px);
    },
    glow(u: number, y: number, v: number, w: number, h: number, color: number, opacity: number) {
      const [a, b] = P(u, v);
      return s.kit.glow(a, y, b, w, h, color, opacity);
    },
    pool(u: number, y: number, v: number, r: number) {
      const [a, b] = P(u, v);
      s.pool(a, y, b, r);
    },
    leaf(u: number, y: number, v: number, sx: number, sy: number, sz: number, color: number) {
      const [a, b] = P(u, v);
      s.leaf(a, y, b, sx, sy, sz, color);
    },
  };
}
// Shopfronts stand at |x| = 16.6 and face the square.
const shopFrame = (s: Square, side: number, zc: number) => frame(s, side * FACADE, zc, (-side * Math.PI) / 2);

// A straight member between two points.
function beam(s: Square, a: V3, b: V3, t: number, color: number, finish: Finish = "paint") {
  const dx = b[0] - a[0],
    dy = b[1] - a[1],
    dz = b[2] - a[2];
  const flat = Math.hypot(dx, dz);
  s.kit.box((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2, Math.hypot(flat, dy), t, t, color, finish, Math.atan2(dy, flat), Math.atan2(-dz, dx));
}

// A small figure at a counter or a window; local +v is the way it faces.
type Look = { sit?: number; arms?: boolean; k?: number; hair?: number; pants?: number };
function figure(s: Square, at: XZ, y: number, ry: number, shirt: number, o: Look = {}) {
  const f = frame(s, at[0], at[1], ry),
    k = o.k ?? 1,
    pants = o.pants ?? 0x262a34;
  const hip = y + (o.sit !== undefined ? o.sit + 0.07 : 0.86 * k);
  for (const e of [-0.1 * k, 0.1 * k]) {
    if (o.sit !== undefined) {
      f.box(e, hip, 0.2 * k, 0.13 * k, 0.13 * k, 0.42 * k, pants);
      f.box(e, (y + hip) / 2, 0.4 * k, 0.12 * k, hip - y, 0.12 * k, pants);
    } else f.box(e, (y + hip) / 2, 0, 0.13 * k, hip - y, 0.14 * k, pants);
  }
  f.box(0, hip + 0.3 * k, 0, 0.4 * k, 0.6 * k, 0.24 * k, shirt);
  for (const e of [-1, 1]) {
    if (o.arms) f.box(e * 0.24 * k, hip + 0.45 * k, 0.17 * k, 0.09 * k, 0.09 * k, 0.36 * k, shirt);
    else f.box(e * 0.25 * k, hip + 0.3 * k, 0, 0.09 * k, 0.56 * k, 0.1 * k, shirt);
  }
  f.box(0, hip + 0.74 * k, 0, 0.2 * k, 0.24 * k, 0.21 * k, 0xd9a77f, "paint", true);
  f.box(0, hip + 0.85 * k, -0.02 * k, 0.22 * k, 0.09 * k, 0.22 * k, o.hair ?? 0x1a1410, "paint", true);
}

// ---------------------------------------------------------------------------
// Shared building parts. A storefront is a real room behind glass: floor,
// lit back wall, side walls, ceiling strips, fascia, mullions and a warm
// spill onto the pavement. Its interior runs to v = -depth.
type Shell = { wall: number; back: number; floor: number; trim: number; glass?: number; depth?: number };
function storefront(f: Frame, w: number, H: number, o: Shell) {
  const D = o.depth ?? 4.4,
    top = H - 1;
  f.box(0, 0.02, -D / 2, w - 0.6, 0.04, D, o.floor);
  f.box(0, H / 2, -D - 0.1, w, H, 0.2, o.back, "lit");
  for (const e of [-1, 1]) {
    f.box(e * (w / 2 - 0.15), H / 2, -D / 2, 0.3, H, D, o.wall);
    f.box(e * (w / 2 - 0.2), H / 2, 0.1, 0.4, H, 0.2, o.trim);
  }
  f.box(0, H - 0.95, -D / 2, w - 0.6, 0.1, D, o.wall);
  for (const u of [-w / 4, w / 4]) f.box(u, H - 1.01, -D / 2, 0.16, 0.02, D - 0.8, 0xfff2dc, "lit");
  f.box(0, H - 0.5, 0.12, w, 1, 0.24, o.trim);
  f.box(0, (0.3 + top) / 2, 0, w - 0.8, top - 0.3, 0.03, o.glass ?? 0xbcd4e0, "glass");
  f.box(0, 0.15, 0.03, w - 0.8, 0.3, 0.08, o.trim);
  const n = Math.max(2, Math.round((w - 0.8) / 2.4));
  for (let i = 1; i < n; i++) f.box(-(w - 0.8) / 2 + (i * (w - 0.8)) / n, (0.3 + top) / 2, 0.03, 0.07, top - 0.3, 0.08, o.trim);
  f.pool(0, H - 1.2, 1.4, -2.8);
}

// Upper storeys: block, cornice, string courses and a lit/unlit window grid.
function upper(f: Frame, w: number, H: number, top: number, color: number, trim: number, seed: number, lit = 0.2) {
  f.box(0, (H + top) / 2, -4.5, w, top - H, 9, color);
  f.box(0, top + 0.15, -4.4, w + 0.2, 0.3, 9.2, trim);
  const bay = 1.9,
    n = Math.max(1, Math.floor((w - 0.6) / bay));
  for (let k = 0; H + 2.9 + k * 3.2 < top; k++) {
    const y = H + 1.9 + k * 3.2;
    f.box(0, y - 1.05, 0.06, w, 0.12, 0.12, trim);
    for (let i = 0; i < n; i++) {
      const u = (i - (n - 1) / 2) * bay,
        on = Math.sin(i * 12.9 + k * 7.3 + seed) > lit;
      f.box(u, y, 0.03, 1.2, 1.8, 0.06, 0x23201e);
      f.box(u, y, 0.065, 1.0, 1.6, 0.02, on ? pick(WINDOWS, i + k + seed) : 0x34404c, on ? "lit" : "paint");
    }
  }
}

// Tiled courses stepping back from an eave to the ridge.
function roof(f: Frame, w: number, top: number, color: number) {
  for (let k = 0; k < 5; k++) f.box(0, top + 0.15 + k * 0.36, 0.7 - k * 0.92, w + 0.6, 0.12, 1.4, color, "paint", false, 0.36);
}

// A projecting sign with one face toward each end of the street.
function blade(f: Frame, u: number, y: number, h: number, draw: Draw, cap: number) {
  f.box(u, y, 0.75, 0.14, h, 1.1, 0x16161a);
  f.sign(u + 0.08, y, 0.75, 1.0, h - 0.1, draw, 128, Math.PI / 2);
  f.sign(u - 0.08, y, 0.75, 1.0, h - 0.1, draw, 128, -Math.PI / 2);
  f.box(u, y + h / 2 + 0.04, 0.75, 0.16, 0.06, 1.12, cap, "lit");
  f.box(u, y - h / 2 - 0.2, 0.3, 0.05, 0.4, 0.05, STEEL, "alloy");
}

// A red paper lantern with lettering on its face.
function chochin(f: Frame, u: number, y: number, v: number, label: string, color = 0xa8281a) {
  const r = 0.22,
    h = 0.62;
  f.box(u, y, v, 2 * r, h, 2 * r, color, "lit", true);
  for (const e of [-1, 1]) f.box(u, y + e * (h / 2 + 0.02), v, 1.6 * r, 0.05, 1.6 * r, 0x1a1410, "paint", true);
  f.sign(u, y, v + r + 0.004, r * 1.1, h * 0.8, (g, hh) => {
    fill(g, "#e0422c", 0, 0, 1000, hh);
    const n = Array.from(label).length;
    down(g, label, 500, hh / (2 * n), hh / n, Math.min(560, (hh / n) * 0.86), "#1a0a06", { serif: true, weight: 800 });
  }, 96);
  f.glow(u, y, v + 0.3, 1.3, 1.5, 0xff6a3a, 0.3);
}

// A drinks machine: lit window of bottles, coin panel and a light spill.
function vending(s: Square, x: number, z: number, ry: number, body: number, seed: number) {
  const f = frame(s, x, z, ry);
  f.box(0, 0.92, 0, 0.95, 1.84, 0.7, body);
  f.box(0, 1.28, 0.355, 0.84, 0.9, 0.02, 0xe8f0ff, "lit");
  f.sign(0, 1.28, 0.368, 0.8, 0.86, (g, h) => {
    fill(g, "#f4f8ff", 0, 0, 1000, h);
    for (let r = 0; r < 3; r++)
      for (let i = 0; i < 6; i++) {
        const x0 = 40 + i * 155,
          y0 = 40 + r * (h / 3);
        fill(g, pick(["#d82a2a", "#2a6ad8", "#f0c020", "#2aa86a", "#8a5a2a", "#f4f4f4"], i + r * 2 + seed), x0 + 30, y0 + 30, 80, h / 3 - 150);
        fill(g, "#1a1a1a", x0 + 40, y0 + 10, 60, 30);
        fill(g, "#1a2a1a", x0, y0 + h / 3 - 110, 140, 40);
        text(g, pick(["100", "130", "160"], i + r + seed), x0 + 70, y0 + h / 3 - 90, 34, "#7aff7a");
      }
  }, 256);
  f.box(0, 0.42, 0.36, 0.6, 0.16, 0.04, 0x1a1a1a);
  f.box(0.32, 0.95, 0.36, 0.14, 0.3, 0.03, 0xb8bcc2, "alloy");
  f.glow(0, 1.2, 0.6, 1.8, 2.2, 0xdfefff, 0.22);
}

// ---------------------------------------------------------------------------
// The Oedo entrance: a glass canopy over the stairs with the name box, and a
// lit totem carrying the roundel both ways.
function entrance(s: Square, p: Stop) {
  const b = s.kit;
  for (const side of [-1, 1]) {
    for (const z of [-0.3, -2.4]) b.box(side * 2.95, 1.55, z, 0.14, 3.1, 0.14, STEEL, "alloy");
    b.box(side * 2.95, 0.55, -1.35, 0.03, 1.1, 2, 0xbfe0f0, "glass");
    b.box(side * 2.95, 1.12, -1.35, 0.06, 0.05, 2.1, STEEL, "alloy");
  }
  b.box(0, 3.14, -1, 6.6, 0.06, 3.6, 0xa8cce0, "glass");
  for (const z of [-2.8, -1, 0.8]) b.box(0, 3.08, z, 6.8, 0.12, 0.12, STEEL, "alloy");
  b.box(0, 3.02, 0.86, 6.8, 0.03, 0.05, p.led, "lit");
  b.box(0, 3.5, 0.8, 6.4, 0.62, 0.16, 0x18202c, "alloy");
  s.sign(0, 3.5, 0.885, 6.2, 0.54, 0, (g, h) => {
    fill(g, "#141c2a", 0, 0, 1000, h);
    fill(g, OEDO, 0, h - 7, 1000, 7);
    roundel(g, 50, h / 2 - 3, 36, OEDO, p.code);
    text(g, p.ja, 102, 33, 44, "#ffffff", { align: "left", max: 330 });
    text(g, p.en, 104, 70, 19, "#b8c8dc", { align: "left", weight: 600, max: 330 });
    text(g, "地下鉄のりば ↓", 968, 32, 30, "#ffffff", { align: "right" });
    text(g, "都営大江戸線  Toei Ōedo Line", 968, 68, 18, "#ff8ab8", { align: "right", weight: 600 });
  }, 1024);
  b.glow(0, 2.6, 0.4, 6, 1.6, 0xd8e8ff, 0.16);
  s.pool(0, 3, 0.8, 3.2);
  const px = -3.6,
    pz = -1.3;
  b.box(px, 0.15, pz, 0.7, 0.3, 0.7, GRANITE);
  b.box(px, 1.9, pz, 0.46, 3.2, 0.46, 0x18202c, "alloy");
  b.box(px, 3.53, pz, 0.56, 0.06, 0.56, p.led, "lit");
  const totem: Draw = (g, h) => {
    fill(g, "#141c2a", 0, 0, 1000, h);
    roundel(g, 500, 520, 380, OEDO, p.code);
    const n = Array.from(p.ja).length;
    down(g, p.ja, 500, 1450, Math.min(820, 4200 / n), Math.min(700, 3600 / n), "#ffffff");
    text(g, "METRO", 500, h - 260, 210, "#ff8ab8");
  };
  s.sign(px, 1.9, pz + 0.235, 0.42, 3.0, 0, totem, 128);
  s.sign(px, 1.9, pz - 0.235, 0.42, 3.0, Math.PI, totem, 128);
}

// Edges shared by the three squares: the terrace parapet over the lower
// street, bollards and lamps on both sides, planters, a glass guard and drink
// machines at the back, and the blocks behind the stairs.
function edges(s: Square, p: Stop, back: readonly (readonly [number, number, number, number, number, number])[]) {
  const b = s.kit;
  b.box(0, 0.18, 32.3, 33.2, 0.36, 0.6, GRANITE);
  b.box(0, 0.75, 32.3, 33.2, 0.85, 0.04, 0x8fb0c8, "glass");
  b.box(0, 1.2, 32.3, 33.2, 0.06, 0.12, 0xb8c2cc, "alloy");
  b.box(0, 1.15, 32.3, 33.2, 0.025, 0.06, p.led, "lit");
  for (let x = -16; x <= 16; x += 2) b.box(x, 0.75, 32.3, 0.05, 0.9, 0.1, 0xb8c2cc, "alloy");
  b.box(0, -1.5, 32.55, 140, 3, 0.3, 0x464c56);
  b.box(0, -0.5, 32.72, 140, 0.05, 0.04, p.led, "lit");
  for (let x = -60; x <= 60; x += 3) b.box(x, -1.5, 32.72, 0.08, 2.8, 0.06, 0x3a3f48);
  for (const side of [-1, 1]) {
    for (let z = 0.8; z < 32; z += 1.6) {
      b.box(side * 14.3, 0.4, z, 0.16, 0.8, 0.16, STEEL, "alloy", 0, 0, true);
      b.box(side * 14.3, 0.83, z, 0.17, 0.06, 0.17, p.led, "lit", 0, 0, true);
    }
    for (const z of [3.2, 24.8]) {
      b.box(side * 15.2, 0.12, z, 0.36, 0.24, 0.36, STEEL, "alloy");
      b.rod(side * 15.2, 3, z, 0.07, 6, 0x4a5058);
      b.box(side * 14.7, 6, z, 1.1, 0.1, 0.24, STEEL, "alloy");
      b.box(side * 14.4, 5.92, z, 0.6, 0.04, 0.2, 0xfff4e0, "lit");
      b.glow(side * 14.4, 5.7, z, 2.2, 1.4, 0xffe8c8, 0.2);
      s.pool(side * 14.4, 6, z, -4.4);
    }
    // Back planters either side of the stairs, a glass guard and two machines.
    const cx = side * 9,
      w = 9.4;
    b.box(cx, 0.25, -0.8, w, 0.5, 1, GRANITE);
    b.box(cx, 0.52, -0.8, w + 0.06, 0.05, 1.06, 0x7a7c82);
    b.box(cx, 0.03, -0.28, w - 0.2, 0.02, 0.04, p.led, "lit");
    for (let x = 0.5; x < w; x += s.low ? 1.2 : 0.7) s.leaf(cx - w / 2 + x, 0.75, -0.8, 0.36, 0.34, 0.32, pick([0x2f5a44, 0x3a6a3a, 0x284a3e], x * 3 + side));
    b.box(side * 8.6, 0.55, -2.95, 11, 1.1, 0.03, 0xbfe0f0, "glass");
    b.box(side * 8.6, 1.12, -2.95, 11, 0.05, 0.08, STEEL, "alloy");
    vending(s, side * 9.2, -2.2, 0, side < 0 ? 0xd8dce2 : 0xc8202a, 1 + side);
    vending(s, side * 10.25, -2.2, 0, 0x2a6ad8, 4 + side);
  }
  for (const [x, z, w, h, d, c] of back) {
    s.skyline.add(x, 0, z, w, h, d, c, 0);
    s.skyline.add(x, h, z, w + 0.4, 0.7, d + 0.4, 0xbfe0f0, 2);
    s.skyline.add(x, 0, z + d / 2 + 0.05, w, 3.6, 0.1, 0xffd8a8, 2);
  }
}

// A secondary building: a lit shop under a few storeys and a blade sign.
type Fill = { z0: number; z1: number; top: number; color: number; trim: number; back: number; name: string; sub: string; bg: string; ink: string; neon: string };
function filler(s: Square, side: number, o: Fill, seed: number) {
  const w = o.z1 - o.z0,
    H = 3.9,
    f = shopFrame(s, side, (o.z0 + o.z1) / 2);
  storefront(f, w, H, { wall: 0x2a2826, back: o.back, floor: 0x3a3632, trim: o.trim, depth: 4.2 });
  upper(f, w, H, o.top, o.color, o.trim, seed, 0.1 + 0.1 * (seed % 3));
  const cols = Math.floor(w / 0.8) - 1;
  for (let r = 0; r < 3; r++) {
    f.box(0, 0.45 + r * 0.7, -3.85, w - 1.2, 0.04, 0.5, 0xe8e0d0);
    for (let i = 0; i < cols; i++) f.box(-w / 2 + 1 + i * 0.8, 0.66 + r * 0.7, -3.85, 0.46, 0.38, 0.32, pick(GOODS, i * 3 + r + seed));
  }
  f.box(-w / 4, 0.45, -1.8, 1.6, 0.9, 0.7, 0xe8e0d0);
  f.sign(0, H - 0.5, 0.25, w - 1.4, 0.76, board(o.bg, o.name, o.sub, o.ink), 512);
  if (o.top > H + 5) blade(f, -w / 2 + 0.9, H + 3, Math.min(4.2, o.top - H - 2), neonBlade(o.name.split(" ")[0]!, o.neon), 0xffffff);
}

// ---------------------------------------------------------------------------
// Moving parts in three instanced draws: solid bodies, lit window bands with
// riders, and emissive lamps. Each piece sets its own transform per frame.
type Kind = 0 | 1 | 2;
type Piece = { kind: Kind; color: T.Color; set: (t: number, o: T.Object3D) => void };
class Movers {
  private list: Piece[] = [];
  add(kind: Kind, color: number | T.Color, set: (t: number, o: T.Object3D) => void) {
    this.list.push({ kind, color: typeof color === "number" ? new T.Color(color) : color, set });
  }
  build(s: Square) {
    const made = ([solidMaterial, bandMaterial, () => new T.MeshBasicMaterial({ toneMapped: false })] as const).flatMap((make, k) => {
      const items = this.list.filter((p) => p.kind === k);
      if (!items.length) return [];
      const mesh = new T.InstancedMesh(new T.BoxGeometry(), make(), items.length);
      items.forEach((p, i) => mesh.setColorAt(i, p.color));
      mesh.frustumCulled = false;
      mesh.name = "north · movers";
      s.root.add(mesh);
      return [{ mesh, items }];
    });
    const o = new T.Object3D();
    const run = (t: number) => {
      for (const { mesh, items } of made) {
        items.forEach((p, i) => {
          o.position.set(0, 0, 0);
          o.rotation.set(0, 0, 0);
          o.scale.set(1, 1, 1);
          p.set(t, o);
          o.updateMatrix();
          mesh.setMatrixAt(i, o.matrix);
        });
        mesh.instanceMatrix.needsUpdate = true;
      }
    };
    run(0);
    s.tick(run);
  }
}

function solidMaterial() {
  return new T.ShaderMaterial({
    vertexShader: `
      varying vec3 wp,nW,col;
      void main(){
        vec4 w=modelMatrix*instanceMatrix*vec4(position,1.);
        wp=w.xyz; col=instanceColor;
        nW=normalize(mat3(modelMatrix)*mat3(instanceMatrix)*normal);
        gl_Position=projectionMatrix*viewMatrix*w;
      }`,
    fragmentShader: `
      varying vec3 wp,nW,col;
      ${HAZE}
      void main(){
        vec3 N=normalize(nW), V=normalize(cameraPosition-wp);
        float rim=pow(1.-max(dot(V,N),0.),3.);
        vec3 c=col*(vec3(.12,.15,.22)+.16*max(N.y,0.)+vec3(.3,.34,.42)*max(.4-N.y*.3,0.))+vec3(.25,.42,.6)*rim*.4;
        gl_FragColor=vec4(haze(c,distance(wp,cameraPosition)),1.);
        #include <colorspace_fragment>
      }`,
  });
}

// Carriage windows: panes every 1.55 m on the long faces, warm or cool by
// instance colour red, riders' silhouettes seeded by green.
function bandMaterial() {
  return new T.ShaderMaterial({
    vertexShader: `
      varying vec3 wp,lp,col; varying float len;
      void main(){
        vec4 w=modelMatrix*instanceMatrix*vec4(position,1.);
        wp=w.xyz; lp=position; col=instanceColor; len=length(instanceMatrix[0].xyz);
        gl_Position=projectionMatrix*viewMatrix*w;
      }`,
    fragmentShader: `
      varying vec3 wp,lp,col; varying float len;
      ${HASH}
      ${HAZE}
      void main(){
        float u=lp.x*len/1.55, cell=floor(u), f=fract(u);
        float h=hash(vec2(cell,col.g*97.));
        float pane=step(.14,f)*step(f,.86)*step(abs(lp.y),.36)*step(.49,abs(lp.z));
        vec3 light=mix(vec3(1.3,1.04,.72),vec3(.88,1.02,1.2),col.r)*(.8+.45*h);
        float rider=step(.42,h)*(1.-smoothstep(.09,.15,abs(f-.3-.4*hash(vec2(cell,3.1)))))*step(lp.y,.2);
        light*=1.-.78*rider;
        vec3 c=mix(vec3(.05,.055,.065),light,pane);
        gl_FragColor=vec4(haze(c,distance(wp,cameraPosition)),1.);
        #include <colorspace_fragment>
      }`,
  });
}

// An open polyline ridden at constant speed; past the last point a rider
// reappears at the first, so both ends must sit out of sight.
type Path = { pts: readonly XZ[]; acc: number[]; total: number; y: number; speed: number; phase: number };
function path(pts: readonly XZ[], y: number, speed: number, phase = 0): Path {
  const acc = [0];
  for (let i = 1; i < pts.length; i++) acc.push(acc[i - 1]! + Math.hypot(pts[i]![0] - pts[i - 1]![0], pts[i]![1] - pts[i - 1]![1]));
  return { pts, acc, total: acc[acc.length - 1]!, y, speed, phase };
}
// A box riding a path: a metres ahead of the rider's reference point, side
// to the left of travel.
function ride(p: Path, a: number, y: number, side: number, l: number, h: number, w: number) {
  return (t: number, o: T.Object3D) => {
    const d = T.MathUtils.euclideanModulo(p.phase + p.speed * t + a, p.total);
    let i = 0;
    while (i < p.acc.length - 2 && p.acc[i + 1]! <= d) i++;
    const [x0, z0] = p.pts[i]!,
      [x1, z1] = p.pts[i + 1]!;
    const seg = p.acc[i + 1]! - p.acc[i]!,
      f = (d - p.acc[i]!) / seg,
      dx = (x1 - x0) / seg,
      dz = (z1 - z0) / seg;
    o.position.set(x0 + (x1 - x0) * f + dz * side, p.y + y, z0 + (z1 - z0) * f - dx * side);
    o.rotation.set(0, Math.atan2(-dz, dx), 0);
    o.scale.set(l, h, w);
  };
}

function train(m: Movers, p: Path, cars: number, body: number, stripe: T.Color, cool: number) {
  const L = 19.5,
    gap = 0.6;
  for (let k = 0; k < cars; k++) {
    const a = -L / 2 - k * (L + gap);
    m.add(0, body, ride(p, a, 1.95, 0, L, 2.5, 2.9));
    m.add(0, 0x3a3e46, ride(p, a, 3.32, 0, L - 0.6, 0.25, 2.4));
    m.add(0, 0x16181c, ride(p, a, 0.45, 0, L - 2.4, 0.6, 2.4));
    m.add(1, new T.Color(cool, ((k * 0.37 + p.phase * 0.01) % 1) + 0.01, 0), ride(p, a, 2.25, 0, L - 0.6, 1, 2.94));
    m.add(2, stripe, ride(p, a, 1.3, 0, L - 0.2, 0.16, 2.96));
    if (k % 2 === 0) {
      m.add(0, 0x2a2c30, ride(p, a + 3, 4.35, 0, 0.05, 1.4, 0.05));
      m.add(0, 0x2a2c30, ride(p, a + 3, 5.07, 0, 0.3, 0.05, 1.5));
    }
  }
  const rear = -cars * (L + gap) + gap;
  for (const e of [-0.95, 0.95]) {
    m.add(2, new T.Color(3.2, 3, 2.6), ride(p, 0.02, 1.25, e, 0.06, 0.2, 0.34));
    m.add(2, new T.Color(3, 0.2, 0.15), ride(p, rear - 0.02, 1.25, e, 0.06, 0.2, 0.3));
  }
  m.add(2, new T.Color(2.4, 1.3, 0.3), ride(p, 0.03, 2.9, 0, 0.04, 0.3, 1.6));
}

function car(m: Movers, p: Path, paint: number) {
  m.add(0, paint, ride(p, 0, 0.55, 0, 4.3, 0.7, 1.75));
  m.add(0, 0x1a2432, ride(p, -0.3, 1.15, 0, 2.3, 0.55, 1.6));
  for (const e of [-0.62, 0.62]) {
    m.add(2, new T.Color(3.2, 3.1, 2.7), ride(p, 2.16, 0.62, e, 0.05, 0.12, 0.3));
    m.add(2, new T.Color(3, 0.25, 0.2), ride(p, -2.16, 0.66, e, 0.05, 0.1, 0.28));
  }
}
function traffic(s: Square, m: Movers, routes: readonly (readonly XZ[])[], speeds: readonly number[]) {
  const paints = [0x101216, 0xe8ecf0, 0x1a2a4a, 0x8a9098, 0xb81a2a, 0x2a2e36, 0x2a6a4a];
  routes.forEach((pts, r) => {
    const n = s.low ? 1 : 2,
      base = path(pts, LOW, speeds[r % speeds.length]!);
    for (let i = 0; i < n; i++) car(m, { ...base, phase: (i / n) * base.total + r * 17 }, pick(paints, r * 3 + i));
  });
}

// A distant tower in the skyline batch with a lit crown and a pulsing beacon.
function tower(s: Square, x: number, z: number, w: number, d: number, h: number, color: number, style = 0) {
  const k = s.skyline;
  k.add(x, LOW, z, w, h, d, color, style);
  k.add(x, LOW + h, z, w + 0.4, 0.8, d + 0.4, 0xcfe8ff, 2);
  k.add(x, LOW + h + 0.8, z, w * 0.55, 4, d * 0.55, 0x262c38, 1);
  if (h > 90) {
    const light = s.kit.glow(x, LOW + h + 5.6, z, 2, 2, 0xff3030, 0.9);
    s.tick((t) => {
      light.material.opacity = Math.max(0, Math.sin(t * 2.4 + x)) ** 6 * 0.9;
    });
  }
}

// ===========================================================================
// E01 Shinjuku-nishiguchi: a clock plaza between a camera store and an
// izakaya, looking out at a brick railway viaduct with lit trains and
// lantern-lit stalls in its arches.
const E01: Stop = { code: "E01", ja: "新宿西口", en: "Shinjuku-nishiguchi", led: 0xffc070 };

const ROMAN = ["XII", "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI"];
const dial: Draw = (g, h) => {
  const c = h / 2;
  disc(g, 500, c, 490, "#2a2016");
  disc(g, 500, c, 452, "#f6ecd2");
  g.strokeStyle = "#2a2016";
  for (let i = 0; i < 60; i++) {
    const a = (i / 60) * TAU,
      r0 = i % 5 ? 420 : 395;
    g.lineWidth = i % 5 ? 6 : 14;
    g.beginPath();
    g.moveTo(500 + Math.sin(a) * r0, c - Math.cos(a) * r0);
    g.lineTo(500 + Math.sin(a) * 440, c - Math.cos(a) * 440);
    g.stroke();
  }
  ROMAN.forEach((n, i) => text(g, n, 500 + Math.sin((i / 12) * TAU) * 330, c - Math.cos((i / 12) * TAU) * 330, 74, "#2a2016", { serif: true }));
  text(g, "西口大時計", 500, c + 170, 54, "#8a1a3a", { serif: true });
};

function clockPlaza(s: Square, m: Movers) {
  const b = s.kit,
    zc = 14,
    stone = 0x8a7a68,
    trim = 0xb8a888;
  b.box(0, 0.2, zc, 7.2, 0.4, 10, GRANITE);
  b.box(0, 0.415, zc, 7.24, 0.03, 10.04, 0x8a8478);
  for (const e of [-1, 1]) {
    b.box(e * 3.61, 0.08, zc, 0.02, 0.04, 9.8, 0xffc070, "lit");
    b.box(0, 0.08, zc + e * 5.01, 7, 0.04, 0.02, 0xffc070, "lit");
  }
  // Flower beds at the corners and timber benches on the long sides.
  for (const ex of [-1, 1])
    for (const ez of [-1, 1]) {
      const x = ex * 2.3,
        z = zc + ez * 3.5;
      b.box(x, 0.6, z, 2, 0.4, 2.2, 0x3a3430);
      for (let i = 0; i < (s.low ? 3 : 6); i++) {
        s.leaf(x - 0.6 + (i % 3) * 0.6, 0.95, z - 0.45 + Math.floor(i / 3) * 0.9, 0.42, 0.3, 0.42, pick([0x2f5a3a, 0x3a6a3a], i));
        b.box(x - 0.6 + (i % 3) * 0.6, 1.12, z - 0.45 + Math.floor(i / 3) * 0.9, 0.14, 0.1, 0.14, pick([0xe85a4a, 0xf0c040, 0xf4e8f0], i + ex), "lit", 0, 0, true);
      }
    }
  for (const e of [-1, 1]) {
    b.box(e * 3.1, 0.66, zc, 0.5, 0.06, 2.4, 0x8a5a36);
    b.box(e * 3.1, 0.52, zc, 0.4, 0.22, 2.2, 0x3a3430);
  }
  // The tower: pedestal, fluted shaft with lit slots, clock head and lantern.
  b.box(0, 0.9, zc, 2.4, 1, 2.4, 0x6a625a);
  b.box(0, 1.45, zc, 2.6, 0.1, 2.6, trim, "alloy");
  b.box(0, 4.95, zc, 1.5, 6.9, 1.5, stone);
  for (const ex of [-1, 1]) for (const ez of [-1, 1]) b.box(ex * 0.78, 4.95, zc + ez * 0.78, 0.18, 6.9, 0.18, trim, "alloy");
  for (let k = 0; k < 4; k++) {
    const ry = (k * Math.PI) / 2,
      nx = Math.sin(ry),
      nz = Math.cos(ry),
      rx = Math.cos(ry),
      rz = -Math.sin(ry);
    for (const e of [-0.3, 0, 0.3]) b.box(nx * 0.76 + rx * e, 4.6, zc + nz * 0.76 + rz * e, 0.08, 5, 0.08, 0xffd090, "lit");
    // Dial in front of its bezel, a glow and three hands turning in local time.
    const C: V3 = [nx * 1.15, 9.4, zc + nz * 1.15];
    b.box(nx * 1.11, 9.4, zc + nz * 1.11, 1.9, 0.06, 1.9, 0xc8a060, "alloy", 0, ry, true, Math.PI / 2);
    s.sign(C[0], 9.4, C[2], 1.72, 1.72, ry, dial, 256);
    b.glow(C[0] + nx * 0.5, 9.4, C[2] + nz * 0.5, 3.4, 3.4, 0xffd8a0, 0.2);
    const hand = (L: number, w: number, dz: number, color: number | T.Color, angle: (t: number) => number) =>
      m.add(2, color, (t, o) => {
        const a = angle(t),
          off = L * 0.4;
        o.position.set(C[0] + nx * dz + rx * Math.sin(a) * off, 9.4 + Math.cos(a) * off, C[2] + nz * dz + rz * Math.sin(a) * off);
        o.rotation.set(0, ry, -a);
        o.scale.set(w, L, 0.02);
      });
    const sec = (t: number) => 21 * 3600 + 47 * 60 + 20 + t;
    hand(0.5, 0.07, 0.03, 0x14110c, (t) => (TAU * ((sec(t) / 3600) % 12)) / 12);
    hand(0.74, 0.05, 0.05, 0x14110c, (t) => (TAU * ((sec(t) / 60) % 60)) / 60);
    hand(0.78, 0.018, 0.07, new T.Color(0.8, 0.05, 0.04), (t) => (TAU * Math.floor(sec(t) % 60)) / 60);
  }
  b.box(0, 9.4, zc, 2.2, 2, 2.2, 0x3a3430);
  b.box(0, 10.5, zc, 2.5, 0.2, 2.5, trim, "alloy");
  b.box(0, 10.9, zc, 1.8, 0.6, 1.8, stone);
  b.box(0, 11.6, zc, 1, 0.8, 1, 0xffe2a8, "lit");
  for (const ex of [-1, 1]) for (const ez of [-1, 1]) b.box(ex * 0.5, 11.6, zc + ez * 0.5, 0.08, 0.8, 0.08, trim, "alloy");
  b.box(0, 12.08, zc, 1.3, 0.16, 1.3, trim, "alloy");
  b.rod(0, 12.9, zc, 0.04, 1.6, 0xc8a060);
  b.glow(0, 11.6, zc, 3, 3, 0xffd8a0, 0.45);
  s.pool(0, 9, zc, -6);
  b.box(0, 0.24, 8.99, 1.8, 0.2, 0.02, 0xb08a3a, "alloy");
  s.sign(0, 0.24, 8.976, 1.7, 0.16, Math.PI, (g, h) => {
    fill(g, "#2a2418", 0, 0, 1000, h);
    text(g, "大時計広場  ·  CLOCK PLAZA  ·  新宿西口", 500, h * 0.55, h * 0.6, "#e8d098", { max: 940 });
  }, 256);
}

// A small camera on a shelf: body, lens barrel and a silver dial.
function camera(f: Frame, u: number, y: number, v: number, k: number) {
  f.box(u, y + 0.07 * k, v, 0.2 * k, 0.13 * k, 0.1 * k, 0x16181c);
  f.disc(u, y + 0.065 * k, v + 0.08 * k, 0.045 * k, 0.09 * k, 0x2a2e36, "alloy");
  f.box(u + 0.05 * k, y + 0.15 * k, v, 0.04 * k, 0.03 * k, 0.04 * k, 0xc8ccd2, "alloy", true);
}

// West hero: 光画堂カメラ, a bright camera store with a giant lens on its face,
// lit shelves of bodies, glass counters and a chaser of bulbs round the fascia.
function cameraShop(s: Square, m: Movers) {
  const f = shopFrame(s, -1, 13),
    w = 12,
    H = 4.4;
  storefront(f, w, H, { wall: 0xd8dce2, back: 0x9aa6b4, floor: 0x9a9ca2, trim: 0x16181c, depth: 4.6 });
  upper(f, w, H, 21, 0x3a4250, 0x8a929c, 3, 0.1);
  const per = s.low ? 8 : 13;
  for (let r = 0; r < 4; r++) {
    const y = 0.7 + r * 0.6;
    f.box(0, y - 0.03, -4.3, w - 1, 0.04, 0.5, 0xf4f6f8, "lit");
    for (let i = 0; i < per; i++) camera(f, -w / 2 + 1 + (i * (w - 2)) / (per - 1), y, -4.25, 0.9 + 0.2 * ((i + r) % 2));
  }
  for (const u of [-2.6, 2.6]) {
    f.box(u, 0.5, -2.2, 3.2, 1, 0.8, 0x2a2e36);
    f.box(u, 0.95, -2.2, 3.1, 0.04, 0.7, 0xeef4ff, "lit");
    f.box(u, 1.02, -2.2, 3.3, 0.04, 0.9, 0xd8f0ff, "glass");
    for (let i = 0; i < 4; i++) camera(f, u - 1.2 + i * 0.8, 1.04, -2.2, 1.2);
  }
  figure(s, f.P(-2.6, -3), 0, f.ry, 0x1a2a4a, { arms: true });
  figure(s, f.P(2.6, -1.35), 0, f.ry + Math.PI, 0x8a3a2a, { arms: true, hair: 0x3a2418 });
  figure(s, f.P(0.6, -1.0), 0, f.ry + Math.PI * 0.8, 0xd8d0c0, { k: 0.95 });
  // Window plinths with oversized lenses and price cards.
  for (const u of [-4.3, 4.3]) {
    f.box(u, 0.4, -0.7, 2, 0.8, 0.9, 0xf4f6f8);
    f.disc(u - 0.4, 1.05, -0.7, 0.22, 0.5, 0x1a1c20, "alloy");
    f.disc(u - 0.4, 1.05, -0.44, 0.17, 0.02, 0x2a4a9a, "lit");
    camera(f, u + 0.5, 0.8, -0.7, 2.2);
    f.sign(u, 0.6, -0.24, 1.2, 0.24, (g, h) => {
      fill(g, "#ffffff", 0, 0, 1000, h);
      text(g, "中古 ¥38,000〜", 500, h * 0.55, h * 0.62, "#c8102e", { weight: 900 });
    }, 256);
  }
  f.sign(0, H - 0.5, 0.25, w - 1.4, 0.7, board("#0e0e12", "光画堂カメラ", "KŌGADŌ CAMERA · 中古・新品・修理", "#ffffff", { accent: "#e8102e" }), 1024);
  // Chaser bulbs above and below the fascia sign.
  const step = s.low ? 0.5 : 0.3,
    n = Math.floor((w - 0.4) / step);
  for (const y of [H - 0.06, H - 0.94])
    for (let i = 0; i < n; i++) {
      const [x, z] = f.P(-(w - 0.4) / 2 + (i + 0.5) * step, 0.27);
      m.add(2, new T.Color(3, 2.3, 1.1), (t, o) => {
        o.position.set(x, y, z);
        o.scale.setScalar((i + Math.floor(t * 7)) % 3 ? 0.07 : 0.001);
      });
    }
  // The giant lens and a vertical banner on the upper storeys.
  const lu = -2.4,
    ly = 11;
  f.disc(lu, ly, 0.35, 2.3, 0.7, 0x16181c, "alloy");
  f.disc(lu, ly, 0.72, 2.0, 0.06, 0xc8ccd2, "alloy");
  f.disc(lu, ly, 0.75, 1.7, 0.04, 0x1a3a7a, "lit");
  f.disc(lu, ly, 0.78, 1.05, 0.04, 0x0a1430);
  f.disc(lu - 0.55, ly + 0.55, 0.8, 0.28, 0.02, 0xbfd8ff, "lit");
  f.glow(lu, ly, 1.2, 6, 6, 0x5a8aff, 0.16);
  f.box(3.9, 11.6, 0.18, 1.7, 11, 0.3, 0x0e0e12);
  f.sign(3.9, 11.6, 0.34, 1.6, 10.8, (g, h) => {
    fill(g, "#e8102e", 0, 0, 1000, h);
    fill(g, "#ffffff", 60, 60, 880, h - 120);
    down(g, "カメラ・レンズ・時計", 500, 420, (h - 700) / 9, 640, "#e8102e", { weight: 900 });
  }, 128);
  f.box(0, 22.6, -3, 10, 3, 0.3, 0x1a1a1e);
  for (const u of [-3.5, 0, 3.5]) f.box(u, 21.6, -3.6, 0.14, 1.2, 1.2, STEEL, "alloy");
  f.sign(0, 22.6, -2.83, 9.6, 2.7, (g, h) => {
    const gr = g.createLinearGradient(0, 0, 1000, 0);
    gr.addColorStop(0, "#0a1a3a");
    gr.addColorStop(1, "#5a1a6a");
    g.fillStyle = gr;
    g.fillRect(0, 0, 1000, h);
    disc(g, 840, h / 2, h * 0.36, "#ffcf5a");
    disc(g, 840, h / 2, h * 0.2, "#1a1a1e");
    text(g, "夜を撮ろう。", 60, h * 0.38, h * 0.3, "#ffffff", { align: "left", serif: true });
    text(g, "NEO FILM 400  ·  ネオフィルム", 60, h * 0.74, h * 0.14, "#ffcf5a", { align: "left" });
  }, 512);
}

// East hero: 居酒屋 とり蔵, timber and tile, lattice, red lanterns, a split
// curtain at the door and a full counter inside.
function izakaya(s: Square) {
  const f = shopFrame(s, 1, 13),
    w = 12,
    H = 3.6,
    top = 8.2,
    wood = 0x3a2618;
  storefront(f, w, H, { wall: 0x4a3020, back: 0x8a5428, floor: 0x4a3426, trim: 0x22160e, glass: 0xe8c890, depth: 4.2 });
  f.box(0, (H + top) / 2, -4.5, w, top - H, 9, 0x5a4030);
  for (let i = 0; i < 4; i++) {
    const u = -4.2 + i * 2.8,
      y = H + 2.2;
    f.box(u, y, 0.04, 2, 1.4, 0.06, wood);
    f.box(u, y, 0.08, 1.8, 1.2, 0.02, i === 2 ? 0x5a4a3a : 0xe8c890, i === 2 ? "paint" : "lit");
    for (const e of [-0.45, 0, 0.45]) f.box(u + e, y, 0.1, 0.03, 1.2, 0.02, wood);
    f.box(u, y, 0.1, 1.8, 0.03, 0.02, wood);
  }
  roof(f, w, top, 0x2a2c32);
  f.box(0, H + 0.25, 0.75, w + 0.2, 0.1, 1.5, 0x2a2c32, "paint", false, 0.22);
  for (let u = -w / 2 + 0.6; u < w / 2 - 0.5; u += s.low ? 0.22 : 0.14) if (Math.abs(u) > 1.5) f.box(u, 1.45, 0.17, 0.035, 2.3, 0.035, wood);
  for (const u of [-4.6, -2.3, 2.3, 4.6]) chochin(f, u, 2.45, 0.6, u < 0 ? "やきとり" : "酒");
  f.sign(0, 2.6, 0.3, 2.4, 0.9, noren("とり蔵", "#1f2a48"), 256);
  f.sign(0, 3.35, 0.25, 4, 0.4, board("#22160e", "炭火焼鳥・地酒", "SINCE 1968", "#f0d8a8", { serif: true }), 512);
  f.box(0, H + 0.95, 0.08, 5, 0.8, 0.1, 0x6a4a2a);
  f.sign(0, H + 0.95, 0.135, 4.8, 0.7, (g, h) => {
    fill(g, "#6a4a2a", 0, 0, 1000, h);
    text(g, "居酒屋 とり蔵", 500, h * 0.52, h * 0.7, "#f4e4c0", { serif: true, weight: 800 });
  }, 512);
  for (const u of [-2.2, 2.2]) {
    f.box(u, H + 1.55, 0.3, 0.12, 0.12, 0.5, 0x1a1a1a);
    f.glow(u, H + 1.2, 0.5, 1.6, 1.2, 0xffd8a0, 0.2);
  }
  // Counter, stools, regulars and the master at the grill.
  f.box(0, 0.52, -2.4, 8, 1.04, 0.55, wood);
  f.box(0, 1.07, -2.4, 8.2, 0.06, 0.7, 0xc8a070);
  for (const u of [-3, -1.5, 0, 1.5, 3]) f.box(u, 0.36, -1.7, 0.34, 0.72, 0.34, 0x8a2a1a, "paint", true);
  [-3, -1.5, 1.5].forEach((u, i) => figure(s, f.P(u, -1.75), 0, f.ry + Math.PI, pick([0x2a3a5a, 0xd8d0c0, 0x5a2a2a], i), { sit: 0.72, arms: true }));
  figure(s, f.P(0.5, -3.2), 0, f.ry, 0xf0ece4, { arms: true, hair: 0xf4f4f4 });
  for (let i = 0; i < 6; i++) f.box(-2.5 + i, 1.15, -2.45, 0.1, 0.12, 0.1, pick([0xf4f0e8, 0x8a5a2a], i), "paint", true);
  for (let r = 0; r < 2; r++)
    for (let i = 0; i < (s.low ? 8 : 16); i++)
      f.box(-3.8 + i * (7.6 / ((s.low ? 8 : 16) - 1)), 1.45 + r * 0.55, -4.05, 0.12, 0.34, 0.12, pick([0x2a5a2a, 0x5a3a1a, 0x1a2a4a, 0xe8e4d8], i + r), "paint", true);
  f.sign(0, 2.3, -4.08, 6.5, 0.5, slips(["ねぎま|180", "つくね|200", "皮|160", "レバー|180", "冷奴|300", "生ビール|550", "熱燗|480", "梅酒|450"], "#f4ead4", "#1a120c"), 512);
  f.glow(0.5, 1.6, -3, 1.6, 2.2, 0xffa060, 0.25);
  // Crates and a chalk board on the pavement.
  for (let k = 0; k < 3; k++) f.box(-5.3, 0.17 + k * 0.33, 0.7, 0.45, 0.32, 0.35, 0xd8a020);
  f.box(5.3, 0.55, 0.9, 0.6, 1.1, 0.06, 0x2a2018, "paint", false, -0.12);
  f.sign(5.3, 0.6, 0.97, 0.5, 0.8, (g, h) => {
    fill(g, "#1e2a22", 0, 0, 1000, h);
    text(g, "本日の", 500, h * 0.14, 150, "#f4f0e0", { serif: true });
    text(g, "おすすめ", 500, h * 0.3, 150, "#f4f0e0", { serif: true });
    down(g, "手羽先", 330, h * 0.5, 170, 150, "#ffd890");
    down(g, "銀杏", 680, h * 0.5, 170, 150, "#ffb0b0");
  }, 128);
}

// The railway: brick arches carrying a steel girder deck, two tracks under
// catenary and lantern-lit stalls in the central arches.
function railway(s: Square, m: Movers) {
  const b = s.kit,
    zc = 52,
    front = zc - 3.7,
    deck = 6.2;
  for (let x = -104; x <= 104; x += 8) b.box(x, (LOW + 4.8) / 2, zc, 1.4, 4.8 - LOW, 7.4, BRICK);
  const stalls = ["やきとり 鳥平", "もつ煮 はなび", "立ち飲み 角", "おでん 灯", "串焼 ひばり", "ラーメン 夜汽車", "焼酎 縁", "餃子 一番星"];
  for (let i = 0; i < 26; i++) {
    const xm = -100 + i * 8;
    b.box(xm, 4, zc, 6.6, 1.6, 7.4, BRICK);
    for (const e of [-1, 1]) {
      b.box(xm + e * 2.9, 2.8, zc, 0.8, 0.8, 7.4, BRICK);
      b.box(xm + e * 2.3, 3.05, zc, 0.6, 0.4, 7.4, BRICK);
    }
    const k = Math.round((xm + 28) / 8);
    if (Math.abs(xm) < 34 && k >= 0 && k < stalls.length) {
      const name = stalls[k]!;
      b.box(xm, LOW + 1.7, zc - 1.4, 6.6, 3.4, 0.1, pick([0x9a6030, 0x8a4a28, 0xa87038], k), "lit");
      b.box(xm, LOW + 0.5, zc - 2.6, 5.2, 1, 0.6, 0x5a3a24);
      b.box(xm, LOW + 1.03, zc - 2.6, 5.4, 0.06, 0.7, 0xc8a070);
      b.box(xm, 3.16, front + 0.06, 5, 0.04, 0.1, 0xffc070, "lit");
      const f = frame(s, xm, front, Math.PI);
      figure(s, [xm - 1.2, zc - 1.9], LOW, Math.PI, 0xf0ece4, { arms: true });
      for (const [j, u] of [-0.6, 1.4].entries()) {
        f.box(-u, LOW + 0.35, -0.3, 0.36, 0.7, 0.36, 0x8a2a1a, "paint", true);
        if ((k + j) % 3) figure(s, [xm + u, zc - 3.4], LOW, 0, pick([0x2a3a5a, 0x5a5a5a, 0x6a2a2a, 0xc8c0b0], k + j), { sit: 0.7, arms: true });
      }
      for (const e of [-2.6, 2.6]) chochin(f, e, LOW + 2.65, 0.2, name.split(" ")[0]!.slice(0, 4));
      f.sign(0, LOW + 2.55, 0.06, 3, 0.8, noren(name.split(" ")[1]!, pick(["#1f2a48", "#5a1a1a", "#1a3a2a"], k)), 256);
      f.sign(0, 4, 0.03, 4.6, 0.7, board("#1a120c", name, "ガード下", "#ffe0b0", { serif: true }), 512);
      f.glow(-1.2, LOW + 1.8, 0.8, 1.6, 2, 0xffa060, 0.22);
    } else {
      b.box(xm, (LOW + 3.2) / 2, zc - 1.5, 6.6, 6.2, 0.3, 0x4a2a22);
      b.box(xm, LOW + 1.3, zc - 1.67, 3.4, 2.6, 0.04, 0x5a5e66, "alloy");
    }
  }
  s.pool(-14, LOW + 3, front - 1.5, -9);
  s.pool(14, LOW + 3, front - 1.5, -9);
  // Girder, stiffeners, ballast, rails, parapets and catenary.
  b.box(0, 5.4, zc, 220, 1.2, 7.8, 0x3c424c, "alloy");
  for (let x = -60; x <= 60; x += 2.5) b.box(x, 5.4, zc - 3.93, 0.12, 1.1, 0.06, STEEL, "alloy");
  b.box(0, 4.82, zc - 3.93, 220, 0.06, 0.08, 0x8a929c, "alloy");
  b.box(0, 6.1, zc, 220, 0.2, 7.2, 0x2a2826);
  for (const z of [-1.92, -0.48, 0.48, 1.92]) b.box(0, 6.28, zc + z, 220, 0.16, 0.08, 0x8a8e94, "alloy");
  for (const e of [-1, 1]) b.box(0, 6.6, zc + e * 3.75, 220, 0.8, 0.2, 0x4a5058);
  for (let x = -100; x <= 100; x += 20) {
    for (const e of [-1, 1]) b.box(x, deck + 3.3, zc + e * 3.95, 0.22, 6.6, 0.22, STEEL, "alloy");
    b.box(x, deck + 6.4, zc, 0.18, 0.25, 8.2, STEEL, "alloy");
  }
  for (const e of [-1.2, 1.2]) {
    b.box(0, deck + 5.1, zc + e, 220, 0.03, 0.03, 0x1a1c20);
    b.box(0, deck + 5.8, zc + e, 220, 0.03, 0.03, 0x1a1c20);
  }
  b.box(0, 5.4, zc - 3.95, 7.2, 0.9, 0.04, 0x1a2230);
  s.sign(0, 5.4, zc - 3.98, 7, 0.8, Math.PI, board("#1a2230", "西口ガード下横丁", "GADO-SHITA ALLEY", "#ffffff", { accent: "#ff9a3a" }), 768);
  // Two trains, one each way, out of sight at both ends behind the shops.
  train(m, path([[-180, zc - 1.2], [180, zc - 1.2]], deck, 15, 0), s.low ? 5 : 8, 0xb8bcc4, new T.Color(2.6, 0.9, 0.2), 0);
  train(m, path([[180, zc + 1.2], [-180, zc + 1.2]], deck, 13, 150), s.low ? 5 : 8, 0xc8ccd0, new T.Color(0.2, 1.8, 1.6), 0.8);
  // Nishi-shinjuku towers beyond the line, mid-rise blocks in between.
  for (const [x, z, w, d, h, c, st] of [
    [-34, 72, 22, 14, 26, 0x3a4252, 0],
    [30, 74, 24, 14, 32, 0x343c4c, 0],
    [-44, 100, 22, 20, 96, 0x3a4658, 0],
    [-14, 124, 18, 18, 134, 0x2e3a4c, 4],
    [16, 112, 20, 22, 118, 0x384456, 0],
    [46, 102, 18, 20, 84, 0x404a5a, 3],
    [-72, 132, 24, 22, 70, 0x323c4c, 0],
    [74, 136, 22, 22, 104, 0x2e3848, 0],
    [2, 176, 30, 24, 150, 0x343e50, 0],
  ] as const)
    tower(s, x, z, w, d, h, c, st);
  for (const x of [-22, 22]) lampE28(s, x, 34.6, LOW, 7);
}

export function shinjukuNishiguchi(s: Square) {
  const m = new Movers();
  entrance(s, E01);
  edges(s, E01, [
    [-12, -12, 16, 22, 14, 0x2e3644],
    [12, -14, 16, 30, 14, 0x323a48],
    [-30, -18, 14, 46, 16, 0x2a3240],
    [30, -20, 14, 58, 16, 0x2e3644],
  ]);
  clockPlaza(s, m);
  cameraShop(s, m);
  izakaya(s);
  filler(s, -1, { z0: -2, z1: 7, top: 16, color: 0x4a4e58, trim: 0x8a929c, back: 0xd8d8c8, name: "薬 ひかり堂", sub: "DRUG · COSMETICS", bg: "#f4e01a", ink: "#c8102e", neon: "#ffe01a" }, 1);
  filler(s, -1, { z0: 19, z1: 32.4, top: 24, color: 0x3a3e48, trim: 0x6a7280, back: 0xc8a070, name: "ラーメン 西口軒", sub: "RAMEN · 24H", bg: "#c8102e", ink: "#fff4e0", neon: "#ff5a3a" }, 2);
  filler(s, 1, { z0: -2, z1: 7, top: 12, color: 0x6a5040, trim: 0xc8b090, back: 0xb88a58, name: "喫茶 時計台", sub: "COFFEE SINCE 1972", bg: "#3a2418", ink: "#f0d8a8", neon: "#ffb05a" }, 3);
  filler(s, 1, { z0: 19, z1: 32.4, top: 26, color: 0x2e3240, trim: 0x8a7aa8, back: 0x9a6ac8, name: "カラオケ 星の声", sub: "KARAOKE · 2F–6F", bg: "#5a1a8a", ink: "#ffe8ff", neon: "#d05aff" }, 4);
  railway(s, m);
  traffic(s, m, [
    [[-95, 37.6], [95, 37.6]],
    [[-95, 39.6], [95, 39.6]],
    [[95, 42.4], [-95, 42.4]],
    [[95, 44.4], [-95, 44.4]],
  ], [11, 8.5, 9, 12]);
  for (const side of [-1, 1]) for (const [x, z] of [[36, 10], [38, 28]] as const) tower(s, side * x, z, 14, 16, 40 + z, 0x343c4a, z > 20 ? 3 : 0);
  m.build(s);
  s.walk([[-11, 5.5], [11, 5.5], [11.4, 27.4], [-11.4, 27.4]], s.low ? 4 : 7, 0, 1.3);
  for (const side of [-1, 1]) s.walk([[side * 2, 1.6], [side * 12, 6.5], [side * 12.4, 29], [side * 5.2, 29], [side * 4.8, 8]], s.low ? 2 : 3, 0, 1.25);
  s.walk([[-50, 33.6], [50, 33.6], [50, 34.2], [-50, 34.2]], s.low ? 2 : 4, LOW, 1.3);
  s.walk([[-40, 46.6], [40, 46.6], [40, 47.4], [-40, 47.4]], s.low ? 2 : 4, LOW, 1.1);
}

// ===========================================================================
// E02 Higashi-shinjuku: a garden of light pillars between a late-night diner
// and a music shop, looking up a neon avenue through a lit gateway.
const E02: Stop = { code: "E02", ja: "東新宿", en: "Higashi-shinjuku", led: 0x5ae8ff };

function pillarMaterial(time: { value: number }) {
  return new T.ShaderMaterial({
    uniforms: { time },
    vertexShader: `
      varying vec3 wp,nW,col; varying float y,len;
      void main(){
        vec4 w=modelMatrix*instanceMatrix*vec4(position,1.);
        wp=w.xyz; col=instanceColor; y=position.y+.5; len=length(instanceMatrix[1].xyz);
        nW=normalize(mat3(modelMatrix)*mat3(instanceMatrix)*normal);
        gl_Position=projectionMatrix*viewMatrix*w;
      }`,
    fragmentShader: `
      uniform float time;
      varying vec3 wp,nW,col; varying float y,len;
      ${HAZE}
      void main(){
        float fres=1.-abs(dot(normalize(nW),normalize(cameraPosition-wp)));
        vec3 hue=mix(vec3(.3,.95,1.35),vec3(1.2,.42,1.25),col.g);
        float pulse=pow(fract(y*len*.16-time*.3+col.r),12.);
        float cap=smoothstep(.985,1.,y);
        vec3 c=hue*(.35+.5*y+2.4*pulse+2.*cap)*(.85+.15*sin(time*1.1+col.r*17.))+vec3(.5,.7,1.)*fres*.35;
        gl_FragColor=vec4(haze(c,distance(wp,cameraPosition)),1.);
        #include <colorspace_fragment>
      }`,
  });
}

function lightGarden(s: Square) {
  const b = s.kit,
    zc = 14;
  b.box(0, 0.15, zc, 7.2, 0.3, 10, 0x1a1c22);
  b.box(0, 0.31, zc, 6.8, 0.02, 9.6, 0x2a2c30);
  for (const e of [-1, 1]) {
    b.box(e * 3.5, 0.31, zc, 0.04, 0.02, 9.6, 0x5ae8ff, "lit");
    b.box(0, 0.31, zc + e * 4.9, 6.8, 0.02, 0.04, 0x9a6aff, "lit");
  }
  const cols = s.low ? 3 : 4,
    rows = s.low ? 5 : 7,
    list: { x: number; z: number; h: number; r: number }[] = [];
  for (let i = 0; i < cols; i++)
    for (let j = 0; j < rows; j++) {
      const x = (i - (cols - 1) / 2) * (6 / cols) + 0.25 * Math.sin(i * 3.1 + j * 1.7),
        z = zc + (j - (rows - 1) / 2) * (8.6 / rows) + 0.25 * Math.cos(i * 2.3 + j),
        d = Math.hypot(x / 3, (z - zc) / 4.5);
      list.push({ x, z, h: 1.6 + 5.2 * (1 - d) * (0.75 + 0.25 * Math.sin(i * 5.3 + j * 2.9)), r: 0.08 + 0.05 * ((i + j) % 2) });
    }
  const mesh = new T.InstancedMesh(new T.CylinderGeometry(1, 1, 1, 14), pillarMaterial(s.time), list.length);
  const o = new T.Object3D();
  list.forEach((p, i) => {
    o.position.set(p.x, 0.32 + p.h / 2, p.z);
    o.scale.set(p.r, p.h, p.r);
    o.updateMatrix();
    mesh.setMatrixAt(i, o.matrix);
    mesh.setColorAt(i, new T.Color((i * 0.137) % 1, (i % 3) / 2, 0));
    b.box(p.x, 0.36, p.z, p.r * 2 + 0.12, 0.08, p.r * 2 + 0.12, 0x3a3e46, "alloy", 0, 0, true);
  });
  mesh.name = "north · light pillars";
  s.root.add(mesh);
  for (const [y, c] of [[2.5, 0x5ae8ff], [5, 0xb87aff]] as const) b.glow(0, y, zc, 8, 5, c, 0.14);
  s.pool(0, 4, zc, 6);
  b.box(0, 0.2, 8.99, 1.8, 0.2, 0.02, 0x3a3e46, "alloy");
  s.sign(0, 0.2, 8.976, 1.7, 0.16, Math.PI, (g, h) => {
    fill(g, "#0c0e16", 0, 0, 1000, h);
    text(g, "光の庭  ·  GARDEN OF LIGHT  ·  東新宿", 500, h * 0.55, h * 0.6, "#bff6ff", { glow: "#5ae8ff", max: 940 });
  }, 256);
}

// West hero: 深夜食堂 ともしび, an old two-storey timber diner squeezed
// between taller blocks: a U of counter, regulars, steam and a menu of slips.
function nightDiner(s: Square) {
  const f = shopFrame(s, -1, 13),
    w = 10,
    H = 3.4,
    top = 7.4,
    wood = 0x4a3424;
  storefront(f, w, H, { wall: 0x5a4434, back: 0x9a6a3a, floor: 0x5a4a3a, trim: 0x2a1c12, glass: 0xf0d8a8, depth: 4 });
  f.box(0, (H + top) / 2, -4.5, w, top - H, 9, 0x6a5a48);
  for (const [u, on] of [[-2.6, true], [2.6, false]] as const) {
    f.box(u, H + 2, 0.04, 2.4, 1.5, 0.06, wood);
    f.box(u, H + 2, 0.08, 2.2, 1.3, 0.02, on ? 0xe8c890 : 0x3a4048, on ? "lit" : "paint");
    f.box(u, H + 2, 0.1, 0.04, 1.3, 0.02, wood);
    f.box(u, H + 1.2, 0.3, 2.6, 0.06, 0.5, 0x7a8088, "alloy");
  }
  f.box(0, H + 0.2, 0.6, w + 0.2, 0.06, 1.2, 0x7a8088, "alloy", false, 0.2);
  f.box(0, top + 0.25, -4.5, w + 0.2, 0.5, 9.2, 0x4a4038);
  f.box(2, top + 1.2, -3, 1.4, 1.8, 1.4, 0x9aa0a8, "alloy", true);
  blade(f, -w / 2 + 0.8, H + 1.9, 3.2, (g, h) => {
    fill(g, "#f4f0e4", 0, 0, 1000, h);
    down(g, "深夜食堂", 500, 380, 520, 460, "#141414", { serif: true, weight: 800 });
    disc(g, 500, h - 520, 300, "#c8102e");
    text(g, "めし", 500, h - 520, 230, "#ffffff", { serif: true });
  }, 0xf4f0e4);
  f.sign(1.2, 2.45, 0.28, 1.9, 0.8, noren("めし", "#1a2440"), 256);
  f.box(3.6, 0.6, 0.8, 0.5, 1.2, 0.5, 0xf4ead4, "lit");
  f.sign(3.6, 0.65, 1.054, 0.42, 1.0, (g, h) => {
    fill(g, "#f4ead4", 0, 0, 1000, h);
    down(g, "めし・酒", 500, 200, 420, 380, "#1a120c", { serif: true });
  }, 96);
  f.glow(3.6, 0.7, 1.1, 1.4, 1.8, 0xffd8a0, 0.25);
  f.sign(-4.8, 1.6, 0.21, 0.34, 1, (g, h) => {
    fill(g, "#2a1c12", 0, 0, 1000, h);
    down(g, "営業深夜零時から朝七時", 500, 110, 260, 230, "#f4e4c0", { serif: true });
  }, 64);
  // Counter, regulars, master, pots and steam.
  f.box(0, 0.5, -1.9, 7, 1, 0.5, wood);
  f.box(0, 1.03, -1.9, 7.2, 0.06, 0.7, 0xb08860);
  for (const [i, u] of [-2.6, -0.9, 1.6].entries()) {
    f.box(u, 0.36, -1.25, 0.34, 0.72, 0.34, 0x3a3a40, "paint", true);
    figure(s, f.P(u, -1.3), 0, f.ry + Math.PI, pick([0x3a4a5a, 0x5a3a2a, 0x2a2a2e], i), { sit: 0.72, arms: true, hair: pick([0x1a1410, 0x8a8a8a], i) });
    f.box(u, 1.12, -1.95, 0.18, 0.1, 0.18, 0xf4f0e8, "paint", true);
  }
  figure(s, f.P(0.4, -2.8), 0, f.ry, 0x2a2a30, { arms: true });
  for (const u of [-2, -0.6, 2.2]) f.box(u, 1.2, -3.4, 0.4, 0.3, 0.4, 0x8a9098, "alloy", true);
  f.box(0, 0.5, -3.4, 6, 1, 0.6, 0x7a7e84, "alloy");
  const steam = [-2, -0.6, 2.2].map((u) => f.glow(u, 1.9, -3.2, 0.9, 1.6, 0xfff0e0, 0.18));
  s.tick((t) => steam.forEach((g, i) => (g.material.opacity = 0.1 + 0.1 * (0.5 + 0.5 * Math.sin(t * 1.3 + i * 2.1)))));
  f.sign(0, 2.35, -3.88, 6.5, 0.7, slips(["豚汁定食|650", "焼き魚|700", "卵焼き|350", "肉じゃが|500", "冷奴|300", "茶漬け|450", "おにぎり|200", "ビール|550"], "#f4ead4", "#1a120c"), 512);
}

// A guitar hung on a wall: two-lobed body, neck and head.
function guitar(f: Frame, u: number, y: number, v: number, c: number) {
  f.disc(u, y - 0.26, v, 0.2, 0.06, c);
  f.disc(u, y - 0.02, v, 0.15, 0.06, c);
  f.disc(u, y - 0.12, v + 0.035, 0.05, 0.01, 0x16120e);
  f.box(u, y + 0.36, v, 0.05, 0.6, 0.04, 0x3a2a1a);
  f.box(u, y + 0.72, v, 0.08, 0.14, 0.04, 0x16161a);
}

// East hero: 音の森楽器, a music shop with a wall of guitars, amps and a drum
// kit in the window, a neon guitar and a dancing level meter above.
function musicShop(s: Square, m: Movers) {
  const f = shopFrame(s, 1, 13),
    w = 12,
    H = 4.6;
  storefront(f, w, H, { wall: 0x1a1c22, back: 0x4a2a5a, floor: 0x2a2a30, trim: 0x0e0e12, depth: 4.6 });
  upper(f, w, H, 15, 0x262a34, 0x5a626e, 9, 0.35);
  for (let r = 0; r < 2; r++)
    for (let i = 0; i < (s.low ? 5 : 8); i++)
      guitar(f, -4.6 + i * (9.2 / ((s.low ? 5 : 8) - 1)), 1.3 + r * 1.35, -4.48, pick([0xc8102e, 0xf0c030, 0x1a1a1e, 0xe8e4dc, 0x2a6ad8, 0x8a4a1a], i + r * 3));
  for (const y of [0.6, 1.8]) {
    f.box(-4, y, -0.9, 1.4, 1.15, 0.7, 0x16161a);
    f.box(-4, y - 0.05, -0.54, 1.2, 0.8, 0.02, 0x3a3a40);
    f.box(-4, y + 0.45, -0.54, 0.6, 0.06, 0.02, 0xf0c030, "lit");
  }
  f.disc(3, 0.48, -1.1, 0.42, 0.4, 0xc8102e);
  f.disc(3, 0.48, -0.89, 0.36, 0.02, 0xf4f0e8);
  f.box(2.3, 0.75, -1.3, 0.5, 0.25, 0.5, 0xc8102e, "paint", true);
  for (const [u, y] of [[2.2, 1.35], [3.8, 1.5]] as const) {
    f.box(u, y / 2, -1.3, 0.03, y, 0.03, 0xb8bcc2, "alloy", true);
    f.box(u, y, -1.3, 0.6, 0.015, 0.6, 0xc8a040, "alloy", true);
  }
  f.box(0, 0.95, -1.4, 1.6, 0.1, 0.4, 0x16161a);
  f.box(0, 1.01, -1.25, 1.5, 0.02, 0.12, 0xf4f4f0);
  f.box(0, 0.45, -1.4, 0.06, 0.9, 0.06, 0x3a3a40);
  figure(s, f.P(1.3, -2.7), 0, f.ry, 0x2a2a30, { arms: true, hair: 0x6a3a2a });
  figure(s, f.P(-1.6, -3.2), 0, f.ry + 2.5, 0xd8d0c0, {});
  f.sign(0, H - 0.5, 0.25, w - 1.4, 0.7, board("#0a0a10", "音の森楽器", "OTONOMORI MUSIC · GUITARS · RECORDS", "#bff6ff", { glow: "#5ae8ff" }), 1024);
  f.sign(-5.8, 1.4, 0.21, 0.36, 1.1, (g, h) => {
    fill(g, "#0a0a10", 0, 0, 1000, h);
    down(g, "LIVE", 500, 300, 520, 420, "#ff6ab8", { glow: "#ff3a9a" });
    text(g, "B1↓", 500, h - 300, 360, "#ffffff");
  }, 64);
  // Neon guitar on the upper face.
  f.box(-2.2, 9.6, 0.12, 4.2, 7.6, 0.2, 0x0a0a10);
  f.sign(-2.2, 9.6, 0.23, 4, 7.4, (g, h) => {
    fill(g, "#0a0a10", 0, 0, 1000, h);
    g.save();
    g.lineWidth = 34;
    g.lineJoin = "round";
    g.shadowBlur = 40 * Math.abs(g.getTransform().a);
    g.strokeStyle = g.shadowColor = "#ff4aa0";
    g.beginPath();
    g.arc(500, h * 0.66, 260, 0, TAU);
    g.stroke();
    g.beginPath();
    g.arc(500, h * 0.44, 190, 0, TAU);
    g.stroke();
    g.strokeStyle = g.shadowColor = "#5ae8ff";
    g.strokeRect(470, h * 0.08, 60, h * 0.3);
    g.strokeRect(440, h * 0.03, 120, h * 0.06);
    g.restore();
    disc(g, 500, h * 0.56, 70, "#5ae8ff");
    text(g, "GUITARS", 500, h * 0.9, 150, "#ffffff", { glow: "#ff4aa0", weight: 900 });
  }, 256);
  const neonGlow = f.glow(-2.2, 9.6, 1.2, 6, 9, 0xff4aa0, 0.16);
  s.tick((t) => (neonGlow.material.opacity = Math.sin(t * 13) > 0.96 ? 0.04 : 0.16));
  // Level meter: bars rising and falling to an invented beat.
  f.box(3.3, 9.4, 0.1, 4.6, 4.4, 0.12, 0x0a0a10);
  const bars = s.low ? 8 : 14;
  for (let i = 0; i < bars; i++) {
    const u = 1.25 + (i * 4.1) / (bars - 1),
      [x, z] = f.P(u, 0.2);
    const c = new T.Color().setHSL(0.52 + (i / bars) * 0.38, 1, 0.55).multiplyScalar(2.2);
    m.add(2, c, (t, o) => {
      const h = 0.25 + 3.6 * Math.abs(Math.sin(t * (2.1 + (i % 4) * 0.7) + i * 0.9) * Math.sin(t * 0.9 + i * 0.3));
      o.position.set(x, 7.4 + h / 2, z);
      o.rotation.y = f.ry;
      o.scale.set(4.1 / bars - 0.06, h, 0.05);
    });
  }
}

// The vista: a lit gateway over a long avenue of bars and signs, strings of
// bulbs across it, traffic turning in from the cross street.
function neonAvenue(s: Square, m: Movers) {
  const b = s.kit,
    k = s.skyline;
  b.box(0, LOW + 0.01, 118, 11, 0.06, 144, 0x2a2c30, "asphalt");
  for (let z = 50; z < 188; z += 6) b.box(0, LOW + 0.045, z, 0.15, 0.01, 3, 0xd8d8d0);
  for (const e of [-1, 1]) b.box(e * 6.75, LOW + 0.07, 118, 2.5, 0.14, 144, 0x50525a);
  const names = ["スナック 灯", "居酒屋 ねおん", "カラオケ", "BAR 夜光", "焼肉 炎", "喫茶 深海", "ラーメン", "ゲーム", "寿司 まこと", "ライブ", "餃子", "古着", "占い", "バー 青"];
  const neons = ["#ff4aa0", "#5ae8ff", "#ffd84a", "#9a6aff", "#7aff9a", "#ff7a3a"];
  const glows = [0xff4aa0, 0x5ae8ff, 0xffd84a, 0x9a6aff, 0x7aff9a, 0xff7a3a];
  const flicker: T.Sprite[] = [];
  for (const e of [-1, 1])
    for (let i = 0; i < 12; i++) {
      const z0 = 48 + i * 11 + (e > 0 ? 4 : 0),
        len = 10.6,
        zc = z0 + len / 2,
        h = 12 + ((i * 7 + (e > 0 ? 3 : 0)) % 5) * 6,
        j = i * 2 + (e > 0 ? 1 : 0);
      k.add(e * 15, LOW, zc, 14, h, len, pick([0x343a48, 0x3a3444, 0x2e3644, 0x3e3a3a], j), pick([0, 0, 3], j));
      k.add(e * 15, LOW + h, zc, 14.3, 0.5, len + 0.3, 0xcfe8ff, 2);
      b.box(e * 7.98, LOW + 1.7, zc, 0.04, 2.8, len - 1.2, pick([0x8a5a3a, 0x5a6a8a, 0x8a3a5a, 0x6a8a5a, 0x9a7a3a], j), "lit");
      b.box(e * 7.6, LOW + 3.3, zc, 0.8, 0.08, len - 1, pick([0xc8102e, 0x1a4a8a, 0x2a6a3a, 0x3a3a40], j), "paint", e * 0.25);
      if (i < 8) {
        const sh = 4.6 + (j % 3) * 1.2,
          y = LOW + 4.4 + sh / 2,
          z = z0 + 1.4,
          name = pick(names, j),
          color = pick(neons, j);
        b.box(e * 7.2, y, z, 1.4, sh + 0.1, 0.12, 0x101014);
        s.sign(e * 7.2, y, z - 0.07, 1.3, sh, Math.PI, neonBlade(name, color), 128);
        s.sign(e * 7.2, y, z + 0.07, 1.3, sh, 0, neonBlade(name, color), 128);
        const g = b.glow(e * 7.2, y, z - 0.6, 3, sh + 1.5, pick(glows, j), 0.14);
        if (j % 3 === 0) flicker.push(g);
      }
    }
  s.tick((t) => flicker.forEach((g, i) => (g.material.opacity = Math.sin(t * (9 + i) + i * 3) > 0.93 ? 0.03 : 0.14)));
  // Strings of bulbs across the avenue.
  for (const z of [58, 78, 100, 124]) {
    const a: V3 = [-7.6, LOW + 7.6, z],
      c: V3 = [7.6, LOW + 7.6, z],
      n = s.low ? 10 : 18;
    for (let i = 0; i <= n; i++) {
      const u = i / n,
        x = a[0] + (c[0] - a[0]) * u,
        y = a[1] - 3.2 * u * (1 - u);
      if (i < n) beam(s, [x, y, z], [a[0] + (c[0] - a[0]) * (u + 1 / n), a[1] - 3.2 * (u + 1 / n) * (1 - u - 1 / n), z], 0.02, 0x16120e);
      b.box(x, y - 0.08, z, 0.12, 0.12, 0.12, pick([0xffd890, 0xff8ab8, 0x9ae8ff], i), "lit", 0, 0, true);
    }
  }
  // Gateway over the mouth of the avenue.
  for (const e of [-1, 1]) {
    b.box(e * 7.4, LOW + 4.5, 47, 0.6, 9, 0.6, 0x1a1c22, "alloy");
    b.box(e * 7.09, LOW + 4.5, 46.69, 0.03, 8.6, 0.03, 0xff4aa0, "lit");
  }
  b.box(0, LOW + 8.4, 47, 15.4, 1.6, 0.6, 0x1a1c22, "alloy");
  for (const y of [LOW + 7.58, LOW + 9.22]) b.box(0, y, 46.7, 15.4, 0.04, 0.04, 0x5ae8ff, "lit");
  const gate: Draw = (g, h) => {
    fill(g, "#0a0a12", 0, 0, 1000, h);
    text(g, "東新宿 ネオン大通り", 500, h * 0.42, h * 0.5, "#ffffff", { glow: "#ff4aa0", weight: 900, max: 920 });
    text(g, "HIGASHI-SHINJUKU NEON AVENUE", 500, h * 0.82, h * 0.2, "#bff6ff", { glow: "#5ae8ff" });
  };
  s.sign(0, LOW + 8.4, 46.68, 14, 1.4, Math.PI, gate, 1024);
  s.sign(0, LOW + 8.4, 47.32, 14, 1.4, 0, gate, 1024);
  b.glow(0, LOW + 8.4, 46, 16, 4, 0xff4aa0, 0.14);
  s.pool(0, LOW + 6, 50, 5);
  s.pool(0, LOW + 6, 70, -6);
  s.pool(0, LOW + 6, 92, 6);
  for (const [x, z, w, d, h, c, st] of [
    [0, 208, 30, 24, 112, 0x343e50, 4],
    [-34, 190, 24, 22, 70, 0x2e3848, 0],
    [36, 196, 22, 22, 84, 0x323c4c, 0],
    [-40, 70, 18, 20, 44, 0x343c4a, 0],
    [42, 84, 18, 20, 52, 0x2e3644, 3],
  ] as const)
    tower(s, x, z, w, d, h, c, st);
  traffic(s, m, [
    [[95, 43.6], [2.6, 43.6], [2.6, 192]],
    [[-2.6, 192], [-2.6, 42.4], [-95, 42.4]],
    [[-95, 37.6], [95, 37.6]],
    [[-95, 39.6], [95, 39.6]],
    [[95, 44.6], [-95, 44.6]],
  ], [10, 9, 11, 8.5, 12]);
}

export function higashiShinjuku(s: Square) {
  const m = new Movers();
  entrance(s, E02);
  edges(s, E02, [
    [-12, -12, 16, 26, 14, 0x2e3644],
    [12, -13, 16, 20, 14, 0x3a3444],
    [-30, -20, 14, 40, 16, 0x2a3240],
    [28, -18, 14, 34, 16, 0x343a48],
  ]);
  lightGarden(s);
  nightDiner(s);
  musicShop(s, m);
  filler(s, -1, { z0: -2, z1: 8, top: 20, color: 0x3a4250, trim: 0x7a8290, back: 0xd8e4f0, name: "コインランドリー", sub: "LAUNDRY 24H", bg: "#e8f4ff", ink: "#1a4aa8", neon: "#5ab8ff" }, 5);
  filler(s, -1, { z0: 18, z1: 32.4, top: 26, color: 0x343844, trim: 0x6a7280, back: 0xe8f4e8, name: "コンビニ ほしぞら", sub: "OPEN 24H", bg: "#1a8a5a", ink: "#ffffff", neon: "#7aff9a" }, 6);
  filler(s, 1, { z0: -2, z1: 7, top: 18, color: 0x2a2632, trim: 0x8a7a5a, back: 0x6a4a3a, name: "バー 月光", sub: "BAR MOONLIGHT", bg: "#1a1028", ink: "#ffd890", neon: "#ffd84a" }, 7);
  filler(s, 1, { z0: 19, z1: 32.4, top: 22, color: 0x3a2e3a, trim: 0x9a6a8a, back: 0xb86a9a, name: "古着 ネオン", sub: "VINTAGE CLOTHING", bg: "#ff4aa0", ink: "#1a0a18", neon: "#ff4aa0" }, 8);
  neonAvenue(s, m);
  for (const side of [-1, 1]) for (const [x, z] of [[32, 6], [36, 26]] as const) tower(s, side * x, z, 14, 16, 30 + z * 0.8, 0x302e3e, 0);
  m.build(s);
  s.walk([[-11, 5.5], [11, 5.5], [11.4, 27.4], [-11.4, 27.4]], s.low ? 4 : 7, 0, 1.25);
  for (const side of [-1, 1]) s.walk([[side * 5, 29], [side * 12.2, 26], [side * 12, 3], [side * 4.4, 4]], s.low ? 2 : 3, 0, 1.2);
  s.walk([[-50, 33.6], [50, 33.6], [50, 34.2], [-50, 34.2]], s.low ? 2 : 4, LOW, 1.3);
  for (const e of [-1, 1]) s.walk([[e * 6.3, 48], [e * 6.3, 150], [e * 7.1, 150], [e * 7.1, 48]], s.low ? 3 : 6, LOW, 1.2);
}

// ===========================================================================
// E03 Wakamatsu-kawada: a Victorian-style glasshouse between an herb tea
// house and a botanical bookshop, over a sunken rose garden with a gazebo,
// fireflies, and a commuter train crossing a far bridge.
const E03: Stop = { code: "E03", ja: "若松河田", en: "Wakamatsu-kawada", led: 0xc8f08a };
const ROSES = [0xc8204a, 0xf07090, 0xf4e8e0, 0xe8a040, 0xa01a3a, 0xf4b8c8];

function glasshouse(s: Square) {
  const b = s.kit,
    zc = 14,
    R = 3,
    base = 2.7,
    L = 8.8;
  b.box(0, 0.3, zc, 7.2, 0.6, 10, BRICK);
  b.box(0, 0.62, zc, 7.3, 0.06, 10.1, 0xd8d0c0);
  b.box(0, 0.66, zc, 6.6, 0.02, 9.4, 0xe8d8b0, "lit");
  // Upright glazing, ribs over a barrel vault, gable ends and a cupola.
  for (const e of [-1, 1]) {
    b.box(e * R, (0.68 + base) / 2, zc, 0.03, base - 0.68, L, 0xd8f0e8, "glass");
    for (let z = zc - L / 2; z <= zc + L / 2 + 0.01; z += 1.1) b.box(e * R, (0.68 + base) / 2, z, 0.08, base - 0.68, 0.08, 0xf4f4ee, "alloy");
  }
  const segs = s.low ? 8 : 12;
  for (let i = 0; i < segs; i++) {
    const a0 = (i / segs) * Math.PI,
      a1 = ((i + 1) / segs) * Math.PI,
      x0 = Math.cos(a0) * R,
      y0 = base + Math.sin(a0) * R,
      x1 = Math.cos(a1) * R,
      y1 = base + Math.sin(a1) * R;
    b.box((x0 + x1) / 2, (y0 + y1) / 2, zc, Math.hypot(x1 - x0, y1 - y0), 0.03, L, 0xd8f0e8, "glass", Math.atan2(y1 - y0, x1 - x0));
    for (let z = zc - L / 2; z <= zc + L / 2 + 0.01; z += 1.1) beam(s, [x0, y0, z], [x1, y1, z], 0.08, 0xf4f4ee, "alloy");
  }
  for (const e of [-1, 1]) {
    const z = zc + (e * L) / 2;
    for (let i = 0; i < 8; i++) {
      const x = -R + (i + 0.5) * ((2 * R) / 8),
        top = base + Math.sqrt(Math.max(0, R * R - x * x));
      b.box(x, (0.68 + top) / 2, z, (2 * R) / 8, top - 0.68, 0.03, 0xd8f0e8, "glass");
      b.box(x - R / 8, (0.68 + top) / 2, z, 0.06, top - 0.68, 0.08, 0xf4f4ee, "alloy");
    }
    b.box(0, 1.4, z + e * 0.05, 1.4, 1.5, 0.04, 0xffe8b0, "lit");
  }
  b.box(0, base + R + 0.4, zc, 1.6, 0.8, 1.6, 0xffe8b0, "lit", 0, 0, true);
  b.box(0, base + R + 0.9, zc, 1.9, 0.12, 1.9, 0xf4f4ee, "alloy", 0, 0, true);
  b.box(0, base + R + 1.15, zc, 1.1, 0.4, 1.1, 0x7aa898, "paint", 0, 0, true);
  b.rod(0, base + R + 1.8, zc, 0.04, 1, 0xc8a060);
  // Palms, ferns and a gardener inside, lit warm from below.
  for (const [x, z, h] of [[-1.6, 11.4, 3.6], [1.5, 16.8, 4.2], [0.9, 11.8, 2.6]] as const) {
    b.box(x, 0.66 + h / 2, z, 0.16, h, 0.16, 0x6a5038, "paint", 0, 0, true);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * TAU + x;
      s.leaf(x + Math.cos(a) * 0.7, 0.66 + h + 0.1, z + Math.sin(a) * 0.7, 0.9, 0.18, 0.4, 0x3a7a4a);
    }
  }
  for (let i = 0; i < (s.low ? 6 : 12); i++) s.leaf(-2.4 + (i % 2) * 4.8 + 0.2 * Math.sin(i), 1.05, 10.2 + (i >> 1) * 1.4, 0.55, 0.45, 0.55, pick([0x2f6a3a, 0x4a8a4a, 0x2a5a4a], i));
  figure(s, [-1.8, 13.2], 0.66, 0.6, 0x4a6a3a, { arms: true, hair: 0x8a8a8a });
  b.box(0, 0.85, zc, 1.8, 0.35, 1.8, 0xd8d0c0, "paint", 0, 0, true);
  b.box(0, 1.03, zc, 1.5, 0.02, 1.5, 0x4aa0b8, "lit", 0, 0, true);
  for (const z of [11, 14, 17]) b.glow(0, 1.8, z, 5, 3.2, 0xffd8a0, 0.22);
  b.glow(0, base + R + 0.4, zc, 3, 2, 0xffe8b0, 0.4);
  s.pool(0, 3, zc, -6.5);
  b.box(0, 0.3, 8.99, 1.8, 0.2, 0.02, 0xb08a3a, "alloy");
  s.sign(0, 0.3, 8.976, 1.7, 0.16, Math.PI, (g, h) => {
    fill(g, "#1a2a1e", 0, 0, 1000, h);
    text(g, "温室  ·  GLASSHOUSE  ·  若松河田", 500, h * 0.55, h * 0.6, "#e8f0c8", { max: 940 });
  }, 256);
}

// West hero: 薬草茶房 よもぎ, a timber tea house with herbs drying under the
// eave, jars along the wall, a red parasol and bench on the pavement.
function herbTea(s: Square) {
  const f = shopFrame(s, -1, 13),
    w = 11,
    H = 3.3,
    top = 7,
    wood = 0x5a3a22;
  storefront(f, w, H, { wall: 0x6a4a30, back: 0x8a6a3a, floor: 0x6a5038, trim: 0x2a1a10, glass: 0xe8d8a8, depth: 4 });
  f.box(0, (H + top) / 2, -4.5, w, top - H, 9, 0xd8ccb0);
  for (let u = -w / 2 + 0.2; u <= w / 2; u += 2.2) f.box(u, (H + top) / 2, 0.05, 0.16, top - H, 0.1, wood);
  f.box(0, H + 0.6, 0.06, w, 0.14, 0.12, wood);
  for (const u of [-2.6, 2.6]) {
    f.box(u, H + 2.2, 0.06, 1.8, 1.2, 0.06, wood);
    f.box(u, H + 2.2, 0.1, 1.6, 1, 0.02, 0xe8c890, "lit");
    for (const e of [-0.4, 0, 0.4]) f.box(u + e, H + 2.2, 0.12, 0.03, 1, 0.02, wood);
  }
  roof(f, w, top, 0x3a3a40);
  f.box(0, H + 0.2, 0.8, w + 0.2, 0.1, 1.6, 0x3a3a40, "paint", false, 0.2);
  // Drying herbs under the eave.
  const herbs = [0x6a8a4a, 0x8a6aa8, 0xa89a4a, 0x4a7a5a, 0x9a8a6a];
  for (let u = -w / 2 + 0.6, i = 0; u < w / 2 - 0.4; u += s.low ? 0.8 : 0.4, i++) {
    if (Math.abs(u - 0.4) < 1) continue;
    f.box(u, H - 0.05, 1.1, 0.012, 0.3, 0.012, 0x3a2a1a);
    f.leaf(u, H - 0.36, 1.1, 0.13, 0.28, 0.13, pick(herbs, i));
  }
  f.box(0, H + 0.08, 1.1, w - 0.8, 0.03, 0.03, wood);
  // Jars on lit shelves, a counter with a kettle, the keeper and a guest.
  for (let r = 0; r < 3; r++) {
    f.box(0, 0.8 + r * 0.6, -3.75, w - 1.2, 0.04, 0.4, 0xffe0a8, "lit");
    for (let i = 0; i < (s.low ? 7 : 12); i++) {
      const u = -w / 2 + 1 + (i * (w - 2)) / ((s.low ? 7 : 12) - 1);
      f.box(u, 0.97 + r * 0.6, -3.75, 0.13, 0.16, 0.13, pick([0x6a8a3a, 0x8a3a2a, 0xc8a040, 0x5a3a6a, 0x3a5a3a], i + r * 2), "paint", true);
      f.box(u, 0.99 + r * 0.6, -3.75, 0.17, 0.26, 0.17, 0xd8e8e0, "glass", true);
    }
  }
  f.box(-1, 0.48, -2.2, 4.4, 0.96, 0.6, wood);
  f.box(-1, 0.99, -2.2, 4.6, 0.06, 0.7, 0xc8a070);
  f.box(-2, 1.14, -2.2, 0.3, 0.24, 0.3, 0xb89a5a, "alloy", true);
  for (const u of [-1.2, -0.7, 0.2]) f.box(u, 1.07, -2.05, 0.09, 0.08, 0.09, 0xf4f0e0, "paint", true);
  figure(s, f.P(-1.2, -2.95), 0, f.ry, 0x4a5a3a, { arms: true, hair: 0x8a8a8a });
  figure(s, f.P(2.4, -1.6), 0, f.ry + Math.PI * 0.75, 0xc8b8a0, { sit: 0.45 });
  f.box(2.4, 0.22, -1.65, 0.5, 0.45, 0.5, wood);
  f.sign(0.4, 2.5, 0.28, 1.8, 0.8, noren("茶", "#2a4a2a"), 256);
  f.box(0, H + 1.0, 0.12, 5.2, 0.8, 0.1, 0x6a4a2a);
  f.sign(0, H + 1.0, 0.175, 5, 0.7, board("#6a4a2a", "薬草茶房 よもぎ", "HERB TEA · 薬膳", "#f4e8c8", { serif: true }), 512);
  f.glow(0, H + 0.8, 0.6, 5, 1, 0xffd8a0, 0.14);
  f.box(-4.3, 0.6, 0.9, 0.42, 1.2, 0.42, 0xf4ead4, "lit");
  f.sign(-4.3, 0.65, 1.114, 0.36, 1.0, (g, h) => {
    fill(g, "#f4ead4", 0, 0, 1000, h);
    down(g, "薬草茶", 500, 300, 620, 560, "#2a3a1a", { serif: true });
  }, 64);
  // Red parasol and a felt bench on the pavement.
  const pu = 3.4,
    pv = 1.35;
  f.box(pu, 1.3, pv, 0.04, 2.6, 0.04, 0x6a4a2a, "paint", true);
  for (const [r, y] of [[1.05, 2.35], [0.78, 2.46], [0.46, 2.56], [0.16, 2.63]] as const) f.box(pu, y, pv, r * 2, 0.07, r * 2, 0xb81a1a, "paint", true);
  f.glow(pu, 2.1, pv, 2.2, 1, 0xffb070, 0.2);
  f.box(pu, 0.45, pv - 0.2, 1.8, 0.08, 0.6, 0x7a5a3a);
  f.box(pu, 0.5, pv - 0.2, 1.7, 0.02, 0.62, 0xb81a1a);
  for (const e of [-0.75, 0.75]) f.box(pu + e, 0.21, pv - 0.2, 0.08, 0.42, 0.5, 0x5a3a22);
  figure(s, f.P(pu - 0.4, pv - 0.4), 0, f.ry, 0x6a7a5a, { sit: 0.49, arms: true, hair: 0x3a2418 });
  f.box(pu + 0.4, 0.55, pv - 0.2, 0.08, 0.07, 0.08, 0x3a6a3a, "paint", true);
}

const BOOKS = ["#7a2a2a", "#2a4a6a", "#c8a050", "#3a5a3a", "#e8dcc0", "#5a3a5a", "#8a5a2a", "#1a2a2a"];
const spines: Draw = (g, h) => {
  fill(g, "#2a1a10", 0, 0, 1000, h);
  const rows = 4,
    rh = h / rows;
  for (let r = 0; r < rows; r++) {
    let x = 10,
      i = 0;
    while (x < 985) {
      const k = (r * 131 + i * 71) % 97,
        bw = 14 + (k % 22),
        top = rh * 0.14 + (k % 4) * 5;
      fill(g, pick(BOOKS, k), x, r * rh + top, bw - 3, rh * 0.86 - top);
      if (k % 5 === 0) fill(g, "#d8b860", x + 2, r * rh + rh * 0.4, bw - 7, 6);
      x += bw;
      i++;
    }
    fill(g, "#1a0e08", 0, (r + 1) * rh - 8, 1000, 8);
  }
};

// East hero: 植物書房 みどり舎, a green-framed bookshop with hanging plants,
// shelves to the ceiling, a rolling ladder and a reader in an armchair.
function botanicalBooks(s: Square) {
  const f = shopFrame(s, 1, 13),
    w = 12,
    H = 4.2,
    green = 0x1f3a2e;
  storefront(f, w, H, { wall: 0x3a2a1e, back: 0x7a5a38, floor: 0x5a4030, trim: green, glass: 0xe0e8d0, depth: 4.6 });
  upper(f, w, H, 12, 0x8a5a48, 0xd8d0c0, 7, 0.3);
  f.sign(0, 1.75, -4.58, w - 1.2, 2.6, spines, 512);
  for (let r = 0; r < 5; r++) f.box(0, 0.42 + r * 0.65, -4.45, w - 1.2, 0.04, 0.3, 0x6a4a2a);
  const [lx0, lz0] = f.P(2.5, -3.4),
    [lx1, lz1] = f.P(3.1, -4.3);
  for (const e of [-0.25, 0.25]) {
    const [ax, az] = f.P(2.5 + e, -3.4),
      [bx, bz] = f.P(3.1 + e, -4.3);
    beam(s, [ax, 0, az], [bx, 3.1, bz], 0.05, 0x8a6a4a);
  }
  for (let i = 1; i < 8; i++) {
    const u = i / 8;
    s.kit.box(lx0 + (lx1 - lx0) * u, 3.1 * u, lz0 + (lz1 - lz0) * u, 0.5, 0.04, 0.04, 0x8a6a4a, "paint", 0, f.ry);
  }
  f.box(0, 0.42, -2, 2.6, 0.84, 1.2, 0x6a4a2a);
  for (let i = 0; i < 8; i++) f.box(-1 + (i % 4) * 0.66, 0.9 + Math.floor(i / 4) * 0.08 + (i % 3) * 0.03, -2.2 + Math.floor(i / 4) * 0.45, 0.42, 0.08 + (i % 3) * 0.05, 0.3, pick(GOODS, i + 2));
  f.box(-3.6, 0.3, -2.6, 0.9, 0.6, 0.9, 0x6a3a2a);
  f.box(-3.6, 0.8, -3, 0.9, 0.8, 0.2, 0x6a3a2a);
  figure(s, f.P(-3.6, -2.9), 0, f.ry, 0x8a7a5a, { sit: 0.6, arms: true, hair: 0x5a3a2a });
  figure(s, f.P(4.2, -2.4), 0, f.ry + 2.2, 0x3a4a3a, { hair: 0x1a1410 });
  // Hanging plants and pendant lamps.
  for (const [u, v] of [[-4.5, -1], [-2, -0.8], [2, -0.9], [4.6, -1.2], [-0.5, -3.4], [3, -3.2]] as const) {
    f.box(u, H - 1.3, v, 0.012, 0.3, 0.012, 0x3a3a3a);
    f.box(u, H - 1.55, v, 0.3, 0.22, 0.3, 0xb8683a, "paint", true);
    f.leaf(u, H - 1.75, v, 0.38, 0.5, 0.38, pick([0x3a7a3a, 0x4a8a4a, 0x2f6a44], u * 3));
  }
  for (const u of [-3, 0, 3]) {
    f.box(u, H - 1.4, -2.2, 0.32, 0.2, 0.32, 0xffe0a0, "lit", true);
    f.glow(u, H - 1.6, -2.2, 1.8, 1.4, 0xffd8a0, 0.22);
  }
  f.sign(-4.2, 1.8, -0.06, 1.4, 1.9, (g, h) => {
    fill(g, "#f4ecd8", 0, 0, 1000, h);
    g.strokeStyle = "#2a5a3a";
    g.lineWidth = 16;
    g.beginPath();
    g.moveTo(500, h * 0.85);
    g.lineTo(500, h * 0.15);
    g.stroke();
    for (let i = 0; i < 6; i++) {
      const y = h * (0.25 + i * 0.1),
        e = i % 2 ? 1 : -1;
      g.fillStyle = "#4a8a4a";
      g.beginPath();
      g.ellipse(500 + e * 150, y, 150, 55, e * 0.5, 0, TAU);
      g.fill();
    }
    disc(g, 500, h * 0.13, 70, "#e86a8a");
    text(g, "Rosa canina", 500, h * 0.93, 70, "#2a3a2a", { serif: true });
  }, 128);
  f.sign(0, H - 0.5, 0.25, w - 1.4, 0.7, board("#1f3a2e", "植物書房 みどり舎", "BOTANICAL BOOKS & PRINTS", "#e8c870", { serif: true }), 1024);
  // A tiered plant stand on the pavement.
  for (let r = 0; r < 3; r++) {
    f.box(4.8, 0.25 + r * 0.35, 0.9 - r * 0.25, 1.4, 0.04, 0.3, 0x8a6a4a);
    for (const e of [-0.45, 0, 0.45]) {
      f.box(4.8 + e, 0.35 + r * 0.35, 0.9 - r * 0.25, 0.18, 0.16, 0.18, 0xb8683a, "paint", true);
      f.leaf(4.8 + e, 0.55 + r * 0.35, 0.9 - r * 0.25, 0.2, 0.24, 0.2, pick([0x3a7a3a, 0x5a8a3a, 0x2f6a44], r + e * 3));
    }
  }
  for (const u of [-2.85, 2.85]) {
    f.box(u, H + 1.55, 0.25, 1.3, 0.22, 0.4, 0x6a4a2a);
    for (const e of [-0.4, 0, 0.4]) f.leaf(u + e, H + 1.8, 0.3, 0.26, 0.3, 0.24, 0x3a7a3a);
  }
}

// The vista: a sunken rose garden with an arched tunnel, parterres, a lit
// gazebo fountain, and a commuter line on a far truss bridge.
function roseGarden(s: Square, m: Movers) {
  const b = s.kit,
    iron = 0x2a3a2e,
    hedge = 0x2a4a2a,
    leaf = [0x2a5a2a, 0x3a6a3a, 0x2a4a32];
  const bloom = (x: number, y: number, z: number, i: number) =>
    b.box(x, y, z, 0.13, 0.12, 0.13, pick(ROSES, i), i % 3 ? "paint" : "lit", 0, 0, true);
  for (const e of [-1, 1]) {
    b.box(e * 16.1, LOW + 0.6, 47.6, 27.8, 1.2, 0.9, hedge);
    b.box(e * 2.4, LOW + 1.2, 47.6, 0.6, 2.4, 0.6, BRICK);
    b.box(e * 2.4, LOW + 2.5, 47.6, 0.7, 0.12, 0.7, 0xd8d0c0);
    b.box(e * 2.4, LOW + 2.75, 47.6, 0.3, 0.3, 0.3, 0xffe8c0, "lit", 0, 0, true);
    b.glow(e * 2.4, LOW + 2.75, 47.4, 1.4, 1.4, 0xffe0b0, 0.35);
  }
  for (let i = 0; i < 8; i++) {
    const a0 = (i / 8) * Math.PI,
      a1 = ((i + 1) / 8) * Math.PI;
    beam(s, [Math.cos(a0) * 2.4, LOW + 2.8 + Math.sin(a0) * 0.9, 47.6], [Math.cos(a1) * 2.4, LOW + 2.8 + Math.sin(a1) * 0.9, 47.6], 0.06, iron, "alloy");
  }
  s.sign(0, LOW + 3.3, 47.5, 3, 0.5, Math.PI, board("#1a2a1e", "若松ばら園", "ROSE GARDEN", "#f4d8e0", { serif: true }), 512);
  b.box(0, LOW + 0.02, 74, 3.6, 0.04, 52, 0xa0907a);
  // Rose tunnel.
  for (let z = 52, n = 0; z <= 76; z += 3, n++) {
    for (const e of [-1, 1]) {
      b.box(e * 1.9, LOW + 1.15, z, 0.06, 2.3, 0.06, iron, "alloy");
      s.leaf(e * 1.95, LOW + 0.9, z, 0.3, 0.8, 0.35, pick(leaf, n));
    }
    for (let i = 0; i < 6; i++) {
      const a0 = (i / 6) * Math.PI,
        a1 = ((i + 1) / 6) * Math.PI,
        p0: V3 = [Math.cos(a0) * 1.9, LOW + 2.3 + Math.sin(a0) * 1.9, z],
        p1: V3 = [Math.cos(a1) * 1.9, LOW + 2.3 + Math.sin(a1) * 1.9, z];
      beam(s, p0, p1, 0.06, iron, "alloy");
      const mx = (p0[0] + p1[0]) / 2,
        my = (p0[1] + p1[1]) / 2;
      s.leaf(mx, my, z, 0.42, 0.3, 0.5, pick(leaf, i + n));
      bloom(mx + 0.15, my + 0.1, z - 0.25, i + n);
      if (!s.low) bloom(mx - 0.1, my - 0.12, z + 0.25, i + n + 2);
    }
  }
  // Parterres: box edging and rose shrubs round a stone urn.
  const grid = s.low ? [-1.6, 1.6] : [-2.2, 0, 2.2];
  for (const e of [-1, 1])
    for (let j = 0; j < 4; j++) {
      const cx = e * 9,
        cz = 52 + j * 11;
      for (const [dx, dz, w, d] of [[0, -3.8, 8, 0.4], [0, 3.8, 8, 0.4], [-3.8, 0, 0.4, 7.2], [3.8, 0, 0.4, 7.2]] as const) b.box(cx + dx, LOW + 0.18, cz + dz, w, 0.36, d, hedge);
      b.box(cx, LOW + 0.05, cz, 7.2, 0.1, 7.2, 0x2a1e16);
      for (const gx of grid)
        for (const gz of grid) {
          if (!gx && !gz) continue;
          const k = j * 7 + Math.round(gx * 3 + gz);
          s.leaf(cx + gx, LOW + 0.55, cz + gz, 0.55, 0.5, 0.55, pick(leaf, k));
          bloom(cx + gx + 0.2, LOW + 0.95, cz + gz - 0.15, k);
          bloom(cx + gx - 0.25, LOW + 0.85, cz + gz + 0.2, k + 1);
          bloom(cx + gx, LOW + 0.98, cz + gz + 0.3, k + 3);
        }
      b.box(cx, LOW + 0.5, cz, 0.6, 1, 0.6, 0xd8d0c0, "paint", 0, 0, true);
      b.box(cx, LOW + 1.05, cz, 0.9, 0.12, 0.9, 0xd8d0c0, "paint", 0, 0, true);
      s.leaf(cx, LOW + 1.35, cz, 0.45, 0.4, 0.45, pick(leaf, j));
      bloom(cx + 0.1, LOW + 1.6, cz, j + 4);
    }
  // Path lamps.
  for (const z of [50, 62, 74, 86]) {
    for (const e of [-1, 1]) {
      b.rod(e * 2.6, LOW + 1.4, z + 1.5, 0.04, 2.8, 0x2a3a2e);
      b.box(e * 2.6, LOW + 2.95, z + 1.5, 0.26, 0.34, 0.26, 0xffe0b0, "lit");
      b.box(e * 2.6, LOW + 3.17, z + 1.5, 0.34, 0.06, 0.34, 0x2a3a2e, "alloy");
      b.glow(e * 2.6, LOW + 2.95, z + 1.5, 1.8, 1.8, 0xffe0b0, 0.3);
    }
    s.pool(0, LOW + 3, z + 1.5, -5);
  }
  // The gazebo and its fountain.
  const gz = 94,
    R = 3.2;
  b.box(0, LOW + 0.2, gz, 2 * R + 1, 0.4, 2 * R + 1, 0xd8d0c0, "paint", 0, 0, true);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU;
    b.rod(Math.cos(a) * R, LOW + 1.8, gz + Math.sin(a) * R, 0.09, 2.8, 0xf4f0e8);
  }
  b.box(0, LOW + 3.3, gz, 2 * R + 0.4, 0.3, 2 * R + 0.4, 0xf0ece0, "paint", 0, 0, true);
  b.box(0, LOW + 3.14, gz, 2 * R - 0.2, 0.02, 2 * R - 0.2, 0xffe8c0, "lit", 0, 0, true);
  for (let k = 0; k < 5; k++) {
    const r = (R + 0.2) * Math.cos(k * 0.3);
    b.box(0, LOW + 3.6 + k * 0.35, gz, 2 * r, 0.35, 2 * r, 0x7aa898, "paint", 0, 0, true);
  }
  b.rod(0, LOW + 5.9, gz, 0.04, 0.8, 0xc8a060);
  b.box(0, LOW + 6.35, gz, 0.2, 0.2, 0.2, 0xffe8b0, "lit", 0, 0, true);
  b.box(0, LOW + 0.55, gz, 2.6, 0.3, 2.6, 0xd8d0c0, "paint", 0, 0, true);
  b.box(0, LOW + 0.71, gz, 2.3, 0.02, 2.3, 0x4aa0c8, "lit", 0, 0, true);
  b.box(0, LOW + 1.1, gz, 0.3, 0.8, 0.3, 0xd8d0c0, "paint", 0, 0, true);
  const jets = [0, 1, 2].map((i) => b.glow(0, LOW + 1.6 + i * 0.5, gz, 1.2 - i * 0.3, 1.4, 0xbfe8ff, 0.3));
  s.tick((t) => jets.forEach((g, i) => (g.material.opacity = 0.18 + 0.14 * Math.sin(t * 3 + i * 1.7))));
  b.glow(0, LOW + 1.8, gz, 9, 5, 0xffd8a0, 0.22);
  s.pool(0, LOW + 3, gz, -6);
  for (const x of [-26, -17, -9, 9, 17, 26]) s.tree(x, 104 + (Math.abs(x) % 3) * 2, 7, 2.6, Math.abs(x) + (x > 0 ? 3 : 0), LOW);
  for (const x of [-21, 21]) for (const z of [58, 82]) s.tree(x, z, 6, 2.2, z + x, LOW);
  // A truss bridge far behind with a train each way; both ends run into
  // blocks that hide where the trains wrap.
  const bz = 118,
    deck = LOW + 11;
  b.box(0, deck - 0.4, bz, 156, 0.8, 6, 0x3a404a, "alloy");
  for (const x of [-60, -45, 45, 60]) b.box(x, (LOW + deck - 0.8) / 2, bz, 2.2, deck - 0.8 - LOW, 5, 0x5a5e66);
  for (const e of [-1, 1]) {
    s.skyline.add(e * 90, LOW, bz, 28, 26, 16, 0x3a3e48, 0);
    s.skyline.add(e * 90, LOW + 26, bz, 28.4, 0.6, 16.4, 0xffe0b8, 2);
  }
  for (const e of [-1, 1]) {
    b.box(0, deck + 4.2, bz + e * 3, 90, 0.4, 0.4, 0x4a5462, "alloy");
    for (let x = -45; x < 45; x += 7.5) {
      beam(s, [x, deck, bz + e * 3], [x + 3.75, deck + 4.2, bz + e * 3], 0.25, 0x4a5462, "alloy");
      beam(s, [x + 3.75, deck + 4.2, bz + e * 3], [x + 7.5, deck, bz + e * 3], 0.25, 0x4a5462, "alloy");
    }
  }
  train(m, path([[-90, bz - 1.2], [90, bz - 1.2]], deck, 12, 0), s.low ? 4 : 6, 0xe8e0c8, new T.Color(0.3, 1.6, 0.6), 0.2);
  if (!s.low) train(m, path([[90, bz + 1.2], [-90, bz + 1.2]], deck, 11, 60), 6, 0xe8e0c8, new T.Color(0.3, 1.6, 0.6), 0.2);
  for (const [x, z, w, d, h, c] of [
    [-50, 138, 30, 14, 18, 0x3a3a44],
    [-18, 142, 22, 14, 26, 0x40404a],
    [14, 140, 24, 14, 22, 0x3a3e48],
    [46, 136, 28, 14, 16, 0x44404a],
    [0, 170, 40, 20, 34, 0x343a46],
  ] as const) {
    s.skyline.add(x, LOW, z, w, h, d, c, 0);
    s.skyline.add(x, LOW + h, z, w + 0.4, 0.6, d + 0.4, 0xffe0b8, 2);
  }
}

// Fireflies drifting over the glasshouse and the garden.
function fireflies(s: Square, m: Movers) {
  const n = s.low ? 14 : 28;
  for (let i = 0; i < n; i++) {
    const garden = i % 2 === 1,
      x0 = garden ? (i % 7) * 4 - 12 : ((i % 5) - 2) * 2.2,
      z0 = garden ? 52 + ((i * 13) % 40) : 9 + ((i * 7) % 11),
      y0 = (garden ? LOW : 0.4) + 1 + ((i * 3) % 5) * 0.3;
    m.add(2, new T.Color(1.6, 2.2, 0.5), (t, o) => {
      o.position.set(x0 + 0.8 * Math.sin(t * 0.43 + i), y0 + 0.35 * Math.sin(t * 0.9 + i * 2), z0 + 0.8 * Math.cos(t * 0.37 + i * 1.3) + (garden ? 0 : Math.sign(z0 - 14) * 0.2));
      o.scale.setScalar(0.05 * (0.15 + 0.85 * Math.max(0, Math.sin(t * 1.7 + i * 2.3))));
    });
  }
}

export function wakamatsuKawada(s: Square) {
  const m = new Movers();
  entrance(s, E03);
  edges(s, E03, [
    [-12, -11, 16, 14, 12, 0x3a3a44],
    [12, -12, 16, 18, 12, 0x40404a],
    [-30, -16, 14, 22, 14, 0x343a46],
    [30, -18, 14, 26, 14, 0x3a3e48],
  ]);
  glasshouse(s);
  herbTea(s);
  botanicalBooks(s);
  filler(s, -1, { z0: -2, z1: 7.5, top: 10, color: 0x7a6a5a, trim: 0xd8ccb0, back: 0xe8d8b8, name: "和菓子 若松", sub: "WAGASHI", bg: "#f4ecd8", ink: "#6a2a3a", neon: "#ff9ab8" }, 9);
  filler(s, -1, { z0: 18.5, z1: 32.4, top: 14, color: 0x5a5e68, trim: 0xb8bcc4, back: 0xe8f0f8, name: "クリーニング 河田", sub: "CLEANING", bg: "#e8f0f8", ink: "#1a4a8a", neon: "#5ab8ff" }, 10);
  filler(s, 1, { z0: -2, z1: 7, top: 11, color: 0x6a5040, trim: 0xd8c0a0, back: 0xb88a58, name: "珈琲 河田", sub: "COFFEE ROASTERS", bg: "#2a1a10", ink: "#e8c890", neon: "#ffb05a" }, 11);
  filler(s, 1, { z0: 19, z1: 32.4, top: 13, color: 0x8a6a50, trim: 0xe8d8c0, back: 0xe8b878, name: "パン工房 こむぎ", sub: "BAKERY", bg: "#f0c890", ink: "#5a2a10", neon: "#ffc870" }, 12);
  roseGarden(s, m);
  fireflies(s, m);
  traffic(s, m, [
    [[-95, 38.6], [95, 38.6]],
    [[95, 43.4], [-95, 43.4]],
  ], [8, 9]);
  for (const side of [-1, 1]) for (const [x, z] of [[30, 6], [34, 26]] as const) tower(s, side * x, z, 14, 16, 16 + z * 0.4, 0x3a3a44, 0);
  for (const side of [-1, 1]) s.tree(side * 15.4, 30.8, 5.5, 1.1, side > 0 ? 7 : 3);
  m.build(s);
  s.walk([[-11, 5.5], [11, 5.5], [11.4, 27.4], [-11.4, 27.4]], s.low ? 3 : 5, 0, 1.1);
  s.walk([[-1, 48.5], [-1, 92], [1, 92], [1, 48.5]], s.low ? 2 : 4, LOW, 0.9);
  s.walk([[-50, 33.6], [50, 33.6], [50, 34.2], [-50, 34.2]], s.low ? 1 : 3, LOW, 1.2);
}
