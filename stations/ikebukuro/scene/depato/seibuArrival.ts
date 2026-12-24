// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
/**
 * 2026-12-23 JST. An illustrative walk-in bookshop and café for the Seibu Annex B1 preview, in the manner of the annex
 * room in seibuBooks.ts. Layout, book designs and decor are invented; nothing here is a survey or a route.
 *
 * Local metres: x -7..7, floor y 0, ceiling 3.35, north doorway (5.2 wide) at z 0, wall of covers at z 20. Nothing
 * solid stands inside |x| < 2.3 below 2.9 m, apart from the 0.1 m deep wall of covers. Light is baked into vertex
 * colours from the room's own lamps, so the materials are unlit. Five draws. The caller disposes everything.
 */
import type * as THREE from "three";

type Three = typeof import("three");
type V3 = [number, number, number];
type V4 = [number, number, number, number];
type Name = "floor" | "wood" | "plain" | "print" | "veil";
interface Part { pos: number[]; uv: number[]; col: number[]; idx: number[] }
/** A strip light from a to b, or with `to` a spot at a aimed there. Reach is where it has faded out. */
interface Lamp { a: V3; b?: V3; to?: V3; power: number; reach: number }
interface Art { atlas: THREE.CanvasTexture | null; spine: V3[]; cover: V3[] }

const H = 3.35, L = 20, AISLE = 2.3, CASE = 2.5;
const SPINES = 64, GROUPS = 8, COVERS = 32, ATLAS = 2048;
/** Past this many triangles, shelves are filled with printed rows instead of separate spines. */
const RICH = 70_000;
const WHITE: V3 = [1, 1, 1], PAPER: V3 = [0.8, 0.72, 0.57], IVORY: V3 = [0.8, 0.74, 0.64], CREAM: V3 = [0.84, 0.79, 0.7];
const OAK: V3 = [1.06, 1.02, 0.95], SMOKED: V3 = [0.5, 0.43, 0.36], STONE: V3 = [0.66, 0.61, 0.53], GREEN: V3 = [0.2, 0.27, 0.22];
const STEEL: V3 = [0.05, 0.051, 0.054], BRASS: V3 = [0.62, 0.41, 0.17], BLACK: V3 = [0.012, 0.011, 0.01], LAMP: V3 = [1.3, 1.14, 0.9];
const X: V3 = [1, 0, 0], Y: V3 = [0, 1, 0], Z: V3 = [0, 0, 1], DOWN: V3 = [0, -1, 0];
const FULL: V4 = [1, 1, 1, 1], NO_UV: readonly number[] = [0, 0, 0, 0, 0, 0, 0, 0];
const mul = (c: V3, s: number): V3 => [c[0] * s, c[1] * s, c[2] * s];

const LAMPS: Lamp[] = [
  ...[-0.95, 0.95].map((x): Lamp => ({ a: [x, 3, 0.4], b: [x, 3, 19.6], power: 0.6, reach: 4.3 })),
  ...[-2.6, 2.6].map((x): Lamp => ({ a: [x, 2.72, 0.3], b: [x, 2.72, 19.7], power: 0.36, reach: 1.9 })),
  ...[-1.5, 0, 1.5].map((x): Lamp => ({ a: [x, 3.1, 18], to: [x, 1.3, L], power: 0.7, reach: 4.6 })),
  { a: [-3.5, 2.9, 5.4], b: [-3.5, 2.9, 8], power: 0.62, reach: 3.1 },
  { a: [3.3, 2.9, 3.7], b: [3.3, 2.9, 6.1], power: 0.62, reach: 3.1 },
  ...[9.9, 11.3, 12.7, 14.1].map((z): Lamp => ({ a: [2.72, 1.92, z], power: 0.42, reach: 1.9 })),
  { a: [4.3, 2.55, 9.3], b: [4.3, 2.55, 15.3], power: 0.5, reach: 2.5 },
  { a: [3.6, 3.15, 9.4], b: [3.6, 3.15, 15.2], power: 0.3, reach: 2.8 },
  ...[11.5, 14.1].map((z): Lamp => ({ a: [-4.8, 2.05, z], power: 0.6, reach: 3.2 })),
  { a: [-6, 3.05, 10.3], b: [-6, 3.05, 15.3], power: 0.55, reach: 3.4 },
];
const AMBIENT = 0.5;

function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------- printed art

const cell = (x: number, y: number, w: number, h: number): number[] => {
  const u0 = (x + 1) / ATLAS, u1 = (x + w - 1) / ATLAS, v0 = 1 - (y + h - 1) / ATLAS, v1 = 1 - (y + 1) / ATLAS;
  return [u0, v0, u1, v0, u1, v1, u0, v1];
};
const spineUV = (id: number): number[] => cell(id * 32, 0, 32, 256);
const groupUV = (id: number, part: number): number[] => cell(id * 256, 256, 256 * part, 256);
const coverUV = (id: number): number[] => cell((id % 8) * 256, 512 + (id >> 3) * 341, 256, 341);
const spreadUV = (id: number): number[] => cell(id * 256, 1878, 256, 170);

const INKS = ["#f4efe2", "#e8dcc0", "#d8432f", "#f0b63c", "#3d7fa6", "#79a86a", "#f3f3ee", "#e98b8b", "#2f4460", "#f7e7c6", "#7b5a94", "#33554a"];
const HUES = [6, 24, 43, 76, 150, 186, 212, 262, 330];
/** Covers run through the colour wheel in order, so a wall of them can be graded. */
function coverInk(id: number, shift = 0, light = 0): string {
  const f = (id / (COVERS - 1)) * 7.999, i = Math.floor(f), hue = HUES[i]! + (HUES[i + 1]! - HUES[i]!) * (f - i);
  const pale = id % 5 === 3;
  return `hsl(${Math.round(hue + shift + 360) % 360}, ${pale ? 46 : 58}%, ${Math.round(Math.min(92, Math.max(12, (pale ? 82 : 42 + (id % 3) * 9) + light)))}%)`;
}

function canvas(w: number, h: number, res: number): CanvasRenderingContext2D | null {
  if (typeof document === "undefined") return null;
  const el = document.createElement("canvas");
  el.width = w * res;
  el.height = h * res;
  const g = el.getContext("2d");
  g?.scale(res, res);
  return g;
}

function texture(T: Three, g: CanvasRenderingContext2D, repeat: boolean): THREE.CanvasTexture {
  const map = new T.CanvasTexture(g.canvas);
  map.colorSpace = T.SRGBColorSpace;
  map.anisotropy = 8;
  if (repeat) map.wrapS = map.wrapT = T.RepeatWrapping;
  return map;
}

/** A made-up mark with the density of a printed character. */
function mark(g: CanvasRenderingContext2D, x: number, y: number, s: number, rnd: () => number): void {
  g.lineWidth = Math.max(0.8, s * 0.1);
  g.beginPath();
  const rows = 2 + Math.floor(rnd() * 3), v = x + s * (0.25 + rnd() * 0.5);
  for (let i = 0; i < rows; i++) {
    const h = y + s * (0.12 + (0.74 * i) / rows), inset = rnd() * 0.25 * s;
    g.moveTo(x + inset, h);
    g.lineTo(x + s * 0.92 - inset * rnd(), h + s * 0.03);
  }
  g.moveTo(v, y + rnd() * s * 0.3);
  g.lineTo(v, y + s * 0.9);
  g.moveTo(v, y + s * 0.5);
  g.lineTo(x + s * (rnd() < 0.5 ? 0.06 : 0.94), y + s * 0.92);
  g.stroke();
}

