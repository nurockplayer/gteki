// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
/**
 * 2026-12-23 JST. Eye-level jewellery vignettes for Tobu Ikebukuro 1F, in the existing accessories bays only.
 *
 * Such a bay is frontage-display.ts's accessories portal: a back wall, two returns, a fascia (underside at 1.97 m) and
 * a waist-high case whose open rails end at 0.953 m. This module fills the empty air between them: a glass lid on the
 * rails, a lit silk panel and a shelf on the back wall with three necklace busts, and three counter pieces on the lid
 * (a ring tray, a small lit glass case, and a bracelet bar or an earring board). Nothing existing is moved or hidden,
 * and nothing leaves the bay's own collider, so lanes, shoppers and routes are untouched.
 *
 * A bay is dressed only when its listing's own directory category says アクセサリー (tobuJewelCategory). The pieces are
 * generic and illustrative: no text, logos, prices or named designs, and no claim about what a shop really sells.
 *
 * Two draws a floor: one opaque mesh (velvet, silk, metal, stones by vertex colour and finish) and one transparent
 * mesh (glass, then contact shadows). At most TOBU_JEWEL_BUDGET triangles a bay across both. High tier only.
 */
import type * as T from "three";
import { foodSeed } from "./case-food.ts";

/** Triangles one bay may spend across both draws; the 22 sourced bays then stay under 40,000 a floor. */
export const TOBU_JEWEL_BUDGET = 1800;

/** The free air of an accessories bay in its own frame: dx toward the shopper, up from the floor, |dz| along the bay. */
export const TOBU_JEWEL_ENVELOPE = { x0: -1.408, x1: 0.168, y0: 0.9532, y1: 1.96, z: 1.75 } as const;

/** Whether a listing's directory category names accessories as one of its own tokens (洋品雑貨 alone does not). */
export const tobuJewelCategory = (category: string | null | undefined) =>
  (category ?? "").split(/[/／]/u).some(token => token.trim() === "アクセサリー");

/** A bay as tobu-interior.ts holds it (layout.ts Counter): plan centre, shopper side (±1 along x) and listing. */
export interface TobuJewelBay { x: number; z: number; facing: number; listing?: number; kind?: string; showcaseWidth?: number }
type Tenant = { ja: string; category?: string | null };
type V3 = readonly [number, number, number];

