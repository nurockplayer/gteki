// Apple Road, west side (2026-12-23 JST): two illustrative shop windows, stationery and gifts, set into the painted portal
// blanks at s 10.725–15.191 and s 16.024–21.073. Real joinery stands inside the 177 mm reveal (wall face t = −3.46, blank
// t = −3.637). The rooms behind the glass are modelled in full and shown as an optical recess: a fragment is kept only where
// its line of sight crosses the pane, with its depth folded in between pane and blank. Nothing opens and nothing can be
// entered or picked. Goods and furnishings are invented: no name, brand, tenant or direction. Two draws, no textures; called
// by astraIkebukuroVault.ts, so high tier only.
import * as THREE from "three";
import { DX, DZ, FLOOR_Y, OX, OZ, TX, TZ, type V3, vaultPoint } from "./astraIkebukuroVaultKit.ts";
import { astraNoiseGLSL } from "./astraSkin.ts";

type P2 = [number, number];
/** The two windows [south, north] in s. */
const BAYS: ReadonlyArray<readonly [number, number]> = [[10.725, 15.191], [16.024, 21.073]];
/** Glass plane and joinery face (t); sill and head of the glass (h); how far the frame covers its ends. */
const G = -3.525, FACE = -3.474, SILL = 0.335, HEAD = 2.045, EDGE = 0.036;
/** The rooms: depth behind the glass, ceiling, and how far they run on past the window at each side. */
const DEEP = 2.5, CEIL = 2.62, SIDE = 0.28;

// What a surface is; the shader branches on it. 10–17 are papers and cloths in Japanese patterns, st in metres.
const PLAIN = 0, WOOD = 1, GLOW = 3, LAMP = 4, METAL = 5, WALL = 6, FLOOR = 7, GLASS = 8, TEMARI = 9;
const WAVES = 10, HEMP = 11, SHIPPO = 12, CHECK = 13, ARROWS = 14, STRIPE = 15, SAKURA = 16, FLECK = 17;
const PAGE = 20, EDGES = 21, KOKESHI = 22, DARUMA = 23, FAN = 24, WAGASA = 26, LANTERN = 27;
const INDIGO: V3 = [0.03, 0.075, 0.22], RED: V3 = [0.56, 0.06, 0.028], MATCHA: V3 = [0.27, 0.36, 0.1], GOLD: V3 = [0.78, 0.45, 0.07], PINK: V3 = [0.74, 0.32, 0.33];
const IVORY: V3 = [0.76, 0.69, 0.56], INK: V3 = [0.035, 0.04, 0.055], TEAL: V3 = [0.03, 0.18, 0.17], PLUM: V3 = [0.25, 0.045, 0.14], SKY: V3 = [0.17, 0.4, 0.48], RUST: V3 = [0.5, 0.19, 0.07];
const OAK: V3 = [0.45, 0.275, 0.135], WALNUT: V3 = [0.2, 0.105, 0.052], PALE: V3 = [0.6, 0.43, 0.25], BRASS: V3 = [0.86, 0.61, 0.3], BRONZE: V3 = [0.36, 0.24, 0.14];
const HUES: readonly V3[] = [INDIGO, RED, GOLD, TEAL, PINK, MATCHA, PLUM, SKY, IVORY, RUST];
const INKS: readonly V3[] = [[0.02, 0.09, 0.42], [0.42, 0.03, 0.12], [0.02, 0.3, 0.27], [0.6, 0.24, 0.02], [0.2, 0.04, 0.34], [0.1, 0.33, 0.06], [0.55, 0.09, 0.03], [0.03, 0.2, 0.45]];
const BELLS: readonly V3[] = [[0.12, 0.42, 0.5], [0.5, 0.1, 0.08], [0.55, 0.34, 0.05], [0.14, 0.36, 0.16], [0.32, 0.12, 0.42]];

/** Faces of a box to leave out because something stands against them: x low/high, back/front, foot/head. */
const X0 = 1, X1 = 2, BACK = 4, FRONT = 8, FOOT = 16, TOP = 32, ENDS = X0 | X1;

type Goods = "books" | "inks" | "tapes" | "gifts" | "rolls" | "stacks" | "cups" | "kokeshi" | "temari" | "daruma" | "fans" | "bundles";
interface Sample { p: V3; n: V3; u: number; v: number; ao?: number }

const pick = <T>(list: readonly T[], k: number): T => list[((k % list.length) + list.length) % list.length]!;
const scaled = (profile: ReadonlyArray<P2>, k: number): P2[] => profile.map(([r, z]) => [r * k, z * k]);

