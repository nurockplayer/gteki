import type { Area } from "@gteki/scene-api/areas";
import * as THREE from "three";

/**
 * The west side streets and plaza, the Kōshū-kaidō deck and the hall in front of the JR south gate. The ground and its
 * furniture are Grand's; the buildings stay the Explorer's own. Illustrative: it is not in the station's navigation.
 */
const area: Area = {
  bounds: new THREE.Box3(new THREE.Vector3(-160, 0, -590), new THREE.Vector3(300, 12, -120)),
  afterFirstStep: true,
  ground: async (_, scene) => (await import("./west-street.ts")).ground(scene),
  draw: async (ctx, scene) => (await import("./west-street.ts")).draw(ctx, scene),
};
export default area;
