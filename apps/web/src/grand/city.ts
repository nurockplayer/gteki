// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
/** The district: PLATEAU masses with procedural façades, the stores' LOD2 shells, streets, the Kōshū-kaidō deck and its traffic. */
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import polygonClipping from "polygon-clipping";
import departments from "../../../../stations/shinjuku/data/department-stores.json";
import surface from "../../../../stations/shinjuku/data/surface.json";
import survey from "../../../../stations/shinjuku/data/survey-city.json";
import { blocksFrom } from "./blocks.ts";
import east from "./east-district.json";
import maruiMen from "./marui-men.json";
import { Kit, clock, glass, hash, lamp, material, seeded, text, type Draw } from "./kit.ts";
import { inside, type P2 } from "./nav.ts";
import { CORRIDOR, DECK, EXITS, EXIT_W, GROUND, HALL, S, WORKS, Y, deckEdge, inCorridor, type Block, type Door } from "./plan.ts";
import { THEMES, type Theme } from "./themes.ts";

export const night = { value: 0.6 };
/** floor height, bay, window share across and up; style 0 punched 1 curtain 2 ribbon 3 ribs 4 stone piers. */
export interface Look { color: number; p: [number, number, number, number]; style: number; lit: number; shop: number }
export class Faces {
  pos: number[] = []; nor: number[] = []; col: number[] = []; uv: number[] = []; p: number[] = []; q: number[] = [];
  private c = new THREE.Color();
  tri(pts: THREE.Vector3[], n: THREE.Vector3, uv: [number, number][], look: Look, seed: number, h: number) {
    this.c.set(look.color);
    pts.forEach((v, i) => { this.pos.push(v.x, v.y, v.z); this.nor.push(n.x, n.y, n.z); this.col.push(this.c.r, this.c.g, this.c.b); this.uv.push(...uv[i]!); this.p.push(...look.p); this.q.push(seed, look.style + look.shop * 10, look.lit, h); });
  }
  wall(a: P2, b: P2, y0: number, y1: number, look: Look, seed: number, h: number) {
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 0.05) return;
    const n = new THREE.Vector3(-(b[1] - a[1]) / L, 0, (b[0] - a[0]) / L), v = (p: P2, y: number) => new THREE.Vector3(p[0], y, p[1]);
    this.tri([v(a, y0), v(b, y0), v(b, y1)], n, [[0, y0], [L, y0], [L, y1]], look, seed, h); this.tri([v(a, y0), v(b, y1), v(a, y1)], n, [[0, y0], [L, y1], [0, y1]], look, seed, h);
  }
  mesh(): THREE.Mesh {
    const g = new THREE.BufferGeometry(), f = (a: number[], n: number) => new THREE.Float32BufferAttribute(a, n);
    g.setAttribute("position", f(this.pos, 3)); g.setAttribute("normal", f(this.nor, 3)); g.setAttribute("color", f(this.col, 3)); g.setAttribute("aUv", f(this.uv, 2)); g.setAttribute("aP", f(this.p, 4)); g.setAttribute("aQ", f(this.q, 4));
    const m = new THREE.Mesh(g, facade()); m.castShadow = m.receiveShadow = true; m.name = "facades"; return m;
  }
}
/** Fascia lettering for shops nobody surveyed: trades, not names. */
let names: THREE.CanvasTexture | null = null;
function shopNames() {
  if (names) return names; const c = document.createElement("canvas"); c.width = c.height = 1024; const g = c.getContext("2d")!; g.fillStyle = "#000"; g.fillRect(0, 0, 1024, 1024);
  ["ドラッグストア", "珈琲と軽食", "ベーカリー", "花と緑", "文具・雑貨", "めがね", "くつ・かばん", "中華そば", "立ち食いそば", "居酒屋", "カラオケ", "書店", "美容室", "和菓子", "写真・現像", "スマホ修理", "薬局", "定食", "外貨両替", "ゲーム"].forEach((s, i) => text(g, s, (i % 2) * 512 + 256, Math.floor(i / 2) * 96 + 48, 66, "#fff", { align: "center", weight: 800, max: 480 }));
  names = new THREE.CanvasTexture(c); names.anisotropy = 8; return names;
}
function facade(): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78, side: THREE.DoubleSide });
  m.onBeforeCompile = s => {
    s.uniforms.uNight = night; s.uniforms.uNames = { value: shopNames() };
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nattribute vec2 aUv;attribute vec4 aP;attribute vec4 aQ;varying vec2 fU;flat varying vec4 fP;flat varying vec4 fQ;varying float fUp;varying vec3 fW;flat varying vec3 fN;").replace("#include <begin_vertex>", "#include <begin_vertex>\nfW=(modelMatrix*vec4(position,1.)).xyz;fN=normal;fU=aUv;fP=aP;fQ=aQ;fUp=normal.y;");
    s.fragmentShader = s.fragmentShader.replace("#include <common>", `#include <common>
      varying vec2 fU;flat varying vec4 fP;flat varying vec4 fQ;varying float fUp;varying vec3 fW;flat varying vec3 fN;uniform float uNight;uniform sampler2D uNames;
      float h2(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
      float n2(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h2(i),h2(i+vec2(1,0)),f.x),mix(h2(i+vec2(0,1)),h2(i+1.),f.x),f.y);}
      float bx(float x,float a,float b){float w=max(fwidth(x),.0006);return smoothstep(a-w,a+w,x)*(1.-smoothstep(b-w,b+w,x));}
      float bx2(float x,float a,float b){return step(a,x)*step(x,b);}
      vec3 shelves(vec2 s,float id,float k,float blur){vec3 wall=mix(vec3(.56,.5,.42),vec3(.6,.6,.58),step(.4,k));float lit=.8+.35*smoothstep(.4,2.6,s.y);if(s.y>2.3)return wall*1.15;
        vec2 g=vec2(s.x*3.4,(s.y-.1)*2.3),i=floor(g),f=fract(g);float h=h2(i+id*13.);vec3 goods=(mix(vec3(.46,.42,.37),vec3(.22,.25,.3),step(.6,h2(vec2(floor(i.x/3.),i.y)+id)))+.11*cos(6.283*(h2(vec2(floor(i.x/3.),i.y+4.)+id)+vec3(0.,.2,.45))))*(.7+.45*h);
        float in1=step(.07,f.x)*step(f.x,.93)*step(.09,f.y)*step(f.y,.42+.45*h)*step(.12,h);goods*=1.08-.5*pow(abs(f.x-.5)*2.,3.);vec3 c=wall*.62;c=mix(c,goods,in1);c=mix(c,vec3(.36,.27,.19),step(f.y,.08));return mix(c,mix(wall*.6,vec3(.42,.39,.36),.5),blur)*lit;}
      void face(inout vec3 c,inout float r,inout vec3 e){
        vec2 du=dFdx(fU),dv=dFdy(fU);float fw=max(length(du),length(dv));float sd=fQ.x*97.;if(fUp>.5){c*=.62+.25*n2(fU*.6)+.18*n2(fU*9.);return;}
        float shop=step(9.,fQ.y),st=mod(fQ.y,10.);vec2 u=fU;
        c*=.9+.12*n2(u*vec2(.35,.12)+sd)+.07*n2(u*7.);c*=1.-.16*smoothstep(3.,0.,u.y)-.14*n2(vec2(u.x*2.3,u.y*.09)+sd);
        float g0=4.1;
        if(shop>.5&&u.y<g0){float bay=3.4+2.*h2(vec2(sd,3.));vec2 g=vec2(u.x/bay,u.y);float id=floor(g.x),k=h2(vec2(id,sd)),fx=fract(g.x);
          float win=bx(fx,.04,.96)*bx(g.y,.22,2.95),band=bx(fx,.03,.97)*bx(g.y,3.08,3.9),door=step(.5,h2(vec2(id,sd+2.)));
          vec3 hue=mix(vec3(.13,.14,.16),.34+.22*cos(6.283*(k+vec3(0.,.33,.67))),step(.45,h2(vec2(id,sd+7.)))*.8),warm=mix(vec3(1.,.82,.6),vec3(.94,.97,1.),step(.66,k));
          // The room behind the glass: the view ray is cast into a box one bay wide.
          vec3 v=normalize(fW-cameraPosition),N=normalize(fN),d=vec3(v.x*N.z-v.z*N.x,v.y,max(.05,-dot(v,N)));if(abs(d.x)<1e-4)d.x=1e-4;if(abs(d.y)<1e-4)d.y=1e-4;
          vec3 p=vec3(fx*bay,g.y,0.);float D=3.+2.4*k,tb=D/d.z,tx=((d.x>0.?bay:0.)-p.x)/d.x,ty=((d.y>0.?3.05:.1)-p.y)/d.y,t=min(tb,min(tx,ty));vec3 q=p+d*t,room;float blur=smoothstep(.05,.22,fw);
          if(ty<=min(tb,tx))room=d.y>0.?vec3(.5)+1.3*bx2(fract(q.x/1.3),.2,.8)*bx2(fract(q.z/1.5),.38,.62):mix(vec3(.42,.36,.29),vec3(.5,.49,.47),step(.5,k))*(1.-.18*(1.-blur)*max(step(.96,fract(q.x*1.6)),step(.96,fract(q.z*1.6))));
          else room=shelves(vec2(tb<tx?q.x:q.z+7.,q.y),id+sd,k,blur);
          room*=1.12-.11*q.z;
          for(int i=2;i>=0;i--){float z=.55+float(i)*1.05,tm=z/d.z;if(tm>=t)continue;vec3 m=p+d*tm;float s=h2(vec2(id*3.+float(i),sd+11.)),x=bay*(.18+.64*s),a=0.;vec3 col=vec3(0.);
            if(h2(vec2(id+float(i)*5.,sd+13.))>.4){float hx=abs(m.x-x),y=m.y-.1;a=max(step(length(vec2(hx,(y-1.58)*.85)),.105),max(step(hx,.2-.05*smoothstep(1.,1.45,y))*step(.75,y)*step(y,1.44),step(hx,.15)*step(.03,hx)*step(y,.76)));col=y>1.46?vec3(.3,.2,.15):y>.76?mix(vec3(.14,.17,.23),vec3(.45,.36,.28),h2(vec2(s,3.))):vec3(.1,.1,.12);}
            float w=bay*(.16+.12*s),cx=bay-x,hx=abs(m.x-cx);if(hx<w&&m.y<1.32&&i<2){float top=step(.88,m.y),item=h2(floor(vec2(m.x*5.5,1.))+id);if(top<.5||m.y<.95+.32*item){a=1.;col=top>.5?.36+.13*cos(6.283*(item+vec3(0.,.2,.45))):mix(vec3(.36,.25,.16),vec3(.5,.48,.45),step(.5,k))*(.8+.2*m.y);}}
            room=mix(room,col*(1.15-.1*z),a);}
          float bar=max(1.-bx2(g.y,0.,2.42)*1.,0.)*bx2(g.y,2.42,2.5)+door*(bx2(fx,.345,.36)+bx2(fx,.495,.505)+bx2(fx,.64,.655))*step(g.y,2.42);room*=1.-.85*min(1.,bar);
          c=mix(c*.55,vec3(.05),win);r=mix(r,.07,win);e+=win*warm*room*(.32+.62*uNight);
          float n=floor(h2(vec2(id,sd+5.))*20.);vec2 l=vec2((fx-.5)*bay/3.+.5,(g.y-3.2)/.56);float ink=l.x>0.&&l.x<1.&&l.y>0.&&l.y<1.?textureGrad(uNames,vec2((mod(n,2.)+l.x)*.5,1.-(floor(n/2.)+1.-l.y)*.09375),vec2(du.x/6.,du.y*.1674),vec2(dv.x/6.,dv.y*.1674)).r:0.;
          c=mix(c,hue*.6,band);e+=band*mix(hue*(.12+.3*uNight),vec3(.8,.78,.72),ink);
          return;}
        vec2 g=vec2(u.x/fP.y,(u.y-(shop>.5?g0:0.))/fP.x),id=floor(g),f=fract(g);float edge=min(fwidth(g.x),1.);
        if(u.y>fQ.w-1.1){c*=.86;return;}
        float w=0.;vec3 frame=c;
        if(st<.5)w=bx(f.x,.5-fP.z*.5,.5+fP.z*.5)*bx(f.y,.28,.28+fP.w);
        else if(st<1.5){w=bx(f.x,.03,.97)*bx(f.y,.05,.97);c=mix(c,c*.8,.4);}
        else if(st<2.5)w=bx(f.y,.3,.3+fP.w)*bx(f.x,.02,.98);
        else if(st<3.5){float rib=abs(fract(u.x/.62)-.5);c*=mix(1.,.72+.42*smoothstep(.1,.32,rib),1.-smoothstep(.2,.8,fwidth(u.x/.62)));c*=1.-.35*(1.-smoothstep(.0,.03,abs(f.y-.02)));}
        else{float pier=smoothstep(.32,.4,abs(f.x-.5));c*=.88+.24*pier;w=bx(f.x,.24,.76)*bx(f.y,.16,.84);c*=1.-.3*(1.-smoothstep(0.,.03,abs(f.y-.02)));}
        if(w>0.){float k=h2(id+sd);if(st>.5)k=mix(h2(vec2(floor(id.x/5.),id.y)+sd),k,.22);float on=smoothstep(1.-fQ.z-.03,1.-fQ.z+.03,k);float blind=.55+.45*step(h2(id+sd+4.)*.8,f.y);
          vec3 gl=mix(vec3(.035,.05,.065),vec3(.09,.12,.14),h2(id+sd+9.)*.35+.3);c=mix(c,gl,w);r=mix(r,.06+.05*k,w);
          vec3 tone=mix(vec3(1.,.75,.45),vec3(.86,.95,1.),step(.55,h2(vec2(id.y,sd))));
          float mull=st>.5&&st<2.5?.86+.14*step(.06,abs(fract(f.x*2.)-.5)):1.;
          e+=w*on*tone*blind*mull*(.03+.62*uNight)*(.55+.45*n2(f*vec2(5.,3.)+id));}
      }`)
      .replace("#include <color_fragment>", "#include <color_fragment>\nfloat fR=roughness;vec3 fE=vec3(0.);face(diffuseColor.rgb,fR,fE);").replace("#include <roughnessmap_fragment>", "float roughnessFactor=fR;").replace("#include <emissivemap_fragment>", "totalEmissiveRadiance+=fE;");
  };
  return m;
}

