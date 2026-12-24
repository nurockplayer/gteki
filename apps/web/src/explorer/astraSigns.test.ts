import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { dressAstraSigns } from "./astraSigns.ts";

/** A Shinjuku-style sign root as build.ts buildSigns leaves it: one board, its atlas faces, case, stub rods, ceiling. */
function shinjukuRoot() {
  const root = new THREE.Group();
  const group = new THREE.Group();
  group.name = "sign:n:1";
  group.position.set(2, 2.45, -5);
  const faces: THREE.BufferGeometry[] = [];
  const corners = [1, -1].map((side) => {
    const plane = new THREE.PlaneGeometry(1.9, 0.475).applyMatrix4(new THREE.Matrix4().makeRotationY(side > 0 ? 0 : Math.PI)
      .setPosition(2, 2.45, -5 + side * 0.04));
    faces.push(plane);
    const p = plane.getAttribute("position");
    return { id: "n:1", corners: Array.from({ length: p.count }, (_, i) => [p.getX(i), p.getY(i), p.getZ(i)]) };
  });
  group.userData = { gteki_role: "sign", faces: corners, nodeId: "n:1" };
  const atlas = new THREE.Texture({ width: 16, height: 16 });
  const faceMesh = new THREE.Mesh<THREE.BufferGeometry, THREE.Material>(faces[0]!, new THREE.MeshStandardMaterial({ map: atlas, emissiveMap: atlas, emissive: "#ffffff", emissiveIntensity: 0.2 }));
  faceMesh.name = "sign-faces:station:0";
  const cases = new THREE.Mesh(new THREE.BoxGeometry(1.96, 0.5, 0.07), new THREE.MeshStandardMaterial({ color: "#2b2d30" }));
  cases.name = "sign-cases";
  const rods = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.55, 6), new THREE.MeshStandardMaterial({ color: "#888888", roughness: 0.4, metalness: 0.8 }));
  const ceiling = new THREE.Mesh(new THREE.PlaneGeometry(20, 20).rotateX(Math.PI / 2).translate(2, 3, -5), new THREE.MeshStandardMaterial({ name: "mat.ceiling" }));
  root.add(group, faceMesh, cases, rods, ceiling);
  return { root, group, faceMesh, cases, rods, atlas };
}

describe("dressAstraSigns (Shinjuku)", () => {
  it("hangs each board in one rally hardware draw, keeps faces and atlas, and restores", () => {
    const { root, group, faceMesh, cases, rods, atlas } = shinjukuRoot();
    const userData = JSON.stringify(group.userData);
    const positions = Array.from(faceMesh.geometry.getAttribute("position").array);
    const oldFace = faceMesh.material;
    const atlasVersion = atlas.version;

    const restore = dressAstraSigns(root, "shinjuku")!;
    const hardware = root.getObjectByName("astra-sign-hardware") as THREE.Mesh;
    expect(hardware.userData.gteki_role).toBe("sign");
    expect(cases.visible).toBe(false);
    expect(rods.visible).toBe(false);
    // Case 4 cm proud of the 1.9 m face on each side; the rods stop at the ceiling (y = 3) under their cleats.
    hardware.geometry.computeBoundingBox();
    const box = hardware.geometry.boundingBox!;
    expect(box.max.x - box.min.x).toBeCloseTo(1.9 + 0.08 + 0.03, 3);
    expect(box.max.y).toBeCloseTo(3, 3);
    // Faces: same geometry, same atlas, now an unlit lightbox.
    expect(faceMesh.material).toBeInstanceOf(THREE.MeshBasicMaterial);
    expect((faceMesh.material as THREE.MeshBasicMaterial).map).toBe(atlas);
    expect((faceMesh.material as THREE.MeshBasicMaterial).toneMapped).toBe(false);
    expect(Array.from(faceMesh.geometry.getAttribute("position").array)).toEqual(positions);
    expect(JSON.stringify(group.userData)).toBe(userData);
    expect(atlas.version).toBe(atlasVersion);

    // Idempotent: a later pass adds nothing.
    const children = root.children.length;
    expect(dressAstraSigns(root, "shinjuku")).toBeNull();
    expect(root.children.length).toBe(children);

    restore();
    expect(root.getObjectByName("astra-sign-hardware")).toBeUndefined();
    expect(cases.visible && rods.visible).toBe(true);
    expect(faceMesh.material).toBe(oldFace);
    expect(dressAstraSigns(root, "shinjuku")).not.toBeNull();
  });
});

describe("dressAstraSigns (Ikebukuro)", () => {
  it("turns housing, mounts and frame kit to rally alloy, leaves faces, dresses late frames once, restores", () => {
    const root = new THREE.Group();
    const signs = new THREE.Group();
    signs.name = "ikebukuro_signs";
    const housing = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial({ color: 0x4f565f }));
    const mounts = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial({ color: 0x45484a }));
    mounts.name = "ikebukuro-sign-mounts";
    const face = new THREE.Mesh(new THREE.PlaneGeometry(), new THREE.MeshBasicMaterial({ map: new THREE.Texture(), toneMapped: false }));
    face.name = "sign-faces-0";
    signs.add(housing, mounts, face);
    root.add(signs);
    const faceMaterial = face.material, housingMaterial = housing.material;

    const restore = dressAstraSigns(root, "ikebukuro")!;
    expect(housing.material).toBeInstanceOf(THREE.ShaderMaterial);
    expect(mounts.material).toBeInstanceOf(THREE.ShaderMaterial);
    expect(face.material).toBe(faceMaterial);
    expect(dressAstraSigns(root, "ikebukuro")).toBeNull();

    const rod = new THREE.InstancedMesh(new THREE.CylinderGeometry(), new THREE.MeshStandardMaterial(), 2);
    rod.name = "kit_sign_frame:rod:0_0";
    root.add(rod);
    const late = dressAstraSigns(root, "ikebukuro")!;
    expect(rod.material).toBeInstanceOf(THREE.ShaderMaterial);
    late();
    restore();
    expect(housing.material).toBe(housingMaterial);
    expect(rod.material).toBeInstanceOf(THREE.MeshStandardMaterial);
  });
});
