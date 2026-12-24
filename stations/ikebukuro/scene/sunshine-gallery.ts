// Sunshine underground gallery, 2026-12-21 JST. Schematic B1 passage for the Ikebukuro next preview:
// stone floor, porcelain walls, lit ceiling rhythm, illustrative moving-walk strips and abstract lightboxes.
// Visual only. No colliders, routing, POIs or game state. The walks are static and carry no direction.
//
// Local axes, metres: +x toward the mall, y = 0 at the B1 floor, z = 0 on the corridor centre line
// (+z is on the right when facing the mall). Both ends are open at x = 0 and x = 96.
import type * as Three from "three";

type V = readonly [x: number, y: number, z: number];
type Rect = readonly [x: number, y: number, width: number, height: number];
type Tone = number | readonly [a: number, b: number, c: number, d: number];

export const SUNSHINE_GALLERY = {
  length: 96,
  /** Wall faces at z = +-halfWidth. */
  halfWidth: 5.2,
  ceiling: 3.36,
  /** |z| below this holds nothing between the floor and the sign soffit. */
  clearHalf: 2.6,
  bay: 4,
  /** Soffit of ribs, and of the two overhead identifiers. */
  ribSoffit: 3.2,
  signSoffit: 2.68,
  signX: [28, 68],
  signHalfWidth: 1.8,
  /** Moving-walk strips on both sides, x ranges. The first and last 5 m and the middle bay stay clear. */
  walkRuns: [[5, 45], [51, 91]],
  /** |z| range taken by one strip, balustrades included. */
  walkZ: [2.82, 4.28],
} as const;

const G = SUNSHINE_GALLERY, L = G.length, W = G.halfWidth, H = G.ceiling, C = G.clearHalf;
const FONT = '"GTEki Sign JP", "Hiragino Sans", "Noto Sans JP", sans-serif';

