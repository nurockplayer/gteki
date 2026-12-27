// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
/**
 * Loads the PLATEAU shells, terrain and underground of one station (stations/shared/plateau-city/build.py) and gives
 * them procedural materials. The shells carry no source textures: windows, stone bands, tiles and paving are drawn
 * here from wall metres and are illustrative. Vertex colour is data (seed, seed, height), never a tint.
 */
import type * as THREE from "three";
import type { SceneContext, WallSegment } from "../../../packages/scene-api/src/index.ts";
import { cutOpenings, type Cut } from "./cut.ts";

export interface CityOptions {
  /** Half size of the ground picture, metres (pipeline `radiusM`). */
  radiusM: number;
  /** Paved squares and the stone avenue: [centre x, centre z, half width, half depth, yaw] in renderer metres. */
  plazas?: readonly (readonly [number, number, number, number, number])[];
  /** Openings cut through the shells. */
  cuts?: readonly Cut[];
  accent: number;
}

const HASH = "float h1(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);} float n1(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h1(i),h1(i+vec2(1,0)),f.x),mix(h1(i+vec2(0,1)),h1(i+1.),f.x),f.y);} float ln(float x,float w){float d=abs(fract(x)-.5);float a=fwidth(x);return 1.-smoothstep(w*.5,w*.5+a,.5-d);}";

const FACADE = `
  vec3 seed=vColor.rgb*255.; float tall=seed.b, k1=fract(seed.r*.0173+seed.g*.0311), k2=fract(seed.r*.071+.3);
  float up=vWall.y, u=vWall.x; bool side=abs(vN.y)<.5;
  vec3 c; float glassy=0.;
  if(side){
    float fh=tall>60.?4.2:3.6, bay=tall>60.?(k1<.5?1.6:3.2):(k1<.5?2.7:3.4);
    vec2 g=vec2(u/bay,(up-4.8)/fh); vec2 cell=floor(g), f=fract(g);
    vec3 stone=k2<.3?vec3(.63,.59,.53):k2<.55?vec3(.72,.71,.68):k2<.8?vec3(.46,.48,.50):vec3(.55,.44,.36);
    vec2 px=max(fwidth(g),1e-4);
    vec2 lo=tall>60.?(k1<.5?vec2(.06,.20):vec2(.05,.30)):vec2(.18,.27), hi=tall>60.?vec2(.95,.98):vec2(.82,.83);
    vec2 w=smoothstep(lo-px,lo+px,f)*(1.-smoothstep(hi-px,hi+px,f));
    float win=mix(w.x*w.y,(hi.x-lo.x)*(hi.y-lo.y),smoothstep(.35,1.1,max(px.x,px.y)));
    float r=h1(cell+seed.rg);
    vec3 pane=mix(vec3(.075,.115,.15),vec3(.20,.27,.32),.55*r+.45*clamp(up/max(tall,1.),0.,1.));
    pane=mix(pane,vec3(.80,.72,.55),step(.93,r)*.55);
    c=mix(stone*(.86+.2*n1(vec2(u,up)*.23)),pane,win); glassy=win;
    // Street level: tall shop glazing, a fascia line and a dark plinth.
    if(up<4.8){float b=ln(u/4.2,.05); float gl=step(.5,up)*step(up,3.7)*(1.-b); c=mix(stone*.8,vec3(.16,.18,.19)+vec3(.55,.43,.27)*(.35+.65*h1(vec2(floor(u/4.2),seed.r)))*smoothstep(.4,2.6,up),gl); glassy=gl*.6; if(up>3.7&&up<4.3)c=stone*.55;}
    c*=.72+.28*smoothstep(0.,7.,up);
  }else{
    c=vec3(.50,.51,.50)*(.8+.3*n1(vWorldP.xz*.4)); c*=1.-.25*max(ln(vWorldP.x/6.,.02),ln(vWorldP.z/6.,.02));
  }
  diffuseColor.rgb=c;`;

