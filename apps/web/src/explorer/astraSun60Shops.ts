// Sunshine 60-dori shopfronts for the Ikebukuro street preview (astraIkebukuroStreet.ts corridor()): a dressed skin
// in front of each filler frontage prism. Ground-floor displays set back between piers under a fascia and an eave,
// a second retail floor with recessed glazing, upper floors of windows and cladding, a parapet and vertical blade
// signs, all in one merged draw over one procedural 1024 px canvas atlas. Illustrative only: no lettering, logos,
// tenants or doors, nothing walkable or pickable. Everything stays between REACH in front of the prism face and
// the face itself, inside the run's two ends, so it never meets the prism's own shader windows in depth.
import * as THREE from "three";

export type Sun60Run = { a: THREE.Vector2; b: THREE.Vector2; side: number; height: number };

const ATLAS = 1024;
/** Clear of the prism's side planes at both ends (m). */
const END = 0.06;
/** The furthest any part stands out from the prism face (m), and the floor under it from the walking line. */
const REACH = 1.5, MIN_OFFSET = 7.4;
/** The skin's wall plane stands this far in front of the prism face; ground displays sit just off the face. */
const SKIN = 0.55, DISPLAY = 0.14;

/** A rectangle of the atlas as [u0, v0, u1, v1], v up, pulled in from its neighbours for the mip chain. */
type Tile = readonly [number, number, number, number];
const tile = (x: number, y: number, w: number, h: number, pad = 3): Tile =>
  [(x + pad) / ATLAS, 1 - (y + h - pad) / ATLAS, (x + w - pad) / ATLAS, 1 - (y + pad) / ATLAS];
const tiles = (y: number, w: number, h: number, n: number) => Array.from({ length: n }, (_, i) => tile(i * w, y, w, h));
// Rows: ground displays, second-floor retail glazing, upper windows (256 px each), cladding (256 × 128 px, 3.2 × 1.6 m)
// and parts (128 px, 1.6 m): plain render, sign panel, awning cloth, lit soffit, shutter, fascia panel, reveal, metal.
const SHOP = tiles(0, 256, 256, 4), RETAIL = tiles(256, 256, 256, 4), UPPER = tiles(512, 256, 256, 4);
const CLAD = tiles(768, 256, 128, 4), PART = tiles(896, 128, 128, 8);
const PLAIN = PART[0]!, SIGN = PART[1]!, AWNING = PART[2]!, SOFFIT = PART[3]!, SHUTTER = PART[4]!, FASCIA = PART[5]!,
  REVEAL = PART[6]!, METAL = PART[7]!;
/** The part of a material tile a w × h m face shows at the tile's own scale (stretched once past its size). */
const crop = (t: Tile, w: number, h: number, across = 1.6, up = 1.6): Tile =>
  [t[0], t[3] - (t[3] - t[1]) * Math.min(1, h / up), t[0] + (t[2] - t[0]) * Math.min(1, w / across), t[3]];

const BODIES = [0xcfc2a8, 0xc9bfae, 0xb9b2a6, 0xd6d2c8, 0x8e968a, 0x8a5a44, 0x4c4c4f, 0xa8684a, 0x66707c, 0xbfae8e];
const STONES = [0x3a3836, 0x57524c, 0x6e675e], TRIMS = [0x2b2a2a, 0x4a4743, 0xd8d4cb, 0x6b5a48];
const ACCENTS = [0x8c2f28, 0x2f5a44, 0x26405e, 0xb88a2c, 0x2c2c2e, 0xe6dfd0, 0x2e6a6c, 0x6a2a3c, 0xb5622e];
const WOODS = [0x7a5536, 0x5c3d26, 0x9a7448], ROOFS = [0x34383c, 0x4d6a5c, 0x5a4032, 0x2a2a2c];

const mulberry = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
/** A run's own seed, from where it stands: the same building whatever the order of the runs. */
const seedOf = (r: Sun60Run) =>
  (Math.round(r.a.x * 8) * 73856093) ^ (Math.round(r.a.y * 8) * 19349663) ^ (Math.round(r.b.x * 8) * 83492791) ^ (r.side < 0 ? 0 : 0x9e3779b9);

// ---------------------------------------------------------------------------------------------------- atlas

type G = CanvasRenderingContext2D;
type Painter = (g: G, w: number, h: number, r: () => number) => void;
const GOODS = ["#b9483e", "#d8b24a", "#4f7fa8", "#e8e2d2", "#5f9a6a", "#c77a9a", "#3d4a5c", "#e09a4a"];
const fill = (g: G, c: string | CanvasGradient, x: number, y: number, w: number, h: number) => { g.fillStyle = c; g.fillRect(x, y, w, h); };
const ramp = (g: G, x0: number, y0: number, x1: number, y1: number, ...stops: string[]) => {
  const k = g.createLinearGradient(x0, y0, x1, y1);
  stops.forEach((c, i) => k.addColorStop(i / Math.max(1, stops.length - 1), c));
  return k;
};
const glow = (g: G, x: number, y: number, r: number, rgb: string, a: number) => {
  const k = g.createRadialGradient(x, y, 0, x, y, r);
  k.addColorStop(0, `rgba(${rgb},${a})`);
  k.addColorStop(1, `rgba(${rgb},0)`);
  fill(g, k, x - r, y - r, 2 * r, 2 * r);
};
const grey = (hue: number, sat: number, light: number) => `hsl(${hue},${sat}%,${light.toFixed(1)}%)`;
/**
 * Glass over a painted interior: the dusk sky and a streak in the pane, the head's shade, then the frame, mullions
 * (`cols`) and transoms (`rows`) with a lit and a shaded edge.
 */
