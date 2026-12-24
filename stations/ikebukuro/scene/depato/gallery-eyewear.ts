// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
// 2026-12-23 JST. Illustrative eyewear for the upper galleries' optician bays, in place of frontage-display.ts's
// fallback bags: five frames on stands on each of the portal's two shelves. Generic silhouettes, no brand or product.
// The frames are about 1.6 times life size so that a rim still reads from the 3.46 m visitor viewpoint.
import type * as T from "three";

/** u along the shelf, v up, w toward the shopper: right-handed, so both facings are plain rotations. */
type V = readonly [u: number, v: number, w: number];
type Outline = readonly (readonly [u: number, v: number])[];
type Style = {
  /** Lens half width, then the rim's half width (face on) and half depth. */
  a: number; rim: number; depth: number;
  outline: Outline; tones: readonly string[]; tint?: readonly [top: string, bottom: string];
};

// Tops of the 0.065 m shelves that frontage-display.ts centres at 0.62 and 1.26 m; they span dx -1.29 to -0.59.
const SHELF_TOPS = [0.6525, 1.2925];
const RISER = { height: 0.05, half: 1.6, back: -1.2, front: -0.65, tone: "#efe9de" };
const STAND = "#bdb6aa", CONTACT = "#b3a999";
const FRONT = -0.76, PITCH = 0.62, YAW = 0.42, POST = -0.09;
const SEGMENTS = 16;

// A superellipse whose upper and lower halves have their own exponent (2 = round, higher = squarer).
// Points start half a step off the axis, so point k mirrors point n - 1 - k across it.
function outline(a: number, b: number, upper: number, lower: number, taper = 0, n = SEGMENTS): Outline {
  return Array.from({ length: n }, (_, k) => {
    const angle = (k + 0.5) / n * Math.PI * 2, c = Math.cos(angle), s = Math.sin(angle), power = 2 / (s > 0 ? upper : lower);
    const v = Math.sign(s) * Math.abs(s) ** power;
    return [a * Math.sign(c) * Math.abs(c) ** power * (1 + taper * v), b * v] as const;
  });
}

const ROUND: Style = { a: 0.042, rim: 0.0032, depth: 0.0035, outline: outline(0.042, 0.042, 2, 2),
  tones: ["#7d5a22", "#2a2c33", "#6b2b33"] };
const D_FRAME: Style = { a: 0.045, rim: 0.005, depth: 0.005, outline: outline(0.045, 0.036, 4, 2, 0.04),
  tones: ["#1f1d1e", "#70401f", "#23405c"] };
const SUN: Style = { a: 0.048, rim: 0.006, depth: 0.006, outline: outline(0.048, 0.04, 3.6, 2.3, 0.08),
  tones: ["#1c1b1d", "#5a3219"], tint: ["#26262a", "#74604f"] };
const SHELVES = [[SUN, ROUND, D_FRAME, ROUND, SUN], [ROUND, D_FRAME, SUN, ROUND, D_FRAME]];
const BASE = outline(0.042, 0.042, 2, 2, 0, 10), SHADOW = outline(0.06, 0.06, 2, 2, 0, 10);

