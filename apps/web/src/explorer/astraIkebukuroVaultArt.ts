// Artwork for the North Link vaults (astraIkebukuroVault.ts, 2026-12-23 JST): the hand-drawn アップルロード lettering,
// six posters, a hanging scroll and wrapping papers. All of it is original and decorative: no brand, tenant,
// direction or service is named, and no photograph is used.
import * as THREE from "three";

export type Stroke = Array<[number, number]>;

/** Pen strokes on a unit body, x right and y up from the foot. A sharp corner is two strokes that meet. */
const GLYPHS: Record<string, Stroke[]> = {
  ア: [[[0.1, 0.86], [0.88, 0.87]], [[0.88, 0.87], [0.8, 0.68], [0.6, 0.5]], [[0.5, 0.68], [0.47, 0.42], [0.36, 0.2], [0.15, 0.02]]],
  ッ: [[[0.14, 0.7], [0.24, 0.44]], [[0.42, 0.77], [0.51, 0.51]], [[0.9, 0.76], [0.79, 0.4], [0.57, 0.16], [0.28, 0.02]]],
  プ: [[[0.08, 0.8], [0.8, 0.81]], [[0.8, 0.81], [0.71, 0.44], [0.5, 0.17], [0.2, 0]],
    [[0.93, 1.01], [0.85, 0.98], [0.82, 0.9], [0.85, 0.82], [0.93, 0.79], [1.01, 0.82], [1.04, 0.9], [1.01, 0.98], [0.93, 1.01]]],
  ル: [[[0.3, 0.84], [0.29, 0.46], [0.21, 0.2], [0.05, 0.04]], [[0.56, 0.9], [0.56, 0.08]], [[0.56, 0.08], [0.78, 0.2], [0.97, 0.45]]],
  ロ: [[[0.14, 0.8], [0.15, 0.05]], [[0.14, 0.8], [0.86, 0.8]], [[0.86, 0.8], [0.85, 0.05]], [[0.15, 0.11], [0.85, 0.11]]],
  ー: [[[0.07, 0.47], [0.93, 0.48]]],
  ド: [[[0.34, 0.93], [0.34, 0]], [[0.34, 0.6], [0.58, 0.5], [0.8, 0.35]], [[0.62, 0.92], [0.7, 0.76]], [[0.81, 0.97], [0.89, 0.81]]],
  A: [[[0, 0], [0.32, 1]], [[0.32, 1], [0.64, 0]], [[0.12, 0.34], [0.52, 0.34]]],
  P: [[[0.06, 0], [0.06, 1]], [[0.06, 1], [0.4, 0.98], [0.58, 0.76], [0.4, 0.52], [0.06, 0.5]]],
  L: [[[0.06, 1], [0.06, 0]], [[0.06, 0], [0.52, 0]]],
  E: [[[0.06, 0], [0.06, 1]], [[0.06, 1], [0.52, 1]], [[0.06, 0.52], [0.46, 0.52]], [[0.06, 0], [0.52, 0]]],
  R: [[[0.06, 0], [0.06, 1]], [[0.06, 1], [0.4, 0.98], [0.58, 0.76], [0.4, 0.52], [0.06, 0.5]], [[0.3, 0.5], [0.6, 0]]],
  O: [[[0.34, 1], [0.08, 0.76], [0.08, 0.24], [0.34, 0], [0.6, 0.24], [0.6, 0.76], [0.34, 1]]],
  D: [[[0.06, 0], [0.06, 1]], [[0.06, 1], [0.42, 0.93], [0.62, 0.5], [0.42, 0.07], [0.06, 0]]],
};

/** A line of lettering as smoothed strokes in body units: along +x, or down −y with the long mark turned upright. */
export function lettering(text: string, vertical = false): Stroke[] {
  const out: Stroke[] = [];
  let pen = 0;
  for (const ch of text) {
    const small = ch === "ッ", latin = ch < "z";
    const k = small ? 0.72 : 1, dx = small ? (vertical ? 0.26 : 0.12) : 0, dy = small && vertical ? 0.24 : 0;
    for (const stroke of GLYPHS[ch] ?? []) {
      const pts = stroke.map(([x, y]) => vertical && ch === "ー" ? new THREE.Vector2(0.52, 1 - x) : new THREE.Vector2(x * k + dx, y * k + dy));
      const line = pts.length > 2 ? new THREE.SplineCurve(pts).getPoints((pts.length - 1) * 4) : pts;
      out.push(line.map((p): [number, number] => vertical ? [p.x, p.y - pen - 1] : [p.x + pen, p.y]));
    }
    pen += latin ? 0.98 : vertical ? (small ? 0.9 : 1.1) : small ? 0.9 : 1.1;
  }
  return out;
}

