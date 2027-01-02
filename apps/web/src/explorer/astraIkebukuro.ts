// Astra parity (2026-12-14 JST, #2204): Ikebukuro Central B1 (the concourse around the JR Central gates), the
// East concourse past it and the north passage to the ISP South Hall (slice 2) in the Yamanote rally's look, like
// the Shinjuku B1 slice (astraB1.ts): honed grey stone floor (sheen only: a floor mirror here did not read and cost a
// second pass of the station), an
// off-white panel soffit with rows of cased luminaires instead of the bare tubes, ivory piers and walls on a dark
// skirt. Ikebukuro draws each role as one station-wide mesh, so the floor and soffit are overlays cut to the
// halls (fading out at their outer edges) and the skirts are skin bands limited to them; the fake continuation
// behind the portals takes the same palette. The rest of the station keeps the global skin. Look only: walk,
// collision, routes and POIs are untouched.
import * as THREE from "three";
import { astraShellMark, markAstraShell, type AstraShellBand } from "@gteki/scene-api";
import { astraFinishFor, astraNoiseGLSL, bindHallLights } from "./astraSkin.ts";
import { Parts } from "./astraShops.ts";
import {
  ceilingIndex, luminaireGrid, luminaires, planFadeGLSL, planFadeUniforms, rallyFinish, soffitMaterial, FIXTURE_PITCH, HOUSING_LENGTH, ROW_PITCH,
  type PlanFade,
} from "./astraKit.ts";
import { ORANGE_ROAD, orangeCoords, orangeCut, orangeFade, orangeRect, orangeStone, orangeWash, type StoneField } from "./astraIkebukuroOrange.ts";
import { dressWestSpill } from "./astraIkebukuroWest.ts";
import type { vaultCut } from "./astraIkebukuroVault.ts";
import { capSkirt, kitColumnFeet, pierEnamel, PIER, type PierEnamel } from "./astraIkebukuroPier.ts";

/** The hall runs 20° off east (central-look.ts alongX/alongY), i.e. (cos 20°, sin 20°) in renderer x/z. */
const AXIS = new THREE.Vector2(Math.cos(Math.PI / 9), Math.sin(Math.PI / 9));
/** The north passage runs across the hall axis. */
const CROSS = new THREE.Vector2(-AXIS.y, AXIS.x);
/** Where the East concourse dressing ends (hall coordinate along). */
const EAST_END = 62;
/** A rectangle in hall coordinates: along = (x, z)·axis, across = (x, z)·(−axis.z, axis.x). */
export type HallRect = { axis: THREE.Vector2; along: [number, number]; across: [number, number] };
/**
 * The Central B1 concourse in the renderer frame (z = −ENU y), floor at 27.91 m: the diagonal hall from the
 * Central West end past both JR Central gates to the Central passage (c_w, c_mid, g_jr_c1, g_jr_c2, c_g2,
 * c_c), stopping short of the East concourse (c_e1, raised floor) and the west corridor south of it.
 */
export const CENTRAL_B1: HallRect & { floorY: number } = { axis: AXIS, along: [-100, 5], across: [-78, -40], floorY: 27.91 };
/**
 * The East concourse on from Central B1 (c_e1, c_n, c_e2): a ramp and terraces up to the raised floor at
 * 28.49 m, then down again towards e_27j, where the dressing hands over to the station's own look.
 */
export const EAST_B1: HallRect & { floorY: number } = { axis: AXIS, along: [5, EAST_END], across: [-78, -40], floorY: 28.49 };
/** Both halls: the overlays are cut to this, so they only fade at its outer edge, never between the two. */
export const DRESSED_B1: HallRect = { axis: AXIS, along: [CENTRAL_B1.along[0], EAST_B1.along[1]], across: [-78, -40] };
/**
 * North from the East concourse's ramp, the passage up to the ISP South Hall (where the preview's opening shot
 * stands, by the ANEMO stand), and that hall. Each overlaps its neighbour by FADE_M, so their fades cross over.
 */
export const NORTH_PASSAGE: HallRect = { axis: AXIS, along: [14, 28], across: [-130, -76.5] };
export const ISP_HALL: HallRect = { axis: AXIS, along: [6, 62], across: [-154, -128.5] };
/**
 * West of Central B1, past the Tobu Central gates at c_w: the west concourse to w_c and the Tobu department store
 * stairs (x18). It overlaps Central B1's west end by FADE_M.
 */
export const TOBU_B1: HallRect = { axis: AXIS, along: [-175, -98.5], across: [-122, -44] };
/** The south passage on the Seibu side of the JR South gate (sp_j, sp_e), past the Seibu department store's B1 doors. */
export const SEIBU_B1: HallRect = { axis: AXIS, along: [-45, 45], across: [38, 78] };
/**
 * The B1 feet of the street stairs to Exits 35 (from e_low, under the East concourse), 39 (s39_f) and 41 (s41_f):
 * the lower halls round each stair foot, not the stairs.
 */
export const X35_FOOT: HallRect = { axis: AXIS, along: [96, 134], across: [-98, -68] };
export const X39_FOOT: HallRect = { axis: AXIS, along: [193, 228], across: [86, 104] };
export const X41_FOOT: HallRect = { axis: AXIS, along: [84, 96], across: [4, 46] };
/** The halls dressed past Central B1 and the East concourse: their floor heights and the luminaire row direction. */
const ZONES: Array<{ rect: HallRect; floor: [number, number]; rows: THREE.Vector2 }> = [
  { rect: NORTH_PASSAGE, floor: [27.85, 28.59], rows: CROSS },
  { rect: ISP_HALL, floor: [27.85, 28.59], rows: AXIS },
  { rect: TOBU_B1, floor: [27.85, 27.97], rows: AXIS },
  { rect: SEIBU_B1, floor: [27.52, 27.64], rows: AXIS },
  { rect: X35_FOOT, floor: [26.82, 26.94], rows: AXIS },
  { rect: X39_FOOT, floor: [25.96, 26.08], rows: AXIS },
  { rect: X41_FOOT, floor: [26.63, 26.75], rows: CROSS },
];
/** Renderer +z (the corridor south from the Tobu concourse runs due south). */
const SOUTH = new THREE.Vector2(0, 1);
/** The deep passage from Exit 41's stair foot to Exit 39 runs 35.5° off east. */
const DEEP = new THREE.Vector2(Math.cos((35.5 * Math.PI) / 180), Math.sin((35.5 * Math.PI) / 180));
/** The landing at the foot of Exit 40's stair (s40_j__x40): the stair foot cuts into the deep hall's rect, and the
 * landing floor runs out past it to across ≈ 28.3, so the deep hall's stone also covers this landing. This rect
 * overlaps the deep hall by 2 × FADE_M (across 29 to 32), like the other B1 hall neighbours, so the stone stays at
 * full strength across the landing/hall boundary (across 29) and on the step riser, and fades only over the stair
 * foot at across 26.5. */
export const X40_FOOT: HallRect = { axis: DEEP, along: [181, 188], across: [26.5, 32] };
/**
 * The low step riser at Exit 40's stair foot (s40_j__x40, #2839): the wall mesh's vertical face between the deep-hall
 * floor (25.93 m) and the landing (26.10 m) at the hall's mouth, a step 0.17 m high at most. A step in the floor,
 * not a wall: it takes the floor's stone look and no skirt strip.
 */
const X40_RISER = { bottom: 25.93, top: 26.1, maxM: 0.2 };
/** Whether the world triangle `tri` is that step riser: vertical, spanning the step's full height, in the deep hall. */
function isX40Riser(tri: readonly THREE.Vector3[]): boolean {
  const lo = Math.min(...tri.map((v) => v.y)), hi = Math.max(...tri.map((v) => v.y));
  if (hi - lo > X40_RISER.maxM || Math.abs(lo - X40_RISER.bottom) > 0.02 || Math.abs(hi - X40_RISER.top) > 0.02) return false;
  const c = tri[0]!.clone().add(tri[1]!).add(tri[2]!).multiplyScalar(1 / 3);
  return inHall(B1_HALLS.find((h) => h.name === "deep")!.rect, c.x, c.z);
}
/** A hall dressed by slice 7: its rect, the floor heights it tints, the ceiling heights it panels, the luminaire rows; with
 * `stationLamps` no cased luminaire fits under its ceiling, so the station's own fixtures stay. */
export type B1Hall = { name: string; rect: HallRect; floor: [number, number]; ceiling: [number, number]; rows: THREE.Vector2; stationLamps?: boolean };
const hall = (name: string, axis: THREE.Vector2, along: [number, number], across: [number, number], floor: [number, number],
  ceiling: [number, number], rows: THREE.Vector2, stationLamps = false): B1Hall =>
  ({ name, rect: { axis, along, across }, floor, ceiling, rows, stationLamps });
/**
 * Slice 7 (2026-12-14 JST): the rest of the B1 halls and passages round the graph nodes the gap audit found outside
 * every hall above. Unlike the halls above these draw as one stone overlay and one soffit per luminaire row
 * direction: a triangle part two of them cover is drawn once (by the first), and the overlays fade on the edge of
 * their union only, so neighbours here overlap by at least 2 × FADE_M. Where one meets a hall above it overlaps that
 * hall by exactly FADE_M on the same axis, so the two fades cross over as between the halls above. Floor ranges are
 * the walking surfaces (stair treads are their own mesh and never tinted); ceilings are the level soffits over them.
 */
export const B1_HALLS: B1Hall[] = [
  // East hall past the East concourse (e_27j down the ramp to e_hall) and its arm to Exit 35's stair top.
  hall("east-hall", AXIS, [60.5, 96], [-76.5, -30], [27.74, 28.36], [29.94, 31], AXIS),
  hall("x35-stair-top", AXIS, [92, 100.5], [-69.5, -60], [27.74, 27.85], [29.94, 31], AXIS),
  // South-east from the East hall: the ramp down past se_1 to se_j and the Exit 42/43 stairs.
  hall("south-east", AXIS, [66, 106], [-33, -1], [27.02, 27.86], [29.22, 30.6], AXIS),
  // North-east: the low passage below the ISP South Hall (ne_j … ne_k) and the feet of Exits 26, 28, 32 and 33.
  hall("north-east", AXIS, [60.5, 122], [-162, -119], [26.18, 26.3], [28.44, 30.6], AXIS),
  // South from the East concourse at c_s to the Seibu-side south passage.
  hall("south-link", AXIS, [-4, 16], [-41.5, 39.5], [27.52, 28.36], [29.72, 31], CROSS),
  // South from Central B1 to the JR South gate hall, and that hall (sp_m, g_jr_s, sw_h, Exit 4).
  hall("central-south", AXIS, [-85, -69], [-41.5, 29.5], [27.52, 27.97], [29.72, 31], CROSS),
  hall("south-west", AXIS, [-136, -43.5], [26, 84], [27.52, 27.97], [29.72, 31.1], AXIS),
  // The corridor from the Tobu concourse (w_cj) south to sw_h; its north end squared to the Tobu hall's edge.
  hall("south-west-corridor", SOUTH, [-88, -9], [112, 134], [27.85, 27.97], [30.11, 31.8], SOUTH),
  hall("south-west-corridor-north", AXIS, [-158, -132], [-45.5, -25], [27.85, 27.97], [30.11, 31.8], CROSS),
  // West hall past the Tobu concourse (w_w, Exit 13's stair foot), the passage north to w_nw and back east to w_n.
  hall("west-hall", AXIS, [-222, -173.5], [-80, -46], [27.85, 27.97], [30.05, 32.91], AXIS),
  hall("north-west", AXIS, [-206, -193], [-122, -77], [27.85, 27.97], [30.05, 32.91], CROSS),
  hall("west-north", AXIS, [-196, -173.5], [-112, -97], [27.85, 27.97], [30.05, 32.91], AXIS),
  // The upper passage to Exit 38 (s38_w, s38_j), 1.5 m above the south passage.
  hall("exit-38", AXIS, [31, 74], [28, 58], [28.99, 29.11], [31.2, 32.2], AXIS),
  // The deep passage from Exit 41's stair foot past s40_j to Exit 39, squared to each end's hall.
  hall("deep-north", AXIS, [83, 101], [44.5, 66], [25.8, 25.92], [28, 29.4], CROSS),
  hall("deep", DEEP, [100, 205], [29, 44], [25.8, 26.12], [28, 29.4], DEEP),
  hall("deep-south", AXIS, [180, 194.5], [78, 104], [25.8, 26.12], [28, 29.4], AXIS),
  // The North Passage's lower corridor (2026-12-22 JST): from the foot of the short stair (n_low) past the JR North gate
  // (n_jr, g_jr_n), up its ramp from 27.58 to 27.91 m, then past n_20 to the feet of Exits 20a and 20c. Bounds are the
  // PLATEAU walls plus FADE_M; where the floor runs on behind an access fence they stop there. It crosses over to the
  // ISP South Hall at along 6 … 7.5.
  hall("north-corridor", AXIS, [-66, 7.5], [-151.5, -134.5], [27.52, 27.97], [29.94, 31.25], AXIS),
  hall("north-corridor-west", AXIS, [-112, -71.5], [-153, -141], [27.85, 27.97], [30.11, 31.25], AXIS),
  // The stair's top landing (n_top): its slabs rise past 28.59 m, the highest floor the ISP South Hall takes.
  hall("north-landing", AXIS, [6.5, 14], [-147, -133.5], [28.59, 28.72], [30.05, 32.91], AXIS),
  // From the corridor (n_west) south to Central B1 (c_w). The passage leans 3.4° off CROSS, so two rects follow it. The
  // second is barrel vaulted (across −111.8 … −83.3): the curve is no level soffit and no housing fits it, so the
  // vaults keep the station's finish and lamps (crowns are above 31.25 m) and only their flat margins and ribs are panelled.
  hall("north-link", AXIS, [-74.5, -63], [-152, -111.8], [27.85, 27.97], [30.11, 31.25], CROSS),
  hall("north-link-vaults", AXIS, [-76.8, -64.3], [-114.8, -76.5], [27.85, 27.97], [30.11, 31.25], CROSS, true),
];
/**
 * The west concourse from c_w past w_c (the Tobu concourse) to w_w (the West Hall): counter strips standing in it
 * spill warm light onto its floor and walls (astraIkebukuroWest.ts).
 */
