// Stair-kiosk lining (2026-12-17 JST): five surveyed hut envelopes only, back faces near an interior camera, and a
// GLSL body that keeps the facade shader contract (context_glaze.test.ts) once spliced after the facade's last line.
import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { createContextMaterial } from "./context.ts";
import { X25_MOUTH } from "./exit25_mouth.ts";
import type { EnuXY } from "./exit32_mouth.ts";
import { EXIT_KIOSKS } from "./exitKiosks.ts";
import { KIOSK_NEAR, kioskEnvelopes, kioskLining, type KioskEnvelope } from "./kiosk-lining.ts";

const glsl = kioskLining();
const code = glsl.replace(/\/\/.*$/gm, "");
const envs = kioskEnvelopes();
/** Same test as the shader: max over the outward edge planes (m, negative inside). */
const sd = ({ quad: q }: KioskEnvelope, [px, py]: EnuXY) => Math.max(...q.map(([x, y], i) => {
  const [u, v] = q[(i + 1) % 4]!, l = Math.hypot(u - x, v - y);
  return ((v - y) * (px - x) + (x - u) * (py - y)) / l;
}));
const facade = () => {
  const shader = { vertexShader: THREE.ShaderLib.basic.vertexShader, fragmentShader: THREE.ShaderLib.basic.fragmentShader } as THREE.WebGLProgramParametersWithUniforms;
  createContextMaterial(THREE, { streetY: 32.5, facade: true }).onBeforeCompile(shader, null as never);
  return shader.fragmentShader;
};
const count = (s: string, re: RegExp) => (s.match(re) ?? []).length;

describe("stair-kiosk lining envelopes", () => {
  it("covers exactly the five verified huts", () => {
    expect(envs.map(k => k.id).sort()).toEqual(["x11", "x15", "x17", "x25", "x26"]);
    expect(EXIT_KIOSKS).toHaveLength(4);
    for (const k of envs) expect(glsl).toContain(`// ${k.id}\n`);
    expect(count(glsl, /klHit = 1\.0;/g)).toBe(5);
  });

  it("x25 uses the surveyed hut walls and roof; the opening lies inside them", () => {
    const x25 = envs.find(k => k.id === "x25")!;
    expect(new Set(x25.quad.map(String))).toEqual(new Set(X25_MOUTH.kiosk.map(String)));
    expect([x25.grow, x25.y1, x25.h]).toEqual([0.15, X25_MOUTH.kioskRoof + 0.05, X25_MOUTH.kioskRoof - X25_MOUTH.top]);
    for (const p of X25_MOUTH.inner) expect(sd(x25, p)).toBeLessThan(0.02); // the west wall stands on the inner plane, −9…+10 mm
    expect(x25.dir[1]).toBeGreaterThan(0.95); // lower end (south) to the top step (north)
  });

  it("stays tiny and conservative: CCW convex quads under 40 mÂ², 0.75 m LOD slack at most, below 3.6 m, no overlap", () => {
    for (const k of envs) {
      const [lo, hi] = k.cam;
      expect(k.grow, k.id).toBeLessThanOrEqual(0.75);
      expect(k.band, k.id).toBeLessThanOrEqual(0.3);
      expect(k.y1 - k.top, k.id).toBeLessThanOrEqual(3.6 + 1e-9);
      expect(k.y0, k.id).toBeGreaterThanOrEqual(k.top - 0.25);
      expect(hi - k.top, k.id).toBeLessThanOrEqual(3.0 + 1e-9);
      expect(lo, k.id).toBeLessThan(k.top);
      expect(Math.hypot(...k.dir), k.id).toBeCloseTo(1, 6);
      const c: EnuXY = [k.quad.reduce((s, p) => s + p[0], 0) / 4, k.quad.reduce((s, p) => s + p[1], 0) / 4];
      expect(sd(k, c), k.id).toBeLessThan(-0.5);
      for (const other of envs) if (other !== k) expect(sd(other, c), `${k.id} in ${other.id}`).toBeGreaterThan(other.grow);
    }
    for (const kiosk of EXIT_KIOSKS) {
      const k = envs.find(e => e.id === kiosk.id)!;
      for (const p of [...kiosk.inner, ...kiosk.outer]) expect(sd(k, p), kiosk.id).toBeLessThanOrEqual(1e-6);
      const [ox, oy] = kiosk.outer[0]!, [cx, cy] = kiosk.outer[2]!, l = Math.hypot(ox - cx, oy - cy) / 1.5;
      expect(sd(k, [ox + (ox - cx) / l, oy + (oy - cy) / l]), kiosk.id).toBeGreaterThan(0.75); // 1.5 m past a corner along the diagonal
    }
  });
});

