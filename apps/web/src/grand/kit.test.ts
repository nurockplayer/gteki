// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
/** Cropping a sign page to its used rows keeps each sign's UVs on the pixels it was drawn in. */
import * as THREE from "three";
import { expect, it, vi } from "vitest";
import { Signs, type Kit } from "./kit.ts";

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

/** #2725: the handrail runs level after the slope before the newel loop, and the end plinth is a low, slim, bevelled stainless base. */
it("levels the escalator handrail before the loop and slims the steel base (#2725)", async () => {
  const ctx: unknown = new Proxy(function () {}, { get: (_, k) => (k === "then" ? undefined : ctx), apply: () => ctx, set: () => true });
  vi.stubGlobal("document", { createElement: () => ({ getContext: () => ctx, width: 1, height: 1 }) });
  try {
    const { flight } = await vi.importActual<typeof import("./station.ts")>("./station.ts");
    const { Kit } = await import("./kit.ts");
    const k = new Kit("t"), box = vi.spyOn(k, "box");
    const [w0, w1, y0, y1] = [0, 12, 0, 6.6];
    flight(k, 0, w0, w1, y0, y1, 1, (u, y, w) => new THREE.Vector3(u, y, w), 0);
    const calls = box.mock.calls as Parameters<Kit["box"]>[];
    const steel = calls.find(c => c[1] === 0xaeb5b9)![0];
    for (const [w, y, o] of [[w0, y0, -1], [w1, y1, 1]] as const) for (const x of [0.4, 1.6]) {
      const onSide = calls.filter(c => Math.abs(c[2] - x) < 1e-6);
      const rxOf = (c: Parameters<Kit["box"]>) => c[9] ?? 0;
      const atEnd = (c: Parameters<Kit["box"]>) => Math.sign(c[4] - w) === o && Math.abs(c[4] - w) < 0.95;
      const level = onSide.filter(c => c[1] === 0x15181a && rxOf(c) === 0 && Math.abs(c[3] - (y + 0.93)) < 0.02 && atEnd(c) && Math.abs(c[5] - 0.09) < 1e-6 && Math.abs(c[6] - 0.07) < 1e-6);
      expect(level.length, `level run at ${w}/${x}`).toBeGreaterThan(0);
      expect(Math.max(...level.map(c => c[7])), `level run depth at ${w}/${x}`).toBeGreaterThanOrEqual(0.45);
      const base = onSide.filter(c => c[0] === steel && atEnd(c) && Math.abs(c[4] - w) > 0.05);
      expect(base.length, `base at ${w}/${x}`).toBeGreaterThan(0);
      const top = Math.max(...base.map(c => c[3] + c[6] / 2)) - y, width = Math.max(...base.map(c => c[5]));
      expect(top, `base height at ${w}/${x}`).toBeGreaterThanOrEqual(0.1);
      expect(top, `base height at ${w}/${x}`).toBeLessThanOrEqual(0.25);
      expect(width, `base width at ${w}/${x}`).toBeGreaterThanOrEqual(0.08);
      expect(width, `base width at ${w}/${x}`).toBeLessThanOrEqual(0.12);
      expect(base.some(c => Math.abs(Math.abs(rxOf(c)) - Math.PI / 4) < 0.05), `bevelled front at ${w}/${x}`).toBe(true);
      // The loop is one closed half circle: pieces touch, nothing sits on the inner side, and its ends meet the level and return runs.
      const ret = onSide.filter(c => c[1] === 0x15181a && rxOf(c) === 0 && atEnd(c) && Math.abs(c[5] - 0.09) < 1e-6 && Math.abs(c[6] - 0.07) < 1e-6 && c[3] - y < 0.5);
      expect(ret.length, `return rail at ${w}/${x}`).toBeGreaterThan(0);
      const qo = (c: Parameters<Kit["box"]>) => o * (c[4] - w), ho = (c: Parameters<Kit["box"]>) => c[3] - y;
      const Qc = Math.max(...level.map(c => qo(c) + c[7] / 2)), hRet = ret[0]![3] - y, Cc = (0.93 + hRet) / 2, R = (0.93 - hRet) / 2;
      const loop = onSide.filter(c => c[1] === 0x15181a && rxOf(c) !== 0 && atEnd(c) && Math.abs(c[5] - 0.09) < 1e-6 && Math.abs(c[6] - 0.07) < 1e-6
        && Math.abs(Math.hypot(qo(c) - Qc, ho(c) - Cc) - R) < 0.04)
        .map(c => ({ c, q: qo(c), h: ho(c), a: Math.atan2(ho(c) - Cc, qo(c) - Qc) })).sort((a, b) => b.a - a.a);
      expect(loop.length, `loop pieces at ${w}/${x}`).toBeGreaterThanOrEqual(3);
      for (const p of loop) expect(p.q, `loop piece on the inner side at ${w}/${x}`).toBeGreaterThanOrEqual(Qc - 0.02);
      const ends = loop.map(p => {
        const dq = o * Math.cos(rxOf(p.c)), dy = -Math.sin(rxOf(p.c)), l = Math.hypot(dq, dy), k = p.c[7] / 2 / l;
        return [[p.q - dq * k, p.h - dy * k], [p.q + dq * k, p.h + dy * k]] as [[number, number], [number, number]];
      });
      const near = (p: [number, number], q: [number, number]) => Math.hypot(p[0] - q[0], p[1] - q[1]);
      for (let i = 0; i + 1 < loop.length; i++) {
        const gap = Math.min(...ends[i]!.flatMap(a => ends[i + 1]!.map(b => near(a, b))));
        expect(gap, `loop gap between ${i} and ${i + 1} at ${w}/${x}`).toBeLessThanOrEqual(0.02);
      }
      const meetTop = Math.min(...ends[0]!.map(p => near(p, [Qc, 0.93])));
      expect(meetTop, `loop meets the level run at ${w}/${x}`).toBeLessThanOrEqual(0.04);
      const foot = Math.min(...ends[ends.length - 1]!.map(p => near(p, [Math.max(...ret.map(c => qo(c) + c[7] / 2)), hRet])));
      expect(foot, `loop meets the return run at ${w}/${x}`).toBeLessThanOrEqual(0.04);
    }
  } finally { vi.unstubAllGlobals(); }
});

