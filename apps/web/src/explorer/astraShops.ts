// Astra parity (2026-12-14 JST, #2204): the `?next=1` shop rows and counter strips of both stations' B1 in the
// rally's shopfront language (apps/web/src/yamanote/arcade.ts display()): a cased fascia in the shop's own colour
// over a dark soffit lip with a warm lit line under it, a slatted display counter with a lit lip, a stocked riser
// and goods by shop type, pendant task lights over it, and split curtains over the entrance of food shops.
// Look only: no text, no logo, no collider, nothing moves; the shop kit (stations/ikebukuro/scene/kit_shops.ts) and
// the counter strips (kit_shop_strip.ts) stay as built, and the dressing hangs on their own groups so it shows and
// hides with them. Everything stays within 0.4 m of the shopfront, inside the band the kit's own A-boards and stall
// props already use. One instanced draw per finish and shape for each dressed group.
import * as THREE from "three";
import type { KitManifest } from "../../../../stations/ikebukuro/scene/kit.ts";
import {
  FASCIA_BAND_M, SHOP_BACK_OFFSET_M, SHOP_USE, SIGN_HEIGHT_M, SIGN_MAX_WIDTH_M, SIGN_OFFSET_M, shopPieces, shopPlacements,
  type Opening, type Shop, type ShopPieceSpec, type ShopPlacement,
} from "../../../../stations/ikebukuro/scene/kit_shops.ts";
import { rallyFinish, type RallyFinish } from "./astraKit.ts";

/** The shop records a station's kit was built from, as the station scene composes them on `?next=1`. */
export interface ShopData {
  shops: readonly Shop[];
  openings: readonly Opening[];
  pieces: Readonly<Record<string, ShopPieceSpec>>;
}

type Bay = { box: THREE.Box3; matrixWorld: THREE.Matrix4 };

const DEG = Math.PI / 180;
/** Shop types that get a curtain over the entrance (the rally hangs noren over its food and tea shops). */
const FOOD = new Set(["cafe", "bakery", "deli", "sweets"]);
/** Displays the kit gives an opening-window poster (kit_shops.ts boardDisplays). */
const POSTER = FOOD;
/** The rally's stock palette (arcade.ts display()). */
const STOCK = [0xc2864a, 0xf3deb2, 0xe39b47, 0xad4e39, 0x6d966b, 0xc1b390, 0x353e57, 0x86a4a2];
const C = {
  lip: 0x3b322c, line: 0xffd9a0, body: 0x76523b, kick: 0x2c241f, slatA: 0xb38552, slatB: 0x916c42, top: 0xe1c7a4,
  counterLit: 0xffc371, riser: 0x5a4032, shelf: 0x422f26, shelfLit: 0xffbe6e, card: 0xfff6cc, rod: 0x2f2a27,
  shade: 0xc77c40, lamp: 0xffcc72, hem: 0xffd487, casing: 0x3b2f28,
};

const data = new Map<string, ShopData>();

/** Load the shop records the station scene built its `?next=1` kit from (the same modules it imports). */
export async function loadShopData(station: "shinjuku" | "ikebukuro"): Promise<void> {
  if (data.has(station)) return;
  if (station === "shinjuku") {
    const [{ shinjukuShopfronts }, kit] = await Promise.all([
      import("../../../../stations/shinjuku/scene/opening-shops.ts"),
      import("../../../../stations/shinjuku/scene/shop_kit.json"),
    ]);
    data.set(station, { ...shinjukuShopfronts(true), pieces: shopPieces(kit.default as unknown as KitManifest) });
    return;
  }
  const [{ openingShops }, placed, openings, kit] = await Promise.all([
    import("../../../../stations/ikebukuro/scene/opening-shops.ts"),
    import("../../../../stations/ikebukuro/scene/shop_placements.json"),
    import("../../../../stations/ikebukuro/scene/shop_openings.json"),
    import("../../../../stations/ikebukuro/scene/kit/kit.json"),
  ]);
  const retail = openingShops((placed.default as unknown as { shops: Shop[] }).shops, (openings.default as unknown as { openings: Opening[] }).openings);
  data.set(station, { ...retail, pieces: shopPieces(kit.default as unknown as KitManifest) });
}

export const shopData = (station: string): ShopData | undefined => data.get(station);

// ---------------------------------------------------------------------------------------------------------
// Instanced parts, in a local frame: x along the front, y up, z out of the wall.

