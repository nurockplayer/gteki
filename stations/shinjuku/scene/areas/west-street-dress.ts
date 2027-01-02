import polygonClipping from "polygon-clipping";
import * as THREE from "three";
import { glass, material, type Kit } from "../../../../apps/web/src/grand/kit.ts";
import { inside, type P2 } from "../../../../apps/web/src/grand/nav.ts";
import { type Block, S, WORKS } from "../../../../apps/web/src/grand/plan.ts";
import surface from "../../data/surface.json" with { type: "json" };
import walks from "../../data/west-street-walks.json" with { type: "json" };
import { stableHypot } from "../stable-hypot.ts";

/**
 * Illustrative street dressing for the west side streets (#2527, first slice): kerbs along the road edges, a
 * white edge line just inside each kerb, dashed lane lines, a guard rail along the corridor pavement, and one
 * zebra crossing at the edge of the west plaza. Positions come from the road shapes already in the area and the
 * proportions in astraShinjukuStreet.ts, not from a survey. Decoration only: no colliders, no navigation, no
 * new walkable surface, and no texture or download.
 */

export interface DressMark { kind: "kerb" | "edge" | "dash" | "stripe" | "pave" | "apron" | "taper"; a: P2; b: P2; width: number }
export interface DressRail { a: P2; b: P2; width: number; posts: number }
export interface WestStreetDress { marks: DressMark[]; rails: DressRail[] }

/** A clipping failure names its source road and cause; tests fail on it, production reports it and skips only that road. */
function reportClipError(id: string, cause: unknown): void {
  const why = cause instanceof Error ? cause.message : String(cause);
  if (import.meta.env?.MODE === "test") throw new Error(`west street clipping failed for road ${id}: ${why}`, { cause });
  console.error(`west street clipping failed for road ${id}: ${why}`);
}

const KERB = 0xaba79f, KERB_FACE = 0x6f6b63, LINE = 0xd6d4cc, STEEL = 0xb4bec3, DARK = 0x21313b, GOLD = 0xe9ad36, PANEL = 0x536178;
const WALK_STONE = 0xb8b0a1;
/** Kerb height and width, paint lift and rail proportions, as in astraShinjukuStreet.ts. */
const KERB_Y = 0.035, KERB_H = 0.19, KERB_W = 0.2, PAINT_Y = 0.02, KERB_TOP = KERB_Y + KERB_H / 2;
// Illustrative walking strip on the west side leading from Exit 1 to the west plaza: the kerb line is 1.2 m clear of
// every stored walk and inferred from the road shapes, not surveyed. Its wider walking-side gap (w about 157–182)
// spans both the stored walks and the rounded routes planned in the area test.
const WALK_SIDE_U = -147.8, WALK_WEST_END = 142.4, TAPER_LEN = 1.0, WALK_SIDE_CUT = 2.5;
const RAIL_OFF = 0.4, RAIL_POST_MAX = 1.43, RAIL_REACH = 60, RAIL_SHORTEST = 2.2, EXIT_CLEAR = 6;
const LANE_IN = 3.25, LANES = 5, LANE_GAP = 2.6, DASH_LEN = 3, DASH_W = 0.13, EDGE_IN = 0.5, EDGE_W = 0.15;
const WALK_CUT = 1.2, RAIL_ROUTE = 3;
const STRIPE_LEN = 3.4, STRIPE_W = 0.46, STRIPE_PITCH = 0.92;
const CROSSING: readonly [number, number] = [-132, -55]; // S frame, on the road at the plaza's south-east edge
const CROSS_REF = 147; // the diagonal road band there

type Poly = [number, number][][];
const P = (r: readonly P2[]): Poly => [r.map(p => [p[0], p[1]] as [number, number])];
const dist = (px: number, pz: number, ax: number, az: number, bx: number, bz: number) => {
  const dx = bx - ax, dz = bz - az, d = dx * dx + dz * dz;
  const t = d ? Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / d)) : 0;
  return stableHypot(px - ax - dx * t, pz - az - dz * t);
};
const ringDist = (x: number, z: number, ring: readonly P2[]) => inside(ring, x, z) ? 0 : Math.min(...ring.map((p, i) => dist(x, z, p[0], p[1], ring[(i + 1) % ring.length]![0], ring[(i + 1) % ring.length]![1])));

