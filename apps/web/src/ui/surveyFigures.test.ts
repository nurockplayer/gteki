// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as THREE from "three";
import { surveyFigures } from "./surveyFigures.ts";

const v = (x: number, z: number, y = 28) => new THREE.Vector3(x, y, z);
const spans = [
  { a: v(-4, 0), b: v(4, 0) },
  { a: v(-5, 6), b: v(-5, 3.6) },
  { a: v(4, 6), b: v(0, 6) },
];
const eye = v(2, 12, 29.58);
const matrix = (body: THREE.InstancedMesh, i: number) => {
  const m = new THREE.Matrix4();
  body.getMatrixAt(i, m);
  return m;
};

describe("opt-in survey scale figures", () => {
  beforeEach(() => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
      createRadialGradient: () => ({ addColorStop() {} }), fillRect() {},
    } as never);
  });
  afterEach(() => { vi.restoreAllMocks(); });

  it("stops, reverses on one ankle, and holds a scale reference in place", () => {
    const f = surveyFigures(spans, false);
    const body = f.group.getObjectByName("crowd_low") as THREE.InstancedMesh;
    try {
      expect(body.count).toBe(spans.length);
      const phase = body.geometry.getAttribute("phase"), gesture = body.geometry.getAttribute("gesture");
      const tracks = spans.map(({ a, b }) => ({
        axis: b.clone().sub(a).normalize(), mid: a.clone().lerp(b, .5), length: a.distanceTo(b),
        previous: new THREE.Vector3(), plant: new THREE.Vector3(), foot: -1, slip: 0, speed: 0,
        offset: 0, heightError: 0, overrun: 0, forward: false, back: false, turning: false, pauses: 0,
      }));
      const dt = 1 / 30;
      for (let frame = 0; frame < 24 * 30; frame++) {
        f.update(dt, eye);
        tracks.forEach((track, i) => {
          const m = matrix(body, i), p = new THREE.Vector3().setFromMatrixPosition(m);
          const fwd = new THREE.Vector3().setFromMatrixColumn(m, 2).normalize().dot(track.axis);
          track.forward ||= fwd > .999;
          track.back ||= fwd < -.999;
          track.turning ||= Math.abs(fwd) < .2;
          const dist = p.clone().sub(track.mid), along = dist.dot(track.axis);
          track.heightError = Math.max(track.heightError, Math.abs(dist.y));
          track.offset = Math.max(track.offset, dist.addScaledVector(track.axis, -along).length());
          track.overrun = Math.max(track.overrun, Math.abs(along) - track.length / 2);
          if (frame) {
            const speed = track.previous.distanceTo(p) / dt;
            track.speed = Math.max(track.speed, speed);
            if (speed < .001 && gesture.getX(i) < .001) track.pauses++;
          }
          track.previous.copy(p);
          // Independent GPU stance calculation, using the authored ±88 mm hip
          // spacing and the actual per-instance stride packed by buildCrowd.
          const steps = phase.getX(i) / Math.PI, k = Math.floor(steps);
          const ankle = new THREE.Vector3(k % 2 ? .088 : -.088, 0, gesture.getW(i) * (.25 - .5 * (steps - k))).applyMatrix4(m);
          if (k === track.foot) track.slip = Math.max(track.slip, ankle.distanceTo(track.plant));
          track.foot = k;
          track.plant.copy(ankle);
        });
      }
      for (const track of tracks.slice(0, 2)) {
        expect(track).toMatchObject({ forward: true, back: true, turning: true, overrun: 0, heightError: 0 });
        expect(track.offset).toBeLessThan(.11);
        expect(track.speed).toBeGreaterThan(.8);
        expect(track.speed).toBeLessThan(1.15);
        expect(track.slip).toBeLessThan(.00002);
        expect(track.pauses).toBeGreaterThan(10);
      }
      expect(Math.abs(tracks[0]!.speed - tracks[1]!.speed)).toBeGreaterThan(.1);
      expect(tracks[2]!.speed).toBe(0);
      expect(tracks[2]!.previous).toEqual(tracks[2]!.mid);
      expect(gesture.getX(2)).toBe(0);
    } finally { f.dispose(); }
  });

  it.each([true, false])("hides the body and its shadow together and releases both (low=%s)", low => {
    const field = new THREE.Scene(), f = surveyFigures(spans, low);
    field.add(f.group);
    const body = f.group.getObjectByName("crowd_low") as THREE.InstancedMesh;
    const shadow = f.group.getObjectByName("commuter-contact-shadows") as THREE.InstancedMesh;
    const mat = shadow.material as THREE.MeshBasicMaterial;
    const resources = [body, body.geometry, body.material as THREE.Material, shadow, shadow.geometry, mat, mat.map!];
    const spies = resources.map(resource => vi.spyOn(resource, "dispose"));
    try {
      const visible = (at: THREE.Vector3) => {
        f.update(0, at);
        const pose = matrix(body, 2), mark = matrix(shadow, 2);
        expect(mark.elements[5] !== 0).toBe(pose.elements[5] !== 0);
        if (pose.elements[5]) expect(mark.elements[13]).toBeCloseTo(28.012, 5);
        return pose.elements[5] !== 0;
      };
      expect(visible(eye)).toBe(true);
      expect(visible(v(2, 6, 29.58))).toBe(false);
      expect(visible(v(2, 36, 29.58))).toBe(!low);
      expect(visible(v(2, 50, 29.58))).toBe(false);
      expect(visible(eye)).toBe(true);
    } finally { f.dispose(); f.dispose(); }
    expect(field.children).toHaveLength(0);
    for (const spy of spies) expect(spy).toHaveBeenCalledTimes(1);
  });
});
