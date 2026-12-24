// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
// The vaulted North Link passage (Apple Road) of Ikebukuro B1 for phones (2026-12-23 JST): the desktop lining's warm
// vaults, rib lanterns, teal and cream wainscot and ginkgo reliefs as one unlit, vertex-coloured mesh (one opaque draw,
// under 5,000 triangles, no texture, no light). Look only: the station's floor, tubes, signs, portals, fences, routes
// and collision stay as they are, and nothing is laid on the floor. All finishes and artwork are illustrative.
// Self-contained on purpose: the desktop kit must not reach the phone's chunk, so the measured numbers are repeated here.
import * as THREE from "three";

type V3 = readonly [number, number, number];

// Passage frame, measured on the PLATEAU vaults: s metres north along the passage from the first vault's south end,
// t metres east of the crown line, h metres above the floor.
const HALL = Math.PI / 9, FLOOR_Y = 27.91;
const toWorld = (a: number, c: number): [number, number] =>
  [a * Math.cos(HALL) - c * Math.sin(HALL), a * Math.sin(HALL) + c * Math.cos(HALL)];
const [OX, OZ] = toWorld(-71.27, -83.395);
const [DX, DZ] = toWorld(0.05666, -0.99839);
const [TX, TZ] = toWorld(0.99839, 0.05666);

/** The five vaults [south end, north end] in s; the 2 m between them are flat ribs. */
const BAYS: ReadonlyArray<readonly [number, number]> = [[0, 4.09], [6.065, 10.08], [12.04, 16.46], [18.445, 22.98], [24.945, 28.38]];
const S0 = -0.6, S1 = 29.4, WEST = 3.46, EAST = 3.47;
/** The west wall's portals [south, north] in s. The east wall has none. */
const PORTALS: ReadonlyArray<readonly [number, number]> = [[2.03, 6.7], [10.73, 15.19], [16.02, 21.07], [26.51, 28.44]];
/** Clear wall left beside each portal. */
const JAMB = 0.14;
const CROWN = 3.355, RADIUS = 3.766, MARGIN_H = 2.745, RIB_H = 2.785;
/**
 * The circle fits the vault to |t| = SPRING. Beyond it the station's vault is flatter: its tubes hang above the circle
 * there, so the lining runs straight at HAUNCH (fall per metre) to EAVE, just over them. A lit cove board then drops to
 * the ledge at LIP, outside the last tube centre under a vault (|t| = 1.783).
 */
const SPRING = 1.4, HAUNCH = 0.38, EAVE = 1.83, LIP = 1.86, LEDGE = 2.08, COVE_H = 2.8, LEDGE_H = 2.742;
/** Wainscot heights: plinth, reeded teal, gold fillet, cream frieze, gold fillet. */
const PLINTH = 0.1, REED = 0.84, FILLET = 0.028, DADO = 1;
/** Ginkgo reliefs [side, south, north], on the desktop's own panels. */
const MURALS: ReadonlyArray<readonly [number, number, number]> = [[1, 6.265, 9.88], [1, 18.645, 22.78], [1, 25.145, 28.18], [-1, 21.4, 23.5]];
const MURAL_H = [1.17, 2.48] as const;

// Linear colours: the light is painted in.
const COVE: V3 = [1.3, 1, 0.63], VAULT_EDGE: V3 = [0.98, 0.79, 0.52], VAULT_CROWN: V3 = [0.55, 0.47, 0.355];
const PLASTER: V3 = [0.36, 0.305, 0.225], CREAM: V3 = [0.6, 0.52, 0.385], OPAL: V3 = [1.5, 1.16, 0.74], OPAL_RIM: V3 = [1.15, 0.78, 0.4];
const GOLD: V3 = [0.66, 0.43, 0.15], BRONZE: V3 = [0.17, 0.105, 0.055], STONE: V3 = [0.035, 0.062, 0.052];
const TEAL: V3 = [0.055, 0.2, 0.178], TEAL_DEEP: V3 = [0.013, 0.062, 0.058], GLAZE: V3 = [0.02, 0.085, 0.09], GLAZE_LIT: V3 = [0.055, 0.21, 0.195];
const LEAF_GREEN: V3 = [0.3, 0.4, 0.09], LEAF_GOLD: V3 = [0.84, 0.54, 0.1], LEAF_AMBER: V3 = [0.8, 0.31, 0.055];

