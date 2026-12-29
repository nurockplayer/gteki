// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { rng, tree } from "../../shared/plateau-city/parts.ts";
import type { Drawing } from "../gteki/scene.ts";

export function west({ b, box, board, put, floor, wall }: Drawing) {
  const pi = Math.PI, random = rng(18);
  // The eaves project over the pavement. A second, open skin stands off the parapet.
  box(-16.3, 3.46, 8.5, 9.2, 0.3, 13, 0xeeeadd);
  box(-16.3, 5.36, 8.5, 8.2, 3.6, 12.9, 0x908c80);
  for (let i = 0; i < 65; i++)
    box(-20.7, 5.59, 2.1 + i * 0.2, 0.46, 4.06, 0.093, 0xeee9d9, "metal", 0, -0.16);
  for (const y of [3.68, 5.42, 7.14]) box(-20.46, y, 8.5, 0.16, 0.09, 13, 0xbdbbae, "metal");
  board(-21, 5.45, 11.3, -pi / 2, 5.5, 1.33, "代々木駅　西口", "Yoyogi Station    West Exit", "name");
  for (const z of [3.42, 13.58]) {
    box(-16.2, 1.67, z, 7.6, 3.34, 2.84, 0xdedbd0, "wallTiles");
    wall(-16.2, 1.67, z, 7.6, 3.34, 2.84);
    b.rod(-20, 1.66, z < 8 ? 4.72 : 12.28, 0.38, 3.32, 0xe2ddd0, "paint");
    wall(-20, 1.66, z < 8 ? 4.72 : 12.28, 0.72, 3.32, 0.72);
    put("planter", -20.62, 0, z, pi / 2);
  }
  // Street corner, raised gutter lips away from the crossing and flush zebra approaches.
  floor(-25, -20, 1, 16, 0, 0xc2bbae);
  floor(-34, -25, 1, 16, 0, 0x55585b);
  floor(-38, -34, 1, 12, 0, 0xc2bbae);
  floor(-38, -34, 12, 16, 0, 0x55585b);
  box(-29.5, -0.06, 0, 9, 0.13, 130, 0x55585b, "stone");
  box(-36, -0.07, 16, 4, 0.15, 8, 0x55585b, "stone");
  box(-27, -0.24, 0, 38, 0.2, 130, 0xb8b4a8, "stone");
  box(2, -0.27, 0, 58, 0.2, 138, 0x85827c, "stone");
  box(-12, 1.84, -20.5, 0.3, 3.74, 50, 0x999790, "wallTiles");
  for (const x of [-12, -4, 4, 12]) {
    box(x, 1.45, 12, 0.64, 3, 0.72, 0x969389, "stone");
    box(x, 2.88, 12, 1.4, 0.4, 1.12, 0x716d61, "stone");
  }
  box(-54, -0.08, 16, 32, 0.15, 8, 0x55585b, "stone");
  for (const x of [-25, -34]) {
    for (const z of [-7, 4.8, 12.2, 23]) put("lamp", x, 0, z, x === -25 ? -pi / 2 : pi / 2);
    for (const z of [6, 3, 0, -3, 24, 27]) put("rail", x, 0, z);
    for (const z of [0, 26]) box(x, 0.055, z, 0.22, 0.11, 12, 0xa5a69e);
    for (const z of [-9, 30]) box(x + (x === -25 ? -0.36 : 0.36), 0.01, z, 0.14, 0.012, 29, 0xeae7db);
  }
  for (let i = 0; i < 11; i++) {
    box(-25.5 - i * 0.8, 0.012, 8.5, 0.42, 0.015, 4.1, 0xf7f4e9);
    box(-36.7, 0.012, 12.2 + i * 0.76, 3.8, 0.015, 0.39, 0xf7f4e9);
    box(-29.5, 0.012, -34 + i * 4, 0.12, 0.015, 1.8, 0xe6ae52);
  }
  for (const [x, z, yaw] of [[-25, 4.8, -pi / 2], [-34, 12.2, pi / 2]] as const)
    b.at(x, 0, z, yaw, () => {
      box(0, 2.71, 0.19, 0.38, 0.76, 0.24, 0x30373a, "metal");
      for (const e of [-1, 1]) {
        b.rod(0, 2.71 + e * 0.17, 0.32, 0.136, 0.045, e > 0 ? 0x572c2a : 0x50f4be, "lit", pi / 2);
        box(0, 2.87 + e * 0.17, 0.38, 0.32, 0.03, 0.2, 0x222934);
      }
    });
  // Narrow city lots with recessed ribbon windows, different floor counts and roof plant.
  function row(x: number, z: number, yaw: number, count: number) {
    b.at(x, 0, z, yaw, () => {
      for (let i = 0; i < count; i++) {
        const levels = 3 + Math.floor(random() * 6), h = levels * 3.2, cx = 8 * i;
        const stone = [0xb8b5ab, 0x945e4c, 0xe0dbcb, 0x828386][i % 4]!;
        box(cx, h / 2, -5, 7.94, h, 10, stone);
        box(cx - 1, h + 0.9, -4, 3.5, 1.8, 4, 0x969693);
        box(cx, 3, 0.48, 7.6, 0.34, 1.1, i % 2 ? 0x265a54 : 0xc87541);
        for (let j = 0; j < levels; j++) {
          const y = j * 3.2 + 1.56;
          box(cx, y, 0.02, 7.22, 2.21, 0.12, j ? 0x436073 : 0x2f383f, "metal");
          for (let k = -3; k <= 3; k++) {
            box(cx + k, y, 0.12, 0.065, 2.22, 0.08, 0xc6c6be, "metal");
            if (random() < 0.22) box(cx + k - 0.5, y + 0.18, 0.09, 0.9, 1.6, 0.02, 0xb6b8ae);
          }
          box(cx, y + 1.16, 0.16, 7.64, 0.13, 0.34, stone);
        }
      }
    });
  }
  row(-38, 7.8, pi / 2, 8);
  row(-38, 24, pi / 2, 5);
  row(-20, -49.95, -pi / 2, 7);
  row(22, 36, pi, 6);
  row(21, -48, -pi / 2, 10);
  row(-23, -58, 0, 7);
  for (const z of [-13, -5, 25, 33]) tree(b, -36, 0, z, random);
}