const MAP = { x0: GROUND[0]![0], z0: GROUND[0]![1], W: GROUND[1]![0] - GROUND[0]![0], H: GROUND[2]![1] - GROUND[0]![1] };
/** Metres from each square metre of ground to the nearest painted shape. */
function gaps(paint: (g: CanvasRenderingContext2D, line: (r: readonly P2[]) => void) => void, smooth: number): Float32Array {
  const { x0, z0, W, H } = MAP, cv = document.createElement("canvas"); cv.width = W; cv.height = H; const g = cv.getContext("2d", { willReadFrequently: true })!;
  paint(g, r => { g.beginPath(); r.forEach((p, i) => i ? g.lineTo(p[0] - x0, p[1] - z0) : g.moveTo(p[0] - x0, p[1] - z0)); g.closePath(); });
  const px = g.getImageData(0, 0, W, H).data, d = new Float32Array(W * H); for (let i = 0; i < d.length; i++) d[i] = px[i * 4 + 3]! > 127 ? 0 : 99;
  const near = (i: number, j: number, c: number) => { if (d[j]! + c < d[i]!) d[i] = d[j]! + c; };
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { const i = y * W + x; near(i, i - 1, 1); near(i, i - W, 1); near(i, i - W - 1, 1.414); near(i, i - W + 1, 1.414); }
  for (let y = H - 2; y > 0; y--) for (let x = W - 2; x > 0; x--) { const i = y * W + x; near(i, i + 1, 1); near(i, i + W, 1); near(i, i + W + 1, 1.414); near(i, i + W - 1, 1.414); }
  for (let n = 0; n < smooth; n++) { const s = d.slice(); for (let y = 2; y < H - 2; y++) for (let x = 2; x < W - 2; x++) { let v = 0; for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) v += s[(y + j) * W + x + i]!; d[y * W + x] = v / 25; } }
  return d;
}
interface Mark { x: number; z: number; ry: number; half: number }
/** Points about nine metres apart down the middle of every carriageway, where the gap field has its ridge. */
function centreLines(d: Float32Array, lo: number, hi: number, kerb: number): Mark[] {
  const { x0, z0, W, H } = MAP, on = new Uint8Array(W * H), out: Mark[] = [], R = 7;
  for (let y = 3; y < H - 3; y++) for (let x = 3; x < W - 3; x++) { const i = y * W + x, v = d[i]!; if (v > lo && v < hi && Math.hypot(d[i + 2]! - d[i - 2]!, d[i + 2 * W]! - d[i - 2 * W]!) < 2.2) on[i] = 1; }
  for (let y = R; y < H - R; y++) for (let x = R; x < W - R; x++) {
    if (!on[y * W + x] || out.some(m => Math.hypot(m.x - x - x0, m.z - y - z0) < 9)) continue;
    let n = 0, sx = 0, sy = 0, xx = 0, yy = 0, xy = 0; for (let j = -R; j <= R; j++) for (let i = -R; i <= R; i++) if (on[(y + j) * W + x + i]) { n++; sx += i; sy += j; xx += i * i; yy += j * j; xy += i * j; }
    sx /= n; sy /= n; xx = xx / n - sx * sx; yy = yy / n - sy * sy; xy = xy / n - sx * sy; const mid = (xx + yy) / 2, far = Math.hypot((xx - yy) / 2, xy);
    if (n < 9 || mid - far > (mid + far) * 0.13) continue; // a junction or a forecourt, not a street
    const a = Math.atan2(xy, mid + far - yy), m = { x: x + sx + x0, z: y + sy + z0, ry: Math.atan2(Math.cos(a), Math.sin(a)), half: d[y * W + x]! - kerb }; if (!out.some(q => Math.hypot(q.x - m.x, q.z - m.z) < 8)) out.push(m);
  }
  return out;
}
/**
 * Road polygons stop near the station. East of it the carriageway is inferred: open ground more than a pavement's
 * width from any building, and not so wide that it must be a square or a park.
 */
