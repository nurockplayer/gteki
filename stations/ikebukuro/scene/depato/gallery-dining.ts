// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
/**
 * 2026-12-23 JST. Illustrative restaurant sample displays for the dressed glass cases of an upper dining floor
 * (PARCO main 8F). Each counter gets table settings on trays at the glass and hero dishes on the riser behind, some
 * propped toward the aisle as Japanese sample displays do. The family comes only from the listing's own guide
 * category; the dishes are generic, not a menu, product, price or shop. One vertex-coloured mesh for every counter.
 *
 * Case frame (frontage-display.ts, palette path): x toward the glass, z along the case, metres above the floor.
 * Counter trim top 0.5875, riser top 0.71 (x −0.50…0.06), glass rail 0.93 (x 0.498), end posts at z ±1.81.
 */
import type * as T from "three";

export type DiningBay = { x: number; z: number; facing: number; category: string };
export type DiningFamily = "tonkatsu" | "tendon" | "eel" | "spanish" | "ramen" | "grill" | "dimsum" | "hawaiian" | "cafe" | "japanese";

const FAMILIES: readonly (readonly [DiningFamily, RegExp])[] = [
  ["tonkatsu", /tonkatsu/iu],
  ["tendon", /tendon|chanpon|shabu/iu],
  ["eel", /hitsumabushi/iu],
  ["spanish", /spanish/iu],
  ["ramen", /ramen/iu],
  ["grill", /hamburger steak|roast beef/iu],
  ["dimsum", /xiaolongbao|chinese/iu],
  ["hawaiian", /hawaiian/iu],
  ["cafe", /cafe/iu],
  ["japanese", /japanese/iu],
];
/** The display family a guide category supports; anything else shows plain cups and plates. */
export const diningFamily = (category: string): DiningFamily => FAMILIES.find(([, test]) => test.test(category))?.[0] ?? "cafe";

const FRONT_Y = 0.5875, RISER_Y = 0.71, FRONT_X = 0.285, RISER_X = -0.2;
const TRAY_TOP = 0.014;

const PORCELAIN = "#f1ece0", BLUE = "#3f5f86", CELADON = "#a3b9a6", TENMOKU = "#4b3429", SAND = "#cdb894";
const BLACK = "#241e1c", RED = "#8c3026", TIMBER = "#a87a45", PALE_TIMBER = "#cfab78", IRON = "#2e2d2e", STEEL = "#b7babb", BRASS = "#b58f4c";
const RICE = "#f6f1e4", LEAF = "#6f8f45", CABBAGE = "#c6d69c", GOLD = "#c98a3b", CRUST = "#b86f30", YOLK = "#eba62f", TOMATO = "#bf4630";
const BROTH = "#c9975a", MEAT = "#6f3f2a", GLAZE = "#6b3218", PRAWN = "#d9774a", NORI = "#26332b", TEA = "#8f8a3c", CREAM = "#f3e8d0";

type Profile = readonly (readonly [r: number, y: number])[];
type Kit = {
  /** A turned form from a profile read outside-up then inside-down; one colour per band. */
  lathe(seg: number, profile: Profile, colors: readonly string[], x?: number, y?: number, z?: number, sz?: number): void;
  /** A block standing at y (no underside), turned by yaw, its top leaning toward the glass by lean. */
  box(w: number, h: number, d: number, color: string, x?: number, y?: number, z?: number, yaw?: number, lean?: number): void;
};
type Piece = (k: Kit) => void;

// Ware. Every open vessel has a separate rim band, so the ceramic edge reads from the aisle.
const bowl = (k: Kit, r: number, h: number, out: string, rim: string, fill: string, seg = 12, heap = 0, x = 0, z = 0) =>
  k.lathe(seg, [[r * 0.5, 0], [r * 0.86, h * 0.45], [r, h], [r * 0.93, h], [r * 0.84, h * 0.74], [0, h * 0.74 + heap]],
    [out, out, rim, PORCELAIN, fill], x, 0, z);
const plate = (k: Kit, r: number, h: number, body: string, rim: string, seg = 12, sz = 1, x = 0, z = 0) =>
  k.lathe(seg, [[r * 0.55, 0], [r, h], [r * 0.93, h], [r * 0.64, h * 0.35], [0, h * 0.35]], [body, rim, body, body], x, 0, z, sz);
