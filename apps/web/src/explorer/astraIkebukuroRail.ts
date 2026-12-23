// Astra parity (2026-12-14 JST): the Ikebukuro `?next=1` JR lane (stations/ikebukuro/scene/rail/jr.ts) in the
// Yamanote rally's look. The lane builder merges flat MeshBasic boxes per colour and role (deck, steps, yellow line,
// steel, ballast, canopy, escalator), which the global skin never converts. This dresser reads those boxes back
// (each is a transformed unit BoxGeometry), hides the flat meshes and draws the same boxes again:
// - on each island pair, one rally Kit (stations/shared/yamanote/kit.ts, the rally platform's own finishes) in
//   island-local coordinates: stone deck, coping and white line, ribbed tactile strip, trackbed asphalt, rails on
//   webs, sleepers, end fences at the stair wells, painted columns with plinth and ivory panel, a canopy with
//   fascia, battens and two rows of cased lights (the only emitters);
// - stairs, escalators, paid-hall floors, handrails, lift shafts and the South paid-hall shell as merged
//   MeshStandard parts in the rally palette, which the global skin then lights; ink nosings on every tread; a rally
//   passage dado, gold line, accent band and luminaires inside the South paid hall;
// - lift cars take a lit alloy floor.
// - JR landmark pass (2026-12-15 JST): on islands 1/2, 3/4 and 7/8 an exposed oxidised-teal Warren spine truss
//   along the builder's own column line, tapered cross rafters on each column, silver gussets, column collars and
//   knee braces, and a warm practical strip under the spine, all fitted to the read-back canopy slab and columns and
//   kept above head height and clear of the light rows; one double-sided dot-matrix line guide per island, hung on
//   rods from the soffit, its rows the lane's own platform numbers, lines and directions (jr.json) with each face
//   showing the platforms in the order its viewer sees them. Islands 5/6 keep the rally platform's own roof, and
//   its departures boards are redrawn from the same data. No times, car counts or arrival calls anywhere.
// - Island paving (2026-12-16 JST): on the islands the rally platform does not cover, the deck is laid as precast
//   stone panels on the rally pavement's 0.6 × 0.9 m module with open joints 3 mm deep, slight per-panel tone, a
//   darker boarding band inside the tactile strip, and a graded surround at each column foot for contact shade.
//   Every piece is clipped to one deck slab; under each slab's panels lies one grout bed, which is all the joints
//   show. Tile-face pass (2026-12-16 JST): panels, surrounds and beds are single upward-facing quads (2 triangles
//   each, no 3 mm vertical faces to catch low light and glint at distance) in one InstancedMesh per island that
//   shares the island kit's paint material; the beds' free perimeter gets a one-quad skirt so no slit shows. The
//   deck slab under it drops by SLAB_DROP, so the walking face stays at the deck top. The column's ivory is
//   re-toned for the kit's unshadowed warm direct light (COLUMN_IVORY).
// - Lit vertex dress (2026-12-16 JST): the builder's vertex-coloured island dress and Metropolitan deck guard and
//   lining (unlit MeshBasic) take a MeshStandard paint the global skin lights, with their baked face shade divided
//   back out and their own colours and gradients kept; their lamp faces move into one lit mesh.
// Look only: the hidden flat meshes keep their geometry and still take the walk and wall rays; nothing is added to
// the lane's walkable or collider lists. Every change returns a restore, so `?skin=legacy` never sees any of it.
import * as T from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { Kit, release, type Finish } from "../../../../stations/shared/yamanote/kit.ts";
import { drawLineGuide, type GuideRow, type LineGuide } from "../../../../stations/shared/yamanote/graphics.ts";
import jr from "../../../../stations/ikebukuro/data/rail/jr.json";

/** The lane builder's flat colours (jr.ts). */
export const JR_FLAT = {
  deck: 0xb6b1a2, steps: 0x887f73, yellow: 0xe5b33c, steel: 0x686b69, ballast: 0x383937, canopy: 0xc6c9c4, escalator: 0x484b4c,
} as const;
type Source = keyof typeof JR_FLAT;
const SOURCE = new Map<number, Source>(Object.entries(JR_FLAT).map(([k, v]) => [v, k as Source]));

export const JR_LANE = "jr-platform-preview";

/** One box read back from a merged geometry: its full transform (unit box → lane space) and size. */
export interface FlatBox { source: Source; matrix: T.Matrix4; center: T.Vector3; size: T.Vector3; tilted: boolean }

const unitAxes = [new T.Vector3(), new T.Vector3(), new T.Vector3()];
/**
 * Read the boxes of a merged BoxGeometry batch back: BoxGeometry lays out 24 vertices as the +x, −x, +y, −y, +z, −z
 * faces (4 each), and every transform jr.ts applies (scale, then rotations and translations) is affine, so each face
 * pair's mean difference is that box axis and the vertex mean is its centre. Null when the layout does not fit.
 */
export function readBoxes(geometry: T.BufferGeometry, source: Source): FlatBox[] | null {
  const pos = geometry.attributes.position as T.BufferAttribute | undefined;
  if (!pos || pos.count % 24 !== 0) return null;
  const out: FlatBox[] = [];
  const mean = (start: number, n: number, into: T.Vector3) => {
    into.set(0, 0, 0);
    for (let i = start; i < start + n; i++) into.x += pos.getX(i), into.y += pos.getY(i), into.z += pos.getZ(i);
    return into.multiplyScalar(1 / n);
  };
  const a = new T.Vector3(), b = new T.Vector3();
  for (let base = 0; base < pos.count; base += 24) {
    for (let k = 0; k < 3; k++) unitAxes[k]!.copy(mean(base + 8 * k, 4, a)).sub(mean(base + 8 * k + 4, 4, b));
    const [x, y, z] = unitAxes as [T.Vector3, T.Vector3, T.Vector3];
    const center = mean(base, 24, new T.Vector3());
    const size = new T.Vector3(x.length(), y.length(), z.length());
    if (!(size.x > 0 && size.y > 0 && size.z > 0)) return null;
    const matrix = new T.Matrix4().makeBasis(x, y, z).setPosition(center);
    const tilted = Math.abs(y.y / size.y) < 0.9999 || Math.abs(x.x / size.x) < 0.9999;
    out.push({ source, matrix, center, size, tilted });
  }
  return out;
}

/** An island pair (two platform faces on one deck), from the deck slabs: lane-space bounds and deck top. */
export interface Island { x0: number; x1: number; z0: number; z1: number; top: number; rally: boolean }

/** One of the builder's 0.28 m deck slabs (plan-aligned). */
const isSlab = (b: FlatBox) => b.source === "deck" && !b.tilted && Math.abs(b.size.y - 0.28) < 0.01;

/** Group the 0.28 m deck slabs into islands: slabs whose footprints touch belong to the same deck. */
export function findIslands(boxes: FlatBox[]): Island[] {
  const slabs = boxes.filter(isSlab);
  const islands: Island[] = [];
  for (const s of slabs) {
    const r = { x0: s.center.x - s.size.x / 2, x1: s.center.x + s.size.x / 2, z0: s.center.z - s.size.z / 2, z1: s.center.z + s.size.z / 2, top: s.center.y + 0.14 };
    const hit = islands.find((i) => Math.abs(i.top - r.top) < 0.05 && r.x0 <= i.x1 + 0.01 && r.x1 >= i.x0 - 0.01 && r.z0 <= i.z1 + 0.01 && r.z1 >= i.z0 - 0.01);
    if (hit) {
      hit.x0 = Math.min(hit.x0, r.x0); hit.x1 = Math.max(hit.x1, r.x1);
      hit.z0 = Math.min(hit.z0, r.z0); hit.z1 = Math.max(hit.z1, r.z1);
    } else islands.push({ ...r, rally: false });
  }
  return islands.sort((p, q) => p.x0 - q.x0);
}