const mix = (a: V3, b: V3, k: number): V3 => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
const dim = (c: V3, k: number): V3 => [c[0] * k, c[1] * k, c[2] * k];
const smooth = (a: number, b: number, x: number) => { const k = Math.min(1, Math.max(0, (x - a) / (b - a))); return k * k * (3 - 2 * k); };
/** A point `d` metres proud of the wall on `side`. */
const wallT = (side: number, d: number) => side * ((side > 0 ? EAST : WEST) - d);

/** Triangles in passage coordinates, written out in world coordinates and wound to face `toward`. */
class Lining {
  readonly pos: number[] = [];
  readonly col: number[] = [];
  readonly index: number[] = [];

  /** A (nu × nv) patch; `at` gives each point and its colour. */
  patch(nu: number, nv: number, toward: V3, at: (u: number, v: number) => readonly [V3, V3]): void {
    const first = this.pos.length / 3;
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
      const [[s, t, h], colour] = at(i / nu, j / nv);
      this.pos.push(OX + s * DX + t * TX, FLOOR_Y + h, OZ + s * DZ + t * TZ);
      this.col.push(...colour);
    }
    const face: V3 = [toward[0] * DX + toward[1] * TX, toward[2], toward[0] * DZ + toward[1] * TZ];
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
      const a = first + j * (nu + 1) + i, c = a + nu + 1;
      this.tri(a, a + 1, c, face);
      this.tri(a + 1, c + 1, c, face);
    }
  }

  private tri(a: number, b: number, c: number, face: V3): void {
    const p = (i: number, k: number) => this.pos[i * 3 + k]!;
    const ux = p(b, 0) - p(a, 0), uy = p(b, 1) - p(a, 1), uz = p(b, 2) - p(a, 2);
    const vx = p(c, 0) - p(a, 0), vy = p(c, 1) - p(a, 1), vz = p(c, 2) - p(a, 2);
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
    // A patch drawn to a point (lantern bottom, leaf joint) has empty halves.
    if (Math.hypot(x, y, z) < 1e-9) return;
    if (x * face[0] + y * face[1] + z * face[2] > 0) this.index.push(a, b, c); else this.index.push(a, c, b);
  }

  /** A level strip of ceiling between t0 and t1. */
  soffit(s0: number, s1: number, t0: number, t1: number, h: number, colour: V3): void {
    this.patch(1, 1, [0, 0, -1], (u, v) => [[s0 + (s1 - s0) * u, t0 + (t1 - t0) * v, h], colour]);
  }

  /** A flat bar on a wall, `d` proud: front, top, underside and both ends. */
  bar(side: number, s0: number, s1: number, h0: number, h1: number, d: number, colour: V3, under: V3 = dim(colour, 0.45)): void {
    const S = (u: number) => s0 + (s1 - s0) * u, H = (v: number) => h0 + (h1 - h0) * v, T = (v: number) => wallT(side, d * v);
    this.patch(1, 1, [0, -side, 0], (u, v) => [[S(u), T(1), H(v)], colour]);
    this.patch(1, 1, [0, 0, 1], (u, v) => [[S(u), T(v), h1], dim(colour, 1.25)]);
    this.patch(1, 1, [0, 0, -1], (u, v) => [[S(u), T(v), h0], under]);
    this.patch(1, 1, [-1, 0, 0], (u, v) => [[s0, T(u), H(v)], dim(colour, 0.7)]);
    this.patch(1, 1, [1, 0, 0], (u, v) => [[s1, T(u), H(v)], dim(colour, 0.7)]);
  }
}

