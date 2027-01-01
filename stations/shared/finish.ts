// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
/** Procedural world-scale finishes, shared by Grand Shinjuku and the train bodies. */
import * as THREE from "three";

const NOISE = /* glsl */ `
float h21(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+1.),f.x),f.y);}
float seam(vec2 g,float w){vec2 d=(.5-abs(fract(g)-.5));vec2 px=max(fwidth(g),vec2(.0004));vec2 e=smoothstep(vec2(w),vec2(w)+px*1.5,d);return 1.-min(e.x,e.y)*1.;}
`;
/** Each finish edits `c` (albedo), `r` (roughness) and `e` (emission) from plan metres `p`. */
const FINISH = {
  plain: `float m=vn(p*2.3)*.06+vn(p*17.)*.05;c*=.95+m;r+=m*.4;`,
  metal: `float b=vn(vec2(p.x*2.,p.y*160.));c*=.9+.13*b;r=clamp(r+.16*(b-.5),.08,1.);`,
  tile: `vec2 g=p/.6;float s=seam(g,.008);float t=h21(floor(g));float sp=h21(floor(p*210.));c*=.9+.1*t+.08*(sp-.5)+.07*(vn(p*1.3)-.5);c*=1.-.42*s;r+=.06*(t-.5)+.35*s+.05*vn(p*.7);`,
  marble: `vec2 g=p/.9;float s=seam(g,.004);vec2 q=p*.8+h21(floor(g))*7.;float v=abs(vn(vec2(q.x*.7+q.y*.5,q.y*2.3-q.x)+vn(q*2.6)*.9)-.5);c*=.94+.08*h21(floor(g));c*=.95+.07*vn(q*3.);c=mix(c*.84,c,smoothstep(.0,.045,v));c*=1.-.28*s;r+=.25*s;`,
  granite: `vec2 g=p/vec2(.9,.45);float s=seam(g,.007);float sp=h21(floor(p*160.));c*=.78+.34*sp;c*=.9+.16*h21(floor(g));c*=1.-.4*s;r+=.12*sp;`,
  ballast: `float a=vn(p*22.),b=h21(floor(p*38.));c*=.5+.55*a+.28*b;c*=.85+.3*vn(p*.9);r+=.08;`,
  asphalt: `float sp=h21(floor(p*95.));float w=vn(p*.35);c*=.62+.5*sp;c*=.8+.32*w;r-=.18*smoothstep(.55,.75,w);`,
  wood: `vec2 g=p/vec2(.12,1.4);g.y+=floor(g.x)*.37;float s=seam(g,.012);float gr=vn(vec2(p.x*46.,p.y*2.1)+vn(p*2.)*3.);c*=.72+.34*gr+.2*(h21(floor(g))-.5);c*=1.-.35*s;r+=.1*gr;`,
  carpet: `float w=h21(floor(p*260.));float k=smoothstep(.45,.5,abs(fract((p.x+p.y)*.42)-.5))+smoothstep(.45,.5,abs(fract((p.x-p.y)*.42)-.5));c*=.8+.3*w;c*=1.+.22*k;`,
  panel: `vec2 g=p/vec2(1.2,.8);float s=seam(g,.006);c*=.95+.07*h21(floor(g));c*=1.-.45*s;r+=.08*(h21(floor(g)+3.)-.5);`,
  whitetile: `vec2 g=p/vec2(.2,.1);g.x+=.5*mod(floor(g.y),2.);float s=seam(g,.03);c*=.93+.1*h21(floor(g));c*=1.-.3*s;r+=.5*s;`,
  brick: `vec2 g=p/vec2(.23,.075);g.x+=.5*mod(floor(g.y),2.);float s=seam(g,.05);c*=.74+.42*h21(floor(g));c=mix(c,vec3(.56,.5,.44),s*.7);r+=.05;`,
  ceiling: `vec2 g=p/vec2(1.2,.6);float s=seam(g,.01);c*=1.-.32*s;c*=.96+.05*h21(floor(g));`,
  louver: `float b=smoothstep(.22,.3,abs(fract(p.x/.15)-.5));c*=mix(.2,1.,b);`,
  grass: `float n=vn(p*34.)*.6+vn(p*3.)*.5;c*=.55+.75*n;`,
  /** Ceiling with its own light field, for imported halls that have no luminaires. */
  lumen: `vec2 g=p/vec2(3.6,2.4);vec2 q=abs(fract(g)-.5)*vec2(3.6,2.4);float s=seam(p/.6,.01);c*=1.-.25*s;float k=(1.-smoothstep(.1,.14,q.y))*(1.-smoothstep(1.05,1.1,q.x));e+=k*vec3(1.,.94,.84)*3.2;`,
} as const;
export type Finish = keyof typeof FINISH;

const cache = new Map<string, THREE.MeshStandardMaterial>();
/** Tilt of the plan the seams follow, so station floors line up with the tracks. */
export function material(finish: Finish, o: { rough?: number; metal?: number; angle?: number; local?: boolean; emit?: number; side?: THREE.Side } = {}): THREE.MeshStandardMaterial {
  const key = finish + JSON.stringify(o), hit = cache.get(key);
  if (hit) return hit;
  const m = new THREE.MeshStandardMaterial({ roughness: o.rough ?? 0.7, metalness: o.metal ?? 0, side: o.side ?? THREE.FrontSide });
  if (o.emit) { m.emissive.set(0xffffff); m.emissiveIntensity = o.emit; }
  m.customProgramCacheKey = () => key;
  const cs = Math.cos(o.angle ?? 0).toFixed(6), sn = Math.sin(o.angle ?? 0).toFixed(6);
  m.onBeforeCompile = s => {
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 gW;varying vec3 gN;")
      .replace("#include <project_vertex>", `#include <project_vertex>
      {vec4 q=vec4(transformed,1.);vec3 n=objectNormal;
      #ifdef USE_INSTANCING
      q=instanceMatrix*q;n=mat3(instanceMatrix)*n;
      #endif
      ${o.local ? "gW=q.xyz;gN=normalize(n);" : "gW=(modelMatrix*q).xyz;gN=normalize(mat3(modelMatrix)*n);"}}`);
    s.fragmentShader = s.fragmentShader.replace("#include <common>", `#include <common>\nvarying vec3 gW;varying vec3 gN;${NOISE}
      void finish(inout vec3 c,inout float r,inout vec3 e){vec3 n=abs(gN);vec2 h=vec2(gW.x*${cs}-gW.z*${sn},gW.x*${sn}+gW.z*${cs});
      vec2 t=normalize(vec2(-gN.z,gN.x)+1e-5);vec2 p=n.y>.6?h:vec2(dot(gW.xz,t),gW.y);{${FINISH[finish]}}}`)
      .replace("#include <color_fragment>", "#include <color_fragment>\nfloat gR=0.;vec3 gE=vec3(0.);finish(diffuseColor.rgb,gR,gE);")
      .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nroughnessFactor=clamp(roughnessFactor+gR,.05,1.);")
      .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>\n${o.emit ? "totalEmissiveRadiance*=diffuseColor.rgb;" : ""}totalEmissiveRadiance+=gE;`);
  };
  cache.set(key, m);
  return m;
}