/** The island a box belongs to (deck, edges, tracks either side, canopy and columns), or null for halls and stairs. */
function islandOf(b: FlatBox, islands: Island[]): Island | null {
  const tread = (b.source === "steps" && b.size.x > 2.3) || b.source === "escalator";
  if (tread) return null;
  for (const i of islands) {
    if (b.center.x < i.x0 - 3.7 || b.center.x > i.x1 + 3.7 || b.center.z < i.z0 - 1.5 || b.center.z > i.z1 + 1.5) continue;
    if (b.center.y < i.top - 1.2 || b.center.y > i.top + 3.9) continue;
    // Walk links on the deck are dressed as deck; sloped links and handrails belong to the stairs.
    if (b.tilted && !(b.source === "deck" && Math.abs(b.center.y + b.size.y / 2 - i.top) < 0.03 && b.center.x > i.x0 && b.center.x < i.x1)) return null;
    return i;
  }
  return null;
}

const keep = (o: T.Object3D) => { o.traverse((c) => { c.userData.astraSkin = false; }); return o; };
const euler = new T.Euler(), quat = new T.Quaternion(), vPos = new T.Vector3(), vScale = new T.Vector3();

/**
 * Put one read-back box into a Kit, at the same place (kit origin at `o`), with a rally colour and finish. `drop` lowers
 * the top of an upright box (plan rotation only) and keeps its bottom and sides.
 */
function kitBox(k: Kit, o: T.Vector3, b: FlatBox, color: number, finish: Finish = "paint", grow = new T.Vector3(), drop = 0) {
  b.matrix.decompose(vPos, quat, vScale);
  euler.setFromQuaternion(quat, "YXZ");
  const d = Math.abs(euler.x) < 1e-4 && Math.abs(euler.z) < 1e-4 ? drop : 0;
  k.box(vPos.x - o.x, vPos.y - d / 2 - o.y, vPos.z - o.z, vScale.x + grow.x, vScale.y + grow.y - d, vScale.z + grow.z, color, finish, euler.z, euler.y, false, euler.x);
}

/** One guide face to draw into the lane's atlas: where it hangs (island kit space) and what it shows. */
interface GuideFace { matrix: T.Matrix4; width: number; height: number; guide: LineGuide }

/** Dress one island pair; the kit's origin is the deck centre so the rally light field (bays, edge glow) lines up. */
function dressIsland(island: Island, boxes: FlatBox[]): { kit: Kit; faces: GuideFace[]; truss: number; paving: Paving; tops: Tops } {
  const width = island.x1 - island.x0, length = island.z1 - island.z0;
  const o = new T.Vector3((island.x0 + island.x1) / 2, island.top, (island.z0 + island.z1) / 2);
  const k = new Kit({ station: "ikebukuro", width, length, number: 0 });
  const half = width / 2;
  let slab: Slab | null = null;
  const columns: Array<{ x: number; z: number }> = [], hangers: number[] = [];
  // Paving: panels, surrounds and grout beds collect as top-face quads (mount() draws them in one batch); the slabs
  // under them drop by SLAB_DROP so their tops stay hidden well below the bed quad (no z-fight).
  const tops = topSink();
  const paving = island.rally ? { panels: 0, grout: 0, aprons: 0 } : paveIsland(tops,
    boxes.filter(isSlab).map((b) => ({
      x0: b.center.x - b.size.x / 2 - o.x, x1: b.center.x + b.size.x / 2 - o.x,
      z0: b.center.z - b.size.z / 2 - o.z, z1: b.center.z + b.size.z / 2 - o.z,
    })),
    boxes.filter((b) => b.source === "canopy" && b.size.y > 2).map((b) => ({ x: b.center.x - o.x, z: b.center.z - o.z })),
    Math.round(island.x0 * 10));
  for (const b of boxes) {
    const x = b.center.x - o.x, y = b.center.y - o.y, z = b.center.z - o.z;
    const top = y + b.size.y / 2;
    switch (b.source) {
      case "deck":
        // Under the beds and panels, the slabs (and walk links lying on the deck, 2 mm lower still) drop by SLAB_DROP.
        kitBox(k, o, b, DECK_STONE, "paint", undefined,
          paving.panels && Math.abs(top) < 0.03 ? SLAB_DROP + (isSlab(b) ? 0 : 0.002) : 0);
        break;
      case "ballast":
        kitBox(k, o, b, 0x38393f, "asphalt");
        break;
      case "steps": // sleepers
        kitBox(k, o, b, 0x655f59);
        break;
      case "steel":
        if (b.size.y < 0.2 && b.size.z > 1) {
          // Rail: a dark web with the polished head on top (platform.ts trackbed()).
          kitBox(k, o, b, 0x62524a);
          k.box(x, top - 0.0295, z, 0.108, 0.059, b.size.z, 0xa7a6a3, "alloy");
        } else if (b.size.y > 0.8 && b.size.y < 1.1) {
          // Well-end barrier: the rally end fence (alloy rail, steel panel, yellow band).
          kitBox(k, o, b, 0x536578, "alloy");
          k.box(x, top - 0.03, z, b.size.x + 0.02, 0.059, b.size.z + 0.04, 0xa9b2bc, "alloy");
          k.box(x, top - 0.47, z, b.size.x + 0.01, 0.116, b.size.z + 0.03, 0xedbb41);
        } else kitBox(k, o, b, 0x626e7a, "alloy");
        break;
      case "yellow": {
        if (island.rally) break; // the rally platform draws its own edges()
        // The line keeps its place; the rally edge adds coping, a white line and the strip's ribs.
        const side = Math.sign(x) || 1, edge = side * half;
        kitBox(k, o, b, 0xf7bd39, "paint", new T.Vector3(0, 0.004, 0));
        for (let zz = z - b.size.z / 2 + 0.125; zz < z + b.size.z / 2; zz += 0.25) k.box(x, top + 0.004, zz, b.size.x, 0.004, 0.012, 0xbd8629);
        k.box(edge - side * 0.17, top - 0.006, z, 0.104, 0.02, b.size.z, 0xedf0eb);
        k.box(edge - side * 0.06, top - 0.008, z, 0.12, 0.015, b.size.z, 0x666974, "asphalt");
        break;
      }
      case "canopy":
        if (b.size.y > 2) {
          if (island.rally) break; // the rally platform's own columns stand here
          column(k, x, z, top);
          columns.push({ x, z });
        } else if (b.size.x > 3) {
          canopy(k, x, z, b.size.x, b.size.z, y, top);
          slab = { x, z, w: b.size.x, d: b.size.z, bottom: y - b.size.y / 2 };
        } else {
          kitBox(k, o, b, 0x626e7a, "alloy"); // sign hangers
          hangers.push(z);
        }
        break;
      case "escalator":
        break;
    }
  }
  const faces: GuideFace[] = [];
  let truss = 0;
  if (!island.rally && slab) {
    truss = canopyTruss(k, slab, columns);
    const at = guideSpot(slab, columns, hangers);
    const rows = islandRows(island);
    if (at !== null && rows.length) faces.push(...guideBoard(k, slab, at, rows));
  }
  return { kit: k, faces, truss, paving, tops };
}

// ---------------------------------------------------------------------------------------------------------
// Island paving.

/** The deck's rally stone (the flat deck's dressed tone, unchanged). */
export const DECK_STONE = 0xb3ad9f;
/**
 * The column panel's ivory, re-toned for this kit's light. Without PLATFORM_SUN every face under the canopy takes a
 * constant 0.55 of the kit's warm direct term, so the rally's 0xe8e9dc clips to a yellow lantern on faces turned to
 * the sun. This albedo lands those faces at a warm ivory and keeps the brightest bay under 0.95 in every channel.
 */
export const COLUMN_IVORY = 0xabc0cb;
/** The kit column's foot plate (column()): plan size along x and z. */
export const COLUMN_FOOT = { x: 0.595, z: 0.649 } as const;
/**
 * Panel module (the rally pavement's 0.6 × 0.9 m grid), open joint width, the deck's drop under the paving (grout bed
 * plus panel), the grout face below the panel face (the panel's thickness, so the joint's depth), the edge band
 * (platform edge to the tactile strip's inner side, under the edge dress, no field joints) and the column surround:
 * reach beyond the foot, graded bands, contact shade at the foot.
 */