export const WEST_ARCADE: HallRect[] = [TOBU_B1, B1_HALLS.find((h) => h.name === "west-hall")!.rect];
/** The west concourse's floor: every column in WEST_ARCADE stands at 27.91 m (scene/columns.json base_z); the B1 floor band round it. */
const WEST_FLOOR = { y: 27.91, band: [27.79, 28.03] as [number, number] };
/**
 * The portals' painted continuation is recoloured from Central B1's west end to past Exit 36's stair foot at the
 * East concourse's far end (along ≈ 85).
 */
const BEYOND_B1: HallRect = { axis: AXIS, along: [-100, 92], across: [-78, -40] };
/**
 * Where the portals take the hall palette: Central B1 to the East concourse, the Tobu concourse west of c_w toward
 * w_c (a dressed zone, not one of B1_HALLS, whose portals otherwise sank to the station's dark), and slice 7's halls.
 */
export const BEYOND_RECTS: HallRect[] = [BEYOND_B1, TOBU_B1, ...B1_HALLS.map((h) => h.rect)];
/**
 * Skirt colours for the added strips and sleeves (sRGB): unlit, so each tier takes the colour that lands on the
 * skin's band as drawn on Central B1's piers (sampled in frames: desktop under the film grade, phone tone-mapped).
 */
const SKIRT_COLOR = {
  desktop: { barriers: 0x394344, wall: 0x354041 },
  phone: { barriers: 0x374141, wall: 0x384241 },
};
/**
 * The skin's skirt bands (at most two per material): Central B1 at its floor, and the East concourse's raised
 * floor. Boxes are [minX, minZ, maxX, maxZ]; the ramp and terraces between keep plain walls.
 */
const SKIRT_BANDS: Array<{ box: [number, number, number, number]; floorY: number }> = [
  { box: [-64, -92, 8, -44], floorY: CENTRAL_B1.floorY },
  { box: [47, -53, 75, -24], floorY: EAST_B1.floorY },
];
/** Ceilings this far above the floor belong to the concourse (metres). */
const CEILING_BAND: [number, number] = [2.2, 5];
/** Overlays fade out over this distance inside the hall edge, so the old look meets the new one softly. */
const FADE_M = 1.5;

const hallCoords = (rect: HallRect, x: number, z: number): [number, number] =>
  [x * rect.axis.x + z * rect.axis.y, -x * rect.axis.y + z * rect.axis.x];
/** Whether (x, z) lies in the rect shrunk by `inset` metres. */
export function inHall(rect: HallRect, x: number, z: number, inset = 0): boolean {
  const [a, c] = hallCoords(rect, x, z);
  return a > rect.along[0] + inset && a < rect.along[1] - inset && c > rect.across[0] + inset && c < rect.across[1] - inset;
}

/** The rect's half-planes n·(x, z) ≥ d. */
const rectPlanes = (rect: HallRect): Array<[number, number, number]> => {
  const { x: ax, y: az } = rect.axis;
  return [[ax, az, rect.along[0]], [-ax, -az, -rect.along[1]], [-az, ax, rect.across[0]], [az, -ax, -rect.across[1]]];
};
/** The part of a convex polygon on the side n·(x, z) ≥ at of a line (Sutherland–Hodgman step). */
function clipHalf(poly: readonly THREE.Vector3[], nx: number, nz: number, at: number): THREE.Vector3[] {
  const out: THREE.Vector3[] = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]!, b = poly[(i + 1) % poly.length]!;
    const da = a.x * nx + a.z * nz - at, db = b.x * nx + b.z * nz - at;
    if (da >= 0) out.push(a);
    if ((da >= 0) !== (db >= 0)) out.push(a.clone().lerp(b, da / (da - db)));
  }
  return out;
}

/** Clip a triangle to the rect in plan (Sutherland–Hodgman); returns the clipped polygon (empty when outside). */
export function clipTriangleXZ(tri: readonly THREE.Vector3[], rect: HallRect): THREE.Vector3[] {
  let poly = [...tri];
  for (const [nx, nz, at] of rectPlanes(rect)) {
    poly = clipHalf(poly, nx, nz, at);
    if (poly.length < 3) return [];
  }
  return poly;
}

/** A convex polygon less the rect in plan: the convex pieces outside it (the polygon itself when they do not meet). */
export function subtractRectXZ(poly: readonly THREE.Vector3[], rect: HallRect): THREE.Vector3[][] {
  const pieces: THREE.Vector3[][] = [];
  let rest = [...poly];
  for (const [nx, nz, at] of rectPlanes(rect)) {
    const outside = clipHalf(rest, -nx, -nz, -at);
    if (outside.length >= 3) pieces.push(outside);
    rest = clipHalf(rest, nx, nz, at);
    if (rest.length < 3) break;
  }
  return pieces;
}

/**
 * World triangles of `mesh` that pass `keep` (world normal, mean height), clipped to the rect and
 * fanned back into triangles; positions are world metres.
 */
export function hallTriangles(mesh: THREE.Mesh, rect: HallRect, keep: (normal: THREE.Vector3, y: number) => boolean, less: readonly HallRect[] = []): number[] {
  mesh.updateWorldMatrix(true, false);
  const pos = mesh.geometry.attributes.position as THREE.BufferAttribute, index = mesh.geometry.index;
  const count = index ? index.count : pos.count;
  const out: number[] = [];
  const n = new THREE.Vector3(), e = new THREE.Vector3();
  for (let i = 0; i + 2 < count; i += 3) {
    const tri = [0, 1, 2].map((k) => new THREE.Vector3().fromBufferAttribute(pos, index ? index.getX(i + k) : i + k).applyMatrix4(mesh.matrixWorld));
    const [a, b, c] = tri as [THREE.Vector3, THREE.Vector3, THREE.Vector3];
    const hall = tri.map((v) => hallCoords(rect, v.x, v.z));
    if (hall.every(([u]) => u < rect.along[0]) || hall.every(([u]) => u > rect.along[1]) ||
      hall.every(([, v]) => v < rect.across[0]) || hall.every(([, v]) => v > rect.across[1])) continue;
    n.subVectors(b, a).cross(e.subVectors(c, a));
    if (n.lengthSq() < 1e-12) continue;
    n.normalize();
    if (!keep(n, (a.y + b.y + c.y) / 3)) continue;
    const poly = clipTriangleXZ(tri, rect);
    // `less` rectangles are taken out of the polygon first, so overlapping overlays never lay a triangle twice.
    for (const piece of less.reduce((ps, r) => ps.flatMap((p) => subtractRectXZ(p, r)), [poly])) {
      // Keep the source winding: the fan of a clipped polygon turns the same way as its triangle.
      for (let k = 1; k + 1 < piece.length; k++) for (const v of [piece[0]!, piece[k]!, piece[k + 1]!]) out.push(v.x, v.y, v.z);
    }
  }
  return out;
}

/** The overlays hand over to the station's own look over the last FADE_M metres inside the hall. */
const hallFade = (rect: HallRect): PlanFade => ({ axis: rect.axis, along: rect.along, across: rect.across, width: FADE_M });
const rectFade = (rect: HallRect) => ({ glsl: planFadeGLSL(hallFade(rect)), uniforms: planFadeUniforms(hallFade(rect)) });
const shrink = (rect: HallRect, by: number): HallRect =>
  ({ axis: rect.axis, along: [rect.along[0] + by, rect.along[1] - by], across: [rect.across[0] + by, rect.across[1] - by] });

/** The fade of an overlay over the union of `rects`: 1 from FADE_M inside any of them, 0 outside all. */
export function unionFade(rects: readonly HallRect[], x: number, z: number): number {
  let f = 0;
  for (const rect of rects) {
    const [a, c] = hallCoords(rect, x, z);
    const d = Math.min(a - rect.along[0], rect.along[1] - a, c - rect.across[0], rect.across[1] - c);
    const t = Math.min(1, Math.max(0, d / FADE_M));
    f = Math.max(f, t * t * (3 - 2 * t));
  }
  return f;
}
/** `unionFade` as GLSL `float astraFade(vec2 p)` (the name the kit's shaders call), the rects baked in. */
function unionFadeGLSL(rects: readonly HallRect[]) {
  const f = (v: number) => v.toFixed(6);
  return /* glsl */ `
  float astraFadeIn(vec2 p, vec2 ax, vec4 r){
    vec2 h = vec2(dot(p, ax), dot(p, vec2(-ax.y, ax.x)));
    vec2 d = min(h-r.xy, r.zw-h);
    return smoothstep(0., ${FADE_M.toFixed(3)}, min(d.x, d.y));
  }
  float astraFade(vec2 p){
    float f = 0.;
    ${rects.map((r) => `f = max(f, astraFadeIn(p, vec2(${f(r.axis.x)},${f(r.axis.y)}), vec4(${f(r.along[0])},${f(r.across[0])},${f(r.along[1])},${f(r.across[1])})));`).join("\n    ")}
    return f;
  }`;
}

/** What the halls above draw themselves (floor and ceiling heights): slice 7 leaves their fully drawn interiors to them. */
const DRAWN: Array<{ rect: HallRect; floor?: [number, number]; ceiling?: [number, number] }> = [
  { rect: CENTRAL_B1, floor: [CENTRAL_B1.floorY - 0.06, CENTRAL_B1.floorY + 0.06] },
  { rect: EAST_B1, floor: [CENTRAL_B1.floorY - 0.15, EAST_B1.floorY + 0.06] },
  { rect: DRESSED_B1, ceiling: [CENTRAL_B1.floorY + CEILING_BAND[0], CENTRAL_B1.floorY + CEILING_BAND[1]] },
  ...ZONES.map(({ rect, floor }) => ({ rect, floor, ceiling: [floor[0] + CEILING_BAND[0], CENTRAL_B1.floorY + CEILING_BAND[1]] as [number, number] })),
];

/**
 * World triangles of `mesh` (level floors or level ceilings) for each of B1_HALLS, clipped to its rect, at the
 * heights it takes, less what an earlier hall of the list or the fully drawn interior of a hall above already
 * covers; positions are world metres, one list per hall.
 */
