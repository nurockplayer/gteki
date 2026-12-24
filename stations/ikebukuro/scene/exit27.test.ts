// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import * as THREE from "three";
import { expect, it } from "vitest";
import { loadBundle } from "../../../packages/godot/src/load-bundle.ts";
import { cutSceneProbe, loadScene } from "../../../packages/godot/src/route-clip-audit.ts";
import { cutStairwells, stairwellWells } from "../../../apps/web/src/explorer/stairwellCut.ts";
import { explorerTargets } from "../../../apps/web/src/explorer/raycast.ts";

it.each(["low", "high"] as const)("keeps the north-east passage and Exit 26 and 27 joints walkable with a merged shell (%s)", async quality => {
  const bundle = await loadBundle("stations/ikebukuro");
  const scene = await loadScene("ikebukuro", bundle, quality);
  const root = new THREE.Group(), geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute([0,0,0, 1,0,0, 0,1,0], 3));
  geometry.setAttribute("color", new THREE.Uint8BufferAttribute(new Uint8Array(9), 3, true));
  geometry.setAttribute("normal", new THREE.Int8BufferAttribute(new Int8Array(9), 3, true));
  const shell = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  shell.name = "greybox-shell";
  root.add(shell);
  // Reproduce the preview seam opt-in on the base station's actual slab cuts.
  const edges = ["e_27j__x27", "ne_j__x26", "n_e__ne_j"];
  scene.root.userData.stairwellCameraSeams = edges;
  const cut = cutStairwells(scene.root, stairwellWells(bundle, e => edges.includes(e.id)), {
    greyboxRoot: root, tier: quality, walkable: new Set(scene.walkable),
    collision: [...scene.walkable, ...(scene.colliders ?? []), ...(scene.cameraBlockers ?? [])],
  });
  try {
    const targets = explorerTargets([], [shell, ...cut.colliders], cut.cameraBlockers);
    const seam = cut.cameraBlockers.find(o => o.name === "greybox-stairwell-seam") as THREE.Mesh;
    expect(seam.visible).toBe(false);
    expect(targets.camera).toContain(seam);
    expect(targets.collider).not.toContain(seam);
    expect(targets.collider.some(m => m.name === "greybox-stairwell-rail")).toBe(true);
    expect(cut.walls.length).toBeGreaterThan(0);
    for (const [x,z,dx,dz,heights] of [
      [82.08,-44.46,3,-7,[31.45,31.83,32.1]],
      [101.58,-92.45,-1,1,[31.9,32.1]],
      [104.53,-111.08,3,1,[28.33]],
    ] as const) {
      const heading = new THREE.Vector3(dx,0,dz).normalize();
      for (const h of heights) for (const dir of [heading, heading.clone().negate()]) {
        const origin = new THREE.Vector3(x,h,z).addScaledVector(dir,-.4);
        const ray = new THREE.Raycaster(origin,dir,0,.8);
        // Both tiers have the 32.25 m slab. Only high has a second one
        // at 32.05 m whose 30 cm fascia reaches the 31.90 m sample.
        const hasCap = quality === "high" || h !== 31.9;
        expect(ray.intersectObjects(targets.camera, false).some(hit => hit.object === seam), `${x} / ${h}`).toBe(hasCap);
        expect(ray.intersectObjects(targets.collider, false), `${x} / ${h}`).toHaveLength(0);
      }
    }
  } finally {
    cut.dispose();
    geometry.dispose();
    shell.material.dispose();
    scene.dispose?.();
  }
}, 120_000);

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
