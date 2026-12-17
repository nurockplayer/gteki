// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import type * as Three from "three";
import { EXIT_KIOSKS } from "./exitKiosks.ts";
import { X25_MOUTH } from "./exit25_mouth.ts";
import { X32_MOUTH } from "./exit32_mouth.ts";

/**
 * Public street context contains building and transport surfaces only. The shared
 * backdrop yields as soon as they load, even between a facade and the road.
 * Provide a matte for surviving SKY pixels, never a replacement paved surface.
 * The preview has its own backing and does not install this one.
 *
 * Use the preview's TP 31 reference solely for projecting the background. It lies
 * inside the height interval of every street stair, so the normal context cut
 * removes all the wells. The surveyed kiosks also need their precise projected mouths.
 * Above them, context.ts uses a different cut starting at their soffit.
 */
export function addStreetMatte(THREE: typeof Three, context: Three.Object3D, exits: Three.Vector3[]) {
  if (!exits.length) return null;
  const { min, max } = new THREE.Box3().setFromPoints(exits).expandByScalar(90);
  const outline = new THREE.Shape([
    new THREE.Vector2(min.x, -max.z), new THREE.Vector2(max.x, -max.z),
    new THREE.Vector2(max.x, -min.z), new THREE.Vector2(min.x, -min.z),
  ]);
  for (const { outer } of [X25_MOUTH, X32_MOUTH, ...EXIT_KIOSKS]) {
    if (outer.every(([x, n]) => min.x < x && x < max.x && min.z < -n && -n < max.z)) {
      outline.holes.push(new THREE.Path(outer.map(([x, n]) => new THREE.Vector2(x, n))));
    }
  }
  const original = new THREE.ShapeGeometry(outline).rotateX(-Math.PI / 2).translate(0, 31, 0);
  original.deleteAttribute("normal").deleteAttribute("uv");
  // Same far-plane projection as StreetBackdrop's sky. Draw immediately after it
  // and only if the depth buffer is still clear. Even a real road BELOW TP 31,
  // a sill or the bottom tread behind an aperture always wins, at either tier.
  const material = new THREE.ShaderMaterial({
    name: "ikb-street-matte", transparent: true, depthWrite: false, depthFunc: THREE.EqualDepth,
    vertexShader: `
      varying vec3 world;
      void main() {
        vec4 p = modelMatrix * vec4(position, 1.);
        world = p.xyz;
        gl_Position = (projectionMatrix * viewMatrix * p).xyww;
      }`,
    fragmentShader: `
      varying vec3 world;
      void main() {
        // Interpolation after clipping can round xyww just below 1.0 (exits 27 and 34).
        // Test against the exact clear value, keeping every nearer depth sample intact.
        gl_FragDepth = 1.0;
        float dist = distance(world, cameraPosition);
        // A quiet, unmarked stone shadow in the same evening haze as the street.
        float tint = .5 + .5 * sin(world.x * .86 + sin(world.z * .54)) * sin(world.z * 1.01);
        vec3 shade = mix(vec3(.071, .073, .080), vec3(.085, .084, .087), tint);
        gl_FragColor = vec4(mix(shade, vec3(.67, .53, .42), .65 * smoothstep(18., 210., dist)), 1.);
        #include <colorspace_fragment>
      }`,
  });
  const matte = new THREE.Mesh(original, material);
  matte.name = "ikebukuro-street-matte";
  matte.renderOrder = -9;
  matte.userData = { gteki_role: "context", visual_only: true, navigation_use: "NOT_FOR_ROUTING" };
  matte.raycast = () => {};
  // Do not let a normal/depth override turn a background mask into a solid slab.
  matte.onBeforeRender = (_r, scene, _c, geometry) => { if (scene.overrideMaterial) geometry.drawRange.count = 0; };
  matte.onAfterRender = (_r, _s, _c, geometry) => { geometry.drawRange.count = Infinity; };
  context.add(matte);
  return () => {
    matte.removeFromParent();
    if (matte.geometry !== original) matte.geometry.dispose();
    original.dispose();
    material.dispose();
  };
}