function streets(mat: THREE.MeshStandardMaterial, blocks: readonly Block[]): Mark[] {
  const d = gaps((g, line) => { g.fillStyle = "#fff"; for (const b of blocks) { line(b.ring); g.fill(); } }, 4), { x0, z0, W, H } = MAP;
  const plaza = S.to(150, -52), out = new Uint8Array(W * H), far = d.slice(); for (let i = 0; i < d.length; i++) { const x = (i % W) + x0, z = Math.floor(i / W) + z0, keep = Math.min(1, Math.max(0, (Math.hypot(x - plaza[0], z - plaza[1]) - 62) / 12)) * Math.min(1, Math.max(0, (x - 150) / 12)); if (keep < 1) far[i] = 0; out[i] = Math.min(255, d[i]! * 8) * (d[i]! > 4 && keep < 1 ? Math.min(1, 0.4 * keep + 0.2) : 1); }
  const map = new THREE.DataTexture(out, W, H, THREE.RedFormat); map.minFilter = map.magFilter = THREE.LinearFilter; map.unpackAlignment = 1; map.needsUpdate = true;
  const before = mat.onBeforeCompile; mat.onBeforeCompile = (s, r) => { before.call(mat, s, r); s.uniforms.uGap = { value: map }; s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\nuniform sampler2D uGap;").replace("#include <roughnessmap_fragment>", `{float gap=texture2D(uGap,vec2((gW.x-(${x0.toFixed(1)}))/${W.toFixed(1)},(gW.z-(${z0.toFixed(1)}))/${H.toFixed(1)})).r*31.9;float px=max(fwidth(gap),.02);float road=smoothstep(4.2-px,4.2+px,gap)*(1.-smoothstep(17.,17.+px*2.,gap));float kerb=smoothstep(4.-px,4.,gap)*(1.-smoothstep(4.2,4.2+px,gap));float line=smoothstep(4.75-px,4.75,gap)*(1.-smoothstep(4.9,4.9+px,gap));
      vec3 tar=vec3(.2,.197,.19)*(.78+.34*h21(floor(gW.xz*60.))*(1.-smoothstep(.2,1.,fwidth(gW.x*60.)))+.3*vn(gW.xz*.22));tar*=1.-.3*smoothstep(.72,.8,vn(gW.xz*.09+7.))*smoothstep(.3,.6,vn(gW.xz*.6));tar=mix(tar,vec3(.7,.69,.66),line*.8);diffuseColor.rgb=mix(diffuseColor.rgb,tar,road);diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.42,.41,.39),kerb);}
      #include <roughnessmap_fragment>`); }; const key = mat.customProgramCacheKey() + "-gap"; mat.customProgramCacheKey = () => key;
  return centreLines(far, 6.4, 16, 4.2);
}

const sum = (r: readonly P2[]) => r.reduce((a, p, i) => { const q = r[(i + 1) % r.length]!; return a + p[0] * q[1] - q[0] * p[1]; }, 0);
/** Outlines ordered so walls face out. */
export const outward = (r: readonly P2[]) => (sum(r) > 0 ? [...r].reverse() : [...r]);
export function flat(ring: readonly P2[], holes: readonly P2[][], y: number | ((x: number, z: number) => number)): THREE.BufferGeometry {
  const v = (r: readonly P2[]) => r.map(p => new THREE.Vector2(p[0], -p[1]));
  const a = v(ring), b = holes.map(v), shape = new THREE.Shape(a); shape.holes = b.map(h => new THREE.Path(h));
  const g = new THREE.ShapeGeometry(shape); g.rotateX(-Math.PI / 2); g.deleteAttribute("uv");
  const p = g.getAttribute("position"); for (let i = 0; i < p.count; i++) p.setY(i, typeof y === "number" ? y : y(p.getX(i), p.getZ(i)));
  return g.index ? g.toNonIndexed() : g;
}

const TRADES = ["居酒屋", "カラオケ", "ラーメン", "喫茶", "薬", "焼鳥", "寿司", "眼鏡", "歯科", "書店", "麻雀", "カレー", "珈琲", "整体", "占い", "そば処", "バー", "ホテル", "質", "餃子"];
const COLORS = ["#c8202c", "#f2c21a", "#1460a8", "#0d7a4f", "#e8e6df", "#e4610f", "#5a2a83", "#111417", "#d43a7c", "#0a8fa5"];
const vertical = (s: string, bg: string): Draw => (g, w, h) => {
  g.fillStyle = bg; g.fillRect(0, 0, w, h); const dark = bg === "#f2c21a" || bg === "#e8e6df"; g.strokeStyle = dark ? "#c8202c" : "#fff"; g.lineWidth = 36; g.strokeRect(40, 40, w - 80, h - 80);
  const n = s.length, step = (h - 300) / n; [...s].forEach((c, i) => text(g, c, w / 2, 150 + step * (i + 0.5), Math.min(720, step * 0.92), dark ? "#14181b" : "#fff", { align: "center", weight: 800 }));
};
const STORE_LOOK: Record<string, Look> = {
  "9c5db9af": { color: 0x424650, p: [4.45, 3, 0.78, 0.55], style: 2, lit: 0.7, shop: 0 },
  "2bfa431f": { color: 0xc6b098, p: [4.8, 4, 0.5, 0.45], style: 4, lit: 0.6, shop: 0 },
  eeca0e71: { color: 0xc9b795, p: [4.6, 3.6, 0.5, 0.6], style: 4, lit: 0.72, shop: 0 }, "4437dbf7": { color: 0x4d443b, p: [4.6, 5, 0.4, 0.5], style: 3, lit: 0.4, shop: 0 },
  "5c2afdef": { color: 0x8c8a84, p: [4.2, 3, 0.8, 0.45], style: 2, lit: 0.7, shop: 0 }, "6c808c9c": { color: 0xdedad0, p: [4.5, 2.4, 0.5, 0.4], style: 3, lit: 0.3, shop: 0 },
  c2144cb0: { color: 0xcdb7a2, p: [4.8, 4, 0.42, 0.42], style: 0, lit: 0.55, shop: 0 }, "0d92c4c0": { color: 0xeceae4, p: [4.1, 3.2, 0.7, 0.5], style: 2, lit: 0.8, shop: 0 },
  "6043ff0b": { color: 0x6d6a68, p: [4.4, 3, 0.8, 0.5], style: 1, lit: 0.6, shop: 0 }, df40b0c1: { color: 0xe7e4dd, p: [4.3, 5, 0.4, 0.4], style: 3, lit: 0.4, shop: 0 },
  f7a93b6b: { color: 0x8a5a49, p: [4, 3.4, 0.45, 0.42], style: 0, lit: 0.6, shop: 0 }, "6a5be1be": { color: 0x90a2ab, p: [4.2, 1.8, 0.95, 0.9], style: 1, lit: 0.55, shop: 0 },
};
const code = (id: string) => id.slice(5, 13);

export interface City { group: THREE.Group; passageDoors: THREE.Group; update(dt: number): void; blocks: Block[]; screen: THREE.Object3D; fromRoof(id: string): THREE.Group }
export function cityBlocks(): Block[] {
  return blocksFrom(departments.buildings, surface.buildings, survey.buildings, east.buildings, [maruiMen]);
}
/** Openings in the street ground: the cutting, the Kōshū-kaidō deck and both exits. */
export function groundHoles(): P2[][] {
  const { north, south } = deckEdge;
  return [CORRIDOR, [...north, ...[...south].reverse()], ...EXITS.map(e => S.rect(e.u0, e.u1, EXIT_W.hole[0], EXIT_W.hole[1]))];
}
/** The stone ground at street level, with the openings cut out. */
export function groundGeometry(): THREE.BufferGeometry {
  // The openings overlap (the deck crosses the cutting), so merge them before cutting; ShapeGeometry holes cannot overlap.
  type Poly = [number, number][][];
  const cut = groundHoles().map(h => [h.map(p => [p[0], p[1]] as [number, number])] as Poly);
  const parts = polygonClipping.difference([GROUND.map(p => [p[0], p[1]] as [number, number])] as Poly, ...cut)
    .map(poly => flat(poly[0]!.slice(0, -1), poly.slice(1).map(h => h.slice(0, -1)), 0));
  return mergeGeometries(parts)!;
}

