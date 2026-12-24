// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import * as THREE from "three";
import { expect, it } from "vitest";
import { galleryEyewear } from "./gallery-eyewear.ts";

const FLOOR = 18.5;
const EAST = { x: -158.43, z: -5.3, facing: 1 }, WEST = { x: -153.87, z: -9.4, facing: -1 };
// frontage-display.ts's two fallback shelves: the board tops; each spans w -1.29 to -0.59 and u within 1.67.
const TOPS = [0.6525, 1.2925], RISER = 0.05;
type Bay = typeof EAST;

/** Bay coordinates: u along the shelf, v above the floor, w toward the shopper. */
const world = (bay: Bay, u: number, v: number, w: number) =>
  new THREE.Vector3(bay.x + bay.facing * w, FLOOR + v, bay.z - bay.facing * u);
/** A point in the frame of stand k (0 to 4), which is turned 0.42 rad to alternate sides. */
const onStand = (bay: Bay, k: number, u: number, v: number, w: number) => {
  const yaw = k % 2 ? 0.42 : -0.42, cos = Math.cos(yaw), sin = Math.sin(yaw);
  return world(bay, (k - 2) * 0.62 + u * cos + w * sin, v, -0.76 - u * sin + w * cos);
};
const cast = (mesh: THREE.Mesh, from: THREE.Vector3, direction: THREE.Vector3) => {
  mesh.updateMatrixWorld();
  return new THREE.Raycaster(from, direction).intersectObject(mesh);
};

it("is one finite mesh within the triangle budget", () => {
  const mesh = galleryEyewear(THREE, FLOOR, [EAST, WEST]);
  expect(mesh.children).toHaveLength(0);
  expect(mesh.geometry.groups).toHaveLength(0);
  expect(mesh.material).toBeInstanceOf(THREE.MeshStandardMaterial);
  const { position, normal, color } = mesh.geometry.attributes;
  for (const attribute of [position!, normal!, color!]) {
    expect(attribute.count).toBe(position!.count);
    expect(Array.from(attribute.array).every(Number.isFinite)).toBe(true);
  }
  const triangles = mesh.geometry.index!.count / 3 / 2;
  expect(triangles).toBeGreaterThan(3000);
  expect(triangles).toBeLessThan(4500);
});

it.each([["east", EAST], ["west", WEST]] as const)("stays on both shelves of a bay facing %s", (_, bay) => {
  const p = galleryEyewear(THREE, FLOOR, [bay]).geometry.getAttribute("position");
  const heights: number[][] = [[], []];
  for (let i = 0; i < p.count; i++) {
    const w = (p.getX(i) - bay.x) * bay.facing, u = Math.abs(p.getZ(i) - bay.z), v = p.getY(i) - FLOOR;
    expect(w).toBeGreaterThan(-1.29);
    expect(w).toBeLessThan(-0.59);
    expect(u).toBeLessThan(1.67);
    heights[v < 1.2275 ? 0 : 1]!.push(v);
  }
  heights.forEach((row, i) => {
    expect(Math.min(...row), "the riser stands on the shelf").toBeCloseTo(TOPS[i]!, 4);
    expect(Math.max(...row) - TOPS[i]!, "clear of the shelf or fascia above").toBeLessThan(0.35);
  });
});

it.each([["east", EAST], ["west", WEST]] as const)("winds every face outward on a bay facing %s", (_, bay) => {
  const { attributes, index } = galleryEyewear(THREE, FLOOR, [bay]).geometry;
  const at = (name: string, i: number) => new THREE.Vector3().fromBufferAttribute(attributes[name]!, index!.getX(i));
  let inward = 0;
  for (let i = 0; i < index!.count; i += 3) {
    const a = at("position", i), face = at("position", i + 1).sub(a).cross(at("position", i + 2).sub(a));
    if (!(face.dot(at("normal", i)) > 0)) inward++;
  }
  expect(inward).toBe(0);
});

it.each([["east", EAST], ["west", WEST]] as const)("carries each bridge on its stand and the stand on the riser, facing %s", (_, bay) => {
  const mesh = galleryEyewear(THREE, FLOOR, [bay]), down = new THREE.Vector3(0, -1, 0);
  for (const top of TOPS) for (let k = 0; k < 5; k++) {
    const nose = cast(mesh, onStand(bay, k, 0.001, top + 0.4, -0.001), down).map(hit => hit.point.y - FLOOR);
    expect(nose[0]! - nose[1]!, "bridge thickness, with no gap under it").toBeLessThan(0.012);
    expect(nose[0]! - top, "bridge height").toBeGreaterThan(0.2);
    const foot = cast(mesh, onStand(bay, k, 0.012, top + 0.4, -0.07), down).map(hit => hit.point.y - FLOOR - top - RISER);
    expect(foot[0], "base plate").toBeCloseTo(0.012, 4);
    expect(foot[1], "contact shade").toBeCloseTo(0.0015, 4);
    expect(foot[2], "riser").toBeCloseTo(0, 4);
  }
});

it.each([["east", EAST], ["west", WEST]] as const)("shows open round lenses and tinted sunwear to a shopper facing %s bays", (_, bay) => {
  const mesh = galleryEyewear(THREE, FLOOR, [bay]);
  const away = new THREE.Vector3(-bay.facing, 0, 0);
  const look = (k: number, u: number, v: number) => {
    const lens = onStand(bay, k, u, TOPS[1]! + RISER + 0.15 + v, 0);
    return cast(mesh, lens.addScaledVector(away, -2), away);
  };
  // Upper shelf: stand 0 is round and clear, stand 2 is sunwear.
  for (const [du, dv] of [[0, 0], [-0.025, 0], [0.025, 0], [0, -0.03]] as const) {
    expect(look(0, -0.057 + du, dv), "an open lens").toHaveLength(0);
  }
  expect(look(0, -0.057, -0.042), "its rim").not.toHaveLength(0);
  const [tint] = look(2, -0.063, 0);
  const tone = mesh.geometry.getAttribute("color");
  expect(tone.getX(tint!.face!.a), "dark against the pale wall").toBeLessThan(0.25);
});
