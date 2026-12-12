import * as T from "three";
import { Kit, type Platform } from "./kit.ts";
import { ink } from "./graphics.ts";

const lime = 0x92cf36,
  silver = 0xabbac3,
  gasket = 0x182330,
  black = 0x0d1926;
const doorPitch = 4.8;
export const boardingZ = 2.6;

function cab(b: Kit) {
  b.box(0, 1.54, 0.02, 2.88, 2.95, 0.28, 0x33444d);
  b.box(0, 1.58, 0.187, 2.74, 2.86, 0.14, lime);
  b.box(0, 1.84, 0.276, 2.56, 2.14, 0.06, black);
  // Recessed cab with a destination blind, driving console and grey-blue safety glass.
  b.box(0, 1.804, 0.315, 2.4, 1.28, 0.024, 0x152734, "alloy");
  b.face(
    0,
    1.804,
    0.334,
    2.4,
    1.28,
    0,
    "windscreen",
    (g) => {
      const sky = g.createLinearGradient(0, 0, 30, 530);
      sky.addColorStop(0, b.day ? "#7a807d" : "#36495d");
      sky.addColorStop(0.53, "#1a2b36");
      sky.addColorStop(1, "#07131c");
      g.fillStyle = sky;
      g.fillRect(0, 0, 1000, 534);
      for (const x of [30, 550]) {
        g.fillStyle = "#0c1720";
        g.fillRect(x, 132, 305, 217);
        g.fillStyle = "#42535b";
        g.fillRect(x + 9, 143, 287, 195);
        g.fillStyle = "#122129";
        g.fillRect(x + 18, 153, 269, 175);
        g.fillStyle = "#a7c6cd66";
        g.fillRect(x + 15, 147, 269, 12);
        g.fillStyle = "#0a1017";
        g.fillRect(x + 14, 390, 370, 102);
        g.fillStyle = "#345064";
        g.fillRect(x + 29, 402, 107, 58);
        g.fillStyle = "#65bac1";
        g.fillRect(x + 33, 405, 63, 4);
        g.fillStyle = "#bbd9e6";
        g.fillRect(x + 37, 424, 39, 3);
      }
      g.fillStyle = "#9eafbb35";
      for (const x of [140, 222, 680, 775, 814]) {
        g.beginPath();
        g.moveTo(x, 0);
        g.lineTo(x + 34, 0);
        g.lineTo(x + 274, 533);
        g.lineTo(x + 240, 533);
        g.fill();
      }
      g.fillStyle = "#dbe6fa55";
      g.fillRect(0, 46, 1000, 7);
      g.fillRect(0, 62, 1000, 3);
      ink(g, "E  17", 55, 287, 36, "#edf7ec");
    },
    768,
  );
  b.box(0, 1.64, 0.351, 0.085, 1.64, 0.027, black);
  b.box(0, 1.08, 0.34, 2.44, 0.095, 0.042, black);
  b.box(0, 0.66, 0.345, 2.6, 0.32, 0.04, gasket);
  b.box(0, 0.3, 0.16, 2.77, 0.34, 0.24, 0x8ebd41, "alloy");
  b.box(0, 0.047, 0.14, 2.55, 0.2, 0.33, 0x58656f, "alloy");
  b.box(0, -0.21, 0.24, 0.68, 0.35, 0.32, 0x1a2026, "alloy");
  b.box(0, -0.216, 0.47, 0.4, 0.16, 0.21, 0x354352, "alloy");
  for (const side of [-1, 1]) {
    b.box(1.37 * side, 1.57, 0.136, 0.128, 2.8, 0.19, lime, "alloy", 0, side * 0.45);
    b.box(1.26 * side, 1.62, 0.297, 0.06, 1.99, 0.045, 0x070f18);
    b.box(0.63 * side, 1.44, 0.365, 0.038, 0.88, 0.028, 0x152430, "alloy", -0.48);
    b.box(0.54 * side, 1.76, 0.37, 0.037, 0.74, 0.032, 0x101b26, "paint", -0.22);
    b.box(0.84 * side, 1.31, 0.339, 0.46, 0.12, 0.009, 0x334154);
    b.box(1.09 * side, 2.31, 0.35, 0.154, 0.075, 0.036, 0xfeffff, "lit");
    b.glow(1.09 * side, 2.31, 0.426, 0.788, 0.542, 0xbce4ff, 0.38);
    b.box(1.026 * side, 0.66, 0.39, 0.39, 0.16, 0.05, 0xf5ffff, "lit");
    b.box(1.025 * side, 0.79, 0.391, 0.38, 0.032, 0.05, 0xffdcb0, "lit");
    b.glow(1.026 * side, 0.66, 0.49, 1.8, 1.45, 0xbdedff, 0.82);
    b.glow(1.026 * side, 0.66, 0.53, 2.66, 0.14, 0xc6edff, 0.72);
    b.box(0.84 * side, -0.138, 0.14, 0.62, 0.36, 0.2, 0x484f55, "alloy", side * 0.12);
  }
  b.face(0, 2.65, 0.318, 2.47, 0.385, 0, "destination", (g) => {
    g.fillStyle = "#080e12";
    g.fillRect(0, 0, 1000, 156);
    ink(g, "1421G", 18, 78, 58, "#ffd795");
    ink(g, "山手線", 475, 56, 81, "#d6ff92", "center");
    ink(g, "Yamanote Line", 475, 121, 31, "#edf6df", "center");
    ink(g, b.day ? "新宿・渋谷方面" : "渋谷・品川方面", 814, 56, 45, "#fff7db", "center", 339);
    ink(g, b.day ? "for Shinjuku & Shibuya" : "for Shibuya & Shinagawa", 816, 112, 23, "#fff", "center", 332);
    g.fillStyle = "#0004";
    for (let y = 0; y < 156; y += 4) g.fillRect(0, y, 1000, 1);
  });
}

