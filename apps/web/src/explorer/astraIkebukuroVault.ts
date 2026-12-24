// The barrel-vaulted North Link passage (Apple Road) of Ikebukuro B1 (graph edge n_west__c_w), as a close-up
// (2026-12-23 JST): five shallow vaults in glazed herringbone tile washed by coves over a deliberately lopsided street.
// East, pale thin brick with framed posters and ceramic ginkgo reliefs; west, reeded teal, a gift shop's window, a
// gallery case and the passage's name in brass; underfoot, ivory tile laid on the diagonal between terrazzo margins. High tier
// only. The PLATEAU shell, portals, fences, routes and collision stay as they are: this is a thin lining on them. All
// finishes, goods and artwork are interpretive and authored here (no photo, brand, tenant or direction): four draws and one
// painted sheet (astraIkebukuroVaultArt.ts), lit by the analytic room below. The rooms behind the two windows are modelled
// in astraIkebukuroVaultShop.ts.
import * as THREE from "three";
import { astraNoiseGLSL } from "./astraSkin.ts";
import { lettering, vaultSheet } from "./astraIkebukuroVaultArt.ts";
import {
  apple, BRASS, BRICK, BRONZE, CASES, DX, DZ, EAST, ENAMEL, FIELD, FLOOR_Y, INK, IVORY, LAMP, LEAF, METAL, Mould, OAK, OPAL, OX, OZ, PLASTER, print,
  RED, REED, SLOT, STONE, TEAL, TX, TZ, type V3, VAULT, vaultPoint, WEST, WHITE, wallT,
} from "./astraIkebukuroVaultKit.ts";
import { dressWestGallery } from "./astraIkebukuroGallery.ts";
import { shopDepthTwin, shopGeometry, shopMaterial } from "./astraIkebukuroVaultShop.ts";

/** The five vaults [south end, north end] in s; the 2 m between them are flat ribs. */
const BAYS: ReadonlyArray<[number, number]> = [[0, 4.09], [6.065, 10.08], [12.04, 16.46], [18.445, 22.98], [24.945, 28.38]];
const S0 = -0.6, S1 = 29.4;
/** The west wall's existing portals [south, north, top]; their painted backdrops stay in view. */
const PORTALS: ReadonlyArray<[number, number, number]> = [[2.03, 6.7, 2.78], [10.73, 15.19, 2.29], [16.02, 21.07, 2.29], [26.51, 28.44, 2.17]];
/** Lining heights: vault crown and radius, flat margins, ribs, wainscot, wall top. */
const CROWN = 3.355, RADIUS = 3.766, MARGIN_H = 2.745, RIB_H = 2.785, DADO = 1.02, WALL_TOP = 2.62;
const VAULT_HALF = 1.96;
/** Ceiling lanterns on the ribs, and the wall lamps [s, side]. */
const LANTERNS = [5.08, 11.06, 17.45, 23.96];
const WALL_LAMPS: ReadonlyArray<[number, number]> = [[5.08, 1], [11.06, 1], [17.45, 1], [23.96, 1], [15.605, -1], [23.96, -1]];
/** Ginkgo reliefs [side, south, north]. */
const MURALS: ReadonlyArray<[number, number, number]> = [
  ...[BAYS[1]!, BAYS[3]!, BAYS[4]!].map(([a, b]): [number, number, number] => [1, a + 0.2, b - 0.2]),
  [-1, 21.4, 23.5],
];
/** East-wall posters: B1 sheets (0.728 × 1.03 m) by threes in the bays between the reliefs. [centre s, artwork]. */
const POSTERS: ReadonlyArray<[number, number]> = [BAYS[0]!, BAYS[2]!].flatMap(([a, b], bay) =>
  [0, 1, 2].map((k): [number, number] => [(a + b) / 2 + (k - 1) * 1.2, bay * 3 + k]));
const POSTER_H: [number, number] = [1.33, 2.36];
/** The passage's name on the south-west pier [south, north], under its own picture light. */
const NAME: [number, number] = [-0.02, 1.46];
const MURAL_H: [number, number] = [1.17, 2.48];

/** What a fine brass bead lies on (`st`: its radius, then this); it sinks into that once thinner than a pixel. */
const ON_BRONZE = 0, ON_PLASTER = 1, ON_STONE = 2;

const vaultH = (t: number) => CROWN - RADIUS + Math.sqrt(RADIUS * RADIUS - t * t);
/** The ceiling: glazed vaults, ribs, oak margins, bronze cove ledges, brass arch trims and the rib lanterns. */
function ceiling(m: Mould): void {
  BAYS.forEach(([a, b], i) => {
    const s0 = a + 0.02, s1 = b - 0.02;
    m.grid(28, 1, VAULT, WHITE, (u, v) => {
      const t = (u * 2 - 1) * VAULT_HALF, s = s0 + (s1 - s0) * v, h = vaultH(t);
      return { p: [s, t, h], n: [0, -t, -(h - CROWN + RADIUS)], st: [RADIUS * Math.asin(t / RADIUS), s] };
    });
    // The lunettes closing each vault, down behind the rib's lip.
    for (const [s, n] of [[s0, 1], [s1, -1]] as const) {
      m.grid(28, 1, PLASTER, WHITE, (u, v) => {
        const t = (u * 2 - 1) * VAULT_HALF;
        return { p: [s, t, MARGIN_H + (vaultH(t) - MARGIN_H) * v], n: [n, 0, 0] };
      });
      // A brass rod on the arris, and a bronze lip under the lunette.
      const arc = Array.from({ length: 29 }, (_, k): V3 => {
        const t = ((k / 28) * 2 - 1) * 1.8;
        return [s + n * 0.012, t, vaultH(t) - 0.012];
      });
      m.tube(arc, () => 0.013, 8, METAL, BRASS, [0.013, ON_PLASTER]);
      m.box([s - 0.035, s + 0.035], [-1.76, 1.76], [2.752, 2.8], METAL, BRONZE, 0.008);
    }
    const next = BAYS[i + 1];
    if (next) m.quad([b - 0.02, -VAULT_HALF, RIB_H], [next[0] + 0.02, -VAULT_HALF, RIB_H], [next[0] + 0.02, VAULT_HALF, RIB_H],
      [b - 0.02, VAULT_HALF, RIB_H], [0, 0, -1], PLASTER);
  });
  for (const [a, b] of [[S0, BAYS[0]![0] + 0.02], [BAYS[4]![1] - 0.02, S1]] as const) {
    m.quad([a, -2, MARGIN_H], [b, -2, MARGIN_H], [b, 2, MARGIN_H], [a, 2, MARGIN_H], [0, 0, -1], PLASTER);
  }
  for (const side of [-1, 1]) {
    const wall = side > 0 ? EAST : WEST;
    m.quad([S0, side * 1.95, MARGIN_H], [S1, side * 1.95, MARGIN_H], [S1, side * wall, MARGIN_H], [S0, side * wall, MARGIN_H], [0, 0, -1], OAK);
    // The cove ledge: a bronze tray whose inner lip hides the strip that washes the vaults.
    const ledge: Array<[number, number]> = [[2.08, 2.745], [2.08, 2.7], [2.065, 2.678], [2.04, 2.668], [1.79, 2.668], [1.765, 2.678], [1.752, 2.7], [1.752, 2.79], [1.774, 2.79], [1.774, 2.75]];
    m.sweep(ledge.map(([t, h]) => [t * side, h]), S0, S1, [1.92 * side, 2.72], METAL, BRONZE);
    m.sweep([[1.752 * side, 2.79], [1.774 * side, 2.79]], S0, S1, [1.763 * side, 2.7], METAL, BRASS);
    // A slotted ivory air trim between the tray and the oak, held by two bronze lips.
    m.quad([S0 + 0.06, side * 2.105, MARGIN_H - 0.006], [S1 - 0.06, side * 2.105, MARGIN_H - 0.006], [S1 - 0.06, side * 2.265, MARGIN_H - 0.006], [S0 + 0.06, side * 2.265, MARGIN_H - 0.006], [0, 0, -1], SLOT);
    for (const t of [2.097, 2.273]) m.box([S0 + 0.05, S1 - 0.05], [side * (t - 0.008), side * (t + 0.008)], [2.727, 2.75], METAL, BRONZE, 0.004);
    // A fine brass bead along the tray's underside.
    m.tube([[S0, side * 1.915, 2.667], [S1, side * 1.915, 2.667]], () => 0.01, 8, METAL, BRASS, [0.01, ON_BRONZE]);
  }
  // Fascias closing both mouths.
  m.box([S0 - 0.09, S0 + 0.05], [-WEST, EAST - 0.1], [2.605, 2.79], METAL, BRONZE, 0.012);
  m.box([S1 - 0.05, S1 + 0.09], [-WEST, EAST], [2.605, 2.79], METAL, BRONZE, 0.012);

  for (const s of LANTERNS) {
    m.lathe(s, 0, [[0.012, 2.586], [0.06, 2.588], [0.11, 2.596], [0.155, 2.61], [0.19, 2.631], [0.212, 2.658], [0.22, 2.69]], 40, LAMP, OPAL, [0, 2.75]);
    m.lathe(s, 0, [[0.216, 2.692], [0.236, 2.68], [0.252, 2.688], [0.256, 2.706], [0.25, 2.735], [0.27, 2.752], [0.272, 2.786]], 40, METAL, BRASS, [0.2, 2.74]);
    m.lathe(s, 0, [[0.001, 2.562], [0.012, 2.567], [0.016, 2.578], [0.012, 2.588], [0.022, 2.592]], 12, METAL, BRASS, [0, 2.58]);
    for (let k = 0; k < 8; k++) {
      const w = (k / 8) * Math.PI * 2;
      const rib: V3[] = [[0.02, 2.583], [0.112, 2.592], [0.193, 2.628], [0.222, 2.69]].map(([r, h]) => [s + Math.cos(w) * r!, Math.sin(w) * r!, h!]);
      m.tube(rib, () => 0.0045, 5, METAL, BRASS);
    }
    // On each rib: a sprinkler to the west, a ceiling speaker to the east.
    m.lathe(s + 0.3, -1.22, [[0.001, 2.728], [0.017, 2.729], [0.017, 2.733], [0.006, 2.737], [0.007, 2.766], [0.034, 2.77], [0.04, 2.786]], 14, METAL, BRASS, [0, 2.78]);
    m.lathe(s - 0.25, 1.2, [[0.001, 2.772], [0.066, 2.771]], 24, SLOT, WHITE, [0, 2.8]);
    m.lathe(s - 0.25, 1.2, [[0.066, 2.773], [0.07, 2.766], [0.082, 2.768], [0.09, 2.786]], 24, ENAMEL, IVORY, [0.075, 2.79]);
  }
}

