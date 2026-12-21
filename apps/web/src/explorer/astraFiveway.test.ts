import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { fivewayGLSL, paintFiveway } from "./astraFiveway.ts";

describe("five-way crossing on the 60-dori slabs", () => {
  it("lands in three's basic shader, after outgoingLight and the fog, and comes off again", () => {
    const material = new THREE.MeshBasicMaterial(), key = material.customProgramCacheKey();
    const undo = paintFiveway(material, "/* dusk */");
    const { vertexShader, fragmentShader } = THREE.ShaderLib.basic;
    const shader = { vertexShader, fragmentShader, uniforms: {} } as THREE.WebGLProgramParametersWithUniforms;
    material.onBeforeCompile(shader, null as unknown as THREE.WebGLRenderer);
    expect(shader.vertexShader).toContain("varying vec3 vFiveway;");
    expect(shader.vertexShader).toContain("vFiveway = (modelMatrix");
    const at = ["/* dusk */", "vec3 outgoingLight", "#include <fog_fragment>", fivewayGLSL].map((s) => shader.fragmentShader.indexOf(s));
    expect(at[0]).toBeGreaterThan(-1);
    expect(at).toEqual([...at].sort((a, b) => a - b));
    expect(material.customProgramCacheKey()).not.toBe(key);
    undo();
    expect(material.customProgramCacheKey()).toBe(key);
  });
});
