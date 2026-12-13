import { describe, expect, it } from "vitest";
import { Vector3 } from "three";
import shinjuku from "../../../../stations/shinjuku/data/rail/jr-yamanote.json";
import ikebukuro from "../../../../stations/ikebukuro/data/rail/jr.json";
import { counters, hallHalf, hallLength, lanes, passage, route, touches, shopAt, shopRows } from "./passage.ts";

for (const station of ["ikebukuro", "shinjuku"] as const)
  describe(station + " B1", () => {
    const day = station === "ikebukuro";
    const { platforms, levels } = day ? ikebukuro : shinjuku;
    const face = platforms.find((f) => f.number === (day ? 6 : 14))!;
    const drop = levels.find((l) => l.id === face.level)!.z_m - levels.find((l) => l.label === "B1")!.z_m;
    const width = face.width_m * (day ? 2 : 1);
    const p = passage({ station, width, length: face.length_m, number: face.number }, drop);
    const free = (x: number, z: number) => p.inside(x, z) && !p.blocks.some((b) => touches(x, z, b));

    function expectClearPath(start: Vector3, goal: Vector3) {
      const path = route(start, goal, p, p.blocks).reverse();
      expect(path.length).toBeGreaterThan(1);
      let prev = start;
      for (const target of path) {
        const n = Math.ceil(prev.distanceTo(target) / 0.05);
        for (let i = 0; i <= n; i++) {
          const at = prev.clone().lerp(target, i / n);
          if (Math.min(start.z, goal.z) < p.gates && Math.max(start.z, goal.z) > p.lip && Math.abs(at.z - p.gates) < 1) {
            expect(at.x).toBeCloseTo(0);
          }
          if (!free(at.x, at.z)) throw new Error("Blocked at " + at.toArray().join(", "));
        }
        prev = target;
      }
      expect([prev.x, prev.z]).toEqual([goal.x, goal.z]);
    }
    it("joins the JR levels continuously with flat landings", () => {
      expect(p.height(p.lip)).toBeCloseTo(0);
      expect(p.height(p.bottom)).toBeCloseTo(-drop);
      expect(p.flights).toBe(day ? 2 : 3);
      for (let f = 1; f < p.flights; f++) {
        const landing = p.bottom + f * (p.flight + p.landing);
        expect(p.height(landing)).toBeCloseTo(p.height(landing - p.landing));
      }
      for (let z = p.bottom - 0.2; z <= p.lip + 0.2; z += 0.04) {
        const rise = p.height(z + 0.04) - p.height(z);
        expect(rise).toBeGreaterThanOrEqual(0);
        expect(rise).toBeLessThan(0.023);
      }
    });
    it("only allows passage through the five IC lanes and the stair opening", () => {
      for (const x of lanes) expect(free(x, p.gates)).toBe(true);
      for (const x of [...counters, -5, 5]) expect(free(x, p.gates)).toBe(false);
      for (const x of [-2.3, 2.3]) {
        expect(free(x, p.lip)).toBe(false);
        expect(free(x, p.bottom)).toBe(false);
      }
      expect(free(0, p.bottom - hallLength)).toBe(false);
      expect(free(hallHalf, p.bottom - 20)).toBe(false);
    });
    it("walks around every showcase into the shop and back out", () => {
      for (const side of [-1, 1])
        for (const row of shopRows) {
          const z = p.bottom - row;
          expect(free(side * hallHalf, z)).toBe(false);
          expect(free(side * hallHalf, z - side * 2.1)).toBe(true);
          const shop = new Vector3(side * (hallHalf + 2), -drop, z);
          expect(shopAt(day, shop.x, shop.z - p.bottom)).toBeGreaterThanOrEqual(0);
          for (const [start, goal] of [
            [new Vector3(0, -drop, p.bottom - 24.7), shop],
            [shop, new Vector3(0, 0, p.lip + 5)],
          ] as const) {
            expectClearPath(start, goal);
          }
        }
    });
    it("can guide from either floor past the piers, counters and ticket machines", () => {
      const platform = new Vector3(width / 2 - 0.8, 0, p.lip + 9);
      for (const side of [-1, 1]) {
        const shop = new Vector3(side * 6.19, -drop, p.bottom - 34);
        for (const [start, goal] of [
          [shop, platform],
          [platform, shop],
        ] as const) {
          expectClearPath(start, goal);
        }
      }
    });
  });