/** The road union inside the paved ring, with the same holes buildStreet cuts out of it. */
function roadField(paved: readonly P2[], holes: readonly (readonly P2[])[]) {
  const source = surface.roads as { id: string; rings: number[][][] }[];
  const lanes = source.map(r => r.rings[0]!.map((p): P2 => [p[0]!, -p[1]!]));
  const cut = holes.map(h => P(h));
  const pieces: Poly[] = [];
  for (let i = 0; i < lanes.length; i++) {
    const lane = lanes[i]!, id = source[i]!.id;
    let diff: ReturnType<typeof polygonClipping.difference>, clipped: ReturnType<typeof polygonClipping.intersection>;
    try { diff = polygonClipping.difference(P(lane), ...cut); }
    catch (e) { reportClipError(id, e); continue; }
    try { clipped = polygonClipping.intersection(diff, P(paved)); }
    catch (e) { reportClipError(id, e); continue; }
    for (const poly of clipped as Poly[]) pieces.push(poly);
  }
  const union = (pieces.length ? polygonClipping.union(pieces[0]!, ...pieces.slice(1)) : []) as unknown as Poly[];
  const polys = union.map(poly => ({ outer: poly[0]!.map((p): P2 => [p[0], p[1]]), holes: poly.slice(1).map(h => h.map((p): P2 => [p[0], p[1]])) }));
  const roadOn = (x: number, z: number) => polys.some(p => inside(p.outer, x, z) && !p.holes.some(h => inside(h, x, z)));
  const edges: { a: P2; b: P2 }[] = [];
  for (const poly of union) for (const ring of poly) for (let i = 0; i + 1 < ring.length; i++) edges.push({ a: [ring[i]![0], ring[i]![1]], b: [ring[i + 1]![0], ring[i + 1]![1]] });
  return { lanes, roadOn, edges };
}

/** Box on a horizontal segment: local z runs along the segment from `a` to `b`, local x across it. */
function bar(kit: Kit, mat: ReturnType<typeof material>, color: number, a: P2, b: P2, w: number, h: number, y: number) {
  const dx = b[0] - a[0], dz = b[1] - a[1], len = stableHypot(dx, dz);
  kit.box(mat, color, (a[0] + b[0]) / 2, y, (a[1] + b[1]) / 2, w, h, len, Math.atan2(dx, dz));
}

/** A flat-topped prism cut to a world x/z ring, so the stone landing follows the stair rim and skewed slab edge. */
function apronPrism(ring: readonly P2[], top: number, bottom: number): THREE.BufferGeometry {
  const pos: number[] = [], index: number[] = [];
  const add = (x: number, y: number, z: number) => { pos.push(x, y, z); return pos.length / 3 - 1; };
  const pts = ring.map(([x, z]) => new THREE.Vector2(x, z));
  const area = ring.reduce((s, [x, z], i) => { const [nx, nz] = ring[(i + 1) % ring.length]!; return s + x * nz - nx * z; }, 0);
  const topId = ring.map(([x, z]) => add(x, top, z));
  for (const tri of THREE.ShapeUtils.triangulateShape(pts, [])) {
    const [i0, i1, i2] = tri as [number, number, number];
    const a = ring[i0]!, b = ring[i1]!, c = ring[i2]!;
    const ny = (b[1] - a[1]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[1] - a[1]);
    index.push(topId[i0]!, topId[ny >= 0 ? i1 : i2]!, topId[ny >= 0 ? i2 : i1]!);
  }
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i]!, b = ring[(i + 1) % ring.length]!;
    const at = add(a[0], top, a[1]), bt = add(b[0], top, b[1]), ab = add(a[0], bottom, a[1]), bb = add(b[0], bottom, b[1]);
    if (area > 0) index.push(at, bt, ab, bt, bb, ab);
    else index.push(at, ab, bt, bt, ab, bb);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

/**
 * Draws the west street's kerbs, edge lines, lane dashes, the plaza crossing and the corridor guard rail into
 * `kit`, and describes them on `root.userData.westStreetDress` for the area's tests.
 */
