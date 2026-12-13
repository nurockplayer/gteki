// Astra skin (default; `?skin=legacy` opts out): renders the explorer's station scenes with the Yamanote rally's look.
// Ports the rally's finish shading (stations/shared/yamanote/kit.ts finishMaterial), its non-reflecting
// pavement and its film grade (apps/web/src/yamanote/grade.ts) onto the existing station geometry, so the
// real layout, routes, POIs and search stay as they are. Platform coordinates in the rally become world
// metres here; up-facing surfaces take the pavement treatment per fragment.
import * as THREE from "three";
import { createFilm } from "../yamanote/grade.ts";

export type AstraFinish = "paint" | "alloy" | "lit" | "glass";

/** On by default while the old station walks are aligned with the rally; `?skin=legacy` shows the previous look. */
export function astraSkinRequested(search: string): boolean {
  return new URLSearchParams(search).get("skin") !== "legacy";
}

/** Value noise shared by the Astra shaders. */
export const astraNoiseGLSL = /* glsl */ `
float hash(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * .1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float noise(vec2 p) {
  vec2 i=floor(p), f=fract(p);
  f=f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);
}
`;
const noise = astraNoiseGLSL;

const vertexShader = /* glsl */ `
  varying vec3 col, n, world;
  varying vec2 vUv;
  void main(){
    vec4 local = vec4(position,1.);
    vec3 nrm = normal;
    #ifdef USE_INSTANCING
      local = instanceMatrix*local;
      nrm = mat3(instanceMatrix)*nrm;
    #endif
    col = vec3(1.);
    #ifdef USE_COLOR
      col *= color.rgb;
    #endif
    #ifdef USE_INSTANCING_COLOR
      col *= instanceColor;
    #endif
    vec4 wp = modelMatrix*local;
    world = wp.xyz; vUv = uv;
    n = normalize(mat3(modelMatrix)*nrm);
    gl_Position = projectionMatrix*viewMatrix*wp;
  }`;

/** Underground below this world height (metres): the rally's indoor light field applies. */
export const ASTRA_INDOOR_BELOW_M = -1.2;

