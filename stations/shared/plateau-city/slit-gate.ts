// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import type * as THREE from "three";
import type { Blocks } from "./parts.ts";

/**
 * JR slit variant of gteki_platform_half_gate_l6000. Both catalog tiers bake
 * the leaves into the cabinet meshes. Remove triangles in the central 2 m
 * opening once per source, before instancing. Keep the sill and jambs.
 */
export function slitCabinets(source: THREE.Group) {
  source.traverse(node => {
    const mesh = node as THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
    if (!mesh.isMesh || node.name.startsWith("COL_")) return;
    const g = mesh.geometry, pos = g.getAttribute("position");
    if (!pos) return;
    const index = g.index;
    const count = index ? index.count : pos.count;
    const keep: number[] = [];
    for (let i = 0; i + 2 < count; i += 3) {
      const a = index ? index.getX(i) : i;
      const b = index ? index.getX(i + 1) : i + 1;
      const c = index ? index.getX(i + 2) : i + 2;
      const along = -(pos.getZ(a) + pos.getZ(b) + pos.getZ(c)) / 3;
      if (along > 2.01 && along < 3.988 && Math.max(pos.getY(a), pos.getY(b), pos.getY(c)) > 0.02) continue;
      keep.push(a, b, c);
    }
    g.setIndex(keep);
    const m = mesh.material;
    if (m && !Array.isArray(m) && /palette|platform_silver|platform_leaf_red/.test(m.name)) {
      m.map?.dispose();
      m.map = null;
      m.color.setHex(0xf5f6f2);
      m.metalness = 0.16;
    }
  });
}

/** One moving half in the same local frame as slitLeaves, without the fixed cabinet trim. */
export function slitLeaf(b: Blocks, stripe: number, local: boolean, s: number) {
  const box = b.box.bind(b);
  const mid = s * 0.5;
  box(mid, 0.27, 0.15, 0.988, 0.46, 0.073, 0xe3e6e6);
  box(mid, 1.16, 0.15, 0.99, 0.098, 0.099, 0xeef1f1);
  box(mid, 1.214, 0.15, 0.99, 0.02, 0.1, stripe);
  box(s * 0.028, 0.79, 0.15, 0.05, 0.65, 0.07, 0x626d76, "metal");
  if (local) box(mid, 0.806, 0.138, 0.94, 0.61, 0.016, 0x273038, "glass");
  for (let i = 0; i < (local ? 5 : 2); i++)
    box(mid, 0.512 + i * (local ? 0.126 : 0.58), 0.17, 0.97, 0.038, 0.053, 0xccd3d6, "metal");
}

/** Local +z faces the platform. Origin at the centre of one closed pair, on the edge. */
export function slitLeaves(b: Blocks, stripe: number, local: boolean, detailed: boolean) {
  const box = b.box.bind(b);
  for (const s of [-1, 1]) {
    slitLeaf(b, stripe, local, s);
    box(2 * s, 1.178, 0.151, 1.97, 0.082, 0.206, stripe);
    box(s * 1.18, 1.025, 0.25, 0.16, 0.09, 0.015, 0x434955);
    box(s * 1.18, 1.03, 0.26, 0.07, 0.024, 0.01, 0xbaf3ac, "lit");
    if (!detailed) continue;
    box(2 * s, 0.67, 0.243, 0.009, 0.94, 0.008, 0x737779);
    box(s * 1.18, 0.86, 0.255, 0.119, 0.119, 0.01, 0xf7efda, "paint", 0, 0, Math.PI / 4);
    box(s * 1.18, 0.86, 0.262, 0.029, 0.118, 0.006, 0xd14734, "paint", 0, 0, 0.71);
    for (const h of [0.245, 1.072]) b.rod(s * 1.39, h, 0.245, 0.012, 0.016, 0x626d76, "metal", Math.PI / 2);
  }
}
