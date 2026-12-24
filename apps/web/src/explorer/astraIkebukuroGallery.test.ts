import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { dressWestGallery } from "./astraIkebukuroGallery.ts";
import { DX, DZ, FLOOR_Y, OX, OZ, TX, TZ, vaultPoint, WEST } from "./astraIkebukuroVaultKit.ts";

type Entry = { mesh: THREE.Mesh; twin: THREE.Material; original: THREE.Material };
const twinsOf = (root: THREE.Object3D) => root.userData.gteki_gtao_depth_twins as Entry[];
/** The glass: [south, north] of each window, its plane, sill and head. */
const WINDOWS = [[10.761, 15.155], [16.06, 21.037]] as const, GLASS = -3.525, SILL = 0.335, HEAD = 2.045;

function dress(root = new THREE.Group()) {
  const dispose = dressWestGallery(root);
  root.updateMatrixWorld(true);
  const meshes: THREE.Mesh[] = [];
  root.traverse((o) => { if (o instanceof THREE.Mesh) meshes.push(o); });
  const shops = twinsOf(root).at(-1)!.mesh, panes = meshes.find((o) => o !== shops)!;
  return { root, dispose, meshes, shops, panes };
}
/** A vertex in the passage frame (s, t, h), through the mesh's own world matrix. */
function local(mesh: THREE.Mesh, i: number, p = new THREE.Vector3()): [number, number, number] {
  p.fromBufferAttribute(mesh.geometry.getAttribute("position"), i).applyMatrix4(mesh.matrixWorld);
  const x = p.x - OX, z = p.z - OZ;
  return [x * DX + z * DZ, x * TX + z * TZ, p.y - FLOOR_Y];
}
const inWorld = (s: number, t: number, h: number) => new THREE.Vector3(...vaultPoint(s, t, h));

