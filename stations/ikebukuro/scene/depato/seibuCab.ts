// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
/**
 * 2026-12-23 JST. Illustrative passenger lift cab for the isolated floor preview. The design is original: it records no
 * real cab, and the call buttons are deliberately blank because the served floors and fittings are not surveyed.
 *
 * Metres. Interior x ±1.25, y 0..2.65, z 0..2.35, seen from about (0, 1.56, 1.65). The doorway is x ±0.775, y 0..2.25
 * in the z = 0 wall. Doors and sill reach back to z = -0.13, so a store floor belongs beyond that.
 *
 * Every surface is unlit: `shade` bakes the lamps into vertex colours. Seven draws. The caller disposes materials and
 * its textures.
 */
import type * as THREE from "three";

type V = readonly [x: number, y: number, z: number];
/** A wall's own axes: right, up and out of the surface, with r × u = n. */
type Frame = { o: V; r: V; u: V; n: V };
type Tone = { c: V; a: number; glow: boolean };
/** Growing geometry. `tile` is the texture size in metres, 0 for one image per face; `slip` offsets it between faces. */
type Sheet = { p: number[]; n: number[]; t: number[]; c: number[]; ix: number[]; tile: number; slip: number };

const X = 1.25, H = 2.65, D = 2.35, DOOR = 0.775, HEAD = 2.25;
/** The rubber nose of each door hides the meeting seam, and clears the doorway too when open. */
const NOSE = 0.012, TRAVEL = DOOR + NOSE;
const SPOT_X = 0.4, SPOT_Z = [0.6, 1.18, 1.76], SLOT_X = 0.82;
const LAMPS = [
  ...[-SPOT_X, SPOT_X].flatMap(x => SPOT_Z.map(z => ({ x, z, power: 1.15 }))),
  ...[-SLOT_X, SLOT_X].flatMap(x => [0.35, 0.9, 1.45, 2].map(z => ({ x, z, power: 0.5 }))),
];

const FRONT: Frame = { o: [0, 0, 0], r: [1, 0, 0], u: [0, 1, 0], n: [0, 0, 1] };
const LEFT: Frame = { o: [-X, 0, D], r: [0, 0, -1], u: [0, 1, 0], n: [1, 0, 0] };
const RIGHT: Frame = { o: [X, 0, 0], r: [0, 0, 1], u: [0, 1, 0], n: [-1, 0, 0] };
const BACK: Frame = { o: [X, 0, D], r: [-1, 0, 0], u: [0, 1, 0], n: [0, 0, -1] };
const FLOOR: Frame = { o: [0, 0, 0], r: [1, 0, 0], u: [0, 0, -1], n: [0, 1, 0] };
const CEILING: Frame = { o: [-X, H, 0], r: [1, 0, 0], u: [0, 0, 1], n: [0, -1, 0] };

const sub = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const mix = (a: V, b: V, k: number): V => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
const unit = (a: V): V => { const l = Math.hypot(...a); return [a[0] / l, a[1] / l, a[2] / l]; };
const turn = (f: Frame, u: number, v: number, w: number): V =>
  [0, 1, 2].map(i => f.r[i]! * u + f.u[i]! * v + f.n[i]! * w) as unknown as V;
const at = (f: Frame, u: number, v: number, w: number): V => {
  const q = turn(f, u, v, w);
  return [f.o[0] + q[0], f.o[1] + q[1], f.o[2] + q[2]];
};

