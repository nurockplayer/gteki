import type { Area } from "@gteki/scene-api/areas";
import { jrB1Bounds } from "./index.ts";

// Both street landings, the public passage and the paid concourse in renderer coordinates.
export default {
  bounds: jrB1Bounds,
  async ground(_ctx, scene) { return (await import("./jr-b1.ts")).basementGround(scene); },
  async draw(ctx, scene) { return (await import("./jr-b1.ts")).drawBasement(ctx.quality, scene); },
} satisfies Area;
