// Survey inspection only. Fits a steel channel, gasket and opaque glass to each measured bldg:Door
// (slot 3) and bldg:Window (slot 4) panel of the borrowed section mesh. Its index and positions are read
// once per lens and never written. Panel coordinates come from the integer millimetres the section was
// built from. Nothing here opens, labels or connects a panel: one that is not a single flat, measurable
// face keeps the previous finish.
import { BufferAttribute, BufferGeometry, type Mesh } from "three";

export const DOOR = 3, WINDOW = 4;
const K = 6;               // boundary segments per triangle: every vertex of a triangle can touch two
const PLANE = 6;           // mm, largest vertex offset from the fitted plane
const COPLANAR = .9986;    // cos 3°: edge-sharing triangles of one panel
const TILT = .5;           // |n.y| above this is floor-like, never framed
const SLIVER = .12;        // m, shortest bounding side that can still carry a frame
const BASE = .006;         // m above the panel's lowest point that still counts as its base edge
const STRAIGHT = .003;     // sin of the turn below which a boundary vertex only splits a straight edge
const FAR = 1e3;           // m, an unused segment slot
const FRAME = { [DOOR]: .042, [WINDOW]: .03 } as Record<number, number>; // m, steel channel width

type V3 = number[];
type Seg = [number, number, number, number, boolean]; // u0, v0, u1, v1 (m), base edge
type Tri = { v: number[]; w: number[]; n: V3; slot: number };
type Fit = { F: number; t: V3; seed: number; uv: Map<number, number[]>; near: Map<number, Seg[]> };
export type RevealStats = {
  panels: number; fitted: number; triangles: number; fittedTriangles: number; areaM2: number; fittedAreaM2: number;
  fallback: Record<"degenerate" | "tilted" | "nonPlanar" | "sliver" | "nonManifold" | "crowded", number>;
};

const sub = (a: V3, b: V3) => [a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!];
const dot = (a: V3, b: V3) => a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!;
const cross = (a: V3, b: V3) => [a[1]! * b[2]! - a[2]! * b[1]!, a[2]! * b[0]! - a[0]! * b[2]!, a[0]! * b[1]! - a[1]! * b[0]!];
const unit = (a: V3) => { const l = Math.hypot(...a); return l > 0 ? a.map(x => x / l) : null; };
const cross2 = (a: number[], b: number[], c: number[]) => (b[0]! - a[0]!) * (c[1]! - a[1]!) - (b[1]! - a[1]!) * (c[0]! - a[0]!);
function toSeg(p: number[], a: number[], b: number[]) {
  const bx = b[0]! - a[0]!, by = b[1]! - a[1]!, l = bx * bx + by * by;
  const t = l ? Math.min(1, Math.max(0, ((p[0]! - a[0]!) * bx + (p[1]! - a[1]!) * by) / l)) : 0;
  return Math.hypot(p[0]! - a[0]! - t * bx, p[1]! - a[1]! - t * by);
}
const inside = (p: number[], [a, b, c]: number[][]) => {
  const d = [cross2(a!, b!, p), cross2(b!, c!, p), cross2(c!, a!, p)];
  return !(d.some(x => x < 0) && d.some(x => x > 0));
};
// Two convex sets that do not overlap are closest at a vertex of one against the other.
function segTri(s: Seg, T: number[][]) {
  const a = [s[0], s[1]], b = [s[2], s[3]];
  if (inside(a, T) || inside(b, T)) return 0;
  return Math.min(...T.map(v => toSeg(v, a, b)), ...[a, b].flatMap(p => T.map((v, i) => toSeg(p, v, T[(i + 1) % 3]!))));
}

