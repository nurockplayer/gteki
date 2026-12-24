import * as T from "three";

// Raycasting ignores visibility. A mesh is on screen only if it and every
// ancestor are visible, so a hidden group's children never block a tap (#2213).
export function shown(object: T.Object3D) {
  for (let o: T.Object3D | null = object; o; o = o.parent) if (!o.visible) return false;
  return true;
}

// The first solid, displayed surface along the ray. Contact shadows and
// see-through passers-by don't occlude what is behind them.
export function frontHit(hits: T.Intersection[]) {
  return hits.find(
    ({ object }) =>
      object instanceof T.Mesh &&
      shown(object) &&
      object.name !== "contact-shadow" &&
      !(object instanceof T.SkinnedMesh && (object.material as T.Material).opacity < 0.45),
  );
}