export const PAVING = {
  module: { x: 0.6, z: 0.9 }, joint: 0.014, depth: 0.004, grout: 0.003, edge: 0.55,
  apron: 0.22, rings: 8, contact: 0.3, falloff: 0.07,
} as const;
/** Grout luminance against the deck stone (linear). */
export const GROUT_SHADE = 0.55;
/**
 * How far the deck slab drops under the paving. The panels are now bare quads, so the slab top must sit well below the
 * bed quad (3 mm under the walking face) or it would z-fight it at distance; the bed's perimeter skirt spans this
 * height, so the slab's own side continues it with no gap.
 */
export const SLAB_DROP = 0.03;
/** The skirt stops this far under the panel face (a hair, so it is not mistaken for a walking face). */
const SKIRT_GAP = 0.0005;

/** A plan rectangle in island kit space (x across, z along; deck face at y 0). */
export interface DeckRect { x0: number; x1: number; z0: number; z1: number }
/** What paveIsland laid: panel pieces, grout beds (one per slab) and column surrounds. */
export interface Paving { panels: number; grout: number; aprons: number }

const tint = new T.Color();
/** A hex colour scaled in linear light, with an optional warm (+) or cool (−) shift. */
export function shadeHex(hex: number, k: number, warm = 0): number {
  tint.setHex(hex).multiplyScalar(k);
  tint.r *= 1 + warm;
  tint.b *= 1 - warm;
  return tint.getHex();
}

/** Contact shade of the column surround at distance `d` (m) from the foot plate. */
export const apronShade = (d: number) => 1 - PAVING.contact * Math.exp(-d / PAVING.falloff);

/** Deterministic 0–1 hash of a panel's grid cell. */
function cellHash(i: number, j: number, salt: number): number {
  let h = Math.imul(i + 0x632be5ab, 0x85ebca6b) ^ Math.imul(j + 0x9e3779b9, 0xc2b2ae35) ^ Math.imul(salt, 0x27d4eb2f);
  h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 12; h = Math.imul(h, 0x297a2d39); h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}

const clip = (a: DeckRect, b: DeckRect): DeckRect =>
  ({ x0: Math.max(a.x0, b.x0), x1: Math.min(a.x1, b.x1), z0: Math.max(a.z0, b.z0), z1: Math.min(a.z1, b.z1) });
const area = (r: DeckRect) => Math.max(0, r.x1 - r.x0) * Math.max(0, r.z1 - r.z0);
const widen = (r: DeckRect, d: number): DeckRect => ({ x0: r.x0 - d, x1: r.x1 + d, z0: r.z0 - d, z1: r.z1 + d });
const solid = (r: DeckRect) => r.x1 - r.x0 > 1e-4 && r.z1 - r.z0 > 1e-4;
/** `r` minus `hole`: up to four rectangles. */
function subtract(r: DeckRect, hole: DeckRect): DeckRect[] {
  if (!solid(clip(r, hole))) return [r];
  const mx0 = Math.max(r.x0, hole.x0), mx1 = Math.min(r.x1, hole.x1);
  return [
    { x0: r.x0, x1: hole.x0, z0: r.z0, z1: r.z1 }, { x0: hole.x1, x1: r.x1, z0: r.z0, z1: r.z1 },
    { x0: mx0, x1: mx1, z0: r.z0, z1: hole.z0 }, { x0: mx0, x1: mx1, z0: hole.z1, z1: r.z1 },
  ].filter(solid);
}
/** The four bars between two nested rectangles. */
const frame = (inner: DeckRect, outer: DeckRect): DeckRect[] => [
  { x0: outer.x0, x1: outer.x1, z0: outer.z0, z1: inner.z0 }, { x0: outer.x0, x1: outer.x1, z0: inner.z1, z1: outer.z1 },
  { x0: outer.x0, x1: inner.x0, z0: inner.z0, z1: inner.z1 }, { x0: inner.x1, x1: outer.x1, z0: inner.z0, z1: inner.z1 },
];

/**
 * Lay an island deck (its slabs in kit space, deck face at y 0) as precast panels: a grid on the rally module across
 * the field between the edge bands, the outer panels running on under the edge dress, and one grid along the island
 * so joints line up across slabs. Every piece lies inside one slab: a panel over a slab seam is laid as two flush
 * halves of one tone, and panels stop flush at the deck's edges (stair wells, platform ends). Panels are
 * PAVING.grout thick; under each slab's panels one grout bed fills down to −PAVING.depth, and the open joints show
 * it. Panel tones vary by a hashed ±3.5 %, a few replaced panels sit lighter and cooler, and the boarding band inside
 * each tactile strip is a little darker. Each column whose surround fits on the deck, clear of the others, gets an
 * apron graded darker toward the foot, ringed by one open joint. Pieces, surrounds and beds are disjoint. Returns
 * the counts; boxes go to `k` in draw order (panels, surrounds, beds). The sink may draw a box's top face only (the
 * dresser does: see topSink).
 */
export function paveIsland(k: Sink, slabs: DeckRect[], columns: Array<{ x: number; z: number }>, seed = 0): Paving {
  const out: Paving = { panels: 0, grout: 0, aprons: 0 };
  // The deck as disjoint rectangles, each inside one source slab (the builder's slabs only touch; an overlap would
  // otherwise stack two faces).
  const deck: DeckRect[] = [];
  for (const s of slabs.filter(solid)) deck.push(...deck.reduce((parts, d) => parts.flatMap((p) => subtract(p, d)), [s]));
  if (!deck.length) return out;
  const { module: m, joint: g, depth, grout: face, edge, apron, rings } = PAVING;
  const x0 = Math.min(...deck.map((s) => s.x0)), x1 = Math.max(...deck.map((s) => s.x1));
  const z0 = Math.min(...deck.map((s) => s.z0)), z1 = Math.max(...deck.map((s) => s.z1));
  const fx0 = x0 + edge, fx1 = x1 - edge;
  if (fx1 - fx0 < m.x || z1 - z0 < m.z) return out;
  const nx = Math.max(1, Math.round((fx1 - fx0) / m.x)), nz = Math.max(1, Math.round((z1 - z0) / m.z));
  const xs = [x0, ...Array.from({ length: nx - 1 }, (_, i) => fx0 + ((fx1 - fx0) * (i + 1)) / nx), x1];
  const zs = Array.from({ length: nz + 1 }, (_, j) => z0 + ((z1 - z0) * j) / nz);
  /** Whether the deck covers `r` (its rectangles are disjoint, so their overlaps add up). */
  const covered = (r: DeckRect) => deck.reduce((a, d) => a + area(clip(r, d)), 0) >= area(r) - 1e-6;
  const put = (r: DeckRect, y0: number, y1: number, color: number) =>
    k.box((r.x0 + r.x1) / 2, (y0 + y1) / 2, (r.z0 + r.z1) / 2, r.x1 - r.x0, y1 - y0, r.z1 - r.z0, color);
  /** Grid cells (index) whose span [at[i], at[i + 1]] crosses [lo, hi]. */
  const cells = (n: number, at: number[], lo: number, hi: number) => {
    const hit: number[] = [];
    for (let i = 0; i < n; i++) if (at[i]! < hi && at[i + 1]! > lo) hit.push(i);
    return hit;
  };

  // Column surrounds: the foot plate grown by the apron and its joint, wholly on deck and clear of the others.
  const reach = (foot: DeckRect) => widen(foot, apron + g);
  const feet: DeckRect[] = [];
  for (const c of columns) {
    const foot = { x0: c.x - COLUMN_FOOT.x / 2, x1: c.x + COLUMN_FOOT.x / 2, z0: c.z - COLUMN_FOOT.z / 2, z1: c.z + COLUMN_FOOT.z / 2 };
    if (covered(widen(reach(foot), 0.002)) && !feet.some((f) => solid(clip(reach(f), reach(foot))))) feet.push(foot);
  }
  const holes = feet.map(reach);

  // Panels, slab by slab, over only the cells that slab touches; a cell's tone hashes its grid place, not its slab.
  for (const d of deck) {
    const js = cells(nz, zs, d.z0, d.z1);
    for (const i of cells(nx, xs, d.x0, d.x1)) {
      const band = i === 0 || i === nx - 1 ? 0.965 : i === 1 || i === nx - 2 ? 0.985 : 1;
      for (const j of js) {
        const cell = clip({
          x0: xs[i]! + (i ? g / 2 : 0), x1: xs[i + 1]! - (i < nx - 1 ? g / 2 : 0),
          z0: zs[j]! + (j ? g / 2 : 0), z1: zs[j + 1]! - (j < nz - 1 ? g / 2 : 0),
        }, d);
        if (!solid(cell)) continue;
        let pieces = [cell];
        for (const h of holes) if (solid(clip(cell, h))) pieces = pieces.flatMap((p) => subtract(p, h));
        if (!pieces.length) continue;
        const replaced = cellHash(i, j, seed + 3) < 0.07;
        const color = shadeHex(DECK_STONE, band * (1 + 0.07 * (cellHash(i, j, seed + 1) - 0.5)) + (replaced ? 0.05 : 0),
          0.024 * (cellHash(i, j, seed + 2) - 0.5) - (replaced ? 0.015 : 0));
        for (const p of pieces) { put(p, -face, 0, color); out.panels++; }
      }
    }
  }

  // Column surrounds: the foot's own plate, then graded bands out to the apron, each clipped to the slabs it crosses.
  const lay = (r: DeckRect, color: number) => {
    for (const d of deck) {
      const q = clip(r, d);
      if (solid(q)) put(q, -face, 0, color);
    }
  };
  const s = apron / rings;
  for (const foot of feet) {
    lay(foot, shadeHex(DECK_STONE, apronShade(0)));
    for (let r = 0; r < rings; r++) {
      const color = shadeHex(DECK_STONE, apronShade((r + 0.5) * s));
      for (const bar of frame(widen(foot, r * s), widen(foot, (r + 1) * s))) lay(bar, color);
    }
    out.aprons++;
  }

  // One grout bed per deck rectangle, under its panels: the joints (and the ring round each surround) show it.
  const bed = shadeHex(DECK_STONE, GROUT_SHADE);
  for (const d of deck) { put(d, -depth, -face, bed); out.grout++; }
  return out;
}