/** Baked light in linear colour: soft fill, the ceiling lamps, darker inside corners, then a gentle shoulder. */
function shade([x, y, z]: V, n: V, tone: Tone): V {
  if (tone.glow) return tone.c;
  let e = 0.46 + 0.36 * Math.max(0, -n[1]);
  for (const lamp of LAMPS) {
    const dx = lamp.x - x, dy = 2.6 - y, dz = lamp.z - z;
    if (dy <= 0) continue;
    const d2 = dx * dx + dy * dy + dz * dz, facing = dx * n[0] + dy * n[1] + dz * n[2];
    if (facing > 0) e += lamp.power * facing * dy * dy / (d2 * Math.sqrt(d2) * (d2 + 0.12));
  }
  const corner = (gap: number, along: number) => 1 - 0.42 * (1 - Math.abs(along)) * Math.exp(-Math.max(0, gap) / 0.1);
  e *= corner(X - Math.abs(x), n[0]) * corner(y, n[1]) * corner(H - y, n[1]) * corner(z, n[2]) * corner(D - z, n[2]);
  // The doors stand behind the header, which shades their top edge.
  if (z < 0) e *= 0.5 + 0.44 * Math.min(1, Math.max(0, (HEAD - y) / 0.28));
  return [1 - Math.exp(-tone.c[0] * e * 1.04), 1 - Math.exp(-tone.c[1] * e), 1 - Math.exp(-tone.c[2] * e * 0.94)];
}

const sheet = (tile: number, slip = 0): Sheet => ({ p: [], n: [], t: [], c: [], ix: [], tile, slip });

function vertex(s: Sheet, p: V, n: V, u: number, v: number, tone: Tone) {
  s.p.push(...p); s.n.push(...n); s.t.push(u, v); s.c.push(...shade(p, n, tone), tone.a);
  return s.p.length / 3 - 1;
}

/** A flat four-sided face, counter-clockwise from the front, cut up so the baked light can vary across it. */
function face(s: Sheet, a: V, b: V, c: V, d: V, tone: Tone, step: number) {
  const wide = Math.hypot(...sub(b, a)), tall = Math.hypot(...sub(d, a)), n = unit(cross(sub(b, a), sub(d, a)));
  const nu = Math.max(1, Math.round(wide / step)), nv = Math.max(1, Math.round(tall / step));
  const su = s.tile ? wide / s.tile : 1, sv = s.tile ? tall / s.tile : 1, slip = (a[0] + a[1] + a[2]) * s.slip;
  const first = s.p.length / 3;
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
    vertex(s, mix(mix(a, b, i / nu), mix(d, c, i / nu), j / nv), n, slip + su * i / nu, sv * j / nv, tone);
  }
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
    const q = first + j * (nu + 1) + i, up = q + nu + 1;
    s.ix.push(q, q + 1, up + 1, q, up + 1, up);
  }
}

const COARSE = 9;
const plate = (s: Sheet, f: Frame, u0: number, u1: number, v0: number, v1: number, w: number, tone: Tone, step = COARSE) =>
  face(s, at(f, u0, v0, w), at(f, u1, v0, w), at(f, u1, v1, w), at(f, u0, v1, w), tone, step);

/** A raised block from w0 to w1 without a back; `bevel` insets its front. */
function slab(s: Sheet, f: Frame, u0: number, u1: number, v0: number, v1: number, w0: number, w1: number, tone: Tone, step = COARSE, bevel = 0) {
  const base = [at(f, u0, v0, w0), at(f, u1, v0, w0), at(f, u1, v1, w0), at(f, u0, v1, w0)];
  const top = [at(f, u0 + bevel, v0 + bevel, w1), at(f, u1 - bevel, v0 + bevel, w1), at(f, u1 - bevel, v1 - bevel, w1), at(f, u0 + bevel, v1 - bevel, w1)];
  face(s, top[0]!, top[1]!, top[2]!, top[3]!, tone, step);
  for (let i = 0; i < 4; i++) { const k = (i + 1) % 4; face(s, base[i]!, base[k]!, top[k]!, top[i]!, tone, COARSE); }
}

