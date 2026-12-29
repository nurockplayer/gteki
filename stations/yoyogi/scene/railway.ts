// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { Kit } from "../../shared/yamanote/kit.ts";
import { trackbed } from "../../shared/yamanote/platform.ts";
import { parkedTrain } from "../../shared/yamanote/train.ts";
import { queueMark } from "../../shared/plateau-city/platform-finish.ts";
import type { Drawing } from "../gteki/scene.ts";

export function railway({ T, b, box, root, board, put, wall, floor }: Drawing) {
  const pi = Math.PI, pitch = 4.8, steel = 0x5b605e;
  // Use the kit's daylight finish and loop directions. Relabel its hub-specific interior displays.
  const spec = { station: "shibuya" as const, number: 1, length: 57.6, width: 8, cars: 3 };
  const bed = new Kit(spec);
  for (const x of [-2.23, 2.23, 13.77]) trackbed(bed, x);
  bed.root.position.set(0, 4, -17.2);
  root.add(bed.build());

  for (const s of [-1, 1]) {
    const x = 8 * s, number = s > 0 ? 2 : 1;
    const train = parkedTrain({ ...spec, number }, pitch);
    train.scale.x = -s;
    train.scale.z *= s;
    train.position.set(s * 2.23, 4 + train.position.y, s > 0 ? 9.2 + 2.5 : -43.6 - 2.5);
    // Reflect the coach onto the correct running side, but keep the LED lettering readable.
    for (const m of train.children) if (m instanceof T.Mesh && m.material.map) {
      m.material.map.repeat.x = -1;
      m.material.map.offset.x = 1;
    }
    const display = train.children.find(m => m instanceof T.Mesh && m.scale.x === 1.45);
    if (display instanceof T.Mesh) {
      const canvas: HTMLCanvasElement = display.material.map.image;
      const g = canvas.getContext("2d")!;
      g.fillStyle = "#f3f4e9"; g.fillRect(0, 0, 536, 215); g.textAlign = "left"; g.textBaseline = "alphabetic";
      g.fillStyle = "#172b2d"; g.font = "bold 80px sans-serif"; g.fillText("代々木", 48, 98);
      g.font = "bold 44px sans-serif"; g.fillText("JY 18   Yoyogi", 48, 177);
    }
    root.add(train);
    // Longitudinal paving flanks the open stair on both sides. No deck under the flight.
    floor(x - 4, x + 4, -46, -5.4, 4);
    for (const e of [-1, 1]) {
      const a = x + 2.7 * e;
      floor(a - 1.3, a + 1.3, -5.4, 5, 4);
      box(x + 1.39 * e, 2.64, -0.2, 0.12, 4.94, 10.4, 0xebe6d8, "wallTiles");
      wall(x + 1.39 * e, 2.55, -0.2, 0.12, 5.1, 10.4);
      box(x + 1.39 * e, 5.13, -0.2, 0.16, 0.07, 10.4, steel, "metal");
      box(x + 1.39 * e, 3.6, -0.2, 0.14, 0.12, 10.4, 0x34865b);
    }
    floor(x - 4, x + 4, 5, 11.6, 4);
    put("stair", x, 0, 5);
    for (const z of [5.04, 11.55, -45.95]) {
      const w = z === 5.04 ? 2.9 : 8;
      wall(x, 4.64, z, w, 1.28, 0.12);
      for (const y of [4.16, 4.72, 5.22]) box(x, y, z, w, 0.065, 0.09, steel, "metal");
      for (let i = 0; i <= w; i += 0.2) box(x - w / 2 + i, 4.62, z, 0.03, 1.24, 0.03, steel);
    }
    wall(4.12 * s, 4.66, -17.2, 0.22, 1.32, 57.6);
    wall(11.94 * s, s < 0 ? 5.85 : 4.65, -17.2, 0.16, s < 0 ? 3.7 : 1.3, 57.6);
    if (s < 0) {
      box(-12, 5.85, -17.2, 0.18, 3.7, 57.6, 0xd9d6c9, "wallTiles");
      box(-11.89, 5.36, -17.2, 0.06, 0.15, 57.6, 0x8fb936);
    } else {
      box(12, 4.64, -17.2, 0.12, 1.28, 57.6, 0x50555a, "glass");
      for (const y of [4.1, 5.3]) box(12, y, -17.2, 0.15, 0.09, 57.6, 0xe8b232);
    }
    for (let i = 0; i < 12; i++) {
      const z = 9.2 - i * pitch;
      put("cabinet", 4 * s, 4, z + 2.4 * s, s > 0 ? 0 : pi, 1, pitch / 6);
      put("edge", 4.26 * s, 4.002, z + 2.4 * s, s > 0 ? 0 : pi, 1, pitch / 6);
      b.at(5.15 * s, 4.004, z, s * pi / 2, () => queueMark(b));
      for (const e of [-1, 1]) {
        box(4.24 * s, 5.16, z + e * 1.6, 0.04, 0.11, 1.56, 0x8bc73f);
        box(4.25 * s, 5.24, z + e * 0.9, 0.04, 0.035, 0.16, 0xc4ff87, "lit");
      }
      if (s > 0) {
        put("edge", 11.9, 4.002, z - 2.4, pi, 1, pitch / 6);
        box(11.93, 4.65, z, 0.14, 1.3, 0.09, steel);
      }
    }
    board(x, 6.68, -5.1, pi, 3.4, 0.62, "↓　西口 改札", "West Exit    /    Gates", "exit");
    board(x, 2.44, 5.12, 0, 3.3, 0.59, number === 1 ? "1　新宿・池袋方面" : "2・3　山手線・総武線",
      number === 1 ? "Yamanote    Shinjuku & Ikebukuro" : "Yamanote    /    Chuo–Sobu");
    for (const z of [-39, -27, -15, 8]) {
      board(x, 6.75, z, 0, 3.38, 0.62, "代々木　JY 18", "よよぎ    Yoyogi", "name");
      board(x, 6.75, z - 0.12, pi, 3.38, 0.62, number === 1 ? "1　山手線 外回り" : "2　山手線 内回り",
        number === 1 ? "Shinjuku & Ikebukuro" : "Shibuya & Shinagawa");
    }
    // Exposed rail roof, paired flanges and knee braces. Leave daylight between eaves.
    box(x, 8.05, -17.2, 8.8, 0.16, 57.6, 0x85847c, "metal");
    for (let i = -4; i <= 4; i++) box(x + i, 7.89, -17.2, 0.08, 0.21, 57.6, steel, "metal");
    for (const z of [-43, -37, -31, -25, -19, -13, -7, -1, 5, 11]) {
      const post = x + s * 1.8;
      b.rod(post, 5.87, z, 0.135, 3.74, 0xb0aba0);
      b.rod(post, 4.37, z, 0.185, 0.74, steel);
      b.rod(post, 5.3, z, 0.145, 0.23, 0x85b841);
      wall(post, 5.86, z, 0.32, 3.72, 0.32);
      for (const e of [-1, 1]) {
        box(post + e * 0.74, 7.19, z, 0.1, 1.9, 0.12, steel, "metal", 0, 0, -e * 0.91);
        box(x + e * 2.52, 7.58, z, 0.23, 0.085, 4.5, 0xffffee, "lit");
        box(x, 7.7 + e * 0.09, z, 8.7, 0.04, 0.19, steel, "metal");
      }
      box(x, 7.7, z, 8.7, 0.17, 0.055, steel);
    }
    for (const z of [-39, -27, -15, -5.1, 8]) for (const e of [-1, 1])
      b.rod(x + e * 1.18, 7.35, z, 0.017, 0.7, steel);
  }
  for (let z = -43; z <= 11; z += 6) {
    for (let i = -8; i <= 8; i++) {
      const t = i * 0.1;
      box(5.3 * Math.sin(t), 4.18 + 5.3 * Math.cos(t), z, 0.55, 0.12, 0.125, 0xc8c1aa, "metal", 0, 0, -t);
    }
    box(0, 8.06, z, 7.6, 0.07, 0.08, steel);
  }
  for (const x of [-2.23, 2.23]) b.rod(x, 7.89, -17.2, 0.026, 100, 0x393b3b, "metal", pi / 2);
}