/** Panel-frame attributes for Door and Window triangles; null keeps the section's own Door/Window draw. */
export function surveyEyeReveal(section: Mesh<BufferGeometry>) {
  const src = section.geometry, pos = src.getAttribute("position"), index = src.index;
  const slots = src.groups.filter(g => g.materialIndex === DOOR || g.materialIndex === WINDOW);
  if (!index || !pos || !slots.length) return null;
  const weld = new Map<string, number>(), mm: number[] = [];
  const at = (i: number) => {
    // Section positions are float32 metres about a centre snapped to whole metres: rounding recovers the source mm.
    const p = [Math.round(pos.getX(i) * 1000), Math.round(pos.getY(i) * 1000), Math.round(pos.getZ(i) * 1000)], k = p.join();
    let w = weld.get(k);
    if (w === undefined) { weld.set(k, (w = mm.length / 3)); mm.push(...p); }
    return w;
  };
  const P = (w: number) => mm.slice(3 * w, 3 * w + 3);
  const tris: Tri[] = [];
  for (const slot of [DOOR, WINDOW]) for (const g of slots) {
    if (g.materialIndex !== slot) continue;
    for (let i = g.start; i + 2 < g.start + g.count; i += 3) {
      const v = [index.getX(i), index.getX(i + 1), index.getX(i + 2)], w = v.map(at);
      tris.push({ v, w, n: cross(sub(P(w[1]!), P(w[0]!)), sub(P(w[2]!), P(w[0]!))), slot });
    }
  }

  // Panels: triangles of one slot that share a welded edge and lie in the same plane.
  const parent = tris.map((_, i) => i);
  const find = (i: number) => { while (parent[i] !== i) i = parent[i] = parent[parent[i]!]!; return i; };
  const edges = new Map<string, number[]>();
  tris.forEach((t, i) => t.w.forEach((p, k) => {
    const q = t.w[(k + 1) % 3]!, key = `${t.slot}:${Math.min(p, q)},${Math.max(p, q)}`;
    (edges.get(key) ?? edges.set(key, []).get(key)!).push(i);
  }));
  for (const list of edges.values()) for (let a = 1; a < list.length; a++) {
    const p = tris[list[0]!]!.n, q = tris[list[a]!]!.n;
    if (dot(p, q) > COPLANAR * Math.hypot(...p) * Math.hypot(...q)) parent[find(list[a]!)] = find(list[0]!);
  }
  const panels = new Map<number, number[]>();
  tris.forEach((_, i) => { const r = find(i); (panels.get(r) ?? panels.set(r, []).get(r)!).push(i); });

  function fit(list: number[]): Fit | keyof RevealStats["fallback"] {
    const slot = tris[list[0]!]!.slot, N = [0, 0, 0], C = [0, 0, 0];
    let twice = 0;
    for (const i of list) {
      const t = tris[i]!, a = Math.hypot(...t.n);
      if (!a) return "degenerate";
      twice += a;
      for (let k = 0; k < 3; k++) { N[k] = N[k]! + t.n[k]!; C[k] = C[k]! + a * t.w.reduce((s, w) => s + mm[3 * w + k]!, 0) / 3; }
    }
    const n = unit(N);
    if (!n) return "degenerate";
    if (Math.abs(n[1]!) > TILT) return "tilted";
    const c = C.map(x => x / twice), ws = [...new Set(list.flatMap(i => tris[i]!.w))];
    if (ws.some(w => Math.abs(dot(sub(P(w), c), n)) > PLANE)) return "nonPlanar";
    // v follows the plumb line projected into the panel, u runs level across it.
    const b = unit([-n[0]! * n[1]!, 1 - n[1]! * n[1]!, -n[2]! * n[1]!])!, t = cross(b, n);
    const raw = ws.map(w => { const d = sub(P(w), c); return [dot(d, t) / 1000, dot(d, b) / 1000]; });
    const u0 = Math.min(...raw.map(p => p[0]!)), v0 = Math.min(...raw.map(p => p[1]!));
    const uv = new Map(ws.map((w, i) => [w, [raw[i]![0]! - u0, raw[i]![1]! - v0]]));
    const W = Math.max(...[...uv.values()].map(p => p[0]!)), H = Math.max(...[...uv.values()].map(p => p[1]!));
    if (Math.min(W, H) < SLIVER) return "sliver";

    const use = new Map<string, number[]>();
    for (const i of list) tris[i]!.w.forEach((p, k) => {
      const q = tris[i]!.w[(k + 1) % 3]!, key = `${Math.min(p, q)},${Math.max(p, q)}`, e = use.get(key);
      if (e) e[2] = e[2]! + 1; else use.set(key, [p, q, 1]);
    });
    if ([...use.values()].some(e => e[2]! > 2)) return "nonManifold";
    let bound = [...use.values()].filter(e => e[2] === 1).map(e => [e[0]!, e[1]!]);
    // Merge boundary vertices that only split a straight edge, so a measured run counts as one segment.
    const adj = new Map<number, number[]>();
    for (const [p, q] of bound) { (adj.get(p!) ?? adj.set(p!, []).get(p!)!).push(q!); (adj.get(q!) ?? adj.set(q!, []).get(q!)!).push(p!); }
    if ([...adj.values()].every(a => a.length === 2)) {
      const seen = new Set<number>(), out: number[][] = [];
      for (const s of adj.keys()) {
        if (seen.has(s)) continue;
        const loop: number[] = [];
        for (let prev = -1, cur = s; !seen.has(cur);) {
          seen.add(cur); loop.push(cur);
          const [x, y] = adj.get(cur)!, next = x !== prev ? x! : y!;
          prev = cur; cur = next;
        }
        const L = loop.length, keep = loop.filter((w, i) => {
          const a = uv.get(loop[(i + L - 1) % L]!)!, o = uv.get(w)!, z = uv.get(loop[(i + 1) % L]!)!;
          const e1 = [o[0]! - a[0]!, o[1]! - a[1]!], e2 = [z[0]! - o[0]!, z[1]! - o[1]!];
          return Math.abs(e1[0]! * e2[1]! - e1[1]! * e2[0]!) > STRAIGHT * Math.hypot(...e1) * Math.hypot(...e2) || e1[0]! * e2[0]! + e1[1]! * e2[1]! < 0;
        });
        const k = keep.length >= 3 ? keep : loop;
        k.forEach((w, i) => out.push([w, k[(i + 1) % k.length]!]));
      }
      bound = out;
    }
    const segs: Seg[] = bound.map(([p, q]) => {
      const a = uv.get(p!)!, z = uv.get(q!)!;
      return [a[0]!, a[1]!, z[0]!, z[1]!, slot === DOOR && Math.max(a[1]!, z[1]!) <= BASE];
    });
    // A segment matters to a triangle only within reach of the frame band, or of the plinth for a base edge.
    const F = Math.min(FRAME[slot]!, .16 * Math.min(W, H)), reach = (s: Seg) => (s[4] ? 2.7 * F : 1.3 * F) + .025;
    const near = new Map<number, Seg[]>();
    for (const i of list) {
      const T = tris[i]!.w.map(w => uv.get(w)!);
      const got = segs.map(s => [s, segTri(s, T)] as const).filter(([s, d]) => d < reach(s));
      if (got.length > K) return "crowded";
      near.set(i, got.sort((x, y) => +y[0][4] - +x[0][4] || x[1] - y[1]).map(([s]) => s));
    }
    const seed = ((Math.imul(Math.round(c[0]!), 73856093) ^ Math.imul(Math.round(c[1]!), 19349663) ^ Math.imul(Math.round(c[2]!), 83492791)) >>> 0) / 2 ** 32;
    return { F, t, seed, uv, near };
  }

  const stats: RevealStats = { panels: panels.size, fitted: 0, triangles: tris.length, fittedTriangles: 0, areaM2: 0, fittedAreaM2: 0,
    fallback: { degenerate: 0, tilted: 0, nonPlanar: 0, sliver: 0, nonManifold: 0, crowded: 0 } };
  const fits = new Map<number, Fit>();
  for (const list of panels.values()) {
    const f = fit(list), area = list.reduce((s, i) => s + Math.hypot(...tris[i]!.n), 0) / 2e6;
    stats.areaM2 += area;
    if (typeof f === "string") { stats.fallback[f]++; continue; }
    stats.fitted++; stats.fittedTriangles += list.length; stats.fittedAreaM2 += area;
    for (const i of list) fits.set(i, f);
  }
  if (!stats.fitted) return null;

  // Detached, unwelded copy: every vertex carries its own panel frame. Positions are the borrowed
  // float32 values, copied bit for bit, so depth matches the section exactly.
  const n = tris.length * 3, position = new Float32Array(3 * n), panel = new Float32Array(4 * n), axis = new Float32Array(4 * n);
  const seg = Array.from({ length: K }, () => new Float32Array(4 * n));
  const geometry = new BufferGeometry();
  geometry.name = "survey-eye-reveal";
  const slotOf = (i: number) => tris[i]!.slot === DOOR ? 0 : 1; // material 0 Door, 1 Window
  let group = 0;
  tris.forEach((t, i) => {
    if (i && tris[i - 1]!.slot !== t.slot) { geometry.addGroup(3 * group, 3 * (i - group), slotOf(i - 1)); group = i; }
    const f = fits.get(i), near = f?.near.get(i) ?? [];
    for (let k = 0; k < 3; k++) {
      const o = 3 * i + k;
      position.set([pos.getX(t.v[k]!), pos.getY(t.v[k]!), pos.getZ(t.v[k]!)], 3 * o);
      if (!f) continue;
      const q = f.uv.get(t.w[k]!)!;
      panel.set([q[0]!, q[1]!, f.F, near.filter(s => s[4]).length], 4 * o);
      axis.set([...f.t, f.seed], 4 * o);
      seg.forEach((a, j) => a.set(near[j] ? near[j]!.slice(0, 4) as number[] : [FAR, FAR, FAR, FAR], 4 * o));
    }
  });
  geometry.addGroup(3 * group, 3 * (tris.length - group), slotOf(tris.length - 1));
  geometry.setAttribute("position", new BufferAttribute(position, 3));
  geometry.setAttribute("aPanel", new BufferAttribute(panel, 4));
  geometry.setAttribute("aAxis", new BufferAttribute(axis, 4));
  seg.forEach((a, j) => geometry.setAttribute(`aSeg${j}`, new BufferAttribute(a, 4)));
  return { geometry, stats, dispose() { geometry.dispose(); } };
}