// The Marunouchi station building: red brick, white stone courses, three window storeys, slate and copper roofs.
const BRICK = `
  float up=vWall.y,u=vWall.x; vec3 c; float glassy=0.;
  if(abs(vN.y)<.45){
    vec2 b=vec2(u/.23,up/.075); b.x+=.5*mod(floor(b.y),2.); float far=smoothstep(.3,1.2,max(fwidth(b.x),fwidth(b.y)));
    float mortar=mix(max(ln(b.x,.09),ln(b.y,.16)),.16,far);
    vec3 red=mix(vec3(.40,.125,.075),vec3(.50,.185,.115),mix(h1(floor(b)),.5,far))*(.85+.25*n1(vec2(u,up)*.5));
    c=mix(red,vec3(.55,.46,.39),mortar*.55); vec3 stone=vec3(.80,.77,.70)*(.9+.12*n1(vec2(u,up)*2.));
    float course=0.; for(int i=0;i<3;i++){float y=5.5+float(i)*4.55; course=max(course,step(abs(up-y),.26)); course=max(course,step(abs(up-y+2.25),.10));}
    course=max(course,step(up,1.05)); course=max(course,step(abs(up-15.9),.42));
    float bay=3.55, x=(fract(u/bay)-.5)*bay, fl=floor((up-1.2)/4.55), y=up-1.2-fl*4.55;
    float hw=.72, top=3.05, arch=fl<.5?top+sqrt(max(0.,hw*hw-x*x))*.75:top; bool body=up>1.2&&up<14.6;
    float frame=body&&abs(x)<hw+.24&&y>.55&&y<arch+.30?1.:0., pane=body&&abs(x)<hw&&y>.80&&y<arch?1.:0.;
    float pil=step(abs(abs(x)-bay*.5),.17)*step(1.05,up)*step(up,15.5);
    c=mix(c,stone,max(max(course,frame),pil*.85));
    if(pane>.5){c=mix(vec3(.10,.135,.15),vec3(.30,.36,.38),.4*h1(vec2(floor(u/bay),fl))+.3*y/3.); if(abs(x)<.045||abs(fract(y/.85)-.5)>.465)c=vec3(.86,.84,.78); glassy=.7;}
    c*=.78+.22*smoothstep(0.,4.,up);
  }else{
    vec2 s=vec2(dot(vWorldP.xz,vec2(.956,.292)),vWorldP.y)*vec2(3.2,4.4); float sl=max(ln(s.x+.5*mod(floor(s.y),2.),.05),ln(s.y,.08));
    c=mix(vec3(.155,.165,.175),vec3(.235,.245,.255),h1(floor(s)))*(1.-.3*sl); if(vWorldP.y>33.)c=vec3(.33,.42,.38)*(.85+.25*n1(s));
  }
  diffuseColor.rgb=c;`;

const GROUND = `
  vec2 p=vWorldP.xz; float d=texture2D(uDist,vWall).r*31.9; float m=n1(p*.35), grit=mix(h1(floor(p*34.)),.5,smoothstep(.01,.05,fwidth(p.x)));
  vec3 road=vec3(.215,.22,.23)*(.82+.2*m+.12*grit), glassy3=vec3(0.); float glassy=0.;
  float walk=1.-smoothstep(5.2,5.2+fwidth(d)+.02,d), kerb=smoothstep(5.0,5.08,d)*(1.-smoothstep(5.36,5.46,d));
  vec2 t=p/vec2(.6,.6); float j=max(ln(t.x,.03),ln(t.y,.03)), fade=smoothstep(.2,.9,fwidth(t.x));
  vec3 pave=mix(vec3(.47,.45,.42),vec3(.56,.54,.50),mix(h1(floor(t)),.5,fade))*(1.-mix(j,.05,fade)*.3)*(.9+.15*m);
  float band=smoothstep(3.9,3.95,d)*(1.-smoothstep(4.2,4.25,d)); pave=mix(pave,vec3(.74,.60,.20),band*.0);
  vec3 c=mix(road,pave,walk); c=mix(c,vec3(.66,.65,.62),kerb);
  for(int i=0;i<PLAZAS;i++){vec4 q=uPlaza[i]; float a=uPlazaYaw[i]; vec2 r=p-q.xy; r=vec2(cos(a)*r.x-sin(a)*r.y,sin(a)*r.x+cos(a)*r.y); vec2 e=abs(r)-q.zw;
    if(max(e.x,e.y)<0.){vec2 s=r/vec2(.9,.9); float sj=max(ln(s.x,.018),ln(s.y,.018)), sf=smoothstep(.2,.9,fwidth(s.x));
      c=mix(vec3(.66,.645,.61),vec3(.75,.735,.70),mix(h1(floor(s)),.5,sf))*(1.-.22*mix(sj,.03,sf))*(.93+.12*m); float strip=step(abs(mod(r.x+9.,18.)-9.),.45); c=mix(c,vec3(.44,.44,.44),strip*.7);}}
  if(!gl_FrontFacing) c=vec3(.13,.125,.12);
  diffuseColor.rgb=c;`;