/**
 * What paveIsland laid, kept as top faces: `quads` is x, y (face height), z, width (x), depth (z), colour per piece;
 * `beds` the grout beds' plan rectangles (the pieces whose face lies under the walking face).
 */
export interface Tops { box: Kit["box"]; quads: number[]; beds: DeckRect[] }
/** A paveIsland sink that keeps only each box's top face (and the beds' plans), not a Kit box. */
export function topSink(): Tops {
  const quads: number[] = [], beds: DeckRect[] = [];
  return {
    quads, beds,
    box: (x, y, z, w, h, d, color) => {
      const top = y + h / 2;
      quads.push(x, top, z, w, d, color);
      if (top < -1e-9) beds.push({ x0: x - w / 2, x1: x + w / 2, z0: z - d / 2, z1: z + d / 2 });
    },
  };
}

/**
 * The beds' free perimeter as skirt segments (centre x, centre z, length, outward normal x, z): the stretches of each
 * bed's sides that no other bed touches. They close the gap between the bed's top and the walking face.
 */
export function skirtsOf(beds: DeckRect[]): number[] {
  const out: number[] = [];
  const sides = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;
  for (let i = 0; i < beds.length; i++) {
    const b = beds[i]!;
    for (const [nx, nz] of sides) {
      const alongX = nz !== 0;
      const at = nx > 0 ? b.x1 : nx < 0 ? b.x0 : nz > 0 ? b.z1 : b.z0;
      const lo = alongX ? b.x0 : b.z0, hi = alongX ? b.x1 : b.z1;
      const shut: Array<[number, number]> = [];
      for (let j = 0; j < beds.length; j++) {
        const c = beds[j]!;
        if (j === i) continue;
        const cAt = nx > 0 ? c.x0 : nx < 0 ? c.x1 : nz > 0 ? c.z0 : c.z1;
        if (Math.abs(cAt - at) > 1e-6) continue;
        const a = alongX ? c.x0 : c.z0, e = alongX ? c.x1 : c.z1;
        if (e > lo && a < hi) shut.push([Math.max(a, lo), Math.min(e, hi)]);
      }
      shut.sort((p, q) => p[0] - q[0]);
      let from = lo;
      const emit = (s: number, e: number) => {
        if (e - s > 1e-4) out.push(alongX ? (s + e) / 2 : at, alongX ? at : (s + e) / 2, e - s, nx, nz);
      };
      for (const [s, e] of shut) { emit(from, s); from = Math.max(from, e); }
      emit(from, hi);
    }
  }
  return out;
}

/** One unit quad facing +y at local height 0.5 (x and z span −0.5…0.5), two triangles. */
function quadGeometry(): T.BufferGeometry {
  const g = new T.BufferGeometry();
  g.setAttribute("position", new T.Float32BufferAttribute([-0.5, 0.5, -0.5, 0.5, 0.5, -0.5, 0.5, 0.5, 0.5, -0.5, 0.5, 0.5], 3));
  g.setAttribute("normal", new T.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0], 3));
  g.setIndex([0, 3, 2, 0, 2, 1]);
  return g;
}

const qx = new T.Vector3(), qy = new T.Vector3(), qz = new T.Vector3(), qp = new T.Vector3();
const qm = new T.Matrix4(), qc = new T.Color();

/**
 * One InstancedMesh of the island's paving: every top face as an upward quad at its height (the instance sits half a
 * unit below it so the unit-box extent ends on the face), and a one-quad skirt on each free bed side, from the slab's
 * drop up to a hair under the panel face. Drawn with the island kit's paint material (its stone finish). Null when
 * there is nothing to draw.
 */
function topFaces(material: T.Material, tops: Tops): T.InstancedMesh | null {
  const skirts = skirtsOf(tops.beds), n = tops.quads.length / 6, count = n + skirts.length / 5;
  if (!count) return null;
  const mesh = new T.InstancedMesh(quadGeometry(), material, count);
  const q = tops.quads;
  for (let i = 0; i < n; i++) {
    const a = 6 * i;
    // x axis scaled by the width, y the face normal, z by the depth (right-handed).
    qm.makeBasis(qx.set(q[a + 3]!, 0, 0), qy.set(0, 1, 0), qz.set(0, 0, q[a + 4]!)).setPosition(qp.set(q[a]!, q[a + 1]! - 0.5, q[a + 2]!));
    mesh.setMatrixAt(i, qm);
    mesh.setColorAt(i, qc.setHex(q[a + 5]!));
  }
  const bed = shadeHex(DECK_STONE, GROUT_SHADE), h = SLAB_DROP - SKIRT_GAP, yc = -(SLAB_DROP + SKIRT_GAP) / 2;
  for (let i = 0; i < skirts.length / 5; i++) {
    const a = 5 * i, len = skirts[a + 2]!, nx = skirts[a + 3]!, nz = skirts[a + 4]!;
    // Normal along the quad's y, the edge along its x, the height up its z: x = y × z keeps the winding outward.
    qm.makeBasis(qx.set(-nz * len, 0, nx * len), qy.set(nx, 0, nz), qz.set(0, h, 0))
      .setPosition(qp.set(skirts[a]! - 0.5 * nx, yc, skirts[a + 1]! - 0.5 * nz));
    mesh.setMatrixAt(n + i, qm);
    mesh.setColorAt(n + i, qc.setHex(bed));
  }
  mesh.name = "JR · paint";
  return mesh;
}

// ---------------------------------------------------------------------------------------------------------
// Canopy truss and line guides (JR landmark pass).

/** The builder's canopy slab in island kit space: centre, plan size and soffit height above the deck. */
export interface Slab { x: number; z: number; w: number; d: number; bottom: number }
/** Box sink: a Kit, or a recorder in tests. */
type Sink = Pick<Kit, "box">;

/** Oxidised teal steel, its darker webs, silver gussets and the warm practical strip. */
export const TRUSS = { teal: 0x3d7d76, web: 0x2e625d, silver: 0xc3cbce, warm: 0xffd29a } as const;
/** Lowest steel above the deck (m): over the 2.1 m sign line and clear of the guide boards. */
export const TRUSS_CLEAR = 2.35;
/** Plan offset of canopy()'s two light rows from the slab centre. */
export const lightRowX = (w: number) => (w + 1.3) / 2 - 1.12;

