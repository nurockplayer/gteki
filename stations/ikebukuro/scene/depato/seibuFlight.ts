// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
/**
 * 2026-12-23 JST. An illustrated escalator gallery between two stacked Seibu Annex halls: visual surfaces only.
 *
 * Local metres: x across (walls at ±2.3), y up from the lower landing, z along the flight (0 to 10, upper landing 4.2).
 * Both ends are open. The up lane is x = +0.82, the down lane x = -0.82. The caller owns collision, placement and
 * disposal. All of it is invented decoration, with no claim about the real escalators.
 * Light is baked into vertex colours, so no lamps. Seven draws: painted, stone, glass, steps, pendants, pistons, glints.
 */
import type * as THREE from "three";

type V = readonly [number, number, number];
type Paint = (p: V, n: V, i: number, j: number) => readonly number[];
type Section = readonly (readonly [x: number, h: number])[];

const END = 10, RISE = 4.2, X = 2.3, TOP = 3.35, LANE = 0.82;
/** Comb line, and the start of the decks beside it. */
const COMB = 0.5, DECK = 0.45;
/** Wall bays run between the combs. PIER is half a pier; BACK is the lit panel behind the wall face. */
const BAYS = 8, PITCH = (END - 2 * COMB) / BAYS, PIER = 0.11, SILL = 0.62, HEAD = 2.86, BACK = 2.4;
const VAULT = 1.75;
/** Steps circulate over 9.6 m, so each one wraps while hidden under a landing plate. */
const STEPS = 27, RUN = 9.6, GOING = RUN / STEPS, DIP = 0.01;
const GLINTS = 6, GLINT_RUN = 8.6;
/** Handrail: height, and the centre height and radius of its end loops. */
const RAIL = 0.95, LOOP = 0.62, RADIUS = RAIL - LOOP;
const UP: V = [0, 1, 0], DOWN: V = [0, -1, 0], SIDE: V = [1, 0, 0], FRONT: V = [0, 0, 1];
const OAK = "#b98654", BRONZE = "#5d412e", BRASS = "#dcb36c", CREAM = "#fbf1df", STONE = "#efe2cd";
const STEEL = "#b9bbb9", CHROME = "#e9ebea", YELLOW = "#f2bd1d", LIGHT = "#fff0d2";

const soft = (d: number) => (d <= -0.3 ? 0 : d >= 0.3 ? d : (d + 0.3) ** 2 / 1.2);
/** The walking profile with its two corners eased over 0.6 m. */
const rise = (z: number) => (soft(z - 1) - soft(z - 9)) * RISE / 8;
const pitchAt = (z: number) => Math.atan2(rise(z + 0.01) - rise(z - 0.01), 0.02);
const ease = (x: number) => { const t = Math.min(1, Math.max(0, x)); return t * t * (3 - 2 * t); };
const wrap = (x: number, m: number) => ((x % m) + m) % m;
/** Film-like shoulder: straight to 0.7, then easing into white. */
const film = (x: number) => (x < 0.7 ? x : 0.7 + 0.3 * (1 - Math.exp((0.7 - x) / 0.3)));
/** Ceiling height over the walk. The vault flattens to the plain 3.35 m opening at both ends. */
const ceiling = (x: number, z: number) => TOP + (Math.abs(x) > VAULT ? 0
  : ease(z / 1.1) * ease((END - z) / 1.1) * (0.12 + 0.33 * (1 - (x / VAULT) ** 2)));

/** Buffers for one draw. */
function sheet(uvOf: (p: V) => readonly [number, number] = p => [(p[2] + p[0] * 0.31) / 1.2, (p[0] + p[1]) / 1.2]) {
  const position: number[] = [], color: number[] = [], uv: number[] = [], index: number[] = [];
  return {
    position, color, uv, index,
    grid(nu: number, nv: number, at: (i: number, j: number) => V, facing: V | ((i: number, j: number) => V), paint: Paint) {
      const first = position.length / 3;
      for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
        const p = at(i, j);
        position.push(...p);
        color.push(...paint(p, typeof facing === "function" ? facing(i, j) : facing, i, j));
        uv.push(...uvOf(p));
      }
      for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
        const a = first + j * (nu + 1) + i, d = a + nu + 1;
        index.push(a, a + 1, d + 1, a, d + 1, d);
      }
    },
  };
}
type Sheet = ReturnType<typeof sheet>;

