// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { readFileSync } from "node:fs";
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { B1_HALLS, BEYOND_RECTS, hallTriangles, inHall, TOBU_B1, unionFade, WEST_ARCADE } from "./astraIkebukuro.ts";
import {
  dressWestSpill, floorSpill, SPILL, spillMaterial, spillRect, wallSpill, WEST_ARCADE_TAG, westStrips, type SpillBay,
} from "./astraIkebukuroWest.ts";

const DEG = Math.PI / 180;
const FLOOR_Y = 27.91;
/** ENU (x, y, z) to the renderer frame, as the station scene's toRenderer: z = −ENU y, y = height. */
const renderer = (x: number, y: number, z: number) => new THREE.Vector3(x, z, -y);
/** The west counter strips' measured starts and yaws (stations/ikebukuro/scene/scene.ts westShopStrips). */
const WEST_STARTS: Array<[number, number, number, number]> = [
  [-77.18, 97.54, 27.91, -113.28],
  [-95.696, 103.675, 27.91, 66.72],
  [-121.16, 122.38, 27.91, 67.9],
];
const graph = JSON.parse(readFileSync(new URL("../../../../stations/ikebukuro/gteki/graph.json", import.meta.url)).toString()) as {
  nodes: Array<{ id: string; position: { x: number; y: number; z: number } }>;
};
const node = (id: string) => { const p = graph.nodes.find((n) => n.id === id)!.position; return renderer(p.x, p.y, p.z); };

/** A strip frame like buildShopStrip's: rotation about Y by the yaw, at the ENU start. */
const stripFrame = ([x, y, z, yaw]: [number, number, number, number]) => new THREE.Matrix4().makeRotationY(yaw * DEG).setPosition(renderer(x, y, z));
const bay = (frame: THREE.Matrix4, x0: number, x1: number) =>
  ({ box: new THREE.Box3(new THREE.Vector3(x0, 0, 0), new THREE.Vector3(x1, 2.4, 0.8)), matrixWorld: frame });
const stripMesh = (frame: THREE.Matrix4, spans: Array<[number, number]>, west = true) => {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.1), new THREE.MeshBasicMaterial());
  mesh.name = "kit_shop_strip";
  if (west) mesh.userData[WEST_ARCADE_TAG] = true;
  mesh.userData.shopBays = spans.map(([a, b]) => bay(frame, a, b));
  return mesh;
};

/**
 * The west strip at the West Hall turn (two bays, tagged as the scene tags it), a floor round it, the wall it backs
 * onto, an untagged strip in the west hall (another store's) and a tagged strip out in Central B1.
 */
function scene() {
  const frame = stripFrame(WEST_STARTS[2]!);
  const origin = new THREE.Vector3().setFromMatrixPosition(frame);
  const root = new THREE.Group();
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(30, 30, 6, 6).rotateX(-Math.PI / 2).translate(origin.x, FLOOR_Y, origin.z), new THREE.MeshBasicMaterial());
  const wall = new THREE.Mesh(new THREE.PlaneGeometry(12, 4, 3, 1).translate(1.5, 2, 0).applyMatrix4(frame), new THREE.MeshBasicMaterial());
  const west = new THREE.Group();
  west.name = "west";
  west.add(stripMesh(frame, [[0, 1.51], [1.51, 2.95]]));
  const central = stripMesh(new THREE.Matrix4().setPosition(0, FLOOR_Y, -60), [[0, 2]]);
  const other = stripMesh(stripFrame(WEST_STARTS[1]!), [[0, 1.55]], false);
  root.add(floor, wall, west, central, other);
  return { root, floor, wall, west, frame, origin };
}

