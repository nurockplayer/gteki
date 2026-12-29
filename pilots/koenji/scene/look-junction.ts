// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
// K4: the arcade roof ends at z = 45.5. An illustrative, compressed open-air
// crossing follows, then a short stretch of the uncovered street with an
// original corner café. Nothing here is surveyed, and the street stops well
// short of the next station.
import { rng, text, type Blocks, type Signs } from "../../../stations/shared/plateau-city/parts.ts";
import type { Drawing } from "../gteki/scene.ts";

const east = Math.PI / 2, white = 0xf5f3e9, steel = 0x899599, red = 0xc92135;
const dark = 0x38322f, wood = 0x6b4a33, plaster = 0xe9dfcd, oak = 0xb98550, green = 0x2f5a4a, warm = 0xffd392;
type Bay = (x: number, z: number, yaw: number, w: number, index: number, label: string, tone: number, blade?: boolean) => void;

export function lookJunction({ floor, wall, put }: Drawing, b: Blocks, signs: Signs, bay: Bay) {
  const box = b.box.bind(b), random = rng(2714), canvas = typeof document !== "undefined";

  // South mouth of the arcade: portal posts close the cut shopfront ends, and
  // the name board faces the open street so the roof reads from the café.
  for (const x of [-29.2, -22.8]) {
    box(x, 2.6, 45.62, 0.7, 5.2, 0.24, white);
    box(x, 0.2, 45.62, 0.76, 0.4, 0.3, steel, "metal");
    wall(x, 2.6, 45.62, 0.7, 5.2, 0.24);
  }
  box(-26, 5.12, 45.6, 5.7, 0.12, 0.12, white);
  box(-26, 5.55, 45.6, 2.68, 0.66, 0.1, white);
  if (canvas) signs.add("PAL 商店街 南", 2.63, 0.62, -26, 5.55, 45.66, 0, 200, (g, w, h) => {
    g.fillStyle = "#fff9e9"; g.fillRect(0, 0, w, h);
    text(g, "PAL 商店街", w / 2, h * 0.53, h * 0.84, "#c31526", "center", w * 0.95, 900);
  });

  // Ground: a dark granite band under the last truss, asphalt for the cross
  // street, then grey-beige pavers with a brick centre course going south.
  floor(-26, 0, 48.3, 15, 5.6);
  floor(-26, 0, 56.1, 5, 10);
  box(-26, -0.06, 45.8, 6, 0.12, 0.6, 0x6f5b52, "stone");
  box(-26, -0.09, 48.6, 27.4, 0.16, 5, 0x2f3134, "paint");
  for (const z of [46.25, 50.95]) for (const x of [-34.6, -17.4])
    box(x, -0.005, z, 10.2, 0.01, 0.12, 0xeee9dc, "stone");
  b.rod(-24.9, -0.004, 49.4, 0.3, 0.012, 0x232527, "paint");
  for (let j = 0; j < 73; j++) for (let i = 0; i < 10 + j % 2; i++) {
    const start = Math.max(0, i * 0.5 - (j % 2) * 0.25), end = Math.min(5, (i + 1) * 0.5 - (j % 2) * 0.25);
    const x = -28.5 + (start + end) / 2;
    const shade = Math.abs(x + 26) < 0.3 ? 0x9b6f5c : random() < 0.5 ? 0xbab3a7 : 0xc8c1b4;
    box(x, -0.06, 51.25 + j * 0.3, end - start, 0.12, 0.3, shade, "paving");
  }

  // Flank walls behind the thin arcade fronts, with lit upper windows.
  function sideWall(x0: number, x1: number, face: number, facing: number, tone: number) {
    const x = (x0 + x1) / 2, w = x1 - x0;
    box(x, 3.6, face - facing * 0.3, w, 7.2, 0.6, tone, "wallTiles");
    wall(x, 3.6, face - facing * 0.3, w, 7.2, 0.6);
    for (let u = x0 + 1.5; u < x1 - 0.8; u += 2.6) {
      box(u, 4.6, face + facing * 0.01, 1.1, 1.3, 0.04, dark, "metal");
      box(u, 4.6, face + facing * 0.03, 0.98, 1.18, 0.02, random() > 0.6 ? warm : 0x45535a, random() > 0.6 ? "lit" : "paint");
    }
  }
  // Corner shop window: lit back, three garments or goods, glass and a frame.
  function display(x: number, face: number, facing: number, w: number, goods: readonly number[]) {
    box(x, 1.6, face + facing * 0.02, w, 1.8, 0.04, 0xf1ead9, "lit");
    for (const [k, color] of goods.entries())
      box(x + (k - (goods.length - 1) / 2) * w / goods.length, 1.45, face + facing * 0.08, 0.42, 0.9, 0.08, color);
    box(x, 1.6, face + facing * 0.14, w, 1.8, 0.03, 0xd8eef2, "glass");
    for (const y of [0.66, 2.54]) box(x, y, face + facing * 0.1, w + 0.12, 0.08, 0.2, dark, "metal");
    for (const s of [-1, 1]) box(x + s * (w / 2 + 0.03), 1.6, face + facing * 0.1, 0.06, 1.96, 0.2, dark, "metal");
  }
  sideWall(-39.7, -29.7, 46.1, 1, 0xc49979);
  sideWall(-22.3, -12.3, 46.1, 1, 0xc7a98b);
  display(-20.6, 46.1, 1, 2.8, [0x374057, 0xad5c43, 0xe5c897, 0x47655f]);
  sideWall(-39.7, -29.2, 51.1, -1, 0xd9c2a0);
  display(-31, 51.1, -1, 2.6, [0x8fb1b8, 0xd7b58b, 0xb16e6a]);
  sideWall(-16.5, -12.3, 51.1, -1, 0xa59480);

  // The side streets and the way south are not open yet: planters close them.
  for (let k = 0; k < 4; k++) {
    put("planter", -27.875 + k * 1.25, 0, 61.35);
    for (const x of [-33.75, -18.25]) put("planter", x, 0, 46.725 + k * 1.25, east);
  }
  wall(-26, 0.6, 61.35, 5, 1.2, 0.5);
  for (const x of [-33.5, -18.5]) wall(x, 0.6, 48.6, 0.5, 1.2, 5);

  // Uncovered shops. The street is a metre narrower than the arcade.
  bay(-29.12, 54.1, east, 6, 12, "雑貨", 0xd9c2a0);
  bay(-29.12, 60.1, east, 6, 16, "パン", 0xdfba92);
  bay(-29.12, 66.1, east, 6, 4, "洋服", 0xb9a48c);
  bay(-22.88, 61.1, -east, 6, 38, "軽食", 0xa4705d);
  bay(-22.88, 67.1, -east, 6, 4, "古着", 0x877869);
  box(-26, 3.6, 73.4, 12, 7.2, 0.6, 0xb7a892, "wallTiles");
  bay(-26, 73.1, Math.PI, 5, 12, "雑貨", 0xb7a892, false);

  cafe();

  // Original corner café, x -23.5..-16.5 and z 51.1..58.1. Glazed toward the
  // crossing and the street, door on the street side, counter along the back.
  function cafe() {
    for (const [x, z, w, d] of [
      [-23.4, 53.2, 0.2, 4.2], [-23.4, 57.4, 0.2, 1.4], [-20, 51.2, 7, 0.2], [-16.6, 54.6, 0.2, 7], [-20, 58, 7, 0.2],
    ] as const) wall(x, 1.5, z, w, 3, d);
    floor(-20, 0, 54.6, 6.6, 6.6);
    floor(-23.4, 0, 56, 0.4, 1.4);
    box(-20, 5.1, 54.6, 7, 4.2, 7, 0xb9a48c, "wallTiles");
    box(-20, 2.98, 54.6, 6.6, 0.04, 6.6, 0xf3ead8);
    for (let j = 0; j < 22; j++) box(-20, -0.03, 51.45 + j * 0.3, 6.6, 0.06, 0.3, j % 2 ? 0x9c7350 : 0xa97f5a);
    box(-23.4, -0.03, 56, 0.24, 0.07, 1.4, 0x4a4541, "stone");
    box(-16.6, 1.5, 54.6, 0.2, 3, 7, plaster);
    box(-20, 1.5, 58, 7, 3, 0.2, plaster);
    for (const u of [52.4, 54.6, 56.8]) {
      box(-23.52, 4.6, u, 0.04, 1.3, 1.1, dark, "metal");
      box(-23.54, 4.6, u, 0.02, 1.18, 0.98, 0x45535a);
      box(u - 74.6, 4.6, 51.08, 1.1, 1.3, 0.04, dark, "metal");
      box(u - 74.6, 4.6, 51.06, 0.98, 1.18, 0.02, u > 56 ? warm : 0x45535a, u > 56 ? "lit" : "paint");
    }

    // Street face: window, open doorway, menu wall.
    box(-23.4, 0.35, 53.3, 0.2, 0.7, 4, wood);
    box(-23.4, 1.6, 53.3, 0.05, 1.8, 4, 0xd8eef2, "glass");
    for (const z of [52.63, 53.97]) box(-23.4, 1.6, z, 0.08, 1.8, 0.06, dark, "metal");
    box(-23.4, 2.75, 54.6, 0.2, 0.5, 7, dark);
    box(-23.4, 1.5, 51.2, 0.24, 3, 0.24, dark);
    for (const z of [55.3, 56.7]) box(-23.42, 1.25, z, 0.26, 2.5, 0.12, oak);
    box(-23.42, 2.44, 56, 0.26, 0.12, 1.4, oak);
    box(-24.05, 0.006, 56, 0.8, 0.012, 1.2, green);
    box(-23.4, 1.25, 57.4, 0.2, 2.5, 1.3, plaster);
    // The leaf stands open inside, a little off the menu wall so its glass shows.
    box(-22.87, 1.2, 56.58, 1, 2.3, 0.05, oak, "paint", 0, 0.3);
    box(-22.87, 1.45, 56.58, 0.7, 1.3, 0.06, 0xd8eef2, "glass", 0, 0.3);
    wall(-22.85, 1.2, 56.78, 1, 2.4, 0.12);
    // Crossing face.
    box(-20.9, 0.35, 51.2, 4.8, 0.7, 0.2, wood);
    box(-20.9, 1.6, 51.2, 4.8, 1.8, 0.05, 0xd8eef2, "glass");
    for (const x of [-21.7, -20.1]) box(x, 1.6, 51.2, 0.06, 1.8, 0.08, dark, "metal");
    box(-17.5, 1.25, 51.2, 2, 2.5, 0.2, plaster);
    box(-20, 2.75, 51.2, 7, 0.5, 0.2, dark);
    // Awnings and the trade boards above them.
    box(-23.95, 2.72, 54, 1, 0.08, 5.6, green);
    box(-24.43, 2.6, 54, 0.04, 0.26, 5.6, green);
    box(-20.9, 2.72, 50.7, 5.2, 0.08, 0.9, green);
    box(-20.9, 2.6, 50.27, 5.2, 0.26, 0.04, green);
    box(-23.53, 3.5, 54, 0.06, 0.7, 3.4, dark, "metal");
    box(-20.9, 3.5, 51.07, 3.4, 0.7, 0.06, dark, "metal");
    // Cup with a handle and two wisps of steam.
    function cup(g: CanvasRenderingContext2D, c: number, m: number, r: number, color: string) {
      g.fillStyle = color; g.fillRect(c - r, m - r * 0.7, r * 2, r * 1.6);
      g.lineWidth = r * 0.3; g.strokeStyle = color;
      g.beginPath(); g.arc(c + r * 1.15, m, r * 0.5, -Math.PI / 2, Math.PI / 2); g.stroke();
      for (const e of [-0.4, 0.4]) { g.beginPath(); g.moveTo(c + e * r, m - r * 0.95); g.lineTo(c + e * r + r * 0.2, m - r * 1.7); g.stroke(); }
    }
    function board(g: CanvasRenderingContext2D, W: number, H: number) {
      g.fillStyle = "#f6ecd8"; g.fillRect(0, 0, W, H);
      cup(g, H * 0.6, H * 0.58, H * 0.2, "#5b3a26");
      text(g, "珈琲と焼菓子", W * 0.6, H * 0.4, H * 0.42, "#32211a", "center", W * 0.7, 900);
      text(g, "COFFEE & BAKES", W * 0.6, H * 0.78, H * 0.2, "#2f5a4a", "center", W * 0.7, 700);
    }
    if (canvas) {
      signs.add("look-cafe", 3.3, 0.62, -23.57, 3.5, 54, -east, 200, board);
      signs.add("look-cafe", 3.3, 0.62, -20.9, 3.5, 51.03, Math.PI, 200, board);
      for (const [x, z, yaw] of [[-23.51, 57.4, -east], [-16.71, 55.9, -east]] as const)
        signs.add("look-cafe-menu", 1.1, 1.3, x, 1.55, z, yaw, 240, (g, W, H) => {
          g.fillStyle = "#2b3330"; g.fillRect(0, 0, W, H);
          text(g, "MENU", W / 2, H * 0.12, H * 0.11, "#f6ecd8", "center", W * 0.8, 800);
          for (const [k, row] of ["ブレンド 480", "カフェラテ 560", "紅茶 500", "スコーン 380", "チーズケーキ 520"].entries())
            text(g, row, W * 0.1, H * (0.3 + k * 0.14), H * 0.085, "#f6ecd8", "left", W * 0.82, 600);
        });
    }

    // Blade of the arcade's hanging family. It faces the roof end, where both
    // trade boards are edge-on or too high to read, and hangs far enough down
    // the street to stay below the top bar there.
    box(-24.6, 3.42, 53.6, 2.2, 0.08, 0.06, steel, "metal");
    for (const x of [-25.4, -24.8]) b.rod(x, 3.3, 53.6, 0.019, 0.24, steel);
    box(-25.1, 2.68, 53.6, 1.06, 1.06, 0.12, 0x334343, "metal");
    if (canvas) for (const s of [-1, 1])
      signs.add("look-cafe-blade", 1, 1, -25.1, 2.68, 53.6 + s * 0.065, s < 0 ? Math.PI : 0, 320, (g, W, H) => {
        g.fillStyle = "#fff3d5"; g.fillRect(0, 0, W, H);
        g.fillStyle = "#2f5a4a"; g.fillRect(0, 0, W, H * 0.34);
        cup(g, W * 0.47, H * 0.2, H * 0.1, "#fff3d5");
        text(g, "珈琲", W / 2, H * 0.56, H * 0.4, "#32211a", "center", W * 0.92, 900);
        text(g, "と焼菓子", W / 2, H * 0.86, H * 0.21, "#32211a", "center", W * 0.92, 900);
      });

    // Counter with a cake case and machine, shelves and three pendants.
    box(-18.9, 0.5, 55.9, 0.8, 1, 3.4, wood);
    box(-18.95, 1.02, 55.9, 0.95, 0.05, 3.5, 0xd9c7a8, "stone");
    wall(-18.9, 0.55, 55.9, 0.9, 1.1, 3.4);
    box(-18.8, 1.28, 57, 0.5, 0.46, 0.7, 0xb7bcc0, "metal");
    box(-18.8, 1.53, 57, 0.4, 0.05, 0.6, dark, "metal");
    box(-18.95, 1.25, 55.1, 0.6, 0.4, 1, 0xd8eef2, "glass");
    for (const [k, color] of [0xf4e3c8, 0xc6663f, 0x7b4a2b, 0xf0d9a8].entries())
      box(-18.95, 1.1, 54.77 + k * 0.22, 0.4, 0.1, 0.16, color);
    box(-18.9, 1.13, 56.1, 0.3, 0.16, 0.34, dark, "metal");
    for (const y of [1.5, 1.95]) {
      box(-16.86, y, 55.9, 0.3, 0.04, 3.2, wood);
      if (y < 1.6) for (let k = 0; k < 9; k++) b.rod(-16.86, y + 0.08, 54.5 + k * 0.35, 0.045, 0.11, k % 3 ? 0xf3ead8 : 0x8fb1b8, "paint");
    }
    for (const z of [54.7, 55.9, 57.1]) {
      b.rod(-18.95, 2.55, z, 0.008, 0.86, dark);
      b.ball(-18.95, 2.05, z, 0.28, 0.22, 0.28, warm, "lit");
    }
    // Window bar toward the arcade, with the middle left free to stand at.
    box(-20.9, 1, 51.55, 4.4, 0.05, 0.42, 0x8a5a3a);
    box(-20.9, 0.5, 51.4, 4.4, 1, 0.06, wood);
    wall(-20.9, 0.5, 51.54, 4.4, 1, 0.48);
    for (const x of [-22.5, -19.3]) {
      b.rod(x, 0.33, 52, 0.02, 0.66, steel);
      b.rod(x, 0.03, 52, 0.16, 0.03, steel);
      b.rod(x, 0.68, 52, 0.17, 0.05, 0x8a5a3a, "paint");
      wall(x, 0.35, 52, 0.36, 0.7, 0.36);
    }
    b.rod(-20.3, 1.07, 51.55, 0.04, 0.09, 0xf3ead8, "paint");
    // Table for two at the street window; the lane to the bar passes it.
    b.rod(-22.7, 0.36, 53.2, 0.03, 0.72, steel);
    b.rod(-22.7, 0.02, 53.2, 0.2, 0.03, steel);
    box(-22.7, 0.74, 53.2, 0.7, 0.04, 0.7, 0x8a5a3a);
    for (const s of [-1, 1]) {
      box(-22.7, 0.44, 53.2 + s * 0.68, 0.4, 0.04, 0.4, wood);
      box(-22.7, 0.66, 53.2 + s * 0.87, 0.4, 0.44, 0.03, wood);
      for (const u of [-0.17, 0.17]) for (const v of [0.51, 0.85]) b.rod(-22.7 + u, 0.22, 53.2 + s * v, 0.015, 0.44, dark);
    }
    wall(-22.7, 0.45, 53.2, 0.8, 0.9, 1.9);
    // Plant in the back corner.
    b.rod(-17.2, 0.22, 57.4, 0.2, 0.44, 0xb16e4a, "paint");
    b.ball(-17.2, 0.95, 57.4, 0.8, 1.1, 0.8, 0x587b3f, "leaf");
    wall(-17.2, 0.5, 57.4, 0.5, 1, 0.5);
  }
}
