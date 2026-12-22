// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { readFileSync } from "node:fs";
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { B1_HALLS, BEYOND_RECTS, hallTriangles, inHall, TOBU_B1, unionFade, WEST_ARCADE } from "./astraIkebukuro.ts";
import {
  dressWestSpill, floorGlint, floorSpill, GLINT, JOIN, measureJoin, SPILL, spillMaterial, spillRect, wallBase, wallSpill, WEST_ARCADE_TAG,
  westStrips, type SpillBay,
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

  it("reflects each bay's fascia band where the mirror ray from the eye meets it over the counter, one pool across bays", () => {
    const { root } = scene();
    const bays = westStrips(root, WEST_ARCADE)[0]!.bays;
    const { origin, along, out } = bays[0]!;
    const world = (u: number, w: number, h = 0) => new THREE.Vector3(origin.x + along.x * u + out.x * w, origin.y + h, origin.z + along.y * u + out.y * w);
    const at = (u: number, w: number, eye: THREE.Vector3) => { const p = world(u, w); return floorGlint(bays, p.x, p.z, eye); };
    // Eye 1.6 m up, 4 m out: the mirror ray off w ≈ 2.38 rises to ~2.16 m on the fascia plane (back + inset), inside
    // the fascia band (top 2.4 − 0.45 … 2.4) and clear of the counters.
    const w = 2.383;
    expect(bays[0]!.back + GLINT.inset).toBeCloseTo(0.2, 6);
    expect(at(1.5, w, world(1.5, 4, 1.6))).toBeGreaterThan(0.25);
    expect(at(0.75, w, world(0.75, 4, 1.6))).toBeGreaterThan(0.25);
    // Continuous across the joint between the two bays (the across windows sum to one).
    expect(Math.abs(at(1.51, w, world(1.51, 4, 1.6)) - at(0.75, w, world(0.75, 4, 1.6)))).toBeLessThan(0.01);
    // Close to the counter the ray meets the counters below the fascia: nothing.
    expect(at(1.5, 1.3, world(1.5, 4, 1.6))).toBeLessThan(0.01);
    // Never between the eye and the bay's back side, behind the eye, past the strip's ends or at the overlay's far edge.
    expect(at(1.5, 4.5, world(1.5, 4, 1.6))).toBe(0);
    expect(at(1.5, 0.1, world(1.5, 4, 1.6))).toBe(0);
    for (const u of [-0.5, 3.45]) expect(at(u, w, world(u, 4, 1.6)), `u ${u}`).toBe(0);
    expect(at(1.5, bays[0]!.front + SPILL.reach * 6, world(1.5, 9, 1.6))).toBe(0);
    // Gone with camera distance, before the stone mottle could shimmer far off.
    expect(at(1.5, w, world(1.5, 40, 1.6))).toBe(0);
    // View dependent: the same spot from a much higher eye mirrors the wall above the band.
    expect(at(1.5, w, world(1.5, 4, 3.4))).toBeLessThan(0.01);
  });

  it("measures the wall join from the faces on the strip's back plane that reach the floor, and creases only there", () => {
    const { root, floor, wall } = scene();
    const { stats } = dressWestSpill(root, floor, wall, WEST_ARCADE, hallTriangles, true);
    expect(stats.joins).toBe(1);
    const bays = westStrips(root, WEST_ARCADE)[0]!.bays;
    const { origin, along, out } = bays[0]!;
    const world = (u: number, w: number, h = 0): [number, number, number] =>
      [origin.x + along.x * u + out.x * w, origin.y + h, origin.z + along.y * u + out.y * w];
    const tri = (pts: Array<[number, number, number]>) => pts.flatMap(([u, w, h]) => world(u, w, h));
    // The test wall stands on the strip frame's z = 0 from the floor up, across the spill rect.
    const join = measureJoin(bays, tri([[-0.5, 0, 0], [3.45, 0, 0], [3.45, 0, 4], [-0.5, 0, 0], [3.45, 0, 4], [-0.5, 0, 4]]))!;
    expect(join.w).toBeCloseTo(0, 6);
    expect(join.u).toEqual([expect.closeTo(-0.5, 6), expect.closeTo(3.45, 6)]);
    // A face out in the aisle, or one that stops short of the floor, is no join.
    expect(measureJoin(bays, tri([[0, 2, 0], [1, 2, 0], [1, 2, 3]]))).toBeNull();
    expect(measureJoin(bays, tri([[0, 0, 1], [1, 0, 1], [1, 0, 3]]))).toBeNull();
    expect(measureJoin(bays, [])).toBeNull();

    // Without a join the floor beside the strip end is bare; with it, a fine crease along the wall line only.
    const floorAt = (u: number, w: number, list: readonly SpillBay[], distance = 0) => { const [x, , z] = world(u, w); return floorSpill(list, x, z, distance); };
    expect(floorAt(-0.1, 0.01, bays).shade).toBe(0);
    const joined = bays.map((b) => ({ ...b, join }));
    expect(floorAt(-0.1, 0.01, joined).shade).toBeGreaterThan(0.08);
    expect(floorAt(-0.1, 0.01, joined).shade).toBeLessThanOrEqual(JOIN.floorDark);
    expect(floorAt(-0.1, 0.2, joined).shade).toBe(0);
    expect(floorAt(-0.1, -0.1, joined).shade).toBe(0);
    expect(floorAt(-0.5, 0.01, joined).shade).toBe(0);
    // It widens with distance (no sub-pixel line to shimmer).
    expect(floorAt(-0.1, 0.1, joined, 20).shade).toBeGreaterThan(floorAt(-0.1, 0.1, joined, 0).shade);
  });

  it("sets a satin catch over a fine crease at the wall base, even along the strip and gone past the halo", () => {
    const { root } = scene();
    const bays = westStrips(root, WEST_ARCADE)[0]!.bays;
    const { origin, along, out } = bays[0]!;
    const at = (u: number, h: number, w = 0, distance = 0) =>
      wallBase(bays, origin.x + along.x * u + out.x * w, origin.y + h, origin.z + along.y * u + out.y * w, distance);
    expect(at(-0.2, 0.01).shade).toBeGreaterThan(0.05);
    expect(at(-0.2, 0.01).satin).toBe(0);
    expect(at(-0.2, 0.1).satin).toBeGreaterThan(0.05);
    expect(at(-0.2, 0.1).shade).toBe(0);
    expect(at(-0.2, 0.5)).toEqual({ satin: 0, shade: 0 });
    expect(at(-0.5, 0.01)).toEqual({ satin: 0, shade: 0 });
    expect(at(1, 0.01, 1)).toEqual({ satin: 0, shade: 0 });
    // Each bay describes the same strip-wide base. Repeating it must not brighten the wall.
    expect(wallBase([...bays, ...bays], origin.x, origin.y + 0.1, origin.z)).toEqual(at(0, 0.1));
    // No dip at the bays' joint.
    expect(at(1.51, 0.1).satin).toBeCloseTo(at(0.75, 0.1).satin, 9);
    expect(at(-0.2, 0.1, 0, 20).shade).toBeGreaterThan(0);
  });

  it("keeps one premultiplied, untextured draw whose shader mirrors the math; the mottle only on desktop, world anchored", () => {
    const { root } = scene();
    const bays = westStrips(root, WEST_ARCADE)[0]!.bays;
    const desk = spillMaterial(bays, true), phone = spillMaterial(bays, false);
    for (const m of [desk, phone]) {
      expect([m.blending, m.blendSrc, m.blendDst, m.depthWrite, m.transparent, m.polygonOffsetFactor])
        .toEqual([THREE.CustomBlending, THREE.OneFactor, THREE.OneMinusSrcAlphaFactor, false, true, -3]);
      expect(m.fragmentShader).not.toMatch(/sampler2D|texture2D|uniform float time/);
      expect(m.fragmentShader).toContain("satin = max(satin, base*");
      expect(m.fragmentShader).toContain("min(add + satin, 1.2)");
      expect(Object.keys(m.uniforms).sort()).toEqual(["bayA", "bayB", "bayC", "bayD", "bayE", "warm"]);
      for (const v of [JOIN.floorDark, JOIN.dark, JOIN.catch, JOIN.widen])
        expect(m.fragmentShader, String(v)).toContain(v.toFixed(5));
      expect((m.uniforms.bayC!.value as THREE.Vector4[])[0]!.w).toBeCloseTo(bays[0]!.back + GLINT.inset, 6);
    }
    for (const v of [GLINT.rough, GLINT.band, GLINT.gain]) expect(desk.fragmentShader).toContain(v.toFixed(5));
    expect(desk.fragmentShader).toMatch(/noise\(world\.xz\*1\.6\)/);
    expect(phone.fragmentShader).not.toMatch(/glint \+=|noise\(/);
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