/**
 * An exposed Warren spine truss along the column line under the soffit, a tapered cross rafter on each column (ending
 * short of the light rows), silver gussets at every node, a collar and knee braces on each column, and a warm lit
 * strip under the spine between columns. Fitted to the slab and the read-back columns; returns the part count.
 */
export function canopyTruss(k: Sink, slab: Slab, columns: Array<{ x: number; z: number }>): number {
  let parts = 0;
  const box = (...a: Parameters<Kit["box"]>) => { k.box(...a); parts++; };
  const b = slab.bottom, topY = b - 0.13, botY = b - 0.61;
  const sx = columns.length ? columns.reduce((a, c) => a + c.x, 0) / columns.length : slab.x;
  const z0 = slab.z - slab.d / 2 + 0.5, z1 = slab.z + slab.d / 2 - 0.5;
  // A member between two points in the y–z (spine) or x–y (rafter) plane: its long axis is the box's y.
  const strutZ = (x: number, ya: number, za: number, yb: number, zb: number, t: number, color: number) =>
    box(x, (ya + yb) / 2, (za + zb) / 2, t, Math.hypot(yb - ya, zb - za), t, color, "alloy", 0, 0, false, Math.atan2(zb - za, yb - ya));
  const strutX = (xa: number, ya: number, xb: number, yb: number, z: number, t: number, d: number, color: number) =>
    box((xa + xb) / 2, (ya + yb) / 2, z, t, Math.hypot(xb - xa, yb - ya), d, color, "alloy", Math.atan2(-(xb - xa), yb - ya));

  // Spine: chords with flange caps, Warren diagonals at ~1.6 m panels, a gusset at every node, end posts.
  const n = Math.max(2, Math.round((z1 - z0) / 1.6)), panel = (z1 - z0) / n;
  box(sx, topY, (z0 + z1) / 2, 0.15, 0.1, z1 - z0, TRUSS.teal, "alloy");
  box(sx, botY, (z0 + z1) / 2, 0.13, 0.09, z1 - z0, TRUSS.teal, "alloy");
  box(sx, botY - 0.05, (z0 + z1) / 2, 0.16, 0.012, z1 - z0, TRUSS.silver, "alloy");
  for (let i = 0; i < n; i++) {
    const za = z0 + i * panel, zm = za + panel / 2;
    strutZ(sx, botY, za, topY, zm, 0.07, TRUSS.web);
    strutZ(sx, topY, zm, botY, za + panel, 0.07, TRUSS.web);
    box(sx, topY - 0.04, zm, 0.17, 0.16, 0.28, TRUSS.silver, "alloy");
  }
  for (let i = 0; i <= n; i++) box(sx, botY + 0.03, z0 + i * panel, 0.17, 0.16, 0.26, TRUSS.silver, "alloy");
  for (const z of [z0, z1]) box(sx, (topY + botY) / 2, z, 0.1, topY - botY, 0.1, TRUSS.teal, "alloy");

  // Cross rafters: flat top chord, bottom chord tapering from the column to the ends, verticals every ~0.8 m.
  const ex = lightRowX(slab.w) - 0.32, cy = topY - 0.16, ends = [slab.x - ex, slab.x + ex] as const;
  const bottomAt = (x: number) => botY + (cy - botY) * Math.min(1, Math.abs(x - sx) / Math.max(0.01, Math.abs((x < sx ? ends[0] : ends[1]) - sx)));
  for (const c of columns) {
    if (Math.abs(sx - slab.x) >= ex - 0.3) break;
    box(slab.x, topY, c.z, 2 * ex, 0.1, 0.13, TRUSS.teal, "alloy");
    for (const end of ends) {
      strutX(sx, botY, end, cy, c.z, 0.08, 0.11, TRUSS.teal);
      const span = end - sx, steps = Math.max(1, Math.round(Math.abs(span) / 0.8));
      for (let j = 1; j < steps; j++) {
        const x = sx + (span * j) / steps, y0 = bottomAt(x);
        box(x, (y0 + topY) / 2, c.z, 0.05, topY - y0, 0.06, TRUSS.web, "alloy");
      }
      box(end, topY - 0.06, c.z, 0.2, 0.2, 0.17, TRUSS.silver, "alloy");
    }
    // Column head: a silver collar plate through the spine, a collar above the band and four knee braces.
    box(sx, (topY + botY) / 2, c.z, 0.3, topY - botY + 0.22, 0.44, TRUSS.silver, "alloy");
    const knee = Math.max(botY - 0.4, TRUSS_CLEAR + 0.05);
    box(sx, knee, c.z, 0.31, 0.08, 0.31, TRUSS.silver, "alloy");
    for (const s of [-1, 1]) {
      strutZ(sx, knee, c.z, botY, c.z + s * 0.9, 0.06, TRUSS.web);
      const kx = sx + s * 0.9;
      if (Math.abs(kx - slab.x) < ex) strutX(sx, knee, kx, bottomAt(kx), c.z, 0.06, 0.06, TRUSS.web);
    }
  }

  // Warm practical strip under the spine, broken at each column.
  const stops = [z0, ...columns.map((c) => c.z).filter((z) => z > z0 && z < z1).sort((a, b) => a - b), z1];
  for (let i = 0; i + 1 < stops.length; i++) {
    const a = stops[i]! + (i ? 0.35 : 0.2), e = stops[i + 1]! - (i + 2 < stops.length ? 0.35 : 0.2);
    if (e - a > 0.5) box(sx, botY - 0.063, (a + e) / 2, 0.05, 0.014, e - a, TRUSS.warm, "lit");
  }
  return parts;
}

/** Guide board size (m): face width and height, face centre above the deck; the case is 8 cm larger. */
export const BOARD = { w: 2.78, h: 0.44, y: 2.4 } as const;

/**
 * Where an island's guide hangs (island kit z): in the widest gap between columns, at least 3 m from the builder's
 * own platform signs (their hangers) and 2.2 m from a column; null when no gap fits.
 */
export function guideSpot(slab: Slab, columns: Array<{ z: number }>, hangers: number[]): number | null {
  const zs = columns.map((c) => c.z).sort((a, b) => a - b);
  const gaps = zs.slice(1).map((z, i) => [zs[i]!, z] as const).sort((a, b) => (b[1] - b[0]) - (a[1] - a[0]));
  for (const [a, b] of gaps) {
    for (const t of [0.5, 0.35, 0.65, 0.25, 0.75]) {
      const z = a + (b - a) * t;
      if (hangers.every((h) => Math.abs(h - z) >= 3) && zs.every((c) => Math.abs(c - z) >= 2.2)
        && Math.abs(z - slab.z) < slab.d / 2 - 3) return z;
    }
  }
  return null;
}

/** The lane's own signs' line colours (jr.ts accent). */
const ACCENT: Record<string, string> = { JA: "#69c4ab", JS: "#f39b73", JY: "#91c934" };

type LaneData = typeof jr;
/** The rows for the platforms whose centreline lies on an island, west first, from the lane's data only. */
export function islandRows(island: Pick<Island, "x0" | "x1">, data: LaneData = jr): GuideRow[] {
  const names = data.serviceNames as Record<string, { ja: string; en: string; stationCode?: string }>;
  return data.platforms
    .filter((p) => p.centerline && p.centerline[0]![0]! > island.x0 - 0.01 && p.centerline[0]![0]! < island.x1 + 0.01)
    .sort((a, b) => a.centerline[0]![0]! - b.centerline[0]![0]!)
    .map((p) => {
      const lines = p.services.map((sv) => names[sv]).filter((n): n is NonNullable<typeof n> => !!n);
      return {
        number: String(p.number),
        line: { ja: lines.map((n) => n.ja).join("・"), en: lines.map((n) => n.en).join(" / ") },
        code: lines.map((n) => n.stationCode).filter(Boolean).join(" "),
        color: ACCENT[p.services[0]!] ?? "#c9d6df",
        direction: p.direction ?? null,
      };
    });
}

/** The station line for a guide header (the lane's own title). */
const STATION = { ja: jr.line.ja, en: jr.line.en };

/**
 * A double-sided guide on the island's centre line: dark case, two drop rods to the soffit battens, a warm lip. The
 * +z face (seen looking north) lists the platforms west first; the −z face east first, so each arrow points at its
 * platform.
 */
