// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
/**
 * Store-interior inspection only (storeInterior.ts): small three-dimensional product vignettes on the existing
 * counters of one floor, and soft contact shadows under them. Generic goods by the floor's directory category
 * (food hall, restaurants, cosmetics …); no brands, tenants or text. Each item sits only where a scan of the floor's
 * own rendered geometry finds the bare counter top with nothing over it, so nothing floats or cuts through fittings.
 * Each item stands on a display fixture of its kind (glass case, tray or plinth) inside that same scanned footprint.
 * Restaurant floors get a sample window instead: one shopper-facing row of fewer, larger sets (set meals on lacquer
 * trays, a plated main, tea, raised menu cards with abstract ink and no text) on timber plinths, no two neighbours alike.
 */
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { CounterBox, Vec3 } from "./storeInteriorViews.ts";

export type GoodsKind =
  | "cake" | "puffs" | "bento" | "sushi" | "deli" | "fruit" | "macarons" | "wagashi"
  | "plated" | "teaset" | "perfume" | "lipstick" | "watch" | "bag" | "knits" | "vase"
  | "trayset" | "bowlset" | "teatray" | "menucard";

/** A restaurant floor's sample-window sets: set meals on lacquer trays, a plated main, tea, and raised menu cards. */
const DINING: readonly GoodsKind[] = ["trayset", "bowlset", "plated", "teatray", "menucard"];

/** Item kinds shown on a floor of the given directory category (depato-floors.json `category`). */
export function goodsFor(category: string): readonly GoodsKind[] {
  if (category === "sweets") return ["cake", "puffs", "macarons", "wagashi"];
  if (/food|食品|菓子|deli|grocer/i.test(category)) return ["cake", "puffs", "bento", "sushi", "deli", "fruit", "macarons", "wagashi"];
  if (/restaurant|dining|cafe|レストラン|飲食/i.test(category)) return DINING;
  if (/cosmetic|beauty|化粧/i.test(category)) return ["perfume", "lipstick", "watch"];
  if (/accessor|jewel|雑貨/i.test(category)) return ["bag", "watch", "perfume"];
  if (/women|men|kids|fashion|服/i.test(category)) return ["knits", "bag"];
  if (/living|home|interior/i.test(category)) return ["vase", "teaset"];
  return ["vase", "knits"];
}

const MATTE: ReadonlySet<GoodsKind> = new Set(["bag", "knits", "deli", "fruit", "menucard"]);
const TINTED: Partial<Record<GoodsKind, readonly string[]>> = {
  bag: ["#7b2d26", "#c49a6c", "#2a2523", "#e8dccb", "#3a4a6b", "#5e6b4a"],
  knits: ["#ffffff", "#f3e6d4", "#dfe4ea", "#f6dede"],
  // Near-white multipliers over the vertex colours: a neighbouring run of one counter reads as one batch or variety
  // (warm sponge, strawberry rose, matcha, chestnut), not as a stamped copy.
  cake: ["#ffffff", "#ffeedd", "#ffe2e4", "#f2f7dc", "#f1e2cc"],
  puffs: ["#ffffff", "#ffe9cf", "#f7dcc0", "#fff3e4"],
  macarons: ["#ffffff", "#ffe8ee", "#eaf6ee", "#f4ecff"],
  wagashi: ["#ffffff", "#ffe6ea", "#eef5dc", "#f6e8d2"],
  sushi: ["#ffffff", "#ffe9e0", "#fff3dc", "#f3ece4"],
  bento: ["#ffffff", "#ffeedd", "#f3f1e6", "#ffe6dc"],
  deli: ["#ffffff", "#fff0d8", "#e9f4dc", "#ffe4d6"],
  fruit: ["#ffffff", "#fff0d0", "#ffe0d8", "#f2f4d6"],
  plated: ["#ffffff", "#fff1e0", "#f2ece4"],
  perfume: ["#ffffff", "#fbe9e6", "#ebeef7", "#f6f0dc"],
  lipstick: ["#ffffff", "#f8e4e6", "#f3e9e0", "#ffeceb"],
};

