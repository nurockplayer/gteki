// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import * as THREE from "three";
import { expect, it, vi } from "vitest";
import { SOUTH_LINK } from "../explorer/southLink.ts";
import { BODY } from "./nav.ts";
import { EXPLORER_SOUTH, S, Y } from "./plan.ts";
import { southWalk } from "./southWalk.ts";

vi.mock("./station.ts", async original => ({ ...await original<object>(), buildSouthHall: () => new THREE.Group() }));
vi.mock("../explorer/southLink.ts", async original => ({ ...await original<object>(), buildSouthLink: () => new THREE.Group() }));

const F = EXPLORER_SOUTH.frame, mouth = SOUTH_LINK[0]!;
const vec = (p: { x: number; y: number; z: number }) => new THREE.Vector3(p.x, p.z, -p.y);
/** Hall place (u along, w across) at a height. */
const hallAt = (u: number, w: number, y: number) => { const [x, z] = F.to(u, w); return new THREE.Vector3(x, y, z); };
/** Metres on from the public junction into the passage, and to its right. */
const mouthAt = (on: number, side = 0) => {
  const [u, w] = S.from(mouth.x, mouth.z), [x, z] = S.to(u + side, w - on);
  return new THREE.Vector3(x, -7.8, z);
};
type Leg = ReturnType<ReturnType<typeof southWalk>["build"]>;
/** Walk in 8 cm steps. Returns the largest height change of one step. */
function go(leg: Leg, p: THREE.Vector3, to: THREE.Vector3): number {
  const n = Math.max(1, Math.ceil(Math.hypot(to.x - p.x, to.z - p.z) / .08)), dx = (to.x - p.x) / n, dz = (to.z - p.z) / n;
  let most = 0;
  for (let i = 0; i < n; i++) {
    const y = p.y;
    // Escalators carry the walker by time, so the walk itself takes none.
    if (!leg.move(p, dx, dz, 0)) p.add(new THREE.Vector3(dx, 0, dz));
    most = Math.max(most, Math.abs(p.y - y));
  }
  return most;
}

it("ends outside the gate and at the doors of 14 and 15 at their recorded places", () => {
  const walk = southWalk(1, false);
  const near = (p: { x: number; y: number; z: number }, e: number, n: number, h: number) =>
    expect(Math.hypot(p.x - e, p.y - n, p.z - h), JSON.stringify(p)).toBeLessThanOrEqual(.01);
  near(walk.points.at(-1)!, 74.92, 287.25, 7);
  near(walk.platform(14).points.at(-1)!, 67.98, 346.30, 1.1);
  near(walk.platform(15).points.at(-1)!, 56.91, 345.47, 1.1);
});

it.each([14, 15] as const)("walks from the B1 junction to a door on track %i and back out to B1", no => {
  const walk = southWalk(1, false), leg = walk.build(), p = mouthAt(.05);
  leg.update(p, 0, undefined);
  expect(leg.inside).toBe(true);
  const stops = [...walk.points, ...walk.platform(no).points].map(vec);
  for (const to of stops) {
    expect(go(leg, p, to)).toBeLessThanOrEqual(.05);
    expect(p.distanceTo(to), JSON.stringify(to)).toBeLessThan(.01);
  }
  expect(leg.boarding(p)).toBe(no);
  for (const to of [...stops.slice(0, -1).reverse(), mouthAt(.05)]) {
    expect(go(leg, p, to)).toBeLessThanOrEqual(.05);
    expect(p.distanceTo(to), JSON.stringify(to)).toBeLessThan(.01);
  }
  expect(leg.inside).toBe(true);
  go(leg, p, mouthAt(-1));
  leg.update(p, 0, undefined);
  expect(leg.inside).toBe(false);
  expect(p.distanceTo(mouthAt(-1))).toBeLessThan(.01);
});

it("enters only through the opening", () => {
  const leg = southWalk(1, false).build();
  for (const p of [mouthAt(-.5), mouthAt(1, 1.3), mouthAt(1, -1.3), mouthAt(1).setY(-14.7), mouthAt(6)]) {
    leg.update(p, 0, undefined);
    expect(leg.inside, JSON.stringify(p)).toBe(false);
  }
  leg.update(mouthAt(1, .9), 0, undefined);
  expect(leg.inside).toBe(true);
});