/** Both rooms and their joinery, as flat attribute lists in passage coordinates (s, t, h). */
function model() {
  let state = 0x51ce;
  const rnd = () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  // ---- Modelling. Pieces are built in a local frame (x along, y towards the reader, h up) that can be turned.
  const pos: number[] = [], nrm: number[] = [], st: number[] = [], tint: number[] = [], info: number[] = [], index: number[] = [];
  /** What stands on something: s, t, radius, height of the surface. */
  let feet: Array<readonly [number, number, number, number]> = [];
  let F = { x: 0, y: 0, c: 1, s: 0 }, room = 2, strip = 0, foot = -1;
  /** Goods in the window are turned finely; those a metre and more behind the glass with fewer sides. */
  let fine = true;
  const sides = (n: number) => fine ? n : Math.max(5, Math.round(n * 0.65));
  const put = (x: number, y: number): P2 => [F.x + x * F.c - y * F.s, F.y + x * F.s + y * F.c];
  function within(x: number, y: number, angle: number, build: () => void): void {
    const keep = F, [px, py] = put(x, y), c = Math.cos(angle), s = Math.sin(angle);
    F = { x: px, y: py, c: keep.c * c - keep.s * s, s: keep.s * c + keep.c * s };
    build();
    F = keep;
  }
  function vert(p: V3, n: V3, kind: number, hue: V3, u = 0, v = 0, ao = 1): number {
    const [x, y] = put(p[0], p[1]), l = Math.hypot(...n) || 1;
    pos.push(x, y, p[2]);
    nrm.push((n[0] * F.c - n[1] * F.s) / l, (n[0] * F.s + n[1] * F.c) / l, n[2] / l);
    st.push(u, v);
    tint.push(hue[0], hue[1], hue[2], ao);
    info.push(kind, room, strip, foot);
    return pos.length / 3 - 1;
  }
  /**
   * A front face, if it can be seen at all. The rooms are only ever seen through their glass, so a face turned away from
   * all four corners of it is turned away from every eye in the passage; joinery facing the wall likewise.
   */
  function tri(a: number, b: number, c: number): void {
    const P = (i: number, k: number) => pos[i * 3 + k]!, N = (i: number, k: number) => nrm[i * 3 + k]!;
    const ux = P(b, 0) - P(a, 0), uy = P(b, 1) - P(a, 1), uz = P(b, 2) - P(a, 2), vx = P(c, 0) - P(a, 0), vy = P(c, 1) - P(a, 1), vz = P(c, 2) - P(a, 2);
    let x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
    const size = Math.hypot(x, y, z);
    if (size < 1e-12) return;
    const out = x * (N(a, 0) + N(b, 0) + N(c, 0)) + y * (N(a, 1) + N(b, 1) + N(c, 1)) + z * (N(a, 2) + N(b, 2) + N(c, 2)) > 0;
    if (!out) { x = -x; y = -y; z = -z; }
    const bay = BAYS[room];
    if (bay) {
      const at = x * P(a, 0) + y * P(a, 1) + z * P(a, 2), far = Math.max(x * (bay[0] + EDGE), x * (bay[1] - EDGE)) + y * G + Math.max(z * SILL, z * HEAD);
      if (far <= at) return;
    } else if (y < -0.9999 * size) return;
    // (s, t, h) is left-handed in the renderer, so a front face winds the other way round.
    if (out) index.push(a, c, b); else index.push(a, b, c);
  }
  function grid(nu: number, nv: number, kind: number, hue: V3, at: (u: number, v: number) => Sample): void {
    const first = pos.length / 3;
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) { const r = at(i / nu, j / nv); vert(r.p, r.n, kind, hue, r.u, r.v, r.ao); }
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = first + j * (nu + 1) + i, c = a + nu + 1; tri(a, a + 1, c); tri(a + 1, c + 1, c); }
  }
  function quad(a: V3, b: V3, c: V3, d: V3, n: V3, kind: number, hue: V3): void {
    const e = (p: V3, q: V3) => Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]), w = e(a, b), h = e(b, c);
    const i = vert(a, n, kind, hue, 0, 0), j = vert(b, n, kind, hue, w, 0), k = vert(c, n, kind, hue, w, h), l = vert(d, n, kind, hue, 0, h);
    tri(i, j, k); tri(i, k, l);
  }
  /** An upright panel facing the reader. */
  const front = (x0: number, x1: number, y: number, h0: number, h1: number, kind: number, hue: V3) =>
    quad([x0, y, h0], [x1, y, h0], [x1, y, h1], [x0, y, h1], [0, 1, 0], kind, hue);
  /** A box without its `hidden` faces; with a bevel the edges between those that remain are rolled. */
  function box(x0: number, x1: number, y0: number, y1: number, h0: number, h1: number, kind: number, hue: V3, bevel = 0, hidden = 0): void {
    const lo: V3 = [x0, y0, h0], hi: V3 = [x1, y1, h1], b = Math.min(bevel, (x1 - x0) * 0.45, (y1 - y0) * 0.45, (h1 - h0) * 0.45), ids: number[] = [];
    const gone = (corner: number, axis: number) => (hidden >> (axis * 2 + ((corner >> axis) & 1))) & 1;
    for (let corner = 0; corner < 8; corner++) for (let axis = 0; axis < 3; axis++) {
      const p: V3 = [0, 0, 0], n: V3 = [0, 0, 0];
      for (let k = 0; k < 3; k++) {
        const up = (corner >> k) & 1, inset = k === axis || gone(corner, k) ? 0 : b;
        p[k] = up ? hi[k]! - inset : lo[k]! + inset;
        if (k === axis) n[k] = up ? 1 : -1;
      }
      ids.push(axis === 0 ? vert(p, n, kind, hue, p[1] + 0.31, p[2]) : axis === 1 ? vert(p, n, kind, hue, p[0], p[2]) : vert(p, n, kind, hue, p[0], p[1]));
    }
    const id = (corner: number, axis: number) => ids[corner * 3 + axis]!;
    for (let axis = 0; axis < 3; axis++) {
      const e = (axis + 1) % 3, f = (axis + 2) % 3, u = 1 << e, v = 1 << f;
      for (const base of [0, 1 << axis]) if (!gone(base, axis)) { tri(id(base, axis), id(base | u, axis), id(base | u | v, axis)); tri(id(base, axis), id(base | u | v, axis), id(base | v, axis)); }
      if (b > 0) for (const base of [0, u, v, u | v]) if (!gone(base, e) && !gone(base, f)) {
        const far = base | (1 << axis);
        tri(id(base, e), id(far, e), id(far, f)); tri(id(base, e), id(far, f), id(base, f));
      }
    }
    if (b > 0) for (let corner = 0; corner < 8; corner++) if (!gone(corner, 0) && !gone(corner, 1) && !gone(corner, 2)) tri(id(corner, 0), id(corner, 1), id(corner, 2));
  }
  /** Turned about the vertical: profile [radius, height] from the foot, up the outside; a repeated point is a hard edge. */
  function lathe(x: number, y: number, h: number, profile: readonly P2[], around: number, kind: number, hue: V3, face: number | null = null): void {
    const last = profile.length - 1, head = Math.max(...profile.map((p) => p[1])), wide = Math.max(...profile.map((p) => p[0]));
    const same = (a: P2, b: P2) => a[0] === b[0] && a[1] === b[1];
    const normals = profile.map((p, k): P2 => {
      let a = profile[Math.max(0, k - 1)]!, b = profile[Math.min(last, k + 1)]!;
      if (same(a, p) && k > 0) a = p;
      if (same(b, p)) b = p;
      return [b[1] - a[1], a[0] - b[0]];
    });
    grid(around, last, kind, hue, (i, v) => {
      const k = Math.round(v * last), [r, z] = profile[k]!, [nr, nh] = normals[k]!, u = (i * 2 - 1) * Math.PI, w = (face ?? Math.PI / 2) + u;
      return { p: [x + Math.cos(w) * r, y + Math.sin(w) * r, h + z], n: [Math.cos(w) * nr, Math.sin(w) * nr, nh], u: face === null ? u * wide : u, v: face === null ? z : z / head };
    });
  }
  function tube(path: readonly V3[], radius: number | ((k: number) => number), around: number, kind: number, hue: V3): void {
    const first = pos.length / 3, up = new THREE.Vector3(0, 0, 1), last = path.length - 1;
    let run = 0;
    path.forEach((p, k) => {
      const a = path[Math.max(0, k - 1)]!, b = path[Math.min(last, k + 1)]!, d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize();
      if (k) run += Math.hypot(p[0] - a[0], p[1] - a[1], p[2] - a[2]);
      const x = up.clone().cross(d);
      if (x.lengthSq() < 0.05) x.set(1, 0, 0).cross(d);
      x.normalize();
      const y = d.clone().cross(x), r = typeof radius === "number" ? radius : radius(k / last);
      for (let i = 0; i <= around; i++) {
        const w = (i / around) * Math.PI * 2, n = x.clone().multiplyScalar(Math.cos(w)).addScaledVector(y, Math.sin(w));
        vert([p[0] + n.x * r, p[1] + n.y * r, p[2] + n.z * r], [n.x, n.y, n.z], kind, hue, w * r, run);
      }
    });
    for (let k = 0; k < last; k++) for (let i = 0; i < around; i++) { const a = first + k * (around + 1) + i, c = a + around + 1; tri(a, a + 1, c); tri(a + 1, c + 1, c); }
  }
  /** A folded facet, printed on both sides. */
  function facet(a: V3, b: V3, c: V3, kind: number, hue: V3): void {
    const n = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]).cross(new THREE.Vector3(c[0] - a[0], c[1] - a[1], c[2] - a[2])).normalize();
    for (const side of [1, -1]) {
      const at = (p: V3) => vert(p, [n.x * side, n.y * side, n.z * side], kind, hue, p[0] + p[1], p[2] + p[1] * 0.4);
      tri(at(a), at(b), at(c));
    }
  }
  const stand = (x: number, y: number, r: number, h: number) => { const [a, b] = put(x, y); feet.push([a, b, r, h]); foot = h; };
  /** A top with enough points to carry the shade of what stands on it; laid after its goods. */
  function top(x0: number, x1: number, y0: number, y1: number, h: number, kind: number, hue: V3): void {
    const near = feet.filter((f) => Math.abs(f[3] - h) < 0.012), step = 0.05;
    foot = -1;
    grid(Math.ceil((x1 - x0) / step), Math.ceil((y1 - y0) / step), kind, hue, (u, v) => {
      const x = x0 + (x1 - x0) * u, y = y0 + (y1 - y0) * v, [a, b] = put(x, y);
      let ao = 1;
      for (const [s, t, r] of near) { const gap = Math.max(0, Math.hypot(a - s, b - t) - r * 0.8); if (gap < 0.14) ao *= 1 - 0.5 * Math.exp(-((gap / 0.05) ** 2)); }
      return { p: [x, y, h], n: [0, 0, 1], u: x, v: y, ao };
    });
  }
  /** A ball's profile, `r` across and `tall` high, closed at both poles. */
  const ball = (rings: number, r: number, tall: number, square = 1): P2[] =>
    Array.from({ length: rings }, (_, k) => { const a = (k / (rings - 1)) * Math.PI; return [k % (rings - 1) ? Math.sin(a) ** square * r : 0, ((1 - Math.cos(a)) / 2) * tall]; });

  // ---- Goods. Each stands at (x, y, h), its face towards +y.
  function gift(x: number, y: number, h: number, w: number, d: number, tall: number, pattern: number, hue: V3, band: V3): void {
    stand(x, y, Math.min(w, d) * 0.55, h);
    box(x - w / 2, x + w / 2, y - d / 2, y + d / 2, h, h + tall, pattern, hue, fine ? 0.003 : 0, FOOT);
    const e = 0.0025, b = 0.007;
    box(x - b, x + b, y - d / 2 - e, y + d / 2 + e, h, h + tall + e, PLAIN, band, 0, FOOT | ENDS);
    box(x - w / 2 - e, x + w / 2 + e, y - b, y + b, h, h + tall + e, PLAIN, band, 0, FOOT | BACK | FRONT);
    for (const s of [-1, 1]) {
      const knot: V3 = [x, y, h + tall + 0.004], loop: V3[] = [[x + s * 0.02, y + 0.004, h + tall + 0.022], [x + s * 0.038, y, h + tall + 0.017], [x + s * 0.028, y - 0.006, h + tall + 0.006]];
      tube([knot, ...(fine ? loop : loop.slice(0, 2)), knot], 0.0045, fine ? 4 : 3, PLAIN, band);
    }
  }
  function books(x: number, y: number, h: number, w: number, d: number, n: number, k0: number, bands = true): void {
    stand(x, y, Math.min(w, d) * 0.6, h);
    let z = h;
    for (let k = 0; k < n; k++) within(x + (rnd() - 0.5) * 0.012, y, (rnd() - 0.5) * 0.16, () => {
      const thick = 0.014 + 0.008 * (k % 3), hue = pick(HUES, k0 + k * 3);
      box(-w / 2 + 0.003, w / 2 - 0.003, -d / 2 + 0.003, d / 2 - 0.003, z + 0.002, z + thick - 0.002, EDGES, IVORY, 0, FOOT | TOP | X0);
      box(-w / 2, w / 2, -d / 2, d / 2, z + thick - 0.0025, z + thick, pick([WAVES, FLECK, HEMP, CHECK, SAKURA], k0 + k), hue, 0, FOOT);
      box(-w / 2, w / 2, -d / 2, d / 2, z, z + 0.0025, PLAIN, hue, 0, FOOT | TOP);
      box(-w / 2 - 0.0015, -w / 2 + 0.003, -d / 2, d / 2, z, z + thick, PLAIN, hue, 0, FOOT | TOP | X1);
      if (bands) box(w / 2 - 0.026, w / 2 - 0.02, -d / 2 - 0.001, d / 2 + 0.0012, z - 0.0005, z + thick + 0.001, PLAIN, k % 2 ? INK : RED, 0, FOOT | ENDS);
      z += thick + 0.0015;
    });
  }
  function ink(x: number, y: number, h: number, hue: V3, k = 1): void {
    stand(x, y, 0.028 * k, h);
    box(x - 0.029 * k, x + 0.029 * k, y - 0.024 * k, y + 0.024 * k, h, h + 0.046 * k, GLASS, hue, 0.007 * k, FOOT);
    // Only a bottle in the window shows its neck under the cap.
    const cap: readonly P2[] = [[0.021, 0.052], [0.021, 0.074], [0.021, 0.074], [0, 0.075]];
    lathe(x, y, h, scaled(fine ? [[0.016, 0.046], [0.016, 0.052], ...cap] : [[0.021, 0.046], ...cap.slice(1)], k), fine ? 8 : 6, PLAIN, INK);
    front(x - 0.019 * k, x + 0.019 * k, y + 0.0252 * k, h + 0.012 * k, h + 0.034 * k, PLAIN, IVORY);
    front(x - 0.012 * k, x + 0.012 * k, y + 0.0262 * k, h + 0.019 * k, h + 0.027 * k, PLAIN, hue);
  }
  function tapes(x: number, y: number, h: number, n: number, k0: number, r = 0.031): void {
    stand(x, y, r, h);
    for (let k = 0, z = h; k < n; k++) {
      const tall = 0.017 + 0.005 * ((k0 + k) % 2), last = k === n - 1;
      // Under another roll only the outside shows.
      lathe(x + (rnd() - 0.5) * 0.002, y, z, last ? [[r, 0], [r, tall - 0.001], [r, tall - 0.001], [r * 0.68, tall - 0.001]] : [[r, 0], [r, tall]], sides(12), pick([STRIPE, CHECK, SAKURA, WAVES, FLECK], k0 + k), pick(HUES, k0 * 2 + k * 3));
      z += tall;
      if (last) lathe(x, y, z, [[r * 0.68, -0.001], [r * 0.58, 0], [r * 0.58, 0], [r * 0.54, -0.016], [0, -0.016]], sides(12), PLAIN, PALE);
    }
  }
  function pencils(x: number, y: number, h: number, k0: number): void {
    stand(x, y, 0.036, h);
    lathe(x, y, h, [[0.034, 0], [0.037, 0.004], [0.037, 0.092], [0.034, 0.094], [0.031, 0.09], [0, 0.07]], 14, pick([HEMP, WAVES, ARROWS], k0), pick([INDIGO, RED, TEAL], k0));
    for (let k = 0; k < 8; k++) {
      const w = k * 2.4 + k0, r = 0.012 + 0.012 * (k % 2), lean = 0.018, z = h + 0.15 + 0.022 * (k % 4);
      const a: V3 = [x + Math.cos(w) * r, y + Math.sin(w) * r, h + 0.03], b: V3 = [x + Math.cos(w) * (r + lean), y + Math.sin(w) * (r + lean), z];
      tube([a, b], 0.0038, 6, PLAIN, pick(HUES, k0 + k));
      tube([b, [b[0] + Math.cos(w) * 0.002, b[1] + Math.sin(w) * 0.002, z + 0.016]], (v) => 0.0038 * (1 - v) + 0.0004, 6, PLAIN, PALE);
    }
  }
  /** A fountain pen lying in a grooved rest. */
  function pen(x: number, y: number, h: number, hue: V3): void {
    stand(x, y, 0.03, h);
    box(x - 0.08, x + 0.08, y - 0.017, y + 0.017, h, h + 0.014, WOOD, WALNUT, 0.003, FOOT);
    const turned: readonly P2[] = [[-0.072, 0.0045], [-0.066, 0.007], [0, 0.0078], [0.004, 0.0088], [0.06, 0.0084], [0.07, 0.004]];
    tube(turned.map(([a]): V3 => [x + a, y, h + 0.02]), (v) => turned[Math.round(v * 5)]![1], 10, PLAIN, hue);
    tube([[x + 0.002, y, h + 0.02], [x + 0.007, y, h + 0.02]], 0.0094, 10, METAL, BRASS);
    box(x + 0.012, x + 0.058, y + 0.0085, y + 0.0108, h + 0.0185, h + 0.0215, METAL, BRASS);
  }
  /** An open notebook on an easel. */
  function openBook(x: number, y: number, h: number, w: number, tall: number): void {
    stand(x, y - 0.02, w * 0.6, h);
    const lean = 0.34, at = (a: number, b: number, lift: number): V3 => [x + a, y - b * tall * lean + lift, h + 0.03 + b * tall];
    for (const side of [-1, 1]) {
      grid(8, 1, PAGE, [0.82, 0.77, 0.66], (u, v) => ({ p: at(side * u * w, v, 0.004 + 0.02 * Math.sin(Math.min(1, u * 1.6) * Math.PI) * (1 - 0.4 * u)), n: [side * -0.5 * Math.cos(Math.min(1, u * 1.6) * Math.PI), 0.94, lean], u: side * u * w, v: v * tall }));
      quad(at(0, -0.03, -0.004), at(side * (w + 0.007), -0.03, -0.004), at(side * (w + 0.007), 1.03, -0.004), at(0, 1.03, -0.004), [0, 1, lean], PLAIN, PLUM);
    }
    box(x - w * 0.8, x + w * 0.8, y - 0.002, y + 0.04, h + 0.006, h + 0.022, WOOD, OAK, 0.003);
    for (const s of [-1, 1]) tube([[x + s * w * 0.55, y + 0.02, h + 0.004], [x + s * w * 0.4, y - tall * lean - 0.012, h + tall * 0.9]], 0.007, 6, WOOD, OAK);
  }
  function crane(x: number, y: number, h: number, k: number, angle: number, pattern: number, hue: V3, hang: number): void {
    within(x, y, angle, () => {
      const p = (a: number, b: number, c: number): V3 => [a * k, b * k, h + c * k], f = p(0.2, 0, 0.02), r = p(-0.2, 0, 0.02), b = p(0, 0, -0.16), e = p(0, 0, 0.12);
      for (const s of [-1, 1]) {
        facet(p(0.18, s * 0.03, 0.03), p(-0.18, s * 0.03, 0.03), p(-0.05, s * 0.8, 0.36), pattern, hue);
        facet(f, p(0, s * 0.07, 0), b, pattern, hue); facet(r, p(0, s * 0.07, 0), b, pattern, hue);
        facet(f, p(0, s * 0.05, 0.02), e, pattern, hue); facet(r, p(0, s * 0.05, 0.02), e, pattern, hue);
      }
      facet(p(0.12, 0.015, -0.08), f, p(0.56, 0, 0.42), pattern, hue); facet(p(0.5, 0, 0.36), p(0.56, 0, 0.42), p(0.72, 0, 0.3), pattern, hue);
      facet(p(-0.12, 0.015, -0.08), r, p(-0.62, 0, 0.4), pattern, hue);
    });
    tube([[x, y, h + 0.1 * k], [x, y, hang]], 0.0015, 3, PLAIN, IVORY);
  }
  function temari(x: number, y: number, h: number, r: number, hue: V3): void {
    stand(x, y, r * 0.5, h);
    lathe(x, y, h, ball(fine ? 10 : 8, r, 2 * r), sides(16), TEMARI, hue, 2.1);
  }
  function kokeshi(x: number, y: number, h: number, k: number, pattern: number, hue: V3): void {
    stand(x, y, 0.036 * k, h);
    lathe(x, y, h, scaled([[0.034, 0], [0.038, 0.012], [0.036, 0.06], [0.028, 0.105], [0.017, 0.118]], k), sides(12), pattern, hue);
    lathe(x, y, h + 0.112 * k, ball(fine ? 8 : 7, 0.04 * k, 0.074 * k), sides(14), KOKESHI, [0.78, 0.6, 0.42], 2.1);
  }
  function daruma(x: number, y: number, h: number, r: number, hue: V3): void {
    stand(x, y, r * 0.7, h);
    lathe(x, y, h, ball(fine ? 10 : 8, r, 1.86 * r, 0.8), sides(16), DARUMA, hue, 2.1);
  }
  function fan(x: number, y: number, h: number, r: number, hue: V3): void {
    stand(x, y, r * 0.25, h);
    const n = 32, span = 1.12;
    grid(n, 1, FAN, hue, (i, v) => {
      const j = Math.round(i * n), w = (i * 2 - 1) * span, q = r * (0.4 + 0.6 * v);
      return { p: [x + Math.sin(w) * q, y + (j % 2 ? 0.007 : -0.007) * (0.4 + v) - 0.1 * q, h + 0.03 + Math.cos(w) * q], n: [(j % 2 ? 0.25 : -0.25) + 0.1 * Math.sin(w), 1, 0.15], u: i * 2 - 1, v };
    });
    for (let k = 0; k <= 8; k++) { const w = (k / 4 - 1) * span; tube([[x, y, h + 0.03], [x + Math.sin(w) * r * 0.42, y - 0.04 * r, h + 0.03 + Math.cos(w) * r * 0.42]], 0.004, fine ? 4 : 3, WOOD, k % 8 ? PALE : WALNUT); }
    box(x - 0.05, x + 0.05, y - 0.03, y + 0.03, h, h + 0.022, WOOD, WALNUT, fine ? 0.004 : 0, FOOT);
  }
  /** A box tied up in a patterned cloth, its two ears standing. */
  function bundle(x: number, y: number, h: number, k: number, pattern: number, hue: V3): void {
    stand(x, y, 0.09 * k, h);
    const pw = (v: number, e: number) => Math.sign(v) * Math.abs(v) ** e;
    grid(fine ? 20 : 16, fine ? 8 : 6, pattern, hue, (i, v) => {
      const a = i * Math.PI * 2, b = (v - 0.5) * Math.PI, c = v % 1 ? pw(Math.cos(b), 0.42) : 0, fold = 1 + 0.02 * Math.sin(a * 4 + 1) * v;
      return {
        p: [x + pw(Math.cos(a), 0.5) * c * 0.115 * k * fold, y + pw(Math.sin(a), 0.5) * c * 0.095 * k * fold, h + (0.07 + pw(Math.sin(b), 0.5) * 0.07) * k],
        n: [pw(Math.cos(a), 1.4) * Math.cos(b), pw(Math.sin(a), 1.4) * Math.cos(b), pw(Math.sin(b), 1.6)], u: i * 0.66 * k, v: v * 0.3 * k,
      };
    });
    const ear: readonly P2[] = [[0, 0.135], [0.024, 0.158], [0.058, 0.185], [0.088, 0.181], [0.112, 0.15]];
    for (const s of [-1, 1]) tube(ear.map(([a, z]): V3 => [x + s * a * k, y + s * a * 0.25 * k, h + z * k]), (v) => (0.007 + 0.021 * Math.sin(Math.PI * Math.min(1, v * 1.05))) * k, sides(7), pattern, hue);
    lathe(x, y, h + 0.132 * k, scaled([[0.012, 0], [0.022, 0.012], [0.018, 0.028], [0, 0.034]], k), sides(10), pattern, hue);
  }
  function cups(x: number, y: number, h: number, n: number, hue: V3, r = 0.036): void {
    stand(x, y, r * 0.8, h);
    const cup: readonly P2[] = [[r * 0.55, 0], [r * 0.6, 0.006], [r * 0.95, 0.024], [r, 0.066], [r * 0.93, 0.066], [r * 0.7, 0.02], [0, 0.016]];
    // In a stack each cup hides the inside of the one below and the foot of the one above.
    for (let k = 0; k < n; k++) lathe(x, y, h + k * 0.026, cup.slice(k ? 2 : 0, k === n - 1 ? 7 : 5), sides(14), PLAIN, hue);
  }
  function teapot(x: number, y: number, h: number, hue: V3): void {
    stand(x, y, 0.06, h);
    lathe(x, y, h, [[0.045, 0], [0.066, 0.02], [0.076, 0.055], [0.062, 0.092], [0.034, 0.104], [0.034, 0.104], [0.03, 0.112], [0.008, 0.117], [0.011, 0.13], [0, 0.137]], sides(20), PLAIN, hue);
    tube([[x - 0.066, y, h + 0.05], [x - 0.1, y, h + 0.072], [x - 0.12, y, h + 0.104]], (v) => 0.014 - 0.007 * v, sides(8), PLAIN, hue);
    const bends = fine ? 10 : 8;
    tube(Array.from({ length: bends + 1 }, (_, k): V3 => { const w = (k / bends) * Math.PI; return [x + Math.cos(w) * 0.062, y, h + 0.09 + Math.sin(w) * 0.1]; }), 0.005, fine ? 6 : 4, METAL, BRASS);
  }
  /** Rolled papers stacked in a pyramid, ends to the reader. */
  function rolls(x: number, y: number, h: number, n: number, k0: number): void {
    stand(x, y, 0.05 * n * 0.5, h);
    const r = 0.024, around = sides(14);
    for (let row = 0; row < n; row++) for (let k = 0; k < n - row; k++) {
      const cx = x + (k - (n - row - 1) / 2) * r * 2.04, cz = h + r + row * r * 1.77, end = y + 0.11 - 0.01 * ((k + row) % 3);
      tube([[cx, y - 0.11, cz], [cx, end, cz]], r, around, pick([SAKURA, WAVES, HEMP, FLECK, SHIPPO], k0 + k + row), pick(HUES, k0 + k * 3 + row * 2));
      grid(around, 1, EDGES, IVORY, (u, v) => ({ p: [cx + Math.cos(u * Math.PI * 2) * r * v, end, cz + Math.sin(u * Math.PI * 2) * r * v], n: [0, 1, 0], u: 0, v: v * r * 0.4 }));
    }
  }
  function wagasa(x: number, y: number, h: number, r: number, hue: V3): void {
    grid(48, 3, WAGASA, hue, (i, v) => {
      const w = i * Math.PI * 2, q = r * (0.02 + 0.98 * v) * (1 - 0.012 * v * (1 - Math.cos(w * 24)));
      return { p: [x + Math.cos(w) * q, y + 0.36 * r * (1 - v ** 1.15), h + Math.sin(w) * q], n: [Math.cos(w) * 0.36, 1, Math.sin(w) * 0.36], u: w, v };
    });
  }
  function chochin(x: number, y: number, h: number, r: number, hang: number): void {
    lathe(x, y, h, Array.from({ length: 23 }, (_, k): P2 => { const v = k / 22; return [r * (0.55 + 0.45 * Math.max(0, Math.sin(v * Math.PI)) ** 0.6) * (k % 2 ? 1 : 0.965), v * r * 2.3]; }), 16, LANTERN, [1.25, 0.86, 0.5], 2.1);
    for (const z of [-0.02, r * 2.3 - 0.002]) lathe(x, y, h + z, [[0, 0], [r * 0.6, 0], [r * 0.6, 0], [r * 0.6, 0.022], [r * 0.6, 0.022], [0, 0.022]], 16, PLAIN, INK);
    tube([[x, y, h + r * 2.3], [x, y, hang]], 0.003, 4, PLAIN, INK);
  }
  /** A paper floor lantern in a wooden frame. */
  function andon(x: number, y: number, h: number, w: number, tall: number): void {
    stand(x, y, w * 0.6, h);
    const a = w / 2;
    box(x - a, x + a, y - a, y + a, h + 0.03, h + tall - 0.012, LANTERN, [1.2, 0.86, 0.52], 0, FOOT);
    for (const p of [-a, a]) for (const q of [-a, a]) box(x + p - 0.007, x + p + 0.007, y + q - 0.007, y + q + 0.007, h, h + tall, WOOD, WALNUT, 0, FOOT);
    for (const z of [0.03, tall * 0.38, tall - 0.012]) for (const s of [-a, a]) {
      box(x - a, x + a, y + s - 0.006, y + s + 0.006, h + z - 0.006, h + z + 0.006, WOOD, WALNUT, 0, ENDS);
      box(x + s - 0.006, x + s + 0.006, y - a, y + a, h + z - 0.006, h + z + 0.006, WOOD, WALNUT, 0, BACK | FRONT);
    }
  }
  /** A glass wind bell with its paper slip. */
  function bell(x: number, y: number, h: number, hue: V3, hang: number, pattern: number): void {
    lathe(x, y, h, [[0.036, 0], [0.047, 0.012], [0.052, 0.035], [0.043, 0.064], [0.02, 0.082], [0, 0.086]], 16, GLASS, hue);
    tube([[x, y, h - 0.1], [x, y, hang]], 0.0016, 3, PLAIN, IVORY);
    within(x, y, 0.55 + rnd() * 0.5, () => box(-0.02, 0.02, -0.0008, 0.0008, h - 0.24, h - 0.09, pattern, hue));
  }

  /** Goods along one shelf, x0 to x1, standing about y. */
  function stock(what: Goods, x0: number, x1: number, y: number, h: number, clear: number, k0: number): void {
    const run = (pitch: number, build: (x: number, k: number, p: number) => void) => {
      const n = Math.max(1, Math.floor((x1 - x0) / pitch)), p = (x1 - x0) / n;
      for (let k = 0; k < n; k++) build(x0 + (k + 0.5) * p, k + k0, p);
    };
    const head = Math.min(clear - 0.05, 0.3);
    switch (what) {
      case "books":
        for (let x = x0, k = k0; x < x1 - 0.03; k++) {
          const w = 0.016 + 0.013 * rnd(), tall = head * (0.66 + 0.3 * pick([0.2, 0.9, 0.55, 1], k >> 3));
          box(x, x + w, y - 0.08, y + 0.075, h, h + tall, k % 4 ? PLAIN : pick([WAVES, HEMP, SAKURA], k >> 2), pick(HUES, (k >> 2) * 3 + k0), 0, FOOT | BACK);
          front(x + 0.003, x + w - 0.003, y + 0.0765, h + tall * 0.68, h + tall * 0.82, PLAIN, k % 3 ? IVORY : GOLD);
          x += w + 0.0015 + (k % 17 === 16 ? 0.05 : 0);
        }
        break;
      case "inks": run(0.082, (x, k) => {
        ink(x, y + 0.05, h, pick(INKS, k));
        if (head > 0.17) { box(x - 0.033, x + 0.033, y - 0.1, y - 0.03, h, h + 0.09, FLECK, pick(INKS, k), 0, FOOT); ink(x, y - 0.065, h + 0.09, pick(INKS, k)); }
      }); break;
      case "tapes": run(0.085, (x, k) => { tapes(x, y + 0.045, h, 2 + (k % 4), k); if (k % 2) tapes(x + 0.03, y - 0.045, h, 5 + (k % 3), k + 5); }); break;
      case "gifts": run(0.19, (x, k, p) => gift(x, y, h, p * 0.8, 0.15, head * (0.35 + 0.4 * rnd()), WAVES + (k * 3) % 8, pick(HUES, k * 3), pick([GOLD, IVORY, RED, INK], k))); break;
      case "rolls": run(0.23, (x, k) => rolls(x, y, h, head > 0.2 ? 4 : 3, k * 2)); break;
      case "stacks": run(0.18, (x, k) => books(x, y, h, 0.14, 0.18, 3 + (k * 2) % 4, k * 2, false)); break;
      case "cups": run(0.1, (x, k) => (k % 5 === 2 ? teapot(x, y, h, pick([TEAL, RED, INK, INDIGO], k)) : cups(x, y, h, 1 + (k % 3), pick([IVORY, SKY, RUST, MATCHA, INDIGO], k * 2)))); break;
      case "kokeshi": run(0.105, (x, k) => kokeshi(x, y + 0.02 * (k % 2), h, head * (k % 3 === 1 ? 3.6 : 4.4), pick([SAKURA, WAVES, HEMP, ARROWS, CHECK], k), pick([RED, INDIGO, MATCHA, PLUM, GOLD, TEAL], k))); break;
      case "temari": run(0.14, (x, k) => temari(x, y, h, Math.min(0.066, head * 0.4), pick([RED, INDIGO, MATCHA, PLUM, GOLD, TEAL, PINK], k))); break;
      case "daruma": run(0.12, (x, k) => daruma(x, y, h, Math.min(0.054, head * 0.44) * (0.85 + 0.15 * (k % 2)), pick([RED, RED, GOLD, RED, IVORY], k))); break;
      case "fans": run(0.34, (x, k) => fan(x, y, h, Math.min(0.165, head * 0.84), pick([RED, INDIGO, GOLD, TEAL, PINK], k))); break;
      case "bundles": run(0.25, (x, k) => bundle(x, y, h, Math.min(1, head * 4.6), pick([HEMP, WAVES, SHIPPO, SAKURA, ARROWS], k), pick([INDIGO, RED, MATCHA, PLUM, TEAL], k))); break;
    }
    foot = -1;
  }
  /** Fitted shelving `w` wide and centred, its back on y = 0: lit washi, boards with brass lips, uprights, drawers under. */
  function unit(w: number, levels: readonly number[], deep: number, goods: readonly Goods[], k0: number): void {
    const a = -w / 2, b = w / 2, base = levels[0]!, head = levels.at(-1)!;
    box(a, b, 0.002, deep, 0.06, base - 0.024, WOOD, WALNUT, 0, BACK | FOOT | TOP);
    const n = Math.max(2, Math.round(w / 0.46)), p = w / n, rows: P2[] = base > 0.6 ? [[0.1, base * 0.52], [base * 0.52 + 0.02, base - 0.05]] : [[0.09, base - 0.05]];
    for (let k = 0; k < n; k++) for (const [h0, h1] of rows) {
      box(a + k * p + 0.012, a + (k + 1) * p - 0.012, deep, deep + 0.014, h0, h1, WOOD, [0.27, 0.15, 0.075], 0.005, BACK);
      box(a + (k + 0.5) * p - 0.04, a + (k + 0.5) * p + 0.04, deep + 0.014, deep + 0.026, h1 - 0.045, h1 - 0.034, METAL, BRASS, 0, BACK);
    }
    goods.forEach((what, i) => {
      const h = levels[i]!, next = levels[i + 1]!;
      strip = next - 0.03;
      front(a, b, 0.004, h, next - 0.02, GLOW, [1, 0.96, 0.88]);
      stock(what, a + 0.05, b - 0.05, deep * 0.52, h, next - 0.022 - h, k0 + i * 4);
      box(a, b, 0.006, deep - 0.004, h - 0.022, h, WOOD, PALE, 0, BACK | FRONT | ENDS);
      box(a, b, deep - 0.004, deep + 0.002, h - 0.023, h + 0.002, METAL, BRASS, 0, ENDS);
      strip = 0;
      box(a + 0.02, b - 0.02, deep - 0.035, deep - 0.02, next - 0.029, next - 0.0225, LAMP, [1.5, 1.2, 0.8], 0, TOP | ENDS);
    });
    box(a, b, 0.006, deep, head - 0.022, head + 0.012, WOOD, WALNUT, 0.004, BACK);
    const posts = Math.max(1, Math.round(w / 0.95));
    for (let k = 0; k <= posts; k++) { const x = a + (w * k) / posts; box(x - 0.014, x + 0.014, 0.003, deep + 0.004, 0.06, head + 0.012, WOOD, WALNUT, 0, BACK | FOOT); }
  }
  /** A framed sheet of patterned paper on the end of an island. */
  function endPanel(head: number, pattern: number, hue: V3): void {
    foot = -1;
    box(-0.2, 0.2, 0.002, 0.01, 0.16, head, pattern, hue, 0, BACK);
    for (const s of [-1, 1]) box(s * 0.206 - 0.008, s * 0.206 + 0.008, 0.002, 0.02, 0.144, head + 0.016, METAL, BRASS, 0, BACK);
    for (const h of [0.152, head + 0.008]) box(-0.2, 0.2, 0.002, 0.02, h - 0.008, h + 0.008, METAL, BRASS, 0, BACK);
  }
  /** A hanging shelf in the window, on brass rods from the ceiling. */
  function hung(x: number, y: number, w: number, d: number, h: number, build: (h: number) => void): void {
    foot = -1;
    box(x - w / 2, x + w / 2, y - d / 2, y + d / 2, h - 0.02, h - 0.002, WOOD, OAK, 0.004);
    for (const p of [-1, 1]) for (const q of [-1, 1]) tube([[x + p * (w / 2 - 0.03), y + q * (d / 2 - 0.025), h - 0.03], [x + p * (w / 2 - 0.03), y + q * (d / 2 - 0.025), CEIL]], 0.0035, 5, METAL, BRASS);
    build(h);
    top(x - w / 2 + 0.004, x + w / 2 - 0.004, y - d / 2 + 0.004, y + d / 2 - 0.004, h, WOOD, OAK);
  }

  /** The shell of a room in its own frame: origin at the middle of the glass, y towards the passage. */
  function shell(half: number, side: V3): void {
    const w = half + SIDE;
    foot = -1; strip = 0;
    grid(12, 8, FLOOR, OAK, (u, v) => ({ p: [(u * 2 - 1) * w, -DEEP * v, 0], n: [0, 0, 1], u: 0, v: 0, ao: 0.55 + 0.45 * Math.min(1, 5 * Math.min(u, 1 - u, 1 - v)) }));
    quad([-w, -DEEP, 0], [w, -DEEP, 0], [w, -DEEP, CEIL], [-w, -DEEP, CEIL], [0, 1, 0], WALL, side);
    for (const s of [-1, 1]) quad([s * w, 0, 0], [s * w, -DEEP, 0], [s * w, -DEEP, CEIL], [s * w, 0, CEIL], [-s, 0, 0], WALL, side);
    quad([-w, 0, CEIL], [w, 0, CEIL], [w, -DEEP, CEIL], [-w, -DEEP, CEIL], [0, 0, -1], WALL, [0.58, 0.5, 0.38]);
    // Cedar slats across the ceiling, lit from between, and a row of brass spots behind the glass.
    for (let y = 0.62; y < DEEP; y += 0.19) box(-w, w, -y - 0.035, -y, CEIL - 0.09, CEIL - 0.004, WOOD, OAK, 0, ENDS);
    for (const y of [1.0, 1.76]) box(-w + 0.3, w - 0.3, -y - 0.045, -y - 0.02, CEIL - 0.03, CEIL - 0.012, LAMP, [1.5, 1.22, 0.84]);
    for (let x = -half + 0.35; x < half; x += 0.62) {
      lathe(x, -0.42, CEIL - 0.11, [[0.026, 0], [0.034, 0.004], [0.036, 0.1], [0.036, 0.11]], 12, METAL, BRASS);
      lathe(x, -0.42, CEIL - 0.108, [[0, -0.004], [0.026, -0.001]], 12, LAMP, [1.7, 1.42, 1]);
    }
    // The deck behind the glass.
    box(-half, half, -0.68, -0.006, 0.05, SILL - 0.012, WOOD, WALNUT, 0, TOP);
    box(-half, half, -0.686, -0.004, SILL - 0.014, SILL - 0.003, METAL, BRASS);
  }
  const riser = (x: number, y: number, w: number, d: number, h0: number, h1: number, hue: V3) => { stand(x, y, Math.min(w, d) * 0.6, h0); box(x - w / 2, x + w / 2, y - d / 2, y + d / 2, h0, h1, WOOD, hue, 0.004, FOOT); foot = -1; };
  /** What stands in the depth of the room. */
  const beyond = (build: () => void) => { fine = false; build(); fine = true; };
  const DECK = SILL + 0.002;
  /** Goods in the window turn a little south, towards the long view up the passage. */
  const face = 0.62;

  function stationery(half: number): void {
    shell(half, [0.05, 0.13, 0.125]);
    // First pane: an open notebook over a line of inks.
    within(-half + 0.52, -0.42, face * 0.6, () => openBook(0, 0, DECK, 0.17, 0.25));
    for (let k = 0; k < 8; k++) ink(-half + 0.17 + k * 0.098, -0.11 - 0.018 * (k % 2), DECK, pick(INKS, k), 1.12);
    pencils(-half + 0.17, -0.4, DECK, 0);
    within(-half + 0.92, -0.42, face, () => books(0, 0, DECK, 0.16, 0.22, 8, 1));
    // Second: stepped oak with tapes; the pens in front.
    const b = -half + 1.62;
    riser(b, -0.5, 0.86, 0.2, DECK, DECK + 0.2, OAK); riser(b, -0.33, 0.86, 0.14, DECK, DECK + 0.1, OAK);
    for (let k = 0; k < 10; k++) { tapes(b - 0.38 + k * 0.084, -0.33, DECK + 0.1, 2 + (k * 2) % 3, k); tapes(b - 0.38 + k * 0.084, -0.5, DECK + 0.2, 4 + (k % 3), k + 3); }
    for (let k = 0; k < 4; k++) within(b - 0.32 + k * 0.21, -0.14, 0.12, () => pen(0, 0, DECK, pick([INDIGO, RED, TEAL, PLUM], k)));
    // Third: a paper lantern, wrapped boxes, rolls of washi.
    const c = -half + 2.62;
    andon(c - 0.2, -0.42, DECK, 0.24, 0.62);
    within(c + 0.2, -0.45, 0.2, () => { gift(0, 0, DECK, 0.3, 0.24, 0.13, HEMP, INDIGO, GOLD); gift(0, 0, DECK + 0.13, 0.22, 0.18, 0.1, SAKURA, PINK, RED); gift(0, 0, DECK + 0.23, 0.13, 0.12, 0.08, FLECK, TEAL, GOLD); });
    within(c + 0.02, -0.15, 0.5, () => rolls(0, 0, DECK, 3, 2)); pencils(c + 0.4, -0.16, DECK, 1); within(c - 0.33, -0.14, 0.3, () => books(0, 0, DECK, 0.13, 0.17, 4, 4));
    // Fourth: a stair of inks and a stack of notebooks.
    const d = half - 0.62;
    for (let j = 0; j < 4; j++) {
      riser(d, -0.18 - j * 0.12, 0.8, 0.12, DECK, DECK + 0.05 + j * 0.075, j % 2 ? PALE : OAK);
      for (let k = 0; k < 9; k++) ink(d - 0.35 + k * 0.0875, -0.18 - j * 0.12, DECK + 0.05 + j * 0.075, pick(INKS, k + j * 3), 1.05);
    }
    within(half - 0.12, -0.34, face, () => books(0, 0, DECK, 0.13, 0.18, 11, 6));
    top(-half + 0.002, half - 0.002, -0.68, -0.008, DECK - 0.001, WOOD, PALE);
    hung(b, -0.33, 0.9, 0.24, 1.08, (h) => { stock("tapes", b - 0.42, b - 0.06, -0.33, h, 0.4, 3); within(b + 0.2, -0.33, face * 0.5, () => openBook(0, 0.05, h, 0.1, 0.15)); });
    hung(d, -0.33, 0.86, 0.24, 1.28, (h) => { for (let k = 0; k < 4; k++) within(d - 0.3 + k * 0.2, -0.33, face * 0.6, () => gift(0, 0, h, 0.15, 0.15, 0.09 + 0.05 * (k % 2), pick([WAVES, SAKURA, SHIPPO, HEMP], k), pick([RED, INDIGO, GOLD, PLUM], k), pick([GOLD, IVORY], k))); });
    // Origami cranes in flight across the glass.
    for (let k = 0; k < 15; k++) crane(-half + 0.28 + k * 0.29, -0.2 - 0.32 * ((k * 5) % 7) / 6, 1.62 + 0.24 * Math.sin(k * 1.15) + 0.04 * (k % 2), 0.15 + 0.04 * ((k * 3) % 4) / 3, Math.PI - 0.75 + 0.5 * Math.sin(k * 2.1), pick([SAKURA, WAVES, HEMP, FLECK, SHIPPO, CHECK], k), pick([RED, IVORY, INDIGO, GOLD, PINK, TEAL, IVORY], k), CEIL);
    // Two islands end-on to the glass, stocked on the side seen from the south; notebooks and lamps on top.
    beyond(() => {
      for (const [x, k] of [[-0.62, 0], [0.86, 5]] as const) {
        within(x, -1.5, Math.PI / 2, () => unit(1.15, [0.4, 0.68, 0.98, 1.2], 0.26, k ? ["rolls", "stacks", "inks"] : ["stacks", "books", "tapes"], k));
        within(x + 0.01, -1.5, -Math.PI / 2, () => unit(1.15, [0.4, 0.68, 0.98, 1.2], 0.26, ["books", "stacks", "gifts"], k + 7));
        within(x + 0.005, -0.909, 0, () => endPanel(1.14, k ? SAKURA : WAVES, k ? PLUM : INDIGO));
        for (let j = 0; j < 3; j++) within(x, -1.12 - j * 0.36, Math.PI / 2, () => (j === 1 ? andon(0, 0, 1.214, 0.13, 0.27) : books(0, 0, 1.214, 0.15, 0.2, 3 + j * 2, j * 3 + k)));
        foot = -1;
      }
      within(half + SIDE - 0.004, -1.32, Math.PI / 2, () => unit(2.3, [0.5, 0.78, 1.06, 1.36, 1.7, 2.1], 0.3, ["stacks", "rolls", "inks", "books", "gifts"], 2));
      within(-half - SIDE + 0.004, -1.32, -Math.PI / 2, () => unit(2.3, [0.5, 0.78, 1.06, 1.36, 1.7, 2.1], 0.3, ["rolls", "stacks", "tapes", "books", "gifts"], 6));
      within(0, -DEEP + 0.004, 0, () => unit(2 * half - 0.2, [0.62, 0.92, 1.24, 1.58, 2.05], 0.3, ["stacks", "inks", "books", "gifts"], 9));
    });
  }

  function giftRoom(half: number): void {
    shell(half, [0.21, 0.05, 0.035]);
    // Along the glass: cloth bundles, a painted umbrella, dolls on a stair, fans, thread balls.
    const a = -half + 0.5;
    riser(a + 0.05, -0.46, 0.72, 0.3, DECK, DECK + 0.14, OAK);
    within(a - 0.15, -0.46, face * 0.7, () => bundle(0, 0, DECK + 0.14, 1.25, HEMP, INDIGO)); within(a + 0.22, -0.46, face * 0.7, () => bundle(0, 0, DECK + 0.14, 1.1, SHIPPO, RED));
    within(a - 0.26, -0.16, face * 0.7, () => bundle(0, 0, DECK, 0.85, SAKURA, PLUM)); temari(a + 0.02, -0.17, DECK, 0.062, GOLD); temari(a + 0.17, -0.14, DECK, 0.052, TEAL); temari(a + 0.3, -0.18, DECK, 0.06, RED);
    const b = -half + 1.52;
    within(b, -0.46, face, () => { wagasa(0, 0, DECK + 0.47, 0.46, RED); box(-0.12, 0.12, -0.16, -0.1, DECK, DECK + 0.5, WOOD, WALNUT, 0.004); });
    daruma(b - 0.3, -0.15, DECK, 0.075, RED); daruma(b - 0.12, -0.13, DECK, 0.055, GOLD); daruma(b + 0.03, -0.15, DECK, 0.065, RED); within(b + 0.28, -0.16, face, () => gift(0, 0, DECK, 0.17, 0.13, 0.08, WAVES, TEAL, GOLD));
    const c = 0.02;
    for (let j = 0; j < 3; j++) {
      riser(c, -0.2 - j * 0.16, 0.86, 0.16, DECK, DECK + 0.05 + j * 0.11, j % 2 ? PALE : OAK);
      for (let k = 0; k < 7; k++) kokeshi(c - 0.36 + k * 0.12 + 0.02 * (j % 2), -0.2 - j * 0.16, DECK + 0.05 + j * 0.11, 0.92 + 0.22 * ((k + j) % 3) / 2, pick([SAKURA, WAVES, HEMP, ARROWS, CHECK], k + j * 2), pick([RED, INDIGO, MATCHA, PLUM, GOLD, TEAL], k * 2 + j));
    }
    const d = 1.04;
    riser(d, -0.5, 0.84, 0.2, DECK, DECK + 0.16, WALNUT);
    for (const [x, hue] of [[-0.2, INDIGO], [0.2, GOLD]] as const) within(d + x, -0.5, face * 0.8, () => fan(0, 0, DECK + 0.16, 0.27, hue));
    within(d - 0.22, -0.2, 0.3, () => { box(-0.17, 0.17, -0.1, 0.1, DECK, DECK + 0.014, PLAIN, INK, 0.004); teapot(-0.05, 0, DECK + 0.014, TEAL); cups(0.08, 0.04, DECK + 0.014, 1, IVORY); cups(0.1, -0.05, DECK + 0.014, 1, IVORY); });
    for (let k = 0; k < 3; k++) temari(d + 0.12 + k * 0.13, -0.17 - 0.03 * (k % 2), DECK, 0.055, pick([PINK, INDIGO, MATCHA], k));
    const e = half - 0.48;
    andon(e + 0.24, -0.42, DECK, 0.24, 0.7);
    within(e - 0.14, -0.44, 0.35, () => { gift(0, 0, DECK, 0.34, 0.26, 0.15, SHIPPO, PLUM, GOLD); gift(0, 0, DECK + 0.15, 0.25, 0.2, 0.11, WAVES, INDIGO, IVORY); bundle(0, 0, DECK + 0.26, 0.85, SAKURA, RED); });
    for (let k = 0; k < 4; k++) daruma(e - 0.28 + k * 0.15, -0.13, DECK, 0.052, k % 2 ? RED : IVORY);
    top(-half + 0.002, half - 0.002, -0.68, -0.008, DECK - 0.001, WOOD, PALE);
    hung(c, -0.36, 0.9, 0.22, 1.32, (h) => { for (let k = 0; k < 5; k++) temari(c - 0.34 + k * 0.17, -0.36, h, 0.062, pick([RED, INDIGO, GOLD, PLUM, TEAL], k)); });
    // Wind bells and round lanterns above.
    for (let k = 0; k < 13; k++) if (Math.abs(-half + 0.35 + k * 0.36 - c) > 0.5) bell(-half + 0.35 + k * 0.36, -0.17 - 0.09 * (k % 3), 1.68 + 0.09 * Math.sin(k * 1.9), pick(BELLS, k), CEIL, pick([WAVES, SAKURA, FLECK, STRIPE], k));
    for (let k = 0; k < 4; k++) chochin(-1.75 + k * 1.16, -1.05 - 0.25 * (k % 2), 1.6 + 0.05 * (k % 2), 0.15, CEIL);
    beyond(() => {
      for (const [x, k] of [[-0.95, 1], [0.95, 6]] as const) {
        within(x, -1.56, Math.PI / 2, () => unit(1.05, [0.42, 0.72, 1.02], 0.27, k > 3 ? ["bundles", "cups"] : ["gifts", "temari"], k));
        within(x + 0.01, -1.56, -Math.PI / 2, () => unit(1.05, [0.42, 0.72, 1.02], 0.27, ["bundles", "kokeshi"], k + 4));
        within(x + 0.005, -1.019, 0, () => endPanel(0.96, k > 3 ? HEMP : SHIPPO, k > 3 ? TEAL : RED));
        for (let j = 0; j < 3; j++) within(x, -1.2 - j * 0.35, Math.PI / 2 - 0.2, () => (j === 1 ? fan(0, 0, 1.036, 0.2, k > 3 ? RED : TEAL) : bundle(0, 0, 1.036, 0.95, j ? SAKURA : WAVES, j ? INDIGO : GOLD)));
        foot = -1;
      }
      within(half + SIDE - 0.004, -1.32, Math.PI / 2, () => {
        unit(2.3, [0.5, 0.8, 1.08, 1.36, 1.64], 0.3, ["bundles", "cups", "daruma", "kokeshi"], 3);
        wagasa(-0.62, 0.05, 2.0, 0.34, INDIGO); wagasa(0.08, 0.05, 2.02, 0.34, GOLD); wagasa(0.78, 0.05, 2.0, 0.34, RED);
      });
      within(-half - SIDE + 0.004, -1.32, -Math.PI / 2, () => unit(2.3, [0.5, 0.8, 1.08, 1.36, 1.7, 2.08], 0.3, ["bundles", "gifts", "temari", "kokeshi", "fans"], 5));
      within(0, -DEEP + 0.004, 0, () => unit(2 * half - 0.2, [0.62, 0.92, 1.24, 1.6, 2.05], 0.3, ["cups", "kokeshi", "fans", "gifts"], 8));
    });
  }

  /** Joinery inside the reveal, all of it between the pane and the wall's face. */
  function joinery([a, b]: readonly [number, number]): void {
    room = 2; strip = 0; foot = -1; F = { x: 0, y: 0, c: 1, s: 0 };
    const back = G + 0.001, x0 = a - 0.01, x1 = b + 0.01, mid = (back + FACE) / 2;
    // Dark stone toe, reeded teal riser, bronze sill.
    box(x0, x1, back, FACE - 0.006, -0.02, 0.075, PLAIN, [0.045, 0.06, 0.055], 0.004, BACK | ENDS);
    box(x0, x1, back, mid - 0.006, 0.07, SILL - 0.02, PLAIN, TEAL, 0, BACK | ENDS | FOOT | TOP);
    const n = Math.round((b - a) / 0.052), w = (b - a) / n;
    for (let i = 0; i < n; i++) grid(5, 1, PLAIN, TEAL, (u, v) => { const x = (u * 2 - 1) * 1.3; return { p: [a + (i + u) * w, mid - 0.006 + 0.022 * (Math.cos(x) - Math.cos(1.3)), 0.075 + v * (SILL - 0.105)], n: [Math.sin(x), Math.cos(x), 0], u: 0, v: 0 }; });
    box(x0, x1, back, FACE, SILL - 0.03, SILL, METAL, BRONZE, 0.006, BACK | ENDS);
    box(x0, x1, FACE - 0.012, FACE - 0.001, SILL - 0.0385, SILL - 0.0305, METAL, BRASS, 0, BACK | ENDS);
    // Posts and mullions with a brass bead.
    const panes = a < 12 ? 4 : 5;
    for (let i = 0; i <= panes; i++) {
      const s = a + ((b - a) * i) / panes, l = i === 0 ? x0 : i === panes ? b - 0.038 : s - 0.014, r = i === 0 ? a + 0.038 : i === panes ? x1 : s + 0.014;
      box(l, r, back, FACE - 0.008, SILL - 0.004, 2.282, METAL, BRONZE, 0.004, BACK | FOOT | TOP);
      const m = i === 0 ? r - 0.009 : i === panes ? l + 0.009 : s;
      box(m - 0.004, m + 0.004, FACE - 0.009, FACE - 0.002, SILL, 2.07, METAL, BRASS, 0.002, BACK | FOOT | TOP);
    }
    // Transom: hemp-leaf lattice over lit paper.
    const h0 = HEAD + 0.024, h1 = 2.262;
    box(x0, x1, back, FACE - 0.004, HEAD - 0.004, h0, METAL, BRONZE, 0.005, BACK | ENDS);
    box(x0, x1, back, FACE - 0.001, h1, 2.2885, METAL, BRONZE, 0.005, BACK | ENDS);
    strip = 9;
    quad([a, back + 0.002, h0 - 0.004], [b, back + 0.002, h0 - 0.004], [b, back + 0.002, h1 + 0.004], [a, back + 0.002, h1 + 0.004], [0, 1, 0], GLOW, [0.98, 0.9, 0.76]);
    strip = 0;
    const cells = Math.round((b - a) / 0.112), c = (b - a) / cells, hm = (h0 + h1) / 2, y = FACE - 0.022;
    const bar = (p: P2, q: P2, r: number) => {
      const dx = q[0] - p[0], dh = q[1] - p[1], l = Math.hypot(dx, dh), nx = (-dh / l) * r, nh = (dx / l) * r;
      quad([p[0] - nx, y, p[1] - nh], [q[0] - nx, y, q[1] - nh], [q[0] + nx, y, q[1] + nh], [p[0] + nx, y, p[1] + nh], [0, 1, 0], WOOD, PALE);
      quad([p[0] - nx, y, p[1] - nh], [q[0] - nx, y, q[1] - nh], [q[0] - nx, y - 0.012, q[1] - nh], [p[0] - nx, y - 0.012, p[1] - nh], [-nx, 0, -nh], WOOD, PALE);
    };
    bar([a, hm], [b, hm], 0.0028);
    for (let k = 0; k < cells; k++) {
      const l = a + k * c, r = l + c, m = (l + r) / 2;
      if (k) box(l - 0.0034, l + 0.0034, y - 0.013, y + 0.001, h0, h1, WOOD, PALE, 0, BACK | FOOT | TOP);
      for (const [f, g] of [[h0, hm], [hm, h1]] as const) { bar([l, f], [r, g], 0.0022); bar([l, g], [r, f], 0.0022); bar([m, f], [m, g], 0.0018); }
    }
  }

  BAYS.forEach(([a, b], i) => {
    room = i; feet = [];
    F = { x: (a + b) / 2, y: G, c: 1, s: 0 };
    (i ? giftRoom : stationery)((b - a) / 2);
  });
  BAYS.forEach(joinery);
  return { pos, nrm, st, tint, info, index };
}

