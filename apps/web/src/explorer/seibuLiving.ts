// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
/**
 * Two illustrative lifestyle-retail rooms, one of clothing and daily goods, one of
 * home and kitchen. Invented layouts in metres, not a survey of any shop.
 *
 * Every solid also fills a coarse colour volume. The shader walks that volume for
 * contact shade, lamp shadows and blurred reflections, so nothing is painted on.
 */
import * as THREE from "three";

type V3 = [number, number, number];
type Profile = readonly (readonly [number, number])[];
type View = { eye: V3; target: V3 };

// Finishes, matched by number in the fragment shader.
const PLASTER = 0, WOOD = 1, CLOTH = 2, METAL = 3, GLAZE = 4, PAPER = 5, GLOW = 6, PLANKS = 7,
  LEAF = 8, WEAVE = 9, PAGES = 10, KNIT = 11, WASHI = 12, CEMENT = 13, GLASS = 14, CONTACT = 15;

const oak = 0xd8bc92, oakPale = 0xe2caa5, oakDeep = 0xbf9b6e, steel = 0xb4b2ab, dark = 0x3a3936,
  white = 0xf1ede4, linen = 0xe5dbc7, flax = 0xcbb998, oat = 0xd6c8b0, indigo = 0x505c6c,
  charcoal = 0x5b5852, moss = 0x8b8d74, clay = 0xb58769, rose = 0xc6a294, kraft = 0xbf9f77,
  mist = 0xaab3b1, lampWhite = 0xfff0d6;
const naturals = [linen, white, oat, flax, mist, linen, moss, indigo, oat, charcoal];

const ROOM = { x: 4.6, y: 3.2, back: -6, front: 5 };

const shade = (rgb: number, f: number) => {
  const c = (s: number) => Math.min(255, Math.max(0, Math.round(((rgb >> s) & 255) * f)));
  return (c(16) << 16) | (c(8) << 8) | c(0);
};
const linear = (v: number) => Math.pow(v / 255, 2.2);

/** Coarse premultiplied colour and coverage of everything standing in the room. */
class Volume {
  readonly n: V3;
  readonly lo: V3 = [-ROOM.x, 0, ROOM.back];
  private readonly data: Float32Array;
  constructor(readonly cell: number) {
    this.n = [Math.ceil(ROOM.x * 2 / cell), Math.ceil(ROOM.y / cell), Math.ceil((ROOM.front - ROOM.back) / cell)];
    this.data = new Float32Array(this.n[0] * this.n[1] * this.n[2] * 4);
  }
  add(m: THREE.Matrix4, lo: V3, hi: V3, rgb: number, fill: number) {
    const e = m.elements, s = this.cell, from: V3 = [0, 0, 0], to: V3 = [0, 0, 0];
    let local = 1, world = 1;
    for (let a = 0; a < 3; a++) {
      let mid = e[12 + a]!, half = 0;
      for (let b = 0; b < 3; b++) {
        const r = e[b * 4 + a]!;
        mid += r * (lo[b]! + hi[b]!) / 2;
        half += Math.abs(r) * Math.max(.004, (hi[b]! - lo[b]!) / 2);
      }
      local *= Math.max(.008, hi[a]! - lo[a]!);
      world *= half * 2;
      // Thin boards must still stop light, so they are thickened within one cell.
      half = Math.max(half, Math.min(.375 * s, 3 * half));
      from[a] = (mid - half - this.lo[a]!) / s;
      to[a] = (mid + half - this.lo[a]!) / s;
    }
    const k = fill * Math.min(1, local / world);
    const r = linear((rgb >> 16) & 255), g = linear((rgb >> 8) & 255), b = linear(rgb & 255);
    const [nx, ny, nz] = this.n;
    const span = (i: number, a: number) => Math.min(i + 1, to[a]!) - Math.max(i, from[a]!);
    for (let z = Math.max(0, Math.floor(from[2])); z < Math.min(nz, to[2]); z++)
      for (let y = Math.max(0, Math.floor(from[1])); y < Math.min(ny, to[1]); y++)
        for (let x = Math.max(0, Math.floor(from[0])); x < Math.min(nx, to[0]); x++) {
          const w = k * span(x, 0) * span(y, 1) * span(z, 2), i = (x + nx * (y + ny * z)) * 4;
          this.data[i] = this.data[i]! + r * w;
          this.data[i + 1] = this.data[i + 1]! + g * w;
          this.data[i + 2] = this.data[i + 2]! + b * w;
          this.data[i + 3] = this.data[i + 3]! + w;
        }
  }
  texture() {
    const out = new Uint8Array(this.data.length);
    for (let i = 0; i < out.length; i += 4) {
      const k = 255 / Math.max(1, this.data[i + 3]!);
      for (let j = 0; j < 4; j++) out[i + j] = Math.round(this.data[i + j]! * k);
    }
    const t = new THREE.Data3DTexture(out, this.n[0], this.n[1], this.n[2]);
    t.format = THREE.RGBAFormat;
    t.type = THREE.UnsignedByteType;
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    t.needsUpdate = true;
    return t;
  }
}

class Buffers {
  readonly p: number[] = [];
  readonly n: number[] = [];
  readonly t: number[] = [];
  readonly l: number[] = [];
  readonly ix: number[] = [];
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute("tint", new THREE.Uint8BufferAttribute(this.t, 4, true));
    g.setAttribute("grain", new THREE.Float32BufferAttribute(this.l, 4));
    g.setIndex(this.ix);
    g.computeBoundingSphere();
    return g;
  }
}

/** Joinery, turning, cutting and folding. All goods are built from these. */
class Kit {
  readonly solid = new Buffers();
  readonly glass = new Buffers();
  readonly seg: number;
  private b = this.solid;
  private m = new THREE.Matrix4();
  private state = 0x51f15e;
  private id = 0;
  constructor(readonly low: boolean, readonly volume: Volume) { this.seg = low ? 10 : 18; }

