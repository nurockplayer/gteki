// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import * as THREE from "three";
import { expect, it } from "vitest";
import { newStance, northLinkCount, northLinkPeople, planWalk } from "./north-link-people.ts";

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
    expect(cast.mesh.skeleton.boneMatrices!.every(Number.isFinite)).toBe(true);
    expect(cast.mesh.skeleton.boneMatrices!.some(x => Math.abs(x) > 1)).toBe(true);
  } finally {
    cast.dispose();
  }
  expect(cast.mesh.skeleton.boneTexture).toBeNull();
});
