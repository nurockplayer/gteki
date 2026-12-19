/**
 * Close-range ticket gate cabinet for the source gate lines (build.ts "ticket gates").
 *
 * An original, generic design, not surveyed equipment: a pale metal chassis on dark recessed skirting,
 * skin panels whose seams show the graphite core, a thick chamfered graphite deck with two inset reader
 * pads in thin steel bezels, a small lit window on each end face at cat-camera height and a recessed
 * service door on the side away from the aisle. No text, arrows, logos or lane/fare information.
 *
 * Everything stays inside the old cabinet's horizontal envelope (the 1.52 x 0.22 m top deck) and below
 * its old reader top (1.001 m). Colliders, walls and placement are not derived from this file.
 *
 * Local frame (metres): +X along the passenger-flow `dir`, +Y up from the gate floor (`center.z`), +Z the
 * Three.js local axis that `rotateY(atan2(dir.y, dir.x))` maps to ENU (dir.y, -dir.x). Each part is
 * indexed position/normal/uv Float32 built from flat quads (6 indices per quad), as build.ts `merged()`
 * and the placeholder ledger expect.
 */
import * as THREE from "three";
import type { GateLine, XY } from "./layout.ts";

/** One merged draw each: gateBody, gateTop, gateIc, gateOk (build.ts `mat.*`). */
export type GateCabinetPart = "body" | "top" | "ic" | "ok";
export const GATE_CABINET_PARTS: readonly GateCabinetPart[] = ["body", "top", "ic", "ok"];
/** The old cabinet's top deck footprint (1.52 x 0.22 m) and a height under its old 1.001 m reader top. */
export const GATE_CABINET_ENVELOPE = { halfLength: 0.76, halfWidth: 0.11, height: 0.995 } as const;
/** Reader pad centres along the flow axis, as before: +dir end on gateIc, -dir end on gateOk. */
export const GATE_READER_OFFSET = 0.55;

type V = [number, number, number];
const CORNER_UV = [0, 0, 1, 0, 1, 1, 0, 1];

class PartBuilder {
  private readonly position: number[] = [];
  private readonly normal: number[] = [];
  private readonly uv: number[] = [];
  private readonly index: number[] = [];

  /** A flat planar convex quad; the winding is fixed so its normal points along `outward`. */
  quad(p: V[], outward: V) {
    const [a, b, , d] = p as [V, V, V, V];
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], w = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
    let n: V = [u[1]! * w[2]! - u[2]! * w[1]!, u[2]! * w[0]! - u[0]! * w[2]!, u[0]! * w[1]! - u[1]! * w[0]!];
    if (n[0] * outward[0] + n[1] * outward[1] + n[2] * outward[2] < 0) {
      p = [p[0]!, p[3]!, p[2]!, p[1]!];
      n = [-n[0], -n[1], -n[2]];
    }
    // Math.sqrt is correctly rounded on every engine (see stable-hypot.ts); keep the bytes portable.
    const length = Math.sqrt(n[0] * n[0] + n[1] * n[1] + n[2] * n[2]);
    const base = this.position.length / 3;
    p.forEach((q, i) => {
      this.position.push(q[0], q[1], q[2]);
      this.normal.push(n[0] / length, n[1] / length, n[2] / length);
      this.uv.push(CORNER_UV[i * 2]!, CORNER_UV[i * 2 + 1]!);
    });
    this.index.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }

  /** Axis-aligned box. `omit` drops hidden faces: x/X = -x/+x, y/Y = -y/+y, z/Z = -z/+z. */
  box(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, omit = "") {
    if (!omit.includes("x")) this.quad([[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]], [-1, 0, 0]);
    if (!omit.includes("X")) this.quad([[x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]], [1, 0, 0]);
    if (!omit.includes("y")) this.quad([[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]], [0, -1, 0]);
    if (!omit.includes("Y")) this.quad([[x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0]], [0, 1, 0]);
    if (!omit.includes("z")) this.quad([[x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [x1, y0, z0]], [0, 0, -1]);
    if (!omit.includes("Z")) this.quad([[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], [0, 0, 1]);
  }

  /** Rectangular rings (half extents) joined side by side, capped on top: a chamfered block without a base. */
  prism(rings: { hx: number; hz: number; y: number }[]) {
    const corners = (r: { hx: number; hz: number; y: number }): V[] =>
      [[-r.hx, r.y, -r.hz], [r.hx, r.y, -r.hz], [r.hx, r.y, r.hz], [-r.hx, r.y, r.hz]];
    for (let i = 1; i < rings.length; i++) {
      const lo = corners(rings[i - 1]!), hi = corners(rings[i]!);
      for (let k = 0; k < 4; k++) {
        const j = (k + 1) % 4;
        this.quad([lo[k]!, lo[j]!, hi[j]!, hi[k]!], [(lo[k]![0] + lo[j]![0]) / 2, 0, (lo[k]![2] + lo[j]![2]) / 2]);
      }
    }
    const top = corners(rings.at(-1)!);
    this.quad(top, [0, 1, 0]);
  }

  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.position, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(this.normal, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(this.uv, 2));
    g.setIndex(this.index);
    return g;
  }
}

// Section (metres). Skin panels are 6 mm plates over a graphite core; the core shows through 8 mm seams.
const L = 0.75, SKIN_OUT = 0.1, SKIN_IN = 0.094, BASE = 0.085, DECK = 0.93;
const SEGMENTS: [number, number][] = [[-L, -0.294], [-0.286, 0.286], [0.294, L]];

