// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import type { SceneContext } from "../../../packages/scene-api/src/index.ts";

type Three = SceneContext["THREE"];
type Group = InstanceType<Three["Group"]>;
type Material = InstanceType<Three["Material"]>;
type BufferAttribute = Pick<InstanceType<Three["BufferAttribute"]>, "getX" | "getY" | "getZ">;

/** Metres one leaf slides sideways for a full opening of 1; 0 keeps both closed. */
const SLIDE = 1.02;
const EPS = 1e-5;
/** Windows in the module frame: x depth, y height, s = -z along the 5.998 m part. */
const LEFT = { x: [0.117, 0.154], y: [0.055, 1.188], s: [1.999, 3.019] } as const;
const RIGHT = { x: [0.152, 0.189], y: [0.055, 1.188], s: [2.979, 3.999] } as const;

export interface GateLeaves {
  fixed: Group;
  left: Group;
  right: Group;
  /** Metres each leaf slides at an opening of 1. */
  slide: number;
}

function inside(pos: BufferAttribute, i: number, window: typeof LEFT | typeof RIGHT) {
  const x = pos.getX(i), y = pos.getY(i), s = -pos.getZ(i);
  return x >= window.x[0] - EPS && x <= window.x[1] + EPS
    && y >= window.y[0] - EPS && y <= window.y[1] + EPS
    && s >= window.s[0] - EPS && s <= window.s[1] + EPS;
}

/** 0 fixed, 1 left leaf, 2 right leaf. A triangle joins a leaf only when all three vertices lie in its window. */
function leafOf(pos: BufferAttribute, a: number, b: number, c: number): 0 | 1 | 2 {
  if (inside(pos, a, LEFT) && inside(pos, b, LEFT) && inside(pos, c, LEFT)) {
    // Right leaf's end cap at s 2.979 spans x .152-.154 and also fits the left window. Left's top cap
    // stops at x .153; only its panel, at y <= 1.11, reaches .154.
    const reachesPanel = Math.max(pos.getX(a), pos.getX(b), pos.getX(c)) > 0.153 + EPS;
    const abovePanel = Math.max(pos.getY(a), pos.getY(b), pos.getY(c)) > 1.11 + EPS;
    if (!(reachesPanel && abovePanel)) return 1;
  }
  return inside(pos, a, RIGHT) && inside(pos, b, RIGHT) && inside(pos, c, RIGHT) ? 2 : 0;
}

/**
 * Splits gteki_platform_half_gate_l6000 into its fixed cabinet (sill, jambs, header and end posts)
 * and the two red leaves. The split geometries keep the source attribute buffers (UVs, normals,
 * colours) and only index their own triangles.
 */
export function gateLeaves(T: Three, part: Group): GateLeaves {
  const fixed = new T.Group(), left = new T.Group(), right = new T.Group();
  fixed.name = "platform gate fixed cabinet";
  left.name = "platform gate left leaf";
  right.name = "platform gate right leaf";
  part.traverse(node => {
    const mesh = node as InstanceType<Three["Mesh"]>;
    if (!mesh.isMesh) return;
    const geometry = mesh.geometry, pos = geometry.getAttribute("position");
    if (!pos) return;
    const index = geometry.index, count = index ? index.count : pos.count;
    const buckets: number[][] = [[], [], []];
    for (let i = 0; i + 2 < count; i += 3) {
      const a = index ? index.getX(i) : i, b = index ? index.getX(i + 1) : i + 1, c = index ? index.getX(i + 2) : i + 2;
      buckets[leafOf(pos, a, b, c)]!.push(a, b, c);
    }
    [fixed, left, right].forEach((group, k) => {
      const indices = buckets[k]!;
      if (!indices.length) return;
      const split = new T.BufferGeometry();
      for (const name of Object.keys(geometry.attributes)) split.setAttribute(name, geometry.getAttribute(name)!);
      split.setIndex(indices);
      const piece = new T.Mesh(split, mesh.material as Material);
      piece.name = mesh.name;
      group.add(piece);
    });
  });
  return { fixed, left, right, slide: SLIDE };
}
