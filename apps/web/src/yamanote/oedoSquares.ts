import * as T from "three";
import { fill, massing, roundel, write, type Square } from "./arrivalSquare.ts";

// Street squares above the Oedo line at Nishi-shinjuku-gochome (E29) and
// Nakano-sakaue (E30). Same frame as arrivalSquare.ts: the stair landing is
// the origin and the square opens toward +Z. |x| < 14, 0 < z < 32 stays clear
// apart from the solid island |x| < 3.6, 9 < z < 19; beyond z = 32.4 the night
// ground drops to y = -3. These builders add geometry, signs, walkers and
// tickers; finish() supplies sky, ground, crowd, Kit batches and the atlas.
// Businesses, artworks, people and buildings are invented illustrations.

type V3 = readonly [number, number, number];
type Draw = (g: CanvasRenderingContext2D, h: number) => void;
type Finish = "paint" | "alloy" | "lit" | "glass" | "asphalt";

const GATE = 2.6;
const FACADE = 16.6;
const LOW = -3;
const OEDO = "#c91359";

const pick = <V>(list: readonly V[], i: number): V => list[((Math.round(i) % list.length) + list.length) % list.length]!;

const GL_NOISE = `
float hash(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);}
`;
// The same night haze the square's own shaders use, by view distance.
const GL_HAZE = `vec3 haze(vec3 c,float d){return mix(c,vec3(.05,.088,.165),(1.-exp(-d*.0098))*.9);}`;

// ---------------------------------------------------------------------------
// Lettering. Canvas blur is in device pixels, so halos scale with the cell.
const SANS = '"Hiragino Sans","Yu Gothic","Noto Sans JP",sans-serif';
const SERIF = '"Hiragino Mincho ProN","Yu Mincho","Noto Serif JP",serif';
type Ink = { align?: CanvasTextAlign; serif?: boolean; weight?: number; glow?: string; blur?: number; stroke?: string; line?: number; max?: number };

function ink(g: CanvasRenderingContext2D, s: string, x: number, y: number, size: number, color: string, o: Ink = {}) {
  g.save();
  g.font = `${o.weight ?? 800} ${size}px ${o.serif ? SERIF : SANS}`;
  g.textAlign = o.align ?? "center";
  g.textBaseline = "middle";
  const max = o.max ?? 1000;
  if (o.stroke) {
    g.lineJoin = "round";
    g.lineWidth = o.line ?? size * 0.1;
    g.strokeStyle = o.stroke;
    g.strokeText(s, x, y, max);
  }
  if (o.glow) {
    g.shadowColor = o.glow;
    g.shadowBlur = (o.blur ?? size * 0.3) * Math.abs(g.getTransform().a);
  }
  g.fillStyle = color;
  g.fillText(s, x, y, max);
  if (o.glow) g.fillText(s, x, y, max);
  g.restore();
}
const inkDown = (g: CanvasRenderingContext2D, s: string, x: number, y0: number, step: number, size: number, color: string, o: Ink = {}) =>
  Array.from(s).forEach((c, i) => ink(g, c, x, y0 + i * step, size, color, o));

function panel(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number, color: string) {
  g.fillStyle = color;
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
  g.fill();
}
function disc(g: CanvasRenderingContext2D, x: number, y: number, r: number, color: string) {
  g.fillStyle = color;
  g.beginPath();
  g.arc(x, y, r, 0, Math.PI * 2);
  g.fill();
}
function goldfishArt(g: CanvasRenderingContext2D, x: number, y: number, size: number, flip: boolean, body = "#e8482a") {
  g.save();
  g.translate(x, y);
  g.scale(flip ? -size : size, size);
  g.fillStyle = "#f6874a";
  g.beginPath();
  g.moveTo(-24, 0);
  g.quadraticCurveTo(-58, -34, -66, -18);
  g.quadraticCurveTo(-50, 0, -66, 18);
  g.quadraticCurveTo(-58, 34, -24, 0);
  g.fill();
  g.fillStyle = body;
  g.beginPath();
  g.ellipse(0, 0, 30, 17, 0, 0, Math.PI * 2);
  g.fill();
  disc(g, 16, -4, 4, "#fff6e8");
  disc(g, 17, -4, 2, "#1a1010");
  g.restore();
}

// ---------------------------------------------------------------------------
// A local frame: u to the right of someone facing it, v toward them, y up.
// Every box, sign and figure in a shop or stall is placed through one.
type Frame = ReturnType<typeof frame>;
function frame(s: Square, x: number, z: number, ry: number) {
  const c = Math.cos(ry),
    n = Math.sin(ry);
  const P = (u: number, v: number): [number, number] => [x + u * c + v * n, z - u * n + v * c];
  return {
    ry,
    P,
    at: (u: number, y: number, v: number): V3 => {
      const [a, b] = P(u, v);
      return [a, y, b];
    },
    // Heading for something facing the local direction (du, dv).
    turn: (du: number, dv: number) => Math.atan2(du * c + dv * n, dv * c - du * n),
    box(u: number, y: number, v: number, w: number, h: number, d: number, color: number, finish: Finish = "paint", round = false, tilt = 0) {
      const [a, b] = P(u, v);
      s.kit.box(a, y, b, w, h, d, color, finish, 0, ry, round, tilt);
    },
    sign(u: number, y: number, v: number, w: number, h: number, draw: Draw, px = 512, turn = 0) {
      const [a, b] = P(u, v);
      s.sign(a, y, b, w, h, ry + turn, draw, px);
    },
    glow(u: number, y: number, v: number, w: number, h: number, color: number, opacity: number) {
      const [a, b] = P(u, v);
      return s.kit.glow(a, y, b, w, h, color, opacity);
    },
    pool(u: number, y: number, v: number, r: number) {
      const [a, b] = P(u, v);
      s.pool(a, y, b, r);
    },
  };
}
// Shopfronts stand at |x| = 16.6 and face the square.
const shopFrame = (s: Square, side: number, zc: number) => frame(s, side * FACADE, zc, (-side * Math.PI) / 2);

// A projecting blade sign with one face toward each end of the street.
function blade(f: Frame, u: number, y: number, v: number, thick: number, w: number, h: number, draw: Draw, px = 128) {
  f.sign(u + thick / 2 + 0.008, y, v, w, h, draw, px, Math.PI / 2);
  f.sign(u - thick / 2 - 0.008, y, v, w, h, draw, px, -Math.PI / 2);
}

// A straight member between two points (ropes, wires, braces, frames).
function beam(s: Square, a: V3, b: V3, t: number, color: number, finish: Finish = "paint") {
  const dx = b[0] - a[0],
    dy = b[1] - a[1],
    dz = b[2] - a[2];
  const flat = Math.hypot(dx, dz);
  s.kit.box((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2, Math.hypot(flat, dy), t, t, color, finish, Math.atan2(dy, flat), Math.atan2(-dz, dx));
}
const sagAt = (a: V3, b: V3, sag: number, u: number): V3 => [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u - 4 * sag * u * (1 - u), a[2] + (b[2] - a[2]) * u];
function rope(s: Square, a: V3, b: V3, sag: number, color = 0x17110c, t = 0.022) {
  const n = Math.max(3, Math.round(Math.hypot(b[0] - a[0], b[2] - a[2]) / 1.2));
  for (let i = 0; i < n; i++) beam(s, sagAt(a, b, sag, i / n), sagAt(a, b, sag, (i + 1) / n), t, color);
}

// A small figure for counters, booths and windows; local +z is the way it
// faces and sit is the seat height.
type Look = { shirt: number; pants?: number; hair?: number; skin?: number; hat?: number; sit?: number; arms?: "down" | "front" | "up"; scale?: number };
function person(s: Square, x: number, y: number, z: number, ry: number, o: Look) {
  const f = frame(s, x, z, ry),
    k = o.scale ?? 1;
  const pants = o.pants ?? 0x262a34,
    skin = o.skin ?? 0xd9a77f;
  for (const e of [-0.1 * k, 0.1 * k]) {
    if (o.sit !== undefined) {
      f.box(e, o.sit + 0.07 * k, 0.2 * k, 0.14 * k, 0.14 * k, 0.42 * k, pants);
      f.box(e, (y + o.sit) / 2, 0.38 * k, 0.12 * k, o.sit - y, 0.13 * k, pants);
      f.box(e, y + 0.04, 0.44 * k, 0.12 * k, 0.08, 0.22 * k, 0x1a1a1c);
    } else {
      f.box(e, y + 0.42 * k, 0, 0.14 * k, 0.84 * k, 0.15 * k, pants);
      f.box(e, y + 0.04, 0.05 * k, 0.13 * k, 0.08, 0.26 * k, 0x1a1a1c);
    }
  }
  const torso = o.sit !== undefined ? o.sit + 0.38 * k : y + 1.14 * k;
  const shoulder = torso + 0.28 * k;
  f.box(0, torso, 0, 0.41 * k, 0.58 * k, 0.24 * k, o.shirt);
  f.box(0, shoulder + 0.2 * k, 0.01, 0.2 * k, 0.25 * k, 0.22 * k, skin, "paint", true);
  f.box(0, shoulder + 0.28 * k, -0.025 * k, 0.225 * k, 0.15 * k, 0.235 * k, o.hair ?? 0x16110e, "paint", true);
  if (o.hat !== undefined) f.box(0, shoulder + 0.3 * k, 0, 0.24 * k, 0.07 * k, 0.25 * k, o.hat, "paint", true);
  for (const e of [-1, 1]) {
    if (o.arms === "front") {
      f.box(e * 0.25 * k, shoulder - 0.15 * k, 0.03 * k, 0.1 * k, 0.3 * k, 0.11 * k, o.shirt);
      f.box(e * 0.21 * k, shoulder - 0.3 * k, 0.24 * k, 0.09 * k, 0.09 * k, 0.36 * k, o.shirt);
      f.box(e * 0.2 * k, shoulder - 0.3 * k, 0.45 * k, 0.08 * k, 0.08 * k, 0.08 * k, skin);
    } else if (o.arms === "up") {
      f.box(e * 0.27 * k, shoulder + 0.22 * k, 0, 0.1 * k, 0.5 * k, 0.11 * k, o.shirt);
    } else f.box(e * 0.26 * k, shoulder - 0.28 * k, 0, 0.1 * k, 0.54 * k, 0.11 * k, o.shirt);
  }
}
const SHIRTS = [0x2a4a6a, 0x8a3a2a, 0x3a3a3a, 0xd8c8a8, 0x5a6a3a, 0x7a4a6a, 0x2a2e3a, 0xb8a04a];

// ---------------------------------------------------------------------------
// Paper lanterns: one instanced lathe with ribs, dark lacquer caps and an
// optional painted mark front and back; they sway from their anchors.
const LANTERN_PROFILE = [
  [0, -0.5], [0.2, -0.5], [0.2, -0.46], [0.27, -0.42], [0.33, -0.32], [0.36, -0.16], [0.365, 0],
  [0.36, 0.16], [0.33, 0.32], [0.27, 0.42], [0.2, 0.46], [0.2, 0.5], [0.03, 0.5], [0.03, 0.78], [0, 0.78],
] as const;
function lanternMaterial() {
  return new T.ShaderMaterial({
    vertexShader: `
      attribute float mark;
      varying vec3 col, op;
      varying float glyph, dist;
      void main(){
        op=position; col=instanceColor; glyph=mark;
        vec4 v=modelViewMatrix*instanceMatrix*vec4(position,1.);
        dist=length(v.xyz);
        gl_Position=projectionMatrix*v;
      }`,
    fragmentShader: `
      varying vec3 col, op;
      varying float glyph, dist;
      ${GL_NOISE}
      ${GL_HAZE}
      void main(){
        float y=op.y;
        float rib=.8+.2*smoothstep(.15,.85,abs(sin(y*36.)));
        float core=clamp(1.2-4.*y*y,0.,1.);
        vec3 c=col*(.6+1.3*core)*rib;
        if(glyph>.5){
          float a=atan(op.z,op.x);
          vec2 q=vec2((abs(a)-1.5708)/.6,y/.3);
          if(abs(q.x)<1.&&abs(q.y)<1.){
            vec2 g=(q*.5+.5)*vec2(3.,4.), cell=floor(g), r=fract(g);
            float k=step(.4,hash(cell+glyph*7.))*step(abs(r.y-.5),.16)
              +step(.6,hash(cell.yx+glyph*3.))*step(abs(r.x-.5),.14);
            c=mix(c,vec3(.05,.015,.01),min(k,1.)*.92);
          }
        }
        c=mix(c,vec3(.045,.035,.03)+col*.06,step(.455,abs(y)));
        gl_FragColor=vec4(haze(c,dist),1.);
        #include <colorspace_fragment>
      }`,
  });
}
class Lanterns {
  private list: { p: V3; size: number; color: number; mark: number }[] = [];
  constructor(private readonly s: Square) {}
  // p is the hook; the lantern hangs below it on its own cord.
  add(p: V3, size: number, color: number, mark = 0) {
    this.list.push({ p, size, color, mark });
  }
  string(a: V3, b: V3, sag: number, gap: number, size: number, colors: readonly number[], marks = false) {
    rope(this.s, a, b, sag);
    const len = Math.hypot(b[0] - a[0], b[2] - a[2]);
    const n = Math.max(1, Math.round(len / (gap * (this.s.low ? 1.5 : 1))));
    for (let i = 0; i < n; i++) this.add(sagAt(a, b, sag, (i + 0.5) / n), size, pick(colors, i), marks && i % 2 === 0 ? 1 + ((i * 7) % 11) : 0);
  }
  build() {
    const { s, list } = this;
    if (!list.length) return;
    const geo = new T.LatheGeometry(
      LANTERN_PROFILE.map(([r, y]) => new T.Vector2(r, y)),
      s.low ? 8 : 12,
    );
    const marks = new Float32Array(list.map((l) => l.mark));
    geo.setAttribute("mark", new T.InstancedBufferAttribute(marks, 1));
    const mesh = new T.InstancedMesh(geo, lanternMaterial(), list.length);
    const c = new T.Color();
    list.forEach((l, i) => mesh.setColorAt(i, c.setHex(l.color)));
    mesh.name = "oedo · lanterns";
    mesh.frustumCulled = false;
    s.root.add(mesh);
    const m = new T.Matrix4(),
      e = new T.Euler(),
      k = new T.Vector3();
    const sway = (t: number) => {
      const gust = 0.55 + 0.45 * Math.sin(t * 0.23) * Math.sin(t * 0.11 + 1.3);
      list.forEach((l, i) => {
        const w = 1.25 + 0.3 * Math.sin(i * 1.7) - l.size * 0.4,
          ph = i * 2.39 + l.p[0] * 0.2;
        e.set(0.1 * gust * Math.sin(t * w + ph), 0, 0.07 * gust * Math.sin(t * w * 1.27 + ph * 1.6));
        m.makeRotationFromEuler(e);
        // The cord top (local y 0.78) stays on the hook.
        const el = m.elements,
          L = 0.78 * l.size;
        m.setPosition(l.p[0] - L * el[4]!, l.p[1] - L * el[5]!, l.p[2] - L * el[6]!);
        m.scale(k.setScalar(l.size));
        mesh.setMatrixAt(i, m);
      });
      mesh.instanceMatrix.needsUpdate = true;
    };
    sway(0);
    s.tick(sway);
  }
}

// Steam, smoke, mist and bubbles: camera-facing soft quads animated entirely
// in the vertex shader. One additive draw per square.
type PuffSpec = { n: number; rise: number; size: number; rate: number; color: number; gain?: number; spread?: number; drift?: readonly [number, number] };
class Puffs {
  private pos: number[] = [];
  private param: number[] = [];
  private tint: number[] = [];
  private drift: number[] = [];
  constructor(private readonly s: Square) {}
  add(x: number, y: number, z: number, o: PuffSpec) {
    const c = new T.Color(o.color).multiplyScalar(o.gain ?? 0.1);
    const n = Math.max(1, Math.round(o.n * (this.s.low ? 0.5 : 1)));
    for (let i = 0; i < n; i++) {
      const k = this.pos.length / 3 + 1;
      const r = (o.spread ?? 0.12) * Math.sqrt((k * 0.618) % 1),
        a = k * 2.4;
      this.pos.push(x + r * Math.cos(a), y, z + r * Math.sin(a));
      this.param.push(i / n + ((k * 0.37) % 1) * 0.25, o.rate * (0.85 + 0.3 * ((k * 0.71) % 1)), o.rise, o.size);
      this.tint.push(c.r, c.g, c.b);
      this.drift.push(o.drift?.[0] ?? 0, o.drift?.[1] ?? 0);
    }
  }
  build() {
    const n = this.pos.length / 3;
    if (!n) return;
    const P: number[] = [],
      A: number[] = [],
      C: number[] = [],
      D: number[] = [],
      Q: number[] = [],
      I: number[] = [];
    for (let i = 0; i < n; i++) {
      for (const [cx, cy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
        P.push(this.pos[i * 3]!, this.pos[i * 3 + 1]!, this.pos[i * 3 + 2]!);
        A.push(this.param[i * 4]!, this.param[i * 4 + 1]!, this.param[i * 4 + 2]!, this.param[i * 4 + 3]!);
        C.push(this.tint[i * 3]!, this.tint[i * 3 + 1]!, this.tint[i * 3 + 2]!);
        D.push(this.drift[i * 2]!, this.drift[i * 2 + 1]!);
        Q.push(cx, cy);
      }
      I.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3);
    }
    const geo = new T.BufferGeometry();
    geo.setAttribute("position", new T.Float32BufferAttribute(P, 3));
    geo.setAttribute("param", new T.Float32BufferAttribute(A, 4));
    geo.setAttribute("tint", new T.Float32BufferAttribute(C, 3));
    geo.setAttribute("drift", new T.Float32BufferAttribute(D, 2));
    geo.setAttribute("corner", new T.Float32BufferAttribute(Q, 2));
    geo.setIndex(I);
    const mesh = new T.Mesh(
      geo,
      new T.ShaderMaterial({
        uniforms: { time: this.s.time },
        transparent: true,
        depthWrite: false,
        blending: T.AdditiveBlending,
        vertexShader: `
          uniform float time;
          attribute vec4 param;
          attribute vec3 tint;
          attribute vec2 corner, drift;
          varying vec2 st; varying vec3 vt; varying float fade;
          void main(){
            float k=fract(time*param.y+param.x);
            float w=param.x*41.;
            vec3 c=position+vec3(drift.x*k+.15*k*sin(w+time*.9),param.z*k,drift.y*k+.15*k*cos(w*1.3+time*.7));
            vec4 mv=modelViewMatrix*vec4(c,1.);
            mv.xy+=corner*param.w*(.35+1.4*k);
            st=corner; vt=tint;
            fade=smoothstep(0.,.12,k)*(1.-smoothstep(.45,1.,k))*exp(-length(mv.xyz)*.012);
            gl_Position=projectionMatrix*mv;
          }`,
        fragmentShader: `
          varying vec2 st; varying vec3 vt; varying float fade;
          void main(){
            float r=1.-dot(st,st);
            if(r<=0.) discard;
            gl_FragColor=vec4(vt*r*r*fade,1.);
            #include <colorspace_fragment>
          }`,
      }),
    );
    mesh.name = "oedo · steam";
    mesh.frustumCulled = false;
    this.s.root.add(mesh);
  }
}

// Coloured reflections on wet paving: a streak from below each source that
// always runs toward the viewer, broken up by ripples. One additive draw.
class Sheen {
  private foot: number[] = [];
  private tint: number[] = [];
  private size: number[] = [];
  add(p: V3, color: number, len: number, width: number, gain = 0.5) {
    const c = new T.Color(color).multiplyScalar(gain);
    this.foot.push(p[0], p[1], p[2]);
    this.tint.push(c.r, c.g, c.b);
    this.size.push(len, width);
  }
  build(s: Square) {
    const n = this.foot.length / 3;
    if (!n) return;
    const P: number[] = [],
      C: number[] = [],
      S: number[] = [],
      Q: number[] = [],
      I: number[] = [];
    for (let i = 0; i < n; i++) {
      for (const [cx, cy] of [[-1, 0], [1, 0], [1, 1], [-1, 1]] as const) {
        P.push(this.foot[i * 3]!, this.foot[i * 3 + 1]!, this.foot[i * 3 + 2]!);
        C.push(this.tint[i * 3]!, this.tint[i * 3 + 1]!, this.tint[i * 3 + 2]!);
        S.push(this.size[i * 2]!, this.size[i * 2 + 1]!);
        Q.push(cx, cy);
      }
      I.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3);
    }
    const geo = new T.BufferGeometry();
    geo.setAttribute("position", new T.Float32BufferAttribute(P, 3));
    geo.setAttribute("tint", new T.Float32BufferAttribute(C, 3));
    geo.setAttribute("size", new T.Float32BufferAttribute(S, 2));
    geo.setAttribute("corner", new T.Float32BufferAttribute(Q, 2));
    geo.setIndex(I);
    const mesh = new T.Mesh(
      geo,
      new T.ShaderMaterial({
        uniforms: { time: s.time },
        transparent: true,
        depthWrite: false,
        blending: T.AdditiveBlending,
        vertexShader: `
          attribute vec2 corner, size;
          attribute vec3 tint;
          varying vec2 st; varying vec3 vt, lp;
          void main(){
            vec3 cam=(inverse(modelMatrix)*vec4(cameraPosition,1.)).xyz;
            vec2 d=cam.xz-position.xz;
            float dl=length(d);
            d=dl>.01?d/dl:vec2(0.,-1.);
            vec2 side=vec2(-d.y,d.x);
            float len=min(size.x,dl*.85);
            vec2 p=position.xz+d*corner.y*len+side*corner.x*size.y*(.55+.9*corner.y);
            lp=vec3(p.x,position.y,p.y);
            st=corner; vt=tint;
            gl_Position=projectionMatrix*viewMatrix*modelMatrix*vec4(lp,1.);
          }`,
        fragmentShader: `
          uniform float time;
          varying vec2 st; varying vec3 vt, lp;
          ${GL_NOISE}
          void main(){
            float rip=.45+.75*noise(vec2(lp.x*2.3+lp.z*.4,lp.z*8.5-time*.5));
            float a=pow(1.-st.y,1.5)*smoothstep(0.,.06,st.y)*(1.-st.x*st.x)*rip;
            gl_FragColor=vec4(vt*a,1.);
            #include <colorspace_fragment>
          }`,
      }),
    );
    mesh.name = "oedo · wet reflections";
    mesh.frustumCulled = false;
    s.root.add(mesh);
  }
}

// Falling sheets, flowing lips and the basin of the cascade: one mesh whose
// shader streams streaks downhill and brightens the foam lines.
class Water {
  private pos: number[] = [];
  private flow: number[] = [];
  private kind: number[] = [];
  private quad(c: readonly [V3, V3, V3, V3], k: number) {
    const uv = [[0, 0], [1, 0], [1, 1], [0, 1]] as const;
    for (const i of [0, 1, 2, 0, 2, 3] as const) {
      const p = c[i],
        t = uv[i];
      this.pos.push(p[0], p[1], p[2]);
      this.flow.push(t[0], t[1]);
      this.kind.push(k);
    }
  }
  sheet(x0: number, x1: number, y0: number, y1: number, z: number) {
    this.quad([[x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]], 0);
  }
  pool(x0: number, x1: number, z0: number, z1: number, y: number) {
    this.quad([[x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1]], 1);
  }
  lip(x0: number, x1: number, z0: number, z1: number, y: number) {
    this.quad([[x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1]], 2);
  }
  build(s: Square) {
    const geo = new T.BufferGeometry();
    geo.setAttribute("position", new T.Float32BufferAttribute(this.pos, 3));
    geo.setAttribute("flow", new T.Float32BufferAttribute(this.flow, 2));
    geo.setAttribute("kind", new T.Float32BufferAttribute(this.kind, 1));
    const mesh = new T.Mesh(
      geo,
      new T.ShaderMaterial({
        uniforms: { time: s.time },
        side: T.DoubleSide,
        vertexShader: `
          attribute vec2 flow; attribute float kind;
          varying vec3 lp; varying vec2 st; varying float wk, dist;
          void main(){
            lp=position; st=flow; wk=kind;
            vec4 mv=modelViewMatrix*vec4(position,1.);
            dist=length(mv.xyz);
            gl_Position=projectionMatrix*mv;
          }`,
        fragmentShader: `
          uniform float time;
          varying vec3 lp; varying vec2 st; varying float wk, dist;
          ${GL_NOISE}
          ${GL_HAZE}
          void main(){
            vec3 c;
            if(wk<.5){
              float s=noise(vec2(lp.x*4.2,lp.y*1.3+time*2.6))*.6+noise(vec2(lp.x*11.,lp.y*3.1+time*4.1))*.4;
              c=mix(vec3(.04,.16,.27),vec3(.68,.9,1.08),smoothstep(.32,.9,s));
              c*=.5+1.2*(1.-st.y)*(1.-st.y);
              c+=vec3(.95,1.,1.)*smoothstep(.14,0.,st.y)*(.5+.7*noise(vec2(lp.x*6.,time*3.)));
              c+=vec3(.85,.95,1.)*smoothstep(.94,1.,st.y)*.6;
            } else if(wk<1.5){
              float r=noise(lp.xz*vec2(1.2,2.6)+vec2(time*.3,-time*.6))*.6+noise(lp.xz*4.7+vec2(-time*.5,time*.2))*.4;
              c=vec3(.012,.035,.06)+vec3(.4,.72,1.)*pow(r,3.)*.5;
              c+=vec3(.35,.7,.95)*pow(st.y,3.)*.9;
              c+=vec3(.9,1.,1.)*smoothstep(.93,1.,st.y)*(.4+.6*noise(vec2(lp.x*5.,time*2.)));
            } else {
              float s=noise(vec2(lp.x*4.,lp.z*2.2+time*1.9));
              c=mix(vec3(.05,.18,.28),vec3(.6,.85,1.),smoothstep(.4,.9,s))*(.6+.6*(1.-st.y));
            }
            gl_FragColor=vec4(haze(c,dist),1.);
            #include <colorspace_fragment>
          }`,
      }),
    );
    mesh.name = "oedo · cascade";
    s.root.add(mesh);
  }
}

// Paper parasols: open cones, ribbed, glowing red where lantern light comes
// through from beneath.
type Brolly = { x: number; y: number; z: number; r: number; h: number; color: number };
function parasols(s: Square, list: Brolly[]) {
  if (!list.length) return;
  const geo = new T.ConeGeometry(1, 1, s.low ? 12 : 20, 1, true).translate(0, 0.5, 0);
  const mesh = new T.InstancedMesh(
    geo,
    new T.ShaderMaterial({
      side: T.DoubleSide,
      vertexShader: `
        varying vec3 op, col; varying float dist;
        void main(){
          op=position; col=instanceColor;
          vec4 v=modelViewMatrix*instanceMatrix*vec4(position,1.);
          dist=length(v.xyz);
          gl_Position=projectionMatrix*v;
        }`,
      fragmentShader: `
        varying vec3 op, col; varying float dist;
        ${GL_HAZE}
        void main(){
          float a=atan(op.z,op.x);
          float rib=.8+.2*smoothstep(.9,1.,abs(cos(a*8.)));
          vec3 c=gl_FrontFacing?col*(.16+.3*op.y)*rib+vec3(.06,.03,.02):col*(1.15+.8*(1.-op.y))*rib;
          c=mix(c,vec3(.95,.9,.8)*(gl_FrontFacing?.25:1.1),step(op.y,.05));
          gl_FragColor=vec4(haze(c,dist),1.);
          #include <colorspace_fragment>
        }`,
    }),
    list.length,
  );
  const o = new T.Object3D(),
    c = new T.Color();
  list.forEach((p, i) => {
    o.position.set(p.x, p.y, p.z);
    o.scale.set(p.r, p.h, p.r);
    o.updateMatrix();
    mesh.setMatrixAt(i, o.matrix);
    mesh.setColorAt(i, c.setHex(p.color));
  });
  mesh.name = "oedo · parasols";
  s.root.add(mesh);
}

