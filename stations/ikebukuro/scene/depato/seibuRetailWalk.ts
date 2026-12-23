// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
/**
 * 2026-12-23 JST. Two illustrative walk-through shop floors for the Seibu Annex preview: 1F clothing in pale oak and
 * linen, 2F kitchen and living in walnut, clay and moss. Layouts and goods are invented; nothing here is a survey or
 * a route.
 *
 * Local metres: x -7..7, floor y 0, ceiling 3.35, z 0..18. Both end walls are open for |x| < 2.3 over the full height.
 * Nothing but the floor stands inside |x| < 2.3 below 2.75 m. Light is baked into vertex colours, so every material is
 * unlit. Six draws. Each call builds its own geometry, materials and textures; the caller disposes them.
 */
import type * as THREE from "three";

type Three = typeof THREE;
type Level = "1F" | "2F";
type V3 = [number, number, number];
type V4 = [number, number, number, number];
type Name = "floor" | "wood" | "cloth" | "weave" | "plain" | "veil";
type Profile = ReadonlyArray<readonly [number, number]>;
interface Part { pos: number[]; uv: number[]; col: number[]; idx: number[] }
/** A point lamp at a, or a strip running along z from a to b. Reach is where it has faded out. */
interface Lamp { a: V3; b?: V3; power: number; reach: number }
interface Look { wood: V3; deep: V3; wall: V3; ceiling: V3; floor: V3; metal: V3; warm: V3; ambient: number; lamps: Lamp[] }

const H = 3.35, L = 18, AISLE = 2.3, SIDE = 7, BACK = SIDE - AISLE, WALL = 0.12;
/** Past this many triangles, whatever is built next is modelled as coarsely as in the low version. */
const RICH = 23_000;

/** sRGB hex to the linear values vertex colours use. */
const hex = (c: number): V3 => {
  const f = (shift: number): number => (((c >> shift) & 255) / 255) ** 2.2;
  return [f(16), f(8), f(0)];
};
const mul = (c: V3, s: number): V3 => [c[0] * s, c[1] * s, c[2] * s];
const mix = (a: V3, b: V3, t: number): V3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
/** Reads evenly spaced values at t in 0..1. */
const sample = (values: readonly number[], t: number): number => {
  const f = Math.min(0.99999, Math.max(0, t)) * (values.length - 1), i = Math.floor(f);
  return values[i]! + (values[i + 1]! - values[i]!) * (f - i);
};

const X: V3 = [1, 0, 0], Y: V3 = [0, 1, 0], Z: V3 = [0, 0, 1], DOWN: V3 = [0, -1, 0];
const FULL: V4 = [1, 1, 1, 1], NO_UV: readonly number[] = [0, 0, 1, 0, 1, 1, 0, 1];
const BLACK: V3 = [0.02, 0.014, 0.01], GLOW: V3 = [1.25, 1.12, 0.92];
const IVORY = hex(0xf1eadc), LINEN = hex(0xe3d7c0), FLAX = hex(0xc9b48f), OAT = hex(0xd3c3a6), CLAY = hex(0xb27a58), RUST = hex(0x94512f);
const MOSS = hex(0x7f8463), PINE = hex(0x46543f), MIST = hex(0xa5b0ae), INDIGO = hex(0x44546a), NAVY = hex(0x2b3547), CHAR = hex(0x4b4844);
const RATTAN = hex(0xcfa770), COPPER = hex(0xc87b4c), STEEL = hex(0x35332f), LEAF = hex(0x66774a), GLAZE = hex(0xe9e3d6), CELADON = hex(0x9fb0a0);
const RAMP = [IVORY, LINEN, OAT, FLAX, CLAY, RUST, MOSS, PINE, MIST, INDIGO, NAVY, CHAR];
const POTS = [GLAZE, CELADON, hex(0xc7a98a), hex(0x5f6f74), hex(0x8a5a41), hex(0xd8cbb2), hex(0x38403f)];
const ramp = (t: number): V3 => {
  const f = Math.min(0.9999, Math.max(0, t)) * (RAMP.length - 1), i = Math.floor(f);
  return mix(RAMP[i]!, RAMP[i + 1]!, f - i);
};

const strips = (x: number, y: number, power: number, reach: number): Lamp[] =>
  [-x, x].map((sx): Lamp => ({ a: [sx, y, 0.4], b: [sx, y, L - 0.4], power, reach }));
const points = (y: number, power: number, reach: number, at: ReadonlyArray<readonly [number, number]>): Lamp[] =>
  at.map(([x, z]): Lamp => ({ a: [x, y, z], power, reach }));

/** Track heads: a lamp and a visible fitting stand at each. */
const HEADS: Record<Level, ReadonlyArray<readonly [number, number]>> = {
  "1F": [[-3.5, 2.1], [-3.5, 4.7], [-3.4, 7.6], [-3.4, 10.4], [-3.5, 13.3], [-3.5, 15.9], [3.4, 1.7], [3.4, 3.8], [3.5, 6.8], [3.5, 9.7], [3.5, 13], [3.5, 15.9]],
  "2F": [[-3.5, 2.1], [-3.5, 4.8], [-3.8, 14.6], [3.7, 1.9], [3.7, 5.4], [3.5, 8.4], [3.5, 10.8], [3.6, 13.4], [3.6, 16]],
};

const LOOKS: Record<Level, Look> = {
  "1F": {
    wood: hex(0xe6c99c), deep: hex(0xc9a474), wall: hex(0xf0e9dc), ceiling: hex(0xf4efe5), floor: hex(0xe3c9a2), metal: hex(0xb9b3a6),
    warm: [1, 0.965, 0.9], ambient: 0.47,
    lamps: [...strips(1.2, 3, 0.5, 5), ...strips(3.9, 3.05, 0.5, 3.6), ...strips(6.1, 3.1, 1, 3.4), ...points(2.85, 0.42, 2.7, HEADS["1F"])],
  },
  "2F": {
    wood: hex(0x9a6a45), deep: hex(0x5f4029), wall: hex(0xb99a7b), ceiling: hex(0xd9cbb5), floor: hex(0xb7a791), metal: STEEL,
    warm: [1, 0.93, 0.8], ambient: 0.4,
    lamps: [
      ...strips(1.5, 3, 0.52, 5), ...strips(6.1, 3.1, 1.05, 3.3), ...points(2.85, 0.75, 3.2, HEADS["2F"]),
      ...points(1.85, 0.62, 3, [[-4.05, 8], [-4.05, 9.2], [-4.05, 10.4]]), ...points(1.55, 0.6, 2.6, [[-6.1, 12.7]]),
    ],
  },
};

function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------- textures
// Near-white detail only: the vertex colour carries each finish, so a missing canvas just loses the grain.

function painted(T: Three, w: number, h: number, low: boolean, draw: (g: CanvasRenderingContext2D) => void): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  const el = document.createElement("canvas"), res = low ? 0.5 : 1;
  el.width = w * res;
  el.height = h * res;
  const g = el.getContext("2d");
  if (!g) return null;
  g.scale(res, res);
  draw(g);
  const map = new T.CanvasTexture(el);
  map.colorSpace = T.SRGBColorSpace;
  map.anisotropy = 8;
  map.wrapS = map.wrapT = T.RepeatWrapping;
  return map;
}

/** Long grain that meets itself at every edge, with open pores. */
function drawWood(g: CanvasRenderingContext2D, rnd: () => number): void {
  g.fillStyle = "#f1e8dc";
  g.fillRect(0, 0, 512, 1024);
  for (let i = 0; i < 230; i++) {
    const x = rnd() * 512, sway = 3 + rnd() * 12, phase = rnd() * 7, turns = rnd() < 0.6 ? 1 : 2;
    g.strokeStyle = rnd() < 0.6 ? `rgba(120,78,42,${0.05 + rnd() * 0.17})` : `rgba(255,250,240,${0.1 + rnd() * 0.25})`;
    g.lineWidth = 0.6 + rnd() * rnd() * 7;
    for (const wrap of [-512, 0, 512]) {
      g.beginPath();
      for (let j = 0; j <= 32; j++) g.lineTo(x + wrap + Math.sin((j / 32) * Math.PI * 2 * turns + phase) * sway, j * 32);
      g.stroke();
    }
  }
  g.fillStyle = "rgba(80,48,24,.3)";
  for (let i = 0; i < 1300; i++) g.fillRect(rnd() * 512, rnd() * 1024, 1, 5 + rnd() * 20);
}

/** Boards 0.15 m wide running along the hall; one repeat is 2.4 m. */
function drawPlanks(g: CanvasRenderingContext2D, rnd: () => number): void {
  for (let c = 0; c < 16; c++) {
    const joint = rnd() * 1024;
    for (let half = 0; half < 2; half++) {
      const y = joint + half * 512, x = c * 64, light = 80 + rnd() * 15;
      for (const wrap of [-1024, 0]) {
        g.save();
        g.beginPath(); g.rect(x, y + wrap, 64, 512); g.clip();
        g.fillStyle = `hsl(${31 + rnd() * 5}, 34%, ${light}%)`;
        g.fillRect(x, y + wrap, 64, 512);
        g.restore();
      }
    }
    for (let i = 0; i < 15; i++) {
      g.fillStyle = `rgba(112,72,38,${0.04 + rnd() * 0.12})`;
      g.fillRect(c * 64 + rnd() * 62, 0, 0.6 + rnd() * 2.4, 1024);
    }
    g.fillStyle = "rgba(74,46,24,.5)";
    g.fillRect(c * 64, 0, 1.6, 1024);
    for (const y of [joint, (joint + 512) % 1024]) g.fillRect(c * 64, y, 64, 1.6);
  }
}

/** Honed stone in 0.6 m tiles; one repeat is 2.4 m. */
function drawTiles(g: CanvasRenderingContext2D, rnd: () => number): void {
  g.fillStyle = "#ece6dc";
  g.fillRect(0, 0, 1024, 1024);
  for (let i = 0; i < 16; i++) {
    g.fillStyle = `rgba(${rnd() < 0.55 ? "112,84,60" : "255,252,244"},${0.04 + rnd() * 0.16})`;
    g.fillRect((i % 4) * 256, (i >> 2) * 256, 256, 256);
  }
  for (let i = 0; i < 4200; i++) {
    g.fillStyle = ["rgba(96,72,52,.32)", "rgba(255,250,240,.5)", "rgba(150,96,66,.3)", "rgba(80,84,78,.28)"][i % 4]!;
    g.beginPath(); g.ellipse(rnd() * 1024, rnd() * 1024, 0.6 + rnd() * 3.4, 0.5 + rnd() * 1.8, rnd() * 3, 0, 7); g.fill();
  }
  g.fillStyle = "rgba(70,54,40,.6)";
  for (let i = 0; i < 1024; i += 256) { g.fillRect(i, 0, 2.4, 1024); g.fillRect(0, i, 1024, 2.4); }
}

/** Plain weave with slubs. */
function drawCloth(g: CanvasRenderingContext2D, rnd: () => number): void {
  g.fillStyle = "#eeebe5";
  g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 256; i += 2) {
    g.fillStyle = `rgba(60,48,36,${0.05 + rnd() * 0.17})`;
    g.fillRect(i, 0, 1, 256);
    g.fillStyle = rnd() < 0.5 ? `rgba(255,255,255,${rnd() * 0.42})` : `rgba(60,48,36,${rnd() * 0.17})`;
    g.fillRect(0, i, 256, 1);
  }
  for (let i = 0; i < 90; i++) {
    g.fillStyle = `rgba(${rnd() < 0.5 ? "255,255,255" : "90,72,54"},${0.12 + rnd() * 0.2})`;
    const long = 8 + rnd() * 34;
    if (i % 2) g.fillRect(rnd() * 220, rnd() * 256, long, 1.6); else g.fillRect(rnd() * 256, rnd() * 220, 1.6, long);
  }
}

/** Over-and-under cane. */
function drawWeave(g: CanvasRenderingContext2D, rnd: () => number): void {
  g.fillStyle = "#5e452c";
  g.fillRect(0, 0, 256, 256);
  for (let j = 0; j < 16; j++) for (let i = 0; i < 8; i++) {
    const x = i * 32 + (j % 2) * 16, light = 80 + rnd() * 16;
    for (const wrap of [-256, 0]) {
      const shade = g.createLinearGradient(x + wrap, 0, x + wrap + 30, 0);
      shade.addColorStop(0, "#8c6f4d"); shade.addColorStop(0.5, `hsl(36, 50%, ${light}%)`); shade.addColorStop(1, "#8c6f4d");
      g.fillStyle = shade;
      g.fillRect(x + wrap, j * 16 + 1.5, 30, 13);
    }
  }
}

// ---------------------------------------------------------------- modelling