  rnd() {
    this.state = (this.state + 0x6d2b79f5) | 0;
    let t = Math.imul(this.state ^ (this.state >>> 15), 1 | this.state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  jit(a: number) { return (this.rnd() * 2 - 1) * a; }
  pick(list: readonly number[]) { return list[Math.floor(this.rnd() * list.length)]!; }

  private place(q: THREE.Quaternion, x: number, y: number, z: number, draw: () => void) {
    const keep = this.m;
    this.m = keep.clone().multiply(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(1, 1, 1)));
    draw();
    this.m = keep;
  }
  at(x: number, y: number, z: number, ry: number, draw: () => void, rx = 0, rz = 0) {
    this.place(new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, "YXZ")), x, y, z, draw);
  }
  /** Local -Y points from `a` to `b`. */
  aim(a: V3, b: V3, draw: () => void) {
    const d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize();
    this.place(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, -1, 0), d), a[0], a[1], a[2], draw);
  }

  private begin(kind: number) {
    this.b = kind === GLASS || kind === CONTACT ? this.glass : this.solid;
    this.id = (this.id + 1) % 97;
    return this.b.p.length / 3;
  }
  private v(x: number, y: number, z: number, nx: number, ny: number, nz: number, rgb: number, kind: number,
    lx = x, ly = y, lz = z) {
    const e = this.m.elements, b = this.b, q = 1 / (Math.hypot(nx, ny, nz) || 1);
    b.p.push(e[0]! * x + e[4]! * y + e[8]! * z + e[12]!, e[1]! * x + e[5]! * y + e[9]! * z + e[13]!,
      e[2]! * x + e[6]! * y + e[10]! * z + e[14]!);
    b.n.push((e[0]! * nx + e[4]! * ny + e[8]! * nz) * q, (e[1]! * nx + e[5]! * ny + e[9]! * nz) * q,
      (e[2]! * nx + e[6]! * ny + e[10]! * nz) * q);
    b.t.push((rgb >> 16) & 255, (rgb >> 8) & 255, rgb & 255, kind);
    b.l.push(lx, ly, lz, this.id);
  }
  private face(a: number, b: number, c: number, d: number) { this.b.ix.push(a, b, c, a, c, d); }
  private grid(base: number, rows: number, cols: number) {
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
      const a = base + j * (cols + 1) + i;
      this.face(a, a + 1, a + cols + 2, a + cols + 1);
    }
  }
  private fill(lo: V3, hi: V3, rgb: number, kind: number, k = 1) {
    if (kind !== GLASS && kind !== GLOW && kind !== WASHI) this.volume.add(this.m, lo, hi, rgb, k);
  }

  quad(a: V3, b: V3, c: V3, d: V3, rgb: number, kind: number) {
    const n = this.begin(kind);
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]] as const, w = [d[0] - a[0], d[1] - a[1], d[2] - a[2]] as const;
    const nx = u[1] * w[2] - u[2] * w[1], ny = u[2] * w[0] - u[0] * w[2], nz = u[0] * w[1] - u[1] * w[0];
    for (const p of [a, b, c, d]) this.v(p[0], p[1], p[2], nx, ny, nz, rgb, kind);
    this.face(n, n + 1, n + 2, n + 3);
  }
  /** Centred box. `r` eases the arrises, 44 triangles instead of 12. */
  box(x: number, y: number, z: number, w: number, h: number, d: number, rgb: number, kind: number, r = 0) {
    if (this.low && r < .01) r = 0;
    const H = [w / 2, h / 2, d / 2], C = [x, y, z], n = this.begin(kind);
    const [l0, l1, l2] = [0, 1, 2].sort((a, b) => H[b]! - H[a]!) as V3;
    for (let s = 0; s < 8; s++) for (let a = 0; a < 3; a++) {
      const q = [0, 1, 2].map(j => ((s >> j) & 1 ? 1 : -1) * (H[j]! - (j === a ? 0 : r)));
      const sign = (s >> a) & 1 ? 1 : -1;
      this.v(C[0]! + q[0]!, C[1]! + q[1]!, C[2]! + q[2]!, a === 0 ? sign : 0, a === 1 ? sign : 0, a === 2 ? sign : 0,
        rgb, kind, q[l0]!, q[l1]!, q[l2]!);
    }
    for (let a = 0; a < 3; a++) {
      const b = 1 << (a + 1) % 3, c = 1 << (a + 2) % 3, fb = (a + 1) % 3, fc = (a + 2) % 3;
      for (const s of [0, 1 << a]) this.face(n + s * 3 + a, n + (s | b) * 3 + a, n + (s | b | c) * 3 + a, n + (s | c) * 3 + a);
      if (r > 0) for (const s of [0, b, c, b | c]) {
        const t = s | (1 << a);
        this.face(n + s * 3 + fb, n + t * 3 + fb, n + t * 3 + fc, n + s * 3 + fc);
      }
    }
    if (r > 0) for (let s = 0; s < 8; s++) this.b.ix.push(n + s * 3, n + s * 3 + 1, n + s * 3 + 2);
    this.fill([x - w / 2, y - h / 2, z - d / 2], [x + w / 2, y + h / 2, z + d / 2], rgb, kind);
  }
  /** Upholstery: truly rounded corners, optionally swollen across the thin axis. */
  soft(x: number, y: number, z: number, w: number, h: number, d: number, r: number, rgb: number, kind: number, puff = 0) {
    const H = [w / 2, h / 2, d / 2], C = [x, y, z], R = Math.min(r, w / 2, h / 2, d / 2);
    const thin = H.indexOf(Math.min(...H));
    const cuts = (a: number) => {
      const k = R / H[a]!;
      if (this.low) return [-1, -1 + k, 0, 1 - k, 1];
      return [-1, -1 + k * .586, -1 + k, -.5 * (1 - k), 0, .5 * (1 - k), 1 - k, 1 - k * .586, 1];
    };
    for (let a = 0; a < 3; a++) for (const s of [-1, 1]) {
      const b = (a + 1) % 3, c = (a + 2) % 3, us = cuts(b), vs = cuts(c), n = this.begin(kind);
      for (const v of vs) for (const u of us) {
        const q = [0, 0, 0], o = [0, 0, 0];
        q[a] = s * H[a]!; q[b] = u * H[b]!; q[c] = v * H[c]!;
        for (let j = 0; j < 3; j++) {
          const inner = Math.max(R - H[j]!, Math.min(H[j]! - R, q[j]!));
          o[j] = q[j]! - inner;
          q[j] = inner;
        }
        const len = Math.hypot(o[0]!, o[1]!, o[2]!);
        for (let j = 0; j < 3; j++) { o[j] = o[j]! / len; q[j] = q[j]! + o[j]! * R; }
        if (a === thin && puff > 0) {
          q[a] = q[a]! + s * puff * (1 - u * u) * (1 - v * v);
          o[b] = o[b]! + 2 * u * (1 - v * v) * puff / H[b]!;
          o[c] = o[c]! + 2 * v * (1 - u * u) * puff / H[c]!;
        }
        this.v(C[0]! + q[0]!, C[1]! + q[1]!, C[2]! + q[2]!, o[0]!, o[1]!, o[2]!, rgb, kind);
      }
      this.grid(n, vs.length - 1, us.length - 1);
    }
    this.fill([x - w / 2, y - h / 2, z - d / 2], [x + w / 2, y + h / 2, z + d / 2], rgb, kind, .95);
  }
  /** Turned form. Repeating a profile point leaves a crisp edge there. */
  turn(x: number, y: number, z: number, profile: Profile, rgb: number, kind: number, seg = this.seg) {
    // A small ceramic rim needs fewer facets at phone resolution.
    if (this.low) seg = Math.max(6, Math.floor(seg * .75));
    const n = this.begin(kind);
    const same = (i: number, j: number) => profile[i]![0] === profile[j]![0] && profile[i]![1] === profile[j]![1];
    let rad = 0, lo = Infinity, hi = -Infinity;
    profile.forEach(([r, h], i) => {
      const p = i > 0 && !same(i, i - 1) ? i - 1 : i, q = i < profile.length - 1 && !same(i, i + 1) ? i + 1 : i;
      const dr = profile[q]![0] - profile[p]![0], dh = profile[q]![1] - profile[p]![1];
      for (let k = 0; k <= seg; k++) {
        const a = k / seg * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
        this.v(x + c * r, y + h, z + s * r, c * dh, -dr, s * dh, rgb, kind);
      }
      rad = Math.max(rad, r); lo = Math.min(lo, h); hi = Math.max(hi, h);
    });
    for (let i = 1; i < profile.length; i++) if (!same(i, i - 1)) for (let k = 0; k < seg; k++) {
      const a = n + (i - 1) * (seg + 1) + k;
      this.face(a, a + 1, a + seg + 2, a + seg + 1);
    }
    this.fill([x - rad, y + lo, z - rad], [x + rad, y + hi, z + rad], rgb, kind, .7);
  }
  tube(path: readonly V3[], r: number, rgb: number, kind: number, seg = 6, end = r) {
    const n = this.begin(kind), a = path[0]!, z = path[path.length - 1]!;
    const upright = Math.abs(z[1] - a[1]) > .7 * Math.hypot(z[0] - a[0], z[1] - a[1], z[2] - a[2]);
    const ref = upright ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(0, 1, 0);
    const t = new THREE.Vector3(), u = new THREE.Vector3(), w = new THREE.Vector3();
    path.forEach((p, i) => {
      const q = path[Math.max(0, i - 1)]!, s = path[Math.min(path.length - 1, i + 1)]!;
      t.set(s[0] - q[0], s[1] - q[1], s[2] - q[2]).normalize();
      u.crossVectors(t, ref).normalize();
      w.crossVectors(t, u);
      const rad = r + (end - r) * i / (path.length - 1);
      for (let k = 0; k <= seg; k++) {
        const c = Math.cos(k / seg * Math.PI * 2), d = Math.sin(k / seg * Math.PI * 2);
        const nx = u.x * c + w.x * d, ny = u.y * c + w.y * d, nz = u.z * c + w.z * d;
        this.v(p[0] + nx * rad, p[1] + ny * rad, p[2] + nz * rad, nx, ny, nz, rgb, kind, p[0] + p[1] + p[2], c * rad, d * rad);
      }
      if (i > 0) this.fill([Math.min(q[0], p[0]) - rad, Math.min(q[1], p[1]) - rad, Math.min(q[2], p[2]) - rad],
        [Math.max(q[0], p[0]) + rad, Math.max(q[1], p[1]) + rad, Math.max(q[2], p[2]) + rad], rgb, kind, .5);
    });
    this.grid(n, path.length - 1, seg);
  }

  /** Soft dark seat under something small. Its size in metres travels in the tint. */
  contact(x: number, y: number, z: number, w: number, d: number, round = false) {
    const n = this.begin(CONTACT), a = w / 2 + .024, b = d / 2 + .024;
    const size = (Math.min(255, Math.round(w * 255)) << 16) | (Math.min(255, Math.round(d * 255)) << 8) | (round ? 255 : 0);
    for (const [u, v] of [[-a, -b], [a, -b], [a, b], [-a, b]] as const) this.v(x + u, y + .0012, z + v, 0, 1, 0, size, CONTACT, u, v, 0);
    this.face(n, n + 1, n + 2, n + 3);
  }

  /** A pile of folded cloth. Returns the height of its top. */
  pile(x: number, y: number, z: number, w: number, d: number, count: number, rgb: number, kind = CLOTH, close = true) {
    // Phones get fewer, plumper folds at the same height.
    const n = this.low ? Math.ceil(count * .6) : count;
    let top = y;
    this.contact(x, y, z, w, d);
    for (let i = 0; i < n; i++) {
      const t = (.027 + this.rnd() * .011) * count / n, c = shade(rgb, .95 + this.rnd() * .08);
      this.at(x + this.jit(.006), top, z + this.jit(.007), this.jit(.025), () => {
        if (close && !this.low) {
          this.box(0, t * .27, 0, w, t * .52, d, c, kind, t * .24);
          this.box(0, t * .75, -.005, w * .985, t * .5, d - .012, c, kind, t * .23);
        } else this.box(0, t / 2, 0, w, t, d, c, kind, t * .44);
      });
      top += t * .985;
    }
    return top;
  }
  /** Band-collar shirt on an oak hanger. Origin is the rail; it faces local +Z. */
  shirt(x: number, y: number, z: number, ry: number, rgb: number, length = .74, kind = CLOTH) {
    this.at(x, y, z, ry, () => {
      const cols = this.low ? 12 : 24, rows = this.low ? 5 : 9, ph = this.rnd() * 6, drop = .085;
      const n = this.begin(kind);
      for (let j = 0; j <= rows; j++) for (let i = 0; i <= cols; i++) {
        const v = j / rows, a = i / cols * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
        const hw = .205 + .028 * v, hd = .026 + .05 * Math.sqrt(v), amp = .015 * v, f = 44;
        const px = hw * Math.sign(c) * Math.pow(Math.abs(c), .72);
        const pz = hd * Math.sign(s) * Math.pow(Math.abs(s), .8) + amp * Math.sin(px * f + ph);
        const shoulder = -.012 - .1 * Math.abs(px) / .205, hem = -length + .025 * Math.cos(px * 12);
        const slope = amp * f * Math.cos(px * f + ph);
        this.v(px, shoulder + (hem - shoulder) * v - drop, pz, c / hw - s / hd * slope, (1 - v) * (1 - v) * 9, s / hd, rgb, kind);
      }
      this.grid(n, rows, cols);
      this.fill([-.21, -length - drop, -.06], [.21, -.05 - drop, .06], rgb, kind, .85);
      for (const e of [-1, 1]) this.tube([[e * .185, -.1 - drop, 0], [e * .235, -.23 - drop, .006],
        [e * .252, -.42 - drop, .02], [e * .248, -.6 - drop, .038]], .06, shade(rgb, .98), kind, this.low ? 5 : 9, .043);
      const neck: V3[] = [];
      for (let i = 0; i <= 8; i++) neck.push([Math.sin(i * Math.PI / 4) * .062, -drop - .002 - .014 * Math.cos(i * Math.PI / 4), Math.cos(i * Math.PI / 4) * .046]);
      this.tube(neck, .013, shade(rgb, .93), kind, 4);
      if (!this.low) for (let i = 0; i < 6; i++) this.box(.004, -drop - .06 - i * .095, .038 + .037 * Math.sqrt(.1 + i * .13), .011, .011, .012, 0xe9dfcd, GLAZE);
      this.tube([[-.17, -.085 - drop, 0], [0, -.012 - drop, 0], [.17, -.085 - drop, 0]], .009, oakDeep, WOOD, 4);
      this.tube([[0, -drop, 0], [.004, -.03, 0], [.02, -.006, 0], [.006, .013, 0], [-.016, .003, 0]], .0024, steel, METAL, 4);
    });
  }
  leaf(p: V3, yaw: number, pitch: number, len: number, wide: number, rgb: number) {
    const c = Math.cos(yaw), s = Math.sin(yaw), h = Math.cos(pitch) * len, v = Math.sin(pitch) * len;
    const mid: V3 = [p[0] + c * h * .5, p[1] + v * .5, p[2] + s * h * .5], tip: V3 = [p[0] + c * h, p[1] + v * .86, p[2] + s * h];
    for (const e of [-1, 1]) this.quad(p, [mid[0] - s * wide * e, mid[1] + wide * .35, mid[2] + c * wide * e], tip, mid, rgb, LEAF);
  }
}

// ---- Fixtures shared by the two floors ----

type Lamp = { from: V3; to: V3; power: number; spread: number };

function shell(k: Kit, floor: number, floorTint: number, wall: number, side: number) {
  const { x, y, back, front } = ROOM;
  k.quad([-x, 0, front], [x, 0, front], [x, 0, back], [-x, 0, back], floorTint, floor);
  k.quad([-x, y, back], [x, y, back], [x, y, front], [-x, y, front], 0xf4f0e8, PLASTER);
  k.quad([-x, 0, back], [x, 0, back], [x, y, back], [-x, y, back], wall, PLASTER);
  k.quad([x, 0, front], [-x, 0, front], [-x, y, front], [x, y, front], wall, PLASTER);
  k.quad([-x, 0, front], [-x, 0, back], [-x, y, back], [-x, y, front], side, PLASTER);
  k.quad([x, 0, back], [x, 0, front], [x, y, front], [x, y, back], side, PLASTER);
  for (const e of [-1, 1]) {
    k.box(e * (x - .008), .04, (front + back) / 2, .016, .08, front - back, oak, WOOD);
    k.box(0, .04, e > 0 ? front - .008 : back + .008, x * 2, .08, .016, oak, WOOD);
    // Slim ceiling slot with a shadow-gap trim.
    k.box(e * 1.9, y - .006, -.5, .12, .012, 9.6, 0xd9d5cc, METAL);
    k.box(e * 1.9, y - .012, -.5, .075, .006, 9.5, lampWhite, GLOW);
  }
  // Air grilles between the slots.
  for (const z of [-3.6, 2.6]) for (let i = 0; i < 6; i++) k.box(0, y - .008, z + i * .034, 1.1, .014, .011, 0xc8c4bb, METAL);
}

function tracks(k: Kit, lamps: readonly Lamp[], runs: readonly (readonly [number, number, number])[]) {
  for (const [x, z0, z1] of runs) {
    k.box(x, 3.06, (z0 + z1) / 2, .034, .03, z1 - z0, 0xe0ddd5, METAL, .004);
    for (const z of [z0 + .15, (z0 + z1) / 2, z1 - .15]) k.tube([[x, 3.07, z], [x, 3.2, z]], .005, steel, METAL, 4);
  }
  for (const { from: [x, y, z], to } of lamps) {
    k.box(x, y + .115, z, .028, .035, .12, 0xe6e3db, METAL, .005);
    k.tube([[x, y + .1, z], [x, y, z]], .008, 0xd7d4cc, METAL, 5);
    k.aim([x, y, z], to, () => {
      k.turn(0, 0, 0, [[0, .075], [.036, .075], [.036, .075], [.041, .06], [.041, -.075], [.041, -.075], [.034, -.075], [.029, -.045]], 0xe9e6de, METAL, k.low ? 8 : 14);
      k.turn(0, -.046, 0, [[0, 0], [.03, 0]], lampWhite, GLOW, k.low ? 8 : 14);
    });
  }
}