// Atlas cells in 1024 units, origin top-left.
const U = 1024;
const CELL = {
  white: [1010, 1010, 12, 12],
  floor: [2, 2, 320, 416],
  ceil: [330, 2, 320, 416],
  signOut: [658, 2, 360, 52],
  signBack: [658, 60, 360, 52],
  pallet: [658, 134, 128, 128],
  glow: [794, 134, 128, 128],
  glass: [930, 134, 84, 128],
  comb: [658, 270, 96, 128],
  wall: [2, 426, 320, 272],
  side: [2, 706, 320, 208],
} as const satisfies Record<string, Rect>;
const POSTERS = 8;
const posterCell = (i: number): Rect => [330 + (i % 4) * 174, 426 + Math.floor(i / 4) * 112, 168, 105];
/** Dominant colour of each lightbox, for its glow on the floor. */
const POSTER_TINT = [0xffb266, 0xf6a93b, 0xf9a987, 0xf79a3c, 0x8fd3d6, 0xf08a3c, 0xf4863d, 0x6a5fc0] as const;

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
  const within = ([x, y, w, h]: Rect, draw: () => void) => {
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.clip();
    draw();
    ctx.restore();
  };
  /** Soft elliptical light, radii rx and ry. */
  const halo = (cx: number, cy: number, rx: number, ry: number, from: string, to: string) => {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(rx, ry);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    g.addColorStop(0, from);
    g.addColorStop(1, to);
    ctx.fillStyle = g;
    ctx.fillRect(-1, -1, 2, 2);
    ctx.restore();
  };
  const disc = (cx: number, cy: number, r: number, fill: string) => {
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
  };
  const pick = (list: readonly string[]) => list[Math.floor(random() * list.length)]!;
  const veins = (x: number, y: number, w: number, h: number, count: number) => {
    ctx.lineWidth = 0.5;
    for (let i = 0; i < count; i++) {
      ctx.strokeStyle = random() < 0.5 ? "#ffffff3a" : "#a8957836";
      const sx = x + random() * w, sy = y + random() * h;
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.bezierCurveTo(
        sx + (random() - 0.5) * 60, sy + (random() - 0.5) * 40,
        sx + (random() - 0.5) * 90, sy + (random() - 0.5) * 60,
        sx + (random() - 0.5) * 120, sy + (random() - 0.5) * 80,
      );
      ctx.stroke();
    }
  };
  /** Stone tiles with joints. */
  const tiles = ([x, y, w, h]: Rect, tw: number, th: number, shades: readonly string[]) => {
    for (let i = 0; i * tw < w - 0.01; i++) for (let j = 0; j * th < h - 0.01; j++) {
      rect(x + i * tw, y + j * th, tw, th, pick(shades));
      rect(x + i * tw, y + j * th, tw, th, fade(x + i * tw, y + j * th, x + (i + 1) * tw, y + (j + 1) * th, "#ffffff16", "#8a765a12"));
    }
    veins(x, y, w, h, 26);
    for (let i = 0; i * tw < w + 0.01; i++) rect(x + i * tw - 0.4, y, 0.8, h, "#a4957c88");
    for (let j = 0; j * th < h + 0.01; j++) rect(x, y + j * th - 0.4, w, 0.8, "#a4957c88");
  };

  // Opaque warm ground everywhere, so mip bleed between cells stays the colour of stone.
  rect(0, 0, U, U, "#e6dccb");
  rect(...CELL.white, "#ffffff");
  rect(CELL.white[0] - 4, CELL.white[1] - 4, 18, 18, "#ffffff");

  // Centre floor, one 4 m bay by 5.2 m. u runs along the corridor, v across it.
  within(CELL.floor, () => {
    const [x, y, w, h] = CELL.floor, cx = x + w / 2, cy = y + h / 2;
    tiles(CELL.floor, 64, 52, ["#e9dfcd", "#e4d9c5", "#ece3d2", "#dfd3be", "#e7dcc8"]);
    // Dark granite borders with a brass inlay at the edge of the walking zone.
    for (const [by, line] of [[y, y + 20], [y + h - 20, y + h - 22.5]] as const) {
      rect(x, by, w, 20, "#8d7b68");
      for (let i = 0; i < 90; i++) rect(x + random() * w, by + random() * 19, 1.2, 1, random() < 0.5 ? "#a8968070" : "#6f5f5070");
      rect(x, line, w, 2.5, "#c8a765");
      rect(x, line, w, 0.8, "#ecd49a");
    }
    // Polish: the luminous bar overhead and the two coves, mirrored in the stone.
    halo(cx, cy, 46, 170, "#fffdf0b8", "#fffdf000");
    halo(cx, cy, 150, 200, "#fff8e248", "#fff8e200");
    rect(x, y + 22, w, 46, fade(0, y + 22, 0, y + 68, "#fffbee66", "#fffbee00"));
    rect(x, y + h - 68, w, 46, fade(0, y + h - 68, 0, y + h - 22, "#fffbee00", "#fffbee66"));
    // Ribs overhead leave a faint band at both bay ends.
    rect(x, y, 30, h, fade(x, 0, x + 30, 0, "#5a4a3826", "#5a4a3800"));
    rect(x + w - 30, y, 30, h, fade(x + w - 30, 0, x + w, 0, "#5a4a3800", "#5a4a3826"));
  });

  // Side floor, 4 m by 2.6 m: the top edge meets the walking zone and the bottom edge meets the wall.
  within(CELL.side, () => {
    const [x, y, w, h] = CELL.side;
    tiles(CELL.side, 64, 52, ["#d8ccb8", "#d3c6b1", "#dccfbb", "#cfc2ac"]);
    rect(x, y + h - 34, w, 34, fade(0, y + h - 34, 0, y + h, "#5a4a3800", "#5a4a3866"));
    rect(x, y + h - 80, w, 60, fade(0, y + h - 80, 0, y + h - 20, "#fff4d800", "#fff4d83c"));
    rect(x, y, 26, h, fade(x, 0, x + 26, 0, "#5a4a3830", "#5a4a3800"));
    rect(x + w - 26, y, 26, h, fade(x + w - 26, 0, x + w, 0, "#5a4a3800", "#5a4a3830"));
  });

  // Ceiling bay: metal panels, one luminous bar across the corridor and four downlights.
  within(CELL.ceil, () => {
    const [x, y, w, h] = CELL.ceil, cx = x + w / 2, cy = y + h / 2;
    rect(x, y, w, h, "#f1ebe0");
    for (let i = 0; i <= 4; i++) rect(x + i * 80 - 0.4, y, 0.8, h, "#cdc3b2");
    for (let j = 0; j <= 4; j++) rect(x, y + j * 104 - 0.4, w, 0.8, "#cdc3b2");
    rect(x, y, w, 56, fade(0, y, 0, y + 56, "#fffaf0d0", "#fffaf000"));
    rect(x, y + h - 56, w, 56, fade(0, y + h - 56, 0, y + h, "#fffaf000", "#fffaf0d0"));
    halo(cx, cy, 120, 210, "#fffbe8e0", "#fffbe800");
    rect(cx - 40, cy - 154, 80, 308, "#b9ae9c");
    rect(cx - 37, cy - 151, 74, 302, fade(cx - 37, 0, cx + 37, 0, "#fff6dc", "#fffdf4"));
    rect(cx - 30, cy - 151, 60, 302, "#fffef8");
    for (let j = 1; j < 5; j++) rect(cx - 37, cy - 151 + j * 60.4, 74, 1, "#e9dfc6");
    for (const dx of [-112, 112]) for (const dy of [-172, 172]) {
      halo(cx + dx, cy + dy, 20, 20, "#fff8dcd8", "#fff8dc00");
      disc(cx + dx, cy + dy, 6.5, "#a99f8e");
      disc(cx + dx, cy + dy, 5, "#fffdf2");
    }
    rect(x, y, 22, h, fade(x, 0, x + 22, 0, "#8a7c6840", "#8a7c6800"));
    rect(x + w - 22, y, 22, h, fade(x + w - 22, 0, x + w, 0, "#8a7c6800", "#8a7c6840"));
  });

  // Wall bay, 4 m by 3.36 m, floor at the bottom edge.
  within(CELL.wall, () => {
    const [x, y, w, h] = CELL.wall, s = h / H, at = (height: number) => y + h - height * s, cx = x + w / 2;
    rect(x, y, w, h, "#eee6d6");
    for (let i = 0; i < 3; i++) for (let j = 0; j < 2; j++) {
      const top = j ? at(H) : at(2.72), bottom = j ? at(2.72) : at(0.95);
      rect(x + i * w / 3, top, w / 3, bottom - top, pick(["#efe7d7", "#ebe2d0", "#f1eadb", "#e9dfcc"]));
    }
    veins(x, y, w, at(0.95) - y, 14);
    for (let i = 0; i <= 3; i++) rect(x + i * w / 3 - 0.4, y, 0.8, at(0.95) - y, "#c6baa3");
    rect(x, at(2.72) - 0.4, w, 0.8, "#c6baa3");
    // Wash from the slot at the head of the wall, and the lightbox spilling round its frame.
    rect(x, y, w, 96, fade(0, y, 0, y + 96, "#fffaeae0", "#fffaea00"));
    halo(cx, at(1.8), 150, 96, "#fff3d4a8", "#fff3d400");
    // Honed stone dado, brass trim and a bronze skirting.
    rect(x, at(0.95), w, at(0.15) - at(0.95), "#d9ccb5");
    for (let i = 0; i < 4; i++) rect(x + i * 80, at(0.95), 80, at(0.15) - at(0.95), pick(["#dccfb9", "#d6c8b0", "#dfd3be"]));
    veins(x, at(0.95), w, at(0.15) - at(0.95), 10);
    for (let i = 0; i <= 4; i++) rect(x + i * 80 - 0.4, at(0.95), 0.8, at(0.15) - at(0.95), "#b5a68d");
    rect(x, at(0.95) - 2.4, w, 2.4, "#c9a968");
    rect(x, at(0.95) - 2.4, w, 0.8, "#f0dca6");
    rect(x, at(0.95), w, 5, fade(0, at(0.95), 0, at(0.95) + 5, "#5a4a3850", "#5a4a3800"));
    rect(x, at(0.5), w, at(0.15) - at(0.5), fade(0, at(0.5), 0, at(0.15), "#5a4a3800", "#5a4a3848"));
    rect(x, at(0.15), w, y + h - at(0.15), "#6d6156");
    rect(x, at(0.15), w, 1.2, "#a39584");
    rect(x, y, 16, h, fade(x, 0, x + 16, 0, "#5a4a3840", "#5a4a3800"));
    rect(x + w - 16, y, 16, h, fade(x + w - 16, 0, x + w, 0, "#5a4a3800", "#5a4a3840"));
  });

  // Overhead identifiers. Names only: no arrows, numbers or distances.
  const sign = (cell: Rect, ja: string, en: string) => within(cell, () => {
    const [x, y, w, h] = cell;
    rect(x, y, w, h, fade(0, y, 0, y + h, "#25365a", "#182540"));
    rect(x, y + h - 3.5, w, 3.5, "#f2b441");
    rect(x, y, w, 1, "#4a5d86");
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#ffffff";
    ctx.font = `600 25px ${FONT}`;
    ctx.fillText(ja, x + w / 2, y + 19, w - 30);
    ctx.fillStyle = "#dce5f4";
    ctx.font = `500 13.5px ${FONT}`;
    ctx.fillText(en, x + w / 2, y + 39.5, w - 30);
  });
  sign(CELL.signOut, "サンシャインシティ", "Sunshine City");
  sign(CELL.signBack, "池袋駅", "Ikebukuro Sta.");

  // Walk pallets: grooves along the strip, pallet seams across it, pale edge lines. Static.
  within(CELL.pallet, () => {
    const [x, y, w, h] = CELL.pallet;
    rect(x, y, w, h, "#5b5853");
    for (let v = 0; v < h; v += 4) {
      rect(x, y + v, w, 1.5, "#3f3d39");
      rect(x, y + v + 1.5, w, 0.6, "#77736b");
    }
    for (let u = 0; u < w; u += 32) rect(x + u, y, 1.3, h, "#2f2d2a");
    rect(x, y, w, 7, "#d8bf63");
    rect(x, y + h - 7, w, 7, "#d8bf63");
    rect(x, y, w, h, fade(0, y, 0, y + h, "#00000030", "#ffffff18"));
  });
  // Landing plate: brushed steel, comb teeth at the right edge.
  within(CELL.comb, () => {
    const [x, y, w, h] = CELL.comb;
    rect(x, y, w, h, fade(x, 0, x + w, 0, "#cfcbc2", "#b3afa6"));
    for (let i = 0; i < 160; i++) rect(x + random() * w, y + random() * h, 8 + random() * 14, 0.4, "#ffffff40");
    for (let i = 0; i < 6; i++) for (let j = 0; j < 9; j++) disc(x + 10 + i * 11, y + 12 + j * 13, 1.5, "#8f8b83");
    rect(x + w - 16, y, 16, h, "#d7c069");
    for (let v = 0; v < h; v += 4) rect(x + w - 16, y + v, 16, 1.5, "#6b654c");
    rect(x, y, 1.2, h, "#77736b");
  });

  // Transparent cells: soft glow and balustrade glass.
  ctx.clearRect(...CELL.glow);
  halo(CELL.glow[0] + 64, CELL.glow[1] + 64, 62, 62, "#ffffffd8", "#ffffff00");
  ctx.clearRect(CELL.glass[0] - 3, CELL.glass[1] - 3, CELL.glass[2] + 6, CELL.glass[3] + 6);
  within(CELL.glass, () => {
    const [x, y, w, h] = CELL.glass;
    rect(x, y, w, h, "rgba(208,230,228,0.17)");
    ctx.fillStyle = "rgba(255,255,255,0.2)";
    for (const u of [10, 44]) {
      ctx.beginPath();
      ctx.moveTo(x + u + 26, y);
      ctx.lineTo(x + u + 38, y);
      ctx.lineTo(x + u + 8, y + h);
      ctx.lineTo(x + u - 4, y + h);
      ctx.fill();
    }
    rect(x, y, w, 5, "rgba(255,255,255,0.62)");
    rect(x, y + h - 26, w, 26, fade(0, y + h - 26, 0, y + h, "rgba(255,244,214,0)", "rgba(255,244,214,0.4)"));
    rect(x, y, 1.6, h, "rgba(150,160,160,0.85)");
    rect(x + w - 1.6, y, 1.6, h, "rgba(150,160,160,0.85)");
  });

  // Lightboxes: original abstract sun, sea, sky and city studies. No lettering.
  for (let i = 0; i < POSTERS; i++) {
    const cell = posterCell(i), [x, y, w, h] = cell, cx = x + w / 2, cy = y + h / 2;
    within(cell, () => {
      if (i === 0) {
        rect(x, y, w, h, fade(0, y, 0, y + h, "#ffd98a", "#ff9a5c"));
        const horizon = y + h * 0.66;
        halo(cx, horizon, 90, 80, "#fff6d0c0", "#fff6d000");
        [58, 46, 34].forEach((r, j) => disc(cx, horizon, r, ["#ffe9a8", "#fff2c4", "#fffbe6"][j]!));
        ["#2f6f9c", "#3d86b0", "#5aa3c4", "#3d86b0", "#2a6590", "#245a82"].forEach((sea, j) => {
          rect(x, horizon + j * 6.5, w, 6.6, sea);
          rect(cx - 22 + j * 3.5, horizon + j * 6.5 + 2, 44 - j * 7, 2.4, "#fff2c4");
        });
      } else if (i === 1) {
        rect(x, y, w, h, "#fff4d6");
        const ox = x + 26, oy = y + h - 14, rays = ["#f6a93b", "#ef6f4a", "#ffd66b", "#f28c5a"];
        for (let j = 0; j < 12; j++) {
          const a0 = -Math.PI * 0.62 + j * Math.PI * 0.058, a1 = a0 + Math.PI * (j % 2 ? 0.03 : 0.058);
          ctx.fillStyle = rays[j % 4]!;
          ctx.beginPath();
          ctx.moveTo(ox, oy);
          ctx.lineTo(ox + Math.cos(a0) * 260, oy + Math.sin(a0) * 260);
          ctx.lineTo(ox + Math.cos(a1) * 260, oy + Math.sin(a1) * 260);
          ctx.fill();
        }
        disc(ox, oy, 30, "#fff9e8");
        disc(ox, oy, 21, "#f6a93b");
        disc(ox, oy, 11, "#ffe9a8");
      } else if (i === 2) {
        rect(x, y, w, h, fade(0, y, 0, y + h, "#ffe2b8", "#f9a987"));
        halo(x + w * 0.72, y + h * 0.36, 46, 46, "#fffbe6d0", "#fffbe600");
        disc(x + w * 0.72, y + h * 0.36, 19, "#fff6d8");
        for (let j = 0; j < 9; j++) {
          const bw = 12 + random() * 9, bh = 20 + random() * 36;
          rect(x + 4 + j * 18, y + h - bh, bw, bh, pick(["#1f4e6b", "#2b6a86", "#163c56", "#3c87a0"]));
        }
        rect(x + w * 0.4, y + 14, 17, h - 14, "#12354d");
        rect(x + w * 0.4, y + 14, 4, h - 14, "#2b6a86");
        for (let j = 0; j < 46; j++) rect(x + 6 + random() * (w - 12), y + h - 4 - random() * 36, 1.6, 2.2, "#ffe9a8d0");
      } else if (i === 3) {
        rect(x, y, w, h, "#1d2f5c");
        for (let j = 0; j < 30; j++) disc(x + random() * w, y + random() * h * 0.5, 0.5 + random() * 0.8, "#fff4d0c0");
        ["#f15f4c", "#f79a3c", "#fdd45b", "#f7f1d8", "#6cc3c1", "#3a8fb7", "#1d2f5c"].forEach((arc, j) => disc(cx, y + h + 8, 98 - j * 12.5, arc));
      } else if (i === 4) {
        rect(x, y, w, h, fade(0, y, 0, y + h, "#e6f7f4", "#bfe6ea"));
        halo(x + w * 0.22, y + 26, 34, 34, "#ffe2a0c0", "#ffe2a000");
        disc(x + w * 0.22, y + 26, 13, "#ffc45a");
        ["#9ad6dc", "#6fc0cf", "#4aa6c0", "#2f8bb0", "#226f9a", "#185782"].forEach((wave, j) => {
          ctx.fillStyle = wave;
          ctx.beginPath();
          ctx.moveTo(x, y + h);
          for (let u = 0; u <= w; u += 6) ctx.lineTo(x + u, y + 38 + j * 11.5 + Math.sin(u / 17 + j * 1.3) * 5);
          ctx.lineTo(x + w, y + h);
          ctx.fill();
        });
      } else if (i === 5) {
        rect(x, y, w, h, "#fbf1dc");
        for (let a = 0; a < 12; a++) for (let b = 0; b < 7; b++) {
          const r = 1.6 + 5.2 * Math.max(0, 1 - Math.hypot(a - 8, b - 2.5) / 8);
          disc(x + 12 + a * 13.1, y + 11 + b * 13.8, r, (a + b) % 3 ? "#f08a3c" : "#e8553d");
        }
      } else if (i === 6) {
        rect(x, y, w, h, "#f7c948");
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(-0.6);
        for (let j = -8; j <= 8; j++) rect(j * 22, -150, 11, 300, j % 2 ? "#ef5d7a" : "#f4863d");
        ctx.restore();
        disc(cx + 10, cy, 35, "#fff6e0");
        disc(cx + 10, cy, 23, "#2d4f87");
        disc(cx + 10, cy, 9, "#f7c948");
      } else {
        rect(x, y, w, h, fade(0, y, 0, y + h, "#141d47", "#3a2f73"));
        for (let j = 0; j < 44; j++) disc(x + random() * w, y + random() * (h - 16), 0.4 + random() * 1.1, "#fff8dcd0");
        halo(cx, cy - 4, 58, 58, "#ffd98a50", "#ffd98a00");
        ctx.strokeStyle = "#ffd98a";
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.arc(cx, cy - 4, 28, 0, Math.PI * 2);
        ctx.stroke();
        ctx.strokeStyle = "#fff3cf";
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(cx, cy - 4, 39, 0, Math.PI * 2);
        ctx.stroke();
        rect(x, y + h - 14, w, 14, "#0e1433");
      }
      ctx.strokeStyle = "#fffdf5";
      ctx.lineWidth = 3;
      ctx.strokeRect(x + 1.5, y + 1.5, w - 3, h - 3);
    });
  }
}