/** Every builder works in the current frame, set by `at`. */
function modeller(T: Three, low: boolean, look: Look, rnd: () => number) {
  const parts = new Map<Name, Part>(), p = new T.Vector3(), n = new T.Vector3();
  let frame = new T.Matrix4(), tris = 0, fronted = false;
  const coarse = (): boolean => low || (look === LOOKS["2F"] && tris > RICH);

  function at(x: number, y: number, z: number, yaw: number, fn: () => void, pitch = 0): void {
    const outer = frame;
    frame = outer.clone().multiply(new T.Matrix4().makeRotationFromEuler(new T.Euler(pitch, yaw, 0, "YXZ")).setPosition(x, y, z));
    fn();
    frame = outer;
  }

  /** Turned pieces made by fn stand upright on a wall shelf: the quarter facing the wall, and insides above eye level, are left out. */
  function front(fn: () => void, on = true): void {
    const outer = fronted;
    fronted = on;
    fn();
    fronted = outer;
  }

  function light(): number {
    let sum = look.ambient * (0.85 + 0.15 * Math.abs(n.y));
    for (const { a, b, power, reach } of look.lamps) {
      const dx = a[0] - p.x, dy = a[1] - p.y, dz = (b ? Math.min(b[2], Math.max(a[2], p.z)) : a[2]) - p.z, d2 = dx * dx + dy * dy + dz * dz;
      if (d2 > reach * reach) continue;
      sum += power * (1 - d2 / (reach * reach)) ** 2 * Math.max(0, ((n.x * dx + n.y * dy + n.z * dz) / (Math.sqrt(d2) + 1e-4)) * 0.86 + 0.14);
    }
    return sum < 1 ? sum : 1 + 0.3 * (1 - Math.exp((1 - sum) / 0.3));
  }

  function partOf(name: Name): Part {
    let part = parts.get(name);
    if (!part) parts.set(name, part = { pos: [], uv: [], col: [], idx: [] });
    return part;
  }

  /** ao scales the baked light; on veil it is the opacity instead. */
  function vertex(name: Name, part: Part, v: V3, normal: V3, tint: V3, ao: number, u: number, w: number, lit: boolean): void {
    p.set(v[0], v[1], v[2]).applyMatrix4(frame);
    part.pos.push(p.x, p.y, p.z);
    if (name === "veil") { part.col.push(tint[0], tint[1], tint[2], ao); return; }
    if (name !== "plain") part.uv.push(u, w);
    if (!lit) { part.col.push(tint[0] * ao, tint[1] * ao, tint[2] * ao); return; }
    n.set(normal[0], normal[1], normal[2]).transformDirection(frame);
    // Undersides pick up colour bounced off the timber and the floor.
    const l = ao * light(), bounce = Math.max(0, -n.y) * 0.05, [r, g, b] = look.warm;
    part.col.push(tint[0] * l * r, tint[1] * l * (g - bounce), tint[2] * l * (b - bounce * 2));
  }

  /** Corners run round the face; it is wound to match nrm. */
  function quad(name: Name, a: V3, b: V3, c: V3, d: V3, nrm: V3, tint: V3, ao: V4 = FULL, uv: readonly number[] = NO_UV, lit = true): void {
    const part = partOf(name), i = part.pos.length / 3;
    [a, b, c, d].forEach((v, j) => vertex(name, part, v, nrm, tint, ao[j]!, uv[j * 2]!, uv[j * 2 + 1]!, lit));
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const front = (uy * vz - uz * vy) * nrm[0] + (uz * vx - ux * vz) * nrm[1] + (ux * vy - uy * vx) * nrm[2] > 0;
    if (front) part.idx.push(i, i + 1, i + 2, i, i + 2, i + 3);
    else part.idx.push(i, i + 2, i + 1, i, i + 3, i + 2);
    tris += 2;
  }

  /** `skip` drops hidden faces: l, r, b(ottom), t(op), k (back), f(ront). lo and hi shade its foot and head. */
  function box(name: Name, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, tint: V3, skip = "b", lo = 1, hi = 1, lit = true): void {
    const ou = rnd(), ov = rnd(), up: V4 = [lo, lo, hi, hi];
    const face = (key: string, a: V3, b: V3, c: V3, d: V3, nrm: V3, across: number, along: number, ao: V4): void => {
      if (skip.includes(key)) return;
      quad(name, a, b, c, d, nrm, tint, ao, along >= across
        ? [ou, ov, ou + across / 0.6, ov, ou + across / 0.6, ov + along / 2.4, ou, ov + along / 2.4]
        : [ou, ov, ou, ov + across / 2.4, ou + along / 0.6, ov + across / 2.4, ou + along / 0.6, ov], lit);
    };
    const dx = x1 - x0, dy = y1 - y0, dz = z1 - z0;
    face("f", [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], Z, dx, dy, up);
    face("k", [x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [0, 0, -1], dx, dy, up);
    face("l", [x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0], dz, dy, up);
    face("r", [x1, y0, z0], [x1, y0, z1], [x1, y1, z1], [x1, y1, z0], X, dz, dy, up);
    face("t", [x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], Y, dx, dz, [hi, hi, hi, hi]);
    face("b", [x0, y0, z1], [x1, y0, z1], [x1, y0, z0], [x0, y0, z0], DOWN, dx, dz, [lo, lo, lo, lo]);
  }

  /**
   * A surface over u and v in 0..1, facing du x dv, with normals taken from the shape itself.
   * `rep` is how many times the texture repeats each way.
   */
  function grid(name: Name, nu: number, nv: number, fn: (u: number, v: number) => V3, tint: V3, ao: (u: number, v: number) => number = () => 1, rep: readonly [number, number] = [1, 1], lit = true): void {
    const part = partOf(name), first = part.pos.length / 3, e = 0.002;
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
      const u = i / nu, v = j / nv;
      const a = fn(Math.max(0, u - e), v), b = fn(Math.min(1, u + e), v), c = fn(u, Math.max(0, v - e)), d = fn(u, Math.min(1, v + e));
      const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = d[0] - c[0], vy = d[1] - c[1], vz = d[2] - c[2];
      vertex(name, part, fn(u, v), [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx], tint, ao(u, v), u * rep[0], v * rep[1], lit);
    }
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
      const a = first + j * (nu + 1) + i, b = a + nu + 1;
      part.idx.push(a, a + 1, b + 1, a, b + 1, b);
    }
    tris += nu * nv * 2;
  }

  /** A closed skin through level rings [cx, y, cz, rx, rz] from foot to head; `wave` pleats it, most at the foot. */
  function tube(name: Name, nu: number, nv: number, ring: (v: number) => readonly [number, number, number, number, number], tint: V3, wave = 0, pleats = 6, rep: readonly [number, number] = [4, 4]): void {
    const phase = rnd() * 6;
    const fold = (u: number, v: number): number => wave * (1 - v * 0.85) * Math.sin(-u * Math.PI * 2 * pleats + phase + v * 1.6);
    grid(name, nu, nv, (u, v) => {
      const [cx, y, cz, rx, rz] = ring(v), t = -u * Math.PI * 2, f = 1 + fold(u, v);
      return [cx + rx * f * Math.cos(t), y, cz + rz * f * Math.sin(t)];
    }, tint, (u, v) => 0.94 + 2.6 * fold(u, v), rep);
  }

  /** Turned profile of [radius, height] pairs; travelling up the outside faces outwards. */
  function lathe(name: Name, x: number, y: number, z: number, profile: Profile, seg: number, tint: V3, lit = true, ao = 1): void {
    const part = partOf(name), full = !coarse() ? seg : low ? Math.max(5, Math.round(seg * (fronted ? 0.4 : 0.48))) : Math.max(6, Math.round(seg * 0.6));
    const high = fronted && p.set(x, y, z).applyMatrix4(frame).y > 1.55;
    const wide = Math.max(...profile.map(([r]) => r)), turns = Math.max(1, Math.round((wide * 6.28) / 0.3));
    let run = 0;
    for (let i = 0; i + 1 < profile.length; i++) {
      const [r0, h0] = profile[i]!, [r1, h1] = profile[i + 1]!, first = part.pos.length / 3, next = run + Math.hypot(r1 - r0, h1 - h0) / 0.3;
      const outside = h1 > h0, open = fronted && outside, count = open ? Math.ceil(full * 0.75) : full, sweep = open ? 0.75 : 1;
      if (high && !outside) continue;
      for (let k = 0; k <= count; k++) {
        const t = (k / count) * Math.PI * 2 * sweep - (open ? Math.PI / 4 : 0), c = Math.cos(t), s = Math.sin(t), nrm: V3 = [(h1 - h0) * c, r0 - r1, (h1 - h0) * s];
        vertex(name, part, [x + r0 * c, y + h0, z + r0 * s], nrm, tint, ao, (k / count) * turns * sweep, run, lit);
        vertex(name, part, [x + r1 * c, y + h1, z + r1 * s], nrm, tint, ao, (k / count) * turns * sweep, next, lit);
      }
      for (let k = 0; k < count; k++) {
        const a = first + k * 2;
        if (r0) part.idx.push(a, a + 3, a + 2);
        if (r1) part.idx.push(a, a + 1, a + 3);
      }
      tris += count * (Number(!!r0) + Number(!!r1));
      run = next;
    }
  }

  /** Contact shadow, or with a tint a pool of light, lying on y and fading to nothing at its edge. */
  function shadow(x: number, y: number, z: number, w: number, d: number, alpha: number, tint: V3 = BLACK): void {
    const e = Math.min(w, d) * 0.32, h = y + 0.004;
    const [x0, x1, z0, z1] = [x - w / 2, x + w / 2, z - d / 2, z + d / 2], [a0, a1, b0, b1] = [x0 + e, x1 - e, z0 + e, z1 - e];
    const lay = (a: V3, b: V3, c: V3, q: V3, ao: V4): void => quad("veil", a, b, c, q, Y, tint, ao);
    const edge: V4 = [0, 0, alpha, alpha];
    lay([a0, h, b1], [a1, h, b1], [a1, h, b0], [a0, h, b0], [alpha, alpha, alpha, alpha]);
    lay([x0, h, z1], [x1, h, z1], [a1, h, b1], [a0, h, b1], edge);
    lay([x1, h, z0], [x0, h, z0], [a0, h, b0], [a1, h, b0], edge);
    lay([x0, h, z0], [x0, h, z1], [a0, h, b1], [a0, h, b0], edge);
    lay([x1, h, z1], [x1, h, z0], [a1, h, b0], [a1, h, b1], edge);
  }

  /** A soft-edged block resting on y. */
  function cushion(x: number, y: number, z: number, w: number, h: number, d: number, tint: V3, detail = 1): void {
    const round = (c: number): number => Math.sign(c) * Math.abs(c) ** 0.42;
    const small = detail < 1, nu = coarse() ? (small ? 6 : 8) : small ? 8 : 12, nv = coarse() ? (small ? 3 : 4) : small ? 4 : 6;
    grid("cloth", nu, nv, (u, v) => {
      const t = -u * Math.PI * 2 + 0.39, f = (v - 0.5) * Math.PI * 0.97, ring = round(Math.cos(f));
      return [x + (w / 2) * ring * round(Math.cos(t)), y + (h / 2) * (1 + round(Math.sin(f))), z + (d / 2) * ring * round(Math.sin(t))];
    }, tint, (_, v) => 0.7 + 0.32 * Math.min(1, v * 1.8), [(w + d) * 6, h * 8]);
  }

  return { parts, get low() { return coarse(); }, look, rnd, at, front, quad, box, grid, tube, lathe, shadow, cushion, pick: (count: number): number => Math.floor(rnd() * count) };
}
type Kit = ReturnType<typeof modeller>;

// ---------------------------------------------------------------- shared fittings

/** A room surface from o along u and v, faceted so the light varies, darker towards the floor. */
function plane(k: Kit, name: Name, o: V3, u: V3, v: V3, nu: number, nv: number, tint: V3, foot = 1): void {
  k.grid(name, nu, nv, (s, t) => [o[0] + u[0] * s + v[0] * t, o[1] + u[1] * s + v[1] * t, o[2] + u[2] * s + v[2] * t], tint,
    (s, t) => (foot + (1 - foot) * Math.min(1, t * 4)) * (1 + 0.035 * Math.sin(s * 23 + t * 5) * Math.sin(t * 7 + s * 11)),
    [Math.hypot(...u) / 2.4, Math.hypot(...v) / 2.4]);
}

function table(k: Kit, x: number, z: number, w: number, d: number, h: number, wood: V3, shelf = false): void {
  k.shadow(x, 0, z, w + 0.5, d + 0.5, 0.5);
  k.box("wood", x - w / 2, x + w / 2, h - 0.045, h, z - d / 2, z + d / 2, wood, "", 0.75, 1);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const lx = x + sx * (w / 2 - 0.06), lz = z + sz * (d / 2 - 0.06);
    k.box("wood", lx - 0.028, lx + 0.028, 0, h - 0.045, lz - 0.028, lz + 0.028, wood, "bt", 0.6, 0.8);
  }
  if (shelf) k.box("wood", x - w / 2 + 0.05, x + w / 2 - 0.05, 0.2, 0.225, z - d / 2 + 0.05, z + d / 2 - 0.05, wood, "b", 0.6, 0.62);
}

