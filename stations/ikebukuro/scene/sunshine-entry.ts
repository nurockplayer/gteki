// Street portal and three-lane descent of the Sunshine City underground passage, 2026-12-21 JST.
// Schematic: proportions follow the entry brief, not a survey. Static dressing with no routing,
// collision or operating state. Local metres: +Z descends, X across, Y up, street level y = 0.
import type * as Three from "three";

type P = [x: number, y: number, z: number];
type Cell = readonly [x: number, y: number, width: number, height: number];
interface Look { cell?: Cell; nu?: number; nv?: number; glow?: boolean; k?: (u: number, v: number) => number }
interface Batch { position: number[]; color: number[]; uv: number[]; index: number[]; alpha?: number }

const LANES = [-2.1, 0, 2.1] as const;
/** Tread half width, handrail offset from the lane centre, wall face, outer limit. */
const TREAD = 0.72, RAIL = 0.82, WALL = 3.25, OUT = 3.45;
const STEPS = 22, GOING = 9 / STEPS, RISE = 4.5 / STEPS;
const COMB_TOP = 12 - 3 * GOING, COMB_END = 21 + 2 * GOING, DECK = [10.25, 22.18] as const;

const clamp = (v: number) => Math.min(Math.max(v, 0), 1);
const smooth = (a: number, b: number, v: number) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const floorY = (z: number) => -Math.min(Math.max(z - 12, 0), 9) / 2;
const ceilY = (z: number) => 3.45 - Math.min(Math.max(z - 12, 0), 9) * 0.51;
/** The floor line eased over 0.8 m either side of each knee, as a balustrade bends. */
const knee = (d: number) => d < -0.8 ? 0 : d > 0.8 ? d : (d + 0.8) ** 2 / 3.2;
const easedY = (z: number) => -(knee(z - 12) - knee(z - 21)) / 2;

// Atlas cells in 1024 units, at least 8 apart.
const C = {
  white: [0, 0, 16, 16], header: [8, 24, 1008, 184],
  passage: [8, 216, 500, 80], street: [516, 216, 500, 80], basement: [8, 304, 500, 80], level: [516, 304, 500, 80],
  tread: [8, 392, 496, 120], riser: [516, 392, 500, 56], comb: [516, 456, 500, 56],
  plate: [8, 520, 240, 240], tile: [256, 520, 240, 240], enamel: [504, 520, 180, 240], art: [692, 520, 180, 240],
  tactile: [880, 520, 136, 136], downlight: [880, 664, 96, 96],
  steel: [8, 768, 240, 120], diffuser: [256, 768, 240, 120], pan: [504, 768, 240, 120],
  stone: [752, 768, 120, 120], glass: [880, 768, 136, 120], notice: [8, 896, 300, 100],
} satisfies Record<string, Cell>;