/** A surface: linear colour, roughness, metalness and the share of its own colour it gives back as display light. */
interface Finish { rgb: V3; rough: number; metal: number; lift: number }
const finish = (hex: string, rough: number, metal: number, lift: number): Finish => ({
  rgb: [1, 3, 5].map(i => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as unknown as V3, rough, metal, lift,
});
const velvet = (hex: string) => finish(hex, 0.95, 0, 0.12), silk = (hex: string) => finish(hex, 0.62, 0, 0.16);
// Brushed fittings stay above 0.28 roughness, polished jewellery below it: the shader brushes only the former.
const CHAMPAGNE = finish("#b39b76", 0.34, 1, 0.14), GOLD = finish("#d3a552", 0.18, 1, 0.16), SILVER = finish("#d3d6da", 0.16, 1, 0.14);
const PEARL = finish("#f0e6d8", 0.24, 0, 0.2), LAMP = finish("#fff0d6", 0.6, 0, 1.1);
const DIAMOND = finish("#eef4fa", 0.05, 0.3, 0.3);
const STONES = [finish("#2747a8", 0.06, 0.1, 0.3), finish("#a3183c", 0.06, 0.1, 0.3), finish("#d9c7a0", 0.06, 0.2, 0.3), finish("#13754f", 0.06, 0.1, 0.3)] as const;

// Panel, bust and tray cloth. The order follows the case below, whose velvet the dresser picks by listing
// (midnight, bordeaux, greige, forest), and each bust reads against its own panel, light on dark or dark on light.
const CLOTHS = [
  { panel: silk("#cfc7ba"), bust: velvet("#1c2748"), tray: velvet("#26345c") },
  { panel: silk("#3b1722"), bust: velvet("#e2d8ca"), tray: velvet("#64293a") },
  { panel: silk("#3a302a"), bust: velvet("#d2c6b6"), tray: velvet("#6c6157") },
  { panel: silk("#d6cbb2"), bust: velvet("#173b2e"), tray: velvet("#2a5242") },
] as const;

const LID = 0.962, SHELF = 1.1;

interface Buffers { position: number[]; normal: number[]; color: number[]; finish: number[]; index: number[] }
const buffers = (): Buffers => ({ position: [], normal: [], color: [], finish: [], index: [] });
const unit = (x: number, y: number, z: number): V3 => { const l = Math.hypot(x, y, z); return [x / l, y / l, z / l]; };
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const minus = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** One elliptical section of a turned form: height, half depth (x), half width (z) and how far its centre leans in x. */
type Section = readonly [y: number, rx: number, rz: number, cx: number];

/** Primitives in one bay's frame [dx toward the shopper, height above the floor, dz along the bay]. */
function kitFor(bay: TobuJewelBay, y: number, solid: Buffers, clear: Buffers) {
  const facing = bay.facing < 0 ? -1 : 1;
  const vertex = (b: Buffers, p: V3, n: V3, f: Finish, shade = 1, alpha?: number) => {
    b.position.push(bay.x + facing * p[0], y + p[1], bay.z + p[2]);
    b.normal.push(facing * n[0], n[1], n[2]);
    b.color.push(f.rgb[0] * shade, f.rgb[1] * shade, f.rgb[2] * shade);
    if (alpha === undefined) b.finish.push(f.rough, f.metal, f.lift);
    else b.color.push(alpha);
    return b.position.length / 3 - 1;
  };
  const read = (list: number[], i: number): V3 => [list[i * 3]!, list[i * 3 + 1]!, list[i * 3 + 2]!];
  /** Winds each triangle to its shading normals, so a mirrored bay (facing −1) needs no second path. */
  const tri = (b: Buffers, i: number, j: number, k: number) => {
    const o = read(b.position, i), g = cross(minus(read(b.position, j), o), minus(read(b.position, k), o));
    const side = dot(g, read(b.normal, i)) + dot(g, read(b.normal, j)) + dot(g, read(b.normal, k));
    if (side >= 0) b.index.push(i, j, k); else b.index.push(i, k, j);
  };
  const quad = (b: Buffers, i: number, j: number, k: number, l: number) => { tri(b, i, j, k); tri(b, i, k, l); };
  /** A flat facet turned away from `inside`. */
  const facet = (f: Finish, inside: V3, a: V3, c: V3, d: V3) => {
    let n = unit(...cross(minus(c, a), minus(d, a)));
    if (dot(n, minus(a, inside)) < 0) n = [-n[0], -n[1], -n[2]];
    tri(solid, vertex(solid, a, n, f), vertex(solid, c, n, f), vertex(solid, d, n, f));
  };
  const faces = (b: Buffers, dx: number, base: number, dz: number, w: number, h: number, d: number, f: Finish, alpha?: number) => {
    const x0 = dx - w / 2, x1 = dx + w / 2, z0 = dz - d / 2, z1 = dz + d / 2, y1 = base + h;
    const face = (n: V3, ...corners: [V3, V3, V3, V3]) => {
      const [p, q, r, s] = corners.map(c => vertex(b, c, n, f, 1, alpha)) as [number, number, number, number];
      quad(b, p, q, r, s);
    };
    face([0, 1, 0], [x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0]);
    face([1, 0, 0], [x1, base, z0], [x1, y1, z0], [x1, y1, z1], [x1, base, z1]);
    face([-1, 0, 0], [x0, base, z0], [x0, y1, z0], [x0, y1, z1], [x0, base, z1]);
    face([0, 0, 1], [x0, base, z1], [x0, y1, z1], [x1, y1, z1], [x1, base, z1]);
    face([0, 0, -1], [x0, base, z0], [x0, y1, z0], [x1, y1, z0], [x1, base, z0]);
  };
  return {
    /** Box standing on `base`, w deep, d along the bay, no bottom face. 10 triangles. */
    box: (dx: number, base: number, dz: number, w: number, h: number, d: number, f: Finish) => faces(solid, dx, base, dz, w, h, d, f),
    glass: (dx: number, base: number, dz: number, w: number, h: number, d: number) => faces(clear, dx, base, dz, w, h, d, GLASS, 0.07),
    /** A soft dark ellipse just over a surface, solid in the middle and gone at its rim. 10 triangles. */
    contact(dx: number, on: number, dz: number, rx: number, rz: number) {
      const h = on + 0.0008, up: V3 = [0, 1, 0], centre = vertex(clear, [dx, h, dz], up, SHADE, 1, 0.5);
      const rim = Array.from({ length: 10 }, (_, i) => {
        const a = i / 10 * Math.PI * 2;
        return vertex(clear, [dx + rx * Math.cos(a), h, dz + rz * Math.sin(a)], up, SHADE, 1, 0);
      });
      rim.forEach((r, i) => tri(clear, centre, r, rim[(i + 1) % 10]!));
    },
    /** A smooth turned form through its sections, darker at the foot, closed on top. */
    loft(dx: number, base: number, dz: number, sections: readonly Section[], seg: number, f: Finish) {
      const mean = (i: number) => { const s = sections[Math.max(0, Math.min(sections.length - 1, i))]!; return { y: s[0], r: (s[1] + s[2]) / 2 }; };
      const ring = ([h, rx, rz, cx]: Section, normal: (cos: number, sin: number) => V3, shade: number) =>
        Array.from({ length: seg }, (_, k) => {
          const a = k / seg * Math.PI * 2, cos = Math.cos(a), sin = Math.sin(a);
          return vertex(solid, [dx + cx + rx * cos, base + h, dz + rz * sin], normal(cos, sin), f, shade);
        });
      const rings = sections.map((s, i) => {
        const a = mean(i - 1), b = mean(i + 1), slope = (a.r - b.r) / (b.y - a.y);
        return ring(s, (cos, sin) => { const [nx, , nz] = unit(cos / s[1], 0, sin / s[2]); return unit(nx, slope, nz); }, i ? 1 : 0.55);
      });
      for (let i = 1; i < rings.length; i++) for (let k = 0; k < seg; k++) {
        const n = (k + 1) % seg;
        quad(solid, rings[i - 1]![k]!, rings[i]![k]!, rings[i]![n]!, rings[i - 1]![n]!);
      }
      const top = sections.at(-1)!, cap = ring(top, () => [0, 1, 0], 1);
      const centre = vertex(solid, [dx + top[3], base + top[0], dz], [0, 1, 0], f);
      cap.forEach((c, k) => tri(solid, centre, c, cap[(k + 1) % seg]!));
    },
    /** A round bar through `points`; `ref` is any direction the path never runs along (a ring's own axis). */
    tube(points: readonly V3[], r: number, sides: number, ref: V3, f: Finish, closed = false, capped = false) {
      const n = points.length;
      const rings = points.map((p, i) => {
        const a = points[closed ? (i + n - 1) % n : Math.max(0, i - 1)]!, b = points[closed ? (i + 1) % n : Math.min(n - 1, i + 1)]!;
        const u = unit(...cross(minus(b, a), ref)), v = unit(...cross(minus(b, a), u));
        return Array.from({ length: sides }, (_, k) => {
          const t = k / sides * Math.PI * 2, c = Math.cos(t), s = Math.sin(t);
          const d: V3 = [u[0] * c + v[0] * s, u[1] * c + v[1] * s, u[2] * c + v[2] * s];
          return vertex(solid, [p[0] + d[0] * r, p[1] + d[1] * r, p[2] + d[2] * r], d, f);
        });
      });
      for (let i = closed ? 0 : 1; i < n; i++) for (let k = 0; k < sides; k++) {
        const from = rings[(i + n - 1) % n]!, to = rings[i]!, m = (k + 1) % sides;
        quad(solid, from[k]!, to[k]!, to[m]!, from[m]!);
      }
      if (capped) for (const [end, next] of [[0, 1], [n - 1, n - 2]] as const) {
        const out = unit(...minus(points[end]!, points[next]!)), centre = vertex(solid, points[end]!, out, f);
        const rim = rings[end]!.map(i => {
          const p = read(solid.position, i);
          return vertex(solid, [(p[0] - bay.x) * facing, p[1] - y, p[2] - bay.z], out, f);
        });
        rim.forEach((c, k) => tri(solid, centre, c, rim[(k + 1) % sides]!));
      }
    },
    /** A small round bead. 20 triangles. */
    bead(p: V3, r: number, f: Finish) {
      const at = (lat: number, k: number) => {
        const a = (k + (lat > 0 ? 0.5 : 0)) / 5 * Math.PI * 2, d: V3 = [Math.cos(lat) * Math.cos(a), Math.sin(lat), Math.cos(lat) * Math.sin(a)];
        return vertex(solid, [p[0] + d[0] * r, p[1] + d[1] * r, p[2] + d[2] * r], d, f);
      };
      const low = [0, 1, 2, 3, 4].map(k => at(-0.46, k)), high = [0, 1, 2, 3, 4].map(k => at(0.46, k));
      const south = at(-Math.PI / 2, 0), north = at(Math.PI / 2, 0);
      for (let k = 0; k < 5; k++) {
        const n = (k + 1) % 5;
        tri(solid, south, low[k]!, low[n]!); tri(solid, low[k]!, high[k]!, low[n]!);
        tri(solid, high[k]!, high[n]!, low[n]!); tri(solid, north, high[k]!, high[n]!);
      }
    },
    /** A cut stone, its table toward the shopper ("x") or up ("y"): 13 facets, 18 with the pavilion behind them. */
    gem(p: V3, r: number, axis: "x" | "y", f: Finish, pavilion = false) {
      const at = (k: number, rad: number, along: number): V3 => {
        const a = k / 5 * Math.PI * 2, c = Math.cos(a) * rad, s = Math.sin(a) * rad;
        return axis === "x" ? [p[0] + along, p[1] + c, p[2] + s] : [p[0] + c, p[1] + along, p[2] + s];
      };
      const table = [0, 1, 2, 3, 4].map(k => at(k, r * 0.56, r * 0.42)), girdle = [0, 1, 2, 3, 4].map(k => at(k, r, 0));
      const inside = at(0, 0, -r * 0.1), point = at(0, 0, -r * 0.85);
      for (let k = 0; k < 5; k++) {
        const n = (k + 1) % 5;
        facet(f, inside, girdle[k]!, table[k]!, girdle[n]!); facet(f, inside, table[k]!, table[n]!, girdle[n]!);
        if (pavilion) facet(f, inside, girdle[k]!, girdle[n]!, point);
        if (k > 0 && k < 4) facet(f, inside, table[0]!, table[k]!, table[k + 1]!);
      }
    },
    /** A half-round velvet roll lying along the bay. 18 triangles. */
    roll(dx: number, base: number, dz: number, r: number, length: number, f: Finish) {
      const arc = Array.from({ length: 6 }, (_, k) => k / 5 * Math.PI), ends = [dz - length / 2, dz + length / 2] as const;
      const line = (z: number, normal: (c: number, s: number) => V3, shade: (s: number) => number) =>
        arc.map(a => vertex(solid, [dx + r * Math.cos(a), base + r * Math.sin(a), z], normal(Math.cos(a), Math.sin(a)), f, shade(Math.sin(a))));
      // The slots between neighbouring rolls fall into shade.
      const [near, far] = ends.map(z => line(z, (c, s) => [c, s, 0], s => 0.4 + 0.6 * s)) as [number[], number[]];
      for (let k = 0; k < 5; k++) quad(solid, near[k]!, near[k + 1]!, far[k + 1]!, far[k]!);
      ends.forEach((z, i) => {
        const end = line(z, () => [0, 0, i ? 1 : -1], () => 1);
        for (let k = 1; k < 5; k++) tri(solid, end[0]!, end[k]!, end[k + 1]!);
      });
    },
    /** A band of metal between two paths on a bust, facing the way of `normals`. */
    band(upper: readonly V3[], lower: readonly V3[], normals: readonly V3[], f: Finish) {
      const [a, b] = [upper, lower].map(path => path.map((p, i) => vertex(solid, p, normals[i]!, f))) as [number[], number[]];
      for (let i = 1; i < a.length; i++) quad(solid, a[i - 1]!, a[i]!, b[i]!, b[i - 1]!);
    },
  };
}
type Kit = ReturnType<typeof kitFor>;
const GLASS = finish("#dfe9ea", 0, 0, 0), SHADE = finish("#000000", 1, 0, 0);

// Busts --------------------------------------------------------------------------------------------------------

/** A bust's sections, and the heights a necklace leaves the neck at and falls to. */
interface Form { sections: readonly Section[]; from: number; to: number }
const SHOULDERED: Form = { from: 0.2, to: 0.112, sections: [
  [0, 0.04, 0.062, 0], [0.045, 0.052, 0.088, 0.002], [0.105, 0.056, 0.104, 0.004], [0.15, 0.046, 0.098, 0],
  [0.178, 0.036, 0.068, -0.004], [0.205, 0.031, 0.043, -0.008], [0.262, 0.029, 0.038, -0.014],
] };
const SLENDER: Form = { from: 0.155, to: 0.07, sections: [
  [0, 0.036, 0.056, 0], [0.028, 0.044, 0.076, 0.002], [0.085, 0.038, 0.068, 0.002], [0.118, 0.028, 0.042, -0.002],
  [0.21, 0.026, 0.034, -0.008], [0.262, 0.024, 0.031, -0.012],
] };
type Necklace = "pendant" | "pearls" | "collar";

/** The bust's half depth, half width and lean at a height. */
function section({ sections }: Form, h: number): V3 {
  const i = Math.max(1, sections.findIndex(s => s[0] >= h)), a = sections[i - 1]!, b = sections[i]!, k = (h - a[0]) / (b[0] - a[0]);
  return [a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k, a[3] + (b[3] - a[3]) * k];
}

/** The bust's own surface at a height and a distance along the bay, on the shopper side. */
function skin(form: Form, h: number, z: number): { p: V3; n: V3 } {
  const [rx, rz, cx] = section(form, h);
  const u = z / rz, c = Math.sqrt(1 - u * u);
  return { p: [cx + rx * c, h, z], n: unit(c / rx, 0, u / rz) };
}

function bust(k: Kit, dx: number, base: number, dz: number, scale: number, form: Form, necklace: Necklace, cloth: Finish, metal: Finish, stone: Finish) {
  const scaled: Form = { from: form.from * scale, to: form.to * scale,
    sections: form.sections.map(([h, rx, rz, cx]) => [h * scale, rx * scale, rz * scale, cx * scale] as const) };
  k.contact(dx, base, dz, 0.068 * scale, 0.105 * scale);
  k.loft(dx, base, dz, scaled.sections, 12, cloth);
  // A necklace path: t runs −1..1 from one side of the neck to the other, lowest at the front.
  const side = 0.95 * section(scaled, scaled.from)[1];
  const on = (t: number, low: number, off: number, drop = 0): V3 => {
    const { p, n } = skin(scaled, low + (scaled.from - low) * Math.abs(t) ** 1.7 - drop, side * t);
    return [dx + p[0] + n[0] * off, base + p[1], dz + p[2] + n[2] * off];
  };
  const steps = Array.from({ length: 13 }, (_, i) => i / 6 - 1);
  if (necklace === "pendant") {
    k.tube(steps.map(t => on(t, scaled.to, 0.0035)), 0.0018, 3, [1, 0, 0], metal);
    const p = on(0, scaled.to, 0.006), r = 0.0125, hang: V3 = [p[0], p[1] - r - 0.004, p[2]];
    const halo = Array.from({ length: 6 }, (_, i): V3 => [hang[0], hang[1] + r * Math.cos(i * Math.PI / 3), hang[2] + r * Math.sin(i * Math.PI / 3)]);
    k.tube(halo, 0.0026, 3, [1, 0, 0], metal, true);
    k.gem(hang, 0.0105, "x", stone);
  } else if (necklace === "pearls") {
    // Beads spaced evenly along the path, just touching.
    const fine = Array.from({ length: 61 }, (_, i) => i / 30 - 1), path = fine.map(t => on(t, scaled.to, 0.007));
    const run = [0];
    for (let i = 1; i < path.length; i++) run.push(run[i - 1]! + Math.hypot(...minus(path[i]!, path[i - 1]!)));
    const gap = run.at(-1)! / 12;
    for (let i = 0; i < 13; i++) k.bead(path[Math.max(0, run.findIndex(d => d >= i * gap - 1e-6))]!, Math.min(0.0098, gap * 0.5), PEARL);
  } else {
    const normals = steps.map(t => skin(scaled, scaled.to + (scaled.from - scaled.to) * Math.abs(t) ** 1.7, side * t).n);
    const low = scaled.to + 0.022;
    k.band(steps.map(t => on(t, low, 0.004)), steps.map(t => on(t, low, 0.004, 0.007 + 0.024 * (1 - t * t))), normals, metal);
    for (let i = 0; i < 7; i++) {
      const t = (i - 3) * 0.24, w = 1 - t * t;
      k.gem(on(t, low, 0.005, (0.007 + 0.024 * w) / 2), 0.0045 + 0.004 * w, "x", i % 2 ? DIAMOND : stone);
    }
  }
}

// Counter pieces ------------------------------------------------------------------------------------------------
// Every opaque top stands more than 5 cm above the case's 0.95 m line: the store preview's goods planner
// (storeInteriorGoods.ts scanCounterTops) then never reads one as bare counter and sets nothing of its own on it.

const circle = (n: number, r: number, at: (c: number, s: number) => V3) =>
  Array.from({ length: n }, (_, i) => at(r * Math.cos(i / n * Math.PI * 2), r * Math.sin(i / n * Math.PI * 2)));

/** A brushed tray of three velvet rolls with four rings standing in the two slots between them. */
function ringTray(k: Kit, dx: number, dz: number, cloth: Finish, metal: Finish, stone: Finish) {
  k.contact(dx, LID, dz, 0.17, 0.28);
  k.box(dx, LID, dz, 0.22, 0.05, 0.44, CHAMPAGNE);
  k.box(dx, 1.012, dz, 0.208, 0.012, 0.428, cloth);
  for (const row of [-1, 0, 1]) k.roll(dx + row * 0.062, 1.024, dz, 0.03, 0.4, cloth);
  for (const [i, row] of [-1, 1, -1, 1].entries()) {
    const x = dx + row * 0.031, z = dz + (i - 1.5) * 0.092, h = 1.055, r = 0.0145;
    const arc = Array.from({ length: 6 }, (_, j): V3 => { const a = -0.35 + j / 5 * (Math.PI + 0.7); return [x, h + r * Math.sin(a), z + r * Math.cos(a)]; });
    k.tube(arc, 0.002, 3, [1, 0, 0], metal);
    k.gem([x, h + r + 0.004, z], 0.0075, "y", i % 3 ? stone : DIAMOND);
  }
}

/** A small glass case with its own lamp over one large stone on a velvet cone. */
function litCase(k: Kit, dx: number, dz: number, cloth: Finish, metal: Finish, stone: Finish) {
  const w = 0.22, foot = 1.007, h = 0.24, e = 0.006, edge = w / 2 - e / 2;
  k.contact(dx, LID, dz, 0.16, 0.16);
  k.box(dx, LID, dz, w, foot - LID, w, CHAMPAGNE);
  k.glass(dx, foot, dz, w - 0.004, h - 0.003, w - 0.004);
  for (const s of [-1, 1]) {
    for (const r of [-1, 1]) k.box(dx + s * edge, foot, dz + r * edge, e, h, e, CHAMPAGNE);
    k.box(dx + s * edge, foot + h, dz, e, e, w, CHAMPAGNE);
    k.box(dx, foot + h, dz + s * edge, w - 2 * e, e, e, CHAMPAGNE);
  }
  k.box(dx + edge - 0.008, foot + h - 0.009, dz, 0.006, 0.005, w - 0.03, LAMP);
  k.loft(dx, foot, dz, [[0, 0.046, 0.046, 0], [0.115, 0.012, 0.012, 0]], 10, cloth);
  // The band sits a little above half way up the cone; the solitaire stands on its tip.
  k.tube(circle(8, 0.028, (c, s) => [dx + c, foot + 0.075, dz + s]), 0.0032, 3, [0, 1, 0], metal, true);
  k.gem([dx + 0.031, foot + 0.075, dz], 0.009, "x", DIAMOND);
  k.gem([dx, foot + 0.133, dz], 0.021, "y", stone, true);
}

/** Two bangles hanging on a velvet bar. */
function bangleBar(k: Kit, dx: number, dz: number, cloth: Finish, metal: Finish) {
  const h = 1.165, R = 0.036, r = 0.003;
  k.contact(dx, LID, dz, 0.08, 0.1);
  k.loft(dx, LID, dz, [[0, 0.06, 0.075, 0], [0.05, 0.052, 0.066, 0]], 10, CHAMPAGNE);
  k.box(dx, 1.012, dz, 0.018, 0.145, 0.018, CHAMPAGNE);
  k.tube([[dx, h, dz - 0.13], [dx, h, dz + 0.13]], 0.022, 8, [0, 1, 0], cloth, false, true);
  for (const s of [-1, 1]) {
    // Each hangs from the bar's top, touching it with its inner face.
    k.tube(circle(10, R, (c, t) => [dx + t, h + 0.022 + r - R + c, dz + s * 0.065]), r, 3, [0, 0, 1], s < 0 ? metal : SILVER, true);
  }
}

/** An upright velvet board with two pairs of drop earrings. */
function earringBoard(k: Kit, dx: number, dz: number, cloth: Finish, stone: Finish) {
  k.contact(dx, LID, dz, 0.09, 0.18);
  k.box(dx, LID, dz, 0.1, 0.05, 0.27, CHAMPAGNE);
  k.box(dx - 0.01, 1.012, dz, 0.014, 0.17, 0.25, cloth);
  k.box(dx - 0.01, 1.182, dz, 0.018, 0.006, 0.254, CHAMPAGNE);
  for (const pair of [-0.062, 0.062]) for (const s of [-0.024, 0.024]) {
    k.gem([dx - 0.002, 1.135, dz + pair + s], 0.0085, "x", pair < 0 ? DIAMOND : stone);
    k.bead([dx + 0.006, 1.108, dz + pair + s], 0.0095, PEARL);
  }
}

/** One bay: the lid, the lit back panel and shelf, three busts and three counter pieces, arranged by its listing. */
function vignette(k: Kit, seed: number, listing: number) {
  const cloth = CLOTHS[listing % CLOTHS.length]!, stone = STONES[seed % STONES.length]!, metal = seed >>> 3 & 1 ? SILVER : GOLD;
  k.glass(-0.435, 0.954, 0, 1.19, LID - 0.954, 3.33);
  k.box(-1.399, 1, 0, 0.014, 0.88, 3.14, cloth.panel);
  for (const s of [-1, 1]) k.box(-1.393, 1, s * 1.585, 0.026, 0.88, 0.03, CHAMPAGNE);
  k.box(-1.389, 1.88, 0, 0.034, 0.025, 3.2, CHAMPAGNE);
  k.box(-1.378, 1.868, 0, 0.012, 0.012, 3.1, LAMP);
  k.box(-1.236, SHELF - 0.03, 0, 0.312, 0.03, 3.08, cloth.tray);
  k.box(-1.077, SHELF - 0.034, 0, 0.006, 0.036, 3.08, CHAMPAGNE);

  const necklaces: Necklace[] = ["pendant", "pearls", "collar"], slender = (seed >>> 5) % 3, raised = seed >>> 7 & 1 ? 0 : 2;
  for (let i = 0; i < 3; i++) {
    const dz = (i - 1) * 1.08, lift = i === 1 ? 0.15 : i === raised ? 0.07 : 0;
    if (lift) k.box(-1.235, SHELF, dz, 0.24, lift, 0.38, cloth.tray);
    bust(k, -1.235, SHELF + lift, dz, i === 1 ? 1.3 : 1.18, i === slender ? SLENDER : SHOULDERED, necklaces[(i + seed) % 3]!, cloth.bust, metal,
      i === 1 ? stone : DIAMOND);
  }

  const outer = seed >>> 9 & 1 ? 1 : -1, spots = [-0.54, 0.54, outer * 1.28];
  const spot = (i: number) => spots[(i + (seed >>> 11)) % 3]!;
  ringTray(k, -0.24, spot(0), cloth.tray, metal, stone);
  litCase(k, -0.34, spot(1), cloth.tray, metal, stone);
  if (seed >>> 4 & 1) bangleBar(k, -0.3, spot(2), cloth.tray, metal);
  else earringBoard(k, -0.3, spot(2), cloth.tray, stone);
}

// Batch ---------------------------------------------------------------------------------------------------------

type Range = [first: number, count: number];
export interface TobuJewelBatch {
  solid: Buffers; clear: Buffers;
  /** One entry per dressed bay: its triangles over both draws and its vertex ranges in each. */
  bays: { bay: TobuJewelBay; triangles: number; solid: Range; clear: Range }[];
}

/**
 * The floor's vignettes as plain buffers in the renderer frame. Deterministic: a bay's arrangement comes from its
 * listing's sourced name and its cloth from the listing number, as the case below it does.
 */
export function tobuJewelBatch(tenants: readonly Tenant[], y: number, counters: readonly TobuJewelBay[]): TobuJewelBatch | null {
  const solid = buffers(), clear = buffers(), bays: TobuJewelBatch["bays"] = [];
  for (const bay of counters) {
    if (bay.kind !== "accessories" || bay.listing === undefined || bay.showcaseWidth !== 4) continue;
    const tenant = tenants[bay.listing];
    if (!tenant || !tobuJewelCategory(tenant.category)) continue;
    const s = solid.position.length / 3, c = clear.position.length / 3, before = solid.index.length + clear.index.length;
    vignette(kitFor(bay, y, solid, clear), foodSeed(tenant.ja), bay.listing);
    bays.push({ bay, triangles: (solid.index.length + clear.index.length - before) / 3,
      solid: [s, solid.position.length / 3 - s], clear: [c, clear.position.length / 3 - c] });
  }
  return bays.length ? { solid, clear, bays } : null;
}

function solidMaterial(THREE: typeof T, envMap: T.Texture | null) {
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, envMap, envMapIntensity: 0.95, fog: false });
  material.name = "tobu-jewels";
  material.onBeforeCompile = shader => {
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec3 jewelFinish;\nvarying vec3 vJewel;\nvarying float vJewelUp;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\n\tvJewel = jewelFinish;\n\tvJewelUp = position.y;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vJewel;\nvarying float vJewelUp;")
      // Brushed fittings carry fine level lines that fade out before they fall under a pixel.
      .replace("#include <roughnessmap_fragment>", `float roughnessFactor = vJewel.x;
	float jewelLine = fract(vJewelUp) * 1100.;
	if (vJewel.y > .9 && vJewel.x > .28) roughnessFactor += .1 * sin(jewelLine) * (1. - smoothstep(.6, 2.2, fwidth(vJewelUp) * 1100.));`)
      .replace("#include <metalnessmap_fragment>", "float metalnessFactor = vJewel.y;")
      // Display light, and the pale nap velvet shows where it turns away.
      .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
	totalEmissiveRadiance += diffuseColor.rgb * vJewel.z;
	if (vJewel.x > .9) totalEmissiveRadiance += mix(diffuseColor.rgb, vec3(.9, .82, .72), .3) * .3 * pow(1. - abs(dot(normal, normalize(vViewPosition))), 2.5);`);
  };
  material.customProgramCacheKey = () => "tobu-jewels";
  return material;
}

function clearMaterial(THREE: typeof T, envMap: T.Texture | null) {
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.06, metalness: 0, envMap, envMapIntensity: 1.2,
    transparent: true, depthWrite: false, fog: false });
  material.name = "tobu-jewels-glass";
  material.onBeforeCompile = shader => {
    // Contact shadows are the black vertices: plain black. Glass thickens where it reflects or turns away.
    shader.fragmentShader = shader.fragmentShader.replace("#include <opaque_fragment>", `float jewelPane = step(.2, vColor.g);
	outgoingLight *= jewelPane;
	diffuseColor.a = min(.75, diffuseColor.a + jewelPane * (.26 * pow(1. - abs(dot(normal, normalize(vViewPosition))), 3.) + .4 * dot(totalSpecular, vec3(.333))));
	#include <opaque_fragment>`);
  };
  material.customProgramCacheKey = () => "tobu-jewels-glass";
  return material;
}

