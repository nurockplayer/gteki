// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import * as THREE from "three";
import { expect, it, vi } from "vitest";
import { BODY } from "./nav.ts";
import { Y } from "./plan.ts";
import { southWalk } from "./southWalk.ts";

vi.mock("./station.ts", () => ({ buildSouthHall: () => new THREE.Group() }));

it.each([14, 15] as const)("walks through the ticket aisle and down to a door on track %i", no => {
  // Heading 90 aligns the paid transfer's u,w axes with world x,z.
  const walk = southWalk({ x: 0, y: 0, z: Y.b1, floorId: "B1", zKnown: true, stepIndex: 0 }, 90, 1, false);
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

it("lays one landing plate at each end of an escalator (#2721)", async () => {
  const ctx: unknown = new Proxy(function () {}, { get: (_, k) => (k === "then" ? undefined : ctx), apply: () => ctx, set: () => true });
  vi.stubGlobal("document", { createElement: () => ({ getContext: () => ctx, width: 1, height: 1 }) });
  const { flight } = await vi.importActual<typeof import("./station.ts")>("./station.ts");
  const { Kit } = await import("./kit.ts");
  const k = new Kit("t"), box = vi.spyOn(k, "box");
  flight(k, 0, 0, 12, 0, 6.6, 1, (u, y, w) => new THREE.Vector3(u, y, w), 0);
  // The plate is the only 12 mm thick box in a flight.
  expect(box.mock.calls.filter(c => c[6] === 0.012)).toHaveLength(2);
  vi.unstubAllGlobals();
});
