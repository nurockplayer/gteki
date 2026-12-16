// Exit 18 street mouth (2026-12-16 JST): visual-only sill, coping and wall returns around the surveyed stair-top
// closure, so the top of the flight no longer opens onto an unbuilt void. Nothing here is walkable, a collider or a
// camera blocker, and nothing rises above the closure: route, guide, walker support, camera and labels are unchanged.
// Role `stairs_ramps`, like the exit enclosures, so the host's stairwell cut leaves it whole.
import type * as THREE_NS from "three";

type ThreeNS = typeof THREE_NS;
type ToRenderer = (x: number, y: number, z: number) => THREE_NS.Vector3;
export type Enu = [number, number, number];

/** Survey read from ikebukuro_b1.glb (PLATEAU ubld 53394576), ENU metres, z = TP, on 2026-12-16 JST. */
export const X18_MOUTH = {
  /** The `portals` closure at the street top, TP 33.168: mouth corners (top-tread edge) first, then the head wall's. */
  closure: [[-98.388, 156.797], [-99.471, 154.279], [-94.856, 152.294], [-93.773, 154.813]],
  /** Closure, stair071's top tread and both side-wall tops. */
  top: 33.168,
  /** The stairwell wall: the top flight's side wall (w 0) to the lower flight's wall (w -0.234, to 32.770). */
  wall: 0.234,
  /** Underside of the street slab over the lower flights, left of and behind the top flight. */
  lowerCeiling: 32.77,
  /** Ceiling of the B1 rooms right of the flight (w >= 3.68 from the mouth corner). */
  sideCeiling: 30.65,
  /** B1 floor: the foot of the surveyed end wall under the mouth. */
  b1Floor: 27.91,
} as const;

const [C0, C1, , C3] = X18_MOUTH.closure;
// Orthonormal on the mouth corner: u along the closure's long side, w square to it (the surveyed corner is square to
// 0.2 mrad), so toLocal inverts fromLocal exactly.
const LENGTH = Math.hypot(C3[0] - C0[0], C3[1] - C0[1]);
const U = [(C3[0] - C0[0]) / LENGTH, (C3[1] - C0[1]) / LENGTH] as const, W = [U[1], -U[0]] as const;
const WIDTH = (C1[0] - C0[0]) * W[0] + (C1[1] - C0[1]) * W[1];

/** The closure's frame: u along the flight from the mouth (0) to the head wall (LENGTH), w across it (0..WIDTH). */
export const X18_FRAME = { length: LENGTH, width: WIDTH };
export const fromLocal = (u: number, w: number, z: number): Enu => [C0[0] + U[0] * u + W[0] * w, C0[1] + U[1] * u + W[1] * w, z];
export const toLocal = ([x, y, z]: readonly number[]): Enu => {
  const dx = x! - C0[0], dy = y! - C0[1];
  return [dx * U[0] + dy * U[1], dx * W[0] + dy * W[1], z!];
};

export interface MouthQuad { part: "sill" | "coping" | "return"; corners: [Enu, Enu, Enu, Enu]; shade: [number, number, number, number] }

/**
 * The ring of width `wall` around the closure at its own height (sill at the mouth, coping on the side and head walls),
 * and the ring's outer faces going down: under the mouth to the B1 floor, on the left and at the head to the lower
 * ceiling, on the right to the side rooms' ceiling. Each stays outside every surveyed space.
 */
export function x18MouthQuads(): MouthQuad[] {
  const { top, wall: t, lowerCeiling, sideCeiling, b1Floor } = X18_MOUTH, L = LENGTH, Wd = WIDTH;
  const flat = (part: MouthQuad["part"], u0: number, u1: number, w0: number, w1: number): MouthQuad =>
    ({ part, corners: [fromLocal(u0, w0, top), fromLocal(u0, w1, top), fromLocal(u1, w1, top), fromLocal(u1, w0, top)], shade: [1, 1, 1, 1] });
  // From a to b at the top, then down to `base`: darker with depth so it reads as a cut through the ground.
  const face = (a: [number, number], b: [number, number], base: number): MouthQuad => {
    const low = 1 - 0.55 * Math.min(1, (top - base) / 3);
    return { part: "return", corners: [fromLocal(...a, top), fromLocal(...b, top), fromLocal(...b, base), fromLocal(...a, base)], shade: [1, 1, low, low] };
  };
  return [
    flat("sill", -t, 0, -t, Wd + t),
    flat("coping", 0, L + t, -t, 0),
    flat("coping", 0, L + t, Wd, Wd + t),
    flat("coping", L, L + t, 0, Wd),
    face([-t, Wd + t], [-t, -t], b1Floor),
    face([-t, -t], [L + t, -t], lowerCeiling),
    face([L + t, Wd + t], [-t, Wd + t], sideCeiling),
    face([L + t, -t], [L + t, Wd + t], lowerCeiling),
  ];
}

const COLOURS = { sill: 0x9a9892, coping: 0xb3b3ae, return: 0xaaa79f } as const;

export function buildExit18Mouth(THREE: ThreeNS, toRenderer: ToRenderer) {
  const positions: number[] = [], colors: number[] = [], colour = new THREE.Color();
  for (const { part, corners, shade } of x18MouthQuads()) {
    for (const i of [0, 1, 2, 0, 2, 3]) {
      const p = toRenderer(...corners[i]!);
      positions.push(p.x, p.y, p.z);
      colour.setHex(COLOURS[part]).multiplyScalar(shade[i]!);
      colors.push(colour.r, colour.g, colour.b);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  const material = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = "ikebukuro-x18-mouth";
  mesh.userData.gteki_role = "stairs_ramps";
  mesh.userData.gteki_source = "procedural";
  // Same depth-pass twin as the exit enclosures: opaque and two-sided, matte in the floor reflection.
  const twin = new THREE.MeshNormalMaterial({ side: THREE.DoubleSide, blending: THREE.NoBlending, transparent: true, opacity: 0 });
  twin.allowOverride = false;
  mesh.userData.gteki_gtao_twin = twin;
  mesh.updateMatrixWorld(true);
  mesh.matrixAutoUpdate = false;
  return { mesh, dispose() { geometry.dispose(); material.dispose(); twin.dispose(); } };
}