function fragmentShader(finish: AstraFinish, textured: boolean) {
  const glass = finish === "glass";
  return /* glsl */ `
    varying vec3 col, n, world;
    varying vec2 vUv;
    uniform vec3 base;
    uniform float day, opacity, alphaCut;
    ${textured ? "uniform sampler2D map;" : ""}
    ${noise}
    vec3 pavement(vec3 tint, float indoor, float dist, vec3 V){
      vec2 p = world.xz;
      vec2 grid = p/vec2(.60,.9);
      vec2 d = abs(fract(grid+.5)-.5)/max(fwidth(grid),vec2(.0001));
      float line = 1.-smoothstep(.23,1.15,min(d.x,d.y));
      float grain = mix(hash(floor(p*390.)),.5,smoothstep(.002,.014,length(fwidth(p))));
      float mottling = noise(p*3.)*.3+noise(p*19.)*.24+noise(p*84.)*.46;
      float pool = .66+.29*cos(p.y*1.047);
      vec3 stone = mix(vec3(.122,.147,.193),vec3(.35,.30,.254),day)
        *(.49+.43*mottling+.18*grain+.18*hash(floor(grid))-.29*line);
      stone *= .75+pool*.55;
      vec2 wetStone = vec2(p.x*1.4,p.y*.83);
      float pools = smoothstep(.55,.60,noise(wetStone*.63)+.20*noise(wetStone*4.)+.052*mottling);
      stone *= 1.-(1.-day)*.25*pools;
      // Indoor: bordered terrazzo-like tiles with lamp pools that repeat with the ceiling bays.
      vec2 gv = p/vec2(.72);
      vec2 px = (.5-abs(fract(gv)-.5))/max(fwidth(gv),vec2(.0001));
      float grout = 1.-smoothstep(.18,.84,min(px.x,px.y));
      float tone = .75+.16*grain+.15*mottling+.075*hash(floor(gv))-.155*grout;
      vec3 tile = vec3(.352,.33,.297)*tone;
      tile *= .83+.095*cos(p.y*1.570796)+.1*cos(p.x*1.81);
      vec3 floorCol = mix(stone, tile, indoor)*mix(vec3(1.),tint/max(max(tint.r,max(tint.g,tint.b)),.05),.18);
      float fres = pow(1.-abs(V.y),3.);
      vec3 cove = mix(mix(vec3(.86,.94,1.),vec3(1.,.82,.51),day), vec3(1.,.94,.84), indoor);
      vec2 ceiling = p+(world-cameraPosition).xz*vec2(1.,-1.)*3.1/max(.15,cameraPosition.y-world.y);
      float streak = exp(-abs(abs(mod(ceiling.x,3.6)-1.8)-.08)*2.8);
      floorCol += indoor*cove*streak*(.045+.16*fres);
      floorCol += (1.-indoor)*pool*fres*.22*mix(vec3(.6,.7,.9),vec3(1.,.8,.6),day);
      return floorCol;
    }
    void main(){
      vec4 texel = vec4(1.);
      ${textured ? "texel = texture2D(map, vUv); if (texel.a < alphaCut) discard;" : ""}
      vec3 albedo = base*col*texel.rgb;
      vec3 N = normalize(n);
      if (!gl_FrontFacing) N = -N;
      vec3 V = normalize(cameraPosition-world);
      float dist = distance(world,cameraPosition);
      float indoor = 1.-smoothstep(${ASTRA_INDOOR_BELOW_M.toFixed(2)},${(ASTRA_INDOOR_BELOW_M + 0.6).toFixed(2)},world.y);
      // The old stations are painted near-white; the rally's surfaces sit a stop lower so lamps and signs read.
      float lum = dot(albedo, vec3(.299,.587,.114));
      albedo *= mix(1., .78, smoothstep(.5,.95,lum)*indoor);
      vec3 p = world;
      vec3 R = reflect(-V,N);
      float f = pow(max(0.,1.-abs(dot(V,N))),3.);
      float bay = cos(1.047198*p.z);
      float shade = .45+.55*smoothstep(-.06,.45,fract(p.y/3.2)*3.2);
      float light = (.56+.27*bay)*shade;
      vec3 L = normalize(vec3(1.,.36,-1.42));
      vec3 ambient = mix(vec3(.25,.35,.58),vec3(.48,.50,.59),day);
      vec3 fill = mix(vec3(.75,.91,1.),vec3(.88,.79,.68),day);
      vec3 direct = vec3(3.35,1.89,.89)*day*.55*(1.-indoor);
      vec3 c = albedo*(ambient*(.40+.25*N.y)+fill*light*(.29+.22*N.y+.14*abs(N.z))+direct*max(0.,dot(N,L)));
      vec2 st = vec2(p.x+p.z,p.y+.28*p.x);
      float wear = noise(st*3.7)*.10+noise(st*33.)*.05+.05*hash(floor(st*290.));
      c *= .88+wear;
      c += vec3(.045,.084,.15)*(1.-day)*f*(1.-indoor);
      float strip = exp(-abs(abs(R.y)-.58)*18.);
      ${finish === "alloy" ? `
        float brushed = .92+.13*hash(vec2(floor(p.y*510.),floor(p.z*.9)));
        c = c*brushed*(.83+.21*cos(10.*R.y))+fill*(.014+.18*strip+.175*f);
        c += direct*(.075*f+.82*pow(max(dot(R,L),0.),65.));` : ""}
      // Indoor light field: bay pools along the corridor, warm shop bounce, timber grain.
      float bayLight = .5+.5*cos(p.z*1.570796);
      float wash = pow(max(0.,cos(p.x*1.81)),12.);
      float roll = .78+.22*bayLight+.19*wash;
      vec3 white = mix(mix(vec3(.83,.93,1.08),vec3(1.04,1.0,.91),day), vec3(1.,.985,.95), indoor);
      vec3 bounced = mix(white,vec3(1.42,.91,.55),.12);
      float up = .76+.27*max(0.,N.y)+.11*abs(N.z);
      vec3 inside = albedo*(.28+roll*up)*bounced*(.93+wear);
      float wood = smoothstep(.047,.14,albedo.r-albedo.g)*(1.-smoothstep(.42,.65,albedo.r));
      float timber = noise(vec2((p.x+p.z)*52.,p.y*2.4)+1.75*noise(st*1.45));
      inside *= 1.+wood*(timber-.52)*.44;
      ${finish === "alloy" ? `
        float bar = pow(abs(cos(R.x*9.+R.z*5.+p.z*.11)),24.);
        inside = inside*(.6+.34*bar+.16*hash(vec2(floor(p.y*720.),floor(p.z))))+white*(.06+.24*strip+.21*f+.11*bar);` : ""}
      c = mix(c, inside, indoor);
      // Up-facing walking surfaces take the rally's paving; ceilings stay in shade.
      float ground = smoothstep(.82,.95,N.y);
      // Saturated ground (tactile paving, painted lines) keeps its colour.
      float hi = max(albedo.r,max(albedo.g,albedo.b));
      ground *= 1.-smoothstep(.35,.6,(hi-min(albedo.r,min(albedo.g,albedo.b)))/max(hi,.001));
      c = mix(c, pavement(albedo, indoor, dist, V), ground);
      c *= 1.-.35*smoothstep(-.8,-.95,N.y)*(1.-indoor);
      float soffit = smoothstep(-.82,-.95,N.y)*indoor;
      float tubeD = abs(mod(p.x,3.6)-1.8);
      float tube = (1.-smoothstep(.075,.075+1.5*fwidth(p.x),tubeD))*step(.06,fract(p.z/3.)+.0);
      float louvre = smoothstep(.3,.55,abs(fract(p.x/.3)-.5)*2.);
      vec3 ceilCol = vec3(.082,.08,.077)*(.78+.34*louvre)*(.9+wear) + vec3(1.95,1.88,1.72)*tube
        + vec3(.16,.14,.11)*exp(-tubeD*2.6);
      c = mix(c, ceilCol, soffit);
      ${finish === "lit" ? "c = albedo*(2.2-.7*day);" : ""}
      ${glass ? "c = mix(mix(albedo,fill,.12+strip*.29+f*.44), white*(.27+.36*f)+.16*albedo, indoor);" : ""}
      vec3 haze = mix(mix(vec3(.048,.084,.15),vec3(1.10,.77,.52),day), white*.26, indoor);
      c = mix(c, haze, mix(smoothstep(6.,79.,dist)*.91, smoothstep(5.,48.,dist)*.33, indoor));
      gl_FragColor = vec4(c, ${glass ? "(.21+f*.43)*opacity" : "texel.a*opacity"});
      #include <colorspace_fragment>
    }`;
}