/** Half-round teal tiles standing side by side, `d` proud of the wall. */
function reeds(m: Mould, side: number, a: number, b: number, d: number, h0: number, h1: number): void {
  const count = Math.max(1, Math.round((b - a) / 0.075)), w = (b - a) / count;
  for (let i = 0; i < count; i++) {
    m.grid(6, 1, REED, WHITE, (u, v) => {
      const x = (u * 2 - 1) * 1.22;
      return { p: [a + (i + u) * w, wallT(side, d + 0.032 * (Math.cos(x) - Math.cos(1.22))), h0 + v * (h1 - h0)], n: [Math.sin(x), -side * Math.cos(x), 0], st: [i, u] };
    });
  }
}

/** The walls: brick to the east; skirting, reeded teal wainscot and plaster to the west; portal architraves, frames, lamps. */
function walls(m: Mould): void {
  // Runs of solid wall between the portals' architraves (0.14 m).
  const runs: Array<[number, number, number]> = [[1, 0.06, S1]];
  let from = S0;
  // The shopfront case reaches the floor, so it interrupts the wall like a portal without an architrave.
  const [shop0, shop1] = CASES[0]!;
  const breaks: Array<[number, number]> = [...PORTALS.map(([a, b]): [number, number] => [a - 0.14, b + 0.14]), [shop0, shop1]];
  for (const [a, b] of breaks.sort((p, q) => p[0] - q[0])) { runs.push([-1, from, a]); from = b; }
  runs.push([-1, from, S1]);
  for (const [side, a, b] of runs) {
    const T = (d: number) => wallT(side, d), n: V3 = [0, -side, 0];
    const foot = side > 0 ? 0.1 : DADO;
    m.quad([a, T(0.012), foot], [b, T(0.012), foot], [b, T(0.012), WALL_TOP + 0.02], [a, T(0.012), WALL_TOP + 0.02], n, side > 0 ? BRICK : PLASTER);
    // The brick carries one slim course of the same teal, level with the wainscot opposite.
    reeds(m, side, a, b, 0.01, side > 0 ? 0.925 : 0.1, DADO - 0.03);
    m.sweep([[T(0), 0], [T(0.036), 0], [T(0.036), 0.092], [T(0.028), 0.104], [T(0.008), 0.106]], a, b, [T(0.01), 0.05], STONE);
    m.sweep([[T(0.006), 0.982], [T(0.032), 0.986], [T(0.042), 0.996], [T(0.042), 1.014], [T(0.034), 1.024], [T(0.01), 1.028]], a, b, [T(0.01), 1.005], METAL, BRASS);
  }
  m.quad([shop0, wallT(-1, 0.012), 2.5], [shop1, wallT(-1, 0.012), 2.5], [shop1, wallT(-1, 0.012), WALL_TOP + 0.02], [shop0, wallT(-1, 0.012), WALL_TOP + 0.02], [0, 1, 0], PLASTER);
  for (const [a, b, top] of PORTALS) {
    const T = (d: number) => wallT(-1, d), high = top > 2.6;
    if (!high) {
      m.quad([a - 0.14, T(0.012), top + 0.1], [b + 0.14, T(0.012), top + 0.1], [b + 0.14, T(0.012), WALL_TOP + 0.02], [a - 0.14, T(0.012), WALL_TOP + 0.02], [0, 1, 0], PLASTER);
      m.box([a - 0.14, b + 0.14], [T(0), T(0.055)], [top, top + 0.15], STONE, WHITE, 0.012);
      m.tube([[a, T(0.05), top + 0.012], [b, T(0.05), top + 0.012]], () => 0.009, 8, METAL, BRASS, [0.009, ON_STONE]);
    }
    const jamb = high ? WALL_TOP + 0.01 : top;
    for (const [s0, s1, bead] of [[a - 0.14, a, a - 0.012], [b, b + 0.14, b + 0.012]] as const) {
      m.box([s0, s1], [T(0), T(0.05)], [0, jamb], STONE, WHITE, 0.012);
      m.tube([[bead, T(0.05), 0.02], [bead, T(0.05), jamb]], () => 0.009, 8, METAL, BRASS, [0.009, ON_STONE]);
    }
  }
  // Pilasters at the two mouths; the south-east one sleeves the wall's own return.
  for (const [s0, s1, t0, t1] of [
    [S0 - 0.06, 0.07, 3.3, EAST], [S1 - 0.12, S1 + 0.06, 3.405, EAST], [S0 - 0.06, S0 + 0.12, -WEST, -3.395], [S1 - 0.12, S1 + 0.06, -WEST, -3.395],
  ] as const) m.box([s0, s1], [t0, t1], [0, 2.66], STONE, WHITE, 0.014);
  for (const side of [-1, 1]) {
    const T = (d: number) => wallT(side, d);
    // Cornice: a cavetto between two fillets.
    const curve = Array.from({ length: 7 }, (_, k): [number, number] => {
      const w = (k / 6) * Math.PI / 2;
      return [T(0.03 + 0.075 * (1 - Math.cos(w))), 2.645 + 0.075 * Math.sin(w)];
    });
    m.sweep([[T(0), WALL_TOP], [T(0.03), WALL_TOP], ...curve, [T(0.12), 2.72], [T(0.12), 2.748]], side > 0 ? 0.05 : S0, S1, [T(0), 2.75], PLASTER);
    m.tube([[side > 0 ? 0.06 : S0, T(0.03), 2.632], [S1, T(0.03), 2.632]], () => 0.009, 8, METAL, BRASS, [0.009, ON_PLASTER]);
  }
  for (const [side, a, b] of MURALS) {
    const T = (d: number) => wallT(side, d), [h0, h1] = MURAL_H, d: [number, number] = [T(0.004), T(0.044)];
    m.quad([a, T(0.018), h0], [b, T(0.018), h0], [b, T(0.018), h1], [a, T(0.018), h1], [0, -side, 0], FIELD);
    m.box([a - 0.028, a], d, [h0 - 0.028, h1], METAL, BRASS);
    m.box([b, b + 0.028], d, [h0 - 0.028, h1], METAL, BRASS);
    m.box([a, b], d, [h0 - 0.028, h0], METAL, BRASS);
    // The picture light: a slim bronze trough with its diffuser underneath.
    m.box([a - 0.028, b + 0.028], [T(0.004), T(0.115)], [h1 + 0.006, h1 + 0.058], METAL, BRONZE, 0.01);
    m.quad([a + 0.04, T(0.07), h1 + 0.004], [b - 0.04, T(0.07), h1 + 0.004], [b - 0.04, T(0.1), h1 + 0.004], [a + 0.04, T(0.1), h1 + 0.004], [0, 0, -1], LAMP, OPAL);
  }
  for (const [s, side] of WALL_LAMPS) {
    const T = (d: number) => wallT(side, d);
    m.box([s - 0.05, s + 0.05], [T(0.008), T(0.028)], [1.16, 2.44], METAL, BRONZE, 0.008);
    m.tube([[s, T(0.076), 1.25], [s, T(0.076), 2.35]], () => 0.026, 16, LAMP, OPAL);
    for (const h of [1.235, 2.365]) {
      m.lathe(s, T(0.076), [[0.001, h - 0.024], [0.022, h - 0.022], [0.031, h - 0.012], [0.031, h + 0.012], [0.022, h + 0.022], [0.001, h + 0.024]], 16, METAL, BRASS, [0, h]);
      m.box([s - 0.01, s + 0.01], [T(0.02), T(0.06)], [h - 0.008, h + 0.008], METAL, BRASS, 0.003);
    }
  }
  // A double handrail on the long west pier, returned to the wall.
  for (const [a, b] of [[21.42, 26.16]] as const) for (const h of [0.62, 0.82]) {
    const T = (d: number) => wallT(-1, d), r = 0.045;
    const turn = (s: number, dir: number) => Array.from({ length: 6 }, (_, k): V3 => {
      const w = (k / 5) * Math.PI / 2;
      return [s + dir * r * (1 - Math.cos(w)), T(0.055 + r * Math.sin(w)), h];
    });
    m.tube([[a, T(0.01), h], ...turn(a, 1), ...turn(b, -1).reverse(), [b, T(0.01), h]], () => 0.017, 12, METAL, BRASS);
    const posts = Math.round((b - a) / 1.15);
    for (let k = 1; k < posts; k++) {
      const s = a + ((b - a) * k) / posts;
      m.tube([[s, T(0.012), h - 0.05], [s, T(0.075), h - 0.045], [s, T(0.1), h - 0.012]], () => 0.007, 8, METAL, BRONZE);
      m.box([s - 0.022, s + 0.022], [T(0.02), T(0.046)], [h - 0.075, h - 0.025], METAL, BRONZE, 0.006);
    }
  }
}

/** Raised lettering: each pen stroke a half-round brass rod with rounded ends. (s, h) is the foot of the reader's left end. */
function letters(m: Mould, side: number, text: string, s: number, h: number, size: number, r: number, tint: V3): void {
  for (const stroke of lettering(text)) {
    const pts = stroke.map(([x, y]) => new THREE.Vector2(s - side * x * size, h + y * size));
    const heading = (i: number) => pts[Math.min(pts.length - 1, i + 1)]!.clone().sub(pts[Math.max(0, i - 1)]!).normalize();
    const last = pts.length - 1, cap = [[1, 0.04], [0.8, 0.6], [0.4, 0.92]] as const;
    const rings: Array<{ c: THREE.Vector2; d: THREE.Vector2; k: number }> = [
      ...cap.map(([back, k]) => ({ c: pts[0]!.clone().addScaledVector(heading(0), -back * r), d: heading(0), k })),
      ...pts.map((c, i) => ({ c, d: heading(i), k: 1 })),
      ...[...cap].reverse().map(([on, k]) => ({ c: pts[last]!.clone().addScaledVector(heading(last), on * r), d: heading(last), k })),
    ];
    m.grid(6, rings.length - 1, METAL, tint, (u, v) => {
      const { c, d, k } = rings[Math.round(v * (rings.length - 1))]!, w = u * Math.PI, x = Math.cos(w), z = Math.sin(w);
      return { p: [c.x - d.y * x * r * k, wallT(side, 0.013 + z * r * k * 1.5), c.y + d.x * x * r * k], n: [-d.y * x, -side * z, d.x * x] };
    });
  }
}

