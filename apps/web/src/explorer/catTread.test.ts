import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { landingStairs } from "../../../../stations/shared/catalog-placement.ts";
import { loadGlbAvatar } from "./avatarGlb.ts";
import { fitCatToTreads } from "./avatarMotion.ts";

it("keeps the animated cat clear of the step edge in both directions and when stopped", async () => {
  const bytes = readFileSync(new URL("../../public/avatars/cat.glb", import.meta.url));
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  loader.register(() => ({ name: "geometryOnly", loadTexture: async () => new THREE.Texture() }));
  const rig = await loadGlbAvatar("cat", { quality: "high", cat: true, heightM: 0.345,
    loader: { loadAsync: () => loader.parseAsync(new Uint8Array(bytes).buffer, "") } });
  const body = new THREE.Group(), p = body.position, v = new THREE.Vector3();
  body.add(rig.root);
  const cat = rig.root.getObjectByName("VIS_cat") as THREE.SkinnedMesh;
  const flight = landingStairs([new THREE.Matrix4().makeRotationY(Math.PI).setPosition(-9, -4, 27)]);
  let worst = 1, gap = 0, jump = 0;
  for (const [yaw, speed] of [[0, 0], [0, 1.45], [Math.PI, 1.45], [Math.PI / 2, 0]] as const) {
    body.rotation.y = yaw;
    let last: number | undefined;
    for (let j = 0; j <= 60; j++) {
      const d = 8.4 + (j - 30) * (yaw === Math.PI ? 1 : -1) * 0.02;
      p.set(-9, -2.08 + (d - 5.9) * 0.16 / 0.3, 27 + d);
      rig.update(1 / 60, speed);
      rig.root.position.y = 0;
      const stair = flight(p)!;
      fitCatToTreads(rig.root, stair, p, yaw);
      body.updateMatrixWorld(true);
      let min = 1;
      for (let i = 0; i < cat.geometry.getAttribute("position").count; i++) {
        cat.getVertexPosition(i, v).applyMatrix4(cat.matrixWorld);
        min = Math.min(min, v.y - stair.height(v.x, v.z));
      }
      const y = p.y + rig.root.position.y;
      if (last !== undefined) jump = Math.max(jump, Math.abs(y - last));
      last = y;
      worst = Math.min(worst, min);
      gap = Math.max(gap, min);
    }
  }
  rig.dispose();
  expect(worst).toBeGreaterThan(-0.002);
  expect(gap).toBeLessThan(0.045);
  expect(jump).toBeLessThan(0.06);
});