function drawSpine(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, ink: number, rnd: () => number): void {
  g.fillStyle = INKS[ink]!;
  g.fillRect(x, y, w, h);
  if (rnd() < 0.4) {
    g.fillStyle = INKS[Math.floor(rnd() * INKS.length)]!;
    g.fillRect(x, y + h * (rnd() < 0.5 ? 0 : 0.74), w, h * (0.06 + rnd() * 0.2));
  }
  g.strokeStyle = [4, 8, 10, 11].includes(ink) ? "#efe3c4" : ink === 2 ? "#fff6e4" : "#2a2420";
  const s = w * (0.4 + rnd() * 0.18), count = 4 + Math.floor(rnd() * 6);
  for (let i = 0; i < count; i++) mark(g, x + (w - s) / 2, y + h * 0.1 + i * s * 1.12, s, rnd);
  for (let i = 0; i < 3; i++) mark(g, x + w * 0.36, y + h * 0.76 + i * w * 0.31, w * 0.28, rnd);
  const round = g.createLinearGradient(x, 0, x + w, 0);
  for (const [at, c] of [[0, "0,0,0,.55"], [0.16, "0,0,0,.12"], [0.4, "255,255,255,.16"], [0.7, "0,0,0,.06"], [1, "0,0,0,.6"]] as const) round.addColorStop(at, `rgba(${c})`);
  g.fillStyle = round;
  g.fillRect(x, y, w, h);
}

/** An original picture in a cover's own colours: hills and sun, arcs, stems, colour fields, a halftone burst or a night window. */
function picture(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, id: number, kind: number, rnd: () => number): void {
  const inks = [coverInk(id, 0, 26), coverInk(id, 28, -6), coverInk(id, 180, 8), "#f6efdf", coverInk(id, -24, -22)];
  const ink = (): string => inks[Math.floor(rnd() * inks.length)]!;
  const disc = (cx: number, cy: number, r: number): void => { g.beginPath(); g.arc(cx, cy, r, 0, 7); g.fill(); };
  g.save();
  g.beginPath(); g.rect(x, y, w, h); g.clip();
  g.fillStyle = kind === 2 ? inks[3]! : kind === 5 ? inks[4]! : inks[0]!;
  g.fillRect(x, y, w, h);
  if (kind === 0) {
    g.fillStyle = inks[2]!;
    disc(x + w * (0.3 + rnd() * 0.4), y + h * 0.36, w * 0.2);
    for (let r = 0; r < 4; r++) {
      const base = y + h * (0.5 + r * 0.13), phase = rnd() * 6;
      g.fillStyle = coverInk(id, r * 9, 8 - r * 11);
      g.beginPath(); g.moveTo(x, y + h);
      for (let i = 0; i <= 24; i++) g.lineTo(x + (w * i) / 24, base + Math.sin(i * 0.42 + phase) * h * 0.05 + Math.sin(i * 1.13 + phase) * h * 0.018);
      g.lineTo(x + w, y + h); g.fill();
    }
  } else if (kind === 1) {
    const s = w / 4;
    for (let j = 0; j * s < h; j++) for (let i = 0; i < 4; i++) {
      g.save(); g.beginPath(); g.rect(x + i * s, y + j * s, s, s); g.clip();
      g.fillStyle = ink();
      disc(x + (i + (rnd() < 0.5 ? 0 : 1)) * s, y + (j + (rnd() < 0.5 ? 0 : 1)) * s, s);
      g.restore();
    }
  } else if (kind === 2) {
    for (let i = 0; i < 6; i++) {
      const bx = x + w * (0.2 + rnd() * 0.6), lean = (rnd() - 0.5) * w * 0.4, top = y + h * (0.12 + rnd() * 0.3);
      g.strokeStyle = g.fillStyle = ["#40583f", "#6d8259", "#2f4540"][i % 3]!;
      g.lineWidth = 1.6;
      g.beginPath(); g.moveTo(bx, y + h); g.quadraticCurveTo(bx, y + h * 0.6, bx + lean, top); g.stroke();
      for (let k = 1; k < 9; k++) {
        const t = k / 9, side = k % 2 ? 1 : -1;
        g.beginPath(); g.ellipse(bx + lean * t * t + side * 9, y + h + (top - y - h) * t, 11, 3.6, side * -0.6, 0, 7); g.fill();
      }
      g.fillStyle = inks[i % 2 ? 1 : 2]!;
      disc(bx + lean, top, 9);
    }
  } else if (kind === 3) {
    for (let i = 0; i < 3; i++) { g.fillStyle = inks[[1, 3, 4][i]!]!; g.fillRect(x + w * 0.1, y + h * (0.08 + i * 0.3), w * 0.8, h * (0.14 + rnd() * 0.14)); }
  } else if (kind === 4) {
    g.fillStyle = inks[1]!;
    for (let j = 0; j < 22; j++) for (let i = 0; i < 18; i++) disc(x + ((i + (j % 2) / 2) * w) / 17, y + (j * h) / 21, Math.max(0.3, 5.5 * (1 - j / 18)));
    g.fillStyle = "#fffdf4";
    g.beginPath();
    for (let i = 0; i < 24; i++) { const a = (i / 24) * Math.PI * 2, r = w * (i % 2 ? 0.2 : 0.34); g.lineTo(x + w * 0.5 + Math.cos(a) * r, y + h * 0.52 + Math.sin(a) * r); }
    g.fill();
  } else {
    g.fillStyle = "#fbe3a6";
    disc(x + w * 0.7, y + h * 0.2, w * 0.1);
    for (let i = 0; i < 5; i++) {
      const bx = x + (w * i) / 5, tall = h * (0.25 + rnd() * 0.4);
      g.fillStyle = coverInk(id, i * 6, -20 + i * 3);
      g.fillRect(bx, y + h - tall, w / 5 + 1, tall);
      g.fillStyle = "#f6c766";
      for (let k = 0; k < 5; k++) if (rnd() < 0.6) g.fillRect(bx + w * (k % 2 ? 0.11 : 0.04), y + h - tall + 12 + k * 17, w * 0.04, 8);
    }
  }
  g.restore();
}

function drawArt(T: Three, low: boolean, rnd: () => number): Art {
  const linear = (ink: string): V3 => { const c = new T.Color(ink); return [c.r, c.g, c.b]; };
  const inks = Array.from({ length: SPINES }, () => Math.floor(rnd() * INKS.length));
  const art: Art = { atlas: null, spine: inks.map((i) => linear(INKS[i]!)), cover: Array.from({ length: COVERS }, (_, i) => linear(coverInk(i))) };
  const g = canvas(ATLAS, ATLAS, low ? 0.5 : 1);
  if (!g) return art;
  inks.forEach((ink, i) => drawSpine(g, i * 32, 0, 32, 256, ink, rnd));
  g.fillStyle = "#1c140e";
  g.fillRect(0, 256, ATLAS, 256);
  for (let i = 0; i < GROUPS; i++) {
    let run = 0, w = 0, h = 0, ink = 0;
    for (let x = 0; x < 256;) {
      if (run-- <= 0) { run = Math.floor(rnd() * 4); w = 13 + rnd() * 19; h = 175 + rnd() * 66; ink = Math.floor(rnd() * INKS.length); }
      const fit = Math.min(w, 256 - x);
      drawSpine(g, i * 256 + x, 512 - h, fit, h, ink, rnd);
      x += fit;
    }
  }
  for (let i = 0; i < COVERS; i++) {
    const x = (i % 8) * 256, y = 512 + (i >> 3) * 341, bleed = i % 3 === 0, kind = (i * 5 + (i >> 3)) % 6;
    g.fillStyle = coverInk(i);
    g.fillRect(x, y, 256, 341);
    picture(g, x + (bleed ? 0 : 28), y + (bleed ? 0 : 76), bleed ? 256 : 200, bleed ? 341 : 200, i, kind, rnd);
    g.strokeStyle = bleed ? "#fffaf0" : i % 5 === 3 ? "#2a2522" : "#fbf1d9";
    const s = 25 + rnd() * 9;
    for (let k = 0; k < 3 + (i % 3); k++) mark(g, x + (bleed ? 208 : 30 + k * s * 1.15), y + (bleed ? 24 + k * s * 1.15 : 28), s, rnd);
    for (let k = 0; k < 5; k++) mark(g, x + 30 + k * 14, y + 304, 11, rnd);
    const hinge = g.createLinearGradient(x, 0, x + 256, 0);
    for (const [at, c] of [[0, "0,0,0,.3"], [0.03, "255,255,255,.2"], [0.06, "0,0,0,.16"], [0.1, "0,0,0,0"], [0.55, "255,255,255,.1"], [1, "0,0,0,.08"]] as const) hinge.addColorStop(at, `rgba(${c})`);
    g.fillStyle = hinge;
    g.fillRect(x, y, 256, 341);
  }
  for (let i = 0; i < 8; i++) {
    const x = i * 256;
    g.fillStyle = "#f3ecdc";
    g.fillRect(x, 1876, 256, 172);
    g.strokeStyle = "#4a423b";
    for (let c = 0; c < 9; c++) for (let r = 0; r < 14; r++) mark(g, x + 232 - c * 11, 1890 + r * 10, 7, rnd);
    picture(g, x + 12, 1890, 104, i % 2 ? 144 : 92, (i * 9) % COVERS, [0, 2, 5, 1][i % 4]!, rnd);
    const fold = g.createLinearGradient(x + 100, 0, x + 156, 0);
    fold.addColorStop(0, "rgba(60,40,20,0)"); fold.addColorStop(0.5, "rgba(60,40,20,.5)"); fold.addColorStop(1, "rgba(60,40,20,0)");
    g.fillStyle = fold;
    g.fillRect(x + 100, 1876, 56, 172);
  }
  art.atlas = texture(T, g, false);
  return art;
}

