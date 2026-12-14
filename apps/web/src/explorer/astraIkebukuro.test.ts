import { readFileSync } from "node:fs";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { describe, expect, it } from "vitest";
import {
  B1_HALLS, b1HallTriangles, clipTriangleXZ, dressIkebukuroCentral, hallTriangles, inHall, skirtStrips, subtractRectXZ, unionFade,
  type HallRect,
} from "./astraIkebukuro.ts";
import { mirrorFloor, soffitMaterial } from "./astraKit.ts";

// A hall along +x: along = x, across = z.
const box: HallRect = { axis: new THREE.Vector2(1, 0), along: [0, 10], across: [0, 10] };

describe("Central B1 overlays", () => {
  it("clips a triangle to the hall and keeps its area inside", () => {
    const tri = [new THREE.Vector3(-5, 0, 5), new THREE.Vector3(5, 0, 5), new THREE.Vector3(5, 0, 15)];
    const poly = clipTriangleXZ(tri, box);
    expect(poly.every((v) => v.x >= 0 && v.x <= 10 && v.z >= 0 && v.z <= 10)).toBe(true);
    // Shoelace area of the clipped part: x 0…5, z 5…10 (the hypotenuse z = x + 10 lies above the box).
    const area = Math.abs(poly.reduce((sum, v, i) => { const w = poly[(i + 1) % poly.length]!; return sum + v.x * w.z - w.x * v.z; }, 0)) / 2;
    expect(area).toBeCloseTo(25, 5);
    expect(clipTriangleXZ([new THREE.Vector3(20, 0, 20), new THREE.Vector3(30, 0, 20), new THREE.Vector3(20, 0, 30)], box)).toEqual([]);
  });

  it("takes only the floor at the datum, in world space", () => {
    const quad = (y: number, x0: number) => [x0, y, 2, x0 + 2, y, 2, x0 + 2, y, 4, x0, y, 2, x0 + 2, y, 4, x0, y, 4];
    const wall = [1, 0, 1, 3, 0, 1, 3, 3, 1];
    const geometry = new THREE.BufferGeometry();
    // Datum floor in the box, a raised landing in the box and a datum floor outside it.
    geometry.setAttribute("position", new THREE.Float32BufferAttribute([...quad(0, 2), ...quad(0.5, 6), ...quad(0, 20), ...wall], 3));
    const mesh = new THREE.Mesh(geometry);
    mesh.position.set(0, 27.91, 0);
    const out = hallTriangles(mesh, box, (n, y) => Math.abs(n.y) > 0.95 && Math.abs(y - 27.91) < 0.06);
    expect(out.length).toBe(2 * 9);
    expect(out.filter((_, i) => i % 3 === 1).every((y) => Math.abs(y - 27.91) < 1e-6)).toBe(true);
  });
});

describe("Ikebukuro skirt strips", () => {
  // A wall face along +x at z = 0 (in the hall), 6 m long in two triangles, with the floor on its −z side.
  const wall = (footAt: (x: number) => number) => {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute([
      0, footAt(0), 0, 6, footAt(6), 0, 6, 30.5, 0,
      0, footAt(0), 0, 6, 30.5, 0, 0, 30.5, 0,
    ], 3));
    return new THREE.Mesh(geometry);
  };
  const hall: HallRect = { axis: new THREE.Vector2(1, 0), along: [-1, 10], across: [-10, 10] };
  const strips = (footAt: (x: number) => number) =>
    skirtStrips(wall(footAt), [hall], (x, z) => (z < 0 && x > -1 && x < 7 ? footAt(x) : null), 0.3, () => false);
  /** Strip vertices outside the band from 5 cm under the floor beside them to 0.3 m above it (#2218). */
  const offBand = (positions: number[], footAt: (x: number) => number) =>
    positions.filter((_, i) => i % 3 === 1).filter((y, k) => y < footAt(positions[k * 3]!) - 0.05 - 1e-4 || y > footAt(positions[k * 3]!) + 0.3 + 1e-4);

  it("follows a level floor", () => {
    const level = () => 28.49;
    const positions = strips(level);
    expect(positions.length).toBeGreaterThan(0);
    expect(offBand(positions, level)).toEqual([]);
  });

  it("never floats off a sloped floor in per-triangle steps (#2218: the East concourse ramp, 28.49 → 28.25 m)", () => {
    const ramp = (x: number) => 28.49 - 0.04 * x;
    expect(offBand(strips(ramp), ramp)).toEqual([]);
  });
});

