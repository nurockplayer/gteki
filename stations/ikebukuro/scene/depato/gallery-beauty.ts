// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
/**
 * 2026-12-23 JST. Perfume and cosmetics miniatures for one 4 m beauty frontage in the detached gallery viewer.
 *
 * Such a frontage is frontage-display.ts's "fragrance" case: a shelf at 0.73 m under a glass lid, with a row of plain
 * box bottles and caps. While its closeup shows, those boxes are flattened in place and five gilt-edged stone trays
 * stand on the same shelf: faceted flacons with their liquid set inside the glass, a bulb atomiser, reed diffusers,
 * open blush compacts and lipsticks. The boxes go back bit for bit on dispose.
 *
 * The pieces are generic and illustrative: no text, logos, prices or named designs, and no claim about what a shop
 * really sells. Two draws: one opaque mesh, one transparent mesh (contact shadows, then glass).
 */
import type * as T from "three";

/** Most triangles the bay may spend across both draws. */
export const GALLERY_BEAUTY_BUDGET = 4000;

/**
 * The case's free air in its own frame: dx toward the shopper, h up from the floor, dz along world z. It ends short of
 * the lit back (-0.391), front pane (0.501), lid (1.068), end panes (±1.881) and the lit return at the +z end (1.732).
 */
export const GALLERY_BEAUTY_ENVELOPE = { x0: -0.38, x1: 0.49, h0: 0.73, h1: 1.062, z0: -1.87, z1: 1.72 } as const;

export interface GalleryBeautyBay { x: number; z: number; facing: number }
type V3 = readonly [number, number, number];
type Ring = readonly V3[];
/** Linear colour, then roughness, metalness and own-colour lift (opaque) or alpha (glass). */
type Paint = readonly number[];
interface Buffers { position: number[]; normal: number[]; paint: number[] }

const linear = (hex: string) => [1, 3, 5].map(i => {
  const c = parseInt(hex.slice(i, i + 2), 16) / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
});
const finish = (hex: string, rough: number, metal: number, lift: number): Paint => [...linear(hex), rough, metal, lift];
/** Clear glass that keeps a third of its liquid's tint. */
const glass = (hex: string, alpha: number): Paint => [...linear(hex).map(c => 0.67 + c * 0.33), alpha];

const GOLD = finish("#d9ae62", 0.2, 1, 0.16), BRUSHED = finish("#b8996a", 0.36, 1, 0.14), MIRROR = finish("#dfe5ea", 0.06, 1, 0.12);
const STONE = finish("#e9e1d7", 0.42, 0, 0.1), SHADOW: Paint = [0, 0, 0, 0.34], CLEAR: Paint = [0, 0, 0, 0];
const PALETTES = [
  { liquids: ["#e58f8a", "#efbd86", "#b9506b", "#f0cdb8"], riser: "#f1e4dd", bulb: "#7d2f45", blush: ["#e79a98", "#d9776f"], lips: ["#a92f3f", "#c9605b", "#7e2438"] },
  { liquids: ["#7fbfa8", "#e2a94c", "#3f8a80", "#d9dc9f"], riser: "#e3e8df", bulb: "#24584c", blush: ["#eba98c", "#d98a78"], lips: ["#b5473a", "#cf7a60", "#8d3030"] },
  { liquids: ["#9f88cf", "#e79fb4", "#5568ae", "#cfc6ea"], riser: "#e9e4ee", bulb: "#443a78", blush: ["#e3a0bb", "#c97f9f"], lips: ["#96305f", "#c4678a", "#6d2850"] },
] as const;

const SHELF = 0.73, TRAY = 0.746, RISER = 0.796;

/** A chamfered rectangle: even sides are the broad faces, odd sides the corner bevels. */
const rect = (x: number, h: number, z: number, hx: number, hz: number, cut: number): Ring => {
  const a = hx - cut, b = hz - cut;
  return [[hx, -b], [hx, b], [a, hz], [-a, hz], [-hx, b], [-hx, -b], [-a, -hz], [a, -hz]].map(([dx, dz]) => [x + dx!, h, z + dz!]);
};
/** A regular n-gon; half a step of `turn` between two rings cuts the wall into triangular facets. */
const round = (x: number, h: number, z: number, r: number, n: number, turn = 0): Ring => Array.from({ length: n }, (_, k) => {
  const a = (k + turn) / n * Math.PI * 2;
  return [x + Math.cos(a) * r, h, z + Math.sin(a) * r];
});