function table(k: Kit, w: number, h: number, d: number, tint = oak, shelf = 0) {
  k.box(0, h - .016, 0, w, .032, d, tint, WOOD, .005);
  for (const e of [-1, 1]) {
    k.box(0, h - .066, e * (d / 2 - .06), w - .16, .062, .02, shade(tint, .97), WOOD);
    for (const f of [-1, 1]) k.contact(e * (w / 2 - .055), 0, f * (d / 2 - .055), .05, .05);
    k.box(e * (w / 2 - .06), h - .066, 0, .02, .062, d - .16, shade(tint, .97), WOOD);
    for (const f of [-1, 1]) k.box(e * (w / 2 - .055), (h - .032) / 2, f * (d / 2 - .055), .05, h - .032, .05, tint, WOOD, .006);
  }
  if (shelf > 0) k.box(0, shelf, 0, w - .14, .024, d - .14, tint, WOOD, .004);
}

/** Steel uprights and oak boards. Local x runs along the wall, goods face +z. */
function shelving(k: Kit, len: number, bays: number, depth: number, levels: readonly number[], high: number,
  goods: (bay: number, level: number, x: number, y: number, w: number) => void) {
  const w = len / bays;
  for (let i = 0; i <= bays; i++) for (const z of [.02, depth - .015]) k.box(-len / 2 + i * w, high / 2, z, .022, high, .022, steel, METAL, .003);
  for (let i = 0; i < bays; i++) {
    const x = -len / 2 + (i + .5) * w;
    k.box(x, high - .03, .02, w, .02, .012, steel, METAL);
    levels.forEach((y, j) => {
      k.box(x, y - .012, depth / 2, w - .026, .024, depth, oakPale, WOOD, .003);
      k.box(x, y - .03, depth - .018, w - .03, .012, .01, steel, METAL);
      goods(i, j, x, y, w - .1);
    });
  }
}

function basket(k: Kit, x: number, y: number, z: number, w: number, h: number, d: number, tint = 0xc7a778) {
  k.contact(x, y, z, w, d);
  for (const e of [-1, 1]) {
    k.box(x + e * (w / 2 - .008), y + h / 2, z, .016, h, d, tint, WEAVE, .005);
    k.box(x, y + h / 2, z + e * (d / 2 - .008), w, h, .016, tint, WEAVE, .005);
  }
  k.box(x, y + .008, z, w - .02, .012, d - .02, tint, WEAVE);
  for (const e of [-1, 1]) k.tube([[x - w / 2, y + h, z + e * (d / 2 - .008)], [x + w / 2, y + h, z + e * (d / 2 - .008)]], .009, shade(tint, .92), WEAVE, 5);
}

function bottle(k: Kit, x: number, y: number, z: number, r: number, h: number, rgb: number, cap: number, capKind = GLAZE) {
  const s = k.low ? 8 : 14;
  k.contact(x, y, z, r * 2, r * 2, true);
  k.turn(x, y, z, [[0, 0], [r * .94, 0], [r, h * .03], [r, h * .7], [r * .9, h * .775], [r * .42, h * .81], [r * .42, h * .84]], rgb, GLAZE, s);
  k.turn(x, y + h * .83, z, [[r * .46, 0], [r * .46, h * .165], [r * .46, h * .165], [0, h * .17]], cap, capKind, s);
  // Blank paper band; the maker is deliberately unnamed.
  k.turn(x, y + h * .24, z, [[r * 1.012, 0], [r * 1.012, h * .26]], 0xeee8da, PAPER, s);
}

function tin(k: Kit, x: number, y: number, z: number, r: number, h: number, rgb: number, lid: number, lidKind = WOOD) {
  const s = k.low ? 8 : 14;
  k.contact(x, y, z, r * 2, r * 2, true);
  k.turn(x, y, z, [[r * .96, 0], [r, .004], [r, h * .84], [r, h * .84]], rgb, GLAZE, s);
  k.turn(x, y + h * .84, z, [[r * 1.02, 0], [r * 1.02, h * .15], [r * 1.02, h * .15], [0, h * .16]], lid, lidKind, s);
}

function jar(k: Kit, x: number, y: number, z: number, r: number, h: number, contents: number) {
  const s = k.low ? 8 : 14;
  k.contact(x, y, z, r * 2, r * 2, true);
  k.turn(x, y + .006, z, [[r * .9, 0], [r * .92, h * .6], [r * .92, h * .6], [0, h * .63]], contents, PAPER, s);
  k.turn(x, y, z, [[r * .95, 0], [r, .006], [r, h * .82], [r * .85, h * .88]], 0xe9efec, GLASS, s);
  k.turn(x, y + h * .86, z, [[r * .93, 0], [r * .93, h * .12], [r * .93, h * .12], [0, h * .125]], oak, WOOD, s);
}

function pouch(k: Kit, x: number, y: number, z: number, w: number, h: number, rgb: number) {
  const a = w / 2, d = .034, t = h - .018;
  k.at(x, y, z, k.jit(.05), () => {
    for (const e of [-1, 1]) {
      k.quad([-a, 0, e * d], [a, 0, e * d], [a, t, e * .004], [-a, t, e * .004], rgb, PAPER);
      k.quad([e * a, 0, -d], [e * a, 0, d], [e * a, t, .004], [e * a, t, -.004], shade(rgb, .9), PAPER);
    }
    k.box(0, h - .009, 0, w, .018, .006, shade(rgb, .93), PAPER);
    const front = (v: number) => d + (.004 - d) * v + .0015;
    k.quad([-a * .62, h * .24, front(.26)], [a * .62, h * .24, front(.26)], [a * .62, h * .58, front(.63)], [-a * .62, h * .58, front(.63)], 0xf2ecdf, PAPER);
    k.box(0, h * .3, 0, w * .9, h * .5, .035, rgb, PAPER);
  });
}

function books(k: Kit, x: number, y: number, z: number, w: number, d: number, count: number, tints: readonly number[]) {
  const n = k.low ? Math.ceil(count / 2) : count;
  let top = y;
  k.contact(x, y, z, w, d);
  for (let i = 0; i < n; i++) {
    const t = (.009 + k.rnd() * .007) * count / n, c = k.pick(tints);
    k.at(x + k.jit(.004), top, z + k.jit(.004), k.jit(.03), () => {
      k.box(0, t / 2, -.001, w - .004, t - .002, d - .004, 0xf0eadb, PAGES);
      k.box(0, t - .0006, 0, w, .0012, d, c, PAPER);
      k.box(0, .0006, 0, w, .0012, d, c, PAPER);
      k.box(-w / 2, t / 2, 0, .002, t, d, shade(c, .9), CLOTH);
    });
    top += t + .0004;
  }
  return top;
}

function pencils(k: Kit, x: number, y: number, z: number, count: number, cup: number) {
  k.contact(x, y, z, .072, .072, true);
  k.turn(x, y, z, [[0, .003], [.034, 0], [.037, .004], [.037, .095], [.037, .095], [.033, .095], [.032, .02]], cup, GLAZE, k.low ? 8 : 14);
  for (let i = 0; i < count; i++) {
    const a = i / count * 6.283 + k.rnd(), c = k.pick([oakPale, dark, clay, indigo, moss, white, flax]);
    const tip: V3 = [x + Math.cos(a) * .036, y + .158 + k.rnd() * .022, z + Math.sin(a) * .036];
    k.tube([[x + Math.cos(a) * .012, y + .01, z + Math.sin(a) * .012], tip], .0038, c, WOOD, 6);
    k.tube([tip, [tip[0] + Math.cos(a) * .003, tip[1] + .016, tip[2] + Math.sin(a) * .003]], .0038, oakPale, WOOD, 6, .0006);
  }
}

function bowl(k: Kit, x: number, y: number, z: number, r: number, h: number, rgb: number, fine = false, inner = false) {
  if (fine) k.contact(x, y, z, r * .94, r * .94, true);
  k.turn(x, y, z, inner ? [[r * .45, 0], [r * .78, h * .33], [r, h], [r * .95, h]] : fine
    ? [[r * .43, 0], [r * .47, 0], [r * .47, .009], [r * .47, .009], [r * .75, h * .3], [r * .93, h * .68], [r, h], [r * .965, h * 1.006], [r * .89, h * .68], [r * .68, h * .33], [r * .32, h * .17], [0, h * .15]]
    : [[r * .45, 0], [r * .78, h * .33], [r, h], [r * .95, h], [r * .68, h * .36], [0, h * .16]], rgb, GLAZE, k.low ? 10 : fine ? 28 : 16);
}
function plate(k: Kit, x: number, y: number, z: number, r: number, rgb: number, seg?: number, inner = false) {
  k.turn(x, y, z, inner ? [[r * .62, .005], [r * .97, .019], [r, .023]] : [[r * .55, 0], [r * .62, .005], [r * .97, .019], [r, .023], [r * .97, .024], [r * .66, .011], [0, .009]], rgb, GLAZE, seg ?? (k.low ? 12 : 24));
}
function bowls(k: Kit, x: number, y: number, z: number, r: number, h: number, count: number, rgb: number) {
  k.contact(x, y, z, r * .94, r * .94, true);
  for (let i = 0; i < count; i++) bowl(k, x + k.jit(.002), y + i * h * .34, z + k.jit(.002), r, h, shade(rgb, .97 + k.rnd() * .06), false, i < count - 1);
}
function plates(k: Kit, x: number, y: number, z: number, r: number, count: number, rgb: number) {
  k.contact(x, y, z, r * 1.4, r * 1.4, true);
  for (let i = 0; i < count; i++) plate(k, x, y + i * .012, z, r, rgb, k.low ? 10 : 20, i < count - 1);
}
function cup(k: Kit, x: number, y: number, z: number, rgb: number, tea = false) {
  k.contact(x, y, z, .052, .052, true);
  k.turn(x, y, z, [[.022, 0], [.026, .003], [.034, .025], [.037, .068], [.0345, .068], [.031, .025], [0, .012]], rgb, GLAZE, k.low ? 10 : 20);
  if (tea) k.turn(x, y + .05, z, [[0, 0], [.034, 0]], 0x9a8a4c, GLAZE, k.low ? 10 : 20);
}
function teapot(k: Kit, x: number, y: number, z: number, ry: number, rgb: number) {
  k.at(x, y, z, ry, () => {
    k.contact(0, 0, 0, .11, .11, true);
    k.turn(0, 0, 0, [[.045, 0], [.05, .004], [.078, .032], [.084, .058], [.072, .088], [.042, .102], [.04, .102]], rgb, GLAZE, k.low ? 12 : 28);
    k.turn(0, .1, 0, [[.044, 0], [.042, .006], [.02, .013], [.007, .016], [.007, .02], [.013, .028], [.009, .035], [0, .037]], rgb, GLAZE, k.low ? 10 : 20);
    k.tube([[.068, .045, 0], [.1, .062, 0], [.118, .09, 0], [.134, .102, 0]], .017, rgb, GLAZE, 8, .008);
    const arc: V3[] = [];
    for (let i = 0; i <= 10; i++) arc.push([-Math.cos(i * Math.PI / 10) * .07, .09 + Math.sin(i * Math.PI / 10) * .098, 0]);
    k.tube(arc, .0055, 0xb08c5c, WEAVE, 6);
  });
}
function vase(k: Kit, x: number, y: number, z: number, h: number, rgb: number, stems: number, spread: number) {
  const r = h * .34;
  k.contact(x, y, z, r * 1.24, r * 1.24, true);
  k.turn(x, y, z, [[r * .55, 0], [r * .62, .004], [r * .96, h * .3], [r, h * .45], [r * .72, h * .75], [r * .34, h * .9], [r * .4, h], [r * .32, h], [r * .28, h * .9]], rgb, GLAZE, k.low ? 12 : 26);
  for (let i = 0; i < stems; i++) {
    const a = i * 2.4 + .5, s = spread * (.6 + .5 * k.rnd()), up = h + spread * (1 + .5 * k.rnd());
    const at = (t: number): V3 => [x + Math.cos(a) * s * t * t, y + h * .7 + (up - h * .7) * t, z + Math.sin(a) * s * t * t];
    k.tube([at(0), at(.35), at(.7), at(1)], .0032, 0x7b6246, WOOD, 4, .0012);
    const n = k.low ? 7 : 14;
    for (let j = 2; j <= n; j++) k.leaf(at(j / n), a + j * 2.4, .25 + k.rnd() * .5, .045 + k.rnd() * .025, .009, k.pick([0x7f8a66, 0x8d9672, 0x6f7d5d]));
  }
}

