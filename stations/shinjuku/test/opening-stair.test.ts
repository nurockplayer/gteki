// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import * as THREE from "three";
import { WALKER_BODY, type SceneContext, type WallSegment } from "@gteki/scene-api";
import { expect, it } from "vitest";
import { prepareRayTrees } from "../../../apps/web/src/explorer/meshBvh.ts";
import { castTargets } from "../../../apps/web/src/explorer/raycast.ts";
import { acceptGround } from "../../../apps/web/src/explorer/walker.ts";
import { loadShinjukuBundle } from "../data/bundle.ts";
import { assembleScene, previewBundle, releaseShinjukuCaches } from "../gteki/scene.ts";
import { attachDepatoPreview } from "../scene/depato.ts";
import type { XYZ } from "../scene/layout.ts";
import { ExplorerReplay } from "./fare-replay-audit.ts";
import { withCanvasStub } from "./helpers/scene-digest.ts";

const spawn = { x: -59.90, y: 211.96, z: 0 };
const descent = [150, 165, 174, 180, 195];
const sweep = Array.from({ length: 24 }, (_, i) => i * 15);

function crossesWall(from: XYZ, to: XYZ, { a, b, zMin, zMax }: WallSegment) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const side = (p: XYZ) => dx * (p.y - a.y) - dy * (p.x - a.x);
  const before = side(from), after = side(to);
  if (before * after >= 0) return false;
  const t = before / (before - after);
  const z = from.z + t * (to.z - from.z);
  if (zMin > z + WALKER_BODY.bodyTopM || zMax < z + WALKER_BODY.bodyBottomM) return false;
  const along = (from.x + t * (to.x - from.x) - a.x) * dx + (from.y + t * (to.y - from.y) - a.y) * dy;
  return along > 0 && along < dx * dx + dy * dy;
}

it.each([false, true])("keeps the Exit 1 stair walkable with previewNext=%s", { timeout: 60_000 }, async (previewNext) => {
  const { bundle } = loadShinjukuBundle();
  const ctx = {
    THREE, baseBundle: bundle, bundle: previewNext ? await previewBundle(bundle) : bundle,
    previewNext, quality: "low", enuToRenderer: ({ x, y, z }: XYZ) => [x, z, -y],
  } as SceneContext;
  const layoutBakeText = gunzipSync(readFileSync(new URL("../data/layout-baked.bin", import.meta.url))).toString("utf8");
  const base = withCanvasStub(() => assembleScene(ctx, undefined, undefined, { layoutBakeText }));
  const scene = previewNext ? attachDepatoPreview(ctx, base) : base;
  try {
    scene.root.updateMatrixWorld(true);
    prepareRayTrees(castTargets([...scene.walkable, ...(scene.colliders ?? [])]));
    const replay = new ExplorerReplay(scene);
    const results = [...sweep, 174].sort((a, b) => a - b).map(heading => {
      const angle = heading * Math.PI / 180;
      const dir = { x: Math.sin(angle), y: Math.cos(angle) };
      let pos = spawn, metres = 0, still = 0;
      let wall: WallSegment | undefined;
      replay.support = spawn.z;
      for (let frame = 0; frame < 3600 && still < 30; frame++) {
        const next = replay.step(pos, dir, 1.45, 1 / 30);
        const moved = Math.hypot(next.x - pos.x, next.y - pos.y);
        if (moved > 1e-7) wall ??= scene.walls?.find(w => crossesWall(pos, next, w));
        metres += moved;
        still = moved < 1e-7 ? still + 1 : 0;
        pos = next;
      }
      return { heading, metres, pos, wall, floor: replay.ground(pos) };
    });
    console.log(JSON.stringify({ previewNext, bearings: results.map(({ heading, metres, pos }) => [heading, +metres.toFixed(2), +pos.z.toFixed(2)]) }));
    const down = results.filter(({ heading }) => descent.includes(heading));
    for (const { heading, pos } of down) expect.soft(pos.z, `${heading}° B1 height`).toBeLessThanOrEqual(-7.0);
    expect(results.find(({ heading }) => heading === 174)!.metres).toBeGreaterThanOrEqual(60);
    for (const { heading, pos, wall, floor } of results) {
      expect.soft(acceptGround(pos.z, floor), `${heading}° floor at ${JSON.stringify(pos)}`).toBe(true);
      expect.soft(wall, `${heading}° walked through a wall`).toBeUndefined();
    }
  } finally {
    scene.dispose();
    releaseShinjukuCaches();
  }
});
