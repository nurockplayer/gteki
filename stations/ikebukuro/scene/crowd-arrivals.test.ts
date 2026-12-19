// Preferred arrival starts (15th buildCrowd argument) place existing walkers on verified edges only.
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { buildCrowd } from "./crowd.ts";

const flat = 27.91;
const edge = { id: "arr", from: "a", to: "b", verification: "verified", geometry: [{ x: 0, y: 0, z: flat }, { x: 40, y: 0, z: flat }] };
const candidate = { id: "cand", from: "x", to: "y", verification: "candidate", geometry: [{ x: 0, y: 5, z: flat }, { x: 40, y: 5, z: flat }] };
const lanes = { arr: { stepM: 40, left: [1.2], right: [1.2] } };
const toRenderer = (x: number, y: number, z: number) => new THREE.Vector3(x, z, -y);
type Arrival = { id: string; fraction: number; forward: boolean; offset: number };

function build(count: number, arrivals?: readonly Arrival[], contact?: Parameters<typeof buildCrowd>[8], edges = [edge, candidate], gates: readonly string[] = []) {
  return buildCrowd(THREE, edges, toRenderer, count, new THREE.Texture(), lanes, undefined, gates, contact, [], false, 1,
    undefined, undefined, arrivals);
}
const torso = (c: ReturnType<typeof build>) => (c.group.children as THREE.InstancedMesh[]).find((m) => m.name === "crowd_torso" || m.name === "crowd_low")!;
function feet(c: ReturnType<typeof build>, i: number) {
  const m = new THREE.Matrix4();
  torso(c).getMatrixAt(i, m);
  return new THREE.Vector3().setFromMatrixPosition(m);
}