function glaze(g: G, w: number, h: number, frame: string, cols: number[], rows: number[], t = 6) {
  fill(g, ramp(g, 0, 0, 0, h * 0.5, "rgba(96,116,150,.3)", "rgba(96,116,150,0)"), 0, 0, w, h * 0.5);
  g.fillStyle = "rgba(255,255,255,.06)";
  g.beginPath(); g.moveTo(w * 0.18, 0); g.lineTo(w * 0.42, 0); g.lineTo(w * 0.2, h); g.lineTo(-w * 0.04, h); g.fill();
  fill(g, ramp(g, 0, 0, 0, h * 0.2, "rgba(0,0,0,.42)", "rgba(0,0,0,0)"), 0, 0, w, h * 0.2);
  const post = (x: number, bw: number) => { fill(g, frame, x, 0, bw, h); fill(g, "rgba(255,255,255,.16)", x, 0, 1, h); fill(g, "rgba(0,0,0,.3)", x + bw, 0, 2, h); };
  const rail = (y: number, bh: number) => { fill(g, frame, 0, y, w, bh); fill(g, "rgba(255,255,255,.16)", 0, y, w, 1); fill(g, "rgba(0,0,0,.3)", 0, y + bh, w, 2); };
  for (const c of cols) post(c * w - t / 2, t);
  for (const r of rows) rail(r * h - t / 2, t);
  post(0, t + 2); post(w - t - 2, t + 2); rail(0, t + 2); rail(h - t - 2, t + 2);
}
/** A dress form on a stand (no figure, no face). */
function bust(g: G, x: number, y: number, c: string) {
  fill(g, "#3a3028", x - 1.5, y - 66, 3, 66);
  fill(g, "#3a3028", x - 13, y - 3, 26, 3);
  g.fillStyle = c;
  g.beginPath(); g.moveTo(x - 20, y - 122); g.quadraticCurveTo(x, y - 136, x + 20, y - 122); g.lineTo(x + 14, y - 62); g.lineTo(x - 14, y - 62); g.fill();
  fill(g, "rgba(255,255,255,.14)", x - 16, y - 120, 5, 56);
}
const items = (g: G, r: () => number, x0: number, x1: number, y: number, tall: number, palette: string[]) => {
  for (let x = x0; x < x1;) {
    const bw = 5 + Math.floor(r() * 8), bh = tall * (0.55 + 0.45 * r());
    fill(g, palette[Math.floor(r() * palette.length)]!, x, y - bh, bw, bh);
    x += bw + 1 + Math.floor(r() * 3);
  }
};

const SHOPS: Painter[] = [
  // Dress forms under a warm strip light.
  (g, w, h) => {
    fill(g, ramp(g, 0, 0, 0, h, "#b8935f", "#e2c491", "#c9a673"), 0, 0, w, h);
    for (let i = 1; i < 5; i++) fill(g, "rgba(92,60,28,.16)", i * w / 5, 0, 2, h * 0.78);
    fill(g, ramp(g, 0, h * 0.78, 0, h, "#a98660", "#7b5f41"), 0, h * 0.78, w, h * 0.22);
    fill(g, "#fff0cf", w * 0.1, h * 0.12, w * 0.8, 3);
    ["#7c3a36", "#d9d2c2", "#2e4c5c"].forEach((c, i) => { const x = w * (0.24 + 0.26 * i); glow(g, x, h * 0.13, 60, "255,236,196", 0.5); bust(g, x, h * 0.82, c); });
    fill(g, "#2c2724", 0, h - 26, w, 26); fill(g, "rgba(255,255,255,.14)", 0, h - 26, w, 2);
    glaze(g, w, h, "#2b2622", [0.5], [0.1]);
  },
  // Stocked shelves under cool light.
  (g, w, h, r) => {
    fill(g, ramp(g, 0, 0, 0, h, "#c4cfce", "#e6ecea", "#aab6b8"), 0, 0, w, h);
    for (let j = 0; j < 5; j++) {
      const y = h * (0.2 + 0.13 * j);
      fill(g, "#f8fbf6", 0, y - 3, w, 2);
      items(g, r, 8, w - 8, y + 26, 22, GOODS);
      fill(g, "#6d7679", 0, y + 26, w, 4);
    }
    fill(g, "#fdfdf4", w * 0.08, h * 0.09, w * 0.84, 4); glow(g, w * 0.5, h * 0.1, 110, "240,250,255", 0.35);
    fill(g, "#d9dcdc", 0, h - 22, w, 22);
    glaze(g, w, h, "#c6cacc", [1 / 3, 2 / 3], [0.14]);
  },
  // A timber lattice over a paper-warm glow, on a boarded dado and a stone base.
  (g, w, h) => {
    fill(g, ramp(g, 0, 0, 0, h, "#d9b77c", "#f1dcae", "#cfa86a"), 0, 0, w, h);
    glow(g, w * 0.5, h * 0.4, 120, "255,232,180", 0.4);
    for (let x = 10; x < w; x += 9) fill(g, "#4a2f1c", x, h * 0.1, 3, h * 0.62);
    for (const y of [0.1, 0.32]) fill(g, "#3e2716", 0, h * y, w, 5);
    fill(g, ramp(g, 0, h * 0.7, 0, h, "#5d3f27", "#3c2818"), 0, h * 0.7, w, h * 0.3);
    for (let x = 0; x < w; x += 32) fill(g, "rgba(0,0,0,.22)", x, h * 0.72, 1, h * 0.2);
    fill(g, "#3e2716", 0, h * 0.7, w, 5); fill(g, "#77726a", 0, h - 20, w, 20);
    glaze(g, w, h, "#3a2415", [0.5], [], 8);
  },
  // A dim counter room: pendants, a back shelf, stools.
  (g, w, h, r) => {
    fill(g, ramp(g, 0, 0, 0, h, "#2b2019", "#4a3526", "#33251b"), 0, 0, w, h);
    fill(g, "#5a4330", w * 0.08, h * 0.4, w * 0.84, 3); items(g, r, w * 0.1, w * 0.9, h * 0.4, 20, ["#b8792e", "#4f6a45", "#d9c9a6", "#7a3324"]);
    for (let i = 0; i < 3; i++) {
      const x = w * (0.22 + 0.28 * i);
      fill(g, "#17120f", x - 0.5, 0, 1, h * 0.26); glow(g, x, h * 0.3, 46, "255,196,120", 0.75); fill(g, "#e8c08a", x - 7, h * 0.26, 14, 8);
    }
    fill(g, "#6b4a30", 0, h * 0.62, w, 6); fill(g, "#3b2a1e", 0, h * 0.64, w, h * 0.27);
    for (let i = 0; i < 4; i++) { const x = w * (0.16 + 0.22 * i); fill(g, "#1c1613", x - 8, h * 0.7, 16, 4); fill(g, "#1c1613", x - 1, h * 0.7, 2, 44); }
    fill(g, "#25201d", 0, h - 22, w, 22);
    glaze(g, w, h, "#1d1b1a", [0.5], [0.16]);
  },
];

