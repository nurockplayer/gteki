// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
// Illustrative rooms for the annex's upper floors: a culture lobby, a tennis
// reception and rooftop courts. Nothing here is surveyed. Metres, Y up, facing -Z.
import * as THREE from "three";

type V3 = [number, number, number];
type View = { eye: V3; target: V3 };
type Scene = { group: THREE.Group; aisle: View; display: View };
type Slot = "floor" | "matte" | "wood" | "gloss" | "metal" | "glow" | "leaf" | "shade" | "mesh" | "glass";
type Field = (x: number, y: number, z: number) => number;
type Light = (x: number, y: number, z: number, nx: number, ny: number, nz: number) => number;
type Opt = {
  uv?: [number, number];
  gain?: number | Field; // world position
  alpha?: number;
  mix?: [number, Field]; // second colour and its weight, in the part's own space
};
type Bank = { p: number[]; n: number[]; u: number[]; c: number[]; ix: number[]; shown: number[] };
type Pixel = [number, number, number, number];

const PI = Math.PI, TAU = PI * 2;
const LIT = new Set<Slot>(["floor", "matte", "wood", "gloss", "metal", "leaf"]);
const MIRRORED = new Set<Slot>(["matte", "wood", "gloss", "metal", "glow"]);

const clamp = (x: number) => Math.min(1, Math.max(0, x));
const smooth = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const near = (d: number, size: number) => Math.exp(-Math.max(0, d) / size);
const bell = (d: number, size: number) => Math.exp(-(d * d) / (size * size));

function hash(i: number, j: number) {
  let h = (Math.imul(i, 374761393) + Math.imul(j, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function sequence(seed: number) {
  let s = seed;
  return () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
}
/** Value noise that repeats every px by py lattice cells. */
function noise(x: number, y: number, px: number, py: number) {
  const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j;
  const a = u * u * (3 - 2 * u), b = v * v * (3 - 2 * v);
  const at = (p: number, q: number) => hash(((p % px) + px) % px, ((q % py) + py) % py);
  return (at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) + (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b;
}

function tile(size: number, metres: [number, number], paint: (u: number, v: number) => Pixel) {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0, k = 0; y < size; y++) for (let x = 0; x < size; x++)
    for (const c of paint((x + .5) / size, (y + .5) / size)) data[k++] = Math.round(clamp(c) * 255);
  const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 8;
  t.repeat.set(1 / metres[0], 1 / metres[1]);
  t.needsUpdate = true;
  return t;
}

const plaster = (u: number, v: number): Pixel => {
  const k = .9 + .06 * noise(u * 7, v * 7, 7, 7) + .02 * noise(u * 31, v * 31, 31, 31) + .02 * noise(u * 128, v * 128, 128, 128);
  return [k, k, k * .995, 1];
};
/** Grain runs along u. */
const timber = (u: number, v: number): Pixel => {
  const streak = noise(u * 3, v * 46, 3, 46) * .6 + noise(u * 7, v * 118, 7, 118) * .4;
  const ring = Math.sin(TAU * (v * 6 + 1.1 * noise(u * 2, v * 3, 2, 3)));
  const pore = noise(u * 22, v * 230, 22, 230) > .84 ? .07 : 0;
  const k = .79 + .17 * streak + .04 * ring - pore;
  return [k, k * .985, k * .96, 1];
};
const terrazzo = (u: number, v: number): Pixel => {
  const n = 44, x = u * n, y = v * n, i = Math.floor(x), j = Math.floor(y);
  if (Math.min(u, v, 1 - u, 1 - v) < .0022) return [.68, .66, .62, 1];
  const base = .95 + .035 * noise(u * 9, v * 9, 9, 9);
  for (let p = i - 1; p <= i + 1; p++) for (let q = j - 1; q <= j + 1; q++) {
    const a = ((p % n) + n) % n, b = ((q % n) + n) % n, turn = hash(a + 91, b) * PI;
    const dx = x - p - hash(a, b), dy = y - q - hash(a, b + 57);
    const s = dx * Math.cos(turn) + dy * Math.sin(turn), t = dy * Math.cos(turn) - dx * Math.sin(turn);
    if (Math.abs(s) + Math.abs(t) * 1.7 > .12 + .42 * hash(a + 13, b + 29) ** 2) continue;
    const tone = hash(a + 5, b + 77);
    return tone < .3 ? [.72, .68, .62, 1] : tone < .5 ? [.83, .72, .58, 1] : tone < .6 ? [.52, .5, .48, 1] : [1, .99, .96, 1];
  }
  return [base, base * .99, base * .965, 1];
};
const resin = (u: number, v: number): Pixel => {
  const k = .93 + .05 * noise(u * 5, v * 5, 5, 5) + .02 * noise(u * 90, v * 90, 90, 90) - (hash(Math.floor(u * 200), Math.floor(v * 200)) > .985 ? .1 : 0);
  return [k, k, k, 1];
};
const acrylic = (u: number, v: number): Pixel => {
  const k = .84 + .07 * noise(u * 4, v * 4, 4, 4) + .09 * noise(u * 170, v * 170, 170, 170);
  return [k, k, k, 1];
};
/** Four by four square cells. Turned 45 degrees it is chain link. */
const lattice = (u: number, v: number): Pixel => {
  const edge = (t: number) => { const f = (t * 4) % 1; return Math.min(f, 1 - f); };
  return [1, 1, 1, 1 - smooth(.035, .065, Math.min(edge(u), edge(v)))];
};

/** Small HDR surroundings so glaze, lacquer and steel have something to reflect. */
function surroundings(paint: (azimuth: number, up: number) => V3) {
  const w = 256, h = 128, data = new Uint16Array(w * h * 4);
  for (let y = 0, k = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const c = paint(((x + .5) / w) * TAU, Math.sin(((y + .5) / h - .5) * PI));
    for (const e of [...c, 1]) data[k++] = THREE.DataUtils.toHalfFloat(e);
  }
  const t = new THREE.DataTexture(data, w, h, THREE.RGBAFormat, THREE.HalfFloatType);
  t.mapping = THREE.EquirectangularReflectionMapping;
  t.magFilter = t.minFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

const pose = (x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) => new THREE.Matrix4().compose(
  new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz));

function shell(pos: number[], uv: number[], ix: number[], nor?: number[]) {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(ix);
  if (nor) g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3)); else g.computeVertexNormals();
  return g;
}

/** Box with an eased edge. Face normals run into the bevel, so edges catch light. UVs in metres, grain on the long side. */
function easedBox(w: number, h: number, d: number, r: number, seed: number) {
  const half: V3 = [w / 2, h / 2, d / 2], pos: number[] = [], nor: number[] = [], uv: number[] = [], ix: number[] = [];
  const du = hash(seed, 3) * 3, dv = hash(seed, 8) * 3;
  for (let c = 0; c < 8; c++) {
    const s: V3 = [c & 1 ? 1 : -1, c & 2 ? 1 : -1, c & 4 ? 1 : -1];
    for (let a = 0; a < 3; a++) {
      const p = [0, 1, 2].map(k => s[k]! * (half[k]! - (k === a ? 0 : r)));
      let b = (a + 1) % 3, e = (a + 2) % 3;
      if (half[b]! < half[e]!) [b, e] = [e, b];
      pos.push(p[0]!, p[1]!, p[2]!);
      nor.push(a === 0 ? s[0] : 0, a === 1 ? s[1] : 0, a === 2 ? s[2] : 0);
      uv.push(p[b]! + du, p[e]! + dv);
    }
  }
  const tri = (i: number, j: number, k: number) => {
    const at = (n: number) => new THREE.Vector3(pos[n * 3]!, pos[n * 3 + 1]!, pos[n * 3 + 2]!);
    const A = at(i), B = at(j), C = at(k);
    const out = B.clone().sub(A).cross(C.clone().sub(A)).dot(A.add(B).add(C)) > 0;
    ix.push(i, out ? j : k, out ? k : j);
  };
  const quad = (i: number, j: number, k: number, l: number) => { tri(i, j, k); tri(i, k, l); };
  for (let a = 0; a < 3; a++) {
    const A = 1 << a, b = (a + 1) % 3, e = (a + 2) % 3, B = 1 << b, E = 1 << e;
    for (const c of [0, A]) quad(c * 3 + a, (c | B) * 3 + a, (c | B | E) * 3 + a, (c | E) * 3 + a);
    if (r > 0) for (const c of [0, B, E, B | E]) quad(c * 3 + b, (c | A) * 3 + b, (c | A) * 3 + e, c * 3 + e);
  }
  if (r > 0) for (let c = 0; c < 8; c++) tri(c * 3, c * 3 + 1, c * 3 + 2);
  return shell(pos, uv, ix, nor);
}

class Kit {
  readonly low: boolean;
  private light: Light;
  private base = new THREE.Matrix4();
  private banks = new Map<Slot, Bank>();
  private small = false;
  private count = 0;
  constructor(low: boolean, light: Light) { this.low = low; this.light = light; }

  private bank(slot: Slot): Bank {
    const held = this.banks.get(slot);
    if (held) return held;
    const made: Bank = { p: [], n: [], u: [], c: [], ix: [], shown: [] };
    this.banks.set(slot, made);
    return made;
  }
  /** Small things the polished floor does not need to repeat. */
  detail(build: () => void) {
    const held = this.small;
    this.small = true;
    build();
    this.small = held;
  }
  within(m: THREE.Matrix4, build: () => void) {
    const held = this.base;
    this.base = held.clone().multiply(m);
    build();
    this.base = held;
  }

  add(slot: Slot, geo: THREE.BufferGeometry, colour: number, m: THREE.Matrix4, o: Opt = {}) {
    const bank = this.bank(slot), start = bank.ix.length;
    const pos = geo.getAttribute("position"), nor = geo.getAttribute("normal"), uv = geo.getAttribute("uv");
    const world = this.base.clone().multiply(m), turn = new THREE.Matrix3().getNormalMatrix(world);
    const p = new THREE.Vector3(), n = new THREE.Vector3(), first = bank.p.length / 3;
    const one = new THREE.Color(colour), two = new THREE.Color(o.mix ? o.mix[0] : colour), c = new THREE.Color();
    const [su, sv]: [number, number] = o.uv ?? [1, 1], alpha = o.alpha ?? 1, lit = LIT.has(slot);
    for (let i = 0; i < pos.count; i++) {
      p.fromBufferAttribute(pos, i);
      c.copy(one);
      if (o.mix) c.lerp(two, clamp(o.mix[1](p.x, p.y, p.z)));
      p.applyMatrix4(world);
      n.fromBufferAttribute(nor, i).applyMatrix3(turn).normalize();
      let k = typeof o.gain === "function" ? o.gain(p.x, p.y, p.z) : o.gain ?? 1;
      if (lit) k *= this.light(p.x, p.y, p.z, n.x, n.y, n.z);
      bank.p.push(p.x, p.y, p.z);
      bank.n.push(n.x, n.y, n.z);
      bank.u.push(uv.getX(i) * su, uv.getY(i) * sv);
      bank.c.push(c.r * k, c.g * k, c.b * k, alpha);
    }
    if (geo.index) for (let i = 0; i < geo.index.count; i++) bank.ix.push(first + geo.index.getX(i));
    else for (let i = 0; i < pos.count; i++) bank.ix.push(first + i);
    if (!this.small) for (let i = start; i < bank.ix.length; i++) bank.shown.push(bank.ix[i]!);
  }

  box(slot: Slot, x: number, y: number, z: number, w: number, h: number, d: number, colour: number, o: Opt & { r?: number; ry?: number; rx?: number; rz?: number } = {}) {
    const r = this.low ? 0 : o.r ?? Math.min(.006, Math.min(w, h, d) * .22);
    this.add(slot, easedBox(w, h, d, r, this.count++), colour, pose(x, y, z, o.rx, o.ry, o.rz), o);
  }
  /** Subdivided plane, facing +Z before m. UVs in metres. */
  sheet(slot: Slot, w: number, h: number, nx: number, ny: number, colour: number, m: THREE.Matrix4, o: Opt = {}) {
    this.add(slot, new THREE.PlaneGeometry(w, h, nx, ny), colour, m, { ...o, uv: o.uv ?? [w, h] });
  }
  ground(slot: Slot, x: number, z: number, w: number, d: number, y: number, colour: number, step = 0, o: Opt = {}) {
    const cut = (l: number) => step ? Math.ceil(l / step) : 1;
    this.sheet(slot, w, d, cut(w), cut(d), colour, pose(x, y, z, -PI / 2), o);
  }
  rod(slot: Slot, a: V3, b: V3, r: number, colour: number, sides = 8, end = r, o: Opt = {}) {
    const A = new THREE.Vector3(...a), way = new THREE.Vector3(...b).sub(A), length = way.length();
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), way.clone().normalize());
    const m = new THREE.Matrix4().compose(A.addScaledVector(way, .5), q, new THREE.Vector3(1, 1, 1));
    this.add(slot, new THREE.CylinderGeometry(end, r, length, this.low ? Math.min(sides, 7) : sides, 1, sides < 5), colour, m, o);
  }
  disc(slot: Slot, x: number, y: number, z: number, r: number, h: number, colour: number, sides = 24, o: Opt = {}) {
    this.rod(slot, [x, y, z], [x, y + h, z], r, colour, sides, r, o);
  }
  ball(slot: Slot, x: number, y: number, z: number, r: number, colour: number, across = 10, o: Opt = {}) {
    const n = this.low ? 6 : across;
    this.add(slot, new THREE.SphereGeometry(r, n, Math.ceil(n * .7)), colour, pose(x, y, z), o);
  }
  /** Turned form, profile points as [radius, height] from the foot up. */
  turned(slot: Slot, profile: [number, number][], colour: number, m: THREE.Matrix4, sides = 20, o: Opt = {}) {
    this.add(slot, new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), this.low ? Math.min(10, sides) : sides), colour, m, o);
  }
  /** Soft contact shadow. */
  blot(x: number, z: number, w: number, d: number, soft: number, alpha: number, y = .004) {
    const line = (l: number) => [-l / 2 - soft, -l / 2 - soft * .45, -l / 2, 0, l / 2, l / 2 + soft * .45, l / 2 + soft];
    const weight = [0, .2, .68, 1, .68, .2, 0], xs = line(w), zs = line(d);
    const bank = this.bank("shade");
    const first = bank.p.length / 3, p = new THREE.Vector3();
    zs.forEach((dz, j) => xs.forEach((dx, i) => {
      p.set(x + dx, y, z + dz).applyMatrix4(this.base);
      bank.p.push(p.x, p.y, p.z); bank.n.push(0, 1, 0); bank.u.push(0, 0);
      bank.c.push(.022, .016, .012, alpha * weight[i]! * weight[j]!);
      if (i < 6 && j < 6) { const a = first + j * 7 + i; bank.ix.push(a, a + 7, a + 1, a + 1, a + 7, a + 8); }
    }));
  }

  finish(group: THREE.Group, mats: Record<Slot, THREE.Material>, mirror: boolean) {
    const order: Partial<Record<Slot, number>> = { floor: 1, shade: 2, mesh: 3, glass: 4 };
    for (const [slot, b] of this.banks) {
      const g = shell(b.p, b.u, b.ix, b.n);
      g.setAttribute("color", new THREE.Float32BufferAttribute(b.c, 4));
      const mesh = new THREE.Mesh(g, mats[slot]);
      mesh.name = `college-${slot}`;
      mesh.renderOrder = order[slot] ?? 0;
      group.add(mesh);
      if (!mirror || !MIRRORED.has(slot)) continue;
      // The polished floor is slightly clear, and this is the room it shows.
      const seen = new THREE.BufferGeometry();
      for (const [key, a] of Object.entries(g.attributes)) seen.setAttribute(key, a);
      seen.setIndex(b.shown);
      const under = new THREE.Mesh(seen, mats[slot]);
      under.name = `college-${slot}-reflection`;
      under.scale.y = -1;
      under.position.y = -.004;
      group.add(under);
    }
    for (const [slot, m] of Object.entries(mats)) if (!this.banks.has(slot as Slot)) m.dispose();
  }
}

