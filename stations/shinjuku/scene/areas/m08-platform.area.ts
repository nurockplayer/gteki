import type { Area } from "@gteki/scene-api/areas";
import * as THREE from "three";
import { F, VOLUME, Y } from "./m08-platform-plan.ts";

/** The Marunouchi island at Shinjuku, between the two recorded M08 gates (#2527). */
export default {
  bounds: new THREE.Box3().setFromPoints(F.rect(-VOLUME.u, VOLUME.u, -VOLUME.w, VOLUME.w).flatMap(([x, z]) =>
    [new THREE.Vector3(x, Y, z), new THREE.Vector3(x, VOLUME.y1, z)])),
  ground: async () => (await import("./m08-platform.ts")).platformGround(),
  draw: async ctx => (await import("./m08-platform.ts")).drawPlatform(ctx),
} satisfies Area;