const cup = (k: Kit, r: number, h: number, out: string, fill: string, x = 0, z = 0, y = 0) =>
  k.lathe(8, [[r * 0.7, 0], [r, h], [r * 0.86, h], [r * 0.8, h * 0.8], [0, h * 0.8]], [out, PORCELAIN, PORCELAIN, fill], x, y, z);
const lidded = (k: Kit, r: number, h: number, body: string, lid: string) =>
  k.lathe(8, [[r * 0.5, 0], [r, h * 0.55], [r * 0.5, h * 0.88], [r * 0.32, h], [0, h]], [body, lid, BRASS, lid]);
const dome = (k: Kit, r: number, h: number, color: string, x = 0, y = 0, z = 0, seg = 6, sz = 1) =>
  k.lathe(seg, [[r, 0], [r * 0.76, h * 0.65], [0, h]], [color, color], x, y, z, sz);
const tub = (k: Kit, r: number, h: number, out: string, rim: string, fill: string) =>
  k.lathe(12, [[r * 0.95, 0], [r, h], [r * 0.9, h], [r * 0.88, h * 0.72], [0, h * 0.72]], [out, rim, rim, fill]);

const riceBowl: Piece = k => bowl(k, 0.056, 0.052, BLUE, PORCELAIN, RICE, 8, 0.024);
const soup: Piece = k => lidded(k, 0.052, 0.062, BLACK, RED);
const teacup = (out: string): Piece => k => cup(k, 0.036, 0.07, out, TEA);
const pickles: Piece = k => plate(k, 0.045, 0.016, CELADON, PORCELAIN, 8);
const sticks: Piece = k => { for (const x of [-0.007, 0.007]) k.box(0.007, 0.007, 0.21, RED, x); };
const spoon: Piece = k => { k.box(0.04, 0.014, 0.055, PORCELAIN, 0, 0, -0.045); k.box(0.016, 0.01, 0.09, PORCELAIN, 0, 0.004, 0.02); };
const cutlery: Piece = k => {
  k.box(0.015, 0.005, 0.2, STEEL, 0.013);
  k.box(0.009, 0.005, 0.14, STEEL, -0.013, 0, 0.03);
  k.box(0.022, 0.005, 0.06, STEEL, -0.013, 0, -0.065);
};
const teapot = (color: string): Piece => k => {
  k.lathe(8, [[0.045, 0], [0.072, 0.045], [0.052, 0.09], [0.016, 0.1], [0, 0.122]], [color, color, color, BRASS]);
  k.box(0.022, 0.05, 0.022, color, 0.07, 0.042, 0, 0, 0.6);
  k.box(0.014, 0.05, 0.05, color, 0, 0.035, 0.085);
};