function materials(low: boolean, ground: (u: number, v: number) => Pixel, groundSize: number, groundRough: number, env: THREE.Texture, envPower: number, mirror: boolean): Record<Slot, THREE.Material> {
  const size = low ? 256 : 512;
  const wall = tile(low ? 128 : 256, [1.3, 1.3], plaster), grain = tile(size, [1.5, .36], timber);
  const base = { vertexColors: true, envMap: env, envMapIntensity: envPower };
  const floor = new THREE.MeshStandardMaterial({ ...base, map: tile(size, [groundSize, groundSize], ground), roughness: groundRough, transparent: mirror });
  if (mirror) floor.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace("#include <opaque_fragment>",
      "diffuseColor.a = mix(.93, .56, pow(1. - abs(dot(normalize(vViewPosition), normal)), 3.));\n#include <opaque_fragment>");
  };
  const clear = { vertexColors: true, transparent: true, depthWrite: false };
  const net = tile(256, [4, 4], lattice);
  return {
    floor,
    matte: new THREE.MeshStandardMaterial({ ...base, map: wall, roughness: .88, ...(low ? {} : { bumpMap: wall, bumpScale: .35 }) }),
    wood: new THREE.MeshStandardMaterial({ ...base, map: grain, roughness: .5, ...(low ? {} : { bumpMap: grain, bumpScale: .25 }) }),
    gloss: new THREE.MeshStandardMaterial({ ...base, roughness: .24 }),
    metal: new THREE.MeshStandardMaterial({ ...base, roughness: .32, metalness: .85, envMapIntensity: envPower * 1.8 }),
    glow: new THREE.MeshBasicMaterial({ vertexColors: true }),
    leaf: new THREE.MeshStandardMaterial({ ...base, roughness: .7, side: THREE.DoubleSide }),
    shade: new THREE.MeshBasicMaterial({ ...clear, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }),
    mesh: new THREE.MeshLambertMaterial({ ...clear, map: net, side: THREE.DoubleSide }),
    glass: new THREE.MeshStandardMaterial({ ...base, ...clear, roughness: .08, envMapIntensity: envPower * 1.6 }),
  };
}

/** Creases, skirting and cornice of a closed room. */
const roomLight = (half: number, back: number, front: number, top: number): Light => (x, y, z, nx, ny, nz) => {
  const side = near(half - Math.abs(x), .34), end = near(Math.min(z - back, front - z), .34);
  let k = 1;
  if (Math.abs(ny) < .5) k *= (1 - .26 * near(y, .2)) * (1 - .15 * near(top - y, .3));
  if (Math.abs(nx) < .5) k *= 1 - .24 * side;
  if (Math.abs(nz) < .5) k *= 1 - .24 * end;
  return k;
};

function roomShell(k: Kit, half: number, back: number, front: number, top: number, wall: number, ceiling: number, wash: Field) {
  const depth = front - back, mid = (front + back) / 2, s = k.low ? .7 : .3;
  const cut = (l: number) => Math.ceil(l / s);
  k.sheet("matte", depth, top, cut(depth), cut(top), wall, pose(-half, top / 2, mid, 0, PI / 2), { gain: wash });
  k.sheet("matte", depth, top, cut(depth), cut(top), wall, pose(half, top / 2, mid, 0, -PI / 2), { gain: wash });
  k.sheet("matte", half * 2, top, cut(half * 2), cut(top), wall, pose(0, top / 2, back), { gain: wash });
  k.sheet("matte", half * 2, top, cut(half * 2), cut(top), wall, pose(0, top / 2, front, 0, PI), { gain: wash });
  k.sheet("matte", half * 2, depth, cut(half * 2), cut(depth), ceiling, pose(0, top, mid, PI / 2), { gain: 1.75 });
}

/** Leaves fold along the midrib and droop at the tip. */
function leafShape(length: number, width: number) {
  return shell([0, 0, 0, -width / 2, length * .48, .03, 0, length * .5, 0, width / 2, length * .48, .03, 0, length, -length * .16],
    [0, 0, 0, .5, .5, .5, 1, .5, .5, 1], [0, 2, 1, 0, 3, 2, 1, 2, 4, 2, 3, 4]);
}
function plant(k: Kit, x: number, z: number, height: number, pot: number, seed: number) {
  const r = sequence(seed), leaves = k.low ? 26 : 74;
  k.blot(x, z, .42, .42, .2, .6);
  k.turned("gloss", [[0, 0], [.16, 0], [.21, .06], [.235, .3], [.225, .42], [.205, .42], [.2, .37], [0, .37]], pot, pose(x, 0, z), 26);
  for (let i = 0; i < leaves; i++) {
    const t = i / leaves, turn = i * 2.4, reach = .1 + .26 * Math.sin(PI * (.2 + .75 * t)) * (.6 + .5 * r()), y = .5 + (height - .72) * t + .08 * r();
    if (i % 6 === 0) k.rod("wood", [x, .36, z], [x + Math.sin(turn) * reach * .7, y + .1, z + Math.cos(turn) * reach * .7], .008, 0x6b5a3d, 4, .004);
    k.add("leaf", leafShape(.3 + .14 * r(), .1 + .04 * r()), [0x47694a, 0x587a50, 0x36583f][i % 3]!,
      pose(x + Math.sin(turn) * reach * .55, y, z + Math.cos(turn) * reach * .55, .5 + .7 * r(), turn, 0));
  }
}

