// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
// #2164: the Exit 1 landing fix may change only the walls it names. Build the station's walls as assembleScene
// listed them before the fix (from buildStation's own layout) and diff them against the real scene's walls.
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import * as THREE from "three";
import { WALKER_BODY, type SceneContext, type WallSegment } from "@gteki/scene-api";
import { expect, it } from "vitest";
import { loadShinjukuBundle } from "../data/bundle.ts";
import plan from "../data/plan.json" with { type: "json" };
import { assembleScene, planBundle, releaseShinjukuCaches } from "../gteki/scene.ts";
import { buildStation } from "../scene/build.ts";
import { railingWalls, RUN_WALL_OFFSET, type Plan, type Run, type WallSeg, type XY } from "../scene/layout.ts";
import { withCanvasStub } from "./helpers/scene-digest.ts";

// Exit 1 flights from street to B1, as openingStairCollision names them.
const FLIGHTS = [
  "e:b503c7d9461a4f239a60bbd4011022e9",
  "e:cebac08a8d8b4de2a187fa543e1ccb5c",
  "e:03bd24ff9bc0412b92016f57625f0ba5",
];

// assembleScene's WallSeg -> WallSegment band, which #2164 does not touch.
const band = (w: WallSeg) => ({
  a: w.a, b: w.b,
  zMin: w.bodyMin !== undefined ? Math.max(w.zMin, w.bodyMin + WALKER_BODY.bodyTopM) : w.zMin,
  zMax: w.bodyMax !== undefined ? Math.min(w.zMax, w.bodyMax + WALKER_BODY.bodyBottomM) : w.zMax,
});
// Half width of the shaft sleeve across a landing mouth, as openingStairCollision tests it (1.3 m flight + shaft finish).
const MOUTH_HALF_WIDTH = 1.41;
const key = (w: { a: XY; b: XY; zMin: number; zMax: number }) => JSON.stringify([w.a.x, w.a.y, w.b.x, w.b.y, w.zMin, w.zMax]);
const sameFootprint = (p: { a: XY; b: XY; zMin: number }, q: { a: XY; b: XY; zMin: number }) =>
  p.a.x === q.a.x && p.a.y === q.a.y && p.b.x === q.b.x && p.b.y === q.b.y && p.zMin === q.zMin;

/** Offsets of `p` from `origin` along `run`'s axis and across it (left positive). */
function frame(run: Run, origin: XY, p: XY) {
  const dx = run.b.x - run.a.x, dy = run.b.y - run.a.y, length = Math.hypot(dx, dy);
  const x = p.x - origin.x, y = p.y - origin.y;
  return { along: (x * dx + y * dy) / length, across: (dx * y - dy * x) / length, length };
}

