// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { describe, expect, it } from "vitest";
import * as THREE from "three/webgpu";
import type { Renderer } from "three/webgpu";
import { FILM, createNativeFilm, gradeFilm, metres } from "./nativeFilm.ts";

interface RenderCall {
  target: unknown;
  scene?: unknown;
  camera?: unknown;
}

function fakeRenderer(width = 1280, height = 720) {
  let w = width, h = height;
  const calls: RenderCall[] = [];
  const size = { x: 0, y: 0 };
  const renderer = {
    calls,
    setSize(nw: number, nh: number) { w = nw; h = nh; },
    getDrawingBufferSize(target: { set(x: number, y: number): unknown }) {
      size.x = w; size.y = h;
      target.set(w, h);
      return target;
    },
    setRenderTarget(target: unknown) { calls.push({ target: target ?? null }); },
    render(scene: unknown, camera: unknown) { calls.push({ target: undefined, scene, camera }); },
  };
  return renderer as unknown as Renderer & { calls: RenderCall[]; setSize(w: number, h: number): void };
}

function camera() {
  const cam = new THREE.PerspectiveCamera(61, 16 / 9, 0.08, 600);
  cam.position.set(2.5, 1.6, -4);
  cam.rotation.set(-0.1, 0.4, 0);
  cam.updateMatrixWorld(true);
  cam.updateProjectionMatrix();
  return cam;
}

interface Walk {
  depthReads: any[];
  frameReads: any[];
  checks: any[];
  uniforms: any[];
  nodes: any[];
}

function walkGraph(root: unknown): Walk {
  const out: Walk = { depthReads: [], frameReads: [], checks: [], uniforms: [], nodes: [] };
  const seen = new Set<unknown>();
  const visit = (o: any, level: number) => {
    if (!o || typeof o !== "object" || seen.has(o) || level > 600) return;
    if (o.isTexture === true || o.isBufferGeometry === true) return;
    seen.add(o);
    out.nodes.push(o);
    if (o.isTextureNode === true && o.value?.isTexture === true) {
      (o.value.isDepthTexture === true ? out.depthReads : out.frameReads).push(o);
    }
    if (o.isShaderCallNodeInternal === true) out.checks.push(o);
    if (o.isUniformNode === true) out.uniforms.push(o);
    for (const k of Object.keys(o)) if (k !== "parent") visit(o[k], level + 1);
  };
  visit(root, 0);
  return out;
}

function postMaterial(renderer: Renderer & { calls: RenderCall[] }, scene: THREE.Scene): THREE.MeshBasicNodeMaterial {
  const draws = renderer.calls.filter((c) => c.scene !== undefined && c.scene !== scene && (c.scene as any).isScene);
  expect(draws.length).toBeGreaterThan(0);
  const post = draws[draws.length - 1]!.scene as THREE.Scene;
  const mesh = post.children[0] as THREE.Mesh;
  return mesh.material as unknown as THREE.MeshBasicNodeMaterial;
}

function vec4Uniforms(uniforms: any[]): THREE.Vector4[] {
  return uniforms.filter((u) => u.value instanceof THREE.Vector4).map((u) => u.value as THREE.Vector4);
}

function mat4Uniforms(uniforms: any[]): THREE.Matrix4[] {
  return uniforms.filter((u) => u.value instanceof THREE.Matrix4).map((u) => u.value as THREE.Matrix4);
}

function vec2Uniforms(uniforms: any[]): THREE.Vector2[] {
  return uniforms.filter((u) => u.value instanceof THREE.Vector2).map((u) => u.value as THREE.Vector2);
}

function close4(actual: THREE.Vector4, expected: number[]) {
  for (let i = 0; i < 4; i++) expect(actual.getComponent(i)).toBeCloseTo(expected[i]!, 9);
}

