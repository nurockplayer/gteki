// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { readFileSync } from "node:fs";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { describe, expect, it } from "vitest";
import { dressLinkLow } from "./astraIkebukuroLinkLow.ts";

const FLOOR = 27.91, WEST = 3.46, EAST = 3.47;
/** West portals [south, north] in metres along the passage. */
const PORTALS = [[2.03, 6.7], [10.73, 15.19], [16.02, 21.07], [26.51, 28.44]] as const;

/** Renderer coordinates to passage (s north, t east, h up), through the 20° hall axes. */
function local(p: THREE.Vector3) {
  const c = Math.cos(Math.PI / 9), n = Math.sin(Math.PI / 9);
  const a = p.x * c + p.z * n + 71.27, b = -p.x * n + p.z * c + 83.395;
  return { s: 0.05666 * a - 0.99839 * b, t: 0.99839 * a + 0.05666 * b, h: p.y - FLOOR };
}
type Local = ReturnType<typeof local>;

function dressed() {
  const root = new THREE.Group();
  // The mesh is authored in world coordinates, so a moved station root must not move it.
  root.position.set(3, -2, 5);
  root.rotation.y = 0.4;
  root.userData.astraIkebukuro = {};
  const undo = dressLinkLow(root)!;
  root.updateMatrixWorld(true);
  const mesh = root.children[0] as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  const pos = mesh.geometry.getAttribute("position") as THREE.BufferAttribute, index = mesh.geometry.index!;
  const tris: Array<{ p: [Local, Local, Local]; n: THREE.Vector3 }> = [];
  for (let i = 0; i < index.count; i += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => new THREE.Vector3().fromBufferAttribute(pos, index.getX(i + k)).applyMatrix4(mesh.matrixWorld)) as [THREE.Vector3, THREE.Vector3, THREE.Vector3];
    tris.push({ p: [local(a), local(b), local(c)], n: b.clone().sub(a).cross(c.clone().sub(a)).normalize() });
  }
  return { root, undo, mesh, tris };
}
const range = (p: readonly Local[], k: keyof Local) => [Math.min(...p.map((q) => q[k])), Math.max(...p.map((q) => q[k]))] as const;