const FLOOR = `
  vec2 t=vWorldP.xz/.6; float f=smoothstep(.2,.9,fwidth(t.x)); float j=mix(max(ln(t.x,.014),ln(t.y,.014)),.02,f);
  float grain=mix(h1(floor(vWorldP.xz*130.)),.5,smoothstep(.002,.008,fwidth(vWorldP.x))); float glassy=.35;
  diffuseColor.rgb=mix(vec3(.62,.60,.565),vec3(.70,.685,.65),mix(h1(floor(t)),.5,f))*(1.-.35*j)*(.9+.14*grain); vec2 g=vWorldP.xz/6.; diffuseColor.rgb*=.93+.09*(cos(g.x*6.283)+cos(g.y*6.283))*.5;`;

// Underground meshes have no UVs. Blend the two finished projections, never
// multiply a derivative normal by the distance from the station origin.
const PANEL = `
  float panelLine(float p, float width) {
    float px=max(fwidth(p),.0001), d=abs(fract(p+.5)-.5);
    float coverage=clamp((.5*(width+px)-d)/px,0.,min(1.,width/px));
    return mix(coverage,width,smoothstep(.25,.75,px));
  }
  float joins(vec2 p, float width, float blend) {
    return mix(panelLine(p.x,width),panelLine(p.y,width),blend);
  }`;
const WALL = `
  float glassy=.25, blend=smoothstep(.35,.85,abs(vN.x));
  vec2 t=vWorldP.xz/1.2; float row=vWorldP.y/.9;
  float j=max(joins(t,.012,blend),panelLine(row,.016));
  float tone=mix(h1(floor(vec2(t.x,row))),h1(floor(vec2(t.y,row))),blend);
  float strip=joins(t/8.+.5,.044,blend);
  diffuseColor.rgb=mix(vec3(.82,.775,.70)*(1.-.28*j)*(.94+.08*tone),vec3(.47,.30,.19),strip);`;

const TRIM = `
  float y=vWorldP.y-uPassageBase, px=max(fwidth(y),.0001);
  float base=1.-smoothstep(.18-px,.18+px,y);
  float rail=panelLine((y-1.02)/4.,.016)+panelLine((y-2.42)/4.,.028);
  float wash=1.-smoothstep(0.,.42,abs(y-2.39));
  diffuseColor.rgb=mix(c,vec3(.085,.105,.125),base);
  diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.54,.345,.19),rail);
  lampOut=.16*wash*wash+.38*panelLine((y-2.35)/4.,.005);`;

const SHUTTER = `
  float glassy=.36;
  float slat=vWorldP.y/.076;
  float fold=panelLine(slat,.085), lip=panelLine(slat-.13,.07);
  float joint=joins(vWorldP.xz/1.35,.022,smoothstep(.35,.85,abs(vN.x)));
  vec3 c=mix(vec3(.235,.29,.34)*(1.-.44*fold+.26*lip),vec3(.115,.14,.17),joint);
  ${TRIM}`;

const COLUMN = `
  float glassy=.22;
  float joint=max(joins(vWorldP.xz/.72,.012,smoothstep(.35,.85,abs(vN.x))),panelLine((vWorldP.y-uPassageBase)/.6,.014));
  vec3 c=vec3(.72,.69,.63)*(1.-.32*joint);
  ${TRIM}`;

const CEILING = `
  float glassy=0.; vec2 g=vWorldP.xz/vec2(3.6,1.8); vec2 f=abs(fract(g)-.5); float lamp=step(f.x,.36)*step(f.y,.045);
  diffuseColor.rgb=vec3(.80,.80,.78)*(1.-.25*max(ln(g.x*3.,.02),ln(g.y*3.,.02))); lampOut=lamp;`;

const CANOPY = "float glassy=0.; float r=ln(dot(vWorldP.xz,vec2(.292,-.956))*2.2,.12); diffuseColor.rgb=mix(vec3(.60,.63,.63),vec3(.44,.47,.48),r)*(.9+.15*n1(vWorldP.xz*.2));";

