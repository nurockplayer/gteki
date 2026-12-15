import { readFileSync } from "node:fs";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { expect, it } from "vitest";
import graph from "../gteki/graph.json";
import { cutDepatoCeilings } from "./depato-ceiling.ts";
import { ikebukuroDepatoLayouts } from "./depato/pilot.ts";

const loader = new GLTFLoader().register(() => ({ name: "headless-textures", loadTexture: async () => new THREE.Texture() }));
const ROLES = new Set(["ceiling", "light_fixtures"]);

/** World-space ceiling and ceiling-light triangles of the station GLB that can cover a pixel. */
function ceilingTriangles(root: THREE.Object3D) {
  root.updateMatrixWorld(true);
  const triangles: THREE.Triangle[] = [];
  root.traverse(object => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh || !ROLES.has(mesh.userData.gteki_role ?? mesh.name)) return;
    const position = mesh.geometry.getAttribute("position"), index = mesh.geometry.index;
    const count = index ? index.count : position.count;
    for (let t = 0; t < count; t += 3) {
      const [a, b, c] = [0, 1, 2].map(k =>
        new THREE.Vector3().fromBufferAttribute(position, index ? index.getX(t + k) : t + k).applyMatrix4(mesh.matrixWorld));
      const triangle = new THREE.Triangle(a, b, c);
      // Zero-area slivers draw nothing.
      if (triangle.getArea() > 1e-4) triangles.push(triangle);
    }
  });
  return triangles;
}
const key = ({ a, b, c }: THREE.Triangle) => [a, b, c].map(p => p.toArray().map(v => v.toFixed(3)).join(",")).join("|");
/** Interior sample points of a triangle. */
const samples = ({ a, b, c }: THREE.Triangle) => [0.1, 0.3, 0.5, 0.7, 0.9].flatMap(u => [0.1, 0.3, 0.5, 0.7, 0.9]
  .filter(v => u + v < 0.95).map(v => new THREE.Vector3().addScaledVector(a, 1 - u - v).addScaledVector(b, u).addScaledVector(c, v)));

it("keeps the station B1 ceiling out of the Tobu B1 hall and leaves it everywhere else", async () => {
  const bytes = readFileSync(new URL("../gteki/assets/ikebukuro_b1_lit.glb", import.meta.url));
  const gltf = await loader.parseAsync(new Uint8Array(bytes).buffer, "");
  const layouts = ikebukuroDepatoLayouts();
  const tobu = layouts.find(p => p.input.store.id === "tobu-ikebukuro")!;
  const parco = layouts.find(p => p.input.store.id === "ikebukuro-parco")!;
  const hall = tobu.plate("B1"), b1 = tobu.height("B1"), above = tobu.height("1F");
  const inHall = (p: THREE.Vector3) => p.y > b1 && p.y < above && hall.contains([p.x, p.z]);
  const centroid = (t: THREE.Triangle) => t.getMidpoint(new THREE.Vector3());
  const inParco = (t: THREE.Triangle) => {
    const c = centroid(t);
    return c.y > parco.height("B1") && c.y < parco.height("1F") && parco.plate("B1").contains([c.x, c.z]);
  };

  const before = ceilingTriangles(gltf.scene);
  expect(before.filter(t => inHall(centroid(t))).length, "the GLB has station ceiling over the Tobu B1 plate").toBeGreaterThan(100);

  cutDepatoCeilings(THREE, gltf.scene, layouts, graph);
  const after = ceilingTriangles(gltf.scene);
  expect(after.filter(t => inHall(centroid(t))).length, "station ceiling triangles left inside the Tobu B1 hall").toBe(0);
  // Outside the hall every station ceiling point is still covered: untouched triangles keep their exact vertices,
  // and triangles that straddle the plate edge keep their outside pieces.
  const kept = new Set(after.map(key));
  const changed = before.filter(t => !kept.has(key(t)));
  const closest = new THREE.Vector3();
  const uncovered = changed.flatMap(samples).filter(p => !inHall(p) &&
    !after.some(t => t.closestPointToPoint(p, closest).distanceToSquared(p) < 1e-6));
  expect(uncovered.length, `station ceiling points lost outside the Tobu B1 hall, e.g. ${uncovered[0]?.toArray()}`).toBe(0);
  // PARCO's B1 shares the Northeast passage with the station; its own cut keeps that ceiling (#1980).
  expect(after.filter(inParco).length).toBe(before.filter(inParco).length);
});
