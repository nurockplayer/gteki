// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { describe, expect, it } from "vitest";
import { lookCrossing } from "./lookCrossing.ts";

describe("lookCrossing", () => {
  const r = 0.30;
  for (const [key, target, x, line, destX, landing, dir] of [
    ["koenji", "shin-koenji", -26, 111.65, 9, -46.2, 1],
    ["shin-koenji", "koenji", 9, -46.55, -26, 111, -1],
  ] as const) {
    const at = (d: number, dx = 0, y = 0) => ({ x: x + dx, y, z: line + dir * d });
    const ahead = { yaw: dir === 1 ? Math.PI : 0, pitch: 0.137 };
    const behind = { yaw: dir === 1 ? 0 : -Math.PI, pitch: -0.277 };

    it(`crosses from ${key} to ${target} forwards and backwards across the usable width`, () => {
      for (const view of [ahead, behind]) {
        for (const dx of [-1.05, -1, -0.75, 0, 0.75, 1, 1.05]) {
          const hit = lookCrossing(key, at(-0.051, dx), at(0.066, dx), view, r);
          expect(hit, key + " misses a valid crossing at " + dx).toBeTruthy();
          if (!hit) continue;
          expect(hit.key).toBe(target);
          expect(hit.position.z).toBe(landing);
          expect(hit.position.y).toBe(0);
          expect(Math.abs(hit.position.x - (destX + dx))).toBeLessThan(1e-6);
          expect(hit.yaw).toBe(view.yaw);
          expect(hit.pitch).toBe(view.pitch);
          const inner = { ...hit.position, z: hit.position.z + 0.11 * dir };
          expect(lookCrossing(target, hit.position, inner, view, r)).toBeNull();
          expect(lookCrossing(key, at(-0.1, dx), at(0, dx), view, r)?.key).toBe(target);
          expect(lookCrossing(key, at(0, dx), at(0.1, dx), view, r)).toBeNull();
        }
      }
      const diagonal = lookCrossing(key, at(-0.06, 0.65), at(0.04, 0.72), ahead, r);
      expect(diagonal && Math.abs(diagonal.position.x - destX - 0.72) < 1e-6).toBe(true);
    });

    it(`returns null beside the opening, on another floor or from another station (${key})`, () => {
      for (const dx of [-1.051, 1.051, -1.29, 1.29, -2.4, 2.4]) {
        expect(lookCrossing(key, at(-0.05, dx), at(0.03, dx), ahead, r)).toBeNull();
      }
      for (const sign of [-1, 1]) {
        // A diagonal move must fit at the line as well as at the landing.
        expect(lookCrossing(key, at(-0.01, sign * 1.11), at(0.09, sign * 1.01), ahead, r)).toBeNull();
        expect(lookCrossing(key, at(-0.09, sign * 1.01), at(0.01, sign * 1.11), ahead, r)).toBeNull();
        expect(lookCrossing(key, at(-0.04, sign), at(0.04, sign), ahead, 0.40)).toBeNull();
      }
      for (const [a, b] of [
        [at(-0.2), at(-0.05)], [at(-0.002), at(-0.002)], [at(0.03), at(-0.03)],
        [at(0.02), at(0.14)], [at(0.12, 0.12), at(0.12, 0)], [at(-0.03, 0, 4), at(0.04, 0, 4)],
        [at(-0.051, 0, -4), at(0.066, 0, -4)],
      ] as const) expect(lookCrossing(key, a, b, ahead, r)).toBeNull();
      expect(lookCrossing("shinjuku", at(-0.05), at(0.04), ahead, r)).toBeNull();
    });
  }
});
