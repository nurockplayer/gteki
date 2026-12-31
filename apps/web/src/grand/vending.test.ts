// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
/** Drink machines show their lit product face to the passengers who walk up to them and stay out of the way. */
import * as THREE from "three";
import { expect, it, vi } from "vitest";
import { BODY } from "./nav.ts";
import { ISLANDS, LOBBY, S, Y, southFlight } from "./plan.ts";
import { southWalk } from "./southWalk.ts";

/** One area of the station built with a canvas whose 2D context does nothing. */
async function built(area: "platform-1" | "b1") {
  const ctx: unknown = new Proxy(function () {}, { get: (_, k) => (k === "then" ? undefined : ctx), apply: () => ctx, set: () => true });
  vi.stubGlobal("document", { createElement: () => ({ getContext: () => ctx, width: 1, height: 1 }) });
  const { buildArea, FINISH } = await import("./station.ts");
  const { group } = buildArea(area);
  group.updateMatrixWorld(true);
  return { group, FINISH };
}

/** The lit product windows, located in the plan's (u, w) frame with their facing direction. */
function productFaces(root: THREE.Object3D) {
  const out: { u: number; w: number; y: number; bottom: number; nu: number; nw: number }[] = [];
  root.traverse(o => {
    if (!(o instanceof THREE.Mesh) || o.name !== "signs-lit") return;
    const pos = o.geometry.getAttribute("position"), nor = o.geometry.getAttribute("normal");
    for (let i = 0; i + 3 < pos.count; i += 4) {
      const v = [0, 1, 2, 3].map(q => new THREE.Vector3().fromBufferAttribute(pos, i + q));
      if (Math.abs(v[0]!.distanceTo(v[1]!) - 0.88) > 0.02 || Math.abs(v[1]!.distanceTo(v[2]!) - 0.96) > 0.02) continue;
      const c = v[0]!.clone().add(v[1]!).add(v[2]!).add(v[3]!).multiplyScalar(0.25);
      const [u, w] = S.from(c.x, c.z);
      const n = new THREE.Vector3().fromBufferAttribute(nor, i);
      out.push({ u, w, y: c.y, bottom: Math.min(...v.map(p => p.y)), nu: n.x * S.cos - n.z * S.sin, nw: n.x * S.sin + n.z * S.cos });
    }
  });
  return out;
}

/** Cabinet boxes from the paint and dark batches, as plan-frame extents. */
function paintBoxes(root: THREE.Object3D, paint: THREE.Material, dark: THREE.Material) {
  const out: { u0: number; u1: number; w0: number; w1: number; y0: number; y1: number }[] = [];
  const m = new THREE.Matrix4();
  root.traverse(o => {
    if (!(o instanceof THREE.InstancedMesh) || (o.material !== paint && o.material !== dark)) return;
    for (let i = 0; i < o.count; i++) {
      o.getMatrixAt(i, m);
      const e = m.elements;
      let u0 = Infinity, u1 = -Infinity, w0 = Infinity, w1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      for (const sx of [-0.5, 0.5]) for (const sy of [-0.5, 0.5]) for (const sz of [-0.5, 0.5]) {
        const x = e[0]! * sx + e[4]! * sy + e[8]! * sz + e[12]!;
        const y = e[1]! * sx + e[5]! * sy + e[9]! * sz + e[13]!;
        const z = e[2]! * sx + e[6]! * sy + e[10]! * sz + e[14]!;
        const [u, w] = S.from(x, z);
        u0 = Math.min(u0, u); u1 = Math.max(u1, u); w0 = Math.min(w0, w); w1 = Math.max(w1, w);
        y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      }
      out.push({ u0, u1, w0, w1, y0, y1 });
    }
  });
  return out;
}

it("points a lit product face toward each platform edge at the stop", async () => {
  const { group } = await built("platform-1");
  const island = ISLANDS[1]!, stop = 68;
  const faces = productFaces(group).filter(f => Math.abs(f.u - island.u) < 2 && Math.abs(f.w - stop) < 1.6 && Math.abs(f.y - (Y.platform + 1.28)) < 0.05);
  const west = faces.filter(f => f.nu < -0.9), east = faces.filter(f => f.nu > 0.9);
  expect(west.length, "a product window faces the platform 14 edge").toBeGreaterThan(0);
  expect(east.length, "a product window faces the platform 13 edge").toBeGreaterThan(0);
  for (const f of faces) expect(Math.abs(f.nw), "product window is square to the platform edge").toBeLessThan(0.2);
  for (const f of west) expect(f.u, "track 14 window sits on the track 14 side of the cabinet").toBeLessThan(island.u);
  for (const f of east) expect(f.u, "track 13 window sits on the track 13 side of the cabinet").toBeGreaterThan(island.u);
  expect(west.length + east.length, "no product window faces along the platform").toBe(faces.length);
});