type Part = { m: THREE.Matrix4; c: THREE.Color };
type Shape = "box" | "rod";

class Parts {
  readonly sets = new Map<`${Shape}:${RallyFinish}`, Part[]>();
  frame = new THREE.Matrix4();
  private readonly t = new THREE.Matrix4();
  private readonly p = new THREE.Vector3();
  private readonly s = new THREE.Vector3();
  private readonly q = new THREE.Quaternion();

  private push(shape: Shape, finish: RallyFinish, color: THREE.ColorRepresentation) {
    const key = `${shape}:${finish}` as const;
    let list = this.sets.get(key);
    if (!list) this.sets.set(key, list = []);
    list.push({ m: this.frame.clone().multiply(this.t.compose(this.p, this.q, this.s)), c: new THREE.Color(color) });
  }
  /** An axis-aligned box from its extents. */
  box(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, color: THREE.ColorRepresentation, finish: RallyFinish = "paint") {
    this.p.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    this.s.set(x1 - x0, y1 - y0, z1 - z0);
    this.push("box", finish, color);
  }
  /** An upright rod (jar, bun, bowl, bottle) standing on y0. */
  rod(x: number, z: number, y0: number, h: number, r: number, color: THREE.ColorRepresentation) {
    this.p.set(x, y0 + h / 2, z);
    this.s.set(r * 2, h, r * 2);
    this.push("rod", "paint", color);
  }
  get count() { let n = 0; for (const list of this.sets.values()) n += list.length; return n; }

  /** One instanced draw per shape and finish; look only, the skin leaves them alone. */
  build(name: string): THREE.InstancedMesh[] {
    return [...this.sets].map(([key, parts]) => {
      const [shape, finish] = key.split(":") as [Shape, RallyFinish];
      const geometry = shape === "box" ? new THREE.BoxGeometry() : new THREE.CylinderGeometry(0.5, 0.5, 1, 10);
      const mesh = new THREE.InstancedMesh(geometry, rallyFinish(finish, 0xffffff, { name: `${name}-${key}` }), parts.length);
      parts.forEach(({ m, c }, i) => { mesh.setMatrixAt(i, m); mesh.setColorAt(i, c); });
      mesh.computeBoundingSphere();
      mesh.name = `${name}:${key}`;
      mesh.userData.astraSkin = false;
      mesh.raycast = () => {};
      return mesh;
    });
  }
}

const angleGap = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
const yawOf = (m: THREE.Matrix4) => Math.atan2(m.elements[8]!, m.elements[0]!);

/** Pair each published bay with the placement it was built from (same order; bays whose piece failed are skipped). */
export function matchBays(bays: readonly Bay[], d: ShopData): Array<{ bay: Bay; p: ShopPlacement } | null> {
  const wanted = shopPlacements(d.shops, d.openings, d.pieces);
  let next = 0;
  return bays.map((bay) => {
    const yaw = yawOf(bay.matrixWorld);
    for (let k = next; k < wanted.length; k++) {
      const p = wanted[k]!, spec = d.pieces[p.piece]!;
      if (Math.abs(spec.bay_m * p.sx / 2 - bay.box.max.x) > 2e-3) continue;
      if (Math.abs((spec.glass_top_m + FASCIA_BAND_M) * p.sy - bay.box.max.y) > 2e-3) continue;
      if (angleGap(yaw, p.yawDeg * DEG) > 2e-3) continue;
      next = k + 1;
      return { bay, p };
    }
    return null;
  });
}

// ---------------------------------------------------------------------------------------------------------
// Shop rows (kit_shops.ts): one row per surveyed opening, bays side by side.

let seed = 1;
const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
const pick = <T>(list: readonly T[]) => list[Math.floor(rnd() * list.length)]!;

