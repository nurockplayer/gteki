// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
//
// Optional surroundings: the outer shells of real buildings, laid like tracing paper over the finished station
// picture. They have a scene of their own, so nothing that measures, cuts, inspects or walks the station meets them.
import {
  Box3, BufferAttribute, BufferGeometry, Color, DirectionalLight, DoubleSide, HemisphereLight, Mesh,
  MeshLambertMaterial, PlaneGeometry, Scene, ShaderMaterial, Vector2, Vector3,
} from "three";

const TINT = "#8fb0b8";
/** The one building picked out from the others: a colour neither the station nor its surroundings use. */
export const PICKED = "#c8371b";

/** All buildings as one buffer for a single draw call, where each one lies in it, and the corners of its box for framing. */
function merge(model) {
  const meshes = [];
  model.updateMatrixWorld(true);
  model.traverse((object) => { if (object.isMesh) meshes.push(object); });
  const size = ({ geometry: { index, attributes } }) => (index ?? attributes.position).count;
  const positions = new Float32Array(3 * meshes.reduce((sum, mesh) => sum + size(mesh), 0));
  const corners = [];
  const stretches = new Map();
  const at = new Vector3();
  let next = 0;
  for (const mesh of meshes) {
    // The building's id as the GLB writes it. The loader drops characters such as "." from `name`.
    stretches.set(mesh.userData.name, [next / 3, size(mesh)]);
    const { index, attributes: { position } } = mesh.geometry;
    const { min, max } = new Box3();
    for (let i = 0; i < size(mesh); i++, next += 3) {
      at.fromBufferAttribute(position, index ? index.getX(i) : i).applyMatrix4(mesh.matrixWorld).toArray(positions, next);
      min.min(at);
      max.max(at);
    }
    for (const x of [min.x, max.x]) for (const y of [min.y, max.y]) for (const z of [min.z, max.z]) corners.push(new Vector3(x, y, z));
  }
  return { positions, corners, stretches };
}

/**
 * Only the nearest shell reaches a pixel, so a dense block veils the station no more than a single house does.
 * Outlines come from the depth buffer as in the station's own ink pass, whose uniforms this shares.
 * `close` and `afar` are the opacity of a face and of an outline, `reach` is how many pixels wide an outline is.
 */
function veil(ink, { close, afar, reach, color }) {
  return new ShaderMaterial({
    transparent: true,
    depthTest: false,
    depthWrite: false,
    uniforms: {
      ...ink.uniforms, uInk: { value: color },
      uClose: { value: new Vector2(...close) }, uAfar: { value: new Vector2(...afar) }, uReach: { value: reach },
    },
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
uniform vec2 uClose;
uniform vec2 uAfar;
uniform float uReach;
float bend(float d, vec2 offset) {
  return abs(2.0 * d - texture2D(tDepth, vUv + offset * uTexel).r - texture2D(tDepth, vUv - offset * uTexel).r);
}
void main() {
  float d = texture2D(tDepth, vUv).r;
  if (d >= 1.0) discard;
  float z = uNear * uFar / (uFar - d * (uFar - uNear));
  float metres = uOrtho ? uFar - uNear : z * z * (uFar - uNear) / (uNear * uFar);
  float pixel = uOrtho ? uPixel : uPixel * z;
  float edge = max(bend(d, vec2(uReach, 0.0)), bend(d, vec2(0.0, uReach))) * metres / pixel;
  float outline = smoothstep(0.8, 2.4, edge);
  vec2 opacity = mix(uClose, uAfar, smoothstep(0.3, 1.5, pixel));
  gl_FragColor = vec4(mix(texture2D(tColor, vUv).rgb, uInk, outline), mix(opacity.x, opacity.y, outline));
  #include <colorspace_fragment>
}`,
  });
}

/** `scene` holds the buildings and `sheet` lays their picture over the canvas. */
function layer(geometry, tint, veiling) {
  const scene = new Scene();
  scene.background = new Color(tint);
  const sun = new DirectionalLight("#ffffff", 1.8);
  sun.position.set(-0.5, 1, 0.6);
  scene.add(new Mesh(geometry, new MeshLambertMaterial({ color: tint, side: DoubleSide, flatShading: true })),
    new HemisphereLight("#ffffff", "#7d9298", 1.6), sun);
  const quad = new Mesh(new PlaneGeometry(2, 2), veiling);
  quad.frustumCulled = false;
  const sheet = new Scene();
  sheet.add(quad);
  return { scene, sheet };
}

/**
 * The layer of all shells, whose `corners` bound them for the camera. `pick(id)` gives a second layer with that one
 * building, to lay over the first so that no other building hides it, or undefined when none has exactly this id.
 */
export function createShells(model, ink) {
  const { positions, corners, stretches } = merge(model);
  const position = new BufferAttribute(positions, 3);
  const all = new BufferGeometry().setAttribute("position", position);
  const one = new BufferGeometry().setAttribute("position", position);
  // Thinner ink from afar, where a whole district's outlines crowd together.
  const shells = layer(all, TINT, veil(ink, { close: [0.2, 0.6], afar: [0.2, 0.38], reach: 1, color: ink.uniforms.uInk.value }));
  // The one building gets stronger from afar, where it is small, and lets the station below show through up close.
  const picked = layer(one, PICKED, veil(ink, { close: [0.22, 0.9], afar: [0.4, 1], reach: 2, color: new Color(PICKED) }));
  const pick = (id) => {
    const stretch = stretches.get(id);
    if (!stretch) return undefined;
    one.setDrawRange(...stretch);
    return picked;
  };
  return { ...shells, corners, pick };
}