/** #2853: none of the five Grand South concourse stair/escalator openings contains a glass-front steel post. */
it("clears glass-front posts out of all five South concourse openings on /grand (#2853)", async () => {
  const ctx: unknown = new Proxy(function () {}, { get: (_, k) => (k === "then" ? undefined : ctx), apply: () => ctx, set: () => true });
  vi.stubGlobal("document", { createElement: () => ({ getContext: () => ctx, width: 1, height: 1 }) });
  try {
    const { Kit } = await import("./kit.ts");
    const box = vi.spyOn(Kit.prototype, "box");
    const { buildArea } = await vi.importActual<typeof import("./station.ts")>("./station.ts");
    const { ISLANDS, SOUTH, WELL, Y } = await import("./plan.ts");
    buildArea("south");
    const posts = box.mock.calls
      .filter(c => c[1] === 0x6d777c && Math.abs(c[4] - SOUTH.w0) < 1e-6 && Math.abs(c[5] - 0.1) < 1e-6 && Math.abs(c[6] - (Y.southCeil - Y.south)) < 1e-6)
      .map(c => c[2]);
    expect(posts.length).toBeGreaterThan(20);
    for (let i = 0; i < 5; i++) {
      const u = ISLANDS[i]!.u;
      const insideOpening = posts.filter(p => p > u + WELL[0] - 0.05 && p < u + WELL[1] + 0.05);
      expect(insideOpening, `island ${i} opening [${u + WELL[0]}, ${u + WELL[1]}]`).toEqual([]);
      expect(posts.some(p => p <= u + WELL[0] && p >= u + WELL[0] - 2.5), `west post beside island ${i}`).toBe(true);
      expect(posts.some(p => p >= u + WELL[1] && p <= u + WELL[1] + 2.5), `east post beside island ${i}`).toBe(true);
    }
  } finally { vi.restoreAllMocks(); vi.unstubAllGlobals(); }
});