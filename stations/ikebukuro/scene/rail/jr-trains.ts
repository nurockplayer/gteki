// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import type { SceneContext } from "@gteki/scene-api";
import type { Group } from "three";

/**
 * Standing commuter trains on the JR islands (2026-12-23 JST). Illustrative and visual only: three-car sets sized to the
 * representative 68 m platforms, with blank destination displays. No route, collider, timetable or boarding action.
 *
 * One train per bare island. Track 2 stays empty because the walk from the Metropolitan stair crosses it at platform
 * height, and track 6 belongs to the Yamanote kit. No two trains here share a gap between islands.
 */
const PAINT = { steel: 0xc3cacb, green: 0x0c8a55, orange: 0xee7a22, shonan: 0x1c7a45, lime: 0x8fc93a, black: 0x11181c };
type Strip = readonly [w0: number, w1: number, hex: number];
interface Livery {
  waist: readonly Strip[]; header: readonly Strip[]; door: number; seat: number;
  /** Cab colours from the skirt up: apron, trim line, belt, belt centre and windscreen pillars. */
  cab: { apron: number; trim: number; belt: number; panel: number; pillar: number };
}
const LIVERY: Record<string, Livery> = {
  JA: {
    waist: [[0.66, 0.82, PAINT.green]], header: [[1.95, 2.03, PAINT.green]], door: PAINT.steel, seat: 0x4c8a68,
    cab: { apron: 0xd6dbdb, trim: 0xd6dbdb, belt: PAINT.green, panel: PAINT.green, pillar: PAINT.black },
  },
  JS: {
    waist: [[0.64, 0.74, PAINT.shonan], [0.74, 0.84, PAINT.orange]],
    header: [[1.94, 1.985, PAINT.shonan], [1.985, 2.03, PAINT.orange]], door: PAINT.steel, seat: 0x51699c,
    cab: { apron: 0xd9dcd9, trim: PAINT.shonan, belt: PAINT.orange, panel: PAINT.orange, pillar: PAINT.black },
  },
  JY: {
    waist: [], header: [], door: PAINT.lime, seat: 0x6f9f4c,
    cab: { apron: PAINT.lime, trim: PAINT.lime, belt: PAINT.lime, panel: PAINT.black, pillar: PAINT.lime },
  },
};
/** Platform faces with a train, and the end its head lamps face: the lane's Shinjuku faces run south, the others north. */
const STABLED = new Map<number | string | null, -1 | 1>([[1, -1], [3, 1], [8, 1]]);

/** Metres. Body half-width leaves about 0.07 m to the coping lip. Heights are relative to the platform deck. */
export const JR_TRAIN = { cars: 3, pitch: 20, half: 1.35, end: 9.75, doors: [-7.26, -2.42, 2.42, 7.26], doorHalf: 0.65, reach: 30.25 };
const { half: U, end: END, doorHalf: DOOR } = JR_TRAIN;
const LINING = 1.27, LEAF = 1.3, HEAD = 1.88, SKIRT = -0.14;
const SIDES = [-1, 1] as const;

export interface JrFace { number: number | string | null; service: string; trackX: number; south: number; north: number; arrivalY: number }
export interface JrTrain { number: number | string | null; service: string; x: number; y: number; heading: -1 | 1 }

/** Picks the faces that hold a train and lines a middle-car door up with each face's arrival point. */
export function planJrTrains(faces: readonly JrFace[]): JrTrain[] {
  return faces.flatMap(({ number, service, trackX, south, north, arrivalY }) => {
    const heading = STABLED.get(number);
    if (!heading || !LIVERY[service]) return [];
    const y = arrivalY + (arrivalY > (south + north) / 2 ? -1 : 1) * JR_TRAIN.doors[2]!;
    return [{ number, service, x: trackX, y, heading }];
  });
}

type P = readonly [u: number, v: number, w: number];