/** Pick the rally finish for an explorer material, or null to keep it (signs, labels, unlit art). */
export function astraFinishFor(material: THREE.Material): AstraFinish | null {
  if (!(material instanceof THREE.MeshStandardMaterial) && !(material instanceof THREE.MeshLambertMaterial) &&
      !(material instanceof THREE.MeshPhongMaterial)) return null;
  if (material.toneMapped === false) return null;
  // Materials with their own shader code (rider animation and cloth looks, lightmaps, sign glow) keep it.
  if (material.onBeforeCompile !== THREE.Material.prototype.onBeforeCompile) return null;
  const name = material.name.toLowerCase();
  const emissive = "emissive" in material && material.emissive instanceof THREE.Color &&
    material.emissive.getHSL({ h: 0, s: 0, l: 0 }).l * ((material as THREE.MeshStandardMaterial).emissiveIntensity ?? 1) > 0.25;
  if (emissive || /\b(led|strip|lamp|light|lit|diffuser|emit)/.test(name)) return "lit";
  if ((material.transparent && material.opacity < 0.6) || /glass|glaz|window/.test(name)) return "glass";
  const metal = material instanceof THREE.MeshStandardMaterial && material.metalness > 0.5;
  if (metal || /steel|rail|trim|alloy|metal|chrome|stainless|handrail/.test(name)) return "alloy";
  return "paint";
}