/** Lit wall shelving, w wide, front on local z 0. `fill` gets each cell's centre, floor, clear width and headroom. */
function shelves(k: Kit, w: number, h: number, levels: number, depth: number, wood: V3, back: V3, fill: (x: number, y: number, w: number, room: number, level: number, bay: number) => void): void {
  const bays = Math.max(1, Math.round(w / 0.95)), pitch = w / bays, foot = 0.09, gap = (h - foot - 0.03) / levels;
  k.box("wood", -w / 2, w / 2, 0, foot, -depth, -0.04, k.look.deep, "bkt", 0.45, 0.7);
  k.shadow(0, 0, 0.05, w + 0.2, 0.6, 0.42);
  for (let i = 0; i <= bays; i++) {
    const x = -w / 2 + i * pitch;
    k.box("wood", x - 0.015, x + 0.015, foot, h, -depth, 0, wood, "bk", 0.75, 1);
  }
  for (let b = 0; b < bays; b++) for (let l = 0; l <= levels; l++) {
    const x0 = -w / 2 + b * pitch + 0.015, x1 = x0 + pitch - 0.03, y = foot + l * gap, top = y + gap;
    k.box("wood", x0, x1, y, y + 0.028, -depth, -0.004, wood, y > 1.6 ? "klrt" : "klrb", 0.85, 1);
    if (l === levels) continue;
    k.quad("wood", [x0, y, -depth + 0.004], [x1, y, -depth + 0.004], [x1, top, -depth + 0.004], [x0, top, -depth + 0.004], Z, back, [0.62, 0.62, 1.2, 1.2], [0, y / 2.4, pitch / 0.6, y / 2.4, pitch / 0.6, top / 2.4, 0, top / 2.4]);
    k.quad("plain", [x0, top - 0.003, -0.03], [x1, top - 0.003, -0.03], [x1, top - 0.003, -0.045], [x0, top - 0.003, -0.045], DOWN, GLOW, FULL, NO_UV, false);
    k.quad("veil", [x0, y + 0.03, -0.01], [x1, y + 0.03, -0.01], [x1, y + 0.03, -depth], [x0, y + 0.03, -depth], Y, BLACK, [0.1, 0.1, 0.5, 0.5]);
    fill((x0 + x1) / 2, y + 0.028, x1 - x0, gap - 0.04, l, b);
  }
}

/** One folded piece with a rolled front edge; z is its front. */
function folded(k: Kit, x: number, y: number, z: number, w: number, d: number, t: number, tint: V3, ends = true): void {
  const arc = k.low ? 2 : 3, r = t / 2;
  k.grid("cloth", 1, arc + 1, (u, v) => {
    const s = v * (arc + 1);
    if (s > arc) return [x + (u - 0.5) * w, y + t, z - r - (d - r) * (s - arc)];
    const a = (s / arc - 0.5) * Math.PI;
    return [x + (u - 0.5) * w, y + r + r * Math.sin(a), z - r + r * Math.cos(a)];
  }, tint, (_, v) => 0.55 + 0.47 * Math.min(1, v * 1.7), [w * 5, d * 5]);
  if (ends) for (const s of [-1, 1]) k.quad("cloth", [x + (s * w) / 2, y, z - r], [x + (s * w) / 2, y, z - d], [x + (s * w) / 2, y + t, z - d], [x + (s * w) / 2, y + t, z - r], [s, 0, 0], tint, [0.55, 0.45, 0.7, 0.85]);
}

function stack(k: Kit, x: number, y: number, z: number, w: number, d: number, count: number, t: number, tint: V3, ends = !k.low): void {
  const layers = k.low ? Math.max(1, Math.ceil(count / 2)) : count, thick = (t * count) / layers;
  for (let i = 0; i < layers; i++) {
    folded(k, x + (k.rnd() - 0.5) * 0.012, y + i * thick, z - k.rnd() * 0.012, w * (0.96 + k.rnd() * 0.06), d, thick * 0.97, mul(tint, 0.92 + k.rnd() * 0.14), ends);
  }
  // On shelves one face closes the whole side.
  if (!ends) for (const s of [-1, 1]) k.quad("cloth", [x + s * w * 0.48, y, z - 0.03], [x + s * w * 0.48, y, z - d], [x + s * w * 0.48, y + t * count, z - d], [x + s * w * 0.48, y + t * count, z - 0.03], [s, 0, 0], tint, [0.5, 0.4, 0.65, 0.8]);
}

/** Cloth lying along a table top and falling over its front edge at z. */
function drape(k: Kit, x: number, h: number, z: number, w: number, d: number, fall: number, tint: V3): void {
  const phase = k.rnd() * 6, turn = fall / (fall + d);
  const ripple = (u: number, v: number): number => Math.max(0, 1 - v / turn) * Math.sin(u * 19 + phase);
  k.grid("cloth", k.low ? 8 : 14, k.low ? 4 : 7, (u, v) => {
    const s = v * (fall + d), px = x + (u - 0.5) * w * (1 + 0.05 * Math.max(0, 1 - v / turn));
    return s < fall
      ? [px, h + 0.006 - fall + s + 0.012 * Math.sin(u * 7 + phase) * (1 - s / fall), z + 0.014 + 0.016 * (1 + ripple(u, v))]
      : [px, h + 0.007, z + 0.014 - (s - fall)];
  }, tint, (u, v) => 0.92 + 0.15 * ripple(u, v), [w * 5, (fall + d) * 5]);
}

function basket(k: Kit, x: number, y: number, z: number, r: number, h: number, tint: V3 = RATTAN): void {
  k.shadow(x, y, z, r * 3, r * 3, 0.5);
  k.lathe("weave", x, y, z, [[r * 0.8, 0], [r * 0.98, h * 0.5], [r, h], [r * 0.92, h], [r * 0.86, h * 0.45], [0, h * 0.42]], 12, tint);
}

/** Leafy stems rising from (x, y, z). */
function branch(k: Kit, x: number, y: number, z: number, h: number, stems: number, leaf: V3 = LEAF): void {
  for (let i = 0; i < stems; i++) {
    const a = k.rnd() * 6.28, lean = h * (0.14 + k.rnd() * 0.3), tall = h * (0.7 + k.rnd() * 0.3), c = Math.cos(a), s = Math.sin(a);
    const on = (v: number): V3 => [x + c * lean * v * v, y + tall * v, z + s * lean * v * v];
    k.tube("plain", 3, 2, (v) => [...on(v), 0.005 * (1.3 - v), 0.005 * (1.3 - v)] as const, hex(0x5a4a32));
    const leaves = k.low ? 6 : 11;
    for (let j = 0; j < leaves; j++) {
      const q = on(0.3 + (0.7 * (j + 1)) / leaves), b = a + j * 2.4, size = h * (0.1 + k.rnd() * 0.05), bx = Math.cos(b), bz = Math.sin(b);
      k.grid("cloth", 2, 1, (u, v) => {
        const wide = (v - 0.5) * size * 0.55 * Math.sin(0.35 + u * 2.6);
        return [q[0] + bx * size * u - bz * wide, q[1] + size * 0.4 * Math.sin(u * 2.4), q[2] + bz * size * u + bx * wide];
      }, mul(leaf, 0.75 + k.rnd() * 0.5));
    }
  }
}

const VASE: Profile = [[0.32, 0], [0.5, 0.25], [0.47, 0.5], [0.2, 0.78], [0.15, 0.94], [0.2, 1], [0.13, 1], [0.1, 0.8]];
const BOTTLE: Profile = [[0.36, 0], [0.4, 0.06], [0.4, 0.56], [0.13, 0.76], [0.12, 0.98], [0.16, 1], [0, 1]];
const JAR: Profile = [[0.42, 0], [0.5, 0.1], [0.5, 0.78], [0.4, 0.9], [0.42, 1], [0.34, 1], [0.32, 0.8]];
const scaled = (shape: Profile, h: number, wide = h): Profile => shape.map(([r, y]) => [r * wide, y * h] as const);

function track(k: Kit, level: Level): void {
  for (const [x, z] of HEADS[level]) {
    k.box("plain", x - 0.45, x + 0.45, H - 0.04, H - 0.005, z - 0.014, z + 0.014, k.look.metal, "t");
    for (const s of [-0.3, 0.3]) {
      k.lathe("plain", x + s, 2.98, z, [[0.045, 0], [0.045, 0.17], [0.012, 0.18], [0.012, 0.35]], 8, k.look.metal);
      k.lathe("plain", x + s, 2.975, z, [[0, 0], [0.04, 0.001]], 8, GLOW, false);
    }
  }
}

/** Floor, ceiling, walls, both end walls with their full-height openings, and the light the floor reflects. */
function shell(k: Kit): void {
  const { look, low } = k, across = low ? 12 : 16, along = low ? 16 : 26;
  plane(k, "floor", [-SIDE, 0, L], [SIDE * 2, 0, 0], [0, 0, -L], across, along, look.floor);
  plane(k, "plain", [-SIDE, H, 0], [SIDE * 2, 0, 0], [0, 0, L], across, along, look.ceiling);
  plane(k, "plain", [-SIDE, 0, L], [0, 0, -L], [0, H, 0], along, 6, look.wall, 0.7);
  plane(k, "plain", [SIDE, 0, 0], [0, 0, L], [0, H, 0], along, 6, look.wall, 0.7);
  for (const s of [-1, 1]) {
    const x0 = s < 0 ? -SIDE : AISLE, x1 = x0 + BACK, mid = (x0 + x1) / 2;
    plane(k, "plain", [x0, 0, WALL], [BACK, 0, 0], [0, H, 0], 8, 6, look.wall, 0.7);
    plane(k, "plain", [x1, 0, L - WALL], [-BACK, 0, 0], [0, H, 0], 8, 6, look.wall, 0.7);
    // The escalator side of each end wall, then the timber lining of the opening.
    plane(k, "plain", [x1, 0, 0], [-BACK, 0, 0], [0, H, 0], 4, 4, look.wall, 0.7);
    plane(k, "plain", [x0, 0, L], [BACK, 0, 0], [0, H, 0], 4, 4, look.wall, 0.7);
    const j0 = s < 0 ? -AISLE - 0.09 : AISLE, j1 = j0 + 0.09;
    for (const z of [0, L - WALL - 0.03]) k.box("wood", j0, j1, 0, H, z, z + WALL + 0.03, look.wood, "bt", 0.75, 1);
    for (const z of [WALL + 0.12, L - WALL - 0.12]) k.shadow(mid, 0, z, BACK, 0.5, 0.35);
    // Long soft gleams of the ceiling strips.
    k.shadow(s * 1.2, 0, L / 2, 0.9, L - 0.6, 0.16, [1, 0.88, 0.68]);
  }
}

/** Runs fn with local z 0 on the aisle's edge facing it, x along it, and the outer wall at z -BACK. */
const beside = (k: Kit, side: -1 | 1, z0: number, z1: number, fn: (w: number) => void): void =>
  k.at(side * AISLE, 0, (z0 + z1) / 2, (-side * Math.PI) / 2, () => fn(z1 - z0));
/** The same against the outer wall. */
const onWall = (k: Kit, depth: number, fn: () => void, x = 0): void => k.at(x, 0, 0.02 + depth - BACK, 0, fn);
/** Runs fn on each inner end-wall face, x along it (4.7 m), z out into the hall. */
function ends(k: Kit, fn: (index: number) => void): void {
  [[-4.65, 0], [4.65, 0], [-4.65, 1], [4.65, 1]].forEach(([x, far], i) => k.at(x!, 0, far ? L - WALL : WALL, far ? Math.PI : 0, () => fn(i)));
}

// ---------------------------------------------------------------- 1F clothing

/** A garment hanging edge-on from a rail that runs along x at height y. */
function hung(k: Kit, x: number, y: number, z: number, len: number, tint: V3): void {
  const wide = 0.2 + k.rnd() * 0.02, sway = (k.rnd() - 0.5) * 0.03;
  k.tube("cloth", k.low ? 5 : 6, k.low ? 2 : 3, (v) => {
    const top = v > 0.99;
    return [x + sway * (1 - v), y - 0.05 - len * (1 - v), z, top ? 0.008 : 0.026 + 0.012 * (1 - v), top ? 0.06 : wide * (1.04 - v * 0.12)] as const;
  }, tint, 0.1, 3, [2, len * 4]);
  if (!k.low) k.tube("cloth", 4, 2, (v) => [x + sway * (1 - v) + 0.006, y - 0.12 - len * 0.72 * (1 - v), z + wide * (1.02 - 0.18 * v), 0.027, 0.045] as const, mul(tint, 0.94), 0.06, 2, [1, len * 3]);
  k.quad("plain", [x - 0.002, y - 0.06, z], [x + 0.002, y - 0.06, z], [x + 0.002, y + 0.012, z], [x - 0.002, y + 0.012, z], Z, k.look.metal);
}