const RETAILS: Painter[] = [
  // A bright sales floor: ceiling troffers and garment rails.
  (g, w, h, r) => {
    fill(g, ramp(g, 0, 0, 0, h, "#e9e2cf", "#d2c7ac", "#a89b82"), 0, 0, w, h);
    for (let j = 0; j < 3; j++) for (let i = 0; i < 5; i++) fill(g, "#fffbe8", 14 + i * 50 + j * 6, 26 + j * 20, 30 - j * 5, 4);
    for (let i = 0; i < 4; i++) { const x = 10 + i * 62; fill(g, "#4d4a45", x, h * 0.6, 52, 2); items(g, r, x + 2, x + 50, h * 0.6 + 46, 44, GOODS); }
    fill(g, "#8f8672", 0, h * 0.86, w, h * 0.14);
    glaze(g, w, h, "#3b3d40", [0.25, 0.5, 0.75], [], 5);
  },
  // A roller blind half down over a warm room.
  (g, w, h, r) => {
    fill(g, ramp(g, 0, 0, 0, h, "#caa56e", "#e8cc98", "#b08c5c"), 0, 0, w, h);
    glow(g, w * 0.3, h * 0.7, 90, "255,228,170", 0.35);
    fill(g, "#5b4630", w * 0.52, h * 0.66, w * 0.4, h * 0.3); items(g, r, w * 0.54, w * 0.9, h * 0.66, 18, ["#d9c9a6", "#7c3a36", "#3d4a5c"]);
    const drop = h * (0.38 + 0.2 * r());
    fill(g, ramp(g, 0, 0, 0, drop, "#d8d0bc", "#efe8d6"), 0, 0, w, drop);
    for (let y = 6; y < drop; y += 7) fill(g, "rgba(0,0,0,.07)", 0, y, w, 1);
    fill(g, "#9c9482", 0, drop - 3, w, 3);
    glaze(g, w, h, "#b9bbb8", [0.5], []);
  },
  // Mirrors, pendants and a row of plants on the sill.
  (g, w, h, r) => {
    fill(g, ramp(g, 0, 0, 0, h, "#5a4030", "#8a6642", "#4b3526"), 0, 0, w, h);
    for (let i = 0; i < 3; i++) {
      const x = 48 + i * 80;
      glow(g, x, h * 0.24, 50, "255,206,140", 0.7); fill(g, "#c9b592", x - 18, h * 0.36, 36, 70); fill(g, "#e9dcc0", x - 15, h * 0.36 + 3, 30, 64);
    }
    for (let i = 0; i < 4; i++) {
      const x = 34 + i * 62;
      g.fillStyle = i % 2 ? "#35543a" : "#46683f";
      g.beginPath(); g.arc(x, h * 0.8, 15 + 6 * r(), 0, Math.PI * 2); g.fill();
      fill(g, "#8a5a3c", x - 7, h * 0.86, 14, h * 0.1);
    }
    glaze(g, w, h, "#23201e", [1 / 3, 2 / 3], [0.14], 5);
  },
  // Tinted glass holding the dusk and the far side of the street.
  (g, w, h, r) => {
    fill(g, ramp(g, 0, 0, 0, h, "#3c4a5c", "#5c5f68", "#8a6c58"), 0, 0, w, h);
    for (let i = 0; i < 5; i++) fill(g, "rgba(20,24,32,.25)", r() * w, h * (0.4 + 0.3 * r()), 20 + 30 * r(), h);
    for (let i = 0; i < 4; i++) fill(g, "rgba(255,236,200,.35)", 20 + i * 60, h * 0.2, 34, 3);
    glaze(g, w, h, "#2a2d31", [1 / 3, 2 / 3], [0.5], 5);
  },
];

const UPPERS: Painter[] = [
  // An office floor: troffers, screens, slatted blinds part way down.
  (g, w, h, r) => {
    fill(g, ramp(g, 0, 0, 0, h, "#d6cfbb", "#c2b89e", "#8f8872"), 0, 0, w, h);
    for (let i = 0; i < 4; i++) fill(g, "#fffdf0", 16 + i * 62, h * 0.1, 40, 5);
    fill(g, "#5e5a50", 0, h * 0.72, w, h * 0.28);
    for (let i = 0; i < 5; i++) fill(g, "#2a2e36", 14 + i * 50, h * 0.6, 26, 18);
    for (let y = 4, drop = h * (0.25 + 0.3 * r()); y < drop; y += 5) fill(g, "rgba(244,240,228,.85)", 0, y, w, 3);
    glaze(g, w, h, "#8e9296", [1 / 3, 2 / 3], [], 5);
  },
  // Drawn curtains either side of a lamp-lit room.
  (g, w, h) => {
    fill(g, ramp(g, 0, 0, 0, h, "#e0bd84", "#f0d7a6", "#c79e66"), 0, 0, w, h);
    for (const [x0, x1] of [[0, w * 0.3], [w * 0.72, w]] as const) {
      fill(g, "#b79a74", x0, 0, x1 - x0, h);
      for (let x = x0; x < x1; x += 9) fill(g, "rgba(60,40,20,.22)", x, 0, 3, h);
    }
    glow(g, w * 0.5, h * 0.35, 80, "255,240,200", 0.5);
    glaze(g, w, h, "#d7d4cc", [0.5], [0.74]);
  },
  // Curtain wall: vision glass over a spandrel pane.
  (g, w, h) => {
    fill(g, ramp(g, 0, 0, 0, h * 0.72, "#46566a", "#59606c", "#7c6a60"), 0, 0, w, h * 0.72);
    fill(g, "rgba(255,232,190,.26)", w * 0.36, h * 0.08, w * 0.3, h * 0.6);
    fill(g, ramp(g, 0, h * 0.72, 0, h, "#2e3640", "#3a3f47"), 0, h * 0.72, w, h * 0.28);
    glaze(g, w, h, "#9aa0a6", [1 / 3, 2 / 3], [0.72], 4);
  },
  // A sliding window, one leaf lit behind its curtain, with a balcony rail across.
  (g, w, h) => {
    fill(g, ramp(g, 0, 0, 0, h, "#2d3540", "#3d4048"), 0, 0, w, h);
    fill(g, ramp(g, w * 0.08, 0, w * 0.48, 0, "#e8c88e", "#caa468"), w * 0.08, h * 0.08, w * 0.4, h * 0.84);
    for (let x = w * 0.1; x < w * 0.48; x += 10) fill(g, "rgba(70,46,20,.2)", x, h * 0.08, 3, h * 0.84);
    glaze(g, w, h, "#cfcfca", [0.5], [], 5);
    for (let x = 4; x < w; x += 10) fill(g, "#55595c", x, h * 0.58, 2, h * 0.42);
    fill(g, "#6a6e70", 0, h * 0.56, w, 5);
  },
];

