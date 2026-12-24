// Evening facade depth (2026-12-17 JST): bounded interior parallax behind the glazing, keyed lit floors and bays,
// dusk catch-light on upper storeys. Facade branch only; context_glaze.test.ts keeps the shared shader contract.
import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { createContextMaterial } from "./context.ts";

const compile = (mat: THREE.MeshBasicMaterial) => {
  const shader = { vertexShader: THREE.ShaderLib.basic.vertexShader, fragmentShader: THREE.ShaderLib.basic.fragmentShader } as THREE.WebGLProgramParametersWithUniforms;
  mat.onBeforeCompile(shader, null as never);
  return shader.fragmentShader;
};
const f = compile(createContextMaterial(THREE, { streetY: 32.5, facade: true }));
const body = f.slice(f.indexOf("float ctxHeight"), f.lastIndexOf("#include <opaque_fragment>"));
const helpers = f.slice(f.indexOf("vec4 ctxRoom("), f.indexOf("void main"));

describe("context facade at dusk", () => {
  it("shows a bounded room behind both the upper glazing and the shopfront, driven by the view ray", () => {
    expect(body).toMatch(/vec2 ctxS = clamp\( .*ctxV\.y \) \/ max\( - dot\( ctxV, ctxN \), 0\.3 \), -2\.5, 2\.5 \);/);
    expect(body).toContain("ctxRoom( ctxS, ctxAlong, ctxFloor, 0.15, 3.0,");
    expect(body).toContain("ctxRoom( ctxS, ctxAlong, ctxHeight, 0.25, 2.75,");
    expect(body).toMatch(/vec3 ctxGlass = mix\( ctxRoomC/);
    expect(helpers).toContain("min( d, max( 0.0,");
  });

  it("gives frames depth: mullion and sill reveals follow the view, the shop head carries a warm strip", () => {
    expect(body).toContain("ctxBand( 0.075, 0.075 + 0.12 * abs( ctxS.x ), ctxM * sign( ctxS.x ) )");
    expect(body).toContain("ctxBand( 1.1, 1.1 + 0.12 * max( ctxS.y, 0.0 ), ctxFloor )");
    expect(body).toContain("0.75 * ctxShopLit * ctxBand( 2.38, 2.5, ctxHeight )");
  });

  it("varies per facade plane, storey and bay, never per fragment or per frame", () => {
    expect(body).toContain("floor( dot( vCtxPos.xz, ctxN.xz ) * 0.25 )");
    for (const call of body.match(/ctxHash\( vec2\( [^;]+/g) ?? []) expect(call, call).toMatch(/floor\(|ctxKey|ctxAz/);
    expect(body).not.toMatch(/gl_FragCoord|\btime\b|ctxKey \* vCtx/);
    expect(body).toContain("float ctxOpen = step( 0.2, ctxBayKey );");
    expect(body).toMatch(/ctxStore = ctxBand\( 0\.4, 2\.6, ctxHeight \) \* ctxEdge\( 0\.06, ctxMullion \) \* \( 1\.0 - ctxPilaster \) \* ctxOpen;/);
  });

  it("keeps unlit rooms off black and lit ones under white", () => {
    // Darkest unlit soffit or floor at full depth (hit.w = 1), before the glass reflection adds the environment.
    const unlit = helpers.match(/mix\( vec3\( ([\d.]+), ([\d.]+), ([\d.]+) \), lamp, lit \)/)!.slice(1).map(Number);
    const ends = [...helpers.matchAll(/mix\( ([\d.]+), [\d.]+, lit \) \* \( 1\.0 - ([\d.]+) \* hit\.w \)/g)].map((m) => Number(m[1]) * (1 - Number(m[2])));
    expect(ends).toHaveLength(2);
    expect(Math.min(...unlit) * Math.min(...ends)).toBeGreaterThan(0.035);
    for (const m of body.matchAll(/vec3\( ([\d.]+), ([\d.]+), ([\d.]+) \)/g)) expect(Math.max(...m.slice(1).map(Number)), m[0]).toBeLessThanOrEqual(1.16);
  });

  it("leaves plain and road materials untouched", () => {
    for (const other of [createContextMaterial(THREE, { streetY: 32.5 }), createContextMaterial(THREE, { color: 0x62635f }), createContextMaterial(THREE, { facade: true })])
      expect(compile(other)).not.toMatch(/ctx(Room|Light|Key|Tone|Dusk|Shop)/);
  });
});
