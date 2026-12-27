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