function cityMaterials(T: typeof THREE, options: Pick<CityOptions, "cuts" | "plazas">, dist?: THREE.Texture) {
  const cuts = options.cuts ?? [], plazas = options.plazas ?? [];
  const uniforms = {
    uPassageBase: { value: 0 },
    uDist: { value: dist },
    uPlaza: { value: plazas.length ? plazas.map(p => new T.Vector4(p[0], p[1], p[2], p[3])) : [new T.Vector4()] },
    uPlazaYaw: { value: plazas.length ? plazas.map(p => p[4]) : [0] },
    uCut: { value: cuts.length ? cuts.map(p => new T.Vector4(p[0], p[1], p[2], p[3])) : [new T.Vector4()] },
    uCutY: { value: cuts.length ? cuts.map(p => new T.Vector3(p[4], p[5], p[6])) : [new T.Vector3()] },
  };
  const material = (name: string, body: string, opts: { data?: boolean; double?: boolean; roughness?: number; flat?: boolean; cut?: boolean; emissive?: number } = {}) => {
    const m = new T.MeshStandardMaterial({ roughness: opts.roughness ?? 0.85, metalness: 0, side: opts.double ? T.DoubleSide : T.FrontSide, vertexColors: opts.data ?? false, flatShading: true });
    m.name = name;
    m.customProgramCacheKey = () => `plateau-city:${name}:${plazas.length}:${cuts.length}`;
    m.onBeforeCompile = shader => {
      Object.assign(shader.uniforms, uniforms);
      shader.vertexShader = shader.vertexShader.replace("#include <common>", "#include <common>\nvarying vec2 vWall; varying vec3 vWorldP;")
        .replace("#include <fog_vertex>", "#include <fog_vertex>\nvWorldP=(modelMatrix*vec4(position,1.)).xyz; vWall=" + (name.startsWith("b1-") ? "vec2(0.)" : "uv") + ";");
      shader.fragmentShader = shader.fragmentShader.replace("#include <common>", `#include <common>
        #define PLAZAS ${Math.max(1, plazas.length)}
        varying vec2 vWall; varying vec3 vWorldP; uniform sampler2D uDist; uniform vec4 uPlaza[PLAZAS]; uniform float uPlazaYaw[PLAZAS];
        uniform vec4 uCut[${Math.max(1, cuts.length)}]; uniform vec3 uCutY[${Math.max(1, cuts.length)}]; ${HASH}
        ${body === WALL || body === SHUTTER || body === COLUMN ? "uniform float uPassageBase;" + PANEL : ""}`)
        .replace("#include <color_fragment>", `
        ${opts.cut && cuts.length ? `for(int i=0;i<${cuts.length};i++){vec2 r=vWorldP.xz-uCut[i].xy; float a=uCutY[i].x; r=vec2(cos(a)*r.x-sin(a)*r.y,sin(a)*r.x+cos(a)*r.y); if(abs(r.x)<uCut[i].z&&abs(r.y)<uCut[i].w&&vWorldP.y>uCutY[i].y&&vWorldP.y<uCutY[i].z)discard;}` : ""}
        vec3 vN=normalize(cross(dFdx(vWorldP),dFdy(vWorldP))); float lampOut=0.;
        ${body}`)
        .replace("#include <roughnessmap_fragment>", "float roughnessFactor=mix(roughness,.12,glassy);")
        .replace("#include <aomap_fragment>", "#include <aomap_fragment>\nreflectedLight.indirectDiffuse*=vec3(1.14,1.,.86);")
        .replace("#include <emissivemap_fragment>", `totalEmissiveRadiance+=diffuseColor.rgb*${(opts.emissive ?? 0).toFixed(2)}+vec3(1.25,1.2,1.08)*lampOut;`);
    };
    return m;
  };
  const mats: Record<string, THREE.Material> = {
    walls: material("facade", FACADE, { data: true, double: true, cut: true }), roofs: material("roof", FACADE, { data: true, double: true, cut: true }),
  };
  return { mats, material, uniforms, cuts };
}

function assemble(T: typeof THREE, scenes: THREE.Group[], mats: Record<string, THREE.Material>, required: string[], dist?: THREE.Texture) {
  const root = new T.Group(); root.name = "plateau-city";
  const meshes: Record<string, THREE.Mesh> = {};
  for (const scene of scenes) {
    root.add(scene);
    scene.traverse(o => {
      if (!(o as THREE.Mesh).isMesh) return;
      const mesh = o as THREE.Mesh, name = mesh.name || mesh.parent?.name || "";
      const m = mats[name]; if (!m) return;
      (mesh.material as THREE.Material).dispose(); mesh.material = m; meshes[name] = mesh;
    });
  }
  const missing = required.filter(k => !meshes[k]);
  if (missing.length) throw new Error(`city assets lack ${missing.join(", ")}`);
  return {
    root, meshes,
    dispose() {
      root.traverse(o => { const m = o as THREE.Mesh; if (m.isMesh) m.geometry.dispose(); });
      for (const m of Object.values(mats)) m.dispose();
      dist?.dispose(); root.removeFromParent();
    },
  };
}