/** The model for the renderer: world positions, normals kept in the passage frame, and no vertex that no face uses. */
function shopsGeometry(): THREE.BufferGeometry {
  const m = model(), map = new Int32Array(m.pos.length / 3).fill(-1), used: number[] = [];
  const index = m.index.map((i) => { if (map[i]! < 0) map[i] = used.push(i) - 1; return map[i]!; });
  const count = used.length, pos = new Float32Array(count * 3), face = new Int8Array(count * 4), tint = new Uint8Array(count * 4), st = new Float32Array(count * 2), info = new Float32Array(count * 4);
  used.forEach((from, i) => {
    pos.set(vaultPoint(m.pos[from * 3]!, m.pos[from * 3 + 1]!, m.pos[from * 3 + 2]!), i * 3);
    for (let k = 0; k < 3; k++) {
      face[i * 4 + k] = Math.round(m.nrm[from * 3 + k]! * 127);
      tint[i * 4 + k] = Math.round(Math.sqrt(Math.min(2, m.tint[from * 4 + k]!) / 2) * 255);
    }
    tint[i * 4 + 3] = Math.round(m.tint[from * 4 + 3]! * 255);
    for (let k = 0; k < 2; k++) st[i * 2 + k] = m.st[from * 2 + k]!;
    for (let k = 0; k < 4; k++) info[i * 4 + k] = m.info[from * 4 + k]!;
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  geometry.setAttribute("face", new THREE.BufferAttribute(face, 4, true));
  geometry.setAttribute("tint", new THREE.BufferAttribute(tint, 4, true));
  geometry.setAttribute("st", new THREE.BufferAttribute(st, 2));
  // Surface, room (2: the joinery), lit strip over it, height of what it stands on.
  geometry.setAttribute("info", new THREE.BufferAttribute(info, 4));
  geometry.setIndex(index);
  return geometry;
}

function panesGeometry(): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(BAYS.flatMap(([a, b]) => {
    const l = a + EDGE, r = b - EDGE, corners: P2[] = [[l, SILL], [r, SILL], [r, HEAD], [l, SILL], [r, HEAD], [l, HEAD]];
    return corners.flatMap(([s, h]) => vaultPoint(s, G + 0.004, h));
  }), 3));
  return geometry;
}

