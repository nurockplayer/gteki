// Astra parity (2026-12-14 JST, #2204): department-store interiors (`?next=1`) in the Yamanote rally's look.
// The shared depato builder (stations/ikebukuro/scene/depato/interior.ts, used by every Shinjuku and Ikebukuro
// store) loads each floor's visuals on approach and drops them on leaving, so this dresser runs on every skin
// pass and dresses the floor meshes that joined since the last one, by the names the builder gives them:
// - shell: a warm timber soffit with dark battens and light falling off between the luminaire rows (rally
//   canopy, apps/web/src/yamanote/concourse.ts), ivory walls on a dark alloy skirt with the gold line and a calm
//   accent band (rally piers and walls);
// - the flat downlight discs and ceiling ribs give way to rows of cased luminaires (astraKit luminaires());
// - floor: honed stone tile with crisp pools under the luminaires (no mirror: its blur smeared into streaks);
// - counters and fascias in the rally arcade/market language: bodies in their tenant's fascia paint, brass posts
//   and kicks, cream tops, lit strips under each counter top and fascia (arcade.ts display(), market.ts stall()).
// Look only: tenant names, sign text, counter positions, floor geometry, walk and routing are untouched. Every
// change returns a restore, and `?skin=legacy` never runs the dresser.
import * as THREE from "three";
import { astraNoiseGLSL } from "./astraSkin.ts";
import { ink, poster } from "../../../../stations/shared/yamanote/graphics.ts";
import { FIXTURE_PITCH, LAMP_LENGTH, ROW_PITCH, ceilingIndex, luminaireGrid, luminaires, rallyFinish } from "./astraKit.ts";

/** What interior.ts publishes on `root.userData.astraDepato`. */
interface DepatoPlan {
  aisleX: number;
  stair: { x: number; from: number; to: number; width: number };
  levels: Array<{ level: string; y: number; clear: number; rooftop: boolean;
    colors: { accent: string; trim: string; band: string | null; counter: string }; categories: Array<string | null> }>;
  /** Directory stands with a bare back (interior.ts): centre on the floor plan and the yaw their face looks along. */
  directories?: Array<{ level: string; x: number; z: number; yaw: number }>;
}
type Level = DepatoPlan["levels"][number];

/** Rally palette (inventory §1; arcade.ts, market.ts); the brass is muted so thin posts read as fittings, not orange paint. */
/** The rally market's counter fronts (market.ts stall(): cedar slats). */
const CEDAR = 0x82472d;
/**
 * The mirror inset on a showcase's ivory back panel: pale cool glass. The counter finish draws this exact colour as
 * glass (a lighter top, a diagonal sheen, a dark bevel) so it reads as a mirror, not a blank board.
 */
const MIRROR = 0x8fa4aa;
const WALNUT = 0x5a3b2a, BRASS = 0x9c7a52, CREAM = 0xe1c7a4, IVORY = 0xd9d4c6, PAPER = 0xffce88, FRAME = 0x59443b;
/** The rally's night lamps (inventory §1: lamps 0xe3f5ff), bright enough to read as linear runs. */
const COOL_LAMP = new THREE.Color(0xe3f5ff).multiplyScalar(2.6);
/** Fascia text: the rally's cream ink on shop paint (arcade.ts fascia #fff6dd). */
const FASCIA_INK = 0xfff0c7;
/**
 * Fascia paints by tenant category, from the rally arcade's shop paints (arcade.ts brands): fictional, never a
 * tenant's own colour. Each category has a few tones that alternate by listing, so a long run is not one slab.
 */
const FASCIA: Array<[RegExp, number[]]> = [
  [/化粧|コスメ|美容|エステ|香水|フレグランス|beauty|cosmetic|fragrance/i, [0x314f67, 0x1b3c36, 0x332c39]],
  [/時計|宝飾|ジュエリー|アクセサリー|眼鏡|メガネ|アイウェア|watch|jewel|accessor/i, [0x173e54, 0x332c39]],
  [/食|菓子|スイーツ|パン|茶|珈琲|コーヒー|カフェ|レストラン|弁当|すし|そば|food|sweets|cafe|bakery|dining/i, [0xa1492f, 0x8a343b, 0x416546]],
];
const FASCIA_OTHER = [0x167479, 0x416546, 0x314f67];
function fasciaColor(level: Level, listing: number | undefined) {
  if (listing === undefined) return new THREE.Color(FASCIA_OTHER[0]);
  const category = level.categories[listing] ?? "";
  const tones = FASCIA.find(([test]) => test.test(category))?.[1] ?? FASCIA_OTHER;
  return new THREE.Color(tones[listing % tones.length]);
}
/** Lit instances carry a colour above 1: the counter finish draws them as lamps. */
const LIT = new THREE.Color(PAPER).multiplyScalar(2.1);
/**
 * A counter takes its tenant's fascia paint (a little deeper, so the body reads as painted timber under the
 * cream top) and a warm white lit strip with only a breath of that paint, so a long aisle reads bay by bay
 * while every strip stays the warm white of the ceiling pools. The strip is scaled so its brightest channel
 * sits just above 1 (a lamp to the counter finish): pushed further, every channel clips and navy or teal
 * strips print cold white.
 */
const counterBody = (paint: THREE.Color) => paint.clone().lerp(new THREE.Color(WALNUT), 0.25).multiplyScalar(0.9);
const WARM_STRIP = new THREE.Color(0xffe7be);
function counterStrip(paint: THREE.Color) {
  const hue = paint.clone().multiplyScalar(1 / Math.max(paint.r, paint.g, paint.b, 1e-3));
  const strip = WARM_STRIP.clone().lerp(hue, 0.15);
  // Keep it warm: red above green above blue, whatever the paint.
  strip.g = Math.min(strip.g, strip.r * 0.85);
  strip.b = Math.min(strip.b, strip.g * 0.68);
  return strip.multiplyScalar(1.1 / Math.max(strip.r, strip.g, strip.b));
}

const wrap = (a: number, period: number) => ((a % period) + period) % period;
/** A colour literal for GLSL in the working (linear) space. */
const lin = (hex: number) => { const c = new THREE.Color(hex); return `vec3(${c.r.toFixed(4)},${c.g.toFixed(4)},${c.b.toFixed(4)})`; };

/** Per store: the shared materials of its dressed floors. */
interface StoreLook { alongOffset: number; glass: THREE.ShaderMaterial; shell: THREE.ShaderMaterial; floor: THREE.ShaderMaterial; display: THREE.ShaderMaterial; flights: THREE.ShaderMaterial;
  frames: THREE.ShaderMaterial; rowOffset: number; cases: THREE.ShaderMaterial; posters: THREE.MeshBasicMaterial | null }

/** One dressed floor mesh: how to undo it, and what it added that must be released when the floor unloads. */
interface Dressed { mesh: THREE.Object3D; undo(): void; release(): void }

const looks = new WeakMap<THREE.Object3D, StoreLook>();
/** Per station root: what it has dressed, so passes on one root never release another root's additions. */
const liveByRoot = new WeakMap<THREE.Object3D, Set<Dressed>>();

function attached(o: THREE.Object3D, root: THREE.Object3D) {
  for (let p: THREE.Object3D | null = o; p; p = p.parent) if (p === root) return true;
  return false;
}

/** Dress the department-store floors that joined the station since the last pass; null when none did. */
export function dressDepato(root: THREE.Object3D, highQuality: boolean): (() => void) | null {
  // Floors that unloaded since the last pass: release what was added to them (mirror targets, fixture buffers).
  let live = liveByRoot.get(root);
  if (!live) { live = new Set(); liveByRoot.set(root, live); }
  for (const d of live) if (!attached(d.mesh, root)) { d.release(); live.delete(d); }
  const done: Dressed[] = [];
  for (const store of root.children) {
    const plan = store.userData.astraDepato as DepatoPlan | undefined;
    if (!plan || !store.name.startsWith("depato-interior:")) continue;
    let look = looks.get(store);
    if (!look) { look = storeLook(plan); looks.set(store, look); }
    const meshes: THREE.Mesh[] = [];
    store.traverse((o) => { if (o instanceof THREE.Mesh && !o.userData.astraDepato && /^retail-/.test(o.name)) meshes.push(o); });
    // The floor and shell first: the luminaire grid reads the dressed ceiling's level.
    const byLevel = new Map<string, THREE.Mesh[]>();
    for (const mesh of meshes) {
      const level = mesh.name.slice(mesh.name.lastIndexOf("-") + 1);
      (byLevel.get(level) ?? byLevel.set(level, []).get(level)!).push(mesh);
    }
    for (const [name, group] of byLevel) {
      const level = plan.levels.find((l) => l.level === name);
      if (!level) continue;
      for (const mesh of group) {
        const d = dressMesh(mesh, store, level, plan, look, highQuality);
        if (!d) continue;
        mesh.userData.astraDepato = true;
        done.push(d);
        live.add(d);
      }
    }
  }
  if (!done.length) return null;
  const mine = live;
  return () => {
    for (const d of done.reverse()) {
      if (!mine.delete(d)) continue;
      d.undo();
      d.release();
      delete d.mesh.userData.astraDepato;
    }
  };
}

function swap(mesh: THREE.Mesh, material: THREE.Material, extra?: () => void): Dressed {
  const original = mesh.material;
  mesh.material = material;
  return { mesh, undo: () => { mesh.material = original; extra?.(); }, release: () => {} };
}

function dressMesh(mesh: THREE.Mesh, store: THREE.Object3D, level: Level, plan: DepatoPlan, look: StoreLook,
  highQuality: boolean): Dressed | null {
  const kind = mesh.name.slice("retail-".length, mesh.name.lastIndexOf("-"));
  switch (kind) {
    case "shell": {
      const geometry = mesh.geometry;
      const count = geometry.attributes.position!.count;
      geometry.setAttribute("astraFloor", new THREE.BufferAttribute(new Float32Array(count).fill(level.y), 1));
      return swap(mesh, look.shell, () => geometry.deleteAttribute("astraFloor"));
    }
    case "floor":
      // Honed stone on every tier: the rally kit's blurred mirror printed blotchy streaks on this tile.
      return swap(mesh, look.floor);
    case "downlights": {
      // The discs give way to cased luminaires on the rally canopy's grid: rows along the aisle, one centred on
      // it, under the flat ceiling only. They hang in the floor's own group, so only the current floor draws them.
      const shell = store.getObjectByName(`retail-shell-${level.level}`) as THREE.Mesh | undefined;
      if (!shell) return null;
      const top = level.y + level.clear;
      const ceilingAt = ceilingIndex([shell], top - 0.05, top + 0.05);
      shell.geometry.computeBoundingBox();
      const box = shell.geometry.boundingBox!.clone().applyMatrix4(shell.matrixWorld);
      const spots = luminaireGrid(box, new THREE.Vector2(0, 1), ceilingAt, () => true, look.rowOffset, look.alongOffset);
      mesh.visible = false;
      if (!spots.length) return { mesh, undo: () => { mesh.visible = true; }, release: () => {} };
      const fixtures = highQuality ? luminaires(spots, `astra-depato-${level.level}`) : phoneLuminaires(spots, `astra-depato-${level.level}`);
      // The rally arcade's runs are cool white at night: recolour the kit's warm diffusers (the only colours above 1).
      const color = fixtures.geometry.getAttribute("color") as THREE.BufferAttribute;
      for (let i = 0; i < color.count; i++) if (color.getX(i) > 1) color.setXYZ(i, COOL_LAMP.r, COOL_LAMP.g, COOL_LAMP.b);
      mesh.parent!.add(fixtures);
      return { mesh, undo: () => { mesh.visible = true; fixtures.removeFromParent(); }, release: () => {
        fixtures.removeFromParent(); fixtures.geometry.dispose(); (fixtures.material as THREE.Material).dispose(); fixtures.dispose();
      } };
    }
    case "bays": {
      // Ceiling ribs would cut across the timber battens; ribs below the ceiling band (observatory screens) stay.
      mesh.geometry.computeBoundingBox();
      if (mesh.geometry.boundingBox!.min.y < level.y + level.clear - 0.5) return null;
      mesh.visible = false;
      return { mesh, undo: () => { mesh.visible = true; }, release: () => {} };
    }
    case "display": {
      if (!(mesh instanceof THREE.InstancedMesh)) return null;
      const d = dressDisplay(mesh, store, level, look, highQuality);
      const posters = wallPosters(mesh, store, level, look);
      if (!posters) return d;
      mesh.parent!.add(posters);
      return { mesh, undo: () => { d.undo(); posters.removeFromParent(); }, release: () => {
        d.release(); posters.removeFromParent();
        posters.traverse((o) => { if (o instanceof THREE.Mesh) o.geometry.dispose(); if (o instanceof THREE.InstancedMesh) o.dispose(); });
      } };
    }
    case "tenant-signs":
    case "tenant-end-signs":
      return dressSigns(mesh, store, level);
    case "leaves":
      return dressLeaves(mesh, level, look);
    case "frames": {
      const d = swap(mesh, look.frames);
      const restoreStands = clearDirectoryFaces(mesh, plan, level);
      const backs = directoryBacks(plan, level, look);
      if (backs) mesh.parent!.add(backs);
      return { mesh, undo: () => { d.undo(); restoreStands(); backs?.removeFromParent(); }, release: () => { backs?.removeFromParent(); backs?.geometry.dispose(); } };
    }
    case "escalators":
      return dressFlights(mesh, look);
    case "apron":
      // A street door's walk slab is left to the street's own wet paving; a door mat marks the threshold.
      return mesh.userData.outdoor ? doorMat(mesh) : null;
    default:
      return null;
  }
}

