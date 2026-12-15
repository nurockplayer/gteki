// The rally street finish must keep the Exit 1 handrail's opening-shot near clip (#2251), or the rail crosses the cat.
import * as THREE from "three";
import { expect, it } from "vitest";
import { dressShinjukuStreet } from "./astraShinjukuStreet.ts";
import { collectOpeningClips, setOpeningNearClip } from "./followCamera.ts";

it("keeps the Exit 1 handrail near clip through the rally finish swap", () => {
  const clip = new THREE.Plane(new THREE.Vector3(0, 1, 0), 1e6);
  const trim = new THREE.MeshStandardMaterial({ name: "gteki_exit1_trim" });
  trim.clippingPlanes = [clip];
  trim.userData.openingNearClip = clip;
  const rail: THREE.Mesh = new THREE.Mesh(new THREE.BoxGeometry(), trim);
  const kit = new THREE.Group();
  kit.name = "exit1-baked-look";
  kit.add(rail, new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial({ name: "gteki_exit1_steel" })));
  const surface = new THREE.Group();
  surface.name = "surface-render-only";
  surface.add(kit);
  const root = new THREE.Group();
  root.add(surface);

  const undo = dressShinjukuStreet(root, new THREE.PerspectiveCamera(), "", false);
  expect(rail.material).not.toBe(trim);
  expect(collectOpeningClips(root)).toEqual([clip]);

  // The swapped shader reads the live plane: a camera at the origin looking down -z clips everything nearer than 1.6 m.
  const camera = new THREE.PerspectiveCamera();
  camera.updateMatrixWorld(true);
  setOpeningNearClip([clip], camera);
  const { uniforms, fragmentShader } = rail.material as THREE.ShaderMaterial;
  const side = (p: THREE.Vector3) => (uniforms.clipN!.value as THREE.Vector3).dot(p) + (uniforms.clipC!.value as number);
  expect(fragmentShader).toContain("discard");
  expect(side(new THREE.Vector3(0, 0, -1))).toBeLessThan(0);
  expect(side(new THREE.Vector3(0, 0, -2))).toBeGreaterThan(0);
  setOpeningNearClip([clip], null);
  expect(side(new THREE.Vector3(0, 0, -1))).toBeGreaterThan(0);

  undo?.();
  expect(rail.material).toBe(trim);
});