describe("Apple Road's west gallery (2026-12-23 JST)", () => {
  it("draws both windows in two untextured calls and under 120,000 triangles", () => {
    const { dispose, meshes, shops, panes } = dress();
    expect(meshes).toHaveLength(2);
    const tris = meshes.map((o) => (o.geometry.index ?? o.geometry.getAttribute("position")).count / 3);
    expect(tris[0]! + tris[1]!).toBeLessThan(120_000);
    // Two furnished rooms, not an emptied shell.
    expect(shops.geometry.index!.count / 3).toBeGreaterThan(80_000);
    expect(panes.geometry.getAttribute("position").count).toBe(12);
    for (const o of meshes) expect(Object.keys((o.material as THREE.ShaderMaterial).uniforms)).toEqual([]);
    dispose();
  });

  it("has finite attributes, and every vertex belongs to a face", () => {
    const { dispose, meshes, shops } = dress();
    for (const o of meshes) for (const attribute of Object.values(o.geometry.attributes)) {
      expect((attribute.array as Float32Array).every(Number.isFinite)).toBe(true);
    }
    const index = shops.geometry.index!, count = shops.geometry.getAttribute("position").count, used = new Uint8Array(count);
    for (let i = 0; i < index.count; i++) used[index.getX(i)] = 1;
    expect(used.every((v) => v === 1)).toBe(true);
    dispose();
  });

  it("keeps the rooms behind the glass and the joinery between the glass and the wall face", () => {
    const { dispose, shops, panes } = dress(), info = shops.geometry.getAttribute("info");
    const bounds = [0, 1, 2].map(() => new THREE.Box3()), p = new THREE.Vector3();
    for (let i = 0; i < info.count; i++) bounds[info.getY(i)]!.expandByPoint(p.set(...local(shops, i)));
    WINDOWS.forEach(([a, b], room) => {
      const { min, max } = bounds[room]!;
      expect(max.y).toBeLessThan(GLASS + 1e-3);
      expect(min.y).toBeGreaterThan(GLASS - 2.51);
      expect(min.x).toBeGreaterThan(a - 0.33); expect(max.x).toBeLessThan(b + 0.33);
      expect(min.z).toBeGreaterThan(-1e-3); expect(max.z).toBeLessThan(2.63);
    });
    // Nothing stands out into the walk, so the wall's own collider still describes it.
    expect(bounds[2]!.min.y).toBeGreaterThan(GLASS); expect(bounds[2]!.max.y).toBeLessThan(-WEST);
    for (let i = 0; i < 12; i++) {
      const [s, t, h] = local(panes, i), [a, b] = WINDOWS[i < 6 ? 0 : 1];
      expect(Math.min(Math.abs(s - a), Math.abs(s - b))).toBeLessThan(1e-3);
      expect(t).toBeCloseTo(GLASS + 0.004, 3);
      expect(Math.min(Math.abs(h - SILL), Math.abs(h - HEAD))).toBeLessThan(1e-3);
    }
    dispose();
  });

  it("closes every line of sight through the glass, so no culled face leaves a hole", () => {
    const { dispose, shops } = dress(), hits: THREE.Intersection[] = [];
    for (const [a, b] of WINDOWS) for (const [es, et, eh] of [[a - 3, -1.5, 1.5], [(a + b) / 2, 2.5, 1.1], [b + 3, 0, 2.2]] as const) {
      for (const u of [0.02, 0.5, 0.98]) for (const v of [0.03, 0.97]) {
        const at = inWorld(a + (b - a) * u, GLASS, SILL + (HEAD - SILL) * v), eye = inWorld(es, et, eh);
        hits.length = 0;
        THREE.Mesh.prototype.raycast.call(shops, new THREE.Raycaster(at, at.clone().sub(eye).normalize()), hits);
        expect(hits.length, `from s ${es} through ${u}, ${v}`).toBeGreaterThan(0);
      }
    }
    dispose();
  });

  it("lands on the same world positions under a moved, turned and scaled root", () => {
    const plain = dress(), root = new THREE.Group();
    root.position.set(12, -4, 30); root.rotation.set(0.1, 0.7, -0.2); root.scale.setScalar(1.5);
    const moved = dress(root);
    for (const key of ["shops", "panes"] as const) {
      const a = plain[key], b = moved[key], count = a.geometry.getAttribute("position").count;
      expect(b.geometry.getAttribute("position").count).toBe(count);
      for (let i = 0; i < count; i += key === "shops" ? 997 : 1) {
        const p = local(a, i), q = local(b, i);
        for (let k = 0; k < 3; k++) expect(q[k]).toBeCloseTo(p[k]!, 3);
      }
    }
    plain.dispose(); moved.dispose();
  });

  it("is look only: no ray meets it and the station's skin leaves it alone", () => {
    const { root, dispose, meshes } = dress(), eye = inWorld(18.5, 0, 1.5);
    const ray = new THREE.Raycaster(eye, inWorld(18.5, GLASS, 1.2).sub(eye).normalize());
    expect(ray.intersectObject(root, true)).toEqual([]);
    for (const o of meshes) expect(o.userData.astraSkin).toBe(false);
    dispose();
  });

  it("adds its GTAO twin to the root's own list and takes only that one away", () => {
    const root = new THREE.Group(), other: Entry = { mesh: new THREE.Mesh(), twin: new THREE.MeshNormalMaterial(), original: new THREE.MeshBasicMaterial() };
    const list = root.userData.gteki_gtao_depth_twins = [other];
    const { dispose, meshes, shops } = dress(root);
    expect(twinsOf(root)).toBe(list);
    expect(list).toHaveLength(2);
    const own = list[1]!;
    expect(own.original).toBe(shops.material);
    expect(own.twin.allowOverride).toBe(false);
    const freed: unknown[] = [], owned = [own.twin, ...meshes.flatMap((o) => [o.geometry, o.material as THREE.Material])];
    for (const o of owned) (o as THREE.EventDispatcher<{ dispose: object }>).addEventListener("dispose", () => freed.push(o));
    // A later layer's entry must survive as well, whatever the order of teardown.
    const later = { ...other };
    list.push(later);
    dispose();
    expect(list).toEqual([other, later]);
    expect(root.children).toHaveLength(0);
    expect(new Set(freed)).toEqual(new Set(owned));
  });
});
