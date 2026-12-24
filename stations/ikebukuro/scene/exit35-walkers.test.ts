import * as THREE from "three";
import { readFileSync } from "node:fs";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { describe, expect, it } from "vitest";
import { CONTEXT_GLB } from "./context.ts";
import type { buildCrowd } from "./crowd.ts";
import { fivewayWalkers, greenWalkers, sun60Walkers } from "./exit35-walkers.ts";

/** Plan frame of the Exit 35 stair top: outbound and lateral metres of a renderer point. */
const plan = (p: THREE.Vector3) => {
  const x = p.x - 154, z = p.z + 18.5;
  return { o: x * 0.792 + z * 0.611, l: x * 0.611 - z * 0.792 };
};
type Dressing = NonNullable<Parameters<typeof buildCrowd>[9]>;
const people: Dressing = greenWalkers();
const at = (person: Dressing[number], time: number) => {
  const position = new THREE.Vector3(), direction = new THREE.Vector3();
  if (!person.sample(time, position, direction)) throw new Error(`hidden at ${time} s`);
  return { position, direction };
};
const DT = 1 / 60;

it("keeps people on the two paved stretches off the guided line and out of the lamps and road", () => {
  const eye = new THREE.Vector3(), p = new THREE.Vector3(), dir = new THREE.Vector3();
  const people: Dressing = sun60Walkers(31.6, eye);
  const feet = people.map(() => new THREE.Vector3());
  let inner = Infinity, outer = 0, separation = Infinity, east = 0, error = 0;
  for (let t = 0; t < 220; t += .25) {
    people.forEach((person, i) => {
      person.sample(t, p, dir);
      const m = p.x < 351 ? 7/24 : 42/119;
      const across = Math.abs(p.z + 11 + (p.x - 351) * m) / Math.hypot(1, m);
      inner = Math.min(inner, across);
      outer = Math.max(outer, across);
      east = Math.max(east, p.x);
      error = Math.max(error, Math.abs(dir.length() - 1), Math.abs(p.y - 31.6));
      for (let j = 0; j < i; j++) separation = Math.min(separation, p.distanceTo(feet[j]!));
      feet[i]!.copy(p);
    });
  }
  expect(inner).toBeGreaterThan(2.1);
  expect(outer).toBeLessThan(4.8);
  expect(east).toBeLessThan(470);
  expect(error).toBeLessThan(1e-6);
  expect(separation).toBeGreaterThan(.8);
  expect(people[0]!.sample(0, p, dir)).toBe(false);
  eye.copy(p);
  expect(people[0]!.sample(0, p, dir)).toBe(true);
});

it("keeps the five-way turns clear of one another and of the walk to the entrance", () => {
  const { pedestrians, crossing } = fivewayWalkers(31.6, Math.atan(.36));
  const path = new THREE.Line3(new THREE.Vector3(231, 31.6, 24), new THREE.Vector3(255, 31.6, 17));
  const nearest = new THREE.Vector3();
  let clearance = Infinity, separation = Infinity;
  // Includes the two former near misses at the arrival and at the far kerb (125.5 s).
  for (let i = 0; i <= 1300; i++) {
    const loop = crossing.map(person => at(person, i / 10).position);
    for (const person of pedestrians) {
      const { position } = at(person, i / 10);
      clearance = Math.min(clearance, position.distanceTo(path.closestPointToPoint(position, true, nearest)));
      for (const other of loop) separation = Math.min(separation, position.distanceTo(other));
    }
  }
  expect(clearance).toBeGreaterThan(1);
  expect(separation).toBeGreaterThan(1);
});

describe("Exit 35 pavement walkers", () => {
  it("is a small mixed group: walkers at different paces, some stopping, some standing at the windows", () => {
    expect(people.length).toBeGreaterThanOrEqual(8);
    expect(people.length).toBeLessThanOrEqual(11);
    const paces = people.map((p) => p.speed).filter((v) => v > 0);
    expect(Math.min(...paces)).toBeGreaterThan(0.85);
    expect(Math.max(...paces)).toBeLessThan(1.35);
    expect(Math.max(...paces) - Math.min(...paces)).toBeGreaterThan(0.15);
    expect(people.some((p) => p.speed === 0)).toBe(true);
  });

  it("stays on the shop side, off the walk strip, with nobody within 0.9 m of anyone else", () => {
    let closest = Infinity;
    for (let time = 0; time < 840; time += 0.25) {
      const points = people.map((p) => plan(at(p, time).position));
      for (const [i, a] of points.entries()) {
        if (a.o < 9 || a.o > 44 || a.l < 3.6 || a.l > 8.8) expect.fail(`person ${i} at o ${a.o}, l ${a.l}, ${time} s`);
        for (let j = 0; j < i; j++) closest = Math.min(closest, Math.hypot(a.o - points[j]!.o, a.l - points[j]!.l));
      }
    }
    // The standing pair are 0.9 m apart.
    expect(closest).toBeGreaterThan(0.89);
  });

  it("never jumps, spins or slides: each frame moves along the facing at no more than the walking pace", () => {
    for (const person of people) {
      let last = at(person, 0);
      for (let time = DT; time < 80; time += DT) {
        const next = at(person, time);
        const move = next.position.clone().sub(last.position).setY(0), distance = move.length();
        const turn = last.direction.angleTo(next.direction);
        if (distance > person.speed * DT * 1.01 + 1e-6) expect.fail(`moved ${distance} m in a frame at ${time} s`);
        if (turn > 1.7 * DT) expect.fail(`turned ${turn / DT} rad/s at ${time} s`);
        if (distance > 1e-4 && move.normalize().dot(next.direction) < 0.999) expect.fail(`walked sideways at ${time} s`);
        last = next;
      }
    }
  });

  it("steps match the ground covered, and a stop has both feet planted", () => {
    const step = 0.63;
    let stops = 0;
    for (const person of people.filter((p) => p.steps)) {
      let standing = false;
      for (let time = 0.25; time < 80; time += 0.25) {
        const metres = at(person, time).position.setY(0).distanceTo(at(person, time - 0.25).position.setY(0));
        const steps = person.steps!(time, step), taken = steps - person.steps!(time - 0.25, step);
        // A turn's chord is a little shorter than its arc.
        expect(Math.abs(taken * step - metres)).toBeLessThan(0.008);
        if (metres < 1e-9) {
          expect(Math.abs(steps - Math.round(steps))).toBeLessThan(1e-6);
          if (!standing) stops++;
          standing = true;
        } else standing = false;
      }
    }
    expect(stops).toBeGreaterThanOrEqual(3);
  });

  it.each(["low","high"] as const)("keeps feet and contact shadows on the PLATEAU road (%s)", async tier => {
    const data = readFileSync(new URL("../gteki/" + CONTEXT_GLB[tier], import.meta.url));
    const { scene } = await new GLTFLoader().parseAsync(new Uint8Array(data).buffer, "");
    scene.updateMatrixWorld(true);
    const roads: THREE.Mesh[] = [];
    scene.traverse(m => { if (m instanceof THREE.Mesh && m.name.startsWith("ctx_road_")) roads.push(m); });
    const ray = new THREE.Raycaster();
    ray.ray.direction.set(0,-1,0);
    for (let time = 0; time < 80; time += 4) for (const person of people) {
      const { position } = at(person, time);
      ray.ray.origin.copy(position).y = 34;
      const hit = ray.intersectObjects(roads, false)[0]!;
      expect(Math.abs(position.y - hit.point.y)).toBeLessThan(.003);
      expect(person.contactY).toBe(position.y);
    }
  });
});