/** The passage's name on the south-west pier: a glazed apple with a ginkgo leaf, and hand-drawn brass lettering. */
function nameplate(m: Mould): void {
  const [a, b] = NAME, mid = (a + b) / 2, T = (d: number) => wallT(-1, d), h1 = MURAL_H[1];
  m.box([a, b], [T(0.004), T(0.115)], [h1 + 0.006, h1 + 0.058], METAL, BRONZE, 0.01);
  m.quad([a + 0.04, T(0.07), h1 + 0.004], [b - 0.04, T(0.07), h1 + 0.004], [b - 0.04, T(0.1), h1 + 0.004], [a + 0.04, T(0.1), h1 + 0.004], [0, 0, -1], LAMP, OPAL);
  apple(m, mid, T(0.014), 1.96, 0.21, RED, true);
  leaf(m, -1, mid + 0.17, 2.215, 0.12, -1.05, 0.5, [0.84, 0.56, 0.12], 2.1, PLASTER);
  // Two more leaves have come loose and are drifting towards the vaults.
  leaf(m, -1, mid + 0.47, 2.1, 0.072, -0.5, 0.9, [0.62, 0.53, 0.14], 4.4, PLASTER);
  leaf(m, -1, mid + 0.6, 1.84, 0.055, 0.7, 0.7, [0.36, 0.47, 0.18], 0.7, PLASTER);
  const size = 0.165, wide = (6 * 1.1 + 0.9 - 0.2) * size;
  letters(m, -1, "アップルロード", mid - wide / 2, 1.475, size, 0.0105, BRASS);
  letters(m, -1, "APPLE ROAD", mid - (9 * 0.98 + 0.64) * 0.026, 1.345, 0.052, 0.0036, BRONZE);
}

/** Aluminium poster frames on the brick, each with its hinge line and two key locks. */
function posters(m: Mould): void {
  const T = (d: number) => wallT(1, d), [h0, h1] = POSTER_H, alloy: V3 = [0.72, 0.68, 0.6], w = 0.034;
  for (const [s, sheet] of POSTERS) {
    const a = s - 0.364, b = s + 0.364, d: [number, number] = [T(0.008), T(0.042)];
    print(m, 1, a, b, 0.02, h0, h1, sheet);
    m.box([a - w, a], d, [h0 - w, h1 + w], METAL, alloy);
    m.box([b, b + w], d, [h0 - w, h1 + w], METAL, alloy);
    m.box([a, b], d, [h0 - w, h0], METAL, alloy);
    m.box([a, b], d, [h1, h1 + w], METAL, alloy);
    // The dark gasket inside the frame.
    for (const [s0, s1, z0, z1] of [[a, a + 0.007, h0, h1], [b - 0.007, b, h0, h1], [a, b, h0, h0 + 0.007], [a, b, h1 - 0.007, h1]] as const) {
      m.box([s0, s1], [T(0.012), T(0.028)], [z0, z1], ENAMEL, INK, 0.002);
    }
    for (const x of [a + 0.12, b - 0.12]) m.box([x - 0.009, x + 0.009], [T(0.04), T(0.047)], [h0 - w / 2 - 0.009, h0 - w / 2 + 0.009], METAL, BRONZE, 0.003);
  }
}

/** A case's frame round its glass: bronze ends the full depth of the case, slim mullions at the pane, brass beads. What is
 *  seen through it belongs to astraIkebukuroVaultShop.ts. */
function frame(m: Mould, [a, b, h0, h1, depth]: readonly [number, number, number, number, number], panes: number): void {
  const T = (d: number) => wallT(-1, d);
  for (const [x0, x1, n] of [[a, a + 0.038, 1], [b - 0.038, b, -1]] as const) {
    m.box([x0, x1], [T(0.004), T(depth + 0.008)], [h0, h1], METAL, BRONZE, 0.004);
    m.box([n > 0 ? x1 : x0 - 0.004, n > 0 ? x1 + 0.004 : x0], [T(depth - 0.004), T(depth + 0.007)], [h0, h1], METAL, BRASS, 0.001);
  }
  for (let i = 1; i < panes; i++) {
    const s = a + ((b - a) * i) / panes;
    m.box([s - 0.008, s + 0.008], [T(depth - 0.002), T(depth + 0.012)], [h0, h1], METAL, BRONZE, 0.003);
    m.box([s - 0.0025, s + 0.0025], [T(depth + 0.01), T(depth + 0.015)], [h0, h1], METAL, BRASS, 0.001);
  }
  for (const [y0, y1] of [[h0, h0 + 0.014], [h1 - 0.014, h1]] as const) m.box([a + 0.038, b - 0.038], [T(depth - 0.002), T(depth + 0.009)], [y0, y1], METAL, BRASS, 0.003);
}

/** The shopfront: reeded counter, three tall panes, and a striped tile canopy. */
function shopfront(m: Mould): void {
  const shop = CASES[0]!, [a, b, h0, h1, depth] = shop, T = (d: number) => wallT(-1, d);
  m.box([a, b], [T(0), T(depth - 0.04)], [0, 0.1], STONE, WHITE, 0.004);
  m.box([a, b], [T(0), T(depth - 0.014)], [0.1, h0 - 0.04], ENAMEL, TEAL, 0.004);
  reeds(m, -1, a + 0.004, b - 0.004, depth - 0.018, 0.112, h0 - 0.055);
  m.box([a - 0.008, b + 0.008], [T(0), T(depth + 0.026)], [h0 - 0.043, h0], STONE, WHITE, 0.01);
  m.box([a, b], [T(depth + 0.004), T(depth + 0.03)], [h0 - 0.055, h0 - 0.042], METAL, BRASS, 0.004);
  frame(m, shop, 3);
  // Canopy: a soffit, then bowed ivory and teal tiles between bronze rails.
  m.box([a - 0.004, b + 0.004], [T(0), T(depth + 0.004)], [h1, 2.262], METAL, BRONZE, 0.006);
  const stripes = 33, w = (b - a) / stripes;
  for (let i = 0; i < stripes; i++) {
    m.grid(6, 1, ENAMEL, i % 2 ? TEAL : IVORY, (u, v) => {
      const x = (u * 2 - 1) * 1.1;
      return { p: [a + (i + u) * w, T(depth - 0.012 + 0.03 * (Math.cos(x) - Math.cos(1.1))), 2.255 + v * 0.23], n: [Math.sin(x), Math.cos(x), 0] };
    });
  }
  for (const s of [a, b]) m.quad([s, T(0.004), 2.255], [s, T(depth - 0.01), 2.255], [s, T(depth - 0.01), 2.49], [s, T(0.004), 2.49], [s === a ? -1 : 1, 0, 0], ENAMEL, TEAL);
  m.box([a - 0.008, b + 0.008], [T(0), T(depth + 0.018)], [2.482, 2.524], METAL, BRONZE, 0.008);
  m.box([a - 0.002, b + 0.002], [T(depth + 0.012), T(depth + 0.022)], [2.496, 2.508], METAL, BRASS, 0.003);
}

/** The gallery case over the handrail: only its frame and ledges. */
function plates(m: Mould): void {
  const shelf = CASES[1]!, [a, b, h0, h1, depth] = shelf, T = (d: number) => wallT(-1, d);
  frame(m, shelf, 1);
  for (const [z0, z1] of [[h0 - 0.034, h0], [h1, h1 + 0.034]] as const) m.box([a - 0.012, b + 0.012], [T(0.004), T(depth + 0.012)], [z0, z1], METAL, BRONZE, 0.006);
}

/** Leaf colour along the walk: summer green at the south mouth, gold in the middle, amber to the north. */
function leafTint(s: number, r: number): V3 {
  const k = Math.min(1, Math.max(0, s / 28.4 + (r - 0.5) * 0.36)) * 2;
  const stops: V3[] = [[0.3, 0.47, 0.19], [0.86, 0.58, 0.11], [0.8, 0.31, 0.055]];
  const i = Math.min(1, Math.floor(k)), f = k - i;
  return [0, 1, 2].map((c) => stops[i]![c]! + (stops[i + 1]![c]! - stops[i]![c]!) * f) as V3;
}

/** One ginkgo leaf in relief: a folded, notched fan lifting off the wall, its stem, and its shadow on the glaze. */
function leaf(m: Mould, side: number, s: number, h: number, size: number, turn: number, curl: number, tint: V3, seed: number, on = FIELD): void {
  const c = Math.cos(turn), d = Math.sin(turn);
  // Leaf space: x across, y up the blade from the stem joint, z off the wall; turned about the blade's middle.
  const place = (x: number, y: number, z: number, base: number): V3 => {
    const v = y - 0.42;
    return [s + (x * c - v * d) * size, wallT(side, base + z * size), h + (x * d + v * c) * size];
  };
  const blade = (u: number, v: number): V3 => {
    const w = u * 1.14, r = v * (1 - 0.34 * Math.exp(-((u / 0.075) ** 2)) + 0.028 * Math.sin(u * 15 + seed) - 0.1 * u * u);
    return [Math.sin(w) * r, Math.cos(w) * r, 0.05 + curl * r * r * (0.16 + 0.3 * u * u) + 0.03 * Math.sin(u * 14 + seed * 2) * r * r + 0.09 * r * (1 - r)];
  };
  const normal = (u: number, v: number): V3 => {
    const e = 0.02, w = Math.max(v, 0.06);
    const [a, b, p, q] = [blade(u - e, w), blade(u + e, w), blade(u, w - e), blade(u, w + e)];
    const n = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]).cross(new THREE.Vector3(q[0] - p[0], q[1] - p[1], q[2] - p[2]));
    if (n.z < 0) n.negate();
    n.normalize();
    return [n.x * c - n.y * d, -side * n.z, n.x * d + n.y * c];
  };
  m.grid(16, 4, LEAF, tint, (i, j) => {
    const u = i * 2 - 1;
    return { p: place(...blade(u, j), 0.02), n: normal(u, j), st: [u, j] };
  });
  const stem = Array.from({ length: 6 }, (_, k): V3 => {
    const v = k / 5;
    return place(Math.sin(v * 1.7) * 0.2 * Math.sin(seed * 3), 0.03 - v * 0.78, 0.05 + 0.05 * Math.sin(v * Math.PI), 0.02);
  });
  m.tube(stem, (k) => size * (0.032 - 0.014 * k), 5, LEAF, [tint[0] * 0.8, tint[1] * 0.8, tint[2] * 0.8]);
  // The picture light stands above, so the shadow falls a little below.
  const drop = size * (0.09 + 0.1 * curl);
  m.grid(16, 1, on, on === FIELD ? [0.36, 0.36, 0.36] : [0.6, 0.57, 0.53], (i, j) => {
    const [x, y] = blade(i * 2 - 1, j), p = place(x * 1.04, y * 1.03, 0, 0.0205);
    return { p: [p[0], p[1], p[2] - drop], n: [0, -side, 0] };
  });
}

