import { Box3, Vector3 } from "three";
import type { Area } from "@gteki/scene-api/areas";

const area: Area = {
  bounds: new Box3(new Vector3(190, 0, -535), new Vector3(474, 20, -415)),
  afterFirstStep: true,
  ground: async (_ctx, scene) => (await import("./east-street.ts")).ground(scene),
  draw: async (ctx, scene) => (await import("./east-street.ts")).draw(ctx, scene),
};
export default area;