it("hides the public station past the passage on B1 and at platform height, and draws it in the first B1 leg and at the 2F hall", () => {
  const walk = southWalk(1, false);
  const leg = walk.build();
  const [junction, corner, end] = [mouthAt(0), ...walk.points.slice(0, 2).map(vec)] as [THREE.Vector3, THREE.Vector3, THREE.Vector3];
  // update returns whether the public station is hidden: true hides it, false draws it.
  const hidden = (p: THREE.Vector3) => leg.update(p, 0, true);
  for (const k of [0, .25, .5, .75, 1]) {
    expect(hidden(junction.clone().lerp(corner, k)), `${k}`).toBe(false);
    expect(leg.group.visible).toBe(true);
  }
  expect(hidden(end)).toBe(true);
  expect(hidden(hallAt(25, 139, Y.south))).toBe(false);
  expect(hidden(hallAt(25, 139, Y.platform))).toBe(true);
  // Overview shows the public station alone.
  leg.update(corner, 0, false, true);
  expect(leg.group.visible).toBe(false);
});

it("lights the walk from the passage entrance on", () => {
  const leg = southWalk(1, false).build();
  const light = leg.group.children.find(o => o instanceof THREE.HemisphereLight) as THREE.HemisphereLight;
  const seen = [-1, .1, 1, 3, 5, 20].map(on => {
    leg.update(mouthAt(on), 0, on > 0);
    return light.visible ? light.intensity : 0;
  });
  expect(seen[0]).toBe(0);
  for (let i = 1; i < 5; i++) expect(seen[i]).toBeGreaterThan(seen[i - 1]!);
  expect(seen.slice(4)).toEqual([2, 2]);
  leg.update(hallAt(25, 139, 7), 0, true);
  expect(light.intensity).toBe(2);
  // On another floor of the station it must not light anything.
  leg.update(hallAt(25, 139, 7), 0, false);
  expect(light.visible).toBe(false);
});

it("bounds the camera by the passage's own walls past the opening, and by the station's before it", () => {
  const leg = southWalk(1, false).build();
  expect(leg.update(mouthAt(3), 0, true)).toBe(false);
  expect(leg.walled).toBe(true);
  leg.update(mouthAt(.5), 0, true);
  expect(leg.walled).toBe(false);
  leg.update(mouthAt(-3), 0, false);
  expect(leg.walled).toBe(false);
});

it.each([14, 15] as const)("walks through the ticket aisle and down to a door on track %i", no => {
  const walk = southWalk(1, false);
  const leg = walk.build();
  const p = vec(walk.points.at(-1)!);
  leg.update(p, 0, true);
  expect(leg.boarding(p)).toBeNull();
  const across = (v: THREE.Vector3) => F.from(v.x, v.z);
  const push = (v: THREE.Vector3, u: number, w: number, dt: number) => {
    const [x0, z0] = F.to(0, 0), [x1, z1] = F.to(u, w);
    leg.move(v, x1 - x0, z1 - z0, dt);
  };
  const machine = p.clone(), [pu, pw] = across(p);
  push(machine, .5, 0, 0);
  // A long push can slide around the nose into a neighbouring aisle. Check
  // clearance at every step against the 0.22 × 1.90 m cabinet centred 5.5 m ahead.
  for (let i = 0; i < 200; i++) {
    push(machine, 0, -.05, 1/30);
    const [mu, mw] = across(machine);
    const dx = Math.max(0, Math.abs(mu - pu - .5) - .11);
    const dz = Math.max(0, Math.abs(mw - pw + 5.5) - .95);
    expect(Math.hypot(dx, dz)).toBeGreaterThanOrEqual(BODY - .02);
    if (i === 99) expect(mw).toBeGreaterThan(pw - 5);
  }
  const onward = walk.platform(no);
  expect(onward.instructions.at(-1)!.text).toContain(String(no));
  for (const target of onward.points) {
    const end = vec(target);
    const n = Math.ceil(p.distanceTo(end) / .08);
    const d = end.clone().sub(p).divideScalar(n);
    for (let i = 0; i < n; i++) leg.move(p, d.x, d.z, 1/30);
    expect(p.distanceTo(end)).toBeLessThan(.01);
  }
  expect(p.y).toBeCloseTo(1.1);
  expect(leg.boarding(p)).toBe(no);
  expect(leg.boarding(p.clone().setY(7))).toBeNull();
  const [du, dw] = across(p), off = F.to(du, dw - 2);
  expect(leg.boarding(new THREE.Vector3(off[0], p.y, off[1]))).toBeNull();
  push(p, no === 14 ? -4 : 4, 0, 0);
  expect(Math.abs(across(p)[0] - du)).toBeLessThan(1.4);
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