/**
 * One cabinet in its local frame. `aisle` is the local Z sign of the side facing the gate aisle
 * (`gateAisleSide`): that side gets a horizontal seam, the other the recessed service door.
 * The caller owns (and disposes) the returned geometries.
 */
export function gateCabinetTemplate(aisle: 1 | -1): Record<GateCabinetPart, THREE.BufferGeometry> {
  const body = new PartBuilder(), top = new PartBuilder(), ic = new PartBuilder(), ok = new PartBuilder();

  // Graphite: recessed skirting, core, deck lip and chamfered crown.
  top.box(-0.738, 0.738, 0, BASE, -0.09, 0.09, "yY");
  top.box(-0.744, 0.744, BASE, DECK, -SKIN_IN, SKIN_IN, "xXY");
  top.box(-0.76, 0.76, DECK, 0.955, -0.11, 0.11);
  top.prism([{ hx: 0.752, hz: 0.104, y: 0.955 }, { hx: 0.752, hz: 0.104, y: 0.971 }, { hx: 0.738, hz: 0.09, y: 0.985 }]);

  /** A skin plate on side `s` (local Z sign); its inner face and any face under the deck are hidden. */
  const plate = (x0: number, x1: number, y0: number, y1: number, s: number, omit = "") =>
    body.box(x0, x1, y0, y1, s > 0 ? SKIN_IN : -SKIN_OUT, s > 0 ? SKIN_OUT : -SKIN_IN,
      omit + (s > 0 ? "z" : "Z") + (y0 === BASE ? "y" : "") + (y1 === DECK ? "Y" : ""));

  for (const e of [-1, 1] as const) {
    const lit = e > 0 ? ic : ok, cx = e * GATE_READER_OFFSET;
    // End cap, and a graphite-framed lit window on the end face at cat-camera height.
    body.box(e > 0 ? 0.744 : -L, e > 0 ? L : -0.744, BASE, DECK, -SKIN_IN, SKIN_IN, (e > 0 ? "x" : "X") + "YzZ");
    top.box(e > 0 ? L : -L - 0.004, e > 0 ? L + 0.004 : -L, 0.66, 0.76, -0.055, 0.055, e > 0 ? "x" : "X");
    lit.box(e > 0 ? L + 0.004 : -L - 0.007, e > 0 ? L + 0.007 : -L - 0.004, 0.678, 0.742, -0.04, 0.04, e > 0 ? "x" : "X");
    // Reader: a thin steel bezel set into the crown, the pad 3 mm below its rim.
    body.box(cx - 0.085, cx + 0.085, 0.982, 0.993, 0.072, 0.08, "y");
    body.box(cx - 0.085, cx + 0.085, 0.982, 0.993, -0.08, -0.072, "y");
    body.box(cx - 0.085, cx - 0.077, 0.982, 0.993, -0.072, 0.072, "yzZ");
    body.box(cx + 0.077, cx + 0.085, 0.982, 0.993, -0.072, 0.072, "yzZ");
    lit.box(cx - 0.076, cx + 0.076, 0.982, 0.99, -0.071, 0.071, "xXyzZ");
  }

  // Aisle side: three panels split by a horizontal seam.
  for (const [x0, x1] of SEGMENTS) {
    plate(x0, x1, BASE, 0.655, aisle);
    plate(x0, x1, 0.663, DECK, aisle);
  }
  // Outer side: end panels, and a frame round a recessed service door (8 mm dark reveal, 3 mm set back).
  const outer = -aisle;
  plate(SEGMENTS[0]![0], SEGMENTS[0]![1], BASE, DECK, outer);
  plate(SEGMENTS[2]![0], SEGMENTS[2]![1], BASE, DECK, outer);
  plate(-0.286, 0.286, BASE, 0.2, outer);
  plate(-0.286, 0.286, 0.79, DECK, outer);
  plate(-0.286, -0.21, 0.2, 0.79, outer, "yY");
  plate(0.21, 0.286, 0.2, 0.79, outer, "yY");
  body.box(-0.202, 0.202, 0.208, 0.782, outer > 0 ? SKIN_IN : -0.097, outer > 0 ? 0.097 : -SKIN_IN, outer > 0 ? "z" : "Z");

  return { body: body.geometry(), top: top.geometry(), ic: ic.geometry(), ok: ok.geometry() };
}

/** Local Z sign of the aisle side for machine centre `c` of gate line `g` (gateMachines straddle the aisle). */
export function gateAisleSide(g: Pick<GateLine, "center" | "dir">, c: XY): 1 | -1 {
  return (g.center.x - c.x) * g.dir.y - (g.center.y - c.y) * g.dir.x >= 0 ? 1 : -1;
}

/** A placed copy of `template` at machine centre `c`, turned to the gate's actual flow direction. */
export function placeGateCabinet(template: Record<GateCabinetPart, THREE.BufferGeometry>, g: Pick<GateLine, "center" | "dir">, c: XY): Record<GateCabinetPart, THREE.BufferGeometry> {
  const yaw = Math.atan2(g.dir.y, g.dir.x);
  const place = (geometry: THREE.BufferGeometry) => geometry.clone().rotateY(yaw).translate(c.x, g.center.z, -c.y);
  return { body: place(template.body), top: place(template.top), ic: place(template.ic), ok: place(template.ok) };
}
