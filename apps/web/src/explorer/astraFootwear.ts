// Women's shoe islands (2026-12-17 JST). The shared builder (stations/ikebukuro/scene/depato/frontage-display.ts,
// island case "shoes") stocks every footwear island with three raw box "clogs" (a 0.42 m slab, a block and a rear
// block per slot), which read as piles of bricks from the Keio 1F south door. dressDepato (astraDepato.ts) hands
// each such island here: the island keeps its builder body, deck, riser, posts and sign, and its nine stock boxes give
// way to sculpted low-poly women's shoes (one authored mesh, EU 38 scale: 0.25 m long, 85 mm across the ball): a
// rounded almond toe, a narrowed waist, an open throat with a padded rolled topline, a contrasting footbed seen
// through it, a lining inside, a dark sole and a clear stacked heel. One shoe per tier on the phone (a front-deck
// shoe near profile to the aisle, a riser shoe turned toe-out), two per tier off it, as flats, low blocks or pumps
// (a per-instance heel height raises the heel seat and arches the waist in the vertex shader). Only islands whose
// own listing is filed under footwear (婦人靴, 紳士靴, …; never 靴修理 or シューケア) and whose nine stock boxes
// match the builder's exact signature are touched. Tones are generic leathers, not a brand's; no texture, no asset.
// All shoes of a floor draw as one InstancedMesh with its own finish (astraKit rallyFinish "paint", the counters'
// light), released with the floor.
import * as THREE from "three";
import { rallyFinish } from "./astraKit.ts";

/** Upper leathers: black, cognac, greige, navy, bordeaux, taupe, ivory, red. */
export const UPPERS = [0x1d1b1d, 0x8c5330, 0xbfa58e, 0x283452, 0x5c1f2b, 0x7a685b, 0xe4d9c6, 0xa3302d] as const;
const SOLE = 0x161312, HEEL = 0x3b2a21, FOOTBED = 0xc49a6c, LINING = 0xd3b48e;
/** Heel heights (m): a flat's 8 mm lift, a 32 mm low block, a 62 mm pump. */
export const HEELS = [0.008, 0.032, 0.062] as const;
const LENGTH = 0.25, SOLE_T = 0.011;
/** The mesh is authored on the low block; the shader moves each instance to its own heel from there. */
const REST = HEELS[1];
/** The island's deck (band top) and rear riser top over the floor (frontage-display.ts islands). */
const DECK = 0.88, RISER = 1.03;
/** Triangles in one shoe: sole band 24, upper walls 24, vamp 10, padded topline 16, footbed 10, heel 8. */
export const SHOE_TRIANGLES = 92;

