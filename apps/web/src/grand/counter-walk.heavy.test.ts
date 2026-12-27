// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { expect, it, vi } from "vitest";
import { Group } from "three";
import { Frame, GUIDE_REACH, type Nav } from "./nav.ts";
import { dispose, Kit } from "./kit.ts";
import { buildFloor, floorsOf, planFloor, storeIds, type Booth } from "./store.ts";

vi.mock("three/examples/jsm/loaders/GLTFLoader.js", () => ({ GLTFLoader: class {} }));
vi.mock("./people.ts", async original => ({
  ...await original<typeof import("./people.ts")>(),
  People: class { group = new Group(); },
}));

const flat = new Frame(0, 0, 0);

// Follow the automatic walk in main.ts, including its optional last segment.
// A route to a nearby grid point can still leave the visitor looking at a wall.
function reaches(nav: Nav, lift: Booth["stand"], stand: Booth["stand"]) {
  const me = { x: lift.x, y: 0, z: lift.z }, goal = { x: stand.x, y: 0, z: stand.z };
  const path = nav.route(flat, me, goal);
  if (!path) return false;
  if (nav.straight(path.at(-1)!, goal)) path.push(goal);
  let floor = nav.at(me.x, me.z, 0)?.floor;
  for (let step = 0, i = 1; i < path.length; step++) {
    const p = path[i]!, dx = p.x - me.x, dz = p.z - me.z, d = Math.hypot(dx, dz);
    if (d < GUIDE_REACH) { i++; continue; }
    if (step >= 5400) return false;
    const k = Math.min(1, 3.4 / 30 / d);
    floor = nav.move(me, dx * k + (floor?.flow?.[0] ?? 0) / 30, dz * k + (floor?.flow?.[1] ?? 0) / 30) ?? floor;
    if (Math.abs(me.y) > 2.9) return false;
  }
  return Math.hypot(me.x - goal.x, me.y, me.z - goal.z) <= GUIDE_REACH;
}

it("walks from the lift to every directory counter after fitting the shops and keeps working stands", () => {
  const signs = vi.spyOn(Kit.prototype, "sign").mockImplementation(() => {});
  const failed: string[] = [];
  try {
    for (const id of storeIds) floorsOf(id).forEach((row, index) => {
      const { plan, group, spawn } = buildFloor(id, index, true), original = planFloor(id, index);
      const reached = new Map<Booth, boolean>();
      for (const tenant of row.tenants) {
        const booth = plan.booths.find(b => b.names.includes(tenant))!;
        if (!reached.has(booth)) {
          const before = original.booths[plan.booths.indexOf(booth)]!.stand;
          if (reaches(plan.nav, spawn.lift, before)) {
            expect(booth.stand, `${id} ${row.level} ${tenant.ja}`).toEqual(before);
            reached.set(booth, true);
          } else reached.set(booth, reaches(plan.nav, spawn.lift, booth.stand));
        }
        if (!reached.get(booth)) failed.push(`${id} ${row.level} ${tenant.ja}`);
      }
      dispose(group);
    });
  } finally { signs.mockRestore(); }
  expect(failed, failed.slice(0, 4).join(", ")).toHaveLength(0);
}, 180_000);
