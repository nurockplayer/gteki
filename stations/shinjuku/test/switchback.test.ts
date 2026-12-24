import * as THREE from "three";
import { expect, it, vi } from "vitest";
import { loadShinjukuBundle } from "../data/bundle.ts";
import plan from "../data/plan.json" with { type: "json" };
import { buildLayout, type Plan } from "../scene/layout.ts";
import { mountSwitchbackReturns, switchbackReturns } from "../scene/switchback.ts";

it("fits the three E27 turns to their own landing walls without crossing a stair opening", () => {
  const layout = buildLayout(loadShinjukuBundle().bundle, plan as unknown as Plan, { pitchedCeilings: true });
  const sites = switchbackReturns(layout);
  expect(sites.map(s => s.z)).toEqual([-6.24, -4.05, -4.05, -4.05, -1.68, -1.68, -1.68]);
  const group = new THREE.Group();
  const fixture = mountSwitchbackReturns({ layout, levelGroups: new Map([["toei-nwd-m1", group]]) })!;
  expect(group.children).toEqual([fixture.mesh]);
  const { geometry, material } = fixture.mesh;
  expect(geometry.index!.count / 3).toBeLessThan(1200);
  const pos = geometry.attributes.position!;
  // Every vertex must sit on the occupied side of one of the seven measured walls.
  for (let i = 0; i < pos.count; i++) {
    const supported = sites.some(({ wall, z, length }) => {
      const dx = (wall.b.x - wall.a.x) / length, dy = (wall.b.y - wall.a.y) / length;
      const x = pos.getX(i) - wall.a.x, y = -pos.getZ(i) - wall.a.y;
      const along = x * dx + y * dy, depth = y * dx - x * dy;
      return along > .02 && along < length - .02 && depth > 0 && depth < .11 &&
        pos.getY(i) > z && pos.getY(i) < z + 1.16;
    });
    if (!supported) throw new Error("unsupported trim vertex " + i);
  }
  expect(switchbackReturns({ levels: [], runs: layout.runs })).toEqual([]);
  expect(switchbackReturns({ levels: layout.levels, runs: [] })).toEqual([]);
  const releaseGeometry = vi.spyOn(geometry, "dispose"), releaseMaterial = vi.spyOn(material, "dispose");
  fixture.dispose();
  expect(group.children).toHaveLength(0);
  expect(releaseGeometry).toHaveBeenCalledOnce();
  expect(releaseMaterial).toHaveBeenCalledOnce();
});