/**
 * The builder's warm tan escalator truss (#b49e7e, interior.ts) printed as a slanted timber slab under the paint
 * finish: the rally stair's alloy cladding (concourse.ts stairs, 0x5a6568) instead. Vertex colours, restored on undo.
 */
const TRUSS = new THREE.Color("#b49e7e"), TRUSS_ALLOY = new THREE.Color(0x5a6568);
function dressFlights(mesh: THREE.Mesh, look: StoreLook): Dressed {
  const d = swap(mesh, look.flights);
  const color = mesh.geometry.getAttribute("color") as THREE.BufferAttribute | undefined;
  if (!color) return d;
  const original = (color.array as Float32Array).slice();
  for (let i = 0; i < color.count; i++) {
    if (Math.abs(color.getX(i) - TRUSS.r) + Math.abs(color.getY(i) - TRUSS.g) + Math.abs(color.getZ(i) - TRUSS.b) < 0.01) {
      color.setXYZ(i, TRUSS_ALLOY.r, TRUSS_ALLOY.g, TRUSS_ALLOY.b);
    }
  }
  color.needsUpdate = true;
  return { mesh, undo: () => { d.undo(); (color.array as Float32Array).set(original); color.needsUpdate = true; }, release: () => {} };
}

/** A fascia board high on a counter (builder instance scale), which the dresser paints in its tenant's colour. */
const isFasciaBoard = (above: number, s: THREE.Vector3) =>
  above > 1.6 && s.y > 0.25 && s.y < 0.6 && Math.min(s.x, s.z) < 0.6 && Math.max(s.x, s.z) > 1;

/** The rally shop's timber back wall (arcade.ts display()). */
const SHOP_BACK = 0x785641;
/** The rally arcade's stock tints (arcade.ts display() palette), for garments and folded goods. */
const STOCK = [0xc2864a, 0xf3deb2, 0xe39b47, 0xad4e39, 0x6d966b, 0xc1b390, 0x353e57, 0x86a4a2];
type AddBox = (x: number, y: number, z: number, w: number, h: number, d: number, color: THREE.Color) => void;

/** A fashion bay's face-out garment (frontage-display.ts: 0.045 × 0.49 × 0.27 m, hung at 1.55 m in front of the back board). */
const isBayGarment = (above: number, s: THREE.Vector3) =>
  Math.abs(above - 1.55) < 0.02 && Math.abs(s.y - 0.49) < 0.01 && s.x < 0.06 && Math.abs(s.z - 0.27) < 0.01;

/**
 * Side-hung garments along the bay's rail (it runs along the garment's own z at 1.81 m), filling the half of the
 * rail the face-out garment hung on: the bay's tone and the rally stock tints in turn, at slightly varied lengths.
 */
function garmentRun(p: THREE.Vector3, q: THREE.Quaternion, tone: THREE.Color, index: number, highQuality: boolean, add: AddBox) {
  const count = highQuality ? 5 : 3, pitch = 0.5 / count;
  const along = new THREE.Vector3(0, 0, 1).applyQuaternion(q), out = new THREE.Vector3(1, 0, 0).applyQuaternion(q);
  for (let k = 0; k < count; k++) {
    const offset = (k - (count - 1) / 2) * pitch;
    // Lengths and depths step garment to garment, so a run seen end-on down the aisle shows each one's edge and hem.
    const length = 0.5 + 0.09 * ((k * 2 + index) % 3), depth = 0.26 + 0.04 * ((k + index) % 3);
    const color = (k + index) % 2 ? tone.clone() : new THREE.Color(STOCK[(k * 3 + index) % STOCK.length]!);
    const at = p.clone().addScaledVector(along, offset).addScaledVector(out, 0.01);
    add(at.x, p.y + 0.24 - length / 2, at.z, Math.abs(out.x) > 0.5 ? depth : pitch * 0.62, length, Math.abs(out.x) > 0.5 ? pitch * 0.62 : depth, color);
  }
}

/** A food counter's two legacy goods blocks (frontage-display.ts: 0.35 × 0.14 at 1.018 m, 0.40 × 0.24 at 1.07 m). */
const isFoodBlock = (above: number, s: THREE.Vector3) =>
  (Math.abs(above - 1.018) < 0.005 && Math.abs(s.x - 0.35) < 0.005 && Math.abs(s.y - 0.14) < 0.005) ||
  (Math.abs(above - 1.07) < 0.005 && Math.abs(s.x - 0.4) < 0.005 && Math.abs(s.y - 0.24) < 0.005);
/** A beauty island's legacy cosmetic box (frontage-display.ts "beauty": 0.22 × 0.14 × 0.23 at 0.95 m). */
const isCosmeticBox = (above: number, s: THREE.Vector3) =>
  Math.abs(above - 0.95) < 0.005 && Math.abs(s.x - 0.22) < 0.005 && Math.abs(s.y - 0.14) < 0.005 && Math.abs(s.z - 0.23) < 0.005;

/** Restrained wrapping papers and cloth bands for depachika gift boxes. */
const GIFT_WRAPS = [0x6f3a3c, 0x2e4a41, 0x34405f, 0xb59a6b, 0x57465e, 0xcfc3aa];
const GIFT_INK = 0x2a2622, GIFT_SEAM = 0x241d19;

/**
 * Refined gift boxes in place of a food counter's plain goods block: gift boxes (base, a slightly proud lid with a
 * seam, a cloth band) for the low block, a stack of flat sweets boxes for the tall one. Everything stays inside the
 * block's own footprint and height; no text. Off the phone budget only: the phone keeps the single block (see dressDisplay).
 */
function giftBoxes(p: THREE.Vector3, q: THREE.Quaternion, s: THREE.Vector3, index: number, add: AddBox) {
  const along = new THREE.Vector3(0, 0, 1).applyQuaternion(q), out = new THREE.Vector3(1, 0, 0).applyQuaternion(q);
  const alongX = Math.abs(along.x) > 0.5;
  const piece = (u: number, v: number, y: number, wa: number, wo: number, h: number, color: THREE.Color) => {
    const at = p.clone().addScaledVector(along, u).addScaledVector(out, v);
    add(at.x, y + h / 2, at.z, alongX ? wa : wo, h, alongX ? wo : wa, color);
  };
  const cream = new THREE.Color(CREAM), brass = new THREE.Color(BRASS), ivory = new THREE.Color(IVORY);
  const bandOf = (wrap: THREE.Color) => {
    const hsl = { h: 0, s: 0, l: 0 };
    return wrap.getHSL(hsl).l > 0.5 ? new THREE.Color(GIFT_INK).lerp(new THREE.Color(0x34405f), 0.5) : cream.clone();
  };
  // One box: base + lid (lid proud by 6 mm each side) + band across both, centred u along the block, v out from it.
  const box = (u: number, v: number, y: number, wa: number, wo: number, base: number, lid: number, k: number, bandAlong: number) => {
    const wrap = new THREE.Color(GIFT_WRAPS[(k + index) % GIFT_WRAPS.length]!);
    const band = bandOf(wrap);
    piece(u, v, y, wa, wo, base, wrap);
    piece(u, v, y + base, wa - 0.008, wo - 0.008, 0.004, new THREE.Color(GIFT_SEAM));
    piece(u, v, y + base + 0.004, wa + 0.012, wo + 0.012, lid, wrap.clone().lerp(ivory, 0.14));
    const total = base + lid + 0.004;
    piece(u, v, y - 0.0005, bandAlong, wo + 0.018, total + 0.001, band);
    return { wrap, band, top: y + total, front: wo / 2 + 0.006 };
  };
  const length = s.z, y0 = p.y - s.y / 2 + 0.002;
  if (s.y < 0.2) {
    const n = Math.max(1, Math.min(3, Math.round(length / 0.36))), pitch = length / n;
    for (let k = 0; k < n; k++) {
      const u = (k - (n - 1) / 2) * pitch, wa = Math.min(0.3, pitch * 0.8);
      const b = box(u, 0, y0, wa, 0.3, 0.078, 0.03, k, 0.034);
      piece(u, 0, b.top, 0.04, 0.04, 0.014, brass);
      piece(u + wa * 0.22, b.front + 0.003, y0 + 0.02, 0.05, 0.004, 0.04, ivory);
    }
  } else {
    const layers = [[0.052, 0.022, 0.36, 0.86], [0.046, 0.02, 0.33, 0.78], [0.044, 0.018, 0.3, 0.7]] as const;
    let y = y0;
    layers.forEach(([base, lid, wo, share], k) => {
      const u = (k % 2 ? -1 : 1) * length * 0.025;
      const b = box(u, 0, y, Math.min(length * share, 0.9), wo, base, lid, k * 2 + 1, 0.04);
      y = b.top;
      if (k === layers.length - 1) piece(u, 0, y, 0.05, 0.05, 0.012, brass);
    });
  }
}

/** A perfume bottle on a beauty island's cosmetic box: glass body, shoulder, cap, off the phone budget only. */
function perfumeBottle(p: THREE.Vector3, q: THREE.Quaternion, s: THREE.Vector3, index: number, add: AddBox) {
  const top = p.y + s.y / 2;
  const glass = new THREE.Color(0xa9bcc0).lerp(new THREE.Color(GIFT_WRAPS[index % GIFT_WRAPS.length]!), 0.25);
  const along = new THREE.Vector3(0, 0, 1).applyQuaternion(q), alongX = Math.abs(along.x) > 0.5;
  const at = (w: number, d: number) => (alongX ? [w, d] : [d, w]) as [number, number];
  const piece = (y: number, w: number, h: number, d: number, color: THREE.Color) => {
    const [sx, sz] = at(w, d);
    add(p.x, y + h / 2, p.z, sx, h, sz, color);
  };
  piece(top, 0.1, 0.004, 0.1, new THREE.Color(BRASS));
  piece(top + 0.004, 0.08, 0.085, 0.06, glass);
  piece(top + 0.089, 0.04, 0.015, 0.03, glass);
  piece(top + 0.104, 0.034, 0.04, 0.034, new THREE.Color(BRASS));
}

/**
 * What a fashion bay shows, from the first term of its tenant's listed category (the floor guide's own words):
 * cosmetics on shelves, bags and small goods on shelves, or hung garments. A floor of accessories and cosmetics
 * (Keio 2F) then reads differently from a floor of women's fashion (Keio 3F) bay by bay, without new tenants.
 */
export function bayGoods(category: string | null | undefined): "cosmetics" | "small-goods" | "garments" {
  const first = (category ?? "").split(/[、,，]/)[0]!;
  if (/化粧|コスメ|香水|フレグランス|cosmetic|fragrance/i.test(first)) return "cosmetics";
  if (/バッグ|財布|革小物|アクセサリー|宝飾|ジュエリー|時計|服飾雑貨|眼鏡|メガネ|bag|wallet|accessor|jewel|watch/i.test(first)) return "small-goods";
  return "garments";
}

/**
 * Small goods on a bay in place of its garments (garmentRun's half of the rail): two cream shelves, each with
 * bags (a body and, off the phone budget, a brass handle) or a row of cosmetic bottles in the rally stock tints.
 */
