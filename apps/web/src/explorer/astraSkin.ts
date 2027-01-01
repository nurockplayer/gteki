// Astra skin (default; `?skin=legacy` opts out): renders the explorer's station scenes with the Yamanote rally's look.
// Ports the rally's finish shading (stations/shared/yamanote/kit.ts finishMaterial), its non-reflecting
// pavement and its film grade (apps/web/src/yamanote/grade.ts) onto the existing station geometry, so the
// real layout, routes, POIs and search stay as they are. Platform coordinates in the rally become world
// metres here; up-facing surfaces take the pavement treatment per fragment.
import * as THREE from "three";
import { astraShellMark } from "@gteki/scene-api";
import type { StationBundle } from "@gteki/schema";
import { FullScreenQuad } from "three/examples/jsm/postprocessing/Pass.js";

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

/** Brushed stainless in the two concourses. The warm cases, dark horizon and cool floor roll
 * across each face with the eye. Filter the grain when the brush marks shrink below a pixel. */
export const astraSteelGLSL = /* glsl */ `
vec3 satinSteel(vec3 albedo, vec3 p, vec3 N, vec3 R, float fresnel) {
  vec2 grain = vec2(dot(p.xz, vec2(-N.z,N.x))*1.8,p.y*380.);
  float brush = mix(noise(grain),.5,smoothstep(.55,1.5,fwidth(grain.y)));
  float sky = smoothstep(-.16,.62,R.y);
  float line = exp(-11.*abs(R.y-.36));
  float glint = exp(-14.*abs(dot(R.xz,vec2(.74,-.67))-.25));
  float side = .55+.45*dot(N,normalize(vec3(.45,.8,-.76)));
  vec3 steel = mix(vec3(.16,.21,.26),vec3(.64,.61,.52),sky)*(.54+.66*side);
  steel *= 1.-.54*exp(-17.*abs(R.y+.10));
  steel += vec3(1.,.97,.88)*(.44*line+.28*glint+.21*fresnel);
  return (albedo*steel+.018*side+.055*line)*(.9+.2*brush);
}
`;

/** Underground starts this far below the station's street level (metres): the rally's indoor light field applies. */
export const ASTRA_INDOOR_BELOW_M = -1.2;
/** Floor heights the indoor contact shading can measure from (the station's levels, padded). */
const FLOOR_SLOTS = 12;

// One texel per luminaire bay, shared by paid and unpaid stone. Keep this on the source
// materials' lifetime, out of serialised userData and independent of the station's light maps.
const hallLights = new WeakMap<THREE.Material, Record<string, THREE.IUniform>>();

/** Register only the actual, level runs of the B1 fixture grid before swapping the floor materials. */
export function bindHallLights(floors: THREE.Mesh[], spots: THREE.Matrix4[], axis: THREE.Vector2, floorY: number,
  pitch: [number, number]): () => void {
  if (!spots.length) return () => {};
  // Use the modal ceiling plane. Stepped ceilings and missing fixtures must leave holes in the pattern.
  const heights = new Map<number, number>();
  for (const m of spots) {
    const y = Math.round(m.elements[13] * 100);
    heights.set(y, (heights.get(y) ?? 0) + 1);
  }
  const ceiling = [...heights].sort((a, b) => b[1] - a[1])[0]![0] / 100;
  const cross = new THREE.Vector2(-axis.y, axis.x);
  const cells = spots.filter(m => Math.abs(m.elements[13] - ceiling) < .03).map(m => {
    const p = new THREE.Vector2(m.elements[12], m.elements[14]);
    return new THREE.Vector2(Math.round(p.dot(axis) / pitch[0]), Math.round(p.dot(cross) / pitch[1]));
  });
  const { min, max } = new THREE.Box2().setFromPoints(cells).expandByScalar(1);
  const w = max.x - min.x + 1, h = max.y - min.y + 1;
  const data = new Uint8Array(w * h);
  for (const c of cells) data[(c.y - min.y) * w + c.x - min.x] = 255;
  const map = new THREE.DataTexture(data, w, h, THREE.RedFormat);
  map.magFilter = map.minFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  const uniforms = {
    hallMap: { value: map },
    hallGrid: { value: new THREE.Vector4(.5 - min.x, .5 - min.y, 1 / w, 1 / h) },
    hallBasis: { value: new THREE.Vector4(axis.x, axis.y, ...pitch) },
    hallDatum: { value: new THREE.Vector2(floorY, ceiling - floorY - .143) }, // underside of diffuser
  };
  const sources = floors.flatMap(mesh => mesh.material);
  for (const m of sources) {
    hallLights.set(m, uniforms);
    if (toned.has(m)) m.needsUpdate = true;
  }
  return () => {
    for (const m of sources) {
      hallLights.delete(m);
      if (toned.has(m)) m.needsUpdate = true;
    }
    map.dispose();
  };
}

// Centre of the Central 2 silver-green bank in the B1 render frame.
const central2XZ = "vec2(-13.59,-78.50)";

// The entry, gate bank and first stair flight share one continuous B1 light field.
// Fade into the existing passage lighting before the adjoining halls.
const centralHall = /* glsl */ `
float centralHallWeight(vec2 offset) {
  vec2 edge = smoothstep(vec2(7.,8.),vec2(12.,12.),abs(offset-vec2(0.,3.)));
  return (1.-edge.x)*(1.-edge.y);
}
`;

// The preview preserves the Cycles bake in a standard material. Both it and the default
// pavement use this same projection, with their own tile colour and surface detail.
const hallGLSL = /* glsl */ `
${centralHall}
uniform sampler2D hallMap;
uniform vec4 hallGrid, hallBasis;
uniform vec2 hallDatum;
float coverage(vec2 cell) {
  return texture2D(hallMap, (cell+hallGrid.xy)*hallGrid.zw).r;
}
vec3 hallStone(vec3 world, vec3 tile, vec3 floorCol, float mottling, float lippage, float grout) {
  vec3 pEye = cameraPosition-world;
  vec3 V = pEye/max(length(pEye),.001);
  float fres = pow(1.-abs(V.y),3.);
  vec2 p = world.xz;
  // The reflected eye ray meets the diffuser plane in hall metres. Integrate a soft core
  // across the pixel footprint and let the honed finish break it up before it reaches a joint.
  mat2 basis = mat2(hallBasis.x,-hallBasis.y,hallBasis.y,hallBasis.x);
  vec2 pitch = hallBasis.zw, local = basis*p;
  vec2 ray = basis*V.xz*hallDatum.y/max(V.y,.08);
  vec2 hit = local-ray;
  vec2 blur = min(fwidth(hit), vec2(1.));
  hit.y += .33*(mottling-.5)+.04*lippage;
  vec2 bay = floor(hit/pitch+.5);
  vec2 delta = abs(hit-bay*pitch);
  float mask = coverage(local/pitch)*(1.-smoothstep(.02,.07,abs(world.y-hallDatum.x)));
  float poolY = abs(mod(local.y+pitch.y*.5,pitch.y)-pitch.y*.5);
  float direct = exp(-poolY*poolY*.95);
  vec3 stoneLight = tile*(vec3(.39,.46,.56)+vec3(.42,.34,.24)*direct);
  float width = .145+.012*length(ray)+.55*blur.y;
  float core = exp(-delta.y*delta.y/(width*width))*.14/width;
  float halo = exp(-delta.y*delta.y*2.2);
  float ends = 1.-smoothstep(1.60-.4*blur.x,2.06+.4*blur.x,delta.x);
  float sheen = coverage(bay)*ends*(.49*core+.105*halo)*(.67+.66*fres)
    *(1.-smoothstep(6.,14.,length(ray)))*(.4+1.2*mottling)*(1.-.94*grout);
  stoneLight += vec3(1.,.83,.58)*sheen;
  // Diffuse fluorescent pools on dry granite. Follow actual fixture occupancy,
  // including missing bays, independently of the view-dependent sheen.
  vec2 offset = p-${central2XZ};
  float hall = centralHallWeight(offset)*(1.-step(.08,abs(hallDatum.x-27.91)));
  vec2 pool = offset*vec2(.31,.17);
  float centre = exp(-dot(pool,pool));
  vec3 dry = tile*(vec3(.91,.94,.98)+(.34*direct+.65*centre)*vec3(1.,.99,.94));
  dry += vec3(1.,.97,.9)*sheen*.22;
  return mix(floorCol, mix(stoneLight,dry,hall), mask);
}
`;

