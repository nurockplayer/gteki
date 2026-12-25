// Astra parity (2026-12-14 JST, #2204): the Shinjuku `?next=1` rail lanes in the Yamanote rally's look. Each lane
// builder (stations/shinjuku/scene/rail/*.ts) hangs an `astraDress` hook on its chunk root and owns its rally
// pieces (stations/shinjuku/scene/rail/rally-dress.ts); this dresser calls each hook once when the lane joins the
// station root. The generated walks between lane nodes (the explorer greybox, a sibling of the station root) take
// the rally passage finish: bordered stone floor, ivory walls on a dark alloy skirt with the gold line and accent
// band, a slate soffit. Every change returns a restore, so `?skin=legacy` never sees any of it.
import * as THREE from "three";
import { astraNoiseGLSL } from "./astraSkin.ts";

type Hook = (opts: { camera: THREE.Camera; reflect: boolean }) => () => void;

/** Dress the rail lanes and greybox shells that joined since the last pass; null when none did. */
export function dressShinjukuRail(root: THREE.Object3D, camera: THREE.Camera, search: string, highQuality: boolean): (() => void) | null {
  // Mirrors only on the high tier, and `?floor=sheen` turns them off like the B1 hall's.
  const reflect = highQuality && new URLSearchParams(search).get("floor") !== "sheen";
  const restores: Array<() => void> = [];
  for (const lane of root.children) {
    const hook = lane.userData.astraDress as Hook | undefined;
    if (typeof hook !== "function" || lane.userData.astraDressed) continue;
    lane.userData.astraDressed = true;
    const restore = hook({ camera, reflect });
    restores.push(() => { restore(); delete lane.userData.astraDressed; });
  }
  for (const sibling of root.parent?.children ?? []) {
    if (sibling === root) continue;
    sibling.traverse((o) => {
      // "-finish" is the drawn copy when a stairwell leaves its bands out of the picture (stairwellCut.ts finishView).
      if (!(o instanceof THREE.Mesh) || !/^greybox-shell(-finish)?$/.test(o.name) || o.material instanceof THREE.ShaderMaterial) return;
      restores.push(passageShell(o));
    });
  }
  return restores.length ? () => { for (const restore of restores.reverse()) restore(); } : null;
}

let passage: THREE.ShaderMaterial | null = null, users = 0;

/** The rally passage finish on one greybox shell; per-triangle base height drives the skirt and bands. */
function passageShell(mesh: THREE.Mesh): () => void {
  const geometry = mesh.geometry, original = mesh.material;
  const pos = geometry.attributes.position as THREE.BufferAttribute;
  // Shell triangles are unindexed and each wall triangle spans its panel's foot and head: its lowest vertex is the floor.
  const base = new Float32Array(pos.count);
  for (let i = 0; i + 2 < pos.count; i += 3) {
    const low = Math.min(pos.getY(i), pos.getY(i + 1), pos.getY(i + 2));
    base[i] = base[i + 1] = base[i + 2] = low;
  }
  geometry.setAttribute("astraBase", new THREE.BufferAttribute(base, 1));
  passage ??= passageMaterial();
  users++;
  mesh.material = passage;
  return () => {
    mesh.material = original;
    geometry.deleteAttribute("astraBase");
    if (--users === 0) { passage?.dispose(); passage = null; }
  };
}