// Goldfish swimming slow Lissajous loops inside their tanks, bowls and tub.
type Tank = { c: V3; half: V3; n: number; size: number };
function goldfish(s: Square, tanks: Tank[]) {
  const fish = tanks.flatMap((tank, ti) =>
    Array.from({ length: Math.max(1, s.low ? Math.ceil(tank.n / 2) : tank.n) }, (_, i) => ({ tank, ph: ti * 2.3 + i * 1.9, w: 0.32 + 0.11 * ((ti + i * 3) % 4) })),
  );
  if (!fish.length) return;
  // An elongated diamond body and a fan tail, nose toward +x.
  const nose = [0.5, 0, 0],
    joint = [-0.3, 0, 0],
    top = [0.05, 0.22, 0],
    bottom = [0.05, -0.2, 0],
    left = [0.05, 0, 0.14],
    right = [0.05, 0, -0.14];
  const tris = [
    [nose, top, left], [nose, left, bottom], [nose, bottom, right], [nose, right, top],
    [joint, left, top], [joint, bottom, left], [joint, right, bottom], [joint, top, right],
    [joint, [-0.64, 0.24, 0], [-0.64, -0.24, 0]],
  ];
  const geo = new T.BufferGeometry();
  geo.setAttribute("position", new T.Float32BufferAttribute(tris.flat(2), 3));
  const mesh = new T.InstancedMesh(geo, new T.MeshBasicMaterial({ side: T.DoubleSide }), fish.length);
  const colors = [0xff5a14, 0xe8301a, 0xffd2b0, 0xff7a2a, 0x1e1a1a, 0xff4a1a];
  const c = new T.Color();
  fish.forEach((_, i) => mesh.setColorAt(i, c.setHex(pick(colors, i))));
  mesh.name = "oedo · goldfish";
  mesh.frustumCulled = false;
  s.root.add(mesh);
  const o = new T.Object3D();
  const swim = (t: number) => {
    fish.forEach(({ tank, ph, w }, i) => {
      const [cx, cy, cz] = tank.c,
        [hx, hy, hz] = tank.half;
      const a = t * w + ph,
        b = t * w * 0.77 + ph * 1.3;
      o.position.set(cx + hx * 0.8 * Math.sin(a), cy + hy * 0.6 * Math.sin(t * 0.5 + ph), cz + hz * 0.8 * Math.sin(b));
      const vx = hx * Math.cos(a),
        vz = hz * 0.77 * Math.cos(b);
      o.rotation.set(0, Math.atan2(-vz, vx) + 0.22 * Math.sin(t * 7 + ph), 0);
      o.scale.setScalar(tank.size);
      o.updateMatrix();
      mesh.setMatrixAt(i, o.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
  };
  swim(0);
  s.tick(swim);
}

// ---------------------------------------------------------------------------
// Lower-street traffic. Lanes run along x (the avenue under the terrace) or z
// (a cross street); a lane with speed 0 is a queue waiting at its stop line.
type Lane = { axis: "x" | "z"; at: number; dir: 1 | -1; speed: number; n: number; from: number; span: number; gap?: number };

function solidNight() {
  return new T.ShaderMaterial({
    vertexShader: `
      varying vec3 wp, nW, col;
      void main(){
        vec4 w=modelMatrix*instanceMatrix*vec4(position,1.);
        wp=w.xyz; col=instanceColor;
        nW=normalize(mat3(modelMatrix)*mat3(instanceMatrix)*normal);
        gl_Position=projectionMatrix*viewMatrix*w;
      }`,
    fragmentShader: `
      varying vec3 wp, nW, col;
      ${GL_HAZE}
      void main(){
        vec3 N=normalize(nW), V=normalize(cameraPosition-wp);
        float rim=pow(1.-max(dot(V,N),0.),3.);
        vec3 c=col*(vec3(.10,.13,.20)+.14*max(N.y,0.)+vec3(.28,.32,.40)*max(.4-N.y*.3,0.))+vec3(.25,.42,.6)*rim*.45;
        c+=vec3(.55,.65,.85)*pow(max(N.y,0.),6.)*.12;
        gl_FragColor=vec4(haze(c,distance(wp,cameraPosition)),1.);
        #include <colorspace_fragment>
      }`,
  });
}

function traffic(s: Square, lanes: Lane[], paints: readonly number[], o: { trails?: boolean; taxis?: boolean }) {
  type Car = { lane: Lane; x0: number; taxi: boolean; trail: number };
  const cars: Car[] = [];
  let trailCount = 0;
  lanes.forEach((lane, li) => {
    const n = lane.speed > 0 && s.low ? Math.ceil(lane.n / 2) : lane.n;
    for (let i = 0; i < n; i++)
      cars.push({
        lane,
        x0: lane.speed > 0 ? (i / n) * lane.span + li * 23 : i * (lane.gap ?? 6.4),
        taxi: !!o.taxis && (i + li) % 3 === 0,
        trail: o.trails && lane.speed > 0 ? trailCount++ : -1,
      });
  });
  const body = new T.InstancedMesh(new T.BoxGeometry(), solidNight(), cars.length * 2);
  const lamps = new T.InstancedMesh(new T.BoxGeometry(), new T.MeshBasicMaterial({ toneMapped: false }), cars.length * 5);
  const trails = trailCount
    ? new T.InstancedMesh(new T.BoxGeometry(), new T.MeshBasicMaterial({ toneMapped: false, transparent: true, depthWrite: false, blending: T.AdditiveBlending }), trailCount * 2)
    : null;
  const c = new T.Color();
  cars.forEach((car, i) => {
    body.setColorAt(i * 2, c.setHex(pick(paints, i * 3 + 1)));
    body.setColorAt(i * 2 + 1, c.setHex(0x1a2432));
    for (let j = 0; j < 2; j++) {
      lamps.setColorAt(i * 5 + j, c.setRGB(3.2, 3.1, 2.7));
      lamps.setColorAt(i * 5 + 2 + j, car.lane.speed > 0 ? c.setRGB(3, 0.25, 0.2) : c.setRGB(4, 0.3, 0.22));
      if (trails && car.trail >= 0) trails.setColorAt(car.trail * 2 + j, c.setRGB(0.9, 0.06, 0.04));
    }
    lamps.setColorAt(i * 5 + 4, c.setRGB(3, 2.2, 0.8));
  });
  for (const m of [body, lamps, trails]) {
    if (!m) continue;
    m.frustumCulled = false;
    m.name = "oedo · traffic";
    s.root.add(m);
  }
  const m4 = new T.Matrix4(),
    q = new T.Quaternion(),
    p = new T.Vector3(),
    k = new T.Vector3();
  // along runs nose-ward from the car centre, side to its left of travel.
  const put = (mesh: T.InstancedMesh, i: number, car: Car, at: number, along: number, side: number, y: number, l: number, h: number, w: number) => {
    const { axis, at: lane, dir } = car.lane;
    if (axis === "x") {
      p.set(at + dir * along, LOW + y, lane + side);
      k.set(l, h, w);
    } else {
      p.set(lane + side, LOW + y, at + dir * along);
      k.set(w, h, l);
    }
    mesh.setMatrixAt(i, m4.compose(p, q, k));
  };
  const where = (car: Car, t: number) => {
    const { speed, from, span, dir } = car.lane;
    if (speed <= 0) return from - dir * (2.2 + car.x0);
    const u = T.MathUtils.euclideanModulo(car.x0 + speed * t, span);
    return dir > 0 ? from + u : from + span - u;
  };
  const drive = (t: number) => {
    cars.forEach((car, i) => {
      const x = where(car, t);
      put(body, i * 2, car, x, 0, 0, 0.55, 4.3, 0.7, 1.75);
      put(body, i * 2 + 1, car, x, -0.3, 0, 1.15, 2.3, 0.55, 1.6);
      for (const [j, e] of [[0, 1], [1, -1]] as const) {
        put(lamps, i * 5 + j, car, x, 2.16, e * 0.62, 0.62, 0.05, 0.12, 0.3);
        put(lamps, i * 5 + 2 + j, car, x, -2.16, e * 0.66, 0.66, 0.05, 0.1, 0.28);
        if (trails && car.trail >= 0) {
          const L = car.lane.speed * 0.16;
          put(trails, car.trail * 2 + j, car, x, -2.2 - L / 2, e * 0.66, 0.66, L, 0.05, 0.07);
        }
      }
      const roof = car.taxi ? 1 : 0;
      put(lamps, i * 5 + 4, car, x, -0.2, 0, 1.5, 0.22 * roof, 0.16 * roof, 0.45 * roof);
    });
    body.instanceMatrix.needsUpdate = true;
    lamps.instanceMatrix.needsUpdate = true;
    if (trails) trails.instanceMatrix.needsUpdate = true;
  };
  drive(0);
  s.tick(drive);
}

// A distant tower in the skyline batch with a lit crown and a plant room.
function tower(s: Square, x: number, z: number, w: number, d: number, h: number, color: number, style: number, crown: number) {
  const k = s.skyline;
  k.add(x, LOW, z, w, h, d, color, style);
  k.add(x, LOW + h, z, w + 0.4, 0.8, d + 0.4, crown, 2);
  k.add(x, LOW + h + 0.8, z, w * 0.55, 5, d * 0.55, 0x262c38, 1);
}
// Aircraft warning lamps pulse on the tallest roofs.
function beacon(s: Square, x: number, y: number, z: number) {
  const light = s.kit.glow(x, y, z, 2, 2, 0xff3030, 0.9);
  s.tick((t) => {
    light.material.opacity = Math.max(0, Math.sin(t * 2.4 + x)) ** 6 * 0.9;
  });
}

// LED screens: animated colour fields behind a pixel mask, one draw.
class Screens {
  private pos: number[] = [];
  private uv: number[] = [];
  private info: number[] = [];
  private idx: number[] = [];
  // Same placement rule as the sign atlas: ry 0 faces +z.
  add(x: number, y: number, z: number, w: number, h: number, ry: number, seed: number) {
    const c = Math.cos(ry),
      n = -Math.sin(ry),
      base = this.pos.length / 3;
    for (const [a, b] of [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]] as const) {
      this.pos.push(x + a * w * c, y + b * h, z + a * w * n);
      this.uv.push(a + 0.5, b + 0.5);
      this.info.push(seed, Math.round(w * 11), Math.round(h * 11));
    }
    this.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  build(s: Square) {
    if (!this.idx.length) return;
    const geo = new T.BufferGeometry();
    geo.setAttribute("position", new T.Float32BufferAttribute(this.pos, 3));
    geo.setAttribute("uv", new T.Float32BufferAttribute(this.uv, 2));
    geo.setAttribute("info", new T.Float32BufferAttribute(this.info, 3));
    geo.setIndex(this.idx);
    const mesh = new T.Mesh(
      geo,
      new T.ShaderMaterial({
        uniforms: { time: s.time },
        vertexShader: `
          attribute vec3 info;
          varying vec2 st; varying vec3 inf; varying float dist;
          void main(){
            st=uv; inf=info;
            vec4 mv=modelViewMatrix*vec4(position,1.);
            dist=length(mv.xyz);
            gl_Position=projectionMatrix*mv;
          }`,
        fragmentShader: `
          uniform float time;
          varying vec2 st; varying vec3 inf; varying float dist;
          ${GL_HAZE}
          void main(){
            float seed=inf.x; vec2 grid=inf.yz;
            float t=time*.11+seed*5., scene=floor(t), k=fract(t);
            vec3 hue=.55+.45*cos(6.2831*(vec3(0.,.33,.67)+seed+scene*.29+st.x*.35+.18*sin(st.y*4.+time*.7)));
            vec2 q=(st-vec2(.5+.22*sin(time*.37+seed*9.),.52))*vec2(grid.x/grid.y,1.);
            float ring=smoothstep(.035,0.,abs(length(q)-.22-.04*sin(time*1.3)));
            float bars=step(.5,fract(st.y*6.-time*.35+seed))*.25;
            vec3 c=hue*(.45+bars)+vec3(1.,.95,1.)*ring;
            c*=.15+.85*smoothstep(0.,.05,k)*smoothstep(1.,.95,k);
            vec2 cell=fract(st*grid);
            c*=.4+.85*smoothstep(.48,.2,length(cell-.5));
            gl_FragColor=vec4(haze(c*1.5,dist),1.);
            #include <colorspace_fragment>
          }`,
      }),
    );
    mesh.name = "oedo · screens";
    s.root.add(mesh);
  }
}

// Turning vinyl: grooves catch a fixed light wedge while the label turns.
class Spinner {
  private list: { m: T.Matrix4; speed: number }[] = [];
  private o = new T.Object3D();
  add(p: V3, r: number, thick: number, axis: "x" | "y" | "z", speed: number) {
    const o = this.o;
    o.position.set(p[0], p[1], p[2]);
    o.rotation.set(axis === "z" ? Math.PI / 2 : 0, 0, axis === "x" ? Math.PI / 2 : 0);
    o.scale.set(r * 2, thick, r * 2);
    o.updateMatrix();
    this.list.push({ m: o.matrix.clone(), speed });
  }
  build(s: Square) {
    if (!this.list.length) return;
    const geo = new T.CylinderGeometry(0.5, 0.5, 1, s.low ? 32 : 48);
    geo.setAttribute("speed", new T.InstancedBufferAttribute(new Float32Array(this.list.map((l) => l.speed)), 1));
    const mesh = new T.InstancedMesh(
      geo,
      new T.ShaderMaterial({
        uniforms: { time: s.time },
        vertexShader: `
          attribute float speed;
          varying vec3 op; varying float spin, dist;
          void main(){
            op=position; spin=speed;
            vec4 mv=modelViewMatrix*instanceMatrix*vec4(position,1.);
            dist=length(mv.xyz);
            gl_Position=projectionMatrix*mv;
          }`,
        fragmentShader: `
          uniform float time;
          varying vec3 op; varying float spin, dist;
          ${GL_HAZE}
          void main(){
            vec2 q=op.xz*2.;
            float r=length(q), a0=atan(q.y,q.x), a=a0-time*spin;
            vec3 c=vec3(.03,.03,.036);
            if(abs(op.y)<.49) c=vec3(.06);
            else {
              c+=vec3(.05)*(.5+.5*sin(r*240.));
              c+=vec3(.55,.6,.75)*pow(abs(cos(a0-.7)),60.)*smoothstep(.38,.42,r)*smoothstep(1.,.95,r)*.7;
              if(r<.38){
                c=vec3(1.,.16,.45);
                c=mix(c,vec3(1.,.92,.95),step(abs(sin(a)),.2)*step(.12,r)*step(cos(a),0.));
                c=mix(c,vec3(.15,0.,.07),step(abs(r-.3),.012));
                if(r<.035) c=vec3(.02);
              }
            }
            gl_FragColor=vec4(haze(c,dist),1.);
            #include <colorspace_fragment>
          }`,
      }),
      this.list.length,
    );
    this.list.forEach((l, i) => mesh.setMatrixAt(i, l.m));
    mesh.name = "oedo · vinyl";
    mesh.frustumCulled = false;
    s.root.add(mesh);
  }
}

// Clockwork for the island clock: meshing gears and both sets of hands merged
// into one mesh; the vertex shader turns each part about its own pivot.
// pivot.w: 0 gear (rad/s in z), 1 sweeping hand, 2 ticking hand (period in z,
// signed so both dials run clockwise to their viewers).
function clockwork(s: Square, cx: number, cy: number, cz: number) {
  const pos: number[] = [],
    nor: number[] = [],
    tint: number[] = [],
    piv: number[] = [];
  const push = (source: T.BufferGeometry, color: number, glow: number, pivot: readonly [number, number, number, number]) => {
    const g = source.index ? source.toNonIndexed() : source;
    const p = g.getAttribute("position"),
      n = g.getAttribute("normal"),
      c = new T.Color(color);
    for (let i = 0; i < p.count; i++) {
      pos.push(p.getX(i), p.getY(i), p.getZ(i));
      nor.push(n.getX(i), n.getY(i), n.getZ(i));
      tint.push(c.r, c.g, c.b, glow);
      piv.push(...pivot);
    }
  };
  const gear = (r: number, teeth: number) => {
    const shape = new T.Shape(),
      root = r * 0.84,
      q = (Math.PI * 2) / teeth / 4;
    for (let i = 0; i < teeth; i++) {
      const a = i * 4 * q;
      const pts = [
        [root, a],
        [r, a + q],
        [r, a + 2 * q],
        [root, a + 3 * q],
      ] as const;
      pts.forEach(([rr, aa], j) => {
        if (i === 0 && j === 0) shape.moveTo(rr * Math.cos(aa), rr * Math.sin(aa));
        else shape.lineTo(rr * Math.cos(aa), rr * Math.sin(aa));
      });
    }
    const hub = new T.Path();
    hub.absarc(0, 0, r * 0.1, 0, Math.PI * 2, true);
    shape.holes.push(hub);
    const windows = r > 0.4 ? 5 : 3;
    for (let i = 0; i < windows; i++) {
      const a = (i / windows) * Math.PI * 2,
        hole = new T.Path();
      hole.absarc(Math.cos(a) * r * 0.52, Math.sin(a) * r * 0.52, r * (windows === 5 ? 0.19 : 0.22), 0, Math.PI * 2, true);
      shape.holes.push(hole);
    }
    return new T.ExtrudeGeometry(shape, { depth: 0.05, bevelEnabled: false, curveSegments: s.low ? 4 : 8 });
  };
  const gears = [
    [0, 0, 0.85, 0.12, 0],
    [1.17, 0.68, 0.5, -0.204, 0.06],
    [-1.36, -0.5, 0.6, -0.17, 0.06],
    [1.02, 1.52, 0.35, 0.291, 0],
    [-1.86, 0.37, 0.4, 0.255, 0],
    [0.45, -1.22, 0.45, -0.227, 0.06],
    [1.1, -1.6, 0.3, 0.34, 0],
  ] as const;
  const metals = [0xc8963a, 0xb86a3a, 0x9aa4b0];
  gears.forEach(([x, y, r, w, dz], i) => push(gear(r, Math.round(r * 30)).translate(x, y, dz - 0.055), pick(metals, i), 0.08, [x, y, w, 0]));
  for (const [z, sign] of [[-0.3, 1], [0.3, -1]] as const) {
    const hand = (len: number, wid: number, tail: number, period: number, mode: number, color: number, dz: number) =>
      push(new T.BoxGeometry(wid, len + tail, 0.025).translate(0, (len - tail) / 2, z + dz), color, 1, [0, 0, sign * period, mode]);
    hand(1.25, 0.12, 0.2, 43200, 1, 0xffe6b0, 0);
    hand(1.95, 0.08, 0.25, 3600, 1, 0xffe6b0, sign * -0.03);
    hand(2.1, 0.025, 0.45, 60, 2, 0xff4a3a, sign * -0.06);
    push(new T.CylinderGeometry(0.1, 0.1, 0.1, 16).rotateX(Math.PI / 2).translate(0, 0, z - sign * 0.03), 0xffd27a, 0.7, [0, 0, 0, 0]);
  }
  const geo = new T.BufferGeometry();
  geo.setAttribute("position", new T.Float32BufferAttribute(pos, 3));
  geo.setAttribute("normal", new T.Float32BufferAttribute(nor, 3));
  geo.setAttribute("tint", new T.Float32BufferAttribute(tint, 4));
  geo.setAttribute("pivot", new T.Float32BufferAttribute(piv, 4));
  const mesh = new T.Mesh(
    geo,
    new T.ShaderMaterial({
      // 21:47:10 when the scene opens.
      uniforms: { time: s.time, clock: { value: 78430 } },
      vertexShader: `
        uniform float time, clock;
        attribute vec4 tint, pivot;
        varying vec3 vN, vV; varying vec4 vT; varying float dist;
        void main(){
          float a;
          if(pivot.w<.5) a=time*pivot.z;
          else {
            float t=clock+time;
            if(pivot.w>1.5) t=floor(t)+smoothstep(0.,.12,fract(t));
            a=6.2831853*t/pivot.z;
          }
          float c=cos(a), s=sin(a);
          vec2 d=position.xy-pivot.xy;
          vec3 p=vec3(pivot.xy+vec2(c*d.x-s*d.y,s*d.x+c*d.y),position.z);
          vec3 n=vec3(c*normal.x-s*normal.y,s*normal.x+c*normal.y,normal.z);
          vec4 mv=modelViewMatrix*vec4(p,1.);
          vN=normalize(normalMatrix*n); vV=-mv.xyz; vT=tint; dist=length(mv.xyz);
          gl_Position=projectionMatrix*mv;
        }`,
      fragmentShader: `
        varying vec3 vN, vV; varying vec4 vT; varying float dist;
        ${GL_HAZE}
        void main(){
          vec3 N=normalize(vN), V=normalize(vV);
          float ndv=abs(dot(N,V)), fres=pow(1.-ndv,3.);
          vec3 L=normalize(vec3(-.3,.7,.6)), H=normalize(L+V);
          float dif=abs(dot(N,L)), spec=pow(abs(dot(N,H)),40.);
          vec3 c=vT.rgb*(.18+.55*dif+.35*ndv)+vec3(1.,.85,.6)*(spec*.9+fres*.5);
          c=mix(c,vT.rgb*2.2,vT.a);
          gl_FragColor=vec4(haze(c,dist),1.);
          #include <colorspace_fragment>
        }`,
    }),
  );
  mesh.position.set(cx, cy, cz);
  mesh.name = "oedo · clockwork";
  s.root.add(mesh);
}

// Glass lift cabins riding between the street and the skywalk.
function lifts(s: Square, spots: readonly (readonly [number, number])[], bottom: number, top: number) {
  const mesh = new T.InstancedMesh(new T.BoxGeometry(1.3, 2.2, 1.3), new T.MeshBasicMaterial({ color: new T.Color(1.5, 1.2, 0.85), toneMapped: false }), spots.length);
  mesh.name = "oedo · lifts";
  mesh.frustumCulled = false;
  s.root.add(mesh);
  const m = new T.Matrix4();
  const ride = (t: number) => {
    spots.forEach(([x, z], i) => {
      // 16 s cycle: wait, rise, wait, descend.
      const u = T.MathUtils.euclideanModulo(t + i * 7, 16);
      const k = u < 3 ? 0 : u < 8 ? (u - 3) / 5 : u < 11 ? 1 : 1 - (u - 11) / 5;
      const e = k * k * (3 - 2 * k);
      mesh.setMatrixAt(i, m.makeTranslation(x, bottom + 1.15 + (top - bottom) * e, z));
    });
    mesh.instanceMatrix.needsUpdate = true;
  };
  ride(0);
  s.tick(ride);
}

// ===========================================================================
// E29 Nishi-shinjuku-gochome: a lantern night market among low timber shops,
// a lit cascade garden down the slope and the high-rise district beyond.

const LANTERNS = [0xe8402a, 0xffb04a, 0xe8402a, 0xfff0d8] as const;
const WOOD = 0x5e3d26,
  SOOT = 0x2a1b12;

function e29Canopy(s: Square, lan: Lanterns) {
  const b = s.kit,
    copper = 0x3f6b5e;
  // Timber posts behind the landing line carry a copper gable over the stairs.
  for (const x of [-2.95, 2.95]) {
    for (const z of [-0.3, -2.7]) {
      b.box(x, 1.6, z, 0.2, 3.2, 0.2, WOOD);
      b.box(x, 0.09, z, 0.36, 0.18, 0.36, 0x6a625a);
    }
    b.box(x, 3.15, -1.5, 0.2, 0.22, 2.6, WOOD);
    b.box(x, 3.15, 0.55, 0.16, 0.18, 1.7, WOOD);
    beam(s, [x, 2.55, -0.3], [x, 3.06, 0.5], 0.1, WOOD);
  }
  for (const z of [-2.7, -0.3, 1.32]) b.box(0, 3.15, z, z > 1 ? 6.5 : 6.3, 0.22, 0.2, WOOD);
  for (const side of [-1, 1]) {
    b.box(side * 1.8, 3.62, -0.85, 3.72, 0.07, 4.7, copper, "alloy", -side * 0.19);
    b.box(side * 1.8, 3.55, -0.85, 3.66, 0.05, 4.6, 0x8a5e3a, "paint", -side * 0.19);
    for (const z of [1.52, -3.22]) b.box(side * 1.8, 3.6, z, 3.74, 0.18, 0.08, SOOT, "paint", -side * 0.19);
  }
  b.box(0, 3.99, -0.85, 0.24, 0.12, 4.8, copper, "alloy");
  for (const z of [1.46, -3.16]) b.box(0, 4.08, z, 0.3, 0.26, 0.14, SOOT);
  // Stepped boards fill the front gable above the beam; a bronze gegyo hangs at the apex.
  for (let k = 0; k < 4; k++) {
    const t = (k + 0.5) / 4;
    b.box(0, 3.27 + t * 0.62, 1.36, 7 * (1 - t), 0.16, 0.04, 0x4a3020);
  }
  b.box(0, 3.58, 1.41, 0.3, 0.36, 0.05, 0xb08a3a, "alloy");
  // Name board under the front beam.
  b.box(0, 2.82, 1.32, 5.7, 0.62, 0.1, SOOT);
  s.sign(0, 2.82, 1.376, 5.5, 0.54, 0, (g, h) => {
    fill(g, "#f1e6cc", 0, 0, 1000, h);
    fill(g, OEDO, 0, h - 8, 1000, 8);
    roundel(g, 52, h / 2 - 3, 38, OEDO, "E29");
    ink(g, "西新宿五丁目", 104, 36, 46, "#1d1a18", { align: "left", serif: true, max: 420 });
    write(g, "Nishi-shinjuku-gochōme", 106, 74, 19, "#4a3a30", "left");
    write(g, "地下鉄のりば ↓", 968, 34, 30, "#1d1a18", "right");
    write(g, "Metro  ·  新宿へ戻る  Back to Shinjuku", 968, 72, 17, "#a0124c", "right");
  }, 1024);
  for (const x of [-3.15, 3.15]) lan.add([x, 3.04, 1.32], 0.55, 0xd8301e, 5);
  for (const x of [-1.4, 1.4]) b.box(x, 3.32, -0.9, 0.3, 0.3, 0.3, 0xffe0b0, "lit", 0, 0, true);
  b.glow(0, 2.6, 0.9, 5.8, 1.5, 0xffc070, 0.22);
  s.pool(0, 3, 1.2, -3.2);
  // An andon pylon beside the stairs carries the roundel both ways.
  const px = -3.75,
    pz = -1.1;
  b.box(px, 1.85, pz, 0.48, 2.9, 0.48, 0xffd9a0, "lit");
  for (const [ex, ez] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) b.box(px + ex * 0.25, 1.75, pz + ez * 0.25, 0.07, 3.5, 0.07, SOOT);
  b.box(px, 3.42, pz, 0.7, 0.08, 0.7, SOOT);
  b.box(px, 3.52, pz, 0.4, 0.12, 0.4, SOOT);
  b.box(px, 0.2, pz, 0.62, 0.4, 0.62, 0x5c5650);
  const andon: Draw = (g, h) => {
    fill(g, "#f6ecd6", 0, 0, 1000, h);
    roundel(g, 500, 520, 380, OEDO, "E29");
    inkDown(g, "西新宿五丁目", 500, 1330, 640, 600, "#1d1a18", { serif: true });
    write(g, "METRO", 500, h - 230, 200, "#a0124c");
  };
  s.sign(px, 1.85, pz + 0.252, 0.44, 2.8, 0, andon, 128);
  s.sign(px, 1.85, pz - 0.252, 0.44, 2.8, Math.PI, andon, 128);
}

const drinks =
  (k: number): Draw =>
  (g, h) => {
    fill(g, "#eef4ff", 0, 0, 1000, h);
    const hues = ["#c8202a", "#1f6fc8", "#f0b020", "#2a9a4a", "#6a3a2a", "#e8e8e8", "#e86a1a", "#3a3a8a"];
    for (let r = 0; r < 3; r++)
      for (let c = 0; c < 6; c++) {
        const x = 90 + c * 164,
          y = 90 + (r * (h - 120)) / 3;
        g.fillStyle = pick(hues, c + r * 3 + k);
        g.fillRect(x - 40, y, 80, 170);
        fill(g, "#ffffff", x - 40, y + 50, 80, 22);
        fill(g, "#1a1a1a", x - 46, y + 196, 92, 36);
        write(g, `${pick([100, 130, 160], c + r)}`, x, y + 214, 26, "#ffdf60");
      }
  };

// The back edge: board fences, potted plants, vending machines, parked
// bicycles and a little Inari shrine, then the back street and its wires.
function e29Back(s: Square) {
  const b = s.kit;
  const fence = (x0: number, x1: number, pots: boolean) => {
    const lo = Math.min(x0, x1),
      hi = Math.max(x0, x1),
      cx = (lo + hi) / 2,
      w = hi - lo;
    b.box(cx, 0.12, -0.5, w, 0.24, 0.32, 0x5c5650);
    b.box(cx, 0.86, -0.55, w, 1.24, 0.05, 0x3a281c);
    for (let x = lo + 0.09; x < hi; x += 0.18) b.box(x, 0.86, -0.51, 0.05, 1.22, 0.03, 0x4a3424);
    b.box(cx, 1.5, -0.55, w + 0.06, 0.06, 0.16, SOOT);
    if (pots)
      for (let x = lo + 0.4; x < hi - 0.2; x += 1.1) {
        b.box(x, 0.12, -0.2, 0.28, 0.24, 0.28, 0x8a5a3a, "paint", 0, 0, true);
        s.leaf(x, 0.4, -0.2, 0.2, 0.22, 0.2, pick([0x3d6a3a, 0x5a7a2a, 0x2f5a44], x));
      }
  };
  fence(-3.35, -5.25, true);
  fence(-7.45, -14.4, true);
  fence(3.35, 9.6, false);
  fence(12.8, 14.4, true);
  for (const [x, body, k] of [[-5.85, 0xe4e8ea, 0], [-6.85, 0xb8202a, 3]] as const) {
    b.box(x, 0.95, -0.9, 0.94, 1.9, 0.72, body);
    b.box(x, 1.36, -0.535, 0.8, 0.92, 0.02, 0xeaf2ff, "lit");
    s.sign(x, 1.36, -0.515, 0.78, 0.9, 0, drinks(k), 160);
    b.box(x + 0.25, 0.74, -0.535, 0.16, 0.3, 0.02, 0x2a2a2a, "alloy");
    b.box(x, 0.28, -0.53, 0.6, 0.2, 0.04, 0x0e0e0e);
    b.box(x, 1.93, -0.9, 0.96, 0.06, 0.74, 0x3a3a3a);
  }
  s.pool(-6.35, 1.3, -0.2, 2.0);
  // Two bicycles lean on the fence, one with a front basket.
  for (const [x, color] of [[5.0, 0x8a2a2a], [7.4, 0x2a4a6a]] as const) {
    const z = -0.3,
      r = 0.33;
    for (const e of [-0.62, 0.62]) b.box(x + e, r, z, 2 * r, 0.04, 2 * r, 0x141414, "paint", 0, 0, true, Math.PI / 2);
    beam(s, [x - 0.62, r, z], [x - 0.15, 0.84, z], 0.035, color, "alloy");
    beam(s, [x - 0.15, 0.84, z], [x, 0.34, z], 0.035, color, "alloy");
    beam(s, [x, 0.34, z], [x + 0.46, 0.84, z], 0.04, color, "alloy");
    beam(s, [x - 0.15, 0.8, z], [x + 0.46, 0.8, z], 0.035, color, "alloy");
    beam(s, [x + 0.46, 0.84, z], [x + 0.62, r, z], 0.035, color, "alloy");
    beam(s, [x, 0.34, z], [x - 0.62, r, z], 0.03, color, "alloy");
    b.box(x - 0.17, 0.89, z, 0.24, 0.05, 0.12, 0x1a1a1a);
    b.box(x + 0.48, 1.0, z, 0.05, 0.04, 0.5, 0x8a8a8a, "alloy");
    b.box(x + 0.48, 0.92, z, 0.04, 0.16, 0.04, 0x8a8a8a, "alloy");
    if (x < 6) b.box(x + 0.72, 0.86, z, 0.3, 0.22, 0.32, 0x9a9a9a, "alloy");
  }
  // Inari shrine on a stone base with a vermilion torii and two lamps.
  const sx = 11.2,
    red = 0xc8321e;
  b.box(sx, 0.25, -1.1, 1.3, 0.5, 1.1, 0x6a645c);
  b.box(sx, 0.85, -1.15, 0.8, 0.7, 0.66, 0x5a3a22);
  b.box(sx, 0.85, -0.81, 0.36, 0.5, 0.02, 0xffd890, "lit");
  for (const side of [-1, 1]) b.box(sx + side * 0.3, 1.33, -1.1, 0.68, 0.05, 1.0, 0x3a3a3a, "alloy", -side * 0.4);
  for (const x of [sx - 0.55, sx + 0.55]) b.box(x, 0.725, -0.3, 0.09, 1.45, 0.09, red, "paint", 0, 0, true);
  b.box(sx, 1.5, -0.3, 1.5, 0.08, 0.14, 0x1a1a1a);
  b.box(sx, 1.42, -0.3, 1.36, 0.07, 0.12, red);
  b.box(sx, 1.22, -0.3, 1.25, 0.06, 0.08, red);
  for (const x of [sx - 0.48, sx + 0.48]) {
    b.box(x, 0.62, -0.75, 0.12, 0.14, 0.12, 0xffc070, "lit");
    b.box(x, 0.72, -0.75, 0.18, 0.05, 0.18, 0x5a5650);
  }
  b.glow(sx, 0.85, -0.6, 1.2, 0.9, 0xffb060, 0.3);
  s.pool(sx, 1, -0.4, -1.6);
  // Back street: houses with lit windows, utility poles and sagging wires.
  const house = (x0: number, x1: number, z0: number, h: number, color: number, seed: number) => {
    const cx = (x0 + x1) / 2,
      w = x1 - x0;
    b.box(cx, h / 2, z0 - 3, w, h, 6, color);
    for (let f = 0; 1.5 + f * 2.9 + 1 < h; f++)
      for (let x = x0 + 0.9; x < x1 - 0.6; x += 1.6) {
        const y = 1.5 + f * 2.9,
          lit = Math.sin(x * 3.1 + f * 5.7 + seed) > 0.05;
        b.box(x, y, z0 + 0.03, 1.0, 1.1, 0.05, lit ? 0xffc88a : 0x2a3440, lit ? "lit" : "glass");
        b.box(x, y - 0.6, z0 + 0.06, 1.1, 0.06, 0.1, 0x6a6058);
      }
    for (let k = 0; k < 3; k++) b.box(cx, h + 0.12 + k * 0.24, z0 - 3, w + 0.4, 0.24, 6.4 - k * 2.1, 0x3a3634);
  };
  house(-14.6, -9.4, -2.6, 6.2, 0x5a4a3e, 1);
  house(-9.0, -3.6, -3.4, 7.0, 0x6a5a4a, 2);
  house(3.6, 9.2, -3.0, 9.0, 0x4a4a52, 3);
  house(9.6, 15, -2.6, 6.4, 0x625446, 4);
  const plate: Draw = (g, h) => {
    fill(g, "#1e4aa0", 0, 0, 1000, h);
    inkDown(g, "西新宿", 500, 170, 250, 230, "#ffffff");
    inkDown(g, "五丁目", 500, 1000, 250, 230, "#ffffff");
    write(g, "12", 500, h - 230, 260, "#ffffff");
  };
  for (const x of [-24, -8.2, 8.2, 24]) {
    b.box(x, 4.5, -2.0, 0.3, 9, 0.3, 0x8a8478, "paint", 0, 0, true);
    b.box(x, 8.2, -2.0, 1.6, 0.1, 0.1, 0x6a645c);
    b.box(x + 0.35, 6.6, -2.25, 0.5, 0.8, 0.5, 0x7a7a72, "alloy", 0, 0, true);
    b.box(x, 3.0, -1.84, 0.26, 0.64, 0.02, 0x1e4aa0);
    s.sign(x, 3.0, -1.825, 0.24, 0.62, 0, plate, 64);
    b.box(x, 4.6, -1.65, 0.06, 0.06, 0.6, 0x6a645c);
    b.box(x, 4.55, -1.35, 0.3, 0.08, 0.16, 0xeaf4ff, "lit");
    if (Math.abs(x) < 10) s.pool(x, 4.5, -1.3, 2.4);
  }
  for (const y of [8.1, 7.7, 7.2])
    for (const [a, c] of [[-24, -8.2], [-8.2, 8.2], [8.2, 24]] as const) rope(s, [a, y, -2.0], [c, y, -2.0], 0.35, 0x111111, 0.02);
  const k = s.skyline;
  k.add(-10, 0, -16, 14, 16, 10, 0x3a3a44, 0);
  k.add(9, 0, -17, 12, 22, 10, 0x40404a, 0);
  k.add(-28, 0, -10, 14, 28, 14, 0x343a46, 0);
  k.add(28, 0, -12, 14, 34, 14, 0x3a3f4a, 0);
  k.add(0, 0, -38, 24, 46, 14, 0x343a46, 0);
  k.add(0, 46, -38, 24.3, 0.6, 14.3, 0xffe2b8, 2);
}

// Side edges: stakes with a twisted red and white rope, timber posts carrying
// lantern strings, and benches with red felt under paper parasols.
function e29Sides(s: Square, lan: Lanterns, brollies: Brolly[]) {
  const b = s.kit;
  for (const side of [-1, 1]) {
    const x = side * 14.25;
    const stakes = Array.from({ length: 13 }, (_, i) => 0.6 + i * 2.6);
    for (const z of stakes) {
      b.box(x, 0.42, z, 0.12, 0.84, 0.12, WOOD);
      b.box(x, 0.86, z, 0.15, 0.04, 0.15, SOOT);
    }
    for (let i = 1; i < stakes.length; i++) {
      const z0 = stakes[i - 1]!,
        z1 = stakes[i]!;
      for (let k = 0; k < 10; k++) {
        const u0 = k / 10,
          u1 = (k + 1) / 10;
        beam(s, [x, 0.74 - 0.32 * u0 * (1 - u0), z0 + (z1 - z0) * u0], [x, 0.74 - 0.32 * u1 * (1 - u1), z0 + (z1 - z0) * u1], 0.045, k % 2 ? 0xf2ece0 : 0xc82a24);
      }
    }
    const posts = [0.4, 8.2, 17.8, 25.6, 31.7];
    for (const z of posts) {
      b.box(side * 14.45, 1.9, z, 0.14, 3.8, 0.14, WOOD);
      b.box(side * 14.45, 3.72, z, 0.5, 0.08, 0.1, SOOT);
    }
    for (let i = 1; i < posts.length; i++) lan.string([side * 14.45, 3.7, posts[i - 1]!], [side * 14.45, 3.7, posts[i]!], 0.4, 0.95, 0.36, LANTERNS);
    for (const z of [3.6, 28.4]) {
      const bx = side * 15.4;
      b.box(bx, 0.42, z, 0.9, 0.06, 1.9, 0x8a5a36);
      b.box(bx, 0.455, z, 0.86, 0.015, 1.86, 0xb0242a);
      for (const e of [-0.8, 0.8]) for (const f of [-0.35, 0.35]) b.box(bx + f, 0.2, z + e, 0.06, 0.4, 0.06, WOOD);
      b.rod(bx + side * 0.3, 1.35, z, 0.025, 2.7, 0x7a5a3a);
      brollies.push({ x: bx + side * 0.3, y: 2.7, z, r: 1.25, h: 0.45, color: 0xc8281e });
    }
  }
}

// A cylinder lantern with a paper drum of goldfish silhouettes turning round.
function revolvingLantern(s: Square, x: number, y: number, z: number, r: number, h: number) {
  const mesh = new T.Mesh(
    new T.CylinderGeometry(r, r, h, s.low ? 16 : 28, 1, true),
    new T.ShaderMaterial({
      uniforms: { time: s.time },
      side: T.DoubleSide,
      vertexShader: `
        varying vec3 op; varying float dist;
        void main(){
          op=position;
          vec4 v=modelViewMatrix*vec4(position,1.);
          dist=length(v.xyz);
          gl_Position=projectionMatrix*v;
        }`,
      fragmentShader: `
        uniform float time;
        varying vec3 op; varying float dist;
        ${GL_HAZE}
        float fish(vec2 q){
          float body=step(length(q*vec2(1.,1.85)),.26);
          float t=-q.x-.2;
          return max(body,step(0.,t)*step(t,.2)*step(abs(q.y),t*1.2));
        }
        void main(){
          float a=atan(op.z,op.x)+time*.35;
          float v=op.y/${h.toFixed(3)}+.5;
          float u=fract(a/6.2831853*4.);
          float lane=floor(a/1.5708);
          vec2 q=vec2(.5-u,v-.5-.08*sin(time*1.3+lane*2.));
          float sh=fish(q*vec2(1.6,1.));
          float u2=fract((atan(op.z,op.x)-time*.22)/6.2831853*6.+.3);
          float weed=step(abs(u2-.5-.06*sin(v*9.+time)),.035)*step(v,.55);
          vec3 paper=vec3(1.5,1.,.52)*(.8+.35*(1.-abs(v-.5)*2.));
          vec3 c=mix(paper,vec3(.12,.05,.03),max(sh,weed*.7));
          c*=gl_FrontFacing?1.:.55;
          gl_FragColor=vec4(haze(c,dist),1.);
          #include <colorspace_fragment>
        }`,
    }),
  );
  mesh.position.set(x, y, z);
  mesh.name = "oedo · revolving lantern";
  s.root.add(mesh);
  for (const e of [-1, 1]) s.kit.box(x, y + e * (h / 2 + 0.025), z, r * 2.3, 0.05, r * 2.3, SOOT, "paint", 0, 0, true);
}

// A festival stall built in its own frame: counter with a printed skirt,
// striped awning and valance, a name board, bulbs, lanterns and a vendor.
type StallSpec = { w: number; stripes: readonly [number, number]; name: string; sub: string; ink: string; bg: string; skirt: string; price: string; vendor: number };
function stall(s: Square, lan: Lanterns, sheen: Sheen, x: number, z: number, ry: number, o: StallSpec) {
  const f = frame(s, x, z, ry),
    y0 = 0.39,
    d = 1.5,
    w = o.w;
  f.box(0, y0 + 0.45, -0.3, w - 0.1, 0.9, 0.5, 0x6a4a30);
  f.box(0, y0 + 0.93, -0.33, w, 0.05, 0.64, 0xc8a070);
  f.sign(0, y0 + 0.46, -0.04, w - 0.3, 0.72, (g, h) => {
    fill(g, o.skirt, 0, 0, 1000, h);
    for (let x = 125; x < 1000; x += 125) fill(g, "rgba(0,0,0,.2)", x - 2, 0, 5, h);
    ink(g, o.name, 500, h * 0.45, h * 0.5, "#fff6e6", { serif: true, weight: 900, max: 920 });
    ink(g, o.price, 500, h * 0.86, h * 0.13, "#fff6e6");
  }, 384);
  for (const u of [-(w / 2 - 0.05), w / 2 - 0.05]) {
    f.box(u, y0 + 1.25, -0.08, 0.08, 2.5, 0.08, 0x6a4a30);
    f.box(u, y0 + 1.36, -d + 0.05, 0.08, 2.72, 0.08, 0x6a4a30);
    f.box(u, y0 + 1.8, -d / 2, 0.03, 1.3, d - 0.1, 0x3a2a20);
    // Bracket and lantern at each front corner.
    const out = Math.sign(u) * 0.24;
    f.box(u + out / 2, y0 + 2.3, -0.08, 0.26, 0.04, 0.04, SOOT);
    lan.add(f.at(u + out, y0 + 2.28, -0.08), 0.4, 0xe8402a, 3 + Math.round(u + 4));
  }
  f.box(0, y0 + 1.25, -d + 0.03, w - 0.1, 2.5, 0.04, 0x3a2a20);
  const n = Math.round(w / 0.42);
  for (let i = 0; i < n; i++) {
    const u = -w / 2 + ((i + 0.5) * w) / n,
      c = o.stripes[i % 2]!;
    f.box(u, y0 + 2.6, -0.7, w / n, 0.035, 1.9, c, "paint", false, 0.2);
    f.box(u, y0 + 2.31, 0.24, w / n, 0.24, 0.025, c);
  }
  for (const u of [-w * 0.28, w * 0.28]) f.box(u, y0 + 2.9, -0.62, 0.05, 0.56, 0.05, SOOT);
  f.box(0, y0 + 3.36, -0.62, w * 0.78, 0.56, 0.06, SOOT);
  f.sign(0, y0 + 3.36, -0.585, w * 0.74, 0.5, (g, h) => {
    fill(g, o.bg, 0, 0, 1000, h);
    g.strokeStyle = o.ink;
    g.lineWidth = 8;
    g.strokeRect(12, 10, 976, h - 20);
    ink(g, o.name, 500, h * 0.43, h * 0.56, o.ink, { serif: true, weight: 900, max: 900 });
    ink(g, o.sub, 500, h * 0.83, h * 0.15, o.ink, { max: 900 });
  }, 512);
  for (const u of [-w * 0.26, w * 0.26]) {
    f.box(u, y0 + 2.18, -0.45, 0.1, 0.13, 0.1, 0xfff0c0, "lit", true);
    f.box(u, y0 + 2.4, -0.45, 0.01, 0.3, 0.01, 0x111111);
  }
  f.glow(0, y0 + 1.9, -0.2, w * 0.55, 1.3, 0xffc070, 0.32);
  f.pool(0, y0 + 2.2, 0.8, -2.6);
  sheen.add(f.at(0, 0.02, 0.7), 0xffa050, 4.5, 0.9, 0.45);
  const [vx, vz] = f.P(w * 0.2, -0.95);
  person(s, vx, y0, vz, ry, { shirt: o.vendor, arms: "front", hat: 0xf2f2f2 });
  return { f, y0 };
}

const nobori =
  (text: string, bg: string, fg: string): Draw =>
  (g, h) => {
    fill(g, bg, 0, 0, 1000, h);
    fill(g, fg, 0, 0, 1000, 60);
    const chars = Array.from(text);
    inkDown(g, text, 500, 330, (h - 520) / Math.max(1, chars.length - 1), 620, fg, { serif: true, weight: 900 });
  };

// 提灯横丁: a timber yagura crowned by a revolving lantern, four stalls round
// it and lantern strings radiating to the edges of the square.
function e29Island(s: Square, lan: Lanterns, puffs: Puffs, sheen: Sheen) {
  const b = s.kit,
    timber = 0x6a4428;
  b.box(0, 0.16, 14, 7.2, 0.32, 10, 0x4a4540);
  b.box(0, 0.34, 14, 7.24, 0.04, 10.04, 0x8a8178);
  b.box(0, 0.37, 14, 6.9, 0.04, 9.7, 0x5e4430);
  for (let z = 9.5; z < 18.6; z += 0.6) b.box(0, 0.392, z, 6.88, 0.01, 0.02, 0x2a1a10);
  for (const [x, z, w, d] of [[0, 8.985, 7, 0.02], [0, 19.015, 7, 0.02], [-3.615, 14, 0.02, 9.8], [3.615, 14, 0.02, 9.8]] as const)
    b.box(x, 0.29, z, w, 0.03, d, 0xffa050, "lit");
  // Yagura: four posts, braces, a curtained stage with a drum, a hipped roof.
  const posts = [[-1.15, 12.85], [1.15, 12.85], [-1.15, 15.15], [1.15, 15.15]] as const;
  for (const [x, z] of posts) {
    b.box(x, 3.17, z, 0.18, 5.56, 0.18, timber);
    b.box(x, 0.45, z, 0.3, 0.12, 0.3, 0x3a3a3a);
  }
  for (const e of [-1.15, 1.15]) {
    beam(s, [-1.15, 0.5, e + 14], [1.15, 2.9, e + 14], 0.08, timber);
    beam(s, [1.15, 0.5, e + 14], [-1.15, 2.9, e + 14], 0.08, timber);
    beam(s, [e, 0.5, 12.85], [e, 2.9, 15.15], 0.08, timber);
    beam(s, [e, 0.5, 15.15], [e, 2.9, 12.85], 0.08, timber);
  }
  b.box(0, 3.0, 14, 2.9, 0.14, 2.9, timber);
  for (let i = 0; i < 10; i++) {
    const t = -1.35 + 0.3 * i,
      c = i % 2 ? 0xf4efe6 : 0xc8241e;
    b.box(t, 2.68, 12.53, 0.3, 0.5, 0.02, c);
    b.box(t, 2.68, 15.47, 0.3, 0.5, 0.02, c);
    b.box(-1.47, 2.68, 14 + t, 0.02, 0.5, 0.3, c);
    b.box(1.47, 2.68, 14 + t, 0.02, 0.5, 0.3, c);
  }
  for (const e of [-1.38, 1.38]) {
    b.box(0, 3.72, 14 + e, 2.9, 0.06, 0.06, timber);
    b.box(e, 3.72, 14, 0.06, 0.06, 2.9, timber);
    for (let t = -1.2; t <= 1.21; t += 0.4) {
      b.box(t, 3.4, 14 + e, 0.04, 0.6, 0.04, timber);
      b.box(e, 3.4, 14 + t, 0.04, 0.6, 0.04, timber);
    }
  }
  b.box(0, 3.2, 14, 0.7, 0.26, 0.5, SOOT);
  b.box(0, 3.62, 14, 0.9, 0.72, 0.9, 0x7a2e18, "paint", Math.PI / 2, 0, true);
  for (const e of [-0.37, 0.37]) b.box(e, 3.62, 14, 0.86, 0.02, 0.86, 0xe8dcc0, "paint", Math.PI / 2, 0, true);
  b.box(0, 5.9, 14, 2.6, 0.1, 2.6, timber);
  for (let k = 0; k < 4; k++) b.box(0, 6.0 + k * 0.14, 14, 3.4 - k * 0.8, 0.14, 3.4 - k * 0.8, k ? 0x2e2a28 : SOOT);
  revolvingLantern(s, 0, 6.95, 14, 0.42, 0.8);
  b.box(0, 7.55, 14, 0.12, 0.3, 0.12, 0xc8a050, "alloy", 0, 0, true);
  b.glow(0, 6.95, 14, 2.4, 2.0, 0xffb060, 0.35);
  // Name boards hang between the posts under the roof.
  for (const [z, ry, title, sub] of [
    [12.7, Math.PI, "提灯横丁", "CHŌCHIN YOKOCHŌ  ·  LANTERN ALLEY"],
    [15.3, 0, "西五夜市", "NISHI-GO NIGHT MARKET"],
  ] as const) {
    b.box(0, 4.75, z + (ry ? 0.04 : -0.04), 2.0, 1.0, 0.06, SOOT);
    s.sign(0, 4.75, z + (ry ? 0.005 : -0.005), 1.9, 0.9, ry, (g, h) => {
      fill(g, "#1f2a4e", 0, 0, 1000, h);
      g.strokeStyle = "#d8b060";
      g.lineWidth = 12;
      g.strokeRect(18, 18, 964, h - 36);
      ink(g, title, 500, h * 0.43, 210, "#fff4e0", { serif: true, weight: 900, glow: "#ff9a40", blur: 30 });
      ink(g, sub, 500, h * 0.82, 52, "#e8c070", { max: 860 });
    }, 512);
  }
  // Nobori on the corner poles and strings from the roof to every edge.
  const flags = [
    ["西五夜市", "#f2ead8", "#b8241c"],
    ["提灯", "#b8241c", "#fff4e0"],
    ["縁日", "#1f2a4e", "#fff4e0"],
    ["夜店", "#f2ead8", "#1f2a4e"],
  ] as const;
  [[-3.32, 9.28], [3.32, 9.28], [-3.32, 18.72], [3.32, 18.72]].forEach(([x, z], i) => {
    const toward = -Math.sign(x!),
      front = z! < 14;
    b.box(x!, 0.39 + 1.6, z!, 0.07, 3.2, 0.07, 0xb89a5a, "paint", 0, 0, true);
    b.box(x! + toward * 0.25, 3.5, z!, 0.5, 0.03, 0.03, 0xb89a5a);
    const [text, bg, fg] = pick(flags, i);
    const draw = nobori(text, bg, fg);
    s.sign(x! + toward * 0.25, 2.6, z! + (front ? -0.03 : 0.03), 0.42, 1.76, front ? Math.PI : 0, draw, 96);
    s.sign(x! + toward * 0.25, 2.6, z! + (front ? -0.02 : 0.02), 0.42, 1.76, front ? 0 : Math.PI, draw, 96);
  });
  for (const ex of [-1, 1]) {
    for (const ez of [-1, 1]) lan.string([ex * 1.6, 5.9, 14 + ez * 1.6], [ex * 3.32, 3.55, 14 + ez * 4.72], 0.25, 0.7, 0.3, LANTERNS);
    lan.string([ex * 1.6, 5.92, 12.4], [ex * 14.45, 3.72, 8.2], 0.7, 1.05, 0.38, LANTERNS, true);
    lan.string([ex * 1.6, 5.92, 15.6], [ex * 14.45, 3.72, 17.8], 0.7, 1.05, 0.38, LANTERNS, true);
    // An avenue of lanterns from the exit canopy to the island.
    lan.string([ex * 3.2, 3.15, 1.32], [ex * 3.32, 3.55, 9.28], 0.3, 0.9, 0.34, LANTERNS, true);
  }
  // Stalls. Fronts sit 0.35 inside the island edge so awnings stay on it.
  const yakitori = stall(s, lan, sheen, 0, 9.35, Math.PI, {
    w: 4.6, stripes: [0xc8241e, 0xf4efe6], name: "やきとり", sub: "炭火焼  ·  塩・たれ", ink: "#b8241c", bg: "#fff4e0", skirt: "#8a1a14", price: "一本 百五十円", vendor: 0x2a2a30,
  });
  {
    const { f, y0 } = yakitori;
    f.box(-0.7, y0 + 1.03, -0.36, 1.4, 0.14, 0.34, 0x3a3a3a, "alloy");
    f.box(-0.7, y0 + 1.105, -0.36, 1.3, 0.02, 0.26, 0xff5a1a, "lit");
    for (let i = 0; i < 9; i++) {
      const u = -1.25 + i * 0.14;
      f.box(u, y0 + 1.14, -0.36, 0.02, 0.02, 0.42, 0xb08a5a);
      for (const v of [-0.48, -0.36, -0.24]) f.box(u, y0 + 1.16, v, 0.05, 0.045, 0.06, i % 3 ? 0x8a4a22 : 0x6a3418);
    }
    puffs.add(...f.at(-0.7, y0 + 1.25, -0.36), { n: 14, rise: 2.2, size: 0.4, rate: 0.24, color: 0xffd0a0, gain: 0.08, spread: 0.5 });
    for (let i = 0; i < 4; i++) f.box(1.2 + i * 0.22, y0 + 1.0, -0.3, 0.16, 0.08, 0.16, 0xe8e0d0, "paint", true);
  }
  const takoyaki = stall(s, lan, sheen, -3.25, 14, -Math.PI / 2, {
    w: 4.4, stripes: [0x1f2a4e, 0xf4efe6], name: "たこ焼", sub: "大玉  ·  八個入", ink: "#1f2a4e", bg: "#f6e8c8", skirt: "#1f2a4e", price: "一舟 五百円", vendor: 0x8a3a2a,
  });
  {
    const { f, y0 } = takoyaki;
    f.box(-0.4, y0 + 1.02, -0.36, 1.3, 0.1, 0.42, 0x2a2a2a, "alloy");
    for (let r = 0; r < 3; r++) for (let c = 0; c < 7; c++) f.box(-0.95 + c * 0.18, y0 + 1.08, -0.5 + r * 0.14, 0.12, 0.08, 0.12, 0xd89a48, "paint", true);
    puffs.add(...f.at(-0.4, y0 + 1.15, -0.36), { n: 10, rise: 1.6, size: 0.32, rate: 0.3, color: 0xfff0d8, gain: 0.07, spread: 0.4 });
    for (let i = 0; i < 5; i++) f.box(0.8 + (i % 3) * 0.24, y0 + 1.0 + Math.floor(i / 3) * 0.05, -0.32, 0.2, 0.05, 0.13, 0xc8a878);
  }
  const ringo = stall(s, lan, sheen, 3.25, 14, Math.PI / 2, {
    w: 4.4, stripes: [0xe85a8a, 0xf8f0f0], name: "りんご飴", sub: "あんず飴  ·  綿あめ", ink: "#c8285a", bg: "#fff0f4", skirt: "#a81e4a", price: "一本 四百円", vendor: 0x2a4a6a,
  });
  {
    const { f, y0 } = ringo;
    for (let r = 0; r < 3; r++) {
      f.box(0, y0 + 1.0 + r * 0.12, -0.5 + r * 0.12, 2.6, 0.12, 0.14, 0x6a4a30);
      for (let c = 0; c < 9; c++) {
        const u = -1.12 + c * 0.28;
        f.box(u, y0 + 1.21 + r * 0.12, -0.5 + r * 0.12, 0.16, 0.15, 0.16, r === 1 && c % 3 === 0 ? 0xe8a030 : 0xa00a14, "lit", true);
        f.box(u, y0 + 1.36 + r * 0.12, -0.5 + r * 0.12, 0.012, 0.16, 0.012, 0xe8dcc0);
      }
    }
    for (let i = 0; i < 7; i++) f.box(-1.5 + i * 0.5, y0 + 1.85, -1.42, 0.36, 0.5, 0.12, pick([0xffb0d0, 0x9ad0ff, 0xfff08a, 0xc8a0ff], i));
  }
  const oden = stall(s, lan, sheen, 0, 18.65, 0, {
    w: 4.6, stripes: [0x2f6a4a, 0xf2ead8], name: "おでん・甘酒", sub: "あつあつ  ·  生姜入り甘酒", ink: "#2f5a3a", bg: "#f2ead8", skirt: "#2f5a3a", price: "盛合せ 六百円", vendor: 0x6a5a3a,
  });
  {
    const { f, y0 } = oden;
    f.box(-0.6, y0 + 1.06, -0.36, 1.4, 0.2, 0.44, 0xb8b8b4, "alloy");
    for (let c = 0; c < 4; c++) f.box(-1.1 + c * 0.34, y0 + 1.165, -0.36, 0.3, 0.02, 0.36, 0xc89048, "lit");
    puffs.add(...f.at(-0.6, y0 + 1.25, -0.36), { n: 12, rise: 1.9, size: 0.38, rate: 0.22, color: 0xfff4e0, gain: 0.08, spread: 0.45 });
    f.box(1.1, y0 + 1.12, -0.36, 0.36, 0.32, 0.36, 0x9a9a98, "alloy", true);
    puffs.add(...f.at(1.1, y0 + 1.32, -0.36), { n: 6, rise: 1.4, size: 0.25, rate: 0.3, color: 0xfff4e0, gain: 0.07 });
    for (let i = 0; i < 4; i++) f.box(1.5 + (i % 2) * 0.14, y0 + 1.0, -0.2 - Math.floor(i / 2) * 0.14, 0.09, 0.1, 0.09, 0xf4efe6, "paint", true);
  }
  for (const [x, z] of [[-5.5, 6], [5.5, 6], [-5.5, 22], [5.5, 22], [-13.6, 4], [13.6, 12], [-13.6, 20], [13.6, 28]] as const)
    sheen.add([x, 0.02, z], pick(LANTERNS, x + z), 5, 0.5, 0.35);
}

// West hero: 夜鳴きそば 月見屋, a timber noodle shop with diners at the
// counter, a yatai cart at the kerb and a lantern-lit eave.
function noodleShop(s: Square, lan: Lanterns, puffs: Puffs, sheen: Sheen) {
  const f = shopFrame(s, -1, 13),
    w = 11.2,
    D = 3.4,
    dark = 0x22160e,
    wood = 0x4a3020;
  for (const u of [-w / 2 + 0.1, w / 2 - 0.1]) f.box(u, 1.75, -D / 2, 0.2, 3.5, D, 0x3a2a20);
  f.box(0, 1.75, -D - 0.05, w, 3.5, 0.1, 0x5a3a24, "lit");
  f.box(0, 3.47, -D / 2, w, 0.1, D + 0.2, dark);
  f.box(0, 3.38, -1.6, 8, 0.04, 0.16, 0xfff0d0, "lit");
  f.box(0, 0.02, -D / 2, w - 0.4, 0.04, D, 0x4a423a);
  // Kitchen, pots, bowls and the menu tags on the back wall.
  f.box(0, 0.45, -3.05, w - 0.6, 0.9, 0.6, 0x9a9a98, "alloy");
  for (const u of [-3.2, -2.4, 2.6]) {
    f.box(u, 1.15, -3.05, 0.5, 0.48, 0.5, 0xb8b8b4, "alloy", true);
    puffs.add(...f.at(u, 1.45, -3.05), { n: 8, rise: 1.6, size: 0.3, rate: 0.3, color: 0xfff0d8, gain: 0.08 });
  }
  for (const y of [1.55, 1.95]) {
    f.box(0, y, -3.3, 7.5, 0.04, 0.24, 0x6a4a30);
    for (let i = 0; i < 18; i++) f.box(-3.6 + i * 0.42, y + 0.07, -3.3, 0.22, 0.1, 0.22, i % 3 ? 0xf2ece0 : 0xb8402a, "paint", true);
  }
  const menu = [["醤油そば", "七百円"], ["塩そば", "七百円"], ["味噌そば", "八百円"], ["ワンタン麺", "九百円"], ["焼豚麺", "千百円"], ["焼き餃子", "四百円"], ["瓶ビール", "六百円"], ["おにぎり", "二百円"]] as const;
  f.sign(0, 2.75, -3.388, 7.4, 1.2, (g, h) => {
    menu.forEach(([item, price], i) => {
      const x = 22 + i * 122;
      fill(g, "#f3e6c4", x, 6, 104, h - 12);
      inkDown(g, item, x + 52, 28, 20, 19, "#1a120c", { serif: true, weight: 700 });
      ink(g, price, x + 52, h - 20, 15, "#b8241c", { weight: 700, max: 96 });
    });
  }, 768);
  // Counter, stools, diners and two cooks.
  f.box(0, 0.52, -1.55, 8.4, 1.04, 0.5, 0x3a2418);
  f.box(0, 1.07, -1.5, 8.6, 0.06, 0.66, 0xd8b080);
  for (const u of [-3.5, -2.1, -0.7, 0.7, 2.1, 3.5]) {
    f.box(u, 0.62, -0.9, 0.36, 0.06, 0.36, 0xa8281e, "paint", true);
    f.box(u, 0.3, -0.9, 0.06, 0.6, 0.06, 0x8a8a88, "alloy", true);
  }
  [-2.1, 0.7, 3.5].forEach((u, i) => {
    const [x, z] = f.P(u, -0.9);
    person(s, x, 0.04, z, f.turn(0, -1), { shirt: pick(SHIRTS, i * 2), sit: 0.65, arms: "front", hair: pick([0x16110e, 0x3a2a1a, 0x5a5a5a], i) });
    f.box(u, 1.15, -1.45, 0.26, 0.1, 0.26, 0xf2ece0, "paint", true);
    puffs.add(...f.at(u, 1.22, -1.45), { n: 4, rise: 0.8, size: 0.16, rate: 0.35, color: 0xfff4e8, gain: 0.07 });
  });
  for (const [u, v, back] of [[0.6, -2.35, false], [-2.8, -2.6, true]] as const) {
    const [x, z] = f.P(u, v);
    person(s, x, 0.04, z, f.turn(0, back ? -1 : 1), { shirt: 0xf0f0ec, pants: 0x2a2a2a, arms: "front", hat: 0xf4f4f0 });
  }
  // Front: posts, kick panels, glass, a lit lattice transom, noren and eave.
  for (const u of [-w / 2 + 0.08, -1.95, 1.95, w / 2 - 0.08]) f.box(u, 1.75, -0.04, 0.16, 3.5, 0.14, dark);
  for (const side of [-1, 1]) {
    const u = side * 3.75;
    f.box(u, 0.3, -0.04, 3.6, 0.6, 0.1, wood);
    f.box(u, 1.7, -0.02, 3.6, 2.2, 0.03, 0xb8c8c4, "glass");
    f.box(u, 1.7, 0.0, 0.04, 2.2, 0.05, dark);
  }
  f.box(0, 1.3, -0.02, 3.7, 2.5, 0.03, 0xb8c8c4, "glass");
  f.box(0, 1.3, 0.0, 0.05, 2.5, 0.05, dark);
  f.box(0, 0.9, 0.0, 3.7, 0.05, 0.05, dark);
  f.box(0, 2.58, -0.02, 3.8, 0.08, 0.08, dark);
  f.box(0, 2.78, -0.03, w - 0.2, 0.06, 0.1, dark);
  f.box(0, 3.05, -0.06, w - 0.3, 0.55, 0.04, 0xffd8a0, "lit");
  for (let u = -w / 2 + 0.3; u < w / 2 - 0.2; u += 0.14) f.box(u, 3.05, -0.025, 0.025, 0.55, 0.03, dark);
  f.box(0, 2.66, 0.1, 3.9, 0.04, 0.04, 0xc8a46a);
  for (const u of [-1.95, 1.95]) f.box(u, 2.66, 0.04, 0.04, 0.04, 0.14, dark);
  f.sign(0, 2.28, 0.1, 3.7, 0.72, (g, h) => {
    Array.from("夜鳴きそば").forEach((c, i) => {
      const x0 = i * 200 + 6;
      fill(g, "#1f2a4a", x0, 0, 188, h);
      fill(g, "#2a3a64", x0, 0, 188, 16);
      ink(g, c, x0 + 94, h * 0.56, 118, "#f4efe4", { serif: true, weight: 900 });
    });
  }, 512);
  f.box(0, 3.66, 0.55, w + 0.6, 0.08, 1.3, 0x2c2a28, "paint", false, 0.2);
  for (let u = -w / 2; u <= w / 2; u += 0.6) f.box(u, 3.56, 0.5, 0.06, 0.08, 1.2, wood, "paint", false, 0.2);
  storeys(f, w, 3.52, 8.4, 0x3a2c22, { trim: 0x6a5040, bay: 2.2, lit: -0.2, seed: 3, first: 2.6, lattice: true });
  for (let k = 0; k < 4; k++) f.box(0, 8.5 + k * 0.26, -4.5, w + 0.5, 0.26, 9.8 - k * 2.3, 0x3a3634);
  f.box(0, 4.6, 0.05, 6.4, 0.84, 0.1, 0x1e140c);
  f.sign(0, 4.6, 0.106, 6.2, 0.74, (g, h) => {
    fill(g, "#24170e", 0, 0, 1000, h);
    for (let y = 8; y < h; y += 9) fill(g, "rgba(255,220,160,.04)", 0, y, 1000, 2);
    disc(g, 110, h / 2, 44, "#f4e2a8");
    disc(g, 126, h / 2 - 10, 40, "#24170e");
    ink(g, "月見屋", 450, h * 0.5, 78, "#e8c26a", { serif: true, weight: 900, glow: "#ff9a30", blur: 8 });
    ink(g, "夜鳴きそば・中華そば", 830, h * 0.34, 22, "#f4e6c8");
    ink(g, "創業 昭和三十八年", 830, h * 0.7, 18, "#c8a060");
  }, 768);
  // Blade sign toward both ends of the street.
  f.box(-5.05, 5.6, 0.9, 0.16, 2.8, 0.66, 0xfff6e8, "lit");
  for (const y of [4.17, 7.03]) f.box(-5.05, y, 0.9, 0.2, 0.08, 0.72, dark);
  for (const y of [4.6, 6.6]) f.box(-5.05, y, 0.3, 0.06, 0.06, 0.6, dark);
  blade(f, -5.05, 5.6, 0.9, 0.16, 0.62, 2.7, (g, h) => {
    fill(g, "#fff8ec", 0, 0, 1000, h);
    g.strokeStyle = "#b8241c";
    g.lineWidth = 40;
    g.strokeRect(30, 30, 940, h - 60);
    inkDown(g, "夜鳴きそば", 500, 700, 680, 560, "#b8241c", { serif: true, weight: 900 });
    inkDown(g, "月見屋", 500, 3720, 210, 190, "#1a120c", { serif: true });
  });
  for (const u of [-2.6, 2.6]) lan.add(f.at(u, 3.52, 1.05), 0.66, 0xd8301e, 4 + u);
  f.glow(0, 3.0, 1.05, 6.4, 1.1, 0xff6a3a, 0.28);
  f.glow(0, 1.7, 0.3, 8, 2.8, 0xffc890, 0.2);
  f.pool(0, 1.6, 1.2, -3.6);
  sheen.add(f.at(0, 0.02, 0.6), 0xffb070, 6, 1.2, 0.5);
  for (const u of [-2.6, 2.6]) sheen.add(f.at(u, 0.02, 1.3), 0xff5030, 4, 0.5, 0.6);
  // Kitchen vent breathing steam above the eave.
  f.box(5.2, 4.0, 0.1, 0.4, 0.3, 0.2, 0x8a8a88, "alloy");
  puffs.add(...f.at(5.2, 4.1, 0.3), { n: 8, rise: 2.4, size: 0.45, rate: 0.18, color: 0xffe8d0, gain: 0.06, drift: [0.3, 0] });
  // The yatai cart at the kerb with its own lantern, pot and bench.
  const cu = 3.9,
    cv = 1.55;
  f.box(cu, 0.72, cv, 2.0, 0.56, 0.9, 0x6a3a22);
  f.box(cu, 1.03, cv, 2.1, 0.05, 1.0, 0xc8a070);
  for (const v of [cv - 0.5, cv + 0.5]) f.box(cu - 0.55, 0.42, v, 0.84, 0.06, 0.84, 0x2a1a10, "paint", true, Math.PI / 2);
  f.box(cu + 0.85, 0.22, cv, 0.08, 0.44, 0.7, 0x4a2a18);
  for (const e of [-0.95, 0.95]) for (const g of [-0.4, 0.4]) f.box(cu + e, 1.58, cv + g, 0.06, 1.04, 0.06, wood);
  f.box(cu, 2.16, cv, 2.4, 0.08, 1.3, 0x2c2a28, "paint", false, 0.12);
  f.sign(cu, 1.98, cv + 0.62, 2.2, 0.24, (g, h) => {
    fill(g, "#b8241c", 0, 0, 1000, h);
    ink(g, "夜鳴きそば  ·  月見屋", 500, h / 2, h * 0.62, "#fff1dc", { serif: true, max: 940 });
  }, 384);
  f.box(cu + 0.45, 1.27, cv - 0.1, 0.5, 0.42, 0.5, 0xb8b8b4, "alloy", true);
  f.box(cu + 0.45, 1.5, cv - 0.1, 0.52, 0.04, 0.52, 0x8a8a88, "alloy", true);
  puffs.add(...f.at(cu + 0.45, 1.56, cv - 0.1), { n: 10, rise: 1.9, size: 0.35, rate: 0.26, color: 0xfff0dc, gain: 0.09 });
  for (let i = 0; i < 4; i++) f.box(cu - 0.5, 1.09 + i * 0.07, cv - 0.15, 0.24, 0.06, 0.24, 0xf2ece0, "paint", true);
  f.box(cu - 1.02, 1.55, cv + 0.3, 0.04, 0.22, 0.04, 0xc8a050, "alloy");
  lan.add(f.at(cu - 0.75, 2.06, cv + 0.45), 0.42, 0xe8402a, 6);
  f.glow(cu - 0.75, 1.75, cv + 0.45, 0.9, 0.9, 0xff6a3a, 0.35);
  f.box(cu, 0.42, cv + 0.75, 1.6, 0.06, 0.3, 0xa8281e);
  for (const e of [-0.7, 0.7]) f.box(cu + e, 0.2, cv + 0.75, 0.06, 0.4, 0.24, wood);
  {
    const [x, z] = f.P(cu - 0.3, cv + 0.78);
    person(s, x, 0, z, f.turn(0, -1), { shirt: 0x5a6a3a, sit: 0.45, arms: "front" });
  }
  f.pool(cu, 1.9, cv + 0.6, -2.2);
  // Standing menu board by the door.
  f.box(-2.7, 0.62, 1.3, 0.6, 1.0, 0.05, 0x1a1a1a);
  for (const e of [-0.25, 0.25]) f.box(-2.7 + e, 0.06, 1.3, 0.06, 0.12, 0.3, 0x1a1a1a);
  f.sign(-2.7, 0.66, 1.33, 0.54, 0.86, (g, h) => {
    fill(g, "#1c2420", 0, 0, 1000, h);
    ink(g, "本日のおすすめ", 500, 150, 92, "#f4efe4");
    ink(g, "鶏白湯そば", 500, 420, 150, "#ffd87a", { serif: true });
    ink(g, "八百五十円", 500, 640, 110, "#f4efe4");
    ink(g, "深夜二時まで", 500, h - 200, 90, "#ff9a8a");
  }, 256);
}

// Upper floors for the hero shops: windows (lit or curtained), sills, air
// conditioners and a cornice over the shopfront.
function storeys(f: Frame, w: number, y0: number, top: number, color: number, o: { trim: number; bay: number; lit: number; seed: number; first: number; lattice?: boolean }) {
  f.box(0, (y0 + top) / 2, -4.5, w, top - y0, 9, color);
  const n = Math.max(1, Math.floor((w - 0.8) / o.bay));
  for (let fl = 0; y0 + o.first + fl * 3 + 0.9 < top; fl++) {
    const y = y0 + o.first + fl * 3;
    for (let i = 0; i < n; i++) {
      const u = (i - (n - 1) / 2) * o.bay,
        lit = Math.sin(i * 12.9 + fl * 7.3 + o.seed) > o.lit;
      f.box(u, y, 0.03, 1.08, 1.5, 0.06, 0x2a2420);
      f.box(u, y, 0.065, 0.94, 1.36, 0.02, lit ? 0xffc27a : 0x34404c, lit ? "lit" : "glass");
      if (o.lattice) for (let k = -3; k <= 3; k++) f.box(u + k * 0.13, y, 0.085, 0.02, 1.36, 0.02, 0x2a1c12);
      f.box(u, y - 0.8, 0.08, 1.2, 0.06, 0.16, o.trim);
      if ((i + fl + o.seed) % 4 === 1) f.box(u + 0.85, y - 0.35, 0.25, 0.62, 0.5, 0.3, 0xb8b4aa, "alloy");
    }
  }
  f.box(0, top - 0.15, 0.1, w + 0.2, 0.3, 0.2, o.trim);
}

// East hero: 金魚 みなも屋, an open-fronted goldfish shop with walls of lit
// tanks, bowls on red steps, a scooping tub at the kerb and fish lanterns.
function goldfishShop(s: Square, lan: Lanterns, puffs: Puffs, sheen: Sheen, tanks: Tank[]) {
  const f = shopFrame(s, 1, 13),
    w = 11.2,
    D = 3.6;
  // Along this side u runs with +z and v with -x.
  const half = (hu: number, hy: number, hv: number): V3 => [hv, hy, hu];
  for (const u of [-w / 2 + 0.1, w / 2 - 0.1]) f.box(u, 1.75, -D / 2, 0.2, 3.5, D, 0x4a5058);
  f.box(0, 1.65, -D - 0.05, w, 3.3, 0.1, 0x16303a);
  f.box(0, 3.35, -D / 2, w, 0.1, D, 0x2a3034);
  f.box(0, 0.02, -D / 2, w - 0.4, 0.04, D, 0x3a4446);
  for (const u of [-3, 0, 3]) f.box(u, 3.27, -1.8, 0.08, 0.04, 2.6, 0xe8fff8, "lit");
  const aquas = [0x1fa8c0, 0x2a8ad0, 0x22b8a8];
  for (let r = 0; r < 3; r++)
    for (let c = 0; c < 5; c++) {
      const u = (c - 2) * 1.75,
        y = 0.62 + r * 0.78,
        v = -3.2;
      f.box(u, y, -3.53, 1.6, 0.58, 0.04, pick(aquas, r + c), "lit");
      f.box(u, y - 0.25, v, 1.6, 0.08, 0.6, 0xd0c4a0);
      f.box(u, y - 0.33, v, 1.72, 0.04, 0.7, 0x8a9498, "alloy");
      f.box(u, y, v, 1.66, 0.62, 0.64, 0xa8f0ff, "glass");
      for (const e of [-0.5, 0.45]) s.leaf(...f.at(u + e, y - 0.1, v - 0.15), 0.07, 0.18, 0.07, 0x3a8a4a);
      tanks.push({ c: f.at(u, y + 0.02, v), half: half(0.7, 0.18, 0.22), n: 3, size: 0.13 });
      puffs.add(...f.at(u + 0.55, y - 0.2, v), { n: 3, rise: 0.42, size: 0.025, rate: 0.6, color: 0xe8ffff, gain: 0.5, spread: 0.03 });
    }
  // Red-clothed steps of goldfish bowls.
  for (const [k, top, v] of [[0, 0.5, -0.75], [1, 1.0, -1.25]] as const) {
    f.box(0, top / 2, v, 6.4, top, 0.5, 0x8a2a24);
    for (let i = 0; i < 5; i++) {
      const u = -2.4 + i * 1.2 + k * 0.6 - 0.3;
      f.box(u, top + 0.1, v, 0.32, 0.16, 0.32, 0x38c8e0, "lit", true);
      f.box(u, top + 0.15, v, 0.4, 0.3, 0.4, 0xbff4ff, "glass", true);
      tanks.push({ c: f.at(u, top + 0.21, v), half: [0.09, 0.02, 0.09], n: 1, size: 0.08 });
    }
  }
  // The scooping tub on the pavement, a child with a paper scoop, a parent.
  const tv = 1.45,
    tl = 4.8,
    tw = 1.1,
    blue = 0x2a64c0;
  for (const e of [-1, 1]) f.box(0, 0.19, tv + e * (tw / 2 - 0.02), tl, 0.38, 0.04, blue);
  for (const e of [-1, 1]) f.box(e * (tl / 2 - 0.02), 0.19, tv, 0.04, 0.38, tw, blue);
  f.box(0, 0.05, tv, tl - 0.08, 0.04, tw - 0.08, 0x4ad0e8, "lit");
  f.box(0, 0.32, tv, tl - 0.1, 0.012, tw - 0.1, 0x9fe8ff, "glass");
  f.box(0, 0.385, tv, tl + 0.04, 0.03, tw + 0.04, 0x3a7ae0);
  tanks.push({ c: f.at(0, 0.18, tv), half: half(2.1, 0.05, 0.4), n: 12, size: 0.11 });
  f.box(0.8, 0.12, tv + 0.85, 0.3, 0.24, 0.3, 0xe8c040, "paint", true);
  {
    const [x, z] = f.P(0.8, tv + 0.85);
    person(s, x, 0, z, f.turn(0, -1), { shirt: 0xff8ab0, sit: 0.25, arms: "front", scale: 0.7, pants: 0x2a4a8a });
    f.box(0.8, 0.36, tv + 0.42, 0.12, 0.01, 0.12, 0xf4f4f4, "paint", true);
    const [px, pz] = f.P(2.3, tv + 0.85);
    person(s, px, 0, pz, f.turn(-0.5, -1), { shirt: 0x3a5a7a, arms: "down" });
  }
  f.box(-2.7, 0.6, tv + 0.4, 0.04, 1.2, 0.04, 0x5e3d26);
  f.box(-2.7, 1.25, tv + 0.4, 0.66, 0.42, 0.03, 0xf4efe4);
  f.sign(-2.7, 1.25, tv + 0.422, 0.62, 0.38, (g, h) => {
    fill(g, "#f4efe4", 0, 0, 1000, h);
    ink(g, "金魚すくい", 500, h * 0.3, 170, "#c8241e", { serif: true, weight: 900 });
    ink(g, "一回 三百円", 500, h * 0.66, 110, "#1a1a1a");
    goldfishArt(g, 860, h * 0.82, 1.6, false);
    goldfishArt(g, 140, h * 0.82, 1.3, true);
  }, 256);
  // Shutter box, eave, fish lanterns and wind chimes, the board, upper floors.
  f.box(0, 3.4, -0.08, w, 0.26, 0.32, 0x8a9094, "alloy");
  f.box(0, 3.62, 0.55, w + 0.6, 0.08, 1.3, 0x3a3c3e, "paint", false, 0.18);
  for (let i = 0; i < 5; i++) lan.add(f.at(-3.6 + i * 1.8, 3.5, 1.0), 0.5, i % 2 ? 0xff6a2a : 0xe83a24);
  for (let i = 0; i < 4; i++) lan.add(f.at(-2.7 + i * 1.8, 3.55, 0.7), 0.16, 0x7ad8ff);
  storeys(f, w, 3.53, 9.6, 0x5e6a66, { trim: 0xd8d0c0, bay: 1.9, lit: 0.25, seed: 7, first: 2.7 });
  f.box(0, 4.62, 0.05, 7.2, 0.95, 0.1, 0x1e3a4a);
  f.sign(0, 4.62, 0.106, 7.0, 0.85, (g, h) => {
    fill(g, "#f2ead6", 0, 0, 1000, h);
    g.strokeStyle = "#2a4a8a";
    g.lineWidth = 3;
    for (let k = 0; k < 3; k++) {
      g.beginPath();
      for (let x = 0; x <= 1000; x += 20) g.lineTo(x, h - 14 - k * 9 + 4 * Math.sin(x * 0.05 + k));
      g.stroke();
    }
    ink(g, "金魚", 250, h * 0.45, 82, "#c8241e", { serif: true, weight: 900 });
    ink(g, "みなも屋", 600, h * 0.42, 60, "#1a1a1a", { serif: true });
    ink(g, "金魚・金魚鉢・水草  ·  KINGYO MINAMO-YA", 600, h * 0.78, 15, "#2a4a8a");
    goldfishArt(g, 880, h * 0.42, 1.1, false);
    goldfishArt(g, 60, h * 0.5, 0.8, true, "#ff7a2a");
  }, 1024);
  f.glow(0, 1.4, -2.6, 9, 3, 0x40d8e8, 0.18);
  f.glow(0, 3.0, 1.0, 8, 1.0, 0xff7040, 0.2);
  f.pool(0, 2, 1.2, 3.2);
  sheen.add(f.at(0, 0.02, 0.4), 0x40d8e8, 6, 1.6, 0.55);
  for (const u of [-1.8, 1.8]) sheen.add(f.at(u, 0.02, 1.2), 0xff6030, 4, 0.5, 0.5);
}

// West corner: 酒処 ほたる, an izakaya behind lit shoji and a rope curtain.
function izakaya(s: Square, lan: Lanterns, sheen: Sheen) {
  massing(s, -1, -1.6, 7.4, 8.2, 0x2e2a28, { trim: 0x4a3a2a, bay: 1.5, lit: 0.3, pitch: 1.6 });
  const f = shopFrame(s, -1, 2.9);
  f.box(0, 1.35, -0.02, 6.4, 2.3, 0.06, 0xf4cc8a, "lit");
  for (let u = -3.1; u <= 3.11; u += 0.32) f.box(u, 1.35, 0.02, 0.03, 2.3, 0.03, SOOT);
  for (let y = 0.4; y <= 2.41; y += 0.4) f.box(0, y, 0.02, 6.4, 0.03, 0.03, SOOT);
  f.box(2.2, 2.42, 0.12, 1.25, 0.04, 0.04, SOOT);
  for (let k = 0; k < 19; k++) f.box(1.66 + k * 0.06, 1.95, 0.12, 0.025, 0.9, 0.025, 0x6a5a3a);
  f.box(0, 2.85, 0.5, 9.2, 0.07, 1.1, 0x2c2a28, "paint", false, 0.22);
  f.box(0, 3.24, 0.05, 4.4, 0.5, 0.08, SOOT);
  f.sign(0, 3.24, 0.095, 4.2, 0.44, (g, h) => {
    fill(g, "#1a120c", 0, 0, 1000, h);
    for (let i = 0; i < 14; i++) disc(g, 40 + ((i * 137) % 920), 12 + ((i * 53) % (h - 24)), 3, "#d8ff8a");
    ink(g, "酒処 ほたる", 500, h * 0.52, h * 0.64, "#f4e6c8", { serif: true, glow: "#c8ff60", blur: 6 });
  }, 512);
  lan.add(f.at(3.05, 2.73, 0.85), 0.62, 0xd8301e, 9);
  for (const [y, c] of [[0.16, 0xe8b020], [0.48, 0xc8282a], [0.8, 0xe8b020]] as const) f.box(-3.3, y, 0.5, 0.45, 0.32, 0.35, c);
  f.box(-2.4, 0.45, 0.5, 0.5, 0.9, 0.12, 0xfff0e0, "lit");
  f.sign(-2.4, 0.5, 0.565, 0.46, 0.8, (g, h) => {
    fill(g, "#fff4e4", 0, 0, 1000, h);
    inkDown(g, "生ビール", 500, 260, 340, 300, "#c8241e", { serif: true, weight: 900 });
  }, 96);
  f.pool(0, 2.0, 1.0, -2.4);
  sheen.add(f.at(0, 0.02, 0.4), 0xffb060, 4, 1.4, 0.45);
}

// West end: the bathhouse 松の湯 with a curved porch, noren and a tall chimney.
function sento(s: Square, puffs: Puffs) {
  massing(s, -1, 18.6, 32.4, 7.2, 0x6a5848, { trim: 0xd8c8a8, bay: 1.8, lit: 0.5, pitch: 2.4 });
  const f = shopFrame(s, -1, 25.5),
    timber = 0x4a3020;
  for (const u of [-1.35, 1.35]) f.box(u, 1.5, 1.15, 0.16, 3.0, 0.16, timber);
  f.box(0, 3.05, 0.6, 3.0, 0.14, 1.5, timber);
  for (let k = 0; k < 7; k++) {
    const t = (k - 3) / 3;
    f.box(t * 1.4, 3.24 + 0.3 * (1 - t * t), 1.35, 0.48, 0.1, 0.16, 0x2c2a28);
  }
  f.box(0, 3.42, 0.6, 3.2, 0.1, 1.7, 0x2e2e30, "paint", false, 0.15);
  f.box(0, 1.4, -0.01, 2.6, 2.6, 0.04, 0xffd8a0, "lit");
  f.box(0, 2.95, 1.1, 2.7, 0.04, 0.04, 0xc8a46a);
  f.sign(0, 2.5, 1.1, 2.4, 0.9, (g, h) => {
    for (let i = 0; i < 3; i++) fill(g, "#26345e", i * 336 + 4, 0, 324, h);
    ink(g, "ゆ", 500, h * 0.52, h * 0.8, "#f4efe4", { serif: true, weight: 900 });
    ink(g, "松の湯", 840, h * 0.78, h * 0.2, "#f4efe4", { serif: true });
  }, 384);
  f.box(0, 4.05, 0.05, 6, 0.7, 0.1, 0x2a1a10);
  f.sign(0, 4.05, 0.106, 5.8, 0.62, (g, h) => {
    fill(g, "#2a1a10", 0, 0, 1000, h);
    g.strokeStyle = "#3a6a3a";
    g.lineWidth = 6;
    for (let i = 0; i < 5; i++) {
      g.beginPath();
      g.moveTo(60 + i * 10, h - 10);
      g.quadraticCurveTo(80, h * 0.4, 120 + i * 14, 14 + i * 8);
      g.stroke();
    }
    ink(g, "銭湯  松の湯", 480, h * 0.46, 62, "#f2dca0", { serif: true, weight: 900 });
    ink(g, "営業 午後三時〜深夜一時  ·  サウナ・露天", 480, h * 0.84, 17, "#d8c8a8");
  }, 768);
  const cx = -24,
    cz = 29.5;
  s.kit.box(cx, 12, cz, 1.5, 24, 1.5, 0x7a4a3a);
  for (const y of [8, 16, 23.6]) s.kit.box(cx, y, cz, 1.62, 0.3, 1.62, 0x5a3a2a);
  s.kit.box(cx + 0.755, 15, cz, 0.02, 6.4, 1.1, 0xf4efe4, "lit");
  s.sign(cx + 0.77, 15, cz, 1.0, 6.2, Math.PI / 2, (g, h) => {
    fill(g, "#f4efe4", 0, 0, 1000, h);
    inkDown(g, "松の湯", 500, 1300, 2000, 760, "#1a1410", { serif: true, weight: 900 });
  }, 128);
  puffs.add(cx, 24.3, cz, { n: 10, rise: 6, size: 1.4, rate: 0.06, color: 0x9aa0b0, gain: 0.035, spread: 0.3, drift: [2.5, 1] });
}

// East corner: 甘味処 白玉や with a shaved-ice flag and a sample case.
function kanmi(s: Square, lan: Lanterns) {
  massing(s, 1, -1.6, 7.4, 7.4, 0x8a7a64, { trim: 0x3a2a20, bay: 1.5, lit: 0.35, pitch: 1.6 });
  const f = shopFrame(s, 1, 2.9);
  f.box(0, 1.3, -0.02, 6.6, 2.2, 0.06, 0xfff0d8, "lit");
  for (let u = -3.2; u <= 3.21; u += 0.4) f.box(u, 1.3, 0.02, 0.03, 2.2, 0.03, 0x3a2418);
  for (let y = 0.3; y <= 2.31; y += 0.5) f.box(0, y, 0.02, 6.6, 0.03, 0.03, 0x3a2418);
  f.box(0, 2.8, 0.5, 9.2, 0.07, 1.1, 0x2c2a28, "paint", false, 0.22);
  f.box(0, 3.2, 0.05, 4.6, 0.5, 0.08, 0x3a2418);
  f.sign(0, 3.2, 0.095, 4.4, 0.44, (g, h) => {
    fill(g, "#f4ecdc", 0, 0, 1000, h);
    ink(g, "甘味処 白玉や", 420, h * 0.52, h * 0.62, "#3a2418", { serif: true, weight: 900 });
    ink(g, "あんみつ・ぜんざい・かき氷", 850, h * 0.52, h * 0.2, "#8a3a2a");
  }, 512);
  f.box(-3.6, 1.1, 0.6, 0.04, 2.2, 0.04, 0xb8b8b8, "alloy");
  f.box(-3.3, 2.15, 0.6, 0.64, 0.03, 0.03, 0xb8b8b8, "alloy");
  const flag: Draw = (g, h) => {
    fill(g, "#fbfaf6", 0, 0, 1000, h);
    g.strokeStyle = "#2a6ad0";
    g.lineWidth = 26;
    for (let k = 0; k < 3; k++) {
      g.beginPath();
      for (let x = 0; x <= 1000; x += 40) g.lineTo(x, h - 120 - k * 60 + 26 * Math.sin(x * 0.012 + k * 2));
      g.stroke();
    }
    ink(g, "氷", 500, h * 0.42, 640, "#d8201e", { serif: true, weight: 900 });
  };
  f.sign(-3.3, 1.8, 0.615, 0.56, 0.64, flag, 128);
  f.sign(-3.3, 1.8, 0.585, 0.56, 0.64, flag, 128, Math.PI);
  f.box(-2.2, 0.75, 0.25, 1.4, 0.6, 0.4, 0xfff8e8, "lit");
  f.box(-2.2, 1.06, 0.25, 1.44, 0.02, 0.44, 0x9a8a70);
  [0xd83a4a, 0x8ac84a, 0xf4f0e8, 0xe8c05a].forEach((c, i) => f.box(-2.7 + i * 0.33, 1.15, 0.25, 0.2, 0.16, 0.2, c, "paint", true));
  lan.add(f.at(-1.0, 2.7, 0.8), 0.5, 0xfff0d0, 2);
  f.pool(0, 2, 1.0, -2.2);
}

// East end: 射的 ドン, a shooting-gallery booth with prize steps and bulbs.
function shateki(s: Square, sheen: Sheen) {
  massing(s, 1, 18.6, 32.4, 8.6, 0x4a4250, { trim: 0xc8c0b0, bay: 1.7, lit: 0.45 });
  const f = shopFrame(s, 1, 25.5),
    u0 = -1.6,
    bw = 6.0;
  const prizes = [0xff5a5a, 0x5ab8ff, 0xffd84a, 0x8ae85a, 0xff8ad8, 0xf4f0e8, 0xa07aff];
  for (let k = 0; k < 3; k++) {
    const top = (k + 1) * 0.45,
      v = 0.75 - k * 0.22;
    f.box(u0, top / 2, v, bw - 0.3, top, 0.22, 0x9a1e22);
    for (let i = 0; i < 9; i++) {
      const hh = 0.14 + 0.08 * ((i + k) % 3);
      f.box(u0 - 2.5 + i * 0.62, top + hh / 2, v, 0.22 + 0.06 * (i % 2), hh, 0.14, pick(prizes, i * 3 + k));
    }
  }
  f.box(u0, 0.5, 1.25, bw, 1.0, 0.3, 0x6a4a30);
  f.box(u0, 1.02, 1.25, bw + 0.1, 0.05, 0.42, 0xd8b080);
  for (const e of [-1.6, 0, 1.6]) f.box(u0 + e, 1.08, 1.25, 0.06, 0.06, 0.7, 0x3a2a1a);
  for (const e of [-bw / 2, bw / 2]) f.box(u0 + e, 1.4, 1.35, 0.08, 2.8, 0.08, 0x6a4a30);
  const n = 13;
  for (let i = 0; i < n; i++) {
    const u = u0 - bw / 2 + ((i + 0.5) * bw) / n;
    f.box(u, 2.95, 0.78, bw / n, 0.035, 1.6, i % 2 ? 0xf4efe6 : 0xc8241e, "paint", false, 0.2);
  }
  f.sign(u0, 2.64, 1.57, bw - 0.1, 0.3, (g, h) => {
    for (let x = 0; x < 1000; x += 80) fill(g, x % 160 ? "#f4efe6" : "#c8241e", x, 0, 80, h);
    ink(g, "射的  ·  一回五発  三百円", 500, h / 2, h * 0.6, "#1a1a1a", { weight: 900, stroke: "#fff4e0", line: 6 });
  }, 512);
  for (let i = 0; i < 11; i++) f.box(u0 - 2.7 + i * 0.54, 2.74, 1.3, 0.1, 0.1, 0.1, 0xfff0b0, "lit", true);
  f.box(u0, 4.0, 0.33, 5, 0.7, 0.1, 0x1a1a2a);
  for (const e of [-2, 2]) f.box(u0 + e, 4.0, 0.15, 0.06, 0.06, 0.3, 0x1a1a2a);
  f.sign(u0, 4.0, 0.386, 4.8, 0.62, (g, h) => {
    fill(g, "#1a1a2a", 0, 0, 1000, h);
    for (const [r, c] of [[52, "#f4efe6"], [38, "#c8241e"], [24, "#f4efe6"], [10, "#c8241e"]] as const) disc(g, 90, h / 2, r, c);
    ink(g, "射的", 400, h * 0.5, 88, "#ffd84a", { serif: true, weight: 900, glow: "#ff6a1a", blur: 10 });
    ink(g, "SHATEKI · ドン", 770, h * 0.5, 34, "#f4efe6");
  }, 512);
  for (const [u, arms] of [[u0 - 1.2, "front"], [u0 + 0.6, "down"]] as const) {
    const [x, z] = f.P(u, 2.05);
    person(s, x, 0, z, f.turn(0, -1), { shirt: u < u0 ? 0x3a5a7a : 0xd8c8a8, arms });
  }
  f.glow(u0, 2.2, 1.1, 6, 1.6, 0xffd080, 0.25);
  f.pool(u0, 2.6, 1.6, -2.6);
  sheen.add(f.at(u0, 0.02, 1.8), 0xffc060, 5, 1.2, 0.45);
}

function gardenLamp(s: Square, x: number, z: number, y: number, h: number) {
  const b = s.kit;
  b.box(x, y + 0.12, z, 0.32, 0.24, 0.32, 0x1e1c1a, "alloy");
  b.rod(x, y + h / 2, z, 0.05, h, 0x1e1c1a);
  b.box(x, y + h + 0.2, z, 0.32, 0.4, 0.32, 0xffd8a0, "lit");
  b.box(x, y + h + 0.44, z, 0.48, 0.07, 0.48, 0x1e1c1a, "alloy");
  b.box(x, y + h + 0.55, z, 0.2, 0.14, 0.2, 0x1e1c1a, "alloy");
  b.glow(x, y + h + 0.2, z, 1.8, 1.8, 0xffc070, 0.3);
  s.pool(x, y + h + 0.2, z, -3.2);
}
function toro(s: Square, x: number, z: number) {
  const b = s.kit,
    y = LOW,
    stone = 0x6a6660;
  b.box(x, y + 0.15, z, 0.7, 0.3, 0.7, stone);
  b.box(x, y + 0.75, z, 0.24, 0.9, 0.24, stone, "paint", 0, 0, true);
  b.box(x, y + 1.25, z, 0.55, 0.1, 0.55, stone);
  b.box(x, y + 1.52, z, 0.42, 0.44, 0.42, stone);
  b.box(x, y + 1.52, z, 0.44, 0.24, 0.3, 0xffc070, "lit");
  b.box(x, y + 1.52, z, 0.3, 0.24, 0.44, 0xffc070, "lit");
  for (let k = 0; k < 3; k++) b.box(x, y + 1.8 + k * 0.1, z, 0.85 - k * 0.28, 0.1, 0.85 - k * 0.28, 0x5a5650);
  b.box(x, y + 2.12, z, 0.12, 0.16, 0.12, 0x5a5650, "paint", 0, 0, true);
  s.pool(x, y + 1.5, z, -1.4);
}

const DONORS = ["西五町会", "松の湯", "月見屋", "みなも屋", "白玉や", "ほたる", "射的ドン", "坂下商店", "青年部", "子ども会", "木村", "高橋", "佐藤酒店", "中村", "西新宿", "鈴木"];
const kento =
  (offset: number, n: number): Draw =>
  (g, h) => {
    const cell = 1000 / n,
      inner = cell * 0.833;
    for (let i = 0; i < n; i++) {
      const x0 = i * cell + (cell - inner) / 2,
        name = pick(DONORS, i * 3 + offset * 5);
      fill(g, "#fff3dc", x0, 0, inner, h);
      fill(g, "#b8241c", x0, 0, inner, h * 0.13);
      fill(g, "#b8241c", x0, h * 0.87, inner, h * 0.13);
      const size = Math.min(inner * 0.7, (h * 0.68) / Array.from(name).length);
      inkDown(g, name, x0 + inner / 2, h * 0.2 + size / 2, size, size, "#1a1410", { serif: true, weight: 700 });
    }
  };
const gatePlate =
  (title: string, en: string): Draw =>
  (g, h) => {
    fill(g, "#2e2216", 0, 0, 1000, h);
    g.strokeStyle = "#c8a050";
    g.lineWidth = 30;
    g.strokeRect(40, 40, 920, h - 80);
    inkDown(g, title, 500, 700, 760, 600, "#f2d690", { serif: true, weight: 900 });
    en.split(" ").forEach((word, i) => ink(g, word, 500, h - 760 + i * 200, 150, "#d8c08a", { max: 820 }));
  };

// 光の滝: the square ends at a low kerb with iron rails between two votive
// lantern racks. Below, the avenue, then a garden whose stepped cascade falls
// in lit sheets into a basin, backed by the high-rise district.
function e29Vista(s: Square, puffs: Puffs) {
  const b = s.kit,
    y0 = LOW,
    kerb = 0x5a544c;
  b.box(0, 0.2, 32.2, 28.4, 0.4, 0.4, kerb);
  b.box(0, 0.42, 32.2, 28.5, 0.04, 0.46, 0x8a8178);
  for (let x = -5; x <= 5.01; x += 1.25) b.box(x, 0.76, 32.2, 0.06, 0.64, 0.06, 0x1e1c1a, "alloy");
  for (const y of [0.74, 1.06]) b.box(0, y, 32.2, 10.1, 0.035, 0.04, 0x1e1c1a, "alloy");
  for (const side of [-1, 1]) {
    const cx = side * 9.55,
      w = 8.3,
      n = Math.floor(w / 0.36);
    for (const e of [-w / 2, 0, w / 2]) b.box(cx + e, 1.42, 32.2, 0.14, 1.96, 0.14, 0x3a2416);
    b.box(cx, 2.44, 32.2, w + 0.4, 0.12, 0.2, SOOT);
    b.box(cx, 2.54, 32.2, w + 0.7, 0.06, 0.44, 0x2e2a28);
    for (const [r, y] of [[0, 1.95], [1, 1.32]] as const) {
      b.box(cx, y + 0.28, 32.2, w, 0.03, 0.05, SOOT);
      for (let i = 0; i < n; i++) b.box(cx + (i - (n - 1) / 2) * 0.36, y, 32.2, 0.3, 0.46, 0.22, 0xffe8c8, "lit");
      s.sign(cx, y, 32.082, n * 0.36, 0.46, Math.PI, kento(r + (side > 0 ? 2 : 0), n), 1024);
    }
    s.pool(cx, 1.8, 31.6, -3.0);
  }
  // Retaining wall with ivy along the top.
  b.box(0, -1.5, 32.56, 140, 3, 0.32, 0x3d3833);
  for (let x = -66; x <= 66; x += s.low ? 3.3 : 2.2) s.leaf(x + Math.sin(x) * 0.5, -0.35, 32.78, 0.9, 0.45, 0.22, pick([0x2f4a3a, 0x3a5a3a, 0x29443a], x));
  // The avenue's pavements.
  for (const x of [-27, -9.5, 9.5, 27]) {
    gardenLamp(s, x, 34.4, y0, 4.4);
    gardenLamp(s, x * 1.12, 47.4, y0, 4.4);
  }
  for (const x of [-18.5, 18.5]) s.tree(x, 34.6, 7.2, 2.3, Math.abs(x) | 0, y0);
  // Garden wall, hedge and the gate.
  for (const side of [-1, 1]) {
    b.box(side * 32.3, y0 + 0.45, 52.2, 55.4, 0.9, 0.5, 0x4a4540);
    b.box(side * 32.3, y0 + 0.92, 52.2, 55.5, 0.05, 0.56, 0x7a746c);
    for (let x = 5.6; x < 60; x += s.low ? 2.8 : 1.8) s.leaf(side * x, y0 + 1.35, 52.2, 1.0, 0.5, 0.42, pick([0x2f4a3a, 0x3d5a40, 0x2a4038], x));
    const px = side * 4.6;
    b.box(px, y0 + 1.7, 52.2, 0.8, 3.4, 0.8, kerb);
    b.box(px, y0 + 3.47, 52.2, 1.0, 0.14, 1.0, 0x6e6860);
    s.sign(px, y0 + 1.9, 51.79, 0.56, 2.6, Math.PI, side < 0 ? gatePlate("水の庭", "WATER GARDEN") : gatePlate("光の滝", "LUMINOUS FALLS"), 128);
    b.box(px, y0 + 0.05, 51.6, 0.6, 0.06, 0.2, 0xffd8a0, "lit");
    toro(s, side * 15.6, 54.4);
    toro(s, side * 15.8, 62.5);
  }
  // Basin and cascade.
  b.box(0, y0 + 0.18, 55, 26.6, 0.36, 0.3, kerb);
  for (const side of [-1, 1]) b.box(side * 13.15, y0 + 0.18, 58.6, 0.3, 0.36, 7.2, kerb);
  b.box(0, y0 + 0.37, 54.86, 26.4, 0.02, 0.03, 0xffd8a0, "lit");
  const water = new Water();
  water.pool(-13, 13, 55.15, 62, y0 + 0.24);
  const tiers = [
    { z: 62, top: -1.3, hw: 12 },
    { z: 65.5, top: 0.9, hw: 10.4 },
    { z: 69, top: 3.1, hw: 8.8 },
  ];
  const back = 72.5,
    crest = 12.5;
  let below = y0 + 0.24;
  tiers.forEach((t, i) => {
    b.box(0, (y0 + t.top) / 2, (t.z + 84) / 2, 2 * t.hw, t.top - y0, 84 - t.z, 0x2b2e33);
    water.sheet(-t.hw + 0.2, t.hw - 0.2, below, t.top + 0.012, t.z - 0.025);
    water.lip(-t.hw + 0.2, t.hw - 0.2, t.z, tiers[i + 1]?.z ?? back, t.top + 0.012);
    for (const k of [-0.55, 0, 0.55]) puffs.add(k * t.hw, below + 0.1, t.z - 0.45, { n: 5, rise: 1.3, size: 1.2, rate: 0.11, color: 0xc8ecff, gain: 0.045, spread: 1.6 });
    below = t.top + 0.012;
  });
  b.box(0, (y0 + crest) / 2, back + 6, 28, crest - y0, 12, 0x24272c);
  water.sheet(-11.6, 11.6, below, crest - 0.5, back - 0.025);
  b.box(0, crest - 0.25, back - 0.08, 28.2, 0.5, 0.16, 0x3a3e44);
  b.box(0, crest - 0.52, back - 0.2, 23.4, 0.04, 0.05, 0xfff0d0, "lit");
  b.box(0, y0 + 0.27, 61.7, 23, 0.02, 0.06, 0xbfe8ff, "lit");
  water.build(s);
  for (const x of [-8, -3, 3, 8]) puffs.add(x, below + 0.1, back - 0.5, { n: 6, rise: 2.2, size: 1.8, rate: 0.09, color: 0xd8f0ff, gain: 0.05, spread: 2 });
  for (const side of [-1, 1]) {
    b.box(side * 14.6, (y0 + crest + 1) / 2, 78, 1.2, crest + 1 - y0, 13, 0x30343a);
    b.box(side * 14.6, crest + 1.35, 74, 0.5, 0.6, 0.5, 0xffd8a0, "lit");
    b.box(side * 14.6, crest + 1.72, 74, 0.8, 0.12, 0.8, 0x3a3e44);
  }
  [-10, -3.8, 3.6, 10.2].forEach((x, i) => {
    if (!s.low || i % 2) s.tree(x, back + 5.5, 6, 2.4, i + 20, crest);
  });
  b.glow(0, 5.5, back - 1.2, 25, 12, 0x9fd8ff, 0.12);
  b.glow(0, y0 + 0.8, 61.4, 27, 3.2, 0xd8f4ff, 0.22);
  s.pool(0, y0 + 3, 58, 7);
  [[-19, 57], [19.5, 58], [-21, 67], [21.5, 68], [-18, 77], [18.5, 78]].forEach(([x, z], i) => {
    if (!s.low || i % 2) s.tree(x!, z!, 7.5, 2.6, i + 10, y0);
  });
  // The district beyond: towers with lit crowns and pulsing beacons, then
  // older mid-rises flanking the garden and the avenue.
  const towers = [
    [-34, 118, 26, 24, 150, 0x3a4252, 0],
    [-4, 150, 22, 22, 205, 0x404858, 0],
    [24, 124, 22, 26, 168, 0x364050, 3],
    [52, 140, 24, 24, 122, 0x3c4454, 4],
    [-64, 150, 22, 22, 104, 0x343c4a, 0],
    [72, 170, 26, 22, 136, 0x3a4252, 0],
  ] as const;
  for (const [x, z, w, d, h, c, st] of towers) {
    tower(s, x, z, w, d, h, c, st, 0xffe2b8);
    if (h > 140) beacon(s, x, y0 + h + 7, z);
  }
  const k = s.skyline;
  for (const side of [-1, 1])
    for (let i = 0; i < 6; i++) {
      const h = 10 + ((i * 5 + (side > 0 ? 2 : 0)) % 4) * 4;
      k.add(side * (30 + (i % 2) * 7), y0, 50 + i * 10, 12, h, 8, pick([0x4a4038, 0x3e3a40, 0x48443e, 0x40403a], i + side), 0);
    }
  for (const side of [-1, 1]) {
    k.add(side * 34, 0, 6, 16, 18, 14, 0x463e38, 0);
    k.add(side * 36, 0, 24, 18, 13, 14, 0x3e3a40, 0);
    k.add(side * 52, 0, 14, 16, 26, 20, 0x3a3a44, 0);
  }
}

/** E29 Nishi-shinjuku-gochome: the lantern-market square at night. */
export function nishiShinjuku(s: Square) {
  const lan = new Lanterns(s),
    puffs = new Puffs(s),
    sheen = new Sheen(),
    tanks: Tank[] = [],
    brollies: Brolly[] = [];
  e29Canopy(s, lan);
  e29Back(s);
  e29Sides(s, lan, brollies);
  e29Island(s, lan, puffs, sheen);
  noodleShop(s, lan, puffs, sheen);
  izakaya(s, lan, sheen);
  sento(s, puffs);
  goldfishShop(s, lan, puffs, sheen, tanks);
  kanmi(s, lan);
  shateki(s, sheen);
  e29Vista(s, puffs);
  sheen.add([0, 0.02, 1.8], 0xffb060, 5, 1.6, 0.4);
  sheen.add([-6.35, 0.02, 0.15], 0xdfeaff, 3, 0.7, 0.5);
  traffic(
    s,
    [
      { axis: "x", at: 37.6, dir: 1, speed: 8, n: 2, from: -90, span: 180 },
      { axis: "x", at: 39.6, dir: 1, speed: 6.5, n: 2, from: -90, span: 180 },
      { axis: "x", at: 42.4, dir: -1, speed: 7, n: 2, from: -90, span: 180 },
      { axis: "x", at: 44.4, dir: -1, speed: 9, n: 2, from: -90, span: 180 },
    ],
    [0x16191e, 0xe2d6b8, 0x2a3a5a, 0xc8c8c4, 0x6a1a22],
    { taxis: true },
  );
  lan.build();
  puffs.build();
  sheen.build(s);
  parasols(s, brollies);
  goldfish(s, tanks);
  // An unhurried festival crowd round the island and along both rows.
  s.walk([[-10.5, 5.2], [10.5, 5.2], [10.8, 27.2], [-10.8, 27.2]], s.low ? 3 : 6, 0, 1.05);
  for (const side of [-1, 1])
    s.walk([[side * 12.6, 3.2], [side * 6.2, 3.4], [side * 6.0, 24.5], [side * 12.6, 24.8]], s.low ? 2 : 3, 0, 0.9);
  s.walk([[-60, 33.9], [60, 33.9], [60, 34.5], [-60, 34.5]], s.low ? 2 : 4, LOW);
  s.walk([[-50, 48.0], [50, 48.0], [50, 48.8], [-50, 48.8]], s.low ? 1 : 3, LOW);
  s.walk([[-11, 53.4], [11, 53.4], [11, 54.2], [-11, 54.2]], s.low ? 1 : 2, LOW, 0.8);
}

// ─── E30 中野坂上: neon office crossroads ──────────────────────────────────

const CYAN = 0x5ae8ff,
  PINK = 0xff3d9a,
  GOLD = 0xffc24a,
  STEEL = 0x2a2e36,
  GRANITE = 0x5c5e64;

// A butterfly roof of white plates on two steel blades, LED front edges, a
// hung name box and a lit totem.
function e30Canopy(s: Square) {
  const b = s.kit;
  for (const side of [-1, 1]) {
    const x = side * 2.95;
    b.box(x, 1.84, -1.6, 0.14, 3.68, 1.6, STEEL, "alloy");
    b.box(x, 0.06, -1.6, 0.4, 0.12, 1.9, 0x3a3e46, "alloy");
    b.box(x - side * 0.08, 1.84, -1.6, 0.012, 3.2, 0.04, CYAN, "lit");
    b.box(x, 1.1, -0.2, 0.04, 1.0, 0.04, STEEL, "alloy");
    b.box(x, 1.1, -1.7, 0.03, 1.0, 2.8, 0xbfe0f0, "glass");
    b.box(x, 1.62, -1.0, 0.06, 0.04, 1.6, STEEL, "alloy");
    const rz = side * 0.11;
    b.box(side * 1.85, 3.62, -0.5, 3.75, 0.1, 4.4, 0xe8ecf0, "alloy", rz);
    b.box(side * 1.85, 3.555, -0.5, 3.6, 0.02, 4.2, 0xf4f0e8, "lit", rz);
    b.box(side * 1.85, 3.62, 1.71, 3.75, 0.06, 0.02, CYAN, "lit", rz);
    b.box(side * 1.85, 3.62, -2.71, 3.75, 0.1, 0.02, STEEL, "alloy", rz);
    for (const z of [0.9, -1.0]) b.box(side * 1.0, 3.42, z, 0.22, 0.04, 0.22, 0xffffff, "lit");
  }
  b.box(0, 3.4, -0.5, 0.32, 0.14, 4.5, STEEL, "alloy");
  b.box(0, 3.4, 1.76, 0.36, 0.2, 0.06, STEEL, "alloy");
  // The name box hangs from the roof on four rods.
  // Each rod runs from the box top (3.25) to the sloping roof's underside.
  for (const x of [-2.4, -0.9, 0.9, 2.4]) b.rod(x, 3.31 + Math.abs(x) * 0.055, 1.5, 0.015, 0.12 + Math.abs(x) * 0.11, 0x8a9098);
  b.box(0, 2.95, 1.5, 6.0, 0.6, 0.18, STEEL, "alloy");
  b.box(0, 2.95, 1.5, 6.06, 0.02, 0.2, CYAN, "lit");
  s.sign(0, 2.95, 1.598, 5.84, 0.52, 0, (g, h) => {
    fill(g, "#f4f6f8", 0, 0, 1000, h);
    fill(g, OEDO, 0, h - 7, 1000, 7);
    roundel(g, 50, h / 2 - 3, 36, OEDO, "E30");
    ink(g, "中野坂上", 100, 34, 46, "#14161a", { align: "left", weight: 700, max: 300 });
    write(g, "Nakano-sakaue", 102, 70, 19, "#4a5058", "left");
    write(g, "地下鉄のりば ↓", 968, 32, 28, "#14161a", "right");
    write(g, "Metro  ·  新宿へ戻る  Back to Shinjuku", 968, 68, 16, "#a0124c", "right");
  }, 1024);
  b.glow(0, 2.7, 1.1, 6.2, 1.4, 0xbfe8ff, 0.18);
  s.pool(0, 3.3, 1.0, 3.4);
  // Lit totem beside the stairs, the roundel both ways.
  const px = 3.75,
    pz = -0.9;
  b.box(px, 0.15, pz, 0.7, 0.3, 0.7, GRANITE);
  b.box(px, 1.9, pz, 0.5, 3.2, 0.5, 0xf4f6f8, "lit");
  for (const e of [-1, 1]) b.box(px + e * 0.26, 1.9, pz, 0.03, 3.3, 0.54, STEEL, "alloy");
  b.box(px, 3.56, pz, 0.6, 0.12, 0.6, STEEL, "alloy");
  b.box(px, 3.63, pz, 0.62, 0.02, 0.62, 0xc91359, "lit");
  const totem: Draw = (g, h) => {
    fill(g, "#f4f6f8", 0, 0, 1000, h);
    roundel(g, 500, 520, 380, OEDO, "E30");
    inkDown(g, "中野坂上", 500, 1400, 720, 640, "#14161a", { weight: 700 });
    fill(g, OEDO, 120, h - 560, 760, 18);
    write(g, "METRO", 500, h - 300, 220, "#14161a");
  };
  s.sign(px, 1.9, pz + 0.258, 0.46, 3.0, 0, totem, 128);
  s.sign(px, 1.9, pz - 0.258, 0.46, 3.0, Math.PI, totem, 128);
  s.pool(px, 1.6, pz + 0.6, 1.6);
}

const adPoster =
  (k: number): Draw =>
  (g, h) => {
    const grad = g.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, k ? "#1a0a3a" : "#08202e");
    grad.addColorStop(1, k ? "#ff3d9a" : "#5ae8ff");
    g.fillStyle = grad;
    g.fillRect(0, 0, 1000, h);
    if (k) {
      disc(g, 500, h * 0.36, 300, "#ffd0e8");
      disc(g, 500, h * 0.36, 230, "#ff3d9a");
      inkDown(g, "夜更かし", 860, h * 0.12, 150, 130, "#ffffff", { weight: 900 });
      ink(g, "LATE SHOW", 500, h * 0.72, 150, "#ffffff", { weight: 900, max: 880 });
      ink(g, "坂上シネマ  毎夜 24:30 まで", 500, h * 0.84, 70, "#ffe0f0", { max: 860 });
    } else {
      for (let i = 0; i < 9; i++) fill(g, i % 2 ? "#1a3a4a" : "#0f2a38", 80 + i * 92, h * (0.62 - (i % 4) * 0.09), 74, h);
      disc(g, 760, h * 0.2, 90, "#fff4d0");
      ink(g, "ひと駅、", 500, h * 0.26, 140, "#ffffff", { weight: 700 });
      ink(g, "夜景まで。", 500, h * 0.38, 140, "#ffffff", { weight: 700 });
      ink(g, "NAKANO-SAKAUE AFTER DARK", 500, h * 0.9, 56, "#bff6ff", { max: 880 });
    }
  };

// The back edge: granite planter benches with LED underglow, a bus shelter,
// a share-bike dock and a glass guard, then office towers on the back street.
function e30Back(s: Square) {
  const b = s.kit;
  const planter = (x0: number, x1: number) => {
    const cx = (x0 + x1) / 2,
      w = Math.abs(x1 - x0);
    b.box(cx, 0.21, -0.75, w - 0.16, 0.42, 1.0, GRANITE);
    b.box(cx, 0.46, -0.75, w, 0.08, 1.16, 0x7a7c82);
    b.box(cx, 0.03, -0.24, w - 0.3, 0.02, 0.04, CYAN, "lit");
    b.box(cx, 0.5, -0.95, w - 0.3, 0.02, 0.62, 0x2a2018);
    for (let x = Math.min(x0, x1) + 0.5; x < Math.max(x0, x1) - 0.3; x += 0.7) s.leaf(x, 0.72, -0.98, 0.34, 0.34, 0.3, pick([0x2f5a44, 0x3a6a3a, 0x284a3e], x * 3));
    s.pool(cx, 0.4, -0.1, 1.2);
  };
  planter(-3.4, -5.6);
  planter(-10.6, -14.4);
  planter(4.5, 8.2);
  planter(13.0, 14.4);
  // A glass guard closes the back edge behind the planters.
  for (const side of [-1, 1]) {
    b.box(side * 8.9, 0.55, -2.65, 11.0, 1.1, 0.03, 0xbfe0f0, "glass");
    b.box(side * 8.9, 1.12, -2.65, 11.0, 0.05, 0.08, STEEL, "alloy");
    for (let x = 3.4; x <= 14.41; x += 1.1) b.box(side * x, 0.56, -2.65, 0.05, 1.12, 0.05, STEEL, "alloy");
  }
  // Bus shelter: glass roof with a lit edge, rear glass, an ad lightbox, the stop plate.
  const sx = -8,
    sz = -1.3;
  for (const x of [sx - 2.05, sx + 2.05]) b.box(x, 1.25, sz - 0.55, 0.1, 2.5, 0.1, STEEL, "alloy");
  b.box(sx, 2.56, sz, 4.4, 0.08, 1.6, 0xcfe8f4, "glass");
  b.box(sx, 2.5, sz - 0.55, 4.3, 0.08, 0.12, STEEL, "alloy");
  b.box(sx, 2.61, sz + 0.81, 4.4, 0.04, 0.02, 0xf4f8ff, "lit");
  b.box(sx, 1.35, sz - 0.6, 4.0, 1.8, 0.02, 0xbfe0f0, "glass");
  b.box(sx, 0.46, sz - 0.3, 3.0, 0.06, 0.4, 0x8a9098, "alloy");
  for (const x of [sx - 1.3, sx + 1.3]) b.box(x, 0.22, sz - 0.3, 0.06, 0.44, 0.3, STEEL, "alloy");
  b.box(sx - 2.2, 1.3, sz, 0.18, 1.9, 1.2, STEEL, "alloy");
  b.box(sx - 2.2, 1.3, sz, 0.2, 1.7, 1.0, 0xf0f4ff, "lit");
  s.sign(sx - 2.105, 1.3, sz, 0.98, 1.68, Math.PI / 2, adPoster(1), 256);
  s.sign(sx - 2.305, 1.3, sz, 0.98, 1.68, -Math.PI / 2, adPoster(0), 256);
  s.pool(sx, 2.4, sz + 0.4, 2.6);
  person(s, sx - 0.7, 0, sz - 0.1, 0, { shirt: 0x3a3a44, sit: 0.46, arms: "front" });
  person(s, sx + 0.9, 0, sz + 0.5, 0.4, { shirt: 0x8a2a3a, pants: 0x1a1a22 });
  b.box(sx + 0.96, 0.95, sz + 0.68, 0.32, 0.4, 0.12, 0x1a1a1a);
  const stop = -6.0;
  b.rod(stop, 1.2, -0.2, 0.04, 2.4, 0x8a9098);
  b.box(stop, 2.5, -0.2, 0.62, 0.06, 0.62, 0xe8ecf0, "paint", 0, 0, true, Math.PI / 2);
  s.sign(stop, 2.5, -0.165, 0.56, 0.56, 0, (g, h) => {
    disc(g, 500, h / 2, 490, "#1a5ac8");
    disc(g, 500, h / 2, 420, "#ffffff");
    ink(g, "都営バス", 500, 330, 130, "#1a5ac8", { weight: 900 });
    ink(g, "中野坂上", 500, 560, 170, "#14161a", { weight: 700 });
    write(g, "Nakano-sakaue", 500, 720, 80, "#4a5058");
  }, 128);
  b.box(stop, 1.3, -0.12, 0.36, 0.7, 0.06, 0xf4f8ff, "lit");
  // Share-bike dock: a lit spine with docked bikes pointing at the square.
  b.box(10.3, 0.08, -1.75, 3.2, 0.16, 0.3, 0x3a3e46, "alloy");
  b.box(10.3, 0.17, -1.75, 3.2, 0.02, 0.32, 0x7aff9a, "lit");
  for (let i = 0; i < 5; i++) {
    const x = 9.0 + i * 0.65,
      r = 0.3,
      red = 0xd8402a;
    b.box(x, 0.5, -1.75, 0.08, 1.0, 0.12, 0x3a3e46, "alloy");
    b.box(x, 0.92, -1.685, 0.06, 0.06, 0.02, 0x7aff9a, "lit");
    for (const e of [-1.4, -0.35]) b.box(x, r, e, 2 * r, 0.04, 2 * r, 0x141414, "paint", Math.PI / 2, 0, true);
    beam(s, [x, r, -1.4], [x, 0.78, -0.95], 0.04, red, "alloy");
    beam(s, [x, 0.78, -0.95], [x, 0.82, -0.47], 0.05, red, "alloy");
    beam(s, [x, 0.82, -0.47], [x, r, -0.35], 0.04, red, "alloy");
    beam(s, [x, r, -1.4], [x, 0.33, -0.8], 0.035, red, "alloy");
    b.box(x, 0.86, -1.13, 0.12, 0.05, 0.24, 0x1a1a1a);
    b.box(x, 1.02, -0.41, 0.5, 0.04, 0.04, 0x2a2a2a, "alloy");
    b.box(x, 0.86, -0.2, 0.26, 0.2, 0.2, 0x2a2e36, "alloy");
  }
  b.box(12.4, 0.75, -1.3, 0.5, 1.5, 0.4, 0xe8ecf0, "alloy");
  b.box(12.4, 1.1, -1.095, 0.36, 0.5, 0.02, 0x9affb4, "lit");
  b.box(12.4, 1.62, -1.3, 0.56, 0.24, 0.46, 0x2aa84a);
  s.pool(10.4, 1.4, -0.4, 2.2);
  // The office street behind, kept clear of the canopy view.
  const k = s.skyline;
  for (const [x, z, w, h, d, c, st] of [
    [-12, -22, 14, 46, 12, 0x2e3644, 3],
    [12, -24, 14, 58, 14, 0x323a48, 0],
    [-28, -14, 12, 30, 14, 0x3a3e48, 0],
    [28, -18, 12, 38, 14, 0x2a3240, 3],
    [0, -46, 22, 72, 16, 0x2e3644, 4],
  ] as const) {
    k.add(x, 0, z, w, h, d, c, st);
    k.add(x, h, z, w + 0.4, 0.8, d + 0.4, 0xbfe8ff, 2);
  }
}

// Square edges: bollards with LED caps and rails, trees in grates and
// blade street lamps; gaps in the rails at the hero shops.
function e30Sides(s: Square) {
  const b = s.kit;
  for (const side of [-1, 1]) {
    const x = side * 14.25,
      cap = side < 0 ? PINK : CYAN;
    for (let z = 0.75; z < 32; z += 1.5) {
      b.box(x, 0.45, z, 0.16, 0.9, 0.16, STEEL, "alloy", 0, 0, true);
      b.box(x, 0.93, z, 0.17, 0.06, 0.17, cap, "lit", 0, 0, true);
    }
    for (const [z0, z1] of [[0.75, 9.75], [17.25, 31.5]] as const)
      for (const y of [0.45, 0.85]) b.box(x, y, (z0 + z1) / 2, 0.04, 0.04, z1 - z0, 0x8a9098, "alloy");
    // Kept clear of the hero shops' projecting signs and the café's cantilever.
    for (const z of side < 0 ? [7.5, 30.0] : [1.8, 30.0]) {
      b.box(side * 15.3, 0.02, z, 1.3, 0.04, 1.3, 0x2a2e36, "alloy");
      s.tree(side * 15.3, z, 6.2, 1.1, Math.round(z) + (side > 0 ? 5 : 0));
    }
    for (const z of [5.4, 24.6]) {
      b.box(side * 15.0, 0.12, z, 0.36, 0.24, 0.36, STEEL, "alloy");
      b.box(side * 15.0, 3.2, z, 0.14, 6.4, 0.14, STEEL, "alloy");
      b.box(side * 14.4, 6.3, z, 1.3, 0.12, 0.3, STEEL, "alloy");
      b.box(side * 14.2, 6.22, z, 0.8, 0.03, 0.2, 0xf4f8ff, "lit");
      b.box(side * (15.0 - 0.08), 3.2, z, 0.01, 4.2, 0.04, cap, "lit");
      b.glow(side * 14.2, 6.0, z, 2.4, 1.2, 0xe8f4ff, 0.18);
      s.pool(side * 14.2, 6, z, 4.6);
    }
  }
}

// 光の時計: a lived-in glass pavilion (a coffee counter, a reading bench, a
// child pointing up) on a lit plinth, with a two-faced clock on a steel
// frame above it whose gears turn behind glass.
function e30Island(s: Square) {
  const b = s.kit,
    zc = 14,
    floor = 0.35;
  // Plinth with a recessed cyan reveal; it is the island's solid footprint.
  b.box(0, 0.05, zc, 6.9, 0.1, 9.7, 0x1e2026);
  b.box(0, 0.225, zc, 7.2, 0.25, 10, GRANITE);
  for (const side of [-1, 1]) {
    b.box(side * 3.43, 0.06, zc, 0.02, 0.03, 9.6, CYAN, "lit");
    b.box(0, 0.06, zc + side * 4.83, 6.8, 0.03, 0.02, CYAN, "lit");
  }
  b.box(0, floor + 0.005, zc, 6.36, 0.01, 8.76, 0x8a8478);
  // Glass walls between slim mullions; doors on both long sides.
  const x0 = 3.2,
    z0 = 9.6,
    z1 = 18.4,
    top = 3.25,
    hh = (top + floor) / 2,
    hgt = top - floor;
  for (const side of [-1, 1]) {
    b.box(side * x0, hh, zc, 0.03, hgt, z1 - z0, 0xcfeaf4, "glass");
    b.box(0, hh, side > 0 ? z1 : z0, 2 * x0, hgt, 0.03, 0xcfeaf4, "glass");
    for (let z = z0; z <= z1 + 0.01; z += 1.1) b.box(side * x0, hh, z, 0.07, hgt, 0.09, 0xd8dce2, "alloy");
    for (let x = -x0; x <= x0 + 0.01; x += 1.6) b.box(x, hh, side > 0 ? z1 : z0, 0.09, hgt, 0.07, 0xd8dce2, "alloy");
    b.box(side * (x0 + 0.04), 2.45, zc, 0.04, 0.05, z1 - z0, 0xd8dce2, "alloy");
    b.box(side * (x0 + 0.04), 1.2, zc, 0.03, 0.03, 1.0, 0xc8ccd2, "alloy");
  }
  // Roof slab: lit ceiling underneath, an LED rim.
  b.box(0, top + 0.1, zc, 7.0, 0.2, 9.4, 0xe4e8ec, "alloy");
  b.box(0, top - 0.012, zc, 6.2, 0.02, 8.6, 0xfff4e4, "lit");
  b.box(0, top + 0.1, zc - 4.71, 7.0, 0.04, 0.02, CYAN, "lit");
  b.box(0, top + 0.1, zc + 4.71, 7.0, 0.04, 0.02, CYAN, "lit");
  for (const side of [-1, 1]) b.box(side * 3.51, top + 0.1, zc, 0.02, 0.04, 9.4, CYAN, "lit");
  // U-shaped coffee counter round a barista, a lit back shelf.
  const wood = 0x8a5a3a;
  b.box(0, floor + 0.5, 12.3, 3.2, 1.0, 0.5, wood);
  b.box(0, floor + 1.03, 12.3, 3.3, 0.06, 0.6, 0xe8e4dc);
  for (const side of [-1, 1]) {
    b.box(side * 1.35, floor + 0.5, 13.2, 0.5, 1.0, 1.3, wood);
    b.box(side * 1.35, floor + 1.03, 13.2, 0.6, 0.06, 1.4, 0xe8e4dc);
  }
  b.box(0, floor + 0.1, 12.04, 3.1, 0.04, 0.02, GOLD, "lit");
  b.box(-0.6, floor + 1.26, 12.4, 0.5, 0.4, 0.4, 0xb8bcc2, "alloy");
  b.box(-0.6, floor + 1.4, 12.19, 0.36, 0.06, 0.02, 0xff6a4a, "lit");
  for (const x of [0.3, 0.6, 0.9]) b.box(x, floor + 1.1, 12.15, 0.08, 0.1, 0.08, 0xf4f0e8, "paint", 0, 0, true);
  person(s, 0.1, floor, 13.25, Math.PI, { shirt: 0x2a2a2e, hat: 0x2a2a2e, arms: "front" });
  b.box(0, floor + 0.6, 15.3, 2.6, 1.2, 0.36, 0x3a3028);
  for (const y of [0.45, 0.85]) b.box(0, floor + y + 0.12, 15.12, 2.5, 0.02, 0.02, 0xffe0b0, "lit");
  for (let i = 0; i < 7; i++) b.box(-1.05 + i * 0.35, floor + 1.32, 15.3, 0.12, 0.24, 0.12, pick([0x2a1a12, 0xd8c8a8, 0x6a3a2a], i), "paint", 0, 0, true);
  // A customer at the counter, two at a high table, a reader, a child.
  person(s, 0.5, floor, 11.4, 0, { shirt: 0xd8c8a8, pants: 0x3a3a44, arms: "front" });
  b.box(-1.7, floor + 0.55, 17.3, 0.08, 1.1, 0.08, STEEL, "alloy");
  b.box(-1.7, floor + 1.12, 17.3, 0.8, 0.04, 0.8, 0xe8e4dc, "paint", 0, 0, true);
  person(s, -2.3, floor, 17.3, Math.PI / 2, { shirt: 0xc83a7a, arms: "front" });
  person(s, -1.1, floor, 17.3, -Math.PI / 2, { shirt: 0x2a4a6a, arms: "front" });
  b.box(2.4, floor + 0.23, 16.6, 0.5, 0.46, 2.6, wood);
  person(s, 2.42, floor, 16.4, -Math.PI / 2, { shirt: 0x5a6a3a, sit: floor + 0.46, arms: "front" });
  b.box(2.0, floor + 0.92, 16.4, 0.04, 0.24, 0.32, 0xf4efe4, "paint", 0, 0, false, 0.5);
  person(s, 1.7, floor, 10.4, Math.PI * 0.95, { shirt: 0xf0b030, arms: "up", scale: 0.68 });
  for (const [x, z] of [[-2.6, 10.2], [2.6, 17.8], [-2.6, 15.0]] as const) {
    b.box(x, floor + 0.25, z, 0.5, 0.5, 0.5, 0xd8d0c0, "paint", 0, 0, true);
    b.box(x, floor + 0.9, z, 0.05, 0.8, 0.05, 0x4a3a2a);
    s.leaf(x, floor + 1.45, z, 0.62, 0.7, 0.62, 0x3a6a3a);
    s.leaf(x + 0.12, floor + 1.1, z - 0.1, 0.4, 0.4, 0.4, 0x2f5a44);
  }
  // A ring of bead lamps over the counter.
  const beads = s.low ? 12 : 24;
  for (let i = 0; i < beads; i++) {
    const a = (i / beads) * Math.PI * 2;
    b.box(Math.cos(a) * 1.25, 2.7, 13.2 + Math.sin(a) * 1.25, 0.1, 0.1, 0.1, 0xffe0a8, "lit", 0, 0, true);
  }
  b.box(0, 2.72, 13.2, 2.6, 0.012, 0.012, 0x8a8a8a, "alloy");
  // The clock frame rises through the roof between two steel columns.
  const cy = 6.2,
    R = 2.48;
  for (const side of [-1, 1]) {
    b.box(side * 2.85, 4.725, zc, 0.3, 8.75, 0.5, STEEL, "alloy");
    b.box(side * 2.69, 4.725, zc, 0.012, 8.4, 0.08, GOLD, "lit");
    b.box(side * 2.65, cy, zc, 0.24, 0.3, 0.36, STEEL, "alloy");
  }
  b.box(0, 9.3, zc, 6.2, 0.4, 0.5, STEEL, "alloy");
  for (const [z, ry] of [[zc - 0.258, Math.PI], [zc + 0.258, 0]] as const)
    s.sign(0, 9.3, z, 5.8, 0.34, ry, (g, h) => {
      fill(g, "#101218", 0, 0, 1000, h);
      ink(g, "光の時計", 230, h * 0.52, h * 0.66, "#ffe2a0", { weight: 700, glow: "#ffb030", blur: 10 });
      ink(g, "CLOCK OF LIGHT", 700, h * 0.54, h * 0.36, "#bff6ff", { weight: 700, glow: "#5ae8ff", blur: 8 });
    }, 1024);
  // Dial: a deep bezel drum, LED rings and markers on both faces, glass.
  const segs = s.low ? 48 : 72;
  for (let i = 0; i < segs; i++) {
    const a = (i / segs) * Math.PI * 2,
      w = ((Math.PI * 2 * R) / segs) * 1.04,
      x = Math.cos(a),
      y = Math.sin(a);
    b.box(x * (R + 0.08), cy + y * (R + 0.08), zc, w, 0.18, 0.76, 0x3a3e46, "alloy", a + Math.PI / 2);
    for (const e of [-1, 1]) b.box(x * (R - 0.06), cy + y * (R - 0.06), zc + e * 0.37, w, 0.04, 0.02, i % 2 ? GOLD : 0xfff0d0, "lit", a + Math.PI / 2);
  }
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2,
      long = i % 3 === 0 ? 0.42 : 0.26;
    for (const e of [-1, 1]) b.box(Math.cos(a) * (R - 0.2 - long / 2), cy + Math.sin(a) * (R - 0.2 - long / 2), zc + e * 0.25, i % 3 === 0 ? 0.11 : 0.07, long, 0.02, 0xfff0d0, "lit", a - Math.PI / 2);
  }
  if (!s.low)
    for (let i = 0; i < 60; i++) {
      if (i % 5 === 0) continue;
      const a = (i / 60) * Math.PI * 2;
      for (const e of [-1, 1]) b.box(Math.cos(a) * (R - 0.24), cy + Math.sin(a) * (R - 0.24), zc + e * 0.25, 0.04, 0.04, 0.02, 0xd8c8a8, "lit");
    }
  for (const e of [-1, 1]) b.box(0, cy, zc + e * 0.19, 2 * R, 0.01, 2 * R, 0xd8eef8, "glass", 0, 0, true, Math.PI / 2);
  clockwork(s, 0, cy, zc);
  b.glow(0, cy, zc - 0.6, 7, 7, GOLD, 0.14);
  b.glow(0, cy, zc + 0.6, 7, 7, GOLD, 0.14);
  // Plaque on the plinth, light thrown on the ground.
  b.box(0, 0.24, 8.99, 1.6, 0.2, 0.02, 0xb08a3a, "alloy");
  s.sign(0, 0.24, 8.978, 1.5, 0.16, Math.PI, (g, h) => {
    fill(g, "#2a2418", 0, 0, 1000, h);
    ink(g, "光の時計  ·  中野坂上駅前広場", 500, h * 0.55, h * 0.6, "#e8d098", { max: 940 });
  }, 256);
  s.pool(0, 3, zc - 5.6, 4.4);
  s.pool(0, 3, zc + 5.6, 4.4);
  s.pool(0, 7, zc, -5.5);
}

const SLEEVES = ["#e8402a", "#1f2a4a", "#f0c020", "#2a8a7a", "#f4efe4", "#7a3aa8", "#141414", "#ff7aa8", "#3a6ad8", "#c8a070"];
// A wall of record sleeves, each with its own simple cover art.
const coverWall =
  (seed: number): Draw =>
  (g, h) => {
    fill(g, "#18161a", 0, 0, 1000, h);
    const rows = 4,
      cell = h / rows,
      cols = Math.floor(1000 / cell);
    const x0 = (1000 - cols * cell) / 2;
    for (let r = 0; r < rows; r++)
      for (let c = 0; c < cols; c++) {
        const k = r * 31 + c * 7 + seed,
          x = x0 + c * cell + cell * 0.06,
          y = r * cell + cell * 0.06,
          a = cell * 0.88;
        fill(g, pick(SLEEVES, k), x, y, a, a);
        const art = k % 4,
          ink2 = pick(SLEEVES, k + 3);
        if (art === 0) disc(g, x + a / 2, y + a / 2, a * 0.32, ink2);
        else if (art === 1) for (let i = 0; i < 4; i++) fill(g, ink2, x, y + a * (0.12 + i * 0.22), a, a * 0.08);
        else if (art === 2) {
          disc(g, x + a * 0.62, y + a * 0.5, a * 0.36, "#141414");
          disc(g, x + a * 0.62, y + a * 0.5, a * 0.1, ink2);
        } else fill(g, ink2, x + a * 0.15, y + a * 0.55, a * 0.7, a * 0.3);
        if (k % 3 === 0) write(g, pick(["JAZZ", "CITY POP", "SOUL", "DUB", "演歌", "DISCO"], k), x + a / 2, y + a * 0.2, a * 0.13, "#ffffff");
      }
  };

// West hero: 坂上レコード, a double-height record shop with a sleeve wall,
// a mezzanine, a DJ at the window and a spinning disc over the pavement.
function recordShop(s: Square, spin: Spinner, sheen: Sheen) {
  const f = shopFrame(s, -1, 13),
    w = 11.2,
    D = 5,
    H = 5.4,
    dark = 0x1e1e24;
  for (const u of [-w / 2 + 0.1, w / 2 - 0.1]) f.box(u, H / 2, -D / 2, 0.2, H, D, dark);
  f.box(0, H / 2, -D - 0.05, w, H, 0.1, 0x141418);
  f.box(0, H - 0.05, -D / 2, w, 0.1, D, 0x22222a);
  f.box(0, 0.02, -D / 2, w - 0.4, 0.04, D, 0x4a3426);
  for (const u of [-3.6, -1.2, 1.2, 3.6]) f.box(u, H - 0.11, -1.3, 0.3, 0.02, 0.3, 0xfff0d8, "lit");
  // Sleeve walls on both levels.
  f.box(0, 1.5, -D + 0.03, 10.4, 2.3, 0.04, 0xfff4e8, "lit");
  f.sign(0, 1.5, -D + 0.062, 10.3, 2.2, coverWall(0), 1024);
  f.box(0, 4.15, -D + 0.03, 10.4, 2.3, 0.04, 0xfff4e8, "lit");
  f.sign(0, 4.15, -D + 0.062, 10.3, 2.2, coverWall(5), 1024);
  // Mezzanine with a glass balustrade, pink edge light and a browser.
  f.box(0, 2.9, -3.8, w - 0.4, 0.12, 2.4, 0x2a2a30);
  f.box(0, 2.83, -2.59, w - 0.4, 0.03, 0.02, PINK, "lit");
  f.box(-0.55, 3.45, -2.62, 9.7, 1.0, 0.03, 0xd8eef8, "glass");
  f.box(-0.55, 3.97, -2.62, 9.75, 0.05, 0.07, 0xc8ccd2, "alloy");
  for (const u of [-3.6, 0, 3.6]) f.box(u, 2.8, -3.8, 0.4, 0.02, 0.4, 0xfff0d8, "lit");
  person(s, ...f.at(-1.6, 2.96, -3.9), f.turn(0, -1), { shirt: 0x7a3aa8, arms: "front" });
  person(s, ...f.at(2.6, 2.96, -3.4), f.turn(0.3, -1), { shirt: 0xe8e4dc, pants: 0x3a3a44, arms: "down" });
  // Stair up to the mezzanine.
  for (let i = 0; i < 13; i++) f.box(1.2 + i * 0.3, 0.11 + i * 0.22, -2.15, 0.3, 0.06, 0.85, 0x3a3a40, "alloy");
  for (const v of [-2.56, -1.74]) beam(s, f.at(1.0, 0.05, v), f.at(4.95, 2.86, v), 0.06, STEEL, "alloy");
  // DJ desk at the window, two turntables, the DJ facing the square.
  f.box(-3.2, 0.48, -1.4, 1.8, 0.95, 0.7, 0x16161a);
  f.box(-3.2, 0.97, -1.4, 1.86, 0.04, 0.76, 0x2a2a30, "alloy");
  f.box(-3.2, 0.5, -1.03, 1.6, 0.5, 0.02, PINK, "lit");
  f.box(-3.2, 1.02, -1.4, 0.3, 0.06, 0.4, 0x3a3a40, "alloy");
  for (const u of [-3.75, -2.65]) {
    f.box(u, 1.01, -1.4, 0.48, 0.04, 0.42, 0x2a2a2e, "alloy");
    spin.add(f.at(u, 1.04, -1.4), 0.16, 0.012, "y", 3.5);
  }
  person(s, ...f.at(-3.2, 0, -2.15), f.turn(0, 1), { shirt: 0x141414, hat: 0xff3d9a, arms: "front" });
  // Browsing bins along the glass.
  for (const [u0, n] of [[-0.6, 10], [1.8, 10]] as const) {
    f.box(u0, 0.4, -0.95, 1.8, 0.8, 0.7, 0x6a4a32);
    f.box(u0, 0.81, -0.95, 1.84, 0.03, 0.74, 0x8a6a4a);
    for (let k = 0; k < n; k++) f.box(u0 - 0.75 + k * 0.165, 0.98, -0.95, 0.012, 0.32, 0.31, new T.Color(pick(SLEEVES, k * 3 + u0 * 2)).getHex());
  }
  person(s, ...f.at(-0.5, 0, -0.22), f.turn(0, -1), { shirt: 0x3a6ad8, arms: "front" });
  person(s, ...f.at(2.1, 0, -0.26), f.turn(-0.3, -1), { shirt: 0xd8c8a8, pants: 0x2a2e3a, arms: "front", hair: 0x4a2a1a });
  // Glass front, transom at mezzanine height, the neon band and the disc.
  f.box(0, 2.7, 0, w - 0.4, 5.3, 0.03, 0xd8eef8, "glass");
  for (let u = -w / 2 + 0.3; u <= w / 2 - 0.29; u += 1.4) f.box(u, 2.7, 0.03, 0.07, 5.3, 0.07, 0xb8bcc2, "alloy");
  f.box(0, 2.9, 0.03, w - 0.4, 0.12, 0.08, 0xb8bcc2, "alloy");
  f.box(0, 5.65, 0, w, 0.5, 0.24, 0x121216);
  f.sign(0, 5.65, 0.128, 10.6, 0.44, (g, h) => {
    fill(g, "#121216", 0, 0, 1000, h);
    ink(g, "坂上レコード", 330, h * 0.54, h * 0.7, "#ffd0e8", { weight: 900, glow: "#ff3d9a", blur: 14 });
    ink(g, "SAKAUE RECORDS", 780, h * 0.56, h * 0.42, "#d8fbff", { weight: 700, glow: "#5ae8ff", blur: 10 });
  }, 1024);
  f.glow(0, 5.65, 0.6, 11, 1.4, PINK, 0.2);
  storeys(f, w, 5.9, 17.5, 0x2c2e36, { trim: 0x4a4e58, bay: 1.9, lit: 0.1, seed: 11, first: 1.6 });
  f.box(-4.4, 6.6, 0.55, 0.06, 0.06, 1.1, STEEL, "alloy");
  spin.add(f.at(-4.4, 6.6, 1.1), 0.6, 0.03, "z", 1.2);
  // Sandwich board on the pavement.
  for (const v of [0.98, 1.24]) f.box(4.2, 0.47, v, 0.6, 0.94, 0.03, 0x1a1a1e);
  f.box(4.2, 0.95, 1.11, 0.6, 0.04, 0.3, 0x3a3a40, "alloy");
  f.sign(4.2, 0.5, 1.261, 0.52, 0.72, (g, h) => {
    fill(g, "#1a1a1e", 0, 0, 1000, h);
    ink(g, "新入荷", 500, h * 0.22, 210, "#ffffff", { weight: 900 });
    ink(g, "NEW ARRIVALS", 500, h * 0.4, 100, "#5ae8ff", { weight: 700, max: 900 });
    for (let i = 0; i < 4; i++) ink(g, pick(["中古LP ¥500〜", "シティポップ", "7inch 入荷", "DJ 20時〜"], i), 500, h * (0.56 + i * 0.11), 90, "#ffd0e8");
  }, 128, 0);
  f.pool(0, 2.6, 0.8, -3.6);
  f.pool(0, 5, 1.2, 2.4);
  sheen.add(f.at(0, 0.02, 0.6), PINK, 6, 1.5, 0.55);
  sheen.add(f.at(-3.2, 0.02, 1.2), 0xff8ac8, 4, 0.6, 0.5);
}

// East hero: 夜景喫茶 ほしみ, a warm café with a window bar, a glass lounge
// cantilevered over the pavement and a roof terrace with a telescope.
function nightCafe(s: Square, sheen: Sheen) {
  const f = shopFrame(s, 1, 13),
    w = 11.2,
    D = 3,
    warm = 0xffd0a0;
  const seat = (u: number, v: number, y: number, du: number, dv: number, shirt: number) => {
    f.box(u, y + 0.36, v, 0.36, 0.05, 0.36, 0x3a2a20, "paint", true);
    f.box(u, y + 0.18, v, 0.05, 0.36, 0.05, STEEL, "alloy");
    person(s, ...f.at(u, y, v), f.turn(du, dv), { shirt, sit: y + 0.4, arms: "front" });
  };
  // Ground floor: walls, a warm back wall with lit shelves, the espresso bar.
  for (const u of [-w / 2 + 0.1, w / 2 - 0.1]) f.box(u, 2.0, -D / 2, 0.2, 4.0, D, 0x3a3430);
  f.box(0, 2.0, -D, w, 4.0, 0.1, 0x5a3a2a);
  f.box(0, 4.07, -D / 2, w, 0.1, D, 0x2a2420);
  f.box(0, 0.02, -D / 2, w - 0.4, 0.04, D, 0x6a4a32);
  for (const y of [1.6, 2.2, 2.8]) {
    f.box(-1.2, y, -2.86, 5.4, 0.04, 0.22, 0x8a6a4a);
    f.box(-1.2, y - 0.03, -2.8, 5.2, 0.01, 0.1, warm, "lit");
    for (let i = 0; i < 9; i++) f.box(-3.6 + i * 0.6, y + 0.1, -2.86, 0.12, 0.16, 0.12, pick([0xf4efe4, 0x2a4a6a, 0xc84a2a], i + y * 3), "paint", true);
  }
  f.box(-0.5, 0.52, -2.2, 4.2, 1.04, 0.5, 0x4a3022);
  f.box(-0.5, 1.07, -2.2, 4.3, 0.06, 0.6, 0x2a2a2e, "alloy");
  f.box(1.0, 1.32, -2.3, 0.7, 0.44, 0.4, 0xc8ccd2, "alloy");
  f.box(1.0, 1.5, -2.09, 0.5, 0.05, 0.02, 0xff8a3a, "lit");
  person(s, ...f.at(-0.6, 0, -2.75), f.turn(0, 1), { shirt: 0xe8e4dc, hat: 0x3a2a20, arms: "front" });
  // Window bar facing the square; three regulars on stools.
  f.box(0, 1.05, -0.38, w - 0.8, 0.05, 0.4, 0x6a4a32);
  for (const u of [-4.4, 0, 4.4]) f.box(u, 0.98, -0.5, 0.05, 0.1, 0.16, STEEL, "alloy");
  [[-3.3, 0x8a3a2a], [-1.1, 0x2a2e3a], [2.4, 0xd8c8a8]].forEach(([u, c]) => seat(u!, -0.92, 0, 0, 1, c!));
  for (const u of [-3.3, -1.1, 2.4]) f.box(u, 1.12, -0.32, 0.09, 0.1, 0.09, 0xf4efe4, "paint", true);
  for (const u of [-3.9, -1.3, 1.3, 3.9]) {
    f.box(u, 3.6, -1.1, 0.01, 0.75, 0.01, 0x1a1a1a);
    f.box(u, 3.15, -1.1, 0.3, 0.2, 0.3, warm, "lit", true);
  }
  f.box(0, 2.0, 0, w - 0.4, 3.9, 0.03, 0xffe8cc, "glass");
  for (let u = -w / 2 + 0.3; u <= w / 2 - 0.29; u += 1.4) f.box(u, 2.0, 0.03, 0.07, 3.9, 0.07, 0x3a3430);
  f.glow(0, 1.8, -0.8, 10, 3, 0xffb070, 0.16);
  // The cantilevered glass lounge.
  const u0 = -5.2,
    u1 = 4.6,
    uc = (u0 + u1) / 2,
    uw = u1 - u0,
    y0 = 4.54,
    y1 = 9.4,
    vf = 1.4;
  f.box(uc, 4.27, (-D + vf) / 2, uw, 0.54, D + vf, 0xe4e8ec, "alloy");
  f.box(uc, 3.985, (vf + 0.1) / 2, uw - 0.2, 0.01, vf - 0.1, 0xfff0d8, "lit");
  f.box(uc, 4.27, vf + 0.005, uw, 0.03, 0.01, GOLD, "lit");
  f.box(uc, (y0 + y1) / 2, vf - 0.02, uw, y1 - y0, 0.03, 0xffe8cc, "glass");
  for (const u of [u0, u1]) f.box(u, (y0 + y1) / 2, (-D + vf) / 2, 0.03, y1 - y0, D + vf, 0xffe8cc, "glass");
  for (let u = u0; u <= u1 + 0.01; u += uw / 7) f.box(u, (y0 + y1) / 2, vf, 0.06, y1 - y0, 0.06, 0xd8dce2, "alloy");
  f.box(uc, y1 + 0.1, (-D + vf) / 2, uw + 0.1, 0.2, D + vf + 0.1, 0xe4e8ec, "alloy");
  f.box(uc, y1 - 0.012, (-D + vf) / 2, uw - 0.3, 0.02, D + vf - 0.3, 0xffe4c0, "lit");
  f.box(uc, (y0 + y1) / 2, -D + 0.06, uw - 0.2, y1 - y0, 0.04, 0x8a5a3a);
  f.box(uc, 5.62, 1.05, uw - 0.4, 0.05, 0.4, 0x6a4a32);
  [[-3.8, 0x3a5a7a], [-2.6, 0xc83a7a], [0.4, 0x2a2a2e], [2.9, 0xe8d8b8]].forEach(([u, c]) => seat(u!, 0.5, y0, 0, 1, c!));
  person(s, ...f.at(-0.8, y0, -1.6), f.turn(0.4, 1), { shirt: 0x5a6a3a, arms: "front" });
  f.box(-0.8, y0 + 0.55, -0.9, 0.7, 0.04, 0.7, 0x6a4a32, "paint", true);
  for (let i = 0; i < 7; i++) {
    const u = u0 + 0.7 + i * 1.3;
    f.box(u, 8.5, -0.2 + (i % 2) * 0.5, 0.01, 1.8, 0.01, 0x1a1a1a);
    f.box(u, 7.55, -0.2 + (i % 2) * 0.5, 0.26, 0.26, 0.26, warm, "lit", true);
  }
  f.glow(uc, 6.8, vf - 0.6, 10, 5, 0xffa860, 0.16);
  f.sign(uc, 4.27, vf + 0.012, uw - 0.6, 0.42, (g, h) => {
    fill(g, "#e4e8ec", 0, 0, 1000, h);
    ink(g, "夜景喫茶 ほしみ", 360, h * 0.56, h * 0.62, "#1a1c22", { weight: 700 });
    ink(g, "YAKEI KISSA HOSHIMI  ·  OPEN — 2:00", 790, h * 0.56, h * 0.28, "#8a6a2a", { max: 400 });
  }, 1024);
  // Roof terrace: glass rail, a string of lamps, a telescope and a couple.
  const yr = y1 + 0.2;
  f.box(uc, yr + 0.55, vf - 0.05, uw, 1.1, 0.03, 0xd8eef8, "glass");
  for (const u of [u0 + 0.05, u1 - 0.05]) f.box(u, yr + 0.55, (-D + vf) / 2, 0.03, 1.1, D + vf, 0xd8eef8, "glass");
  f.box(uc, yr + 1.12, vf - 0.05, uw, 0.05, 0.08, 0xc8ccd2, "alloy");
  for (const u of [u0 + 0.2, uc, u1 - 0.2]) f.box(u, yr + 1.3, vf - 0.2, 0.06, 2.6, 0.06, STEEL, "alloy");
  for (const [a, c] of [[u0 + 0.2, uc], [uc, u1 - 0.2]] as const) {
    const A = f.at(a, yr + 2.55, vf - 0.2),
      B = f.at(c, yr + 2.55, vf - 0.2);
    rope(s, A, B, 0.45, 0x1a1a1a, 0.012);
    for (let k = 1; k < 8; k++) {
      const p = sagAt(A, B, 0.45, k / 8);
      s.kit.box(p[0], p[1] - 0.07, p[2], 0.09, 0.09, 0.09, 0xffe0a0, "lit", 0, 0, true);
    }
  }
  const tp = f.at(1.6, yr, 0.3);
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * Math.PI * 2;
    beam(s, [tp[0] + Math.cos(a) * 0.3, yr, tp[2] + Math.sin(a) * 0.3], [tp[0], yr + 1.1, tp[2]], 0.025, 0x2a2a2e, "alloy");
  }
  f.box(1.6, yr + 1.22, 0.45, 0.12, 0.12, 0.9, 0xe8ecf0, "alloy", true, -0.35);
  person(s, ...f.at(1.6, yr, -0.35), f.turn(0, 1), { shirt: 0x2a2e3a, arms: "front" });
  person(s, ...f.at(-1.4, yr, 0.6), f.turn(0, 1), { shirt: 0xc8a070, arms: "down" });
  person(s, ...f.at(-0.9, yr, 0.55), f.turn(-0.2, 1), { shirt: 0x7a3a5a, arms: "down", hair: 0x3a2214 });
  // Blade sign on a slim mast beside the lounge.
  f.box(5.3, 6.4, -0.2, 0.12, 4.6, 0.12, STEEL, "alloy");
  f.box(5.3, 7.8, 0.3, 0.06, 0.06, 0.9, STEEL, "alloy");
  f.box(5.3, 6.4, 0.55, 0.12, 2.7, 0.72, 0x1a1a1e);
  blade(f, 5.3, 6.4, 0.55, 0.12, 0.66, 2.6, (g, h) => {
    fill(g, "#1a1a1e", 0, 0, 1000, h);
    disc(g, 500, 420, 300, "#ffc24a");
    disc(g, 600, 360, 250, "#1a1a1e");
    inkDown(g, "夜景喫茶", 500, 1200, 800, 700, "#fff0d8", { weight: 700, glow: "#ffc24a", blur: 12 });
    write(g, "CAFÉ", 500, h - 260, 200, "#ffc24a");
  }, 128);
  // Pavement tables, two planters at the ends.
  for (const u of [-2.6, 2.4]) {
    f.box(u, 0.37, 1.5, 0.05, 0.74, 0.05, STEEL, "alloy");
    f.box(u, 0.75, 1.5, 0.6, 0.03, 0.6, 0xe8e4dc, "paint", true);
    f.box(u + 0.1, 0.82, 1.45, 0.08, 0.1, 0.08, 0xf4efe4, "paint", true);
  }
  seat(-2.6, 1.05, 0, 0, 1, 0x3a6ad8);
  seat(-2.6, 1.95, 0, 0, -1, 0xf0b030);
  seat(2.4, 1.05, 0, 0, 1, 0x5a6a3a);
  for (const u of [-4.4, 4.4]) {
    f.box(u, 0.3, 2.05, 0.9, 0.6, 0.3, 0x3a3e46, "alloy");
    s.leaf(...f.at(u, 0.75, 2.05), 0.8, 0.4, 0.26, 0x3a6a3a);
  }
  f.pool(0, 2.0, 0.9, -3.8);
  f.pool(uc, 4, vf + 0.6, -3.4);
  sheen.add(f.at(0, 0.02, 0.5), 0xffb060, 6, 1.6, 0.5);
  sheen.add(f.at(uc, 0.02, 1.8), GOLD, 5, 0.7, 0.4);
  // The tower behind, set back past the terrace.
  s.skyline.add(FACADE + D + 6.4, 0, 13, 12.8, 46, w, 0x2a3240, 4);
  s.skyline.add(FACADE + D + 6.4, 46, 13, 13.2, 0.8, w + 0.4, 0xffd8a0, 2);
}