export function seibuFlight(T: typeof THREE, low: boolean): { group: THREE.Group; update(t: number): void } {
  const painted = sheet(), stone = sheet(), glass = sheet();
  const group = new T.Group();
  group.name = "seibu-flight";

  // Paints. The pendants hang at the bay centres, so the light swells there and fades into the corners.
  const shade = (c: THREE.Color, e: number): V => [film(c.r * e), film(c.g * e * 0.965), film(c.b * e * 0.89)];
  const lit = (hex: string, gain = 1): Paint => {
    const c = new T.Color(hex);
    return (p, n) => {
      const lamp = 0.5 - 0.5 * Math.cos(2 * Math.PI * (p[2] - COMB) / PITCH);
      const corner = Math.abs(n[1]) > 0.5 ? X - Math.abs(p[0]) : Math.max(0, p[1] - rise(p[2]) - 0.12);
      return shade(c, gain * (0.68 + 0.12 * lamp + 0.18 * Math.max(0, n[1])) * (1 - 0.34 * Math.exp(-corner / 0.14)));
    };
  };
  /** Polished metal: a bright sky, a dark horizon and one hard highlight, read from the normal. */
  const metal = (hex: string, gain = 1): Paint => {
    const c = new T.Color(hex);
    return (p, n) => shade(c, gain * (0.34 + 0.5 * ease(n[1] * 0.8 + 0.2) + 0.4 * Math.exp(-(((n[1] - 0.4) / 0.17) ** 2))
      + 0.07 * Math.cos(p[2] * 5.3 + p[0] * 3)));
  };
  const glow = (hex: string, gain = 1.25): Paint => { const c = shade(new T.Color(hex), gain); return () => c; };

  // Every long surface shares these stations, so neighbours meet without cracks.
  const half = [0, 0.2, 0.35, DECK, COMB, 0.7, 0.85, 1, 1.15, 1.3, ...(low ? [] : [0.775, 0.925, 1.075, 1.225])];
  const marks = [...half, ...half.map(z => END - z)];
  for (let k = 0; k < BAYS; k++) {
    const z = COMB + k * PITCH;
    marks.push(z + PIER, z + PITCH - PIER, ...(low ? [] : [z + PITCH / 2]));
  }
  marks.sort((a, b) => a - b);
  const stations = (a: number, b: number) => [a, ...marks.filter(z => z > a + 1e-6 && z < b - 1e-6), b];

  /** Runs a cross-section up the flight on both sides, with optional end faces down to the landings. */
  const loft = (to: Sheet, section: Section, z0: number, z1: number, paint: Paint, caps = false) => {
    const zs = stations(z0, z1);
    for (const s of [-1, 1]) for (let k = 1; k < section.length; k++) {
      const a = section[k - 1]!, b = section[k]!, l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const n: V = [Math.abs(b[1] - a[1]) / l, Math.abs(b[0] - a[0]) / l, 0];
      to.grid(zs.length - 1, 1, (i, j) => {
        const q = j ? b : a, z = zs[i]!;
        return [s * q[0], q[1] + rise(z), z];
      }, n, paint);
      if (caps) for (const z of [z0, z1]) to.grid(1, 1, (i, j) => {
        const q = i ? b : a;
        return [s * q[0], j * q[1] + rise(z), z];
      }, FRONT, paint);
    }
  };
  /** A bar raked with the flight. x0 is its visible face; the face at x1 is left out. */
  const bar = (x0: number, x1: number, h0: number, h1: number, z0: number, z1: number, paint: Paint) => {
    const zs = stations(z0, z1), nz = zs.length - 1;
    painted.grid(nz, 1, (i, j) => [x0, (j ? h1 : h0) + rise(zs[i]!), zs[i]!], SIDE, paint);
    for (const h of [h0, h1]) painted.grid(nz, 1, (i, j) => [j ? x1 : x0, h + rise(zs[i]!), zs[i]!], h === h1 ? UP : DOWN, paint);
    for (const z of [z0, z1]) painted.grid(1, 1, (i, j) => [i ? x1 : x0, (j ? h1 : h0) + rise(z), z], FRONT, paint);
  };

  // Landings: stone across the full opening, a steel plate in each lane, then the yellow comb.
  const plate = metal(STEEL, 0.95), comb = lit(YELLOW, 1.2), field = lit(STONE, 1.05);
  const across = [-X, -1.34, -0.3, 0.3, 1.34, X], teeth = low ? 18 : 28;
  for (const top of [false, true]) {
    const y = top ? RISE : 0, at = (d: number) => (top ? END - d : d);
    const tile = (to: Sheet, x0: number, x1: number, d0: number, d1: number, nx: number, paint: Paint) =>
      to.grid(nx, 1, (i, j) => [x0 + (x1 - x0) * i / nx, y, at(j ? d1 : d0)], UP, paint);
    tile(stone, -X, X, 0, 0.1, 8, field);
    for (let k = 1; k < across.length; k++) {
      const a = across[k - 1]!, b = across[k]!;
      if (k % 2) { tile(stone, a, b, 0.1, COMB, 3, field); continue; }
      tile(painted, a, b, 0.1, 0.115, 1, metal(BRASS));
      tile(painted, a, b, 0.115, 0.43, 4, plate);
      tile(painted, a, b, 0.43, COMB, 1, comb);
      for (let i = 0; i < teeth; i++) {
        const x = (a + b) / 2 - 0.495 + 0.99 * (i + 0.5) / teeth, w = 0.36 / teeth;
        painted.grid(1, 1, (u, v) => [x + (u - 0.5) * 2 * w * (v ? 0.45 : 1), y - v * 0.007, at(COMB + v * 0.1)], UP, comb);
      }
    }
  }

  // Decks, skirts and the pit under the steps. A line of light runs up the median and along each wall.
  const chrome = metal(CHROME), skirt = metal(STEEL, 0.9), brush = lit("#1d1a18");
  const deck = (section: Section, paint: Paint, to = painted) => loft(to, section, DECK, END - DECK, paint, true);
  const side = (section: Section, paint: Paint) => loft(painted, section, DECK, END - DECK, paint);
  deck([[0, 0.1], [0.022, 0.1]], glow(LIGHT));
  deck([[0.022, 0.1], [0.17, 0.1]], lit(BRONZE, 1.1));
  deck([[0.17, 0.1], [0.2, 0.185], [0.28, 0.185], [0.32, 0.16]], chrome);
  deck([[1.32, 0.16], [1.36, 0.185], [1.44, 0.185], [1.47, 0.12]], chrome);
  deck([[1.47, 0.12], [1.62, 0.12], [2.05, 0.12], [2.24, 0.12]], lit(STONE, 0.98), stone);
  deck([[2.24, 0.12], [X, 0.12]], glow("#ffd9a0"));
  for (const x of [0.32, 1.32]) {
    side([[x, 0.16], [x, 0.135]], brush);
    side([[x, 0.135], [x, -0.3]], skirt);
  }
  side([[0.32, -0.3], [1.32, -0.3]], glow("#141210", 1));

  // Walls: oak dado, stone piers, and lattice windows lit from behind. The light cools from apricot to champagne on the way up.
  loft(painted, [[X, 0], [X, 0.14], [X, SILL]], 0, END, lit(OAK, 1.02));
  loft(painted, [[X, HEAD], [X, TOP]], 0, END, lit(CREAM));
  const apricot = new T.Color("#f2ab63"), champagne = new T.Color("#fff0d8"), mixed = new T.Color();
  const paper: Paint = p => {
    const v = (p[1] - rise(p[2]) - SILL) / (HEAD - SILL);
    mixed.copy(apricot).lerp(champagne, ease(p[2] / END * 0.75 + v * 0.3));
    return shade(mixed, 0.84 + 0.42 * (2 * v - 1) ** 2 + 0.07 * Math.sin(p[2] * 4.1 + v * 5));
  };
  const reveal = lit(BRASS, 0.95), lattice = lit(BRONZE, 0.92), pier = lit(STONE);
  for (let k = 0; k <= BAYS; k++) {
    const mid = COMB + k * PITCH;
    loft(stone, [[X, SILL], [X, 1.7], [X, HEAD]], k ? mid - PIER : 0, k < BAYS ? mid + PIER : END, pier);
    if (k === BAYS) continue;
    const a = mid + PIER, b = mid + PITCH - PIER, zs = stations(a, b), rows = low ? 3 : 5;
    for (const h of [SILL, HEAD]) loft(painted, [[X, h], [BACK, h]], a, b, reveal);
    for (const s of [-1, 1]) {
      painted.grid(zs.length - 1, rows, (i, j) => [s * BACK, SILL + (HEAD - SILL) * j / rows + rise(zs[i]!), zs[i]!], SIDE, paper);
      for (const z of [a, b]) painted.grid(1, 1, (i, j) => [s * (i ? BACK : X), (j ? HEAD : SILL) + rise(z), z], FRONT, reveal);
      for (const h of [SILL + 0.36, SILL + 0.44, HEAD - 0.44, HEAD - 0.36]) bar(s * 2.345, s * 2.37, h - 0.007, h + 0.007, a, b, lattice);
      for (let i = 1; i < 6; i++) {
        const z = a + (b - a) * i / 6;
        bar(s * 2.34, s * 2.37, SILL, HEAD, z - 0.007, z + 0.007, lattice);
      }
    }
  }

  // Ceiling: plaster margins, a lit cove, a shallow vault, and an arch of light over each pier.
  const all = stations(0, END), plaster = new T.Color(CREAM), columns = low ? 10 : 14;
  loft(painted, [[X, TOP], [VAULT, TOP]], 0, END, lit(CREAM, 0.95));
  for (const s of [-1, 1]) painted.grid(all.length - 1, 1, (i, j) => {
    const z = all[i]!;
    return [s * VAULT, (j ? ceiling(VAULT, z) : TOP) + rise(z), z];
  }, SIDE, glow(LIGHT));
  const over = (x: number, z: number, drop = 0): V => [x, ceiling(x, z) - drop + rise(z), z];
  painted.grid(all.length - 1, columns, (i, j) => over(VAULT * (2 * j / columns - 1), all[i]!), DOWN, p =>
    shade(plaster, 0.72 + 0.55 * Math.exp((Math.abs(p[0]) - VAULT) / 0.3) + 0.1 * Math.cos(2 * Math.PI * (p[2] - COMB) / PITCH)));
  for (let k = 1; k < BAYS; k++) {
    const mid = COMB + k * PITCH, x = (i: number) => 1.7 * (2 * i / columns - 1);
    painted.grid(columns, 1, (i, j) => over(x(i), mid + (j - 0.5) * 0.07, 0.045), DOWN, glow(LIGHT, 1.4));
    for (const e of [-0.035, 0.035]) painted.grid(columns, 1, (i, j) => over(x(i), mid + e, j * 0.045), FRONT, metal(BRASS, 1.1));
  }

  // Balustrades. One path carries the rubber handrail and the chrome track under it, round both end loops.
  type Stop = readonly [z: number, y: number, nz: number, ny: number];
  const turns = low ? 6 : 9, path: Stop[] = [[0.72, 0.12, 0, -1]];
  for (let i = 0; i <= turns; i++) {
    const a = Math.PI * (i / turns - 0.5);
    path.push([COMB - RADIUS * Math.cos(a), LOOP + RADIUS * Math.sin(a), -Math.cos(a), Math.sin(a)]);
  }
  for (const z of stations(COMB, END - COMB).slice(1, -1)) {
    const a = pitchAt(z);
    path.push([z, RAIL + rise(z), -Math.sin(a), Math.cos(a)]);
  }
  // The upper loop mirrors the lower one.
  for (const [z, y] of path.slice(0, turns + 2).reverse()) {
    path.push([END - z, RISE + y, ...(z > COMB ? [0, -1] as const : [(COMB - z) / RADIUS, (y - LOOP) / RADIUS] as const)]);
  }
  const rubber = new T.Color("#241714");
  const rail: Paint = (_, n) => shade(rubber, 0.8 + 1.2 * Math.max(0, n[1]) + 9 * Math.max(0, n[1]) ** 14);
  const tube = (x: number, wide: number, tall: number, offset: number, ring: number, paint: Paint) => {
    const angle = (j: number) => 2 * Math.PI * j / ring;
    painted.grid(path.length - 1, ring, (i, j) => {
      const [z, y, nz, ny] = path[i]!, d = offset + tall * Math.sin(angle(j));
      return [x + wide * Math.cos(angle(j)), y + ny * d, z + nz * d];
    }, (i, j) => [Math.cos(angle(j)), Math.sin(angle(j)) * path[i]![3], Math.sin(angle(j)) * path[i]![2]], paint);
  };
  const PANE = RADIUS - 0.045, edge = low ? 3 : 5, panes: number[] = [];
  for (let i = 0; i < edge; i++) panes.push(COMB - PANE * Math.cos(Math.PI / 2 * i / edge));
  panes.push(...stations(COMB, END - COMB), ...panes.slice(0, edge).reverse().map(z => END - z));
  const sheen: Paint = p => {
    const h = p[1] - rise(p[2]);
    const streak = Math.max(0, Math.cos(p[2] * 2.1 - h * 1.7)) ** 8;
    return [0.86, 0.95, 0.92, 0.055 + 0.15 * streak + 0.05 * ease((h - 0.6) / 0.3)];
  };
  for (const lane of [-LANE, LANE]) for (const s of [-0.56, 0.56]) {
    const x = lane + s;
    tube(x, 0.04, 0.022, 0, low ? 6 : 7, rail);
    tube(x, 0.017, 0.024, -0.042, 4, chrome);
    glass.grid(panes.length - 1, 3, (i, j) => {
      const z = panes[i]!, d = Math.max(COMB - z, z - END + COMB, 0), bow = Math.sqrt(Math.max(0, PANE ** 2 - d ** 2));
      const foot = d > 0 ? LOOP - bow : 0.18, head = LOOP + bow;
      return [x, foot + (head - foot) * j / 3 + rise(z), z];
    }, SIDE, sheen);
    for (let k = 1; k < BAYS; k++) {
      const z = COMB + k * PITCH;
      bar(x - 0.008, x + 0.008, 0.18, RAIL - 0.05, z - 0.006, z + 0.006, chrome);
    }
  }

  // Finished geometry, and the two small repeat textures: marble veins, and one cleat and groove of a step.
  const geometry = (s: Sheet, channels = 3) => {
    const g = new T.BufferGeometry();
    g.setAttribute("position", new T.Float32BufferAttribute(s.position, 3));
    g.setAttribute("color", new T.Float32BufferAttribute(s.color, channels));
    g.setAttribute("uv", new T.Float32BufferAttribute(s.uv, 2));
    g.setIndex(s.index);
    return g;
  };
  const texture = (w: number, h: number, tone: (u: number, v: number) => number) => {
    const data = new Uint8Array(w * h * 4);
    for (let i = 0; i < w * h; i++) {
      const c = Math.round(255 * tone((i % w + 0.5) / w, (Math.floor(i / w) + 0.5) / h));
      data.set([c, c, c, 255], i * 4);
    }
    const map = new T.DataTexture(data, w, h);
    map.colorSpace = T.SRGBColorSpace;
    map.wrapS = map.wrapT = T.RepeatWrapping;
    map.magFilter = T.LinearFilter;
    map.minFilter = T.LinearMipmapLinearFilter;
    map.generateMipmaps = true;
    map.anisotropy = low ? 2 : 8;
    map.needsUpdate = true;
    return map;
  };
  const wave = (x: number) => Math.sin(2 * Math.PI * x), size = low ? 64 : 128;
  const marble = texture(size, size, (u, v) => {
    const vein = 1 - Math.abs(wave(u + 2 * v + 0.22 * wave(2 * u - v) + 0.09 * wave(5 * u + 3 * v)));
    return 0.97 - 0.15 * vein ** 9 - 0.05 * (0.5 + 0.5 * wave(3 * u - 2 * v + 0.2 * wave(u + v))) - 0.02 * wrap(wave(u * 91 + v * 57) * 437.5, 1);
  });
  const cleat = texture(16, 1, u => (u < 0.38 ? 0.36 : u < 0.46 || u > 0.94 ? 0.68 : u < 0.56 ? 1 : 0.88));
  const material = (map: THREE.Texture | null = null, clear = false) =>
    new T.MeshBasicMaterial({ vertexColors: true, side: T.DoubleSide, map, transparent: clear, depthWrite: !clear });

  const repeat = (name: string, g: THREE.BufferGeometry, m: THREE.Material, count: number) => {
    const mesh = new T.InstancedMesh(g, m, count);
    mesh.name = name;
    // Covers every position in the cycle, so culling and picking never use a stale bound.
    mesh.boundingSphere = new T.Sphere(new T.Vector3(0, 3.4, END / 2), 6.8);
    group.add(mesh);
    return mesh;
  };

  // Steps: cleated tread with yellow borders on three sides, and a curved cleated riser below its lower edge.
  const step = sheet(p => [p[0] * 56, 0]), reach = GOING / 2 - 0.0015;
  const xs = [-0.495, -0.447, 0.447, 0.495], ds = [-reach, -reach + 0.042, reach - 0.08, reach];
  const alloy = new T.Color("#c3c6c6"), yellow = new T.Color(YELLOW);
  for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) {
    const c = a !== 1 || b === 0 ? yellow : alloy;
    step.grid(1, 1, (i, j) => [xs[a + i]!, 0, ds[b + j]!], UP, p => shade(c, p[2] > reach - 0.01 ? 0.7 : 1.25));
  }
  step.grid(1, 4, (i, j) => [i ? 0.495 : -0.495, -0.26 * j / 4, -reach + 0.022 * Math.sin(Math.PI * j / 4)], FRONT,
    (_p, _n, _i, j) => shade(alloy, [0.95, 0.62, 0.48, 0.34, 0.2][j]!));
  const steps = repeat("seibu-flight-steps", geometry(step), material(cleat), STEPS * 2);

  // Pendants over the median, clear of both lanes, and telescopic chrome stays that brace the outer glass.
  const lathe = (seg: number, rings: readonly (readonly [r: number, y: number, hex: string, gain: number])[]) => {
    const s = sheet(), at = (i: number) => 2 * Math.PI * i / seg;
    s.grid(seg, rings.length - 1, (i, j) => [rings[j]![0] * Math.cos(at(i)), rings[j]![1], rings[j]![0] * Math.sin(at(i))], UP,
      (_p, _n, i, j) => shade(new T.Color(rings[j]![2]), rings[j]![3] * (0.84 + 0.16 * Math.cos(2 * at(i)))));
    return geometry(s);
  };
  const m = new T.Matrix4(), v = new T.Vector3(), one = new T.Vector3(1, 1, 1), q = new T.Quaternion();
  const drops = 4, pendants = repeat("seibu-flight-pendants", lathe(6, [
    [0.012, 0.2, BRASS, 1], [0.02, 0.165, BRASS, 0.8], [0.03, 0.155, "#ffd79a", 1.1],
    [0.044, 0.08, LIGHT, 1.6], [0.034, 0.02, LIGHT, 1.5], [0.012, -0.015, "#ffcf8c", 1.2], [0, -0.02, BRASS, 1],
  ]), material(), BAYS * drops);
  const wire = lit(BRASS, 0.8);
  for (let k = 0; k < BAYS; k++) for (let j = 0; j < drops; j++) {
    const z = COMB + (k + 0.5) * PITCH + (j - 1.5) * 0.19, x = 0.15 * Math.sin(j * 2.4 + k), h = 2.52 + 0.16 * ((j * 3 + k) % 4);
    pendants.setMatrixAt(k * drops + j, m.makeTranslation(x, h + rise(z), z));
    bar(x - 0.003, x + 0.003, h + 0.19, ceiling(x, z), z - 0.003, z + 0.003, wire);
  }
  // The wires were the last painted parts.
  group.add(new T.Mesh(geometry(painted), material()), new T.Mesh(geometry(stone), material(marble)),
    new T.Mesh(geometry(glass, 4), material(null, true)));
  const foot = 1.62, clamp = 1.388, lean = new T.Vector3(), stay = 0.55;
  const pistons = repeat("seibu-flight-pistons", lathe(low ? 6 : 8, [
    [0.034, 0, CHROME, 0.6], [0.034, 0.02, CHROME, 1], [0.019, 0.03, STEEL, 0.5], [0.019, 0.29, STEEL, 0.8],
    [0.023, 0.3, BRASS, 1.1], [0.01, 0.315, CHROME, 0.6], [0.01, 0.51, CHROME, 1.3], [0.022, 0.52, CHROME, 1], [0.022, stay, CHROME, 0.8],
  ]), material(), (BAYS - 1) * 2);
  for (let k = 1; k < BAYS; k++) for (const s of [-1, 1]) {
    const z = COMB + k * PITCH;
    lean.set(s * (clamp - foot), Math.sqrt(stay ** 2 - (foot - clamp) ** 2), 0).normalize();
    m.compose(v.set(s * foot, 0.12 + rise(z), z), q.setFromUnitVectors(new T.Vector3(...UP), lean), one);
    pistons.setMatrixAt((k - 1) * 2 + (s > 0 ? 1 : 0), m);
  }

  // Glints: short soft highlights that travel along the chrome decks with the steps.
  const spark = sheet();
  spark.grid(2, 4, (i, j) => [(i - 1) * 0.012, 0, (j - 2) * 0.09], UP, (_p, _n, i, j) =>
    [1, 0.96, 0.86, i === 1 ? [0, 0.45, 0.95, 0.45, 0][j]! : 0]);
  const glints = repeat("seibu-flight-glints", geometry(spark, 4), material(null, true), GLINTS * 4);
  for (const mesh of [steps, glints]) mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);

  function update(t: number) {
    for (let i = 0; i < STEPS * 2; i++) {
      const way = i < STEPS ? 1 : -1, z = (END - RUN) / 2 + wrap(i * GOING + way * t, RUN);
      steps.setMatrixAt(i, m.makeTranslation(way * LANE, rise(z) - DIP, z));
    }
    for (let i = 0; i < GLINTS * 4; i++) {
      const way = i % 2 ? 1 : -1, x = i % 4 < 2 ? 0.24 : 1.4;
      const d = wrap(Math.floor(i / 4) * GLINT_RUN / GLINTS + (x > 1 ? 0.6 : 0) + way * t, GLINT_RUN), z = (END - GLINT_RUN) / 2 + d;
      // Each glint thins to nothing before it wraps.
      v.set(Math.max(1e-4, ease(d / 0.6) * ease((GLINT_RUN - d) / 0.6)), 1, 1);
      glints.setMatrixAt(i, m.makeRotationX(-pitchAt(z)).scale(v).setPosition(way * (x > 1 ? 1.425 : 0.215), 0.193 + rise(z), z));
    }
    steps.instanceMatrix.needsUpdate = glints.instanceMatrix.needsUpdate = true;
  }
  update(0);
  return { group, update };
}