/** Deterministic 0..1 hash of two integers. */
function hash2(a: number, b: number) {
  let h = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

// ---------------------------------------------------------------------------------------------------------------
// Item geometry: local frame, origin at the base centre, x along the counter, z across, metres.

type Builder = (part: (g: THREE.BufferGeometry, hex: string) => void, rand: () => number) => void;

const cyl = (r: number, h: number, x = 0, y = 0, z = 0, seg = 20, rTop = r) =>
  new THREE.CylinderGeometry(rTop, r, h, seg).translate(x, y + h / 2, z);
const box = (w: number, h: number, d: number, x = 0, y = 0, z = 0) => new THREE.BoxGeometry(w, h, d).translate(x, y + h / 2, z);
const ball = (r: number, x: number, y: number, z: number, sy = 1, seg = 12) =>
  new THREE.SphereGeometry(r, seg, Math.max(6, seg * 0.6 | 0)).scale(1, sy, 1).translate(x, y, z);
const egg = (rx: number, ry: number, rz: number, x: number, y: number, z: number, seg = 10) =>
  new THREE.SphereGeometry(1, seg, Math.max(6, seg * 0.6 | 0)).scale(rx, ry, rz).translate(x, y, z);
const turned = (pts: readonly (readonly [number, number])[], seg: number) => new THREE.LatheGeometry(pts.map(([u, v]) => new THREE.Vector2(u, v)), seg);

// Restaurant samples. Their diner sits on +z (the aisle) facing -z, so the diner's left is -x.
type Part = Parameters<Builder>[0];
/**
 * A turned bowl of rim radius r and height h standing at (x, y, z): foot, wall, rim, back down inside to its fill
 * line (share of h, at least 0.4) and closed there. Returns the fill's top and radius for what lies in it.
 */
function vessel(part: Part, hex: string, r: number, h: number, x: number, y: number, z: number, fill = 0.72, seg = 14) {
  const t = Math.min(0.004, r * 0.08), fr = r * (0.8 + (fill - 0.4) / 3) - t;
  part(turned([[0, 0], [r * 0.5, 0], [r * 0.8, h * 0.4], [r, h], [r - t, h], [fr, h * fill], [0, h * fill]], seg).translate(x, y, z), hex);
  return { y: y + h * fill, r: fr };
}
/** A lacquer tray (l × w, rim 22 mm) with its floor in a second lacquer; returns the floor height. */
function lacquerTray(part: Part, l: number, w: number, rim: string, floor: string) {
  part(box(l, 0.012, w), rim);
  part(box(l - 0.02, 0.001, w - 0.02, 0, 0.012), floor);
  for (const s of [1, -1]) {
    part(box(l, 0.01, 0.01, 0, 0.012, s * (w / 2 - 0.005)), rim);
    part(box(0.01, 0.01, w - 0.02, s * (l / 2 - 0.005), 0.012, 0), rim);
  }
  return 0.013;
}
/** Plain wooden chopsticks along the front of a tray at depth z, their left ends on a ceramic rest. */
function chopsticks(part: Part, y: number, z: number) {
  part(box(0.028, 0.008, 0.012, -0.12, y, z), "#e4ddcf");
  for (const dz of [-0.005, 0.005]) part(new THREE.BoxGeometry(0.21, 0.006, 0.0065).rotateZ(-0.035).translate(-0.02, y + 0.0068, z + dz), "#c9a26b");
}

const BUILDERS: Record<GoodsKind, Builder> = {
  cake(part) {
    part(cyl(0.115, 0.006), "#f7f3ec");
    part(cyl(0.095, 0.062, 0, 0.006), "#f6ead8");
    part(cyl(0.097, 0.012, 0, 0.03, 0, 24), "#e7c48f");
    part(cyl(0.062, 0.046, 0, 0.068), "#fbf2e4");
    part(cyl(0.063, 0.005, 0, 0.113), "#b3263a");
    for (let i = 0; i < 9; i++) {
      const a = i / 9 * Math.PI * 2;
      part(ball(0.012, Math.cos(a) * 0.08, 0.075, Math.sin(a) * 0.08, 1.15, 10), "#c8202c");
      part(ball(0.009, Math.cos(a + 0.35) * 0.083, 0.07, Math.sin(a + 0.35) * 0.083, 0.9, 8), "#fffaf2");
    }
    part(ball(0.015, 0, 0.128, 0, 1.2, 10), "#d0222e");
    part(box(0.03, 0.002, 0.012, 0.012, 0.13, 0.004), "#4d7a2f");
  },
  puffs(part) {
    // Lacquer-edged board, a paper liner, and a fluted paper cup under each puff.
    part(box(0.27, 0.012, 0.2), "#3a2a22");
    part(box(0.25, 0.003, 0.18, 0, 0.012), "#f1e8da");
    const crust = ["#d49a51", "#c78746", "#dfae66"];
    for (let i = 0; i < 3; i++) for (let j = 0; j < 2; j++) {
      const x = (i - 1) * 0.08, z = (j - 0.5) * 0.085;
      part(cyl(0.02, 0.02, x, 0.0145, z, 10, 0.03), "#e3d2b3");
      part(ball(0.033, x, 0.042, z, 0.78, 14), crust[(i + j * 2) % 3]!);
      part(ball(0.022, x, 0.06, z, 0.6, 10), "#f8f2e7");
    }
  },
  bento(part, rand) {
    part(box(0.25, 0.042, 0.18), "#141212");
    part(box(0.235, 0.004, 0.165, 0, 0.04), "#8e1b1b");
    part(box(0.1, 0.022, 0.15, -0.065, 0.026), "#f5f2ea");
    part(box(0.004, 0.02, 0.165, -0.0095, 0.034), "#141212");
    part(box(0.07, 0.003, 0.05, 0.06, 0.04, -0.045), "#4a8a3a");
    part(ball(0.009, -0.065, 0.05, 0, 1, 8), "#b3263a");
    part(box(0.065, 0.018, 0.055, 0.03, 0.03, -0.045), "#e57a50");
    part(box(0.05, 0.022, 0.04, 0.09, 0.03, -0.045), "#f2c94c");
    for (let i = 0; i < 5; i++) part(ball(0.013, 0.02 + rand() * 0.09, 0.05, 0.03 + rand() * 0.04, 0.8, 8), i % 2 ? "#4e8a3a" : "#7aa246");
    part(ball(0.012, 0.095, 0.048, 0.055, 0.7, 8), "#d4567a");
  },
  sushi(part) {
    part(cyl(0.125, 0.012, 0, 0, 0, 28), "#1b1717");
    part(cyl(0.118, 0.002, 0, 0.012, 0, 28), "#2c2523");
    part(new THREE.TorusGeometry(0.12, 0.004, 6, 28).rotateX(Math.PI / 2).translate(0, 0.013, 0), "#6e1a16");
    part(box(0.215, 0.0025, 0.14, 0, 0.0125), "#5f8f3f");
    const tops = ["#e0573f", "#f08a5d", "#f4e9d8", "#c9302c", "#f7b733", "#f08a5d", "#e0573f", "#e9d6b7"];
    tops.forEach((hex, i) => {
      const x = ((i % 4) - 1.5) * 0.052, z = (i < 4 ? -1 : 1) * 0.034;
      part(box(0.044, 0.02, 0.024, x, 0.014, z), "#f2efe7");
      part(box(0.05, 0.008, 0.029, x, 0.032, z), hex);
    });
    part(ball(0.016, 0.085, 0.024, 0.07, 0.6, 8), "#f2a7b0");
    part(ball(0.012, -0.085, 0.022, 0.072, 0.6, 8), "#7aa246");
  },
  deli(part, rand) {
    // Dark slate tray with a paper liner, three separate salads so light and dark food read apart.
    part(box(0.26, 0.042, 0.18), "#2f2e2c");
    part(box(0.24, 0.004, 0.16, 0, 0.04), "#ece5d6");
    const mounds = [-0.075, 0, 0.075];
    const base = ["#6f9a3c", "#d9a441", "#8a4a2c"];
    const bits = [["#d2382c", "#f4efe2", "#a9cf6a"], ["#f2c230", "#f4efe2", "#e46b2e"], ["#d8b077", "#5b2f1c", "#c9772f"]];
    mounds.forEach((mx, m) => part(ball(0.046, mx, 0.044, 0, 0.55, 14).scale(1, 1, 1.35), base[m]!));
    for (let i = 0; i < 21; i++) {
      const m = i % 3, a = rand() * Math.PI * 2, r = Math.sqrt(rand()) * 0.032;
      part(ball(0.008 + rand() * 0.006, mounds[m]! + Math.cos(a) * r, 0.062 + rand() * 0.004, Math.sin(a) * r * 1.3, 0.8, 8), bits[m]![(i / 3 | 0) % 3]!);
    }
  },
  fruit(part) {
    part(cyl(0.085, 0.05, 0, 0, 0, 20, 0.115), "#a87b4c");
    part(cyl(0.112, 0.008, 0, 0.046, 0, 20), "#8c6239");
    const ring = (n: number, r: number, y: number, rad: number, colors: string[]) => {
      for (let i = 0; i < n; i++) {
        const a = i / n * Math.PI * 2 + y * 9;
        part(ball(rad, Math.cos(a) * r, y, Math.sin(a) * r, 0.95, 12), colors[i % colors.length]!);
      }
    };
    ring(7, 0.066, 0.082, 0.034, ["#f39222", "#c7262e", "#f39222", "#d9c247"]);
    ring(3, 0.036, 0.13, 0.033, ["#c7262e", "#f39222", "#e0b23c"]);
    part(ball(0.032, 0, 0.17, 0, 0.95, 12), "#f39222");
    part(box(0.004, 0.016, 0.004, 0, 0.198, 0), "#5b3d22");
  },
  macarons(part) {
    part(box(0.28, 0.01, 0.1), "#fbf8f3");
    const shells = ["#f4b6c2", "#b8e0d2", "#f7e1a1", "#d6c1f0", "#f3c6a5", "#a8d8f0"];
    for (let i = 0; i < 6; i++) for (let j = 0; j < 2; j++) {
      const x = (i - 2.5) * 0.043, z = (j - 0.5) * 0.045, hex = shells[(i + j * 3) % shells.length]!;
      part(cyl(0.018, 0.009, x, 0.01, z, 16), hex);
      part(cyl(0.0155, 0.006, x, 0.019, z, 16), "#fdf3e1");
      part(cyl(0.018, 0.009, x, 0.025, z, 16, 0.014), hex);
    }
  },
  wagashi(part) {
    part(box(0.26, 0.012, 0.16), "#7d1d1d");
    part(box(0.25, 0.002, 0.15, 0, 0.012), "#1a1212");
    const tones = ["#f6c5cf", "#a7c957", "#fdf0d5", "#b56576", "#f2d0a4", "#c3d9b0"];
    tones.forEach((hex, i) => {
      const x = ((i % 3) - 1) * 0.075, z = (i < 3 ? -1 : 1) * 0.038;
      part(ball(0.025, x, 0.03, z, 0.72, 14), hex);
      if (i % 2 === 0) part(box(0.022, 0.003, 0.01, x + 0.012, 0.046, z), "#4d7a2f");
    });
  },
  plated(part) {
    // A plated main: rimmed white plate, a glazed main on its sauce, greens, carrot and a potato wedge; knife and fork
    // lie on the plinth either side.
    part(turned([[0, 0], [0.07, 0], [0.076, 0.007], [0.125, 0.018], [0.122, 0.021], [0.082, 0.013], [0, 0.013]], 20), "#f6f3ed");
    part(cyl(0.06, 0.002, 0.012, 0.013, -0.008, 16), "#4a1a10");
    part(egg(0.05, 0.02, 0.038, 0.012, 0.034, -0.008, 12), "#6b3a1f");
    part(egg(0.016, 0.014, 0.016, -0.058, 0.026, 0.032, 8), "#4f8a36");
    part(egg(0.015, 0.013, 0.015, -0.068, 0.025, -0.006, 8), "#3f7a2e");
    part(egg(0.02, 0.008, 0.01, -0.04, 0.02, 0.056, 8), "#e07a2e");
    part(box(0.035, 0.014, 0.02, 0.058, 0.013, 0.045), "#e6c060");
    part(box(0.012, 0.003, 0.2, -0.152, 0, 0), "#cfcfca");
    part(box(0.014, 0.003, 0.2, 0.152, 0, 0), "#cfcfca");
  },
  trayset(part) {
    // Set meal on a black lacquer tray: rice front left, soup front right, a grilled main on a long plate back right,
    // a small dish back left, chopsticks on a rest along the front.
    const f = lacquerTray(part, 0.36, 0.27, "#1b1412", "#2a1d19");
    const rice = vessel(part, "#cdd6cf", 0.056, 0.062, -0.09, f, 0.035);
    part(egg(rice.r * 0.96, 0.017, rice.r * 0.96, -0.09, rice.y, 0.035), "#f6f3ea");
    const soup = vessel(part, "#8c2219", 0.054, 0.066, 0.09, f, 0.035, 0.8);
    part(cyl(soup.r - 0.001, 0.002, 0.09, soup.y, 0.035, 14), "#a5713a");
    part(box(0.014, 0.008, 0.014, 0.078, soup.y, 0.03), "#efe8d8");
    part(box(0.012, 0.007, 0.012, 0.1, soup.y, 0.05), "#efe8d8");
    part(box(0.17, 0.012, 0.08, 0.06, f, -0.075), "#d3ccbf");
    part(egg(0.058, 0.016, 0.026, 0.05, f + 0.012, -0.075), "#b8783f");
    for (const x of [0.035, 0.065]) part(box(0.006, 0.003, 0.02, x, f + 0.0255, -0.075), "#5b3420");
    part(egg(0.014, 0.012, 0.014, 0.123, f + 0.012, -0.062, 8), "#f2efe8");
    part(box(0.032, 0.002, 0.02, 0.123, f + 0.012, -0.095), "#4f7a33");
    const side = vessel(part, "#2f3d60", 0.04, 0.034, -0.11, f, -0.075, 0.7, 12);
    part(egg(side.r * 0.85, 0.012, side.r * 0.85, -0.11, side.y, -0.075, 8), "#a8652f");
    part(box(0.018, 0.003, 0.01, -0.105, side.y + 0.009, -0.075), "#5c8a3a");
    chopsticks(part, f, 0.108);
  },
  bowlset(part) {
    // Vermilion tray with a large noodle bowl: amber broth, two sliced rounds, a halved egg, scallion and a standing
    // dark sheet that lifts its silhouette; pickles in a small dish, chopsticks on a rest.
    const f = lacquerTray(part, 0.36, 0.27, "#7a1b14", "#5e1510");
    const bx = 0.025, bz = -0.02, b = vessel(part, "#1f1b1b", 0.095, 0.085, bx, f, bz, 0.78, 20);
    part(cyl(b.r - 0.001, 0.002, bx, b.y, bz, 20), "#c48a45");
    const top = b.y + 0.002;
    [[0.035, -0.012], [0.022, 0.03]].forEach(([dx, dz], i) => part(cyl(0.027, 0.005, bx + dx!, top + i * 0.004, bz + dz!, 12), "#b07a52"));
    part(egg(0.022, 0.012, 0.016, bx - 0.04, top, bz + 0.005), "#f3eee2");
    part(egg(0.011, 0.006, 0.008, bx - 0.04, top + 0.009, bz + 0.005, 8), "#e39a2c");
    for (const [dx, dz] of [[-0.012, -0.035], [0.002, -0.05], [-0.025, -0.045], [-0.03, 0.035]]) part(box(0.008, 0.004, 0.008, bx + dx!, top, bz + dz!), "#6aa33f");
    part(new THREE.BoxGeometry(0.05, 0.06, 0.003).translate(0, 0.03, 0).rotateX(-0.35).translate(bx, b.y, bz - 0.055), "#142019");
    const dish = vessel(part, "#e8e2d6", 0.038, 0.022, -0.128, f, -0.07, 0.6, 12);
    part(egg(dish.r * 0.8, 0.01, dish.r * 0.8, -0.128, dish.y, -0.07, 8), "#e3bf4f");
    chopsticks(part, f, 0.108);
  },
  teatray(part) {
    // Tea on a small black tray: a pale-glazed bowl of whisked green tea, and a pink sweet with a pick on a
    // paper-lined plate.
    const f = lacquerTray(part, 0.3, 0.22, "#1b1412", "#3a1c14");
    const bowl = vessel(part, "#d9cdb5", 0.06, 0.072, -0.065, f, 0, 0.7, 16);
    part(cyl(bowl.r - 0.001, 0.002, -0.065, bowl.y, 0, 16), "#6f9234");
    part(cyl(0.05, 0.008, 0.075, f, 0.01, 16), "#e6ded0");
    part(new THREE.BoxGeometry(0.06, 0.0015, 0.06).rotateY(0.3).translate(0.075, f + 0.00875, 0.01), "#f4f1ea");
    part(egg(0.026, 0.02, 0.022, 0.07, f + 0.029, 0.005, 12), "#c76d7e");
    part(new THREE.BoxGeometry(0.065, 0.003, 0.004).rotateY(-0.2).translate(0.08, f + 0.011, 0.042), "#8a6a45");
  },
  menucard(part) {
    // A raised menu card in a walnut foot, leaning back from the aisle: cream paper, a lacquer-red heading bar and
    // abstract ink rows with a short mark at each row's end (no text).
    part(box(0.17, 0.02, 0.07, 0, 0, -0.012), "#3b2618");
    const lean = (g: THREE.BufferGeometry) => g.rotateX(-0.22).translate(0, 0.012, 0);
    part(lean(new THREE.BoxGeometry(0.15, 0.2, 0.004).translate(0, 0.1, 0)), "#e2d5bb");
    const ink = (w: number, h: number, x: number, y: number, hex: string) => part(lean(new THREE.BoxGeometry(w, h, 0.0012).translate(x, y, 0.0028)), hex);
    ink(0.07, 0.014, 0, 0.172, "#8b2b1d");
    [0.085, 0.07, 0.09, 0.06].forEach((w, i) => {
      ink(w, 0.007, -0.06 + w / 2, 0.135 - i * 0.03, "#2c2420");
      ink(0.018, 0.007, 0.052, 0.135 - i * 0.03, "#2c2420");
    });
  },
  teaset(part) {
    part(box(0.28, 0.012, 0.16), "#3b2418");
    part(ball(0.05, -0.05, 0.052, 0, 0.82, 16), "#3d4b3a");
    part(cyl(0.012, 0.012, -0.05, 0.09, 0, 12), "#2f3a2d");
    // Spout: from the pot's flank, tilted up and out.
    part(cyl(0.007, 0.05, 0, 0, 0, 8, 0.004).rotateZ(-0.9).translate(-0.005, 0.035, 0), "#3d4b3a");
    part(new THREE.TorusGeometry(0.032, 0.004, 6, 18, Math.PI).translate(-0.05, 0.092, 0), "#2b2b2b");
    for (const z of [-0.04, 0.04]) {
      part(cyl(0.021, 0.04, 0.075, 0.012, z, 16, 0.025), "#efe9dd");
      part(cyl(0.022, 0.003, 0.075, 0.046, z, 16), "#8bb174");
    }
  },
  perfume(part) {
    part(box(0.24, 0.016, 0.11), "#e6dccd");
    part(box(0.24, 0.005, 0.005, 0, 0.016, 0.0525), "#b8924a");
    part(box(0.24, 0.005, 0.005, 0, 0.016, -0.0525), "#b8924a");
    const tints = ["#e8b3a8", "#d9c27a", "#b8c7d9"];
    tints.forEach((hex, i) => {
      const x = (i - 1) * 0.075, h = 0.06 + (i % 2) * 0.018;
      part(box(0.046, h, 0.03, x, 0.016, 0), hex);
      part(box(0.03, h * 0.7, 0.018, x, 0.024, 0.0), "#f7efe4");
      part(cyl(0.011, 0.024, x, 0.016 + h, 0, 14), "#c9a45c");
    });
  },
  lipstick(part) {
    part(box(0.27, 0.022, 0.08), "#e8dfd2");
    part(box(0.27, 0.006, 0.006, 0, 0.022, 0.037), "#b8924a");
    part(box(0.27, 0.06, 0.01, 0, 0.022, -0.036), "#1f1f1f");
    const reds = ["#9b1b30", "#c2185b", "#e35d6a", "#b5523b", "#7d2033", "#e88d8d", "#c0392b", "#8e3b46"];
    reds.forEach((hex, i) => {
      const x = (i - 3.5) * 0.031;
      part(cyl(0.009, 0.034, x, 0.022, 0.008, 14), "#b8924a");
      part(cyl(0.0068, 0.018, x, 0.056, 0.008, 14, 0.004), hex);
    });
  },
  watch(part) {
    part(box(0.27, 0.014, 0.12), "#1d1d1d");
    part(box(0.26, 0.004, 0.11, 0, 0.014), "#3b1f2b");
    for (const x of [-0.085, 0, 0.085]) {
      part(box(0.055, 0.045, 0.04, x, 0.018, 0), "#2b2b2b");
      part(cyl(0.021, 0.008, 0, 0, 0, 24).rotateX(Math.PI / 2).translate(x, 0.08, 0.022), "#d8d2c4");
      part(new THREE.TorusGeometry(0.021, 0.003, 6, 24).translate(x, 0.08, 0.027), "#c9a45c");
      part(box(0.03, 0.05, 0.004, x, 0.03, 0.021), "#4a3428");
    }
  },
  bag(part) {
    part(box(0.17, 0.115, 0.075, 0, 0.004), "#ffffff");
    part(box(0.172, 0.04, 0.077, 0, 0.08), "#ececec");
    part(new THREE.TorusGeometry(0.048, 0.006, 6, 18, Math.PI).translate(0, 0.119, 0), "#ffffff");
    part(box(0.02, 0.014, 0.006, 0, 0.088, 0.04), "#c9a45c");
    for (const x of [-0.07, 0.07]) part(cyl(0.005, 0.004, x, 0, 0.03, 8), "#c9a45c");
  },
  knits(part) {
    const tones = ["#f3e6d4", "#c49a6c", "#9aa3ad", "#7b2d26"];
    tones.slice(0, 3).forEach((hex, i) => {
      part(box(0.22 - i * 0.006, 0.028, 0.16 - i * 0.004, (i - 1) * 0.004, i * 0.028, (i % 2 ? 1 : -1) * 0.003), hex);
      part(box(0.2 - i * 0.006, 0.006, 0.006, (i - 1) * 0.004, i * 0.028 + 0.011, 0.08 - i * 0.002), hex);
    });
  },
  vase(part) {
    const profile = [[0, 0], [0.04, 0], [0.055, 0.04], [0.05, 0.1], [0.028, 0.15], [0.024, 0.19], [0.032, 0.2]]
      .map(([x, y]) => new THREE.Vector2(x, y));
    part(new THREE.LatheGeometry(profile, 24), "#e9e4da");
    for (let i = 0; i < 5; i++) {
      const a = i * 1.26, r = 0.03;
      part(cyl(0.002, 0.11, Math.cos(a) * r * 0.4, 0.19, Math.sin(a) * r * 0.4, 6), "#5b7a3a");
      part(ball(0.017, Math.cos(a) * r, 0.3 + (i % 2) * 0.02, Math.sin(a) * r, 0.8, 10), i % 2 ? "#f3d6dc" : "#fbf6ee");
    }
  },
};

/** Bounding size of each kind on the counter: [along, across, height]. */
const SIZE: Record<GoodsKind, readonly [number, number, number]> = {
  cake: [0.23, 0.23, 0.15], puffs: [0.27, 0.2, 0.07], bento: [0.25, 0.18, 0.06], sushi: [0.25, 0.25, 0.04],
  deli: [0.26, 0.18, 0.07], fruit: [0.23, 0.23, 0.21], macarons: [0.28, 0.1, 0.035], wagashi: [0.26, 0.16, 0.05],
  plated: [0.32, 0.25, 0.04], teaset: [0.28, 0.16, 0.1], perfume: [0.24, 0.11, 0.11], lipstick: [0.27, 0.08, 0.08],
  watch: [0.27, 0.12, 0.1], bag: [0.17, 0.08, 0.17], knits: [0.22, 0.16, 0.09], vase: [0.11, 0.11, 0.33],
  trayset: [0.36, 0.27, 0.08], bowlset: [0.36, 0.27, 0.14], teatray: [0.3, 0.22, 0.09], menucard: [0.17, 0.1, 0.21],
};

// ---------------------------------------------------------------------------------------------------------------
// Display fixtures under the goods, as a Japanese department store presents them: low glass cases with a thin
// champagne cap and a warm strip light for sweets, deli and restaurant samples; hinoki trays for bento and sushi;
// polished plinths with a lit toe for fragrance and beauty; stone or oak risers for fashion and living. Blank
// folded cards only (no text); restaurant samples on warm timber plinths of varied height over a dark recessed toe,
// with no metal or glass. Same local frame as the goods; `pad` is the margin the fixture adds on each side.

type Stand = "case" | "tray" | "mirror" | "plinth" | "wood";
interface Display {
  stand: Stand; base: string; pad: number; baseH: number;
  /** Extra height under the goods inside the fixture (a cake stand). */
  riser?: number;
  /** Blank folded card: on the glass for cases, else on the tray at this local [x, z]. */
  card?: true | readonly [number, number];
}
const CHAMPAGNE = "#d6c29a";
const DISPLAY: Record<GoodsKind, Display> = {
  cake: { stand: "case", base: "#efe7d8", pad: 0.02, baseH: 0.016, riser: 0.041, card: true },
  puffs: { stand: "case", base: "#e6dccb", pad: 0.02, baseH: 0.016, card: true },
  macarons: { stand: "case", base: "#f1ebe1", pad: 0.02, baseH: 0.016, card: true },
  wagashi: { stand: "case", base: "#e2cfa6", pad: 0.02, baseH: 0.016, card: true },
  deli: { stand: "case", base: "#2b2a28", pad: 0.02, baseH: 0.016, card: true },
  plated: { stand: "wood", base: "#5a3a26", pad: 0.02, baseH: 0.1 },
  trayset: { stand: "wood", base: "#b88a55", pad: 0.015, baseH: 0.04 },
  bowlset: { stand: "wood", base: "#d6b386", pad: 0.015, baseH: 0.075 },
  teatray: { stand: "wood", base: "#c49a64", pad: 0.03, baseH: 0.055 },
  menucard: { stand: "wood", base: "#4a3020", pad: 0.01, baseH: 0.022 },
  watch: { stand: "case", base: "#171615", pad: 0.02, baseH: 0.016 },
  sushi: { stand: "tray", base: "#dcc49a", pad: 0.015, baseH: 0.014, card: [0.095, 0.113] },
  bento: { stand: "tray", base: "#dcc49a", pad: 0.015, baseH: 0.014 },
  fruit: { stand: "tray", base: "#efe7d8", pad: 0.015, baseH: 0.014, card: [0.085, 0.103] },
  perfume: { stand: "mirror", base: "#1a1918", pad: 0.025, baseH: 0.048 },
  lipstick: { stand: "mirror", base: "#1a1918", pad: 0.025, baseH: 0.048 },
  bag: { stand: "plinth", base: "#ece5d8", pad: 0.025, baseH: 0.06 },
  vase: { stand: "plinth", base: "#ece5d8", pad: 0.025, baseH: 0.06 },
  teaset: { stand: "plinth", base: "#d9cfc0", pad: 0.025, baseH: 0.05 },
  knits: { stand: "plinth", base: "#b88a5a", pad: 0.02, baseH: 0.035 },
};
/** Height of the goods' base above the counter top. */
const liftOf = (kind: GoodsKind) => DISPLAY[kind].baseH + (DISPLAY[kind].riser ?? 0);
/** Plan diameter of a fixture with its goods, for spacing. */
const reach = (kind: GoodsKind) => Math.max(SIZE[kind][0], SIZE[kind][1]) + 2 * DISPLAY[kind].pad;

type Bucket = "base" | "metal" | "mirror" | "glass" | "glow";
type FixturePart = (g: THREE.BufferGeometry, bucket: Bucket, hex: string) => void;

/** A blank folded tent card standing at (x, y, z), its face toward +z (the aisle side). */
function tentCard(part: FixturePart, x: number, y: number, z: number) {
  const tilt = 0.32, h = 0.028, d = h * Math.sin(tilt);
  for (const s of [1, -1]) {
    part(new THREE.BoxGeometry(0.042, h, 0.0012).translate(0, h / 2, 0).rotateX(-s * tilt).translate(x, y + 0.0004, z + s * d),
      "base", s > 0 ? "#f4efe5" : "#ebe5d9");
  }
}

function fixtureParts(kind: GoodsKind, highQuality: boolean, part: FixturePart) {
  const spec = DISPLAY[kind], [l, w, h] = SIZE[kind];
  const L = l + 2 * spec.pad, W = w + 2 * spec.pad, H = spec.baseH;
  switch (spec.stand) {
    case "case": {
      // Lacquer or stone base on a hairline champagne foot; frameless glass with a thin capped rim and corner
      // catches; a warm strip light under the front rim.
      part(box(L + 0.004, 0.004, W + 0.004), "metal", CHAMPAGNE);
      part(box(L, H, W), "base", spec.base);
      if (spec.riser) {
        part(cyl(0.02, spec.riser - 0.006, 0, H, 0, 14), "base", "#f6f2ea");
        part(cyl(0.122, 0.006, 0, H + spec.riser - 0.006, 0, 28), "base", "#f6f2ea");
      }
      if (!highQuality) break;
      const gl = L - 0.016, gw = W - 0.016, gh = (spec.riser ?? 0) + h + 0.025, top = H + gh;
      part(box(gl, gh, gw, 0, H), "glass", "#ffffff");
      const t = 0.005;
      for (const s of [1, -1]) {
        part(box(gl + 0.002, t * 0.8, t, 0, top - t * 0.8, s * (gw / 2 - t / 2 + 0.001)), "metal", CHAMPAGNE);
        part(box(t, t * 0.8, gw + 0.002, s * (gl / 2 - t / 2 + 0.001), top - t * 0.8, 0), "metal", CHAMPAGNE);
        for (const r of [1, -1]) part(box(0.003, gh - t, 0.003, s * (gl / 2 - 0.0015), H, r * (gw / 2 - 0.0015)), "mirror", "#f2f1ee");
      }
      part(box(gl - 0.03, 0.003, 0.006, 0, top - 0.011, gw / 2 - 0.012), "glow", "#ffffff");
      if (spec.card) tentCard(part, L / 2 - 0.05, top, W / 2 - 0.024);
      return;
    }
    case "tray": {
      part(box(L + 0.004, 0.004, W + 0.004), "metal", CHAMPAGNE);
      part(box(L, H, W), "base", spec.base);
      // Thin lacquer (fruit: hinoki) lip around the tray edge, inside the pad ring.
      const t = 0.006, lip = kind === "fruit" ? "#b89466" : "#3a241a";
      for (const s of [1, -1]) {
        part(box(L, 0.005, t, 0, H, s * (W / 2 - t / 2)), "base", lip);
        part(box(t, 0.005, W - 2 * t, s * (L / 2 - t / 2), H, 0), "base", lip);
      }
      break;
    }
    case "mirror": {
      // Polished plinth floating on a dark toe with a warm light line, champagne top.
      part(box(L - 0.024, 0.008, W - 0.024), "base", spec.base);
      part(box(L, H - 0.011, W, 0, 0.008), "mirror", "#e9eaec");
      part(box(L, 0.003, W, 0, H - 0.003), "metal", CHAMPAGNE);
      if (highQuality) part(box(L - 0.03, 0.003, 0.003, 0, 0.002, (W - 0.024) / 2 + 0.0015), "glow", "#ffffff");
      return;
    }
    case "plinth": {
      part(box(L + 0.004, 0.004, W + 0.004), "metal", CHAMPAGNE);
      part(box(L, H, W), "base", spec.base);
      part(box(L + 0.002, 0.002, W + 0.002, 0, H - 0.006), "metal", CHAMPAGNE);
      return;
    }
    case "wood": {
      part(box(L - 0.03, 0.01, W - 0.03), "base", "#1e140e");
      part(box(L, H - 0.01, W, 0, 0.01), "base", spec.base);
      return;
    }
  }
  if (typeof spec.card === "object") tentCard(part, spec.card[0], H, spec.card[1]);
}

function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return (s >>> 0) / 4294967296; };
}