/**
 * Where the station's street and levels are, from its own data: the street is the highest non-intermediate
 * ordinal-0 floor (Shinjuku 0 m, Ikebukuro 32.5 m above sea level in the renderer frame).
 */
export function astraStationFrame(bundle: StationBundle): { streetY: number; floors: number[] } {
  const streets = bundle.floors.filter((f) => f.ordinal === 0 && !f.intermediate);
  const streetY = streets.length ? Math.max(...streets.map((f) => f.renderElevationM)) : 0;
  const floors = [...new Set(bundle.floors.map((f) => f.renderElevationM))].sort((a, b) => a - b).slice(-FLOOR_SLOTS);
  return { streetY, floors };
}

const vertexShader = /* glsl */ `
  varying vec3 n, world;
  varying vec4 col;
  #if defined(ASTRA_UV1) && !defined(USE_UV1)
    attribute vec2 uv1;
  #endif
  #ifdef ASTRA_MAP
    uniform mat3 mapTransform;
    varying vec2 vMapUv;
  #endif
  #ifdef ASTRA_LIGHTMAP
    uniform mat3 lightMapTransform;
    varying vec2 vLightUv;
  #endif
  #ifdef ASTRA_AOMAP
    uniform mat3 aoMapTransform;
    varying vec2 vAoUv;
  #endif
  #ifdef ASTRA_EMISSIVE
    uniform mat3 emissiveMapTransform;
    varying vec2 vEmUv;
  #endif
  #include <clipping_planes_pars_vertex>
  void main(){
    vec4 local = vec4(position,1.);
    vec3 nrm = normal;
    #ifdef USE_INSTANCING
      local = instanceMatrix*local;
      nrm = mat3(instanceMatrix)*nrm;
    #endif
    col = vec4(1.);
    #ifdef USE_COLOR_ALPHA
      col = color;
    #elif defined(USE_COLOR)
      col.rgb = color.rgb;
    #endif
    #ifdef USE_INSTANCING_COLOR
      col.rgb *= instanceColor;
    #endif
    #ifdef ASTRA_MAP
      vMapUv = (mapTransform*vec3(ASTRA_MAP_UV,1.)).xy;
    #endif
    #ifdef ASTRA_LIGHTMAP
      vLightUv = (lightMapTransform*vec3(ASTRA_LIGHTMAP_UV,1.)).xy;
    #endif
    #ifdef ASTRA_AOMAP
      vAoUv = (aoMapTransform*vec3(ASTRA_AOMAP_UV,1.)).xy;
    #endif
    #ifdef ASTRA_EMISSIVE
      vEmUv = (emissiveMapTransform*vec3(ASTRA_EMISSIVE_UV,1.)).xy;
    #endif
    vec4 wp = modelMatrix*local;
    world = wp.xyz;
    n = normalize(mat3(modelMatrix)*nrm);
    vec4 mvPosition = viewMatrix*wp;
    gl_Position = projectionMatrix*mvPosition;
    #include <clipping_planes_vertex>
  }`;

