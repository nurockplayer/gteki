// Sunshine City ALPA B1: two retail islands of boutique window displays, 2026-12-22 JST.
// Illustrative dressing for the Ikebukuro next preview. The shops are invented: no names, logos, lettering,
// arrows or doors, nothing to walk into, and no colliders, routing or POIs.
//
// Plan axes are those of sunshinePoint(u, v). The hall runs along u = -17; both fronts face it.
import type { SceneContext } from "@gteki/scene-api";
import type * as Three from "three";
import { sunshinePoint } from "./sunshine-observatory-arcade.ts";

type Kit = SceneContext["THREE"];
type V = readonly [a: number, y: number, b: number];
type Four = readonly [number, number, number, number];
type Rect = readonly [x: number, y: number, width: number, height: number];

export const ALPA_WINDOWS = {
  floor: 27.1,
  top: 30.25,
  // Finish before the existing counters at v=78.7..85.5. Set the right
  // island farther back from the diagonal arrival from the escalator.
  v: [54, 75],
  left: [-26, -21.6],
  right: [-10.5, -6.1],
} as const;

const LEN = 21, DEEP = 4.4, TALL = 3.15;
/** Window opening heights, face of the joinery, glass line, depth of the front niches. */
const Y0 = 0.5, Y1 = 2.5, FACE = 0.06, GLASS = 0.085, NICHE = 1.75;
/** Five 3.6 m windows, 0.4 m piers and 0.7 m corners make 21 m. */
const WINDOWS = [0, 1, 2, 3, 4].map((i) => [0.7 + i * 4, 4.3 + i * 4] as const);

const BRASS = 0xd9b678, BRONZE = 0x4a3a30, WARM = 0xffe9bf, SHADOW = 0x2b1c12;

// ---------------------------------------------------------------- atlas

// Cells in 1024 units, origin top-left.
const U = 1024;
const art = (i: number): Rect => [2 + (i % 3) * 338, 2 + Math.floor(i / 3) * 184, 330, 176];
const silk = (i: number): Rect => [2 + i * 170, 370, 162, 164];
const paper = (i: number): Rect => [2 + i * 128, 798, 120, 120];
const CELL = {
  white: [1006, 1006, 12, 12],
  walnut: [2, 542, 248, 248],
  oak: [258, 542, 248, 248],
  stone: [514, 542, 248, 248],
  linen: [770, 542, 248, 248],
  glow: [646, 798, 120, 120],
  glass: [778, 798, 120, 120],
  knit: [910, 798, 108, 120],
  ceiling: [2, 926, 496, 72],
  fascia: [506, 926, 484, 68],
} as const satisfies Record<string, Rect>;