/** The floor's two meshes (opaque, then glass), or none when no bay is dressed. The caller owns geometry and materials. */
export function buildTobuJewels(
  THREE: typeof T, level: string, tenants: readonly Tenant[], y: number, counters: readonly TobuJewelBay[], envMap: T.Texture | null = null,
) {
  const batch = tobuJewelBatch(tenants, y, counters);
  if (!batch) return [];
  const mesh = (b: Buffers, name: string, material: T.MeshStandardMaterial) => {
    const geometry = new THREE.BufferGeometry(), vertices = b.position.length / 3;
    geometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array(b.position), 3));
    geometry.setAttribute("normal", new THREE.BufferAttribute(new Float32Array(b.normal), 3));
    geometry.setAttribute("color", new THREE.BufferAttribute(new Float32Array(b.color), b.color.length / vertices));
    if (b.finish.length) geometry.setAttribute("jewelFinish", new THREE.BufferAttribute(new Float32Array(b.finish), 3));
    geometry.setIndex(new THREE.BufferAttribute(vertices > 65535 ? new Uint32Array(b.index) : new Uint16Array(b.index), 1));
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    const out = new THREE.Mesh(geometry, material);
    out.name = name;
    return out;
  };
  const solid = mesh(batch.solid, `tobu-jewels-${level}`, solidMaterial(THREE, envMap));
  const glass = mesh(batch.clear, `tobu-jewels-glass-${level}`, clearMaterial(THREE, envMap));
  // For inspection and tests: the floor's spend over both draws, and which bays it dresses.
  solid.userData.tobuJewels = { triangles: (batch.solid.index.length + batch.clear.index.length) / 3,
    bays: batch.bays.map(({ bay }) => ({ x: bay.x, z: bay.z, facing: bay.facing < 0 ? -1 : 1, listing: bay.listing! })) };
  return [solid, glass];
}