function fragmentShader(finish: AstraFinish) {
  const glass = finish === "glass";
  return /* glsl */ `
    varying vec3 n, world;
    varying vec4 col;
    uniform vec3 base, glow;
    uniform float day, opacity, alphaCut, streetY;
    uniform float floors[${FLOOR_SLOTS}];
    #ifdef ASTRA_MAP
      uniform sampler2D map;
      varying vec2 vMapUv;
    #endif
    #ifdef ASTRA_LIGHTMAP
      uniform sampler2D lightMap;
      uniform float lightRef, lightWeight;
      varying vec2 vLightUv;
    #endif
    #ifdef ASTRA_AOMAP
      uniform sampler2D aoMap;
      uniform float aoMapIntensity;
      varying vec2 vAoUv;
    #endif
    #ifdef ASTRA_LAMPS
      precision highp sampler3D;
      uniform sampler3D lampField;
      uniform vec3 lampBase, lampScale;
    #endif
    #ifdef ASTRA_HALL
      ${hallGLSL}
    #endif
    #ifdef ASTRA_EMISSIVE
      uniform sampler2D emissiveMap;
      uniform vec3 emissiveColor;
      varying vec2 vEmUv;
    #endif
    #ifdef ASTRA_PANELS
      uniform vec2 panelSize;
    #endif
    #ifdef ASTRA_BANDS
      uniform vec3 bandColor[ASTRA_BANDS];
      uniform vec2 bandY[ASTRA_BANDS];
      uniform vec4 bandBox[ASTRA_BANDS];
    #endif
    #include <clipping_planes_pars_fragment>
    ${noise}
    #ifdef ASTRA_STAINLESS
      ${astraSteelGLSL}
    #endif
    // Height above the station level under this point (large where no level is below).
    float aboveFloor(float y){
      float below = -1e4;
      for (int i=0;i<${FLOOR_SLOTS};i++) if (floors[i] <= y+.12) below = max(below, floors[i]);
      return y-below;
    }
    vec3 pavement(vec3 tint, float indoor, vec3 V, float lampPool){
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
      // Indoor: honed aggregate tile on the usual 0.6 m station module (cool at night, warm at sunset), set in grey
      // grout 4 mm wide with eased arrises; joints, flecks and lippage are measured in metres and fade with fwidth.
      vec2 gv = p/.6;
      vec2 tileId = floor(gv);
      vec2 dj = (.5-abs(fract(gv)-.5))*.6;
      vec2 aj = max(fwidth(gv)*.6, vec2(1e-4));
      float jd = min(dj.x, dj.y), ja = dj.x < dj.y ? aj.x : aj.y;
      // A joint thinner than a pixel keeps only its share of the pixel, so far tiles do not draw a dark mesh.
      float jcov = clamp(.006/ja, .25, 1.);
      float grout = (1.-smoothstep(.002-ja*.7, .002+ja*.7, jd))*jcov;
      float arris = smoothstep(.002, .003+ja, jd)*(1.-smoothstep(.0055, .008+ja, jd))*min(1., .004/ja);
      // Lippage: each tile sits a fraction of a millimetre off its neighbours, so its eased edge catches or loses light.
      float lippage = hash(tileId+.37)*2.-1.;
      // Aggregate: sparse pale and dark chips a centimetre across, gone into the mean once they shrink below a pixel.
      vec2 ap = p*70.+noise(p*9.)*1.3;
      float chipHash = hash(floor(ap));
      float chipDot = 1.-smoothstep(.2, .42+length(fwidth(ap)), length(fract(ap)-.5));
      float chips = (step(.84, chipHash)*.8-step(chipHash, .1)*.7)*chipDot*(1.-smoothstep(.004, .02, length(fwidth(p))));
      float tone = .78+.12*grain+.13*mottling+.07*hash(tileId)+.07*chips;
      vec3 tile = mix(vec3(.245,.276,.302),vec3(.334,.31,.277),day)*tone;
      tile *= .83+.095*cos(p.y*1.570796)+.1*cos(p.x*1.81);
      tile *= 1.+arris*(.08*lippage-.025);
      tile = mix(tile, mix(vec3(.15,.155,.16), vec3(.18,.174,.165), day)*(.9+.2*grain), grout);
      vec3 floorCol = mix(stone, tile, indoor)*mix(vec3(1.),tint/max(max(tint.r,max(tint.g,tint.b)),.05),.18);
      float fres = pow(1.-abs(V.y),3.);
      vec3 cove = mix(vec3(.86,.94,1.),vec3(1.,.82,.51),day);
      // Wet tile: a soft, short glow under each fixture, never a projected streak (that fans out from the camera).
      #ifdef ASTRA_LAMPS
        float spots = smoothstep(.3,.95,lampPool);
      #else
        vec2 q = vec2(mod(p.x,3.6)-1.8, mod(p.y,3.)-1.5);
        float spots = exp(-dot(q,q)*1.2);
      #endif
      #ifdef ASTRA_B1_FLOOR
        // Shinjuku's walking plane only. Break up the broad grey fill beneath the existing lamp field.
        float hall = 1.-smoothstep(.02,.08,abs(world.y-ASTRA_B1_FLOOR));
        float slab = hash(tileId)-.5;
        floorCol *= 1.+hall*(-.12+.16*slab-.26*grout+.1*arris);
        floorCol += hall*vec3(1.,.88,.68)*spots*(.055+.12*fres)*(1.-grout);
      #endif
      floorCol += indoor*cove*spots*(.035+.26*fres);
      // Honed sheen: a broad glancing lift that follows the station's own lamps (the grout stays matt).
      floorCol += indoor*cove*fres*(.02+.08*lampPool)*(1.-.8*grout);
      #ifdef ASTRA_HALL
        floorCol = hallStone(world, tile, floorCol, mottling, lippage, grout);
      #endif
      floorCol += (1.-indoor)*pool*fres*.22*mix(vec3(.6,.7,.9),vec3(1.,.8,.6),day);
      return floorCol;
    }
    void main(){
      #include <clipping_planes_fragment>
      vec4 texel = vec4(1.);
      #ifdef ASTRA_MAP
        texel = texture2D(map, vMapUv);
        if (texel.a < alphaCut) discard;
      #endif
      // RGBA batches such as JR bodywork and glass share a single material.
      texel.a *= col.a;
      vec3 albedo = base*col.rgb*texel.rgb;
      vec3 N = normalize(n);
      if (!gl_FrontFacing) N = -N;
      // Dark bands (kick skirts) take a brushed satin finish and every band an eased steel lip along its top.
      float bandMetal = 0., bandLip = 0.;
      #ifdef ASTRA_BANDS
        // Line bands the station drew in its old shader stay in the real line colour, painted like the rally's.
        float bandAa = max(fwidth(world.y), .004);
        for (int i=0;i<ASTRA_BANDS;i++) {
          vec4 box = bandBox[i];
          float inBox = step(box.x, world.x)*step(world.x, box.z)*step(box.y, world.z)*step(world.z, box.w);
          float inY = smoothstep(bandY[i].x-bandAa, bandY[i].x+bandAa, world.y)-smoothstep(bandY[i].y-bandAa, bandY[i].y+bandAa, world.y);
          float onBand = inBox*inY*(1.-smoothstep(.4,.6,abs(N.y)));
          albedo = mix(albedo, bandColor[i], onBand);
          bandMetal = max(bandMetal, onBand*(1.-smoothstep(.04,.2,dot(bandColor[i], vec3(.299,.587,.114)))));
          bandLip = max(bandLip, onBand*smoothstep(bandY[i].y-.012, bandY[i].y-.006, world.y)*min(1., .006/bandAa));
        }
      #endif
      vec3 V = normalize(cameraPosition-world);
      float dist = distance(world,cameraPosition);
      float indoor = 1.-smoothstep(streetY${ASTRA_INDOOR_BELOW_M.toFixed(2)},streetY${(ASTRA_INDOOR_BELOW_M + 0.6).toFixed(2)},world.y);
      float street = world.y-streetY;
      // The old stations are painted near-white; indoors nothing is paler than the rally's ivory (0xd9d4c6), so walls never clip.
      float lum = dot(albedo, vec3(.299,.587,.114));
      albedo *= mix(1., min(1., .6/max(lum,.001)), indoor);
      vec3 p = world;
      vec3 R = reflect(-V,N);
      float f = pow(max(0.,1.-abs(dot(V,N))),3.);
      float bay = cos(1.047198*p.z);
      float shade = .45+.55*smoothstep(-.06,.45,street);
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
      // Indoor light field: bay pools along the corridor, timber grain, contact darkening at the foot of walls.
      float bayLight = .5+.5*cos(p.z*1.570796);
      float wash = pow(max(0.,cos(p.x*1.81)),12.);
      // Without the station's lamp field the bays sit lower: near-white walls otherwise clip and bloom in the film.
      float roll = .64+.2*bayLight+.16*wash;
      float lampPool = 0.;
      #ifdef ASTRA_LAMPS
        // The station's own fixtures place the pools (StationLookV2 field), not the rally's fixed bays.
        lampPool = texture(lampField, (vec3(p.x,-p.z,p.y)-lampBase)*lampScale).r;
        roll = .7+.55*lampPool;
      #endif
      vec3 white = mix(vec3(.83,.93,1.08),vec3(1.04,1.0,.91),day);
      vec3 bounced = mix(white,vec3(1.42,.91,.55),.12);
      float up = .76+.27*max(0.,N.y)+.11*abs(N.z);
      vec3 inside = albedo*(.28+roll*up)*bounced*(.93+wear);
      float wood = smoothstep(.047,.14,albedo.r-albedo.g)*(1.-smoothstep(.42,.65,albedo.r));
      float timber = noise(vec2((p.x+p.z)*52.,p.y*2.4)+1.75*noise(st*1.45));
      inside *= 1.+wood*(timber-.52)*.44;
      float hf = aboveFloor(p.y);
      float vert = 1.-smoothstep(.4,.6,abs(N.y));
      // Level-aware contact: the soft falloff toward the level's floor, plus a thin grounding shadow where a wall,
      // pier or kick meets the slab (vertical faces only), so bases sit on the floor instead of cutting into it.
      float hAa = max(fwidth(p.y), .002);
      inside *= (.63+.37*smoothstep(0.,.4,hf))*(1.-.34*vert*(1.-smoothstep(.005,.02+hAa,hf)));
      #ifdef ASTRA_PANELS
        // The station's cladding grid as enamelled panels: open reveals with an eased lip (lit on the upturned edge,
        // shaded under the panel above), a gentle bow and fine stipple per panel and a satin sheen from the lamps.
        vec2 along = vec2(-N.z,N.x);
        along /= max(length(along),1e-3);
        vec2 pg = vec2(dot(p.xz,along), hf)/panelSize;
        vec2 ps = (fract(pg+.5)-.5)*panelSize;
        vec2 pa = max(fwidth(pg)*panelSize, vec2(1e-4));
        vec2 pdm = abs(ps);
        vec2 cov = min(vec2(1.), .008/pa);
        vec2 reveal = (1.-smoothstep(.003-pa*.7, .003+pa*.7, pdm))*max(cov, vec2(.3));
        vec2 ease = smoothstep(vec2(.003), .0045+pa, pdm)*(1.-smoothstep(vec2(.007), .01+pa, pdm))*cov;
        float seam = max(reveal.x, reveal.y);
        vec2 inPanel = fract(pg)-.5;
        float bow = .025*(1.-4.*inPanel.x*inPanel.x)-.017;
        vec2 sq = vec2(dot(p.xz,along), p.y)*260.;
        float stipple = mix(hash(floor(sq)), .5, smoothstep(.4,1.2,length(fwidth(sq))));
        float panel = (.955+.07*hash(floor(pg)))*(1.+bow+.035*(stipple-.5))*(1.-.09*ease.y*sign(ps.y)+.04*ease.x)*(1.-.4*seam);
        inside *= mix(1., panel, vert);
        inside += white*.035*strip*vert*(1.-seam)*(1.-bandMetal);
      #endif
      #ifdef ASTRA_CENTRAL_PIER
        // Only the Central skirt box. A fluted bronze dado, a recessed jade inlay and a narrow brass return.
        vec4 bounds = bandBox[0];
        vec2 margin = min(p.xz-bounds.xy, bounds.zw-p.xz);
        float h = p.y-bandY[0].y;
        float face = vert*smoothstep(0.,.35,min(margin.x,margin.y))*smoothstep(-.46,-.41,h)*(1.-smoothstep(1.9,2.5,h));
        float u = dot(p.xz,vec2(-N.z,N.x));
        float reed = cos(u*157.08)*(1.-smoothstep(.008,.025,fwidth(u)));
        float dado = smoothstep(-hAa,hAa,h)-smoothstep(.38-hAa,.38+hAa,h);
        float inlay = smoothstep(.38-hAa,.38+hAa,h)-smoothstep(.46-hAa,.46+hAa,h);
        float rim = 1.-smoothstep(.009-hAa,.009+hAa,min(abs(h),abs(h-.46)));
        float key = .5+.5*dot(N.xz,vec2(.8,.6));
        float rollOff = smoothstep(.46,1.85,h)*(1.-.32*smoothstep(1.8,2.2,h));
        vec3 enamel = mix(vec3(.39,.50,.58),vec3(1.03,.94,.82),key);
        vec3 clad = inside*enamel*(.63+.39*rollOff);
        float burnish = exp(-8.*abs(dot(R.xz,vec2(.8,.6))-.25));
        float flutes = .68+.24*reed+.24*key+.36*burnish;
        clad = mix(clad, vec3(.235,.165,.095)*flutes*(.62+.38*smoothstep(.0,.09,h)), dado);
        clad = mix(clad, vec3(.012,.102,.096)*(.73+.55*key)+.035*burnish, inlay);
        clad = mix(clad, vec3(.76,.54,.25)*(.52+.48*key+.58*burnish), rim*min(1.,.018/hAa));
        inside = mix(inside,clad,face);
      #endif
      // Kick skirts: brushed satin alloy (grain along the wall) and a bright eased lip on the top edge.
      vec2 kAlong = vec2(-N.z,N.x);
      kAlong /= max(length(kAlong),1e-3);
      float kv = p.y*480.;
      float brush = mix(noise(vec2(dot(p.xz,kAlong)*1.5, kv)), .5, smoothstep(.6,2.,fwidth(kv)));
      inside = mix(inside, inside*(.84+.32*brush)+white*(.02+.12*strip+.1*f)*(.7+.6*lampPool), bandMetal);
      inside += white*bandLip*(.08+.16*f+.1*strip);
      #ifdef ASTRA_STAINLESS
        inside = satinSteel(albedo,p,N,R,f)*(.52+.48*smoothstep(.01,.32,hf));
      #else
      ${finish === "alloy" ? `
        float bar = pow(abs(cos(R.x*9.+R.z*5.+p.z*.11)),24.);
        inside = inside*(.6+.34*bar+.16*hash(vec2(floor(p.y*720.),floor(p.z))))+white*(.06+.24*strip+.21*f+.11*bar);` : ""}
      #endif
      c = mix(c, inside, indoor);
      #ifndef ASTRA_STAINLESS
      // Up-facing walking surfaces take the rally's paving; ceilings stay in shade.
      float ground = smoothstep(.82,.95,N.y);
      // Saturated ground (tactile paving, painted lines) keeps its colour.
      float hi = max(albedo.r,max(albedo.g,albedo.b));
      ground *= 1.-smoothstep(.35,.6,(hi-min(albedo.r,min(albedo.g,albedo.b)))/max(hi,.001));
      c = mix(c, pavement(albedo, indoor, V, lampPool), ground);
      c *= 1.-.35*smoothstep(-.8,-.95,N.y)*(1.-indoor);
      float soffit = smoothstep(-.82,-.95,N.y)*indoor;
      float tubeD = abs(mod(p.x,3.6)-1.8);
      float tube = (1.-smoothstep(.075,.075+1.5*fwidth(p.x),tubeD))*step(.06,fract(p.z/3.)+.0);
      #ifdef ASTRA_LAMPS
        // Real fixtures hang from this ceiling: no painted tubes, a warm glow around the lamps instead.
        tube = 0.;
        tubeD = 9.;
      #endif
      float louvre = smoothstep(.3,.55,abs(fract(p.x/.3)-.5)*2.);
      vec3 ceilCol = vec3(.082,.08,.077)*(.78+.34*louvre)*(.9+wear) + vec3(1.95,1.88,1.72)*tube
        + vec3(.16,.14,.11)*exp(-tubeD*2.6);
      #ifdef ASTRA_LAMPS
        ceilCol += vec3(.42,.36,.27)*lampPool;
      #endif
      c = mix(c, ceilCol, soffit);
      #endif
      // Baked light and occlusion stay: the bake modulates the rally light around its own mean.
      #ifdef ASTRA_LIGHTMAP
        float baked = dot(texture2D(lightMap, vLightUv).rgb, vec3(.2126,.7152,.0722))/max(lightRef,.02);
        c *= mix(1., clamp(.35+.65*baked, .35, 1.12), lightWeight);
      #endif
      #ifdef ASTRA_AOMAP
        c *= mix(1., texture2D(aoMap, vAoUv).r, aoMapIntensity);
      #endif
      #if defined(ASTRA_LAMPS) && !defined(ASTRA_HALL)
        // Cool reflected fill at the sides, with light concentrated on the
        // stair faces and landing behind the bank. Preserve the baked shadows.
        vec3 lobby = p-vec3(${central2XZ}.x,27.91,${central2XZ}.y);
        vec2 beam = (lobby.xz+vec2(0.,2.))*vec2(.27,.14);
        float bounce = exp(-dot(beam,beam));
        float level = smoothstep(-.16,0.,lobby.y)*(1.-smoothstep(2.9,3.4,lobby.y));
        c *= mix(vec3(1.),vec3(.88,.94,1.02)+.68*bounce,level*indoor*(1.-smoothstep(7.,12.,length(lobby.xz))));
      #endif
      #if defined(ASTRA_GATE_SHELL) || defined(ASTRA_GATE_TRIM)
        vec3 bank = p-vec3(${central2XZ}.x,27.92,${central2XZ}.y);
        if (abs(bank.x)<1.2 && abs(bank.z)<1.05 && abs(bank.y)<1.25) {
          #ifdef ASTRA_GATE_SHELL
            // The satin face rolls from a dark kick to a broad reflected diffuser.
            // Filter the horizontal brush across the pixel footprint on approach.
            float y = bank.y;
            float hair = noise(vec2(bank.z*2.5,y*172.))-.5;
            hair *= 1.-smoothstep(.55,1.65,fwidth(y)*172.);
            float lamp = exp(-abs(R.y+.22)*22.);
            float stile = exp(-abs(abs(R.x)-.68)*23.);
            float foot = smoothstep(.035,.26,y);
            vec3 silver = albedo*(vec3(.105,.11,.12)+.16*foot+.12*hair)
              + vec3(1.,.96,.90)*(.34*lamp+.12*stile+.14*f);
            c = mix(c,silver,.86)*(.52+.48*foot)*(1.-.19*smoothstep(.78,.91,y));
          #else
            // Cabinet spacing and depth from the existing silver-green kit.
            if (bank.y<.018 && N.y>.9) {
              float dx = abs(bank.x-.82*clamp(floor(bank.x/.82+.5),-1.,1.));
              float gap = length(max(vec2(dx,abs(bank.z))-vec2(.125,.64),0.));
              c *= (.98+.20*(noise(bank.xz*125.)-.5))*(1.-.58*exp(-gap*15.));
            } else if (lum<.055) {
              c = albedo*(.62+.36*max(N.y,0.)) + white*(.009+.065*f+.035*strip);
            }
          #endif
        }
      #endif
      #ifdef ASTRA_EMISSIVE
        // An atlas's own LEDs and indicators stay lit on top of the shaded surface.
        c += emissiveColor*texture2D(emissiveMap, vEmUv).rgb;
      #endif
      ${finish === "lit" ? "c = glow*texel.rgb*mix(2.2-.7*day, 2.02, indoor);" : ""}
      ${glass ? "c = mix(mix(albedo,fill,.12+strip*.29+f*.44), white*(.27+.36*f)+.16*albedo, indoor);" : ""}
      vec3 haze = mix(mix(vec3(.048,.084,.15),vec3(1.10,.77,.52),day), white*.26, indoor);
      c = mix(c, haze, mix(smoothstep(6.,79.,dist)*.91, smoothstep(5.,48.,dist)*.33, indoor));
      gl_FragColor = vec4(c, ${glass ? "(.21+f*.43)*opacity" : "texel.a*opacity"});
      #include <colorspace_fragment>
    }`;
}