/** Eight 512 × 724 leaves (four across) in one 2048 × 1448 sheet: 15.1 MiB with mipmaps. */
const LEAF_W = 512, LEAF_H = 724, ACROSS = 4, SHEET_W = 2048, SHEET_H = 1448;
export const SCROLL = 6, PAPERS = 7;
/** [left, top, right, bottom] texture coordinates of a part (fractions from the top left) of a leaf. */
export function leafUV(leaf: number, [x0, y0, x1, y1]: readonly [number, number, number, number] = [0, 0, 1, 1]): [number, number, number, number] {
  const x = (leaf % ACROSS) * LEAF_W, y = Math.floor(leaf / ACROSS) * LEAF_H;
  const u = (v: number) => (x + 2 + v * (LEAF_W - 4)) / SHEET_W, w = (v: number) => 1 - (y + 2 + v * (LEAF_H - 4)) / SHEET_H;
  return [u(x0), w(y0), u(x1), w(y1)];
}
/** One of the sixteen wrapping papers, clear of its neighbours. */
export const paper = (k: number): [number, number, number, number] => {
  const x = (k % 4) / 4, y = Math.floor((k % 16) / 4) / 4;
  return [x + 0.012, y + 0.01, x + 0.238, y + 0.24];
};

type G = CanvasRenderingContext2D;
const MINCHO = '"Hiragino Mincho ProN","Yu Mincho","Noto Serif JP","Noto Serif CJK JP",serif';

function random(seed: number): () => number {
  let state = seed;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) | 0;
    return (state >>> 0) / 4294967296;
  };
}
function ground(g: G, top: string, foot: string): void {
  const fill = g.createLinearGradient(0, 0, 0, LEAF_H);
  fill.addColorStop(0, top);
  fill.addColorStop(1, foot);
  g.fillStyle = fill;
  g.fillRect(0, 0, LEAF_W, LEAF_H);
}
function disc(g: G, x: number, y: number, r: number, fill: string): void {
  g.fillStyle = fill;
  g.beginPath();
  g.arc(x, y, r, 0, Math.PI * 2);
  g.fill();
}
function word(g: G, text: string, x: number, y: number, size: number, ink: string, vertical = false, weight = 0.1): void {
  g.strokeStyle = ink;
  g.lineWidth = size * weight;
  g.lineCap = g.lineJoin = "round";
  for (const stroke of lettering(text, vertical)) {
    g.beginPath();
    stroke.forEach(([a, b], i) => i ? g.lineTo(x + a * size, y - b * size) : g.moveTo(x + a * size, y - b * size));
    g.stroke();
  }
}
/** Set type running down the page; the small marks sit at the upper right of their body. */
function column(g: G, text: string, x: number, y: number, size: number, ink: string): void {
  g.fillStyle = ink;
  g.font = `500 ${size}px ${MINCHO}`;
  g.textAlign = "center";
  g.textBaseline = "middle";
  [...text].forEach((ch, i) => {
    const mark = ch === "、" || ch === "。";
    g.fillText(ch, x + (mark ? size * 0.6 : 0), y + i * size * 1.22 - (mark ? size * 0.6 : 0));
  });
}
function apple(g: G, x: number, y: number, r: number, skin: string, stem: string, leafInk: string): void {
  g.save();
  g.translate(x, y);
  g.scale(r, r);
  g.fillStyle = skin;
  g.beginPath();
  g.moveTo(0, -0.72);
  g.bezierCurveTo(0.34, -1.02, 1.02, -0.86, 1, -0.12);
  g.bezierCurveTo(0.98, 0.52, 0.52, 1.0, 0.2, 0.92);
  g.quadraticCurveTo(0, 0.84, -0.2, 0.92);
  g.bezierCurveTo(-0.52, 1.0, -0.98, 0.52, -1, -0.12);
  g.bezierCurveTo(-1.02, -0.86, -0.34, -1.02, 0, -0.72);
  g.fill();
  g.strokeStyle = stem;
  g.lineWidth = 0.075;
  g.lineCap = "round";
  g.beginPath();
  g.moveTo(0, -0.66);
  g.quadraticCurveTo(0.01, -0.98, 0.13, -1.2);
  g.stroke();
  g.fillStyle = leafInk;
  g.beginPath();
  g.moveTo(0.08, -0.94);
  g.quadraticCurveTo(0.3, -1.36, 0.78, -1.2);
  g.quadraticCurveTo(0.56, -0.84, 0.08, -0.94);
  g.fill();
  g.restore();
}
function ginkgo(g: G, x: number, y: number, size: number, turn: number, ink: string, vein: string): void {
  g.save();
  g.translate(x, y);
  g.rotate(turn);
  g.scale(size, size);
  g.fillStyle = ink;
  g.beginPath();
  g.moveTo(0, 0);
  for (let i = 0; i <= 40; i++) {
    const a = (i / 20 - 1) * 1.12, r = 1 - 0.36 * Math.exp(-((a / 0.09) ** 2)) + 0.03 * Math.sin(a * 13) - 0.08 * a * a;
    g.lineTo(Math.sin(a) * r, -Math.cos(a) * r);
  }
  g.fill();
  g.lineWidth = 0.012;
  g.strokeStyle = vein;
  for (let i = -7; i <= 7; i++) {
    const a = i * 0.145;
    g.beginPath();
    g.moveTo(Math.sin(a) * 0.16, -Math.cos(a) * 0.16);
    g.lineTo(Math.sin(a) * 0.84, -Math.cos(a) * 0.84);
    g.stroke();
  }
  g.lineWidth = 0.05;
  g.lineCap = "round";
  g.strokeStyle = ink;
  g.beginPath();
  g.moveTo(0, -0.05);
  g.quadraticCurveTo(0.02, 0.4, 0.2, 0.72);
  g.stroke();
  g.restore();
}
function blossom(g: G, x: number, y: number, r: number, turn: number): void {
  for (let i = 0; i < 5; i++) {
    g.save();
    g.translate(x, y);
    g.rotate(turn + (i * Math.PI * 2) / 5);
    g.fillStyle = i % 2 ? "#fffaf5" : "#fbe4e2";
    g.beginPath();
    g.ellipse(0, -r * 0.6, r * 0.42, r * 0.56, 0, 0, Math.PI * 2);
    g.fill();
    g.restore();
  }
  for (let i = 0; i < 9; i++) disc(g, x + Math.cos(i * 0.7) * r * 0.24, y + Math.sin(i * 0.7) * r * 0.24, r * 0.05, "#c98a2b");
}
/** Rows of overlapping concentric waves, nearest row last. */
function waves(g: G, y0: number, y1: number, w: number, r: number, inks: readonly string[]): void {
  for (let y = y0, row = 0; y < y1 + r; y += r * 0.5, row++) for (let x = row % 2 ? 0 : r; x < w + r; x += r * 2) {
    inks.forEach((ink, i) => disc(g, x, y + r, r * (1 - i / inks.length), ink));
  }
}