const CLADS: Painter[] = [
  // Stack-bond wall tile.
  (g, w, h, r) => {
    for (let y = 0; y < h; y += 8) for (let x = 0; x < w; x += 16) fill(g, grey(40, 6, 84 + 8 * r()), x, y, 16, 8);
    for (let y = 0; y < h; y += 8) fill(g, "rgba(90,86,80,.35)", 0, y, w, 1);
    for (let x = 0; x < w; x += 16) fill(g, "rgba(90,86,80,.3)", x, 0, 1, h);
  },
  // Lapped metal siding with panel joints.
  (g, w, h) => {
    for (let y = 0; y < h; y += 24) { fill(g, ramp(g, 0, y, 0, y + 24, "#f2f1ee", "#dcdad6"), 0, y, w, 24); fill(g, "rgba(0,0,0,.28)", 0, y + 22, w, 2); fill(g, "rgba(255,255,255,.5)", 0, y, w, 1); }
    for (let x = 96; x < w; x += 96) fill(g, "rgba(0,0,0,.16)", x, 0, 1, h);
  },
  // Vertical slats over a dark void.
  (g, w, h) => {
    for (let x = 0; x < w; x += 10) { fill(g, ramp(g, x, 0, x + 7, 0, "#f0ede6", "#cfcbc2"), x, 0, 7, h); fill(g, "#4a4640", x + 7, 0, 3, h); }
  },
  // Long brick tile in running bond.
  (g, w, h, r) => {
    fill(g, "#a39c92", 0, 0, w, h);
    for (let y = 0, k = 0; y < h; y += 6, k++) for (let x = k % 2 ? -10 : 0; x < w; x += 20) fill(g, grey(28, 10, 74 + 14 * r()), x, y, 19, 5);
  },
];

const PARTS: Painter[] = [
  // Plain render: speckle and faint rain streaks that survive a tall stretch.
  (g, w, h, r) => {
    fill(g, "#e9e7e2", 0, 0, w, h);
    for (let i = 0; i < 260; i++) fill(g, r() < 0.5 ? "rgba(0,0,0,.03)" : "rgba(255,255,255,.05)", r() * w, r() * h, 2, 2);
    for (let i = 0; i < 9; i++) fill(g, "rgba(0,0,0,.035)", r() * w, 0, 2 + 3 * r(), h);
  },
  // A blank lit sign panel in its frame.
  (g, w, h) => {
    fill(g, "#161514", 0, 0, w, h);
    fill(g, ramp(g, 0, 0, 0, h, "#fffdf6", "#efeadf"), 7, 7, w - 14, h - 14);
    glow(g, w / 2, h / 2, w * 0.55, "255,255,255", 0.3);
    fill(g, "rgba(0,0,0,.09)", 7, h * 0.74, w - 14, h * 0.09);
    for (const [x, y, bw, bh] of [[13, 13, w - 26, 1], [13, h - 14, w - 26, 1], [13, 13, 1, h - 26], [w - 14, 13, 1, h - 26]] as const) fill(g, "rgba(0,0,0,.14)", x, y, bw, bh);
  },
  // Striped awning cloth, shaded toward the hem.
  (g, w, h) => {
    for (let x = 0; x < w; x += 32) { fill(g, "#f4f1ea", x, 0, 16, h); fill(g, "#b4aea2", x + 16, 0, 16, h); }
    fill(g, ramp(g, 0, 0, 0, h, "rgba(0,0,0,0)", "rgba(0,0,0,.24)"), 0, 0, w, h);
    fill(g, "rgba(0,0,0,.2)", 0, h - 8, w, 1);
  },
  // Soffit boards with four downlights.
  (g, w, h) => {
    fill(g, "#bdb9b0", 0, 0, w, h);
    for (let x = 0; x < w; x += 32) fill(g, "rgba(0,0,0,.1)", x, 0, 1, h);
    for (const x of [32, 96]) for (const y of [32, 96]) {
      glow(g, x, y, 28, "255,240,205", 0.9);
      g.fillStyle = "#fff6dc"; g.beginPath(); g.arc(x, y, 5, 0, Math.PI * 2); g.fill();
    }
  },
  // A rolled shutter.
  (g, w, h) => {
    for (let y = 0; y < h; y += 6) { fill(g, ramp(g, 0, y, 0, y + 5, "#eceae6", "#c4c1bb"), 0, y, w, 5); fill(g, "rgba(0,0,0,.3)", 0, y + 5, w, 1); }
    fill(g, "#aaa7a0", 0, h - 12, w, 12);
    fill(g, ramp(g, 0, 0, 0, h * 0.25, "rgba(0,0,0,.4)", "rgba(0,0,0,0)"), 0, 0, w, h * 0.25);
  },
  // A blank fascia board in a trim, washed from below.
  (g, w, h) => {
    fill(g, "#2a2826", 0, 0, w, h);
    fill(g, ramp(g, 0, 0, 0, h, "#e4e0d6", "#f6f3ec"), 6, 6, w - 12, h - 12);
    glow(g, w / 2, h - 10, w * 0.6, "255,244,214", 0.4);
    fill(g, "#fff4d6", 10, h - 13, w - 20, 3);
  },
  // A reveal: lit at the arris, dark at the back, grimed at the foot.
  (g, w, h) => {
    fill(g, ramp(g, 0, 0, w, 0, "#8e8a84", "#34312e"), 0, 0, w, h);
    fill(g, ramp(g, 0, h * 0.75, 0, h, "rgba(0,0,0,0)", "rgba(0,0,0,.35)"), 0, h * 0.75, w, h * 0.25);
  },
  // Brushed metal.
  (g, w, h, r) => {
    fill(g, ramp(g, 0, 0, w, 0, "#d9d8d6", "#f1f0ee", "#cfcdca"), 0, 0, w, h);
    for (let i = 0; i < 40; i++) fill(g, "rgba(0,0,0,.04)", 0, r() * h, w, 1);
  },
];

