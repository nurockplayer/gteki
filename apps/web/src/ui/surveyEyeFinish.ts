// Survey inspection only. The panels, light strips and finishes interpret the measured
// surfaces. No inserted shop, sign, door opening, wall or occupiable space.
import * as THREE from "three";
import type { surveyEyeOcclusion } from "./surveyEyeOcclusion.ts";
import { REVEAL_GLSL } from "./surveyEyeReveal.ts";

const vert = /* glsl */ `
  varying vec3 W;
#ifdef REVEAL
  attribute vec4 aPanel, aAxis, aSeg0, aSeg1, aSeg2, aSeg3, aSeg4, aSeg5;
  varying vec4 vPanel, vAxis, vSeg0, vSeg1, vSeg2, vSeg3, vSeg4, vSeg5;
#endif
  void main() {
    vec4 p = modelMatrix * vec4(position, 1.);
    W = p.xyz;
#ifdef REVEAL
    vPanel = aPanel; vSeg0 = aSeg0; vSeg1 = aSeg1; vSeg2 = aSeg2; vSeg3 = aSeg3; vSeg4 = aSeg4; vSeg5 = aSeg5;
    vAxis = vec4(normalize(mat3(modelMatrix) * aAxis.xyz + 1e-9), aAxis.w);
#endif
    gl_Position = projectionMatrix * viewMatrix * p;
  }
`;
const frag = /* glsl */ `
  varying vec3 W;
  uniform int kind;
  uniform float datum;
  uniform vec2 axis;
  uniform sampler2D surveyOcc;
  uniform vec4 surveyOccFrame;
  uniform vec3 tint;
  float grain(vec2 p) {
    vec3 q = fract(vec3(p.xyx) * vec3(.1031,.1030,.0973));
    q += dot(q,q.yzx+33.33);
    return fract((q.x+q.y)*q.z);
  }
  float band(float u, float halfWidth, float pixel) {
    return 1. - smoothstep(max(0.,halfWidth - pixel*.58),halfWidth + pixel*.58, abs(u));
  }
  float rule(float u, float stepM, float line) {
    float px = max(fwidth(u),.00015);
    return band(mod(u+.5*stepM,stepM)-.5*stepM,line,px) * min(1.,line*1.65/px);
  }
  float lamp(vec2 s, float blur) {
    vec2 p = abs(mod(s+vec2(1.72,1.50),vec2(3.44,3.0))-vec2(1.72,1.50));
    vec2 aa = min(vec2(.4),fwidth(s)*.55 + blur);
    return band(p.x,.133,aa.x)*band(p.y,1.21,aa.y)*min(1.,.19/max(aa.x,.001));
  }
  ${REVEAL_GLSL}
  void main(){
    vec3 N = normalize(cross(dFdx(W),dFdy(W)));
    vec3 V = cameraPosition-W;
    float d = length(V);
    V /= max(.01,d);
    vec3 R = reflect(-V,N);
    float rim = pow(1.-clamp(dot(N,V),0.,1.),3.);
    float h = W.y-datum;
    float wallU = abs(N.x) > abs(N.z) ? W.z : W.x;
    mat2 plan = mat2(axis.y,axis.x,-axis.x,axis.y);
    vec2 p = plan*W.xz;
    float n = grain(gl_FragCoord.xy)-.5;
    vec2 px = fwidth(p);
    float wash = .91+.082*cos(p.x*1.826)+.036*cos(p.y*2.094);
    vec3 lampTone = vec3(1.,.978,.945);
    vec3 c;
    if (kind==6) {
      // PLATEAU ClosureSurface is a survey limit, never a door or a physical wall.
      // A fine field of blue stipples fades toward the perimeter of this model.
      vec2 q = vec2(wallU, W.y);
      float grid = rule(q.x,1.,.002) + rule(q.y,1.,.002);
      float hatch = rule(q.x + q.y,.12,.003);
      float dotMask = rule(q.x,.25,.011)*rule(q.y,.25,.011);
      c = vec3(.033,.080,.105)*(.6 + .42*max(0.,1.-abs(h-1.3)*.55));
      c += vec3(.2,.42,.5)*(.14*grid+.095*hatch+.38*dotMask);
      c += .14*vec3(.22,.55,.67)*band(h-1.36,.014,.002);
      c *= .48+.52*smoothstep(0.,.6,h);
    } else if (kind==0) {
      vec2 tile = floor(p/.60);
      float fine = 1.-smoothstep(.002,.03,max(px.x,px.y));
      float mineral = grain(floor(p*234.))-.5;
      vec3 stone=mix(vec3(.30,.286,.253),vec3(.414,.396,.348),grain(tile));
      float edge = max(rule(p.x,.6,.0028),rule(p.y,.6,.0028));
      float inlay = max(rule(p.x,6.,.088),rule(p.y,6.,.088));
      stone = mix(stone,tint*.45,.63*inlay);
      stone *= 1. + fine*mineral*.29;
      vec2 glint = plan*(R.xz * (3.08/max(R.y,.06))) + p;
      float reflection = lamp(glint,.13 + min(d*.021,.15));
      // Cross-sections of walls and fittings just above this floor. Never paint
      // their contact onto a different level or stretch the outside texel.
      vec2 uv = (W.xz - surveyOccFrame.xy) * surveyOccFrame.z;
      float nearFloor = 1.-smoothstep(.25,.52,abs(W.y-surveyOccFrame.w));
      float occ = texture2D(surveyOcc,uv).r * nearFloor;
      vec3 diffuse = stone*wash*(1.-.32*edge);
      vec3 bounce = lampTone*((.135+.14*rim)*reflection+.062*rim);
      c = diffuse * (1.-.73*occ) + bounce * (1.-smoothstep(.01,.65,occ));
    } else if (kind==5) {
      float batten = max(rule(p.x,.86,.009),rule(p.y,1.5,.009));
      float fin = rule(p.x,.043,.004);
      float bezel = rule(p.x,3.44,.167);
      float l = lamp(p,.001);
      c = vec3(.563,.592,.59)*(.99-.17*fin-.58*batten-.68*bezel)*wash;
      c += lampTone * (l*1.46 + .143*rule(p.x,3.44,.32));
    } else {
      float u = wallU;
      float toe = 1.-smoothstep(.155,.164,h);
      float joint = rule(u,1.05,.004);
      float steel = .33 + .32 * pow(abs(R.y),.28) + .28 * pow(clamp(1.-abs(R.y-.44),0.,1.),18.);
      float rail = .36*rule(h,1.2,.004);
      float edge = (.49+.51*smoothstep(.02,.41,h)) * (1.-.21*smoothstep(1.96,2.84,h));
      float strip = 1. - smoothstep(.02,.37,abs(R.y-.62));
      float glassWash = .058+.066*cos(4.*R.x + 4.*R.z + R.y*3.);
      bool fitted = false;
      if (kind==3 || kind==4) {
        // Infill stays opaque. A surveyed Door is not evidence that the door opens.
        vec2 cut=vec2(rule(u,1.05,.038),rule(h,2.20,.065));
        float mullion = max(cut.x,cut.y);
        vec3 pane = vec3(.048,.094,.114) + glassWash + .115*strip + vec3(.08,.065,.035)*rim;
        pane += .21*band(h-1.22,.032,.005);
        vec3 brass = mix(tint,vec3(.59,.55,.49),.69)*steel;
        c = mix(pane,brass,max(mullion,toe))*.92;
#ifdef REVEAL
        // A fitted panel uses only its measured frame. Derivatives stay outside the per-panel choice.
        vec3 fit = revealFinish(kind==3, tint);
        fitted = vPanel.z > 0.;
        if (fitted) c = fit;
#endif
      } else if (kind==2) {
        float cap = smoothstep(.42,.92,N.y);
        float plinth = 1.-smoothstep(.21,.226,h);
        float cuff = max(rule(h-.23,2.1,.018),rule(h-.245,2.1,.005));
        float groove = max(rule(u,.48,.004),rule(h,.74,.003));
        vec3 pearl = mix(vec3(.3,.33,.31),vec3(.63,.605,.548),.45+.40*N.z);
        c = mix(pearl*wash*(1.-.45*groove),vec3(.245,.29,.32)*steel,max(cuff,plinth));
        c = mix(c,vec3(.29,.32,.33),cap);
        c += strip*.095 + rim*.075;
        c *= 1.-joint*.21;
      } else {
        vec3 panel = mix(vec3(.62,.585,.523),vec3(.74,.72,.68),.48+.39*cos(floor(u/1.05)));
        c = mix(panel,tint*.74,toe)*(1.-.40*joint-rail);
        c = mix(c,vec3(.36,.33,.29)*steel,rule(h-.16,2.45,.012));
        c += vec3(.16)*strip*rim;
      }
      if (!fitted) c *= edge * (.80+.12*abs(N.x)+.08*max(0.,N.y)) * wash;
    }
    c *= vec3(1.015,.998,.967);
    c = mix(c,vec3(.155,.192,.212),smoothstep(7.,62.,d)*.94);
    gl_FragColor = vec4(max(vec3(.001),c+n*.007),1.);
    #include <colorspace_fragment>
  }
`;