function paint(c: CanvasRenderingContext2D) {
  let seed = 1221;
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  const rect = (x: number, y: number, w: number, h: number, fill: string | CanvasGradient) => {
    c.fillStyle = fill;
    c.fillRect(x, y, w, h);
  };
  const fade = (x0: number, y0: number, x1: number, y1: number, ...stops: string[]) => {
    const g = c.createLinearGradient(x0, y0, x1, y1);
    stops.forEach((s, i) => g.addColorStop(i / (stops.length - 1), s));
    return g;
  };
  /** Cell background, bled 3 units outwards for the mip levels. */
  const base = ([x, y, w, h]: Cell, ...stops: string[]) =>
    rect(x - 3, y - 3, w + 6, h + 6, stops.length > 1 ? fade(x, y, x, y + h, ...stops) : stops[0]!);
  const text = (value: string, x: number, y: number, size: number, fill: string, width: number) => {
    c.fillStyle = fill;
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.font = `700 ${size}px "GTEki Sign JP", "Hiragino Sans", "Noto Sans JP", Arial, sans-serif`;
    c.fillText(value, x, y, width);
  };
  rect(0, 0, 1024, 1024, "#b9b5ad");
  rect(0, 0, 18, 18, "#ffffff");

  // Portal light box: opal acrylic, brighter over the tubes.
  base(C.header, "#fff3d6", "#fffdf4", "#fffaf0", "#ffe9bd");
  text("Sunshine City", 512, 84, 88, "#18305f", 940);
  text("サンシャインシティ", 512, 158, 56, "#18305f", 940);
  rect(8, 198, 1008, 7, "#f0a02c");
  // Hanging signs: place names only, no arrows.
  const board = (cell: Cell, ja: string, en: string) => {
    base(cell, "#1d3158", "#142443");
    rect(cell[0], cell[1] + 74, cell[2], 4, "#f0a02c");
    text(ja, cell[0] + cell[2] / 2, cell[1] + 27, 37, "#ffffff", 470);
    text(en, cell[0] + cell[2] / 2, cell[1] + 58, 24, "#ffe3ad", 470);
  };
  board(C.passage, "サンシャインシティ 地下通路", "Sunshine City underground passage");
  board(C.street, "サンシャイン60通り", "Sunshine 60 Street");
  board(C.basement, "地下1階  B1F", "Basement 1");
  board(C.level, "地上出入口", "Street level entrance");
  base(C.notice, "#fbf6e8", "#f1e8d2");
  rect(8, 896, 300, 9, "#f0a02c");
  text("足もとにご注意ください", 158, 937, 25, "#26303f", 280);
  text("Please mind your step", 158, 971, 21, "#26303f", 280);

  // Tread seen from above: back edge at the top, nose at the bottom, cleats along the travel line.
  {
    const [x, y, w, h] = C.tread;
    base(C.tread, "#8d9296", "#b9bdc0");
    rect(x - 3, y, 19, h, "#e9b22f");
    rect(x + w - 16, y, 19, h, "#e9b22f");
    rect(x - 3, y + h - 13, w + 6, 16, "#f0bb35");
    for (let i = 0; i < w; i += 8) {
      rect(x + i, y, 3, h, "#2b2f3499");
      rect(x + i + 4, y, 1.5, h, "#ffffff52");
    }
    rect(x - 3, y - 3, w + 6, 45, fade(x, y, x, y + 42, "#0b0e12d8", "#0b0e1200"));
    rect(x - 3, y + h - 1.5, w + 6, 4.5, "#4a3c1c");
  }
  {
    const [x, y, w, h] = C.riser;
    base(C.riser, "#a3a8ac", "#5d6266");
    for (let i = 0; i < w; i += 8) {
      rect(x + i, y, 3, h, "#23272b8c");
      rect(x + i + 4, y, 1.5, h, "#ffffff40");
    }
    rect(x - 3, y - 3, w + 6, 7, "#e6ad2c");
  }
  {
    const [x, y, w, h] = C.comb;
    base(C.comb, "#c9ccce", "#a9adb0");
    rect(x - 3, y + 16, w + 6, 22, "#f0bb35");
    rect(x - 3, y + 38, w + 6, 21, "#262a2f");
    for (let i = 0; i < w; i += 8) {
      rect(x + i + 1, y + 34, 4.5, 21, "#d9ae45");
      rect(x + i + 1, y + 2, 1, 12, "#6b707480");
    }
    for (let i = 30; i < w; i += 110) rect(x + i, y + 6, 5, 5, "#5c6165");
  }
  // Stainless landing plate with a raised lozenge pattern, bordered by its frame.
  {
    const [x, y, w, h] = C.plate;
    base(C.plate, "#a4a9ac", "#b7bbbd");
    c.lineWidth = 2.2;
    for (let j = 0; j < 15; j++) for (let i = 0; i < 15; i++) {
      const u = x + 15 + i * 15, v = y + 15 + j * 15, s = (i + j) % 2 ? 4.5 : -4.5;
      for (const [d, colour] of [[1.2, "#4e545980"], [0, "#e9ecedd0"]] as const) {
        c.strokeStyle = colour;
        c.beginPath();
        c.moveTo(u - s, v - 4.5 + d);
        c.lineTo(u + s, v + 4.5 + d);
        c.stroke();
      }
    }
    for (const [a, b, p, q] of [[0, 0, w, 5], [0, h - 5, w, 5], [0, 0, 5, h], [w - 5, 0, 5, h]] as const) rect(x + a, y + b, p, q, "#7b8185");
  }
  const speckle = ([x, y, w, h]: Cell, count: number, colours: readonly string[]) => {
    for (let i = 0; i < count; i++) {
      const s = 1 + random() * 2.4;
      rect(x + random() * (w - s), y + random() * (h - s), s, s, colours[i % colours.length]!);
    }
  };
  base(C.tile, "#b7b0a5");
  speckle(C.tile, 1500, ["#d8d2c780", "#8d867c70", "#efe9de70", "#6f6a6460"]);
  rect(C.tile[0], C.tile[1], 240, 240, fade(256, 520, 496, 760, "#ffffff2e", "#ffffff00", "#3b352c20"));
  for (const [a, b, p, q] of [[-3, -3, 246, 5], [-3, 238, 246, 5], [-3, -3, 5, 246], [238, -3, 5, 246]] as const) {
    rect(C.tile[0] + a, C.tile[1] + b, p, q, "#7a7369");
  }
  base(C.stone, "#8f877c", "#7c746a");
  speckle(C.stone, 520, ["#aaa29680", "#5e585070", "#c4bcb060"]);
  // Tactile warning block: five by five domes.
  base(C.tactile, "#d9a233");
  rect(880, 520, 136, 2, "#94701f");
  rect(880, 520, 2, 136, "#94701f");
  for (let i = 0; i < 25; i++) {
    const x = 880 + 13.6 + (i % 5) * 27.2, y = 520 + 13.6 + Math.floor(i / 5) * 27.2;
    for (const [d, r, colour] of [[2, 8.6, "#8a681f"], [0, 7.8, "#f0bd4b"], [-2, 4, "#ffdc85"]] as const) {
      c.fillStyle = colour;
      c.beginPath();
      c.arc(x + d, y + d, r, 0, Math.PI * 2);
      c.fill();
    }
  }
  // Vitreous enamel sheet: soft vertical sheen, bevelled edge, dark joint.
  {
    const [x, y, w, h] = C.enamel;
    base(C.enamel, "#fbf6ea", "#f1eadb", "#e4dac7");
    rect(x, y, w, h, fade(x, y, x + w, y, "#ffffff00", "#ffffff8c", "#ffffff10", "#b9a98820"));
    for (const [a, b, p, q, colour] of [[-3, -3, w + 6, 5, "#6d675d"], [-3, h - 2, w + 6, 5, "#6d675d"], [-3, -3, 5, h + 6, "#6d675d"],
      [w - 2, -3, 5, h + 6, "#6d675d"], [2, 2, w - 4, 2, "#ffffff"], [2, 2, 2, h - 4, "#ffffffc0"], [2, h - 5, w - 4, 3, "#b3a78f"],
      [w - 5, 2, 3, h - 4, "#b9ae98"]] as const) rect(x + a, y + b, p, q, colour);
  }
  // Backlit fluted glass, abstract low sun. Original drawing.
  {
    const [x, y, w, h] = C.art;
    base(C.art, "#fff4cf", "#ffd98c", "#f6ab57", "#d97a4a");
    c.save();
    c.beginPath();
    c.rect(x, y, w, h);
    c.clip();
    for (let i = 7; i > 0; i--) {
      c.fillStyle = i % 2 ? "#fff6d24a" : "#ffb85236";
      c.beginPath();
      c.arc(x + w / 2, y + h * 0.78, i * 25, 0, Math.PI * 2);
      c.fill();
    }
    c.restore();
    for (let i = 0; i < w; i += 9) {
      rect(x + i, y, 2, h, "#8d441f3d");
      rect(x + i + 4, y, 2.5, h, "#ffffff4a");
    }
    rect(x, y, w, 16, fade(x, y, x, y + 16, "#6b351c70", "#6b351c00"));
  }
  {
    const g = c.createRadialGradient(928, 712, 0, 928, 712, 48);
    for (const [t, colour] of [[0, "#ffffff"], [0.55, "#fff6dc"], [0.68, "#d8c7a2"], [0.8, "#7b776f"], [1, "#b9b5ad"]] as const) g.addColorStop(t, colour);
    rect(877, 661, 102, 102, g);
  }
  {
    const [x, y, w, h] = C.steel;
    base(C.steel, "#d9dcde", "#c3c7ca", "#d3d6d8");
    for (let i = 0; i < 190; i++) rect(x - 3, y + random() * h, w + 6, 0.7, random() < 0.5 ? "#ffffff30" : "#4d545a22");
  }
  base(C.diffuser, "#fff4da", "#ffffff", "#fff4da");
  for (let i = 0; i < 240; i += 12) rect(256 + i, 768, 1.5, 120, "#cdbb923c");
  base(C.pan, "#f7f4ec", "#ebe6db");
  for (let j = 0; j < 9; j++) for (let i = 0; i < 19; i++) rect(504 + 9 + i * 12, 768 + 9 + j * 12, 3, 3, "#a49d9080");
  rect(501, 765, 246, 5, "#8e887d");
  rect(501, 765, 5, 126, "#8e887d");
  // Glass keeps its own alpha: a faint body with two slanted reflections.
  c.clearRect(877, 765, 142, 126);
  rect(877, 765, 142, 126, "#ffffff48");
  for (const [x, w] of [[896, 26], [930, 8]] as const) {
    c.fillStyle = "#ffffff70";
    c.beginPath();
    c.moveTo(x + 50, 768);
    c.lineTo(x + 50 + w, 768);
    c.lineTo(x + w, 888);
    c.lineTo(x, 888);
    c.fill();
  }
}

