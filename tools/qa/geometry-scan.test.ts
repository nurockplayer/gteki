import { describe, expect, it } from "vitest";
import { scanGeometry, THREE, type CoplanarRow, type DetachedRow } from "../../packages/godot/src/geometry-defects.ts";

const mesh = (name: string, geometry: THREE.BufferGeometry, x: number, y: number, z: number) => {
  const m = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ name: `mat.${name}` }));
  m.name = name; m.position.set(x, y, z);
  return m;
};
const scan = (...meshes: THREE.Mesh[]) => {
  const root = new THREE.Group();
  root.name = "root";
  root.add(...meshes);
  return scanGeometry([root], [new THREE.Vector3(0, 0, 5)]).rows;
};
const quad = (name: string, x: number, z: number) => mesh(name, new THREE.PlaneGeometry(2, 1), x, 0, z);

describe("coplanar overlaps", () => {
  it("lists two overlapping quads in one plane once, with their overlap", () => {
    const rows = scan(quad("a", 0, 0), quad("b", 1.5, 0)) as CoplanarRow[];
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ kind: "coplanar", a: { name: "a", path: "root/a" }, b: { name: "b", path: "root/b" } });
    expect(rows[0]!.areaM2).toBeCloseTo(0.5, 6);
    expect(rows[0]!.min[0]).toBeCloseTo(0.5, 6);
    expect(rows[0]!.max[0]).toBeCloseTo(1, 6);
    expect(rows[0]!.score).toBeGreaterThan(0);
  });
  it("ignores quads 5 cm apart and quads that share an edge", () => {
    expect(scan(quad("a", 0, 0), quad("b", 1.5, 0.05))).toEqual([]);
    expect(scan(quad("a", 0, 0), quad("b", 2, 0))).toEqual([]);
  });
});

describe("detached parts", () => {
  const floor = () => { const g = new THREE.PlaneGeometry(10, 10); g.rotateX(-Math.PI / 2); return mesh("floor", g, 0, 0, 0); };
  const box = (y: number) => mesh("box", new THREE.BoxGeometry(1, 1, 1), 0, y, 0);
  it("lists a box floating 0.5 m clear of everything", () => {
    const rows = scan(floor(), box(1)) as DetachedRow[];
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ kind: "detached", part: { name: "box" }, nearest: { name: "floor" }, min: [-0.5, 0.5, -0.5], max: [0.5, 1.5, 0.5] });
    expect(rows[0]!.gapM).toBeCloseTo(0.5, 6);
  });
  it("ignores the same box resting on the floor", () => {
    expect(scan(floor(), box(0.5))).toEqual([]);
  });
});