function wires(k: Kit, x: number, y: number, z: number) {
  k.tube([[x, y, z], [x, ROOM.y, z]], .0022, 0x6a655c, METAL, 4);
  k.turn(x, ROOM.y - .024, z, [[.048, .024], [.045, .003], [0, 0]], 0xe6e2d9, METAL, 10);
}
function vitrine(k: Kit, x: number, y: number, z: number, w: number, h: number, d: number) {
  const a = w / 2, b = d / 2;
  for (const e of [-1, 1]) {
    k.quad([x - a, y, z + e * b], [x + a, y, z + e * b], [x + a, y + h, z + e * b], [x - a, y + h, z + e * b], 0xe9efec, GLASS);
    k.quad([x + e * a, y, z - b], [x + e * a, y, z + b], [x + e * a, y + h, z + b], [x + e * a, y + h, z - b], 0xe9efec, GLASS);
    for (const f of [-1, 1]) k.box(x + e * a, y + h / 2, z + f * b, .007, h, .007, steel, METAL);
    k.box(x, y + h, z + e * b, w, .007, .007, steel, METAL);
    k.box(x + e * a, y + h, z, .007, .007, d, steel, METAL);
  }
  k.quad([x - a, y + h, z - b], [x + a, y + h, z - b], [x + a, y + h, z + b], [x - a, y + h, z + b], 0xe9efec, GLASS);
}
function tote(k: Kit, x: number, y: number, z: number, ry: number, rgb: number) {
  k.at(x, y, z, ry, () => {
    k.soft(0, -.44, .035, .36, .36, .055, .026, rgb, CLOTH, .012);
    for (const f of [.02, .052]) k.tube([[-.09, -.28, f], [-.07, -.1, f * .6], [0, -.004, .012], [.07, -.1, f * .6], [.09, -.28, f]], .009, shade(rgb, .95), CLOTH, 5);
  });
}
function pegs(k: Kit, x: number, y: number, z: number, ry: number, len: number, count: number, hang: (i: number, x: number) => void) {
  k.at(x, y, z, ry, () => {
    k.box(0, 0, .011, len, .07, .022, oak, WOOD, .004);
    for (let i = 0; i < count; i++) {
      const u = -len / 2 + (i + .5) * len / count;
      k.tube([[u, 0, .02], [u, .012, .085]], .009, oakDeep, WOOD, 7);
      hang(i, u);
    }
  });
}

// ---- 1F: clothing, paper, pantry, care ----

function dailyGoods(k: Kit): Lamp[] {
  const lamps: Lamp[] = [
    { from: [-2.75, 2.95, .7], to: [-4.25, 1.2, .1], power: .5, spread: .8 },
    { from: [-2.75, 2.95, -1.5], to: [-4.25, 1.2, -2], power: .5, spread: .8 },
    { from: [-2.75, 2.95, -3.6], to: [-4.25, 1.3, -4.1], power: .5, spread: .8 },
    { from: [2.95, 2.95, .4], to: [4.3, 1.1, 0], power: .46, spread: .8 },
    { from: [2.95, 2.95, -3.4], to: [4.3, 1.2, -3.7], power: .5, spread: .8 },
    { from: [2.95, 2.95, -.3], to: [2.45, .9, -1.35], power: .5, spread: .82 },
    { from: [0, 2.95, -3.6], to: [0, 1.2, -5.8], power: .62, spread: .78 },
    { from: [0, 2.95, 2.1], to: [0, .8, .5], power: .4, spread: .82 },
    { from: [0, 2.95, -1.3], to: [0, .85, -2.5], power: .44, spread: .82 },
    { from: [-2.75, 2.95, 3.3], to: [-2.5, .9, 4.4], power: .42, spread: .8 },
  ];
  shell(k, PLANKS, 0xd2b68e, 0xeee8dc, 0xefeae0);
  tracks(k, lamps, [[-2.75, -5, 4], [2.95, -5, 2], [0, -4.2, 2.6]]);
  // The three domes, as one pool on the linen.
  lamps.push({ from: [0, 2.0, .35], to: [0, 0, .35], power: .2, spread: .5 });

  // Back wall: folded goods either side of a lit oak niche.
  const levels = [.14, .62, 1.07, 1.52, 1.97];
  for (const e of [-1, 1]) k.at(e * 2.68, 0, ROOM.back, 0, () => {
    k.box(0, 1.24, .012, 3.0, 2.44, .02, oakPale, WOOD);
    shelving(k, 3.0, 2, .38, levels, 2.45, (bay, level, x, y, w) => {
      if (level === 0) for (const u of [-.25, .25]) {
        basket(k, x + u * w, y, .2, w * .44, .27, .32);
        k.pile(x + u * w, y + .14, .2, w * .36, .26, 4, k.pick(naturals), CLOTH, false);
      } else if ((bay + level) % 4 === 3) for (let i = 0; i < 4; i++) {
        k.box(x + (i - 1.5) * w / 4, y + .13, .2, w / 4 - .02, .25, .31, i % 3 === 1 ? 0xd8c7a9 : white, PAPER, .004);
        k.box(x + (i - 1.5) * w / 4, y + .19, .357, .06, .016, .003, dark, PAPER);
      } else for (let i = 0; i < 4; i++) k.pile(x + (i - 1.5) * w / 4, y, .2, w / 4 - .03, .29, 5 + Math.floor(k.rnd() * 3),
        naturals[(level * 3 + i + bay * 2) % naturals.length]!, level === 2 ? KNIT : CLOTH, false);
    });
  });
  k.box(0, 1.32, -5.985, 2.3, 2.64, .02, oakPale, WOOD);
  for (let i = 0; i < 24; i++) k.box(-1.104 + i * .096, 1.36, -5.955, .042, 2.5, .034, oak, WOOD);
  k.box(0, 2.63, -5.76, 2.36, .05, .48, oak, WOOD, .005);
  k.box(0, 2.598, -5.86, 2.2, .012, .03, lampWhite, GLOW);
  k.box(0, .09, -5.65, 2.3, .18, .7, oakPale, WOOD, .008);
  k.tube([[-1.12, 1.96, -5.62], [1.12, 1.96, -5.62]], .011, steel, METAL, 8);
  k.shirt(-.68, 1.96, -5.62, .1, indigo, .8);
  k.shirt(0, 1.96, -5.62, 0, linen, .98);
  k.shirt(.68, 1.96, -5.62, -.1, flax, .8);
  vase(k, .93, .18, -5.5, .34, 0xd9d0c0, 5, .42);
  k.pile(-.7, .18, -5.52, .34, .3, 5, oat, KNIT);

  // Left wall: four bays of hung shirts between folded tops and storage.
  k.at(-ROOM.x, 0, -2, Math.PI / 2, () => {
    const w = 1.6;
    for (let i = 0; i <= 4; i++) k.box((i - 2) * w, 1.2, .27, .028, 2.4, .5, oak, WOOD, .004);
    for (let i = 0; i < 4; i++) {
      const x = (i - 1.5) * w;
      k.box(x, 2.05, .27, w - .03, .026, .5, oakPale, WOOD, .003);
      k.box(x, .4, .27, w - .03, .026, .5, oakPale, WOOD, .003);
      k.box(x, .06, .25, w - .03, .12, .44, oak, WOOD);
      k.box(x, 2.03, .47, w - .06, .008, .014, lampWhite, GLOW);
      k.tube([[x - w / 2, 1.88, .29], [x + w / 2, 1.88, .29]], .011, steel, METAL, 7);
      const n = k.low ? 6 : 9, hue = [[linen, white, oat], [mist, indigo, linen], [flax, moss, oat], [white, charcoal, rose]][i]!;
      for (let j = 0; j < n; j++) k.shirt(x + (j - (n - 1) / 2) * (w - .36) / n, 1.88, .29, Math.PI / 2 + k.jit(.09), shade(hue[Math.floor(j * 3 / n)]!, .96 + k.rnd() * .07), .7 + (i % 2) * .16);
      for (let j = 0; j < 3; j++) {
        k.pile(x + (j - 1) * .48, 2.065, .27, .38, .3, 4 + j % 2, hue[j]!, i === 2 ? KNIT : CLOTH);
        if (j < 2) {
          basket(k, x + (j - .5) * .74, .122, .27, .62, .2, .38);
          k.pile(x + (j - .5) * .74, .16, .27, .5, .3, 4, hue[2 - j]!, CLOTH, false);
        }
        k.pile(x + (j - 1) * .48, .413, .27, .38, .32, 4, hue[(j + 1) % 3]!, KNIT, false);
      }
    }
  });

  // Right wall: care, paper, pantry and jars.
  k.at(ROOM.x, 0, -2, -Math.PI / 2, () => shelving(k, 6.4, 4, .36, [.2, .64, 1.06, 1.46, 1.86], 2.3, (bay, level, x, y, w) => {
    const row = (n: number, put: (u: number, i: number) => void) => { for (let i = 0; i < n; i++) put(x + (i + .5 - n / 2) * w / n, i); };
    if (level === 0) row(3, u => { basket(k, u, y, .18, w / 3 - .03, .2, .3); k.pile(u, y + .09, .18, w / 3 - .1, .23, 3, k.pick(naturals), CLOTH, false); });
    else if (bay === 3) row(10, (u, i) => {
      const tall = (level + Math.floor(i / 5)) % 2 === 0;
      bottle(k, u, y, .25, tall ? .031 : .036, tall ? .21 : .14, [0xe8dfcc, 0xb98f5e, 0xdfe3dc, 0xcfb9a5][(level + Math.floor(i / 5)) % 4]!, i < 5 ? white : dark);
      if (!k.low) bottle(k, u, y, .13, tall ? .031 : .036, tall ? .21 : .14, 0xe8dfcc, white);
    });
    else if (bay === 2) {
      if (level === 3) row(8, (u, i) => pencils(k, u, y, .24, k.low ? 4 : 8, i % 2 ? white : 0xc9bda8));
      else row(8, (u, i) => { books(k, u, y, .22, .125, .19, 5 + (i * 3 + level) % 6, level === 1 ? [kraft, 0xd4bd98] : [linen, indigo, clay, moss, white, charcoal]); });
    } else if (bay === 1) row(9, (u, i) => {
      for (const z of [.12, .2, .28]) pouch(k, u, y, z, .125, .2 + (level % 2) * .03, [kraft, 0xe6dcc6, 0xb9b494, 0xc99f7d][(Math.floor(i / 3) + level) % 4]!);
    });
    else row(8, (u, i) => level % 2 ? jar(k, u, y, .22, .052, .19, [0xb79a62, 0x8a6547, 0xd9c7a0, 0x7b7f55][i % 4]!)
      : tin(k, u, y, .22, .05, .13 + (i % 2) * .05, i % 3 ? 0xe6e1d5 : 0x9aa19b, oak));
  }));

  // Centre: linen table under spun domes, knit table beyond.
  const riser = (x: number, y: number, z: number, w: number, h: number, d: number) => {
    k.box(x, y + h - .01, z, w, .02, d, oakPale, WOOD, .003);
    for (const e of [-1, 1]) k.box(x + e * (w / 2 - .01), y + h / 2 - .01, z, .02, h - .02, d - .01, oakPale, WOOD);
  };
  k.at(0, 0, .35, 0, () => {
    table(k, 1.2, .74, 2.1, oak, .24);
    riser(0, .74, -.5, 1.02, .2, .82);
    for (const e of [-1, 1]) {
      k.pile(e * .34, .74, .78, .34, .3, 5, e < 0 ? linen : mist);
      k.pile(e * .34, .74, .36, .34, .3, 4, e < 0 ? oat : indigo);
      k.pile(e * .29, .94, -.3, .34, .28, 5, e < 0 ? flax : white, KNIT);
      k.pile(e * .29, .94, -.68, .34, .28, 6, e < 0 ? moss : rose, KNIT);
      k.pile(e * .3, .252, .5, .4, .5, 5, linen, CLOTH, false);
      basket(k, e * .28, .252, -.45, .44, .24, .6);
      k.pile(e * .28, .36, -.45, .36, .5, 3, e < 0 ? oat : flax, KNIT, false);
    }
    vase(k, 0, .74, .1, .2, 0xe9e3d6, 4, .27);
    for (const z of [-.68, 0, .68]) {
      wires(k, 0, 2.16, z);
      k.turn(0, 1.98, z, [[.165, 0], [.163, .012], [.142, .07], [.088, .13], [.03, .158], [.022, .2], [0, .202]], 0xe7e0d2, METAL, k.low ? 14 : 28);
      k.turn(0, 1.982, z, [[.16, 0], [.137, .064], [.08, .12], [0, .14]], 0xf6ecd9, WASHI, k.low ? 14 : 28);
      k.turn(0, 2.03, z, [[0, 0], [.028, .012], [.034, .04], [.018, .07]], lampWhite, GLOW, 10);
    }
  });
  k.at(0, 0, -2.65, 0, () => {
    table(k, 1.2, .84, 1.7, oak, .26);
    for (const e of [-1, 1]) {
      basket(k, e * .3, .84, .52, .46, .15, .5);
      for (let i = 0; i < 12; i++) k.at(e * .3 + (i % 4 - 1.5) * .1, .93 + (i % 3) * .006, .36 + Math.floor(i / 4) * .155, k.jit(.1), () =>
        k.soft(0, 0, 0, .076, .062, .135, .03, naturals[(i + (e > 0 ? 3 : 0)) % naturals.length]!, KNIT));
      k.pile(e * .3, .84, -.05, .4, .36, 7, e < 0 ? charcoal : oat, KNIT, false);
      k.pile(e * .3, .84, -.52, .4, .36, 9, e < 0 ? linen : clay, KNIT, false);
      k.pile(e * .3, .272, 0, .44, .9, 6, flax, CLOTH, false);
    }
  });

  // Freestanding rail on the left.
  k.at(-2.3, 0, -1.5, 0, () => {
    for (const e of [-1, 1]) {
      k.tube([[-.24, .02, e * .8], [0, .05, e * .8], [.24, .02, e * .8]], .014, steel, METAL, 7);
      k.tube([[0, .04, e * .8], [0, 1.6, e * .8]], .013, steel, METAL, 8);
    }
    k.tube([[0, 1.6, -.8], [0, 1.6, .8]], .013, steel, METAL, 8);
    k.box(0, .24, 0, .42, .022, 1.56, oak, WOOD, .004);
    for (let i = 0; i < (k.low ? 6 : 9); i++) k.shirt(0, 1.6, .58 - i * (k.low ? .22 : .145), k.jit(.08), naturals[(i * 3 + 1) % naturals.length]!, .82);
    for (const z of [-.45, .1, .5]) k.pile(0, .251, z, .34, .3, 4, k.pick(naturals), KNIT, false);
  });

  // Display: a desk of paper and care, with one glazed case.
  k.at(2.45, 0, -1.35, 0, () => {
    table(k, 1.35, .8, 1.5, oak, .25);
    riser(-.3, .8, -.4, .66, .13, .5);
    riser(-.3, .93, -.5, .66, .13, .28);
    // Loose notebooks and one lying open at the front.
    [linen, indigo, clay].forEach((c, i) => books(k, -.54 + i * .19, .8, .34, .148, .21, 6 - i, [c, shade(c, 1.05)]));
    k.at(.17, .8, .42, -.13, () => {
      for (const e of [-1, 1]) {
        k.at(e * .078, .008, 0, 0, () => {
          k.box(0, 0, 0, .154, .011, .212, 0xf6f1e4, PAGES, .003);
          for (let i = 0; i < 9; i++) k.box(0, .0058, -.075 + i * .019, .128, .0004, .0006, 0xc9c6b8, PAPER);
        }, 0, e * -.045);
        k.box(e * .079, .0012, 0, .162, .0024, .22, flax, CLOTH);
      }
      k.tube([[.03, .021, .07], [.115, .021, -.05]], .0042, dark, METAL, 8);
      k.tube([[.115, .021, -.05], [.123, .021, -.061]], .0042, steel, METAL, 8, .0007);
    });
    pencils(k, -.54, .8, .08, k.low ? 7 : 14, 0xe6dfd0);
    pencils(k, -.42, .8, .05, k.low ? 6 : 11, 0xa9aca2);
    for (let i = 0; i < 6; i++) k.box(-.22 + i * .034, .809, .07, .027, .018, .055, [white, clay, moss, mist, flax, rose][i]!, GLAZE, .004);
    for (let i = 0; i < 6; i++) {
      bottle(k, -.57 + i * .108, .93, -.24, .034, .15, [0xb68c5a, 0xb68c5a, 0xe9e2d2, 0xe9e2d2, 0xccd2c8, 0xccd2c8][i]!, i < 2 ? dark : white);
      bottle(k, -.57 + i * .108, 1.06, -.46, .034, .2, i % 2 ? 0xe9e2d2 : 0xb68c5a, i % 2 ? white : dark);
    }
    // Vitrine: soap, brushes and small lidded pots on linen.
    k.box(.37, .815, -.28, .52, .03, .66, oakPale, WOOD, .003);
    k.box(.37, .832, -.28, .48, .006, .62, linen, CLOTH);
    vitrine(k, .37, .83, -.28, .5, .3, .64);
    for (let i = 0; i < 6; i++) k.box(.22 + (i % 3) * .098, .85 + (i > 2 ? .03 : 0), -.05 - (i > 2 ? .012 : 0), .078, .03, .054, [0xe9dfc6, 0xb7b797, 0xd5ab93][i % 3]!, PAPER, .009);
    for (let i = 0; i < 4; i++) tin(k, .2 + i * .115, .835, -.24, .037, .056, i % 2 ? 0xe9e2d2 : 0xb7bcb2, i % 2 ? oak : steel, i % 2 ? WOOD : METAL);
    for (let i = 0; i < 3; i++) k.at(.24 + i * .13, .852, -.44, .1, () => {
      k.box(0, 0, 0, .045, .017, .2, oak, WOOD, .007);
      k.box(0, .017, -.055, .035, .022, .07, 0xe9ddc2, PAGES);
    });
    for (const e of [-1, 1]) {
      for (let i = 0; i < 3; i++) k.box(e * .3 + (i - 1) * .18, .35, .2, .165, .17, .34, i === 1 ? kraft : white, PAPER, .004);
      k.pile(e * .3, .262, -.35, .4, .4, 6, linen, CLOTH, false);
    }
  });

  // Behind the visitor: wrapping counter, totes on pegs and a bench.
  k.at(-2.5, 0, 4.35, Math.PI, () => {
    k.box(0, .44, 0, 2.3, .88, .6, oakPale, WOOD, .006);
    k.box(0, .905, 0, 2.38, .045, .68, oak, WOOD, .006);
    for (let i = 0; i < 38; i++) k.box(-1.11 + i * .06, .45, .308, .026, .82, .018, oak, WOOD);
    k.at(-.6, 1.0, -.05, 0, () => k.turn(0, 0, 0, [[0, -.3], [.052, -.3], [.052, -.3], [.052, .3], [.052, .3], [0, .3]], kraft, PAPER, 16), 0, Math.PI / 2);
    for (const e of [-1, 1]) k.box(-.6 + e * .32, .985, -.05, .02, .12, .1, dark, METAL, .003);
    k.pile(.25, .928, 0, .36, .3, 4, linen);
    vase(k, .86, .928, -.02, .2, 0xcdbfa9, 3, .22);
  });
  pegs(k, 1.7, 1.8, ROOM.front, Math.PI, 3.2, 6, (i, x) => tote(k, x, .02, .05, 0, [linen, oat, charcoal, flax, white, indigo][i]!));
  k.at(1.7, 0, 4.72, 0, () => {
    table(k, 2.6, .42, .38);
    k.pile(-.8, .42, 0, .42, .3, 4, oat, KNIT);
  });
  return lamps;
}

