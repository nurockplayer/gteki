// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors

import * as THREE from "three";

/**
 * PLATEAU underground section for the tabletop preview. It supplies no routes, places, labels or graph.
 * xyz: flat signed-integer millimetre triples in station ENU (E, N, TP), shared by all index sets.
 * floor/wall/fitment: zero-based triangle index triples (FloorSurface, InteriorWallSurface, installations).
 * Optional Door and Window closure faces describe the survey only. They do not imply traversable openings.
 */
export type SectionData = {
  schema: "gteki.plateau.section/1";
  sourceSha256: string;
  origin: [number, number, number];
  xyz: number[];
  floor: number[];
  wall: number[];
  fitment: number[];
  door?: number[];
  window?: number[];
};

// JGD2011 latitude, longitude, orthometric TP. Keep each survey in its own frame.
const ORIGIN = {
  ikebukuro: [35.7297, 139.7114, 0],
  shinjuku: [35.687, 139.6994, 0],
} as const;
export type SectionStation = keyof typeof ORIGIN;
const SETS = ["floor", "wall", "fitment", "door", "window"] as const;
const EPS = 5e-4; // m, half a source millimetre: surfaces lying exactly on a band limit stay visible
const FAR = 1e6;
const CREASE = Math.cos(THREE.MathUtils.degToRad(30));
// sRGB hex; THREE.Color stores them in the linear working space and colorspace_fragment encodes the output.
const TONES: [number, number][] = [
  [0xeae3d6, 0xd9ccb4], // floor: pale limestone (north-west) to warm limestone (south-east)
  [0xf3eee5, 0x4b4743], // wall: cream card, graphite contact
  [0xb89358, 0x3e7c78], // fitment: brass tops, teal faces
  [0x4a4642, 0x4a4642], // edge: graphite hairline
  [0x61a39b, 0x22545b], // door: satin teal
  [0xd1eef8, 0x76a8c3], // window: cool blue glazing
];
const CUT = 0x2b2926;

