import * as THREE from "three";
import { expect, it } from "vitest";
import type { SceneContext, StationScene } from "./index.ts";
import { mountRailChunks, type RailBuilder, type RailLane } from "./rail-registry.ts";

const at = (x: number) => new THREE.Vector3(x, 0, 0);
const settle = () => new Promise(resolve => setTimeout(resolve));

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(r => { resolve = r; });
  return { promise, resolve };
}

const chunk: RailBuilder = () => ({ root: new THREE.Group(), walkable: [], dispose() {} });

function base(railLoadingAt?: (position: THREE.Vector3) => Promise<void> | undefined): StationScene {
  return { root: new THREE.Group(), walkable: [], colliders: [], dispose() {}, railLoadingAt } as unknown as StationScene;
}

function entry(load: () => Promise<RailBuilder>, anchors = [new THREE.Vector3()]) {
  return { anchors, lane: {} as RailLane, load };
}

it("waits for an inner layer's pending piece", async () => {
  const inner = deferred<void>();
  const scene = mountRailChunks({} as unknown as SceneContext, base(() => inner.promise), [], 10);
  let settled = false;
  const done = scene.railLoadingAt!(at(0))!.then(() => { settled = true; });
  await settle();
  expect(settled).toBe(false);
  inner.resolve();
  await done;
  expect(settled).toBe(true);
});

it("waits for both layers whichever finishes first", async () => {
  for (const innerFirst of [true, false]) {
    const inner = deferred<void>();
    const outerLoad = deferred<RailBuilder>();
    const scene = mountRailChunks({} as unknown as SceneContext, base(() => inner.promise), [entry(() => outerLoad.promise)], 10);
    scene.approach!(at(0));
    let settled = false;
    const done = scene.railLoadingAt!(at(0))!.then(() => { settled = true; });
    if (innerFirst) {
      inner.resolve();
      await settle();
      expect(settled).toBe(false);
      outerLoad.resolve(chunk);
    } else {
      outerLoad.resolve(chunk);
      await settle();
      expect(settled).toBe(false);
      inner.resolve();
    }
    await done;
    expect(settled).toBe(true);
  }
});

it("returns undefined when neither layer is loading", () => {
  const scene = mountRailChunks({} as unknown as SceneContext, base(), [], 10);
  expect(scene.railLoadingAt!(at(0))).toBeUndefined();
});

it("ignores pieces loading away from the position in either layer", async () => {
  const inner = deferred<void>();
  const outerLoad = deferred<RailBuilder>();
  const scene = mountRailChunks(
    {} as unknown as SceneContext,
    base(position => position.x >= 50 ? inner.promise : undefined),
    [entry(() => outerLoad.promise, [at(100)])],
    10,
  );
  scene.approach!(at(100));
  expect(scene.railLoadingAt!(at(0))).toBeUndefined();
  inner.resolve();
  outerLoad.resolve(chunk);
  await settle();
});