const f = (v: number) => v.toFixed(5);
const WINS = BAYS.map(([a, b]) => `vec4(${[a + EDGE, b - EDGE, SILL, HEAD].map(f).join(",")})`);
const LOCAL = /* glsl */ `
  const vec3 AX_S = vec3(${f(DX)},0.,${f(DZ)}), AX_T = vec3(${f(TX)},0.,${f(TZ)}), ORIGIN = vec3(${f(OX)},${f(FLOOR_Y)},${f(OZ)});
  const float GLASS_T = ${f(G)};
  vec3 toLocal(vec3 v){ return vec3(dot(v,AX_S),dot(v,AX_T),v.y); }
  // As the passage's own lining: an indoor close-up, not drawn from the street or from far down the halls.
  bool away(vec3 e){ return e.z>3.7 || e.z<-2. || length(e.xy-vec2(14.4,0.))>70.; }`;
const NOISE = /* glsl */ `
  ${astraNoiseGLSL}
  float edge(float d, float w){ return 1.-smoothstep(-w,w,d); }
  // Overlapping waves; p in scales, w the width of a pixel.
  float waves(vec2 p, float w){
    float r = floor(p.y*2.), d = length(vec2(fract(p.x+.5*mod(r,2.))-.5,p.y-r*.5));
    if (d>.5) { r += 1.; d = length(vec2(fract(p.x+.5*mod(r,2.))-.5,p.y-r*.5)); }
    return edge(abs(fract(d*6.)-.5)-.22,w*6.);
  }`;