describe("West concourse shopfront spill (2026-12-22 JST)", () => {
  it("covers w_c, w_w and every measured west counter strip, and nothing of Central B1 at c_w", () => {
    for (const id of ["w_c", "w_w"]) expect(WEST_ARCADE.some((r) => inHall(r, node(id).x, node(id).z, 1)), id).toBe(true);
    const cw = node("c_w");
    expect(WEST_ARCADE.some((r) => inHall(r, cw.x, cw.z))).toBe(false);
    for (const start of WEST_STARTS) {
      const p = renderer(start[0], start[1], start[2]);
      expect(WEST_ARCADE.some((r) => inHall(r, p.x, p.z, 1)), String(start)).toBe(true);
    }
  });

  it("reads each counter from the strip's own bays, and only tagged strips inside the west halls", () => {
    const { root, origin } = scene();
    const found = westStrips(root, WEST_ARCADE);
    expect(found).toHaveLength(1);
    const [a, b] = found[0]!.bays as [SpillBay, SpillBay];
    expect(a.origin.distanceTo(origin)).toBeLessThan(1e-6);
    expect([a.u, b.u]).toEqual([[0, 1.51], [1.51, 2.95]]);
    expect([a.front, a.top]).toEqual([0.8, 2.4]);
    // The out direction is the frame's +z in plan, square to along.
    const yaw = 67.9 * DEG;
    expect(a.out.x).toBeCloseTo(Math.sin(yaw), 6);
    expect(a.out.y).toBeCloseTo(Math.cos(yaw), 6);
    expect(Math.abs(a.out.dot(a.along))).toBeLessThan(1e-9);
  });

  it("pools warm in front of the counters, seams dark at their foot, and is gone behind, past the ends and across the aisle", () => {
    const { root } = scene();
    const bays = westStrips(root, WEST_ARCADE)[0]!.bays;
    const at = (u: number, w: number) => {
      const { origin, along, out } = bays[0]!;
      return floorSpill(bays, origin.x + along.x * u + out.x * w, origin.z + along.y * u + out.y * w);
    };
    const front = bays[0]!.front;
    expect(at(0.75, front + 0.02).shade).toBeGreaterThan(0.2);
    expect(at(0.75, front + 0.5).shade).toBeLessThan(0.01);
    expect(at(0.75, front + 0.3).warm).toBeGreaterThan(0.4);
    expect(at(0.75, front + 0.3).warm).toBeGreaterThan(at(0.75, front + 1).warm);
    expect(at(0.75, front + 3.5).warm).toBeLessThan(0.01);
    // One continuous pool across the seam between the two bays.
    expect(Math.abs(at(1.51, front + 0.3).warm - at(0.75, front + 0.3).warm)).toBeLessThan(0.01);
    for (const u of [-1, 3.95]) expect(at(u, front + 0.3).warm, `u ${u}`).toBeLessThan(1e-3);
    expect(at(0.75, -0.3)).toEqual({ warm: 0, shade: 0 });
  });

  it("grazes the wall over the fascia and beside the strip ends, never below the counters or off the wall plane", () => {
    const { root } = scene();
    const bays = westStrips(root, WEST_ARCADE)[0]!.bays;
    const { origin, along, out } = bays[0]!;
    const at = (u: number, h: number, w = 0) =>
      wallSpill(bays, origin.x + along.x * u + out.x * w, origin.y + h, origin.z + along.y * u + out.y * w);
    expect(at(1, 2.45)).toBeGreaterThan(0.8);
    expect(at(1, 2.45)).toBeGreaterThan(at(1, 3.2));
    expect(at(1, 4.5)).toBeLessThan(0.01);
    expect(at(-0.15, 1.8)).toBeGreaterThan(0.2);
    expect(at(-1, 1.8)).toBe(0);
    expect(at(1, 0.5)).toBe(0);
    expect(at(1, 2.45, 1)).toBe(0);
  });

  it("lays one look-only draw on the strip's own group: floor at its height, wall on its plane, inside the strip's rect", () => {
    const { root, floor, wall, west, frame } = scene();
    const before = Array.from(floor.geometry.getAttribute("position").array);
    const { meshes, materials, stats } = dressWestSpill(root, floor, wall, WEST_ARCADE, hallTriangles, true);
    expect(stats).toMatchObject({ strips: 1, bays: 2 });
    expect(stats.floorTris).toBeGreaterThan(0);
    expect(stats.wallTris).toBeGreaterThan(0);
    expect(meshes).toHaveLength(1);
    const mesh = meshes[0]!;
    expect(mesh.parent).toBe(west);
    expect(mesh.name).toBe("astra-ikb-west-spill");
    expect(mesh.userData.astraSkin).toBe(false);
    const ray = new THREE.Raycaster(new THREE.Vector3().setFromMatrixPosition(frame).add(new THREE.Vector3(0, 5, 0)), new THREE.Vector3(0, -1, 0));
    expect(ray.intersectObject(mesh)).toEqual([]);

    const rect = spillRect(westStrips(root, WEST_ARCADE)[0]!.bays);
    const inverse = frame.clone().invert();
    const pos = mesh.geometry.getAttribute("position") as THREE.BufferAttribute;
    const v = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i);
      const a = v.x * rect.axis.x + v.z * rect.axis.y, c = -v.x * rect.axis.y + v.z * rect.axis.x;
      expect(a).toBeGreaterThan(rect.along[0] - 1e-3);
      expect(a).toBeLessThan(rect.along[1] + 1e-3);
      expect(c).toBeGreaterThan(rect.across[0] - 1e-3);
      expect(c).toBeLessThan(rect.across[1] + 1e-3);
      const onFloor = Math.abs(v.y - FLOOR_Y) < 1e-4, onWall = Math.abs(v.clone().applyMatrix4(inverse).z) < 1e-4;
      expect(onFloor || onWall, `vertex ${i}`).toBe(true);
    }
    // The station's floor is untouched.
    expect(Array.from(floor.geometry.getAttribute("position").array)).toEqual(before);

    const material = materials[0] as THREE.ShaderMaterial;
    expect(material.fragmentShader).toContain("#define BAYS 2");
    expect(material.depthWrite).toBe(false);
    expect((material.uniforms.bayA!.value as unknown[]).length).toBe(2);
    const phone = spillMaterial(westStrips(root, WEST_ARCADE)[0]!.bays, false);
    expect((phone.uniforms.warm!.value as THREE.Vector3).x).toBeLessThan((material.uniforms.warm!.value as THREE.Vector3).x);
    expect(SPILL.dark).toBeLessThan(0.5);
  });

  it("adds nothing when no counter strip stands in the west halls", () => {
    const { root, floor, wall, west } = scene();
    west.removeFromParent();
    expect(dressWestSpill(root, floor, wall, WEST_ARCADE, hallTriangles, true)).toMatchObject({ meshes: [], stats: { strips: 0 } });
  });
});

describe("West concourse portal backdrop (2026-12-22 JST)", () => {
  const halls = B1_HALLS.map((h) => h.rect);

  it("takes the hall's lit backdrop where the ray from w_c met the dark: inside the Tobu concourse, outside every hall", () => {
    // GPU ray from the cat at w_c (ENU −107, 122, 27.91) landed on portal_beyond at renderer (−109, 29, −130).
    expect(unionFade(halls, -109, -130)).toBe(0);
    expect(inHall(TOBU_B1, -109, -130, 1.5)).toBe(true);
    expect(unionFade(BEYOND_RECTS, -109, -130)).toBe(1);
  });

  it("adds only the Tobu concourse to the rects the portals already used", () => {
    expect(BEYOND_RECTS).toContain(TOBU_B1);
    expect(BEYOND_RECTS).toHaveLength(halls.length + 2);
    for (const rect of halls) expect(BEYOND_RECTS).toContainEqual(rect);
    // The rest of WEST_ARCADE (the West Hall) was already covered.
    expect(WEST_ARCADE.filter((r) => r !== TOBU_B1).every((r) => halls.includes(r))).toBe(true);
  });
});