const FORMS: [number, number][][] = [
  [[.22, 0], [.42, .18], [.52, .5], [.42, .82], [.22, 1]],
  [[.2, 0], [.33, .2], [.3, .45], [.12, .7], [.09, .88], [.14, 1]],
  [[.34, 0], [.52, .14], [.68, .55], [.73, 1]],
  [[.24, 0], [.28, .12], [.27, .78], [.24, .9], [.29, 1]],
  [[.24, 0], [.37, .3], [.5, .66], [.35, .9], [.24, .95], [.28, 1]],
];
const RISE = [.27, .34, .13, .28, .27];
const GLAZE = [0x9fb8a2, 0x27435f, 0x4a2c1d, 0xe4d6c0, 0xa8552f, 0xb7ad92, 0xece7db, 0x5d7f86];
function pot(k: Kit, form: number, height: number, glaze: number, clay: number, x: number, y: number, z: number, wobble = 0) {
  const curve = new THREE.SplineCurve(FORMS[form]!.map(([r, h]) => new THREE.Vector2(r * height, h * height)));
  const outer = curve.getPoints(k.low ? 7 : 10), wall = .006 + height * .012;
  const inner = outer.filter(p => p.y > height * .45).reverse().filter((_, i) => i % 2 === 0).map(p => new THREE.Vector2(Math.max(.002, p.x - wall), p.y - .002));
  k.turned("gloss", [[0, 0], ...[...outer, ...inner].map((p): [number, number] => [p.x, p.y])], glaze, pose(x, y, z, 0, wobble * 7), 15, {
    mix: [clay, (px, py, pz) => smooth(.05, -.05, py / height - .2 - .05 * Math.sin(Math.atan2(px, pz) * 3 + wobble))],
  });
}

/** Open shelving against the back wall. fill receives the centre of each bay. */
function shelving(k: Kit, x0: number, x1: number, y0: number, y1: number, cols: number, rows: number, wall: number, deep: number, slot: Slot, colour: number, back: [number, number], fill: (x: number, y: number, z: number, i: number, j: number, w: number) => void) {
  const w = (x1 - x0) / cols, h = (y1 - y0) / rows, mid = (x0 + x1) / 2;
  k.sheet("glow", x1 - x0, y1 - y0, cols * 4, rows * 4, back[0], pose(mid, (y0 + y1) / 2, wall + .02), {
    mix: [back[1], (_, y) => { const t = ((y + (y1 - y0) / 2) / h) % 1; return .15 + .85 * (1 - t); }],
  });
  for (let i = 0; i <= cols; i++) k.box(slot, x0 + i * w, (y0 + y1) / 2, wall + deep / 2, .032, y1 - y0 + .03, deep, colour);
  for (let j = 0; j <= rows; j++) {
    k.box(slot, mid, y0 + j * h, wall + deep / 2 + .004, x1 - x0 + .05, .03, deep, colour);
    if (j) k.box("glow", mid, y0 + j * h - .02, wall + deep - .035, x1 - x0 - .04, .008, .014, 0xfff3da);
  }
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) fill(x0 + (i + .5) * w, y0 + j * h + .016, wall + deep / 2, i, j, w);
}

const capsule = (length: number, depth: number) => {
  const a = (length - depth) / 2, r = depth / 2, s = new THREE.Shape();
  s.moveTo(-a, -r); s.lineTo(a, -r); s.absarc(a, 0, r, -PI / 2, PI / 2, false);
  s.lineTo(-a, r); s.absarc(-a, 0, r, PI / 2, PI * 1.5, false);
  return s;
};

// ---------------------------------------------------------------- 8F

function culture(low: boolean): Scene {
  const half = 5.2, back = -9, front = 4.4, top = 3.25, art = [-3.7, -1.9, -.1];
  const k = new Kit(low, roomLight(half, back, front, top));
  const walnut = 0x7d5739, oak = 0xc79b68, clay = 0xa98460, bronze = 0x4a4038;
  roomShell(k, half, back, front, top, 0xdccdb5, 0xf2eadc, (x, y, z) => {
    if (x > -half + .1) return 1.04;
    return 1 + .42 * art.reduce((s, a) => s + bell(z - a, .55), 0) * bell(y - 2.15, .75);
  });
  k.ground("floor", 0, (front + back) / 2, half * 2, front - back, 0, 0xddd3c2, low ? .9 : .4, {
    gain: (x, _, z) => .96 + .16 * Math.exp(-((x - 2.15) ** 2 + (z + 2.6) ** 2) / 3) + .14 * smooth(3, 5, x),
  });
  for (const s of [-1, 1]) k.box("wood", s * (half - .012), .05, -2.3, .024, .1, front - back, walnut);

  // Timber baffles hang under the plaster, with light held in the slots at each side.
  for (let z = back + .5, step = low ? .48 : .24; z < front - .3; z += step) k.box("wood", 0, 2.86, z, 7.1, .17, .034, oak, { gain: 1.25 });
  for (const s of [-1, 1]) {
    k.box("glow", s * 3.78, 3.19, -2.3, .07, .03, 12.4, 0xfff0d2);
    k.box("wood", s * 3.6, 2.9, -2.3, .05, .27, 12.7, walnut, { gain: 1.2 });
    k.box("glow", s * (half - .06), 3.2, -2.3, .03, .03, 12.8, 0xffe9c2);
  }

  // Far wall: a lit cabinet of studio pots.
  shelving(k, -3.75, 3.75, .66, 2.54, 5, 4, back, .36, "wood", walnut, [0xf6dfb4, 0xcda872], (x, y, z, i, j) => {
    const n = i * 7 + j * 3, pair = low ? [0] : [-1, 1];
    for (const s of pair) {
      const pick = Math.floor(hash(n, s + 4) * 5), size = RISE[pick]! * (.86 + .24 * hash(n + 9, s + 2));
      pot(k, pick, size, GLAZE[Math.floor(hash(n + 2, s + 11) * GLAZE.length)]!, clay, x + s * (.3 + .05 * hash(n, 40)), y, z + .02, n + s);
      k.blot(x + s * .32, z + .02, size * .5, size * .5, .05, .5, y + .002);
    }
  });
  for (let i = 0; i < 10; i++) k.box("wood", -3.375 + i * .75, .36, back + .19, .738, .5, .34, walnut, { r: .004 });
  k.box("metal", 0, .055, back + .17, 7.5, .09, .28, bronze);
  k.box("wood", 0, 2.74, back + .19, 7.6, .34, .38, walnut);
  k.blot(0, back + .2, 7.5, .3, .35, .6);
  for (const s of [-1, 1]) for (let i = 0; i < 9; i++) k.box("wood", s * (3.98 + i * .14), 1.42, back + .04, .055, 2.84, .06, oak);

  // Reception: a capsule of oak staves under a stone top.
  k.within(pose(-2.25, 0, -5.7), () => {
    const L = 3.5, D = .92, a = L - D, r = D / 2, arc = PI * r, ring = 2 * (a + arc), n = low ? 58 : 126;
    const extrude = (grow: number, h: number, bevel = 0) => new THREE.ExtrudeGeometry(capsule(L + grow, D + grow), {
      depth: h, curveSegments: low ? 7 : 16, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2, steps: 1,
    });
    const up = (y: number) => pose(0, y, 0, -PI / 2);
    k.blot(0, 0, L - .1, D - .1, .38, .72);
    k.add("metal", extrude(-.2, .09), bronze, up(0));
    k.add("wood", extrude(-.05, .85), 0x5a3d28, up(.09));
    k.add("glow", extrude(-.035, .022), 0xffe3b0, up(.94));
    k.add("gloss", extrude(.05, .035, .008), 0xe5dccd, up(.972));
    for (let i = 0; i < n; i++) {
      let s = (i / n) * ring, x: number, z: number, t: number;
      if (s < a) { x = -a / 2 + s; z = r; t = 0; }
      else if ((s -= a) < arc) { t = s / r; x = a / 2 + r * Math.sin(t); z = r * Math.cos(t); }
      else if ((s -= arc) < a) { x = a / 2 - s; z = -r; t = PI; }
      else { t = PI + (s - a) / r; x = -a / 2 + r * Math.sin(t); z = r * Math.cos(t); }
      k.box("wood", x, .515, z, .042, .83, .035, i % 5 ? oak : 0xba8b59, { ry: t, r: .009 });
    }
    // Counter top: branch arrangement, plain paper, pen tray and a small lamp.
    const y = 1.016;
    k.blot(-1.05, 0, .3, .3, .09, .5, y + .001);
    k.turned("gloss", [[0, 0], [.09, 0], [.17, .03], [.2, .075], [.192, .078], [.16, .04], [0, .03]], 0x2d4148, pose(-1.05, y, 0), 28);
    branches(k, -1.05, y + .03, 0, .5, 11);
    for (const [x, tint] of [[.1, 0xd9c7a6], [.36, 0x9cab98], [.62, 0xc18467]] as const) {
      k.blot(x, .12, .2, .14, .03, .4, y + .001);
      k.box("matte", x, y + .014, .12, .21, .026, .148, 0xefe9dd, { ry: .04, r: .001 });
      k.box("matte", x, y + .0285, .12, .21, .002, .148, tint, { ry: .07, r: .0005 });
    }
    k.box("wood", -.38, y + .01, .14, .3, .018, .1, walnut);
    for (let i = 0; i < 3; i++) k.rod("gloss", [-.49, y + .025, .11 + i * .026], [-.29, y + .025, .115 + i * .026], .005, [0x26303a, 0x8c3b2d, 0x26303a][i]!);
    k.disc("metal", 1.2, y, -.05, .075, .012, bronze);
    k.rod("metal", [1.2, y, -.05], [1.2, y + .24, -.05], .007, bronze);
    k.turned("glow", [[.13, 0], [.128, .02], [.105, .075], [.06, .11], [0, .122]], 0xffe9c0, pose(1.2, y + .2, -.05), 26, { mix: [0xf2c583, (_, h) => h * 8] });
  });

  // One large jar alone, before the cabinet.
  k.blot(2.55, -6.6, .62, .62, .3, .65);
  k.box("matte", 2.55, .31, -6.6, .62, .62, .62, 0xe6dccb, { r: .01 });
  k.blot(2.55, -6.6, .24, .24, .12, .6, .622);
  pot(k, 0, .6, 0xe9e2d3, 0xcdb897, 2.55, .62, -6.6, 2);
  branches(k, 2.55, 1.18, -6.6, .82, 29);

  k.detail(() => workshopTop(k));
  workshop(k);

  // Paper screens: branch shadows sit very faintly in the light.
  for (let p = 0; p < 5; p++) {
    const z = -6.7 + p * 1.86, x = half - .07;
    k.sheet("glow", 1.8, 2.2, low ? 6 : 14, low ? 8 : 18, 0xfff6e2, pose(half - .035, 1.47, z, 0, -PI / 2), {
      mix: [0xd9c6a0, (u, v) => .34 * Math.abs(v) / 1.1 + .2 * Math.abs(u) + .5 * smooth(.62, .8, noise(u * 3 + v * 1.6 + p * 5 + 40, v * 5 - u * 2 + 40, 97, 97))],
    });
    for (const s of [-.9, .9]) k.box("wood", x - .02, 1.47, z + s, .06, 2.28, .05, oak);
    for (const y of [.36, 2.58]) k.box("wood", x - .02, y, z, .06, .06, 1.86, oak);
    for (let i = 1; i < 4; i++) k.box("wood", x, 1.47, z - .9 + i * .45, .022, 2.2, .013, oak);
    for (let i = 1; i < 7; i++) k.box("wood", x, .37 + i * .315, z, .02, .011, 1.8, oak);
  }
  k.box("wood", half - .16, .3, -2.98, .32, .045, 9.3, oak, { r: .01 });
  [-6.2, -4.9, .2, 1].forEach((z, i) => pot(k, [1, 3, 4, 2][i]!, [.3, .24, .28, .14][i]!, GLAZE[(i * 3 + 1) % 8]!, clay, half - .17, .324, z, i));

  // Framed colour studies, bench below.
  art.forEach((z, i) => k.within(pose(-half + .015, 1.62, z, 0, PI / 2), () => k.detail(() => picture(k, i))));
  k.within(pose(-half + .34, 0, -1.9), () => {
    k.blot(0, 0, .4, 3.3, .2, .5);
    k.box("wood", 0, .4, 0, .46, .055, 3.5, oak, { r: .012 });
    for (const z of [-1.45, 0, 1.45]) k.box("wood", 0, .187, z, .38, .37, .05, oak);
    for (const [z, c] of [[-1.2, 0x3c5268], [-.6, 0xd8c7a8], [1.15, 0xa65f42]] as const) k.box("matte", 0, .462, z, .42, .07, .52, c, { r: .028 });
  });
  plant(k, -4.6, .75, 1.75, 0x5b6a63, 77);

  // Behind the visitor: stave wall, workshop aprons and clay on a shelf.
  for (let i = 0, n = low ? 26 : 52; i < n; i++) k.box("wood", -half + .1 + (i + .5) * (10.2 / n), 1.4, front - .03, .075, 2.8, .05, i % 7 ? oak : 0xb98a5a);
  k.box("wood", 1.4, 1.78, front - .08, 3.6, .09, .035, walnut);
  [0x344d66, 0xddd0b6, 0xa65a3d, 0x5d6d60].forEach((c, i) => {
    const x = .2 + i * .8, cloth = new THREE.PlaneGeometry(.56, .92, low ? 6 : 18, 6), q = cloth.getAttribute("position");
    for (let j = 0; j < q.count; j++) {
      const u = q.getX(j), v = q.getY(j) / .92 + .5;
      q.setXYZ(j, u * (1 - .5 * smooth(.62, 1, v)), q.getY(j), .02 * Math.sin(u * 34 + i) * (1.2 - v));
    }
    cloth.computeVertexNormals();
    k.rod("metal", [x, 1.77, front - .09], [x, 1.8, front - .17], .009, bronze);
    k.add("leaf", cloth, c, pose(x, 1.32, front - .15, 0, PI));
  });
  k.box("wood", -2.9, .72, front - .24, 2.9, .05, .4, oak);
  for (const x of [-4.2, -1.6]) k.box("wood", x, .35, front - .24, .05, .7, .36, oak);
  for (let i = 0; i < 6; i++) pot(k, [4, 0, 3, 1, 2, 0][i]!, [.3, .26, .27, .36, .13, .22][i]!, GLAZE[(i * 5 + 2) % 8]!, clay, -4 + i * .44, .745, front - .25, i);

  return build(k, terrazzo, .9, .34, (a, up) => up > .55 && Math.abs(Math.sin(a * 3)) > .8 ? [7, 5.8, 4.1] : up > 0 && Math.abs(a - PI) < .9 && up < .5 ? [1.9, 1.7, 1.35] : up > .3 ? [.42, .35, .26] : up > -.2 ? [.27, .22, .16] : [.2, .17, .13], .5, true,
    { eye: [.15, 1.56, 3.35], target: [-.05, 1.3, -6] }, { eye: [.4, 1.58, -.75], target: [2.75, .92, -3.7] });
}

