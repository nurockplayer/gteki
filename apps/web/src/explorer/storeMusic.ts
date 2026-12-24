// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
// P’PARCO's two single-tenant music floors: a record listening station and an acoustic
// guitar display on the neutral 4 m counter. Original props that depict categories, not
// inventory, with no lettering. Parts are laid out as a shopper sees them (u right, v up from
// the counter top, w towards the shopper) and merged into a satin and a gloss mesh.
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { CounterBox } from "./storeInteriorViews.ts";

type P3 = [u: number, v: number, w: number];
const JACKETS = [0xc8513a, 0x1f5f66, 0xe0aa3e, 0x3b3f63, 0xeadfc8, 0x7f9a76, 0xd98a77, 0x6d4257, 0x2c3136, 0xb9c7c4];
const OAK = 0xc79a63, WALNUT = 0x6b4129, DARK = 0x24211f, CREAM = 0xeee3cb, BRASS = 0xc9a25a, STEEL = 0xb9bcc0;
const jacket = (n: number) => JACKETS[n % JACKETS.length]!;
const jitter = (n: number) => Math.abs(Math.sin(n * 12.9898) * 43758.5453) % 1 - 0.5;

function pose(u: number, v: number, w: number, leanBack = 0, yaw = 0, scale = 1) {
  return new THREE.Matrix4().compose(new THREE.Vector3(u, v, w),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(-leanBack, yaw, 0, "YXZ")), new THREE.Vector3(scale, scale, scale));
}

/** Skin a counter-clockwise outline through [scale about (0, cv), w] rings, from the back to the front. */
function loft(outline: readonly THREE.Vector2[], cv: number, rings: readonly (readonly [number, number])[]) {
  const n = outline.length, position: number[] = [], mix: number[] = [], index: number[] = [];
  rings.forEach(([s, w], r) => outline.forEach((p, i) => {
    position.push(p.x * s, cv + (p.y - cv) * s, w);
    mix.push(1 - s);
    if (!r) return;
    const j = (i + 1) % n, a = (r - 1) * n, b = r * n;
    if (rings[r - 1]![0]) index.push(a + i, a + j, b + i);
    if (s) index.push(a + j, b + j, b + i);
  }));
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute("mix", new THREE.Float32BufferAttribute(mix, 1));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

function kit() {
  const satin: THREE.BufferGeometry[] = [], gloss: THREE.BufferGeometry[] = [];
  const frame = new THREE.Matrix4();
  /** Bake one part. Tall parts darken towards their foot; lofts blend from `color` at the rim to `core`. */
  const add = (shape: THREE.BufferGeometry, color: number, at: THREE.Matrix4, shiny = false, core = color) => {
    const g = shape.index ? shape.toNonIndexed() : shape, mix = g.getAttribute("mix");
    g.deleteAttribute("uv").deleteAttribute("mix");
    g.applyMatrix4(at.premultiply(frame)).computeBoundingBox();
    const p = g.getAttribute("position"), rgb = new Float32Array(p.count * 3);
    const low = g.boundingBox!.min.y, rise = g.boundingBox!.max.y - low;
    const rim = new THREE.Color(color), middle = new THREE.Color(core), c = new THREE.Color();
    for (let i = 0; i < p.count; i++) {
      c.copy(rim);
      if (mix) c.lerp(middle, Math.min(1, mix.getX(i) * 1.9));
      c.multiplyScalar(rise > 0.03 ? 0.76 + 0.24 * (p.getY(i) - low) / rise : 1).toArray(rgb, i * 3);
    }
    g.setAttribute("color", new THREE.BufferAttribute(rgb, 3));
    (shiny ? gloss : satin).push(g);
  };
  return {
    satin, gloss, frame, add,
    box: (u: number, v: number, w: number, du: number, dv: number, dw: number, color: number, shiny = false) =>
      add(new THREE.BoxGeometry(du, dv, dw), color, pose(u, v, w), shiny),
    /** Upright round. */
    post: (u: number, v: number, w: number, r: number, h: number, color: number, segments = 16, shiny = false) =>
      add(new THREE.CylinderGeometry(r, r, h, segments), color, pose(u, v, w), shiny),
    /** Round whose flat end faces the shopper. */
    knob: (u: number, v: number, w: number, r: number, h: number, color: number, segments = 12, shiny = false) =>
      add(new THREE.CylinderGeometry(r, r, h, segments).rotateX(Math.PI / 2), color, pose(u, v, w), shiny),
    rod: (from: P3, to: P3, r: number, color: number, segments = 6, shiny = false) => {
      const a = new THREE.Vector3(...from), along = new THREE.Vector3(...to).sub(a), length = along.length();
      const turn = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), along.clone().normalize());
      add(new THREE.CylinderGeometry(r, r, length, segments), color,
        new THREE.Matrix4().compose(a.addScaledVector(along, 0.5), turn, new THREE.Vector3(1, 1, 1)), shiny);
    },
    disc: (u: number, v: number, w: number, r: number, color: number, segments = 18, shiny = false) =>
      add(new THREE.CircleGeometry(r, segments), color, pose(u, v, w), shiny),
    ring: (u: number, v: number, w: number, r0: number, r1: number, color: number, segments = 20, start = 0, sweep = Math.PI * 2) =>
      add(new THREE.RingGeometry(r0, r1, segments, 1, start, sweep), color, pose(u, v, w)),
  };
}
type Kit = ReturnType<typeof kit>;

