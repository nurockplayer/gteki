// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import * as THREE from "three";
import { expect, it } from "vitest";
import { loadBundle } from "../../../packages/godot/src/load-bundle.ts";
import { cutSceneProbe, loadScene } from "../../../packages/godot/src/route-clip-audit.ts";

it.each(["low", "high"] as const)("keeps Exit 27's crossing slab ends in the camera probe only (%s)", async quality => {
  const bundle = await loadBundle("stations/ikebukuro");
  const scene = await loadScene("ikebukuro", bundle, quality);
  try {
    cutSceneProbe(scene, bundle, quality);
    scene.root.updateMatrixWorld(true);
    const band = scene.root.getObjectByName("greybox-stairwell-band") as THREE.Mesh;
    const view = scene.root.getObjectByName("greybox-stairwell-band-finish") as THREE.Mesh;
    expect(band.visible).toBe(false);
    expect(view.visible).toBe(true);
    expect(view.geometry.getAttribute("position")).toBe(band.geometry.getAttribute("position"));
    const line = bundle.edges.find(e => e.to === "x27")!.geometry!;
    const top = line.at(-1)!, last = line.at(-2)!;
    const camera = new THREE.PerspectiveCamera(68, 1024 / 624, .025, 900);
    camera.position.set(top.x, top.z! + 1.62, -top.y);
    const back = new THREE.Vector3(last.x - top.x, 0, top.y - last.y).normalize().setY(-.34);
    camera.lookAt(camera.position.clone().add(back));
    camera.updateMatrixWorld();
    const ray = new THREE.Raycaster();
    // Two distinct strips across the left half of the returning stair in the eye-level view.
    for (const y of [451, 506]) {
      ray.setFromCamera(new THREE.Vector2(437.5 / 512 - 1, 1 - (y + .5) / 312), camera);
      expect(ray.intersectObject(band).length, "camera at row " + y).toBeGreaterThan(0);
      expect(ray.intersectObject(view).length, "display at row " + y).toBe(0);
    }
  } finally { scene.dispose?.(); }
}, 120_000);