export function b1HallTriangles(mesh: THREE.Mesh, surface: "floor" | "ceiling"): number[][] {
  mesh.updateWorldMatrix(true, false);
  const pos = mesh.geometry.attributes.position as THREE.BufferAttribute, index = mesh.geometry.index;
  const count = index ? index.count : pos.count;
  const out = B1_HALLS.map(() => [] as number[]);
  const n = new THREE.Vector3(), e = new THREE.Vector3();
  const within = (y: number, range?: [number, number]) => !!range && y > range[0] && y < range[1];
  const touches = (tri: THREE.Vector3[], rect: HallRect) => {
    const hall = tri.map((v) => hallCoords(rect, v.x, v.z));
    return !(hall.every(([u]) => u < rect.along[0]) || hall.every(([u]) => u > rect.along[1]) ||
      hall.every(([, v]) => v < rect.across[0]) || hall.every(([, v]) => v > rect.across[1]));
  };
  for (let i = 0; i + 2 < count; i += 3) {
    const tri = [0, 1, 2].map((k) => new THREE.Vector3().fromBufferAttribute(pos, index ? index.getX(i + k) : i + k).applyMatrix4(mesh.matrixWorld));
    const [a, b, c] = tri as [THREE.Vector3, THREE.Vector3, THREE.Vector3];
    const y = (a.y + b.y + c.y) / 3;
    if (!B1_HALLS.some((h) => within(y, h[surface]) && touches(tri, h.rect))) continue;
    n.subVectors(b, a).cross(e.subVectors(c, a));
    if (n.lengthSq() < 1e-12) continue;
    n.normalize();
    if (surface === "floor" ? n.y <= 0.95 : Math.abs(n.y) <= 0.992) continue;
    const claimed = DRAWN.filter((d) => within(y, d[surface]) && touches(tri, d.rect)).map((d) => shrink(d.rect, FADE_M));
    B1_HALLS.forEach((h, k) => {
      if (!within(y, h[surface]) || !touches(tri, h.rect)) return;
      let pieces = [clipTriangleXZ(tri, h.rect)].filter((p) => p.length >= 3);
      for (const rect of claimed) pieces = pieces.flatMap((p) => subtractRectXZ(p, rect));
      // Keep the source winding: the fan of a clipped polygon turns the same way as its triangle.
      for (const poly of pieces) for (let j = 1; j + 1 < poly.length; j++) for (const v of [poly[0]!, poly[j]!, poly[j + 1]!]) out[k]!.push(v.x, v.y, v.z);
      claimed.push(h.rect);
    });
  }
  return out;
}

/**
 * Honed grey stone over the skin's warm day tile: a gain on what is drawn, so the bake, grout and lamp pools
 * stay. The phone tier has no film grade and draws straight to the screen (the gain acts on display values), so
 * it takes its own gain; both are measured to land on (139, 134, 128) sRGB on the same patch at c_mid.
 */
const STONE_GAIN = { desktop: new THREE.Vector3(0.74, 0.8, 0.88), phone: new THREE.Vector3(0.92, 0.92, 0.94) };
/**
 * Honed slab finish (2026-12-17 JST), all ratios on the drawn floor: the skin's world-axis 0.6 m tile is undone
 * (`undo`, 0–1) and the slabs are laid on the station's 20° grid instead (`slab` metres, joints `joint` m half-width,
 * darkened by `jointDepth`, eased arrises `arris` m wide catching ±`lip`), with slab tone ±`tone`/2, broad
 * slab-by-slab warmth ±`warmth`/2, soft aggregate ±`grain`/2 and a damped glancing sheen up to `sheen`, weaker by
 * `across` when looking across the luminaire rows and gone between `fadeM` metres. `maxGain` is the 8-bit limit.
 */
export const STONE_FINISH = {
  undo: 1, slab: 0.6, joint: 0.001, jointDepth: 0.3, arris: 0.003, lip: 0.05, tone: 0.04, warmth: 0.035, grain: 0.05,
  sheen: 0.26, across: 0.4, fadeM: [28, 60] as [number, number], maxGain: 1.5,
} as const;

/** Contact occlusion at the feet of Central B1's piers: mask texel, reach from the face, seam strength (crease + broad). */
const CONTACT = { texel: 0.125, crease: 0.3, reach: 0.75, creaseGain: 0.28, broadGain: 0.17, minTop: 1.8 } as const;
type ContactMask = { map: THREE.DataTexture; axis: THREE.Vector2; box: [number, number, number, number]; floorY: number; feet: number };

/**
 * Soft floor-side contact occlusion along the feet of `mesh`'s vertical faces (the PLATEAU piers and barriers) that
 * stand on `hall`'s datum and rise at least CONTACT.minTop: each face is cut 8 cm above the floor (the gate
 * thresholds' tolerance) and the cut, the measured footprint, is baked once into an R8 distance mask over the hall
 * in hall coordinates, darkest at the seam and gone by CONTACT.reach. The stone overlay samples it only on the
 * datum floor it already covers, so holes, steps and other levels are never darkened. Null when no face stands there.
 */
function contactMask(mesh: THREE.Mesh, hall: HallRect & { floorY: number }): ContactMask | null {
  const { floorY } = hall, cut = floorY + 0.08, { texel, crease, reach } = CONTACT;
  mesh.updateWorldMatrix(true, false);
  const pos = mesh.geometry.attributes.position as THREE.BufferAttribute, index = mesh.geometry.index;
  const count = index ? index.count : pos.count;
  const w = Math.ceil((hall.along[1] - hall.along[0]) / texel), h = Math.ceil((hall.across[1] - hall.across[0]) / texel);
  const data = new Uint8Array(w * h);
  const smooth = (t: number) => { const s = Math.min(1, Math.max(0, t)); return s * s * (3 - 2 * s); };
  const n = new THREE.Vector3(), e = new THREE.Vector3();
  let feet = 0;
  for (let i = 0; i + 2 < count; i += 3) {
    const tri = [0, 1, 2].map((k) => new THREE.Vector3().fromBufferAttribute(pos, index ? index.getX(i + k) : i + k).applyMatrix4(mesh.matrixWorld));
    const [a, b, d] = tri as [THREE.Vector3, THREE.Vector3, THREE.Vector3];
    if (Math.min(a.y, b.y, d.y) >= cut || Math.max(a.y, b.y, d.y) < floorY + CONTACT.minTop) continue;
    n.subVectors(b, a).cross(e.subVectors(d, a));
    if (n.lengthSq() < 1e-10 || Math.abs(n.normalize().y) > 0.05) continue;
    // The face's footprint: where it crosses the cut (two edges of a vertical triangle).
    const ends: Array<[number, number]> = [];
    for (let k = 0; k < 3; k++) {
      const p = tri[k]!, q = tri[(k + 1) % 3]!;
      if ((p.y < cut) === (q.y < cut)) continue;
      const t = (cut - p.y) / (q.y - p.y);
      ends.push(hallCoords(hall, p.x + (q.x - p.x) * t, p.z + (q.z - p.z) * t));
    }
    if (ends.length !== 2) continue;
    const [[u0, v0], [u1, v1]] = ends as [[number, number], [number, number]];
    const i0 = Math.max(0, Math.floor((Math.min(u0, u1) - reach - hall.along[0]) / texel));
    const i1 = Math.min(w - 1, Math.ceil((Math.max(u0, u1) + reach - hall.along[0]) / texel));
    const j0 = Math.max(0, Math.floor((Math.min(v0, v1) - reach - hall.across[0]) / texel));
    const j1 = Math.min(h - 1, Math.ceil((Math.max(v0, v1) + reach - hall.across[0]) / texel));
    if (i0 > i1 || j0 > j1) continue;
    feet++;
    const du = u1 - u0, dv = v1 - v0, len2 = du * du + dv * dv;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const u = hall.along[0] + (i + 0.5) * texel, v = hall.across[0] + (j + 0.5) * texel;
      const t = len2 > 1e-12 ? Math.min(1, Math.max(0, ((u - u0) * du + (v - v0) * dv) / len2)) : 0;
      const dist = Math.hypot(u - u0 - du * t, v - v0 - dv * t);
      if (dist >= reach) continue;
      const k = 1 - smooth(dist / crease);
      const m = Math.round((CONTACT.creaseGain * k * k + CONTACT.broadGain * (1 - smooth(dist / reach))) * 255);
      if (m > data[j * w + i]!) data[j * w + i] = m;
    }
  }
  if (!feet) return null;
  const map = new THREE.DataTexture(data, w, h, THREE.RedFormat, THREE.UnsignedByteType);
  Object.assign(map, { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false, unpackAlignment: 1, name: "astra-ikb-contact" });
  map.needsUpdate = true;
  return { map, axis: hall.axis, box: [hall.along[0], hall.across[0], hall.along[0] + w * texel, hall.across[0] + h * texel], floorY, feet };
}

/**
 * The stone overlay: a ratio on the drawn floor (multiplicative blend). `rows` is the luminaire row direction the
 * sheen favours (null: no preferred direction, for overlays spanning halls with both). `field` replaces the slab
 * finish (its `fn` at file scope, its `body` in main defining `joint`, `warm` and a `stoneColor` ratio).
 */