/** Leaves adrift across the panels in one long rising and falling current. */
function reliefs(m: Mould): number {
  let state = 0x1f7a3;
  const rnd = () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  let leaves = 0;
  for (const [side, a, b] of MURALS) {
    const placed: Array<[number, number, number]> = [];
    const want = Math.round((b - a) * 17);
    for (let tries = 0; placed.length < want && tries < want * 14; tries++) {
      const s = a + rnd() * (b - a), current = 1.83 + 0.3 * Math.sin(s * 0.62 + (side > 0 ? 0.4 : 2.2));
      const off = (rnd() + rnd() + rnd() - 1.5) * 0.92, h = current + off;
      // Large leaves in the current, small ones thrown clear of it.
      const size = (0.062 + 0.1 * rnd()) * (1.12 - 0.62 * Math.min(1, Math.abs(off) / 0.6)), pad = size * 1.12;
      if (s < a + pad || s > b - pad || h < MURAL_H[0] + pad || h > MURAL_H[1] - pad) continue;
      if (placed.some(([x, y, r]) => Math.hypot(x - s, y - h) < (r + size) * 0.78)) continue;
      placed.push([s, h, size]);
      const flow = Math.cos(s * 0.62 + (side > 0 ? 0.4 : 2.2)) * 0.3;
      leaf(m, side, s, h, size, flow - 0.9 + (rnd() - 0.5) * 2.5, 0.35 + rnd() * 0.85, leafTint(s, rnd()), rnd() * 6.28);
      leaves++;
    }
  }
  return leaves;
}

const f = (v: number) => v.toFixed(5);
const v3 = (v: V3) => `vec3(${v.map(f).join(",")})`;
const list = (values: readonly number[]) => `float[${values.length}](${values.map(f).join(",")})`;
/** Weight of the vault's floor over the hall stone, on world xz: full between the mouths, gone 1 m past them. */
const FIELD_GLSL = /* glsl */ `
  float vaultField(vec2 p){
    vec2 v = p-vec2(${f(OX)},${f(OZ)});
    float s = dot(v,vec2(${f(DX)},${f(DZ)})), t = dot(v,vec2(${f(TX)},${f(TZ)}));
    return smoothstep(-1.45,-.45,s)*(1.-smoothstep(29.25,30.25,s))*step(abs(t),3.75);
  }`;
type Fade = { glsl: string; uniforms: Record<string, THREE.IUniform> };
/** The hall stone's fade less the vault's floor, so the two cross over at the mouths and never multiply. */
export function vaultCut(fade: Fade): Fade {
  const glsl = fade.glsl.replace("float astraFade(vec2 p){", "float astraFadeBeforeVault(vec2 p){");
  if (glsl === fade.glsl) throw new Error("vaultCut: the fade defines no astraFade");
  return { glsl: `${glsl}${FIELD_GLSL}\n  float astraFade(vec2 p){ return astraFadeBeforeVault(p)*(1.-vaultField(p)); }`, uniforms: fade.uniforms };
}

/**
 * The room as light: q and n are (s, t, h). `illum` is what falls on a surface (coves in the vaults, the vaults as
 * area lights over the bays, rib lanterns, wall lamps, picture lights); `room` is what a polished surface sees, found
 * by meeting the reflected ray with the passage's box, so glints and mirrored vaults slide with the walker.
 */
const vec4s = (rows: ReadonlyArray<readonly number[]>) => `vec4[${rows.length}](${rows.map((r) => `vec4(${r.map(f).join(",")})`).join(",")})`;
const ROOM_GLSL = /* glsl */ `
  const float B0[5] = ${list(BAYS.map(([a]) => a))};
  const float B1[5] = ${list(BAYS.map(([, b]) => b))};
  const float LN[4] = ${list(LANTERNS)};
  const float WS[6] = ${list(WALL_LAMPS.map(([s]) => s))};
  const float WT[6] = ${list(WALL_LAMPS.map(([, side]) => wallT(side, 0.076)))};
  // Reliefs (south, north, side) and lit cases (south, north, foot, head; how deep; how much light they give).
  const vec4 MU[${MURALS.length}] = ${vec4s(MURALS.map(([side, a, b]) => [a, b, side, 0]))};
  const vec4 CA[2] = ${vec4s(CASES.map((c) => c.slice(0, 4)))};
  const float CD[2] = ${list(CASES.map((c) => c[4]))};
  const float CG[2] = float[2](1.8,.8);
  const vec3 CREAM = vec3(1.,.905,.755), WARM = vec3(1.,.735,.45);
  float bays(float s, float w){
    float b = 0.;
    for (int i=0;i<5;i++) b += smoothstep(B0[i]-w,B0[i]+w,s)*(1.-smoothstep(B1[i]-w,B1[i]+w,s));
    return b;
  }
  float within(float x, float a, float b, float w){ return smoothstep(a-w,a+w,x)*(1.-smoothstep(b-w,b+w,x)); }
  /** Share of a pixel w wide covered by joints 2h wide on a unit grid; past the grid's own size it is their mean. */
  vec2 joints(vec2 p, vec2 w, vec2 h){
    vec2 e = .5-abs(fract(p)-.5);
    vec2 c = max(min(e+.5*w,h)-max(e-.5*w,-h),0.)/w;
    return mix(c,2.*h,smoothstep(.4,1.,w));
  }
  vec3 illum(vec3 q, vec3 n, float picture){
    for (int i=0;i<2;i++) if (q.y<CD[i]-${f(WEST)} && q.x>CA[i].x && q.x<CA[i].y && q.z>CA[i].z-.01 && q.z<CA[i].w+.01) {
      // Inside a case: the strip overhead, the washi behind, and what comes in through the glass.
      float up = (q.z-CA[i].z)/(CA[i].w-CA[i].z), front = clamp((q.y+${f(WEST)})/CD[i],0.,1.);
      return vec3(1.,.90,.75)*(.58+.42*max(n.z,0.)+.40*max(n.y,0.)+.22*up)*(.62+.38*smoothstep(.1,.8,front));
    }
    vec3 E = CREAM*(.17+.05*n.z);
    if (q.z>2.795) {
      // Inside a vault: two line lights behind the ledges, softly saturating beside them.
      float line = 0.;
      for (int i=0;i<2;i++) {
        vec2 d = vec2(i==0 ? 1.86 : -1.86, 2.765)-q.yz;
        float l = max(length(d),.05);
        line += max(dot(n.yz,d/l)+.16*abs(n.x),0.)/l;
      }
      E += mix(CREAM,WARM,.42)*1.6*line/(1.+.55*line)+CREAM*.13;
    } else {
      float open = bays(q.x,.95);
      E += CREAM*(.15+.33*open)*(.54+.46*n.z)*(1.-.05*abs(q.y));
      E += vec3(.95,.8,.6)*.2*max(-n.z,0.);
    }
    for (int i=0;i<4;i++) {
      vec3 d = vec3(LN[i],0.,2.58)-q;
      float r2 = dot(d,d);
      E += WARM*1.85*max(dot(n,d)/sqrt(r2+.01),0.)/(r2+.18);
      E += WARM*.62*exp(-2.6*dot(d.xy,d.xy))*step(2.7,q.z)*max(-n.z,0.);
    }
    for (int i=0;i<6;i++) {
      vec3 d = vec3(WS[i],WT[i],clamp(q.z,1.25,2.35))-q;
      float r2 = dot(d,d);
      E += WARM*.13*max((dot(n,d)/sqrt(r2+.002)+.34)/1.34,0.)/(r2+.07);
    }
    for (int i=0;i<2;i++) {
      // The cases spill over the walk, strongest square in front of them.
      vec3 d = vec3(clamp(q.x,CA[i].x,CA[i].y),CD[i]-${f(WEST)},clamp(q.z,CA[i].z+.15,CA[i].w-.1))-q;
      float r2 = dot(d,d)+.01, r = sqrt(r2);
      E += vec3(1.,.87,.66)*CG[i]*max(dot(n,d)/r+.08,0.)*clamp(-d.y/r,0.,1.)/(r2+.55);
    }
    if (picture>0.) {
      // The trough over a relief: grazing light that finds every lifted edge.
      vec2 d = vec2(.085,max(${f(MURAL_H[1])}-q.z,.01));
      float l = length(d);
      E += picture*WARM*1.5*max(dot(vec2(-n.y*sign(q.y),n.z),d/l)+.1,0.)/(.3+1.05*l);
    }
    return E;
  }
  vec3 room(vec3 q, vec3 r, float rough){
    float rh = abs(r.z)<1e-4 ? 1e-4 : r.z, rt = abs(r.y)<1e-4 ? 1e-4 : r.y;
    float dh = ((rh>0. ? 2.9 : 0.)-q.z)/rh, dt = ((rt>0. ? 3.44 : -3.44)-q.y)/rt;
    float d = clamp(min(abs(dh),abs(dt)),0.,60.);
    vec3 p = q+r*d, c;
    float w = .02+rough*(.15+.32*d);
    if (abs(dh)<abs(dt)) {
      if (rh>0.) {
        float across = abs(p.y), vault = bays(p.x,w)*(1.-smoothstep(1.86-w,1.86+w,across));
        c = mix(vec3(.13,.088,.056),vec3(.34,.29,.225),1.-smoothstep(1.8-w,2.+w,across));
        c = mix(c,CREAM*(.46+.85*smoothstep(.75,1.9,across)),vault);
        float spread = .035+w*w*1.6;
        for (int i=0;i<4;i++) c += vec3(1.,.77,.48)*4.2*exp(-((p.x-LN[i])*(p.x-LN[i])+p.y*p.y)/spread)*(.045/(spread+.01));
      } else {
        c = mix(vec3(.17,.17,.15),vec3(.29,.265,.225),bays(p.x,.1+w));
      }
    } else {
      // East, brick; west, teal under plaster. Then the reliefs, and the cases as lit windows.
      bool east = p.y>0.;
      c = mix(east ? vec3(.255,.205,.135) : vec3(.035,.08,.08),east ? vec3(.33,.27,.18) : vec3(.36,.315,.245),smoothstep(1.02-w,1.02+w,p.z));
      float band = within(p.z,1.17,2.48,w);
      for (int i=0;i<${MURALS.length};i++) c = mix(c,vec3(.075,.135,.105),step(0.,p.y*MU[i].z)*within(p.x,MU[i].x,MU[i].y,w)*band);
      if (!east) for (int i=0;i<2;i++) c = mix(c,vec3(.92,.76,.54),within(p.x,CA[i].x,CA[i].y,w)*within(p.z,CA[i].z,CA[i].w,w));
      float spread = .004+w*w;
      for (int i=0;i<6;i++) {
        float off = step(0.,p.y*WT[i])*exp(-(p.x-WS[i])*(p.x-WS[i])/spread);
        c += vec3(1.,.76,.47)*1.7*off*sqrt(.004/spread)*smoothstep(1.2-w,1.25+w,p.z)*(1.-smoothstep(2.35-w,2.4+w,p.z));
      }
    }
    // A rough surface gathers the whole room, so no edge in it (floor to wall) may show.
    c = mix(c,vec3(.25,.222,.178),smoothstep(.25,.45,rough));
    // Past the mouths the halls beyond read as an even grey.
    return mix(vec3(.27,.255,.23),c,smoothstep(-3.,-.6,p.x)*(1.-smoothstep(29.4,32.,p.x)));
  }
  float schlick(float f0, float ndv){ return f0+(1.-f0)*pow(1.-clamp(ndv,0.,1.),5.); }
  vec3 haze(vec3 c, float dist){ return mix(c,vec3(.26,.256,.247),smoothstep(5.,48.,dist)*.33); }`;

