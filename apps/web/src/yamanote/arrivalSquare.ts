import * as T from "three";
import { Kit, type Platform } from "../../../../stations/shared/yamanote/kit.ts";

// Street level at the two Metro destinations. Local metres: the top stair
// landing is the origin, the square opens toward +Z. The walkable rectangle is
// |x| < 14, 0 < z < 32 minus the solid island |x| < 3.6, 9 < z < 19. Nothing
// static stands inside it; fixtures, seats and planters sit on the boundary or
// beyond it. Day is the Yurakucho line, night the Oedo line. Without a
// populate callback the square is Higashi-ikebukuro (Y10) or Tochomae (E28);
// the other stops pass their own, built with the exported Square and helpers.
// Shop names, artworks and buildings are invented illustrations.

const W = 14,
  D = 32,
  GATE = 2.6,
  ISLE = { x: 3.6, z0: 9, z1: 19 };
export type Draw = (g: CanvasRenderingContext2D, h: number) => void;
export type XZ = readonly [number, number];

const NOISE = `
float hash(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);}
float fbm(vec2 p){return .5*noise(p)+.25*noise(p*2.03+7.1)+.125*noise(p*4.07+3.3);}
`;
// Every custom shader works in the square's own frame so the parent may place
// or turn the root freely. The sun direction matches the shared Kit light.
const FRAME = `
  camL=(inverse(modelMatrix)*vec4(cameraPosition,1.)).xyz;
  sunL=normalize(mat3(inverse(modelMatrix))*vec3(1.,.36,-1.42));
`;
const haze = (day: boolean) => `
vec3 haze(vec3 c, vec3 p){
  float d=distance(p,camL);
  float f=(1.-exp(-d*${day ? ".0088" : ".0098"}))*exp(-max(p.y,0.)*.0045);
  return mix(c,${day ? "vec3(1.02,.69,.46)" : "vec3(.05,.088,.165)"},f*.9);
}`;

// ---------------------------------------------------------------------------
// One canvas atlas for every sign: one texture and one draw call per square.
class Signs {
  private list: { x: number; y: number; z: number; w: number; h: number; ry: number; px: number; draw: Draw }[] = [];
  add(x: number, y: number, z: number, w: number, h: number, ry: number, draw: Draw, px = 512) {
    this.list.push({ x, y, z, w, h, ry, px, draw });
  }
  build(size: number) {
    if (!this.list.length) return null;
    const order = this.list.map((_, i) => i);
    let scale = size / 2048;
    let rects: { u: number; v: number; pw: number; ph: number }[] = [];
    for (let attempt = 0; attempt < 30; attempt++) {
      const sized = this.list.map((s) => {
        const pw = Math.max(8, Math.round(s.px * scale));
        return { pw, ph: Math.max(6, Math.round((pw * s.h) / s.w)) };
      });
      order.sort((a, b) => sized[b]!.ph - sized[a]!.ph);
      let x = 0,
        y = 0,
        row = 0,
        fits = true;
      rects = new Array(this.list.length);
      for (const i of order) {
        const { pw, ph } = sized[i]!;
        if (x + pw + 2 > size) {
          x = 0;
          y += row + 2;
          row = 0;
        }
        if (y + ph + 2 > size || pw + 2 > size) {
          fits = false;
          break;
        }
        rects[i] = { u: x + 1, v: y + 1, pw, ph };
        x += pw + 2;
        row = Math.max(row, ph);
      }
      if (fits) break;
      scale *= 0.88;
    }
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = size;
    const g = canvas.getContext("2d")!;
    const pos: number[] = [],
      uv: number[] = [],
      index: number[] = [];
    this.list.forEach((s, i) => {
      const r = rects[i]!;
      const tall = (1000 * s.h) / s.w;
      g.save();
      g.translate(r.u, r.v);
      g.beginPath();
      g.rect(0, 0, r.pw, r.ph);
      g.clip();
      g.scale(r.pw / 1000, r.ph / tall);
      s.draw(g, tall);
      g.restore();
      const cx = Math.cos(s.ry),
        sx = -Math.sin(s.ry);
      const base = pos.length / 3;
      for (const [a, b] of [
        [-0.5, -0.5],
        [0.5, -0.5],
        [0.5, 0.5],
        [-0.5, 0.5],
      ] as const) {
        pos.push(s.x + a * s.w * cx, s.y + b * s.h, s.z + a * s.w * sx);
        uv.push((r.u + (a + 0.5) * r.pw) / size, 1 - (r.v + (0.5 - b) * r.ph) / size);
      }
      index.push(base, base + 1, base + 2, base, base + 2, base + 3);
    });
    const geometry = new T.BufferGeometry();
    geometry.setAttribute("position", new T.Float32BufferAttribute(pos, 3));
    geometry.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
    geometry.setIndex(index);
    const map = new T.CanvasTexture(canvas);
    map.colorSpace = T.SRGBColorSpace;
    map.anisotropy = 8;
    const mesh = new T.Mesh(geometry, new T.MeshBasicMaterial({ map, toneMapped: false, alphaTest: 0.5 }));
    mesh.name = "arrival · signs";
    return mesh;
  }
}

// Distant architecture: one instanced draw. The facade shader draws floors,
// mullions, sky reflections by day and scattered lit offices at night.
// style 0 window wall, 1 plain stone, 2 lit band, 3 glass tube, 4 fins.
class Facade {
  private parts: { m: T.Matrix4; c: T.Color; s: number }[] = [];
  private o = new T.Object3D();
  add(x: number, y: number, z: number, w: number, h: number, d: number, color: number, style = 0, ry = 0) {
    const o = this.o;
    o.position.set(x, y + h / 2, z);
    o.scale.set(w, h, d);
    o.rotation.set(0, ry, 0);
    o.updateMatrix();
    this.parts.push({ m: o.matrix.clone(), c: new T.Color(color), s: style });
  }
  build(day: boolean, time: { value: number }) {
    const geometry = new T.BoxGeometry();
    const style = new Float32Array(this.parts.length);
    const mesh = new T.InstancedMesh(geometry, facadeMaterial(day, time), this.parts.length);
    this.parts.forEach((p, i) => {
      mesh.setMatrixAt(i, p.m);
      mesh.setColorAt(i, p.c);
      style[i] = p.s;
    });
    geometry.setAttribute("style", new T.InstancedBufferAttribute(style, 1));
    mesh.name = "arrival · skyline";
    mesh.frustumCulled = false;
    return mesh;
  }
}

function facadeMaterial(day: boolean, time: { value: number }) {
  return new T.ShaderMaterial({
    uniforms: { time },
    vertexShader: `
      attribute float style;
      varying vec3 lp,camL,sunL,nL,col; varying float kind;
      void main(){
        vec4 l=instanceMatrix*vec4(position,1.);
        lp=l.xyz; col=instanceColor; kind=style;
        nL=normalize(mat3(instanceMatrix)*normal);
        ${FRAME}
        gl_Position=projectionMatrix*viewMatrix*modelMatrix*l;
      }`,
    fragmentShader: `
      uniform float time;
      varying vec3 lp,camL,sunL,nL,col; varying float kind;
      ${NOISE}
      ${haze(day)}
      vec3 skyTone(vec3 r){
        ${
          day
            ? "return mix(vec3(1.05,.66,.42),vec3(.33,.42,.72),smoothstep(-.05,.6,r.y))+vec3(.9,.45,.15)*pow(max(dot(r,sunL),0.),5.);"
            : "return mix(vec3(.10,.15,.27),vec3(.02,.035,.08),smoothstep(-.05,.5,r.y));"
        }
      }
      void main(){
        vec3 N=normalize(nL), V=normalize(camL-lp);
        vec2 t=vec2(-N.z,N.x);
        float u=dot(lp.xz,t), v=lp.y;
        float k=floor(kind+.5);
        float fres=pow(1.-max(dot(V,N),0.),4.);
        float floorL=v/3.6, bay=u/1.8;
        vec2 cell=vec2(floor(bay),floor(floorL));
        vec2 f=fract(vec2(bay,floorL));
        float fw=max(fwidth(floorL),fwidth(bay));
        float mull=1.-smoothstep(.08-fw,.08+fw,min(min(f.x,1.-f.x),.6*min(f.y,1.-f.y)));
        float slab=1.-smoothstep(.12-fw,.12+fw,f.y);
        float diffuse=max(dot(N,sunL),0.);
        vec3 c;
        ${
          day
            ? `
          vec3 R=reflect(-V,N);
          vec3 glass=mix(col*.55,skyTone(R),.45+.45*fres)*(.82+.2*hash(cell));
          glass+=vec3(1.4,.8,.35)*pow(max(dot(R,sunL),0.),30.)*.6;
          vec3 frame=col*1.15*(.55+1.05*diffuse*vec3(1.25,.82,.5));
          c=mix(glass*(.75+.5*diffuse),frame,max(mull*.85,slab));
          if(k==1.) c=col*(.5+1.25*diffuse*vec3(1.3,.85,.55))*(.9+.15*noise(lp.xz*.6+lp.y));
          if(k==2.) c=col*1.6;
          if(k==3.) c=mix(col,skyTone(R),.55+.4*fres)+vec3(1.,.7,.4)*.25*diffuse;
          if(k==4.) c=col*(.6+1.2*diffuse*vec3(1.3,.85,.55));
          c*=1.-.25*exp(-max(lp.y,0.)*.25);
        `
            : `
          float on=step(.58,hash(cell*1.31+floor(lp.x*.02)*7.));
          float warm=hash(cell+3.7);
          vec3 win=mix(vec3(.95,.97,1.05),vec3(1.25,.85,.5),step(.55,warm))*(.6+.6*hash(cell+.4));
          win*=.85+.15*smoothstep(.2,.5,f.y);
          vec3 glassC=mix(col*.18,vec3(.10,.16,.30),.4+.5*fres);
          c=mix(mix(glassC,win,on),col*.32,max(mull,slab));
          c+=vec3(.05,.07,.12)*fres;
          if(k==1.) c=col*(.22+.1*max(N.y,0.))*(.9+.15*noise(lp.xz*.6+lp.y));
          if(k==2.) c=col*2.1;
          if(k==3.) c=mix(col*.5,vec3(.65,.85,1.3),.3+.6*fres)+col*.6;
          if(k==4.) c=col*(1.1+.9*smoothstep(0.,1.,fract(lp.y*.04-time*.07)));
          c+=vec3(.16,.18,.25)*exp(-max(lp.y-1.,0.)*.12)*(k==2.?0.:1.);
        `
        }
        gl_FragColor=vec4(haze(c,lp),1.);
        #include <colorspace_fragment>
      }`,
  });
}

// Round canopies built from jittered icosahedra. Ragged silhouettes come from
// a fragment cut-out at the rim, light leaks through toward the sun.
function foliageMaterial(day: boolean, time: { value: number }) {
  return new T.ShaderMaterial({
    uniforms: { time },
    vertexShader: `
      uniform float time;
      varying vec3 lp,camL,sunL,nL,col;
      ${NOISE}
      void main(){
        vec3 seed=instanceMatrix[3].xyz;
        vec3 p=position;
        float n=noise(p.xy*2.1+p.z*1.7+seed.xz);
        p*=.8+.36*n;
        vec4 l=instanceMatrix*vec4(p,1.);
        l.x+=sin(time*1.4+seed.x*.4+seed.z*.3)*.05*(.4+position.y);
        l.z+=cos(time*1.1+seed.z*.5)*.04*(.4+position.y);
        lp=l.xyz; col=instanceColor;
        nL=normalize(mat3(instanceMatrix)*normal);
        ${FRAME}
        gl_Position=projectionMatrix*viewMatrix*modelMatrix*l;
      }`,
    fragmentShader: `
      varying vec3 lp,camL,sunL,nL,col;
      ${NOISE}
      ${haze(day)}
      void main(){
        vec3 N=normalize(nL), V=normalize(camL-lp);
        float rim=1.-abs(dot(V,N));
        float leaf=noise(lp.xz*7.3+lp.y*5.1)*.6+noise(lp.zy*15.+lp.x*3.)*.4;
        if(rim>.62 && leaf<.5) discard;
        float gap=.62+.6*leaf;
        vec3 c;
        ${
          day
            ? `
          float wrap=pow(max(dot(N,sunL)*.55+.45,0.),1.6);
          float back=pow(max(dot(-V,sunL),0.),3.)*(.3+rim);
          c=col*gap*(vec3(.30,.33,.40)+vec3(1.45,1.0,.48)*wrap)+vec3(.9,.7,.15)*back*col*2.;
        `
            : `
          float up=max(-N.y,0.)*.9+.15*max(N.y,0.);
          c=col*gap*(vec3(.05,.08,.12)+vec3(.55,.85,.95)*up)+vec3(.15,.3,.4)*rim*rim*.35*col;
        `
        }
        gl_FragColor=vec4(haze(c,lp),1.);
        #include <colorspace_fragment>
      }`,
  });
}

// Figures, cars and small props: soft lambert in the shared sun with haze.
function solidMaterial(day: boolean) {
  return new T.ShaderMaterial({
    // World space: these meshes may be moved independently of the root.
    vertexShader: `
      varying vec3 lp,camL,sunL,nL,col;
      void main(){
        vec4 l=modelMatrix*instanceMatrix*vec4(position,1.);
        lp=l.xyz; col=instanceColor;
        nL=normalize(mat3(modelMatrix)*mat3(instanceMatrix)*normal);
        camL=cameraPosition; sunL=normalize(vec3(1.,.36,-1.42));
        gl_Position=projectionMatrix*viewMatrix*l;
      }`,
    fragmentShader: `
      varying vec3 lp,camL,sunL,nL,col;
      void main(){
        vec3 N=normalize(nL), V=normalize(camL-lp);
        float rim=pow(1.-max(dot(V,N),0.),3.);
        vec3 c;
        ${
          day
            ? "c=col*(vec3(.36,.36,.44)+.18*N.y+vec3(1.25,.82,.45)*max(dot(N,sunL),0.))+vec3(.5,.32,.18)*rim*.5;"
            : "c=col*(vec3(.10,.13,.20)+.10*max(N.y,0.)+vec3(.30,.34,.42)*max(.4-N.y*.3,0.))+vec3(.25,.42,.6)*rim*.45;"
        }
        float d=distance(lp,camL);
        c=mix(c,${day ? "vec3(1.02,.69,.46)" : "vec3(.05,.088,.165)"},(1.-exp(-d*.009))*.85);
        gl_FragColor=vec4(c,1.);
        #include <colorspace_fragment>
      }`,
  });
}

