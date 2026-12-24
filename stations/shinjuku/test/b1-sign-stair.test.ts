import * as THREE from "three";
import { expect, it } from "vitest";
import { cutStairwells, stairwellWells } from "../../../apps/web/src/explorer/stairwellCut.ts";
import { loadShinjukuBundle } from "../data/bundle.ts";
import { assembleScene } from "../gteki/scene.ts";
import { withCanvasStub } from "./helpers/scene-digest.ts";

it("keeps the B1 flight beside sign 2d2bc35b free of a detached slab band inside its treads", () => {
  const { bundle } = loadShinjukuBundle();
  const scene = withCanvasStub(() => assembleScene({ THREE, bundle, quality: "low" } as never));
  const wells = stairwellWells(bundle, edge => edge.id === "e:c2c4ebb36e374e1da3dde94d3a5257d6");
  const cut = cutStairwells(scene.root, wells, { tier: "low", walkable: new Set(scene.walkable) });
  try {
    // Six metres before the sign, the grey face crosses the flight at this recorded point.
    const eye = new THREE.Vector3(-25.60, -7.40, -179.82);
    const face = new THREE.Vector3(-14.285, -7.04, -183.50);
    const ray = new THREE.Raycaster(eye, face.clone().sub(eye).normalize(), 0, eye.distanceTo(face) + 0.05);
    const band = cut.finish?.getObjectByName("greybox-stairwell-band");
    expect(band ? ray.intersectObject(band) : []).toHaveLength(0);

    // The phone still shows a dark triangle here between a tread and the side panel.
    const side = new THREE.Vector3(-13.41, -7.07, -183.973);
    ray.set(eye, side.clone().sub(eye).normalize());
    ray.far = eye.distanceTo(side) + 0.02;
    scene.root.updateMatrixWorld(true);
    const walls: THREE.Mesh[] = [];
    scene.root.traverse((object) => {
      if (object instanceof THREE.Mesh && object.material.name === "mat.wall") walls.push(object);
    });
    const [wall] = ray.intersectObjects(walls, false);
    expect(wall?.point.distanceTo(side) ?? Infinity).toBeLessThan(0.02);
  } finally {
    cut.dispose();
    scene.dispose();
  }
}, 15_000);