function goodsShelves(p: THREE.Vector3, q: THREE.Quaternion, tone: THREE.Color, index: number, cosmetics: boolean, highQuality: boolean, add: AddBox) {
  const along = new THREE.Vector3(0, 0, 1).applyQuaternion(q), alongX = Math.abs(along.x) > 0.5;
  const cream = new THREE.Color(CREAM), brass = new THREE.Color(BRASS);
  const box = (u: number, y: number, w: number, h: number, d: number, color: THREE.Color) => {
    const at = p.clone().addScaledVector(along, u);
    add(at.x, y, at.z, alongX ? w : d, h, alongX ? d : w, color);
  };
  for (const [shelf, rise] of [[0, -0.38], [1, 0.02]] as const) {
    const y = p.y + rise;
    box(0, y, 0.52, 0.022, 0.26, cream);
    const count = cosmetics ? (highQuality ? 6 : 4) : (highQuality ? 3 : 2);
    for (let k = 0; k < count; k++) {
      const u = (k - (count - 1) / 2) * (0.48 / count);
      const color = (k + shelf + index) % 3 === 0 ? tone.clone() : new THREE.Color(STOCK[(k * 3 + shelf * 5 + index) % STOCK.length]!);
      if (cosmetics) {
        const h = 0.09 + 0.03 * ((k + shelf) % 2);
        box(u, y + 0.011 + h / 2, 0.045, h, 0.045, color);
        if (highQuality) box(u, y + 0.011 + h + 0.015, 0.028, 0.03, 0.028, k % 2 ? brass : new THREE.Color(MENU_INK));
      } else {
        const h = 0.11 + 0.03 * ((k + index) % 2);
        box(u, y + 0.011 + h / 2, 0.13, h, 0.08, color);
        if (highQuality) box(u, y + 0.011 + h + 0.03, 0.08, 0.012, 0.012, brass);
      }
    }
  }
}

/** Floors whose bare walls take stocked wall bays (wallBays): `<store id>:<level>`. */
const WALL_BAY_FLOORS = new Set(["keio-shinjuku:2F", "keio-shinjuku:3F", "newoman-shinjuku:1F"]);
/**
 * A wall bay's width along the wall and its depth out from the wall face: shallower than the walker's radius
 * (WALKER_BODY.radiusM, 0.3 m), so the wall's collider keeps the walker out of it. Bays stand on the luminaire
 * pitch, keep BAY_FRONT of open floor in front of them, keep clear of the wall's poster spots and stay
 * BAY_DOOR from a door leaf (the entry walk runs about 8 m in).
 */
const BAY_WIDTH = 2, BAY_DEPTH = 0.27, BAY_FRONT = 2.5, BAY_DOOR = 9;

/**
 * Bare stretches of wall on a sales floor take the rally shop's stocked back wall (arcade.ts display()): a timber
 * back, a plinth and a shelf of folded goods, and a brass bar of face-out garments, all inside BAY_DEPTH of the
 * wall face. Free-standing islands on the open floor were walk-through (the dresser adds no colliders), so
 * the stock stands where the wall already stops the walker. Instances of the counter draw (no extra draw).
 */
function wallBays(display: THREE.InstancedMesh, store: THREE.Object3D, level: Level, highQuality: boolean, add: AddBox) {
  const floor = store.getObjectByName(`retail-floor-${level.level}`) as THREE.Mesh | undefined;
  const shell = store.getObjectByName(`retail-shell-${level.level}`) as THREE.Mesh | undefined;
  if (!floor || !shell) return;
  // What stands on this floor, as plan boxes: counters and goods, flights, directory stands; and the door leaves.
  const obstacles: THREE.Box2[] = [];
  const m = new THREE.Matrix4(), box = new THREE.Box3(), unit = new THREE.Box3(new THREE.Vector3(-0.5, -0.5, -0.5), new THREE.Vector3(0.5, 0.5, 0.5));
  for (let i = 0; i < display.count; i++) {
    display.getMatrixAt(i, m);
    box.copy(unit).applyMatrix4(m.premultiply(display.matrixWorld));
    if (box.max.y > level.y + 0.02 && box.min.y < level.y + 2.5) obstacles.push(new THREE.Box2(new THREE.Vector2(box.min.x, box.min.z), new THREE.Vector2(box.max.x, box.max.z)));
  }
  const doors: THREE.Vector2[] = [];
  for (const name of [`retail-escalators-${level.level}`, `retail-frames-${level.level}`, `retail-leaves-${level.level}`]) {
    const o = store.getObjectByName(name) as THREE.Mesh | undefined;
    if (!o) continue;
    const p = o.geometry.getAttribute("position"), v = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld);
      if (name.startsWith("retail-leaves")) doors.push(new THREE.Vector2(v.x, v.z));
      else if (v.y > level.y - 0.5 && v.y < level.y + 2.5) obstacles.push(new THREE.Box2(new THREE.Vector2(v.x, v.z), new THREE.Vector2(v.x, v.z)));
    }
  }
  // Full-height, axis-aligned wall faces of the shell (deduplicated: two triangles a face), as plan segments.
  const walls = new Map<string, { n: THREE.Vector2; d: number; a: number; b: number }>();
  const sp = shell.geometry.getAttribute("position"), index = shell.geometry.getIndex();
  const vertex = (i: number) => new THREE.Vector3().fromBufferAttribute(sp, index ? index.getX(i) : i).applyMatrix4(shell.matrixWorld);
  for (let k = 0; k < (index?.count ?? sp.count) / 3; k++) {
    const t = [vertex(k * 3), vertex(k * 3 + 1), vertex(k * 3 + 2)];
    const n3 = new THREE.Vector3().crossVectors(t[1]!.clone().sub(t[0]!), t[2]!.clone().sub(t[0]!)).normalize();
    if (Math.abs(n3.y) > 0.05 || Math.min(...t.map((v) => v.y)) > level.y + 0.3 || Math.max(...t.map((v) => v.y)) < level.y + 2.2) continue;
    if (Math.min(Math.abs(n3.x), Math.abs(n3.z)) > 0.02) continue;
    const n = Math.abs(n3.x) > Math.abs(n3.z) ? new THREE.Vector2(Math.sign(n3.x), 0) : new THREE.Vector2(0, Math.sign(n3.z));
    const along = (v: THREE.Vector3) => (n.x ? v.z : v.x), d = n.x ? t[0]!.x : t[0]!.z;
    const a = Math.min(...t.map(along)), b = Math.max(...t.map(along));
    const key = [Math.abs(n.x), Math.round(d * 20), Math.round(a * 20), Math.round(b * 20)].join(",");
    const known = walls.get(key);
    if (known) { known.a = Math.min(known.a, a); known.b = Math.max(known.b, b); } else walls.set(key, { n, d, a, b });
  }
  const segments = [...walls.values()];
  const down = new THREE.Raycaster(), onFloor = (x: number, z: number) => {
    down.set(new THREE.Vector3(x, level.y + 1, z), new THREE.Vector3(0, -1, 0));
    down.far = 1.2;
    return down.intersectObject(floor, false).length > 0;
  };
  const plan = (n: THREE.Vector2, d: number, u: number, out: number) => (n.x ? new THREE.Vector2(d + out, u) : new THREE.Vector2(u, d + out));
  const brass = new THREE.Color(BRASS), walnut = new THREE.Color(WALNUT), cream = new THREE.Color(CREAM), back = new THREE.Color(SHOP_BACK);
  const aisleX = (store.userData.astraDepato as DepatoPlan).aisleX;
  // A floor whose campaign is beauty (cosmetics and small goods, Keio 2F) stocks its wall bays with bags.
  const smallGoods = aisleCampaign(level.categories) === BEAUTY;
  let bay = 0;
  for (const wall of segments) {
    const { d, a, b } = wall;
    // The face looks into the store on the side where the floor lies.
    const mid = (a + b) / 2;
    let n = wall.n.clone();
    if (!onFloor(...plan(n, d, mid, (n.x || n.y) * 0.8).toArray() as [number, number])) {
      n = n.negate();
      if (!onFloor(...plan(n, d, mid, (n.x || n.y) * 0.8).toArray() as [number, number])) continue;
    }
    if (b - a < BAY_WIDTH + 2) continue;
    // A wall's two faces (it is ~0.2 m thick) both see the floor from outside in: bays go on the inner one only.
    const sameWall = (w: typeof wall) => w !== wall && Math.abs(w.n.x) === Math.abs(wall.n.x) && Math.abs(w.d - d) < 0.35 && w.a < b && w.b > a;
    if (segments.some((w) => sameWall(w) && (w.d - d) * (n.x || n.y) > 0)) continue;
    // wallPosters' candidate spots on this face (it skips the blocked ones; a bay never takes their place).
    const posters: number[] = [];
    if (b - a >= POSTER_W + 1.6) {
      const count = Math.floor((b - a - 1.2) / POSTER_PITCH) + 1;
      for (let j = 0; j < count; j++) posters.push(mid + (j - (count - 1) / 2) * POSTER_PITCH);
    }
    const out = n.x || n.y;
    for (let u = a + 1 + BAY_WIDTH / 2; u <= b - 1 - BAY_WIDTH / 2; u += ROW_PITCH) {
      if (posters.some((s) => Math.abs(s - u) < BAY_WIDTH / 2 + POSTER_W / 2 + 0.4)) continue;
      // The aisle-end campaign wall (wallPosters) where the main aisle meets this wall.
      if (!n.x && Math.abs(u - aisleX) < BAY_WIDTH / 2 + END_BACK_W / 2 + 0.3) continue;
      const front = [plan(n, d, u - BAY_WIDTH / 2, 0), plan(n, d, u + BAY_WIDTH / 2, out * BAY_FRONT)];
      const area = new THREE.Box2().setFromPoints(front).expandByScalar(0.3);
      if (obstacles.some((o) => o.intersectsBox(area))) continue;
      const centre = plan(n, d, u, out * 0.15);
      if (doors.some((p) => p.distanceTo(centre) < BAY_DOOR)) continue;
      if (![-1, 1].every((side) => [0.3, BAY_FRONT].every((o) => onFloor(...plan(n, d, u + side * BAY_WIDTH / 2, out * o).toArray() as [number, number])))) continue;
      // No other wall face comes near the bay (an inside corner or a column).
      const footprint = [-1, 0, 1].map((side) => plan(n, d, u + side * BAY_WIDTH / 2, out * 0.15));
      if (segments.some((w) => {
        if (w === wall || sameWall(w)) return false;
        const p0 = w.n.x ? new THREE.Vector2(w.d, w.a) : new THREE.Vector2(w.a, w.d), p1 = w.n.x ? new THREE.Vector2(w.d, w.b) : new THREE.Vector2(w.b, w.d);
        return footprint.some((f) => {
          const ab = p1.clone().sub(p0), t = THREE.MathUtils.clamp(f.clone().sub(p0).dot(ab) / Math.max(ab.lengthSq(), 1e-6), 0, 1);
          return f.distanceTo(p0.clone().addScaledVector(ab, t)) < 0.4;
        });
      })) continue;
      // A box of the bay: `along` across the wall, `off` from the wall face (centre), sized w along × h × depth out.
      const y0 = level.y;
      const put = (along: number, y: number, off: number, w: number, h: number, depth: number, color: THREE.Color) => {
        const c = plan(n, d, u + along, out * off);
        add(c.x, y0 + y, c.y, n.x ? depth : w, h, n.x ? w : depth, color);
      };
      put(0, 1.08, 0.02, BAY_WIDTH, 1.96, 0.03, back);
      put(0, 0.07, 0.14, BAY_WIDTH, 0.14, 0.24, walnut);
      put(0, 0.62, 0.15, BAY_WIDTH - 0.06, 0.03, 0.24, cream);
      for (let j = 0; j < 4; j++) {
        const h = 0.09 + 0.04 * ((j + bay) % 3);
        put((j - 1.5) * 0.46, 0.635 + h / 2, 0.14, 0.36, h, 0.2, new THREE.Color(STOCK[(j * 3 + bay) % STOCK.length]!));
      }
      if (smallGoods) {
        // Two more shelves of bags (a body and, off the phone budget, a brass handle) instead of the garment bar.
        for (const [k, sy] of [[0, 1.12], [1, 1.56]] as const) {
          put(0, sy, 0.15, BAY_WIDTH - 0.06, 0.03, 0.24, cream);
          for (let j = 0; j < 4; j++) {
            const h = 0.16 + 0.04 * ((j + k + bay) % 2);
            put((j - 1.5) * 0.46, sy + 0.015 + h / 2, 0.14, 0.28, h, 0.12, new THREE.Color(STOCK[(j * 5 + k * 3 + bay) % STOCK.length]!));
            if (highQuality) put((j - 1.5) * 0.46, sy + 0.015 + h + 0.035, 0.14, 0.16, 0.014, 0.014, brass);
          }
        }
        bay++;
        continue;
      }
      put(0, 1.74, 0.17, BAY_WIDTH - 0.1, 0.025, 0.025, brass);
      if (highQuality) for (const end of [-1, 1]) put(end * (BAY_WIDTH / 2 - 0.08), 1.74, 0.1, 0.025, 0.025, 0.14, brass);
      for (let k = 0; k < 3; k++) for (let layer = 0; layer < (highQuality ? 2 : 1); layer++) {
        const length = 0.78 + 0.08 * ((k + layer + bay) % 3);
        put((k - 1) * 0.6 + layer * 0.05, 1.72 - length / 2, 0.2 + layer * 0.04, 0.46, length, 0.04, new THREE.Color(STOCK[(k * 5 + layer * 3 + bay) % STOCK.length]!));
      }
      bay++;
    }
  }
}

