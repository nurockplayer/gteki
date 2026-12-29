// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { Object3D } from "three";
import { expect, it } from "vitest";
import rollout from "../../../../stations/shinjuku/data/depato-rollout.json";
import { cityBlocks } from "./city.ts";
import { crowd } from "./crowd.ts";
import { BODY, inside, Nav } from "./nav.ts";
import { People } from "./people.ts";
import { buildNav, places, S, storeDoors, Y } from "./plan.ts";

const doors = storeDoors(rollout.stores), blocks = cityBlocks(), nav = new Nav();
buildNav(nav, blocks);

for (const low of [false, true]) {
  const people = crowd(low, nav, doors);
  for (const id of ["west-plaza", "passage"]) {
    const west = id === "west-plaza", y = west ? 0 : Y.b1;
    const walkers = people.filter(p => p.y === y && p.path && p.path.pts.every(pt => {
      const [u, w] = S.from(pt.x, pt.z);
      return Math.abs(west ? u + 117 : w + 63) < 1e-6;
    }));
    const offsets = new Set(walkers.map(p => p.side!));
    const route = walkers[0]!.path!;
    if (id === "passage" && !low) it("keeps a normal stride across both ends of the B1 passage", () => {
      const dt = 1 / 25, step = walkers[0]!.speed * dt;
      const at = new Float32Array(16), body = { t: new Object3D() };
      const strides = [route.total / 2, route.total].map(end => {
        const walker = { ...walkers[0]!, s: end - step / 2 };
        People.prototype["place"].call(body, [walker], at, 0, true);
        const x = at[12]!, z = at[14]!;
        People.prototype["place"].call(body, [walker], at, dt);
        return Math.hypot(at[12]! - x, at[14]! - z);
      });
      expect(Math.max(...strides)).toBeLessThanOrEqual(step + 0.00005);
    });

    for (const portrait of [false, true]) it(`${id} low=${low} portrait=${portrait} clears the start for a full lap`, () => {
      const camera = places(doors, portrait).find(p => p.id === id)!.at;
      expect(walkers).toHaveLength(west ? (low ? 4 : 9) : (low ? 21 : 60));
      expect(offsets.size).toBe(Math.min(7, walkers.length));
      expect(walkers.every(p => p.path === route)).toBe(true);
      const sides = new Set<number>();
      let nearest = Infinity;
      for (const side of offsets) for (let i = 1; i < route.pts.length; i++) {
        const a = route.pts[i - 1]!, b = route.pts[i]!;
        const length = Math.hypot(b.x - a.x, b.z - a.z);
        if (!length) continue; // Repeated point at the turnaround.
        const dx = (b.x - a.x) / length, dz = (b.z - a.z) / length;
        const x = a.x - dz * side, z = a.z + dx * side;
        sides.add(Math.sign(west ? x - a.x : z - a.z));
        // Project onto the entire offset segment, independent of animation ticks.
        const t = Math.max(0, Math.min(length, (camera.x - x) * dx + (camera.z - z) * dz));
        nearest = Math.min(nearest, Math.hypot(camera.x - x - dx * t, camera.z - z - dz * t));

        // Street buildings have perimeter walls but no floor holes. Start outside
        // and check walls (including B1 column rings) at sub-body intervals.
        if (west) expect(blocks.some(b => inside(b.ring, x, z))).toBe(false);
        const steps = Math.ceil(length / (BODY / 2));
        for (let j = 0; j <= steps; j++) {
          const px = x + dx * length * j / steps, pz = z + dz * length * j / steps;
          const floor = nav.at(px, pz, y);
          if (floor?.floor.id !== (west ? "street" : "passage") || floor.y !== y || !nav.clear(px, pz, y))
            throw new Error(`Blocked lane at ${S.from(px, pz)}, side ${side}, floor ${floor?.floor.id}`);
        }
      }
      expect(nearest).toBeGreaterThanOrEqual(1.5);
      expect(sides.size).toBe(2);
    });
  }
}