export function stoneTint(fade: { glsl: string; uniforms: Record<string, THREE.IUniform> }, gain: THREE.Vector3, contact?: ContactMask | null,
  rows: THREE.Vector2 | null = AXIS, field?: StoneField | null, pierSheen = false) {
  const F = STONE_FINISH, f = (v: number) => v.toFixed(6);
  const contactUniforms: Record<string, THREE.IUniform> = contact ? {
    contactMap: { value: contact.map }, contactAxis: { value: contact.axis.clone() },
    contactBox: { value: new THREE.Vector4(...contact.box) }, contactFloor: { value: contact.floorY },
  } : {};
  const contactGLSL = contact ? /* glsl */ `
      uniform sampler2D contactMap;
      uniform vec2 contactAxis;
      uniform vec4 contactBox;
      uniform float contactFloor;
      // The pier-foot mask, only on the datum floor inside its hall (0 elsewhere: never past its edge).
      float contactAt(vec3 w){
        vec2 h = vec2(dot(w.xz, contactAxis), dot(w.xz, vec2(-contactAxis.y, contactAxis.x)));
        vec2 uv = (h-contactBox.xy)/(contactBox.zw-contactBox.xy);
        if (any(lessThan(uv, vec2(0.))) || any(greaterThan(uv, vec2(1.))) || abs(w.y-contactFloor) > .1) return 0.;
        return texture2D(contactMap, uv).r;
      }` : "";
  return new THREE.ShaderMaterial({
    name: "astra-ikb-stone",
    uniforms: { ...fade.uniforms, gain: { value: gain }, rowsAx: { value: rows ? rows.clone().normalize() : new THREE.Vector2() }, ...contactUniforms },
    vertexShader: /* glsl */ `
      varying vec3 world;
      void main(){
        world = (modelMatrix*vec4(position,1.)).xyz;
        gl_Position = projectionMatrix*viewMatrix*vec4(world,1.);
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 world;
      uniform vec3 gain;
      uniform vec2 rowsAx;
      ${fade.glsl}
      ${astraNoiseGLSL}
      ${contactGLSL}
      const float S = ${f(F.slab)}, J = ${f(F.joint)};
      // The station grid: the hall axis, 20° off east (AXIS), anchored at the station origin.
      const vec2 AX = vec2(${f(AXIS.x)}, ${f(AXIS.y)});
      // Box-filtered share of a pixel (footprint fw metres) inside the band |x| < w: sub-pixel joints keep only their share.
      float band(float x, float w, float fw){ return clamp((min(x+.5*fw, w)-max(x-.5*fw, -w))/fw, 0., 1.); }
      // What the skin's pavement() draws on top of a neutral tile (its world-axis 0.6 m tile: grout, arris, per-tile
      // tone, bay stripes), mirrored term for term from astraSkin.ts so the overlay can divide it out (no double grid).
      float skinGrid(vec2 p){
        vec2 gv = p/.6, tileId = floor(gv);
        vec2 dj = (.5-abs(fract(gv)-.5))*.6;
        vec2 aj = max(fwidth(gv)*.6, vec2(1e-4));
        float jd = min(dj.x, dj.y), ja = dj.x < dj.y ? aj.x : aj.y;
        float grout = (1.-smoothstep(.002-ja*.7, .002+ja*.7, jd))*clamp(.006/ja, .25, 1.);
        float arris = smoothstep(.002, .003+ja, jd)*(1.-smoothstep(.0055, .008+ja, jd))*min(1., .004/ja);
        float grain = mix(hash(floor(p*390.)), .5, smoothstep(.002, .014, length(fwidth(p))));
        float tile = .29*(.905+.07*hash(tileId))*(.83+.095*cos(p.y*1.570796)+.1*cos(p.x*1.81))
          *(1.+arris*(.08*(hash(tileId+.37)*2.-1.)-.025));
        // Grout over tile at mid day (the overlay has no day): (.165, .165, .163)*(.9+.2*grain).
        return tile/(.29*.94*.83)*(1.-grout+grout*.165*(.9+.2*grain)/tile);
      }
      ${field ? field.fn : ""}
      void main(){
        vec2 p = world.xz;
        float fade = astraFade(p);
        // Broad flat mottle, never a pattern.
        float cloud = noise(p*.35)*.6+noise(p*1.7)*.4;
        float m = mix(1., 1./max(skinGrid(p), .4), ${f(F.undo)})*(.95+.09*cloud);
        ${field ? field.body : /* glsl */ `
        // Slabs on the station grid; their detail goes into the mean before it can alias (a slab under ~5 px).
        vec2 h = vec2(dot(p, AX), dot(p, vec2(-AX.y, AX.x)));
        vec2 fw = max(fwidth(h), vec2(1e-4));
        float far = smoothstep(S*.06, S*.22, max(fw.x, fw.y));
        vec2 id = floor(h/S), e = .5*S-abs((fract(h/S)-.5)*S);
        float joint = mix(max(band(e.x, J, fw.x), band(e.y, J, fw.y)), 4.*J/S, far);
        float arris = max(band(e.x, J+${f(F.arris)}, fw.x)-band(e.x, J, fw.x), band(e.y, J+${f(F.arris)}, fw.y)-band(e.y, J, fw.y))*(1.-far);
        m *= (1.-${f(F.jointDepth)}*joint)*(1.+arris*(${f(F.lip)}*(hash(id+.37)*2.-1.)-.01));
        ${contact ? `// Central hall: cooler stone between warm pools, with a soft polish across each slab.
        float polish = (1.-far)*(1.-joint);
        m *= .94+polish*(.12*(hash(id+3.2)-.5)+.09*smoothstep(.1,.3,min(e.x,e.y)));
        m *= 1.-.19*joint;` : ""}
        // Slab by slab: a little tone, and warmth that drifts broadly so neighbours stay close.
        float warm = ${f(F.warmth)}*(noise(id*.21)-.5+.4*(hash(id+7.1)-.5)*(1.-far));
        m *= 1.+${f(F.tone)}*(hash(id)-.5)*(1.-far);
        // Soft fine aggregate (2 cm and 9 cm), filtered out as each falls below a pixel.
        float fa = length(fwidth(p));
        m *= 1.+${f(F.grain)}*((noise(h*48.)-.5)*(1.-smoothstep(.004, .012, fa))+.6*(noise(h*11.)-.5)*(1.-smoothstep(.015, .045, fa)));`}
        // Damped honed sheen: the drawn light (the station's own lamps and soffit) lifts at glancing angles, more
        // looking along the luminaire rows, mottled, matt in the joints, gone with distance. No image, no lamp.
        vec3 V = normalize(cameraPosition-world);
        float d = abs(dot(V.xz/max(length(V.xz), 1e-4), rowsAx));
        float along = 1.-${f(F.across)}*(1.-d*d)*step(.5, dot(rowsAx, rowsAx));
        m *= 1.+${f(F.sheen)}*pow(1.-clamp(V.y, 0., 1.), 5.)*along*(.8+.4*cloud)*(1.-.7*joint)
          *(1.-smoothstep(${f(F.fadeM[0])}, ${f(F.fadeM[1])}, distance(world, cameraPosition)));
        vec3 g = mix(vec3(1.), min(gain*m*vec3(1.+warm, 1., 1.-warm)${field ? "*stoneColor" : ""}, vec3(${f(F.maxGain)})), fade);
        ${contact && pierSheen ? /* glsl */ `
        // Trace the short, blurred return of the measured pier feet in the stone. A sample
        // below the skirt hides the enamel above it. No mirrored station draw or extra texture.
        vec2 away = -V.xz/max(length(V.xz),.001);
        float slope = max(V.y,0.)/max(length(V.xz),.001);
        float rough = noise(p*82.)-.5;
        vec2 start = world.xz+vec2(-away.y,away.x)*rough*.10;
        vec3 tint = vec3(0.);
        float openRay = 1.;
        for (int i=0; i<10; i++) {
          float stepM = (.5+float(i))*.26;
          float h = stepM*slope+.07*rough;
          float hit = smoothstep(.045,.22,contactAt(vec3(start.x+away.x*stepM,world.y,start.y+away.y*stepM)));
          vec3 coat = mix(vec3(-.48,-.45,-.40),vec3(.24,.11,-.01),smoothstep(.32,.54,h));
          coat = mix(coat,vec3(.46,.41,.33),smoothstep(.79,1.,h));
          tint += openRay*hit*coat*(1.-smoothstep(1.2,2.6,stepM))*(1.-smoothstep(1.5,2.1,h));
          openRay *= 1.-hit;
        }
        g = min(vec3(1.5),g*(1.+tint*fade*(1.-joint)*(.83+.28*rough)));
        ` : ""}
        ${contact ? "g *= 1.-contactAt(world)*fade;" : ""}
        // Blend: floor*(rgb + alpha) = floor*g, which may lift a channel above 1 on an 8-bit target too. Alpha is
        // .5 unless a contact shadow takes g below it (an 8-bit target clamps a negative rgb).
        float a = min(.5, min(g.r, min(g.g, g.b)));
        gl_FragColor = vec4(g-a, a);
      }`,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    // Grazing angles on Metal need more depth bias for the re-cut floor triangles. At Central 2, -4/-4 was
    // the smallest tested bias that stopped the rectangular patches while keeping depth testing.
    polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
    // No colour-space step: a ratio, not a colour.
    blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.DstColorFactor, blendDst: THREE.SrcAlphaFactor,
    blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
  });
}


/** The dark skirt as skin bands (axis-aligned boxes, at most two). */
const skirt = (height: number, color: number): AstraShellBand[] =>
  SKIRT_BANDS.map(({ box, floorY }) => ({ color, y: [floorY - 0.05, floorY + height], box }));

/**
 * A clone of `material` the skin paints with the dark skirt inside the hall (skin bands, vertical faces
 * only); it keeps the source's finish and cladding panels.
 */
function skirted(material: THREE.Material, bands: AstraShellBand[]): THREE.Material | null {
  if (material instanceof THREE.ShaderMaterial) return null;
  const finish = astraFinishFor(material);
  if (!finish || finish === "lit" || finish === "glass") return null;
  const mark = astraShellMark(material);
  const twin = material.clone();
  twin.name = material.name;
  markAstraShell(twin, { ...(mark?.panels ? { panels: mark.panels } : {}), ...(mark?.lamps ? { lamps: mark.lamps } : {}), finish, bands });
  return twin;
}

/** Hide the old 1.2 m fixture boxes (36 indices each, central-look.ts) whose world centre passes `hide`. */
function hideOldFixtures(mesh: THREE.Mesh, hide: (centre: THREE.Vector3) => boolean): (() => void) | null {
  const geometry = mesh.geometry, index = geometry.index;
  if (!index || index.count % 36) return null;
  mesh.updateWorldMatrix(true, false);
  const pos = geometry.attributes.position as THREE.BufferAttribute;
  const keep: number[] = [];
  const p = new THREE.Vector3(), c = new THREE.Vector3();
  let hidden = 0;
  for (let o = 0; o < index.count; o += 36) {
    c.set(0, 0, 0);
    for (let k = o; k < o + 36; k++) c.add(p.fromBufferAttribute(pos, index.getX(k)));
    c.multiplyScalar(1 / 36).applyMatrix4(mesh.matrixWorld);
    if (hide(c)) { hidden++; continue; }
    for (let k = o; k < o + 36; k++) keep.push(index.getX(k));
  }
  if (!hidden) return null;
  geometry.setIndex(keep);
  mesh.userData.astraIkbHiddenFixtures = hidden;
  return () => { geometry.setIndex(index); delete mesh.userData.astraIkbHiddenFixtures; };
}

/**
 * The fake continuation the station paints behind its portals (materials.ts beyondMaterial: dark ceiling,
 * bare tubes, near-black depth) in the hall's palette instead, inside the rect: off-white panels with soft
 * cased luminaires, grey stone, and a softly lit opaque backdrop. Same draw, same mesh; only the colour
 * the station's shader settles on is replaced, so the collider is untouched.
 */
const BEYOND_ASTRA = /* glsl */ `
        {
          // A shallow stage behind the access fence. Intersect a parallel backing
          // plane, so the end wall stays put as the eye moves. No doors or signs.
          vec3 face = cross(dFdx(vWorldP),dFdy(vWorldP));
          vec2 axis = vec2(face.z,-face.x)/max(length(face.xz),1e-10);
          float reach = 9.6/max(abs(dot(rd.xz,vec2(-axis.y,axis.x))),.22);
          float u = dot(vWorldP.xz+reach*rd.xz,axis);
          float backY = (vWorldP.y-vBand.x+rd.y*reach)/H;
          float blur = max(.015,fwidth(u));
          float bay = abs(mod(u+2.4,4.8)-2.4);
          float joint = gtPulse(u/.8,.012,blur/.8);
          float pilaster = 1.-smoothstep(.33,.39+blur,bay);
          float crown = smoothstep(.78,.81,backY);
          float sconce = exp(-3.24*(bay-1.85)*(bay-1.85));
          vec3 glow = vec3(1.,.76,.46);
          vec3 back = mix(vec3(.19,.165,.144),vec3(.33,.31,.274),pilaster);
          back *= (1.-.34*joint)*(.51+.42*clamp(backY,0.,1.)+.14*cos(u*1.309));
          back *= .37+.63*smoothstep(.09,.11,backY);
          back *= 1.-.44*crown;
          back += glow*(.35*sconce+.08)*exp(-abs(backY-.76)*3.6);
          back += glow*(.45+1.12*sconce)*(1.-pilaster)*exp(-abs(backY-.803)*95.);
          back += vec3(.06,.11,.115)*(1.-smoothstep(.015,.021,abs(backY-.425)));
          float lit = .56+.44*exp(-t/12.);
          vec3 aCeil = mix(vec3(.60,.588,.556), vec3(.52,.51,.48), seam*exp(-tC/5.))*lit;
          float housing = gtPulse(qL.x, lampX+.035, wL.x)*gtPulse(qL.y, lampY+.025, wL.y);
          aCeil = mix(aCeil, vec3(.46,.455,.44)*lit, housing);
          aCeil = mix(aCeil, vec3(1.5,1.34,1.08), lamp*(.52+.48*res));
          vec3 aFloor = mix(vec3(.25,.24,.226), vec3(.215,.207,.195), grout*exp(-tF/5.))*lit;
          aFloor += glow*(.41*refl*fres+.09*sconce*exp(-abs(backY+.45)*2.6));
          float wall = smoothstep(-.014,.014,backY)*(1.-smoothstep(.98,1.02,backY));
          vec3 aCol = mix(down ? aFloor : aCeil, back*vig, wall);
          aCol = mix(aCol,vec3(.205,.189,.165),.38*smoothstep(6.,24.,min(reach,t)));
          col = mix(col, aCol, astraFade(vWorldP.xz));
        }
        vec4 diffuseColor = vec4(col * diffuse, opacity);`;

function astraBeyond(mesh: THREE.Mesh, rects: readonly HallRect[]): (() => void) | null {
  const source = mesh.material;
  if (Array.isArray(source) || !source.onBeforeCompile) return null;
  const twin = source.clone();
  twin.name = source.name;
  twin.onBeforeCompile = (shader, renderer) => {
    source.onBeforeCompile(shader, renderer);
    const end = "vec4 diffuseColor = vec4(col * diffuse, opacity);";
    if (!shader.fragmentShader.includes(end)) return;
    shader.fragmentShader = shader.fragmentShader
      .replace("void main() {", `${unionFadeGLSL(rects)}\nvoid main() {`)
      .replace(end, BEYOND_ASTRA);
  };
  twin.customProgramCacheKey = () => `${source.customProgramCacheKey()}-astra-ikb`;
  mesh.material = twin;
  return () => { mesh.material = source; twin.dispose(); };
}

/**
 * A ceiling lookup for `luminaireGrid` under stepped or coffered ceilings: every point of a grid fixture's
 * footprint answers with the lowest ceiling over that whole housing, so the fixture hangs just under the beams
 * (or the low end of a step) instead of being skipped. Null where the housing would leave the ceiling or
 * bridge more than 0.6 m.
 */