const PROTOTYPE_HOOK = THREE.Material.prototype.onBeforeCompile;

/**
 * Pick the rally finish for an explorer material, or null to keep it. Kept: signs, labels and unlit art
 * (basic or toneMapped:false materials) and every material with its own shader hook (rider animation, cloth,
 * sign glow, route art) unless the station marked that hook as its old look (`markAstraShell` in scene-api).
 */
export function astraFinishFor(material: THREE.Material): AstraFinish | null {
  if (!(material instanceof THREE.MeshStandardMaterial) && !(material instanceof THREE.MeshLambertMaterial) &&
      !(material instanceof THREE.MeshPhongMaterial)) return null;
  if (material.toneMapped === false) return null;
  const mark = astraShellMark(material);
  if (!mark && material.onBeforeCompile !== PROTOTYPE_HOOK) return null;
  if (mark?.finish) return mark.finish;
  const name = material.name.toLowerCase();
  const emissive = "emissive" in material && material.emissive instanceof THREE.Color &&
    material.emissive.getHSL({ h: 0, s: 0, l: 0 }).l * ((material as THREE.MeshStandardMaterial).emissiveIntensity ?? 1) > 0.25;
  // Housings and fixtures named after their lamp are the dark case, not the light. An emissive-mapped material
  // (a palette atlas with LED texels) is a textured surface that keeps its emissive map, not a lamp.
  if (!material.emissiveMap && (emissive || (/\b(led|strip|lamp|light|lit|diffuser|emit)/.test(name) && !/housing|fixture|frame|case/.test(name)))) return "lit";
  if ((material.transparent && material.opacity < 0.6) || /glass|glaz|window/.test(name)) return "glass";
  const metal = material instanceof THREE.MeshStandardMaterial && material.metalness > 0.5;
  if (metal || /steel|rail|trim|alloy|metal|chrome|stainless|handrail|housing/.test(name)) return "alloy";
  return "paint";
}