/** The one atlas, or a flat stone texel where there is no 2D canvas (tests, a blocked context). */
function atlas(): THREE.Texture {
  const canvas = typeof document === "undefined" ? null : document.createElement("canvas") as HTMLCanvasElement;
  if (canvas) { canvas.width = ATLAS; canvas.height = ATLAS; }
  const g = canvas && typeof canvas.getContext === "function" ? canvas.getContext("2d") : null;
  if (!canvas || !g) {
    const flat = new THREE.DataTexture(new Uint8Array([200, 196, 188, 255]), 1, 1);
    flat.colorSpace = THREE.SRGBColorSpace;
    flat.needsUpdate = true;
    return flat;
  }
  const r = mulberry(60);
  const paint = (painters: Painter[], y: number, w: number, h: number) => painters.forEach((p, i) => {
    g.save(); g.translate(i * w, y); g.beginPath(); g.rect(0, 0, w, h); g.clip();
    p(g, w, h, r);
    g.restore();
  });
  paint(SHOPS, 0, 256, 256); paint(RETAILS, 256, 256, 256); paint(UPPERS, 512, 256, 256); paint(CLADS, 768, 256, 128); paint(PARTS, 896, 128, 128);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  return map;
}

// ------------------------------------------------------------------------------------------------- geometry

const E1 = new THREE.Vector3(), E2 = new THREE.Vector3();
/** Indexed quads with a normal, an atlas rectangle, a tint and a glow each. */
class Faces {
  readonly position: number[] = [];
  readonly normal: number[] = [];
  readonly uv: number[] = [];
  readonly tint: number[] = [];
  readonly index: number[] = [];
  /** `p` runs bottom left, bottom right, top right, top left; wound so `n` is the front face. */
  quad(p: readonly [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3], n: THREE.Vector3, t: Tile, c: THREE.Color, lit = 0) {
    const base = this.position.length / 3, uv = [t[0], t[1], t[2], t[1], t[2], t[3], t[0], t[3]];
    p.forEach((v, i) => {
      this.position.push(v.x, v.y, v.z);
      this.normal.push(n.x, n.y, n.z);
      this.uv.push(uv[i * 2]!, uv[i * 2 + 1]!);
      this.tint.push(c.r, c.g, c.b, lit);
    });
    const ccw = E1.subVectors(p[1], p[0]).cross(E2.subVectors(p[2], p[0])).dot(n) >= 0;
    this.index.push(base, base + (ccw ? 1 : 2), base + (ccw ? 2 : 1), base, base + (ccw ? 2 : 3), base + (ccw ? 3 : 2));
  }
}

