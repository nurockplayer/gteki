// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
// Oblique rider's view of the in-car floor readout (2026-12-16 JST): the real portrait first-person pose (heading from the
// approach, not axis-aligned; camera 0.141 m / -0.04 m off the car centre, eye 1.62 m) with the ride-only wide lens.
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { WALKER_BODY } from "@gteki/scene-api";
import { buildConnectors } from "./greyboxConnectors.ts";
import { FOV } from "./followCamera.ts";
import { createLiftCab, nearReach, type CabFrame } from "./walkLiftCab.ts";
import { createLiftIndicator, liftRideFov, RIDE_HFOV_DEG, type IndicatorTrip } from "./walkLiftIndicator.ts";
import { createSyntheticBundle, syntheticEdge } from "../../../../packages/navigation/src/fixtures.ts";

function deckStation() {
  const station = createSyntheticBundle([
    syntheticEdge("lift", "start", "upper", { mode: "elevator", attributes: { sceneGap: true } }),
    syntheticEdge("hall-low", "start", "a", { mode: "walk" }),
    syntheticEdge("hall-high", "upper", "upper-2", { mode: "walk" }),
  ]);
  const at: Record<string, { x: number; y: number; z: number }> = { start: { x: 0, y: 0, z: 0 }, upper: { x: 0, y: 0, z: 4 }, a: { x: 3, y: 0, z: 0 }, "upper-2": { x: 0.6, y: 3, z: 4 } };
  for (const node of station.nodes) if (at[node.id]) node.position = at[node.id]!;
  return station;
}
const SHAFT = { x: -3.94, z: -3.67 };
const DECK_Y = -9.3;
const W = 320, H = 640;
const trip = (fromY: number, toY: number, label: string, ja: string): IndicatorTrip => ({ from: { y: fromY }, to: { y: toY, names: [{ lang: "ja", text: ja }, { lang: "en", text: label }] } });
const verts = (m: THREE.Mesh, count: number) => {
  const a = m.geometry.getAttribute("position") as THREE.BufferAttribute, out: THREE.Vector3[] = [];
  for (let i = 0; i < Math.min(count, a.count); i++) out.push(new THREE.Vector3().fromBufferAttribute(a, i));
  return out;
};

describe("ride lens", () => {
  it("is a 50 to 54 degree horizontal field on a 1:2 portrait, never narrower than the normal lens", () => {
    const v = liftRideFov(W / H, FOV.firstPerson), h = 2 * Math.atan(Math.tan(v * Math.PI / 360) * (W / H)) * 180 / Math.PI;
    expect(h).toBeGreaterThanOrEqual(50);
    expect(h).toBeLessThanOrEqual(54);
    expect(RIDE_HFOV_DEG).toBeGreaterThanOrEqual(50);
    expect(liftRideFov(0.3, 40)).toBeLessThanOrEqual(100);
    expect(liftRideFov(0.5, 120)).toBe(120);
  });
  it("leaves landscape, desktop and square frames alone", () => {
    for (const aspect of [1, 1.6, 16 / 9, 0, NaN]) expect(liftRideFov(aspect, FOV.firstPerson)).toBe(FOV.firstPerson);
  });
});

describe("oblique rider view in a 320x640 portrait frame", () => {
  const headings = [
    { name: "down", dir: new THREE.Vector3(0.095, 0, -0.995), wall: "z", label: "B1", ja: "地下1階", from: 0, to: -9.3 },
    { name: "up", dir: new THREE.Vector3(-0.975, 0, 0.22), wall: "x", label: "1F", ja: "1階", from: -9.3, to: 0 },
  ] as const;

  it.each(headings)("reads $label inside the frame and above the bottom controls heading $name", ({ dir, wall, label, ja, from, to }) => {
    const station = deckStation(), mesh = buildConnectors(station, () => true, { hasFloor: () => false, nearMesh: () => false }, "high").liftDecks!.mesh;
    const cab = createLiftCab(mesh)!, panel = createLiftIndicator(cab)!;
    const camera = new THREE.PerspectiveCamera(liftRideFov(W / H, FOV.firstPerson), W / H, 0.05, 1000);
    camera.position.set(SHAFT.x + 0.141, DECK_Y + 1.62, SHAFT.z - 0.04);
    camera.lookAt(camera.position.clone().add(dir.clone().normalize()));
    camera.updateMatrixWorld(true);
    cab.step(Object.assign(cab.frame, { centre: SHAFT, deckY: DECK_Y, actor: SHAFT, radius: WALKER_BODY.radiusM, camera: camera.position, nearReach: nearReach(camera.fov, camera.aspect, camera.near), remainingS: 10, dt: 1, snap: true } satisfies CabFrame));
    expect(cab.sealedView(camera.position, nearReach(camera.fov, camera.aspect, camera.near))).toBe(true);
    expect(panel.update(cab, trip(from, to, label, ja))).toBe(true);
    panel.object.updateMatrixWorld(true);
    const { reach } = cab.layout;
    const facing = (v: THREE.Vector3) => wall === "z" ? v.z - SHAFT.z < -reach : v.x - SHAFT.x < -reach;
    const all = verts(panel.glyphs, panel.glyphs.geometry.drawRange.count).map((v) => v.applyMatrix4(panel.object.matrixWorld));
    const quads: THREE.Vector3[][] = [];
    for (let i = 0; i < all.length; i += 6) if (facing(all[i]!)) quads.push(all.slice(i, i + 6).map((v) => v.clone().project(camera)));
    expect(quads.length).toBeGreaterThan(20);
    for (const q of quads) for (const v of q) {
      expect(Math.abs(v.x)).toBeLessThan(0.92);
      expect(Math.abs(v.y)).toBeLessThan(0.9);
      expect(v.z).toBeGreaterThan(-1);
      expect(v.z).toBeLessThan(1);
    }
    // Bottom 20% of the frame belongs to the ride status and the controls.
    expect(Math.min(...quads.flatMap((q) => q.map((v) => v.y)))).toBeGreaterThan(-0.6);
    // An oblique view projects one row to different heights across the panel. Measure
    // pitch down each physical LED column, preserving the actual projected spacing.
    const columns = new Map<string, number[]>();
    for (let i = 0; i < all.length; i += 6) {
      const dot = all[i]!;
      if (!facing(dot)) continue;
      const key = (wall === "z" ? dot.x : dot.z).toFixed(5);
      const tops = columns.get(key) ?? [];
      tops.push(Math.max(...all.slice(i, i + 6).map((v) => v.clone().project(camera).y)));
      columns.set(key, tops);
    }
    const gaps = [...columns.values()].flatMap((tops) => {
      tops.sort((a, b) => a - b);
      return tops.slice(1).map((y, i) => (y - tops[i]!) * H / 2);
    });
    expect(gaps.length).toBeGreaterThan(10);
    expect(Math.min(...gaps)).toBeGreaterThan(2.5);
    panel.dispose();
    cab.dispose();
  });
});