/** One static mesh with the eyewear of every bay passed in; `y` is the floor and `bays` are frontage points. */
export function galleryEyewear(
  THREE: typeof T, y: number, bays: readonly { x: number; z: number; facing: number }[],
): T.Mesh<T.BufferGeometry, T.MeshStandardMaterial> {
  const position: number[] = [], normal: number[] = [], color: number[] = [], index: number[] = [];
  const palette = new Map<string, T.Color>();
  const paint = (hex: string) => palette.get(hex) ?? palette.set(hex, new THREE.Color(hex)).get(hex)!;
  const e1 = new THREE.Vector3(), e2 = new THREE.Vector3(), flat = new THREE.Vector3();
  const cross = (a: V, b: V): V => {
    e1.set(...a).cross(e2.set(...b)).normalize();
    return [e1.x, e1.y, e1.z];
  };

  for (const bay of bays) {
    // Draws in a frame at (u0, v0, w0) on this bay, turned about the vertical.
    const pen = (u0: number, v0: number, w0: number, yaw = 0) => {
      const cos = Math.cos(yaw), sin = Math.sin(yaw);
      const turn = ([u, v, w]: V): V => [bay.facing * (w * cos - u * sin), v, -bay.facing * (u * cos + w * sin)];
      const origin: V = [bay.x + bay.facing * w0, y + v0, bay.z - bay.facing * u0];

      /** A planar quad wound to face `out`, flat shaded unless each corner brings its own normal. */
      const quad = (corners: readonly [V, V, V, V], out: V, tones: string | readonly string[], normals?: readonly V[]) => {
        const [a, b, c] = corners;
        flat.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]).cross(e2.set(c[0] - a[0], c[1] - a[1], c[2] - a[2])).normalize();
        const flip = flat.dot(e2.set(...out)) < 0;
        if (flip) flat.negate();
        const face: V = [flat.x, flat.y, flat.z], first = position.length / 3;
        for (const k of flip ? [0, 3, 2, 1] : [0, 1, 2, 3]) {
          const p = turn(corners[k]!), tone = paint(typeof tones === "string" ? tones : tones[k]!);
          position.push(origin[0] + p[0], origin[1] + p[1], origin[2] + p[2]);
          normal.push(...turn(normals?.[k] ?? face));
          color.push(tone.r, tone.g, tone.b);
        }
        index.push(first, first + 1, first + 2, first, first + 2, first + 3);
      };

      /** One continuous bar along a path, `thick` half wide along `axis` and `tall` half high across it. */
      const sweep = (path: readonly V[], axis: V, thick: number, tall: number, tone: string, caps = true) => {
        const rings = path.map((p, i) => {
          const from = path[Math.max(0, i - 1)]!, to = path[Math.min(path.length - 1, i + 1)]!;
          const side = cross([to[0] - from[0], to[1] - from[1], to[2] - from[2]], axis);
          const at = (s: number, t: number): V => [
            p[0] + axis[0] * thick * s + side[0] * tall * t,
            p[1] + axis[1] * thick * s + side[1] * tall * t,
            p[2] + axis[2] * thick * s + side[2] * tall * t];
          return { side, corners: [at(1, 1), at(1, -1), at(-1, -1), at(-1, 1)] as const };
        });
        const minus = ([u, v, w]: V): V => [-u, -v, -w];
        for (let i = 0; i + 1 < rings.length; i++) {
          const { side, corners: a } = rings[i]!, b = rings[i + 1]!.corners;
          for (const [j, out] of [axis, minus(side), minus(axis), side].entries()) {
            const k = (j + 1) % 4;
            quad([a[j]!, a[k]!, b[k]!, b[j]!], out, tone);
          }
        }
        if (!caps) return;
        const start = cross(axis, rings[0]!.side), end = cross(axis, rings.at(-1)!.side);
        quad(rings[0]!.corners, minus(start), tone);
        quad(rings.at(-1)!.corners, end, tone);
      };

      /** Fills a mirrored outline with strips across its axis. */
      const fill = (points: Outline, place: (p: readonly [number, number]) => V, out: V, tone: (v: number) => string) => {
        const n = points.length;
        for (let k = 0; k + 1 < n / 2; k++) {
          const at = [points[k]!, points[k + 1]!, points[n - 2 - k]!, points[n - 1 - k]!] as const;
          quad([place(at[0]), place(at[1]), place(at[2]), place(at[3])], out, at.map(p => tone(p[1])));
        }
      };
      return { quad, sweep, fill };
    };

    SHELF_TOPS.forEach((shelf, row) => {
      const { half, back, front, height, tone } = RISER, top = shelf + height;
      const riser = pen(0, 0, 0);
      riser.quad([[-half, top, back], [-half, top, front], [half, top, front], [half, top, back]], [0, 1, 0], tone);
      for (const [w, out] of [[front, 1], [back, -1]] as const) {
        riser.quad([[-half, shelf, w], [half, shelf, w], [half, top, w], [-half, top, w]], [0, 0, out], tone);
      }
      for (const side of [-1, 1]) {
        const u = side * half;
        riser.quad([[u, shelf, back], [u, shelf, front], [u, top, front], [u, top, back]], [side, 0, 0], tone);
      }

      SHELVES[row]!.forEach((style, k) => {
        const { a, rim, depth, tint } = style, points = style.outline, n = points.length;
        const { quad, sweep, fill } = pen((k - 2) * PITCH, top, FRONT, k % 2 ? YAW : -YAW);
        const frame = style.tones[(k + row) % style.tones.length]!;
        const centre = a + 0.015, middle = k % 2 ? 0.19 : 0.15;

        const normals = points.map((_, i): V => {
          const p = points[(i + n - 1) % n]!, q = points[(i + 1) % n]!;
          const du = q[0] - p[0], dv = q[1] - p[1], length = Math.hypot(du, dv);
          return [dv / length, -du / length, 0];
        });
        for (const lens of [-centre, centre]) {
          const at = (i: number, offset: number, w: number): V =>
            [lens + points[i]![0] + normals[i]![0] * offset, middle + points[i]![1] + normals[i]![1] * offset, w];
          for (let i = 0; i < n; i++) {
            const j = (i + 1) % n;
            for (const face of [1, -1]) {
              quad([at(i, -rim, face * depth), at(i, rim, face * depth), at(j, rim, face * depth), at(j, -rim, face * depth)], [0, 0, face], frame);
              const around = [normals[i]!, normals[i]!, normals[j]!, normals[j]!].map(([u, v]): V => [face * u, face * v, 0]);
              quad([at(i, face * rim, depth), at(i, face * rim, -depth), at(j, face * rim, -depth), at(j, face * rim, depth)], around[0]!, frame, around);
            }
          }
          if (tint) for (const face of [1, -1]) {
            fill(points, ([u, v]) => [lens + u, middle + v, face * 0.0015], [0, 0, face], v => tint[v > 0 ? 0 : 1]);
          }
        }

        // The bridge and both hinges start on the rim's own centre line, in the upper half of the lens.
        const [hingeU, joint] = points[1]!, gap = centre + points[n / 2 - 2]![0], hinge = centre + hingeU;
        const saddle = middle + joint, arch = saddle + 0.009;
        sweep([[-gap, saddle, 0], [-gap * 0.45, arch, 0], [gap * 0.45, arch, 0], [gap, saddle, 0]], [0, 0, 1], depth * 0.8, rim * 0.9, frame, false);
        for (const side of [-1, 1]) {
          const u = side * (hinge + 0.014);
          sweep([[side * hinge, saddle, 0], [u, saddle, -0.014], [u, saddle, -0.16], [u - side * 0.004, saddle - 0.03, -0.21]],
            [1, 0, 0], 0.0025, 0.005, frame);
        }

        // The stand carries the bridge on a forward nose and both temples on a thin rest.
        const neck = arch - rim * 0.9 - 0.0035;
        fill(SHADOW, ([u, v]) => [u, 0.0015, POST + v], [0, 1, 0], () => CONTACT);
        fill(BASE, ([u, v]) => [u, 0.012, POST + v], [0, 1, 0], () => STAND);
        BASE.forEach(([u, v], i) => {
          const [s, t] = BASE[(i + 1) % BASE.length]!;
          quad([[u, 0, POST + v], [s, 0, POST + t], [s, 0.012, POST + t], [u, 0.012, POST + v]], [u + s, 0, v + t], STAND);
        });
        sweep([[0, 0.01, POST], [0, neck, POST], [0, neck, 0.001]], [1, 0, 0], 0.004, 0.004, STAND);
        sweep([[-hinge - 0.02, saddle - 0.0075, POST], [hinge + 0.02, saddle - 0.0075, POST]], [0, 1, 0], 0.0025, 0.0025, STAND);
      });
    });
  }

  const geometry: T.BufferGeometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normal, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(color, 3));
  geometry.setIndex(index);
  geometry.computeBoundingSphere();
  const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0 }));
  mesh.name = "gallery-eyewear";
  return mesh;
}
