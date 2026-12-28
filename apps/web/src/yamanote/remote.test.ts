import { describe, expect, it } from "vitest";
import { wing, wingHeight } from "./passage.ts";
import {
  gateBank,
  gateLanes,
  island,
  levels,
  metroQueue,
  remoteClear,
  remoteFree,
  remoteHeight,
  remoteLevel,
  remotePlace,
  remoteRoute,
  remoteStops,
  square,
  transferSpot,
  type Spot,
} from "./remote.ts";

const { lane, readers, crossing, end } = wing;
const spot = (x: number, depth: number, y: number): Spot => ({ x, depth, y });
function walk(from: Spot, to: Spot) {
  const path = remoteRoute(from, to);
  expect(path.length).toBeGreaterThan(0);
  expect(path.at(-1)).toBe(to);
  // Every leg must pass the same collision test as manual movement.
  [from, ...path].slice(0, -1).forEach((a, i) => expect(remoteClear(a, path[i]!)).toBe(true));
  return path;
}

describe("away station floors", () => {
  it("keeps the platform and the square apart where they overlap in plan", () => {
    expect(remoteFree(3, 110, levels.b2)).toBe(true);
    expect(remoteFree(3, 110, levels.street)).toBe(true);
    expect(remoteHeight(3, 110, levels.b2)).toBe(levels.b2);
    expect(remoteHeight(3, 110, levels.street)).toBe(levels.street);
    expect(remoteClear(spot(3, 108, levels.b2), spot(3, 112, levels.street))).toBe(false);
    expect(remoteLevel(levels.b2)).toBe("B2");
    expect(remoteLevel(levels.street)).toBe("1F");
  });

  it("keeps the cat and camera clear of all four ticket machines without closing the gaps", () => {
    for (const x of [-2.7, -0.9, 0.9, 2.7]) {
      expect(remoteFree(x, crossing + 0.60, 0)).toBe(false);
      expect(remoteFree(x, crossing + 0.64, 0)).toBe(true);
      expect(remoteFree(x, crossing + 0.48, 0, 0.077)).toBe(false);
      expect(remoteFree(x + 0.53, crossing + 0.4, 0)).toBe(false);
    }
    for (const x of [-1.8, 0, 1.8]) expect(remoteFree(x, crossing + 0.3, 0)).toBe(true);
    expect(remoteClear(spot(-4, crossing + 0.65, 0), spot(4, crossing + 0.65, 0))).toBe(true);
    expect(remoteClear(spot(-4, crossing + 0.45, 0), spot(4, crossing + 0.45, 0))).toBe(false);
  });

  it("climbs both flights on the shared stair profile", () => {
    expect(remoteHeight(lane, 100, levels.b2)).toBeCloseTo(wingHeight(1, 100));
    expect(remoteHeight(-lane, 100, 0)).toBeCloseTo(wingHeight(-1, 100));
    expect(remoteHeight(-lane, end, levels.street)).toBeCloseTo(levels.street);
    expect(remotePlace(lane, readers, 0)).toBe("gates");
    expect(remotePlace(3, 110, levels.street)).toBe("street");
    expect(remotePlace(3, 110, levels.b2)).toBe("metro");
  });

  it("blocks the origin arcade, the gate cabinets, the island and the rear wall", () => {
    expect(remoteFree(0, crossing - 0.05, 0)).toBe(false);
    expect(remoteFree(0, crossing + 1, 0)).toBe(true);
    for (const x of gateBank) expect(remoteFree(x, readers, 0)).toBe(false);
    for (const x of gateLanes) expect(remoteFree(x, readers, 0)).toBe(true);
    expect(remoteFree((island.left + island.right) / 2, (island.near + island.far) / 2, levels.street)).toBe(false);
    // Only the stair mouth crosses the square's back edge.
    expect(remoteFree(square.x, end + 0.1, levels.street)).toBe(true);
    expect(remoteFree(square.x + square.opening / 2 + 0.4, end + 0.1, levels.street)).toBe(false);
    expect(remoteFree(0, end - 1, levels.b1)).toBe(false);
  });
});

describe("away routes", () => {
  it("walks from the Metro queue up through B1 to every stop and back", () => {
    for (const stop of remoteStops) {
      const out = walk(metroQueue, stop);
      expect(out.some((p) => p.y === levels.b1)).toBe(true);
      walk(stop, metroQueue);
    }
  });

  it("changes platform through the fare line to the B1 roundel and back down", () => {
    expect(remotePlace(transferSpot.x, transferSpot.depth, transferSpot.y)).toBe("hall");
    const up = walk(metroQueue, transferSpot);
    // Up the Metro flight and through a gate lane, never the exit corridor.
    expect(up.some((p) => Math.abs(p.depth - readers) < 2.5 && gateLanes.includes(p.x))).toBe(true);
    expect(up.every((p) => p.x >= 0)).toBe(true);
    const down = walk(transferSpot, metroQueue);
    expect(down.at(-1)!.y).toBe(levels.b2);
    // From every sight on the square, too.
    for (const stop of remoteStops) walk(stop, transferSpot);
  });

  it("goes around the island from the vista to the entrance", () => {
    const path = walk(remoteStops[2]!, remoteStops[0]!);
    expect(path.length).toBeGreaterThan(1);
    for (const p of path) expect(p.x < island.left || p.x > island.right || p.depth < island.near).toBe(true);
  });

  it("resumes from wherever a guided walk was interrupted", () => {
    // Mid-flight on the exit stairs, inside a side gate lane, and in the hall.
    walk(spot(-lane + 1.2, 100, wingHeight(-1, 100)), metroQueue);
    walk(spot(gateLanes[0]!, readers, 0), remoteStops[0]!);
    walk(spot(-6, crossing + 2, 0), remoteStops[3]!);
    walk(spot(lane - 1, 102, wingHeight(1, 102)), remoteStops[1]!);
  });

  it("has no walk out of a solid", () => {
    const inside = spot((island.left + island.right) / 2, island.near + 1, levels.street);
    expect(remoteRoute(inside, metroQueue)).toEqual([]);
  });

  it("aims the vista at the hero beyond the square", () => {
    const vista = remoteStops[2]!;
    expect(vista.lookDepth).toBeGreaterThanOrEqual(square.depth + square.length);
    expect(vista.lift).toBeGreaterThan(0);
    expect(remoteStops[1]!.lookX).toBeGreaterThan(remoteStops[1]!.x);
    expect(remoteStops[3]!.lookX).toBeLessThan(remoteStops[3]!.x);
  });
});
