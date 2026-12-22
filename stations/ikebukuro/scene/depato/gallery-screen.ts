// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
/**
 * 2026-12-23 JST. Illustrative backdrops for the dressed glass cases of an upper dining floor (PARCO main 8F): a
 * three-part timber screen on the riser's back corners, with paper lanterns on cords from the canopy. The design
 * follows the listing's dining family only; it depicts no real shop fitting, and every panel is backed, so none reads
 * as a way through. One vertex-coloured mesh for every counter.
 *
 * Case frame as in gallery-dining.ts: x toward the glass, z along the case, metres above the floor. Riser top 0.71,
 * canopy underside 1.99, tallest sample 0.9175. Only the two corner stands come below 0.94.
 */
import type * as T from "three";
import { diningFamily, type DiningBay, type DiningFamily } from "./gallery-dining.ts";

type V = readonly [x: number, y: number, z: number];
/** A colour, optionally darkened or lifted by a factor. */
type Tone = string | readonly [hex: string, factor: number];
type Shape = "round" | "long" | "flat" | "box";
type Motif = "moon" | "leaf" | "bands";
type Lantern = readonly [shape: Shape, x: number, y: number, z: number, r: number, paper: string, motif: Motif];
type Section = "slats" | "shoji" | "diamond" | "tile" | "moon" | "wave" | "curtain";
type Design = {
  wood: string; reveal: string; paper: string; panel: string; accent: string;
  glaze: readonly [string, string, string]; cloth: readonly [body: string, hem: string];
  /** Mullion centres; the three sections between them are deliberately unequal. */
  cuts: readonly [number, number]; sections: readonly [Section, Section, Section]; lanterns: readonly Lantern[];
};

const RISER = 0.71, SILL = 0.985, HEAD = 1.93, CANOPY = 1.99, BACK = -0.492, STAND = 1.735;
const INDIGO = "#2f4468", PERSIMMON = "#b9562f", IVORY = "#f3e6c8", WASHI = "#eddcb8", INK = "#2b2422", BRASS = "#b8924f";

