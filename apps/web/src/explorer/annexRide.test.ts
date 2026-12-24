import { expect, it } from "vitest";
import { aisles, flightPath } from "./annexRide.ts";

it("takes the correct belt in both directions and crosses both combs at belt speed", () => {
  let eye = { x: 0, y: 1.58, z: 15, yaw: Math.PI, pitch: -.065 };
  for (const [from, to] of [[0, 1], [1, 2], [2, 1], [1, 0]] as const) {
    const path = flightPath(from, to, eye.x, eye.z, eye.yaw, eye.pitch);
    expect(path.at(0)).toEqual(eye);
    const foot = aisles[Math.min(from, to)]!.end;
    let jump = 0, turn = 0, headError = 0;
    for (let t = 0; t < path.duration; t += 1 / 60) {
      const p = path.at(t);
      jump = Math.max(jump, Math.hypot(p.x - eye.x, p.y - eye.y, p.z - eye.z));
      turn = Math.max(turn, Math.abs(p.yaw - eye.yaw));
      const y = 4.2 * Math.min(from, to) + Math.max(0, Math.min(4.2, (p.z - foot - 1) * .525));
      headError = Math.max(headError, Math.abs(p.y - y - 1.58));
      eye = p;
    }
    expect(jump).toBeLessThan(.032);
    expect(turn).toBeLessThan(.05);
    expect(headError).toBeLessThan(1e-6);
    for (const t of [0, 1, 5, 9, 10]) {
      const p = path.at(path.board + t);
      expect(p.z).toBeCloseTo(foot + (to > from ? t : 10 - t));
      expect(p.x).toBeCloseTo((to - from) * .82);
    }
    eye = path.at(path.duration);
    expect(eye.z).toBe(aisles[to].stop);
    expect(eye.y).toBeCloseTo(1.58 + 4.2 * to);
  }
  expect(() => flightPath(0, 2, 0, 15, 0, 0)).toThrow();
});