function vignettes(facing: 1 | -1, seed: number) {
  const solid: Buffers = { position: [], normal: [], paint: [] };
  const shadow: Buffers = { position: [], normal: [], paint: [] };
  const clear: Buffers = { position: [], normal: [], paint: [] };
  const variant = Math.abs(Math.trunc(seed));
  const { liquids, riser: riserTone, bulb: bulbTone, blush, lips } = PALETTES[variant % PALETTES.length]!;
  const riserStone = finish(riserTone, 0.5, 0, 0.14), velvet = finish(bulbTone, 0.6, 0, 0.16);

  const tri = (out: Buffers, a: V3, b: V3, c: V3, paints: readonly [Paint, Paint, Paint]) => {
    const [ux, uy, uz, vx, vy, vz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2], c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx], length = Math.hypot(...n);
    // A bay facing -x is the mirror image (its return stays at the +z end), so its winding turns round.
    for (const k of facing > 0 ? [0, 1, 2] : [0, 2, 1]) {
      const p = [a, b, c][k]!;
      out.position.push(p[0] * facing, p[1], p[2]);
      out.normal.push(n[0]! / length * facing, n[1]! / length, n[2]! / length);
      out.paint.push(...paints[k]!);
    }
  };
  const fan = (out: Buffers, ring: Ring, paint: Paint) => {
    for (let k = 1; k + 1 < ring.length; k++) tri(out, ring[0]!, ring[k + 1]!, ring[k]!, [paint, paint, paint]);
  };
  /** Rings from the bottom up, closed at the top; the underside always stands on something. */
  const loft = (out: Buffers, rings: readonly Ring[], paint: Paint | ((step: number, side: number) => Paint)) => {
    const of = typeof paint === "function" ? paint : () => paint;
    for (let s = 0; s + 1 < rings.length; s++) {
      const low = rings[s]!, high = rings[s + 1]!;
      for (let k = 0; k < low.length; k++) {
        const next = (k + 1) % low.length, p = of(s, k);
        tri(out, low[k]!, high[k]!, low[next]!, [p, p, p]);
        tri(out, low[next]!, high[k]!, high[next]!, [p, p, p]);
      }
    }
    fan(out, rings.at(-1)!, of(rings.length - 1, 0));
  };
  /** A thin straight rod from a to b. */
  const rod = (a: V3, b: V3, r: number, n: number, paint: Paint) => {
    const length = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const [dx, dy, dz] = [(b[0] - a[0]) / length, (b[1] - a[1]) / length, (b[2] - a[2]) / length];
    // u = d × x and v = u × d, each perpendicular to the rod (no rod here runs along x).
    const flat = Math.hypot(dy, dz), u = [0, dz / flat, -dy / flat] as const;
    const v = [u[1] * dz - u[2] * dy, u[2] * dx, -u[1] * dx] as const;
    const ring = (p: V3): Ring => Array.from({ length: n }, (_, k) => {
      const c = Math.cos(k / n * Math.PI * 2) * r, s = Math.sin(k / n * Math.PI * 2) * r;
      return [p[0] + c * u[0] + s * v[0], p[1] + c * u[1] + s * v[1], p[2] + c * u[2] + s * v[2]];
    });
    loft(solid, [ring(a), ring(b)], paint);
  };
  /** A soft contact shadow just over the surface a piece stands on, darkest under it. */
  const ground = (x: number, h: number, z: number, rx: number, rz: number) => {
    const rim = round(0, h + 0.0012, 0, 1, 8).map(([px, ph, pz]): V3 => [x + px * rx, ph, z + pz * rz]);
    for (let k = 0; k < 8; k++) tri(shadow, [x, h + 0.0012, z], rim[(k + 1) % 8]!, rim[k]!, [SHADOW, CLEAR, CLEAR]);
  };

  const tray = (z: number) => {
    loft(solid, [rect(0.05, SHELF, z, 0.27, 0.29, 0.03), rect(0.05, SHELF + 0.006, z, 0.27, 0.29, 0.03)], GOLD);
    loft(solid, [rect(0.05, SHELF + 0.006, z, 0.262, 0.282, 0.027), rect(0.05, TRAY, z, 0.262, 0.282, 0.027)], STONE);
  };
  const riser = (z: number) => loft(solid, [
    rect(-0.12, TRAY, z, 0.085, 0.17, 0.02), rect(-0.12, RISER - 0.006, z, 0.085, 0.17, 0.02), rect(-0.12, RISER, z, 0.079, 0.164, 0.018),
  ], riserStone);

  /** Gilt spray head on a bottle's collar, its nozzle toward the shopper unless a bulb feeds it. */
  const spray = (x: number, h: number, z: number, nozzle: boolean) => {
    loft(solid, [round(x, h, z, 0.005, 8), round(x, h + 0.006, z, 0.005, 8), round(x, h + 0.006, z, 0.0105, 8),
      round(x, h + 0.021, z, 0.0105, 8), round(x, h + 0.024, z, 0.008, 8)], GOLD);
    if (nozzle) loft(solid, [rect(x + 0.0115, h + 0.011, z, 0.003, 0.003, 0.001), rect(x + 0.0115, h + 0.016, z, 0.003, 0.003, 0.001)], BRUSHED);
  };
  const collar = (x: number, h: number, z: number) => loft(solid, [round(x, h, z, 0.0125, 8), round(x, h + 0.01, z, 0.0125, 8)], GOLD);

  /** A bevelled slab of clear glass with a thick foot and the liquid standing inside it. */
  const flacon = (x: number, h: number, z: number, hx: number, hz: number, body: number, liquid: number, cap: "gold" | "crystal" | "spray") => {
    const tone = liquids[liquid % liquids.length]!, cut = Math.min(hx, hz) * 0.36, top = h + body;
    const face = glass(tone, 0.2), edge = glass(tone, 0.5), juice = finish(tone, 0.12, 0, 0.3), deep = juice.map((c, i) => i < 3 ? c * 0.78 : c);
    const fill = h + body * 0.76;
    loft(solid, [rect(x, h + 0.012, z, hx - 0.011, hz - 0.011, cut * 0.7), rect(x, h + 0.02, z, hx - 0.005, hz - 0.005, cut * 0.9),
      rect(x, fill, z, hx - 0.005, hz - 0.005, cut * 0.9)], step => step === 0 ? deep : juice);
    loft(clear, [rect(x, h, z, hx - 0.005, hz - 0.005, cut), rect(x, h + 0.008, z, hx, hz, cut), rect(x, top - 0.016, z, hx, hz, cut),
      rect(x, top, z, hx * 0.66, hz * 0.66, cut * 0.66)], (step, side) => step === 1 && side % 2 === 0 ? face : edge);
    collar(x, top, z);
    ground(x, h, z, hx + 0.022, hz + 0.022);
    if (cap === "spray") spray(x, top + 0.01, z, true);
    else if (cap === "gold") {
      const cx = hx * 0.62, cz = Math.min(hz * 0.5, 0.024);
      loft(solid, [rect(x, top + 0.01, z, cx, cz, 0.005), rect(x, top + 0.037, z, cx, cz, 0.005), rect(x, top + 0.042, z, cx - 0.004, cz - 0.004, 0.003)],
        (step, side) => step === 0 && side % 2 === 0 ? BRUSHED : GOLD);
    } else {
      loft(clear, [round(x, top + 0.01, z, 0.013, 8), round(x, top + 0.032, z, 0.025, 8, 0.5), round(x, top + 0.052, z, 0.012, 8, 1)],
        (step, side) => glass(tone, step === 2 || side % 2 ? 0.72 : 0.48));
    }
  };

  /** A round gem-cut flacon with a velvet bulb atomiser on a gilt cord, the bulb resting on the tray. */
  const atomiser = (x: number, h: number, z: number, side: number, liquid: number) => {
    const tone = liquids[liquid % liquids.length]!, juice = finish(tone, 0.12, 0, 0.3);
    loft(solid, [round(x, h + 0.012, z, 0.022, 10), round(x, h + 0.028, z, 0.037, 10, 0.5), round(x, h + 0.058, z, 0.039, 10, 1)], juice);
    loft(clear, [round(x, h, z, 0.027, 10), round(x, h + 0.024, z, 0.045, 10, 0.5), round(x, h + 0.052, z, 0.05, 10, 1),
      round(x, h + 0.08, z, 0.036, 10, 1.5), round(x, h + 0.092, z, 0.0125, 10, 2)], (step, k) => glass(tone, step === 4 ? 0.6 : (step + k) % 2 ? 0.24 : 0.44));
    collar(x, h + 0.092, z);
    spray(x, h + 0.102, z, false);
    const bz = z + side * 0.108, bend: V3 = [x + 0.012, h + 0.1, z + side * 0.074];
    rod([x, h + 0.115, z + side * 0.008], bend, 0.0026, 4, GOLD);
    rod(bend, [x + 0.02, h + 0.042, bz], 0.0026, 4, GOLD);
    loft(solid, [0.4, 0.86, 1, 0.8, 0.3].map((r, k) => round(x + 0.02, h + k * 0.0115, bz, r * 0.023, 8, k / 2)), velvet);
    ground(x, h, z, 0.062, 0.062);
    ground(x + 0.02, h, bz, 0.034, 0.034);
  };

  /** A translucent jar with six reeds fanning out of a gilt collar. */
  const diffuser = (x: number, h: number, z: number, liquid: number) => {
    const tone = liquids[liquid % liquids.length]!, reed = finish("#c9a77c", 0.8, 0, 0.16);
    loft(solid, [round(x, h + 0.012, z, 0.04, 12), round(x, h + 0.062, z, 0.04, 12)], finish(tone, 0.14, 0, 0.3));
    for (let k = 0; k < 6; k++) {
      const a = (k + 0.25) / 6 * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
      rod([x + c * 0.008, h + 0.11, z + s * 0.008], [x + c * 0.045, 1.03 + (k * 5 % 6) * 0.005, z + s * 0.075], 0.0022, 3, reed);
    }
    loft(solid, [round(x, h + 0.1, z, 0.021, 12), round(x, h + 0.114, z, 0.021, 12)], GOLD);
    loft(clear, [round(x, h, z, 0.041, 12), round(x, h + 0.007, z, 0.046, 12), round(x, h + 0.084, z, 0.046, 12), round(x, h + 0.1, z, 0.02, 12)],
      (step, side) => glass(tone, step !== 1 ? 0.5 : side % 3 ? 0.24 : 0.42));
    ground(x, h, z, 0.066, 0.066);
  };

  /** An open blush compact: gilt base, pressed powder cut like a flower, and the mirror lid leaning back on its hinge. */
  const compact = (x: number, h: number, z: number, shade: number) => {
    const r = 0.042, sin = Math.sin(0.42), cos = Math.cos(0.42), tone = finish(blush[shade % blush.length]!, 0.88, 0, 0.18);
    loft(solid, [round(x, h, z, r, 14), round(x, h + 0.01, z, r, 14)], GOLD);
    loft(solid, [round(x, h + 0.0102, z, 0.035, 12), round(x, h + 0.0135, z, 0.02, 12, 0.5)],
      (step, side) => step ? tone : side % 2 ? tone.map((c, i) => i < 3 ? c * 0.86 : c) : tone);
    const lid = (ring: Ring) => ring.map(([qx, qh, qz]): V3 =>
      [x - r + (qx - r) * sin + qh * cos, h + 0.012 + (r - qx) * cos + qh * sin, z + qz]);
    loft(solid, [lid(round(0, 0, 0, r, 14)), lid(round(0, 0.006, 0, r, 14))], GOLD);
    fan(solid, lid(round(0, 0.0072, 0, 0.0365, 14)), MIRROR);
    ground(x, h, z, 0.062, 0.058);
  };
  const lipstick = (x: number, h: number, z: number, shade: number) => {
    const tone = finish(lips[shade % lips.length]!, 0.38, 0, 0.2);
    loft(solid, [round(x, h, z, 0.0105, 6), round(x, h + 0.03, z, 0.0105, 6), round(x, h + 0.03, z, 0.0088, 6), round(x, h + 0.043, z, 0.0088, 6),
      round(x, h + 0.043, z, 0.007, 6), round(x, h + 0.062, z, 0.007, 6).map(([px, ph, pz]): V3 => [px, ph - (px - x) * 1.1, pz])],
    step => step < 1 ? velvet : step < 4 ? GOLD : tone);
  };

  const hero = (z: number, m: number) => {
    tray(z); riser(z);
    flacon(-0.12, RISER, z - 0.05 * m, 0.027, 0.054, 0.165, 0, "crystal");
    flacon(-0.12, RISER, z + 0.095 * m, 0.022, 0.027, 0.12, 3, "spray");
    atomiser(0.16, TRAY, z - 0.11 * m, -m, 2);
    flacon(0.17, TRAY, z + 0.15 * m, 0.03, 0.055, 0.08, 1, "gold");
  };
  const scent = (z: number, m: number, tone: number) => {
    tray(z); riser(z);
    diffuser(-0.12, RISER, z - 0.05 * m, tone);
    flacon(0.16, TRAY, z + 0.13 * m, 0.028, 0.05, 0.095, tone + 1, tone % 2 ? "crystal" : "gold");
    compact(0.17, TRAY, z - 0.13 * m, tone);
  };
  const makeup = (z: number, m: number, tone: number) => {
    tray(z); riser(z);
    flacon(-0.12, RISER, z + 0.03 * m, 0.024, 0.042, 0.14, tone, "spray");
    compact(0.18, TRAY, z - 0.17 * m, 0);
    compact(0.13, TRAY, z - 0.05 * m, 1);
    ground(0.18, TRAY, z + 0.15 * m, 0.055, 0.1);
    for (const [k, [x, dz]] of ([[0.16, 0.1], [0.2, 0.15], [0.16, 0.2]] as const).entries()) lipstick(x, TRAY, z + dz * m, k);
  };

  // The hero stands where the closeup looks; scent and make-up trays alternate either side of it.
  const hand = variant % 2 ? -1 : 1, first = Math.floor(variant / PALETTES.length) % 2;
  hero(0, hand);
  for (const [k, z] of [-1.36, -0.68, 0.68, 1.34].entries()) ((k + first) % 2 ? makeup : scent)(z, k < 2 ? hand : -hand, k + 1);
  // Shadows first, so the glass blends over them.
  for (const key of ["position", "normal", "paint"] as const) shadow[key] = shadow[key].concat(clear[key]);
  return { solid, clear: shadow };
}