const LOCAL_GLSL = /* glsl */ `
  const vec3 AX_S = vec3(${f(DX)},0.,${f(DZ)}), AX_T = vec3(${f(TX)},0.,${f(TZ)});
  vec3 toLocal(vec3 v){ return vec3(dot(v,AX_S),dot(v,AX_T),v.y); }
  const vec3 ORIGIN = vec3(${f(OX)},${f(FLOOR_Y)},${f(OZ)});`;

/** The lining: one material for every authored surface, branching on the part. */
function liningMaterial(sheet: THREE.Texture): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    name: "astra-ikb-vault",
    uniforms: { sheet: { value: sheet } },
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
    vertexShader: /* glsl */ `
      attribute float kind;
      attribute vec3 tint;
      attribute vec2 st;
      varying float part;
      varying vec3 col, q, n, eye;
      varying vec2 uvs;
      ${LOCAL_GLSL}
      void main(){
        vec3 world = (modelMatrix*vec4(position,1.)).xyz;
        part = kind; col = tint; uvs = st;
        q = toLocal(world-ORIGIN);
        n = toLocal(normalize(mat3(modelMatrix)*normal));
        eye = toLocal(cameraPosition-ORIGIN);
        gl_Position = projectionMatrix*viewMatrix*vec4(world,1.);
        // An indoor close-up: from the street, the overview or far down the halls it is not drawn.
        if (eye.z>3.7 || eye.z<-2. || length(eye.xy-vec2(14.4,0.))>70.) gl_Position = vec4(0.,0.,2.,1.);
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D sheet;
      varying float part;
      varying vec3 col, q, n, eye;
      varying vec2 uvs;
      ${astraNoiseGLSL}
      ${ROOM_GLSL}
      // Share of a pixel (footprint px metres) within w of an edge at distance e.
      float seam(float e, float w, float px){ return (1.-smoothstep(w-px*.5,w+px*.5+1e-5,e))*min(1.,2.*w/max(px,1e-5)+.15); }
      // 2:1 herringbone: xy across the brick from its corner (metres), zw its id.
      vec4 herring(vec2 p, float w){
        p = mat2(.70711,.70711,-.70711,.70711)*p/w;
        vec2 cell = floor(p), g = p-cell;
        float m = mod(cell.x-cell.y,4.);
        if (m<.5) return vec4(g.x,g.y,cell);
        if (m<1.5) return vec4(g.x+1.,g.y,cell-vec2(1.,0.));
        if (m<2.5) return vec4(g.y+1.,g.x,cell-vec2(0.,1.)+.5);
        return vec4(g.y,g.x,cell+.5);
      }
      void main(){
        vec3 N = normalize(n), V = eye-q;
        float dist = length(V);
        V /= max(dist,1e-4);
        float px = max(length(fwidth(q)),1e-5), side = q.y<0. ? -1. : 1.;
        // Sampled here, outside the branches, so the mip level is always defined.
        vec3 ink = texture2D(sheet,uvs).rgb;
        vec3 c;
        if (part>6.5 && part<7.5) {
          // Opal glass: brightest face on, warmer round the rim.
          float face = abs(dot(N,V));
          c = col*(.66+.5*face)*mix(vec3(1.,.84,.64),vec3(1.),face);
        } else if (part>11.5 && part<12.5) {
          // Washi lit from behind: long fibres, a little cloud, brighter towards the strip at the head.
          float fibre = noise(vec2(q.x*26.+3.*noise(q.xz*9.),q.z*210.))*.5+noise(vec2(q.x*190.,q.z*22.+3.*noise(q.xz*7.)))*.5;
          float head = clamp((q.z-.655)/1.6,0.,1.);
          c = vec3(.98,.80,.55)*(.66+.26*head)*(.93+.10*noise(q.xz*4.3)+.10*(mix(fibre,.5,smoothstep(.002,.012,px))-.5));
        } else if (part>4.5 && part<5.5) {
          // Satin metal: the room itself, along a fine brush.
          vec2 b = vec2(q.x*1.3+q.y,(q.z+q.y*.7)*340.);
          float brush = mix(noise(b),.5,smoothstep(.4,1.4,fwidth(b.y)));
          vec3 M = normalize(N+vec3(.02,.05,.05)*(brush-.5));
          float fr = schlick(0.,dot(N,V));
          vec3 sky = room(q,reflect(-V,M),.22);
          c = mix(col,vec3(1.,.94,.84),fr*.7)*(sky*1.06+illum(q,N,0.)*.3)*(.9+.2*brush);
          c *= 1.-.14*noise(q.xz*5.+q.yy*3.);
          if (uvs.x>0.) {
            // A bead under a couple of pixels would break into dots: let it settle into what it lies on.
            vec3 F = q.z>2.795 ? vec3(1.,0.,0.) : vec3(0.,-side,0.), on = illum(q,F,0.);
            vec3 under = uvs.y<.5 ? ${v3(BRONZE)}*(sky*1.06+on*.3)*.93 : (uvs.y<1.5 ? vec3(.62,.555,.45) : vec3(.065,.105,.085))*on;
            c = mix(under,c,smoothstep(2.2,7.,2.*uvs.x/(dist*.0015)));
          }
        } else {
          vec3 albedo;
          float rough = .1, f0 = .045, picture = 0., gloss = 1., lift = 0.;
          if (part<.5) {
            // Hand-cut glazed tile. Each lies a hair out of true, so the coves break up over the vault as one walks.
            const float W = .098;
            float fw = max(length(fwidth(uvs)),1e-5), near = 1.-smoothstep(.02,.075,fw);
            vec4 t = herring(uvs,W);
            float e = min(min(t.x,2.-t.x),min(t.y,1.-t.y))*W;
            float k = hash(t.zw*1.7+3.1), k2 = hash(t.zw*2.3+11.7);
            albedo = mix(vec3(.75,.69,.57),vec3(.60,.68,.58),smoothstep(.72,1.,k)*.85);
            albedo = mix(albedo,vec3(.74,.57,.35),smoothstep(.93,1.,k2)*.7);
            albedo *= 1.+(.17*(k2-.5)+.10*(noise(uvs*19.+k*40.)-.5))*near;
            // Glaze thins on the arris and pools inside it.
            albedo *= 1.+.09*near*((1.-smoothstep(.004,.012,e))-.5*smoothstep(.004,.03,e)*(1.-smoothstep(.03,.05,e)));
            float joint = seam(e,.0024,fw);
            albedo = mix(albedo,vec3(.33,.285,.225),joint*.82);
            vec3 tilt = vec3(hash(t.zw+5.3)-.5,hash(t.zw+8.9)-.5,0.);
            tilt.z = -tilt.y*N.y/min(N.z,-.2);
            vec2 wob = vec2(noise(uvs*31.),noise(uvs*31.+17.))-.5;
            N = normalize(N+near*(.105*tilt+.05*vec3(wob.x,wob.y,0.)));
            rough = mix(.3,.06,near); gloss = 1.-joint;
            // The strips themselves, glancing off the glaze.
            vec3 R = reflect(-V,N);
            float glint = 0.;
            for (int i=0;i<2;i++) {
              vec2 d = normalize(vec2(i==0 ? 1.86 : -1.86,2.765)-q.yz);
              glint += pow(max(dot(normalize(R.yz+1e-5),d),0.),mix(18.,90.,near));
            }
            albedo += CREAM*.10*glint*gloss*(.35+.65*near);
          } else if (part<1.5) {
            // Smoked oak battens running the length of the passage, a dark reveal between each.
            float x = q.y/.048, id = floor(x), w = fwidth(x), g = abs(fract(x)-.5);
            float far = smoothstep(.1,.36,w), grain = noise(vec2(q.x*1.7+id*9.,q.y*210.))*.55+noise(vec2(q.x*9.+id*31.,q.y*620.))*.25;
            grain = mix(grain,.4,smoothstep(.0008,.004,px));
            float butt = 1.-smoothstep(.002,.002+px,abs(fract(q.x/2.4+hash(vec2(id,3.)))-.5)*2.4);
            albedo = vec3(.265,.152,.082)*(.68+.62*grain)*(.84+.32*hash(vec2(id,floor(q.x/2.4+hash(vec2(id,3.))-.5))));
            albedo *= 1.-mix(smoothstep(.36-w,.36+w,g),.28,far)*.86;
            albedo *= 1.-.5*butt*(1.-far);
            N = normalize(N+vec3(0.,(fract(x)-.5)*.5*(1.-far),0.));
            rough = .5; f0 = .035;
          } else if (part<2.5) {
            // Reeded tile in a deep copper green, the glaze thin and light on the crowns, dark between.
            float far = smoothstep(.016,.05,px), across = uvs.y*2.-1.;
            N = normalize(mix(N,vec3(0.,-side,0.),far));
            float k = hash(vec2(uvs.x,side*7.)), run = noise(vec2(uvs.x*3.7,q.z*4.))*.6+noise(vec2(q.x*60.,q.z*13.))*.4;
            albedo = mix(vec3(.030,.135,.128),vec3(.085,.255,.225),(1.-abs(across))*.5+.32*run);
            albedo *= .78+.42*k;
            // The glaze ran down and stopped short of the foot.
            albedo = mix(albedo,vec3(.27,.22,.14),(1.-smoothstep(.115,.15+.05*k,q.z))*.8);
            float cut = seam(abs(q.z-.545),.0016,px);
            albedo *= (1.-.6*cut)*mix(1.-.72*pow(abs(across),7.),.86,far);
            N = normalize(N+.035*(1.-far)*vec3(noise(vec2(q.x*70.,q.z*16.))-.5,0.,noise(vec2(q.x*70.,q.z*16.)+9.)-.5));
            rough = mix(.07,.32,far); f0 = .055;
          } else if (part<3.5) {
            // Polished lime plaster, trowelled in broad crossing strokes.
            vec2 p = abs(N.z)>.7 ? q.xy : abs(N.x)>.7 ? q.yz : q.xz;
            float broad = noise(p*1.3+4.)*.6+noise(p*vec2(3.4,6.1))*.4;
            float fine = mix(noise(p*vec2(38.,90.)),.5,smoothstep(.004,.02,px));
            albedo = col*vec3(.655,.585,.475)*(.86+.2*broad+.09*fine);
            // The picture light over the passage's name washes the plaster under it.
            picture = .8*step(q.y,0.)*step(.7,abs(N.y))*within(q.x,${f(NAME[0])},${f(NAME[1])},.09)*step(q.z,${f(MURAL_H[1])});
            N = normalize(N+.03*vec3(noise(p*7.)-.5,0.,noise(p*7.+13.)-.5));
            rough = .42; f0 = .035; gloss = 1.-picture;
          } else if (part<4.5) {
            // The relief's ground: 9 cm glazed squares, a night sky blue-green lifting towards the light.
            vec2 g = q.xz/.0935, id = floor(g), e2 = (.5-abs(fract(g)-.5))*.0935;
            float e = min(e2.x,e2.y), near = 1.-smoothstep(.012,.045,px), k = hash(id+side*5.);
            float pool = noise(q.xz*3.1)*.55+noise(q.xz*23.+k*30.)*.45;
            float rise = smoothstep(${f(MURAL_H[0])},${f(MURAL_H[1])},q.z);
            albedo = mix(vec3(.022,.080,.100),vec3(.055,.205,.205),.55*pool+.4*rise)*(.8+.42*k*near+.21*(1.-near));
            albedo = mix(albedo,vec3(.02,.035,.035),seam(e,.0013,px)*.8);
            // A few gold flecks in the glaze.
            vec2 fc = q.xz*46.; float fleck = step(.972,hash(floor(fc)+3.))*(1.-smoothstep(.12,.34,length(fract(fc)-.5)));
            albedo = mix(albedo,vec3(.72,.46,.14),fleck*(1.-smoothstep(.006,.016,px)));
            N = normalize(N+near*vec3(.055*(k-.5)+.05*(noise(q.xz*37.)-.5),0.,.055*(hash(id+9.)-.5)+.05*(noise(q.xz*37.+5.)-.5)));
            picture = 1.; rough = .08; f0 = .05;
            // Occlusion under the frame, and the leaves' own shadows (tint).
            gloss = col.r;
            albedo *= col*(.55+.45*smoothstep(0.,.09,min(q.z-${f(MURAL_H[0])},${f(MURAL_H[1] + 0.03)}-q.z)));
          } else if (part<6.5) {
            // Ginkgo: fanned veins under a thick glaze, pale at the rim, green lingering at the joint.
            float r = uvs.y, u = uvs.x, w = fwidth(u*42.);
            float vein = mix(sin(u*42.+.8*sin(r*5.)),0.,smoothstep(.8,2.4,w));
            albedo = col*(.74+.42*r+.10*vein*smoothstep(.1,.4,r));
            albedo = mix(albedo,col*vec3(.55,.78,.6),(1.-smoothstep(.05,.42,r))*.6);
            albedo = mix(albedo,min(col*1.35+.07,vec3(.95)),smoothstep(.86,1.,r)*.65);
            albedo *= .9+.2*noise(q.xz*55.);
            N = normalize(N+vec3(.12*cos(u*42.)*smoothstep(.1,.5,r)*(1.-smoothstep(.8,2.4,w)),0.,.05*(noise(q.xz*80.)-.5)));
            picture = 1.; rough = .1; f0 = .06;
          } else if (part>8.5 && part<9.5) {
            // Pale thin brick in running bond, raked grey joints: 227 x 60 mm faces, no two fired quite alike.
            vec2 M = vec2(.237,.070), b = vec2(q.x,q.z-.1)/M;
            float row = floor(b.y);
            b.x += .5*mod(row,2.)+.035*(hash(vec2(row,2.))-.5);
            vec2 id = vec2(floor(b.x),row), g = fract(b), w = max(vec2(fwidth(q.x),fwidth(q.z)),vec2(1e-5))/M;
            float near = 1.-smoothstep(.10,.55,w.y);
            vec2 jw = joints(b,w,vec2(.0048)/M);
            float joint = max(jw.x,jw.y), k = hash(id+4.7), k2 = hash(id+21.3);
            albedo = mix(vec3(.545,.425,.265),vec3(.690,.575,.400),k);
            albedo = mix(albedo,vec3(.500,.445,.315),smoothstep(.72,1.,k2)*.7);
            albedo = mix(albedo,vec3(.490,.310,.165),smoothstep(.90,1.,hash(id+37.))*.55);
            albedo = mix(vec3(.595,.485,.325),albedo,.35+.65*near);
            // Wire-cut drag along the face, iron spots in the clay, and a cloud of handling over the whole wall.
            float drag = mix(noise(vec2(q.x*24.+k*50.,q.z*260.)),.5,smoothstep(.002,.009,px));
            float spot = smoothstep(.79,.9,noise(q.xz*310.+k2*70.))*(1.-smoothstep(.0008,.003,px));
            albedo *= (.90+.20*drag)*(1.-.42*spot)*(.95+.10*noise(q.xz*vec2(.7,1.3)));
            // Rounded arrises: the head of each brick catches the coves, the foot falls away, the joint lies in shadow.
            vec2 m = (g-.5)*M, reach = .5*M-abs(m)-.0048;
            vec2 lip = sign(m)*(1.-smoothstep(vec2(0.),vec2(.0055),reach))*near;
            float shut = clamp(joint,0.,1.);
            albedo = mix(albedo,vec3(.345,.325,.285)*(1.-.35*near*step(m.y,0.)*jw.y),shut);
            N = normalize(N+near*(1.-shut)*vec3(.55*lip.x+.05*(k-.5),0.,.62*lip.y+.06*(k2-.5)+.10*(drag-.5)));
            rough = .5; f0 = .035; gloss = 1.-.8*shut;
          } else if (part>9.5 && part<10.5) {
            // Printed paper. Posters stand behind acrylic with a breath of light in it; papers in the cases are lit there.
            albedo = ink*(.96+.08*mix(noise(q.xz*420.),.5,smoothstep(.0008,.003,px)));
            float poster = step(0.,q.y);
            lift = .17*poster;
            rough = mix(.4,.07,poster); f0 = .04;
          } else if (part>10.5 && part<11.5) {
            // Glaze, lacquer and fruit.
            albedo = col;
            if (uvs.y>0.) {
              // Apple skin: streaks drawn from stem to flower, gold in the hollow, pale lenticels.
              float w = fwidth(uvs.x*70.), streak = mix(noise(vec2(uvs.x*70.,uvs.y*5.)),.5,smoothstep(.4,1.4,w));
              albedo = mix(col*(.72+.56*streak),vec3(.66,.44,.10),(1.-smoothstep(.06,.30,uvs.y+.10*streak))*.65+.14*smoothstep(.8,1.,uvs.y));
              float dot_ = smoothstep(.86,.94,noise(vec2(uvs.x*150.,uvs.y*62.)))*(1.-smoothstep(.3,1.,fwidth(uvs.y*62.)));
              albedo = mix(albedo,vec3(.72,.55,.32),dot_*.45);
              picture = .7*step(q.x,${f(NAME[1])});
            } else albedo *= .92+.16*noise(q.xz*31.+q.yy*17.);
            rough = .1; f0 = .05;
          } else if (part>12.5) {
            // Slotted air trim: ivory fins 9 mm wide, 15 mm apart, dark between.
            vec2 s = vec2(q.x/.015,.5), w = vec2(max(fwidth(s.x),1e-4),1.);
            float gap = joints(s,w,vec2(.20)).x;
            albedo = mix(vec3(.60,.545,.44),vec3(.035,.028,.022),gap);
            N = normalize(N+vec3((fract(s.x)-.5)*.5*(1.-smoothstep(.2,.7,w.x)),0.,0.));
            rough = .45; gloss = 1.-gap;
          } else {
            // Serpentine: near-black green, with pale veins drawn out along the bed.
            vec2 p = vec2(q.x*1.2+q.y*2.1,q.z)+.35*vec2(noise(q.xz*2.3+q.y),noise(q.xz*2.1+q.y+7.));
            float v1 = 1.-smoothstep(0.,.035+px*2.,abs(noise(p*3.1)-.5)), v2 = 1.-smoothstep(0.,.02+px*2.,abs(noise(p*8.3+5.)-.5));
            albedo = mix(vec3(.030,.055,.045),vec3(.075,.12,.095),noise(p*5.)*.7+noise(p*17.)*.3);
            albedo = mix(albedo,vec3(.42,.45,.37),v1*.42*noise(p*1.7+3.)+v2*.16);
            rough = .12; f0 = .05;
          }
          float ndv = abs(dot(N,V));
          vec3 E = illum(q,N,picture);
          // Corners: floor to wall, wall to ceiling.
          if (part>1.5 && q.z<2.7) E *= .72+.28*smoothstep(0.,.42,q.z);
          float fr = schlick(f0,ndv)*(1.-rough*.75)*mix(1.,gloss,.8);
          c = albedo*(E+lift)*(1.-fr)+room(q,reflect(-V,N),rough)*fr;
          if (picture>0.) {
            // The picture light's own highlight on glaze.
            vec3 L = normalize(vec3(0.,-side*.085,max(${f(MURAL_H[1])}-q.z,.02))), H = normalize(L+V);
            c += WARM*.55*pow(max(dot(N,H),0.),70.)*gloss/(.35+2.*max(${f(MURAL_H[1])}-q.z,0.));
          }
        }
        gl_FragColor = vec4(haze(c,dist),1.);
        #include <colorspace_fragment>
      }`,
  });
}