it("opens only the Exit 1 landing walls and leaves every other wall identical", { timeout: 120_000 }, () => {
  const { bundle } = loadShinjukuBundle();
  const ctx = { THREE, baseBundle: bundle, bundle, previewNext: false, quality: "low", enuToRenderer: ({ x, y, z }: { x: number; y: number; z: number }) => [x, z, -y] } as SceneContext;
  const layoutBakeText = gunzipSync(readFileSync(new URL("../data/layout-baked.bin", import.meta.url))).toString("utf8");

  // Before: the station as assembleScene built it (same buildStation options) and its pre-#2164 wall list.
  const built = withCanvasStub(() => buildStation(planBundle(bundle), plan as unknown as Plan, {
    layoutBakeText, quality: "low", previewNext: false, reuseLayout: true, verifyRestrictedInput: true, sceneQuery: false,
  }));
  const { layout } = built;
  const levelRaw = layout.levels.flatMap((lv) => lv.walls);
  const before = [...levelRaw, ...layout.runWalls, ...railingWalls(layout), ...built.propWalls];
  built.dispose();
  // After: the real scene.
  const scene = withCanvasStub(() => assembleScene(ctx, undefined, undefined, { layoutBakeText }));
  const after = scene.walls!;
  scene.dispose();
  releaseShinjukuCaches();

  // Multiset diff on exact endpoints and heights.
  const pool = new Map<string, WallSegment[]>();
  for (const w of after) pool.set(key(w), [...pool.get(key(w)) ?? [], w]);
  const removed = before.filter((w) => {
    const hit = pool.get(key(band(w)));
    return !hit?.length || (hit.pop(), false);
  });
  const added = [...pool.values()].flat();

  const flights = FLIGHTS.map((id) => layout.runs.find((r) => r.edgeId === id)!);
  expect(flights.every(Boolean)).toBe(true);
  const joins = [0, 1].map((i) => ({ upper: flights[i]!, lower: flights[i + 1]! }));
  const middle = flights[1]!, b1 = flights[2]!.a.z;

  // 3. B1 partitions under the middle flight: same footprint and floor, only a lower top.
  const capped = removed.flatMap((r) => {
    const i = added.findIndex((a) => sameFootprint(a, band(r)) && a.zMax < band(r).zMax);
    if (i < 0) return [];
    const [a] = added.splice(i, 1);
    return [{ r, a: a! }];
  });
  expect(capped.length).toBeGreaterThan(0);
  for (const { r } of capped) {
    expect(r.kind).toBe("wall");
    expect(r.finish).toBeUndefined();
    expect(r.zMin).toBe(b1);
    for (const p of [r.a, r.b]) {
      const { along, across, length } = frame(middle, middle.a, p);
      expect(along).toBeGreaterThanOrEqual(0);
      expect(along).toBeLessThanOrEqual(length);
      expect(Math.abs(across)).toBeLessThanOrEqual(middle.width / 2 + RUN_WALL_OFFSET + 1e-9);
    }
  }
  const mouth = removed.filter((r) => !capped.some((c) => c.r === r));

  // 1. Exactly 12 removed panels, each a shaft-finish panel on a landing-mouth line at landing height.
  expect(mouth).toHaveLength(12);
  for (const w of mouth) {
    expect(w.finish).toBe("shaft");
    const onMouth = joins.some(({ upper, lower }) => {
      const z = upper.a.z;
      if (w.zMin > z + WALKER_BODY.bodyTopM || w.zMax < z + WALKER_BODY.bodyBottomM) return false;
      // The mouth lines cross the landing (upper.a -> lower.b) at each flight join.
      const landing = { a: upper.a, b: lower.b } as Run;
      return [upper.a, lower.b].some((end) => [w.a, w.b].every((p) => {
        const { along, across } = frame(landing, end, p);
        return Math.abs(along) < 0.01 && Math.abs(across) < MOUTH_HALF_WIDTH;
      }));
    });
    expect(onMouth, `removed wall ${key(w)} is off the Exit 1 landing mouths`).toBe(true);
  }

  // 2. Exactly 4 added walls: both sides of both landings, at the flights' run-wall offset, blocking a walker there.
  expect(added).toHaveLength(4);
  const covered = new Set<string>();
  for (const w of added) {
    const match = joins.flatMap(({ upper, lower }, j) => [-1, 1].filter((side) => {
      const offset = (run: Run) => side * (run.width / 2 + RUN_WALL_OFFSET);
      const at = frame(upper, upper.a, w.a), bt = frame(lower, lower.b, w.b);
      return Math.abs(at.along) < 1e-6 && Math.abs(at.across - offset(upper)) < 1e-6 &&
        Math.abs(bt.along) < 1e-6 && Math.abs(bt.across - offset(lower)) < 1e-6 &&
        w.zMin <= upper.a.z + WALKER_BODY.bodyTopM && w.zMax >= upper.a.z + WALKER_BODY.bodyBottomM;
    }).map((side) => `${j}:${side}`));
    expect(match, `added wall ${key(w)} is not an Exit 1 landing sidewall`).toHaveLength(1);
    covered.add(match[0]!);
  }
  expect([...covered].sort()).toEqual(["0:-1", "0:1", "1:-1", "1:1"]);

  // 4. Everything else is byte-identical: the diff above left no other change.
  expect(after.length).toBe(before.length - mouth.length + 4);
});