// ---- 2F: a small home, its table and its kitchen ----

function chair(k: Kit, x: number, z: number, ry: number) {
  k.at(x, 0, z, ry, () => {
    // Sitter faces local +z; the backrest is a bent rail on spindles.
    for (const e of [-1, 1]) {
      k.tube([[e * .2, .0, .2], [e * .19, .43, .18]], .013, oak, WOOD, 8, .018);
      k.tube([[e * .21, .0, -.22], [e * .19, .43, -.17], [e * .2, .74, -.215]], .014, oak, WOOD, 8, .013);
      k.tube([[e * .197, .2, .19], [e * .198, .2, -.195]], .009, oak, WOOD, 6);
    }
    k.tube([[-.197, .27, .188], [.197, .27, .188]], .009, oak, WOOD, 6);
    k.box(0, .425, 0, .42, .034, .4, oak, WOOD, .012);
    k.box(0, .445, .002, .37, .016, .35, 0xd8c39a, WEAVE, .006);
    k.tube([[-.225, .735, -.12], [-.2, .75, -.215], [-.1, .758, -.262], [0, .76, -.275], [.1, .758, -.262], [.2, .75, -.215], [.225, .735, -.12]], .017, oak, WOOD, 8);
    for (let i = -2; i <= 2; i++) k.tube([[i * .062, .44, -.172], [i * .068, .752, -.268 + Math.abs(i) * .009]], .0065, oakPale, WOOD, 6);
  });
}

function sofa(k: Kit) {
  k.box(0, .2, 0, 2.06, .05, .84, oak, WOOD, .008);
  for (const e of [-1, 1]) {
    for (const f of [-1, 1]) k.tube([[e * .94, 0, f * .34], [e * .92, .18, f * .33]], .016, oak, WOOD, 8, .022);
    k.soft(e * .965, .42, .01, .15, .42, .82, .06, 0xd9cdb8, CLOTH);
    k.soft(e * .445, .335, .05, .87, .22, .72, .06, 0xddd2be, CLOTH, .025);
    k.at(e * .445, .62, -.27, 0, () => k.soft(0, 0, 0, .85, .46, .19, .08, 0xddd2be, CLOTH, .035), -.17);
  }
  k.soft(0, .46, -.375, 2.06, .5, .11, .05, 0xd4c8b2, CLOTH);
  const cushion = (x: number, s: number, c: number, r: number) =>
    k.at(x, .46 + s / 2, -.06, r * .3, () => k.soft(0, 0, 0, s, s, .1, .045, c, CLOTH, .045), -.32, r);
  cushion(-.68, .42, 0x8d957f, .08);
  cushion(-.36, .36, linen, -.12);
  cushion(.7, .42, 0x6d7680, -.07);
  // Wool throw laid over one arm.
  k.soft(.96, .642, .1, .2, .024, .42, .011, clay, KNIT);
  k.soft(1.05, .49, .1, .022, .31, .42, .01, clay, KNIT);
  k.soft(.873, .55, .1, .022, .19, .42, .01, clay, KNIT);
}

function washi(k: Kit, x: number, y: number, z: number, r: number) {
  const rings: [number, number][] = [], n = k.low ? 12 : 22;
  for (let i = 0; i <= n; i++) {
    const a = -1.36 + 2.72 * i / n;
    rings.push([Math.cos(a) * r * (i % 2 ? .985 : 1), Math.sin(a) * r * .92]);
  }
  k.turn(x, y, z, rings, 0xfff0d8, WASHI, k.low ? 16 : 32);
  k.turn(x, y + r * .9, z, [[r * .23, 0], [r * .23, .012], [0, .014]], 0x9b8a70, WOOD, 12);
}

