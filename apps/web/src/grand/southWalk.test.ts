// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import * as THREE from "three";
import { expect, it, vi } from "vitest";
import { BODY } from "./nav.ts";
import { southWalk } from "./southWalk.ts";

vi.mock("./station.ts", () => ({ buildSouthHall: () => new THREE.Group() }));

it("keeps the public B1 rendered from the lower approach until the top of the first flight", () => {
  const walk = southWalk({ x: 0, y: 0, z: -5.4, floorId: "B1", zKnown: true, stepIndex: 0 }, 90, 1, false);
  const leg = walk.build();
  // The first guide point is u=-74, w=139 on B1. Step back to u=-81, w=141.1.
  const foot = walk.points[0]!;
  const lower = new THREE.Vector3(foot.x - 7, foot.z, -foot.y + 2.1);
  expect(leg.update(lower, 0, true)).toBe(false);
  expect(leg.group.visible).toBe(true);
  // Mid-flight at u=-67.892, where the opening is already in view. The flight rises 7 m over 14 m from u=-74.
  const flight = new THREE.Vector3(foot.x + 6.108, foot.z + 6.108 / 2, -foot.y + 2.1);
  expect(leg.update(flight, 0, true)).toBe(false);
  expect(leg.group.visible).toBe(true);
  const hall = walk.points.at(-1)!;
  expect(leg.update(new THREE.Vector3(hall.x, hall.z, -hall.y), 0, true)).toBe(true);
});

it("keeps the illustrated camera barrier on the flight while the public B1 stays rendered", () => {
  const walk = southWalk({ x: 0, y: 0, z: -5.4, floorId: "B1", zKnown: true, stepIndex: 0 }, 90, 1, false);
  const leg = walk.build();
  const foot = walk.points[0]!;
  // u=-68, w=141.9 on the flight: the corridor walls bound the camera, the public world is not hidden.
  expect(leg.update(new THREE.Vector3(foot.x + 6, foot.z + 3, -foot.y + 2.9), 0, true)).toBe(false);
  expect(leg.walled).toBe(true);
  // u=-84 on the B1 floor, back on the public side of the seam: the station's own camera targets apply.
  expect(leg.update(new THREE.Vector3(foot.x - 10, foot.z, -foot.y), 0, true)).toBe(false);
  expect(leg.walled).toBe(false);
});

it.each([14, 15] as const)("walks through the ticket aisle and down to a door on track %i", no => {
  // Heading 90 aligns the paid transfer's u,w axes with world x,z.
  const walk = southWalk({ x: 0, y: 0, z: -5.4, floorId: "B1", zKnown: true, stepIndex: 0 }, 90, 1, false);
  const leg = walk.build();
  const gate = walk.points.at(-1)!;
  const p = new THREE.Vector3(gate.x, gate.z, -gate.y);
  leg.update(p, 0, true);
  expect(leg.boarding(p)).toBeNull();
  const machine = p.clone();
  leg.move(machine, .5, 0, 0);
  // A long push can slide around the nose into a neighbouring aisle. Check
  // clearance at every step against the 0.22 × 1.90 m cabinet centred 5.5 m ahead.
  for (let i = 0; i < 200; i++) {
    leg.move(machine, 0, -.05, 1/30);
    const dx = Math.max(0, Math.abs(machine.x - p.x - .5) - .11);
    const dz = Math.max(0, Math.abs(machine.z - p.z + 5.5) - .95);
    expect(Math.hypot(dx, dz)).toBeGreaterThanOrEqual(BODY - .02);
    if (i === 99) expect(machine.z).toBeGreaterThan(p.z - 5);
  }
  const onward = walk.platform(no);
  expect(onward.instructions.at(-1)!.text).toContain(String(no));
  for (const target of onward.points) {
    const end = new THREE.Vector3(target.x, target.z, -target.y);
    const n = Math.ceil(p.distanceTo(end) / .08);
    const d = end.clone().sub(p).divideScalar(n);
    for (let i = 0; i < n; i++) leg.move(p, d.x, d.z, 1/30);
    expect(p.distanceTo(end)).toBeLessThan(.01);
  }
  expect(p.y).toBeCloseTo(1.1);
  expect(leg.boarding(p)).toBe(no);
  expect(leg.boarding(p.clone().setY(7))).toBeNull();
  expect(leg.boarding(p.clone().add(new THREE.Vector3(0,0,-2)))).toBeNull();
  const before = p.x;
  leg.move(p, no === 14 ? -4 : 4, 0, 0);
  expect(Math.abs(p.x - before)).toBeLessThan(1.4);
  leg.update(p, 0, false);
  expect(leg.boarding(p)).toBeNull();
});
