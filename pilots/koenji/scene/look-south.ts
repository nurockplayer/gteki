// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
// Compressed LOOK street. The old corner café and its north-facing sign stay in look-junction.
import { rng, shopfront, text, tree, type Blocks, type Signs } from "../../../stations/shared/plateau-city/parts.ts";
import type { Drawing } from "../gteki/scene.ts";

const east = Math.PI / 2, iron = 0x2c3235, brass = 0xc99d57, porcelain = 0xefe8d7, glow = 0xffebbe;
const timber = 0x714937, glass = 0x526474, berry = 0xa83456, teal = 0x24655f, stone = 0xa39483;
const bricks = [0x995f51, 0x9e6456, 0xa86f5e, 0x925849, 0x9e6358];

export function lookSouth({ floor, wall, put }: Pick<Drawing, "floor" | "wall" | "put">, b: Blocks, signs: Signs) {
  const box = b.box.bind(b), rod = b.rod.bind(b), random = rng(2718);
  const canvas = typeof document !== "undefined";
  // The visible K4 stone courses already extend through z=73. Their floor ends at z=61.1.
  floor(-26, 0, 86.55, 5, 50.9);
  for (const s of [-1, 1]) put("planter", -26 + s * 2.055, 0, 61.35, east);
  // Pairs of warm brick pavers turn through a quarter turn every half-course.
  for (let j = 0; j < 52; j++) {
    const z = 73.3 + j * 0.6;
    for (let i = 0; i < 6; i++) {
      const x = -27.5 + i * 0.6, cross = (i + j) % 2;
      for (const d of [-0.15, 0.15]) {
        const color = bricks[Math.floor(random() * bricks.length)]!;
        box(x + (cross ? d : 0), -0.055, z + (cross ? 0 : d), cross ? 0.3 : 0.6, 0.11, cross ? 0.6 : 0.3, color, "paving");
      }
    }
    for (const s of [-1, 1]) {
      box(-26 + s * 1.851, -0.055, z, 0.102, 0.11, 0.6, 0xd9c7a9, "stone");
      box(-26 + s * 2.201, -0.055, z, 0.598, 0.11, 0.6, j % 3 ? stone : 0x978c7f, "paving");
    }
  }

  // The east side opens onto a short side lane between a confectioner and a bookseller.
  floor(-20.9, 0, 85.3, 5.2, 4.2);
  box(-20.9, -0.055, 85.3, 5.2, 0.11, 4.2, 0x756e66, "stone");
  for (const z of [83.38, 87.22]) box(-20.9, -0.009, z, 5.2, 0.02, 0.086, porcelain);
  for (const z of [83.13, 87.47]) {
    wall(-20.9, 1.5, z, 5.2, 3, 0.14);
    box(-20.9, 1.54, z, 5.2, 3.08, 0.14, 0xc0b39f, "wallTiles");
    box(-20.8, 1.56, z, 2.54, 1.36, 0.19, glass);
    for (const x of [-22.05, -21.22, -20.39, -19.56]) box(x, 1.56, z, 0.055, 1.36, 0.23, porcelain, "metal");
  }
  for (let i = -1; i <= 1; i++) put("planter", -18.62, 0, 85.3 + 1.24 * i, east);
  wall(-18.36, 0.58, 85.3, 0.12, 1.16, 4.2);
  tree(b, -17.52, 0, 85.3, random);
  box(-16, -0.12, 85.3, 4.6, 0.2, 4.2, stone, "paving");

  // Independently chosen shopfront seeds. The side walls close the cut ends of the lane.
  for (const [a, end, index, height, tone, trim] of [
    [70.1, 74.6, 12, 6.42, 0xe4c494, teal], [74.6, 79.65, 18, 7.11, 0xbb9c87, 0x9b483b],
    [79.65, 83.2, 1, 5.96, 0xe3dad1, timber], [87.4, 91.9, 0, 7.4, 0xd3ba98, 0x274866],
    [91.9, 96.6, 4, 6.34, 0x9c775b, iron], [96.6, 100.55, 16, 6.89, 0xf1dbbb, 0xa65034],
    [100.55, 104.2, 3, 7.58, 0xbca08b, teal],
  ] as const) {
    const z = (a + end) / 2, w = end - a;
    wall(-23.11, 1.53, z, 0.78, 3.06, w);
    if (canvas) shopfront(b, signs, { x: -22.88, y: 0, z, yaw: -east, w }, index);
    box(-20.59, height / 2, z, 4.58, height, w, tone, "wallTiles");
    box(-23.1, (height + 3.06) / 2, z, 0.44, height - 3.06, w, tone);
    box(-23.4, 3.19, z, 0.78, 0.24, w, trim);
    box(-23.64, 3.05, z, 0.095, 0.038, w - 0.26, glow, "lit");
    for (const s of [-1, 1]) {
      const u = z + s * w * 0.22;
      box(-23.36, 4.56, u, 0.087, 1.41, w * 0.36, iron, "metal");
      box(-23.41, 4.56, u, 0.036, 1.29, w * 0.36 - 0.12, index % 3 ? glass : 0xa09682);
      box(-23.442, 4.56, u, 0.032, 1.29, 0.041, porcelain, "metal");
    }
    if (height > 6.5) {
      box(-23.55, 3.88, z, 0.51, 0.092, w - 0.49, porcelain);
      for (let i = -6; i <= 6; i++) box(-23.78, 4.25, z + i * (w - 0.64) / 12, 0.034, 0.74, 0.034, iron, "metal");
      box(-23.78, 4.62, z, 0.05, 0.045, w - 0.56, iron, "metal");
    }
  }
  // At z=78 the PLATEAU wall lies only 24 cm behind the kerb. Use shallow
  // shop windows on this side and vary the lintels, awnings and upstairs windows.
  wall(-28.495, 1.6, 86.65, 0.28, 3.2, 35.1);
  for (const [a, end, name, tone, trim, closed] of [
    [69.1, 73.3, "くつ修理", 0xbaa991, timber, true], [73.3, 78.9, "布と糸", 0xd9c9ae, 0x344f6a, false],
    [78.9, 83.2, "写真室", 0xb8c0b7, iron, true], [83.2, 87.4, "花と鉢", 0xdfba8f, teal, false],
    [87.4, 93.2, "小さな古書店", 0xb19a84, 0x814335, false], [93.2, 99.1, "仕立て", 0xc8c3ad, timber, true],
    [99.1, 104.2, "うつわ", 0xdeceb3, 0x414559, false],
  ] as const) {
    const w = end - a, h = 5.62 + random() * 1.32;
    b.at(-28.62, 0, (a + end) / 2, east, () => {
      box(0, h / 2, 0, w, h, 0.094, tone, "wallTiles");
      box(0, 1.142, 0.059, w - 0.2, 2.284, 0.022, closed ? 0x918e82 : 0xe9d9b6, closed ? "metal" : "lit");
      for (const s of [-1, 1]) {
        box(s * (w / 2 - 0.082), 1.44, 0.132, 0.164, 2.88, 0.25, trim);
        box(s * w * 0.205, 4.28, 0.082, w * 0.35, 1.38, 0.083, glass);
        box(s * w * 0.205, 4.28, 0.129, 0.046, 1.38, 0.032, iron, "metal");
      }
      box(0, 3.54, 0.164, w * 0.83, 0.085, 0.193, trim);
      if (closed) {
        for (let j = 0; j < 17; j++) box(0, 0.09 + j * 0.13, 0.088, w - 0.32, 0.018, 0.042, 0xb6b2a4, "metal");
        box(0, 0.069, 0.121, w - 0.32, 0.118, 0.043, iron);
      } else {
        box(0, 0.294, 0.137, w - 0.31, 0.588, 0.181, trim);
        for (const y of [0.618, 1.153, 1.688]) {
          box(0, y, 0.153, w - 0.26, 0.044, 0.195, timber);
          for (let k = 0; k < 11; k++) {
            const x = (k - 5) * (w - 0.75) / 10, height = 0.132 + random() * 0.223;
            const color = [berry, porcelain, teal, brass, glass][(k + Math.floor(10 * y)) % 5]!;
            if (name === "花と鉢" || name === "うつわ") {
              rod(x, y + height * 0.31 + 0.023, 0.144, 0.086, height * 0.62, color, "paint");
              rod(x, y + height * 0.62 + 0.024, 0.144, 0.094, 0.024, color, "paint");
              if (name === "花と鉢") b.ball(x, y + height * 0.62 + 0.115, 0.15, 0.178, 0.233, 0.15, 0x54704c, "leaf");
            } else {
              box(x, y + 0.022 + height / 2, 0.147, 0.185, height, 0.119, color);
              box(x, y + 0.074, 0.211, 0.145, 0.021, 0.011, porcelain);
            }
          }
        }
        box(0, 1.397, 0.238, w - 0.32, 1.606, 0.016, 0xcedeef, "glass");
        for (const u of [-1, 0, 1]) box(u * w * 0.239, 1.403, 0.25, 0.041, 1.65, 0.039, iron, "metal");
      }
      box(0, 2.567, 0.139, w, 0.62, 0.194, trim);
      if (canvas) signs.add("look-west-" + name, w - 0.27, 0.515, 0, 2.547, 0.241, 0, 126, (g, W, H) => {
        g.fillStyle = "#" + trim.toString(16); g.fillRect(0, 0, W, H);
        text(g, name, W / 2, H * 0.51, H * 0.735, "#fff5db", "center", W * 0.8, 800);
      });
      if (!closed) {
        box(0, 3.056, 0.488, w - 0.027, 0.068, 0.915, trim, "paint", 0.38);
        box(0, 2.819, 0.909, w - 0.02, 0.168, 0.044, trim);
        box(0, 2.763, 0.94, w - 0.15, 0.025, 0.023, porcelain);
        box(0, 2.875, 0.501, w - 0.49, 0.045, 0.106, glow, "lit");
      }
    });
  }
  // Offset pairs of square lanterns and hanging cloth carry the rhythm of the street.
  for (const [s, z] of [[-1, 71.7], [1, 79.5], [-1, 86.6], [1, 94.5]] as const) {
    const x = -26 + s * 2.112;
    wall(x, 1.21, z, 0.27, 2.42, 0.27);
    box(x, 2.54, z, 0.144, 5.08, 0.144, iron, "metal");
    box(x, 0.38, z, 0.25, 0.76, 0.25, iron, "metal");
    for (const y of [0.745, 2.24, 3.38]) box(x, y, z, 0.18, 0.058, 0.18, brass, "metal");
    for (const [offset, y] of [[0.289, 4.635], [0.632, 3.943]] as const) {
      const u = x - s * offset;
      box(x - s * offset / 2, y + 0.399, z, offset + 0.068, 0.077, 0.065, iron, "metal");
      box(u, y + 0.317, z, 0.042, 0.16, 0.042, iron, "metal");
      box(u, y, z, 0.294, 0.455, 0.28, glow, "lit");
      for (const a of [-1, 1]) {
        box(u, y + a * 0.246, z, 0.348, 0.055, 0.33, iron, "metal");
        for (const c of [-1, 1]) box(u + a * 0.142, y, z + c * 0.14, 0.025, 0.452, 0.026, iron, "metal");
      }
    }
    box(x - s * 0.363, 3.307, z, 0.777, 0.041, 0.046, brass, "metal");
    box(x - s * 0.412, 2.816, z, 0.55, 0.965, 0.023, berry);
    if (canvas) for (const d of [-1, 1]) {
      signs.add("look-pennant", 0.534, 0.946, x - s * 0.412, 2.816, z + d * 0.014, d < 0 ? Math.PI : 0, 138, (g, W, H) => {
        g.fillStyle = "#a83456"; g.fillRect(0, 0, W, H);
        g.fillStyle = "#f1cc9e"; g.fillRect(W * 0.1, H * 0.084, W * 0.8, H * 0.023);
        text(g, "LOOK", W / 2, H * 0.286, H * 0.202, "#fff9e7", "center", W * 0.89, 800);
        for (const [i, c] of [..."高円寺"].entries()) text(g, c, W / 2, H * (0.484 + i * 0.18), H * 0.158, "#fff9e7", "center");
      });
    }
  }

  // A see-through frame: the sunlit pavement beyond stays visible at cat height.
  for (const s of [-1, 1]) {
    const x = -26 + s * 2.117;
    box(x, 2.568, 102.58, 0.265, 5.136, 0.318, iron, "metal");
    box(x, 0.269, 102.58, 0.399, 0.538, 0.427, stone, "stone");
    wall(x, 2.56, 102.58, 0.4, 5.12, 0.43);
    for (const y of [0.592, 1.845, 3.526, 4.931]) box(x, y, 102.58, 0.29, 0.055, 0.354, brass, "metal");
    for (const d of [-1, 1]) box(x, 2.678, 102.58 + d * 0.162, 0.168, 1.343, 0.021, glow, "lit");
    box(-26, 4.412 + s * 0.554, 102.58, 4.493, 0.09, 0.28, iron, "metal");
    for (let i = 1; i <= 3; i++) box(-26 + s * (1.28 + i * 0.174), 4.412, 102.58, 0.022, 1.055, 0.055, brass, "metal");
  }
  for (let i = -1; i <= 1; i++) box(-26, 4.412 + i * 0.257, 102.58, 4.194, 0.023, 0.043, brass, "metal");
  box(-26, 4.412, 102.58, 2.832, 1.025, 0.17, iron, "metal");
  if (canvas) for (const d of [-1, 1]) {
    signs.add("look-arch", 2.68, 0.91, -26, 4.412, 102.58 + d * 0.091, d < 0 ? Math.PI : 0, 185, (g, w, h) => {
      g.fillStyle = "#253034"; g.fillRect(0, 0, w, h);
      text(g, "高円寺ルック商店街", w / 2, h * 0.222, h * 0.263, "#ffe5a8", "center", w * 0.96, 800);
      text(g, "L O O K", w / 2, h * 0.664, h * 0.61, "#fff8de", "center", w * 0.95, 800);
    });
  }

  // Repeat the direction below the arch sightline, on both approaches.
  for (const [x, z] of [[-27.939, 74.34], [-24.061, 100.1]] as const) {
    wall(x, 0.864, z, 1.008, 1.728, 0.205);
    for (const dx of [-0.375, 0.375]) box(x + dx, 0.773, z, 0.064, 1.546, 0.09, iron, "metal");
    box(x, 1.327, z, 1.008, 0.767, 0.205, iron);
    if (canvas) for (const d of [-1, 1]) {
      const metro = d < 0;
      signs.add("look-guide-" + d, 0.951, 0.706, x, 1.327, z + d * 0.108, metro ? Math.PI : 0, 273, (g, W, H) => {
        g.fillStyle = "#fff8e1"; g.fillRect(0, 0, W, H);
        g.fillStyle = metro ? "#b22d41" : "#296048"; g.fillRect(0, 0, W, H * 0.329);
        text(g, metro ? "丸ノ内線 ↑" : "JR ↑", W / 2, H * 0.168, H * 0.234, "#ffffff", "center", W * 0.925, 800);
        text(g, metro ? "新高円寺駅" : "高円寺駅", W / 2, H * 0.532, H * 0.278, "#282224", "center", W * 0.937, 800);
        text(g, metro ? "2番出入口" : "パル商店街", W / 2, H * 0.827, H * 0.192, "#393632", "center", W * 0.924, 700);
      });
    }
  }

  // End of the shops. Leave a 2.70 m mouth opposite Exit 2. The side railings,
  // planters and both side colliders remain when the connecting world is ready.
  box(-26, -0.06, 108.1, 5, 0.12, 7.8, 0xb9ae99, "paving");
  box(-26, -0.11, 115.22, 29, 0.2, 6.44, 0x393839);
  for (const s of [-1, 1]) {
    const x = -26 + 2.414 * s;
    wall(x, 0.56, 108.1, 0.172, 1.12, 7.8);
    for (let i = 0; i < 3; i++) put("rail", x, 0, 112 - i * 2.6, 0, 1, 2.6 / 3);
    box(-26 + 3.885 * s, -0.08, 108.1, 2.77, 0.117, 7.8, stone, "paving");
    tree(b, -26 + 3.56 * s, -0.025, 107.71, random);
    put("planter", -26 + s * 1.95, 0, 111.695);
    wall(-26 + s * 1.95, 0.317, 111.695, 1.2, 0.634, 0.61);
    box(-26 + s * 7.2, -0.01, 112.33, 11.11, 0.023, 0.117, porcelain);
  }
  put("light", -28.035, 0, 105.07, east);
  for (const z of [108, 111]) put("bars", -26, 0, z);
  // Temporary central rail only. Remove at handover to the M03 world change.
  put("rail", -27.35, 0, 112, -east, 1, 0.9);
  // The notice hangs on that rail and goes away with it.
  box(-26, 0.8, 111.934, 0.92, 0.68, 0.02, iron, "metal");
  if (canvas) signs.add("look-notice", 0.9, 0.66, -26, 0.8, 111.922, Math.PI, 420, (g, W, H) => {
    g.fillStyle = "#fff8e1"; g.fillRect(0, 0, W, H);
    text(g, "この先は", W / 2, H * 0.21, H * 0.27, "#282224", "center", W * 0.92, 800);
    text(g, "準備中です", W / 2, H * 0.52, H * 0.27, "#282224", "center", W * 0.92, 800);
    text(g, "Not open yet", W / 2, H * 0.83, H * 0.19, "#b22d41", "center", W * 0.92, 700);
  });
}