function pot(k: Kit, x: number, y: number, z: number, r: number, h: number, rgb: number, kind: number) {
  const s = k.low ? 10 : 20;
  k.turn(x, y, z, [[r * .9, 0], [r, .012], [r, h], [r, h], [r * 1.03, h + .004]], rgb, kind, s);
  k.turn(x, y + h, z, [[r * 1.03, 0], [r * 1.02, .009], [r * .6, .026], [.012, .032], [.012, .032], [.01, .044], [.021, .053], [.018, .062], [0, .065]], rgb, kind, s);
  for (const e of [-1, 1]) k.tube([[x + e * r * .97, y + h * .72, z - .035], [x + e * (r + .035), y + h * .76, z - .024], [x + e * (r + .035), y + h * .76, z + .024], [x + e * r * .97, y + h * .72, z + .035]], .006, rgb, kind, 6);
}

function homeAndKitchen(k: Kit): Lamp[] {
  const lamps: Lamp[] = [
    { from: [-1.1, 2.95, 1.5], to: [-.2, .8, -.4], power: .46, spread: .82 },
    { from: [1.9, 2.95, .9], to: [.6, .8, -.6], power: .4, spread: .82 },
    { from: [2.95, 2.95, .1], to: [4.3, 1.1, -.3], power: .52, spread: .8 },
    { from: [2.95, 2.95, -2], to: [4.3, 1.2, -2.3], power: .52, spread: .8 },
    { from: [2.95, 2.95, -4.1], to: [4.3, 1.2, -4.5], power: .5, spread: .8 },
    { from: [2.95, 2.95, -.9], to: [2.75, .8, -2.1], power: .44, spread: .82 },
    { from: [-2.75, 2.95, -.1], to: [-3.6, .5, -1.5], power: .46, spread: .8 },
    { from: [-2.75, 2.95, -2.6], to: [-1.5, .5, -4.2], power: .44, spread: .8 },
    { from: [-2.75, 2.95, 2.6], to: [-4.3, 1.1, 2.1], power: .5, spread: .8 },
    { from: [-2.75, 2.95, -4.2], to: [-3.3, 1.2, -5.8], power: .5, spread: .8 },
  ];
  shell(k, CEMENT, 0xc9c0b1, 0xe4dccd, 0xeae3d6);
  tracks(k, lamps, [[-2.75, -5, 3.4], [2.95, -5, 1.6]]);
  // The paper lanterns, as one pool on the dining table.
  lamps.push({ from: [.08, 2.0, -.7], to: [.08, 0, -.7], power: .22, spread: .4 });
  k.box(-1.1, 3.06, 1.5, .034, .03, .5, 0xe0ddd5, METAL, .004);
  k.box(1.9, 3.06, .9, .034, .03, .5, 0xe0ddd5, METAL, .004);

  // Paper-screen lantern wall, the calm end of the room.
  k.box(0, 1.45, -5.975, 3.8, 2.3, .012, 0xfdf4e2, WASHI);
  for (let i = 0; i <= 12; i++) k.box(-1.9 + i * 3.8 / 12, 1.45, -5.95, i % 3 ? .012 : .045, 2.3, i % 3 ? .02 : .036, oakPale, WOOD);
  for (let i = 0; i <= 7; i++) k.box(0, .3 + i * 2.3 / 7, -5.95, 3.84, i % 7 ? .012 : .05, i % 7 ? .02 : .04, oakPale, WOOD);
  k.box(0, .14, -5.86, 3.9, .28, .28, oak, WOOD, .006);
  bowl(k, -1.5, .28, -5.84, .11, .08, 0x8f9688);
  books(k, 1.5, .28, -5.84, .2, .15, 5, [linen, indigo, clay]);

  // Oak cabinets flanking the screen.
  for (const e of [-1, 1]) k.at(e * 3.3, 0, ROOM.back, 0, () => {
    k.box(0, 1.25, .012, 2.3, 2.5, .02, oakPale, WOOD);
    k.box(0, 2.5, .2, 2.34, .035, .4, oak, WOOD, .004);
    for (const u of [-1.15, 0, 1.15]) k.box(u, 1.25, .2, .03, 2.5, .39, oak, WOOD, .004);
    for (const y of [.1, .6, 1.08, 1.56, 2.04]) k.box(0, y - .013, .2, 2.28, .026, .38, oak, WOOD, .003);
    for (const u of [-.575, .575]) {
      for (const s of [-.27, .27]) { basket(k, u + s, .1, .2, .48, .3, .33); k.pile(u + s, .28, .2, .4, .26, 3, k.pick(naturals), CLOTH, false); }
      for (let i = 0; i < 3; i++) k.pile(u + (i - 1) * .34, .6, .2, .29, .28, 7, [white, oat, mist, rose, linen, moss][(i + (u > 0 ? 3 : 0)) % 6]!, KNIT, false);
      for (let i = 0; i < 3; i++) i === 1 ? books(k, u, 1.08, .2, .2, .26, 9, [linen, indigo, clay, white, moss])
        : bowls(k, u + (i - 1) * .33, 1.08, .2, .1, .07, 4, i ? 0xe7dfd0 : 0x8d958e);
      vase(k, u - .28, 1.56, .2, .24, [0xcbbda6, 0x7f857d][u > 0 ? 1 : 0]!, 0, 0);
      vase(k, u + .02, 1.56, .22, .17, 0xe9e2d5, 0, 0);
      vase(k, u + .3, 1.56, .2, .29, 0xb58f73, 0, 0);
      for (const s of [-.27, .27]) k.box(u + s, 2.04 + .13, .2, .46, .26, .32, linen, CLOTH, .01);
    }
  });

  // Living corner on a wool rug.
  k.box(-.35, .008, -3.85, 3.4, .016, 2.3, 0xd5cab6, WEAVE, .005);
  k.box(-.35, .0165, -3.85, 3.2, .002, 2.1, 0xe0d6c3, WEAVE);
  k.at(-1.0, .016, -4.7, 0, () => sofa(k));
  k.at(-.85, .016, -3.45, 0, () => {
    k.box(0, .33, 0, 1.1, .03, .56, oak, WOOD, .01);
    k.box(0, .16, 0, .96, .016, .42, oakPale, WOOD, .004);
    for (const e of [-1, 1]) for (const f of [-1, 1]) k.tube([[e * .48, 0, f * .21], [e * .46, .32, f * .2]], .014, oak, WOOD, 8, .02);
    books(k, -.3, .345, .02, .22, .29, 3, [linen, clay, white]);
    teapot(k, .1, .345, -.05, .5, 0x565b58);
    cup(k, .28, .345, .08, 0xe2d9c8, true);
    books(k, .15, .168, 0, .26, .3, 4, [oat, indigo]);
  });
  k.at(1.1, .016, -3.75, -.95, () => {
    // Low lounge chair, slung cushions in an oak frame.
    for (const e of [-1, 1]) {
      k.tube([[e * .34, 0, .32], [e * .34, .52, .28]], .015, oak, WOOD, 8, .018);
      k.tube([[e * .34, 0, -.36], [e * .34, .5, -.26]], .015, oak, WOOD, 8, .018);
      k.box(e * .34, .53, .01, .06, .026, .72, oak, WOOD, .01);
    }
    k.box(0, .25, .02, .66, .035, .6, oak, WOOD, .006);
    k.at(0, .335, .04, 0, () => k.soft(0, 0, 0, .6, .13, .62, .05, 0x98a08a, CLOTH, .025), -.08);
    k.at(0, .62, -.3, 0, () => { k.box(0, 0, -.075, .62, .56, .02, oak, WOOD, .006); k.soft(0, 0, 0, .58, .56, .13, .05, 0x98a08a, CLOTH, .025); }, -.3);
  });
  k.at(.36, .016, -4.95, 0, () => {
    // Paper floor lamp.
    k.turn(0, 0, 0, [[0, 0], [.15, 0], [.15, .018], [.15, .018], [0, .022]], oakDeep, WOOD, 20);
    k.tube([[0, .02, 0], [0, .9, 0]], .009, oakDeep, WOOD, 8);
    washi(k, 0, 1.12, 0, .23);
  });
  k.at(2.0, 0, -5.05, 0, () => {
    k.turn(0, 0, 0, [[.14, 0], [.15, .005], [.2, .2], [.21, .34], [.21, .36], [.19, .36], [.185, .31], [0, .31]], 0xc3b7a3, GLAZE, k.low ? 14 : 26);
    for (let i = 0; i < 5; i++) {
      const a = i * 1.257 + .3, h = 1.35 + k.rnd() * .5, s = .2 + k.rnd() * .16;
      const at = (t: number): V3 => [Math.cos(a) * s * t * t, .3 + (h - .3) * t, Math.sin(a) * s * t * t];
      k.tube([at(0), at(.35), at(.7), at(1)], .013, 0x83705a, WOOD, 6, .004);
      const n = k.low ? 26 : 60;
      for (let j = 0; j < n; j++) {
        const [x, y, z] = at(.38 + .62 * j / n), b = j * 2.4;
        k.leaf([x + Math.cos(b) * .05, y, z + Math.sin(b) * .05], b, .1 + k.rnd() * .7, .08 + k.rnd() * .05, .014, k.pick([0x7c8767, 0x68775a, 0x929a7a]));
      }
    }
  });

  // Dining table, set for four. This is also the close view.
  k.at(.15, 0, -.7, 0, () => {
    table(k, 1.95, .72, .9, oak);
    const glaze = [0xe9e3d7, 0xa9b0a6, 0xd9cbb5, 0x7d8689];
    const setting = (x: number, z: number, ry: number, i: number) => k.at(x, .72, z, ry, () => {
      k.box(0, .002, 0, .42, .004, .3, i % 2 ? 0xb9ab8e : 0xd5c8ad, WEAVE);
      k.contact(-.03, .004, -.01, .19, .19, true);
      plate(k, -.03, .004, -.01, .118, glaze[i]!, k.low ? 16 : 40);
      bowl(k, -.03, .015, -.01, .066, .052, glaze[(i + 1) % 4]!, true);
      cup(k, .145, .004, -.085, glaze[(i + 2) % 4]!, true);
      k.box(.15, .012, .055, .072, .012, .15, linen, CLOTH, .004);
      k.box(-.13, .009, .128, .014, .01, .034, 0x6f7a7c, GLAZE, .003);
      for (const e of [0, 1]) k.tube([[-.17, .017, .125 + e * .009], [.07, .013, .125 + e * .007]], .0022, 0x8a5b3c, WOOD, 6, .0036);
    });
    setting(-.48, .26, 0, 0);
    setting(.44, .26, 0, 1);
    setting(-.48, -.27, Math.PI, 2);
    setting(.44, -.27, Math.PI, 3);
    // Shared dishes down the middle.
    k.box(0, .729, 0, .34, .018, .22, oakDeep, WOOD, .006);
    teapot(k, -.05, .738, 0, .35, 0x8a9088);
    cup(k, .11, .738, .02, 0xe6dfd1);
    bowl(k, .74, .72, .02, .125, .085, 0xd3c5ae, true);
    for (let i = 0; i < 5; i++) k.turn(.74 + Math.cos(i * 1.257) * .052, .757 + (i % 2) * .006, .02 + Math.sin(i * 1.257) * .052,
      [[0, 0], [.022, .005], [.034, .026], [.027, .049], [.006, .055], [0, .052]], [0xd29a4e, 0xcf8f45][i % 2]!, GLAZE, k.low ? 8 : 16);
    vase(k, -.8, .72, .0, .19, 0xded5c5, 4, .22);
    // Three paper lanterns at different heights.
    for (const [x, y, r] of [[-.52, 2.02, .17], [.08, 2.2, .26], [.66, 1.97, .14]] as const) { wires(k, x, y + r * .9, 0); washi(k, x, y, 0, r); }
  });
  chair(k, -.35, -1.36, 0);
  chair(k, .62, -1.42, .12);
  chair(k, -1.22, -.68, Math.PI / 2 + .1);
  k.at(.2, 0, .02, 0, () => table(k, 1.45, .42, .32, oakPale));

  // Bed against the left wall.
  k.at(-3.5, 0, -1.5, 0, () => {
    k.box(0, .2, 0, 2.08, .1, 1.5, oak, WOOD, .01);
    k.box(-1.04, .5, 0, .035, .72, 1.54, oak, WOOD, .008);
    for (const e of [-1, 1]) for (const f of [-1, 1]) k.box(e * .92, .08, f * .64, .06, .16, .06, oak, WOOD, .006);
    k.soft(0, .36, 0, 2.0, .24, 1.44, .06, 0xefe9dd, CLOTH);
    k.soft(.22, .47, 0, 1.6, .12, 1.56, .055, 0xdcd3c1, CLOTH, .03);
    for (const e of [-1, 1]) k.soft(.24, .35, e * .755, 1.54, .26, .04, .018, 0xdcd3c1, CLOTH);
    k.soft(.62, .535, 0, .56, .036, 1.6, .017, 0x7f8a86, KNIT, .012);
    for (const e of [-1, 1]) {
      k.at(-.82, .56, e * .36, 0, () => k.soft(0, 0, 0, .13, .4, .62, .06, white, CLOTH, .04), 0, .42);
      k.at(-.64, .55, e * .35, 0, () => k.soft(0, 0, 0, .11, .33, .52, .05, e < 0 ? flax : 0xa7ae9c, CLOTH, .04), 0, .5);
    }
  });

  // Towels and bed linen beyond it.
  k.at(-ROOM.x, 0, 2, Math.PI / 2, () => shelving(k, 3.2, 2, .4, [.2, .66, 1.1, 1.54, 1.98], 2.4, (bay, level, x, y, w) => {
    const tone = [white, 0xd3c4aa, mist, 0xb9a594, 0x8f9785][(level + bay * 2) % 5]!;
    if (level === 2) for (let j = 0; j < 3; j++) for (let i = 0; i < 8 - j; i++) k.at(x + (i - (7 - j) / 2) * w / 8.4, y + .066 + j * .108, .21, 0, () => {
      k.turn(0, 0, 0, [[0, -.17], [.046, -.17], [.063, -.155], [.063, .155], [.046, .17], [.046, .17], [.032, .155], [.032, .155], [.02, .17], [0, .165]], shade(tone, .97 + k.rnd() * .05), KNIT, k.low ? 8 : 12);
    }, Math.PI / 2);
    else if (level === 0) for (const u of [-.25, .25]) basket(k, x + u * w, y, .2, w * .46, .28, .34);
    else for (let i = 0; i < 4; i++) k.pile(x + (i - 1.5) * w / 4, y, .2, w / 4 - .03, .31, 6 + (i + level) % 3, shade(tone, 1 - i * .035), KNIT, false);
  }));

  // Kitchen stock along the right wall.
  k.at(ROOM.x, 0, -2, -Math.PI / 2, () => shelving(k, 6.4, 4, .4, [.2, .68, 1.12, 1.54, 1.94], 2.35, (bay, level, x, y, w) => {
    const row = (n: number, put: (u: number, i: number) => void) => { for (let i = 0; i < n; i++) put(x + (i + .5 - n / 2) * w / n, i); };
    if (level === 0) row(3, (u, i) => i === 1 ? k.box(u, y + .14, .2, w / 3 - .05, .28, .32, kraft, PAPER, .005) : basket(k, u, y, .2, w / 3 - .04, .26, .34));
    else if ((bay + level) % 4 === 0) row(4, (u, i) => pot(k, u, y, .2, .115, .1 + (i % 2) * .05, i < 2 ? steel : level % 2 ? white : 0x6b7374, i < 2 ? METAL : GLAZE));
    else if ((bay + level) % 4 === 1) row(5, (u, i) => {
      if (i % 2) plates(k, u, y, .2, .118, 8, [0xe6dfd1, 0x8d958e][i >> 1]!);
      else { bowls(k, u, y, .28, .082, .065, 4, glazeFor(i + level)); if (!k.low) bowls(k, u, y, .11, .082, .065, 5, glazeFor(i + level)); }
    });
    else if ((bay + level) % 4 === 2) row(9, (u, i) => {
      if (level === 1) jar(k, u, y, .22, .055, .2, [0xd9c7a0, 0xb79a62, 0x8a6547][i % 3]!);
      else for (const z of k.low ? [.18, .31] : [.12, .22, .32]) k.turn(u, y, z, [[0, .008], [.029, .004], [.031, 0], [.036, .1], [.034, .1], [.029, .012]], 0xe4eeea, GLASS, k.low ? 8 : 14);
    });
    else {
      // Boards on edge, a crock of oak tools, tea towels.
      for (let i = 0; i < 5; i++) k.at(x - w * .4 + i * .055, y + .15, .19, 0, () => k.box(0, 0, 0, .02, .29, .24 + (i % 2) * .05, i % 2 ? oakDeep : oakPale, WOOD, .006), 0, -.06);
      for (const u of [.02, .16]) {
        k.turn(x + u, y, .2, [[.045, 0], [.053, .006], [.055, .14], [.051, .14], [.048, .02]], u > .1 ? 0x868e8a : 0xe3dac9, GLAZE, k.low ? 10 : 18);
        for (let i = 0; i < 6; i++) {
          const a = i * 1.047, tip: V3 = [x + u + Math.cos(a) * .058, y + .255 + (i % 3) * .015, .2 + Math.sin(a) * .058];
          k.tube([[x + u, y + .02, .2], tip], .005, oak, WOOD, 6);
          k.box(tip[0], tip[1] + .024, tip[2], .034, .06, .008, oak, WOOD, .003);
        }
      }
      k.pile(x + w * .37, y, .2, .24, .3, 7, [linen, indigo, moss][bay % 3]!, CLOTH, false);
    }
  }));

  // Tableware island beside the aisle.
  k.at(2.72, 0, -2.2, 0, () => {
    table(k, .95, .8, 1.7, oak, .28);
    k.box(0, .9, -.45, .82, .02, .6, oakPale, WOOD, .003);
    for (const e of [-1, 1]) {
      k.box(e * .4, .85, -.45, .02, .1, .59, oakPale, WOOD);
      plates(k, e * .24, .8, .62, .13, 7, e < 0 ? 0xe9e2d5 : 0x939b95);
      bowls(k, e * .24, .8, .3, .1, .075, 5, e < 0 ? 0xb79274 : 0xe3dac9);
      bowls(k, e * .24, .91, -.3, .085, .07, 6, e < 0 ? 0x7e888a : 0xd4c5ae);
      for (let j = 0; j < 4; j++) cup(k, e * .24 + (j % 2 - .5) * .1, .91, -.58 - Math.floor(j / 2) * .1, glazeFor(j));
      basket(k, e * .21, .293, .4, .38, .22, .5);
      k.pile(e * .21, .293, -.35, .34, .5, 7, e < 0 ? linen : mist, CLOTH, false);
    }
    teapot(k, 0, .8, .02, .8, 0x5f6562);
  });

  // Behind the visitor: console, hung cloth, aprons.
  k.at(1.0, 0, 4.72, Math.PI, () => {
    k.box(0, .42, 0, 2.2, .5, .42, oakPale, WOOD, .006);
    k.box(0, .69, 0, 2.26, .032, .46, oak, WOOD, .006);
    for (let i = 0; i < 44; i++) k.box(-1.053 + i * .049, .42, .217, .022, .44, .012, oak, WOOD);
    for (const e of [-1, 1]) for (const f of [-1, 1]) k.box(e * 1.0, .085, f * .15, .05, .17, .05, oak, WOOD, .005);
    vase(k, -.7, .706, 0, .3, 0xa89a86, 5, .34);
    books(k, .05, .706, .02, .2, .27, 6, [linen, clay, indigo, white]);
    k.turn(.7, .706, 0, [[.08, 0], [.08, .02], [.012, .026], [.012, .1]], oakDeep, WOOD, 16);
    washi(k, .7, .95, 0, .15);
    k.box(0, 2.36, -.24, 1.5, .03, .03, oakDeep, WOOD, .006);
    k.soft(0, 1.76, -.245, 1.36, 1.18, .012, .005, 0xc9bfa9, CLOTH);
    k.soft(0, 1.4, -.236, 1.36, .4, .008, .003, 0x77837f, CLOTH);
  });
  pegs(k, -2.5, 1.8, ROOM.front, Math.PI, 2.4, 5, (i, x) => tote(k, x, .02, .05, 0, [charcoal, linen, moss, oat, indigo][i]!));
  return lamps;
}
const glazeFor = (i: number) => [0xe6dfd1, 0x949c95, 0xcbb99d, 0x747f83, 0xb98f73][i % 5]!;