/** Mean linear luminance of a texture's lit texels, read once on the CPU (null: not readable yet). */
const meanCache = new WeakMap<THREE.Texture, number>();
function litMean(texture: THREE.Texture): number | null {
  const cached = meanCache.get(texture);
  if (cached !== undefined) return cached;
  const image = texture.image as { width?: number; height?: number; data?: ArrayLike<number> } | null;
  if (!image || !image.width || !image.height || (texture as THREE.CompressedTexture).isCompressedTexture) return null;
  const srgb = texture.colorSpace === THREE.SRGBColorSpace;
  const linear = (byte: number) => srgb ? Math.pow(byte / 255, 2.2) : byte / 255;
  let pixels: ArrayLike<number>, stride = 4;
  try {
    if (image.data) {
      pixels = image.data;
      if (!(pixels instanceof Uint8Array || pixels instanceof Uint8ClampedArray)) return null;
      stride = Math.max(1, Math.round(pixels.length / (image.width * image.height)));
    } else {
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 64;
      const g = canvas.getContext("2d", { willReadFrequently: true })!;
      g.drawImage(image as CanvasImageSource, 0, 0, 64, 64);
      pixels = g.getImageData(0, 0, 64, 64).data;
    }
  } catch {
    return null;
  }
  const count = pixels.length / stride, step = Math.max(1, Math.floor(count / 4096));
  let sum = 0, n = 0;
  for (let i = 0; i < count; i += step) {
    const o = i * stride;
    const l = stride >= 3
      ? 0.2126 * linear(pixels[o]!) + 0.7152 * linear(pixels[o + 1]!) + 0.0722 * linear(pixels[o + 2]!)
      : linear(pixels[o]!);
    // Atlas padding is black; it is not part of any surface.
    if (l > 0.004) { sum += l; n++; }
  }
  const mean = n ? sum / n : 0.5;
  meanCache.set(texture, mean);
  return mean;
}