/** Builder colours of a display table's plinth and top, and of a dining counter's menu panel (frontage-display.ts). */
const TABLE_PLINTH = "#d8d5d0", TABLE_TOP = "#99958f", MENU_FRAME = "#afa89f", MENU_FACE = "#e7dfd2";
/** The rally menu's paper (market.ts #ffe4ba), a step down so it does not bloom; its item ink, price red and rules. */
const MENU_PAPER = 0xe8cfa6, MENU_INK = 0x382a25, MENU_PRICE = 0xae3f28, MENU_RULE = 0x845433;

/**
 * The rally market's menu board (market.ts menuBoard) on a menu panel's paper face, in boxes of the counter draw:
 * a header band in the stall's paint and three item lines, each a dark name, a red price and (off the phone
 * budget) a brown rule. `out` is the face's outward normal, `alongX` whether the face runs along x.
 */
function menuBoard(p: THREE.Vector3, s: THREE.Vector3, out: THREE.Vector3, alongX: boolean, paint: THREE.Color, highQuality: boolean, add: AddBox) {
  const width = alongX ? s.x : s.z, height = s.y, proud = (alongX ? s.z : s.x) / 2 + 0.004;
  // Along the face, left to right as seen from in front of it.
  const right = new THREE.Vector3(0, 1, 0).cross(out);
  const put = (u: number, v: number, w: number, h: number, color: THREE.Color) => {
    const at = p.clone().addScaledVector(right, u * width).addScaledVector(out, proud);
    add(at.x, p.y + v * height, at.z, alongX ? w * width : 0.006, h * height, alongX ? 0.006 : w * width, color);
  };
  put(0, 0.38, 0.92, 0.2, paint);
  const ink = new THREE.Color(MENU_INK), price = new THREE.Color(MENU_PRICE), rule = new THREE.Color(MENU_RULE);
  for (let k = 0; k < 3; k++) {
    const v = 0.14 - k * 0.2;
    put(-0.14 - 0.04 * (k % 2), v, 0.56 - 0.08 * (k % 2), 0.075, ink);
    put(0.34, v, 0.18, 0.075, price);
    if (highQuality) put(0, v - 0.085, 0.88, 0.012, rule);
  }
}

/** A seat's pieces (frontage-display.ts seating): top, rails, backrests, legs and base. */
const SEAT_TOP = "#b7a695", SEAT_PARTS = [SEAT_TOP, "#969491", "#b3a090", "#afa59a"];

/**
 * Seats the floor data stands inside a wall (Lumine Est 1F's two by the door, inside a showcase's side wall) show
 * only stray rails and backrest ends, read as loose planks: such a seat is left out of the dressed draw whole.
 * A seat is its top and every seat piece within 0.8 m of it; a wall is any display box over 2 m tall.
 */
function buriedSeats(mesh: THREE.InstancedMesh, level: Level) {
  const m = new THREE.Matrix4(), c = new THREE.Color(), unit = new THREE.Box3(new THREE.Vector3(-0.5, -0.5, -0.5), new THREE.Vector3(0.5, 0.5, 0.5));
  const near = (hex: string) => { const h = new THREE.Color(hex); return Math.abs(c.r - h.r) + Math.abs(c.g - h.g) + Math.abs(c.b - h.b) < 0.02; };
  const walls: THREE.Box3[] = [], tops: THREE.Vector3[] = [], parts: Array<[number, THREE.Box3]> = [];
  for (let i = 0; i < mesh.count; i++) {
    mesh.getMatrixAt(i, m);
    mesh.getColorAt(i, c);
    const box = unit.clone().applyMatrix4(m);
    if (box.max.y - box.min.y > 2 && box.min.y < level.y + 0.1) walls.push(box.expandByScalar(-0.01));
    else if (SEAT_PARTS.some(near) && box.max.y < level.y + 1.1) {
      parts.push([i, box]);
      if (near(SEAT_TOP)) tops.push(box.getCenter(new THREE.Vector3()));
    }
  }
  const buried = new Set<number>();
  for (const top of tops) {
    const seat = parts.filter(([, box]) => Math.hypot(box.getCenter(new THREE.Vector3()).x - top.x, box.getCenter(new THREE.Vector3()).z - top.z) < 0.8);
    if (seat.some(([, box]) => walls.some((w) => w.intersectsBox(box)))) seat.forEach(([i]) => buried.add(i));
  }
  return buried;
}

/**
 * Counters and fascias: the old instances recoloured to the rally's walnut, brass and cream, plus warm lit
 * strips under each counter top and fascia and a brass kick at each counter's foot, in one replacement draw.
 */
function dressDisplay(mesh: THREE.InstancedMesh, store: THREE.Object3D, level: Level, look: StoreLook, highQuality: boolean): Dressed {
  // Fascia boards take their sign's paint: the sign faces (six vertices each, in listing order) sit just off the board.
  const plates: Array<[THREE.Vector3, number]> = [];
  const signs = store.getObjectByName(`retail-tenant-signs-${level.level}`) as THREE.Mesh | undefined;
  const listings = signs?.userData.listings as number[] | undefined;
  if (signs && listings) {
    const pos = signs.geometry.getAttribute("position");
    listings.forEach((listing, k) => {
      const centre = new THREE.Vector3();
      for (let j = 0; j < 6; j++) centre.add(new THREE.Vector3().fromBufferAttribute(pos, k * 6 + j));
      plates.push([centre.divideScalar(6).applyMatrix4(signs.matrixWorld), listing]);
    });
  }
  const { accent, trim, band, counter } = level.colors;
  const near = (c: THREE.Color, hex: string | null) => {
    if (!hex) return false;
    const h = new THREE.Color(hex);
    return Math.abs(c.r - h.r) + Math.abs(c.g - h.g) + Math.abs(c.b - h.b) < 0.02;
  };
  const m = new THREE.Matrix4(), p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3(), c = new THREE.Color();
  const matrices: THREE.Matrix4[] = [], colors: THREE.Color[] = [];
  const add = (x: number, y: number, z: number, w: number, h: number, d: number, color: THREE.Color) => {
    matrices.push(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion(), new THREE.Vector3(w, h, d)));
    colors.push(color);
  };
  const walnut = new THREE.Color(WALNUT), brass = new THREE.Color(BRASS), cream = new THREE.Color(CREAM), ivory = new THREE.Color(IVORY);
  const cedar = new THREE.Color(CEDAR);
  // Menu panel frames (plan centres): a panel's face stands just proud of its frame, on the side it looks out to.
  const menuFrames: THREE.Vector3[] = [];
  for (let i = 0; i < mesh.count; i++) {
    mesh.getColorAt(i, c);
    if (!near(c, MENU_FRAME)) continue;
    mesh.getMatrixAt(i, m);
    menuFrames.push(new THREE.Vector3().setFromMatrixPosition(m));
  }
  const buried = buriedSeats(mesh, level);
  for (let i = 0; i < mesh.count; i++) {
    if (buried.has(i)) continue;
    mesh.getMatrixAt(i, m);
    mesh.getColorAt(i, c);
    m.decompose(p, q, s);
    const thin = Math.min(s.x, s.y, s.z) < 0.07;
    let color = c.clone();
    const level0 = p.y - level.y;
    if (near(c, accent) || near(c, trim)) color = thin ? brass.clone() : walnut.clone();
    else if (near(c, counter)) color = ivory.clone();
    else if (band && near(c, band) && s.y < 0.2) color = cream.clone();
    // The stock back panels (frontage-display.ts): the pale mint board with its grey inset read as blank light
    // boxes, the food board's bright cream as a second light box over the goods. They become an ivory back with
    // a glass mirror inset, and the rally market stall's dark timber back.
    else if (thin && level0 > 1 && (near(c, "#e2f4ef") || near(c, "#c4e1da"))) color = ivory.clone();
    else if (thin && level0 > 1 && near(c, "#a1b9bd")) color = new THREE.Color(MIRROR);
    else if (thin && level0 > 1 && near(c, "#ffe2af")) color = walnut.clone();
    // A fashion bay's paper-white back board printed as the brightest, blankest thing on the floor, even in ivory:
    // the rally shop's timber back wall (arcade.ts display()), with the bay's garments hung in front of it.
    else if (thin && level0 > 1 && near(c, "#fdf0da")) color = new THREE.Color(SHOP_BACK);
    // A food counter's goods-coloured front panel printed as a flat swatch: the market's cedar front instead.
    else if (s.x < 0.03 && s.y > 0.45 && s.y < 0.55 && level0 > 0.4 && level0 < 0.55) color = cedar.clone();
    // A display table (frontage-display.ts tables): its pale plinth printed as an ivory block under the goods. The
    // rally counter's walnut body under a cream top.
    else if (near(c, TABLE_PLINTH) && level0 < 0.5 && s.y > 0.5 && s.y < 0.7) color = walnut.clone();
    else if (near(c, TABLE_TOP) && s.y < 0.06 && level0 > 0.55 && level0 < 0.7) color = cream.clone();
    // A dining counter's menu panel (frontage-display.ts menuPanels) was a blank pale board: the rally market's menu
    // board (market.ts: paper, a header in the stall's paint, item lines with prices) in a walnut frame.
    else if (near(c, MENU_FRAME) && level0 > 1.2 && level0 < 1.7) color = walnut.clone();
    else if (near(c, MENU_FACE) && level0 > 1.2 && level0 < 1.7 && Math.min(s.x, s.z) < 0.03) {
      color = new THREE.Color(MENU_PAPER);
      const frame = menuFrames.find((f) => f.distanceTo(p) < 0.12);
      if (frame) {
        const alongX = s.x > s.z;
        const out = alongX ? new THREE.Vector3(0, 0, Math.sign(p.z - frame.z) || 1) : new THREE.Vector3(Math.sign(p.x - frame.x) || 1, 0, 0);
        let best = 2.5, listing: number | undefined;
        for (const [centre, l] of plates) {
          const d = Math.hypot(centre.x - p.x, centre.z - p.z);
          if (d < best && centre.y > p.y) { best = d; listing = l; }
        }
        menuBoard(p, s, out, alongX, fasciaColor(level, listing), highQuality, add);
      }
    }
    matrices.push(m.clone());
    colors.push(color);
    // A fashion bay's two face-out garments (builder goods, frontage-display.ts) read as flat banners: each becomes
    // a run of side-hung garments filling its half of the rail.
    if (isBayGarment(level0, s)) {
      matrices.pop(); colors.pop();
      // The bay's tenant is the sign hung over it (as for counter bodies below).
      let best = 1.6, listing: number | undefined;
      for (const [centre, l] of plates) {
        const d = Math.hypot(centre.x - p.x, centre.z - p.z);
        if (d < best && centre.y > p.y) { best = d; listing = l; }
      }
      const goods = bayGoods(listing === undefined ? null : level.categories[listing]);
      if (goods === "garments") garmentRun(p, q, c, i, highQuality, add);
      else goodsShelves(p, q, c, i, goods === "cosmetics", highQuality, add);
      continue;
    }
    // A food counter's two plain goods blocks become gift boxes / stacked sweets boxes; the beauty island's cosmetic
    // box keeps its body and gains a perfume bottle (close inspection only).
    if (isFoodBlock(level0, s)) {
      if (highQuality) {
        matrices.pop(); colors.pop();
        giftBoxes(p, q, s, i, add);
        continue;
      }
      colors[colors.length - 1] = new THREE.Color(GIFT_WRAPS[i % GIFT_WRAPS.length]!);
    }
    if (highQuality && isCosmeticBox(level0, s)) perfumeBottle(p, q, s, i, add);
    const axisAligned = Math.abs(q.w) > 0.999;
    if (!axisAligned) continue;
    // A counter's plinth (the low dark box at its foot) runs exactly as long as the body above it, so their end
    // faces share a plane and depth-fight into slanted wedges once the body is painted. Stand the plinth 1 cm
    // proud at both ends, as it already is along the sides.
    if (s.y <= 0.1 && level0 - s.y / 2 < 0.02 && Math.min(s.x, s.z) > 0.7 && Math.max(s.x, s.z) > 1) {
      const proud = s.clone().add(s.x > s.z ? new THREE.Vector3(0.02, 0, 0) : new THREE.Vector3(0, 0, 0.02));
      matrices[matrices.length - 1] = new THREE.Matrix4().compose(p, q, proud);
    }
    // A counter body (the arrival test's rule): its tenant's paint, a lit strip under the top lip and, off the
    // phone budget, a brass kick. Each is one box a little wider than the body, so it shows on both long faces.
    // The tenant is the sign hung over the bay (the arrival tests hold a sign within 0.6 m of its bay).
    if (s.x > 0.75 && s.z > 1 && s.y > 0.5 && s.y < 0.9) {
      let best = 1.6, listing: number | undefined;
      for (const [centre, l] of plates) {
        const d = Math.hypot(centre.x - p.x, centre.z - p.z);
        if (d < best && centre.y > p.y) { best = d; listing = l; }
      }
      // Only bodies standing on the floor take the paint; the showcases' high back panels stay ivory.
      const paint = listing === undefined || level0 > 1.2 ? null : fasciaColor(level, listing);
      if (paint) colors[colors.length - 1] = counterBody(paint);
      // A stock food-hall case (its name on the canopy board, no tenant plate) keeps the builder's cream body,
      // which blooms into a light box under the film: give it the rally market counters' cedar front instead.
      else if (level0 <= 1.2 && !near(c, counter)) colors[colors.length - 1] = cedar.clone();
      add(p.x, p.y + s.y / 2 - 0.05, p.z, s.x + 0.012, 0.024, s.z * 0.94, paint ? counterStrip(paint) : LIT);
      if (highQuality) add(p.x, p.y - s.y / 2 + 0.06, p.z, s.x + 0.008, 0.035, s.z * 0.98, brass);
    }
    // A fascia board high on a counter: its sign's paint, a warm lit strip under it and, off the phone budget, a
    // brass edge top and bottom, like the rally shop fascias.
    if (isFasciaBoard(level0, s)) {
      const alongX = s.x > s.z;
      let best = 0.8, listing: number | undefined;
      for (const [centre, l] of plates) {
        const d = Math.hypot(centre.x - p.x, centre.z - p.z);
        if (d < best && Math.abs(centre.y - p.y) < 0.3) { best = d; listing = l; }
      }
      if (plates.length) colors[colors.length - 1] = fasciaColor(level, listing);
      add(p.x, p.y - s.y / 2 - 0.016, p.z, alongX ? s.x * 0.96 : s.x + 0.03, 0.022, alongX ? s.z + 0.03 : s.z * 0.96, LIT);
      if (highQuality) for (const edge of [1, -1]) {
        add(p.x, p.y + edge * (s.y / 2 - 0.006), p.z, s.x + 0.012, 0.014, s.z + 0.012, brass);
      }
    }
  }
  if (WALL_BAY_FLOORS.has(`${store.name.slice("depato-interior:".length)}:${level.level}`)) {
    wallBays(mesh, store, level, highQuality, add);
  }
  const twin = new THREE.InstancedMesh(mesh.geometry, look.display, matrices.length);
  matrices.forEach((matrix, i) => { twin.setMatrixAt(i, matrix); twin.setColorAt(i, colors[i]!); });
  twin.name = `astra-depato-display-${level.level}`;
  twin.computeBoundingSphere();
  twin.userData.astraDepato = true;
  mesh.parent!.add(twin);
  mesh.visible = false;
  return {
    mesh,
    undo: () => { twin.removeFromParent(); mesh.visible = true; },
    // The geometry is the builder's; only the twin's own instance buffers are released.
    release: () => { twin.removeFromParent(); twin.dispose(); },
  };
}