/** Material order follows the five section groups, the ceiling, and the survey limit.
 * With `reveal`, `openings` holds the fitted Door and Window materials for surveyEyeReveal's geometry. */
export function inspectionFinishes(y: number, direction: number, ikebukuro: boolean,
    shadows: ReturnType<typeof surveyEyeOcclusion>["uniforms"], reveal = false) {
  const datum = { value: y }, axis = { value: new THREE.Vector2(Math.sin(direction), -Math.cos(direction)) };
  const tint = { value: new THREE.Color(ikebukuro ? 0x528286 : 0x977252) };
  const face = (kind: number, fit = false) => new THREE.ShaderMaterial({
    name: `survey-finish-${kind}${fit ? "-fitted" : ""}`, uniforms: { kind: { value: kind }, datum, axis, tint, ...shadows },
    defines: fit ? { REVEAL: "" } : {}, vertexShader: vert, fragmentShader: frag, side: THREE.DoubleSide, toneMapped: false,
  });
  const floor = [0,1,2,3,4].map(k => face(k));
  const overhead = [face(5), face(6)];
  const openings = reveal ? [face(3, true), face(4, true)] : [];
  return { floor, overhead, openings, dispose() { for (const m of [...floor, ...overhead, ...openings]) m.dispose(); } };
}