function skyDome(day: boolean, time: { value: number }) {
  const material = new T.ShaderMaterial({
    side: T.BackSide,
    depthWrite: false,
    uniforms: { time },
    vertexShader: `
      varying vec3 vd,sunL;
      void main(){
        vd=position;
        sunL=normalize(mat3(inverse(modelMatrix))*vec3(1.,.36,-1.42));
        gl_Position=projectionMatrix*viewMatrix*modelMatrix*vec4(position,1.);
      }`,
    fragmentShader: `
      uniform float time;
      varying vec3 vd,sunL;
      ${NOISE}
      void main(){
        vec3 d=normalize(vd);
        float h=d.y;
        vec3 c;
        ${
          day
            ? `
        vec3 hor=vec3(1.10,.66,.38), mid=vec3(.92,.58,.55), zen=vec3(.24,.34,.66);
        c=mix(hor,mid,smoothstep(0.,.16,h));
        c=mix(c,zen,smoothstep(.12,.72,h));
        float s=max(dot(d,sunL),0.);
        c+=vec3(1.1,.55,.2)*pow(s,5.)*.55+vec3(2.,1.5,.9)*smoothstep(.9993,.9997,s);
        vec2 uv=d.xz/(h+.16);
        float n=fbm(uv*1.15+vec2(time*.003,0.))+.25*noise(uv*6.);
        float cl=smoothstep(.62,.95,n)*smoothstep(.03,.18,h)*(1.-smoothstep(.45,.85,h));
        vec3 cc=mix(vec3(.86,.52,.56),vec3(1.5,.86,.48),.35+.65*pow(s,1.5));
        c=mix(c,cc,cl*.75);
        c=mix(c,hor*.85,smoothstep(0.,-.08,h));
        `
            : `
        vec3 hor=vec3(.13,.20,.36), zen=vec3(.012,.025,.07);
        c=mix(hor,zen,smoothstep(-.02,.55,h));
        c+=vec3(.30,.20,.28)*exp(-max(h,0.)*16.)*.55;
        vec2 st=d.xz/(h+.35)*95.;
        vec2 cell=floor(st);
        float star=step(.9935,hash(cell))*smoothstep(.12,.4,h)*(.55+.45*sin(time*1.7+hash(cell+3.)*60.));
        star*=1.-smoothstep(.12,.5,length(fract(st)-.5));
        c+=vec3(.9,.95,1.)*star*1.3;
        vec3 md=normalize(vec3(-.42,.36,1.));
        float m=dot(d,md);
        c+=vec3(1.3,1.3,1.15)*smoothstep(.99955,.9997,m)+vec3(.18,.24,.36)*pow(max(m,0.),70.)*.6;
        float cl=smoothstep(.6,.95,fbm(d.xz/(h+.2)*1.2+vec2(time*.002,0.)))*smoothstep(.02,.2,h);
        c=mix(c,vec3(.10,.13,.22)+vec3(.15,.12,.15)*exp(-h*6.),cl*.6);
        c=mix(c,hor*.7,smoothstep(0.,-.08,h));
        `
        }
        gl_FragColor=vec4(c,1.);
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new T.Mesh(new T.SphereGeometry(190, 40, 20), material);
  mesh.name = "arrival · sky";
  mesh.renderOrder = -10;
  mesh.frustumCulled = false;
  return mesh;
}

// Paving, roads and lawn: one procedural shader per level. Contact darkening,
// sun shadows from the island and trees by day, lamp pools and wet mirror
// streaks of every lamp by night.
function groundMaterial(day: boolean, low: boolean, time: { value: number }, lamps: T.Vector4[], trees: T.Vector4[]) {
  const nl = Math.max(1, lamps.length),
    nt = Math.max(1, trees.length);
  const pad = (a: T.Vector4[], n: number) => Array.from({ length: n }, (_, i) => a[i] ?? new T.Vector4(0, -99, 0, 0));
  return new T.ShaderMaterial({
    uniforms: { time, lamps: { value: pad(lamps, nl) }, trees: { value: pad(trees, nt) } },
    vertexShader: `
      varying vec3 lp,camL,sunL;
      void main(){
        lp=position;
        ${FRAME}
        gl_Position=projectionMatrix*viewMatrix*modelMatrix*vec4(position,1.);
      }`,
    fragmentShader: `
      uniform float time;
      uniform vec4 lamps[${nl}];
      uniform vec4 trees[${nt}];
      varying vec3 lp,camL,sunL;
      ${NOISE}
      ${haze(day)}
      float sdRect(vec2 p,vec2 c,vec2 h){vec2 d=abs(p-c)-h;return length(max(d,0.))+min(max(d.x,d.y),0.);}
      float seam(vec2 q,vec2 w){vec2 e=.5-abs(fract(q)-.5);vec2 fw=fwidth(q)*.8;
        vec2 s=1.-smoothstep(w-fw,w+fw,e);return max(s.x,s.y);}
      float band(float v,float a,float b){float fw=fwidth(v);return smoothstep(a-fw,a+fw,v)-smoothstep(b-fw,b+fw,v);}
      float boxShadow(vec3 p,vec3 L,vec3 lo,vec3 hi){
        vec3 inv=1./L, t0=(lo-p)*inv, t1=(hi-p)*inv, tn=min(t0,t1), tf=max(t0,t1);
        float a=max(max(tn.x,tn.y),max(tn.z,0.)), b=min(min(tf.x,tf.y),tf.z);
        return smoothstep(0.,.55,b-a);
      }
      void main(){
        vec2 p=lp.xz;
        if(abs(p.x)<${(GATE + 0.12).toFixed(2)} && p.y<0.) discard;
        float plaza=step(abs(p.x),${W}.)*step(0.,p.y)*step(p.y,${D}.);
        float dI=sdRect(p,vec2(0.,14.),vec2(${ISLE.x},5.));
        float edge=min(${W}.-abs(p.x),min(p.y,${D}.-p.y));
        float grain=noise(p*5.3)*.5+noise(p*31.)*.3+hash(floor(p*150.))*.2;
        vec3 base; float wet=0.;
        ${day ? DAY_GROUND : NIGHT_GROUND}
        float ao=1.;
        ao*=1.-.42*exp(-max(dI,0.)*3.2)*step(0.,dI+.05);
        ao*=1.-.36*exp(-max(edge,0.)*3.6)*plaza;
        vec3 P=vec3(p.x,lp.y,p.y);
        vec3 c;
        ${
          day
            ? `
        float sh=1.;
        sh*=1.-boxShadow(P,sunL,vec3(-${ISLE.x},0.,${ISLE.z0}.),vec3(${ISLE.x},.42,${ISLE.z1}.));
        sh*=1.-boxShadow(P,sunL,vec3(-1.35,0.,9.8),vec3(1.35,3.75,18.2));
        for(int i=0;i<${nt};i++){
          vec4 t=trees[i];
          vec2 cc=t.xy-sunL.xz/sunL.y*t.w;
          vec2 dd=(p-cc);
          float along=dot(dd,normalize(sunL.xz));
          float r=length(vec2(along*.42,dot(dd,vec2(-sunL.z,sunL.x)/length(sunL.xz))))/t.z;
          float holes=smoothstep(.45,.62,fbm(p*2.3+t.xy));
          sh*=1.-(1.-smoothstep(.7,1.05,r))*(.82-.5*holes);
        }
        sh*=1.-.5*(1.-smoothstep(13.5,16.5,abs(p.x)))*step(${W}.,abs(p.x));
        c=base*ao*(vec3(.40,.39,.47)+vec3(1.18,.70,.36)*sh);
        `
            : `
        c=base*ao*vec3(.065,.085,.13);
        vec3 V=normalize(lp-camL);
        float fres=.04+.6*pow(1.-abs(V.y),4.);
        for(int i=0;i<${nl};i++){
          vec4 L=lamps[i];
          float d=distance(p,L.xz);
          vec3 tint=L.w>0.?vec3(.95,.97,1.):vec3(1.,.78,.5);
          c+=base*ao*tint*1.15*exp(-d*d/(abs(L.w)*abs(L.w)))*(1.+.25*grain);
          ${
            low
              ? ""
              : `
          vec3 m=vec3(L.x,2.*lp.y-L.y,L.z);
          vec3 M=normalize(m-camL);
          float az=1.-dot(normalize(V.xz),normalize(M.xz));
          float el=abs(V.y-M.y);
          c+=tint*exp(-az*2600.-el*9.)*wet*fres*1.6*smoothstep(0.,4.,distance(camL.xz,L.xz));
          `
          }
        }
        `
        }
        gl_FragColor=vec4(haze(c,vec3(p.x,lp.y,p.y)),1.);
        #include <colorspace_fragment>
      }`,
  });
}

// Basket-weave brick around granite bands; sidewalks, a lawn tram bed, asphalt.
const DAY_GROUND = `
  if(plaza>.5){
    vec2 q=p/.5; vec2 cell=floor(q), f=fract(q);
    bool alt=mod(cell.x+cell.y,2.)<.5;
    float split=alt?f.y:f.x;
    float idx=step(.5,split);
    float fw=fwidth(q.x)*.8;
    float inner=1.-smoothstep(.035-fw,.035+fw,abs(split-.5));
    float g=max(seam(q,vec2(.035)),inner);
    float h=hash(cell*1.73+idx*9.1+(alt?0.:4.2));
    vec3 brick=mix(vec3(.42,.15,.075),vec3(.66,.33,.17),h);
    brick=mix(brick,vec3(.70,.50,.33),step(.86,hash(cell+idx*3.)));
    base=mix(brick*(.82+.36*grain),vec3(.30,.26,.22),g);
    float ring=band(dI,0.,1.45);
    vec2 sq=vec2(p.x,p.y)/vec2(.72,.48);
    vec3 granite=vec3(.56,.50,.43)*(.86+.22*grain+.1*hash(floor(sq)))*(1.-.5*seam(sq,vec2(.02)));
    base=mix(base,granite,ring);
    base=mix(base,vec3(.16,.14,.13),band(dI,1.45,1.6));
    float rim=1.-smoothstep(.85,.9,edge);
    vec2 bq=p/vec2(.9,.45);
    vec3 kerb=vec3(.40,.36,.33)*(.85+.25*grain)*(1.-.45*seam(bq,vec2(.02)));
    base=mix(base,kerb,rim);
    float lane=band(abs(p.x),6.2,6.5)*step(1.,p.y)*step(p.y,31.);
    base=mix(base,vec3(.62,.55,.45)*(.9+.2*grain),lane);
  } else {
    vec2 sq=p/vec2(.6,.3);
    vec3 slab=vec3(.52,.47,.41)*(.84+.24*grain+.08*hash(floor(sq)))*(1.-.42*seam(sq,vec2(.025)));
    base=slab;
    float road=step(35.,p.y)*step(p.y,45.);
    vec3 asph=vec3(.17,.155,.15)*(.75+.4*grain+.25*noise(p*.7));
    base=mix(base,asph,road);
    float lawn=step(38.3,p.y)*step(p.y,41.7);
    vec3 grass=mix(vec3(.16,.22,.05),vec3(.34,.38,.10),fbm(p*3.)+.3*hash(floor(p*60.)));
    base=mix(base,grass,lawn);
    base=mix(base,vec3(.85,.80,.70),road*(1.-lawn)*band(fract(p.x/6.),.0,.5)*(band(p.y,36.95,37.1)+band(p.y,42.9,43.05)));
    base=mix(base,vec3(.30,.27,.24),band(p.y,34.85,35.)+band(p.y,45.,45.15));
  }
`;

// Large staggered granite flags with inlaid light lines; a lower avenue.
const NIGHT_GROUND = `
  if(lp.y>-1.){
    vec2 q=vec2(p.x/1.2+.5*mod(floor(p.y/.6),2.),p.y/.6);
    vec2 cell=floor(q);
    float h=hash(cell);
    vec3 stone=mix(vec3(.30,.33,.38),vec3(.42,.44,.48),h)*(.80+.3*grain);
    stone*=1.-.55*seam(q,vec2(.012,.024));
    base=stone;
    wet=.35+.65*smoothstep(.35,.7,fbm(p*.45+3.));
    float strip=(band(abs(p.x),6.48,6.56)*step(1.,p.y)*step(p.y,31.))+band(dI,1.25,1.33)*step(dI,1.4);
    float pulse=.35+.65*pow(fract((p.y-time*2.4)/12.),6.);
    base+=vec3(4.2,6.,7.5)*strip*pulse*${"1."};
    float rim=1.-smoothstep(.95,1.,edge);
    base=mix(base,vec3(.20,.22,.26)*(.85+.25*grain),rim*plaza);
  } else {
    vec2 sq=p/vec2(.6,.3);
    base=vec3(.30,.31,.34)*(.82+.25*grain)*(1.-.45*seam(sq,vec2(.025)));
    wet=.45+.4*fbm(p*.5);
    float road=step(36.,p.y)*step(p.y,46.);
    vec3 asph=vec3(.10,.11,.12)*(.7+.5*grain+.25*noise(p*.7));
    base=mix(base,asph,road);
    float dash=band(fract(p.x/5.),0.,.55);
    base=mix(base,vec3(.8,.8,.75),road*dash*band(p.y,40.95,41.05));
    base=mix(base,vec3(.85,.7,.3),road*(band(p.y,36.3,36.42)+band(p.y,45.58,45.7)));
    wet=mix(wet,.85,road);
    vec2 cq=p/vec2(1.5,1.5);
    float civic=step(52.,p.y);
    base=mix(base,vec3(.34,.36,.40)*(.8+.3*grain)*(1.-.5*seam(cq,vec2(.015))),civic);
  }
`;

// ---------------------------------------------------------------------------
type Route = { points: XZ[]; y: number; count: number; speed: number };
export class Square {
  readonly day: boolean;
  readonly root = new T.Group();
  readonly kit: Kit;
  readonly signs = new Signs();
  readonly skyline = new Facade();
  readonly time = { value: 0 };
  readonly lamps: T.Vector4[] = [];
  readonly trees: T.Vector4[] = [];
  readonly leaves: { m: T.Matrix4; c: T.Color }[] = [];
  readonly tickers: ((t: number, dt: number) => void)[] = [];
  readonly routes: Route[] = [];
  private o = new T.Object3D();
  constructor(
    readonly spec: Platform,
    readonly low: boolean,
  ) {
    this.day = spec.station === "ikebukuro";
    // The Kit edge-light band falls on the shopfronts just beyond the boundary.
    this.kit = new Kit({ ...spec, width: 31 }, false);
  }
  get b() {
    return this.kit;
  }
  sign(x: number, y: number, z: number, w: number, h: number, ry: number, draw: Draw, px = 512) {
    this.signs.add(x, y, z, w, h, ry, draw, px);
  }
  // A ground pool. Positive radius is milky white, negative is warm.
  pool(x: number, y: number, z: number, r: number) {
    this.lamps.push(new T.Vector4(x, y, z, r));
  }
  leaf(x: number, y: number, z: number, sx: number, sy: number, sz: number, color: number) {
    const o = this.o;
    o.position.set(x, y, z);
    o.scale.set(sx, sy, sz);
    o.rotation.set(x * 1.3, z * 0.7, y);
    o.updateMatrix();
    this.leaves.push({ m: o.matrix.clone(), c: new T.Color(color) });
  }
  // A canopy tree: forked trunk, limbs toward the clumps, and leaf masses.
  tree(x: number, z: number, height: number, spread: number, seed: number, y = 0) {
    const b = this.kit;
    const bark = this.day ? 0x5b4636 : 0x2b2f33;
    const fork = height * 0.42;
    b.box(x, y + fork / 2, z, 0.26, fork, 0.26, bark, "paint", 0, 0, true);
    const greens = this.day
      ? [0x5f7a1f, 0x7b8f26, 0x8f9a2c, 0x4f6a22, 0xa48f2a]
      : [0x2f5a5c, 0x3c6c6e, 0x27484f, 0x4a7c7a, 0x335f66];
    const n = this.low ? 4 : 6;
    for (let i = 0; i < n; i++) {
      const a = seed * 2.4 + (i * Math.PI * 2) / n;
      const r = spread * (0.45 + 0.2 * Math.sin(seed + i * 1.7));
      const cx = x + Math.cos(a) * r,
        cz = z + Math.sin(a) * r;
      const cy = y + height * (0.62 + 0.12 * Math.sin(i * 2.3 + seed));
      // Limb from the fork toward 80% of the clump centre. Euler YXZ turns +Y
      // onto the limb: pitch by rx toward +Z, then yaw by ry.
      const dx = (cx - x) * 0.8,
        dz = (cz - z) * 0.8,
        dy = (cy - fork - y) * 0.8;
      const len = Math.hypot(dx, dy, dz);
      const thick = 0.07 + 0.02 * (i % 2);
      b.box(x + dx / 2, y + fork + dy / 2, z + dz / 2, thick * 2, len, thick * 2, bark, "paint", 0, Math.atan2(dx, dz), true, Math.atan2(Math.hypot(dx, dz), dy));
      const s = spread * (0.55 + 0.15 * Math.cos(i * 3.1 + seed));
      this.leaf(cx, cy, cz, s, s * 0.78, s, greens[(i + seed) % greens.length]!);
    }
    const top = spread * 0.75;
    this.leaf(x, y + height * 0.86, z, top, top * 0.8, top, greens[(seed + 2) % greens.length]!);
    this.trees.push(new T.Vector4(x, z, spread * 1.25, height * 0.72));
  }
  walk(points: XZ[], count: number, y = 0, speed = 1.25) {
    this.routes.push({ points, y, count, speed });
  }
  tick(f: (t: number, dt: number) => void) {
    this.tickers.push(f);
  }
}

const font = (g: CanvasRenderingContext2D, size: number, weight = 700, serif = false) => {
  g.font = `${weight} ${size}px ${serif ? '"Hiragino Mincho ProN","Yu Mincho","Noto Serif JP",serif' : '"Hiragino Sans","Yu Gothic","Noto Sans JP",sans-serif'}`;
};
export const fill = (g: CanvasRenderingContext2D, color: string, x = 0, y = 0, w = 1000, h = 1000) => {
  g.fillStyle = color;
  g.fillRect(x, y, w, h);
};
export const write = (
  g: CanvasRenderingContext2D,
  s: string,
  x: number,
  y: number,
  size: number,
  color: string,
  align: CanvasTextAlign = "center",
  serif = false,
  max = 1000,
) => {
  font(g, size, serif ? 600 : 700, serif);
  g.fillStyle = color;
  g.textAlign = align;
  g.textBaseline = "middle";
  g.fillText(s, x, y, max);
};
export const vertical = (g: CanvasRenderingContext2D, s: string, x: number, y0: number, step: number, size: number, color: string, serif = false) => {
  Array.from(s).forEach((c, i) => write(g, c, x, y0 + i * step, size, color, "center", serif));
};
// Line roundel in the illustrated Metro style used by the game's platforms.
export const roundel = (g: CanvasRenderingContext2D, x: number, y: number, r: number, ring: string, code: string) => {
  g.fillStyle = "#fff";
  g.beginPath();
  g.arc(x, y, r, 0, Math.PI * 2);
  g.fill();
  g.lineWidth = r * 0.22;
  g.strokeStyle = ring;
  g.beginPath();
  g.arc(x, y, r * 0.86, 0, Math.PI * 2);
  g.stroke();
  write(g, code.slice(0, 1), x, y - r * 0.22, r * 0.62, "#1b2329");
  write(g, code.slice(1), x, y + r * 0.36, r * 0.46, "#1b2329");
};

// ---------------------------------------------------------------------------
// Higashi-ikebukuro: timber planters with flowers and shrubs on the boundary,
// benches and lamps beyond them, a brick parapet with railings at the front.
export function y10Boundary(s: Square) {
  const b = s.kit;
  const timber = 0x8d5a36,
    cap = 0xc49a6c,
    iron = 0x2c2a2a;
  const blooms = [0xf2b134, 0xe2603f, 0xf6e3c0, 0xc45a8a, 0xffd46a, 0x9a6ad0];
  const planter = (x: number, z: number, len: number, along: "x" | "z", k: number) => {
    const [w, d] = along === "z" ? [0.9, len] : [len, 0.9];
    b.box(x, 0.27, z, w, 0.54, d, timber);
    b.box(x, 0.56, z, w + 0.06, 0.05, d + 0.06, cap);
    b.box(x, 0.5, z, w - 0.12, 0.04, d - 0.12, 0x3b2a1e);
    for (let i = 0; i < Math.floor(len / 0.15); i++) {
      const t = -len / 2 + 0.075 + i * 0.15;
      const [sx, sz] = along === "z" ? [0.456, t] : [t, 0.456];
      for (const side of [-1, 1])
        b.box(x + (along === "z" ? side * sx : sx), 0.27, z + (along === "z" ? sz : side * sz), along === "z" ? 0.02 : 0.11, 0.5, along === "z" ? 0.11 : 0.02, 0x6e4329);
    }
    const n = Math.round(len * 2.2);
    for (let i = 0; i < n; i++) {
      const t = -len / 2 + (i + 0.5) * (len / n);
      const off = 0.22 * Math.sin(i * 2.7 + k);
      const px = along === "z" ? x + off : x + t,
        pz = along === "z" ? z + t : z + off;
      if (i % 5 === 2) s.leaf(px, 0.78, pz, 0.34, 0.3, 0.34, 0x5c7a28);
      else b.box(px, 0.62 + 0.04 * Math.sin(i), pz, 0.12, 0.12, 0.12, blooms[(i + k) % blooms.length]!, "paint", 0, i, true);
      if (i % 2) b.box(px, 0.57, pz + 0.1, 0.03, 0.14, 0.03, 0x41611f);
    }
  };
  for (const side of [-1, 1]) {
    for (let j = 0; j < 8; j++) planter(side * 14.45, 2 + j * 4, 4, "z", j + side);
    for (let j = 0; j <= 8; j++) b.box(side * 14.45, 0.33, j * 4, 0.96, 0.66, 0.14, cap);
    // Benches face the square from beyond the planters; lamps stand between.
    for (const z of [6, 14, 22, 30]) {
      const x = side * 15.4;
      b.box(x, 0.44, z, 0.46, 0.06, 1.8, 0xb07a4a);
      b.box(x + side * 0.24, 0.7, z, 0.06, 0.46, 1.8, 0xb07a4a, "paint", side * 0.12);
      for (const e of [-0.8, 0.8]) b.box(x, 0.22, z + e, 0.5, 0.44, 0.06, iron, "alloy");
    }
    for (const z of [2, 10, 18, 26]) lampY10(s, side * 15.2, z, -side);
  }
  // Brick parapet with a railing and flower troughs at the front edge.
  for (let x = -14; x < 14; x += 2) {
    b.box(x + 1, 0.32, 32.25, 2, 0.64, 0.5, 0x9c4f30);
    b.box(x + 1, 0.67, 32.25, 2.02, 0.07, 0.58, 0xc9a37a);
    b.box(x, 0.5, 32.25, 0.36, 1, 0.6, 0x8a4229);
    b.rod(x, 1.03, 32.25, 0.09, 0.06, 0xb88a3a);
  }
  b.box(0, 1.25, 32.25, 28, 0.05, 0.05, iron, "alloy");
  for (let x = -13.86; x < 14; x += 0.14) b.box(x, 0.95, 32.25, 0.022, 0.55, 0.022, iron, "alloy");
  planter(-8, 33.05, 6, "x", 3);
  planter(8, 33.05, 6, "x", 5);
  // Back edge: planters either side of the stair opening.
  for (const side of [-1, 1]) {
    const x0 = side * (GATE + 0.55),
      x1 = side * W;
    planter((x0 + x1) / 2, -0.45, Math.abs(x1 - x0), "x", side + 2);
  }
}

export function lampY10(s: Square, x: number, z: number, face: number) {
  const b = s.kit,
    iron = 0x2a2724;
  b.box(x, 0.18, z, 0.32, 0.36, 0.32, iron, "alloy");
  b.rod(x, 2.1, z, 0.055, 3.9, iron);
  for (let i = 0; i < 3; i++) b.rod(x, 0.6 + i * 1.25, z, 0.075, 0.06, 0xb08a42);
  b.box(x + face * 0.32, 3.95, z, 0.7, 0.05, 0.05, iron, "alloy", -face * 0.2);
  b.box(x + face * 0.62, 3.64, z, 0.3, 0.4, 0.3, 0xffd48a, "lit", 0, 0.78, true);
  b.box(x + face * 0.62, 3.88, z, 0.4, 0.08, 0.4, iron, "alloy", 0, 0.78);
  b.glow(x + face * 0.62, 3.64, z, 1.4, 1.4, 0xffc46a, 0.35);
  s.pool(x + face * 0.62, 3.6, z, -2.6);
  // A small hanging flower basket and a banner on every lamp.
  s.leaf(x - face * 0.25, 2.7, z, 0.3, 0.22, 0.3, 0x6d8a2a);
  b.box(x - face * 0.25, 2.62, z, 0.36, 0.18, 0.36, 0x6e4a2c, "paint", 0, 0, true);
}

// Return canopy over the stair head. Posts stand behind the boundary line.
function y10Canopy(s: Square) {
  const b = s.kit,
    copper = 0x8a5230;
  for (const side of [-1, 1]) {
    b.box(side * 2.95, 1.5, -0.3, 0.18, 3, 0.18, 0x2f2a26, "alloy");
    b.box(side * 2.95, 0.06, -0.3, 0.34, 0.12, 0.34, 0x8a8277);
  }
  b.box(0, 3.02, -0.5, 6.7, 0.14, 3.4, 0x9a6a44);
  b.box(0, 3.16, -0.5, 6.9, 0.12, 3.6, copper, "alloy");
  for (let i = -6; i <= 6; i++) b.box(i * 0.5, 2.93, -0.5, 0.06, 0.06, 3.3, 0x6e4529);
  for (const x of [-2, 0, 2]) {
    b.box(x, 2.94, 0.4, 0.22, 0.02, 0.22, 0xfff0c8, "lit");
    b.glow(x, 2.6, 0.4, 1.2, 0.9, 0xffd890, 0.28);
  }
  b.box(0, 3.33, 1.15, 6.4, 0.7, 0.12, copper, "alloy");
  s.sign(0, 3.33, 1.22, 6.2, 0.62, 0, (g, h) => {
    fill(g, "#f2ead8", 0, 0, 1000, h);
    fill(g, "#b68a3f", 0, h - 8, 1000, 8);
    roundel(g, 52, h / 2 - 3, 40, "#b68a3f", "Y10");
    write(g, "東池袋", 108, 38, 50, "#1d2328", "left");
    write(g, "Higashi-ikebukuro", 110, 79, 21, "#3a4248", "left");
    write(g, "地下鉄のりば ↓", 968, 36, 34, "#1d2328", "right");
    write(g, "Metro  ·  池袋へ戻る  Back to Ikebukuro", 968, 77, 19, "#7a5522", "right");
  }, 1024);
  // A slim pylon beside the stairs carries the line roundel in both directions.
  const px = -3.55;
  b.box(px, 1.9, -1.25, 0.5, 3.8, 0.3, 0x2f2a26, "alloy");
  for (const [z, ry] of [
    [-1.09, 0],
    [-1.41, Math.PI],
  ] as const)
    s.sign(px, 2.4, z, 0.44, 2.6, ry, (g, h) => {
      fill(g, "#f2ead8", 0, 0, 1000, h);
      roundel(g, 500, 520, 380, "#b68a3f", "Y10");
      vertical(g, "東池袋駅", 500, 1500, 900, 760, "#1d2328");
      write(g, "METRO", 500, h - 260, 210, "#7a5522");
    }, 128);
}

// Shopfront frame for one side. d is measured from the facade plane into the
// building; negative d stands proud of the facade toward the square.
const FACADE = 16.6;
export function frontage(s: Square, side: number) {
  const b = s.kit;
  const X = (d: number) => side * (FACADE + d);
  const ry = (-side * Math.PI) / 2;
  return {
    X,
    ry,
    box: (d: number, y: number, z: number, dx: number, h: number, dz: number, c: number, f: "paint" | "alloy" | "lit" | "glass" = "paint", tilt = 0) =>
      b.box(X(d), y, z, dx, h, dz, c, f, side * tilt),
    round: (d: number, y: number, z: number, r: number, h: number, c: number, f: "paint" | "alloy" | "lit" = "paint") =>
      b.box(X(d), y, z, r * 2, h, r * 2, c, f, 0, 0, true),
    sign: (d: number, y: number, z: number, w: number, h: number, draw: Draw, px = 512) => s.sign(X(d), y, z, w, h, ry, draw, px),
    glow: (d: number, y: number, z: number, w: number, h: number, c: number, o: number) => b.glow(X(d), y, z, w, h, c, o),
    // A disc facing the square (cylinder axis along x).
    disc: (d: number, y: number, z: number, r: number, thick: number, c: number, f: "paint" | "alloy" | "lit" = "paint") =>
      b.box(X(d), y, z, r * 2, thick, r * 2, c, f, Math.PI / 2, 0, true),
  };
}

// Upper storeys: block, cornice, varied windows and a roofline with clutter.
export function massing(
  s: Square,
  side: number,
  z0: number,
  z1: number,
  height: number,
  color: number,
  o: { trim: number; pitch?: number; bay?: number; arched?: boolean; boxes?: number; lit?: number },
) {
  const f = frontage(s, side);
  const zc = (z0 + z1) / 2,
    wz = z1 - z0,
    depth = 9;
  f.box(depth / 2, height / 2, zc, depth, height, wz, color);
  f.box(-0.12, 3.62, zc, 0.3, 0.2, wz, o.trim);
  f.box(-0.18, height - 0.2, zc, 0.42, 0.4, wz + 0.2, o.trim);
  f.box(-0.08, height - 0.55, zc, 0.24, 0.1, wz + 0.1, o.trim);
  const bay = o.bay ?? 1.7;
  const n = Math.max(1, Math.floor((wz - 0.8) / bay));
  for (let floor = 0; 4.6 + floor * 3 < height - 1.4; floor++) {
    const y = 5.3 + floor * 3;
    for (let i = 0; i < n; i++) {
      const z = zc + (i - (n - 1) / 2) * bay;
      const lit = Math.sin(i * 12.9 + floor * 7.3 + side * 3 + z0) > (o.lit ?? 0.55);
      f.box(-0.04, y, z, 0.1, 1.6, 0.95, 0x3a302a);
      // Pane and blind stand clear of the frame face (they were coplanar and flickered).
      f.box(-0.1, y, z, 0.04, 1.45, 0.8, lit ? 0xffcf8a : 0x4a5a66, lit ? "lit" : "glass");
      f.box(-0.12, y - 0.85, z, 0.24, 0.08, 1.05, o.trim);
      if (o.arched) f.box(-0.08, y + 0.9, z, 0.16, 0.22, 1.02, o.trim);
      if (!lit) f.box(-0.135, y + 0.45, z, 0.03, 0.5, 0.78, 0xe8dcc0);
      if ((i + floor) % 3 === 0) {
        f.box(-0.25, y - 0.72, z, 0.3, 0.2, 0.9, 0x7a4b2c);
        s.leaf(f.X(-0.3), y - 0.55, z, 0.42, 0.18, 0.18, [0xd9503a, 0xf0b13a, 0xe67fa0][(i + floor) % 3]!);
      }
    }
  }
  if (o.pitch) {
    // Tiled gable seen end-on: stacked courses stepping in toward the ridge.
    for (let k = 0; k < 6; k++) f.box(depth / 2, height + 0.25 + k * (o.pitch / 6), zc, depth + 0.4, o.pitch / 6, wz + 0.4 - k * (wz / 6.2), 0x4a3f3c);
  }
  for (let k = 0; k < (o.boxes ?? 2); k++) {
    const z = z0 + 1.5 + ((k * 3.7) % Math.max(1, wz - 3));
    f.box(3 + k * 1.7, height + 0.5, z, 1.2, 1, 0.8, 0xb9b2a6, "alloy");
    f.box(3 + k * 1.7, height + 0.5, z - 0.41, 0.8, 0.8, 0.02, 0x5d5a55, "alloy");
  }
}

// West hero: a brick bakery with bay windows of bread under a striped awning.
function bakery(s: Square, side: number, z0: number, z1: number) {
  const f = frontage(s, side);
  const zc = (z0 + z1) / 2,
    wz = z1 - z0;
  massing(s, side, z0, z1, 11.5, 0x9a4a30, { trim: 0xe8d6b4, arched: true, lit: 0.4 });
  f.box(-0.05, 1.8, zc, 0.12, 3.6, wz, 0x2f3a32);
  // Two bay windows full of loaves either side of the door.
  for (const dz of [-2.8, 2.8]) {
    const z = zc + dz;
    f.box(-0.45, 0.45, z, 0.9, 0.9, 3.4, 0x2f3a32);
    f.box(-0.45, 0.92, z, 0.98, 0.06, 3.5, 0xd8c39a);
    f.box(-0.5, 1.95, z, 0.04, 1.95, 3.3, 0xffd9a0, "lit");
    f.box(-0.9, 1.95, z, 0.05, 2.05, 3.3, 0xb7c6c4, "glass");
    for (const e of [-1.66, -0.55, 0.55, 1.66]) f.box(-0.9, 1.95, z + e, 0.08, 2.05, 0.07, 0x2f3a32);
    f.box(-0.45, 3.02, z, 0.98, 0.1, 3.5, 0x2f3a32);
    for (let r = 0; r < 3; r++) {
      const y = 1.12 + r * 0.55;
      f.box(-0.62, y, z, 0.5, 0.03, 3.1, 0xc49a6c);
      for (let k = 0; k < 8; k++) {
        const loaf = (k + r) % 3;
        s.kit.box(f.X(-0.64), y + 0.08, z - 1.35 + k * 0.38, 0.22 + 0.06 * loaf, 0.12 + 0.04 * (loaf === 1 ? 1 : 0), 0.3, [0xc77a2e, 0xa65a22, 0xe0a85a][loaf]!, "paint", 0, 0, true);
      }
    }
  }
  f.box(-0.1, 1.25, zc, 0.1, 2.5, 1.2, 0x5b3a22);
  // The door light stands proud of the door leaf (same front face before).
  f.box(-0.17, 1.6, zc, 0.04, 1.1, 0.7, 0xffd9a0, "lit");
  f.box(-0.16, 1.1, zc + 0.4, 0.08, 0.08, 0.08, 0xd8a648, "alloy");
  // Scalloped canvas awning, wound out at a shallow pitch.
  for (let k = 0; k < Math.floor(wz / 0.5); k++) {
    const z = z0 + 0.25 + k * 0.5;
    f.box(-0.75, 3.35, z, 1.5, 0.03, 0.5, k % 2 ? 0xf1e6cf : 0x2f5d4a, "paint", 0.34);
    f.box(-1.44, 2.98, z, 0.03, 0.26, 0.48, k % 2 ? 0xf1e6cf : 0x2f5d4a);
  }
  f.sign(-1.5, 2.98, zc, 2.8, 0.24, (g, h) => {
    fill(g, "#2f5d4a", 0, 0, 1000, h);
    write(g, "BOULANGERIE  ·  焼きたて", 500, h / 2, 54, "#f5ead2");
  }, 384);
  f.sign(-0.17, 4.25, zc, 5.6, 0.8, (g, h) => {
    fill(g, "#2b3a31", 0, 0, 1000, h);
    g.strokeStyle = "#d8b46a";
    g.lineWidth = 5;
    g.strokeRect(10, 10, 980, h - 20);
    write(g, "パン工房 こむぎ堂", 470, h * 0.42, 78, "#f7ecd0", "center", true);
    write(g, "KOMUGI BAKERY  ·  EST. 1962", 470, h * 0.8, 26, "#d8b46a");
    // A wheat sheaf ornament.
    g.strokeStyle = "#d8b46a";
    g.lineWidth = 4;
    for (let i = -2; i <= 2; i++) {
      g.beginPath();
      g.moveTo(905, 130);
      g.quadraticCurveTo(905 + i * 10, 70, 905 + i * 22, 30);
      g.stroke();
      g.fillStyle = "#e8c27a";
      g.beginPath();
      g.ellipse(905 + i * 22, 30, 7, 14, i * 0.3, 0, Math.PI * 2);
      g.fill();
    }
  }, 768);
  // Projecting bracket sign: a baguette and a cat.
  f.box(-0.5, 5.2, z1 - 1.5, 1.0, 0.05, 0.05, 0x2a2420, "alloy");
  f.sign(-0.95, 4.8, z1 - 1.5, 0.8, 0.72, (g, h) => {
    g.fillStyle = "#d8a648";
    g.beginPath();
    g.arc(500, h / 2, 440, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = "#2f3a32";
    g.beginPath();
    g.arc(500, h / 2, 400, 0, Math.PI * 2);
    g.fill();
    write(g, "パン", 500, h / 2 - 40, 300, "#f7ecd0", "center", true);
    write(g, "BREAD", 500, h / 2 + 230, 110, "#d8a648");
  }, 160);
}

// West corner: a second-hand bookshop in a timber townhouse with book wagons.
function oldBooks(s: Square, side: number, z0: number, z1: number) {
  const f = frontage(s, side);
  const zc = (z0 + z1) / 2,
    wz = z1 - z0;
  massing(s, side, z0, z1, 8.4, 0x3b2c24, { trim: 0x5a4334, pitch: 2.2, bay: 1.4, lit: 0.62 });
  // Timber lattice over the upper floor.
  for (let k = 0; k < Math.floor(wz / 0.18); k++) f.box(-0.12, 5.6, z0 + 0.1 + k * 0.18, 0.05, 2.6, 0.05, 0x6a4a34);
  // Tiled pent roof over the ground floor.
  for (let k = 0; k < 4; k++) f.box(-0.4 - k * 0.24, 3.75 - k * 0.08, zc, 0.3, 0.1, wz + 0.3, 0x4f4744, "paint", 0.3);
  f.box(-1.32, 3.5, zc, 0.1, 0.12, wz + 0.3, 0x3a3330);
  // Open sliding doors, warm interior shelves.
  f.box(0.6, 1.7, zc, 0.04, 3.2, wz - 0.4, 0xffc98a, "lit");
  for (let k = 0; k < Math.floor((wz - 0.6) / 0.9); k++) {
    const z = z0 + 0.6 + k * 0.9;
    f.box(0.4, 1.7, z, 0.36, 3.2, 0.06, 0x4a3022);
    for (let r = 0; r < 6; r++) f.box(0.42, 0.5 + r * 0.48, z + 0.45, 0.3, 0.3, 0.8, [0x6a2f2a, 0x2f4466, 0xa48a52, 0x3d5a3d][(r + k) % 4]!);
  }
  for (let k = 0; k < Math.floor(wz / 1.8); k++) {
    const z = z0 + 0.9 + k * 1.8;
    f.box(-0.02, 1.7, z, 0.12, 3.3, 0.1, 0x2a1d16);
  }
  // Noren and the hanging signboard.
  for (let k = 0; k < 4; k++) f.box(-0.08, 2.75, zc - 0.75 + k * 0.5, 0.02, 0.7, 0.46, 0x2c3e5a);
  f.sign(-0.1, 2.85, zc, 1.9, 0.5, (g, h) => {
    fill(g, "#2c3e5a", 0, 0, 1000, h);
    write(g, "古 書", 500, h / 2, 170, "#f2e8d2", "center", true);
  }, 256);
  f.box(-0.12, 4.25, zc, 0.2, 0.9, 4.4, 0x2a1d16);
  f.sign(-0.23, 4.25, zc, 4.2, 0.78, (g, h) => {
    fill(g, "#e9dcc0", 0, 0, 1000, h);
    write(g, "月光堂書店", 430, h * 0.46, 120, "#2a1d16", "center", true);
    write(g, "GEKKŌDŌ  BOOKS", 430, h * 0.86, 30, "#6a4a34");
    g.fillStyle = "#c9a24a";
    g.beginPath();
    g.arc(890, h / 2, 60, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = "#e9dcc0";
    g.beginPath();
    g.arc(915, h / 2 - 12, 54, 0, Math.PI * 2);
    g.fill();
  }, 768);
  // Hundred-yen book wagons on the pavement, books standing spine-out.
  for (let k = 0; k < 3; k++) {
    const z = z0 + 1.6 + k * ((wz - 3.2) / 2);
    f.box(-0.75, 0.45, z, 0.7, 0.5, 1.5, 0x7a4b2c);
    f.box(-0.75, 0.72, z, 0.74, 0.05, 1.54, 0x9a6a44);
    for (let r = 0; r < 2; r++)
      for (let i = 0; i < 22; i++)
        f.box(-0.6 - r * 0.3, 0.86, z - 0.68 + i * 0.064, 0.24, 0.2 + 0.05 * Math.sin(i * 2.1 + k + r), 0.05, [0x8b2f2f, 0x2f4f7b, 0xd8b45a, 0x3f6b45, 0xe9e1c8, 0x6a3a6a][(i * 5 + r + k) % 6]!, "paint", 0.15);
    for (const e of [-0.6, 0.6]) f.box(-0.75, 0.14, z + e, 0.18, 0.18, 0.05, 0x2a2420, "alloy", 0);
    f.sign(-1.11, 0.48, z, 0.5, 0.3, (g, h) => {
      fill(g, "#f4ead4", 0, 0, 1000, h);
      write(g, "100円", 500, h / 2, 330, "#a9402a");
    }, 96);
  }
}

// West entrance block: a letterpress studio in a black steel and glass box.
function letterpress(s: Square, side: number, z0: number, z1: number) {
  const f = frontage(s, side);
  const zc = (z0 + z1) / 2,
    wz = z1 - z0;
  massing(s, side, z0, z1, 9.6, 0xcfc6b6, { trim: 0x2a2a2a, bay: 2.2, lit: 0.45, boxes: 3 });
  f.box(0.3, 1.8, zc, 0.04, 3.4, wz - 0.4, 0xffe2b0, "lit");
  f.box(-0.1, 1.8, zc, 0.06, 3.5, wz - 0.3, 0x9fb4b8, "glass");
  for (let k = 0; k <= 4; k++) f.box(-0.12, 1.8, z0 + 0.2 + (k * (wz - 0.4)) / 4, 0.14, 3.6, 0.1, 0x1d1f20, "alloy");
  f.box(-0.12, 3.62, zc, 0.16, 0.12, wz, 0x1d1f20, "alloy");
  f.box(-0.12, 0.06, zc, 0.2, 0.12, wz, 0x1d1f20, "alloy");
  // A green door and a press visible through the glass.
  f.box(-0.13, 1.25, z1 - 1.2, 0.08, 2.5, 1.1, 0x23594a);
  f.box(0.1, 0.85, zc - 0.5, 1.1, 1.3, 1.6, 0x2a2a2a, "alloy");
  f.round(0.1, 1.7, zc - 0.5, 0.4, 0.2, 0x5a5a5a, "alloy");
  // Posters behind the glass.
  for (let k = 0; k < 3; k++)
    f.sign(0.26, 2.1, zc + 0.6 + k * 0.75 - 0.75, 0.6, 0.85, (g, h) => {
      fill(g, ["#e8c35a", "#d9503a", "#2f4f7b"][k]!, 0, 0, 1000, h);
      write(g, ["紙", "活", "字"][k]!, 500, h * 0.42, 560, "#f8f1e0", "center", true);
      write(g, ["PAPER", "PRESS", "TYPE"][k]!, 500, h * 0.86, 150, "#1d1f20");
    }, 128);
  f.sign(-0.2, 4.15, zc, 4.6, 0.55, (g, h) => {
    fill(g, "#1d1f20", 0, 0, 1000, h);
    write(g, "活版印刷 ことのは", 40, h / 2, 64, "#f2ead8", "left", true);
    write(g, "LETTERPRESS & PAPER", 960, h / 2, 34, "#e8c35a", "right");
  }, 768);
}

// Illustrated picture-book covers for display windows (all invented titles).
function covers(g: CanvasRenderingContext2D, h: number, seed: number, cols: number, rows: number, back: string) {
  fill(g, back, 0, 0, 1000, h);
  const titles = ["ねこのたび", "ほしのふね", "もりのパン", "あさのでんしゃ", "つきとほん", "あめのまち", "そらいろ", "ゆうやけ"];
  const palette = ["#e8b04a", "#d9503a", "#3f7a8a", "#6a9a4a", "#2f4f7b", "#c66a9a", "#f0e2c0", "#8a5a3a"];
  const cw = 1000 / cols,
    ch = h / rows;
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) {
      const k = (r * cols + c + seed) % palette.length;
      const x = c * cw + cw * 0.12,
        y = r * ch + ch * 0.1,
        w = cw * 0.76,
        hh = ch * 0.78;
      fill(g, "rgba(0,0,0,.25)", x + 6, y + 6, w, hh);
      fill(g, palette[k]!, x, y, w, hh);
      g.fillStyle = palette[(k + 3) % palette.length]!;
      g.beginPath();
      if (k % 3 === 0) g.arc(x + w * 0.5, y + hh * 0.42, w * 0.24, 0, Math.PI * 2);
      else if (k % 3 === 1) {
        g.moveTo(x + w * 0.2, y + hh * 0.66);
        g.lineTo(x + w * 0.5, y + hh * 0.22);
        g.lineTo(x + w * 0.8, y + hh * 0.66);
      } else {
        // A small cat silhouette.
        g.ellipse(x + w * 0.5, y + hh * 0.5, w * 0.22, hh * 0.13, 0, 0, Math.PI * 2);
        g.moveTo(x + w * 0.34, y + hh * 0.4);
        g.lineTo(x + w * 0.38, y + hh * 0.28);
        g.lineTo(x + w * 0.45, y + hh * 0.39);
        g.moveTo(x + w * 0.55, y + hh * 0.39);
        g.lineTo(x + w * 0.62, y + hh * 0.28);
        g.lineTo(x + w * 0.66, y + hh * 0.4);
      }
      g.fill();
      write(g, titles[(k + r) % titles.length]!, x + w / 2, y + hh * 0.86, Math.min(w * 0.16, hh * 0.12), "#1d2328", "center", true, w * 0.9);
    }
}

// East entrance block: a small white coffee roaster with a porthole window.
function roaster(s: Square, side: number, z0: number, z1: number) {
  const f = frontage(s, side);
  const zc = (z0 + z1) / 2,
    wz = z1 - z0;
  massing(s, side, z0, z1, 7.2, 0xe9e2d4, { trim: 0x2c4a66, bay: 2, lit: 0.3 });
  f.box(-0.08, 0.5, zc, 0.16, 1, wz, 0x2c4a66);
  // Serving hatch with a counter and menu boards.
  f.box(0.2, 1.9, zc - 1.2, 0.04, 1.3, 2.6, 0xffcf8a, "lit");
  f.box(-0.25, 1.22, zc - 1.2, 0.55, 0.07, 2.8, 0x8a5a36);
  for (let k = 0; k < 4; k++) f.round(-0.38, 1.33, zc - 2.2 + k * 0.6, 0.06, 0.12, 0xf3efe6);
  f.sign(0.17, 2.25, zc - 1.2, 2.2, 0.5, (g, h) => {
    fill(g, "#26302b", 0, 0, 1000, h);
    write(g, "ブレンド ¥450   カフェオレ ¥520", 500, h * 0.33, 62, "#f6f2e4");
    write(g, "BLEND · CAFÉ AU LAIT · TO GO", 500, h * 0.74, 46, "#e9c06a");
  }, 384);
  // Porthole window and a copper roaster flue.
  f.disc(-0.02, 2.2, zc + 1.9, 0.62, 0.1, 0x2c4a66, "alloy");
  f.disc(-0.06, 2.2, zc + 1.9, 0.49, 0.06, 0xffd59a, "lit");
  f.box(-0.3, 4.6, z0 + 0.6, 0.3, 8, 0.3, 0xb06a3a, "alloy");
  f.box(-0.3, 8.7, z0 + 0.6, 0.5, 0.3, 0.5, 0x7a4a2a, "alloy");
  // Striped awning and the name.
  for (let k = 0; k < Math.floor(wz / 0.45); k++) f.box(-0.6, 3.3, z0 + 0.22 + k * 0.45, 1.2, 0.03, 0.45, k % 2 ? 0xf4f1e8 : 0x2c4a66, "paint", 0.3);
  f.sign(-0.17, 4.25, zc, 4.4, 0.62, (g, h) => {
    fill(g, "#f4f1e8", 0, 0, 1000, h);
    // Lighthouse mark.
    g.fillStyle = "#2c4a66";
    g.beginPath();
    g.moveTo(70, h - 15);
    g.lineTo(95, 30);
    g.lineTo(125, 30);
    g.lineTo(150, h - 15);
    g.fill();
    fill(g, "#d9503a", 92, 60, 36, 18);
    write(g, "珈琲 灯台", 560, h * 0.4, 84, "#2c4a66", "center", true);
    write(g, "LIGHTHOUSE COFFEE ROASTERS", 560, h * 0.82, 28, "#d9503a");
  }, 768);
}

// East hero: a picture-book shop with a great round window and a gable.
function pictureBooks(s: Square, side: number, z0: number, z1: number) {
  const f = frontage(s, side);
  const zc = (z0 + z1) / 2,
    wz = z1 - z0;
  const sage = 0x6f8f78,
    cream = 0xf1e6cc,
    wood = 0x7a4b2c;
  massing(s, side, z0, z1, 9.2, sage, { trim: cream, bay: 1.9, lit: 0.35, boxes: 1 });
  // Gable front: stepped boards, a carved bargeboard and an attic lamp.
  for (let k = 0; k < 7; k++) f.box(-0.05, 9.4 + k * 0.42, zc, 0.3, 0.42, wz - k * (wz / 7.4), k % 2 ? sage : 0x5f7f68);
  for (const e of [-1, 1])
    for (let k = 0; k < 7; k++) f.box(-0.25, 9.5 + k * 0.42, zc + e * (wz / 2 - k * (wz / 14.8) - 0.1), 0.12, 0.5, 0.9, cream);
  f.disc(-0.2, 11.2, zc, 0.5, 0.2, cream);
  f.disc(-0.26, 11.2, zc, 0.36, 0.06, 0xffd59a, "lit");
  // The round window: a ring frame around an illustrated display.
  const r = 1.45;
  for (let k = 0; k < 24; k++) {
    const a = (k / 24) * Math.PI * 2;
    s.kit.box(f.X(-0.12), 2.05 + Math.sin(a) * r, zc + Math.cos(a) * r, 0.2, 0.42, 0.2, wood, "paint", 0, 0, false, -a);
  }
  f.box(0.15, 2.05, zc, 0.04, 2.9, 2.9, 0xffd59a, "lit");
  f.sign(-0.04, 2.05, zc, 2.76, 2.76, (g, h) => {
    g.save();
    g.beginPath();
    g.arc(500, h / 2, 498, 0, Math.PI * 2);
    g.clip();
    covers(g, h, 1, 3, 3, "#ffe7bd");
    g.restore();
  }, 512);
  // Side display windows with tables of books.
  for (const e of [-1, 1]) {
    const z = zc + e * 3.6;
    f.box(0.2, 1.7, z, 0.04, 2.6, 2.6, 0xffdcaa, "lit");
    f.sign(0.17, 1.95, z, 2.4, 1.5, (g, h) => covers(g, h, 3 + e, 4, 2, "#fff0d6"), 384);
    f.box(-0.04, 1.7, z, 0.05, 2.7, 2.7, 0xa9c0c0, "glass");
    f.box(-0.1, 0.38, z, 0.22, 0.76, 2.8, wood);
    f.box(-0.1, 3.08, z, 0.22, 0.16, 2.8, wood);
    for (const q of [-1.38, 1.38]) f.box(-0.1, 1.7, z + q, 0.22, 2.7, 0.1, wood);
    // Low book tables on the pavement.
    f.box(-0.75, 0.55, z, 0.8, 0.06, 1.8, 0xb07a4a);
    for (const q of [-0.8, 0.8]) f.box(-0.75, 0.27, z + q, 0.7, 0.54, 0.05, wood);
    for (let k = 0; k < 6; k++) f.box(-0.75, 0.6, z - 0.75 + k * 0.3, 0.32 + 0.04 * (k % 2), 0.04, 0.24, [0xe8b04a, 0xd9503a, 0x3f7a8a, 0x6a9a4a, 0xc66a9a, 0x2f4f7b][k]!);
  }
  f.box(-0.25, 3.62, zc, 0.5, 0.06, wz, cream);
  f.sign(-0.2, 4.35, zc, 5.4, 1.0, (g, h) => {
    fill(g, "#f1e6cc", 0, 0, 1000, h);
    g.fillStyle = "#6f8f78";
    for (let i = 0; i < 5; i++) {
      g.beginPath();
      g.moveTo(60 + i * 30, h - 10);
      g.lineTo(80 + i * 30, 40 + (i % 2) * 30);
      g.lineTo(100 + i * 30, h - 10);
      g.fill();
    }
    write(g, "絵本の森", 560, h * 0.4, 96, "#3e5a48", "center", true);
    write(g, "PICTURE BOOK FOREST", 560, h * 0.8, 32, "#b8462c");
  }, 768);
  // Hanging bracket sign shaped like an open book.
  f.box(-0.6, 5.3, z1 - 1.5, 1.2, 0.05, 0.05, 0x2a2420, "alloy");
  f.sign(-1.1, 4.85, z1 - 1.5, 0.9, 0.62, (g, h) => {
    g.fillStyle = "#f1e6cc";
    g.beginPath();
    g.moveTo(20, 80);
    g.quadraticCurveTo(250, 0, 500, 90);
    g.quadraticCurveTo(750, 0, 980, 80);
    g.lineTo(980, h - 20);
    g.quadraticCurveTo(750, h - 100, 500, h - 10);
    g.quadraticCurveTo(250, h - 100, 20, h - 20);
    g.fill();
    write(g, "えほん", 500, h / 2, 190, "#3e5a48", "center", true);
  }, 160);
}

// East corner: an art deco patisserie with tiled piers and cake cases.
function patisserie(s: Square, side: number, z0: number, z1: number) {
  const f = frontage(s, side);
  const zc = (z0 + z1) / 2,
    wz = z1 - z0;
  const tile = 0xd9a49a,
    trim = 0xf6efe4,
    gold = 0xc99a3e;
  massing(s, side, z0, z1, 12.5, tile, { trim, bay: 1.5, lit: 0.5, arched: true });
  for (let k = 0; k <= 5; k++) {
    const z = z0 + 0.2 + (k * (wz - 0.4)) / 5;
    f.box(-0.12, 6.2, z, 0.28, 12.4, 0.36, trim);
    f.box(-0.2, 12.7, z, 0.32, 0.8, 0.5, gold, "alloy");
  }
  for (let k = 0; k < 5; k++) {
    const z = z0 + 0.2 + ((k + 0.5) * (wz - 0.4)) / 5;
    const w = (wz - 0.4) / 5 - 0.4;
    f.box(0.3, 1.75, z, 0.04, 2.6, w, 0xffe6c4, "lit");
    f.box(-0.04, 1.75, z, 0.05, 2.7, w, 0xc0cccc, "glass");
    // Cake cases: tiers of pastries under glass.
    f.box(-0.3, 0.5, z, 0.6, 1, w, 0xf6efe4);
    f.box(-0.3, 1.08, z, 0.6, 0.15, w, 0xffe6c4, "lit");
    for (let i = 0; i < 5; i++) {
      const cz = z - w / 2 + 0.2 + (i * (w - 0.4)) / 4;
      f.round(-0.3, 1.25, cz, 0.11, 0.16, [0xf5d3dc, 0xf6efe4, 0x8a4a2a, 0xe8c06a, 0xf2a0a8][(i + k) % 5]!);
      f.round(-0.3, 1.36, cz, 0.03, 0.05, 0xc8202a);
    }
    for (let i = 0; i < 4; i++) f.round(-0.2, 1.75, z - w / 2 + 0.3 + i * ((w - 0.6) / 3), 0.13, 0.22, [0xf6efe4, 0xf5d3dc, 0xe8c06a][(i + k) % 3]!);
    // Scalloped awning above every bay.
    for (let i = 0; i < 4; i++) {
      const az = z - w / 2 + (i + 0.5) * (w / 4);
      const c = i % 2 ? 0xf6efe4 : 0xd16a7a;
      f.box(-0.65, 3.35, az, 1.3, 0.03, w / 4, c, "paint", 0.32);
      f.disc(-1.28, 3.0, az, w / 8, 0.03, c);
    }
  }
  f.sign(-0.25, 4.3, zc, 6.4, 0.8, (g, h) => {
    fill(g, "#f6efe4", 0, 0, 1000, h);
    g.strokeStyle = "#c99a3e";
    g.lineWidth = 6;
    g.strokeRect(12, 12, 976, h - 24);
    write(g, "洋菓子 ゆうやけ", 500, h * 0.42, 80, "#8a3a3a", "center", true);
    write(g, "PÂTISSERIE  YŪYAKE  ·  CAKES & TEA", 500, h * 0.8, 26, "#c99a3e");
  }, 768);
  // Vertical blade sign near the corner, readable down the square.
  const bz = Math.min(z1 - 0.4, 31.6);
  f.box(-0.9, 7, bz, 1.5, 4.6, 0.16, 0x8a3a3a);
  for (const [dz, ry] of [
    [0.09, 0],
    [-0.09, Math.PI],
  ] as const)
    s.sign(f.X(-0.9), 7, bz + dz, 1.36, 4.4, ry, (g, h) => {
      fill(g, "#8a3a3a", 0, 0, 1000, h);
      g.strokeStyle = "#e9c06a";
      g.lineWidth = 16;
      g.strokeRect(30, 30, 940, h - 60);
      vertical(g, "ゆうやけ", 500, 500, 700, 560, "#fff1dc", true);
      write(g, "CAKES", 500, h - 230, 230, "#e9c06a");
    }, 160);
  for (let k = 0; k < 6; k++) f.box(-1.68, 4.95 + k * 0.85, bz, 0.06, 0.12, 0.12, 0xffd59a, "lit");
}

// A two-section low-floor tram that glides along the lawn track every half
// minute, alternating direction and track. Built about its own origin.
function streetTram(s: Square) {
  const b = new Kit({ ...s.spec, width: 31 }, false);
  const rose = 0xc8506a,
    white = 0xf4efe6,
    dark = 0x22262a;
  for (const [x0, len] of [
    [-6.6, 6.5],
    [0.1, 6.5],
  ] as const) {
    const x = x0 + len / 2;
    b.box(x, 0.75, 0, len, 1.1, 2.4, rose);
    b.box(x, 0.24, 0, len - 0.4, 0.2, 2.2, dark, "alloy");
    b.box(x, 2.0, 0, len, 1.4, 2.42, 0x2d3d48, "glass");
    b.box(x, 2.0, 0, len - 0.1, 1.3, 2.3, 0xffd6a0, "lit");
    for (let k = 0; k < 5; k++) b.box(x - len / 2 + 0.3 + k * ((len - 0.6) / 4), 2.0, 0, 0.12, 1.42, 2.46, white);
    b.box(x, 2.85, 0, len, 0.3, 2.42, white);
    b.box(x, 3.05, 0, len - 0.3, 0.14, 2.2, 0xd8d4cc, "alloy");
    b.box(x, 1.35, 0, len + 0.02, 0.06, 2.46, 0xe9c06a, "alloy");
    // Doors: a pale panel on each side.
    for (const side of [-1, 1]) b.box(x, 1.3, side * 1.22, 1.2, 2.1, 0.04, 0xe8ece8, "alloy");
  }
  b.box(0, 1.7, 0, 0.5, 2.6, 2.2, 0x2a2a2a);
  for (const end of [-1, 1]) {
    const x = end * 6.65;
    b.box(x, 1.6, 0, 0.3, 2.9, 2.3, white);
    b.box(x + end * 0.16, 2.2, 0, 0.05, 1.1, 1.9, 0x2d3d48, "glass");
    b.box(x + end * 0.18, 2.95, 0, 0.04, 0.3, 1.5, 0x161616);
    for (const z of [-0.8, 0.8]) {
      b.box(x + end * 0.19, 0.85, z, 0.04, 0.16, 0.3, end > 0 ? 0xfff4d0 : 0xff5040, "lit");
      b.glow(x + end * 0.3, 0.85, z, 0.7, 0.5, end > 0 ? 0xfff0c0 : 0xff6040, 0.5);
    }
  }
  // Diamond pantograph.
  b.box(-1.6, 3.2, 0, 1.4, 0.12, 1.2, dark, "alloy");
  for (const s2 of [-1, 1]) {
    b.box(-1.6 + s2 * 0.35, 3.7, 0, 0.04, 1.0, 1.0, dark, "alloy", s2 * 0.6);
    b.box(-1.6, 4.3, s2 * 0.0, 0.08, 0.04, 1.5, 0x777777, "alloy");
  }
  const tram = b.build();
  tram.name = "arrival · tram";
  s.root.add(tram);
  s.tick((t) => {
    const period = 34,
      cycle = Math.floor(t / period),
      u = (t % period) / period;
    const dir = cycle % 2 ? -1 : 1;
    // Ease in and out of a gentle cruise across the vista.
    const x = -95 + 190 * T.MathUtils.smootherstep(u, 0.05, 0.85);
    tram.position.set(dir * x, 0, dir > 0 ? 39.2 : 40.8);
    tram.rotation.y = dir > 0 ? 0 : Math.PI;
    tram.visible = Math.abs(x) < 92;
  });
}

// The far side of the tram street: a skybridge between two mid-rise blocks
// frames a tiered tower with an observation crown.
function y10Vista(s: Square) {
  const b = s.kit,
    k = s.skyline;
  // Lawn-bed track, rails and the overhead line.
  for (const zc of [39.2, 40.8]) {
    for (const e of [-0.72, 0.72]) b.box(0, 0.04, zc + e, 160, 0.06, 0.07, 0x9a9a94, "alloy");
    b.box(0, 5.6, zc, 160, 0.025, 0.025, 0x2a2a2a, "alloy");
  }
  for (const x of [-46, -22, 22, 46]) {
    b.rod(x, 3, 38.05, 0.11, 6, 0x5a5550);
    b.box(x, 5.75, 39.4, 0.08, 0.08, 2.8, 0x5a5550, "alloy");
    b.rod(x, 3, 41.95, 0.11, 6, 0x5a5550);
    b.box(x, 5.75, 40.6, 0.08, 0.08, 2.8, 0x5a5550, "alloy");
  }
  // A tram stop island with a small shelter, off to the left.
  b.box(-30, 0.15, 37.4, 16, 0.3, 1.8, 0xb0a28c);
  b.box(-30, 2.6, 37.1, 5, 0.1, 1.6, 0x8a5230, "alloy");
  for (const x of [-32.3, -27.7]) b.box(x, 1.4, 36.6, 0.1, 2.4, 0.1, 0x2f2a26, "alloy");
  s.sign(-30, 2.95, 37.92, 2.6, 0.5, Math.PI, (g, h) => {
    fill(g, "#f2ead8", 0, 0, 1000, h);
    write(g, "電停  本の森前", 500, h * 0.4, 120, "#1d2328", "center", true);
    write(g, "TRAM STOP  ·  HON-NO-MORI", 500, h * 0.82, 60, "#c8506a");
  }, 256);
  // Far pavement trees and lamp posts.
  for (const x of [-30, -19, -9.5, 9.5, 19, 30]) s.tree(x, 46.6, 7 + (Math.abs(x) % 3), 2.6, Math.round(Math.abs(x)));
  for (const x of [-14, 14, -36, 36]) lampY10(s, x, 35.02, 1);
  // Mid-rise blocks either side of the bridge. Shopfronts glow at street level.
  k.add(-24, 0, 57, 32, 23, 14, 0x9a7f6a, 0);
  k.add(-24, 23, 57, 32.5, 1.2, 14.5, 0xe2d3b8, 1);
  k.add(-24, 0, 49.95, 32, 4.2, 0.2, 0xffc77a, 2);
  k.add(-9.2, 0, 57, 2.4, 26, 15, 0xd8c8b0, 1);
  k.add(23, 0, 57, 30, 19, 14, 0x7f8f96, 0);
  k.add(23, 19, 57, 30.5, 1, 14.5, 0xe2d3b8, 1);
  k.add(23, 0, 49.95, 30, 4.2, 0.2, 0xffc77a, 2);
  k.add(9.2, 0, 57, 2.4, 22, 15, 0xd8c8b0, 1);
  // The skybridge: glass tube on a deep truss with lit ribs.
  k.add(0, 11.2, 55.5, 16, 0.9, 3.6, 0xb7a890, 1);
  k.add(0, 12.1, 55.5, 16, 2.8, 3.4, 0x8fb0c0, 3);
  k.add(0, 14.9, 55.5, 16.2, 0.5, 3.8, 0xd8c8b0, 1);
  for (let i = -4; i <= 4; i++) k.add(i * 1.9, 12.1, 53.75, 0.16, 2.8, 0.14, 0xe8dcc0, 1);
  k.add(0, 11.6, 53.65, 16, 0.18, 0.1, 0xffc77a, 2);
  s.sign(0, 13.5, 53.6, 6.4, 0.9, Math.PI, (g, h) => {
    fill(g, "#e8dcc0", 0, 0, 1000, h);
    write(g, "サンセット・ブリッジ", 500, h * 0.42, 80, "#5a3a2a", "center", true);
    write(g, "SUNSET BRIDGE", 500, h * 0.82, 34, "#a9402a");
  }, 768);
  // The tiered tower: podium, three setbacks, an observation crown and masts.
  const tx = 3,
    tz = 132;
  k.add(tx, 0, tz, 60, 15, 40, 0xa08a78, 0);
  k.add(tx, 15, tz, 61, 1.2, 41, 0xe2d3b8, 1);
  k.add(tx, 16, tz, 32, 30, 23, 0x5e6878, 0);
  k.add(tx, 46, tz, 27, 17, 19.5, 0x667080, 0);
  k.add(tx, 63, tz, 21.5, 9, 16, 0x707a8a, 0);
  for (const [y, w, d] of [
    [46, 33, 24],
    [63, 28, 20.5],
    [72, 22.5, 17],
  ] as const) {
    k.add(tx, y - 0.6, tz, w, 0.7, d, 0xe2d3b8, 1);
  }
  k.add(tx, 72.2, tz, 22, 3.2, 16.5, 0xffd08a, 2);
  k.add(tx, 75.4, tz, 23, 1.1, 17.5, 0xd8c8b0, 1);
  for (const dx of [-6, -2, 2, 6]) k.add(tx + dx, 16, tz - 11.8, 0.6, 30, 0.6, 0xd8c8b0, 4);
  k.add(tx - 4, 76.5, tz, 0.5, 9, 0.5, 0xb8b0a0, 1);
  k.add(tx + 5, 76.5, tz + 2, 0.4, 6, 0.4, 0xb8b0a0, 1);
  // Surrounding towers and the urban horizon either side.
  const backdrop: [number, number, number, number, number, number][] = [
    [-48, 110, 22, 18, 44, 0x8a7a70],
    [-30, 92, 16, 14, 31, 0x9a8a7a],
    [36, 100, 20, 16, 39, 0x7a8590],
    [54, 120, 22, 18, 52, 0x8a8a8a],
    [-62, 70, 18, 20, 26, 0x9b8a7a],
    [64, 72, 18, 18, 24, 0xa08a78],
    [-18, 160, 30, 20, 34, 0x8c8a90],
    [30, 165, 26, 20, 40, 0x8a8f98],
  ];
  for (const [x, z, w, d, h, c] of backdrop) {
    k.add(x, 0, z, w, h, d, c, 0);
    k.add(x, h, z, w + 0.4, 0.8, d + 0.4, 0xe2d3b8, 1);
  }
  // Side and rear backdrops above the shop rooftops.
  for (const side of [-1, 1]) {
    k.add(side * 31, 0, 6, 12, 18, 16, 0x9a8676, 0);
    k.add(side * 34, 0, 26, 12, 24, 14, side < 0 ? 0x8a7f80 : 0x7e8a8e, 0);
    k.add(side * 30, 0, -12, 14, 15, 12, 0xa08a78, 0);
    k.add(side * 15, 0, -10, 18, 10, 12, side < 0 ? 0xb09a86 : 0x998a7c, 0);
    k.add(side * 15, 0, -4.05, 18, 3.4, 0.2, 0xffc77a, 2);
  }
  k.add(0, 0, -24, 20, 16, 12, 0x8f8078, 0);
}

function higashiIkebukuro(s: Square) {
  y10Boundary(s);
  y10Canopy(s);
  tramCafe(s);
  letterpress(s, -1, -1.5, 7.5);
  bakery(s, -1, 7.5, 18.5);
  oldBooks(s, -1, 18.5, 32.5);
  roaster(s, 1, -1.5, 7.5);
  pictureBooks(s, 1, 7.5, 18.5);
  patisserie(s, 1, 18.5, 32.5);
  y10Vista(s);
  streetTram(s);
  flock(s);
  // Canopy trees on the pavements behind the planters.
  // Canopy trees on the pavements behind the planters, between shop signs.
  for (const side of [-1, 1]) for (const z of [7.5, 20.2]) s.tree(side * 15.75, z, 7.2, 1.7, Math.round(z) + side * 5 + 9);
  s.walk(
    [
      [-11, 5.5],
      [11, 5.5],
      [11.4, 27.4],
      [-11.4, 27.4],
    ],
    s.low ? 3 : 6,
  );
  s.walk(
    [
      [-44, 33.85],
      [44, 33.85],
      [44, 34.45],
      [-44, 34.45],
    ],
    s.low ? 2 : 4,
  );
}

// The retired streetcar on the island now sells coffee and second-hand books.
function tramCafe(s: Square) {
  const b = s.kit;
  const cream = 0xefe0bd,
    red = 0xa9402a,
    gold = 0xd8a648,
    dark = 0x2a2420,
    warm = 0xffc77a;
  const z0 = 9.8,
    z1 = 18.2,
    zc = 14,
    len = z1 - z0;
  // Plinth and deck.
  b.box(0, 0.2, zc, 7.2, 0.4, 10, 0x9b8a74);
  b.box(0, 0.42, zc, 7.3, 0.05, 10.1, 0xc7b393);
  for (let i = 0; i < 24; i++) b.box(-3.45 + i * 0.3, 0.452, zc, 0.27, 0.02, 9.9, i % 3 ? 0x8a5a36 : 0x7c4f30);
  b.box(0, 0.06, zc, 7.5, 0.12, 10.3, 0x6d655c);
  // Ballast, sleepers and rails under the car.
  b.box(0, 0.48, zc, 2.2, 0.06, 9.6, 0x6f665c);
  for (let z = z0 - 0.1; z <= z1 + 0.1; z += 0.6) b.box(0, 0.53, z, 2.1, 0.06, 0.22, 0x4a3a2c);
  for (const x of [-0.72, 0.72]) b.box(x, 0.6, zc, 0.07, 0.08, 9.6, 0x8a8a86, "alloy");
  // Bogies and wheels.
  for (const z of [11.4, 16.6]) {
    b.box(0, 0.78, z, 1.9, 0.3, 2.2, dark, "alloy");
    for (const dz of [-0.7, 0.7]) for (const x of [-0.8, 0.8]) b.box(x, 0.72, z + dz, 0.5, 0.12, 0.5, 0x3a3634, "alloy", Math.PI / 2, 0, true);
  }
  // Body: lower panel, belt line, window band and letterboard.
  b.box(0, 1.35, zc, 2.5, 0.9, len, red);
  b.box(0, 1.84, zc, 2.54, 0.08, len + 0.04, gold, "alloy");
  b.box(0, 1.03, zc, 2.56, 0.08, len + 0.02, 0x3a2a24);
  b.box(0, 2.95, zc, 2.5, 0.42, len, cream);
  b.box(0, 3.18, zc, 2.54, 0.05, len + 0.04, gold, "alloy");
  // Roof: curved by three stepped layers, a clerestory and ventilators.
  b.box(0, 3.25, zc, 2.42, 0.1, len - 0.1, 0x6b625a);
  b.box(0, 3.33, zc, 2.1, 0.08, len - 0.3, 0x5c544d);
  b.box(0, 3.42, zc, 1.3, 0.14, len - 1.2, 0x4e4741);
  for (let z = z0 + 1.4; z < z1 - 1; z += 1.1) b.box(0, 3.54, z, 0.4, 0.1, 0.4, 0x3d3733, "alloy");
  // Trolley pole and its base.
  b.box(0, 3.58, 16.2, 0.5, 0.1, 0.5, dark, "alloy");
  b.box(0, 4.12, 14.4, 0.06, 0.06, 3.8, dark, "alloy", 0, 0, false, 0.28);
  b.box(0, 4.62, 12.6, 0.18, 0.1, 0.12, 0x6a6a6a, "alloy");
  // Windows down both sides: warm interior, book spines, cafe curtains.
  const spines = [0x8b2f2f, 0x2f4f7b, 0xd8b45a, 0x3f6b45, 0xe9e1c8, 0x6a3a6a, 0xc36a2c];
  for (const side of [-1, 1]) {
    const x = side * 1.26;
    for (let i = 0; i < 7; i++) {
      const z = z0 + 0.75 + i * ((len - 1.5) / 6);
      const door = side > 0 && i === 3;
      if (door) {
        b.box(x, 1.95, z, 0.05, 2.1, 0.95, warm, "lit");
        b.box(x + side * 0.02, 1.95, z - 0.52, 0.07, 2.2, 0.08, dark);
        b.box(x + side * 0.02, 1.95, z + 0.52, 0.07, 2.2, 0.08, dark);
        for (let st = 0; st < 2; st++) b.box(x + side * (0.2 + st * 0.3), 0.8 - st * 0.17, z, 0.3, 0.07, 0.9, 0x6b5a48, "alloy");
        continue;
      }
      b.box(x, 2.32, z, 0.04, 0.78, 0.88, warm, "lit");
      b.box(x + side * 0.015, 2.66, z, 0.05, 0.12, 0.9, i % 2 ? 0xc8553a : 0xe9c06a);
      for (let k = 0; k < 9; k++)
        b.box(x + side * 0.01, 2.05, z - 0.36 + k * 0.09, 0.04, 0.2 + 0.05 * Math.sin(k * 3 + i), 0.07, spines[(k + i) % spines.length]!);
      for (const e of [-0.49, 0.49]) b.box(x + side * 0.02, 2.4, z + e, 0.05, 1.05, 0.08, cream);
    }
    b.box(x + side * 0.03, 2.73, zc, 0.04, 0.04, len, gold, "alloy");
  }
  // Rounded ends with headlamps, number boards and destination blinds.
  for (const end of [-1, 1]) {
    const z = end < 0 ? z0 : z1;
    const out = (d: number) => z + end * d;
    b.box(0, 1.35, out(0.1), 2.3, 0.9, 0.2, red);
    b.box(0, 1.35, out(0.22), 1.8, 0.88, 0.1, red);
    b.box(0, 2.4, out(0.08), 2.3, 1.0, 0.16, cream);
    b.box(0, 2.38, out(0.17), 1.7, 0.72, 0.04, warm, "lit");
    b.box(0, 2.38, out(0.19), 0.06, 0.74, 0.04, cream);
    b.box(0, 3.0, out(0.12), 2.2, 0.38, 0.12, cream);
    b.box(0, 1.6, out(0.29), 0.3, 0.06, 0.3, 0xfff4cc, "lit", 0, 0, true, Math.PI / 2);
    b.glow(0, 1.6, out(0.4), 0.8, 0.8, 0xffe0a0, 0.4);
    b.box(0, 0.92, out(0.3), 2.2, 0.14, 0.16, dark, "alloy");
    s.sign(0, 3.0, out(0.19), 1.6, 0.3, end < 0 ? Math.PI : 0, (g, h) => {
      fill(g, "#1c1a18", 0, 0, 1000, h);
      write(g, end < 0 ? "本と珈琲" : "喫茶 電停", 330, h / 2, 120, "#ffe9b5", "center", true);
      write(g, end < 0 ? "BOOK CAFE" : "TRAM CAFE", 790, h / 2, 70, "#f5c26a");
    }, 384);
    s.sign(0.62, 1.32, out(0.28), 0.42, 0.26, end < 0 ? Math.PI : 0, (g, h) => {
      fill(g, "#f4ecd8", 0, 0, 1000, h);
      write(g, "33", 500, h / 2 + 10, 420, "#a9402a");
    }, 96);
  }
  // Awning on the door side and tables on the other.
  for (let i = 0; i < 9; i++) b.box(2.0, 2.98, 12.2 + i * 0.4, 1.45, 0.03, 0.4, i % 2 ? 0xf3e7cc : 0xb8462c, "paint", -0.32);
  b.box(2.69, 2.66, 13.8, 0.04, 0.2, 3.6, 0xb8462c, "paint");
  for (const z of [12.05, 15.55]) b.box(2.4, 2.86, z, 0.9, 0.025, 0.025, 0x2a2420, "alloy", -0.32);
  for (const z of [10.6, 13.2, 15.8, 18.1]) {
    if (z === 18.1) continue;
    const x = -2.55;
    b.box(x, 0.48 + 0.36, z, 0.05, 0.72, 0.05, dark, "alloy");
    b.box(x, 1.2, z, 0.66, 0.03, 0.66, 0xd9c7a2, "paint", 0, 0, true);
    for (const dz of [-0.55, 0.55]) {
      b.box(x, 0.92, z + dz, 0.4, 0.04, 0.4, 0xa66a3a);
      b.box(x, 1.18, z + dz + Math.sign(dz) * 0.2, 0.4, 0.5, 0.04, 0xa66a3a);
      b.box(x, 0.69, z + dz, 0.04, 0.46, 0.04, dark, "alloy");
    }
    b.rod(x, 1.9, z, 0.022, 2.8, 0x5b4a3a);
    b.box(x, 3.05, z, 1.9, 0.07, 1.9, z === 13.2 ? 0xe6d3a8 : 0xb8462c, "paint", 0, 0, true);
    b.box(x, 3.12, z, 1.1, 0.07, 1.1, z === 13.2 ? 0xb8462c : 0xefe0bd, "paint", 0, 0, true);
    b.box(x, 1.28, z, 0.08, 0.1, 0.08, 0xf7f3e8, "paint", 0, 0, true);
  }
  // Book carts and a chalkboard under the awning.
  for (const [z, w] of [
    [12.0, 1.3],
    [17.4, 1.1],
  ] as const) {
    const x = 2.75;
    b.box(x, 0.75, z, 0.62, 0.62, w, 0x7a4b2c);
    for (let r = 0; r < 2; r++)
      for (let k = 0; k < Math.floor(w / 0.06); k++)
        b.box(x - 0.14 + r * 0.26, 1.2, z - w / 2 + 0.05 + k * 0.06, 0.22, 0.22 + 0.06 * Math.sin(k * 1.9 + r), 0.05, spines[(k * 3 + r) % spines.length]!, "paint", 0.18 * (r - 0.5));
    for (const dz of [-w / 2 + 0.1, w / 2 - 0.1]) b.box(x + 0.33, 0.6, z + dz, 0.28, 0.05, 0.28, dark, "alloy", Math.PI / 2, 0, true);
  }
  // Chalkboard on the rear deck facing the stairs.
  b.box(-1.9, 1.05, 9.25, 0.9, 1.2, 0.06, 0x7a4b2c);
  for (const x of [-2.3, -1.5]) b.box(x, 0.75, 9.35, 0.05, 0.62, 0.05, 0x5b3a22);
  s.sign(-1.9, 1.05, 9.2, 0.8, 1.08, Math.PI, (g, h) => {
    fill(g, "#26302b", 0, 0, 1000, h);
    write(g, "本日の珈琲", 500, 170, 130, "#f6f2e4", "center", true);
    write(g, "TODAY'S BLEND", 500, 300, 70, "#e9c06a");
    write(g, "古本 ¥100〜", 500, 520, 120, "#f6f2e4", "center", true);
    write(g, "焼きたてパン", 500, 720, 120, "#f6c0a0", "center", true);
    write(g, "BOOKS · BREAD · COFFEE", 500, 900, 62, "#c9e0c4");
    g.strokeStyle = "#f6f2e4";
    g.lineWidth = 6;
    g.strokeRect(30, 30, 940, h - 60);
  }, 256);
  // Potted olives at the deck corners with poles for the string lights.
  const corners: XZ[] = [
    [-3.15, 9.45],
    [3.15, 9.45],
    [-3.15, 18.55],
    [3.15, 18.55],
  ];
  for (const [x, z] of corners) {
    b.box(x, 0.75, z, 0.6, 0.62, 0.6, 0xb86a3c, "paint", 0, 0, true);
    b.box(x, 1.07, z, 0.64, 0.05, 0.64, 0xcf8550, "paint", 0, 0, true);
    s.leaf(x, 1.75, z, 0.55, 0.5, 0.55, 0x77863a);
    s.leaf(x + 0.2, 2.15, z - 0.1, 0.4, 0.36, 0.4, 0x8c9a48);
    b.box(x, 0.97, z, 0.1, 0.8, 0.1, 0x5b4636, "paint", 0, 0, true);
    b.rod(x * 1.04, 2.1, z + Math.sign(z - 14) * 0.25, 0.03, 3.4, 0x2a2724);
  }
  // Festoon lights: catenaries from the roof ridge to each corner pole.
  for (const [x, z] of corners) {
    const ax = 0,
      az = z < 14 ? 11 : 17,
      ay = 3.55;
    const bx = x * 1.04,
      bz = z + Math.sign(z - 14) * 0.25,
      by = 3.75;
    for (let i = 1; i < 12; i++) {
      const t = i / 12;
      const y = ay + (by - ay) * t - 0.42 * Math.sin(Math.PI * t);
      b.box(ax + (bx - ax) * t, y, az + (bz - az) * t, 0.07, 0.09, 0.07, 0xfff0b8, "lit", 0, 0, true);
    }
  }
  s.pool(0, 3, 9, -3.5);
  s.pool(0, 3, 19, -3.5);
}

function finish(s: Square) {
  const { root, day, low, time } = s;
  root.add(skyDome(day, time));
  const ground = groundMaterial(day, low, time, s.lamps, s.trees);
  const plane = (x0: number, x1: number, z0: number, z1: number, y: number) => {
    const g = new T.PlaneGeometry(x1 - x0, z1 - z0, 1, 1);
    g.rotateX(-Math.PI / 2);
    g.translate((x0 + x1) / 2, y, (z0 + z1) / 2);
    const m = new T.Mesh(g, ground);
    m.name = "arrival · ground";
    root.add(m);
  };
  if (day) plane(-70, 70, -30, 150, 0);
  else {
    plane(-70, 70, -30, 32.4, 0);
    plane(-70, 70, 32.4, 150, -3);
  }
  if (s.leaves.length) {
    const geo = new T.IcosahedronGeometry(1, low ? 1 : 2);
    const mesh = new T.InstancedMesh(geo, foliageMaterial(day, time), s.leaves.length);
    s.leaves.forEach((l, i) => {
      mesh.setMatrixAt(i, l.m);
      mesh.setColorAt(i, l.c);
    });
    mesh.name = "arrival · leaves";
    root.add(mesh);
  }
  root.add(s.skyline.build(day, time));
  root.add(s.kit.build());
  const signs = s.signs.build(low ? 1024 : 2048);
  if (signs) root.add(signs);
  const people = crowd(s);
  let t = 0;
  return {
    root,
    update(dt: number) {
      const step = Math.min(Math.max(dt, 0), 0.1);
      t += step;
      time.value = t;
      people(t);
      for (const f of s.tickers) f(t, step);
    },
  };
}

// A closed walking loop through the given corners, filleted at each corner and
// sampled by arc length so a slow frame never skips a corner.
function loop(points: XZ[]) {
  const dense: T.Vector2[] = [];
  const n = points.length;
  for (let i = 0; i < n; i++) {
    const c = new T.Vector2(...points[i]!),
      p = new T.Vector2(...points[(i + n - 1) % n]!),
      q = new T.Vector2(...points[(i + 1) % n]!);
    const r = Math.min(1.6, 0.45 * c.distanceTo(p), 0.45 * c.distanceTo(q));
    const a = c.clone().add(p.clone().sub(c).setLength(r)),
      b = c.clone().add(q.clone().sub(c).setLength(r));
    for (let k = 0; k <= 6; k++) {
      const t = k / 6;
      dense.push(
        new T.Vector2(
          (1 - t) * (1 - t) * a.x + 2 * t * (1 - t) * c.x + t * t * b.x,
          (1 - t) * (1 - t) * a.y + 2 * t * (1 - t) * c.y + t * t * b.y,
        ),
      );
    }
  }
  const lengths = [0];
  for (let i = 1; i <= dense.length; i++) lengths.push(lengths[i - 1]! + dense[i - 1]!.distanceTo(dense[i % dense.length]!));
  const total = lengths[dense.length]!;
  const at = (d: number, out: T.Vector2, dir: T.Vector2) => {
    const u = T.MathUtils.euclideanModulo(d, total);
    let lo = 0,
      hi = dense.length;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (lengths[mid]! <= u) lo = mid;
      else hi = mid;
    }
    const a = dense[lo]!,
      b = dense[(lo + 1) % dense.length]!;
    const f = (u - lengths[lo]!) / Math.max(1e-6, lengths[lo + 1]! - lengths[lo]!);
    out.lerpVectors(a, b, f);
    dir.subVectors(b, a).normalize();
  };
  return { total, at };
}

// Articulated low-poly pedestrians on the loops: torso, head and hair, four
// swinging limbs, a bag and a soft contact shadow, all instanced.
function crowd(s: Square): (t: number) => void {
  const people = s.routes.flatMap((r, ri) => {
    const path = loop(r.points);
    return Array.from({ length: r.count }, (_, i) => ({
      path,
      y: r.y,
      speed: r.speed * (0.94 + 0.06 * Math.sin(ri * 3 + i)),
      offset: (path.total * (i + 0.35 * Math.sin(i * 7.1 + ri))) / r.count,
      seed: ri * 17 + i * 5,
    }));
  });
  if (!people.length) return () => {};
  const n = people.length;
  const material = solidMaterial(s.day);
  const torso = new T.InstancedMesh(new T.CapsuleGeometry(0.17, 0.4, 4, 10), material, n);
  // Head, hair and two hands share one sphere.
  const heads = new T.InstancedMesh(new T.SphereGeometry(0.105, 12, 8), material, n * 4);
  // Unit limb segment: diameter 1 tapering to 0.8, length 1, hanging from its
  // top joint. Uniform caps no longer stretch into points.
  const limb = new T.InstancedMesh(new T.CylinderGeometry(0.5, 0.4, 1, 8).translate(0, -0.5, 0), material, n * 8);
  // Bag, pelvis and two shoes share one box.
  const bags = new T.InstancedMesh(new T.BoxGeometry(1, 1, 1), material, n * 4);
  const shadow = new T.InstancedMesh(
    new T.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
    new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      vertexShader: `varying vec2 v; void main(){ v=uv; gl_Position=projectionMatrix*viewMatrix*modelMatrix*instanceMatrix*vec4(position,1.); }`,
      fragmentShader: `varying vec2 v; void main(){ float r=length(v*2.-1.); gl_FragColor=vec4(0.,0.,0.,(1.-smoothstep(.05,1.,r))*${s.day ? ".62" : ".7"}); }`,
    }),
    n,
  );
  const coats = s.day
    ? [0x3a4a6a, 0xb8862a, 0x8a3a2a, 0xe8e0d0, 0x4a6a4a, 0x6a4a7a, 0x2a2a2a, 0xc8a080]
    : [0x2a3448, 0xd8d4cc, 0x4a2a3a, 0x1e2226, 0x6a7a8a, 0x8a5a3a, 0x3a4a5a, 0xb0b8c4];
  const skins = [0xe8c4a0, 0xd8a880, 0xc08a68, 0xf0d0b0];
  const hairs = [0x1a1410, 0x3a2a20, 0x6a5040, 0x2a2a2a, 0x9a9a9a];
  const legs = [0x22262e, 0x3a3a44, 0x4a3a2e, 0x1a1a1a, 0x5a6a7a];
  const bagColors = s.day ? [0xd8c4a0, 0xb08a5a, 0xe8e0d0, 0x8a3a2a] : [0x1a1a1a, 0x3a2a20, 0xd8d4cc, 0x2a3448];
  const c = new T.Color();
  people.forEach((p, i) => {
    const k = p.seed;
    torso.setColorAt(i, c.setHex(coats[k % coats.length]!));
    heads.setColorAt(i * 4, c.setHex(skins[k % skins.length]!));
    heads.setColorAt(i * 4 + 1, c.setHex(hairs[(k * 3) % hairs.length]!));
    heads.setColorAt(i * 4 + 2, c.setHex(skins[k % skins.length]!));
    heads.setColorAt(i * 4 + 3, c.setHex(skins[k % skins.length]!));
    // Thighs and shins in trousers, upper arms and forearms in the coat.
    for (let j = 0; j < 8; j++) limb.setColorAt(i * 8 + j, c.setHex(j < 4 ? legs[(k * 7) % legs.length]! : coats[k % coats.length]!));
    bags.setColorAt(i * 4, c.setHex(bagColors[(k * 5) % bagColors.length]!));
    bags.setColorAt(i * 4 + 1, c.setHex(legs[(k * 7) % legs.length]!));
    const shoe = [0x16181c, 0x2a1e16, 0x101010][k % 3]!;
    bags.setColorAt(i * 4 + 2, c.setHex(shoe));
    bags.setColorAt(i * 4 + 3, c.setHex(shoe));
  });
  for (const m of [torso, heads, limb, bags, shadow]) {
    m.frustumCulled = false;
    m.name = "arrival · walkers";
    s.root.add(m);
  }
  const base = new T.Matrix4(),
    m = new T.Matrix4(),
    part = new T.Matrix4(),
    rot = new T.Matrix4(),
    scale = new T.Matrix4();
  const pos = new T.Vector2(),
    dir = new T.Vector2();
  const place = (mesh: T.InstancedMesh, index: number, x: number, y: number, z: number, sx: number, sy: number, sz: number, rx = 0) => {
    part.makeTranslation(x, y, z);
    if (rx) part.multiply(rot.makeRotationX(rx));
    part.multiply(scale.makeScale(sx, sy, sz));
    m.multiplyMatrices(base, part);
    mesh.setMatrixAt(index, m);
  };
  // Gait: one cycle per 1.35 m. Each foot is planted for 60% of the cycle and
  // slides back in the walker's frame at exactly the walking speed, so it
  // stays fixed on the ground; the other 40% it swings forward and lifts.
  // Two-bone IK puts the knee forward and keeps the ankle on the shin.
  const stride = 1.35,
    stance = 0.6,
    reach = (stride * stance) / 2,
    thigh = 0.45,
    shin = 0.45,
    ankle = 0.085,
    upper = 0.29,
    fore = 0.26;
  const foot = (u: number) => {
    // Returns forward offset, ankle height, toe pitch and planted flag.
    if (u < stance) return [reach - (2 * reach * u) / stance, ankle, 0, 1] as const;
    const w = (u - stance) / (1 - stance);
    const ease = w - Math.sin(2 * Math.PI * w) / (2 * Math.PI);
    return [-reach + 2 * reach * ease, ankle + 0.11 * Math.sin(Math.PI * w), 0.3 * Math.sin(2 * Math.PI * w), 0] as const;
  };
  const feet = [foot(0), foot(0)];
  return (t: number) => {
    people.forEach((p, i) => {
      const d = p.offset + t * p.speed;
      p.path.at(d, pos, dir);
      const size = 0.93 + 0.1 * ((p.seed * 0.37) % 1);
      const cycle = T.MathUtils.euclideanModulo(d / stride, 1);
      feet[0] = foot(cycle);
      feet[1] = foot((cycle + 0.5) % 1);
      // The pelvis rides highest over a straight planted leg (mid-stance).
      let need = Infinity;
      for (const [z, y, , planted] of feet) if (planted) need = Math.min(need, y + Math.sqrt((thigh + shin - 0.015) ** 2 - z * z));
      const hip = Math.min(need, 0.86 + 0.4 * (need - 0.86));
      const lift = hip - 0.92;
      base.makeRotationY(Math.atan2(dir.x, dir.y)).setPosition(pos.x, p.y, pos.y);
      base.multiply(scale.makeScale(size, size, size));
      place(torso, i, 0, 1.22 + lift, 0.01, 1, 1, 0.78);
      place(bags, i * 4 + 1, 0, hip + 0.03, 0, 0.3, 0.2, 0.2);
      place(heads, i * 4, 0, 1.66 + lift, 0.02, 1, 1.08, 1);
      place(heads, i * 4 + 1, 0, 1.7 + lift, -0.005, 1.06, 0.9, 1.08);
      for (const [leg, side] of [
        [0, -1],
        [1, 1],
      ] as const) {
        const [fz, fy, pitch] = feet[leg]!;
        const hx = side * 0.09;
        const dz = fz,
          dy = hip - fy;
        const dist = Math.min(Math.hypot(dz, dy), thigh + shin - 0.001);
        const toward = Math.atan2(dz, dy);
        const bend = Math.acos(T.MathUtils.clamp((thigh * thigh + dist * dist - shin * shin) / (2 * thigh * dist), -1, 1));
        const a1 = toward + bend;
        const kz = thigh * Math.sin(a1),
          ky = hip - thigh * Math.cos(a1);
        const a2 = Math.atan2(dz - kz, ky - fy);
        // Ankle at the end of the shin, so the shoe never parts from the leg.
        const az = kz + shin * Math.sin(a2),
          ay = ky - shin * Math.cos(a2);
        place(limb, i * 8 + leg * 2, hx, hip + 0.02, 0, 0.15, thigh + 0.05, 0.15, -a1);
        place(limb, i * 8 + leg * 2 + 1, hx, ky + 0.02, kz, 0.11, shin + 0.02, 0.11, -a2);
        place(bags, i * 4 + 2 + leg, hx, ay - ankle / 2 + 0.005, az + 0.06, 0.1, ankle, 0.26, pitch);
        // Arms swing against the leg on the same side; the bag arm swings less
        // and stays straighter. Elbow bend varies from walker to walker.
        const bagArm = side > 0;
        const amp = bagArm ? 0.18 : 0.3 + 0.12 * ((p.seed * 0.61) % 1);
        const au = (-amp * fz) / reach;
        const af = au + (bagArm ? 0.08 : 0.25 + 0.35 * ((p.seed * 0.29) % 1) + 0.25 * Math.max(0, au));
        const sy = 1.48 + lift,
          sx = side * 0.205;
        const ez = upper * Math.sin(au),
          ey = sy - upper * Math.cos(au);
        const hz = ez + fore * Math.sin(af),
          hy = ey - fore * Math.cos(af);
        place(limb, i * 8 + 4 + leg * 2, sx, sy + 0.02, 0.0, 0.095, upper + 0.03, 0.095, -au);
        place(limb, i * 8 + 5 + leg * 2, sx, ey + 0.015, ez, 0.08, fore + 0.02, 0.08, -af);
        place(heads, i * 4 + 2 + leg, sx, hy - 0.03, hz, 0.42, 0.5, 0.36);
        // A tote of books, a bakery bag or a briefcase hangs from that hand.
        if (bagArm) place(bags, i * 4, sx + 0.04, hy - 0.2, hz, 0.08, 0.32, 0.3);
      }
      base.makeTranslation(pos.x, p.y + 0.015, pos.y);
      part.makeScale(0.85 * size, 1, 0.95 * size);
      m.multiplyMatrices(base, part);
      shadow.setMatrixAt(i, m);
    });
    for (const mesh of [torso, heads, limb, bags, shadow]) mesh.instanceMatrix.needsUpdate = true;
  };
}

// Avenue traffic below the terrace: bodies, glass and HDR head and tail lamps.
function traffic(s: Square) {
  const lanes = [
    { z: 37.6, v: 11 },
    { z: 39.6, v: 8.5 },
    { z: 42.4, v: -9 },
    { z: 44.4, v: -12 },
  ];
  const cars = lanes.flatMap((lane, li) => Array.from({ length: s.low ? 1 : 2 }, (_, i) => ({ ...lane, x0: i * 80 + li * 23 })));
  const material = solidMaterial(false);
  const body = new T.InstancedMesh(new T.BoxGeometry(), material, cars.length * 2);
  const lamps = new T.InstancedMesh(new T.BoxGeometry(), new T.MeshBasicMaterial({ toneMapped: false }), cars.length * 4);
  const paints = [0x1a1e24, 0xd8dcdc, 0x5a6470, 0x2a6a4a, 0x8a1a2a, 0x1e2a44];
  const c = new T.Color();
  cars.forEach((car, i) => {
    body.setColorAt(i * 2, c.setHex(paints[i % paints.length]!));
    body.setColorAt(i * 2 + 1, c.setHex(0x1a2432));
    for (let j = 0; j < 4; j++) {
      const front = j < 2 === car.v > 0;
      lamps.setColorAt(i * 4 + j, front ? c.setRGB(3.2, 3.1, 2.7) : c.setRGB(3, 0.25, 0.2));
    }
  });
  for (const m of [body, lamps]) {
    m.frustumCulled = false;
    m.name = "arrival · traffic";
    s.root.add(m);
  }
  const o = new T.Object3D();
  const set = (mesh: T.InstancedMesh, i: number, x: number, y: number, z: number, w: number, h: number, d: number) => {
    o.position.set(x, y, z);
    o.scale.set(w, h, d);
    o.updateMatrix();
    mesh.setMatrixAt(i, o.matrix);
  };
  s.tick((t) => {
    cars.forEach((car, i) => {
      const x = T.MathUtils.euclideanModulo(car.x0 + car.v * t + 80, 160) - 80;
      const y = -3;
      set(body, i * 2, x, y + 0.55, car.z, 4.3, 0.7, 1.75);
      set(body, i * 2 + 1, x - Math.sign(car.v) * 0.3, y + 1.15, car.z, 2.3, 0.55, 1.6);
      for (const [j, e] of [
        [0, 1],
        [1, -1],
      ] as const) {
        set(lamps, i * 4 + j, x + 2.16, y + 0.62, car.z + e * 0.62, 0.05, 0.12, 0.3);
        set(lamps, i * 4 + 2 + j, x - 2.16, y + 0.66, car.z + e * 0.66, 0.05, 0.1, 0.28);
      }
    });
    body.instanceMatrix.needsUpdate = true;
    lamps.instanceMatrix.needsUpdate = true;
  });
}

// A loose flock circling over the tram street in the golden light.
function flock(s: Square) {
  const count = s.low ? 6 : 11;
  const wing = new T.BufferGeometry();
  wing.setAttribute("position", new T.Float32BufferAttribute([0, 0, 0.12, 0, 0, -0.1, 0.55, 0, -0.04], 3));
  const material = new T.MeshBasicMaterial({ color: 0x3a2a26, side: T.DoubleSide });
  const wings = [new T.InstancedMesh(wing, material, count), new T.InstancedMesh(wing, material, count)];
  for (const w of wings) {
    w.frustumCulled = false;
    w.name = "arrival · birds";
    s.root.add(w);
  }
  const base = new T.Matrix4(),
    flap = new T.Matrix4(),
    size = new T.Matrix4().makeScale(1.3, 1, 1.3),
    m = new T.Matrix4();
  s.tick((t) => {
    for (let i = 0; i < count; i++) {
      const a = t * 0.16 + i * 0.57 + 0.4 * Math.sin(t * 0.3 + i);
      const r = 14 + 5 * Math.sin(i * 1.7);
      const x = 4 + Math.cos(a) * r,
        z = 64 + Math.sin(a) * r * 0.6,
        y = 24 + 3 * Math.sin(i * 2.1 + t * 0.4);
      base.makeRotationY(-a).setPosition(x, y, z);
      const beat = Math.sin(t * (7 + (i % 3)) + i) * 0.7;
      wings.forEach((w, side) => {
        flap.makeRotationZ(side ? beat : Math.PI - beat);
        m.multiplyMatrices(base, flap).multiply(size);
        w.setMatrixAt(i, m);
      });
    }
    for (const w of wings) w.instanceMatrix.needsUpdate = true;
  });
}

// ---------------------------------------------------------------------------
// Tochomae: a civic terrace at night above a lower avenue.

// Slender poles with opal glass lanterns: soft milky halos and ground pools.
export function lampE28(s: Square, x: number, z: number, y = 0, h = 5.6) {
  const b = s.kit;
  b.box(x, y + 0.1, z, 0.36, 0.2, 0.36, 0x3a4048, "alloy");
  b.rod(x, y + h / 2, z, 0.05, h, 0x5a6470);
  b.box(x, y + h + 0.42, z, 0.3, 0.8, 0.3, 0xe8f0ff, "lit", 0, 0, true);
  b.box(x, y + h + 0.86, z, 0.36, 0.06, 0.36, 0x5a6470, "alloy", 0, 0, true);
  b.glow(x, y + h + 0.42, z, 2.6, 2.6, 0xd8e6ff, 0.42);
  b.glow(x, y + h + 0.42, z, 0.9, 1.4, 0xffffff, 0.55);
  s.pool(x, y + h + 0.4, z, 4.2);
}

export function e28Boundary(s: Square) {
  const b = s.kit;
  const granite = 0x59606a,
    cap = 0x8a929c,
    led = 0x9fe0ff;
  const grasses = [0x3d6a66, 0x5a8478, 0x2f5450, 0x7a9a86];
  const planter = (x: number, z: number, w: number, d: number, k: number) => {
    b.box(x, 0.3, z, w, 0.6, d, granite);
    b.box(x, 0.62, z, w + 0.06, 0.05, d + 0.06, cap);
    b.box(x, 0.56, z, w - 0.14, 0.04, d - 0.14, 0x1e2226);
    const n = Math.round(Math.max(w, d) * 1.6);
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n - 0.5;
      const px = w > d ? x + t * w : x + 0.18 * Math.sin(i * 2.3 + k),
        pz = w > d ? z + 0.18 * Math.sin(i * 2.3 + k) : z + t * d;
      s.leaf(px, 0.8, pz, 0.3, 0.32 + 0.1 * Math.sin(i), 0.3, grasses[(i + k) % grasses.length]!);
    }
  };
  for (const side of [-1, 1]) {
    for (let j = 0; j < 4; j++) planter(side * 14.5, 4 + j * 8, 1, 8, j);
    // A lit reveal under the coping faces the square.
    b.box(side * 13.99, 0.52, 16, 0.02, 0.04, 31.8, led, "lit");
    for (const z of [4, 12, 20, 28]) lampE28(s, side * 15.4, z);
    // Granite benches beyond the planters, lit from beneath.
    for (const z of [8, 16, 24]) {
      b.box(side * 15.5, 0.42, z, 0.6, 0.12, 2.6, 0x9aa2ac);
      b.box(side * 15.5, 0.18, z, 0.5, 0.36, 2.4, 0x3a4048);
      b.box(side * 15.5, 0.05, z, 0.62, 0.02, 2.5, led, "lit");
    }
  }
  // Terrace edge: granite plinth, glass balustrade and a lit handrail.
  b.box(0, 0.18, 32.3, 29, 0.36, 0.6, granite);
  b.box(0, 0.75, 32.3, 29, 0.85, 0.04, 0x8fb0c8, "glass");
  b.box(0, 1.2, 32.3, 29, 0.06, 0.12, 0xb8c2cc, "alloy");
  b.box(0, 1.15, 32.3, 29, 0.025, 0.06, led, "lit");
  for (let x = -14; x <= 14; x += 2) b.box(x, 0.75, 32.3, 0.05, 0.9, 0.1, 0xb8c2cc, "alloy");
  // Retaining wall down to the avenue, with a lit band.
  b.box(0, -1.5, 32.55, 140, 3, 0.3, 0x464c56);
  b.box(0, -0.5, 32.72, 140, 0.05, 0.04, led, "lit");
  for (let x = -60; x <= 60; x += 3) b.box(x, -1.5, 32.72, 0.08, 2.8, 0.06, 0x3a3f48);
  // Back edge planters either side of the stair opening.
  for (const side of [-1, 1]) planter(side * (GATE + 0.55 + (W - GATE - 0.55) / 2), -0.5, W - GATE - 0.55, 1, side + 4);
}

function e28Canopy(s: Square) {
  const b = s.kit,
    steel = 0x6a7480;
  for (const side of [-1, 1]) b.box(side * 2.95, 1.55, -0.3, 0.14, 3.1, 0.14, steel, "alloy");
  b.box(0, 3.12, -0.6, 6.8, 0.06, 3.8, 0x9fc8e0, "glass");
  b.box(0, 3.06, -0.6, 7, 0.1, 0.12, steel, "alloy");
  for (const z of [-2.4, 1.2]) b.box(0, 3.06, z, 7, 0.12, 0.12, steel, "alloy");
  b.box(0, 3.0, 1.26, 7, 0.03, 0.05, 0xd8f0ff, "lit");
  b.glow(0, 2.6, 0.6, 6, 1.6, 0xb8dcff, 0.22);
  b.box(0, 3.45, 1.2, 6.4, 0.62, 0.16, 0x18202c, "alloy");
  s.sign(0, 3.45, 1.29, 6.2, 0.54, 0, (g, h) => {
    fill(g, "#141c2a", 0, 0, 1000, h);
    fill(g, "#c91359", 0, h - 7, 1000, 7);
    roundel(g, 50, h / 2 - 3, 36, "#c91359", "E28");
    write(g, "都庁前", 102, 33, 44, "#ffffff", "left");
    write(g, "Tochōmae", 104, 70, 20, "#b8c8dc", "left");
    write(g, "地下鉄のりば ↓", 968, 32, 30, "#ffffff", "right");
    write(g, "Metro  ·  新宿へ戻る  Back to Shinjuku", 968, 68, 18, "#ff8ab8", "right");
  }, 1024);
  // A glowing light column carries the roundel on both faces.
  const px = -3.55;
  b.box(px, 2, -1.25, 0.46, 4, 0.26, 0x18202c, "alloy");
  b.box(px, 4.02, -1.25, 0.5, 0.04, 0.3, 0xd8f0ff, "lit");
  for (const [z, ry] of [
    [-1.11, 0],
    [-1.39, Math.PI],
  ] as const)
    s.sign(px, 2.4, z, 0.4, 2.8, ry, (g, h) => {
      fill(g, "#141c2a", 0, 0, 1000, h);
      roundel(g, 500, 520, 380, "#c91359", "E28");
      vertical(g, "都庁前駅", 500, 1500, 900, 760, "#ffffff");
      write(g, "METRO", 500, h - 260, 210, "#ff8ab8");
    }, 128);
}

// Reflecting pool shader: analytic ripples, the night sky, the twin towers and
// the lit sculpture appear in the water without a second render pass.
function poolMaterial(time: { value: number }, low: boolean) {
  return new T.ShaderMaterial({
    uniforms: { time },
    vertexShader: `
      varying vec3 lp,camL,sunL;
      void main(){ lp=position; ${FRAME}
        gl_Position=projectionMatrix*viewMatrix*modelMatrix*vec4(position,1.); }`,
    fragmentShader: `
      uniform float time;
      varying vec3 lp,camL,sunL;
      ${NOISE}
      float wave(vec2 p){
        float r=length(p-vec2(0.,14.));
        return sin(r*6.5-time*2.2)*exp(-r*.32)*.05+(noise(p*1.7+vec2(time*.25,0.))-.5)*.05
          ${low ? "" : "+(noise(p*5.3+vec2(-time*.4,time*.35))-.5)*.02"};
      }
      float tower(vec3 ro,vec3 rd,vec3 lo,vec3 hi,out vec3 hp){
        vec3 inv=1./rd, t0=(lo-ro)*inv, t1=(hi-ro)*inv, tn=min(t0,t1), tf=max(t0,t1);
        float a=max(max(tn.x,tn.y),tn.z), b=min(min(tf.x,tf.y),tf.z);
        hp=ro+rd*a;
        return (b>max(a,0.))?a:-1.;
      }
      vec3 windows(vec3 hp){
        vec2 c=vec2(floor((hp.x+hp.z)/1.9),floor(hp.y/3.6));
        float on=step(.55,hash(c));
        vec3 w=mix(vec3(.05,.07,.12),vec3(.9,.92,1.)*(.5+.5*hash(c+2.)),on);
        w+=vec3(.6,.85,1.2)*smoothstep(.5,0.,abs(hp.y-63.5))*1.5+vec3(.6,.85,1.2)*smoothstep(.5,0.,abs(hp.y-71.))*1.5;
        return w;
      }
      void main(){
        vec2 p=lp.xz;
        vec2 e=vec2(.04,0.);
        float h0=wave(p);
        vec3 n=normalize(vec3(h0-wave(p+e.xy),.04,h0-wave(p+e.yx)));
        vec3 V=normalize(lp-camL);
        vec3 R=reflect(V,n);
        float fres=.03+.97*pow(1.-max(dot(-V,n),0.),5.);
        vec3 sky=mix(vec3(.13,.20,.36),vec3(.012,.025,.07),smoothstep(-.02,.55,R.y));
        vec3 hp;
        vec3 env=sky;
        float ta=tower(lp,R,vec3(-21.5,-3.,117.5),vec3(-4.5,76.,132.5),hp);
        if(ta>0.) env=windows(hp)*.8;
        float tb=tower(lp,R,vec3(4.5,-3.,117.5),vec3(21.5,72.,132.5),hp);
        if(tb>0.&&(ta<0.||tb<ta)) env=windows(hp)*.8;
        // The sculpture: a glowing vertical axis above the centre.
        vec2 q=vec2(0.,14.)-lp.xz;
        vec2 rd=R.xz;
        float t=max(dot(q,rd)/max(dot(rd,rd),1e-4),0.);
        float d=length(lp.xz+rd*t-vec2(0.,14.));
        float y=lp.y+R.y*t;
        float band=smoothstep(.8,1.4,y)*(1.-smoothstep(6.2,7.,y));
        vec3 art=mix(vec3(.4,.9,1.4),vec3(1.3,.6,1.1),.5+.5*sin(y*1.3-time*.8));
        env+=art*exp(-d*2.6)*band*1.8;
        vec3 deep=vec3(.008,.02,.035);
        vec2 ed=vec2(3.25,4.65)-abs(p-vec2(0.,14.));
        float rim=exp(-min(ed.x,ed.y)*4.);
        deep+=vec3(.1,.35,.5)*rim*.6;
        deep+=vec3(.15,.4,.6)*exp(-length(p-vec2(0.,14.))*1.6)*.5;
        vec3 c=mix(deep,env,fres);
        gl_FragColor=vec4(c,1.);
        #include <colorspace_fragment>
      }`,
  });
}

// Polished blades with glowing edges; hue drifts slowly up the stack.
function bladeMaterial(time: { value: number }) {
  return new T.ShaderMaterial({
    uniforms: { time },
    vertexShader: `
      varying vec3 lp,camL,sunL,nL,col;
      void main(){
        vec4 l=instanceMatrix*vec4(position,1.);
        lp=l.xyz; col=instanceColor;
        nL=normalize(mat3(instanceMatrix)*normal);
        ${FRAME}
        gl_Position=projectionMatrix*viewMatrix*modelMatrix*l;
      }`,
    fragmentShader: `
      uniform float time;
      varying vec3 lp,camL,sunL,nL,col;
      void main(){
        vec3 N=normalize(nL), V=normalize(camL-lp);
        vec3 R=reflect(-V,N);
        float rim=pow(1.-abs(dot(N,V)),2.2);
        vec3 env=mix(vec3(.10,.16,.28),vec3(.02,.03,.07),smoothstep(-.1,.6,R.y));
        env+=vec3(.6,.7,.9)*pow(max(0.,sin(R.x*9.+R.z*4.)),30.)*.5;
        env+=vec3(.7,.85,1.)*smoothstep(.9,1.,-R.y)*.25;
        vec3 hue=mix(col,vec3(1.,.45,.9),.5+.5*sin(lp.y*.9-time*.6));
        vec3 c=env*.9+hue*(.18+2.6*rim);
        gl_FragColor=vec4(c,1.);
        #include <colorspace_fragment>
      }`,
  });
}

function e28Island(s: Square) {
  const b = s.kit;
  const granite = 0x2b3038;
  b.box(0, 0.22, 14, 7.2, 0.44, 10, granite);
  b.box(0, 0.45, 14, 7.24, 0.04, 10.04, 0x7a828c);
  for (const [x, z, w, d] of [
    [0, 9.3, 6.6, 0.06],
    [0, 18.7, 6.6, 0.06],
    [-3.28, 14, 0.06, 9.4],
    [3.28, 14, 0.06, 9.4],
  ] as const)
    b.box(x, 0.43, z, w, 0.03, d, 0x9fe0ff, "lit");
  const water = new T.Mesh(new T.PlaneGeometry(6.5, 9.3).rotateX(-Math.PI / 2).translate(0, 0.38, 14), poolMaterial(s.time, s.low));
  water.name = "arrival · pool";
  s.root.add(water);
  // Plinth and mast rising from the water.
  b.box(0, 0.45, 14, 1.1, 0.2, 1.1, 0x1c2026, "alloy", 0, 0, true);
  b.box(0, 0.6, 14, 0.5, 0.2, 0.5, 0x9fe0ff, "lit", 0, 0, true);
  b.rod(0, 3.7, 14, 0.055, 6.4, 0xb8c2cc);
  b.box(0, 6.95, 14, 0.2, 0.2, 0.2, 0xffffff, "lit", 0, 0, true);
  b.glow(0, 6.95, 14, 1.6, 1.6, 0xd8f0ff, 0.6);
  b.glow(0, 0.7, 14, 3.2, 1.2, 0x7fd8ff, 0.35);
  for (const [x, z] of [
    [-2.6, 10.2],
    [2.6, 10.2],
    [-2.6, 17.8],
    [2.6, 17.8],
  ] as const) {
    b.box(x, 0.4, z, 0.16, 0.06, 0.16, 0xd8f0ff, "lit");
    b.glow(x, 0.9, z, 0.7, 1.8, 0x9fd8ff, 0.3);
  }
  // Fifteen lens-shaped blades turning at slightly different speeds: the
  // stack winds into a helix, unwinds, and realigns about every 50 seconds.
  const count = 15;
  const blades = new T.InstancedMesh(new T.SphereGeometry(1, 24, 10), bladeMaterial(s.time), count);
  const tints = [0x7fd8ff, 0xa0b8ff, 0xd8a0ff];
  for (let i = 0; i < count; i++) blades.setColorAt(i, new T.Color(tints[i % 3]!));
  blades.name = "arrival · kinetic";
  blades.frustumCulled = false;
  s.root.add(blades);
  const o = new T.Object3D();
  const sway = (t: number) => {
    for (let i = 0; i < count; i++) {
      const y = 1.3 + i * 0.37;
      const len = 1.15 + 0.9 * Math.sin((i / (count - 1)) * Math.PI);
      o.position.set(0, y, 14);
      o.rotation.set(0.04 * Math.sin(t * 0.7 + i), t * (0.22 + 0.0083 * i) + i * 0.11, 0);
      o.scale.set(len, 0.035, 0.2);
      o.updateMatrix();
      blades.setMatrixAt(i, o.matrix);
    }
    blades.instanceMatrix.needsUpdate = true;
  };
  sway(0);
  s.tick(sway);
  // A plaque on the rim facing the stairs.
  s.sign(0, 0.33, 8.98, 1.6, 0.22, Math.PI, (g, h) => {
    fill(g, "#1c2026", 0, 0, 1000, h);
    write(g, "光のゆらぎ  ·  FLICKER OF LIGHT  ·  KINETIC SCULPTURE", 500, h / 2, 54, "#cfe8ff");
  }, 384);
}

// West: a civic hall behind a colonnade of slender columns and a lit lobby.
function civicHall(s: Square) {
  const f = frontage(s, -1);
  const stone = 0x9a9ea6;
  // Upper volume over a recessed, double-height glass lobby.
  f.box(4.5, 11.6, 15, 9, 12.8, 36, 0x4a505a);
  f.box(5.7, 2.6, 15, 6.6, 5.2, 36, 0x4a505a);
  f.box(2.36, 2.6, 15, 0.06, 5.2, 34, 0x9c8e7a, "lit");
  // A backlit gallery poster in the lobby, at eye height behind the glass.
  f.box(2.3, 2.45, 17, 0.08, 2.7, 2.1, 0x1a2230, "alloy");
  f.sign(2.25, 2.45, 17, 1.9, 2.5, (g, h) => {
    const gr = g.createLinearGradient(0, 0, 0, h);
    gr.addColorStop(0, "#0f2a4a");
    gr.addColorStop(1, "#5a1d4a");
    g.fillStyle = gr;
    g.fillRect(0, 0, 1000, h);
    g.fillStyle = "#ffd36a";
    g.beginPath();
    g.arc(500, 470, 210, 0, Math.PI * 2);
    g.fill();
    fill(g, "#0f2a4a", 300, 600, 400, 260);
    write(g, "光と音の夕べ", 500, 900, 110, "#ffffff", "center", true);
    write(g, "LIGHT & SOUND EVENING", 500, 1040, 56, "#ffd36a");
    write(g, "光與音之夜  ·  GALLERY 2F", 500, 1150, 50, "#cfe8ff");
  }, 384);
  f.box(1.2, 5.14, 15, 2.4, 0.08, 36, 0xe8f0ff, "lit");
  f.box(0.8, 2.6, 15, 0.06, 5.3, 34.4, 0x8fa8c0, "glass");
  for (let z = -1.5; z <= 31.5; z += 2.2) f.box(0.8, 2.6, z, 0.08, 5.3, 0.06, 0x2a3038, "alloy");
  f.box(1.9, 0.6, 15, 0.7, 1.2, 6, 0x6a5a4a);
  f.box(1.9, 1.22, 15, 0.8, 0.06, 6.2, 0xd8c8b0);
  for (const z of [3, 9, 21, 27]) s.leaf(f.X(1.7), 1.2, z, 0.45, 1, 0.45, 0x3d6a66);
  // Mezzanine band behind the colonnade.
  f.box(-0.03, 7.2, 15, 0.04, 3.4, 34, 0x2a3442, "glass");
  for (let z = -0.6; z <= 30.6; z += 1.8) f.box(-0.05, 7.2, z, 0.04, 2.4, 1.3, Math.sin(z * 3.1) > 0.1 ? 0xfff0d8 : 0x3a4a5a, Math.sin(z * 3.1) > 0.1 ? "lit" : "paint");
  // Colonnade: tall columns and a deep canopy slab with a milky soffit.
  for (let z = -1.2; z <= 31.6; z += 2.4) {
    f.round(-0.6, 4.6, z, 0.16, 9.2, 0xd8dce2, "alloy");
    f.box(-0.6, 0.05, z, 0.5, 0.1, 0.5, 0x3a4048, "alloy");
  }
  f.box(-0.3, 9.45, 15, 2.4, 0.5, 34, stone);
  f.box(-0.3, 9.17, 15, 2.2, 0.04, 33.6, 0xe8f0ff, "lit");
  f.box(-1.52, 9.45, 15, 0.04, 0.12, 34, 0x9fe0ff, "lit");
  // Upper facade: deep stone fins over dark glass, and the hall's name.
  f.box(-0.02, 13.5, 15, 0.04, 7.4, 34, 0x2a3442, "glass");
  for (let z = -1.2; z <= 31.6; z += 1.2) f.box(-0.05, 13.5, z, 0.7, 7.4, 0.22, stone);
  for (let z = 0; z <= 30; z += 2.4) f.box(-0.04, 13.5 + Math.sin(z) * 1.5, z + 0.6, 0.04, 1.6, 0.9, 0xfff0d8, "lit");
  f.box(-0.4, 17.4, 15, 1.2, 0.8, 34.4, stone);
  f.sign(-1.08, 10.4, 15, 9, 1.0, (g, h) => {
    fill(g, "#1a2230", 0, 0, 1000, h);
    write(g, "市民ホール", 330, h / 2, 82, "#ffffff", "center", true);
    write(g, "CIVIC HALL  ·  LIBRARY  ·  GALLERY", 760, h / 2, 26, "#9fe0ff");
  }, 1024);
  f.box(-1.0, 10.4, 15, 0.1, 1.1, 9.2, 0x1a2230);
  // Event banners hanging between the columns.
  for (const z of [6, 24]) {
    f.box(-1.1, 6.2, z, 0.04, 0.04, 1.2, 0x2a3038, "alloy");
    f.sign(-1.12, 5.2, z, 1.1, 2.0, (g, h) => {
      const gr = g.createLinearGradient(0, 0, 0, h);
      gr.addColorStop(0, "#c91359");
      gr.addColorStop(1, "#3a2a7a");
      g.fillStyle = gr;
      g.fillRect(0, 0, 1000, h);
      g.strokeStyle = "#ffffff";
      g.lineWidth = 14;
      for (let i = 0; i < 5; i++) {
        g.beginPath();
        g.arc(500, 640, 120 + i * 70, Math.PI * 1.1, Math.PI * 1.9);
        g.stroke();
      }
      write(g, "夜の音楽会", 500, 1250, 150, "#ffffff", "center", true);
      write(g, "NIGHT CONCERT", 500, 1480, 90, "#ffd0e8");
      write(g, "FRI · SAT  19:00", 500, 1660, 80, "#ffffff");
    }, 256);
  }
}

// East: stepped garden terraces rising to a glass reading pavilion.
function nightLibrary(s: Square) {
  const f = frontage(s, 1);
  const step = 0x6a727e,
    led = 0x9fe0ff;
  // Terraces rise from the boundary toward the pavilion; grasses on alternate steps.
  for (let i = 0; i < 6; i++) {
    const d = -0.6 + i * 1.05;
    const h = 0.45 * (i + 1);
    f.box(d + 0.5, h / 2, 13, 1.05, h, 22, step);
    f.box(d, h - 0.02, 13, 0.08, 0.04, 22, 0xb8c2cc);
    f.box(d - 0.04, h - 0.1, 13, 0.02, 0.04, 21.8, led, "lit");
    if (i % 2) for (let k = 0; k < 12; k++) s.leaf(f.X(d + 0.55), h + 0.25, 2.6 + k * 1.9, 0.38, 0.4, 0.38, [0x3d6a66, 0x5a8478, 0x7a9a86][(k + i) % 3]!);
    else for (let k = 0; k < 5; k++) f.box(d + 0.5, h + 0.12, 4 + k * 4.5, 0.5, 0.06, 1.6, 0xb08a6a);
  }
  for (const z of [3.2, 22.8]) s.tree(f.X(4.2), z, 6.5, 2.0, Math.round(z), 2.7);
  // Uplights under the terrace trees.
  for (const z of [3.2, 22.8]) f.glow(4.2, 3.5, z, 2.4, 3.2, 0x9fe0ff, 0.25);
  // The pavilion: a lantern of glass, timber louvers and bookshelves.
  const zc = 13;
  f.box(8.5, 2.7, zc, 0.3, 0.2, 18, 0x2a3038);
  f.box(9.6, 5.7, zc, 3.5, 6.3, 16, 0xffe2b8, "lit");
  f.box(7.9, 5.7, zc, 0.06, 6.3, 16.2, 0x8fb0c8, "glass");
  for (let k = 0; k < 40; k++) f.box(7.8, 5.7, zc - 8 + k * 0.41, 0.14, 6.3, 0.06, 0x8a5a3a);
  for (let r = 0; r < 5; r++)
    for (let k = 0; k < 12; k++)
      f.box(8.3, 3.3 + r * 1.1, zc - 7 + k * 1.25, 0.4, 0.38, 1.0, [0x6a2f2a, 0x2f4466, 0xa48a52, 0x3d5a3d, 0xd8c8a8][(r * 3 + k) % 5]!);
  f.box(9.6, 9.0, zc, 4.6, 0.3, 17.4, 0x2a3038);
  f.box(7.4, 8.95, zc, 0.04, 0.06, 17.4, led, "lit");
  f.box(9.6, 1.35, zc, 3.5, 2.7, 16, 0x3a4048);
  f.sign(7.82, 8.4, zc, 6.4, 0.7, (g, h) => {
    fill(g, "#1a2230", 0, 0, 1000, h);
    write(g, "夜の図書室", 320, h / 2, 90, "#ffe8c8", "center", true);
    write(g, "NIGHT LIBRARY  ·  OPEN TILL 23:00", 760, h / 2, 26, "#9fe0ff");
  }, 768);
  // Beyond the terraces: a dark office slab with scattered lit floors.
  s.skyline.add(36, 0, 12, 14, 34, 22, 0x3a4658, 0);
  s.skyline.add(36, 34, 12, 14.4, 0.8, 22.4, 0xcfe8ff, 2);
  // Ends of the terraces close the side.
  for (const z of [1.7, 24.3]) f.box(2.1, 1.4, z, 5.4, 2.8, 0.4, step);
  f.box(4, 1.2, -1.5, 9, 2.4, 3, step);
  f.box(4, 1.2, 28.5, 9, 2.4, 7, step);
  for (const z of [27, 30]) s.tree(f.X(3), z, 5.5, 1.7, Math.round(z) + 3, 2.4);
}

// Below the terrace: avenue, an elevated walkway and a long civic axis to the
// sculpted twin towers.
function e28Vista(s: Square) {
  const b = s.kit,
    k = s.skyline;
  const y0 = -3;
  // Elevated walkway: deck, glass balustrades, lit soffit and columns.
  const deck = 3.2,
    z0 = 47.5,
    z1 = 50.5;
  b.box(0, deck - 0.45, (z0 + z1) / 2, 150, 0.9, z1 - z0, 0xb8c0ca);
  b.box(0, deck - 0.92, (z0 + z1) / 2, 150, 0.04, z1 - z0 - 0.4, 0xe8f0ff, "lit");
  b.box(0, deck + 0.02, (z0 + z1) / 2, 150, 0.04, z1 - z0, 0x5a626e);
  for (const z of [z0 + 0.05, z1 - 0.05]) {
    b.box(0, deck + 0.55, z, 150, 1.05, 0.03, 0x9fc8e0, "glass");
    b.box(0, deck + 1.1, z, 150, 0.06, 0.1, 0xb8c2cc, "alloy");
    b.box(0, deck + 1.05, z, 150, 0.02, 0.05, 0x9fe0ff, "lit");
  }
  for (const x of [-56, -28, 28, 56]) {
    for (const z of [z0 + 0.8, z1 - 0.8]) b.box(x, (deck - 0.9 + y0) / 2, z, 0.7, deck - 0.9 - y0, 0.7, 0x8a929c);
  }
  // A shallow arch truss over the central span.
  for (let i = -14; i <= 14; i++) {
    const x = i * 2;
    const y = deck - 0.9 - 1.6 * (1 - (x / 28) ** 2);
    b.box(x, y, z0 + 0.3, 2.05, 0.18, 0.18, 0x8a929c, "alloy", Math.atan(3.2 * x / 784));
    b.box(x, (y + deck - 0.9) / 2, z0 + 0.3, 0.06, deck - 0.9 - y, 0.06, 0x8a929c, "alloy");
  }
  s.sign(0, deck + 1.65, z0 - 0.02, 5.4, 0.55, Math.PI, (g, h) => {
    fill(g, "#1a2230", 0, 0, 1000, h);
    write(g, "ふれあい歩道橋", 330, h / 2, 64, "#ffffff", "center", true);
    write(g, "SKYWALK", 790, h / 2, 46, "#9fe0ff");
  }, 512);
  b.box(0, deck + 1.65, z0 + 0.03, 5.5, 0.62, 0.06, 0x1a2230);
  for (const x of [-2.6, 2.6]) b.box(x, deck + 1.3, z0 + 0.03, 0.06, 0.5, 0.06, 0xb8c2cc, "alloy");
  for (const x of [-40, -20, 20, 40]) lampE28(s, x, z0 + 1.5, deck, 2.4);
  // Avenue lamps and the near pavement.
  for (const x of [-30, -10, 10, 30]) lampE28(s, x, 34.6, y0, 7);
  for (const x of [-36, -18, 18, 36]) s.tree(x, 47 + (x > 0 ? 6 : 6), 7.5, 2.4, Math.abs(x), y0);
  // Civic axis: a long plaza of milky lamps leading to the towers.
  for (let z = 58; z <= 106; z += 8)
    for (const x of [-9, 9]) {
      b.rod(x, y0 + 2.6, z, 0.06, 5.2, 0x5a6470);
      b.box(x, y0 + 5.6, z, 0.34, 0.7, 0.34, 0xe8f0ff, "lit", 0, 0, true);
      b.glow(x, y0 + 5.6, z, 2.8, 2.8, 0xd8e6ff, 0.4);
      if (z < 80) s.pool(x, y0 + 5.6, z, 4);
    }
  for (let z = 60; z <= 104; z += 8) for (const x of [-15, 15]) s.tree(x, z, 6.5, 2.2, z, y0);
  // Mid-rise civic and office blocks flanking the axis.
  const blocks: [number, number, number, number, number, number][] = [
    [-34, 64, 22, 20, 28, 0x3a4658],
    [-30, 92, 18, 20, 36, 0x46505e],
    [34, 66, 22, 22, 24, 0x404a58],
    [31, 94, 18, 18, 40, 0x384454],
    [-56, 80, 20, 24, 46, 0x343e4e],
    [58, 84, 22, 24, 50, 0x3c4656],
    [-22, 165, 24, 20, 54, 0x323c4c],
    [26, 170, 24, 20, 60, 0x3a4454],
  ];
  for (const [x, z, w, d, h, c] of blocks) {
    k.add(x, y0, z, w, h, d, c, 0);
    k.add(x, y0 + h, z, w + 0.3, 0.6, d + 0.3, 0xcfe8ff, 2);
    k.add(x, y0, z - d / 2 - 0.05, w, 4.5, 0.1, 0xffe2b8, 2);
  }
  // Twin towers: corner piers, travelling light fins, setbacks and split crowns.
  const towers: { x: number; hi: number; lo: number; m: number }[] = [
    { x: -13, hi: 76, lo: 72, m: -1 },
    { x: 13, hi: 72, lo: 76, m: 1 },
  ];
  const tz = 125;
  k.add(0, y0, tz + 4, 50, 20, 22, 0x3a4454, 0);
  k.add(0, y0, tz - 7.05, 18, 16, 0.2, 0xffe2b8, 2);
  k.add(0, y0 + 20, tz + 4, 50.4, 0.6, 22.4, 0xcfe8ff, 2);
  k.add(0, 34, tz, 9, 3.2, 5, 0x9fc8e0, 3);
  for (const t of towers) {
    k.add(t.x, y0, tz, 17, 55, 15, 0x404c5e, 0);
    for (const ex of [-1, 1])
      for (const ez of [-1, 1]) k.add(t.x + ex * 8, y0, tz + ez * 7, 1.6, 55, 1.6, 0x9aa2ae, 1);
    for (const fx of [-3, 0, 3]) k.add(t.x + fx, y0 + 4, tz - 7.6, 0.4, 48, 0.3, 0x9fd8ff, 4);
    k.add(t.x, 52, tz, 18, 0.8, 16, 0xcfe8ff, 2);
    k.add(t.x, 52.8, tz, 13.5, 11, 12, 0x485468, 0);
    k.add(t.x, 63.5, tz, 14, 0.7, 12.5, 0xcfe8ff, 2);
    // Split crown: two prisms of different heights with chamfered caps.
    for (const [dx, top] of [
      [-3.5 * t.m, t.hi],
      [3.5 * t.m, t.lo],
    ] as const) {
      k.add(t.x + dx, 64.2, tz, 6, top - 64.2, 11, 0x505c70, 0);
      k.add(t.x + dx, top, tz, 4.6, 1.6, 4.6, 0x9aa2ae, 1, Math.PI / 4);
      k.add(t.x + dx, top - 1.2, tz, 6.2, 0.5, 11.2, 0xcfe8ff, 2);
      const blink = b.glow(t.x + dx, top + 2.1, tz, 1.6, 1.6, 0xff3030, 0.9);
      s.tick((time) => {
        blink.material.opacity = Math.max(0, Math.sin(time * 2.6 + t.x)) ** 6 * 0.95;
      });
    }
  }
}

function tochomae(s: Square) {
  e28Boundary(s);
  e28Canopy(s);
  e28Island(s);
  civicHall(s);
  nightLibrary(s);
  e28Vista(s);
  traffic(s);
  // Rear blocks behind the stairs and side backdrops above the colonnade.
  for (const side of [-1, 1]) {
    s.skyline.add(side * 15, 0, -10, 18, 14, 12, 0x3a4454, 0);
    s.skyline.add(side * 15, 0, -4.05, 18, 3.6, 0.2, 0xffe2b8, 2);
    s.skyline.add(side * 30, 0, -14, 12, 28, 14, 0x343e4e, 0);
  }
  s.skyline.add(-30, 0, 18, 12, 42, 20, 0x3a4658, 0);
  s.skyline.add(-30, 42, 18, 12.3, 0.6, 20.3, 0xcfe8ff, 2);
  s.walk(
    [
      [-11, 5.5],
      [11, 5.5],
      [11.4, 27.4],
      [-11.4, 27.4],
    ],
    s.low ? 3 : 5,
  );
  s.walk(
    [
      [-60, 48.4],
      [60, 48.4],
      [60, 49.6],
      [-60, 49.6],
    ],
    s.low ? 2 : 5,
    3.2,
    1.1,
  );
  s.walk(
    [
      [-50, 33.6],
      [50, 33.6],
      [50, 34.1],
      [-50, 34.1],
    ],
    s.low ? 1 : 3,
    -3,
  );
}

// The ground, sky and haze follow the line (day or night); populate adds the
// stop's own boundary, canopy, shops, vista and walkers.
export function arrivalSquare(
  spec: Platform,
  low: boolean,
  populate?: (s: Square) => void,
): { root: T.Group; update: (dt: number) => void } {
  const s = new Square(spec, low);
  (populate ?? (s.day ? higashiIkebukuro : tochomae))(s);
  return finish(s);
}
