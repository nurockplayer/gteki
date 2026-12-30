// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import * as THREE from "three";
import { expect, it, vi } from "vitest";
import { B1, B1_GATES, FLIGHTS, ISLANDS, S, WELL, Y } from "./plan.ts";

/** The built station with a canvas whose 2D context does nothing. */
async function built() {
  const ctx: unknown = new Proxy(function () {}, { get: (_, k) => (k === "then" ? undefined : ctx), apply: () => ctx, set: () => true });
  vi.stubGlobal("document", { createElement: () => ({ getContext: () => ctx, width: 1, height: 1 }) });
  const { buildStation } = await import("./station.ts");
  const station = buildStation();
  station.group.updateMatrixWorld(true);
  const meshes: THREE.Mesh[] = [];
  station.group.traverse(o => { if (o instanceof THREE.Mesh) meshes.push(o); });
  return { station, meshes };
}

it("closes both ends of each B1 gate recess and leaves the gate aisles clear", async () => {
  const { meshes } = await built();
  const ray = new THREE.Raycaster();
  const target = new THREE.Vector3(), eye = new THREE.Vector3();
  for (const g of B1_GATES) {
    const mid = (g.u0 + g.u1) / 2;
    for (const w of [-32, -36, -40, -44]) for (const du of [-4, 0, 4]) {
      const [ex, ez] = S.to(mid + du, w);
      eye.set(ex, Y.b1 + 1.6, ez);
      const across = Math.ceil((g.u1 - g.u0 - 0.1) / 0.5);
      for (let i = 0; i <= across; i++) {
        const u = g.u0 + 0.05 + ((g.u1 - g.u0 - 0.1) * i) / across;
        for (let j = 0; j <= 10; j++) {
          const y = Y.b1 + 0.05 + ((Y.b1Ceil - Y.b1 - 0.1) * j) / 10;
          const [tx, tz] = S.to(u, B1.w0);
          target.set(tx, y, tz);
          const dir = target.clone().sub(eye).normalize();
          ray.set(eye, dir);
          ray.far = 60;
          const hit = ray.intersectObjects(meshes, false)[0];
          if (hit) {
            const [, hw] = S.from(hit.point.x, hit.point.z);
            if (hw > -51) continue;
          }
          // Did not hit before w -51: must cross w -51 through the gate opening.
          const [eu] = S.from(eye.x, eye.z);
          const s = (-51 - w) / (B1.w0 - w);
          const uCross = eu + s * (u - eu);
          expect(uCross >= g.u0 && uCross <= g.u1, `gate ${g.id} eye (${mid + du}, ${w}) ray to (${u.toFixed(2)}, ${y.toFixed(2)}) escapes at u=${uCross.toFixed(2)}`).toBe(true);
        }
      }
    }
    // Nothing new inside the walkable aisles between the ticket machines.
    for (let k = 1; k < g.u1 - g.u0; k++) for (let j = 0; j <= 14; j++) {
      const u = g.u0 + k, y = Y.b1 + 0.1 + (2.0 * j) / 14;
      const [sx, sz] = S.to(u, -45.5), [tx, tz] = S.to(u, -51.5);
      ray.set(new THREE.Vector3(sx, y, sz), new THREE.Vector3(tx - sx, 0, tz - sz).normalize());
      ray.far = 6;
      const hits = ray.intersectObjects(meshes, false).filter(h => {
        const [, hw] = S.from(h.point.x, h.point.z);
        return hw > -51 && hw < -46;
      });
      expect(hits.length, `gate ${g.id} aisle u=${u} y=${(y - Y.b1).toFixed(2)}`).toBe(0);
    }
  }
}, 120000);

it("gives every closed B1 stair end a dark skirting on its hall side", async () => {
  const { meshes } = await built();
  const { FINISH } = await import("./station.ts");
  const ray = new THREE.Raycaster();
  const dark = new THREE.Color(0x4f5355), col = new THREE.Color();
  const wells = FLIGHTS.filter(f => f.y0 === Y.b1 || f.y1 === Y.b1);
  expect(wells.length).toBe(10);
  for (const f of wells) {
    const u = ISLANDS[f.island]!.u, high = f.y1 > f.y0 ? f.w1 : f.w0, side = f.y1 > f.y0 ? 1 : -1;
    for (let i = 0; i <= 16; i++) {
      const uu = u + WELL[0] + 0.05 + ((WELL[1] - WELL[0] - 0.1) * i) / 16;
      for (const h of [0.02, 0.16, 0.31]) {
        const [sx, sz] = S.to(uu, high + side * 0.6), [tx, tz] = S.to(uu, high - side * 0.05);
        ray.set(new THREE.Vector3(sx, Y.b1 + h, sz), new THREE.Vector3(tx - sx, 0, tz - sz).normalize());
        ray.far = 1.2;
        const hits = ray.intersectObjects(meshes, false);
        expect(hits.length, `stair end island ${f.island} high=${high} u=${uu.toFixed(2)} h=${h}`).toBeGreaterThan(0);
        const hit = hits[0]!, mesh = hit.object as THREE.InstancedMesh;
        expect((hit.object as THREE.Mesh).material, `stair end island ${f.island} high=${high} u=${uu.toFixed(2)} h=${h}`).toBe(FINISH.granite);
        expect(hit.instanceId).toBeDefined();
        col.fromBufferAttribute(mesh.instanceColor!, hit.instanceId!);
        expect(col.r, `stair end island ${f.island} high=${high} skirting red`).toBeCloseTo(dark.r, 1);
        expect(col.g, `stair end island ${f.island} high=${high} skirting green`).toBeCloseTo(dark.g, 1);
        expect(col.b, `stair end island ${f.island} high=${high} skirting blue`).toBeCloseTo(dark.b, 1);
        const [, hw] = S.from(hit.point.x, hit.point.z);
        expect(Math.abs(hw - (high + side * 0.09)), `stair end island ${f.island} high=${high} skirting stands proud`).toBeLessThan(0.015);
      }
      const [sx, sz] = S.to(uu, high + side * 0.6), [tx, tz] = S.to(uu, high - side * 0.05);
      ray.set(new THREE.Vector3(sx, Y.b1 + 0.34, sz), new THREE.Vector3(tx - sx, 0, tz - sz).normalize());
      ray.far = 1.2;
      const above = ray.intersectObjects(meshes, false)[0];
      expect((above?.object as THREE.Mesh | undefined)?.material, `stair end island ${f.island} high=${high} wall above skirting`).toBe(FINISH.wall);
    }
  }
}, 120000);