function coach(b: Kit, offset: number) {
  const mid = offset - 9.59;
  b.box(0, 3.01, mid, 2.85, 0.23, 19.04, silver, "alloy");
  b.box(0, 3.21, mid, 2.04, 0.23, 7.4, 0x677787, "alloy");
  b.box(0, 0.02, mid, 2.95, 0.19, 19.04, 0x8c959d, "alloy");
  b.box(0, 0.127, mid, 2.86, 0.035, 18.99, 0xc1aa93);
  b.box(0, 2.68, mid, 2.79, 0.08, 19, 0xf9ebd9, "lit");
  b.box(0, 1.49, offset - 19.095, 2.82, 2.65, 0.17, 0x4d5660);
  b.box(0, 1.38, offset - 19, 1.02, 2.36, 0.06, gasket);
  for (const s of [-1, 1]) {
    const x = s * 1.435;
    b.box(s * 1.36, 2.887, mid, 0.25, 0.27, 19.08, 0x93a2af, "alloy", s * 0.58);
    b.box(s * 0.76, 2.594, mid, 0.24, 0.078, 18.95, 0xfff3d7, "lit");
    b.box(x, 2.5, mid, 0.107, 0.56, 19.02, silver, "alloy");
    b.box(x + s * 0.06, 2.51, mid, 0.025, 0.155, 19.03, lime);
    b.box(x, 2.246, mid, 0.14, 0.058, 19.02, 0x4a575e, "alloy");
    b.box(x, 0.037, mid, 0.125, 0.15, 19.02, 0x404a52, "alloy");
    b.box(s * 0.87, 2.252, mid, 0.036, 0.036, 18.86, silver, "alloy");
    for (let i = 0; i < 4; i++) {
      const center = offset - i * doorPitch - 2.5;
      for (const t of [-1, 1]) {
        const z = center + t * 1.52;
        b.box(x, 0.6, z, 0.117, 0.94, 1.64, silver, "alloy");
        b.box(x + s * 0.066, 0.84, z, 0.022, 0.023, 1.64, 0x465969);
        b.box(x, 1.638, z, 0.043, 1.22, 1.65, 0x364553, "glass");
        b.box(x, 1.624, z + t * 0.772, 0.126, 1.23, 0.095, 0x657481, "alloy");
        b.box(x, 1.608, center + t * 0.725, 0.145, 1.28, 0.085, gasket);
        b.box(x, 1.052, z, 0.142, 0.075, 1.64, gasket);
        b.box(s * 1.133, 0.52, z, 0.5, 0.25, 1.6, 0x447668);
        b.box(s * 1.31, 0.861, z, 0.136, 0.52, 1.62, 0x528376);
        for (let j = 0; j < 3; j++) {
          const zz = z + (j - 1) * 0.48;
          b.box(s * 0.87, 2.103, zz, 0.029, 0.29, 0.029, 0x515d5d);
          b.box(s * 0.87, 1.935, zz, 0.042, 0.038, 0.165, 0xeff4dc);
        }
      }
      b.box(x, 2.33, center, 0.144, 0.059, 1.46, 0x42515b, "alloy");
      b.box(s * 1.164, 1.397, center + 0.91, 0.043, 2.38, 0.04, 0x9da8ac, "alloy");
      b.box(x + s * 0.066, 2.355, center, 0.04, 0.065, 0.194, 0xff6e37, "lit");
    }
    for (const z of [offset - 2.5, offset - 16.7]) {
      b.box(s * 0.9, -0.244, z, 0.74, 0.53, 2.64, 0x232730, "alloy");
      for (const t of [-0.82, 0.82])
        b.box(s * 1.042, -0.39, z + t, 0.23, 0.69, 0.69, 0x1c2632, "alloy", Math.PI / 2, 0, true);
    }
  }
}

