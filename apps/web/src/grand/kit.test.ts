// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
/** Cropping a sign page to its used rows keeps each sign's UVs on the pixels it was drawn in. */
import * as THREE from "three";
import { expect, it, vi } from "vitest";
import { Signs } from "./kit.ts";

it.each([1024, 2048])("keeps sign UVs on their drawn pixels after cropping a %i page", (size) => {
  const drawn: { x: number; y: number; w: number; h: number }[] = [];
  const context = () => {
    let x = 0, y = 0, clip: [number, number, number, number] | null = null;
    const stack: [number, number][] = [];
    return new Proxy({}, {
      get: (_t, key) => key === "createLinearGradient" || key === "createRadialGradient" ? () => ({ addColorStop() {} })
        : key === "measureText" ? () => ({ width: 0 })
        : (...args: number[]) => {
          if (key === "save") stack.push([x, y]);
          else if (key === "restore") [x, y] = stack.pop()!;
          else if (key === "translate") { x += args[0]!; y += args[1]!; }
          else if (key === "rect") clip = [x + args[0]!, y + args[1]!, args[2]!, args[3]!];
          else if (key === "clip" && clip) { drawn.push({ x: clip[0], y: clip[1], w: clip[2], h: clip[3] }); clip = null; }
        },
      set: () => true,
    });
  };
  vi.stubGlobal("document", { createElement: () => ({ width: 1, height: 1, getContext: () => context() }) });
  try {
    const root = new THREE.Group(), signs = new Signs(root, size);
    signs.add(new THREE.Matrix4(), 9, .7, "gate", () => {}, {});
    signs.add(new THREE.Matrix4(), 4, 2.5, "poster", () => {}, {});
    signs.flush();
    const mesh = root.children.find(o => o.name === "signs-lit") as THREE.Mesh;
    const map = (mesh.material as THREE.MeshBasicMaterial).map!;
    const canvas = map.image as { width: number; height: number };
    expect(canvas.width).toBe(size);
    expect(canvas.height).toBeLessThanOrEqual(size);
    const uv = mesh.geometry.attributes.uv as THREE.BufferAttribute;
    expect(drawn).toHaveLength(2);
    for (const [i, rect] of drawn.entries()) {
      const us = [0, 1, 2, 3].map(k => uv.getX(i * 4 + k));
      const vs = [0, 1, 2, 3].map(k => uv.getY(i * 4 + k));
      const x0 = Math.min(...us) * canvas.width, x1 = Math.max(...us) * canvas.width;
      const y0 = (1 - Math.max(...vs)) * canvas.height, y1 = (1 - Math.min(...vs)) * canvas.height;
      expect(Math.abs(x0 - rect.x)).toBeLessThanOrEqual(1);
      expect(Math.abs(x1 - (rect.x + rect.w))).toBeLessThanOrEqual(1);
      expect(Math.abs(y0 - rect.y)).toBeLessThanOrEqual(1);
      expect(Math.abs(y1 - (rect.y + rect.h))).toBeLessThanOrEqual(1);
    }
  } finally { vi.unstubAllGlobals(); }
});