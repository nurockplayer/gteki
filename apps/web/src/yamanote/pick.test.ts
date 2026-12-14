import * as T from "three";
import { describe, expect, it } from "vitest";
import { frontHit, shown } from "./pick.ts";

function panel(z: number, data: Record<string, unknown> = {}) {
  const mesh = new T.Mesh(new T.PlaneGeometry(4, 3), new T.MeshBasicMaterial({ side: T.DoubleSide }));
  mesh.position.z = z;
  Object.assign(mesh.userData, data);
  return mesh;
}
function cast(root: T.Object3D) {
  root.updateMatrixWorld(true);
  const ray = new T.Raycaster(new T.Vector3(0, 0, 5), new T.Vector3(0, 0, -1));
  return frontHit(ray.intersectObject(root));
}

describe("tap picking (#2213)", () => {
  it("ignores a visible child of a hidden wall in front of the home sign", () => {
    const root = new T.Group();
    const wall = new T.Group();
    wall.add(panel(1, { mural: true }));
    wall.visible = false;
    root.add(wall, panel(-2, { board: true }));
    expect(shown(wall.children[0]!)).toBe(false);
    expect(cast(root)?.object.userData.board).toBe(true);
  });

  it("still lets a displayed wall occlude the sign behind it", () => {
    const root = new T.Group();
    const wall = new T.Group();
    wall.add(panel(1, { mural: true }));
    root.add(wall, panel(-2, { board: true }));
    expect(cast(root)?.object.userData.mural).toBe(true);
  });

  it("checks every ancestor, not just the parent", () => {
    const root = new T.Group();
    const outer = new T.Group(),
      inner = new T.Group();
    inner.add(panel(1));
    outer.add(inner);
    outer.visible = false;
    root.add(outer, panel(-1, { destination: 7 }));
    expect(cast(root)?.object.userData.destination).toBe(7);
    outer.visible = true;
    expect(cast(root)?.object.userData.destination).toBeUndefined();
  });

  it("keeps gate and shop targets and skips contact shadows", () => {
    const root = new T.Group();
    const shade = panel(2);
    shade.name = "contact-shadow";
    root.add(shade, panel(0, { shopEntrance: { side: 1, z: -17 } }));
    expect(cast(root)?.object.userData.shopEntrance).toEqual({ side: 1, z: -17 });
  });
});