/** The matrix offsets of the case's plain bottles and caps (frontage-display.ts "fragrance", 9 or phone 6), or null unless the whole case matches. */
function plainGoods(display: T.InstancedMesh, y: number, bay: GalleryBeautyBay): number[] | null {
  const e = display.instanceMatrix.array, facing = bay.facing < 0 ? -1 : 1;
  const find = (dx: number, h: number, dz: number, w: number, tall: number, d: number) => {
    const box = [w, 0, 0, 0, 0, tall, 0, 0, 0, 0, d, 0, bay.x + facing * dx, y + h, bay.z + dz];
    for (let at = 0; at < display.count * 16; at += 16) if (box.every((v, k) => Math.abs(e[at + k]! - v) < 0.002)) return at;
    return -1;
  };
  const span = 4 - 0.16;
  if (find(0, 0.715, 0, 1.08, 0.03, span) < 0) return null;
  for (const count of [9, 6]) {
    const goods = Array.from({ length: count }, (_, j) => {
      const dz = (j / (count - 1) - 0.5) * span * 0.83, tall = j % 2 === 0 ? 0.21 : 0.14;
      return [find(0.18, SHELF + tall / 2, dz, 0.15, tall, j % 2 === 0 ? 0.13 : 0.19), find(0.18, 0.749 + tall, dz, 0.083, 0.038, 0.081)];
    }).flat();
    if (goods.every(at => at >= 0)) return goods;
  }
  return null;
}