const vaultH = (t: number) => CROWN - RADIUS + Math.sqrt(RADIUS * RADIUS - t * t);
/** Height of the ceiling inside a bay: the measured vault, its straight haunch, then the cove board down to the ledge. */
const bayH = (t: number) => {
  const across = Math.abs(t), eave = vaultH(SPRING) - HAUNCH * (EAVE - SPRING);
  if (across <= SPRING) return vaultH(across);
  return across <= EAVE ? eave + HAUNCH * (EAVE - across) : eave + (COVE_H - eave) * (across - EAVE) / (LIP - EAVE);
};
const ARC: readonly number[] = [-LIP, -EAVE, ...Array.from({ length: 13 }, (_, k) => (k / 6 - 1) * SPRING), EAVE, LIP];

function ceiling(m: Lining): void {
  const arc = (u: number) => ARC[Math.round(u * (ARC.length - 1))]!;
  const glow = (t: number) => Math.abs(t) > EAVE ? COVE : mix(VAULT_CROWN, VAULT_EDGE, smooth(0.35, EAVE, Math.abs(t)));
  BAYS.forEach(([a, b], i) => {
    const s0 = a + 0.02, s1 = b - 0.02, trim = 0.05, steps = ARC.length - 1;
    // A gold arch at each end and the washed vault between them.
    for (const [from, to, gold] of [[s0, s0 + trim, true], [s0 + trim, s1 - trim, false], [s1 - trim, s1, true]] as const) {
      m.patch(steps, 1, [0, 0, -1], (u, v) => {
        const t = arc(u);
        return [[from + (to - from) * v, t, bayH(t)], gold ? GOLD : glow(t)];
      });
    }
    // The lunettes closing the vault down to the rib, or to the margin at the two mouths.
    for (const [s, n, foot] of [[s0, 1, i === 0 ? MARGIN_H : RIB_H], [s1, -1, i === BAYS.length - 1 ? MARGIN_H : RIB_H]] as const) {
      m.patch(steps, 1, [n, 0, 0], (u, v) => {
        const t = arc(u);
        return [[s, t, foot + (bayH(t) - foot) * v], dim(glow(t), v ? 0.9 : 0.66)];
      });
    }
    const next = BAYS[i + 1];
    if (!next) return;
    // The flat rib, warm round its lantern.
    const r0 = b - 0.02, r1 = next[0] + 0.02, mid = (r0 + r1) / 2;
    m.patch(12, 4, [0, 0, -1], (u, v) => {
      const s = r0 + (r1 - r0) * v, t = (u * 2 - 1) * LIP, r2 = (s - mid) ** 2 + t * t;
      return [[s, t, RIB_H], mix(PLASTER, VAULT_EDGE, 0.85 / (1 + 3.2 * r2))];
    });
    lantern(m, mid);
  });
  // The ledges: bronze between two gold fillets, flat to the soffit so the station's tubes hang clear below them.
  for (const side of [-1, 1]) {
    for (const [t0, t1, colour] of [[LIP, LIP + 0.035, GOLD], [LIP + 0.035, LEDGE - 0.035, BRONZE], [LEDGE - 0.035, LEDGE, GOLD]] as const) {
      m.soffit(S0, S1, side * t0, side * t1, LEDGE_H, colour);
    }
    m.patch(1, 1, [0, -side, 0], (u, v) => [[S0 + (S1 - S0) * u, side * LIP, LEDGE_H + (COVE_H - LEDGE_H) * v], dim(GOLD, 0.8)]);
  }
}

