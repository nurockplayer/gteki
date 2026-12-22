// Shared by the vaulted North Link's lining and its shop rooms (astraIkebukuroVault.ts, astraIkebukuroVaultShop.ts),
// 2026-12-23 JST: the passage's frame, the modelling tool, and the wares that appear in both.
import * as THREE from "three";
import { leafUV, paper, PAPERS } from "./astraIkebukuroVaultArt.ts";

/**
 * Passage frame, measured on the PLATEAU vaults: origin on the crown line at the first vault's south end (hall
 * coordinates along −71.27, across −83.395), s metres north along the passage, t metres east, h metres above 27.91.
 */
const HALL = new THREE.Vector2(Math.cos(Math.PI / 9), Math.sin(Math.PI / 9));
export const FLOOR_Y = 27.91;
const toWorld = (a: number, c: number): [number, number] => [a * HALL.x - c * HALL.y, a * HALL.y + c * HALL.x];
export const [OX, OZ] = toWorld(-71.27, -83.395);
export const [DX, DZ] = toWorld(0.05666, -0.99839);
export const [TX, TZ] = toWorld(0.99839, 0.05666);

/** (s, t, h) in renderer world coordinates. */
export const vaultPoint = (s: number, t: number, h: number): V3 => [OX + s * DX + t * TX, FLOOR_Y + h, OZ + s * DZ + t * TZ];

/** Wall faces: t = −WEST and t = +EAST. */
export const WEST = 3.46, EAST = 3.47;
/** Lit cases standing proud of the solid west piers [south, north, foot, head, depth]: the shopfront and the plate case. */
export const CASES: ReadonlyArray<[number, number, number, number, number]> = [[6.98, 10.45, 0.46, 2.2, 0.19], [24.46, 26.16, 1.17, 2.48, 0.11]];

/** What a surface is; the shader branches on it. */
export const VAULT = 0, OAK = 1, REED = 2, PLASTER = 3, FIELD = 4, METAL = 5, LEAF = 6, LAMP = 7, STONE = 8, BRICK = 9, PRINT = 10, ENAMEL = 11, GLOW = 12, SLOT = 13;
export type V3 = [number, number, number];
export const WHITE: V3 = [1, 1, 1];
export const BRASS: V3 = [0.86, 0.61, 0.3], BRONZE: V3 = [0.4, 0.265, 0.15];
export const OPAL: V3 = [1.55, 1.2, 0.76];
/** Glazes and lacquers for the goods. */
export const IVORY: V3 = [0.74, 0.66, 0.52], TEAL: V3 = [0.03, 0.17, 0.165], RED: V3 = [0.5, 0.045, 0.025], GOLD: V3 = [0.72, 0.42, 0.09];
export const GREEN: V3 = [0.33, 0.46, 0.09], WOOD: V3 = [0.36, 0.2, 0.095], INK: V3 = [0.035, 0.045, 0.06], CELADON: V3 = [0.36, 0.52, 0.43];

/** Indexed geometry in passage coordinates (s, t, h); triangles are turned to face their normals. */
export class Mould {
  readonly pos: number[] = [];
  readonly nrm: number[] = [];
  readonly st: number[] = [];
  readonly tint: number[] = [];
  readonly kind: number[] = [];
  readonly index: number[] = [];

  vertex(p: V3, n: V3, kind: number, tint: V3 = WHITE, st: [number, number] = [0, 0]): number {
    const l = Math.hypot(...n) || 1;
    this.pos.push(...p);
    this.nrm.push(n[0] / l, n[1] / l, n[2] / l);
    this.kind.push(kind);
    this.tint.push(...tint);
    this.st.push(...st);
    return this.kind.length - 1;
  }