function solidMaterial(THREE: typeof T, envMap: T.Texture | null) {
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, envMap, envMapIntensity: 0.9, fog: false });
  material.name = "gallery-beauty";
  material.onBeforeCompile = shader => {
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec3 beautyFinish;\nvarying vec3 vBeauty;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\n\tvBeauty = beautyFinish;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vBeauty;")
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor = vBeauty.x;")
      .replace("#include <metalnessmap_fragment>", "float metalnessFactor = vBeauty.y;")
      .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\n\ttotalEmissiveRadiance += diffuseColor.rgb * vBeauty.z;");
  };
  material.customProgramCacheKey = () => "gallery-beauty";
  return material;
}

function glassMaterial(THREE: typeof T, envMap: T.Texture | null) {
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.07, metalness: 0, envMap, envMapIntensity: 1.2,
    transparent: true, depthWrite: false, fog: false });
  material.name = "gallery-beauty-glass";
  material.onBeforeCompile = shader => {
    // Contact shadows are the black vertices: plain black. Glass thickens where it reflects or turns away.
    shader.fragmentShader = shader.fragmentShader.replace("#include <opaque_fragment>", `float beautyPane = step(.2, vColor.g);
	outgoingLight *= beautyPane;
	diffuseColor.a = min(.85, diffuseColor.a + beautyPane * (.28 * pow(1. - abs(dot(normal, normalize(vViewPosition))), 3.) + .5 * dot(totalSpecular, vec3(.333))));
	#include <opaque_fragment>`);
  };
  material.customProgramCacheKey = () => "gallery-beauty-glass";
  return material;
}