export function buildCity(blocks: Block[], doors: readonly Door[], low: boolean): City {
  const root = new THREE.Group(); root.name = "city";
  const shells = new Map(departments.buildings.map(b => [b.id, b])), faces = new Faces(), kit = new Kit("street", undefined, 70), rnd = seeded(2026);
  const M = { stone: material("granite", { rough: 0.6 }), paint: material("plain", { rough: 0.5 }), steel: material("metal", { metal: 0.8, rough: 0.35 }), rough: material("plain", { rough: 0.95 }), wood: material("wood", { rough: 0.55 }), marble: material("marble", { rough: 0.2 }), leaf: material("grass", { rough: 0.95 }) };
  const L = lamp(2.4), warm = lamp(1.8);
  const { north, south } = deckEdge;
  const holes = groundHoles();

  // Buildings.
  for (const b of blocks) {
    const ring = outward(b.ring), seed = (hash(b.id) % 997) / 997, shell = shells.get(b.id);
    if (shell) {
      const look = STORE_LOOK[code(b.id)]!, all = code(b.id) === "df40b0c1";
      for (const f of shell.surfaces) {
        const pts = f.rings[0]!.map(p => new THREE.Vector3(p[0]!, p[2]!, -p[1]!)), n = new THREE.Vector3();
        for (let i = 0; i < pts.length; i++) n.add(pts[i]!.clone().cross(pts[(i + 1) % pts.length]!));
        if (n.lengthSq() < 1e-6) continue; n.normalize();
        const mid = pts.reduce((a, p) => a.add(p), new THREE.Vector3()).divideScalar(pts.length), lift = all ? Y.southCeil + 0.2 : inCorridor(mid.x, mid.z) ? 6.6 : 0;
        if (Math.abs(n.y) > 0.9 && mid.y < 1) continue;
        for (const p of pts) p.y = Math.max(p.y, lift);
        const u = Math.abs(n.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(n.z, 0, -n.x).normalize(), v = n.clone().cross(u), o = pts[0]!;
        const plan = (r: THREE.Vector3[]) => r.map(p => { const d = p.clone().sub(o); return new THREE.Vector2(d.dot(u), d.dot(v)); });
        const inner = f.rings.slice(1).map(r => r.map(p => new THREE.Vector3(p[0]!, Math.max(p[2]!, lift), -p[1]!))), flatPts = [pts, ...inner].flat();
        for (const t of THREE.ShapeUtils.triangulateShape(plan(pts), inner.map(plan))) {
          const q = t.map(i => flatPts[i]!); faces.tri(q, n, q.map(p => [Math.abs(n.y) > 0.9 ? p.x : p.dot(u), Math.abs(n.y) > 0.9 ? p.z : p.y] as [number, number]), look, seed, shell.height);
        }
      }
      continue;
    }
    const tall = b.h > 45, k = seed * 7.13 % 1, tones = tall ? [0x8b969c, 0xa8aeb0, 0x6e7a82, 0xb8b2a6] : [0xb9b1a4, 0xa39a8e, 0xc9c6bf, 0x8e8a86, 0xa98f7c, 0x9aa3a6, 0xd3cbbb, 0x7d7672];
    const look: Look = STORE_LOOK[code(b.id)] ?? { color: tones[Math.floor(k * tones.length)]!, p: [3.3 + k * 0.8, tall ? 1.6 : 2 + seed * 1.8, 0.46 + k * 0.3, 0.42 + seed * 0.14], style: tall ? (k > 0.35 ? 1 : 2) : seed < 0.55 ? 0 : seed < 0.8 ? 2 : 1, lit: 0.34 + 0.4 * k, shop: 1 };
    ring.forEach((p, i) => faces.wall(p, ring[(i + 1) % ring.length]!, 0, b.h, look, seed, b.h));
    const v2 = ring.map(p => new THREE.Vector2(p[0], p[1]));
    for (const t of THREE.ShapeUtils.triangulateShape(v2, [])) { const q = t.map(i => new THREE.Vector3(ring[i]![0], b.h, ring[i]![1])); faces.tri(q, new THREE.Vector3(0, 1, 0), q.map(p => [p.x, p.z]), { ...look, color: 0x85868a }, seed, b.h); }
    // Roof plant and street signs.
    const cx = ring.reduce((a, p) => a + p[0], 0) / ring.length, cz = ring.reduce((a, p) => a + p[1], 0) / ring.length, area = Math.abs(sum(ring)) / 2, near = Math.hypot(cx - 200, cz + 440) < 420;
    if (area > 90 && inside(ring, cx, cz)) {
      const s = Math.min(6, Math.sqrt(area) * 0.3); kit.box(M.rough, 0x9ea2a4, cx, b.h + s * 0.25, cz, s, s * 0.5, s * 0.8, k * 3);
      if (k > 0.5) kit.rod(M.rough, 0xbfc3c4, cx + s * 0.8, b.h + 1.3, cz, 0.9, 2.6);
      for (let i = 0; i < 3; i++) if (inside(ring, cx - s + i * 1.6, cz + s)) kit.box(M.rough, 0xc9ccca, cx - s + i * 1.6, b.h + 0.5, cz + s, 1.2, 1, 0.9);
    }
    if (!STORE_LOOK[code(b.id)] && near && b.h > 10 && !low) ring.forEach((p, i) => {
      const q = ring[(i + 1) % ring.length]!, len = Math.hypot(q[0] - p[0], q[1] - p[1]), r = seeded(hash(b.id) + i);
      if (len < 5 || r() > 0.62 || inCorridor(p[0], p[1])) return;
      const tx = (q[0] - p[0]) / len, tz = (q[1] - p[1]) / len, nx = -tz, nz = tx, n = 1 + Math.floor(r() * 2);
      for (let c = 0; c < n; c++) {
        const s = TRADES[Math.floor(r() * TRADES.length)]!, bg = COLORS[Math.floor(r() * COLORS.length)]!, h = Math.min(b.h - 6, 3 + r() * 5), w = 0.95 + r() * 0.35, y = 5.2 + r() * Math.max(0, b.h - h - 7), a = 0.6 + c * 2.2;
        if (h < 2) continue;
        kit.in(p[0] + tx * a + nx * (w / 2 + 0.18), y + h / 2, p[1] + tz * a + nz * (w / 2 + 0.18), Math.atan2(tx, tz), () => {
          kit.box(M.steel, 0x2a2f33, 0, 0, 0, w + 0.06, h + 0.06, 0.24); kit.sign(0, 0, 0.13, w, h, 0, `v-${s}-${bg}`, vertical(s, bg), { density: 70, lit: 1.35 }); kit.sign(0, 0, -0.13, w, h, Math.PI, `v-${s}-${bg}`, vertical(s, bg), { density: 70, lit: 1.35 });
        });
      }
    });
  }
  const facades = faces.mesh();
  root.add(facades);

  // Ground and roads.
  const stone = new THREE.Mesh(groundGeometry(), material("granite", { rough: 0.75, angle: 0.15 })); stone.geometry.computeVertexNormals(); stone.receiveShadow = true;
  const tint = (m: THREE.Mesh, c: number) => { const n = m.geometry.getAttribute("position").count, a = new Float32Array(n * 3), k = new THREE.Color(c); for (let i = 0; i < n; i++) k.toArray(a, i * 3); m.geometry.setAttribute("color", new THREE.BufferAttribute(a, 3)); const mat = (m.material as THREE.MeshStandardMaterial).clone(); mat.onBeforeCompile = (m.material as THREE.MeshStandardMaterial).onBeforeCompile; const key = (m.material as THREE.MeshStandardMaterial).customProgramCacheKey() + "-vc"; mat.customProgramCacheKey = () => key; mat.vertexColors = true; m.material = mat; };
  tint(stone, 0xb2aea5); const marks = streets(stone.material as THREE.MeshStandardMaterial, blocks); root.add(stone);
  type Poly = [number, number][][]; const cut = holes.map(h => [h.map(p => [p[0], p[1]] as [number, number])] as Poly), pieces: THREE.BufferGeometry[] = [], roads: P2[][] = [];
  for (const r of [...surface.roads, ...east.roads]) {
    const ring = r.rings[0]!.map(p => [p[0]!, -p[1]!] as [number, number]); roads.push(ring);
    try { for (const poly of polygonClipping.difference([ring], ...cut)) pieces.push(flat(poly[0]!.slice(0, -1), poly.slice(1).map(h => h.slice(0, -1)), 0.012)); } catch { /* a degenerate source ring draws nothing */ }
  }
  const road = new THREE.Mesh(mergeGeometries(pieces)!, material("asphalt", { rough: 0.9 })); road.geometry.computeVertexNormals(); road.receiveShadow = true; tint(road, 0x85868a); root.add(road);
  const onRoad = (x: number, z: number) => roads.some(r => inside(r, x, z)), taken = (x: number, z: number) => holes.some(h => inside(h, x, z)) || inside(WORKS, x, z) || blocks.some(b => inside(b.ring, x, z));

  // Centre dashes, and a crossing every so often.
  const lanes = [...marks.filter(m => !onRoad(m.x, m.z)), ...centreLines(gaps((g, line) => { g.fillStyle = "#fff"; g.fillRect(0, 0, MAP.W, MAP.H); g.globalCompositeOperation = "destination-out"; for (const r of roads) { line(r); g.fill(); g.lineWidth = 0.8; g.stroke(); } }, 2), 3, 14, 0)].filter(m => !taken(m.x, m.z)), zebra: Mark[] = [];
  for (const m of lanes) {
    const c = Math.cos(m.ry), s = Math.sin(m.ry);
    if (m.half > 2.6 && m.half < 11 && !zebra.some(z => Math.hypot(z.x - m.x, z.z - m.z) < 52)) { zebra.push(m); for (let q = -m.half + 0.8; q < m.half - 0.5; q += 0.92) kit.box(M.paint, 0xd6d4cc, m.x + c * q, 0.02, m.z - s * q, 0.46, 0.012, 3.4, m.ry); for (const e of [-1, 1]) kit.box(M.paint, 0xd6d4cc, m.x + s * e * 3.6 + (c * e * m.half) / 2, 0.02, m.z + c * e * 3.6 - (s * e * m.half) / 2, m.half - 0.7, 0.012, 0.32, m.ry); }
    else kit.box(M.paint, 0xd6d4cc, m.x, 0.02, m.z, 0.14, 0.012, 4.4, m.ry);
  }

  // The deck, its parapets and lamps.
  const deckGeo: THREE.BufferGeometry[] = [], quad = (a: P2, b: P2, c: P2, d: P2, ya: number, yb: number, dy: number) => { const g = new THREE.BufferGeometry(); const v = (p: P2, y: number) => [p[0], y + dy, p[1]]; g.setAttribute("position", new THREE.Float32BufferAttribute([v(a, ya), v(d, ya), v(b, yb), v(b, yb), v(d, ya), v(c, yb)].flat(), 3)); deckGeo.push(g); };
  const mixP = (a: P2, b: P2, t: number): P2 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], walkGeo: THREE.BufferGeometry[] = [];
  for (let i = 0; i + 1 < DECK.length; i++) {
    const p = DECK[i]!, q = DECK[i + 1]!, c0: P2 = [p[0], p[1]], c1: P2 = [q[0], q[1]], e = (side: P2, c: P2, d: number): P2 => { const l = Math.hypot(side[0] - c[0], side[1] - c[1]); return mixP(c, side, d / l); };
    quad(e(north[i]!, c0, 8.6), e(north[i + 1]!, c1, 8.6), e(south[i + 1]!, c1, 8.6), e(south[i]!, c0, 8.6), p[2], q[2], 0.005);
    const keep = deckGeo.length;
    quad(north[i]!, north[i + 1]!, e(north[i + 1]!, c1, 8.6), e(north[i]!, c0, 8.6), p[2], q[2], 0.02); quad(e(south[i]!, c0, 8.6), e(south[i + 1]!, c1, 8.6), south[i + 1]!, south[i]!, p[2], q[2], 0.02);
    walkGeo.push(...deckGeo.splice(keep));
    const L2 = Math.hypot(q[0] - p[0], q[1] - p[1]), n = Math.ceil(L2 / 4);
    for (let t = 0; t < n; t++) {
      const f = (t + 0.5) / n, y = p[2] + (q[2] - p[2]) * f, c = mixP(c0, c1, f), ry = Math.atan2(q[0] - p[0], q[1] - p[1]), pitch = -Math.atan2(q[2] - p[2], L2);
      kit.box(M.paint, 0xf2efe6, c[0], y + 0.02, c[1], 0.14, 0.015, 2.2, ry, pitch);
      for (const [side, d] of [[north, 0], [south, 1]] as const) {
        const a = mixP(side[i]!, side[i + 1]!, f), dir = Math.atan2(side[i + 1]![0] - side[i]![0], side[i + 1]![1] - side[i]![1]), sl = Math.hypot(side[i + 1]![0] - side[i]![0], side[i + 1]![1] - side[i]![1]) / n;
        const [u, w] = S.from(a[0], a[1]), hall = !d && u > HALL.u0 - 1.5 && u < HALL.u1 + 1.5 && w > 140;
        if (y > 0.4) kit.box(M.stone, 0x8f918f, a[0], y / 2 - 0.4, a[1], 0.5, Math.max(0.3, y), sl, dir);
        if (!hall) { kit.box(M.steel, 0x7b858a, a[0], y + 1.08, a[1], 0.09, 0.07, sl, dir, pitch); for (let b = 0; b < 4; b++) { const m = mixP(side[i]!, side[i + 1]!, (t + (b + 0.5) / 4) / n); kit.box(M.steel, 0x7b858a, m[0], y + 0.55, m[1], 0.04, 1.05, 0.04, dir); } }
        if (t % 5 === 2 && !hall) { const s = mixP(a, c, 0.06); streetLamp(s[0], y, s[1], Math.atan2(c[0] - a[0], c[1] - a[1])); }
      }
      if (y > 5.5) kit.box(M.rough, 0x7f8281, c[0], y - 0.75, c[1], 30, 0.7, L2 / n + 0.05, ry);
    }
  }
  for (const [list, mat, c] of [[deckGeo, material("asphalt", { rough: 0.9 }), 0x55575a], [walkGeo, material("granite", { rough: 0.7 }), 0xb3b0a8]] as const) { const m = new THREE.Mesh(mergeGeometries([...list])!, mat); m.geometry.computeVertexNormals(); m.receiveShadow = m.castShadow = true; tint(m, c); root.add(m); }

  function streetLamp(x: number, y: number, z: number, ry: number) { kit.in(x, y, z, ry, () => { kit.rod(M.steel, 0x3b4246, 0, 3.6, 0, 0.06, 7.2); kit.box(M.steel, 0x3b4246, 0, 7.15, 0.75, 0.07, 0.07, 1.5); kit.box(M.steel, 0x3b4246, 0, 7.12, 1.4, 0.26, 0.09, 0.7); kit.box(L, 0xffe9c8, 0, 7.06, 1.4, 0.2, 0.03, 0.6); }); }
  function tree(x: number, z: number, s: number, y = 0) {
    kit.rod(M.wood, 0x5b4636, x, y + 1.6 * s, z, 0.11 * s, 3.2 * s); kit.box(M.steel, 0x565b5e, x, y + 0.02, z, 1.3, 0.04, 1.3);
    const autumn = [0x7d8a35, 0xb79a2f, 0x55703a, 0xc4a336][Math.floor(rnd() * 4)]!;
    for (let i = 0; i < 7; i++) { const a = i * 2.4, r = (i ? 0.75 : 0) * s; kit.put("leaf", M.leaf, new THREE.Color(autumn).offsetHSL(0, 0, (rnd() - 0.5) * 0.09).getHex(), x + Math.cos(a) * r, y + (3.4 + (i % 3) * 0.72) * s, z + Math.sin(a) * r, 1.9 * s, 1.55 * s, 1.9 * s, a, a * 0.4); }
  }
  // Trees, lamps and lit windows along the stores; nothing within reach of a door.
  const people: P2[] = [];
  for (const b of blocks) {
    if (!STORE_LOOK[code(b.id)]) continue;
    const ring = outward(b.ring), lifted = code(b.id) === "df40b0c1", look = STORE_LOOK[code(b.id)]!;
    ring.forEach((p, i) => {
      const q = ring[(i + 1) % ring.length]!, len = Math.hypot(q[0] - p[0], q[1] - p[1]); if (len < 5 || lifted) return;
      const tx = (q[0] - p[0]) / len, tz = (q[1] - p[1]) / len, nx = -tz, nz = tx, n = Math.floor(len / 5.2), ry = Math.atan2(nx, nz);
      for (let k = 0; k < n; k++) {
        const s = (k + 0.5) * (len / n), x = p[0] + tx * s, z = p[1] + tz * s, door = doors.some(d => d.y === 0 && Math.hypot(d.x - x, d.z - z) < 6.4);
        if (inCorridor(x + nx * 2, z + nz * 2) || taken(x + nx * 1.4, z + nz * 1.4)) continue;
        if (!door) kit.in(x, 0, z, ry, () => {
          const w = len / n - 0.5;
          kit.box(M.marble, new THREE.Color(look.color).multiplyScalar(0.5).getHex(), 0, 2.1, 0.08, len / n + 0.02, 4.2, 0.22); kit.box(M.paint, 0xf4ead8, 0, 1.95, 0.2, w, 2.7, 0.04); kit.box(warm, 0xffe3b4, 0, 3.24, 0.36, w - 0.2, 0.05, 0.24); kit.box(M.steel, 0x9a8256, 0, 3.4, 0.36, w + 0.1, 0.1, 0.5); kit.box(M.marble, 0x3a3733, 0, 0.3, 0.36, w + 0.1, 0.6, 0.5); kit.box(glass(), 0xd7e6e8, 0, 1.95, 0.6, w, 2.7, 0.02);
          for (const e of [-1, 1]) kit.box(M.steel, 0x9a8256, e * (w / 2 + 0.03), 1.95, 0.36, 0.07, 2.8, 0.52);
          const c = [0x7c2f3a, 0x2e4a63, 0xc9b28a, 0x3f5b46, 0x26282d, 0xb8643f][(k + i) % 6]!;
          for (const e of [-0.9, 0.9]) { figure(kit, e, 0.62, 0.36, c, (k + i) % 2 ? 0.3 : -0.25); } kit.put("ball", M.paint, 0xd8a43a, 0, 0.85, 0.4, 0.46, 0.46, 0.4);
        });
        const ox = x + nx * 4.6, oz = z + nz * 4.6;
        if (k % 2 === 0 && !door && !onRoad(ox, oz) && !taken(ox, oz)) { if (k % 4 === 0) tree(ox, oz, 1.25 + rnd() * 0.4); else streetLamp(ox, 0, oz, ry); }
        if (!onRoad(x + nx * 2.6, z + nz * 2.6)) people.push([x + nx * 2.6, z + nz * 2.6]);
      }
    });
  }
  // The street disappears underground. Keep both passage shopfronts with the B1 hall.
  const passageDoors = new Kit("passage-doors", undefined, 70);
  for (const d of doors) entrance(d, d.y < 0 ? passageDoors : kit);
  function entrance(d: Door, kit: Kit) {
    const t = THEMES[d.id]; if (!t) return;
    kit.in(d.x - d.in[0] * 0.12, d.y, d.z - d.in[1] * 0.12, Math.atan2(-d.in[0], -d.in[1]), () => {
      const b1 = d.y < 0, W = b1 ? 5.4 : 7.2, H = b1 ? 2.9 : 3.5;
      kit.box(M.marble, t.stone, 0, H / 2 + 0.3, 0.05, W + 1.4, H + 0.6, 0.3); kit.box(M.paint, 0x8a7a66, 0, H / 2, 0.21, W - 0.3, H - 0.15, 0.02); kit.sign(0, H / 2, 0.235, W - 0.35, H - 0.2, 0, `lobby-${d.id}-${d.level}`, lobby(t, d.level), { density: 84, lit: 0.9 });
      for (let i = 0; i < 4; i++) { const u = (i - 1.5) * (W / 4.1); kit.box(glass(), 0xd9ecee, u, H / 2, 0.42, W / 4.3, H - 0.2, 0.03); kit.box(M.steel, t.metal, u - W / 8.4, H / 2, 0.42, 0.07, H, 0.09); kit.rod(M.steel, t.metal, u + (i % 2 ? -1 : 1) * W * 0.09, 1.1, 0.52, 0.018, 1); }
      kit.box(M.steel, t.metal, W / 2 - 0.05, H / 2, 0.42, 0.08, H, 0.09); kit.box(M.rough, 0x2c2a2a, 0, 0.012, 1.3, W * 0.7, 0.02, 1.5);
      // The name over the canopy disappears on the last few steps. Repeat the short
      // name on the safety band of the glass, between the pull handles.
      for (let i = 0; i < 4; i++) {
        const x = (i - 1.5) * (W / 4.1);
        kit.sign(x, 1.32, 0.448, W / 4.5, 0.15, 0, `glass-${d.id}`, (g, w, h) => {
          g.fillStyle = t.paper; g.fillRect(0, 0, w, h);
          g.fillStyle = t.brand; g.fillRect(0, h - 5, w, 5);
          text(g, t.short, w / 2, h / 2, h * 0.59, t.brand, { align: "center", max: w * 0.58 });
        }, { density: 185 });
      }
      if (b1) { kit.box(M.marble, t.ink, 0, H - 0.18, 0.5, W + 1.2, 0.46, 0.14); kit.sign(0, H - 0.18, 0.58, 5.2, 0.42, 0, `name-${d.id}-${d.level}`, nameBand(t.ja, t.en, t.paper, t.brand), { density: 150 }); return; }
      const isetan = d.id.startsWith("isetan-"), classic = isetan || d.id.startsWith("takashimaya-");
      const marui = d.id.startsWith("shinjuku-marui-"), timber = d.id.startsWith("lumine-") || d.id === "newoman-shinjuku";
      kit.box(M.steel, t.metal, 0, H + 0.62, 1.3, W + 2.2, 0.26, 2.8);
      if (classic) {
        // Fluted stone piers and a stepped, brass-edged marquee.
        for (const side of [-1, 1]) {
          const x = side * (W / 2 + 0.34);
          kit.box(M.marble, t.stone, x, 1.98, 0.35, 0.75, 3.96, 0.54);
          for (const s of [-1, 0, 1]) kit.box(M.steel, t.metal, x + s * 0.17, 1.92, 0.65, 0.058, 3.25, 0.1);
          for (const y of [0.18, 3.68]) kit.box(M.marble, t.stone, x, y, 0.38, 0.9, 0.35, 0.72);
        }
        for (let i = 0; i < 3; i++) {
          kit.box(M.steel, t.metal, 0, H + 0.35 + i * 0.07, 2.55 + i * 0.08, W + 1.8 + i * 0.25, 0.067, 0.28);
          kit.box(M.marble, t.stone, 0, H + 1.64 + i * 0.11, 2.58, W + 2 - i * (isetan ? 1.45 : 0.32), 0.109, 0.26);
        }
        for (let i = -5; i <= 5; i++) for (const z of [1, 1.98]) kit.rod(warm, 0xffe2b5, i * 0.73, H + 0.465, z, 0.085, 0.055);
      } else if (timber) {
        // The fashion halls have slatted soffits and fine vertical light bars.
        for (let i = -17; i <= 17; i++) kit.box(M.wood, t.wood, i * 0.26, H + 0.41, 1.46, 0.12, 0.18, 2.32);
        for (const x of [-3.25, -1.17, 1.17, 3.25]) kit.box(warm, 0xffe9c9, x, H + 0.41, 1.46, 0.073, 0.095, 2.28);
        for (const side of [-1, 1]) for (let i = 0; i < 4; i++) {
          kit.box(i === 2 ? warm : M.wood, i === 2 ? 0xffecc9 : t.wood, side * (3.62 + 0.18 * i), 1.9, 0.5, 0.085, 3.8, 0.49, side * 0.18);
        }
      } else {
        for (const z of [0.8, 1.5, 2.2]) kit.box(warm, 0xfff1db, 0, H + 0.48, z, W + 1.2, 0.02, 0.16);
        if (marui) {
          for (const side of [-1, 1]) {
            kit.box(M.paint, t.ink, side * 3.92, 1.99, 0.42, 0.72, 3.98, 0.62);
            for (let j = 0; j < 3; j++) kit.box(j === 1 ? warm : M.paint, j === 1 ? 0xfff7ec : t.accent, side * 3.92, 1.8 + j * 0.32, 0.74, 0.81, 0.09, 0.032, 0, 0, side * 0.6);
          }
          kit.box(M.paint, t.accent, 0, H + 0.54, 2.73, W + 2.2, 0.14, 0.09);
        } else {
          // Colour bands run around the projecting eaves at the west exit.
          for (const y of [0.38, 0.55]) kit.box(M.paint, t.accent, 0, H + y, 2.75, W + 2.4, 0.09, 0.15);
        }
      }
      kit.box(M.marble, t.ink, 0, H + 1.06, 2.62, W + 2.2, 1.1, 0.18);
      kit.sign(0, H + 1.06, 2.725, W + 1.6, 0.96, 0, `name-${d.id}-${d.level}`, nameBand(t.ja, t.en, t.paper, t.brand), { density: 120, lit: 1.25 });
      kit.in(W / 2 + 1.6, d.y ? 9 : 11, 1, Math.PI / 2, () => { kit.box(M.steel, 0x2b3034, 0, 0, 0, 1.7, 9.4, 0.4); for (const e of [0, Math.PI]) kit.sign(0, 0, e ? -0.21 : 0.21, 1.5, 9.2, e, `side-${d.id}`, (g, w, h) => { g.fillStyle = t.paper; g.fillRect(0, 0, w, h); g.fillStyle = t.brand; g.fillRect(0, 0, w, 420); g.fillRect(0, h - 200, w, 200); const s = t.short, st = (h - 900) / s.length; [...s].forEach((c, i) => text(g, c, w / 2, 500 + st * (i + 0.5), Math.min(700, st * 0.9), t.brand, { align: "center", weight: 800 })); }, { density: 60, lit: 1.2 }); });
      for (const e of [-1, 1]) { kit.box(M.marble, t.stone, e * (W / 2 + 1.2), 0.35, 1.7, 0.9, 0.7, 0.9); kit.put("leaf", M.leaf, 0x47623a, e * (W / 2 + 1.2), 1.2, 1.7, 1, 1.2, 1); }
    });
  }

  // West side works, vents and ranks.
  const works = outward(WORKS);
  works.forEach((p, i) => { const q = works[(i + 1) % works.length]!, l = Math.hypot(q[0] - p[0], q[1] - p[1]), n = Math.max(1, Math.round(l / 6)); for (let k = 0; k < n; k++) { const m = mixP(p, q, (k + 0.5) / n), ry = Math.atan2(-(q[1] - p[1]), q[0] - p[0]); kit.in(m[0], 0, m[1], ry, () => { kit.box(M.paint, 0xf1f2ee, 0, 1.6, 0, l / n, 3.2, 0.12); kit.box(M.paint, 0x2d8f76, 0, 0.2, 0, l / n + 0.01, 0.4, 0.14); if (k % 2 === 0) kit.sign(0, 1.9, 0.07, 5, 0.9, 0, "works", (g, w, h) => { g.fillStyle = "#f1f2ee"; g.fillRect(0, 0, w, h); text(g, "新宿駅西口地区　工事中", 500, h * 0.4, 72, "#1c5a49", { align: "center", weight: 700 }); text(g, "Redevelopment in progress", 500, h * 0.75, 34, "#1c5a49", { align: "center" }); }, { lit: 0 }); }); } });
  for (let f = 0; f < 5; f++) for (let i = 0; i < 4; i++) for (let j = 0; j < 9; j++) { const x = -4 + i * 8.6, z = -312 - j * 14; if (!inside(WORKS, x, z)) continue; kit.box(M.steel, 0x8c3b2c, x, f * 4.4 + 2.2, z, 0.5, 4.4, 0.5); if (inside(WORKS, x + 8.6, z)) kit.box(M.steel, 0x8c3b2c, x + 4.3, f * 4.4 + 4.3, z, 8.6, 0.5, 0.35); if (inside(WORKS, x, z - 14)) kit.box(M.steel, 0x8c3b2c, x, f * 4.4 + 4.3, z - 7, 0.35, 0.5, 14); }
  for (const [x, z, a] of [[4, -345, 0.7], [10, -420, 2.6]] as const) kit.in(x, 0, z, a, () => { for (let y = 1; y < 46; y += 2) { kit.box(M.steel, y % 8 < 4 ? 0xd4392b : 0xf0eee6, 0, y, 0, 1.6, 0.16, 1.6); for (const e of [-0.75, 0.75]) for (const f of [-0.75, 0.75]) kit.box(M.steel, y % 8 < 4 ? 0xd4392b : 0xf0eee6, e, y, f, 0.16, 2, 0.16); } kit.box(M.paint, 0xf0eee6, 0, 47.4, 0, 3, 2.8, 3); for (let r = 0; r < 34; r += 2) kit.box(M.steel, r % 8 < 4 ? 0xd4392b : 0xf0eee6, 0, 48.6 + r * 0.62, 1 + r, 0.9, 0.24, 2.4, 0, -0.55); kit.box(M.rough, 0x5b6063, 0, 47.6, -5, 2.4, 2, 5); });
  for (const [x, z] of [[-78, -505], [-92, -470]] as const) { kit.put("cone", material("whitetile", { rough: 0.3 }), 0x9fb3b4, x, 5, z, 8, 10, 8); kit.put("cyl", M.rough, 0x2b3033, x, 10.05, z, 5, 0.1, 5); }
  // East plaza furniture.
  for (let i = 0; i < 4; i++) { const [x, z] = S.to(140 + i * 9, -74); if (taken(x, z)) continue; kit.put("cyl", M.stone, 0xb8b4aa, x, 0.3, z, 5, 0.6, 5); tree(x, z, 1.6, 0.3); for (let k = 0; k < 9; k++) kit.put("leaf", M.leaf, 0xb2475a + k * 0x050201, x + Math.cos(k * 0.7) * 1.7, 0.75, z + Math.sin(k * 0.7) * 1.7, 0.7, 0.5, 0.7); }

  // A big corner screen over the plaza.
  const plaza = S.to(150, -52); let best: { m: P2; n: P2; l: number; d: number } | null = null;
  for (const b of blocks) { if (b.h < 15 || shells.has(b.id)) continue; const ring = outward(b.ring); ring.forEach((p, i) => { const q = ring[(i + 1) % ring.length]!, l = Math.hypot(q[0] - p[0], q[1] - p[1]), m = mixP(p, q, 0.5), n: P2 = [-(q[1] - p[1]) / l, (q[0] - p[0]) / l], d = Math.hypot(plaza[0] - m[0], plaza[1] - m[1]); if (l > 9 && d < 130 && (n[0] * (plaza[0] - m[0]) + n[1] * (plaza[1] - m[1])) / d > 0.55 && (!best || d < best.d)) best = { m, n, l, d }; }); }
  const at = best as { m: P2; n: P2; l: number } | null ?? { m: [240, -500] as P2, n: [-1, 0] as P2, l: 14 };
  const screen = bigScreen(Math.min(18, at.l - 0.6)); screen.position.set(at.m[0] + at.n[0] * 0.7, 9.4, at.m[1] + at.n[1] * 0.7); screen.rotation.y = Math.atan2(at.n[0], at.n[1]); root.add(screen);

  root.add(kit.build());
  // Cars: one merged body, tinted per instance.
  const cars = traffic(), line = DECK.map(p => ({ x: p[0], z: p[1], y: p[2] })), seg = [0]; for (let i = 1; i < line.length; i++) seg.push(seg[i - 1]! + Math.hypot(line[i]!.x - line[i - 1]!.x, line[i]!.z - line[i - 1]!.z));
  const total = seg[seg.length - 1]!, moving = low ? 8 : 18, ranks: [number, number, number][] = [];
  for (let i = 0; i < 9; i++) { const x = -70 + (i % 3) * 3.4, z = -540 + Math.floor(i / 3) * 7; if (!taken(x, z)) ranks.push([x, z, 0.1]); }
  const fleet = new THREE.InstancedMesh(cars, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.28, metalness: 0.35 }), moving + ranks.length), t = new THREE.Object3D(), c = new THREE.Color();
  for (let i = 0; i < fleet.count; i++) fleet.setColorAt(i, c.set(i >= moving ? 0x1f2a4d : [0xf2f3f1, 0x22262a, 0x8d9499, 0x9c2323, 0x1f3d66, 0x1f2a4d][i % 6]!));
  ranks.forEach(([x, z, a], i) => { t.position.set(x, 0, z); t.rotation.set(0, a, 0); t.updateMatrix(); fleet.setMatrixAt(moving + i, t.matrix); });
  fleet.castShadow = fleet.receiveShadow = true; fleet.frustumCulled = false; root.add(fleet);
  let time = 0;
  const update = (dt: number) => {
    time += dt;
    for (let i = 0; i < moving; i++) {
      const way = i % 2 ? 1 : -1, s = (((i * 43.7 + time * (8 + (i % 3)) * way) % total) + total) % total; let k = 1; while (seg[k]! < s) k++;
      const a = line[k - 1]!, b = line[k]!, f = (s - seg[k - 1]!) / (seg[k]! - seg[k - 1]!), dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz), lane = (2 + (i % 4 > 1 ? 3.3 : 0)) * -way;
      t.position.set(a.x + dx * f - (dz / d) * -lane, a.y + (b.y - a.y) * f + 0.02, a.z + dz * f + (dx / d) * -lane); t.rotation.set(-Math.atan2(b.y - a.y, d) * way, Math.atan2(dx * way, dz * way), 0, "YXZ"); t.updateMatrix(); fleet.setMatrixAt(i, t.matrix);
    }
    fleet.instanceMatrix.needsUpdate = true;
  };
  update(0);
  // Reuse the street meshes and GPU buffers. A roof sits just above its own highest point,
  // including the penthouse where the measured roof height excludes it.
  function fromRoof(id: string) {
    const view = new THREE.Group();
    view.add(facades.clone(), stone.clone(), road.clone());
    let top = 0;
    for (const face of shells.get(id)!.surfaces) for (const p of face.rings[0]!) top = Math.max(top, p[2]!);
    view.position.y = -top - 0.04;
    return view;
  }
  return { group: root, passageDoors: passageDoors.build(), update, blocks, screen, fromRoof };
}