/** A texture's UV matrix, kept current like three does for its own materials. */
function uvTransform(texture: THREE.Texture) {
  return { get value() { if (texture.matrixAutoUpdate) texture.updateMatrix(); return texture.matrix; } };
}
const channelUv = (texture: THREE.Texture) => texture.channel === 1 ? "uv1" : "uv";

/** Shared per station: day/night, street height and levels. */
export interface AstraEnv {
  day: boolean;
  streetY: number;
  floors: number[];
}

function convert(material: THREE.Material, finish: AstraFinish, env: Record<string, THREE.IUniform>): THREE.ShaderMaterial {
  const m = material as THREE.MeshStandardMaterial;
  const glass = finish === "glass";
  const defines: Record<string, string | number> = {};
  if (/^gteki_(steel_brushed|stainless_polished|gate_body|gate_top)$/.test(m.name)) {
    defines.ASTRA_STAINLESS = 1;
  }
  if (m.map && m.name === "gteki_gate_body") defines.ASTRA_GATE_SHELL = 1;
  if (m.map && m.name === "gteki_gate_accent") defines.ASTRA_GATE_TRIM = 1;
  const uniforms: Record<string, THREE.IUniform> = {
    ...env,
    // The source's own colour object: tints the station animates (fades, highlights) carry over.
    base: { value: m.color },
    glow: { value: new THREE.Color(1, 1, 1) },
    opacity: { get value() { return m.opacity; } },
    alphaCut: { value: m.alphaTest || (m.transparent ? 0.01 : 0) },
  };
  const map = m.map ?? (finish === "lit" ? m.emissiveMap : null);
  if (map) {
    defines.ASTRA_MAP = 1;
    defines.ASTRA_MAP_UV = channelUv(map);
    uniforms.map = { value: map };
    uniforms.mapTransform = uvTransform(map);
  }
  if (finish === "lit") {
    // Lamps keep their hue at the rally's lamp level; a white panel with a coloured emissive glows in that colour.
    const glow = uniforms.glow!.value as THREE.Color;
    const emissive = "emissive" in m && m.emissive instanceof THREE.Color && m.emissive.getHex() !== 0 ? m.emissive : m.color;
    glow.copy(emissive).multiplyScalar(1 / Math.max(emissive.r, emissive.g, emissive.b, 1e-3));
  }
  if (!glass && finish !== "lit" && m.lightMap) {
    const lightMap = m.lightMap;
    defines.ASTRA_LIGHTMAP = 1;
    defines.ASTRA_LIGHTMAP_UV = channelUv(lightMap);
    uniforms.lightMap = { value: lightMap };
    uniforms.lightMapTransform = uvTransform(lightMap);
    uniforms.lightRef = { get value() { return litMean(lightMap) ?? 0.5; } };
    uniforms.lightWeight = { get value() { return m.lightMapIntensity > 0 ? 1 : 0; } };
  }
  if (!glass && finish !== "lit" && m.aoMap) {
    defines.ASTRA_AOMAP = 1;
    defines.ASTRA_AOMAP_UV = channelUv(m.aoMap);
    uniforms.aoMap = { value: m.aoMap };
    uniforms.aoMapTransform = uvTransform(m.aoMap);
    uniforms.aoMapIntensity = { get value() { return m.aoMapIntensity; } };
  }
  if (!glass && finish !== "lit" && m.emissiveMap) {
    const emissiveMap = m.emissiveMap, emissiveColor = new THREE.Color();
    defines.ASTRA_EMISSIVE = 1;
    defines.ASTRA_EMISSIVE_UV = channelUv(emissiveMap);
    uniforms.emissiveMap = { value: emissiveMap };
    uniforms.emissiveMapTransform = uvTransform(emissiveMap);
    uniforms.emissiveColor = { get value() { return emissiveColor.copy(m.emissive).multiplyScalar(m.emissiveIntensity ?? 1); } };
  }
  const hall = hallLights.get(m);
  if (hall) {
    defines.ASTRA_HALL = 1;
    Object.assign(uniforms, hall);
  }
  const mark = astraShellMark(m);
  if (mark?.lamps && finish !== "lit" && !glass) {
    defines.ASTRA_LAMPS = 1;
    uniforms.lampField = { value: mark.lamps.texture };
    uniforms.lampBase = { value: mark.lamps.base };
    uniforms.lampScale = { value: mark.lamps.scale };
  }
  if (mark?.panels && finish === "paint") {
    defines.ASTRA_PANELS = 1;
    uniforms.panelSize = { value: new THREE.Vector2(...mark.panels) };
  }
  const bands = mark?.bands?.slice(0, 2) ?? [];
  if (bands.length) {
    defines.ASTRA_BANDS = bands.length;
    if (m.userData.astraCentralPier) defines.ASTRA_CENTRAL_PIER = 1;
    uniforms.bandColor = { value: bands.map((b) => new THREE.Color(b.color)) };
    uniforms.bandY = { value: bands.map((b) => new THREE.Vector2(...b.y)) };
    uniforms.bandBox = { value: bands.map((b) => new THREE.Vector4(...b.box)) };
  }
  if (Object.values(defines).includes("uv1")) defines.ASTRA_UV1 = 1;
  const shader = new THREE.ShaderMaterial({
    name: `astra-${finish}:${m.name}`,
    defines,
    vertexShader,
    fragmentShader: fragmentShader(finish),
    uniforms,
    vertexColors: m.vertexColors,
    transparent: glass || m.transparent,
    depthWrite: glass ? false : m.depthWrite,
    side: glass ? THREE.DoubleSide : m.side,
    polygonOffset: m.polygonOffset,
    polygonOffsetFactor: m.polygonOffsetFactor,
    polygonOffsetUnits: m.polygonOffsetUnits,
  });
  if (m.clippingPlanes?.length) {
    shader.clipping = true;
    shader.clippingPlanes = m.clippingPlanes;
    shader.clipIntersection = m.clipIntersection;
    shader.clipShadows = m.clipShadows;
  }
  shader.userData = { astraSource: m };
  // The explorer finds the opening-shot near clip on the active material; keep the source's Plane object so
  // collectOpeningClips moves the very plane this twin (and the restored original) clips against.
  const openingNearClip = m.userData?.openingNearClip as THREE.Plane | undefined;
  if (openingNearClip) shader.userData.openingNearClip = openingNearClip;
  return shader;
}