// Neighbours. massing() fills each block from the facade inwards, so their
// shopfronts stand proud of it toward the square.

// West corner: 花 はなよみ, a florist with buckets on tiered stands.
function florist(s: Square, sheen: Sheen) {
  massing(s, -1, -1.6, 7.4, 12.4, 0x3e3a38, { trim: 0x8a8478, bay: 1.6, lit: 0.25 });
  const f = shopFrame(s, -1, 2.9);
  f.box(0, 1.4, 0.02, 6.8, 2.4, 0.04, 0xfff4e4, "lit");
  for (const u of [-3.4, -1.1, 1.1, 3.4]) f.box(u, 1.4, 0.06, 0.06, 2.4, 0.04, 0x2a2e2a);
  for (let i = 0; i < 11; i++) s.leaf(...f.at(-3.0 + i * 0.6, 0.5 + (i % 3) * 0.55, 0.1), 0.32, 0.4, 0.06, pick([0x3a6a3a, 0xe8607a, 0xf0c040, 0xf4efe4], i));
  f.box(0, 2.8, 0.6, 7.4, 0.06, 1.2, 0x2a5a3a, "paint", false, 0.25);
  for (let k = 0; k < 9; k++) f.box(-3.3 + k * 0.82, 2.58, 1.17, 0.41, 0.2, 0.02, k % 2 ? 0xf4efe4 : 0x2a5a3a, "paint", false, 0.25);
  f.box(0, 3.25, 0.05, 5.2, 0.42, 0.06, 0x1e2a22);
  f.sign(0, 3.25, 0.087, 5.0, 0.38, (g, h) => {
    fill(g, "#1e2a22", 0, 0, 1000, h);
    ink(g, "花", 90, h * 0.52, h * 0.78, "#ffd0dc", { serif: true, weight: 900 });
    ink(g, "はなよみ", 330, h * 0.52, h * 0.6, "#f4efe4", { serif: true });
    ink(g, "FLOWERS & GREEN  ·  夜も営業", 760, h * 0.54, h * 0.3, "#bfe8c8", { max: 420 });
  }, 512);
  const blooms = [0xe8405a, 0xf0c040, 0xf4efe4, 0xff8ab0, 0x9a4ad8, 0xff7a2a];
  for (const [k, top, v] of [[0, 0.9, 0.35], [1, 0.6, 0.75], [2, 0.3, 1.15]] as const) {
    f.box(0, top / 2, v, 4.0, top, 0.38, 0x5a4a3a);
    const n = s.low ? 4 : 6;
    for (let i = 0; i < n; i++) {
      const u = -1.65 + (i * 3.3) / (n - 1);
      f.box(u, top + 0.14, v, 0.26, 0.28, 0.26, 0x3a3e46, "alloy", true);
      s.leaf(...f.at(u, top + 0.5, v), 0.34, 0.36, 0.3, pick(blooms, i + k * 2));
      s.leaf(...f.at(u + 0.08, top + 0.34, v + 0.05), 0.26, 0.2, 0.24, 0x3a6a3a);
    }
  }
  person(s, ...f.at(2.7, 0, 0.8), f.turn(-0.4, 1), { shirt: 0xf4efe4, pants: 0x2a5a3a, arms: "front", hair: 0x3a2214 });
  f.box(-3.0, 0.3, 0.6, 0.6, 0.6, 0.6, 0xc8b8a0, "paint", true);
  s.leaf(...f.at(-3.0, 1.0, 0.6), 0.7, 0.9, 0.6, 0x2f5a44);
  f.pool(0, 2.4, 1.0, -3);
  sheen.add(f.at(0, 0.02, 1.4), 0xfff0d8, 4, 1.2, 0.35);
}