/** One flat vertex colour over a whole part. */
function paint(geometry: THREE.BufferGeometry, hex: string) {
  const color = new THREE.Color(hex);
  const n = geometry.getAttribute("position").count;
  const colors = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) colors.set([color.r, color.g, color.b], i * 3);
  geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  return geometry;
}

export function goodsGeometry(kind: GoodsKind, seed = 7): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const rand = rng(seed);
  BUILDERS[kind]((geometry, hex) => parts.push(paint(geometry, hex)), rand);
  // Normalise to non-indexed so any mix of primitives merges.
  const flat = parts.map(g => g.index ? g.toNonIndexed() : g);
  const merged = mergeGeometries(flat, false);
  parts.forEach(g => g.dispose());
  flat.forEach(g => g.dispose());
  if (!merged) throw new Error(`goods geometry failed: ${kind}`);
  merged.computeBoundingSphere();
  return merged;
}

// ---------------------------------------------------------------------------------------------------------------
// Counter-top scan: which candidate spots are bare counter top with nothing over them.

export interface SurfaceQuery { x: number; z: number; top: number }

/**
 * For each query point, whether a horizontal surface of the rendered meshes lies at `top` (±0.05 m) under it and
 * nothing opaque lies from 5 cm above it up to `clearance`. Vertical faces and transparent materials are ignored.
 */
