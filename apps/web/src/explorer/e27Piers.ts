// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import * as THREE from "three";
import { drawnMatrix } from "./astraKit.ts";

// MLIT ほこナビ E27, plan.json level B6 / toei-nwd-m6, paid B029
// 9bce8f9cca5a4304ab3a33512952ebe8. The mapped island has three inner rings.
// Only these returns and transverse end faces are identifiable. The two long
// rows of thin B019 footprints are on the track edges, not freestanding piers.
// (E,N) metres, in source order. No inference from proximity to an exit or rail.
type Point = [number, number];
const piers: Point[][] = [
  [[-17.2, 118.88], [-17.73, 118.72], [-17.26, 117.18], [-17.6, 117.07], [-18.4, 119.73]],
  [[-23.2, 118.27], [-22.4, 115.62], [-22.74, 115.52], [-23.21, 117.06], [-23.73, 116.9]],
  [[-9.93, 94.83], [-10.47, 94.67], [-10.45, 94.62], [-9.96, 92.98], [-10.29, 92.88], [-11.13, 95.67]],
  [[-15.93, 94.22], [-15.08, 91.43], [-15.41, 91.33], [-15.92, 93.02], [-16.46, 92.86]],
];
const ends: Point[][] = [
  [[-27.55, 129.51], [-21.01, 131.49]], [[-20.41, 105.93], [-13.89, 107.91]],
  [[-43.32, 200.23], [-40.28, 200.74]], [[-30.71, 159.89], [-34.04, 159.09]],
];
const HEIGHT = 3.6; // layout.ts platform ceiling above the symbolic B6 deck.
const EPS = .001; // float32 plane reconstruction tolerance, below the 1 cm plan grid
const faces = [...piers, ...ends].flatMap((line, group) => line.slice(1).map(([e, n], i) => {
  const [x, y] = line[i]!, dx = e - x, dy = n - y, length = Math.hypot(dx, dy);
  function contains(p: THREE.Vector3) {
    const a = p.x - x, b = -p.z - y, dot = a * dx + b * dy;
    return Math.abs(a * dy - b * dx) <= EPS * length && dot >= -EPS * length && dot <= length * (length + EPS);
  }
  return { group, contains };
}));

// Match entire full-height triangles, including cut-back segments and the
// explicit reverse winding emitted for GTAO. Never colour a neighbouring face
// via a shared vertex. The station batches keep each cladding plane separate.
function classify(mesh: THREE.Mesh, floorY: number) {
  const world = drawnMatrix(mesh), g = mesh.geometry, pos = g.getAttribute("position");
  if (!world || !pos || g.hasAttribute("e27Enamel")) return;
  const flags = new Uint8Array(pos.count), groups = new Set<number>();
  const index = g.index, count = index?.count ?? pos.count;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  const v = (i: number) => index ? index.getX(i) : i;
  for (let i = 0; i < count; i += 3) {
    a.fromBufferAttribute(pos, v(i)).applyMatrix4(world);
    b.fromBufferAttribute(pos, v(i + 1)).applyMatrix4(world);
    c.fromBufferAttribute(pos, v(i + 2)).applyMatrix4(world);
    const upright = Math.abs(Math.min(a.y, b.y, c.y) - floorY) <= EPS &&
      Math.abs(Math.max(a.y, b.y, c.y) - floorY - HEIGHT) <= EPS;
    const face = upright && faces.find(f => f.contains(a) && f.contains(b) && f.contains(c));
    const state = face ? 1 : 2;
    if (face) groups.add(face.group);
    for (let j = i; j < i + 3; j++) {
      const k = v(j);
      if (flags[k] && flags[k] !== state) return;
      flags[k] = state;
    }
  }
  if (!groups.size) return;
  for (let i = 0; i < flags.length; i++) if (flags[i] === 2) flags[i] = 0;
  return { flags, groups };
}