const DESIGNS: Record<DiningFamily, Design> = {
  tonkatsu: {
    wood: "#6b4229", reveal: "#a9764a", paper: WASHI, panel: "#d9b98a", accent: PERSIMMON,
    glaze: ["#b9562f", "#cf8145", "#e2b16e"], cloth: [PERSIMMON, "#e0b27c"],
    cuts: [-0.62, 0.66], sections: ["slats", "curtain", "shoji"],
    lanterns: [["round", -0.12, 1.68, 0.98, 0.13, IVORY, "moon"], ["round", -0.24, 1.55, 1.3, 0.1, "#e9b97a", "bands"], ["round", -0.2, 1.74, -1.2, 0.11, IVORY, "leaf"]],
  },
  tendon: {
    wood: "#4a3227", reveal: "#b08650", paper: IVORY, panel: "#304a68", accent: "#c8963f",
    glaze: ["#24395a", "#e9e2cf", "#5b7fa0"], cloth: [INDIGO, "#c7cbbf"],
    cuts: [-0.45, 0.68], sections: ["wave", "shoji", "diamond"],
    lanterns: [["long", -0.14, 1.7, 0.42, 0.085, IVORY, "bands"], ["long", -0.22, 1.6, 0.66, 0.075, "#e6bd72", "moon"], ["long", -0.12, 1.74, 0.9, 0.08, IVORY, "leaf"]],
  },
  eel: {
    wood: "#33241e", reveal: "#8c5f3a", paper: "#dfc797", panel: "#4c342a", accent: "#93402c",
    glaze: ["#4c342a", "#7a5238", "#b08650"], cloth: [INDIGO, "#8d9cad"],
    cuts: [-0.72, 0.42], sections: ["slats", "curtain", "moon"],
    lanterns: [["flat", -0.12, 1.75, -1.24, 0.15, "#eed39a", "leaf"], ["flat", -0.22, 1.56, -0.94, 0.12, IVORY, "bands"]],
  },
  spanish: {
    wood: "#5f3a28", reveal: "#c1844d", paper: "#ecd3a4", panel: "#d8a25c", accent: "#2f6a7c",
    glaze: ["#235a72", "#d39a37", "#b34a2e"], cloth: ["#a8412c", "#e3b15f"],
    cuts: [-0.5, 0.62], sections: ["tile", "diamond", "curtain"],
    lanterns: [["flat", -0.14, 1.72, -0.18, 0.14, "#f0cf8b", "moon"], ["round", -0.24, 1.58, 0.13, 0.1, "#dc8a50", "bands"], ["flat", -0.12, 1.79, 0.42, 0.12, IVORY, "leaf"]],
  },
  ramen: {
    wood: "#3a2a26", reveal: "#a5532f", paper: "#efd7a6", panel: "#c9a274", accent: "#b23a28",
    glaze: ["#8f2f24", "#c25a35", "#e4b36d"], cloth: [INDIGO, "#d8d2bf"],
    cuts: [-0.36, 0.86], sections: ["curtain", "slats", "diamond"],
    lanterns: [["long", -0.12, 1.68, 0.1, 0.09, "#cf4a32", "bands"], ["long", -0.12, 1.72, 0.36, 0.09, "#dc6a42", "bands"], ["long", -0.12, 1.68, 0.62, 0.09, "#cf4a32", "bands"]],
  },
  grill: {
    wood: "#2f2927", reveal: "#a8713f", paper: "#e5c48c", panel: "#5a4438", accent: "#c27434",
    glaze: ["#3d4a4b", "#8a5a38", "#c08a4c"], cloth: ["#8f4a2b", "#d3a468"],
    cuts: [-0.74, 0.5], sections: ["shoji", "tile", "slats"],
    lanterns: [["box", -0.16, 1.7, -1.32, 0.12, "#f0cb85", "bands"], ["box", -0.22, 1.58, -1.02, 0.095, IVORY, "moon"], ["box", -0.16, 1.74, 1.18, 0.11, "#f0cb85", "leaf"]],
  },
  dimsum: {
    wood: "#5c2f26", reveal: "#b98247", paper: "#f0e2bf", panel: "#315f58", accent: "#b7452f",
    glaze: ["#2c6a60", "#6fa08c", "#c3d3b4"], cloth: ["#a83e2d", "#e0b468"],
    cuts: [-0.6, 0.48], sections: ["tile", "moon", "diamond"],
    lanterns: [["round", -0.12, 1.7, 0.78, 0.13, "#cf4b35", "moon"], ["round", -0.22, 1.54, 1.07, 0.105, "#e58a56", "leaf"], ["flat", -0.12, 1.76, 1.36, 0.125, "#f0d498", "bands"]],
  },
  hawaiian: {
    wood: "#8a5d38", reveal: "#d9ab6c", paper: "#f2e7cb", panel: "#8dc0b7", accent: "#d9784a",
    glaze: ["#2f7f88", "#f0e6cd", "#69aeab"], cloth: ["#d9784a", "#f0d6a2"],
    cuts: [-0.72, 0.36], sections: ["shoji", "slats", "wave"],
    lanterns: [["flat", -0.13, 1.74, -0.34, 0.15, "#f4dca4", "leaf"], ["round", -0.22, 1.57, 0.0, 0.11, "#eba06c", "moon"]],
  },
  cafe: {
    wood: "#a67a4f", reveal: "#dcbb8a", paper: "#f4ead3", panel: "#dccaa9", accent: "#6e8a7c",
    glaze: ["#7f9c8f", "#cfd6c4", "#d8a184"], cloth: ["#587a86", "#d9d8c4"],
    cuts: [-0.42, 0.7], sections: ["curtain", "shoji", "tile"],
    lanterns: [["box", -0.16, 1.71, 0.02, 0.125, "#f7e6bd", "leaf"], ["round", -0.22, 1.57, 0.3, 0.095, "#ecc9a0", "moon"], ["round", -0.14, 1.76, 0.54, 0.105, IVORY, "bands"]],
  },
  japanese: {
    wood: "#4d352a", reveal: "#a77b4c", paper: "#efe0bd", panel: "#7d3a2c", accent: "#33507a",
    glaze: ["#33507a", "#8fa3a8", "#e4d5b1"], cloth: ["#2a3d61", "#b9bfb7"],
    cuts: [-0.54, 0.74], sections: ["moon", "shoji", "curtain"],
    lanterns: [["long", -0.14, 1.69, -0.14, 0.09, IVORY, "leaf"], ["round", -0.23, 1.55, 0.13, 0.1, "#ecc98a", "moon"], ["long", -0.13, 1.74, 0.4, 0.075, IVORY, "bands"]],
  },
};

