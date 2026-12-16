// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import type { EnuXY } from "./exit32_mouth.ts";

// PLATEAU 53394576_ubld_6697_op.gml, plateau-ubld-13116, SHA-256
// 38f17964f0f6e2a41534aad8f6f5c83a3b083bc1d035946442fb52b1c901ac09.
// Read 2026-12-17 JST. ubld_6115731d-c05d-42eb-89c2-4fcc1b7a332e_room1:
// inner from the two ClosureSurface faces, outer from the ClosureSurface_1
// 100 mm surround. Corners 0–1 bound the upper EF_35 tread, 2–3 the rear
// InteriorWallSurface above the flight. Coordinates are E,N in metres, heights
// T.P. The horizontal closure proves no street door, landing or way through.
type Ring = readonly [EnuXY, EnuXY, EnuXY, EnuXY];
type Kiosk = {
  id: "x11" | "x15" | "x17" | "x26";
  edgeId: string;
  inner: Ring;
  outer: Ring;
  top: number;
  lowerCeiling: number;
  outward: EnuXY;
};

function kiosk(k: Omit<Kiosk, "outward">): Kiosk {
  const [a, b, c, d] = k.inner;
  const x = a[0] + b[0] - c[0] - d[0], y = a[1] + b[1] - c[1] - d[1];
  const length = Math.hypot(x, y);
  return { ...k, outward: [x / length, y / length] };
}

export const EXIT_KIOSKS: readonly Kiosk[] = [
  // Polygon ID prefixes: closure ce70730a/1f22a180, rim 219feb92/3d252dfd,
  // tread 09c06231/ef276b0a, soffit edge c0f6d984/2426fe00.
  kiosk({
    id: "x11", edgeId: "w_nw__x11", top: 33.146, lowerCeiling: 32.715,
    inner: [[-143.736,178.697], [-146.523,179.827], [-148.676,174.520], [-145.888,173.389]],
    outer: [[-143.605,178.752], [-146.578,179.957], [-148.806,174.465], [-145.833,173.259]],
  }),
  // eb213ca2/a9dfc605, b5b55b32/88c253b4, b3e3b74f/21a7829e, 2384c5b7/f2bb8ca4.
  kiosk({
    id: "x15", edgeId: "w_n__x15", top: 33.146, lowerCeiling: 32.715,
    inner: [[-119.363,137.682], [-116.575,136.552], [-114.423,141.859], [-117.210,142.990]],
    outer: [[-119.493,137.627], [-116.520,136.421], [-114.292,141.914], [-117.265,143.120]],
  }),
  // a939b401/ec44367e, 1d495338/e67a0607, 995d8e1e/c6c3611c, 77da4aca/f03249eb.
  kiosk({
    id: "x17", edgeId: "w_n__x17", top: 33.146, lowerCeiling: 32.715,
    inner: [[-105.617,163.536], [-108.404,164.666], [-110.557,159.359], [-107.769,158.228]],
    outer: [[-105.487,163.591], [-108.459,164.797], [-110.687,159.304], [-107.714,158.098]],
  }),
  // c605e7ea/7d80b8ec, 8f0b9ed1/72a82779, 2152496a/8337fb62, 88647ec5/3e874f3f.
  kiosk({
    id: "x26", edgeId: "ne_j__x26", top: 32.246, lowerCeiling: 31.381,
    inner: [[100.808,91.760], [103.622,90.613], [106.467,97.589], [103.654,98.736]],
    outer: [[100.678,91.705], [103.676,90.482], [106.597,97.644], [103.599,98.867]],
  }),
];
