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

/** Group the 0.28 m deck slabs into islands: slabs whose footprints touch belong to the same deck. */
export function findIslands(boxes: FlatBox[]): Island[] {
  const slabs = boxes.filter((b) => b.source === "deck" && !b.tilted && Math.abs(b.size.y - 0.28) < 0.01);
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

/** Put one read-back box into a Kit, at the same place (kit origin at `o`), with a rally colour and finish. */
function kitBox(k: Kit, o: T.Vector3, b: FlatBox, color: number, finish: Finish = "paint", grow = new T.Vector3()) {
  b.matrix.decompose(vPos, quat, vScale);
  euler.setFromQuaternion(quat, "YXZ");
  k.box(vPos.x - o.x, vPos.y - o.y, vPos.z - o.z, vScale.x + grow.x, vScale.y + grow.y, vScale.z + grow.z, color, finish, euler.z, euler.y, false, euler.x);
}

/** One guide face to draw into the lane's atlas: where it hangs (island kit space) and what it shows. */
interface GuideFace { matrix: T.Matrix4; width: number; height: number; guide: LineGuide }

/** Dress one island pair; the kit's origin is the deck centre so the rally light field (bays, edge glow) lines up. */
function dressIsland(island: Island, boxes: FlatBox[]): { kit: Kit; faces: GuideFace[]; truss: number } {
  const width = island.x1 - island.x0, length = island.z1 - island.z0;
  const o = new T.Vector3((island.x0 + island.x1) / 2, island.top, (island.z0 + island.z1) / 2);
  const k = new Kit({ station: "ikebukuro", width, length, number: 0 });
  const half = width / 2;
  let slab: Slab | null = null;
  const columns: Array<{ x: number; z: number }> = [], hangers: number[] = [];
  for (const b of boxes) {
    const x = b.center.x - o.x, y = b.center.y - o.y, z = b.center.z - o.z;
    const top = y + b.size.y / 2;
    switch (b.source) {
      case "deck":
        kitBox(k, o, b, 0xb3ad9f);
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
  return { kit: k, faces, truss };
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

/** A rally platform column (platform.ts roof()): painted shaft, alloy plinth and foot, ivory panel, line band. */
function column(k: Kit, x: number, z: number, top: number) {
  k.box(x, top / 2, z, 0.24, top, 0.24, 0x337570);
  k.box(x, 0.27, z, 0.42, 0.54, 0.48, 0x3c494e, "alloy");
  k.box(x, 0.04, z, 0.595, 0.078, 0.649, 0x384048);
  k.box(x, 1.515, z, 0.344, 1.632, 0.38, 0xe8e9dc);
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

/** The rally passage dado, gold line, accent band and a luminaire row inside the South paid-hall shell (rallyPassage()). */
function passage(shell: FlatBox[]): Kit | null {
  const roof = shell.find((b) => b.size.y < 0.2);
  if (!roof) return null;
  const walls = shell.filter((b) => b.size.y > 1);
  if (!walls.length) return null;
  const floorY = Math.min(...walls.map((w) => w.center.y - w.size.y / 2));
  const o = new T.Vector3(roof.center.x, floorY, roof.center.z);
  const k = new Kit({ station: "ikebukuro", width: roof.size.x, length: roof.size.z, number: 0 }, true);
  const height = roof.center.y - roof.size.y / 2 - floorY;
  for (const w of walls) {
    const alongZ = w.size.z > w.size.x;
    const len = alongZ ? w.size.z : w.size.x;
    // Inner face: the wall side facing the hall centre.
    const toward = alongZ ? Math.sign(o.x - w.center.x) : Math.sign(o.z - w.center.z);
    const face = (alongZ ? w.center.x + toward * w.size.x / 2 : w.center.z + toward * w.size.z / 2) + toward * 0.016;
    const at = (y: number, h: number, color: number, finish: Finish = "paint") => alongZ
      ? k.box(face - o.x, y, w.center.z - o.z, 0.03, h, len, color, finish)
      : k.box(w.center.x - o.x, y, face - o.z, len, h, 0.03, color, finish);
    at(0.205, 0.41, 0x425159, "alloy");
    at(0.42, 0.02, 0xc0c8c8, "alloy");
    at(2.034, 0.045, 0xe3ad49);
    at(2.259, 0.344, 0x3b6794);
  }
  const along = roof.size.z > roof.size.x;
  const len = along ? roof.size.z : roof.size.x;
  for (let s = -len / 2 + 2; s + 1.9 <= len / 2 + 0.01; s += 4) {
    const [x, z] = along ? [0, s] : [s, 0], [w, d] = along ? [0.294, 3.796] : [3.796, 0.294];
    k.box(x, height - 0.06, z, w, 0.113, d, 0x3a4248, "alloy");
    k.box(x, height - 0.13, z, w * 0.77, 0.03, d * 0.977, 0xe3f5ff, "lit");
  }
  k.root.position.copy(o);
  return k;
}

/** Move a built Kit's instanced meshes straight under the lane (its disposer walks direct mesh children only). */
function mount(lane: T.Object3D, k: Kit, origin: T.Vector3, added: T.Object3D[]) {
  for (const mesh of [...k.build().children]) {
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
  const stats = { trusses: 0, trussParts: 0, guides: 0, rallyBoards: 0 };
  for (const [island, own] of byIsland) {
    const { kit, faces: boards, truss } = dressIsland(island, own);
    const origin = new T.Vector3((island.x0 + island.x1) / 2, island.top, (island.z0 + island.z1) / 2);
    mount(lane, kit, origin, added);
    faces.push(...boards.map((f) => ({ ...f, origin })));
    if (truss) { stats.trusses++; stats.trussParts += truss; }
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
    for (const o of added) release(o);
    delete lane.userData.astraIkebukuroRail;
  };
}