  tri(a: number, b: number, c: number): void {
    const P = this.pos, N = this.nrm, at = (i: number, k: number) => P[i * 3 + k]!;
    const u = [0, 1, 2].map((k) => at(b, k) - at(a, k)), v = [0, 1, 2].map((k) => at(c, k) - at(a, k));
    const x = u[1]! * v[2]! - u[2]! * v[1]!, y = u[2]! * v[0]! - u[0]! * v[2]!, z = u[0]! * v[1]! - u[1]! * v[0]!;
    if (Math.hypot(x, y, z) < 1e-12) return;
    const d = [a, b, c].reduce((s, i) => s + x * N[i * 3]! + y * N[i * 3 + 1]! + z * N[i * 3 + 2]!, 0);
    // (s, t, h) is a left-handed frame in the renderer: a front face winds the other way round here.
    if (d > 0) this.index.push(a, c, b); else this.index.push(a, b, c);
  }

  grid(nu: number, nv: number, kind: number, tint: V3, at: (u: number, v: number) => { p: V3; n: V3; st?: [number, number] }): void {
    const first = this.kind.length;
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
      const { p, n, st } = at(i / nu, j / nv);
      this.vertex(p, n, kind, tint, st);
    }
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
      const a = first + j * (nu + 1) + i, b = a + 1, c = a + nu + 1;
      this.tri(a, b, c);
      this.tri(b, c + 1, c);
    }
  }

  quad(a: V3, b: V3, c: V3, d: V3, n: V3, kind: number, tint: V3 = WHITE): void {
    const [i, j, k, l] = [a, b, c, d].map((p) => this.vertex(p, n, kind, tint)) as [number, number, number, number];
    this.tri(i, j, k);
    this.tri(i, k, l);
  }

  /** A box with rolled arrises: flat faces, and bevels shaded from one face's normal to the next. Labels and ribbons go without. */
  box(s: [number, number], t: [number, number], h: [number, number], kind: number, tint: V3 = WHITE, bevel = 0.006): void {
    const lo = [Math.min(...s), Math.min(...t), Math.min(...h)], hi = [Math.max(...s), Math.max(...t), Math.max(...h)];
    const b = Math.min(bevel, ...lo.map((v, k) => (hi[k]! - v) * 0.45));
    if (bevel <= 0.002) {
      for (let axis = 0; axis < 3; axis++) for (const [at, sign] of [[lo, -1], [hi, 1]] as const) {
        const e = (axis + 1) % 3, f = (axis + 2) % 3, n: V3 = [0, 0, 0];
        n[axis] = sign;
        const corner = (x: number[], y: number[]): V3 => { const p: V3 = [0, 0, 0]; p[axis] = at[axis]!; p[e] = x[e]!; p[f] = y[f]!; return p; };
        this.quad(corner(lo, lo), corner(hi, lo), corner(hi, hi), corner(lo, hi), n, kind, tint);
      }
      return;
    }
    // One vertex per (corner, axis): on that axis' face, inset by the bevel on the other two.
    const ids: number[] = [];
    for (let corner = 0; corner < 8; corner++) for (let axis = 0; axis < 3; axis++) {
      const p = [0, 0, 0] as V3, n = [0, 0, 0] as V3;
      for (let k = 0; k < 3; k++) {
        const up = (corner >> k) & 1;
        p[k] = up ? hi[k]! - (k === axis ? 0 : b) : lo[k]! + (k === axis ? 0 : b);
        if (k === axis) n[k] = up ? 1 : -1;
      }
      ids.push(this.vertex(p, n, kind, tint));
    }
    const id = (corner: number, axis: number) => ids[corner * 3 + axis]!;
    for (let axis = 0; axis < 3; axis++) {
      const u = 1 << ((axis + 1) % 3), v = 1 << ((axis + 2) % 3);
      for (const base of [0, 1 << axis]) {
        this.tri(id(base, axis), id(base | u, axis), id(base | u | v, axis));
        this.tri(id(base, axis), id(base | u | v, axis), id(base | v, axis));
      }
      // Edges running along `axis`, between the faces of the other two axes.
      const e = (axis + 1) % 3, f = (axis + 2) % 3;
      for (const base of [0, u, v, u | v]) {
        const far = base | (1 << axis);
        this.tri(id(base, e), id(far, e), id(far, f));
        this.tri(id(base, e), id(far, f), id(base, f));
      }
    }
    for (let corner = 0; corner < 8; corner++) this.tri(id(corner, 0), id(corner, 1), id(corner, 2));
  }

  /** A moulding along s: `profile` in (t, h), its faces turned away from the point `core` inside it. */
  sweep(profile: Array<[number, number]>, s0: number, s1: number, core: [number, number], kind: number, tint: V3 = WHITE): void {
    for (let i = 0; i + 1 < profile.length; i++) {
      const [t0, h0] = profile[i]!, [t1, h1] = profile[i + 1]!;
      let nt = h1 - h0, nh = t0 - t1;
      if (nt * ((t0 + t1) / 2 - core[0]) + nh * ((h0 + h1) / 2 - core[1]) < 0) { nt = -nt; nh = -nh; }
      this.quad([s0, t0, h0], [s1, t0, h0], [s1, t1, h1], [s0, t1, h1], [0, nt, nh], kind, tint);
    }
  }

  tube(path: V3[], radius: (k: number) => number, sides: number, kind: number, tint: V3, st?: [number, number]): void {
    const first = this.kind.length;
    path.forEach((p, k) => {
      const a = path[Math.max(0, k - 1)]!, b = path[Math.min(path.length - 1, k + 1)]!;
      const d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize();
      const x = new THREE.Vector3(0, 0, 1).cross(d);
      if (x.lengthSq() < 0.05) x.set(1, 0, 0).cross(d);
      x.normalize();
      const y = d.clone().cross(x), r = radius(k / (path.length - 1));
      for (let i = 0; i <= sides; i++) {
        const w = (i / sides) * Math.PI * 2, n = x.clone().multiplyScalar(Math.cos(w)).addScaledVector(y, Math.sin(w));
        this.vertex([p[0] + n.x * r, p[1] + n.y * r, p[2] + n.z * r], [n.x, n.y, n.z], kind, tint, st);
      }
    });
    for (let k = 0; k + 1 < path.length; k++) for (let i = 0; i < sides; i++) {
      const a = first + k * (sides + 1) + i, c = a + sides + 1;
      this.tri(a, a + 1, c);
      this.tri(a + 1, c + 1, c);
    }
  }

  /** A turned piece about the vertical at (s, t): `profile` in (radius, h), outward normals smoothed along it. */
  lathe(s: number, t: number, profile: Array<[number, number]>, sides: number, kind: number, tint: V3, core: [number, number]): void {
    const normals = profile.map((_, k): [number, number] => {
      const a = profile[Math.max(0, k - 1)]!, b = profile[Math.min(profile.length - 1, k + 1)]!;
      const n: [number, number] = [b[1] - a[1], a[0] - b[0]];
      return n[0] * (profile[k]![0] - core[0]) + n[1] * (profile[k]![1] - core[1]) < 0 ? [-n[0], -n[1]] : n;
    });
    this.grid(sides, profile.length - 1, kind, tint, (u, v) => {
      const k = Math.round(v * (profile.length - 1)), [r, h] = profile[k]!, [nr, nh] = normals[k]!;
      const w = u * Math.PI * 2, c = Math.cos(w), d = Math.sin(w);
      return { p: [s + c * r, t + d * r, h], n: [c * nr, d * nr, nh] };
    });
  }
}