/** Builds every train into one vertex-coloured draw. Glazing is indexed last, so it blends over the finished cars. */
export function buildJrTrains(ctx: SceneContext, trains: readonly JrTrain[], deck: number): { group: Group; dispose(): void } {
  const { THREE } = ctx;
  const detailed = ctx.quality !== "low";
  const position: number[] = [], color: number[] = [], solid: number[] = [], glazing: number[] = [];
  const tint = new THREE.Color();
  let ox = 0, oy = 0;

  /** Points run counter-clockwise from the front, bottom pair first. Gains bake the light at the bottom and top. */
  const quad = (a: P, b: P, c: P, d: P, hex: number, low = 1, high = low, alpha = 1) => {
    const base = position.length / 3;
    tint.setHex(hex);
    [a, b, c, d].forEach(([u, v, w], k) => {
      const gain = k < 2 ? low : high;
      position.push(...ctx.enuToRenderer({ x: ox + u, y: oy + v, z: deck + w }));
      color.push(...[tint.r * gain, tint.g * gain, tint.b * gain, alpha].map(value => Math.round(Math.min(1, value) * 65535)));
    });
    (alpha < 1 ? glazing : solid).push(base, base + 1, base + 2, base, base + 2, base + 3);
  };
  /** Upright panel along the train, facing `f` across it. */
  const side = (f: number, u: number, v0: number, v1: number, w0: number, w1: number, hex: number, low = 1, high = low, alpha = 1) => {
    const [a, b] = f > 0 ? [v0, v1] : [v1, v0];
    quad([u, a, w0], [u, b, w0], [u, b, w1], [u, a, w1], hex, low, high, alpha);
  };
  /** Upright panel across the train, facing `f` along it. */
  const across = (f: number, v: number, u0: number, u1: number, w0: number, w1: number, hex: number, low = 1, high = low) => {
    const [a, b] = f < 0 ? [u0, u1] : [u1, u0];
    quad([a, v, w0], [b, v, w0], [b, v, w1], [a, v, w1], hex, low, high);
  };
  const level = (f: number, w: number, u0: number, u1: number, v0: number, v1: number, hex: number, gain = 1) => {
    const [a, b] = f > 0 ? [u0, u1] : [u1, u0];
    quad([a, v0, w], [b, v0, w], [b, v1, w], [a, v1, w], hex, gain);
  };
  const box = (u0: number, u1: number, v0: number, v1: number, w0: number, w1: number, hex: number) => {
    side(-1, u0, v0, v1, w0, w1, hex, 0.86, 0.96);
    side(1, u1, v0, v1, w0, w1, hex, 0.86, 0.96);
    across(-1, v0, u0, u1, w0, w1, hex, 0.8, 0.9);
    across(1, v1, u0, u1, w0, w1, hex, 0.8, 0.9);
    level(1, w1, u0, u1, v0, v1, hex, 1.05);
    level(-1, w0, u0, u1, v0, v1, hex, 0.6);
  };
  /** Box on side `s`, given by its distances from the centreline. */
  const flank = (s: number, near: number, far: number, v0: number, v1: number, w0: number, w1: number, hex: number) =>
    box(Math.min(s * near, s * far), Math.max(s * near, s * far), v0, v1, w0, w1, hex);
  /** Platform light falling off towards the track. */
  const lit = (w: number) => 0.6 + 0.4 * THREE.MathUtils.smoothstep(w, SKIRT, 1.5);
  const skin = (s: number, u: number, v0: number, v1: number, w0: number, w1: number, hex: number) =>
    side(s, s * u, v0, v1, w0, w1, hex, lit(w0), lit(w1));
  /** Four panels around an opening. */
  type Rect = readonly [v0: number, v1: number, w0: number, w1: number];
  const around = (f: number, u: number, [a, b, c, d]: Rect, [v0, v1, w0, w1]: Rect, hex: number, inside = false) => {
    for (const [p, q, r, t] of [[a, b, c, w0], [a, b, w1, d], [a, v0, w0, w1], [v1, b, w0, w1]] as const) {
      if (q - p > 1e-6 && t - r > 1e-6) side(f, u, p, q, r, t, hex, inside ? 0.9 : lit(r), inside ? 1 : lit(t));
    }
  };
  /** The four returns of an opening between the outer skin and the glass or lining behind it. */
  const reveal = (s: number, near: number, far: number, [v0, v1, w0, w1]: Rect, hex: number) => {
    const a = Math.min(s * near, s * far), b = Math.max(s * near, s * far);
    across(1, v0, a, b, w0, w1, hex, 0.8);
    across(-1, v1, a, b, w0, w1, hex, 0.8);
    level(-1, w1, a, b, v0, v1, hex, 0.65);
    level(1, w0, a, b, v0, v1, hex);
  };
  const pane = (s: number, u: number, [v0, v1, w0, w1]: Rect) => {
    side(s, s * u, v0, v1, w0, w1, 0x8fa9b0, 0.55, 1, 0.24);
    // A slanted reflection keeps the glass readable against the lit saloon.
    const span = v1 - v0, a = v0 + span * 0.16, b = a + span * 0.2, lean = span * 0.22, f = s * (u + 0.004);
    const [p, q] = s > 0 ? [a, b] : [b, a];
    quad([f, p, w0], [f, q, w0], [f, q + lean, w1], [f, p + lean, w1], 0xe9f3f4, 0.8, 1, 0.17);
  };

  const wall = (s: number, livery: Livery, cabs: readonly number[]) => {
    skin(s, U, -END, END, SKIRT, 0, 0x7f878a);
    let from = HEAD;
    for (const [w0, w1, hex] of [...livery.header, [2.08, 2.08, 0] as const]) {
      if (w0 > from) skin(s, U, -END, END, from, w0, PAINT.steel);
      if (w1 > w0) skin(s, U, -END, END, w0, w1, hex);
      from = w1;
    }
    side(-s, s * LINING, -END, END, HEAD, 2.24, 0xeee3cd);
    const posts = [-END, ...JR_TRAIN.doors.flatMap(c => [c - DOOR, c + DOOR]), END];
    for (let k = 0; k < posts.length; k += 2) {
      const v0 = posts[k]!, v1 = posts[k + 1]!, end = k === 0 ? -1 : k === posts.length - 2 ? 1 : 0;
      const cab = end !== 0 && cabs.includes(end), mid = (v0 + v1) / 2;
      const hw = cab ? 0.28 : end ? 0.56 : (v1 - v0) / 2 - 0.16;
      const hole: Rect = [mid - hw, mid + hw, 0.9, 1.8];
      let w = 0;
      for (const [w0, w1, hex] of [[0.3, 0.314, 0x7d8588], ...livery.waist, [hole[2], hole[2], 0]] as const) {
        skin(s, U, v0, v1, w, w0, PAINT.steel);
        if (w1 > w0) skin(s, U, v0, v1, w0, w1, hex);
        w = w1;
      }
      around(s, s * U, [v0, v1, hole[2], HEAD], hole, PAINT.steel);
      around(s, s * (U + 0.006), [hole[0] - 0.035, hole[1] + 0.035, hole[2] - 0.035, hole[3] + 0.035], hole, 0x20282d);
      reveal(s, U + 0.006, LINING, hole, 0x343d42);
      around(-s, s * LINING, [v0, v1, 0, HEAD], hole, cab ? 0x6d7674 : 0xe6d9c0, true);
      pane(s, 1.315, hole);
      if (cab) {
        // Crew door shuts and handle.
        for (const v of [mid - 0.42, mid + 0.42]) skin(s, U + 0.004, v - 0.008, v + 0.008, 0, HEAD, 0x3b4448);
        skin(s, U + 0.005, mid + 0.29, mid + 0.35, 0.78, 0.86, 0x2a3236);
        continue;
      }
      if (!end) {
        // The large light and its opening sash.
        const bar = mid + hw * 0.36;
        flank(s, 1.28, 1.325, bar - 0.025, bar + 0.025, hole[2], hole[3], 0x2a3337);
        skin(s, 1.326, bar, hole[1], 1.42, 1.45, 0x2a3337);
      }
      // Longitudinal bench, draught screens, luggage rack and grab rail.
      const a = v0 + 0.1, b = v1 - 0.1;
      flank(s, 0.82, LINING, a, b, 0.2, 0.44, livery.seat);
      flank(s, 1.17, LINING, a, b, 0.44, 0.86, livery.seat);
      for (const v of [a, b]) {
        flank(s, 0.8, LINING, v - 0.018, v + 0.018, 0.1, 1.3, 0xd9d5c8);
        flank(s, 0.785, 0.815, v - 0.015, v + 0.015, 1.3, 2.23, 0xbfc6c6);
      }
      flank(s, 0.98, LINING, a, b, 1.86, 1.885, 0xb2babb);
      flank(s, 0.785, 0.81, a, b, 1.95, 1.975, 0xbfc6c6);
      if (detailed) {
        for (let v = a + 0.3; v < b - 0.1; v += 0.42) {
          for (const f of SIDES) {
            side(f, s * 0.8, v - 0.012, v + 0.012, 1.74, 1.95, 0x6d7270);
            side(f, s * 0.8, v - 0.06, v + 0.06, 1.65, 1.74, 0xf2efe4);
          }
        }
      }
    }
    for (const c of JR_TRAIN.doors) {
      const opening: Rect = [c - DOOR, c + DOOR, 0, HEAD];
      reveal(s, U, LINING, opening, 0x3a4347);
      level(1, 0.012, Math.min(s * 1.2, s * U), Math.max(s * 1.2, s * U), c - DOOR, c + DOOR, 0xe0b23c);
      for (const t of SIDES) {
        const p = c + t * 0.012, q = c + t * DOOR, g = c + t * 0.13, h = c + t * 0.52;
        const leaf: Rect = [Math.min(p, q), Math.max(p, q), 0.012, HEAD], light: Rect = [Math.min(g, h), Math.max(g, h), 0.8, 1.64];
        around(s, s * LEAF, leaf, light, livery.door);
        around(s, s * (LEAF + 0.006), [light[0] - 0.028, light[1] + 0.028, light[2] - 0.028, light[3] + 0.028], light, 0x1b2328);
        around(-s, s * LINING, leaf, light, 0xd8d8cf, true);
        reveal(s, LEAF + 0.006, LINING, light, 0x2a3337);
        pane(s, 1.285, light);
        skin(s, LEAF + 0.004, leaf[0], leaf[1], 0.1, 0.112, 0x5f696d);
      }
      // Rubber nosings where the leaves meet, and an unlit door lamp in the header.
      skin(s, LEAF + 0.008, c - 0.014, c + 0.014, 0.012, HEAD, 0x12181b);
      side(-s, s * (LINING - 0.004), c - 0.014, c + 0.014, 0.012, HEAD, 0x2b3235);
      skin(s, U + 0.005, c - 0.07, c + 0.07, 1.9, 1.935, 0x6f3524);
      // Dark next-stop screens above the doors, left blank.
      side(-s, s * (LINING - 0.01), c - 0.42, c + 0.42, 1.93, 2.13, 0x1e282c);
    }
  };

  const ROOF = [[U, 2.08], [1.31, 2.24], [1.15, 2.38], [0.7, 2.46], [0, 2.49]] as const;
  const wheel = (s: number, v: number) => {
    const r = 0.28, w = -0.36;
    const rim = Array.from({ length: 8 }, (_, k) => {
      const angle = s * (k + 0.5) * Math.PI / 4;
      return [v + r * Math.cos(angle), w + r * Math.sin(angle)] as const;
    });
    const at = (k: number, u: number): P => [s * u, rim[k % 8]![0], rim[k % 8]![1]];
    for (const [a, b, c, d] of [[0, 1, 2, 3], [0, 3, 4, 7], [4, 5, 6, 7]] as const) {
      quad(at(a, 0.785), at(b, 0.785), at(c, 0.785), at(d, 0.785), 0x4d4a47);
    }
    for (let k = 0; k < 8; k++) quad(at(k, 0.65), at(k + 1, 0.65), at(k + 1, 0.785), at(k, 0.785), 0x8b8984, 0.7);
  };

  const coach = (livery: Livery, cabs: readonly number[]) => {
    for (const s of SIDES) {
      wall(s, livery, cabs);
      for (let k = 1; k < ROOF.length; k++) {
        const [u0, w0] = ROOF[k - 1]!, [u1, w1] = ROOF[k]!;
        const [a, b] = s > 0 ? [-END, END] : [END, -END];
        quad([s * u0, a, w0], [s * u0, b, w0], [s * u1, b, w1], [s * u1, a, w1], 0x9aa3a5, 1.02 - k * 0.05);
      }
      // Bogies, then the equipment cases between them.
      for (const centre of [-6.9, 6.9]) {
        flank(s, 0.92, 1.06, centre - 1.3, centre + 1.3, -0.4, -0.27, 0x474e51);
        flank(s, 0.84, 1.12, centre - 0.32, centre + 0.32, -0.27, SKIRT, 0x2a3033);
        for (const t of SIDES) {
          flank(s, 0.88, 1.12, centre + t * 1.05 - 0.15, centre + t * 1.05 + 0.15, -0.47, -0.23, 0x5b6265);
          wheel(s, centre + t * 1.05);
        }
      }
      for (const [v0, v1, foot] of [[-4.7, -2, -0.52], [-1.6, 0.5, -0.45], [0.9, 3.4, -0.54], [3.8, 4.8, -0.42]] as const) {
        flank(s, 0.5, 1.2, v0, v1, foot, SKIRT, 0x4a5356);
        if (detailed) for (let v = v0 + 0.2; v < v1 - 0.2; v += 0.3) side(s, s * 1.206, v, v + 0.16, foot + 0.09, -0.21, 0x252b2e);
      }
      // Saloon lights stop at the cab bulkhead.
      const [a, b] = [cabs.includes(-1) ? -END + 1.9 : -END + 0.1, cabs.includes(1) ? END - 1.9 : END - 0.1];
      for (const u of [0.42, 0.62]) level(-1, 2.225, Math.min(s * u, s * (u + 0.13)), Math.max(s * u, s * (u + 0.13)), a, b, 0xfffbee);
    }
    level(1, 0.004, -LINING, LINING, -END, END, 0x9a8e7d);
    level(-1, 2.24, -LINING, LINING, -END, END, 0xf8ecd2);
    for (const e of SIDES) {
      for (let k = 1; k < ROOF.length; k++) {
        const [u0, w0] = ROOF[k - 1]!, [u1, w1] = ROOF[k]!, v = e * END;
        quad([-e * -u0, v, w0], [-e * u0, v, w0], [-e * u1, v, w1], [-e * -u1, v, w1], 0x7b8487, 0.9);
      }
      if (cabs.includes(e)) { cab(e, livery); continue; }
      across(e, e * END, -U, U, SKIRT, 2.08, 0x7b8487, 0.6, 0.9);
      // Half of the gangway bellows, meeting the next car's half.
      const mouth = e * JR_TRAIN.pitch / 2;
      box(-0.48, 0.48, Math.min(e * END, mouth), Math.max(e * END, mouth), 0, 1.95, 0x2a3033);
      across(-e, e * (END - 0.06), -LINING, LINING, 0, 2.24, 0xe6d9c0);
      across(-e, e * (END - 0.07), -0.42, 0.42, 0.01, 1.86, 0xc4cbca);
      across(-e, e * (END - 0.08), -0.2, 0.2, 0.85, 1.6, 0x4b565a);
    }
    // Roof air-conditioner with side louvres and fan grilles, plus two ventilators.
    box(-0.95, 0.95, -1.95, 1.95, 2.38, 2.84, 0xb4bcbd);
    for (const s of SIDES) {
      for (let k = 0; k < (detailed ? 9 : 3); k++) {
        const step = 3.6 / (detailed ? 9 : 3), v = -1.8 + k * step;
        side(s, s * 0.956, v + 0.05, v + step - 0.05, 2.5, 2.74, 0x4d565a);
      }
      level(1, 2.846, -0.5, 0.5, s * 0.95 - 0.5, s * 0.95 + 0.5, 0x545d60);
      box(-0.4, 0.4, s * 6.4 - 0.5, s * 6.4 + 0.5, 2.42, 2.62, 0xa3abad);
    }
  };

  /** Front rows as height, projection and half-width; the outer columns wrap back towards the body side. */
  const NOSE = [
    [SKIRT, 0.2, U], [0.38, 0.24, U], [0.5, 0.25, U], [0.88, 0.25, U], [1.84, 0.12, U], [2.14, 0.06, 1.33], [2.49, 0.02, 0.9],
  ] as const;
  let lead = false;
  const cab = (e: -1 | 1, { cab: paint }: Livery) => {
    const cells: [number, number | null][] = [
      [paint.apron, paint.apron], [paint.trim, paint.trim], [paint.belt, paint.panel],
      [paint.pillar, null], [paint.pillar, PAINT.black], [0x9aa3a5, 0x9aa3a5],
    ];
    const at = (row: number, column: number): P => {
      const [w, out, wide] = NOSE[row]!;
      const outer = column === 0 || column === 3;
      // Columns run left to right for a viewer facing the cab.
      return [-e * [-wide, -wide + 0.24, wide - 0.24, wide][column]!, e * (END + (outer ? Math.max(0.01, out - 0.16) : out)), w];
    };
    cells.forEach(([edge, middle], row) => {
      const low = lit(NOSE[row]![0]), high = lit(NOSE[row + 1]![0]);
      for (const [column, hex] of [[0, edge], [1, middle], [2, edge]] as const) {
        const [a, b, c, d] = [at(row, column), at(row, column + 1), at(row + 1, column + 1), at(row + 1, column)];
        if (hex === null) quad(a, b, c, d, 0x20323a, 0.8, 1.3, 0.42);
        else quad(a, b, c, d, hex, low * (column === 1 ? 1 : 0.88), high * (column === 1 ? 1 : 0.88));
      }
      for (const s of SIDES) {
        // Close the short return between the wrapped edge and the body side.
        const [p, q] = [at(row, s === -e ? 3 : 0), at(row + 1, s === -e ? 3 : 0)];
        const [u0, v0, w0] = p, [u1, v1, w1] = q;
        if (s * e > 0) quad([u0, e * END, w0], [u0, v0, w0], [u1, v1, w1], [u1, e * END, w1], edge, low, high);
        else quad([u0, v0, w0], [u0, e * END, w0], [u1, e * END, w1], [u1, v1, w1], edge, low, high);
      }
    });
    // Behind the windscreen: desk, driver's seat and a bulkhead with the saloon light showing through.
    const back = e * (END - 1.8), slab = (u0: number, u1: number, v0: number, v1: number, w0: number, w1: number, hex: number) =>
      box(u0, u1, Math.min(e * v0, e * v1), Math.max(e * v0, e * v1), w0, w1, hex);
    slab(-1.2, 1.2, END - 1.8, END - 1.74, 0, 2.24, 0x59635f);
    for (const u of [-0.95, 0.25]) across(e, back + e * 0.07, u, u + 0.7, 1, 1.72, 0xf3dcae);
    slab(-1.15, 1.15, END - 0.5, END + 0.02, 0.1, 0.86, 0x2b3538);
    slab(-0.95, -0.45, END - 1.25, END - 0.8, 0.35, 1.25, 0x3a4a55);
    // Lamps, wipers, coupler and lower skirt.
    const face = e * (END + 0.262);
    for (const s of SIDES) {
      const lamp = (u0: number, u1: number, w0: number, w1: number, v: number, hex: number) =>
        across(e, v, Math.min(s * u0, s * u1), Math.max(s * u0, s * u1), w0, w1, hex);
      lamp(0.58, 1.08, 0.55, 0.82, face, 0x0d1316);
      lamp(0.62, 0.8, 0.61, 0.76, face + e * 0.008, lead ? 0xfffbea : 0x8d9698);
      lamp(0.86, 1.04, 0.61, 0.76, face + e * 0.008, lead ? 0x5a1d1a : 0xff3b2b);
      const [u, v] = [s * 0.5, e * (END + 0.262)], thick = -e * 0.02;
      quad([u - thick, v, 0.9], [u + thick, v, 0.9], [u * 0.5 + thick, v - e * 0.075, 1.45], [u * 0.5 - thick, v - e * 0.075, 1.45], 0x0c1113);
    }
    slab(-1.12, 1.12, END - 0.1, END + 0.12, -0.5, SKIRT, 0x3a4245);
    slab(-0.15, 0.15, END + 0.12, END + 0.5, -0.44, -0.2, 0x23292c);
  };

  for (const { service, x, y, heading } of trains) {
    const livery = LIVERY[service]!;
    for (let k = 0; k < JR_TRAIN.cars; k++) {
      ox = x;
      oy = y + (k - (JR_TRAIN.cars - 1) / 2) * JR_TRAIN.pitch;
      const end = k === 0 ? -1 : k === JR_TRAIN.cars - 1 ? 1 : 0;
      lead = end === heading;
      coach(livery, end ? [end] : []);
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute("color", new THREE.Uint16BufferAttribute(color, 4, true));
  geometry.setIndex([...solid, ...glazing]);
  geometry.computeBoundingSphere();
  const material = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = "jr-trains";
  mesh.userData.astraSkin = false; // Retain the RGBA window opacity when the global RGB skin runs.
  // Opaque bodies share this transparent draw, so it must come before the station's other glass and glows.
  mesh.renderOrder = -1;
  mesh.raycast = () => {};
  mesh.userData.trains = trains;
  mesh.userData.opaqueIndices = solid.length;
  const group = new THREE.Group();
  group.name = "jr-platform-trains";
  group.add(mesh);
  return {
    group,
    dispose() {
      group.removeFromParent();
      geometry.dispose();
      material.dispose();
    },
  };
}
