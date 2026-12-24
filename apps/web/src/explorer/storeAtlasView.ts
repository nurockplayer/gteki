import * as THREE from "three";
import type { AtlasFloor, AtlasStore } from "./storeAtlas.ts";

/**
 * Store atlas overlay for the Explorer overview: an architectural cutaway of the department stores around
 * the station, drawn in world space straight from the authored floor plates (footprint x,z in metres,
 * renderer y = the floor's elevation). Nothing here is invented: every loop, slab and tick sits on a real
 * plate at its exact authored height; the only made-up dimension is the visual thickness of the selected
 * glass slab, which hangs below the authored floor surface.
 *
 * Six merged draws at most, all transparent with depthTest off so they read through the station shell
 * without masking it:
 *   context  every store, every floor: muted ice-slate silhouette wires (built once)
 *   lower    the selected store's floors below the chosen one: brighter ice-teal loops, storey posts, faint slabs
 *   slab     the chosen floor: luminous lime/mint glass plate
 *   edges    the chosen floor: crisp glass edges
 *   spine    height gauge through the chosen plate: a vertical scale with one short tick per real level
 *   badge    the chosen level's code (e.g. "15F"): a camera-facing lime pin of fixed on-screen size whose dot
 *            sits on the chosen plate, at an interior point of that floor's own footprint; when a label handed to
 *            `avoid` (the mapped exit's) would cover the pill, the pill moves below or to one side on a leader
 *            while the dot stays on its anchor
 * Spine and badge share that interior point, so on a stepped building (a tower over a wide podium) they stand
 * on the chosen tower floor, not at the centre of the whole building's bounding box.
 * Floors above the chosen one keep only their faint context wires, so the chosen plate stays visible.
 *
 * Nothing is pickable, nothing animates (geometry changes only on select), and no light, graph or scene
 * visibility is touched. Override-material passes (GTAO normals, ID masks) skip the overlay, so it never
 * shows up as solid geometry in ambient occlusion.
 */

export type StoreAtlasView = {
  /** Highlight `level` of `storeId`; returns the world box framing that store's full height (same for every level). */
  select(storeId: string, level: string): THREE.Box3;
  /**
   * The chosen floor's own plate as a world box (its footprint, from the slab's visual underside up to the authored
   * floor surface): what the directory's close-up frames. Pure: nothing drawn changes, and `select` keeps the whole store.
   */
  floorBox(storeId: string, level: string): THREE.Box3;
  /**
   * A screen label the badge's pill must stay clear of: its world anchor (where it is centred on screen) and its
   * box in CSS pixels. The pin keeps its exact anchor on the plate; only the pill moves (below, or to one side on
   * a short leader). Null clears it. Positions are compared per draw from matrices alone, never read from the DOM.
   */
  avoid(label: { at: THREE.Vector3; w: number; h: number } | null): void;
  dispose(): void;
};

/** Draw order: after the station's transparent shell (0) and the route overlays (5, 20, 21). */
export const STORE_ATLAS_RENDER_ORDER = 30;

const COLOR = {
  context: 0x7d9fb0, // ice slate
  lower: 0x9fd6e0, // ice teal
  slab: 0xc6f58a, // lime mint
  edge: 0xeaffd2, // glass rim
  spineLit: 0xffb661, // warm amber, up to the chosen level
  spineDim: 0x56707e, // slate, above it
  tick: 0xcfe6ee,
  tickSelected: 0xd9ff7a,
} as const;

/** Visual slab depth below the authored floor surface, before scaling to the store's size. */
const SLAB_DEPTH_M = 0.35;
/** Head room above the top floor in the returned frame when a store has a single level. */
const SINGLE_STOREY_M = 4;
/** A footprint vertex gets a storey post when its outline turns by more than this. */
const CORNER_TURN_RAD = (30 * Math.PI) / 180;

/**
 * Selected-level badge, in CSS pixels on screen: a lime pill with the level code in bold ink, a short ink
 * stem and a dot whose centre is the anchor on the plate. Drawn into a canvas at BADGE_RES× for crisp text.
 */