/**
 * The skin of one station load. Each pass swaps the eligible materials of newly arrived meshes for their
 * rally-shaded twins (one twin per source material for the whole load); `restore` puts every original back.
 */
export class AstraSkin {
  private readonly env: Record<string, THREE.IUniform>;
  private readonly twins = new Map<THREE.Material, THREE.ShaderMaterial | null>();
  private readonly swapped = new Map<THREE.Mesh, THREE.Material | THREE.Material[]>();
  private readonly extras: Array<() => void> = [];

  constructor(env: AstraEnv) {
    const floors = new Array<number>(FLOOR_SLOTS).fill(-1e4);
    env.floors.slice(-FLOOR_SLOTS).forEach((y, i) => { floors[i] = y; });
    this.env = { day: { value: env.day ? 1 : 0 }, streetY: { value: env.streetY }, floors: { value: floors } };
  }

  get day(): boolean {
    return this.env.day!.value === 1;
  }

  /** Swap the materials of meshes under `root` that are not skinned yet; returns how many meshes changed. */
  apply(root: THREE.Object3D): number {
    let changed = 0;
    root.traverse((object) => {
      if (!(object instanceof THREE.Mesh) || object instanceof THREE.SkinnedMesh) return;
      if (object.userData.astraSkin === false || object.geometry.morphAttributes.position) return;
      const current = object.material;
      let swap = false;
      const next = ([current].flat() as THREE.Material[]).map((m) => {
        if (!this.twins.has(m)) {
          const finish = astraFinishFor(m);
          this.twins.set(m, finish ? convert(m, finish, this.env) : null);
        }
        const twin = this.twins.get(m);
        if (twin && m.name.startsWith("mat.floor") && !twin.defines.ASTRA_B1_FLOOR) {
          for (let owner: THREE.Object3D | null = object; owner; owner = owner.parent) {
            const b1 = owner.userData.astraB1;
            if (b1) {
              twin.defines.ASTRA_B1_FLOOR = b1.floorY.toFixed(3);
              break;
            }
          }
        }
        if (twin) swap = true;
        return twin ?? m;
      });
      if (!swap) return;
      this.swapped.set(object, current);
      object.material = Array.isArray(current) ? next : next[0]!;
      changed++;
    });
    return changed;
  }

  /**
   * The explorer's street backdrop in the rally's sky and paving: the station's own palette on the sky dome
   * and the rally's outdoor stone on the walking plane (its fade still drives the opacity).
   */
  applyStreet(group: THREE.Object3D, keepSky = false): void {
    const sky = group.children.find((o): o is THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial> =>
      o instanceof THREE.Mesh && o.material instanceof THREE.ShaderMaterial && "uZenith" in o.material.uniforms);
    if (sky && !keepSky) {
      const { uZenith, uHorizon } = sky.material.uniforms as Record<string, THREE.IUniform<THREE.Color>>;
      const saved = [uZenith!.value.clone(), uHorizon!.value.clone()];
      uZenith!.value.set(this.day ? 0xffce95 : 0x192947);
      uHorizon!.value.set(this.day ? 0xffddb0 : 0x30455f);
      this.extras.push(() => { uZenith!.value.copy(saved[0]!); uHorizon!.value.copy(saved[1]!); });
    }
    const ground = group.getObjectByName("street-backdrop-ground");
    if (ground instanceof THREE.Mesh && !(ground.material instanceof THREE.ShaderMaterial)) {
      const original = ground.material as THREE.MeshBasicMaterial;
      // The plane's canvas tiles give way to the rally's granite grid (pavement() on up-facing ground).
      const stone = new THREE.MeshStandardMaterial({ color: 0x8a8a8a, transparent: true, depthWrite: true, name: "street-backdrop-ground" });
      Object.defineProperty(stone, "opacity", { get: () => original.opacity, set: () => {} });
      const twin = convert(stone, "paint", this.env);
      ground.material = twin;
      this.extras.push(() => { ground.material = original; twin.dispose(); });
    }
  }

  restore(): void {
    for (const [mesh, material] of this.swapped) mesh.material = material;
    this.swapped.clear();
    for (const twin of this.twins.values()) twin?.dispose();
    this.twins.clear();
    for (const undo of this.extras.splice(0)) undo();
  }
}

const toned = new WeakSet<THREE.Material>();

/**
 * The film renders into a target, where three.js skips tone mapping, so lit materials the skin keeps
 * (the cat, riders, late props) would clip to white. Give each a soft shoulder in its own shader.
 */
export function toneKeptMaterials(scene: THREE.Object3D, lowTier = false): void {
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
        // Shinjuku preview's b1-lightmap.ts keeps its live Cycles atlas and its own bump,
        // lighting and contact shading. Apply the sheen after the bake, before tone mapping.
        const hall = hallLights.get(m);
        if (hall && shader.fragmentShader.includes("varying vec3 vB1Point;")) {
          Object.assign(shader.uniforms, hall);
          shader.fragmentShader = shader.fragmentShader
            .replace("void main() {", `${noise}\n${hallGLSL}\nvoid main() {`)
            .replace("#include <opaque_fragment>", `
              vec3 baked = max(outgoingLight,vec3(0.));
              // Without the desktop mirror, light the tile itself alongside the already shaded bake.
              vec3 stone = ${lowTier ? "mix(baked,diffuseColor.rgb,.55)" : "baked*.46/(.7+dot(baked,vec3(.3,.6,.1)))"};
              vec2 b1 = vB1Point.xz;
              float fleck = noise(b1*3.)*.3+noise(b1*19.)*.24+noise(b1*84.)*.46;
              outgoingLight = hallStone(vB1Point,stone,baked,fleck,0.,0.);
              #include <opaque_fragment>`);
        }
        shader.fragmentShader = shader.fragmentShader.replace("#include <tonemapping_fragment>",
          "vec3 tx = max(gl_FragColor.rgb*.8, vec3(0.));\n" +
          "gl_FragColor.rgb = clamp(tx*(2.51*tx+.03)/(tx*(2.43*tx+.59)+.14), 0., 1.);");
      };
      m.customProgramCacheKey = () => key() + (hallLights.has(m) ? `|astra-hall-${lowTier}` : "") + "|astra-tone";
      m.needsUpdate = true;
    }
  });
}

/**
 * The rally's film pass (occlusion, bloom, vignette and tone curve; apps/web/src/yamanote/grade.ts) for the
 * explorer camera, in the station's own grade (Shinjuku's rainy night, Ikebukuro's sunset). Null where the rally
 * runs without it: phones (the low tier) and GPUs that cannot render to a float target.
 *
 * One change from the rally's pass: its six occlusion and bloom taps sit at fixed screen offsets, which the
 * rally's distant views hide but the explorer's close follow camera shows as displaced copies of the cat and of
 * column bases. Here each pixel turns and scales its taps by interleaved gradient noise, so they smear into grain.
 */
