// Astra parity (2026-12-14 JST, #2204): the `?next=1` shop rows and counter strips of both stations' B1 in the
// rally's shopfront language (apps/web/src/yamanote/arcade.ts display()): a cased fascia in the shop's own colour
// over a dark soffit lip with a warm lit line under it, a slatted display counter with a lit lip, a stocked riser
// and goods by shop type, pendant task lights over it, and split curtains over the entrance of food shops.
// Look only: no text, no logo, no collider, nothing moves; the shop kit (stations/ikebukuro/scene/kit_shops.ts) and
// the counter strips (kit_shop_strip.ts) stay as built, and the dressing hangs on their own groups so it shows and
// hides with them. Everything stays within 0.4 m of the shopfront, inside the band the kit's own A-boards and stall
// props already use. One instanced draw per finish and shape for each dressed group.
//
// Vitrines (2026-12-15 JST): each placeholder counter carries a glazed showcase instead of an open riser: a dark
// bronze lid with a warm lit reveal under its front edge, slim brushed-nickel mullions and shoe rails, a front and
// side panes in a clear glass with a controlled diagonal sheen and edge tint, a deck and a stepped rear shelf at two
// depths (so the goods slide against the glass and the kit's window card behind them), nickel price rails with
// blank cards on both tiers, and a warm light pool with a contact shade under each tier's goods. The glazed bays
// (window pieces) of placeholder and real shops get an inset reveal: dark returns from the kit glass forward to a
// nickel bezel, with a warm lit line hidden under the head return. Doors and the opening stalls' casework keep
// their own fronts.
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
  counterLit: 0xffc371, shelf: 0x422f26, card: 0xfff6cc, rod: 0x2f2a27,
  shade: 0xc77c40, lamp: 0xffcc72, hem: 0xffd487, casing: 0x3b2f28,
  // Vitrine and reveal: warm neutrals, brushed nickel, dark bronze; the lit reveal stays below a flat glow.
  nickel: 0xb8b3a8, bronze: 0x2f2925, deck: 0xe6d9c3, returnDark: 0x2a2623, reveal: 0xcfb089, pool: 0x8a6a44,
};
/** The kit glazing piece's visible glass (kit_shops.ts INTERIOR_RECTS, piece units: x, then y from the floor). */
const GLAZING_GLASS: readonly [number, number, number, number] = [-1.17, 1.17, 0.33, 2.13];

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
/** box/rod: rally finish; pane: vitrine glass (thin box); glow: a flat floor-up quad, warm pool or (black) contact shade. */
type Shape = "box" | "rod" | "pane" | "glow";

const instancedVertex = /* glsl */ `
  varying vec3 col, n, world, vLocal, nLocal;
  varying vec2 vUv;
  void main(){
    vec4 local = vec4(position,1.);
    vec3 nrm = normal;
    #ifdef USE_INSTANCING
      local = instanceMatrix*local;
      nrm = mat3(instanceMatrix)*nrm;
    #endif
    col = vec3(1.);
    #ifdef USE_INSTANCING_COLOR
      col = instanceColor;
    #endif
    vLocal = position; nLocal = normal; vUv = uv;
    vec4 wp = modelMatrix*local;
    world = wp.xyz;
    n = normalize(mat3(modelMatrix)*nrm);
    gl_Position = projectionMatrix*viewMatrix*wp;
  }`;

/**
 * Vitrine glass: nearly clear, a fresnel rise at grazing angles, one soft diagonal sheen and a thin second streak
 * across each pane (in the pane's own unit square, so every pane carries the same composed highlight), the soffit's
 * luminaire rows in the reflection, and a faint green polished edge. Never milky: 3.5 % veil face on.
 */
export function vitrineGlass(name: string): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    name, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    vertexShader: instancedVertex,
    fragmentShader: /* glsl */ `
      varying vec3 col, n, world, vLocal, nLocal;
      void main(){
        vec3 N = normalize(n); if (!gl_FrontFacing) N = -N;
        vec3 V = normalize(cameraPosition-world), R = reflect(-V,N);
        float f = pow(1.-abs(dot(V,N)),4.);
        vec3 a = abs(nLocal);
        vec2 q = a.x>.5 ? vLocal.zy : a.y>.5 ? vLocal.xz : vLocal.xy;
        float diag = q.x*.42+q.y;
        float sheen = exp(-pow((diag-.16)*7.,2.))*.5 + exp(-pow((diag+.2)*24.,2.))*.28;
        float rows = exp(-abs(R.y-.55)*16.)*(.6+.4*sin(R.x*40.+R.z*23.));
        float edge = smoothstep(.482,.5,max(abs(q.x),abs(q.y)));
        vec3 c = mix(vec3(1.,.975,.935)*(.72+.28*max(rows,0.)), vec3(.56,.68,.62), edge);
        float alpha = .035+.3*f+.13*sheen+.16*max(rows,0.)+.4*edge;
        gl_FragColor = vec4(c, clamp(alpha,0.,.72));
        #include <colorspace_fragment>
      }`,
  });
}

