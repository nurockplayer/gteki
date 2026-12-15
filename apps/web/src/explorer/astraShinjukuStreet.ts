// Astra parity (2026-12-14 JST, #2204): the Shinjuku Exit 1 street in the Yamanote rally's rainy-night look.
// Ports the rally street (apps/web/src/yamanote/connections.ts street(), stations/shared/yamanote/kit.ts
// pavement() and finishMaterial, city.ts stationSky) onto the real PLATEAU street layer built by
// stations/shinjuku/scene/surface.ts: wet granite paving and asphalt with lamp pools and one blurred street
// reflection (high tier only), curbs, guardrails and lamp heads with glows, night facades with lit windows and
// shopfronts, the rally's night sky, the Exit 1 canopy and stair in rally finishes and the `?next=1` department
// store exteriors. Look only: the street layout, Exit 1, walls, routes and POIs are untouched.
import * as THREE from "three";
import { Reflector } from "three/examples/jsm/objects/Reflector.js";
import { Kit } from "../../../../stations/shared/yamanote/kit.ts";
import { ink } from "../../../../stations/shared/yamanote/graphics.ts";
import { astraNoiseGLSL } from "./astraSkin.ts";
import { eyeLevelMirror } from "./astraKit.ts";

/** Lamp slots the street shaders read (nearest lamps to Exit 1 first). */
const LAMPS = 24;
/** Rally night palette (kit.ts finishMaterial, city.ts, connections.ts street()). */
const HAZE = new THREE.Color(0.048, 0.084, 0.15);
const STEEL = 0xb4bec3, DARK = 0x21313b, LAMP = 0xffebc4, GOLD = 0xe9ad36, CURB = 0x989591;
/** Kerb granite and road paint (the wet-road read: AD 2026-12-14). */
const KERB = 0xaba79f, LINE = 0xd6d4cc;
/** Fictional shop names and colours (the rally street's, connections.ts street()); no real brands. */
const BOARDS = ["珈琲 夜汽車", "新宿電器", "夜明け食堂", "西口書房", "酒場 あかり", "手打そば", "らーめん 雨音", "古書 ほたる",
  "喫茶 ランプ", "薬 みどり堂", "やきとり 灯", "眼鏡 はるか", "靴 まちかど", "花 しずく", "パン 朝凪", "定食 こだま"];
const VERTICAL = ["純喫茶", "本と音楽", "カラオケ", "焼肉", "居酒屋", "麻雀", "ラーメン", "画材", "整体", "英会話", "食堂", "質"];
const PLATES = ["2F 喫茶", "3F 雀荘", "4F 歯科", "5F 英会話", "2F 美容室", "3F 整体", "4F 事務所", "2F 古着", "3F 写真館"];
const PALETTE = ["#9f3538", "#14796d", "#193957", "#c6572a", "#523774"];
/** Street furniture is placed this far around Exit 1 (metres). */
const DRESS_RADIUS = 60;

type StreetFinish = "paint" | "alloy" | "glass" | "lit";

interface StreetPlan {
  kerbs: number[][];
  lamps: number[][];
  roofs: number[][];
  exit1: { x: number; y: number; ux: number; uy: number; halfWidth: number; halfLength: number } | null;
  walls: number[][];
}

/** A colour literal for GLSL, in the working (linear) space like the rally kit's instance colours. */
const lin = (hex: number) => { const c = new THREE.Color(hex); return `vec3(${c.r.toFixed(4)},${c.g.toFixed(4)},${c.b.toFixed(4)})`; };

/** ENU station metres → renderer frame. */
const world = (x: number, y: number, h = 0) => new THREE.Vector3(x, h, -y);

/** Night light shared by every street shader: rally ambient and fill, plus warm pools under the street lamps. */
const lightGLSL = /* glsl */ `
  uniform vec4 lamps[${LAMPS}];
  ${astraNoiseGLSL}
  vec3 lampLight(vec3 p, vec3 N){
    vec3 s = vec3(0.);
    for (int i = 0; i < ${LAMPS}; i++){
      vec4 l = lamps[i];
      vec3 d = l.xyz-p;
      float d2 = dot(d,d);
      float facing = .3+.7*max(0.,dot(N,d)*inversesqrt(d2+.01));
      vec2 h = d.xz;
      s += l.w*facing*(1.15*exp(-dot(h,h)*.06)+.55/(1.+d2*.05));
    }
    return s*vec3(1.,.79,.55);
  }
  vec3 nightLight(vec3 albedo, vec3 p, vec3 N){
    float shade = .45+.55*smoothstep(-.06,.45,p.y);
    vec3 ambient = vec3(.25,.35,.58), fill = vec3(.75,.91,1.);
    return albedo*(ambient*(.40+.25*N.y)+fill*.56*shade*(.29+.22*N.y+.14*abs(N.z))+lampLight(p,N));
  }
  vec3 haze(vec3 c, float dist, float near, float far, float amount){
    return mix(c, vec3(${HAZE.r},${HAZE.g},${HAZE.b}), smoothstep(near,far,dist)*amount);
  }`;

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

type Uniforms = { lamps: { value: THREE.Vector4[] } };

/** The rally's outdoor finish (kit.ts finishMaterial, night) in world metres, lit by the street lamps. */
function streetFinish(finish: StreetFinish, color: THREE.ColorRepresentation, shared: Uniforms, opts: {
  map?: THREE.Texture | null; vertexColors?: boolean; tint?: boolean; name?: string; side?: THREE.Side; uplight?: number; hazeFar?: number;
  /** Glass coverage [face-on, extra at grazing]; the rally's is [.21, .43]. */
  glassAlpha?: [number, number];
  /** The opening-shot near clip (exit-look.ts, #2251): fragments on the plane's negative side are dropped. */
  nearClip?: THREE.Plane;
} = {}) {
  const glass = finish === "glass", textured = !!opts.map, clip = opts.nearClip;
  return new THREE.ShaderMaterial({
    name: opts.name ?? `astra-street-${finish}`,
    uniforms: {
      ...shared, base: { value: new THREE.Color(color) }, ...(textured ? { map: { value: opts.map } } : {}),
      ...(clip ? { clipN: { value: clip.normal }, clipC: { get value() { return clip.constant; } } } : {}),
    },
    vertexColors: !!opts.vertexColors,
    transparent: glass,
    depthWrite: !glass,
    side: glass ? THREE.DoubleSide : opts.side ?? THREE.FrontSide,
    vertexShader,
    fragmentShader: /* glsl */ `
      varying vec3 col, n, world;
      varying vec2 vUv;
      uniform vec3 base;
      ${textured ? "uniform sampler2D map;" : ""}
      ${clip ? "uniform vec3 clipN; uniform float clipC;" : ""}
      ${lightGLSL}
      void main(){
        ${clip ? "if (dot(clipN, world) + clipC < 0.) discard;" : ""}
        vec3 albedo = base${opts.tint === false ? "" : "*col"}${textured ? "*texture2D(map, vUv).rgb" : ""};
        vec3 N = normalize(n);
        if (!gl_FrontFacing) N = -N;
        vec3 V = normalize(cameraPosition-world), R = reflect(-V,N), p = world;
        float dist = distance(world,cameraPosition);
        float f = pow(max(0.,1.-abs(dot(V,N))),3.);
        vec3 c = nightLight(albedo, p, N);
        vec2 st = vec2(p.x+p.z,p.y+.28*p.x);
        float wear = noise(st*3.7)*.10+noise(st*33.)*.05+.05*hash(floor(st*290.));
        c *= .88+wear;
        c += vec3(.045,.084,.15)*f;
        ${opts.uplight ? `c += albedo*vec3(1.,.72,.45)*${opts.uplight.toFixed(3)}*exp(-max(p.y,0.)*.16);` : ""}
        float strip = exp(-abs(abs(R.y)-.58)*18.);
        vec3 fill = vec3(.75,.91,1.);
        ${finish === "alloy" ? `
          float brushed = .92+.13*hash(vec2(floor(p.y*510.),floor((p.x+p.z)*.9)));
          c = c*brushed*(.83+.21*cos(10.*R.y))+fill*(.014+.18*strip+.175*f);
          c += vec3(.32,.51,.63)*pow(max(0.,cos(R.z*7.+p.z*.48)),8.)*.18;
          c += lampLight(p, R)*.06;` : ""}
        ${finish === "lit" ? "c = albedo*2.2;" : ""}
        ${glass ? "c = mix(albedo, fill, .12+strip*.29+f*.44)+lampLight(p,N)*.08;" : ""}
        c = haze(c, dist, 8., ${(opts.hazeFar ?? 150).toFixed(1)}, .86);
        gl_FragColor = vec4(c, ${glass ? `${(opts.glassAlpha?.[0] ?? .21).toFixed(3)}+f*${(opts.glassAlpha?.[1] ?? .43).toFixed(3)}` : "1."});
        #include <colorspace_fragment>
      }`,
  });
}

