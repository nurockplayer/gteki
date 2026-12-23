// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import * as T from "three";
import { expect, it } from "vitest";
import { seibuLink } from "./seibuLink.ts";
import { alongLink, hallDepth, linkYaw, passageLength } from "./seibuLinkPlan.ts";

it.each([true,false])("keeps the B1 spine clear, supported and enclosed in both directions (low %s)", low => {
  const link = seibuLink(T,27.7,low), root = new T.Group();
  const end = passageLength+hallDepth;
  link.update(root,80);
  expect(root.children).toHaveLength(0);
  link.update(root,155);
  root.updateMatrixWorld(true);
  const view = root.getObjectByName("seibu-b1-link")!;
  const down = new T.Vector3(0,-1,0), along = new T.Vector3(Math.sin(linkYaw),0,Math.cos(linkYaw));
  const mat = new T.MeshBasicMaterial({side:T.DoubleSide});
  const physical = [link.floor,...link.walls].map(g=>new T.Mesh(g,mat));
  try {
    for (const m of [.1,passageLength-.1,passageLength+.1,end-.5]) {
      const [x,z] = alongLink(m), point = new T.Vector3(x,27.7,z);
      expect(link.contains(point)).toBe(true);
      expect(link.contains(point.clone().addScaledVector(down,4.5))).toBe(false);
      const ray = new T.Raycaster(point.addScaledVector(down,-1.5),down);
      expect(ray.intersectObjects(physical)[0]!.distance).toBeCloseTo(1.5,4);
      expect(ray.intersectObject(view)[0]!.distance).toBeCloseTo(1.5,2);
      ray.ray.direction.set(along.z,0,-along.x);
      for (let side=0;side<2;side++) {
        expect(ray.intersectObjects(physical)[0]!.distance).toBeCloseTo(m < .12 ? 2 : 2.3,4);
        ray.ray.direction.negate();
      }
      ray.ray.direction.copy(along);
      expect(ray.intersectObjects(physical)[0]!.distance).toBeCloseTo(end-m,4);
      expect(ray.intersectObject(view)[0]!.distance).toBeGreaterThan(end-m-.6);
      ray.ray.direction.negate();
      expect(ray.intersectObject(view)).toHaveLength(0);
    }
    link.unload();
    expect(root.children).toHaveLength(0);
    link.update(root,185);
    expect(root.children[0]).not.toBe(view);
  } finally {
    link.unload();
    physical.forEach(m => m.geometry.dispose());
    mat.dispose();
  }
});