function branches(k: Kit, x: number, y: number, z: number, reach: number, seed: number) {
  const r = sequence(seed);
  const grow = (from: THREE.Vector3, way: THREE.Vector3, length: number, depth: number) => {
    const to = from.clone().addScaledVector(way, length), thick = .0032 * (depth + .5) * (reach + .5);
    k.rod("wood", from.toArray(), to.toArray(), thick, 0x4b382b, depth > 1 ? 6 : 4, thick * .65);
    for (let i = 0; i < (k.low ? 1 : 2); i++) {
      const p = from.clone().lerp(to, .3 + .7 * r());
      k.ball("matte", p.x + (r() - .5) * .02, p.y + (r() - .5) * .02, p.z + (r() - .5) * .02, .009 + .007 * r(), r() > .35 ? 0xf3dcd6 : 0xcf8d8a, 6);
    }
    if (!depth) return;
    for (let i = 0; i < 2; i++) grow(to, way.clone().add(new THREE.Vector3((r() - .5) * 1.5, r() * .5 - .1, (r() - .5) * 1.1)).normalize(), length * (.62 + .22 * r()), depth - 1);
  };
  for (const s of [-1, 1]) grow(new THREE.Vector3(x, y, z), new THREE.Vector3(s * .42 + .15, 1, .1 * s).normalize(), reach * .42, k.low ? 2 : 3);
}

/** Layered paper landscapes, drawn as real cut shapes. */
function picture(k: Kit, which: number) {
  const w = .98, h = 1.24, seg = k.low ? 10 : 34;
  const palettes = [[0xe9dcc3, 0xc8cdbf, 0x8ea6a4, 0x4e7180, 0x233f55], [0xf0d9b8, 0xe1a878, 0xbd6a48, 0x7c4238, 0x352f38], [0xe8e3d4, 0xc3c9ae, 0x8b9d75, 0x54705c, 0x2c4640]];
  const tones = palettes[which]!;
  for (const s of [-1, 1]) {
    k.box("wood", s * w / 2, 0, .02, .032, h + .032, .045, 0x4d3a2b);
    k.box("wood", 0, s * h / 2, .02, w + .032, .032, .045, 0x4d3a2b);
  }
  k.sheet("matte", w, h, 1, 1, 0xf1ebde, pose(0, 0, .006));
  const iw = w - .24, ih = h - .26;
  k.sheet("matte", iw, ih, 1, 6, tones[0]!, pose(0, 0, .009), { mix: [tones[1]!, (_, y) => .35 - y * .7] });
  k.add("matte", new THREE.CircleGeometry(.1 + which * .025, k.low ? 16 : 40), [0xfaf4e4, 0xb8452f, 0xe0b45c][which]!, pose([.16, -.12, .1][which], [.27, .2, .3][which], .012), { uv: [.2, .2] });
  for (let i = 1; i < 5; i++) {
    const s = new THREE.Shape(), level = .22 - i * .135;
    s.moveTo(-iw / 2, -ih / 2);
    for (let j = 0; j <= seg; j++) {
      const x = (j / seg - .5) * iw;
      s.lineTo(x, level + (.075 - .008 * i) * Math.sin(x * (5 + i * 1.7) + i * 2.1 + which * 1.7) + .022 * Math.sin(x * 21 + i * 4 + which));
    }
    s.lineTo(iw / 2, -ih / 2);
    k.add("matte", new THREE.ShapeGeometry(s), tones[i]!, pose(0, 0, .012 + i * .003));
  }
}

function workshop(k: Kit) {
  const cx = 2.15, cz = -2.6, y = .765, oak = 0xcda371;
  k.blot(cx, cz, .9, 2.5, .4, .55);
  k.box("wood", cx, y - .0275, cz, 1.06, .055, 2.75, oak, { r: .012 });
  k.box("wood", cx, y - .11, cz, .8, .09, 2.35, 0xb78a59);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.rod("wood", [cx + sx * .43, 0, cz + sz * 1.22], [cx + sx * .36, y - .06, cz + sz * 1.1], .026, oak, 12, .036);
  for (const sz of [-1, 1]) k.box("wood", cx, .2, cz + sz * 1.17, .76, .045, .035, oak);

  for (const [x, z] of [[1.33, -3.35], [1.36, -2.15], [2.98, -3.5], [2.96, -2.6], [2.98, -1.7]] as const) {
    k.blot(x, z, .3, .3, .16, .5);
    k.turned("wood", [[0, .425], [.15, .425], [.172, .437], [.174, .452], [.16, .464], [0, .458]], 0x9a6d45, pose(x, 0, z), 28);
    for (let i = 0; i < 4; i++) {
      const c = Math.cos(i * PI / 2 + .78), s = Math.sin(i * PI / 2 + .78), d = Math.cos((i + 1) * PI / 2 + .78), e = Math.sin((i + 1) * PI / 2 + .78);
      k.rod("wood", [x + c * .175, 0, z + s * .175], [x + c * .11, .43, z + s * .11], .012, 0x9a6d45, 8, .015);
      k.rod("wood", [x + c * .152, .15, z + s * .152], [x + d * .152, .15, z + e * .152], .007, 0x9a6d45, 6);
    }
  }

  // Washi lanterns.
  [[-3.55, .23, 1.98], [-2.62, .31, 2.08], [-1.72, .21, 1.94]].forEach(([z, r, h]) => {
    const n = k.low ? 12 : 26, ribs: [number, number][] = [];
    for (let i = 0; i <= n; i++) { const t = -PI / 2 + PI * (.06 + .88 * i / n); ribs.push([r! * Math.cos(t) * (i % 2 ? 1 : .982), r! * .78 * Math.sin(t)]); }
    k.turned("glow", ribs, 0xfff2d6, pose(cx, h!, z!), 24, { mix: [0xe5b878, (_, py) => .12 + .75 * Math.abs(py / r! + .12) + .1 * Math.sin(py * 210)] });
    for (const s of [-1, 1]) k.disc("metal", cx, h! + s * r! * .77 - .006, z!, r! * .2, .012, 0x3b332c, 18);
    k.rod("metal", [cx, h! + r! * .77, z!], [cx, 3.24, z!], .004, 0x3b332c, 5);
  });

}

