// Astra parity (2026-12-14 JST, #2204): department-store interiors (`?next=1`) in the Yamanote rally's look.
// The shared depato builder (stations/ikebukuro/scene/depato/interior.ts, used by every Shinjuku and Ikebukuro
// store) loads each floor's visuals on approach and drops them on leaving, so this dresser runs on every skin
// pass and dresses the floor meshes that joined since the last one, by the names the builder gives them:
// - shell (2026-12-16 JST): a warm matte plaster ceiling with fine shadow-gap reveals, lit under the luminaire
//   rows and never falling to black; satin ivory walls on a slim dark bronze skirting with a champagne lip and a
//   shadow-gap reveal at 2.4 m (a department-store finish rather than the rally's gold line and navy band);
// - the flat downlight discs and ceiling ribs give way to rows of cased luminaires (astraKit luminaires());
// - floor: honed warm limestone on a 0.6 m module with hairline joints, soft pools under the luminaires and
//   contact occlusion baked per floor from the floor's own outline and the counters standing on it (floorShade);
// - counters and fascias: bodies in their tenant's fascia paint or dark walnut lacquer with a shadow reveal under
//   the top, a soft warm undercase glow and a dark kick with a champagne line (all in the counter shader, no extra
//   boxes); champagne metal posts and lips; back boards drawn as framed joinery (backlit washi with kumiko, fluted
//   walnut, honed stone, oak slats) divided by fine mullions, varied by tenant listing (counterMaterial).
// Look only: tenant names, sign text, counter positions, floor geometry, walk and routing are untouched. Every
// change returns a restore, and `?skin=legacy` never runs the dresser.
import * as THREE from "three";
import { astraNoiseGLSL } from "./astraSkin.ts";
import { ink, poster } from "../../../../stations/shared/yamanote/graphics.ts";
import { FIXTURE_PITCH, LAMP_LENGTH, ROW_PITCH, ceilingIndex, luminaireGrid, luminaires, rallyFinish } from "./astraKit.ts";
import { jewelShowcases, showcaseGLSL } from "./astraShowcase.ts";
import { footwearIslands, footwearMesh } from "./astraFootwear.ts";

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

/**
 * Finish codes (2026-12-16 JST): instance colours the counter shader (counterMaterial) recognises exactly and draws
 * as a finish instead of flat paint. LACQUER: dark walnut lacquer with a clear-coat sheen. CHAMPAGNE: brushed
 * champagne metal for posts, lips and edges. The four PANEL_* codes are back boards drawn as framed joinery,
 * divided into bays by fine mullions: backlit washi with a kumiko lattice, fluted walnut, honed stone, oak slats.
 */
const LACQUER = 0x3a261c, CHAMPAGNE = 0xb39b76;
const PANEL_WASHI = 0xd8c6a5, PANEL_FLUTE = 0x4c3122, PANEL_STONE = 0x8a8174, PANEL_SLAT = 0x9b7650;
const PANELS = [PANEL_WASHI, PANEL_FLUTE, PANEL_STONE, PANEL_SLAT];
/** Plain cloth for a dining counter's tall doorway panel, by listing: indigo, deep green, undyed, charcoal (no text). */
const NOREN = [0x26324a, 0x2e3d35, 0xbdb4a3, 0x2f2c2a];
/**
 * The mirror inset on a showcase's ivory back panel: pale cool glass. The counter finish draws this exact colour as
 * glass (a lighter top, a diagonal sheen, a dark bevel) so it reads as a mirror, not a blank board.
 */
const MIRROR = 0x8fa4aa;
/** Rally palette (inventory §1; arcade.ts, market.ts); the brass is muted so thin posts read as fittings, not orange paint. */
const WALNUT = 0x5a3b2a, BRASS = 0x9c7a52, CREAM = 0xe1c7a4, IVORY = 0xd9d4c6, FRAME = 0x59443b;
/** Store lamps: a neutral warm white (about 3500 K) rather than the rally's cool night runs, bright enough to read as linear runs. */
const STORE_LAMP = new THREE.Color(0xfff3e4).multiplyScalar(2.3);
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
/**
 * Lit instances carry a colour above 1: the counter finish draws them as lamps. A soft warm white just over 1
 * (the old paper ×2.1 printed as a saturated orange line).
 */
const LIT = new THREE.Color(0xfff1dc).multiplyScalar(1.1);
/**
 * A counter takes its tenant's fascia paint, deepened toward walnut so the body reads as lacquered timber under
 * its top; the reveal, undercase glow and kick come from the counter shader, so a long aisle reads bay by bay
 * without a row of identical lit strips.
 */
const counterBody = (paint: THREE.Color) => paint.clone().lerp(new THREE.Color(WALNUT), 0.35).multiplyScalar(0.82);

const wrap = (a: number, period: number) => ((a % period) + period) % period;
/** A colour literal for GLSL in the working (linear) space. */
const lin = (hex: number) => { const c = new THREE.Color(hex); return `vec3(${c.r.toFixed(4)},${c.g.toFixed(4)},${c.b.toFixed(4)})`; };

