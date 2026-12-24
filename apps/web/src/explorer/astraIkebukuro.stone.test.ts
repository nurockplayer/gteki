import { readFileSync } from "node:fs";
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { STONE_FINISH, stoneTint } from "./astraIkebukuro.ts";

const fade = { glsl: "float astraFade(vec2 p){ return 1.; }", uniforms: {} };
const gain = new THREE.Vector3(0.74, 0.8, 0.88);
const skin = readFileSync(new URL("./astraSkin.ts", import.meta.url), "utf8");

describe("Ikebukuro B1 honed stone (2026-12-17 JST)", () => {
  it("stays one multiplicative overlay: same blend, bias and depth state, no texture without the contact mask", () => {
    const m = stoneTint(fade, gain);
    expect([m.blending, m.blendSrc, m.blendDst, m.blendSrcAlpha, m.blendDstAlpha])
      .toEqual([THREE.CustomBlending, THREE.DstColorFactor, THREE.SrcAlphaFactor, THREE.ZeroFactor, THREE.OneFactor]);
    expect([m.polygonOffset, m.polygonOffsetFactor, m.polygonOffsetUnits, m.depthWrite, m.transparent]).toEqual([true, -4, -4, false, true]);
    expect(m.fragmentShader).not.toMatch(/sampler2D|texture2D/);
    expect(m.fragmentShader).toMatch(/float a = min\(\.5, min\(g\.r, min\(g\.g, g\.b\)\)\);\s*gl_FragColor = vec4\(g-a, a\);/);
  });

  it("lays its slabs on the station's 20° grid, box-filtered by the pixel footprint", () => {
    const src = stoneTint(fade, gain).fragmentShader;
    const [x, z] = src.match(/const vec2 AX = vec2\(([-\d.]+), ([-\d.]+)\);/)!.slice(1).map(Number);
    expect(Math.atan2(z!, x!) * 180 / Math.PI).toBeCloseTo(20, 3);
    expect(src).toMatch(/vec2 fw = max\(fwidth\(h\), vec2\(1e-4\)\);/);
    expect(src).toMatch(/band\(e\.x, J, fw\.x\)/);
    // A far floor keeps only the joints' mean share, under 1 % darker: no dark mesh at grazing angles.
    expect(STONE_FINISH.jointDepth * 4 * STONE_FINISH.joint / STONE_FINISH.slab).toBeLessThan(0.01);
  });

  it("divides out exactly the skin tile it draws over (no double grid)", () => {
    // The skin's world-axis tile, as pavement() draws it: if these change, skinGrid() must follow.
    for (const line of [
      "vec2 gv = p/.6;", "float jcov = clamp(.006/ja, .25, 1.);", "float grout = (1.-smoothstep(.002-ja*.7, .002+ja*.7, jd))*jcov;",
      "float arris = smoothstep(.002, .003+ja, jd)*(1.-smoothstep(.0055, .008+ja, jd))*min(1., .004/ja);",
      "float lippage = hash(tileId+.37)*2.-1.;", "float tone = .78+.12*grain+.13*mottling+.07*hash(tileId)+.07*chips;",
      "tile *= .83+.095*cos(p.y*1.570796)+.1*cos(p.x*1.81);", "tile *= 1.+arris*(.08*lippage-.025);",
      "float grain = mix(hash(floor(p*390.)),.5,smoothstep(.002,.014,length(fwidth(p))));",
    ]) expect(skin).toContain(line);
    const src = stoneTint(fade, gain).fragmentShader;
    expect(src).toContain("float grout = (1.-smoothstep(.002-ja*.7, .002+ja*.7, jd))*clamp(.006/ja, .25, 1.);");
    expect(src).toContain("(.83+.095*cos(p.y*1.570796)+.1*cos(p.x*1.81))");
    expect(src).toContain("(1.+arris*(.08*(hash(tileId+.37)*2.-1.)-.025))");
    expect(src).toMatch(/mix\(1\., 1\.\/max\(skinGrid\(p\), \.4\), 1\.000000\)/);
  });

  it("keeps the transfer a calm ratio: centred slab variation, damped sheen, never past the 8-bit limit", () => {
    const F = STONE_FINISH;
    // Slab tone, warmth and aggregate stay a few percent either side of the measured gain.
    expect(F.tone / 2 + F.warmth * 0.7 + F.grain * 0.8).toBeLessThan(0.09);
    // The sheen lifts at most this much (glancing, along the rows) and is gone before the fog.
    expect(F.sheen).toBeLessThanOrEqual(0.3);
    expect(F.fadeM[0]).toBeLessThan(F.fadeM[1]);
    // The blend writes g-a with a = .5: g up to 1.5 stays representable on an 8-bit target.
    expect(F.maxGain).toBe(1.5);
    expect(stoneTint(fade, gain).fragmentShader).toMatch(/min\(gain\*m\*vec3\(1\.\+warm, 1\., 1\.-warm\), vec3\(1\.500000\)\)/);
  });

  it("favours the luminaire rows it is given, and none for overlays spanning both directions", () => {
    const cross = new THREE.Vector2(-Math.sin(Math.PI / 9), Math.cos(Math.PI / 9));
    const rows = stoneTint(fade, gain, null, cross).uniforms.rowsAx!.value as THREE.Vector2;
    expect(rows.distanceTo(cross)).toBeLessThan(1e-9);
    expect((stoneTint(fade, gain, null, null).uniforms.rowsAx!.value as THREE.Vector2).length()).toBe(0);
    expect((stoneTint(fade, gain).uniforms.rowsAx!.value as THREE.Vector2).angle() * 180 / Math.PI).toBeCloseTo(20, 3);
  });
});
