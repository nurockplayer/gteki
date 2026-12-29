import * as THREE from "three";
import type { SceneContext, StationScene } from "./index.ts";

export type AreaGround = Pick<StationScene, "walkable" | "colliders" | "cameraBlockers" | "carryWalker" | "labelFloorsAt">;

export interface AreaDrawing {
  root: THREE.Object3D;
  update?: StationScene["update"];
  /** Only for what the released scene graph does not reach: geometries, materials and their textures are released here. */
  dispose?(): void;
}

/** An illustrative part of a station. It adds ground, walls and drawings, never a node, edge or place. */
export interface Area {
  /** Renderer-space volume of the area. The walker's distance to it decides when it loads. */
  bounds: THREE.Box3;
  /** Built once and kept: the host cannot take collision away again. Import anything heavy in here. */
  ground(ctx: SceneContext, scene: StationScene): Promise<AreaGround>;
  /** Built on every approach and released on leaving. */
  draw(ctx: SceneContext, scene: StationScene): Promise<AreaDrawing>;
}

/** With a loading card up, how far the walker goes from the opening position before any area loads. */
const FIRST_STEP_M = 1;
/** Metres from the bounds. They differ so that pacing across one of them does not reload the area. */
export const AREA_ENTER_M = 40;
export const AREA_LEAVE_M = 60;

function release(drawing: AreaDrawing, keep: THREE.Texture | undefined): void {
  drawing.root.removeFromParent();
  const drop = (value: unknown) => {
    if (value instanceof THREE.Texture && value !== keep) value.dispose();
  };
  drawing.root.traverse(object => {
    const { geometry, material } = object as Partial<THREE.Mesh>;
    geometry?.dispose();
    for (const m of [material ?? []].flat()) {
      Object.values(m).forEach(drop);
      for (const uniform of Object.values((m as THREE.ShaderMaterial).uniforms ?? {})) drop(uniform.value);
      m.dispose();
    }
    if (object instanceof THREE.InstancedMesh) object.dispose();
  });
  drawing.dispose?.();
}

/**
 * Mounts areas around the walker. `files` import the area definitions, starting with the first approach so that
 * none of them is part of the scene's own load. A host with a loading card (`holdLift`) opens without them: they
 * start with the first step, so an opening near an area does not pay for it. Until an area's ground is there the
 * walker has nothing to step onto, and its ground and closed doors arrive in the same call.
 */
export function mountAreas(ctx: SceneContext, scene: StationScene, files: readonly (() => Promise<Area>)[]): StationScene {
  if (!files.length) return scene;
  interface Entry { area: Area; inside: boolean; ground?: AreaGround; drawing?: AreaDrawing; loading?: Promise<void> }
  const entries: Entry[] = [];
  const walker = new THREE.Vector3();
  let opening: THREE.Vector3 | undefined;
  let definitions: Promise<void> | undefined;
  let defined = false, disposed = false;

  async function load(entry: Entry): Promise<void> {
    if (!entry.ground) {
      const ground = await entry.area.ground(ctx, scene);
      if (disposed) return;
      entry.ground = ground;
      ctx.mountChunk?.(ground);
    }
    if (!entry.inside) return;
    const drawing = await entry.area.draw(ctx, scene);
    if (disposed || !entry.inside) { release(drawing, scene.generatedMeshEnvMap); return; }
    drawing.root.userData.illustrative = true;
    drawing.root.traverse(object => { object.userData.astraSkin = false; });
    entry.drawing = drawing;
    scene.root.add(drawing.root);
    drawing.root.updateWorldMatrix(true, true);
  }
  function visit(): void {
    for (const entry of entries) {
      const distance = entry.area.bounds.distanceToPoint(walker);
      if (entry.inside && distance > AREA_LEAVE_M) {
        entry.inside = false;
        if (entry.drawing) release(entry.drawing, scene.generatedMeshEnvMap);
        entry.drawing = undefined;
      } else if (!entry.inside && distance <= AREA_ENTER_M) {
        entry.inside = true;
        // A load still running from the last visit sees `inside` again and finishes for this one.
        if (entry.loading) continue;
        entry.loading = load(entry)
          .catch(error => console.error("[gteki] area failed", error))
          .finally(() => { entry.loading = undefined; });
      }
    }
  }
  const loadingHere = () => entries.filter(entry => entry.inside && entry.loading).map(entry => entry.loading!);

  return {
    ...scene,
    approach(position) {
      scene.approach?.(position);
      walker.copy(position);
      opening ??= position.clone();
      if (!definitions && ctx.holdLift && opening.distanceTo(position) < FIRST_STEP_M) return;
      if (defined) visit();
      definitions ??= Promise.all(files.map(file => file().then(
        area => { entries.push({ area, inside: false }); },
        error => console.error("[gteki] area failed", error),
      ))).then(() => {
        defined = true;
        if (!disposed) visit();
      });
    },
    railLoadingAt(position) {
      const own = scene.railLoadingAt?.(position);
      if (definitions && !defined) return Promise.all([own, definitions.then(() => Promise.all(loadingHere()))]).then(() => {});
      const pieces = loadingHere();
      return pieces.length ? Promise.all([own, ...pieces]).then(() => {}) : own;
    },
    carryWalker(position, dt, guided) {
      if (scene.carryWalker?.(position, dt, guided)) return true;
      return entries.some(entry => entry.ground?.carryWalker?.(position, dt, guided));
    },
    labelFloorsAt(position) {
      const base = scene.labelFloorsAt?.(position);
      if (base != null) return base;
      for (const entry of entries) {
        const floors = entry.ground?.labelFloorsAt?.(position);
        if (floors != null) return floors;
      }
      return null;
    },
    update(dt, elapsed, camera) {
      scene.update?.(dt, elapsed, camera);
      for (const entry of entries) entry.drawing?.update?.(dt, elapsed, camera);
    },
    dispose() {
      disposed = true;
      for (const { drawing } of entries) if (drawing) release(drawing, scene.generatedMeshEnvMap);
      scene.dispose();
    },
  };
}