export function dressWestStreet(root: { userData: Record<string, unknown> }, kit: Kit, blocks: readonly Block[], paved: readonly P2[], stairs: readonly P2[][], corridor: readonly P2[], deckRing: readonly P2[]): WestStreetDress {
  const holes = [corridor, deckRing, ...stairs];
  const { lanes, roadOn, edges } = roadField(paved, holes);
  const px = paved.map(p => p[0]), pz = paved.map(p => p[1]);
  const near = blocks.map(({ ring }) => {
    const xs = ring.map(p => p[0]), zs = ring.map(p => p[1]);
    return { ring, x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs) };
  }).filter(b => b.x1 >= Math.min(...px) && b.x0 <= Math.max(...px) && b.z1 >= Math.min(...pz) && b.z0 <= Math.max(...pz));
  const blockHit = (x: number, z: number) => near.some(b => x >= b.x0 && x <= b.x1 && z >= b.z0 && z <= b.z1 && inside(b.ring, x, z));
  const free = (x: number, z: number) => inside(paved, x, z) && !holes.some(h => inside(h, x, z)) && !blockHit(x, z) && !inside(WORKS, x, z);
  const stone = material("granite", { rough: 0.6 }), paint = material("plain", { rough: 0.5 }), metal = material("metal", { metal: 0.8, rough: 0.35 });

  // The walks between Exit 1, the west plaza and the south front, as the Explorer planned them on 2026-12-31. Kerbs stop
  // where one crosses and the guard rail keeps clear of them. Stored because planning them here held the page for about
  // 7 s; the area's test plans them afresh and fails when a kerb or rail stands in one.
  const segs = (walks as unknown as P2[][]).flatMap(r => r.slice(1).map((q, i) => ({ ax: r[i]![0], az: r[i]![1], bx: q[0], bz: q[1] })));
  const routeDist = (x: number, z: number) => { let m = Infinity; for (const s of segs) { const d = dist(x, z, s.ax, s.az, s.bx, s.bz); if (d < m) m = d; } return m; };
  const meets = (a: P2, b: P2, s: (typeof segs)[number], cut = WALK_CUT) => {
    const d1 = (b[0] - a[0]) * (s.az - a[1]) - (b[1] - a[1]) * (s.ax - a[0]), d2 = (b[0] - a[0]) * (s.bz - a[1]) - (b[1] - a[1]) * (s.bx - a[0]);
    const d3 = (s.bx - s.ax) * (a[1] - s.az) - (s.bz - s.az) * (a[0] - s.ax), d4 = (s.bx - s.ax) * (b[1] - s.az) - (s.bz - s.az) * (b[0] - s.ax);
    if (d1 * d2 < 0 && d3 * d4 < 0) return true;
    return Math.min(dist(a[0], a[1], s.ax, s.az, s.bx, s.bz), dist(b[0], b[1], s.ax, s.az, s.bx, s.bz), dist(s.ax, s.az, a[0], a[1], b[0], b[1]), dist(s.bx, s.bz, a[0], a[1], b[0], b[1])) < cut;
  };
  /** The parts of a segment that stay `cut` clear of every walking route, trimmed off shared corners. */
  const cuts = (a: P2, b: P2, cut = WALK_CUT): [P2, P2][] => {
    const dx = b[0] - a[0], dz = b[1] - a[1], L = stableHypot(dx, dz), trimA = 0.1 / L, piece = (s0: number, e0: number): [P2, P2] => [[a[0] + dx * s0, a[1] + dz * s0], [a[0] + dx * e0, a[1] + dz * e0]];
    if (!segs.some(s => meets(a, b, s, cut))) return (1 - 2 * trimA) * L >= 0.5 ? [piece(trimA, 1 - trimA)] : [];
    const n = Math.max(2, Math.ceil(L / 0.1)), out: [P2, P2][] = [];
    let start = -1;
    for (let i = 0; i <= n; i++) {
      const t = i / n, keep = routeDist(a[0] + dx * t, a[1] + dz * t) >= cut;
      if (keep && start < 0) start = t;
      if (!keep || i === n) {
        if (start >= 0) {
          const end = keep ? t : (i - 1) / n, s0 = start + trimA, e0 = end - trimA;
          if ((e0 - s0) * L >= 0.5) out.push(piece(s0, e0));
          start = -1;
        }
      }
    }
    return out;
  };

  // Kerbs: road boundary edges clipped to the paved ring, kept where the road is on exactly one side, the kerb's
  // whole footprint is on free ground (not in a building, stair opening, the works, the deck or the corridor) and
  // its pavement side is clear.
  const kerbs: { a: P2; b: P2; pav: P2; len: number; u: P2; mine?: boolean }[] = [];
  for (const e of edges) {
    const dx = e.b[0] - e.a[0], dz = e.b[1] - e.a[1], len = stableHypot(dx, dz);
    if (len < 0.8) continue;
    const ux = dx / len, uz = dz / len, nx = -uz, nz = ux, mx = (e.a[0] + e.b[0]) / 2, mz = (e.a[1] + e.b[1]) / 2;
    const s1 = roadOn(mx + nx * 0.3, mz + nz * 0.3), s2 = roadOn(mx - nx * 0.3, mz - nz * 0.3);
    if (s1 === s2) continue;
    const pav: P2 = s1 ? [-nx, -nz] : [nx, nz];
    let ok = true;
    for (let t = 0; t <= 1.0001 && ok; t += 0.1) for (const off of [-KERB_W / 2 - 0.01, KERB_W / 2 + 0.01]) {
      if (!free(e.a[0] + dx * t + nx * off, e.a[1] + dz * t + nz * off)) ok = false;
    }
    for (const off of [0.15, 0.5, 1.0]) { const x = mx + pav[0] * off, z = mz + pav[1] * off; if (!free(x, z) || roadOn(x, z)) { ok = false; break; } }
    if (!ok) continue;
    for (const [a, b] of cuts(e.a, e.b)) kerbs.push({ a, b, pav, len: stableHypot(b[0] - a[0], b[1] - a[1]), u: [ux, uz] });
  }

  // Walking-side kerb from the Exit 1 mouth along the stored outbound walks, with a generous level gap at the
  // return walks where they cross the kerb line.
  const [sx0, sz0] = S.to(0, 0), [sx1, sz1] = S.to(1, 0), sl = stableHypot(sx1 - sx0, sz1 - sz0);
  const eastU: P2 = [(sx1 - sx0) / sl, (sz1 - sz0) / sl], westPav: P2 = [-eastU[0], -eastU[1]];
  const exitHole = stairs[0]!;
  const walkW0 = Math.min(...exitHole.map(p => S.from(p[0], p[1])[1])) - 0.3;
  const westKerbs: typeof kerbs = [];
  for (const [a, b] of cuts(S.to(WALK_SIDE_U, walkW0), S.to(WALK_SIDE_U, WALK_WEST_END), WALK_SIDE_CUT)) {
    const len = stableHypot(b[0] - a[0], b[1] - a[1]);
    if (len < 0.5) continue;
    const k = { a, b, pav: westPav, len, u: [(b[0] - a[0]) / len, (b[1] - a[1]) / len] as P2, mine: true };
    kerbs.push(k); westKerbs.push(k);
  }
  const kerbDist = (x: number, z: number) => Math.min(...kerbs.map(k => dist(x, z, k.a[0], k.a[1], k.b[0], k.b[1])));

  const marks: DressMark[] = [];
  const kerbDraw = (a: P2, b: P2, top: number) => {
    // The face stops below the cap's top so their upward faces are not coplanar.
    bar(kit, stone, KERB_FACE, a, b, KERB_W - 0.02, top + 0.04, (top - 0.08) / 2);
    bar(kit, stone, KERB, a, b, KERB_W + 0.02, 0.03, top - 0.015);
  };
  const tapers: { a: P2; b: P2 }[] = [];
  const taperAt = (end: P2, dir: P2) => {
    const b: P2 = [end[0] + dir[0] * TAPER_LEN, end[1] + dir[1] * TAPER_LEN];
    tapers.push({ a: end, b });
    marks.push({ kind: "taper", a: end, b, width: KERB_W + 0.02 });
  };
  for (const k of kerbs) {
    marks.push({ kind: "kerb", a: k.a, b: k.b, width: KERB_W });
    if (k.mine) {
      if (k.len > 2 * TAPER_LEN + 0.4) {
        const a: P2 = [k.a[0] + k.u[0] * TAPER_LEN, k.a[1] + k.u[1] * TAPER_LEN], b: P2 = [k.b[0] - k.u[0] * TAPER_LEN, k.b[1] - k.u[1] * TAPER_LEN];
        kerbDraw(a, b, KERB_TOP);
        taperAt(k.a, k.u); taperAt(k.b, [-k.u[0], -k.u[1]]);
      } else kerbDraw(k.a, k.b, KERB_TOP);
    } else {
      bar(kit, stone, KERB, k.a, k.b, KERB_W, KERB_H, KERB_Y);
    }
    const rd: P2 = [-k.pav[0], -k.pav[1]];
    // White edge line 0.5 m inside the kerb, stopping short of both ends.
    if (k.len >= 4) {
      const a: P2 = [k.a[0] + rd[0] * EDGE_IN, k.a[1] + rd[1] * EDGE_IN], b: P2 = [k.b[0] + rd[0] * EDGE_IN, k.b[1] + rd[1] * EDGE_IN];
      const inset = 0.6 / k.len;
      const ta: P2 = [a[0] + (b[0] - a[0]) * inset, a[1] + (b[1] - a[1]) * inset], tb: P2 = [b[0] - (b[0] - a[0]) * inset, b[1] - (b[1] - a[1]) * inset];
      if ([0, 0.5, 1].every(t => { const x = ta[0] + (tb[0] - ta[0]) * t, z = ta[1] + (tb[1] - ta[1]) * t; return roadOn(x, z) && free(x, z); })) {
        marks.push({ kind: "edge", a: ta, b: tb, width: EDGE_W });
        bar(kit, paint, LINE, ta, tb, EDGE_W, 0.012, PAINT_Y);
      }
    }
  }

  // One watertight sloped prism per taper: its top and sides share the full width, the top falls linearly from
  // KERB_TOP at the straight kerb to the stone paving top at the terminal end, and the base stays at the kerb's
  // own underside so nothing floats or cracks. Batched into one mesh with vertex colours.
  if (tapers.length) {
    const top = new THREE.Color(KERB), side = new THREE.Color(KERB_FACE);
    const pos: number[] = [], col: number[] = [], index: number[] = [];
    const add = (x: number, y: number, z: number, c: THREE.Color) => { pos.push(x, y, z); col.push(c.r, c.g, c.b); return pos.length / 3 - 1; };
    const tri = (a: number, b: number, c: number) => index.push(a, b, c);
    const quad = (a: number, b: number, c: number, d: number) => { tri(a, b, c); tri(a, c, d); };
    const PAVE_TOP = 0.018, BOTTOM = -0.06, hw = (KERB_W + 0.02) / 2;
    for (const { a: p0, b: p1 } of tapers) {
      const dx = p1[0] - p0[0], dz = p1[1] - p0[1], l = stableHypot(dx, dz), cx = (-dz / l) * hw, cz = (dx / l) * hw;
      const L0t = add(p0[0] + cx, PAVE_TOP, p0[1] + cz, top), R0t = add(p0[0] - cx, PAVE_TOP, p0[1] - cz, top);
      const L1t = add(p1[0] + cx, KERB_TOP, p1[1] + cz, top), R1t = add(p1[0] - cx, KERB_TOP, p1[1] - cz, top);
      const L0b = add(p0[0] + cx, BOTTOM, p0[1] + cz, side), R0b = add(p0[0] - cx, BOTTOM, p0[1] - cz, side);
      const L1b = add(p1[0] + cx, BOTTOM, p1[1] + cz, side), R1b = add(p1[0] - cx, BOTTOM, p1[1] - cz, side);
      quad(L0t, L1t, R1t, R0t);
      quad(L0t, L0b, L1b, L1t);
      quad(R0t, R1t, R1b, R0b);
      quad(L0t, R0t, R0b, L0b);
      tri(L1t, R1b, R1t); tri(L1t, L1b, R1b);
      tri(L0b, R0b, R1b); tri(L0b, R1b, L1b);
    }
    // Non-indexed triangles give every planar face its own normal: sharing the top and underside normals with
    // the vertical sides would lean the side normals and shear the stone tile pattern on the taper.
    const p: number[] = [], c: number[] = [];
    for (const vi of index) {
      p.push(pos[vi * 3]!, pos[vi * 3 + 1]!, pos[vi * 3 + 2]!);
      c.push(col[vi * 3]!, col[vi * 3 + 1]!, col[vi * 3 + 2]!);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(p, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(c, 3));
    g.computeVertexNormals();
    const mat = stone.clone();
    mat.onBeforeCompile = stone.onBeforeCompile;
    const key = stone.customProgramCacheKey() + "-vc";
    mat.customProgramCacheKey = () => key;
    mat.vertexColors = true;
    kit.mesh(g, mat).name = "west-street-kerb-taper";
  }

  // Paved walking strip at grade from the Exit 1 mouth along the building frontage to the side-street corner, in
  // 2 m slabs whose west edge follows the nearest free ground so it meets the buildings without entering them.
  const westEdgeAt = (w: number) => {
    for (let u = -165; u <= -158; u += 0.2) { const [x, z] = S.to(u, w); if (free(x, z)) return u; }
    return -158;
  };
  let wTop = walkW0;
  while (wTop > WALK_WEST_END + 0.01) {
    const wBot = Math.max(WALK_WEST_END, wTop - 2), steps = Math.max(1, Math.ceil((wTop - wBot) / 0.25));
    let u0 = -165;
    for (let i = 0; i <= steps; i++) u0 = Math.max(u0, westEdgeAt(wBot + ((wTop - wBot) * i) / steps) + 0.1);
    const width = WALK_SIDE_U - u0, [ax, az] = S.to((u0 + WALK_SIDE_U) / 2, wTop), [bx, bz] = S.to((u0 + WALK_SIDE_U) / 2, wBot);
    if (width > 1 && stableHypot(bx - ax, bz - az) > 0.2) {
      bar(kit, stone, WALK_STONE, [ax, az], [bx, bz], width, 0.02, 0.008);
      marks.push({ kind: "pave", a: [ax, az], b: [bx, bz], width });
    }
    wTop = wBot;
  }
  // Continuous stone landing across the Exit 1 mouth and the west flank between the stair and the shop frontage.
  // It starts at the stair rim (z=-212), follows the building face and the skewed slab edge, and tucks 0.25 m under
  // the main slabs 1 mm lower so the seam has no hairline or z-fighting. Separate from the long straight "pave" slabs.
  {
    const xs = exitHole.map(p => p[0]), zs = exitHole.map(p => p[1]);
    const xStair = Math.min(...xs), zMouth = Math.min(...zs), zRear = Math.max(...zs);
    const westFree = (z: number) => { let x = xStair; while (x > -75 && free(x - 0.01, z)) x -= 0.01; return x; };
    const wx0 = westFree(zMouth) + 0.03, wx1 = westFree(zRear) + 0.03;
    const bx = (wx1 - wx0) / (zRear - zMouth);
    const zM = (walkW0 - (wx0 - bx * zMouth - S.x) * S.sin + S.z * S.cos) / (bx * S.sin + S.cos);
    const TUCK = 0.25, uTuck = -161.4;
    const wMouth = (zMouth - S.z + WALK_SIDE_U * S.sin) / S.cos;
    const ring: P2[] = [
      S.to(WALK_SIDE_U, wMouth),
      [xStair, zMouth],
      [xStair, zRear],
      [wx1, zRear],
      [wx0 + bx * (zM - zMouth), zM],
      S.to(uTuck, walkW0),
      S.to(uTuck, walkW0 - TUCK),
      S.to(WALK_SIDE_U, walkW0 - TUCK),
    ];
    const apron = stone.clone();
    apron.onBeforeCompile = stone.onBeforeCompile;
    apron.customProgramCacheKey = stone.customProgramCacheKey;
    apron.color.setHex(WALK_STONE);
    kit.mesh(apronPrism(ring, 0.017, -0.002), apron);
    marks.push({ kind: "apron", a: [-63.25, zRear - 0.25], b: [-63.25, zMouth + 0.25], width: 1.0 });
    marks.push({ kind: "apron", a: [-60.4, zMouth - 0.15], b: [-58.6, zMouth - 0.15], width: 0.24 });
    marks.push({ kind: "apron", a: [-57.5, zMouth - 0.3], b: [-53.5, zMouth - 0.55], width: 0.24 });
  }
  // Continuous white edge stripe across the kerb gap where the return walks cross.
  for (let i = 0; i + 1 < westKerbs.length; i++) {
    const a = westKerbs[i]!, b = westKerbs[i + 1]!;
    const wHi = S.from(a.b[0], a.b[1])[1] + 0.6, wLo = S.from(b.a[0], b.a[1])[1] - 0.6;
    if (wHi - wLo < 0.2) continue;
    const ta = S.to(WALK_SIDE_U + EDGE_IN, wHi), tb = S.to(WALK_SIDE_U + EDGE_IN, wLo);
    if ([0, 0.5, 1].some(t => { const x = ta[0] + (tb[0] - ta[0]) * t, z = ta[1] + (tb[1] - ta[1]) * t; return !roadOn(x, z) || !free(x, z); })) continue;
    marks.push({ kind: "edge", a: ta, b: tb, width: EDGE_W });
    bar(kit, paint, LINE, ta, tb, EDGE_W, 0.012, PAINT_Y);
  }

  // Crossing at the west plaza's south-east edge, across the diagonal road band below it.
  const lane = lanes[CROSS_REF];
  const [cx, cz] = S.to(...CROSSING);
  let along: P2 = [0, 1];
  if (lane) {
    let best = Infinity;
    for (let i = 0; i + 1 < lane.length; i++) {
      const a = lane[i]!, b = lane[i + 1]!, d = dist(cx, cz, a[0], a[1], b[0], b[1]);
      if (d < best) { best = d; const l = stableHypot(b[0] - a[0], b[1] - a[1]) || 1; along = [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; }
    }
  }
  const across: P2 = [-along[1], along[0]];
  let ca = 0, cb = 0;
  while (ca > -20 && roadOn(cx + across[0] * (ca - 0.1), cz + across[1] * (ca - 0.1))) ca -= 0.1;
  while (cb < 20 && roadOn(cx + across[0] * (cb + 0.1), cz + across[1] * (cb + 0.1))) cb += 0.1;
  const crossing = { half: Math.max(Math.abs(ca), Math.abs(cb)), keepAlong: STRIPE_LEN / 2 + 1.5, keepAcross: Math.max(-ca, cb) + 0.5 };
  const inCrossing = (x: number, z: number) => Math.abs((x - cx) * along[0] + (z - cz) * along[1]) <= crossing.keepAlong
    && Math.abs((x - cx) * across[0] + (z - cz) * across[1]) <= crossing.keepAcross;
  const stripes: { a: P2; b: P2 }[] = [];
  for (let q = ca + 0.35; q <= cb - 0.35; q += STRIPE_PITCH) {
    const p: P2 = [cx + across[0] * q, cz + across[1] * q];
    const a: P2 = [p[0] + along[0] * STRIPE_LEN / 2, p[1] + along[1] * STRIPE_LEN / 2], b: P2 = [p[0] - along[0] * STRIPE_LEN / 2, p[1] - along[1] * STRIPE_LEN / 2];
    if (![0, 0.25, 0.5, 0.75, 1].every(t => { const x = a[0] + (b[0] - a[0]) * t, z = a[1] + (b[1] - a[1]) * t; return roadOn(x, z) && free(x, z); })) continue;
    if ([0, 0.5, 1].some(t => { const x = a[0] + (b[0] - a[0]) * t, z = a[1] + (b[1] - a[1]) * t; return Math.abs((x - cx) * across[0] + (z - cz) * across[1]) > crossing.half + 0.4; })) continue;
    stripes.push({ a, b });
  }
  if (stripes.length >= 3) for (const s of stripes) {
    marks.push({ kind: "stripe", a: s.a, b: s.b, width: STRIPE_W });
    bar(kit, paint, LINE, s.a, s.b, STRIPE_W, 0.012, PAINT_Y);
  }

  // Dashed lane lines every 3.25 m out from each kerb, 3 m long every 8 m, kept on the road, clear of other kerbs and
  // stopped before the crossing. The lines nearest a kerb go first; where two kerbs' lines would meet, the later one
  // gives way, so a wide road fills with lanes instead of keeping an empty middle.
  const dashes: { a: P2; b: P2 }[] = [];
  for (let n = 1; n <= LANES; n++) for (const k of kerbs) {
    const rd: P2 = [-k.pav[0], -k.pav[1]], off = LANE_IN * n;
    const a: P2 = [k.a[0] + rd[0] * off, k.a[1] + rd[1] * off];
    const ux = k.u[0], uz = k.u[1];
    for (let d = 1; d + 4 <= k.len; d += 8) {
      const p0: P2 = [a[0] + ux * d, a[1] + uz * d], p1: P2 = [p0[0] + ux * DASH_LEN, p0[1] + uz * DASH_LEN];
      const at = (t: number): P2 => [p0[0] + (p1[0] - p0[0]) * t, p0[1] + (p1[1] - p0[1]) * t];
      if (![0, 0.5, 1].every(t => { const [x, z] = at(t); return roadOn(x, z) && kerbDist(x, z) >= off - 0.25 && !inCrossing(x, z); })) continue;
      // The whole painted strip has to be clear: a stair or wall corner can cut in between the ends and the middle.
      if (![-DASH_W / 2, 0, DASH_W / 2].every(w => Array.from({ length: 11 }, (_, i) => at(i / 10)).every(([x, z]) => free(x - uz * w, z + ux * w)))) continue;
      if (dashes.some(o => [0, 0.5, 1].some(t => { const [x, z] = at(t); return dist(x, z, o.a[0], o.a[1], o.b[0], o.b[1]) < LANE_GAP; }))) continue;
      dashes.push({ a: p0, b: p1 });
      marks.push({ kind: "dash", a: p0, b: p1, width: DASH_W });
      bar(kit, paint, LINE, p0, p1, DASH_W, 0.012, PAINT_Y);
    }
  }

  // Guard rail along the corridor's own kerbs near Exit 1: on the pavement side, parallel to the road, clear of
  // the stair opening and the walking line along the road.
  const s0 = stairs[0]!;
  const sc: P2 = [s0.reduce((s, p) => s + p[0], 0) / s0.length, s0.reduce((s, p) => s + p[1], 0) / s0.length];
  const rails: DressRail[] = [];
  for (const k of kerbs) {
    if (k.mine || k.len < RAIL_SHORTEST) continue;
    const mid: P2 = [(k.a[0] + k.b[0]) / 2, (k.a[1] + k.b[1]) / 2];
    if (stableHypot(mid[0] - sc[0], mid[1] - sc[1]) > RAIL_REACH) continue;
    const [au, aw] = S.from(k.a[0], k.a[1]), [bu, bw] = S.from(k.b[0], k.b[1]);
    if (Math.abs(bw - aw) / k.len < 0.85 || (au + bu) / 2 < -170 || (au + bu) / 2 > -115) continue;
    const row = (t: number, off: number): P2 => [k.a[0] + (k.b[0] - k.a[0]) * t + k.pav[0] * off, k.a[1] + (k.b[1] - k.a[1]) * t + k.pav[1] * off];
    let ok = true;
    for (let t = 0; t <= 1.0001 && ok; t += 0.1) {
      for (const off of [RAIL_OFF - 0.15, RAIL_OFF, RAIL_OFF + 0.15]) {
        const [x, z] = row(Math.min(1, t), off);
        if (!free(x, z) || roadOn(x, z)) ok = false;
      }
      const [rx, rz] = row(Math.min(1, t), RAIL_OFF);
      if (stairs.some(h => inside(h, rx, rz) || ringDist(rx, rz, h) < EXIT_CLEAR)) ok = false;
      if (routeDist(rx, rz) < RAIL_ROUTE) ok = false;
    }
    if (!ok) continue;
    const a: P2 = [k.a[0] + k.pav[0] * RAIL_OFF, k.a[1] + k.pav[1] * RAIL_OFF], b: P2 = [k.b[0] + k.pav[0] * RAIL_OFF, k.b[1] + k.pav[1] * RAIL_OFF];
    const posts = Math.max(1, Math.round((k.len - 0.6) / RAIL_POST_MAX)), step = (k.len - 0.6) / posts;
    const at = (s: number): P2 => [a[0] + k.u[0] * (0.3 + s), a[1] + k.u[1] * (0.3 + s)];
    for (let i = 0; i <= posts; i++) {
      const [px, pz] = at(step * i);
      kit.rod(metal, DARK, px, 0.44, pz, 0.083, 0.87);
      kit.rod(metal, GOLD, px, 0.76, pz, 0.091, 0.068);
      if (i < posts) {
        const [qx, qz] = at(step * (i + 0.5));
        kit.box(glass(), PANEL, qx, 0.45, qz, 0.025, 0.56, step - 0.2, Math.atan2(k.u[0], k.u[1]));
      }
    }
    const [mx, mz] = at((k.len - 0.6) / 2);
    kit.box(metal, STEEL, mx, 0.872, mz, 0.056, 0.058, k.len - 0.5, Math.atan2(k.u[0], k.u[1]));
    rails.push({ a, b, width: 0.2, posts });
  }

  const out: WestStreetDress = { marks, rails };
  root.userData.westStreetDress = out;
  return out;
}