import type { SceneContext, StationScene } from "@gteki/scene-api";
import { type Area, mountAreas } from "@gteki/scene-api/areas";

/** Every `<name>.area.ts` here is an area, exported as its default. The file imports Grand's modules inside its functions. */
const files = Object.values(import.meta.glob<Area>("./*.area.ts", { import: "default" }));

/** Areas are illustrative, so only the preview mounts them. */
export const attachAreas = (ctx: SceneContext, scene: StationScene): StationScene =>
  ctx.previewNext ? mountAreas(ctx, scene, files) : scene;