/** A view down the arcade behind the glazed entrance. The hall carries the
 * same floor, joinery and fascia colours as the furnished floor beyond it. */
const lobby = (t: Theme, level: string): Draw => (g, w, h) => {
  const paint = (n: number) => "#" + n.toString(16).padStart(6, "0");
  const wall = paint(t.wall), floor = paint(t.floor[1]), wood = paint(t.wood), metal = paint(t.metal);
  const cx = w / 2, horizon = h * 0.53;
  const box = (color: string, x: number, y: number, width: number, height: number) => {
    g.fillStyle = color;
    g.fillRect(x, y, width, height);
  };
  const light = g.createLinearGradient(0, 0, 0, h);
  light.addColorStop(0, wall); light.addColorStop(0.51, wood);
  light.addColorStop(0.56, metal); light.addColorStop(1, floor);
  g.fillStyle = light; g.fillRect(0, 0, w, h);
  // The lines of the paving and the light tracks meet at eye level.
  g.strokeStyle = "#3729184d"; g.lineWidth = 2; g.beginPath();
  for (let i = -4; i <= 4; i++) {
    g.moveTo(cx, horizon); g.lineTo(cx + i * 168, h);
    g.moveTo(cx, horizon); g.lineTo(cx + i * 193, 0);
  }
  g.stroke();
  for (const k of [0.13, 0.19, 0.27, 0.4, 0.58, 0.83, 1.18]) {
    box("#38292541", 0, horizon + k * h * 0.45, w, 3 * k);
    for (const side of [-1, 1]) {
      const x = cx + side * k * 389, y = horizon - h * 0.41 * k;
      box(wall, x - 70 * k, y, 140 * k, h * k * 0.72);
      box(wood, x - 67 * k, y, 134 * k, h * k * 0.13);
      box(metal, x - side * 65 * k - k * 5, y, k * 10, h * k * 0.72);
      for (let i = 0; i < 3; i++) {
        const shelf = y + h * (0.29 + i * 0.13) * k;
        box(wood, x - 58 * k, shelf, 116 * k, 7 * k);
        box("#fff6cf", x - 58 * k, shelf + 7 * k, 116 * k, 4 * k);
        for (let j = 0; j < 6; j++) {
          const height = (19 + (j + i * 2) % 3 * 8) * k;
          box([t.paper, paint(t.accent), metal, t.brand][(j + i) % 4]!, x + (j * 19 - 55) * k, shelf - height, 13 * k, height);
        }
      }
      box(wood, x - 99 * k, horizon + 32 * k, 196 * k, 122 * k);
      box("#ffedc8", x - 99 * k, horizon + 32 * k, 196 * k, 12 * k);
      box(metal, x - 99 * k, horizon + 143 * k, 196 * k, 11 * k);
      box("#fffbe4", cx + side * 231 * k - 44 * k, y - 28 * k, 88 * k, 12 * k);
    }
  }
  // The central mullion separates the two halves of the hanging sign.
  for (const s of [-1, 1]) box(metal, cx + s * 184, 0, 4, h * 0.23);
  const top = h * 0.22;
  box(t.paper, cx - 219, top, 438, 66); box(t.brand, cx - 219, top + 62, 438, 5);
  text(g, t.short, cx - 113, top + 32, 35, t.brand, { align: "center", max: 164 });
  text(g, level + "  ↑", cx + 113, top + 32, 39, t.brand, { align: "center" });
  // Shoppers recede along the aisle. Keep the close foreground for the door hardware.
  for (const [offset, scale, coat] of [[-96, 0.46, "#4f3d35"], [58, 0.37, "#292f42"], [151, 0.63, paint(t.carpet)], [-222, 0.72, "#353233"]] as const) {
    g.save(); g.translate(cx + offset, horizon); g.scale(scale, scale);
    for (const x of [-21, 6]) box("#28272b", x, 126, 16, 99);
    g.fillStyle = coat; g.beginPath(); g.roundRect(-37, 17, 74, 128, 21); g.fill();
    g.fillStyle = "#272126"; g.beginPath(); g.arc(0, -2, 24, 0, 2 * Math.PI); g.fill();
    g.strokeStyle = t.paper; g.lineWidth = 5; g.beginPath(); g.arc(38, 142, 15, Math.PI, 2 * Math.PI); g.stroke();
    box(t.paper, 9, 142, 58, 62); box(t.brand, 9, 193, 58, 6);
    g.restore();
  }
};
const nameBand = (ja: string, en: string, bg: string, ink: string): Draw => (g, w, h) => { g.fillStyle = bg; g.fillRect(0, 0, w, h); text(g, ja, w / 2, h * 0.4, h * 0.5, ink, { align: "center", weight: 700, max: w * 0.92 }); text(g, en, w / 2, h * 0.82, h * 0.18, ink, { align: "center", max: w * 0.8 }); };

