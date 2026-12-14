import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { clipTriangleXZ, hallTriangles, skirtStrips, type HallRect } from "./astraIkebukuro.ts";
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
