import * as T from "three";
import { expect, it } from "vitest";
import { seibuCab } from "./seibuCab.ts";
import { seibuRetailWalk } from "./seibuRetailWalk.ts";
import { seibuFlight } from "./seibuFlight.ts";

it.each([true, false])("keeps an unbroken belt under both riders and headroom through both portals (low=%s)", low => {
  const flight = seibuFlight(T, low);
  const steps = flight.group.getObjectByName("seibu-flight-steps") as T.InstancedMesh;
  const m = new T.Matrix4(), at = new T.Vector3();
  const ray = new T.Raycaster();
  flight.group.updateMatrixWorld(true);
  let gap = 0, height = 0;
  for (const dir of [1, -1]) {
    for (let i = 0; i <= 180; i++) {
      const t = i / 20, z = dir > 0 ? .5 + t : 9.5 - t;
      const x = dir * .82, y = T.MathUtils.clamp((z - 1) * .525, 0, 4.2);
      flight.update(3.42 + t);
      let distance = Infinity, contact = 0;
      for (let j = 0; j < steps.count; j++) {
        steps.getMatrixAt(j, m);
        at.setFromMatrixPosition(m);
        const d = Math.hypot(x - at.x, z - at.z);
        if (d < distance) { distance = d; contact = at.y; }
      }
      height = Math.max(height, Math.abs(contact - y));
      gap = Math.max(distance, gap);
      if (i % 10 === 0) {
        ray.set(new T.Vector3(x, y + .2, z), new T.Vector3(0, 1, 0));
        const hit = ray.intersectObject(flight.group)[0]!;
        expect(hit.distance).toBeGreaterThan(2);
      }
    }
  }
  expect(gap).toBeLessThan(.18);
  expect(height).toBeLessThan(.13);
});

it("closes the model lift across the aperture before switching floors", () => {
  const lift = seibuCab(T, true);
  for (const open of [0, 1, 0]) {
    lift.update(open, "8F");
    lift.group.updateMatrixWorld(true);
    for (const x of [-.7, -.2, 0, .2, .7]) for (const y of [.2, 1.58, 2.15]) {
      const ray = new T.Raycaster(new T.Vector3(x, y, 1), new T.Vector3(0, 0, -1));
      expect(ray.intersectObject(lift.group).length > 0).toBe(!open);
    }
  }
});

it.each(["1F", "2F"] as const)("keeps both %s landing approaches and the central walk clear", level => {
  for (const low of [true, false]) {
    const hall = seibuRetailWalk(T, level, low);
    let triangles = 0, calls = 0, nearest = Infinity;
    hall.traverse(m => {
      if (!(m instanceof T.Mesh)) return;
      calls++;
      const geo = m.geometry, pos = geo.getAttribute("position");
      triangles += (geo.index?.count ?? pos.count) / 3;
      for (let i = 0; i < pos.count; i++) {
        const y = pos.getY(i);
        if (y > .05 && y < 2.4) nearest = Math.min(nearest, Math.abs(pos.getX(i)));
      }
    });
    console.log({ level, low, calls, triangles, nearest });
    expect(calls).toBeLessThanOrEqual(6);
    expect.soft(triangles).toBeLessThanOrEqual(low ? 32_000 : 65_000);
    expect.soft(nearest).toBeGreaterThanOrEqual(2.15);
    hall.updateMatrixWorld(true);
    for (const x of [-1.8, -.82, 0, .82, 1.8]) {
      const ray = new T.Raycaster(new T.Vector3(x, 1.58, -1), new T.Vector3(0, 0, 1));
      expect(ray.intersectObject(hall)).toHaveLength(0);
    }
  }
});