describe("kit options used by the Ikebukuro overlays", () => {
  it("leave the default mirror and soffit shaders without option code, and add it only when asked", () => {
    const axis = new THREE.Vector2(1, 0);
    const fade = { axis, along: [0, 10] as [number, number], across: [0, 10] as [number, number], width: 1.5 };
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 0, 1], 3));
    const source = (m: { material: THREE.Material | THREE.Material[] }) => (m.material as THREE.ShaderMaterial).fragmentShader;
    const plain = source(mirrorFloor([new THREE.Mesh(geometry)], 0)), tuned = source(mirrorFloor([new THREE.Mesh(geometry)], 0, "m", { strength: 0.7, fade }));
    expect(plain).toBe(source(mirrorFloor([new THREE.Mesh(geometry)], 0, "astra-b1-mirror", {})));
    expect(plain).not.toMatch(/astraFade|mirrorStrength/);
    expect(tuned).toMatch(/float mirrorStrength = strength\*0\.700\*astraFade\(p\);/);
    expect(plain).toMatch(/float\(j\)\*\.0035, float\(i\)\*\.0055/);
    expect(plain).not.toMatch(/r = mix\(r, vec3\(dot\(r, vec3\(\.2126/);
    const soft = source(mirrorFloor([new THREE.Mesh(geometry)], 0, "m", { neutral: 1, blur: 2 }));
    expect(soft).toMatch(/float\(j\)\*\.0070, float\(i\)\*\.0110/);
    expect(soft).toMatch(/r = mix\(r, vec3\(dot\(r, vec3\(\.2126,\.7152,\.0722\)\)\), 1\.000\);/);
    const timber = soffitMaterial(axis, 0), panel = soffitMaterial(axis, 0, "p", { finish: "panel", fade });
    expect(timber.fragmentShader).toBe(soffitMaterial(axis, 0, "astra-b1-soffit", {}).fragmentShader);
    expect(timber.fragmentShader).not.toMatch(/PANEL|astraFade/);
    expect(timber.transparent).toBe(false);
    expect(panel.fragmentShader).toMatch(/defined\(PANEL\)/);
    expect(panel.transparent).toBe(true);
  });
});

// Slice 7 (2026-12-14 JST): the 19 B1 graph nodes the gap audit (19:1x JST) found outside every dressed hall, and the
// slice-7 hall that dresses each. None is left out: the two stair ends (x13f, x4f) and the Exit 35 stair top are
// floor-level nodes at a stair foot or head, so their hall floor is dressed and the treads (their own mesh) are not.
const AUDIT_NODES: Record<string, string> = {
  w_w: "west-hall", x13f: "west-hall", w_nw: "north-west",
  sw_h: "south-west", sp_m: "south-west", g_jr_s: "south-west", x4f: "south-west",
  c_s: "south-link", e_27j: "east-hall", e_hall: "east-hall", e_hall_stair_top: "x35-stair-top", se_1: "south-east", se_j: "south-east",
  ne_j: "north-east", ne_m: "north-east", ne_e: "north-east", ne_k: "north-east", s38_j: "exit-38", s40_j: "deep",
};
const stationFile = (path: string) => readFileSync(new URL(`../../../../stations/ikebukuro/gteki/${path}`, import.meta.url));
type GraphNode = { id: string; floorId: string; position: { x: number; y: number; z: number } };
const graph = JSON.parse(stationFile("graph.json").toString()) as { nodes: GraphNode[] };
/** Renderer x, z and the walk floor height of a node (ENU x east, y north, z height). */
const at = (id: string) => { const p = graph.nodes.find((n) => n.id === id)!.position; return { x: p.x, z: -p.y, y: p.z }; };
const loadStation = async () => {
  const loader = new GLTFLoader().register(() => ({ name: "headless-textures", loadTexture: async () => new THREE.Texture() }));
  const bytes = stationFile("assets/ikebukuro_b1_lit.glb");
  return (await loader.parseAsync(new Uint8Array(bytes).buffer, "")).scene;
};
/** Heights of the overlay triangles over (x, z) in plan. */
const overlayAt = (positions: number[], x: number, z: number) => {
  const ys: number[] = [];
  for (let i = 0; i < positions.length; i += 9) {
    const [ax, ay, az, bx, by, bz, cx, cy, cz] = positions.slice(i, i + 9) as [number, number, number, number, number, number, number, number, number];
    const d = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
    if (Math.abs(d) < 1e-9) continue;
    const l1 = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / d, l2 = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / d, l3 = 1 - l1 - l2;
    if (l1 >= 0 && l2 >= 0 && l3 >= 0) ys.push(l1 * ay + l2 * by + l3 * cy);
  }
  return ys;
};

describe("Ikebukuro B1 slice 7 halls", () => {
  const halls = B1_HALLS.map((h) => h.rect);

  it("covers every audit node with a hall, fully faded in, at the node's floor height", () => {
    expect(Object.keys(AUDIT_NODES)).toHaveLength(19);
    for (const [id, name] of Object.entries(AUDIT_NODES)) {
      const hall = B1_HALLS.find((h) => h.name === name)!, { x, y, z } = at(id);
      expect(inHall(hall.rect, x, z), id).toBe(true);
      expect(unionFade(halls, x, z), id).toBeGreaterThan(0.999);
      expect(y > hall.floor[0] && y < hall.floor[1], id).toBe(true);
    }
  });

  it("subtracts a rect from a triangle without losing or doubling area", () => {
    const area = (poly: THREE.Vector3[]) => Math.abs(poly.reduce((sum, v, i) => { const w = poly[(i + 1) % poly.length]!; return sum + v.x * w.z - w.x * v.z; }, 0)) / 2;
    const tri = [new THREE.Vector3(-5, 0, -5), new THREE.Vector3(15, 0, -5), new THREE.Vector3(-5, 0, 15)];
    const rest = subtractRectXZ(tri, box).reduce((sum, p) => sum + area(p), 0);
    expect(rest + area(clipTriangleXZ(tri, box))).toBeCloseTo(200, 5);
    expect(subtractRectXZ(tri, { axis: box.axis, along: [40, 50], across: [40, 50] })).toEqual([tri]);
  });

  it("lays one stone overlay within 2 cm of the walk floor under each audit node, drawn once", async () => {
    const floor = (await loadStation()).getObjectByName("floor") as THREE.Mesh;
    const stone = b1HallTriangles(floor, "floor").flat();
    for (const id of Object.keys(AUDIT_NODES)) {
      const { x, y, z } = at(id);
      // A hair off the node, so it never sits on a shared triangle edge.
      const ys = overlayAt(stone, x + 0.0123, z + 0.0071);
      expect(ys, id).toHaveLength(1);
      expect(Math.abs(ys[0]! - y), id).toBeLessThan(0.02);
    }
  });

  it("dresses the halls with one stone overlay and a soffit per row direction, fading on the halls' union", async () => {
    const root = new THREE.Group();
    root.add(await loadStation());
    root.updateMatrixWorld(true);
    const before = root.children.length;
    const dispose = dressIkebukuroCentral(root, new THREE.PerspectiveCamera(), "", false)!;
    const added = root.children.slice(before) as THREE.Mesh[];
    const shader = (m: THREE.Mesh) => (m.material as THREE.ShaderMaterial).fragmentShader;
    const unioned = added.filter((m) => m.material instanceof THREE.ShaderMaterial && /astraFadeIn/.test(shader(m)));
    // Stone (one) and soffit (AXIS, CROSS, south, deep passage): five draws for all of slice 7's halls.
    expect(unioned.map((m) => m.name).sort()).toEqual(["astra-ikb-soffit", "astra-ikb-soffit", "astra-ikb-soffit", "astra-ikb-soffit", "astra-ikb-stone"]);
    expect(unioned.every((m) => !/uniform vec4 astraFadeRect/.test(shader(m)))).toBe(true);
    const stats = root.userData.astraIkebukuro;
    expect(stats.hallFloorTris).toBeGreaterThan(0);
    // eslint-disable-next-line no-console
    console.log("astra-ikb slice 7", JSON.stringify({ ...stats, added: added.length, unioned: unioned.length }));
    dispose();
    expect(root.children.length).toBe(before);
  });
});
