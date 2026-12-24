import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";
import { markAstraShell } from "@gteki/scene-api";
import { astraFinishFor } from "./astraSkin.ts";
import { dressE27Terrazzo } from "./e27Terrazzo.ts";

function floorMaterial() {
  const m = new THREE.MeshStandardMaterial({ name: "mat.floorPlatform", map: new THREE.Texture(), lightMap: new THREE.Texture() });
  m.onBeforeCompile = vi.fn();
  m.customProgramCacheKey = () => "shinjuku-finite-bump-v1";
  markAstraShell(m);
  return m;
}
const mesh = (m: THREE.Material) => new THREE.Mesh(new THREE.PlaneGeometry(1, 1), m);
const compile = (m: THREE.Material) => {
  const shader = {
    vertexShader: "#include <project_vertex>\nvoid main() {\n}",
    fragmentShader: "#include <map_fragment>\n#include <roughnessmap_fragment>\nvoid main() {\n}",
  };
  m.onBeforeCompile(shader as unknown as THREE.WebGLProgramParametersWithUniforms, {} as THREE.WebGLRenderer);
  return shader;
};

describe("dressE27Terrazzo", () => {
  it("swaps only mat.floorPlatform, shares maps, and restores on disposal", () => {
    const source = floorMaterial(), other = new THREE.MeshStandardMaterial({ name: "mat.floor" });
    const a = mesh(source), b = mesh(other);
    const undo = dressE27Terrazzo([a, b], -22.5)!;
    const twin = a.material as THREE.MeshStandardMaterial;
    expect(twin).not.toBe(source);
    expect(twin.name).toBe(source.name);
    expect(twin.map).toBe(source.map);
    expect(twin.lightMap).toBe(source.lightMap);
    expect(b.material).toBe(other);
    const dispose = vi.spyOn(twin, "dispose");
    undo();
    expect(a.material).toBe(source);
    expect(dispose).toHaveBeenCalled();
    expect(dressE27Terrazzo([b], 0)).toBeNull();
  });

  it("survives the Astra skin: the original is converted, the twin is kept", () => {
    const source = floorMaterial(), a = mesh(source);
    expect(astraFinishFor(source)).not.toBeNull();
    dressE27Terrazzo([a], -22.5);
    expect(astraFinishFor(a.material as THREE.Material)).toBeNull();
  });

  it("calls the source hook live, edits only albedo and roughness, and stays dark-free of emission", () => {
    const source = floorMaterial(), a = mesh(source);
    dressE27Terrazzo([a], -22.5);
    const twin = a.material as THREE.MeshStandardMaterial;
    const shader = compile(twin);
    expect(source.onBeforeCompile).toHaveBeenCalledTimes(1);
    expect(shader.fragmentShader).toContain("vMapUv*4.");
    expect(shader.fragmentShader).toContain("abs(vTzW.y-(-22.500))");
    expect(shader.fragmentShader).toContain("roughnessFactor = mix(");
    expect(shader.fragmentShader).not.toMatch(/emissive|discard|outgoingLight|gl_FragColor/);
    expect(shader.fragmentShader).not.toContain("--");
    expect(twin.customProgramCacheKey()).toContain("shinjuku-finite-bump-v1|astra-e27-terrazzo");
  });
});
