// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { mountLevelInk } from "./levelInk.ts";
import type { LevelRoute } from "./levelRoute.ts";

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const A = [v(0, 2, 0), v(10, 2, 0), v(10, 2.5, 8)];
const B = [v(0, -4, 0), v(10, -4, 0)];
const landing = (at: THREE.Vector3): LevelRoute["landings"][number] => ({ at, mode: "stairs" as LevelRoute["landings"][number]["mode"], direction: "up", travel: "leave" });

function mount(runs: THREE.Vector3[][], landings: LevelRoute["landings"] = [], detail = false) {
  const scene = new THREE.Scene();
  const ink = mountLevelInk(scene, { runs, landings }, detail);
  const group = scene.getObjectByName("gteki:level-route") as THREE.Group | undefined;
  return { scene, ink, group, mesh: group?.children[0] as THREE.Mesh | undefined };
}
const count = (m?: THREE.Mesh) => m?.geometry.getAttribute("position").count ?? 0;

describe("mountLevelInk", () => {
  it("adds one marked, unpickable draw and disposes idempotently", () => {
    const { scene, ink, group, mesh } = mount([A], [landing(A[2]!)]);
    expect(group!.children).toHaveLength(1);
    expect(mesh!.renderOrder).toBeGreaterThan(4);
    const hits: THREE.Intersection[] = [];
    mesh!.raycast(new THREE.Raycaster(), hits);
    expect(hits).toHaveLength(0);
    expect((mesh!.material as THREE.Material).depthWrite).toBe(false);
    let freed = 0;
    mesh!.geometry.addEventListener("dispose", () => freed++);
    ink.dispose(); ink.dispose();
    expect(scene.getObjectByName("gteki:level-route")).toBeUndefined();
    expect(freed).toBe(1);
  });

  it("keeps runs on separate storeys unconnected and keeps real heights", () => {
    const both = count(mount([A, B]).mesh);
    expect(both).toBe(count(mount([A]).mesh) + count(mount([B]).mesh));
    const pos = mount([B]).mesh!.geometry.getAttribute("position");
    for (let i = 0; i < pos.count; i++) expect(pos.getY(i) - -4).toBeGreaterThan(0), expect(pos.getY(i) + 4).toBeLessThan(0.2);
  });

  it("draws white-cased blue ink with white landing cores, smaller in detail", () => {
    const { mesh } = mount([A], [landing(A[0]!)]);
    const col = mesh!.geometry.getAttribute("color");
    const blue = new THREE.Color(0x087dff);
    const seen = new Set<string>();
    for (let i = 0; i < col.count; i++) seen.add(`${col.getX(i).toFixed(3)},${col.getY(i).toFixed(3)},${col.getZ(i).toFixed(3)}`);
    expect(seen).toEqual(new Set(["1.000,1.000,1.000", `${blue.r.toFixed(3)},${blue.g.toFixed(3)},${blue.b.toFixed(3)}`]));
    const width = (m?: THREE.Mesh) => { const b = new THREE.Box3().setFromBufferAttribute(m!.geometry.getAttribute("position") as THREE.BufferAttribute); return b.max.z - b.min.z; };
    expect(width(mount([[v(0, 0, 0), v(10, 0, 0)]], [], true).mesh)).toBeLessThan(width(mount([[v(0, 0, 0), v(10, 0, 0)]]).mesh) / 3);
  });

  it("ignores runs that are too short, repeated or non-finite", () => {
    const { group } = mount([[v(0, 0, 0)], [v(1, 1, 1), v(1, 1, 1)], [v(0, 0, 0), v(Number.NaN, 0, 0)]]);
    expect(group!.children).toHaveLength(0);
  });
});