function slidingLeaves(spec: Platform, side: number, cars: number) {
  const b = new Kit(spec);
  for (let i = 0; i < cars * 4; i++) {
    const z = -2.5 - i * doorPitch + side * 0.352;
    b.box(-1.506, 1.21, z, 0.064, 2.17, 0.692, lime, "alloy");
    b.box(-1.548, 1.637, z, 0.029, 1.08, 0.51, gasket);
    b.box(-1.57, 1.637, z, 0.024, 0.99, 0.439, 0x42555d, "alloy");
    b.box(-1.556, 1.2, z - side * 0.328, 0.022, 2.15, 0.028, black);
    b.box(-1.586, 1.34, z, 0.008, 0.114, 0.19, 0xf6d688);
    b.box(-1.558, 0.21, z, 0.028, 0.033, 0.675, 0x343d43);
    b.box(1.505, 1.21, z, 0.065, 2.17, 0.69, lime, "alloy");
    b.box(1.54, 1.63, z, 0.018, 1.08, 0.53, 0x2d424f, "alloy");
  }
  return b.build();
}

export function train(spec: Platform) {
  const b = new Kit(spec),
    cars = spec.length > 40 ? 3 : 2;
  cab(b);
  for (let i = 0; i < cars; i++) coach(b, -i * 4 * doorPitch);
  const root = b.build();
  const left = slidingLeaves(spec, -1, cars),
    right = slidingLeaves(spec, 1, cars);
  root.add(left, right);
  root.position.x = spec.width / 2 + 1.77;
  root.position.y = -0.084;
  const barrier = new Kit(spec);
  // Fit full gate modules to the deck. Beyond the cab the glass stays fixed.
  const limit = (spec.length - doorPitch) / 2;
  const first = Math.ceil((boardingZ - limit) / doorPitch);
  const last = Math.floor((boardingZ + limit) / doorPitch);
  const x = spec.width / 2 - 0.123;
  const parts = [-1, 1].map((side) => {
    const panel = new Kit(spec);
    const edge = side * (boardingZ - (side > 0 ? first : last) * doorPitch) + doorPitch / 2;
    const rest = spec.length / 2 - edge;
    if (rest > 0.001) {
      const z = side * (edge + rest / 2);
      barrier.box(x, 0.61, z, 0.212, 1.22, rest, 0xb6c5ca, "alloy");
      barrier.box(x, 1.238, z, 0.252, 0.084, rest, 0x455560, "alloy");
      barrier.box(x, 0.968, z, 0.228, 0.102, rest, lime);
    }
    for (let i = first; i <= last; i++) {
      const center = boardingZ - i * doorPitch;
      const leaves = i >= 0 && i < cars * 4 ? panel : barrier;
      const z = center + side * 0.387;
      leaves.box(x, 0.67, z, 0.064, 0.85, 0.765, 0x426781, "glass");
      for (const y of [0.318, 1.08]) leaves.box(x, y, z, 0.09, 0.058, 0.772, 0x697680, "alloy");
      leaves.box(x, 0.712, z - side * 0.355, 0.081, 0.756, 0.033, 0xa5b3bb, "alloy");
      leaves.box(x, 0.564, z, 0.076, 0.054, 0.774, 0x8bc646);
      barrier.box(x - 0.115, 0.465, center + side * 1.558, 0.018, 0.246, 0.889, 0x96a5a8, "alloy");
      barrier.box(x - 0.13, 0.53, center + side * 1.558, 0.019, 0.029, 0.74, 0x4e5963);
      barrier.box(x - 0.13, 0.458, center + side * 1.558, 0.019, 0.021, 0.74, 0x4e5963);
      barrier.box(x - 0.13, 0.387, center + side * 1.558, 0.019, 0.021, 0.74, 0x4e5963);
      barrier.box(x - 0.132, 1.116, center + side * 1.149, 0.024, 0.103, 0.26, 0xe49833);
      for (const off of [-0.65, 0.65]) {
        const p = center + side * 1.58 + off;
        barrier.box(x, 0.697, p, 0.249, 1.39, 0.083, 0x455058, "alloy");
      }
      barrier.box(x, 0.61, center + side * 1.58, 0.212, 1.22, 1.627, 0xb6c5ca, "alloy");
      barrier.box(x, 1.238, center + side * 1.58, 0.252, 0.084, 1.59, 0x455560, "alloy");
      barrier.box(x, 0.968, center + side * 1.58, 0.228, 0.102, 1.57, lime);
      barrier.box(x, 0.115, center + side * 1.58, 0.232, 0.229, 1.57, 0x3c4856, "alloy");
      barrier.box(x, 1.282, center + side * 0.895, 0.17, 0.034, 0.16, 0xffcc55, "lit");
    }
    return panel.build();
  });
  const gates = barrier.build();
  gates.add(...parts);
  function update(time: number) {
    const s = time % 38;
    const ease = (t: number) => T.MathUtils.smoothstep(t, 0, 1);
    const opening = ease((s - 6.6) / 1.32) * (1 - ease((s - 23.8) / 1.25));
    root.position.z = boardingZ + 2.5 - 32 * Math.pow(Math.max(0, 1 - s / 6), 2) + 0.66 * Math.pow(Math.max(0, s - 26), 2);
    root.visible = root.position.z < spec.length / 2 + cars * 19.2 + 17;
    left.position.z = parts[0]!.position.z = -opening * 0.68;
    right.position.z = parts[1]!.position.z = opening * 0.68;
    return {
      open: opening > 0.94,
      remaining: s < 7.75 ? 7.75 - s : 45.75 - s,
      speed: s < 6 ? (6 - s) / 6 : s > 26 ? Math.min(1, (s - 26) / 7) : 0,
    };
  }
  update(0);
  return { root, gates, update };
}