const cutletPlate: Piece = k => {
  plate(k, 0.125, 0.022, PORCELAIN, BLUE);
  dome(k, 0.05, 0.052, CABBAGE, -0.045, 0.007, 0, 8);
  for (let i = 0; i < 4; i++) k.box(0.075, 0.026, 0.025, i % 2 ? CRUST : GOLD, 0.038, 0.007, (i - 1.5) * 0.031);
};
const cutletBowl: Piece = k => {
  bowl(k, 0.085, 0.07, TENMOKU, SAND, YOLK, 12, 0.008);
  for (const z of [-0.022, 0.022]) k.box(0.09, 0.022, 0.034, CRUST, 0, 0.05, z);
};
const tempuraBowl: Piece = k => {
  bowl(k, 0.1, 0.075, BLACK, RED, RICE, 12, 0.012);
  // Long prawns lie across the rim and past it; the red tails mark the outline.
  for (let i = 0; i < 3; i++) {
    const x = (i - 1) * 0.044;
    k.box(0.032, 0.03, 0.17, i === 1 ? GOLD : "#dca552", x, 0.066, 0.012, (i - 1) * 0.12);
    k.box(0.024, 0.012, 0.03, PRAWN, x, 0.078, 0.105);
  }
};
const chanpon: Piece = k => {
  bowl(k, 0.108, 0.075, PORCELAIN, BLUE, "#ead9b0", 12, 0.018);
  for (const [x, z, color] of [[-0.03, -0.03, CABBAGE], [0.03, -0.02, PRAWN], [0, 0.04, LEAF], [-0.035, 0.02, CREAM]] as const) {
    k.box(0.04, 0.02, 0.034, color, x, 0.055, z, x * 12);
  }
};
const hotpot: Piece = k => {
  k.lathe(12, [[0.08, 0], [0.13, 0.075], [0.12, 0.078], [0.114, 0.062], [0.04, 0.062], [0.028, 0.15], [0, 0.15]],
    [BRASS, "#d2b06d", BRASS, "#d8c596", BRASS, IRON]);
  for (const side of [-1, 1]) k.box(0.05, 0.016, 0.026, BRASS, 0, 0.058, side * 0.135);
};
const slicedMeat: Piece = k => {
  plate(k, 0.13, 0.02, PORCELAIN, BLUE);
  for (let i = 0; i < 3; i++) k.box(0.055, 0.012, 0.13, i % 2 ? "#c98a7a" : "#a9493f", (i - 1) * 0.05, 0.012, 0, 0, 0.25);
};
const eelTub = (r: number): Piece => k => {
  tub(k, r, r * 0.45, TIMBER, PALE_TIMBER, RICE);
  for (let i = 0; i < 4; i++) k.box(r * 1.05, 0.012, r * 0.3, i % 2 ? GLAZE : "#85431f", 0, r * 0.31, (i - 1.5) * r * 0.36);
};
const eelBox: Piece = k => {
  k.box(0.14, 0.045, 0.21, RED); k.box(0.12, 0.003, 0.19, RICE, 0, 0.0445);
  for (let i = 0; i < 3; i++) k.box(0.105, 0.012, 0.054, i % 2 ? GLAZE : "#85431f", 0, 0.046, (i - 1) * 0.06);
};
const paella = (r: number): Piece => k => {
  k.lathe(12, [[r * 0.9, 0], [r, 0.03], [r * 0.95, 0.03], [r * 0.92, 0.016], [0, 0.02]], [IRON, STEEL, IRON, "#dfa336"]);
  for (const side of [-1, 1]) k.box(0.06, 0.012, 0.03, IRON, 0, 0.018, side * r);
  for (let i = 0; i < 6; i++) {
    const a = i * Math.PI / 3;
    k.box(0.024, 0.02, 0.06, i % 2 ? "#26262c" : PRAWN, Math.cos(a) * r * 0.56, 0.015, Math.sin(a) * r * 0.56, i % 2 ? a : -a);
  }
};
const tapas: Piece = k => {
  k.box(0.13, 0.014, 0.28, "#4a4d4e");
  for (let i = 0; i < 3; i++) {
    k.box(0.07, 0.02, 0.055, PALE_TIMBER, 0, 0.013, (i - 1) * 0.085);
    dome(k, 0.026, 0.026, [TOMATO, LEAF, CREAM][i]!, 0, 0.032, (i - 1) * 0.085);
  }
};
const cazuela: Piece = k => bowl(k, 0.062, 0.04, "#a4552f", "#c27144", TOMATO, 8, 0.006);
const carafe: Piece = k => {
  k.lathe(10, [[0.04, 0], [0.056, 0.06], [0.018, 0.135], [0.027, 0.19], [0, 0.19]], ["#5d1f2a", "#6d2733", "#a9b3ae", "#39161c"], 0, 0, -0.07);
  k.lathe(8, [[0.032, 0], [0.006, 0.008], [0.006, 0.07], [0.038, 0.11], [0.03, 0.155], [0, 0.15]],
    ["#c8cfca", "#c8cfca", "#5d1f2a", "#c8cfca", "#6d2733"], 0, 0, 0.07);
};
const ramen: Piece = k => {
  bowl(k, 0.112, 0.078, "#26282c", TOMATO, BROTH, 12, 0.01);
  for (const z of [-0.028, 0.028]) k.box(0.005, 0.055, 0.05, NORI, -0.07, 0.054, z, 0, -0.12);
  for (const z of [-0.028, 0.028]) k.box(0.045, 0.01, 0.05, "#a86a4c", -0.012, 0.058, z, z * 8);
  dome(k, 0.024, 0.02, YOLK, 0.045, 0.056, -0.03);
  k.box(0.035, 0.012, 0.035, LEAF, 0.045, 0.056, 0.03, 0.6);
};
const gyoza: Piece = k => {
  plate(k, 0.082, 0.018, PORCELAIN, RED, 12, 1.5);
  for (let i = 0; i < 5; i++) dome(k, 0.034, 0.028, i % 2 ? "#e2bd7c" : "#d3a35e", 0, 0.005, (i - 2) * 0.031, 6, 0.42);
};
const toppings: Piece = k => bowl(k, 0.066, 0.06, CELADON, PORCELAIN, LEAF, 8, 0.03);
const sizzle: Piece = k => {
  plate(k, 0.105, 0.024, IRON, "#55524f", 12, 1.3);
  k.lathe(8, [[0.052, 0], [0.056, 0.02], [0.036, 0.036], [0, 0.038]], [MEAT, "#8a4a2a", GLAZE], 0.018, 0.007, 0, 1.25);
  k.box(0.024, 0.02, 0.055, "#d47a2e", -0.045, 0.007, -0.045, 0.3);
  dome(k, 0.024, 0.036, LEAF, -0.045, 0.007, 0.005);
  k.box(0.034, 0.024, 0.04, "#dcb765", -0.045, 0.007, 0.055, -0.3);
};
const sizzleBoard: Piece = k => { k.box(0.24, 0.014, 0.31, TIMBER); lifted(k, 0.0135, sizzle); };
const beefBowl: Piece = k => {
  bowl(k, 0.092, 0.068, SAND, TENMOKU, RICE, 12, 0.02);
  for (let i = 0; i < 5; i++) {
    const a = i * Math.PI * 0.4;
    k.box(0.05, 0.034, 0.052, i % 2 ? "#a94f45" : "#8b3a33", Math.cos(a) * 0.032, 0.048, Math.sin(a) * 0.032, -a, 0.35);
  }
  dome(k, 0.022, 0.024, YOLK, 0, 0.074, 0);
};
const salad: Piece = k => { bowl(k, 0.075, 0.06, TIMBER, PALE_TIMBER, LEAF, 8, 0.02); dome(k, 0.038, 0.045, CABBAGE, 0, 0.048); };
const steamer = (tiers: number): Piece => k => {
  const r = 0.115, h = 0.048;
  for (let i = 0; i < tiers - 1; i++) k.lathe(12, [[r, 0], [r * 0.95, h]], [i % 2 ? PALE_TIMBER : TIMBER], 0, i * h);
  lifted(k, (tiers - 1) * h, inner => {
    tub(inner, r, h, PALE_TIMBER, TIMBER, "#e0cb9d");
    for (const [x, z] of [[-0.044, -0.044], [0.044, -0.044], [-0.044, 0.044], [0.044, 0.044]] as const) dome(inner, 0.036, 0.036, "#f4ead6", x, 0.034, z);
  });
};
const wontonSoup: Piece = k => {
  bowl(k, 0.095, 0.07, CELADON, PORCELAIN, "#dcc58a", 12, 0.004);
  for (const [x, z] of [[-0.03, -0.028], [-0.02, 0.036], [0.036, 0]] as const) dome(k, 0.028, 0.026, "#f4ead6", x, 0.05, z);
};
const coffee: Piece = k => {
  plate(k, 0.07, 0.014, PORCELAIN, BLUE, 8);
  cup(k, 0.042, 0.055, PORCELAIN, "#5a3622", 0, 0, 0.004);
  k.box(0.012, 0.028, 0.026, PORCELAIN, 0, 0.022, 0.05);
};
const cake: Piece = k => {
  plate(k, 0.1, 0.016, "#dfe4de", CELADON);
  k.box(0.065, 0.024, 0.105, "#dcb476", 0, 0.005);
  k.box(0.067, 0.012, 0.107, CREAM, 0, 0.028);
  k.box(0.065, 0.02, 0.105, "#a9713e", 0, 0.039);
};
const parfait: Piece = k => {
  k.lathe(10, [[0.038, 0], [0.012, 0.022], [0.034, 0.065], [0.044, 0.105], [0.05, 0.135], [0, 0.165]], ["#cfd8d6", "#7f9a4c", CREAM, "#cf8f3a", "#f6efe0"]);
  dome(k, 0.013, 0.02, TOMATO, 0, 0.158);
  k.box(0.012, 0.06, 0.02, GOLD, -0.024, 0.125, 0.014, 0, -0.2);
};
const omelette: Piece = k => {
  plate(k, 0.13, 0.02, PORCELAIN, CELADON);
  dome(k, 0.05, 0.045, "#e9b942", 0.012, 0.006, 0, 10, 1.5);
  k.box(0.036, 0.012, 0.03, TOMATO, 0.012, 0.041, 0);
  dome(k, 0.026, 0.03, LEAF, -0.055, 0.006, 0.02);
};
const cookies: Piece = k => {
  plate(k, 0.068, 0.014, SAND, PORCELAIN, 8);
  k.box(0.045, 0.012, 0.045, GOLD, 0, 0.004, -0.014, 0.3); k.box(0.045, 0.012, 0.045, "#8a5732", 0, 0.015, 0.012, -0.4);
};
const pancakes: Piece = k => {
  plate(k, 0.122, 0.02, "#e8ece8", "#5f9a9b");
  for (let i = 0; i < 3; i++) k.lathe(10, [[0.072 - i * 0.004, 0], [0.072 - i * 0.004, 0.02], [0, 0.021]], ["#e5bd78", "#b9793a"], 0, 0.006 + i * 0.02);
  dome(k, 0.036, 0.046, "#f7f0e2", 0, 0.065, 0, 8);
  for (const side of [-1, 1]) dome(k, 0.013, 0.02, side > 0 ? TOMATO : "#454b78", 0.05, 0.064, side * 0.03, 5);
};
const locoMoco: Piece = k => {
  bowl(k, 0.1, 0.055, "#5f9a9b", PORCELAIN, RICE, 12, 0.01);
  k.lathe(8, [[0.052, 0], [0.056, 0.016], [0.04, 0.026], [0, 0.027]], [MEAT, MEAT, GLAZE], 0, 0.042);
  k.lathe(8, [[0.046, 0], [0.044, 0.006], [0, 0.007]], [RICE, RICE], 0, 0.067);
  dome(k, 0.018, 0.016, YOLK, 0, 0.072);
};
const shrimpPlate: Piece = k => {
  plate(k, 0.13, 0.022, "#e8ece8", "#5f9a9b");
  for (const side of [-1, 1]) dome(k, 0.034, 0.04, RICE, -0.042, 0.007, side * 0.038, 8);
  for (let i = 0; i < 4; i++) k.box(0.062, 0.022, 0.024, i % 2 ? PRAWN : "#c9602f", 0.036, 0.007, (i - 1.5) * 0.032, 0.35);
};
const pineapple: Piece = k => {
  k.lathe(8, [[0.042, 0], [0.058, 0.045], [0.038, 0.105], [0, 0.11]], ["#b57a2b", "#cf9a3a", "#9c6a28"]);
  for (let i = 0; i < 5; i++) {
    const a = i * Math.PI * 0.4;
    k.box(0.008, i ? 0.07 : 0.085, 0.022, i % 2 ? LEAF : "#4f7340", Math.cos(a) * 0.012, 0.1, Math.sin(a) * 0.012, -a, 0.45);
  }
};
const sashimi: Piece = k => {
  k.box(0.12, 0.014, 0.26, "#51606b"); k.box(0.106, 0.002, 0.246, "#6b7c86", 0, 0.013);
  for (let i = 0; i < 6; i++) k.box(0.055, 0.017, 0.019, ["#a53b35", "#dd8350", "#ece0d2"][i >> 1]!, 0.014, 0.0145, -0.085 + i * 0.024 + (i >> 1) * 0.012, 0.2, -0.3);
  k.box(0.045, 0.004, 0.05, LEAF, -0.02, 0.0145, 0.095, 0.5);
  dome(k, 0.026, 0.036, "#eeeade", -0.022, 0.0145, 0.09, 8);
};
const jubako: Piece = k => {
  k.box(0.17, 0.045, 0.21, BLACK); k.box(0.154, 0.002, 0.194, RED, 0, 0.0445);
  k.box(0.006, 0.01, 0.194, BLACK, 0, 0.046); k.box(0.154, 0.01, 0.006, BLACK, 0, 0.046);
  dome(k, 0.03, 0.032, RICE, 0.038, 0.046, -0.05); dome(k, 0.026, 0.026, LEAF, -0.038, 0.046, 0.05);
  for (const z of [0.028, 0.068]) k.box(0.05, 0.022, 0.03, YOLK, 0.038, 0.046, z);
  k.box(0.05, 0.016, 0.06, "#d97f4e", -0.038, 0.046, -0.05);
};
const donabe: Piece = k => {
  k.lathe(12, [[0.075, 0], [0.13, 0.07], [0.12, 0.08], [0.065, 0.122], [0.03, 0.125], [0.034, 0.15], [0, 0.15]],
    [TENMOKU, SAND, "#7b5a43", "#8d6a4f", TENMOKU, SAND]);
  for (const side of [-1, 1]) k.box(0.05, 0.018, 0.028, TENMOKU, 0, 0.052, side * 0.132);
};
const sake: Piece = k => {
  k.lathe(10, [[0.036, 0], [0.05, 0.05], [0.017, 0.125], [0.027, 0.165], [0, 0.16]], [CELADON, CELADON, PORCELAIN, IRON], -0.02, 0, 0);
  for (const side of [-1, 1]) cup(k, 0.028, 0.036, side > 0 ? BLUE : TENMOKU, "#dcdccb", 0.05, side * 0.085);
};
const teaService = (color: string): Piece => k => { teapot(color)(k); cup(k, 0.034, 0.06, color, TEA, 0.03, -0.12); };

