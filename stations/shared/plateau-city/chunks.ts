// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import type * as THREE from "three";
import { Blocks, shopfront, Signs, type Bay, type SignSheet } from "./parts.ts";

const CELL = 36, SEE = 62;
/** Shopfronts grouped by place and built the first time the camera comes near; far groups are not drawn. */
export function shopChunks(T: typeof THREE, bays: readonly Bay[], sheet: SignSheet) {
  const root = new T.Group(); root.name = "shopfronts";
  const cells = new Map<string, { bays: { bay: Bay; i: number }[]; centre: THREE.Vector3; group: THREE.Group | null }>();
  bays.forEach((bay, i) => {
    const key = `${Math.floor(bay.x / CELL)},${Math.round(bay.y / 4)},${Math.floor(bay.z / CELL)}`;
    let c = cells.get(key);
    if (!c) cells.set(key, c = { bays: [], centre: new T.Vector3(), group: null });
    c.bays.push({ bay, i }); c.centre.add(new T.Vector3(bay.x, bay.y, bay.z));
  });
  for (const c of cells.values()) c.centre.divideScalar(c.bays.length);
  return {
    root,
    show(eye: THREE.Vector3) {
      let built = 0;
      for (const c of cells.values()) {
        const dy = Math.abs(eye.y - 1.6 - c.centre.y), near = dy < 5 && Math.hypot(eye.x - c.centre.x, eye.z - c.centre.z) < SEE;
        if (near && !c.group && built < 2) {
          const b = new Blocks(T, "shops"), s = new Signs(sheet, b);
          for (const { bay, i } of c.bays) shopfront(b, s, bay, i);
          c.group = new T.Group(); c.group.add(b.build(), s.build()); root.add(c.group); c.group.updateMatrixWorld(true); built++;
        }
        if (c.group) c.group.visible = near;
      }
    },
    dispose() { root.traverse(o => { const m = o as THREE.Mesh; if (m.isMesh) { m.geometry.dispose(); (m.material as THREE.Material).dispose(); } }); },
  };
}