/** Goods for one shelf line from x0 to x1, standing on y, centred at depth z (the rally's stock by shop type). */
function stock(parts: Parts, display: string, x0: number, x1: number, y: number, z: number, depth: number) {
  const pitch = display === "books" ? 0.045 : display === "fashion" ? 0.24 : 0.15;
  const n = Math.max(1, Math.floor((x1 - x0) / pitch));
  for (let i = 0; i < n; i++) {
    const x = x0 + (i + 0.5) * (x1 - x0) / n;
    if (display === "cafe") {
      const h = 0.09 + rnd() * 0.04;
      parts.rod(x, z, y, h, 0.042, pick([0x5a3a26, 0x7a4a2c, 0x3d2a1e, 0xc2864a]));
      parts.rod(x, z, y + h, 0.016, 0.045, C.top);
    } else if (display === "bakery") {
      parts.box(x - 0.065, x + 0.065, y, y + 0.012, z - depth / 2, z + depth / 2, 0xc89a6a);
      parts.rod(x - 0.02, z - 0.01, y + 0.012, 0.045 + rnd() * 0.02, 0.05, pick([0xc8873e, 0xdfa85a, 0xb56d30, 0xe0b06a]));
    } else if (display === "deli") {
      parts.box(x - 0.065, x + 0.065, y, y + 0.045, z - depth / 2 + 0.01, z + depth / 2 - 0.01, 0x3a2a24);
      parts.box(x - 0.055, x + 0.055, y + 0.045, y + 0.055, z - depth / 2 + 0.02, z + depth / 2 - 0.02, pick([0xe39b47, 0x6d966b, 0xad4e39, 0xf3deb2]));
    } else if (display === "sweets") {
      if (i % 2) parts.rod(x, z, y, 0.05, 0.05, pick([0xefaeb7, 0xf7e5c7, 0xb7d0b0, 0xe29c47]));
      else parts.box(x - 0.05, x + 0.05, y, y + 0.06 + rnd() * 0.03, z - 0.045, z + 0.045, pick([0xefaeb7, 0xf7e5c7, 0xb7d0b0, 0xe5b4b1]));
    } else if (display === "books") {
      const h = 0.14 + rnd() * 0.08;
      parts.box(x - 0.017, x + 0.017, y, y + h, z - depth / 2 + 0.01, z + depth / 2 - 0.01, pick(STOCK));
    } else if (display === "fashion") {
      for (let k = 0, h = y; k < 2 + Math.floor(rnd() * 2); k++, h += 0.036) {
        parts.box(x - 0.095, x + 0.095, h, h + 0.034, z - depth / 2 + 0.01, z + depth / 2 - 0.01, pick([0xb99383, 0xe6d8c7, 0x8b9290, 0x6d5a8a, 0xc1b390]));
      }
    } else if (display === "pharmacy") {
      parts.rod(x - 0.035, z, y, 0.09 + rnd() * 0.05, 0.022, pick([0xf6f8f5, 0xa6c5ca, 0xe6b8ad]));
      parts.box(x + 0.005, x + 0.065, y, y + 0.08 + rnd() * 0.03, z - 0.03, z + 0.03, pick([0xf6f8f5, 0x86a4a2, 0xe5b4b1]));
    } else if (display === "homeware") {
      if (i % 2) parts.rod(x, z, y, 0.04, 0.062, pick([0xe8d8c0, 0xaeb5a4, 0xc1b390]));
      else parts.box(x - 0.055, x + 0.055, y, y + 0.1 + rnd() * 0.04, z - 0.05, z + 0.05, pick(STOCK));
    } else {
      const h = 0.07 + rnd() * 0.06;
      parts.box(x - 0.06, x + 0.06, y, y + h, z - 0.05, z + 0.05, pick([0xf8f5ef, 0xd8b6ae, 0xc1b390, 0x86a4a2]));
    }
  }
}

/** The rally counter (arcade.ts display(): slatted body, cream top, lit lip) with a stocked riser, between x0 and x1. */
function counter(parts: Parts, display: string, x0: number, x1: number) {
  const H = 0.86, back = 0.104, front = 0.35, w = x1 - x0;
  parts.box(x0 + 0.02, x1 - 0.02, 0.002, 0.07, back, front - 0.03, C.kick);
  parts.box(x0, x1, 0.07, H - 0.055, back, front, C.body);
  const slats = Math.max(3, Math.floor(w / 0.126));
  for (let i = 0; i < slats; i++) {
    const cx = x0 + (i + 0.5) * w / slats, half = w / slats / 2 - 0.012;
    parts.box(cx - half, cx + half, 0.1, H - 0.09, front, front + 0.016, i % 3 ? C.slatA : C.slatB);
  }
  parts.box(x0 - 0.025, x1 + 0.025, H - 0.055, H, back, front + 0.04, C.top);
  parts.box(x0, x1, H - 0.075, H - 0.055, front + 0.02, front + 0.034, C.counterLit, "lit");
  // A stepped riser at the back of the top: a second shelf of stock under its own lit lip.
  const riser = H + 0.15;
  parts.box(x0 + 0.02, x1 - 0.02, H, riser, back, back + 0.09, C.riser);
  parts.box(x0 + 0.01, x1 - 0.01, riser, riser + 0.02, back, back + 0.115, C.shelf);
  parts.box(x0 + 0.03, x1 - 0.03, riser - 0.016, riser - 0.004, back + 0.1, back + 0.112, C.shelfLit, "lit");
  stock(parts, display, x0 + 0.04, x1 - 0.04, H, (back + 0.1 + front + 0.02) / 2, 0.13);
  stock(parts, display, x0 + 0.05, x1 - 0.05, riser + 0.02, back + 0.055, 0.09);
  // Blank price cards on the front edge (no text).
  for (let x = x0 + 0.12; x < x1 - 0.08; x += 0.3) parts.box(x - 0.035, x + 0.035, H + 0.004, H + 0.044, front + 0.026, front + 0.032, C.card);
}

