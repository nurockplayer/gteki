import { expect, it } from "vitest";
import * as THREE from "three";
import { loadShinjukuBundle } from "../data/bundle.ts";
import planJson from "../data/plan.json" with { type: "json" };
import { buildStation } from "../scene/build.ts";
import type { Plan } from "../scene/layout.ts";
import { withCanvasStub } from "./helpers/scene-digest.ts";

// #2378: the passage at the foot of exit 2's second flight, on the edge of the -4.05 m landing, jamb to jamb.
const OPENING = [[-57.622, 139.571], [-57.88, 140.2], [-56.559, 140.664], [-56.811, 141.38]] as const;
const FLOOR_Z = -4.05;

it("gives the passage under exit 2's second flight one lintel height across its whole width", () => {
  const station = withCanvasStub(() => buildStation(loadShinjukuBundle().bundle, planJson as unknown as Plan, { quality: "high" }));
  station.root.updateMatrixWorld(true);
  // Drawn wall triangles, in station coordinates.
  const triangles: THREE.Vector3[][] = [];
  station.root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || (mesh.material as THREE.Material).name !== "mat.wall") return;
    const position = mesh.geometry.getAttribute("position"), index = mesh.geometry.index;
    for (let i = 0; i < (index?.count ?? position.count); i += 3) {
      const t = [0, 1, 2].map((k) => {
        const v = new THREE.Vector3().fromBufferAttribute(position, index ? index.getX(i + k) : i + k).applyMatrix4(mesh.matrixWorld);
        return new THREE.Vector3(v.x, -v.z, v.y);
      });
      if (t.some((v) => v.x > -59 && v.x < -55 && v.y > 138 && v.y < 143)) triangles.push(t);
    }
  });
  const normal = new THREE.Vector3(), hit = new THREE.Vector3(), ray = new THREE.Ray();
  const undersides: number[] = [];
  for (let i = 1; i < OPENING.length; i++) {
    const [ax, ay] = OPENING[i - 1]!, [bx, by] = OPENING[i]!, L = Math.hypot(bx - ax, by - ay);
    normal.set((by - ay) / L, (ax - bx) / L, 0);
    for (let s = 0.025; s < L - 0.02; s += 0.05) {
      // Up the wall plane from head height to the first level where the wall is there.
      const at = (z: number) => {
        ray.origin.set(ax + (bx - ax) * s / L, ay + (by - ay) * s / L, z).addScaledVector(normal, -0.02);
        ray.direction.copy(normal);
        return triangles.some(([a, b, c]) => ray.intersectTriangle(a!, b!, c!, false, hit) && hit.distanceTo(ray.origin) < 0.04);
      };
      let z = FLOOR_Z + 2;
      while (z < 0 && !at(z)) z += 0.005;
      undersides.push(z);
    }
  }
  station.dispose();
  expect(undersides.length).toBeGreaterThan(50);
  expect(Math.max(...undersides) - Math.min(...undersides)).toBeLessThanOrEqual(0.01);
  expect(Math.max(...undersides)).toBeLessThan(-0.85); // the wall is there: the landing's ceiling is at -0.85 m
}, 60_000);