/** A turned part about the frame's n axis. Profile rows are [radius, w], from the base outward and round to the tip. */
function lathe(s: Sheet, f: Frame, u: number, v: number, profile: readonly (readonly [number, number])[], tones: readonly Tone[], sides: number) {
  for (let k = 0; k + 1 < profile.length; k++) {
    const [r0, w0] = profile[k]!, [r1, w1] = profile[k + 1]!, tone = tones[Math.min(k, tones.length - 1)]!;
    const slope = Math.hypot(r1 - r0, w1 - w0), out = (w1 - w0) / slope, along = (r0 - r1) / slope;
    const first = s.p.length / 3;
    for (let i = 0; i <= sides; i++) {
      const angle = 2 * Math.PI * i / sides, cos = Math.cos(angle), sin = Math.sin(angle);
      const n = turn(f, cos * out, sin * out, along);
      vertex(s, at(f, u + r0 * cos, v + r0 * sin, w0), n, i / sides, w0, tone);
      vertex(s, at(f, u + r1 * cos, v + r1 * sin, w1), n, i / sides, w1, tone);
    }
    for (let i = 0; i < sides; i++) {
      const q = first + i * 2;
      if (r0 > 0) s.ix.push(q, q + 2, q + 3);
      if (r1 > 0) s.ix.push(q, q + 3, q + 1);
    }
  }
}

/** Fills a canvas from linear colours. */
function pixels(g: CanvasRenderingContext2D, colour: (x: number, y: number) => V) {
  const { width, height } = g.canvas, image = g.createImageData(width, height);
  for (let y = 0, i = 0; y < height; y++) for (let x = 0; x < width; x++) {
    for (const value of colour(x, y)) image.data[i++] = 255 * Math.min(1, Math.max(0, value)) ** (1 / 2.2);
    image.data[i++] = 255;
  }
  g.putImageData(image, 0, 0);
}