function atlas(THREE: typeof Three, low: boolean): Three.Texture {
  let map: Three.Texture | undefined;
  if (typeof document !== "undefined") {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = low ? 1024 : 2048;
    const c = canvas.getContext("2d");
    if (c) {
      c.setTransform(canvas.width / 1024, 0, 0, canvas.width / 1024, 0, 0);
      paint(c);
      map = new THREE.CanvasTexture(canvas);
      map.anisotropy = low ? 2 : 8;
    }
  }
  if (!map) {
    // Headless: one white texel, so the vertex colours still carry the lighting.
    map = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    map.needsUpdate = true;
  }
  map.colorSpace = THREE.SRGBColorSpace;
  return map;
}

/** Baked light at a point: ceiling strips, wall coves, corner and lane occlusion, cool street to warm passage. */
function light([x, y, z]: P, n: P): P {
  const up = Math.max(n[1], 0) ** 2, down = Math.min(n[1], 0) ** 2, side = n[0] ** 2, front = n[2] ** 2;
  if (z < 8.8) {
    const e = 0.7 * up + 0.88 * down + (n[2] < 0 ? 0.8 : 0.5) * front + 0.6 * side;
    return [e * 0.98, e, e * 1.04];
  }
  const h = clamp((y - floorY(z)) / 3.4), edge = WALL - Math.abs(x);
  const lamp = 0.9 + 0.1 * Math.cos((z - 14.25) / 2.25 * Math.PI * 2);
  let e = up * (0.3 + 0.7 * lamp) * (1 - 0.3 * Math.exp(-Math.max(edge, 0) / 0.3))
    + down * (0.7 + 0.28 * Math.exp(-Math.abs(Math.abs(x) - 1.05) / 0.3))
    + side * (0.6 + 0.24 * h * lamp + 0.2 * Math.exp(-(1 - h) * 6)) * (1 - 0.35 * Math.exp(-h / 0.06))
    + front * (0.66 + 0.16 * h);
  if (h < 0.08) for (const lane of LANES) {
    const d = TREAD - Math.abs(x - lane);
    if (d > -1e-6) e *= 1 - 0.38 * Math.exp(-d / 0.12);
  }
  e = e ** 1.4 * (1 + 0.12 * smooth(17, 23, z));
  const street = 1 - smooth(8.8, 13, z);
  return [e * (1 - 0.05 * street), e * (0.965 + 0.02 * street), e * (0.9 + 0.13 * street)];
}