export function scanCounterTops(meshes: readonly THREE.Mesh[], queries: readonly SurfaceQuery[], clearance = 0.6): boolean[] {
  const support = new Array<boolean>(queries.length).fill(false), blocked = new Array<boolean>(queries.length).fill(false);
  if (!queries.length) return support;
  const CELL = 0.5;
  const cells = new Map<string, number[]>();
  const qb = new THREE.Box3();
  queries.forEach((q, i) => {
    const key = `${Math.floor(q.x / CELL)},${Math.floor(q.z / CELL)}`;
    (cells.get(key) ?? cells.set(key, []).get(key)!).push(i);
    qb.expandByPoint(new THREE.Vector3(q.x, q.top - 0.1, q.z));
    qb.expandByPoint(new THREE.Vector3(q.x, q.top + clearance, q.z));
  });
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  const world = new THREE.Matrix4(), instance = new THREE.Matrix4(), box = new THREE.Box3();
  const triangle = (pa: THREE.Vector3, pb: THREE.Vector3, pc: THREE.Vector3) => {
    const minY = Math.min(pa.y, pb.y, pc.y), maxY = Math.max(pa.y, pb.y, pc.y);
    if (maxY < qb.min.y || minY > qb.max.y) return;
    const det = (pb.z - pc.z) * (pa.x - pc.x) + (pc.x - pb.x) * (pa.z - pc.z);
    const area = Math.abs(det) / 2;
    if (area < 1e-6) return;
    // Skip near-vertical faces: their plan projection is a sliver.
    const ux = pb.x - pa.x, uy = pb.y - pa.y, uz = pb.z - pa.z, vx = pc.x - pa.x, vy = pc.y - pa.y, vz = pc.z - pa.z;
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    if (Math.abs(ny) < 0.25 * Math.hypot(nx, ny, nz)) return;
    const x0 = Math.floor(Math.min(pa.x, pb.x, pc.x) / CELL), x1 = Math.floor(Math.max(pa.x, pb.x, pc.x) / CELL);
    const z0 = Math.floor(Math.min(pa.z, pb.z, pc.z) / CELL), z1 = Math.floor(Math.max(pa.z, pb.z, pc.z) / CELL);
    if ((x1 - x0 + 1) * (z1 - z0 + 1) > 4096) {
      // Huge slab (floor, ceiling): test every query instead of every cell.
      queries.forEach((_, i) => hit(i));
      return;
    }
    for (let ix = x0; ix <= x1; ix++) for (let iz = z0; iz <= z1; iz++) cells.get(`${ix},${iz}`)?.forEach(hit);
    function hit(i: number) {
      const q = queries[i]!;
      const l1 = ((pb.z - pc.z) * (q.x - pc.x) + (pc.x - pb.x) * (q.z - pc.z)) / det;
      const l2 = ((pc.z - pa.z) * (q.x - pc.x) + (pa.x - pc.x) * (q.z - pc.z)) / det;
      const l3 = 1 - l1 - l2;
      if (l1 < -1e-4 || l2 < -1e-4 || l3 < -1e-4) return;
      const h = l1 * pa.y + l2 * pb.y + l3 * pc.y;
      if (Math.abs(h - q.top) <= 0.05) support[i] = true;
      else if (h > q.top + 0.05 && h <= q.top + clearance) blocked[i] = true;
    }
  };
  for (const mesh of meshes) {
    const materials = [mesh.material].flat() as THREE.Material[];
    if (materials.every(m => m.transparent || m.opacity < 1 || !m.visible)) continue;
    const geometry = mesh.geometry, position = geometry.getAttribute("position");
    if (!position) continue;
    if (!geometry.boundingBox) geometry.computeBoundingBox();
    const index = geometry.index;
    const count = index ? index.count : position.count;
    const instances = mesh instanceof THREE.InstancedMesh ? mesh.count : 1;
    for (let k = 0; k < instances; k++) {
      world.copy(mesh.matrixWorld);
      if (mesh instanceof THREE.InstancedMesh) { mesh.getMatrixAt(k, instance); world.multiply(instance); }
      box.copy(geometry.boundingBox!).applyMatrix4(world);
      if (!box.intersectsBox(qb)) continue;
      for (let t = 0; t + 2 < count; t += 3) {
        const i0 = index ? index.getX(t) : t, i1 = index ? index.getX(t + 1) : t + 1, i2 = index ? index.getX(t + 2) : t + 2;
        a.fromBufferAttribute(position, i0).applyMatrix4(world);
        b.fromBufferAttribute(position, i1).applyMatrix4(world);
        c.fromBufferAttribute(position, i2).applyMatrix4(world);
        triangle(a, b, c);
      }
    }
  }
  return support.map((s, i) => s && !blocked[i]);
}