/** Per store: the shared materials of its dressed floors (a floor with contact occlusion takes its own floor material from `lampGLSL`). */
interface StoreLook { alongOffset: number; lampGLSL: string; glass: THREE.ShaderMaterial; shell: THREE.ShaderMaterial; floor: THREE.ShaderMaterial; display: THREE.ShaderMaterial; flights: THREE.ShaderMaterial;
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
  const market = store.name === "depato-interior:seibu-ikebukuro" && level.level === "B1";
  switch (kind) {
    case "shell": {
      const geometry = mesh.geometry;
      const count = geometry.attributes.position!.count;
      geometry.setAttribute("astraFloor", new THREE.BufferAttribute(new Float32Array(count).fill(level.y), 1));
      const material = market ? shellMaterial(look.lampGLSL, true) : look.shell;
      const d = swap(mesh, material, () => geometry.deleteAttribute("astraFloor"));
      if (market) d.release = () => material.dispose();
      return d;
    }
    case "floor": {
      // Honed stone on every tier: the rally kit's blurred mirror printed blotchy streaks on this tile. The floor's
      // own contact occlusion (walls and counters standing on it) grounds the fixtures at no draw cost.
      const shade = floorShade(mesh, store, level, highQuality);
      if (!shade) return swap(mesh, look.floor);
      const material = floorMaterial(look.lampGLSL, shade, market ? plan.aisleX : undefined);
      const d = swap(mesh, material);
      return { mesh, undo: d.undo, release: () => { material.dispose(); shade.texture.dispose(); } };
    }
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
      // Store runs in a neutral warm white: recolour the kit's diffusers (the only colours above 1).
      const color = fixtures.geometry.getAttribute("color") as THREE.BufferAttribute;
      for (let i = 0; i < color.count; i++) if (color.getX(i) > 1) color.setXYZ(i, STORE_LAMP.r, STORE_LAMP.g, STORE_LAMP.b);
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
      const d = dressDisplay(mesh, store, level, look, highQuality, market);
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
/** Phone only: soft powder paper tones for a beauty island's single cosmetic box (counterMaterial draws them as a lidded pack). */
const BEAUTY_PACKS = [0xe6d2cd, 0xd7cad6, 0xcdd8d2];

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
 * Counters and fascias: the old instances recoloured to lacquer, champagne metal, cream and the finish codes the
 * counter shader draws as joinery, plus a slim soft lit line under each fascia, in one replacement draw.
 */
function dressDisplay(mesh: THREE.InstancedMesh, store: THREE.Object3D, level: Level, look: StoreLook, highQuality: boolean, market: boolean): Dressed {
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
  const walnut = new THREE.Color(WALNUT), cream = new THREE.Color(CREAM), ivory = new THREE.Color(IVORY);
  const lacquer = new THREE.Color(LACQUER), champagne = new THREE.Color(CHAMPAGNE);
  // The tenant listing whose sign hangs nearest a piece (plan distance), for finishes that vary bay by bay.
  const listingNear = (at: THREE.Vector3, reach: number) => {
    let best = reach, listing: number | undefined;
    for (const [centre, l] of plates) {
      const d = Math.hypot(centre.x - at.x, centre.z - at.z);
      if (d < best) { best = d; listing = l; }
    }
    return listing;
  };
  // A back board's joinery: one of the four panel finishes, by its tenant's listing (else by instance), so a run of
  // kiosks alternates washi, fluted walnut, stone and oak rather than repeating one blank board.
  const panelFor = (at: THREE.Vector3, index: number) => new THREE.Color(PANELS[(listingNear(at, 2) ?? index) % PANELS.length]!);
  // Menu panel frames (plan centres): a panel's face stands just proud of its frame, on the side it looks out to.
  const menuFrames: THREE.Vector3[] = [];
  for (let i = 0; i < mesh.count; i++) {
    mesh.getColorAt(i, c);
    if (!near(c, MENU_FRAME)) continue;
    mesh.getMatrixAt(i, m);
    menuFrames.push(new THREE.Vector3().setFromMatrixPosition(m));
  }
  const buried = buriedSeats(mesh, level);
  // Jewel and watch cases (astraShowcase.ts): their stock frame and boxes give way to velvet, gold and stones.
  const showcases = jewelShowcases(mesh, store, level, highQuality);
  // Women's shoe islands (astraFootwear.ts): their nine stock boxes give way to sculpted shoes in one extra draw.
  const footwear = footwearIslands(mesh, store, level, highQuality);
  for (let i = 0; i < mesh.count; i++) {
    if (buried.has(i) || showcases.skip.has(i) || footwear.skip.has(i)) continue;
    mesh.getMatrixAt(i, m);
    mesh.getColorAt(i, c);
    m.decompose(p, q, s);
    const thin = Math.min(s.x, s.y, s.z) < 0.07;
    let color = c.clone();
    const level0 = p.y - level.y;
    // A dining counter's full-height back (frontage-display.ts: trim, 0.07 m deep, floor to fascia) printed as a
    // massive blank brown board: framed joinery with a lacquer dado behind the counter (counterMaterial).
    const tallBack = s.y > 1.5 && Math.min(s.x, s.z) <= 0.08 && Math.max(s.x, s.z) > 0.8 && level0 - s.y / 2 < 0.05;
    if ((near(c, accent) || near(c, trim)) && tallBack) color = panelFor(p, i);
    // Posts, lips and rails: champagne metal; larger trim pieces and a case's low plinth: dark walnut lacquer.
    else if (near(c, accent) || near(c, trim)) {
      const plinth = s.y <= 0.1 && level0 - s.y / 2 < 0.02 && Math.min(s.x, s.z) > 0.7;
      color = thin && !plinth ? champagne.clone() : lacquer.clone();
    }
    else if (near(c, counter)) color = ivory.clone();
    else if (band && near(c, band) && s.y < 0.2) color = cream.clone();
    // The stock back panels (frontage-display.ts): the pale mint board with its grey inset read as blank light
    // boxes, the food board's bright cream as a second light box over the goods. They become an ivory back with
    // a glass mirror inset, and (below) framed joinery.
    else if (thin && level0 > 1 && (near(c, "#e2f4ef") || near(c, "#c4e1da"))) color = ivory.clone();
    else if (thin && level0 > 1 && near(c, "#a1b9bd")) color = new THREE.Color(MIRROR);
    // The food board (then a plain walnut slab between the posts, repeated down the hall) is framed joinery.
    else if (thin && level0 > 1 && near(c, "#ffe2af")) color = panelFor(p, i);
    // A fashion bay's paper-white back board printed as the brightest, blankest thing on the floor, even in ivory:
    // framed joinery in the bay's panel finish, with the bay's garments hung in front of it.
    else if (thin && level0 > 1 && near(c, "#fdf0da")) color = panelFor(p, i);
    // A food counter's goods-coloured front panel printed as a flat swatch (then flat cedar slats): fluted walnut
    // in a champagne frame.
    else if (s.x < 0.03 && s.y > 0.45 && s.y < 0.55 && level0 > 0.4 && level0 < 0.55) color = new THREE.Color(PANEL_FLUTE);
    // A dining counter's tall doorway panel: plain cloth in one of four quiet dyes by listing (no text).
    else if (near(c, "#e6bc88") && Math.abs(s.y - 1.9) < 0.01) color = new THREE.Color(NOREN[(listingNear(p, 2) ?? i) % NOREN.length]!);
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
    // The B1 cases have a broad canopy, not the narrow signs on the cosmetics floors.
    // Keep the original strip under the canopy and let the lettering sit on a darker valance.
    if (market) {
      if (level0 > 1.6 && Math.abs(s.y - .29) < .001 && Math.abs(s.x - .98) < .001)
        color = counterBody(fasciaColor(level, listingNear(p, 1)));
      else if (near(c, "#ffda9d")) color = walnut;
      else if (near(c, "#fff2c2")) color = new THREE.Color(0xc4a273);
      else if (near(c, "#ffdf9a") || near(c, "#fff5d4") || near(c, "#ead8ba") || near(c, "#d6bd9b")) color = champagne;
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
    else if (!highQuality && isCosmeticBox(level0, s)) colors[colors.length - 1] = new THREE.Color(BEAUTY_PACKS[i % BEAUTY_PACKS.length]!);
    const axisAligned = Math.abs(q.w) > 0.999;
    if (!axisAligned) continue;
    // A counter's plinth (the low dark box at its foot) runs exactly as long as the body above it, so their end
    // faces share a plane and depth-fight into slanted wedges once the body is painted. Stand the plinth 1 cm
    // proud at both ends, as it already is along the sides.
    if (s.y <= 0.1 && level0 - s.y / 2 < 0.02 && Math.min(s.x, s.z) > 0.7 && Math.max(s.x, s.z) > 1) {
      const proud = s.clone().add(s.x > s.z ? new THREE.Vector3(0.02, 0, 0) : new THREE.Vector3(0, 0, 0.02));
      matrices[matrices.length - 1] = new THREE.Matrix4().compose(p, q, proud);
    }
    // A counter body (the arrival test's rule): its tenant's paint, deepened to a lacquer. The shadow reveal under
    // its top, the soft warm undercase glow and the dark kick with its champagne line are drawn by the counter
    // shader on every counter-sized body (no added boxes, so the phone budget gains room rather than spending it).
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
      // which blooms into a light box under the film: dark walnut lacquer instead.
      else if (level0 <= 1.2 && !near(c, counter)) colors[colors.length - 1] = lacquer.clone();
    }
    // A fascia board high on a counter: its sign's paint, a slim warm lit line under it and, off the phone budget,
    // a champagne edge top and bottom.
    if (isFasciaBoard(level0, s)) {
      const alongX = s.x > s.z;
      let best = 0.8, listing: number | undefined;
      for (const [centre, l] of plates) {
        const d = Math.hypot(centre.x - p.x, centre.z - p.z);
        if (d < best && Math.abs(centre.y - p.y) < 0.3) { best = d; listing = l; }
      }
      if (plates.length) colors[colors.length - 1] = fasciaColor(level, listing);
      // A slim soft lit line tucked under the board (it was a 22 mm saturated strip).
      add(p.x, p.y - s.y / 2 - 0.009, p.z, alongX ? s.x * 0.96 : s.x + 0.02, 0.01, alongX ? s.z + 0.02 : s.z * 0.96, LIT);
      if (highQuality) for (const edge of [1, -1]) {
        add(p.x, p.y + edge * (s.y / 2 - 0.006), p.z, s.x + 0.012, 0.014, s.z + 0.012, champagne);
      }
    }
  }
  for (const [matrix, color] of showcases.pieces) { matrices.push(matrix); colors.push(color); }
  if (WALL_BAY_FLOORS.has(`${store.name.slice("depato-interior:".length)}:${level.level}`)) {
    wallBays(mesh, store, level, highQuality, add);
  }
  const twin = new THREE.InstancedMesh(mesh.geometry, market ? counterMaterial(false, true) : look.display, matrices.length);
  matrices.forEach((matrix, i) => { twin.setMatrixAt(i, matrix); twin.setColorAt(i, colors[i]!); });
  twin.name = `astra-depato-display-${level.level}`;
  twin.computeBoundingSphere();
  twin.userData.astraDepato = true;
  mesh.parent!.add(twin);
  const shoes = footwear.shoes.length ? footwearMesh(footwear.shoes, `astra-depato-footwear-${level.level}`) : null;
  if (shoes) mesh.parent!.add(shoes);
  mesh.visible = false;
  return {
    mesh,
    undo: () => { twin.removeFromParent(); shoes?.removeFromParent(); mesh.visible = true; },
    // The geometry is the builder's; only the twin's own instance buffers are released. The shoes are all ours.
    release: () => {
      twin.removeFromParent(); twin.dispose();
      if (market) twin.material.dispose();
      if (shoes) { shoes.removeFromParent(); shoes.geometry.dispose(); (shoes.material as THREE.Material).dispose(); shoes.dispose(); }
    },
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
  for (let i = 0; i < colors.length; i += 3) colors.set(STORE_LAMP.toArray(), i);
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
    rowOffset, alongOffset, lampGLSL,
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
function shellMaterial(lampGLSL: string, market = false) {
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
        // Soffit: warm matte plaster with fine 10 mm shadow-gap reveals midway between the luminaire rows and every
        // 2.4 m along them, lit under the runs and easing (never to black) between them.
        float across = p.x, along = p.y;
        float r = rowDist(p);
        float wr = max(fwidth(r), .0015), wl = max(fwidth(along), .0015);
        float mid = abs(r-${(ROW_PITCH / 2).toFixed(2)});
        float dl = abs(fract(along/2.4+.5)-.5)*2.4;
        float reveal = max(1.-smoothstep(.005, .005+wr, mid), 1.-smoothstep(.005, .005+wl, dl));
        // Distant reveals fade rather than shimmer.
        reveal *= 1.-smoothstep(.01, .04, wl);
        vec3 plaster = vec3(.47,.45,.41)*(.96+.05*noise(p*.9)+.02*noise(p*7.));
        vec3 soffit = plaster*(.5+.55*exp(-r*r*.35))*(1.-.6*reveal);
        ${market ? /* glsl */ `
        // Oak acoustic battens across the recessed side bays, with a narrow cove at each edge.
        float channel = smoothstep(.55-wr,.59+wr,r)*(1.-smoothstep(1.57-wr,1.61+wr,r));
        float flute = .5+.5*cos(along*39.26991);
        float slat = mix(.67,smoothstep(.07,.35,flute),1.-smoothstep(.035,.10,wl));
        float cut = 1.-smoothstep(.012,.02+wl,dl);
        vec3 timber = mix(vec3(.068,.043,.026), vec3(.39,.255,.146), slat*(1.-.58*cut));
        float rim = min(abs(r-.55),abs(r-1.61));
        soffit = mix(soffit,timber*(.87+.16*noise(p*3.)),channel);
        soffit += vec3(1.,.75,.43)*(.34*exp(-rim*11.)+.78*(1.-smoothstep(.01,.018+wr,rim))*(1.-smoothstep(.02,.12,wr)));
        ` : ""}
        // Walls: satin ivory plaster on a slim dark bronze skirting with a champagne lip, and a shadow-gap reveal at 2.4 m.
        float h = rise, aa = max(fwidth(h), .003);
        vec3 wall = vec3(.66,.63,.57)*(.95+.06*noise(vec2(p.x+p.y, h)*6.));
        wall = mix(wall, vec3(.075,.058,.045), 1.-smoothstep(.1-aa,.1+aa,h));
        wall = mix(wall, vec3(.42,.35,.25), smoothstep(.1-aa,.1+aa,h)*(1.-smoothstep(.108-aa,.108+aa,h)));
        wall = mix(wall, vec3(.07,.06,.05), smoothstep(2.4-aa,2.4+aa,h)*(1.-smoothstep(2.415-aa,2.415+aa,h)));
        wall *= mix(1., .9, smoothstep(2.42, 2.6, h));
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

/** A floor's baked contact occlusion: R a tight contact term, G a wide soft one, over `box` (x, z, width, depth). */
interface FloorShade { texture: THREE.DataTexture; box: THREE.Vector4 }
/**
 * Occlusion texel size (m) and the largest texture side, per tier: the phone bakes a coarser grid (a quarter of the
 * texels, so a big floor like Tobu 1F stays cheap in time and memory); the blur reaches (m) are the same, so the
 * soft shadows keep their scale and the bilinear texture hides the coarser cell.
 */
const SHADE_GRID = { high: { cell: 0.1, max: 640 }, phone: { cell: 0.2, max: 320 } };
const SHADE_NEAR = 0.08, SHADE_WIDE = 0.34;

/**
 * Contact occlusion for one floor, from what really stands on it: everything outside the floor's own walking
 * outline (walls, wells) and the footprints of the builder's display boxes that meet the floor (counters, case
 * walls, posts). Two blurs give a tight contact line and a wide soft falloff. Deterministic; null without a
 * walking surface at the floor's level.
 */
function floorShade(floor: THREE.Mesh, store: THREE.Object3D, level: Level, highQuality: boolean): FloorShade | null {
  // The floor may join before its first render, when matrixWorld is still the identity: refresh it (and the display's).
  floor.updateWorldMatrix(true, false);
  const pos = floor.geometry.getAttribute("position"), index = floor.geometry.getIndex();
  const count = index?.count ?? pos.count;
  // Flat triangles as plan x, z pairs in one scratch array (at most two floats per vertex).
  const tris = new Float32Array(Math.floor(count / 3) * 6);
  let used = 0;
  const v = new THREE.Vector3();
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
  for (let k = 0; k + 2 < count; k += 3) {
    let flat = true;
    for (let j = 0; j < 3; j++) {
      v.fromBufferAttribute(pos, index ? index.getX(k + j) : k + j).applyMatrix4(floor.matrixWorld);
      if (Math.abs(v.y - level.y) > 0.05) { flat = false; break; }
      tris[used + j * 2] = v.x; tris[used + j * 2 + 1] = v.z;
    }
    if (!flat) continue;
    for (let j = 0; j < 6; j += 2) {
      minX = Math.min(minX, tris[used + j]!); maxX = Math.max(maxX, tris[used + j]!);
      minZ = Math.min(minZ, tris[used + j + 1]!); maxZ = Math.max(maxZ, tris[used + j + 1]!);
    }
    used += 6;
  }
  if (!used) return null;
  minX -= 0.8; minZ -= 0.8; maxX += 0.8; maxZ += 0.8;
  const grid = highQuality ? SHADE_GRID.high : SHADE_GRID.phone;
  const cell = Math.max(grid.cell, Math.max(maxX - minX, maxZ - minZ) / grid.max);
  const nx = Math.ceil((maxX - minX) / cell), nz = Math.ceil((maxZ - minZ) / cell);
  const solid = new Float32Array(nx * nz).fill(1);
  const cellOf = (x: number, n: number) => Math.min(n - 1, Math.max(0, Math.floor(x / cell)));
  for (let t = 0; t < used; t += 6) {
    const ax = tris[t]!, az = tris[t + 1]!, bx = tris[t + 2]!, bz = tris[t + 3]!, cx = tris[t + 4]!, cz = tris[t + 5]!;
    const area = (bx - ax) * (cz - az) - (bz - az) * (cx - ax);
    if (Math.abs(area) < 1e-9) continue;
    const inv = 1 / area;
    const i0 = cellOf(Math.min(ax, bx, cx) - minX, nx), i1 = cellOf(Math.max(ax, bx, cx) - minX, nx);
    const j0 = cellOf(Math.min(az, bz, cz) - minZ, nz), j1 = cellOf(Math.max(az, bz, cz) - minZ, nz);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const x = minX + (i + 0.5) * cell, z = minZ + (j + 0.5) * cell;
      const w0 = ((bx - x) * (cz - z) - (bz - z) * (cx - x)) * inv;
      const w1 = ((cx - x) * (az - z) - (cz - z) * (ax - x)) * inv;
      if (w0 >= -1e-6 && w1 >= -1e-6 && 1 - w0 - w1 >= -1e-6) solid[j * nx + i] = 0;
    }
  }
  const display = store.getObjectByName(`retail-display-${level.level}`);
  if (display instanceof THREE.InstancedMesh) {
    display.updateWorldMatrix(true, false);
    const m = new THREE.Matrix4(), box = new THREE.Box3(), unit = new THREE.Box3(new THREE.Vector3(-0.5, -0.5, -0.5), new THREE.Vector3(0.5, 0.5, 0.5));
    for (let i = 0; i < display.count; i++) {
      display.getMatrixAt(i, m);
      box.copy(unit).applyMatrix4(m.premultiply(display.matrixWorld));
      // Only what stands on the floor: its foot within 12 cm of the floor and at least 20 cm tall.
      if (box.min.y > level.y + 0.12 || box.min.y < level.y - 0.3 || box.max.y < level.y + 0.2) continue;
      const i0 = cellOf(box.min.x - minX, nx), i1 = cellOf(box.max.x - minX, nx);
      const j0 = cellOf(box.min.z - minZ, nz), j1 = cellOf(box.max.z - minZ, nz);
      for (let j = j0; j <= j1; j++) solid.fill(1, j * nx + i0, j * nx + i1 + 1);
    }
  }
  // Two passes of a separable box blur (clamped at the edges), about a tent of twice the radius.
  // Three scratch grids serve both blurs; each result is packed into its channel before the next blur reuses them.
  const h = new Float32Array(nx * nz), ping = new Float32Array(nx * nz), pong = new Float32Array(nx * nz);
  const data = new Uint8Array(nx * nz * 2);
  const blur = (r: number, channel: number) => {
    let a = solid;
    const clampI = (i: number, n: number) => (i < 0 ? 0 : i >= n ? n - 1 : i);
    for (let pass = 0; pass < 2; pass++) {
      const out = pass ? pong : ping, k = 1 / (2 * r + 1);
      for (let j = 0; j < nz; j++) {
        const row = j * nx;
        let sum = 0;
        for (let i = -r; i <= r; i++) sum += a[row + clampI(i, nx)]!;
        for (let i = 0; i < nx; i++) { h[row + i] = sum * k; sum += a[row + clampI(i + r + 1, nx)]! - a[row + clampI(i - r, nx)]!; }
      }
      for (let i = 0; i < nx; i++) {
        let sum = 0;
        for (let j = -r; j <= r; j++) sum += h[clampI(j, nz) * nx + i]!;
        for (let j = 0; j < nz; j++) { out[j * nx + i] = sum * k; sum += h[clampI(j + r + 1, nz) * nx + i]! - h[clampI(j - r, nz) * nx + i]!; }
      }
      a = out;
    }
    for (let i = 0; i < nx * nz; i++) data[i * 2 + channel] = Math.round(Math.min(1, a[i]!) * 255);
  };
  blur(Math.max(1, Math.round(SHADE_NEAR / cell)), 0);
  blur(Math.max(2, Math.round(SHADE_WIDE / cell)), 1);
  // Two 8-bit channels (R contact, G wide); rows of odd width are not 4-byte aligned, so upload byte-packed.
  const texture = new THREE.DataTexture(data, nx, nz, THREE.RGFormat);
  texture.unpackAlignment = 1;
  texture.name = `astra-depato-floor-shade-${level.level}`;
  texture.magFilter = texture.minFilter = THREE.LinearFilter;
  texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;
  return { texture, box: new THREE.Vector4(minX, minZ, nx * cell, nz * cell) };
}

/**
 * Honed warm limestone on a 0.6 m module with hairline joints that fade with distance (the old 0.72 m grey grid
 * read as giant tiles), faint veining, soft pools under the luminaires with a satin sheen, and, with a shade,
 * contact occlusion along walls and at the foot of every counter.
 */
function floorMaterial(lampGLSL: string, shade?: FloorShade, aisle?: number) {
  return new THREE.ShaderMaterial({
    name: "astra-depato-floor",
    side: THREE.DoubleSide,
    uniforms: shade ? { shadeMap: { value: shade.texture }, shadeBox: { value: shade.box } } : {},
    defines: shade ? { FLOOR_SHADE: "" } : {},
    vertexShader: /* glsl */ `
      varying vec3 world;
      void main(){
        vec4 wp = modelMatrix*vec4(position,1.);
        world = wp.xyz;
        gl_Position = projectionMatrix*viewMatrix*wp;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 world;
      #ifdef FLOOR_SHADE
        uniform sampler2D shadeMap;
        uniform vec4 shadeBox;
      #endif
      ${astraNoiseGLSL}${lampGLSL}
      void main(){
        vec2 p = world.xz;
        vec3 V = normalize(cameraPosition-world);
        float dist = distance(world, cameraPosition);
        float px = length(fwidth(p));
        vec2 gv = p/.6, id = floor(gv);
        vec2 gp = (.5-abs(fract(gv)-.5))/max(fwidth(gv), vec2(.0001));
        float joint = (1.-smoothstep(.5, 1.5, min(gp.x, gp.y)))*(1.-smoothstep(.006, .03, px));
        float h = hash(id);
        vec2 q = p+vec2(h*13.1, h*7.7);
        float vein = noise(q*1.2+noise(q*.6)*2.2);
        float veins = smoothstep(.46, .5, vein)*(1.-smoothstep(.5, .54, vein))*(1.-smoothstep(.01, .05, px));
        float mott = noise(p*2.3)*.5+noise(p*11.)*.3+noise(p*47.)*.2;
        float grain = mix(hash(floor(p*420.)), .5, smoothstep(.002, .014, px));
        vec3 stone = vec3(.33,.305,.27)*(.9+.08*mott+.05*grain+.05*(h-.5));
        stone = mix(stone, vec3(.4,.375,.34), veins*.35);
        stone = mix(stone, vec3(.17,.155,.14), joint*.5);
        // Pools under each cased luminaire, a soft wash between the rows.
        float r = rowDist(p), a = alongDist(p);
        float pool = exp(-r*r*.4-a*a*.12);
        stone *= .62+.42*pool+.08*exp(-r*.5);
        float occ = 0.;
        #ifdef FLOOR_SHADE
          vec4 o = texture2D(shadeMap, (p-shadeBox.xy)/shadeBox.zw);
          occ = clamp(o.r*.5+o.g*.42, 0., .82);
          stone *= 1.-occ;
        #endif
        // Satin: a soft lamp sheen at grazing angles, held back where the floor is occluded.
        float fres = pow(1.-abs(V.y), 4.);
        stone += vec3(1.,.9,.74)*pool*(.015+.12*fres)*(1.-occ);
        ${aisle !== undefined ? /* glsl */ `
        // The bronze border belongs to the shop floor, stopping short of the gallery threshold.
        float axis = abs(p.x-${aisle.toFixed(4)}), aa = max(fwidth(p.x),.0015);
        float border = abs(axis-1.47);
        float run = smoothstep(111.,111.+aa,p.y)*(1.-smoothstep(161.,161.+aa,p.y));
        float band = 1.-smoothstep(.067-aa,.067+aa,border);
        float brass = (1.-smoothstep(.006,.006+aa,abs(border-.054)))*(1.-smoothstep(.02,.12,aa));
        stone *= 1.+.21*run*(1.-smoothstep(1.45-aa,1.45+aa,axis));
        stone = mix(stone, mix(vec3(.105,.072,.052),vec3(.78,.52,.25),brass)*(.69+pool*.56)*(1.-occ),band*run);
        // Project the long ceiling lamps onto the polished tiles using the reflected view ray.
        vec2 hit = p - V.xz*3.1/max(.15,abs(V.y));
        float refl = rowDist(hit);
        stone += vec3(.19,.152,.106)*exp(-refl*refl*11.)*(.35+.65*fres)*(1.-occ)*(1.-smoothstep(.03,.2,px));
        ` : ""}
        stone = mix(stone, vec3(1.,.985,.95)*.26, smoothstep(5.,48.,dist)*.33);
        gl_FragColor = vec4(stone, 1.);
        #include <colorspace_fragment>
      }`,
  });
}

/**
 * The rally's indoor finish (kit.ts finishMaterial, as astraKit rallyFinish) for instanced counters and goods,
 * keeping the instance colours; an instance colour above 1 is a lamp and draws at that colour.
 */
function counterMaterial(vertexColors: boolean, market = false) {
  const finish = rallyFinish("paint", 0xffffff, { vertexColors, name: vertexColors ? "astra-depato-flights" : "astra-depato-display" });
  const ivory = new THREE.Color(IVORY), mirror = new THREE.Color(MIRROR);
  const code = (hex: number) => `distance(col, ${lin(hex)}) < .004`;
  // Showcase walls (ivory boxes over 2 m, standing on the floor) are finished like the store walls: a slim dark
  // bronze skirting with a champagne lip and a shadow-gap reveal, by height up the box.
  // `face` is 1 on a box's two broad vertical faces (normal along its thin plan axis), `deep` its plan depth.
  finish.vertexShader = finish.vertexShader
    .replace("varying vec3 col, n, world;", "varying vec3 col, n, world;\n      varying float rise, tall, across, wide, deep, face, crossv;")
    .replace("vec4 local = vec4(position,1.);", `vec4 local = vec4(position,1.);
        rise = 0.; tall = 0.; across = 0.; wide = 0.; deep = 0.; face = 0.; crossv = 0.;
        #ifdef USE_INSTANCING
          tall = length(instanceMatrix[1].xyz);
          rise = (position.y+.5)*tall;
          float sx = length(instanceMatrix[0].xyz), sz = length(instanceMatrix[2].xyz);
          across = sx > sz ? position.x : position.z; wide = max(sx, sz); deep = min(sx, sz);
          crossv = sx > sz ? position.z : position.x;
          face = sx > sz ? abs(normal.z) : abs(normal.x);
        #endif`);
  finish.fragmentShader = finish.fragmentShader
    .replace("varying vec3 col, n, world;", "varying vec3 col, n, world;\n      varying float rise, tall, across, wide, deep, face, crossv;")
    .replace("vec3 albedo = base*col;", `vec3 albedo = base*col;
        bool lamp = max(col.r, max(col.g, col.b)) > 1.01;
        bool mirror = tall > 0. && distance(col, vec3(${mirror.r.toFixed(4)},${mirror.g.toFixed(4)},${mirror.b.toFixed(4)})) < .02;
        if (tall > 2. && distance(col, vec3(${ivory.r.toFixed(4)},${ivory.g.toFixed(4)},${ivory.b.toFixed(4)})) < .02) {
          float aa = max(fwidth(rise), .003);
          albedo = mix(albedo, vec3(.075,.058,.045), 1.-smoothstep(.1-aa,.1+aa,rise));
          albedo = mix(albedo, vec3(.42,.35,.25), smoothstep(.1-aa,.1+aa,rise)*(1.-smoothstep(.108-aa,.108+aa,rise)));
          albedo = mix(albedo, vec3(.07,.06,.05), smoothstep(2.2-aa,2.2+aa,rise)*(1.-smoothstep(2.212-aa,2.212+aa,rise)));
        }`)
    .replace("c = mix(c, white*.26", `
        // Finishes by code (astraDepato.ts LACQUER, CHAMPAGNE, PANEL_*), lit by the same store light as the paint.
        vec3 Lk = (.28+roll*up)*bounced*(.93+wear);
        vec3 sheenC = vec3(1.,.93,.82);
        vec3 metalC = vec3(.5,.41,.28)*(.5+.32*bar)+sheenC*(.03+.14*strip+.2*f);
        if (tall > 0. && ${code(CHAMPAGNE)}) c = metalC;
        if (tall > 0. && ${code(LACQUER)}) {
          c = albedo*Lk*(.9+.15*noise(vec2(p.y*30., (p.x+p.z)*2.)))+sheenC*(.02+.14*strip+.2*f);
        }
        float ptype = ${code(PANEL_WASHI)} ? 1. : ${code(PANEL_FLUTE)} ? 2. : ${code(PANEL_STONE)} ? 3. : ${code(PANEL_SLAT)} ? 4. : 0.;
        if (ptype > 0. && tall > 0.) {
          // A back board as framed joinery: u along it from its centre, rise up it; a tall back (a dining counter's,
          // floor to fascia) keeps a lacquer dado behind the counter with a champagne rail at its top.
          float u = across*wide, hw = wide*.5;
          float au = max(fwidth(u), .0015), av = max(fwidth(rise), .0015);
          float lo = tall > 1.6 ? .98 : 0.;
          float edge = min(hw-abs(u), min(rise-lo, tall-rise));
          float fw = clamp(min(wide, tall-lo)*.045, .012, .03);
          vec3 field;
          if (ptype < 1.5) {
            // Washi lit softly from behind (brighter toward the middle) on a fine kumiko lattice.
            float ku = abs(fract(u/.15+.5)-.5)*.15, kv = abs(fract((rise-lo)/.15+.5)-.5)*.15;
            float kumiko = 1.-smoothstep(.0035, .0035+max(au, av), min(ku, kv));
            float centreLit = smoothstep(0., .25, edge-fw);
            vec3 paper = vec3(.74,.62,.45)*(.6+.3*centreLit)*(.97+.04*noise(vec2(u, rise)*40.));
            field = mix(paper, vec3(.16,.11,.075)*Lk, kumiko*.85);
          } else if (ptype < 2.5) {
            // Fluted walnut: 32 mm flutes catching the light on their crowns, under a satin coat.
            float prof = sin(fract(u/.032)*3.14159);
            field = vec3(.072,.042,.026)*(.55+.6*prof)*Lk+sheenC*(.02+.1*strip*prof+.16*f);
          } else if (ptype < 3.5) {
            // Honed stone with drifting veins and shadow-gap joints every .6 m up.
            float vein = noise(vec2(u, rise)*1.7+noise(vec2(u, rise)*.9)*1.6);
            float v2 = smoothstep(.46,.5,vein)*(1.-smoothstep(.5,.54,vein));
            vec3 st = vec3(.30,.275,.24)*(.92+.1*noise(vec2(u, rise)*6.));
            st = mix(st, vec3(.42,.39,.35), v2*.4);
            float j = abs(fract((rise-lo)/.6+.5)-.5)*.6;
            st *= 1.-.6*(1.-smoothstep(.003, .003+av, j));
            field = st*Lk+sheenC*.05*f;
          } else {
            // Oak slats, 65 mm, with dark reveals.
            float sl = abs(fract(u/.065+.5)-.5)*.065;
            float gap = 1.-smoothstep(.004, .004+au, sl);
            vec3 oak = vec3(.33,.215,.12)*(.85+.3*noise(vec2(u*3., rise*40.)));
            field = mix(oak*Lk, vec3(.03,.022,.016), gap);
          }
          // Fine bronze-champagne mullions dividing the board into bays of about half a metre.
          float bays = max(1., floor(wide/.5+.5)), pitch = wide/bays;
          float mm = abs(fract((u+hw)/pitch+.5)-.5)*pitch;
          field = mix(field, metalC*.8, (1.-smoothstep(.006, .006+au, mm))*step(fw+.01, hw-abs(u)));
          // A champagne frame lip with a dark bevel just inside it.
          field = mix(field, field*.5, smoothstep(fw-av, fw+av, edge)*(1.-smoothstep(fw+.006, fw+.012, edge)));
          field = mix(field, metalC, 1.-smoothstep(fw-av, fw+av, edge));
          if (lo > 0.) {
            vec3 dado = vec3(.05,.03,.021)*Lk+sheenC*(.02+.12*strip+.18*f);
            field = mix(field, dado, 1.-smoothstep(lo-av, lo+av, rise));
            field = mix(field, metalC, smoothstep(lo-.014-av, lo-.014+av, rise)*(1.-smoothstep(lo+.004-av, lo+.004+av, rise)));
          }
          // The board's edges and top: champagne.
          c = mix(metalC, field, face);
        }
        if (!lamp && tall > .44 && tall < .96 && deep > .7 && wide > .95 && abs(N.y) < .5) {
          // A counter body: a dark shadow reveal under its top with a soft lit line at its foot, a warm undercase
          // glow falling down the face, a darker foot and a dark kick with a champagne line.
          float below = tall-rise, ab = max(fwidth(rise), .0015);
          float reveal = smoothstep(.016-ab, .016+ab, below)*(1.-smoothstep(.05-ab, .05+ab, below));
          float line = smoothstep(.043-ab, .043+ab, below)*(1.-smoothstep(.05-ab, .05+ab, below));
          float glow = exp(-max(below-.05, 0.)/.12)*step(.05, below);
          c *= .62+.38*smoothstep(0., .22, rise);
          c += albedo*vec3(1.,.8,.58)*.32*glow+vec3(1.,.86,.66)*.035*glow;
          c = mix(c, vec3(.045,.034,.027)*Lk+sheenC*.04*f, 1.-smoothstep(.075-ab, .075+ab, rise));
          c = mix(c, metalC, smoothstep(.075-ab, .075+ab, rise)*(1.-smoothstep(.084-ab, .084+ab, rise)));
          c = mix(c, vec3(.028,.022,.018), reveal);
          c = mix(c, vec3(1.,.87,.68)*.92, line*.8);
          ${market ? /* glsl */ `
          // Reeded lacquer panels bounded by satin brass on the ends and the long face.
          float u = mix(crossv*deep, across*wide, face);
          float au = max(fwidth(u),.001);
          float lip = min(mix(deep,wide,face)*.5-abs(u),min(rise-.09,below-.06));
          float fade = 1.-smoothstep(.009,.035,au);
          float flute = cos(104.72*u);
          c *= 1.-.27*smoothstep(.018,.04,lip)*fade*smoothstep(.15,.94,flute);
          c += vec3(.06,.035,.016)*fade*smoothstep(.65,1.,sin(104.72*u))*step(.03,lip);
          c = mix(c,metalC,(1.-smoothstep(.004,.004+max(au,ab),abs(lip-.018)))*fade);
          ` : ""}
        }
        // Stock goods blocks (the phone's gift-paper blocks and powder beauty packs, by exact instance colour and a
        // 9-24 cm height): a lid seam, crossed narrow ribbon, folded paper or an inset patch (no text), a top glint
        // and a foot shadow, by listing colour so neighbours differ. Fixtures never carry these colours.
        float gi = ${[...GIFT_WRAPS.map((h, k) => `${code(h)} ? ${k}.`), ...BEAUTY_PACKS.map((h) => `${code(h)} ? 10.`)].join(" : ")} : -1.;
        // The two rows in frontage-display's dressed cases use smaller packs (16 × 17 cm).
        // Keep their own palette; choose the wrapping style from the three authored heights.
        if (abs(wide-.17)<.001 && abs(deep-.16)<.001 && tall>.089 && tall<.121)
          gi = floor((tall-.09)/.015+.5);
        if (!lamp && gi > -.5 && tall > .085 && tall < .25) {
          bool gtop = N.y > .5;
          if (gtop || abs(N.y) < .5) {
            float hu = (gtop || face > .5) ? across*wide : crossv*deep;
            float hv = gtop ? crossv*deep : rise;
            float ga = max(fwidth(hu), .0015), gb = max(fwidth(hv), .0015);
            float gt = gi > 9.5 ? 3. : mod(gi, 3.);
            vec3 gc = c;
            vec3 rib = dot(albedo, vec3(.33)) > .22 ? vec3(.06,.05,.04) : vec3(.5,.4,.26);
            float rw = gt < 1.5 ? .008 : .005;
            float ribU = 1.-smoothstep(rw-ga, rw+ga, abs(hu));
            float ribV = 1.-smoothstep(rw-gb, rw+gb, abs(hv));
            float seamAt = gt > 2.5 ? tall*.82 : tall*.7;
            float seam = gtop ? 0. : 1.-smoothstep(.0025, .0025+gb, abs(rise-seamAt));
            if (gt < .5) {
              // Gift box: lid seam, ribbon crossed over the top and down each side.
              gc = mix(gc, vec3(.02,.016,.013), seam*.8);
              gc = mix(gc, rib, max(ribU, gtop ? ribV : 0.));
            } else if (gt < 1.5) {
              // Wrapped paper: an overlap fold with a crease shadow, one narrow ribbon band round the middle.
              float lapU = wide*.22;
              float lap = smoothstep(lapU-ga, lapU+ga, hu)*(1.-smoothstep(lapU+.03-ga, lapU+.03+ga, hu));
              float crease = 1.-smoothstep(.002, .002+ga, abs(hu-lapU));
              gc = mix(gc, gc*1.12+.02, lap*(gtop ? 0. : 1.));
              gc = mix(gc, gc*.55, crease*.8*(gtop ? 0. : 1.));
              float band = gtop ? ribU : 1.-smoothstep(rw-gb, rw+gb, abs(rise-tall*.5));
              gc = mix(gc, rib, band);
            } else {
              // An inset off-white patch on the broad face, a hairline border, no lettering; beauty packs add a lid seam.
              float pw = wide*(gt > 2.5 ? .22 : .2), ph0 = tall*(gt > 2.5 ? .2 : .28), ph1 = tall*(gt > 2.5 ? .66 : .72);
              float pe = min(pw-abs(hu), min(rise-ph0, ph1-rise));
              float labelMask = (1.-smoothstep(0., gb+ga, -pe))*step(.5, face)*(gtop ? 0. : 1.);
              gc = mix(gc, vec3(.8,.76,.69)*Lk, labelMask);
              gc = mix(gc, gc*.6, labelMask*(1.-smoothstep(.003, .003+gb+ga, pe)));
              gc = mix(gc, vec3(.045,.036,.03), seam*.6*step(2.5, gt));
            }
            // A slight top glint and a darker foot where the block meets the case floor.
            gc += sheenC*.07*exp(-pow(abs(hu*4.+hv*3.)/.35, 2.))*(gtop ? 1. : 0.);
            gc *= gtop ? 1. : .6+.4*smoothstep(0., .03, rise);
            c = gc;
          }
        }
        ${showcaseGLSL(code)}
        if (lamp) c = albedo;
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
