import { describe, expect, it } from "vitest";
import { segmentToFootprint, type Footprint } from "./astraShinjukuDress.ts";

// The walk clearance rests on this distance: a wrong answer puts a bench on a walk line.
describe("segmentToFootprint", () => {
  const bench: Footprint = { x: 0, z: 0, ax: 1, az: 0, hw: 1.2, hd: 0.4 };

  it("is zero when a walk line crosses the prop, even with both ends outside it", () => {
    expect(segmentToFootprint(bench, -3, 0, 3, 0)).toBe(0);
    expect(segmentToFootprint(bench, 0, -2, 0, 2)).toBe(0);
  });

  it("measures a parallel walk line from the prop's long side and a passing one from its corner", () => {
    expect(segmentToFootprint(bench, -5, 1.4, 5, 1.4)).toBeCloseTo(1.0);
    expect(segmentToFootprint(bench, 2.2, 1.4, 4, 1.4)).toBeCloseTo(Math.hypot(1.0, 1.0));
  });

  it("follows the prop's own axis", () => {
    const turned: Footprint = { ...bench, ax: 0, az: 1 };
    // Turned 90°, the long side faces x: a line at x = 1.4 clears it by 1.0 m, one at z = 1.4 crosses it.
    expect(segmentToFootprint(turned, 1.4, -5, 1.4, 5)).toBeCloseTo(1.0);
    expect(segmentToFootprint(turned, -5, 1.0, 5, 1.0)).toBe(0);
  });
});