/** Joinery and rooms: one material, branching on the surface. */
const shopsMaterial = () => new THREE.ShaderMaterial({
  name: "astra-ikb-gallery",
  vertexShader: /* glsl */ `
    attribute vec4 face, tint, info;
    attribute vec2 st;
    varying vec4 what;
    varying vec3 col, q, n, eye, clip;
    varying vec2 uvs;
    varying float ao;
    ${LOCAL}
    void main(){
      vec3 world = (modelMatrix*vec4(position,1.)).xyz;
      what = info; col = tint.rgb*tint.rgb*2.; ao = tint.a; uvs = st; n = face.xyz;
      q = toLocal(world-ORIGIN);
      eye = toLocal(cameraPosition-ORIGIN);
      gl_Position = projectionMatrix*viewMatrix*vec4(world,1.);
      clip = vec3(gl_Position.zw,projectionMatrix[3][2]);
      if (away(eye) || (info.y<1.5 && eye.y<GLASS_T+.02)) gl_Position = vec4(0.,0.,2.,1.);
    }`,
  fragmentShader: /* glsl */ `
    varying vec4 what;
    varying vec3 col, q, n, eye, clip;
    varying vec2 uvs;
    varying float ao;
    const float GLASS_T = ${f(G)};
    ${NOISE}
    float cloth(int id, vec2 p, float px){
      float c = id==10 ? .034 : id==11 ? .03 : id==12 ? .036 : id==13 ? .022 : id==14 ? .026 : id==15 ? .011 : id==16 ? .034 : .02;
      vec2 g = p/c;
      float w = max(px/c,.001), v = 0., mean = .4;
      if (id==10) v = waves(g,w);
      else if (id==11) {
        // Hemp leaf: a triangular net and the one turned 30 degrees.
        float d = 1.;
        for (int i=0;i<3;i++) {
          float a = float(i)*1.0472;
          d = min(d,abs(fract(dot(g,vec2(cos(a),sin(a))))-.5));
          d = min(d,abs(fract(dot(g,vec2(-sin(a),cos(a)))*.57735)-.5)*1.732);
        }
        v = edge(d-.045,w); mean = .3;
      } else if (id==12) {
        float d = min(abs(length(fract(g)-.5)-.5),abs(length(fract(g+.5)-.5)-.5));
        v = max(edge(d-.045,w),edge(length(fract(g+vec2(.5,0.))-.5)-.07,w)); mean = .28;
      } else if (id==13) { vec2 s = smoothstep(-w,w,.25-abs(fract(g*.5)-.5)); v = s.x+s.y-2.*s.x*s.y; mean = .5; }
      else if (id==14) {
        float x = fract(g.x)-.5, up = mod(floor(g.x),2.);
        v = edge(abs(fract(g.y*.5+(up*2.-1.)*abs(x)*.5+up*.5)-.5)-.25,w*.7)*edge(abs(abs(x)-.0)-.47,w); mean = .5;
      } else if (id==15) { v = edge(abs(fract(g.x+g.y*.0)-.5)-.16,w); mean = .32; }
      else if (id==16) {
        vec2 i = floor(g), r = fract(g)-.5-.18*(vec2(hash(i),hash(i+7.))-.5);
        float a = atan(r.y,r.x)+6.28*hash(i+3.), l = length(r), petal = .34*(.62+.38*abs(cos(a*2.5)));
        v = edge(l-petal,w)*(1.-.8*edge(l-.055,w)); mean = .24;
      } else { v = smoothstep(.79,.83,noise(g*3.1))+.35*smoothstep(.6,.9,noise(g*vec2(.6,7.))); mean = .14; }
      return mix(clamp(v,0.,1.),mean,smoothstep(.22,.6,w));
    }
    void main(){
      int id = int(what.x+.5);
      vec3 V = eye-q;
      float dist = length(V), px = max(length(fwidth(q)),1e-5), wu = max(fwidth(uvs.x),1e-5), wv = max(fwidth(uvs.y),1e-5), m = 1.;
      V /= max(dist,1e-4);
      bool inside = what.y<1.5;
      if (inside) {
        vec4 win = what.y<.5 ? ${WINS[0]} : ${WINS[1]};
        float k = (eye.y-GLASS_T)/max(eye.y-q.y,1e-4);
        vec2 w = mix(eye.xz,q.xz,k);
        if (k<=0. || k>1. || w.x<win.x || w.x>win.y || w.y<win.z || w.y>win.w) discard;
        // The room is folded into the gap between the pane and the blank behind it (or the reveal, when that comes
        // first), in the order the sight line meets things.
        float behind = dist*(1.-k), room = min(.085/max(V.y,1e-3),(V.x<0. ? win.y+${f(EDGE - 0.002)}-w.x : w.x-win.x+${f(EDGE - 0.002)})/max(abs(V.x),1e-3));
        m = k+room*behind/(behind+2.)/max(dist,1e-4);
      }
      gl_FragDepth = clamp(.5+.5*(clip.z+m*(clip.x-clip.z))/max(m*clip.y,1e-5),0.,1.);

      vec3 N = normalize(n), albedo = col, extra = vec3(0.), E;
      float z = GLASS_T-q.y, gloss = .045, sharp = 60., near = 1.-smoothstep(.0015,.008,px), seen = 1.;
      // Light: spots behind the glass, the slatted ceiling, the strip over each shelf, and a little from the passage.
      vec3 L1 = vec3(0.,GLASS_T-.42-q.y,2.5-q.z), L2 = vec3(0.,GLASS_T-1.4-q.y,2.5-q.z);
      if (inside) {
        float a = dot(L1,L1), b = dot(L2,L2);
        E = vec3(.27,.222,.16)*(.85+.25*N.z);
        E += vec3(1.,.86,.65)*2.3*max(dot(N,L1)/sqrt(a)+.22,0.)/(1.22*(a*.62+.5))*(.82+.18*cos((q.x-.35)*10.13));
        E += vec3(1.,.83,.6)*1.25*max(dot(N,L2)/sqrt(b)+.2,0.)/(1.2*(b*.7+.6));
        if (what.z>.01) E += vec3(1.,.83,.58)*(.16+.85*exp(-5.*max(what.z-q.z,0.)))*(.8+.2*N.z);
        E += vec3(.17,.15,.12)*max(N.y,0.)*exp(-z/.8);
        if (what.w>=0. && N.z<.8) seen = mix(.42,1.,smoothstep(0.,.05,q.z-what.w));
        E *= ao*seen*(1.-.22*smoothstep(1.,2.6,z));
      } else E = vec3(.66,.55,.41)*(.55+.22*N.z+.38*max(N.y,0.))*(.7+.3*smoothstep(0.,1.4,q.z));

      if (id==1) {
        vec2 g = abs(N.z)>.6 ? q.xy : abs(N.x)>.6 ? q.yz : q.xz;
        float warp = noise(g*vec2(1.3,4.)+col.r*31.), grain = noise(vec2(g.x*2.2+col.r*50.,g.y*46.+6.*warp))*.62+noise(vec2(g.x*7.,g.y*190.))*.38;
        albedo *= .64+.7*mix(.5,grain,smoothstep(.02,.004,px)); sharp = 26.;
      } else if (id==3) {
        float fibre = noise(vec2(q.x*24.+q.y*24.+3.*noise(q.xz*8.),q.z*170.))-.5, down = max(what.z-q.z,0.);
        extra = col*vec3(1.,.80,.53)*(inside ? .30+.62*exp(-3.6*down) : .78+.1*sin(q.x*1.7))*(1.+.16*fibre*near); albedo = vec3(.42,.35,.25);
        if (!inside) E *= .3;
      } else if (id==4) { extra = col; albedo = vec3(0.); }
      else if (id==5) {
        vec3 R = reflect(-V,N);
        float env = .32+.5*smoothstep(-.1,.8,R.z)+.5*exp(-9.*(R.y+.75)*(R.y+.75));
        extra = col*vec3(1.,.90,.72)*(env*.55+.42*E); albedo = vec3(0.); gloss = .3;
      } else if (id==6) {
        vec2 p = abs(N.z)>.6 ? q.xy : abs(N.x)>.6 ? q.yz : q.xz;
        albedo *= .86+.2*noise(p*1.4)+.08*noise(p*vec2(7.,13.)); gloss = .02; sharp = 8.;
      } else if (id==7) {
        float row = floor(q.y/.11), x = q.x+row*.47, e = min(abs(fract(q.y/.11)-.5),1.), plank = hash(vec2(row,floor(x/1.1)));
        albedo *= (.62+.5*plank)*(.78+.44*mix(.5,noise(vec2(x*3.,q.y*70.+plank*9.)),near))*(1.-.5*smoothstep(.47,.49,e)*near); sharp = 20.;
      } else if (id==8) {
        // Thick coloured glass: a bright rim, a deep heart, the light of the shelf coming through.
        float rim = 1.-abs(dot(N,V));
        extra = col*(.35+.75*E)*(.55+.9*rim)+vec3(.95,.92,.82)*.20*smoothstep(.55,.95,rim); albedo *= .5; gloss = .1; sharp = 160.;
      } else if (id==9) {
        // Thread ball: great-circle windings, a chrysanthemum at the pole and a sash round the middle.
        float lat = uvs.y*2.-1., a = uvs.x, pole = abs(lat), seg = abs(fract(a*8./6.2832+.5)-.5)*2.;
        float star = edge(abs(pole-(.38+.46*(1.-seg)))-.055,wv*2.+.02), star2 = edge(abs(pole-(.24+.46*seg))-.045,wv*2.+.02), sash = edge(pole-.1,wv*2.);
        float thread = .82+.3*mix(.5,abs(sin(a*46.+lat*30.)),smoothstep(.12,.03,wu));
        albedo = mix(mix(mix(col,vec3(.78,.68,.5),star),vec3(.78,.44,.07),star2),mix(vec3(.75,.66,.5),col*.5,step(.5,fract(a*14./6.2832))),sash)*thread; gloss = .03; sharp = 14.;
      } else if (id>=10 && id<=17) {
        float v = cloth(id,uvs,px), dark = 1.-smoothstep(.2,.38,dot(col,vec3(.3,.59,.11)));
        vec3 two = mix(col*vec3(.42,.3,.28),(id==11||id==17||id==14) ? vec3(.80,.55,.19) : vec3(.80,.72,.57),dark);
        albedo = mix(col,two,v*.86)*(.93+.14*mix(.5,noise(uvs*900.),near)); gloss = .03; sharp = 18.;
      } else if (id==20) {
        // Ruled paper with a few lines in ink, too small to be words.
        float l = uvs.y/.0125, r = floor(l), x = uvs.x*170.;
        float rule = edge(abs(fract(l)-.5)*.0125-.0003,px*.7), pen = step(4.,r)*step(hash(vec2(r,sign(uvs.x))),.72)*smoothstep(.45,.6,noise(vec2(x,r*9.)))*edge(abs(fract(l)-.5)*.0125-.0026,px)*step(.018,abs(uvs.x));
        albedo = mix(mix(col,vec3(.30,.42,.52),rule*.5*near),vec3(.05,.08,.2),pen*.6*smoothstep(.012,.003,px));
        albedo *= .72+.28*smoothstep(0.,.035,abs(uvs.x)); gloss = .02;
      } else if (id==21) albedo *= .82+.2*mix(.5,sin(uvs.y*5200.)*.5+.5,smoothstep(.0012,.0004,px));
      else if (id==22) {
        // A doll's face: fringe, bob, two brush-stroke eyes, a red mouth and cheeks. x is the angle from the front.
        float x = uvs.x, y = uvs.y, w = max(wu,wv)*.8, hair = max(max(edge(.74+.05*cos(x*9.)-y,wv),edge(1.02+.2*(y-.5)-abs(x),wu)),0.);
        float eyes = edge(length(vec2((abs(x)-.42)*1.0,(y-.50+.06*pow(abs(abs(x)-.42)/.16,2.))*3.2))-.15,w*2.), lips = edge(length(vec2(x,(y-.27)*2.4))-.09,w), cheek = exp(-14.*(pow(abs(x)-.62,2.)+4.*pow(y-.35,2.)));
        albedo = mix(mix(mix(mix(col,vec3(.72,.24,.16),cheek*.55),INK_COL,eyes),vec3(.6,.05,.03),lips),INK_COL,hair); gloss = .06; sharp = 90.;
      } else if (id==23) {
        // A good-luck figure: pale face in a painted hood, brows, eyes, gold strokes on the body.
        float x = uvs.x, y = uvs.y, w = max(wu,wv), oval = length(vec2(x/.92,(y-.63)/.235));
        vec3 pale = vec3(.78,.62,.46);
        float eyes = edge(length(vec2(abs(x)-.36,(y-.62)*3.))-.17,w), dot2 = edge(length(vec2(abs(x)-.34,(y-.62)*3.))-.07,w), brow = edge(length(vec2((abs(x)-.42)*.7,(y-.75+.18*(abs(x)-.42))*4.))-.16,w), beard = edge(abs(length(vec2(x*.75,(y-.60)*2.3))-.42)-.05,w)*step(y,.56);
        albedo = mix(col,pale,edge(oval-1.,w*1.5));
        albedo = mix(albedo,vec3(.85,.8,.7),eyes); albedo = mix(albedo,INK_COL,max(max(dot2,brow),beard*step(oval,1.)));
        float swirl = edge(abs(length(vec2(abs(x)-1.05,(y-.27)*3.))-.33)-.035,w)+edge(abs(length(vec2(abs(x)-1.05,(y-.27)*3.))-.18)-.03,w)+edge(abs(length(vec2(x,(y-.2)*3.))-.24)-.035,w);
        albedo = mix(albedo,vec3(.82,.55,.14),clamp(swirl,0.,1.)*step(1.,oval)); gloss = .06; sharp = 90.;
      } else if (id==24) {
        // Folding fan: mist, a gold sun and drifting waves over the pleats.
        float x = uvs.x, y = uvs.y;
        albedo = mix(col,vec3(.80,.70,.52),smoothstep(.75,.05,y+.12*sin(x*7.+1.)));
        albedo = mix(albedo,vec3(.86,.58,.15),edge(length(vec2((x-.35)*1.5,y-.62))-.2,max(wu,wv)));
        albedo = mix(albedo,vec3(.80,.72,.57),waves(vec2(x*5.,y*3.),max(wu*5.,wv*3.))*smoothstep(.42,.36,y+.1*sin(x*5.))*.65);
        albedo = mix(albedo,vec3(.86,.6,.2),edge(.965-y,wv)); extra = albedo*.10; gloss = .03;
      } else if (id==26) {
        // Oiled-paper umbrella, lit from within: ribs, a pale ring, a dark crown.
        float r = uvs.y, w = max(wv,.002), rib = abs(fract(uvs.x*48./6.2832+.5)-.5)*2.*r;
        albedo = mix(col,vec3(.80,.70,.52),edge(abs(r-.58)-.11,w));
        albedo = mix(albedo,INK_COL,max(edge(r-.085,w),edge(.975-r,w)));
        albedo *= 1.-.35*edge(rib-.10,max(px*6.,.02)); extra = albedo*vec3(1.,.82,.56)*.42; gloss = .05; sharp = 24.;
      } else if (id==27) {
        float face = abs(dot(N,V)), rib = .86+.14*smoothstep(0.,.5,abs(N.z));
        extra = col*(.52+.5*face)*mix(vec3(1.,.74,.48),vec3(1.),face)*rib*(1.+.12*(noise(q.xz*vec2(40.,160.)+q.yy*40.)-.5)*near); albedo = vec3(.2);
      } else { albedo *= .92+.16*noise(q.xz*29.+q.yy*17.); gloss = .055; sharp = 110.; }

      float ndv = clamp(dot(N,V),0.,1.), fr = gloss+(1.-gloss)*step(.028,gloss)*.55*pow(1.-ndv,5.);
      vec3 R = reflect(-V,N), c = albedo*E+extra;
      if (inside) {
        // The rows of spots mirrored in glaze and glass.
        float s1 = max(dot(R,normalize(vec3((floor(q.x/.62)+.5)*.62-q.x+R.x*.6,L1.yz))),0.), s2 = max(dot(R,normalize(vec3(R.x*2.,L2.yz))),0.);
        c += vec3(1.,.82,.57)*gloss*ao*seen*(6.*pow(s1,sharp*2.)+1.4*pow(s2,sharp)+.6*pow(s1,sharp*.25));
        c += vec3(.60,.48,.33)*fr*(.35+.65*smoothstep(.2,-.9,R.y))*.7;
      } else {
        // Out in the passage: coves above, brick opposite, pale floor below.
        c += (R.z>0. ? vec3(1.,.84,.6)*(.25+.75*smoothstep(.12,.5,R.z)) : vec3(.27,.24,.19))*fr*1.5;
      }
      gl_FragColor = vec4(mix(c,vec3(.26,.256,.247),smoothstep(5.,48.,dist)*.33),1.);
      #include <colorspace_fragment>
    }`.replaceAll("INK_COL", "vec3(.03,.026,.03)"),
});