/** Hangs a graded run of pieces between x0 and x1. */
function railOf(k: Kit, x0: number, x1: number, y: number, z: number, len: number, from: number, to: number, posts = false): void {
  k.box("plain", x0, x1, y, y + 0.022, z - 0.011, z + 0.011, k.look.metal, "");
  if (posts) for (const x of [x0, x1]) {
    k.box("plain", x - 0.012, x + 0.012, 0, y + 0.022, z - 0.012, z + 0.012, k.look.metal, "b");
    k.box("plain", x - 0.014, x + 0.014, 0, 0.025, z - 0.27, z + 0.27, k.look.metal, "b");
  }
  k.shadow((x0 + x1) / 2, 0, z, x1 - x0 + 0.2, 0.7, 0.45);
  for (let x = x0 + 0.07; x < x1 - 0.05; x += 0.118 + k.rnd() * 0.02) {
    // Pieces hang in short runs of one colour.
    const run = Math.floor((x - x0) / 0.36) * 0.36, t = from + ((to - from) * run) / (x1 - x0);
    hung(k, x, y, z, len * (0.94 + k.rnd() * 0.1), mul(ramp(t), 0.9 + k.rnd() * 0.18));
  }
}

/** A shirt or coat facing +z with its shoulders at y; `depth` is its fullness front to back. */
function jacket(k: Kit, x: number, y: number, z: number, len: number, tint: V3, depth: number, flare: number, inner?: V3): void {
  const heights = [-len, -len * 0.72, -len * 0.45, -len * 0.18, -0.02, 0.07], radii = [0.2 + flare, 0.19 + flare * 0.6, 0.182, 0.205, 0.19, 0.07];
  k.tube("cloth", k.low ? 10 : 18, k.low ? 4 : 8, (v) => [x, y + sample(heights, v), z, sample(radii, v), sample(radii, v) * depth] as const, tint, 0.045 + flare * 0.25, 7, [6, len * 6]);
  for (const s of [-1, 1]) {
    k.tube("cloth", k.low ? 6 : 8, k.low ? 2 : 4, (v) => {
      const r = sample([0.05, 0.053, 0.06, 0.068, 0.05], v);
      return [x + s * sample([0.285, 0.29, 0.265, 0.215, 0.15], v), y - 0.58 * (1 - v), z + 0.05 * (1 - v) * depth, r, r * Math.min(1, depth * 1.5)] as const;
    }, mul(tint, 0.95), 0.07, 3, [2, 4]);
  }
  if (!inner) return;
  k.grid("cloth", 2, k.low ? 4 : 7, (u, v) => {
    const b = 0.45 + v * 0.55, r = sample(radii, b), dx = (u - 0.5) * 2 * Math.min(r * 0.8, 0.008 + 0.06 * v);
    return [x + dx, y + sample(heights, b), z + r * depth * Math.sqrt(1 - (dx / r) ** 2) + 0.008];
  }, inner, () => 0.95, [1, 3]);
}

/** A dressed tailor's form. */
function form(k: Kit, x: number, y: number, z: number, yaw: number, coat: V3, under: V3, lower: V3, kind: "coat" | "skirt" | "trousers", scarf?: V3): void {
  k.at(x, y, z, yaw, () => {
    const shoulder = 1.42, len = kind === "coat" ? 0.86 : 0.62;
    k.shadow(0, 0, 0, 0.9, 0.8, 0.5);
    k.lathe("plain", 0, 0, 0, [[0.16, 0], [0.16, 0.012], [0.014, 0.02], [0.014, 0.75]], 16, k.look.metal);
    k.lathe("wood", 0, shoulder + 0.05, 0, [[0.062, 0], [0.058, 0.07], [0.03, 0.09], [0.022, 0.12], [0, 0.13]], 14, k.look.deep);
    if (kind === "skirt") {
      k.tube("cloth", k.low ? 14 : 24, k.low ? 3 : 6, (v) => [0, 0.32 + 0.6 * v, 0, sample([0.33, 0.29, 0.23, 0.17], v), sample([0.27, 0.23, 0.18, 0.13], v)] as const, lower, 0.07, 9, [8, 4]);
    } else for (const s of [-1, 1]) {
      k.tube("cloth", k.low ? 7 : 10, k.low ? 3 : 5, (v) => [s * sample([0.11, 0.1, 0.085], v), 0.1 + 0.78 * v, 0, sample([0.085, 0.08, 0.1], v), sample([0.09, 0.085, 0.115], v)] as const, lower, 0.04, 4, [3, 5]);
      k.cushion(s * 0.11, 0.012, 0.05, 0.1, 0.085, 0.26, STEEL, 0.5);
    }
    jacket(k, 0, shoulder, 0, len, coat, 0.66, kind === "coat" ? 0.06 : 0.015, under);
    if (scarf) {
      k.grid("cloth", k.low ? 10 : 14, k.low ? 4 : 6, (u, v) => {
        const a = -u * Math.PI * 2, b = v * Math.PI * 2, r = 0.095 + 0.036 * Math.cos(b) * (1 + 0.15 * Math.sin(a * 5));
        return [r * Math.cos(a), shoulder + 0.05 + 0.04 * Math.sin(b) + 0.018 * Math.sin(a * 2), r * Math.sin(a) + 0.01];
      }, scarf, (_, v) => 0.85 + 0.15 * Math.sin(v * 6.28), [5, 2]);
      k.tube("cloth", 8, 4, (v) => [0.05 + 0.02 * (1 - v), shoulder - 0.42 + 0.46 * v, 0.155 - 0.02 * v, 0.05, 0.016] as const, scarf, 0.08, 3, [2, 3]);
    }
  });
}

function tote(k: Kit, x: number, y: number, z: number, w: number, tint: V3): void {
  // y is the peg; the straps rise to it.
  const top = y - 0.24, h = w * 1.1;
  k.tube("cloth", k.low ? 8 : 12, 3, (v) => [x, top - h * (1 - v), z + 0.05, w * 0.5 * (0.94 + 0.06 * v), sample([0.05, 0.06, 0.04, 0.02], v)] as const, tint, 0.03, 4, [3, 2]);
  for (const s of [-1, 1]) k.quad("cloth", [x + s * w * 0.24 - 0.012, top, z + 0.05], [x + s * w * 0.24 + 0.012, top, z + 0.05], [x + s * 0.02 + 0.012, y, z + 0.03], [x + s * 0.02 - 0.012, y, z + 0.03], Z, mul(tint, 0.85));
}

function hat(k: Kit, x: number, y: number, z: number, tint: V3): void {
  k.lathe("weave", x, y, z, [[0.17, 0], [0.175, 0.006], [0.1, 0.022], [0.092, 0.08], [0.06, 0.11], [0, 0.115]], 12, tint);
  k.lathe("cloth", x, y + 0.022, z, [[0.102, 0], [0.098, 0.03]], 16, CHAR);
}

function shoes(k: Kit, x: number, y: number, z: number, tint: V3): void {
  for (const s of [-1, 1]) {
    k.cushion(x + s * 0.055, y + 0.012, z, 0.09, 0.075, 0.26, tint, 0.5);
    k.box("plain", x + s * 0.055 - 0.043, x + s * 0.055 + 0.043, y, y + 0.02, z - 0.13, z + 0.13, IVORY, "b");
  }
}

/** Folded shirts or knits, graded across the bays from `from` to `to`, with a few baskets of rolled socks. */
function foldedWall(k: Kit, w: number, from: number, to: number, thick: number): void {
  const bays = Math.round(w / 0.95);
  shelves(k, w, 2.46, 6, 0.4, k.look.wood, k.look.wood, (x, y, cw, room, level, bay) => {
    const t = from + ((to - from) * (bay + 0.5)) / bays;
    if ((bay * 5 + level * 3) % 17 === 4) {
      for (const s of [-1, 1]) {
        basket(k, x + s * cw * 0.25, y, -0.2, 0.15, 0.15);
        for (const e of [-1, 1]) k.cushion(x + s * cw * 0.25 + e * 0.06, y + 0.08, -0.2 + e * 0.01, 0.12, 0.1, 0.2, ramp(t + e * 0.06), 0.5);
      }
      return;
    }
    for (let i = -1; i <= 1; i++) stack(k, x + (i * cw) / 3.05, y, -0.025, 0.255, 0.33, Math.min(Math.floor((room - 0.05) / thick), 3 + k.pick(3)), thick, ramp(t + i * 0.03 + (level % 2) * 0.05), false);
  });
}

/** A front table of folded pieces in a neat block, with a throw spilling over the edge. */
function foldedTable(k: Kit, x: number, z: number, w: number, d: number, h: number, from: number, to: number, throwTint: V3): void {
  table(k, x, z, w, d, h, k.look.wood, true);
  const cols = Math.floor((w - 0.5) / 0.31), rows = Math.floor((d - 0.08) / 0.37);
  for (let c = 0; c < cols; c++) for (let r = 0; r < rows; r++) {
    const px = x - w / 2 + 0.22 + c * 0.31, pz = z + d / 2 - 0.05 - r * 0.38;
    if (!k.low) k.shadow(px, h, pz - 0.16, 0.36, 0.44, 0.4);
    stack(k, px, h, pz, 0.26, 0.32, 3 + ((c + r) % 2) + r, 0.03, ramp(from + ((to - from) * c) / cols));
  }
  drape(k, x + w / 2 - 0.22, h, z + d / 2, 0.34, d * 0.8, 0.4, throwTint);
  for (let i = 0; i < 4; i++) {
    const bx = x - w / 2 + 0.3 + (i * (w - 0.6)) / 3;
    if (i % 2) stack(k, bx, 0.225, z + d / 2 - 0.1, 0.34, 0.4, 5, 0.045, ramp(to - i * 0.06));
    else if (!k.low) basket(k, bx, 0.225, z, 0.17, 0.24);
  }
}

function plinth(k: Kit, x: number, z: number, w: number, d: number, h: number, tint: V3): void {
  k.shadow(x, 0, z, w + 0.35, d + 0.35, 0.5);
  k.box("wood", x - w / 2, x + w / 2, 0, h, z - d / 2, z + d / 2, tint, "b", 0.7, 1);
}

/** Upright battens, the back light showing between them. */
function battens(k: Kit, x: number, z: number, w: number, y1: number, wood: V3, gap = 0.12): void {
  k.quad("plain", [x - w / 2, 0, z - 0.05], [x + w / 2, 0, z - 0.05], [x + w / 2, y1, z - 0.05], [x - w / 2, y1, z - 0.05], Z, k.look.wall, [0.5, 0.5, 1.15, 1.15]);
  const step = k.low ? gap * 1.6 : gap;
  for (let px = x - w / 2 + 0.03; px < x + w / 2; px += step) k.box("wood", px - 0.02, px + 0.02, 0, y1, z - 0.05, z, wood, "btk", 0.7, 1.05);
}

