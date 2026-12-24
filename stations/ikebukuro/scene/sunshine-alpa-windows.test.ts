import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";
import { ALPA_WINDOWS as A, buildAlpaWindows } from "./sunshine-alpa-windows.ts";
import { sunshinePoint } from "./sunshine-observatory-arcade.ts";

type Mesh = THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
const EPS = 1e-4;

/** World position back to plan axes [u, y, v]. */
function plan(p: THREE.Vector3): THREE.Vector3 {
  const [x0, z0] = sunshinePoint(0, 0), scale = 0.55 ** 2 + 0.835 ** 2;
  const x = p.x - x0, z = p.z - z0;
  return new THREE.Vector3((-0.55 * x + 0.835 * z) / scale, p.y, (0.835 * x + 0.55 * z) / scale);
}

describe.each([["high", false, 45_000], ["low", true, 24_000]] as const)("ALPA window islands, %s tier", (_tier, low, limit) => {
  const built = buildAlpaWindows(THREE, low), meshes = built.root.children as Mesh[];
  built.root.updateMatrixWorld(true);
  const islands = [A.left, A.right].map(() => new THREE.Box3());
  let count = 0, strays = 0;
  // Area of the opaque faces lying on or just inside each outer side, seen from outside.
  const facing = { hall: [0, 0], rear: [0, 0], start: [0, 0], finish: [0, 0], top: [0, 0] };
  for (const mesh of meshes) {
    const position = mesh.geometry.getAttribute("position"), index = mesh.geometry.index!;
    count += index.count / 3;
    for (let i = 0; i < index.count; i += 3) {
      const world = [0, 1, 2].map((k) => new THREE.Vector3().fromBufferAttribute(position, index.getX(i + k)).applyMatrix4(mesh.matrixWorld));
      const [a, b, c] = world.map(plan) as [THREE.Vector3, THREE.Vector3, THREE.Vector3];
      const k = a.x < -17 ? 0 : 1, [u0, u1] = k ? A.right : A.left;
      for (const p of [a, b, c]) {
        islands[k]!.expandByPoint(p);
        const inside = p.x >= u0 - EPS && p.x <= u1 + EPS && p.z >= A.v[0] - EPS && p.z <= A.v[1] + EPS && p.y >= A.floor - EPS && p.y <= A.top + EPS;
        if (!inside) strays++;
      }
      if (mesh !== meshes[0]) continue;
      const triangle = new THREE.Triangle(...(world as [THREE.Vector3, THREE.Vector3, THREE.Vector3])), area = triangle.getArea();
      const n = triangle.getNormal(new THREE.Vector3()), toU = n.x * -0.55 + n.z * 0.835, toV = n.x * 0.835 + n.z * 0.55;
      const near = (axis: "x" | "y" | "z", at: number, by: number) => [a, b, c].every((p) => Math.abs(p[axis] - at) < by);
      const inward = k ? -1 : 1, front = k ? u0 : u1, back = k ? u1 : u0;
      if (toU * inward > 0.99 && near("x", front, 1.76)) facing.hall[k]! += area;
      if (toU * inward < -0.99 && near("x", back, 0.27)) facing.rear[k]! += area;
      if (toV < -0.99 && near("z", A.v[0], 0.57)) facing.start[k]! += area;
      if (toV > 0.99 && near("z", A.v[1], 0.57)) facing.finish[k]! += area;
      if (n.y > 0.99 && near("y", A.top, EPS)) facing.top[k]! += area;
    }
  }

  it("draws both islands in two calls within budget", () => {
    expect(meshes.map((m) => m.name)).toEqual(["sunshine-alpa-windows-joinery", "sunshine-alpa-windows-glass"]);
    expect(count).toBeGreaterThan(5000);
    expect(count).toBeLessThanOrEqual(limit);
    for (const mesh of meshes) expect(mesh.userData.astraSkin).toBe(false);
  });

  it("fills the two assigned rectangles exactly and nothing outside them", () => {
    expect(strays).toBe(0);
    [A.left, A.right].forEach(([u0, u1], k) => {
      const { min, max } = islands[k]!;
      [[min.x, u0], [max.x, u1], [min.z, A.v[0]], [max.z, A.v[1]], [max.y, A.top], [min.y, A.floor]]
        .forEach(([got, want]) => expect(got).toBeCloseTo(want!, 3));
    });
  });

  it("closes every side with faces turned outward", () => {
    for (const k of [0, 1]) {
      expect(facing.top[k]).toBeGreaterThan(21 * 4.4 * 0.99);
      for (const [side, long] of [["hall", 21], ["rear", 21], ["start", 4.4], ["finish", 4.4]] as const) {
        expect(facing[side][k], side).toBeGreaterThan(long * 3.15 * 0.9);
      }
    }
  });

  it("releases what it made", () => {
    const b = buildAlpaWindows(THREE, low), parent = new THREE.Group().add(b.root), own = b.root.children as Mesh[];
    const spies = [...own.flatMap((m) => [vi.spyOn(m.geometry, "dispose"), vi.spyOn(m.material, "dispose")]), vi.spyOn(own[0]!.material.map!, "dispose")];
    b.dispose();
    for (const spy of spies) expect(spy).toHaveBeenCalledTimes(1);
    expect(parent.children).toHaveLength(0);
  });
});
