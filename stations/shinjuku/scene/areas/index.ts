import type { SceneContext, StationScene } from "@gteki/scene-api";
import { type Area, mountAreas } from "@gteki/scene-api/areas";
import { Box3, Vector3 } from "three";

// The first approach happens before first control at E27. Keep only the distant area's
// bounds in the registry so neither JR module is requested until the walker is near.
export const jrB1Bounds = new Box3(new Vector3(-45, -4.6, -505), new Vector3(210, 4.5, -392));

/** Every `<name>.area.ts` here is an area, exported as its default. The file imports Grand's modules inside its functions. */
// The bake and export tools run this scene under plain Node, where Vite's glob does not exist; they take no areas.
const modules = import.meta.env ? import.meta.glob<Area>("./*.area.ts", { import: "default" }) : {};
const files = Object.entries(modules).map(([path, load]) => {
  if (path !== "./jr-b1.area.ts") return load;
  return async (): Promise<Area> => ({
    bounds: jrB1Bounds,
    async ground(ctx, scene) { return (await load()).ground(ctx, scene); },
    async draw(ctx, scene) { return (await load()).draw(ctx, scene); },
  });
});

/** Areas are illustrative, so only the preview mounts them. */
export const attachAreas = (ctx: SceneContext, scene: StationScene): StationScene =>
  ctx.previewNext ? mountAreas(ctx, scene, files) : scene;