function clothing(k: Kit): void {
  const { look, low } = k;
  // Linen sails over the aisle, glowing from the strips above them. Lowest point 2.86 m.
  for (let i = 0; i < 8; i++) {
    const z = 1.2 + i * 2.05, tone = i % 3 === 1 ? OAT : IVORY;
    k.grid("cloth", low ? 12 : 20, low ? 3 : 5, (u, v) => [(u - 0.5) * 4.3, 3.2 - 0.3 * Math.sin(u * Math.PI) + 0.022 * Math.sin(v * 9 + i) * Math.sin(u * 3.14), z + v * 1.4], tone,
      (u, v) => 0.86 + 0.16 * Math.sin(u * Math.PI) ** 2 + 0.05 * Math.sin(v * 9 + i + 1.2), [16, 5], false);
    for (const dz of [0, 1.4]) k.box("wood", -2.2, 2.2, 3.2, 3.23, z + dz - 0.015, z + dz + 0.015, look.wood, "");
  }
  for (const s of [-1, 1]) for (let z = 0.7; z < L; z += low ? 1.2 : 0.6) k.box("wood", s < 0 ? -SIDE : 2.5, s < 0 ? -2.5 : SIDE, 3.24, H, z - 0.02, z + 0.02, look.wood, "tlr", 0.95, 0.7);

  // West, from the first opening: shirts, tailoring, then the fitting rooms.
  beside(k, -1, 0.7, 6.1, (w) => {
    onWall(k, 0.42, () => foldedWall(k, w, 0, 0.62, 0.032));
    foldedTable(k, -1.35, -0.75, 2.1, 0.95, 0.76, 0, 0.3, INDIGO);
    foldedTable(k, 1.35, -0.75, 2.1, 0.95, 0.76, 0.35, 0.75, IVORY);
    foldedTable(k, 0, -2.55, 2.5, 0.95, 0.94, 0.6, 1, CLAY);
  });
  beside(k, -1, 6.3, 11.7, (w) => {
    battens(k, 0, 0.08 - BACK, w, 2.7, look.wood);
    railOf(k, -w / 2 + 0.1, w / 2 - 0.1, 2.1, 0.42 - BACK, 0.68, 0.05, 0.6);
    railOf(k, -w / 2 + 0.1, w / 2 - 0.1, 1.12, 0.42 - BACK, 0.78, 0.62, 1);
    railOf(k, -2.2, -0.2, 1.42, -2.5, 0.98, 0.3, 0.55, true);
    plinth(k, 1.05, -1, 2.3, 1.2, 0.14, look.deep);
    form(k, 0.35, 0.14, -0.9, 0.35, FLAX, IVORY, CHAR, "coat", RUST);
    form(k, 1.1, 0.14, -1.2, 0, NAVY, LINEN, OAT, "trousers");
    form(k, 1.8, 0.14, -0.85, -0.3, IVORY, MIST, MOSS, "skirt");
    table(k, -1.4, -0.75, 1.5, 0.75, 0.62, look.wood);
    for (let i = 0; i < 3; i++) hat(k, -1.9 + i * 0.48, 0.62, -0.72, [RATTAN, OAT, FLAX][i]!);
  });
  beside(k, -1, 11.9, 17.3, (w) => {
    // Curtained cubicles between oak posts, each curtain drawn a little differently.
    for (let i = 0; i < 4; i++) {
      const x = -w / 2 + ((i + 0.5) * w) / 4, tint = [LINEN, CLAY, OAT, MOSS][i]!, open = [0.78, 0.96, 0.62, 0.96][i]!, cw = (w / 4 - 0.12) * open, left = x - (w / 4 - 0.12) / 2;
      k.box("wood", x - w / 8 - 0.05, x - w / 8 + 0.05, 0, 2.5, 1 - BACK, 1.1 - BACK, look.wood, "b", 0.7, 1);
      k.quad("plain", [left, 0, 0.05 - BACK], [left + w / 4, 0, 0.05 - BACK], [left + w / 4, 2.5, 0.05 - BACK], [left, 2.5, 0.05 - BACK], Z, MIST, [0.6, 0.6, 1.1, 1.1]);
      k.grid("cloth", low ? 20 : 40, low ? 2 : 3, (u, v) => [left + u * cw, 0.04 + 2.36 * v, 1.05 - BACK + (0.055 - 0.02 * v) * Math.sin(u * 46 + v * 0.6)], tint, (u, v) => (0.86 + 0.24 * Math.sin(u * 46 + v * 0.6)) * (0.72 + 0.28 * Math.min(1, v * 4)), [cw * 6, 9]);
      k.shadow(x, 0, 1.15 - BACK, 1.3, 0.5, 0.45);
    }
    k.box("wood", -w / 2 - 0.05, w / 2 + 0.05, 2.4, 2.52, 1 - BACK, 1.1 - BACK, look.wood, "", 0.8, 1);
    k.box("wood", w / 2 - 0.05, w / 2 + 0.05, 0, 2.4, 1 - BACK, 1.1 - BACK, look.wood, "b", 0.7, 1);
    foldedTable(k, 1.2, -0.75, 2.1, 0.95, 0.76, 0.5, 0.95, OAT);
    // Shoe steps.
    for (let i = 0; i < 3; i++) {
      const y = 0.22 + i * 0.22, z = -0.45 - i * 0.36;
      k.box("wood", -2.4, -0.2, 0, y, z - 0.18, z + 0.18, look.wood, "bk", 0.55, 1);
      for (let j = 0; j < 5; j++) shoes(k, -2.14 + j * 0.42, y, z, [IVORY, CHAR, FLAX, NAVY, CLAY, OAT, MOSS][(j + i * 2) % 7]!);
    }
    k.shadow(-1.3, 0, -0.8, 2.6, 1.5, 0.5);
    k.box("cloth", -1.6, 1.6, 0.36, 0.46, -2.75, -2.25, LINEN, "b", 0.8, 1);
    plinth(k, 0, -2.5, 3.1, 0.42, 0.36, look.wood);
  });

  // East: dressed forms, the knit wall, then coats and bags.
  beside(k, 1, 0.7, 5, (w) => {
    battens(k, 0, 0.08 - BACK, w, 2.7, look.deep, 0.13);
    plinth(k, 0, -1.25, 3.7, 1.7, 0.14, look.wood);
    form(k, -1.35, 0.14, -0.95, 0.4, INDIGO, IVORY, LINEN, "trousers", IVORY);
    form(k, -0.4, 0.14, -1.45, 0.15, IVORY, OAT, FLAX, "skirt");
    form(k, 0.5, 0.14, -1.05, -0.15, CLAY, IVORY, NAVY, "coat");
    form(k, 1.4, 0.14, -1.5, -0.35, MOSS, IVORY, CHAR, "trousers", OAT);
    railOf(k, -1.9, 1.9, 1.62, 0.5 - BACK, 1, 0, 0.5);
    k.lathe("plain", 1.85, 0, -3.2, scaled(JAR, 0.5), 18, OAT);
    branch(k, 1.85, 0.4, -3.2, 1.7, low ? 4 : 7);
  });
  beside(k, 1, 5.2, 11.4, (w) => {
    onWall(k, 0.42, () => foldedWall(k, w, 0.25, 1, 0.046));
    foldedTable(k, -1.55, -0.8, 2.4, 1, 0.76, 0.7, 1, LINEN);
    // Round table: a pyramid of knits around a vase.
    k.shadow(1.5, 0, -1, 1.9, 1.7, 0.5);
    k.lathe("wood", 1.5, 0, -1, [[0.34, 0], [0.3, 0.05], [0.09, 0.1], [0.09, 0.68], [0.72, 0.7], [0.74, 0.74], [0, 0.74]], 28, look.wood);
    for (let i = 0; i < 7; i++) k.at(1.5, 0.74, -1, (i / 7) * Math.PI * 2, () => stack(k, 0, 0, 0.68, 0.25, 0.28, 3 + (i % 3), 0.045, ramp(0.1 + i * 0.12)));
    k.lathe("plain", 1.5, 0.74, -1, scaled(VASE, 0.34), 18, IVORY);
    branch(k, 1.5, 1.05, -1, 0.75, 5, hex(0xa9a06e));
    foldedTable(k, 0, -2.65, 2.6, 0.95, 0.94, 0, 0.45, RUST);
  });
  beside(k, 1, 11.6, 17.3, (w) => {
    battens(k, 0, 0.08 - BACK, w, 2.7, look.wood);
    railOf(k, -w / 2 + 0.1, 0.5, 1.72, 0.45 - BACK, 1.08, 0.4, 1);
    // Pegs with totes, hats above them on a ledge.
    k.box("wood", 0.7, w / 2 - 0.05, 1.86, 1.9, 0.09 - BACK, 0.42 - BACK, look.wood, "k", 0.8, 1);
    for (let i = 0; i < 5; i++) {
      tote(k, 0.92 + i * 0.42, 1.74, 0.1 - BACK, 0.34, [LINEN, INDIGO, FLAX, CHAR, CLAY][i]!);
      tote(k, 0.92 + i * 0.42, 1.02, 0.1 - BACK, 0.34, [MOSS, IVORY, RUST, OAT, NAVY][i]!);
      hat(k, 0.92 + i * 0.42, 1.9, 0.27 - BACK, [FLAX, RATTAN, OAT, RATTAN, FLAX][i]!);
    }
    railOf(k, -2.5, -0.5, 1.36, -0.75, 0.86, 0, 0.35, true);
    railOf(k, -2.5, -0.5, 1.5, -2.4, 1, 0.55, 0.9, true);
    plinth(k, 1.4, -1.05, 2, 1.3, 0.14, look.deep);
    form(k, 0.85, 0.14, -0.95, 0.25, CHAR, IVORY, MIST, "coat", CLAY);
    form(k, 1.85, 0.14, -1.1, -0.2, LINEN, CLAY, INDIGO, "skirt");
  });

  // Beside each opening: whole outfits face the hall under a ledge of baskets.
  ends(k, (e) => {
    k.box("wood", -2.05, 2.05, 0, 2.3, 0.004, 0.03, look.wood, "bk", 0.7, 1.05);
    k.box("wood", -2.05, 2.05, 2.3, 2.34, 0.004, 0.36, look.deep, "k", 0.8, 1);
    k.box("plain", -1.95, 1.95, 1.78, 1.8, 0.17, 0.19, look.metal, "");
    for (let i = 0; i < 4; i++) {
      const x = -1.5 + i, tint = RAMP[(i * 5 + e * 3) % RAMP.length]!;
      jacket(k, x, 1.62, 0.18, 0.66, tint, 0.42, 0.01, i % 2 ? RAMP[(i + e) % 4]! : undefined);
      k.box("plain", x - 0.003, x + 0.003, 1.68, 1.8, 0.177, 0.183, look.metal, "bt");
      if (i < 3) basket(k, x + 0.5, 2.34, 0.18, 0.15, 0.2);
      stack(k, x, 0.45, 0.42, 0.34, 0.36, 4 + ((i + e) % 3), 0.04, RAMP[(i * 3 + e) % RAMP.length]!);
    }
    k.box("wood", -2.05, 2.05, 0.41, 0.45, 0.03, 0.46, look.wood, "k", 0.75, 1);
    k.box("wood", -2.05, 2.05, 0, 0.41, 0.03, 0.4, look.deep, "bkt", 0.5, 0.75);
  });
}

// ---------------------------------------------------------------- 2F kitchen and living

function plate(k: Kit, x: number, y: number, z: number, r: number, tint: V3, seg = 16): void {
  k.lathe("plain", x, y, z, [[r * 0.6, 0], [r, 0.016], [r * 0.97, 0.021], [r * 0.62, 0.008], [0, 0.007]], seg, tint);
}
/** Nested pieces: only the rims show below the top one. */
function plates(k: Kit, x: number, y: number, z: number, r: number, count: number, tint: V3): void {
  const rims = Array.from({ length: count - 1 }, (_, i) => [[r * 0.9, i * 0.013], [r, i * 0.013 + 0.01]] as const).flat();
  k.lathe("plain", x, y, z, rims, 12, mul(tint, 0.8));
  plate(k, x, y + (count - 1) * 0.013, z, r, tint, 12);
}
function bowls(k: Kit, x: number, y: number, z: number, r: number, h: number, count: number, tint: V3): void {
  for (let i = 0; i < count - 1; i++) k.lathe("plain", x, y + i * 0.036, z, i ? [[r * 0.84, h * 0.5], [r, h]] : [[r * 0.42, 0], [r * 0.84, h * 0.5], [r, h]], 12, mul(tint, 0.8));
  bowl(k, x, y + (count - 1) * 0.036, z, r, h, tint, 12);
}
function bowl(k: Kit, x: number, y: number, z: number, r: number, h: number, tint: V3, seg = 14): void {
  k.lathe("plain", x, y, z, [[r * 0.42, 0], [r * 0.44, h * 0.1], [r * 0.86, h * 0.5], [r, h], [r * 0.94, h], [r * 0.7, h * 0.42], [0, h * 0.24]], seg, tint);
}
function cup(k: Kit, x: number, y: number, z: number, tint: V3, tea = false): void {
  k.lathe("plain", x, y, z, [[0.026, 0], [0.036, 0.02], [0.039, 0.075], [0.035, 0.075], [0.033, 0.055]], 9, tint);
  k.lathe("plain", x, y + 0.055, z, [[0.034, 0], [0, 0.0004]], 9, tea ? hex(0x8c6a2c) : mul(tint, 0.6));
}
function teapot(k: Kit, x: number, y: number, z: number, yaw: number, tint: V3): void {
  k.at(x, y, z, yaw, () => {
    k.lathe("plain", 0, 0, 0, [[0.05, 0], [0.09, 0.04], [0.092, 0.08], [0.05, 0.125], [0.048, 0.132], [0.012, 0.142], [0.015, 0.16], [0, 0.166]], 12, tint);
    k.tube("plain", 6, 3, (v) => [0.075 + 0.07 * v, 0.055 + 0.075 * v, 0, 0.02 - 0.01 * v, 0.018 - 0.008 * v] as const, tint);
    // A cane handle arched over the lid.
    k.grid("weave", detail(k, 5, 7), 3, (u, v) => {
      const a = Math.PI * (1 - u), b = -v * Math.PI * 2, r = 0.082 + 0.006 * Math.cos(b);
      return [Math.cos(a) * r, 0.105 + Math.sin(a) * (r + 0.03), 0.006 * Math.sin(b)];
    }, RATTAN, () => 1, [3, 1]);
  });
}
function detail(k: Kit, few: number, many: number): number { return k.low ? few : many; }

