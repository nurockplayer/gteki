// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
// Fictional upstairs record room. The catalogue sign and display case remain on the PAL frontage.
import { Signs, SignSheet, text, type Blocks } from "../../../stations/shared/plateau-city/parts.ts";
import type { Drawing } from "../gteki/scene.ts";

const west = -Math.PI / 2, warm = 0xffe6b8, white = 0xf1ebd8, cream = 0xe3d6bc;
const ink = 0x282329, oak = 0xa9734a, edge = 0x68422e, steel = 0x645e57, red = 0xb32434;
const sleeves = [0xe6b35e, 0x397673, 0xc1533f, 0x384057, 0x87a4ab, white, 0x724159];

export function palRecords({ T, root, floor, put, wall, volume }: Pick<Drawing, "T" | "root" | "floor" | "put" | "wall" | "volume">, b: Blocks, signs: Signs) {
  const box = b.box.bind(b), rod = b.rod.bind(b);
  function partition(x: number, z: number, w: number, d: number, y = 0, h = 7.14) {
    box(x, y + h / 2, z, w, h, d, cream);
    return wall(x, y + h / 2, z, w, h, d);
  }
  // Start at the PAL threshold. Scale only the width of the 4 m kit. Its ramps,
  // steps and both landings drive the same character walk as in the station.
  put("stairs", -22.8, 0, 38.75, west, 0.75);
  floor(-22.9, 0, 38.75, 0.2, 1);
  box(-22.9, -0.025, 38.75, 0.2, 0.05, 1, 0x6e6760, "stone");
  wall(-23.15, 0.7, 38, 0.3, 1.4, 0.5);
  partition(-22.9, 37.9, 0.2, 0.7, 0, 2.05);
  partition(-22.9, 39.85, 0.2, 1.2, 0, 2.05);
  box(-22.9, 2.6, 39, 0.2, 1.1, 2.9, ink);
  box(-22.9, 5.145, 39, 0.2, 3.99, 2.9, 0x9a8c7c, "wallTiles");
  for (const s of [-1, 1]) {
    box(-22.97, 1.03, 38.75 + s * 0.51, 0.1, 2.06, 0.04, ink, "metal");
    const face = 39 + s * 0.72;
    box(-23.01, 4.56, face, 0.04, 1.58, 1.1, steel, "metal");
    box(-23.04, 4.56, face, 0.02, 1.46, 0.98, warm, "lit");
    box(-23.055, 4.56, face, 0.02, 1.46, 0.04, ink, "metal");
    // 1 cm inside the kit's side stringers, so the two faces never share a plane.
    partition(-17.6, 38.75 + s * 0.98, 10.4, 0.18);
    for (let i = 0; i < 3; i++) {
      const x = -20.65 + i * 3.12, y = 2.13 + 1.24 * i, z = 38.75 + s * 0.88;
      box(x, y, z, 0.69, 0.76, 0.044, edge);
      box(x, y, z - s * 0.026, 0.61, 0.68, 0.012, white);
      box(x, y + 0.044, z - s * 0.034, 0.52, 0.52, 0.009, sleeves[i + s + 1]!);
      rod(x, y + 0.044, z - s * 0.042, 0.202, 0.01, ink, "paint", Math.PI / 2);
      rod(x, y + 0.044, z - s * 0.05, 0.067, 0.01, warm, "paint", Math.PI / 2);
    }
  }
  for (const [x, y] of [[-21.65, 3.22], [-17.65, 5.03], [-13.7, 6.62]] as const) {
    box(x, (7.11 + y) / 2, 38.75, 0.036, 7.11 - y, 0.036, steel, "metal");
    box(x, y, 38.75, 0.18, 0.09, 1.32, steel, "metal");
    box(x, y - 0.06, 38.75, 0.14, 0.042, 1.26, warm, "lit");
  }
  box(-17.6, 7.17, 38.75, 10.4, 0.12, 2.16, cream);
  // Open at the top landing. The two returns close the sides of the stairwell.
  partition(-12.3, 36.775, 0.2, 2.15, 3.82, 3.32);
  partition(-12.3, 40.675, 0.2, 2.05, 3.82, 3.32);
  partition(-7.1, 38.75, 0.2, 5.9, 3.82, 3.32);
  // Looking down the window aisle from either end puts one of these walls right behind the lens. Keep the view level, so the aisle and bins stay in frame.
  partition(-9.7, 35.9, 5.4, 0.2, 3.82, 3.32).userData.gtekiCameraLevel = true;
  partition(-9.7, 41.6, 5.4, 0.2, 3.82, 3.32).userData.gtekiCameraLevel = true;
  floor(-9.8, 4, 38.75, 5.2, 5.5);
  for (let i = 0; i < 25; i++)
    box(-9.8, 3.91, 36.11 + i * 0.22, 5.2, 0.18, 0.22, i % 3 ? 0xa67854 : 0x976644);
  box(-9.7, 7.17, 38.75, 5.4, 0.12, 5.9, white);
  volume("camera_blocker", -9.7, 7.17, 38.75, 5.4, 0.12, 5.9);
  for (const z of [37.08, 40.42]) {
    box(-9.8, 7.012, z, 3.55, 0.16, 0.3, steel, "metal");
    for (const dz of [-0.055, 0.055]) box(-9.8, 6.916, z + dz, 3.42, 0.036, 0.077, 0xfffae7, "lit");
  }
  // Clerestory with frosted glass and a deep sill over the far-wall bins.
  box(-7.22, 5.99, 38.75, 0.09, 1.57, 3.36, edge);
  for (let j = -1; j <= 1; j++) {
    box(-7.28, 5.99, 38.75 + j * 1.08, 0.04, 1.44, 1.025, 0xc6d6d9, "lit");
    box(-7.313, 6.36, 38.75 + j * 1.08, 0.03, 0.037, 1.025, steel);
  }
  box(-7.38, 5.215, 38.75, 0.36, 0.052, 3.48, white);

  // Timber crates. The sleeve tops vary by a few millimetres, with a tall
  // divider in every bin. All jackets and labels are original geometric prints.
  function bins(x: number, z: number, count: number, first: number) {
    const length = 0.4 * count + 0.05;
    const solid = wall(x, 4.57, z, 0.66, 1.14, length);
    box(x, 4.41, z, 0.66, 0.82, length, oak);
    box(x - 0.34, 4.455, z, 0.032, 0.61, length - 0.06, edge);
    for (const y of [4.1, 4.44, 4.817]) box(x - 0.356, y, z, 0.05, 0.04, length, oak);
    for (let i = 0; i < count; i++) {
      const u = z + (i - (count - 1) / 2) * 0.4;
      box(x - 0.37, 4.476, u, 0.02, 0.656, 0.023, oak);
      box(x, 4.924, u - 0.19, 0.66, 0.212, 0.021, edge);
      box(x, 4.94, u, 0.585, 0.248, 0.333, cream);
      for (let k = 0; k < 13; k++)
        box(x - 0.27 + k * 0.044, 5.031 + ((k + i) % 3) * 0.006, u, 0.016, 0.107, 0.323, sleeves[(k + 2 * i + first) % 7]!);
      box(x + 0.08, 5.103, u, 0.008, 0.128, 0.328, white);
      box(x + 0.073, 5.173, u + 0.05, 0.01, 0.063, 0.132, i % 2 ? ink : red);
      box(x - 0.312, 4.973, u, 0.018, 0.32, 0.32, sleeves[(i + first) % 7]!);
      box(x - 0.325, 4.895, u, 0.013, 0.042, 0.32, white);
      box(x - 0.34, 4.881, u, 0.04, 0.12, 0.402, edge);
    }
    return solid;
  }
  // Turning back in front of these bins puts them right behind the lens. Keep the view level, so the way down stays in frame.
  // The centre case stands 0.18 m further west, so the aisle to the recess wall is 2.00 m wide.
  bins(-9.85, 38.75, 5, 0).userData.gtekiCameraLevel = true;
  // The middle of the far-wall bins is a wall-rack recess 1.00 m wide and 0.40 m deep,
  // 1.00 m clear behind the standing cat: shelves with face-out covers and spine rows.
  for (const solid of [bins(-7.59, 37.55, 3, 4), bins(-7.59, 39.95, 3, 3)]) solid.userData.gtekiCameraLevel = true;
  wall(-7.36, 4.57, 38.75, 0.32, 1.14, 1.0).userData.gtekiCameraLevel = true;
  box(-7.21, 4.57, 38.75, 0.02, 1.14, 0.98, edge);
  box(-7.37, 4.02, 38.75, 0.29, 0.04, 0.98, edge);
  for (const z of [38.2125, 39.2875]) {
    box(-7.56, 4.57, z, 0.72, 1.14, 0.075, oak);
    wall(-7.56, 4.57, z, 0.72, 1.14, 0.075).userData.gtekiCameraLevel = true;
  }
  for (const y of [4.045, 4.395, 4.745, 5.11]) box(-7.37, y, 38.75, 0.30, 0.03, 0.98, oak);
  for (let row = 0; row < 3; row++) {
    const base = 4.06 + row * 0.35;
    for (let i = 0; i < 2; i++) {
      const z = 38.42 + i * 0.31;
      box(-7.51, base + 0.16, z, 0.02, 0.31, 0.30, ink);
      box(-7.518, base + 0.16, z, 0.008, 0.27, 0.26, sleeves[(row * 2 + i) % 7]!);
      rod(-7.526, base + 0.18, z + 0.045, 0.115, 0.008, sleeves[(row + i + 3) % 7]!, "paint", 0, Math.PI / 2);
      for (let k = 0; k < 3; k++) box(-7.531, base + 0.06 + k * 0.024, z, 0.006, 0.013, 0.26, k % 2 ? red : white);
    }
    for (let i = 0; i < 19; i++) {
      const z = 38.888 + i * 0.018;
      box(-7.37, base + 0.155, z, 0.30, 0.30, 0.016, sleeves[(i + row * 2) % 7]!);
      box(-7.521, base + 0.275, z, 0.004, 0.04, 0.012, white);
    }
  }
  // The feature sleeve faces the top of the stairs. A record slides toward
  // the window side, half hidden inside a printed, two-tone sleeve.
  box(-9.70, 5.295, 38.75, 0.055, 0.474, 0.68, edge);
  box(-9.74, 5.295, 38.75, 0.035, 0.43, 0.629, 0xf8edcb);
  rod(-9.768, 5.3, 38.879, 0.174, 0.011, ink, "paint", 0, Math.PI / 2);
  rod(-9.776, 5.3, 38.879, 0.059, 0.011, red, "paint", 0, Math.PI / 2);
  box(-9.79, 5.3, 38.679, 0.025, 0.371, 0.371, 0x286a6c);
  rod(-9.81, 5.32, 38.666, 0.118, 0.012, 0xefb655, "paint", 0, Math.PI / 2);
  for (let i = 0; i < 4; i++) box(-9.822, 5.19 + i * 0.024, 38.679, 0.01, 0.013, 0.371, white);
  for (let i = 0; i < 7; i++) {
    const x = -11.45 + i * 0.556;
    for (const s of [-1, 1]) {
      const z = 38.75 + s * 2.718;
      box(x, 5.58, z, 0.479, 0.48, 0.056, ink);
      box(x, 5.58, z - s * 0.036, 0.431, 0.432, 0.019, sleeves[(i + s + 1) % 7]!);
      rod(x + 0.036, 5.61, z - s * 0.054, 0.147, 0.02, sleeves[(i + 4) % 7]!, "paint", Math.PI / 2);
      for (let k = 0; k < 3; k++)
        box(x, 5.416 + k * 0.034, z - s * 0.071, 0.431, 0.018, 0.012, k % 2 ? red : white);
    }
  }
  if (typeof document !== "undefined") {
    // Stuck on the bins, not hanging: on its own sheet and outside the "signs" role, so the camera cut leaves it whole. The phone minimap still yields to it.
    const label = new Signs(new SignSheet(T, 256, 4), b, true);
    label.add("pal-crate", 0.56, 0.153, -10.243, 4.653, 38.75, west, 440, (g, w, h) => {
      g.fillStyle = "#fff1d3"; g.fillRect(0, 0, w, h);
      text(g, "新着盤  /  NEW IN", w / 2, h / 2, h * 0.52, "#432c22", "center", w * 0.89, 800);
    });
    const face = label.build();
    face.name = "pal-crate";
    root.add(face);
    // The cat follows at waist height. Repeat the stair direction at that sightline.
    box(-12.17, 5.14, 40.46, 0.069, 0.433, 0.893, edge);
    signs.add("pal-stair", 0.835, 0.379, -12.131, 5.14, 40.46, -west, 310, (g, w, h) => {
      g.fillStyle = "#a63135"; g.fillRect(0, 0, w, h);
      text(g, "1F  →", w / 2, h * 0.39, h * 0.617, "#fff6d9", "center", w * 0.827, 800);
      text(g, "パル商店街", w / 2, h * 0.819, h * 0.25, "#fff6d9", "center", w * 0.91, 700);
    });
    box(-12.18, 6.39, 38.75, 0.14, 0.282, 1.56, ink);
    signs.add("pal-return", 1.5, 0.25, -12.098, 6.39, 38.75, -west, 215, (g, w, h) => {
      g.fillStyle = "#362d25"; g.fillRect(0, 0, w, h);
      text(g, "↓  1F  パル商店街", w / 2, h / 2, h * 0.65, "#ffedcb", "center", w * 0.9, 800);
    });
    // Turning back at the middle bins cuts both signs above off. This one, inside the street door, is straight ahead there.
    box(-22.785, 2.5, 38.75, 0.03, 0.8, 1.66, edge);
    signs.add("pal-exit", 1.58, 0.72, -22.755, 2.5, 38.75, -west, 316, (g, w, h) => {
      g.fillStyle = "#a63135"; g.fillRect(0, 0, w, h);
      text(g, "↓  1F", w / 2, h * 0.36, h * 0.6, "#fff6d9", "center", w * 0.86, 800);
      text(g, "パル商店街", w / 2, h * 0.8, h * 0.27, "#fff6d9", "center", w * 0.9, 700);
    });
  }
}