// ---------------------------------------------------------------------------------------------------------------

export interface Placement { kind: GoodsKind; x: number; y: number; z: number; yaw: number }

/**
 * Candidate spots along both long edges and the middle of each counter, nearest counters to the focus points
 * first. `accept` decides which survive (the counter-top scan). Restaurant sample kinds take one shopper-side row
 * instead (planSamples).
 */
export function planGoods(counters: readonly CounterBox[], kinds: readonly GoodsKind[], focus: readonly Vec3[],
  opts: { maxCounters: number; maxItems: number; accept: (queries: SurfaceQuery[]) => boolean[] }): Placement[] {
  if (!kinds.length) return [];
  const near = (c: CounterBox) => Math.min(...focus.map(f => Math.hypot(c.x - f[0], c.z - f[2])));
  const chosen = counters.filter(c => near(c) < 24).sort((p, q) => near(p) - near(q)).slice(0, opts.maxCounters);
  if (kinds.every(k => DINING.includes(k))) return planSamples(chosen, kinds, focus, opts);
  type Candidate = Placement & { probes: SurfaceQuery[] };
  const candidates: Candidate[] = [];
  chosen.forEach(c => {
    const longZ = c.d >= c.w, length = longZ ? c.d : c.w, half = (longZ ? c.w : c.d) / 2;
    const seed = Math.abs(Math.round(c.x * 7.13 + c.z * 3.71));
    const pair = [kinds[seed % kinds.length]!, kinds[(seed + 1 + (seed >> 3) % Math.max(1, kinds.length - 1)) % kinds.length]!];
    const rand = rng(seed + 11);
    for (const lateral of [half - 0.17, -(half - 0.17), 0]) {
      let along = -length / 2 + 0.2, n = 0;
      while (along < length / 2 - 0.2) {
        const kind = pair[n % 2]!;
        const [l, w] = SIZE[kind], pad = DISPLAY[kind].pad;
        // The whole fixture (goods plus its case or plinth) stays on the counter top.
        if (w / 2 + pad > half - Math.abs(lateral) + 0.005) { n++; along += 0.3; continue; }
        const centre = along + l / 2 + pad;
        if (centre + l / 2 + pad > length / 2 - 0.05) break;
        const yawBase = longZ ? Math.PI / 2 : 0;
        const yaw = yawBase + (lateral < 0 ? Math.PI : 0) + (rand() - 0.5) * 0.12;
        const at = (u: number, v: number) => longZ ? { x: c.x + v, z: c.z + u } : { x: c.x + u, z: c.z + v };
        const p = at(centre, lateral);
        // Centre, edge midpoints and corners of the fixture footprint.
        const pu = (l / 2 + pad) * 0.94, pv = (w / 2 + pad) * 0.94;
        const probes = [[0, 0], [pu, 0], [-pu, 0], [0, pv], [0, -pv], [pu, pv], [-pu, pv], [pu, -pv], [-pu, -pv]]
          .map(([du, dv]) => ({ ...at(centre + du!, lateral + dv!), top: c.top }));
        candidates.push({ kind, x: p.x, y: c.top, z: p.z, yaw, probes });
        along += l + 2 * pad + 0.03 + rand() * 0.05;
        n++;
      }
    }
  });
  const queries = candidates.flatMap(c => c.probes);
  const ok = opts.accept(queries);
  const placed: Placement[] = [];
  let q = 0;
  for (const c of candidates) {
    const fine = c.probes.every((_, i) => ok[q + i]);
    q += c.probes.length;
    // Two spots on one counter must not overlap (middle row against the edge rows).
    if (!fine || placed.some(p => Math.hypot(p.x - c.x, p.z - c.z) < 0.5 * (reach(p.kind) + reach(c.kind)))) continue;
    placed.push({ kind: c.kind, x: c.x, y: c.y, z: c.z, yaw: c.yaw });
    if (placed.length >= opts.maxItems) break;
  }
  return placed;
}