/** A pendant task light hung from the soffit lip over the counter. */
function pendant(parts: Parts, x: number, lipBottom: number) {
  const shadeTop = lipBottom - 0.26, z = 0.17;
  parts.box(x - 0.006, x + 0.006, shadeTop, lipBottom, z - 0.006, z + 0.006, C.rod, "alloy");
  parts.box(x - 0.085, x + 0.085, shadeTop - 0.09, shadeTop, z - 0.085, z + 0.085, C.shade, "alloy");
  parts.box(x - 0.07, x + 0.07, shadeTop - 0.102, shadeTop - 0.09, z - 0.07, z + 0.07, C.lamp, "lit");
}

/** Split curtains over the entrance, from x0 to x1, hanging from a dark rod under the soffit lip. */
function noren(parts: Parts, accent: THREE.Color, x0: number, x1: number, lipBottom: number) {
  const top = lipBottom - 0.014, bottom = top - 0.38, panels = 3, gap = 0.012, w = (x1 - x0 - gap * (panels - 1)) / panels;
  parts.box(x0 - 0.01, x1 + 0.01, top, lipBottom - 0.002, 0.104, 0.138, C.rod, "alloy");
  for (let i = 0; i < panels; i++) {
    const a = x0 + i * (w + gap);
    parts.box(a, a + w, bottom, top, 0.112, 0.13, accent);
    parts.box(a + 0.01, a + w - 0.01, bottom + 0.05, bottom + 0.064, 0.13, 0.136, C.hem);
  }
}

interface RowStats { rows: number; signs: number; counters: number; noren: number; pendants: number }