function passageMaterial() {
  return new THREE.ShaderMaterial({
    name: "astra-greybox-passage",
    // The shell is also the walk and wall target: keep it double-sided like the material it replaces.
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      attribute float astraBase;
      varying vec3 world, n;
      varying float rise;
      void main(){
        vec4 wp = modelMatrix*vec4(position,1.);
        world = wp.xyz;
        rise = wp.y-(modelMatrix*vec4(position.x,astraBase,position.z,1.)).y;
        n = normalize(mat3(modelMatrix)*normal);
        gl_Position = projectionMatrix*viewMatrix*wp;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 world, n;
      varying float rise;
      ${astraNoiseGLSL}
      void main(){
        vec3 N = normalize(n);
        if (!gl_FrontFacing) N = -N;
        vec3 V = normalize(cameraPosition-world);
        vec2 p = world.xz;
        float dist = distance(world, cameraPosition);
        float floorW = smoothstep(.6,.8,N.y), ceilW = smoothstep(.6,.8,-N.y), wallW = 1.-floorW-ceilW;
        float mott = noise(p*3.)*.3+noise(p*19.)*.24+noise(p*84.)*.46;
        // Floor: the rally's indoor bordered tile (kit.ts pavement indoor), 0.72 m with dark grout and lamp pools.
        vec2 gv = p/.72;
        vec2 px = (.5-abs(fract(gv)-.5))/max(fwidth(gv),vec2(.0001));
        float grout = 1.-smoothstep(.18,.84,min(px.x,px.y));
        float tone = .75+.15*mott+.075*hash(floor(gv))-.155*grout;
        vec3 tile = vec3(.245,.276,.302)*tone*(.86+.12*cos(p.x*1.745)*cos(p.y*1.571));
        float fres = pow(1.-abs(V.y),3.);
        tile += vec3(.86,.94,1.)*(.03+.2*fres)*(.5+.5*noise(p*.7));
        // Walls: ivory panels on a 0.41 m alloy skirt with a steel lip, gold line at 2.03 m, accent band 2.09-2.43 m.
        float h = rise;
        float aa = max(fwidth(h), .004);
        vec3 wall = vec3(.69,.66,.58)*(.92+.1*noise(vec2(p.x+p.y, h)*6.));
        wall = mix(wall, vec3(.051,.075,.087), 1.-smoothstep(.41-aa,.41+aa,h));
        wall = mix(wall, vec3(.5,.55,.55), smoothstep(.41-aa,.41+aa,h)*(1.-smoothstep(.435-aa,.435+aa,h)));
        wall = mix(wall, vec3(.77,.42,.07), smoothstep(2.012-aa,2.012+aa,h)*(1.-smoothstep(2.057-aa,2.057+aa,h)));
        wall = mix(wall, vec3(.023,.082,.22), smoothstep(2.087-aa,2.087+aa,h)*(1.-smoothstep(2.431-aa,2.431+aa,h)));
        float sheen = pow(abs(cos((world.x+world.z)*.9+h*.4)),24.);
        // Soffit: the rally stair slate with battens every .383 m and a lit cross strip every 3.6 m.
        float sd = abs(fract((p.x+p.y)/.383)-.5)*.383, sw = fwidth((p.x+p.y)/.383)*.383;
        vec3 slate = vec3(.102,.13,.137)*(.86+.2*noise(p*.7));
        slate = mix(slate, vec3(.04,.05,.052), (1.-smoothstep(.025-sw,.025+sw,sd))*.85);
        float strip = abs(fract((p.x-p.y)/3.6)-.5)*3.6, stw = fwidth((p.x-p.y)/3.6)*3.6;
        slate = mix(slate, vec3(1.5,1.62,1.7), 1.-smoothstep(.09-stw,.09+stw,strip));
        // The rally indoor light field: bay pools, cross wash, the darker foot of the wall and haze to white.
        float bay = .5+.5*cos(p.y*1.570796), wash = pow(max(0.,cos(p.x*1.81)),12.);
        float roll = .78+.22*bay+.19*wash;
        vec3 white = vec3(1.,.985,.95);
        float up = .76+.27*max(0.,N.y)+.11*abs(N.z);
        vec3 c = tile*floorW*(.9+.25*bay) + wall*wallW*(.28+roll*up)*(.62+.38*smoothstep(0.,.36,h)) + slate*ceilW;
        c += white*wallW*.035*sheen;
        c = mix(c, white*.26, smoothstep(5.,48.,dist)*.33);
        gl_FragColor = vec4(c, 1.);
        #include <colorspace_fragment>
      }`,
  });
}