export function buildSunshineEntry(THREE: typeof Three, low: boolean): { root: Three.Group; dispose(): void } {
  const solid: Batch = { position: [], color: [], uv: [], index: [] };
  const clear: Batch = { position: [], color: [], uv: [], index: [], alpha: 0.42 };
  const tint = new THREE.Color();

  /** Parametric sheet. Winding follows `normal`, so u and v only have to follow the artwork (v = 0 at its foot). */
  const sheet = (nu: number, nv: number, at: (u: number, v: number) => P, normal: (u: number, v: number) => P,
    colour: number, { cell = C.white, glow = false, k }: Look = {}, to = solid) => {
    const first = to.position.length / 3, [cx, cy, cw, ch] = cell;
    const point = (i: number): P => [to.position[i * 3]!, to.position[i * 3 + 1]!, to.position[i * 3 + 2]!];
    tint.set(colour);
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
      const u = i / nu, v = j / nv, p = at(u, v), l = glow ? [1, 1, 1] : light(p, normal(u, v)), s = k ? k(u, v) : 1;
      to.position.push(...p);
      to.color.push(tint.r * l[0]! * s, tint.g * l[1]! * s, tint.b * l[2]! * s);
      if (to.alpha !== undefined) to.color.push(to.alpha);
      to.uv.push((cx + 0.75 + u * (cw - 1.5)) / 1024, 1 - (cy + 0.75 + (1 - v) * (ch - 1.5)) / 1024);
    }
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
      const a = first + j * (nu + 1) + i, b = a + 1, d = a + nu + 1, c = d + 1;
      const [pa, pb, pc, pd] = [point(a), point(b), point(c), point(d)], n = normal((i + 0.5) / nu, (j + 0.5) / nv);
      const e = [pc[0] - pa[0], pc[1] - pa[1], pc[2] - pa[2]] as const, f = [pd[0] - pb[0], pd[1] - pb[1], pd[2] - pb[2]] as const;
      const facing = (e[1] * f[2] - e[2] * f[1]) * n[0] + (e[2] * f[0] - e[0] * f[2]) * n[1] + (e[0] * f[1] - e[1] * f[0]) * n[2];
      if (facing >= 0) to.index.push(a, b, c, a, c, d);
      else to.index.push(a, c, b, a, d, c);
    }
  };
  /** Flat or skewed quad: foot-left, foot-right, head-right, head-left as the artwork reads. */
  const quad = (a: P, b: P, c: P, d: P, n: P, colour: number, look: Look = {}, to = solid) => {
    const mix = (i: 0 | 1 | 2, u: number, v: number) => (a[i] * (1 - u) + b[i] * u) * (1 - v) + (d[i] * (1 - u) + c[i] * u) * v;
    sheet(look.nu ?? 1, look.nv ?? 1, (u, v) => [mix(0, u, v), mix(1, u, v), mix(2, u, v)], () => n, colour, look, to);
  };
  const box = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, colour: number, look: Look = {}) => {
    quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [0, 0, -1], colour, look);
    quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1], colour, look);
    quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0], colour, look);
    quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [1, 0, 0], colour, look);
    quad([x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1], [0, 1, 0], colour, look);
    quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [0, -1, 0], colour, look);
  };
  /** Horizontal rectangle; `foot` is the z where the artwork's lower edge lies. */
  const flat = (x0: number, x1: number, foot: number, head: number, y: number, look: Look) =>
    quad([x0, y, foot], [x1, y, foot], [x1, y, head], [x0, y, head], [0, 1, 0], 0xffffff, look);
  const white = 0xffffff, bronze = 0x8a7f70, fine = low ? 1 : 2;

  // Portal: header body, bezel and light box, soffit downlights, stone piers with a light slot.
  box(-OUT, OUT, 3.45, 5.2, 7.76, 8.8, 0xd8d2c6, { cell: C.steel });
  box(-3.25, 3.25, 3.69, 3.78, 7.7, 7.76, bronze, { cell: C.steel });
  box(-3.25, 3.25, 4.93, 5.02, 7.7, 7.76, bronze, { cell: C.steel });
  for (const s of [-1, 1]) box(Math.min(s * 3.15, s * 3.25), Math.max(s * 3.15, s * 3.25), 3.78, 4.93, 7.7, 7.76, bronze, { cell: C.steel });
  quad([3.15, 3.78, 7.73], [-3.15, 3.78, 7.73], [-3.15, 4.93, 7.73], [3.15, 4.93, 7.73], [0, 0, -1], white, { cell: C.header, glow: true });
  quad([3.3, 3.53, 7.74], [-3.3, 3.53, 7.74], [-3.3, 3.57, 7.74], [3.3, 3.57, 7.74], [0, 0, -1], 0xffdf9e, { glow: true });
  for (const x of [-2.4, -1.2, 0, 1.2, 2.4]) {
    quad([x - 0.15, 3.435, 8.13], [x + 0.15, 3.435, 8.13], [x + 0.15, 3.435, 8.43], [x - 0.15, 3.435, 8.43], [0, -1, 0], white, { cell: C.downlight, glow: true });
  }
  for (const s of [-1, 1]) {
    const x = (a: number, b: number) => [Math.min(s * a, s * b), Math.max(s * a, s * b)] as const;
    box(...x(3.2, OUT), 0, 0.22, 7.95, 8.8, 0x5c5750, { cell: C.stone });
    box(...x(3.2, OUT), 0.22, 3.45, 7.95, 8.8, 0xf3ead9, { cell: C.stone });
    const [x0, x1] = x(3.305, 3.345);
    quad([x1, 0.45, 7.935], [x0, 0.45, 7.935], [x0, 3.15, 7.935], [x1, 3.15, 7.935], [0, 0, -1], 0xffe2a8, { glow: true });
  }

  // Landings: threshold, granite, tactile band, then plate, comb and level treads in each lane.
  const row = (z0: number, z1: number, y: number, from: number, to: number, count: number, cell: Cell) => {
    for (let i = 0; i < count; i++) flat(from + (to - from) * i / count, from + (to - from) * (i + 1) / count, z1, z0, y, { cell, nu: fine });
  };
  const between = (z0: number, z1: number, y: number) => {
    for (const s of [-1, 1]) {
      const inner = [s * TREAD, s * (2.1 - TREAD)], outer = [s * (2.1 + TREAD), s * WALL];
      for (const pair of [inner, outer]) row(z0, z1, y, Math.min(...pair), Math.max(...pair), 1, C.tile);
    }
  };
  row(9.05, 9.12, 0, -WALL, WALL, 1, C.steel);
  row(9.12, 9.32, 0, -WALL, WALL, 10, C.tile);
  row(9.32, 9.62, 0, -3.15, 3.15, 21, C.tactile);
  for (const [z0, z1, y] of [[9.32, 9.62, 0], [22.55, 22.85, -4.5]] as const) {
    row(z0, z1, y, -WALL, -3.15, 1, C.stone);
    row(z0, z1, y, 3.15, WALL, 1, C.stone);
  }
  row(9.62, 9.8, 0, -WALL, WALL, 10, C.tile);
  between(9.8, 10.27, 0);
  between(22.16, 22.55, -4.5);
  row(22.55, 22.85, -4.5, -3.15, 3.15, 21, C.tactile);
  row(22.85, 23, -4.5, -WALL, WALL, 10, C.tile);

  const across = low ? 4 : 8;
  for (const lane of LANES) {
    const x0 = lane - TREAD, x1 = lane + TREAD;
    flat(x0, x1, COMB_TOP - 0.15, 9.8, 0, { cell: C.plate, nu: across });
    flat(x0, x1, COMB_TOP, COMB_TOP - 0.15, 0, { cell: C.comb, nu: across });
    flat(x0, x1, COMB_END, COMB_END + 0.15, -4.5, { cell: C.comb, nu: across });
    flat(x0, x1, 22.55, COMB_END + 0.15, -4.5, { cell: C.plate, nu: across });
    // Each nose meets the walking line exactly; the rest of the tread lies below it.
    for (let i = -3; i < STEPS + 2; i++) {
      const z = 12 + i * GOING, y = i < 0 ? 0 : i < STEPS ? -(i + 1) * RISE : -4.5;
      flat(x0, x1, z + GOING, z, y, { cell: C.tread, nu: across });
      if (i < 0 || i >= STEPS) continue;
      quad([x0, y, z], [x1, y, z], [x1, y + RISE, z], [x0, y + RISE, z], [0, 0, 1], white, { cell: C.riser, nu: across });
    }
  }

  // Balustrades. Sample points: knees finely, straights sparsely.
  const run: number[] = [], bend = low ? 2 : 5, straight = low ? 4 : 10;
  for (let i = 0; i <= bend; i++) run.push(11.2 + 1.6 * i / bend);
  for (let i = 1; i < straight; i++) run.push(12.8 + 7.4 * i / straight);
  for (let i = 0; i <= bend; i++) run.push(20.2 + 1.6 * i / bend);
  const deckLine = [DECK[0], ...run, DECK[1]];
  /** Ribbon along the lane between two edges given for each z. */
  const ribbon = (line: readonly number[], foot: (z: number) => P, head: (z: number) => P, n: P, colour: number, look: Look = {}, to = solid) => {
    for (let i = 1; i < line.length; i++) quad(foot(line[i - 1]!), foot(line[i]!), head(line[i]!), head(line[i - 1]!), n, colour, look, to);
  };
  const steel: Look = { cell: C.steel }, radius = 0.33, zTop = 10.38, zEnd = 22.05;
  const arc = low ? 6 : 10, sides = low ? 6 : 10;
  // Handrail centre line as [z, y]: out of the deck, round the upper newel, down, round the lower newel, back in.
  const path: [number, number][] = [[zTop + 0.25, 0.16]];
  for (let i = 0; i <= arc; i++) {
    const a = Math.PI * (1.5 - i / arc);
    path.push([zTop + radius * Math.cos(a), 0.6 + radius * Math.sin(a)]);
  }
  for (const z of run) path.push([z, easedY(z) + 0.93]);
  for (let i = 0; i <= arc; i++) {
    const a = Math.PI * (0.5 - i / arc);
    path.push([zEnd + radius * Math.cos(a), -3.9 + radius * Math.sin(a)]);
  }
  path.push([zEnd - 0.25, -4.34]);
  const last = path.length - 1;
  const frame = path.map((p, i) => {
    const a = path[Math.max(i - 1, 0)]!, b = path[Math.min(i + 1, last)]!, l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    return { p, z: -(b[1] - a[1]) / l, y: (b[0] - a[0]) / l };
  });
  const glassLine = [zTop, ...run, zEnd];
  for (const lane of LANES) for (const s of [-1, 1]) {
    const x = lane + s * RAIL, on = (d: number, h: number) => (z: number): P => [lane + s * d, easedY(z) + h, z];
    const inward: P = [-s, 0, 0], outward: P = [s, 0, 0];
    ribbon(deckLine, on(TREAD, -0.34), on(TREAD, 0.12), inward, 0xd4d6d7, steel);
    ribbon(deckLine, on(TREAD, 0.12), on(0.8, 0.17), [-s * 0.53, 0.848, 0], 0xf4f4f2, steel);
    ribbon(deckLine, on(0.8, 0.172), on(0.8, 0.198), inward, 0xffe3ab, { glow: true });
    // Glass, its joints, and the polished track the belt sits on.
    ribbon(glassLine, on(RAIL, 0.17), on(RAIL, 0.88), inward, 0xd6e8ec, { cell: C.glass }, clear);
    for (const [zc, yc, dir] of [[zTop, 0.6, -1], [zEnd, -3.9, 1]] as const) {
      sheet(1, arc / 2, (u, v) => [x, yc + (2 * u - 1) * radius * Math.sin(v * Math.PI / 2), zc + dir * radius * Math.cos(v * Math.PI / 2)],
        () => inward, 0xd6e8ec, { cell: C.glass }, clear);
    }
    for (const [d, n] of [[RAIL - 0.012, inward], [RAIL + 0.012, outward]] as const) {
      ribbon(glassLine, on(d, 0.862), on(d, 0.91), n, 0xe6e8e8, steel);
      for (let z = 11.1; z < 22; z += 1.35) quad(on(d, 0.17)(z), on(d, 0.17)(z + 0.012), on(d, 0.87)(z + 0.012), on(d, 0.87)(z), n, 0x5d6b70);
    }
    // Belt: dark rubber with a soft highlight along its crown.
    const normal = (u: number, v: number): P => {
      const f = frame[Math.min(Math.round(v * last), last)]!, a = u * Math.PI * 2;
      const c = Math.cos(a) / 0.042, t = Math.sin(a) / 0.027, l = Math.hypot(c, t);
      return [c / l, t / l * f.y, t / l * f.z];
    };
    sheet(sides, last, (u, v) => {
      const f = frame[Math.round(v * last)]!, a = u * Math.PI * 2, r = 0.027 * Math.sin(a);
      return [x + 0.042 * Math.cos(a), f.p[1] + r * f.y, f.p[0] + r * f.z];
    }, normal, 0x34373c, { k: (u, v) => 0.75 + 1.7 * Math.max(normal(u, v)[1], 0) ** 6 });
  }
  // Decks between the lanes and against the walls, with end caps and anti-slide studs.
  for (const s of [-1, 1]) for (const [a, b, bevelled] of [[0.8, 1.3, true], [2.9, WALL, false]] as const) {
    const at = (d: number) => (z: number): P => [s * d, easedY(z) + 0.17, z];
    ribbon(deckLine, at(a), at(b), [0, 1, 0], 0xc9ccce, steel);
    for (const [z, y, n] of [[DECK[0], 0, -1], [DECK[1], -4.5, 1]] as const) {
      const cap = (p: number, q: number, hp: number, hq: number) =>
        quad([s * p, y, z], [s * q, y, z], [s * q, y + hq, z], [s * p, y + hp, z], [0, 0, n], 0xd4d6d7, steel);
      cap(a - 0.08, a, 0.12, 0.17);
      cap(a, b, 0.17, 0.17);
      if (bevelled) cap(b, b + 0.08, 0.17, 0.12);
    }
    const x = s * (a + b) / 2, r = 0.045, round = low ? 6 : 12;
    for (let z = 11.5; z < 22; z += 1.125) {
      const y = easedY(z) + 0.17;
      const ring = (u: number, q: number, h: number): P => [x + q * Math.cos(u * Math.PI * 2), y + h, z + q * Math.sin(u * Math.PI * 2)];
      sheet(round, 1, (u, v) => ring(u, r, -0.03 + 0.055 * v), (u) => [Math.cos(u * Math.PI * 2), 0, Math.sin(u * Math.PI * 2)], 0xb4b8ba);
      sheet(round, 1, (u, v) => ring(u, r * (1 - v), 0.025 + 0.006 * v), () => [0, 1, 0], 0xeceeee);
    }
  }

  // Walls: heights are above the walking line, so every course follows the incline.
  const breaks = [8.8, 10.4, 12];
  for (let i = 1; i <= 8; i++) breaks.push(12 + 1.125 * i);
  breaks.push(22, 23);
  const beams = [10.4, 13.125, 15.375, 17.625, 19.875, 22];
  const clearHeight = (z: number) => ceilY(z) - floorY(z);
  for (const s of [-1, 1]) {
    const n: P = [-s, 0, 0];
    const face = (z0: number, z1: number, foot: number, head: number | ((z: number) => number), proud: number, colour: number, look: Look = {}) => {
      const [l, r] = s > 0 ? [z0, z1] : [z1, z0], top = typeof head === "number" ? () => head : head, x = s * (WALL - proud);
      quad([x, floorY(l) + foot, l], [x, floorY(r) + foot, r], [x, floorY(r) + top(r), r], [x, floorY(l) + top(l), l], n, colour, look);
    };
    /** Proud moulding along the wall: face, top and underside. */
    const trim = (z0: number, z1: number, foot: number, head: number, proud: number, colour: number, look: Look = {}) => {
      face(z0, z1, foot, head, proud, colour, look);
      for (const [h, up] of [[foot, -1], [head, 1]] as const) {
        const p = (d: number, z: number): P => [s * (WALL - d), floorY(z) + h, z];
        quad(p(0, z0), p(0, z1), p(proud, z1), p(proud, z0), [0, up, 0], colour, look);
      }
    };
    for (let i = 1; i < breaks.length; i++) {
      const z0 = breaks[i - 1]!, z1 = breaks[i]!, art = i % 3 === 2;
      face(z0, z1, 0, 0.3, 0, 0x8f8a84, { cell: C.stone, nv: 2 });
      face(z0, z1, 0.3, 1.02, 0, white, { cell: C.enamel, nu: fine, nv: fine });
      trim(z0, z1, 1.02, 1.1, 0.04, 0xf1c987, steel);
      face(z0, z1, 1.1, 2.88, 0, white, { cell: C.enamel, nu: fine, nv: 2 * fine });
      if (art) {
        face(z0 + 0.12, z1 - 0.12, 1.2, 2.78, 0.03, bronze, steel);
        face(z0 + 0.16, z1 - 0.16, 1.24, 2.74, 0.045, white, { cell: C.art, glow: true });
      }
      // Cove: a shelf hides the lamp, the wall above takes the wash.
      trim(z0, z1, 2.88, 2.95, 0.12, 0xe9e4d8, steel);
      face(z0, z1, 2.95, clearHeight, 0, 0xfff0cf, { nv: 2, glow: true, k: (_, v) => 1 - 0.3 * v });
    }
    for (const z of beams) {
      face(z - 0.06, z + 0.06, 0, clearHeight, 0.07, 0xc7c4bd, { cell: C.steel, nv: 4 });
      for (const e of [-1, 1]) {
        const q = z + e * 0.06, y = floorY(q);
        quad([s * WALL, y, q], [s * (WALL - 0.07), y, q], [s * (WALL - 0.07), ceilY(q), q], [s * WALL, ceilY(q), q], [0, 0, e], 0xa39f97, { nv: 4 });
      }
    }
    face(9.24, 9.88, 1.48, 1.72, 0.02, bronze, steel);
    face(9.26, 9.86, 1.5, 1.7, 0.035, white, { cell: C.notice });
    // Jamb closing the wall thickness against the B1 room.
    quad([s * WALL, -4.5, 23], [s * OUT, -4.5, 23], [s * OUT, -1.14, 23], [s * WALL, -1.14, 23], [0, 0, 1], 0xd9d3c7, { cell: C.steel, nv: 3 });
  }

  // Ceiling: perforated pans, bright edges over the coves, two continuous lamps between the lanes.
  const down: P = [0, -1, 0], lampDrop = 0.045;
  const overhead = (x0: number, x1: number, z0: number, z1: number, drop: number, colour: number, look: Look) =>
    quad([x0, ceilY(z0) - drop, z0], [x1, ceilY(z0) - drop, z0], [x1, ceilY(z1) - drop, z1], [x0, ceilY(z1) - drop, z1], down, colour, look);
  for (let i = 1; i < breaks.length; i++) {
    const z0 = breaks[i - 1]!, z1 = breaks[i]!;
    for (const [x0, x1] of [[-2.95, -1.17], [-0.93, 0.93], [1.17, 2.95]] as const) overhead(x0, x1, z0, z1, 0, white, { cell: C.pan, nu: 3 * fine });
    for (const s of [-1, 1]) {
      overhead(s * 2.95, s * WALL, z0, z1, 0, 0xfff0d2, { glow: true, k: (u) => 0.72 + 0.12 * u });
      overhead(s * 1.05 - 0.12, s * 1.05 + 0.12, z0, z1, lampDrop, white, { cell: C.diffuser, glow: true });
      for (const e of [-1, 1]) {
        const x = s * 1.05 + e * 0.12;
        quad([x, ceilY(z0) - lampDrop, z0], [x, ceilY(z1) - lampDrop, z1], [x, ceilY(z1), z1], [x, ceilY(z0), z0], [e, 0, 0], 0xd9d3c4, steel);
      }
    }
  }
  // Crossbeams, 0.22 m deep with a sloped soffit.
  for (const z of beams) {
    const z0 = z - 0.12, z1 = z + 0.12;
    overhead(-WALL, WALL, z0, z1, 0.22, 0xe4dfd4, { cell: C.steel, nu: 6 * fine });
    for (const [q, n] of [[z0, -1], [z1, 1]] as const) {
      quad([-WALL, ceilY(q) - 0.22, q], [WALL, ceilY(q) - 0.22, q], [WALL, ceilY(q), q], [-WALL, ceilY(q), q], [0, 0, n], 0xcfc9bd, { cell: C.steel, nu: fine });
    }
  }
  // Two hanging signs, lettered on both faces.
  for (const [z, y, out, back] of [[11.25, 3.08, C.passage, C.street], [21.45, -1.435, C.basement, C.level]] as const) {
    box(-0.92, 0.92, y - 0.01, y + 0.29, z - 0.04, z + 0.04, 0x6f7377, steel);
    quad([0.9, y, z - 0.05], [-0.9, y, z - 0.05], [-0.9, y + 0.28, z - 0.05], [0.9, y + 0.28, z - 0.05], [0, 0, -1], white, { cell: out, glow: true });
    quad([-0.9, y, z + 0.05], [0.9, y, z + 0.05], [0.9, y + 0.28, z + 0.05], [-0.9, y + 0.28, z + 0.05], [0, 0, 1], white, { cell: back, glow: true });
    for (const x of [-0.7, 0.7]) box(x - 0.012, x + 0.012, y + 0.29, ceilY(z), z - 0.012, z + 0.012, 0x8d9194);
  }

  const map = atlas(THREE, low);
  const materials = [
    new THREE.MeshBasicMaterial({ map, vertexColors: true, toneMapped: false }),
    new THREE.MeshBasicMaterial({ map, vertexColors: true, toneMapped: false, transparent: true, depthWrite: false, side: THREE.DoubleSide }),
  ];
  const root = new THREE.Group();
  root.name = "sunshine-entry";
  root.userData = { visual_only: true, navigation_use: "NOT_FOR_ROUTING", astraSkin: false };
  const geometries = [solid, clear].map((batch, i) => {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(batch.position, 3));
    geometry.setAttribute("color", new THREE.Float32BufferAttribute(batch.color, batch.alpha === undefined ? 3 : 4));
    geometry.setAttribute("uv", new THREE.Float32BufferAttribute(batch.uv, 2));
    geometry.setIndex(batch.index);
    const mesh = new THREE.Mesh(geometry, materials[i]!);
    mesh.name = i ? "sunshine-entry-glass" : "sunshine-entry-solid";
    mesh.userData.astraSkin = false;
    mesh.raycast = () => {};
    root.add(mesh);
    return geometry;
  });
  return {
    root,
    dispose() {
      root.removeFromParent();
      for (const resource of [...geometries, ...materials, map]) resource.dispose();
    },
  };
}