/** Runs a piece on top of another within the same item. */
function lifted(k: Kit, by: number, piece: Piece) {
  piece({ lathe: (seg, profile, colors, x = 0, y = 0, z = 0, sz = 1) => k.lathe(seg, profile, colors, x, y + by, z, sz),
    box: (w, h, d, color, x = 0, y = 0, z = 0, yaw = 0, lean = 0) => k.box(w, h, d, color, x, y + by, z, yaw, lean) });
}

/** A piece on a tray: x toward the glass, z along the tray from its centre. */
type Placed = readonly [piece: Piece, x: number, z: number];
type Setting = { tray: readonly [edge: string, face: string]; dishes: readonly Placed[] };
/** A riser piece, level or propped: [lean, support x, support height] so the block meets the leaning underside. */
type Hero = { piece: Piece; prop?: readonly [lean: number, x: number, h: number] };
const PLATE = [0.5, -0.058, 0.063] as const, PAN = [0.5, -0.058, 0.08] as const, BOWL = [0.34, -0.04, 0.027] as const;
const LACQUER = [RED, BLACK] as const, WOOD = [TIMBER, PALE_TIMBER] as const, DARK = [BLACK, "#57392b"] as const;
const stick: Placed = [sticks, 0.145, 0.14], fork: Placed = [cutlery, 0.135, 0.16];