function guideBoard(k: Sink, slab: Slab, z: number, rows: GuideRow[]): GuideFace[] {
  const { w, h, y } = BOARD, top = y + h / 2 + 0.04, soffit = slab.bottom - 0.08;
  k.box(slab.x, y, z, w + 0.08, h + 0.08, 0.12, 0x171e26, "alloy");
  k.box(slab.x, y - h / 2 - 0.045, z, w - 0.1, 0.012, 0.05, TRUSS.warm, "lit");
  for (const s of [-1, 1]) {
    k.box(slab.x + s * (w / 2 - 0.25), (top + soffit) / 2, z, 0.03, soffit - top, 0.03, 0x66727b, "alloy");
    k.box(slab.x + s * (w / 2 - 0.25), soffit - 0.02, z, 0.12, 0.04, 0.12, TRUSS.silver, "alloy");
  }
  return [1, -1].map((s) => ({
    matrix: new T.Matrix4().makeRotationY(s > 0 ? 0 : Math.PI).setPosition(slab.x, y, z + s * 0.062),
    width: w, height: h,
    guide: { station: STATION, rows: s > 0 ? rows : [...rows].reverse() },
  }));
}

/** Draw every guide face into one atlas (1024 px wide, faces stacked); returns the texture and each face's v range. */
function guideAtlas(faces: Array<{ width: number; height: number; guide: LineGuide }>) {
  const px = 1024, units = faces.map((f) => Math.round((1000 * f.height) / f.width));
  const heights = faces.map((f) => Math.round((px * f.height) / f.width));
  const total = heights.reduce((a, b) => a + b + 2, 0);
  const canvas = document.createElement("canvas");
  canvas.width = px;
  canvas.height = total;
  const g = canvas.getContext("2d")!;
  const ranges: Array<[number, number]> = [];
  let y = 0;
  faces.forEach((f, i) => {
    g.save();
    g.beginPath(); g.rect(0, y, px, heights[i]!); g.clip();
    g.translate(0, y);
    g.scale(px / 1000, heights[i]! / units[i]!);
    drawLineGuide(g, f.guide, units[i]!);
    g.restore();
    ranges.push([1 - (y + heights[i]!) / total, 1 - y / total]);
    y += heights[i]! + 2;
  });
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  map.anisotropy = 4;
  return { map, ranges };
}

/**
 * A rally platform column (platform.ts roof()): painted shaft, alloy plinth and foot, ivory panel (COLUMN_IVORY, the
 * rally's 0xe8e9dc re-toned for this kit's light), line band.
 */
function column(k: Kit, x: number, z: number, top: number) {
  k.box(x, top / 2, z, 0.24, top, 0.24, 0x337570);
  k.box(x, 0.27, z, 0.42, 0.54, 0.48, 0x3c494e, "alloy");
  k.box(x, 0.04, z, COLUMN_FOOT.x, 0.078, COLUMN_FOOT.z, 0x384048);
  k.box(x, 1.515, z, 0.344, 1.632, 0.38, COLUMN_IVORY);
  k.box(x, 2.276, z, 0.354, 0.14, 0.397, 0x007d69);
  k.box(x, top - 0.12, z, 0.36, 0.1, 0.36, 0xc2d4c2, "alloy");
}

/** The rally canopy (platform.ts roof(), day palette) on the builder's slab: fascia, battens and cased lights. */
function canopy(k: Kit, x: number, z: number, w: number, d: number, y: number, top: number) {
  const bottom = y - (top - y);
  k.box(x, y, z, w, top - bottom, d, 0xa4998d);
  for (const s of [-1, 1]) {
    k.box(x + s * (w / 2 + 0.04), y - 0.1, z, 0.087, 0.391, d, 0x337570, "alloy");
    k.box(x + s * (w / 2 - 0.3), bottom - 0.12, z, 0.16, 0.24, d, 0x337570, "alloy");
    k.box(x + s * (w / 2 - 0.3), bottom - 0.25, z, 0.33, 0.049, d, 0xc2d4c2, "alloy");
  }
  for (let bx = x - w / 2 + 0.6; bx < x + w / 2 - 0.5; bx += 0.333) k.box(bx, bottom - 0.04, z, 0.047, 0.08, d, 0xaba08a, "alloy");
  // Two rows of cased fluorescent lights, 1.12 m in from each platform edge like the rally's, every 3 m.
  const span = w + 1.3;
  for (const s of [-1, 1]) {
    const lx = x + s * (span / 2 - 1.12);
    for (let lz = z - d / 2 + 1.5; lz < z + d / 2 - 1; lz += 3) {
      k.box(lx, bottom - 0.14, lz, 0.35, 0.122, 2.91, 0x505662, "alloy");
      k.box(lx, bottom - 0.216, lz, 0.307, 0.039, 2.85, 0xf9f1da, "lit");
    }
  }
}

/** The merged MeshStandard parts for halls and stairs; the global skin turns them into the rally finish. */
const HALL = {
  floor: { color: 0xaaa597, name: "rally paid hall floor stone" },
  tread: { color: 0xa9a89f, name: "rally stair tread stone" },
  nosing: { color: 0x202c33, name: "rally stair nosing" },
  escalator: { color: 0x6a7276, name: "rally escalator step alloy", metalness: 0.6 },
  steel: { color: 0x8e9aa0, name: "rally handrail steel", metalness: 0.6 },
  shell: { color: 0xd9d4c6, name: "rally paid hall ivory wall" },
} as const;
type HallPart = keyof typeof HALL;

function hallPart(b: FlatBox): HallPart {
  switch (b.source) {
    case "deck": return "floor";
    case "steps": return "tread";
    case "escalator": return "escalator";
    case "canopy": return "shell";
    default: return "steel";
  }
}

/** Ink nosings on each stair tread, on the edge facing the tread below (concourse stairs, rally-dress rallyStair()). */
function nosings(treads: FlatBox[]): T.Matrix4[] {
  const flights = new Map<string, FlatBox[]>();
  for (const t of treads) {
    const key = `${(t.center.x - t.size.x / 2).toFixed(1)},${(t.center.x + t.size.x / 2).toFixed(1)}`;
    flights.set(key, [...(flights.get(key) ?? []), t]);
  }
  const out: T.Matrix4[] = [];
  for (const flight of flights.values()) {
    for (const t of flight) {
      // The nearest tread along the same flight tells which way it climbs (flights may share an x span).
      let next: FlatBox | null = null;
      for (const n of flight) {
        if (n === t || Math.abs(n.center.y - t.center.y) > 0.4) continue;
        if (!next || Math.abs(n.center.z - t.center.z) < Math.abs(next.center.z - t.center.z)) next = n;
      }
      if (!next) continue;
      const up = Math.sign((next.center.z - t.center.z) * (next.center.y - t.center.y)) || 1;
      const top = t.center.y + t.size.y / 2, front = t.center.z - up * (t.size.z / 2 - 0.03);
      out.push(new T.Matrix4().compose(new T.Vector3(t.center.x, top + 0.004, front), quat.identity(), new T.Vector3(t.size.x - 0.07, 0.011, 0.048)));
    }
  }
  return out;
}