function workshopTop(k: Kit) {
  const y = .765, steel = 0xb9b6ae, clay = 0xa77a5a;
  // Banding wheel with a freshly thrown bowl, finger rings still in the wall.
  const wx = 2.02, wz = -1.83, rings: [number, number][] = [[0, 0], [.045, 0]];
  k.blot(wx, wz, .2, .2, .07, .6, y + .002);
  k.turned("metal", [[0, 0], [.085, 0], [.085, .014], [.03, .03], [.026, .075], [.13, .08], [.133, .09], [.128, .094], [0, .094]], steel, pose(wx, y, wz), 34);
  const turns = k.low ? 8 : 26;
  for (let i = 1; i <= turns; i++) { const t = i / turns; rings.push([.045 + .068 * Math.pow(t, .62) + .0016 * Math.sin(i * 1.9), .118 * t]); }
  for (let i = turns; i > 1; i -= 2) { const t = i / turns; rings.push([.036 + .068 * Math.pow(t, .62) + .0016 * Math.sin(i * 1.9), .118 * t]); }
  k.turned("gloss", [...rings, [0, .012]], 0xa2765a, pose(wx, y + .094, wz), 34);

  // Glaze test tiles on a board.
  k.blot(2.36, -2.62, .32, .46, .04, .5, y + .002);
  k.box("wood", 2.36, y + .009, -2.62, .36, .018, .5, 0x8b603d);
  for (let i = 0; i < 5; i++) for (let j = 0; j < 7; j++) {
    const base = GLAZE[(i * 3 + j) % 8]!;
    k.box("gloss", 2.232 + i * .064, y + .024, -2.818 + j * .066, .054, .012, .056, base, { r: .003, mix: [clay, (_, __, z) => smooth(.012, .026, z)] });
  }

  // Tool roll: turned handles, wire loops and wooden ribs.
  k.blot(1.86, -2.55, .24, .46, .03, .4, y + .002);
  k.box("matte", 1.86, y + .005, -2.55, .28, .009, .5, 0xd9ccb2, { r: .003 });
  k.rod("matte", [1.73, y + .024, -2.8], [1.99, y + .024, -2.8], .023, 0xcdbfa3, 14);
  for (let i = 0; i < 6; i++) {
    const z = -2.72 + i * .072;
    k.rod("wood", [1.77, y + .018, z], [1.89, y + .018, z], .0075, [0x9a5f38, 0xc49a62][i % 2]!, 8, .006);
    k.rod("metal", [1.89, y + .018, z], [1.925, y + .018, z], .0035, steel, 6);
    if (i % 2) k.box("metal", 1.945, y + .018, z, .045, .003, .018, steel);
    else k.add("metal", new THREE.TorusGeometry(.0145, .0016, 5, k.low ? 10 : 18), steel, pose(1.938, y + .018, z, PI / 2));
  }

  // Brush jar, water, sponge, clay, rolling pin and sheet, finished bowls.
  k.blot(2.46, -1.72, .1, .1, .05, .55, y + .002);
  k.turned("gloss", [[0, 0], [.05, 0], [.056, .02], [.053, .12], [.057, .135], [.05, .135], [.046, .03], [0, .02]], 0x54727a, pose(2.46, y, -1.72), 24);
  for (let i = 0; i < 7; i++) {
    const a = i * 2.4, s = Math.sin(a), c = Math.cos(a), l = .25 + .05 * (i % 3), px = (h: number) => 2.46 + s * (.012 + h * .19), pz = (h: number) => -1.72 + c * (.012 + h * .19);
    k.rod("wood", [px(.02), y + .03, pz(.02)], [px(l - .04), y + l - .01, pz(l - .04)], .0045, [0xb98b55, 0x3a2a22, 0x8d3f2c][i % 3]!, 6);
    k.rod("matte", [px(l - .04), y + l - .01, pz(l - .04)], [px(l), y + l + .035, pz(l)], .0075, 0xe7dcc7, 8, .0015);
  }
  k.blot(2.46, -1.45, .16, .16, .06, .5, y + .002);
  k.turned("gloss", [[0, 0], [.06, 0], [.098, .035], [.108, .07], [.102, .07], [.092, .05], [0, .049]], 0xdfe2d8, pose(2.46, y, -1.45), 28);
  k.box("matte", 2.26, y + .02, -1.4, .1, .038, .07, 0xd8ac55, { r: .014, ry: .4 });
  k.blot(1.88, -3.72, .2, .16, .06, .55, y + .002);
  k.box("matte", 1.88, y + .062, -3.72, .21, .122, .15, clay, { r: .012, ry: .18 });
  k.box("matte", 1.94, y + .006, -3.24, .3, .01, .34, 0xb3886a, { r: .004, ry: -.06 });
  k.rod("wood", [1.76, y + .036, -3.2], [2.12, y + .036, -3.27], .025, 0xd9b27c, 18);
  for (let i = 0; i < 3; i++) pot(k, 2, .075, [0x9fb8a2, 0x9fb8a2, 0xe4d6c0][i]!, clay, 2.44, y + i * .03, -3.2, i);
  k.blot(2.44, -3.2, .1, .1, .05, .55, y + .002);
  pot(k, 1, .33, 0x27435f, clay, 2.4, y, -3.68, 5);
  k.blot(2.4, -3.68, .16, .16, .07, .55, y + .002);
}

// ---------------------------------------------------------------- 9F

const BALL = 0xd3dd45;
function racquet(k: Kit, m: THREE.Matrix4, frame: number, accent: number, grip: number, string = 0xf4f2e4) {
  const n = k.low ? 18 : 34, sides = k.low ? 4 : 6;
  const tube = (pts: V3[], r: number, colour: number, closed = false, cut = n, o: Opt = {}) =>
    k.add("gloss", new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map(p => new THREE.Vector3(...p)), closed), cut, r, sides, closed), colour, pose(0, 0, 0, 0, 0, 0, 1, 1, 1.45), o);
  k.within(m, () => {
    tube(Array.from({ length: 20 }, (_, i): V3 => [.129 * Math.sin(i / 20 * TAU), .169 * Math.cos(i / 20 * TAU), 0]), .0092, frame, true, n, {
      mix: [accent, (x, y) => smooth(.05, .058, y) * smooth(.132, .124, y) + smooth(-.128, -.136, y) * smooth(.05, .04, Math.abs(x))],
    });
    for (const s of [-1, 1]) tube([[s * .087, -.126, 0], [s * .062, -.178, 0], [s * .028, -.235, 0], [s * .012, -.29, 0]], .0098, frame, false, k.low ? 5 : 9);
    k.add("mesh", new THREE.CircleGeometry(1, k.low ? 20 : 36), string, pose(0, 0, 0, 0, 0, 0, .123, .163, 1), { uv: [21, 28] });
    k.rod("gloss", [0, -.262, 0], [0, -.33, 0], .0185, accent, 8, .0175);
    k.rod("matte", [0, -.33, 0], [0, -.505, 0], .0172, grip, 8, .0168);
    if (!k.low) k.detail(() => { for (let i = 0; i < 8; i++) k.rod("matte", [0, -.341 - i * .021, 0], [0, -.344 - i * .021, 0], .0181, grip, 8, .0181, { gain: .72 }); });
    k.rod("gloss", [0, -.503, 0], [0, -.516, 0], .021, frame, 8, .0195);
  });
}
/** Felt ball with its raised seam. */
function seamed(k: Kit, x: number, y: number, z: number, turn: number) {
  k.ball("matte", x, y, z, .0335, BALL, 12);
  if (k.low) return;
  const seam = Array.from({ length: 28 }, (_, i) => { const t = i / 28 * TAU; return new THREE.Vector3(.75 * Math.cos(t) + .25 * Math.cos(3 * t), .75 * Math.sin(t) - .25 * Math.sin(3 * t), .866 * Math.sin(2 * t)).multiplyScalar(.0336); });
  k.detail(() => k.add("matte", new THREE.TubeGeometry(new THREE.CatmullRomCurve3(seam, true), 36, .0011, 3, true), 0xf3f3e6, pose(x, y, z, turn, turn * 1.7, 0)));
}
function basket(k: Kit, x: number, z: number, turn: number) {
  const steel = 0xc6cac8, y0 = .5, y1 = .82, a = .2, b = .15;
  k.blot(x, z, .34, .28, .16, .5);
  k.within(pose(x, 0, z, 0, turn), () => {
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      k.rod("metal", [sx * a * 1.1, .03, sz * b * 1.1], [sx * a, y1, sz * b], .008, steel, 8);
      k.ball("gloss", sx * a * 1.1, .028, sz * b * 1.1, .027, 0x26302e, 10);
    }
    const wires = k.low ? 3 : 7;
    for (let i = 0; i <= wires; i++) {
      const t = i / wires * 2 - 1;
      for (const s of [-1, 1]) {
        k.rod("metal", [t * a, y0, s * b], [t * a, y1, s * b], .0028, steel, 4);
        k.rod("metal", [s * a, y0, t * b], [s * a, y1, t * b], .0028, steel, 4);
      }
      k.rod("metal", [t * a, y0, -b], [t * a, y0, b], .0028, steel, 4);
    }
    for (const h of [y0, .66, y1]) for (const s of [-1, 1]) {
      k.rod("metal", [-a, h, s * b], [a, h, s * b], .005, steel, 6);
      k.rod("metal", [s * a, h, -b], [s * a, h, b], .005, steel, 6);
    }
    for (let layer = 0; layer < 6; layer++) {
      const heap = layer > 4 ? 1 : 0;
      for (let i = heap; i < 6 - heap; i++) for (let j = heap; j < 4 - heap; j++) {
        if (!heap && layer < 4 && i > 0 && i < 5 && j > 0 && j < 3) continue;
        k.ball("matte", -.165 + i * .066 + .008 * hash(i, j + layer), .537 + layer * .058, -.1 + j * .067 + .008 * hash(j, i + layer), .0335, BALL, 8);
      }
    }
  });
}