/**
 * Dress one 4 m beauty frontage of `display` (the visible batch: the Astra twin, or the builder's own), whose floor is
 * at `y`. Returns null, with nothing touched, unless the bay's shelf and every plain bottle and cap are found where
 * the builder puts them. `env` stays the caller's.
 */
export function buildGalleryBeauty(
  THREE: typeof T, display: T.InstancedMesh, y: number, bay: GalleryBeautyBay, seed: number, env: T.Texture | null,
): { dispose(): void } | null {
  const goods = plainGoods(display, y, bay);
  if (!goods) return null;
  const { solid, clear } = vignettes(bay.facing < 0 ? -1 : 1, seed);
  const mesh = (b: Buffers, name: string, material: T.Material, split: number) => {
    const geometry = new THREE.BufferGeometry(), count = b.position.length / 3, stride = b.paint.length / count;
    const part = (from: number, to: number) => new THREE.BufferAttribute(new Float32Array(b.paint.filter((_, i) => i % stride >= from && i % stride < to)), to - from);
    // World positions, like the display's own instances; the parent group carries both.
    geometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array(b.position.map((v, i) => v + [bay.x, y, bay.z][i % 3]!)), 3));
    geometry.setAttribute("normal", new THREE.BufferAttribute(new Float32Array(b.normal), 3));
    geometry.setAttribute("color", part(0, split));
    if (split < stride) geometry.setAttribute("beautyFinish", part(split, stride));
    geometry.computeBoundingSphere();
    const out = new THREE.Mesh(geometry, material);
    out.name = name;
    return out;
  };
  const meshes = [mesh(solid, "gallery-beauty", solidMaterial(THREE, env), 3), mesh(clear, "gallery-beauty-glass", glassMaterial(THREE, env), 4)];
  // Under the case's own panes, which blend over it.
  meshes[1]!.renderOrder = -1;

  const e = display.instanceMatrix.array as Float32Array;
  const upload = () => {
    for (const at of goods) display.instanceMatrix.addUpdateRange(at, 16);
    display.instanceMatrix.needsUpdate = true;
  };
  const saved = goods.map(at => e.slice(at, at + 16));
  for (const at of goods) e.fill(0, at, at + 12);
  upload();
  display.parent!.add(...meshes);
  let live = true;
  return {
    dispose() {
      if (!live) return;
      live = false;
      for (const { geometry, material } of meshes) { geometry.dispose(); material.dispose(); }
      for (const m of meshes) m.removeFromParent();
      goods.forEach((at, i) => e.set(saved[i]!, at));
      upload();
    },
  };
}