// settings alternate along the glass; heroes fill the riser as first, second, first, second, first.
const DISPLAYS: Record<DiningFamily, { settings: readonly [Setting, Setting]; heroes: readonly [Hero, Hero] }> = {
  tonkatsu: {
    settings: [{ tray: LACQUER, dishes: [[cutletPlate, 0, -0.17], [riceBowl, 0.05, 0.08], [soup, 0.05, 0.225], stick] },
      { tray: WOOD, dishes: [[cutletBowl, 0, -0.12], [teacup(CELADON), 0, 0.14], stick] }],
    heroes: [{ piece: cutletPlate, prop: PLATE }, { piece: teapot(IRON) }],
  },
  tendon: {
    settings: [{ tray: LACQUER, dishes: [[tempuraBowl, 0, -0.16], [soup, 0.02, 0.15], stick] },
      { tray: DARK, dishes: [[chanpon, 0, -0.16], [spoon, 0.02, 0.06], [pickles, 0, 0.2]] }],
    heroes: [{ piece: hotpot }, { piece: slicedMeat, prop: PLATE }],
  },
  eel: {
    settings: [{ tray: LACQUER, dishes: [[eelTub(0.115), 0, -0.17], [riceBowl, 0.04, 0.07], [teacup(TENMOKU), 0, 0.22], stick] },
      { tray: DARK, dishes: [[eelBox, -0.01, -0.16], [soup, 0.03, 0.06], [pickles, 0, 0.21], stick] }],
    heroes: [{ piece: eelTub(0.122), prop: PAN }, { piece: teaService(TENMOKU) }],
  },
  spanish: {
    settings: [{ tray: WOOD, dishes: [[paella(0.13), 0, -0.13], [cutlery, 0.02, 0.18]] },
      { tray: DARK, dishes: [[tapas, 0, -0.13], [cazuela, 0, 0.16]] }],
    heroes: [{ piece: paella(0.135), prop: PAN }, { piece: carafe }],
  },
  ramen: {
    settings: [{ tray: DARK, dishes: [[ramen, 0, -0.16], [spoon, 0.02, 0.06], stick] },
      { tray: LACQUER, dishes: [[gyoza, 0, -0.15], [teacup(BLUE), 0, 0.16], stick] }],
    heroes: [{ piece: ramen, prop: BOWL }, { piece: toppings }],
  },
  grill: {
    settings: [{ tray: DARK, dishes: [[sizzleBoard, 0, -0.14], [riceBowl, -0.03, 0.12], fork] },
      { tray: LACQUER, dishes: [[beefBowl, 0, -0.15], [spoon, 0.02, 0.08], stick] }],
    heroes: [{ piece: sizzle, prop: [0.5, -0.048, 0.05] }, { piece: salad }],
  },
  dimsum: {
    settings: [{ tray: LACQUER, dishes: [[steamer(1), 0, -0.17], [teacup(CELADON), 0, 0.12], stick] },
      { tray: DARK, dishes: [[wontonSoup, 0, -0.15], [spoon, 0.02, 0.08]] }],
    heroes: [{ piece: steamer(3) }, { piece: teapot(CELADON) }],
  },
  hawaiian: {
    settings: [{ tray: WOOD, dishes: [[pancakes, 0, -0.14], [cutlery, 0.02, 0.17]] },
      { tray: WOOD, dishes: [[locoMoco, 0, -0.14], [spoon, 0.02, 0.12]] }],
    heroes: [{ piece: shrimpPlate, prop: PLATE }, { piece: pineapple }],
  },
  cafe: {
    settings: [{ tray: WOOD, dishes: [[cake, 0, -0.17], [coffee, 0, 0.13]] },
      { tray: WOOD, dishes: [[parfait, 0, -0.14], [cookies, 0, 0.09]] }],
    heroes: [{ piece: omelette, prop: PLATE }, { piece: parfait }],
  },
  japanese: {
    settings: [{ tray: LACQUER, dishes: [[sashimi, -0.01, -0.15], [teacup(TENMOKU), 0, 0.12], stick] },
      { tray: DARK, dishes: [[jubako, -0.03, -0.17], [soup, 0.03, 0.12], stick] }],
    heroes: [{ piece: donabe }, { piece: sake }],
  },
};