describe("stair-kiosk lining GLSL", () => {
  it("gates on back-facing vertical walls of the envelope, an interior camera and a near wall", () => {
    expect(glsl).toContain("vec3 klN3 = gl_FrontFacing ? ctxN : - ctxN;");
    expect(glsl).toContain("step( 0.0, dot( klN, klP - klO ) )");
    expect(glsl).toContain("smoothstep( 0.0, 0.05, klDepth )");
    expect(glsl).toContain(`( 1.0 - smoothstep( ${KIOSK_NEAR[0].toFixed(4)}, ${KIOSK_NEAR[1].toFixed(4)}, klDepth ) )`);
    expect(glsl).toContain("( 1.0 - smoothstep( 0.2, 0.35, abs( klN3.y ) ) )");
    expect(count(glsl, /< 0\.(7500|1500)\n\s+&& vCtxPos/g)).toBe(5);
    expect(glsl).toContain("outgoingLight = mix( outgoingLight, klCol, klM );");
    expect(glsl).toMatch(/outgoingLight \*= 1\.0 - klPatina;$/);
  });

  it("is cheap and safe: no loop, texture, uniform, varying, discard, alpha, screen or time input; at most 100 lines", () => {
    expect(code).not.toMatch(/\b(for|while|discard|uniform|varying|sampler|fwidth|dFd[xy])\b|texture|gl_FragColor|gl_FragCoord|\btime\b|diffuseColor|\.a\b/);
    expect(glsl.split("\n").length).toBeLessThanOrEqual(100);
    expect(count(glsl, /\(/g)).toBe(count(glsl, /\)/g));
    expect(count(glsl, /\{/g)).toBe(count(glsl, /\}/g));
    for (const [, name] of code.matchAll(/\b(?:float|vec[234])\s+(\w+)/g)) expect(name, name).toMatch(/^kl/);
    for (const call of glsl.match(/ctxHash\( vec2\( [^;]+/g) ?? []) expect(call, call).toContain("floor(");
    for (const m of code.matchAll(/\/ ([^\d\s][^;]*)/g)) expect(m[1], "divisor").toMatch(/^max\(/);
    for (const m of glsl.matchAll(/pow\( ([^,]+)/g)) expect(m[1], "pow base").toMatch(/^(max|1\.0 - clamp)\(/);
    expect(code).not.toMatch(/NaN/);
  });

  it("uses muted colours: no saturated or black literal, nothing above the facade's 1.16", () => {
    const lits = [...glsl.matchAll(/vec3\( ([\d.]+), ([\d.]+), ([\d.]+) \)/g)].map(m => m.slice(1, 4).map(Number));
    expect(lits.length).toBeGreaterThanOrEqual(8);
    for (const c of lits) {
      expect((Math.max(...c) - Math.min(...c)) / Math.max(...c), String(c)).toBeLessThanOrEqual(0.5);
      expect(Math.min(...c), String(c)).toBeGreaterThanOrEqual(0.05);
      expect(Math.max(...c), String(c)).toBeLessThanOrEqual(1.16);
    }
  });

  it("splices after the facade's last line and keeps its contract: helpers in scope, two fwidth, trailing multiply", () => {
    const g = facade();
    expect(g.split(glsl)).toHaveLength(2);
    const f = g.replace(glsl, "");
    for (const s of ["float ctxEdge(", "float ctxBand(", "float ctxDetail(", "float ctxHash(", "vec3 ctxN =", "vec3 ctxV ="]) expect(g.slice(0, g.indexOf(glsl))).toContain(s);
    expect(count(g, /fwidth\(/g)).toBe(count(f, /fwidth\(/g));
    expect(count(g, /\buniform\b/g)).toBe(count(f, /\buniform\b/g));
    expect(g).toMatch(/outgoingLight \*= [^;]+;\n#include <opaque_fragment>/);
    const plain = createContextMaterial(THREE, { streetY: 32.5 }), shader = { vertexShader: THREE.ShaderLib.basic.vertexShader, fragmentShader: THREE.ShaderLib.basic.fragmentShader } as THREE.WebGLProgramParametersWithUniforms;
    plain.onBeforeCompile(shader, null as never);
    expect(shader.fragmentShader).not.toContain(glsl);
    expect(shader.fragmentShader).not.toContain("vec3 ctxV ="); // facade branch only
  });
});
