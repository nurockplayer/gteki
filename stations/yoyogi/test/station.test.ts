// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { parseStationFiles, validateBundle } from "../../../packages/schema/src/index.ts";
import { WALKER_BODY, type SceneContext } from "../../../packages/scene-api/src/index.ts";
import { headlessThree, newShimUsage } from "../../../packages/godot/src/headless-dom.ts";
import { bodyBlock, hitNormal, type CastFn } from "../../../apps/web/src/explorer/bodyCollision.ts";
import { castAll, explorerTargets } from "../../../apps/web/src/explorer/raycast.ts";
import { acceptGround, DEFAULT_GROUND } from "../../../apps/web/src/explorer/walker.ts";

const T = headlessThree(newShimUsage());
const at = (x: number, y: number, z: number) => new T.Vector3(x, y, z).applyAxisAngle(new T.Vector3(0, 1, 0), Math.PI / 4);
const json = (file: string) => JSON.parse(readFileSync(new URL("../gteki/" + file + ".json", import.meta.url), "utf8"));

describe("Yoyogi west exit", () => {
  it.each(["low", "high"] as const)("walks from track 2 to the crossing and back to track 1 (%s)", async quality => {
    const parsed = parseStationFiles(json("station"), json("graph"), json("pois"));
    expect(parsed.ok, JSON.stringify(parsed.issues)).toBe(true);
    const bundle = parsed.bundle!;
    expect(validateBundle(bundle).filter(i => i.level === "error")).toEqual([]);
    expect(bundle.edges.every(e => e.verification === "geometry_only" && !e.accessEvidence)).toBe(true);
    const door = (n: number) => {
      const p = bundle.nodes.find(node => node.id === "platform-" + n)!.position;
      return new T.Vector3(p.x, p.z!, -p.y);
    };
    expect(door(2).distanceTo(at(5.1, 4, -10))).toBeLessThan(0.01);
    expect(door(1).distanceTo(at(-5.1, 4, -10))).toBeLessThan(0.01);
    const context = new Proxy({}, { get: () => () => ({ width: 0, addColorStop() {} }) });
    vi.stubGlobal("document", { createElement: () => ({ getContext: () => context }) });
    const { buildScene, openingPose } = await import("../gteki/scene.ts");
    expect(openingPose.position).toEqual(bundle.nodes.find(n => n.id === "platform-2")!.position);
    const scene = await buildScene({ THREE: T, bundle, quality } as SceneContext);
    try {
      const toSign = at(8, 6.68, -5.1).sub(door(2));
      const bearing = Math.round(Math.atan2(toSign.x, -toSign.z) * 180 / Math.PI);
      for (const heading of [openingPose.desktop.heading, openingPose.phone.heading,
        scene.spawnPoints?.[0]?.headingDeg, bundle.spawnHeadings?.["platform-2"]])
        expect(heading).toBe(bearing);
      const { ground, collider } = explorerTargets(scene.walkable, scene.colliders!, scene.cameraBlockers);
      const ray = new T.Raycaster(), down = new T.Vector3(0, -1, 0);
      const cast: CastFn = (p, dir, far) => {
        ray.set(p, dir); ray.far = far;
        const hit = castAll(ray, collider)[0];
        return hit ? { distance: hit.distance, normal: hitNormal(hit, dir) } : null;
      };
      function walk(start: typeof down, end: typeof down) {
        const p = start.clone(), count = Math.ceil(p.distanceTo(end) / 0.06);
        for (let i = 1; i <= count; ++i) {
          const next = start.clone().lerp(end, i / count).setY(p.y);
          if (bodyBlock(p, next, cast, WALKER_BODY.radiusM)) return { blocked: true, p };
          ray.set(next, down); ray.ray.origin.y += DEFAULT_GROUND.stepUp + 0.05;
          ray.far = DEFAULT_GROUND.stepUp + DEFAULT_GROUND.stepDown + 0.1;
          const y = castAll(ray, ground)[0]?.point.y ?? null;
          if (!acceptGround(p.y, y)) throw Error("Lost floor at " + next.toArray());
          p.copy(next).setY(y!);
        }
        return { blocked: false, p };
      }
      const stair = (x: number) => [at(x, 4, -10), at(x, 4, -4.8), at(x, 1.92, -0.15), at(x, 0, 4.2), at(x, 0, 8.5)];
      let p = door(2);
      for (const end of [...stair(8), at(-27, 0, 8.5), ...stair(-8).reverse(), door(1)]) {
        const result = walk(p, end);
        expect(result.blocked, "stopped at " + result.p.toArray()).toBe(false);
        expect(result.p.distanceTo(end)).toBeLessThan(0.03);
        p = result.p;
      }
      for (const side of [-1, 1])
        expect(walk(door(side === 1 ? 2 : 1), at(side * 3.6, 4, -10)).blocked).toBe(true);
      expect(walk(at(0, 0, 8.5), at(0, 0, 4)).blocked).toBe(true);
      expect(walk(at(-12, 0, 9.115), at(-16, 0, 9.115)).blocked).toBe(true);
    } finally {
      scene.dispose();
      vi.unstubAllGlobals();
    }
  });
});