// ---- Light and surface ----

const vertexShader = `
attribute vec4 tint;
attribute vec4 grain;
varying vec3 wp, wn, eye, col;
varying vec4 loc;
varying float kindv;
void main(){
  wp=position; wn=normal; loc=grain;
  col=pow(tint.rgb,vec3(2.2));
  kindv=tint.a*255.;
  eye=(cameraPosition-modelMatrix[3].xyz)*mat3(modelMatrix);
  gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
}`;

const fragmentShader = `
varying vec3 wp, wn, eye, col;
varying vec4 loc;
varying float kindv;
uniform highp sampler3D goods;
uniform vec3 lo, hi, volumeSize;
uniform float cell, day;
uniform vec4 pane;
uniform vec4 lampP[LAMPS];
uniform vec4 lampD[LAMPS];

float hash2(vec2 p){ vec3 q=fract(p.xyx*vec3(.1031,.1030,.0973)); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
float hash3(vec3 p){ p=fract(p*vec3(.1031,.1030,.0973)); p+=dot(p,p.yxz+33.33); return fract((p.x+p.y)*p.z); }
float n3(vec3 p){
  vec3 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
  vec2 e=vec2(0.,1.);
  return mix(
    mix(mix(hash3(i),hash3(i+e.yxx),f.x),mix(hash3(i+e.xyx),hash3(i+e.yyx),f.x),f.y),
    mix(mix(hash3(i+e.xxy),hash3(i+e.yxy),f.x),mix(hash3(i+e.xyy),hash3(i+e.yyy),f.x),f.y),f.z);
}
// Detail disappears before it can alias.
float seen(float px,float period){ return 1.-smoothstep(.22,.55,px/period); }
float joint(float x,float pitch,float width,float px){
  float d=abs(fract(x/pitch+.5)-.5)*pitch;
  return (1.-smoothstep(width-px*.5,width+px*.5+.0001,d))*min(1.,2.*width/max(px,.0001)+.15);
}

vec4 cone(vec3 p,vec3 d,float aperture,int steps){
  vec4 sum=vec4(0.);
  float t=cell*.6;
  for(int i=0;i<14;i++){
    if(i>=steps||sum.a>.96) break;
    float wide=max(cell,t*aperture);
    vec3 q=(p+d*t-lo)/volumeSize;
    if(any(lessThan(q,vec3(0.)))||any(greaterThan(q,vec3(1.)))) break;
    vec4 s=textureLod(goods,q,log2(wide/cell));
    s*=min(1.35,1./max(s.a,.001));
    sum+=(1.-sum.a)*s;
    t+=wide*.9;
  }
  return sum;
}
// What a polished surface sees where no goods are in the way.
vec3 around(vec3 p,vec3 r){
  vec3 inv=1./(r+vec3(equal(r,vec3(0.)))*1e-4);
  vec3 far=max((lo-p)*inv,(hi-p)*inv);
  vec3 h=p+r*min(min(far.x,far.y),far.z);
  vec3 c=vec3(.56,.52,.45)*(.72+.28*smoothstep(0.,2.6,h.y));
  if(h.y>hi.y-.02){ float s=(abs(h.x)-1.9)/.13; c=vec3(.56,.54,.5)+vec3(1.5,1.36,1.1)*exp(-s*s)*step(abs(h.z+.5),4.8); }
  else if(h.y<.02) c=vec3(.36,.29,.2);
  else if(h.z<lo.z+.02){
    vec2 a=smoothstep(pane.xz-.08,pane.xz+.08,h.xy)*(1.-smoothstep(pane.yw-.08,pane.yw+.08,h.xy));
    c=mix(c,vec3(1.15,1.05,.9),a.x*a.y*step(.01,day));
  }
  return c;
}
vec3 timber(vec3 c,vec3 q,float px){
  float drift=n3(q*vec3(1.3,8.,8.));
  float rings=.5+.5*sin((q.y+q.z*.8+drift*.085+n3(q*vec3(3.,20.,20.))*.012)*250.);
  c*=.93+.14*drift;
  c=mix(c,c*vec3(.85,.77,.66),rings*rings*.42*seen(px,.025));
  c*=1.+(n3(q*vec3(6.,240.,240.))-.5)*.2*seen(px,.0042);
  c*=1.-.16*smoothstep(.7,.9,n3(q*vec3(16.,560.,560.)))*seen(px,.0018);
  return c;
}

void main(){
  int kind=int(kindv+.5);
  float px=length(fwidth(wp));
  vec3 V=normalize(eye-wp), N=normalize(wn), g=cross(dFdx(wp),dFdy(wp));
  if(dot(g,V)<0.) g=-g;
  if(dot(N,g)<0.) N=-N;
  float nv=clamp(dot(N,V),0.,1.);

#ifdef GLASS_PASS
  if(kind==15){
    vec3 size=pow(col,vec3(1./2.2));
    float bend=size.z>.5?min(size.x,size.y)*.5:.006;
    float away=length(max(abs(loc.xy)-size.xy*.5+bend,vec2(0.)))-bend;
    gl_FragColor=vec4(.05,.035,.022,.5*exp(-max(away,0.)/.009)*(1.-smoothstep(.014,.023,away)));
  } else {
  float edge=.04+.96*pow(1.-nv,5.);
  vec3 seenIn=around(wp,reflect(-V,N));
  float shine=0.;
  for(int i=0;i<LAMPS;i++) shine+=pow(max(dot(N,normalize(normalize(lampP[i].xyz-wp)+V)),0.),420.);
  gl_FragColor=vec4(min(seenIn+shine,vec3(1.)),clamp(.055+edge*.75+shine*.7,0.,.9));
  }
#else

  vec3 c=col, q=loc.xyz+loc.w*vec3(3.17,1.93,2.41);
  float glossy=0., rough=.3, power=24., shiny=0., wrap=.08, sheen=0., glow=0.;
  if(kind==1){ c=timber(c,q,px); glossy=.32; rough=.42; shiny=.05; power=30.; }
  else if(kind==2){
    float slub=n3(q*vec3(38.,620.,38.))+n3(q*vec3(620.,38.,620.))-1.;
    float crease=n3(q*vec3(9.,13.,9.));
    c*=1.+slub*.3*seen(px,.0026); c*=.94+.11*crease;
    N=normalize(N+(vec3(crease,n3(q*vec3(14.,9.,11.)+7.),n3(q*11.+3.))-.5)*.26);
    wrap=.24; sheen=.1;
  }
  else if(kind==3){ c*=.96+.08*n3(q*vec3(8.,400.,400.)); glossy=1.; rough=.2; shiny=.5; power=70.; }
  else if(kind==4){
    float fleck=smoothstep(.83,.9,n3(q*430.));
    c*=.95+.1*n3(q*26.); c=mix(c,c*vec3(.55,.45,.36),fleck*.5*seen(px,.0022));
    N=normalize(N+(vec3(n3(q*60.),n3(q*60.+5.),n3(q*60.+9.))-.5)*.05);
    glossy=.8; rough=.16; shiny=.55; power=130.;
  }
  else if(kind==5) c*=.965+.07*n3(q*vec3(160.,160.,160.))*seen(px,.006);
  else if(kind==7){
    float id=floor(wp.x/.145), along=wp.z+hash2(vec2(id,3.))*1.9, piece=floor(along/1.9);
    float own=hash2(vec2(id,piece));
    c=timber(c*(.88+.2*own),vec3(along,wp.x-id*.145,own*6.),px);
    float gap=max(joint(wp.x,.145,.0011,px),joint(along,1.9,.0011,px));
    c*=1.-.5*gap;
    glossy=.62; rough=.24; shiny=.04; power=40.;
  }
  else if(kind==8){ c*=.84+.3*n3(q*70.); wrap=.35; glossy=.35; rough=.4; }
  else if(kind==9){
    float u=q.x, v=q.y+q.z;
    float over=abs(sin(u*300.+step(0.,sin(v*560.))*1.5708)), cord=abs(sin(v*560.));
    c*=mix(.84,(.58+.42*over)*(.72+.28*cord),seen(px,.0075)); c*=.93+.14*n3(q*18.);
    wrap=.15;
  }
  else if(kind==10) c*=1.-.24*smoothstep(.35,.8,n3(vec3(q.z*2100.,q.x*3.,1.)))*seen(px,.0012);
  else if(kind==11){
    c*=mix(.93,.8+.2*abs(sin(q.x*640.))*(.8+.2*abs(sin((q.y+q.z)*900.))),seen(px,.0048));
    c*=.95+.1*n3(q*22.);
    wrap=.3; sheen=.14;
  }
  else if(kind==13){
    float a=n3(wp*vec3(1.2,1.,1.4)), b=n3(wp*vec3(6.,1.,7.)+4.), d=n3(wp*vec3(130.,1.,130.));
    c*=.86+.16*a+.09*b+.05*(d-.5)*seen(px,.008);
    c*=1.-.32*max(joint(wp.x+.95,1.9,.0018,px),joint(wp.z+.6,1.9,.0018,px));
    glossy=.72; rough=.2; shiny=.03;
  }
  else if(kind==0) c*=.965+.05*n3(wp*vec3(2.3,3.1,2.3))+.02*n3(wp*vec3(38.,60.,38.))*seen(px,.02);
  nv=clamp(dot(N,V),0.,1.);

  if(kind==6) glow=1.15;
  if(kind==12){
    float fibre=n3(q*vec3(24.,260.,40.))*.5+n3(q*vec3(210.,30.,60.)+8.)*.5;
    glow=.86+.12*(fibre-.5)*seen(px,.006)*2.+.07*n3(wp*2.);
    glow*=.86+.16*nv;
  }
  if(glow>0.){ gl_FragColor=vec4(min(c*glow,vec3(1.)),1.); }
  else {
    vec3 P=wp+N*cell*.75;
    vec4 near=cone(P,N,1.05,SHADE_STEPS);
#ifndef PHONE
    vec4 over=cone(P,normalize(N+vec3(.12,.7,.18)),.8,SHADE_STEPS);
    near=mix(near,over,.45);
#endif
    // Room corners, which the goods volume does not know about.
    vec3 gap=max(min(wp-lo,hi-wp),vec3(0.));
    vec3 fold=mix(1.-.3*exp(-gap*4.6),vec3(1.),step(.5,abs(N)));
    float open=(1.-.8*near.a)*fold.x*fold.y*fold.z;

    float e=0., s=0.;
    vec3 toward=vec3(0.,.002,0.);
    for(int i=0;i<LAMPS;i++){
      vec3 l=lampP[i].xyz-wp; float d2=dot(l,l); l*=inversesqrt(max(d2,.0001));
      float w=smoothstep(lampD[i].w,mix(lampD[i].w,1.,.75),dot(-l,lampD[i].xyz))*lampP[i].w/(.3+.16*d2);
      float lit=w*max(0.,(dot(N,l)+wrap)/(1.+wrap));
      e+=lit; toward+=l*(lit+.0001);
      s+=w*pow(max(dot(N,normalize(l+V)),0.),power);
    }
    float shadow=e>.01?cone(P,normalize(toward),.2,BEAM_STEPS).a:0.;
    float beam=1.-.9*shadow;
    vec3 light=mix(vec3(.57,.52,.445),vec3(.69,.67,.625),N.y*.5+.5)*open;
    light+=near.rgb*.34*fold.y;
    light+=vec3(1.,.895,.74)*e*beam;
    // The paper screen lends a cooler edge to whatever stands before it.
    light+=vec3(.9,.95,1.)*day*exp(-(wp.z-lo.z)*.4)*(.5-.5*N.z)*open;
    if(N.y<-.9&&wp.y>hi.y-.004) light+=vec3(.2,.19,.17)+vec3(.24,.215,.17)*exp(-abs(abs(wp.x)-1.9)*2.6);

    vec3 result=c*light;
    result+=c*sheen*pow(1.-nv,3.)*open*2.;
    if(glossy>0.){
      vec3 r=reflect(-V,N);
      vec4 hit=cone(P,r,rough,MIRROR_STEPS);
      vec3 mirror=hit.rgb*.7+(1.-hit.a)*around(wp,r);
      if(kind==3) result=mix(result,mirror*c*1.15,.72);
      else result=mix(result,mirror,glossy*(.04+.6*pow(1.-nv,5.))*(.4+.6*open));
    }
    result+=vec3(1.,.93,.82)*s*shiny*beam;
    // Highlights roll off as they would on film; middle values stay put.
    vec3 above=max(result-.58,vec3(0.));
    result=min(result,vec3(.58))+.4*(1.-exp(-above/.4));
    gl_FragColor=vec4(result,1.);
  }
#endif
  #include <colorspace_fragment>
  gl_FragColor.rgb+=(hash2(gl_FragCoord.xy)-.5)/255.;
}`;

