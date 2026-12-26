import * as THREE from "three";
import { expect, it } from "vitest";
import { b1HeroZone } from "../../../../stations/shinjuku/scene/b1-lightmap.ts";
import { astraSkinRequested, bindHallLights, toneKeptMaterials } from "./astraSkin.ts";

it("uses the tile albedo alongside the bake for Shinjuku's phone hall lighting only", () => {
  expect(astraSkinRequested("?station=shinjuku&next=1")).toBe(true);
  for (const low of [true, false]) {
    const floors = ["mat.floor", "mat.floorPaid"].map(name =>
      new THREE.Mesh(new THREE.PlaneGeometry(), new THREE.MeshStandardMaterial({ name })));
    const root = new THREE.Group().add(...floors);
    const zone = b1HeroZone({ THREE } as Parameters<typeof b1HeroZone>[0], root);
    const unbind = bindHallLights(floors, [new THREE.Matrix4()], new THREE.Vector2(1, 0), -7.8, [4, 3.6]);
    toneKeptMaterials(root, low);
    for (const floor of floors) {
      const shader = { ...THREE.ShaderLib.standard, uniforms: {} };
      floor.material.onBeforeCompile(shader as unknown as THREE.WebGLProgramParametersWithUniforms, {} as THREE.WebGLRenderer);
      const stone = shader.fragmentShader.match(/vec3 stone = ([^;]+);/)![1]!;
      expect(stone).toContain("baked");
      expect(stone.includes("diffuseColor.rgb")).toBe(low);
      expect(shader.fragmentShader).toMatch(/if \(b1Enabled\)[\s\S]+hallStone\(vB1Point,stone,baked/);
    }
    unbind();
    zone.dispose();
  }
});