/** Dry goods seen through glass, with a cork or steel lid. */
function jar(k: Kit, x: number, y: number, z: number, r: number, h: number, contents: V3): void {
  k.lathe("plain", x, y, z, [[r * 0.92, 0.006], [r * 0.92, h * 0.7], [0, h * 0.74]], 10, contents);
  k.lathe("wood", x, y + h * 0.9, z, [[r * 0.84, 0], [r * 0.84, h * 0.12], [0, h * 0.12]], 10, k.look.wood);
  k.lathe("veil", x, y, z, [[r, 0], [r, h * 0.84], [r * 0.82, h * 0.92]], 10, [0.9, 0.97, 0.95], true, 0.2);
}

function pan(k: Kit, x: number, y: number, z: number, r: number, h: number, tint: V3): void {
  k.lathe("plain", x, y, z, [[r * 0.94, 0], [r, h * 0.2], [r, h], [r * 0.95, h], [r * 0.93, h * 0.15], [0, h * 0.12]], 16, tint);
  k.box("plain", x + r, x + r + 0.19, y + h * 0.72, y + h * 0.72 + 0.014, z - 0.012, z + 0.012, STEEL, "");
}

/** A lit paper lantern with ribs; its middle is at y. */
function lantern(k: Kit, x: number, y: number, z: number, r: number, squash = 0.8): void {
  const ribs = detail(k, 6, 12);
  k.grid("plain", detail(k, 12, 20), ribs, (u, v) => {
    const t = -u * Math.PI * 2, f = (v - 0.5) * Math.PI * 0.9;
    return [x + r * Math.cos(f) * Math.cos(t), y + r * squash * Math.sin(f), z + r * Math.cos(f) * Math.sin(t)];
  }, [1.2, 1.02, 0.74], (_, v) => (Math.round(v * ribs) % 2 ? 0.86 : 1) * (0.72 + 0.34 * Math.sin(v * Math.PI)), [1, 1], false);
}
function pendant(k: Kit, x: number, y: number, z: number, r: number): void {
  lantern(k, x, y, z, r);
  k.box("plain", x - 0.004, x + 0.004, y + r * 0.78, H, z - 0.004, z + 0.004, STEEL, "bt");
}

function chair(k: Kit, x: number, z: number, yaw: number, pad: V3): void {
  k.at(x, 0, z, yaw, () => {
    const wood = k.look.wood;
    k.shadow(0, 0, 0, 0.7, 0.7, 0.45);
    for (const s of [-1, 1]) {
      k.box("wood", s * 0.2 - 0.016, s * 0.2 + 0.016, 0, 0.43, 0.17, 0.2, wood, "bt", 0.6, 0.9);
      k.box("wood", s * 0.2 - 0.016, s * 0.2 + 0.016, 0, 0.8, -0.21, -0.18, wood, "b", 0.6, 1);
    }
    k.box("wood", -0.22, 0.22, 0.42, 0.45, -0.21, 0.21, wood, "", 0.7, 1);
    k.cushion(0, 0.45, 0.01, 0.4, 0.045, 0.38, pad, 0.5);
    // Bent back rail.
    for (const [y0, y1] of [[0.69, 0.79], [0.57, 0.6]] as const) for (const face of [-1, 1]) {
      k.grid("wood", detail(k, 3, 6), 1, (u, v) => [face * (u - 0.5) * 0.44, y0 + (y1 - y0) * v, -0.2 - 0.05 * Math.sin(u * Math.PI) + face * 0.01], wood, () => 1, [0.3, 0.7]);
    }
  });
}

/** One place at the table, the diner at +z. */
function setting(k: Kit, x: number, y: number, z: number, yaw: number, i: number): void {
  k.at(x, y, z, yaw, () => {
    const glaze = POTS[i % 3]!;
    k.box("weave", -0.23, 0.23, 0.001, 0.005, -0.16, 0.16, FLAX, "b");
    k.shadow(0, 0.004, 0, 0.36, 0.34, 0.4);
    plate(k, 0, 0.006, 0, 0.135, GLAZE, 18);
    plate(k, 0, 0.016, 0, 0.1, glaze, 14);
    bowl(k, 0, 0.026, 0, 0.062, 0.055, POTS[(i + 3) % POTS.length]!);
    folded(k, -0.19, 0.005, 0.1, 0.075, 0.2, 0.012, i % 2 ? RUST : MOSS);
    for (const s of [0, 1]) k.box("wood", -0.11 + s * 0.012, -0.104 + s * 0.012, 0.012, 0.018, 0.145, 0.153, k.look.deep, "b");
    k.box("wood", -0.11, 0.12, 0.012, 0.018, 0.147, 0.153, k.look.deep, "b");
    cup(k, 0.18, 0.005, -0.11, POTS[(i + 1) % POTS.length]!, true);
  });
}

/** Dense ceramics: every cell holds one kind of thing in one family of glazes. */
function crockery(k: Kit, x: number, y: number, w: number, room: number, kind: number): void {
  const tint = POTS[kind % POTS.length]!, z = -0.2;
  const shift = (): V3 => mul(tint, 0.86 + k.rnd() * 0.24);
  // At the back of a bay the band of glaze and the outline outlast individual rims.
  if (k.low) {
    for (const sign of [-1, 0, 1]) {
      const r = Math.min(.115, w * .14), h = room * (.38 + .15 * ((kind + sign + 1) % 3));
      k.lathe("plain", x + sign * w * .31, y, z, kind % 2
        ? [[r * .55, 0], [r, h * .75], [r, h], [0, h * .8]]
        : [[r * .65, 0], [r * .84, h * .55], [r * .45, h], [0, h]], 8, shift());
    }
    return;
  }
  if (kind % 6 === 0) for (let i = 0; i < 3; i++) bowls(k, x + (i - 1) * w * 0.31, y, z, 0.105, 0.075, detail(k, 2, 4), shift());
  else if (kind % 6 === 1) for (let i = 0; i < 3; i++) plates(k, x + (i - 1) * w * 0.32, y, z, 0.13, detail(k, 3, 5), shift());
  else if (kind % 6 === 2) for (let i = 0; i < 3; i++) teapot(k, x + (i - 1) * w * 0.3, y, z, 0.5 - i * 0.3, shift());
  else if (kind % 6 === 3) for (let i = 0; i < detail(k, 4, 6); i++) cup(k, x + (i - detail(k, 1.5, 2.5)) * w * detail(k, 0.22, 0.155), y, z + (i % 2 ? 0.08 : -0.04), shift());
  else if (kind % 6 === 4) for (let i = 0; i < 4; i++) k.lathe("plain", x + (i - 1.5) * w * 0.24, y, z, scaled(i % 2 ? VASE : BOTTLE, room * (0.62 + k.rnd() * 0.3), 0.24), 12, shift());
  else for (let i = 0; i < 4; i++) plateUpright(k, x + (i - 1.5) * w * 0.22, y, z, 0.125, shift());
}
/** A plate leaning back on a shelf, its face to the room. */
function plateUpright(k: Kit, x: number, y: number, z: number, r: number, tint: V3): void {
  k.front(() => k.at(x, y + r, z - 0.02, 0, () => k.lathe("plain", 0, 0, 0, [[r, 0], [r * 0.97, 0.008], [r * 0.64, -0.004], [r * 0.6, -0.005], [0, -0.005]], 14, tint), Math.PI / 2 - 0.2), false);
}

function pantry(k: Kit, x: number, y: number, w: number, room: number, kind: number): void {
  const goods = [hex(0xe0c48e), hex(0x6a3d24), hex(0xb9683a), hex(0xefe2c4), hex(0x7d8a4e), hex(0x3b2a20)];
  if (k.low) {
    for (const i of [-1, 0, 1]) {
      const r = w * .115, h = room * (i ? .6 : .78);
      k.lathe("plain", x + i * w * .3, y, -.18, [[r, 0], [r, h], [r * .75, h * 1.1], [0, h * 1.1]], 8, goods[(i + kind + 1) % goods.length]!);
    }
    return;
  }
  if (kind % 4 === 3) { for (const s of [-1, 1]) basket(k, x + s * w * 0.25, y, -0.2, 0.17, room * 0.62); return; }
  if (kind % 4 === 2) { for (let i = 0; i < 5; i++) k.lathe("plain", x + (i - 2) * w * 0.18, y, -0.18, scaled(BOTTLE, room * 0.82, 0.17), 10, [PINE, hex(0xa8742c), CHAR][i % 3]!); return; }
  const count = kind % 4 ? 4 : 5;
  for (let i = 0; i < count; i++) jar(k, x + ((i + 0.5) / count - 0.5) * w * 0.96, y, -0.18, w / count / 2.4, room * (0.62 + (i % 3) * 0.12), goods[(i + kind) % goods.length]!);
}

function linens(k: Kit, x: number, y: number, w: number, room: number, kind: number, t: number): void {
  if (kind % 5 === 2) for (let i = 0; i < 7; i++) {
    // Rolled towels, ends to the room.
    const r = 0.062, row = i < 4 ? 0 : 1, px = x + (i - (row ? 5 : 1.5)) * 0.135, tint = ramp(t + i * 0.02);
    k.at(px, y + r + row * 0.112, -0.36, 0, () => k.lathe("cloth", 0, 0, 0, [[r, 0], [r, 0.32], [r * 0.5, 0.325], [r * 0.45, 0.315], [0, 0.32]], 9, tint), Math.PI / 2);
  }
  else if (kind % 5 === 4) for (const s of [-1, 1]) k.cushion(x + s * w * 0.24, y, -0.2, 0.4, Math.min(room, 0.36), 0.16, ramp(t + s * 0.1));
  else for (const s of [-1, 1]) stack(k, x + s * w * 0.245, y, -0.03, 0.37, 0.34, Math.min(5, Math.floor((room - 0.03) / 0.055)), 0.055, ramp(t + s * 0.04), false);
}

