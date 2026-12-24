import * as T from "three";
import { fill, frontage, roundel, vertical, write, type Draw, type Square } from "./arrivalSquare.ts";

// Street squares on the Iidabashi branch: Iidabashi (Y13 in golden light, E06
// at blue hour, the same canal basin), Ushigome-kagurazaka (E05) and
// Ushigome-yanagichō (E04), both at night. Same frame as arrivalSquare.ts: the
// stair landing is the origin and the square opens toward +Z. |x| < 14,
// 0 < z < 32 stays clear apart from the solid island |x| < 3.6, 9 < z < 19;
// beyond z = 32.4 the night ground drops to y = -3. finish() adds sky, ground,
// crowd, Kit batches and the sign atlas; these builders add geometry, signs,
// walkers and tickers. Shops, shrines, bridges, trams and names are invented.

const GATE = 2.6,
  LOW = -3,
  CANAL = 18;
const OEDO = "#c91359",
  YURAKU = "#b68a3f";
type Front = ReturnType<typeof frontage>;
type P3 = readonly [number, number, number];
const rnd = (i: number, k = 0) => {
  const q = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453;
  return q - Math.floor(q);
};
const pick = <V,>(list: readonly V[], i: number): V => list[Math.abs(Math.round(i)) % list.length]!;

// ---------------------------------------------------------------------------
// Shaders in the square's own frame, matching the host's haze.
const NOISE = `
float hash(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);}`;
const LOCAL = "camL=(inverse(modelMatrix)*vec4(cameraPosition,1.)).xyz;";
const haze = (day: boolean) => `
vec3 haze(vec3 c,vec3 p){
  float f=(1.-exp(-distance(p,camL)*${day ? ".0088" : ".0098"}))*exp(-max(p.y,0.)*.0045);
  return mix(c,${day ? "vec3(1.02,.69,.46)" : "vec3(.05,.088,.165)"},f*.9);
}`;

// Moving bodies: sun and sky by day, moonlit rim by night.
function liveMaterial(day: boolean, double = false) {
  return new T.ShaderMaterial({
    side: double ? T.DoubleSide : T.FrontSide,
    vertexShader: `
      varying vec3 lp,nL,col,camL;
      void main(){
        vec4 l=instanceMatrix*vec4(position,1.);
        lp=l.xyz; col=instanceColor; nL=normalize(mat3(instanceMatrix)*normal);
        ${LOCAL}
        gl_Position=projectionMatrix*viewMatrix*modelMatrix*l;
      }`,
    fragmentShader: `
      varying vec3 lp,nL,col,camL;
      ${haze(day)}
      void main(){
        vec3 N=normalize(nL); if(!gl_FrontFacing) N=-N;
        vec3 V=normalize(camL-lp);
        float rim=pow(1.-max(dot(V,N),0.),3.);
        vec3 L=normalize(vec3(1.,.36,-1.42));
        vec3 c=${
          day
            ? "col*(vec3(.46,.44,.5)*(.7+.3*N.y)+vec3(1.9,1.25,.72)*max(dot(N,L),0.))+vec3(1.,.7,.45)*rim*.16"
            : "col*(vec3(.12,.15,.23)+.16*max(N.y,0.)+vec3(.26,.3,.38)*max(.4-N.y*.3,0.))+vec3(.25,.42,.6)*rim*.4"
        };
        gl_FragColor=vec4(haze(c,lp),1.);
        #include <colorspace_fragment>
      }`,
  });
}