const TENANTS = [
  ["坂上法律事務所", "#1f2a4a"],
  ["歯科 しらとり", "#2a8a7a"],
  ["Studio NOVA", "#141414"],
  ["英会話 オリーブ", "#5a8a2a"],
  ["税理士 森田", "#4a3a2a"],
  ["ヨガ 月光", "#7a3aa8"],
  ["中野デザイン", "#c84a2a"],
  ["整体 ふじ", "#2a5ac8"],
] as const;
const tenantStack =
  (offset: number): Draw =>
  (g, h) => {
    fill(g, "#e8ecf0", 0, 0, 1000, h);
    const n = TENANTS.length,
      cell = h / n;
    for (let i = 0; i < n; i++) {
      const [name, color] = pick(TENANTS, i + offset);
      panel(g, 50, i * cell + 40, 900, cell - 80, 70, color);
      inkDown(g, name, 500, i * cell + cell * 0.14, (cell * 0.72) / Array.from(name).length, Math.min(620, (cell * 0.66) / Array.from(name).length), "#ffffff", { weight: 700 });
      write(g, `${8 - i}F`, 500, i * cell + cell - 140, 120, "#ffffff");
    }
  };

// West end: an office lobby with a revolving door, a screen and a tenant stack.
function officeWest(s: Square, screens: Screens, sheen: Sheen) {
  massing(s, -1, 18.6, 32.4, 26, 0x2a3038, { trim: 0x6a7280, bay: 1.5, lit: 0.1, boxes: 3 });
  const f = shopFrame(s, -1, 25.5);
  f.box(0, 1.75, 0.02, 12.6, 3.3, 0.04, 0xdff0ff, "lit");
  for (let u = -6.0; u <= 6.01; u += 1.5) f.box(u, 1.75, 0.06, 0.08, 3.3, 0.05, 0x8a9098, "alloy");
  f.box(0, 0.75, 0.06, 12.6, 0.06, 0.05, 0x8a9098, "alloy");
  const door = (h: number, r: number, c: number, finish: Finish, y: number) => f.box(0, y, 0.5, 2 * r, h, 2 * r, c, finish, true);
  door(2.5, 0.75, 0xd8eef8, "glass", 1.3);
  door(0.12, 0.8, 0x8a9098, "alloy", 2.6);
  const [dx, , dz] = f.at(0, 0, 0.5);
  for (const k of [0.25, 0.75]) s.kit.box(dx, 1.3, dz, 1.46, 2.4, 0.03, 0xb8bcc2, "glass", 0, f.ry + k * Math.PI);
  f.box(0, 1.3, 0.5, 0.06, 2.4, 0.06, 0x8a9098, "alloy");
  f.box(0, 3.3, 0.6, 4.8, 0.12, 1.2, 0xc8ccd2, "alloy");
  f.box(0, 3.235, 0.6, 4.6, 0.01, 1.1, 0xf4f8ff, "lit");
  f.box(0, 4.6, 0.3, 6.2, 1.8, 0.08, STEEL, "alloy");
  screens.add(...f.at(0, 4.6, 0.35), 6.0, 1.6, f.ry, 3);
  f.glow(0, 4.6, 0.9, 7, 2.2, 0x6ad8ff, 0.14);
  f.box(-6.3, 9.0, 0.6, 0.14, 12.2, 0.9, 0xc8ccd2, "alloy");
  f.box(-6.3, 9.0, 0.08, 0.1, 0.1, 0.2, STEEL, "alloy");
  blade(f, -6.3, 9.0, 0.6, 0.14, 0.86, 12, tenantStack(0), 96);
  f.pool(0, 3, 1.2, 4.2);
  sheen.add(f.at(0, 0.02, 1.2), 0xbfe8ff, 6, 1.4, 0.45);
}

