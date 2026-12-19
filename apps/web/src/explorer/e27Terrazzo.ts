// Shinjuku E27 platform floor (2026-12-17 JST): fine terrazzo on the station's own mat.floorPlatform.
// Photo-checked read: fine black and chalk flecks in grey, slightly green-grey, graphite joints on the 600 mm module,
// satin gloss that firms up at grazing angles. No new texture, no extra pass: the twin is a clone of the original
// MeshStandardMaterial that keeps its UV, normals, bump, lightMap, aoMap and every hook (calls them live), and only
// edits diffuseColor (after map_fragment) and roughnessFactor (after roughnessmap_fragment). Nothing is emitted.
// Survival: the twin's program key differs from the original's astraShell mark and its hook is not the prototype's,
// so astraFinishFor() keeps it instead of replacing it with the rally's paint twin.
import * as THREE from "three";

const SOURCE = "mat.floorPlatform";
/** Joint half-width (m) and the station's tile module (m): tileTextures n = 4 per 2.4 m repeat, uv = metres / 2.4. */
const JOINT = 0.0014, MODULE = 0.6;

const GLSL = /* glsl */ `
  float tzHash(vec2 p){ vec3 p3 = fract(vec3(p.xyx)*.1031); p3 += dot(p3, p3.yzx+33.33); return fract((p3.x+p3.y)*p3.z); }`;

function hookTwin(source: THREE.MeshStandardMaterial, floorY: number): THREE.MeshStandardMaterial {
  const twin = source.clone();
  const y = `(${floorY.toFixed(3)})`;
  // The source's hooks are called live, so later wrappers on it (light preset, post-FX) still apply.
  twin.onBeforeCompile = (shader, renderer) => {
    source.onBeforeCompile(shader, renderer);
    const vertex = shader.vertexShader.replace("#include <project_vertex>", `#include <project_vertex>
      vec4 tzL = vec4(transformed, 1.);
      vec3 tzN = objectNormal;
      #ifdef USE_INSTANCING
        tzL = instanceMatrix*tzL;
        tzN = mat3(instanceMatrix)*tzN;
      #endif
      vTzW = (modelMatrix*tzL).xyz;
      vTzUp = normalize(mat3(modelMatrix)*tzN).y;`).replace("void main() {", "varying vec3 vTzW;\nvarying float vTzUp;\nvoid main() {");
    if (vertex === shader.vertexShader || !shader.fragmentShader.includes("#include <map_fragment>")) return;
    shader.vertexShader = vertex;
    shader.fragmentShader = shader.fragmentShader.replace("void main() {", `varying vec3 vTzW;\nvarying float vTzUp;${GLSL}\nvoid main() {`).replace("#include <map_fragment>", `#include <map_fragment>
      // Up-facing walking surface at this platform's datum only: no step faces, no risers, no other levels.
      float tzOn = smoothstep(.85, .95, vTzUp)*(1.-smoothstep(.06, .14, abs(vTzW.y-${y})));
      vec2 tzP = vTzW.xz;
      float tzPx = max(length(fwidth(tzP)), 1e-4);
      // Graphite joints on the module, read from the floor's own uv so they sit on the texture's grout lines.
      #ifdef USE_MAP
        vec2 tzT = vMapUv*4.;
      #else
        vec2 tzT = vec2(vTzW.x, -vTzW.z)/2.4*4.;
      #endif
      vec2 tzJd = abs(fract(tzT+.5)-.5)*${MODULE.toFixed(2)}, tzJa = max(fwidth(tzT)*${MODULE.toFixed(2)}, 1e-5);
      vec2 tzJv = (1.-smoothstep(${JOINT}-tzJa*.5, ${JOINT}+tzJa*.5, tzJd))*min(vec2(1.), ${(JOINT * 2).toFixed(4)}/tzJa);
      float tzJoint = max(tzJv.x, tzJv.y)*tzOn;
      // Fine flecks (5.5 mm cells, round, jittered) and a soft 30 mm mottle; both average out once a pixel spans them.
      vec2 tzC = floor(tzP*180.), tzF = fract(tzP*180.)-.5-(vec2(tzHash(tzC+7.3), tzHash(tzC+3.1))-.5)*.35;
      float tzH = tzHash(tzC), tzDot = (1.-smoothstep(.16, .28, length(tzF)))*(1.-smoothstep(.004, .012, tzPx))*tzOn;
      float tzBlack = step(tzH, .04)*tzDot, tzChalk = step(.955, tzH)*tzDot;
      float tzMottle = (tzHash(floor(tzP*33.))-.5)*.09*(1.-smoothstep(.02, .06, tzPx))*tzOn;
      diffuseColor.rgb *= (1.-.62*tzBlack)*(1.+1.5*tzChalk)*(1.+tzMottle)*mix(vec3(1.), vec3(.975, 1.012, .99), tzOn);
      diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb*.36, tzJoint);`);
    if (!shader.fragmentShader.includes("#include <roughnessmap_fragment>")) return;
    // Satin, never a mirror (no second pass): firmer toward grazing views, rougher at joints and black flecks.
    shader.fragmentShader = shader.fragmentShader.replace("#include <roughnessmap_fragment>", `#include <roughnessmap_fragment>
      float tzG = 1.-abs(dot(normalize(vViewPosition), normalize(mat3(viewMatrix)*vec3(0., 1., 0.))));
      roughnessFactor = mix(roughnessFactor, min(roughnessFactor, mix(.46, .30, smoothstep(.55, .95, tzG))), tzOn*.85);
      roughnessFactor = mix(roughnessFactor, max(roughnessFactor, .85), max(tzJoint, tzBlack*.6));`);
  };
  twin.customProgramCacheKey = () => `${source.customProgramCacheKey()}|astra-e27-terrazzo|${y}`;
  // Preserve mat.floorPlatform for the subsequent platform furniture pass.
  return twin;
}

/**
 * Dress the E27 platform floor (B6 only; floors from levelMeshes, floorY the level datum in world metres) before the
 * fitting skins. Returns a disposer that puts the original materials back and disposes the twins, or null when no
 * mesh uses mat.floorPlatform.
 */
export function dressE27Terrazzo(floors: THREE.Mesh[], floorY: number): (() => void) | null {
  const twins = new Map<THREE.Material, THREE.MeshStandardMaterial>();
  const swapped: Array<[THREE.Mesh, THREE.Material | THREE.Material[], THREE.Material | THREE.Material[]]> = [];
  for (const mesh of floors) {
    const original = mesh.material;
    let hit = false;
    const next = ([original].flat() as THREE.Material[]).map((m) => {
      if (m.name !== SOURCE || !(m instanceof THREE.MeshStandardMaterial)) return m;
      let twin = twins.get(m);
      if (!twin) twins.set(m, twin = hookTwin(m, floorY));
      hit = true;
      return twin;
    });
    if (!hit) continue;
    const after = Array.isArray(original) ? next : next[0]!;
    mesh.material = after;
    swapped.push([mesh, original, after]);
  }
  if (!swapped.length) return null;
  return () => {
    for (const [mesh, original, after] of swapped.reverse()) if (mesh.material === after) mesh.material = original;
    for (const twin of twins.values()) twin.dispose();
  };
}
