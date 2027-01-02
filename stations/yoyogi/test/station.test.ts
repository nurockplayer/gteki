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
      checkStops(scene, openingPose.position);
    } finally {
      scene.dispose();
      vi.unstubAllGlobals();
    }
  });
});

function checkStops(scene: Awaited<ReturnType<typeof import("../gteki/scene.ts").buildScene>>, landing: { x: number; y: number; z: number }) {
  const { boardingAt, waitingAt, alight } = scene.yoyogi;
  const enu = (x: number, z: number, height = 4) => {
    const p = at(x, height, z);
    return { x: p.x, y: -p.z, z: p.y };
  };
  const initial = boardingAt(landing);
  expect(initial).toMatchObject({ platform: 2, door: 5 });
  expect(waitingAt(landing)).toBeNull();
  const services = new Set<symbol>();
  for (let time = 0; time <= 74; time += 0.25) {
    scene.update!(time ? 0.25 : 0, time);
    scene.root.updateMatrixWorld(true);
    for (const platform of [1, 2] as const) {
      const s = platform === 2 ? 1 : -1, phase = (time + (platform === 2 ? 0 : 46)) % 60;
      const train = scene.root.getObjectByName("JY18 · " + platform)!;
      const stop = platform === 2 ? 11.7 : -46.1;
      const travel = s * (train.position.z - stop);
      if (phase > 32 && phase < 44) expect(travel).toBeGreaterThan(0);
      if (phase > 46 && phase < 58) expect(travel).toBeLessThan(0);
      if (phase > 44 && phase < 46) expect(train.visible).toBe(false);
      const here = enu(5.1 * s, -10);
      if (phase > 30) {
        expect(boardingAt(here)).toBeNull();
        expect(waitingAt(here)).toEqual({ platform, door: platform === 2 ? 5 : 8 });
      } else {
        expect(waitingAt(here)).toBeNull();
      }
      if (![0, 30, 30.75, 32, 45, 59.25].includes(phase)) continue;
      // Cast across the actual gates and coach at shin height, excluding invisible safety volumes.
      const meshes: InstanceType<typeof T.Mesh>[] = [];
      scene.root.traverseVisible(o => { if (o instanceof T.Mesh) meshes.push(o); });
      function across(z: number) {
        const ray = new T.Raycaster(at(5.1 * s, 4.3, z), at(-s, 0, 0), 0, 4.6);
        return ray.intersectObjects(meshes, false).map(hit => hit.distance);
      }
      if (phase > 30) {
        const hits = across(-10 + (phase === 30.75 || phase === 59.25 ? 0.5 : 0.1));
        expect(hits.some(d => d < 1.1)).toBe(true);
        expect(hits.some(d => d > 1.2 && d < 1.5)).toBe(phase !== 45);
        for (const p of [enu(5.1 * s, -7.6), enu(3.9 * s, -10), enu(7 * s, -10), enu(5.1 * s, -10, 0), enu(5.1 * s, 14)])
          expect(waitingAt(p)).toBeNull();
        continue;
      }
      expect(travel).toBeCloseTo(0);
      const service = boardingAt(here)!.service;
      if (phase === 0) {
        expect(services.has(service)).toBe(false);
        services.add(service);
      }
      for (let i = 0; i < 12; i++) {
        const z = 9.2 - i * 4.8;
        expect(boardingAt(enu(5.1 * s, z))).toEqual({ platform, door: s > 0 ? i + 1 : 12 - i, service });
        for (const dz of [-0.6, 0.6]) {
          const hits = across(z + dz);
          expect(hits[0]).toBeGreaterThan(3.8); // clear near pair, locked opposite side
          expect(hits[0]).toBeLessThan(4.5);
        }
      }
      for (const p of [enu(5.1 * s, -7.6), enu(3.9 * s, -10), enu(7 * s, -10), enu(5.1 * s, -10, 0), enu(5.1 * s, 14)])
        expect(boardingAt(p)).toBeNull();
    }
  }
  expect(services.size).toBe(4);
  scene.update!(26, 100);
  expect(boardingAt(landing)).toBeNull();
  expect(waitingAt(landing)).toEqual({ platform: 2, door: 5 });
  alight();
  scene.update!(1, 101);
  expect(boardingAt(landing)).toMatchObject({ platform: 2, door: 5 });
  expect(waitingAt(landing)).toBeNull();
  expect(services.has(boardingAt(landing)!.service)).toBe(false);
  expect(scene.root.getObjectByName("JY18 · 2")!.position.z).toBeCloseTo(11.7);
}