/** One run's frontage. s runs a → b, o is the distance from the walking line, y the height over the grade. */
function building(f: Faces, run: Sun60Run, grade: number, setback: number) {
  const span = run.b.clone().sub(run.a), length = span.length(), H = run.height;
  if (!(length >= 1.5) || !(H >= 5.5)) return;
  const rnd = mulberry(seedOf(run)), between = (a: number, b: number) => a + (b - a) * rnd();
  const pick = <T>(list: readonly T[]) => list[Math.floor(rnd() * list.length)]!;
  const tone = (hex: number, k = 1) => new THREE.Color(hex).multiplyScalar(k);
  const u = span.divideScalar(length), side = run.side < 0 ? -1 : 1, ox = -u.y * side, oz = u.x * side;
  const W = length - 2 * END, x0 = run.a.x + u.x * END, z0 = run.a.y + u.y * END;
  const at = (s: number, o: number, y: number) => {
    const d = Math.max(o, MIN_OFFSET, setback - REACH);
    return new THREE.Vector3(x0 + u.x * s + ox * d, grade + y, z0 + u.y * s + oz * d);
  };
  const STREET = new THREE.Vector3(-ox, 0, -oz), AWAY = new THREE.Vector3(ox, 0, oz), UP = new THREE.Vector3(0, 1, 0), DOWN = new THREE.Vector3(0, -1, 0);
  const ALONG = [new THREE.Vector3(-u.x, 0, -u.y), new THREE.Vector3(u.x, 0, u.y)] as const;
  /** Facing the street at offset `o`. */
  const front = (s0: number, s1: number, y0: number, y1: number, o: number, t: Tile, c: THREE.Color, lit = 0) =>
    f.quad([at(s0, o, y0), at(s1, o, y0), at(s1, o, y1), at(s0, o, y1)], STREET, t, c, lit);
  /** Across the street's line at `s`, facing back down it (`dir` −1) or on along it (+1); the tile runs front to back. */
  const cheek = (s: number, o0: number, o1: number, y0: number, y1: number, dir: number, t: Tile, c: THREE.Color, lit = 0) =>
    f.quad([at(s, o0, y0), at(s, o1, y0), at(s, o1, y1), at(s, o0, y1)], ALONG[dir < 0 ? 0 : 1], t, c, lit);
  /** Level at `y`, facing up or down. */
  const flat = (s0: number, s1: number, o0: number, o1: number, y: number, up: boolean, t: Tile, c: THREE.Color, lit = 0) =>
    f.quad([at(s0, o0, y), at(s1, o0, y), at(s1, o1, y), at(s0, o1, y)], up ? UP : DOWN, t, c, lit);
  /** A box standing out from `o1` to `o0`: front, both ends, top and underside. */
  const box = (s0: number, s1: number, o0: number, o1: number, y0: number, y1: number, t: Tile, c: THREE.Color, lit = 0) => {
    front(s0, s1, y0, y1, o0, crop(t, s1 - s0, y1 - y0), c, lit);
    cheek(s0, o0, o1, y0, y1, -1, crop(t, o1 - o0, y1 - y0), c);
    cheek(s1, o0, o1, y0, y1, 1, crop(t, o1 - o0, y1 - y0), c);
    flat(s0, s1, o0, o1, y1, true, crop(t, s1 - s0, o1 - o0), c);
    flat(s0, s1, o0, o1, y0, false, crop(t, s1 - s0, o1 - o0), c);
  };
  /** A pitched plane from the low outer edge (`o0`, `y0`) up to the wall (`o1`, `y1`), and its two gable cheeks. */
  const pitch = (s0: number, s1: number, o0: number, o1: number, y0: number, y1: number, t: Tile, c: THREE.Color) => {
    const n = STREET.clone().multiplyScalar(y1 - y0).addScaledVector(UP, o1 - o0).normalize();
    f.quad([at(s0, o0, y0), at(s1, o0, y0), at(s1, o1, y1), at(s0, o1, y1)], n, t, c);
    for (const [s, dir] of [[s0, 0], [s1, 1]] as const) f.quad([at(s, o0, y0), at(s, o1, y0), at(s, o1, y1), at(s, o1, y1)], ALONG[dir], PLAIN, c);
  };

  // The building's character.
  const wall = setback - SKIN, proud = pick([0, 0.1, 0.16]), face = wall - proud, back = setback - DISPLAY;
  const top = H - 0.4, g = Math.min(between(3.7, 4.3), top - 0.6), hh = g - between(0.7, 1);
  let g2 = g + between(3.3, 3.8);
  if (top - g < 2.8) g2 = g; else if (top - g2 < 2.6) g2 = top;
  const floors = top - g2 >= 2.6 ? Math.max(1, Math.round((top - g2) / 3.4)) : 0, fh = floors ? (top - g2) / floors : 0;
  const n = Math.max(1, Math.round(W / between(2.7, 3.5))), bw = W / n, pw = Math.min(between(0.4, 0.6), bw * 0.3);
  const bays = Array.from({ length: n }, (_, k) => [k * bw + pw / 2, (k + 1) * bw - pw / 2] as const);
  const piers = Array.from({ length: n + 1 }, (_, k) => [Math.max(0, k * bw - pw / 2), Math.min(W, k * bw + pw / 2)] as const);
  const body = tone(pick(BODIES), between(0.88, 1.02)), clad = pick(CLAD);
  const pier = rnd() < 0.35 ? tone(pick(STONES)) : body.clone().multiplyScalar(between(0.78, 0.98));
  const foot = pier.clone().multiplyScalar(0.55), trim = tone(pick(TRIMS)), shade = body.clone().multiplyScalar(0.5), flank = body.clone().multiplyScalar(0.8);
  const accents = [tone(pick(ACCENTS)), tone(pick(ACCENTS))] as const;
  const lamp = rnd() < 0.7 ? new THREE.Color(1, 0.92, 0.8) : new THREE.Color(0.9, 0.96, 1), unlit = new THREE.Color(0.27, 0.3, 0.37);
  const white = new THREE.Color(1, 1, 1), shutter = new THREE.Color(0.62, 0.62, 0.6);
  const shops = [pick(SHOP), pick(SHOP)] as const, retail = [pick(RETAIL), pick(RETAIL)] as const;
  const eave = Math.floor(rnd() * 4), fascia = Math.floor(rnd() * 4), ofa = face - between(0.08, 0.26);
  const reachOut = setback - between(1.2, 1.45);
  const style = Math.floor(rnd() * 3), upper = style === 2 ? UPPER[2]! : pick(style ? [UPPER[1]!, UPPER[3]!] : [UPPER[0]!, UPPER[3]!]);
  const cladding = (w: number, h: number) => crop(clad, w, h, 3.2);

  // Ground floor: displays set back between piers, a lit soffit over each, a base course on the piers.
  bays.forEach(([s0, s1], k) => {
    const shut = rnd() < 0.1;
    front(s0, s1, 0, hh, back, shut ? SHUTTER : shops[rnd() < 0.7 ? 0 : 1], shut ? shutter : lamp, shut ? 0 : 0.9);
    cheek(s0, face, back, 0, hh, 1, REVEAL, pier);
    cheek(s1, face, back, 0, hh, -1, REVEAL, pier);
    flat(s0, s1, face, back, hh, false, SOFFIT, white, shut ? 0.15 : 0.5);
    // The fascia over the bay: a blank lit board in the bay's colour, timber slats or metal siding.
    const tint = fascia < 2 ? accents[k % 2]! : fascia === 2 ? tone(pick(WOODS)) : trim;
    front(k * bw, (k + 1) * bw, hh, g, ofa, fascia < 2 ? FASCIA : crop(CLAD[fascia === 2 ? 2 : 1]!, bw, g - hh, 3.2), tint, fascia < 2 ? 0.4 : 0);
  });
  for (const [p0, p1] of piers) {
    front(p0, p1, 0, 0.42, face, crop(PLAIN, p1 - p0, 0.42), foot);
    front(p0, p1, 0.42, hh, face, crop(PLAIN, p1 - p0, hh), pier);
  }
  flat(0, W, ofa, face, g, true, crop(PLAIN, W, face - ofa), trim);
  flat(0, W, ofa, face, hh, false, crop(PLAIN, W, face - ofa), shade);
  cheek(0, ofa, face, hh, g, -1, crop(PLAIN, face - ofa, g - hh), trim);
  cheek(W, ofa, face, hh, g, 1, crop(PLAIN, face - ofa, g - hh), trim);

  // The eave: a flat lit canopy, a cloth awning to each bay, a pent roof at the floor line, or none.
  if (eave === 0) {
    front(0, W, hh + 0.02, hh + 0.18, reachOut, crop(METAL, W, 0.16), trim);
    flat(0, W, reachOut, ofa, hh + 0.18, true, crop(METAL, W, 1), trim);
    cheek(0, reachOut, ofa, hh + 0.02, hh + 0.18, -1, crop(METAL, 1, 0.16), trim);
    cheek(W, reachOut, ofa, hh + 0.02, hh + 0.18, 1, crop(METAL, 1, 0.16), trim);
    for (let k = 0; k < n; k++) flat(k * bw, (k + 1) * bw, reachOut, ofa, hh + 0.02, false, SOFFIT, white, 0.45);
  } else if (eave === 1) {
    const cloth = accents[1]!.clone().lerp(white, 0.25);
    for (let k = 0; k < n; k++) {
      const s0 = k * bw + 0.08, s1 = (k + 1) * bw - 0.08, low = hh - 0.12;
      pitch(s0, s1, reachOut, ofa - 0.01, low, hh + 0.55, AWNING, cloth);
      front(s0, s1, low - 0.2, low, reachOut, crop(AWNING, s1 - s0, 0.2), cloth);
    }
  } else if (eave === 2 && g2 > g) {
    const roof = tone(pick(ROOFS));
    pitch(0, W, reachOut, face - 0.01, g - 0.02, g + 0.45, crop(CLAD[1]!, W, 1.4, 3.2), roof);
    front(0, W, g - 0.13, g - 0.02, reachOut, crop(METAL, W, 0.11), roof);
  }

  // Wall bands between the window rows, bay by bay, on the wall plane.
  let open = g;
  const band = (y1: number) => {
    if (y1 - open > 0.02) for (const [s0, s1] of bays) front(s0, s1, open, y1, wall, cladding(s1 - s0, y1 - open), body);
    open = Math.max(open, y1);
  };

  // Second floor: retail glazing in a reveal, with a sill, a head and sometimes mullion fins.
  if (g2 > g) {
    const sill = g + (eave === 2 ? between(0.6, 0.9) : between(0.45, 0.85)), head = Math.min(g2 - between(0.35, 0.55), sill + 3), glass = wall + 0.2;
    const fins = rnd() < 0.5, on = rnd() < 0.8;
    band(sill);
    for (const [s0, s1] of bays) {
      const lit = on ? rnd() < 0.85 : rnd() < 0.2;
      front(s0, s1, sill, head, glass, retail[rnd() < 0.7 ? 0 : 1], lit ? lamp : unlit, lit ? 0.8 : 0.3);
      cheek(s0, wall, glass, sill, head, 1, REVEAL, body);
      cheek(s1, wall, glass, sill, head, -1, REVEAL, body);
      flat(s0, s1, wall, glass, sill, true, crop(PLAIN, s1 - s0, 0.2), trim);
      flat(s0, s1, wall, glass, head, false, crop(PLAIN, s1 - s0, 0.2), shade);
      if (fins) for (const t of [1 / 3, 2 / 3]) {
        const s = s0 + (s1 - s0) * t;
        front(s - 0.035, s + 0.035, sill, head, wall + 0.02, crop(METAL, 0.07, 1.6), trim);
        cheek(s - 0.035, wall + 0.02, glass, sill, head, -1, crop(METAL, 0.18, 1.6), trim);
        cheek(s + 0.035, wall + 0.02, glass, sill, head, 1, crop(METAL, 0.18, 1.6), trim);
      }
    }
    open = head;
  }

  // Upper floors: ribbon windows, punched windows in cladding, or a curtain wall; a floor is mostly lit or mostly not.
  for (let j = 0; j < floors; j++) {
    const y0 = g2 + j * fh, sill = style === 2 ? y0 : y0 + between(0.85, 1.05), head = style === 2 ? y0 + fh : Math.min(y0 + fh - 0.55, sill + 2.1);
    const on = rnd() < 0.5;
    band(sill);
    for (const [s0, s1] of bays) {
      const lit = on ? rnd() < 0.8 : rnd() < 0.15, inset = style === 1 ? Math.min(0.45, (s1 - s0) * 0.18) : 0;
      front(s0 + inset, s1 - inset, sill, head, wall, upper, lit ? lamp : unlit, lit ? 0.75 : 0.3);
      if (inset) {
        front(s0, s0 + inset, sill, head, wall, cladding(inset, head - sill), body);
        front(s1 - inset, s1, sill, head, wall, cladding(inset, head - sill), body);
      }
    }
    open = head;
  }
  band(top);

  // Piers from the fascia to the parapet, a string course over the second floor, the parapet and the two returns.
  if (top > g) piers.forEach(([p0, p1], k) => {
    front(p0, p1, g, top, face, crop(PLAIN, p1 - p0, top - g), pier);
    if (proud && k > 0) cheek(p0, face, wall, g, top, -1, crop(PLAIN, proud, top - g), pier);
    if (proud && k < n) cheek(p1, face, wall, g, top, 1, crop(PLAIN, proud, top - g), pier);
  });
  if (floors && rnd() < 0.6) box(0, W, face - 0.1, wall, g2 - 0.1, g2 + 0.08, PLAIN, trim);
  box(0, W, face - 0.12, setback, top, H + 0.55, PLAIN, trim);
  f.quad([at(0, setback, H), at(W, setback, H), at(W, setback, H + 0.55), at(0, setback, H + 0.55)], AWAY, crop(PLAIN, W, 0.55), trim);
  cheek(0, face, setback, 0, top, -1, crop(PLAIN, setback - face, top), flank);
  cheek(W, face, setback, 0, top, 1, crop(PLAIN, setback - face, top), flank);

  // Blade signs on pier lines: stacked blank lit panels on both faces, read from either direction.
  const signs = W > 6 ? (rnd() < 0.75 ? 1 : 0) + (W > 12 && rnd() < 0.5 ? 1 : 0) : rnd() < 0.4 ? 1 : 0;
  const first = Math.floor(rnd() * (n + 1));
  for (let i = 0; i < signs; i++) {
    const sc = THREE.MathUtils.clamp(((first + i * Math.max(1, Math.round(n / 2))) % (n + 1)) * bw, 0.2, W - 0.2);
    const y0 = g + between(0.7, 1.1), y1 = Math.min(top - 0.3, y0 + between(3, 9));
    if (y1 - y0 < 1.6) continue;
    const o0 = Math.max(setback - REACH + between(0, 0.15), MIN_OFFSET), o1 = face - 0.14, m = Math.max(1, Math.round((y1 - y0) / between(1.1, 1.7)));
    if (o1 - o0 < 0.3) continue;
    const mostly = rnd() < 0.6 ? tone(0xf2ead8) : accents[0]!, dark = tone(0x1d1c1b);
    for (let k = 0; k < m; k++) {
      const c = rnd() < 0.6 ? mostly : accents[k % 2]!, a = y0 + (y1 - y0) * k / m, b = y0 + (y1 - y0) * (k + 1) / m;
      cheek(sc - 0.1, o0, o1, a, b, -1, SIGN, c, 0.7);
      cheek(sc + 0.1, o0, o1, a, b, 1, SIGN, c, 0.7);
    }
    front(sc - 0.1, sc + 0.1, y0, y1, o0, crop(PLAIN, 0.2, 1.6), dark);
    flat(sc - 0.1, sc + 0.1, o0, o1, y1, true, crop(PLAIN, 0.2, 0.8), dark);
    flat(sc - 0.1, sc + 0.1, o0, o1, y0, false, crop(PLAIN, 0.2, 0.8), dark);
    for (const y of [y0 + 0.25, y1 - 0.25]) flat(sc - 0.04, sc + 0.04, o1, face, y, true, crop(PLAIN, 0.08, 0.14), dark);
  }
}