/** Shop-window figure: no face, only a dress form in the season's colour. */
export function figure(k: Kit, x: number, y: number, z: number, color: number, turn = 0) {
  const skin = material("plain", { rough: 0.35 }), cloth = material("plain", { rough: 0.95 });
  k.in(x, y, z, turn, () => {
    k.put("ball", skin, 0xe9e2d6, 0, 1.68, 0, 0.17, 0.23, 0.19); k.put("cyl", skin, 0xe9e2d6, 0, 1.52, 0, 0.09, 0.14, 0.09); k.put("cone", cloth, color, 0, 1.2, 0, 0.4, 0.56, 0.25, 0, Math.PI); k.put("cone", cloth, new THREE.Color(color).multiplyScalar(0.72).getHex(), 0, 0.72, 0, 0.44, 0.58, 0.34);
    for (const s of [-1, 1]) { k.put("cyl", cloth, color, s * 0.22, 1.18, 0.02, 0.085, 0.56, 0.085, 0, 0.1, s * 0.12); k.put("ball", skin, 0xe9e2d6, s * 0.26, 0.88, 0.05, 0.08, 0.12, 0.08); k.put("cyl", skin, 0xe9e2d6, s * 0.09, 0.26, 0, 0.085, 0.46, 0.085); } k.put("cyl", material("metal", { metal: 0.8, rough: 0.35 }), 0xb9bdbf, 0, 0.015, 0, 0.42, 0.03, 0.42);
  });
}