const BADGE = { pillH: 26, padX: 9, font: 16, stem: 18, dot: 4.5, line: 1.5, ink: "#10181a", lime: "#d9ff7a" } as const;
const BADGE_RES = 3;
const BADGE_FONT = `800 ${BADGE.font * BADGE_RES}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;
/** Pill placements around the pin, in preference order: above (default), below, right, left. */
const BADGE_PLACES = 4;
/** Vertices per placement: stem, dot and pill quads. */
const BADGE_VERTS = 18;
/** Clear space kept between the pill and the label it avoids, in CSS pixels. */
const BADGE_CLEAR = 3;
/** Grid samples per side when searching a footprint for its most interior point. */
const INTERIOR_GRID = 14;

type Pt = readonly [number, number];

const noRaycast = (): void => {};

/** Drop a repeated closing vertex; footprints may or may not close themselves. */
function ring(footprint: readonly Pt[]): Pt[] {
  const pts = footprint.slice();
  if (pts.length > 1) {
    const a = pts[0]!;
    const b = pts[pts.length - 1]!;
    if (a[0] === b[0] && a[1] === b[1]) pts.pop();
  }
  return pts;
}

/** Vertices where the outline really turns (so a curved façade does not grow a picket fence of posts). */
function corners(pts: readonly Pt[]): Pt[] {
  if (pts.length <= 8) return pts.slice();
  const out: Pt[] = [];
  for (let i = 0; i < pts.length; i++) {
    const p = pts[(i + pts.length - 1) % pts.length]!;
    const c = pts[i]!;
    const n = pts[(i + 1) % pts.length]!;
    const a1 = Math.atan2(c[1] - p[1], c[0] - p[0]);
    const a2 = Math.atan2(n[1] - c[1], n[0] - c[0]);
    let turn = Math.abs(a2 - a1);
    if (turn > Math.PI) turn = 2 * Math.PI - turn;
    if (turn > CORNER_TURN_RAD) out.push(c);
  }
  return out;
}

function pushLoop(out: number[], pts: readonly Pt[], y: number): void {
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i]!;
    const b = pts[(i + 1) % pts.length]!;
    out.push(a[0], y, a[1], b[0], y, b[1]);
  }
}

function pushPosts(out: number[], pts: readonly Pt[], y0: number, y1: number): void {
  for (const p of corners(pts)) out.push(p[0], y0, p[1], p[0], y1, p[1]);
}

/** Loops for every floor plus storey posts from each floor's corners up to the next authored elevation. */
function pushSilhouette(out: number[], floors: readonly AtlasFloor[]): void {
  floors.forEach((floor, i) => {
    const pts = ring(floor.footprint);
    pushLoop(out, pts, floor.elevation);
    const next = floors[i + 1];
    if (next) pushPosts(out, pts, floor.elevation, next.elevation);
  });
}

function lineGeometry(positions: readonly number[]): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  return g;
}

/** Triangulated footprint at height y, with an RGBA colour per vertex. */
function pushPlate(pos: number[], col: number[], pts: readonly Pt[], y: number, rgba: readonly number[]): void {
  const contour = pts.map((p) => new THREE.Vector2(p[0], p[1]));
  for (const tri of THREE.ShapeUtils.triangulateShape(contour, [])) {
    for (const i of tri) {
      const p = pts[i]!;
      pos.push(p[0], y, p[1]);
      col.push(...rgba);
    }
  }
}

/** Vertical band around the footprint from y0 to y1 (the glass slab edge). */
function pushBand(pos: number[], col: number[], pts: readonly Pt[], y0: number, y1: number, rgba: readonly number[]): void {
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i]!;
    const b = pts[(i + 1) % pts.length]!;
    pos.push(a[0], y0, a[1], b[0], y0, b[1], b[0], y1, b[1], a[0], y0, a[1], b[0], y1, b[1], a[0], y1, a[1]);
    for (let k = 0; k < 6; k++) col.push(...rgba);
  }
}

/** Axis-aligned box as 12 non-indexed triangles. */
function pushBox(pos: number[], col: number[], c: THREE.Vector3, s: THREE.Vector3, rgba: readonly number[]): void {
  const x0 = c.x - s.x / 2, x1 = c.x + s.x / 2;
  const y0 = c.y - s.y / 2, y1 = c.y + s.y / 2;
  const z0 = c.z - s.z / 2, z1 = c.z + s.z / 2;
  const v = [
    [x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0],
    [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1],
  ] as const;
  const faces = [[0, 1, 2, 3], [5, 4, 7, 6], [4, 0, 3, 7], [1, 5, 6, 2], [3, 2, 6, 7], [4, 5, 1, 0]] as const;
  for (const [a, b, d, e] of faces) {
    for (const i of [a, b, d, a, d, e]) {
      pos.push(...v[i]!);
      col.push(...rgba);
    }
  }
}

function colorGeometry(pos: readonly number[], col: readonly number[]): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 4));
  return g;
}

const rgba = (hex: number, a: number): number[] => {
  // Vertex colours are linear; the hex values are sRGB like every other overlay colour here.
  const c = new THREE.Color(hex);
  return [c.r, c.g, c.b, a];
};

function overlayLineMaterial(color: number, opacity: number): THREE.LineBasicMaterial {
  return new THREE.LineBasicMaterial({ color, transparent: true, opacity, depthTest: false, depthWrite: false, fog: false, toneMapped: false });
}

function overlayMeshMaterial(): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide, fog: false, toneMapped: false });
}

/**
 * Override-material passes (GTAO's normal/depth render, ID masks) would draw these as solid surfaces;
 * a zero draw count during such a pass skips them without touching visibility.
 */
function skipOverridePasses(object: THREE.Object3D): void {
  object.onBeforeRender = (_renderer, scene, _camera, geometry) => {
    if (scene.overrideMaterial) geometry.drawRange.count = 0;
  };
  object.onAfterRender = (_renderer, _scene, _camera, geometry) => {
    geometry.drawRange.count = Infinity;
  };
}

function overlay<T extends THREE.Object3D>(object: T, name: string, order: number): T {
  object.name = name;
  object.renderOrder = STORE_ATLAS_RENDER_ORDER + order;
  object.raycast = noRaycast;
  object.matrixAutoUpdate = false;
  skipOverridePasses(object);
  return object;
}

/** Even-odd point-in-polygon test on the x,z footprint. */
function inside(pts: readonly Pt[], x: number, z: number): boolean {
  let hit = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, zi] = pts[i]!;
    const [xj, zj] = pts[j]!;
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) hit = !hit;
  }
  return hit;
}

/** Distance from (x, z) to the nearest footprint edge. */
function edgeDistance(pts: readonly Pt[], x: number, z: number): number {
  let best = Infinity;
  for (let i = 0; i < pts.length; i++) {
    const [ax, az] = pts[i]!;
    const [bx, bz] = pts[(i + 1) % pts.length]!;
    const dx = bx - ax, dz = bz - az;
    const len2 = dx * dx + dz * dz;
    const t = len2 > 0 ? THREE.MathUtils.clamp(((x - ax) * dx + (z - az) * dz) / len2, 0, 1) : 0;
    best = Math.min(best, Math.hypot(x - (ax + t * dx), z - (az + t * dz)));
  }
  return best;
}

/**
 * A point well inside the footprint (an approximate pole of inaccessibility): of the area centroid, every
 * triangle centroid and a coarse grid, the inside candidate farthest from any edge. A concave or L-shaped
 * floor whose centroid falls outside it still gets a point on its own plate.
 */
function interiorPoint(pts: readonly Pt[]): Pt {
  const candidates: Pt[] = [];
  let area = 0, cx = 0, cz = 0;
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (let i = 0; i < pts.length; i++) {
    const [ax, az] = pts[i]!;
    const [bx, bz] = pts[(i + 1) % pts.length]!;
    const cross = ax * bz - bx * az;
    area += cross;
    cx += (ax + bx) * cross;
    cz += (az + bz) * cross;
    x0 = Math.min(x0, ax); x1 = Math.max(x1, ax); z0 = Math.min(z0, az); z1 = Math.max(z1, az);
  }
  if (Math.abs(area) > 1e-9) candidates.push([cx / (3 * area), cz / (3 * area)]);
  const contour = pts.map((p) => new THREE.Vector2(p[0], p[1]));
  for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(contour, [])) {
    const pa = pts[a!]!, pb = pts[b!]!, pc = pts[c!]!;
    candidates.push([(pa[0] + pb[0] + pc[0]) / 3, (pa[1] + pb[1] + pc[1]) / 3]);
  }
  for (let i = 0; i < INTERIOR_GRID; i++) {
    for (let j = 0; j < INTERIOR_GRID; j++) {
      candidates.push([x0 + ((i + 0.5) / INTERIOR_GRID) * (x1 - x0), z0 + ((j + 0.5) / INTERIOR_GRID) * (z1 - z0)]);
    }
  }
  let best: Pt | null = null;
  let bestD = -1;
  for (const p of candidates) {
    if (!inside(pts, p[0], p[1])) continue;
    const d = edgeDistance(pts, p[0], p[1]);
    if (d > bestD) { best = p; bestD = d; }
  }
  return best ?? candidates[0] ?? [(x0 + x1) / 2, (z0 + z1) / 2];
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** Pill box [x0, y0, x1, y1] around the pin, in CSS pixels with y up, for each of the BADGE_PLACES placements. */
type PillBoxes = readonly (readonly [number, number, number, number])[];

/**
 * The badge image and its quads, sized in CSS pixels with the dot's centre at the origin. One texture holds the
 * pill (level code, upright), the dot and an ink swatch for the stem; the geometry holds every placement of the
 * pill around the pin back to back (BADGE_VERTS each), so a draw picks one by its draw range. Null where there is
 * no 2D canvas (headless tests, a context the browser refused): the badge then stays hidden.
 */
function badgeArt(level: string): { texture: THREE.CanvasTexture; geometry: THREE.BufferGeometry; pills: PillBoxes } | null {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  const R = BADGE_RES;
  ctx.font = BADGE_FONT;
  const textW = ctx.measureText(level).width / R;
  const pillW = Math.max(BADGE.pillH, Math.ceil(textW + 2 * BADGE.padX));
  const pad = BADGE.line;
  // Canvas rows: the pill with its rim, then the dot cell and a solid ink swatch beside it.
  const pw = pillW + 2 * pad, ph = BADGE.pillH + 2 * pad;
  const cell = 2 * (BADGE.dot + pad);
  const swatch = 4;
  const w = Math.max(pw, cell + 2 + swatch);
  const h = ph + cell;
  canvas.width = Math.ceil(w * R);
  canvas.height = Math.ceil(h * R);
  ctx.scale(R, R);
  ctx.strokeStyle = BADGE.ink;
  ctx.fillStyle = BADGE.ink;
  ctx.fillRect(cell + 2, ph + (cell - swatch) / 2, swatch, swatch);
  // Dot on the plate: lime with an ink ring.
  ctx.beginPath();
  ctx.arc(cell / 2, ph + cell / 2, BADGE.dot, 0, Math.PI * 2);
  ctx.fillStyle = BADGE.lime;
  ctx.fill();
  ctx.lineWidth = BADGE.line;
  ctx.stroke();
  // Pill: lime, thin ink rim, the level code in bold ink.
  roundRect(ctx, pad, pad, pillW, BADGE.pillH, BADGE.pillH / 2);
  ctx.fill();
  ctx.stroke();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.font = BADGE_FONT;
  ctx.fillStyle = BADGE.ink;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(level, (pw / 2) * R, (pad + BADGE.pillH / 2 + 0.5) * R);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.generateMipmaps = false;
  texture.minFilter = THREE.LinearFilter;

  // Quads in CSS pixels (y up) mapped to canvas pixel rects (y down; the texture is flipped on upload).
  const pos: number[] = [];
  const uv: number[] = [];
  const quad = (x0: number, y0: number, x1: number, y1: number, cx0: number, cy0: number, cx1: number, cy1: number): void => {
    const u0 = cx0 / w, u1 = cx1 / w, vTop = 1 - cy0 / h, vBottom = 1 - cy1 / h;
    pos.push(x0, y0, 0, x1, y0, 0, x1, y1, 0, x0, y0, 0, x1, y1, 0, x0, y1, 0);
    uv.push(u0, vBottom, u1, vBottom, u1, vTop, u0, vBottom, u1, vTop, u0, vTop);
  };
  const reach = BADGE.dot + BADGE.stem; // pin centre to the pill's near side
  const half = 1.25; // half the stem's width
  const sw = cell + 2 + swatch / 2;
  const sy = ph + cell / 2;
  const pills: [number, number, number, number][] = [
    [-pw / 2, reach - pad, pw / 2, reach - pad + ph], // above
    [-pw / 2, -reach + pad - ph, pw / 2, -reach + pad], // below
    [reach - pad, -ph / 2, reach - pad + pw, ph / 2], // right
    [-reach + pad - pw, -ph / 2, -reach + pad, ph / 2], // left
  ];
  const stems: [number, number, number, number][] = [
    [-half, 0, half, reach], [-half, -reach, half, 0], [0, -half, reach, half], [-reach, -half, 0, half],
  ];
  pills.forEach(([x0, y0, x1, y1], i) => {
    const [a, b, c, d] = stems[i]!;
    quad(a, b, c, d, sw - 0.5, sy - 0.5, sw + 0.5, sy + 0.5); // stem, from the ink swatch
    quad(-cell / 2, -cell / 2, cell / 2, cell / 2, 0, ph, cell, ph + cell); // dot, centred on the anchor
    quad(x0, y0, x1, y1, 0, 0, pw, ph); // pill, text always upright
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  return { texture, geometry, pills };
}

/** Overlap area (px²) of a pill box placed at a screen point (y down) with a screen rect. */
function pillOverlap(b: readonly [number, number, number, number], px: number, py: number, r: readonly [number, number, number, number]): number {
  const w = Math.min(px + b[2], r[2]) - Math.max(px + b[0], r[0]);
  const h = Math.min(py - b[1], r[3]) - Math.max(py - b[3], r[1]);
  return w > 0 && h > 0 ? w * h : 0;
}

/** World box of every floor of `store`, with head room above the top floor (one storey). */
function storeBox(store: AtlasStore): THREE.Box3 {
  const box = new THREE.Box3();
  const p = new THREE.Vector3();
  for (const floor of store.floors) for (const [x, z] of floor.footprint) box.expandByPoint(p.set(x, floor.elevation, z));
  const n = store.floors.length;
  const top = n > 1 ? store.floors[n - 1]!.elevation - store.floors[n - 2]!.elevation : SINGLE_STOREY_M;
  box.max.y += Math.max(top, 0);
  return box;
}

/** Slab and gauge scale of a store: they stay a few pixels wide at the whole-store framing. */
function slabScale(box: THREE.Box3): number {
  const size = box.getSize(new THREE.Vector3());
  return THREE.MathUtils.clamp(Math.max(size.x, size.z) / 60, 0.6, 2.5);
}

export function mountStoreAtlas(scene: THREE.Scene, stores: readonly AtlasStore[]): StoreAtlasView {
  const root = new THREE.Group();
  root.name = "store-atlas";
  root.matrixAutoUpdate = false;
  root.raycast = noRaycast;

  const context: number[] = [];
  for (const store of stores) pushSilhouette(context, store.floors);
  const contextLines = overlay(new THREE.LineSegments(lineGeometry(context), overlayLineMaterial(COLOR.context, 0.32)), "store-atlas-context", 0);
  root.add(contextLines);

  const lowerMat = overlayLineMaterial(COLOR.lower, 0.72);
  const edgeMat = overlayLineMaterial(COLOR.edge, 1);
  const slabMat = overlayMeshMaterial();
  const spineMat = overlayMeshMaterial();
  const lower = overlay(new THREE.LineSegments(new THREE.BufferGeometry(), lowerMat), "store-atlas-lower", 1);
  const slab = overlay(new THREE.Mesh(new THREE.BufferGeometry(), slabMat), "store-atlas-slab", 2);
  const edges = overlay(new THREE.LineSegments(new THREE.BufferGeometry(), edgeMat), "store-atlas-edges", 3);
  const spine = overlay(new THREE.Mesh(new THREE.BufferGeometry(), spineMat), "store-atlas-spine", 4);
  const badgeMat = new THREE.MeshBasicMaterial({ transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide, fog: false, toneMapped: false });
  const badge = overlay(new THREE.Mesh(new THREE.BufferGeometry(), badgeMat), "store-atlas-badge", 5);
  // The quad is placed per draw (it faces the camera), so its stored bounds would be stale for culling.
  badge.frustumCulled = false;
  const selected = [lower, slab, edges, spine, badge];
  for (const o of selected) o.visible = false;
  root.add(...selected);
  scene.add(root);
  root.updateMatrixWorld(true);

  // Billboard at a fixed on-screen size: each draw turns the quad to the camera and scales one geometry unit
  // to one CSS pixel at the anchor's depth. Only the badge's own matrices change; nothing else is touched.
  const anchor = new THREE.Vector3();
  const tmpV = new THREE.Vector3();
  const tmpQ = new THREE.Quaternion();
  const tmpS = new THREE.Vector3();
  const tmpSize = new THREE.Vector2();
  const skipOverride = badge.onBeforeRender;
  badge.onBeforeRender = (renderer, scn, camera, geometry, material, group) => {
    skipOverride.call(badge, renderer, scn, camera, geometry, material, group);
    if (scn.overrideMaterial) return;
    const p = camera.projectionMatrix.elements;
    const perspective = p[11] === -1;
    const depth = perspective ? Math.max(-tmpV.copy(anchor).applyMatrix4(camera.matrixWorldInverse).z, camera instanceof THREE.PerspectiveCamera ? camera.near : 1e-3) : 1;
    const cssH = Math.max(renderer.getSize(tmpSize).y, 1);
    const perPx = (2 * depth) / (p[5]! * cssH);
    camera.matrixWorld.decompose(tmpV, tmpQ, tmpS);
    badge.matrix.compose(anchor, tmpQ, tmpS.setScalar(perPx));
    badge.matrixWorld.multiplyMatrices(root.matrixWorld, badge.matrix);
    if (pills) {
      place = clearPlace(pills, camera, tmpSize);
      geometry.drawRange.start = place * BADGE_VERTS;
      geometry.drawRange.count = BADGE_VERTS;
    }
  };

  // The pill's placement: the first one in preference order that is clear of the avoided label, else the one
  // overlapping it least. Matrices only; the label's box was handed in, never read from the page.
  let pills: PillBoxes | null = null;
  let place = 0;
  let avoided: { at: THREE.Vector3; w: number; h: number } | null = null;
  const labelRect: [number, number, number, number] = [0, 0, 0, 0];
  const clearPlace = (boxes: PillBoxes, camera: THREE.Camera, css: THREE.Vector2): number => {
    if (!avoided) return 0;
    const l = tmpV.copy(avoided.at).project(camera);
    if (l.z < -1 || l.z > 1) return place;
    const lx = (l.x * 0.5 + 0.5) * css.x, ly = (-l.y * 0.5 + 0.5) * css.y;
    const m = BADGE_CLEAR;
    labelRect[0] = lx - avoided.w / 2 - m; labelRect[1] = ly - avoided.h / 2 - m;
    labelRect[2] = lx + avoided.w / 2 + m; labelRect[3] = ly + avoided.h / 2 + m;
    const a = tmpV.copy(anchor).project(camera);
    if (a.z < -1 || a.z > 1) return place;
    const ax = (a.x * 0.5 + 0.5) * css.x, ay = (-a.y * 0.5 + 0.5) * css.y;
    let best = 0, least = Infinity;
    for (let i = 0; i < BADGE_PLACES && least > 0; i++) {
      const o = pillOverlap(boxes[i]!, ax, ay, labelRect);
      if (o < least) { best = i; least = o; }
    }
    return best;
  };

  const byId = new Map(stores.map((s) => [s.id, s]));
  const find = (storeId: string, level: string): { store: AtlasStore; at: number } => {
    const store = byId.get(storeId);
    if (!store) throw new Error(`store atlas: unknown store ${storeId}`);
    const at = store.floors.findIndex((f) => f.level === level);
    if (at < 0) throw new Error(`store atlas: ${storeId} has no level ${level}`);
    return { store, at };
  };
  const replace = (o: THREE.Mesh | THREE.LineSegments, g: THREE.BufferGeometry): void => {
    o.geometry.dispose();
    o.geometry = g;
    o.visible = true;
  };
  const setBadge = (level: string, at: THREE.Vector3): void => {
    anchor.copy(at);
    badge.matrix.makeTranslation(anchor);
    badge.matrixWorld.multiplyMatrices(root.matrixWorld, badge.matrix);
    const art = badgeArt(level);
    const hadMap = badgeMat.map !== null;
    badgeMat.map?.dispose();
    badgeMat.map = art?.texture ?? null;
    if (hadMap !== (badgeMat.map !== null)) badgeMat.needsUpdate = true;
    replace(badge, art?.geometry ?? new THREE.BufferGeometry());
    badge.geometry.setDrawRange(0, BADGE_VERTS);
    badge.visible = art !== null;
    pills = art?.pills ?? null;
    place = 0;
  };

  return {
    select(storeId, level) {
      const { store, at } = find(storeId, level);
      const floor = store.floors[at]!;
      const box = storeBox(store);
      // Gauge and slab scale with the building so they stay a few pixels wide at the framed distance.
      const k = slabScale(box);

      // Lower floors: loops, storey posts up to the chosen plate, and faint slabs.
      const lowerPos: number[] = [];
      pushSilhouette(lowerPos, store.floors.slice(0, at + 1));
      replace(lower, lineGeometry(lowerPos));

      // Chosen plate: glass slab whose top is the authored floor surface.
      const pts = ring(floor.footprint);
      const depth = SLAB_DEPTH_M * k;
      const slabPos: number[] = [];
      const slabCol: number[] = [];
      for (const f of store.floors.slice(0, at)) pushPlate(slabPos, slabCol, ring(f.footprint), f.elevation, rgba(COLOR.lower, 0.07));
      pushPlate(slabPos, slabCol, pts, floor.elevation, rgba(COLOR.slab, 0.4));
      pushBand(slabPos, slabCol, pts, floor.elevation - depth, floor.elevation, rgba(COLOR.slab, 0.55));
      replace(slab, colorGeometry(slabPos, slabCol));

      const edgePos: number[] = [];
      pushLoop(edgePos, pts, floor.elevation);
      pushLoop(edgePos, pts, floor.elevation - depth);
      pushPosts(edgePos, pts, floor.elevation - depth, floor.elevation);
      replace(edges, lineGeometry(edgePos));

      // Height gauge: a scale from the lowest to the highest authored level standing on an interior point
      // of the chosen plate (where the badge pins it), lit up to the chosen level, with a short cross tick
      // at every real level (the chosen one longer and lime).
      const [cx, cz] = interiorPoint(pts);
      const bottom = store.floors[0]!.elevation;
      const topY = store.floors[store.floors.length - 1]!.elevation;
      const w = 0.3 * k;
      const spinePos: number[] = [];
      const spineCol: number[] = [];
      const c = new THREE.Vector3();
      const s = new THREE.Vector3();
      if (floor.elevation > bottom) pushBox(spinePos, spineCol, c.set(cx, (bottom + floor.elevation) / 2, cz), s.set(w, floor.elevation - bottom, w), rgba(COLOR.spineLit, 0.95));
      if (topY > floor.elevation) pushBox(spinePos, spineCol, c.set(cx, (floor.elevation + topY) / 2, cz), s.set(w * 0.6, topY - floor.elevation, w * 0.6), rgba(COLOR.spineDim, 0.7));
      for (const f of store.floors) {
        const chosen = f === floor;
        const len = (chosen ? 4.2 : 2.2) * k;
        const t = (chosen ? 0.36 : 0.2) * k;
        const col = rgba(chosen ? COLOR.tickSelected : COLOR.tick, chosen ? 1 : 0.85);
        pushBox(spinePos, spineCol, c.set(cx, f.elevation, cz), s.set(len, t, t), col);
        pushBox(spinePos, spineCol, c.set(cx, f.elevation, cz), s.set(t, t, len), col);
      }
      replace(spine, colorGeometry(spinePos, spineCol));
      setBadge(floor.level, c.set(cx, floor.elevation, cz));

      return box;
    },
    floorBox(storeId, level) {
      const { store, at } = find(storeId, level);
      const floor = store.floors[at]!;
      const box = new THREE.Box3();
      const p = new THREE.Vector3();
      for (const [x, z] of floor.footprint) box.expandByPoint(p.set(x, floor.elevation, z));
      box.min.y -= SLAB_DEPTH_M * slabScale(storeBox(store));
      return box;
    },
    avoid(label) {
      avoided = label && { at: label.at.clone(), w: label.w, h: label.h };
    },
    dispose() {
      root.removeFromParent();
      badgeMat.map?.dispose();
      for (const o of [contextLines, ...selected]) {
        o.geometry.dispose();
        (o.material as THREE.Material).dispose();
      }
    },
  };
}
