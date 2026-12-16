// #2258 (2026-12-16 JST): from below grade the V2 street paving (astra-street-paving, DoubleSide) showed its reversed
// granite through the Exit 2 opening. Its own back faces now take the B1 soffit; paving, rays and the mirror's street
// side are unchanged.
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { soffitMaterial } from "../../../apps/web/src/explorer/astraKit.ts";
import { dressShinjukuStreet } from "../../../apps/web/src/explorer/astraShinjukuStreet.ts";
import { castAll, castTargets } from "../../../apps/web/src/explorer/raycast.ts";

/** surface-ground as surface.ts builds it: an up-facing slab top at -0.012 m, plus a dressed B1 ceiling. */
function scene(b1Axis: THREE.Vector2 | null) {
  const plane = new THREE.PlaneGeometry(6, 6).rotateX(-Math.PI / 2).translate(0, -0.012, 0);
  const base = new THREE.MeshStandardMaterial({ name: "surface-ground", side: THREE.DoubleSide });
  const ground = new THREE.Mesh(plane, base);
  ground.name = "surface-ground";
  const surface = new THREE.Group();
  surface.name = "surface-render-only";
  surface.add(ground);
  const root = new THREE.Group();
  root.add(surface);
  const b1 = b1Axis ? soffitMaterial(b1Axis, 0.7) : null;
  if (b1) root.add(new THREE.Mesh(new THREE.PlaneGeometry(1, 1), b1));
  root.updateMatrixWorld(true);
  return { root, surface, ground, plane, base, b1 };
}
const lining = (ground: THREE.Mesh) => ground.getObjectByName("astra-street-underside") as THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial> | undefined;
const upward = (x: number) => new THREE.Raycaster(new THREE.Vector3(x, -1.2, 0.3), new THREE.Vector3(0, 1, 0));

describe("street slab underside (V2 effective layer)", () => {
  it("lines the paving's back faces with the B1 soffit on the same triangles, top unchanged", () => {
    const { root, ground, plane, b1 } = scene(new THREE.Vector2(0.6, 0.8));
    const restore = dressShinjukuStreet(root, new THREE.PerspectiveCamera(), "", false)!;
    const paving = ground.material;
    expect(paving).toBeInstanceOf(THREE.ShaderMaterial);
    expect(paving.name).toBe("astra-street-paving");
    expect(paving.side).toBe(THREE.DoubleSide);
    const under = lining(ground)!;
    expect(under.parent).toBe(ground);
    expect(under.geometry).toBe(plane);
    expect(under.position.lengthSq() + under.rotation.x + under.rotation.y + under.rotation.z).toBe(0);
    expect(under.scale.toArray()).toEqual([1, 1, 1]);
    expect(under.material.name).toBe("astra-street-underside");
    expect(under.material.side).toBe(THREE.BackSide);
    expect(under.material.polygonOffset).toBe(true);
    expect(under.material.polygonOffsetFactor).toBeLessThan(0);
    expect(under.material.transparent).toBe(false);
    // Same finish as the adjacent B1 soffit: its shader, axis and rows, copied rather than shared.
    expect(under.material.fragmentShader).toBe(b1!.fragmentShader);
    expect((under.material.uniforms.axis!.value as THREE.Vector2).toArray()).toEqual([0.6, 0.8]);
    expect(under.material.uniforms.axis!.value).not.toBe(b1!.uniforms.axis!.value);
    expect(under.material.uniforms.rowOffset!.value).toBe(0.7);
    restore();
  });

  it("falls back to the shaft soffit axis when the B1 dresser has not run", () => {
    const { root, ground } = scene(null);
    const restore = dressShinjukuStreet(root, new THREE.PerspectiveCamera(), "", false)!;
    expect((lining(ground)!.material.uniforms.axis!.value as THREE.Vector2).toArray()).toEqual([1, 0]);
    restore();
  });

  it("never answers a ray: three's recursive cast and the explorer's castAll see only the paving", () => {
    const { root, surface, ground } = scene(new THREE.Vector2(1, 0));
    const before = upward(0.5).intersectObject(surface, true).map((h) => [h.object.name, +h.distance.toFixed(4)]);
    const restore = dressShinjukuStreet(root, new THREE.PerspectiveCamera(), "", false)!;
    expect(lining(ground)).toBeDefined();
    const native = upward(0.5).intersectObject(surface, true);
    expect(native.map((h) => [h.object.name, +h.distance.toFixed(4)])).toEqual(before);
    expect(native.every((h) => h.object === ground)).toBe(true);
    const targets = castTargets([surface]);
    expect(targets).toContain(lining(ground)); // reached by traversal, yet silent
    const hits = castAll(upward(-0.5), targets);
    expect(hits.length).toBeGreaterThan(0);
    expect(hits.every((h) => h.object === ground)).toBe(true);
    restore();
  });

  it("restores without disposing the shared paving geometry", () => {
    const { root, ground, plane, base } = scene(new THREE.Vector2(1, 0));
    const restore = dressShinjukuStreet(root, new THREE.PerspectiveCamera(), "", false)!;
    const material = lining(ground)!.material;
    let geometryDisposed = 0, materialDisposed = 0;
    plane.addEventListener("dispose", () => geometryDisposed++);
    material.addEventListener("dispose", () => materialDisposed++);
    restore();
    expect(lining(ground)).toBeUndefined();
    expect(ground.children).toHaveLength(0);
    expect(ground.material).toBe(base);
    expect(geometryDisposed).toBe(0);
    expect(materialDisposed).toBe(1);
  });

  it("keeps the wet mirror off the underside: back faces blend to the unchanged pixel", () => {
    const { root, surface, ground } = scene(new THREE.Vector2(1, 0));
    const restore = dressShinjukuStreet(root, new THREE.PerspectiveCamera(), "", true)!;
    expect(lining(ground)).toBeDefined();
    const mirror = surface.getObjectByName("astra-street-mirror") as THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
    const m = mirror.material;
    // Street side unchanged: still drawn from both sides, transparent, over the paving.
    expect(m.side).toBe(THREE.DoubleSide);
    // dst' = src·One + dst·srcAlpha: black at alpha 1 leaves dst exactly; alpha keeps dst (Zero, One).
    expect([m.blendSrc, m.blendDst, m.blendSrcAlpha, m.blendDstAlpha]).toEqual([THREE.OneFactor, THREE.SrcAlphaFactor, THREE.ZeroFactor, THREE.OneFactor]);
    const main = m.fragmentShader.slice(m.fragmentShader.indexOf("void main(){"));
    const guard = main.search(/if \(!gl_FrontFacing\) \{ gl_FragColor = vec4\(0\.,0\.,0\.,1\.\); return; \}/);
    expect(guard).toBeGreaterThan(0);
    expect(guard).toBeLessThan(main.indexOf("texture2D(tDiffuse"));
    restore();
  });
});