/** A shallow opal bowl in a gold ring, its rim the warmest part. */
function lantern(m: Lining, s: number): void {
  const profile: ReadonlyArray<readonly [number, number, V3]> = [
    [0.272, RIB_H, dim(GOLD, 0.7)], [0.25, 2.695, GOLD], [0.218, 2.69, OPAL_RIM], [0.135, 2.606, OPAL], [0, 2.586, OPAL],
  ];
  const sides = 12;
  for (let k = 0; k < sides; k++) {
    const mid = ((k + 0.5) / sides) * Math.PI * 2;
    m.patch(1, profile.length - 1, [Math.cos(mid), Math.sin(mid), -1], (u, v) => {
      const w = ((k + u) / sides) * Math.PI * 2, [r, h, colour] = profile[Math.round(v * (profile.length - 1))]!;
      return [[s + Math.cos(w) * r, Math.sin(w) * r, h], colour];
    });
  }
}

/** Runs of solid wall [side, south, north]: the whole east wall, and the west wall between its portals. */
function wallRuns(): Array<[number, number, number]> {
  const runs: Array<[number, number, number]> = [[1, 0.08, S1]];
  let from = S0;
  for (const [a, b] of PORTALS) { runs.push([-1, from, a - JAMB]); from = b + JAMB; }
  runs.push([-1, from, S1]);
  return runs;
}

function wainscot(m: Lining): void {
  const stop = 0.03;
  for (const [side, from, to] of wallRuns()) {
    m.bar(side, from, to, 0.004, PLINTH, 0.036, STONE);
    // A gold stop at each end closes the run beside its portal.
    m.bar(side, from, from + stop, PLINTH, DADO, 0.036, GOLD);
    m.bar(side, to - stop, to, PLINTH, DADO, 0.036, GOLD);
    const a = from + stop, b = to - stop, count = Math.max(1, Math.round((b - a) / 0.15)), w = (b - a) / count;
    for (let i = 0; i < count; i++) {
      // One reed: dark in the joints, light on the crown, a little darker to the foot.
      m.patch(2, 1, [0, -side, 0], (u, v) => {
        const crown = u > 0.25 && u < 0.75;
        return [[a + (i + u) * w, wallT(side, crown ? 0.028 : 0.014), PLINTH + (REED - PLINTH) * v], dim(crown ? TEAL : TEAL_DEEP, 0.72 + 0.4 * v)];
      });
    }
    m.bar(side, a, b, REED, REED + FILLET, 0.034, GOLD);
    m.patch(1, 1, [0, -side, 0], (u, v) => [[a + (b - a) * u, wallT(side, 0.016), REED + FILLET + (DADO - REED - 2 * FILLET) * v], dim(CREAM, 0.88 + 0.12 * v)]);
    m.bar(side, a, b, DADO - FILLET, DADO, 0.034, GOLD);
  }
}

/** One ginkgo leaf: a notched, pleated fan and its stem, lifting off the glaze towards the rim. */
function leaf(m: Lining, side: number, s: number, h: number, size: number, turn: number, tint: V3, d: number): void {
  const c = Math.cos(turn), n = Math.sin(turn);
  // Leaf space: x across, y up the blade from the stem joint; turned about the blade's middle.
  const place = (x: number, y: number, lift: number): V3 =>
    [s + (x * c - (y - 0.42) * n) * size, wallT(side, d + lift), h + (x * n + (y - 0.42) * c) * size];
  const joint = place(0, 0, 0), pleats = 8;
  m.patch(pleats, 1, [0, -side, 0], (u, v) => {
    if (!v) return [joint, mix(tint, LEAF_GREEN, 0.45)];
    const k = Math.round(u * pleats), w = (u * 2 - 1) * 1.14, r = k === pleats / 2 ? 0.62 : 1 - 0.1 * (u * 2 - 1) ** 2;
    return [place(Math.sin(w) * r, Math.cos(w) * r, 0.008), dim(tint, k % 2 ? 1.2 : 0.8)];
  });
  m.patch(1, 1, [0, -side, 0], (u, v) => [place((u - 0.5) * 0.07 + 0.14 * v * v, 0.04 - 0.74 * v, 0), dim(tint, 0.75)]);
}

