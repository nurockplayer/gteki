import * as THREE from "three";
import { expect, it, vi } from "vitest";
import type { SceneContext } from "../../../packages/scene-api/src/index.ts";
import { loadCityBackdrop } from "./city.ts";

it("loads only the exterior shells, applies both façade materials and releases them", async () => {
  const scene = new THREE.Group();
  const meshes = ["walls", "roofs"].map(name => {
    const mesh = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshStandardMaterial());
    mesh.name = name;
    scene.add(mesh);
    return mesh;
  });
  const loadGlb = vi.fn(async () => ({ scene }));
  const { root, dispose } = await loadCityBackdrop({ THREE, loadGlb } as unknown as SceneContext);
  expect(loadGlb.mock.calls).toEqual([["assets/city.glb"]]);
  expect(root.children).toEqual([scene]);
  expect(meshes.map(m => m.material.name)).toEqual(["facade", "roof"]);
  const released = vi.fn();
  for (const m of meshes) {
    expect(m.material.vertexColors).toBe(true);
    m.geometry.addEventListener("dispose", released);
    m.material.addEventListener("dispose", released);
  }
  new THREE.Group().add(root);
  dispose();
  expect(root.parent).toBeNull();
  expect(released).toHaveBeenCalledTimes(4);
});
