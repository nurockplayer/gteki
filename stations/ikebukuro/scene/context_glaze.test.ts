// Building facade glazing (2026-12-17 JST): the context building material's facade branch only. Roads and the
// plain material keep their shader; the facade stays on the same varyings, uniforms, cache key and fallback.
import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { createContextMaterial } from "./context.ts";

const compile = (mat: THREE.MeshBasicMaterial, src = THREE.ShaderLib.basic) => {
  const shader = { vertexShader: src.vertexShader, fragmentShader: src.fragmentShader } as THREE.WebGLProgramParametersWithUniforms;
  mat.onBeforeCompile(shader, null as never);
  return shader;
};
const facade = () => compile(createContextMaterial(THREE, { streetY: 32.5, facade: true }));
/** The facade code injected into main, from its first line to three's opaque chunk. */
const facadeBody = (f: string) => f.slice(f.indexOf("float ctxHeight"), f.lastIndexOf("#include <opaque_fragment>"));
const count = (s: string, re: RegExp) => (s.match(re) ?? []).length;

describe("context facade glazing", () => {
  it("reflects a camera-dependent sky and city in the glass, on the building material only", () => {
    const f = facade().fragmentShader;
    expect(f).toContain("normalize( vCtxPos - cameraPosition )");
    expect(f).toContain("reflect( ctxV, ctxN )");
    expect(f).toContain("outgoingLight = mix( outgoingLight, ctxGlass, ctxWall * ctxUpper * ctxWindow );");
    expect(f).toContain("outgoingLight = mix( outgoingLight, ctxShop, ctxWall * ctxStore );");
    for (const other of [createContextMaterial(THREE, { streetY: 32.5 }), createContextMaterial(THREE, { color: 0x62635f })]) {
      const g = compile(other).fragmentShader;
      expect(g).not.toContain("cameraPosition");
      expect(g).not.toMatch(/ctx(Glass|Env|Alu|Shop)/);
    }
  });

  it("keeps the structural rhythm: 4 m ground storey, 3.6 m floors, 1.8 m bays, 7.2 m pilasters, the same window and shop bands", () => {
    const b = facadeBody(facade().fragmentShader);
    for (const s of ["mod( ctxHeight - 4.0, 3.6 )", "mod( ctxAlong + 0.9, 1.8 )", "mod( ctxAlong + 3.6, 7.2 )", "ctxBand( 1.1, 2.5, ctxFloor ) * ctxEdge( 0.075, ctxMullion )",
      "ctxBand( 0.4, 2.6, ctxHeight ) * ctxEdge( 0.06, ctxMullion )", "ctxBand( 2.8, 3.4, ctxHeight )", "ctxBand( 0.0, 0.25, ctxHeight )", "ctxEdge( 4.0, ctxHeight )"]) expect(b).toContain(s);
    expect(b).toContain("float ctxWall = 1.0 - step( 0.5, abs( ctxN.y ) );");
  });

  it("is mobile-restrained: no loops, textures or new uniforms; every derivative is guarded and has a fallback", () => {
    const { vertexShader: v, fragmentShader: f } = facade();
    const plain = compile(createContextMaterial(THREE, { streetY: 32.5 }));
    expect(f.slice(f.indexOf("varying vec3 vCtxPos;"), f.indexOf("void main")) + facadeBody(f)).not.toMatch(/\b(for|while)\s*\(|texture2?D?\s*\(|sampler/);
    expect(count(f, /\buniform\b/g)).toBe(count(plain.fragmentShader, /\buniform\b/g));
    expect(count(v, /\bvarying\b/g)).toBe(count(plain.vertexShader, /\bvarying\b/g) + 1);
    let guarded = false, calls = 0;
    for (const line of f.split("\n")) {
      if (line.includes("#if __VERSION__ >= 300 || defined( GL_OES_standard_derivatives )")) guarded = true;
      else if (/#(else|endif)/.test(line)) guarded = false;
      if (line.includes("fwidth(")) { calls++; expect(guarded, line).toBe(true); }
    }
    expect(calls).toBe(2);
    expect(count(f, /#else/g)).toBeGreaterThanOrEqual(2);
    expect(f).toContain("return 0.5;");
  });

  it("uses muted colours: no saturated literal and no black void", () => {
    const b = facadeBody(facade().fragmentShader);
    const lits = [...b.matchAll(/vec3\(\s*([\d.]+),\s*([\d.]+),\s*([\d.]+)\s*\)/g)].map((m) => m.slice(1, 4).map(Number));
    expect(lits.length).toBeGreaterThanOrEqual(8);
    for (const c of lits) {
      expect((Math.max(...c) - Math.min(...c)) / Math.max(...c), String(c)).toBeLessThanOrEqual(0.5);
      expect(Math.min(...c), String(c)).toBeGreaterThanOrEqual(0.05);
    }
  });

  it("keeps the shader contract: cache key, trailing multiply, and the untouched fallback", () => {
    const mat = createContextMaterial(THREE, { streetY: 32.5, facade: true });
    expect(mat.customProgramCacheKey()).toBe("gteki-ctx-concrete:32.5:true");
    expect(compile(mat).fragmentShader).toMatch(/outgoingLight \*= [^;]+;\n#include <opaque_fragment>/);
    const bare = { vertexShader: "void main(){}", fragmentShader: "void main(){}" } as THREE.WebGLProgramParametersWithUniforms;
    mat.onBeforeCompile(bare, null as never);
    expect(bare).toEqual({ vertexShader: "void main(){}", fragmentShader: "void main(){}" });
    expect(createContextMaterial(THREE, { facade: true }).customProgramCacheKey()).toBe("gteki-ctx-concrete:null:true");
    expect(compile(createContextMaterial(THREE, { facade: true })).fragmentShader).not.toContain("ctxGlass");
  });
});