function dressRows(group: THREE.Object3D, d: ShopData, parts: Parts, stats: RowStats) {
  const bays = group.userData.shopBays as Bay[];
  const rows = new Map<string, Array<{ bay: Bay; p: ShopPlacement }>>();
  for (const hit of matchBays(bays, d)) {
    if (!hit) continue;
    const list = rows.get(hit.p.row) ?? [];
    list.push(hit);
    rows.set(hit.p.row, list);
  }
  // The sign sits on each shop's widest placed row (kit_shops.ts shopSigns()).
  const signRow = new Map<string, Opening>();
  for (const shop of d.shops) {
    for (const polygon of shop.openings) {
      const row = d.openings.find((o) => o.polygon_ids[0] === polygon);
      if (!row || !rows.has(row.opening_id)) continue;
      const best = signRow.get(shop.id);
      if (!best || row.width > best.width) signRow.set(shop.id, row);
    }
  }
  const centre = new THREE.Vector3(), at = new THREE.Vector3();
  for (const [rowId, list] of rows) {
    const { p } = list[0]!;
    const shop = d.shops.find((s) => s.id === p.shop)!, opening = d.openings.find((o) => o.opening_id === rowId)!;
    if (shop.display === "none" || shop.front === "shutter_half") continue;
    const spec = d.pieces[p.piece]!, sy = p.sy, glassTop = spec.glass_top_m * sy, lipBottom = glassTop - 0.034;
    const accent = new THREE.Color(shop.accent);
    const width = opening.width;
    centre.set(0, 0, 0);
    for (const { bay } of list) centre.add(at.setFromMatrixPosition(bay.matrixWorld));
    centre.divideScalar(list.length);
    parts.frame.makeRotationY(p.yawDeg * DEG).setPosition(centre);
    stats.rows++;

    // Soffit lip under the fascia with the rally's warm lit line beneath it (arcade.ts: 0xffdaa0 "lit").
    parts.box(-width / 2 + 0.01, width / 2 - 0.01, lipBottom, glassTop - 0.004, 0.004, 0.215, C.lip, "alloy");
    parts.box(-width / 2 + 0.06, width / 2 - 0.06, lipBottom - 0.012, lipBottom, 0.1, 0.2, C.line, "lit");

    // The fascia sign set in a casing of the shop's own colour, just outside the sign quad (its text stays clear).
    if (shop.sign.ja && signRow.get(shop.id) === opening) {
      const w = Math.min(SIGN_MAX_WIDTH_M, width) - 0.1, h = SIGN_HEIGHT_M * sy, y = (spec.glass_top_m + FASCIA_BAND_M / 2) * sy;
      const z = SIGN_OFFSET_M - SHOP_BACK_OFFSET_M, t = 0.024, casing = accent.clone().multiplyScalar(0.72);
      parts.box(-w / 2 - t, w / 2 + t, y + h / 2, y + h / 2 + t, z - 0.012, z + 0.026, casing);
      parts.box(-w / 2 - t, w / 2 + t, y - h / 2 - t, y - h / 2, z - 0.012, z + 0.026, casing);
      for (const s of [-1, 1]) parts.box(s < 0 ? -w / 2 - t : w / 2, s < 0 ? -w / 2 : w / 2 + t, y - h / 2 - t, y + h / 2 + t, z - 0.012, z + 0.026, casing);
      stats.signs++;
    }

    // Counters, pendants and curtains: placeholder shops only (real tenants keep their own doors), and not the
    // opening stalls, whose casework and props already stand in front of the glass.
    if (shop.kind === "real" || shop.openingStall !== undefined) continue;
    const order = new Map<Bay, number>(list.map(({ bay }, k) => [bay, k]));
    for (const { bay, p: placement } of list) {
      const k = order.get(bay)!, hb = bay.box.max.x;
      const door = d.pieces[placement.piece]!.use === SHOP_USE.door;
      parts.frame.copy(bay.matrixWorld);
      seed = 1 + k * 7919 + [...shop.id].reduce((n, ch) => (n * 31 + ch.charCodeAt(0)) >>> 0, 0);
      // The kit's opening-window poster sits at x = -0.68 on a row's first bay, +0.68 on the others: keep the counter off it.
      const posterSide = shop.openingWindow && POSTER.has(shop.display) ? (k === 0 ? -1 : 1) : 1;
      const [x0, x1] = !door ? [-hb + 0.14, hb - 0.14] : posterSide > 0 ? [-hb + 0.08, -0.02] : [0.02, hb - 0.08];
      counter(parts, shop.display, x0, x1);
      stats.counters++;
      const lamps = Math.max(2, Math.round((x1 - x0) / 0.7));
      for (let i = 0; i < lamps; i++) pendant(parts, x0 + (i + 0.5) * (x1 - x0) / lamps, lipBottom - 0.012);
      stats.pendants += lamps;
      if (door && FOOD.has(shop.display)) {
        const [a, b] = posterSide > 0 ? [0.04, hb - 0.07] : [-hb + 0.07, -0.04];
        noren(parts, accent, a, b, lipBottom - 0.012);
        stats.noren++;
      }
    }
  }
}

// ---------------------------------------------------------------------------------------------------------
// Counter strips (kit_shop_strip.ts): fascia planes at z = 0.184 in each strip's frame.

const STRIP_FASCIA_Z = 0.184;

/** Each counter's fascia rectangle in the strip frame, read from the strip's own geometry. */
export function stripFascias(mesh: THREE.Mesh, bays: readonly Bay[]): Array<{ l: number; r: number; b: number; t: number } | null> {
  const position = mesh.geometry.getAttribute("position");
  const v = new THREE.Vector3();
  const inverse = bays[0]!.matrixWorld.clone().invert();
  const verts: THREE.Vector3[] = [];
  for (let i = 0; i < position.count; i++) {
    v.fromBufferAttribute(position, i).applyMatrix4(inverse);
    if (Math.abs(v.z - STRIP_FASCIA_Z) < 8e-4 && v.y > 1.5) verts.push(v.clone());
  }
  return bays.map((bay) => {
    const mine = verts.filter((p) => p.x > bay.box.min.x - 0.005 && p.x < bay.box.max.x + 0.005);
    if (mine.length < 4) return null;
    const xs = mine.map((p) => p.x), ys = mine.map((p) => p.y);
    const f = { l: Math.min(...xs), r: Math.max(...xs), b: Math.min(...ys), t: Math.max(...ys) };
    return f.t - f.b > 0.1 && f.r - f.l > 0.3 ? f : null;
  });
}

