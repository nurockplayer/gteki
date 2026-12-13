// Shopfront kit, batch 4 (#209): the Lane E shopfront GLBs placed in the surveyed PLATEAU door and window panels of
// scene/shop_openings.json, under the curated shops of scene/shop_placements.json. Presentation only, same rules as
// kit.ts: a shopfront never enters `walkable`, `colliders` or the walk graph, and the PLATEAU panel stays as it is.
// kind=placeholder shops are 示意店面 (illustrative, generic category text in our own words); kind=real shops carry a
// printed tie but are still visual only: no connector, node, coordinate or distance on the facade.
//
// Scaling. A row gets `n = max(1, round(width / bay_m))` bays side by side, each the piece scaled by `sx` along its
// front; the piece's glass top lands on the row's measured height (`sy = clamp(height / glass_top_m, 0.9, 1.15)`), so
// the fascia sits on the wall above the opening. A row lower than 1.8 m keeps its PLATEAU texture. The piece's local
// +X runs along the row's wall and its +Z (the depth 0..0.14, front face) along the wall normal, with the back plane
// 0.01 m in front of the opening plane.
//
// The directory board prints facts-only text from the shop directory, with no map, arrows or positions.
// Signs are plain text in the GTEki sign font, one quad per shop on the widest placed row's fascia: no logo, image or
// brand artwork. All quads share one canvas atlas and one unlit material (lit from within): one draw call.
import type * as THREE_NS from "three";
import type { GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import { markPostFxEmitter, type SceneContext, type StationScene } from "@gteki/scene-api";
import { KIT_ENV_INTENSITY, type KitManifest, mergeByMaterial, pieceUri, visibleParts } from "./kit.ts";
import { paintOpeningDressing } from "./opening-shops.ts";
import { FONT } from "./signs.ts";
import type { ShopkeeperPlacement } from "./crowd.ts";
type ThreeNS = typeof THREE_NS;

export type Front = "glazing" | "door_glazing" | "open" | "shutter_half";

/** One entry of scene/shop_openings.json `openings[]`. */
export interface Opening {
  type: "Door" | "Window";
  opening_id: string;
  polygon_ids: string[];
  base_z: number;
  height: number;
  width: number;
  centre: [number, number, number];
  /** Counter-clockwise from +X seen from above (ENU), of the wall normal pointing toward the walk. */
  normal_deg: number;
  nearest_edge: string | null;
  edge_distance_m: number;
}

/** One entry of scene/shop_placements.json `shops[]`. A real shop carries its POI and sources; a placeholder does not. */
export interface Shop {
  id: string;
  kind: "real" | "placeholder";
  poiId?: string;
  openings: string[];
  front: Front;
  sign: { ja: string; en: string };
  accent: string;
  accentFascia?: boolean;
  openingWindow?: boolean;
  /** A-board offset along its row from the row centre (m); default 0.3 × row width. */
  aBoardAlongM?: number;
  display: string;
  openingStall?: number;
  position_basis?: string;
  sourceIds?: string[];
  field_check?: string;
  ruling?: string;
  directory?: { title: { ja: string; en: string }; note: { ja: string; en: string }; sourceIds: string[]; checkedDate: string; shops: string[] };
}

/** The kit's shopfront uses: one piece id per role the shop fronts ask for. */
export const SHOP_USE = {
  glazing: "shopfront_glazing",
  door: "shopfront_door",
  shutterHalf: "shopfront_shutter_half",
} as const;

/** A row lower than this keeps its PLATEAU texture (no room for the fascia above the opening). */
export const MIN_SHOP_ROW_M = 1.8;
/** The piece's back plane stands this far in front of the opening plane (m). */
export const SHOP_BACK_OFFSET_M = 0.01;
/** The sign quad stands this far in front of the opening plane (m; the fascia face is at 0.128). */
export const SIGN_OFFSET_M = 0.148;
export const SIGN_HEIGHT_M = 0.5;
export const SIGN_MAX_WIDTH_M = 4.8;
/** Height of the fascia band above the glass top (m), in the piece's own frame. */
export const FASCIA_BAND_M = 0.6;

export interface ShopPieceSpec {
  /** The kit use this piece answers (SHOP_USE values). */
  use: string;
  /** Nominal bay width along the front (m): kit.json `bay_m`. */
  bay_m: number;
  height_m: number;
  glass_top_m: number;
}

export interface ShopPlacement {
  shop: string;
  /** `Opening.opening_id` the bay dresses. */
  row: string;
  /** First polygon id uniquely identifies the surveyed row. */
  polygon: string;
  piece: string;
  /** Bay centre on the floor, ENU metres. */
  x: number;
  y: number;
  z: number;
  /** Rotation of the piece's +X about up, degrees counter-clockwise seen from above (same angle in ENU and renderer). */
  yawDeg: number;
  sx: number;
  sy: number;
  sz: number;
}

export interface ShopSign {
  shop: string;
  ja: string;
  en: string;
  accent: string;
  /** Quad centre, ENU metres. */
  x: number;
  y: number;
  z: number;
  yawDeg: number;
  width: number;
  height: number;
}

// Desktop GLB reveal bounds, shared by both tiers when low merges the backing into its palette.
const INTERIOR_RECTS: Readonly<Record<string, readonly [number, number, number, number]>> = {
  [SHOP_USE.glazing]: [-1.17, 1.17, 0.33, 2.13],
  [SHOP_USE.door]: [-0.93, 0.93, 0.01, 2.1],
  [SHOP_USE.shutterHalf]: [-1.11, 1.11, 0, 1.95],
};

const DEG = Math.PI / 180;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** The shopfront uses a kit manifest names, by id, with the bay width and height their placements scale from. */
export function shopPieces(kit: Pick<KitManifest, "pieces">): Record<string, ShopPieceSpec> {
  const out: Record<string, ShopPieceSpec> = {};
  for (const [id, p] of Object.entries(kit.pieces)) {
    const q = p as { use?: string; bay_m?: number; height_m?: number; glass_top_m?: number };
    if (!q.use?.startsWith("shopfront_") || typeof q.bay_m !== "number" || typeof q.height_m !== "number" || typeof q.glass_top_m !== "number") continue;
    out[id] = { use: q.use, bay_m: q.bay_m, height_m: q.height_m, glass_top_m: q.glass_top_m };
  }
  return out;
}

/** The piece role a shop front asks for on a Door or Window row. */
export function shopFrontUse(front: Front, type: Opening["type"]): string {
  switch (front) {
    case "glazing": return SHOP_USE.glazing;
    case "door_glazing": return type === "Door" ? SHOP_USE.door : SHOP_USE.glazing;
    case "open": return SHOP_USE.door;
    case "shutter_half": return SHOP_USE.shutterHalf;
  }
}

/** The piece id and spec that answer a use, lowest id first when a use is listed twice. */
function pieceFor(use: string, pieces: Readonly<Record<string, ShopPieceSpec>>): [string, ShopPieceSpec] | null {
  for (const id of Object.keys(pieces).sort()) if (pieces[id]!.use === use) return [id, pieces[id]!];
  return null;
}

/** The opening row a shop lists by its first polygon id (the extractor welds every panel of an opening). */
const rowOf = (openings: readonly Opening[], polygon: string) => openings.find((o) => o.polygon_ids[0] === polygon);

/**
 * Pure: the shopfront bays per opening row a shop lists, in shop then row then bay order. A row missing from
 * `openings`, below MIN_SHOP_ROW_M, or whose piece is not in `pieces` gets nothing (it keeps its PLATEAU texture).
 */
export function shopPlacements(
  shops: readonly Shop[],
  openings: readonly Opening[],
  pieces: Readonly<Record<string, ShopPieceSpec>>,
): ShopPlacement[] {
  const out: ShopPlacement[] = [];
  for (const shop of shops) {
    for (const polygon of shop.openings) {
      const row = rowOf(openings, polygon);
      if (!row || row.height < MIN_SHOP_ROW_M) continue;
      const found = pieceFor(shopFrontUse(shop.front, row.type), pieces);
      if (!found) continue;
      const [piece, spec] = found;
      const n = Math.max(1, Math.round(row.width / spec.bay_m));
      const sx = row.width / (n * spec.bay_m);
      const sy = clamp(row.height / spec.glass_top_m, 0.9, 1.15);
      // Local +X along the wall, local +Z along the wall normal.
      const yawDeg = (row.normal_deg + 90) % 360;
      const ux = Math.cos(yawDeg * DEG), uy = Math.sin(yawDeg * DEG);
      const nx = Math.cos(row.normal_deg * DEG), ny = Math.sin(row.normal_deg * DEG);
      const x = row.centre[0] + nx * SHOP_BACK_OFFSET_M, y = row.centre[1] + ny * SHOP_BACK_OFFSET_M;
      for (let k = 0; k < n; k++) {
        const t = (k - (n - 1) / 2) * spec.bay_m * sx;
        out.push({ shop: shop.id, row: row.opening_id, polygon, piece, x: x + ux * t, y: y + uy * t, z: row.base_z, yawDeg, sx, sy, sz: 1 });
      }
    }
  }
  return out;
}

/**
 * Pure: one sign per shop with non-empty `sign.ja`, on the fascia of its widest placed row (max 4.8 m wide less 0.1 m, 0.5 × sy m
 * tall, centred in the 0.6 m band above the glass top), 0.148 m in front of the opening plane.
 */
export function shopSigns(
  shops: readonly Shop[],
  openings: readonly Opening[],
  pieces: Readonly<Record<string, ShopPieceSpec>>,
): ShopSign[] {
  const out: ShopSign[] = [];
  for (const shop of shops) {
    if (!shop.sign.ja) continue;
    let best: { row: Opening; spec: ShopPieceSpec } | null = null;
    for (const polygon of shop.openings) {
      const row = rowOf(openings, polygon);
      if (!row || row.height < MIN_SHOP_ROW_M) continue;
      const found = pieceFor(shopFrontUse(shop.front, row.type), pieces);
      if (!found) continue;
      if (!best || row.width > best.row.width) best = { row, spec: found[1] };
    }
    if (!best) continue;
    const { row, spec } = best;
    const sy = clamp(row.height / spec.glass_top_m, 0.9, 1.15);
    out.push({
      shop: shop.id,
      ja: shop.sign.ja,
      en: shop.sign.en,
      accent: shop.accent,
      x: row.centre[0] + Math.cos(row.normal_deg * DEG) * SIGN_OFFSET_M,
      y: row.centre[1] + Math.sin(row.normal_deg * DEG) * SIGN_OFFSET_M,
      z: row.base_z + (spec.glass_top_m + FASCIA_BAND_M / 2) * sy,
      yawDeg: (row.normal_deg + 90) % 360,
      width: Math.min(SIGN_MAX_WIDTH_M, row.width) - 0.1,
      height: SIGN_HEIGHT_M * sy,
    });
  }
  return out;
}

/** Blade and board placements follow the widest drawable row, as the fascia sign does. */
export function shopBladeSigns(shops: readonly Shop[], openings: readonly Opening[], pieces: Readonly<Record<string, ShopPieceSpec>>): ShopSign[] {
  return shopSigns(shops, openings, pieces).flatMap((sign) => {
    const shop = shops.find((s) => s.id === sign.shop)!;
    const rows = shop.openings.map((p) => rowOf(openings, p)).filter((r): r is Opening => !!r && r.height >= MIN_SHOP_ROW_M && !!pieceFor(shopFrontUse(shop.front, r.type), pieces));
    const row = rows.reduce((a, b) => b.width > a.width ? b : a);
    const spec = pieceFor(shopFrontUse(shop.front, row.type), pieces)![1];
    const bottom = row.base_z + spec.glass_top_m * clamp(row.height / spec.glass_top_m, 0.9, 1.15);
    if (bottom < row.base_z + 2.2) return [];
    const yaw = (row.normal_deg + 90) * DEG, normal = row.normal_deg * DEG;
    return [{ ...sign, x: row.centre[0] + Math.cos(yaw) * row.width / 2 + Math.cos(normal) * 0.35,
      y: row.centre[1] + Math.sin(yaw) * row.width / 2 + Math.sin(normal) * 0.35,
      z: bottom + 0.45, yawDeg: sign.yawDeg + 90, width: 0.45, height: 0.9 }];
  });
}

export interface ShopBoard { shop: string; display: string; x: number; y: number; z: number; yawDeg: number }
export function shopABoards(shops: readonly Shop[], openings: readonly Opening[], pieces: Readonly<Record<string, ShopPieceSpec>>): ShopBoard[] {
  const out: ShopBoard[] = [];
  for (const shop of shops) {
    if (!["cafe", "bakery", "deli", "sweets"].includes(shop.display)) continue;
    const rows = shop.openings.map((p) => rowOf(openings, p)).filter((r): r is Opening => !!r && r.height >= MIN_SHOP_ROW_M && !!pieceFor(shopFrontUse(shop.front, r.type), pieces));
    if (!rows.length) continue;
    const row = rows.reduce((a, b) => b.width > a.width ? b : a);
    if (!shop.openingWindow && row.edge_distance_m < 2) continue;
    const yaw = (row.normal_deg + 90) * DEG, normal = row.normal_deg * DEG, along = shop.aBoardAlongM ?? row.width * 0.3;
    out.push({ shop: shop.id, display: shop.display, x: row.centre[0] + Math.cos(yaw) * along + Math.cos(normal) * 0.6,
      y: row.centre[1] + Math.sin(yaw) * along + Math.sin(normal) * 0.6, z: row.base_z, yawDeg: (row.normal_deg + 90) % 360 });
  }
  return out;
}

/** A facts-only directory on the widest drawable row, opposite its blade sign. */
export function shopDirectoryBoards(shops: readonly Shop[], openings: readonly Opening[], pieces: Readonly<Record<string, ShopPieceSpec>>): ShopSign[] {
  const out: ShopSign[] = [];
  for (const shop of shops) {
    if (!shop.directory) continue;
    const rows = shop.openings.map((p) => rowOf(openings, p)).filter((r): r is Opening => !!r && r.height >= MIN_SHOP_ROW_M && !!pieceFor(shopFrontUse(shop.front, r.type), pieces));
    if (!rows.length) continue;
    const row = rows.reduce((a, b) => b.width > a.width ? b : a);
    if (row.edge_distance_m < 2) continue;
    const yaw = (row.normal_deg + 90) * DEG, normal = row.normal_deg * DEG, along = -row.width / 2 + 0.6;
    out.push({ shop: shop.id, ja: shop.directory.title.ja, en: shop.directory.title.en, accent: shop.accent,
      x: row.centre[0] + Math.cos(yaw) * along + Math.cos(normal) * 0.5,
      y: row.centre[1] + Math.sin(yaw) * along + Math.sin(normal) * 0.5,
      z: row.base_z + 0.95, yawDeg: (row.normal_deg + 90) % 360, width: 0.9, height: 1.9 });
  }
  return out;
}

/** WCAG relative luminance of a #rrggbb accent (0..1). */
export function relativeLuminance(hex: string): number {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!m) return 0;
  const channel = (i: number) => {
    const c = parseInt(m[1]!.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(0) + 0.7152 * channel(2) + 0.0722 * channel(4);
}

/** Darken light accents for legible lettering on the pale sign face. */
export function signTextColour(accent: string): string {
  if (relativeLuminance(accent) <= 0.25) return accent;
  const rgb = [1, 3, 5].map((i) => parseInt(accent.slice(i, i + 2), 16));
  let scale = 1;
  let colour = accent;
  while (relativeLuminance(colour) > 0.25) {
    scale -= 0.01;
    colour = `#${rgb.map((c) => Math.round(c * scale).toString(16).padStart(2, "0")).join("")}`;
  }
  return colour;
}

export const SIGN_PX_PER_M = 320;
export const SIGN_GUTTER_PX = 8;

interface SignSlot {
  x: number;
  y: number;
  w: number;
  h: number;
}

function paintColouredFascia(g: CanvasRenderingContext2D, slot: SignSlot, sign: { ja: string; en: string; accent: string }, largerEnglish: boolean) {
  g.fillStyle = sign.accent;
  g.fillRect(slot.x, slot.y, slot.w, slot.h);
  g.fillStyle = "#fff8df";
  g.textAlign = "center";
  g.textBaseline = "middle";
  for (const [name, height, size] of [[sign.ja, largerEnglish ? 0.33 : 0.36, 0.53], [sign.en, 0.76, largerEnglish ? 0.38 : 0.25]] as const) {
    const px = slot.h * size;
    g.font = `700 ${px}px ${FONT}`;
    g.font = `700 ${px * Math.min(1, slot.w * 0.92 / g.measureText(name).width)}px ${FONT}`;
    g.fillText(name, slot.x + slot.w / 2, slot.y + slot.h * height);
  }
}

const STRIP_BACKDROPS = {
  bakery: ["#ae8963", "#ffdfa5"],
  takeaway: ["#a49a81", "#fff0c9"],
  sweets: ["#b6857d", "#ffdfbc"],
  coffee: ["#9c886c", "#ffebba"],
  cookies: ["#ab8a6e", "#ffe5bd"],
  repair: ["#8d9287", "#fff0ce"],
  shoeKeys: ["#8d9287", "#fff0ce"],
  keysSeals: ["#959281", "#ffe9bd"],
  idPhoto: ["#9d8795", "#fff0d7"],
  flowers: ["#8a9a76", "#fff0c7"],
  cosmetics: ["#b68b9d", "#fff0dc"],
  books: ["#a18c78", "#ffebc9"],
  lottery: ["#ab766d", "#ffe8c0"],
  homeware: ["#9b9376", "#fff0ce"],
  legwear: ["#978598", "#ffebd7"],
  hairwear: ["#a49080", "#fff0d7"],
  eyewear: ["#829494", "#fff0cf"],
  jewelry: ["#9f7e6c", "#ffebba"],
  tea: ["#858f68", "#fff0bd"],
  onigiri: ["#a88970", "#fff1ce"],
  phone: ["#7e8999", "#fff3d9"],
  drugstore: ["#899b8b", "#fff5d8"],
  souvenirs: ["#ae856f", "#ffebc5"],
  bags: ["#a18d7d", "#ffeac0"],
  steamedBuns: ["#b18766", "#fff0cc"],
  coldDrinks: ["#8b9d91", "#fff2d3"],
  sandwiches: ["#a7946e", "#fff1c1"],
  stationery: ["#968d9c", "#fff0d8"],
  convenience: ["#a7946e", "#fff1c1"],
  apparel: ["#a49080", "#fff0d7"],
  pets: ["#9b9376", "#fff0ce"],
} as const;

interface ShopStrip {
  /** ENU position of the first bay's left edge, at floor height. */
  start: readonly [number, number, number];
  /** Y rotation of the frontage in renderer space, where the shop faces local +Z. */
  yawDeg: number;
  fascia?: readonly [bottom: number, top: number];
  endMenu?: boolean;
  counters: readonly { width: number; ja: string; en: string; accent: string; display: keyof typeof STRIP_BACKDROPS; keeper?: 0 | 1 }[];
}

/** Two shallow display bays per counter, with one atlas and one frustum-culled batch per stretch. */
export function buildShopStrip(
  THREE: ThreeNS,
  strip: ShopStrip,
  toRenderer: (x: number, y: number, z: number) => THREE_NS.Vector3,
  low: boolean,
) {
  const cell = low ? 256 : 512;
  const canvas = document.createElement("canvas");
  canvas.width = cell * strip.counters.length;
  canvas.height = cell * (strip.endMenu ? 2 : 1.5);
  const g = canvas.getContext("2d")!;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const material = new THREE.MeshBasicMaterial({ map: texture, toneMapped: false, transparent: true });
  const parts: { geometry: THREE_NS.BufferGeometry; material: THREE_NS.Material; matrix: THREE_NS.Matrix4 }[] = [];
  const glassParts: typeof parts = [];
  const shopBays: NonNullable<StationScene["shopBays"]>[number][] = [];
  const keepers: ShopkeeperPlacement[] = [];
  const yaw = strip.yawDeg * DEG;
  const matrix = new THREE.Matrix4().makeRotationY(yaw).setPosition(toRenderer(...strip.start));
  const add = (geometry: THREE_NS.BufferGeometry, x: number, y: number, z: number, slot: SignSlot, batch = parts) => {
    geometry.translate(x, y, z);
    const uv = geometry.getAttribute("uv");
    for (let i = 0; i < uv.count; i++) {
      uv.setXY(i, (slot.x + uv.getX(i) * slot.w) / canvas.width,
        1 - (slot.y + (1 - uv.getY(i)) * slot.h) / canvas.height);
    }
    batch.push({ geometry, material, matrix });
  };
  const swatches = new Map<string, SignSlot>();
  const swatch = (colour: string) => {
    const existing = swatches.get(colour);
    if (existing) return existing;
    const x = swatches.size * 8, y = Math.round(cell * 1.4);
    g.fillStyle = colour;
    g.fillRect(x, y, 8, 8);
    const slot = { x: x + 4, y: y + 4, w: 0, h: 0 };
    swatches.set(colour, slot);
    return slot;
  };
  const box = (x: number, y: number, z: number, w: number, h: number, d: number, colour: string) =>
    add(new THREE.BoxGeometry(w, h, d), x, y, z, swatch(colour));
  const oval = (x: number, y: number, z: number, w: number, h: number, d: number, colour: string) =>
    add(new THREE.SphereGeometry(1, 12, 6).scale(w / 2, h / 2, d / 2), x, y, z, swatch(colour));
  // Sample translucent glass from the same atlas so the case and goods stay in the strip batch.
  const glass = swatch("rgba(203, 240, 242, 0.15)");
  const backZ = 0.182;
  const counterOffset = 0.49;
  const front = (z: number) => z + counterOffset;

  let left = 0;
  strip.counters.forEach((counter, i) => {
    const firstPart = parts.length, firstGlass = glassParts.length;
    const x = cell * i;
    const [shadow, light] = STRIP_BACKDROPS[counter.display];
    const backdrop = g.createRadialGradient(x + cell / 2, cell * 0.09, 0, x + cell / 2, cell * 0.09, cell * 0.67);
    backdrop.addColorStop(0, light);
    backdrop.addColorStop(0.55, light);
    backdrop.addColorStop(1, shadow);
    g.fillStyle = backdrop;
    g.fillRect(x, 0, cell, cell * 0.72);
    const fascia = { x, y: cell + 4, w: cell, h: cell * 0.25 - 8 };
    paintColouredFascia(g, fascia, counter, counter.display === "sweets");
    const display = { x: x + 2, y: 2, w: cell - 4, h: cell * 0.72 - 4 };
    const label = (text: string, variant: number, cx: number, y: number, z: number, width: number, height: number, menu = false) => {
      const slot = { x: x + variant * cell / 2 + 2, y: cell * (menu ? 1.265 : 0.75), w: cell / 2 - 4, h: cell * (menu ? 0.12 : 0.2) };
      g.fillStyle = menu ? "#665045" : "#fff2d6";
      g.fillRect(slot.x, slot.y, slot.w, slot.h);
      g.fillStyle = menu ? "#fff0d0" : "#483832";
      g.font = `700 ${cell * (menu ? 0.082 : 0.105)}px ${FONT}`;
      g.fillText(text, slot.x + slot.w / 2, slot.y + slot.h / 2, slot.w * 0.88);
      add(new THREE.PlaneGeometry(width, height), cx, y, z, slot);
    };
    const bay = counter.width / 2;
    for (const variant of [0, 1]) {
      const centre = left + bay * (variant + 0.5);
      const width = bay - 0.11;
      const staffed = counter.keeper === variant;
      const goods = counter.display === "convenience" ? (variant ? "coldDrinks" : "sandwiches") : counter.display;
      if (staffed) keepers.push({ position: new THREE.Vector3(centre, 0, 0.365).applyMatrix4(matrix), yaw, accent: counter.accent });
      box(centre, 1.1, 0.08, bay - 0.024, 2.2, 0.2, "#c9b8a3");
      add(new THREE.PlaneGeometry(bay - 0.095, 1.12), centre, 1.14, backZ, display);
      for (const side of [-1, 1]) {
        box(centre + side * (bay / 2 - 0.04), 1.14, backZ + 0.07, 0.028, 1.12, 0.14, shadow);
      }
      box(centre, 1.67, backZ + 0.064, width, 0.042, 0.13, shadow);
      box(centre, 1.642, backZ + 0.095, width - 0.08, 0.018, 0.065, "#fff0c8");

      // Leave standing room between the backdrop and the cabinet in staffed bays.
      const cabinet = (top: number, faceZ: number, colour: string) => {
        const kick = 0.085;
        const rear = staffed ? 0.61 : backZ;
        const depth = front(faceZ) - rear;
        box(centre, kick / 2, rear + (depth - 0.045) / 2, width - 0.034, kick, depth - 0.045, "#867060");
        box(centre, (top + kick) / 2, rear + depth / 2, width, top - kick, depth, colour);
      };

      if (counter.display === "bakery") {
        cabinet(0.92, 0.315, variant ? "#aa7242" : "#80563b");
        for (const height of variant === 0 ? [0.94, 1.33] : [0.94]) {
          const offsetZ = height > 1 ? 0 : counterOffset;
          box(centre, height, 0.28 + offsetZ, width, 0.05, 0.20, "#ba8351");
          for (const side of [-1, 1]) box(centre + side * (width / 2 - 0.018), height + 0.04, 0.28 + offsetZ, 0.036, 0.07, 0.20, "#a66d43");
          box(centre, height + 0.033, 0.377 + offsetZ, width, 0.032, 0.018, "#dfa46b");
          const rolls = height > 1 || variant === 1;
          for (const offset of rolls ? [-0.17, 0, 0.17] : [-0.14, 0.14]) {
            const breadX = centre + offset;
            oval(breadX, height + 0.112, 0.30 + offsetZ, rolls ? 0.135 : 0.245, 0.14, 0.145, rolls ? "#df9a42" : "#b96c2b");
            for (const score of rolls ? [0] : [-0.055, 0, 0.055]) {
              add(new THREE.SphereGeometry(1, 8, 4).scale(0.011, 0.034, 0.014).rotateZ(-0.5),
                breadX + score, height + 0.154, 0.356 + offsetZ, swatch("#ffe1a1"));
            }
          }
        }
        if (variant === 1) label("焼きたて", 1, centre, 1.43, backZ + 0.012, 0.42, 0.18, true);
      } else if (counter.display === "takeaway") {
        cabinet(0.835, 0.368, variant ? "#7a523d" : "#46636c");
        label(variant === 0 ? "日替わり弁当" : "焼き魚弁当", variant, centre, 1.46, backZ + 0.012, 0.47, 0.18, true);
        box(centre, 0.85, front(0.278), width, 0.035, 0.204, "#b2d7dc");
        for (const [stack, offset] of (variant === 0 ? [-0.19, 0, 0.19] : [-0.18, 0.04]).entries()) {
          for (let level = 0; level < 3 - stack % 2; level++) {
            const y = 0.897 + level * 0.060;
            box(centre + offset, y, front(0.283), 0.157, 0.049, 0.148, "#634238");
            box(centre + offset, y + 0.022, front(0.283), 0.167, 0.016, 0.153, "#e5c79a");
            box(centre + offset, y + 0.025, front(0.348), 0.065, 0.033, 0.028, variant ? "#a6c7a0" : "#edaa88");
          }
        }
        for (const side of [-1, 1]) box(centre + side * (width / 2 - 0.014), 1.003, front(0.278), 0.028, 0.30, 0.2, "#9dc6ca");
        add(new THREE.PlaneGeometry(width, 0.29), centre, 1.01, front(0.38), glass, glassParts);
        box(centre, 1.156, front(0.278), width, 0.025, 0.204, "#d7f5f4");
        label(variant === 0 ? "¥680" : "¥820", variant, centre + 0.13, 1.155, front(0.383), 0.18, 0.09);
      } else if (counter.display === "sweets") {
        cabinet(0.98, 0.371, variant ? "#99566d" : "#724b53");
        label(variant === 0 ? "苺のケーキ" : "季節のタルト", variant, centre, 1.48, backZ + 0.012, 0.45, 0.17, true);
        box(centre, 0.995, front(0.277), width + 0.018, 0.04, 0.20, "#efd5bb");
        if (variant === 1) {
          box(centre, 1.033, front(0.28), 0.45, 0.038, 0.18, "#ebcaa2");
          for (const [dx, colour] of [[-0.14, "#ce5277"], [0, "#e7a751"], [0.14, "#b95a5f"]] as const) {
            add(new THREE.CylinderGeometry(0.060, 0.047, 0.055, 12), centre + dx, 1.074, front(0.28), swatch("#ba8047"));
            oval(centre + dx, 1.11, front(0.28), 0.102, 0.037, 0.10, colour);
          }
          continue;
        }
        const radius = 0.237;
        const domeX = centre;
        oval(domeX, 1.032, front(0.286), radius * 2.08, 0.032, 0.22, "#c6e4df");
        const cake = (y: number, h: number, rx: number, colour: string) =>
          add(new THREE.CylinderGeometry(rx, rx, h, 12).scale(1, 1, 0.53), domeX, y, front(0.286), swatch(colour));
        cake(1.086, 0.075, radius * 0.69, "#a75e4a");
        cake(1.144, 0.066, radius * 0.69, "#ffe5cb");
        for (const dx of [-0.065, 0.024, 0.081]) {
          oval(domeX + dx, 1.202, front(0.32), 0.05, 0.062, 0.05, "#d35970");
        }
        const domeHeight = 0.35;
        const dome = new THREE.SphereGeometry(1, 16, 8, 0, 2 * Math.PI, 0, Math.PI / 2);
        add(dome.scale(radius, domeHeight, 0.115), domeX, 1.044, front(0.285), glass, glassParts);
        const rim = new THREE.TorusGeometry(1, 0.031, 4, 16).rotateX(-Math.PI / 2);
        add(rim.scale(radius, 0.28, 0.115), domeX, 1.047, front(0.285), swatch("#def5ef"));
        const arch = new THREE.TorusGeometry(1, 0.025, 4, 12, Math.PI);
        add(arch.scale(radius, domeHeight, 0.26), domeX, 1.044, front(0.285), swatch("#def5ef"));
        oval(domeX, 1.061 + domeHeight, front(0.285), 0.062, 0.047, 0.051, "#def5ef");
      } else if (counter.display === "coffee") {
        cabinet(0.92, 0.35, "#526247");
        label(variant === 0 ? "珈琲" : "カフェラテ", variant, centre, 1.46, backZ + 0.012, 0.43, 0.17, true);
        box(centre, 0.94, front(0.269), width, 0.04, 0.21, "#ad825a");
        if (variant === 0) {
          for (const dx of [-0.15, 0.05]) {
            add(new THREE.CylinderGeometry(0.052, 0.036, 0.13, 10), centre + dx, 1.025, front(0.293), swatch("#fff6dd"));
            add(new THREE.CylinderGeometry(0.055, 0.054, 0.024, 10), centre + dx, 1.093, front(0.293), swatch("#543a2c"));
          }
        } else {
          box(centre, 1.13, front(0.275), 0.44, 0.34, 0.19, "#416364");
          box(centre, 1.08, front(0.373), 0.31, 0.14, 0.012, "#2f3a39");
          box(centre, 1.21, front(0.375), 0.31, 0.047, 0.012, "#e1d0b2");
          add(new THREE.CylinderGeometry(0.047, 0.037, 0.081, 10), centre, 1.067, front(0.388), swatch("#fff6dd"));
        }
      } else if (counter.display === "cookies") {
        cabinet(0.91, 0.35, "#825c43");
        label(variant === 0 ? "焼きクッキー" : "詰め合わせ", variant, centre, 1.46, backZ + 0.012, 0.52, 0.18, true);
        box(centre, 0.93, front(0.269), width, 0.04, 0.21, "#e1bd88");
        for (const dx of (variant ? [-0.16, 0.16] : [-0.24, 0, 0.24])) {
          for (const y of (variant ? [1.012, 1.13] : [0.974, 1.027, 1.08])) {
            box(centre + dx, y, front(0.289), variant ? 0.28 : 0.18, variant ? 0.11 : 0.051, 0.15, variant === 0 ? "#daa759" : "#bd7355");
            box(centre + dx, y + 0.004, front(0.365), 0.038, 0.053, 0.006, "#fff1ca");
          }
        }
      } else if (counter.display === "flowers") {
        cabinet(0.59, 0.35, "#536758");
        box(centre, 0.61, front(0.275), width, 0.04, 0.20, "#94775b");
        if (variant === 0) box(centre, 0.88, backZ + 0.17, width, 0.05, 0.30, "#aa8e6e");
        const bouquets = variant === 0
          ? [[-0.17, 0.63, front(0.28), "#e78592"], [0.17, 0.905, backZ + 0.20, "#fff3cc"]] as const
          : [[0, 0.63, front(0.27), "#a875c8"]] as const;
        for (const [dx, y, z, colour] of bouquets) {
          const x = centre + dx;
          add(new THREE.CylinderGeometry(variant ? 0.23 : 0.135, 0.10, variant ? 0.34 : 0.22, 10),
            x, y + (variant ? 0.17 : 0.11), z, swatch(variant ? "#bc9767" : "#65827b"));
          const stems: readonly [number, number][] = variant
            ? [[-0.16, 0.51], [-0.08, 0.63], [0, 0.69], [0.09, 0.64], [0.16, 0.52]]
            : [[-0.078, 0.45], [0, 0.55], [0.080, 0.48]];
          for (const [stemX, height] of stems) {
            box(x + stemX, y + height / 2 + 0.06, z, 0.014, height - 0.12, 0.014, "#4c6c39");
            oval(x + stemX + 0.021, y + height - 0.12, z, 0.084, 0.076, 0.046, "#6e943f");
            for (let petal = 0; petal < 5; petal++) {
              const a = petal * 2 * Math.PI / 5;
              oval(x + stemX + Math.cos(a) * 0.035, y + height + Math.sin(a) * 0.035,
                z + 0.013, 0.055, 0.052, 0.055, colour);
            }
            oval(x + stemX, y + height, z + 0.041, 0.041, 0.039, 0.029, "#bc8042");
          }
        }
      } else if (counter.display === "cosmetics") {
        cabinet(0.79, 0.35, variant ? "#84617f" : "#b68e9c");
        box(centre, 0.811, front(0.264), width, 0.045, 0.234, "#f2dccf");
        box(centre, 1.006, backZ + 0.33, width - 0.09, 0.052, 0.22, "#ebc6bd");
        if (variant === 1) {
          box(centre, 1.31, backZ + 0.14, width - 0.12, 0.05, 0.22, "#e9c9b9");
          for (const [dx, height, colour] of [[-0.31, 0.18, "#d2849a"], [-0.11, 0.23, "#e4b77c"], [0.11, 0.15, "#90577c"], [0.31, 0.20, "#b9a0c2"]] as const) {
            for (const [y, z] of [[1.03, backZ + 0.33], [1.335, backZ + 0.14]] as const) {
              box(centre + dx, y + height / 2, z, 0.16, height, 0.11, colour);
              box(centre + dx, y + height * 0.6, z + 0.056, 0.11, 0.036, 0.002, "#fff2dd");
            }
          }
          continue;
        }
        add(new THREE.CircleGeometry(0.207, 24), centre, 1.418, backZ + 0.038, swatch("#a5866d"));
        add(new THREE.CircleGeometry(0.187, 24), centre, 1.418, backZ + 0.041, swatch("#ceecea"));
        add(new THREE.PlaneGeometry(0.026, 0.31).rotateZ(-0.38),
          centre + 0.013, 1.422, backZ + 0.043, swatch("#edf7ee"));
        for (const [dx, colour] of [[-0.23, "#ce838f"], [0, "#e1b062"], [0.23, "#9f83af"]] as const) {
          box(centre + dx, 1.113, backZ + 0.34, 0.105, 0.157, 0.085, colour);
          box(centre + dx, 1.124, backZ + 0.383, 0.063, 0.058, 0.006, "#fff2dd");
          box(centre + dx, 1.211, backZ + 0.34, 0.056, 0.043, 0.052, "#b29a76");
          add(new THREE.CylinderGeometry(0.032, 0.033, 0.09, 8),
            centre + dx, 0.879, front(0.293), swatch("#6b4053"));
          add(new THREE.CylinderGeometry(0.024, 0.025, 0.045, 8),
            centre + dx, 0.944, front(0.293), swatch(colour));
        }
      } else if (counter.display === "books") {
        cabinet(0.73, 0.35, "#6b635e");
        box(centre, 0.766, front(0.273), width, 0.073, 0.207, "#a97551");
        const shelves: [number, number][] = [[0.806, front(0.28)]];
        if (!staffed) {
          box(centre, 1.067, backZ + 0.20, width, 0.055, 0.32, "#c39468");
          shelves.push([1.101, backZ + 0.26]);
        }
        for (const [shelf, z] of shelves) {
          if (variant === 1 && shelf < 1) {
            for (const [dx, colour] of [[-0.22, "#74608f"], [0.22, "#9b5c70"]] as const) {
              for (const y of [0.83, 0.87, 0.91]) {
                box(centre + dx, y, z, 0.28, 0.031, 0.18, "#f4dfb8");
                box(centre + dx, y + 0.017, z, 0.29, 0.007, 0.19, colour);
              }
            }
            continue;
          }
          for (const [i, colour] of (variant === 0 ? ["#416782", "#b9694c", "#668854"] : ["#9b5c70", "#74608f", "#b18853"]).entries()) {
            const x = centre + (i - 1) * 0.244;
            const h = 0.244 + i * 0.025;
            const y = shelf + h / 2;
            add(new THREE.BoxGeometry(0.172, h, 0.063).rotateX(-0.29), x, y, z, swatch("#f4dfb8"));
            add(new THREE.BoxGeometry(0.184, h + 0.012, 0.019).rotateX(-0.29), x, y + 0.009, z + 0.031, swatch(colour));
            add(new THREE.PlaneGeometry(0.114, 0.035).rotateX(-0.29),
              x, y + 0.056, z + 0.031, swatch("#faeacb"));
          }
        }
      } else if (counter.display === "lottery") {
        cabinet(0.94, 0.35, "#813c3c");
        box(centre, 0.955, front(0.26), width, 0.038, 0.23, "#c58e72");
        label(variant ? "スクラッチ" : "宝くじ", variant, centre, 1.42, backZ + 0.026, width - 0.13, 0.28);
        for (const dx of (variant ? [-0.20, 0, 0.20] : [-0.13, 0.13])) {
          const w = variant ? 0.16 : 0.22;
          add(new THREE.BoxGeometry(w, 0.14, 0.034).rotateX(-0.40), centre + dx, 1.025, front(0.29),
            swatch(variant ? "#b88459" : "#eee0b8"));
          for (const dy of [-0.03, 0.02]) {
            add(new THREE.PlaneGeometry(w - 0.07, 0.016).rotateX(-0.40),
              centre + dx, 1.026 + dy, front(0.309) - 0.42 * dy, swatch(variant ? "#f1d597" : "#9a4d55"));
          }
        }
      } else if (counter.display === "homeware") {
        cabinet(0.73, 0.35, "#74775c");
        box(centre, 0.75, front(0.263), width, 0.045, 0.235, "#c39769");
        box(centre, 1.10, backZ + 0.15, width, 0.038, 0.28, "#b18c63");
        for (const [y, z] of [[0.78, front(0.27)], [1.123, backZ + 0.19]] as const) {
          if (variant === 0) {
            for (const [dx, colour] of [[-0.18, "#477f7c"], [0.16, "#d78557"]] as const) {
              add(new THREE.CylinderGeometry(0.097, 0.066, 0.14, 12, 1, true),
                centre + dx, y + 0.07, z, swatch(colour));
              add(new THREE.TorusGeometry(0.091, 0.009, 4, 12).rotateX(Math.PI / 2),
                centre + dx, y + 0.14, z, swatch("#f1dcab"));
            }
          } else {
            box(centre, y + 0.061, z, 0.42, 0.123, 0.17, "#ae8056");
            for (const dy of [0.025, 0.062, 0.10]) box(centre, y + dy, z, 0.426, 0.018, 0.178, "#d7af75");
            box(centre, y + 0.133, z, 0.435, 0.027, 0.18, "#ebc388");
          }
        }
      } else if (counter.display === "legwear") {
        cabinet(0.75, 0.35, "#65566f");
        box(centre, 0.771, front(0.263), width, 0.044, 0.235, "#a8899e");
        box(centre, 1.52, backZ + 0.08, width - 0.09, 0.021, 0.026, "#9a7566");
        for (const [i, colour] of (variant ? ["#405469", "#875666"] : ["#bd6466", "#65938f", "#c38d45"]).entries()) {
          const x = centre + (i - (variant ? 0.5 : 1)) * 0.18;
          const length = variant ? 0.37 : 0.20;
          const z = backZ + 0.09;
          box(x, 1.48, z, 0.035, 0.07, 0.02, "#e1cda9");
          box(x, 1.45 - length / 2, z, 0.076, length, 0.03, colour);
          box(x + 0.025, 1.445 - length, z, 0.127, 0.05, 0.03, colour);
          box(x, 1.42, z + 0.009, 0.078, 0.029, 0.018, "#f2d8a9");
          box(x, 0.82, front(0.27), 0.13, 0.053, 0.13, colour);
          box(x, 0.826, front(0.27), 0.033, 0.058, 0.137, "#f5e3c5");
        }
      } else if (counter.display === "hairwear") {
        cabinet(0.84, 0.35, "#6b6d83");
        box(centre, 0.858, front(0.259), width, 0.04, 0.23, "#bd9c8b");
        box(centre, 1.28, backZ + 0.036, width - 0.09, 0.48, 0.04, "#e2cbb4");
        for (const [i, colour] of (variant ? ["#718e99", "#b66760"] : ["#6f415e", "#ab7466", "#586986"]).entries()) {
          const x = centre + (i - (variant ? 0.5 : 1)) * (variant ? 0.28 : 0.19);
          for (const [y, z] of [[1.29, backZ + 0.08], [0.94, front(0.29)]] as const) {
            if (variant === 0) {
              add(new THREE.BoxGeometry(0.16, 0.046, 0.048).rotateZ(0.3), x, y, z, swatch(colour));
              for (const dx of [-0.045, 0, 0.045]) oval(x + dx, y + dx * 0.3, z + 0.027, 0.029, 0.029, 0.018, "#f5d39c");
            } else {
              for (const side of [-1, 1]) oval(x + side * 0.052, y, z, 0.11, 0.11, 0.048, colour);
              box(x, y, z + 0.013, 0.046, 0.073, 0.043, colour);
            }
          }
        }
      } else if (counter.display === "eyewear") {
        cabinet(0.77, 0.35, "#4e6668");
        box(centre, 0.795, front(0.265), width, 0.044, 0.229, "#bcbca8");
        for (const [y, z] of [[0.82, front(0.30)], [1.09, backZ + 0.21], [1.35, backZ + 0.19]] as const) {
          box(centre, y, z - 0.05, width - 0.07, 0.029, 0.16, "#d9ceb0");
          for (const dx of [-0.22, 0, 0.22]) {
            for (const side of [-1, 1]) {
              add(new THREE.TorusGeometry(0.043, 0.007, 4, 12).scale(1, 0.72, 1),
                centre + dx + side * 0.05, y + 0.053, z, swatch(variant ? "#684633" : "#384c58"));
              if (variant) add(new THREE.CircleGeometry(0.039, 12).scale(1, 0.72, 1),
                centre + dx + side * 0.05, y + 0.053, z - 0.004, swatch("#514852"));
            }
            box(centre + dx, y + 0.06, z, 0.025, 0.012, 0.013, "#ac8956");
          }
        }
      } else if (counter.display === "jewelry") {
        cabinet(0.88, 0.35, "#5b474f");
        box(centre, 0.90, front(0.265), width, 0.044, 0.23, "#c1a68d");
        if (variant === 0) {
          for (const dx of [-0.19, 0.19]) {
            add(new THREE.CylinderGeometry(0.074, 0.15, 0.32, 12).scale(1, 1, 0.43),
              centre + dx, 1.083, front(0.257), swatch("#493e45"));
            add(new THREE.TorusGeometry(0.099, 0.008, 4, 16, Math.PI).rotateZ(Math.PI).scale(1, 1.18, 1),
              centre + dx, 1.169, front(0.317), swatch("#e5bd6c"));
            oval(centre + dx, 1.051, front(0.323), 0.044, 0.055, 0.02, "#f2db9e");
          }
        } else {
          box(centre, 1.10, backZ + 0.20, width - 0.07, 0.039, 0.30, "#ae9076");
          for (const [y, z] of [[0.93, front(0.28)], [1.123, backZ + 0.25]] as const) {
            for (const dx of [-0.21, 0, 0.21]) {
              box(centre + dx, y + 0.028, z, 0.146, 0.058, 0.136, "#633c54");
              add(new THREE.TorusGeometry(0.035, 0.007, 4, 12), centre + dx, y + 0.079, z + 0.025, swatch("#eacf83"));
              oval(centre + dx, y + 0.115, z + 0.025, 0.033, 0.027, 0.024, "#f9e5bf");
            }
          }
        }
      } else if (counter.display === "tea") {
        cabinet(0.89, 0.35, "#52684c");
        label(variant ? "ほうじ茶" : "煎茶", variant, centre, 1.47, backZ + 0.012, 0.43, 0.18, true);
        const z = front(0.26);
        box(centre, 0.91, z, width, 0.04, 0.23, "#c09b69");
        for (const dx of [-0.17, 0, 0.17]) {
          if (variant) {
            add(new THREE.CylinderGeometry(0.064, 0.043, 0.095, 10), centre + dx, 0.976, z, swatch("#ccb194"));
            add(new THREE.CircleGeometry(0.051, 10).rotateX(-Math.PI / 2), centre + dx, 1.024, z, swatch("#895a36"));
          } else {
            add(new THREE.CylinderGeometry(0.058, 0.058, 0.17, 10), centre + dx, 1.017, z, swatch("#728450"));
            box(centre + dx, 1.014, z + 0.058, 0.062, 0.09, 0.007, "#fff0ce");
          }
        }
      } else if (counter.display === "onigiri") {
        cabinet(0.85, 0.37, "#7a5944");
        label(variant ? "焼きおにぎり" : "海苔おにぎり", variant, centre, 1.46, backZ + 0.012, 0.52, 0.18, true);
        for (const [y, z] of [[0.872, front(0.28)], [1.14, backZ + 0.18]] as const) {
          box(centre, y, z, width, 0.04, 0.22, "#c8a177");
          for (const dx of [-0.21, 0, 0.21]) {
            add(new THREE.CylinderGeometry(0.089, 0.089, 0.073, 3).rotateX(Math.PI / 2).rotateZ(Math.PI),
              centre + dx, y + 0.064, z, swatch(variant ? "#bd763b" : "#fff5db"));
            box(centre + dx, y + 0.053, z + 0.038, 0.045, 0.048, 0.007, variant ? "#955428" : "#314b42");
          }
        }
      } else if (counter.display === "phone") {
        cabinet(0.85, 0.35, "#475269");
        label(variant ? "充電ケーブル" : "スマホケース", variant, centre, 1.48, backZ + 0.012, 0.53, 0.18, true);
        box(centre, 1.20, backZ + 0.05, width - 0.08, 0.32, 0.043, "#cbc0ab");
        for (const [i, colour] of ["#a15e66", "#475a74", "#618581", "#c8a46c"].entries()) {
          const x = centre + (i - 1.5) * 0.155;
          const z = backZ + 0.083;
          box(x, 1.20, z, 0.113, 0.186, 0.025, variant ? "#f2ebdf" : colour);
          if (variant) {
            add(new THREE.TorusGeometry(0.034, 0.008, 4, 12), x, 1.20, z + 0.015, swatch(colour));
            box(x, 1.157, z + 0.019, 0.035, 0.026, 0.014, colour);
          } else {
            box(x - 0.026, 1.253, z + 0.015, 0.033, 0.035, 0.009, "#2e3545");
          }
        }
      } else if (counter.display === "drugstore") {
        cabinet(0.85, 0.35, "#517264");
        label(variant ? "衛生用品" : "常備薬", variant, centre, 1.48, backZ + 0.012, 0.46, 0.18, true);
        for (const [y, z] of [[0.87, front(0.26)], [1.14, backZ + 0.16]] as const) {
          box(centre, y, z, width, 0.04, 0.20, "#d9d7b6");
          for (const [i, colour] of ["#669a86", "#b66364", "#597f9d"].entries()) {
            const x = centre + (i - 1) * 0.19;
            box(x, y + 0.092, z, variant ? 0.138 : 0.10, 0.144, 0.086, "#f3efd6");
            box(x, y + 0.079, z + 0.044, variant ? 0.138 : 0.10, 0.032, 0.008, colour);
            box(x, y + 0.119, z + 0.044, 0.046, 0.01, 0.008, colour);
          }
        }
      } else if (counter.display === "souvenirs") {
        cabinet(0.88, 0.35, "#755044");
        label(variant ? "旅の小箱" : "池袋絵はがき", variant, centre, 1.47, backZ + 0.012, 0.52, 0.18, true);
        box(centre, 0.90, front(0.26), width, 0.04, 0.22, "#cea674");
        for (const [i, colour] of ["#bb6963", "#688d8a", "#c68f52"].entries()) {
          const x = centre + (i - 1) * 0.2;
          if (variant) {
            for (const y of [0.955, 1.025]) {
              box(x, y, front(0.26), 0.161, 0.07, 0.16, colour);
              box(x, y, front(0.343), 0.043, 0.071, 0.008, "#f3dfad");
            }
          } else {
            box(x, 1.04, front(0.26), 0.145, 0.24, 0.025, "#ffedc9");
            box(x, 1.06, front(0.275), 0.125, 0.15, 0.007, colour);
            box(x - 0.021, 1.049, front(0.28), 0.048, 0.093, 0.007, "#d5bc9c");
          }
        }
      } else if (counter.display === "bags") {
        cabinet(0.75, 0.35, "#655650");
        label(variant ? "帆布トート" : "革のポーチ", variant, centre, 1.48, backZ + 0.012, 0.49, 0.18, true);
        box(centre, 0.77, front(0.26), width, 0.04, 0.22, "#bd9979");
        for (const [i, colour] of (variant ? ["#627e78", "#bd9761"] : ["#815442", "#9b656b", "#526675"]).entries()) {
          const x = centre + (i - (variant ? 0.5 : 1)) * (variant ? 0.29 : 0.2);
          const z = front(0.27);
          box(x, variant ? 0.96 : 0.87, z, variant ? 0.23 : 0.165, variant ? 0.33 : 0.15, 0.10, colour);
          if (variant) {
            add(new THREE.TorusGeometry(0.064, 0.012, 4, 10, Math.PI), x, 1.12, z + 0.031, swatch("#deb48a"));
          } else {
            box(x, 0.945, z, 0.157, 0.01, 0.034, "#d9ba88");
          }
        }
      } else if (counter.display === "steamedBuns") {
        cabinet(0.84, 0.365, "#995d45");
        label(variant ? "野菜まん" : "肉まん", variant, centre, 1.47, backZ + 0.012, 0.49, 0.18, true);
        box(centre, 0.86, front(0.26), width, 0.04, 0.23, "#c79b65");
        for (const dx of (variant ? [-0.20, 0.02, 0.21] : [-0.14, 0.14])) {
          const x = centre + dx;
          const z = front(0.26);
          const radius = variant ? 0.084 : 0.117;
          add(new THREE.CylinderGeometry(radius + 0.014, radius + 0.014, 0.035, 12), x, 0.896, z, swatch("#a46d43"));
          oval(x, 0.962, z, 2 * radius, variant ? 0.119 : 0.153, 2 * radius, variant ? "#e5cd90" : "#fff2d0");
          oval(x, 1.023, z + 0.024, 0.031, 0.021, 0.034, variant ? "#64864a" : "#c98760");
        }
      } else if (goods === "coldDrinks") {
        cabinet(0.75, 0.35, "#426e65");
        label(variant ? "炭酸飲料" : "ジュース", variant, centre, 1.49, backZ + 0.012, 0.48, 0.18, true);
        for (const [y, z] of [[0.774, front(0.25)], [1.12, backZ + 0.17]] as const) {
          box(centre, y, z, width, 0.04, 0.22, "#bcd1c7");
          for (const [i, colour] of ["#c78552", "#659c80", "#a76478", "#568fa2"].entries()) {
            const x = centre + (i - 1.5) * 0.138;
            const h = variant ? 0.11 : 0.18;
            add(new THREE.CylinderGeometry(0.044, 0.044, h, 10), x, y + 0.02 + h / 2, z, swatch(colour));
            add(new THREE.CylinderGeometry(variant ? 0.041 : 0.022, variant ? 0.041 : 0.028, 0.025, 10),
              x, y + 0.03 + h, z, swatch(variant ? "#d9e3db" : "#f7e6bd"));
            box(x, y + 0.067, z + 0.043, 0.048, 0.04, 0.006, "#f3e7c5");
          }
        }
      } else if (goods === "sandwiches") {
        cabinet(0.85, 0.35, "#886140");
        label(variant ? "ロールサンド" : "たまごサンド", variant, centre, 1.46, backZ + 0.012, 0.52, 0.18, true);
        box(centre, 0.87, front(0.26), width, 0.04, 0.22, "#d6ac7a");
        for (const dx of [-0.20, 0, 0.20]) {
          const x = centre + dx;
          const z = front(0.266);
          if (variant) {
            oval(x, 0.96, z, 0.16, 0.123, 0.19, "#dba154");
            box(x, 0.955, z + 0.07, 0.136, 0.032, 0.042, "#779049");
            box(x, 0.972, z + 0.096, 0.113, 0.03, 0.012, "#ca7451");
          } else {
            for (const [dz, depth, colour] of [[-0.04, 0.04, "#fff1c8"], [0, 0.044, "#efb94d"], [0.04, 0.04, "#fff1c8"]] as const) {
              add(new THREE.CylinderGeometry(0.11, 0.11, depth, 3).rotateX(Math.PI / 2),
                x, 0.947, z + dz, swatch(colour));
            }
          }
        }
      } else if (counter.display === "stationery") {
        cabinet(0.84, 0.35, "#5f5975");
        label(variant ? "ペン・えんぴつ" : "メモと手帳", variant, centre, 1.46, backZ + 0.012, 0.49, 0.18, true);
        box(centre, 0.86, front(0.26), width, 0.04, 0.23, "#b8a58f");
        for (const [i, colour] of ["#be7967", "#6a9290", "#bf9b56"].entries()) {
          const x = centre + (i - 1) * 0.21;
          if (variant) {
            box(x, 0.94, front(0.26), 0.125, 0.121, 0.133, "#d6c1a4");
            for (const dx of [-0.041, 0, 0.041]) box(x + dx, 1.056, front(0.268), 0.021, 0.159 + dx, 0.023, colour);
          } else {
            box(x, 0.908, front(0.26), 0.16, 0.059, 0.162, "#fff0d2");
            box(x, 0.941, front(0.26), 0.166, 0.013, 0.168, colour);
            box(x - 0.054, 0.927, front(0.348), 0.019, 0.045, 0.012, colour);
          }
        }
      } else if (counter.display === "apparel") {
        cabinet(0.75, 0.35, "#655650");
        label(variant ? "ブラウス" : "カーディガン", variant, centre, 1.52, backZ + 0.012, 0.45, 0.16, true);
        box(centre, 1.41, backZ + 0.08, width - 0.08, 0.026, 0.027, "#8f7860");
        for (const [i, colour] of ["#ac736c", "#dee2c5", "#67778a"].entries()) {
          const x = centre + (i - 1) * Math.min(0.26, width / 3);
          const z = backZ + 0.13;
          box(x, 1.365, z, 0.12, 0.023, 0.027, "#b69669");
          box(x, 1.20, z, 0.129, variant ? 0.29 : 0.26, 0.04, colour);
          for (const side of [-1, 1]) box(x + side * 0.086, 1.255, z, 0.048, variant ? 0.14 : 0.206, 0.04, colour);
        }
      } else if (counter.display === "pets") {
        cabinet(0.86, 0.35, "#6a684e");
        label(variant ? "ペット用おやつ" : "犬と猫の食器", variant, centre, 1.49, backZ + 0.012, 0.50, 0.17, true);
        const z = front(0.26);
        for (const [i, colour] of ["#bc8b60", "#5c8493", "#9c6476"].entries()) {
          const x = centre + (i - 1) * 0.23;
          if (variant) {
            box(x, 0.992, z, 0.147, 0.262, 0.087, colour);
            box(x, 0.991, z + 0.045, 0.101, 0.112, 0.004, "#f4e5cc");
          } else {
            add(new THREE.CylinderGeometry(0.091, 0.071, 0.046, 12), x, 0.883, z, swatch(colour));
            add(new THREE.TorusGeometry(0.077, 0.011, 4, 12).rotateX(-Math.PI / 2), x, 0.909, z, swatch("#f2d8b6"));
          }
        }
      } else if (counter.display === "keysSeals" && variant === 0) {
        cabinet(0.87, 0.35, "#58666b");
        label("印鑑", variant, centre - 0.17, 1.48, backZ + 0.012, 0.43, 0.18, true);
        box(centre, 1.13, backZ + 0.092, 0.76, 0.043, 0.18, "#6e4a3c");
        for (const [i, colour] of ["#b14e3a", "#eed6a7", "#4a3935", "#c28f58"].entries()) {
          const x = centre + (i - 1.5) * 0.163;
          add(new THREE.CylinderGeometry(0.04, 0.04, 0.177, 12), x, 1.243, backZ + 0.115, swatch(colour));
          add(new THREE.CylinderGeometry(0.041, 0.041, 0.019, 12), x, 1.328, backZ + 0.115, swatch("#9c3d30"));
        }
        box(centre - 0.17, 0.892, front(0.25), 0.25, 0.037, 0.16, "#423437");
        box(centre - 0.17, 0.913, front(0.258), 0.193, 0.015, 0.114, "#b4493e");
        box(centre + 0.14, 0.878, front(0.256), 0.255, 0.012, 0.165, "#fff1d6");
        add(new THREE.TorusGeometry(0.041, 0.007, 4, 16).rotateX(-Math.PI / 2),
          centre + 0.15, 0.891, front(0.25), swatch("#b4493e"));
      } else if (counter.display === "keysSeals" || (counter.display === "shoeKeys" && variant === 1)) {
        cabinet(0.87, 0.35, "#58666b");
        label("合鍵", variant, centre, 1.48, backZ + 0.012, 0.51, 0.18, true);
        box(centre, 1.20, backZ + 0.035, 0.78, 0.32, 0.054, "#7c644f");
        for (const dx of [-0.27, -0.09, 0.09, 0.27]) {
          add(new THREE.TorusGeometry(0.039, 0.011, 4, 12), centre + dx, 1.255, backZ + 0.074, swatch("#e8ba64"));
          box(centre + dx, 1.169, backZ + 0.074, 0.025, 0.109, 0.025, "#e8ba64");
          box(centre + dx + 0.023, 1.132, backZ + 0.074, 0.058, 0.025, 0.025, "#e8ba64");
        }
        box(centre, 0.995, front(0.18), 0.39, 0.25, 0.30, "#566e66");
        box(centre, 0.944, front(0.32), 0.26, 0.10, 0.11, "#393939");
      } else if (counter.display === "idPhoto") {
        cabinet(0.86, 0.35, "#645d73");
        label(variant === 0 ? "証明写真" : "プリント", variant, centre, 1.49, backZ + 0.012, 0.50, 0.18, true);
        if (variant === 0) {
          box(centre, 1.184, backZ + 0.12, 0.49, 0.35, 0.19, "#555467");
          add(new THREE.CircleGeometry(0.105, 16), centre, 1.19, backZ + 0.218, swatch("#aab8c6"));
          add(new THREE.CircleGeometry(0.071, 16), centre, 1.19, backZ + 0.22, swatch("#343443"));
          box(centre + 0.14, 1.296, backZ + 0.22, 0.11, 0.048, 0.014, "#fff4d8");
        } else {
          box(centre, 1.016, front(0.14), 0.52, 0.314, 0.29, "#c5beb5");
          box(centre, 0.994, front(0.29), 0.35, 0.045, 0.014, "#514956");
          for (const dx of [-0.26, 0, 0.26]) {
            box(centre + dx, 1.23, backZ + 0.02, 0.19, 0.23, 0.025, "#f5ebdc");
            box(centre + dx, 1.203, backZ + 0.039, 0.105, 0.063, 0.014, "#737a9a");
            add(new THREE.CircleGeometry(0.038, 12), centre + dx, 1.261, backZ + 0.047, swatch("#c39272"));
          }
        }
      } else {
        cabinet(0.87, 0.35, "#58666b");
        label(variant === 0 ? "かかと修理" : "靴みがき", variant, centre, 1.46, backZ + 0.012, 0.48, 0.18, true);
        box(centre, 0.89, front(0.269), width, 0.04, 0.21, "#b28a64");
        if (variant === 0) {
          for (const dx of [-0.18, 0.16]) {
            box(centre + dx, 0.92, front(0.274), 0.25, 0.029, 0.103, "#3b312f");
            oval(centre + dx + 0.025, 0.953, front(0.274), 0.21, 0.062, 0.099, "#4a352b");
            box(centre + dx - 0.062, 0.969, front(0.274), 0.106, 0.073, 0.093, "#4a352b");
          }
        } else {
          box(centre, 1.16, backZ + 0.11, width - 0.05, 0.047, 0.22, "#b28a64");
          for (const [dx, colour] of [[-0.24, "#974e4e"], [0, "#567773"], [0.24, "#ba8b49"]] as const) {
            add(new THREE.CylinderGeometry(0.086, 0.086, 0.091, 12), centre + dx, 1.229, backZ + 0.11, swatch(colour));
            add(new THREE.CylinderGeometry(0.091, 0.091, 0.019, 12), centre + dx, 1.283, backZ + 0.11, swatch("#ead0a1"));
          }
          box(centre, 0.943, front(0.27), 0.30, 0.083, 0.14, "#6b4e3c");
          box(centre, 0.993, front(0.27), 0.32, 0.028, 0.15, "#bb8a5b");
        }
      }
    }
    const [bottom, top] = strip.fascia ?? [1.745, 2.175];
    add(new THREE.PlaneGeometry(counter.width - 0.024, top - bottom), left + bay, (bottom + top) / 2, 0.184, fascia);
    const bounds = new THREE.Box3();
    for (const { geometry } of [...parts.slice(firstPart), ...glassParts.slice(firstGlass)]) {
      geometry.computeBoundingBox();
      bounds.union(geometry.boundingBox!);
    }
    bounds.min.y = Math.min(0, bounds.min.y);
    shopBays.push({ box: bounds, matrixWorld: matrix });
    left += counter.width;
  });
  if (strip.endMenu) {
    const slot = { x: 4, y: cell * 1.5 + 4, w: cell * 0.38, h: cell * 0.49 - 4 };
    g.fillStyle = "#8e4930";
    g.fillRect(slot.x, slot.y, slot.w, slot.h);
    g.fillStyle = "#f7e2b8";
    g.fillRect(slot.x + slot.w * 0.06, slot.y + slot.h * 0.22, slot.w * 0.88, slot.h * 0.72);
    const centre = slot.x + slot.w / 2;
    g.font = `700 ${cell * 0.073}px ${FONT}`;
    g.fillText("MENU", centre, slot.y + slot.h * 0.12);
    g.fillStyle = "#5c3928";
    g.font = `700 ${cell * 0.045}px ${FONT}`;
    for (const [index, name] of ["EGG  ¥360", "HAM  ¥420", "SET  ¥580"].entries()) {
      g.fillText(name, centre, slot.y + slot.h * (0.39 + index * 0.18));
    }
    box(0.03, 1.13, 0.44, 0.035, 0.82, 0.61, "#a65032");
    add(new THREE.PlaneGeometry(0.54, 0.74).rotateY(-Math.PI / 2), 0.01, 1.13, 0.44, slot);
  }
  // Blend the glass over the opaque goods and fixtures within the single draw.
  parts.push(...glassParts);
  const geometry = mergeByMaterial(THREE, parts)[0]!.geometry;
  for (const part of parts) part.geometry.dispose();
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = "kit_shop_strip";
  mesh.userData.gteki_role = "kit_shop";
  mesh.userData.shopBays = shopBays;
  return { mesh, keepers, dispose: () => { geometry.dispose(); material.dispose(); texture.dispose(); } };
}

/** Every shop bay published under `root`, including strips nested in the west/south dressing groups. */
export function collectShopBays(root: THREE_NS.Object3D): NonNullable<StationScene["shopBays"]> {
  const bays: NonNullable<StationScene["shopBays"]>[number][] = [];
  root.traverse(object => bays.push(...((object.userData.shopBays as StationScene["shopBays"]) ?? [])));
  return bays;
}

/** Paint one shelf-packed atlas page: every sign's accent panel and its fitted text. Never squeezes type. */
function paintSignAtlas(signs: readonly ShopSign[], pxPerM: number, bladeStart: number, directoryStart: number, shops: readonly Shop[]): { canvas: HTMLCanvasElement; slots: SignSlot[] } {
  const dims = signs.map((s) => ({ w: Math.max(1, Math.round(s.width * pxPerM)), h: Math.max(1, Math.round(s.height * pxPerM)) }));
  // Fascia and blade signs stack in the first column; directory panels sit side by side to its right, so the tall
  // panels widen the page instead of lengthening it.
  const main = dims.slice(0, directoryStart), side = dims.slice(directoryStart);
  const mainW = Math.max(1, ...main.map((d) => d.w));
  const width = mainW + side.reduce((n, d) => n + d.w + SIGN_GUTTER_PX, 0) + 2 * SIGN_GUTTER_PX;
  const height = Math.max(main.reduce((n, d) => n + d.h + SIGN_GUTTER_PX, SIGN_GUTTER_PX), ...side.map((d) => d.h + 2 * SIGN_GUTTER_PX));
  const page = document.createElement("canvas");
  page.width = width;
  page.height = height;
  const g = page.getContext("2d", { willReadFrequently: true })!;
  const slots: SignSlot[] = [];
  let y = SIGN_GUTTER_PX, sideX = 2 * SIGN_GUTTER_PX + mainW;
  signs.forEach((sign, i) => {
    const slot = i < directoryStart ? { x: SIGN_GUTTER_PX, y, w: dims[i]!.w, h: dims[i]!.h } : { x: sideX, y: SIGN_GUTTER_PX, w: dims[i]!.w, h: dims[i]!.h };
    slots.push(slot);
    if (i < directoryStart) y += slot.h + SIGN_GUTTER_PX;
    else sideX += slot.w + SIGN_GUTTER_PX;
    if (i >= directoryStart) {
      const directory = shops.find((shop) => shop.id === sign.shop)!.directory!;
      g.fillStyle = "#f4f2ee"; g.fillRect(slot.x, slot.y, slot.w, slot.h);
      g.fillStyle = "#202020"; g.textAlign = "center"; g.textBaseline = "middle";
      const line = (text: string, y: number, size: number, weight: number) => {
        g.font = `${weight} ${size}px ${FONT}`;
        const scale = Math.min(1, slot.w * 0.9 / g.measureText(text).width);
        g.font = `${weight} ${size * scale}px ${FONT}`;
        g.fillText(text, slot.x + slot.w / 2, slot.y + slot.h * y);
      };
      line(directory.title.ja, 0.045, slot.h * 0.035, 700);
      line(directory.title.en, 0.085, slot.h * 0.024, 500);
      directory.shops.forEach((name, n) => line(name, 0.14 + n * 0.040, slot.h * 0.028, 500));
      line(directory.note.ja, 0.87, slot.h * 0.019, 500);
      line(directory.note.en, 0.905, slot.h * 0.019, 500);
      // Dark plinth band: the panel stands on the floor as a pylon.
      g.fillStyle = "#3a3a3a"; g.fillRect(slot.x, slot.y + slot.h * 0.94, slot.w, slot.h * 0.06);
      return;
    }
    if (i < bladeStart && shops.find((shop) => shop.id === sign.shop)?.openingStall !== undefined) {
      paintColouredFascia(g, slot, sign, false);
      return;
    }
    const accentFascia = i < bladeStart && shops.find((shop) => shop.id === sign.shop)!.accentFascia;
    g.fillStyle = accentFascia ? sign.accent : "#fbfaf7";
    g.fillRect(slot.x, slot.y, slot.w, slot.h);
    g.fillStyle = sign.accent;
    g.fillRect(slot.x, slot.y + slot.h * 0.88, slot.w, slot.h * 0.12);
    if (i >= bladeStart) {
      g.textAlign = "center"; g.textBaseline = "middle";
      const chars = [...sign.ja];
      const size = Math.min(slot.w * 0.7, slot.h * 0.75 / chars.length);
      g.font = `700 ${size}px ${FONT}`; g.fillStyle = signTextColour(sign.accent);
      chars.forEach((ch, n) => g.fillText(ch, slot.x + slot.w / 2, slot.y + slot.h * 0.08 + size * (n + 0.5)));
      return;
    }
    g.textAlign = "left";
    g.textBaseline = "middle";
    const jaSize = slot.h * 0.62, enSize = slot.h * (accentFascia ? 0.34 : 0.22);
    g.font = `700 ${jaSize}px ${FONT}`;
    const jaWidth = g.measureText(sign.ja).width;
    g.font = `500 ${enSize}px ${FONT}`;
    const enWidth = sign.en ? g.measureText(sign.en).width : 0;
    const gap = sign.en ? slot.h * 0.12 : 0;
    const scale = Math.min(1, slot.w * 0.88 / (jaWidth + gap + enWidth));
    const x = slot.x + (slot.w - (jaWidth + gap + enWidth) * scale) / 2;
    const textY = slot.y + slot.h * 0.44;
    g.fillStyle = accentFascia ? "#fffaf3" : signTextColour(sign.accent);
    g.font = `700 ${jaSize * scale}px ${FONT}`;
    g.fillText(sign.ja, x, textY);
    if (sign.en) {
      g.fillStyle = accentFascia ? "#fffaf3" : "#5b6168";
      g.font = `500 ${enSize * scale}px ${FONT}`;
      g.fillText(sign.en, x + (jaWidth + gap) * scale, textY);
    }
  });
  return { canvas: page, slots };
}

export interface ShopStats {
  /** Shops with a sign and at least one placed row. */
  shops: number;
  /** Placed bays (merged per material per tile). */
  modules: number;
  tiles: number;
  /** One draw per material (the bays are merged into a single tile). */
  drawCallsAllTiles: number;
  trianglesAllTiles: number;
  trianglesWorstTile: number;
  signs: number;
  signDrawCalls: number;
  signTriangles: number;
  interiorDrawCalls: number;
  interiorTriangles: number;
  spillDrawCalls: number;
  bladeSigns: number;
  aBoards: number;
  directoryBoards: number;
}

export interface LoadedShopKit {
  /** Bays that will be drawn (empty when no piece loaded). */
  placements: readonly ShopPlacement[];
  signs: readonly ShopSign[];
  build(THREE: ThreeNS, env: THREE_NS.Texture, toRenderer: (x: number, y: number, z: number) => THREE_NS.Vector3): { group: THREE_NS.Group; stats: ShopStats };
  dispose(): void;
}

type Host = Pick<SceneContext, "assetUrl" | "loadGlb" | "previewNext">;

/** Loads the shopfront pieces for this tier. Never throws: a piece that cannot be used drops its own rows only. */
export async function loadShopKit(
  THREE: ThreeNS,
  host: Host,
  kit: KitManifest,
  shops: readonly Shop[],
  openings: readonly Opening[],
  low: boolean,
): Promise<LoadedShopKit> {
  const pieces = shopPieces(kit);
  const wanted = shopPlacements(shops, openings, pieces);
  const needed = new Set(wanted.map((p) => p.piece));
  const assets = new Map<string, { gltf: GLTF; parts: ReturnType<typeof visibleParts> }>();
  for (const id of [...needed].sort()) {
    const uri = pieceUri(kit, id, low);
    try {
      if (host.assetUrl(uri) === null) throw new Error(`${uri} is not in the station folder`);
      const gltf = await host.loadGlb(uri);
      const parts = visibleParts(THREE, gltf);
      if (!parts.length) throw new Error(`${uri} has no visible mesh`);
      if (low) {
        // Phone rendering only samples albedo; do not retain the unused PBR maps.
        for (const part of parts) {
          const material = part.material as THREE_NS.MeshStandardMaterial;
          for (const key of ["normalMap", "roughnessMap", "metalnessMap", "emissiveMap", "aoMap"] as const) {
            material[key]?.dispose();
            material[key] = null;
          }
        }
      }
      assets.set(id, { gltf, parts });
    } catch (err) {
      console.warn(`[ikebukuro] shop kit: ${id}: ${err instanceof Error ? err.message : String(err)}; keeping the PLATEAU panels`);
    }
  }
  const placements = wanted.filter((p) => assets.has(p.piece));
  const openingWindows = shops.filter((shop) => shop.openingWindow);
  const windowCells = new Map(openingWindows.map((shop, i) => [shop.id, 24 + i]));
  const bayLight = (shop: string) => host.previewNext
    ? windowCells.has(shop) || shop === "ph-ikb-b1e-08" ? "warm" : shop === "ph-ikb-b1e-09" ? "cool" : undefined
    : undefined;
  const litBays = placements.some((p) => bayLight(p.shop));
  // A sign belongs to a drawn shopfront: it is anchored only on rows whose piece loaded, so a shop whose pieces all
  // failed keeps the bare PLATEAU panels and no sign.
  const loaded = Object.fromEntries(Object.entries(pieces).filter(([id]) => assets.has(id)));
  const signs = shopSigns(shops, openings, loaded);
  const blades = shopBladeSigns(shops, openings, loaded).filter((sign) => !windowCells.has(sign.shop));
  const openingStalls = new Map(shops.flatMap((shop) => shop.openingStall === undefined ? [] : [[shop.id, shop.openingStall] as const]));
  const boards = shopABoards(shops, openings, loaded).filter((board) => !openingStalls.has(board.shop));
  const directories = shopDirectoryBoards(shops, openings, loaded);
  const owned: { dispose(): void }[] = [];
  return {
    placements,
    signs,
    build(THREE, env, toRenderer) {
      const group = new THREE.Group();
      group.name = "ikebukuro_kit_shops";
      group.userData = { gteki_role: "kit_shop" };
      const stats: ShopStats = {
        shops: new Set(placements.map((p) => p.shop)).size, modules: placements.length, tiles: 0,
        drawCallsAllTiles: 0, trianglesAllTiles: 0, trianglesWorstTile: 0,
        signs: 0, signDrawCalls: 0, signTriangles: 0, interiorDrawCalls: 0, interiorTriangles: 0, spillDrawCalls: 0, bladeSigns: 0, aBoards: 0, directoryBoards: 0,
      };
      const lit = new Map<THREE_NS.Material, THREE_NS.Material>();
      const litOf = (src: THREE_NS.Material) => {
        let m = lit.get(src);
        if (!m) {
          m = src.clone();
          const std = m as THREE_NS.MeshStandardMaterial;
          if (std.isMeshStandardMaterial) {
            std.envMap = env;
            std.envMapIntensity = KIT_ENV_INTENSITY;
          }
          lit.set(src, m);
          owned.push(m);
        }
        return m;
      };
      const base = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
      const triOf = (g: THREE_NS.BufferGeometry) => (g.index ? g.index.count : g.getAttribute("position").count) / 3;
      let displayLamp: THREE_NS.Mesh | undefined;

      if (placements.length) {
        const world = placements.map((p) => ({ centre: toRenderer(p.x, p.y, p.z), yaw: p.yawDeg * DEG, p }));
        if (host.previewNext) {
          group.userData.shopBays = world.map(({ centre, yaw, p }) => {
            const spec = pieces[p.piece]!;
            const halfWidth = spec.bay_m * p.sx / 2;
            return {
              box: new THREE.Box3(
                new THREE.Vector3(-halfWidth, 0, 0),
                new THREE.Vector3(halfWidth, (spec.glass_top_m + FASCIA_BAND_M) * p.sy, SIGN_OFFSET_M - SHOP_BACK_OFFSET_M),
              ),
              matrixWorld: new THREE.Matrix4().makeRotationY(yaw).setPosition(centre),
            };
          }) satisfies NonNullable<StationScene["shopBays"]>;
        }
        // Every bay part, baked into world space and merged per material: one draw per material for the whole station.
        // The bays total a few thousand triangles, so splitting them into tiles for culling only multiplied the draws.
        const parts: { geometry: THREE_NS.BufferGeometry; material: THREE_NS.Material; matrix: THREE_NS.Matrix4 }[] = [];
        for (const id of [...assets.keys()].sort()) {
          const mine = world.filter((w) => w.p.piece === id);
          for (const part of assets.get(id)!.parts) {
            if (part.material.name === "gteki_reveal_dark") continue;
            for (const w of mine) {
              q.setFromAxisAngle(up, w.yaw);
              s.set(w.p.sx, w.p.sy, w.p.sz);
              parts.push({ geometry: part.geometry, material: litOf(part.material), matrix: new THREE.Matrix4().compose(w.centre, q, s).multiply(part.matrix) });
            }
          }
        }
        stats.tiles = 1;
        for (const { geometry, material } of mergeByMaterial(THREE, parts)) {
          const mesh = new THREE.Mesh(geometry, material);
          owned.push(geometry);
          mesh.name = `kit_shop:${material.name}`;
          mesh.userData = { gteki_role: "kit_shop" };
          group.add(mesh);
          stats.drawCallsAllTiles++;
          stats.trianglesAllTiles += triOf(geometry);
        }
        stats.trianglesWorstTile = stats.trianglesAllTiles;
      }

      if (placements.length) {
        const displays = ["cafe", "bakery", "sweets", "deli", "pharmacy", "books", "fashion", "homeware", "department", "none"];
        const boardDisplays = ["cafe", "bakery", "deli", "sweets"];
        const posterStart = 24 + openingWindows.length;
        const stallStart = openingWindows.length ? posterStart + boardDisplays.length : 24;
        const opening = openingStalls.size > 0;
        const atlasCells = opening ? stallStart + 10 : stallStart;
        const cell = low ? 128 : opening || openingWindows.length ? 384 : 512;
        const cols = opening || openingWindows.length ? 6 : 4;
        const rows = opening ? Math.max(6, Math.ceil(atlasCells / cols)) : Math.ceil(atlasCells / cols);
        const canvas = document.createElement("canvas"); canvas.width = cols * cell; canvas.height = rows * cell;
        const g = canvas.getContext("2d", { willReadFrequently: true })!;
        const rect = (x: number, y: number, w: number, h: number, colour: string | CanvasGradient) => { g.fillStyle = colour; g.fillRect(x, y, w, h); };
        const poly = (points: number[], colour: string) => { g.fillStyle = colour; g.beginPath(); g.moveTo(points[0]!, points[1]!); for (let i = 2; i < points.length; i += 2) g.lineTo(points[i]!, points[i + 1]!); g.closePath(); g.fill(); };
        for (let index = 0; index < atlasCells; index++) {
          g.save(); g.translate((index % cols) * cell, Math.floor(index / cols) * cell); g.scale(cell / 512, cell / 512);
          if (index >= stallStart) {
            paintOpeningDressing(g, index - stallStart);
          } else if (index >= posterStart) {
            const [title, subtitle, colour] = ([
              ["珈琲", "FRESH COFFEE", "#254d54"], ["焼きたて", "FRESH BAKES", "#9b4e32"],
              ["お弁当", "LUNCH MENU", "#5b435b"], ["お菓子", "SWEET GIFTS", "#8d5368"],
            ] as const)[index - posterStart]!;
            rect(0, 0, 512, 512, colour);
            rect(22, 22, 468, 468, "#f0d7a3");
            rect(34, 34, 444, 444, colour);
            g.fillStyle = "#fff2ce";
            g.textAlign = "center";
            g.font = "bold 88px sans-serif";
            g.fillText(title, 256, 160);
            g.font = "bold 38px sans-serif";
            g.fillText(subtitle, 256, 390);
            for (const x of [157, 256, 355]) {
              g.beginPath(); g.ellipse(x, 267, 41, 29, 0, 0, Math.PI * 2); g.fill();
            }
          } else if (index >= 24) {
            const { accent, display } = openingWindows[index - 24]!;
            const wall = g.createLinearGradient(0, 0, 0, 512);
            wall.addColorStop(0, "#785240");
            wall.addColorStop(0.4, "#ad7d58");
            wall.addColorStop(1, "#594031");
            rect(0, 0, 512, 512, wall);
            rect(27, 24, 458, 36, "#714a34");
            rect(48, 57, 416, 9, "#fff0c5");
            if (display === "fashion") {
              rect(38, 143, 436, 9, "#e5c898");
              for (const [i, x] of [80, 168, 256, 344, 432].entries()) {
                poly([x - 39, 193, x - 15, 167, x + 15, 167, x + 39, 193, x + 25, 224, x + 19, 207, x + 23, 336, x - 23, 336, x - 19, 207, x - 25, 224], i % 2 ? accent : "#dfb999");
              }
            } else {
              for (const [row, y] of [170, 273, 376].entries()) {
                rect(25, y - 75, 462, 82, "#694836");
                rect(26, y - 73, 460, 5, "#f6d397");
                rect(20, y, 472, 9, "#d5a577");
                const food = boardDisplays.includes(display);
                for (const [i, x] of [73, 164, 256, 348, 439].entries()) {
                  const colour = ["#e8ba76", accent, "#f0dbb4"][(i + row) % 3]!;
                  if (food && display !== "cafe") {
                    rect(x - 30, y - 15, 60, 11, "#f1e0bc");
                    g.fillStyle = colour;
                    g.beginPath(); g.ellipse(x, y - 24, 24, row % 2 ? 10 : 17, 0, 0, Math.PI * 2); g.fill();
                  } else {
                    const height = 33 + (i % 3) * 8;
                    rect(x - 21, y - height - 4, 42, height, colour);
                    rect(x - 15, y - height + 4, 30, 13, "#f1deb5");
                  }
                }
              }
            }
            rect(20, 414, 472, 98, "#81553f");
            for (const x of [32, 192, 352]) {
              rect(x, 425, 128, 62, "#986c4f");
              rect(x + 56, 436, 16, 5, "#d2ab7e");
            }
          } else if (index >= 20) {
            rect(0, 0, 512, 512, "#6b4d32"); rect(25, 25, 462, 462, "#1e3029");
            g.strokeStyle = "#e9e1c6"; g.lineWidth = 9; g.beginPath();
            if (index === 20) { g.arc(250, 220, 65, 0, Math.PI); g.moveTo(190, 220); g.lineTo(310, 220); }
            else if (index === 21) { g.ellipse(250, 230, 100, 55, 0, 0, Math.PI * 2); }
            else { g.arc(250, 220, 85, 0, Math.PI); }
            g.moveTo(100, 340); g.lineTo(410, 340); g.moveTo(150, 390); g.lineTo(370, 390); g.stroke();
          } else {
            const display = displays[Math.floor(index / 2)]!, variant = index % 2;
            const cool = display === "pharmacy" || display === "department";
            const dim = display === "none";
            rect(0, 0, 512, 512, dim ? "#63594e" : cool ? "#f4f8fb" : "#fff1d8");
            poly([0,0,110,85,110,350,0,512], dim ? "#514b43" : "#cbb8a1");
            poly([512,0,402,85,402,350,512,512], dim ? "#514b43" : "#d7c9b8");
            poly([0,512,110,350,402,350,512,512], dim ? "#48443e" : "#c89a6a");
            rect(110, 30, 292, 20, dim ? "#8b8270" : "#fffdf3");
            let seed = 71 + index * 193; const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
            if (["books", "pharmacy", "bakery", "homeware"].includes(display)) {
              for (let y = 145; y <= 355; y += 70) {
                rect(115,y,282,8,"#806b59");
                for (let x = 120; x < 390; x += display === "books" ? 12 : 27) {
                  const colors = display === "pharmacy" ? ["#f6f8f5", "#a6c5ca", "#e6b8ad"] : display === "bakery" ? ["#b56d30", "#dfa85a", "#efc37c"] : ["#a36e5d", "#d9bd91", "#879995", "#e0d5c4"];
                  rect(x,y - 25 - rnd() * 22, display === "books" ? 9 : 19, 25 + rnd() * 20, colors[Math.floor(rnd() * colors.length)]!);
                }
              }
            } else if (display === "fashion") {
              rect(130,145,250,6,"#6e6158");
              for (let x = 145; x < 380; x += 39) poly([x,170,x+12,150,x+25,170,x+29,270,x-3,270], ["#b99383","#e6d8c7","#8b9290"][Math.floor(rnd()*3)]!);
            } else if (!dim) {
              rect(100, 295, 312, 90, "#ac8e75"); rect(110, 285, 292, 13, dim ? "#6d6255" : "#f9e9d7");
              for (let x = 130; x < 390; x += 38) rect(x, 255 + rnd()*12, 23, 24, ["#f4dfca","#b97c5b","#d4ac83","#e5b4b1"][Math.floor(rnd()*4)]!);
            }
            if (display === "bakery") for (let y = 135; y <= 345; y += 70) for (let x = 135; x < 390; x += 45) { g.fillStyle = "#d99a4d"; g.beginPath(); g.ellipse(x, y, 19, 10, 0, 0, Math.PI * 2); g.fill(); }
            if (display === "cafe") for (let x = 145; x < 380; x += 55) { rect(x, 255, 25, 25, "#fffaf1"); g.strokeStyle = "#fffaf1"; g.lineWidth = 5; g.beginPath(); g.arc(x+25,267,8,-Math.PI/2,Math.PI/2); g.stroke(); }
            if (display === "sweets" || display === "deli") { rect(105, 260, 302, 8, "#e7f3f3"); rect(105, 260, 8, 100, "#e7f3f3"); rect(399, 260, 8, 100, "#e7f3f3"); for (let x = 125; x < 390; x += 34) for (let y = 300; y < 355; y += 25) rect(x,y,22,12,display === "sweets" ? ["#efaeb7","#f7e5c7","#b7d0b0"][Math.floor(rnd()*3)]! : ["#ad7654","#d7b068","#82a073"][Math.floor(rnd()*3)]!); }
            if (display === "books") { rect(160,390,190,12,"#ad8f72"); for (let x=175; x<335; x+=40) { rect(x,374,32,6,"#a87060"); rect(x,367,30,6,"#e1d1a9"); } }
            if (display === "homeware") for (let x=145; x<380; x+=55) { g.fillStyle = "#e8d8c0"; g.beginPath(); g.ellipse(x, 325, 18, 10, 0, 0, Math.PI); g.fill(); rect(x-8,280,16,30,"#aeb5a4"); }
            if (display === "fashion") { g.fillStyle = "#c9b7a5"; g.beginPath(); g.arc(270,135,16,0,Math.PI*2); g.fill(); poly([258,153,282,153,293,230,247,230],"#d9c8b6"); for (const x of [170,270,370]) { g.fillStyle="rgba(255,248,216,0.35)"; g.beginPath(); g.ellipse(x,450,55,20,0,0,Math.PI*2); g.fill(); } }
            if (display === "department") { rect(130, 320, 105, 45, "#f8f5ef"); rect(275, 320, 105, 45, "#f8f5ef"); for (let x=150; x<375; x+=25) rect(x,300,10,20,"#d8b6ae"); }
            if (display === "cafe" || display === "department") for (let x = 155 + variant * 25; x < 390; x += 90) { rect(x,50,3,45,"#8f7866"); rect(x-13,92,29,12,"#fff8ce"); }
          }
          g.restore();
        }
        // Give the dimensional trim a neutral sample in the same atlas as the window cards.
        // The top left of the first card sits behind the outer window frame.
        if (host.previewNext && (opening || openingWindows.length)) rect(0, 0, 8, 8, "#fff");
        const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace;
        const vertexColors = litBays || opening;
        const material = new THREE.MeshBasicMaterial({ map: texture, vertexColors, toneMapped: false, side: THREE.DoubleSide }); owned.push(texture, material);
        const parts: { geometry: THREE_NS.BufferGeometry; material: THREE_NS.Material; matrix: THREE_NS.Matrix4 }[] = [];
        const mapCell = (geo: THREE_NS.BufferGeometry, index: number) => {
          const uv = geo.getAttribute("uv") as THREE_NS.BufferAttribute;
          for (let k = 0; k < uv.count; k++) uv.setXY(k, ((index % cols) + uv.getX(k)) / cols, 1 - (Math.floor(index / cols) + 1 - uv.getY(k)) / rows);
        };
        const counts = new Map<string, number>();
        let openingBoards = 0;
        for (const p of placements) {
          const key = `${p.shop}:${p.polygon}`, k = counts.get(key) ?? 0; counts.set(key, k + 1);
          const display = shops.find((s) => s.id === p.shop)!.display;
          const openingCell = windowCells.get(p.shop);
          const stall = openingStalls.get(p.shop);
          const index = stall === undefined ? openingCell ?? Math.max(0, displays.indexOf(display)) * 2 + k % 2 : stallStart + stall;
          const rect = INTERIOR_RECTS[pieces[p.piece]!.use];
          if (!rect) continue;
          const [left, right, bottom, top] = rect;
          const light = bayLight(p.shop);
          const geo = new THREE.PlaneGeometry(right - left, top - bottom, light ? 8 : 1, light ? 8 : 1);
          geo.translate((left + right) / 2, (bottom + top) / 2, 0.025);
          q.setFromAxisAngle(up, p.yawDeg * DEG); s.set(p.sx, p.sy, p.sz);
          const matrix = new THREE.Matrix4().compose(toRenderer(p.x,p.y,p.z),q,s);
          if (light) {
            const uv = geo.getAttribute("uv"), position = geo.getAttribute("position");
            const tint = light === "warm" ? new THREE.Color(1.08, 0.89, 0.69) : new THREE.Color(0.68, 0.81, 0.99);
            const colours: number[] = [];
            for (let i = 0; i < uv.count; i++) {
              const u = uv.getX(i), v = uv.getY(i);
              // Fold the edges toward the shop frame and shade the returns around the display.
              const edge = Math.min(u, 1 - u, v, 1 - v);
              const reveal = clamp(1 - edge * 8, 0, 1);
              const fill = openingCell === undefined
                ? 0.36 + 0.64 * (1 - reveal) * (1 - 0.75 * Math.abs(v - 0.62))
                : 1 - 0.24 * reveal;
              position.setZ(i, 0.025 + 0.062 * reveal);
              colours.push(tint.r * fill, tint.g * fill, tint.b * fill);
              // Crop the painted strip from these cards so the lamp below is the visible source.
              if (openingCell === undefined) uv.setY(i, v * 0.88);
            }
            geo.setAttribute("color", new THREE.Float32BufferAttribute(colours, 3));
            if (light === "warm" && openingCell === undefined && k === 0) {
              const face = new THREE.PlaneGeometry(0.47, 0.055);
              face.rotateX(Math.PI / 10);
              face.translate(-0.31, top - 0.14, 0.077);
              face.applyMatrix4(matrix);
              const lamp = new THREE.MeshBasicMaterial({ color: new THREE.Color("#ffe0b5").multiplyScalar(2.2), toneMapped: false });
              markPostFxEmitter(lamp);
              displayLamp = new THREE.Mesh(face, lamp);
              displayLamp.name = "kit_shop_display_lamp";
              displayLamp.userData = { gteki_role: "kit_shop" };
              owned.push(face, lamp);
            }
          }
          mapCell(geo, index);
          parts.push({ geometry: geo, material, matrix });
          const poster = boardDisplays.indexOf(display);
          if (openingCell !== undefined && poster >= 0) {
            const paper = new THREE.PlaneGeometry(0.38, 0.47);
            paper.translate(k === 0 ? -0.68 : 0.68, 1.06, 0.153);
            mapCell(paper, posterStart + poster);
            parts.push({ geometry: paper, material, matrix });
          }

          // Casework in front of the recessed interiors. Preserve door clearances,
          // batch with the cards and keep the warm strip lights off the glass plane.
          if (host.previewNext && (stall !== undefined || openingCell !== undefined) && pieces[p.piece]!.use === SHOP_USE.glazing) {
            const trim = (w: number, height: number, d: number, x: number, y: number, z: number, color: string) => {
              const geometry = new THREE.BoxGeometry(w, height, d);
              geometry.translate(x, y, z);
              const uv = geometry.getAttribute("uv"), normals = geometry.getAttribute("normal");
              const tint = new THREE.Color(color), colours: number[] = [];
              for (let i = 0; i < normals.count; i++) {
                uv.setXY(i, 4 / canvas.width, 1 - 4 / canvas.height);
                const shade = 0.69 + normals.getY(i) * 0.31 + normals.getZ(i) * 0.18;
                colours.push(tint.r * shade, tint.g * shade, tint.b * shade);
              }
              geometry.setAttribute("color", new THREE.Float32BufferAttribute(colours, 3));
              parts.push({ geometry, material, matrix });
            };
            const width = right - left, wood = stall === undefined ? "#79523c" : "#3e4543";
            trim(width, 0.108, 0.19, 0, top - 0.055, 0.104, wood);
            trim(width - 0.1, 0.026, 0.132, 0, top - 0.122, 0.124, "#fff2cf");
            for (const x of [left + 0.02, right - 0.02]) {
              trim(0.04, top - bottom, 0.128, x, (bottom + top) / 2, 0.115, "#423b33");
              trim(0.012, top - bottom, 0.014, x, (bottom + top) / 2, 0.182, "#cba474");
            }
            trim(width, 0.074, 0.21, 0, bottom + 0.04, 0.123, wood);
            if (openingCell !== undefined && display !== "fashion") {
              for (const row of [170, 273, 376]) {
                const y = top - (top - bottom) * (row + 5) / 512;
                trim(width - 0.18, 0.034, 0.111, 0, y, 0.091, "#be8e62");
                trim(width - 0.21, 0.012, 0.087, 0, y - 0.021, 0.098, "#ffe6ad");
                if (!low) for (const x of [-0.34, 0.34]) {
                  trim(0.118, 0.061, 0.018, x, y + 0.036, 0.145, "#fff4d6");
                  trim(0.081, 0.009, 0.006, x, y + 0.037, 0.155, wood);
                }
              }
            }
          }
          if (stall === undefined) continue;
          const origin = toRenderer(p.x, p.y, p.z);
          const propMatrix = new THREE.Matrix4().compose(origin, q, new THREE.Vector3(1, 1, 1));
          propMatrix.multiply(new THREE.Matrix4().makeTranslation(0.14, 0.01, 0.39));
          const solid = (geometry: THREE_NS.BufferGeometry, x: number, y: number, z: number, color: string) => {
            geometry.translate(x, y, z);
            mapCell(geometry, stallStart + 9);
            const tint = new THREE.Color(color), colours: number[] = [];
            const normals = geometry.getAttribute("normal");
            for (let i = 0; i < normals.count; i++) {
              const shade = 0.74 + 0.18 * normals.getY(i) + 0.08 * normals.getZ(i);
              colours.push(tint.r * shade, tint.g * shade, tint.b * shade);
            }
            geometry.setAttribute("color", new THREE.Float32BufferAttribute(colours, 3));
            parts.push({ geometry, material, matrix: propMatrix });
          };
          if (stall === 1 || stall === 4) {
            const [width, height, lean] = stall === 1 ? [0.31, 0.68, 0.18] : [0.40, 0.51, 0.25];
            for (const angle of [-lean, lean]) {
              const face = new THREE.PlaneGeometry(width, height);
              face.rotateX(angle);
              face.translate(0, height / 2 * Math.cos(angle), -height / 2 * Math.sin(angle));
              mapCell(face, stallStart + (stall === 1 ? 6 : 7));
              parts.push({ geometry: face, material, matrix: propMatrix });
            }
            openingBoards++;
          } else if (stall === 2) {
            solid(new THREE.CylinderGeometry(0.15, 0.105, 0.29, 10), 0, 0.145, 0, "#a67b60");
            for (const [x, y, z] of [[0.08, 0.42, 0.04], [-0.06, 0.49, 0], [0, 0.41, -0.07]] as const) {
              const leaves = new THREE.SphereGeometry(1, 8, 6).scale(0.09, 0.20, 0.09);
              solid(leaves.rotateZ(x * -5), x, y, z, y > 0.45 ? "#39664a" : "#608459");
            }
          } else if (stall === 3) {
            for (const x of [-0.18, 0.18]) solid(new THREE.BoxGeometry(0.045, 0.43, 0.23), x, 0.215, 0, "#493c34");
            for (const y of [0.18, 0.40]) {
              solid(new THREE.BoxGeometry(0.41, 0.04, 0.27), 0, y, 0, "#966444");
              for (const x of [-0.11, 0.11]) solid(new THREE.BoxGeometry(0.16, 0.07, 0.17), x, y + 0.05, 0, "#d6bb8e");
            }
          } else if (stall === 5) {
            solid(new THREE.CylinderGeometry(0.22, 0.15, 0.19, 12), 0, 0.095, 0, "#bc8560");
            solid(new THREE.TorusGeometry(0.20, 0.02, 5, 16).rotateX(Math.PI / 2), 0, 0.19, 0, "#d3a576");
            for (const [i, x] of [-0.13, -0.045, 0.05, 0.14].entries()) {
              const color = i % 2 ? "#b34e46" : "#e29c47";
              solid(new THREE.SphereGeometry(0.06, 8, 6), x, 0.215, i % 2 ? 0.04 : -0.03, color);
              solid(new THREE.SphereGeometry(0.06, 8, 6), x, 0.215, i % 2 ? -0.06 : 0.07, color);
            }
          } else {
            solid(new THREE.BoxGeometry(0.40, 0.19, 0.24), 0, 0.095, 0, "#ab8656");
            solid(new THREE.BoxGeometry(0.41, 0.035, 0.25), 0, 0.17, 0, "#725235");
            for (const x of [-0.11, 0, 0.11]) {
              solid(new THREE.CylinderGeometry(0.047, 0.038, 0.12, 8), x, 0.24, 0, "#b99870");
              solid(new THREE.CylinderGeometry(0.05, 0.05, 0.015, 8), x, 0.30, 0, "#f0dab3");
            }
          }
        }
        if (opening) {
          // The concourse-facing return beside the west end of the opening row faces +X.
          const poster = new THREE.PlaneGeometry(2.28, 1.70);
          poster.rotateY(Math.PI / 2);
          mapCell(poster, stallStart + 8);
          const centre = toRenderer(78.79, 108.71, 29.61);
          parts.push({ geometry: poster, material, matrix: new THREE.Matrix4().makeTranslation(centre.x, centre.y, centre.z) });
        }
        for (const board of boards) for (const angle of [-12, 12]) {
          const geo = new THREE.PlaneGeometry(0.5, 0.9);
          mapCell(geo, (windowCells.has(board.shop) ? posterStart : 20) + boardDisplays.indexOf(board.display));
          const rotation = new THREE.Quaternion().setFromAxisAngle(up, board.yawDeg * DEG).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1,0,0), angle * DEG));
          const normal = (board.yawDeg - 90) * DEG, offset = -Math.sin(angle * DEG) * 0.45;
          parts.push({ geometry: geo, material, matrix: new THREE.Matrix4().compose(toRenderer(board.x + Math.cos(normal) * offset,board.y + Math.sin(normal) * offset,board.z + 0.45 * Math.cos(12 * DEG)), rotation, new THREE.Vector3(1,1,1)) });
        }
        const merged = mergeByMaterial(THREE, parts);
        if (merged.length) {
          const geo = merged[0]!.geometry;
          if (vertexColors) {
            const colours = parts.flatMap(({ geometry }) => {
              const colour = geometry.getAttribute("color");
              return colour ? Array.from(colour.array) : new Array<number>(geometry.getAttribute("position").count * 3).fill(1);
            });
            geo.setAttribute("color", new THREE.Float32BufferAttribute(colours, 3));
          }
          const mesh = new THREE.Mesh(geo, material);
          owned.push(geo); mesh.name = "kit_shop_interiors"; mesh.userData = { gteki_role: "kit_shop" }; group.add(mesh);
          stats.interiorDrawCalls = 1; stats.interiorTriangles = triOf(geo); stats.aBoards = boards.length + openingBoards;
        }
        for (const part of parts) part.geometry.dispose();
        const spillCanvas = document.createElement("canvas"); spillCanvas.width = 2; spillCanvas.height = 64;
        const sg = spillCanvas.getContext("2d", { willReadFrequently: true })!; const gradient = sg.createLinearGradient(0,0,0,64); gradient.addColorStop(0,"rgba(255,255,255,0.35)"); gradient.addColorStop(1,"rgba(255,255,255,0)"); sg.fillStyle = gradient; sg.fillRect(0,0,2,64);
        const st = new THREE.CanvasTexture(spillCanvas); const sm = new THREE.MeshBasicMaterial({ map: st, vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, side: THREE.DoubleSide, forceSinglePass: low }); owned.push(st,sm);
        const colourSize = litBays ? 4 : 3;
        if (litBays) {
          // Keep the existing additive pass. Negative vertex alpha identifies the pools that add RGB only,
          // leaving the HDR alpha coverage for the opaque lamp rather than marking the floor as an emitter.
          sm.blending = THREE.CustomBlending;
          sm.blendSrc = THREE.OneFactor;
          sm.blendDst = THREE.OneFactor;
          sm.onBeforeCompile = (shader) => {
            shader.fragmentShader = shader.fragmentShader.replace("#include <dithering_fragment>", `
              #include <dithering_fragment>
              gl_FragColor.rgb *= abs(gl_FragColor.a);
              if (vColor.a < 0.0) gl_FragColor.a = 0.0;
            `);
          };
        }
        const spillParts: { geometry: THREE_NS.BufferGeometry; material: THREE_NS.Material; matrix: THREE_NS.Matrix4 }[] = [];
        for (const polygon of new Set(placements.map((p) => p.polygon))) {
          const row = rowOf(openings, polygon)!; const p = placements.find((p) => p.polygon === polygon)!; const display = shops.find((shop) => shop.id === p.shop)!.display;
          const light = bayLight(p.shop);
          const depth = windowCells.has(p.shop) ? 1.65 : light === "warm" ? 0.95 : light === "cool" ? 0.74 : 1.4;
          const geo = new THREE.PlaneGeometry(row.width * (light ? 0.88 : 1), depth, light ? 12 : 1, light ? 4 : 1);
          const colour = new THREE.Color(light === "warm" ? "#ffd59b" : light === "cool" || display === "pharmacy" || display === "department" ? "#e7f3ff" : "#ffe0af");
          const uv = geo.getAttribute("uv"), colours: number[] = [];
          for (let i = 0; i < uv.count; i++) {
            colours.push(colour.r, colour.g, colour.b);
            if (litBays) {
              const strength = light === "warm" ? 0.64 : 0.38;
              const edge = Math.max(0, 1 - (2 * uv.getX(i) - 1) ** 2) ** 2;
              colours.push(light ? -strength * edge * (0.65 + 0.35 * uv.getY(i)) : 1);
            }
          }
          geo.setAttribute("color", new THREE.Float32BufferAttribute(colours, colourSize));
          const normal = row.normal_deg * DEG; const centre = toRenderer(row.centre[0]+Math.cos(normal)*depth/2,row.centre[1]+Math.sin(normal)*depth/2,row.base_z+0.01);
          const rotation = new THREE.Quaternion().setFromAxisAngle(up,p.yawDeg*DEG).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1,0,0),-Math.PI/2));
          spillParts.push({ geometry: geo, material: sm, matrix: new THREE.Matrix4().compose(centre,rotation,new THREE.Vector3(1,1,1)) });
        }
        const spill = mergeByMaterial(THREE,spillParts);
        if (spill.length) {
          const colors = new Float32Array(spillParts.flatMap((part) => Array.from((part.geometry.getAttribute("color") as THREE_NS.BufferAttribute).array)));
          spill[0]!.geometry.setAttribute("color", new THREE.BufferAttribute(colors, colourSize));
        }
        for (const part of spillParts) part.geometry.dispose();
        if (spill.length) { const geo=spill[0]!.geometry; const mesh=new THREE.Mesh(geo,sm); owned.push(geo); mesh.name="kit_shop_spill"; mesh.userData={ gteki_role: "kit_shop" }; group.add(mesh); stats.spillDrawCalls=1; }
      }

      if (signs.length || directories.length) {
        // One unlit atlas face batch: every sign quad lit from within, one draw call.
        const { canvas, slots } = paintSignAtlas([...signs, ...blades, ...directories], low ? 128 : SIGN_PX_PER_M / 2, signs.length, signs.length + blades.length, shops);
        const texture = new THREE.CanvasTexture(canvas);
        texture.colorSpace = THREE.SRGBColorSpace;
        const material = new THREE.MeshBasicMaterial({ map: texture, toneMapped: false });
        owned.push(texture, material);
        // Single-sided: a blade sign gets a second quad turned 180° so its text reads unmirrored from both ways.
        const parts = [...signs, ...blades, ...directories].flatMap((sign, i) => {
          const slot = slots[i]!;
          const geo = new THREE.PlaneGeometry(sign.width, sign.height);
          // Map the plane's 0..1 UVs onto this sign's atlas rectangle (CanvasTexture flips Y).
          const u0 = slot.x / canvas.width, u1 = (slot.x + slot.w) / canvas.width;
          const vTop = 1 - slot.y / canvas.height, vBot = 1 - (slot.y + slot.h) / canvas.height;
          const uv = geo.getAttribute("uv") as THREE_NS.BufferAttribute;
          for (let k = 0; k < uv.count; k++) uv.setXY(k, u0 + uv.getX(k) * (u1 - u0), vBot + uv.getY(k) * (vTop - vBot));
          const centre = toRenderer(sign.x, sign.y, sign.z);
          return (i >= signs.length ? [0, 180] : [0]).map((turn, j) => {
            q.setFromAxisAngle(up, (sign.yawDeg + turn) * DEG);
            const matrix = new THREE.Matrix4().compose(centre, q, new THREE.Vector3(1, 1, 1));
            return { geometry: j ? geo.clone() : geo, material, matrix };
          });
        });
        const merged = mergeByMaterial(THREE, parts);
        for (const p of parts) p.geometry.dispose(); // mergeByMaterial copies the vertices
        if (merged.length) {
          const mesh = new THREE.Mesh(merged[0]!.geometry, material);
          owned.push(merged[0]!.geometry);
          mesh.name = "kit_shop_signs";
          mesh.userData = { gteki_role: "kit_shop_sign" };
          group.add(mesh);
          stats.signs = signs.length;
          stats.bladeSigns = blades.length;
          stats.directoryBoards = directories.length;
          stats.signDrawCalls = 1;
          stats.signTriangles = triOf(merged[0]!.geometry);
        }
      }
      if (low && placements.length) {
        // All opaque phone geometry shares one unlit atlas. Glass palette pixels below the alpha cutoff
        // reveal the interior cards instead of requiring a transparent piece-material draw.
        const meshes = group.children.filter((o) => o.name !== "kit_shop_spill") as THREE_NS.Mesh<THREE_NS.BufferGeometry, THREE_NS.MeshBasicMaterial>[];
        const sources = [...new Set(meshes.map((mesh) => mesh.material.map))];
        const slots = new Map<THREE_NS.Texture | null, SignSlot>();
        let x = 0, y = 0, rowH = 0, width = 1;
        const ordered = sources.map((texture) => {
          const image = texture?.image as { width: number; height: number } | undefined;
          // Keep the generated sign/interior resolution; kit palettes need only 64 px per side.
          const scale = (texture as THREE_NS.CanvasTexture | null)?.isCanvasTexture ? 1 : Math.min(1, 64 / Math.max(image?.width ?? 1, image?.height ?? 1));
          return { texture, w: Math.max(1, Math.round((image?.width ?? 1) * scale)), h: Math.max(1, Math.round((image?.height ?? 1) * scale)) };
        }).sort((a, b) => b.h - a.h);
        for (const source of ordered) {
          if (x && x + source.w + 4 > 1536) { y += rowH; x = 0; rowH = 0; }
          slots.set(source.texture, { x: x + 2, y: y + 2, w: source.w, h: source.h });
          x += source.w + 4; rowH = Math.max(rowH, source.h + 4); width = Math.max(width, x);
        }
        const canvas = document.createElement("canvas"); canvas.width = width; canvas.height = y + rowH;
        const context = canvas.getContext("2d")!;
        for (const { texture } of ordered) {
          const slot = slots.get(texture)!;
          if (texture) context.drawImage(texture.image as CanvasImageSource, slot.x, slot.y, slot.w, slot.h);
          else { context.fillStyle = "#ffffff"; context.fillRect(slot.x, slot.y, slot.w, slot.h); }
        }
        const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace;
        // Tight NPOT atlas, no mip chain: avoids both wasted padding and distant-cell mip bleeding.
        texture.generateMipmaps = false; texture.minFilter = THREE.LinearFilter;
        const material = new THREE.MeshBasicMaterial({ map: texture, vertexColors: true, alphaTest: 0.5, toneMapped: false });
        const colours: number[] = [];
        const parts = meshes.map((mesh) => {
          const geometry = mesh.geometry.clone(), count = geometry.getAttribute("position").count;
          const source = mesh.material.map, slot = slots.get(source)!;
          const uv = geometry.getAttribute("uv") ?? new THREE.BufferAttribute(new Float32Array(count * 2), 2);
          const colour = geometry.getAttribute("color");
          for (let i = 0; i < count; i++) {
            const u = source ? uv.getX(i) : 0.5;
            const v = source ? (source.flipY ? 1 - uv.getY(i) : uv.getY(i)) : 0.5;
            uv.setXY(i, (slot.x + 0.5 + u * (slot.w - 1)) / canvas.width, 1 - (slot.y + 0.5 + v * (slot.h - 1)) / canvas.height);
            if (colour) colours.push(colour.getX(i), colour.getY(i), colour.getZ(i));
            else colours.push(mesh.material.color.r, mesh.material.color.g, mesh.material.color.b);
          }
          geometry.setAttribute("uv", uv);
          // Preserve two-sided pieces/interiors while keeping the sign text's paired faces unmirrored.
          if (mesh.material.side === THREE.DoubleSide) {
            const indices = geometry.index ? Array.from(geometry.index.array) : Array.from({ length: count }, (_, i) => i);
            const back: number[] = [];
            for (let i = 0; i < indices.length; i += 3) back.push(indices[i]!, indices[i + 2]!, indices[i + 1]!);
            geometry.setIndex([...indices, ...back]);
          }
          return { geometry, material, matrix: new THREE.Matrix4() };
        });
        const geometry = mergeByMaterial(THREE, parts)[0]!.geometry;
        geometry.setAttribute("color", new THREE.Float32BufferAttribute(colours, 3));
        for (const part of parts) part.geometry.dispose();
        const replaced = new Set<{ dispose(): void }>();
        for (const mesh of meshes) {
          group.remove(mesh); replaced.add(mesh.geometry); replaced.add(mesh.material);
          if (mesh.material.map) replaced.add(mesh.material.map);
        }
        for (const resource of replaced) {
          resource.dispose();
          const index = owned.indexOf(resource); if (index >= 0) owned.splice(index, 1);
        }
        const mesh = new THREE.Mesh(geometry, material); mesh.name = "kit_shop_opaque";
        mesh.userData = { gteki_role: "kit_shop" }; group.add(mesh); owned.push(geometry, material, texture);
        // Phone draw totals count the shared opaque batch once, with spill as the second draw.
        stats.drawCallsAllTiles = 1; stats.interiorDrawCalls = 0; stats.signDrawCalls = 0;
        stats.trianglesAllTiles = triOf(geometry); stats.trianglesWorstTile = stats.trianglesAllTiles;
      }
      if (displayLamp) {
        group.add(displayLamp);
        stats.drawCallsAllTiles++;
        stats.trianglesAllTiles += triOf(displayLamp.geometry);
        stats.trianglesWorstTile = stats.trianglesAllTiles;
      }
      return { group, stats };
    },
    dispose() {
      for (const o of owned) o.dispose();
      for (const { gltf } of assets.values()) {
        gltf.scene.traverse((o) => {
          const m = o as THREE_NS.Mesh;
          if (!m.isMesh) return;
          m.geometry.dispose();
          const mat = m.material as THREE_NS.MeshStandardMaterial;
          for (const t of [mat.map, mat.normalMap, mat.roughnessMap, mat.metalnessMap, mat.emissiveMap, mat.aoMap]) t?.dispose();
          mat.dispose();
        });
      }
    },
  };
}