/** A point `d` metres proud of the wall on `side`. */
export const wallT = (side: number, d: number) => side * ((side > 0 ? EAST : WEST) - d);

/** A printed sheet facing the room, `d` proud of the wall and upright to someone looking at it. */
export function print(m: Mould, side: number, a: number, b: number, d: number, h0: number, h1: number, sheet: number, part?: [number, number, number, number]): void {
  const [u0, v0, u1, v1] = leafUV(sheet, part), t = wallT(side, d), n: V3 = [0, -side, 0], [l, r] = side < 0 ? [a, b] : [b, a];
  const i = m.vertex([l, t, h1], n, PRINT, WHITE, [u0, v0]), j = m.vertex([r, t, h1], n, PRINT, WHITE, [u1, v0]);
  const k = m.vertex([r, t, h0], n, PRINT, WHITE, [u1, v1]), o = m.vertex([l, t, h0], n, PRINT, WHITE, [u0, v1]);
  m.tri(i, j, k);
  m.tri(i, k, o);
}

/** An apple turned about its core: dimpled at both ends, whole, or half and flattened as a west-wall relief. */
export function apple(m: Mould, s: number, t: number, h: number, r: number, tint: V3, relief = false, turn = 0): void {
  const at = (f: number): [number, number] => [Math.sin(f) * (1 + 0.12 * Math.cos(f)),
    0.88 * Math.cos(f) - 0.26 * Math.exp(-((f / 0.42) ** 2)) + 0.11 * Math.exp(-(((Math.PI - f) / 0.32) ** 2))];
  const deep = relief ? 0.42 : 1;
  m.grid(relief ? 36 : 12, relief ? 28 : 8, ENAMEL, tint, (u, v) => {
    const f = 0.05 + v * (Math.PI - 0.1), w = u * Math.PI * (relief ? 1 : 2), c = Math.cos(w), d = Math.sin(w);
    const [x, y] = at(f), [x0, y0] = at(f - 0.02), [x1, y1] = at(f + 0.02), nr = y0 - y1, nh = x1 - x0;
    return { p: [s + x * c * r, t + x * d * r * deep, h + y * r], n: [nr * c, (nr * d) / deep, nh], st: [u + turn, f / Math.PI] };
  });
  const out = relief ? r * 0.12 : 0;
  m.tube([[s, t + out, h + r * 0.55], [s + r * 0.03, t + out, h + r * 0.85], [s + r * 0.14, t + out, h + r * 1.14]], () => r * 0.05, relief ? 8 : 4, ENAMEL, [0.1, 0.06, 0.03]);
}