it("keeps the platform 14 machines inside the clear strip and out of the route and door landings", async () => {
  const { group, FINISH } = await built("platform-1");
  const island = ISLANDS[1]!, stop = 68;
  const boxes = paintBoxes(group, FINISH.paint, FINISH.dark).filter(b =>
    b.u0 > island.u - 2 && b.u1 < island.u + 2 && b.w0 > stop - 2.5 && b.w1 < stop + 2.5 && b.y0 > Y.platform - 0.1 && b.y1 < Y.platform + 2.2);
  expect(boxes.length).toBeGreaterThan(3);
  const u0 = Math.min(...boxes.map(b => b.u0)), u1 = Math.max(...boxes.map(b => b.u1));
  const w0 = Math.min(...boxes.map(b => b.w0)), w1 = Math.max(...boxes.map(b => b.w1));
  // Inside the yellow lines at island.u ± 3.2, leaving the body's room on both sides.
  expect(u0).toBeGreaterThan(island.u - 3.2 + BODY);
  expect(u1).toBeLessThan(island.u + 3.2 - BODY);
  // The walk from the South Gate stairs to a platform 14 door stays a body clear of the cabinets.
  const route = southWalk(1, false).platform(14).points.map(p => S.from(p.x, -p.y));
  for (const [u, w] of route) {
    const du = Math.max(u0 - u, 0, u - u1), dw = Math.max(w0 - w, 0, w - w1);
    expect(Math.hypot(du, dw), `route point (${u.toFixed(2)}, ${w.toFixed(2)})`).toBeGreaterThan(BODY);
  }
  // Every platform 14 boarding door keeps its landing between the edge and the yellow line clear.
  const { flight, doors } = southFlight(14);
  const landings = doors.filter(d => d >= 55 && d < flight.w1);
  expect(landings.length).toBeGreaterThan(0);
  for (const d of landings) expect(boxes.some(b => b.u0 < island.u - 3.2 && b.w0 < d + 0.65 && b.w1 > d - 0.65), `door ${d}`).toBe(false);
});

it("turns the four lobby machines' product faces into the room and keeps their backs off the wall", async () => {
  const { group, FINISH } = await built("b1");
  const faces = productFaces(group).filter(f => Math.abs(f.y - (Y.b1 + 1.28)) < 0.05 && f.u > -77 && f.u < -72 && Math.abs(f.w - (LOBBY.w1 - 0.5)) < 1.5);
  expect(faces.length).toBe(4);
  for (const f of faces) {
    expect(Math.abs(f.nu), "product window is on the front").toBeLessThan(0.2);
    expect(f.nw, "product window faces the room, away from the wall").toBeLessThan(-0.9);
    expect(f.w, "window stands in front of the machine, in the room").toBeLessThan(LOBBY.w1 - 0.3);
  }
  const boxes = paintBoxes(group, FINISH.paint, FINISH.dark).filter(b =>
    b.u0 > -77 && b.u1 < -72 && b.w0 > LOBBY.w1 - 1.2 && b.y0 > Y.b1 - 0.1 && b.y1 < Y.b1 + 2.2);
  expect(boxes.length).toBeGreaterThan(3);
  for (const b of boxes) expect(b.w1, "cabinet stays off the wall face").toBeLessThan(LOBBY.w1 - 0.1);
});
it("keeps the coin and card panel below the lower edge of the product window", async () => {
  const { group, FINISH } = await built("b1");
  const faces = productFaces(group).filter(f => Math.abs(f.y - (Y.b1 + 1.28)) < 0.05 && f.u > -77 && f.u < -72 && Math.abs(f.w - (LOBBY.w1 - 0.5)) < 1.5);
  expect(faces.length).toBe(4);
  const windowBottom = Math.min(...faces.map(f => f.bottom));
  // Front-facing details of the lobby row: thin in w and in front of the cabinet's front face (w = LOBBY.w1 - 0.85).
  const details = paintBoxes(group, FINISH.paint, FINISH.dark).filter(b =>
    b.u0 > -77 && b.u1 < -72 && b.w0 > LOBBY.w1 - 1.2 && b.w1 < LOBBY.w1 - 0.33 && b.w1 - b.w0 < 0.02 && b.y0 > Y.b1 - 0.1 && b.y1 < Y.b1 + 2.2);
  expect(details.length).toBeGreaterThan(0);
  for (const b of details) expect(b.y1, "front panel does not reach the product window").toBeLessThanOrEqual(windowBottom);
});
