// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import * as THREE from "three";
import { expect, it, vi } from "vitest";
import { B1, B1_GATES, BAY, COLUMNS, FLIGHTS, ISLANDS, S, WELL, Y } from "./plan.ts";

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

it("finds no board between any eye in the walkable paid hall and either exit sign", async () => {
  const station = await built();
  const boards = station.boards.filter(b => b.mesh.position.y < 0);
  expect(boards.length).toBe(2);
  const boardMeshes = boards.map(b => b.mesh);
  const eyes: [number, number][] = [];
  for (let i = -14; i <= 20; i++) for (let j = -4; j <= 18; j++) {
    const u = 1 + i * 3, w = -32 + j * 3;
    if (!(u >= B1.u0 + 0.5 && w >= B1.w0 + 0.5 && w <= B1.w1 - 0.5 && u <= BAY.u1 - 0.5 && (u <= B1.u1 - 0.5 || w <= BAY.w1 - 0.5))) continue;
    if (FLIGHTS.some(f => (f.y0 === Y.b1 || f.y1 === Y.b1) && u > ISLANDS[f.island]!.u + WELL[0] - 0.4 && u < ISLANDS[f.island]!.u + WELL[1] + 0.4 && w > f.w0 - 0.4 && w < f.w1 + 0.4)) continue;
    if (COLUMNS.some(([cu, cw]) => Math.abs(u - cu) < 0.7 && Math.abs(w - cw) < 0.7)) continue;
    eyes.push([u, w]);
  }
  expect(eyes.some(([u, w]) => u === 1 && w === -32), "hall middle in grid").toBe(true);
  const ray = new THREE.Raycaster();
  let tested = 0;
  for (const g of [...B1_GATES].reverse()) {
    const mid = (g.u0 + g.u1) / 2, head = Math.min(2.72, Y.b1Ceil - g.y - 0.42);
    const signY = g.y + head, signW = g.w + g.out * 1.4 + 0.106;
    const targets: { point: THREE.Vector3; u: number; w: number; label: string }[] = [];
    for (const du of [-4.5, -3, -1.5, 0, 1.5, 3, 4.5]) for (const dy of [-0.35, 0, 0.35]) {
      const u = mid + du, y = signY + dy, [x, z] = S.to(u, signW);
      targets.push({ point: new THREE.Vector3(x, y, z), u, w: signW, label: `(${u}, ${y.toFixed(2)})` });
    }
    for (const [eu, ew] of eyes) {
      const [ex, ez] = S.to(eu, ew), eye = new THREE.Vector3(ex, Y.b1 + 1.6, ez);
      for (const t of targets) {
        // The wall is 0.2 m thick and its opening spans the gate. A ray has a line to the sign only if it passes through the opening at both wall faces.
        const uAt = (ww: number) => eu + (t.u - eu) * ((ew - ww) / (ew - t.w));
        const uin = uAt(B1.w0 + 0.1), uout = uAt(B1.w0 - 0.1);
        if (uin < g.u0 + 0.01 || uin > g.u1 - 0.01 || uout < g.u0 + 0.01 || uout > g.u1 - 0.01) continue;
        const dir = t.point.clone().sub(eye), dist = dir.length();
        ray.set(eye, dir.normalize());
        ray.far = dist;
        const hits = ray.intersectObjects(boardMeshes, false);
        expect(hits.length, `gate ${g.id} eye (${eu}, ${ew}) to sign ${t.label}`).toBe(0);
        tested++;
      }
    }
  }
  expect(tested).toBeGreaterThan(100);
});

it("keeps each B1 board outside its gate opening and clear of other meshes on the wall", async () => {
  const station = await built();
  const boards = station.boards.filter(b => b.mesh.position.y < 0);
  expect(boards.length).toBe(2);
  const boardMeshes = boards.map(b => b.mesh), boardSet = new Set<THREE.Mesh>(boardMeshes);
  const meshes: THREE.Mesh[] = [];
  station.group.traverse(o => { if (o instanceof THREE.Mesh && !boardSet.has(o)) meshes.push(o); });
  const ray = new THREE.Raycaster();
  for (const mesh of boardMeshes) {
    const [bu, bw] = S.from(mesh.position.x, mesh.position.z);
    const g = B1_GATES.reduce((a, b) => Math.abs((a.u0 + a.u1) / 2 - bu) < Math.abs((b.u0 + b.u1) / 2 - bu) ? a : b);
    mesh.geometry.computeBoundingBox();
    const lb = mesh.geometry.boundingBox!, us: number[] = [], ys: number[] = [];
    for (const x of [lb.min.x, lb.max.x]) for (const y of [lb.min.y, lb.max.y]) {
      const p = new THREE.Vector3(x, y, 0).applyMatrix4(mesh.matrixWorld);
      us.push(S.from(p.x, p.z)[0]); ys.push(p.y);
    }
    const umin = Math.min(...us), umax = Math.max(...us), y0 = Math.min(...ys) + 0.05, y1 = Math.max(...ys) - 0.05;
    expect(umax <= g.u0 || umin >= g.u1, `board ${bu.toFixed(1)} outside ${g.id} gate ${g.u0}..${g.u1}`).toBe(true);
    for (let u = umin + 0.1; u <= umax - 0.099; u += 0.5) for (let y = y0; y <= y1; y += 0.1) {
      const [ox, oz] = S.to(u, bw + 0.05), [ex, ez] = S.to(u, bw - 0.55);
      ray.set(new THREE.Vector3(ox, y, oz), new THREE.Vector3(ex - ox, 0, ez - oz).normalize());
      ray.far = 0.6;
      const hits = ray.intersectObjects(meshes, false);
      expect(hits.length, `board ${bu.toFixed(1)} wall behind u=${u.toFixed(2)} y=${y.toFixed(2)}`).toBeGreaterThan(0);
      const [, hw] = S.from(hits[0]!.point.x, hits[0]!.point.z);
      expect(hw, `board ${bu.toFixed(1)} clear of mesh at u=${u.toFixed(2)} y=${y.toFixed(2)}`).toBeLessThan(bw - 0.01);
    }
  }
});