/** A restaurant sample slot, [along, across] metres: every dining set with its plinth fits inside it. */
const SLOT = [0.4, 0.3] as const;

/** ±1 along a counter's short axis toward its shopper side: the caller's `front`, else the nearest focus point beyond its long edge. */
function shopperSide(c: CounterBox, longZ: boolean, half: number, focus: readonly Vec3[]) {
  const given = c.front ? Math.sign(longZ ? c.front[0] : c.front[1]) : 0;
  if (given) return given;
  let best = Infinity, side = 1;
  for (const f of focus) {
    const o = longZ ? f[0] - c.x : f[2] - c.z, d = Math.hypot(f[0] - c.x, f[2] - c.z);
    if (Math.abs(o) > half && d < best) { best = d; side = Math.sign(o); }
  }
  return side;
}

/**
 * A restaurant floor's sample window: one row of equal slots along each counter's shopper side, about 2.3 a metre,
 * each set facing the aisle. The row keeps 15 cm in from the front edge, clear of the fascia posts a dining counter
 * stands there (frontage-display.ts), which the top scan cannot see; a 5 × 8 probe grid per slot (4 cm across)
 * catches thin boards standing on the top. Kinds go to the surviving slots in order, so no set repeats either of the
 * two before it and a menu card follows at least three sets, however sparse the scan.
 */