const VERT = /* glsl */ `
attribute float aShade;
varying vec3 vP;
varying float vS;
#if KIND >= 4
varying vec3 vEye;
#endif
void main() {
  vP = position;
  vS = aShade;
#if KIND >= 4
  // The survey is translated only. Look back toward the camera in the same E, TP, -N frame.
  vEye = isOrthographic ? vec3(viewMatrix[0].z, viewMatrix[1].z, viewMatrix[2].z)
                        : cameraPosition - (modelMatrix * vec4(position, 1.0)).xyz;
#endif
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

// Positions are local (recentred) metres, so derivatives, joints and band tests keep precision on mobile GPUs.
const FRAG = /* glsl */ `
uniform float uLow, uHigh, uInvRise;
uniform vec3 uA, uB, uInk;
uniform vec4 uFrame; // plan mid x, plan mid z, 1 / half plan extent, lowest local y
varying vec3 vP;
varying float vS;
#if KIND >= 4
varying vec3 vEye;
#endif
const vec3 KEY = vec3(-0.55, 0.7, -0.45); // soft key from the north-west, above
void main() {
  if (vP.y < uLow || vP.y > uHigh) discard;
  vec3 c = uA;
#if KIND != 3
  float lift = mix(0.86, 1.0, clamp((vP.y - uFrame.w) * uInvRise, 0.0, 1.0)); // deeper levels sit darker
#if KIND == 0
  vec2 q = vP.xz, w = max(fwidth(q), vec2(1e-5));
  c = mix(uA, uB, clamp(dot(q - uFrame.xy, vec2(0.7071)) * uFrame.z * 0.5 + 0.5, 0.0, 1.0));
  vec2 g = abs(fract(q - 0.5) - 0.5) / w, G = abs(fract(q * 0.1 - 0.5) - 0.5) / (w * 0.1);
  float px = max(w.x, w.y);
  c *= (1.0 - 0.07 * (1.0 - min(min(g.x, g.y), 1.0)) * (1.0 - smoothstep(0.03, 0.12, px))
             - 0.09 * (1.0 - min(min(G.x, G.y), 1.0)) * (1.0 - smoothstep(0.3, 1.2, px))) * lift;
#else
  vec3 n = normalize(cross(dFdx(vP), dFdy(vP)));
  float lit = (0.8 + 0.2 * abs(dot(n, KEY))) * lift;
#if KIND == 1
  c = mix(uA * lit, uB, 0.4 * vS * vS * vS);
#elif KIND == 2
  c = mix(uB, uA, abs(n.y)) * lit * (1.0 - 0.3 * vS * vS * vS);
#else
  // Opaque studio reflections: broad cool sky and a soft, narrow strip of light.
  // Anchor the strip in metres across triangles and fade it before it can alias at station scale.
  vec3 eye = normalize(vEye), r = reflect(-eye, n);
  float rim = 1.0 - min(abs(dot(eye, n)), 1.0);
  float sky = smoothstep(-0.95, 0.45, r.y);
  vec3 axis = vec3(0.67, 0.28, 0.74);
  float phase = dot(vP, axis) + 0.18 * dot(r.xz, vec2(-0.64, 0.77));
  float dist = abs(fract(phase / 1.83 + 0.5) - 0.5) * 1.83;
  float px = max(dot(fwidth(vP), axis), 1e-5);
  float glint = (1.0 - smoothstep(0.0, 0.055 + 0.5 * px, dist)) * min(1.0, 0.055 / px);
  float halo = 1.0 - smoothstep(0.0, 0.32, dist);
  float detail = 1.0 - smoothstep(0.06, 0.35, px);
#if KIND == 4
  c = mix(uB, uA, 0.12 + 0.56 * sky + 0.22 * rim) * lit;
  c = mix(c, vec3(0.73, 0.95, 0.90) * lift, (0.11 * glint + 0.035 * halo) * detail);
#else
  c = mix(uB, uA, 0.16 + 0.52 * sky + 0.32 * rim * rim) * lit;
  c = mix(c, vec3(0.88, 0.97, 1.0) * lift, 0.28 * rim * rim + (0.32 * glint + 0.14 * halo) * detail);
#endif
#endif
  float d = min(uHigh - vP.y, vP.y - uLow) / max(fwidth(vP.y), 1e-5);
  c = mix(c, uInk, 0.9 * (1.0 - smoothstep(0.75, 1.75, d)) * step(abs(n.y), 0.9));
#endif
#endif
  gl_FragColor = vec4(c, 1.0);
#include <colorspace_fragment>
}`;

function check(d: SectionData, station: SectionStation): number {
  const fail = (what: string): never => { throw new Error(`[${station}-section] invalid ${what}`); };
  if (d?.schema !== "gteki.plateau.section/1") fail("schema");
  if (typeof d.sourceSha256 !== "string" || !/^[0-9a-f]{64}$/i.test(d.sourceSha256)) fail("sourceSha256");
  const expected = ORIGIN[station];
  if (!Array.isArray(d.origin) || d.origin.length !== 3 || !expected || expected.some((v, i) => v !== d.origin[i])) fail("origin");
  const n = (d.xyz?.length ?? 0) / 3;
  if (!Array.isArray(d.xyz) || !n || !Number.isInteger(n) || !d.xyz.every(Number.isSafeInteger)) fail("xyz");
  for (const k of SETS) {
    const t = d[k];
    if (t === undefined && (k === "door" || k === "window")) continue;
    if (!Array.isArray(t) || t.length % 3 || !t.every((i) => Number.isInteger(i) && i >= 0 && i < n)) fail(k);
  }
  return n;
}

// Sidecar for the ground-level survey view only. Closure faces limit the viewer,
// but do not become invented walls or enter the section picker.
type Envelope = Pick<SectionData, "sourceSha256" | "origin" | "xyz"> & {
  schema: "gteki.plateau.envelope/1";
  ceiling: number[];
  closure: number[];
};

export function surveyEnvelope(d: Envelope, survey: SectionData, station: SectionStation): THREE.BufferGeometry {
  if (d.schema !== "gteki.plateau.envelope/1" || d.sourceSha256 !== survey.sourceSha256 ||
      !d.ceiling?.length || !d.closure?.length) throw new Error(`[${station}] invalid survey envelope`);
  // Apply exactly the same millimetre, index and station checks as the cutaway.
  const n = check({ schema: "gteki.plateau.section/1", sourceSha256: d.sourceSha256, origin: d.origin,
    xyz: d.xyz, floor: d.ceiling, wall: d.closure, fitment: [] }, station);
  const p = new Float32Array(n * 3);
  for (let i = 0; i < p.length; i += 3) {
    p[i] = d.xyz[i]! / 1000;
    p[i + 1] = d.xyz[i + 2]! / 1000;
    p[i + 2] = -d.xyz[i + 1]! / 1000;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(p, 3));
  g.setIndex(d.ceiling.concat(d.closure));
  g.addGroup(0, d.ceiling.length, 0);
  g.addGroup(d.ceiling.length, d.closure.length, 1);
  return g;
}

export function buildUndergroundSection(data: SectionData, station: SectionStation): {
  root: THREE.Group;
  origin: readonly [number, number, number];
  bounds: THREE.Box3;
  slice(lowTP: number, highTP: number): void;
  bandBounds(lowTP: number, highTP: number): THREE.Box3 | null;
  bandOutline(lowTP: number, highTP: number): THREE.Vector3[];
  dispose(): void;
} {
  const n = check(data, station);
  const { xyz, floor, wall, fitment, door = [], window: panes = [] } = data;
  const E = (i: number) => xyz[3 * i]!, N = (i: number) => xyz[3 * i + 1]!, T = (i: number) => xyz[3 * i + 2]!;

  // (x, y, z) = (E, TP, -N) metres; geometry is stored about a centre snapped to 10 m in plan so joints stay world-aligned.
  const bounds = new THREE.Box3(), v = new THREE.Vector3();
  for (let i = 0; i < n; i++) bounds.expandByPoint(v.set(E(i) / 1000, T(i) / 1000, -N(i) / 1000));
  const mid = bounds.getCenter(new THREE.Vector3()), size = bounds.getSize(new THREE.Vector3());
  const c = new THREE.Vector3(Math.round(mid.x / 10) * 10, Math.round(mid.y), Math.round(mid.z / 10) * 10);
  const pos = new Float32Array(3 * n);
  for (let i = 0; i < n; i++) pos.set([E(i) / 1000 - c.x, T(i) / 1000 - c.y, -N(i) / 1000 - c.z], 3 * i);

  // Topology on welded millimetre positions (rendering keeps the original vertices).
  const canon = new Int32Array(n), seen = new Map<string, number>();
  for (let i = 0; i < n; i++) {
    const k = `${E(i)},${N(i)},${T(i)}`;
    canon[i] = seen.get(k) ?? (seen.set(k, i), i);
  }

  // Contact cue: a wall/fitment vertex at the foot of every sloped or vertical triangle it touches.
  const foot = new Float64Array(n).fill(Infinity);
  for (const tris of [wall, fitment]) for (let t = 0; t < tris.length; t += 3) {
    const tri = [tris[t]!, tris[t + 1]!, tris[t + 2]!], lo = Math.min(...tri.map(T));
    if (lo === Math.max(...tri.map(T))) continue;
    for (const i of tri) foot[canon[i]!] = Math.min(foot[canon[i]!]!, lo);
  }
  const shade = new Uint8Array(n);
  for (let i = 0; i < n; i++) if (T(i) === foot[canon[i]!]) shade[i] = 255; // floor-only vertices keep Infinity

  // One welded line pass for floors, walls and opening perimeters. Separate topology per surface class
  // retains a flush reveal; the shared key removes duplicate jambs. Hide coplanar triangulation diagonals.
  const lines: number[] = [], drawn = new Set<number>();
  for (const tris of [floor, wall, door, panes]) {
    const at = new Map<number, [number, number, number, number]>(); // first unit normal, triangle count
    for (let t = 0; t < tris.length; t += 3) {
      const [a, b, d] = [tris[t]!, tris[t + 1]!, tris[t + 2]!].map((i) => canon[i]!) as [number, number, number];
      const u = [E(b) - E(a), N(b) - N(a), T(b) - T(a)], w = [E(d) - E(a), N(d) - N(a), T(d) - T(a)];
      const nx = u[1]! * w[2]! - u[2]! * w[1]!, ny = u[2]! * w[0]! - u[0]! * w[2]!, nz = u[0]! * w[1]! - u[1]! * w[0]!;
      const len = Math.hypot(nx, ny, nz);
      if (!len) continue;
      for (const [p, q] of [[a, b], [b, d], [d, a]] as const) {
        const key = Math.min(p, q) * n + Math.max(p, q), e = at.get(key);
        if (!e) at.set(key, [nx / len, ny / len, nz / len, 1]);
        else if (++e[3] === 2 && Math.abs(e[0] * nx + e[1] * ny + e[2] * nz) / len < CREASE) e[3] = 3; // crease
      }
    }
    for (const [key, e] of at) {
      if (e[3] !== 2 && !drawn.has(key)) { drawn.add(key); lines.push(Math.floor(key / n), key % n); }
    }
  }

  const toIndex = (a: number[]) => (n > 65535 ? new Uint32Array(a) : new Uint16Array(a));
  const position = new THREE.BufferAttribute(pos, 3), aShade = new THREE.BufferAttribute(shade, 1, true);
  const surf = new THREE.BufferGeometry(), edge = new THREE.BufferGeometry();
  const surfaces = [floor, wall, fitment, door, panes];
  const ix = new (n > 65535 ? Uint32Array : Uint16Array)(surfaces.reduce((sum, tris) => sum + tris.length, 0));
  let start = 0;
  surfaces.forEach((tris, slot) => {
    if (!tris.length) return;
    surf.addGroup(start, tris.length, slot);
    ix.set(tris, start);
    start += tris.length;
  });
  for (const [g, index] of [[surf, ix], [edge, toIndex(lines)]] as const) {
    g.setAttribute("position", position); // one shared GPU buffer for surfaces and hairlines
    g.setAttribute("aShade", aShade);
    g.setIndex(new THREE.BufferAttribute(index, 1));
  }

  // Test area once in integer source coordinates. Recentred float32 positions can turn a
  // collinear triple into a sliver. Keep the exact index buffers for the render passes.
  const hasArea = new Uint8Array(ix.length / 3);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), d = new THREE.Vector3();
  for (let t = 0; t < ix.length; t += 3) {
    a.fromArray(xyz, 3 * ix[t]!);
    b.fromArray(xyz, 3 * ix[t + 1]!).sub(a);
    d.fromArray(xyz, 3 * ix[t + 2]!).sub(a);
    if (b.cross(d).lengthSq() > 0) hasArea[t / 3] = 1;
  }

  function band(lowTP: number, highTP: number) {
    if (Number.isNaN(lowTP) || Number.isNaN(highTP)) throw new RangeError(`[${station}-section] slice band is NaN`);
    return [Math.max(Math.min(lowTP, highTP) - c.y - EPS, -FAR), Math.min(Math.max(lowTP, highTP) - c.y + EPS, FAR)] as const;
  }

  function visitBand(lowTP: number, highTP: number, include: (point: THREE.Vector3) => void) {
    const [lo, hi] = band(lowTP, highTP);
    // Extrema of a clipped triangle occur at surviving vertices or its edges' plane
    // crossings. Reuse the four scratch vectors and accumulate directly in local space.
    function clip(p: THREE.Vector3, q: THREE.Vector3) {
      if (p.y >= lo && p.y <= hi) include(p);
      const y0 = Math.min(p.y, q.y), y1 = Math.max(p.y, q.y);
      if (y0 < lo && y1 > lo) include(v.lerpVectors(p, q, (lo - p.y) / (q.y - p.y)));
      if (y0 < hi && y1 > hi) include(v.lerpVectors(p, q, (hi - p.y) / (q.y - p.y)));
    }
    for (let t = 0; t < ix.length; t += 3) {
      if (!hasArea[t / 3]) continue;
      a.fromArray(pos, 3 * ix[t]!);
      b.fromArray(pos, 3 * ix[t + 1]!);
      d.fromArray(pos, 3 * ix[t + 2]!);
      const min = Math.min(a.y, b.y, d.y), max = Math.max(a.y, b.y, d.y);
      if (min >= lo && max <= hi) { include(a); include(b); include(d); }
      else if (min < hi && max > lo) { clip(a, b); clip(b, d); clip(d, a); }
    }
  }

  function bandBounds(lowTP: number, highTP: number) {
    const box = new THREE.Box3();
    visitBand(lowTP, highTP, (p) => box.expandByPoint(p));
    return box.isEmpty() ? null : box.translate(c);
  }

  function bandOutline(lowTP: number, highTP: number): THREE.Vector3[] {
    // Only on a framing request. Use the visible extent so stray or clipped vertices
    // cannot collapse a long diagonal passage into a single coarse bounding box.
    const box = bandBounds(lowTP, highTP);
    if (!box) return [];
    const axis = box.max.x - box.min.x >= box.max.z - box.min.z ? "x" : "z";
    const strips = 120, bins = new Array<THREE.Box3 | undefined>(strips);
    const base = box.min[axis] - c[axis], width = box.max[axis] - box.min[axis];
    const scale = width > 0 ? strips / width : 0;
    visitBand(lowTP, highTP, (p) => {
      const i = Math.min(strips - 1, Math.max(0, Math.floor((p[axis] - base) * scale)));
      (bins[i] ??= new THREE.Box3()).expandByPoint(p);
    });
    // Each clipped vertex is in one box, so the convex hull of all box corners
    // encloses every clipped face at any camera angle. At most 120 × 8 points.
    const points: THREE.Vector3[] = [];
    for (const bin of bins) {
      if (!bin) continue;
      const { min, max } = bin.translate(c);
      for (let i = 0; i < 8; i++) {
        if ((i & 1 && min.x === max.x) || (i & 2 && min.y === max.y) || (i & 4 && min.z === max.z)) continue;
        points.push(new THREE.Vector3(i & 1 ? max.x : min.x, i & 2 ? max.y : min.y, i & 4 ? max.z : min.z));
      }
    }
    return points;
  }

  const shared = {
    uLow: { value: -FAR }, uHigh: { value: FAR }, uInk: { value: new THREE.Color(CUT) },
    uFrame: { value: new THREE.Vector4(mid.x - c.x, mid.z - c.z, 2 / Math.max(size.x, size.z, 1), bounds.min.y - c.y) },
    uInvRise: { value: 1 / Math.max(size.y, 1) },
  };
  // Keep the original shader kinds (3 is the independent edge pass). Mesh slots 3 and 4
  // hold Door and Window respectively, even if this station has windows but no doors.
  const kinds = panes.length ? 6 : door.length ? 5 : 4;
  const mats = TONES.slice(0, kinds).map(([a, b], kind) => {
    // Bias coplanar solids behind the closures, with the graphite outline nearest.
    const bias = kind === 3 ? 0 : kind >= 4 ? kinds - kind : kinds - 3;
    return new THREE.ShaderMaterial({
      name: `${station === "ikebukuro" ? "Ikebukuro" : "Shinjuku"}Section${["Floor", "Wall", "Fitment", "Edge", "Door", "Window"][kind]}`,
      defines: { KIND: kind },
      uniforms: { ...shared, uA: { value: new THREE.Color(a) }, uB: { value: new THREE.Color(b) } },
      vertexShader: VERT, fragmentShader: FRAG,
      side: THREE.DoubleSide, toneMapped: false, fog: false,
      polygonOffset: bias > 0, polygonOffsetFactor: 1, polygonOffsetUnits: bias,
    });
  });

  const mesh = new THREE.Mesh(surf, [...mats.slice(0, 3), ...mats.slice(4)]), hair = new THREE.LineSegments(edge, mats[3]!);
  mesh.name = `${station}-section-surfaces`; hair.name = `${station}-section-edges`; hair.renderOrder = 1;
  const root = new THREE.Group();
  root.name = `${station}-underground-section`;
  root.userData = { preview: "section", sourceSha256: data.sourceSha256 };
  for (const o of [mesh, hair]) { o.position.copy(c); o.updateMatrix(); o.matrixAutoUpdate = false; root.add(o); }

  return {
    root,
    origin: data.origin,
    bounds,
    bandBounds,
    bandOutline,
    slice(lowTP, highTP) {
      [shared.uLow.value, shared.uHigh.value] = band(lowTP, highTP);
    },
    dispose() {
      root.removeFromParent();
      root.clear();
      surf.dispose();
      edge.dispose();
      for (const m of mats) m.dispose();
    },
  };
}