/**
 * Tenant signs keep their atlas (the exact text the data gives) but print it the rally way: cream ink on the
 * fascia paint of the tenant's category. Ink is the atlas's dark glyphs; a painted backing becomes the paint.
 * Lettering without a backing in the atlas sits on a physical board: on a fascia board (painted by dressDisplay)
 * it prints cream; on a showcase's ivory back panel (Lumine and Esola showcases) it prints in the paint instead.
 */
function dressSigns(mesh: THREE.Mesh, store: THREE.Object3D, level: Level): Dressed | null {
  const original = mesh.material as THREE.MeshBasicMaterial;
  if (!original.map) return null;
  const geometry = mesh.geometry, count = geometry.getAttribute("position").count;
  const listings = mesh.userData.listings as number[] | undefined;
  const paint = new Float32Array(count * 4);
  const uv = geometry.getAttribute("uv");
  const backed = backedSigns(original.map.image, uv, count / 6);
  // Fascia boards of this floor (world centres), to tell a board behind clear lettering from an ivory panel.
  const boards: THREE.Vector3[] = [];
  const display = store.getObjectByName(`retail-display-${level.level}`);
  if (display instanceof THREE.InstancedMesh) {
    const m = new THREE.Matrix4(), p = new THREE.Vector3(), q = new THREE.Quaternion(), sc = new THREE.Vector3();
    for (let i = 0; i < display.count; i++) {
      display.getMatrixAt(i, m);
      m.premultiply(display.matrixWorld).decompose(p, q, sc);
      if (Math.abs(q.w) > 0.999 && isFasciaBoard(p.y - level.y, sc)) boards.push(p.clone());
    }
  }
  const pos = geometry.getAttribute("position"), centre = new THREE.Vector3(), corner = new THREE.Vector3();
  for (let k = 0; k < count / 6; k++) {
    let mode = 1;
    if (!backed[k]) {
      centre.set(0, 0, 0);
      for (let j = 0; j < 6; j++) centre.add(corner.fromBufferAttribute(pos, k * 6 + j));
      centre.divideScalar(6).applyMatrix4(mesh.matrixWorld);
      mode = boards.some((b) => Math.hypot(b.x - centre.x, b.z - centre.z) < 0.8 && Math.abs(b.y - centre.y) < 0.3) ? 0.5 : 0;
    }
    const color = fasciaColor(level, listings?.[k]).toArray();
    for (let j = 0; j < 6; j++) paint.set([...color, mode], (k * 6 + j) * 4);
  }
  geometry.setAttribute("astraFascia", new THREE.BufferAttribute(paint, 4));
  const ink = new THREE.Color(FASCIA_INK);
  const material = new THREE.ShaderMaterial({
    name: "astra-depato-signs",
    uniforms: { map: { value: original.map } },
    side: original.side, transparent: original.transparent, depthWrite: original.depthWrite, forceSinglePass: original.forceSinglePass,
    vertexShader: /* glsl */ `
      attribute vec4 astraFascia;
      varying vec3 fascia;
      varying float backed;
      varying vec2 vUv;
      void main(){
        fascia = astraFascia.rgb; backed = astraFascia.a; vUv = uv;
        gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D map;
      varying vec3 fascia;
      varying float backed;
      varying vec2 vUv;
      void main(){
        vec4 t = texture2D(map, vUv);
        float ink = 1.-smoothstep(.1,.4,dot(t.rgb, vec3(.299,.587,.114)));
        vec3 printed = mix(fascia, vec3(${ink.r.toFixed(3)},${ink.g.toFixed(3)},${ink.b.toFixed(3)})*1.15, ink);
        // backed: paint ground, cream ink; .5: clear lettering on a painted board; 0: on an ivory panel.
        vec3 cream = vec3(${ink.r.toFixed(3)},${ink.g.toFixed(3)},${ink.b.toFixed(3)})*1.15;
        gl_FragColor = backed > .75 ? vec4(printed, t.a) : vec4(backed > .25 ? cream : fascia*.82, t.a);
        #include <colorspace_fragment>
      }`,
  });
  mesh.material = material;
  return { mesh, undo: () => { mesh.material = original; geometry.deleteAttribute("astraFascia"); }, release: () => material.dispose() };
}

/**
 * Per sign face (six vertices each): does the atlas paint a backing under the text? The builder fills a backing
 * for plain fascias and leaves showcase lettering on a clear ground, so the slot's corner texel tells them apart.
 * Without a readable canvas (tests) every sign counts as backed.
 */
function backedSigns(image: unknown, uv: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, faces: number) {
  const backed = new Array<boolean>(faces).fill(true);
  const canvas = image as HTMLCanvasElement | undefined;
  const paint = typeof canvas?.getContext === "function" ? canvas.getContext("2d", { willReadFrequently: true }) : null;
  if (!paint || typeof paint.getImageData !== "function") return backed;
  for (let k = 0; k < faces; k++) {
    let u = 1, v = 0;
    for (let j = 0; j < 6; j++) { u = Math.min(u, uv.getX(k * 6 + j)); v = Math.max(v, uv.getY(k * 6 + j)); }
    const x = Math.min(canvas!.width - 1, Math.round(u * canvas!.width) + 2);
    const y = Math.min(canvas!.height - 1, Math.round((1 - v) * canvas!.height) + 2);
    backed[k] = paint.getImageData(x, y, 1, 1).data[3]! > 128;
  }
  return backed;
}

/**
 * The open entrance leaves: rally glass in a slim alloy frame (arcade.ts shopfront glazing), so the leaf beside
 * the arrival reads as a door, not a grey slab.
 */
function dressLeaves(mesh: THREE.Mesh, level: Level, look: StoreLook): Dressed {
  const original = mesh.material;
  mesh.material = look.glass;
  const pos = mesh.geometry.getAttribute("position");
  const spots: THREE.Matrix4[] = [];
  const box = new THREE.Box3(), a = new THREE.Vector3(), b = new THREE.Vector3();
  for (let k = 0; k + 5 < pos.count; k += 6) {
    box.makeEmpty();
    for (let j = 0; j < 6; j++) box.expandByPoint(a.fromBufferAttribute(pos, k + j).applyMatrix4(mesh.matrixWorld));
    // A vertical leaf: its plan segment is the box diagonal (leaves stand on the floor, axis-free).
    const v0 = new THREE.Vector3().fromBufferAttribute(pos, k).applyMatrix4(mesh.matrixWorld);
    let far = v0;
    for (let j = 1; j < 6; j++) { b.fromBufferAttribute(pos, k + j).applyMatrix4(mesh.matrixWorld); if (Math.hypot(b.x - v0.x, b.z - v0.z) > Math.hypot(far.x - v0.x, far.z - v0.z)) far = b.clone(); }
    const yaw = Math.atan2(far.x - v0.x, far.z - v0.z), width = Math.hypot(far.x - v0.x, far.z - v0.z), height = box.max.y - box.min.y;
    const turn = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
    const mid = (t: number, y: number) => new THREE.Vector3(v0.x + (far.x - v0.x) * t, y, v0.z + (far.z - v0.z) * t);
    for (const t of [0, 1]) spots.push(new THREE.Matrix4().compose(mid(t, box.min.y + height / 2), turn, new THREE.Vector3(0.05, height, 0.05)));
    for (const y of [box.min.y + 0.05, box.max.y - 0.03]) spots.push(new THREE.Matrix4().compose(mid(0.5, y), turn, new THREE.Vector3(0.04, y < box.min.y + 1 ? 0.1 : 0.06, width)));
  }
  const frames = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), look.frames, spots.length);
  spots.forEach((m, i) => frames.setMatrixAt(i, m));
  frames.name = `astra-depato-leaf-frames-${level.level}`;
  frames.computeBoundingSphere();
  mesh.parent!.add(frames);
  return { mesh, undo: () => { mesh.material = original; frames.removeFromParent(); },
    release: () => { frames.removeFromParent(); frames.geometry.dispose(); frames.dispose(); } };
}