function reliefs(m: Lining): void {
  const [h0, h1] = MURAL_H, edge = 0.03, fract = (x: number) => x - Math.floor(x);
  for (const [side, a, b] of MURALS) {
    m.patch(1, 2, [0, -side, 0], (u, v) => [[a + (b - a) * u, wallT(side, 0.018), h0 + (h1 - h0) * v], mix(GLAZE, GLAZE_LIT, v * v)]);
    m.bar(side, a - edge, a, h0 - edge, h1, 0.046, GOLD);
    m.bar(side, b, b + edge, h0 - edge, h1, 0.046, GOLD);
    m.bar(side, a, b, h0 - edge, h0, 0.046, GOLD);
    // The picture light: a bronze trough, lit underneath.
    m.bar(side, a - edge, b + edge, h1, h1 + 0.05, 0.1, BRONZE, OPAL);
    // Leaves adrift in one long rising and falling current, large in the current and small beside it.
    const placed: Array<readonly [number, number, number]> = [], want = Math.round((b - a) * 7.5);
    for (let k = 0; placed.length < want && k < want * 8; k++) {
      const s = a + fract(k * 0.618034 + 0.21) * (b - a), off = (fract(k * 0.7548777 + 0.37) - 0.5) * 1.02;
      const h = 1.83 + 0.2 * Math.sin(s * 0.62 + (side > 0 ? 0.4 : 2.2)) + off;
      const size = (0.085 + 0.055 * fract(k * 0.5698403)) * (1.15 - 0.7 * Math.abs(off)), pad = size * 1.3;
      if (s < a + pad || s > b - pad || h < h0 + pad || h > h1 - pad) continue;
      if (placed.some(([x, y, r]) => Math.hypot(x - s, y - h) < (r + size) * 0.85)) continue;
      // Gold in the middle of the walk, amber to the north; three depths, so touching leaves never share a plane.
      const tint = mix(LEAF_GOLD, LEAF_AMBER, smooth(0.45, 1.05, s / 28.4 + 0.4 * (fract(k * 0.3247) - 0.5)));
      leaf(m, side, s, h, size, (fract(k * 0.4142136) - 0.5) * 3.4 - 0.5, tint, 0.026 + 0.004 * (placed.length % 3));
      placed.push([s, h, size]);
    }
  }
}

/** Unlit vertex colour. From the street, the overview or far down the halls it is not drawn (the desktop's own limits). */
function liningMaterial(): THREE.MeshBasicMaterial {
  const material = new THREE.MeshBasicMaterial({
    name: "astra-ikb-link-low", vertexColors: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
  });
  const f = (v: number) => v.toFixed(4), mid = 14.4;
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace("#include <project_vertex>", `#include <project_vertex>
      vec3 linkEye = -(transpose(mat3(viewMatrix))*viewMatrix[3].xyz);
      if (linkEye.y>${f(FLOOR_Y + 3.7)} || linkEye.y<${f(FLOOR_Y - 2)} || distance(linkEye.xz,vec2(${f(OX + mid * DX)},${f(OZ + mid * DZ)}))>70.) gl_Position = vec4(0.,0.,2.,1.);`);
  };
  return material;
}

/** Dress the passage once per station load (phone tier). Returns a disposer, or null when there is nothing to do. */
export function dressLinkLow(root: THREE.Object3D): (() => void) | null {
  if (root.userData.astraIkbLinkLow || !root.userData.astraIkebukuro) return null;
  const m = new Lining();
  ceiling(m);
  wainscot(m);
  reliefs(m);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(m.pos, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(m.col, 3));
  geometry.setIndex(m.index);
  geometry.computeBoundingSphere();
  const lining = new THREE.Mesh(geometry, liningMaterial());
  lining.name = "astra-ikb-link-low";
  // Look only: never a walk, camera or skin target.
  lining.userData.astraSkin = false;
  lining.raycast = () => {};
  root.attach(lining);
  root.userData.astraIkbLinkLow = { tris: m.index.length / 3, draws: 1 };
  return () => {
    lining.removeFromParent();
    geometry.dispose();
    lining.material.dispose();
    delete root.userData.astraIkbLinkLow;
  };
}