/** The rally passage dado, gold line, accent band and luminaire rows inside the paid-hall shells (rallyPassage()). */
function passage(shell: FlatBox[]): Kit | null {
  const roofs = shell.filter((b) => b.size.y < 0.2);
  const roof = roofs[0];
  if (!roof) return null;
  const walls = shell.filter((b) => b.size.y > 1);
  if (!walls.length) return null;
  const floorY = Math.min(...walls.map((w) => w.center.y - w.size.y / 2));
  const o = new T.Vector3(roof.center.x, floorY, roof.center.z);
  const k = new Kit({ station: "ikebukuro", width: roof.size.x, length: roof.size.z, number: 0 }, true);
  for (const w of walls) {
    const ceiling = roofs.reduce((best, b) => b.center.distanceToSquared(w.center) < best.center.distanceToSquared(w.center) ? b : best);
    const base = w.center.y - w.size.y / 2 - floorY;
    const alongZ = w.size.z > w.size.x;
    const len = alongZ ? w.size.z : w.size.x;
    // Inner face: the wall side facing the hall centre.
    const toward = alongZ ? Math.sign(ceiling.center.x - w.center.x) : Math.sign(ceiling.center.z - w.center.z);
    const face = (alongZ ? w.center.x + toward * w.size.x / 2 : w.center.z + toward * w.size.z / 2) + toward * 0.016;
    const at = (y: number, h: number, color: number, finish: Finish = "paint") => alongZ
      ? k.box(face - o.x, y + base, w.center.z - o.z, 0.03, h, len, color, finish)
      : k.box(w.center.x - o.x, y + base, face - o.z, len, h, 0.03, color, finish);
    at(0.205, 0.41, 0x425159, "alloy");
    at(0.42, 0.02, 0xc0c8c8, "alloy");
    at(2.034, 0.045, 0xe3ad49);
    at(2.259, 0.344, 0x3b6794);
  }
  for (const panel of roofs) {
    const height = panel.center.y - panel.size.y / 2 - floorY;
    const along = panel.size.z > panel.size.x;
    const len = along ? panel.size.z : panel.size.x;
    for (let s = -len / 2 + 2; s + 1.9 <= len / 2 + 0.01; s += 4) {
      const x = panel.center.x - o.x + (along ? 0 : s), z = panel.center.z - o.z + (along ? s : 0);
      const [w, d] = along ? [0.294, 3.796] : [3.796, 0.294];
      k.box(x, height - 0.06, z, w, 0.113, d, 0x3a4248, "alloy");
      k.box(x, height - 0.13, z, w * 0.77, 0.03, d * 0.977, 0xe3f5ff, "lit");
    }
  }
  k.root.position.copy(o);
  return k;
}

// ---------------------------------------------------------------------------------------------------------
// The builder's vertex-coloured dress, lit.

/**
 * The lane builder's vertex-coloured batches (unlit MeshBasic, white base): jr.ts island dress, metropolitan-deck.ts
 * guard shell and lining. The value says whether its lamp faces may leave it; the guard is one of the lane's
 * colliders, so its index and draw range stay as built (it carries no lamp colour).
 */
export const VERTEX_DRESS: Readonly<Record<string, boolean | undefined>> = {
  "jr-island-dress": true, "jr-metropolitan-deck-guard": false, "jr-metropolitan-deck-finish": true,
};
/** Their one lamp colour (jr.ts INK.diffuser, metropolitan-deck.ts strip). */
export const DRESS_LAMP = 0xfffbf1;
/**
 * The overhead light both builders bake into each box face (their FACES table), by the face's renderer normal: top,
 * soffit, the two faces across x, the two along the track.
 */
export const bakedShade = (n: T.Vector3) => n.y > 0.5 ? 1.06 : n.y < -0.5 ? 0.74 : Math.abs(n.x) > 0.5 ? 0.95 : 1;

/**
 * Light the builder's vertex-coloured dress as the hall parts are lit: flat normals, the baked face shade divided back
 * out of the colours (the skin's light does that work now; per-part colours and painted gradients stay), and one
 * MeshStandard paint the global skin converts. Lamp faces (DRESS_LAMP as built, with or without the face bake) leave
 * their batch, which is reordered so they come last and drawn up to them, and go into one emissive MeshStandard
 * ("jr-dress-lamps", added to `added`) that the skin lights as lamps. Returns the count lit and a restore that puts
 * colours, index, draw range and materials back and drops the normals it added.
 */
function lightVertexDress(lane: T.Object3D, added: T.Object3D[]): { lit: number; restore: () => void } {
  const paint = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.72, metalness: 0, name: "jr dress vertex paint" });
  const lamp = new T.Color(DRESS_LAMP), n = new T.Vector3(), p = new T.Vector3();
  const lamps: number[] = [], undo: Array<() => void> = [];
  for (const mesh of lane.children) {
    const movesLamps = VERTEX_DRESS[mesh.name];
    if (movesLamps === undefined || !(mesh instanceof T.Mesh) || mesh instanceof T.InstancedMesh) continue;
    const original = mesh.material;
    if (!(original instanceof T.MeshBasicMaterial) || !original.vertexColors || original.map) continue;
    const g = mesh.geometry as T.BufferGeometry, pos = g.getAttribute("position"), color = g.getAttribute("color"), index = g.index;
    // Both builders write each box face as its own 4-vertex quad (two triangles), and draw the whole batch.
    if (!pos || !(color instanceof T.BufferAttribute) || color.itemSize !== 3 || !index || pos.count % 4) continue;
    if (g.drawRange.start !== 0 || g.drawRange.count !== Infinity) continue;
    const hadNormal = g.getAttribute("normal") !== undefined;
    if (!hadNormal) g.computeVertexNormals();
    const normal = g.getAttribute("normal");
    const baked = Float32Array.from(color.array);
    mesh.updateMatrix();
    const isLamp = new Uint8Array(pos.count / 4);
    const near = (v: number, s: number) => Math.abs(color.getX(v) - Math.min(1, lamp.r * s)) < 1e-5
      && Math.abs(color.getY(v) - Math.min(1, lamp.g * s)) < 1e-5 && Math.abs(color.getZ(v) - Math.min(1, lamp.b * s)) < 1e-5;
    for (let q = 0; q < isLamp.length; q++) {
      const v = 4 * q, shade = bakedShade(n.fromBufferAttribute(normal, v));
      isLamp[q] = movesLamps && [1, shade].some((s) => near(v, s) && near(v + 1, s) && near(v + 2, s) && near(v + 3, s)) ? 1 : 0;
      for (let c = v; c < v + 4; c++) {
        if (isLamp[q]) lamps.push(...p.fromBufferAttribute(pos, c).applyMatrix4(mesh.matrix).toArray());
        else color.setXYZ(c, color.getX(c) / shade, color.getY(c) / shade, color.getZ(c) / shade);
      }
    }
    color.needsUpdate = true;
    // Lamp triangles to the back of the index, out of the draw range.
    const order = Array.from(index.array);
    let kept = index.count;
    if (isLamp.includes(1)) {
      const front: number[] = [], back: number[] = [];
      for (let t = 0; t < index.count; t += 3) (isLamp[Math.floor(order[t]! / 4)] ? back : front).push(order[t]!, order[t + 1]!, order[t + 2]!);
      index.array.set(front);
      index.array.set(back, front.length);
      index.needsUpdate = true;
      kept = front.length;
      g.setDrawRange(0, kept);
    }
    mesh.material = paint;
    undo.push(() => {
      mesh.material = original;
      color.array.set(baked);
      color.needsUpdate = true;
      if (kept !== index.count) {
        index.array.set(order);
        index.needsUpdate = true;
        g.setDrawRange(0, Infinity);
      }
      if (!hadNormal) g.deleteAttribute("normal");
    });
  }
  if (lamps.length) {
    const geometry = new T.BufferGeometry(), quads: number[] = [];
    for (let v = 0; v < lamps.length / 3; v += 4) quads.push(v, v + 1, v + 2, v, v + 2, v + 3);
    geometry.setAttribute("position", new T.Float32BufferAttribute(lamps, 3));
    geometry.setIndex(quads);
    geometry.computeVertexNormals();
    geometry.computeBoundingSphere();
    const mesh = new T.Mesh(geometry, new T.MeshStandardMaterial({ color: DRESS_LAMP, emissive: DRESS_LAMP, name: "jr dress lamp diffuser" }));
    mesh.name = "jr-dress-lamps";
    lane.add(mesh);
    added.push(mesh);
  }
  return { lit: undo.length, restore: () => { for (const u of undo) u(); paint.dispose(); } };
}

/**
 * Move a built Kit's instanced meshes straight under the lane (its disposer walks direct mesh children only). With
 * `tops`, the island's paving quads join them as one more instanced mesh sharing the kit's paint material.
 */
function mount(lane: T.Object3D, k: Kit, origin: T.Vector3, added: T.Object3D[], tops?: Tops) {
  const built = [...k.build().children];
  const paint = built.find((m): m is T.InstancedMesh => m instanceof T.InstancedMesh && m.name === "JR · paint");
  const faces = tops && paint ? topFaces(paint.material as T.Material, tops) : null;
  if (faces) built.push(faces);
  for (const mesh of built) {
    mesh.position.add(origin);
    mesh.updateMatrix();
    (mesh as T.InstancedMesh).computeBoundingSphere?.();
    lane.add(keep(mesh));
    added.push(mesh);
  }
}