/** The door mat's length out from the threshold (it laps 0.5 m inside, as far as the slab does) and its share of the door width. */
const MAT_LENGTH = 2, MAT_WIDTH = 0.85;

/**
 * A street apron (interior.ts: one quad, outside node to 0.5 m past the door, as two triangles a+n, a-n, b-n /
 * a+n, b-n, b+n) gives way to the paving it lies on, with a dark ribbed door mat across the threshold in one draw.
 */
function doorMat(mesh: THREE.Mesh): Dressed {
  const pos = mesh.geometry.getAttribute("position");
  const corner = (i: number) => new THREE.Vector3().fromBufferAttribute(pos, i);
  const [outerL, outerR, innerR, innerL] = [corner(0), corner(1), corner(2), corner(5)];
  const length = outerL.clone().lerp(outerR, 0.5).distanceTo(innerL.clone().lerp(innerR, 0.5));
  const from = Math.max(0, 1 - MAT_LENGTH / Math.max(length, 1e-3));
  const edge = (t: number, side: number) => {
    const l = outerL.clone().lerp(innerL, t), r = outerR.clone().lerp(innerR, t);
    const mid = l.clone().lerp(r, 0.5);
    return mid.lerp(side < 0 ? l : r, MAT_WIDTH).add(new THREE.Vector3(0, 0.008, 0));
  };
  const width = outerL.distanceTo(outerR) * MAT_WIDTH, depth = length * (1 - from);
  const quad = [edge(from, -1), edge(from, 1), edge(1, 1), edge(1, -1)];
  const uv = [[0, 0], [width, 0], [width, depth], [0, depth]];
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute([0, 1, 2, 0, 2, 3].flatMap((i) => quad[i]!.toArray()), 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute([0, 1, 2, 0, 2, 3].flatMap((i) => uv[i]!), 2));
  const material = new THREE.ShaderMaterial({
    name: "astra-depato-door-mat",
    uniforms: { size: { value: new THREE.Vector2(width, depth) } },
    side: THREE.DoubleSide,
    vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }",
    fragmentShader: /* glsl */ `
      uniform vec2 size;
      varying vec2 vUv;
      void main(){
        // Charcoal rubber ribs across the walk line inside a slightly lighter bound edge.
        float rib = vUv.y/.055, w = fwidth(rib);
        float groove = smoothstep(.5-w,.5+w,abs(fract(rib)-.5)*2.);
        float edge = min(min(vUv.x, size.x-vUv.x), min(vUv.y, size.y-vUv.y));
        float bound = 1.-smoothstep(.06, .06+fwidth(edge)*1.5, edge);
        vec3 c = mix(${lin(0x262422)}, ${lin(0x1a1917)}, groove*.8);
        c = mix(c, ${lin(0x3c3833)}, bound);
        gl_FragColor = vec4(c, 1.);
        #include <colorspace_fragment>
      }`,
  });
  const mat = new THREE.Mesh(geometry, material);
  mat.name = "astra-depato-door-mat";
  mat.userData.astraDepato = true;
  mesh.visible = false;
  mesh.parent!.add(mat);
  return { mesh, undo: () => { mesh.visible = true; mat.removeFromParent(); }, release: () => {
    mat.removeFromParent(); geometry.dispose(); material.dispose();
  } };
}

/**
 * Phones: one lit diffuser strip per fixture (2 triangles), seen from below; the dark housing is left to the
 * high tier. A store as large as Tobu's 1F hangs several hundred fixtures, and boxes broke the phone budget.
 */
function phoneLuminaires(spots: THREE.Matrix4[], name: string) {
  const geometry = new THREE.PlaneGeometry(0.2, LAMP_LENGTH).rotateX(Math.PI / 2).translate(0, -0.115, 0);
  const colors = new Float32Array(geometry.attributes.position!.count * 3);
  for (let i = 0; i < colors.length; i += 3) colors.set(COOL_LAMP.toArray(), i);
  geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  const mesh = new THREE.InstancedMesh(geometry, new THREE.MeshBasicMaterial({ vertexColors: true, name: `${name}-luminaire` }), spots.length);
  spots.forEach((m, i) => mesh.setMatrixAt(i, m));
  mesh.name = `${name}-luminaires`;
  mesh.computeBoundingSphere();
  return mesh;
}

function storeLook(plan: DepatoPlan): StoreLook {
  // Luminaire rows run along the aisle (world z) every 3.6 m across, one centred on the main aisle.
  const rowOffset = wrap(-plan.aisleX, ROW_PITCH);
  const alongOffset = wrap(plan.stair.to + 2, FIXTURE_PITCH);
  const lampGLSL = /* glsl */ `
    // Distance to the nearest luminaire row (across, metres) and fixture centre (along).
    float rowDist(vec2 p){ return abs(mod(-p.x-${rowOffset.toFixed(3)}+${(ROW_PITCH / 2).toFixed(2)}, ${ROW_PITCH.toFixed(2)})-${(ROW_PITCH / 2).toFixed(2)}); }
    float alongDist(vec2 p){ return abs(mod(p.y-${alongOffset.toFixed(3)}+${(FIXTURE_PITCH / 2).toFixed(2)}, ${FIXTURE_PITCH.toFixed(2)})-${(FIXTURE_PITCH / 2).toFixed(2)}); }`;
  return {
    rowOffset, alongOffset,
    glass: rallyFinish("glass", 0x9cbecc, { name: "astra-depato-glass" }),
    shell: shellMaterial(lampGLSL),
    floor: floorMaterial(lampGLSL),
    display: counterMaterial(false),
    flights: counterMaterial(true),
    frames: rallyFinish("alloy", FRAME, { name: "astra-depato-frames" }),
    cases: rallyFinish("alloy", CASE, { name: "astra-depato-poster-cases" }),
    posters: posterMaterial(),
  };
}

/** The rally's ad-case alloy (concourse.ts exhibit cases, inkBlue). */
const CASE = 0x223033;
/** Poster face size (the rally's 1000×1460 poster sheet) and its case. */
const POSTER_W = 0.8, POSTER_H = POSTER_W * 1.46, POSTER_Y = 1.3, CASE_DEPTH = 0.07, CASE_LIP = 0.05, POSTER_PITCH = 10.5;

/**
 * A fictional store campaign in the rally poster's layout (graphics.ts poster(): 1000×1460 sheet, big ja title
 * top left, small en line under it, footer line and index): a pale gift sheet with stacked boxes, so a run of
 * posters reads as different campaigns rather than one print repeated. No real brands.
 */
function giftPoster(g: CanvasRenderingContext2D) {
  const h = 1460;
  const grad = g.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, "#f3e9d8"); grad.addColorStop(1, "#e3cfb3");
  g.fillStyle = grad; g.fillRect(0, 0, 1000, h);
  // Three stacked boxes, each with a ribbon cross and a bow.
  const boxes: Array<[number, number, number, number, string, string]> = [
    [170, 930, 420, 330, "#b4533f", "#f0c873"], [560, 1010, 300, 250, "#1f5d62", "#f3e9d8"], [300, 640, 300, 290, "#d9a03f", "#8b2e3a"],
  ];
  for (const [x, y, w, bh, body, ribbon] of boxes) {
    g.fillStyle = "rgba(60,40,25,0.16)"; g.fillRect(x + 16, y + 16, w, bh);
    g.fillStyle = body; g.fillRect(x, y, w, bh);
    g.fillStyle = "rgba(0,0,0,0.12)"; g.fillRect(x, y, w, 46);
    g.fillStyle = ribbon; g.fillRect(x + w / 2 - 22, y, 44, bh); g.fillRect(x, y + bh / 2 - 22, w, 44);
    for (const s of [-1, 1]) {
      g.beginPath(); g.moveTo(x + w / 2, y);
      g.quadraticCurveTo(x + w / 2 + s * 120, y - 120, x + w / 2 + s * 90, y - 10); g.closePath(); g.fill();
    }
  }
  g.fillStyle = "#3a2a22"; g.fillRect(64, 1240, 872, 6);
  ink(g, "冬の贈りもの", 61, 165, 150, "#3a2a22", "left", 875, 800);
  ink(g, "GIFTS FOR THE SEASON", 73, 300, 48, "#8b2e3a");
  ink(g, "各階にて", 64, 1320, 83, "#3a2a22");
  ink(g, "ON EVERY FLOOR    /    02", 66, 1405, 41, "#7d6a5a");
}

/** The third campaign: a deep teal sheet with a tall lit arch and a coat on a hanger (new-season fashion). */
function seasonPoster(g: CanvasRenderingContext2D) {
  const h = 1460;
  g.fillStyle = "#123c45"; g.fillRect(0, 0, 1000, h);
  for (let x = 0; x < 1000; x += 64) { g.fillStyle = "rgba(255,255,255,0.035)"; g.fillRect(x, 0, 30, h); }
  const arch = (x: number, y: number, w: number, ah: number) => {
    g.beginPath(); g.moveTo(x, y + ah); g.lineTo(x, y + w / 2); g.arc(x + w / 2, y + w / 2, w / 2, Math.PI, 0); g.lineTo(x + w, y + ah); g.closePath();
  };
  const glow = g.createLinearGradient(0, 420, 0, 1260);
  glow.addColorStop(0, "#f6dcb4"); glow.addColorStop(1, "#e59a6c");
  g.fillStyle = glow; arch(250, 420, 500, 840); g.fill();
  // Hanger and a long coat in silhouette.
  g.strokeStyle = "#1b2a30"; g.lineWidth = 14; g.lineCap = "round";
  g.beginPath(); g.arc(500, 560, 26, Math.PI, Math.PI * 2.4); g.stroke();
  g.beginPath(); g.moveTo(500, 600); g.lineTo(360, 680); g.lineTo(640, 680); g.closePath(); g.stroke();
  g.fillStyle = "#1b2a30";
  g.beginPath(); g.moveTo(372, 676); g.lineTo(628, 676); g.lineTo(660, 1180); g.lineTo(340, 1180); g.closePath(); g.fill();
  g.fillStyle = "#c46a4e"; g.fillRect(492, 690, 16, 490);
  g.fillStyle = "#f6dcb4"; g.fillRect(64, 1300, 872, 4);
  ink(g, "新しい季節", 61, 165, 150, "#f6fcff", "left", 875, 800);
  ink(g, "A NEW SEASON", 73, 300, 48, "#f6dcb4");
  ink(g, "店内にて", 64, 1360, 70, "#f6fcff");
  ink(g, "IN STORE NOW    /    03", 66, 1425, 36, "#9fc3c4");
}

/** The fourth campaign: a deep plum sheet with perfume bottles, a lipstick and a compact on a lit shelf (beauty). */
function beautyPoster(g: CanvasRenderingContext2D) {
  const h = 1460;
  const grad = g.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, "#4a2233"); grad.addColorStop(1, "#7b3a48");
  g.fillStyle = grad; g.fillRect(0, 0, 1000, h);
  const glow = g.createRadialGradient(500, 900, 40, 500, 900, 460);
  glow.addColorStop(0, "rgba(255,214,170,0.55)"); glow.addColorStop(1, "rgba(255,214,170,0)");
  g.fillStyle = glow; g.fillRect(0, 380, 1000, 900);
  g.fillStyle = "#e8c48a"; g.fillRect(90, 1150, 820, 14);
  // Bottles: [x, width, height, glass, cap].
  const bottles: Array<[number, number, number, string, string]> = [
    [150, 190, 330, "#f1d7b8", "#b88a3e"], [380, 150, 420, "#e7a8a0", "#2b2024"], [560, 220, 260, "#c9d6cf", "#b88a3e"],
  ];
  for (const [x, w, bh, glass, cap] of bottles) {
    g.fillStyle = "rgba(20,8,12,0.25)"; g.fillRect(x + 14, 1150 - bh + 14, w, bh);
    g.fillStyle = glass; g.fillRect(x, 1150 - bh, w, bh);
    g.fillStyle = "rgba(255,255,255,0.35)"; g.fillRect(x + w * 0.14, 1150 - bh + 20, w * 0.1, bh - 40);
    g.fillStyle = cap; g.fillRect(x + w * 0.3, 1150 - bh - 90, w * 0.4, 90);
  }
  // A lipstick and an open compact.
  g.fillStyle = "#c9a25a"; g.fillRect(812, 1000, 70, 150);
  g.fillStyle = "#b4233c"; g.beginPath(); g.moveTo(820, 1000); g.lineTo(874, 1000); g.lineTo(874, 930); g.lineTo(820, 900); g.closePath(); g.fill();
  g.fillStyle = "#d9b36c"; g.beginPath(); g.ellipse(250, 1240, 120, 36, 0, 0, Math.PI * 2); g.fill();
  g.fillStyle = "#e9a0a0"; g.beginPath(); g.ellipse(250, 1236, 92, 24, 0, 0, Math.PI * 2); g.fill();
  ink(g, "冬の彩り", 61, 165, 150, "#fbeee4", "left", 875, 800);
  ink(g, "COLOURS OF WINTER", 73, 300, 48, "#e8c48a");
  ink(g, "ビューティー＆アクセサリー", 64, 1335, 60, "#fbeee4", "left", 870);
  ink(g, "BEAUTY & ACCESSORIES    /    04", 66, 1420, 36, "#d9a6ad");
}

