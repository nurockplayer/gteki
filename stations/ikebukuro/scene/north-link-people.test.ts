// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import * as THREE from "three";
import { expect, it } from "vitest";
import { newStance, northLinkCount, northLinkPeople, planWalk, poser } from "./north-link-people.ts";

/** What the renderer calls before each pass that draws the cast. */
const draw = (mesh: THREE.SkinnedMesh) => mesh.onBeforeRender(null as never, null as never, null as never, null as never, null as never, null as never);

it("keeps the full morning cast inside the passage and clear of each other through a lap", () => {
  expect([northLinkCount("morning"), northLinkCount("midday"), northLinkCount("evening")]).toEqual([10, 8, 6]);
  const paths = Array.from({ length: northLinkCount("morning") }, (_, i) => planWalk(i));
  const people = paths.map(newStance);
  let clearance = Infinity, nearestWall = Infinity, end = Infinity;
  for (let frame = 0; frame <= 64 * 30; frame++) {
    paths.forEach((sample, i) => {
      const person = people[i]!;
      sample(frame / 30, person);
      nearestWall = Math.min(nearestWall, person.t + 3.46, 3.47 - person.t);
      end = Math.min(end, person.s, 28.38 - person.s);
      for (let j = 0; j < i; j++) {
        const other = people[j]!;
        clearance = Math.min(clearance, Math.hypot(person.s - other.s, person.t - other.t));
      }
    });
  }
  expect(nearestWall).toBeGreaterThan(.6);
  expect(end).toBeGreaterThan(.5);
  expect(clearance).toBeGreaterThan(.55);
});

it("writes a finite pose in the same B1 frame and releases its shared skin", () => {
  const cast = northLinkPeople(THREE, "morning");
  const position = new THREE.Vector3(), direction = new THREE.Vector3();
  try {
    for (const person of cast.dressing) {
      expect(person.sample(7, position, direction)).toBe(true);
      expect(position.y).toBe(27.91);
      expect(direction.length()).toBeCloseTo(1);
      person.wear(7, 1);
      person.wear(8, 0);
    }
    draw(cast.mesh);
    expect(cast.mesh.skeleton.boneMatrices!.every(Number.isFinite)).toBe(true);
    expect(cast.mesh.skeleton.boneMatrices!.some(x => Math.abs(x) > 1)).toBe(true);
  } finally {
    cast.dispose();
  }
  expect(cast.mesh.skeleton.boneTexture).toBeNull();
});

it("poses the cast once per drawn time, exactly as the poser does at the last time each was shown", () => {
  const cast = northLinkPeople(THREE, "morning"), { mesh, dressing } = cast, { skeleton } = mesh, texture = skeleton.boneTexture!;
  const { mood, mien, knack } = (mesh.material as THREE.ShaderMaterial).uniforms as { mood: { value: THREE.Vector4[] }; mien: { value: THREE.Vector4[] }; knack: { value: Float32Array } };
  const size = skeleton.bones.length / dressing.length * 16, poses = dressing.map((_, i) => poser(THREE, i));
  const bones = new Float32Array(skeleton.boneMatrices!.length), moods = mood.value.map(() => new THREE.Vector4(0, 0, 0, 0)), miens = mien.value.map(() => new THREE.Vector4(0, 0, 0, 0)), knacks = new Float32Array(knack.value.length);
  const wear = (time: number, shown: number) => dressing.forEach(person => person.wear(time, shown));
  const fades = () => mood.value.slice(0, dressing.length).map(m => m.w);
  const expectPose = (time: (i: number) => number, shown: (i: number) => number) => {
    poses.forEach((pose, i) => { pose(time(i), bones, i * size, moods[i]!, miens[i]!, knacks); moods[i]!.w = shown(i); });
    expect(bones.every(Number.isFinite)).toBe(true);
    expect(skeleton.boneMatrices).toEqual(bones);
    expect(mood.value.map(m => m.toArray())).toEqual(moods.map(m => m.toArray()));
    expect(mien.value.map(m => m.toArray())).toEqual(miens.map(m => m.toArray()));
    expect(knack.value).toEqual(knacks);
  };
  try {
    // Drawn before anyone is dressed: nothing to pose.
    let version = texture.version;
    draw(mesh);
    expect(texture.version).toBe(version);

    // Many steps, each hiding then dressing as the crowd does. Only the fade is written.
    for (let step = 0; step <= 600; step++) { wear(step / 60, 0); wear(step / 60, .5); }
    expect(texture.version).toBe(version);
    expect(skeleton.boneMatrices!.every(x => x === 0)).toBe(true);
    expect(fades()).toEqual(dressing.map(() => .5));

    // The first pass poses them at the latest step; the depth pass finds them posed.
    draw(mesh);
    expect(texture.version).toBeGreaterThan(version);
    version = texture.version;
    expectPose(() => 10, () => .5);
    draw(mesh);
    expect(texture.version).toBe(version);
    expectPose(() => 10, () => .5);

    // Gone and back at the same time, with and without a draw between.
    wear(10, 0); draw(mesh);
    expect(fades()).toEqual(dressing.map(() => 0));
    wear(10, 1); wear(10, 0); wear(10, 1); draw(mesh);
    expect(texture.version).toBe(version);
    expectPose(() => 10, () => 1);

    // Hidden while time passes, then back later: except the first, last shown at 40 and hidden since.
    wear(30, 0); draw(mesh);
    expect(texture.version).toBe(version);
    dressing.forEach((person, i) => { person.wear(40, 1); person.wear(41, 0); if (i) person.wear(41, .75); });
    expect(texture.version).toBe(version);
    draw(mesh);
    expect(texture.version).toBeGreaterThan(version);
    expectPose(i => i ? 41 : 40, i => i ? .75 : 0);
  } finally {
    cast.dispose();
  }
});
