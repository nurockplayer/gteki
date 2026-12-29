// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { rng, shopfront, text, tree, type Draw } from "../../../stations/shared/plateau-city/parts.ts";
import { gateReader, platformBay } from "../../../stations/shared/plateau-city/platform-finish.ts";
import type { Drawing } from "../gteki/scene.ts";
import { southPal } from "./south-pal.ts";

const pi = Math.PI, east = pi / 2, west = -east, green = 0x138143, yellow = 0xffcf24;
const silver = 0xb8bfc0, charcoal = 0x37414a, porcelain = 0xe5e1d7;
export function hall(stage: Drawing) {
  const { T, put, line, floor, volume, wall } = stage;
  const { b, signs, box, board, hang, finish } = stage.section("Koenji · passage and squares");
  const random = rng(663);
  function paving(x: number, y: number, z: number, w: number, d: number, outdoor = false) {
    floor(x, y, z, w, d);
    box(x, y - 0.152, z, w, 0.29, d, 0x686766, "stone");
    const nx = Math.round(w / 0.6), nz = Math.round(d / 0.6), dx = w / nx, dz = d / nz;
    for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
      const X = x - w / 2 + (i + 0.5) * dx, Z = z - d / 2 + (j + 0.5) * dz;
      const border = outdoor ? i % 8 === 0 || j % 9 === 0 : j % 8 < 2;
      const base = outdoor ? border ? 0x9d9284 : 0xd1c4ae : border ? 0xb5b3ab : 0xdad5c8;
      const shade = outdoor ? Z < -16 && Z > -26 || Z < 21 && Z > 16 ? 0.6 : 1
        : 0.76 + 0.09 * Math.cos(X * 1.45) + 0.11 * Math.cos(Z * 1.04);
      box(X, y - 0.005, Z, dx - 0.006, 0.01, dz - 0.006,
        new T.Color(base).multiplyScalar(shade + random() * 0.085).getHex(), "stone");
    }
  }
  function wallPanel(x: number, z: number, width: number, depth: number) {
    box(x, 1.9, z, width, 3.8, depth, porcelain);
    wall(x, 1.9, z, width, 3.8, depth);
    box(x, 0.13, z, width + 0.02, 0.26, depth + 0.02, 0x606363, "stone");
    box(x, 2.98, z, width + 0.027, 0.065, depth + 0.027, green);
  }
  paving(0, 0, 0, 10, 32);
  paving(-8, 0, 0, 6, 10);
  paving(-23.7, 4, 0, 4.6, 19);
  // Public passage ceiling ends before the rising flight. Keep the space over all three stairs open.
  for (const [x, z, w, d] of [[0, 0, 10, 32], [-8, 0, 6, 10]] as const) {
    box(x, 3.81, z, w, 0.22, d, porcelain);
    volume("camera_blocker", x, 3.81, z, w, 0.22, d);
    for (let along = -d / 2; along < d / 2 - 0.1; along += 6)
      b.at(x, 3.7, z + along + Math.min(3, (d / 2 - along) / 2), east, () => platformBay(b, w, Math.min(6, d / 2 - along)));
    for (const e of [-1, 1]) for (let j = 1; j < d; j += 2) {
      b.rod(x + e * (w / 2 - 0.75), 3.68, z - d / 2 + j, 0.14, 0.05, silver);
      b.rod(x + e * (w / 2 - 0.75), 3.65, z - d / 2 + j, 0.108, 0.018, 0xfff4d6, "lit");
    }
  }
  for (const s of [-1, 1]) {
    wallPanel(-5.35, 10.5 * s, 0.7, 11);
    wallPanel(-8.2, 5.15 * s, 5.6, 0.3);
    wallPanel(-11.15, 3.21 * s, 0.3, 3.58);
    put("lift", -8.16, 0, 4.97 * s, s > 0 ? pi : 0);
    board(-8.16, 2.99, s * 4.9, s > 0 ? pi : 0, 2.2, 0.39, s > 0 ? "A" : "B", "展示のみ", "Display only", charcoal);
    put("poster", -10.97, 0, s * 3.3, east);
    // Navy lightbox columns flank the paid hall. Leave the wide lane clear.
    put("column", -9.52, 0, s * 3.06, 0, 1.2, 1.2, 3.7 / 2.8);
    box(-9.52, 1.76, s * 3.06, 0.748, 3.18, 0.748, 0x202742, "metal");
    box(-9.52, 3.49, s * 3.06, 0.75, 0.28, 0.75, 0xe66c2c);
    put("poster", -9.14, 0.11, s * 3.06, east, 0.81, 1, 1.18);
    for (let z = 5; z < 16; z++) box(-4.992, 1.91, s * z, 0.015, 3.5, 0.013, 0x8d9292);
    put("column", 4, 0, s * 9, 0, 1, 1, 3.7 / 2.8);
    box(4, 1.45, s * 9, 0.625, 0.18, 0.625, green);
  }
  // The depth of the retail glass, shelf and fascia belongs to the collision envelope.
  box(5.16, 1.9, 0, 0.32, 3.8, 32, 0xbcb9af);
  wall(4.89, 1.9, 0, 1.1, 3.8, 32);
  if (typeof document !== "undefined") for (let j = 0; j < 6; j++)
    shopfront(b, signs, { x: 5, y: 0, z: (j - 2.5) * 32 / 6, yaw: west, w: 32 / 6 }, [9, 5, 14, 8, 12, 7][j]!, 2.7);
  // Gate array faces down local Z. Widen across the lanes only, preserving the reader pitch along the walk.
  put("gate", -5.95, 0, 0.005, west, 1.5);
  for (const [i, c] of [-1.79, -0.97, -0.15, 0.67, 1.79].entries()) {
    const z = 0.005 + c * 1.5;
    b.at(-5, 0, z, east, () => {
      gateReader(b, i === 0 || i === 4);
      for (const s of [-1, 1]) {
        box(0, 0.505, 0.655 * s, 0.35, 0.792, 0.015, 0x12864b);
        box(0, 0.39, 0.668 * s, 0.218, 0.11, 0.012, 0x85c34b);
        box(0.17 * s, 0.49, 0, 0.018, 0.68, 1.21, 0x30383a, "metal");
      }
    });
  }
  box(-5, 0.002, 0, 1.46, 0.004, 5.8, 0x4c5354, "stone");
  put("fence", -5, 0, -3.93, east, 2.14 / 3.6);
  wall(-5, 0.59, -3.93, 0.16, 1.18, 2.16);
  hang(-5, 2.78, 0, 5.9, 3.71, east);
  board(-4.96, 2.78, 0, east, 5.9, 0.6, "JR", "改札口　 ↑　中央線・総武線", "Ticket gates   /   Chuo & Sobu Lines", green, "#087039");
  board(-5.06, 2.78, 0, west, 5.9, 0.6, "↑", "出口　 左 北口　 右 南口", "Exit   /   North left   ·   South right", yellow, "#ffda48");
  // South end of the bank has a staffed window, lit reveal and counter.
  wall(-5.18, 1.8, 3.93, 1.56, 3.6, 2.14);
  b.at(-4.53, 0, 3.93, east, () => {
    box(0, 1.8, -1.42, 2.13, 3.6, 0.12, 0x9badae);
    box(0, 0.48, -0.48, 2.12, 0.96, 1, silver, "metal");
    box(0, 0.98, -0.2, 2.12, 0.08, 0.64, charcoal, "stone");
    box(0, 2.95, -0.64, 2.13, 1.5, 1.37, porcelain);
    box(0, 2.18, -0.56, 1.8, 0.036, 0.44, 0xfff7db, "lit");
    box(0, 1.69, 0, 2, 1, 0.02, 0x9fc6cd, "glass");
    for (const e of [-1, 1]) box(e, 1.6, -0.65, 0.105, 1.2, 1.41, silver, "metal");
    box(0.53, 1.19, -0.32, 0.42, 0.34, 0.05, charcoal, "metal", -0.18);
    board(0, 2.51, 0.105, 0, 1.93, 0.38, "i", "駅員窓口", "Information", green, "#fafaf6");
  });
  // Ticket wall, left to right for a player facing west: reserved seats, one ATM, ordinary machines.
  // Local x runs north along the wall from its south end, local z comes out of the wall.
  const cladding = 0x15803f, atm = 0x1466c6, lilac = 0xcdc4e6, bluegrey = 0x74839b, white = 0xf3f2ed, frame = 0x8b9094;
  const dark = 0x14191e, pale = 0xd9dcdc;
  const px = stage.quality === "low" ? 144 : 216;
  const face = (key: string, w: number, h: number, x: number, y: number, z: number, draw: Draw) => {
    if (typeof document !== "undefined") signs.add("ticket wall " + key, w, h, x, y, z, 0, px, draw);
  };
  // 0.45 m of bare wall separates the drinks machines from the south end of the bank.
  b.at(-5, 0, 12.05, east, () => {
    // One counter line at waist height is the skeleton. It stops only at the ATM.
    for (const [from, to] of [[0, 2.4], [3.55, 6.95]] as const) {
      const w = to - from, x = from + w / 2;
      box(x, 0.47, 0.29, w, 0.94, 0.58, white);
      box(x, 0.955, 0.31, w, 0.035, 0.62, silver, "metal");
      b.rod(x, 0.955, 0.62, 0.028, w, silver, "metal", 0, east);
    }
    // Green cladding swells below the screens into a sloped console with an apron.
    box(1.2, 1.485, 0.125, 2.4, 1.03, 0.25, cladding);
    box(1.2, 1.055, 0.385, 2.4, 0.17, 0.27, cladding);
    box(1.2, 1.28, 0.385, 2.4, 0.389, 0.03, cladding, "paint", -0.767);
    box(0.015, 1.24, 0.33, 0.03, 0.2, 0.16, cladding);
    for (const x of [0.68, 1.72]) {
      box(x, 1.85, 0.262, 0.72, 0.26, 0.025, lilac);
      box(x, 1.745, 0.2755, 0.72, 0.05, 0.004, white);
      // Upright screen in a grey-blue body set into the cladding.
      box(x, 1.47, 0.29, 0.72, 0.46, 0.1, bluegrey);
      box(x, 1.48, 0.345, 0.62, 0.38, 0.012, dark);
      box(x, 1.48, 0.3495, 0.54, 0.3, 0.004, 0x2c5f8f, "lit");
      face("seat screen", 0.54, 0.3, x, 1.48, 0.353, (g, W, H) => {
        g.fillStyle = "#0f1a24"; g.fillRect(0, 0, W, H);
        g.fillStyle = "#2f6fb0"; g.fillRect(0, 0, W, H * 0.16);
        for (const [i, c] of ["#3aa860", "#e0862a", "#2f8fd0", "#c8487c", "#7a57b8", "#d0a020"].entries()) {
          g.fillStyle = c; g.fillRect(W * (0.06 + (i % 3) * 0.31), H * (0.26 + Math.floor(i / 3) * 0.36), W * 0.26, H * 0.28);
        }
      });
      // Desk: a sloped operating surface with card slot, keypad and dish, then outlet and tray on the front.
      box(x, 1.095, 0.42, 0.72, 0.25, 0.36, bluegrey);
      box(x, 1.235, 0.44, 0.7, 0.03, 0.3, pale, "paint", 0.35);
      box(x, 1.246, 0.46, 0.22, 0.008, 0.12, dark, "paint", 0.35);
      box(x + 0.22, 1.234, 0.493, 0.12, 0.008, 0.1, 0x2a2f35, "paint", 0.35);
      box(x - 0.23, 1.24, 0.476, 0.11, 0.008, 0.035, dark, "paint", 0.35);
      box(x - 0.23, 1.241, 0.476, 0.07, 0.009, 0.012, 0x52e08a, "lit", 0.35);
      box(x - 0.12, 1.1, 0.602, 0.3, 0.05, 0.006, dark);
      box(x - 0.12, 1.14, 0.602, 0.3, 0.014, 0.006, 0xf2c230);
      box(x + 0.21, 1.07, 0.602, 0.18, 0.1, 0.006, dark);
      box(x + 0.21, 1.018, 0.612, 0.2, 0.012, 0.024, silver, "metal");
    }
    // The ATM kiosk stands on the floor. Its wings pass the counter line. The machine fills the booth to the floor:
    // dark grey hood and screen, operating ledge, white cabinet.
    box(2.975, 1.015, 0.06, 1.15, 2.03, 0.12, atm);
    box(2.975, 1.905, 0.3, 1.15, 0.25, 0.6, atm);
    for (const x of [2.49, 3.46]) {
      box(x, 1.045, 0.425, 0.18, 1.97, 0.85, atm);
      box(x, 0.03, 0.425, 0.2, 0.06, 0.87, silver, "metal");
    }
    box(2.975, 0.45, 0.37, 0.74, 0.9, 0.5, 0xecece7);
    box(2.975, 0.05, 0.622, 0.74, 0.1, 0.006, 0x9aa0a4);
    box(2.975, 0.74, 0.622, 0.34, 0.035, 0.006, dark);
    box(2.975, 0.715, 0.63, 0.36, 0.012, 0.02, silver, "metal");
    box(2.975, 0.99, 0.39, 0.74, 0.18, 0.54, 0x33383e);
    box(2.975, 1.0, 0.662, 0.42, 0.05, 0.006, dark);
    box(2.975, 0.965, 0.668, 0.44, 0.012, 0.02, silver, "metal");
    box(3.2, 1.083, 0.54, 0.16, 0.006, 0.14, 0x8a9096, "metal");
    box(2.72, 1.083, 0.56, 0.12, 0.006, 0.04, dark);
    box(2.72, 1.084, 0.56, 0.08, 0.007, 0.012, 0x52e08a, "lit");
    box(2.975, 1.4, 0.31, 0.74, 0.64, 0.38, 0x3a4047);
    box(2.975, 1.36, 0.54, 0.54, 0.38, 0.02, dark, "paint", -0.2);
    box(2.975, 1.362, 0.552, 0.46, 0.3, 0.004, 0x7f9db4, "lit", -0.2);
    box(2.975, 1.65, 0.502, 0.62, 0.06, 0.006, 0xecece7);
    face("atm head", 0.72, 0.17, 2.975, 1.905, 0.602, (g, W, H) => {
      g.fillStyle = "#1466c6"; g.fillRect(0, 0, W, H);
      text(g, "ATM", W / 2, H * 0.52, H * 0.72, "#fff", "center", W * 0.9, 850);
    });
    // Small sloped machines on a quiet white wall, with plain zone plates and one yellow panel at the end.
    box(5.25, 1.485, 0.025, 3.4, 1.03, 0.05, white);
    for (const [i, plate] of [green, 0xd4358c, 0xd4358c, 0x23272b, 0x23272b].entries()) {
      const x = 3.9 + i * 0.62;
      // Shallower than the counter, so only the sloped head shows above the line.
      put("kiosk", -5, 0, 12.05 - x, east, 0.78, 0.88, 0.9);
      box(x, 1.79, 0.06, 0.46, 0.28, 0.02, plate);
      box(x - 0.08, 1.06, 0.531, 0.24, 0.035, 0.006, dark);
      box(x + 0.17, 1.09, 0.531, 0.05, 0.02, 0.006, 0xf2b030, "lit");
      box(x, 0.985, 0.56, 0.32, 0.02, 0.07, silver, "metal");
    }
    box(6.75, 1.5, 0.065, 0.3, 0.5, 0.03, yellow);
    // Four lightboxes of unequal width in one grey frame lean out over the machines.
    b.at(0, 2, 0.05, 0, () => {
      b.matrix().multiply(new T.Matrix4().makeRotationX(0.24));
      box(3.475, 0.55, -0.15, 6.95, 1.1, 0.4, frame, "metal");
      const art: Draw[] = [(g, W, H) => {
        g.fillStyle = "#17994a"; g.fillRect(0, 0, W, H);
        g.fillStyle = "#f6f6ee"; g.fillRect(0, H * 0.17, W, H * 0.58);
        g.fillStyle = "#17994a"; g.fillRect(H * 0.09, H * 0.25, H * 0.42, H * 0.42);
        g.fillStyle = "#f6f6ee"; g.beginPath(); g.arc(H * 0.3, H * 0.46, H * 0.14, 0, 7); g.fill();
        text(g, "指定席券売機", H * 0.6, H * 0.4, H * 0.25, "#20261f", "left", W - H * 0.7, 800);
        text(g, "Reserved seats", H * 0.61, H * 0.63, H * 0.11, "#20261f", "left", W - H * 0.7, 500);
      }, (g, W, H) => {
        g.fillStyle = "#2590dc"; g.fillRect(0, 0, W, H);
        g.fillStyle = "#1466c6"; g.fillRect(0, 0, W, H * 0.38);
        text(g, "ATM", W / 2, H * 0.2, H * 0.26, "#fff", "center", W * 0.86, 850);
      }, (g, W, H) => {
        g.fillStyle = "#f8f8f3"; g.fillRect(0, 0, W, H);
      }, (g, W, H) => {
        // An invented network: random 45 degree runs, no real line or station.
        const r = rng(77);
        g.fillStyle = "#f8f8f3"; g.fillRect(0, 0, W, H);
        g.lineWidth = H * 0.014; g.lineJoin = "round";
        for (const c of ["#e0662a", "#2f8fd0", "#7a57b8", "#3aa860", "#d0a020", "#c8487c", "#55606a"]) {
          let x = W * 0.04, y = H * (0.26 + r() * 0.62);
          const stops = [[x, y]];
          g.strokeStyle = c; g.beginPath(); g.moveTo(x, y);
          while (x < W * 0.94) {
            const dx = W * (0.05 + r() * 0.09), turn = r();
            x = Math.min(W * 0.96, x + dx);
            y = Math.max(H * 0.22, Math.min(H * 0.92, y + (turn < 0.45 ? 0 : turn < 0.72 ? -1 : 1) * Math.min(dx, H * 0.16)));
            g.lineTo(x, y); stops.push([x, y]);
          }
          g.stroke();
          g.fillStyle = "#fff";
          for (const [sx, sy] of stops) { g.beginPath(); g.arc(sx!, sy!, H * 0.013, 0, 7); g.fill(); g.stroke(); }
        }
        text(g, "きっぷ　Tickets", W * 0.04, H * 0.11, H * 0.09, "#26302c", "left", W * 0.6, 700);
      }];
      let x = 0;
      for (const [i, w] of [2.4, 1.25, 1.2, 2.1].entries()) {
        box(x + w / 2, 0.55, 0.052, w - 0.07, 1.03, 0.012, [0x17994a, 0x2590dc, 0xf8f8f3, 0xf8f8f3][i]!, "lit");
        face("light " + i, w - 0.07, 1.03, x + w / 2, 0.55, 0.062, art[i]!);
        x += w;
      }
    });
  });
  // The player stops at the counter line, and at the ATM wings where they reach further out.
  wall(-4.685, 1, 8.575, 0.63, 2, 6.95);
  wall(-4.575, 1.02, 9.075, 0.85, 2.04, 1.15);
  for (const z of [-14, -13, 13, 14]) put("drink", -4.99, 0, z, east);
  for (const z of [-10.5, -9.45, -8.4, 15.2]) put("poster", -4.98, 0, z, east);
  for (const s of [-1, 1]) {
    hang(0, 2.82, s * 4.55, 5.3, 3.71);
    board(0, 2.82, s * 4.55, s > 0 ? 0 : pi, 5.3, 0.56, s > 0 ? "←" : "→", s > 0 ? "改札口　　　北口 ↑" : "改札口　　　南口 ↑",
      s > 0 ? "Ticket gates     /     North ↑" : "Ticket gates     /     South ↑");
    board(0, 2.78, s * 12, s > 0 ? pi : 0, 3.3, 0.62, "↑", s > 0 ? "南口" : "北口", s > 0 ? "South Exit" : "North Exit", yellow, "#ffda48");
    hang(0, 2.78, s * 12, 3.3, 3.71);
  }
  line(0, 0, 32, 0, 30);
  line(0, 0, 1.7, 0, 33.7);
  put("dots", 0, 0.006, 2, 0, 1, 0.1);
  line(-0.15, 0, 1.85, east, 8.35);
  line(-8.5, 0, 1.7, 0, 1.7);
  line(-8.65, 0, 0, east, 2.35);

  // Landing cuts are true voids. Each flight brings its own two sloped COL ramps and glass balustrades.
  put("stairs", -11, 0, 0, east);
  put("stairs", -26, 4, 7.5, east);
  put("stairs", -21.4, 4, -7.5, west);
  for (const s of [-1, 1]) {
    box(-16.2, 2.9, s * 1.51, 10.4, 5.8, 0.18, 0xcac8bd);
    box(-16.2, 5.76, s * 1.39, 10.4, 0.068, 0.1, 0xfff6db, "lit");
    put("guard", -23.7, 4, s * 9.4, 0, 4.6 / 3.6);
    line(-23.7, 4, 7.5 * s, s > 0 ? 0 : pi, 7.5);
  }
  // West side has the local opening. East has two openings, for the concourse and rapid.
  for (const [x, a, c] of [[-26, -9.5, 6.08], [-26, 8.92, 9.5], [-21.4, -9.5, -8.92],
    [-21.4, -6.08, -1.42], [-21.4, 1.42, 9.5]] as const) {
    const n = Math.ceil((c - a) / 4), d = (c - a) / n;
    for (let i = 0; i < n; i++) put("guard", x, 4, a + d * (i + 0.5), east, d / 3.6);
  }
  board(-11, 3, 0, east, 2.86, 0.51, "↑", "1–4　ホーム", "Platforms via M2F");
  hang(-11, 3, 0, 2.86, 3.71, east);
  // Read both directions through the stair opening. Suspend the stack beyond the landing rail.
  hang(-26.8, 5.49, 0, 2.12, 6.25, east);
  for (const s of [-1, 1]) {
    const local = s > 0, yaw = local ? east : west, color = local ? yellow : 0xed651b;
    const x = local ? -26 : -21.4, z = 7.5 * s;
    const name = local ? "中央・総武線 各駅停車" : "中央線 快速";
    const en = local ? "Chuo–Sobu Local" : "Chuo Rapid";
    const no = local ? "1·2" : "3·4";
    // The deck underside is at 6.43 m. Keep the entire sign below it, including its frame.
    board(x, 6.14, z, yaw, 2.88, 0.43, no, name + " ↑", en, color);
    hang(x, 6.14, z, 2.88, 6.44, yaw);
    board(-26.8, local ? 5.99 : 5.49, 0, east, 2.12, 0.43, no, local ? "← 各駅停車" : "→ 快速", en, color);
    board(-23.7, 6.14, s * 4.7, local ? 0 : pi, 3.12, 0.43, "改", local ? "改札口 →" : "← 改札口", "Ticket gates   ·   1F", yellow, "#ffda48");
    // Facing south the local stair is west. Facing north the rapid stair is east.
    board(-23.7, 6.14, s * 4.6, local ? pi : 0, 3.12, 0.43, no, "→ " + name, en, color);
    hang(-23.7, 6.14, s * 4.65, 3.12, 6.44);
    line(-23.7, 4, z, yaw, 2.3);
  }
  line(-21.4, 4, 0, east, 2.15);
  board(-21.5, 6.02, 0, west, 2.7, 0.36, "↓", "改札口　1F", "Exit to gates", yellow, "#ffda48");
  // Cloak service cavities below the island decks, leaving the skylit stair slots visible from M2F.
  for (const s of [-1, 1]) {
    box(-23.7, 5.33, s * 10.1, 5.2, 3.98, 0.22, 0xb1bab9);
    box(-23.7, 6.83, s * 9.94, 4.9, 0.075, 0.17, 0xfff6e2, "lit");
  }
  squares(stage, { b, box, board, signs }, paving);
  finish();
}

