// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import * as T from "three";
import { expect, it, vi } from "vitest";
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
      const ray = new T.Raycaster(point.addScaledVector(down,-1.5),down.clone());
      expect(ray.intersectObjects(physical)[0]!.distance).toBeCloseTo(1.5,4);
      // The contact shadow at the book wall floats 6 mm above the terrazzo.
      const floor = ray.intersectObject(view).find(h => !(h.object as T.Mesh<T.BufferGeometry,T.Material>).material.transparent);
      expect(floor!.distance).toBeCloseTo(1.5,4);
      ray.ray.direction.set(along.z,0,-along.x);
      for (let side=0;side<2;side++) {
        expect(ray.intersectObjects(physical)[0]!.distance).toBeCloseTo(m < .12 ? 2 : 2.3,4);
        ray.ray.direction.negate();
      }
      ray.ray.direction.copy(along);
      expect(ray.intersectObjects(physical)[0]!.distance).toBeCloseTo(end-m-.1,4);
      expect(ray.intersectObject(view)[0]!.distance).toBeGreaterThan(end-m-.6);
      ray.ray.direction.negate();
      expect(ray.intersectObject(view)).toHaveLength(0);
    }
    const resources = new Set<T.BufferGeometry | T.Material | T.Texture>();
    view.traverse(o => {
      if (!(o instanceof T.Mesh)) return;
      resources.add(o.geometry);
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
        resources.add(m);
        if (m.map) resources.add(m.map);
      }
    });
    expect([...resources].some(r => r instanceof T.Texture)).toBe(true);
    const disposed = [...resources].map(r => vi.spyOn(r,"dispose"));
    link.unload();
    link.unload();
    for (const dispose of disposed) expect(dispose).toHaveBeenCalledTimes(1);
    expect(root.children).toHaveLength(0);
    link.update(root,185);
    expect(root.children[0]).not.toBe(view);
  } finally {
    link.unload();
    physical.forEach(m => m.geometry.dispose());
    mat.dispose();
  }
});

it("cancels unfinished furnishing when B1 unloads between idle periods", () => {
  const link = seibuLink(T,27.7,true), root = new T.Group();
  let next = () => {};
  const cancel = vi.fn();
  vi.stubGlobal("requestIdleCallback", (cb: () => void) => { next = cb; return 7; });
  vi.stubGlobal("cancelIdleCallback",cancel);
  try {
    link.update(root,95);
    next();
    expect(root.children[0]?.visible).toBe(false);
    link.update(root,100);
    link.unload();
    expect(cancel).toHaveBeenCalledWith(7);
    expect(root.children).toHaveLength(0);
    link.update(root,150);
    expect(root.getObjectByName("seibu-arrival")).toBeDefined();
  } finally {
    link.unload();
    link.floor.dispose();
    link.walls.forEach(g => g.dispose());
    vi.unstubAllGlobals();
  }
});
