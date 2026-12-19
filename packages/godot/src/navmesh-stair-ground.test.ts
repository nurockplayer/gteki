// Draft (2026-12-16 JST) for packages/godot/src/navmesh-stair-ground.test.ts: generated stairs bake on the walker's ground.
import { describe, expect, it } from "vitest";
import { WALKER_BODY } from "@gteki/scene-api";
import { floorSnapPath } from "./navmesh-audit.ts";

type P = { x: number; y: number; z: number };
// A 1-D flight along x. The connector's analytic rise (2 → 8 m, 0.6 slope) sits under the station's drawn stair, which
// starts rising 0.55 m earlier, so between the landings it is 0.33 m higher. An upper storey slab is 7 m up.
const SLOPE = 0.6, TOP = 3.6, LEAD = 0.55;
const surfaces = (x: number): number[] => [
  x <= 2 ? 0 : null,
  x > 2 && x < 8 ? (x - 2) * SLOPE : null,
  x >= 8 ? TOP : null,
  x >= 2 - LEAD && x <= 8 ? Math.min((x - 2 + LEAD) * SLOPE, TOP) : null,
  7,
].filter((h): h is number => h !== null);
/** Explorer.groundAt / routeGroundCheck: top hit from step-up + 0.05 above, within step-up + step-down + 0.1. */
const walkerTop = (x: number, z: number): number | null => {
  const from = z + WALKER_BODY.stepUpM + 0.05, far = WALKER_BODY.stepUpM + WALKER_BODY.stepDownM + 0.1;
  const hits = surfaces(x).filter(h => h <= from && h >= from - far);
  return hits.length ? Math.max(...hits) : null;
};
const walkerAt = (p: P) => walkerTop(p.x, p.z) ?? p.z;
/** The audit's default probe: the hit nearest the point's own height (the analytic rise snaps onto itself). */
const nearestAt = (p: P) => surfaces(p.x).filter(h => Math.abs(h - p.z) <= 3).sort((a, b) => Math.abs(a - p.z) - Math.abs(b - p.z))[0] ?? p.z;
/** routeGroundCounts' rule: every 0.5 m and the end, |walker ground - drawn height| > 0.3 m or no ground. */
function offGround(line: readonly P[], step = 0.5): { count: number; worst: number } {
  let count = 0, worst = 0;
  const len = Math.abs(line.at(-1)!.x - line[0]!.x), dir = Math.sign(line.at(-1)!.x - line[0]!.x);
  const at = (s: number) => {
    const x = line[0]!.x + dir * s;
    let i = 1;
    while (i < line.length - 1 && (line[i]!.x - x) * dir < 0) i++;
    const a = line[i - 1]!, b = line[i]!, t = b.x === a.x ? 0 : (x - a.x) / (b.x - a.x), z = a.z + (b.z - a.z) * t;
    const g = walkerTop(x, z), d = g === null ? Infinity : Math.abs(g - z);
    worst = Math.max(worst, d); if (d > 0.3) count++;
  };
  for (let s = 0; s < len; s += step) at(s);
  at(len);
  return { count, worst };
}
const connector: P[] = [{ x: 0, y: 0, z: 0 }, { x: 2, y: 0, z: 0 }, { x: 8, y: 0, z: TOP }, { x: 10, y: 0, z: TOP }];

describe.each([["forward", connector], ["reverse", [...connector].reverse()]] as const)("generated stair, %s", (_, input) => {
  const out = floorSnapPath(input, walkerAt, true, nearestAt);
  it("the analytic snap leaves the guide under the drawn stair (the 0.3 m rule fails)", () => {
    expect(offGround(floorSnapPath(input, nearestAt)).count).toBeGreaterThan(0);
  });
  it("follows the walker's ground between the landings", () => {
    expect(offGround(out)).toMatchObject({ count: 0 });
    expect(offGround(floorSnapPath(input, walkerAt, false, nearestAt)).count).toBe(0);
    expect(offGround(out, 0.05).worst).toBeLessThan(0.02);
  });
  it("keeps both landing ends on their landing snap and every input vertex's plan position, in order", () => {
    expect(out[0]).toEqual({ ...input[0], z: nearestAt(input[0]!) });
    expect(out.at(-1)).toEqual({ ...input.at(-1), z: nearestAt(input.at(-1)!) });
    const kept = input.map(p => out.findIndex(q => q.x === p.x && q.y === p.y));
    expect(kept.every(i => i >= 0)).toBe(true);
    expect(kept).toEqual([...kept].sort((a, b) => a - b));
    expect(out.every(p => p.y === 0)).toBe(true);
    const dir = Math.sign(input.at(-1)!.x - input[0]!.x);
    for (let i = 1; i < out.length; i++) expect((out[i]!.x - out[i - 1]!.x) * dir).toBeGreaterThan(0);
  });
  it("never reaches the storey above", () => {
    expect(Math.max(...out.map(p => p.z))).toBeLessThanOrEqual(TOP);
  });
});

describe("landing ends", () => {
  it("stay on the landing snap where the drawn stair already overhangs the landing point", () => {
    const start = { x: 1.6, y: 0, z: 0 };
    expect(walkerAt(start)).toBeGreaterThan(0);
    const out = floorSnapPath([start, { x: 8, y: 0, z: TOP }], walkerAt, true, nearestAt);
    expect(out[0]).toEqual({ x: 1.6, y: 0, z: 0 });
    expect(out[1]!.z).toBeGreaterThan(0);
  });
  it("without endAt every vertex uses floorAt, as before", () => {
    expect(floorSnapPath(connector, walkerAt, true)).toEqual(floorSnapPath(connector, walkerAt, true, walkerAt));
    expect(floorSnapPath(connector, nearestAt)).toEqual(floorSnapPath(connector, nearestAt, false, nearestAt));
  });
});