function paintAtlas(ctx: CanvasRenderingContext2D, random: () => number): void {
  const rect = (x: number, y: number, w: number, h: number, fill: string | CanvasGradient) => {
    ctx.fillStyle = fill;
    ctx.fillRect(x, y, w, h);
  };
  const fade = (x0: number, y0: number, x1: number, y1: number, from: string, to: string) => {
    const g = ctx.createLinearGradient(x0, y0, x1, y1);
    g.addColorStop(0, from);
    g.addColorStop(1, to);
    return g;
  };
  const disc = (x: number, y: number, r: number, fill: string) => {
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  };
  const halo = (x: number, y: number, r: number, from: string, to: string) => {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, from);
    g.addColorStop(1, to);
    rect(x - r, y - r, r * 2, r * 2, g);
  };
  const line = (points: readonly (readonly [number, number])[], stroke: string, width: number) => {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = width;
    ctx.beginPath();
    points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.stroke();
  };
  const within = ([x, y, w, h]: Rect, draw: (x: number, y: number, w: number, h: number) => void) => {
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.clip();
    draw(x, y, w, h);
    ctx.restore();
  };
  const pick = (list: readonly string[]) => list[Math.floor(random() * list.length)]!;
  /** Overlapping wave scales, the seigaiha pattern. */
  const scales = (x: number, y: number, w: number, h: number, r: number, tones: readonly string[]) => {
    for (let j = 0; j * r * 0.5 < h + r * 2; j++) for (let i = -1; i * r * 2 < w + r * 2; i++) {
      const cx = x + i * r * 2 + (j % 2 ? r : 0), cy = y + j * r * 0.5;
      tones.forEach((tone, k) => disc(cx, cy, r * (1 - k / tones.length), tone));
    }
  };
  /** Six-point hemp-leaf lattice, the asanoha pattern. */
  const hemp = (x: number, y: number, w: number, h: number, r: number, stroke: string, width: number) => {
    const dy = r * Math.sqrt(3) / 2;
    for (let j = -1; j * dy < h + dy; j++) for (let i = -1; i * r < w + r; i++) {
      const cx = x + i * r + (j % 2 ? r / 2 : 0), cy = y + j * dy;
      for (let k = 0; k < 6; k++) {
        const t = k * Math.PI / 3, m = t + Math.PI / 6, q = r / Math.sqrt(3);
        line([[cx, cy], [cx + Math.cos(m) * q, cy + Math.sin(m) * q], [cx + Math.cos(t) * r, cy + Math.sin(t) * r]], stroke, width);
      }
    }
  };

  // Opaque warm ground, so mip bleed between cells stays a joinery colour.
  rect(0, 0, U, U, "#d8c8b0");
  rect(1000, 1000, 24, 24, "#ffffff");

  // ---- Back panels: six original studies, no lettering.
  within(art(0), (x, y, w, h) => {
    rect(x, y, w, h, fade(0, y, 0, y + h, "#f6e3c8", "#e2b795"));
    halo(x + w * 0.7, y + 52, 70, "#fff8e4d0", "#fff8e400");
    disc(x + w * 0.7, y + 52, 25, "#fff6e0");
    ["#b9c0c4", "#8ea3b3", "#64829b", "#3f607f", "#24425f"].forEach((tone, j) => {
      ctx.fillStyle = tone;
      ctx.beginPath();
      ctx.moveTo(x, y + h);
      for (let u = 0; u <= w; u += 5) {
        const ridge = Math.sin(u / (46 - j * 4) + j * 2.1) * 13 + Math.sin(u / 19 + j * 4) * 5 + Math.sin(u / 7 + j) * 1.4;
        ctx.lineTo(x + u, y + 76 + j * 21 + ridge);
      }
      ctx.lineTo(x + w, y + h);
      ctx.fill();
      rect(x, y + 98 + j * 21, w, 24, fade(0, y + 98 + j * 21, 0, y + 122 + j * 21, "#fbeedb00", "#fbeedb38"));
    });
  });
  // The rear stock is painted in the three existing atlas cells. The rails and
  // edge-lit shelves in front of them stand proud at the same heights in 3D.
  const stock = (cell: Rect, kind: "apparel" | "leather" | "beauty") => within(cell, (x, y, w, h) => {
    ctx.translate(x, y);
    const fashion = kind === "apparel", bags = kind === "leather";
    const shades = fashion ? ["#ebe3d0", "#f7f1e5", "#af997c", "#b67756", "#38435a", "#33333a", "#544c53", "#c5cdd2"]
      : bags ? ["#2b3935", "#975638", "#b7947b", "#7c3832", "#e0c098", "#423a3f"]
      : ["#d8a665", "#dca99e", "#a4bab9", "#815051", "#ccbcad", "#ffe6cf"];
    rect(0, 0, w, h, fade(0, 0, 0, h, "#baa58e", fashion ? "#5a443a" : "#8c6546"));
    for (let i = 0; i < 3; i++) {
      const left = i * 110;
      rect(left + 2, 0, 106, h, fade(0, 0, 0, h, "#fff7e1", "#a3886c"));
      halo(left + 55, 13, 68, "#fffef7", "#fff8e100");
      if (fashion) {
        // Hanging shoulders, staggered lengths and a rolled cuff. Keep the fabric
        // colours grouped by rack so the rails remain readable from the aisle.
        rect(left + 2, 44, 106, 3, "#403029");
        for (let k = 0; k < 9; k++) {
          const a = left + 10 + k * 10.4, base = 53 + (k % 3);
          const hem = 121 + 10 * i + 5 * Math.sin(k * 7.2) + random() * 5;
          const cloth = shades[(2 * i + Math.floor(k / 3)) % shades.length]!;
          line([[a + 3, 46], [a + 1, 43], [a - 1, 44], [a, base], [a + 9, base + 5]], "#806646", 1.3);
          ctx.fillStyle = fade(a - 5, 0, a + 12, 0, cloth, "#2f2527");
          ctx.beginPath();
          ctx.moveTo(a - 2, base);
          ctx.lineTo(a + 3, base - 1);
          ctx.lineTo(a + 10, base + 5);
          ctx.lineTo(a + 14, hem + 1);
          ctx.lineTo(a - 4, hem);
          ctx.fill();
          line([[a - 1, base + 3], [a - 3, hem - 18], [a + 3, hem - 17], [a + 5, base + 13]], "#fff5da45", 1.6);
        }
        for (let j = 0; j < 3; j++) for (let k = 0; k < 4; k++) {
          const a = left + 9 + j * 32, top = 30 - k * 5;
          rect(a, top, 27, 5, fade(0, top, 0, top + 5, shades[(i + j + k) % 8]!, "#594136"));
        }
      } else for (let row = 0; row < 3; row++) {
        const foot = 47 + row * 55;
        rect(left + 2, foot - 44, 106, 44, fade(0, foot - 44, 0, foot, "#fff4d6", "#b59573"));
        const count = bags ? 3 : 7;
        for (let k = 0; k < count; k++) {
          const a = left + 5 + (k + 0.5) * 100 / count, width = bags ? 12 : 5;
          const top = foot - (bags ? 16 : 22) - random() * 9, color = shades[(i + row + (bags ? k : Math.floor(k / 3))) % shades.length]!;
          rect(a - width, foot - 2, width * 2 + 3, 3, "#3b241ea0");
          if (bags) {
            ctx.strokeStyle = "#4d342d";
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.arc(a, top + 1, 7, Math.PI, 2 * Math.PI);
            ctx.stroke();
            rect(a - width, top, width * 2, foot - top, fade(a - width, 0, a + width, 0, color, "#503a34"));
            rect(a - width, top, width * 2, 7, color);
            rect(a - 2, top + 6, 4, 2, "#ffe4a3");
          } else {
            rect(a - 3, top - 6, 6, 7, "#443a34");
            rect(a - width, top, width * 2, foot - top, fade(a - width, 0, a + width, 0, color, "#906651"));
            rect(a - 4, top + 5, 8, 9, "#f8f0dc");
            rect(a - 3, top + 8, 6, 1, "#876657");
          }
        }
      }
      for (const shelf of fashion ? [35, 157] : [47, 102, 157]) {
        rect(left + 1, shelf, 108, 4, "#62442f");
        rect(left + 3, shelf + 3, 104, 1.5, "#ffedbf");
      }
      rect(left + 2, 163, 106, 13, "#805e4a");
      rect(left + 54, 163, 1, 13, "#493524");
    }
  });
  stock(art(1), "apparel");
  stock(art(3), "leather");
  stock(art(5), "beauty");
  within(art(2), (x, y, w, h) => {
    rect(x, y, w, h, "#f2ddd0");
    scales(x, y + 20, w, h, 33, ["#c98873", "#f2d9c9", "#d9a18c", "#fbeee2", "#b9705c", "#f6e2d4"]);
    rect(x, y, w, h, fade(0, y, 0, y + h, "#fff4e450", "#7a3f3020"));
  });
  within(art(4), (x, y, w, h) => {
    rect(x, y, w, h, fade(0, y, 0, y + h, "#2d4038", "#1f2f2b"));
    for (let j = 0; j < 30; j++) {
      const r = 15 + random() * 15;
      ctx.save();
      ctx.translate(x + (j * 97) % w, y + (j * 61) % h);
      ctx.rotate(random() * Math.PI * 2);
      ctx.fillStyle = pick(["#e2b64f", "#f0cd76", "#c99537", "#f6dd9b"]);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, r, -0.95, -0.08);
      ctx.lineTo(r * 0.62, 0);
      ctx.arc(0, 0, r, 0.08, 0.95);
      ctx.fill();
      line([[0, 0], [-r * 0.8, r * 0.12]], "#e8c878", 1.3);
      for (let k = -3; k <= 3; k++) line([[0, 0], [Math.cos(k * 0.26) * r * 0.9, Math.sin(k * 0.26) * r * 0.9]], "#a8792850", 0.6);
      ctx.restore();
    }
  });
  // ---- Printed silks.
  within(silk(0), (x, y, w, h) => {
    rect(x, y, w, h, "#28456e");
    scales(x, y, w, h, 13, ["#f2ead8", "#28456e", "#f2ead8", "#3f6596"]);
    ctx.strokeStyle = "#e7d3a4";
    ctx.lineWidth = 9;
    ctx.strokeRect(x, y, w, h);
  });
  within(silk(1), (x, y, w, h) => {
    rect(x, y, w, h, "#f6e6da");
    for (let j = 0; j < 30; j++) {
      const cx = x + (j * 47) % w, cy = y + (j * 73) % h, r = 5 + random() * 5, tone = pick(["#d9705f", "#e79a80", "#c5525a", "#e9b55e"]);
      for (let k = 0; k < 5; k++) disc(cx + Math.cos(k * 1.257) * r, cy + Math.sin(k * 1.257) * r, r * 0.72, tone);
      disc(cx, cy, r * 0.45, "#fff3d0");
      disc(cx + r * 2.2, cy + r * 1.4, r * 0.5, "#8fa184");
    }
  });
  within(silk(2), (x, y, w, h) => {
    rect(x, y, w, h, "#efe3cd");
    for (let k = 0; k < 6; k++) {
      rect(x + k * 28, y, 13, h, ["#b98253", "#2d3f58"][k % 2]!);
      rect(x + k * 28 + 18, y, 2, h, "#c9a55f");
    }
    for (const j of [10, h - 22]) rect(x, y + j, w, 12, "#2d3f58d0");
  });
  within(silk(3), (x, y, w, h) => {
    rect(x, y, w, h, "#7d3f4c");
    hemp(x, y, w, h, 27, "#f0d3bf", 1.2);
  });
  within(silk(4), (x, y, w, h) => {
    rect(x, y, w, h, "#eef0e6");
    for (let k = 0; k < 6; k++) {
      rect(x + k * 28, y, 14, h, "#7ea59a80");
      rect(x, y + k * 28, w, 14, "#d9b77a70");
    }
  });
  within(silk(5), (x, y, w, h) => {
    rect(x, y, w, h, "#e7c063");
    ["#2f6f73", "#f6ead0", "#d8764c", "#f6ead0", "#2f6f73", "#e7c063"].forEach((tone, j) => {
      disc(x + w * 0.1, y + h, 128 - j * 20, tone);
      disc(x + w, y + 8, 74 - j * 12, tone);
    });
  });

  // ---- Joinery, stone and cloth. Cloth and stone stay near white and take their colour from the mesh.
  const timber = (cell: Rect, ground: string, dark: string, pale: string) => within(cell, (x, y, w, h) => {
    rect(x, y, w, h, ground);
    for (let j = 0; j < 150; j++) {
      const gx = x + random() * w, sway = 2 + random() * 4, phase = random() * 6;
      line([0, 0.25, 0.5, 0.75, 1].map((t) => [gx + Math.sin(t * 4 + phase) * sway, y + t * h] as const),
        j % 3 ? dark : pale, 0.4 + random() * 1.3);
    }
    rect(x + w / 2 - 0.5, y, 1, h, "#2a1a1060");
  });
  timber(CELL.walnut, "#8a6246", "#5d3d2948", "#b5876248");
  timber(CELL.oak, "#d3b083", "#a9804f3c", "#f0d6aa4c");
  within(CELL.stone, (x, y, w, h) => {
    rect(x, y, w, h, "#f3ede2");
    for (let j = 0; j < 520; j++) disc(x + random() * w, y + random() * h, 0.4 + random() * 1.7, pick(["#d5c7b260", "#b9a99570", "#ffffff90", "#c9a98a58"]));
    for (let j = 0; j < 9; j++) {
      const sy = y + random() * h;
      line([[x, sy], [x + w * 0.3, sy + 8 * random()], [x + w * 0.7, sy - 8 * random()], [x + w, sy + 5]], "#c9b9a058", 0.8);
    }
  });
  within(CELL.linen, (x, y, w, h) => {
    rect(x, y, w, h, "#f4f0e8");
    for (let j = 0; j < h; j += 2) rect(x, y + j, w, 0.9, random() < 0.5 ? "#d8d0c270" : "#ffffff80");
    for (let j = 0; j < w; j += 2) rect(x + j, y, 0.8, h, random() < 0.5 ? "#cfc6b660" : "#ffffff60");
  });
  within(CELL.knit, (x, y, w, h) => {
    rect(x, y, w, h, "#f2ede4");
    for (let i = 0; i < w; i += 9) for (let j = -6; j < h; j += 6) line([[x + i, y + j], [x + i + 4.5, y + j + 5], [x + i + 9, y + j]], "#b9ae9e90", 1.5);
  });

  // ---- Gift papers.
  within(paper(0), (x, y, w, h) => {
    rect(x, y, w, h, "#cfa676");
    for (let i = 0; i < 9; i++) for (let j = 0; j < 9; j++) disc(x + 7 + i * 13.5 + (j % 2) * 6.7, y + 7 + j * 13.5, 2.3, "#fff6e6");
  });
  within(paper(1), (x, y, w, h) => {
    rect(x, y, w, h, "#263b5c");
    hemp(x, y, w, h, 24, "#d9bd80", 1);
  });
  within(paper(2), (x, y, w, h) => scales(x, y, w, h, 12, ["#d78f86", "#f7e1d8", "#e5aaa0", "#f7e1d8"]));
  within(paper(3), (x, y, w, h) => {
    rect(x, y, w, h, "#8ea58a");
    for (let k = 0; k < 10; k++) rect(x + k * 12, y, k % 2 ? 2 : 5, h, "#f1eedd");
  });
  within(paper(4), (x, y, w, h) => {
    rect(x, y, w, h, "#f5ecdb");
    for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) if ((i + j) % 2) rect(x + i * 15, y + j * 15, 15, 15, "#b8463e");
  });

  // Niche ceiling: pale plaster, a slim light slot and a row of downlights.
  within(CELL.ceiling, (x, y, w, h) => {
    rect(x, y, w, h, fade(0, y, 0, y + h, "#f7ead2", "#e3d3b8"));
    rect(x + 14, y + 9, w - 28, 8, "#fffdf2");
    for (let k = 0; k < 6; k++) {
      const cx = x + w * (k + 0.5) / 6;
      // The cell is squashed front to back, so squash the lamps to come out round overhead.
      ctx.save();
      ctx.translate(cx, y + 48);
      ctx.scale(1, 0.31);
      halo(0, 0, 38, "#fff9e2e8", "#fff9e200");
      disc(0, 0, 9.5, "#b59b74");
      disc(0, 0, 7.5, "#fffef6");
      ctx.restore();
    }
  });

  // Recessed spots washing down over a continuous fascia. The dark slot at
  // the foot lines up with the track just inside the display glass.
  within(CELL.fascia, (x, y, w, h) => {
    rect(x, y, w, h, fade(0, y, 0, y + h, "#b8b4b0", "#706d6b"));
    for (let i = 0; i < 4; i++) {
      const cx = x + (i + 0.5) * w / 4;
      halo(cx, y + 9, 60, "#fffbea", "#fff4df00");
      disc(cx, y + 3, 5, "#3a3934");
      disc(cx, y + 4, 3, "#fffeed");
    }
    rect(x, y + h - 6, w, 6, "#342e2b");
  });

  // Transparent cells: a soft round falloff, used for light and contact shadow alike, and the shop glass.
  ctx.clearRect(642, 794, 260, 128);
  halo(CELL.glow[0] + 60, CELL.glow[1] + 60, 60, "#ffffffff", "#ffffff00");
  within(CELL.glass, (x, y, w, h) => {
    // Reflect the light wells and mall sill softly. Keep the shop contents
    // visible at shallow angles rather than painting broad white streaks.
    rect(x, y, w, h, fade(0, y, 0, y + h, "#abd1e01a", "#82afbb05"));
    rect(x, y, w, 24, fade(0, y, 0, y + 24, "#fff5df35", "#fff5df00"));
    for (let i = 0; i < 3; i++) {
      const a = x + i * 40;
      rect(a + 2, y + 9, 28, 1.5, "#fffff459");
      rect(a + 2, y + 11, 28, 5, fade(0, y + 11, 0, y + 16, "#fffff42a", "#fffff400"));
      rect(a, y + 16, 3, h - 16, "#d8f3f918");
    }
    rect(x, y + h - 14, w, 14, fade(0, y + h - 14, 0, y + h, "#f0dbc100", "#f0dbc128"));
  });
}

/** The painted atlas, or a plain texture where there is no 2D canvas (tests, headless). */
function windowAtlas(T: Kit, low: boolean): { texture: Three.Texture; painted: boolean } {
  const size = low ? 1024 : 2048;
  const canvas = typeof document === "undefined" ? null : document.createElement("canvas");
  if (canvas) canvas.width = canvas.height = size;
  const ctx = canvas && typeof canvas.getContext === "function" ? canvas.getContext("2d") : null;
  if (!canvas || !ctx) {
    const texture = new T.DataTexture(new Uint8Array([240, 232, 218, 255]), 1, 1);
    texture.colorSpace = T.SRGBColorSpace;
    texture.needsUpdate = true;
    return { texture, painted: false };
  }
  let seed = 5576;
  ctx.setTransform(size / U, 0, 0, size / U, 0, 0);
  paintAtlas(ctx, () => (seed = seed * 16807 % 2147483647) / 2147483647);
  const texture = new T.CanvasTexture(canvas);
  texture.colorSpace = T.SRGBColorSpace;
  texture.anisotropy = low ? 4 : 8;
  return { texture, painted: true };
}

// ---------------------------------------------------------------- geometry

/**
 * One elevation of an island: a runs along it, y up from the B1 floor, b goes into the island from its outer
 * limit, so the viewer always stands at negative b. `mirrored` marks faces whose axes are left-handed.
 */
