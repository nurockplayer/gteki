// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { afterEach, expect, it, vi } from "vitest";
import * as T from "three";
import { GLTFLoader, type GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import settings from "../../../assets/library/npc/crowd.json";
import { NpcLibrary, type NpcActor } from "./actor.ts";
import { createNpcCast } from "./runtime.ts";

afterEach(() => { vi.restoreAllMocks(); });

function scene(phone = false) {
  const jobs: { id: string; actor: NpcActor; deliver: () => Promise<void> }[] = [];
  vi.spyOn(NpcLibrary.prototype, "actor").mockImplementation((model, tier) => {
    const root = new T.Group();
    const actor = {
      root, tier, fade: { value: 1 }, stride: 1.25, pose: vi.fn(),
      dispose: vi.fn(() => { root.removeFromParent(); }),
    };
    return new Promise(resolve => jobs.push({ id: model.id, actor, deliver: async () => { resolve(actor); } }));
  });
  const site = { station: "ikebukuro", gates: new Set(["gate"]) };
  const cast = createNpcCast(site, "morning", phone, new T.MeshPhysicalMaterial());
  const hidden = new Set<number>();
  function tick(distances: number[], from = "a") {
    hidden.clear();
    distances.forEach((distance, i) => cast.consider(i, { id: "route", from, to: "b" }, distance ** 2,
      new T.Vector3(3, 28, distance), .4, 2.5, .75, .8));
    cast.finish(3, i => hidden.add(i));
  }
  return { cast, tick, jobs, hidden };
}

it("retains the proxy until a posed rig is ready and changes LOD without a missing frame", async () => {
  const { tick, jobs, cast, hidden } = scene();
  const { full, mobile } = settings.lod.desktop;
  tick([full - 1], "gate");
  const first = jobs[0]!;
  expect(first.actor.tier).toBe("full");
  expect(hidden.size).toBe(0);
  await first.deliver();
  expect(cast.group.children).toHaveLength(0);
  tick([full - 1]);
  expect(hidden.has(0)).toBe(true);
  expect(first.actor.pose).toHaveBeenCalledWith(2, 3, .75);
  expect(first.actor.root.position.y).toBe(28);
  expect(first.actor.fade.value).toBe(.8);
  tick([full + .4]);
  expect(jobs).toHaveLength(1);
  tick([full + 1]);
  const next = jobs[1]!;
  expect(next.id).toBe(first.id);
  expect(next.actor.tier).toBe("mobile");
  await next.deliver();
  expect(cast.group.children[0]).toBe(first.actor.root);
  tick([full + 1]);
  expect(first.actor.dispose).toHaveBeenCalledOnce();
  expect(cast.group.children[0]).toBe(next.actor.root);
  tick([mobile + 1]);
  expect(hidden.size).toBe(0);
  expect(next.actor.dispose).toHaveBeenCalledOnce();
  cast.dispose();
});

it("limits phone rigs to the closest visible people and drops late loads on exit", async () => {
  const { tick, jobs, cast, hidden } = scene(true);
  const n = settings.lod.phone.limit;
  const distances = Array.from({ length: n + 2 }, (_, i) => 4 - i / (n + 2));
  tick(distances);
  expect(jobs).toHaveLength(n);
  expect(jobs.every(job => job.actor.tier === "mobile")).toBe(true);
  await jobs[0]!.deliver();
  tick(distances);
  expect([...hidden]).toEqual([n + 1]);
  cast.dispose();
  for (const job of jobs.slice(1)) await job.deliver();
  expect(cast.group.children).toHaveLength(0);
  for (const { actor } of jobs) expect(actor.dispose).toHaveBeenCalledOnce();
});

it("keeps one warm material per source across departures but never shares a live fade", async () => {
  const source = new T.Group();
  source.add(new T.Mesh(new T.BufferGeometry(), new T.MeshStandardMaterial()));
  vi.spyOn(GLTFLoader.prototype, "loadAsync").mockImplementation(async file => ({
    scene: file === "body.glb" ? source : new T.Group(),
    animations: ["Walk", "Idle"].map(name => new T.AnimationClip(name, 1, [])),
    parser: { json: { asset: { extras: { scale: 1, stride: 1 } } } },
  } as unknown as GLTF));
  const library = new NpcLibrary(file => file);
  const file = { file: "body.glb" };
  const model = { id: "test", motion: "bank", full: file, mobile: file };
  const uniforms: { value: number }[] = [];
  const released = vi.fn();
  const dress = (mesh: T.Mesh, fade: { value: number }) => {
    uniforms.push(fade);
    mesh.material = new T.MeshStandardMaterial();
    mesh.material.addEventListener("dispose", released);
    mesh.userData.gteki_gtao_twin = new T.MeshNormalMaterial();
    mesh.userData.gteki_gtao_twin.addEventListener("dispose", released);
  };
  const make = async () => (await library.actor(model, "mobile", undefined, dress))!;
  const a = await make(), b = await make();
  a.dispose();
  expect(released).not.toHaveBeenCalled();
  const c = await make();
  b.fade.value = .3;
  c.fade.value = .7;
  b.pose(0, 0, 1);
  c.pose(0, 0, 1);
  expect(uniforms.map(u => u.value)).toEqual([.7, .3]);
  c.dispose();
  b.dispose();
  expect(released).toHaveBeenCalledTimes(2);
  library.dispose();
  expect(released).toHaveBeenCalledTimes(4);
});

it("keeps a backpack on the wearer's chest socket without engaging the hand grip", async () => {
  const body = new T.Group(), socket = new T.Object3D();
  socket.name = "npcBack";
  socket.position.set(0, 1.5, -.02);
  body.add(socket);
  vi.spyOn(GLTFLoader.prototype, "loadAsync").mockImplementation(async file => ({
    scene: file === "body.glb" ? body : new T.Group(),
    animations: ["Walk", "Idle"].map(name => new T.AnimationClip(name, 1, [])),
    parser: { json: { asset: { extras: { scale: 1, stride: 1, grip: "back" } } } },
  } as unknown as GLTF));
  const library = new NpcLibrary(file => file);
  const file = { file: "body.glb" };
  const model = { id: "test", motion: "bank", full: file, mobile: file };
  const actor = (await library.actor(model, "mobile", "backpack.glb"))!;
  const mount = actor.root.getObjectByName("npcBack")!;
  const bag = actor.root.getObjectByName("carry")!;
  expect(bag.parent).toBe(mount);
  mount.rotation.y = .2;
  actor.pose(.5, .5, 1);
  actor.root.updateMatrixWorld(true);
  expect(bag.matrixWorld.elements).toEqual(mount.matrixWorld.elements);
  actor.dispose();
  library.dispose();
});