/** A pressed record lying flat: raised and cut bands give the gloss its concentric glints. */
function vinyl(r: number, bands: number, segments: number) {
  const profile = [new THREE.Vector2(r, 0), new THREE.Vector2(r, 0.003)];
  for (let i = 1; i <= bands; i++) profile.push(new THREE.Vector2(r * (1 - 0.62 * i / (bands + 1)), i % 2 ? 0.0014 : 0.003));
  profile.push(new THREE.Vector2(r * 0.36, 0.003), new THREE.Vector2(0, 0.003));
  return new THREE.LatheGeometry(profile, segments);
}

/** A square jacket standing on the frame's origin, with one of six abstract covers. */
function sleeve({ box, disc, ring, add }: Kit, n: number, s: number) {
  const ink = jacket(n + 3), second = jacket(n + 7), w = 0.0048;
  box(0, s / 2, 0, s, s, 0.008, jacket(n));
  if (n % 6 === 0) {
    disc(0, s * 0.62, w, s * 0.25, ink);
    for (const v of [0.12, 0.2, 0.28]) box(0, s * v, w, s * 0.84, s * 0.035, 0.001, second);
  } else if (n % 6 === 1) {
    [0.26, 0.52, 0.78].forEach((r, i) => ring(-s / 2, 0, w, s * r, s * (r + 0.15), i % 2 ? second : ink, 10, 0, Math.PI / 2));
  } else if (n % 6 === 2) {
    disc(s * 0.22, s * 0.74, w, s * 0.1, second, 14);
    [[-0.12, 0.34], [0.16, 0.26]].forEach(([u, r], i) =>
      add(new THREE.CircleGeometry(s * r!, 3, Math.PI / 2), i ? second : ink, pose(s * u!, s * (0.1 + r! / 2), w + i * 0.0008)));
  } else if (n % 6 === 3) {
    for (let i = 0; i < 9; i++) disc((i % 3 - 1) * s * 0.27, s * (0.23 + Math.floor(i / 3) * 0.27), w, s * 0.1, i % 4 ? ink : second, 9);
  } else if (n % 6 === 4) {
    [0.04, 0.07, 0.1, 0.13].forEach((d, i) => box(s * (-0.34 + i * 0.22), s / 2, w, s * d, s * 0.8, 0.001, i % 2 ? second : ink));
  } else {
    ring(s * 0.08, s * 0.54, w, s * 0.27, s * 0.36, ink);
    ring(s * 0.08, s * 0.54, w, s * 0.13, s * 0.21, second);
  }
}