// Canal water: analytic ripples reflect the sky, the rail bridge deck and
// piers, and streak the listed lamps.
type Quad = readonly [number, number, number, number, number];
function water(s: Square, quads: readonly Quad[], lights: readonly P3[], bridge: { z: number; y0: number; y1: number }) {
  const pos: number[] = [],
    index: number[] = [];
  quads.forEach(([x0, x1, z0, z1, y], i) => {
    pos.push(x0, y, z0, x1, y, z0, x1, y, z1, x0, y, z1);
    index.push(i * 4, i * 4 + 2, i * 4 + 1, i * 4, i * 4 + 3, i * 4 + 2);
  });
  const g = new T.BufferGeometry();
  g.setAttribute("position", new T.Float32BufferAttribute(pos, 3));
  g.setIndex(index);
  const day = s.day,
    v = (n: number) => n.toFixed(2);
  const glints = lights
    .map(([x, y, z]) => `c+=lc*pow(max(dot(R,normalize(vec3(${v(x)},${v(y)},${v(z)})-lp)),0.),${s.low ? "160." : "380."});`)
    .join("\n");
  const material = new T.ShaderMaterial({
    uniforms: { time: s.time },
    vertexShader: `varying vec3 lp,camL;
      void main(){ lp=position; ${LOCAL} gl_Position=projectionMatrix*viewMatrix*modelMatrix*vec4(position,1.); }`,
    fragmentShader: `
      uniform float time;
      varying vec3 lp,camL;
      ${NOISE}
      ${haze(day)}
      float wave(vec2 p){
        return (noise(p*vec2(.5,1.4)+vec2(0.,time*.4))-.5)*.08+(noise(p*vec2(2.2,3.1)-vec2(time*.7,0.))-.5)*.03
          ${s.low ? "" : "+(noise(p*6.5+vec2(time*.9,-time*.6))-.5)*.012"};
      }
      vec3 sky(vec3 R){
        float h=max(R.y,0.);
        return ${day ? "mix(vec3(1.2,.74,.44),vec3(.42,.52,.78),smoothstep(.02,.6,h))" : "mix(vec3(.22,.26,.46),vec3(.02,.04,.1),smoothstep(0.,.5,h))"};
      }
      void main(){
        vec2 p=lp.xz, e=vec2(.05,0.);
        float h0=wave(p);
        vec3 n=normalize(vec3(h0-wave(p+e.xy),.05,h0-wave(p+e.yx)));
        vec3 V=normalize(lp-camL), R=reflect(V,n);
        float fres=.04+.96*pow(1.-max(dot(-V,n),0.),5.);
        vec3 env=sky(R);
        if(R.z>.01&&lp.z<${v(bridge.z)}){
          vec3 h=lp+R*((${v(bridge.z)}-lp.z)/R.z);
          float deck=step(${v(bridge.y0)},h.y)*step(h.y,${v(bridge.y1)});
          float pier=step(h.y,${v(bridge.y0)})*step(abs(abs(h.x)-17.),1.1);
          env=mix(env,${day ? "vec3(.2,.26,.27)" : "vec3(.03,.04,.06)"},max(deck,pier));
          ${day ? "" : `env+=vec3(1.2,.95,.6)*step(abs(h.y-${v(bridge.y0 - 0.05)}),.07)*step(abs(h.x),14.);`}
        }
        vec3 c=mix(${day ? "vec3(.12,.17,.15)" : "vec3(.01,.025,.04)"},env,fres);
        vec3 lc=${day ? "vec3(.5,.4,.25)" : "vec3(2.2,1.6,.9)"};
        ${glints}
        gl_FragColor=vec4(haze(c,lp),1.);
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new T.Mesh(g, material);
  mesh.name = "canal · water";
  s.root.add(mesh);
}

// ---------------------------------------------------------------------------
// Instanced moving parts. Parts are registered while building, then posed by
// animators every frame once the meshes exist.
class Bodies {
  private colors: T.Color[] = [];
  private mesh: T.InstancedMesh | null = null;
  private o = new T.Object3D();
  constructor(
    private geo: T.BufferGeometry,
    private mat: T.Material,
    private name: string,
  ) {}
  add(c: number | T.Color) {
    this.colors.push(typeof c === "number" ? new T.Color(c) : c.clone());
    return this.colors.length - 1;
  }
  build(s: Square) {
    if (!this.colors.length) {
      this.geo.dispose();
      this.mat.dispose();
      return;
    }
    const m = new T.InstancedMesh(this.geo, this.mat, this.colors.length);
    this.colors.forEach((c, i) => m.setColorAt(i, c));
    m.frustumCulled = false;
    m.name = this.name;
    s.root.add(m);
    this.mesh = m;
  }
  put(i: number, x: number, y: number, z: number, w: number, h: number, d: number, ry = 0, rx = 0, rz = 0) {
    const o = this.o;
    o.position.set(x, y, z);
    o.scale.set(w, h, d);
    o.rotation.set(rx, ry, rz, "YXZ");
    o.updateMatrix();
    this.mesh?.setMatrixAt(i, o.matrix);
  }
  flush() {
    if (this.mesh) this.mesh.instanceMatrix.needsUpdate = true;
  }
}

class Rig {
  readonly solid: Bodies;
  readonly light: Bodies;
  private extra: Bodies[] = [];
  private anim: ((t: number) => void)[] = [];
  constructor(readonly s: Square) {
    this.solid = new Bodies(new T.BoxGeometry(), liveMaterial(s.day), "square · moving");
    this.light = new Bodies(new T.BoxGeometry(), new T.MeshBasicMaterial({ toneMapped: false }), "square · moving lights");
  }
  shape(geo: T.BufferGeometry, mat: T.Material, name: string) {
    const b = new Bodies(geo, mat, name);
    this.extra.push(b);
    return b;
  }
  on(f: (t: number) => void) {
    this.anim.push(f);
  }
  done() {
    const all = [this.solid, this.light, ...this.extra];
    for (const b of all) b.build(this.s);
    const run = (t: number) => {
      for (const f of this.anim) f(t);
      for (const b of all) b.flush();
    };
    run(0);
    this.s.tick(run);
  }
}

// Trains and trams along x: underframe, body, band, roof, lit windows on both
// sides, head and tail lamps and a single-arm pantograph to the wire.
type Run = { z: number; dir: 1 | -1; speed: number; phase: number; band: number };
type Consist = { y: number; cars: number; len: number; w: number; h: number; span: number; body: number; roof: number; windows: number; wire?: number };
function trains(rig: Rig, runs: readonly Run[], o: Consist) {
  const { solid, light } = rig;
  const win = rig.s.day ? new T.Color(1.3, 1.2, 0.95) : new T.Color(2.4, 2.0, 1.35);
  const head = new T.Color(3, 2.9, 2.5),
    tail = new T.Color(3, 0.3, 0.2);
  const cars = runs.flatMap((r) =>
    Array.from({ length: o.cars }, (_, k) => ({
      r,
      k,
      parts: [solid.add(0x2a2c30), solid.add(o.body), solid.add(r.band), solid.add(o.roof)],
      win: Array.from({ length: o.windows * 2 }, () => light.add(win)),
      lamps: k === 0 ? [light.add(head), light.add(head)] : k === o.cars - 1 ? [light.add(tail), light.add(tail)] : [],
      panto: o.wire !== undefined && k % 2 === 0 ? [solid.add(0x3a3c40), solid.add(0x3a3c40), solid.add(0x3a3c40)] : [],
    })),
  );
  const bay = (o.len - 3) / o.windows;
  rig.on((t) => {
    for (const c of cars) {
      const { r, k } = c;
      const front = (T.MathUtils.euclideanModulo(r.phase + r.speed * t, o.span) - o.span / 2) * r.dir;
      const x = front - r.dir * (k * (o.len + 0.5) + o.len / 2),
        y = o.y;
      const [under, body, band, roof] = c.parts as [number, number, number, number];
      solid.put(under, x, y + 0.25, r.z, o.len - 2, 0.5, o.w - 0.5);
      solid.put(body, x, y + 0.5 + o.h / 2, r.z, o.len, o.h, o.w);
      solid.put(band, x, y + 0.5 + o.h * 0.22, r.z, o.len + 0.02, o.h * 0.12, o.w + 0.04);
      solid.put(roof, x, y + 0.6 + o.h, r.z, o.len - 0.6, 0.2, o.w - 0.5);
      c.win.forEach((w, j) => {
        const side = j < o.windows ? -1 : 1;
        light.put(w, x + ((j % o.windows) + 0.5 - o.windows / 2) * bay, y + 0.5 + o.h * 0.6, r.z + side * (o.w / 2 + 0.015), bay * 0.72, o.h * 0.32, 0.02);
      });
      const end = k === 0 ? 1 : -1;
      c.lamps.forEach((l, j) => light.put(l, x + r.dir * end * (o.len / 2 + 0.015), y + 0.5 + o.h * 0.28, r.z + (j ? 0.35 : -0.35) * o.w, 0.02, 0.18, 0.32));
      if (c.panto.length && o.wire !== undefined) {
        const base = y + 0.7 + o.h,
          half = (o.wire - base) / 2,
          arm = half / Math.cos(0.5);
        const [a, b, pan] = c.panto as [number, number, number];
        solid.put(a, x, base + half / 2, r.z, 0.05, arm, 0.05, 0, 0, 0.5);
        solid.put(b, x, base + half * 1.5, r.z, 0.05, arm, 0.05, 0, 0, -0.5);
        solid.put(pan, x, o.wire - 0.03, r.z, 0.08, 0.05, 1.3);
      }
    }
  });
}

// Rowboats: an open half-shell hull, two thwarts, and for a moving boat a
// rower with oars. They bob and roll on the water.
function hullGeometry() {
  const g = new T.CylinderGeometry(0.5, 0.5, 1, 14, 1, false, Math.PI / 2, Math.PI);
  g.rotateX(-Math.PI / 2);
  return g;
}
type Boat = { x: number; z: number; y: number; ry: number; color: number; path?: (t: number) => readonly [number, number, number] };
function boats(rig: Rig, hull: Bodies, list: readonly Boat[]) {
  const { solid } = rig;
  const parts = list.map((b) => ({
    b,
    hull: hull.add(b.color),
    seats: [solid.add(0x8a6a4a), solid.add(0x8a6a4a)],
    rower: b.path ? [solid.add(0x2a3a5a), solid.add(0xe0b090), solid.add(0x6a4a30)] : [],
  }));
  rig.on((t) =>
    parts.forEach((p, i) => {
      const [x, z, ry] = p.b.path ? p.b.path(t) : [p.b.x, p.b.z, p.b.ry];
      const y = p.b.y + 0.035 * Math.sin(t * 1.3 + i * 2);
      const roll = 0.05 * Math.sin(t * 1.1 + i),
        pitch = 0.025 * Math.sin(t * 0.9 + i * 1.7);
      const at = (dz: number) => [x + Math.sin(ry) * dz, z + Math.cos(ry) * dz] as const;
      hull.put(p.hull, x, y, z, 1.2, 0.9, 3.2, ry, pitch, roll);
      p.seats.forEach((si, k) => {
        const [sx, sz] = at(k ? 0.7 : -0.6);
        solid.put(si, sx, y - 0.08, sz, 1.1, 0.05, 0.3, ry, pitch, roll);
      });
      if (p.rower.length) {
        const [torso, headI, oars] = p.rower as [number, number, number];
        const [rx, rz] = at(-0.55),
          stroke = Math.sin(t * 1.6 + i);
        solid.put(torso, rx, y + 0.22, rz, 0.42, 0.55, 0.3, ry, -0.25 * stroke, roll);
        solid.put(headI, rx + Math.sin(ry) * 0.06 * stroke, y + 0.6, rz + Math.cos(ry) * 0.06 * stroke, 0.2, 0.22, 0.2, ry);
        solid.put(oars, rx, y + 0.12, rz, 2.8, 0.04, 0.07, ry + 0.35 * stroke);
      }
    }),
  );
}

// Paper lanterns hanging from points, swinging gently.
function chochin(rig: Rig, paper: Bodies, at: readonly P3[], glow: T.Color, size = 1) {
  const parts = at.map(() => ({ body: paper.add(glow), top: rig.solid.add(0x1a1412), bot: rig.solid.add(0x1a1412) }));
  rig.on((t) =>
    parts.forEach((p, i) => {
      const [x, y, z] = at[i]!,
        a = 0.1 * Math.sin(t * 1.3 + i * 0.9) + 0.04 * Math.sin(t * 2.9 + i),
        r = 0.42 * size;
      const cy = y - r * Math.cos(a),
        cz = z - r * Math.sin(a);
      paper.put(p.body, x, cy, cz, 0.4 * size, 0.52 * size, 0.4 * size, 0, a);
      for (const [k, e] of [
        [p.top, 1],
        [p.bot, -1],
      ] as const)
        rig.solid.put(k, x, cy + e * 0.27 * size * Math.cos(a), cz + e * 0.27 * size * Math.sin(a), 0.26 * size, 0.05 * size, 0.26 * size, 0, a);
    }),
  );
}

// ---------------------------------------------------------------------------
// Lettering.
const fascia =
  (ja: string, en: string, bg: string, fg: string, accent: string, serif = true): Draw =>
  (g, h) => {
    fill(g, bg, 0, 0, 1000, h);
    fill(g, accent, 0, h * 0.9, 1000, h * 0.1);
    write(g, ja, 36, h * 0.46, h * 0.6, fg, "left", serif, 620);
    write(g, en, 968, h * 0.46, Math.min(h * 0.24, 40), accent, "right", false, 320);
  };
const kanban =
  (ja: string, bg: string, fg: string, edge = fg): Draw =>
  (g, h) => {
    fill(g, edge, 0, 0, 1000, h);
    fill(g, bg, 50, 50, 900, h - 100);
    const n = Array.from(ja).length,
      step = Math.min(820, (h - 260) / n);
    vertical(g, ja, 500, 130 + step / 2, step, step * 0.84, fg, true);
  };
const plaque =
  (ja: string, en: string, bg: string, fg: string, accent: string): Draw =>
  (g, h) => {
    fill(g, bg, 0, 0, 1000, h);
    write(g, ja, 270, h / 2, h * 0.62, fg, "center", true, 480);
    write(g, en, 740, h / 2, h * 0.32, accent, "center", false, 480);
  };
// Split curtain: the slits are cut out of the atlas by its alpha test.
const noren =
  (ja: string, cloth: string, ink: string, panels = 3): Draw =>
  (g, h) => {
    const w = 1000 / panels;
    for (let i = 0; i < panels; i++) fill(g, cloth, i * w + 8, 0, w - 16, h);
    fill(g, cloth, 0, 0, 1000, h * 0.16);
    write(g, ja, 500, h * 0.55, h * 0.5, ink, "center", true);
  };

// ---------------------------------------------------------------------------
// Station exit: canopy over the stair head, name board and a roundel pylon;
// at Iidabashi a hanging board points to the walk transfer.
type Stop = {
  code: string;
  ring: string;
  ja: string;
  en: string;
  back: string;
  paper: string;
  ink: string;
  roof: number;
  post: number;
  tiled?: boolean;
  transfer?: { code: string; ring: string; ja: string; en: string };
};
function exit(s: Square, o: Stop) {
  const b = s.kit;
  for (const side of [-1, 1]) {
    b.box(side * 2.95, 1.55, -0.3, 0.16, 3.1, 0.16, o.post, "alloy");
    b.box(side * 2.95, 0.06, -0.3, 0.34, 0.12, 0.34, 0x5a5650);
  }
  b.box(0, 3.1, -0.6, 6.9, 0.14, 3.8, o.roof);
  b.box(0, 3.02, -0.6, 6.6, 0.02, 3.5, 0xfff0d6, "lit");
  if (o.tiled) for (let k = 0; k < 4; k++) b.box(0, 3.24 + k * 0.13, -0.6, 7.3 - k * 0.6, 0.13, 3.8 - k * 0.8, 0x34383e);
  else b.box(0, 3.22, -0.6, 7.1, 0.1, 3.8, o.post, "alloy");
  for (const x of [-2, 0, 2]) b.glow(x, 2.7, 0.5, 1.3, 0.9, 0xffe0b0, s.day ? 0.14 : 0.28);
  s.pool(0, 3, 0.5, -3.2);
  b.box(0, 3.5, 1.4, 6.4, 0.7, 0.14, o.post, "alloy");
  s.sign(0, 3.5, 1.48, 6.2, 0.6, 0, (g, h) => {
    fill(g, o.paper, 0, 0, 1000, h);
    fill(g, o.ring, 0, h - 8, 1000, 8);
    roundel(g, 52, h / 2 - 3, 40, o.ring, o.code);
    write(g, o.ja, 108, h * 0.38, 44, o.ink, "left", false, 380);
    write(g, o.en, 110, h * 0.78, 19, "#4a5058", "left");
    write(g, "地下鉄のりば ↓", 968, h * 0.36, 30, o.ink, "right");
    write(g, "Metro  ·  " + o.back, 968, h * 0.76, 17, o.ring, "right");
  }, 1024);
  const px = -3.55;
  b.box(px, 1.9, -1.25, 0.5, 3.8, 0.3, o.post, "alloy");
  const name = o.ja + "駅";
  const totem: Draw = (g, h) => {
    fill(g, o.paper, 0, 0, 1000, h);
    roundel(g, 500, 520, 380, o.ring, o.code);
    const n = Array.from(name).length,
      step = Math.min(900, (h - 1500) / n);
    vertical(g, name, 500, 1060 + step / 2, step, step * 0.84, o.ink);
    write(g, "METRO", 500, h - 230, 200, o.ring);
  };
  s.sign(px, 2.4, -1.09, 0.44, 2.6, 0, totem, 128);
  s.sign(px, 2.4, -1.41, 0.44, 2.6, Math.PI, totem, 128);
  const t = o.transfer;
  if (!t) return;
  b.box(0, 2.62, 0.9, 3.6, 0.42, 0.06, o.post, "alloy");
  for (const x of [-1.5, 1.5]) b.rod(x, 2.87, 0.9, 0.012, 0.3, o.post);
  const board: Draw = (g, h) => {
    fill(g, "#1d2328", 0, 0, 1000, h);
    roundel(g, 60, h / 2, h * 0.36, t.ring, t.code);
    write(g, "⇄ " + t.ja, 122, h * 0.36, h * 0.34, "#ffffff", "left", false, 820);
    write(g, t.en, 124, h * 0.76, h * 0.2, "#c8d0d8", "left", false, 820);
  };
  s.sign(0, 2.62, 0.935, 3.5, 0.36, 0, board, 512);
  s.sign(0, 2.62, 0.865, 3.5, 0.36, Math.PI, board, 512);
}

// Lamps: iron gas lantern, paper andon on a post, or an opal globe.
function lamp(s: Square, x: number, z: number, kind: "gas" | "andon" | "globe", y = 0) {
  const b = s.kit,
    iron = 0x24221f;
  if (kind === "andon") {
    b.box(x, y + 0.5, z, 0.16, 1.0, 0.16, 0x2a2018);
    b.box(x, y + 1.0, z, 0.5, 0.04, 0.5, 0x1e1814);
    b.box(x, y + 1.32, z, 0.42, 0.6, 0.42, 0xffe2b0, "lit");
    b.box(x, y + 1.66, z, 0.56, 0.08, 0.56, 0x1e1814);
    b.glow(x, y + 1.32, z, 1.6, 1.4, 0xffc070, 0.4);
    s.pool(x, y + 1.3, z, -2.2);
    return;
  }
  const h = kind === "gas" ? 3.6 : 4.2;
  b.box(x, y + 0.2, z, 0.3, 0.4, 0.3, iron, "alloy");
  b.rod(x, y + h / 2, z, 0.05, h, iron);
  if (kind === "gas") {
    b.box(x, y + h + 0.03, z, 0.3, 0.06, 0.3, iron, "alloy", 0, Math.PI / 4);
    b.box(x, y + h + 0.3, z, 0.34, 0.5, 0.34, 0xffd890, "lit", 0, Math.PI / 4);
    b.box(x, y + h + 0.6, z, 0.46, 0.12, 0.46, iron, "alloy", 0, Math.PI / 4);
  } else b.box(x, y + h + 0.3, z, 0.5, 0.5, 0.5, 0xfff0d8, "lit", 0, 0, true);
  b.glow(x, y + h + 0.3, z, 1.8, 1.8, 0xffcf80, s.day ? 0.22 : 0.45);
  s.pool(x, y + h + 0.3, z, -3);
}

// Side planters with lamps in their gaps, benches beyond them, and planters
// either side of the stair opening.
type Edge = { kerb: number; cap: number; greens: readonly number[]; bench: number; lamp: (x: number, z: number) => void };
function edges(s: Square, o: Edge) {
  const b = s.kit;
  const planter = (x: number, z: number, w: number, d: number, k: number) => {
    b.box(x, 0.28, z, w, 0.56, d, o.kerb);
    b.box(x, 0.58, z, w + 0.06, 0.05, d + 0.06, o.cap);
    b.box(x, 0.52, z, w - 0.14, 0.04, d - 0.14, 0x2a2018);
    const along = w > d,
      n = Math.round(Math.max(w, d) * 1.5);
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n - 0.5,
        off = 0.16 * Math.sin(i * 2.3 + k);
      s.leaf(along ? x + t * w : x + off, 0.78, along ? z + off : z + t * d, 0.3, 0.3 + 0.1 * Math.sin(i + k), 0.3, pick(o.greens, i + k));
    }
  };
  for (const side of [-1, 1]) {
    for (let j = 0; j < 4; j++) planter(side * 14.45, 4 + j * 8, 0.9, 6.4, j + side * 3);
    for (const z of [8, 16, 24]) o.lamp(side * 14.45, z);
    for (const z of [4, 28]) {
      const x = side * 15.5;
      b.box(x, 0.44, z, 0.46, 0.06, 1.8, o.bench);
      b.box(x + side * 0.24, 0.7, z, 0.06, 0.46, 1.8, o.bench);
      for (const e of [-0.8, 0.8]) b.box(x, 0.21, z + e, 0.5, 0.42, 0.06, 0x2a2826, "alloy");
    }
    planter(side * (GATE + 0.55 + (14 - GATE - 0.55) / 2), -0.5, 14 - GATE - 0.55, 0.9, side + 5);
  }
}

// At night the ground beyond the square drops to LOW: retaining wall, then a
// parapet with timber or iron railing along the front edge.
function drop(s: Square, o: { wall: number; cap: number; rail: number; timber: boolean }) {
  const b = s.kit,
    f = o.timber ? "paint" : "alloy";
  b.box(0, LOW / 2, 32.55, 180, -LOW, 0.3, o.wall);
  for (let x = -86; x <= 86; x += 4) b.box(x, LOW / 2, 32.715, 0.08, -LOW - 0.3, 0.03, o.cap);
  b.box(0, 0.3, 32.25, 33.2, 0.6, 0.45, o.wall);
  b.box(0, 0.63, 32.25, 33.3, 0.06, 0.55, o.cap);
  for (let x = -16.2; x <= 16.2; x += o.timber ? 1.8 : 0.3) b.box(x, 0.86, 32.25, o.timber ? 0.12 : 0.025, 0.42, o.timber ? 0.12 : 0.025, o.rail, f);
  b.box(0, 1.1, 32.25, 33.2, o.timber ? 0.08 : 0.05, o.timber ? 0.14 : 0.05, o.rail, f);
}

// Rear blocks behind the stairs and backdrops above both frontages.
function backdrop(s: Square, colors: readonly number[], band: number) {
  const k = s.skyline;
  for (const side of [-1, 1]) {
    k.add(side * 15, 0, -10, 18, 13, 12, pick(colors, side + 1), 0);
    k.add(side * 15, 0, -4.05, 18, 3.6, 0.2, band, 2);
    k.add(side * 31, 0, -16, 12, 26, 14, pick(colors, side + 2), 0);
    k.add(side * 31, 0, 14, 12, 28 + side * 4, 20, pick(colors, side + 3), 0);
  }
}

// ---------------------------------------------------------------------------
// Shopfronts. Every shop is a shallow lit room behind glass or a timber
// lattice, under storeys of windows, with a fascia name and optional awning,
// noren and a hanging sign seen along the street.
function storeys(s: Square, f: Front, zc: number, wz: number, y0: number, top: number, color: number, trim: number, seed: number) {
  f.box(4.5, (y0 + top) / 2, zc, 9, top - y0, wz, color);
  f.box(-0.18, top - 0.2, zc, 0.42, 0.4, wz + 0.2, trim);
  const bay = 1.8,
    n = Math.max(1, Math.floor((wz - 0.8) / bay)),
    lit = s.day ? 0.8 : 0.45;
  for (let y = y0 + 1.5; y < top - 1.2; y += 3)
    for (let i = 0; i < n; i++) {
      const z = zc + (i - (n - 1) / 2) * bay,
        on = rnd(i + seed, y) > lit;
      f.box(-0.04, y, z, 0.1, 1.6, 1.0, trim);
      f.box(-0.1, y, z, 0.04, 1.45, 0.82, on ? 0xffcf8a : 0x4a5a66, on ? "lit" : "glass");
      f.box(-0.14, y - 0.84, z, 0.24, 0.07, 1.1, trim);
    }
}
type Shop = {
  height: number;
  wall: number;
  trim: number;
  room: number;
  floor?: number;
  seed: number;
  name: Draw;
  hang?: Draw;
  awning?: readonly number[];
  lattice?: boolean;
  noren?: Draw;
  inside?: (f: Front, zc: number, wz: number) => void;
};
function shop(s: Square, side: number, z0: number, z1: number, o: Shop) {
  const f = frontage(s, side);
  const zc = (z0 + z1) / 2,
    wz = z1 - z0,
    inner = wz - 0.8;
  storeys(s, f, zc, wz, 4.6, o.height, o.wall, o.trim, o.seed);
  f.box(6.75, 2.3, zc, 4.5, 4.6, wz, o.wall);
  f.box(4.4, 1.95, zc, 0.2, 3.9, inner, o.room, "lit");
  for (const e of [-1, 1]) f.box(2.15, 2.3, zc + e * (wz / 2 - 0.2), 4.3, 4.6, 0.4, o.wall);
  f.box(2.15, 3.95, zc, 4.3, 0.1, inner, 0xe8dcc8);
  for (const d of [1.1, 2.9]) f.box(d, 3.89, zc, 0.3, 0.02, inner - 1, 0xfff0d8, "lit");
  f.box(2.15, 0.03, zc, 4.3, 0.06, inner, o.floor ?? 0x5a3e2c);
  f.box(-0.08, 4.25, zc, 0.36, 0.7, wz, o.trim);
  for (const e of [-1, 1]) f.box(-0.06, 1.95, zc + e * (wz / 2 - 0.2), 0.32, 3.9, 0.4, o.trim);
  if (o.lattice) {
    for (let z = zc - inner / 2 + 0.08; z < zc + inner / 2; z += 0.15) if (Math.abs(z - zc) > 0.9) f.box(-0.04, 2.0, z, 0.06, 3.6, 0.05, o.trim);
    f.box(-0.04, 0.12, zc, 0.12, 0.24, inner, o.trim);
    f.box(-0.04, 3.84, zc, 0.12, 0.1, inner, o.trim);
  } else {
    f.box(-0.02, 0.25, zc, 0.14, 0.5, inner, o.trim);
    f.box(0.02, 2.17, zc, 0.04, 3.34, inner, 0xc8d8e0, "glass");
    const n = Math.max(2, Math.round(inner / 2.2));
    for (let k = 1; k < n; k++) f.box(-0.03, 2.1, zc - inner / 2 + (k * inner) / n, 0.08, 3.6, 0.07, o.trim);
    f.box(-0.03, 3.86, zc, 0.08, 0.08, inner, o.trim);
  }
  f.sign(-0.27, 4.25, zc, Math.min(inner - 0.4, 6.4), 0.56, o.name, 1024);
  if (o.noren) {
    f.box(-0.3, 3.62, zc, 0.04, 0.04, 2.0, 0x5a4a3a);
    f.sign(-0.3, 3.08, zc, 1.9, 1.04, o.noren, 256);
  }
  if (o.awning) {
    const n = o.awning.length > 1 ? Math.round(inner / 0.6) : 1;
    for (let k = 0; k < n; k++) f.box(-0.75, 3.66, zc - inner / 2 + ((k + 0.5) * inner) / n, 1.5, 0.05, inner / n, pick(o.awning, k), "paint", 0.3);
  }
  if (o.hang) {
    const z = z1 - 1.0;
    f.box(-0.55, 5.95, z, 1.1, 0.05, 0.05, 0x2a2622, "alloy");
    f.box(-0.95, 5.0, z, 0.66, 2.0, 0.05, o.trim);
    s.sign(f.X(-0.95), 5.0, z + 0.03, 0.62, 1.94, 0, o.hang, 192);
    s.sign(f.X(-0.95), 5.0, z - 0.03, 0.62, 1.94, Math.PI, o.hang, 192);
  }
  f.glow(-0.5, 2.0, zc, Math.min(inner * 0.7, 6), 3.0, 0xffd0a0, s.day ? 0.06 : 0.14);
  s.pool(f.X(-1.8), 3.2, zc, -Math.min(4.2, wz * 0.38));
  o.inside?.(f, zc, wz);
}

// Neighbours: shelves of goods along the back wall and a table.
const racks = (colors: readonly number[], seed: number) => (f: Front, zc: number, wz: number) => {
  const n = Math.floor((wz - 1.6) / 0.42);
  for (let r = 0; r < 3; r++) {
    f.box(4.05, 0.7 + r * 0.85, zc, 0.5, 0.04, wz - 1.4, 0x7a5a3e);
    for (let k = 0; k < n; k++) {
      const h = 0.3 + 0.3 * rnd(k + seed, r);
      f.box(4.05, 0.72 + r * 0.85 + h / 2, zc - (wz - 1.6) / 2 + (k + 0.5) * 0.42, 0.34, h, 0.3, pick(colors, k * 7 + r * 3 + seed));
    }
  }
  f.box(1.9, 0.45, zc, 1.1, 0.9, Math.min(3, wz - 3), 0x6a4a34);
  f.box(1.9, 0.92, zc, 1.2, 0.04, Math.min(3.1, wz - 2.9), 0xe8dcc0);
};
type Plain = {
  side: number;
  z0: number;
  z1: number;
  ja: string;
  en: string;
  height: number;
  wall: number;
  trim: number;
  room: number;
  ink: readonly [string, string, string];
  colors: readonly number[];
  lattice?: boolean;
  curtain?: string;
  awning?: number;
};
function plain(s: Square, list: readonly Plain[]) {
  list.forEach((o, i) => {
    const [bg, fg, accent] = o.ink;
    shop(s, o.side, o.z0, o.z1, {
      height: o.height,
      wall: o.wall,
      trim: o.trim,
      room: o.room,
      seed: i * 13 + 5,
      lattice: o.lattice,
      name: fascia(o.ja, o.en, bg, fg, accent),
      noren: o.curtain ? noren(o.curtain, bg, fg) : undefined,
      awning: o.awning === undefined ? undefined : [o.awning],
      inside: racks(o.colors, i * 7),
    });
  });
}

// ---------------------------------------------------------------------------
// Iidabashi: a canal basin under a steel rail bridge. The island is the cafe's
// boat landing; the canal runs ahead toward the bridge and the city.
const BRIDGE = { z: 64, top: 6.4, bot: 5.0 };
const BANK_LAMPS = [42, 54, 78, 92];

function boatLanding(s: Square, rig: Rig, hull: Bodies) {
  const b = s.kit,
    day = s.day;
  const stone = day ? 0xb8ab92 : 0x646a72,
    cap = day ? 0xe0d4b8 : 0x9aa0a8,
    wood = day ? 0x8a6040 : 0x5a4232;
  for (const e of [-1, 1]) {
    b.box(0, 0.28, 14 + e * 4.82, 7.2, 0.56, 0.36, stone);
    b.box(e * 3.42, 0.28, 14, 0.36, 0.56, 9.28, stone);
    b.box(0, 0.59, 14 + e * 4.82, 7.3, 0.06, 0.44, cap);
    b.box(e * 3.42, 0.59, 14, 0.44, 0.06, 9.2, cap);
  }
  // Timber landing at the far end and a finger pier on the west side.
  b.box(0, 0.55, 17.52, 6.48, 0.1, 2.24, wood);
  b.box(-2.72, 0.55, 12.88, 1.04, 0.1, 7.04, wood);
  for (let x = -3.0; x < 3.2; x += 0.36) b.box(x, 0.605, 17.52, 0.02, 0.01, 2.2, 0x3a2a20);
  for (let z = 9.6; z < 16.4; z += 0.36) b.box(-2.72, 0.605, z, 1.0, 0.01, 0.02, 0x3a2a20);
  for (const [x, z] of [
    [-2.2, 16.45],
    [-0.4, 16.45],
    [1.4, 16.45],
    [3.0, 16.45],
    [-2.25, 10.0],
    [-2.25, 13.2],
  ] as const) {
    b.rod(x, 0.55, z, 0.07, 0.6, 0x4a3a2c);
    b.box(x, 0.86, z, 0.16, 0.04, 0.16, 0xd8c8a0, day ? "paint" : "lit");
  }
  // Lantern post with the landing's name and a life ring.
  b.rod(-2.7, 2.1, 17.9, 0.07, 3.0, 0x2a2622);
  b.box(-2.4, 3.55, 17.9, 0.7, 0.05, 0.05, 0x2a2622, "alloy");
  b.box(-2.1, 3.3, 17.9, 0.26, 0.36, 0.26, 0xffdca0, "lit");
  b.glow(-2.1, 3.3, 17.9, 1.4, 1.4, 0xffc878, day ? 0.15 : 0.45);
  s.pool(-2.1, 3.3, 17.9, -2.6);
  b.box(-2.7, 2.1, 17.78, 0.56, 1.9, 0.08, 0x2f5a46);
  s.sign(-2.7, 2.1, 17.73, 0.5, 1.82, Math.PI, kanban("船着場", "#f6f0e2", "#2f5a46"), 128);
  b.box(3.0, 1.05, 18.62, 0.5, 0.08, 0.5, 0xd8503a, "paint", 0, 0, true, Math.PI / 2);
  s.sign(0, 0.3, 8.98, 2.6, 0.3, Math.PI, plaque("船着場", "BOAT LANDING · ROWBOATS", "#2f3a3a", "#f6f0e2", "#e8c27a"), 384);
  boats(rig, hull, [
    { x: -1.2, z: 11.6, y: 0.52, ry: 0.2, color: 0xe8e4d8 },
    { x: 1.6, z: 12.6, y: 0.52, ry: -0.25, color: 0x6a9ac0 },
    { x: 0.5, z: 15.0, y: 0.52, ry: 1.45, color: 0xd8604a },
  ]);
}

function canalCafe(s: Square) {
  const day = s.day,
    f = frontage(s, -1);
  const green = 0x2f5a46,
    cream = day ? 0xf2ede2 : 0xd8d2c6;
  const menu: Draw = (g, h) => {
    fill(g, "#26302c", 0, 0, 1000, h);
    write(g, "本日の珈琲", 500, h * 0.17, 110, "#f6f0e2", "center", true);
    ["ブレンド  480", "カフェラテ  520", "運河ソーダ  450", "ボート割  −50"].forEach((t, i) =>
      write(g, t, 500, h * (0.38 + i * 0.16), 78, i === 3 ? "#e8c27a" : "#e8e4d8"),
    );
  };
  shop(s, -1, 7.5, 18.5, {
    height: 10.8,
    wall: cream,
    trim: green,
    room: 0xa8784e,
    floor: 0x7a5434,
    seed: 3,
    name: fascia("運河カフェ", "CANAL CAFÉ · BOAT HOUSE", "#2f5a46", "#f6f0e2", "#e8c27a"),
    hang: kanban("珈琲", "#f6f0e2", "#2f5a46"),
    awning: [green, 0xf2ede2],
    inside: (f, zc) => {
      f.box(2.9, 0.52, zc + 1, 0.7, 1.04, 6, 0x6a4430);
      f.box(2.9, 1.07, zc + 1, 0.82, 0.05, 6.2, 0xe8e0d0);
      f.box(3.3, 1.35, zc - 0.8, 0.5, 0.5, 0.9, 0xc0c4c8, "alloy");
      f.box(3.04, 1.45, zc - 0.8, 0.02, 0.12, 0.3, 0xffb060, "lit");
      for (let k = 0; k < 6; k++) f.round(2.8, 1.14, zc + 1.6 + k * 0.32, 0.05, 0.09, 0xf4f0e8);
      for (const z of [zc - 3.2, zc - 1.2, zc + 1.2, zc + 3.2]) {
        f.box(1.5, 3.4, z, 0.015, 1.0, 0.015, 0x2a2622);
        f.round(1.5, 2.82, z, 0.2, 0.2, 0xffd8a0, "lit");
      }
      for (const z of [zc - 2.4, zc + 3.4]) {
        f.round(1.2, 0.74, z, 0.36, 0.04, 0xe8e0d0);
        f.round(1.2, 0.37, z, 0.04, 0.72, 0x2a2622, "alloy");
      }
      f.sign(4.28, 2.4, zc - 2.6, 1.5, 1.1, menu, 256);
    },
  });
  // Terrace tables in front, a balcony with a string of bulbs above.
  for (const z of [9.6, 12.8, 16]) {
    f.round(-1.05, 0.74, z, 0.32, 0.04, 0xf4f0e8);
    f.round(-1.05, 0.37, z, 0.035, 0.72, 0x2a2622, "alloy");
    for (const e of [-1, 1]) {
      f.box(-1.05, 0.45, z + e * 0.55, 0.4, 0.04, 0.38, green);
      f.box(-1.05, 0.68, z + e * 0.75, 0.4, 0.46, 0.04, green);
    }
    f.round(-1.05, 0.82, z, 0.04, 0.12, 0xf4f0e8);
    s.leaf(f.X(-1.05), 0.94, z, 0.1, 0.1, 0.1, 0xd84a5a);
  }
  f.box(-0.7, 4.72, 12.6, 1.4, 0.12, 8.4, cream);
  for (let z = 8.4; z <= 16.8; z += 0.42) f.box(-1.36, 5.2, z, 0.03, 0.85, 0.03, green);
  f.box(-1.36, 5.66, 12.6, 0.06, 0.06, 8.4, green);
  for (const z of [8.4, 16.8]) f.box(-1.36, 5.9, z, 0.05, 1.4, 0.05, green);
  for (let i = 0; i < 16; i++) {
    const u = i / 15;
    f.box(-1.3, 6.5 - 0.4 * (1 - (2 * u - 1) ** 2), 8.4 + u * 8.4, 0.07, 0.1, 0.07, 0xffe0a0, "lit");
  }
  for (const z of [9, 12, 15]) s.leaf(f.X(-0.4), 5.0, z, 0.35, 0.3, 0.35, day ? 0x6a8a2a : 0x3c6c5e);
}

function flowerShop(s: Square) {
  const day = s.day,
    f = frontage(s, 1);
  const blooms = [0xe84a6a, 0xf2c03a, 0xf6f0e8, 0xb85ad0, 0xf08a3a, 0xe86aa0, 0xd8303a];
  shop(s, 1, 7.5, 18.5, {
    height: 9.4,
    wall: day ? 0x3e5a48 : 0x2e4436,
    trim: 0xd8c8a0,
    room: 0xb0905a,
    floor: 0x4a4038,
    seed: 8,
    name: fascia("花屋 みずべ", "FLORIST · 花店", "#24382c", "#f4ecd8", "#d8b878"),
    hang: kanban("花", "#f4ecd8", "#24382c"),
    awning: [0xe8dcc0],
    inside: (f, zc, wz) => {
      for (let r = 0; r < 3; r++) {
        f.box(4.05, 0.8 + r * 0.95, zc, 0.5, 0.05, wz - 1.4, 0x8a6a4a);
        for (let k = 0; k < 9; k++) {
          const z = zc - 4 + k;
          f.round(4.0, 0.95 + r * 0.95, z, 0.13, 0.22, 0xb86a44);
          s.leaf(f.X(4.0), 1.2 + r * 0.95, z, 0.24, 0.22, 0.24, pick([0x4a7a2a, 0x5f8a32, 0x3a6a2a], k + r));
        }
      }
      for (const z of [zc - 3, zc - 1.5, zc, zc + 1.5, zc + 3]) {
        f.box(1.6, 3.5, z, 0.015, 0.7, 0.015, 0x2a2622);
        s.leaf(f.X(1.6), 2.95, z, 0.4, 0.35, 0.4, 0x4f7a2a);
      }
      f.box(2.0, 0.45, zc, 1.0, 0.9, 2.4, 0x6a4a34);
      f.box(2.0, 0.92, zc, 1.1, 0.04, 2.5, 0xe8dcc0);
      for (let k = 0; k < 5; k++) f.box(2.0, 1.02, zc - 0.9 + k * 0.45, 0.3, 0.12, 0.2, pick(blooms, k + 2));
    },
  });
  // Stepped stand of buckets on the pavement.
  for (const [d, h] of [
    [-1.4, 0.35],
    [-0.95, 0.65],
    [-0.5, 0.95],
  ] as const) {
    f.box(d, h / 2, 13, 0.44, h, 8.6, 0x5a4434);
    for (let k = 0; k < 15; k++) {
      const z = 8.9 + k * 0.58,
        i = k * 3 + Math.round(d * 10);
      f.round(d, h + 0.15, z, 0.15, 0.3, 0x9aa2a8, "alloy");
      s.leaf(f.X(d), h + 0.42, z, 0.16, 0.18, 0.16, 0x4f7a2a);
      for (let m = 0; m < 3; m++) f.box(d + (m - 1) * 0.07, h + 0.52 + 0.06 * Math.sin(k + m), z + (m - 1) * 0.06, 0.09, 0.09, 0.09, pick(blooms, i + m));
    }
  }
}

// Quays, lawns and cherry trees on both banks, the landing stage below the
// front parapet, and boats on the water.
function canal(s: Square, rig: Rig, hull: Bodies, wy: number) {
  const b = s.kit,
    day = s.day;
  const stone = day ? 0xb0a288 : 0x5a6068,
    cap = day ? 0xd8ccb0 : 0x8a9098,
    iron = 0x26282a;
  const lawn = day ? 0x6a7a3a : 0x1e2a26,
    path = day ? 0xb8a884 : 0x4a4e54,
    wood = day ? 0x8a6040 : 0x5a4232;
  if (!day) b.box(0, LOW / 2, 32.55, 180, -LOW, 0.3, stone);
  for (const side of [-1, 1]) {
    // Banks run from the square's front edge (z 32.5) to the far quay (z 172).
    const zc = 102.25,
      zl = 139.5;
    b.box(side * (CANAL + 36.4), (LOW + 0.6) / 2, zc, 72, 0.6 - LOW, zl, lawn);
    b.box(side * (CANAL + 3.4), 0.62, zc, 6, 0.04, zl, path);
    b.box(side * CANAL, (LOW + 0.72) / 2, zc, 0.8, 0.72 - LOW, zl, stone);
    b.box(side * CANAL, 0.75, zc, 0.9, 0.06, zl, cap);
    for (let y = wy + 0.3; y < 0.55; y += 0.5) b.box(side * (CANAL - 0.415), y, zc, 0.02, 0.03, zl, day ? 0x8a7c64 : 0x3a3e44);
    for (let z = 34; z < 171; z += 2.4) b.box(side * (CANAL + 0.25), 1.25, z, 0.05, 0.9, 0.05, iron, "alloy");
    b.box(side * (CANAL + 0.25), 1.72, zc, 0.07, 0.05, zl, iron, "alloy");
    for (let z = 40; z < 158; z += s.low ? 15 : 10) if (Math.abs(z - BRIDGE.z) > 9) s.tree(side * 25.5, z + (side > 0 ? 3 : 0), 6.8, 2.6, Math.round(z) + side * 5, 0.6);
    for (const z of BANK_LAMPS) lamp(s, side * (CANAL + 0.8), z, "gas", 0.6);
  }
  b.box(0, (LOW + 0.6) / 2, 202, 180, 0.6 - LOW, 60, lawn);
  // Front parapet with a chained gap to the landing stage.
  const seg = (x0: number, x1: number) => {
    b.box((x0 + x1) / 2, 0.42, 32.3, x1 - x0, 0.84, 0.5, stone);
    b.box((x0 + x1) / 2, 0.87, 32.3, x1 - x0 + 0.04, 0.06, 0.58, cap);
  };
  seg(-17.6, -6.8);
  seg(-5.2, 17.6);
  for (const x of [-6.8, -5.2]) {
    b.box(x, 0.6, 32.3, 0.3, 1.2, 0.6, stone);
    b.box(x, 1.24, 32.3, 0.36, 0.08, 0.66, cap);
  }
  b.box(-6, 0.95, 32.3, 1.3, 0.03, 0.03, 0xb08a3a, "alloy");
  // Steps down along the quay to a floating stage with a rental booth.
  const py = wy + 0.25,
    n = Math.max(2, Math.round(Math.abs(py) / 0.2));
  for (let k = 0; k < n; k++) {
    const top = (py * (k + 1)) / n;
    b.box(-5.4 - (k + 0.5) * 0.42, (top + wy - 0.3) / 2, 33.15, 0.42, top - wy + 0.3, 1.1, stone);
  }
  const x0 = -5.4 - n * 0.42,
    x1 = -17.0;
  b.box((x0 + x1) / 2, py - 0.12, 34.3, x0 - x1, 0.24, 2.6, wood);
  b.box((x0 + x1) / 2, py - 0.38, 34.3, x0 - x1 - 0.4, 0.3, 2.3, 0x2a2a2a);
  for (let x = x1 + 0.4; x < x0; x += 2.2) b.rod(x, py + 0.15, 35.5, 0.07, 0.3, 0x3a3a3a);
  b.box(-15.6, py + 1.1, 34.1, 1.8, 2.2, 1.6, day ? 0xe8e0d0 : 0xc8c4bc);
  b.box(-15.6, py + 2.28, 34.1, 2.2, 0.12, 2.0, 0x2f5a46);
  b.box(-15.6, py + 1.3, 33.29, 1.2, 0.7, 0.02, 0xffe0a8, "lit");
  s.sign(-15.6, py + 1.92, 33.27, 1.6, 0.32, Math.PI, fascia("貸しボート", "ROWBOATS", "#2f5a46", "#f6f0e2", "#e8c27a", false), 256);
  b.glow(-15.6, py + 1.3, 33.0, 1.8, 1.2, 0xffd090, day ? 0.1 : 0.35);
  boats(rig, hull, [
    { x: -14.0, z: 36.5, y: wy + 0.1, ry: Math.PI / 2, color: 0x6a9ac0 },
    { x: -11.2, z: 36.6, y: wy + 0.1, ry: Math.PI / 2 + 0.06, color: 0xe8e4d8 },
    {
      x: 0,
      z: 0,
      y: wy + 0.1,
      ry: 0,
      color: 0xd8604a,
      path: (t) => {
        const a = t * 0.06;
        return [6 + 7 * Math.cos(a), 46 + 5 * Math.sin(a), Math.atan2(-7 * Math.sin(a), 5 * Math.cos(a))];
      },
    },
  ]);
  water(
    s,
    [
      [-CANAL, CANAL, day ? 32.5 : 32.6, 172, wy],
      [-3.24, 3.24, 9.36, 18.64, 0.42],
    ],
    [
      ...BANK_LAMPS.flatMap((z): P3[] => [
        [-(CANAL + 0.8), 4.5, z],
        [CANAL + 0.8, 4.5, z],
      ]),
      [-15.6, py + 1.3, 33.3],
      [-2.1, 3.3, 17.9],
    ],
    { z: BRIDGE.z - 3.9, y0: BRIDGE.bot, y1: BRIDGE.top + 0.8 },
  );
}

// The rail viaduct crosses the canal on a Warren truss; trains pass both ways.
function moatBridge(s: Square, rig: Rig) {
  const b = s.kit,
    day = s.day;
  const { z: Z, top, bot } = BRIDGE;
  const paint = day ? 0x4e6e72 : 0x3a4c54,
    pier = day ? 0x9a8e7a : 0x4e545c,
    iron = 0x26282a;
  b.box(0, (top + bot) / 2, Z, 600, top - bot, 7.6, paint);
  b.box(0, top + 0.1, Z, 600, 0.2, 6.6, day ? 0x6a6258 : 0x2e2c2a);
  for (const tz of [62.8, 65.2]) for (const e of [-0.72, 0.72]) b.box(0, top + 0.25, tz + e, 600, 0.1, 0.08, 0x8a8a8a, "alloy");
  for (const e of [-1, 1]) b.box(0, top + 0.4, Z + e * 3.75, 600, 0.8, 0.12, paint);
  for (const side of [-1, 1]) {
    b.box(side * 17, (LOW + bot) / 2, Z, 2.2, bot - LOW, 8.6, pier);
    for (let x = 30; x <= 300; x += 18) b.box(side * x, (0.6 + bot) / 2, Z, 1.6, bot - 0.6, 7.2, pier);
    for (let x = 22; x <= 300; x += 30) {
      b.rod(side * x, top + 3.0, 68.1, 0.1, 6.0, iron);
      b.box(side * x, top + 5.7, 65.4, 0.07, 0.07, 5.4, iron, "alloy");
    }
  }
  const span = 17,
    panels = 8,
    H = 5.6,
    dx = (2 * span) / panels,
    a = Math.atan2(H, dx),
    len = Math.hypot(dx, H);
  for (const e of [-1, 1]) {
    const tz = Z + e * 3.95;
    b.box(0, top + H, tz, 2 * span + 0.6, 0.45, 0.45, paint);
    b.box(0, top + 0.2, tz, 2 * span, 0.5, 0.45, paint);
    for (let i = 0; i <= panels; i++) {
      const x = -span + i * dx;
      b.box(x, top + H / 2, tz, 0.3, H, 0.4, paint);
      if (i < panels) b.box(x + dx / 2, top + H / 2, tz, len, 0.26, 0.3, paint, "paint", i % 2 ? -a : a);
    }
  }
  for (let i = 0; i <= panels; i += 2) b.box(-span + i * dx, top + H, Z, 0.3, 0.3, 8.2, paint);
  for (const tz of [62.8, 65.2]) b.box(0, top + 5.2, tz, 600, 0.02, 0.02, 0x1e1e1e);
  b.box(0, top + H + 0.75, Z - 3.95, 7.4, 1.0, 0.14, paint);
  s.sign(0, top + H + 0.75, Z - 4.03, 7.2, 0.9, Math.PI, plaque("外濠鉄橋", "SOTOBORI RAIL BRIDGE", day ? "#2a3a3c" : "#1a2228", "#f2ead8", "#e8c27a"), 768);
  if (!day) {
    b.box(0, top + H + 0.25, Z - 4.2, 2 * span + 0.6, 0.03, 0.03, 0xffe6b8, "lit");
    for (const x of [-12, -4, 4, 12]) {
      b.box(x, bot - 0.03, Z, 0.8, 0.05, 1.2, 0xfff0d0, "lit");
      b.glow(x, bot - 0.4, Z, 2.2, 1.4, 0xffd8a0, 0.3);
    }
  }
  trains(
    rig,
    [
      { z: 62.8, dir: 1, speed: 17, phase: 0, band: 0xe8742a },
      { z: 65.2, dir: -1, speed: 15, phase: 260, band: 0xe8c23a },
    ],
    { y: top + 0.3, cars: s.low ? 4 : 6, len: 19.5, w: 2.9, h: 3.0, span: 600, body: day ? 0xdcdcd4 : 0xb8bcc4, roof: 0x8a8e94, windows: s.low ? 4 : 6, wire: top + 5.2 },
  );
}

// Banks, a stone road bridge further down and the towers beyond.
function canalSkyline(s: Square, wy: number) {
  const b = s.kit,
    k = s.skyline,
    day = s.day;
  const colors = day ? [0xc8b89a, 0xb8a48a, 0xd8c8aa, 0xa89a88] : [0x3a4658, 0x46505e, 0x404a58, 0x384454];
  const band = day ? 0xffe2b8 : 0xcfe8ff,
    stone = day ? 0xb0a288 : 0x5a6068;
  backdrop(s, colors, band);
  for (const side of [-1, 1])
    for (let i = 0; i < 7; i++) {
      const z = 42 + i * 19 + side * 3;
      if (Math.abs(z - BRIDGE.z) < 12) continue;
      const h = 10 + 22 * rnd(i, side + 3),
        w = 12 + 8 * rnd(i, 5),
        x = side * (36 + w / 2 + 6 * rnd(i, 9));
      k.add(x, 0.6, z, w, h, 14, pick(colors, i + side), 0);
      if (i % 2) k.add(x, 0.6 + h, z, w + 0.3, 0.5, 14.3, band, 2);
    }
  for (const [x, z, w, h, st] of [
    [-34, 196, 22, 92, 0],
    [-4, 210, 18, 64, 4],
    [26, 192, 20, 108, 0],
    [56, 204, 24, 48, 0],
    [-60, 214, 24, 40, 1],
  ] as const) {
    k.add(x, 0.6, z, w, h, 18, pick(colors, x), st);
    k.add(x, 0.6 + h, z, w + 0.4, 0.8, 18.4, band, 2);
  }
  // Stone road bridge: an arch of stepped voussoir columns under the deck.
  const Z = 122;
  for (let x = -CANAL + 0.4; x < CANAL; x += 0.85) {
    const y = wy + (2.6 - wy) * Math.sqrt(Math.max(0, 1 - (x / CANAL) ** 2));
    b.box(x, (y + 2.8) / 2, Z, 0.86, 2.8 - y, 9, stone);
  }
  b.box(0, 3.1, Z, 2 * CANAL + 12, 0.6, 9, stone);
  for (const e of [-1, 1]) b.box(0, 3.8, Z + e * 4.35, 2 * CANAL + 12, 0.8, 0.3, stone);
  for (const side of [-1, 1]) {
    b.box(side * (CANAL + 3.5), (0.6 + 2.8) / 2, Z, 7, 2.2, 9, stone);
    lamp(s, side * 9, Z - 3.9, "gas", 3.4);
  }
}

export function iidabashi(s: Square) {
  const day = s.day,
    wy = day ? 0.08 : -2.4;
  s.root.name = "arrival · Iidabashi";
  const rig = new Rig(s);
  const hull = rig.shape(hullGeometry(), liveMaterial(day, true), "canal · boats");
  exit(s, {
    code: day ? "Y13" : "E06",
    ring: day ? YURAKU : OEDO,
    ja: "飯田橋",
    en: "Iidabashi",
    back: day ? "池袋へ戻る  Back to Ikebukuro" : "新宿へ戻る  Back to Shinjuku",
    paper: "#f4f0e6",
    ink: "#1d2328",
    roof: day ? 0x9a6a44 : 0x3a4048,
    post: 0x2f3a36,
    transfer: day
      ? { code: "E06", ring: OEDO, ja: "大江戸線 のりかえ", en: "Ōedo Line E06 · walk across the square" }
      : { code: "Y13", ring: YURAKU, ja: "有楽町線 のりかえ", en: "Yūrakuchō Line Y13 · walk across the square" },
  });
  edges(s, {
    kerb: day ? 0xa89a80 : 0x50565e,
    cap: day ? 0xd4c8ac : 0x7a828c,
    greens: day ? [0x5f7a1f, 0x7b8f26, 0x4f6a22, 0x8f9a2c] : [0x2f5a5c, 0x3c6c6e, 0x27484f, 0x4a7c7a],
    bench: day ? 0x9a6a44 : 0x6a5040,
    lamp: (x, z) => lamp(s, x, z, "gas"),
  });
  boatLanding(s, rig, hull);
  canalCafe(s);
  flowerShop(s);
  const ink = ["#2a2622", "#f2ead8", "#d8a860"] as const;
  plain(s, [
    { side: -1, z0: -1.5, z1: 7.5, ja: "文具 かわせ", en: "STATIONERY", height: 12.5, wall: day ? 0xb8a890 : 0x5a5650, trim: 0x3a2e26, room: 0xc0a070, ink, colors: [0xd84a3a, 0x3a6ab8, 0xf2c03a, 0xe8e0d0, 0x3a8a5a], awning: 0x8a3a2a },
    { side: -1, z0: 18.5, z1: 32.5, ja: "ベーカリー 麦と舟", en: "BAKERY", height: 9.6, wall: day ? 0x9a4a30 : 0x6a3a2a, trim: 0xe8d6b4, room: 0xc8945a, ink: ["#5a2a1a", "#f6ead2", "#e8b86a"], colors: [0xc88a4a, 0xa86a3a, 0xe8c88a, 0x8a5a2a], awning: 0xe8d6b4 },
    { side: 1, z0: -1.5, z1: 7.5, ja: "古書 運河堂", en: "OLD BOOKS", height: 8.8, wall: day ? 0x6a5040 : 0x3b2c24, trim: 0x5a4334, room: 0xb08a5a, ink, colors: [0x6a2f2a, 0x2f4466, 0xa48a52, 0x3d5a3d, 0xd8c8a8] },
    { side: 1, z0: 18.5, z1: 32.5, ja: "画材 いろは", en: "ART SUPPLIES", height: 13.5, wall: day ? 0xcfc6b6 : 0x6a6660, trim: 0x2a2a2a, room: 0xc8b088, ink: ["#1e2a3a", "#f2ead8", "#7ac0d8"], colors: [0xd84a3a, 0xf2c03a, 0x3a6ab8, 0x3a9a6a, 0xb85ad0, 0xf08a3a] },
  ]);
  canal(s, rig, hull, wy);
  moatBridge(s, rig);
  canalSkyline(s, wy);
  rig.done();
  s.walk([[-11.5, 5.5], [11.5, 5.5], [11.8, 27.5], [-11.8, 27.5]], s.low ? 3 : 6);
  for (const side of [-1, 1]) {
    s.walk([[side * 2.2, 1.8], [side * 12, 6.5], [side * 12.4, 29], [side * 5, 29], [side * 4.8, 8.2]], s.low ? 1 : 3, 0, 1.2);
    s.walk([[side * 20.6, 36], [side * 20.6, 160], [side * 21.6, 160], [side * 21.6, 36]], s.low ? 2 : 4, 0.62, 1.1);
  }
  s.walk([[-22, 120.8], [22, 120.8], [22, 122.2], [-22, 122.2]], s.low ? 1 : 3, 3.4, 1.1);
}

// ---------------------------------------------------------------------------
// Shared Kagurazaka / Yanagichō pieces: stone lantern, torii.
function toro(s: Square, x: number, z: number, y: number, glow = true) {
  const b = s.kit,
    st = 0x8a867c;
  b.box(x, y + 0.1, z, 0.5, 0.2, 0.5, st);
  b.box(x, y + 0.6, z, 0.2, 0.8, 0.2, st, "paint", 0, 0, true);
  b.box(x, y + 1.06, z, 0.44, 0.12, 0.44, st);
  b.box(x, y + 1.34, z, 0.34, 0.44, 0.34, 0xffd890, "lit");
  b.box(x, y + 1.62, z, 0.66, 0.12, 0.66, st, "paint", 0, Math.PI / 4);
  b.box(x, y + 1.74, z, 0.36, 0.12, 0.36, st, "paint", 0, Math.PI / 4);
  b.box(x, y + 1.86, z, 0.12, 0.14, 0.12, st, "paint", 0, 0, true);
  if (glow) b.glow(x, y + 1.34, z, 1.4, 1.2, 0xffb860, 0.45);
}
function torii(s: Square, z: number, y: number, span: number, h: number, plate?: Draw) {
  const b = s.kit,
    verm = 0xc8442c,
    black = 0x1c1a18;
  for (const e of [-1, 1]) {
    b.box((e * span) / 2, y + h / 2, z, 0.5, h, 0.5, verm, "paint", 0, 0, true);
    b.box((e * span) / 2, y + 0.3, z, 0.62, 0.6, 0.62, black, "paint", 0, 0, true);
  }
  b.box(0, y + h * 0.78, z, span + 1.0, 0.36, 0.36, verm);
  b.box(0, y + h + 0.1, z, span + 1.6, 0.34, 0.5, verm);
  b.box(0, y + h + 0.42, z, span + 2.2, 0.3, 0.6, black);
  for (const e of [-1, 1]) b.box(e * (span / 2 + 1.0), y + h + 0.52, z, 0.5, 0.26, 0.6, black, "paint", e * 0.18);
  if (plate) {
    b.box(0, y + h * 0.89, z, 0.9, 1.0, 0.2, black);
    s.sign(0, y + h * 0.89, z - 0.11, 0.8, 0.9, Math.PI, plate, 128);
  }
}

// ---------------------------------------------------------------------------
// Ushigome-kagurazaka: a lantern-lit stone lane between black fences, a
// sweets house and a parasol maker, and shrine steps climbing the hill ahead.
function stoneLane(s: Square) {
  const b = s.kit;
  const greys = [0x5a5852, 0x66635c, 0x4e4c48, 0x726e66];
  b.box(0, 0.11, 14, 7.2, 0.22, 10, 0x3e3c38);
  for (let j = 0; j < 12; j++)
    for (let i = 0; i < 8; i++)
      b.box(-2.8 + i * 0.8, 0.245, 9.45 + j * 0.78, 0.72, 0.05, 0.7, pick(greys, i * 3 + j * 5), "paint", 0, (rnd(i, j) - 0.5) * 0.06);
  for (const side of [-1, 1]) {
    const x = side * 3.3;
    b.box(x, 0.37, 13.6, 0.36, 0.3, 8.4, 0x6a665e);
    b.box(x, 1.36, 13.6, 0.08, 1.7, 8.4, 0x1c1a18);
    for (let z = 9.6; z < 17.8; z += 0.6) b.box(x - side * 0.05, 1.36, z, 0.03, 1.7, 0.05, 0x2a2622);
    b.box(x, 2.27, 13.6, 0.5, 0.1, 8.6, 0x34383e);
    b.box(x, 2.36, 13.6, 0.3, 0.1, 8.6, 0x2a2e34);
    // Gate wall from the fence to the gate post.
    b.box(side * 2.45, 1.3, 18.5, 1.7, 2.16, 0.12, 0x1c1a18);
  }
  // A roofed gate at the far end, a lit paper screen beyond it.
  for (const e of [-1, 1]) b.box(e * 1.5, 1.5, 18.5, 0.22, 2.56, 0.22, 0x3a2a20);
  b.box(0, 2.62, 18.5, 3.4, 0.2, 0.26, 0x3a2a20);
  for (const e of [-1, 1]) b.box(0, 2.92, 18.5 + e * 0.26, 4.0, 0.08, 0.56, 0x2a2e34, "paint", 0, 0, false, e * 0.5);
  b.box(0, 1.3, 18.82, 2.8, 2.16, 0.04, 0xc89a60, "lit");
  b.glow(0, 1.4, 18.6, 3.2, 2.4, 0xffc070, 0.25);
  toro(s, 2.2, 9.9, 0.27);
  for (const [x, z] of [
    [2.4, 12.6],
    [-2.4, 15.2],
    [-2.4, 17.4],
  ] as const)
    lamp(s, x, z, "andon", 0.27);
  s.tree(2.0, 15.8, 3.4, 1.1, 7, 0.27);
  for (let i = 0; i < 7; i++) s.leaf(2.0 + Math.cos(i * 0.9) * 0.9, 2.8 + 0.3 * Math.sin(i * 1.7), 15.8 + Math.sin(i * 0.9) * 0.9, 0.24, 0.2, 0.24, 0xe8a0b8);
  b.box(-2.7, 1.33, 9.6, 0.36, 2.2, 0.12, 0x5a4636);
  s.sign(-2.7, 1.38, 9.53, 0.32, 2.0, Math.PI, kanban("石畳小路", "#f2e6cc", "#1a1410", "#5a4636"), 128);
  s.sign(0, 0.11, 8.98, 2.6, 0.18, Math.PI, plaque("石畳小路", "STONE LANE · 神楽坂の路地", "#1c1a18", "#f2e6cc", "#d8a860"), 384);
}

function sweetsShop(s: Square, cone: Bodies, rig: Rig) {
  const f = frontage(s, -1);
  shop(s, -1, 7.5, 18.5, {
    height: 8.2,
    wall: 0x2a201a,
    trim: 0x1a1410,
    room: 0xb08850,
    floor: 0x4a3a2c,
    seed: 31,
    lattice: true,
    name: fascia("甘味処 月の舟", "KANMI · SWEETS", "#1a1410", "#f2e6cc", "#c8a060"),
    noren: noren("甘味", "#283a6a", "#f2ece0"),
    hang: kanban("あんみつ", "#f2e6cc", "#7a1a1a"),
    inside: (f, zc) => {
      f.box(2.6, 0.5, zc + 2.2, 0.8, 1.0, 3.6, 0x5a3a28);
      f.box(2.6, 1.25, zc + 2.2, 0.8, 0.5, 3.6, 0xd8e8f0, "glass");
      f.box(2.6, 1.03, zc + 2.2, 0.7, 0.03, 3.4, 0xfff0d8, "lit");
      for (let k = 0; k < 14; k++) f.box(2.45 + (k % 2) * 0.28, 1.1, zc + 0.7 + k * 0.22, 0.14, 0.08, 0.14, pick([0xf4c8d0, 0x8ab060, 0xf4efe0, 0x8a4a2a, 0xe8b040], k));
      for (const z of [zc - 3, zc - 1.4]) {
        f.box(1.6, 0.42, z, 0.7, 0.06, 1.1, 0x7a2020);
        f.box(1.6, 0.2, z, 0.6, 0.4, 1.0, 0x3a2a20);
        f.round(2.6, 0.72, z, 0.3, 0.04, 0x5a3a28);
        f.round(2.6, 0.78, z, 0.07, 0.08, 0xe8e0d0);
      }
      f.box(4.2, 2.4, zc - 2.2, 0.06, 1.4, 0.9, 0xe8dcc0);
      s.leaf(f.X(4.1), 2.9, zc - 2.2, 0.2, 0.3, 0.12, 0xd86a8a);
    },
  });
  // Red-felt bench under a backlit paper parasol, and a hanging lantern.
  f.box(-1.1, 0.45, 10.6, 0.7, 0.08, 2.0, 0xb02a2a);
  for (const e of [-0.85, 0.85]) f.box(-1.1, 0.21, 10.6 + e, 0.6, 0.42, 0.08, 0x3a2a20);
  f.box(-1.1, 1.25, 10.6, 0.05, 2.5, 0.05, 0x5a3a2a, "paint");
  const i = cone.add(new T.Color(1.5, 0.26, 0.18));
  rig.on(() => cone.put(i, f.X(-1.1), 2.6, 10.6, 2.3, 0.55, 2.3));
  s.kit.box(f.X(-0.5), 2.9, 16.2, 0.36, 0.5, 0.36, 0xff7a4a, "lit", 0, 0, true);
  s.kit.glow(f.X(-0.5), 2.9, 16.2, 1.4, 1.4, 0xff8a50, 0.4);
}

function parasolShop(s: Square, cone: Bodies, rig: Rig) {
  const f = frontage(s, 1);
  const paper = [new T.Color(1.5, 0.28, 0.16), new T.Color(0.25, 0.4, 1.1), new T.Color(1.4, 0.95, 0.3), new T.Color(1.0, 0.35, 0.7), new T.Color(0.3, 0.9, 0.6)];
  shop(s, 1, 7.5, 18.5, {
    height: 9,
    wall: 0x3a2a22,
    trim: 0x1a1410,
    room: 0xb89060,
    floor: 0x4a3a2c,
    seed: 37,
    name: fascia("和傘 紙ノ屋", "WAGASA · 和傘店", "#1a1410", "#f2e6cc", "#d86a4a"),
    hang: kanban("番傘", "#f2e6cc", "#1a1410"),
    awning: [0x2a2622],
    inside: (f, zc) => {
      for (let k = 0; k < 12; k++)
        s.kit.box(f.X(3.9), 1.1, zc - 3 + k * 0.5, 0.09, 1.9, 0.09, pick([0x8a2a20, 0x2a3a6a, 0xb8902a, 0x6a2a4a], k), "paint", 0.08 * Math.sin(k), 0, true);
      f.box(2.2, 0.45, zc + 2.4, 0.9, 0.9, 1.8, 0x5a3a28);
      f.box(2.2, 0.92, zc + 2.4, 1.0, 0.04, 1.9, 0xe8dcc0);
    },
  });
  // Open parasols hang under the ceiling and lean toward the square outside.
  const spots = [
    { d: 2.2, y: 3.1, z: 10.4, r: 1.7, tilt: 0 },
    { d: 2.2, y: 3.1, z: 13, r: 1.7, tilt: 0 },
    { d: 2.2, y: 3.1, z: 15.6, r: 1.7, tilt: 0 },
    { d: -1.0, y: 1.7, z: 9.3, r: 1.9, tilt: 0.7 },
    { d: -1.0, y: 2.0, z: 11.7, r: 2.0, tilt: 0.55 },
    { d: -1.0, y: 1.6, z: 14.6, r: 1.8, tilt: 0.75 },
    { d: -1.0, y: 1.9, z: 17.0, r: 1.9, tilt: 0.6 },
  ];
  const ids = spots.map((p, k) => cone.add(pick(paper, k)));
  for (const p of spots.filter((p) => p.tilt)) {
    f.box(p.d, p.y / 2, p.z, 0.04, p.y, 0.04, 0x5a3a2a);
    f.box(p.d, 0.04, p.z, 0.4, 0.08, 0.4, 0x2a2622);
  }
  rig.on(() => spots.forEach((p, k) => cone.put(ids[k]!, f.X(p.d), p.y, p.z, p.r, 0.42 * p.r * (p.tilt ? 0.6 : 0.35), p.r, 0, 0, -p.tilt)));
  f.glow(-1.2, 1.8, 13.2, 6, 2.4, 0xffa070, 0.18);
}

// Below the parapet: a lane, a torii and stone steps lined with lanterns up
// to the shrine hall among cedars.
function shrine(s: Square, rig: Rig, paper: Bodies) {
  const b = s.kit,
    k = s.skyline;
  const stone = 0x6e6a62,
    earth = 0x1c2620,
    wall = 0x55524c,
    wood = 0x5a2a1e,
    roof = 0x2a2c30,
    top = LOW + 11;
  for (const x of [-22, -9, 9, 22]) lamp(s, x, 36.6, "andon", LOW);
  b.box(0, LOW + 0.08, 37.8, 120, 0.16, 0.3, wall);
  b.box(0, (LOW + top) / 2, 80, 90, 11, 36, earth);
  for (const side of [-1, 1])
    for (const [z0, z1, h] of [
      [40, 46, 2],
      [46, 52, 5],
      [52, 62, 8.5],
    ] as const) {
      b.box(side * 25, LOW + h / 2, (z0 + z1) / 2, 43, h, z1 - z0, earth);
      b.box(side * 25, LOW + h / 2, z0 - 0.05, 43, h, 0.12, wall);
      for (let i = 0; i < 7; i++) s.leaf(side * (5 + i * 2.6), LOW + h + 0.3, z0 + 0.6, 0.9, 0.6, 0.6, pick([0x2f4a32, 0x24402c, 0x3a5a3a], i + h));
    }
  // Stone steps and sloped balustrades.
  const N = 36,
    z0 = 40,
    z1 = 62,
    rise = 11 / N,
    tread = (z1 - z0) / N;
  for (let i = 0; i < N; i++) b.box(0, LOW + ((i + 1) * rise) / 2, z0 + (i + 0.5) * tread, 6, (i + 1) * rise, tread, i % 2 ? stone : 0x76726a);
  const L = Math.hypot(z1 - z0, 11),
    a = Math.atan2(11, z1 - z0);
  for (const side of [-1, 1]) b.box(side * 3.3, LOW + 5.5 + 0.5, (z0 + z1) / 2, 0.4, 1.0, L, 0x7a766e, "paint", 0, 0, false, -a);
  for (const i of [2, 8, 14, 20, 26, 32]) for (const side of [-1, 1]) toro(s, side * 2.6, z0 + (i + 0.5) * tread, LOW + (i + 1) * rise);
  torii(s, 38.6, LOW, 5.4, 6.4, (g, h) => {
    fill(g, "#1c1a18", 0, 0, 1000, h);
    vertical(g, "灯明", 500, h * 0.3, h * 0.4, h * 0.34, "#e8c060", true);
  });
  torii(s, 63.5, top, 4.6, 5.0);
  b.box(-4.4, LOW + 1.3, 38.0, 0.5, 2.6, 0.5, 0x8a867c);
  s.sign(-4.4, LOW + 1.4, 37.74, 0.42, 2.3, Math.PI, kanban("灯明神社", "#d8d2c4", "#1a1612", "#8a867c"), 128);
  // Strings of lanterns across the steps.
  const strings: P3[] = [];
  for (const [z, y] of [
    [44, LOW + 6.8],
    [54, LOW + 10.6],
  ] as const) {
    for (const side of [-1, 1]) b.rod(side * 3.7, (LOW + y + 0.3) / 2, z, 0.06, y - LOW + 0.3, 0x3a2a20);
    b.box(0, y + 0.08, z, 7.4, 0.02, 0.02, 0x1a1412);
    for (let i = 0; i < 7; i++) strings.push([-2.4 + i * 0.8, y - 0.1 * Math.cos(((i - 3) / 3) * 1.2), z]);
  }
  // Shrine hall.
  b.box(0, top + 0.45, 75, 13, 0.9, 11, 0x8a867c);
  for (let i = 0; i < 3; i++) b.box(0, top + 0.15 + i * 0.3, 69.2 + i * 0.3, 4, 0.3, 0.6, stone);
  b.box(0, top + 2.9, 75.5, 10, 4, 8, wood);
  b.box(0, top + 2.6, 71.48, 8.4, 2.8, 0.06, 0xd89a58, "lit");
  for (let x = -4.0; x <= 4.0; x += 0.35) b.box(x, top + 2.6, 71.43, 0.04, 2.8, 0.04, wood);
  for (const x of [-4.9, -1.6, 1.6, 4.9]) b.box(x, top + 2.9, 71.3, 0.36, 4, 0.36, 0xc8442c, "paint", 0, 0, true);
  for (let i = 0; i < 6; i++) b.box(0, top + 5.0 + i * 0.42, 75.5, 14.5 - i * 1.6, 0.42, 12 - i * 1.7, roof);
  b.box(0, top + 7.7, 75.5, 7, 0.4, 0.6, roof);
  for (const e of [-1, 1]) b.box(e * 3.5, top + 7.9, 75.5, 0.4, 0.5, 0.7, 0xc8a040, "alloy");
  b.box(0, top + 4.55, 71.0, 0.28, 8.6, 0.28, 0xd8c890, "paint", Math.PI / 2, 0, true);
  for (let x = -3.6; x <= 3.6; x += 1.2) b.box(x, top + 4.15, 70.95, 0.18, 0.5, 0.02, 0xf4f0e8);
  b.box(0, top + 1.3, 70.6, 2.2, 0.8, 0.9, wood);
  b.glow(0, top + 2.6, 70.8, 9, 4, 0xffb060, 0.3);
  s.pool(0, top + 4, 69, -5);
  for (let i = 0; i < 6; i++) strings.push([-5 + i * 2, top + 4.85, 70.4]);
  chochin(rig, paper, strings, new T.Color(2.6, 1.2, 0.5));
  // Cedars on the terraces and around the hall.
  const cedars: [number, number, number, number, number][] = [
    [-8, 43, 7, 2.4, LOW + 2],
    [8.5, 44.5, 7.5, 2.4, LOW + 2],
    [-12, 49, 9, 3, LOW + 5],
    [11, 50, 9.5, 3, LOW + 5],
    [-9, 57, 11, 3.2, LOW + 8.5],
    [10, 58, 10, 3.2, LOW + 8.5],
    [-12, 70, 14, 4, top],
    [12, 72, 13, 4, top],
    [-7, 86, 15, 4.5, top],
    [8, 88, 14, 4.5, top],
  ];
  cedars.forEach(([x, z, h, r, y], i) => {
    if (!s.low || i % 2 === 0) s.tree(x, z, h, r, i * 3 + 1, y);
  });
  // Hillside roofs and distant towers.
  for (const side of [-1, 1])
    for (let i = 0; i < 5; i++) {
      const x = side * (18 + i * 6),
        z = 44 + i * 5,
        y = LOW + [2, 2, 5, 8.5, 8.5][i]!;
      k.add(x, y, z, 5.5, 4 + 2 * rnd(i, side), 6, 0x3a3634, 0);
      k.add(x, y + 4 + 2 * rnd(i, side), z, 6.2, 0.6, 6.8, 0x2a2c30, 1);
    }
  for (const [x, z, w, h] of [
    [-40, 150, 22, 60],
    [-6, 170, 18, 84],
    [30, 160, 22, 70],
  ] as const) {
    k.add(x, LOW, z, w, h, 18, 0x343e4e, 0);
    k.add(x, LOW + h, z, w + 0.4, 0.8, 18.4, 0xcfe8ff, 2);
  }
}

export function ushigomeKagurazaka(s: Square) {
  s.root.name = "arrival · Ushigome-kagurazaka";
  const rig = new Rig(s);
  const paper = rig.shape(new T.SphereGeometry(0.5, 12, 8), new T.MeshBasicMaterial({ toneMapped: false }), "kagurazaka · lanterns");
  const cone = rig.shape(new T.ConeGeometry(0.5, 1, 20, 1, true), new T.MeshBasicMaterial({ toneMapped: false, side: T.DoubleSide }), "kagurazaka · parasols");
  exit(s, { code: "E05", ring: OEDO, ja: "牛込神楽坂", en: "Ushigome-kagurazaka", back: "新宿へ戻る  Back to Shinjuku", paper: "#f4efe4", ink: "#1a1612", roof: 0x2a2622, post: 0x3a3430, tiled: true });
  edges(s, { kerb: 0x3a3632, cap: 0x6a645c, greens: [0x2f4a32, 0x3a5a3a, 0x24402c, 0x4a6a40], bench: 0x5a3a28, lamp: (x, z) => lamp(s, x, z, "andon") });
  stoneLane(s);
  sweetsShop(s, cone, rig);
  parasolShop(s, cone, rig);
  const ink = ["#1a1410", "#f2e6cc", "#c8a060"] as const;
  plain(s, [
    { side: -1, z0: -1.5, z1: 7.5, ja: "料亭 かぐら", en: "RYŌTEI", height: 7.6, wall: 0x2a201a, trim: 0x1a1410, room: 0xa07848, ink, colors: [0x8a2a20, 0xd8c8a8, 0x3a3a3a], lattice: true, curtain: "かぐら" },
    { side: -1, z0: 18.5, z1: 32.5, ja: "酒舗 たる", en: "SAKE", height: 9.2, wall: 0x3a3028, trim: 0x1a1410, room: 0xb89060, ink, colors: [0x2a4a3a, 0x8a6a3a, 0xe8e0d0, 0x3a2a20], awning: 0x2a2622 },
    { side: 1, z0: -1.5, z1: 7.5, ja: "箸と器 はし", en: "CHOPSTICKS", height: 8.4, wall: 0x4a3a2e, trim: 0x1a1410, room: 0xc0a070, ink, colors: [0x8a2a20, 0x2a2a2a, 0xc8a050, 0x6a3a2a] },
    { side: 1, z0: 18.5, z1: 32.5, ja: "扇子 おうぎ", en: "FANS", height: 7.8, wall: 0x2a201a, trim: 0x1a1410, room: 0xb08858, ink, colors: [0xd84a3a, 0xe8c070, 0x3a5a8a, 0xe8e0d0], lattice: true, curtain: "扇" },
  ]);
  drop(s, { wall: 0x4a4640, cap: 0x6a665e, rail: 0x1c1a18, timber: true });
  shrine(s, rig, paper);
  backdrop(s, [0x3a3634, 0x34383e, 0x403a36, 0x2e3238], 0xffe2b8);
  rig.done();
  s.walk([[-11.5, 5.5], [11.5, 5.5], [11.8, 27.5], [-11.8, 27.5]], s.low ? 3 : 5, 0, 1.1);
  for (const side of [-1, 1]) s.walk([[side * 2.2, 1.8], [side * 12, 6.5], [side * 12.4, 29], [side * 5, 29], [side * 4.8, 8.2]], s.low ? 1 : 2, 0, 1.0);
  s.walk([[-40, 34.2], [40, 34.2], [40, 35.6], [-40, 35.6]], s.low ? 2 : 4, LOW, 1.0);
  s.walk([[-6, 64.8], [6, 64.8], [6, 67], [-6, 67]], s.low ? 1 : 2, LOW + 11, 0.9);
}

// ---------------------------------------------------------------------------
// Ushigome-yanagichō: a willow court, a soba house and a pottery, and below
// the parapet a tram street in front of the tram museum.
function willow(s: Square, rig: Rig) {
  const b = s.kit;
  const brick = 0x5a3428,
    cap = 0x8a7a68,
    bark = 0x2e2a26;
  b.box(0, 0.08, 14, 7.2, 0.16, 10, 0x4a3a32);
  const R = 3.05,
    n = 22;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2,
      ry = -a - Math.PI / 2;
    b.box(Math.cos(a) * R, 0.36, 14 + Math.sin(a) * R, 0.92, 0.56, 0.32, brick, "paint", 0, ry);
    b.box(Math.cos(a) * R, 0.66 + (i % 2) * 0.005, 14 + Math.sin(a) * R, 0.96, 0.05, 0.46, cap, "paint", 0, ry);
  }
  b.box(0, 0.55, 14, 5.9, 0.1, 5.9, 0x2a2018, "paint", 0, 0, true);
  for (let i = 0; i < 10; i++) s.leaf(Math.cos(i * 0.63) * 2.3, 0.72, 14 + Math.sin(i * 0.63) * 2.3, 0.3, 0.2, 0.3, pick([0x3a5a3a, 0x4a6a40], i));
  b.box(0.15, 1.8, 14, 0.62, 2.6, 0.62, bark, "paint", -0.06, 0, true);
  b.box(0.35, 3.8, 14.1, 0.42, 1.8, 0.42, bark, "paint", -0.15, 0, true);
  for (let i = 0; i < 5; i++) {
    const a = i * 1.26,
      cx = Math.cos(a) * 1.5,
      cz = 14 + Math.sin(a) * 1.5;
    const dx = cx - 0.4,
      dz = cz - 14.1,
      dy = 1.3,
      l = Math.hypot(dx, dy, dz);
    b.box(0.4 + dx / 2, 4.3 + dy / 2, 14.1 + dz / 2, 0.16, l, 0.16, bark, "paint", 0, Math.atan2(dx, dz), true, Math.atan2(Math.hypot(dx, dz), dy));
    s.leaf(cx, 5.5 + 0.2 * Math.sin(i), cz, 1.1, 0.6, 1.1, pick([0x3c6c5e, 0x4a7c6a, 0x2f5a4c], i));
  }
  // Hanging strands sway from the crown.
  const count = s.low ? 44 : 84;
  const greens = [new T.Color(0.2, 0.42, 0.24), new T.Color(0.28, 0.5, 0.3), new T.Color(0.16, 0.34, 0.22), new T.Color(0.34, 0.56, 0.32)];
  const strands = Array.from({ length: count }, (_, i) => {
    const a = i * 2.399,
      r = 0.7 + 2.3 * Math.sqrt((i + 0.5) / count),
      y = 5.7 - 0.28 * r * r;
    return { x: 0.3 + Math.cos(a) * r, z: 14 + Math.sin(a) * r, y, L: y - (1.1 + 0.9 * rnd(i, 4)), ry: rnd(i, 9) * Math.PI, ph: rnd(i, 2) * 6.28, id: rig.light.add(pick(greens, i)) };
  });
  rig.on((t) => {
    for (const p of strands) {
      const rx = 0.05 * Math.sin(t * 0.8 + p.ph) + 0.025 * Math.sin(t * 1.9 + p.ph * 1.7),
        rz = 0.04 * Math.sin(t * 0.7 + p.ph * 1.3);
      const h = p.L / 2,
        ox = h * Math.sin(rz),
        oy = -h * Math.cos(rz) * Math.cos(rx),
        oz = -h * Math.cos(rz) * Math.sin(rx);
      const c = Math.cos(p.ry),
        sn = Math.sin(p.ry);
      rig.light.put(p.id, p.x + ox * c + oz * sn, p.y + oy, p.z - ox * sn + oz * c, 0.16, p.L, 0.02, p.ry, rx, rz);
    }
  });
  for (const [x, z] of [
    [-1.6, 12.2],
    [1.8, 12.6],
    [0.2, 16.4],
  ] as const) {
    b.box(x, 0.62, z, 0.2, 0.04, 0.2, 0xfff0c0, "lit");
    b.glow(x, 1.6, z, 1.6, 2.6, 0xc8f0b0, 0.22);
  }
  s.pool(0.3, 4.5, 14, 3.4);
  for (const [x, z] of [
    [-3.3, 9.3],
    [3.3, 9.3],
    [-3.3, 18.7],
    [3.3, 18.7],
  ] as const) {
    b.box(x, 0.45, z, 0.22, 0.9, 0.22, 0x3a3e44, "alloy");
    b.box(x, 0.98, z, 0.26, 0.2, 0.26, 0xfff0d8, "lit", 0, 0, true);
  }
  s.sign(0, 0.09, 8.98, 2.6, 0.15, Math.PI, plaque("柳の広場", "WILLOW COURT", "#2a201a", "#f0e6d0", "#9ac88a"), 384);
}

function sobaShop(s: Square) {
  const f = frontage(s, -1);
  shop(s, -1, 7.5, 18.5, {
    height: 8.6,
    wall: 0x3a2c22,
    trim: 0x1c1612,
    room: 0xb89a70,
    floor: 0x4a3a2c,
    seed: 21,
    name: fascia("手打ち蕎麦 柳庵", "SOBA · NOODLES", "#1c1612", "#f0e6d0", "#c8a060"),
    noren: noren("そば", "#f2ece0", "#1c1612"),
    hang: kanban("蕎麦", "#f0e6d0", "#1c1612"),
    inside: (f, zc) => {
      f.box(1.0, 0.45, zc - 3, 1.2, 0.9, 2.4, 0x8a6a4a);
      f.box(1.0, 0.92, zc - 3, 1.0, 0.04, 2.0, 0xe8e0cc);
      s.kit.box(f.X(1.0), 0.98, zc - 3, 0.07, 1.2, 0.07, 0xc8a878, "paint", 0, 0, true, Math.PI / 2);
      for (let k = 0; k < 3; k++) for (let m = 0; m < 4; m++) f.round(3.6, 0.95 + m * 0.12, zc - 3.4 + k * 0.6, 0.22, 0.1, 0x9a7a4a);
      f.box(3.6, 0.45, zc - 2.8, 0.6, 0.9, 2.0, 0x6a4a30);
      f.box(2.6, 0.5, zc + 1.8, 0.6, 1.0, 5, 0x6a4a30);
      f.box(2.6, 1.02, zc + 1.8, 0.7, 0.04, 5.1, 0xd8c8a0);
      for (let k = 0; k < 5; k++) f.round(1.9, 0.38, zc - 0.2 + k * 1.0, 0.16, 0.76, 0x3a2a20);
      for (let k = 0; k < 5; k++) f.box(4.25, 2.6, zc - 1 + k * 0.8, 0.04, 0.9, 0.3, 0xf0e6d0);
    },
  });
  for (const z of [9.4, 16.6]) {
    s.kit.box(f.X(-0.5), 2.7, z, 0.4, 0.56, 0.4, 0xff5a3a, "lit", 0, 0, true);
    s.kit.box(f.X(-0.5), 3.0, z, 0.28, 0.05, 0.28, 0x1a1412, "paint", 0, 0, true);
    s.kit.glow(f.X(-0.5), 2.7, z, 1.4, 1.4, 0xff7a4a, 0.45);
  }
}

function potteryShop(s: Square) {
  const f = frontage(s, 1);
  const glaze = [0x8ab0a0, 0x2a3a6a, 0xb07a3a, 0xe8e0d0, 0x5a3a2a, 0x6a8a6a];
  shop(s, 1, 7.5, 18.5, {
    height: 10,
    wall: 0x7a4030,
    trim: 0xd8c8a8,
    room: 0xc0a070,
    seed: 27,
    name: fascia("陶器 柳窯", "POTTERY · 陶器店", "#2a1a14", "#f0e2c8", "#d89a5a"),
    hang: kanban("器", "#f0e2c8", "#5a2a1a"),
    awning: [0x5a3a2a],
    inside: (f, zc, wz) => {
      for (let r = 0; r < 3; r++) {
        f.box(4.05, 0.7 + r * 0.9, zc, 0.5, 0.04, wz - 1.4, 0x8a6a4a);
        for (let k = 0; k < 14; k++) {
          const tall = rnd(k, r) > 0.6;
          f.round(4.0, 0.72 + r * 0.9 + (tall ? 0.16 : 0.07), zc - 4.2 + k * 0.65, tall ? 0.13 : 0.2, tall ? 0.32 : 0.14, pick(glaze, k * 5 + r));
        }
      }
      f.round(1.4, 0.4, zc + 2, 0.32, 0.8, 0x5a5a5a, "alloy");
      f.round(1.4, 0.84, zc + 2, 0.36, 0.06, 0x6a6a6a, "alloy");
      f.round(1.4, 0.98, zc + 2, 0.14, 0.22, 0xb88a5a);
      f.box(2.2, 0.45, zc - 2, 1.0, 0.9, 2.4, 0x6a4a34);
      for (let k = 0; k < 4; k++) f.round(2.2, 0.98, zc - 2.9 + k * 0.6, 0.18, 0.12, pick(glaze, k + 1));
    },
  });
  for (const [z, r, h, c] of [
    [9.3, 0.38, 0.9, 0x5a3a2a],
    [10.4, 0.3, 0.6, 0x8ab0a0],
    [15.6, 0.34, 0.75, 0x2a3a6a],
    [16.8, 0.42, 1.0, 0xb07a3a],
  ] as const) {
    f.box(-1.0, 0.15, z, 0.9, 0.3, 0.9, 0x6a665e);
    f.round(-1.0, 0.3 + h / 2, z, r, h, c);
    f.round(-1.0, 0.3 + h + 0.05, z, r * 0.6, 0.1, c);
  }
}

// Tram street with catenary and two trams, then the museum's glass hall with a
// preserved car inside, under a gable with a clock.
function tramMuseum(s: Square, rig: Rig) {
  const b = s.kit,
    k = s.skyline;
  const brick = 0x7a3e2e,
    cream = 0xe0d4b8,
    iron = 0x2a2e34,
    roof = 0x3a3e44,
    y0 = LOW;
  b.box(0, y0 + 0.02, 38.6, 280, 0.04, 4.8, 0x3a3836);
  for (const tz of [37.4, 39.8]) for (const e of [-0.72, 0.72]) b.box(0, y0 + 0.06, tz + e, 280, 0.06, 0.08, 0x9a9a9a, "alloy");
  for (let x = -60; x <= 60; x += 20) {
    b.rod(x, y0 + 3.2, 36.0, 0.09, 6.4, iron);
    b.box(x, y0 + 6.1, 37.8, 0.06, 0.06, 3.8, iron, "alloy");
  }
  for (const tz of [37.4, 39.8]) b.box(0, y0 + 5.9, tz, 280, 0.015, 0.015, 0x202020);
  trains(
    rig,
    [
      { z: 37.4, dir: 1, speed: 5.5, phase: 40, band: 0x2a6a5a },
      { z: 39.8, dir: -1, speed: 5, phase: 170, band: 0xb8402a },
    ],
    { y: y0 + 0.1, cars: 1, len: 12.5, w: 2.3, h: 2.9, span: 260, body: cream, roof: 0x5a5e64, windows: 7, wire: y0 + 5.9 },
  );
  for (const x of [-14, 14]) lamp(s, x, 43.4, "globe", y0);
  // The hall.
  b.box(0, y0 + 0.3, 44.8, 26, 0.6, 2.2, 0x8a8478);
  for (const e of [-1, 1]) {
    b.box(e * 15.5, y0 + 6, 58, 3, 12, 24, brick);
    for (const y of [2.4, 6.4]) {
      b.box(e * 15.5, y0 + y + 1.2, 45.95, 1.4, 2.2, 0.06, 0xffd8a0, "lit");
      b.box(e * 15.5, y0 + y + 2.4, 45.9, 1.7, 0.2, 0.14, cream);
    }
  }
  b.box(0, y0 + 6, 69.5, 28, 12, 1, brick);
  b.box(0, y0 + 0.15, 58, 28, 0.3, 23, 0x8a7a68);
  b.box(0, y0 + 5.2, 68.96, 27.6, 10, 0.06, 0x9a7a5a, "lit");
  b.box(0, y0 + 10.4, 58, 28, 0.2, 23, 0xe8dcc8);
  b.box(0, y0 + 5.2, 46.1, 28, 10.4, 0.06, 0xc8d8e0, "glass");
  for (let x = -14; x <= 14; x += 2.8) b.box(x, y0 + 5.2, 46.0, 0.14, 10.4, 0.14, iron, "alloy");
  for (const y of [3.6, 7.0, 10.4]) b.box(0, y0 + y, 46.0, 28, 0.14, 0.14, iron, "alloy");
  for (let i = 0; i < 6; i++) b.box(0, y0 + 10.6 + i * 0.55, 58, 34 - i * 5.4, 0.55, 25, roof);
  b.box(0, y0 + 11.4, 45.7, 18, 1.2, 0.5, cream);
  b.box(0, y0 + 11.4, 45.42, 18.2, 1.0, 0.06, brick);
  s.sign(0, y0 + 11.4, 45.38, 17.6, 0.9, Math.PI, fascia("電車記念館", "TRAM MUSEUM", "#2a3a34", "#f0e6d0", "#e8c27a"), 1024);
  b.box(0, y0 + 13.3, 45.45, 2.4, 0.12, 2.4, cream, "paint", 0, 0, true, Math.PI / 2);
  s.sign(0, y0 + 13.3, 45.37, 2.1, 2.1, Math.PI, (g, h) => {
    g.fillStyle = "#f4ecd8";
    g.beginPath();
    g.arc(500, h / 2, 480, 0, Math.PI * 2);
    g.fill();
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      write(g, String(i || 12), 500 + Math.sin(a) * 380, h / 2 - Math.cos(a) * 380, 90, "#2a2a2a", "center", true);
    }
  }, 256);
  for (const [len, ang, w] of [
    [0.6, 4.54, 0.09],
    [0.85, 4.19, 0.06],
  ] as const)
    b.box(-Math.sin(ang) * len * 0.45, y0 + 13.3 + Math.cos(ang) * len * 0.45, 45.32, w, len, 0.02, 0x1a1a1a, "paint", ang);
  b.glow(0, y0 + 13.3, 45.1, 3.2, 3.2, 0xfff0d0, 0.25);
  // The preserved car inside and its plinth track.
  const tz = 56,
    ty = y0 + 0.6;
  b.box(0, y0 + 0.45, tz, 18, 0.3, 3.4, 0x5a5048);
  for (const e of [-0.72, 0.72]) b.box(0, y0 + 0.64, tz + e, 18, 0.08, 0.08, 0x9a9a9a, "alloy");
  b.box(0, ty + 0.25, tz, 11, 0.5, 1.8, 0x2a2c30);
  b.box(0, ty + 2.0, tz, 12, 3.0, 2.3, 0xb8402a);
  b.box(0, ty + 1.2, tz, 12.02, 0.36, 2.34, cream);
  b.box(0, ty + 3.6, tz, 11.4, 0.2, 1.8, 0x3a3e44);
  for (let i = 0; i < 7; i++) b.box(-4.8 + i * 1.6, ty + 2.4, tz - 1.16, 1.1, 0.9, 0.02, 0xffd8a0, "lit");
  for (const x of [-8, 0, 8]) b.glow(x, y0 + 8.5, 52, 5, 4, 0xffe0b0, 0.2);
  s.pool(0, y0 + 9, 50, -6);
  for (const e of [-1, 1]) {
    b.box(e * 12, y0 + 1.4, 48.5, 1.6, 2.4, 0.06, 0x2a3a34);
    s.sign(e * 12, y0 + 1.4, 48.46, 1.5, 2.2, Math.PI, (g, h) => {
      fill(g, "#2a3a34", 0, 0, 1000, h);
      write(g, e < 0 ? "夜間開館" : "柳町線", 500, h * 0.2, 150, "#f0e6d0", "center", true);
      write(g, e < 0 ? "NIGHT OPENING" : "THE OLD LINE", 500, h * 0.34, 80, "#e8c27a");
      write(g, e < 0 ? "毎週金・土 21時まで" : "1911 — 1968", 500, h * 0.5, 80, "#f0e6d0");
    }, 192);
  }
  // Neighbourhood around the museum and towers beyond.
  for (const [x, z, w, h, d] of [
    [-30, 50, 16, 14, 12],
    [-28, 66, 18, 22, 16],
    [30, 52, 18, 12, 12],
    [31, 68, 16, 26, 16],
    [-50, 58, 18, 30, 20],
    [52, 60, 20, 24, 20],
  ] as const) {
    k.add(x, y0, z, w, h, d, pick([0x3a4658, 0x46505e, 0x404a58, 0x5a4038], x + z), 0);
    k.add(x, y0 + h, z, w + 0.3, 0.6, d + 0.3, 0xffe2b8, 2);
  }
  for (const [x, z, w, h] of [
    [-24, 150, 22, 70],
    [8, 168, 20, 96],
    [40, 156, 24, 58],
  ] as const) {
    k.add(x, y0, z, w, h, 18, 0x343e4e, 0);
    k.add(x, y0 + h, z, w + 0.4, 0.8, 18.4, 0xcfe8ff, 2);
  }
}

export function ushigomeYanagicho(s: Square) {
  s.root.name = "arrival · Ushigome-yanagicho";
  const rig = new Rig(s);
  exit(s, { code: "E04", ring: OEDO, ja: "牛込柳町", en: "Ushigome-yanagichō", back: "新宿へ戻る  Back to Shinjuku", paper: "#f4f6f8", ink: "#14161a", roof: 0x3a4048, post: 0x2a2e34 });
  edges(s, { kerb: 0x5a3428, cap: 0x8a7a68, greens: [0x2f5a4c, 0x3c6c5e, 0x27484f, 0x4a7c6a], bench: 0x6a5040, lamp: (x, z) => lamp(s, x, z, "globe") });
  willow(s, rig);
  sobaShop(s);
  potteryShop(s);
  const ink = ["#2a201a", "#f0e6d0", "#d8a860"] as const;
  plain(s, [
    { side: -1, z0: -1.5, z1: 7.5, ja: "八百屋 柳青果", en: "GREENGROCER", height: 8.4, wall: 0x4a4038, trim: 0x2a201a, room: 0xc0a878, ink, colors: [0xd84a3a, 0xf2a03a, 0x6a9a3a, 0xe8d040, 0x8a3a6a], awning: 0x2a6a4a },
    { side: -1, z0: 18.5, z1: 32.5, ja: "喫茶 ポプラ", en: "KISSA · COFFEE", height: 11.2, wall: 0x5a3a2e, trim: 0xd8c8a8, room: 0xb88a5a, ink: ["#3a1a14", "#f6e6cc", "#e8a860"], colors: [0x8a5a3a, 0xe8e0d0, 0x3a2a20], awning: 0x8a2a20 },
    { side: 1, z0: -1.5, z1: 7.5, ja: "金物 やなぎ", en: "HARDWARE", height: 9.6, wall: 0x4a4e54, trim: 0x2a2e34, room: 0xb8b0a0, ink: ["#2a2e34", "#f0f0e8", "#e8c040"], colors: [0x8a8e94, 0xb84a2a, 0x3a5a8a, 0xd8c040] },
    { side: 1, z0: 18.5, z1: 32.5, ja: "銭湯 柳湯", en: "SENTŌ · BATHHOUSE", height: 8.2, wall: 0x2a2a2e, trim: 0x1a1a1e, room: 0xc0a880, ink: ["#1a2a4a", "#f2ece0", "#e8a860"], colors: [0xe8e0d0, 0x3a6a9a, 0xd8a040], curtain: "ゆ" },
  ]);
  s.skyline.add(31, 0, 27, 1.6, 26, 1.6, 0x5a3428, 1);
  drop(s, { wall: 0x4e4a46, cap: 0x7a7470, rail: 0x2a2e34, timber: false });
  tramMuseum(s, rig);
  backdrop(s, [0x3a4658, 0x46505e, 0x404a58, 0x4a3a34], 0xffe2b8);
  rig.done();
  s.walk([[-11.5, 5.5], [11.5, 5.5], [11.8, 27.5], [-11.8, 27.5]], s.low ? 3 : 5, 0, 1.15);
  for (const side of [-1, 1]) s.walk([[side * 2.2, 1.8], [side * 12, 6.5], [side * 12.4, 29], [side * 5, 29], [side * 4.8, 8.2]], s.low ? 1 : 2, 0, 1.1);
  s.walk([[-50, 33.6], [50, 33.6], [50, 34.4], [-50, 34.4]], s.low ? 2 : 4, LOW, 1.1);
  s.walk([[-11, 42.2], [11, 42.2], [11, 43.0], [-11, 43.0]], s.low ? 1 : 3, LOW, 0.9);
}
