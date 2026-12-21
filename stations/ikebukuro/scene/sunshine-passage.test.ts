// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import * as THREE from "three";
import { afterEach, expect, it, vi } from "vitest";
import { passage, passagePlan, westDoor } from "./sunshine-passage-plan.ts";
import { buildSunshinePassage } from "./sunshine-passage.ts";

afterEach(() => vi.unstubAllGlobals());

it.each(["low", "high"] as const)("keeps a clear, supported walking lane from the entrance to B1 (%s)", quality => {
  vi.stubGlobal("document", { createElement: () => ({ getContext: () => null }) });
  const scene = buildSunshinePassage({ THREE, quality });
  const nodes = passagePlan().nodes.map(({ position: p }) => new THREE.Vector3(p.x, p.z!, -p.y));
  const down = new THREE.Vector3(0,-1,0), up = new THREE.Vector3(0,1,0);
  const ray = new THREE.Raycaster();
  try {
    scene.approach(new THREE.Vector3(-14,29,-70));
    expect(scene.root.getObjectByName("sunshine-entry")).toBeUndefined();
    scene.approach(new THREE.Vector3(360,33,-14));
    expect(scene.root.getObjectByName("sunshine-entry")).toBeDefined();
    expect(scene.root.getObjectByName("ikebukuro-sunshine-gallery")).toBeUndefined();
    scene.approach(new THREE.Vector3(515,29,-29));
    expect(scene.root.getObjectByName("ikebukuro-sunshine-gallery")?.visible).toBe(true);
    scene.root.updateMatrixWorld();
    // The first link from the underpass belongs to the existing street.
    for (let i = 1; i < nodes.length-1; i++) {
      const a = nodes[i]!, b = nodes[i+1]!, dir = b.clone().sub(a).normalize();
      const samples = Math.ceil(a.distanceTo(b) / .08);
      for (const offset of [-.25,0,.25]) {
        const side = new THREE.Vector3(-dir.z,0,dir.x).normalize().multiplyScalar(offset);
        ray.set(a.clone().add(side).addScaledVector(up,.5),dir);
        ray.far = a.distanceTo(b);
        expect(ray.intersectObjects(scene.colliders)).toHaveLength(0);
        for (let j = 0; j < samples; j++) {
          const p = a.clone().lerp(b,(j+.5)/samples).add(side);
          ray.set(p.clone().addScaledVector(up,.5),down);
          ray.far = .51;
          const floor = ray.intersectObjects(scene.walkable)[0];
          expect(floor?.point.y).toBeCloseTo(p.y,3);
          if (i > 1 || j > samples*.76) {
            ray.set(p,up);
            ray.far = 4;
            expect(ray.intersectObjects(scene.cameraBlockers)[0]?.distance).toBeGreaterThan(3);
          }
        }
      }
    }
    const [x,z] = passage.at(0,18);
    expect(passage.byFlight(x,29,z)).toBe(true);
    expect(passage.byFlight(515,29,-29)).toBe(false);
    for (const dir of [new THREE.Vector3(0,0,1),new THREE.Vector3(1,0,0)]) {
      ray.set(new THREE.Vector3(584,passage.level+.45,-29), dir);
      ray.far = 3.05;
      expect(ray.intersectObjects(scene.colliders)[0]?.distance).toBeGreaterThan(2.6);
    }
    // The passage supports the entire door even on the far side of the seam.
    for (const u of [-1.7,0,1.7]) for (const v of [-.05,0,.04]) {
      const [x,z] = westDoor;
      ray.set(new THREE.Vector3(x-.55*u+.835*v,passage.level+.5,z+.835*u+.55*v),down);
      ray.far = .51;
      expect(ray.intersectObjects(scene.walkable)[0]?.point.y).toBeCloseTo(passage.level,3);
    }
    // Walk around the desk, never through the counter or the moving walk.
    for (const [x0,limit] of [[584,10.5],[581,2.64],[586.5,2.64]] as const) {
      ray.set(new THREE.Vector3(x0,passage.level+.45,-29), new THREE.Vector3(0,0,-1));
      ray.far = 11;
      expect(ray.intersectObjects(scene.colliders)[0]?.distance).toBeCloseTo(limit,2);
    }
  } finally {
    scene.dispose();
  }
});
