// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
// An original counter pub on the east of LOOK. The exterior faces -X.
// The noren and lantern are placed together at the centre of the threshold by scene.ts.
import { Blocks, text, type Signs } from "../../../stations/shared/plateau-city/parts.ts";
import type { Drawing } from "../gteki/scene.ts";

const wood = 0x77442b, dark = 0x392a23, cedar = 0xa76338, clay = 0xd3b698;
const white = 0xede3ce, steel = 0x727579, glow = 0xffd699, wine = 0x893d2b;
const west = -Math.PI / 2;

export function lookIzakaya({ floor, wall }: Pick<Drawing, "floor" | "wall">, b: Blocks, signs: Signs) {
  const box = b.box.bind(b), rod = b.rod.bind(b);
  // The street ends at x=-23.5. One 1.6 m opening leads between two lattice windows.
  floor(-20, 0, 67.1, 6.6, 5.6);
  floor(-23.4, 0, 67.1, 0.2, 1.6);
  box(-23.4, -0.035, 67.1, 0.2, 0.07, 1.6, 0x56504b, "stone");
  for (let i = 0; i < 20; i++) box(-20, -0.04, 64.44 + 0.28 * i, 6.6, 0.08, 0.28, i % 3 ? 0x916041 : 0x81543c);
  box(-20, 4.64, 67.1, 7, 3.4, 6, 0xc7ae93, "wallTiles");
  box(-20, 2.93, 67.1, 6.6, 0.04, 5.6, clay);
  box(-16.6, 1.48, 67.1, 0.2, 2.96, 6, dark);
  wall(-16.6, 1.5, 67.1, 0.2, 3, 6);
  for (const side of [-1, 1]) {
    const z = 67.1 + side * 2.9;
    wall(-20, 1.5, z, 7, 3, 0.2).userData.gtekiCameraLevel = true;
    box(-19.99, 1.48, z, 6.96, 2.96, 0.2, clay);
    box(-20, 0.51, z - side * 0.105, 6.6, 1.02, 0.03, wood);
    box(-20, 1.04, z - side * 0.12, 6.6, 0.06, 0.08, dark);
    const face = 67.1 + side * 1.9;
    wall(-23.4, 1.5, face, 0.2, 3, 2.2);
    box(-23.4, 0.46, face, 0.2, 0.92, 2.2, wood);
    box(-23.405, 1.625, face, 0.046, 1.41, 2.1, 0xffdba7, "glass");
    for (let i = 0; i < 15; i++) {
      const u = face + (i - 7) * 0.141;
      box(-23.47, 1.625, u, 0.06, 1.41, 0.033, i % 3 ? wood : cedar);
      box(-23.51, 0.47, u, 0.021, 0.82, 0.13, i % 3 ? wood : 0x865035);
    }
    for (const h of [0.08, 0.94, 1.55, 2.32]) box(-23.492, h, face, 0.068, 0.066, 2.2, dark);
    for (const dz of [0.86, 2.94]) box(-23.4, 1.17, 67.1 + side * dz, 0.212, 2.34, 0.128, dark);
    for (const dz of [0.73, 2.08]) {
      box(-23.52, 4.34, 67.1 + side * dz, 0.05, 1.39, 1.11, 0x4a4441, "metal");
      box(-23.552, 4.34, 67.1 + side * dz, 0.02, 1.24, 0.99, dz < 1 ? 0x846d59 : 0x4e5962);
      box(-23.57, 4.34, 67.1 + side * dz, 0.02, 1.24, 0.04, dark);
    }
  }
  box(-23.4, 2.64, 67.1, 0.206, 0.62, 6, wood);
  box(-23.76, 2.83, 67.1, 0.58, 0.16, 6, dark);
  for (let i = 0; i < 30; i++) box(-23.76, 2.74, 64.2 + 0.2 * i, 0.56, 0.07, 0.084, wood);
  for (const z of [65.62, 67.1, 68.58]) box(-23.8, 2.695, z, 0.08, 0.022, 0.5, 0xffe5b0, "lit");

  // Counter, foot rest and a space left between the seats for the player.
  box(-19.05, 0.475, 67.1, 0.67, 0.95, 4.55, wood);
  box(-19.1, 0.985, 67.1, 0.82, 0.085, 4.64, 0xbc804c);
  box(-19.12, 0.905, 67.1, 0.77, 0.077, 4.6, dark);
  // Turning round in here puts the counter or a side wall right behind the lens. Both keep the view level, so the way out
  // stays in frame.
  wall(-19.1, 0.52, 67.1, 0.82, 1.04, 4.64).userData.gtekiCameraLevel = true;
  rod(-19.56, 0.233, 67.1, 0.022, 4.47, 0x886139, "metal", Math.PI / 2);
  for (const z of [65.1, 67.1, 69.1]) box(-19.462, 0.233, z, 0.21, 0.04, 0.045, steel, "metal");
  // Their own blocks so the camera cut sees the seats (shared street meshes stay solid).
  const stools = new Blocks(b.T, "Koenji · izakaya stools");
  stools.root.userData.gtekiCameraCut = true;
  for (const z of [65.6, 66.4, 67.8, 68.6]) {
    stools.rod(-19.94, 0.025, z, 0.17, 0.05, dark);
    stools.rod(-19.94, 0.339, z, 0.04, 0.64, steel);
    stools.rod(-19.94, 0.673, z, 0.185, 0.064, wine, "paint");
    // Stops the walker's lower body ray (0.5 m) and stays under the follow camera's boom. The camera sweep skips it
    // (gtekiStairWalkSupport): standing beside a stool with it behind the player, the boom pumped on its 0.52 m top.
    wall(-19.94, 0.26, z, 0.38, 0.52, 0.38).userData.gtekiStairWalkSupport = true;
    // Glazed plate, pair of chopsticks, ceramic rest and handleless cup.
    rod(-19.28, 1.042, z, 0.112, 0.027, white, "paint");
    rod(-19.28, 1.058, z, 0.083, 0.008, 0xb9caca, "paint");
    box(-19.415, 1.047, z + 0.066, 0.05, 0.036, 0.024, 0x405570);
    for (const dx of [-0.008, 0.008]) box(-19.415 + dx, 1.069, z, 0.007, 0.008, 0.228, 0xe9bd72);
    rod(-19.23, 1.079, z - 0.185, 0.042, 0.105, 0x587577, "paint");
    rod(-19.23, 1.133, z - 0.185, 0.033, 0.004, dark, "paint");
  }
  b.root.add(stools.build());
  // Back bar and warm pools of light. Only strips and lamps are emissive.
  box(-16.97, 0.445, 67.1, 0.54, 0.89, 5.52, 0x685040);
  box(-16.99, 0.91, 67.1, 0.58, 0.05, 5.55, steel, "metal");
  wall(-16.98, 0.47, 67.1, 0.56, 0.94, 5.56);
  for (const y of [1.32, 1.88]) {
    box(-16.885, y, 67.1, 0.38, 0.05, 5.35, cedar);
    box(-17.034, y - 0.035, 67.1, 0.05, 0.018, 5.18, glow, "lit");
    for (let i = 0; i < 19; i++) {
      const z = 64.8 + i * 0.25, h = 0.18 + 0.032 * (i % 3);
      const color = i % 3 === 0 ? 0x4c694d : i % 3 === 1 ? 0x895833 : 0x4a515c;
      rod(-16.919, y + 0.025 + h / 2, z, 0.054, h, color, "paint");
      rod(-16.919, y + 0.065 + h, z, 0.023, 0.08, color, "paint");
      rod(-16.919, y + 0.109 + h, z, 0.026, 0.025, i % 4 ? dark : wine, "paint");
      rod(-16.919, y + 0.115, z, 0.055, 0.09, i % 4 ? white : 0xca9d58, "paint");
    }
  }
  for (const z of [65.5, 68.7]) {
    rod(-19.4, 2.62, z, 0.009, 0.59, dark);
    rod(-19.4, 2.255, z, 0.182, 0.18, dark, "paint");
    rod(-19.4, 2.157, z, 0.153, 0.021, glow, "lit");
  }
  // A small, legible menu at the standing place. Prices and shop are fictional.
  box(-18.75, 1.31, 67.1, 0.075, 0.565, 1.33, dark);
  for (const z of [66.56, 67.64]) box(-18.817, 1.046, z, 0.212, 0.038, 0.059, cedar);
  if (typeof document !== "undefined") signs.add("look-tsuki-izakaya", 1.245, 0.485, -18.792, 1.31, 67.1, west, 375, (g, w, h) => {
    g.fillStyle = "#f6e5bd"; g.fillRect(0, 0, w, h);
    text(g, "月と魚　今夜のおすすめ", w / 2, h * 0.18, h * 0.21, "#8b3423", "center", w * 0.9, 800);
    g.fillStyle = "#bc8352"; g.fillRect(w * 0.06, h * 0.33, w * 0.88, h * 0.012);
    for (const [i, row] of ["鯵のなめろう　五五〇円", "炭火の焼き鳥　二八〇円", "出汁巻き玉子　四二〇円"].entries())
      text(g, row, w / 2, h * (0.46 + i * 0.202), h * 0.162, "#3c2921", "center", w * 0.89);
  });
}