function headphones({ box, post, rod, add }: Kit, u: number, w: number, accent: number) {
  post(u, 0.038, w, 0.07, 0.016, WALNUT, 20);
  rod([u, 0.04, w], [u, 0.328, w], 0.008, BRASS, 8, true);
  box(u, 0.323, w, 0.05, 0.012, 0.034, WALNUT);
  add(new THREE.TorusGeometry(0.088, 0.008, 6, 14, Math.PI).scale(1, 1, 1.9), DARK, pose(u, 0.248, w));
  for (const side of [-1, 1]) {
    const cup = (du: number, r: number, h: number, color: number, segments: number, shiny = false) =>
      add(new THREE.CylinderGeometry(r, r, h, segments).rotateZ(Math.PI / 2), color, pose(u + side * du, 0.232, w), shiny);
    cup(0.068, 0.037, 0.02, 0x4a4442, 12);
    cup(0.09, 0.043, 0.026, DARK, 16, true);
    cup(0.105, 0.027, 0.006, accent, 12);
  }
  const cable = new THREE.CatmullRomCurve3(([[0.09, 0.19, 0], [0.095, 0.1, 0.03], [0.04, 0.052, 0.06], [0, 0.048, 0.03]] as const)
    .map(([du, v, dw]) => new THREE.Vector3(u - Math.sign(u) * du, v, w + dw)));
  add(new THREE.TubeGeometry(cable, 10, 0.003, 4), DARK, pose(0, 0, 0));
}