/** A gift box in patterned paper with its band; the front is the printed face. */
export function parcel(m: Mould, a: number, b: number, d0: number, d1: number, h0: number, h1: number, wrap: number, band: V3): void {
  const T = (d: number) => wallT(-1, d), x = a + (b - a) * (wrap % 2 ? 0.3 : 0.5);
  m.box([a, b], [T(d0), T(d1)], [h0, h1], ENAMEL, IVORY, 0.003);
  print(m, -1, a + 0.004, b - 0.004, d1 + 0.0015, h0 + 0.004, h1 - 0.004, PAPERS, paper(wrap));
  m.box([x - 0.007, x + 0.007], [T(d0), T(d1 + 0.004)], [h0, h1 + 0.003], ENAMEL, band, 0.002);
}

/** A glazed plate standing upright and facing the room: well and rim in two glazes, on a brass easel. */
export function plate(m: Mould, s: number, h: number, r: number, d: number, well: V3, rim: V3): void {
  for (const [r0, r1, tint] of [[0, 0.62, well], [0.62, 0.94, rim], [0.94, 1, BRASS]] as const) {
    m.grid(28, 2, ENAMEL, tint, (u, v) => {
      const k = r0 + (r1 - r0) * v, w = u * Math.PI * 2, slope = 0.34 * k * k * k;
      return { p: [s + Math.cos(w) * k * r, wallT(-1, d + 0.085 * k ** 4 * r), h + Math.sin(w) * k * r], n: [-slope * Math.cos(w), 1, -slope * Math.sin(w)] };
    });
  }
  for (const x of [-0.45, 0.45]) m.box([s + x * r - 0.004, s + x * r + 0.004], [wallT(-1, d - 0.02), wallT(-1, d + 0.035)], [h - r * 1.0, h - r * 0.86], METAL, BRASS, 0.002);
}