describe("Apple Road phone finish (2026-12-23 JST)", () => {
  it("is one opaque, untextured draw under 5,000 triangles", () => {
    const { root, mesh, tris } = dressed();
    expect(root.children).toHaveLength(1);
    expect(tris.length).toBeGreaterThan(2000);
    expect(tris.length).toBeLessThan(5000);
    expect(mesh.material).toBeInstanceOf(THREE.MeshBasicMaterial);
    expect(mesh.material.transparent).toBe(false);
    expect(mesh.material.vertexColors).toBe(true);
    expect(mesh.material.map).toBeNull();
    // The distance cut hangs on this chunk name in three's basic shader.
    expect(THREE.ShaderLib.basic.vertexShader).toContain("#include <project_vertex>");
  });

  it("stays on the walls and ceiling, clear of the floor and the walk", () => {
    const { tris } = dressed();
    for (const { p } of tris) for (const { s, t, h } of p) {
      expect(s).toBeGreaterThan(-0.61);
      expect(s).toBeLessThan(29.41);
      expect(t).toBeGreaterThan(-WEST - 1e-3);
      expect(t).toBeLessThan(EAST + 1e-3);
      expect(h).toBeGreaterThan(0);
      expect(h).toBeLessThan(3.36);
      if (h < 2.58) expect(Math.min(t + WEST, EAST - t)).toBeLessThan(0.101);
    }
  });

  it("leaves every west portal open and lines the wall between them", () => {
    const west = dressed().tris.filter(({ p }) => p.every((q) => q.t < -3.3));
    const spans = west.map(({ p }) => range(p, "s"));
    for (const [a, b] of PORTALS) expect(spans.filter(([s0, s1]) => s1 > a - 0.13 && s0 < b + 0.13)).toEqual([]);
    for (const s of [0.6, 8.7, 15.6, 23.8, 29]) expect(spans.some(([s0, s1]) => s0 < s && s1 > s)).toBe(true);
  });

  it("faces the passage", () => {
    for (const { p, n } of dressed().tris) {
      const [low] = range(p, "h"), [t0, t1] = range(p, "t");
      if (low > 2.58) expect(n.y).toBeLessThan(0.01);
      // Flat wall faces: the normal's share along t points away from the wall.
      else if (t1 - t0 < 1e-4) {
        const across = n.x * Math.cos(Math.PI / 9 + 0.05669) + n.z * Math.sin(Math.PI / 9 + 0.05669);
        expect(across * Math.sign(t0)).toBeLessThan(-0.99);
      }
    }
  });

  it("dresses once, takes no ray and cleans up", () => {
    const bare = new THREE.Group();
    expect(dressLinkLow(bare)).toBeNull();
    const { root, undo, mesh } = dressed();
    expect(dressLinkLow(root)).toBeNull();
    expect(root.children).toHaveLength(1);
    const { x, y, z } = mesh.geometry.boundingSphere!.center;
    expect(new THREE.Raycaster(new THREE.Vector3(x, y, z), new THREE.Vector3(0, 1, 0)).intersectObject(root, true)).toEqual([]);
    const gone: string[] = [];
    mesh.geometry.addEventListener("dispose", () => gone.push("geometry"));
    mesh.material.addEventListener("dispose", () => gone.push("material"));
    undo();
    expect(gone).toEqual(["geometry", "material"]);
    expect(root.children).toHaveLength(0);
    expect(root.userData.astraIkbLinkLow).toBeUndefined();
    expect(dressLinkLow(root)).not.toBeNull();
  });

  it("keeps the station's own tubes in view below the lining", async () => {
    const file = readFileSync(new URL("../../../../stations/ikebukuro/gteki/assets/ikebukuro_b1_lit.glb", import.meta.url));
    const loader = new GLTFLoader().register(() => ({ name: "headless-textures", loadTexture: async () => new THREE.Texture() }));
    const { scene } = await loader.parseAsync(new Uint8Array(file).buffer, "");
    scene.updateMatrixWorld(true);
    const tubes: Local[][] = [];
    scene.traverse((o) => {
      if (!(o instanceof THREE.Mesh) || o.userData.gteki_role !== "light_fixtures") return;
      const pos = o.geometry.getAttribute("position") as THREE.BufferAttribute, index = o.geometry.index as THREE.BufferAttribute | null;
      const count = index ? index.count : pos.count;
      // One tube is a 12-triangle box.
      for (let i = 0; i + 35 < count; i += 36) {
        const box = Array.from({ length: 36 }, (_, k) => local(new THREE.Vector3().fromBufferAttribute(pos, index ? index.getX(i + k) : i + k).applyMatrix4(o.matrixWorld)));
        if (box.every(({ s, t, h }) => s > 0 && s < 28.4 && Math.abs(t) < 3.46 && h > 2.3 && h < 3.6)) tubes.push(box);
      }
    });
    expect(tubes.length).toBeGreaterThan(0);
    const { mesh, tris } = dressed();
    const world = (s: number, t: number, h: number) => {
      const c = Math.cos(Math.PI / 9), n = Math.sin(Math.PI / 9);
      const a = -71.27 + 0.05666 * s + 0.99839 * t, b = -83.395 - 0.99839 * s + 0.05666 * t;
      return new THREE.Vector3(a * c - b * n, FLOOR + h, a * n + b * c);
    };
    const solid = new THREE.Mesh(mesh.geometry, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
    const bowls = tris.filter(({ p }) => p.every(({ t, h }) => Math.abs(t) < 0.3 && h < 2.7));
    expect(bowls.length).toBeGreaterThan(0);
    for (const box of tubes) {
      const [s0, s1] = range(box, "s"), [t0, t1] = range(box, "t"), [under] = range(box, "h");
      // Looking up at the middle of the tube, the lining is behind it.
      const hit = new THREE.Raycaster(world((s0 + s1) / 2, (t0 + t1) / 2, 1.5), new THREE.Vector3(0, 1, 0)).intersectObject(solid)[0];
      if (hit) expect(hit.point.y - FLOOR).toBeGreaterThan(under);
      // No lantern bowl shares a tube's footprint.
      expect(bowls.filter(({ p }) => {
        const [a, b] = range(p, "s"), [c, d] = range(p, "t");
        return b > s0 && a < s1 && d > t0 && c < t1;
      })).toEqual([]);
    }
  });
});