function squares(stage: Drawing, { b, box, board, signs }: Pick<ReturnType<Drawing["section"]>, "b" | "box" | "board" | "signs">,
  paving: (x: number, y: number, z: number, w: number, d: number, outdoor: boolean) => void) {
  const { wall, put } = stage, rand = rng(2527);
  box(0, -0.29, 0, 410, 0.34, 410, 0x65686c, "stone");
  for (const s of [-1, 1]) {
    const south = s > 0, yaw = south ? 0 : pi;
    paving(0, 0, s * 24.5, 24, 17, true);
    // The two shop blocks frame an uninterrupted view to the opposite square.
    for (const e of [-1, 1]) {
      box(e * 16, 1.59, s * 10.55, 22, 3.18, 10.9, 0xbfbdb8);
      box(e * 16, 4.71, s * 13.3, 22, 3.06, 5.4, 0xbfbdb8);
      wall(e * 8.5, 2, s * 15.95, 7, 4, 0.15);
      if (typeof document !== "undefined") for (const x of [7, 11, 15, 19])
        shopfront(b, signs, { x: x * e, y: -0.01, z: s * 16.01, yaw, w: 4 }, x + e + (south ? 4 : 0));
      wall(e * 8.5, 1.55, s * 16.34, 7, 3.1, 0.68);
      const pal = south && e < 0;
      for (let j = 0; j < 6; j++) {
        if (pal && (j === 2 || j === 3)) continue;
        put("rail", e * 11.93, 0, s * (33 - 2.83 * j), yaw, 1, 2.83 / 3);
      }
      for (const x of [4.36, 10.78]) {
        const z = s * (south ? 19.25 : 21.25);
        put("column", e * x, 0, z, 0, 1, 1, 3.73 / 2.8);
        box(e * x, 0.52, z, 0.64, 1.04, 0.64, charcoal, "metal");
      }
      put("light", e * 7.7, 0, s * 30.6, yaw);
      if (pal) {
        put("planter", -9.75, 0, 31.8);
        put("bench", -7.8, 0, 29.8, yaw);
        const palTrees = rng(2713);
        for (const x of [-35, -41]) tree(b, x, -0.12, 26, palTrees);
        // Preserve the southeast trees and north hotel sequence. The old corner
        // drew 21 values per tree plus a position for each of five street trees.
        for (let i = 0; i < 2 * 21 + 5 * (1 + 21); i++) rand();
        southPal(stage, b, signs);
        continue;
      }
      put("bench", e * 7.8, 0, s * 25.2, yaw);
      for (const z of [23, 28.3, 31.8]) put("planter", e * 9.75, 0, s * z);
      for (const z of [23, 28.3]) {
        tree(b, e * 8.3, 0, s * z, rand);
        wall(e * 8.3, 1.4, s * z, 0.48, 2.8, 0.48);
      }
      for (let j = 0; j < 5; j++) tree(b, e * (16 + 6 * j), -0.12, s * (25 + rand() * 5), rand);
    }
    for (let i = 0; i < 8; i++) put("rail", -12 + i * 3, 0, s * 32.92, west);
    for (let x = -9; x <= 9; x++) box(x, -0.11, 36 * s, 0.46, 0.015, 4, 0xece6d7, "stone");
    for (let x = -120; x <= 120; x += 6) box(x, -0.11, 30 * s, 2.87, 0.016, 0.14, 0xebe7d6);
    const depth = south ? 4.25 : 6.5, front = 16 + depth;
    box(0, 3.86, s * (16 + depth / 2), 26, 0.4, depth, 0xf0ede5);
    box(0, 4.12, s * front, 26, 0.115, 0.14, silver, "metal");
    for (let x = -12; x <= 12; x += 2) {
      box(x, 3.645, s * (16 + depth / 2), 0.064, 0.05, depth, 0x939a9e);
      box(x, 3.603, s * (front - 0.5), 1.81, 0.057, 0.135, 0xfff7e5, "lit");
    }
    board(0, 3.95, s * (front + 0.1), yaw, 7.94, 0.85, "JR", south ? "高円寺駅　 南口" : "高円寺駅　 北口",
      south ? "Kōenji Station    South" : "Kōenji Station    North", green, "#fbfbf6");
    box(0, 4.94, 15.8 * s, 10, 2.1, 0.4, 0xe7e3d9);
    for (let i = -9; i <= 9; i++) box(i * 0.52, 4.94, 16.02 * s, 0.023, 1.95, 0.045, silver);
  }
  // North hotel bridges the opening. Staggered curtains and a recessed ribbon window break up the street wall.
  box(-5, 13.87, -18.92, 46, 19.6, 6.12, 0xdfcdb0);
  for (const s of [-1, 1]) {
    const z = -18.92 + s * 3.09;
    box(-5, 6.28, z, 46.1, 4.27, 0.13, 0x948a7e);
    box(-5, 8.5, z, 46.2, 0.23, 0.31, 0xf1ece3);
    box(-5, 23.61, z, 46.2, 0.37, 0.37, 0xc8bba4);
    for (let i = 0; i < 20; i++) for (let j = 0; j < 6; j++) {
      const x = -26.85 + i * 2.3, y = j === 0 ? 6.25 : 7.36 + 2.88 * j;
      const width = j ? 0.86 : 1.88;
      box(x, y, z + s * 0.09, width + 0.13, 1.36, 0.1, 0x817b70);
      box(x, y, z + s * 0.152, width, 1.26, 0.038, rand() > 0.8 ? 0xb8afa0 : 0x475966, "metal");
      box(x, y - 0.64, z + s * 0.18, width + 0.14, 0.075, 0.19, silver);
      box(x + 0.14, y, z + s * 0.18, 0.034, 1.25, 0.04, silver);
    }
    board(-17, 21.36, z + s * 0.26, s > 0 ? 0 : pi, 8.34, 1.46, "H", "高円寺", "STATION HOTEL", 0x785944, "#f3ebd9");
  }
}