function recordShop(k: Kit) {
  const { box, post, knob, rod, disc, ring, add, frame } = k;
  // Counter board with an inlaid line, and a framed rack of inset oak behind.
  box(0, 0.015, 0, 3.21, 0.03, 0.75, WALNUT);
  box(0, 0.016, 0.3755, 3.14, 0.007, 0.003, BRASS, true);
  box(0, 0.46, -0.37, 3.2, 0.86, 0.012, OAK);
  for (const v of [0.3, 0.6, 0.881]) box(0, v, -0.305, 3.2, 0.018, 0.12, WALNUT);
  for (const v of [0.315, 0.615]) box(0, v, -0.246, 3.17, 0.012, 0.004, BRASS, true);
  for (const u of [-1.593, -0.505, 0.505, 1.593]) box(u, 0.46, -0.305, 0.014, 0.86, 0.12, WALNUT);
  for (let i = -4; i <= 4; i++) box(i * 0.11, 0.6, -0.36, 0.03, 0.55, 0.01, 0xb18450);
  const halfOut = (u: number, n: number) => {
    frame.copy(pose(u, 0.61, -0.262, 0.12));
    sleeve(k, n, 0.236);
    add(vinyl(0.107, 4, 20).rotateX(Math.PI / 2), 0x15161b, pose(0.118, 0.118, -0.0015), true);
    disc(0.118, 0.118, 0.0021, 0.036, jacket(n + 2), 14);
    frame.identity();
  };
  for (const side of [-1, 1]) {
    const start = side < 0 ? -1.598 : 0.51;
    for (const v of [0.058, 0.108]) box(start + 0.544, v, 0.36, 1.088, 0.04, 0.012, OAK);
    for (let j = 0; j <= 4; j++) box(start + j * 0.272, 0.081, 0.115, 0.012, 0.102, 0.49, OAK);
    for (let j = 0; j < 4; j++) {
      const u = start + 0.136 + j * 0.272, seed = j * 11 + (side + 1) * 23;
      for (let i = 0; i < 8; i++) {
        const n = seed + i * 7, back = i > 3 ? 1 : 0;
        frame.copy(pose(u + jitter(n) * 0.012, 0.034 + jitter(n + 5) * 0.006, 0.318 - i * 0.05 - back * 0.012, 0.15 + back * 0.07 + jitter(n + 9) * 0.05));
        if (i) box(0, 0.112, 0, 0.232, 0.224, 0.008 + (n % 3) * 0.003, jacket(n));
        else sleeve(k, n + j, 0.232);
        if (i % 2) box(0.002, 0.114, 0, 0.222, 0.228, 0.003, CREAM);
        if (i === 4) box(jitter(n) * 0.1, 0.13, 0.02, 0.12, 0.24, 0.003, CREAM);
      }
      frame.copy(pose(u, 0.31, -0.262, 0.12));
      sleeve(k, j * 5 + side + 2, 0.236);
      frame.identity();
    }
    for (let j = 0; j < 3; j++) halfOut(start + 0.13 + j * 0.36, j * 7 + side * 2 + 5);
    // Bookshelf speaker above, filed spines below, headphones in front.
    box(side * 0.36, 0.736, -0.305, 0.18, 0.252, 0.11, WALNUT);
    box(side * 0.36, 0.736, -0.248, 0.164, 0.236, 0.004, DARK);
    ring(side * 0.36, 0.69, -0.2455, 0.05, 0.064, STEEL);
    disc(side * 0.36, 0.69, -0.2455, 0.05, 0x4a4442);
    disc(side * 0.36, 0.69, -0.245, 0.018, DARK, 12, true);
    disc(side * 0.36, 0.806, -0.2455, 0.024, STEEL, 14, true);
    for (let i = 0; i < 9; i++) box(side * (0.27 + i * 0.022), 0.41 + jitter(i) * 0.012, -0.305, 0.014 + (i % 3) * 0.003, 0.2, 0.1, jacket(i * 3 + side + 1));
    headphones(k, side * 0.37, 0.15, side < 0 ? 0xc8513a : 0xe0aa3e);
  }
  halfOut(-0.055, 12);
  // Amplifier with wood cheeks, two unlabelled meter windows and four controls.
  box(0, 0.366, -0.3, 0.4, 0.11, 0.11, 0xcfc3ab, true);
  for (const side of [-1, 1]) {
    box(side * 0.207, 0.366, -0.3, 0.014, 0.114, 0.116, WALNUT);
    box(side * 0.045, 0.385, -0.244, 0.075, 0.042, 0.003, 0xf0b65a);
    for (const du of [0.115, 0.165]) knob(side * du, 0.366, -0.238, du > 0.14 ? 0.018 : 0.012, 0.016, STEEL, 12, true);
  }
  // Turntable: feet, wood plinth, platter, record and a tonearm resting on the outer band.
  for (const u of [-0.18, 0.18]) for (const w of [0.04, 0.3]) post(u, 0.038, w, 0.02, 0.016, DARK, 8);
  box(0, 0.075, 0.17, 0.44, 0.06, 0.34, WALNUT);
  box(0, 0.106, 0.17, 0.425, 0.006, 0.325, 0x37332f);
  post(-0.05, 0.116, 0.17, 0.149, 0.014, STEEL, 28, true);
  add(vinyl(0.142, 7, 28), 0x15161b, pose(-0.05, 0.1235, 0.17), true);
  post(-0.05, 0.1268, 0.17, 0.047, 0.001, 0xc8513a, 20);
  post(-0.05, 0.131, 0.17, 0.003, 0.012, STEEL, 6, true);
  post(0.16, 0.122, 0.07, 0.027, 0.028, DARK, 14);
  rod([0.164, 0.146, 0.045], [0.063, 0.137, 0.212], 0.004, STEEL, 6, true);
  rod([0.18, 0.147, 0.02], [0.166, 0.146, 0.044], 0.013, STEEL, 10, true);
  box(0.06, 0.133, 0.217, 0.018, 0.01, 0.026, DARK);
  box(0.17, 0.111, 0.22, 0.014, 0.006, 0.1, STEEL);
  post(-0.185, 0.112, 0.305, 0.013, 0.008, BRASS, 10, true);
}

