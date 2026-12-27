import { expect, it } from "vitest";
import { stationKit } from "../../pilots/shin-koenji/scene/kit.ts";

it.each(["high", "low"] as const)("shares platform resources across sections and places each support once (%s)", async quality => {
  const THREE = await import("../../stations/shared/node_modules/three/build/three.module.js");
  const { parts } = await stationKit({ THREE, quality } as Parameters<typeof stationKit>[0]);
  for (const key of ["column", "doors", "edge"]) {
    const [middle, east, west] = ["", " east", " west"].map(end => parts.get(key + end)!.children);
    for (const group of [east!, west!]) {
      expect(group).toHaveLength(middle!.length);
      group.forEach((part, i) => {
        const a = part as any, b = middle![i] as any;
        expect(a.geometry === b.geometry && a.material === b.material).toBe(true);
      });
    }
    if (key === "column") expect([middle, east, west].reduce((n, group) => n + (group![0] as any).count, 0)).toBe(24);
  }
});

it.each(["high", "low"] as const)("submits only nearby tactile relief on the camera floor (%s)", async quality => {
  const THREE = await import("../../stations/shared/node_modules/three/build/three.module.js");
  const kit = await stationKit({ THREE, quality } as Parameters<typeof stationKit>[0]);
  function submitted(x: number, y: number, z: number, floor: number) {
    kit.updateRelief(x, y, z);
    let triangles = 0;
    kit.root.traverseVisible((mesh: any) => {
      if (mesh.name !== "tactile relief") return;
      const m = new THREE.Matrix4();
      mesh.getMatrixAt(0, m);
      expect(m.elements[13]).toBeCloseTo(floor, 1);
      const g = mesh.geometry;
      triangles += mesh.count * Math.min(g.index.count, g.drawRange.count) / 3;
    });
    return triangles;
  }
  for (const x of [-52, 22, 52]) {
    const platform = submitted(x, -2.4, 7.55, -4);
    expect(platform).toBeGreaterThan(0);
    expect(platform).toBeLessThan(30000);
  }
  expect(submitted(-9, 1.6, 43, 0)).toBeGreaterThan(0);
  expect(submitted(0, -6.48, 3, -8)).toBeGreaterThan(0);
  expect(submitted(22, 1.6, 7.55, 0)).toBe(0);
  expect(submitted(22, -6.48, 7.55, -8)).toBe(0);
});