/** Paving (rally granite, 0.60 × 0.90 m) or road (rally asphalt), wet, with lamp pools; low tier fakes the sheen. */
function groundMaterial(road: boolean, shared: Uniforms, sheen: boolean) {
  return new THREE.ShaderMaterial({
    name: road ? "astra-street-road" : "astra-street-paving",
    uniforms: { ...shared },
    vertexShader,
    side: THREE.DoubleSide,
    fragmentShader: /* glsl */ `
      varying vec3 col, n, world;
      varying vec2 vUv;
      ${lightGLSL}
      void main(){
        vec2 p = vec2(world.x, -world.z);
        float dist = distance(world,cameraPosition);
        vec3 V = normalize(cameraPosition-world);
        float fres = pow(1.-abs(V.y),3.);
        float mottling = noise(p*3.)*.3+noise(p*19.)*.24+noise(p*84.)*.46;
        vec2 wetStone = vec2(p.x*1.4,p.y*.83);
        float pools = smoothstep(.55,.60,noise(wetStone*.63)+.20*noise(wetStone*4.)+.052*mottling);
        vec3 lamp = lampLight(world, vec3(0.,1.,0.));
        ${road ? `
          float chips = mix(hash(floor(p*128.)),.5,smoothstep(.004,.022,length(fwidth(p))));
          float dirt = noise(p*1.6)+.38*noise(p*13.);
          vec3 base = ${lin(0x303946)}*(.62+.32*dirt+.43*chips-.29*smoothstep(.93,1.,chips));
          base = base*(vec3(.25,.35,.58)*.42+vec3(.75,.91,1.)*.17+lamp*.9);
          base *= 1.-.18*pools;` : `
          vec2 grid = p/vec2(.60,.9);
          vec2 d = abs(fract(grid+.5)-.5)/max(fwidth(grid),vec2(.0001));
          float line = 1.-smoothstep(.23,1.15,min(d.x,d.y));
          float grain = mix(hash(floor(p*390.)),.5,smoothstep(.002,.014,length(fwidth(p))));
          vec3 base = vec3(.122,.147,.193)*(.49+.43*mottling+.18*grain+.18*hash(floor(grid))-.29*line);
          base *= .9+lamp*1.15;
          base += vec3(.006,.008,.014);
          base *= 1.-.25*pools;`}
        ${sheen ? "" : `base += lamp*fres*${road ? ".30" : ".22"}*(.6+.4*pools);`}
        base = haze(base, dist, 10., 170., .86);
        gl_FragColor = vec4(base, 1.);
        #include <colorspace_fragment>
      }`,
  });
}

/**
 * Night facades drawn from world metres (no texture): rally building bodies, deep window bands with lit warm or
 * cool rooms, alloy floor ledges and, at street level, lit shop displays under a dark fascia with a colour band.
 * Styles: 0 tall curtain wall, 1–4 punched windows. Vertex colours tell buildings apart.
 */