const LOWER: [number, number][] = [[0, 0], [0.09, 0.011], [0.163, 0.058], [0.195, 0.14], [0.177, 0.225], [0.132, 0.288], [0.122, 0.318]];
const SHOULDER: [number, number][] = [[0.137, 0.365], [0.144, 0.41], [0.12, 0.46], [0.062, 0.484], [0, 0.488]];
const CUTAWAY: [number, number][] = [[0.128, 0.362], [0.085, 0.392], [0.045, 0.415], [0.032, 0.462], [0, 0.488]];
const FINISHES = [[0xd9a55e, 0xf0cd8f, 0x8a4a2b], [0x3f1a13, 0xe39a3c, 0x4a2218], [0xa95a28, 0xd18848, 0x5f2e1f],
  [0x12363f, 0x4a9793, 0x1b3238], [0xd2a86e, 0xf3dcae, 0x9a5a34]] as const;

function guitar({ box, knob, rod, disc, ring, add, frame }: Kit, [rim, top, side]: typeof FINISHES[number], cutaway: boolean) {
  const mirrored = [...LOWER, ...SHOULDER].slice(1, -1).reverse().map(([u, v]) => [-u, v] as const);
  const outline = new THREE.SplineCurve([...LOWER, ...(cutaway ? CUTAWAY : SHOULDER), ...mirrored, LOWER[0]!]
    .map(([u, v]) => new THREE.Vector2(u, v))).getPoints(44).slice(0, -1);
  const shell = (color: number, core: number, rings: [number, number][]) => add(loft(outline, 0.225, rings), color, new THREE.Matrix4(), true, core);
  shell(side, side, [[0, -0.058], [0.9, -0.054], [1, -0.046]]);
  shell(side, side, [[1, -0.046], [1, 0.047]]);
  shell(CREAM, CREAM, [[1, 0.047], [0.975, 0.053]]);
  shell(rim, top, [[0.975, 0.053], [0.8, 0.054], [0.5, 0.055], [0, 0.056]]);
  ring(0, 0.325, 0.0568, 0.045, 0.055, WALNUT);
  ring(0, 0.325, 0.0568, 0.058, 0.063, CREAM);
  disc(0, 0.325, 0.0572, 0.046, 0x120c09, 20);
  ring(0, 0.325, 0.0564, 0.063, 0.1, 0x3a1d16, 12, -1.75, 1.45);
  box(0, 0.145, 0.06, 0.15, 0.024, 0.01, 0x35211a);
  box(0, 0.148, 0.066, 0.07, 0.004, 0.004, CREAM);
  // Neck, fingerboard and equal-tempered frets over a 0.655 m scale.
  add(new THREE.CylinderGeometry(0.021, 0.024, 0.33, 8).scale(1, 1, 0.8), side, pose(0, 0.635, 0.036), true);
  box(0, 0.591, 0.057, 0.048, 0.418, 0.01, 0x2f1e19);
  box(0, 0.801, 0.06, 0.048, 0.005, 0.014, CREAM);
  const fret = (n: number) => 0.8 - 0.655 * (1 - 2 ** (-n / 12));
  for (let n = 1; n <= 15; n++) box(0, fret(n), 0.0625, 0.046, 0.0018, 0.0016, STEEL, true);
  for (const n of [3, 5, 7, 9, 12]) disc(0, (fret(n) + fret(n - 1)) / 2, 0.0624, 0.0045, CREAM, 8);
  for (let i = 0; i < 6; i++) box((i - 2.5) * 0.0068, 0.4735, 0.067, 0.0016, 0.655, 0.0012, i < 3 ? BRASS : 0xe4e0d6, true);
  // Raked headstock, three machine heads a side.
  frame.multiply(pose(0, 0.8, 0.05, 0.2));
  const head = [[0.023, 0], [0.036, 0.028], [0.034, 0.13], [0.02, 0.155], [0, 0.148], [-0.02, 0.155], [-0.034, 0.13], [-0.036, 0.028], [-0.023, 0]]
    .map(([u, v]) => new THREE.Vector2(u, v));
  add(loft(head, 0.075, [[0, -0.008], [1, -0.008]]), side, new THREE.Matrix4());
  add(loft(head, 0.075, [[1, -0.008], [1, 0.008]]), side, new THREE.Matrix4());
  add(loft(head, 0.075, [[1, 0.008], [0, 0.008]]), 0x2f1e19, new THREE.Matrix4(), true);
  for (let i = 0; i < 6; i++) {
    const hand = i < 3 ? -1 : 1, v = 0.04 + (i < 3 ? i : 5 - i) * 0.035;
    knob(hand * 0.021, v, 0.013, 0.004, 0.012, STEEL, 6, true);
    box(hand * 0.045, v, 0, 0.022, 0.014, 0.008, STEEL, true);
    rod([(i - 2.5) * 0.0068, 0.003, 0.0165], [hand * 0.019, v, 0.0165], 0.0008, 0xe4e0d6, 3);
  }
}