function tennisLobby(low: boolean): Scene {
  const half = 5.8, back = -9.2, front = 4.4, top = 3.3, depth = front - back, mid = (front + back) / 2;
  const k = new Kit(low, roomLight(half, back, front, top));
  const green = 0x23614a, deep = 0x173f34, ash = 0xd8bc90, white = 0xf0f0e8, steel = 0xc3c8c6, cobalt = 0x2d5594;
  roomShell(k, half, back, front, top, 0xe9e9df, 0xeef0e9, (_, y, z) => z < back + .1 ? 1 + .22 * bell(y - 2.4, .8) : 1.02);

  // Resin floor inlaid as if a court ran through the room.
  const step = low ? 1.2 : .45;
  for (const s of [-1, 1]) k.ground("floor", s * 3.95, mid, 3.7, depth, 0, 0xcfd3c6, step);
  k.ground("floor", 0, mid, 4.2, depth, 0, 0x3c7a62, step, { gain: (x, _, z) => 1 + .16 * bell(x, 1.5) * bell(z + 3, 5) });
  for (const x of [-2.1, 2.1]) k.ground("floor", x, mid, .06, depth, .003, 0xfdfdf4);
  k.ground("floor", 0, -6.9, 4.2, .06, .003, 0xfdfdf4);
  k.ground("floor", 0, -1.6, 4.2, .06, .003, 0xfdfdf4);
  k.ground("floor", 0, -4.25, .06, 5.3, .0032, 0xfdfdf4);
  for (const s of [-1, 1]) k.box("matte", s * (half - .014), .5, mid, .028, 1, depth, green, { r: .003 });
  for (const s of [-1, 1]) k.box("wood", s * (half - .02), 1.015, mid, .045, .035, depth, ash);

  // The same court, drawn overhead in light.
  const bar = (x: number, z: number, w: number, d: number) => {
    k.box("glow", x, top - .045, z, w, .02, d, 0xfffdf0);
    k.box("metal", x, top - .018, z, w + .03, .036, d + .03, 0xe3e5df);
  };
  for (const x of [-2.6, -1.95, 1.95, 2.6]) bar(x, -2.6, .055, 11);
  for (const z of [-8.1, 2.9]) bar(0, z, 5.2, .055);
  for (const z of [-5.6, .4]) bar(0, z, 3.9, .055);
  bar(0, -2.6, .055, 6);

  // A shot crossing the ceiling: hung balls swell and fall away.
  const rows = low ? 15 : 24, cols = low ? 4 : 6;
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const t = j / (rows - 1), u = i / (cols - 1) - .5, x = -.2 + 1.9 * Math.sin(t * 2.5 - .7) + u * 1.35, z = -7.9 + t * 7.3;
    const y = 2.42 + .42 * Math.sin(t * PI * 2.2 + u * 1.2) * (.5 + .5 * t) + .1 * Math.cos(u * 6);
    k.ball("matte", x, y, z, .0335, BALL, 8);
    k.rod("metal", [x, y + .03, z], [x, top, z], .0011, 0xdfe2dc, 3);
  }

  // Racquet wall: dark green, ash rails, light grazing down.
  k.box("matte", 2.2, 1.72, back + .035, 6.1, 2.4, .07, deep);
  for (let i = 0, n = low ? 13 : 27; i < n; i++) k.box("wood", 2.2, .57 + i * (2.3 / (n - 1)), back + .08, 6.1, low ? .05 : .034, .026, i % 13 ? 0x2d6b54 : ash);
  k.box("glow", 2.2, 2.95, back + .18, 6.1, .03, .05, 0xfff6dc);
  k.box("wood", 2.2, 3, back + .15, 6.2, .06, .24, ash);
  k.box("wood", 2.2, .42, back + .2, 6.1, .07, .38, ash);
  const paints: [number, number, number][] = [[0xe9ece6, 0x2d5594, 0x24282a], [0x1d2424, 0xd3dd45, 0xeef0ea], [0x2d5594, 0xeef0ea, 0x24282a], [0xb8432f, 0xf2eee0, 0xeef0ea], [0x2f7b5c, 0xe8d9a8, 0x5b4030]];
  const across = low ? 5 : 8;
  for (let j = 0; j < 2; j++) for (let i = 0; i < across; i++) {
    const c = paints[(i * 2 + j * 3) % 5]!, x = -.45 + (i + .5) * (5.3 / across), y = 2.6 - j * 1.06;
    racquet(k, pose(x, y, back + .15, -.06, .1, j ? .05 : -.05), ...c);
    k.rod("metal", [x, y - .2, back + .08], [x, y - .2, back + .17], .007, steel);
  }
  for (let i = 0; i < 9; i++) {
    const x = -.4 + i * .62;
    if (i % 3 === 2) k.box("gloss", x, .56, back + .2, .3, .2, .2, [cobalt, 0xe8e9e2, green][(i / 3) | 0]!, { r: .035 });
    else k.detail(() => can(k, x, .456, back + .2));
  }
  k.blot(2.2, back + .2, 6, .3, .4, .55);

  // Towels, cans and shoe boxes behind reception.
  shelving(k, -5.5, -1.3, .5, 2.6, 5, 5, back, .38, "wood", ash, [0xf8f3df, 0xc9cbb8], (x, y, z, i, j) => {
    const kind = (i * 2 + j) % 4;
    if (kind === 0) for (let n = 0; n < 4; n++) k.box("matte", x, y + .033 + n * .058, z, .4, .054, .25, n === 2 ? 0x9ab6a2 : white, { r: .02 });
    if (kind === 1) k.detail(() => { for (let n = 0; n < (low ? 1 : 3); n++) can(k, x - .2 + n * .2, y, z + .05); });
    if (kind === 2) for (const n of [0, 1]) k.box("matte", x + n * .02, y + .062 + n * .124, z, .46, .118, .28, n ? cobalt : 0xe4e2d4);
    if (kind === 3) for (let n = 0; n < 5; n++) k.rod("matte", [x - .2 + (n % 3) * .16 + (n > 2 ? .08 : 0), y + .07 + (n > 2 ? .125 : 0), z - .13], [x - .2 + (n % 3) * .16 + (n > 2 ? .08 : 0), y + .07 + (n > 2 ? .125 : 0), z + .15], .072, n % 2 ? white : 0xb8cbb9, 16);
  });
  k.box("matte", -3.4, .24, back + .18, 4.25, .47, .34, green);

  // Reception: a white fold over fluted green.
  k.within(pose(-3.35, 0, -5.8), () => {
    k.blot(0, 0, 3.4, .7, .4, .7);
    k.box("gloss", 0, 1.035, 0, 3.7, .07, .92, white, { r: .018 });
    for (const s of [-1, 1]) k.box("gloss", s * 1.815, .5, 0, .07, 1.01, .92, white, { r: .018 });
    k.box("matte", 0, .53, -.05, 3.55, .92, .62, deep);
    k.box("glow", 0, .985, .285, 3.54, .018, .02, 0xfffbe6);
    k.box("glow", 0, .035, .25, 3.54, .014, .02, 0xe9f3cf);
    for (let i = 0, n = low ? 30 : 58; i < n; i++) k.rod("gloss", [-1.75 + (i + .5) * (3.5 / n), .07, .27], [-1.75 + (i + .5) * (3.5 / n), .965, .27], 1.62 / n, green, 9);
    const y = 1.07;
    k.blot(1.2, .02, .24, .24, .08, .45, y + .001);
    k.turned("glass", [[0, .004], [.09, .004], [.15, .05], [.17, .13], [.165, .13], [.142, .055], [0, .012]], 0xdfeee6, pose(1.2, y, .02), 30, { alpha: .34 });
    for (let i = 0; i < 9; i++) seamed(k, 1.2 + (i < 6 ? .078 * Math.sin(i * TAU / 6) : .035 * Math.sin(i * TAU / 3)), y + (i < 6 ? .066 : .118), .02 + (i < 6 ? .078 * Math.cos(i * TAU / 6) : .035 * Math.cos(i * TAU / 3)), i * 1.3);
    k.box("wood", -.2, y + .009, .16, .44, .018, .28, ash);
    for (const [x, c] of [[-.3, white], [-.08, 0xa9c3ae]] as const) k.box("matte", x, y + .03, .16, .15, .024, .21, c, { r: .002 });
    racquet(k, pose(-1.05, y + .02, .1, -PI / 2, 0, 1.15), 0xe9ece6, cobalt, 0x24282a);
    k.blot(-1.0, .05, .4, .22, .08, .3, y + .001);
  });

  k.detail(() => stringingTop(k));
  stringing(k);
  basket(k, 1.35, -5.15, .3);
  seamed(k, 1.02, .0345, -4.62, 1.1);
  seamed(k, 1.7, .0345, -4.5, 2.3);

  // Lockers and a long bench on the left.
  const lockers = 12;
  for (let i = 0; i < lockers; i++) for (let j = 0; j < 2; j++) {
    const z = -3.2 + i * .42, y = .6 + j * 1;
    k.box("matte", -half + .25, y, z, .46, .985, .408, [0x4d8a70, 0x3f7a63, 0xe2e6da][(i + j) % 3]!, { r: .007 });
    k.box("metal", -half + .488, y, z + .15, .014, .12, .012, steel);
    if (!low) for (let v = 0; v < 4; v++) k.box("matte", -half + .4815, y + .36 + v * .022, z, .004, .006, .18, deep, { r: 0 });
  }
  k.box("matte", -half + .24, .05, -.89, .4, .1, 5, deep);
  k.blot(-half + .26, -.89, .4, 5, .3, .6);
  k.within(pose(-half + 1.12, 0, -.9), () => {
    k.blot(0, 0, .34, 3, .2, .5);
    for (let i = 0; i < 4; i++) k.box("wood", -.15 + i * .1, .44, 0, .088, .035, 3.2, ash, { r: .008 });
    for (const z of [-1.25, 0, 1.25]) { k.box("metal", 0, .21, z, .05, .42, .05, deep); k.box("metal", 0, .012, z, .36, .022, .06, deep); }
    bag(k, 0, .457, -.85, cobalt, 0xe9ece6);
    for (let i = 0; i < 3; i++) k.rod("matte", [-.12, .51 + (i > 1 ? .09 : 0), .55 + (i % 2) * .11 + (i > 1 ? .055 : 0)], [.16, .51 + (i > 1 ? .09 : 0), .55 + (i % 2) * .11 + (i > 1 ? .055 : 0)], .052, i ? white : 0xa9c3ae, 16);
  });

  // Frosted daylight on the right.
  for (let p = 0; p < 6; p++) {
    const z = -7.4 + p * 1.8;
    k.sheet("glow", 1.8, 1.72, 6, 8, 0xf5faf6, pose(half - .03, 1.98, z, 0, -PI / 2), { mix: [0xbfd6d8, (_, y) => .5 - y * .55] });
    k.box("metal", half - .05, 1.98, z - .9, .08, 1.76, .045, 0xe5e7e1);
  }
  for (const y of [1.1, 2.86]) k.box("metal", half - .05, y, -2.9, .08, .05, 10.85, 0xe5e7e1);
  k.box("wood", half - .13, 1.06, -2.9, .26, .035, 10.85, ash);
  plant(k, 5.05, -6.2, 1.9, 0xe9ebe2, 31);

  // Behind the visitor: ash staves, a bench and three court studies in relief.
  for (let i = 0, n = low ? 28 : 56; i < n; i++) k.box("wood", -half + .1 + (i + .5) * (11.4 / n), 1.62, front - .025, .07, 3.2, .04, ash);
  k.box("matte", 0, .42, front - .36, 4.4, .12, .5, green, { r: .035 });
  k.box("wood", 0, .18, front - .36, 4.2, .34, .4, ash);
  k.blot(0, front - .4, 4.2, .4, .25, .5);
  [cobalt, 0xb8573c, green].forEach((c, i) => k.within(pose(1.8 - i * 1.8, 1.72, front - .06, 0, PI), () => {
    k.box("matte", 0, 0, 0, 1.2, 1.2, .03, c);
    const arc = new THREE.TorusGeometry(.42 + i * .06, .012, 6, low ? 16 : 44, PI * 1.1);
    k.add("matte", arc, white, pose(-.1 + i * .1, -.12, .02, 0, 0, i * 1.4));
    k.box("matte", [-.3, .2, 0][i]!, 0, .018, .02, 1.18, .008, white);
    k.box("matte", 0, [.1, -.25, .3][i]!, .018, 1.18, .02, .008, white);
    k.ball("matte", [.25, -.3, .1][i]!, [.32, .2, -.1][i]!, .04, .05, BALL, 16);
  }));

  return build(k, resin, 1.4, .36, (a, up) => up > .5 && (Math.abs(Math.sin(a * 2)) > .9 || up > .93) ? [7, 6.9, 6.2] : Math.abs(a - PI) < 1 && up > 0 && up < .45 ? [1.9, 2.1, 2.1] : up > .3 ? [.42, .43, .39] : up > -.2 ? [.24, .27, .24] : [.14, .2, .16], .5, true,
    { eye: [.35, 1.56, 3.2], target: [.1, 1.42, -6] }, { eye: [1.95, 1.58, -1.35], target: [3.75, 1.0, -3.75] });
}

function can(k: Kit, x: number, y: number, z: number) {
  k.disc("gloss", x, y, z, .0375, .012, 0x24302c, 16);
  for (let i = 0; i < 3; i++) k.ball("matte", x, y + .046 + i * .0665, z, .0325, BALL, 8);
  k.turned("glass", [[.0365, .012], [.0365, .212]], 0xe4f0ec, pose(x, y, z), 16, { alpha: .26 });
  k.disc("gloss", x, y + .21, z, .0385, .014, 0xe9ecdf, 16);
}
function bag(k: Kit, x: number, y: number, z: number, colour: number, trim: number) {
  k.blot(x, z, .24, .66, .05, .5, y + .001);
  k.box("matte", x, y + .15, z, .29, .29, .74, colour, { r: .06 });
  k.box("matte", x, y + .292, z, .012, .01, .6, trim);
  for (const s of [-1, 1]) {
    k.box("matte", x, y + .15, z + s * .2, .3, .296, .03, trim, { r: .058 });
    k.add("matte", new THREE.TorusGeometry(.1, .009, 6, k.low ? 8 : 20, PI), trim, pose(x + s * .05, y + .28, z, 0, PI / 2));
  }
}