// Fragment helpers for the fitted path. They read only the panel frame, the fragment's own world
// position and the camera: no entry datum or heading, so a panel looks the same from any entrance.
// Every detail is a box-filtered coverage of an exact distance, so sub-pixel lines fade to their mean.
export const REVEAL_GLSL = /* glsl */ `
#ifdef REVEAL
  varying vec4 vPanel, vAxis, vSeg0, vSeg1, vSeg2, vSeg3, vSeg4, vSeg5;
  vec3 rvNear(vec2 q, vec4 s) {
    vec2 a = q - s.xy, b = s.zw - s.xy;
    vec2 o = a - b * clamp(dot(a, b) / max(dot(b, b), 1e-12), 0., 1.);
    return vec3(o, length(o));
  }
  void rvTake(vec3 s, float base, inout vec3 nr, inout float second, inout float plinth) {
    if (s.z < nr.z) { second = nr.z; nr = s; } else second = min(second, s.z);
    if (base > 0.) plinth = min(plinth, s.z);
  }
  float rvUnder(float x, float edge, float px) { return clamp((edge - x) / px + .5, 0., 1.); }
  float rvBand(float x, float a, float b, float px) { return clamp((min(x + .5 * px, b) - max(x - .5 * px, a)) / px, 0., 1.); }
  float rvSheen(vec3 n, vec3 V) {
    vec3 r = reflect(-V, n);
    return .33 + .32 * pow(abs(r.y), .28) + .28 * pow(clamp(1. - abs(r.y - .44), 0., 1.), 18.);
  }
  vec3 revealFinish(bool door, vec3 tone) {
    vec3 V = cameraPosition - W;
    float d = length(V);
    V /= max(.01, d);
    vec3 N = normalize(cross(dFdx(W), dFdy(W)));
    N = dot(N, V) < 0. ? -N : N;
    vec3 T = normalize(vAxis.xyz), B = normalize(vec3(0., 1., 0.) - N * N.y);
    vec2 q = vPanel.xy;
    float F = max(vPanel.z, 1e-4), nb = vPanel.w;
    vec3 nr = vec3(0., 0., 1e4);
    float second = 1e4, plinth = 1e4;
    rvTake(rvNear(q, vSeg0), nb - .5, nr, second, plinth);
    rvTake(rvNear(q, vSeg1), nb - 1.5, nr, second, plinth);
    rvTake(rvNear(q, vSeg2), nb - 2.5, nr, second, plinth);
    rvTake(rvNear(q, vSeg3), nb - 3.5, nr, second, plinth);
    rvTake(rvNear(q, vSeg4), nb - 4.5, nr, second, plinth);
    rvTake(rvNear(q, vSeg5), nb - 5.5, nr, second, plinth);
    float e = nr.z, G = .12 * F, lip = .07 * F, P = door ? 2.5 * F : -1.;
    float g = min(e - F, plinth - P);
    float pe = max(fwidth(e), 1e-5), pp = max(fwidth(plinth), 1e-5), pg = max(fwidth(g), 1e-5);
    float pm = max(fwidth(second - e), 1e-5);
    vec3 I = (T * nr.x + B * nr.y) / max(e, 1e-5); // inward across the nearest measured edge
    // Hairline steel channel: both lips roll their own way and catch the lamps from either side.
    vec3 steelTone = mix(vec3(.52, .53, .52), tone, .1);
    float lipA = rvBand(e, 0., lip, pe), lipB = rvBand(e, F - lip, F, pe);
    float groove = rvBand(e, .4 * F, .6 * F, pe), mitre = rvBand(second - e, 0., .0007, pm);
    vec3 steel = steelTone * (rvSheen(N, V) * (1. - lipA - lipB) * (1. - .22 * groove - .3 * mitre)
      + 1.3 * (lipA * rvSheen(normalize(.55 * N - .83 * I), V) + lipB * rvSheen(normalize(.55 * N + .83 * I), V)));
    vec3 kick = vec3(.10, .104, .108) * rvSheen(N, V) * 1.2
      + .5 * steelTone * rvBand(plinth, P - lip, P, pp) * rvSheen(normalize(.55 * N + .83 * B), V);
    vec3 gasket = vec3(.022, .024, .025) * (1. + .3 * rvSheen(N, V));
    // Opaque station glass: tinted body under Fresnel with a faint, blurred ghost of ceiling lamp
    // strips on a virtual ceiling 2.6 m above the panel base, in the panel's own frame.
    vec3 R = reflect(-V, N);
    float fres = .04 + .96 * pow(1. - clamp(dot(N, V), 0., 1.), 5.);
    vec3 body = door ? mix(vec3(.058, .062, .064), tone * .2, .22) : mix(vec3(.042, .052, .058), tone * .22, .5);
    body *= .95 + .1 * vAxis.w;
    vec3 env = mix(vec3(.24, .23, .205), vec3(.563, .592, .59), smoothstep(-.3, .4, R.y));
    vec3 hit = R * (max(.35, 2.6 - q.y) / max(R.y, .06));
    float ghost = lamp(vec2(dot(hit, T) + q.x, dot(hit, N)) + vAxis.w * vec2(1.7, 1.1), .05 + min(d * .02, .2)) * smoothstep(.03, .2, R.y);
    vec3 glass = body * (1. - fres) + fres * (env + vec3(1., .978, .945) * ghost * 1.3);
    glass *= 1. - .4 * (1. - smoothstep(G, G + .018, g)) * (1. - smoothstep(.006, .02, pg));
    vec3 c = mix(glass, gasket, rvUnder(g, G, pg));
    c = mix(c, kick, door ? rvUnder(plinth, P, pp) : 0.);
    c = mix(c, steel, rvUnder(e, F, pe));
    return c * (.9 + .08 * abs(N.x));
  }
#endif
`;