/** The painted atlas, or a plain warm-white texture where there is no 2D canvas (tests, headless). */
function galleryAtlas(THREE: typeof Three, low: boolean): { texture: Three.Texture; painted: boolean } {
  const size = low ? 1024 : 2048;
  const canvas = typeof document === "undefined" ? null : document.createElement("canvas");
  if (canvas) canvas.width = canvas.height = size;
  const ctx = canvas && typeof canvas.getContext === "function" ? canvas.getContext("2d") : null;
  if (!canvas || !ctx) {
    const data = new Uint8Array(2 * 2 * 4);
    for (let i = 0; i < 4; i++) data.set([244, 238, 226, 255], i * 4);
    const texture = new THREE.DataTexture(data, 2, 2);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.needsUpdate = true;
    return { texture, painted: false };
  }
  let seed = 9601;
  ctx.setTransform(size / U, 0, 0, size / U, 0, 0);
  paintAtlas(ctx, () => (seed = seed * 16807 % 2147483647) / 2147483647);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = low ? 4 : 8;
  return { texture, painted: true };
}

/** Top, bottom, x and z face shades of a box. */
type Shades = readonly [top: number, bottom: number, x: number, z: number];
const SHADES: Shades = [1, 0.8, 0.92, 0.85];

function batch(THREE: typeof Three) {
  const position: number[] = [], color: number[] = [], uv: number[] = [], index: number[] = [];
  const tint = new THREE.Color();
  /**
   * a, b, c, d = bottom-left, bottom-right, top-right, top-left of the cell. The winding follows `normal`,
   * so every face is front-facing from the side it is meant to be seen from.
   */
  function quad(a: V, b: V, c: V, d: V, normal: V, tone: Tone, [x, y, w, h]: Rect = CELL.white, shade = 1): void {
    const i = position.length / 3;
    [a, b, c, d].forEach((p, k) => {
      position.push(p[0], p[1], p[2]);
      tint.set(typeof tone === "number" ? tone : tone[k]!).multiplyScalar(shade);
      color.push(tint.r, tint.g, tint.b);
    });
    const u0 = (x + 0.75) / U, u1 = (x + w - 0.75) / U, top = 1 - (y + 0.75) / U, bottom = 1 - (y + h - 0.75) / U;
    uv.push(u0, bottom, u1, bottom, u1, top, u0, top);
    const e = [b[0] - a[0], b[1] - a[1], b[2] - a[2]] as const, f = [d[0] - a[0], d[1] - a[1], d[2] - a[2]] as const;
    const facing = (e[1] * f[2] - e[2] * f[1]) * normal[0] + (e[2] * f[0] - e[0] * f[2]) * normal[1] + (e[0] * f[1] - e[1] * f[0]) * normal[2];
    if (facing >= 0) index.push(i, i + 1, i + 2, i, i + 2, i + 3);
    else index.push(i, i + 2, i + 1, i, i + 3, i + 2);
  }
  /** Axis-aligned box. `omit` lists faces to leave out: x, y, z for the low side and X, Y, Z for the high side. */
  function box(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, tone: number, omit = "", shades: Shades = SHADES): void {
    const has = (face: string) => !omit.includes(face);
    if (has("Y")) quad([x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1], [0, 1, 0], tone, CELL.white, shades[0]);
    if (has("y")) quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [0, -1, 0], tone, CELL.white, shades[1]);
    if (has("x")) quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0], tone, CELL.white, shades[2]);
    if (has("X")) quad([x1, y0, z0], [x1, y0, z1], [x1, y1, z1], [x1, y1, z0], [1, 0, 0], tone, CELL.white, shades[2]);
    if (has("z")) quad([x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [0, 0, -1], tone, CELL.white, shades[3]);
    if (has("Z")) quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1], tone, CELL.white, shades[3]);
  }
  function geometry(): Three.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(color, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(index);
    g.computeBoundingSphere();
    return g;
  }
  return { quad, box, geometry };
}