/** The cases' glass: only what it mirrors, laid over the goods by its own Fresnel. Same early queue as the floor. */
function glassMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    name: "astra-ikb-vault-glass",
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    vertexShader: /* glsl */ `
      varying vec3 q, eye;
      ${LOCAL_GLSL}
      void main(){
        vec3 world = (modelMatrix*vec4(position,1.)).xyz;
        q = toLocal(world-ORIGIN);
        eye = toLocal(cameraPosition-ORIGIN);
        gl_Position = projectionMatrix*viewMatrix*vec4(world,1.);
        if (eye.z>3.7 || eye.z<-2. || length(eye.xy-vec2(14.4,0.))>70.) gl_Position = vec4(0.,0.,2.,1.);
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 q, eye;
      ${astraNoiseGLSL}
      ${ROOM_GLSL}
      void main(){
        vec3 V = eye-q;
        float dist = length(V);
        V /= max(dist,1e-4);
        // Float glass is never quite flat: a slow swell bends the mirrored vaults as one passes.
        vec3 N = normalize(vec3(.010*(noise(q.xz*1.7)-.5),1.,.010*(noise(q.xz*1.7+9.)-.5)));
        float fr = schlick(.045,abs(dot(N,V)));
        vec3 c = min(room(q,reflect(-V,N),.03),vec3(1.4));
        float a = min(fr,.8);
        for (int i=0;i<2;i++) if (q.x>CA[i].x-.01 && q.x<CA[i].y+.01) {
          // Gilding on the glass: a double line inside each pane, and a ginkgo leaf at its foot. A polished edge catches light.
          float panes = i==0 ? 3. : 1., wide = (CA[i].y-CA[i].x)/panes, x = (fract((q.x-CA[i].x)/wide)-.5)*wide;
          vec2 b = vec2(.5*wide-abs(x),min(q.z-CA[i].z,CA[i].w-q.z));
          float e = min(b.x,b.y), px = max(length(fwidth(q)),1e-5);
          float gilt = max((1.-smoothstep(.0014,.0014+px,abs(e-.058)))*min(1.,.0028/px),(1.-smoothstep(.0006,.0006+px,abs(e-.067)))*min(1.,.0012/px));
          vec2 g = vec2(x,q.z-CA[i].z-.125)/.052;
          float r = length(g), w = atan(g.x,g.y), rim = 1.-.34*exp(-w*w*150.)+.03*sin(w*14.)-.08*w*w, d = max(r-rim,(abs(w)-1.14)*r)*.052;
          vec2 stem = (g-vec2(.12*g.y*g.y,clamp(g.y,-.8,0.)))*.052;
          float leaf = max(1.-smoothstep(0.,px,abs(d+.002)-.0011),max((1.-smoothstep(0.,px,d))*step(.55,abs(sin(w*9.)))*.55,1.-smoothstep(.0012,.0012+px,length(stem))));
          gilt = max(gilt,leaf*min(1.,.02/px));
          float ground = (1.-smoothstep(.018,.03,e))*.10;
          c = mix(c,vec3(.86,.61,.30)*(room(q,reflect(-V,N),.2)*.8+.35),gilt); a = max(max(a,ground),gilt*.92);
        }
        gl_FragColor = vec4(haze(c,dist),a);
        #include <colorspace_fragment>
      }`,
  });
}