export function seibuLiving(level: "1F" | "2F", low: boolean): { group: THREE.Group; aisle: View; display: View } {
  const volume = new Volume(low ? .13 : .085), k = new Kit(low, volume);
  const lamps = level === "1F" ? dailyGoods(k) : homeAndKitchen(k);
  const goods = volume.texture(), s = volume.cell;
  const uniforms = {
    goods: { value: goods },
    lo: { value: new THREE.Vector3(-ROOM.x, 0, ROOM.back) },
    hi: { value: new THREE.Vector3(ROOM.x, ROOM.y, ROOM.front) },
    volumeSize: { value: new THREE.Vector3(volume.n[0] * s, volume.n[1] * s, volume.n[2] * s) },
    cell: { value: s },
    day: { value: level === "2F" ? .34 : 0 },
    pane: { value: new THREE.Vector4(-1.9, 1.9, .3, 2.6) },
    lampP: { value: lamps.map(l => new THREE.Vector4(...l.from, l.power)) },
    lampD: { value: lamps.map(l => {
      const d = new THREE.Vector3(...l.to).sub(new THREE.Vector3(...l.from)).normalize();
      return new THREE.Vector4(d.x, d.y, d.z, l.spread);
    }) },
  };
  const defines: Record<string, number> = {
    LAMPS: lamps.length, SHADE_STEPS: low ? 3 : 5, BEAM_STEPS: low ? 6 : 11, MIRROR_STEPS: low ? 5 : 12,
  };
  if (low) defines.PHONE = 1;
  const solid = new THREE.ShaderMaterial({ name: "living-solid", vertexShader, fragmentShader, uniforms, defines, side: THREE.DoubleSide });
  const clear = new THREE.ShaderMaterial({ name: "living-glass", vertexShader, fragmentShader, uniforms, defines: { ...defines, GLASS_PASS: 1 },
    side: THREE.DoubleSide, transparent: true, depthWrite: false });
  // The volume hangs off a uniform, where a sweep of material maps would miss it.
  solid.addEventListener("dispose", () => goods.dispose());

  const group = new THREE.Group();
  group.name = `seibu-living-${level}`;
  group.add(new THREE.Mesh(k.solid.geometry(), solid), new THREE.Mesh(k.glass.geometry(), clear));
  return level === "1F"
    ? { group, aisle: { eye: [1.0, 1.56, 3.75], target: [-.12, 1.1, -3.2] }, display: { eye: [2.2, 1.56, .5], target: [2.42, .9, -1.35] } }
    : { group, aisle: { eye: [-1.25, 1.56, 3.6], target: [.12, 1.08, -3] }, display: { eye: [.62, 1.58, .72], target: [.1, .8, -.85] } };
}