/** Position, normal and linear colour, nine numbers a vertex, in the case frame. */
function counterVertices(family: DiningFamily, rgb: (hex: string) => readonly [number, number, number]): number[] {
  const out: number[] = [];
  /** Builds one item about its own origin, leans it toward the glass and lowers or raises it until it touches `base`. */
  const place = (piece: Piece, x: number, base: number, z: number, lean = 0) => {
    const verts: number[] = [], c = Math.cos(lean), s = Math.sin(lean);
    const vertex = (px: number, py: number, pz: number, nx: number, ny: number, nz: number, color: string) =>
      verts.push(px * c + py * s, py * c - px * s, pz, nx * c + ny * s, ny * c - nx * s, nz, ...rgb(color));
    piece({
      lathe(seg, profile, colors, ox = 0, oy = 0, oz = 0, sz = 1) {
        colors.forEach((color, band) => {
          const [r0, y0] = profile[band]!, [r1, y1] = profile[band + 1]!;
          const length = Math.hypot(r1 - r0, y1 - y0), nr = (y1 - y0) / length, ny = (r0 - r1) / length;
          const at = (j: number, r: number, y: number) => {
            const a = (j % seg) / seg * Math.PI * 2, cos = Math.cos(a), sin = Math.sin(a);
            const n = Math.hypot(nr * cos, ny, nr * sin / sz);
            vertex(ox + r * cos, oy + y, oz + r * sin * sz, nr * cos / n, ny / n, nr * sin / sz / n, color);
          };
          for (let j = 0; j < seg; j++) {
            if (r0 > 0) { at(j, r0, y0); at(j, r1, y1); at(j + 1, r0, y0); }
            if (r1 > 0) { at(j + 1, r0, y0); at(j, r1, y1); at(j + 1, r1, y1); }
          }
        });
      },
      box(w, h, d, color, ox = 0, oy = 0, oz = 0, yaw = 0, tip = 0) {
        const ct = Math.cos(tip), st = Math.sin(tip), cy = Math.cos(yaw), sy = Math.sin(yaw);
        const turn = (x0: number, y0: number, z0: number) => {
          const lx = x0 * ct + y0 * st;
          return [lx * cy + z0 * sy, y0 * ct - x0 * st, z0 * cy - lx * sy] as const;
        };
        // Outward normal, then two edge axes whose cross product is that normal.
        const faces = [
          [[1, 0, 0], [0, 1, 0], [0, 0, 1]], [[-1, 0, 0], [0, 0, 1], [0, 1, 0]],
          [[0, 0, 1], [1, 0, 0], [0, 1, 0]], [[0, 0, -1], [0, 1, 0], [1, 0, 0]],
          [[0, 1, 0], [0, 0, 1], [1, 0, 0]],
        ] as const;
        for (const [n, u, v] of faces) {
          const normal = turn(n[0], n[1], n[2]);
          for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]] as const) {
            const p = turn((n[0] + a * u[0] + b * v[0]) * w / 2, (n[1] + a * u[1] + b * v[1] + 1) * h / 2, (n[2] + a * u[2] + b * v[2]) * d / 2);
            vertex(ox + p[0], oy + p[1], oz + p[2], normal[0], normal[1], normal[2], color);
          }
        }
      },
    });
    let low = Infinity;
    for (let i = 1; i < verts.length; i += 9) low = Math.min(low, verts[i]!);
    for (let i = 0; i < verts.length; i += 9) {
      out.push(verts[i]! + x, verts[i + 1]! + base - low, verts[i + 2]! + z);
      for (let j = 3; j < 9; j++) out.push(verts[i + j]!);
    }
  };
  const { settings, heroes } = DISPLAYS[family];
  [-1.35, -0.45, 0.45, 1.35].forEach((z, i) => {
    // The two halves mirror, so neighbouring trays do not repeat the same spacing.
    const { tray: [edge, face], dishes } = settings[i % 2]!, side = i < 2 ? 1 : -1;
    place(k => { k.box(0.36, 0.012, 0.66, edge); k.box(0.336, 0.003, 0.636, face, 0, 0.0115); }, FRONT_X, FRONT_Y, z);
    for (const [piece, dx, dz] of dishes) place(piece, FRONT_X + dx, FRONT_Y + TRAY_TOP, z + side * dz);
  });
  [-1.5, -0.75, 0, 0.75, 1.5].forEach((z, i) => {
    const { piece, prop } = heroes[i % 2]!;
    place(piece, RISER_X, RISER_Y, z, prop?.[0]);
    if (prop) place(k => k.box(0.03, prop[2], 0.09, TIMBER), RISER_X + prop[1], RISER_Y, z);
  });
  return out;
}