function stringing(k: Kit) {
  const ash = 0xd8bc90, dark = 0x26302e, steel = 0xc3c8c6, cx = 3.6, cz = -3.35, y = .9;
  k.blot(cx, cz, .7, 1.8, .4, .65);
  k.box("wood", cx, y - .025, cz, .86, .05, 2, ash, { r: .012 });
  k.box("matte", cx, .46, cz, .7, .8, 1.84, 0x23614a);
  k.box("metal", cx, .03, cz, .62, .06, 1.76, dark);
  for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) {
    const z = cz - .69 + i * .46, h = .2 + j * .26;
    k.box("matte", cx - .356, h, z, .02, .245, .445, j === 2 ? 0x2d6b54 : 0x28644e, { r: .005 });
    k.box("metal", cx - .374, h + .075, z, .016, .012, .16, steel);
  }

}

function stringingTop(k: Kit) {
  const dark = 0x26302e, steel = 0xc3c8c6, white = 0xf0f0e8, cx = 3.6, cz = -3.35, y = .9;
  // Stringing machine with a racquet clamped flat.
  k.within(pose(cx, y, cz + .1), () => {
    k.blot(0, 0, .3, .3, .12, .6, .002);
    k.turned("metal", [[0, 0], [.17, 0], [.17, .014], [.06, .03], [.042, .06], [.042, .2], [.075, .21], [.075, .232], [0, .232]], steel, pose(), 30);
    k.box("metal", 0, .246, 0, .07, .026, .5, dark, { r: .008 });
    k.box("metal", 0, .244, 0, .42, .02, .05, dark, { r: .006 });
    for (const s of [-1, 1]) {
      k.box("metal", 0, .3, s * .205, .056, .11, .05, steel, { r: .008 });
      k.disc("gloss", 0, .355, s * .205, .021, .022, 0xb8432f, 14);
      k.box("metal", s * .163, .29, 0, .034, .09, .05, steel, { r: .007 });
      k.rod("metal", [s * .06, .257, -.05], [s * .06, .325, -.05], .008, steel);
      k.box("gloss", s * .06, .328, -.05, .03, .03, .052, dark);
    }
    racquet(k, pose(0, .31, 0, -PI / 2), 0xe9ece6, 0x2d5594, 0x24282a, BALL);
    k.box("metal", .05, .225, -.33, .74, .024, .036, steel);
    k.box("gloss", .31, .31, -.33, .17, .15, .13, white, { r: .02 });
    k.box("glow", .31, .388, -.33, .075, .004, .04, 0xb7e08d);
    k.disc("metal", .195, .3, -.33, .026, .03, steel, 18);
    k.rod("gloss", [.03, .312, -.16], [.195, .316, -.33], .0012, BALL, 4);
    k.rod("metal", [0, .225, 0], [0, .225, -.33], .013, steel);
  });

  // Reels, wrapped grips, snips and spare balls.
  for (const s of [-1, 1]) k.box("metal", cx + .3, y + .13, cz - .68 + s * .3, .03, .26, .03, dark);
  k.rod("metal", [cx + .3, y + .2, cz - .99], [cx + .3, y + .2, cz - .37], .008, steel);
  [0xf2f0df, BALL, 0xc4513a, 0x2d5594, 0x26302e].forEach((c, i) => {
    const z = cz - .92 + i * .12, x = cx + .3;
    k.rod("gloss", [x, y + .2, z - .036], [x, y + .2, z + .036], .068, c, 24);
    for (const s of [-1, 1]) k.rod("gloss", [x, y + .2, z + s * .037], [x, y + .2, z + s * .042], .09, white, 24);
  });
  k.box("wood", cx - .2, y + .012, cz + .72, .3, .024, .36, 0xb98f5e);
  for (let i = 0; i < 9; i++) k.turned("matte", [[.009, 0], [.024, 0], [.026, .004], [.026, .026], [.024, .03], [.009, .03]], [white, 0x2d5594, 0x26302e, 0xc4513a][i % 4]!, pose(cx - .28 + (i % 3) * .08, y + .024, cz + .61 + ((i / 3) | 0) * .1), 18);
  for (const s of [-1, 1]) {
    k.box("metal", cx - .3 + s * .006, y + .005, cz - .5, .009, .004, .1, steel, { ry: s * .2 });
    k.add("gloss", new THREE.TorusGeometry(.018, .0045, 6, k.low ? 10 : 20), 0xb8432f, pose(cx - .3 - s * .019, y + .006, cz - .43, PI / 2));
  }
  k.blot(cx + .14, cz + .74, .16, .12, .05, .45, y + .002);
  seamed(k, cx + .08, y + .034, cz + .7, .4);
  seamed(k, cx + .15, y + .034, cz + .72, 1.9);
  seamed(k, cx + .11, y + .034, cz + .78, 2.8);
  seamed(k, cx + .113, y + .09, cz + .733, .9);
}

// ---------------------------------------------------------------- RF