function facadeMaterial(style: number, shared: Uniforms) {
  return new THREE.ShaderMaterial({
    name: `astra-street-facade-${style}`,
    uniforms: { ...shared },
    vertexColors: true,
    vertexShader,
    side: THREE.DoubleSide,
    fragmentShader: /* glsl */ `
      varying vec3 col, n, world;
      varying vec2 vUv;
      ${lightGLSL}
      vec3 pick3(float h, vec3 a, vec3 b, vec3 c){ return h < .34 ? a : h < .67 ? b : c; }
      void main(){
        vec3 N = normalize(n);
        if (!gl_FrontFacing) N = -N;
        vec3 V = normalize(cameraPosition-world), R = reflect(-V,N);
        float dist = distance(world,cameraPosition);
        float f = pow(max(0.,1.-abs(dot(V,N))),3.);
        float id = hash(col.rg*vec2(137.,91.)+col.b*17.);
        vec2 t = normalize(vec2(-N.z, N.x)+vec2(1e-4));
        float along = dot(world.xz, t);
        float y = world.y;
        vec3 body = pick3(fract(id*7.31), ${lin(0x273449)}, ${lin(0x18223b)}, ${lin(0x303c54)});
        ${style === 0 ? `body = ${lin(0x121a2a)};` : ""}
        float storey = ${style === 0 ? "3.6" : "3.1+.5*hash(vec2(id,3.))"};
        float bay = ${style === 0 ? "1.5" : "1.49+.35*hash(vec2(id,5.))"};
        vec2 cell = vec2(along/bay, (y-4.2)/storey);
        vec2 cid = floor(cell), fr = fract(cell);
        vec2 aa = fwidth(cell);
        float blur = smoothstep(.25,.7,max(aa.x,aa.y));
        // Window opening inside each bay, recessed band per floor.
        vec2 lo = ${style === 0 ? "vec2(.04,.10)" : "vec2(.09,.22)"}, hi = ${style === 0 ? "vec2(.96,.93)" : "vec2(.91,.82)"};
        vec2 e = max(aa, vec2(.002));
        float win = smoothstep(lo.x-e.x,lo.x+e.x,fr.x)*(1.-smoothstep(hi.x-e.x,hi.x+e.x,fr.x))
          *smoothstep(lo.y-e.y,lo.y+e.y,fr.y)*(1.-smoothstep(hi.y-e.y,hi.y+e.y,fr.y));
        float band = smoothstep(.12,.16,fr.y)*(1.-smoothstep(.88,.92,fr.y));
        float ledge = 1.-smoothstep(.0,.05+e.y,fr.y);
        float roomH = hash(cid+id*31.7);
        float lit = step(${style === 0 ? ".7" : ".6"}, roomH)*step(0.,cell.y);
        vec3 room = pick3(hash(cid.yx+id*7.), ${lin(0xffdeb3)}, ${lin(0xffda99)}, ${lin(0xbbe7ff)});
        ${style === 0 ? `room = pick3(hash(cid.yx+id*7.), ${lin(0xd0f1fd)}, ${lin(0xa1bfe1)}, ${lin(0xffdeb3)});` : ""}
        // Rooms: lit rooms glow (rally "lit" 2.2×, dimmer deep inside), dark panes keep a cool sky glint.
        vec3 pane = lit > .5 ? room*(1.05+.6*hash(cid*3.1+id)) : ${lin(0x26334c)}*(.55+.4*hash(cid+9.))+vec3(.01,.02,.045)*(.4+2.*f);
        // Depth: window heads and one jamb in shadow, a heavier lit-edged slab every third storey.
        pane *= 1.-.45*smoothstep(hi.y-.16, hi.y, fr.y)-.25*(1.-smoothstep(lo.x, lo.x+.1, fr.x));
        float slab = step(mod(cid.y, 3.), .5)*(1.-smoothstep(.0,.16+e.y,fr.y));
        vec3 shell = nightLight(mix(body, ${lin(0x10202d)}, band*.85), world, N)*(1.-.45*slab);
        shell += vec3(.75,.91,1.)*(.015+.08*f)*ledge*(1.+2.*slab);
        vec3 c = mix(shell, pane, win*step(0.,cell.y));
        // Far away: average the grid instead of shimmering.
        vec3 avg = mix(shell, mix(${lin(0x26334c)}*.7, room*1.25, ${style === 0 ? ".3" : ".4"}), .55)*step(0.,cell.y)+shell*(1.-step(0.,cell.y));
        c = mix(c, avg, blur);
        // Street level: lit shop display, dark fascia and a colour band on most buildings; dark lobby otherwise.
        if (y < 4.2) {
          float shop = step(.3, hash(vec2(id, 11.)));
          float m = fract(along/.593);
          float mull = smoothstep(.0,.06+fwidth(along/.593),abs(m-.5)*2.-.88);
          float display = step(.3,y)*(1.-step(2.72,y));
          float fascia = step(2.72,y);
          vec3 sign = pick3(fract(id*3.7), ${lin(0x9f3538)}, ${lin(0x14796d)}, ${lin(0xc6572a)});
          float signBand = step(3.05,y)*(1.-step(3.85,y))*step(.18,fract(along/7.9))*(1.-step(.86,fract(along/7.9)));
          // Rally shopfronts (connections.ts street()): a lit display behind dark mullions, goods on the sill,
          // shelf lines, a dark transom and fascia with the shop's colour band; piers between 7.9 m units.
          float unit = fract(along/7.9);
          float pier = 1.-step(.06,unit)*step(unit,.94);
          float glow = (.85+.45*hash(vec2(floor(along/7.9),id)))*(.75+.25*smoothstep(1.,2.5,y));
          float shelf = 1.-.22*step(.9,fract((y-.3)/.42))*step(1.05,y);
          vec3 goods = pick3(hash(vec2(floor(along/.593),id)), ${lin(0x302e2b)}, ${lin(0x6e3a33)}, ${lin(0x393e46)})*(1.+2.*glow);
          vec3 window = y < 1.02 ? goods : ${lin(0xf6c883)}*glow*shelf;
          window = y > 2.5 ? nightLight(${lin(0x21313b)}, world, N) : window;
          vec3 shopC = display > .5 ? mix(window, nightLight(${lin(0x21313b)}, world, N), max(mull, pier)) : fascia > .5 ? mix(nightLight(${lin(0x21313b)}, world, N), sign*1.4, signBand*(1.-pier)) : nightLight(${lin(0x616769)}, world, N);
          // Office lobby: dark glass in 1.8 m bays with a dim warm interior.
          float bayLine = 1.-smoothstep(.0,.03+fwidth(along/1.8),abs(fract(along/1.8)-.5)*2.-.94);
          vec3 lobby = display > .5 ? mix(${lin(0x1c2a36)}+${lin(0x6e5a40)}*.35*smoothstep(.8,2.4,y)*hash(vec2(floor(along/1.8),id)), ${lin(0x10202d)}, 1.-bayLine) : nightLight(${lin(0x4a5058)}, world, N);
          c = mix(lobby, shopC, shop);
        }
        c = haze(c, dist, 25., 320., .78);
        gl_FragColor = vec4(c, 1.);
        #include <colorspace_fragment>
      }`,
  });
}

/**
 * `?next=1` department store mass at night (department-stores.ts facadeGeometry: uv = pier bays × 4.5 m floors):
 * stone or glass body in the rally night light, a warm uplight from the street, and a window rhythm per bay
 * and floor (stone: lit slot windows; glazed: lit floor plates behind mullions). The name bands stay as built.
 */
function depatoMaterial(color: THREE.Color, glazed: boolean, shared: Uniforms) {
  const body = color.clone().multiplyScalar(glazed ? 0.35 : 0.42);
  return new THREE.ShaderMaterial({
    name: "astra-street-depato",
    uniforms: { ...shared, body: { value: body } },
    vertexShader,
    side: THREE.DoubleSide,
    fragmentShader: /* glsl */ `
      uniform vec3 body;
      varying vec3 col, n, world;
      varying vec2 vUv;
      ${lightGLSL}
      void main(){
        vec3 N = normalize(n);
        if (!gl_FrontFacing) N = -N;
        vec3 V = normalize(cameraPosition-world);
        float f = pow(max(0.,1.-abs(dot(V,N))),3.);
        float dist = distance(world,cameraPosition);
        float y = world.y;
        vec2 cell = vec2(vUv.x*${glazed ? "4." : "3."}, vUv.y);
        vec2 cid = floor(cell), fr = fract(cell), e = max(fwidth(cell), vec2(.002));
        float blur = smoothstep(.3,.8,max(e.x,e.y));
        vec3 shell = nightLight(body, world, N);
        // Warm uplight from the shopfronts and a cool sky edge on the floor joints.
        shell += ${lin(0xffc887)}*.10*(1.-smoothstep(4.,26.,y))*(.6+.4*abs(N.y-1.));
        shell *= 1.-.35*(1.-smoothstep(.0,.04+e.y,fr.y));
        shell += vec3(.6,.75,1.)*.02*f;
        float upper = step(4.5, y);
        ${glazed ? `
          float win = smoothstep(.04-e.x,.04+e.x,fr.x)*(1.-smoothstep(.96-e.x,.96+e.x,fr.x))*smoothstep(.12-e.y,.12+e.y,fr.y)*(1.-smoothstep(.9-e.y,.9+e.y,fr.y));
          float lit = step(.35, hash(cid+vec2(3.1,7.)));
          vec3 room = mix(${lin(0x26334c)}*.6+vec3(.01,.02,.04)*(1.+3.*f), ${lin(0xffe2b8)}*(.55+.4*hash(cid*1.7)), lit);` : `
          float slot = smoothstep(.36-e.x,.36+e.x,fr.x)*(1.-smoothstep(.64-e.x,.64+e.x,fr.x))*smoothstep(.3-e.y,.3+e.y,fr.y)*(1.-smoothstep(.82-e.y,.82+e.y,fr.y));
          float win = slot;
          float lit = step(.45, hash(cid+vec2(3.1,7.)));
          vec3 room = mix(${lin(0x1c2636)}, ${lin(0xffd9a0)}*(.6+.5*hash(cid*1.7)), lit);`}
        vec3 c = mix(shell, room, win*upper);
        c = mix(c, mix(shell, room, ${glazed ? ".6" : ".14"})*upper+shell*(1.-upper), blur);
        c = haze(c, dist, 25., 420., .78);
        gl_FragColor = vec4(c, 1.);
        #include <colorspace_fragment>
      }`,
  });
}