function dressStrip(mesh: THREE.Mesh, parts: Parts): number {
  const bays = mesh.userData.shopBays as Bay[];
  let dressed = 0;
  stripFascias(mesh, bays).forEach((f, i) => {
    if (!f) return;
    parts.frame.copy(mesh.matrix).multiply(bays[i]!.matrixWorld);
    const { l, r, b, t } = f, z0 = STRIP_FASCIA_Z - 0.016, z1 = STRIP_FASCIA_Z + 0.02;
    // A cased lightbox around the painted fascia, and a shallow canopy under it with the lit line.
    parts.box(l - 0.012, r + 0.012, t, t + 0.022, z0, z1, C.casing);
    for (const s of [-1, 1]) parts.box(s < 0 ? l - 0.012 : r, s < 0 ? l : r + 0.012, b - 0.026, t + 0.022, z0, z1, C.casing);
    parts.box(l - 0.012, r + 0.012, b - 0.026, b, z0, 0.33, C.casing);
    parts.box(l + 0.04, r - 0.04, b - 0.038, b - 0.026, 0.2, 0.31, C.line, "lit");
    dressed++;
  });
  return dressed;
}

// ---------------------------------------------------------------------------------------------------------

/**
 * Dress every shop row group and counter strip under `root` not dressed yet (`userData.astraShops`): runs every
 * pass, since strips join with approach-loaded groups. Returns a restore that removes what this pass added.
 */
export function dressShops(root: THREE.Object3D, d: ShopData | undefined): (() => void) | null {
  if (!d) return null;
  const groups: THREE.Object3D[] = [], strips: THREE.Mesh[] = [];
  root.traverse((o) => {
    if (o.userData.astraShops || !Array.isArray(o.userData.shopBays) || !o.userData.shopBays.length) return;
    if (o.name === "ikebukuro_kit_shops") groups.push(o);
    else if (o.name === "kit_shop_strip" && o instanceof THREE.Mesh && o.parent) strips.push(o);
  });
  if (!groups.length && !strips.length) return null;
  const added: THREE.InstancedMesh[] = [], marked: THREE.Object3D[] = [];
  const stats: RowStats & { strips: number; fascias: number; instances: number; draws: number } = { rows: 0, signs: 0, counters: 0, noren: 0, pendants: 0, strips: 0, fascias: 0, instances: 0, draws: 0 };
  const attach = (parent: THREE.Object3D, parts: Parts, name: string) => {
    stats.instances += parts.count;
    for (const mesh of parts.build(name)) { parent.add(mesh); added.push(mesh); stats.draws++; }
  };
  for (const group of groups) {
    const parts = new Parts();
    dressRows(group, d, parts, stats);
    group.userData.astraShops = true;
    marked.push(group);
    attach(group, parts, "astra-shops");
  }
  // One batch per parent (the root, or the approach-gated West, South and ALPA groups), so it gates with them.
  const byParent = new Map<THREE.Object3D, THREE.Mesh[]>();
  for (const strip of strips) byParent.set(strip.parent!, [...(byParent.get(strip.parent!) ?? []), strip]);
  for (const [parent, list] of byParent) {
    const parts = new Parts();
    for (const strip of list) {
      strip.updateMatrix();
      stats.fascias += dressStrip(strip, parts);
      strip.userData.astraShops = true;
      marked.push(strip);
      stats.strips++;
    }
    attach(parent, parts, "astra-shop-strips");
  }
  const prior = root.userData.astraShops as typeof stats | undefined;
  root.userData.astraShops = prior ? Object.fromEntries(Object.entries(stats).map(([k, v]) => [k, v + (prior[k as keyof typeof stats] ?? 0)])) : stats;
  return () => {
    for (const mesh of added) {
      mesh.removeFromParent();
      mesh.geometry.dispose();
      (mesh.material as THREE.Material).dispose();
      mesh.dispose();
    }
    for (const o of marked) delete o.userData.astraShops;
    delete root.userData.astraShops;
  };
}