const POSTERS: ReadonlyArray<(g: G) => void> = [
  (g) => {
    ground(g, "#f8ebe2", "#efcdc6");
    g.strokeStyle = "#4b3127";
    g.lineCap = "round";
    for (const [w, x0, y0, cx, cy, x1, y1] of [[17, -20, 650, 190, 560, 270, 330], [10, 262, 350, 290, 230, 400, 190], [8, 170, 540, 330, 520, 412, 404], [6, 235, 440, 160, 340, 120, 230]] as const) {
      g.lineWidth = w;
      g.beginPath();
      g.moveTo(x0, y0);
      g.quadraticCurveTo(cx, cy, x1, y1);
      g.stroke();
    }
    for (const [x, y, r, t] of [[272, 322, 62, 0.2], [396, 196, 48, 0.9], [412, 402, 50, 0.5], [120, 236, 44, 1.3], [200, 392, 40, 0.1], [330, 508, 38, 0.7], [84, 612, 50, 0.4], [318, 232, 28, 0]] as const) blossom(g, x, y, r, t);
    column(g, "春", 92, 100, 104, "#a43a35");
    column(g, "花ひらく、りんごの道。", 446, 480, 17, "#4b3127");
  },
  (g) => {
    ground(g, "#d9ebe2", "#a9d0c6");
    disc(g, 330, 240, 172, "#f6f1da");
    apple(g, 262, 356, 136, "#8db04b", "#4b3a22", "#2f6b4c");
    g.fillStyle = "rgba(255,255,235,.5)";
    g.beginPath();
    g.ellipse(198, 318, 17, 48, 0.42, 0, Math.PI * 2);
    g.fill();
    waves(g, 480, LEAF_H, LEAF_W, 64, ["#e9f1e6", "#17666a", "#e9f1e6", "#2d8583", "#e9f1e6", "#5aa79c"]);
    column(g, "夏", 92, 100, 104, "#17666a");
    column(g, "青い実、風のなか。", 446, 84, 19, "#17545a");
  },
  (g) => {
    ground(g, "#cb4129", "#ac2c1e");
    apple(g, 256, 350, 208, "#f5e8d1", "#f5e8d1", "#d9a441");
    disc(g, 256, 372, 104, "#ecd5ae");
    for (const s of [-1, 1]) {
      g.fillStyle = "#54281a";
      g.beginPath();
      g.ellipse(256 + s * 30, 372, 15, 34, s * 0.24, 0, Math.PI * 2);
      g.fill();
    }
    word(g, "アップルロード", 92, 654, 45, "#f8ecd6");
    word(g, "APPLE ROAD", 180, 692, 16, "#f0cf95");
  },
  (g) => {
    ground(g, "#0e3a40", "#1c625c");
    const r = random(77), inks = ["#e2ad3d", "#d5932b", "#efc766", "#c47a24"];
    for (let i = 0; i < 46; i++) {
      const y = 170 + 560 * Math.sqrt(r()), x = 20 + r() * 480;
      ginkgo(g, x, y, 26 + r() * 40 * (y / LEAF_H), r() * 6.28, inks[i % 4]!, "rgba(90,45,10,.35)");
    }
    ginkgo(g, 286, 400, 150, -0.35, "#f0c558", "rgba(120,65,15,.45)");
    column(g, "秋", 92, 100, 104, "#f3d894");
    column(g, "金いろの、帰り道。", 446, 84, 19, "#f3e3bd");
  },
  (g) => {
    ground(g, "#141d36", "#2a3a5a");
    // The passage itself at night: vault within vault, lit from the far end.
    const inks = ["#22304f", "#3c4566", "#6b5f68", "#a57f5f", "#dca85e", "#f7dc9b"];
    inks.forEach((ink, i) => {
      const w = 206 * 0.72 ** i, foot = 664 - 32 * i, top = 380 + 18 * i;
      g.fillStyle = ink;
      g.beginPath();
      g.moveTo(256 - w, foot);
      g.lineTo(256 - w, top);
      g.ellipse(256, top, w, w * 0.8, 0, Math.PI, Math.PI * 2);
      g.lineTo(256 + w, foot);
      g.fill();
    });
    const r = random(12);
    for (let i = 0; i < 150; i++) disc(g, r() * LEAF_W, r() * LEAF_H, 1 + r() * r() * 5, `rgba(244,246,250,${(0.35 + r() * 0.6).toFixed(2)})`);
    column(g, "冬", 92, 100, 104, "#f4ead2");
    column(g, "あかりの下で、また。", 446, 84, 19, "#f4ead2");
  },
  (g) => {
    ground(g, "#e0a744", "#c98330");
    g.fillStyle = "#54331f";
    g.beginPath();
    g.moveTo(86, LEAF_H);
    g.lineTo(86, 372);
    g.bezierCurveTo(86, 300, 74, 262, 92, 214);
    g.quadraticCurveTo(170, 262, 256, 252);
    g.quadraticCurveTo(342, 262, 420, 214);
    g.bezierCurveTo(438, 262, 426, 300, 426, 372);
    g.lineTo(426, LEAF_H);
    g.fill();
    g.save();
    g.beginPath();
    g.ellipse(256, 660, 122, 190, 0, 0, Math.PI * 2);
    g.clip();
    waves(g, 440, LEAF_H, LEAF_W, 34, ["#f3e2bf", "#b8652b", "#f3e2bf", "#d99a45"]);
    g.restore();
    for (const x of [180, 332]) {
      disc(g, x, 350, 76, "#f3e2bf");
      disc(g, x, 350, 58, "#1c5c5a");
      disc(g, x, 350, 32, "#1b1512");
      disc(g, x + 12, 338, 9, "#fff7e6");
    }
    g.fillStyle = "#cf4a2b";
    g.beginPath();
    g.moveTo(232, 394);
    g.quadraticCurveTo(256, 380, 280, 394);
    g.lineTo(256, 446);
    g.fill();
    column(g, "梟", 256, 116, 92, "#54331f");
  },
  (g) => {
    // The scroll: ink branch, three red apples, the name written down the side.
    ground(g, "#f6efdf", "#ecdfc4");
    g.strokeStyle = "#3b2b22";
    g.lineCap = "round";
    for (const [w, x0, y0, cx, cy, x1, y1] of [[15, 540, 90, 390, 120, 270, 250], [9, 340, 160, 220, 150, 130, 210], [8, 292, 224, 300, 340, 350, 420]] as const) {
      g.lineWidth = w;
      g.beginPath();
      g.moveTo(x0, y0);
      g.quadraticCurveTo(cx, cy, x1, y1);
      g.stroke();
    }
    apple(g, 262, 372, 74, "#b93324", "#3b2b22", "#4d7b45");
    apple(g, 126, 318, 60, "#cf4e30", "#3b2b22", "#6c914c");
    apple(g, 356, 520, 66, "#a82a20", "#3b2b22", "#3f6c43");
    word(g, "アップルロード", 58, 442, 34, "#3b2b22", true, 0.12);
    g.fillStyle = "#b93324";
    g.fillRect(432, 640, 36, 36);
    ginkgo(g, 450, 670, 24, 0, "#f6efdf", "#b93324");
  },
  (g) => {
    // Sixteen papers: eight classic patterns, each in two colourings.
    const inks = [["#174f52", "#f1e4c8"], ["#b8392a", "#f5e6cb"], ["#f3e9d4", "#b8392a"], ["#d19a3a", "#5a3420"], ["#24375c", "#e9dcc0"], ["#f0e2c6", "#1d6562"], ["#7c2c37", "#e9c98d"], ["#e9d7ae", "#7d5327"]] as const;
    const w = LEAF_W / 4, h = LEAF_H / 4;
    for (let k = 0; k < 16; k++) {
      const [base, ink] = inks[(k * 3 + Math.floor(k / 8)) % 8]!;
      g.save();
      g.beginPath();
      g.rect((k % 4) * w, Math.floor(k / 4) * h, w, h);
      g.clip();
      g.translate((k % 4) * w, Math.floor(k / 4) * h);
      g.fillStyle = base;
      g.fillRect(0, 0, w, h);
      g.fillStyle = g.strokeStyle = ink;
      g.lineWidth = 2;
      const kind = k % 8;
      if (kind === 0) waves(g, -16, h, w, 16, [ink, base, ink, base]);
      else if (kind === 1) for (let x = 6; x < w; x += 16) g.fillRect(x, 0, x % 32 < 16 ? 8 : 3, h);
      else if (kind === 2) for (let y = 0; y < 12; y++) for (let x = y % 2; x < 9; x += 2) g.fillRect(x * 16, y * 16, 16, 16);
      else if (kind === 3) for (let y = 0; y < h + 16; y += 16) for (let x = 0; x < w + 16; x += 16) {
        g.beginPath();
        g.arc(x, y, 15, 0, Math.PI * 2);
        g.stroke();
      }
      else if (kind === 4) for (let y = 8; y < h; y += 16) for (let x = y % 32 < 16 ? 8 : 16; x < w; x += 16) disc(g, x, y, 3.4, ink);
      else if (kind === 5) for (let x = 0; x < w; x += 21.4) for (let y = -40; y < h; y += 40) {
        const drop = Math.round(x / 21.4) % 2 ? 20 : 0;
        g.beginPath();
        g.moveTo(x, y + drop);
        g.lineTo(x + 10.7, y + drop + 12);
        g.lineTo(x + 21.4, y + drop);
        g.lineTo(x + 21.4, y + drop + 20);
        g.lineTo(x + 10.7, y + drop + 32);
        g.lineTo(x, y + drop + 20);
        g.fill();
      }
      else if (kind === 6) for (let i = 0; i < 13; i++) ginkgo(g, (i * 47) % 128, (i * 71) % 181, 15, i * 1.9, ink, base);
      else for (let x = -h; x < w; x += 18) {
        g.lineWidth = 5;
        g.beginPath();
        g.moveTo(x, h);
        g.lineTo(x + h, 0);
        g.stroke();
      }
      g.restore();
    }
  },
];

/** Paint the sheet. The caller disposes the texture. */
export function vaultSheet(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = SHEET_W;
  canvas.height = SHEET_H;
  const g = canvas.getContext("2d")!;
  POSTERS.forEach((draw, i) => {
    g.save();
    g.translate((i % ACROSS) * LEAF_W, Math.floor(i / ACROSS) * LEAF_H);
    g.beginPath();
    g.rect(0, 0, LEAF_W, LEAF_H);
    g.clip();
    draw(g);
    g.restore();
  });
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  return map;
}
