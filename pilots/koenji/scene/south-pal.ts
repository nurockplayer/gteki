// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { DEPTH, rng, shopfront, text, type Blocks, type Signs } from "../../../stations/shared/plateau-city/parts.ts";
import type { Drawing } from "../gteki/scene.ts";
import { lookJunction } from "./look-junction.ts";

const east = Math.PI / 2, white = 0xf5f3e9, steel = 0x899599, red = 0xc92135;

export function southPal(stage: Drawing, b: Blocks, signs: Signs) {
  const { floor, wall, put } = stage;
  const box = b.box.bind(b), random = rng(2712);
  // The crossing alone has walkable road. Join the cut ends of the square's rails.
  floor(-14.5, 0, 24.5, 5, 5.66);
  box(-14.5, -0.09, 25.5, 5, 0.16, 16, 0x585959, "stone");
  for (let i = 0; i < 6; i++) box(-12.5 - i * 0.8, -0.005, 24.5, 0.42, 0.01, 4.6, 0xeee9dc, "stone");
  for (const z of [21.68, 27.34]) for (const x of [-17, -14.5]) put("rail", x, 0, z, -east, 1, 2.5 / 3);

  // Pink granite in offset courses, with darker edge and transverse bands.
  function pave(x: number, z: number, length: number) {
    floor(x - length / 2, 0, z, length, 6);
    for (let j = 0; j < 20; j++) for (let i = 0; i < length * 2 + j % 2; i++) {
      const start = Math.max(0, i * 0.5 - (j % 2) * 0.25), end = Math.min(length, (i + 1) * 0.5 - (j % 2) * 0.25);
      const shade = j === 2 || j === 17 || i % 8 === 0 ? 0x997566 : random() < 0.5 ? 0xceaa93 : 0xd7b6a3;
      box(x - (start + end) / 2, -0.06, z - 2.85 + j * 0.3, end - start, 0.12, 0.3, shade, "paving");
    }
  }
  pave(-17, 24.5, 12);
  pave(-23, 30.5, 6);

  // Street side of the existing viaduct. Leave the deck and railway untouched.
  box(-23, 5.75, 18.2, 19.8, 0.66, 4.8, 0xb9b6ae, "stone");
  box(-23, 6.22, 20.44, 19.8, 0.48, 0.34, 0xdad9cf);
  for (const x of [-16.1, -22, -28.4]) {
    box(x, 5.15, 18.2, 1.2, 0.57, 4.8, 0xaaa9a2, "stone");
    b.rod(x, 2.43, 19.45, 0.51, 4.9, 0xc4c1b9, "stone");
    b.rod(x, 0.34, 19.45, 0.8, 0.84, 0x8c8982, "stone");
  }

  // Local -X runs down each roof. The welcome span has open triangular webs
  // between two chords. The narrower inner skylight turns south over the shops.
  function vault(length: number, span: number, welcome: boolean) {
    const step = span / 12, rise = welcome ? 1.05 : 1.45;
    const height = (z: number) => 5.15 + rise * (1 - (2 * z / span) ** 2);
    for (let i = -6; i < 6; i++) {
      const z = (i + 0.5) * step, y0 = height(i * step), y1 = height((i + 1) * step);
      const y = (y0 + y1) / 2, angle = -Math.atan2(y1 - y0, step), d = Math.hypot(step, y1 - y0);
      box(-length / 2, y, z, length, 0.055, d + 0.01, welcome ? 0xfff7dc : 0xe1f2f2, "glass", angle);
      box(-length / 2, y0 - 0.04, i * step, length, 0.085, 0.042, steel);
      for (let x = 0; x >= -length; x -= 1.5) {
        box(x, y - 0.08, z, 0.105, 0.14, d + 0.02, white, "paint", angle);
        if (!welcome) {
          // Red end frames: the gate side, and the south mouth where the roof stops.
          if (x === 0 || x === -length) box(x + (x ? -0.06 : 0.06), y - 0.35, z, 0.18, 0.56, d + 0.05, red, "paint", angle);
          continue;
        }
        box(x, y - 0.8, z, 0.08, 0.085, d + 0.02, white, "paint", angle);
        const dy = y1 - y0 + (i % 2 ? 0.72 : -0.72);
        box(x, y - 0.44, z, 0.055, 0.055, Math.hypot(step, dy), white, "paint", -Math.atan2(dy, step));
        if (x < 0 && i % 2 === 0) {
          box(x + 0.75, y0 - 0.8, i * step, 1.5, 0.064, 0.064, steel);
          box(x + 0.75, y0 - 0.44, i * step, 1.66, 0.045, 0.045, white, "paint", 0, 0, 0.447);
        }
      }
    }
    for (const s of [-1, 1]) {
      const run = welcome && s > 0 ? 6 : length; // open over the turn
      box(-run / 2, 4.71, s * span / 2, run, 0.94, 0.28, white);
      box(-run / 2, 4.24, s * span / 2, run, 0.06, 0.3, steel, "metal");
    }
  }
  b.at(-17, 0, 24.5, 0, () => vault(12, 6.6, true));
  b.at(-26, 0, 27.5, east, () => vault(18, 5.6, false));

  for (const z of [22, 27]) for (const x of [-17.5, -18.8]) {
    b.rod(x, 2.2, z, 0.145, 4.4, white, "paint");
    b.rod(x, 0.2, z, 0.22, 0.4, steel);
    b.rod(x, 4.25, z, 0.49, 0.1, white, "paint");
    b.rod(x, 4.18, z, 0.4, 0.05, 0xffefd0, "lit");
    box(x, 4.38, z, 0.16, 0.19, 1.7, white);
    b.ball(x + 0.145, 2.74, z, 0.08, 0.72, 0.34, red);
    wall(x, 2.2, z, 0.43, 4.4, 0.43);
  }
  box(-16.91, 5.76, 24.5, 0.1, 0.66, 2.68, white);
  if (typeof document !== "undefined") signs.add("PAL 商店街", 2.63, 0.62, -16.85, 5.76, 24.5, east, 200, (g, w, h) => {
    g.fillStyle = "#fff9e9"; g.fillRect(0, 0, w, h);
    text(g, "PAL 商店街", w / 2, h * 0.53, h * 0.84, "#c31526", "center", w * 0.95, 900);
  });

  // Frames face local +Z. Keep the shared displays and their trade labels paired.
  function bay(x: number, z: number, yaw: number, w: number, index: number, label: string, tone: number, blade = true) {
    const side = Math.sin(yaw), front = Math.cos(yaw), wide = Math.abs(front) > 0.5;
    const back = z > 45 ? 0.12 : 0.64, depth = DEPTH + back, offset = DEPTH - depth / 2;
    wall(x + side * offset, 2.5, z + front * offset, wide ? w : depth, 5, wide ? depth : w);
    if (typeof document !== "undefined") shopfront(b, signs, { x, y: 0, z, yaw, w }, index);
    b.at(x, 0, z, yaw, () => {
      const top = 5.45 + random() * 1.55, setback = random() * 0.28;
      box(0, top / 2 - 0.06, -back / 2, w, top + 0.12, back, tone, "wallTiles");
      box(0, (top + 3.05) / 2, 0.22 - setback, w, top - 3.05, 0.44, tone);
      const n = w > 4 ? 4 : 2, ww = (w - 0.46) / n;
      for (let j = 0; j < n; j++) {
        const u = (j - (n - 1) / 2) * ww;
        box(u, 3.97, 0.46 - setback, ww - 0.04, 1.18, 0.08, steel, "metal");
        box(u, 3.97, 0.51 - setback, ww - 0.12, 1.08, 0.03, random() > 0.7 ? 0xb59e75 : 0x45535a);
      }
      box(0, 3.19, 0.54, w, 0.21, 1.08, tone);
      box(0, 3.07, 0.92, w - 0.15, 0.04, 0.12, 0xffdfac, "lit");
      if (!blade) return;
      // Two-sided illuminated blades, suspended below each eave.
      const u = w * 0.32;
      box(u, 3.45, 0.98, 0.06, 0.08, 1.62, steel, "metal");
      for (const v of [1.17, 1.65]) b.rod(u, 3.18, v, 0.019, 0.52, steel);
      box(u, 2.57, 1.41, 0.12, 0.82, 0.68, 0x334343, "metal");
      for (const s of [-1, 1]) if (typeof document !== "undefined")
        signs.add("pal-" + label, 0.62, 0.76, u + s * 0.065, 2.57, 1.41, s * east, 160, (g, W, H) => {
          g.fillStyle = "#fff3d5"; g.fillRect(0, 0, W, H);
          g.fillStyle = "#b32434"; g.fillRect(0, 0, W, H * 0.1);
          text(g, label, W / 2, H * 0.55, H * 0.38, "#32211a", "center", W * 0.94, 800);
        });
    });
  }
  for (const [i, trade, label, tone] of [[0, 22, "喫茶", 0xb69a80], [1, 0, "本・文具", 0xdbcab7], [2, 16, "パン", 0xdfba92]] as const)
    bay(-19 - i * 4, 20.88, 0, 4, trade, label, tone);
  bay(-20, 28.12, Math.PI, 6, 12, "雑貨", 0xdfae79);
  bay(-17.63, 31, east, 4.8, 4, "古着", 0xb47750);
  bay(-29.62, 24.5, east, 6, 38, "軽食", 0xa4705d);
  // K4: the bookshop moved from the old end wall to the last bay on the west
  // side, so the street runs on south. Drawn here to keep the seeded sequence.
  bay(-29.62, 42.475, east, 6.05, 0, "本・文具", 0xc49979);
  for (const s of [-1, 1]) {
    const yaw = -s * east, x = -26 + s * 3.62;
    bay(x, s > 0 ? 29 : 31.9, yaw, 2.9, 4, "古着", 0x877869);
    bay(x, s > 0 ? 31.9 : 29, yaw, 2.9, s > 0 ? 16 : 22, s > 0 ? "パン" : "喫茶", 0xd1bd9c);
    const z = s > 0 ? 29.3 : 31.6, rack = -26 + s * 2.46;
    wall(rack, 0.74, z, 0.62, 1.48, 1.54);
    // scene.ts places the vintage rack model on the east side. Keep the eleven
    // draws of the boxes it replaces so the seeded sequence does not shift.
    if (s > 0) for (let j = 0; j < 11; j++) random();
    else b.at(rack, 0, z, yaw, () => {
      for (const end of [-0.72, 0.72]) {
        b.rod(end, 0.74, 0, 0.023, 1.48, steel);
        box(end, 0.06, 0, 0.08, 0.09, 0.58, steel, "metal");
      }
      b.rod(0, 1.48, 0, 0.023, 1.5, steel, "metal", 0, east);
      for (let j = 0; j < 11; j++) {
        const u = (j - 5) * 0.123, h = 0.56 + random() * 0.33;
        b.rod(u, 1.42, 0, 0.01, 0.14, steel);
        box(u, 1.35 - h / 2, 0, 0.089, h, 0.44, [0x374057, 0xad5c43, 0xe5c897, 0x47655f][j % 4]!, "paint", 0, 0.18);
      }
    });
    for (const v of [28.1, 31.1]) {
      const u = -26 + s * 2.18;
      box(u, 4.46, v, 1.38, 0.05, 0.05, steel, "metal");
      box(u, 3.86, v, 0.61, 1.18, 0.024, s > 0 ? red : 0x296265);
      for (const y of [3.4, 4.29]) box(u, y, v, 0.62, 0.052, 0.03, white);
    }
  }

  // K3: twelve more metres to the bookshop. Drawn last so the seeded sequence
  // of the stretch above does not shift.
  pave(-23, 36.5, 6);
  pave(-23, 42.5, 6);
  // No blade on the shop before the stair door: it would hide the record sign.
  bay(-22.38, 35.45, -east, 4.2, 4, "古着", 0x9c8a72, false);
  bay(-22.38, 42.975, -east, 5.05, 4, "洋服", 0xc7a98b);
  bay(-29.62, 36.4, east, 6.1, 12, "雑貨", 0xd9b98f);

  // Upstairs record shop between the two clothes shops. Local +X runs south and
  // +Z into the street. scene.ts stands the lightbox and hanging sign at -1 and
  // hangs the record case at 0.75. The glazed door stays shut: no upper floor.
  wall(-21.75, 2.5, 39, 2.5, 5, 2.9);
  wall(-23.15, 0.7, 38, 0.3, 1.4, 0.5);
  b.at(-23, 0, 39, -east, () => {
    const plaster = 0xd9cfbd, dark = 0x38322f, warm = 0xffd392;
    box(-1.05, 1.025, -0.1, 0.8, 2.05, 0.2, plaster);
    box(0.8, 1.025, -0.1, 1.3, 2.05, 0.2, plaster);
    box(0, 2.6, -0.1, 2.9, 1.1, 0.2, dark);
    box(0, 4.75, -0.1, 2.9, 3.2, 0.2, 0x9a8c7c, "wallTiles");
    for (const u of [-1.075, 1.075]) box(u, 3.15, -1.35, 0.75, 6.3, 2.3, 0x9a8c7c, "wallTiles");
    box(0, 4.2, -1.35, 1.4, 4.2, 2.3, 0x9a8c7c, "wallTiles");
    // Two upstairs windows with the lights on.
    for (const u of [-0.72, 0.72]) {
      box(u, 4.3, 0.01, 1.1, 1.3, 0.04, dark, "metal");
      box(u, 4.3, 0.03, 0.98, 1.18, 0.02, warm, "lit");
      box(u, 4.3, 0.045, 0.04, 1.18, 0.02, dark, "metal");
    }
    // Stairwell: eight risers climb away from the street toward a warm landing.
    for (const u of [-0.68, 0.18]) box(u, 1.05, -1.35, 0.06, 2.1, 2.3, 0xead2a6);
    box(-0.25, 2.07, -1.35, 0.8, 0.04, 2.3, 0xf3dcae);
    box(-0.25, 1.75, -2.48, 0.8, 0.62, 0.04, warm, "lit");
    box(-0.25, 0.005, -0.12, 0.8, 0.01, 0.24, 0x4a4541, "stone");
    for (let k = 0; k < 8; k++) {
      const rise = (k + 1) * 0.18, v = -0.37 - k * 0.26;
      box(-0.25, rise / 2, v, 0.8, rise, 0.26, k % 2 ? 0x8d7c69 : 0x7d6d5c, "stone");
      box(-0.25, rise + 0.006, v + 0.11, 0.8, 0.012, 0.04, 0xf0e2c4);
    }
    // Door frame, one glazed leaf and its push bar.
    for (const u of [-0.675, 0.175]) box(u, 1.025, -0.02, 0.05, 2.05, 0.1, dark, "metal");
    box(-0.25, 2.03, -0.02, 0.8, 0.05, 0.1, dark, "metal");
    box(-0.25, 1.0, -0.04, 0.8, 2.0, 0.02, 0xd8eef2, "glass");
    // Dark stiles and rails so the shut leaf reads before the stairs do.
    for (const u of [-0.61, 0.11]) box(u, 1.0, -0.04, 0.08, 2.0, 0.04, dark, "metal");
    for (const y of [0.11, 1.95]) box(-0.25, y, -0.04, 0.8, y < 1 ? 0.22 : 0.1, 0.04, dark, "metal");
    b.rod(0.02, 1.08, 0.02, 0.016, 0.5, steel);
    // Trade and floor over the stair door. Set toward the lightbox so the phone
    // minimap does not cover it from the door.
    box(-0.49, 2.21, 0.02, 0.86, 0.28, 0.04, steel, "metal");
    // Floor number under the hanging record sign, on both faces.
    box(-1, 2.262, 0.38, 0.086, 0.105, 0.24, dark, "metal");
    if (typeof document !== "undefined") {
      signs.add("pal-records-door", 0.84, 0.26, -0.49, 2.21, 0.042, 0, 400, (g, W, H) => {
        g.fillStyle = "#fff3d5"; g.fillRect(0, 0, W, H);
        g.fillStyle = "#b32434"; g.fillRect(W * 0.6, 0, W * 0.4, H);
        text(g, "レコード", W * 0.3, H * 0.53, H * 0.52, "#32211a", "center", W * 0.56, 900);
        text(g, "2F ↑", W * 0.8, H * 0.53, H * 0.58, "#fff9e9", "center", W * 0.36, 900);
      });
      for (const s of [-1, 1]) signs.add("pal-records-2f", 0.225, 0.09, -1 + s * 0.044, 2.262, 0.38, s * east, 400, (g, W, H) => {
        g.fillStyle = "#fff3d5"; g.fillRect(0, 0, W, H);
        text(g, "2F", W / 2, H * 0.54, H * 0.95, "#32211a", "center", W * 0.9, 900);
      });
    }
  });

  // K2: the side street opens left of the phone's first view. One more lightbox
  // of the blade family hangs from the truss frame before the turn, above the
  // ramen sign. Its far face points the same way for anyone looking back.
  box(-24.5, 5.31, 24.5, 0.06, 0.08, 0.9, steel, "metal");
  for (const z of [24.16, 24.84]) b.rod(-24.5, 4.45, z, 0.019, 1.64, steel);
  box(-24.5, 3.35, 24.5, 0.12, 0.56, 1.02, 0x334343, "metal");
  for (const s of [1, -1]) if (typeof document !== "undefined")
    signs.add("pal-turn-" + s, 0.96, 0.5, -24.5 + s * 0.065, 3.35, 24.5, s * east, 320, (g, W, H) => {
      g.fillStyle = "#fff3d5"; g.fillRect(0, 0, W, H);
      g.fillStyle = "#b32434"; g.fillRect(W * 0.62, 0, W * 0.38, H);
      text(g, "古着", W * 0.31, H * 0.54, H * 0.56, "#32211a", "center", W * 0.56, 900);
      // South is left from the gate and right from behind.
      const c = W * 0.81, m = H / 2, u = H * 0.26, d = -s;
      g.fillStyle = "#fff9e9"; g.beginPath();
      g.moveTo(c + d * u * 1.25, m);
      for (const e of [-1, 1]) for (const [a, v] of e < 0 ? [[0.1, 1], [0.1, 0.38], [-1.2, 0.38]] : [[-1.2, 0.38], [0.1, 0.38], [0.1, 1]])
        g.lineTo(c + d * u * a!, m + e * u * v!);
      g.fill();
    });
  // scene.ts stands a second vintage rack at the inner corner, flat against the
  // 雑貨 front and inside the gate posts' line.
  wall(-22.15, 0.74, 27.18, 1.54, 1.48, 0.62);

  lookJunction(stage, b, signs, bay);
}
