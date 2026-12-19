// Ikebukuro Exit 25 (2026-12-17 JST). Survey data: the opening, slab and tread profile (exit25_mouth.ts).
// Illustrative finishes: the porcelain lining, granite skirt, steel coping and the stainless handrails with under-rail LED strips.
// The street cover above is the surface GLB's kiosk. It adds no floor, landing, glazing, portal, sign, brand, collision or route.
import type * as THREE_NS from "three";
import { X25_L as L, X25_MOUTH, X25_W as W, x25Enu, x25Pitch } from "./exit25_mouth.ts";

type Three = typeof THREE_NS;
type Point = THREE_NS.Vector3;
type ToRenderer = (e: number, n: number, tp: number) => Point;
/** Opening frame: w across (towards the east side), s along (towards the top step), z = TP. */
type V3 = readonly [number, number, number];
type Station = readonly [x: number, bottom: number, top: number];

const { top, lowerCeiling, inner, outer, stair } = X25_MOUTH;
/** Top of the porcelain field: then a 15 mm shadow gap and the 60 mm leg of the steel coping. */
const cap = top - 0.075;
const lastRiser = stair.riserFrom + (stair.risers - 1) * stair.going;
/** Handrail centreline 0.85 m over the nosing line, 75 mm in from the surveyed sides. Starts on the landing and ends at the north side. */
export const X25_RAIL = { height: 0.85, radius: 0.017, inset: 0.075, start: 0.3, end: L - 0.02 } as const;
const { radius: railR, inset: railIn, start: railStart, end: railEnd } = X25_RAIL;
const rail = (s: number) => x25Pitch(s) + X25_RAIL.height;
const skirtTop = (s: number) => Math.min(x25Pitch(s) + 0.2, cap);
// The skirt foot runs just under the tread inner corners (hidden, TP 28.88 under the 29.049 tread at the south side).
const skirtFoot = (s: number) => s < stair.riserFrom ? 28.88 + 0.325 * s / stair.riserFrom
  : stair.landing + (s - stair.riserFrom) * stair.rise / stair.going - 0.02;
const capAt = stair.riserFrom + (cap - 0.2 - stair.landing - stair.rise) * stair.going / stair.rise;
const knots = [stair.landingFrom, stair.riserFrom - stair.going, stair.riserFrom, capAt, lastRiser];
const stations = (s0: number, s1: number, b: (s: number) => number, t: (s: number) => number, extra: number[] = []): Station[] =>
  [s0, ...[...knots, ...extra].filter(k => k > s0 + 1e-4 && k < s1 - 1e-4).sort((p, q) => p - q), s1]
    .filter((s, i, a) => i === 0 || s - a[i - 1]! > 1e-4).map(s => [s, b(s), t(s)] as const);
/** Where an increasing f crosses the target in (a, b), or null. */
function solve(f: (s: number) => number, target: number, a: number, b: number) {
  if (!(f(a) < target && f(b) > target)) return null;
  for (let i = 0; i < 40; i++) { const m = (a + b) / 2; if (f(m) < target) a = m; else b = m; }
  return (a + b) / 2;
}
const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: V3) => mul(a, 1 / Math.hypot(...a));