const neonArt: Draw = (g, h) => {
  fill(g, "#0e0c12", 0, 0, 1000, h);
  const tube = (color: string, path: (g: CanvasRenderingContext2D) => void) => {
    g.save();
    g.strokeStyle = color;
    g.shadowColor = color;
    g.shadowBlur = 30 * g.getTransform().a;
    g.lineWidth = 14;
    g.lineCap = "round";
    g.beginPath();
    path(g);
    g.stroke();
    g.lineWidth = 5;
    g.strokeStyle = "#ffffff";
    g.stroke();
    g.restore();
  };
  // A cat, a cocktail glass, a heart, a wave: the shop's stock in trade.
  tube("#ff3d9a", (p) => {
    p.moveTo(110, 300);
    p.lineTo(130, 120);
    p.lineTo(190, 190);
    p.lineTo(260, 190);
    p.lineTo(320, 120);
    p.lineTo(340, 300);
    p.quadraticCurveTo(225, 400, 110, 300);
  });
  tube("#5ae8ff", (p) => {
    p.moveTo(420, 120);
    p.lineTo(600, 120);
    p.lineTo(510, 250);
    p.closePath();
    p.moveTo(510, 250);
    p.lineTo(510, 360);
    p.moveTo(450, 370);
    p.lineTo(570, 370);
  });
  tube("#ffc24a", (p) => {
    p.moveTo(780, 360);
    p.bezierCurveTo(640, 240, 700, 110, 780, 190);
    p.bezierCurveTo(860, 110, 920, 240, 780, 360);
  });
  tube("#7aff9a", (p) => {
    p.moveTo(90, 60);
    for (let x = 90; x <= 910; x += 10) p.lineTo(x, 60 + 14 * Math.sin(x * 0.03));
  });
};