/** Restaurant samples inside every given case, `y` being the floor. One mesh, one draw, the same on both render tiers. */
export function galleryDining(THREE: typeof T, y: number, bays: readonly DiningBay[]): T.Mesh<T.BufferGeometry, T.MeshStandardMaterial> {
  const colors = new Map<string, readonly [number, number, number]>();
  const rgb = (hex: string) => {
    let value = colors.get(hex);
    if (!value) { const { r, g, b } = new THREE.Color(hex); colors.set(hex, value = [r, g, b]); }
    return value;
  };
  const position: number[] = [], normal: number[] = [], color: number[] = [];
  for (const bay of bays) {
    const verts = counterVertices(diningFamily(bay.category), rgb), f = bay.facing < 0 ? -1 : 1;
    // A half turn (x and z together), not a mirror, keeps the winding for either facing.
    for (let i = 0; i < verts.length; i += 9) {
      position.push(bay.x + f * verts[i]!, y + verts[i + 1]!, bay.z + f * verts[i + 2]!);
      normal.push(f * verts[i + 3]!, verts[i + 4]!, f * verts[i + 5]!);
      color.push(verts[i + 6]!, verts[i + 7]!, verts[i + 8]!);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normal, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(color, 3));
  geometry.computeBoundingSphere();
  const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0, fog: false }));
  mesh.name = "gallery-dining-samples";
  return mesh;
}