interface Face { at(a: number, y: number, b: number): readonly [number, number, number]; mirrored: boolean }
interface Look {
  cell?: Rect;
  /** Turn the cell a quarter, for grain that runs along the face. */
  turn?: boolean;
  /** Own light: skip the baked shading. */
  lit?: boolean;
  gloss?: number;
  /** Contact darkening from this height up, over this distance. */
  ao?: readonly [base: number, height: number];
  dim?: number;
}
interface QuadLook extends Look { shade?: Four; alpha?: Four }
interface LoftLook extends Look {
  seg?: number;
  /** 1 is an ellipse; smaller is squarer. */
  square?: number;
  /** Fold depth at the bottom and the top, as a share of the radius. */
  fold?: readonly [number, number];
}
type Row = readonly [y: number, ra: number, rb: number, shift?: number];

const clamp = (t: number) => Math.min(Math.max(t, 0), 1);
const cross = (p: V, q: V): V => [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]];
const minus = (p: V, q: V): V => [p[0] - q[0], p[1] - q[1], p[2] - q[2]];
const dot = (p: V, q: V) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
const unit = (p: V): V => {
  const l = Math.hypot(p[0], p[1], p[2]) || 1;
  return [p[0] / l, p[1] / l, p[2] / l];
};
const KEY = unit([-0.35, 0.72, -0.6]), FILL = unit([0.7, 0.2, -0.68]), HALF = unit([-0.35, 0.72, -1.6]);
/** Soft baked light from above the shopfront, in linear terms. */
const light = (n: V) => 0.32 + 0.5 * Math.max(0, dot(n, KEY)) + 0.2 * Math.max(0, dot(n, FILL)) + 0.05 * (1 + n[1]);

function batch(T: Kit, translucent: boolean) {
  const position: number[] = [], color: number[] = [], uv: number[] = [], index: number[] = [];
  const tint = new T.Color();
  function put(f: Face, p: V, n: V, tone: number, look: Look, u: number, v: number, shade = 1, alpha = 1): number {
    const at = f.at(p[0], p[1], p[2]);
    position.push(at[0], at[1], at[2]);
    const [x, y, w, h] = look.cell ?? CELL.white, s = look.turn ? v : u, t = look.turn ? u : v;
    uv.push((x + 0.75 + clamp(s) * (w - 1.5)) / U, 1 - (y + h - 0.75 - clamp(t) * (h - 1.5)) / U);
    let k = shade * (look.dim ?? 1), shine = 0;
    if (!look.lit) {
      k *= light(n);
      if (look.gloss) shine = look.gloss * Math.max(0, dot(n, HALF)) ** 22;
    }
    if (look.ao) k *= 0.5 + 0.5 * clamp((p[1] - look.ao[0]) / look.ao[1]);
    tint.set(tone);
    color.push(tint.r * k + shine, tint.g * k + shine * 0.95, tint.b * k + shine * 0.86);
    if (translucent) color.push(alpha);
    return position.length / 3 - 1;
  }
  /** Adds a triangle that is counter-clockwise in face axes; collapsed ones (poles, caps) are dropped. */
  function tri(f: Face, i: number, j: number, k: number): void {
    const p = (n: number): V => [position[n * 3]!, position[n * 3 + 1]!, position[n * 3 + 2]!];
    const area = cross(minus(p(j), p(i)), minus(p(k), p(i)));
    if (Math.hypot(area[0], area[1], area[2]) < 1e-9) return;
    if (f.mirrored) index.push(i, k, j);
    else index.push(i, j, k);
  }
  /** Corners run bottom-left, bottom-right, top-right, top-left of the cell. The front side follows `n`. */
  function quad(f: Face, a: V, b: V, c: V, d: V, n: V, tone: number, look: QuadLook = {}): void {
    const [i, j, k, l] = [a, b, c, d].map((p, q) => put(f, p, n, tone, look, q === 1 || q === 2 ? 1 : 0, q > 1 ? 1 : 0,
      look.shade?.[q] ?? 1, look.alpha?.[q] ?? 1)) as [number, number, number, number];
    if (dot(cross(minus(b, a), minus(d, a)), n) >= 0) {
      tri(f, i, j, k);
      tri(f, i, k, l);
    } else {
      tri(f, i, k, j);
      tri(f, i, l, k);
    }
  }
  /** Upright rectangle facing the viewer. */
  const flat = (f: Face, a0: number, a1: number, y0: number, y1: number, b: number, tone: number, look?: QuadLook) =>
    quad(f, [a0, y0, b], [a1, y0, b], [a1, y1, b], [a0, y1, b], [0, 0, -1], tone, look);
  /** Level rectangle, facing up or down. */
  const level = (f: Face, a0: number, a1: number, y: number, b0: number, b1: number, up: 1 | -1, tone: number, look?: QuadLook) =>
    quad(f, [a0, y, b0], [a1, y, b0], [a1, y, b1], [a0, y, b1], [0, up, 0], tone, look);
  /** Box; `omit` lists faces to leave out, lower case for the low side. The far side (B) is never seen. */
  function box(f: Face, a0: number, a1: number, y0: number, y1: number, b0: number, b1: number, tone: number, look: Look = {}, omit = ""): void {
    if (!omit.includes("b")) flat(f, a0, a1, y0, y1, b0, tone, look);
    if (!omit.includes("a")) quad(f, [a0, y0, b1], [a0, y0, b0], [a0, y1, b0], [a0, y1, b1], [-1, 0, 0], tone, look);
    if (!omit.includes("A")) quad(f, [a1, y0, b0], [a1, y0, b1], [a1, y1, b1], [a1, y1, b0], [1, 0, 0], tone, look);
    if (!omit.includes("Y")) level(f, a0, a1, y1, b0, b1, 1, tone, look);
    if (!omit.includes("y")) level(f, a0, a1, y0, b0, b1, -1, tone, look);
  }
  /** Stacked elliptical or squared sections, listed upward on the outside and back down on the inside. */
  function loft(f: Face, a: number, y: number, b: number, rows: readonly Row[], tone: number | readonly number[], look: LoftLook = {}): void {
    const seg = look.seg ?? 12, bend = look.square ?? 1, first = rows[0]!, last = rows[rows.length - 1]!;
    const power = (t: number, e: number) => Math.sign(t) * Math.abs(t) ** e;
    const slope = rows.slice(1).map((row, k): readonly [out: number, up: number] => {
      const from = rows[k]!, dr = (row[1] + row[2] - from[1] - from[2]) / 2, dy = row[0] - from[0], l = Math.hypot(dr, dy) || 1;
      return [dy / l, -dr / l];
    });
    slope.forEach((own, k) => {
      // Round over gentle changes of slope and keep hard edges crisp.
      const soft = (next: readonly [number, number] | undefined) => {
        if (!next || next[0] * own[0] + next[1] * own[1] < 0.6) return own;
        const l = Math.hypot(own[0] + next[0], own[1] + next[1]);
        return [(own[0] + next[0]) / l, (own[1] + next[1]) / l] as const;
      };
      const start = position.length / 3, hue = typeof tone === "number" ? tone : tone[Math.min(k, tone.length - 1)]!;
      for (const e of [0, 1] as const) {
        const [ry, ra, rb, shift = 0] = rows[k + e]!, lean = soft(slope[e ? k + 1 : k - 1]);
        const rise = clamp((ry - first[0]) / ((last[0] - first[0]) || 1));
        const depth = look.fold ? look.fold[0] + (look.fold[1] - look.fold[0]) * rise : 0;
        for (let i = 0; i <= seg; i++) {
          const t = i / seg * Math.PI * 2, c = Math.cos(t), s = Math.sin(t);
          const wave = depth ? Math.cos(Math.floor(seg / 4) * t) : 0, swell = 1 + depth * (wave - 1);
          const round = unit([power(c, 2 - bend) / Math.max(ra, 0.001), 0, power(s, 2 - bend) / Math.max(rb, 0.001)]);
          put(f, [a + shift + ra * power(c, bend) * swell, y + ry, b + rb * power(s, bend) * swell],
            unit([round[0] * lean[0], lean[1], round[2] * lean[0]]), hue, look, i / seg, rise, 1 + depth * 2.4 * (wave - 1));
        }
      }
      for (let i = 0; i < seg; i++) {
        const p = start + i, q = p + seg + 1;
        tri(f, p, q, q + 1);
        tri(f, p, q + 1, p + 1);
      }
    });
  }
  /** Parametric sheet. It faces dv x du, so u along a with v up faces the viewer. */
  function sheet(f: Face, nu: number, nv: number, p: (u: number, v: number) => V, tone: number | ((u: number, v: number) => number), look: Look = {}, bothSides = false): void {
    const point = (i: number, j: number) => p(clamp(i / nu), clamp(j / nv));
    const start = position.length / 3, across = nu + 1, count = across * (nv + 1);
    for (const side of bothSides ? [1, -1] as const : [1] as const) {
      for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
        const n = unit(cross(minus(point(i, j + 1), point(i, j - 1)), minus(point(i + 1, j), point(i - 1, j))));
        put(f, point(i, j), [n[0] * side, n[1] * side, n[2] * side], typeof tone === "number" ? tone : tone(i / nu, j / nv), look, i / nu, j / nv);
      }
      const base = start + (side > 0 ? 0 : count);
      for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
        const q = base + j * across + i, r = q + across;
        if (side > 0) {
          tri(f, q, r, r + 1);
          tri(f, q, r + 1, q + 1);
        } else {
          tri(f, q, r + 1, r);
          tri(f, q, q + 1, r + 1);
        }
      }
    }
  }
  function geometry(): Three.BufferGeometry {
    const g = new T.BufferGeometry();
    g.setAttribute("position", new T.Float32BufferAttribute(position, 3));
    g.setAttribute("color", new T.Float32BufferAttribute(color, translucent ? 4 : 3));
    g.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
    g.setIndex(index);
    g.computeBoundingSphere();
    return g;
  }
  return { quad, flat, level, box, loft, sheet, geometry };
}

/** Thrown shapes as [height, radius] pairs, shares of the full height and the widest radius. */
const JAR = [[0, 0.5], [0.05, 0.6], [0.26, 0.88], [0.46, 1], [0.66, 0.84], [0.84, 0.42], [0.92, 0.36], [1, 0.44], [0.97, 0.36], [0.86, 0.28]] as const;
const MOON = [[0, 0.42], [0.06, 0.6], [0.24, 0.9], [0.46, 1], [0.7, 0.86], [0.88, 0.46], [1, 0.42], [0.96, 0.34], [0.84, 0.3]] as const;
const BOWL = [[0, 0.4], [0.12, 0.38], [0.16, 0.5], [0.5, 0.86], [1, 1], [0.97, 0.94], [0.5, 0.76], [0.28, 0]] as const;

type Display = (f: Face, c: number) => void;

