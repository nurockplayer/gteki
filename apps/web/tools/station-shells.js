// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
//
// Optional surroundings: the outer shells of real buildings, laid like tracing paper over the finished station
// picture. They have a scene of their own, so nothing that measures, cuts, inspects or walks the station meets them.
import {
  Box3, BufferAttribute, BufferGeometry, Color, DirectionalLight, DoubleSide, HemisphereLight, Mesh,
  MeshLambertMaterial, PlaneGeometry, Scene, ShaderMaterial, Vector3,
} from "three";

const TINT = "#8fb0b8";

/** All buildings as one buffer for a single draw call, and the corners of each one's box for framing. */
function merge(model) {
  const meshes = [];
  model.updateMatrixWorld(true);
  model.traverse((object) => { if (object.isMesh) meshes.push(object); });
  const size = ({ geometry: { index, attributes } }) => (index ?? attributes.position).count;
  const positions = new Float32Array(3 * meshes.reduce((sum, mesh) => sum + size(mesh), 0));
  const corners = [];
  const at = new Vector3();
  let next = 0;
  for (const mesh of meshes) {
    const { index, attributes: { position } } = mesh.geometry;
    const { min, max } = new Box3();
    for (let i = 0; i < size(mesh); i++, next += 3) {
      at.fromBufferAttribute(position, index ? index.getX(i) : i).applyMatrix4(mesh.matrixWorld).toArray(positions, next);
      min.min(at);
      max.max(at);
    }
    for (const x of [min.x, max.x]) for (const y of [min.y, max.y]) for (const z of [min.z, max.z]) corners.push(new Vector3(x, y, z));
  }
  return { positions, corners };
}

/**
 * Only the nearest shell reaches a pixel, so a dense block veils the station no more than a single house does.
 * Outlines come from the depth buffer as in the station's own ink pass, whose uniforms this shares.
 */
function veil(ink) {
  return new ShaderMaterial({
    transparent: true,
    depthTest: false,
    depthWrite: false,
    uniforms: ink.uniforms,
    vertexShader: ink.vertexShader,
    fragmentShader: `
varying vec2 vUv;
uniform sampler2D tColor;
uniform highp sampler2D tDepth;
uniform vec2 uTexel;
uniform float uNear;
uniform float uFar;
uniform bool uOrtho;
uniform float uPixel;
uniform vec3 uInk;
float bend(float d, vec2 offset) {
  return abs(2.0 * d - texture2D(tDepth, vUv + offset * uTexel).r - texture2D(tDepth, vUv - offset * uTexel).r);
}
void main() {
  float d = texture2D(tDepth, vUv).r;
  if (d >= 1.0) discard;
  float z = uNear * uFar / (uFar - d * (uFar - uNear));
  float metres = uOrtho ? uFar - uNear : z * z * (uFar - uNear) / (uNear * uFar);
  float pixel = uOrtho ? uPixel : uPixel * z;
  float edge = max(bend(d, vec2(1.0, 0.0)), bend(d, vec2(0.0, 1.0))) * metres / pixel;
  float outline = smoothstep(0.8, 2.4, edge);
  // Thinner ink from afar, where a whole district's outlines crowd together.
  float ink = mix(0.6, 0.38, smoothstep(0.3, 1.5, pixel));
  gl_FragColor = vec4(mix(texture2D(tColor, vUv).rgb, uInk, outline), mix(0.2, ink, outline));
  #include <colorspace_fragment>
}`,
  });
}

/** `scene` holds the shells, `sheet` lays their picture over the canvas, `corners` bound them for the camera. */
export function createShells(model, ink) {
  const { positions, corners } = merge(model);
  const geometry = new BufferGeometry().setAttribute("position", new BufferAttribute(positions, 3));
  const scene = new Scene();
  scene.background = new Color(TINT);
  const sun = new DirectionalLight("#ffffff", 1.8);
  sun.position.set(-0.5, 1, 0.6);
  scene.add(new Mesh(geometry, new MeshLambertMaterial({ color: TINT, side: DoubleSide, flatShading: true })),
    new HemisphereLight("#ffffff", "#7d9298", 1.6), sun);
  const quad = new Mesh(new PlaneGeometry(2, 2), veil(ink));
  quad.frustumCulled = false;
  const sheet = new Scene();
  sheet.add(quad);
  return { scene, sheet, corners };
}
