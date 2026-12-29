// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import * as THREE from "three";
import { expect, it, vi } from "vitest";
import { BODY } from "./nav.ts";
import { southWalk } from "./southWalk.ts";
import { dressAstraB1 } from "../explorer/astraB1.ts";
import { soffitMaterial } from "../explorer/astraKit.ts";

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

it("opens the Shinjuku B1 soffit and its luminaires over the first flight only while the corridor shows", () => {
  // A B1 hall whose ceiling (3.45 m up) spans the corridor, dressed by the production Shinjuku dresser.
  const root = new THREE.Group(), level = new THREE.Group();
  level.name = "level-B1";
  root.add(level);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(120, 60).rotateX(-Math.PI / 2).translate(10, -5.4, 0), new THREE.MeshStandardMaterial({ name: "mat.floor" }));
  const ceiling = new THREE.Mesh(new THREE.PlaneGeometry(120, 60).rotateX(Math.PI / 2).translate(10, -1.95, 0), new THREE.MeshStandardMaterial({ name: "mat.ceiling" }));
  level.add(floor, ceiling);
  const undress = dressAstraB1(root, new THREE.PerspectiveCamera(), "", false);
  const soffit = ceiling.material as unknown as THREE.ShaderMaterial;
  const lamps = level.getObjectByName("astra-b1-luminaires") as THREE.InstancedMesh;
  const matrices = () => Array.from(lamps.instanceMatrix.array);
  const dressed = matrices();
  // Another station's soffit from the same factory (Ikebukuro's panel ceiling).
  const other = soffitMaterial(new THREE.Vector2(1, 0), 0, "astra-ikb-soffit", { finish: "panel" });
  const state = () => JSON.stringify([other.uniforms, other.defines, other.fragmentShader]);
  const otherBefore = state();

  const walk = southWalk({ x: 0, y: 0, z: -5.4, floorId: "B1", zKnown: true, stepIndex: 0 }, 90, 1, false);
  const leg = walk.build(root);
  const foot = walk.points[0]!;
  // World x = foot.x + (u + 74), world z = -foot.y + (w - 139).
  const at = (u: number, w: number, y = -5.4) => new THREE.Vector3(foot.x + u + 74, y, -foot.y + w - 139);
  // The shader drops fragments inside this rectangle: centre, unit axis, half extents.
  const cut = (u: number, w: number) => {
    const f = soffit.uniforms.cutFrame!.value as THREE.Vector4, h = soffit.uniforms.cutHalf!.value as THREE.Vector2, p = at(u, w);
    const x = p.x - f.x, z = p.z - f.y;
    return Math.abs(x * f.z + z * f.w) < h.x && Math.abs(z * f.z - x * f.w) < h.y;
  };
  const lifted = () => {
    const m = new THREE.Matrix4(), was = new THREE.Matrix4(), out: THREE.Vector3[] = [];
    for (let i = 0; i < lamps.count; i++) {
      lamps.getMatrixAt(i, m);
      if (m.determinant() === 0) out.push(new THREE.Vector3().setFromMatrixPosition(was.fromArray(dressed, i * 16).premultiply(lamps.matrixWorld)));
    }
    return out;
  };
  expect(cut(-68, 141.9)).toBe(false);
  expect(lifted()).toHaveLength(0);

  // On the flight, inside the transfer.
  leg.update(at(-68, 141.9, -2.4), 0, true);
  expect(cut(-68, 141.9)).toBe(true);
  expect(cut(-61, 137.5)).toBe(true);
  expect(cut(-75, 140)).toBe(true);
  expect(cut(-79.69, 140)).toBe(true);
  expect(cut(-79.71, 140)).toBe(false);
  expect(cut(-59, 140)).toBe(false);
  expect(cut(-68, 144)).toBe(false);
  const gone = lifted();
  expect(gone.length).toBeGreaterThan(0);
  expect(gone.length).toBeLessThan(lamps.count / 4);
  // A 3.8 m fixture is lifted only when it reaches into the rectangle.
  for (const p of gone) {
    expect(p.x).toBeGreaterThan(at(-79.7, 0).x - 1.91);
    expect(p.x).toBeLessThan(at(-60, 0).x + 1.91);
    expect(p.z).toBeGreaterThan(at(0, 137).z - 1.91);
    expect(p.z).toBeLessThan(at(0, 143).z + 1.91);
  }
  expect(state()).toBe(otherBefore);

  // Overview hides the corridor, so the ceiling closes.
  leg.update(at(-68, 141.9, -2.4), 0, false, true);
  expect(cut(-68, 141.9)).toBe(false);
  expect(matrices()).toEqual(dressed);
  // Walking up to the gate from the public side, outside the flight's footprint, the corridor shows.
  leg.update(at(-90, 139), 0, undefined);
  expect(leg.inside).toBe(false);
  expect(cut(-68, 141.9)).toBe(true);
  // Away from the gate the public hall is whole again.
  leg.update(at(-100, 139), 0, undefined);
  expect(cut(-68, 141.9)).toBe(false);
  expect(matrices()).toEqual(dressed);

  leg.update(at(-68, 141.9, -2.4), 0, true);
  expect(lifted().length).toBe(gone.length);
  leg.dispose();
  expect(cut(-68, 141.9)).toBe(false);
  expect(matrices()).toEqual(dressed);
  expect(state()).toBe(otherBefore);
  undress();
  other.dispose();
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
