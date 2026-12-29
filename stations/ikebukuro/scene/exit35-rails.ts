// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
// Exit 35, lower flight (#2665): the two stainless handrails on the left wall going up, after JR East's photo of the
// stair foot. The flight and wall line are surveyed (stair017). Heights, sizes, end lengths and bracket spacing are
// design choices: the photo gives no dimensions. The section, wall offset and mounts are Exit 25's (exit25_finish.ts).
// Visual only: nothing here is walkable, a collider, a camera blocker or a ray target.
import type * as THREE_NS from "three";
import { exit35Enu } from "./exit35-finish.ts";

type Point = THREE_NS.Vector3;
type ToRenderer = (x: number, y: number, z: number) => Point;

/** stair017 in the canopy frame (`exit35Enu`): `along` falls going up, `across` is positive towards the left wall. */
export const X35_LOWER = {
  foot: { along: 9.415, height: 27.049 }, head: { along: 5.464, height: 29.082 },
  going: 0.3293, floor: 26.88,
  /** The drawn wall face beside the first and the last nosing. */
  wall: { foot: 0.935, head: 0.9333 },
} as const;
/** Metres. Heights are over the nosing line and, past its ends, over the level floors. */
export const X35_RAILS = {
  heights: [0.85, 0.65], radius: 0.017, inset: 0.075,
  /** Level run past each end of the slope, and the radius of its turn into the wall. */
  level: 0.3, turn: 0.05,
  brackets: [9.1, 7.95, 6.8, 5.65], drop: 0.055,
  /** Everything stops this far off the wall face, so nothing shares its plane or passes through it. */
  gap: 0.001,
} as const;

const SIDES = 8, STEEL = 0xa9b0b2;

export function buildExit35Rails(THREE: typeof THREE_NS, toRenderer: ToRenderer) {
  const { foot, head, going, floor, wall } = X35_LOWER, R = X35_RAILS;
  const pitch = (foot.height - head.height) / (foot.along - head.along);
  // As at Exit 25, the slope starts one going before the first nosing, where the nosing line meets the floor.
  const low = foot.along + going;
  const nosing = (a: number) => a >= low ? floor : a <= head.along ? head.height : head.height + (a - head.along) * pitch;
  /** A point `off` metres out from the wall face. */
  const at = (a: number, off: number, h: number) =>
    toRenderer(...exit35Enu(a, wall.head + (a - head.along) * (wall.foot - wall.head) / (foot.along - head.along) - off, h));

  const positions: number[] = [], colors: number[] = [], color = new THREE.Color();
  const push = (p: Point, gain: number) => {
    color.setHex(STEEL).multiplyScalar(gain);
    positions.push(p.x, p.y, p.z);
    colors.push(color.r, color.g, color.b);
  };
  /** Round bar along a polyline, mitred at each bend, shaded by how far each side faces up. */
  function bar(path: readonly Point[], radius: number, cap = false) {
    const dirs = path.slice(1).map((p, i) => p.clone().sub(path[i]!).normalize());
    const u = new THREE.Vector3(0, 1, 0);
    if (Math.abs(dirs[0]!.y) > 0.9) u.set(1, 0, 0);
    u.addScaledVector(dirs[0]!, -u.dot(dirs[0]!)).normalize();
    const v = dirs[0]!.clone().cross(u);
    // Offsets from the centreline, square to the current run.
    let ring = Array.from({ length: SIDES }, (_, k) => {
      const t = (k + 0.5) * 2 * Math.PI / SIDES;
      return u.clone().multiplyScalar(radius * Math.cos(t)).addScaledVector(v, radius * Math.sin(t));
    });
    const gain = (o: Point) => { const up = o.y / radius; return 0.74 + 0.3 * up + 0.16 * Math.max(0, up) ** 6; };
    let start = ring;
    dirs.forEach((d, i) => {
      const next = dirs[i + 1] ?? d, mitre = d.clone().add(next).normalize();
      const end = ring.map(o => o.clone().addScaledVector(d, -o.dot(mitre) / d.dot(mitre)));
      for (let k = 0; k < SIDES; k++) {
        const j = (k + 1) % SIDES;
        const a = path[i]!.clone().add(start[k]!), b = path[i]!.clone().add(start[j]!);
        const c = path[i + 1]!.clone().add(end[j]!), e = path[i + 1]!.clone().add(end[k]!);
        const ga = gain(ring[k]!), gb = gain(ring[j]!);
        for (const [p, g] of [[a, ga], [b, gb], [c, gb], [a, ga], [c, gb], [e, ga]] as const) push(p, g);
      }
      // The mitred end is also the start of the next run; square it to that run for its own bend and shading.
      start = end;
      ring = end.map(o => o.clone().addScaledVector(next, -o.dot(next)));
    });
    if (cap) for (let k = 1; k < SIDES - 1; k++) for (const o of [start[0]!, start[k]!, start[k + 1]!]) push(path.at(-1)!.clone().add(o), 0.9);
  }
  /** Fixing plate, 6 mm proud of the wall. */
  const plate = (a: number, h: number) => bar([at(a, R.gap, h), at(a, 0.006, h)], 0.03, true);

  for (const height of R.heights) {
    const rail = (a: number) => nosing(a) + height;
    /** Level end: a rounded quarter turn from the run into the wall. `out` points away from the slope. */
    const turned = (end: number, out: number) => [0, 1, 2, 3].map(i => {
      const t = i * Math.PI / 6;
      return at(end - out * R.turn * (1 - Math.sin(t)), R.inset - R.turn * (1 - Math.cos(t)), rail(end));
    });
    const first = low + R.level, last = head.along - R.level;
    bar([
      at(first, R.gap, rail(first)), ...turned(first, 1).reverse(),
      at(low, R.inset, rail(low)), at(head.along, R.inset, rail(head.along)),
      ...turned(last, -1), at(last, R.gap, rail(last)),
    ], R.radius);
    for (const a of [first, last]) plate(a, rail(a));
    for (const a of R.brackets) {
      const h = rail(a) - R.drop;
      bar([at(a, R.gap, h), at(a, R.inset, h), at(a, R.inset, rail(a) - R.radius * 0.8)], 0.007);
      plate(a, h);
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  const material = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide });
  // Opaque in the desktop depth pass, matte in the floor reflection, like the other exit finishes.
  const twin = new THREE.MeshNormalMaterial({ side: THREE.DoubleSide, blending: THREE.NoBlending, transparent: true, opacity: 0 });
  twin.allowOverride = false;
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = "ikebukuro-x35-rails";
  mesh.userData = { gteki_role: "stairs_ramps", gteki_source: "procedural", gteki_gtao_twin: twin };
  mesh.raycast = () => {};
  mesh.updateMatrixWorld(true);
  mesh.matrixAutoUpdate = false;
  return { mesh, dispose() { geometry.dispose(); material.dispose(); twin.dispose(); } };
}
