import * as THREE from "three";
import { expect, it, vi } from "vitest";
import { type Area, type AreaDrawing, mountAreas } from "./areas.ts";
import type { SceneContext, StationScene } from "./index.ts";

const at = (x: number) => new THREE.Vector3(x, 0, 0);
const settle = () => new Promise(resolve => setTimeout(resolve));

/** Everything drawn that the GPU would hold, counted until its dispose event. */
function drawing(live: Set<string>, visit: number, envMap: THREE.Texture): AreaDrawing {
  const track = <T extends THREE.EventDispatcher<{ dispose: object }>>(name: string, item: T): T => {
    live.add(`${visit}:${name}`);
    item.addEventListener("dispose", () => live.delete(`${visit}:${name}`));
    return item;
  };
  const texture = (name: string) => track(name, new THREE.Texture());
  const root = new THREE.Group();
  root.add(
    new THREE.Mesh(track("box", new THREE.BoxGeometry()), [
      new THREE.MeshStandardMaterial({ map: texture("map"), normalMap: texture("normal"), envMap }),
      new THREE.MeshBasicMaterial({ map: texture("second") }),
    ]),
    new THREE.Mesh(track("plane", new THREE.PlaneGeometry()), new THREE.ShaderMaterial({ uniforms: { sign: { value: texture("uniform") } } })),
    track("instances", new THREE.InstancedMesh(track("instanced", new THREE.BoxGeometry()), new THREE.MeshBasicMaterial(), 2)),
  );
  return { root };
}

function setup(draw: (visit: number) => Promise<AreaDrawing>, host: Partial<SceneContext> = {}, afterFirstStep = false) {
  const mountChunk = vi.fn();
  const envMap = new THREE.Texture();
  const base = { root: new THREE.Group(), walkable: [], generatedMeshEnvMap: envMap, dispose() {} } as unknown as StationScene;
  let visits = 0;
  const area: Area = {
    bounds: new THREE.Box3(new THREE.Vector3(0, -5, -5), new THREE.Vector3(10, 5, 5)),
    ground: async () => ({ walkable: [new THREE.Mesh()], colliders: [new THREE.Mesh()] }),
    draw: () => draw(visits++),
    ...(afterFirstStep ? { afterFirstStep: true as const } : {}),
  };
  const file = vi.fn(async () => area);
  const scene = mountAreas({ mountChunk, ...host } as unknown as SceneContext, base, [file]);
  return { scene, mountChunk, envMap, file };
}

it("releases every geometry and texture it drew in three enter and leave cycles, and mounts the collision once", async () => {
  const live = new Set<string>();
  const { scene, mountChunk, envMap } = setup(async visit => drawing(live, visit, envMap));
  const envReleased = vi.fn();
  envMap.addEventListener("dispose", envReleased);
  for (let cycle = 0; cycle < 3; cycle++) {
    scene.approach!(at(51));
    await settle();
    expect(live.size).toBe(0);
    scene.approach!(at(-39));
    await scene.railLoadingAt!(at(-39));
    expect(live.size).toBe(8);
    // Between the two distances the drawings stay.
    scene.approach!(at(-59));
    expect(scene.root.children).toHaveLength(1);
    scene.approach!(at(-61));
    expect([...live]).toEqual([]);
    expect(scene.root.children).toHaveLength(0);
  }
  expect(mountChunk).toHaveBeenCalledTimes(1);
  expect(envReleased).not.toHaveBeenCalled();
});

it("releases drawings that arrive after the walker has left", async () => {
  const live = new Set<string>();
  let arrive!: () => void;
  const { scene, envMap } = setup(visit => new Promise(resolve => { arrive = () => resolve(drawing(live, visit, envMap)); }));
  scene.approach!(at(0));
  await settle();
  scene.approach!(at(-61));
  arrive();
  await settle();
  expect([...live]).toEqual([]);
  expect(scene.root.children).toHaveLength(0);
});

it("stays out of a host's opening view, even inside the area, until the walker takes a step", async () => {
  const holdLift = vi.fn();
  const { scene, file, mountChunk } = setup(async visit => drawing(new Set(), visit, new THREE.Texture()), { holdLift }, true);
  for (let frame = 0; frame < 5; frame++) scene.approach!(at(5));
  await settle();
  expect(file).toHaveBeenCalled();
  expect(mountChunk).not.toHaveBeenCalled();
  expect(scene.root.children).toHaveLength(0);
  const openingHeld = holdLift.mock.calls.map(([piece]) => piece);
  expect(openingHeld.length).toBeGreaterThan(0);
  expect(openingHeld.every(piece => piece === openingHeld[0])).toBe(true);
  scene.approach!(at(6.5));
  await scene.railLoadingAt!(at(6.5));
  expect(mountChunk).toHaveBeenCalledTimes(1);
  expect(scene.root.children).toHaveLength(1);
  expect(new Set(holdLift.mock.calls.map(([piece]) => piece)).size).toBe(2);
});

it("holds the loading card for an area without afterFirstStep, as on main", async () => {
  const holdLift = vi.fn();
  const { scene, mountChunk } = setup(async visit => drawing(new Set(), visit, new THREE.Texture()), { holdLift });
  for (let frame = 0; frame < 5; frame++) scene.approach!(at(5));
  await settle();
  expect(mountChunk).toHaveBeenCalledTimes(1);
  expect(new Set(holdLift.mock.calls.map(([piece]) => piece)).size).toBe(2);
});