function kitchen(k: Kit, w: number): void {
  const { look } = k, back = 0.02 - BACK, z1 = back + 0.62;
  // Glazed hand-cut tiles, each its own green.
  const size = detail(k, 0.2, 0.1), cols = Math.floor(w / size), rows = Math.floor(0.6 / size + 0.001);
  k.quad("plain", [-w / 2, 0.9, back], [w / 2, 0.9, back], [w / 2, 1.52, back], [-w / 2, 1.52, back], Z, hex(0xcabfa9), [0.8, 0.8, 1, 1]);
  for (let c = 0; c < cols; c++) for (let r = 0; r < rows; r++) {
    const x0 = -w / 2 + c * size, y0 = 0.91 + r * size, e = size - 0.006;
    k.quad("plain", [x0, y0, back + 0.006], [x0 + e, y0, back + 0.006], [x0 + e, y0 + e, back + 0.006], [x0, y0 + e, back + 0.006], Z, mul(mix(PINE, CELADON, 0.25 + k.rnd() * 0.4), 1.15), [0.82, 0.88, 1.22, 1.12]);
  }
  // Cabinets, a stone top, sink and hob.
  k.shadow(0, 0, z1, w, 0.6, 0.5);
  k.box("wood", -w / 2, w / 2, 0, 0.09, back, z1 - 0.06, look.deep, "bkt", 0.4, 0.5);
  const doors = Math.round(w / 0.6);
  for (let i = 0; i < doors; i++) {
    const x0 = -w / 2 + (i * w) / doors, x1 = x0 + w / doors - 0.006;
    k.box("wood", x0, x1, 0.09, 0.85, back, z1, look.wood, "bkt", 0.65, 0.95);
    k.box("plain", x0 + 0.16, x1 - 0.16, 0.76, 0.775, z1, z1 + 0.02, COPPER, "k");
  }
  k.box("plain", -w / 2, w / 2, 0.85, 0.9, back, z1 + 0.02, hex(0xd9cfbd), "k", 0.8, 1);
  k.quad("plain", [-1.9, 0.902, z1 - 0.1], [-1.2, 0.902, z1 - 0.1], [-1.2, 0.902, back + 0.14], [-1.9, 0.902, back + 0.14], Y, hex(0x8f8a80), [0.75, 0.5, 0.4, 0.6]);
  k.tube("plain", 6, 6, (v) => [-1.55, 0.9 + 0.3 * Math.sin(v * 2.2), back + 0.1 + 0.17 * v * v, 0.012, 0.012] as const, COPPER);
  k.box("plain", 0.9, 1.6, 0.9, 0.912, back + 0.1, z1 - 0.06, BLACK, "b", 1.6, 2.4);
  pan(k, 1.08, 0.914, back + 0.35, 0.12, 0.13, COPPER);
  k.lathe("plain", 1.42, 0.914, back + 0.35, [[0.11, 0], [0.135, 0.04], [0.135, 0.13], [0.12, 0.15], [0.02, 0.18], [0.025, 0.2], [0, 0.205]], 18, RUST);
  for (let i = 0; i < 6; i++) jar(k, -0.75 + i * 0.16, 0.9, back + 0.16, 0.06, 0.16 + (i % 3) * 0.05, [hex(0xe0c48e), hex(0x6a3d24), hex(0xefe2c4)][i % 3]!);
  for (let i = 0; i < 3; i++) k.at(2.15 + i * 0.17, 0.9, back + 0.1 + i * 0.02, 0, () => k.box("wood", -0.13, 0.13, 0, 0.42 - i * 0.07, 0, 0.022, i % 2 ? look.deep : hex(0xd0a46c), "bk", 0.85, 1.05), -0.12);
  // Two open shelves and a row of hanging tools above the tiles.
  for (const [i, y] of [1.6, 2.05].entries()) {
    k.box("wood", -w / 2, w / 2, y, y + 0.04, back, back + 0.3, look.wood, "k", 0.75, 1);
    k.quad("plain", [-w / 2, y - 0.003, back + 0.27], [w / 2, y - 0.003, back + 0.27], [w / 2, y - 0.003, back + 0.24], [-w / 2, y - 0.003, back + 0.24], DOWN, GLOW, FULL, NO_UV, false);
    for (let c = 0; c < 6; c++) k.at(-w / 2 + ((c + 0.5) * w) / 6, y + 0.04, back + 0.34, 0, () => k.front(() => crockery(k, 0, 0, w / 6 - 0.1, 0.36, c * 5 + i * 3 + 1)));
  }

  // The island, laid out for cooking under a rack of copper.
  const iz = -1.05, iw = 3.6, ih = 0.9;
  k.shadow(0, 0, iz, iw + 0.5, 1.5, 0.55);
  k.box("wood", -iw / 2 + 0.06, iw / 2 - 0.06, 0, ih - 0.05, iz - 0.4, iz + 0.36, look.deep, "bt", 0.55, 0.9);
  for (let x = -iw / 2 + 0.08; x < iw / 2 - 0.08; x += detail(k, 0.16, 0.08)) k.box("wood", x, x + 0.045, 0.06, ih - 0.05, iz + 0.36, iz + 0.38, look.wood, "bkt", 0.6, 1);
  k.box("wood", -iw / 2, iw / 2, ih - 0.05, ih, iz - 0.48, iz + 0.48, hex(0xd0a46c), "", 0.7, 1);
  drape(k, -1.35, ih, iz + 0.48, 0.42, 0.55, 0.36, IVORY);
  k.box("wood", -0.85, -0.25, ih, ih + 0.03, iz - 0.1, iz + 0.28, look.wood, "b");
  for (let i = 0; i < 3; i++) k.cushion(-0.72 + i * 0.17, ih + 0.03, iz + 0.08, 0.14, 0.09, 0.27, hex(0xb9793a), 0.5);
  bowl(k, 0.15, ih, iz + 0.12, 0.19, 0.11, CELADON, 24);
  for (let i = 0; i < 7; i++) k.lathe("plain", 0.15 + 0.1 * Math.cos(i * 1.05) * (i ? 1 : 0), ih + 0.07 + (i ? 0 : 0.05), iz + 0.12 + 0.1 * Math.sin(i * 1.05) * (i ? 1 : 0), [[0.012, 0], [0.042, 0.022], [0.043, 0.05], [0.014, 0.072], [0, 0.066]], 10, [hex(0xd9912f), hex(0xb8412a), hex(0xc9a53a)][i % 3]!);
  plates(k, 0.65, ih, iz + 0.15, 0.14, 6, GLAZE);
  bowls(k, 0.98, ih, iz + 0.1, 0.1, 0.075, 4, POTS[4]!);
  teapot(k, 1.32, ih, iz + 0.14, 0.4, hex(0x38403f));
  k.lathe("plain", 1.58, ih, iz - 0.15, scaled(VASE, 0.28), 16, GLAZE);
  branch(k, 1.58, ih + 0.25, iz - 0.15, 0.55, 5);
  k.box("wood", -1.5, 1.5, 2.36, 2.4, iz - 0.18, iz - 0.14, look.deep, "");
  k.box("wood", -1.5, 1.5, 2.36, 2.4, iz + 0.14, iz + 0.18, look.deep, "");
  for (const x of [-1.4, 1.4]) k.box("plain", x - 0.008, x + 0.008, 2.4, H, iz - 0.008, iz + 0.008, STEEL, "bt");
  for (let i = 0; i < 8; i++) {
    const x = -1.3 + i * 0.37, r = 0.1 + (i % 3) * 0.022, z = iz + (i % 2 ? 0.16 : -0.16);
    k.box("plain", x - 0.008, x + 0.008, 2.14, 2.37, z - 0.004, z + 0.004, STEEL, "t");
    k.at(x, 2.14 - r, z, 0, () => k.lathe("plain", 0, 0, 0, [[0, -0.035], [r, -0.03], [r, 0.03], [r * 0.95, 0.03], [r * 0.93, -0.02], [0, -0.022]], 14, i % 4 === 3 ? CHAR : COPPER), Math.PI / 2);
  }
}

function dining(k: Kit, w: number): void {
  const z = -1.75, h = 0.73, tw = 3.1;
  k.box("cloth", -2.15, 2.15, 0, 0.012, z - 1.45, z + 1.45, MOSS, "b");
  k.box("cloth", -2.05, 2.05, 0.012, 0.014, z - 1.35, z + 1.35, mul(MOSS, 0.72), "b");
  table(k, 0, z, tw, 0.98, h, k.look.wood);
  // A linen runner that falls over both ends of the table.
  k.grid("cloth", detail(k, 14, 30), 3, (u, v) => {
    const s = (u - 0.5) * (tw + 0.6), over = Math.max(0, Math.abs(s) - tw / 2 - 0.01);
    return [Math.sign(s) * Math.min(Math.abs(s), tw / 2 + 0.012), h + 0.006 - over, z + 0.15 - v * 0.3];
  }, IVORY, (u) => 0.94 + 0.05 * Math.sin(u * 60), [18, 1.5]);
  for (let i = 0; i < 3; i++) {
    const x = (i - 1) * 0.98;
    setting(k, x, h, z + 0.31, 0, i);
    setting(k, x, h, z - 0.31, Math.PI, i + 2);
    chair(k, x, z + 0.78, Math.PI, [IVORY, CLAY, IVORY][i]!);
    chair(k, x, z - 0.8, 0, [CLAY, IVORY, CLAY][i]!);
    pendant(k, (i - 1) * 1.2, 2.02, z, i === 1 ? 0.34 : 0.27);
  }
  k.lathe("plain", 0.48, h + 0.01, z, scaled(VASE, 0.26), 18, hex(0x5f6f74));
  branch(k, 0.48, h + 0.24, z, 0.5, 6);
  teapot(k, -0.48, h + 0.01, z, -0.4, RUST);
  // Sideboard under a limewashed clay wall with trays.
  const back = 0.02 - BACK;
  k.quad("plain", [-w / 2, 0, back], [w / 2, 0, back], [w / 2, H, back], [-w / 2, H, back], Z, CLAY, [0.65, 0.65, 1.15, 1.15]);
  k.shadow(0, 0, back + 0.4, 4.2, 0.9, 0.5);
  k.box("wood", -1.95, 1.95, 0.16, 0.8, back, back + 0.44, k.look.deep, "k", 0.6, 1);
  for (let i = 0; i < 5; i++) k.box("wood", -1.92 + i * 0.774, -1.18 + i * 0.774, 0.19, 0.77, back + 0.44, back + 0.455, k.look.wood, "bk", 0.75, 1);
  for (const x of [-1.7, 1.7]) k.box("wood", x - 0.03, x + 0.03, 0, 0.16, back + 0.05, back + 0.4, k.look.deep, "bt", 0.5, 0.6);
  k.front(() => { for (let i = 0; i < 6; i++) k.lathe("plain", -1.6 + i * 0.6, 0.8, back + 0.22, scaled([VASE, JAR, BOTTLE][i % 3]!, 0.22 + ((i * 7) % 5) * 0.06, 0.24), 16, POTS[i]!); });
  branch(k, -1.6, 1, back + 0.22, 0.9, detail(k, 3, 6));
  for (let i = 0; i < 7; i++) {
    const r = [0.2, 0.27, 0.17, 0.3, 0.2, 0.25, 0.16][i]!;
    k.at(-1.8 + i * 0.6, 1.95 + (i % 2 ? 0.16 : -0.1), back + 0.02, 0, () => k.lathe(i % 3 ? "weave" : "wood", 0, 0, 0, [[r, 0], [r, 0.04], [r * 0.95, 0.04], [r * 0.92, 0.012], [0, 0.012]], 16, i % 3 ? RATTAN : k.look.wood), Math.PI / 2);
  }
}

function living(k: Kit, w: number): void {
  const back = 0.02 - BACK, { look } = k;
  k.quad("plain", [-w / 2, 0, back], [w / 2, 0, back], [w / 2, H, back], [-w / 2, H, back], Z, hex(0x6d735a), [0.65, 0.65, 1.2, 1.2]);
  k.box("cloth", -2.1, 2.1, 0, 0.016, -3.6, -0.55, OAT, "b");
  for (let i = 0; i < 5; i++) k.box("cloth", -2.02, 2.02, 0.016, 0.018, -3.35 + i * 0.62, -3.28 + i * 0.62, i % 2 ? RUST : CHAR, "b");
  // Sofa facing the aisle.
  const sz = -3.35;
  k.shadow(0, 0.016, sz, 2.9, 1.3, 0.6);
  k.box("wood", -1.22, 1.22, 0.1, 0.19, sz - 0.42, sz + 0.42, look.wood, "", 0.55, 0.9);
  for (const x of [-1.12, 1.12]) for (const dz of [-0.36, 0.36]) k.box("wood", x - 0.03, x + 0.03, 0.016, 0.1, sz + dz - 0.03, sz + dz + 0.03, look.wood, "bt", 0.5, 0.6);
  for (let i = -1; i <= 1; i++) {
    k.cushion(i * 0.72, 0.19, sz + 0.06, 0.72, 0.25, 0.8, LINEN);
    k.cushion(i * 0.72, 0.4, sz - 0.3, 0.7, 0.46, 0.24, LINEN);
  }
  for (const s of [-1, 1]) k.cushion(s * 1.17, 0.19, sz, 0.2, 0.45, 0.88, mul(LINEN, 0.94));
  for (const [x, tint] of [[-0.85, RUST], [-0.45, OAT], [0.55, PINE], [0.88, CLAY]] as const) k.at(x, 0.42, sz + 0.02, x * -0.25, () => k.cushion(0, 0, 0, 0.42, 0.4, 0.15, tint), -0.22);
  k.at(0.1, 0, 0, 0, () => drape(k, 0, 0.445, sz + 0.47, 0.46, 0.5, 0.3, INDIGO));
  // Low round tables laid for tea.
  for (const [x, z, r, h] of [[-0.35, -1.75, 0.46, 0.36], [0.4, -1.45, 0.32, 0.46]] as const) {
    k.shadow(x, 0.016, z, r * 2.6, r * 2.6, 0.5);
    k.lathe("wood", x, 0.016, z, [[r * 0.5, 0], [r * 0.34, h * 0.5], [r * 0.5, h - 0.04], [r, h - 0.035], [r, h], [0, h]], 26, r > 0.4 ? look.deep : look.wood);
  }
  teapot(k, -0.45, 0.376, -1.8, 0.7, CELADON);
  for (let i = 0; i < 3; i++) cup(k, -0.2 + i * 0.1, 0.376, -1.62 - i * 0.1, POTS[i]!, true);
  k.lathe("plain", 0.4, 0.476, -1.45, scaled(VASE, 0.2), 16, RUST);
  branch(k, 0.4, 0.65, -1.45, 0.4, 4, hex(0xa9a06e));
  // Lounge chair and baskets of throws nearer the aisle.
  k.at(-1.75, 0, -1.5, 1.05, () => {
    k.shadow(0, 0.016, 0, 1, 1, 0.5);
    for (const s of [-1, 1]) {
      k.box("wood", s * 0.34 - 0.02, s * 0.34 + 0.02, 0.016, 0.56, 0.28, 0.32, look.wood, "bt", 0.6, 1);
      k.box("wood", s * 0.34 - 0.02, s * 0.34 + 0.02, 0.016, 0.56, -0.34, -0.3, look.wood, "bt", 0.6, 1);
      k.box("wood", s * 0.34 - 0.035, s * 0.34 + 0.035, 0.56, 0.59, -0.36, 0.36, look.wood, "");
    }
    k.cushion(0, 0.26, 0.02, 0.62, 0.17, 0.62, MOSS);
    k.at(0, 0.38, -0.26, 0, () => k.cushion(0, 0, 0, 0.6, 0.52, 0.15, MOSS), -0.25);
  });
  basket(k, 1.75, 0, -1.1, 0.25, 0.4);
  for (let i = 0; i < 4; i++) k.cushion(1.75 + (i % 2 ? 0.1 : -0.1), 0.24, -1.1 + (i < 2 ? 0.1 : -0.1), 0.19, 0.28, 0.19, [IVORY, RUST, MIST, OAT][i]!, 0.5);
  basket(k, 1.95, 0, -2.2, 0.3, 0.42, FLAX);
  branch(k, 1.95, 0.2, -2.2, 1.75, detail(k, 5, 9), PINE);
  // The floor lantern stands where its lamp is: world x -6.1, z 12.7.
  lantern(k, 1.9, 1.45, AISLE - 6.1, 0.28, 1.25);
  k.lathe("wood", 1.9, 0, AISLE - 6.1, [[0.17, 0], [0.17, 0.03], [0.014, 0.04], [0.014, 1.12]], 16, look.deep);
  // Ledges of small things over the sofa.
  for (const [i, y] of [1.35, 1.85].entries()) {
    k.box("wood", -2.3, 1.3, y, y + 0.035, back, back + 0.26, look.wood, "k", 0.75, 1);
    for (let j = 0; j < 9; j++) {
      const x = -2.1 + j * 0.4;
      if ((i + j) % 3 === 0) stack(k, x, y + 0.035, back + 0.24, 0.24, 0.2, 4, 0.026, ramp(j / 9));
      else if ((i + j) % 3 === 1) k.lathe("plain", x, y + 0.035, back + 0.14, scaled(j % 2 ? VASE : JAR, 0.18 + (j % 4) * 0.04, 0.2), 14, POTS[(i * 2 + j) % POTS.length]!);
      else plateUpright(k, x, y + 0.035, back + 0.12, 0.13, POTS[j % 5]!);
    }
  }
}