function guitarShop(k: Kit) {
  const { box, post, frame } = k;
  box(0, 0.01, 0, 3.1, 0.02, 0.72, WALNUT);
  for (const w of [-0.32, 0.32]) box(0, 0.0205, w, 3.02, 0.003, 0.012, BRASS, true);
  for (let i = 0; i < 5; i++) {
    const u = (i - 2) * 0.64;
    post(u, 0.028, -0.02, 0.14, 0.016, OAK, 24);
    frame.copy(pose(u, 0.056, 0.03, 0.13, (2 - i) * 0.05));
    // Stand: spine, padded cradle with front lips, and a yoke either side of the neck.
    box(0, 0.27, -0.085, 0.026, 0.6, 0.018, WALNUT);
    box(0, -0.004, -0.075, 0.22, 0.02, 0.018, WALNUT);
    box(0, 0.555, -0.035, 0.022, 0.018, 0.1, WALNUT);
    box(0, 0.555, 0.008, 0.094, 0.018, 0.016, WALNUT);
    for (const side of [-1, 1]) {
      box(side * 0.095, -0.004, 0.002, 0.022, 0.016, 0.15, DARK);
      box(side * 0.095, 0.016, 0.075, 0.022, 0.05, 0.012, DARK);
      box(side * 0.039, 0.555, 0.036, 0.014, 0.018, 0.06, DARK);
    }
    frame.multiply(pose(0, 0.006, 0, 0, 0, i % 2 ? 0.95 : 0.99));
    guitar(k, FINISHES[i]!, i % 2 === 1);
    frame.identity();
    if (i === 4) continue;
    // A lined tray of plectrums in each gap.
    box(u + 0.32, 0.03, 0.22, 0.17, 0.02, 0.11, OAK);
    box(u + 0.32, 0.0405, 0.22, 0.15, 0.002, 0.09, 0x2b4a48);
    for (let j = 0; j < 5; j++) post(u + 0.32 + (j - 2) * 0.027, 0.0435, 0.22 + (j % 2 - 0.5) * 0.034, 0.012, 0.004, jacket(i + j * 3), 6, true);
  }
}

export function musicDisplay(counter: CounterBox, instruments: boolean) {
  const group = new THREE.Group(), k = kit();
  group.name = instruments ? "parco-instruments" : "parco-records";
  group.position.set(counter.x, counter.top, counter.z);
  group.rotation.y = counter.front![0] < 0 ? Math.PI : 0;
  if (instruments) guitarShop(k); else recordShop(k);
  const meshes = ([[k.satin, 0.68], [k.gloss, 0.28]] as const).map(([parts, roughness]) =>
    new THREE.Mesh(mergeGeometries(parts).rotateY(Math.PI / 2), new THREE.MeshStandardMaterial({ roughness, vertexColors: true })));
  group.add(...meshes);
  return { group, count: instruments ? 5 : 9, dispose() {
    group.removeFromParent();
    for (const mesh of meshes) { mesh.geometry.dispose(); mesh.material.dispose(); }
  } };
}