function traffic(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [], add = (g: THREE.BufferGeometry, c: number, x: number, y: number, z: number) => { const q = (g.index ? g.toNonIndexed() : g).translate(x, y, z), n = q.getAttribute("position").count, a = new Float32Array(n * 3), k = new THREE.Color(c); q.deleteAttribute("uv"); for (let i = 0; i < n; i++) k.toArray(a, i * 3); q.setAttribute("color", new THREE.BufferAttribute(a, 3)); parts.push(q); };
  const profile = new THREE.Shape([[-2.2, 0.35], [2.2, 0.35], [2.25, 0.75], [1.35, 0.92], [0.75, 1.42], [-1, 1.46], [-1.75, 0.98], [-2.25, 0.9]].map(([x, y]) => new THREE.Vector2(x!, y!)));
  add(new THREE.ExtrudeGeometry(profile, { depth: 1.62, bevelEnabled: true, bevelSize: 0.05, bevelThickness: 0.05, bevelSegments: 2 }).translate(0, 0, -0.81).rotateY(-Math.PI / 2), 0xffffff, 0, 0, 0);
  add(new THREE.BoxGeometry(1.74, 0.36, 1.5), 0x11161a, 0, 1.18, -0.12);
  for (const x of [-0.8, 0.8]) for (const z of [-1.4, 1.4]) add(new THREE.CylinderGeometry(0.32, 0.32, 0.2, 14).rotateZ(Math.PI / 2), 0x15171a, x, 0.32, z);
  for (const x of [-0.6, 0.6]) { add(new THREE.BoxGeometry(0.34, 0.12, 0.05), 0xfff6dc, x, 0.7, 2.28); add(new THREE.BoxGeometry(0.34, 0.1, 0.05), 0x991414, x, 0.8, -2.28); }
  return mergeGeometries(parts)!;
}