/**
 * The floor: 30 cm ivory tile on the diagonal, sage tile chequered in under the ribs, green terrazzo along the walls,
 * brass between, and ginkgo leaves inlaid as if they had drifted down from the walls. Drawn on the station's own floor
 * plane, after the opaque scene and before every transparent one, without depth: fences, paw prints and shadows stay
 * above it.
 */
function floorMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    name: "astra-ikb-vault-floor",
    userData: { routeFloorOverlay: true },
    depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
    side: THREE.DoubleSide,
    // CustomBlending in the opaque queue (transparent stays false): the mouths fade without joining the transparent sort.
    blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    vertexShader: /* glsl */ `
      varying vec3 q, eye;
      varying vec2 plan;
      ${LOCAL_GLSL}
      void main(){
        vec3 world = (modelMatrix*vec4(position,1.)).xyz;
        plan = world.xz;
        q = toLocal(world-ORIGIN);
        eye = toLocal(cameraPosition-ORIGIN);
        gl_Position = projectionMatrix*viewMatrix*vec4(world,1.);
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 q, eye;
      varying vec2 plan;
      ${astraNoiseGLSL}
      ${FIELD_GLSL}
      ${ROOM_GLSL}
      // Marble chips: the nearest of a jittered cell's neighbours. x inside a chip, y its kind.
      vec2 chips(vec2 p, float size, float px){
        vec2 g = p/size, id = floor(g), at = g-id;
        float best = 9., kind = 0.;
        for (int j=-1;j<=1;j++) for (int i=-1;i<=1;i++) {
          vec2 o = vec2(float(i),float(j)), k = id+o;
          vec2 d = o+.5+.72*(vec2(hash(k),hash(k+19.7))-.5)-at;
          float a = 6.283*hash(k+4.4);
          d = mat2(cos(a),-sin(a),sin(a),cos(a))*d;
          // An angular, unequal stone.
          float r = max(abs(d.x)*1.25,abs(d.y)*.9+abs(d.x)*.5)/(.24+.24*hash(k+31.));
          if (r<best) { best = r; kind = hash(k+57.); }
        }
        return vec2(1.-smoothstep(1.-2.*px/size,1.+2.*px/size,best),kind);
      }
      // A ginkgo leaf from its stem joint: x the distance to its edge (negative inside), y the angle in the fan.
      vec2 ginkgo(vec2 p){
        float r = length(p), a = atan(p.x,p.y);
        float rim = 1.-.34*exp(-a*a*150.)+.03*sin(a*14.)-.08*a*a;
        float d = max(r-rim,(abs(a)-1.14)*r);
        vec2 stem = p-vec2(.12*p.y*p.y,clamp(p.y,-.8,0.));
        return vec2(min(d,length(stem)-.03),a);
      }
      void main(){
        float fade = vaultField(plan);
        if (fade<=0.) discard;
        vec3 V = eye-q;
        float dist = length(V);
        V /= max(dist,1e-4);
        float px = max(length(fwidth(q.xy)),1e-5);
        float across = abs(q.y), open = bays(q.x,.0005), field = 1.-step(2.86,across);
        // Distance to the brass between the fields: across the walk at each vault's ends, along it beside both walls.
        vec2 edge = vec2(9.,abs(across-2.86));
        for (int i=0;i<5;i++) edge.x = min(edge.x,min(abs(q.x-B0[i]),abs(q.x-B1[i])));
        if (across>2.8635) edge.x = 9.;

        // The tiles, laid diagonally. Each has its own firing and lies a hair off level.
        const float TILE = .303;
        vec2 dg = mat2(.70711,-.70711,.70711,.70711)*q.xy/TILE, tw = max(fwidth(dg),vec2(1e-4)), id = floor(dg);
        float tn = 1.-smoothstep(.12,.7,max(tw.x,tw.y));
        vec2 jt = joints(dg,tw,vec2(.0019/TILE));
        float joint = clamp(jt.x+jt.y,0.,1.)*field, cloud = noise(q.xy*.9)*.6+noise(q.xy*3.3)*.4;
        vec3 stone;
        if (field>.5) {
          float k = hash(id+2.3), k2 = hash(id+17.9), chequer = mix(.5,mod(id.x+id.y,2.),tn);
          vec3 ivory = mix(vec3(.560,.505,.405),vec3(.640,.590,.490),k);
          ivory = mix(ivory,vec3(.525,.500,.415),smoothstep(.75,1.,k2)*.6);
          vec3 sage = mix(vec3(.190,.240,.200),vec3(.250,.295,.240),k);
          stone = mix(ivory,mix(ivory*.86,sage,chequer),1.-open);
          // Stoneware up close: a soft mottle, fine speckle, and the wear of the walk down the middle.
          float mottle = noise(q.xy*13.+k*40.)*.6+noise(q.xy*41.+k2*40.)*.4, sn = 1.-smoothstep(.0012,.005,px);
          stone *= .94+.12*mix(.5,mottle,tn);
          stone *= 1.-.30*sn*smoothstep(.74,.86,noise(q.xy*330.));
          stone *= 1.-.045*exp(-q.y*q.y*.7);
          stone = mix(stone,vec3(.235,.215,.175),joint*.85);
        } else {
          // Two sizes of chip in the terrazzo; each melts into its mean before it can shimmer.
          float n1 = 1.-smoothstep(.006,.020,px), n2 = 1.-smoothstep(.002,.007,px);
          const vec3 bed = vec3(.150,.185,.160), a = vec3(.31,.35,.29), b = vec3(.055,.085,.075), g3 = vec3(.44,.36,.22);
          vec3 mean = mix(bed,a*.5+b*.3+g3*.2,.42);
          stone = mean;
          if (n1>0.) {
            vec2 k = chips(q.xy,.034,px);
            vec3 s1 = k.y<.5 ? a : k.y<.8 ? b : g3;
            vec3 fine = mix(bed,mean,.55);
            if (n2>0.) { vec2 l = chips(q.xy+3.7,.0115,px); fine = mix(fine,mix(bed,l.y<.55 ? a : l.y<.85 ? b : g3,l.x*.8),n2); }
            stone = mix(mean,mix(fine,s1*(.88+.24*hash(vec2(k.y*91.,7.))),k.x),n1);
          }
        }
        stone *= .93+.14*cloud;

        // Leaves: sparse and green at the south mouth, thick and gold to the north, more of them near the walls.
        float metal = 0.;
        // One to a tile, so no joint ever cuts a leaf; none where the brass line would.
        vec2 mid = mat2(.70711,.70711,-.70711,.70711)*(id+.5)*TILE;
        float odds = mix(.07,.22,smoothstep(0.,26.,mid.x))*(.5+.8*smoothstep(.4,2.8,abs(mid.y)))*step(.2,abs(abs(mid.y)-2.86));
        if (hash(id+71.)<odds) {
          float size = mix(.080,.112,hash(id+13.)), turn = 6.283*hash(id+29.);
          vec2 lp = q.xy-mid;
          lp = mat2(cos(turn),-sin(turn),sin(turn),cos(turn))*lp/size+vec2(0.,.12);
          vec2 gk = ginkgo(lp);
          float w = px/size, in_ = 1.-smoothstep(-w*.6,w*.6,gk.x);
          float season = clamp(mid.x/28.+.45*(hash(id+83.)-.5),0.,1.);
          vec3 tone = mix(mix(vec3(.17,.27,.12),vec3(.60,.40,.10),smoothstep(0.,.55,season)),vec3(.52,.21,.06),smoothstep(.6,1.,season));
          float vein = mix(.5+.5*sin(gk.y*38.),.5,smoothstep(.05,.2,w));
          vec3 blade = tone*(.8+.34*vein)*(.86+.28*cloud);
          float line = (1.-smoothstep(.030-w*.5,.030+w*.5,abs(gk.x+.028)))*min(1.,.075/max(w,.01));
          stone = mix(stone,blade,in_);
          metal = line;
        }
        // Brass strips, 9 mm, kept at their own share of a far pixel.
        vec2 fw = max(fwidth(q.xy),vec2(1e-5)), strip = (1.-smoothstep(.0045-fw*.5,.0045+fw*.5,edge))*min(vec2(1.),.012/fw+.06);
        metal = max(metal,max(strip.x,strip.y));

        // Polish: a shallow wave in the grind keeps the mirrored vaults alive, never a perfect mirror.
        float near = 1.-smoothstep(.003,.012,px);
        vec2 wave = vec2(noise(q.xy*2.1),noise(q.xy*2.1+31.))-.5, fine = vec2(noise(q.xy*47.),noise(q.xy*47.+11.))-.5;
        // Every tile tips the mirror its own way, so a reflection steps from tile to tile and softens with distance.
        vec2 tip = (vec2(hash(id+5.1),hash(id+8.6))-.5)*field*tn;
        vec3 N = normalize(vec3(wave*.011+fine*.008*near+tip*.013,1.));
        vec3 R = reflect(-V,N);
        R.z = max(R.z,.02);
        float ndv = clamp(V.z,0.,1.), foot = 3.46-across;
        float shade = 1.-.4*exp(-max(foot,0.)*7.)-.14*exp(-max(foot,0.)*1.6);
        vec3 E = illum(vec3(q.xy,0.),vec3(0.,0.,1.),0.)*shade;
        vec3 sky = room(vec3(q.xy,0.),R,mix(.09,.16,field));
        float fr = (.045+.62*pow(1.-ndv,4.))*(1.-.25*smoothstep(12.,34.,dist))*mix(1.,.86,field)*(1.-.75*joint*tn);
        vec3 c = stone*E*(1.-fr*.8)+min(sky,vec3(2.2))*fr*(.6+.4*shade);
        vec3 brass = vec3(.86,.61,.30)*(sky*.75+E*.42);
        c = mix(c,brass,metal*.9);
        gl_FragColor = vec4(haze(c,dist),fade);
        #include <colorspace_fragment>
      }`,
  });
}

