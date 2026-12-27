import { expect, it, vi } from "vitest";
import { buildScene } from "../../pilots/shin-koenji/gteki/scene.ts";
vi.mock("../../stations/shared/plateau-city/city.ts", () => ({
  loadCityBackdrop: async ({ THREE }: any) => ({ root: new THREE.Group(), dispose() {} }),
}));
it.each(["high", "low"] as const)("supports the cat on both visible flights without stepping the walker (%s)", async quality => {
  const THREE = await import("../../stations/shared/node_modules/three/build/three.module.js");
  const scene = await buildScene({ THREE, quality } as Parameters<typeof buildScene>[0]);
  const ray = new THREE.Raycaster();
  for (const side of [1, -1]) for (const [x, y, z] of [[-9, -4, 27], [0, -8, 5]] as const) {
    for (const [d, rise] of [[0.9, 0.162], [4.55, 1.92], [8.4, 3.362], [9.95, 4]] as const) {
      const p = new THREE.Vector3(side * x, y + rise + 0.3, side * (z + d));
      ray.set(p, new THREE.Vector3(0, -1, 0));
      p.y = ray.intersectObjects(scene.walkable)[0]!.point.y;
      if (d === 8.4) expect(p.y).toBeCloseTo(y + 3.25333, 4);
      expect(scene.catStairAt?.(p)?.height(p.x, p.z)).toBeCloseTo(y + rise, 3);
    }
  }
  expect(scene.catStairAt?.(new THREE.Vector3(-9, -4, 21))).toBeNull();
  scene.dispose?.();
});