/** An original calico, drawn in a shader and leaning out of its frame. */
function bigScreen(w: number): THREE.Object3D {
  const g = new THREE.Group(), h = w * 0.6, mat = new THREE.ShaderMaterial({
    uniforms: { t: clock }, vertexShader: "varying vec2 v;void main(){v=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}",
    fragmentShader: `varying vec2 v;uniform float t;
      float el(vec2 p,vec2 c,vec2 r){return length((p-c)/r)-1.;}float ss(float d,float w){return smoothstep(w,-w,d);}
      void main(){vec2 p=(v-.5)*vec2(1.67,1.)*2.;float b=.012;vec3 c=mix(vec3(.96,.97,.94),vec3(.72,.84,.88),v.y);
      vec2 f=abs(p)-vec2(1.55,.88);float fr=step(0.,max(f.x,f.y));c=mix(c,vec3(.13,.15,.18),fr);float room=ss(max(abs(p.x)-1.2,abs(p.y)-.62),.01);c=mix(c*.86,c,room);
      float nod=.05*sin(t*1.1),bl=step(.965,fract(t*.23));vec2 q=p-vec2(.05+.12*sin(t*.4),-.12+nod);
      float body=ss(el(q,vec2(.2,-.72),vec2(.72,.5)),b*2.);float head=ss(el(q,vec2(0.,.08),vec2(.46,.38)),b*2.);
      vec2 e=vec2(abs(q.x),q.y);float ear=ss(max(max(dot(e-vec2(.3,.62),normalize(vec2(1.,.42))),dot(e-vec2(.3,.62),normalize(vec2(-1.,.6)))),.2-e.y),b);
      vec3 fur=vec3(.98,.95,.9);float ora=ss(el(q,vec2(.27,.3),vec2(.3,.26)),.12)+ss(el(q,vec2(.55,-.6),vec2(.34,.3)),.12);float blk=ss(el(q,vec2(-.33,.32),vec2(.24,.24)),.12)+ss(el(q,vec2(-.15,-.8),vec2(.25,.2)),.12);
      fur=mix(fur,vec3(.9,.52,.2),clamp(ora,0.,1.));fur=mix(fur,vec3(.17,.14,.14),clamp(blk,0.,1.));fur*=.86+.16*smoothstep(-.9,.6,q.y);
      float cat=max(max(body,head),ear);c=mix(c,fur,cat);c=mix(c,vec3(.93,.6,.6),ear*ss(e.y-.52,.04)*ss(abs(e.x-.3)-.07,.03)*(1.-head));
      float eye=ss(el(e,vec2(.18,.12),vec2(.085,bl>.5?.012:.095)),b);c=mix(c,vec3(.55,.72,.28),eye);c=mix(c,vec3(.03),ss(el(e,vec2(.18-.01*sin(t*.4),.12),vec2(.04,bl>.5?.012:.08)),b));c+=ss(el(q,vec2(.2,.16),vec2(.02)),b)+ss(el(q,vec2(-.16,.16),vec2(.02)),b);
      c=mix(c,vec3(.88,.5,.5),ss(el(q,vec2(0.,-.03),vec2(.045,.03)),b));float mo=abs(e.y+.1-.05*cos(e.x*24.))-.008;c=mix(c,vec3(.3,.2,.2),ss(max(mo,e.x-.12),.006));
      float paw=ss(el(p,vec2(-.62,-.86+.1*max(0.,sin(t*.9))),vec2(.2,.17)),b);c=mix(c,vec3(.97,.93,.88),paw);
      vec2 px=abs(fract(v*vec2(300.,180.))-.5);c*=mix(1.,1.18*(1.-.5*smoothstep(.3,.5,max(px.x,px.y))),smoothstep(.7,.2,length(fwidth(v*vec2(300.,180.)))));gl_FragColor=vec4(pow(c,vec3(2.2))*1.25,1.);
      #include <colorspace_fragment>
      }`,
  });
  const p = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat); p.position.z = 0.32; g.add(p);
  const box = new THREE.Mesh(new THREE.BoxGeometry(w + 0.5, h + 0.5, 0.6), new THREE.MeshStandardMaterial({ color: 0x1a1e22, roughness: 0.5, metalness: 0.5 })); box.castShadow = true; g.add(box); g.position.y = 9; g.name = "screen"; return g;
}