/** The panes: what they mirror, their bevels and a frosted foot. Opaque queue, like the lining's own glass. */
const panesMaterial = () => new THREE.ShaderMaterial({
  name: "astra-ikb-gallery-glass", depthWrite: false, side: THREE.DoubleSide,
  blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
  vertexShader: /* glsl */ `
    varying vec3 q, eye;
    ${LOCAL}
    void main(){
      vec3 world = (modelMatrix*vec4(position,1.)).xyz;
      q = toLocal(world-ORIGIN); eye = toLocal(cameraPosition-ORIGIN);
      gl_Position = projectionMatrix*viewMatrix*vec4(world,1.);
      if (away(eye) || eye.y<GLASS_T) gl_Position = vec4(0.,0.,2.,1.);
    }`,
  fragmentShader: /* glsl */ `
    varying vec3 q, eye;
    ${NOISE}
    float span(float x, float a, float b){ return smoothstep(a-.05,a+.05,x)*(1.-smoothstep(b-.05,b+.05,x)); }
    // What the pane mirrors: the vaults and their coves, the rib lanterns, brick and lamps opposite, the floor.
    vec3 passage(vec3 p, vec3 r){
      float dh = ((r.z>0. ? 2.9 : 0.)-p.z)/(abs(r.z)<1e-4 ? 1e-4 : r.z), dt = (3.44-p.y)/max(r.y,1e-3);
      vec3 h = p+r*min(min(abs(dh),dt),60.), c;
      float bays = span(h.x,0.,4.09)+span(h.x,6.065,10.08)+span(h.x,12.04,16.46)+span(h.x,18.445,22.98)+span(h.x,24.945,28.38);
      if (abs(dh)<dt) {
        if (r.z<0.) return mix(vec3(.17,.165,.145),vec3(.29,.265,.22),bays);
        float t = abs(h.y);
        c = mix(vec3(.14,.095,.06),vec3(.34,.29,.225),1.-smoothstep(1.78,2.02,t));
        c = mix(c,vec3(1.,.905,.755)*(.46+.85*smoothstep(.75,1.9,t)),bays*(1.-smoothstep(1.82,1.9,t)));
        for (int i=0;i<4;i++) { float s = i==0 ? 5.08 : i==1 ? 11.06 : i==2 ? 17.45 : 23.96; c += vec3(1.,.77,.48)*3.*exp(-((h.x-s)*(h.x-s)+h.y*h.y)/.05); }
        return c;
      }
      c = h.z<1. ? vec3(.10,.12,.11) : vec3(.33,.27,.18);
      for (int i=0;i<4;i++) { float s = i==0 ? 5.08 : i==1 ? 11.06 : i==2 ? 17.45 : 23.96; c += vec3(1.,.76,.47)*1.4*exp(-(h.x-s)*(h.x-s)/.004)*step(1.2,h.z)*step(h.z,2.4); }
      return c;
    }
    void main(){
      vec3 V = eye-q; float dist = length(V); V /= max(dist,1e-4);
      // Each pane sits a hair out of true, and its float glass swells a little.
      float first = step(q.x,15.6), wide = first>.5 ? ${f((BAYS[0]![1] - BAYS[0]![0]) / 4)} : ${f((BAYS[1]![1] - BAYS[1]![0]) / 5)}, x = q.x-(first>.5 ? ${f(BAYS[0]![0])} : ${f(BAYS[1]![0])}), pane = floor(x/wide);
      vec3 N = normalize(vec3(.009*(noise(q.xz*1.7)-.5)+.006*(hash(vec2(pane,first))-.5),1.,.009*(noise(q.xz*1.7+9.)-.5)));
      float ndv = clamp(dot(N,V),0.,1.), a = min(.045+.80*pow(1.-ndv,5.),.62), px = max(length(fwidth(q)),1e-5);
      vec3 c = min(passage(q,reflect(-V,N)),vec3(1.3));
      // A polished bevel round every pane, a hairline of gilding inside it, and sandblasted waves fading up from the sill.
      vec2 b = vec2(.5*wide-abs(fract(x/wide)*wide-.5*wide)-.02,min(q.z-${f(SILL)},${f(HEAD)}-q.z));
      float e = min(b.x,b.y), bevel = (1.-smoothstep(.008,.012+px,e))*.22, gilt = (1.-smoothstep(.0012,.0012+px,abs(e-.05)))*min(1.,.003/px);
      float frost = waves(vec2(q.x,q.z)/.075,px/.075)*(1.-smoothstep(${f(SILL)},${f(SILL + 0.16)},q.z))*(1.-smoothstep(.2,.6,px/.075));
      c = mix(c,vec3(.95,.90,.78),bevel*.7); a = max(a,bevel);
      c = mix(c,vec3(.82,.80,.72),frost*.8); a = max(a,frost*.34);
      c = mix(c,vec3(.92,.64,.28),gilt); a = max(a,gilt*.8);
      gl_FragColor = vec4(mix(c,vec3(.26,.256,.247),smoothstep(5.,48.,dist)*.33),a);
      #include <colorspace_fragment>
    }`,
});

