// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import type * as THREE from "three";

/** An opening: [centre x, centre z, half width, half depth, yaw, bottom, top] in renderer metres. */
export type Cut = readonly [number, number, number, number, number, number, number];

/**
 * Takes the openings out of a mesh's triangles. The shells' materials only skip the pixels of an opening; a mesh the
 * walker collides with needs the hole in its geometry too. Triangles that reach no opening stay as they are.
 */
export function cutOpenings(T: typeof THREE, geometry: THREE.BufferGeometry, cuts: readonly Cut[]): void {
  const boxes = cuts.map(([x, z, w, d, yaw, y0, y1]) => {
    const c = Math.cos(yaw), s = Math.sin(yaw), u = c * x - s * z, v = s * x + c * z;
    // Outward planes [nx, ny, nz, offset]: a point is in the opening when it is behind all six.
    return [[c, 0, -s, u + w], [-c, 0, s, w - u], [s, 0, c, v + d], [-s, 0, -c, d - v], [0, 1, 0, y1], [0, -1, 0, -y0]] as const;
  });
  const names = Object.keys(geometry.attributes), attributes = names.map(n => geometry.getAttribute(n) as THREE.BufferAttribute);
  const at = names.indexOf("position"), index = geometry.getIndex()!, count = attributes[at]!.count;
  /** One vertex: its values per attribute. */
  type Vertex = number[][];
  const read = (i: number): Vertex => attributes.map(a => Array.from({ length: a.itemSize }, (_, k) => a.getComponent(i, k)));
  const added: Vertex[] = [], kept: number[] = [], position = attributes[at]!;
  const beyond = (i: number, [x, y, z, o]: readonly [number, number, number, number]) => x * position.getX(i) + y * position.getY(i) + z * position.getZ(i) >= o;
  for (let t = 0; t < index.count; t += 3) {
    const ids = [index.getX(t), index.getX(t + 1), index.getX(t + 2)];
    let pieces: Vertex[][] | null = null;
    for (const box of boxes) {
      if (box.some(plane => ids.every(i => beyond(i, plane)))) continue;
      const depth = (p: readonly number[], [x, y, z, o]: (typeof box)[number]) => x * p[0]! + y * p[1]! + z * p[2]! - o;
      const next: Vertex[][] = [];
      let hit = false;
      for (const piece of pieces ?? [ids.map(read)]) {
        const outside: Vertex[][] = [];
        let inside = piece;
        for (const plane of box) {
          const side = inside.map(v => depth(v[at]!, plane)), front: Vertex[] = [], back: Vertex[] = [];
          if (side.every(q => q >= 0)) { inside = []; break; }
          inside.forEach((v, i) => {
            const j = (i + 1) % inside.length, a = side[i]!, b = side[j]!;
            if (a >= 0) front.push(v);
            if (a <= 0) back.push(v);
            if (a * b < 0) { const mid = v.map((q, n) => q.map((value, k) => value + (inside[j]![n]![k]! - value) * a / (a - b))); front.push(mid); back.push(mid); }
          });
          if (side.some(q => q > 0)) outside.push(front);
          inside = back;
        }
        if (!inside.length) next.push(piece); else { hit = true; next.push(...outside); }
      }
      if (hit) pieces = next;
    }
    if (!pieces) { kept.push(...ids); continue; }
    for (const piece of pieces) {
      const first = count + added.length; added.push(...piece);
      for (let i = 1; i + 1 < piece.length; i++) kept.push(first, first + i, first + i + 1);
    }
  }
  attributes.forEach((a, n) => {
    const array = new (a.array.constructor as Float32ArrayConstructor)((count + added.length) * a.itemSize); array.set(a.array);
    const grown = new T.BufferAttribute(array, a.itemSize, a.normalized);
    added.forEach((v, i) => v[n]!.forEach((value, k) => grown.setComponent(count + i, k, value)));
    geometry.setAttribute(names[n]!, grown);
  });
  geometry.setIndex(kept);
}