function dresser(T: Kit, low: boolean) {
  const solid = batch(T, false), clear = batch(T, true);
  const { quad, flat, level, box, loft, sheet } = solid;
  const SEG = low ? 8 : 14, PLEATS = low ? 16 : 28;
  const panes: (() => void)[] = [];

  // ---- Light and shade
  const pool = (f: Face, a: number, y: number, b: number, ra: number, rb: number, tone: number, alpha: number) =>
    clear.level(f, a - ra, a + ra, y + 0.003, b - rb, b + rb, 1, tone, { cell: CELL.glow, lit: true, alpha: [alpha, alpha, alpha, alpha] });
  const contact = (f: Face, a: number, y: number, b: number, ra: number, rb: number) => pool(f, a, y, b, ra * 1.45, rb * 1.45, SHADOW, 0.62);
  const bloom = (f: Face, a: number, y: number, b: number, ra: number, ry: number, alpha: number) =>
    clear.flat(f, a - ra, a + ra, y - ry, y + ry, b, WARM, { cell: CELL.glow, lit: true, alpha: [alpha, alpha, alpha, alpha] });
  /** Light escaping round the edge of a raised panel, `w` wide. */
  function aura(f: Face, a0: number, a1: number, y0: number, y1: number, b: number, w: number, alpha: number): void {
    const inner: readonly V[] = [[a0, y0, b], [a1, y0, b], [a1, y1, b], [a0, y1, b]];
    const outer: readonly V[] = [[a0 - w, y0 - w, b], [a1 + w, y0 - w, b], [a1 + w, y1 + w, b], [a0 - w, y1 + w, b]];
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      clear.quad(f, outer[i]!, outer[j]!, inner[j]!, inner[i]!, [0, 0, -1], WARM, { lit: true, alpha: [0, 0, alpha, alpha] });
    }
  }

  // ---- Joinery
  function rod(f: Face, p: V, q: V, r: number, tone: number, look: Look = {}): void {
    const axis = unit(minus(q, p)), e = unit(cross(axis, Math.abs(axis[1]) > 0.8 ? [0, 0, 1] : [0, 1, 0])), g = cross(e, axis);
    sheet(f, low ? 3 : 5, 1, (u, v) => {
      const t = u * Math.PI * 2, c = Math.cos(t) * r, s = Math.sin(t) * r;
      return [p[0] + (q[0] - p[0]) * v + e[0] * c + g[0] * s, p[1] + (q[1] - p[1]) * v + e[1] * c + g[1] * s, p[2] + (q[2] - p[2]) * v + e[2] * c + g[2] * s];
    }, tone, look);
  }
  /** Arc of round section in the plane of the face, from angle t0 up to t1. */
  const hoop = (f: Face, a: number, y: number, b: number, ra: number, ry: number, r: number, t0: number, t1: number, tone: number, look: Look = {}) =>
    sheet(f, low ? 3 : 4, low ? 6 : 10, (u, v) => {
      const t = t0 + (t1 - t0) * v, s = u * Math.PI * 2, c = Math.cos(s) * r;
      return [a + Math.cos(t) * (ra + c), y + Math.sin(t) * (ry + c), b + Math.sin(s) * r];
    }, tone, look);
  /** Satin edging round a rectangle. */
  function trim(f: Face, a0: number, a1: number, y0: number, y1: number, b0: number, b1: number, w: number, tone = BRASS): void {
    const satin: Look = { gloss: 0.3 };
    box(f, a0, a0 + w, y0, y1, b0, b1, tone, satin, "yY");
    box(f, a1 - w, a1, y0, y1, b0, b1, tone, satin, "yY");
    box(f, a0 + w, a1 - w, y1 - w, y1, b0, b1, tone, satin, "aAY");
    box(f, a0 + w, a1 - w, y0, y0 + w, b0, b1, tone, satin, "aAy");
  }
  /** One run of moulding with mitred corners, from (y0, b0) to (y1, b1), cut into cells about 2 m long. */
  function moulding(on: ReturnType<typeof batch>, f: Face, long: number, y0: number, b0: number, y1: number, b1: number, tone: number,
    look: Look = {}, ends: readonly [number, number] = [1, 1], alpha: readonly [number, number] = [1, 1]): void {
    const cuts = look.cell ? Math.round(long / 2.1) : 1, n = unit([0, b1 - b0, y0 - y1]);
    const at = (i: number, b: number) => (i === 0 ? b : i === cuts ? long - b : i * long / cuts);
    for (let i = 0; i < cuts; i++) {
      on.quad(f, [at(i, b0), y0, b0], [at(i + 1, b0), y0, b0], [at(i + 1, b1), y1, b1], [at(i, b1), y1, b1], n, tone,
        { ...look, shade: [ends[0], ends[0], ends[1], ends[1]], alpha: [alpha[0], alpha[0], alpha[1], alpha[1]] });
    }
  }
  const walnut: Look = { cell: CELL.walnut, dim: 1.15 }, along: Look = { ...walnut, turn: true };
  /** Base and head, the same on all four elevations. */
  function surround(f: Face, long: number): void {
    // The plinth floats over a lit toe recess. Its shadow stays inside the footprint.
    moulding(clear, f, long, 0.004, 0, 0.004, 0.22, SHADOW, { lit: true }, [1, 1], [0, 0.6]);
    moulding(clear, f, long, 0.006, 0.07, 0.006, 0.22, WARM, { lit: true }, [1, 1], [0, 0.45]);
    moulding(solid, f, long, 0, 0.22, 0.11, 0.22, BRONZE, {}, [0.7, 1.6]);
    moulding(solid, f, long, 0.11, 0.22, 0.11, FACE, WARM, { lit: true });
    moulding(solid, f, long, 0.11, FACE, 0.4, FACE, 0xe3d5c0, { cell: CELL.stone, dim: 1.12 }, [0.66, 1.06]);
    moulding(solid, f, long, 0.4, FACE, 0.4, 0.03, BRASS);
    moulding(solid, f, long, 0.4, 0.03, 0.424, 0.03, BRASS, { gloss: 0.3 }, [1, 1.25]);
    moulding(solid, f, long, 0.424, 0.03, 0.466, 0, 0x7b5a42);
    moulding(solid, f, long, 0.466, 0, Y0, 0, 0xa67c5a, {}, [1, 1.25]);
    moulding(solid, f, long, Y0, 0, Y0, FACE, 0xb98d68);
    // Head: satin bead, timber fascia, an edge-lit cove and a plaster crown up to the ceiling.
    moulding(solid, f, long, Y1, FACE, Y1, 0.02, BRASS);
    moulding(solid, f, long, Y1, 0.02, 2.53, 0.02, BRASS, { gloss: 0.3 }, [0.95, 1.25]);
    moulding(solid, f, long, 2.53, 0.02, 2.53, 0.05, BRASS);
    moulding(solid, f, long, 2.53, 0.05, 2.86, 0.05, 0xffffff, along, [0.9, 1.3]);
    moulding(solid, f, long, 2.86, 0.05, 2.86, 0.26, 0xffe2b0, { lit: true }, [0.75, 1]);
    moulding(solid, f, long, 2.86, 0.26, 2.99, 0.26, 0xfff3d6, { lit: true });
    moulding(solid, f, long, 2.99, 0.26, 2.99, 0.03, 0xffedc8, { lit: true }, [1, 0.8]);
    moulding(solid, f, long, 2.99, 0.03, 3.05, 0, 0xeadfcd);
    moulding(solid, f, long, 3.05, 0, TALL, 0, 0xf1e7d7, { dim: 1.15 });
  }
  /** Timber between openings, with fine fluting. */
  function pier(f: Face, a0: number, a1: number): void {
    flat(f, a0, a1, Y0, Y1, FACE, 0xffffff, { ...walnut, shade: [0.78, 0.78, 1.12, 1.12] });
    const from = a0 + 0.075, to = a1 - 0.075, count = Math.max(2, Math.round((to - from) / (low ? 0.16 : 0.08)));
    for (let i = 0; i < count; i++) {
      const at = from + (to - from) * (i + 0.5) / count;
      box(f, at - 0.017, at + 0.017, Y0, Y1, 0.034, FACE, 0xffffff, { ...walnut, dim: 1.3 }, "yY");
    }
  }
  /** A lit recess: deck, sides, back and ceiling, then the frame and the glass. */
  function niche(f: Face, a0: number, a1: number, deep: number, wall: number, deck: number, deckCell: Rect): void {
    const c = (a0 + a1) / 2, half = (a1 - a0) / 2, back = deep - 0.004;
    level(f, a0, a1, Y0, FACE, deep, 1, deck, { cell: deckCell, dim: 1.2, shade: [1.05, 1.05, 0.72, 0.72] });
    level(f, a0, a1, Y1, FACE, deep, -1, 0xffffff, { cell: CELL.ceiling, lit: true, shade: [0.88, 0.88, 1, 1] });
    quad(f, [a0, Y0, FACE], [a0, Y0, deep], [a0, Y1, deep], [a0, Y1, FACE], [1, 0, 0], wall, { cell: CELL.linen, dim: 1.45, shade: [0.82, 0.55, 1.05, 1.15] });
    quad(f, [a1, Y0, FACE], [a1, Y0, deep], [a1, Y1, deep], [a1, Y1, FACE], [-1, 0, 0], wall, { cell: CELL.linen, dim: 1.5, shade: [0.82, 0.55, 1.05, 1.15] });
    flat(f, a0, a1, Y0, Y1, deep, wall, { cell: CELL.linen, dim: 1.15, shade: [0.6, 0.6, 1.2, 1.2] });
    // Corner shade, the wash from the slot at the head of the back wall, and light pooled on the deck.
    clear.flat(f, a0, a1, Y0, Y0 + 0.34, back, SHADOW, { lit: true, alpha: [0.42, 0.42, 0, 0] });
    clear.level(f, a0, a1, Y0 + 0.002, deep * 0.62, deep, 1, SHADOW, { lit: true, alpha: [0, 0, 0.36, 0.36] });
    clear.flat(f, a0, a1, Y1 - 0.5, Y1, back, WARM, { lit: true, alpha: [0, 0, 0.5, 0.5] });
    pool(f, c, Y0, deep * 0.45, half, deep * 0.44, WARM, 0.38);
    trim(f, a0 - 0.03, a1 + 0.03, Y0, Y1, 0.02, 0.11, 0.045);
    panes.push(() => clear.flat(f, a0 + 0.015, a1 - 0.015, Y0 + 0.045, Y1 - 0.045, GLASS, 0xffffff, { cell: CELL.glass, lit: true }));
  }
  /** Raised back panel with light round its edge. */
  function panel(f: Face, a0: number, a1: number, y0: number, y1: number, wall: number, off: number, cell: Rect, tone = 0xffffff, glow = 0.2): void {
    aura(f, a0, a1, y0, y1, wall - 0.006, glow, 0.9);
    box(f, a0, a1, y0, y1, wall - off, wall, 0xffe7b8, { lit: true }, "b");
    flat(f, a0, a1, y0, y1, wall - off, tone, { cell, dim: 1.2, shade: [0.86, 0.86, 1.1, 1.1] });
    trim(f, a0, a1, y0, y1, wall - off - 0.012, wall - off, 0.02);
  }
  function slats(f: Face, a0: number, a1: number, wall: number): void {
    const count = Math.round((a1 - a0) / (low ? 0.2 : 0.12)), pitch = (a1 - a0) / count;
    flat(f, a0, a1, Y0, Y1, wall - 0.01, 0xffdca4, { lit: true, shade: [0.42, 0.42, 1, 1] });
    for (let i = 0; i < count; i++) {
      const at = a0 + pitch * (i + 0.5);
      box(f, at - pitch * 0.34, at + pitch * 0.34, Y0, Y1, wall - 0.07, wall - 0.01, 0xffffff, { cell: CELL.oak, dim: 1.1, ao: [Y0, 0.6] }, "yY");
    }
  }
  /** Display block standing on y. Returns its top. */
  function plinth(f: Face, a: number, b: number, w: number, d: number, h: number, tone: number, cell: Rect = CELL.stone, y = Y0): number {
    contact(f, a, y, b, w / 2, d / 2);
    box(f, a - w / 2, a + w / 2, y, y + h, b - d / 2, b + d / 2, tone, { cell, dim: 1.12, ao: [y, 0.3] }, "y");
    return y + h;
  }
  function shelf(f: Face, a0: number, a1: number, y: number, b0: number, b1: number): number {
    box(f, a0, a1, y - 0.032, y, b0, b1, 0xffffff, { cell: CELL.oak, turn: true, dim: 1.2 });
    flat(f, a0 + 0.01, a1 - 0.01, y - 0.021, y - 0.011, b0 - 0.002, 0xfff0cc, { lit: true });
    clear.flat(f, a0, a1, y - 0.3, y - 0.032, b1 - 0.005, SHADOW, { lit: true, alpha: [0, 0, 0.34, 0.34] });
    return y;
  }

  // ---- Merchandise. Every piece stands on y.
  function bag(f: Face, a: number, y: number, b: number, w: number, h: number, tone: number, strap = BRASS): void {
    contact(f, a, y, b, w * 0.52, w * 0.24);
    loft(f, a, y, b, [[0, w * 0.48, w * 0.18], [h * 0.06, w * 0.51, w * 0.21], [h * 0.8, w * 0.44, w * 0.15], [h, w * 0.4, w * 0.1], [h, 0, 0]],
      tone, { seg: SEG, square: 0.4, gloss: 0.16, ao: [y, h * 0.35] });
    const depth = (t: number) => w * (t < 0.8 ? 0.21 - 0.06 * (t - 0.06) / 0.74 : 0.15 - 0.05 * (t - 0.8) / 0.2);
    sheet(f, low ? 4 : 8, low ? 2 : 4, (u, v) => {
      const x = 2 * u - 1, low0 = 0.52 - 0.14 * (1 - x * x), t = low0 + (1.015 - low0) * v;
      return [a + x * w * (0.43 - 0.03 * v), y + h * t, b - depth(Math.min(t, 1)) - 0.012 + 0.01 * x * x];
    }, tone, { gloss: 0.3, dim: 1.14 });
    box(f, a - 0.018, a + 0.018, y + h * 0.4, y + h * 0.47, b - depth(0.4) - 0.026, b - depth(0.4) - 0.01, BRASS, { gloss: 0.4 });
    hoop(f, a, y + h * 0.97, b, w * 0.24, h * 0.42, 0.011, 0, Math.PI, strap, { gloss: 0.25 });
  }
  /** Dress form with a pleated skirt or a belted coat with sleeves. */
  function form(f: Face, a: number, y: number, b: number, top: number, skirt: number, cell: Rect, coat: boolean): void {
    contact(f, a, y, b, 0.24, 0.24);
    pool(f, a, y, b, 0.5, 0.4, SHADOW, 0.35);
    loft(f, a, y, b, [[0, 0.17, 0.17], [0.018, 0.17, 0.17], [0.03, 0.03, 0.03], [0.6, 0.016, 0.016]], 0x6d5138, { seg: SEG, gloss: 0.2 });
    const hem = coat ? 0.52 : 0.44;
    loft(f, a, y, b, [[hem, coat ? 0.255 : 0.31, coat ? 0.2 : 0.25], [0.72, coat ? 0.225 : 0.245, coat ? 0.18 : 0.2], [0.93, 0.175, 0.145], [1.06, 0.128, 0.108]],
      skirt, { seg: PLEATS, cell, fold: coat ? [0.05, 0.02] : [0.12, 0.03], dim: 1.12, ao: [y + hem - 0.3, 0.5] });
    loft(f, a, y, b, [[1.05, 0.13, 0.11], [1.18, 0.152, 0.126], [1.29, 0.17, 0.138], [1.39, 0.178, 0.112], [1.445, 0.158, 0.09], [1.48, 0.085, 0.068], [1.5, 0.056, 0.054]],
      top, { seg: SEG, cell: CELL.linen, dim: 1.15 });
    loft(f, a, y, b, [[1.49, 0.05, 0.048], [1.57, 0.046, 0.046], [1.575, 0.054, 0.054], [1.595, 0.054, 0.054], [1.61, 0, 0]], [0xe9dcc8, 0xe9dcc8, 0x8a6246], { seg: SEG });
    loft(f, a, y, b, [[1.035, 0.137, 0.117], [1.085, 0.137, 0.117]], coat ? 0x5b4030 : BRASS, { seg: SEG, gloss: 0.3 });
    if (!coat) return;
    for (const s of [-1, 1]) {
      loft(f, a, y, b, [[0.8, 0.05, 0.055, s * 0.262], [0.86, 0.054, 0.06, s * 0.256], [1.15, 0.056, 0.066, s * 0.216], [1.34, 0.06, 0.074, s * 0.172], [1.43, 0.04, 0.05, s * 0.142], [1.45, 0, 0, s * 0.13]],
        top, { seg: low ? 8 : 12, cell: CELL.linen, dim: 1.12 });
      // Lapels, laid just proud of the chest.
      quad(f, [a + s * 0.012, y + 1.1, b - 0.139], [a + s * 0.09, y + 1.3, b - 0.142], [a + s * 0.062, y + 1.455, b - 0.106], [a + s * 0.03, y + 1.44, b - 0.118], [0, 0.2, -1], top, { cell: CELL.linen, dim: 1.42 });
    }
    for (const [at, d] of [[0.68, 0.186], [0.82, 0.167], [0.96, 0.14]] as const) box(f, a - 0.012, a + 0.012, y + at - 0.012, y + at + 0.012, b - d - 0.006, b - d + 0.03, 0x3e2c22, { gloss: 0.4 });
  }
  /** Print hanging in folds from a rail at height y. */
  const scarf = (f: Face, a: number, y: number, b: number, w: number, long: number, cell: Rect, phase: number) =>
    sheet(f, low ? 12 : 20, low ? 3 : 5, (u, v) => [
      a + (u - 0.5) * w * (1.06 - 0.16 * v), y - long * (1 - v) + 0.014 * Math.sin(u * 8 + phase) * (1 - v),
      b - 0.03 - 0.032 * (1.1 - 0.35 * v) * Math.sin(u * Math.PI * 5 + phase + v * 0.9),
    ], 0xffffff, { cell, dim: 1.22, gloss: 0.12 }, true);
  function knits(f: Face, a: number, y: number, b: number, w: number, tones: readonly number[]): void {
    contact(f, a, y, b, w / 2, w * 0.36);
    tones.forEach((tone, i) => loft(f, a + (i % 2 ? 0.006 : -0.006), y + i * 0.064, b,
      [[0, w * 0.47, w * 0.32], [0.014, w * 0.5, w * 0.35], [0.05, w * 0.5, w * 0.35], [0.064, w * 0.47, w * 0.32], [0.064, 0, 0]],
      tone, { seg: SEG, square: 0.4, cell: CELL.knit, dim: 1.15 }));
  }
  const cushion = (f: Face, a: number, y: number, b: number, w: number, cell: Rect, tone = 0xffffff) => {
    contact(f, a, y, b, w * 0.5, 0.12);
    const n = low ? 4 : 8;
    sheet(f, n, n, (u, v) => {
      const x = 2 * u - 1, z = 2 * v - 1, puff = (1 - x ** 4) * (1 - z ** 4);
      return [a + x * w * 0.5 * (1 - 0.05 * (1 - z * z)), y + w * (0.5 + 0.5 * z * (1 - 0.05 * (1 - x * x))), b + 0.1 * v - 0.11 * puff];
    }, tone, { cell, dim: 1.15, ao: [y, 0.12] }, true);
  };
  function hat(f: Face, a: number, y: number, b: number, rise: number, tone: number, band: number): void {
    contact(f, a, y, b, 0.08, 0.08);
    loft(f, a, y, b, [[0, 0.075, 0.075], [0.014, 0.075, 0.075], [0.02, 0.012, 0.012], [rise, 0.012, 0.012]], 0x7a5a40, { seg: SEG });
    loft(f, a, y + rise, b, [[0, 0.185, 0.2], [0.01, 0.188, 0.203], [0.018, 0.1, 0.115], [0.1, 0.09, 0.106], [0.122, 0.062, 0.078], [0.126, 0, 0]], tone, { seg: SEG, cell: CELL.linen, dim: 1.12 });
    loft(f, a, y + rise, b, [[0.018, 0.104, 0.119], [0.048, 0.1, 0.115]], band, { seg: SEG, gloss: 0.2 });
  }
  const thrown = (f: Face, a: number, y: number, b: number, r: number, h: number, shape: readonly (readonly [number, number])[], tone: number | readonly number[]) => {
    contact(f, a, y, b, r * 0.8, r * 0.8);
    loft(f, a, y, b, shape.map(([t, k]) => [t * h, k * r, k * r] as const), tone, { seg: SEG, gloss: 0.32, dim: 1.1, ao: [y, h * 0.3] });
  };
  /** A flowering branch from the mouth of a vase. */
  function branch(f: Face, a: number, y: number, b: number, h: number, s: number, petal: number): void {
    const p: readonly V[] = [[a, y, b], [a + s * h * 0.12, y + h * 0.36, b - 0.02], [a + s * h * 0.06, y + h * 0.68, b + 0.02], [a + s * h * 0.26, y + h, b - 0.01]];
    const twigs: readonly V[] = [[a + s * h * 0.44, y + h * 0.52, b - 0.07], [a - s * h * 0.24, y + h * 0.88, b - 0.05]];
    const bark = 0x5b4232;
    for (let i = 0; i < 3; i++) rod(f, p[i]!, p[i + 1]!, 0.009 - i * 0.002, bark);
    twigs.forEach((tip, i) => rod(f, p[i + 1]!, tip, 0.004, bark));
    const sprays: readonly (readonly [V, V])[] = [[p[1]!, twigs[0]!], [p[2]!, twigs[1]!], [p[2]!, p[3]!]];
    const each = low ? 3 : 6;
    sprays.forEach(([from, to], j) => {
      for (let i = 0; i < each; i++) {
        const t = (i + 1) / each, side = i % 2 ? 0.02 : -0.018, r = 0.018 + ((i * 5 + j * 3) % 4) * 0.004;
        loft(f, from[0] + (to[0] - from[0]) * t + side * 0.6, from[1] + (to[1] - from[1]) * t + side, from[2] + (to[2] - from[2]) * t - 0.012,
          [[-r * 0.8, 0, 0], [0, r, r], [r * 0.8, 0, 0]], petal, { seg: 5, dim: 1.2 });
      }
    });
  }
  function teapot(f: Face, a: number, y: number, b: number, r: number, tone: number): void {
    thrown(f, a, y, b, r, r * 1.25, [[0, 0.6], [0.12, 0.86], [0.45, 1], [0.8, 0.7], [0.9, 0.42], [0.96, 0.4], [1, 0.12], [1.12, 0.12], [1.14, 0]], tone);
    rod(f, [a + r * 0.85, y + r * 0.5, b], [a + r * 1.5, y + r * 1.02, b], r * 0.13, tone, { gloss: 0.3 });
    hoop(f, a, y + r * 0.95, b, r * 0.72, r * 0.9, r * 0.06, 0, Math.PI, 0x9a7146);
  }
  /** Tea caddy wrapped in patterned paper, with a plain lid. */
  function caddy(f: Face, a: number, y: number, b: number, r: number, h: number, cell: Rect, lid: number): void {
    contact(f, a, y, b, r, r);
    loft(f, a, y, b, [[0, r, r], [h * 0.7, r, r]], 0xffffff, { seg: SEG, cell, dim: 1.2, ao: [y, h * 0.25] });
    loft(f, a, y, b, [[h * 0.7, r * 1.03, r * 1.03], [h * 0.95, r * 1.03, r * 1.03], [h, r * 0.95, r * 0.95], [h, 0, 0]], lid, { seg: SEG, gloss: 0.35 });
  }
  function bottle(f: Face, a: number, y: number, b: number, w: number, h: number, glass: number, square: number): void {
    contact(f, a, y, b, w * 0.5, w * 0.4);
    loft(f, a, y, b, [[0, w * 0.46, w * 0.32], [h * 0.03, w * 0.5, w * 0.35], [h * 0.42, w * 0.5, w * 0.35], [h * 0.64, w * 0.5, w * 0.35], [h * 0.7, w * 0.42, w * 0.3], [h * 0.72, w * 0.15, w * 0.15], [h * 0.78, w * 0.15, w * 0.15]],
      [glass, glass, 0xf3ead9, 0xf3ead9, 0xf3ead9, BRASS], { seg: SEG, square, gloss: 0.45, dim: 1.15 });
    loft(f, a, y, b, [[h * 0.77, w * 0.2, w * 0.2], [h * 0.98, w * 0.2, w * 0.2], [h, w * 0.17, w * 0.17], [h, 0, 0]], BRASS, { seg: low ? 8 : 12, gloss: 0.5 });
  }
  /** Velvet neck stand with a gold chain and pendant. */
  function bust(f: Face, a: number, y: number, b: number, tone: number): void {
    contact(f, a, y, b, 0.11, 0.08);
    loft(f, a, y, b, [[0, 0.105, 0.068], [0.1, 0.122, 0.076], [0.2, 0.1, 0.066], [0.245, 0.046, 0.044], [0.35, 0.036, 0.036], [0.356, 0, 0]], tone, { seg: SEG, cell: CELL.linen, dim: 1.1 });
    hoop(f, a, y + 0.225, b - 0.079, 0.056, 0.095, 0.004, Math.PI, Math.PI * 2, 0xf0cf86, { gloss: 0.5, dim: 1.2 });
    loft(f, a, y + 0.118, b - 0.084, [[-0.02, 0, 0], [0, 0.011, 0.008], [0.014, 0, 0]], 0x4f9a94, { seg: 6, gloss: 0.6, dim: 1.3 });
  }
  function gift(f: Face, a: number, y: number, b: number, w: number, d: number, h: number, cell: Rect, ribbon: number, bow = true): number {
    contact(f, a, y, b, w * 0.55, d * 0.55);
    box(f, a - w / 2, a + w / 2, y, y + h, b - d / 2, b + d / 2, 0xffffff, { cell, dim: 1.15, ao: [y, h * 0.4] }, "y");
    const satin: Look = { gloss: 0.25, dim: 1.15 }, r = 0.018;
    flat(f, a - r, a + r, y, y + h, b - d / 2 - 0.003, ribbon, satin);
    level(f, a - r, a + r, y + h + 0.003, b - d / 2, b + d / 2, 1, ribbon, satin);
    level(f, a - w / 2, a + w / 2, y + h + 0.002, b - r, b + r, 1, ribbon, satin);
    if (bow) {
      for (const s of [-1, 1]) hoop(f, a + s * 0.05, y + h + 0.034, b, 0.045, 0.026, 0.009, 0, Math.PI * 2, ribbon, satin);
      box(f, a - 0.014, a + 0.014, y + h + 0.004, y + h + 0.05, b - 0.016, b + 0.016, ribbon, satin, "y");
    }
    return y + h;
  }
  /** A present tied in a printed cloth. */
  function bundle(f: Face, a: number, y: number, b: number, r: number, cell: Rect): void {
    contact(f, a, y, b, r, r);
    loft(f, a, y, b, [[0, r * 0.8, r * 0.8], [r * 0.2, r, r], [r * 0.7, r * 1.02, r * 1.02], [r * 1.05, r * 0.66, r * 0.66], [r * 1.22, r * 0.2, r * 0.2]],
      0xffffff, { seg: PLEATS, cell, fold: [0, 0.14], dim: 1.2, ao: [y, r * 0.5] });
    for (const s of [-1, 1]) loft(f, a, y + r * 1.18, b, [[0, r * 0.14, r * 0.12], [r * 0.2, r * 0.24, r * 0.14, s * r * 0.24], [r * 0.5, r * 0.1, r * 0.05, s * r * 0.5], [r * 0.56, 0, 0, s * r * 0.55]],
      0xffffff, { seg: 8, cell, dim: 1.2 });
  }
  /** Ribbed paper lantern hung from the niche ceiling, centred on y. */
  function lantern(f: Face, a: number, y: number, b: number, r: number, h: number): void {
    const bands = low ? 6 : 10;
    rod(f, [a, y + h, b], [a, Y1, b], 0.004, BRONZE);
    loft(f, a, y, b, Array.from({ length: bands + 1 }, (_, i): Row => {
      const t = 2 * i / bands - 1, k = r * Math.sqrt(1 - (t * 0.93) ** 2) * (i % 2 ? 1 : 0.972);
      return [t * h, k, k];
    }), Array.from({ length: bands }, (_, i) => (i % 2 ? 0xffe3ab : 0xfff4d8)), { seg: SEG, lit: true });
    for (const s of [-1, 1]) loft(f, a, y + s * h - 0.012, b, [[0, r * 0.4, r * 0.4], [0.024, r * 0.4, r * 0.4], [0.024, 0, 0]], 0x4b3526, { seg: SEG });
    bloom(f, a, y, b + r * 0.4, r * 2.1, h * 2, 0.5);
  }
  /** Open paper parasol, canopy toward the viewer. */
  function parasol(f: Face, a: number, y: number, b: number, r: number, lean: number, ground: number, ring: number): void {
    const axis = unit([lean, 0.42, -1]), e = unit(cross(axis, [0, 1, 0])), g = cross(e, axis), ribs = low ? 12 : 24;
    const on = (u: number, k: number, proud = 0): V => {
      const t = u * Math.PI * 2, c = Math.cos(t) * r * k, s = Math.sin(t) * r * k, out = r * 0.34 * (1 - k ** 1.5) + proud;
      return [a + e[0] * c + g[0] * s + axis[0] * out, y + e[1] * c + g[1] * s + axis[1] * out, b + e[2] * c + g[2] * s + axis[2] * out];
    };
    sheet(f, ribs, 5, (u, v) => on(u, 1 - 0.97 * v), (u, v) => (v < 0.05 || Math.abs(v - 0.375) < 0.14 || v > 0.95 ? ring : ground), { cell: CELL.linen, dim: 1.2 }, true);
    for (let i = 0; i < ribs; i += 2) rod(f, on(i / ribs, 1, 0.002), on(i / ribs, 0.06, 0.002), 0.0028, 0xf1e3c6);
    rod(f, on(0, 0.001, -0.01), on(0, 0.001, 0.07), 0.013, 0x3b2a20, { gloss: 0.3 });
  }

  // ---- Displays, one per window. c is the middle of the window.
  const leather: Display = (f, c) => {
    bag(f, c - 1.12, plinth(f, c - 1.12, 0.86, 0.62, 0.56, 0.62, 0xe9d6c4), 0.86, 0.42, 0.31, 0xa85a3a);
    bag(f, c - 0.3, plinth(f, c - 0.3, 0.62, 0.66, 0.52, 0.26, 0xd9bba4), 0.62, 0.46, 0.33, 0x35574f);
    bag(f, c + 0.48, plinth(f, c + 0.48, 1.05, 0.58, 0.54, 0.84, 0xe9d6c4), 1.05, 0.36, 0.29, 0xe3b968, 0x7a4a2c);
    bag(f, c + 1.24, plinth(f, c + 1.24, 0.68, 0.6, 0.54, 0.44, 0xd9bba4), 0.68, 0.4, 0.27, 0x7c3140);
    if (!low) loft(f, c + 0.86, Y0, 0.4, [[0, 0.05, 0.05], [0.035, 0.05, 0.05], [0.035, 0, 0]], 0xa85a3a, { seg: 14, gloss: 0.3 });
  };
  const wardrobe: Display = (f, c) => {
    level(f, c - 1.5, c + 0.62, Y0 + 0.07, 0.5, 1.5, 1, 0xffffff, { cell: CELL.oak, turn: true, dim: 1.2 });
    box(f, c - 1.5, c + 0.62, Y0, Y0 + 0.07, 0.5, 1.5, 0x9c754f, {}, "yY");
    form(f, c - 1.0, Y0 + 0.07, 1.02, 0xc7a27a, 0xc7a27a, CELL.linen, true);
    form(f, c + 0.1, Y0 + 0.07, 0.96, 0xf1e6d6, 0x3f6b62, CELL.linen, false);
    const top = plinth(f, c + 1.18, 0.8, 0.66, 0.56, 0.5, 0xe6dcc9);
    knits(f, c + 1.18, top, 0.8, 0.44, [0x3f6b62, 0xe7d9c0, 0xc98f58, 0xf3ead9]);
    hat(f, c + 1.18, top + 0.256, 0.8, 0.1, 0xead6b2, 0x5b4030);
  };
  const lanterns: Display = (f, c) => {
    lantern(f, c - 1.15, 1.86, 0.95, 0.21, 0.2);
    lantern(f, c - 0.42, 2.08, 1.15, 0.15, 0.2);
    lantern(f, c + 0.92, 1.92, 0.98, 0.24, 0.17);
    const a = plinth(f, c - 0.95, 0.85, 0.9, 0.6, 0.3, 0xffffff, CELL.oak), b = plinth(f, c + 0.72, 0.8, 1.1, 0.62, 0.42, 0xffffff, CELL.oak);
    gift(f, c - 1.05, gift(f, c - 1.02, a, 0.88, 0.42, 0.32, 0.17, paper(1), 0xe0bd74, false), 0.86, 0.28, 0.22, 0.12, paper(0), 0xb8463e);
    bundle(f, c - 0.04, Y0, 0.62, 0.17, silk(3));
    bundle(f, c + 0.46, b, 0.78, 0.14, silk(0));
    gift(f, c + 0.98, b, 0.84, 0.34, 0.28, 0.24, paper(2), 0xfaf0df);
    if (!low) gift(f, c + 1.5, Y0, 0.66, 0.22, 0.2, 0.16, paper(4), 0xd9b678);
  };
  const silks: Display = (f, c) => {
    const rail = 2.22, b = 0.98;
    rod(f, [c - 1.52, rail, b], [c + 1.52, rail, b], 0.014, BRASS, { gloss: 0.4 });
    for (const s of [-1, 1]) rod(f, [c + s * 1.44, rail, b], [c + s * 1.44, Y1, b], 0.005, BRASS);
    ([[-1.16, 0.5, 1.2, 1], [-0.42, 0.56, 1.44, 0], [0.38, 0.5, 1.05, 5], [1.12, 0.54, 1.34, 4]] as const)
      .forEach(([x, w, long, print], i) => scarf(f, c + x, rail, b, w, long, silk(print), i * 1.7));
    const top = plinth(f, c + 0.42, 0.62, 0.8, 0.46, 0.2, 0xeadfcf);
    knits(f, c + 0.24, top, 0.62, 0.32, [0xd9705f, 0xf6e6da, 0xe7c063]);
    knits(f, c + 0.62, top, 0.62, 0.3, [0x2f6f73, 0xeef0e6]);
    cushion(f, c - 1.2, Y0, 0.5, 0.36, silk(2));
  };
  const ceramics: Display = (f, c) => {
    const a = plinth(f, c - 0.95, 0.9, 0.7, 0.58, 0.36, 0xffffff, CELL.walnut), b = plinth(f, c + 0.1, 0.78, 1.0, 0.6, 0.2, 0xffffff, CELL.walnut);
    const d = plinth(f, c + 1.12, 0.95, 0.62, 0.56, 0.56, 0xffffff, CELL.walnut);
    thrown(f, c - 0.95, a, 0.9, 0.19, 0.42, JAR, [0x3d6a86, 0x3d6a86, 0x4c7f9c, 0x6fa0b6, 0xb9d2d6, 0xeef0e8]);
    branch(f, c - 0.95, a + 0.38, 0.9, 0.84, 1, 0xf3b9b4);
    teapot(f, c - 0.12, b, 0.78, 0.12, 0x5c6b5b);
    thrown(f, c + 0.24, b, 0.68, 0.055, 0.07, BOWL, 0xe9dfca);
    thrown(f, c + 0.42, b, 0.8, 0.055, 0.07, BOWL, 0xe9dfca);
    thrown(f, c + 1.12, d, 0.95, 0.2, 0.36, MOON, [0xf5efe2, 0xf5efe2, 0xf1e8d6, 0xe9dcc3, 0xd8b78c]);
    thrown(f, c - 0.36, Y0, 0.42, 0.13, 0.12, BOWL, [0xb5674a, 0xb5674a, 0xc98263, 0xe6c3a2, 0xf0dcc2]);
  };
  const tea: Display = (f, c) => {
    [0.2, 0.42, 0.64].forEach((h, row) => {
      const b = 0.62 + row * 0.33, top = plinth(f, c - 0.42, b, 2.1, 0.33, h, 0xffffff, CELL.oak), count = 5 - row;
      for (let i = 0; i < count; i++) {
        caddy(f, c - 0.42 + (i - (count - 1) / 2) * 0.38, top, b, 0.068 + (i + row) % 2 * 0.012, 0.17 + (i * 2 + row) % 3 * 0.03,
          (i + row) % 4 === 3 ? silk(5) : paper((i * 2 + row) % 5), [0x7a2f33, 0x2f4a44, 0xd3b06e, 0x2b2a2e][(i + row) % 4]!);
      }
    });
    const top = plinth(f, c + 1.16, 0.8, 0.72, 0.62, 0.46, 0xffffff, CELL.walnut);
    teapot(f, c + 1.06, top, 0.86, 0.14, 0x8c3f35);
    thrown(f, c + 1.36, top, 0.66, 0.05, 0.065, BOWL, 0xf1e7d2);
    thrown(f, c + 0.92, top, 0.6, 0.05, 0.065, BOWL, 0xf1e7d2);
  };
  const scent: Display = (f, c) => {
    const tints = [0xe2a35c, 0x9cc0b4, 0xd98f8c, 0x7f93b8, 0xe9c777, 0xb7a0c4];
    const row = (y: number, b: number, from: number, count: number, step: number, size: number, offset: number) => {
      for (let i = 0; i < count; i++) {
        const k = i + offset;
        bottle(f, from + i * step, y, b, size * (0.9 + k % 3 * 0.14), size * (1.65 + k * 2 % 3 * 0.32), tints[k % 6]!, k % 2 ? 1 : 0.36);
      }
    };
    row(plinth(f, c - 0.62, 0.62, 1.7, 0.36, 0.3, 0xe8dfd2), 0.62, c - 1.24, 5, 0.31, 0.13, 0);
    row(plinth(f, c - 0.62, 1.0, 1.4, 0.4, 0.58, 0xdcd2c6), 1.0, c - 1.12, 4, 0.33, 0.15, 3);
    bust(f, c + 0.72, plinth(f, c + 0.72, 0.98, 0.42, 0.42, 0.78, 0xe8dfd2), 0.98, 0x2f4567);
    bust(f, c + 1.26, plinth(f, c + 1.26, 0.72, 0.42, 0.42, 0.5, 0xdcd2c6), 0.72, 0xefe4d3);
    thrown(f, c + 0.72, Y0, 0.52, 0.12, 0.11, BOWL, [0xd8c39a, 0xd8c39a, 0xe6d3ab, 0xf0e2c2]);
  };
  const parasols: Display = (f, c) => {
    parasol(f, c - 0.98, 1.56, 1.08, 0.56, 0.16, 0xc2574a, 0xf4e6cf);
    parasol(f, c + 0.36, 1.28, 1.2, 0.5, -0.12, 0x2f5f73, 0xf1e2c4);
    if (!low) parasol(f, c + 1.2, 1.8, 1.14, 0.4, -0.22, 0xe2b45c, 0xfbf1dc);
    const top = plinth(f, c + 1.2, 0.72, 0.68, 0.54, 0.34, 0xeadcc8);
    bag(f, c + 1.2, top, 0.72, 0.36, 0.26, 0x2f4a58);
    cushion(f, c - 0.36, Y0, 0.52, 0.34, silk(3));
    cushion(f, c - 0.02, Y0, 0.46, 0.3, silk(4));
  };
  const evening: Display = (f, c) => {
    for (const [x, b, top, skirt] of [[-1.08, 1.0, 0x7c3140, 0x7c3140], [-0.16, 1.12, 0x2e4468, 0x2e4468]] as const) {
      form(f, c + x, plinth(f, c + x, b, 0.78, 0.7, 0.08, 0xe7dccb), b, top, skirt, CELL.linen, false);
    }
    const a = plinth(f, c + 0.72, 0.78, 0.54, 0.5, 0.52, 0xdccab5), b = plinth(f, c + 1.32, 0.98, 0.54, 0.5, 0.78, 0xe7dccb);
    bag(f, c + 0.72, a, 0.78, 0.32, 0.22, 0xe5cf9c);
    hat(f, c + 1.32, b, 0.98, 0.2, 0x7c3140, 0xe5cf9c);
    scarf(f, c + 1.0, 2.2, 1.36, 0.42, 0.8, silk(1), 0.6);
    rod(f, [c + 0.7, 2.2, 1.36], [c + 1.3, 2.2, 1.36], 0.01, BRASS, { gloss: 0.4 });
    for (const x of [0.74, 1.26]) rod(f, [c + x, 2.2, 1.36], [c + x, Y1, 1.36], 0.004, BRASS);
  };
  const presents: Display = (f, c) => {
    const left = gift(f, c - 1.08, Y0, 0.9, 0.62, 0.5, 0.36, paper(3), 0xf6ead2, false);
    gift(f, c - 1.02, gift(f, c - 1.06, left, 0.9, 0.46, 0.38, 0.24, paper(4), 0xf6ead2, false), 0.9, 0.3, 0.26, 0.15, paper(1), 0xe0bd74);
    gift(f, c - 0.38, Y0, 0.6, 0.36, 0.3, 0.2, paper(0), 0x35574f);
    const table = plinth(f, c + 0.74, 0.86, 1.3, 0.66, 0.44, 0xf0e3d0);
    bundle(f, c + 0.34, table, 0.8, 0.16, silk(1));
    gift(f, c + 0.82, gift(f, c + 0.84, table, 0.92, 0.42, 0.34, 0.22, paper(2), 0x7c3140, false), 0.92, 0.27, 0.22, 0.14, paper(3), 0xd8764c);
    cushion(f, c + 1.24, table, 0.72, 0.3, silk(5));
    thrown(f, c + 0.02, Y0, 1.1, 0.16, 0.5, JAR, [0xe8dcc6, 0xe8dcc6, 0xd9c19a, 0xc79f6b]);
    branch(f, c + 0.02, Y0 + 0.46, 1.1, 1.0, -1, 0xe9b04e);
  };

  // ---- Assembly
  // Visual cues from the operator's B1 photos of INGNI, Lattice and niko and ...
  // (sunshinecity.jp/shop/shop_list/entry-{497,558,606}.html, 2026-12-22 JST).
  // These are merchandise types, with no tenant names or location claims.
  type Back = "apparel" | "bags" | "beauty" | "slats" | { art: number };
  interface Shop { wall: number; deck: number; deckCell: Rect; accent: number; back: Back; display: Display }
  const shop = (wall: number, deck: number, deckCell: Rect, accent: number, back: Back, display: Display): Shop => ({ wall, deck, deckCell, accent, back, display });
  const ISLANDS: readonly (readonly Shop[])[] = [
    [
      shop(0xe7c3b0, 0xf0dccb, CELL.stone, 0xb37a52, "bags", leather),
      shop(0xc9cdb9, 0xffffff, CELL.oak, 0x2a4240, "apparel", wardrobe),
      shop(0x9fae9c, 0xeadfcd, CELL.stone, 0x2a4240, { art: 4 }, lanterns),
      shop(0xf0e2cc, 0xffffff, CELL.oak, 0xf7ede2, "apparel", silks),
      shop(0xdccfb8, 0xe9dfd0, CELL.stone, 0xf7ede2, "slats", ceramics),
    ],
    [
      shop(0xd9d3bd, 0xeae0cd, CELL.stone, 0x593b35, "slats", tea),
      shop(0xc2ccd4, 0xeee7dd, CELL.stone, 0x354358, "beauty", scent),
      shop(0xefdfc6, 0xffffff, CELL.oak, 0xe3b986, "bags", parasols),
      shop(0xd9c2bd, 0xeadccf, CELL.stone, 0xeae6dc, "apparel", evening),
      shop(0xa9c2bb, 0xffffff, CELL.oak, 0x394340, { art: 2 }, presents),
    ],
  ];

  /** Three banks of clothes on a common rail. The half sections face the
   * corridor, ending against the painted stock. Separate hems and shoulders
   * give a shifting silhouette as the viewer passes the end of a rack. */
  function hangers(f: Face, c: number, wall: number, rail: number, eveningWear: boolean): void {
    const tones = eveningWear ? [0x442530, 0x943e4a, 0xceb3a8, 0xf7eadd, 0xa0acbc, 0x313851, 0x232334]
      : [0xdaddcf, 0xf6ecda, 0xbc885c, 0xa85935, 0x424b61, 0x454456, 0x332d32];
    const b = wall - 0.115;
    rod(f, [c - 1.8, rail, b], [c + 1.8, rail, b], 0.014, BRONZE, { gloss: 0.3 });
    for (let bank = 0; bank < 3; bank++) for (let i = 0; i < 9; i++) {
      const a = c + (bank - 1) * 1.2 + (i - 4) * 0.115;
      const y = rail - 0.091, hem = 1.12 - bank * 0.1 + 0.055 * Math.cos(7.2 * i + bank);
      const tint = tones[2 * bank + Math.floor(i / 3)]!;
      flat(f, a - 0.007, a + 0.007, y - 0.018, rail, b, BRASS, { lit: true });
      sheet(f, low ? 4 : 8, 3, (u, v) => {
        const x = 2 * u - 1, drape = 1 - v, shoulder = v === 1;
        const pleat = 0.024 * Math.cos(2 * Math.PI * x + drape * 0.55 + i);
        const reach = shoulder ? 0.135 : 0.235 + drape * (0.035 + pleat);
        return [a + x * (shoulder ? 0.023 : 0.052) + 0.012 * drape * Math.sin(i),
          hem + v * (y - hem) - (shoulder ? 0.028 : 0.008) * x * x,
          wall - 0.009 - reach * Math.sqrt(1 - x * x)];
      }, tint, { cell: CELL.knit, dim: 1.14, ao: [hem, 0.31] });
    }
  }

  /** Insets on both returns remain visible along the walking line where
   * the head-on display is nearly edge-on. */
  function stockWall(f: Face, a0: number, a1: number, type: "apparel" | "bags" | "beauty", display: Display): void {
    const cell = art(type === "apparel" ? 1 : type === "bags" ? 3 : 5);
    const y0 = 0.58, y1 = 2.36, b = NICHE - 0.035;
    flat(f, a0, a1, y0, y1, b, 0xffffff, { cell, lit: true, shade: [0.72, 0.72, 1.12, 1.12] });
    for (const s of [-1, 1]) {
      const x = s < 0 ? a0 + 0.012 : a1 - 0.012;
      const side: Rect = [cell[0] + (s < 0 ? 0 : 220), cell[1], 110, cell[3]];
      quad(f, [x, y0, 0.52], [x, y0, b], [x, y1, b], [x, y1, 0.52], [-s, 0, 0], 0xffffff,
        { cell: side, lit: true, shade: [0.72, 0.4, 0.65, 1.14] });
    }
    if (type === "apparel") hangers(f, (a0 + a1) / 2, b, y1 - (y1 - y0) * 44 / cell[3], display === evening);
    for (const row of type === "apparel" ? [35, 157] : [47, 102, 157]) {
      const y = y1 - (y1 - y0) * row / cell[3];
      box(f, a0 + 0.015, a1 - 0.015, y - 0.038, y, b - 0.12, b, 0x846347, { cell: CELL.oak, turn: true }, "aA");
      flat(f, a0 + 0.02, a1 - 0.02, y - 0.035, y - 0.024, b - 0.123, 0xffedc2, { lit: true });
    }
  }
  function front(f: Face, shops: readonly Shop[]): void {
    surround(f, LEN);
    pier(f, FACE, WINDOWS[0]![0]);
    WINDOWS.forEach(([a0, a1], i) => {
      const s = shops[i]!, c = (a0 + a1) / 2;
      pier(f, a1, WINDOWS[i + 1]?.[0] ?? LEN - FACE);
      niche(f, a0, a1, NICHE, s.wall, s.deck, s.deckCell);
      if (s.back === "slats") slats(f, a0 + 0.02, a1 - 0.02, NICHE);
      else if (typeof s.back === "object") panel(f, a0 + 0.3, a1 - 0.3, 0.76, 2.28, NICHE, 0.08, art(s.back.art));
      else stockWall(f, a0, a1, s.back, s.display);
      s.display(f, c);
      // Dark tracks and a lit fascia carried across the fluted jambs. Keep
      // a slim reveal wherever two different finishes meet.
      flat(f, c - 1.99, c + 1.99, 2.53, 2.86, 0.015, s.accent, { cell: CELL.fascia, lit: true, dim: 1.28 });
      level(f, c - 1.99, c + 1.99, 2.53, 0.015, 0.05, -1, 0x372f29);
      flat(f, a0, a1, Y1 - 0.08, Y1, 0.15, 0x393331);
      for (const shift of [-1.35, -0.45, 0.45, 1.35]) {
        const a = c + shift;
        quad(f, [a - 0.07, 2.39, 0.21], [a + 0.07, 2.39, 0.21], [a + 0.07, 2.43, 0.15], [a - 0.07, 2.43, 0.15],
          [0, -0.83, -0.55], 0xfff9dd, { lit: true });
        bloom(f, a, 2.41, 0.138, 0.19, 0.16, 0.45);
      }
    });
  }
  /** Short elevations: a shallow lit cabinet with two shelves, read while walking the hall either way. */
  function end(f: Face, kind: number): void {
    const a0 = 1.0, a1 = 3.4, deep = 0.56, c = (a0 + a1) / 2, b = 0.33;
    surround(f, DEEP);
    pier(f, FACE, a0);
    pier(f, a1, DEEP - FACE);
    niche(f, a0, a1, deep, [0xc9cdb9, 0xe7c3b0, 0xc2ccd4, 0xefdfc6][kind]!, 0xffffff, CELL.oak);
    const levels = [Y0, shelf(f, a0, a1, 1.2, 0.16, deep), shelf(f, a0, a1, 1.82, 0.16, deep)];
    levels.forEach((y, row) => {
      for (let i = 0; i < 4; i++) {
        const a = c + (i - 1.5) * 0.56, k = i + row * 3 + kind;
        if (kind === 0) {
          thrown(f, a, y, b, 0.11 + k % 3 * 0.012, 0.26 + k * 2 % 3 * 0.05, k % 2 ? JAR : MOON,
            [[0x3d6a86, 0x5b8aa3, 0xdfe6e0], [0xf3ecdd, 0xece0c9, 0xd8b78c], [0xb5674a, 0xc98263, 0xf0dcc2], [0x5c6b5b, 0x7f9078, 0xe3dcc4]][k % 4]!);
        } else if (kind === 1) {
          if (k % 2) bundle(f, a, y, b, 0.125, silk(k % 6));
          else gift(f, a, y, b, 0.28, 0.24, 0.17 + k % 3 * 0.03, paper(k % 5), k % 4 ? 0xb8463e : 0xe0bd74);
        } else if (kind === 2) {
          if (k % 3) caddy(f, a, y, b, 0.082, 0.2 + k % 2 * 0.05, paper(k % 5), [0x7a2f33, 0x2f4a44, 0xd3b06e, 0x2b2a2e][k % 4]!);
          else teapot(f, a, y, b, 0.1, [0x5c6b5b, 0x8c3f35][k % 2]!);
        } else if (k % 2) bag(f, a, y, b, 0.34, 0.24, [0xa85a3a, 0x35574f, 0xe3b968, 0x7c3140][k % 4]!);
        else knits(f, a, y, b, 0.36, [[0xd9705f, 0xf3ead9, 0xe7c063], [0x3f6b62, 0xe7d9c0, 0x2e4468]][row % 2]!);
      }
    });
  }
  /** Rear elevation: timber wall with upholstered, edge-lit panels. */
  function rear(f: Face, island: number): void {
    surround(f, LEN);
    moulding(solid, f, LEN, Y0, FACE, Y1, FACE, 0xffffff, walnut, [0.8, 1.1]);
    WINDOWS.forEach(([a0, a1], i) => {
      const study = (i + island) % 2 === 0;
      panel(f, a0 + 0.12, a1 - 0.12, 0.72, 2.28, FACE, 0.032, study ? art((i + island * 3) % 6) : CELL.linen,
        study ? 0xffffff : [0xd9c6a8, 0xa9b8a6, 0xd3aa99][(i + island) % 3]!, 0.13);
    });
  }

  function island(k: 0 | 1, origin: readonly [number, number]): void {
    /** s along the hall from the first bay, d from the hall front back into the island. */
    const place = (s: number, y: number, d: number): readonly [number, number, number] => {
      const [x, z] = sunshinePoint(k ? ALPA_WINDOWS.right[0] + d : ALPA_WINDOWS.left[1] - d, ALPA_WINDOWS.v[0] + s);
      return [x - origin[0], y, z - origin[1]];
    };
    const face = (at: Face["at"]): Face => {
      const o = at(0, 0, 0);
      return { at, mirrored: dot(minus(at(1, 0, 0), o), cross(minus(at(0, 1, 0), o), minus(at(0, 0, 1), o))) < 0 };
    };
    const hall = face(place);
    front(hall, ISLANDS[k]!);
    end(face((a, y, b) => place(b, y, a)), k * 2);
    end(face((a, y, b) => place(LEN - b, y, a)), k * 2 + 1);
    rear(face((a, y, b) => place(a, y, DEEP - b)), k);
    level(hall, 0, LEN, TALL, 0, DEEP, 1, 0xe9dfcf);
  }
  return {
    island,
    finish() {
      // Glass goes last so it lies over the light and shadow behind it.
      for (const pane of panes) pane();
      return { solid: solid.geometry(), clear: clear.geometry() };
    },
  };
}