export function seibuCab(T: typeof THREE, low: boolean): { group: THREE.Group; update(open: number, level: string): void } {
  const STEP = low ? 0.2 : 0.1, SIDES = low ? 8 : 16, SIZE = low ? 128 : 512;
  let seed = 23;
  const random = () => (seed = Math.imul(1664525, seed) + 1013904223 >>> 0) / 4294967296;
  const tone = (hex: string, gain = 1, glow = false, a = 1): Tone => {
    const { r, g, b } = new T.Color(hex);
    return { c: [r * gain, g * gain, b * gain], a, glow };
  };

  const IVORY = tone("#ece2cf"), TAUPE = tone("#a99a86"), WHITE = tone("#f3efe6"), SHADOW = tone("#1d1a18"), GLASS = tone("#0c0d10");
  const STEEL = tone("#d3cdc2"), DOORS = tone("#cbc2b2"), CHAMPAGNE = tone("#d8b27c"), RUBBER = tone("#191817");
  const LAMP = tone("#fff6e4", 1, true), HALO = tone("#ffdca4", 1, true), RING = tone("#ffdca4", 0.4, true), CARPET = "#6d3a40";

  // ---- Surfaces -----------------------------------------------------------------------------------------------------
  const paint = sheet(1), steel = sheet(1, 0.73), carpet = sheet(0.5), door = sheet(1, 0.73), veil = sheet(0), readout = sheet(0);

  function dressWall(f: Frame, width: number) {
    plate(paint, f, 0, width, 0, H, 0, SHADOW);
    slab(steel, f, 0, width, 0, 0.2, 0, 0.016, STEEL, STEP, 0.003);
    slab(steel, f, 0, width, 0.812, 0.968, 0, 0.01, STEEL, STEP, 0.002);
    slab(steel, f, 0, width, H - 0.045, H, 0, 0.03, STEEL, STEP);
    for (const u of [0, width - 0.03]) slab(steel, f, u, u + 0.03, 0, H, 0, 0.02, STEEL, STEP, 0.003);
    const pitch = (width - 0.06) / 3;
    for (let i = 0; i < 3; i++) {
      const u0 = 0.036 + pitch * i, u1 = u0 + pitch - 0.012;
      slab(paint, f, u0, u1, 0.212, 0.8, 0, 0.012, TAUPE, STEP, 0.006);
      slab(paint, f, u0, u1, 0.98, 2.592, 0, 0.012, IVORY, STEP, 0.006);
      // Soft vertical gleams on the enamel, and the lamp scallop near the top.
      plate(veil, f, u0 + 0.1, u0 + 0.3, 1.02, 2.56, 0.0135, tone("#fff7e8", 1, true, 0.2));
      plate(veil, f, u0 + 0.34, u0 + 0.42, 1.1, 2.5, 0.0138, tone("#fff7e8", 1, true, 0.13));
      plate(veil, f, u0 + 0.02, u1 - 0.02, 1.95, 2.58, 0.0141, tone("#ffe9c4", 1, true, 0.2));
    }
    plate(veil, f, 0.08, width - 0.08, 0.78, 0.9, 0.0145, tone("#120d0a", 1, true, 0.42));
    // Handrail: a tube along the wall on three turned brackets.
    const rail: Frame = { o: at(f, 0, 0.89, 0.075), r: f.u, u: f.n, n: f.r }, end = width - 0.14, rows = low ? 5 : 10;
    lathe(steel, rail, 0, 0, [
      [0, 0.128], [0.013, 0.13], [0.019, 0.14],
      ...Array.from({ length: rows }, (_, i): [number, number] => [0.019, 0.14 + (end - 0.14) * (i + 1) / rows]),
      [0.013, end + 0.01], [0, end + 0.012],
    ], [STEEL], SIDES);
    for (const u of [0.3, width / 2, width - 0.3]) {
      lathe(steel, f, u, 0.89, [[0.03, 0.01], [0.028, 0.016], [0.009, 0.018], [0.009, 0.07]], [STEEL], SIDES);
    }
  }
  dressWall(LEFT, D);
  dressWall(RIGHT, D);
  dressWall(BACK, 2 * X);

  // Front wall: two returns and a header around the doorway; its trim stays outside the clear opening.
  for (const side of [-1, 1]) {
    const span = (a: number, b: number): [number, number] => side > 0 ? [a, b] : [-b, -a];
    slab(steel, FRONT, ...span(DOOR, X), 0, H, -0.02, 0, STEEL, STEP);
    slab(steel, FRONT, ...span(DOOR, DOOR + 0.022), 0, HEAD + 0.022, 0, 0.007, CHAMPAGNE, STEP, 0.002);
    plate(veil, FRONT, ...span(1.15, 1.23), 0.3, 2.5, 0.002, tone("#fff7e8", 1, true, 0.2));
    slab(paint, FRONT, ...span(DOOR + 0.022, X), 0, 0.06, 0, 0.008, SHADOW);
  }
  slab(steel, FRONT, -DOOR - 0.02, DOOR + 0.02, HEAD, H, -0.02, -0.0015, STEEL, STEP); // laps behind the returns
  slab(steel, FRONT, -DOOR, DOOR, HEAD, HEAD + 0.022, -0.005, 0.007, CHAMPAGNE, STEP, 0.002);
  slab(steel, FRONT, -X, X, H - 0.045, H, 0, 0.03, STEEL, STEP);

  // Floor readouts: over the doors, and by the rider's eye line on the right return. Both show one texture.
  slab(paint, FRONT, -0.17, 0.17, 2.36, 2.53, 0, 0.012, GLASS, COARSE, 0.004);
  plate(readout, FRONT, -0.14, 0.14, 2.375, 2.515, 0.0125, LAMP);
  slab(steel, FRONT, 0.875, 1.135, 0.9, 1.82, 0, 0.007, DOORS, STEP, 0.003);
  slab(paint, FRONT, 0.905, 1.105, 1.68, 1.79, 0.006, 0.01, GLASS, COARSE, 0.002);
  plate(readout, FRONT, 0.915, 1.095, 1.69, 1.78, 0.0105, LAMP);
  for (let i = 0; i < 5; i++) slab(paint, FRONT, 0.965, 1.045, 1.585 + i * 0.013, 1.59 + i * 0.013, 0.006, 0.0075, SHADOW);
  for (let i = 0; i < 12; i++) {
    lathe(paint, FRONT, i % 2 ? 1.055 : 0.955, 1.02 + 0.092 * Math.floor(i / 2),
      [[0.025, 0.007], [0.024, 0.01], [0.02, 0.0105], [0.0185, 0.014], [0, 0.0148]], [TAUPE, TAUPE, RING, WHITE], SIDES);
  }
  for (const u of [0.89, 1.12]) for (const v of [0.916, 1.804]) {
    lathe(paint, FRONT, u, v, [[0.005, 0.007], [0.004, 0.0085], [0, 0.0085]], [TAUPE], 8);
  }

  // Ceiling: a dropped centre panel with six downlights between two light slots, and two air grilles.
  plate(paint, CEILING, 0, 2 * X, 0, D, 0, WHITE, STEP);
  slab(paint, CEILING, 0.53, 1.97, 0.3, 2.05, 0, 0.03, WHITE, STEP, 0.006);
  for (const x of [-SLOT_X, SLOT_X]) {
    const u = X + x;
    plate(veil, CEILING, u - 0.2, u + 0.2, 0.05, 2.3, 0.003, tone("#ffe6ba", 1, true, 0.6));
    slab(steel, CEILING, u - 0.036, u + 0.036, 0.22, 2.13, 0, 0.009, STEEL, STEP, 0.002);
    slab(paint, CEILING, u - 0.026, u + 0.026, 0.23, 2.12, 0.008, 0.0105, LAMP);
  }
  for (const x of [-SPOT_X, SPOT_X]) for (const z of SPOT_Z) {
    const u = X + x;
    plate(veil, CEILING, u - 0.19, u + 0.19, z - 0.19, z + 0.19, 0.0315, tone("#ffe6ba", 1, true, 0.55));
    lathe(paint, CEILING, u, z, [[0.066, 0.03], [0.063, 0.036], [0.053, 0.037], [0.044, 0.0365], [0.036, 0.0362], [0, 0.036]],
      [TAUPE, WHITE, SHADOW, HALO, LAMP], SIDES);
    // Its pool of light on the carpet.
    plate(veil, FLOOR, x - 0.38, x + 0.38, -z - 0.38, 0.38 - z, 0.002, tone("#ffd7a8", 1, true, 0.07));
  }
  for (const v of [0.12, 2.17]) for (let i = 0; i < 4; i++) {
    slab(paint, CEILING, 0.85, 1.65, v + i * 0.018, v + 0.009 + i * 0.018, 0, 0.002, SHADOW);
  }

  // Quarter-turned carpet tiles, then a ribbed threshold and the sill groove the doors run in.
  for (let i = 0; i < 5; i++) for (let j = 0; j < 5; j++) {
    const u = -X + i * 0.5, v = -D + j * 0.5, top = Math.min(0, v + 0.5);
    const [a, b, c, d] = [at(FLOOR, u, v, 0), at(FLOOR, u + 0.5, v, 0), at(FLOOR, u + 0.5, top, 0), at(FLOOR, u, top, 0)];
    const cloth = tone(CARPET, 0.93 + 0.14 * random());
    if ((i + j) % 2) face(carpet, a, b, c, d, cloth, STEP); else face(carpet, b, c, d, a, cloth, STEP);
  }
  slab(steel, FLOOR, -DOOR - 0.12, DOOR + 0.12, -0.07, 0.13, 0, 0.004, STEEL, STEP, 0.001);
  slab(paint, FLOOR, -DOOR - 0.12, DOOR + 0.12, 0.019, 0.066, 0.003, 0.0045, SHADOW);
  for (const v of [-0.06, -0.049, -0.038, -0.027, -0.016, -0.005, 0.006, 0.076, 0.087, 0.098, 0.109, 0.12]) {
    slab(steel, FLOOR, -DOOR, DOOR, v, v + 0.005, 0.004, 0.0062, CHAMPAGNE, STEP, 0.001);
  }

  // One leaf, meeting edge at x = 0. It overlaps the jamb and header and runs below the sill, so nothing shows round it.
  slab(door, FRONT, 0, DOOR + 0.045, -0.01, HEAD + 0.05, -0.06, -0.025, DOORS, STEP, 0.004);
  slab(door, FRONT, -NOSE, 0.01, -0.01, HEAD + 0.05, -0.055, -0.036, RUBBER);
  slab(door, FRONT, 0.1, 0.675, 0.3, 2.05, -0.026, -0.0235, STEEL, STEP, 0.002);
  for (const u of [0.085, 0.684]) slab(door, FRONT, u, u + 0.006, 0.285, 2.065, -0.026, -0.0225, CHAMPAGNE, STEP, 0.001);
  for (const v of [0.285, 2.059]) slab(door, FRONT, 0.085, 0.69, v, v + 0.006, -0.026, -0.0227, CHAMPAGNE, STEP, 0.001);

  // ---- Textures: null without a canvas, which leaves the baked colours ----------------------------------------------
  function texture(width: number, height: number, draw: (g: CanvasRenderingContext2D) => void) {
    const canvas = typeof document === "undefined" ? null : document.createElement("canvas");
    if (canvas) { canvas.width = width; canvas.height = height; }
    const g = canvas?.getContext("2d");
    if (!canvas || !g) return null;
    draw(g);
    const map = new T.CanvasTexture(canvas);
    map.colorSpace = T.SRGBColorSpace;
    map.anisotropy = low ? 2 : 8;
    return map;
  }
  const tiled = (map: THREE.CanvasTexture | null) => { if (map) map.wrapS = map.wrapT = T.RepeatWrapping; return map; };

  const hairline = tiled(texture(SIZE, SIZE, g => {
    const lines = Array.from({ length: SIZE }, () => ({ depth: random() - 0.5, waves: 1 + Math.floor(random() * 4), phase: random() * 7 }));
    pixels(g, (x, y) => {
      const { depth, waves, phase } = lines[x]!, a = 2 * Math.PI * x / SIZE;
      const v = 0.84 + 0.06 * Math.cos(a) + 0.035 * Math.cos(2 * a + 1) + 0.13 * depth + 0.03 * Math.sin(2 * Math.PI * waves * y / SIZE + phase);
      return [v, v, v];
    });
  }));
  const pile = tiled(texture(SIZE / 2, SIZE / 2, g => pixels(g, (x, y) => {
    const seam = Math.min(x, y, SIZE / 2 - 1 - x, SIZE / 2 - 1 - y) < 1 ? 0.5 : 1;
    const v = seam * (0.62 + 0.26 * random() + (y % 4 < 2 ? 0.1 : 0)), fleck = random() > 0.965 ? 0.45 : 0;
    return [v + fleck * 0.6, v + fleck, v + fleck * 0.8];
  })));
  const soft = texture(64, 64, g => {
    const fade = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    for (const [stop, alpha] of [[0, 1], [0.35, 0.68], [0.7, 0.18], [1, 0]] as const) fade.addColorStop(stop, `rgba(255,255,255,${alpha})`);
    g.fillStyle = fade; g.fillRect(0, 0, 64, 64);
  });
  let pen: CanvasRenderingContext2D | null = null;
  const digits = texture(256, 128, g => { pen = g; });
  // What polished metal reflects: the cab itself, traced from its middle. It makes the gleams move as the rider turns.
  const mirror = low ? null : texture(256, 128, g => pixels(g, (px, py) => {
    const azimuth = 2 * Math.PI * ((px + 0.5) / 256 - 0.5), height = Math.PI * (0.5 - (py + 0.5) / 128);
    const d: V = [Math.cos(azimuth) * Math.cos(height), Math.sin(height), Math.sin(azimuth) * Math.cos(height)], from: V = [0, 1.45, 1.2];
    const reach = [X / Math.abs(d[0]), (d[1] > 0 ? H - from[1] : from[1]) / Math.abs(d[1]), (d[2] > 0 ? D - from[2] : from[2]) / Math.abs(d[2])];
    const t = Math.min(...reach), axis = reach.indexOf(t);
    const p: V = [from[0] + d[0] * t, from[1] + d[1] * t, from[2] + d[2] * t], [x, y, z] = p;
    const n = [0, 1, 2].map(i => i === axis ? -Math.sign(d[i]!) : 0) as unknown as V;
    if (axis === 1 && d[1] > 0) {
      const slot = Math.abs(Math.abs(x) - SLOT_X) < 0.05 && z > 0.22 && z < 2.13;
      const spot = SPOT_Z.some(at => Math.hypot(Math.abs(x) - SPOT_X, z - at) < 0.07);
      return shade(p, n, slot || spot ? LAMP : WHITE);
    }
    if (axis === 1) return shade(p, n, tone(CARPET, 0.7));
    const metal = y < 0.2 || (y > 0.81 && y < 0.97) || (axis === 2 && d[2] < 0);
    return shade(p, n, metal ? DOORS : y < 0.81 ? TAUPE : IVORY);
  }));
  if (mirror) mirror.mapping = T.EquirectangularReflectionMapping;

  // ---- Meshes -------------------------------------------------------------------------------------------------------
  const group = new T.Group();
  group.name = "seibu-cab";
  function material(map: THREE.Texture | null, reflectivity = 0) {
    const envMap = reflectivity ? mirror : null;
    const made = new T.MeshBasicMaterial({ map, envMap, reflectivity, combine: T.MixOperation, vertexColors: true, toneMapped: false });
    return made;
  }
  function add(name: string, s: Sheet, look: THREE.MeshBasicMaterial) {
    const geometry = new T.BufferGeometry();
    geometry.setAttribute("position", new T.Float32BufferAttribute(s.p, 3));
    geometry.setAttribute("normal", new T.Float32BufferAttribute(s.n, 3));
    geometry.setAttribute("uv", new T.Float32BufferAttribute(s.t, 2));
    geometry.setAttribute("color", new T.Float32BufferAttribute(s.c, 4));
    geometry.setIndex(s.ix);
    const mesh = new T.Mesh(geometry, look);
    mesh.name = `seibu-cab-${name}`;
    group.add(mesh);
    return mesh;
  }
  const metal = material(hairline, 0.3);
  add("paint", paint, material(null, 0.07));
  add("steel", steel, metal);
  add("carpet", carpet, material(pile));
  const screen = material(digits);
  if (!digits) screen.color.set("#1a0f06");
  add("readout", readout, screen);
  if (soft) {
    const glaze = material(soft);
    glaze.transparent = true;
    glaze.depthWrite = false;
    add("veil", veil, glaze);
  }
  const right = add("door-right", door, metal), left = new T.Mesh(right.geometry, metal);
  left.name = "seibu-cab-door-left";
  left.scale.x = -1;
  group.add(left);

  function drawLevel(level: string) {
    if (!pen || !digits) return;
    pen.fillStyle = "#0a0806"; pen.fillRect(0, 0, 256, 128);
    pen.font = "700 104px ui-monospace, Menlo, Consolas, monospace";
    pen.textAlign = "center"; pen.textBaseline = "middle";
    pen.shadowColor = "#ff7a1c"; pen.shadowBlur = 14;
    pen.fillStyle = "#ffb04a"; pen.fillText(level, 128, 68, 232);
    pen.shadowBlur = 0;
    // Cut the glyphs into a dot matrix.
    pen.fillStyle = "rgba(10,8,6,0.62)";
    for (let i = 0; i < 256; i += 5) { pen.fillRect(i, 0, 1.4, 128); pen.fillRect(0, i, 256, 1.4); }
    digits.needsUpdate = true;
  }

  let gap: number | undefined, shown: string | undefined;
  function update(open: number, level: string) {
    const next = Math.min(1, Math.max(0, open));
    if (next !== gap) { gap = next; right.position.x = next * TRAVEL; left.position.x = -next * TRAVEL; }
    if (level !== shown) { shown = level; drawLevel(level); }
  }
  update(0, "");
  return { group, update };
}