/**
 * The B1 gallery between the escalator turn (x < 0) and the west entrance (x > 96), both outside this piece.
 * Two draws: one opaque batch and one glass batch on a shared atlas.
 */
export function buildSunshineGallery(THREE: typeof Three, low: boolean): { root: Three.Group; dispose(): void } {
  const atlas = galleryAtlas(THREE, low);
  const solid = batch(THREE), clear = batch(THREE);
  const { quad, box } = solid;
  const bays = L / G.bay;
  const UP: V = [0, 1, 0], DOWN: V = [0, -1, 0];

  // Shell: floor, walls and ceiling, bay by bay, with a small tone drift so the bays do not read as stamped.
  for (let k = 0; k < bays; k++) {
    const x0 = k * G.bay, x1 = x0 + G.bay, drift = 1 - 0.035 * ((k * 7) % 4) / 3;
    quad([x0, 0, -C], [x1, 0, -C], [x1, 0, C], [x0, 0, C], UP, 0xffffff, CELL.floor, drift);
    quad([x0, H, -C], [x1, H, -C], [x1, H, C], [x0, H, C], DOWN, 0xffffff, CELL.ceil);
    for (const s of [-1, 1] as const) {
      quad([x0, 0, s * W], [x1, 0, s * W], [x1, 0, s * C], [x0, 0, s * C], UP, 0xffffff, CELL.side, drift);
      // The last bay on the left opens into Alpa before the west desk.
      if (s < 0 && k === bays-1) continue;
      quad([x0, 0, s * W], [x1, 0, s * W], [x1, H, s * W], [x0, H, s * W], [0, 0, -s], 0xffffff, CELL.wall, drift);

      // Lightbox: bronze frame proud of the wall and a lit face. Viewer's left is +x on the +z wall.
      const p0 = x0 + 0.8, p1 = x1 - 0.8, art = (k * 3 + (s > 0 ? 0 : 5)) % POSTERS;
      const zf = s * (W - 0.06);
      box(p0 - 0.05, p1 + 0.05, 1.0, 2.6, Math.min(zf, s * W), Math.max(zf, s * W), 0x4b4038, "zZ", [1.5, 0.7, 0.9, 1]);
      quad([p0 - 0.05, 1.0, zf], [p1 + 0.05, 1.0, zf], [p1 + 0.05, 2.6, zf], [p0 - 0.05, 2.6, zf], [0, 0, -s], 0x4b4038);
      const zp = s * (W - 0.08), [left, right] = s > 0 ? [p1, p0] : [p0, p1];
      quad([left, 1.05, zp], [right, 1.05, zp], [right, 2.55, zp], [left, 2.55, zp], [0, 0, -s], 0xffffff, posterCell(art));
      // Its colour on the polished floor at the foot of the wall.
      clear.quad([p0 - 0.3, 0.004, s * 4.32], [p1 + 0.3, 0.004, s * 4.32], [p1 + 0.3, 0.004, s * (W - 0.01)], [p0 - 0.3, 0.004, s * (W - 0.01)], UP, POSTER_TINT[art]!, CELL.glow, 0.9);
    }
  }

  // Side ceilings: a luminous cove over the edge of the walking zone, a wall-wash slot, soft falloff between.
  for (const s of [-1, 1] as const) {
    const strip = (za: number, zb: number, near: number, far: number) =>
      quad([0, H, s * za], [L, H, s * za], [L, H, s * zb], [0, H, s * zb], DOWN, [near, near, far, far]);
    strip(C, C + 0.16, 0xfffaee, 0xfffaee);
    strip(C + 0.16, 3.9, 0xf7f0e3, 0xdcd3c3);
    strip(3.9, W - 0.2, 0xdcd3c3, 0xf5eddd);
    strip(W - 0.2, W, 0xfffbf0, 0xfffbf0);
  }

  // Ceiling ribs and wall pilasters on the bay lines, including a frame at each open end.
  for (let k = 0; k <= bays; k++) {
    const x0 = Math.max(0, k * G.bay - 0.15), x1 = Math.min(L, k * G.bay + 0.15), xc = (x0 + x1) / 2;
    box(x0, x1, G.ribSoffit, H, -W, W, 0xe9dfce, "YzZ");
    box(xc - 0.03, xc + 0.03, G.ribSoffit - 0.015, G.ribSoffit, -C, C, 0xfff6de, "Y", [1, 1, 1, 1]);
    for (const s of [-1, 1] as const) {
      const zf = s * (W - 0.14);
      box(x0, x1, 0, G.ribSoffit, Math.min(zf, s * W), Math.max(zf, s * W), 0xd4c7b0, s > 0 ? "yYZ" : "yYz", [1, 1, 0.82, 1]);
      const zi = s * (W - 0.152);
      quad([x0, 0, zi], [x1, 0, zi], [x1, 0.15, zi], [x0, 0.15, zi], [0, 0, -s], 0x6d6156);
      quad([xc - 0.02, 0.15, zi], [xc + 0.02, 0.15, zi], [xc + 0.02, G.ribSoffit, zi], [xc - 0.02, G.ribSoffit, zi], [0, 0, -s], [0xb8975a, 0xb8975a, 0xe8d199, 0xe8d199]);
    }
  }

  // Illustrative moving-walk strips beside the walking zone. Static: no motion, arrows or operating claims.
  const [walkIn, walkOut] = G.walkZ, beltIn = walkIn + 0.18, beltOut = walkOut - 0.18;
  for (const s of [-1, 1] as const) for (const [r0, r1] of G.walkRuns) {
    const zs = (a: number, b: number) => [Math.min(s * a, s * b), Math.max(s * a, s * b)] as const;
    // Landing plates with the comb toward the pallets, then the pallet band.
    quad([r0, 0.012, s * beltIn], [r0 + 1, 0.012, s * beltIn], [r0 + 1, 0.012, s * beltOut], [r0, 0.012, s * beltOut], UP, 0xffffff, CELL.comb);
    quad([r1, 0.012, s * beltIn], [r1 - 1, 0.012, s * beltIn], [r1 - 1, 0.012, s * beltOut], [r1, 0.012, s * beltOut], UP, 0xffffff, CELL.comb);
    for (let x = r0 + 1; x < r1 - 1.001; x += 2) {
      quad([x, 0.012, s * beltIn], [x + 2, 0.012, s * beltIn], [x + 2, 0.012, s * beltOut], [x, 0.012, s * beltOut], UP, 0xffffff, CELL.pallet);
    }
    for (const [za, zb, aisle] of [[walkIn, beltIn, true], [beltOut, walkOut, false]] as const) {
      const [z0, z1] = zs(za, zb), zc = (z0 + z1) / 2;
      // Steel skirt, glass, rubber handrail.
      box(r0, r1, 0, 0.24, z0, z1, 0xbdb8ad, "y", [1.05, 1, 0.9, 0.82]);
      box(r0 + 0.7, r1 - 0.7, 0.9, 0.97, zc - 0.045, zc + 0.045, 0x2e2b29, "xX", [2.1, 0.8, 1, 1.25]);
      const panels = Math.round((r1 - r0 - 1.4) / 2), pitch = (r1 - r0 - 1.4) / panels;
      for (let i = 0; i < panels; i++) {
        const g0 = r0 + 0.7 + i * pitch;
        clear.quad([g0, 0.24, zc], [g0 + pitch, 0.24, zc], [g0 + pitch, 0.9, zc], [g0, 0.9, zc], [0, 0, -s], 0xffffff, CELL.glass);
      }
      // Newels: the handrail runs down to the skirt at both ends of a run.
      for (const [end, inner] of [[r0, r0 + 0.7], [r1, r1 - 0.7]] as const) {
        const out: V = [end < inner ? -1 : 1, 0, 0];
        for (const [z, n] of [[z0, -1], [z1, 1]] as const) {
          quad([end, 0.24, z], [inner, 0.24, z], [inner, 0.9, z], [end, 0.58, z], [0, 0, n], 0xbdb8ad, CELL.white, 0.84);
        }
        quad([end, 0.24, z0], [end, 0.24, z1], [end, 0.58, z1], [end, 0.58, z0], out, 0xbdb8ad, CELL.white, 0.9);
        quad([end, 0.58, zc - 0.045], [inner, 0.9, zc - 0.045], [inner, 0.9, zc + 0.045], [end, 0.58, zc + 0.045], UP, 0x2e2b29, CELL.white, 1.9);
        quad([end, 0.58, z0], [inner, 0.9, z0], [inner, 0.9, zc - 0.045], [end, 0.58, zc - 0.045], UP, 0xbdb8ad);
        quad([end, 0.58, zc + 0.045], [inner, 0.9, zc + 0.045], [inner, 0.9, z1], [end, 0.58, z1], UP, 0xbdb8ad);
      }
      if (aisle) {
        // Toe light along the aisle face, and its spill on the stone.
        const zl = s * (walkIn - 0.012);
        quad([r0 + 0.1, 0.025, zl], [r1 - 0.1, 0.025, zl], [r1 - 0.1, 0.055, zl], [r0 + 0.1, 0.055, zl], [0, 0, -s], 0xfff1cf);
        for (let x = r0; x < r1 - 0.001; x += 4) {
          clear.quad([x, 0.003, s * (C + 0.02)], [x + 4, 0.003, s * (C + 0.02)], [x + 4, 0.003, s * (walkIn + 0.2)], [x, 0.003, s * (walkIn + 0.2)], UP, 0xffe9b8, [CELL.glow[0] + 56, CELL.glow[1], 16, CELL.glow[3]], 0.75);
        }
      }
    }
  }

  // Middle bay between the runs: a stone bench with a lit plinth and two planters on each side.
  const [gap0, gap1] = [G.walkRuns[0][1], G.walkRuns[1][0]];
  for (const s of [-1, 1] as const) {
    const zs = (a: number, b: number) => [Math.min(s * a, s * b), Math.max(s * a, s * b)] as const;
    const bench = zs(3.3, 4.0), plinth = zs(3.42, 3.88), top = zs(3.25, 4.05);
    box(gap0 + 1.8, gap1 - 1.8, 0, 0.08, plinth[0], plinth[1], 0xfff0c8, "yY", [1, 1, 1, 1]);
    box(gap0 + 1.6, gap1 - 1.6, 0.08, 0.42, bench[0], bench[1], 0xcfc1aa, "Y", [1, 0.7, 0.88, 0.82]);
    box(gap0 + 1.55, gap1 - 1.55, 0.42, 0.47, top[0], top[1], 0xb98a5a, "", [1.12, 0.6, 0.85, 0.8]);
    clear.quad([gap0 + 1.2, 0.003, s * 2.95], [gap1 - 1.2, 0.003, s * 2.95], [gap1 - 1.2, 0.003, s * 4.35], [gap0 + 1.2, 0.003, s * 4.35], UP, 0xffe9b8, CELL.glow, 0.7);
    for (const [a, b] of [[gap0 + 0.3, gap0 + 1.2], [gap1 - 1.2, gap1 - 0.3]] as const) {
      const pot = zs(4.3, 5.0), leaf = [zs(4.34, 4.96), zs(4.4, 4.9), zs(4.47, 4.83)] as const;
      box(a, b, 0, 0.55, pot[0], pot[1], 0xbfb19b, "y", [0.6, 1, 0.9, 0.82]);
      box(a + 0.04, b - 0.04, 0.5, 0.74, leaf[0][0], leaf[0][1], 0x5f8a4f, "y", [1.05, 1, 0.84, 0.72]);
      box(a + 0.1, b - 0.1, 0.74, 0.92, leaf[1][0], leaf[1][1], 0x6f9c59, "y", [1.1, 1, 0.86, 0.76]);
      box(a + 0.17, b - 0.17, 0.92, 1.04, leaf[2][0], leaf[2][1], 0x84b068, "y", [1.15, 1, 0.9, 0.8]);
    }
  }

  // Overhead identifiers under two ribs. Sunshine City faces people walking toward the mall (+x);
  // 池袋駅 faces the way back. Soffit 2.68 m.
  for (const x of G.signX) {
    const h = G.signHalfWidth, y0 = G.signSoffit, y1 = G.ribSoffit;
    box(x - 0.06, x + 0.06, y0, y1, -h, h, 0x1a2742, "xXY", [1, 1.5, 1, 1]);
    quad([x - 0.06, y0, -h], [x - 0.06, y0, h], [x - 0.06, y1, h], [x - 0.06, y1, -h], [-1, 0, 0], 0xffffff, CELL.signOut);
    quad([x + 0.06, y0, h], [x + 0.06, y0, -h], [x + 0.06, y1, -h], [x + 0.06, y1, h], [1, 0, 0], 0xffffff, CELL.signBack);
  }

  const solidGeometry = solid.geometry(), clearGeometry = clear.geometry();
  const solidMaterial = new THREE.MeshBasicMaterial({ map: atlas.texture, vertexColors: true, toneMapped: false });
  const clearMaterial = new THREE.MeshBasicMaterial({
    map: atlas.texture, vertexColors: true, toneMapped: false, transparent: true, depthWrite: false,
    side: THREE.DoubleSide, opacity: atlas.painted ? 1 : 0.16, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });
  const shell = new THREE.Mesh(solidGeometry, solidMaterial);
  shell.name = "sunshine-gallery-shell";
  const glass = new THREE.Mesh(clearGeometry, clearMaterial);
  glass.name = "sunshine-gallery-glass";
  glass.renderOrder = 1;
  const root = new THREE.Group();
  root.name = "ikebukuro-sunshine-gallery";
  for (const mesh of [shell, glass]) {
    mesh.raycast = () => {};
    root.add(mesh);
  }
  // Plain data for whoever places the invisible physics; nothing here is a collider.
  root.userData = {
    visual_only: true,
    navigation_use: "NOT_FOR_ROUTING",
    schematic: true,
    local: {
      walkable: [{ x: [0, L], z: [-C, C], y: 0, slope: 0 }],
      walls: [
        { x: [0, L-G.bay], z: -W }, { x: [0, L], z: W },
        ...G.walkRuns.flatMap(([a, b]) => [{ x: [a, b], z: -walkIn }, { x: [a, b], z: walkIn }]),
      ],
      cameraBlockers: [
        { x: [0, L], y: H, z: [-W, W] },
        ...G.signX.map((x) => ({ x: [x - 0.15, x + 0.15], y: [G.signSoffit, H], z: [-G.signHalfWidth, G.signHalfWidth] })),
      ],
    },
  };
  return {
    root,
    dispose() {
      root.removeFromParent();
      solidGeometry.dispose();
      clearGeometry.dispose();
      solidMaterial.dispose();
      clearMaterial.dispose();
      atlas.texture.dispose();
    },
  };
}