/** Keeps the recess out of GTAO, whose normals pass would otherwise draw the rooms where they really stand, behind the wall. */
function depthTwin(): THREE.ShaderMaterial {
  const twin = new THREE.ShaderMaterial({ name: "astra-ikb-gallery-depth", vertexShader: "void main(){ gl_Position = vec4(0.,0.,2.,1.); }", fragmentShader: "void main(){ discard; }" });
  twin.allowOverride = false;
  return twin;
}

/** Fits both windows into the lined passage and returns their disposer. `root` is the station scene the lining is laid on. */
export function dressWestGallery(root: THREE.Object3D): () => void {
  const shops = new THREE.Mesh(shopsGeometry(), shopsMaterial()), panes = new THREE.Mesh(panesGeometry(), panesMaterial());
  shops.name = "astra-ikb-gallery";
  panes.name = "astra-ikb-gallery-glass";
  // After the station's opaque scene, before the lining's floor and everything transparent.
  panes.renderOrder = 0.4;
  const group = new THREE.Group(), meshes = [shops, panes];
  group.name = "astra-ikb-west-gallery";
  for (const mesh of meshes) {
    mesh.geometry.computeBoundingSphere();
    // Look only: never a walk, camera or skin target.
    mesh.userData.astraSkin = false;
    mesh.raycast = () => {};
    group.add(mesh);
  }
  root.attach(group);
  // The explorer reads this list afresh every frame (postfx.ts).
  const twins = (root.userData.gteki_gtao_depth_twins ??= []) as Array<{ mesh: THREE.Mesh; twin: THREE.Material; original: THREE.Material | THREE.Material[] }>;
  const entry = { mesh: shops, twin: depthTwin(), original: shops.material };
  twins.push(entry);
  return () => {
    group.removeFromParent();
    const at = twins.indexOf(entry);
    if (at >= 0) twins.splice(at, 1);
    entry.twin.dispose();
    for (const mesh of meshes) { mesh.geometry.dispose(); mesh.material.dispose(); }
  };
}