function planSamples(chosen: readonly CounterBox[], kinds: readonly GoodsKind[], focus: readonly Vec3[],
  opts: { maxItems: number; accept: (queries: SurfaceQuery[]) => boolean[] }): Placement[] {
  const [SL, SD] = SLOT, pu = SL / 2 * 0.94, pv = SD / 2 * 0.94;
  const slots: (Omit<Placement, "kind"> & { ci: number; seed: number; probes: SurfaceQuery[] })[] = [];
  chosen.forEach((c, ci) => {
    const longZ = c.d >= c.w, length = longZ ? c.d : c.w, half = (longZ ? c.w : c.d) / 2;
    const side = shopperSide(c, longZ, half, focus), lateral = side * Math.max(0, half - SD / 2 - 0.15);
    const seed = Math.abs(Math.round(c.x * 7.13 + c.z * 3.71)), rand = rng(seed + 23);
    const yaw = (longZ ? Math.PI / 2 : 0) + (side < 0 ? Math.PI : 0);
    const at = (u: number, v: number) => longZ ? { x: c.x + v, z: c.z + u } : { x: c.x + u, z: c.z + v };
    for (let u = -length / 2 + 0.06 + SL / 2; u + SL / 2 <= length / 2 - 0.06; u += SL + 0.01 + rand() * 0.03) {
      const probes: SurfaceQuery[] = [];
      for (let i = 0; i < 5; i++) for (let j = 0; j < 8; j++) probes.push({ ...at(u + (i / 2 - 1) * pu, lateral + (j / 3.5 - 1) * pv), top: c.top });
      slots.push({ ...at(u, lateral), y: c.top, yaw: yaw + (rand() - 0.5) * 0.06, ci, seed, probes });
    }
  });
  const ok = opts.accept(slots.flatMap(s => s.probes));
  const sets = kinds.filter(k => k !== "menucard"), card = kinds.includes("menucard");
  const placed: Placement[] = [];
  let q = 0, counter = -1, row: GoodsKind[] = [], rand = rng(1);
  for (const { probes, ci, seed, ...spot } of slots) {
    const fine = probes.every((_, i) => ok[q + i]);
    q += probes.length;
    if (!fine || placed.some(p => Math.hypot(p.x - spot.x, p.z - spot.z) < SL)) continue;
    if (ci !== counter) { counter = ci; row = []; rand = rng(seed + 47); }
    const last = row.slice(-3), pick = (list: GoodsKind[]) => list[Math.floor(rand() * list.length)];
    const kind = card && row.length && !last.includes("menucard") && rand() < 0.4 ? "menucard"
      : pick(sets.filter(k => !last.slice(-2).includes(k))) ?? pick(sets.filter(k => k !== last[last.length - 1])) ?? kinds[0]!;
    row.push(kind);
    placed.push({ kind, ...spot });
    if (placed.length >= opts.maxItems) break;
  }
  return placed;
}

/** Rounded-box falloff, solid in the middle and smooth to zero at the rim; alpha in green, as alphaMap reads it. */
function poolTexture(size = 32) {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = Math.abs(x + 0.5 - size / 2) / (size / 2), v = Math.abs(y + 0.5 - size / 2) / (size / 2);
    const d = Math.hypot(Math.max(u - 0.55, 0), Math.max(v - 0.55, 0)) / 0.45;
    const a = Math.max(0, 1 - d), value = Math.round(255 * a * a * (3 - 2 * a));
    data.set([value, value, value, 255], (y * size + x) * 4);
  }
  const texture = new THREE.DataTexture(data, size, size);
  texture.magFilter = texture.minFilter = THREE.LinearFilter;
  texture.generateMipmaps = false;
  texture.colorSpace = THREE.NoColorSpace;
  texture.needsUpdate = true;
  return texture;
}

function poolMaterial(texture: THREE.Texture, opacity: number) {
  return new THREE.MeshBasicMaterial({ color: 0x14100c, alphaMap: texture, transparent: true, opacity,
    depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, toneMapped: false });
}

/** A faint share of each product's own colour as emission: the lift a display spot gives goods in a case. */
function accentLit<M extends THREE.MeshStandardMaterial>(material: M, amount: number): M {
  material.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace("#include <emissivemap_fragment>",
      `#include <emissivemap_fragment>\n\ttotalEmissiveRadiance += diffuseColor.rgb * ${amount.toFixed(3)};`);
  };
  material.customProgramCacheKey = () => `goods-accent-${amount}`;
  return material;
}

