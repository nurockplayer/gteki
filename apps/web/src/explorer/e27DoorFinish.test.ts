// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { readFileSync } from "node:fs";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { expect, it, vi } from "vitest";
import { dressShinjukuFittings } from "./astraShinjukuLower.ts";
import { makeE27DoorFinish } from "./e27DoorFinish.ts";

it("keeps both stripes on the solid parts of the real E27 fixed and sliding kit, without new draws", async () => {
  const bytes = readFileSync(new URL("../../../../stations/shinjuku/gteki/assets/look/gteki_shinjuku_platform.glb", import.meta.url));
  const kit = await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer, "");
  const root = new THREE.Group(), level = new THREE.Group();
  level.name = "level-B6";
  root.add(level);
  const parts = new Map<string, THREE.InstancedMesh>();
  const originals = new Map<THREE.InstancedMesh, THREE.Material>();
  kit.scene.traverse(o => {
    if (!(o instanceof THREE.Mesh)) return;
    const source = o.material as THREE.Material;
    const part = source.name.replace(/^gteki_platform_/, "");
    const mesh = new THREE.InstancedMesh(o.geometry, source, 2);
    // Relative heights from build.ts placePlatformPanels and update.
    const leaf = part.startsWith("leaf_");
    for (let i = 0; i < 2; i++) {
      const m = new THREE.Matrix4().makeRotationY(i * .29).scale(new THREE.Vector3(leaf ? 1 : 2.4, 1, 1));
      mesh.setMatrixAt(i, m.setPosition(i * 1.1, -42.87 + (leaf ? .62 : 0), -77));
    }
    level.add(mesh);
    parts.set(part, mesh);
    originals.set(mesh, source);
  });
  const before = [...level.children];
  const undo = dressShinjukuFittings(root)!;
  const material = (name: string) => parts.get(name)!.material as THREE.ShaderMaterial;
  const disposals: Array<ReturnType<typeof vi.fn>> = [];
  try {
    expect(level.children).toEqual(before);
    expect(dressShinjukuFittings(root)).toBeNull();
    for (const kind of ["fixed", "leaf"]) {
      const enamel = material(kind + "_enamel"), trim = material(kind + "_accent");
      expect(enamel.uniforms.ink!.value.getHex()).toBe(0xb21b50);
      expect(enamel.uniforms.ink!.value).toEqual(trim.uniforms.base!.value);
      expect(enamel.uniforms.base!.value.getHex()).toBe(0xf4f1e8);
      expect(enamel.vertexShader).toContain("position.y + pivot");
      expect(enamel.fragmentShader).toContain("fwidth(h)");
      const disposed = vi.fn();
      enamel.addEventListener("dispose", disposed);
      disposals.push(disposed);
      const band: THREE.Vector2 = enamel.uniforms.band!.value;
      const pivot: number = enamel.uniforms.pivot!.value;
      for (let i = 0; i < 2; i++) {
        const at = (part: string) => {
          const mesh = parts.get(kind + "_" + part)!, m = new THREE.Matrix4();
          mesh.getMatrixAt(i, m);
          mesh.geometry.computeBoundingBox();
          return mesh.geometry.boundingBox!.clone().applyMatrix4(m).translate(new THREE.Vector3(0, 42.87, 0));
        };
        const panel = at("enamel"), line = at("accent");
        expect(panel.min.y).toBeCloseTo(-.012, 4);
        expect(panel.max.y).toBeCloseTo(.52, 4);
        const m = new THREE.Matrix4();
        parts.get(kind + "_enamel")!.getMatrixAt(i, m);
        const toDeck = (h: number) => new THREE.Vector3(0, h - pivot, 0).applyMatrix4(m).y + 42.87;
        expect(toDeck(band.x)).toBeCloseTo(.38, 4);
        expect(toDeck(band.y)).toBeCloseTo(.444, 4);
        expect(line.min.y - toDeck(band.y)).toBeCloseTo(.0205, 4);
        expect(line.max.y).toBeLessThan(at("glass").min.y);
      }
      expect(material(kind + "_glass").transparent).toBe(true);
      expect(material(kind + "_frame").name).toContain("astra-alloy:");
      for (const part of ["frame", "accent", "glass"]) expect(material(kind + "_" + part).uniforms.band).toBeUndefined();
    }
    expect(material("plinth").uniforms.band).toBeUndefined();
  } finally {
    undo();
    for (const [mesh, source] of originals) {
      expect(mesh.material).toBe(source);
      mesh.dispose(); mesh.geometry.dispose(); source.dispose();
    }
  }
  for (const disposed of disposals) expect(disposed).toHaveBeenCalledOnce();
});

it("isolates B6 even when a shared enamel material is seen first on another level", () => {
  const source = new THREE.MeshStandardMaterial({ name: "gteki_platform_leaf_enamel", side: THREE.DoubleSide });
  const geometry = new THREE.BoxGeometry();
  const a = new THREE.InstancedMesh(geometry, source, 1), b = new THREE.InstancedMesh(geometry, source, 1);
  const above = new THREE.Group(), below = new THREE.Group();
  above.name = "level-B5"; below.name = "level-B6";
  above.add(a); below.add(b);
  const owned: THREE.ShaderMaterial[] = [];
  const finish = makeE27DoorFinish(owned);
  expect(finish(a, source)).toBeNull();
  const twin = finish(b, source)!;
  expect(twin.side).toBe(source.side);
  expect(finish(a, source)).toBeNull();
  expect(finish(b, source)).toBe(twin);
  expect(owned).toEqual([twin]);
  a.dispose(); b.dispose(); geometry.dispose(); source.dispose(); twin.dispose();
});

it("leaves a mesh with a hidden material undrawn (#1235)", () => {
  const hidden = new THREE.MeshBasicMaterial({ name: "mat.nosing", visible: false });
  const root = new THREE.Group(), geometry = new THREE.BoxGeometry();
  const query = new THREE.Mesh(geometry, hidden), drawn = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ name: "mat.nosing" }));
  root.add(query, drawn);
  const before = drawn.material, undo = dressShinjukuFittings(root)!;
  expect(drawn.material).not.toBe(before);
  expect(query.material.visible).toBe(false);
  undo();
  expect([query.material, drawn.material]).toEqual([hidden, before]);
  geometry.dispose(); hidden.dispose(); before.dispose();
});