// East corner: ネオン工房 ひかり堂, a glass vitrine where a craftsman bends
// tubes in front of finished pieces.
function neonWorkshop(s: Square, sheen: Sheen) {
  massing(s, 1, -1.6, 7.4, 10.4, 0x3a2e34, { trim: 0x5a4a50, bay: 1.7, lit: 0.3 });
  const f = shopFrame(s, 1, 2.9),
    d = 1.0,
    top = 2.7;
  f.box(0, top / 2, 0.02, 7.0, top, 0.04, 0x0e0c12);
  f.sign(0, 1.4, 0.045, 6.6, 2.6, neonArt, 512);
  for (const u of [-3.55, 3.55]) f.box(u, top / 2, d / 2, 0.1, top, d, 0x2a2a30, "alloy");
  f.box(0, top + 0.05, d / 2, 7.2, 0.1, d + 0.06, 0x2a2a30, "alloy");
  f.box(0, 0.2, d / 2, 7.0, 0.4, d, 0x2a2a30);
  f.box(0, (top + 0.4) / 2, d, 7.0, top - 0.4, 0.03, 0xd8eef8, "glass");
  f.box(0, top - 0.04, d / 2, 6.8, 0.02, d - 0.1, 0xf4f8ff, "lit");
  // Bench, the craftsman, the burner and a half-bent tube.
  f.box(1.6, 1.25, 0.32, 1.9, 0.05, 0.5, 0x5a4a3a);
  for (const u of [0.75, 2.45]) f.box(u, 0.81, 0.32, 0.05, 0.82, 0.45, STEEL, "alloy");
  person(s, ...f.at(1.4, 0.4, 0.72), f.turn(0, -1), { shirt: 0x2a3a4a, arms: "front", hat: 0x1a1a1a });
  f.box(1.9, 1.33, 0.3, 0.1, 0.12, 0.1, 0x8a9098, "alloy");
  f.box(1.9, 1.42, 0.3, 0.05, 0.05, 0.05, 0xc8f0ff, "lit");
  f.box(1.55, 1.42, 0.28, 0.6, 0.025, 0.025, PINK, "lit");
  f.glow(1.9, 1.45, 0.45, 0.8, 0.8, 0x9adfff, 0.5);
  f.box(-2.0, 2.0, 0.5, 0.9, 0.02, 0.02, CYAN, "lit");
  f.box(-2.0, 1.6, 0.5, 0.02, 0.8, 0.02, CYAN, "lit");
  f.box(0, top + 0.37, d + 0.03, 6.0, 0.5, 0.06, 0x0e0c12);
  f.sign(0, top + 0.37, d + 0.066, 5.8, 0.44, (g, h) => {
    fill(g, "#0e0c12", 0, 0, 1000, h);
    ink(g, "ネオン工房", 300, h * 0.54, h * 0.62, "#ffe0f0", { weight: 900, glow: "#ff3d9a", blur: 12 });
    ink(g, "ひかり堂", 720, h * 0.54, h * 0.62, "#e0fbff", { weight: 700, glow: "#5ae8ff", blur: 12 });
  }, 512);
  f.glow(0, 1.6, d + 0.4, 7.5, 2.8, PINK, 0.16);
  f.pool(0, 2, d + 0.4, -3.2);
  sheen.add(f.at(-1.5, 0.02, 1.4), PINK, 5, 0.8, 0.6);
  sheen.add(f.at(1.5, 0.02, 1.4), CYAN, 5, 0.8, 0.6);
}