describe("native Astra film", () => {
  it("linearises depth like the live film", () => {
    const near = 0.08, far = 600;
    expect(metres(near, far, 0)).toBeCloseTo(near, 9);
    expect(metres(near, far, 1)).toBeCloseTo(far, 6);
    const d = 0.42;
    expect(metres(near, far, d)).toBeCloseTo((near * far) / (far - d * (far - near)), 9);
  });

  it("keeps the live film constants, day and night", () => {
    expect(FILM.taps).toBe(6);
    expect(FILM.radius).toBeCloseTo(0.23, 9);
    expect([FILM.radiusMin, FILM.radiusMax]).toEqual([3, 45]);
    expect([FILM.spreadBase, FILM.spreadVar]).toEqual([0.7, 0.6]);
    expect([FILM.tapBase, FILM.tapStep]).toEqual([0.14, 0.152]);
    expect([FILM.bloomThreshold, FILM.bloomBase, FILM.bloomStep]).toEqual([0.73, 2.8, 3]);
    expect([FILM.ao, FILM.bloomStrength]).toEqual([0.094, 0.027]);
    expect([FILM.vignetteInner, FILM.vignetteOuter, FILM.vignetteFrom, FILM.vignetteTo]).toEqual([1.045, 0.89, 0.28, 0.68]);
    expect(FILM.pow).toBeCloseTo(1.103, 9);
    expect(FILM.dayTint).toEqual([1.13, 1.043, 0.98]);
    expect(FILM.nightTint).toEqual([0.96, 1.027, 1.085]);
    expect([FILM.contrastMul, FILM.contrastBase, FILM.contrastAdd]).toEqual([0.19, 0.93, 0.37]);
    expect(FILM.polish).toMatchObject({
      steps: 14, refine: 3, zMax: 18, heightMax: 0.012, minDepth: 0.18, maxDepth: 2.95,
      centre: [-13.59, -78.5],
    });
  });

  it("grades day and night with the live pow, tint and contrast", () => {
    const input = [0.5, 0.36, 0.12] as const;
    const ref = (vignette: number, tint: readonly number[]) => input.map((x, i) => {
      const p = Math.pow(Math.max(x * vignette, 0), 1.103) * tint[i]!;
      return (p * (1 + p * 0.19)) / (0.93 + p * 0.37);
    });
    for (const [day, tint] of [[true, [1.13, 1.043, 0.98]], [false, [0.96, 1.027, 1.085]]] as const) {
      for (const vignette of [1, 0.93]) {
        const got = gradeFilm(input, day, vignette);
        const want = ref(vignette, tint);
        for (let i = 0; i < 3; i++) expect(got[i]).toBeCloseTo(want[i]!, 9);
      }
    }
  });

  it("has no film on the low tier, as the live createAstraFilm returns null", () => {
    const renderer = fakeRenderer();
    const cam = camera();
    expect(createNativeFilm(renderer, cam, true, true)).toBeNull();
    expect(createNativeFilm(renderer, cam, false, true)).toBeNull();
  });

  it("renders the scene into a half-float depth target and draws the night film without day polish", () => {
    const renderer = fakeRenderer();
    const cam = camera();
    const scene = new THREE.Scene();
    const film = createNativeFilm(renderer, cam, false, false)!;
    expect(typeof film).toBe("function");
    expect(typeof film.dispose).toBe("function");

    film(scene, 1.1);

    expect(renderer.calls.map((c) => (c.scene === undefined ? "rt" : "render"))).toEqual(["rt", "render", "rt", "render"]);
    const rt = renderer.calls[0]!.target as THREE.RenderTarget;
    expect(rt).toBeInstanceOf(THREE.RenderTarget);
    expect(renderer.calls[2]!.target).toBeNull();
    expect(renderer.calls[1]!.scene).toBe(scene);
    expect(renderer.calls[1]!.camera).toBe(cam);
    expect(rt.texture.type).toBe(THREE.HalfFloatType);
    expect(rt.depthTexture).toBeInstanceOf(THREE.DepthTexture);
    expect(rt.depthTexture!.type).toBe(THREE.UnsignedIntType);
    expect(rt.width).toBe(1280);
    expect(rt.height).toBe(720);

    const mat = postMaterial(renderer, scene);
    expect(mat.depthTest).toBe(false);
    expect(mat.depthWrite).toBe(false);
    const graph = walkGraph(mat.colorNode);
    expect(graph.checks).toHaveLength(0);
    expect(graph.depthReads).toHaveLength(2 * FILM.taps + 1);
    expect(graph.frameReads).toHaveLength(2 * FILM.taps + 1);
    expect(vec4Uniforms(graph.uniforms)).toHaveLength(0);
    expect(mat4Uniforms(graph.uniforms)).toHaveLength(0);
    const pixel = vec2Uniforms(graph.uniforms).find((v) => Math.abs(v.x - 1 / 1280) < 1e-9 && Math.abs(v.y - 1 / 720) < 1e-9);
    expect(pixel).toBeDefined();
  });

  it("wires the day polish checks and lens, plane and eye uniforms from camera and polishY", () => {
    const renderer = fakeRenderer();
    const cam = camera();
    const scene = new THREE.Scene();
    const film = createNativeFilm(renderer, cam, true, false)!;

    film(scene, 1.25);

    const mat = postMaterial(renderer, scene);
    const graph = walkGraph(mat.colorNode);
    expect(graph.checks).toHaveLength(1);
    expect(graph.depthReads).toHaveLength(2 * FILM.taps + 1);
    expect(graph.frameReads).toHaveLength(2 * FILM.taps + 1);
    const call = graph.checks[0]!;
    expect(typeof call.shaderNode.jsFunc).toBe("function");

    const p = cam.projectionMatrix.elements, w = cam.matrixWorld.elements;
    const expectedLens = [p[0], p[5], p[8], p[9]];
    const expectedPlane = [w[1], w[5], w[9], w[13]! - 1.25];
    const quads = vec4Uniforms(graph.uniforms);
    expect(quads).toHaveLength(2);
    expect(quads.some((v) => [0, 1, 2, 3].every((i) => Math.abs(v.getComponent(i) - expectedLens[i]!) < 1e-9))).toBe(true);
    expect(quads.some((v) => [0, 1, 2, 3].every((i) => Math.abs(v.getComponent(i) - expectedPlane[i]!) < 1e-9))).toBe(true);
    const mats = mat4Uniforms(graph.uniforms);
    expect(mats).toHaveLength(1);
    expect(Array.from(mats[0]!.elements)).toEqual(Array.from(cam.matrixWorld.elements));
    // The polish call receives the frame colour, depth distance, jitter and the day reflection inputs.
    const raw = call.rawInputs as any[];
    expect(raw.length).toBeGreaterThanOrEqual(6);
    expect(raw.some((n) => n.isUniformNode === true && n.value instanceof THREE.Vector4)).toBe(true);
    expect(raw.some((n) => n.isUniformNode === true && n.value instanceof THREE.Matrix4)).toBe(true);

    // Without polishY the plane is the camera-height datum (live passes 0).
    film(scene);
    const graph2 = walkGraph(mat.colorNode);
    const quads2 = vec4Uniforms(graph2.uniforms);
    const expectedPlane2 = [w[1], w[5], w[9], 0];
    expect(quads2.some((v) => [0, 1, 2, 3].every((i) => Math.abs(v.getComponent(i) - expectedPlane2[i]!) < 1e-9))).toBe(true);

    // A moved camera and polish datum update the uniforms on the next draw.
    cam.position.set(-3, 4, 2);
    cam.updateMatrixWorld(true);
    film(scene, 0.4);
    const w2 = cam.matrixWorld.elements;
    const graph3 = walkGraph(mat.colorNode);
    const quads3 = vec4Uniforms(graph3.uniforms);
    const expectedPlane3 = [w2[1], w2[5], w2[9], w2[13]! - 0.4];
    expect(quads3.some((v) => [0, 1, 2, 3].every((i) => Math.abs(v.getComponent(i) - expectedPlane3[i]!) < 1e-9))).toBe(true);
    expect(Array.from(mat4Uniforms(graph3.uniforms)[0]!.elements)).toEqual(Array.from(cam.matrixWorld.elements));
  });

  it("resizes the target and pixel size to the drawing buffer", () => {
    const renderer = fakeRenderer();
    const cam = camera();
    const scene = new THREE.Scene();
    const film = createNativeFilm(renderer, cam, true, false)!;

    film(scene, 0.6);
    const rt = renderer.calls[0]!.target as THREE.RenderTarget;
    expect([rt.width, rt.height]).toEqual([1280, 720]);

    renderer.setSize(800, 450);
    film(scene, 0.6);
    expect([rt.width, rt.height]).toEqual([800, 450]);
    const graph = walkGraph(postMaterial(renderer, scene).colorNode);
    const pixel = vec2Uniforms(graph.uniforms).find((v) => Math.abs(v.x - 1 / 800) < 1e-9 && Math.abs(v.y - 1 / 450) < 1e-9);
    expect(pixel).toBeDefined();
  });

  it("disposes the render target, quad geometry and material", () => {
    const renderer = fakeRenderer();
    const cam = camera();
    const scene = new THREE.Scene();
    const film = createNativeFilm(renderer, cam, true, false)!;
    film(scene, 0.6);

    const rt = renderer.calls[0]!.target as THREE.RenderTarget;
    const mat = postMaterial(renderer, scene);
    const mesh = (renderer.calls.at(-1)!.scene as THREE.Scene).children[0] as THREE.Mesh;
    let rtDisposed = 0, matDisposed = 0, geoDisposed = 0;
    const rtDispose = rt.dispose.bind(rt);
    rt.dispose = () => { rtDisposed++; rtDispose(); };
    const matDispose = mat.dispose.bind(mat);
    mat.dispose = () => { matDisposed++; matDispose(); };
    const geoDispose = mesh.geometry.dispose.bind(mesh.geometry);
    mesh.geometry.dispose = () => { geoDisposed++; geoDispose(); };

    film.dispose();
    expect(rtDisposed).toBe(1);
    expect(matDisposed).toBe(1);
    expect(geoDisposed).toBe(1);
  });
});

it("precompiles the actual walk target and screen pass before the first submit", async () => {
  const renderer = fakeRenderer();
  const scene = new THREE.Scene();
  const compiled: unknown[] = [];
  Object.assign(renderer, {
    compileAsync: async (world: THREE.Scene) => { compiled.push([world, renderer.calls.at(-1)?.target]); },
  });
  const film = createNativeFilm(renderer, camera(), true, false)!;
  await film.prepare(scene);
  expect(compiled).toEqual([[scene, expect.any(THREE.RenderTarget)], [expect.any(THREE.Scene), null]]);
  film.dispose();
});