/** Listings this dresser may touch, by their own directory category: footwear only, never repairs or shoe care. */
const FOOTWEAR = /^(?:婦人靴|紳士靴|子供靴|靴|シューズ|(?:wo)?men['’]s shoes|shoes)$/iu;
export const isFootwear = (category: string | null | undefined) =>
  !!category && category.split(/\s*[、,，／/]\s*/u).some((part) => FOOTWEAR.test(part));

export interface FootwearIsland { listing: number; x: number; z: number; facing: number; span: number }
export interface Shoe { matrix: THREE.Matrix4; color: THREE.Color; heel: number }

/** The builder's tenant plates (every sign page of the floor), as plan centres with their listing. */
function plates(store: THREE.Object3D, level: string) {
  const out: Array<{ x: number; z: number; listing: number }> = [];
  store.traverse((o) => {
    if (!(o instanceof THREE.Mesh) || o.name !== `retail-tenant-signs-${level}` || !Array.isArray(o.userData.listings)) return;
    const pos = o.geometry.getAttribute("position"), c = new THREE.Vector3(), v = new THREE.Vector3();
    (o.userData.listings as number[]).forEach((listing, k) => {
      c.set(0, 0, 0);
      for (let j = 0; j < 6; j++) c.add(v.fromBufferAttribute(pos, k * 6 + j));
      c.divideScalar(6).applyMatrix4(o.matrixWorld);
      out.push({ x: c.x, z: c.z, listing });
    });
  });
  return out;
}

/**
 * Shoe spots in an island's frame: u out toward the aisle from its centre, v along it as a share of its span, the
 * tier, and the toe's heading in degrees from +v toward +u. The first two are the phone's (one per tier).
 */
const SPOTS: Array<[u: number, v: number, top: number, heading: number]> = [
  [0.3, -0.25, DECK, 24], [-0.19, 0.25, RISER, 130], [0.31, 0.29, DECK, 160], [-0.2, -0.24, RISER, 50],
];

/**
 * Finds the floor's stock shoe islands in the builder's display batch and returns the instances to drop (each
 * island's nine stock boxes, never its body, riser, posts or sign) and the shoes to stand in their place.
 */
export function footwearIslands(display: THREE.InstancedMesh, store: THREE.Object3D,
  level: { level: string; y: number; categories: Array<string | null> }, hq: boolean) {
  const n = display.count, m = new THREE.Matrix4(), q = new THREE.Quaternion();
  const P: THREE.Vector3[] = [], S: THREE.Vector3[] = [];
  for (let i = 0; i < n; i++) {
    const p = new THREE.Vector3(), s = new THREE.Vector3();
    display.getMatrixAt(i, m);
    m.decompose(p, q, s);
    P.push(p); S.push(s);
  }
  const y = level.y, signs = plates(store, level.level);
  const near = (a: number, b: number, e = 0.004) => Math.abs(a - b) < e;
  const skip = new Set<number>(), islands: FootwearIsland[] = [], shoes: Shoe[] = [];
  for (let i = 0; i < n; i++) {
    // An island body (frontage-display.ts islands): 1.04 × 0.77 m standing on the floor, its span along z.
    const p = P[i]!, s = S[i]!;
    if (!near(p.y - y, 0.385) || !near(s.x, 1.04) || !near(s.y, 0.77)) continue;
    const span = s.z, inside: number[] = [];
    for (let k = 0; k < n; k++) if (Math.abs(P[k]!.x - p.x) <= 0.5 && Math.abs(P[k]!.z - p.z) <= span / 2) inside.push(k);
    const stockAt = (k: number, du: number, facing: number, lift: number, w: number, h: number, d: number) =>
      near(P[k]!.x, p.x + facing * du) && near(P[k]!.y - y, lift) && near(S[k]!.x, w) && near(S[k]!.y, h) && near(S[k]!.z, d);
    const slab = inside.find((k) => stockAt(k, 0.13, 1, 0.935, 0.42, 0.11, 0.21) || stockAt(k, 0.13, -1, 0.935, 0.42, 0.11, 0.21));
    if (slab === undefined) continue;
    const facing = Math.sign(P[slab]!.x - p.x);
    // The case "shoes" stock, exactly: per slot a 0.42 m slab, a 0.18 m block and a rear 0.27 m block, three slots.
    const stock = inside.filter((k) => stockAt(k, 0.13, facing, 0.935, 0.42, 0.11, 0.21) ||
      stockAt(k, 0.01, facing, 1.01, 0.18, 0.13, 0.2) || stockAt(k, -0.23, facing, 1.095, 0.27, 0.13, 0.16));
    if (stock.length !== 9) continue;
    let best = 0.6, listing: number | undefined;
    for (const sign of signs) {
      const d = Math.hypot(sign.x - (p.x + facing * 0.424), sign.z - p.z);
      if (d < best) { best = d; listing = sign.listing; }
    }
    if (listing === undefined || !isFootwear(level.categories[listing])) continue;
    stock.forEach((k) => skip.add(k));
    islands.push({ listing, x: p.x, z: p.z, facing, span });
    // Odd listings mirror the set along the island, so neighbouring islands don't repeat one composition.
    const flip = listing % 2 ? -1 : 1;
    SPOTS.slice(0, hq ? 4 : 2).forEach(([u, v, top, heading], k) => {
      const a = THREE.MathUtils.degToRad(flip < 0 ? 180 - heading : heading);
      // The shoe's local +x (heel to toe) turned onto the heading, mirrored with the island's facing.
      const yaw = Math.atan2(-Math.cos(a), facing * Math.sin(a));
      shoes.push({
        matrix: new THREE.Matrix4().makeRotationY(yaw).setPosition(p.x + facing * u, y + top, p.z + flip * v * span),
        color: new THREE.Color(UPPERS[(listing! * 3 + k * 5) % UPPERS.length]!),
        heel: HEELS[(listing! + k) % HEELS.length]!,
      });
    });
  }
  return { skip, islands, shoes };
}

/**
 * One women's shoe, authored low-poly in metres: x from heel (0) to toe (0.25), centred on its length, y up from
 * the sole's tread, z across, standing on the 32 mm low block (REST). Vertex colour (-1,-1,-1) marks the upper, drawn
 * in the instance's leather; `lift` is how far a vertex rises with the heel (1 over the heel seat, easing to 0 at the
 * ball), so the shader sets an instance's heel by moving it `(heel - REST) * lift`.
 */
export function shoeGeometry() {
  const pos: number[] = [], col: number[] = [], lift: number[] = [], index: number[] = [];
  const rise = (x: number) => { const t = THREE.MathUtils.clamp((0.165 - x) / 0.115, 0, 1); return t * t * (3 - 2 * t); };
  const rgb = (hex: number) => { const c = new THREE.Color(hex); return [c.r, c.g, c.b]; };
  const UPPER = [-1, -1, -1];
  const vert = (x: number, y: number, z: number, c: number[], l = rise(x)) => { pos.push(x, y + REST * l, z); col.push(...c); lift.push(l); return pos.length / 3 - 1; };
  const at = (k: number) => new THREE.Vector3().fromArray(pos, k * 3);
  // A face wound so its front looks along `out` (the inside of the upper then shows the lining).
  const face = (ks: number[], out: (centre: THREE.Vector3) => THREE.Vector3) => {
    const [a, b, c] = ks.map(at) as [THREE.Vector3, THREE.Vector3, THREE.Vector3];
    const centre = ks.reduce((sum, k) => sum.add(at(k)), new THREE.Vector3()).divideScalar(ks.length);
    const o = b.clone().sub(a).cross(c.clone().sub(a)).dot(out(centre)) < 0 ? [...ks].reverse() : ks;
    for (let j = 1; j + 1 < o.length; j++) index.push(o[0]!, o[j]!, o[j + 1]!);
  };
  const outward = (c: THREE.Vector3) => new THREE.Vector3(c.x - LENGTH / 2, c.y, c.z);
  const up = () => new THREE.Vector3(0, 1, 0);
  // The last's outline: heel cup, waist, ball, toe box, almond toe; with the topline height at each station.
  const SIDE: Array<[x: number, half: number, top: number]> = [[0.018, 0.026, 0.064], [0.07, 0.027, 0.05], [0.15, 0.041, 0.04], [0.205, 0.038, 0.034], [0.236, 0.024, 0.029]];
  const ring = [{ x: 0, z: 0, top: 0.066 }, ...SIDE.map(([x, h, top]) => ({ x, z: -h, top })), { x: LENGTH, z: 0, top: 0.026 },
    ...[...SIDE].reverse().map(([x, h, top]) => ({ x, z: h, top }))];
  // A ring point pushed out (d > 0) or in, square to the outline (along x at the heel and toe tips).
  const off = (r: (typeof ring)[number], d: number): [number, number] => [r.x + (r.z ? 0 : r.x ? d : -d), r.z + Math.sign(r.z) * d];
  const N = ring.length, next = (i: number) => (i + 1) % N;
  const soleLo = ring.map((r) => vert(r.x, 0, r.z, rgb(SOLE)));
  const soleHi = ring.map((r) => { const [x, z] = off(r, 0.003); return vert(x, SOLE_T, z, rgb(SOLE)); });
  const upLo = ring.map((r) => { const [x, z] = off(r, 0.003); return vert(x, SOLE_T, z, UPPER); });
  const upTop = ring.map((r) => { const [x, z] = off(r, -0.002); return vert(x, r.top, z, UPPER); });
  // The dark sole, flaring 3 mm into a welt, and the upper's walls leaning in to the topline.
  for (let i = 0; i < N; i++) {
    face([soleLo[i]!, soleLo[next(i)]!, soleHi[next(i)]!, soleHi[i]!], outward);
    face([upLo[i]!, upLo[next(i)]!, upTop[next(i)]!, upTop[i]!], outward);
  }
  // The vamp: a crowned toe box from the throat (x 0.15) to the toe, over a centre ridge.
  const ridge = [[0.15, 0.058], [0.205, 0.047], [0.236, 0.037]].map(([x, h]) => vert(x!, h!, 0, UPPER));
  for (let k = 0; k < 2; k++) {
    const l = 3 + k, r = N - 3 - k;
    face([upTop[l]!, ridge[k]!, ridge[k + 1]!, upTop[l + 1]!], outward);
    face([ridge[k]!, upTop[r]!, upTop[r - 1]!, ridge[k + 1]!], outward);
  }
  face([upTop[5]!, ridge[2]!, upTop[6]!], outward);
  face([ridge[2]!, upTop[7]!, upTop[6]!], outward);
  // The padded topline: a 7 mm roll turning in and down all round the open throat, from the heel cup to the vamp line.
  const rim = [upTop[3]!, upTop[2]!, upTop[1]!, upTop[0]!, upTop[N - 1]!, upTop[N - 2]!, upTop[N - 3]!, ridge[0]!];
  const roll = rim.map((k) => {
    const p = at(k), inward = new THREE.Vector3(0.075 - p.x, 0, -p.z).normalize().multiplyScalar(0.007);
    return vert(p.x + inward.x, p.y - 0.005 - REST * rise(p.x + inward.x), p.z + inward.z, UPPER);
  });
  for (let k = 0; k < rim.length; k++) {
    const j = (k + 1) % rim.length;
    face([rim[k]!, rim[j]!, roll[j]!, roll[k]!], up);
  }
  // The footbed in a contrasting tan, 4 mm over the sole, inside the walls.
  const bed = ring.map((r) => { const [x, z] = off(r, -0.001); return vert(x, SOLE_T + 0.004, z, rgb(FOOTBED)); });
  face([bed[0]!, bed[1]!, bed[N - 1]!], up);
  for (let k = 1; k < 5; k++) face([bed[k]!, bed[k + 1]!, bed[N - k - 1]!, bed[N - k]!], up);
  face([bed[5]!, bed[6]!, bed[7]!], up);
  // A stacked heel tapering from the heel seat to its top lift.
  const heelTop = [[0.014, -0.02], [0.06, -0.02], [0.06, 0.02], [0.014, 0.02]].map(([x, z]) => vert(x!, 0, z!, rgb(HEEL)));
  const heelFoot = [[0.02, -0.012], [0.046, -0.012], [0.046, 0.012], [0.02, 0.012]].map(([x, z]) => vert(x!, 0, z!, rgb(HEEL), 0));
  for (let k = 0; k < 4; k++) {
    face([heelFoot[k]!, heelFoot[(k + 1) % 4]!, heelTop[(k + 1) % 4]!, heelTop[k]!], (c) => new THREE.Vector3(c.x - 0.033, 0, c.z));
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  geometry.setAttribute("lift", new THREE.Float32BufferAttribute(lift, 1));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(new Float32Array((pos.length / 3) * 2), 2));
  geometry.setIndex(index);
  geometry.translate(-LENGTH / 2, 0, 0);
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  // The shader raises the heel seat by up to the highest heel.
  geometry.boundingSphere!.radius += Math.max(...HEELS) - REST;
  return geometry;
}

const glsl = (hex: number) => { const c = new THREE.Color(hex); return `vec3(${c.r.toFixed(4)},${c.g.toFixed(4)},${c.b.toFixed(4)})`; };

/**
 * The counters' paint finish (astraKit rallyFinish) for leather: the upper in the instance tone, the fixed parts in
 * their vertex colour, the heel lifted per instance, the lining on the inside faces (drawn double-sided), a soft
 * satin sheen and no timber grain.
 */
export function footwearMaterial() {
  const material = rallyFinish("paint", 0xffffff, { vertexColors: true, name: "astra-depato-footwear", side: THREE.DoubleSide });
  const patch = (source: string, edits: Array<[string, string]>) => edits.reduce((s, [from, to]) => {
    if (!s.includes(from)) throw new Error(`astraFootwear: finish no longer has "${from}"`);
    return s.replace(from, to);
  }, source);
  material.vertexShader = patch(material.vertexShader, [
    ["varying vec3 col, n, world;", "attribute float heel, lift;\n      varying vec3 col, n, world;"],
    ["vec4 local = vec4(position,1.);", `vec4 local = vec4(position.x, position.y+(heel-${REST.toFixed(3)})*lift, position.z, 1.);`],
    ["col *= instanceColor;", "col = color.r < 0. ? instanceColor : col;"],
  ]);
  material.fragmentShader = patch(material.fragmentShader, [
    ["if (!gl_FrontFacing) N = -N;", `if (!gl_FrontFacing) { N = -N; albedo = base*${glsl(LINING)}; }`],
    ["float wood = smoothstep", "float wood = 0.*smoothstep"],
    ["c = mix(c, white*.26", "c += white*(.03*strip+.12*f)*(gl_FrontFacing ? 1. : .3);\n        c = mix(c, white*.26"],
  ]);
  return material;
}

/** All of a floor's shoes in one draw (its geometry and finish are its own: release them with the floor). */
export function footwearMesh(shoes: Shoe[], name: string) {
  const geometry = shoeGeometry();
  geometry.setAttribute("heel", new THREE.InstancedBufferAttribute(new Float32Array(shoes.map((s) => s.heel)), 1));
  const mesh = new THREE.InstancedMesh(geometry, footwearMaterial(), shoes.length);
  shoes.forEach((shoe, i) => { mesh.setMatrixAt(i, shoe.matrix); mesh.setColorAt(i, shoe.color); });
  mesh.name = name;
  mesh.userData.astraDepato = true;
  mesh.computeBoundingSphere();
  return mesh;
}