function home(k: Kit): void {
  const { look, low: few } = k;
  // Walnut frames cross the hall; posts stand clear of the aisle and no beam is lower than 2.98 m.
  for (const z of [0.5, 6.4, 12, L - 0.5]) {
    k.box("wood", -SIDE, SIDE, 2.98, 3.2, z - 0.08, z + 0.08, look.wood, "lr", 0.8, 1);
    for (const s of [-1, 1]) {
      k.box("wood", s < 0 ? -2.48 : 2.33, s < 0 ? -2.33 : 2.48, 0, 2.98, z - 0.075, z + 0.075, look.wood, "bt", 0.65, 1);
      k.shadow(s * 2.42, 0, z, 0.45, 0.45, 0.5);
    }
  }
  for (let x = -6.6; x < SIDE; x += few ? 0.8 : 0.4) k.box("wood", x - 0.035, x + 0.035, 3.2, H, 0.2, L - 0.2, look.deep, "tfk", 0.95, 0.6);
  for (const x of [-1.5, 1.5]) {
    k.box("plain", x - 0.035, x + 0.035, 3.09, 3.15, 0.7, L - 0.7, STEEL, "b");
    k.quad("plain", [x - 0.028, 3.088, 0.7], [x + 0.028, 3.088, 0.7], [x + 0.028, 3.088, L - 0.7], [x - 0.028, 3.088, L - 0.7], DOWN, GLOW, FULL, NO_UV, false);
  }

  beside(k, -1, 0.7, 6.1, (w) => {
    onWall(k, 0.42, () => shelves(k, w, 2.5, few ? 3 : 5, 0.4, look.wood, look.deep, (x, y, cw, room, level, bay) => k.front(() => crockery(k, x, y, cw, room, bay * 7 + level * 5))));
    for (const x of [-1.35, 1.35]) {
      table(k, x, -0.8, 2.2, 1, 0.78, look.wood, true);
      drape(k, x, 0.78, -0.3, 0.5, 0.94, 0.28, x < 0 ? CLAY : MIST);
      for (let i = 0; i < 6; i++) {
        const px = x - 0.9 + i * 0.36, tint = POTS[(i * 2 + (x < 0 ? 0 : 3)) % POTS.length]!;
        if (i % 2) bowls(k, px, 0.787, -0.55, 0.11, 0.08, 4, tint); else plates(k, px, 0.787, -0.55, 0.14, 6, tint);
        if (i % 3 === 1) teapot(k, px, 0.787, -1.02, 0.6, tint); else k.lathe("plain", px, 0.787, -1.02, scaled(i % 2 ? JAR : VASE, 0.24 + (i % 4) * 0.05, 0.22), 14, tint);
        if (i % 2 === 0 && !few) basket(k, px + 0.1, 0.225, -0.8, 0.17, 0.26);
      }
    }
    table(k, 0, -2.6, 2.4, 0.9, 0.95, look.deep);
    for (let i = 0; i < 6; i++) k.lathe("plain", -1 + i * 0.4, 0.95, -2.6, scaled([VASE, BOTTLE, JAR][i % 3]!, 0.3 + ((i * 3) % 4) * 0.07, 0.3), 16, POTS[(i + 2) % POTS.length]!);
    branch(k, -1, 1.2, -2.6, 0.9, few ? 3 : 6);
    branch(k, 0.2, 1.4, -2.6, 0.7, 4, hex(0xa9a06e));
  });
  beside(k, -1, 6.6, 11.8, (w) => dining(k, w));
  beside(k, -1, 12.2, 17.3, (w) => living(k, w));

  beside(k, 1, 0.75, 6.2, (w) => kitchen(k, w));
  beside(k, 1, 6.6, 11.8, (w) => {
    onWall(k, 0.42, () => shelves(k, w, 2.5, few ? 3 : 5, 0.4, look.deep, look.wood, (x, y, cw, room, level, bay) => k.front(() => pantry(k, x, y, cw, room, bay * 3 + level))));
    table(k, 0, -0.95, 3.4, 1.05, 0.8, look.wood, true);
    drape(k, 0, 0.8, -0.425, 0.7, 1, 0.3, RUST);
    for (let i = 0; i < 9; i++) {
      const x = -1.5 + i * 0.375;
      if (i % 3 === 0) { k.box("wood", x - 0.16, x + 0.16, 0.808, 0.825, -0.8, -0.52, look.deep, "b"); teapot(k, x - 0.04, 0.825, -0.66, 0.5, POTS[i % POTS.length]!); cup(k, x + 0.1, 0.825, -0.57, IVORY, true); }
      else if (i % 3 === 1) for (let j = 0; j < 4; j++) cup(k, x - 0.08 + (j % 2) * 0.12, 0.807, -0.62 - (j >> 1) * 0.12, POTS[(i + j) % POTS.length]!);
      else jar(k, x, 0.807, -0.66, 0.08, 0.26, hex(0x7d8a4e));
      if (i % 2) basket(k, x, 0.8, -1.2, 0.14, 0.18); else k.lathe("plain", x, 0.8, -1.2, scaled(BOTTLE, 0.36, 0.2), 12, PINE);
      if (i % 2 === 0 && !few) basket(k, x, 0.225, -0.95, 0.17, 0.3);
    }
    pendant(k, -0.9, 2.15, -0.95, 0.24);
    pendant(k, 0.9, 2.15, -0.95, 0.24);
    for (const x of [-1.5, 0, 1.5]) { basket(k, x, 0, -2.7, 0.3, 0.55, x ? RATTAN : FLAX); k.cushion(x, 0.35, -2.7, 0.44, 0.32, 0.4, [IVORY, MOSS, CLAY][x + 1.5 > 2 ? 2 : x < 0 ? 0 : 1]!); }
  });
  beside(k, 1, 12.2, 17.3, (w) => {
    const bays = Math.round(w / 0.95);
    onWall(k, 0.42, () => shelves(k, w, 2.5, few ? 3 : 5, 0.4, look.wood, look.deep, (x, y, cw, room, level, bay) => linens(k, x, y, cw, room, bay * 2 + level * 3, bay / bays)));
    // A made day bed, its quilt falling to the floor side.
    k.shadow(-0.5, 0, -1.4, 2.9, 1.8, 0.55);
    k.box("wood", -1.75, 0.75, 0.14, 0.3, -2, -0.8, look.wood, "", 0.55, 0.95);
    for (const x of [-1.68, 0.68]) for (const z of [-1.93, -0.87]) k.box("wood", x - 0.04, x + 0.04, 0, 0.14, z - 0.04, z + 0.04, look.wood, "bt", 0.5, 0.6);
    k.cushion(-0.5, 0.28, -1.4, 2.46, 0.24, 1.18, IVORY);
    drape(k, -0.15, 0.525, -0.8, 1.5, 1.05, 0.34, MOSS);
    drape(k, 0.4, 0.536, -0.77, 0.4, 1, 0.3, RUST);
    for (const [z, tint] of [[-1.65, IVORY], [-1.15, OAT]] as const) k.at(-1.45, 0.5, z, Math.PI / 2, () => k.cushion(0, 0, 0, 0.5, 0.34, 0.17, tint), -0.45);
    table(k, 1.85, -0.95, 0.95, 1.1, 0.72, look.deep);
    for (let i = 0; i < 4; i++) stack(k, 1.63 + (i % 2) * 0.42, 0.72, -0.45 - (i >> 1) * 0.5, 0.36, 0.42, 3 + i, 0.05, ramp(0.1 + i * 0.22));
    basket(k, 1.8, 0, -2.4, 0.32, 0.45, FLAX);
    branch(k, 1.8, 0.2, -2.4, 1.8, few ? 5 : 9, PINE);
  });

  // Beside each opening: a moss wall with woven trays over a chest of pots.
  ends(k, (e) => {
    k.quad("plain", [-2.2, 0, 0.004], [2.2, 0, 0.004], [2.2, 2.9, 0.004], [-2.2, 2.9, 0.004], Z, e % 2 ? hex(0x6d735a) : CLAY, [0.65, 0.65, 1.1, 1.1]);
    k.box("wood", -1.9, 1.9, 0, 0.72, 0.01, 0.42, look.deep, "bk", 0.55, 1);
    k.shadow(0, 0, 0.45, 4, 0.7, 0.45);
    for (let i = 0; i < 4; i++) k.box("wood", -1.86 + i * 0.94, -0.96 + i * 0.94, 0.08, 0.68, 0.42, 0.436, look.wood, "bk", 0.7, 1);
    k.box("wood", -1.9, 1.9, 1.34, 1.375, 0.01, 0.26, look.wood, "k", 0.75, 1);
    k.front(() => { for (let i = 0; i < 7; i++) {
      if (few && i % 2) continue;
      const x = -1.7 + i * 0.56, tint = POTS[(i + e * 2) % POTS.length]!;
      k.lathe("plain", x, 0.72, 0.22, scaled([JAR, VASE, BOTTLE, VASE][(i + e) % 4]!, 0.24 + ((i * 3 + e) % 5) * 0.055, 0.28), 14, tint);
      if ((i + e) % 2) plateUpright(k, x, 1.375, 0.13, 0.14, tint); else bowls(k, x, 1.375, 0.14, 0.095, 0.07, 3, tint);
      if (i < 6) k.front(() => k.at(-1.6 + i * 0.64, 2.12 + (i % 2) * 0.12, 0.02, 0, () => {
        const r = 0.19 + ((i + e) % 3) * 0.045;
        k.lathe("weave", 0, 0, 0, [[r, 0], [r, 0.04], [r * 0.94, 0.04], [r * 0.9, 0.012], [0, 0.012]], 14, i % 2 ? RATTAN : FLAX);
      }, Math.PI / 2), false);
    } });
    branch(k, -1.7 + 0.56 * 3, 1, 0.24, 0.32, 3);
  });
}

export function seibuRetailWalk(T: typeof THREE, level: Level, low: boolean): THREE.Group {
  const first = level === "1F", paint = seeded(first ? 1811 : 1821), k = modeller(T, low, LOOKS[level], seeded(first ? 1812 : 1822));
  shell(k);
  track(k, level);
  if (first) clothing(k);
  else home(k);

  const maps: Partial<Record<Name, THREE.CanvasTexture | null>> = {
    floor: painted(T, 1024, 1024, low, (g) => (first ? drawPlanks : drawTiles)(g, paint)),
    wood: painted(T, 512, 1024, low, (g) => drawWood(g, paint)),
    cloth: painted(T, 256, 256, low, (g) => drawCloth(g, paint)),
    weave: painted(T, 256, 256, low, (g) => drawWeave(g, paint)),
  };
  const group = new T.Group();
  group.name = `seibu-retail-${level}`;
  for (const [name, part] of k.parts) {
    const veil = name === "veil", geometry = new T.BufferGeometry();
    geometry.setAttribute("position", new T.Float32BufferAttribute(part.pos, 3));
    geometry.setAttribute("color", new T.Float32BufferAttribute(part.col, veil ? 4 : 3));
    if (part.uv.length) geometry.setAttribute("uv", new T.Float32BufferAttribute(part.uv, 2));
    geometry.setIndex(part.idx);
    const material = new T.MeshBasicMaterial({ vertexColors: true, map: maps[name] ?? null, transparent: veil, depthWrite: !veil, side: name === "cloth" ? T.DoubleSide : T.FrontSide });
    const mesh = new T.Mesh(geometry, material);
    mesh.name = `${group.name}-${name}`;
    group.add(mesh);
  }
  return group;
}