export function buildExit25Finish(THREE: Three, toRenderer: ToRenderer) {
  const positions: number[] = [], colors: number[] = [], color = new THREE.Color();
  const at = ([w, s, z]: V3) => toRenderer(...x25Enu(w, s), z);
  // Warm wash cast down the lining by the handrail LED.
  const wash = (s: number, z: number) => { const d = rail(s) - z; return d < 0.02 ? 1 : 1 + 0.2 * Math.exp((0.02 - d) / 0.45); };
  function vertex(p: Point, hex: number, gain: number) {
    color.setHex(hex).multiplyScalar(gain);
    positions.push(p.x, p.y, p.z);
    colors.push(color.r, color.g, color.b);
  }
  function quad(q: readonly V3[], hex: number, gain: number, lit = false) {
    for (const i of q.length === 3 ? [0, 1, 2] : [0, 1, 2, 0, 2, 3]) {
      const v = q[i]!;
      vertex(at(v), hex, lit ? gain * wash(v[1], v[2]) : gain);
    }
  }
  // A solid from a0 (against the surveyed face) to a1 (exposed) across w or across s, through stations along the other axis.
  function slab(across: "w" | "s", a0: number, a1: number, st: readonly Station[], hex: number, lit = false, closed = false) {
    const P = (a: number, x: number, z: number): V3 => across === "w" ? [a, x, z] : [x, a, z];
    st.forEach(([x0, b0, t0], i) => {
      const next = st[i + 1];
      if (i === 0 || !next) quad([P(a0, x0, b0), P(a1, x0, b0), P(a1, x0, t0), P(a0, x0, t0)], hex, 0.8, lit);
      if (!next) return;
      const [x1, b1, t1] = next;
      quad([P(a1, x0, b0), P(a1, x1, b1), P(a1, x1, t1), P(a1, x0, t0)], hex, 1, lit);
      if (closed) quad([P(a0, x0, b0), P(a0, x1, b1), P(a0, x1, t1), P(a0, x0, t0)], hex, 0.9, lit);
      quad([P(a0, x0, t0), P(a1, x0, t0), P(a1, x1, t1), P(a0, x1, t1)], hex, 1.12, lit);
      quad([P(a0, x0, b0), P(a1, x0, b0), P(a1, x1, b1), P(a0, x1, b1)], hex, 0.55, lit);
    });
  }
  const flat = (x0: number, x1: number, b: number, t: number): Station[] => [[x0, b, t], [x1, b, t]];
  // Hexagonal tube along a polyline lying in a plane normal to X, mitred at each bend. Optional end caps and LED strip.
  function tube(path: readonly V3[], r: number, X: V3, hex: number, capEnds = false, led = false) {
    const dirs = path.slice(1).map((p, i) => unit(add(p, mul(path[i]!, -1))));
    const ys = path.map((_, i) => {
      const d = dirs[Math.min(i, dirs.length - 1)]!, t = unit(add(dirs[Math.max(i - 1, 0)]!, d));
      return mul(cross(X, t), 1 / dot(t, d));
    });
    const ring = (i: number, x: number, y: number) => add(path[i]!, add(mul(X, x), mul(ys[i]!, y)));
    const rim = (i: number, k: number) => ring(i, r * Math.cos(k * Math.PI / 3), r * Math.sin(k * Math.PI / 3));
    dirs.forEach((d, i) => {
      const Y = cross(X, d);
      for (let k = 0; k < 6; k++) {
        const nz = X[2] * Math.cos((k + 0.5) * Math.PI / 3) + Y[2] * Math.sin((k + 0.5) * Math.PI / 3);
        quad([rim(i, k), rim(i + 1, k), rim(i + 1, k + 1), rim(i, k + 1)], hex, 0.74 + 0.3 * nz + (nz > 0.8 ? 0.16 : 0));
      }
      if (led) {
        const y = -r * Math.cos(Math.PI / 6) - 0.0008;
        quad([ring(i, -0.006, y), ring(i + 1, -0.006, y), ring(i + 1, 0.006, y), ring(i, 0.006, y)], 0xffe7bc, 1.2);
      }
    });
    if (capEnds) for (const i of [0, path.length - 1]) for (let k = 1; k < 5; k++) quad([rim(i, 0), rim(i, k), rim(i, k + 1)], hex, 0.9);
  }

  const steel = 0xa9b0b2, grout = 0x6f6c66, shadow = 0x26292a, granite = 0x55585a;
  const tones = [0xdcd7cc, 0xd5d0c5, 0xe0dbd1];
  const S: V3 = [0, 1, 0], WX: V3 = [1, 0, 0];

  // Closure ring at the street: brushed steel coping plate on three sides, a flush granite sill beyond the top step.
  // The surveyed north edge is below the last tread. Only its flush top spans the opening; the rear wall
  // belongs to the street kiosk. The three other returns close the street cut down to the slab soffit.
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4, p = (xy: readonly [number, number], z: number) => toRenderer(xy[0], xy[1], z);
    const ring = [p(inner[i]!, top), p(inner[j]!, top), p(outer[j]!, top), p(outer[i]!, top)];
    for (const k of [0, 1, 2, 0, 2, 3]) vertex(ring[k]!, i === 2 ? 0x8d8a84 : 0xa7adae, 0.96);
    if (i === 2) continue;
    const ret = [p(outer[i]!, lowerCeiling), p(outer[j]!, lowerCeiling), p(outer[j]!, top), p(outer[i]!, top)];
    for (const k of [0, 1, 2, 0, 2, 3]) vertex(ret[k]!, 0x8f8b84, k < 2 ? 0.5 : 0.82);
  }

  // Long sides: grout bed, raking porcelain courses over a granite skirt that follows the stair, shadow gap and coping leg.
  for (const east of [false, true]) {
    const w = (d: number) => east ? W - d : d;
    slab("w", w(0), w(0.004), stations(0, capAt, s => skirtTop(s) - 0.01, () => cap), grout, true);
    slab("w", w(0), w(0.005), stations(0, lastRiser, () => cap, () => top - 0.06), shadow);
    slab("w", w(0), w(0.006), stations(0, lastRiser, () => top - 0.06, () => top), steel);
    slab("w", w(0), w(0.016), stations(0, lastRiser, skirtFoot, skirtTop), granite, true);
    slab("w", w(0), w(0.018), flat(0, 0.006, 28.88, cap), steel); // edge bead where the lining stops under the slab
    for (let c = 0; c * 0.6 < capAt; c++) {
      const s0 = c ? c * 0.6 + 0.0025 : 0.006, s1 = Math.min(capAt, (c + 1) * 0.6 - 0.0025);
      for (let j = 0; ; j++) {
        const hi = cap - j * 0.3 - 0.0025, lo = cap - (j + 1) * 0.3 + 0.0025;
        const foot = (s: number) => Math.max(lo, skirtTop(s) + 0.005);
        if (foot(s0) > hi - 0.03) break;
        const end = solve(foot, hi - 0.03, s0, s1) ?? s1, kink = solve(skirtTop, lo - 0.005, s0, end);
        if (end - s0 < 0.02) continue;
        slab("w", w(0), w(0.012), stations(s0, end, foot, () => hi, kink ? [kink] : []), tones[(c * 7 + j * 3) % 3]!, true);
      }
    }
  }

  // South side, the surveyed street-slab edge (TP 31.618–32.323): steel drip and edge-shadow soffit, two porcelain courses,
  // shadow gap and coping. No rail or upstand across it.
  slab("s", 0, 0.004, flat(0, W, lowerCeiling + 0.045, cap), grout);
  slab("s", 0, 0.005, flat(0, W, cap, top - 0.06), shadow);
  slab("s", 0, 0.006, flat(0, W, top - 0.06, top), steel);
  slab("s", 0, 0.02, flat(0, W, lowerCeiling, lowerCeiling + 0.045), steel);
  slab("s", -0.08, 0.02, flat(0, W, lowerCeiling - 0.004, lowerCeiling), shadow);
  for (let c = 0; c < 5; c++) for (let j = 0; j < 2; j++) {
    const w0 = 0.014 + c * (W - 0.028) / 5, w1 = w0 + (W - 0.028) / 5, z1 = cap - j * 0.2925, z0 = z1 - 0.2925;
    slab("s", 0, 0.012, flat(w0 + 0.0025, w1 - 0.0025, Math.max(z0, lowerCeiling + 0.045) + 0.0025, z1 - 0.0025), tones[(c + j) % 3]!);
  }

  // Handrails on both long sides: level over the landing, raking with the flight, level again over the top step and
  // returned into the side at each end. No rail crosses either end of the opening.
  for (const east of [false, true]) {
    const w = (d: number) => east ? W - d : d;
    tube([railStart, stair.riserFrom - stair.going, lastRiser, railEnd].map((s): V3 => [w(railIn), s, rail(s)]), railR, WX, steel, true, true);
    const rosette = (d: number, s: number, z: number) => slab("w", w(d), w(d + 0.006), flat(s - 0.026, s + 0.026, z - 0.026, z + 0.026), steel);
    const bracket = (d: number, s: number) => {
      const z = rail(s) - 0.055;
      tube([[w(d), s, z], [w(railIn), s, z]], 0.006, S, steel);
      tube([[w(railIn), s, z], [w(railIn), s, rail(s) - railR * 0.8]], 0.006, S, steel);
      rosette(d, s, z);
    };
    // Into the lining below the street, then (west) into the kiosk's own wall, which stands on the surveyed west plane.
    tube([[w(railIn), railStart, rail(railStart)], [w(0.012), railStart, rail(railStart)]], railR, S, steel);
    rosette(0.012, railStart, rail(railStart));
    for (const s of [0.9, 2.3, 3.7, 5.1]) bracket(0.012, s);
    if (!east) {
      bracket(0.011, 6.25);
      tube([[railIn, railEnd, rail(railEnd)], [0.011, railEnd, rail(railEnd)]], railR, S, steel);
      rosette(0.011, railEnd, rail(railEnd));
      continue;
    }
    // East: the kiosk wall is 0.19 m out, so two slim posts stand on the coping ring.
    for (const s of [6.25, railEnd]) {
      const z = s === railEnd ? rail(s) : rail(s) - 0.055;
      tube([[w(-0.05), s, top], [w(-0.05), s, z]], 0.02, WX, steel, true);
      tube([[w(-0.05), s, z], [w(railIn), s, z]], s === railEnd ? railR : 0.006, S, steel);
      if (s !== railEnd) tube([[w(railIn), s, z], [w(railIn), s, rail(s) - railR * 0.8]], 0.006, S, steel);
      slab("w", w(-0.008), w(-0.092), flat(s - 0.04, s + 0.04, top, top + 0.008), steel, false, true);
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  const material = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide });
  const mesh = new THREE.Mesh(geometry, material);
  const twin = new THREE.MeshNormalMaterial({ side: THREE.DoubleSide, blending: THREE.NoBlending, transparent: true, opacity: 0 });
  twin.allowOverride = false;
  mesh.name = "ikebukuro-x25-finish";
  mesh.userData = { gteki_role: "stairs_ramps", gteki_source: "procedural", gteki_gtao_twin: twin };
  mesh.updateMatrixWorld(true);
  mesh.matrixAutoUpdate = false;
  return { mesh, dispose() { geometry.dispose(); material.dispose(); twin.dispose(); } };
}