export function createAstraFilm(renderer: THREE.WebGLRenderer, camera: THREE.PerspectiveCamera, day: boolean, lowTier: boolean) {
  if (lowTier || !renderer.extensions.has("EXT_color_buffer_float")) return null;
  const depth = new THREE.DepthTexture(1, 1, THREE.UnsignedIntType);
  const view = new THREE.WebGLRenderTarget(1, 1, { depthTexture: depth, type: THREE.HalfFloatType, samples: 2 });
  const pixel = new THREE.Vector2();
  const lens = new THREE.Vector4(), plane = new THREE.Vector4();
  const quad = new FullScreenQuad(new THREE.ShaderMaterial({
    uniforms: {
      frame: { value: view.texture },
      depth: { value: depth },
      pixel: { value: pixel },
      eyeToWorld: { value: camera.matrixWorld },
      lens: { value: lens }, plane: { value: plane },
      near: { get value() { return camera.near; } },
      far: { get value() { return camera.far; } },
    },
    vertexShader: /* glsl */ `varying vec2 v;
      void main(){v=uv;gl_Position=vec4(position.xy,0.,1.);}`,
    fragmentShader: /* glsl */ `
      varying vec2 v;
      uniform sampler2D frame, depth;
      uniform float near, far;
      uniform vec2 pixel;
      uniform vec4 lens, plane;
      uniform mat4 eyeToWorld;
      float metres(vec2 uv){
        float d=texture2D(depth,uv).r;
        return near*far/(far-d*(far-near));
      }
      ${day ? `
      ${astraNoiseGLSL}
      // Ikebukuro's flat B1 datum only. Trace in the current frame's depth
      // buffer: no second camera, no rear views of hidden people or shops.
      ${centralHall}
      vec3 polished(vec3 base, float z, float jitter){
        vec3 ray=vec3((2.*v-1.+lens.zw)/lens.xy,-1.);
        vec3 origin=z*ray;
        float h=dot(origin,plane.xyz)+plane.w;
        if (plane.w<.18 || plane.w>2.95 || z>18. || abs(h)>.012) return base;
        vec2 stone=(eyeToWorld*vec4(origin,1.)).xz;
        float honed=centralHallWeight(stone-${central2XZ});
        float rake=clamp(1.-plane.w/length(origin),0.,1.);
        float footprint=z*pixel.y*2./lens.y/max(1.-rake,.08);
        float grain=(noise(stone*96.)-.5)*(1.-smoothstep(.006,.022,footprint));
        base*=1.+honed*(.10+.30*grain);
        vec3 dir=reflect(ray,plane.xyz);
        // Quadratic travel samples favour the feet. Do not carry a
        // foreground silhouette across a gap or clamp at the screen edge.
        float travel=0.;
        for(int i=0;i<14;i++){
          float k=float(i)+.63+.47*jitter;
          float nextZ=(.034*k*k+.076*k)*min(1.,.23*z);
          vec3 sampleP=origin+dir*nextZ;
          if(sampleP.z>-.01) break;
          vec2 uv=.5+.5*(lens.xy*sampleP.xy/-sampleP.z-lens.zw);
          if(any(lessThan(uv,vec2(.002))) || any(greaterThan(uv,vec2(.998)))) break;
          float gap=-sampleP.z-metres(uv);
          if (gap>0.) {
            // The first sample behind a wall can be a metre too deep. Resolve
            // its edge before taking colour or each step prints a horizontal band.
            float lo=travel, hi=nextZ;
            for(int j=0;j<3;j++){
              float mid=.5*(lo+hi);
              vec3 q=origin+dir*mid;
              vec2 at=.5+.5*(lens.xy*q.xy/-q.z-lens.zw);
              float test=-q.z-metres(at);
              if(test>0.){ hi=mid; gap=test; uv=at; }
              else lo=mid;
            }
            float fit=1.-smoothstep(.035+(hi-lo)*abs(dir.z),.19+(hi-lo)*abs(dir.z),gap);
            vec2 margin=min(uv,1.-uv);
            float edge=smoothstep(.0,.065,min(margin.x,margin.y));
            vec2 smear=vec2(.0019,.005)*(.45+min(hi,2.));
            smear*=1.+2.8*honed;
            uv.y+=(jitter-.5)*smear.y;
            vec3 colour=texture2D(frame,uv).rgb*.5+
              .25*(texture2D(frame,uv+smear).rgb+texture2D(frame,uv-smear).rgb);
            float gloss=(.18+.26*rake*rake)*fit*edge*(1.-smoothstep(10.,18.,z));
            gloss*=1.-smoothstep(4.,7.3,hi/min(1.,.23*z));
            float light=dot(colour,vec3(.2126,.7152,.0722));
            colour=mix(colour,vec3(light),.52*honed);
            gloss*=1.-honed*(.82-.19*smoothstep(.42,1.1,light));
            return mix(base,min(colour,vec3(.95)),gloss);
          }
          travel=nextZ;
        }
        return base;
      }` : ""}
      void main(){
        vec3 c=texture2D(frame,v).rgb;
        float here=metres(v);
        float rad=clamp(.23/(here*pixel.y),3.,45.);
        float ao=0.;
        vec3 bloom=vec3(0.);
        float jitter=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
        ${day ? "c=polished(c,here,jitter);" : ""}
        float turn=jitter*1.0472;
        vec2 rotation=vec2(cos(turn),sin(turn));
        float spread=.7+.6*jitter;
        for(int i=0;i<6;i++){
          vec2 p=rotation*pixel;
          float r=rad*spread*(.14+.152*float(i));
          float a=here-metres(v+p*r),b=here-metres(v-p*r);
          float slope=here*r*pixel.y;
          float concave=smoothstep(.004+slope*.3,.025+slope*2.,a+b);
          ao+=concave*(1.-smoothstep(.1,.6,max(abs(a),abs(b))));
          vec2 offset=p*spread*(2.8+float(i)*3.);
          bloom+=max(vec3(0.),texture2D(frame,v+offset).rgb-.73);
          bloom+=max(vec3(0.),texture2D(frame,v-offset).rgb-.73);
          rotation=mat2(.866,.5,-.5,.866)*rotation;
        }
        c*=1.-ao*.094;
        c+=bloom*.027;
        c*=mix(1.045,.89,smoothstep(.28,.68,length(v-.5)));
        c=pow(max(c,vec3(0.)),vec3(1.103))*${day ? "vec3(1.13,1.043,.98)" : "vec3(.96,1.027,1.085)"};
        c=c*(1.+c*.19)/(.93+c*.37);
        gl_FragColor=vec4(c,1.);
        #include <colorspace_fragment>
      }`,
    depthTest: false,
    depthWrite: false,
  }));
  return (scene: THREE.Scene, polishY?: number) => {
    const { width, height } = renderer.domElement;
    view.setSize(width, height);
    pixel.set(1 / width, 1 / height);
    renderer.setRenderTarget(view);
    renderer.render(scene, camera);
    if (day) {
      const p = camera.projectionMatrix.elements, w = camera.matrixWorld.elements;
      lens.set(p[0], p[5], p[8], p[9]);
      plane.set(w[1], w[5], w[9], polishY === undefined ? 0 : w[13] - polishY);
    }
    renderer.setRenderTarget(null);
    quad.render(renderer);
  };
}
