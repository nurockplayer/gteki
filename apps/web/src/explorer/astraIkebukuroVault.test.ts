// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { dressIkebukuroVault, vaultCut } from "./astraIkebukuroVault.ts";
import { vaultPoint } from "./astraIkebukuroVaultKit.ts";

type Twin = { mesh: THREE.Mesh; twin: THREE.Material; original: THREE.Material };
type Disposable = THREE.EventDispatcher<{ dispose: object }>;
const TUBE = 36;

/** Three 1.2 m tubes in world space: in the passage's ceiling, a storey above it, and beyond its north mouth. */
function tubes(): THREE.BufferGeometry {
  return mergeGeometries(([[15, 0, 2.9], [15, 0, 5.2], [31.5, 0, 2.9]] as const).map(([s, t, h]) =>
    new THREE.BoxGeometry(1.2, 0.05, 0.1).translate(...vaultPoint(s, t, h))));
}
/** Triangles with an area left in each tube. */
function lit({ geometry }: THREE.Mesh): number[] {
  const { index } = geometry, pos = geometry.getAttribute("position"), count = [0, 0, 0];
  const at = (k: number) => new THREE.Vector3().fromBufferAttribute(pos, index ? index.getX(k) : k);
  for (let k = 0; k < (index ?? pos).count; k += 3) if (new THREE.Triangle(at(k), at(k + 1), at(k + 2)).getArea() > 1e-6) count[Math.floor(k / TUBE)]!++;
  return count;
}
/** Everything the renderer would draw: meshes, lines, points and sprites. */
function drawn(root: THREE.Object3D): THREE.Mesh[] {
  const out: THREE.Mesh[] = [];
  root.traverse((o) => { if ("material" in o) out.push(o as THREE.Mesh); });
  return out;
}
function station() {
  const root = new THREE.Group();
  root.position.set(3, -2, 5);
  root.rotation.y = 0.4;
  root.updateMatrixWorld(true);
  root.userData.astraIkebukuro = {};
  const inRoot = root.matrixWorld.clone().invert();
  const fixture = (geometry: THREE.BufferGeometry, role: string) => {
    const mesh = new THREE.Mesh(geometry.applyMatrix4(inRoot), new THREE.MeshBasicMaterial());
    mesh.userData.gteki_role = role;
    root.add(mesh);
    return mesh;
  };
  const lamps = [fixture(tubes(), "light_fixtures"), fixture(tubes().toNonIndexed(), "light_fixtures")];
  return { root, lamps, sign: fixture(tubes(), "signs") };
}

describe("Apple Road's desktop vault (2026-12-23 JST)", () => {
  beforeEach(() => {
    const ink = new Proxy({}, { get: () => () => ({ addColorStop() {} }), set: () => true });
    vi.stubGlobal("document", { createElement: () => ({ width: 0, height: 0, getContext: () => ink }) });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("mounts once in six draws, puts out only the passage's tubes, and leaves the station as it found it", () => {
    expect(dressIkebukuroVault(new THREE.Group())).toBeNull();
    const { root, lamps, sign } = station(), before = drawn(root), indices = before.map((o) => o.geometry.index);
    const entry = (): Twin => ({ mesh: new THREE.Mesh(), twin: new THREE.MeshNormalMaterial(), original: new THREE.MeshBasicMaterial() });
    const kept = [entry(), entry()], twins: Twin[] = root.userData.gteki_gtao_depth_twins = [kept[0]!];
    const undo = dressIkebukuroVault(root)!;
    const added = drawn(root).filter((o) => !before.includes(o));
    // The vault's lining, floor, case glass and shop rooms, then the west gallery's rooms and glass.
    expect(added).toHaveLength(6);
    for (const o of added) {
      expect(Array.isArray(o.material), o.name).toBe(false);
      const pos = o.geometry.getAttribute("position");
      expect((o.geometry.index ?? pos).count, o.name).toBeGreaterThan(0);
      expect((pos.array as Float32Array).every(Number.isFinite), o.name).toBe(true);
    }
    // A second pass of the dressers must not lay it again.
    expect(dressIkebukuroVault(root)).toBeNull();
    expect(drawn(root)).toHaveLength(before.length + 6);
    expect(lamps.map(lit)).toEqual([[0, 12, 12], [0, 12, 12]]);
    expect(lamps.map((o) => o.geometry.index!.count)).toEqual([3 * TUBE, 3 * TUBE]);
    expect(lit(sign)).toEqual([12, 12, 12]);
    const own = twins.slice(1);
    expect(own).toHaveLength(2);
    for (const { mesh, original } of own) expect(added.includes(mesh) && mesh.material === original).toBe(true);
    const sheets = new Set(added.flatMap((o) => Object.values((o.material as THREE.ShaderMaterial).uniforms).map((u) => u.value).filter((v) => v instanceof THREE.Texture)));
    expect(sheets.size).toBe(1);
    const owned = [...added.flatMap((o) => [o.geometry, o.material]), ...own.map((t) => t.twin), ...sheets] as Disposable[];
    const freed = owned.map(() => 0);
    owned.forEach((o, i) => o.addEventListener("dispose", () => { freed[i]!++; }));
    // Another layer registers later; teardown must not take its entry.
    twins.push(kept[1]!);
    undo();
    expect(freed).toEqual(owned.map(() => 1));
    expect(twins.map((t) => kept.indexOf(t))).toEqual([0, 1]);
    expect(root.children.map((o) => before.indexOf(o as THREE.Mesh))).toEqual([0, 1, 2]);
    before.forEach((o, i) => expect(o.geometry.index === indices[i]).toBe(true));
    expect(lamps.map(lit)).toEqual([[12, 12, 12], [12, 12, 12]]);
    expect(root.userData.astraIkbVault).toBeUndefined();
  }, 30_000);

  it("refuses to cut a hall fade it cannot find, which would lay both floors at once", () => {
    const uniforms = { reach: { value: 1 } };
    expect(vaultCut({ glsl: "float astraFade(vec2 p){ return 1.; }", uniforms }).uniforms).toBe(uniforms);
    expect(() => vaultCut({ glsl: "float hallFade(vec2 p){ return 1.; }", uniforms })).toThrow();
  });
});