/**
 * `?next=1` department store street band (department-stores.ts: shut glazing in a bronze frame, mullions, a
 * warm transom strip in its atlas) at the street's night level: the frame and mullions take the night light like
 * the facades beside them, the glass a dim warm room behind it, and only the transom glows, below the lit
 * shopfronts along the street (facadeMaterial display). The phone's film lifts it more, so there it glows a step lower.
 */
function shutFrontMaterial(map: THREE.Texture | null, shared: Uniforms, phone: boolean) {
  return new THREE.ShaderMaterial({
    name: "astra-street-depato-display",
    uniforms: { ...shared, map: { value: map } },
    vertexShader,
    side: THREE.DoubleSide,
    fragmentShader: /* glsl */ `
      uniform sampler2D map;
      varying vec3 col, n, world;
      varying vec2 vUv;
      ${lightGLSL}
      void main(){
        vec3 N = normalize(n);
        if (!gl_FrontFacing) N = -N;
        vec3 V = normalize(cameraPosition-world);
        float f = pow(max(0.,1.-abs(dot(V,N))),3.);
        vec3 t = texture2D(map, vUv).rgb;
        // Atlas: frame band #3a3029, glazing #60574d, transom glow #ffd9a8 (linear red .04 / .12 / 1).
        float transom = smoothstep(.45,.8,t.r), glazing = smoothstep(.07,.1,t.r)*(1.-transom);
        vec3 c = nightLight(t, world, N);
        vec3 room = ${lin(0x1c2a36)}+${lin(0x6e5a40)}*.3*smoothstep(.6,2.6,world.y);
        c = mix(c, room+vec3(.6,.75,1.)*.05*f+lampLight(world, N)*.02, glazing);
        c = mix(c, room+${lin(0xf6c883)}*${phone ? ".15" : ".24"}*(.75+.25*smoothstep(3.3,3.9,world.y)), transom);
        c = haze(c, distance(world,cameraPosition), 8., 150., .86);
        gl_FragColor = vec4(c, 1.);
        #include <colorspace_fragment>
      }`,
  });
}

/** The rally's night sky (city.ts stationSky) on the street dome, drawn behind everything. */
function skyMaterial() {
  return new THREE.ShaderMaterial({
    name: "astra-street-sky",
    side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false,
    vertexShader: "varying vec3 dir; void main(){ dir=position; vec4 p=projectionMatrix*modelViewMatrix*vec4(position,1.); gl_Position=p.xyww; }",
    fragmentShader: /* glsl */ `
      varying vec3 dir;
      ${astraNoiseGLSL}
      void main(){
        vec3 v = normalize(dir); float sky = max(v.y,0.);
        vec3 rgb = mix(vec3(.11,.15,.34), vec3(.006,.013,.055), smoothstep(0.,.5,sky));
        rgb += vec3(.13,.07,.12)*pow(max(0.,1.-sky),7.);
        // Low rain cloud catching the city glow.
        vec2 q = v.xz/(sky+.25)*2.2;
        float cloud = noise(q)+.5*noise(q*2.3)+.25*noise(q*5.1);
        rgb += vec3(.07,.06,.10)*smoothstep(.9,1.5,cloud)*(1.-smoothstep(.05,.5,sky));
        gl_FragColor = vec4(rgb,1.);
        #include <colorspace_fragment>
      }`,
  });
}

/**
 * One blurred street reflection over the paving and road (kit.ts pavement(), high tier): a single extra render
 * of the scene while the eye is at street level, blended as reflection + ground × alpha.
 */
function streetMirror(meshes: Array<[THREE.Mesh, number]>, planeY: number) {
  const positions: number[] = [], roads: number[] = [];
  const v = new THREE.Vector3();
  for (const [mesh, road] of meshes) {
    mesh.updateWorldMatrix(true, false);
    const geo = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry;
    const pos = geo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
      positions.push(v.x, -v.z, v.y - planeY);
      roads.push(road);
    }
    if (geo !== mesh.geometry) geo.dispose();
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("road", new THREE.Float32BufferAttribute(roads, 1));
  const shader = {
    uniforms: { color: { value: null }, tDiffuse: { value: null }, textureMatrix: { value: new THREE.Matrix4() }, strength: { value: 1 } },
    vertexShader: /* glsl */ `
      uniform mat4 textureMatrix;
      attribute float road;
      varying vec4 vMirror;
      varying vec3 world;
      varying float vRoad;
      void main(){
        world = (modelMatrix*vec4(position,1.)).xyz;
        vRoad = road;
        vMirror = textureMatrix*vec4(position,1.);
        gl_Position = projectionMatrix*viewMatrix*vec4(world,1.);
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D tDiffuse;
      uniform float strength;
      varying vec4 vMirror;
      varying vec3 world;
      varying float vRoad;
      ${astraNoiseGLSL}
      void main(){
        vec2 p = vec2(world.x, -world.z);
        vec3 V = normalize(cameraPosition-world);
        float fres = pow(1.-abs(V.y),3.);
        float mottling = noise(p*3.)*.3+noise(p*19.)*.24+noise(p*84.)*.46;
        float wet = smoothstep(.38,.75,noise(p*1.5)+noise(p*4.)*.26);
        vec2 wetStone = vec2(p.x*1.4,p.y*.83);
        float pools = smoothstep(.55,.60,noise(wetStone*.63)+.20*noise(wetStone*4.)+.052*mottling);
        float grain = hash(floor(p*390.));
        vec2 uv = vMirror.xy/vMirror.w;
        vec2 warp = vec2(noise(p*62.),noise(p*37.))-.5;
        uv += warp*mix(.03,mix(.006,.014,vRoad),max(wet,pools))+vec2(0.,(grain-.5)*.004);
        vec3 r = vec3(0.);
        // Wet stone smears each light into a vertical streak; standing pools on the paving stay sharper. The road is
        // rough asphalt with a thin water film: smeared everywhere and much fainter, so the carriageway never reads as
        // open water (AD 2026-12-14: Exit 1 street read as a canal).
        float spread = mix(.0045+.007*(1.-wet), mix(.0016,.0045,vRoad), pools);
        for (int i=-3;i<=3;i++) r += texture2D(tDiffuse, uv+vec2(0.,float(i)*spread)).rgb/7.;
        float f = mix(.01+fres*.026+wet*.018+pools*.065, .004+fres*.012+wet*.008+pools*.028, vRoad)*strength;
        vec3 hi = max(r-.5,0.)*mix(.06,.025,vRoad)*strength;
        gl_FragColor = vec4(r*f+hi, 1.-f);
      }`,
  };
  const mirror = new Reflector(geometry, { textureWidth: 768, textureHeight: 512, multisample: 0, shader });
  const material = mirror.material as THREE.ShaderMaterial;
  Object.assign(material, { side: THREE.DoubleSide, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.SrcAlphaFactor,
    blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor });
  mirror.name = "astra-street-mirror";
  mirror.rotation.x = -Math.PI / 2;
  mirror.position.y = planeY;
  mirror.renderOrder = 1;
  return mirror;
}

