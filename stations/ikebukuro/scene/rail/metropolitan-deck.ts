import type { SceneContext } from "@gteki/scene-api";
import type { Color, Mesh, MeshBasicMaterial } from "three";
import rollout from "../../data/depato-rollout.json";
import type { PlanPoint } from "../depato/layout.ts";
import { tobuJrReservation } from "../depato/tobu-jr-reservation.ts";

/**
 * Authored finish for the JR `?next=1` paid 2F deck from the Metropolitan gate to the four island stair heads
 * (2026-12-16 JST). An original, generic transfer-hall interpretation: not surveyed and not part of any route.
 * Everything is derived from the lane's existing walk and stair edges. It adds no route, node or walkable plate,
 * only the outer-corner cap of the last turn, which stays inside the existing tread width.
 */

/**
 * Mid-line reference only (GPU ray, 2026-12-16 JST). Tobu's perimeter edge is slanted, so the notch's side walls end
 * at different x: the guard starts per side from `MetropolitanDeck.notchEast`, derived from the reservation outline.
 */
export const TOBU_NOTCH_EAST_X = -77;
/** Tobu's plate walls are 0.16 m boxes centred on the notch edge (tobu-jr-reservation.ts WALL_HALF). */
const NOTCH_WALL_HALF = 0.08;
/** The guard reaches this far back into the notch wall's end so the two solids share a physical overlap. */
const NOTCH_OVERLAP = 0.05;
/** Top of the authored southernAccess street-context cut in jr.ts. Nothing here may reach it. */
export const CLEARANCE_TOP_Z = 39.8;

export interface DeckFill { x0: number; x1: number; y0: number; y1: number; top: number; depth: number }
/** One existing branch: turn x, stair-head y and the platform numbers its island serves. */
export interface DeckBranch { x: number; top: number; platforms: string[] }
export interface MetropolitanDeck {
  /** Two draws sharing one vertex-coloured material: the guard shell (also the colliders) and the finish. */
  meshes: Mesh[];
  colliders: Mesh[];
  /** Deck plate to add to the existing deck batch, ENU box with `top` and `depth` as jr.ts `box`. */
  fills: DeckFill[];
  branches: DeckBranch[];
  /** ENU x where each side's guard starts, inside the end of Tobu's notch wall on that side. */
  notchEast: { north: number; south: number };
  dispose(): void;
}
export interface MetropolitanDeckOptions {
  paidId: string;
  /** Tread width of the authored deck beams. */
  width: number;
  /** Platform number for a platform node id from the lane record, or null. */
  platformNumber(id: string): string | null;
}

const WALL = 0.12, STEP = 2.4, SEAM = 0.03, LIGHT = 0.09, BEAM_CAP = 0.12, BEAM_DEPTH = 0.16;
/** Heights above the deck (m). Ceiling fields leave 2.64 m, signs and headers at least 2.41 m. */
const FASCIA = -0.45, FIELD = 2.64, PLATE = 2.7, TOP = 2.78, SIGN = 2.41, HEADER = 2.45, LINTEL = 2.5;
/** Seven-segment strokes: a top, b/c right, d bottom, e/f left, g middle. */
const SEGMENTS: Record<string, string> = {
  0: "abcdef", 1: "bc", 2: "abdeg", 3: "abcdg", 4: "bcfg", 5: "acdfg", 6: "acdefg", 7: "abc", 8: "abcdefg", 9: "abcdfg",
};
/** Box corners are x + 2y + 4z; quads wind outward in ENU, which enuToRenderer keeps. */
const FACES: [number, number, number, number, number][] = [
  [0, 4, 6, 2, 0.95], [1, 3, 7, 5, 0.95], [0, 1, 5, 4, 1], [2, 6, 7, 3, 1], [0, 2, 3, 1, 0.74], [4, 5, 7, 6, 1.06],
];

type Paint = (x: number, y: number, z: number, out: Color) => Color;
type Batch = { position: number[]; color: number[]; index: number[] };
type Along = { along: "x" | "y"; origin: number };
type Face = Along & { plane: number; inward: 1 | -1; s0: number; s1: number };
type Region = Along & { s0: number; s1: number; c0: number; c1: number };