function bridged(ceilingAt: (x: number, z: number) => number | null, axis: THREE.Vector2) {
  const cross = new THREE.Vector2(-axis.y, axis.x);
  const memo = new Map<string, number | null>();
  return (x: number, z: number): number | null => {
    const u = Math.round((x * axis.x + z * axis.y) / FIXTURE_PITCH) * FIXTURE_PITCH;
    const v = Math.round((x * cross.x + z * cross.y) / ROW_PITCH) * ROW_PITCH;
    const key = `${u},${v}`;
    if (!memo.has(key)) {
      const heights: number[] = [];
      for (const t of [-0.5, -0.25, 0, 0.25, 0.5]) for (const side of [-0.16, 0.16]) {
        const h = ceilingAt(axis.x * (u + t * HOUSING_LENGTH) + cross.x * (v + side), axis.y * (u + t * HOUSING_LENGTH) + cross.y * (v + side));
        if (h !== null) heights.push(h);
      }
      memo.set(key, heights.length === 10 && Math.max(...heights) - Math.min(...heights) <= 0.6 ? Math.min(...heights) : null);
    }
    return memo.get(key)!;
  };
}

/**
 * Skirt strips for the faces of `mesh` (walls or piers) in the rects: each vertical triangle cut to the band
 * from just under the floor beside it to `height` above it. Faces the skin's bands already skirt (`banded`) are
 * left out. World positions.
 */
export function skirtStrips(mesh: THREE.Mesh, rects: HallRect[], floorAt: (x: number, z: number) => number | null, height: number,
  banded: (x: number, z: number, floorY: number) => boolean): number[] {
  mesh.updateWorldMatrix(true, false);
  const pos = mesh.geometry.attributes.position as THREE.BufferAttribute, index = mesh.geometry.index;
  const count = index ? index.count : pos.count;
  const out: number[] = [];
  const n = new THREE.Vector3(), e = new THREE.Vector3(), c = new THREE.Vector3();
  for (let i = 0; i + 2 < count; i += 3) {
    const tri = [0, 1, 2].map((k) => new THREE.Vector3().fromBufferAttribute(pos, index ? index.getX(i + k) : i + k).applyMatrix4(mesh.matrixWorld));
    const [a, b, d] = tri as [THREE.Vector3, THREE.Vector3, THREE.Vector3];
    n.subVectors(b, a).cross(e.subVectors(d, a));
    if (n.lengthSq() < 1e-10) continue;
    n.normalize();
    if (Math.abs(n.y) > 0.05) continue;
    c.copy(a).add(b).add(d).multiplyScalar(1 / 3);
    if (!rects.some((r) => inHall(r, c.x, c.z))) continue;
    const bottom = Math.min(a.y, b.y, d.y);
    // The floor on the face's side: the one nearest the face's foot.
    let floorY: number | null = null, side = 1;
    for (const s of [1, -1]) {
      const f = floorAt(c.x + n.x * 0.3 * s, c.z + n.z * 0.3 * s);
      if (f !== null && f > bottom - 0.1 && f < bottom + 0.6 && (floorY === null || Math.abs(f - bottom) < Math.abs(floorY - bottom))) { floorY = f; side = s; }
    }
    if (floorY === null || banded(c.x, c.z, floorY)) continue;
    // A level band on a sloped floor (the East concourse ramp) floats over its low end and steps from triangle
    // to triangle (#2218): faces whose floor beside them is not level end to end keep the plain wall.
    const out0 = c.x * n.x + c.z * n.z + 0.3 * side;
    const floorAtEnds = (points: THREE.Vector3[]) => {
      const along = points.map((v) => v.z * n.x - v.x * n.z), lo = Math.min(...along), hi = Math.max(...along);
      const inset = Math.min(0.1, (hi - lo) / 4);
      return [lo + inset, hi - inset].map((t) => floorAt(-n.z * t + n.x * out0, n.x * t + n.z * out0));
    };
    const ends = floorAtEnds(tri);
    if (ends[0] !== null && ends[1] !== null && Math.abs(ends[0]! - ends[1]!) > 0.02) continue;
    let poly = tri;
    for (const [sign, at] of [[1, floorY - 0.05], [-1, floorY + height]] as const) {
      const next: THREE.Vector3[] = [];
      for (let k = 0; k < poly.length; k++) {
        const p = poly[k]!, q = poly[(k + 1) % poly.length]!;
        const dp = (p.y - at) * sign, dq = (q.y - at) * sign;
        if (dp >= 0) next.push(p);
        if ((dp >= 0) !== (dq >= 0)) next.push(p.clone().lerp(q, dp / (dp - dq)));
      }
      poly = next;
      if (poly.length < 3) break;
    }
    if (poly.length < 3) continue;
    // Past the hall's edge the floor has no height, so such a face is judged by the floor beside its band alone.
    if (ends.includes(null) && floorAtEnds(poly).some((y) => y !== null && Math.abs(y - floorY!) > 0.02)) continue;
    // On the face itself (depth offset in the material): an offset off the face opens a slit at every corner.
    for (let k = 1; k + 1 < poly.length; k++) for (const v of [poly[0]!, poly[k]!, poly[k + 1]!]) out.push(v.x, v.y, v.z);
  }
  return out;
}

function overlay(positions: number[], material: THREE.Material, name: string, renderOrder: number) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.computeBoundingSphere();
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = name;
  mesh.renderOrder = renderOrder;
  // Look only: never a walk, camera or skin target.
  mesh.userData.astraSkin = false;
  mesh.raycast = () => {};
  return mesh;
}