/** Dress the JR lane once it has joined the station root; null when it is absent or already dressed. */
export function dressIkebukuroRail(root: T.Object3D): (() => void) | null {
  const lane = root.children.find((o) => o.name === JR_LANE);
  if (!lane || lane.userData.astraIkebukuroRail) return null;
  const flat: T.Mesh[] = [], boxes: FlatBox[] = [];
  const cars: T.Mesh[] = [];
  for (const o of lane.children) {
    if (!(o instanceof T.Mesh) || o instanceof T.InstancedMesh || !(o.material instanceof T.MeshBasicMaterial) || o.material.map) continue;
    const source = SOURCE.get(o.material.color.getHex());
    if (!source) continue;
    // A lift car is its own mesh (it moves); the batches are merged and sit at the lane origin.
    if (o.geometry.type === "BoxGeometry") { cars.push(o); continue; }
    const read = readBoxes(o.geometry, source);
    if (!read) continue;
    flat.push(o);
    boxes.push(...read);
  }
  if (!flat.length) return null;
  lane.userData.astraIkebukuroRail = true;

  const islands = findIslands(boxes);
  // The rally's own platform (islands 5/6 under `?next=1`) brings its edges and columns.
  for (const rally of lane.children.filter((o) => o.name.startsWith("Yamanote"))) {
    const at = rally.position;
    const hit = islands.find((i) => at.x > i.x0 && at.x < i.x1 && at.z > i.z0 && at.z < i.z1);
    if (hit) hit.rally = true;
  }
  const byIsland = new Map<Island, FlatBox[]>(islands.map((i) => [i, []]));
  const hall = new Map<HallPart, T.Matrix4[]>();
  const treads: FlatBox[] = [], shell: FlatBox[] = [];
  for (const b of boxes) {
    const island = islandOf(b, islands);
    if (island) { byIsland.get(island)!.push(b); continue; }
    const part = hallPart(b);
    hall.set(part, [...(hall.get(part) ?? []), b.matrix]);
    if (part === "tread") treads.push(b);
    if (part === "shell") shell.push(b);
  }
  hall.set("nosing", nosings(treads));

  const added: T.Object3D[] = [];
  const faces: Array<GuideFace & { origin: T.Vector3 }> = [];
  const stats = { trusses: 0, trussParts: 0, guides: 0, rallyBoards: 0, paved: 0, panels: 0, aprons: 0, litDress: 0 };
  for (const [island, own] of byIsland) {
    const { kit, faces: boards, truss, paving, tops } = dressIsland(island, own);
    const origin = new T.Vector3((island.x0 + island.x1) / 2, island.top, (island.z0 + island.z1) / 2);
    mount(lane, kit, origin, added, paving.panels ? tops : undefined);
    faces.push(...boards.map((f) => ({ ...f, origin })));
    if (truss) { stats.trusses++; stats.trussParts += truss; }
    if (paving.panels) { stats.paved++; stats.panels += paving.panels; stats.aprons += paving.aprons; }
  }

  // The rally platform's own departures boards (islands 5/6), redrawn from the same data: one material per side.
  const rallyFaces: T.Mesh[] = [];
  const rallyIsland = islands.find((i) => i.rally);
  for (const rally of rallyIsland ? lane.children.filter((o) => o.name.startsWith("Yamanote")) : []) {
    rally.traverse((o) => { if (o instanceof T.Mesh && typeof o.userData.lineGuide === "number") rallyFaces.push(o); });
  }
  const rallyRows = rallyIsland ? islandRows(rallyIsland) : [];
  const rallySides = rallyFaces.length && rallyRows.length ? [1, -1].map((s) => ({
    width: 2.68, height: 0.758, guide: { station: STATION, rows: s > 0 ? rallyRows : [...rallyRows].reverse() },
  })) : [];

  const sideMaterials: T.MeshBasicMaterial[] = [], swapped: Array<[T.Mesh, T.Material | T.Material[]]> = [];
  if (faces.length || rallySides.length) {
    const { map, ranges } = guideAtlas([...faces, ...rallySides]);
    if (faces.length) {
      const quads = faces.map((f, i) => {
        const q = new T.PlaneGeometry(f.width, f.height), uv = q.attributes.uv as T.BufferAttribute, [v0, v1] = ranges[i]!;
        for (let j = 0; j < uv.count; j++) uv.setY(j, v0 + uv.getY(j) * (v1 - v0));
        return q.applyMatrix4(f.matrix.clone().premultiply(new T.Matrix4().makeTranslation(f.origin)));
      });
      const mesh = new T.Mesh(mergeGeometries(quads)!, new T.MeshBasicMaterial({ map, toneMapped: false }));
      quads.forEach((q) => q.dispose());
      mesh.name = "jr-line-guide";
      mesh.geometry.computeBoundingSphere();
      lane.add(keep(mesh));
      added.push(mesh);
      stats.guides = faces.length / 2;
    }
    rallySides.forEach((_, i) => {
      const [v0, v1] = ranges[faces.length + i]!;
      const side = map.clone();
      side.offset.set(0, v0);
      side.repeat.set(1, v1 - v0);
      sideMaterials.push(new T.MeshBasicMaterial({ map: side, toneMapped: false }));
    });
    for (const m of rallyFaces) {
      if (!sideMaterials.length) break;
      swapped.push([m, m.material]);
      m.material = sideMaterials[m.userData.lineGuide > 0 ? 0 : 1]!;
    }
    stats.rallyBoards = swapped.length;
  }
  const hallKit = passage(shell);
  if (hallKit) mount(lane, hallKit, hallKit.root.position.clone(), added);

  const unit = new T.BoxGeometry();
  for (const [part, matrices] of hall) {
    if (!matrices.length) continue;
    const spec = HALL[part];
    const geometry = mergeGeometries(matrices.map((m) => unit.clone().applyMatrix4(m)))!;
    const mesh = new T.Mesh(geometry, new T.MeshStandardMaterial({ color: spec.color, name: spec.name, roughness: 0.72, metalness: "metalness" in spec ? spec.metalness : 0 }));
    mesh.name = `astra-jr-${part}`;
    lane.add(mesh);
    added.push(mesh);
  }
  unit.dispose();
  // The builder's vertex-coloured dress stays where it is (none of it is a flat batch above), lit like the halls.
  const dress = lightVertexDress(lane, added);
  stats.litDress = dress.lit;

  // The cars use RGBA per face, including the glass. Keep their index order
  // and window opacity while the rally lights shade the brushed bodywork.
  let cleanTrain: (() => void) | undefined;
  const train = lane.getObjectByName("jr-trains");
  if (train instanceof T.Mesh && train.material instanceof T.MeshBasicMaterial) {
    const original = train.material;
    const paint = new T.MeshStandardMaterial({
      name: "JR train alloy", vertexColors: true, transparent: true, roughness: 0.52, metalness: 0.16,
    });
    const normals = train.geometry.hasAttribute("normal");
    if (!normals) train.geometry.computeVertexNormals();
    train.material = paint;
    cleanTrain = () => {
      train.material = original;
      if (!normals) train.geometry.deleteAttribute("normal");
      paint.dispose();
    };
  }

  const was = flat.map((m) => m.visible);
  for (const m of flat) m.visible = false;
  const carMaterial = cars.length ? new T.MeshStandardMaterial({ color: 0xa9b2bc, name: "rally lift car floor alloy", roughness: 0.5, metalness: 0.6 }) : null;
  const carWas = cars.map((c) => c.material);
  for (const c of cars) c.material = carMaterial!;

  lane.userData.astraIkebukuroRail = stats;

  return () => {
    for (const [m, was] of swapped) m.material = was;
    for (const m of sideMaterials) { m.map?.dispose(); m.dispose(); }
    cars.forEach((c, i) => { c.material = carWas[i]!; });
    carMaterial?.dispose();
    flat.forEach((m, i) => { m.visible = was[i]!; });
    cleanTrain?.();
    dress.restore();
    for (const o of added) release(o);
    delete lane.userData.astraIkebukuroRail;
  };
}