/** Soft additive glows (kit.ts glow()) as one instanced billboard draw. */
function glows(spots: Array<{ at: THREE.Vector3; w: number; h: number; color: number; opacity: number }>) {
  const geometry = new THREE.PlaneGeometry(1, 1);
  const material = new THREE.ShaderMaterial({
    name: "astra-street-glow",
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      varying vec2 vUv; varying vec3 tint;
      void main(){
        vUv = uv; tint = instanceColor;
        vec3 center = (modelMatrix*instanceMatrix*vec4(0.,0.,0.,1.)).xyz;
        vec2 size = vec2(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz));
        vec4 view = viewMatrix*vec4(center,1.);
        view.xy += position.xy*size;
        gl_Position = projectionMatrix*view;
      }`,
    fragmentShader: /* glsl */ `
      varying vec2 vUv; varying vec3 tint;
      void main(){
        float r = length(vUv-.5)*2.;
        float g = r < .23 ? mix(1., .4, r/.23) : .4*(1.-smoothstep(.23,1.,r));
        gl_FragColor = vec4(tint*g, 1.);
      }`,
  });
  const mesh = new THREE.InstancedMesh(geometry, material, spots.length);
  const m = new THREE.Matrix4(), c = new THREE.Color();
  spots.forEach((s, i) => {
    mesh.setMatrixAt(i, m.makeScale(s.w, s.h, 1).setPosition(s.at));
    mesh.setColorAt(i, c.set(s.color).multiplyScalar(s.opacity));
  });
  mesh.name = "astra-street-glows";
  mesh.frustumCulled = false;
  mesh.renderOrder = 2;
  return mesh;
}

type SignSpec = { at: THREE.Vector3; right: THREE.Vector3; w: number; h: number; px: number; draw: (g: CanvasRenderingContext2D, pw: number, ph: number) => void };

/** Every street sign face in one atlas and one draw (canvas lettering like kit.ts face(), unlit, toneMapped off). */
function signs(list: SignSpec[]) {
  const size = 2048, canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const g = canvas.getContext("2d")!;
  const positions: number[] = [], uvs: number[] = [], index: number[] = [];
  const cells = list.map((s) => ({ s, ph: s.px, pw: Math.min(size, Math.round((s.px * s.w) / s.h)) })).sort((p, q) => q.ph - p.ph);
  let x = 0, y = 0, row = 0;
  for (const { s, pw, ph } of cells) {
    if (x + pw > size) { x = 0; y += row + 2; row = 0; }
    if (y + ph > size) break;
    g.save();
    g.translate(x, y);
    g.beginPath();
    g.rect(0, 0, pw, ph);
    g.clip();
    s.draw(g, pw, ph);
    g.restore();
    const u0 = (x + 0.5) / size, u1 = (x + pw - 0.5) / size, v0 = 1 - (y + ph - 0.5) / size, v1 = 1 - (y + 0.5) / size;
    const base = positions.length / 3;
    for (const [sx, sy, u, v] of [[-1, -1, u0, v0], [1, -1, u1, v0], [1, 1, u1, v1], [-1, 1, u0, v1]] as const) {
      positions.push(s.at.x + s.right.x * sx * s.w / 2, s.at.y + sy * s.h / 2, s.at.z + s.right.z * sx * s.w / 2);
      uvs.push(u, v);
    }
    index.push(base, base + 1, base + 2, base, base + 2, base + 3);
    x += pw + 2;
    row = Math.max(row, ph);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(index);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ map, toneMapped: false, name: "astra-street-signs" }));
  mesh.name = "astra-street-signs";
  mesh.addEventListener("removed", () => map.dispose());
  return mesh;
}

/** Rally finish for an Exit 1 kit material (exit-look.ts loadExitOpening GLB names). */
function exitFinish(name: string, color: THREE.Color): [StreetFinish, number] {
  if (/glass/.test(name)) return ["glass", 0x6f8da0];
  if (/_led$/.test(name)) return ["lit", 0xffe7be];
  if (/nosing/.test(name)) return ["alloy", 0x202c33];
  if (/trim/.test(name)) return ["alloy", 0xc0c8c8];
  if (/steel/.test(name)) return ["alloy", 0x3a4248];
  if (/landing|tread/.test(name)) return ["paint", 0xa5a298];
  if (/enamel/.test(name)) return ["paint", 0xd9d4c6];
  if (/porcelain/.test(name)) return ["paint", 0x425159];
  return ["paint", color.getHex()];
}

/**
 * Dress the Shinjuku street layer (surface.ts) in the rally's rainy-night street look. Returns a disposer that
 * restores every swapped material and removes what it added, or null when there is no street layer yet.
 */
export function dressShinjukuStreet(root: THREE.Object3D, camera: THREE.Camera, search: string, mirror: boolean): (() => void) | null {
  const surface = root.getObjectByName("surface-render-only");
  if (!surface) return null;
  const plan = surface.userData.streetPlan as StreetPlan | undefined;
  const added: THREE.Object3D[] = [];
  const swapped: Array<[THREE.Mesh, THREE.Material | THREE.Material[]]> = [];
  const owned: Array<{ dispose(): void }> = [];
  const swap = (mesh: THREE.Mesh, material: THREE.Material) => { swapped.push([mesh, mesh.material]); mesh.material = material; };
  const own = <T extends { dispose(): void }>(r: T) => (owned.push(r), r);
  const reflect = mirror && new URLSearchParams(search).get("floor") !== "sheen";

  // Lamps: real streetlight spots nearest Exit 1 first, plus the Exit 1 canopy wash.
  const exit = plan?.exit1 ? world(plan.exit1.x, plan.exit1.y) : null;
  const lampHeads = (plan?.lamps ?? []).map(([x, y]) => world(x! + 0.32, y!, 5.95));
  const near = (p: THREE.Vector3) => exit ? p.distanceTo(exit) : 0;
  lampHeads.sort((a, b) => near(a) - near(b));
  const slots = lampHeads.slice(0, LAMPS - 2).map((p) => new THREE.Vector4(p.x, p.y, p.z, 0.62));
  if (exit && plan?.exit1) {
    const e = plan.exit1;
    for (const along of [-0.6, 0.6]) {
      const p = world(e.x + e.ux * e.halfLength * along, e.y + e.uy * e.halfLength * along, 2.7);
      slots.push(new THREE.Vector4(p.x, p.y, p.z, 0.36));
    }
  }
  while (slots.length < LAMPS) slots.push(new THREE.Vector4(0, -1000, 0, 0));
  const shared: Uniforms = { lamps: { value: slots } };

  const finishes = new Map<string, THREE.ShaderMaterial>();
  const finish = (kind: StreetFinish, color: number, opts: Parameters<typeof streetFinish>[3] = {}) => {
    const key = `${kind}:${color}:${opts.tint ?? ""}:${opts.vertexColors ?? ""}:${opts.uplight ?? ""}:${opts.glassAlpha ?? ""}:${opts.side ?? ""}`;
    let m = finishes.get(key);
    if (!m) { m = own(streetFinish(kind, color, shared, opts)); finishes.set(key, m); }
    return m;
  };

  const paving = own(groundMaterial(false, shared, reflect)), road = own(groundMaterial(true, shared, reflect));
  const ground: Array<[THREE.Mesh, number]> = [];
  for (const child of surface.children) {
    if (!(child instanceof THREE.Mesh)) continue;
    const name = child.name;
    const facade = /^surface-facade-(\d)$/.exec(name)?.[1];
    if (name === "surface-ground") { swap(child, paving); ground.push([child, 0]); }
    else if (name === "surface-asphalt") { swap(child, road); ground.push([child, 1]); }
    else if (name === "surface-paint") swap(child, finish("paint", 0xb9b7b2, { tint: false }));
    else if (name === "surface-stone") swap(child, finish("paint", CURB, { tint: false }));
    else if (name === "surface-steel") swap(child, finish("alloy", STEEL, { tint: false }));
    else if (name === "surface-glass") swap(child, finish("glass", 0x536178, { tint: false }));
    else if (name === "surface-roof") swap(child, finish("paint", 0x364756, { tint: false }));
    else if (name === "surface-tactile") swap(child, finish("paint", 0xf7bd39, { tint: false }));
    else if (facade !== undefined) swap(child, own(facadeMaterial(Number(facade), shared)));
    else if (name === "surface-tree-crowns") swap(child, finish("paint", 0x2a5a4a, { vertexColors: false }));
    else if (name === "surface-tree-trunks") swap(child, finish("paint", 0x453531, { tint: false }));
    else if (name === "surface-streetlights") swap(child, finish("alloy", DARK, { tint: false }));
    else if (name === "surface-sky") swap(child, own(skyMaterial()));
  }

  // Exit 1 canopy and stair (baked GLB) in rally finishes; the lettering and wall strips keep their own.
  const kit = surface.getObjectByName("exit1-baked-look");
  kit?.traverse((object) => {
    if (!(object instanceof THREE.Mesh) || object instanceof THREE.SkinnedMesh) return;
    const original = [object.material].flat() as THREE.MeshStandardMaterial[];
    if (!original.every((m) => m instanceof THREE.MeshStandardMaterial)) return;
    const next = original.map((m) => {
      const [kind, color] = exitFinish(m.name, m.color);
      const opts = { tint: false, side: m.side, ...(kind === "glass" ? { glassAlpha: [0.07, 0.24] as [number, number] } : {}) };
      // The stair handrail keeps its opening-shot near clip (#2251) so it stays off the cat in the first frame.
      const nearClip = m.userData.openingNearClip as THREE.Plane | undefined;
      if (!nearClip) return finish(kind, color, opts);
      const clipped = own(streetFinish(kind, color, shared, { ...opts, nearClip }));
      clipped.userData.openingNearClip = nearClip;
      return clipped;
    });
    swap(object, (Array.isArray(object.material) ? next : next[0]!) as THREE.Material);
  });

  // `?next=1` department stores: night stone or glass masses with lit window rhythm, lit shut shopfronts.
  const stores = surface.getObjectByName("department-stores-next");
  stores?.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    const m = object.material as THREE.MeshStandardMaterial;
    if (object.name.endsWith(":facade")) swap(object, own(depatoMaterial(m.color, m.roughness < 0.5, shared)));
    else if (object.name.endsWith(":street")) swap(object, own(shutFrontMaterial(m.map, shared, !mirror)));
  });

  // Street furniture in the rally kit: guardrails on the kerbs near Exit 1, lamp heads with glows, bollards.
  if (plan && exit) {
    const b = new Kit({ station: "shinjuku", width: 4000, length: 1, number: 0 });
    // Kerbside: the rally terrace edge (connections.ts street()): dark bollards with gold bands every 1.43 m,
    // low glass between them and a steel top rail.
    const corners: THREE.Vector2[] = [];
    const ends = new Map<string, THREE.Vector2>();
    // Distance to the nearest kerb line (metres): lane dashes keep 3 m from every kerb, so they never reach the pavement.
    const kerbLines = plan.kerbs.filter(([ax, ay, bx, by]) => Math.hypot((ax! + bx!) / 2 - plan.exit1!.x, (ay! + by!) / 2 - plan.exit1!.y) <= DRESS_RADIUS + 40)
      .map(([ax, ay, bx, by]) => new THREE.Line3(new THREE.Vector3(ax!, ay!, 0), new THREE.Vector3(bx!, by!, 0)));
    const closest = new THREE.Vector3();
    const kerbClearance = (p: THREE.Vector2) => Math.min(...kerbLines.map((l) => l.closestPointToPoint(new THREE.Vector3(p.x, p.y, 0), true, closest).distanceTo(new THREE.Vector3(p.x, p.y, 0))));
    for (const [ax, ay, bx, by] of plan.kerbs) {
      const a = new THREE.Vector2(ax!, ay!), c = new THREE.Vector2(bx!, by!);
      const length = a.distanceTo(c);
      if (Math.hypot((ax! + bx!) / 2 - plan.exit1!.x, (ay! + by!) / 2 - plan.exit1!.y) > DRESS_RADIUS) continue;
      const u = c.clone().sub(a).divideScalar(length);
      // A kerb corner: the previous edge ends here and turns by more than 40°.
      const key = `${ax!.toFixed(2)},${ay!.toFixed(2)}`, before = ends.get(key);
      if (before && before.dot(u) < Math.cos(THREE.MathUtils.degToRad(40))) corners.push(a.clone());
      ends.set(`${bx!.toFixed(2)},${by!.toFixed(2)}`, u);
      // A wet road, not a canal (AD 2026-12-14): a pale granite kerb cased over the station's low stone kerb, a white
      // edge line 0.5 m into the carriageway and, where the road is wide enough, a dashed lane line 3.25 m out.
      // Decorative like surface-street.ts markings, not a sourced lane plan. The road lies left of each edge.
      const yaw = Math.atan2(u.y, u.x), road = new THREE.Vector2(-u.y, u.x);
      const kerbMid = a.clone().addScaledVector(u, length / 2);
      b.box(kerbMid.x, 0.035, -kerbMid.y, length + 0.02, 0.19, 0.2, KERB, "paint", 0, yaw);
      if (length >= 4) {
        const edge = kerbMid.clone().addScaledVector(road, 0.5);
        b.box(edge.x, -0.052, -edge.y, length - 1.2, 0.012, 0.15, LINE, "paint", 0, yaw);
        for (let d = 1; d + 4 <= length; d += 8) {
          const p0 = a.clone().addScaledVector(u, d).addScaledVector(road, 3.25), p1 = p0.clone().addScaledVector(u, 3);
          if ([0, 0.5, 1].some((s) => kerbClearance(p0.clone().lerp(p1, s)) < 3)) continue;
          const dash = p0.clone().lerp(p1, 0.5);
          b.box(dash.x, -0.052, -dash.y, 3, 0.012, 0.13, LINE, "paint", 0, yaw);
        }
      }
      if (length < 2.2) continue;
      // The pad rails already close the Exit 1 landing; a second row there would fence the opening shot.
      const top = new THREE.Vector2(plan.exit1!.x + plan.exit1!.ux * plan.exit1!.halfLength, plan.exit1!.y + plan.exit1!.uy * plan.exit1!.halfLength);
      const t = THREE.MathUtils.clamp(top.clone().sub(a).dot(u), 0, length);
      if (a.clone().addScaledVector(u, t).distanceTo(top) < 6) continue;
      // Kerb edges come from the asphalt rings (polygon-clipping: the road lies left of each edge), so the
      // pavement is on the right; the row stands 0.4 m behind the kerb line.
      const off = new THREE.Vector2(u.y, -u.x).multiplyScalar(0.4);
      const angle = Math.atan2(c.y - a.y, c.x - a.x);
      const posts = Math.max(1, Math.round((length - 0.6) / 1.43)), step = (length - 0.6) / posts;
      for (let i = 0; i <= posts; i++) {
        const p = a.clone().addScaledVector(u, 0.3 + step * i).add(off);
        b.rod(p.x, 0.44, -p.y, 0.083, 0.87, DARK);
        b.rod(p.x, 0.76, -p.y, 0.091, 0.068, GOLD);
        if (i < posts) {
          const q = p.clone().addScaledVector(u, step / 2);
          b.box(q.x, 0.45, -q.y, step - 0.2, 0.56, 0.025, 0x536178, "glass", 0, angle);
        }
      }
      const mid = a.clone().addScaledVector(u, length / 2).add(off);
      b.box(mid.x, 0.872, -mid.y, length - 0.5, 0.058, 0.056, STEEL, "alloy", 0, angle);
    }
    // Lamp heads: lit diffuser under each real streetlight arm.
    const spots: Parameters<typeof glows>[0] = [];
    for (const [x, y] of plan.lamps) {
      const head = world(x! + 0.32, y!, 5.93);
      b.box(head.x, head.y, head.z, 0.7, 0.04, 0.2, LAMP, "lit");
      if (exit.distanceTo(head) < DRESS_RADIUS * 1.6) spots.push({ at: head.clone().setY(5.75), w: 3.2, h: 2.2, color: LAMP, opacity: 0.45 });
    }
    // Exit 1: a dark bollard pair with gold bands at the street end of the canopy, and the canopy glow.
    if (plan.exit1) {
      const e = plan.exit1;
      for (const s of [-1, 1]) {
        const p = world(e.x + e.ux * (e.halfLength + 0.9) - e.uy * s * (e.halfWidth + 0.25), e.y + e.uy * (e.halfLength + 0.9) + e.ux * s * (e.halfWidth + 0.25));
        b.rod(p.x, 0.44, p.z, 0.083, 0.87, DARK);
        b.rod(p.x, 0.76, p.z, 0.091, 0.068, GOLD);
      }
      spots.push({ at: world(e.x, e.y, 2.85), w: 6, h: 3, color: 0xffe7be, opacity: 0.22 });
    }
    // Aviation lights on the tall roofs (city.ts).
    for (const [x, y, h] of plan.roofs) {
      const top = world(x!, y!, h! + 2.2);
      b.box(top.x, top.y, top.z, 0.25, 0.22, 0.25, 0xff4735, "lit");
      spots.push({ at: top, w: 3, h: 3, color: 0xff4b3e, opacity: 0.5 });
    }
    // Shopfronts on the street walls nearest Exit 1 (rally street(): fictional names, no brands): each shop unit
    // gets a name board, a striped awning and a lit cornice spilling warm light; taller buildings get projecting
    // vertical signs and stacked floor plates, and every wall a parapet cap. All lettering is one atlas draw.
    const lettering: SignSpec[] = [];
    const up = new THREE.Vector3(0, 1, 0);
    const walls = [...plan.walls].map(([ax, ay, bx, by, nx, ny, h]) => {
      const mid = new THREE.Vector2((ax! + bx!) / 2, (ay! + by!) / 2);
      return { a: new THREE.Vector2(ax!, ay!), c: new THREE.Vector2(bx!, by!), n: new THREE.Vector2(nx!, ny!), h: h!, mid, d: mid.distanceTo(new THREE.Vector2(plan.exit1!.x, plan.exit1!.y)) };
    }).sort((p, q) => p.d - q.d).slice(0, 26);
    let shopNo = 0, signNo = 0;
    walls.forEach((w, i) => {
      const length = w.a.distanceTo(w.c), u = w.c.clone().sub(w.a).divideScalar(length);
      // Kit boxes: local +z onto the outward normal (ENU n → world (n.x, -n.y)); local x runs along the wall.
      const face = Math.atan2(w.n.x, -w.n.y);
      const out = new THREE.Vector3(w.n.x, 0, -w.n.y), along3 = new THREE.Vector3(u.x, 0, -u.y);
      const at = (along: number, o: number, y: number) => world(w.mid.x + u.x * along + w.n.x * o, w.mid.y + u.y * along + w.n.y * o, y);
      const units = THREE.MathUtils.clamp(Math.floor(length / 8.2), 1, 3);
      for (let j = 0; j < units; j++) {
        const c = (j - (units - 1) / 2) * (length / units);
        const width = Math.min(length / units - 1.1, 7.7);
        if (width < 3.2) continue;
        const k = shopNo++ % BOARDS.length;
        const board = at(c, 0.5, 3.46);
        b.box(board.x, board.y, board.z, width + 0.12, 1.2, 0.9, DARK, "paint", 0, face);
        lettering.push({ at: board.clone().addScaledVector(out, 0.46), right: up.clone().cross(out), w: width, h: 1.08, px: 64, draw: (g, pw, ph) => {
          g.fillStyle = PALETTE[k % PALETTE.length]!;
          g.fillRect(0, 0, pw, ph);
          g.fillStyle = "#ffffff30";
          g.fillRect(0, ph * 0.86, pw, ph * 0.14);
          ink(g, BOARDS[k]!, pw / 2, ph * 0.47, ph * 0.66, "white", "center", pw * 0.9, 800);
        } });
        for (let a = -Math.floor(width / 0.808); a <= Math.floor(width / 0.808); a++) {
          const p = at(c + a * 0.404, 1.25, 2.72);
          b.box(p.x, p.y, p.z, 0.4, 0.06, 1.2, (a + k) % 2 ? 0xf1deba : [0x943533, 0x1d6b5f, 0x2a4a73][k % 3]!, "paint", 0, face, false, 0.29);
        }
        // Cornice over the unit with a lit strip under its lip, and the display's warm spill on the pavement.
        const cornice = at(c, 0.36, 4.27);
        b.box(cornice.x, cornice.y, cornice.z, width + 0.7, 0.24, 0.72, 0x2a3646, "paint", 0, face);
        const strip = at(c, 0.62, 4.13);
        b.box(strip.x, strip.y, strip.z, width + 0.4, 0.035, 0.08, LAMP, "lit", 0, face);
        spots.push({ at: at(c, 1.3, 1.5), w: width * 1.15, h: 3.2, color: 0xffc887, opacity: 0.11 });
      }
      // Projecting vertical signs (rally neon blades), lit on both faces.
      if (w.h >= 8) {
        const blades = length > 14 ? [-1, 1] : [(i % 2) * 2 - 1];
        for (const s of blades) {
          const n = VERTICAL[signNo % VERTICAL.length]!, colour = PALETTE[(signNo + 2) % PALETTE.length]!;
          signNo++;
          const height = Math.min(w.h - 5.4, [5.6, 7.6, 9.4][signNo % 3]!);
          if (height < 3) continue;
          const y = 4.9 + height / 2, centre = at(s * (length / 2 - 0.9), 0.78, y);
          b.box(centre.x, centre.y, centre.z, 0.24, height + 0.2, 1.16, DARK, "paint", 0, face);
          for (const side of [-1, 1]) {
            const normal = along3.clone().multiplyScalar(side);
            lettering.push({ at: centre.clone().addScaledVector(normal, 0.126), right: up.clone().cross(normal), w: 1.04, h: height, px: Math.round(46 * height), draw: (g, pw, ph) => {
              g.fillStyle = colour;
              g.fillRect(0, 0, pw, ph);
              g.strokeStyle = "#fff4d6";
              g.lineWidth = pw * 0.05;
              g.strokeRect(pw * 0.06, pw * 0.06, pw * 0.88, ph - pw * 0.12);
              const chars = Array.from(n), size = Math.min(pw * 0.7, (ph - pw * 0.3) / chars.length * 0.86);
              for (const [m, ch] of chars.entries()) ink(g, ch, pw / 2, ph / 2 + (m - (chars.length - 1) / 2) * size * 1.12, size, "#fff9de", "center", pw * 0.86, 800);
            } });
          }
          spots.push({ at: centre.clone().addScaledVector(out, 0.3), w: 3.4, h: height * 1.25, color: signNo % 2 ? 0xffa162 : 0x84cfff, opacity: 0.15 });
        }
      }
      // Floor plates stacked up the facade (tenants on upper floors).
      for (let f = 0; f < 3 && 5.6 + f * 3.2 < w.h - 1 && length > 6; f++) {
        if ((i + f) % 4 === 3) continue;
        const text = PLATES[(i * 3 + f) % PLATES.length]!, p = at(-length / 2 + 2.6 + (f % 2) * 0.4, 0.09, 5.6 + f * 3.2);
        b.box(p.x, p.y, p.z, 3.1, 0.95, 0.14, DARK, "paint", 0, face);
        lettering.push({ at: p.clone().addScaledVector(out, 0.075), right: up.clone().cross(out), w: 3, h: 0.86, px: 56, draw: (g, pw, ph) => {
          g.fillStyle = "#f4ead4";
          g.fillRect(0, 0, pw, ph);
          g.fillStyle = PALETTE[(i + f) % PALETTE.length]!;
          g.fillRect(0, 0, ph * 1.1, ph);
          const [floor, name] = text.split(" ");
          ink(g, floor!, ph * 0.55, ph / 2, ph * 0.56, "white", "center", ph, 800);
          ink(g, name!, ph * 1.1 + (pw - ph * 1.1) / 2, ph / 2, ph * 0.62, "#1b2530", "center", (pw - ph * 1.1) * 0.9, 800);
        } });
      }
      // Parapet cap at the roof line.
      const cap = at(0, 0.2, w.h + 0.12);
      b.box(cap.x, cap.y, cap.z, length + 0.2, 0.34, 0.55, 0x2a3646, "paint", 0, face);
    });
    // Overhead wires between neighbouring streetlight poles (rally street cables), sagging between them.
    const poles = plan.lamps.map(([x, y]) => new THREE.Vector2(x!, y!)).filter((p) => p.distanceTo(new THREE.Vector2(plan.exit1!.x, plan.exit1!.y)) < DRESS_RADIUS * 1.3);
    const strung = new Set<string>();
    poles.forEach((p, i) => {
      poles.map((q, j) => [q, j] as const).filter(([q]) => p.distanceTo(q) > 8 && p.distanceTo(q) < 32)
        .sort(([q], [r]) => p.distanceTo(q) - p.distanceTo(r)).slice(0, 2).forEach(([q, j]) => {
          const key = i < j ? `${i}-${j}` : `${j}-${i}`;
          if (strung.has(key)) return;
          strung.add(key);
          const span = p.distanceTo(q), yaw = Math.atan2(q.y - p.y, q.x - p.x);
          for (const h of [6.75, 7.15]) {
            const sag = 0.25 + span * 0.012;
            for (const half of [0, 1]) {
              const m = p.clone().lerp(q, 0.25 + half * 0.5), slope = Math.atan2(sag, span / 2) * (half ? 1 : -1);
              b.box(m.x, h - sag / 2, -m.y, span / 2 + 0.02, 0.026, 0.026, 0x151c22, "paint", slope, yaw);
            }
          }
        });
    });
    // Signal masts with hoods at the three kerb corners nearest Exit 1 (connections.ts taxi rank).
    const exit2 = new THREE.Vector2(plan.exit1!.x, plan.exit1!.y);
    const masts: THREE.Vector2[] = [];
    for (const c of corners.sort((p, q) => p.distanceTo(exit2) - q.distanceTo(exit2))) {
      if (masts.length < 3 && masts.every((m) => m.distanceTo(c) > 10)) masts.push(c);
    }
    for (const corner of masts) {
      const base = world(corner.x, corner.y);
      const toExit = new THREE.Vector2(exit2.x - corner.x, exit2.y - corner.y).normalize();
      const p = base.clone().add(new THREE.Vector3(toExit.x * 0.9, 0, -toExit.y * 0.9));
      b.rod(p.x, 3.76, p.z, 0.113, 7.52, DARK);
      const arm = Math.atan2(-toExit.y, -toExit.x);
      const reach = (d: number, y: number) => p.clone().add(new THREE.Vector3(-toExit.x * d, y, toExit.y * d));
      const tip = reach(1.7, 5.22);
      b.box(tip.x, tip.y, tip.z, 3.56, 0.097, 0.125, DARK, "alloy", 0, arm);
      const hood = reach(3, 5.14);
      b.box(hood.x, hood.y, hood.z, 1.58, 0.62, 0.28, DARK, "paint", 0, arm);
      for (let j = -1; j <= 1; j++) {
        const lamp = hood.clone().add(new THREE.Vector3(Math.cos(arm) * j * 0.465, 0, -Math.sin(arm) * j * 0.465));
        b.box(lamp.x, lamp.y, lamp.z, 0.37, 0.37, 0.3, j === 1 ? 0xff4733 : 0x283635, j === 1 ? "lit" : "paint", 0, arm);
        if (j === 1) spots.push({ at: lamp, w: 1.78, h: 1.78, color: 0xff4b3e, opacity: 0.64 });
      }
      const sign = reach(0, 3.78);
      b.box(sign.x, sign.y, sign.z, 2.8, 0.97, 0.2, 0x253443, "paint", 0, arm + Math.PI / 2);
    }
    const furniture = b.build();
    furniture.name = "astra-street-furniture";
    surface.add(furniture);
    added.push(furniture);
    if (lettering.length) {
      const signMesh = signs(lettering);
      surface.add(signMesh);
      added.push(signMesh);
    }
    if (spots.length) {
      const glow = glows(spots);
      surface.add(glow);
      added.push(glow);
    }
  }

  if (reflect && ground.length) {
    const overlay = eyeLevelMirror(streetMirror(ground, -0.009), camera, -3, 14);
    // The station's viewer probe (stations/shinjuku/gteki/scene.ts) reports every camera that renders the root and
    // the street layer hides itself when that camera is below ground; keep the mirrored camera out of it.
    const probe = root.getObjectByName("viewer probe (draws nothing)");
    const draw = overlay.onBeforeRender;
    overlay.onBeforeRender = function (...args) {
      const shown = probe?.visible;
      if (probe) probe.visible = false;
      try { draw.apply(this, args); } finally { if (probe) probe.visible = shown!; }
    };
    surface.add(overlay);
    added.push(overlay);
  }

  root.userData.astraStreet = { swapped: swapped.length, lamps: lampHeads.length, kerbs: plan?.kerbs.length ?? 0, mirror: reflect };
  return () => {
    for (const o of added) {
      o.removeFromParent();
      if (o instanceof Reflector) o.dispose();
      o.traverse((x) => {
        if (x instanceof THREE.InstancedMesh) x.dispose();
        if (x instanceof THREE.Mesh) { x.geometry.dispose(); [x.material].flat().forEach((m) => m.dispose()); }
      });
    }
    for (const [mesh, material] of swapped.reverse()) mesh.material = material;
    for (const resource of owned) resource.dispose();
    delete root.userData.astraStreet;
  };
}