// East end: a 24-hour corner store under an office tower and its tenant stack.
function officeEast(s: Square, sheen: Sheen) {
  massing(s, 1, 18.6, 32.4, 32, 0x2e3440, { trim: 0x7a8494, bay: 1.4, lit: 0.15, boxes: 3 });
  const f = shopFrame(s, 1, 25.5),
    d = 0.9,
    top = 3.0;
  f.box(0, top / 2, 0.02, 9.6, top, 0.04, 0xf8fbff, "lit");
  f.sign(-0.2, 1.4, 0.045, 9.0, 1.8, (g, h) => {
    fill(g, "#f8fbff", 0, 0, 1000, h);
    for (let r = 0; r < 4; r++) {
      fill(g, "#c8ccd2", 0, 40 + r * (h / 4), 1000, 8);
      for (let i = 0; i < 46; i++) fill(g, pick(SLEEVES, i * 7 + r), 12 + i * 21.5, 40 + r * (h / 4) - 34, 15, 34);
    }
  }, 512);
  for (const u of [-4.8, 4.8]) f.box(u, top / 2, d / 2, 0.1, top, d, 0xd8dce2, "alloy");
  f.box(0, top + 0.05, d / 2, 9.8, 0.1, d + 0.06, 0xd8dce2, "alloy");
  f.box(0, 0.12, d / 2, 9.6, 0.24, d, 0x8a9098, "alloy");
  f.box(0, (top + 0.24) / 2, d, 9.6, top - 0.24, 0.03, 0xe8f6ff, "glass");
  for (const u of [-2.4, 0, 2.4]) f.box(u, (top + 0.24) / 2, d + 0.02, 0.06, top - 0.24, 0.05, 0xd8dce2, "alloy");
  f.box(0, top + 0.3, d + 0.03, 9.8, 0.5, 0.06, 0xf4f8ff, "lit");
  f.sign(0, top + 0.3, d + 0.066, 9.6, 0.44, (g, h) => {
    fill(g, "#f4f8ff", 0, 0, 1000, h);
    fill(g, "#2aa84a", 0, h * 0.68, 1000, h * 0.14);
    fill(g, "#2a5ac8", 0, h * 0.84, 1000, h * 0.16);
    ink(g, "まちかどストア", 330, h * 0.36, h * 0.46, "#1a1c22", { weight: 900 });
    ink(g, "24h  ·  MACHIKADO STORE", 780, h * 0.38, h * 0.22, "#2a5ac8", { weight: 700 });
  }, 512);
  person(s, ...f.at(1.2, 0.24, 0.45), f.turn(0, 1), { shirt: 0x2a5ac8, arms: "front" });
  person(s, ...f.at(-1.0, 0, 1.4), f.turn(0.6, 1), { shirt: 0x8a3a2a, arms: "down" });
  f.box(-1.25, 0.7, 1.4, 0.24, 0.32, 0.14, 0xf4f8ff);
  f.box(6.3, 9.0, 0.6, 0.14, 12.2, 0.9, 0xc8ccd2, "alloy");
  f.box(6.3, 9.0, 0.08, 0.1, 0.1, 0.2, STEEL, "alloy");
  blade(f, 6.3, 9.0, 0.6, 0.14, 0.86, 12, tenantStack(4), 96);
  f.pool(0, 3, 1.2, 4.4);
  sheen.add(f.at(0, 0.02, 1.2), 0xf4f8ff, 7, 1.6, 0.4);
}

