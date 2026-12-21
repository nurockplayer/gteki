// Ikebukuro East five-way crossing 東口五差路 (2026-12-21 JST): the west end of the dressed 60-dori block read as
// carriageway, with a zebra between flush kerbs, up to the shop returns where the shopping street starts. Illustrative
// markings after Sunshine City's access photo, not a survey, and no signal state. Look only: no geometry or collider.
import type * as THREE from "three";

/**
 * Statement block for a fragment shader with `world`, `V`, `fres`, `dist`, `c`, `hash`, `noise` and `duskLight` in
 * scope. It blends the crossing into `c` and leaves its cover in `fiveway` (0 outside); other names stay in the braces.
 *
 * Plan frame of the block (sunshine.ts buildStreetDressing): `u` along 60-dori, `v` across, in metres. Asphalt from
 * the slab end (u -44) to the far kerb (-17.4), where the block's own slabs carry on. 28 bars, 0.4 m on and off like
 * ZEBRA_BAR, over u -40.8 … -18.8 and v -7.5 … 3. Kerbs and gutters mirror about u -29.85. The road base is asphalt()'s
 * in world space, so the slab edge meets the lower context road in one colour. Every derivative is taken before the
 * branch; bars, kerbs and joints are box filtered and settle on their mean cover with distance.
 */
export const fivewayGLSL = /* glsl */ `
        float fiveway = 0.;
        {
          vec2 p = world.xz, q = p-vec2(260.,16.6);
          float u = q.x*.94089-q.y*.33872, v = q.x*.33872+q.y*.94089;
          float wu = clamp(fwidth(u),.004,8.), wv = clamp(fwidth(v),.004,8.);
          float px = length(fwidth(p));
          fiveway = clamp((-17.4-u)/wu+.5,0.,1.)*step(-44.6,u)*step(abs(v),10.9);
          if (fiveway > 0.) {
            // asphalt()'s base.
            float chips = mix(hash(floor(p*128.)),.5,smoothstep(.004,.022,px));
            float grain = .06*noise(p*1.6)+.12*noise(p*13.);
            vec3 albedo = vec3(.098,.124,.150)*(.80+grain+.34*chips-.22*smoothstep(.93,1.,chips));
            float speck = mix(noise(p*46.),.5,smoothstep(.006,.022,px));
            // Concrete gutter with a 24 mm slot, then a flush granite kerb, on both sides of the road.
            float m = abs(u+29.85);
            float gutter = clamp((.15+.5*wu-abs(m-12.10))/wu,0.,min(1.,.30/wu));
            float slot = clamp((.012+.5*wu-abs(m-12.17))/wu,0.,min(1.,.024/wu));
            float kerb = clamp((.10+.5*wu-abs(m-12.35))/wu,0.,min(1.,.20/wu));
            float joint = clamp((.004+.5*wv-abs(fract(v+.5)-.5))/wv,0.,min(1.,.008/wv));
            float stone = (.80+.12*hash(vec2(floor(v),step(-29.85,u)))+.16*speck)*(1.-.45*joint);
            albedo = mix(albedo,vec3(.27,.30,.32)*stone,gutter);
            albedo = mix(albedo,vec3(.030,.034,.038),slot);
            albedo = mix(albedo,vec3(.42,.46,.47)*stone,kerb);
            // Bars: the exact mean of the paint under the pixel, clamped to the run so both ends stay clean.
            vec2 e = clamp(u+40.8+vec2(.5,-.5)*wu,0.,22.);
            vec2 f = floor(e/.8)*.4+min(mod(e,.8),vec2(.4));
            float bars = clamp((f.x-f.y)/wu,0.,1.)*clamp((5.25-abs(v+2.25))/wv+.5,0.,1.);
            // Traffic runs along v: faint worn tracks, and flaking that only resolves close up.
            float track = noise(vec2(u*.9+7.,v*.07));
            float flake = smoothstep(.64,.84,.55*noise(p*21.)+.45*noise(p*67.)+.16*track);
            flake = mix(flake,.10,smoothstep(.010,.040,px));
            vec3 paint = vec3(.66,.74,.74)*(.84+.10*noise(p*1.3)+.10*speck-.16*track);
            albedo = mix(albedo,paint,bars*(1.-.70*flake));
            vec3 lit = duskLight(albedo,vec3(0.,1.,0.));
            lit += vec3(.80,.79,.78)*fres*.05*(1.-smoothstep(40.,160.,dist));
            c = mix(c,lit,fiveway);
          }
        }`;