/**
 * Both islands in two draws, one opaque and one translucent, on a shared atlas. The root carries its own world
 * position: attach it to an untransformed parent. Colliders belong to the caller.
 */
export function buildAlpaWindows(T: SceneContext["THREE"], low: boolean): { root: Three.Group; dispose(): void } {
  const { left, right, v, floor, top } = ALPA_WINDOWS;
  const origin = sunshinePoint((left[1] + right[0]) / 2, (v[0] + v[1]) / 2);
  const kit = dresser(T, low);
  kit.island(0, origin);
  kit.island(1, origin);
  const geometry = kit.finish(), atlas = windowAtlas(T, low);

  const solidMaterial = new T.MeshBasicMaterial({ map: atlas.texture, vertexColors: true, toneMapped: false, fog: false });
  const clearMaterial = new T.MeshBasicMaterial({
    map: atlas.texture, vertexColors: true, toneMapped: false, fog: false, transparent: true, depthWrite: false,
    side: T.DoubleSide, opacity: atlas.painted ? 1 : 0.16, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2,
  });
  const joinery = new T.Mesh(geometry.solid, solidMaterial), glass = new T.Mesh(geometry.clear, clearMaterial);
  joinery.name = "sunshine-alpa-windows-joinery";
  glass.name = "sunshine-alpa-windows-glass";
  glass.renderOrder = 1;
  const root = new T.Group();
  root.name = "ikebukuro-sunshine-alpa-windows";
  root.position.set(origin[0], floor, origin[1]);
  for (const mesh of [joinery, glass]) {
    mesh.userData.astraSkin = false;
    mesh.raycast = () => {};
    root.add(mesh);
  }
  root.userData = {
    visual_only: true,
    navigation_use: "NOT_FOR_ROUTING",
    schematic: true,
    /** World [x, z] corners of each closed island, for the caller's colliders. */
    footprints: [left, right].map(([u0, u1]) => [sunshinePoint(u0, v[0]), sunshinePoint(u1, v[0]), sunshinePoint(u1, v[1]), sunshinePoint(u0, v[1])]),
    height: [floor, top],
  };
  return {
    root,
    dispose() {
      root.removeFromParent();
      geometry.solid.dispose();
      geometry.clear.dispose();
      solidMaterial.dispose();
      clearMaterial.dispose();
      atlas.texture.dispose();
    },
  };
}