/**
 * Pools and contact shades in one premultiplied draw (out = src + dst·(1 − a)): a coloured instance adds a warm
 * rounded pool, a black one darkens the deck under the goods line. Flat quads facing up, a hair over their surface.
 */
export function poolMaterial(name: string): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    name, transparent: true, depthWrite: false,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    vertexShader: instancedVertex,
    fragmentShader: /* glsl */ `
      varying vec3 col, n, world, vLocal, nLocal;
      varying vec2 vUv;
      void main(){
        vec2 q = abs(vUv*2.-1.);
        float r = pow(pow(q.x,6.)+pow(q.y,2.),.5);
        float f = 1.-smoothstep(0.,1.,r); f *= f;
        bool shade = col.r+col.g+col.b < .02;
        gl_FragColor = shade ? vec4(0.,0.,0.,.5*f) : vec4(col*f, 0.);
      }`,
  });
}

/** Instanced look-only parts in a local frame (`frame`), built as one draw per shape and finish. */
export class Parts {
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
  /** A vitrine pane: a thin box of glass from its extents. */
  pane(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number) {
    this.p.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    this.s.set(x1 - x0, y1 - y0, z1 - z0);
    this.push("pane", "glass", 0xffffff);
  }
  /** A level pool (warm colour) or contact shade (black) on the surface at y, over x0…x1 and z0…z1. */
  glow(x0: number, x1: number, y: number, z0: number, z1: number, color: THREE.ColorRepresentation) {
    this.p.set((x0 + x1) / 2, y, (z0 + z1) / 2);
    this.s.set(x1 - x0, 1, z1 - z0);
    this.push("glow", "lit", color);
  }
  get count() { let n = 0; for (const list of this.sets.values()) n += list.length; return n; }