/** Oak: wandering grain that meets itself at every edge, with open pores. */
function oakMap(T: Three, low: boolean, rnd: () => number): THREE.CanvasTexture | null {
  const g = canvas(512, 1024, low ? 0.5 : 1);
  if (!g) return null;
  g.fillStyle = "#c9a67c";
  g.fillRect(0, 0, 512, 1024);
  for (let i = 0; i < 260; i++) {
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
  return texture(T, g, true);
}

/** Cream terrazzo in 0.6 m tiles; one repeat is 2.4 m. */
function floorMap(T: Three, low: boolean, rnd: () => number): THREE.CanvasTexture | null {
  const g = canvas(1024, 1024, low ? 0.5 : 1);
  if (!g) return null;
  g.fillStyle = "#dcd4c5";
  g.fillRect(0, 0, 1024, 1024);
  for (let i = 0; i < 16; i++) {
    g.fillStyle = `rgba(${rnd() < 0.5 ? "120,100,76" : "255,250,238"},${rnd() * 0.12})`;
    g.fillRect((i % 4) * 256, (i >> 2) * 256, 256, 256);
  }
  g.globalAlpha = 0.6;
  for (let i = 0; i < 5200; i++) {
    g.fillStyle = ["#a8977d", "#c2b299", "#f5efe2", "#8d7f6d", "#c79c76"][i % 5]!;
    g.beginPath(); g.ellipse(rnd() * 1024, rnd() * 1024, 0.8 + rnd() * 3.6, 0.7 + rnd() * 2, rnd() * 3, 0, 7); g.fill();
  }
  g.globalAlpha = 1;
  g.fillStyle = "rgba(96,82,64,.55)";
  for (let i = 0; i < 1024; i += 256) { g.fillRect(i, 0, 1.8, 1024); g.fillRect(0, i, 1024, 1.8); }
  return texture(T, g, true);
}

// ---------------------------------------------------------------- modelling

/** Every builder works in the current frame, set by `at`. Faces are wound to match the normal they are given. */
function modeller(T: Three, low: boolean, art: Art, rnd: () => number) {
  const parts = new Map<Name, Part>(), p = new T.Vector3(), n = new T.Vector3();
  let frame = new T.Matrix4(), tris = 0;
  const pick = (count: number): number => Math.floor(rnd() * count);

  function at(x: number, y: number, z: number, yaw: number, fn: () => void, pitch = 0): void {
    const outer = frame;
    frame = outer.clone().multiply(new T.Matrix4().makeRotationFromEuler(new T.Euler(pitch, yaw, 0, "YXZ")).setPosition(x, y, z));
    fn();
    frame = outer;
  }

  function light(): number {
    let sum = AMBIENT * (0.8 + 0.2 * n.y);
    for (const { a, b, to, power, reach } of LAMPS) {
      let qz = a[2];
      if (b) qz = Math.min(b[2], Math.max(a[2], p.z)); // every strip runs along z
      const dx = a[0] - p.x, dy = a[1] - p.y, dz = qz - p.z, d2 = dx * dx + dy * dy + dz * dz;
      if (d2 > reach * reach) continue;
      const d = Math.sqrt(d2) + 1e-4;
      let w = power * (1 - d2 / (reach * reach)) ** 2 * Math.max(0, ((n.x * dx + n.y * dy + n.z * dz) / d) * 0.86 + 0.14);
      if (to) {
        const ax = to[0] - a[0], ay = to[1] - a[1], az = to[2] - a[2];
        const c = Math.min(1, Math.max(0, (-(ax * dx + ay * dy + az * dz) / (d * Math.hypot(ax, ay, az)) - 0.72) * 5));
        w *= c * c * (3 - 2 * c);
      }
      sum += w;
    }
    return sum < 1 ? sum : 1 + 0.35 * (1 - Math.exp((1 - sum) / 0.35));
  }

  function partOf(name: Name): Part {
    let part = parts.get(name);
    if (!part) parts.set(name, part = { pos: [], uv: [], col: [], idx: [] });
    return part;
  }

  /** ao scales the baked light; on veil it is the opacity instead. */
  function vertex(name: Name, part: Part, v: V3, normal: V3, tint: V3, ao: number, u: number, w: number, lit: boolean): void {
    p.set(v[0], v[1], v[2]).applyMatrix4(frame);
    part.pos.push(p.x, p.y, p.z);
    if (name === "veil") { part.col.push(tint[0], tint[1], tint[2], ao); return; }
    if (name !== "plain") part.uv.push(u, w);
    let l = ao;
    if (lit) { n.set(normal[0], normal[1], normal[2]).transformDirection(frame); l *= light(); }
    part.col.push(tint[0] * l, tint[1] * l * (lit ? 0.95 : 1), tint[2] * l * (lit ? 0.86 : 1));
  }

  /** Corners run round the face: bottom left, bottom right, top right, top left for prints. */
  function quad(name: Name, a: V3, b: V3, c: V3, d: V3, nrm: V3, tint: V3, ao: V4 = FULL, uv: readonly number[] = NO_UV, lit = true): void {
    const part = partOf(name), i = part.pos.length / 3;
    vertex(name, part, a, nrm, tint, ao[0], uv[0]!, uv[1]!, lit);
    vertex(name, part, b, nrm, tint, ao[1], uv[2]!, uv[3]!, lit);
    vertex(name, part, c, nrm, tint, ao[2], uv[4]!, uv[5]!, lit);
    vertex(name, part, d, nrm, tint, ao[3], uv[6]!, uv[7]!, lit);
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const facing = (uy * vz - uz * vy) * nrm[0] + (uz * vx - ux * vz) * nrm[1] + (ux * vy - uy * vx) * nrm[2];
    if (facing > 0) part.idx.push(i, i + 1, i + 2, i, i + 2, i + 3);
    else part.idx.push(i, i + 2, i + 1, i, i + 3, i + 2);
    tris += 2;
  }

  /** A subdivided plane from o along u and v, so baked light can vary across it. One texture repeat is 2.4 m. */
  function sheet(name: Name, o: V3, u: V3, v: V3, nrm: V3, nu: number, nv: number, tint: V3, foot = 1): void {
    const on = (s: number, t: number): V3 => [o[0] + u[0] * s + v[0] * t, o[1] + u[1] * s + v[1] * t, o[2] + u[2] * s + v[2] * t];
    const lu = Math.hypot(...u) / 2.4, lv = Math.hypot(...v) / 2.4;
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
      const s0 = i / nu, s1 = (i + 1) / nu, t0 = j / nv, t1 = (j + 1) / nv, dim = j ? 1 : foot;
      quad(name, on(s0, t0), on(s1, t0), on(s1, t1), on(s0, t1), nrm, tint, [dim, dim, 1, 1], [s0 * lu, t0 * lv, s1 * lu, t0 * lv, s1 * lu, t1 * lv, s0 * lu, t1 * lv]);
    }
  }

  /** `skip` drops hidden faces: l, r, b(ottom), t(op), k (back), f(ront). lo and hi shade its foot and head. */
  function box(name: Name, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, tint: V3, skip = "b", lo = 1, hi = 1, lit = true): void {
    const ou = rnd(), ov = rnd(), up: V4 = [lo, lo, hi, hi];
    const face = (key: string, a: V3, b: V3, c: V3, d: V3, nrm: V3, across: number, along: number, ao: V4): void => {
      if (skip.includes(key)) return;
      const uv = along >= across
        ? [ou, ov, ou + across / 0.6, ov, ou + across / 0.6, ov + along / 2.4, ou, ov + along / 2.4]
        : [ou, ov, ou, ov + across / 2.4, ou + along / 0.6, ov + across / 2.4, ou + along / 0.6, ov];
      quad(name, a, b, c, d, nrm, tint, ao, uv, lit);
    };
    const dx = x1 - x0, dy = y1 - y0, dz = z1 - z0;
    face("f", [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], Z, dx, dy, up);
    face("k", [x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [0, 0, -1], dx, dy, up);
    face("l", [x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0], dz, dy, up);
    face("r", [x1, y0, z0], [x1, y0, z1], [x1, y1, z1], [x1, y1, z0], X, dz, dy, up);
    face("t", [x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], Y, dx, dz, [hi, hi, hi, hi]);
    face("b", [x0, y0, z1], [x1, y0, z1], [x1, y0, z0], [x0, y0, z0], DOWN, dx, dz, [lo, lo, lo, lo]);
  }

  /** Turned profile of [radius, height] pairs; travelling up the outside faces outwards. */
  function lathe(name: Name, x: number, y: number, z: number, profile: ReadonlyArray<readonly [number, number]>, seg: number, tint: V3, lit = true, ao = 1, from = 0, sweep = Math.PI * 2): void {
    const part = partOf(name);
    for (let i = 0; i + 1 < profile.length; i++) {
      const [r0, h0] = profile[i]!, [r1, h1] = profile[i + 1]!, first = part.pos.length / 3;
      for (let k = 0; k <= seg; k++) {
        const t = from + (k / seg) * sweep, c = Math.cos(t), s = Math.sin(t), nrm: V3 = [(h1 - h0) * c, r0 - r1, (h1 - h0) * s];
        vertex(name, part, [x + r0 * c, y + h0, z + r0 * s], nrm, tint, ao, (r0 * c) / 0.6, (r0 * s + h0) / 2.4, lit);
        vertex(name, part, [x + r1 * c, y + h1, z + r1 * s], nrm, tint, ao, (r1 * c) / 0.6, (r1 * s + h1) / 2.4, lit);
      }
      for (let k = 0; k < seg; k++) { const a = first + k * 2; part.idx.push(a, a + 3, a + 2, a, a + 1, a + 3); }
      tris += seg * 2;
    }
  }

  /** Contact shadow (or, with a tint, a pool of light) lying on y, fading to nothing at its edge. */
  function shadow(x: number, y: number, z: number, w: number, d: number, alpha: number, tint: V3 = BLACK): void {
    const e = Math.min(w, d) * 0.32, h = y + 0.004;
    const [x0, x1, z0, z1] = [x - w / 2, x + w / 2, z - d / 2, z + d / 2], [a0, a1, b0, b1] = [x0 + e, x1 - e, z0 + e, z1 - e];
    const lay = (a: V3, b: V3, c: V3, q: V3, ao: V4): void => quad("veil", a, b, c, q, Y, tint, ao);
    lay([a0, h, b1], [a1, h, b1], [a1, h, b0], [a0, h, b0], [alpha, alpha, alpha, alpha]);
    const edge: V4 = [0, 0, alpha, alpha];
    lay([x0, h, z1], [x1, h, z1], [a1, h, b1], [a0, h, b1], edge);
    lay([x1, h, z0], [x0, h, z0], [a0, h, b0], [a1, h, b0], edge);
    lay([x0, h, z0], [x0, h, z1], [a0, h, b1], [a0, h, b0], edge);
    lay([x1, h, z1], [x1, h, z0], [a1, h, b0], [a1, h, b1], edge);
  }

  // Without a canvas the prints fall back to each book's plain colour.
  const coverTint = (id: number): V3 => (art.atlas ? WHITE : art.cover[id]!);
  const spineTint = (id: number): V3 => (art.atlas ? WHITE : art.spine[id]!);

  /** A book standing face out, its front foot at (x, y, z). */
  function cover(id: number, x: number, y: number, z: number, w: number, lean = 0.13, yaw = 0, bright = 1): void {
    const h = w * 1.332;
    at(x, y, z, yaw, () => {
      quad("print", [-w / 2, 0, 0], [w / 2, 0, 0], [w / 2, h, 0], [-w / 2, h, 0], Z, mul(coverTint(id), bright), [0.82, 0.82, 1.06, 1.06], coverUV(id));
      box("plain", -w / 2, w / 2, 0, h, -0.022, 0, mul(art.cover[id]!, 0.8), "bfk", 0.6, 1);
    }, -lean);
  }

  /** A flat stack of one title; returns its height. */
  function pile(id: number, x: number, y: number, z: number, count: number, w: number): number {
    const d = w * 1.332, t = 0.024, boards = art.cover[id]!;
    shadow(x, y, z, w * 1.5, d * 1.35, 0.5);
    if (low) box("plain", x - w / 2, x + w / 2, y, y + count * t, z - d / 2, z + d / 2, PAPER, "btk", 0.6, 1);
    const top = y + count * t;
    at(x, 0, z, (rnd() - 0.5) * 0.1, () => {
      if (!low) for (let i = 0; i < count; i++) at(0, 0, 0, (rnd() - 0.5) * 0.09, () => {
        const h = y + i * t;
        box("plain", -w / 2 + 0.003, w / 2 - 0.004, h, h + t - 0.004, -d / 2, d / 2 - 0.004, PAPER, "bkt", 0.62, 0.95);
        box("plain", -w / 2, w / 2, h + t - 0.005, h + t, -d / 2, d / 2, boards, "bk");
      });
      quad("print", [-w / 2, top + 0.001, d / 2], [w / 2, top + 0.001, d / 2], [w / 2, top + 0.001, -d / 2], [-w / 2, top + 0.001, -d / 2], Y, coverTint(id), FULL, coverUV(id));
    });
    return count * t;
  }

  function openBook(x: number, y: number, z: number, w: number, yaw: number): void {
    const id = pick(8), uv = spreadUV(id), d = w * 1.32, mid = (uv[0]! + uv[2]!) / 2, tint = art.atlas ? WHITE : PAPER;
    shadow(x, y, z, w * 2.7, d * 1.5, 0.45);
    at(x, y, z, yaw, () => {
      box("plain", -w - 0.005, w + 0.005, 0.001, 0.006, -d / 2 - 0.004, d / 2 + 0.004, GREEN);
      quad("print", [-w, 0.02, d / 2], [0, 0.009, d / 2], [0, 0.009, -d / 2], [-w, 0.02, -d / 2], Y, tint, FULL, [uv[0]!, uv[1]!, mid, uv[1]!, mid, uv[5]!, uv[0]!, uv[5]!]);
      quad("print", [0, 0.009, d / 2], [w, 0.02, d / 2], [w, 0.02, -d / 2], [0, 0.009, -d / 2], Y, tint, FULL, [mid, uv[1]!, uv[2]!, uv[1]!, uv[2]!, uv[5]!, mid, uv[5]!]);
    });
  }

  /** Books spine out from x0 to x1, standing on y with their spines at z. */
  function row(x0: number, x1: number, y: number, room: number, z: number): void {
    if (low || tris > RICH) {
      for (let x = x0; x1 - x > 0.02;) {
        const w = Math.min(room * 0.95, x1 - x), id = pick(GROUPS);
        quad("print", [x, y, z], [x + w, y, z], [x + w, y + room, z], [x, y + room, z], Z, art.atlas ? WHITE : mul(art.spine[id]!, 0.8), [0.7, 0.7, 1, 1], groupUV(id, w / (room * 0.95)));
        x += w;
      }
      return;
    }
    const end = x1 - (rnd() < 0.35 ? rnd() * 0.16 : 0), back = z - 0.14;
    const side = (x: number, from: number, to: number, face: number, tint: V3): void =>
      quad("plain", [x, y + from, z - 0.006], [x, y + from, back], [x, y + to, back], [x, y + to, z - 0.006], [face, 0, 0], tint, [0.62, 0.2, 0.25, 0.75]);
    let x = x0, prev = 0, was = PAPER;
    for (;;) {
      const id = pick(SPINES), t = 0.014 + rnd() ** 2 * 0.03, count = Math.min(1 + Math.floor(rnd() ** 2 * 7), Math.floor((end - x) / t));
      if (count < 1) break;
      const h = room * (0.66 + 0.3 * rnd()), front = z - rnd() * 0.016, tint = art.spine[id]!, w = count * t;
      for (let i = 0; i < count; i++) {
        const a = x + i * t;
        quad("print", [a, y, front], [a + t, y, front], [a + t, y + h, front], [a, y + h, front], Z, spineTint(id), [0.66, 0.66, 1.04, 1.04], spineUV(id));
      }
      if (y + h < 1.72) quad("plain", [x, y + h, front], [x + w, y + h, front], [x + w, y + h, back], [x, y + h, back], Y, PAPER, [0.85, 0.85, 0.28, 0.28]);
      if (h > prev) side(x, prev, h, -1, tint);
      else side(x, h, prev, 1, was);
      x += w;
      prev = h;
      was = tint;
    }
    if (prev) side(x, 0, prev, 1, was);
  }

  /** Bookcases side by side, w wide in all, fronts on local z = 0. Levels in `out`, from the floor up, show covers. */
  function cases(w: number, h: number, levels: number, out: readonly number[] = [], depth = 0.32): void {
    const bays = Math.max(1, Math.round(w / 1.02)), pitch = w / bays, foot = 0.1, head = h - 0.06, gap = (head - foot) / levels, board = 0.028;
    box("wood", -w / 2, w / 2, 0, foot, -depth, -0.03, SMOKED, "bkt", 0.5, 0.9);
    box("wood", -w / 2, w / 2, head, h, -depth, 0, OAK, "k", 0.8, 1);
    for (let i = 0; i <= bays; i++) {
      const x = Math.min(w / 2 - 0.016, Math.max(-w / 2 + 0.016, -w / 2 + i * pitch));
      box("wood", x - 0.016, x + 0.016, 0, head, -depth, 0, OAK, "bkt", 0.72, 1);
    }
    for (let l = 0; l < levels; l++) {
      const y = foot + l * gap, room = gap - board - 0.012;
      quad("plain", [-w / 2, y + gap - 0.004, -0.02], [w / 2, y + gap - 0.004, -0.02], [w / 2, y + gap - 0.004, -0.034], [-w / 2, y + gap - 0.004, -0.034], DOWN, LAMP, FULL, NO_UV, false);
      for (let i = 0; i < bays; i++) {
        const x0 = -w / 2 + i * pitch + 0.016, x1 = x0 + pitch - 0.032;
        box("wood", x0, x1, y, y + board, -depth, -0.008, OAK, "klr", 0.7, 0.8);
        quad("wood", [x0, y, 0.015 - depth], [x1, y, 0.015 - depth], [x1, y + gap, 0.015 - depth], [x0, y + gap, 0.015 - depth], Z, SMOKED, [0.6, 0.6, 1.1, 1.1], [0, 0, 1.6, 0, 1.6, 0.15, 0, 0.15]);
        if (!out.includes(l)) { row(x0 + 0.004, x1 - 0.004, y + board, room, -0.035); continue; }
        const cw = Math.min(0.24, (room - 0.02) / 1.332), count = Math.floor((x1 - x0) / (cw + 0.035)), step = (x1 - x0) / count;
        for (let c = 0; c < count; c++) cover(pick(COVERS), x0 + (c + 0.5) * step, y + board, -0.05, cw, 0.12);
      }
    }
  }

  return { parts, rnd, pick, at, quad, sheet, box, lathe, shadow, coverTint, cover, pile, openBook, cases };
}
type Kit = ReturnType<typeof modeller>;

// ---------------------------------------------------------------- furnishing

const CUP = [[0.024, 0], [0.041, 0.03], [0.046, 0.08], [0.041, 0.078], [0, 0.03]] as const;
const VASE = [[0.07, 0], [0.13, 0.1], [0.135, 0.17], [0.08, 0.27], [0.035, 0.32], [0.045, 0.37], [0.03, 0.36], [0.026, 0.28]] as const;

function branch(k: Kit, low: boolean, x: number, y: number, z: number, glaze: V3): void {
  k.shadow(x, y, z, 0.4, 0.4, 0.5);
  k.lathe("plain", x, y, z, VASE, low ? 9 : 18, glaze);
  for (let i = 0; i < 5; i++) k.at(x, y + 0.3, z, i * 1.26 + 0.3, () => {
    const tall = 0.42 + k.rnd() * 0.3;
    k.box("plain", -0.004, 0.004, 0, tall, -0.004, 0.004, [0.1, 0.06, 0.035]);
    for (let b = 1; b < (low ? 3 : 7); b++) k.lathe("plain", b % 2 ? 0.02 : -0.02, tall * (0.3 + b * 0.1), 0, [[0, 0], [0.022, 0.018], [0, 0.036]], 5, b % 3 ? [0.86, 0.62, 0.5] : [0.8, 0.3, 0.2]);
  }, 0.16 + k.rnd() * 0.3);
}

function pendant(k: Kit, low: boolean, x: number, y: number, z: number, r: number, tint: V3): void {
  const seg = low ? 12 : 26;
  k.lathe("plain", x, y, z, [[r, 0], [r * 0.93, r * 0.62], [r * 0.3, r], [0.012, r * 1.08]], seg, tint);
  k.lathe("plain", x, y + 0.02, z, [[0, 0], [r * 0.95, 0]], seg, LAMP, false);
  k.box("plain", x - 0.004, x + 0.004, y + r, H, z - 0.004, z + 0.004, STEEL, "bt");
}

/** A closed display bay w wide: end walls, back wall and a lit header in line with the bookcases either side. */
function niche(k: Kit, w: number, depth: number, tint: V3): void {
  for (const s of [-1, 1]) {
    const x = s * (w / 2 - 0.05), out: V3 = [s, 0, 0], inn: V3 = [-s, 0, 0];
    k.box("wood", Math.min(x, s * w / 2), Math.max(x, s * w / 2), 0, H, -0.12, 0, OAK, "bt", 0.75, 1);
    k.sheet("plain", [x, 0, -0.1], [0, 0, 0.1 - depth], [0, H, 0], inn, 5, 5, tint, 0.7);
    k.sheet("plain", [s * w / 2, 0, -0.1], [0, 0, 0.1 - depth], [0, H, 0], out, 1, 2, tint);
  }
  k.sheet("plain", [-w / 2, 0, -depth], [w, 0, 0], [0, H, 0], Z, Math.round(w * 2), 6, tint, 0.7);
  k.box("wood", 0.05 - w / 2, w / 2 - 0.05, CASE - 0.06, CASE + 0.1, -0.1, 0, OAK, "lr", 0.9, 1);
  k.box("plain", 0.1 - w / 2, w / 2 - 0.1, CASE - 0.075, CASE - 0.06, -0.07, -0.05, LAMP, "t", 1, 1, false);
}

function newArrivals(k: Kit, w: number): void {
  niche(k, w, 2, CREAM);
  const inner = w - 0.1;
  k.box("plain", -inner / 2, inner / 2, 0, 0.08, -1, -0.06, BLACK, "btk");
  for (let i = 0; i < 6; i++) k.box("wood", -inner / 2 + (i * inner) / 6 + 0.004, -inner / 2 + ((i + 1) * inner) / 6 - 0.004, 0.08, 0.7, -0.5, -0.012, OAK, "btk", 0.75, 1);
  k.box("wood", -inner / 2, inner / 2, 0.7, 0.74, -0.52, 0, OAK, "k");
  k.box("wood", -inner / 2, inner / 2, 0.74, 0.96, -1.02, -0.52, OAK, "bk", 0.7, 1);
  for (let i = 0; i < 11; i++) {
    const x = -inner / 2 + ((i + 0.5) * inner) / 11;
    k.pile(k.pick(32), x, 0.74, -0.27, 2 + k.pick(6), 0.2);
    if (i % 4 !== 2) k.pile(k.pick(32), x, 0.96, -0.78, 1 + k.pick(8), 0.2);
    else k.cover(k.pick(32), x, 0.96, -0.74, 0.25, 0.2, (k.rnd() - 0.5) * 0.4);
  }
  k.at(0, 0, 0.33 - 2, 0, () => k.cases(inner - 0.02, 2.35, 6, [2, 3, 4, 5]));
}

function pictureBooks(k: Kit, low: boolean, w: number): void {
  const wash: V3 = [0.5, 0.6, 0.55], inner = w - 0.1;
  niche(k, w, 2, wash);
  k.box("plain", -inner / 2, inner / 2, 0, 0.08, -1.3, -0.05, BLACK, "btk");
  for (let s = 0; s < 4; s++) {
    const y = 0.5 + s * 0.27, z = -s * 0.32;
    k.box("wood", -inner / 2, inner / 2, s ? y - 0.27 : 0.08, y, z - 0.33, z, OAK, "bk", 0.62, 1);
    k.box("wood", -inner / 2, inner / 2, y, y + 0.018, z - 0.016, z - 0.004, SMOKED, "bk");
    const count = 10 - (s % 2);
    for (let i = 0; i < count; i++) k.cover((i * 3 + s * 7 + k.pick(3)) % 32, (i + 0.5 - count / 2) * 0.285, y, z - 0.07, 0.215, 0.3);
  }
  for (const [x, id] of [[-0.95, 5], [0, 15], [0.95, 26]] as const) {
    k.box("wood", x - 0.36, x + 0.36, 1.62, 2.52, -1.99, -1.96, OAK, "k");
    k.quad("print", [x - 0.33, 1.65, -1.955], [x + 0.33, 1.65, -1.955], [x + 0.33, 2.49, -1.955], [x - 0.33, 2.49, -1.955], Z, k.coverTint(id), FULL, coverUV(id));
  }
  k.box("wood", -inner / 2, inner / 2, 0, 1.36, -1.98, -1.3, OAK, "bk", 0.6, 1);
  branch(k, low, -1.1, 1.36, -1.6, IVORY);
  branch(k, low, 1.15, 1.36, -1.62, [0.3, 0.42, 0.42]);
}

function cafe(k: Kit, low: boolean, w: number): void {
  niche(k, w, 2.6, [0.62, 0.62, 0.53]);
  const inner = w - 0.1, seg = low ? 8 : 14, half = inner / 2;
  // Fluted counter with a stone top.
  k.box("plain", -half, half, 0, 0.1, -0.6, -0.07, BLACK, "btk");
  k.box("wood", -half, half, 0.1, 0.9, -0.66, -0.035, mul(OAK, 0.6), "bt", 0.7, 1);
  const flutes = Math.round(inner / (low ? 0.13 : 0.065)), step = inner / flutes;
  for (let i = 0; i < flutes; i++) k.box("wood", -half + (i + 0.17) * step, -half + (i + 0.83) * step, 0.1, 0.9, -0.035, -0.008, OAK, "btk", 0.68, 1.05);
  k.box("plain", -half, half, 0.9, 0.945, -0.74, 0, STONE, "");
  // Pastry case: glass on a stone base, two lit shelves.
  const px = -2.05, pw = 0.95, top = 0.945;
  k.shadow(px, top, -0.36, 2.1, 0.72, 0.5);
  k.box("plain", px - pw, px + pw, top, top + 0.03, -0.62, -0.09, STEEL);
  k.box("plain", px - pw, px + pw, top + 0.43, top + 0.455, -0.62, -0.09, STEEL, "");
  k.box("plain", px - pw + 0.05, px + pw - 0.05, top + 0.42, top + 0.43, -0.15, -0.12, LAMP, "t", 1, 1, false);
  for (const s of [-1, 1]) k.box("plain", px + s * pw - 0.007, px + s * pw + 0.007, top, top + 0.45, -0.104, -0.09, BRASS);
  for (const [y, z, tier] of [[top + 0.03, -0.36, 0], [top + 0.225, -0.4, 1]] as const) {
    if (tier) k.box("plain", px - pw + 0.02, px + pw - 0.02, y - 0.012, y, z - 0.16, z + 0.14, [0.5, 0.56, 0.52], "k");
    for (let i = 0; i < (low ? 9 : 24); i++) {
      const cols = low ? 9 : 12, x = px - 0.84 + ((i % cols) * 1.68) / (cols - 1), d = z + (i < cols ? 0.07 : -0.08), kind = (Math.floor((i % cols) / 3) + tier) % 4;
      if (kind === 0) k.lathe("plain", x, y, d, [[0.042, 0], [0.056, 0.016], [0.05, 0.04], [0.03, 0.056], [0, 0.06]], seg, [0.64, 0.33, 0.11]);
      else if (kind === 1) {
        k.lathe("plain", x, y, d, [[0.044, 0], [0.055, 0.024], [0.049, 0.026], [0, 0.028]], seg, [0.6, 0.36, 0.15]);
        for (const [ox, oz] of [[0.02, 0], [-0.012, 0.02], [-0.012, -0.02]] as const) k.lathe("plain", x + ox, y + 0.026, d + oz, [[0.015, 0], [0.015, 0.012], [0, 0.022]], 6, [0.55, 0.04, 0.03]);
      } else if (kind === 2) {
        k.box("plain", x - 0.032, x + 0.032, y, y + 0.045, d - 0.055, d + 0.055, [0.8, 0.68, 0.45]);
        k.box("plain", x - 0.032, x + 0.032, y + 0.045, y + 0.062, d - 0.055, d + 0.055, [0.24, 0.32, 0.1]);
      } else k.lathe("plain", x, y, d, [[0.034, 0], [0.042, 0.01], [0.036, 0.052], [0.024, 0.056], [0, 0.046]], seg, [0.27, 0.1, 0.035]);
    }
  }
  // Two iced cakes on stands.
  for (const [x, icing] of [[-0.62, IVORY], [-0.12, [0.42, 0.17, 0.09]]] as const) {
    k.shadow(x, top, -0.34, 0.5, 0.5, 0.5);
    k.lathe("plain", x, top, -0.34, [[0.09, 0], [0.02, 0.02], [0.02, 0.1], [0.17, 0.115], [0.17, 0.125], [0, 0.125]], seg * 2, IVORY);
    k.lathe("plain", x, top + 0.125, -0.34, [[0.125, 0], [0.128, 0.09], [0.115, 0.1], [0, 0.1]], seg * 2, [...icing]);
    for (let i = 0; i < 8; i++) k.lathe("plain", x + 0.095 * Math.cos(i * 0.785), top + 0.223, -0.34 + 0.095 * Math.sin(i * 0.785), [[0.014, 0], [0.016, 0.012], [0, 0.026]], 6, [0.5, 0.05, 0.05]);
  }
  // Espresso machine from its guest side, warming cups on top, grinder beside it.
  k.shadow(1, top, -0.36, 1.15, 0.72, 0.6);
  k.box("plain", 0.6, 1.4, top + 0.05, top + 0.39, -0.62, -0.13, [0.55, 0.53, 0.49], "", 0.62, 1.1);
  k.box("wood", 0.68, 1.32, top + 0.12, top + 0.28, -0.13, -0.115, OAK, "k");
  k.box("plain", 0.6, 1.4, top + 0.345, top + 0.36, -0.13, -0.12, BRASS, "k");
  for (const x of [0.66, 1.3]) k.box("plain", x, x + 0.05, top, top + 0.05, -0.58, -0.17, STEEL);
  for (let i = 0; i < 12; i++) k.lathe("plain", 0.7 + (i % 6) * 0.12, top + 0.39, i < 6 ? -0.24 : -0.4, CUP, seg, i % 4 ? IVORY : GREEN);
  k.lathe("plain", 1.66, top, -0.34, [[0.08, 0], [0.085, 0.2], [0.1, 0.24], [0.115, 0.42], [0.105, 0.43], [0, 0.43]], seg, STEEL);
  // Saucers and a reading copy set down at the free end.
  for (const [x, z] of [[2.02, -0.26], [2.3, -0.4]] as const) {
    k.shadow(x, top, z, 0.24, 0.24, 0.45);
    k.lathe("plain", x, top, z, [[0.04, 0], [0.078, 0.014], [0.074, 0.017], [0, 0.007]], seg, IVORY);
    k.lathe("plain", x, top + 0.008, z, CUP, seg, IVORY);
    k.lathe("plain", x, top + 0.066, z, [[0.04, 0], [0, 0.0005]], seg, [0.2, 0.085, 0.03]);
  }
  k.openBook(2.62, top, -0.3, 0.13, 0.2);
  branch(k, low, 3, top, -0.42, [0.3, 0.42, 0.42]);
  // Back bar.
  k.sheet("wood", [-half, 0.94, -2.585], [inner, 0, 0], [0, 1.66, 0], Z, 12, 3, mul(OAK, 0.62));
  k.box("wood", -half, half, 0, 0.9, -2.58, -2.1, mul(OAK, 0.7), "bkt", 0.6, 1);
  k.box("plain", -half, half, 0.9, 0.94, -2.58, -2.07, STONE, "k");
  for (let l = 0; l < 3; l++) {
    const y = 1.36 + l * 0.4, count = low ? 15 : 28;
    k.box("wood", -half, half, y, y + 0.032, -2.58, -2.34, OAK, "klr");
    k.box("plain", -half, half, y - 0.008, y, -2.37, -2.355, LAMP, "tk", 1, 1, false);
    for (let i = 0; i < count; i++) {
      const x = -half + ((i + 0.5) * inner) / count;
      if ((i + l * 2) % 5 === 3) k.lathe("plain", x, y + 0.032, -2.46, [[0.05, 0], [0.055, 0.01], [0.055, 0.19], [0.038, 0.21], [0.038, 0.235], [0, 0.235]], seg, i % 2 ? [0.27, 0.15, 0.075] : [0.34, 0.38, 0.31]);
      else k.lathe("plain", x, y + 0.032, -2.46, CUP.map(([r, h]) => [r * 1.12, h * 1.3] as const), seg, i % 3 ? IVORY : [0.33, 0.29, 0.23]);
    }
  }
  for (const x of [-2.4, -1, 0.4, 1.8]) pendant(k, low, x, 1.95, -0.42, 0.17, GREEN);
  // Glass last, over everything it covers.
  k.quad("veil", [px - pw, top + 0.03, -0.092], [px + pw, top + 0.03, -0.092], [px + pw, top + 0.43, -0.092], [px - pw, top + 0.43, -0.092], Z, [1, 0.98, 0.94], [0.02, 0.05, 0.2, 0.06]);
  for (const s of [-1, 1]) k.quad("veil", [px + s * pw, top + 0.03, -0.6], [px + s * pw, top + 0.03, -0.1], [px + s * pw, top + 0.43, -0.1], [px + s * pw, top + 0.43, -0.6], [s, 0, 0], WHITE, [0.05, 0.05, 0.14, 0.14]);
}

/** A lamplit lounge reaching the outer wall, seen over an unbroken low bookcase. */
function readingRoom(k: Kit, low: boolean, w: number): void {
  const depth = 7 - AISLE - 0.02, inner = w - 0.1, seg = low ? 12 : 24;
  niche(k, w, depth, CREAM);
  k.cases(inner, 0.94, 2, [1], 0.4);
  for (let i = 0; i < 9; i++) {
    const x = -2.4 + i * 0.6, z = -0.2;
    if (i === 1) branch(k, low, x, 0.94, z, [0.3, 0.42, 0.42]);
    else if (i % 3 === 0) k.openBook(x, 0.94, z, 0.15, (k.rnd() - 0.5) * 0.3);
    else if (i % 3 === 1) k.cover(k.pick(32), x, 0.94, -0.17, 0.24, 0.2, (k.rnd() - 0.5) * 0.3);
    else k.pile(k.pick(32), x, 0.94, z, 3 + k.pick(6), 0.2);
  }
  k.at(0, 0, 0.33 - depth, 0, () => k.cases(inner - 0.02, CASE, 7, [3]));
  k.box("plain", -2.3, 2.3, 0, 0.012, -3.7, -1, [0.4, 0.22, 0.15]);
  k.box("plain", -2.18, 2.18, 0.012, 0.014, -3.58, -1.12, [0.58, 0.43, 0.3]);
  for (const cx of [-1.3, 1.3]) {
    k.shadow(cx, 0.014, -2.5, 0.8, 0.8, 0.5);
    k.lathe("plain", cx, 0.014, -2.5, [[0.2, 0], [0.03, 0.02], [0.025, 0.45], [0.1, 0.46]], seg, STEEL);
    k.lathe("wood", cx, 0.47, -2.5, [[0.27, 0], [0.29, 0.014], [0.285, 0.03], [0, 0.03]], seg, OAK);
    k.lathe("plain", cx + 0.12, 0.5, -2.42, CUP, seg, IVORY);
    k.pile(k.pick(32), cx - 0.08, 0.5, -2.54, 2, 0.17);
    for (const s of [-1, 1]) k.at(cx + s * 0.72, 0.014, -2.5, s * -1.15, () => {
      const cloth: V3 = s < 0 ? GREEN : [0.42, 0.2, 0.11], gap = 0.85;
      k.shadow(0, 0, 0, 1.05, 1.05, 0.6);
      k.lathe("plain", 0, 0.08, 0, [[0.3, 0], [0.31, 0.26], [0.28, 0.33], [0, 0.35]], seg, mul(cloth, 1.15));
      k.lathe("plain", 0, 0.08, 0, [[0.33, 0], [0.38, 0.34], [0.37, 0.66], [0.33, 0.7], [0.29, 0.66], [0.29, 0.3]], seg, cloth, true, 1, Math.PI / 2 + gap, Math.PI * 2 - gap * 2);
      for (const e of [-1, 1]) k.lathe("plain", 0.335 * Math.cos(Math.PI / 2 + e * gap), 0.08, 0.335 * Math.sin(Math.PI / 2 + e * gap), [[0.045, 0], [0.05, 0.64], [0.03, 0.69], [0, 0.7]], 8, cloth);
    });
  }
  // The pendants hang where the lamps are: world x -4.8, z 11.5 and 14.1.
  for (const x of [-1.3, 1.3]) pendant(k, low, x, 2.08, AISLE - 4.8, 0.36, [0.86, 0.76, 0.58]);
}

/** Covers in spectrum order on lit ledges, closing the aisle. All of it lies within 0.1 m of the south wall. */
function heroWall(k: Kit): void {
  const cols = 15, rows = 7, pitch = 0.296, rise = 0.395, foot = 0.34, half = AISLE;
  k.sheet("wood", [-half, 0, 0.006], [half * 2, 0, 0], [0, H, 0], Z, 12, 8, mul(SMOKED, 0.62), 0.6);
  k.box("wood", -half, half, 0, foot - 0.03, 0.006, 0.09, OAK, "bk", 0.7, 1);
  k.box("wood", -half, half, foot + rows * rise + 0.03, foot + rows * rise + 0.12, 0.006, 0.1, OAK, "k");
  k.box("plain", -half + 0.04, half - 0.04, foot + rows * rise + 0.018, foot + rows * rise + 0.03, 0.07, 0.09, LAMP, "t", 1, 1, false);
  for (let r = 0; r < rows; r++) {
    const y = foot + r * rise;
    k.box("wood", -half, half, y - 0.018, y, 0.006, 0.095, OAK, "klr", 0.75, 1);
    k.quad("plain", [-half, y - 0.019, 0.088], [half, y - 0.019, 0.088], [half, y - 0.019, 0.074], [-half, y - 0.019, 0.074], DOWN, LAMP, FULL, NO_UV, false);
    k.quad("veil", [-half, y + 0.22, 0.01], [half, y + 0.22, 0.01], [half, y + rise - 0.02, 0.01], [-half, y + rise - 0.02, 0.01], Z, [1, 0.72, 0.36], [0, 0, 0.5, 0.5]);
    for (let c = 0; c < cols; c++) {
      const grade = ((c / (cols - 1)) * 0.86 + (r / (rows - 1)) * 0.14) * (COVERS - 1) + (k.rnd() - 0.5) * 2.6;
      k.cover(Math.min(COVERS - 1, Math.max(0, Math.round(grade))), (c - (cols - 1) / 2) * pitch, y, 0.08, 0.252, 0.12, 0, 0.92 + k.rnd() * 0.16);
    }
  }
}

function shell(k: Kit, low: boolean): void {
  k.sheet("floor", [-7, 0, 0], [14, 0, 0], [0, 0, L], Y, low ? 14 : 20, low ? 20 : 40, WHITE);
  k.sheet("plain", [-7, H, 0], [14, 0, 0], [0, 0, L], DOWN, 14, low ? 10 : 20, [0.92, 0.88, 0.8]);
  for (const s of [-1, 1]) {
    k.sheet("plain", [s * 7, 0, 0], [0, 0, L], [0, H, 0], [-s, 0, 0], 10, 2, CREAM);
    k.sheet("plain", [s * AISLE, 0, L], [s * (7 - AISLE), 0, 0], [0, H, 0], [0, 0, -1], 4, 3, CREAM);
    // North wall and the doorway's oak lining, 5.2 m apart.
    k.box("wood", Math.min(s * 2.6, s * 2.7), Math.max(s * 2.6, s * 2.7), 0, H, 0, 0.15, OAK, "bt", 0.8, 1);
    k.box("plain", Math.min(s * 2.7, s * 7), Math.max(s * 2.7, s * 7), 0, H, 0.01, 0.14, CREAM, "btlr");
    // Strip lights over the aisle, their soft gleam on the polished floor, and the shelves' contact shadow.
    k.box("plain", s * 0.95 - 0.03, s * 0.95 + 0.03, 3.01, 3.07, 0.4, 19.6, STEEL, "b");
    k.quad("plain", [s * 0.95 - 0.026, 3.008, 0.4], [s * 0.95 + 0.026, 3.008, 0.4], [s * 0.95 + 0.026, 3.008, 19.6], [s * 0.95 - 0.026, 3.008, 19.6], DOWN, LAMP, FULL, NO_UV, false);
    for (let z = 1.5; z < L; z += 2) k.box("plain", s * 0.95 - 0.005, s * 0.95 + 0.005, 3.07, H, z - 0.005, z + 0.005, STEEL, "bt");
    k.shadow(s * 0.95, 0, 10, 0.7, 19.2, 0.2, [1, 0.86, 0.62]);
    k.quad("veil", [s * AISLE, 0.005, 0.16], [s * AISLE, 0.005, L], [s * (AISLE - 0.5), 0.005, L], [s * (AISLE - 0.5), 0.005, 0.16], Y, BLACK, [0.5, 0.5, 0, 0]);
  }
  k.quad("veil", [-AISLE, 0.006, 19.9], [AISLE, 0.006, 19.9], [AISLE, 0.006, 19.4], [-AISLE, 0.006, 19.4], Y, BLACK, [0.5, 0.5, 0, 0]);
  k.quad("plain", [-2.6, 0.003, 0.09], [2.6, 0.003, 0.09], [2.6, 0.003, 0.02], [-2.6, 0.003, 0.02], Y, BRASS);
  // Oak slats across the aisle above the strips.
  const cuts = low ? 2 : 4, span = (AISLE * 2) / cuts;
  for (let z = 0.5; z < L; z += 0.5) for (let i = 0; i < cuts; i++) k.box("wood", -AISLE + i * span, -AISLE + (i + 1) * span, 3.16, H, z - 0.022, z + 0.022, OAK, "tlr", 0.95, 0.7);
}

export function seibuArrival(T: Three, low: boolean, openToFlight = false): THREE.Group {
  const paint = seeded(2312), art = drawArt(T, low, paint), k = modeller(T, low, art, seeded(2311));
  /** Runs fn with local z = 0 on the edge of the aisle, facing it, and x along it between z0 and z1. */
  const along = (side: -1 | 1, z0: number, z1: number, fn: (w: number) => void): void =>
    k.at(side * AISLE, 0, (z0 + z1) / 2, (-side * Math.PI) / 2, () => fn(z1 - z0));

  shell(k, low);
  if (!openToFlight) k.at(0, 0, L, Math.PI, () => heroWall(k));
  // Everything with a fixed cost goes first; the bookcases then spend what is left on separate spines.
  along(-1, 5, 8.4, (w) => newArrivals(k, w));
  along(1, 3.4, 6.4, (w) => pictureBooks(k, low, w));
  along(1, 9, 15.6, (w) => cafe(k, low, w));
  along(-1, 10, 15.6, (w) => readingRoom(k, low, w));
  along(-1, 0.16, 5, (w) => k.cases(w, CASE, 7, [4]));
  along(1, 0.16, 3.4, (w) => k.cases(w, CASE, 7, [3, 4]));
  along(-1, 8.4, 10, (w) => k.cases(w, CASE, 7, [2, 3, 4, 5]));
  along(1, 6.4, 9, (w) => k.cases(w, CASE, 7, [4]));
  along(-1, 15.6, 19.99, (w) => k.cases(w, CASE, 7, [3]));
  along(1, 15.6, 19.99, (w) => k.cases(w, CASE, 7, [4]));

  const maps: Partial<Record<Name, THREE.CanvasTexture | null>> = { floor: floorMap(T, low, paint), wood: oakMap(T, low, paint), print: art.atlas };
  const bare: Partial<Record<Name, number>> = { floor: 0xdcd4c5, wood: 0xc9a67c };
  const group = new T.Group();
  group.name = "seibu-arrival";
  for (const [name, part] of k.parts) {
    const veil = name === "veil", map = maps[name] ?? null, geometry = new T.BufferGeometry();
    geometry.setAttribute("position", new T.Float32BufferAttribute(part.pos, 3));
    geometry.setAttribute("color", new T.Float32BufferAttribute(part.col, veil ? 4 : 3));
    if (part.uv.length) geometry.setAttribute("uv", new T.Float32BufferAttribute(part.uv, 2));
    geometry.setIndex(part.idx);
    const material = new T.MeshBasicMaterial({ vertexColors: true, map, transparent: veil, depthWrite: !veil });
    if (!map) material.color.setHex(bare[name] ?? 0xffffff);
    const mesh = new T.Mesh(geometry, material);
    mesh.name = `seibu-arrival-${name}`;
    group.add(mesh);
  }
  return group;
}
