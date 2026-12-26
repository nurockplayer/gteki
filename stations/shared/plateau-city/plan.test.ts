import { describe, expect, it } from "vitest";
import { outline, wallBays } from "./plan.ts";

const length = (sides: ReturnType<typeof outline>) => sides.reduce((sum, s) => sum + Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1]), 0);

describe("hall outline", () => {
  it("walls one hall all round, facing inwards", () => {
    const sides = outline([[0, 0, 10, 6]], []);
    expect(length(sides)).toBeCloseTo(32);
    for (const { a, b, n } of sides) expect(((5 - (a[0] + b[0]) / 2) * n[0]) + ((3 - (a[1] + b[1]) / 2) * n[1])).toBeGreaterThan(0);
  });
  it("leaves no wall where two halls meet or where a doorway cuts through", () => {
    expect(length(outline([[0, 0, 10, 6], [10, 0, 20, 6]], []))).toBeCloseTo(52);
    expect(length(outline([[0, 0, 10, 6]], [[-1, 2, 0, 4]]))).toBeCloseTo(30);
  });
  it("places shop bays only where the wall is long enough and not skipped", () => {
    const sides = outline([[0, 0, 10, 6]], []);
    expect(wallBays(sides, 4, () => false).length).toBeGreaterThan(0);
    expect(wallBays(sides, 4, () => true)).toEqual([]);
    expect(wallBays(sides, 50, () => false)).toEqual([]);
  });
});