  /** One instanced draw per shape and finish; look only, the skin leaves them alone. */
  build(name: string): THREE.InstancedMesh[] {
    // Opaque first, then glass, then the pools (drawn over the decks, under nothing that writes depth after them).
    const order: Shape[] = ["box", "rod", "glow", "pane"];
    return [...this.sets].sort(([a], [b]) => order.indexOf(a.split(":")[0] as Shape) - order.indexOf(b.split(":")[0] as Shape)).map(([key, parts]) => {
      const [shape, finish] = key.split(":") as [Shape, RallyFinish];
      const geometry = shape === "box" || shape === "pane" ? new THREE.BoxGeometry()
        : shape === "glow" ? new THREE.PlaneGeometry().rotateX(-Math.PI / 2) : new THREE.CylinderGeometry(0.5, 0.5, 1, 10);
      const material = shape === "pane" ? vitrineGlass(`${name}-${key}`) : shape === "glow" ? poolMaterial(`${name}-${key}`)
        : rallyFinish(finish, 0xffffff, { name: `${name}-${key}` });
      const mesh = new THREE.InstancedMesh(geometry, material, parts.length);
      if (shape === "glow") mesh.renderOrder = 1;
      if (shape === "pane") mesh.renderOrder = 2;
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
      const spine = z + depth / 2 - .01;
      parts.box(x - .017, x + .017, y, y + h, z - depth / 2 + .01, spine, pick(STOCK));
      parts.box(x - .012, x + .012, y+h-.043, y+h-.017, spine, spine+.0015, C.top);
      parts.box(x - .017, x + .017, y+.018, y+.028, spine, spine+.002, i%3 ? C.top : C.bronze);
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
  vitrine(parts, display, x0 + 0.02, x1 - 0.02, H);
}

/** Vitrine depths in the bay frame (z out of the wall): the case stands on the counter top, inside the 0.4 m band. */
export const VITRINE = { back: 0.112, front: 0.366, height: 0.44, shelf: 0.17, lidDepth: 0.13 } as const;

/**
 * A glazed showcase on the counter from x0 to x1, standing on y: a deck and a stepped rear shelf of goods at two
 * depths, nickel price rails with blank cards, warm pools with a contact shade under each goods line, a dark bronze
 * lid over the back with a warm lit reveal under its front edge, front and side panes and slim nickel mullions.
 */
function vitrine(parts: Parts, display: string, x0: number, x1: number, y: number) {
  const { back: zb, front: zf, height, shelf, lidDepth } = VITRINE;
  const top = y + height, deck = y + 0.008, shelfY = y + shelf, w = x1 - x0;
  // Deck, rear shelf on its nickel posts, bronze lid with the lit reveal under its front edge.
  parts.box(x0 + 0.006, x1 - 0.006, y, deck, zb, zf - 0.006, C.deck);
  parts.box(x0 + 0.012, x1 - 0.012, shelfY - 0.012, shelfY, zb + 0.004, zb + 0.115, C.shelf);
  parts.box(x0, x1, top - 0.02, top, zb, zb + lidDepth, C.bronze);
  parts.box(x0 + 0.03, x1 - 0.03, top - 0.026, top - 0.02, zb + lidDepth - 0.026, zb + lidDepth - 0.006, C.reveal, "lit");
  // Glass: the front, both ends and the top in front of the lid; nickel shoe and head rails, corner and mid mullions.
  parts.pane(x0 + 0.01, x1 - 0.01, deck, top - 0.012, zf - 0.006, zf - 0.002);
  for (const x of [x0 + 0.002, x1 - 0.006]) parts.pane(x, x + 0.004, deck, top - 0.004, zb + 0.012, zf - 0.012);
  parts.pane(x0 + 0.01, x1 - 0.01, top - 0.006, top - 0.002, zb + lidDepth, zf - 0.012);
  parts.box(x0, x1, y, deck + 0.012, zf - 0.014, zf, C.nickel, "alloy");
  parts.box(x0, x1, top - 0.012, top, zf - 0.012, zf, C.nickel, "alloy");
  const bays = Math.max(1, Math.ceil(w / 0.95));
  for (let k = 0; k <= bays; k++) {
    const x = x0 + (k * w) / bays, half = k === 0 || k === bays ? 0.006 : 0.004;
    const [a, b] = k === 0 ? [x0, x0 + 0.012] : k === bays ? [x1 - 0.012, x1] : [x - half, x + half];
    parts.box(a, b, deck, top - 0.012, zf - 0.012, zf, C.nickel, "alloy");
    if (k === 0 || k === bays) parts.box(a, b, y, top - 0.02, zb, zb + 0.012, C.nickel, "alloy");
  }
  // Goods: the deck line in front, the shelf line behind and above it (real parallax against the front pane).
  const deckZ = (zb + lidDepth + zf - 0.03) / 2;
  stock(parts, display, x0 + 0.05, x1 - 0.05, deck, deckZ, 0.1);
  stock(parts, display, x0 + 0.05, x1 - 0.05, shelfY, zb + 0.06, 0.08);
  // Price rails just behind the front pane and on the shelf edge, with blank cards (no text).
  parts.box(x0 + 0.02, x1 - 0.02, deck, deck + 0.022, zf - 0.03, zf - 0.022, C.nickel, "alloy");
  parts.box(x0 + 0.02, x1 - 0.02, shelfY - 0.032, shelfY - 0.01, zb + 0.115, zb + 0.122, C.nickel, "alloy");
  for (let x = x0 + 0.1; x < x1 - 0.06; x += 0.24) {
    parts.box(x - 0.03, x + 0.03, deck + 0.002, deck + 0.026, zf - 0.022, zf - 0.019, C.card);
    parts.box(x - 0.03, x + 0.03, shelfY - 0.03, shelfY - 0.008, zb + 0.122, zb + 0.125, C.card);
  }
  // Warm pools where the lid's reveal falls, contact shades under each goods line.
  parts.glow(x0 + 0.015, x1 - 0.015, deck + 0.0012, deckZ - 0.06, deckZ + 0.06, 0x000000);
  parts.glow(x0 + 0.015, x1 - 0.015, deck + 0.0016, zb + 0.06, zf - 0.008, C.pool);
  parts.glow(x0 + 0.02, x1 - 0.02, shelfY + 0.0012, zb + 0.02, zb + 0.1, 0x000000);
  parts.glow(x0 + 0.02, x1 - 0.02, shelfY + 0.0016, zb + 0.006, zb + 0.112, C.pool);
}

/**
 * The glazed bay's inset reveal (bay frame, half width hw, glass scale sy): dark returns from the kit glass forward to
 * a nickel bezel, a nickel sill return, and a warm lit line under the head return that grazes the glass. Stays in
 * front of the kit's glass (z ≥ 0.052) and behind the counter (z < 0.104).
 */
function reveal(parts: Parts, sx: number, sy: number) {
  const [l, r, b, t] = GLAZING_GLASS, x0 = l * sx, x1 = r * sx, y0 = b * sy, y1 = t * sy;
  const z0 = 0.052, z1 = 0.098, e = 0.012, bezel = 0.014;
  parts.box(x0, x1, y1 - e, y1, z0, z1, C.returnDark);
  parts.box(x0 + 0.02, x1 - 0.02, y1 - e - 0.006, y1 - e, z0 + 0.004, z1 - 0.008, C.reveal, "lit");
  for (const [a, c] of [[x0, x0 + e], [x1 - e, x1]] as const) parts.box(a, c, y0, y1 - e, z0, z1, C.returnDark);
  parts.box(x0 + e, x1 - e, y0, y0 + e, z0, z1, C.nickel, "alloy");
  parts.box(x0 - bezel, x1 + bezel, y1, y1 + bezel, z1 - 0.01, z1, C.nickel, "alloy");
  for (const [a, c] of [[x0 - bezel, x0], [x1, x1 + bezel]] as const) parts.box(a, c, y0 - bezel, y1 + bezel, z1 - 0.01, z1, C.nickel, "alloy");
  parts.box(x0 - bezel, x1 + bezel, y0 - bezel, y0, z1 - 0.01, z1, C.nickel, "alloy");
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

interface RowStats { rows: number; signs: number; counters: number; noren: number; pendants: number; vitrines: number; reveals: number }

function dressRows(group: THREE.Object3D, d: ShopData, parts: Parts, stats: RowStats) {
  const bays = group.userData.shopBays as Bay[];
  const removed: Set<Bay> | undefined = group.userData.cutShopBays;
  const rows = new Map<string, Array<{ bay: Bay; p: ShopPlacement }>>();
  for (const hit of matchBays(bays, d)) {
    if (!hit) continue;
    // A PLATEAU room can reuse one opening_id for every door or window.
    // Only the polygon identifies one physical row and its own shop.
    const list = rows.get(hit.p.polygon) ?? [];
    list.push(hit);
    rows.set(hit.p.polygon, list);
  }
  // The sign sits on each shop's widest placed row (kit_shops.ts shopSigns()).
  const signRow = new Map<string, Opening>();
  for (const shop of d.shops) {
    for (const polygon of shop.openings) {
      const row = d.openings.find((o) => o.polygon_ids[0] === polygon);
      if (!row || !rows.has(polygon)) continue;
      const best = signRow.get(shop.id);
      if (!best || row.width > best.width) signRow.set(shop.id, row);
    }
  }
  const centre = new THREE.Vector3(), at = new THREE.Vector3();
  for (const [polygon, list] of rows) {
    // Never bridge a missing bay with a continuous fascia or counter.
    if (removed && list.some(({ bay }) => removed.has(bay))) continue;
    const { p } = list[0]!;
    const shop = d.shops.find((s) => s.id === p.shop)!, opening = d.openings.find((o) => o.polygon_ids[0] === polygon)!;
    // Shuttered bays (kit_shops.ts `shutter`) stay closed: no lit lip, casing, counter, pendant or curtain.
    if (shop.display === "none" || shop.front === "shutter_half" || shop.shutter) continue;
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

    // Inset reveals on the glazed bays of placeholder and real shops; the opening stalls keep their own casework.
    if (shop.openingStall !== undefined) continue;
    for (const { bay, p: placement } of list) {
      if (d.pieces[placement.piece]!.use !== SHOP_USE.glazing) continue;
      parts.frame.copy(bay.matrixWorld);
      reveal(parts, placement.sx, placement.sy);
      stats.reveals++;
    }

    // Counters, pendants and curtains: placeholder shops only (real tenants keep their own doors).
    if (shop.kind === "real") continue;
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
      stats.vitrines++;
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

// The strip is one atlas draw, including the glass. Light it in the original
// shop frame so the downlight rake and woodwork follow every bend of the row.
function finishStrip(mesh: THREE.Mesh): (() => void) | null {
  const source = mesh.material;
  if (!(source instanceof THREE.MeshBasicMaterial) || !mesh.geometry.hasAttribute("uv1")) return null;
  const bay = (mesh.userData.shopBays as Bay[])[0]!;
  const material = source.clone();
  material.onBeforeCompile = shader => {
    shader.uniforms.shopFrame = { value: bay.matrixWorld.clone().invert() };
    const vary = "varying vec2 panel; varying vec3 shopP, shopN, shopV;";
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>
        ${vary}
        uniform mat4 shopFrame;
        #ifndef USE_UV1
          attribute vec2 uv1;
        #endif`)
      .replace("#include <project_vertex>", `#include <project_vertex>
        panel = uv1;
        shopP = (shopFrame*vec4(position,1.)).xyz;
        shopN = mat3(shopFrame)*normal;
        shopV = -mat3(shopFrame)*transpose(mat3(modelViewMatrix))*mvPosition.xyz;`);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>
        ${vary}`)
      .replace("#include <opaque_fragment>", `
        vec3 N = normalize(shopN), V = normalize(shopV);
        float h = shopP.y, x = shopP.x;
        float light = max(0.,dot(N,normalize(vec3(-.38, .85, .5))));
        float edge = pow(1.-clamp(dot(N,V),0.,1.),3.);
        float fw = max(fwidth(x),.001);
        float groove = abs(fract(x/.048)-.5);
        float cut = 1.-smoothstep(.035, .105+fw*10.,groove);
        float flutes = (.23*cos(x*130.9)-.5*cut)*(1.-smoothstep(.006,.03,fw));
        vec3 key = vec3(1.30,1.08,.83);
        vec3 stock = outgoingLight*(vec3(.43,.45,.49)+key*light*1.14);
        stock += (.04*edge+.12*pow(light,12.))*key;
        // A shaded plinth, fluted lacquer, champagne inlay and a continuous under-counter LED.
        if (panel.x >= 0. && abs(N.y)<.5) {
          float y = panel.y;
          float rim = min(panel.x,1.-panel.x);
          float cove = exp(-abs(y-.94)*22.);
          float bead = 1.-smoothstep(.004,.015,abs(y-.94));
          float brass = max(1.-smoothstep(.006,.013,abs(y-.055)),1.-smoothstep(.003,.009,abs(rim-.026)));
          stock *= (.54+.39*y+flutes)*(.52+.48*smoothstep(.0,.05,rim));
          stock = mix(stock,vec3(.5,.30,.135)*(.62+light+.6*edge),brass);
          stock += (cove*.25+bead*.83)*vec3(1.,.63,.26);
        } else if (h<.085) {
          stock *= .26;
        } else if (h>1.7 && N.z>.9) {
          stock = outgoingLight*(.94+.15*cos((h-1.97)*10.));
        } else if (diffuseColor.a < .95) {
          vec3 R = reflect(-V,N);
          float gleam = exp(-abs(R.y-.42)*25.)+.42*exp(-abs(R.y-.55)*58.);
          stock = mix(vec3(.55,.75,.81),key,gleam);
          diffuseColor.a = min(.62,.075+.29*edge+.29*gleam);
        } else {
          float glow = exp(-abs(h-1.62)*5.);
          stock *= vec3(.94,.91,.86)+glow*key*.55;
          stock *= .83+.17*smoothstep(.18,.38,shopP.z);
        }
        outgoingLight = stock;
        #include <opaque_fragment>`);
  };
  material.customProgramCacheKey = () => "astra-counter-joinery";
  mesh.material = material;
  return () => { mesh.material = source; material.dispose(); };
}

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
    // Bronze jambs with a slim lit return and a deep head reveal over each pair of cabinets.
    for (const x of [l + .012, r - .012]) {
      parts.box(x - .018, x + .018, .02, b - .026, .19, .365, C.bronze);
      parts.box(x - .007, x + .007, .13, b - .04, .365, .37, C.reveal, "lit");
    }
    parts.box(l, r, t - .009, t + .018, .205, .34, C.bronze);
    parts.box(l + .025, r - .025, t - .01, t, .315, .334, C.line, "lit");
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
  const restoreStrips: Array<() => void> = [];
  const stats: RowStats & { strips: number; fascias: number; instances: number; draws: number } = { rows: 0, signs: 0, counters: 0, noren: 0, pendants: 0, vitrines: 0, reveals: 0, strips: 0, fascias: 0, instances: 0, draws: 0 };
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
      const restore = finishStrip(strip);
      if (restore) restoreStrips.push(restore);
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
    for (const restore of restoreStrips) restore();
    for (const o of marked) delete o.userData.astraShops;
    delete root.userData.astraShops;
  };
}