function convert(material: THREE.Material, finish: AstraFinish, day: boolean): THREE.ShaderMaterial {
  const m = material as THREE.MeshStandardMaterial;
  const textured = !!m.map && finish !== "lit";
  const glass = finish === "glass";
  const shader = new THREE.ShaderMaterial({
    name: `astra-${finish}:${m.name}`,
    vertexShader,
    fragmentShader: fragmentShader(finish, textured),
    uniforms: {
      base: { value: m.color.clone() },
      day: { value: day ? 1 : 0 },
      opacity: { value: m.opacity },
      alphaCut: { value: m.alphaTest || (m.transparent ? 0.01 : 0) },
      ...(textured ? { map: { value: m.map } } : {}),
    },
    vertexColors: m.vertexColors,
    transparent: glass || m.transparent,
    depthWrite: glass ? false : m.depthWrite,
    side: glass ? THREE.DoubleSide : m.side,
    polygonOffset: m.polygonOffset,
    polygonOffsetFactor: m.polygonOffsetFactor,
    polygonOffsetUnits: m.polygonOffsetUnits,
  });
  shader.userData = { ...m.userData, astraSource: m };
  return shader;
}

/**
 * Swap every eligible material under `root` for its rally-shaded twin. Signs, labels, unlit art and
 * skinned bodies keep their own materials. Returns a disposer that restores the originals.
 */
export function applyAstraSkin(root: THREE.Object3D, day: boolean): () => void {
  const twins = new Map<THREE.Material, THREE.ShaderMaterial | null>();
  const swapped: Array<{ mesh: THREE.Mesh; material: THREE.Material | THREE.Material[] }> = [];
  root.traverse((object) => {
    if (!(object instanceof THREE.Mesh) || object instanceof THREE.SkinnedMesh) return;
    if (object.userData.astraSkin === false) return;
    const original = object.material;
    let changed = false;
    const next = ([original].flat() as THREE.Material[]).map((m) => {
      if (!twins.has(m)) {
        const finish = astraFinishFor(m);
        twins.set(m, finish ? convert(m, finish, day) : null);
      }
      const twin = twins.get(m);
      if (twin) changed = true;
      return twin ?? m;
    });
    if (!changed) return;
    swapped.push({ mesh: object, material: original });
    object.material = Array.isArray(original) ? next : next[0]!;
  });
  return () => {
    for (const { mesh, material } of swapped) mesh.material = material;
    for (const twin of twins.values()) twin?.dispose();
  };
}

const toned = new WeakSet<THREE.Material>();

/**
 * The film renders into a target, where three.js skips tone mapping, so lit materials the skin keeps
 * (the cat, riders, late props) would clip to white. Give each a soft shoulder in its own shader.
 */
export function toneKeptMaterials(scene: THREE.Object3D): void {
  scene.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    for (const m of [object.material].flat() as THREE.Material[]) {
      if (toned.has(m) || m instanceof THREE.ShaderMaterial || m.toneMapped === false) continue;
      if (!(m instanceof THREE.MeshStandardMaterial || m instanceof THREE.MeshLambertMaterial ||
          m instanceof THREE.MeshPhongMaterial || m instanceof THREE.MeshToonMaterial)) continue;
      toned.add(m);
      const compile = m.onBeforeCompile.bind(m), key = m.customProgramCacheKey.bind(m);
      m.onBeforeCompile = (shader, renderer) => {
        compile(shader, renderer);
        shader.fragmentShader = shader.fragmentShader.replace("#include <tonemapping_fragment>",
          "vec3 tx = max(gl_FragColor.rgb*.8, vec3(0.));\n" +
          "gl_FragColor.rgb = clamp(tx*(2.51*tx+.03)/(tx*(2.43*tx+.59)+.14), 0., 1.);");
      };
      m.customProgramCacheKey = () => key() + "|astra-tone";
      m.needsUpdate = true;
    }
  });
}

/** The rally's film pass (occlusion, bloom, vignette and tone curve) for the explorer camera. */
export function createAstraFilm(renderer: THREE.WebGLRenderer, camera: THREE.PerspectiveCamera, day: boolean) {
  return createFilm(renderer, camera, day);
}