// Body bands swell from the neck (collar radius) to the belly's half height; heights are in units of r × tall.
const SHAPES: Record<Shape, { seg: number; tall: number; neck: number; belly: number }> = {
  round: { seg: 8, tall: 1, neck: 0.42, belly: 0.34 },
  long: { seg: 8, tall: 1.7, neck: 0.55, belly: 0.5 },
  flat: { seg: 8, tall: 0.62, neck: 0.36, belly: 0.3 },
  box: { seg: 4, tall: 1.25, neck: 0.88, belly: 0.7 },
};

/** Position, normal and linear colour, nine numbers a vertex, in the case frame. */
function screenVertices(design: Design, rgb: (hex: string) => V): number[] {
  const { wood, reveal, paper, panel, accent, glaze, cloth, cuts, sections, lanterns } = design;
  const out: number[] = [];
  const vertex = (p: V, n: V, tone: Tone) => {
    const [hex, factor] = typeof tone === "string" ? [tone, 1] as const : tone, [r, g, b] = rgb(hex);
    out.push(...p, ...n, Math.min(1, r * factor), Math.min(1, g * factor), Math.min(1, b * factor));
  };
  /** A flat convex polygon, wound so that it faces `toward`; one tone, or one for each point. */
  const face = (points: readonly V[], toward: V, tone: Tone, tones?: readonly Tone[]) => {
    const [a, b, c] = points as readonly [V, V, V];
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]] as const, v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]] as const;
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]] as const;
    const sign = n[0] * toward[0] + n[1] * toward[1] + n[2] * toward[2] < 0 ? -1 : 1, length = sign * Math.hypot(...n);
    const normal: V = [n[0] / length, n[1] / length, n[2] / length];
    for (let i = 1; i < points.length - 1; i++) {
      for (const j of sign > 0 ? [0, i, i + 1] : [0, i + 1, i]) vertex(points[j]!, normal, tones?.[j] ?? tone);
    }
  };
  const FRONT: V = [1, 0, 0];
  const rect = (z0: number, z1: number, y0: number, y1: number, x: number, low: Tone, high: Tone = low) =>
    face([[x, y0, z0], [x, y1, z0], [x, y1, z1], [x, y0, z1]], FRONT, low, [low, high, high, low]);
  /** A bar's front and the named edges: l and r along z, t and b in height. Hidden backs and butt ends are left out. */
  const bar = (z0: number, z1: number, y0: number, y1: number, x0: number, x1: number, tone: Tone, edge: Tone, edges: string) => {
    rect(z0, z1, y0, y1, x1, tone);
    for (const [name, z, side] of [["l", z0, -1], ["r", z1, 1]] as const) {
      if (edges.includes(name)) face([[x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]], [0, 0, side], edge);
    }
    for (const [name, y, side] of [["b", y0, -1], ["t", y1, 1]] as const) {
      if (edges.includes(name)) face([[x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1]], [0, side, 0], edge);
    }
  };
  /** A slanting bar between two points of the screen plane. */
  const strut = (z0: number, y0: number, z1: number, y1: number, width: number, x0: number, x1: number, tone: Tone, edge: Tone) => {
    const length = Math.hypot(z1 - z0, y1 - y0), py = (z1 - z0) / length * width / 2, pz = (y0 - y1) / length * width / 2;
    face([[x1, y0 + py, z0 + pz], [x1, y1 + py, z1 + pz], [x1, y1 - py, z1 - pz], [x1, y0 - py, z0 - pz]], FRONT, tone);
    for (const s of [-1, 1]) {
      face([[x0, y0 + s * py, z0 + s * pz], [x1, y0 + s * py, z0 + s * pz], [x1, y1 + s * py, z1 + s * pz], [x0, y1 + s * py, z1 + s * pz]], [0, s * py, s * pz], edge);
    }
  };

  const draw: Record<Section, (z0: number, z1: number) => void> = {
    // Parent-and-child slats: one broad bar, then two fine ones set further back.
    slats(z0, z1) {
      rect(z0, z1, SILL, HEAD, BACK, [paper, 0.72], paper);
      const pitch = (z1 - z0) / 3;
      for (let i = 0; i < 3; i++) for (const [at, width, x] of [[0.2, 0.04, -0.43], [0.5, 0.016, -0.455], [0.76, 0.016, -0.455]] as const) {
        const z = z0 + (i + at) * pitch;
        bar(z - width / 2, z + width / 2, SILL, HEAD, BACK, x, wood, reveal, "lr");
      }
      for (const y of [1.2, 1.74]) bar(z0, z1, y, y + 0.022, BACK, -0.445, wood, reveal, "tb");
    },
    // Washi over a low carved board; the grid closes up toward the head.
    shoji(z0, z1) {
      rect(z0, z1, SILL, HEAD, BACK, [paper, 0.78], paper);
      bar(z0, z1, SILL, SILL + 0.19, BACK, -0.46, panel, reveal, "t");
      const middle = (z0 + z1) / 2, half = (z1 - z0) / 2;
      for (const side of [-1, 1]) rect(middle + side * half / 2 - half * 0.34, middle + side * half / 2 + half * 0.34, 1.055, 1.1, -0.457, accent);
      for (const at of [0.25, 0.5, 0.75]) {
        const z = z0 + at * (z1 - z0), w = at === 0.5 ? 0.013 : 0.007;
        bar(z - w, z + w, SILL + 0.19, HEAD, BACK, at === 0.5 ? -0.445 : -0.462, wood, reveal, "lr");
      }
      for (const y of [1.45, 1.67, 1.81]) bar(z0, z1, y, y + 0.014, BACK, -0.455, wood, reveal, "tb");
    },
    // Two crossing layers, so each diamond has a near and a far edge.
    diamond(z0, z1) {
      rect(z0, z1, SILL, HEAD, BACK, [panel, 0.7], panel);
      const count = 5, run = z1 - z0 + HEAD - SILL;
      for (const back of [true, false]) for (let i = 0; i < count; i++) {
        const c = z0 - HEAD + run * (i + 0.5) / count, y0 = Math.max(SILL, z0 - c), y1 = Math.min(HEAD, z1 - c);
        const at = (y: number) => back ? y + c : z0 + z1 - y - c;
        strut(at(y0), y0, at(y1), y1, back ? 0.016 : 0.022, back ? BACK : -0.462, back ? -0.462 : -0.44, back ? reveal : wood, back ? wood : reveal);
      }
    },
    // Raised, chamfered tiles between flush ones; the glaze drifts from one corner to the other.
    tile(z0, z1) {
      rect(z0, z1, SILL, HEAD, BACK, [wood, 0.8], wood);
      const n = 4, w = (z1 - z0) / n, h = (HEAD - SILL) / n, gap = 0.007, inset = 0.026;
      for (let row = 0; row < n; row++) for (let col = 0; col < n; col++) {
        const tone = glaze[Math.floor((row + col) * 3 / (2 * n - 1))]!;
        const a = z0 + col * w + gap, b = a + w - 2 * gap, low = SILL + row * h + gap, high = low + h - 2 * gap;
        if ((row + col) % 2) { rect(a, b, low, high, -0.482, [tone, 0.62], [tone, 0.82]); continue; }
        const x = -0.452, outer: V[] = [[-0.482, low, a], [-0.482, high, a], [-0.482, high, b], [-0.482, low, b]];
        const inner: V[] = [[x, low + inset, a + inset], [x, high - inset, a + inset], [x, high - inset, b - inset], [x, low + inset, b - inset]];
        face(inner, FRONT, tone, [[tone, 0.86], tone, tone, [tone, 0.86]]);
        for (let i = 0; i < 4; i++) {
          const j = (i + 1) % 4;
          face([outer[i]!, outer[j]!, inner[j]!, inner[i]!], FRONT, i === 1 ? [tone, 1.3] : [tone, i === 3 ? 0.55 : 0.8]);
        }
      }
    },
    // A round window relief: timber hoop, shaded paper disc and three reeds.
    moon(z0, z1) {
      rect(z0, z1, SILL, HEAD, BACK, [panel, 0.7], panel);
      const seg = 14, z = (z0 + z1) / 2, y = (SILL + HEAD) / 2, r1 = Math.min((z1 - z0) / 2 - 0.05, 0.42), r0 = r1 - 0.045;
      const at = (i: number, r: number, x: number): V => [x, y + r * Math.sin(i / seg * Math.PI * 2), z + r * Math.cos(i / seg * Math.PI * 2)];
      const glow = (i: number): Tone => [paper, 0.8 + 0.2 * Math.sin(i / seg * Math.PI * 2)];
      for (let i = 0; i < seg; i++) {
        const middle = at(i + 0.5, 1, 0), way: V = [0, middle[1] - y, middle[2] - z];
        face([[-0.486, y, z], at(i, r0, -0.486), at(i + 1, r0, -0.486)], FRONT, paper, [[paper, 0.9], glow(i), glow(i + 1)]);
        face([at(i, r0, -0.435), at(i, r1, -0.435), at(i + 1, r1, -0.435), at(i + 1, r0, -0.435)], FRONT, wood);
        face([at(i, r0, BACK), at(i, r0, -0.435), at(i + 1, r0, -0.435), at(i + 1, r0, BACK)], [0, -way[1], -way[2]], reveal);
        face([at(i, r1, BACK), at(i, r1, -0.435), at(i + 1, r1, -0.435), at(i + 1, r1, BACK)], way, reveal);
      }
      for (const [a, b, c, d, tone] of [[-0.35, -0.86, -0.08, 0.38, accent], [0, -0.92, 0.3, 0.12, wood], [0.2, -0.9, 0.64, -0.14, accent]] as const) {
        strut(z + a * r0, y + b * r0, z + c * r0, y + d * r0, 0.014, -0.486, -0.472, tone, reveal);
      }
    },
    // Three overlapping courses of carved wave arches under two long mist bands.
    wave(z0, z1) {
      rect(z0, z1, SILL, HEAD, BACK, panel, paper);
      const r = (z1 - z0) / 6, seg = 6;
      rect(z0 + r * 0.5, z0 + r * 3.6, 1.68, 1.705, -0.486, accent); rect(z0 + r * 2.4, z0 + r * 5.4, 1.605, 1.63, -0.486, accent);
      [3, 2, 3].forEach((count, course) => {
        const base = SILL + 0.03 + (2 - course) * r * 0.55;
        for (let i = 0; i < count; i++) {
          const z = z0 + r * (count === 3 ? 1 : 2) + i * r * 2;
          [1, 0.72, 0.42].forEach((scale, ring) => {
            const R = r * scale, x = -0.482 + course * 0.014 + ring * 0.004, points: V[] = [[x, SILL, z - R], [x, SILL, z + R]];
            for (let k = 0; k <= seg; k++) points.push([x, base + R * Math.sin(k / seg * Math.PI), z + R * Math.cos(k / seg * Math.PI)]);
            face(points, FRONT, glaze[ring]!);
          });
        }
      });
    },
    // A short blank cloth against a grooved board: three widths whose folds deepen toward the hem.
    curtain(z0, z1) {
      rect(z0, z1, SILL, HEAD, BACK, [panel, 0.72], panel);
      for (const at of [0.22, 0.5, 0.78]) { const z = z0 + at * (z1 - z0); rect(z - 0.012, z + 0.012, SILL, HEAD, -0.488, [wood, 0.9], reveal); }
      bar(z0, z1, 1.885, 1.905, -0.42, -0.4, BRASS, [BRASS, 0.7], "tb");
      const [body, hem] = cloth, columns = 8, drop = 0.42, gap = 0.014, w = (z1 - z0 - 0.1 - 2 * gap) / 3;
      for (let i = 0; i < 3; i++) {
        const from = z0 + 0.05 + i * (w + gap), turn = i % 2 ? -1 : 1;
        const point = (col: number, t: number, tone: string) => {
          const phase = col / columns * Math.PI * 4, depth = (0.007 + 0.02 * t) * turn, wave = Math.sin(phase);
          const ny = 0.02 / drop * turn * wave, nz = -depth * Math.PI * 4 / w * Math.cos(phase), length = Math.hypot(1, ny, nz);
          vertex([-0.383 + depth * wave, 1.9 - drop * t, from + w * col / columns], [1 / length, ny / length, nz / length], [tone, 0.92 + 0.2 * turn * wave]);
        };
        for (const [t0, t1, tone] of [[0, 0.84, body], [0.84, 1, hem]] as const) for (let c = 0; c < columns; c++) {
          point(c, t0, tone); point(c + 1, t0, tone); point(c, t1, tone);
          point(c + 1, t0, tone); point(c + 1, t1, tone); point(c, t1, tone);
        }
      }
    },
  };

  // Corner stands with brass shoes carry the sill and head rails.
  for (const side of [-1, 1]) {
    bar(side * STAND - 0.02, side * STAND + 0.02, RISER, CANOPY, -0.498, -0.42, wood, reveal, "lr");
    bar(side * STAND - 0.029, side * STAND + 0.029, RISER, RISER + 0.045, -0.499, -0.41, BRASS, [BRASS, 0.75], "lrt");
  }
  const end = STAND - 0.02;
  bar(-end, end, HEAD, CANOPY, -0.498, -0.41, wood, [wood, 0.7], "b");
  bar(-end, end, HEAD + 0.014, HEAD + 0.022, -0.41, -0.406, BRASS, [BRASS, 0.7], "b");
  bar(-end, end, 0.945, SILL, -0.498, -0.415, wood, reveal, "tb");
  for (const z of cuts) bar(z - 0.02, z + 0.02, SILL, HEAD, BACK, -0.42, wood, reveal, "lr");
  const edges = [-end, cuts[0] - 0.02, cuts[0] + 0.02, cuts[1] - 0.02, cuts[1] + 0.02, end] as const;
  draw[sections[0]](edges[0], edges[1]); draw[sections[1]](edges[2], edges[3]); draw[sections[2]](edges[4], edges[5]);

  for (const [shape, x, y, z, r, skin, motif] of lanterns) {
    const { seg, tall, neck, belly } = SHAPES[shape], h = r * tall, smooth = seg > 4;
    // Bottom to top: radius, height and the vertical part of the normal at each end of a band.
    const bands: readonly (readonly [r0: number, y0: number, n0: number, r1: number, y1: number, n1: number, low: Tone, high: Tone])[] = [
      [0, -0.9, -1, neck, -0.9, -1, INK, INK], [neck, -0.9, 0, neck, -0.76, 0, INK, INK],
      [neck, -0.76, -0.8, 1, -belly, -0.25, [skin, 0.7], skin], [1, -belly, -0.25, 1, belly, 0.25, skin, skin],
      [1, belly, 0.25, neck, 0.76, 0.8, skin, [skin, 0.78]], [neck, 0.76, 0, neck, 0.9, 0, INK, INK],
    ];
    for (const [r0, y0, n0, r1, y1, n1, low, high] of bands) for (let j = 0; j < seg; j++) {
      // Half a step of phase turns a flat facet to the glass for the painted mark.
      const at = (k: number, top: boolean) => {
        const angle = (k - 0.5) / seg * Math.PI * 2, lit = smooth ? angle : j / seg * Math.PI * 2;
        const radius = (top ? r1 : r0) * r, ny = top ? n1 : n0, flat = Math.sqrt(1 - ny * ny);
        vertex([x + radius * Math.cos(angle), y + (top ? y1 : y0) * h, z + radius * Math.sin(angle)], [flat * Math.cos(lit), ny, flat * Math.sin(lit)], top ? high : low);
      };
      if (r0 > 0) { at(j, false); at(j, true); at(j + 1, false); }
      at(j + 1, false); at(j, true); at(j + 1, true);
    }
    bar(z - 0.004, z + 0.004, y + 0.9 * h - 0.004, CANOPY, x - 0.004, x + 0.004, INK, INK, "lr");
    const front = x + r * Math.cos(Math.PI / seg) + 0.002, m = Math.min(0.3 * r, belly * h * 0.92), mark = rgb(skin)[1] < 0.2 ? IVORY : accent; // pale on red paper
    if (motif === "moon") {
      face(Array.from({ length: 6 }, (_, k): V => [front, y + m * Math.sin(k * Math.PI / 3), z + m * Math.cos(k * Math.PI / 3)]), FRONT, mark);
    } else if (motif === "leaf") {
      for (const side of [-1, 1]) face([[front, y - m, z], [front, y - m * 0.1, z + side * m], [front, y + m, z + side * m * 0.55], [front, y + m * 0.15, z + side * m * 0.12]], FRONT, mark);
    } else for (const side of [-1, 1]) rect(z - m, z + m, y + side * m * 0.55 - m * 0.2, y + side * m * 0.55 + m * 0.2, front, mark);
  }
  return out;
}

/** Backdrops inside every given case, `y` being the floor. One mesh, one draw, the same on both render tiers. */
export function galleryScreen(THREE: typeof T, y: number, bays: readonly DiningBay[]): T.Mesh<T.BufferGeometry, T.MeshStandardMaterial> {
  const colors = new Map<string, V>();
  const rgb = (hex: string): V => {
    let value = colors.get(hex);
    if (!value) { const { r, g, b } = new THREE.Color(hex); colors.set(hex, value = [r, g, b]); }
    return value;
  };
  const position: number[] = [], normal: number[] = [], color: number[] = [];
  for (const bay of bays) {
    const verts = screenVertices(DESIGNS[diningFamily(bay.category)], rgb), f = bay.facing < 0 ? -1 : 1;
    // A half turn (x and z together), as the samples take, keeps the winding for either facing.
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
  const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72, metalness: 0, fog: false }));
  mesh.name = "gallery-screen";
  return mesh;
}