/** Campaigns in the poster sheet, by column: the rally's sunset (graphics.ts poster()), gifts, new season, beauty. */
const CAMPAIGNS = 4, GIFTS = 1, SEASON = 2, BEAUTY = 3;
/** Four campaigns side by side in one sheet; null without a canvas. */
function posterMaterial() {
  const canvas = typeof document === "undefined" ? null : document.createElement("canvas") as HTMLCanvasElement;
  const paint = canvas?.getContext("2d");
  if (!canvas || !paint || typeof paint.createLinearGradient !== "function") return null;
  const sheet = 0.36;
  canvas.width = Math.ceil(CAMPAIGNS * 1000 * sheet); canvas.height = Math.ceil(1460 * sheet);
  for (let v = 0; v < CAMPAIGNS; v++) {
    paint.save(); paint.translate(v * 1000 * sheet, 0); paint.scale(sheet, sheet);
    paint.beginPath(); paint.rect(0, 0, 1000, 1460); paint.clip();
    if (v === 0) poster(paint, 0); else if (v === GIFTS) giftPoster(paint); else if (v === SEASON) seasonPoster(paint); else beautyPoster(paint);
    paint.restore();
  }
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  return new THREE.MeshBasicMaterial({ map, toneMapped: false, name: "astra-depato-posters" });
}

/**
 * Long bare stretches of a floor's walls get the rally's treatment of a plain wall: framed campaign posters in
 * dark alloy cases at a steady pitch (concourse.ts piers and exhibit cases). A stretch is bare when no counter,
 * sign, frame or door stands within a metre of it; the posters hang in the floor's own group.
 */
function wallPosters(display: THREE.InstancedMesh, store: THREE.Object3D, level: Level, look: StoreLook): THREE.Group | null {
  const shell = store.getObjectByName(`retail-shell-${level.level}`) as THREE.Mesh | undefined;
  const floor = store.getObjectByName(`retail-floor-${level.level}`) as THREE.Mesh | undefined;
  const group = display.parent;
  if (!shell || !floor || !group) return null;
  // Full-height wall faces of this floor, deduplicated (each face is two triangles).
  const pos = shell.geometry.getAttribute("position"), index = shell.geometry.getIndex();
  const vertex = (i: number) => new THREE.Vector3().fromBufferAttribute(pos, index ? index.getX(i) : i).applyMatrix4(shell.matrixWorld);
  const walls = new Map<string, { n: THREE.Vector3; t: THREE.Vector3; d: number; a: number; b: number }>();
  const triangles = (index?.count ?? pos.count) / 3;
  for (let k = 0; k < triangles; k++) {
    const [v0, v1, v2] = [vertex(k * 3), vertex(k * 3 + 1), vertex(k * 3 + 2)];
    const n = new THREE.Vector3().crossVectors(v1.clone().sub(v0), v2.clone().sub(v0)).normalize();
    if (Math.abs(n.y) > 0.05) continue;
    const low = Math.min(v0.y, v1.y, v2.y), high = Math.max(v0.y, v1.y, v2.y);
    if (low > level.y + 0.3 || high < level.y + 2.2) continue;
    n.y = 0; n.normalize();
    const t = new THREE.Vector3(-n.z, 0, n.x);
    const along = [v0, v1, v2].map((v) => v.dot(t));
    const a = Math.min(...along), b = Math.max(...along), d = v0.dot(n);
    const key = [n.x, n.z, d, a, b].map((x) => Math.round(x * 20)).join(",");
    if (!walls.has(key)) walls.set(key, { n, t, d, a, b });
  }
  // What already stands against the walls: counters (by their boxes) and every other fitting of this floor.
  const obstacles: THREE.Box3[] = [];
  const m = new THREE.Matrix4(), box = new THREE.Box3(), unit = new THREE.Box3(new THREE.Vector3(-0.5, -0.5, -0.5), new THREE.Vector3(0.5, 0.5, 0.5));
  for (let i = 0; i < display.count; i++) {
    display.getMatrixAt(i, m);
    obstacles.push(unit.clone().applyMatrix4(m.premultiply(display.matrixWorld)));
  }
  group.traverse((o) => {
    if (!(o instanceof THREE.Mesh) || o === display || o instanceof THREE.InstancedMesh || !/^retail-/.test(o.name)) return;
    if (/^retail-(bays|downlights|shell|floor|apron)-/.test(o.name)) return;
    const p = o.geometry.getAttribute("position"), v = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld);
      if (v.y > level.y + 0.05 && v.y < level.y + 2.4) obstacles.push(new THREE.Box3(v.clone(), v.clone()));
    }
  });
  const down = new THREE.Raycaster(), spots: THREE.Matrix4[] = [];
  const clear = (c: THREE.Vector3, t: THREE.Vector3) => {
    box.makeEmpty().expandByPoint(c.clone().addScaledVector(t, -POSTER_W / 2 - 0.4)).expandByPoint(c.clone().addScaledVector(t, POSTER_W / 2 + 0.4));
    box.min.y = level.y + 0.2; box.max.y = level.y + 2.3;
    box.expandByVector(new THREE.Vector3(1, 0, 1));
    return !obstacles.some((o) => o.intersectsBox(box));
  };
  // The wall the main aisle runs into, at either end: a large campaign panel centred on the aisle, in the floor's
  // own campaign (aisleCampaign), where the wall is bare a step either side of it. The wall posters keep clear of it.
  const plan = store.userData.astraDepato as DepatoPlan;
  const ends: Array<{ wall: { n: THREE.Vector3; d: number }; s: number; spot: THREE.Matrix4; back: THREE.Matrix4 }> = [];
  for (const wall of walls.values()) {
    const { n, t, d, a, b } = wall;
    if (Math.abs(n.z) < 0.99) continue;
    const s = new THREE.Vector3(plan.aisleX, 0, 0).dot(t);
    if (s - a < END_BACK_W / 2 + 0.3 || b - s < END_BACK_W / 2 + 0.3) continue;
    const c = n.clone().multiplyScalar(d).addScaledVector(t, s);
    c.y = level.y + END_Y;
    down.set(c.clone().addScaledVector(n, 0.8), new THREE.Vector3(0, -1, 0));
    down.far = END_Y + 0.3;
    if (!down.intersectObject(floor, false).length) continue;
    box.makeEmpty().expandByPoint(c.clone().addScaledVector(t, -END_BACK_W / 2 - 0.3)).expandByPoint(c.clone().addScaledVector(t, END_BACK_W / 2 + 0.3).addScaledVector(n, 0.6));
    box.min.y = level.y + 0.2; box.max.y = level.y + 2.3;
    if (obstacles.some((o) => o.intersectsBox(box))) continue;
    const turn = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), n), k = END_W / POSTER_W;
    const back = new THREE.Matrix4().compose(c.clone().addScaledVector(n, 0.012), turn, new THREE.Vector3(1, 1, 1));
    ends.push({ wall, s, back, spot: new THREE.Matrix4().compose(c.addScaledVector(n, CASE_DEPTH / 2 + 0.012), turn, new THREE.Vector3(k, k, 1)) });
  }
  for (const { n, t, d, a, b } of walls.values()) {
    if (b - a < POSTER_W + 1.6) continue;
    const count = Math.floor((b - a - 1.2) / POSTER_PITCH) + 1;
    for (let j = 0; j < count; j++) {
      const s = (a + b) / 2 + (j - (count - 1) / 2) * POSTER_PITCH;
      if (ends.some((e) => e.wall.n.equals(n) && e.wall.d === d && Math.abs(e.s - s) < END_BACK_W / 2 + POSTER_W / 2 + 0.4)) continue;
      const c = n.clone().multiplyScalar(d).addScaledVector(t, s);
      c.y = level.y + POSTER_Y;
      // Only the face that looks into the store: the floor lies a step out from it.
      down.set(c.clone().addScaledVector(n, 0.8), new THREE.Vector3(0, -1, 0));
      down.far = POSTER_Y + 0.3;
      if (!down.intersectObject(floor, false).length || !clear(c, t)) continue;
      const turn = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), n);
      spots.push(new THREE.Matrix4().compose(c.addScaledVector(n, CASE_DEPTH / 2), turn, new THREE.Vector3(1, 1, 1)));
    }
  }
  // Wall posters rotate the first three campaigns; the aisle-end panels show the floor's own.
  const campaigns = spots.map((_, i) => i % 3);
  for (const { spot } of ends) { spots.push(spot); campaigns.push(aisleCampaign(level.categories)); }
  if (!spots.length) return null;
  const out = new THREE.Group();
  out.name = `astra-depato-posters-${level.level}`;
  const cases = new THREE.InstancedMesh(new THREE.BoxGeometry(POSTER_W + 2 * CASE_LIP, POSTER_H + 2 * CASE_LIP, CASE_DEPTH), look.cases, spots.length);
  spots.forEach((s, i) => cases.setMatrixAt(i, s));
  cases.computeBoundingSphere();
  out.add(cases);
  if (look.posters) {
    // One merged face per case; neighbours along a wall show different campaigns in turn.
    const faces = spots.map((s, i) => {
      const g = new THREE.PlaneGeometry(POSTER_W, POSTER_H).translate(0, 0, CASE_DEPTH / 2 + 0.004);
      const uv = g.getAttribute("uv");
      for (let k = 0; k < uv.count; k++) uv.setX(k, (uv.getX(k) + campaigns[i]!) / CAMPAIGNS);
      return g.applyMatrix4(s);
    });
    // Behind each aisle-end panel, a wall graphic in its campaign's ground colour (one texel of the sheet's plain
    // top corner), so the aisle ends in a block of the floor's own colour.
    for (const { back } of ends) {
      const g = new THREE.PlaneGeometry(END_BACK_W, END_BACK_H);
      const uv = g.getAttribute("uv"), campaign = aisleCampaign(level.categories);
      for (let k = 0; k < uv.count; k++) uv.setXY(k, (campaign + 0.97) / CAMPAIGNS, 0.985);
      faces.push(g.applyMatrix4(back));
    }
    const merged = new THREE.BufferGeometry();
    merged.setAttribute("position", new THREE.Float32BufferAttribute(faces.flatMap((g) => [...g.toNonIndexed().getAttribute("position").array]), 3));
    merged.setAttribute("uv", new THREE.Float32BufferAttribute(faces.flatMap((g) => [...g.toNonIndexed().getAttribute("uv").array]), 2));
    faces.forEach((g) => g.dispose());
    out.add(new THREE.Mesh(merged, look.posters));
  }
  out.traverse((o) => { o.userData.astraDepato = true; });
  return out;
}

/**
 * The aisle-end campaign panel (the poster sheet's proportion, 1.15 m wide) on a wall graphic END_BACK_W wide in the
 * campaign's ground colour, from just above the wall's skirt to its accent band.
 */
const END_W = 1.15, END_Y = 1.35, END_BACK_W = 3.4, END_BACK_H = 1.8;

/**
 * The campaign a floor shows at the end of its main aisle, from its tenants' listed categories: gifts on a food
 * floor, beauty where cosmetics and small goods make up much of the floor, the new season on a fashion floor.
 */
export function aisleCampaign(categories: Array<string | null>): number {
  const named = categories.filter((c): c is string => !!c);
  const food = FASCIA[2]![0];
  if (named.filter((c) => food.test(c)).length * 2 > named.length) return GIFTS;
  return named.filter((c) => bayGoods(c) !== "garments").length >= named.length * 0.4 ? BEAUTY : SEASON;
}

