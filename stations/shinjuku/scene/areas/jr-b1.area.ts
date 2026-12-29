import type { Area } from "@gteki/scene-api/areas";
import { Box3, Vector3 } from "three";

// Both street landings, the public passage and the paid concourse in renderer coordinates.
export default {
  bounds: new Box3(new Vector3(-45, -4.6, -505), new Vector3(210, 4.5, -392)),
  async ground(_ctx, scene) { return (await import("./jr-b1.ts")).basementGround(scene); },
  async draw(ctx, scene) { return (await import("./jr-b1.ts")).drawBasement(ctx.quality, scene); },
} satisfies Area;