function rooftop(low: boolean): Scene {
  const k = new Kit(low, (_x, y, _z, _nx, ny) => Math.abs(ny) < .5 && y < 1.3 ? 1 - .2 * near(y, .12) : 1);
  const line = 0xf7f7ee, frame = 0x2b4a42, steel = 0xc9cecc, ash = 0xc9a878;
  const west = -26.2, east = 9.2, north = -20, south = 12, net = -4;
  // Ground shadows follow the renderer's sun at (4, 8, 3).
  const cast = (p: V3): V3 => [p[0] - p[1] * .5, .008, p[2] - p[1] * .375];
  const patch = (slot: Slot, pts: V3[], colour: number, alpha: number, uv: number[] = [0, 0, 1, 0, 1, 1, 0, 1]) => k.add(slot, shell(pts.flat(), uv, [0, 1, 2, 0, 2, 3]), colour, pose(), { alpha });
  const stripe = (a: V3, b: V3, width: number, alpha = .34) => {
    const p = cast(a), q = cast(b), dx = q[0] - p[0], dz = q[2] - p[2], l = Math.hypot(dx, dz), sx = -dz / l * width / 2, sz = dx / l * width / 2;
    patch("shade", [[p[0] - sx, .008, p[2] - sz], [q[0] - sx, .008, q[2] - sz], [q[0] + sx, .008, q[2] + sz], [p[0] + sx, .008, p[2] + sz]], 0x101a1e, alpha);
  };

  k.ground("floor", (west + east) / 2, (north + south) / 2, east - west + 3.2, south - north + 3.2, 0, 0x6d9480, low ? 4 : 2);
  for (const cx of [0, -17]) {
    k.ground("floor", cx, net, 10.97, 23.77, .002, 0x3d7199, low ? 4 : 1.5);
    const mark = (x: number, z: number, w: number, d: number) => k.ground("matte", cx + x, net + z, w, d, .005, line);
    for (const s of [-1, 1]) {
      mark(s * 5.46, 0, .05, 23.77); mark(s * 4.09, 0, .05, 23.77);
      mark(0, s * 11.835, 10.97, .1); mark(0, s * 6.4, 8.23, .05);
      mark(0, s * 11.68, .05, .2);
    }
    mark(0, 0, .05, 12.8);

    // Net: lower at the centre strap, held by posts outside the doubles lines.
    const span = 12.8, n = low ? 16 : 40, height = (x: number) => .914 + .156 * Math.pow(Math.abs(x) / 6.4, 1.25);
    const web = new THREE.PlaneGeometry(span, 1, n, 1), band = new THREE.PlaneGeometry(span, 1, n, 1), wp = web.getAttribute("position"), wu = web.getAttribute("uv"), bp = band.getAttribute("position");
    for (let i = 0; i < wp.count; i++) {
      const x = wp.getX(i), up = wp.getY(i) > 0, h = height(x);
      wp.setY(i, up ? h - .03 : .02); wu.setXY(i, x / .045, (up ? h : 0) / .045);
      bp.setY(i, up ? h : h - .06);
    }
    k.add("mesh", web, 0x17201f, pose(cx, 0, net));
    k.add("leaf", band, line, pose(cx, 0, net + .012));
    k.add("leaf", band, line, pose(cx, 0, net - .012));
    k.box("leaf", cx, .457, net, .05, .914, .03, line);
    for (const s of [-1, 1]) {
      const x = cx + s * 6.42;
      k.blot(x, net, .1, .1, .09, .5, .009);
      k.disc("gloss", x, 0, net, .045, 1.09, frame, 18);
      k.disc("metal", x, 1.09, net, .05, .022, steel, 18);
      k.box("metal", x + s * .06, .82, net, .06, .1, .05, steel);
      k.rod("metal", [x + s * .09, .82, net], [x + s * .09, .7, net + .05], .007, steel);
      stripe([x, 0, net], [x, 1.1, net], .09);
    }
    for (let i = 0; i < 8; i++) {
      const x0 = -6.4 + i * 1.6, x1 = x0 + 1.6, a: V3 = [cx + x0, height(x0), net], b: V3 = [cx + x1, height(x1), net];
      patch("shade", [[a[0], .008, net], [b[0], .008, net], cast(b), cast(a)], 0x101a1e, .13);
      stripe(a, b, .05, .3);
    }
  }

  const fence = (x0: number, z0: number, x1: number, z1: number, shaded: boolean) => {
    const L = Math.hypot(x1 - x0, z1 - z0), n = Math.round(L / 3), h = 3.8, screen = 1.18;
    const at = (t: number, y: number): V3 => [x0 + (x1 - x0) * t, y, z0 + (z1 - z0) * t];
    k.within(pose(x0, 0, z0, 0, Math.atan2(z0 - z1, x1 - x0)), () => {
      // Square cells turned 45 degrees read as chain link.
      const w = h - .08, c = .085, links = [0, 0, L, L, L + w, L - w, w, -w].map(v => v / c);
      k.add("mesh", shell([0, .08, 0, L, .08, 0, L, h, 0, 0, h, 0], links, [0, 1, 2, 0, 2, 3]), 0x35564d, pose());
      k.sheet("leaf", L, screen - .12, low ? 8 : 48, 1, 0x2f5f50, pose(L / 2, screen / 2 + .06, .03));
      for (const y of [.08, screen, 2.5, h]) k.rod("gloss", [0, y, 0], [L, y, 0], .022, frame, 8);
      for (let i = 0; i <= n; i++) {
        const x = i * L / n;
        k.disc("gloss", x, 0, 0, .037, h + .05, frame, 12);
        k.box("matte", x, .02, 0, .2, .04, .2, 0xb9bcb4);
        k.blot(x, 0, .16, .16, .1, .4, .009);
      }
    });
    if (!shaded) return;
    patch("shade", [at(0, 0), at(1, 0), at(1, screen), at(0, screen)].map(cast), 0x101a1e, .32);
    for (let i = 0; i <= n; i++) stripe(at(i / n, 0), at(i / n, h), .07);
    for (const y of [2.5, h]) stripe(at(0, y), at(1, y), .045);
  };
  fence(west, north, east, north, false);
  fence(east, north, east, south, true);
  fence(east, south, west, south, true);
  fence(west, south, west, north, false);

  // Parapet and coping.
  const px = (west + east) / 2, pz = (north + south) / 2, pw = east - west + 3.2, pd = south - north + 3.2;
  for (const s of [-1, 1]) {
    k.box("matte", px, .56, pz + s * pd / 2, pw, 1.12, .24, 0xcfcfc6); k.box("metal", px, 1.14, pz + s * pd / 2, pw + .3, .04, .32, steel);
    k.box("matte", px + s * pw / 2, .56, pz, .24, 1.12, pd, 0xcfcfc6); k.box("metal", px + s * pw / 2, 1.14, pz, .32, .04, pd, steel);
  }

  // Slim court lights.
  for (const x of [west + .5, -8.5, east - .5]) for (const z of [north + .5, -4.6, south - .5]) {
    if (x > 0 && z === -4.6) continue;
    k.disc("gloss", x, 0, z, .06, 7.2, 0xdfe3de, 14);
    k.box("matte", x, .06, z, .34, .12, .34, 0xb9bcb4);
    const sides = x === -8.5 ? [-1, 1] : [x < -8.5 ? 1 : -1];
    for (const s of sides) {
      k.box("metal", x + s * .5, 7.12, z, 1, .05, .07, 0xdfe3de);
      k.box("gloss", x + s * .95, 7.1, z, .62, .07, .34, 0xe8ebe6, { rz: s * -.12 });
      k.box("glow", x + s * .95, 7.055, z, .54, .01, .28, 0xfffdf2, { rz: s * -.12 });
    }
    stripe([x, 0, z], [x, 7.2, z], .1, .28);
  }

  // Umpire's chair between the two courts.
  k.within(pose(-7.55, 0, net, 0, PI / 2), () => {
    k.blot(0, 0, .8, .9, .3, .35, .009);
    for (const s of [-1, 1]) {
      k.rod("metal", [s * .36, 0, .5], [s * .27, 1.72, .16], .02, steel); k.rod("metal", [s * .36, 0, -.42], [s * .27, 2.3, -.2], .02, steel);
      k.rod("metal", [s * .34, .35, .43], [s * .34, .35, -.38], .014, steel); k.rod("metal", [s * .27, 1.95, .16], [s * .27, 1.95, -.2], .02, frame);
    }
    for (let i = 0; i < 5; i++) k.box("wood", 0, .3 + i * .28, .44 - i * .056, .64, .025, .09, ash);
    k.box("wood", 0, 1.7, -.02, .54, .035, .42, ash, { r: .01 });
    k.box("wood", 0, 2.12, -.2, .54, .3, .025, ash, { r: .01 });
  });

  // Player's bench in the shade of a canvas parasol.
  k.within(pose(7.75, 0, -4.3), () => {
    k.blot(-.45, -.8, 1.9, 1.9, .4, .42, .01);
    k.blot(0, 0, .42, 2.3, .2, .5, .011);
    for (let i = 0; i < 4; i++) k.box("wood", -.17 + i * .113, .44, 0, .1, .034, 2.5, ash, { r: .008 });
    for (let i = 0; i < 3; i++) k.box("wood", .26 + i * .02, .6 + i * .115, 0, .03, .1, 2.5, ash, { r: .008 });
    for (const z of [-1, 0, 1]) { k.box("metal", 0, .21, z, .42, .04, .05, frame); for (const s of [-1, 1]) k.box("metal", s * .19, .21, z, .04, .42, .05, frame); k.rod("metal", [.19, .4, z], [.31, .88, z], .018, frame); }
    bag(k, -.02, .457, .7, 0xe5e5da, 0x2d5594);
    k.rod("matte", [-.14, .512, .1], [.15, .512, .1], .055, 0xf4f3ea, 18);
    k.rod("matte", [-.14, .512, -.02], [.15, .512, -.02], .055, 0xa9c3ae, 18);
    racquet(k, pose(-.02, .477, -.55, -PI / 2, 0, .22), 0x2d5594, 0xeef0ea, 0x24282a);
    seamed(k, -.12, .491, -.98, .7); seamed(k, -.03, .491, -1.05, 1.9);
    for (const [z, c] of [[.32, 0xa8d3df], [.41, 0xd7dfd6]] as const) {
      k.turned("glass", [[0, 0], [.032, 0], [.034, .02], [.033, .15], [.014, .19], [.014, .205]], c, pose(.02, .457, z), 18, { alpha: .5 });
      k.disc("gloss", .02, .66, z, .016, .02, 0xeef0ea, 14);
    }
    const x = .72, z = .1, y = 2.45;
    k.disc("matte", x, 0, z, .28, .08, 0xb9bcb4, 26);
    k.disc("metal", x, .08, z, .024, y + .15, steel, 14);
    const canopy = new THREE.ConeGeometry(1.45, .42, 8, 3, true);
    k.add("leaf", canopy, 0xf0e9d7, pose(x, y, z, 0, PI / 8), { mix: [0xe0d6bf, (_, py) => .5 - py * 1.6] });
    k.add("leaf", new THREE.CylinderGeometry(1.45, 1.45, .13, 8, 1, true), 0xf0e9d7, pose(x, y - .27, z, 0, PI / 8));
    for (let i = 0; i < 8; i++) { const a = i * PI / 4 + PI / 8; k.rod("wood", [x + Math.sin(a) * 1.4, y - .2, z + Math.cos(a) * 1.4], [x, y + .19, z], .008, ash, 5); }
  });

  basket(k, 1.0, -.2, .35);
  stripe([1.0, .5, -.2], [1.0, .82, -.2], .36, .3);
  const stray = sequence(515);
  for (let i = 0; i < 13; i++) {
    const x = -4.2 + 9 * stray(), z = -3.2 + 4.6 * stray();
    seamed(k, x, .036, z, i);
    k.blot(x - .02, z - .015, .03, .025, .025, .6, .0095);
  }
  for (const [z, seed] of [[-9.2, 5], [-10.4, 19], [1.6, 43]] as const) plant(k, 8.45, z, 1.75, 0xd8d8ce, seed);

  skyline(k);
  return build(k, acrylic, 1.6, .92, (a, up) => {
    const sun = Math.max(0, .848 * up + Math.sqrt(1 - up * up) * Math.cos(a - PI - .64) * .53);
    const glare = 5 * Math.pow(sun, 60);
    return up > -.02 ? [.42 + glare + .3 * (1 - up), .56 + glare + .24 * (1 - up), .78 + glare * .9 + .1 * (1 - up)] : [.2, .24, .24];
  }, .34, false, { eye: [2.9, 1.58, 4.5], target: [-1.9, 1.3, -7] }, { eye: [4.85, 1.56, -1.2], target: [7.5, .98, -4.6] });
}

/** Invented blocks in winter haze, plus the sky they stand in. */
function skyline(k: Kit) {
  const high = new THREE.Color(0x5f9fd4), pale = new THREE.Color(0xdbe8ec), far = 46;
  const dome = new THREE.SphereGeometry(far, k.low ? 48 : 120, k.low ? 28 : 72);
  k.add("glow", dome, high.getHex(), pose(-8, -1, -4, 0, 0, 0, -1, 1, 1), {
    mix: [pale.getHex(), (x, y, z) => {
      const up = y / far, a = Math.atan2(x, z) / TAU + .5, reach = 1 / (.16 + Math.max(0, up));
      const wisps = noise(a * 16, reach * 2.1, 16, 64) * .5 + noise(a * 34 + 3, reach * 5.2, 34, 64) * .3 + noise(a * 68, reach * 9, 68, 64) * .2;
      return Math.pow(1 - clamp(up), 3.2) + .75 * smooth(.5, .74, wisps) * smooth(.03, .2, up) * smooth(.95, .6, up);
    }],
  });
  const haze = new THREE.Color(0xcfdee5), tones = [0xb9b0a2, 0xd6d1c5, 0x9fa6a8, 0xc6b7a3, 0xe3e1d9, 0xa99a8c, 0x8f9da5];
  const tint = (c: number, amount: number) => new THREE.Color(c).lerp(haze, amount).getHex();
  for (const [ring, radius, count, fade] of [[0, 41.5, k.low ? 34 : 52, .62], [1, 36.5, k.low ? 26 : 40, .36]] as const) for (let i = 0; i < count; i++) {
    const s = (n: number) => hash(i + ring * 100, n), a = (i + .55 * s(1)) / count * TAU;
    const w = 2.6 + 3.1 * s(2), d = 2 + 1.2 * s(3), h = (ring ? 2.1 : 3.4) + (ring ? 4.2 : 6.4) * s(4) ** 2, base = -7;
    const colour = tint(tones[Math.floor(s(5) * 7)]!, fade), pane = tint(0x3f5a6b, fade * .85), trim = tint(0xf0eee7, fade * .8);
    k.within(pose(-8 + Math.sin(a) * radius, 0, -4 + Math.cos(a) * radius, 0, a + PI), () => {
      k.box("matte", 0, (h + base) / 2, 0, w, h - base, d, colour, { r: 0 });
      const floorHeight = k.low ? .74 : .4, style = Math.floor(s(6) * 3);
      for (let y = h - .42; y > -1.2; y -= floorHeight) {
        k.box("matte", 0, y, d / 2, w * .9, floorHeight * .5, .03, pane, { r: 0 });
        if (style === 0) k.box("matte", 0, y - floorHeight * .32, d / 2 + .07, w * .96, floorHeight * .3, .14, trim, { r: 0 });
      }
      if (style === 1) for (let n = 0; n <= 5; n++) k.box("matte", (n / 5 - .5) * w * .92, (h - 1.4) / 2, d / 2 + .02, .11, h + 1.4, .05, colour, { r: 0 });
      k.box("matte", 0, h + .04, 0, w + .06, .1, d + .06, trim, { r: 0 });
      // Lift housings, water tanks and aerials: the everyday Tokyo roofline.
      k.box("matte", (s(7) - .5) * w * .5, h + .32, 0, w * .3, .55, d * .5, colour, { r: 0 });
      if (s(8) > .5) k.disc("matte", w * .3, h + .1, .2, .26, .5, trim, 12);
      if (s(9) > .45) {
        const x = -w * .3, tall = .8 + .8 * s(10);
        k.rod("matte", [x, h, 0], [x, h + tall, 0], .025, pane, 5);
        for (let n = 0; n < 3; n++) k.box("matte", x, h + tall - .08 - n * .13, 0, .42 - n * .08, .02, .02, pane, { r: 0 });
      }
    });
  }
}

// ----------------------------------------------------------------

function build(k: Kit, ground: (u: number, v: number) => Pixel, size: number, rough: number, env: (azimuth: number, up: number) => V3, power: number, polished: boolean, aisle: View, display: View): Scene {
  const group = new THREE.Group(), mirror = polished && !k.low;
  group.name = "seibu-college";
  k.finish(group, materials(k.low, ground, size, rough, surroundings(env), power, mirror), mirror);
  return { group, aisle, display };
}

export function seibuCollege(level: "8F" | "9F" | "RF", low: boolean): Scene {
  return level === "8F" ? culture(low) : level === "9F" ? tennisLobby(low) : rooftop(low);
}