/** The back poster on a directory stand (interior.ts: a 1.56 × 1.96 m frame, 0.085 m deep, centred 0.98 m up). */
const DIRECTORY_POSTER_H = 1.78, DIRECTORY_POSTER_W = DIRECTORY_POSTER_H / 1.46;
/** How far a stand's frame steps back behind its directory face (half its depth, plus a hair). */
const STAND_SET_BACK = 0.05;

/**
 * interior.ts centres a bare-backed directory stand's frame box on its directory face, so the floor list sinks into
 * the frame and only its top row shows above it: from the front the stand reads as a blank brown box. Step each
 * stand's frame box back behind its face (frame vertices only, in the floor group's plan coordinates).
 */
function clearDirectoryFaces(mesh: THREE.Mesh, plan: DepatoPlan, level: Level): () => void {
  const stands = (plan.directories ?? []).filter((d) => d.level === level.level);
  const position = mesh.geometry.getAttribute("position") as THREE.BufferAttribute;
  if (!stands.length) return () => {};
  const original = (position.array as Float32Array).slice();
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i), y = position.getY(i) - level.y, z = position.getZ(i);
    for (const { x: sx, z: sz, yaw } of stands) {
      const nx = Math.sin(yaw), nz = Math.cos(yaw);
      const depth = (x - sx) * nx + (z - sz) * nz, across = (x - sx) * nz - (z - sz) * nx;
      if (Math.abs(depth) > 0.045 || Math.abs(across) > 0.8 || y < -0.01 || y > 1.97) continue;
      position.setXYZ(i, x - nx * STAND_SET_BACK, position.getY(i), z - nz * STAND_SET_BACK);
      break;
    }
  }
  position.needsUpdate = true;
  mesh.geometry.computeBoundingSphere();
  return () => { (position.array as Float32Array).set(original); position.needsUpdate = true; mesh.geometry.computeBoundingSphere(); };
}

/**
 * A directory stand's bare back read as a blank brown board: the rally puts a campaign poster on the back of a
 * double-sided stand (concourse.ts exhibit cases), so each one gets a full-height poster, one merged draw per floor.
 */
function directoryBacks(plan: DepatoPlan, level: Level, look: StoreLook): THREE.Mesh | null {
  const stands = (plan.directories ?? []).filter((d) => d.level === level.level);
  if (!stands.length || !look.posters) return null;
  const positions: number[] = [], uvs: number[] = [];
  stands.forEach(({ x, z, yaw }, i) => {
    // The directory face looks along (sin yaw, cos yaw); the poster faces the other way, just proud of the frame
    // (stepped back by clearDirectoryFaces).
    const g = new THREE.PlaneGeometry(DIRECTORY_POSTER_W, DIRECTORY_POSTER_H).toNonIndexed()
      .rotateY(yaw + Math.PI).translate(x - Math.sin(yaw) * (STAND_SET_BACK + 0.048), level.y + 0.98, z - Math.cos(yaw) * (STAND_SET_BACK + 0.048));
    const uv = g.getAttribute("uv");
    for (let k = 0; k < uv.count; k++) uvs.push((uv.getX(k) + ((i + 1) % 3)) / CAMPAIGNS, uv.getY(k));
    positions.push(...g.getAttribute("position").array);
    g.dispose();
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  const mesh = new THREE.Mesh(geometry, look.posters);
  mesh.name = `astra-depato-directory-backs-${level.level}`;
  mesh.userData.astraDepato = true;
  return mesh;
}

/** Soffit and walls of one floor shell, told apart by the face normal; `astraFloor` is the floor's height. */
function shellMaterial(lampGLSL: string) {
  return new THREE.ShaderMaterial({
    name: "astra-depato-shell",
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      attribute float astraFloor;
      varying vec3 world, n;
      varying float rise;
      void main(){
        vec4 wp = modelMatrix*vec4(position,1.);
        world = wp.xyz;
        rise = wp.y-astraFloor;
        n = normalize(mat3(modelMatrix)*normal);
        gl_Position = projectionMatrix*viewMatrix*wp;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 world, n;
      varying float rise;
      ${astraNoiseGLSL}${lampGLSL}
      void main(){
        vec3 N = normalize(n);
        if (!gl_FrontFacing) N = -N;
        vec2 p = world.xz;
        float dist = distance(world, cameraPosition);
        float down = smoothstep(.85,.95,abs(N.y));
        // Soffit: the rally arcade's cool slatted ceiling (arcade frames): grey-blue slats along the aisle with deep
        // dark gaps every .402 m, lit close to the luminaire runs and falling away between them.
        float across = p.x, along = p.y;
        float w = fwidth(across);
        float grain = noise(vec2(along*1.3, across*23.))*.2+noise(vec2(along*9., across*61.))*.08;
        float bd = abs(fract(across/.402)-.5)*.402;
        float gap = 1.-smoothstep(.055-w, .055+w, bd);
        float board = .92+.1*noise(vec2(floor(across/.402)*7.1, floor(along/2.4)));
        vec3 slat = vec3(.1,.113,.125)*(.86+grain*.6)*board;
        vec3 soffit = mix(slat, vec3(.012,.015,.019), gap)*(.45+1.1*exp(-rowDist(p)*1.15));
        // Walls: rally ivory on a 0.41 m dark alloy skirt with a steel lip, the gold line at 2.03 m and a calm navy band.
        float h = rise, aa = max(fwidth(h), .004);
        vec3 wall = vec3(.69,.66,.58)*(.92+.1*noise(vec2(p.x+p.y, h)*6.));
        wall = mix(wall, vec3(.051,.075,.087), 1.-smoothstep(.41-aa,.41+aa,h));
        wall = mix(wall, vec3(.5,.55,.55), smoothstep(.41-aa,.41+aa,h)*(1.-smoothstep(.435-aa,.435+aa,h)));
        wall = mix(wall, vec3(.77,.42,.07), smoothstep(2.012-aa,2.012+aa,h)*(1.-smoothstep(2.057-aa,2.057+aa,h)));
        wall = mix(wall, vec3(.05,.09,.2), smoothstep(2.087-aa,2.087+aa,h)*(1.-smoothstep(2.237-aa,2.237+aa,h)));
        // The rally's indoor light field on the walls: bay pools, a cross wash, the darker foot.
        float bay = .5+.5*cos(p.y*1.570796), wash = pow(max(0.,cos(p.x*1.81)),12.);
        float roll = .78+.22*bay+.19*wash;
        float up = .76+.11*abs(N.z);
        vec3 white = vec3(1.,.985,.95);
        wall *= (.28+roll*up)*(.62+.38*smoothstep(0.,.36,h))*mix(white, vec3(1.42,.91,.55), .12);
        vec3 c = mix(wall, soffit, down*step(N.y, 0.));
        c = mix(c, white*.26, smoothstep(5.,48.,dist)*.33);
        gl_FragColor = vec4(c, 1.);
        #include <colorspace_fragment>
      }`,
  });
}

/** Honed stone: the rally's 0.72 m bordered tile in a grey store stone, with pools under the luminaires. */
function floorMaterial(lampGLSL: string) {
  return new THREE.ShaderMaterial({
    name: "astra-depato-floor",
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      varying vec3 world;
      void main(){
        vec4 wp = modelMatrix*vec4(position,1.);
        world = wp.xyz;
        gl_Position = projectionMatrix*viewMatrix*wp;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 world;
      ${astraNoiseGLSL}${lampGLSL}
      void main(){
        vec2 p = world.xz;
        vec3 V = normalize(cameraPosition-world);
        float dist = distance(world, cameraPosition);
        float mott = noise(p*3.)*.3+noise(p*19.)*.24+noise(p*84.)*.46;
        float grain = mix(hash(floor(p*390.)),.5,smoothstep(.002,.014,length(fwidth(p))));
        vec2 gv = p/.72;
        vec2 px = (.5-abs(fract(gv)-.5))/max(fwidth(gv),vec2(.0001));
        float grout = 1.-smoothstep(.18,.84,min(px.x,px.y));
        float tone = .8+.12*grain+.05*mott+.075*hash(floor(gv))-.17*grout;
        vec3 tile = vec3(.225,.222,.215)*tone;
        // Pools under each cased luminaire, a soft wash between the rows.
        float r = rowDist(p), a = alongDist(p);
        float pool = exp(-r*r*.55-a*a*.18);
        tile *= .5+.62*pool+.1*exp(-r*.6);
        float fres = pow(1.-abs(V.y),3.);
        tile += vec3(1.,.86,.62)*pool*(.02+.18*fres);
        tile = mix(tile, vec3(1.,.985,.95)*.26, smoothstep(5.,48.,dist)*.33);
        gl_FragColor = vec4(tile, 1.);
        #include <colorspace_fragment>
      }`,
  });
}

/**
 * The rally's indoor finish (kit.ts finishMaterial, as astraKit rallyFinish) for instanced counters and goods,
 * keeping the instance colours; an instance colour above 1 is a lamp and draws at that colour.
 */
function counterMaterial(vertexColors: boolean) {
  const finish = rallyFinish("paint", 0xffffff, { vertexColors, name: vertexColors ? "astra-depato-flights" : "astra-depato-display" });
  const ivory = new THREE.Color(IVORY), mirror = new THREE.Color(MIRROR);
  // Showcase walls (ivory boxes over 2 m, standing on the floor) are finished like the rally's piers and the
  // store walls: a dark alloy skirt with a steel lip, the gold line and the navy band, by height up the box.
  finish.vertexShader = finish.vertexShader
    .replace("varying vec3 col, n, world;", "varying vec3 col, n, world;\n      varying float rise, tall, across, wide;")
    .replace("vec4 local = vec4(position,1.);", `vec4 local = vec4(position,1.);
        rise = 0.; tall = 0.; across = 0.; wide = 0.;
        #ifdef USE_INSTANCING
          tall = length(instanceMatrix[1].xyz);
          rise = (position.y+.5)*tall;
          float sx = length(instanceMatrix[0].xyz), sz = length(instanceMatrix[2].xyz);
          across = sx > sz ? position.x : position.z; wide = max(sx, sz);
        #endif`);
  finish.fragmentShader = finish.fragmentShader
    .replace("varying vec3 col, n, world;", "varying vec3 col, n, world;\n      varying float rise, tall, across, wide;")
    .replace("vec3 albedo = base*col;", `vec3 albedo = base*col;
        bool lamp = max(col.r, max(col.g, col.b)) > 1.01;
        bool mirror = tall > 0. && distance(col, vec3(${mirror.r.toFixed(4)},${mirror.g.toFixed(4)},${mirror.b.toFixed(4)})) < .02;
        if (tall > 2. && distance(col, vec3(${ivory.r.toFixed(4)},${ivory.g.toFixed(4)},${ivory.b.toFixed(4)})) < .02) {
          float aa = max(fwidth(rise), .004);
          albedo = mix(albedo, vec3(.051,.075,.087), 1.-smoothstep(.41-aa,.41+aa,rise));
          albedo = mix(albedo, vec3(.5,.55,.55), smoothstep(.41-aa,.41+aa,rise)*(1.-smoothstep(.435-aa,.435+aa,rise)));
          albedo = mix(albedo, vec3(.77,.42,.07), smoothstep(2.012-aa,2.012+aa,rise)*(1.-smoothstep(2.057-aa,2.057+aa,rise)));
          albedo = mix(albedo, vec3(.05,.09,.2), smoothstep(2.087-aa,2.087+aa,rise)*(1.-smoothstep(2.237-aa,2.237+aa,rise)));
        }`)
    .replace("c = mix(c, white*.26", `if (lamp) c = albedo;
        if (mirror) {
          // Pale glass: the lit store above it reflected lighter at the top, two diagonal sheens that slide as the
          // eye moves, and a dark bevel where it meets the ivory board.
          float v = clamp(rise/max(tall,.01), 0., 1.), slide = (V.x+V.z)*.18;
          float d = across*1.7-(v-.5)*1.1+slide;
          float sheen = exp(-pow((d+.12)/.075, 2.))*.5+exp(-pow((d-.16)/.03, 2.))*.32;
          vec3 glassC = mix(vec3(.30,.36,.39), vec3(.62,.68,.71), smoothstep(.05,.95,v));
          glassC += vec3(1.,.98,.94)*sheen+white*.18*f;
          float edge = min((.5-abs(across))*wide, min(rise, tall-rise));
          c = mix(vec3(.07,.075,.08), glassC, smoothstep(.006,.016,edge));
        }
        c = mix(c, white*.26`);
  return finish;
}