/** Visual-only LOD1 shells, with no terrain, collision or underground assets. */
export async function loadCityBackdrop(ctx: SceneContext): Promise<{ root: THREE.Group; dispose(): void }> {
  const city = await ctx.loadGlb("assets/city.glb");
  const { mats } = cityMaterials(ctx.THREE, {});
  const { root, dispose } = assemble(ctx.THREE, [city.scene], mats, ["walls", "roofs"]);
  return { root, dispose };
}

export async function loadCity(ctx: SceneContext, options: CityOptions) {
  const T = ctx.THREE;
  const [city, under, dist] = await Promise.all([ctx.loadGlb("assets/city.glb"), ctx.loadGlb("assets/under.glb"), ctx.loadTexture("assets/ground.png", { colorSpace: "linear" })]);
  dist.wrapS = dist.wrapT = T.ClampToEdgeWrapping;
  const { mats, material, uniforms, cuts } = cityMaterials(T, options, dist);
  Object.assign(mats, {
    brick_walls: material("brick", BRICK, { data: true, double: true, cut: true }), brick_roofs: material("slate", BRICK, { data: true, double: true, cut: true }),
    canopies: material("canopy", CANOPY, { double: true, roughness: 0.6 }), ground: material("ground", GROUND, { roughness: 0.95, double: true }),
    b1_floor: material("b1-floor", FLOOR, { double: true, roughness: 0.5, emissive: 0.32 }), b1_wall: material("b1-wall", WALL, { double: true, roughness: 0.6, emissive: 0.34 }),
    b1_ceiling: material("b1-ceiling", CEILING, { double: true, emissive: 0.42 }),
    b1_door: material("b1-door", SHUTTER, { double: true, roughness: 0.4, emissive: 0.32 }),
    b1_window: new T.MeshStandardMaterial({ color: 0x9fc0c8, roughness: 0.1, transparent: true, opacity: 0.45, side: T.DoubleSide, flatShading: true }),
    b1_fitment: material("b1-fitment", COLUMN, { double: true, roughness: 0.5, emissive: 0.3 }),
  });
  const result = assemble(T, [city.scene, under.scene], mats, ["walls", "roofs", "ground", "b1_floor", "b1_wall", "b1_ceiling"], dist);
  const { meshes, root } = result;
  // The walls are what the walker collides with, so their openings are real holes.
  if (cuts.length) for (const wall of [meshes.walls, meshes.brick_walls]) {
    if (wall) cutOpenings(T, wall.geometry, cuts);
  }
  // Below the lowest floor: earth, so an opening in a surveyed wall looks into the dark and not at the sky.
  meshes.b1_floor!.geometry.computeBoundingBox();
  uniforms.uPassageBase.value = meshes.b1_floor!.geometry.boundingBox!.min.y;
  const earth = new T.Mesh(new T.CircleGeometry(options.radiusM * 1.3, 48), new T.MeshBasicMaterial({ color: 0x23211f })); earth.name = "earth"; earth.rotation.x = -Math.PI / 2;
  earth.position.y = meshes.b1_floor!.geometry.boundingBox!.min.y - 1.2; mats.earth = earth.material as THREE.Material; root.add(earth);
  return result;
}

/** A station's own axis: local x runs across the tracks, local −z along them. */
export function stationFrame(T: typeof THREE, axisDeg: number, x = 0, z = 0) {
  const yaw = -axisDeg * Math.PI / 180, c = Math.cos(yaw), s = Math.sin(yaw);
  const world = (lx: number, lz: number): [number, number] => [x + lx * c + lz * s, z - lx * s + lz * c];
  return {
    yaw, world,
    /** Station ENU of a local point. */
    enu: (lx: number, y: number, lz: number) => { const [wx, wz] = world(lx, lz); return { x: Math.round(wx * 1000) / 1000, y: Math.round(-wz * 1000) / 1000, z: y }; },
    wall: (x0: number, z0: number, x1: number, z1: number, zMin: number, zMax: number, role = "wall"): WallSegment => {
      const a = world(x0, z0), b = world(x1, z1);
      return { a: { x: a[0], y: -a[1] }, b: { x: b[0], y: -b[1] }, zMin, zMax, role };
    },
    group: () => { const g = new T.Group(); g.rotation.y = yaw; g.position.set(x, 0, z); return g; },
  };
}
export type StationFrame = ReturnType<typeof stationFrame>;