function mesh(geometry: THREE.BufferGeometry, material: THREE.Material, name: string): THREE.Mesh {
  geometry.computeBoundingSphere();
  const out = new THREE.Mesh(geometry, material);
  out.name = name;
  // Look only: never a walk, camera or skin target.
  out.userData.astraSkin = false;
  out.raycast = () => {};
  return out;
}

/** The lining's geometry in renderer world coordinates. */
export function vaultGeometry(): { geometry: THREE.BufferGeometry; leaves: number } {
  const m = new Mould();
  ceiling(m);
  walls(m);
  posters(m);
  nameplate(m);
  shopfront(m);
  plates(m);
  const leaves = reliefs(m);
  const count = m.kind.length, pos = new Float32Array(count * 3), nrm = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const [s, t, h] = [m.pos[i * 3]!, m.pos[i * 3 + 1]!, m.pos[i * 3 + 2]!];
    pos.set(vaultPoint(s, t, h), i * 3);
    const [a, b, c] = [m.nrm[i * 3]!, m.nrm[i * 3 + 1]!, m.nrm[i * 3 + 2]!];
    nrm.set([a * DX + b * TX, c, a * DZ + b * TZ], i * 3);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  geometry.setAttribute("normal", new THREE.BufferAttribute(nrm, 3));
  geometry.setAttribute("st", new THREE.Float32BufferAttribute(m.st, 2));
  geometry.setAttribute("tint", new THREE.Float32BufferAttribute(m.tint, 3));
  geometry.setAttribute("kind", new THREE.Float32BufferAttribute(m.kind, 1));
  geometry.setIndex(m.index);
  return { geometry, leaves };
}

/**
 * Leave the station's 1.2 m tubes out of the lined passage; the lining brings its own light. The portal cut has by now
 * unindexed that mesh and clipped some of its boxes, so this goes triangle by triangle: one wholly inside the passage's
 * ceiling space collapses to a point. Counts and groups stay, every other lamp is untouched, and the original index
 * (or none) comes back on restore. The limits fall in the gaps between lamps, so none is cut in two.
 */
function hideTubes(root: THREE.Object3D): (() => void) | null {
  const undo: Array<() => void> = [], p = new THREE.Vector3();
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh) || o.userData.gteki_role !== "light_fixtures") return;
    const geometry = o.geometry as THREE.BufferGeometry, index = geometry.index, pos = geometry.getAttribute("position") as THREE.BufferAttribute;
    o.updateWorldMatrix(true, false);
    const inside = (i: number) => {
      p.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld);
      const x = p.x - OX, z = p.z - OZ, s = x * DX + z * DZ, t = x * TX + z * TZ, h = p.y - FLOOR_Y;
      return s > -1.1 && s < 29.9 && Math.abs(t) < 4.2 && h > 2.3 && h < 3.6;
    };
    const next = Array.from({ length: index ? index.count : pos.count }, (_, k) => index ? index.getX(k) : k);
    let hidden = 0;
    for (let k = 0; k + 2 < next.length; k += 3) {
      if (!inside(next[k]!) || !inside(next[k + 1]!) || !inside(next[k + 2]!)) continue;
      next[k + 1] = next[k + 2] = next[k]!;
      hidden++;
    }
    if (!hidden) return;
    geometry.setIndex(next);
    const mine = geometry.index;
    undo.push(() => { if (geometry.index === mine) geometry.setIndex(index); });
  });
  return undo.length ? () => { for (const f of undo) f(); } : null;
}

/** Line the passage once per station load (high tier). Returns a disposer, or null when it is already lined. */
export function dressIkebukuroVault(root: THREE.Object3D): (() => void) | null {
  if (root.userData.astraIkbVault || !root.userData.astraIkebukuro) return null;
  const { geometry, leaves } = vaultGeometry();
  const sheet = vaultSheet();
  const lining = mesh(geometry, liningMaterial(sheet), "astra-ikb-vault");
  const ground = new THREE.BufferGeometry();
  const corner = (s: number, t: number) => vaultPoint(s, t, 0.001);
  ground.setAttribute("position", new THREE.Float32BufferAttribute([...corner(-1.5, -WEST), ...corner(30.3, -WEST), ...corner(30.3, EAST), ...corner(-1.5, EAST)], 3));
  ground.setIndex([0, 1, 2, 0, 2, 3]);
  const floor = mesh(ground, floorMaterial(), "astra-ikb-vault-floor");
  // After the station's opaque scene; with a route shown, the explorer's floor-overlay layer also puts it before the
  // paw prints, the ribbon and the characters.
  floor.renderOrder = 0.5;
  const panes = new THREE.BufferGeometry();
  panes.setAttribute("position", new THREE.Float32BufferAttribute(CASES.flatMap(([a, b, h0, h1, depth]) => {
    const t = wallT(-1, depth + 0.002);
    return [[a, h0], [b, h0], [b, h1], [a, h0], [b, h1], [a, h1]].flatMap(([s, h]) => vaultPoint(s!, t, h!));
  }), 3));
  const glass = mesh(panes, glassMaterial(), "astra-ikb-vault-glass");
  glass.renderOrder = 0.4;
  const rooms = mesh(shopGeometry(new Mould()), shopMaterial(sheet, LOCAL_GLSL, astraNoiseGLSL), "astra-ikb-vault-shop");
  // The explorer reads this list afresh every frame (postfx.ts), so it holds however late the lining is laid.
  const twins = (root.userData.gteki_gtao_depth_twins ??= []) as Array<{ mesh: THREE.Mesh; twin: THREE.Material; original: THREE.Material | THREE.Material[] }>;
  const twin = { mesh: rooms, twin: shopDepthTwin(), original: rooms.material };
  twins.push(twin);
  const meshes = [lining, floor, glass, rooms];
  for (const o of meshes) root.attach(o);
  const showTubes = hideTubes(root);
  const undoGallery = dressWestGallery(root);
  root.userData.astraIkbVault = { tris: geometry.index!.count / 3 + 2 + CASES.length * 2, shopTris: rooms.geometry.index!.count / 3, leaves, draws: meshes.length };
  return () => {
    undoGallery();
    showTubes?.();
    for (const o of meshes) {
      o.removeFromParent();
      o.geometry.dispose();
      (o.material as THREE.Material).dispose();
    }
    twins.splice(twins.indexOf(twin), 1);
    twin.twin.dispose();
    sheet.dispose();
    delete root.userData.astraIkbVault;
  };
}