export function buildMetropolitanDeck(ctx: SceneContext, options: MetropolitanDeckOptions): MetropolitanDeck | null {
  const { THREE, bundle } = ctx;
  const half = options.width / 2;
  const positions = new Map(bundle.nodes.map(node => [node.id, node.position] as const));
  const paid = positions.get(options.paidId);
  if (!paid || paid.z == null) return null;
  const deckY = paid.y, deckZ = paid.z, west = paid.x;

  // Where each of Tobu's notch walls really ends: the reservation's north and south outline points on the slanted
  // perimeter edge. A wall's inner face ends no further east than the lesser of its edge point and the edge line
  // at the face; the guard starts NOTCH_OVERLAP west of that, so no gap opens on either side.
  const store = rollout.stores.find(s => s.id === "tobu-ikebukuro");
  if (!store) return null;
  const outline = tobuJrReservation(store.footprint as PlanPoint[]).outline;
  const np = outline[0]!, sp = outline[outline.length - 1]!;
  const edge = { n: { x: np[0], y: -np[1] }, s: { x: sp[0], y: -sp[1] } };
  const edgeX = (y: number) => edge.s.x + (y - edge.s.y) * (edge.n.x - edge.s.x) / (edge.n.y - edge.s.y);
  const notchEast = {
    north: Math.min(edge.n.x, edgeX(edge.n.y - NOTCH_WALL_HALF)) - NOTCH_OVERLAP,
    south: Math.min(edge.s.x, edgeX(edge.s.y + NOTCH_WALL_HALF)) - NOTCH_OVERLAP,
  };
  // The guard's outer faces must meet the notch walls' inner faces (deck half width + 0.20 m margin − wall half).
  const seat = options.width / 2 + WALL + NOTCH_WALL_HALF;
  if (!(edge.n.y > edge.s.y) || Math.abs(edge.n.y - deckY - seat) > 1e-6 || Math.abs(deckY - edge.s.y - seat) > 1e-6) return null;

  const rail = bundle.edges.filter(edge => edge.id.startsWith("rail:jr:"));
  const same = (a: number | null | undefined, b: number) => a != null && Math.abs(a - b) < 1e-6;

  // Derive each branch from its walk edge (paid → turn → stair head) and stair; bail out on any other shape.
  const branches: DeckBranch[] = [];
  for (const edge of rail) {
    if (edge.from !== options.paidId || edge.mode !== "walk") continue;
    const [start, turn, head] = edge.geometry;
    if (edge.geometry.length !== 3 || !start || !turn || !head) return null;
    if (![start, turn, head].every(p => same(p.z, deckZ)) || !same(turn.y, deckY) || !same(head.x, turn.x)) return null;
    if (head.y < deckY + half + WALL + 1 || turn.x - half - WALL < Math.max(notchEast.north, notchEast.south)) return null;
    const stair = rail.find(e => e.mode === "stairs" && (e.from === edge.to || e.to === edge.to));
    const footId = stair && (stair.from === edge.to ? stair.to : stair.from);
    const foot = footId ? positions.get(footId) : undefined;
    if (!footId || !foot || !same(foot.x, head.x) || foot.y <= head.y) return null;
    const islands = new Set(rail.filter(e => e.mode === "walk" && e.from === footId).map(e => e.to));
    const platforms = [...new Set(rail.filter(e => e.mode === "walk" && islands.has(e.from))
      .map(e => options.platformNumber(e.to)).filter((n): n is string => n !== null && /^\d+$/.test(n)))]
      .sort((a, b) => Number(a) - Number(b));
    branches.push({ x: turn.x, top: head.y, platforms });
  }
  branches.sort((a, b) => a.x - b.x);
  if (!branches.length) return null;
  for (let i = 1; i < branches.length; i++) {
    if (branches[i]!.x - branches[i - 1]!.x < options.width + 2 * WALL + 1) return null;
  }

  const last = branches.length - 1;
  const east = branches[last]!.x + half;
  const south = deckY - half, north = deckY + half;
  const z = (h: number) => deckZ + h;
  const shell: Batch = { position: [], color: [], index: [] };
  const finish: Batch = { position: [], color: [], index: [] };
  const tint = new THREE.Color();
  const c = (hex: number) => new THREE.Color(hex);
  const flat = (color: Color): Paint => (_x, _y, _z, out) => out.copy(color);
  const vertical = (low: Color, high: Color, z0: number, z1: number): Paint =>
    (_x, _y, h, out) => out.lerpColors(low, high, Math.min(1, Math.max(0, (h - z0) / (z1 - z0))));
  /** 1 under a ceiling strip light, 0 midway between two. */
  const wash = (s: number, origin: number) => 0.5 + 0.5 * Math.cos(2 * Math.PI * (s - origin - LIGHT) / STEP);

  const slab = (into: Batch, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, paint: Paint) => {
    if (x1 - x0 < 1e-4 || y1 - y0 < 1e-4 || z1 - z0 < 1e-4) return;
    for (const [a, b, cc, d, shade] of FACES) {
      const base = into.position.length / 3;
      for (const corner of [a, b, cc, d]) {
        const x = corner & 1 ? x1 : x0, y = corner & 2 ? y1 : y0, h = corner & 4 ? z1 : z0;
        into.position.push(...ctx.enuToRenderer({ x, y, z: h }));
        paint(x, y, h, tint);
        into.color.push(Math.min(1, tint.r * shade), Math.min(1, tint.g * shade), Math.min(1, tint.b * shade));
      }
      into.index.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
  };
  /** A layer `off0..off1` in front of a wall face, between `s0..s1` along it. */
  const layer = (f: Face, s0: number, s1: number, off0: number, off1: number, z0: number, z1: number, paint: Paint) => {
    const a = f.plane + f.inward * off0, b = f.plane + f.inward * off1;
    const [lo, hi] = a < b ? [a, b] : [b, a];
    if (f.along === "x") slab(finish, s0, s1, lo, hi, z0, z1, paint);
    else slab(finish, lo, hi, s0, s1, z0, z1, paint);
  };
  const area = (r: Region, s0: number, s1: number, c0: number, c1: number, z0: number, z1: number, paint: Paint) => {
    if (r.along === "x") slab(finish, s0, s1, c0, c1, z0, z1, paint);
    else slab(finish, c0, c1, s0, s1, z0, z1, paint);
  };
  /** Panel joints sit midway between ceiling lights, so walls and ceiling share one rhythm. */
  const joints = (s0: number, s1: number, origin: number) => {
    const cuts = [s0];
    for (let k = Math.floor((s0 - origin) / STEP) - 1; ; k++) {
      const joint = origin + LIGHT + STEP / 2 + k * STEP;
      if (joint >= s1 - 0.3) break;
      if (joint > s0 + 0.3) cuts.push(joint);
    }
    cuts.push(s1);
    return cuts.slice(1).map((b, i) => [cuts[i]! + (i > 0 ? SEAM / 2 : 0), b - (i < cuts.length - 2 ? SEAM / 2 : 0)] as const);
  };

  const body = vertical(c(0x77736b), c(0x8f8a80), z(FASCIA), z(TOP));
  const reveal = flat(c(0x5b5852));
  const skirt = vertical(c(0x2f3235), c(0x3c3f43), z(0), z(0.12));
  const kick = flat(c(0xf1e8d4));
  const dado = vertical(c(0x707274), c(0x494c50), z(0.15), z(0.8));
  const rail_ = vertical(c(0x8f9391), c(0xd0d2cf), z(0.8), z(0.9));
  const green = flat(c(0x4d9a5c));
  const ivoryLow = c(0xddd4c2), ivoryMid = c(0xe9e1cf), ivoryHigh = c(0xf2ebdc), ivoryLit = c(0xfaf5ea);
  const lower = vertical(ivoryLow, ivoryMid, z(0.98), z(1.78));
  const frame = flat(c(0x2b2d30));
  const strip = flat(c(0xfffbf1));
  const fieldDim = c(0xcfc7b7), fieldLit = c(0xf5f0e5);
  const graphite = flat(c(0x3d4044));
  const platinum = vertical(c(0x9a9d9b), c(0xc2c5c2), z(0), z(TOP));
  const board = flat(c(0x262b2f)), glyphInk = flat(c(0xf6f3ea));

  // Guard shell: solid walls on every open side east of the Tobu notch, fascia over the deck beam edge.
  const low = z(FASCIA), high = z(TOP);
  slab(shell, notchEast.south, east, south - WALL, south, low, high, body);
  let from = notchEast.north;
  for (const [i, b] of branches.entries()) {
    if (b.x - half > from) slab(shell, from, b.x - half, north, north + WALL, low, high, body);
    from = b.x + half;
    slab(shell, b.x - half - WALL, b.x - half, north + WALL, b.top, low, high, body);
    slab(shell, b.x + half, b.x + half + WALL, i === last ? south - WALL : north + WALL, b.top, low, high, body);
  }

  // Lining from the paid threshold: reveal backing, skirting, kick, dado, rail, green line and split upper panels.
  const faces: Face[] = [{ along: "x", origin: west, plane: south, inward: 1, s0: west, s1: east }];
  let start = west;
  for (const b of branches) {
    faces.push({ along: "x", origin: west, plane: north, inward: -1, s0: start, s1: b.x - half });
    start = b.x + half;
  }
  for (const [i, b] of branches.entries()) {
    faces.push({ along: "y", origin: north + WALL, plane: b.x - half, inward: 1, s0: north, s1: b.top });
    faces.push({ along: "y", origin: north + WALL, plane: b.x + half, inward: -1, s0: i === last ? south : north, s1: b.top });
  }
  for (const f of faces) {
    if (f.s1 - f.s0 < 0.3) continue;
    layer(f, f.s0, f.s1, 0, 0.015, z(0), z(PLATE), reveal);
    layer(f, f.s0, f.s1, 0.015, 0.05, z(0), z(0.12), skirt);
    layer(f, f.s0, f.s1, 0.015, 0.035, z(0.12), z(0.15), kick);
    layer(f, f.s0, f.s1, 0.015, 0.035, z(0.15), z(0.8), dado);
    layer(f, f.s0, f.s1, 0.015, 0.065, z(0.8), z(0.9), rail_);
    layer(f, f.s0, f.s1, 0.015, 0.03, z(0.93), z(0.955), green);
    const upper: Paint = (x, y, h, out) => {
      const t = Math.min(1, Math.max(0, (h - z(1.81)) / (z(2.62) - z(1.81))));
      return out.lerpColors(ivoryMid, ivoryHigh, t).lerp(ivoryLit, 0.8 * t * wash(f.along === "x" ? x : y, f.origin));
    };
    for (const [a, b] of joints(f.s0, f.s1, f.origin)) {
      layer(f, a, b, 0.015, 0.035, z(0.98), z(1.78), lower);
      // The top row breaks under each light (no joint) so its wash peaks there.
      const stops = [a];
      for (let k = Math.ceil((a - f.origin - LIGHT) / STEP); ; k++) {
        const light = f.origin + LIGHT + k * STEP;
        if (light >= b - 0.05) break;
        if (light > a + 0.05) stops.push(light);
      }
      stops.push(b);
      for (let k = 1; k < stops.length; k++) layer(f, stops[k - 1]!, stops[k]!, 0.015, 0.035, z(1.81), z(2.62), upper);
    }
  }

  // Ceiling: dark recessed plate, flush strip lights every bay and two washed fields between them.
  const regions: Region[] = [{ along: "x", origin: west, s0: west, s1: east, c0: south, c1: north }];
  for (const b of branches) {
    regions.push({ along: "y", origin: north + WALL, s0: north, s1: b.top, c0: b.x - half, c1: b.x + half });
  }
  for (const r of regions) {
    area(r, r.s0, r.s1, r.c0, r.c1, z(PLATE), z(TOP), frame);
    const field: Paint = (x, y, _h, out) => out.lerpColors(fieldDim, fieldLit, wash(r.along === "x" ? x : y, r.origin));
    for (let k = 0; ; k++) {
      const light = r.origin + LIGHT + k * STEP;
      if (light - 0.06 > r.s1 - 0.1) break;
      if (light - 0.06 >= r.s0 + 0.05 && light + 0.06 <= r.s1 - 0.1) {
        area(r, light - 0.06, light + 0.06, r.c0 + 0.25, r.c1 - 0.25, z(FIELD + 0.005), z(PLATE - 0.005), strip);
      }
      for (const [a, b] of [[light + 0.09, light + STEP / 2 - SEAM / 2], [light + STEP / 2 + SEAM / 2, light + STEP - 0.09]] as const) {
        const lo = Math.max(a, r.s0 + 0.1), hi = Math.min(b, r.s1 - 0.1);
        if (hi - lo >= 0.2) area(r, lo, hi, r.c0 + 0.13, r.c1 - 0.13, z(FIELD), z(PLATE - 0.005), field);
      }
    }
  }

  // Openings: lintel, platinum corner guards, stair-head header and wall-end caps that stop short of the cheeks.
  for (const [i, b] of branches.entries()) {
    slab(finish, b.x - half, b.x + half, north - 0.06, north + WALL, z(LINTEL), z(TOP), graphite);
    slab(finish, b.x - half, b.x + half, b.top - 0.08, b.top + 0.02, z(HEADER), z(TOP), graphite);
    slab(finish, b.x - half, b.x - half + 0.06, north - 0.06, north, z(0), z(2.62), platinum);
    if (i < last) slab(finish, b.x + half - 0.06, b.x + half, north - 0.06, north, z(0), z(2.62), platinum);
    for (const side of [-1, 1]) {
      const inner = b.x + side * (half + 0.045), outer = b.x + side * (half + WALL + 0.01);
      slab(finish, Math.min(inner, outer), Math.max(inner, outer), b.top, b.top + 0.025, z(FASCIA), z(TOP), platinum);
    }
  }

  // Platform number indicators: a double-sided board over each branch, reading left to right from either side.
  for (const b of branches) {
    if (!b.platforms.length) continue;
    const thick = 0.06, w = 0.09, h = 0.15, s = 0.022, base = z(2.45);
    slab(finish, b.x - thick / 2, b.x + thick / 2, deckY - 0.62, deckY + 0.62, z(SIGN), z(PLATE), board);
    const tokens = b.platforms.flatMap((n, i) => [...(i > 0 ? ["·"] : []), ...n]);
    const advance = (t: string) => t === "·" ? 0.03 : w;
    const gap = (t: string, next: string | undefined) => next === undefined ? 0 : t === "·" || next === "·" ? 0.045 : 0.03;
    const total = tokens.reduce((sum, t, i) => sum + advance(t) + gap(t, tokens[i + 1]), 0);
    for (const sigma of [-1, 1] as const) {
      const x0 = b.x + sigma * thick / 2, x1 = x0 + sigma * 0.004;
      const mark = (r0: number, r1: number, h0: number, h1: number, paint: Paint) => {
        const y0 = deckY + sigma * r0, y1 = deckY + sigma * r1;
        slab(finish, Math.min(x0, x1), Math.max(x0, x1), Math.min(y0, y1), Math.max(y0, y1), h0, h1, paint);
      };
      mark(-0.56, -0.53, z(2.44), z(2.61), green);
      let r = 0.03 - total / 2;
      for (const [i, t] of tokens.entries()) {
        if (t === "·") mark(r, r + 0.03, base + h / 2 - 0.015, base + h / 2 + 0.015, glyphInk);
        const strokes: Record<string, [number, number, number, number]> = {
          a: [r, r + w, base + h - s, base + h], b: [r + w - s, r + w, base + h / 2, base + h],
          c: [r + w - s, r + w, base, base + h / 2], d: [r, r + w, base, base + s],
          e: [r, r + s, base, base + h / 2], f: [r, r + s, base + h / 2, base + h],
          g: [r, r + w, base + h / 2 - s / 2, base + h / 2 + s / 2],
        };
        for (const segment of SEGMENTS[t] ?? "") {
          const [r0, r1, h0, h1] = strokes[segment]!;
          mark(r0, r1, h0, h1, glyphInk);
        }
        r += advance(t) + gap(t, tokens[i + 1]);
      }
    }
  }

  const material: MeshBasicMaterial = new THREE.MeshBasicMaterial({ vertexColors: true });
  const mesh = (from: Batch, name: string) => {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(from.position, 3));
    geometry.setAttribute("color", new THREE.Float32BufferAttribute(from.color, 3));
    geometry.setIndex(from.index);
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    const result = new THREE.Mesh(geometry, material);
    result.name = name;
    return result;
  };
  const guard = mesh(shell, "jr-metropolitan-deck-guard");
  const trim = mesh(finish, "jr-metropolitan-deck-finish");

  // The last turn's beams leave the outer corner open; cap it within the stair's tread width.
  const end = branches[last]!;
  const fills: DeckFill[] = [{
    x0: end.x + BEAM_CAP, x1: end.x + half, y0: south, y1: deckY - BEAM_CAP, top: deckZ, depth: BEAM_DEPTH,
  }];
  return {
    meshes: [guard, trim], colliders: [guard], fills, branches, notchEast,
    dispose() {
      guard.geometry.dispose();
      trim.geometry.dispose();
      material.dispose();
    },
  };
}
