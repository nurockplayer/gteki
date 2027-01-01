// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
// A former alley tailor's shop. The patched blue coat is the same catalog model as on PAL.
import { text, type Blocks, type Signs } from "../../../stations/shared/plateau-city/parts.ts";
import type { Drawing } from "../gteki/scene.ts";

const east = Math.PI / 2;
const ink = 0x252d35, blue = 0x304766, patch = 0xbd5939, cotton = 0xeddec5, dark = 0x5b3e31;
const oak = 0xa9784c, brass = 0xbf9153, light = 0xffe4ae, chalk = 0xe8ddc9;
const cloth = [0x364e68, 0xa9784b, 0x566453, 0xd2ba95, 0x6f3838, 0x637d8c, 0x373539];

export function palVintage({ floor, wall, volume }: Pick<Drawing, "floor" | "wall" | "volume">, b: Blocks, signs: Signs) {
  const box = b.box.bind(b), rod = b.rod.bind(b);
  function partition(x: number, z: number, w: number, d: number) {
    box(x, 1.4625, z, w, 2.925, d, chalk);
    box(x, 0.078, z, w + 0.015, 0.156, d + 0.015, dark);
    wall(x, 1.4625, z, w, 2.925, d);
  }
  // A narrow street opening between the unchanged café and general store.
  // The room widens only behind those bays. The two floor tops meet PAL at y=0.
  floor(-29.725, 0, 31.9, 1.45, 2.9);
  floor(-33.475, 0, 31.9, 6.05, 5.8);
  box(-29.725, -0.055, 31.9, 1.45, 0.11, 2.9, 0xbba891, "stone");
  for (let i = 0; i < 29; i++) {
    const z = 29.1 + i * 0.2;
    const split = 1.22 + (i % 4) * 1.14;
    box(-36.5 + split / 2, -0.06, z, split, 0.12, 0.2, i % 3 ? 0x92603c : 0x875731);
    box(-30.45 - (6.05 - split) / 2, -0.06, z, 6.05 - split, 0.12, 0.2, i % 3 ? 0x875731 : 0x996840);
  }
  partition(-36.41, 31.9, 0.18, 5.8);
  for (const s of [-1, 1]) {
    partition(-33.385, 31.9 + s * 2.81, 5.87, 0.18);
    partition(-30.54, 31.9 + s * 1.995, 0.18, 1.45);
    // End behind the fascia: its face is at -29.0, and flush ends flicker through it.
    partition(-29.7475, 31.9 + s * 1.36, 1.405, 0.18);
    partition(-29.135, 31.9 + s * 1.085, 0.18, 0.73);
    wall(-33.15, 0.89, 31.9 + s * 2.48, 3.716, 1.78, 0.5);
  }
  box(-33.475, 2.985, 31.9, 6.05, 0.13, 5.8, cotton);
  box(-29.7475, 2.985, 31.9, 1.405, 0.13, 2.9, cotton);
  volume("camera_blocker", -33.475, 2.985, 31.9, 6.05, 0.13, 5.8);
  volume("camera_blocker", -29.725, 2.985, 31.9, 1.45, 0.13, 2.9);
  volume("camera_blocker", -29.09, 2.65, 31.9, 0.18, 0.8, 2.9);
  box(-29.81, 2.895, 31.9, 0.24, 0.052, 1.05, light, "lit");
  // Keep the exit sightline clear behind the walker. The second rack is on the street side of the south jamb.
  wall(-32.95, 0.75, 32.8, 1.54, 1.5, 0.64);
  wall(-28.1, 0.75, 33.55, 1.54, 1.5, 0.64);
  wall(-35.73, 0.49, 34.02, 0.705, 0.98, 1.03);
  wall(-35.81, 1.08, 30.015, 1.02, 2.16, 1.67);
  box(-35.81, 1.08, 30.815, 1.02, 2.16, 0.072, dark);
  // Keep the dark indigo and persimmon repair motif low on the entrance jambs.
  box(-29.09, 2.65, 31.9, 0.18, 0.8, 2.9, blue);
  for (const y of [2.28, 2.98]) box(-28.978, y, 31.9, 0.05, 0.055, 2.9, dark);
  for (const side of [-1, 1]) {
    const z = 31.9 + side * 1.085;
    box(-29.019, 1.125, z - side * 0.005, 0.087, 2.25, 0.74, dark);
    box(-28.966, 1.135, z, 0.026, 2.09, 0.59, blue);
    box(-28.946, 1.185, z, 0.018, 0.47, 0.385, patch);
    for (let i = -2; i <= 2; i++) for (const s of [-1, 1]) {
      box(-28.934, 1.185 + s * 0.203, z + i * 0.066, 0.009, 0.011, 0.037, cotton);
      box(-28.934, 1.185 + i * 0.074, z + s * 0.162, 0.009, 0.042, 0.011, cotton);
    }
    for (const y of [0.13, 2.15]) box(-28.945, y, z, 0.04, 0.024, 0.44, brass, "metal");
    box(-29.72, 2.355, 31.9 + side * 1.26, 1.41, 0.06, 0.07, dark);
  }
  if (typeof document !== "undefined") {
    signs.add("pal-vintage", 2.31, 0.563, -28.99, 2.63, 31.9, east, 187, (g, w, h) => {
      g.fillStyle = "#304766"; g.fillRect(0, 0, w, h);
      text(g, "古着　継ぎめ", w / 2, h * 0.39, h * 0.61, "#fff3d5", "center", w * 0.98, 800);
      text(g, "VINTAGE   /   REPAIR", w / 2, h * 0.854, h * 0.195, "#efbe88", "center", w * 0.94, 600);
    });
    for (const z of [30.815, 32.985]) signs.add("pal-vintage-patch", 0.49, 0.398, -28.924, 1.185, z, east, 310, (g, w, h) => {
      g.fillStyle = "#bd5939"; g.fillRect(0, 0, w, h);
      text(g, "古着", w / 2, h * 0.353, h * 0.474, "#fff6d9", "center", w * 0.87, 800);
      text(g, "お直し", w / 2, h * 0.791, h * 0.255, "#fff6d9", "center", w * 0.82, 600);
    });
  }
  // The stepped layers and hat stands adapt the depato gallery-stock displays.
  for (const s of [-1, 1]) {
    const z = 31.9 + s * 2.48;
    for (const x of [-34.97, -33.15, -31.33]) box(x, 0.881, z, 0.064, 1.762, 0.47, dark);
    for (let j = 0; j < 4; j++) {
      const y = 0.247 + j * 0.456;
      box(-33.15, y, z, 3.716, 0.046, 0.5, oak);
      if (j === 3) continue;
      for (let i = 0; i < 8; i++) {
        const x = -33.15 + (i - 3.5) * 0.451;
        const n = 2 + (i + j + s + 1) % 4;
        for (let k = 0; k < n; k++) {
          const tone = cloth[(i + 2 * j + (s + 1) * 2 + (k > 2 ? 1 : 0)) % cloth.length]!;
          box(x, y + 0.048 + k * 0.05, z, 0.353 - 0.009 * k, 0.047, 0.398 - k * 0.01, tone);
        }
        if ((i + j) % 3 === 0) box(x + 0.09, y + 0.034, z - s * 0.21, 0.058, 0.09, 0.013, cotton);
      }
    }
    for (const [i, x] of [-34.36, -33.3, -31.94].entries()) {
      const tone = [dark, ink, 0xb89970][i]!;
      rod(x, 1.71, z, 0.021, 0.154, brass);
      rod(x, 1.788, z, 0.166, 0.018, tone, "paint");
      rod(x, 1.813, z, 0.104, 0.035, s > 0 ? patch : blue, "paint");
      rod(x, 1.867, z, 0.101, 0.079, tone, "paint");
    }
    // Track lights point across the racks instead of washing the whole arcade.
    box(-33.43, 2.862, 31.9 + s * 1.49, 4.96, 0.058, 0.08, ink, "metal");
    for (const x of [-35.24, -34.04, -32.84, -31.64]) {
      const u = 31.9 + s * 1.49;
      rod(x, 2.787, u, 0.021, 0.116, brass);
      rod(x, 2.68, u - s * 0.04, 0.085, 0.195, ink, "paint", s * 0.49);
      rod(x, 2.59, u - s * 0.088, 0.073, 0.017, light, "lit", s * 0.49);
    }
  }

  // Fitting curtain with a matching hem, and the tailor's thread spools.
  rod(-35.35, 2.154, 30.014, 0.019, 1.66, brass, "metal", east);
  for (let j = 0; j < 17; j++) {
    const z = 29.288 + j * 0.091;
    const x = -35.35 + (j % 2 ? 0.027 : -0.027);
    rod(-35.35, 2.074, z, 0.011, 0.166, brass);
    box(x, 1.102, z, 0.068, 1.846, 0.096, j % 2 ? 0x54726a : 0x39514e);
    box(x + 0.036, 0.302, z, 0.01, 0.053, 0.096, cotton);
  }
  box(-35.73, 0.47, 34.02, 0.61, 0.94, 0.965, dark);
  box(-35.73, 0.945, 34.02, 0.705, 0.073, 1.03, oak);
  for (let j = 0; j < 6; j++) {
    const z = 33.585 + j * 0.111;
    const h = j % 2 ? 0.129 : 0.178;
    rod(-35.662, 0.991 + h / 2, z, 0.045, h, cloth[j]!, "paint");
    for (const y of [0.989, 0.993 + h]) rod(-35.662, y, z, 0.054, 0.014, cotton, "paint");
  }
  box(-35.686, 0.995, 34.345, 0.464, 0.028, 0.354, blue);
  box(-35.63, 1.015, 34.31, 0.25, 0.012, 0.19, patch);
}