describe("preferred arrival starts", () => {
  it("starts on the requested fraction and lane side, then walks the requested way", () => {
    const cases = [[true, 0.5, 0.5], [false, 0.5, -0.5], [true, -0.4, -0.4], [true, 5, 1.0]] as const;
    for (const [forward, offset, z] of cases) {
      const crowd = build(1, [{ id: "arr", fraction: 0.25, forward, offset }]);
      crowd.update(0, 0);
      const start = feet(crowd, 0);
      expect(start.x).toBeCloseTo(10, 1);
      expect(start.y).toBeCloseTo(flat, 2);
      expect(start.z).toBeCloseTo(z, 1); // side follows the walker's heading: +Z forward, -Z backward on this edge
      for (let i = 1; i <= 60; i++) crowd.update(1 / 60, i / 60);
      expect(Math.sign(feet(crowd, 0).x - start.x)).toBe(forward ? 1 : -1);
      crowd.dispose();
    }
  });

  it("keeps the head-count and never stacks walkers that ask for the same start", () => {
    const same = { id: "arr", fraction: 0.5, forward: true, offset: 0.3 };
    const crowd = build(3, [same, same, same, same]);
    crowd.update(0, 0);
    expect(torso(crowd).count).toBe(3); // four requests for three walkers add nobody
    const p = [0, 1, 2].map((i) => feet(crowd, i));
    expect(p[0]!.x).toBeCloseTo(20, 1);
    for (let i = 0; i < 3; i++) for (let j = i + 1; j < 3; j++) expect(p[i]!.distanceTo(p[j]!)).toBeGreaterThanOrEqual(0.5);
    crowd.dispose();
  });

  it("falls back to the ordinary start for missing or unverified paths", () => {
    const run = (arrivals?: readonly Arrival[]) => {
      const crowd = build(3, arrivals);
      const out: number[][] = [];
      for (let i = 0; i <= 90; i++) {
        crowd.update(i ? 1 / 60 : 0, i / 60);
        if (i % 30 === 0) out.push([0, 1, 2].flatMap((n) => feet(crowd, n).toArray()));
      }
      crowd.dispose();
      return out;
    };
    const bad = [{ id: "nope", fraction: 0.5, forward: true, offset: 0 }, { id: "cand", fraction: 0.5, forward: false, offset: 0 }];
    expect(run(bad)).toEqual(run());
  });

  it("shows a contact shadow on any flat elevated walk, with or without arrivals, but not on a slope", () => {
    const shadow = () => new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial());
    const shadowOf = (c: ReturnType<typeof build>) => {
      const mesh = c.group.children.find((m) => m.name === "commuter-contact-shadows") as THREE.InstancedMesh;
      const m = new THREE.Matrix4();
      mesh.getMatrixAt(0, m);
      return m;
    };
    // Same x-y extent as the flat edge; only the far end is higher.
    const sloped = { ...edge, geometry: [edge.geometry[0]!, { ...edge.geometry[1]!, z: flat + 4 }] };
    const arrival = [{ id: "arr", fraction: 0.5, forward: true, offset: 0 }];
    for (const arrivals of [arrival, undefined]) {
      const flatCrowd = build(1, arrivals, shadow(), [edge]);
      flatCrowd.update(0, 0);
      const shown = shadowOf(flatCrowd);
      expect(shown.elements[5]).not.toBe(0);
      expect(shown.elements[13]).toBeGreaterThan(flat - 0.001);
      expect(shown.elements[13]).toBeLessThan(flat + 0.05);
      const slopeCrowd = build(1, arrivals, shadow(), [sloped]);
      slopeCrowd.update(0, 0);
      expect(shadowOf(slopeCrowd).elements[5]).toBe(0); // a stair or ramp keeps the hidden shadow
      flatCrowd.dispose();
      slopeCrowd.dispose();
    }
  });

  it("slows progressively into a gate, stops 1 m short, holds, then walks through", () => {
    const crowd = build(1, [{ id: "arr", fraction: 0.9, forward: true, offset: 0 }], undefined, [edge], ["b"]);
    crowd.update(0, 0);
    const xs = [feet(crowd, 0).x];
    for (let i = 1; i <= 60 * 12; i++) {
      crowd.update(1 / 60, i / 60);
      xs.push(feet(crowd, 0).x);
    }
    crowd.dispose();
    const speed = (i: number) => (xs[i]! - xs[i - 1]!) * 60;
    const frames = xs.map((_, i) => i).filter((i) => i > 0);
    const cruise = Math.max(...frames.filter((i) => xs[i]! < 38).map(speed));
    expect(cruise).toBeGreaterThan(1); // an ordinary walking pace on the open stretch

    // Braking: no speed-up once inside the last metre-ish, and clearly slower near the stop line.
    const braking = frames.filter((i) => xs[i - 1]! >= 38 && xs[i]! < 39.001);
    for (let k = 1; k < braking.length; k++) expect(speed(braking[k]!)).toBeLessThanOrEqual(speed(braking[k - 1]!) + 0.01);
    const near = frames.find((i) => xs[i]! >= 38.9)!;
    expect(speed(near)).toBeLessThan(cruise * 0.75);
    expect(speed(near)).toBeGreaterThan(0); // still easing in, not a sudden halt

    // Stopped 1 m short of the gate at x = 40, and holds there while the gate line is served.
    // First actually stationary frame (same position as the previous one) on the flat approach, before the gate.
    const stop = frames.find((i) => xs[i - 1]! >= 38.9 && xs[i] === xs[i - 1])!;
    expect(stop).toBeDefined();
    expect(xs[stop]!).toBeCloseTo(39, 3);
    for (let i = stop; i < stop + 60 * 3; i++) expect(xs[i]).toBe(xs[stop]);
    const leave = frames.find((i) => i > stop && xs[i] !== xs[stop])!;
    expect(leave).toBeDefined();
    expect(leave - stop).toBeLessThanOrEqual(Math.ceil(60 * 4.1));

    // Then it walks through to the gate.
    expect(Math.max(...xs)).toBeGreaterThan(39.5);
  });
});
