import type { Area } from "@gteki/scene-api/areas";
import * as THREE from "three";

/** The Marunouchi island at Shinjuku, between the two recorded M08 gates (#2527). */
export default {
  // Rounded renderer bounds of the island, East link and hall. Only this descriptor loads before approach.
  bounds: new THREE.Box3(new THREE.Vector3(29, -13.7, -592), new THREE.Vector3(177, -5.2, -565)),
  ground: async () => (await import("./m08-platform.ts")).platformGround(),
  draw: async ctx => (await import("./m08-platform.ts")).drawPlatform(ctx),
} satisfies Area;