/**
 * Draw the crossing on the block's slab material, whose slabs lie over the context road there. `dusk` is the street
 * shaders' duskGLSL. The crossing takes their haze in place of the scene fog, as the asphalt around it does; the rest
 * of the paving is unchanged. Returns the undo.
 */
export function paintFiveway(material: THREE.MeshBasicMaterial, dusk: string): () => void {
  const { onBeforeCompile, customProgramCacheKey } = material;
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vFiveway;")
      .replace("#include <project_vertex>", "#include <project_vertex>\nvFiveway = (modelMatrix*vec4(transformed,1.)).xyz;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\nvarying vec3 vFiveway;\n${dusk}`)
      .replace("#include <fog_fragment>", /* glsl */ `#include <fog_fragment>
        vec3 world = vFiveway, c = outgoingLight;
        float dist = distance(world, cameraPosition);
        vec3 V = normalize(cameraPosition-world);
        float fres = pow(1.-abs(V.y),3.);
        ${fivewayGLSL}
        if (fiveway > 0.) gl_FragColor.rgb = linearToOutputTexel(vec4(duskHaze(c, dist),1.)).rgb;
        vec2 d = world.xz - vec2(489.5,-59.5);
        float a = abs(dot(d, vec2(.9486833,-.3162278)));
        float o = abs(dot(d, vec2(.3162278,.9486833)));
        float w = clamp(fwidth(a),.004,1.);
        if (world.x > 282.) {
          // The last 22 m lie under the deck. Its road runs across the
          // walk, between flush gutters. No zebra or signal phase is inferred.
          if (a < 16. && o < 45.1) {
            float shade = 1.-smoothstep(8.5,16.,a);
            float road = 1.-smoothstep(7.65-w,7.65+w,a);
            float channel = 1.-smoothstep(.09,.09+w,abs(a-7.79));
            float line = 1.-smoothstep(.055,.055+w,abs(a-7.19));
            float patina = .07*noise(world.xz*6.)+.05*noise(world.xz*31.);
            float lamp = (1.-smoothstep(.5,3.8,abs(mod(o+4.5,9.)-4.5)))*(1.-smoothstep(.3,3.6,abs(a-5.)));
            vec3 tar = vec3(.23,.24,.25) + patina + vec3(.09,.069,.045)*lamp + .29*line;
            gl_FragColor.rgb = mix(gl_FragColor.rgb*(1.-.33*shade),tar,road);
            gl_FragColor.rgb *= 1.-.36*channel;
          } else if (world.x < 470.) {
            vec2 axis = world.x < 351. ? vec2(.96,-.28) : normalize(vec2(119.,-42.));
            vec2 rel = world.xz - (world.x < 351. ? vec2(280.,9.7) : vec2(351.,-11.));
            float across = abs(dot(rel,vec2(-axis.y,axis.x)));
            float along = dot(rel,axis);
            float pole = length(vec2(mod(along-2.5,19.)-9.5,across-6.13));
            float edge = smoothstep(4.5,9.,across);
            gl_FragColor.rgb *= 1.-.25*edge-.28*(1.-smoothstep(.06,.74,pole));
          }
        }`);
  };
  material.customProgramCacheKey = () => "astra-ikb-fiveway-sun60";
  material.needsUpdate = true;
  return () => {
    material.onBeforeCompile = onBeforeCompile;
    material.customProgramCacheKey = customProgramCacheKey;
    material.needsUpdate = true;
  };
}