const roofNeon =
  (k: number): Draw =>
  (g, h) => {
    fill(g, "#0a0c12", 0, 0, 1000, h);
    if (k > 0) {
      ink(g, "SAKAUE", 300, h * 0.5, h * 0.62, "#e0fbff", { weight: 900, glow: "#5ae8ff", blur: 16 });
      ink(g, "坂上タワー", 760, h * 0.5, h * 0.5, "#fff0c8", { weight: 700, glow: "#ffc24a", blur: 14 });
    } else {
      ink(g, "中野", 220, h * 0.5, h * 0.62, "#ffe0f0", { weight: 900, glow: "#ff3d9a", blur: 16 });
      ink(g, "NAKANO GATE", 650, h * 0.52, h * 0.4, "#ffffff", { weight: 700, glow: "#ff3d9a", blur: 12 });
    }
  };

// 空中回廊: past a steel-and-glass parapet the avenue crosses a side street
// under a circular skywalk on V columns, with lifts, a stair and towers.
function e30Vista(s: Square, screens: Screens) {
  const b = s.kit,
    y0 = LOW,
    glass = 0xcfeaf4;
  // Parapet with a pink LED under the rail; retaining wall with cyan fins.
  b.box(0, 0.15, 32.2, 28.4, 0.3, 0.4, GRANITE);
  b.box(0, 0.86, 32.2, 28.2, 1.1, 0.03, glass, "glass");
  for (let x = -14; x <= 14.01; x += 2) b.box(x, 0.86, 32.2, 0.06, 1.12, 0.08, STEEL, "alloy");
  b.box(0, 1.44, 32.2, 28.5, 0.06, 0.14, STEEL, "alloy");
  b.box(0, 1.4, 32.12, 28.3, 0.02, 0.02, PINK, "lit");
  b.box(0, -1.5, 32.56, 140, 3, 0.32, 0x2a2e36);
  for (let x = -69; x <= 69; x += s.low ? 6 : 3) b.box(x, -1.5, 32.75, 0.06, 2.6, 0.06, CYAN, "lit");
  b.box(0, -0.02, 32.73, 140, 0.04, 0.02, 0xf4f8ff, "lit");
  // Kerbs, a guard rail with a gap at the zebra, the zebra itself.
  b.box(0, y0 + 0.06, 35.9, 140, 0.12, 0.2, 0x6a6c72);
  for (const side of [-1, 1]) {
    b.box(side * 43.5, y0 + 0.06, 46.1, 73, 0.12, 0.2, 0x6a6c72);
    b.box(side * 7.1, y0 + 0.06, 103, 0.2, 0.12, 114, 0x6a6c72);
  }
  for (const [x0, x1] of [[-60, -12.4], [-7.6, 60]] as const) {
    b.box((x0 + x1) / 2, y0 + 0.72, 35.72, x1 - x0, 0.22, 0.05, 0xe8ecf0, "alloy");
    for (let x = x0; x <= x1 + 0.01; x += s.low ? 4 : 2) b.box(x, y0 + 0.4, 35.72, 0.07, 0.8, 0.07, 0xc8ccd2, "alloy");
  }
  for (let z = 36.5; z < 45.8; z += 0.9) b.box(-10, y0 + 0.008, z, 4, 0.006, 0.45, 0xe8e8e4);
  // The side street running away from the avenue.
  b.box(0, y0 + 0.005, 103, 14, 0.006, 114, 0x24262a, "asphalt");
  for (const x of [-0.12, 0.12]) b.box(x, y0 + 0.011, 103, 0.1, 0.004, 113, 0xe8b830);
  for (const x of [-3.5, 3.5]) for (let z = 50; z < 158; z += 8) b.box(x, y0 + 0.011, z, 0.12, 0.004, 3, 0xe8e8e4);
  b.box(-3.5, y0 + 0.011, 46.8, 7, 0.004, 0.45, 0xe8e8e4);
  // Street lamps on both pavements.
  for (const [x, z, dir] of [[-34, 34.6, 1], [-11, 34.6, 1], [11, 34.6, 1], [34, 34.6, 1], [-34, 47.4, -1], [34, 47.4, -1], [-11, 47.4, -1], [11, 47.4, -1]] as const) {
    b.box(x, y0 + 4.5, z, 0.2, 9, 0.2, STEEL, "alloy");
    b.box(x, y0 + 8.9, z + dir * 1.1, 0.14, 0.14, 2.2, STEEL, "alloy");
    b.box(x, y0 + 8.78, z + dir * 2.0, 0.5, 0.12, 0.8, 0x3a3e46, "alloy");
    b.box(x, y0 + 8.71, z + dir * 2.0, 0.4, 0.02, 0.6, 0xf4f8ff, "lit");
    b.glow(x, y0 + 8.6, z + dir * 2.0, 3, 1.4, 0xe8f4ff, 0.2);
    s.pool(x, y0 + 8.6, z + dir * 2.0, 7);
  }
  // Ring skywalk round the crossing: deck, girder, glass, LED edges.
  const cz = 50,
    Rm = 9.9,
    top = 3.2,
    n = s.low ? 32 : 48;
  for (let i = 0; i < n; i++) {
    const a = ((i + 0.5) / n) * Math.PI * 2,
      ca = Math.cos(a),
      sa = Math.sin(a),
      ry = Math.atan2(-ca, -sa),
      at = (r: number): [number, number] => [ca * r, cz + sa * r],
      w = ((Math.PI * 2 * (Rm + 1.2)) / n) * 1.01;
    const [x, z] = at(Rm),
      [xo, zo] = at(Rm + 1.2),
      [xi, zi] = at(Rm - 1.2);
    b.box(x, top - 0.15, z, w, 0.3, 2.4, 0xd8dce2, "alloy", 0, ry);
    b.box(x, top - 0.65, z, w * 0.9, 0.7, 1.2, 0x3a3e46, "alloy", 0, ry);
    b.box(x, top - 1.005, z, w * 0.9, 0.01, 0.5, 0xf4f8ff, "lit", 0, ry);
    for (const [px, pz, c] of [[xo, zo, CYAN], [xi, zi, PINK]] as const) {
      b.box(px, top + 0.55, pz, w, 1.1, 0.03, glass, "glass", 0, ry);
      b.box(px, top + 1.13, pz, w, 0.05, 0.08, 0xc8ccd2, "alloy", 0, ry);
      b.box(px, top - 0.2, pz, w, 0.06, 0.03, c, "lit", 0, ry);
    }
  }
  for (const deg of [-15, 45, 135, 195]) {
    const a = (deg * Math.PI) / 180,
      bx = Math.cos(a) * (Rm + 0.8),
      bz = cz + Math.sin(a) * (Rm + 0.8);
    b.box(bx, y0 + 0.15, bz, 1.0, 0.3, 1.0, GRANITE);
    for (const e of [-0.1, 0.1]) beam(s, [bx, y0 + 0.3, bz], [Math.cos(a + e) * (Rm + 0.5), top - 1.0, cz + Math.sin(a + e) * (Rm + 0.5)], 0.32, STEEL, "alloy");
  }
  // Lifts at the back corners with short bridges; a stair down to the east.
  for (const side of [-1, 1]) {
    const lx = side * 9.6,
      lz = 59.6,
      h = top + 3.0 - y0;
    b.box(lx, y0 + h / 2, lz, 1.7, h, 1.7, glass, "glass");
    for (const [ex, ez] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) b.box(lx + ex * 0.85, y0 + h / 2, lz + ez * 0.85, 0.12, h, 0.12, STEEL, "alloy");
    b.box(lx, y0 + h + 0.15, lz, 1.9, 0.3, 1.9, STEEL, "alloy");
    b.box(lx, y0 + h - 0.1, lz, 1.92, 0.06, 1.92, CYAN, "lit");
    const [ex, ez] = [side * 7.85, 57.85],
      dx = ex - lx,
      dz = ez - lz,
      len = Math.hypot(dx, dz),
      ry = Math.atan2(-dz, dx);
    b.box((lx + ex) / 2, top - 0.15, (lz + ez) / 2, len, 0.3, 1.8, 0xd8dce2, "alloy", 0, ry);
    for (const e of [-0.9, 0.9]) {
      const ox = (-dz / len) * e,
        oz = (dx / len) * e;
      beam(s, [lx + ox, top + 1.1, lz + oz], [ex + ox, top + 1.1, ez + oz], 0.05, 0xc8ccd2, "alloy");
    }
  }
  lifts(s, [[-9.6, 59.6], [9.6, 59.6]], y0, top);
  const steps = 26,
    run = 10.5,
    sx = Rm + 1.2;
  for (let i = 0; i < steps; i++) {
    const x = sx + ((i + 0.5) * run) / steps,
      y = top - ((i + 1) * (top - y0)) / steps;
    b.box(x, y + 0.04, 49.6, run / steps + 0.02, 0.08, 2.0, 0xd8dce2, "alloy");
  }
  for (const z of [48.55, 50.65]) {
    beam(s, [sx, top - 0.2, z], [sx + run, y0 + 0.1, z], 0.14, STEEL, "alloy");
    beam(s, [sx, top + 0.95, z], [sx + run, y0 + 1.0, z], 0.05, 0xc8ccd2, "alloy");
  }
  // The skywalk's name, hung under the near edge.
  for (const x of [-2.4, 2.4]) b.rod(x, 2.8, 39.3, 0.015, 0.2, 0x8a9098);
  b.box(0, 2.4, 39.3, 6.0, 0.6, 0.12, STEEL, "alloy");
  s.sign(0, 2.4, 39.232, 5.8, 0.52, Math.PI, (g, h) => {
    fill(g, "#0e1016", 0, 0, 1000, h);
    ink(g, "空中回廊", 280, h * 0.52, h * 0.64, "#e0fbff", { weight: 900, glow: "#5ae8ff", blur: 12 });
    ink(g, "SKY CORRIDOR", 720, h * 0.54, h * 0.38, "#ffe0f0", { weight: 700, glow: "#ff3d9a", blur: 10 });
  }, 1024);
  b.glow(0, 2.4, 38.9, 7, 1.4, CYAN, 0.14);
  // The skyline: glass towers with lit crowns and beacons, neon podiums.
  for (const [x, z, w, d, h, c, st] of [
    [-24, 62, 16, 16, 120, 0x26303e, 3],
    [25, 64, 16, 18, 96, 0x2a3442, 4],
    [-16, 122, 20, 20, 180, 0x2c3644, 0],
    [18, 140, 22, 22, 200, 0x26303e, 3],
    [-52, 110, 20, 18, 140, 0x2a3240, 4],
    [56, 118, 22, 20, 150, 0x2e3644, 0],
    [2, 230, 30, 26, 260, 0x26303e, 3],
  ] as const) {
    // Lit office floors on every body; st only picks the thin LED lines up
    // the two front corners (3 cyan tube, 4 pink pulse) for variety.
    tower(s, x, z, w, d, h, c, 0, st === 4 ? 0xff8ac8 : 0xbfe8ff);
    if (st) for (const e of [-1, 1]) s.skyline.add(x + (e * w) / 2, y0, z - d / 2, 0.5, h, 0.5, st === 4 ? PINK : CYAN, st);
    if (h >= 140) beacon(s, x, y0 + h + 6.2, z);
  }
  const k = s.skyline;
  for (const side of [-1, 1]) {
    const px = side * 68;
    k.add(px, y0, 72, 40, 16, 34, 0x2a2e38, 0);
    k.add(px, y0 + 16, 72, 40.4, 0.6, 34.4, side > 0 ? 0x5ae8ff : 0xff3d9a, 2);
    const sx2 = side * 62;
    for (const e of [-6, 6]) b.box(sx2 + e, y0 + 16.9, 55.6, 0.2, 1.8, 0.2, STEEL, "alloy");
    b.box(sx2, y0 + 19.4, 55.6, 14.4, 3.4, 0.2, STEEL, "alloy");
    s.sign(sx2, y0 + 19.4, 55.492, 14, 3.2, Math.PI, roofNeon(side), 512);
    b.glow(sx2, y0 + 19.4, 54.8, 18, 5, side > 0 ? CYAN : PINK, 0.12);
  }
  // Both LED screens hang in a dark cabinet a little proud of the wall, with
  // a thin lit sill under it.
  screens.add(60, y0 + 8, 54.28, 14, 8, Math.PI, 1);
  screens.add(18, y0 + 40, 128.28, 14, 9, Math.PI, 2);
  for (const [x, y, z, w, h] of [
    [60, y0 + 8, 54.7, 14, 8],
    [18, y0 + 40, 128.7, 14, 9],
  ] as const) {
    k.add(x, y - h / 2 - 0.4, z, w + 0.8, h + 0.8, 0.6, 0x14171e, 1);
    k.add(x, y - h / 2 - 0.55, z - 0.05, w + 1.0, 0.15, 0.7, 0xbfe8ff, 2);
  }
  for (const side of [-1, 1])
    for (let i = 0; i < 4; i++) {
      const x = side * (34 + (i % 2) * 6),
        z = 60 + i * 14,
        h = 18 + (i % 3) * 8;
      k.add(x, y0, z, 10, h, 10, pick([0x2e3440, 0x343a46, 0x2a303c], i), 0);
      if (i % 2) k.add(x - side * 5, y0, z - 5, 0.4, h, 0.4, CYAN, 3);
    }
}

/** E30 Nakano-sakaue: the neon office crossroads at night. */
export function nakanoSakaue(s: Square) {
  const sheen = new Sheen(),
    spin = new Spinner(),
    screens = new Screens();
  e30Canopy(s);
  e30Back(s);
  e30Sides(s);
  e30Island(s);
  recordShop(s, spin, sheen);
  nightCafe(s, sheen);
  florist(s, sheen);
  officeWest(s, screens, sheen);
  neonWorkshop(s, sheen);
  officeEast(s, sheen);
  e30Vista(s, screens);
  sheen.add([0, 0.02, 8.2], GOLD, 6, 2.2, 0.45);
  sheen.add([0, 0.02, 2.0], CYAN, 4, 2.4, 0.35);
  for (const side of [-1, 1]) sheen.add([side * 13.6, 0.02, 15], side < 0 ? PINK : CYAN, 14, 0.25, 0.4);
  traffic(
    s,
    [
      { axis: "x", at: 37.2, dir: 1, speed: 15, n: 3, from: -110, span: 220 },
      { axis: "x", at: 39.4, dir: 1, speed: 12.5, n: 3, from: -110, span: 220 },
      { axis: "x", at: 42.6, dir: -1, speed: 16, n: 3, from: -110, span: 220 },
      { axis: "x", at: 44.8, dir: -1, speed: 18.5, n: 3, from: -110, span: 220 },
      // Keep-left: outbound on the east half, a queue at the stop line on the west.
      { axis: "z", at: 5.2, dir: 1, speed: 11, n: 2, from: 47, span: 110 },
      { axis: "z", at: 1.8, dir: 1, speed: 12.5, n: 2, from: 47, span: 110 },
      { axis: "z", at: -1.8, dir: -1, speed: 0, n: 3, from: 47.4, span: 0, gap: 6.3 },
      { axis: "z", at: -5.2, dir: -1, speed: 0, n: 2, from: 47.4, span: 0, gap: 6.8 },
    ],
    [0x101216, 0xe8ecf0, 0x1a2a4a, 0x8a9098, 0xb81a2a, 0x2a2e36],
    { trails: true, taxis: true },
  );
  sheen.build(s);
  spin.build(s);
  screens.build(s);
  // Office workers cut across the square; riders circle the skywalk.
  s.walk([[-11.5, 6], [11.5, 6], [11.8, 26.5], [-11.8, 26.5]], s.low ? 4 : 8, 0, 1.35);
  for (const side of [-1, 1])
    s.walk([[side * 2, 1.8], [side * 12, 6.5], [side * 12.4, 29], [side * 5.2, 29], [side * 4.8, 8.2]], s.low ? 2 : 4, 0, 1.3);
  s.walk(Array.from({ length: 16 }, (_, i) => [Math.cos((i / 16) * Math.PI * 2) * 9.8, 50 + Math.sin((i / 16) * Math.PI * 2) * 9.8] as [number, number]), s.low ? 3 : 6, 3.2, 1.1);
  s.walk([[-60, 33.6], [60, 33.6], [60, 34.3], [-60, 34.3]], s.low ? 2 : 5, LOW, 1.3);
  for (const side of [-1, 1]) s.walk([[side * 8.4, 46.9], [side * 60, 46.9], [side * 60, 47.9], [side * 8.4, 47.9]], s.low ? 1 : 2, LOW, 1.2);
}