// ------------------------------------------------------------------------------------------------- material

/**
 * The street shaders' sunset light and haze (astraIkebukuroStreet.ts duskGLSL, constants repeated here), on the
 * atlas times the vertex tint. tint.a is the share that glows by itself (lit glass, sign panels) and ignores the sun;
 * a soft knee keeps sunlit cream and lit glass under white.
 */
const material = (map: THREE.Texture) => new THREE.ShaderMaterial({
  name: "astra-sun60-shops",
  side: THREE.DoubleSide,
  uniforms: { map: { value: map } },
  vertexShader: /* glsl */ `
    attribute vec4 tint;
    varying vec2 vUv;
    varying vec4 vTint;
    varying vec3 vN, vWorld;
    void main(){
      vUv = uv;
      vTint = tint;
      vec4 wp = modelMatrix*vec4(position,1.);
      vWorld = wp.xyz;
      vN = normalize(mat3(modelMatrix)*normal);
      gl_Position = projectionMatrix*viewMatrix*wp;
    }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D map;
    varying vec2 vUv;
    varying vec4 vTint;
    varying vec3 vN, vWorld;
    void main(){
      vec3 N = normalize(vN);
      if (!gl_FrontFacing) N = -N;
      vec3 albedo = texture2D(map, vUv).rgb*vTint.rgb;
      vec3 L = normalize(vec3(1.,.36,-1.42));
      vec3 ambient = vec3(.48,.50,.59), fill = vec3(.88,.79,.68), sun = vec3(3.35,1.89,.89)*.55;
      vec3 c = albedo*(ambient*(.40+.25*N.y)+fill*.56*(.29+.22*N.y+.14*abs(N.z))+sun*max(0.,dot(N,L)));
      c = mix(c, albedo*1.1, vTint.a);
      vec3 over = max(c-.6, 0.);
      c = min(c, vec3(.6))+over/(1.+over*2.5);
      c = mix(c, vec3(1.02,.74,.52), smoothstep(25.,340.,distance(vWorld, cameraPosition))*.72);
      gl_FragColor = vec4(c, 1.);
      #include <colorspace_fragment>
    }`,
});

/**
 * Shopfronts for the filler frontage runs of 60-dori. Each run is one prism's street edge on the walking line
 * (a → b), its side (−1 or 1 along n = (−u.y, u.x)) and its height; `setback` is the prism face's distance from the
 * line and `grade` the street's height. One mesh, one draw, one atlas; null when no run is long or tall enough.
 */
export function sun60Shops(runs: readonly Sun60Run[], grade: number, setback: number): { mesh: THREE.Mesh; dispose(): void } | null {
  const faces = new Faces();
  for (const run of runs) building(faces, run, grade, setback);
  if (!faces.index.length) return null;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(faces.position, 3));
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(faces.normal, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(faces.uv, 2));
  geometry.setAttribute("tint", new THREE.Float32BufferAttribute(faces.tint, 4));
  geometry.setIndex(faces.index);
  geometry.computeBoundingSphere();
  const map = atlas(), skin = material(map), mesh = new THREE.Mesh(geometry, skin);
  mesh.name = "astra-sun60-shops";
  // Look only: never a walk, camera or skin target.
  mesh.userData.astraSkin = false;
  mesh.raycast = () => {};
  return { mesh, dispose() { mesh.removeFromParent(); geometry.dispose(); skin.dispose(); map.dispose(); } };
}
