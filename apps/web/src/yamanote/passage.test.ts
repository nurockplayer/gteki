import { describe, expect, it } from "vitest";
import { Vector3 } from "three";
import { catBearing, footTraffic } from "./footTraffic.ts";
import shinjuku from "../../../../stations/shinjuku/data/rail/jr-yamanote.json";
import ikebukuro from "../../../../stations/ikebukuro/data/rail/jr.json";
import {
  counters,
  destinations,
  town,
  streets,
  wing,
  circuit,
  courtHalf,
  courtStart,
  districtAt,
  gateAt,
  hallHalf,
  hallLength,
  lanes,
  marketAt,
  monumentAt,
  passage,
  route,
  touches,
  shopAt,
  shopRows,
} from "./passage.ts";

for (const station of ["ikebukuro", "shinjuku"] as const)
  describe(station + " B1", () => {
    const day = station === "ikebukuro";
    const { platforms, levels } = day ? ikebukuro : shinjuku;
    const face = platforms.find((f) => f.number === (day ? 6 : 14))!;
    const drop = levels.find((l) => l.id === face.level)!.z_m - levels.find((l) => l.label === "B1")!.z_m;
    const width = face.width_m * (day ? 2 : 1);
    const p = passage({ station, width, length: face.length_m, number: face.number }, drop);
    const free = (x: number, z: number) => p.inside(x, z) && !p.blocks.some((b) => touches(x, z, b));

    function expectClearPath(start: Vector3, goal: Vector3, direct = false) {
      const path = route(start, goal, p, p.blocks).reverse();
      expect(path.length).toBeGreaterThan(direct ? 0 : 1);
      let prev = start;
      for (const target of path) {
        const n = Math.ceil(prev.distanceTo(target) / 0.05);
        for (let i = 0; i <= n; i++) {
          const at = prev.clone().lerp(target, i / n);
          if (
            Math.min(start.z, goal.z) < p.gates &&
            Math.max(start.z, goal.z) > p.lip &&
            Math.abs(at.z - p.gates) < 1
          ) {
            expect(at.x).toBeCloseTo(0);
          }
          if (Math.abs(p.bottom - at.z - wing.readers) < 0.1 && Math.abs(Math.abs(at.x) - wing.lane) > 0.001)
            throw new Error("Guide missed the centre lane");
          if (!free(at.x, at.z)) throw new Error("Blocked at " + at.toArray().join(", "));
        }
        prev = target;
      }
      expect([prev.x, prev.z]).toEqual([goal.x, goal.z]);
    }
    it("faces a meowing cat in front and rejects the same cat behind a turned commuter", () => {
      const pedestrian = new Vector3(1.4, 0, -21);
      const cat = new Vector3(pedestrian.x, -drop, p.bottom + pedestrian.z - 2);
      expect(catBearing(pedestrian, 0, cat, p.bottom)).toBeCloseTo(0);
      expect(Math.abs(catBearing(pedestrian, Math.PI, cat, p.bottom))).toBeCloseTo(Math.PI);
      cat.x += 2;
      expect(catBearing(pedestrian, 0, cat, p.bottom)).toBeCloseTo(-Math.PI / 4);
      expect(catBearing(pedestrian, -Math.PI / 2, cat, p.bottom)).toBeCloseTo(Math.PI / 4);
    });
    it.each([true, false])("keeps pedestrians clear during rushes and stops (low=%s)", (low) => {
      const flow = footTraffic(day, low);
      const metro = new Set<number>(),
        street = new Set<number>();
      const seen = new Set<number>(),
        serving = new Set<number>();
      for (let i = 0; i < 2700; i++) {
        const follow = flow.people[Math.floor(i / 90) % flow.people.length]!.position;
        flow.update(0.064, follow.x, follow.z - 0.64, i % 688 < 250);
        for (const { id, position, yaw, interest } of flow.people) {
          const { x, z } = position;
          if (!Number.isFinite(x + z + yaw) || !free(x, p.bottom + z))
            throw new Error("Pedestrian " + id + " at " + [x, z, yaw]);
          if (-z > wing.start) {
            if (Math.abs(position.y - p.height(p.bottom + z, x) - drop) > 1e-5) throw new Error("Pedestrian off level");
            if (-z > wing.end) (x < 0 ? street : metro).add(id);
          }
          if (Math.abs(z + gateAt) < 0.1) seen.add(id);
          if (interest > 0.9) serving.add(id);
        }
      }
      expect(metro.size).toBe(low ? 6 : 10);
      expect(street.size).toBe(low ? 6 : 10);
      expect(seen.size).toBe(low ? 16 : 28);
      expect(serving.size).toBeGreaterThan(seen.size / 2);
    });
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
    it("walks both ways between the rally platform and the public gate on B1", () => {
      expect(free(p.meeting.x, p.meeting.z)).toBe(true);
      expect(p.height(p.meeting.z, p.meeting.x)).toBeCloseTo(-drop);
      expect(p.meeting.z).toBeLessThan(p.gates - 1);
      expect(p.meeting.z).toBeGreaterThan(p.bottom - wing.readers + 1);
      expectClearPath(new Vector3(width / 2 - 2.18, 0, 13.22), p.meeting);
      expectClearPath(p.meeting, new Vector3(.5, 0, p.lip + 5.35));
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
    it("opens past the last shop, loops around the counters and routes back to JR", () => {
      const stops = circuit.map(({ x, z }) => new Vector3(x, -drop, p.bottom + z));
      const entry = new Vector3(0, -drop, p.bottom - 24.7);
      const platform = new Vector3(0.5, 0, p.lip + 5.35);
      expect(free(0, p.bottom - courtStart)).toBe(true);
      expect(free(0, p.bottom - monumentAt)).toBe(false);
      expect(free(0, p.bottom - marketAt)).toBe(false);
      for (const s of [-1, 1]) {
        expect(free(s * 9, p.bottom - courtStart)).toBe(false);
        expect(free(s * 10.55, p.bottom - marketAt)).toBe(true);
        expect(free(s * (courtHalf - 0.47), p.bottom - marketAt)).toBe(false);
      }
      expectClearPath(entry, stops[0]!, true);
      for (const viewingX of [6.76, 7.69, 10.06]) {
        for (const stop of stops) stop.x = Math.sign(stop.x) * viewingX;
        for (const [i, stop] of stops.entries()) {
          expect(districtAt(stop.x, p.bottom - stop.z)).toBe(i);
          expect(shopAt(day, stop.x, stop.z - p.bottom)).toBe(-1);
          expectClearPath(stop, stops[(i + 1) % stops.length]!, true);
          expectClearPath(stop, platform);
        }
      }
    });
    it("loops through the shop and crossing and connects both levels without cutting across the stairs", () => {
      const stops = [...circuit.slice(3, 4), ...destinations].map(
        ({ x, z }) => new Vector3(x, p.height(p.bottom + z, x), p.bottom + z),
      );
      const platform = new Vector3(0.5, 0, p.lip + 5.35);
      for (const [i, stop] of stops.entries()) {
        expect(districtAt(stop.x, p.bottom - stop.z)).toBe(i === 0 ? 3 : 5 + i);
        for (const target of [platform, ...stops]) if (target !== stop) expectClearPath(stop, target, true);
      }
      for (const depth of [wing.shop, 87.3])
        for (let x = -wing.lane; x < wing.lane; x += 0.15) expect(free(x, p.bottom - depth)).toBe(true);
      for (const depth of [hallLength, wing.crossing - 1, wing.split + 1, wing.end + 1])
        expect(free(0, p.bottom - depth)).toBe(false);
      for (const s of [-1, 1]) {
        const x = s * wing.lane;
        expect(free(x, p.bottom - wing.readers)).toBe(true);
        expect(free(x + 0.7, p.bottom - wing.readers)).toBe(s < 0);
        for (let depth = wing.start; depth < wing.end; depth += 0.05) {
          const y = p.height(p.bottom - depth, x);
          expect(Math.abs(y - p.height(p.bottom - depth - 0.05, x))).toBeLessThan(0.027);
        }
        expect(p.height(p.bottom - wing.end, x)).toBeCloseTo(-drop - s * 2 * wing.rise);
        expect(p.height(p.bottom - wing.start - wing.flight - 0.9, x)).toBeCloseTo(-drop - s * wing.rise);
      }
    });
    it("connects the zebra crossing, both lanes, plaza and return to JR", () => {
      const stops = [destinations[2]!, ...streets].map(
        ({ x, z }) => new Vector3(x, p.height(p.bottom + z, x), p.bottom + z),
      );
      const platform = new Vector3(0.5, 0, p.lip + 5.35);
      const subway = new Vector3(5.85, -drop - 2 * wing.rise, p.bottom - 108.25);
      for (const [i, stop] of stops.entries()) {
        expect(districtAt(stop.x, p.bottom - stop.z)).toBe([8, 12, 13, 14][i]);
        for (const target of [platform, subway, ...stops]) if (target !== stop) expectClearPath(stop, target, true);
        expectClearPath(platform, stop);
      }
      for (const depth of [115, 119, 123]) {
        expect(free(town.crossing, p.bottom - depth)).toBe(true);
        for (const x of [-17, -7, 0, 5.85]) expect(free(x, p.bottom - depth)).toBe(false);
      }
      expect(free(town.square, p.bottom - 136)).toBe(false);
      expect(free(town.square, p.bottom - town.fountain)).toBe(false);
      expect(free(town.side, p.bottom - town.end)).toBe(false);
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
