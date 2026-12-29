import * as THREE from "three";
import { expect, it } from "vitest";
import { loadShinjukuBundle } from "../data/bundle.ts";
import { assembleScene } from "../gteki/scene.ts";
import { withCanvasStub } from "./helpers/scene-digest.ts";

it("keeps all three rows of 453ea111 clear of the B3 header at the 10 m patrol poses, both ways", () => {
  const { bundle } = loadShinjukuBundle();
  const scene = withCanvasStub(() => assembleScene({ THREE, bundle, quality: "low" } as never));
  try {
    scene.root.updateMatrixWorld(true);
    const b3 = scene.root.getObjectByName("level-B3")!;
    const sign = scene.root.getObjectByName("sign:n:453ea111f1524cef8f3ac139bbf2e26b")!;
    const { signHalfWidthX: x, signHalfWidthZ: z, signHalfHeight: height } = sign.userData;
    const walls: THREE.Mesh[] = [];
    b3.traverseVisible((object) => {
      if (object instanceof THREE.Mesh && object.material.name === "mat.wall") walls.push(object);
    });
    const normal = new THREE.Vector3(-z, 0, x).normalize();
    // Desktop and phone camera origins at route distance 113.6 m.
    for (const eye of [new THREE.Vector3(-45.211, -21.277, -166.524), new THREE.Vector3(-44.645, -20.978, -166.620)]) {
      const side = Math.sign(normal.dot(eye.clone().sub(sign.position)));
      const face = sign.position.clone().addScaledVector(normal, side * 0.04);
      for (const row of [2 / 3, 0, -2 / 3]) {
        for (const column of [-0.85, 0, 0.85]) {
          const delta = face.clone().add(new THREE.Vector3(column * x, row * height, column * z)).sub(eye);
          const ray = new THREE.Raycaster(eye, delta.clone().normalize(), 0, delta.length() - 0.018);
          expect(ray.intersectObjects(walls, false)).toHaveLength(0);
        }
      }
    }
    // Platform side: the follow camera of the 10 m patrol frame, desktop and phone (shoulder 0.11 and 0.07 m).
    // The whole Exit row (top third of the face) and its arrow, edge to edge, against everything drawn but the board.
    const platformEyes = [new THREE.Vector3(-54.879, -22.79, -160.201), new THREE.Vector3(-54.899, -22.79, -160.235)];
    // Only meshes that reach the space between the eyes and the board can block a ray.
    const between = new THREE.Box3().setFromPoints(platformEyes).union(new THREE.Box3().setFromCenterAndSize(sign.position, new THREE.Vector3(2, 2, 2)));
    const drawn: THREE.Mesh[] = [];
    scene.root.traverseVisible((object) => {
      if (object instanceof THREE.Mesh && new THREE.Box3().setFromObject(object).intersectsBox(between)) drawn.push(object);
    });
    for (const eye of platformEyes) {
      const side = Math.sign(normal.dot(eye.clone().sub(sign.position)));
      const face = sign.position.clone().addScaledVector(normal, side * 0.04);
      for (const row of [0.98, 2 / 3, 0.35]) {
        for (const column of [-0.98, -0.5, 0, 0.5, 0.98]) {
          const delta = face.clone().add(new THREE.Vector3(column * x, row * height, column * z)).sub(eye);
          const ray = new THREE.Raycaster(eye, delta.clone().normalize(), 0, delta.length() - 0.018);
          expect(ray.intersectObjects(drawn, false).map((hit) => `${hit.object.parent?.name}/${hit.object.name} ${hit.point.toArray().map((v) => v.toFixed(2))}`)).toEqual([]);
        }
      }
    }
  } finally {
    scene.dispose();
  }
}, 180_000); // Building the scene alone takes about 75 s on a throttled, busy host.
