// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import * as THREE from "three";
import { expect, it, vi } from "vitest";
import { B1_GATES, S, Y } from "./plan.ts";

/** The built station with a canvas whose 2D context does nothing. */
async function built() {
  const ctx: unknown = new Proxy(function () {}, { get: (_, k) => (k === "then" ? undefined : ctx), apply: () => ctx, set: () => true });
  vi.stubGlobal("document", { createElement: () => ({ getContext: () => ctx, width: 1, height: 1 }) });
  const { buildStation } = await import("./station.ts");
  const station = buildStation();
  station.group.updateMatrixWorld(true);
  return station;
}

it("keeps the B1 exit signs readable past the departures boards and the boards above head height under the ceiling", async () => {
  const station = await built();
  const boards = station.boards.filter(b => b.mesh.position.y < 0);
  expect(boards.length).toBe(2);
  const boardMeshes = boards.map(b => b.mesh);
  for (const b of boards) {
    const box = new THREE.Box3().setFromObject(b.mesh);
    expect(box.min.y, "board lower edge above head height").toBeGreaterThanOrEqual(Y.b1 + 2.2);
    expect(box.max.y, "board under the ceiling").toBeLessThanOrEqual(Y.b1Ceil);
  }
  const ray = new THREE.Raycaster();
  for (const g of B1_GATES) {
    const mid = (g.u0 + g.u1) / 2, head = Math.min(2.72, Y.b1Ceil - g.y - 0.42);
    const signY = g.y + head, signW = g.w + g.out * 1.4 + 0.106;
    const targets: { point: THREE.Vector3; label: string }[] = [];
    for (const du of [-4.05, 0, 4.05]) for (const dy of [-0.315, 0, 0.315]) {
      const [x, z] = S.to(mid + du, signW);
      targets.push({ point: new THREE.Vector3(x, signY + dy, z), label: `sign (${mid + du}, ${(signY + dy).toFixed(2)})` });
    }
    for (const w of [-26, -30, -32, -34, -36, -38, -40, -42]) for (const du of [-4, -2, 0, 2, 4]) {
      const [ex, ez] = S.to(mid + du, w);
      const eye = new THREE.Vector3(ex, Y.b1 + 1.6, ez);
      for (const { point, label } of targets) {
        const dir = point.clone().sub(eye), dist = dir.length();
        ray.set(eye, dir.normalize());
        ray.far = dist;
        const hits = ray.intersectObjects(boardMeshes, false);
        expect(hits.length, `gate ${g.id} eye (${mid + du}, ${w}) to ${label}`).toBe(0);
      }
    }
  }
});
