import { expect, it } from "vitest";
import * as THREE from "three";
import { ESCALATOR_MPS } from "@gteki/scene-api";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { buildEscalatorSteps, solidSteps, STEP } from "./escalator-steps.ts";

const bottom = new THREE.Vector3(3, 10, 2), top = new THREE.Vector3(3, 14.5, -10);

/** The drawn step tops, lowest first. */
function drawn(mesh: THREE.InstancedMesh) {
  const m = new THREE.Matrix4();
  return Array.from({ length: mesh.count }, (_, i) => { mesh.getMatrixAt(i, m); return new THREE.Vector3().setFromMatrixPosition(m); })
    .sort((a, b) => b.z - a.z);
}

it("runs level under both landings and climbs in level steps between them", () => {
  const steps = buildEscalatorSteps(THREE, [{ from: bottom, to: top }], 1);
  for (let t = 0; t < 1; t += 0.13) {
    steps.update(t);
    const treads = drawn(steps.mesh);
    for (const p of treads) {
      expect(p.y).toBeLessThan(top.y);
      expect(p.y).toBeGreaterThanOrEqual(bottom.y - STEP.dropM - 1e-6);
      if (bottom.z - p.z < STEP.flatM) expect(p.y).toBeCloseTo(bottom.y - STEP.dropM, 5);
      if (p.z - top.z < STEP.flatM) expect(p.y).toBeCloseTo(top.y - STEP.dropM, 5);
    }
    for (let i = 1; i < treads.length; i++) expect(treads[i - 1]!.z - treads[i]!.z).toBeCloseTo(STEP.depthM, 5);
  }
  steps.dispose();
});

it.each([["up", bottom, top], ["down", top, bottom]] as const)("carries a rider moving %s at the guide's speed on one step", (_, from, to) => {
  const steps = buildEscalatorSteps(THREE, [{ from, to }], 1), along = to.clone().sub(from).normalize();
  steps.update(0);
  const board = from.clone().addScaledVector(along, 1), offset = steps.stepNear(board)!.top.sub(board).setY(0);
  expect(offset.length()).toBeLessThanOrEqual(STEP.depthM / 2 + 1e-6);
  for (let t = 0; t < 20; t += 1 / 30) {
    steps.update(t);
    const rider = board.clone().addScaledVector(along, t * ESCALATOR_MPS).add(offset);
    expect(steps.stepNear(rider)!.top.sub(rider).setY(0).length()).toBeLessThan(1e-4);
  }
  steps.dispose();
});

it("reports the drawn step, stops while held, and turns a run of unknown direction to its rider", () => {
  const steps = buildEscalatorSteps(THREE, [{ from: bottom, to: top, free: true }], 1);
  const middle = () => drawn(steps.mesh)[15]!;
  steps.update(0);
  expect(steps.stepNear(middle().add(new THREE.Vector3(0.1, 0.05, 0.05)))!.top.distanceTo(middle())).toBeLessThan(1e-5);
  expect(steps.stepNear(new THREE.Vector3(3, 60, 0))).toBeNull();
  let before = middle();
  steps.hold(true);
  steps.update(0.1);
  expect(middle().distanceTo(before)).toBe(0);
  steps.hold(false);
  steps.update(0.2);
  expect(middle().y).toBeGreaterThan(before.y);
  before = middle();
  steps.ride!(top, bottom);
  steps.update(0.3);
  expect(middle().y).toBeLessThan(before.y);
  steps.dispose();
});

it("moves the same steps inside a merged batch and leaves the rest of it alone", () => {
  const runs = [{ from: bottom, to: top }, { from: top.clone().setX(5), to: bottom.clone().setX(5) }];
  const drawnSteps = buildEscalatorSteps(THREE, runs, 1), merged = solidSteps(THREE, runs, 1);
  const other = new THREE.BoxGeometry().toNonIndexed().deleteAttribute("uv");
  other.setAttribute("color", new THREE.BufferAttribute(new Float32Array(other.getAttribute("position").count * 3), 3));
  const batch = mergeGeometries([other, merged.geometry])!, position = batch.getAttribute("position") as THREE.BufferAttribute;
  merged.bind(position);
  const still = Array.from(position.array.slice(0, other.getAttribute("position").count * 3));
  for (const t of [0, 0.3, 1.7]) { drawnSteps.update(t); merged.update(t); }
  expect(Array.from(position.array.slice(0, still.length))).toEqual(still);
  const perStep = (position.count - still.length / 3) / drawnSteps.mesh.count, m = new THREE.Matrix4(), v = new THREE.Vector3();
  for (let i = 0; i < drawnSteps.mesh.count; i++) {
    drawnSteps.mesh.getMatrixAt(i, m);
    const tread = new THREE.Box3();
    for (let k = 0; k < perStep - 6; k++) tread.expandByPoint(v.fromBufferAttribute(position, still.length / 3 + i * perStep + k));
    expect(tread.getCenter(v).distanceTo(new THREE.Vector3().setFromMatrixPosition(m))).toBeLessThan(1e-4);
  }
  drawnSteps.dispose(); merged.dispose(); batch.dispose();
});