/**
 * One instanced draw per kind for the goods, plus the display fixtures under them (bases, champagne trim, polished
 * plinths, case glass, strip lights, blank cards) merged into one draw per finish, and one draw of soft contact
 * pools on the counter top. Materials are lit PBR; the caller adds lights and an environment. The phone tier
 * keeps the bases and trim but omits case glass and strip lights.
 */
export function buildGoods(placements: readonly Placement[], highQuality: boolean, envMap: THREE.Texture | null) {
  const group = new THREE.Group();
  group.name = "store-interior-goods";
  const glossy = accentLit(highQuality
    ? new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.42, clearcoat: 0.55, clearcoatRoughness: 0.28, envMap, envMapIntensity: 0.7 })
    : new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, envMap, envMapIntensity: 0.7 }), 0.1);
  const matte = accentLit(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, envMap, envMapIntensity: 0.45 }), 0.07);
  // Glass: almost no body colour; its Fresnel reflection adds over what is behind it, which it dims a little.
  const glass = new THREE.MeshPhysicalMaterial({ color: 0x000000, roughness: 0.03, metalness: 0, envMap, envMapIntensity: 1.6,
    transparent: true, opacity: 0.08, depthWrite: false, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation,
    blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor });
  const finishes: Record<Bucket, THREE.Material> = {
    base: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4, envMap, envMapIntensity: 0.55 }),
    metal: new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 1, roughness: 0.3, envMap, envMapIntensity: 1 }),
    mirror: new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 1, roughness: 0.07, envMap, envMapIntensity: 1 }),
    glass,
    glow: new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffe2b4).multiplyScalar(1.35) }),
  };
  const poolTex = poolTexture(), pools = poolMaterial(poolTex, 0.3);
  const geometries: THREE.BufferGeometry[] = [];
  const byKind = new Map<GoodsKind, Placement[]>();
  for (const p of placements) (byKind.get(p.kind) ?? byKind.set(p.kind, []).get(p.kind)!).push(p);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(1, 1, 1), v = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  const tint = new THREE.Color(), scaleV = new THREE.Vector3();
  const finishParts: Record<Bucket, THREE.BufferGeometry[]> = { base: [], metal: [], mirror: [], glass: [], glow: [] };
  const poolMesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), pools, Math.max(1, placements.length));
  geometries.push(poolMesh.geometry);
  let poolCount = 0;
  for (const [kind, list] of byKind) {
    const geometry = goodsGeometry(kind, list.length * 31 + kind.length);
    geometries.push(geometry);
    const mesh = new THREE.InstancedMesh(geometry, MATTE.has(kind) ? matte : glossy, list.length);
    mesh.name = `store-interior-goods-${kind}`;
    const tints = TINTED[kind], lift = liftOf(kind), [l, w] = SIZE[kind], pad = DISPLAY[kind].pad;
    const footprint = new THREE.Vector3(l + 2 * pad + 0.05, 1, w + 2 * pad + 0.05);
    // This kind's fixture in its local frame, one template per finish, copied to each placement below.
    const template = new Map<Bucket, THREE.BufferGeometry[]>();
    fixtureParts(kind, highQuality, (g, bucket, hex) => {
      paint(g, hex);
      (template.get(bucket) ?? template.set(bucket, []).get(bucket)!).push(g);
    });
    list.forEach((p, i) => {
      q.setFromAxisAngle(up, p.yaw);
      // Lift off the counter top by a hair so the base never flickers into it.
      m.compose(v.set(p.x, p.y + 0.001, p.z), q, s);
      // Each fixture's base finish shades a few percent by batch so repeated trays and cases do not read as copies.
      const shade = 0.93 + 0.1 * hash2(Math.round(p.x * 40), Math.round(p.z * 40));
      for (const [bucket, parts] of template) for (const g of parts) {
        const c = g.clone().applyMatrix4(m);
        if (bucket === "base") {
          const col = c.getAttribute("color") as THREE.BufferAttribute;
          for (let k = 0; k < col.count; k++) col.setXYZ(k, Math.min(1, col.getX(k) * shade), Math.min(1, col.getY(k) * shade), Math.min(1, col.getZ(k) * shade));
        }
        finishParts[bucket].push(c);
      }
      poolMesh.setMatrixAt(poolCount++, m.compose(v.set(p.x, p.y + 0.0012, p.z), q, footprint));
      // Slight per-item size variation (never wider than the fixture allows).
      const jx = hash2(Math.round(p.x * 61), Math.round(p.z * 61) + 5);
      m.compose(v.set(p.x, p.y + lift + 0.002, p.z), q, scaleV.set(0.95 + 0.05 * jx, 0.96 + 0.08 * (1 - jx), 0.95 + 0.05 * (1 - jx)));
      mesh.setMatrixAt(i, m);
      if (tints) {
        // Neighbouring items share a variety (1.4 m cells); a minority step to the next one.
        const group = hash2(Math.floor(p.x / 1.4), Math.floor(p.z / 1.4) + kind.length * 17);
        const step = hash2(Math.round(p.x * 50), Math.round(p.z * 50)) < 0.28 ? 1 : 0;
        mesh.setColorAt(i, tint.set(tints[(Math.floor(group * tints.length) + step) % tints.length]!));
      } else mesh.setColorAt(i, tint.setScalar(0.93 + ((i * 37) % 11) / 80));
    });
    for (const parts of template.values()) parts.forEach(g => g.dispose());
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
    mesh.userData.astraSkin = false;
    group.add(mesh);
  }
  for (const [bucket, parts] of Object.entries(finishParts) as [Bucket, THREE.BufferGeometry[]][]) {
    if (!parts.length) continue;
    const merged = mergeGeometries(parts, false);
    parts.forEach(g => g.dispose());
    if (!merged) continue;
    merged.computeBoundingSphere();
    geometries.push(merged);
    const mesh = new THREE.Mesh(merged, finishes[bucket]);
    mesh.name = `store-interior-display-${bucket}`;
    mesh.userData.astraSkin = false;
    if (bucket === "glass") mesh.renderOrder = 3;
    group.add(mesh);
  }
  poolMesh.count = poolCount;
  poolMesh.name = "store-interior-goods-pools";
  poolMesh.userData.astraSkin = false;
  poolMesh.renderOrder = 2;
  poolMesh.instanceMatrix.needsUpdate = true;
  poolMesh.computeBoundingSphere();
  if (poolCount) group.add(poolMesh);
  return {
    group, count: placements.length, kinds: byKind.size,
    dispose() {
      group.removeFromParent();
      geometries.forEach(g => g.dispose());
      [glossy, matte, pools, ...Object.values(finishes)].forEach(material => material.dispose());
      poolTex.dispose();
    },
  };
}

/** A soft dark pool under each counter, one transparent instanced draw: grounds the fittings on the honed floor. */
export function buildContactShadows(counters: readonly CounterBox[], floorY: number) {
  if (!counters.length) return null;
  const texture = poolTexture(64);
  const material = poolMaterial(texture, 0.34);
  const geometry = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const mesh = new THREE.InstancedMesh(geometry, material, counters.length);
  mesh.name = "store-interior-contact-shadows";
  mesh.userData.astraSkin = false;
  mesh.renderOrder = 2;
  const m = new THREE.Matrix4();
  counters.forEach((c, i) => {
    m.makeScale(c.w + 0.75, 1, c.d + 0.75).setPosition(c.x, floorY + 0.006, c.z);
    mesh.setMatrixAt(i, m);
  });
  mesh.instanceMatrix.needsUpdate = true;
  mesh.computeBoundingSphere();
  return { mesh, dispose() { mesh.removeFromParent(); geometry.dispose(); material.dispose(); texture.dispose(); } };
}