/** Dress Ikebukuro Central B1 and the East concourse. Returns a disposer that restores every material and fixture and removes what it added. */
export function dressIkebukuroCentral(root: THREE.Object3D, camera: THREE.Camera, search: string, highQuality: boolean, cutVault?: typeof vaultCut): (() => void) | null {
  const byRole = new Map<string, THREE.Mesh>();
  for (const child of root.children) child.traverse((o) => {
    const role = o.userData.gteki_role as string | undefined;
    if (o instanceof THREE.Mesh && !(o instanceof THREE.InstancedMesh) && o.visible && role && !byRole.has(role)) byRole.set(role, o);
  });
  const floor = byRole.get("floor"), ceiling = byRole.get("ceiling");
  if (!floor || !ceiling) return null;
  const rect = DRESSED_B1, { floorY } = CENTRAL_B1;
  const added: THREE.Object3D[] = [];
  const owned: Array<{ dispose(): void }> = [];
  const undo: Array<() => void> = [];
  const gain = highQuality ? STONE_GAIN.desktop : STONE_GAIN.phone;
  // Orange Road's east lane (or_s__or_n) takes its own terrazzo field: the walking surface of its measured corridor
  // (ORANGE_ROAD, slope included), a hair past its edges so the hall stone's complementary mask meets it softly.
  const orangeFloor = hallTriangles(floor, orangeRect(ORANGE_ROAD.pad),
    (n, y) => n.y > 0.95 && y > ORANGE_ROAD.floor[0] && y < ORANGE_ROAD.floor[1]);
  const cut = (fade: { glsl: string; uniforms: Record<string, THREE.IUniform> }) => (orangeFloor.length ? orangeCut(fade) : fade);

  // Floor: Central B1's walking surface at its datum (gate thresholds and stair landings sit within 6 cm), and
  // the East concourse's ramp, terraces and raised floor.
  const stoneTris = [
    ...hallTriangles(floor, CENTRAL_B1, (n, y) => n.y > 0.95 && Math.abs(y - floorY) < 0.06),
    ...hallTriangles(floor, EAST_B1, (n, y) => n.y > 0.95 && y > floorY - 0.15 && y < EAST_B1.floorY + 0.06),
  ];
  let contact: ContactMask | null = null;
  if (stoneTris.length) {
    // Ground the PLATEAU piers: contact occlusion along their measured feet on Central B1's datum floor.
    const barriers = byRole.get("barriers");
    contact = barriers ? contactMask(barriers, CENTRAL_B1) : null;
    if (contact) owned.push(contact.map);
    const material = stoneTint(cut(rectFade(rect)), gain, contact, AXIS, null, highQuality);
    owned.push(material);
    const stone = overlay(stoneTris, material, "astra-ikb-stone", 0.9);
    if (contact) stone.userData.astraIkbContactFeet = contact.feet;
    root.attach(stone);
    added.push(stone);
  }

  // The other halls: stone, soffit, luminaires and skirts.
  for (const { rect: region, floor: [lowest, highest], rows } of ZONES) {
    const tris = hallTriangles(floor, region, (n, y) => n.y > 0.95 && y > lowest && y < highest);
    if (!tris.length) continue;
    const material = stoneTint(cut(rectFade(region)), gain, null, rows);
    owned.push(material);
    const stone = overlay(tris, material, "astra-ikb-stone", 0.9);
    root.attach(stone);
    added.push(stone);
  }
  // Exit 40's step riser (#2839): take its faces out of the wall mesh, so no skirt strip is cut for them and no wall
  // paint shows, and draw them with the floor's own material and up-facing normals instead; the skin then lays the
  // day tile on them as on the floor beside them, and the hall stone below covers them.
  const riserStone: number[] = [];
  const wallStep = byRole.get("wall");
  if (wallStep && !Array.isArray(wallStep.material)) {
    wallStep.updateWorldMatrix(true, false);
    const geometry = wallStep.geometry as THREE.BufferGeometry;
    const pos = geometry.attributes.position as THREE.BufferAttribute, index = geometry.index;
    const count = index ? index.count : pos.count;
    const keep: number[] = [], picks: Array<{ world: THREE.Vector3[]; at: number[] }> = [];
    for (let i = 0; i + 2 < count; i += 3) {
      const at = [0, 1, 2].map((k) => (index ? index.getX(i + k) : i + k));
      const tri = at.map((vi) => new THREE.Vector3().fromBufferAttribute(pos, vi).applyMatrix4(wallStep.matrixWorld));
      if (isX40Riser(tri)) picks.push({ world: tri, at });
      else keep.push(...at);
    }
    if (picks.length) {
      geometry.setIndex(new THREE.BufferAttribute(new Uint32Array(keep), 1));
      undo.push(() => geometry.setIndex(index));
      const riserGeo = new THREE.BufferGeometry();
      for (const [name, attr] of Object.entries(geometry.attributes)) {
        const a = attr as THREE.BufferAttribute, item = a.itemSize, out: number[] = [];
        for (const { world, at } of picks) for (const k of [0, 1, 2, 0, 2, 1]) {
          if (name === "position") out.push(world[k]!.x, world[k]!.y, world[k]!.z);
          else if (name === "normal") out.push(0, 1, 0);
          else for (let j = 0; j < item; j++) out.push(a.getComponent(at[k]!, j));
        }
        riserGeo.setAttribute(name, new THREE.BufferAttribute(new Float32Array(out), item));
      }
      if (!riserGeo.attributes.normal) {
        riserGeo.setAttribute("normal", new THREE.Float32BufferAttribute(picks.flatMap(() => [0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0]), 3));
      }
      riserGeo.computeBoundingSphere();
      const riser = new THREE.Mesh(riserGeo, floor.material);
      riser.name = "astra-ikb-x40-riser";
      root.attach(riser);
      added.push(riser);
      for (const { world } of picks) for (const v of world) riserStone.push(v.x, v.y, v.z);
    }
  }

  // Slice 7's halls: one stone overlay for all of them, fading on the edge of their union.
  const halls = B1_HALLS.map((h) => h.rect);
  const hallsFade = { glsl: unionFadeGLSL(halls), uniforms: {} };
  // The landing at Exit 40's stair foot, where the stair cuts into the deep hall rect: same stone, fading out over
  // the stair foot on the union edge. The step riser's faces take the same stone as the floor beside them.
  const stoneRects = [...halls, X40_FOOT];
  const stoneFade = { glsl: unionFadeGLSL(stoneRects), uniforms: {} };
  // From the deep hall's own floor range up to the landing (26.10 m): one floor triangle slopes between the two.
  const footStone = hallTriangles(floor, X40_FOOT, (normal, y) => normal.y > 0.95 && y > 25.8 && y < 26.16, halls);
  const hallStone = [...b1HallTriangles(floor, "floor").flat(), ...footStone, ...riserStone];
  if (hallStone.length) {
    // Desktop: the vaulted North Link lays its own terrazzo (astraIkebukuroVault.ts), so the stone hands over to it.
    const material = stoneTint(cutVault ? cutVault(cut(stoneFade)) : cut(stoneFade), gain, null, null);
    owned.push(material);
    const stone = overlay(hallStone, material, "astra-ikb-stone", 0.9);
    root.attach(stone);
    added.push(stone);
  }
  // Orange Road: the same overlay (skin undo, gain, sheen, the piers' contact) with the terrazzo field for slabs.
  if (orangeFloor.length) {
    const material = stoneTint(orangeFade(), gain, contact, orangeRect().axis, orangeStone(highQuality));
    material.name = "astra-ikb-orange-stone";
    owned.push(material);
    const stone = overlay(orangeFloor, material, "astra-ikb-orange-stone", 0.9);
    root.attach(stone);
    added.push(stone);
  }
  // West concourse: the counter strips' warm spill and kick seam on the stone, and a graze on the wall over their
  // fascias, each on the strip's own (approach-gated) group.
  const west = dressWestSpill(root, floor, byRole.get("wall"), WEST_ARCADE, hallTriangles, highQuality);
  added.push(...west.meshes);
  owned.push(...west.materials);

  // Soffit: the level ceilings over the concourses, 3 mm below the old surface, in the kit's off-white panel
  // finish (a hair warm), fading into the old ceiling at the hall edge. Cased luminaires on the rally grid along
  // each hall, only where the soffit is fully drawn.
  const low = floorY + CEILING_BAND[0], high = floorY + CEILING_BAND[1];
  const ceilingAt = ceilingIndex([ceiling], low, high);
  const lowest = Math.min(...ZONES.map((z) => z.floor[0])) + CEILING_BAND[0];
  const zoneCeilingAt = ceilingIndex([ceiling], lowest, high);
  const reach = HOUSING_LENGTH / 2 + 0.2;
  const spots: THREE.Matrix4[] = [];
  let ceilingTris = 0;
  for (const [region, rows, bottom] of [[rect, AXIS, low], ...ZONES.map((z) => [z.rect, z.rows, z.floor[0] + CEILING_BAND[0]] as const)] as const) {
    const ceilingPositions = hallTriangles(ceiling, region, (n, y) => Math.abs(n.y) > 0.992 && y > bottom && y < high);
    if (!ceilingPositions.length) continue;
    ceilingTris += ceilingPositions.length / 9;
    for (let i = 1; i < ceilingPositions.length; i += 3) ceilingPositions[i]! -= 0.003;
    const soffit = soffitMaterial(rows, 0, "astra-ikb-soffit", { finish: "panel", fade: hallFade(region) });
    Object.assign(soffit, { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    owned.push(soffit);
    const soffitMesh = overlay(ceilingPositions, soffit, "astra-ikb-soffit", 0);
    // The kit's soffit reads the surface normal (level soffit vs slope).
    soffitMesh.geometry.computeVertexNormals();
    root.attach(soffitMesh);
    added.push(soffitMesh);
  }
  // Slice 7's halls: one soffit per luminaire row direction, each fading on the edge of the halls' union.
  const hallCeilings = b1HallTriangles(ceiling, "ceiling");
  for (const rows of new Set(B1_HALLS.map((h) => h.rows))) {
    const ceilingPositions = B1_HALLS.flatMap((h, i) => (h.rows === rows ? hallCeilings[i]! : []));
    if (!ceilingPositions.length) continue;
    ceilingTris += ceilingPositions.length / 9;
    for (let i = 1; i < ceilingPositions.length; i += 3) ceilingPositions[i]! -= 0.003;
    const fade = hallFade(halls[0]!);
    const soffit = soffitMaterial(rows, 0, "astra-ikb-soffit", { finish: "panel", fade });
    soffit.fragmentShader = soffit.fragmentShader.replace(planFadeGLSL(fade), hallsFade.glsl);
    Object.assign(soffit, { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    owned.push(soffit);
    const soffitMesh = overlay(ceilingPositions, soffit, "astra-ikb-soffit", 0);
    soffitMesh.geometry.computeVertexNormals();
    root.attach(soffitMesh);
    added.push(soffitMesh);
  }
  // Central B1 on the kit's grid, flush with its level ceiling. Past it the ceilings step up the ramp and are
  // coffered over the raised floor, and the north passage turns: there each luminaire hangs just under the
  // lowest ceiling over its housing (`bridged`).
  const east = (x: number, z: number) => hallCoords(rect, x, z)[0] >= CENTRAL_B1.along[1];
  for (const [region, rows, at, part] of [
    [rect, AXIS, ceilingAt, (x: number, z: number) => !east(x, z)],
    [rect, AXIS, bridged(ceilingAt, AXIS), east],
    ...ZONES.map((z) => [z.rect, z.rows, bridged(zoneCeilingAt, z.rows), () => true] as const),
  ] as const) {
    const box = new THREE.Box3();
    for (const a of region.along) for (const c of region.across) box.expandByPoint(new THREE.Vector3(a * AXIS.x - c * AXIS.y, floorY, a * AXIS.y + c * AXIS.x));
    const run = luminaireGrid(box, rows, at, (x, z) =>
      part(x, z) && [-1, 1].every((s) => inHall(region, x + rows.x * reach * s, z + rows.y * reach * s, FADE_M)), 0);
    spots.push(...run);
    // Only Central's level run shares this floor. The east ramp and cross passages do not.
    if (at === ceilingAt) undo.push(bindHallLights([floor], run, AXIS, floorY, [FIXTURE_PITCH, ROW_PITCH]));
  }
  // Slice 7's halls, each on its own axis; where halls overlap the first one (or a hall above) hangs them.
  const dressed = [rect, ...ZONES.map((z) => z.rect)];
  B1_HALLS.forEach(({ rect: region, rows, ceiling: [bottom, top], stationLamps }, i) => {
    if (stationLamps) return;
    const box = new THREE.Box3(), { x: ax, y: az } = region.axis;
    for (const a of region.along) for (const c of region.across) box.expandByPoint(new THREE.Vector3(a * ax - c * az, floorY, a * az + c * ax));
    spots.push(...luminaireGrid(box, rows, bridged(ceilingIndex([ceiling], bottom, top), rows), (x, z) =>
      [-1, 1].every((s) => inHall(region, x + rows.x * reach * s, z + rows.y * reach * s, FADE_M)) &&
      !dressed.some((r) => inHall(r, x, z)) && !halls.slice(0, i).some((r) => inHall(r, x, z)), 0));
  });
  // Orange Road's ceiling: a gentle warm wash, pooled round the luminaires that hang over the corridor (none added).
  const orangeCeiling = orangeFloor.length ? hallTriangles(ceiling, orangeRect(), (n, y) => Math.abs(n.y) > 0.992 &&
    y > ORANGE_ROAD.floor[0] + ORANGE_ROAD.ceiling[0] && y < ORANGE_ROAD.floor[1] + ORANGE_ROAD.ceiling[1]) : [];
  const pools = spots.map((m) => new THREE.Vector3().setFromMatrixPosition(m))
    .filter((v) => inHall(orangeRect(ORANGE_ROAD.poolReach), v.x, v.z)).map((v) => new THREE.Vector2(...orangeCoords(v.x, v.z)));
  if (orangeCeiling.length) {
    for (let i = 1; i < orangeCeiling.length; i += 3) orangeCeiling[i]! -= 0.005;
    const material = orangeWash(pools);
    owned.push(material);
    const wash = overlay(orangeCeiling, material, "astra-ikb-orange-wash", 0.5);
    root.attach(wash);
    added.push(wash);
  }
  if (spots.length) {
    const fixtures = luminaires(spots, "astra-ikb");
    root.attach(fixtures);
    added.push(fixtures);
  }
  const fixturesMesh = byRole.get("light_fixtures");
  const restoreFixtures = fixturesMesh ? hideOldFixtures(fixturesMesh, (c) =>
    (dressed.some((r) => inHall(r, c.x, c.z)) && c.y > lowest - 0.6 && c.y < high) ||
    B1_HALLS.some((h) => !h.stationLamps && inHall(h.rect, c.x, c.z) && c.y > h.ceiling[0] - 0.6 && c.y < h.ceiling[1])) : null;
  if (restoreFixtures) undo.push(restoreFixtures);

  const beyond = byRole.get("portal_beyond");
  const restoreBeyond = beyond ? astraBeyond(beyond, BEYOND_RECTS) : null;
  if (restoreBeyond) undo.push(restoreBeyond);

  // Piers and walls: ivory on a dark skirt (rally pier skirt 0.41 m, wall skirt 0.3 m) inside the hall.
  const swapped: Array<[THREE.Mesh, THREE.Material | THREE.Material[]]> = [];
  for (const [role, height, color] of [["barriers", 0.41, 0x3a464d], ["wall", 0.3, 0x424d54]] as const) {
    const mesh = byRole.get(role);
    if (!mesh || Array.isArray(mesh.material)) continue;
    const twin = skirted(mesh.material, skirt(height, color));
    if (!twin) continue;
    if (role === "barriers") twin.userData.astraCentralPier = true;
    owned.push(twin);
    swapped.push([mesh, mesh.material]);
    mesh.material = twin;
  }

  // Past the two skin bands (Central B1's floor, the raised East floor) the skirt is geometry: the foot of each
  // wall and pier face, cut at the height of the floor beside it.
  const footLow = Math.min(...ZONES.map((z) => z.floor[0]));
  const footAt = ceilingIndex([floor], footLow, EAST_B1.floorY + 0.1);
  const hallFeet = B1_HALLS.map((h) => ceilingIndex([floor], h.floor[0], h.floor[1]));
  const hallFootAt = (x: number, z: number) => {
    for (let i = 0; i < halls.length; i++) if (inHall(halls[i]!, x, z)) { const y = hallFeet[i]!(x, z); if (y !== null) return y; }
    return null;
  };
  const banded = (x: number, z: number, y: number) =>
    SKIRT_BANDS.some(({ box: [x0, z0, x1, z1], floorY: f }) => x > x0 && x < x1 && z > z0 && z < z1 && Math.abs(y - f) < 0.06);
  let stripTris = 0;
  const stripColor = highQuality ? SKIRT_COLOR.desktop : SKIRT_COLOR.phone;
  for (const [role, height] of [["barriers", 0.41], ["wall", 0.3]] as const) {
    const mesh = byRole.get(role);
    if (!mesh) continue;
    const positions = skirtStrips(mesh, dressed, footAt, height, banded);
    // Slice 7's halls, each at its own floor heights; faces the halls above skirt are left to them.
    positions.push(...skirtStrips(mesh, halls, hallFootAt, height, (x, z, y) =>
      dressed.some((r) => inHall(r, x, z)) && y > footLow && y < EAST_B1.floorY + 0.1));
    if (!positions.length) continue;
    // Unlit, like the skin's band: the station's light rig leaves a lit strip near black.
    const material = new THREE.MeshBasicMaterial({ color: stripColor[role], side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
    // Phone: no pier enamel draw (dressWestPiers); the west piers' dado takes a nickel cap in this same draw instead.
    if (!highQuality && role === "barriers") capSkirt(material, unionFadeGLSL(WEST_ARCADE), WEST_FLOOR.y);
    owned.push(material);
    const strip = overlay(positions, material, `astra-ikb-skirt-${role}`, 0);
    stripTris += positions.length / 9;
    root.attach(strip);
    added.push(strip);
  }

  root.userData.astraIkebukuro = {
    polishY: highQuality && stoneTris.length && new URLSearchParams(search).get("floor") !== "sheen" ? floorY : undefined,
    floorTris: stoneTris.length / 9, hallFloorTris: hallStone.length / 9, ceilingTris, fixtures: spots.length,
    hiddenFixtures: fixturesMesh?.userData.astraIkbHiddenFixtures ?? 0, skirts: swapped.length, stripTris,
    orangeFloorTris: orangeFloor.length / 9, orangeCeilingTris: orangeCeiling.length / 9, orangePools: orangeCeiling.length ? pools.length : 0,
    westSpill: west.stats,
  };

  return () => {
    for (const o of added) {
      o.removeFromParent();
      if (o instanceof THREE.Mesh) o.geometry.dispose();
      if (o instanceof THREE.InstancedMesh) [o.material].flat().forEach((m) => m.dispose());
    }
    for (const [mesh, material] of swapped.reverse()) mesh.material = material;
    for (const f of undo) f();
    for (const resource of owned) resource.dispose();
    delete root.userData.astraIkebukuro;
  };
}

/**
 * Kit columns in the dressed halls (ikebukuro_kit_columns, built after the scene) take the same dark skirt as a
 * sleeve: one unlit open cylinder (round) or box (square) per column, 0.41 m from the floor it stands on, just
 * proud of the steel plinth, so the plinth's ribs and the body above it read as one skirt. Runs on every dresser
 * pass; meshes already dressed are skipped. On desktop the west concourse's bare piers also take their enamel
 * (dressWestPiers). Returns null when nothing changed.
 */
export function dressIkebukuroPiers(root: THREE.Object3D, highQuality: boolean): (() => void) | null {
  // The Central JR gate landmark rides on this every-pass hook: the kit's gate arrays join with the kit columns.
  const restores = [dressPierSleeves(root, highQuality), dressIkebukuroGates(root, highQuality), dressWestPiers(root, highQuality)]
    .filter((f): f is () => void => !!f);
  return restores.length ? () => { for (const f of restores.reverse()) f(); } : null;
}

/** Each root's west pier enamel once built (null: its barriers hold no pier there), so later passes only update the kit sleeves. */
const westEnamel = new WeakMap<THREE.Object3D, PierEnamel | null>();
/**
 * Desktop: the bare PLATEAU piers of the west concourse (WEST_ARCADE, out of Central B1 so the JR Central gates' pier
 * graze is untouched) in vitreous enamel, one draw (astraIkebukuroPier.ts). Built on the first pass with the barriers;
 * every pass leaves out the piers a kit column sleeve now covers (the kit joins after load). Phone: nothing here.
 */
function dressWestPiers(root: THREE.Object3D, highQuality: boolean): (() => void) | null {
  if (!highQuality) return null;
  if (westEnamel.has(root)) {
    const enamel = westEnamel.get(root);
    if (enamel) root.userData.astraIkbPierEnamel.hidden = enamel.hide(kitColumnFeet(root));
    return null;
  }
  const byRole = new Map<string, THREE.Mesh>();
  root.traverse((o) => {
    const role = o.userData.gteki_role as string | undefined;
    if (o instanceof THREE.Mesh && !(o instanceof THREE.InstancedMesh) && o.visible && role && !byRole.has(role)) byRole.set(role, o);
  });
  const barriers = byRole.get("barriers"), floor = byRole.get("floor"), ceiling = byRole.get("ceiling");
  if (!barriers) return null;
  const [low, high] = WEST_FLOOR.band;
  const enamel = pierEnamel(barriers, (x, z) => WEST_ARCADE.some((r) => inHall(r, x, z)) && !inHall(CENTRAL_B1, x, z), WEST_FLOOR.band, {
    floorAt: floor ? ceilingIndex([floor], low, high) : undefined,
    ceilingAt: ceiling ? ceilingIndex([ceiling], low + PIER.minTop, high + CEILING_BAND[1]) : undefined,
  });
  westEnamel.set(root, enamel);
  if (!enamel) return () => { westEnamel.delete(root); };
  root.attach(enamel.mesh);
  root.userData.astraIkbPierEnamel = { piers: enamel.piers.length, faceTris: enamel.faceTris, floorQuads: enamel.floorQuads, hidden: enamel.hide(kitColumnFeet(root)), draws: 1 };
  return () => {
    enamel.mesh.removeFromParent();
    enamel.dispose();
    westEnamel.delete(root);
    delete root.userData.astraIkbPierEnamel;
  };
}

function dressPierSleeves(root: THREE.Object3D, highQuality: boolean): (() => void) | null {
  const rects = [DRESSED_B1, ...ZONES.map((z) => z.rect), ...B1_HALLS.map((h) => h.rect)];
  const lowest = Math.min(CENTRAL_B1.floorY, ...ZONES.map((z) => z.floor[0]), ...B1_HALLS.map((h) => h.floor[0]));
  const highest = Math.max(EAST_B1.floorY, ...B1_HALLS.map((h) => h.floor[1])) + 0.1;
  const toRoot = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const sleeves = { round: [] as THREE.Matrix4[], square: [] as THREE.Matrix4[] };
  const seen = new Set<string>();
  const marked: THREE.Mesh[] = [];
  const box = new THREE.Box3(), m = new THREE.Matrix4(), local = new THREE.Matrix4();
  const p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3(), foot = new THREE.Vector3();
  root.traverse((o) => {
    if (!(o instanceof THREE.InstancedMesh) || o.userData.gteki_role !== "kit_column" || o.userData.astraIkbPier) return;
    o.userData.astraIkbPier = true;
    marked.push(o);
    // The trim part stands on the floor (its plinth); the body starts on top of it.
    if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
    box.copy(o.geometry.boundingBox!);
    if (box.min.y > 0.01) return;
    const round = o.name.includes("column_round");
    const size = box.getSize(new THREE.Vector3()), centre = box.getCenter(new THREE.Vector3());
    o.updateWorldMatrix(true, false);
    for (let i = 0; i < o.count; i++) {
      o.getMatrixAt(i, m);
      m.premultiply(o.matrixWorld).premultiply(toRoot);
      foot.set(centre.x, box.min.y, centre.z).applyMatrix4(m);
      const key = `${foot.x.toFixed(2)},${foot.z.toFixed(2)}`;
      if (seen.has(key) || !rects.some((r) => inHall(r, foot.x, foot.z)) || foot.y < lowest - 0.3 || foot.y > highest) continue;
      seen.add(key);
      m.decompose(p, q, s);
      local.compose(new THREE.Vector3(centre.x, box.min.y - 0.05 / s.y, centre.z), new THREE.Quaternion(),
        new THREE.Vector3(size.x + 0.012, 0.46 / s.y, size.z + 0.012));
      sleeves[round ? "round" : "square"].push(m.clone().multiply(local));
    }
  });
  const color = highQuality ? SKIRT_COLOR.desktop.barriers : SKIRT_COLOR.phone.barriers;
  const added: THREE.InstancedMesh[] = [];
  for (const [shape, matrices] of Object.entries(sleeves)) {
    if (!matrices.length) continue;
    const geometry = shape === "round" ? new THREE.CylinderGeometry(0.5, 0.5, 1, 24, 1, true) : new THREE.BoxGeometry(1, 1, 1);
    geometry.translate(0, 0.5, 0);
    const sleeve = new THREE.InstancedMesh(geometry, new THREE.MeshBasicMaterial({ color }), matrices.length);
    matrices.forEach((matrix, i) => sleeve.setMatrixAt(i, matrix));
    sleeve.computeBoundingSphere();
    sleeve.name = `astra-ikb-pier-skirt-${shape}`;
    sleeve.userData.astraSkin = false;
    sleeve.raycast = () => {};
    root.add(sleeve);
    added.push(sleeve);
  }
  if (!marked.length) return null;
  const count = added.reduce((n, a) => n + a.count, 0);
  root.userData.astraIkebukuroPiers = (root.userData.astraIkebukuroPiers ?? 0) + count;
  return () => {
    for (const sleeve of added) { sleeve.removeFromParent(); sleeve.geometry.dispose(); (sleeve.material as THREE.Material).dispose(); sleeve.dispose(); }
    for (const mesh of marked) delete mesh.userData.astraIkbPier;
    root.userData.astraIkebukuroPiers -= count;
  };
}

// ---------------------------------------------------------------------------------------------------------
// The JR Central gates as Central B1's landmark (2026-12-15 JST), default scene and `?next=1` alike. Anchored on what
// the station already draws: the kit's gate arrays at the graph's two Central gate nodes (their placement stays
// REPRESENTATIVE, and every part here carries the same label) and the PLATEAU piers around them. Look only, nothing
// raycasts: on each cabinet side a warm line tucked under the top's lip (the gatebank reads as one lit line across
// the hall), a nickel kick strip and a warm toe-kick line with its spill on the gate's floor plate, soft approach
// pools on the plate at both ends, and on the piers near each gate a warm uplight graze above the skirt and a
// brushed-nickel reveal line at 2.4 m between two shadow gaps. Nothing overhead: the station has no level soffit over
// either array (only the sloped void and a 2.24 m bulkhead beside it), so nothing is hung there and no headroom is
// taken. No vending machine: Ikebukuro's machines are fictional wall props, not a source-backed fixture.

/** The graph's two JR Central gate nodes in Central B1 (graph.json, kind ticket_gate). */
export const CENTRAL_GATES = ["g_jr_c1", "g_jr_c2"] as const;
/**
 * The gate piece's layout (tools/blender/gteki_assets/families/gates.py, gate_array with 2 aisles, kit.json
 * gteki_gate_array_2, lifted 1 cm): cabinets 0.22 m wide and 1.3 m long with their top at 0.92 m, 0.6 m aisles, the cabinets
 * from 0.3 m to 1.6 m along the aisles (local −z), on a floor plate 1.9 m long and 5 cm wider than the array.
 */
export const GATE_PIECE = { cabW: 0.22, cabLen: 1.3, cabH: 0.92, aisle: 0.6, margin: 0.3, plate: 0.05, depth: 1.9, lift: 0.01 } as const;
const GATE_WIDTH = 3 * GATE_PIECE.cabW + 2 * GATE_PIECE.aisle;
const GATE_CABINETS = [0, 1, 2].map((i) => -GATE_WIDTH / 2 + GATE_PIECE.cabW / 2 + i * (GATE_PIECE.cabW + GATE_PIECE.aisle));
/** Plan reach of the pier dressing around each gate (m). */
export const GATE_REACH = 6;
/** Pier reveal line: nickel between two 9 mm shadow gaps, its bottom this high above the gate floor (m). */
const GATE_TRIM = [2.38, 2.43] as const;
/** The uplight graze starts on the skirt's top edge (rally pier skirt 0.41 m) and is drawn to this height. */
const GATE_WASH = [0.41, 2.6] as const;
const GATE_C = { nickel: 0xb8b3a8, gap: 0x1d1b19, kick: 0xc9b190, lip: 0xd9c4a6, spill: 0x5a4430, approach: 0x4a3a28 };

/** Each Central gate's piece frame (root-local), read off the kit's instanced gate arrays; null until they join. */
export function centralGateFrames(root: THREE.Object3D): { frames: Map<string, THREE.Matrix4>; label: Record<string, unknown> } | null {
  root.updateWorldMatrix(true, false);
  const toRoot = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const meshes: THREE.InstancedMesh[] = [];
  root.traverse((o) => { if (o instanceof THREE.InstancedMesh && o.userData.gteki_role === "kit_gate_array" && Array.isArray(o.userData.gteki_nodes)) meshes.push(o); });
  if (!meshes.length) return null;
  // Only the piece this layout describes: the union of its parts spans the plate (1.96 m by 1.9 m).
  const bounds = new THREE.Box3();
  for (const mesh of meshes) { if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox(); bounds.union(mesh.geometry.boundingBox!); }
  const size = bounds.getSize(new THREE.Vector3());
  if (Math.abs(size.x - GATE_WIDTH - 2 * GATE_PIECE.plate) > 0.03 || Math.abs(size.z - GATE_PIECE.depth) > 0.03) return null;
  const frames = new Map<string, THREE.Matrix4>();
  const m = new THREE.Matrix4();
  for (const mesh of meshes) {
    mesh.updateWorldMatrix(true, false);
    (mesh.userData.gteki_nodes as string[]).forEach((node, i) => {
      if (!(CENTRAL_GATES as readonly string[]).includes(node) || frames.has(node) || i >= mesh.count) return;
      mesh.getMatrixAt(i, m);
      frames.set(node, m.clone().premultiply(mesh.matrixWorld).premultiply(toRoot));
    });
  }
  const { gteki_note, gteki_label } = meshes[0]!.userData;
  return frames.size ? { frames, label: { gteki_note, gteki_label } } : null;
}

/**
 * Vertical faces of `mesh` (world positions) standing on `floorY` and reaching at least `minTop` above it, whose
 * centre lies within `reach` of a centre in plan, cut to each height band [lo, hi] above the floor.
 */
export function pierBands(mesh: THREE.Mesh, centres: readonly THREE.Vector2[], floorY: number, reach: number, minTop: number,
  bands: ReadonlyArray<readonly [number, number]>): number[][] {
  mesh.updateWorldMatrix(true, false);
  const pos = mesh.geometry.attributes.position as THREE.BufferAttribute, index = mesh.geometry.index;
  const count = index ? index.count : pos.count;
  const out = bands.map(() => [] as number[]);
  const n = new THREE.Vector3(), e = new THREE.Vector3();
  for (let i = 0; i + 2 < count; i += 3) {
    const tri = [0, 1, 2].map((k) => new THREE.Vector3().fromBufferAttribute(pos, index ? index.getX(i + k) : i + k).applyMatrix4(mesh.matrixWorld));
    const [a, b, d] = tri as [THREE.Vector3, THREE.Vector3, THREE.Vector3];
    n.subVectors(b, a).cross(e.subVectors(d, a));
    if (n.lengthSq() < 1e-10 || Math.abs(n.normalize().y) > 0.05) continue;
    const cx = (a.x + b.x + d.x) / 3, cz = (a.z + b.z + d.z) / 3;
    if (!centres.some((c) => Math.hypot(c.x - cx, c.y - cz) < reach)) continue;
    const bottom = Math.min(a.y, b.y, d.y), top = Math.max(a.y, b.y, d.y);
    if (bottom > floorY + 0.08 || top < floorY + minTop) continue;
    bands.forEach(([lo, hi], k) => {
      let poly = tri;
      for (const [sign, at] of [[1, floorY + lo], [-1, floorY + hi]] as const) {
        const next: THREE.Vector3[] = [];
        for (let j = 0; j < poly.length; j++) {
          const p = poly[j]!, q = poly[(j + 1) % poly.length]!;
          const dp = (p.y - at) * sign, dq = (q.y - at) * sign;
          if (dp >= 0) next.push(p);
          if ((dp >= 0) !== (dq >= 0)) next.push(p.clone().lerp(q, dp / (dp - dq)));
        }
        poly = next;
        if (poly.length < 3) return;
      }
      for (let j = 1; j + 1 < poly.length; j++) for (const v of [poly[0]!, poly[j]!, poly[j + 1]!]) out[k]!.push(v.x, v.y, v.z);
    });
  }
  return out;
}

/** The warm uplight graze on the piers: strongest on the skirt's top edge, gone by ~2.5 m, fading out with plan distance. */
function gateWash(centres: readonly THREE.Vector2[], floorY: number, gain: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    name: "astra-ikb-gate-wash", transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -6,
    uniforms: { centres: { value: centres.map((c) => c.clone()) }, floorY: { value: floorY }, reach: { value: GATE_REACH }, gain: { value: gain } },
    vertexShader: /* glsl */ `
      varying vec3 world;
      void main(){ vec4 wp = modelMatrix*vec4(position,1.); world = wp.xyz; gl_Position = projectionMatrix*viewMatrix*wp; }`,
    fragmentShader: /* glsl */ `
      uniform vec2 centres[${centres.length}];
      uniform float floorY, reach, gain;
      varying vec3 world;
      void main(){
        float d = 1e3;
        for (int i = 0; i < ${centres.length}; i++) d = min(d, distance(world.xz, centres[i]));
        float h = world.y-floorY;
        float g = smoothstep(${GATE_WASH[0].toFixed(2)}, .5, h)*exp(-(h-.5)*1.15);
        float fall = 1.-smoothstep(reach*.4, reach, d);
        gl_FragColor = vec4(vec3(1.,.8,.57)*gain*g*fall, 1.);
        #include <colorspace_fragment>
      }`,
  });
}

/**
 * Dress the JR Central gates and the piers around them once their arrays are in (`centralGateFrames`). Returns null
 * until then, and on later passes; the restore removes and disposes everything it added.
 */
export function dressIkebukuroGates(root: THREE.Object3D, highQuality: boolean): (() => void) | null {
  if (root.userData.astraIkbGates) return null;
  const found = centralGateFrames(root);
  if (!found) return null;
  const { cabW, cabLen, cabH, margin, plate, depth } = GATE_PIECE;
  const parts = new Parts();
  const byRole = new Map<string, THREE.Mesh>();
  root.traverse((o) => {
    const role = o.userData.gteki_role as string | undefined;
    if (o instanceof THREE.Mesh && !(o instanceof THREE.InstancedMesh) && o.visible && role && !byRole.has(role)) byRole.set(role, o);
  });
  const origin = new THREE.Vector3(), probe = new THREE.Vector3();
  const centres: THREE.Vector2[] = [];
  const stats = { gates: 0, cabinetSides: 0, pools: 0, washTris: 0, trimTris: 0, instances: 0, draws: 0 };
  const edge = GATE_WIDTH / 2 + plate - 0.005;

  for (const [node, frame] of found.frames) {
    parts.frame.copy(frame);
    origin.setFromMatrixPosition(frame);
    stats.gates++;
    // The silver-green bank already includes recessed panels, a plinth and reader housings.
    const detailed = node === "g_jr_c2" && root.getObjectByName("kit_gate_array:central2");
    // Cabinet sides: the straight run between the rounded noses.
    const z0 = -(margin + cabLen) + cabW / 2 + 0.02, z1 = -margin - cabW / 2 - 0.02;
    if (!detailed) for (const cx of GATE_CABINETS) for (const s of [-1, 1]) {
      const face = cx + s * cabW / 2, plinth = cx + s * (cabW / 2 - 0.014), spill = THREE.MathUtils.clamp(face + s * 0.24, -edge, edge);
      // Under the top's 8 mm lip, in front of the 1 mm accent band: the concealed line of the gatebank.
      parts.box(Math.min(face + s * 0.0015, face + s * 0.006), Math.max(face + s * 0.0015, face + s * 0.006), cabH - 0.054, cabH - 0.0465, z0, z1, GATE_C.lip, "lit");
      parts.box(Math.min(face, face + s * 0.003), Math.max(face, face + s * 0.003), 0.072, 0.084, z0, z1, GATE_C.nickel, "alloy");
      parts.box(Math.min(plinth, plinth + s * 0.004), Math.max(plinth, plinth + s * 0.004), 0.046, 0.058, z0 + 0.03, z1 - 0.03, GATE_C.kick, "lit");
      if (Math.abs(spill - face) > 0.02) parts.glow(Math.min(face, spill), Math.max(face, spill), 0.0075, z0 - 0.04, z1 + 0.04, GATE_C.spill);
      stats.cabinetSides++;
    }
    // Approach pools on the plate before and after the cabinets.
    for (const [za, zb] of [[-margin - 0.15, -0.005], [-depth + 0.005, -(margin + cabLen) + 0.15]] as const) {
      parts.glow(-GATE_WIDTH / 2, GATE_WIDTH / 2, 0.0078, za, zb, GATE_C.approach);
      stats.pools++;
    }
    // The pier dressing centres on the array (local x 0 at mid-depth).
    probe.set(0, 0, -depth / 2).applyMatrix4(frame);
    if (Math.abs(origin.y - GATE_PIECE.lift - CENTRAL_B1.floorY) < 0.1) centres.push(new THREE.Vector2(probe.x, probe.z));
  }

  const added: THREE.Object3D[] = [];
  const owned: Array<{ dispose(): void }> = [];
  stats.instances = parts.count;
  for (const mesh of parts.build("astra-ikb-gate")) {
    Object.assign(mesh.userData, found.label);
    root.add(mesh);
    added.push(mesh);
    stats.draws++;
  }

  const barriers = byRole.get("barriers");
  if (barriers && centres.length) {
    const floorY = CENTRAL_B1.floorY;
    const [wash, trim] = pierBands(barriers, centres, floorY, GATE_REACH, GATE_TRIM[1] + 0.1, [GATE_WASH, GATE_TRIM]);
    if (wash!.length) {
      const material = gateWash(centres, floorY, highQuality ? 0.2 : 0.16);
      owned.push(material);
      const mesh = overlay(wash!, material, "astra-ikb-gate-wash", 1);
      root.attach(mesh);
      added.push(mesh);
      stats.washTris = wash!.length / 9;
      stats.draws++;
    }
    if (trim!.length) {
      const material = rallyFinish("alloy", GATE_C.nickel, { name: "astra-ikb-gate-trim", side: THREE.DoubleSide,
        bands: [[floorY + GATE_TRIM[0], floorY + GATE_TRIM[0] + 0.009, GATE_C.gap], [floorY + GATE_TRIM[1] - 0.009, floorY + GATE_TRIM[1], GATE_C.gap]] });
      Object.assign(material, { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -6 });
      owned.push(material);
      const mesh = overlay(trim!, material, "astra-ikb-gate-trim", 0);
      root.attach(mesh);
      added.push(mesh);
      stats.trimTris = trim!.length / 9;
      stats.draws++;
    }
  }
  root.userData.astraIkbGates = stats;
  return () => {
    for (const o of added) {
      o.removeFromParent();
      if (o instanceof THREE.Mesh) o.geometry.dispose();
      if (o instanceof THREE.InstancedMesh) { (o.material as THREE.Material).dispose(); o.dispose(); }
    }
    for (const resource of owned) resource.dispose();
    delete root.userData.astraIkbGates;
  };
}

export { dressIkebukuroStreet } from "./astraIkebukuroStreet.ts";

/** The ANEMO stand by the preview's opening shot (Parco B1 frontage, renderer x, z): counters within RELIEF_REACH of it. */
const ANEMO_STAND = new THREE.Vector2(82.7, -101.5);
const RELIEF_REACH = 4;
const RELIEF = { stile: 0x4a3022, panel: 0x2b2420, lip: 0xe1c7a4, brass: 0x9c7a52, lit: new THREE.Color(0xffce88).multiplyScalar(2.1) };

/**
 * Relief on the ANEMO stand's counter in the rally kiosk language (market.ts stall()): a dark display panel set into
 * each long face behind walnut stiles, a warm lit line along the panel's top, a cream top lip proud of the body and
 * brass corner posts. One instanced draw on the depato dresser's own counter twin (same box and material), added
 * as its child so it loads and unloads with the floor. Runs every pass; twins already seen are skipped.
 */
export function dressIkebukuroAnemo(root: THREE.Object3D): (() => void) | null {
  const added: THREE.InstancedMesh[] = [], marked: THREE.Object3D[] = [];
  const m = new THREE.Matrix4(), p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3(), w = new THREE.Vector3();
  root.traverse((o) => {
    if (!(o instanceof THREE.InstancedMesh) || !o.name.startsWith("astra-depato-display-") || o.userData.astraIkbRelief) return;
    o.userData.astraIkbRelief = true;
    marked.push(o);
    o.updateWorldMatrix(true, false);
    const boxes: Array<[number, number, number, number, number, number, THREE.Color]> = [];
    const box = (x: number, y: number, z: number, sx: number, sy: number, sz: number, color: number | THREE.Color) =>
      boxes.push([x, y, z, sx, sy, sz, color instanceof THREE.Color ? color : new THREE.Color(color)]);
    for (let i = 0; i < o.count; i++) {
      o.getMatrixAt(i, m);
      m.decompose(p, q, s);
      if (Math.abs(q.w) < 0.999 || !(s.x > 0.75 && s.z > 1 && s.y > 0.5 && s.y < 0.9)) continue;
      w.copy(p).applyMatrix4(o.matrixWorld);
      if (Math.hypot(w.x - ANEMO_STAND.x, w.z - ANEMO_STAND.y) > RELIEF_REACH) continue;
      const face = s.x / 2, top = p.y + s.y / 2;
      box(p.x, p.y + 0.1, p.z, s.x + 0.006, s.y * 0.46, s.z * 0.9, RELIEF.panel);
      box(p.x, p.y + 0.1 + s.y * 0.23 + 0.012, p.z, s.x + 0.01, 0.02, s.z * 0.9, RELIEF.lit);
      const n = Math.max(2, Math.round(s.z / 0.5));
      for (let k = 1; k < n; k++) box(p.x, p.y + 0.02, p.z - s.z / 2 + (k * s.z) / n, s.x + 0.05, s.y * 0.7, 0.05, RELIEF.stile);
      box(p.x, top + 0.068, p.z, s.x + 0.14, 0.035, s.z + 0.1, RELIEF.lip);
      for (const dx of [-1, 1]) for (const dz of [-1, 1]) box(p.x + dx * (face + 0.008), p.y + 0.03, p.z + dz * (s.z / 2 + 0.008), 0.035, s.y + 0.06, 0.035, RELIEF.brass);
    }
    if (!boxes.length) return;
    const relief = new THREE.InstancedMesh(o.geometry, o.material, boxes.length);
    boxes.forEach(([x, y, z, sx, sy, sz, color], k) => {
      relief.setMatrixAt(k, m.compose(p.set(x, y, z), q.identity(), s.set(sx, sy, sz)));
      relief.setColorAt(k, color);
    });
    relief.computeBoundingSphere();
    relief.name = "astra-ikb-anemo-relief";
    relief.userData.astraSkin = false;
    relief.raycast = () => {};
    // The twin's instances are in its parent's frame; as the twin's child the relief takes the twin's own transform too.
    relief.matrix.copy(o.matrix).invert();
    relief.matrixAutoUpdate = false;
    o.add(relief);
    added.push(relief);
  });
  if (!marked.length) return null;
  root.userData.astraIkbAnemo = (root.userData.astraIkbAnemo ?? 0) + added.reduce((n, r) => n + r.count, 0);
  return () => {
    for (const relief of added) { relief.removeFromParent(); relief.dispose(); }
    for (const o of marked) delete o.userData.astraIkbRelief;
    delete root.userData.astraIkbAnemo;
  };
}