// Finish only. Linear light before the station's film pass. The narrow joints,
// brushed foot and crown, and broad reflected panels are visual approximations.
// Use the world-space view ray so the sheen moves without a reflection pass.
const enamel = /* glsl */ `
  if (vE27Enamel > .5) {
    vec3 N = normalize(astraWN);
    vec3 V = normalize(cameraPosition - astraW);
    vec3 R = reflect(-V, N); // invariant to the side of the explicit wall
    float edge = 1. - clamp(abs(dot(N,V)), 0., 1.);
    float h = astraY, u = astraU;
    float ax = max(.0005, fwidth(u)), ay = max(.0005, fwidth(h));
    float rim = min(h - .195, ${HEIGHT.toFixed(3)} - h - .17);
    float collar = 1. - smoothstep(-.5*ay, .5*ay, rim);
    float reveal = (1. - smoothstep(.007, .007 + ay, abs(rim))) * min(1., .014/ay);
    float joint = abs(fract(u / 1.2 + .5) - .5) * 1.2;
    float seam = (1. - smoothstep(.0025, .0025 + ax, joint)) * min(1., .005/ax);
    float lip = (1. - smoothstep(.005, .005 + ax, joint)) * min(1., .005/ax) - seam;
    float wash = smoothstep(.08, 3.52, h);
    float beam = dot(R.xz, vec2(.957, -.29));
    float bar = 1. - smoothstep(.012, .055 + fwidth(beam), abs(beam - .33));
    float sky = smoothstep(.02, .44, R.y);
    float strip = (1. - smoothstep(.012, .064 + fwidth(R.y), abs(R.y - .34))) * (.32 + .68*bar);
    float gloss = .028 + .32*pow(edge, 4.);
    vec3 blue = mix(vec3(.004, .019, .105), vec3(.009, .075, .455), .18 + .82*wash);
    blue += vec3(.55,.74,1.) * (gloss*(.18 + .48*sky + .62*bar) + .13*strip + .028*bar);
    blue = blue*(1. - .66*seam) + vec3(.17,.21,.26)*lip;
    float satin = .19 + .16*wash + .12*sky + .23*bar + .17*edge + .09*strip;
    vec3 steel = vec3(.98, 1., 1.02)*satin*(1. + .65*astraBr - .24*seam);
    vec3 coated = mix(blue, steel, collar) * (1. - .6*reveal);
    coated *= .63 + .37*smoothstep(.004, .085 + ay, h);
    outgoingLight = coated;
  }`;

function finish(base: THREE.MeshStandardMaterial) {
  const twin = base.clone();
  twin.customProgramCacheKey = () => base.customProgramCacheKey() + "|e27-enamel-v1";
  twin.onBeforeCompile = (shader, renderer) => {
    base.onBeforeCompile(shader, renderer);
    // claddingTwin(detail:true) provides world position, normal, panel metres
    // and filtered brush grain. Keep the original finish everywhere off-mask.
    if (!shader.fragmentShader.includes("float astraBr =") || !shader.fragmentShader.includes("varying float astraU;")) return;
    shader.vertexShader = "attribute float e27Enamel; varying float vE27Enamel;\n" +
      shader.vertexShader.replace("#include <project_vertex>", "#include <project_vertex>\nvE27Enamel = e27Enamel;");
    const reset = shader.fragmentShader.includes("float stripeCoverage =") ? "if (vE27Enamel > .5) stripeCoverage = 0.;" : "";
    shader.fragmentShader = "varying float vE27Enamel;\n" +
      shader.fragmentShader.replace("#include <opaque_fragment>", `${enamel}\n${reset}\n#include <opaque_fragment>`);
  };
  return twin;
}

/** Call once for level-B6 after installing its detailed, UV-datum cladding twins.
 * No extra meshes, draws, ray targets, or changes to the source wall buffers. */
export function dressE27Piers(walls: THREE.Mesh[], floorY: number) {
  const groups = new Set<number>(), twins = new Map<THREE.MeshStandardMaterial, THREE.MeshStandardMaterial>();
  const restore: Array<() => void> = [];
  for (const mesh of walls) {
    const source = mesh.geometry, base = mesh.material;
    if (!(base instanceof THREE.MeshStandardMaterial) || base.name !== "astra-B6-wall") continue;
    const data = classify(mesh, floorY);
    if (!data) continue;
    for (const group of data.groups) groups.add(group);
    const geometry = source.clone();
    geometry.setAttribute("e27Enamel", new THREE.Uint8BufferAttribute(data.flags, 1));
    let twin = twins.get(base);
    if (!twin) { twin = finish(base); twins.set(base, twin); }
    mesh.geometry = geometry;
    mesh.material = twin;
    restore.push(() => {
      if (mesh.geometry === geometry) mesh.geometry = source;
      if (mesh.material === twin) mesh.material = base;
      geometry.dispose();
    });
  }
  const count = [...groups].filter(g => g < piers.length).length;
  return { piers: count, ends: groups.size - count, dispose() {
    for (const undo of restore.splice(0)) undo();
    for (const twin of twins.values()) twin.dispose();
    twins.clear();
  } };
}
