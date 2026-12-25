// #2410: on a flight wider than 2.2 m the generic stair guards stood on the treads and stopped the walker at nothing.
// The scene is the one the explorer walks (station scene, stairwell cut, runtime greybox and connectors), the walker is
// explorer.ts stepWalk as fare-replay-audit.ts replays it.
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import * as THREE from "three";
import { afterAll, beforeAll, expect, it } from "vitest";
import { WALKER_BODY, WALKER_SPEED, type StationScene } from "@gteki/scene-api";
import { makeGreybox } from "../../../packages/godot/src/navmesh-greybox.ts";
import { loadShinjukuBundle } from "../data/bundle.ts";
import plan from "../data/plan.json" with { type: "json" };
import { assembleScene } from "../gteki/scene.ts";
import { prepareLayout } from "../scene/build-cache.ts";
import { RUN_WALL_OFFSET, type Plan, type Run } from "../scene/layout.ts";
import { ExplorerReplay } from "./fare-replay-audit.ts";
import { withCanvasStub } from "./helpers/scene-digest.ts";

let station: StationScene, walker: ExplorerReplay, wide: Run[];

beforeAll(() => {
  const { bundle } = loadShinjukuBundle();
  const layoutBakeText = gunzipSync(readFileSync(new URL("../data/layout-baked.bin", import.meta.url))).toString("utf8");
  wide = prepareLayout(bundle, plan as unknown as Plan, { reuse: true, layoutBakeText }).layout.runs.filter((r) => r.mode === "stairs" && r.width > 2.2);
  station = withCanvasStub(() => assembleScene({ THREE, bundle, quality: "low" } as never, undefined, undefined, { layoutBakeText }));
  station.root.updateMatrixWorld(true);
  const live = makeGreybox(bundle, station, false);
  live.grey.root.updateMatrixWorld(true);
  walker = new ExplorerReplay({
    ...station, walkable: [...live.targets.ground, ...live.grey.walkable],
    colliders: [...live.targets.collider, ...live.grey.colliders], cameraBlockers: [], walls: live.walls,
  });
}, 60_000);
afterAll(() => station?.dispose());

/** Reach across the flight and the largest step down on the way; treads are never more than `stepUpM` apart, so more is a fall.
 * Push the walker from the centre line, `along` metres up the flight, to one side for four seconds, `turn` radians down the flight from straight across. */
function push(r: Run, along: number, side: 1 | -1, turn = 0, speed: number = WALKER_SPEED.walkMps) {
  const dx = r.b.x - r.a.x, dy = r.b.y - r.a.y, length = Math.hypot(dx, dy), out = { x: -dy * side / length, y: dx * side / length };
  const dir = { x: out.x * Math.cos(turn) - dx / length * Math.sin(turn), y: out.y * Math.cos(turn) - dy / length * Math.sin(turn) };
  const at = { x: r.a.x + dx * along / length, y: r.a.y + dy * along / length, z: r.a.z + (r.b.z - r.a.z) * along / length };
  const start = walker.ground(at);
  expect(start, `${r.edgeId} has a tread at ${along.toFixed(2)} m`).not.toBeNull();
  let p = { ...at, z: start! }, support = start!, drop = 0;
  const across = () => (p.x - r.a.x) * out.x + (p.y - r.a.y) * out.y;
  for (let i = 0; i < 240; i++) {
    const next = walker.step(p, dir, speed, 1 / 60);
    if (next === p) break;
    p = next;
    drop = Math.max(drop, support - walker.support!);
    support = walker.support!;
  }
  return { across: across(), drop };
}

it("lets the walker reach the surveyed edge of exit 2's 3.4 m flight on both sides", () => {
  const r = wide.find((q) => q.edgeId.startsWith("e:44fd62"))!;
  expect(r.width).toBe(3.4);
  const length = Math.hypot(r.b.x - r.a.x, r.b.y - r.a.y);
  for (const side of [1, -1] as const) {
    const reach = push(r, length / 2, side).across, edge = r.width / 2 + RUN_WALL_OFFSET - WALKER_BODY.radiusM;
    expect(Math.abs(reach - edge), `side ${side}: ${reach.toFixed(3)} m of ${edge.toFixed(3)} m`).toBeLessThanOrEqual(0.05);
  }
});

it("never lets a walker pushed sideways leave a wide flight at a drop", () => {
  expect(wide).toHaveLength(21);
  const fallen: string[] = [];
  for (const r of wide) {
    const length = Math.hypot(r.b.x - r.a.x, r.b.y - r.a.y);
    for (const along of [0.3, length / 2, length - 0.3]) for (const side of [1, -1] as const) {
      const { across, drop } = push(r, along, side);
      if (drop > WALKER_BODY.stepUpM) fallen.push(`${r.edgeId} at ${along.toFixed(2)} m, side ${side}: ${drop.toFixed(2)} m down, ${across.toFixed(2)} m out`);
    }
  }
  expect(fallen).toEqual([]);
}, 30_000);

// With the guards gone and nothing in their place, this run went through the open side of exit 2's last flight, 0.56 m down.
it("never lets a walker running diagonally down a wide flight leave it at a drop", () => {
  const fallen = wide.flatMap((r) => [0.55, 0.65, 0.75].flatMap((f) => ([1, -1] as const).flatMap((side) => {
    const { drop } = push(r, f * Math.hypot(r.b.x - r.a.x, r.b.y - r.a.y), side, 55 * Math.PI / 180, WALKER_SPEED.runMps);
    return drop > WALKER_BODY.stepUpM ? [`${r.edgeId} from ${f} of its length, side ${side}: ${drop.toFixed(2)} m down`] : [];
  })));
  expect(fallen).toEqual([]);
}, 30_000);
