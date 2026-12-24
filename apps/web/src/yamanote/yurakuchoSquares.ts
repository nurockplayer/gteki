import * as T from "three";
import { fill, frontage, massing, roundel, vertical, write, type Square } from "./arrivalSquare.ts";

// Street squares for two more Yurakucho line stops, both at golden hour.
// Gokokuji (Y11) is an autumn temple approach under ginkgo; Edogawabashi (Y12)
// is a spring canal promenade under cherry blossom. Same local frame as the
// other squares: the top stair landing is the origin, the square opens toward
// +Z. The walkable rectangle |x| < 14, 0 < z < 32 stays clear of every static
// object except the solid island |x| < 3.6, 9 < z < 19. Everything else stands
// on or beyond the boundary. Businesses, temple and artworks are invented.

type Draw = (g: CanvasRenderingContext2D, h: number) => void;
type Face = ReturnType<typeof frontage>;
type Kit = Square["kit"];
type V3 = readonly [number, number, number];

const GOLD = "#b68a3f";
const HAZE = "vec3(1.02,.69,.46)";
const NOISE = `
float hash(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);}
float fbm(vec2 p){return .5*noise(p)+.25*noise(p*2.03+7.1)+.125*noise(p*4.07+3.3);}
`;

// ---------------------------------------------------------------------------
// Geometry helpers on the shared Kit (all instanced).

// A box whose long axis runs from p to q.
function beam(b: Kit, p: V3, q: V3, w: number, h: number, color: number, finish: "paint" | "alloy" | "lit" = "paint") {
  const dx = q[0] - p[0],
    dy = q[1] - p[1],
    dz = q[2] - p[2];
  const run = Math.hypot(dx, dz),
    len = Math.hypot(run, dy);
  b.box((p[0] + q[0]) / 2, (p[1] + q[1]) / 2, (p[2] + q[2]) / 2, w, h, len, color, finish, 0, Math.atan2(dx, dz), false, -Math.atan2(dy, run));
}
// A round rod from p to q.
function strut(b: Kit, p: V3, q: V3, r: number, color: number, finish: "paint" | "alloy" | "lit" = "paint") {
  const dx = q[0] - p[0],
    dy = q[1] - p[1],
    dz = q[2] - p[2];
  const run = Math.hypot(dx, dz);
  b.box((p[0] + q[0]) / 2, (p[1] + q[1]) / 2, (p[2] + q[2]) / 2, r * 2, Math.hypot(run, dy), r * 2, color, finish, 0, Math.atan2(dx, dz), true, Math.atan2(run, dy));
}

// A hipped tile roof with its ridge along x and swept-up corners. y is the
// eave line, hw and hd the half extents at the eave, ridge the half length of
// the ridge (0 for a pyramid). Strips follow the hips exactly, round tiles run
// down every other strip, and timber rafters show under the eave.
type Roof = { x: number; y: number; z: number; hw: number; hd: number; rise: number; ridge: number; sweep: number; tile: number; wood?: number; step?: number; bare?: boolean };
function roof(s: Square, r: Roof) {
  const b = s.kit;
  const step = r.step ?? 0.3;
  const side = Math.max(r.hw - r.ridge, 0.01);
  const a = Math.atan2(r.rise, r.hd),
    sb = Math.atan2(r.rise, side);
  const lift = (u: number) => r.sweep * u * u * u;
  const rib = new T.Color(r.tile).multiplyScalar(1.22).getHex();
  const edge = new T.Color(r.tile).multiplyScalar(0.7).getHex();
  const nx = Math.max(2, Math.round((2 * r.hw) / step)),
    wx = (2 * r.hw) / nx;
  for (let i = 0; i < nx; i++) {
    const x = -r.hw + (i + 0.5) * wx,
      ax = Math.abs(x);
    const reach = ax <= r.ridge ? 1 : 1 - (ax - r.ridge) / side;
    if (reach < 0.03) continue;
    const up = lift(ax / r.hw),
      len = (r.hd * reach) / Math.cos(a);
    for (const dir of [-1, 1]) {
      const zc = r.z + dir * (r.hd - (r.hd * reach) / 2),
        yc = r.y + up + (r.rise * reach) / 2;
      b.box(r.x + x, yc, zc, wx + 0.012, 0.16, len, r.tile, "paint", 0, 0, false, dir * a);
      if (i % 2) b.box(r.x + x, yc + 0.1 * Math.cos(a), zc + dir * 0.1 * Math.sin(a), 0.12, len, 0.12, rib, "paint", 0, 0, true, -dir * (Math.PI / 2 - a));
      // Eave tile and, where the roof has timber, the rafter ends beneath.
      b.box(r.x + x, r.y + up - 0.02, r.z + dir * (r.hd + 0.04), wx + 0.012, 0.2, 0.16, edge);
      if (r.wood !== undefined && i % 2 === 0) b.box(r.x + x, r.y + up - 0.24, r.z + dir * (r.hd - 0.35), 0.09, 0.11, 0.8, r.wood);
    }
  }
  const nz = Math.max(2, Math.round((2 * r.hd) / step)),
    wz = (2 * r.hd) / nz;
  for (let j = 0; j < nz; j++) {
    const z = -r.hd + (j + 0.5) * wz,
      az = Math.abs(z);
    const reach = 1 - az / r.hd;
    if (reach < 0.03) continue;
    const up = lift(az / r.hd),
      len = (side * reach) / Math.cos(sb);
    for (const dir of [-1, 1]) {
      const xc = r.x + dir * (r.hw - (side * reach) / 2),
        yc = r.y + up + (r.rise * reach) / 2;
      b.box(xc, yc, r.z + z, len, 0.16, wz + 0.012, r.tile, "paint", -dir * sb);
      if (j % 2) b.box(xc + dir * 0.1 * Math.sin(sb), yc + 0.1 * Math.cos(sb), r.z + z, 0.12, len, 0.12, rib, "paint", dir * (Math.PI / 2 - sb), 0, true);
      b.box(r.x + dir * (r.hw + 0.04), r.y + up - 0.02, r.z + z, 0.16, 0.2, wz + 0.012, edge);
      if (r.wood !== undefined && j % 2 === 0) b.box(r.x + dir * (r.hw - 0.35), r.y + up - 0.24, r.z + z, 0.8, 0.11, 0.09, r.wood);
    }
  }
  // Hip ridges climb from each swept corner to the ridge ends.
  const top = r.y + r.rise;
  for (const sx of [-1, 1])
    for (const sz of [-1, 1])
      beam(b, [r.x + sx * (r.hw + 0.05), r.y + r.sweep + 0.12, r.z + sz * (r.hd + 0.05)], [r.x + sx * r.ridge, top + 0.12, r.z], 0.22, 0.24, edge);
  if (r.ridge > 0 && !r.bare) {
    b.box(r.x, top + 0.2, r.z, 2 * r.ridge + 0.3, 0.34, 0.34, edge);
    b.box(r.x, top + 0.42, r.z, 2 * r.ridge + 0.1, 0.1, 0.2, rib);
    for (const sx of [-1, 1]) {
      b.box(r.x + sx * (r.ridge + 0.15), top + 0.42, r.z, 0.2, 0.75, 0.5, edge);
      b.box(r.x + sx * (r.ridge + 0.22), top + 0.86, r.z, 0.14, 0.3, 0.18, edge, "paint", -sx * 0.5);
    }
  }
}

// A street-facing roof slope on a frontage, eave toward the square. A run of
// round tiles, an eave board and a ridge cap. Heights are at the eave.
function slope(f: Face, z0: number, z1: number, eave: number, out: number, deep: number, rise: number, tile: number) {
  const b = Math.atan2(rise, deep + out),
    len = Math.hypot(deep + out, rise);
  const dc = (deep - out) / 2,
    yc = eave + rise / 2,
    zc = (z0 + z1) / 2,
    wz = z1 - z0;
  const rib = new T.Color(tile).multiplyScalar(1.25).getHex();
  f.box(dc, yc, zc, len, 0.14, wz, tile, "paint", b);
  for (let z = z0 + 0.14; z < z1 - 0.05; z += 0.28) f.box(dc - 0.08 * Math.sin(b), yc + 0.08 * Math.cos(b), z, len, 0.07, 0.1, rib, "paint", b);
  f.box(-out - 0.02, eave - 0.06, zc, 0.12, 0.2, wz + 0.04, new T.Color(tile).multiplyScalar(0.7).getHex());
  f.box(deep, eave + rise + 0.08, zc, 0.3, 0.2, wz + 0.04, rib);
}

// Granite kasuga lantern: plinth, shaft, firebox, swept cap and jewel.
function stoneLantern(b: Kit, x: number, z: number, k = 1, y = 0) {
  const stone = 0x8c8678,
    dark = 0x6a655b;
  b.box(x, y + 0.12 * k, z, 0.7 * k, 0.24 * k, 0.7 * k, dark, "paint", 0, 0, true);
  b.box(x, y + 0.3 * k, z, 0.5 * k, 0.14 * k, 0.5 * k, stone, "paint", 0, 0.52, true);
  b.box(x, y + 0.78 * k, z, 0.2 * k, 0.86 * k, 0.2 * k, stone, "paint", 0, 0, true);
  b.box(x, y + 1.26 * k, z, 0.56 * k, 0.12 * k, 0.56 * k, stone, "paint", 0, 0.52, true);
  b.box(x, y + 1.5 * k, z, 0.38 * k, 0.36 * k, 0.38 * k, dark);
  for (const [dx, dz] of [
    [0.2, 0],
    [-0.2, 0],
    [0, 0.2],
    [0, -0.2],
  ] as const)
    b.box(x + dx * k, y + 1.5 * k, z + dz * k, dx ? 0.02 : 0.18 * k, 0.18 * k, dz ? 0.02 : 0.18 * k, 0xffc46a, "lit");
  b.box(x, y + 1.76 * k, z, 0.82 * k, 0.1 * k, 0.82 * k, stone, "paint", 0, 0.52, true);
  b.box(x, y + 1.86 * k, z, 0.5 * k, 0.14 * k, 0.5 * k, stone, "paint", 0, 0.52, true);
  b.box(x, y + 2.02 * k, z, 0.16 * k, 0.2 * k, 0.16 * k, stone, "paint", 0, 0, true);
}

// ---------------------------------------------------------------------------
// Trees as leaf masses in the shared foliage batch.
function trunk(s: Square, x: number, z: number, h: number, r: number, lean: number, ry: number, y = 0) {
  const tx = x + Math.sin(ry) * lean * h,
    tz = z + Math.cos(ry) * lean * h;
  strut(s.kit, [x, y, z], [tx, y + h, tz], r, s.day ? 0x4a3a30 : 0x2b2f33);
  return [tx, y + h, tz] as const;
}

// Ginkgo: a tall column of butter-yellow masses, thinning toward the top.
function ginkgo(s: Square, x: number, z: number, h: number, seed: number, y = 0, shade = true) {
  const golds = [0xe8b423, 0xf2c53a, 0xd9a21c, 0xf6d460, 0xc99a1a];
  trunk(s, x, z, h * 0.72, 0.17, 0, 0, y);
  const n = s.low ? 6 : 10;
  for (let i = 0; i < n; i++) {
    const u = i / (n - 1);
    const r = (1 - 0.6 * u) * (h * 0.2);
    const a = seed * 1.7 + i * 2.4;
    const cy = y + h * (0.32 + 0.62 * u);
    for (let k = 0; k < (u < 0.7 ? 2 : 1); k++) {
      const off = r * (0.45 + 0.25 * k);
      s.leaf(x + Math.cos(a + k * 3) * off, cy, z + Math.sin(a + k * 3) * off, r * 0.9, r * 0.75, r * 0.9, golds[(i + k + seed) % golds.length]!);
    }
  }
  if (shade) s.trees.push(new T.Vector4(x, z, h * 0.22, h * 0.6));
}

// Cherry: a leaning trunk, spreading limbs and broad flat clouds of blossom.
function sakura(s: Square, x: number, z: number, h: number, spread: number, ry: number, seed: number, y = 0, shade = true) {
  const blush = [0xf6c6d2, 0xf2b3c6, 0xfad7e0, 0xeea7bd, 0xf8e0e6];
  const [tx, ty, tz] = trunk(s, x, z, h * 0.45, 0.2, 0.18, ry, y);
  const n = s.low ? 5 : 8;
  for (let i = 0; i < n; i++) {
    const a = seed * 2.1 + (i * Math.PI * 2) / n;
    const r = spread * (0.55 + 0.3 * Math.sin(seed + i * 1.9));
    const cx = tx + Math.cos(a) * r + Math.sin(ry) * spread * 0.35,
      cz = tz + Math.sin(a) * r + Math.cos(ry) * spread * 0.35;
    const cy = ty + h * (0.12 + 0.16 * Math.sin(i * 2.3 + seed) ** 2);
    strut(s.kit, [tx, ty - 0.2, tz], [tx + (cx - tx) * 0.8, cy - 0.3, tz + (cz - tz) * 0.8], 0.07, 0x3a2e28);
    const m = spread * (0.42 + 0.12 * Math.cos(i * 3.1 + seed));
    s.leaf(cx, cy, cz, m * 1.25, m * 0.62, m * 1.25, blush[(i + seed) % blush.length]!);
    if (!s.low && i % 2) s.leaf(cx * 0.6 + tx * 0.4, cy + m * 0.4, cz * 0.6 + tz * 0.4, m, m * 0.55, m, blush[(i + seed + 2) % blush.length]!);
  }
  s.leaf(tx, ty + h * 0.3, tz, spread * 0.6, spread * 0.4, spread * 0.6, blush[seed % blush.length]!);
  if (shade) s.trees.push(new T.Vector4(tx, tz, spread * 1.3, ty + h * 0.2));
}

// Dark evergreen cone (cedar or pine wood on the temple hill).
function cedar(s: Square, x: number, z: number, h: number, seed: number, y = 0) {
  const greens = [0x2f4a22, 0x3a5426, 0x26401e, 0x44592a];
  trunk(s, x, z, h * 0.5, 0.16, 0, 0, y);
  const n = s.low ? 3 : 5;
  for (let i = 0; i < n; i++) {
    const u = i / (n - 1);
    const r = h * 0.17 * (1 - 0.75 * u) + 0.3;
    s.leaf(x, y + h * (0.35 + 0.6 * u), z, r, r * 0.9, r, greens[(i + seed) % greens.length]!);
  }
}

// ---------------------------------------------------------------------------
// Shared shaders.
// Custom surfaces work in the square's own frame so the parent may move it.
const LOCAL_CAMERA = "camL=(inverse(modelMatrix)*vec4(cameraPosition,1.)).xyz;";
const haze = (c: string, p: string) => `mix(${c},${HAZE},(1.-exp(-distance(${p},camL)*.0088))*exp(-max(${p}.y,0.)*.0045)*.9)`;

// Figures, cars and birds: soft lambert under the shared low sun, with haze.
function bodyMaterial() {
  return new T.ShaderMaterial({
    vertexShader: `
      varying vec3 wp,nW,col;
      void main(){
        vec4 l=modelMatrix*instanceMatrix*vec4(position,1.);
        wp=l.xyz; col=instanceColor;
        nW=normalize(mat3(modelMatrix)*mat3(instanceMatrix)*normal);
        gl_Position=projectionMatrix*viewMatrix*l;
      }`,
    fragmentShader: `
      varying vec3 wp,nW,col;
      void main(){
        vec3 N=normalize(nW), V=normalize(cameraPosition-wp);
        float rim=pow(1.-max(dot(V,N),0.),3.);
        vec3 c=col*(vec3(.36,.36,.44)+.18*N.y+vec3(1.25,.82,.45)*max(dot(N,normalize(vec3(1.,.36,-1.42))),0.))+vec3(.5,.32,.18)*rim*.5;
        c=mix(c,${HAZE},(1.-exp(-distance(wp,cameraPosition)*.009))*.85);
        gl_FragColor=vec4(c,1.);
        #include <colorspace_fragment>
      }`,
  });
}

// Falling leaves and petals (shape 0 ginkgo fan, 1 petal) and incense smoke
// (shape 2), animated entirely on the GPU: one draw, no per-frame uploads.
type Drift = {
  shape: 0 | 1 | 2;
  count: number;
  at: (i: number) => V3; // spawn point (top of the fall or smoke source)
  fall: number; // fall height, or rise height for smoke
  wind: number; // drift along +x in m/s
  wrap: number; // x span the drift wraps within
  size: number;
  speed: number;
  colors: number[];
};
function drift(s: Square, sets: Drift[]) {
  const pos: number[] = [],
    seed: number[] = [],
    span: number[] = [],
    tint: number[] = [];
  const c = new T.Color();
  let k = 0;
  for (const d of sets) {
    const n = s.low ? Math.ceil(d.count * 0.45) : d.count;
    for (let i = 0; i < n; i++, k++) {
      const h = (v: number) => {
        const x = Math.sin(k * 127.1 + v * 311.7) * 43758.5453;
        return x - Math.floor(x);
      };
      const p = d.at(i);
      pos.push(p[0], p[1], p[2]);
      seed.push(h(1), d.speed * (0.7 + 0.6 * h(2)), d.size * (0.7 + 0.6 * h(3)), d.shape);
      span.push(d.fall, d.wrap, d.wind);
      c.setHex(d.colors[i % d.colors.length]!);
      tint.push(c.r, c.g, c.b);
    }
  }
  const g = new T.BufferGeometry();
  g.setAttribute("position", new T.Float32BufferAttribute(pos, 3));
  g.setAttribute("seed", new T.Float32BufferAttribute(seed, 4));
  g.setAttribute("span", new T.Float32BufferAttribute(span, 3));
  g.setAttribute("tint", new T.Float32BufferAttribute(tint, 3));
  const px = { value: 400 };
  const material = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { time: s.time, px },
    vertexShader: `
      uniform float time,px;
      attribute vec4 seed; attribute vec3 span,tint;
      varying vec3 vCol; varying float vShape,vSpin,vFlip,vAlpha;
      void main(){
        vec3 p=position; float ph=seed.x, sz=seed.z;
        vShape=seed.w; vCol=tint; vSpin=0.; vFlip=1.;
        if(seed.w<1.5){
          float u=fract(ph+time*seed.y/span.x);
          p.y-=span.x*u;
          p.x+=mod(fract(ph*7.13)*span.y+time*span.z,span.y)-fract(ph*7.13)*span.y;
          p.x+=sin(time*1.3+ph*40.)*.35; p.z+=cos(time*1.1+ph*31.)*.35;
          vAlpha=smoothstep(0.,.06,u)*(1.-smoothstep(.93,1.,u));
          vSpin=time*(1.2+ph*2.)+ph*20.; vFlip=cos(time*(1.6+ph*2.5)+ph*9.);
        } else {
          float u=fract(ph+time*seed.y);
          p.y+=u*span.x;
          p.x+=sin(u*4.+ph*20.)*.2*u+u*u*span.z;
          p.z+=cos(u*3.+ph*13.)*.16*u;
          sz*=.35+1.9*u;
          vAlpha=smoothstep(0.,.12,u)*(1.-u)*.3;
        }
        vec4 mv=modelViewMatrix*vec4(p,1.);
        gl_PointSize=min(sz*px*projectionMatrix[1][1]/max(-mv.z,.1),96.);
        gl_Position=projectionMatrix*mv;
      }`,
    fragmentShader: `
      varying vec3 vCol; varying float vShape,vSpin,vFlip,vAlpha;
      void main(){
        vec2 q=gl_PointCoord*2.-1.; q.y=-q.y;
        vec4 o;
        if(vShape>1.5){
          o=vec4(vCol,(1.-smoothstep(.15,1.,length(q)))*vAlpha);
          if(o.a<.004) discard;
        } else {
          float cs=cos(vSpin), sn=sin(vSpin);
          q=mat2(cs,-sn,sn,cs)*q; q.x/=max(abs(vFlip),.22);
          float m;
          if(vShape<.5){
            vec2 f=q+vec2(0.,.7); float r=length(f), a=atan(f.x,f.y);
            m=step(r,1.3)*step(abs(a),.85)*step(.15,r)*(1.-step(abs(a),.07)*step(1.,r));
            m=max(m,step(abs(q.x),.06)*step(q.y,-.5)*step(-.98,q.y));
          } else {
            m=step(length(q*vec2(1.7,1.)),.92)*(1.-step(length(q-vec2(0.,1.)),.3));
          }
          if(m<.5) discard;
          o=vec4(vCol*(.72+.4*abs(vFlip)),vAlpha);
        }
        gl_FragColor=o;
        #include <colorspace_fragment>
      }`,
  });
  const points = new T.Points(g, material);
  points.name = "arrival · drift";
  points.frustumCulled = false;
  const size = new T.Vector2();
  points.onBeforeRender = (renderer) => {
    px.value = renderer.getDrawingBufferSize(size).y * 0.5;
  };
  s.root.add(points);
}

// Paper lanterns that sway on their cords: one instanced draw. Each glows
// from within; ribs and lacquered caps are drawn by the shader.
type Hang = { x: number; y: number; z: number; r: number; h: number; color: number; cord: number };
function lanterns(s: Square, list: Hang[]) {
  if (!list.length) return;
  const material = new T.ShaderMaterial({
    vertexShader: `
      varying float ly; varying vec3 col;
      void main(){ ly=position.y; col=instanceColor;
        gl_Position=projectionMatrix*viewMatrix*modelMatrix*instanceMatrix*vec4(position,1.); }`,
    fragmentShader: `
      varying float ly; varying vec3 col;
      void main(){
        float rib=.8+.2*smoothstep(.15,.85,abs(sin(ly*44.)));
        vec3 c=col*1.6*rib*(1.-ly*ly*1.6);
        if(abs(ly)>.41) c=vec3(.07,.05,.045);
        gl_FragColor=vec4(c,1.);
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new T.InstancedMesh(new T.SphereGeometry(0.5, 14, 12), material, list.length);
  const c = new T.Color();
  list.forEach((l, i) => mesh.setColorAt(i, c.setHex(l.color)));
  mesh.name = "arrival · lanterns";
  mesh.frustumCulled = false;
  s.root.add(mesh);
  // Cords are static; the lantern pivots about the cord's foot.
  list.forEach((l) => s.kit.box(l.x, l.y + l.h / 2 + l.cord / 2, l.z, 0.025, l.cord, 0.025, 0x2a2420));
  const m = new T.Matrix4(),
    r = new T.Matrix4(),
    sc = new T.Matrix4();
  const sway = (t: number) => {
    list.forEach((l, i) => {
      const a = 0.05 * Math.sin(t * 1.1 + l.x * 0.7 + l.z) + 0.025 * Math.sin(t * 2.3 + i);
      m.makeTranslation(l.x, l.y + l.h / 2, l.z);
      m.multiply(r.makeRotationFromEuler(new T.Euler(a * 0.6, 0, a)));
      m.multiply(sc.makeTranslation(0, -l.h / 2, 0));
      m.multiply(sc.makeScale(l.r * 2, l.h, l.r * 2));
      mesh.setMatrixAt(i, m);
    });
    mesh.instanceMatrix.needsUpdate = true;
  };
  sway(0);
  s.tick(sway);
}

// Cars on a street beyond the square: body and cabin in one instanced draw.
function traffic(s: Square, lanes: { z: number; v: number }[], y: number, span: number) {
  const cars = lanes.flatMap((lane, li) => Array.from({ length: s.low ? 1 : 2 }, (_, i) => ({ ...lane, x0: i * span + li * 31 })));
  const mesh = new T.InstancedMesh(new T.BoxGeometry(), bodyMaterial(), cars.length * 3);
  const paints = [0xe8e4dc, 0x2a2e36, 0x8a2a2a, 0x5a6470, 0x2f5a46, 0xd8c8a0];
  const c = new T.Color();
  cars.forEach((_, i) => {
    mesh.setColorAt(i * 3, c.setHex(paints[i % paints.length]!));
    mesh.setColorAt(i * 3 + 1, c.setHex(0x22303c));
    mesh.setColorAt(i * 3 + 2, c.setHex(0x141414));
  });
  mesh.name = "arrival · traffic";
  mesh.frustumCulled = false;
  s.root.add(mesh);
  const o = new T.Object3D();
  const set = (i: number, x: number, yy: number, z: number, w: number, h: number, d: number) => {
    o.position.set(x, yy, z);
    o.scale.set(w, h, d);
    o.updateMatrix();
    mesh.setMatrixAt(i, o.matrix);
  };
  s.tick((t) => {
    cars.forEach((car, i) => {
      const x = T.MathUtils.euclideanModulo(car.x0 + car.v * t, span * 2) - span;
      set(i * 3, x, y + 0.58, car.z, 4.2, 0.72, 1.72);
      set(i * 3 + 1, x - Math.sign(car.v) * 0.25, y + 1.18, car.z, 2.3, 0.52, 1.58);
      set(i * 3 + 2, x, y + 0.24, car.z, 3.6, 0.36, 1.6);
    });
    mesh.instanceMatrix.needsUpdate = true;
  });
}

// Pigeons that peck, wander a little and turn: body, head and tail instanced.
function pigeons(s: Square, spots: V3[]) {
  const n = s.low ? Math.ceil(spots.length / 2) : spots.length;
  const mesh = new T.InstancedMesh(new T.SphereGeometry(0.5, 8, 6), bodyMaterial(), n * 3);
  const c = new T.Color();
  for (let i = 0; i < n; i++) {
    const grey = [0x8a8e98, 0x6e727c, 0x9a9aa0, 0x5a5650][i % 4]!;
    mesh.setColorAt(i * 3, c.setHex(grey));
    mesh.setColorAt(i * 3 + 1, c.setHex(0x4a5a5a));
    mesh.setColorAt(i * 3 + 2, c.setHex(0x3a3c44));
  }
  mesh.name = "arrival · pigeons";
  mesh.frustumCulled = false;
  s.root.add(mesh);
  const base = new T.Matrix4(),
    part = new T.Matrix4(),
    m = new T.Matrix4(),
    sc = new T.Matrix4();
  const put = (i: number, x: number, y: number, z: number, sx: number, sy: number, sz: number, rx = 0) => {
    part.makeTranslation(x, y, z);
    if (rx) part.multiply(sc.makeRotationX(rx));
    part.multiply(sc.makeScale(sx, sy, sz));
    m.multiplyMatrices(base, part);
    mesh.setMatrixAt(i, m);
  };
  s.tick((t) => {
    for (let i = 0; i < n; i++) {
      const [x, y, z] = spots[i]!;
      const w = t * 0.23 + i * 1.9;
      const px = x + 0.35 * Math.sin(w) + 0.15 * Math.sin(w * 2.7),
        pz = z + 0.3 * Math.cos(w * 0.8);
      const heading = Math.atan2(Math.cos(w) * 0.35, -Math.sin(w * 0.8) * 0.24) + (Math.sin(t * 0.6 + i) > 0.7 ? 1.2 : 0);
      const peck = Math.max(0, Math.sin(t * 4.2 + i * 2.3)) ** 6;
      base.makeRotationY(heading).setPosition(px, y, pz);
      put(i * 3, 0, 0.13, 0, 0.17, 0.15, 0.3, -0.25);
      put(i * 3 + 1, 0, 0.26 - 0.15 * peck, 0.14 + 0.06 * peck, 0.09, 0.1, 0.1);
      put(i * 3 + 2, 0, 0.14, -0.2, 0.08, 0.03, 0.16, 0.3);
    }
    mesh.instanceMatrix.needsUpdate = true;
  });
}

// ---------------------------------------------------------------------------
// Typography helpers for the sign atlas.

// A shop curtain cut into panels; the lettering runs across the slits, which
// the atlas alpha test leaves open.
const noren =
  (text: string, bg: string, ink: string, panels: number, serif = true): Draw =>
  (g, h) => {
    const gap = 16,
      pw = (1000 - gap * (panels - 1)) / panels;
    for (let i = 0; i < panels; i++) fill(g, bg, i * (pw + gap), 0, pw, h);
    fill(g, "rgba(0,0,0,.22)", 0, 0, 1000, h * 0.07);
    write(g, text, 500, h * 0.56, Math.min(h * 0.5, 860 / Math.max(1, Array.from(text).length)), ink, "center", serif);
  };
// Old shop boards read right to left.
const rtl = (g: CanvasRenderingContext2D, text: string, cx: number, y: number, size: number, color: string) => {
  const cs = Array.from(text);
  cs.forEach((c, i) => write(g, c, cx + ((cs.length - 1) / 2 - i) * size * 1.08, y, size, color, "center", true));
};
const border = (g: CanvasRenderingContext2D, h: number, color: string, w: number, inset = 0) => {
  g.strokeStyle = color;
  g.lineWidth = w;
  g.strokeRect(inset + w / 2, inset + w / 2, 1000 - 2 * inset - w, h - 2 * inset - w);
};
// Overlapping wave scales (seigaiha) for cloth and paper.
const waves = (g: CanvasRenderingContext2D, h: number, r: number, ink: string, bg: string) => {
  fill(g, bg, 0, 0, 1000, h);
  g.strokeStyle = ink;
  g.lineWidth = r * 0.12;
  for (let row = 0, y = 0; y < h + r; row++, y += r * 0.5)
    for (let x = row % 2 ? r : 0; x < 1000 + r; x += r * 2)
      for (const k of [1, 0.7, 0.4]) {
        g.beginPath();
        g.arc(x, y, r * k, Math.PI, 0);
        g.stroke();
      }
};

// ---------------------------------------------------------------------------
// Gokokuji (Y11): autumn temple approach.
const RED = 0xc23a1e,
  PLASTER = 0xeee6d6,
  STONE = 0x9a9486,
  TILE = 0x3d4046,
  BRASS = 0xd8a648;

// Timber Metro shelter with a small hipped tile roof over the stair head.
function y11Exit(s: Square) {
  const b = s.kit,
    wood = 0x5a3a24;
  for (const side of [-1, 1]) {
    for (const z of [-0.3, -1.9]) {
      b.box(side * 2.95, 1.5, z, 0.22, 3, 0.22, wood);
      b.box(side * 2.95, 0.08, z, 0.4, 0.16, 0.4, 0x8a8277);
    }
    b.box(side * 2.95, 2.9, -1.1, 0.18, 0.22, 1.8, wood);
  }
  for (const z of [-0.3, -1.9]) b.box(0, 2.9, z, 6.2, 0.22, 0.18, wood);
  roof(s, { x: 0, y: 3.15, z: -1.1, hw: 3.6, hd: 1.75, rise: 0.85, ridge: 2.4, sweep: 0.18, tile: TILE, wood: 0x6a4a30, step: 0.34 });
  for (const x of [-1.8, 0, 1.8]) b.box(x, 3.02, -1.1, 0.24, 0.03, 0.24, 0xfff0c8, "lit");
  b.box(0, 2.47, -0.24, 5.9, 0.64, 0.06, wood);
  s.sign(0, 2.47, -0.2, 5.8, 0.56, 0, (g, h) => {
    fill(g, "#f2ead8", 0, 0, 1000, h);
    fill(g, GOLD, 0, h - 8, 1000, 8);
    roundel(g, 50, h / 2 - 3, 38, GOLD, "Y11");
    write(g, "護国寺", 104, 36, 48, "#1d2328", "left", true);
    write(g, "Gokokuji", 106, 76, 21, "#3a4248", "left");
    write(g, "地下鉄のりば ↓", 968, 34, 32, "#1d2328", "right");
    write(g, "有楽町線  ·  池袋へ戻る  Back to Ikebukuro", 968, 74, 18, "#7a5522", "right");
  }, 1024);
  const px = -3.55;
  b.box(px, 1.9, -1.25, 0.5, 3.8, 0.3, 0x2f2a26, "alloy");
  for (const [z, ry] of [
    [-1.09, 0],
    [-1.41, Math.PI],
  ] as const)
    s.sign(px, 2.4, z, 0.44, 2.6, ry, (g, h) => {
      fill(g, "#f2ead8", 0, 0, 1000, h);
      roundel(g, 500, 520, 380, GOLD, "Y11");
      vertical(g, "護国寺駅", 500, 1500, 900, 760, "#1d2328", true);
      write(g, "METRO", 500, h - 260, 210, "#7a5522");
    }, 128);
}

// Granite kerbs with clipped azalea and autumn maple, a stone fence at the
// road, a plastered wall with the temple notice board behind the stairs.
function y11Boundary(s: Square) {
  const b = s.kit;
  const shrubs = [0x3e5a22, 0x4a6a28, 0x56702a, 0x3a5424];
  for (const side of [-1, 1]) {
    const x = side * 14.45;
    b.box(x, 0.18, 16, 0.9, 0.36, 32, 0x8c8678);
    b.box(x, 0.37, 16, 0.96, 0.04, 32.06, 0xa8a294);
    b.box(x, 0.4, 16, 0.72, 0.04, 31.8, 0x3b2e22);
    for (let z = 0.6; z < 31.6; z += 1.05) {
      const k = Math.round(z * 3 + side);
      const maple = k % 7 === 0;
      s.leaf(x + 0.12 * Math.sin(k), 0.66, z, 0.44, maple ? 0.4 : 0.3, 0.46, maple ? 0xc8521e : shrubs[k % shrubs.length]!);
    }
    for (let i = 0; i < 26; i++) {
      const z = 0.4 + ((i * 7.31) % 31.2);
      b.box(x + 0.3 * Math.sin(i * 2.1), 0.43, z, 0.07, 0.01, 0.06, i % 3 ? 0xf0c030 : 0xd9a21c, "paint", 0, i);
    }
    stoneLantern(b, side * 15.35, 4.4, 0.8);
    stoneLantern(b, side * 15.35, 27.4, 0.8);
    // Back wall either side of the stairs.
    const xc = side * 8.54;
    b.box(xc, 0.45, -0.55, 10.92, 0.9, 0.5, 0xd9c08a);
    b.box(xc, 0.1, -0.55, 11.0, 0.2, 0.56, 0x8c8678);
    b.box(xc, 0.97, -0.55, 11.1, 0.12, 0.72, TILE);
    b.box(xc, 1.06, -0.55, 11.1, 0.08, 0.3, 0x55585e);
    // Five white rule lines mark the wall of a temple of standing.
    for (let k = 0; k < 5; k++) b.box(xc, 0.3 + k * 0.12, -0.29, 10.8, 0.025, 0.02, 0xfaf6ec);
  }
  // Notice board: this month's words, brushed.
  const nb = -8.5;
  for (const x of [nb - 1.2, nb + 1.2]) b.box(x, 1.3, -0.95, 0.12, 2.6, 0.12, 0x4a3426);
  b.box(nb, 1.95, -0.95, 2.5, 1.35, 0.08, 0x4a3426);
  roof(s, { x: nb, y: 2.72, z: -0.95, hw: 1.45, hd: 0.38, rise: 0.22, ridge: 1.2, sweep: 0.05, tile: TILE, step: 0.24 });
  s.sign(nb, 1.95, -0.9, 2.3, 1.2, 0, (g, h) => {
    fill(g, "#f4eedd", 0, 0, 1000, h);
    border(g, h, "#4a3426", 10, 6);
    write(g, "今月のことば", 880, 60, 34, "#8a3a22", "center", true);
    vertical(g, "ありがとうは", 700, 120, 62, 58, "#1d1a16", true);
    vertical(g, "心のともしび", 560, 170, 62, 58, "#1d1a16", true);
    g.fillStyle = "#b8281e";
    g.fillRect(380, 420, 44, 44);
    write(g, "掲示伝道", 160, h - 60, 30, "#6a5a4a", "center", true);
  }, 512);
  // A stone stele on the right names the old temple town.
  b.box(8.5, 1.25, -1.1, 0.9, 2.5, 0.34, 0x7a766c);
  b.box(8.5, 0.15, -1.1, 1.3, 0.3, 0.7, 0x8c8678);
  s.sign(8.5, 1.45, -0.92, 0.62, 1.9, 0, (g, h) => {
    vertical(g, "音羽門前町", 500, 330, 590, 540, "#2a2824", true);
  }, 128);
  // Tamagaki: stone posts and rails along the road side.
  b.box(0, 0.15, 32.3, 28.4, 0.3, 0.55, 0x8c8678);
  for (const y of [0.62, 1.06]) b.box(0, y, 32.3, 28.2, 0.11, 0.15, STONE);
  for (let i = 0; i <= 20; i++) {
    const x = -14 + i * 1.4;
    b.box(x, 0.72, 32.3, 0.24, 0.9, 0.24, 0xa49e90);
    b.box(x, 1.22, 32.3, 0.2, 0.12, 0.2, 0xa49e90, "paint", 0, Math.PI / 4);
  }
}

// The hero: a two-tier vermilion gate on a granite podium, guardians behind
// lattice, paper lanterns, an incense burner and a pair of stone lanterns.
function y11Gate(s: Square, hang: Hang[]) {
  const b = s.kit,
    gz = 15.8;
  b.box(0, 0.25, 14.45, 7.2, 0.5, 9.1, STONE);
  b.box(0, 0.52, 14.45, 7.1, 0.04, 9.0, 0xb0aa9c);
  b.box(0, 0.085, 9.45, 7.2, 0.17, 0.9, STONE);
  b.box(0, 0.255, 9.675, 7.2, 0.17, 0.45, STONE);
  const rows = [14.3, gz, 17.3],
    cols = [-3, -1, 1, 3];
  for (const x of cols)
    for (const z of rows) {
      b.box(x, 0.6, z, 0.55, 0.12, 0.55, 0x8a8478);
      b.box(x, 2.11, z, 0.36, 2.9, 0.36, RED, "paint", 0, 0, true);
      // Bracket set: bearing block, crossed arms, small blocks.
      b.box(x, 3.66, z, 0.42, 0.2, 0.42, RED);
      b.box(x, 3.83, z, 1.0, 0.14, 0.18, RED);
      b.box(x, 3.83, z, 0.18, 0.14, 1.0, RED);
      for (const [dx, dz] of [
        [0.42, 0],
        [-0.42, 0],
        [0, 0.42],
        [0, -0.42],
      ] as const)
        b.box(x + dx, 3.96, z + dz, 0.16, 0.12, 0.16, RED);
    }
  for (const z of [14.3, 17.3]) {
    b.box(0, 3.4, z, 6.6, 0.24, 0.2, RED);
    for (const side of [-1, 1]) b.box(side * 2, 2.75, z, 2.3, 0.16, 0.14, RED);
    b.box(0, 4.08, z, 7.0, 0.2, 0.22, RED);
    for (const x of [-3.31, 3.31]) b.box(x, 3.4, z, 0.03, 0.22, 0.18, PLASTER);
  }
  for (const x of [-3, 3]) {
    b.box(x, 3.4, gz, 0.2, 0.24, 3.4, RED);
    b.box(x, 4.08, gz, 0.22, 0.2, 3.8, RED);
  }
  for (const side of [-1, 1]) {
    const xc = side * 2;
    // Front lattice and the alcove behind it.
    for (let x = 1.24; x < 2.8; x += 0.12) b.box(side * x, 1.66, 14.3, 0.06, 1.9, 0.08, RED);
    b.box(xc, 2.64, 14.3, 1.64, 0.1, 0.12, RED);
    b.box(xc, 0.74, 14.3, 1.64, 0.12, 0.12, RED);
    b.box(xc, 3.03, 14.3, 1.64, 0.6, 0.08, PLASTER);
    b.box(xc, 2.0, gz, 1.64, 2.9, 0.12, PLASTER);
    b.box(xc, 2.0, 17.3, 1.64, 2.9, 0.12, PLASTER);
    b.box(side * 3, 2.0, 16.55, 0.1, 2.9, 1.3, PLASTER);
    // Guardian: one fist raised, one arm flung down and out.
    const flesh = 0x7a3626;
    b.box(xc, 0.8, 15.1, 1.4, 0.5, 1.0, 0x4a3a2e);
    for (const e of [-0.24, 0.24]) b.box(xc + e, 1.45, 15.1, 0.28, 0.8, 0.34, flesh, "paint", e * 0.3);
    b.box(xc, 1.78, 15.12, 0.86, 0.42, 0.5, 0x2e3a4a, "paint", 0, 0, true);
    b.box(xc, 2.32, 15.1, 0.74, 0.72, 0.46, flesh, "paint", 0, 0, true);
    b.box(xc, 2.86, 15.05, 0.36, 0.38, 0.36, flesh, "paint", 0, 0, true);
    b.box(xc, 3.08, 15.1, 0.14, 0.14, 0.14, 0x1a1614, "paint", 0, 0, true);
    strut(b, [xc - side * 0.4, 2.55, 15.1], [xc - side * 0.72, 3.02, 14.98], 0.1, flesh);
    b.box(xc - side * 0.74, 3.1, 14.96, 0.2, 0.2, 0.2, flesh, "paint", 0, 0, true);
    strut(b, [xc + side * 0.4, 2.55, 15.1], [xc + side * 0.62, 1.98, 14.9], 0.1, flesh);
    b.box(xc + side * 0.64, 1.9, 14.88, 0.18, 0.2, 0.18, flesh, "paint", 0, 0, true);
    beam(b, [xc - side * 0.5, 2.7, 15.2], [xc + side * 0.7, 2.1, 15.3], 0.05, 0.12, 0xd8c8a0);
    // Great paper lantern before each alcove, lettered directly on the paper.
    const lz = 13.8;
    b.box(xc, 3.28, 14.05, 0.06, 0.06, 0.5, 0x2a2420);
    b.box(xc, 3.06, lz, 0.03, 0.45, 0.03, 0x2a2420);
    b.box(xc, 2.25, lz, 0.84, 0.95, 0.84, 0xd8401e, "lit", 0, 0, true);
    for (const y of [1.72, 2.78]) b.box(xc, y, lz, 0.7, 0.09, 0.7, 0x1a1614, "paint", 0, 0, true);
    for (const y of [1.92, 2.12, 2.38, 2.58]) b.box(xc, y, lz, 0.862, 0.012, 0.862, 0x8a2010, "paint", 0, 0, true);
    s.sign(xc, 2.25, lz - 0.435, 0.32, 0.78, Math.PI, (g) => vertical(g, side < 0 ? "山門" : "奉納", 500, 560, 1220, 900, "#14100e", true), 96);
    b.glow(xc, 2.25, lz - 0.3, 1.8, 1.8, 0xff9a5a, 0.28);
  }
  // Skirt roof, balcony and the upper storey.
  roof(s, { x: 0, y: 4.2, z: gz, hw: 4.1, hd: 2.85, rise: 0.65, ridge: 2.4, sweep: 0.32, tile: TILE, wood: RED, step: 0.28, bare: true });
  b.box(0, 4.86, gz, 6.2, 0.12, 3.4, RED);
  for (const x of [-2.9, -1.45, 0, 1.45, 2.9])
    for (const z of [14.2, 17.4]) b.box(x, 4.63, z, 0.14, 0.34, 0.14, RED);
  const rail = (p: V3, q: V3) => {
    for (const y of [5.2, 5.45]) beam(b, [p[0], y, p[2]], [q[0], y, q[2]], 0.07, 0.06, RED);
  };
  rail([-3.05, 0, 14.15], [3.05, 0, 14.15]);
  rail([-3.05, 0, 17.45], [3.05, 0, 17.45]);
  rail([-3.05, 0, 14.15], [-3.05, 0, 17.45]);
  rail([3.05, 0, 14.15], [3.05, 0, 17.45]);
  for (let x = -3.05; x <= 3.06; x += 0.61)
    for (const z of [14.15, 17.45]) b.box(x, 5.2, z, 0.07, 0.56, 0.07, RED);
  for (const x of [-3.05, 3.05]) for (const z of [14.15, 17.45]) b.box(x, 5.56, z, 0.11, 0.16, 0.11, BRASS, "alloy", 0, 0, true);
  b.box(0, 5.96, gz, 5.1, 2.08, 2.3, PLASTER);
  for (const x of [-2.55, -0.85, 0.85, 2.55])
    for (const z of [14.62, 16.98]) {
      b.box(x, 5.96, z, 0.26, 2.08, 0.26, RED, "paint", 0, 0, true);
      b.box(x, 7.1, z, 0.34, 0.2, 0.34, RED);
      b.box(x, 7.25, z, 0.8, 0.12, 0.16, RED);
      b.box(x, 7.25, z, 0.16, 0.12, 0.8, RED);
    }
  for (const z of [14.62, 16.98]) {
    b.box(0, 6.92, z, 5.5, 0.16, 0.2, RED);
    b.box(0, 7.4, z, 6.0, 0.16, 0.22, RED);
  }
  b.box(0, 5.75, 14.6, 1.5, 1.6, 0.06, RED);
  for (let r = 0; r < 4; r++) for (const x of [-0.5, -0.2, 0.2, 0.5]) b.box(x, 5.15 + r * 0.4, 14.56, 0.05, 0.05, 0.03, BRASS, "alloy");
  for (const side of [-1, 1]) {
    b.box(side * 1.7, 6.0, 14.6, 1.4, 0.9, 0.05, 0x1f2a26);
    for (let x = 1.06; x < 2.36; x += 0.1) b.box(side * x, 6.0, 14.56, 0.04, 0.92, 0.04, 0x3f7a5a);
    b.box(side * 2.58, 6.0, gz, 0.05, 0.9, 1.3, 0x1f2a26);
    for (let z = gz - 0.6; z < gz + 0.62; z += 0.1) b.box(side * 2.62, 6.0, z, 0.04, 0.92, 0.04, 0x3f7a5a);
  }
  b.box(0, 6.95, 14.46, 0.7, 0.98, 0.04, BRASS, "alloy");
  b.box(0, 6.95, 14.42, 0.62, 0.9, 0.06, 0x1e1a16);
  s.sign(0, 6.95, 14.38, 0.5, 0.8, Math.PI, (g) => vertical(g, "瑞雲山", 500, 260, 560, 480, "#e8c46a", true), 96);
  roof(s, { x: 0, y: 7.55, z: gz, hw: 4.5, hd: 3.2, rise: 2.0, ridge: 2.0, sweep: 0.6, tile: TILE, wood: RED, step: 0.26 });
  for (const x of [-2.2, 2.2]) b.box(x, 9.95, gz, 0.12, 0.3, 0.12, BRASS, "alloy", 0, 0, true);
  // Incense burner under its own small copper roof.
  const bronze = 0x5a4a32,
    iz = 11.3;
  b.box(0, 0.7, iz, 1.1, 0.32, 1.1, 0x8a8478);
  for (let i = 0; i < 3; i++) {
    const a = (i * Math.PI * 2) / 3 + 0.5;
    strut(b, [Math.cos(a) * 0.3, 0.86, iz + Math.sin(a) * 0.3], [Math.cos(a) * 0.4, 1.0, iz + Math.sin(a) * 0.4], 0.05, bronze);
  }
  b.box(0, 1.15, iz, 1.05, 0.42, 1.05, bronze, "alloy", 0, 0, true);
  b.box(0, 1.38, iz, 1.15, 0.05, 1.15, bronze, "alloy", 0, 0, true);
  b.box(0, 1.39, iz, 0.92, 0.03, 0.92, 0x7a7068, "paint", 0, 0, true);
  for (let i = 0; i < 14; i++) {
    const a = i * 2.4,
      r = 0.1 + 0.28 * ((i * 0.37) % 1);
    const x = Math.cos(a) * r,
      z = iz + Math.sin(a) * r;
    b.box(x, 1.52, z, 0.014, 0.24, 0.014, 0x8a5a3a, "paint", 0.1 * Math.sin(i), 0);
    b.box(x, 1.645, z, 0.02, 0.02, 0.02, 0xff7030, "lit");
  }
  for (const [x, z] of [
    [-0.45, iz - 0.45],
    [0.45, iz - 0.45],
    [-0.45, iz + 0.45],
    [0.45, iz + 0.45],
  ] as const)
    b.box(x, 1.78, z, 0.06, 0.8, 0.06, bronze, "alloy");
  roof(s, { x: 0, y: 2.2, z: iz, hw: 0.82, hd: 0.82, rise: 0.42, ridge: 0, sweep: 0.12, tile: 0x5f8a78, step: 0.16 });
  b.box(0, 2.7, iz, 0.14, 0.16, 0.14, bronze, "alloy", 0, 0, true);
  b.glow(0, 1.5, iz, 1.1, 0.7, 0xff8a4a, 0.25);
  stoneLantern(b, -2.75, 10.6, 0.82, 0.54);
  stoneLantern(b, 2.75, 10.6, 0.82, 0.54);
  hang.push({ x: 0, y: 2.78, z: 14.3, r: 0.32, h: 0.86, color: 0xd8401e, cord: 0.32 });
}

// Two-storey timber townhouse: stone sill, posts and head beam, a tiled pent
// roof over the shopfront, an upper storey of plaster slot windows or lit
// lattice, the main roof and optional raised firewalls at the party walls.
type House = { wall: number; wood: number; h: number; upper: "mushiko" | "lattice"; udatsu?: boolean };
function machiya(s: Square, side: number, z0: number, z1: number, o: House) {
  const f = frontage(s, side);
  const zc = (z0 + z1) / 2,
    wz = z1 - z0;
  f.box(4.5, o.h / 2, zc, 9, o.h, wz, o.wall);
  f.box(-0.08, 0.12, zc, 0.3, 0.24, wz, 0x6a655b);
  f.box(-0.03, 1.55, zc, 0.06, 2.9, wz - 0.3, 0x241c16);
  const bays = Math.max(2, Math.round(wz / 1.9));
  for (let k = 0; k <= bays; k++) f.box(-0.12, 1.55, z0 + 0.15 + (k * (wz - 0.3)) / bays, 0.2, 2.9, 0.18, o.wood);
  f.box(-0.14, 3.02, zc, 0.24, 0.24, wz, o.wood);
  slope(f, z0 + 0.02, z1 - 0.02, 3.2, 0.95, 0.3, 0.5, TILE);
  const wins = Math.max(1, Math.round((wz - 1) / 2.6)),
    pitch = (wz - 1) / wins;
  for (let i = 0; i < wins; i++) {
    const z = z0 + 0.5 + (i + 0.5) * pitch,
      w = Math.min(1.8, pitch - 0.7);
    if (o.upper === "mushiko") {
      f.box(-0.03, 4.95, z, 0.06, 0.75, w, 0x1e1a16);
      for (let q = -w / 2 + 0.1; q < w / 2; q += 0.17) f.box(-0.08, 4.95, z + q, 0.06, 0.8, 0.08, o.wall);
      f.box(-0.1, 4.5, z, 0.14, 0.08, w + 0.2, o.wall);
    } else {
      const lit = Math.sin(i * 7.7 + z0) > -0.2;
      f.box(-0.03, 4.95, z, 0.06, 1.1, w, lit ? 0xffdca8 : 0x2a2018, lit ? "lit" : "paint");
      for (let q = -w / 2 + 0.05; q <= w / 2; q += 0.09) f.box(-0.09, 4.95, z + q, 0.05, 1.12, 0.035, o.wood);
      for (const y of [4.36, 5.54]) f.box(-0.1, y, z, 0.09, 0.08, w + 0.12, o.wood);
    }
  }
  slope(f, z0, z1, o.h, 0.75, 4.2, 1.9, TILE);
  if (o.udatsu)
    for (const z of [z0 + 0.18, z1 - 0.18]) {
      f.box(-0.35, 4.6, z, 0.9, 2.2, 0.26, PLASTER);
      f.box(-0.35, 5.78, z, 1.02, 0.14, 0.42, TILE);
    }
  return { f, zc, wz };
}

// Horizontal shop board under the upper windows, lettered right to left.
function board(f: Face, z: number, w: number, text: string, sub: string, bg: string, ink: string) {
  f.box(-0.1, 4.05, z, 0.08, 0.6, w + 0.12, 0x2a2018);
  f.sign(-0.15, 4.05, z, w, 0.5, (g, h) => {
    fill(g, bg, 0, 0, 1000, h);
    border(g, h, ink, 6, 10);
    rtl(g, text, 500, h * 0.46, Math.min(h * 0.62, 760 / Array.from(text).length), ink);
    write(g, sub, 970, h * 0.86, h * 0.13, ink, "right");
  }, 512);
}

// A blade sign standing out from the facade, lettered on both faces.
function blade(s: Square, f: Face, z: number, y: number, h: number, draw: Draw) {
  f.box(-0.75, y, z, 0.9, h + 0.1, 0.07, 0x2a2018);
  f.box(-0.25, y + h / 2 - 0.1, z, 0.5, 0.05, 0.05, 0x2a2420, "alloy");
  for (const [dz, ry] of [
    [0.045, 0],
    [-0.045, Math.PI],
  ] as const)
    s.sign(f.X(-0.75), y, z + dz, 0.82, h, ry, draw, 160);
}

// A paper banner on a bamboo pole, facing the square.
function nobori(s: Square, f: Face, z: number, text: string, bg: string, ink: string) {
  f.box(-1.55, 1.6, z, 0.05, 3.2, 0.05, 0x9a8a4a, "paint");
  f.box(-1.52, 3.1, z + 0.28, 0.03, 0.03, 0.56, 0x9a8a4a);
  f.sign(-1.5, 2.0, z + 0.28, 0.5, 2.0, (g, h) => {
    fill(g, bg, 0, 0, 1000, h);
    fill(g, ink, 0, 0, 1000, 70);
    vertical(g, text, 500, 330, Math.min(900, (h - 700) / Math.max(1, Array.from(text).length - 1)), 560, ink, true);
  }, 96);
}

// West: incense and prayer beads, the teahouse, a soba house.
// East: temple flowers, the handmade paper shop, hand-grilled rice crackers.
function y11Shops(s: Square, hang: Hang[], smoke: V3[]) {
  const b = s.kit;
  // Incense.
  {
    const { f, zc } = machiya(s, -1, -1.5, 7.5, { wall: 0xd8cdb4, wood: 0x3a2a20, h: 6.6, upper: "mushiko", udatsu: true });
    for (const dz of [-2.4, 2.4]) {
      const z = zc + dz;
      f.box(-0.08, 1.45, z, 0.04, 1.5, 1.9, 0xffe0b0, "lit");
      f.box(-0.22, 1.45, z, 0.03, 1.6, 2.0, 0xb7c6c4, "glass");
      for (let r = 0; r < 3; r++) {
        f.box(-0.15, 0.85 + r * 0.45, z, 0.12, 0.03, 1.8, 0x5a4030);
        for (let k = 0; k < 7; k++) f.box(-0.15, 0.95 + r * 0.45, z - 0.78 + k * 0.26, 0.1, 0.16, 0.2, [0x6a3a7a, 0xc8a050, 0x2a4a6a, 0xa83a2a, 0x3a5a3a][(k + r) % 5]!);
      }
    }
    f.box(-0.05, 1.4, zc, 0.02, 2.5, 1.5, 0xffd09a, "lit");
    f.box(-0.32, 2.84, zc, 0.04, 0.04, 1.7, 0x3a2a20);
    f.sign(-0.32, 2.36, zc, 1.5, 0.92, noren("香", "#4a2a5a", "#f4ead8", 2));
    board(f, zc, 3.6, "香雲堂", "INCENSE · PRAYER BEADS", "#2a2018", "#e8c46a");
    blade(s, f, 6.6, 4.8, 2.1, (g, h) => {
      fill(g, "#2a2018", 0, 0, 1000, h);
      border(g, h, "#c8a050", 20, 24);
      vertical(g, "線香数珠", 500, 420, 560, 520, "#f4ead8", true);
    });
  }
  // Teahouse: lit shoji, a green curtain, a red parasol over felt benches.
  {
    const wood = 0x4a3426;
    const { f, zc } = machiya(s, -1, 7.5, 19, { wall: 0xc9a878, wood, h: 7, upper: "lattice" });
    for (const dz of [-3.3, 3.3]) {
      const z = zc + dz;
      f.box(-0.08, 1.6, z, 0.04, 1.8, 2.6, 0xffe4b8, "lit");
      for (let y = 0.95; y < 2.5; y += 0.3) f.box(-0.12, y, z, 0.03, 0.025, 2.6, wood);
      for (let q = -1.3; q <= 1.31; q += 0.43) f.box(-0.12, 1.6, z + q, 0.03, 1.8, 0.03, wood);
      f.box(-0.12, 0.48, z, 0.06, 0.45, 2.6, wood);
      // Tea bowls on the sill.
      for (let k = 0; k < 4; k++) f.round(-0.3, 0.76, z - 0.9 + k * 0.6, 0.09, 0.07, [0x2f4a32, 0xc8b89a, 0x6a3a22, 0x3a5a6a][k]!);
      f.box(-0.3, 0.71, z, 0.32, 0.03, 2.4, 0x6a4a32);
    }
    f.box(-0.05, 1.45, zc, 0.03, 2.5, 1.9, 0xffc888, "lit");
    f.box(-0.32, 2.78, zc, 0.04, 0.04, 2.1, wood);
    f.sign(-0.32, 2.3, zc, 1.95, 0.92, noren("甘味処", "#2f4a32", "#f6efdc", 3));
    board(f, zc, 4.4, "銀杏庵", "門前茶屋  ·  TEAHOUSE ICHŌ-AN", "#3a2a1e", "#f0d28a");
    for (const dz of [-4.6, -1.6, 1.6, 4.6]) hang.push({ x: f.X(-0.72), y: 2.82, z: zc + dz, r: 0.17, h: 0.42, color: 0xd8402a, cord: 0.2 });
    // Felt benches and the parasol between them.
    for (const z of [10.1, 16.4]) {
      f.box(-1.1, 0.45, z, 0.62, 0.06, 1.8, 0x8a6a4a);
      f.box(-1.1, 0.49, z, 0.66, 0.02, 1.86, 0xc0281e);
      f.box(-1.4, 0.4, z, 0.04, 0.12, 1.86, 0xc0281e);
      for (const e of [-0.8, 0.8]) for (const d of [-1.35, -0.85]) f.box(d, 0.21, z + e, 0.06, 0.42, 0.06, 0x6a4a32);
    }
    // A tea set waiting on one bench.
    f.box(-1.15, 0.52, 9.7, 0.22, 0.03, 0.22, 0x2a2018);
    f.round(-1.15, 0.57, 9.7, 0.06, 0.07, 0x3f6a3a);
    f.round(-1.0, 0.56, 10.0, 0.08, 0.05, 0xe8dcc4);
    const px = f.X(-1.4),
      pz = zc;
    b.rod(px, 1.2, pz, 0.03, 2.4, 0x8a6a4a);
    for (let k = 0; k < 6; k++) {
      const r = 0.95 - k * 0.15;
      b.box(px, 2.26 + k * 0.055, pz, r * 2, 0.05, r * 2, k % 2 ? 0xb8282a : 0xc43226, "paint", 0, 0, true);
    }
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2;
      strut(b, [px, 1.9, pz], [px + Math.cos(a) * 0.86, 2.22, pz + Math.sin(a) * 0.86], 0.012, 0xd8c8a0);
    }
    // Lit standing sign and two banners.
    f.box(-1.4, 0.65, 8.5, 0.3, 1.3, 0.3, wood);
    f.box(-1.4, 0.85, 8.5, 0.32, 0.8, 0.26, 0xfff0d0, "lit");
    f.sign(-1.57, 0.85, 8.5, 0.24, 0.74, (g, h) => {
      fill(g, "#fff3dc", 0, 0, 1000, h);
      vertical(g, "抹茶", 500, 420, 760, 640, "#2f4a32", true);
      vertical(g, "団子", 500, 2000, 700, 560, "#8a2a1e", true);
    }, 64);
    nobori(s, f, 17.6, "栗ぜんざい", "#f6efdc", "#a8281e");
    nobori(s, f, 18.5, "抹茶", "#3f6a3a", "#f6efdc");
  }
  // Soba house: black timber, bamboo blinds, an indigo curtain, a delivery bike.
  {
    const wood = 0x2a2420;
    const { f, zc } = machiya(s, -1, 19, 32.5, { wall: 0xf0ead8, wood, h: 6.4, upper: "mushiko", udatsu: true });
    for (const dz of [-4, 4]) {
      const z = zc + dz;
      f.box(-0.06, 1.55, z, 0.03, 1.7, 3.0, 0xffd8a0, "lit");
      for (let y = 0.8; y < 2.45; y += 0.07) f.box(-0.12, y, z, 0.035, 0.04, 3.1, y % 0.28 < 0.07 ? 0x9a7a4a : 0xb8945a);
      f.box(-0.15, 2.45, z, 0.06, 0.08, 3.2, 0x5a4030);
    }
    f.box(-0.05, 1.45, zc, 0.03, 2.5, 1.9, 0xffc888, "lit");
    f.box(-0.32, 2.78, zc, 0.04, 0.04, 2.1, wood);
    f.sign(-0.32, 2.3, zc, 1.95, 0.92, noren("生そば", "#1e2a44", "#f4f0e4", 3));
    board(f, zc, 5.2, "坂の上", "手打蕎麦  ·  HAND-CUT SOBA", "#efe6d0", "#1d1a16");
    hang.push({ x: f.X(-0.72), y: 2.6, z: zc + 1.4, r: 0.24, h: 0.62, color: 0xf4e6c8, cord: 0.3 });
    blade(s, f, 31.6, 4.8, 2.1, (g, h) => {
      fill(g, "#f4ead8", 0, 0, 1000, h);
      border(g, h, "#1e2a44", 22, 26);
      vertical(g, "手打そば", 500, 420, 560, 520, "#1e2a44", true);
    });
    // Delivery bicycle with a stacked tray box, wheels along z.
    const bx = f.X(-1.25),
      bz = 29.2;
    bike(b, bx, bz, 0, 0x2a4a3a);
    b.box(bx, 0.95, bz - 0.62, 0.42, 0.04, 0.36, 0x3a3a3a, "alloy");
    for (let k = 0; k < 4; k++) b.box(bx, 1.02 + k * 0.1, bz - 0.62, 0.38, 0.09, 0.34, k % 2 ? 0x5a2a1e : 0x2a1a14);
  }
  // Temple flowers on a tiered stand.
  {
    const { f, zc, wz } = machiya(s, 1, -1.5, 7.5, { wall: 0xe0d8c4, wood: 0x5a4030, h: 6.0, upper: "lattice" });
    f.box(-0.05, 1.45, zc, 0.03, 2.5, wz - 0.8, 0xfff0d8, "lit");
    const blooms = [0xf6e070, 0xf4f0e8, 0x9a5ac0, 0xe8a030, 0xd84a4a, 0x3a6a2a];
    for (let t = 0; t < 3; t++) {
      const d = -1.45 + t * 0.42,
        y = 0.25 + t * 0.32;
      f.box(d, y, zc, 0.42, 0.05, wz - 1.2, 0x8a6a4a);
      f.box(d - 0.18, y / 2, zc, 0.04, y, wz - 1.2, 0x6a4a32);
      for (let k = 0; k < 8; k++) {
        const z = zc - wz / 2 + 0.95 + k * ((wz - 1.9) / 7);
        f.round(d, y + 0.15, z, 0.11, 0.26, 0x3a4a5a, "alloy");
        const c = blooms[(k + t * 3) % blooms.length]!;
        s.leaf(f.X(d), y + 0.42 + 0.05 * (k % 2), z, 0.17, 0.15, 0.17, c);
        b.box(f.X(d), y + 0.32, z, 0.03, 0.2, 0.03, 0x3a6a2a);
      }
    }
    f.sign(-0.28, 2.45, zc + 2.6, 0.5, 0.8, (g, h) => {
      fill(g, "#fffaf0", 0, 0, 1000, h);
      vertical(g, "供花", 500, 330, 520, 440, "#1d1a16", true);
      write(g, "¥500", 500, h - 120, 170, "#a8281e");
    }, 64);
    board(f, zc, 3.4, "はな清", "御供花  ·  線香  ·  TEMPLE FLOWERS", "#f4eedd", "#2a3a2a");
  }
  // Handmade paper: drying boards, lit shoji, curtains and paper lanterns.
  {
    const wood = 0x3a3430;
    const { f, zc } = machiya(s, 1, 7.5, 19, { wall: 0xd6d0c4, wood, h: 7.2, upper: "lattice", udatsu: true });
    const papers = [0xd84a5a, 0xf0b040, 0x4a7ab0, 0x6aa06a, 0xe8d8c0, 0xa06ab0, 0xf08a60, 0x2a4a6a];
    for (const dz of [-3.2, 3.2]) {
      const z = zc + dz;
      f.box(-0.08, 1.55, z, 0.04, 2.0, 2.5, 0xfff0d6, "lit");
      f.box(-0.24, 1.55, z, 0.03, 2.1, 2.6, 0xb7c6c4, "glass");
      for (let k = 0; k < 8; k++) f.box(-0.16 + 0.006 * k, 1.5 + 0.05 * Math.sin(k), z - 1.05 + k * 0.3, 0.012, 1.4, 0.36, papers[(k + (dz > 0 ? 3 : 0)) % papers.length]!, "paint", 0);
      f.box(-0.16, 2.3, z, 0.04, 0.04, 2.4, wood);
    }
    f.box(-0.05, 1.45, zc, 0.03, 2.5, 1.9, 0xffe8c0, "lit");
    f.box(-0.32, 2.8, zc, 0.04, 0.04, 2.0, wood);
    f.sign(-0.32, 2.3, zc, 1.85, 1.0, noren("紙", "#f2ede2", "#1e3050", 2));
    f.box(-0.1, 4.05, zc, 0.08, 0.66, 5.0, 0x2a2420);
    f.sign(-0.15, 4.05, zc, 4.9, 0.56, (g, h) => {
      fill(g, "#f2ede2", 0, 0, 1000, h);
      g.fillStyle = "#e9e2c8";
      g.beginPath();
      g.arc(130, h / 2, h * 0.36, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = "#b8a878";
      g.lineWidth = 4;
      g.stroke();
      rtl(g, "月白堂", 520, h * 0.48, 66, "#1e3050");
      write(g, "紙司", 862, h * 0.48, 40, "#a8281e", "center", true);
      write(g, "WASHI · HANDMADE PAPER", 520, h * 0.86, 15, "#6a6050");
    }, 768);
    for (const dz of [-4.5, -1.6, 1.6, 4.5]) hang.push({ x: f.X(-0.72), y: 2.8, z: zc + dz, r: 0.2, h: 0.5, color: 0xfff0d0, cord: 0.2 });
    // Drying boards leaning on the wall, each with a fresh sheet.
    for (const [z, c] of [
      [8.35, 0xf6f2e8],
      [18.15, 0xf0e0d0],
    ] as const) {
      f.box(-0.45, 1.05, z, 0.06, 2.0, 0.85, 0xb89a6a, "paint", -0.2);
      f.box(-0.5, 1.1, z, 0.02, 1.6, 0.7, c, "paint", -0.2);
      f.box(-0.62, 0.04, z, 0.16, 0.08, 0.9, 0x6a5a4a);
    }
    // Lit andon at the doorway.
    for (const z of [zc - 1.25, zc + 1.25]) {
      f.box(-0.75, 0.25, z, 0.36, 0.5, 0.36, wood);
      f.box(-0.75, 0.85, z, 0.32, 0.7, 0.32, 0xfff2d8, "lit");
      f.box(-0.75, 1.23, z, 0.38, 0.05, 0.38, wood);
      f.sign(-0.93, 0.85, z, 0.26, 0.62, (g, h) => vertical(g, z < zc ? "千代紙" : "便箋", 500, 420, h / 3.3, 560, "#3a2a1e", true), 48);
    }
  }
  // Rice crackers grilled at the counter.
  {
    const wood = 0x4a3020;
    const { f, zc } = machiya(s, 1, 19, 32.5, { wall: 0xcbbca0, wood, h: 6.2, upper: "mushiko", udatsu: true });
    f.box(-0.05, 1.5, zc, 0.03, 2.6, 6, 0xffd8a8, "lit");
    f.box(-0.45, 0.5, zc - 1.2, 0.8, 1.0, 3.4, 0x5a3a28);
    f.box(-0.45, 1.02, zc - 1.2, 0.86, 0.04, 3.5, 0x8a6a4a);
    for (let k = 0; k < 6; k++) {
      const z = zc - 2.6 + k * 0.56;
      b.box(f.X(-0.5), 1.22, z, 0.34, 0.36, 0.34, 0xc8d8d8, "glass", 0, 0, true);
      for (let q = 0; q < 4; q++) f.round(-0.5, 1.08 + q * 0.07, z, 0.12, 0.03, q % 2 ? 0xc8904a : 0xa86a2a);
      f.round(-0.5, 1.43, z, 0.13, 0.04, 0xd84a3a);
    }
    // Charcoal grill with crackers on the wire.
    f.box(-0.6, 0.45, zc + 2.3, 0.8, 0.9, 1.2, 0x3a3a3a, "alloy");
    f.box(-0.6, 0.92, zc + 2.3, 0.7, 0.03, 1.1, 0xff6a2a, "lit");
    for (let k = 0; k < 6; k++) f.round(-0.6 + (k % 2) * 0.25 - 0.12, 0.96, zc + 1.95 + Math.floor(k / 2) * 0.35, 0.09, 0.015, 0xd8a050);
    smoke.push([f.X(-0.6), 1.0, zc + 2.3]);
    f.box(-0.32, 2.78, zc, 0.04, 0.04, 2.1, wood);
    f.sign(-0.32, 2.3, zc - 1.2, 1.95, 0.92, noren("せんべい", "#6a3a22", "#f6eedc", 3));
    board(f, zc, 5.0, "音羽堂", "手焼煎餅  ·  HAND-GRILLED SENBEI", "#2a2018", "#f0d28a");
    nobori(s, f, 20.2, "手焼き", "#f6efdc", "#6a3a22");
  }
}

// Five-storey pagoda: vermilion frame, white walls, green lattice, five
// swept pyramid roofs tapering upward and a bronze finial of nine rings.
function pagoda(s: Square, x: number, y: number, z: number) {
  const b = s.kit;
  // Its own deeper palette: saturated vermilion, warm plaster that does not
  // melt into the bright haze, dark tiles and shadowed rafters under each eave.
  const red = 0xb02a12,
    wall = 0xe6dcc6,
    lattice = 0x2f6a4a,
    tile = 0x2e3138,
    rafter = 0x6e2210;
  b.box(x, y + 0.4, z, 9, 0.8, 9, STONE);
  b.box(x, y + 0.82, z, 8.2, 0.04, 8.2, 0xb0aa9c);
  let base = y + 0.84,
    eave = base;
  for (let i = 0; i < 5; i++) {
    const w = 5.6 - i * 0.45,
      h = i === 0 ? 3.2 : 2.5,
      hw = w / 2;
    b.box(x, base + h / 2, z, w, h, w, wall);
    for (const sx of [-1, -1 / 3, 1 / 3, 1])
      for (const sz of [-1, 1]) {
        b.box(x + sx * hw, base + h / 2, z + sz * hw, 0.26, h, 0.26, red);
        b.box(x + sz * hw, base + h / 2, z + sx * hw, 0.26, h, 0.26, red);
      }
    b.box(x, base + h * 0.45, z - hw - 0.03, w * 0.28, h * 0.7, 0.06, red);
    // Doors and lattice on the approach face and the side toward the stairs.
    b.box(x + hw + 0.03, base + h * 0.45, z, 0.06, h * 0.7, w * 0.28, red);
    for (const sx of [-1, 1]) {
      b.box(x + sx * hw * 0.62, base + h * 0.5, z - hw - 0.03, w * 0.2, h * 0.4, 0.05, lattice);
      b.box(x + hw + 0.03, base + h * 0.5, z + sx * hw * 0.62, 0.05, h * 0.4, w * 0.2, lattice);
    }
    b.box(x, base + h + 0.2, z, w + 0.7, 0.4, w + 0.7, red);
    b.box(x, base + h - 0.15, z, w + 0.1, 0.18, w + 0.1, red);
    eave = base + h + 0.45;
    roof(s, { x, y: eave, z, hw: hw + 2.0, hd: hw + 2.0, rise: 1.3, ridge: 0, sweep: 0.55, tile, wood: rafter, step: 0.45 });
    base = eave + 0.5;
  }
  const top = eave + 1.3;
  b.box(x, top + 0.2, z, 1.0, 0.4, 1.0, 0x6a5a3a, "alloy");
  b.box(x, top + 3.6, z, 0.2, 7, 0.2, 0x8a6a3a, "alloy", 0, 0, true);
  for (let k = 0; k < 9; k++) b.box(x, top + 1.0 + k * 0.42, z, 0.72 - k * 0.03, 0.1, 0.72 - k * 0.03, 0x8a6a3a, "alloy", 0, 0, true);
  b.box(x, top + 5.3, z, 0.9, 0.7, 0.12, 0x8a6a3a, "alloy");
  b.box(x, top + 6.5, z, 0.34, 0.4, 0.34, BRASS, "alloy", 0, 0, true);
}

// Main hall: a deep timber body, doors open on a golden interior, the great
// hipped roof and a forward porch roof over the steps.
function hondo(s: Square, x: number, y: number, z: number) {
  const b = s.kit,
    wood = 0x5a3a26;
  b.box(x, y + 0.5, z, 24, 1, 16, STONE);
  b.box(x, y + 3.9, z, 20, 5.8, 13, wood);
  for (let k = 0; k <= 8; k++) b.box(x - 10 + k * 2.5, y + 3.9, z - 6.55, 0.4, 5.8, 0.4, wood, "paint", 0, 0, true);
  for (let k = 0; k < 8; k++) {
    const cx = x - 8.75 + k * 2.5;
    const open = k > 1 && k < 6;
    b.box(cx, y + 3.4, z - 6.52, 2.0, 4.0, 0.05, open ? 0xffc86a : 0x3a2418, open ? "lit" : "paint");
    b.box(cx, y + 6.1, z - 6.56, 2.0, 0.8, 0.05, PLASTER);
  }
  b.box(x, y + 1.15, z - 7.6, 20, 0.3, 2.2, 0x6a4a30);
  roof(s, { x, y: y + 7.4, z, hw: 13.5, hd: 9.5, rise: 6.5, ridge: 7, sweep: 0.9, tile: TILE, wood: 0x6a4a30, step: 0.6 });
  for (const sx of [-1, 1]) b.box(x + sx * 3.5, y + 3.4, z - 10.2, 0.4, 4.6, 0.4, wood, "paint", 0, 0, true);
  roof(s, { x, y: y + 5.8, z: z - 9.6, hw: 4.4, hd: 1.8, rise: 1.2, ridge: 3, sweep: 0.45, tile: TILE, wood: 0x6a4a30, step: 0.4 });
}

// Beyond the fence: the road, the ochre temple wall with five white lines,
// stairs up a stone-walled hill, an unpainted gate, ginkgo, cedar, the
// pagoda and the main hall, then the city haze.
function y11Vista(s: Square) {
  const b = s.kit,
    k = s.skyline;
  b.box(0, 0.12, 40, 140, 0.24, 3.4, 0x8c8678);
  b.box(0, 0.26, 40, 139.6, 0.04, 3.0, 0x3b2e22);
  for (let x = -60; x <= 60; x += 3.4) s.leaf(x + 0.6 * Math.sin(x), 0.55, 40 + 0.5 * Math.cos(x), 0.9, 0.45, 0.9, (x | 0) % 3 ? 0x3e5a22 : 0x4f6a26);
  for (const x of [-40, -20, 20, 40]) {
    b.rod(x, 3.7, 40, 0.09, 7.2, 0x6a6a66);
    b.box(x, 7.25, 40, 0.08, 0.08, 3.6, 0x6a6a66, "alloy");
    for (const e of [-1.7, 1.7]) b.box(x, 7.15, 40 + e, 0.3, 0.12, 0.5, 0xfff2d0, "lit");
  }
  // Tree pits and street ginkgo on the near pavement, leaves on the slabs.
  for (const x of [-21.5, -9.5, 9.5, 21.5]) {
    b.box(x, 0.04, 33.8, 1.4, 0.08, 1.4, 0x6a655b);
    ginkgo(s, x, 33.8, 12 + (Math.abs(x) % 2), Math.round(Math.abs(x)), 0, Math.abs(x) < 12);
  }
  for (let i = 0; i < 70; i++) {
    const x = -28 + ((i * 13.7) % 56),
      z = 32.7 + ((i * 3.3) % 2.2);
    b.box(x, 0.012, z, 0.08, 0.012, 0.07, i % 3 ? 0xf0c030 : 0xd9a21c, "paint", 0, i * 1.7);
  }
  // Temple wall with its gate posts.
  for (const side of [-1, 1]) {
    const xc = side * 32.3,
      len = 55.4;
    b.box(xc, 0.2, 48.9, len, 0.4, 0.95, 0x8c8678);
    b.box(xc, 1.4, 48.9, len, 2.2, 0.8, 0xd9c08a);
    for (let q = 0; q < 5; q++) b.box(xc, 1.0 + q * 0.2, 48.49, len, 0.04, 0.02, 0xfaf6ec);
    b.box(xc, 2.58, 48.9, len + 0.1, 0.14, 1.2, TILE);
    b.box(xc, 2.72, 48.9, len, 0.16, 0.32, 0x55585e);
    b.box(side * 4.3, 1.7, 48.9, 0.6, 3.4, 0.6, STONE);
    b.box(side * 4.3, 3.47, 48.9, 0.75, 0.14, 0.75, 0xa8a294);
  }
  s.sign(-4.3, 1.9, 48.58, 0.42, 2.2, Math.PI, (g) => vertical(g, "瑞雲山参道", 500, 330, 1000, 820, "#2a2824", true), 96);
  s.sign(4.3, 1.9, 48.58, 0.42, 2.2, Math.PI, (g) => vertical(g, "五重塔本堂", 500, 330, 1000, 820, "#2a2824", true), 96);
  // Two flights of steps with cheek walls, a landing and the terraces.
  const flight = (z0: number, z1: number, y0: number, n: number) => {
    const run = (z1 - z0) / n;
    for (let i = 0; i < n; i++) {
      const zi = z0 + i * run;
      b.box(0, y0 + i * 0.3 + 0.15, (zi + z1) / 2, 7, 0.3, z1 - zi, i % 2 ? 0xa49e90 : 0x9c9688);
      const h = y0 + (i + 1) * 0.3 + 0.35;
      for (const sx of [-1, 1]) b.box(sx * 3.75, h / 2, zi + run / 2, 0.5, h, run, STONE);
    }
  };
  flight(49.3, 57.3, 0, 12);
  b.box(0, 1.8, 58.8, 7, 3.6, 3, 0xa49e90);
  for (const sx of [-1, 1]) b.box(sx * 3.75, 1.97, 58.8, 0.5, 3.95, 3, STONE);
  b.box(0, 1.8, 63.3, 7, 3.6, 6, STONE);
  flight(60.3, 66.3, 3.6, 10);
  const wall = 0x8a8072;
  for (const side of [-1, 1]) {
    b.box(side * 32, 1.8, 58.9, 56, 3.6, 14.8, wall);
    b.box(side * 32, 3.62, 58.9, 56, 0.04, 14.8, 0x4a5a2a);
  }
  b.box(0, 3.3, 103, 120, 6.6, 73.4, wall);
  b.box(0, 6.62, 103, 120, 0.04, 73.4, 0x56602e);
  // Dry-laid stone faces.
  for (let i = 0; i < (s.low ? 60 : 130); i++) {
    const h = (v: number) => {
      const q = Math.sin(i * 91.7 + v * 47.3) * 43758.5;
      return q - Math.floor(q);
    };
    const upper = i % 2 === 0;
    const x = (h(1) > 0.5 ? 1 : -1) * (4.4 + h(2) * 34);
    const y = upper ? 3.85 + h(3) * 2.5 : 0.3 + h(3) * 3.1;
    b.box(x, y, upper ? 66.26 : 51.46, 0.6 + h(4) * 0.9, 0.35 + h(5) * 0.4, 0.1, [0x948a7a, 0x7c7468, 0xa09684, 0x6e675c][i % 4]!);
  }
  for (const [x, z, y] of [
    [-4.7, 53, 3.6],
    [4.7, 53, 3.6],
    [-4.7, 56.5, 3.6],
    [4.7, 56.5, 3.6],
    [-4.7, 68.5, 6.6],
    [4.7, 68.5, 6.6],
  ] as const)
    stoneLantern(b, x, z, 0.9, y);
  // Unpainted four-legged gate at the head of the stairs.
  const gw = 0x5a4a3a;
  for (const x of [-1.7, 1.7])
    for (const z of [67, 68.2]) b.box(x, 8.2, z, 0.3, 3.2, 0.3, gw, "paint", 0, 0, true);
  for (const z of [67, 68.2]) b.box(0, 9.65, z, 4.2, 0.26, 0.24, gw);
  for (const sx of [-1, 1]) b.box(sx * 1.05, 8.1, 66.95, 1.2, 2.9, 0.08, 0x4a3a2c, "paint", 0, sx * 0.5);
  roof(s, { x: 0, y: 10, z: 67.6, hw: 2.9, hd: 1.9, rise: 1.0, ridge: 1.8, sweep: 0.3, tile: TILE, wood: gw, step: 0.36 });
  // Trees on the terraces and the wooded hill behind.
  for (const [x, z, h, y] of [
    [7.5, 54.5, 11, 3.6],
    [-20.5, 63.5, 13, 3.6],
    [13.5, 60.5, 12, 3.6],
    [-22, 56, 11, 3.6],
    [25, 57, 12, 3.6],
    [8, 73, 15, 6.6],
    [-15, 76, 14, 6.6],
    [22, 84, 13, 6.6],
    [-28, 70, 12, 6.6],
  ] as const)
    ginkgo(s, x, z, h, Math.round(x + z), y, false);
  for (let i = 0; i < (s.low ? 10 : 18); i++) {
    const x = -42 + ((i * 23.3) % 90),
      z = 96 + ((i * 7.9) % 30);
    if (x > 1 && x < 33 && z < 120) continue;
    cedar(s, x, z, 18 + (i % 4) * 2, i, 6.6);
  }
  // The pagoda stands on the lower terrace left of the stairs, near enough
  // to keep its colour in the haze, with the dark cedar wood behind it.
  pagoda(s, -10.2, 3.6, 60.8);
  hondo(s, 17, 6.6, 108);
  // City beyond the hill and either side above the shop roofs.
  for (const [x, z, w, d, h, c] of [
    [-52, 150, 18, 16, 46, 0x8a7a70],
    [56, 146, 22, 18, 38, 0x7a8590],
    [-30, 168, 14, 14, 30, 0x9a8a7a],
    [34, 172, 20, 16, 34, 0x8a8f98],
  ] as const)
    k.add(x, 0, z, w, h, d, c, 0);
  for (const side of [-1, 1]) {
    k.add(side * 31, 0, 6, 12, 16, 16, 0x9a8676, 0);
    k.add(side * 34, 0, 26, 12, 22, 14, side < 0 ? 0x8a7f80 : 0x7e8a8e, 0);
    k.add(side * 15, 0, -10, 18, 10, 12, 0xa08a78, 0);
    k.add(side * 30, 0, -12, 14, 15, 12, 0x998a7c, 0);
  }
  k.add(0, 0, -24, 20, 14, 12, 0x8f8078, 0);
}

export function gokokuji(s: Square) {
  s.root.name = "arrival · Gokokuji";
  const hang: Hang[] = [],
    smoke: V3[] = [];
  y11Exit(s);
  y11Boundary(s);
  y11Gate(s, hang);
  y11Shops(s, hang, smoke);
  y11Vista(s);
  lanterns(s, hang);
  traffic(s, [
    { z: 36.6, v: 9.5 },
    { z: 43.4, v: -10.5 },
  ], 0, 75);
  pigeons(s, [
    [-1.8, 0.54, 12.4],
    [1.5, 0.54, 12.7],
    [0.6, 0.54, 10.1],
    [-6, 0, 45.6],
    [-5.2, 0, 45.5],
    [7, 0, 45.7],
  ]);
  const golds = [0xf2c53a, 0xe8b423, 0xf6d460, 0xd9a21c];
  const r = (i: number, v: number) => {
    const q = Math.sin(i * 12.9898 + v * 78.233) * 43758.5453;
    return q - Math.floor(q);
  };
  drift(s, [
    { shape: 0, count: 150, at: (i) => [-26 + r(i, 1) * 52, 13, 30 + r(i, 2) * 8], fall: 13, wind: 0.35, wrap: 16, size: 0.09, speed: 0.9, colors: golds },
    { shape: 0, count: 50, at: (i) => [(i % 2 ? 1 : -1) * (15.2 + r(i, 3)), 8, r(i, 4) * 32], fall: 8, wind: -0.2, wrap: 3, size: 0.08, speed: 0.8, colors: golds },
    { shape: 2, count: 60, at: (i) => [(r(i, 5) - 0.5) * 0.5, 1.55, 11.3 + (r(i, 6) - 0.5) * 0.5], fall: 3.4, wind: 0.5, wrap: 1, size: 0.55, speed: 0.12, colors: [0xdfe2ea, 0xcfd4de] },
    ...smoke.map((p): Drift => ({ shape: 2, count: 24, at: () => p, fall: 2.6, wind: -0.6, wrap: 1, size: 0.45, speed: 0.16, colors: [0xe8e2d8] })),
  ]);
  s.walk([[-11.5, 5], [-5.2, 4.6], [-5.4, 26.5], [-11.8, 27]], s.low ? 2 : 4);
  s.walk([[5.4, 6], [11.6, 5.4], [11.3, 28], [5.2, 26.2]], s.low ? 1 : 3);
  s.walk([[-12, 7.6], [12, 7.6], [12.2, 30], [-12.2, 30]], s.low ? 2 : 3, 0, 1.1);
  s.walk([[-50, 46.2], [50, 46.2], [50, 47.3], [-50, 47.3]], s.low ? 2 : 5);
  s.walk([[-40, 34.25], [40, 34.25], [40, 34.75], [-40, 34.75]], s.low ? 1 : 3, 0, 1.05);
}

// ---------------------------------------------------------------------------
// Edogawabashi (Y12): spring canal promenade.
const IRON = 0x2f4a3a,
  BLOSSOM = [0xf6c6d2, 0xf2b3c6, 0xfad7e0, 0xeea7bd];

// A parked bicycle; ry turns its long axis from +Z.
function bike(b: Kit, x: number, z: number, ry: number, color: number) {
  const at = (u: number, y: number): V3 => [x + Math.sin(ry) * u, y, z + Math.cos(ry) * u];
  for (const u of [-0.55, 0.55]) {
    const [wx, , wz] = at(u, 0);
    b.box(wx, 0.34, wz, 0.68, 0.04, 0.68, 0x1a1a1a, "paint", Math.PI / 2, ry, true);
    b.box(wx, 0.34, wz, 0.1, 0.07, 0.1, 0x9a9a9a, "alloy", Math.PI / 2, ry, true);
  }
  strut(b, at(-0.55, 0.34), at(-0.05, 0.82), 0.025, color);
  strut(b, at(0.55, 0.34), at(0.45, 0.95), 0.025, color);
  strut(b, at(-0.05, 0.82), at(0.45, 0.95), 0.025, color);
  strut(b, at(-0.05, 0.82), at(0.1, 0.36), 0.025, color);
  const [hx, , hz] = at(0.45, 0);
  b.box(hx, 1.02, hz, 0.5, 0.03, 0.03, 0x2a2a2a, "alloy", 0, ry);
  const [sx, , sz] = at(-0.15, 0);
  b.box(sx, 0.88, sz, 0.12, 0.05, 0.24, 0x1a1a1a, "paint", 0, ry);
}

// Canal and pool in one draw: rippling water above the ground plane, fake
// reflections of the red bridge, the weeping cherry and the far bank, koi
// in the pool and drifting petal rafts on the canal.
function water(s: Square) {
  const quad = (x0: number, x1: number, z0: number, z1: number, y: number) => [x0, y, z0, x1, y, z0, x1, y, z1, x0, y, z1];
  const g = new T.BufferGeometry();
  g.setAttribute("position", new T.Float32BufferAttribute([...quad(-3.3, 3.3, 9.3, 18.7, 0.42), ...quad(-75, 75, 35.5, 57.5, 0.3)], 3));
  g.setIndex([0, 2, 1, 0, 3, 2, 4, 6, 5, 4, 7, 6]);
  const material = new T.ShaderMaterial({
    uniforms: { time: s.time },
    vertexShader: `
      varying vec3 lp,camL;
      void main(){ lp=position; ${LOCAL_CAMERA}
        gl_Position=projectionMatrix*viewMatrix*modelMatrix*vec4(position,1.); }`,
    fragmentShader: `
      uniform float time;
      varying vec3 lp,camL;
      ${NOISE}
      float arch(float x){float u=clamp(x/3.45,-1.,1.);return .62+1.12*(1.-u*u);}
      vec3 skyc(vec3 R){float h=max(R.y,0.);
        vec3 c=mix(vec3(1.10,.66,.38),vec3(.92,.58,.55),smoothstep(0.,.16,h));
        return mix(c,vec3(.24,.34,.66),smoothstep(.12,.72,h));}
      float wave(vec2 p,float pool){
        vec2 f=vec2(time*.5,0.)*(1.-pool);
        float w=(noise(p*vec2(.6,1.6)-f)-.5)*.09+(noise(p*vec2(2.1,3.4)-f*1.6+3.)-.5)*.035;
        float r=length(p-vec2(1.3,16.2));
        w+=sin(r*10.-time*2.6)*exp(-r*.9)*.012*pool;
        ${s.low ? "" : "w+=(noise(p*7.-vec2(time*.8,-time*.5))-.5)*.012;"}
        return w;
      }
      void main(){
        vec2 p=lp.xz; float pool=step(p.y,25.);
        vec2 e=vec2(.05,0.);
        float h0=wave(p,pool);
        vec3 n=normalize(vec3(h0-wave(p+e.xy,pool),.05,h0-wave(p+e.yx,pool)));
        vec3 V=normalize(lp-camL), R=reflect(V,n);
        float fres=.02+.98*pow(1.-max(dot(-V,n),0.),5.);
        vec3 env=skyc(R)*1.05;
        if(R.z>.01){
          if(pool>.5){
            float tt=(16.9-lp.z)/R.z; vec3 h=lp+R*tt;
            vec2 q=(h.xy-vec2(0.,3.))/vec2(2.7,2.3);
            env=mix(env,vec3(1.2,.74,.8)*(.75+.35*noise(h.xy*3.)),step(0.,tt)*step(length(q),1.)*step(.38,fbm(h.xy*1.3)));
            float tb=(13.4-lp.z)/R.z; h=lp+R*tb;
            if(tb>0.&&abs(h.x)<3.5){
              float y0=arch(h.x);
              float gd=step(y0-.3,h.y)*step(h.y,y0+.06);
              float rl=step(y0+.8,h.y)*step(h.y,y0+.9)+step(y0+.42,h.y)*step(h.y,y0+.48);
              float post=step(y0+.06,h.y)*step(h.y,y0+.9)*step(abs(fract((h.x+3.45)/.8625+.5)-.5),.06);
              env=mix(env,vec3(.85,.2,.1)*(gd>.5?.6:1.1),min(gd+rl+post,1.));
            }
          } else {
            vec3 h=lp+R*((57.5-lp.z)/R.z);
            if(h.y<2.6) env=vec3(.62,.5,.4)*(.75+.3*noise(h.xy*vec2(.7,3.)));
            else if(h.y<10.) env=mix(env,vec3(1.25,.8,.84)*(.8+.3*noise(h.xy*2.)),smoothstep(.4,.5,fbm(h.xy*vec2(.2,.32)+3.)+.3*(1.-smoothstep(3.,9.,h.y))));
            else if(h.y<26.) env=mix(env,vec3(.35,.4,.25),.8*smoothstep(.45,.55,fbm(h.xy*vec2(.08,.12))+.4*(1.-smoothstep(10.,26.,h.y))));
          }
        }
        vec3 deep=mix(vec3(.07,.13,.12),vec3(.05,.1,.09),pool);
        float sp=0.;
        if(pool>.5){
          for(int i=0;i<5;i++){
            float fi=float(i), a=time*(.16+.03*fi)+fi*1.3, k=3.6*(.6+.1*fi);
            vec2 c=vec2(sin(a)*2.3,14.+cos(a*1.3+fi)*k);
            vec2 d=normalize(vec2(cos(a)*2.3,-sin(a*1.3+fi)*1.3*k)+1e-4);
            vec2 r=p-c, l=vec2(dot(r,d),dot(r,vec2(-d.y,d.x)));
            float body=length(l/vec2(.28,.08+.04*smoothstep(-.2,.28,l.x)));
            float tail=step(l.x,-.24)*step(-.42,l.x)*step(abs(l.y),(-.24-l.x)*.9);
            float m=max(1.-smoothstep(.85,1.,body),tail);
            vec3 kc=fi<1.?vec3(.95,.4,.1):fi<2.?vec3(.95,.93,.88):fi<3.?vec3(.9,.2,.1):fi<4.?vec3(.98,.75,.3):vec3(.2,.2,.22);
            if(mod(fi,2.)<1.) kc=mix(kc,vec3(.95,.93,.88),step(.55,noise(l*14.+fi)));
            deep=mix(deep,kc*.75,m*.85);
          }
          deep*=1.-.5*exp(-min(3.3-abs(p.x),min(p.y-9.3,18.7-p.y))*3.);
        } else {
          vec2 q=(p-vec2(time*.5,0.))*5.;
          sp=step(.975,hash(floor(q)))*(1.-smoothstep(.15,.3,length(fract(q)-.5)));
          deep*=1.-.45*exp(-(p.y-35.5)*1.2);
        }
        vec3 c=mix(deep,env,fres);
        c+=vec3(1.4,1.,.6)*pow(max(dot(R,normalize(vec3(-.4,.3,1.))),0.),180.)*.6;
        c=mix(c,vec3(1.,.8,.85),sp);
        gl_FragColor=vec4(${haze("c", "lp")},1.);
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new T.Mesh(g, material);
  mesh.name = "arrival · water";
  s.root.add(mesh);
}

// Steel and glass shelter over the stair head.
function y12Exit(s: Square) {
  const b = s.kit,
    steel = 0xe8ece8;
  for (const side of [-1, 1])
    for (const z of [-0.3, -2.2]) {
      b.box(side * 2.95, 1.55, z, 0.14, 3.1, 0.14, steel, "alloy");
      b.box(side * 2.95, 0.05, z, 0.3, 0.1, 0.3, 0x8a8277);
    }
  b.box(0, 3.1, -1.1, 6.6, 0.16, 3.0, steel, "alloy");
  b.box(0, 3.21, -1.1, 6.4, 0.04, 2.8, 0x9ec4d0, "glass");
  for (const x of [-1.8, 0, 1.8]) b.box(x, 3.0, -1.1, 0.5, 0.03, 0.14, 0xfff6e8, "lit");
  b.box(0, 2.82, 0.36, 6.6, 0.56, 0.1, steel, "alloy");
  s.sign(0, 2.82, 0.42, 6.4, 0.5, 0, (g, h) => {
    fill(g, "#fbf8f2", 0, 0, 1000, h);
    fill(g, GOLD, 0, h - 7, 1000, 7);
    roundel(g, 46, h / 2 - 2, 34, GOLD, "Y12");
    write(g, "江戸川橋", 94, 32, 42, "#1d2328", "left");
    write(g, "Edogawabashi", 96, 66, 19, "#3a4248", "left");
    write(g, "地下鉄のりば ↓", 968, 30, 28, "#1d2328", "right");
    write(g, "有楽町線  ·  池袋へ戻る  Back to Ikebukuro", 968, 64, 16, "#b0506a", "right");
  }, 1024);
  const px = -3.55;
  b.box(px, 1.9, -1.25, 0.44, 3.8, 0.26, steel, "alloy");
  for (const [z, ry] of [
    [-1.11, 0],
    [-1.39, Math.PI],
  ] as const)
    s.sign(px, 2.4, z, 0.4, 2.6, ry, (g, h) => {
      fill(g, "#fbf8f2", 0, 0, 1000, h);
      roundel(g, 500, 520, 380, GOLD, "Y12");
      vertical(g, "江戸川橋", 500, 1500, 900, 760, "#1d2328");
      write(g, "METRO", 500, h - 260, 210, "#b0506a");
    }, 128);
}

// Rape-blossom and tulip beds in pale concrete, retro lamps, benches, the
// canal railing, and a bicycle rack behind the stairs.
function y12Boundary(s: Square) {
  const b = s.kit,
    concrete = 0xc8c4bc;
  const tulips = [0xe83a4a, 0xf6f0e8, 0xf08ab0, 0xf2c030];
  const bed = (x: number, z: number, w: number, d: number, k: number) => {
    b.box(x, 0.25, z, w, 0.5, d, concrete);
    b.box(x, 0.47, z, w - 0.14, 0.04, d - 0.14, 0x4a3a2a);
    const len = Math.max(w, d),
      n = Math.round(len * 2.4);
    for (let i = 0; i < n; i++) {
      const t = -len / 2 + (i + 0.5) * (len / n),
        o = 0.2 * Math.sin(i * 2.3 + k);
      const px = w > d ? x + t : x + o,
        pz = w > d ? z + o : z + t;
      if (i % 3 === 0) s.leaf(px, 0.72, pz, 0.26, 0.24, 0.26, 0xf2d630);
      else {
        b.box(px, 0.62, pz, 0.02, 0.26, 0.02, 0x4a7a2a);
        b.box(px, 0.79, pz, 0.08, 0.11, 0.08, tulips[(i + k) % tulips.length]!, "paint", 0, i, true);
      }
    }
  };
  for (const side of [-1, 1]) {
    for (let j = 0; j < 4; j++) bed(side * 14.45, 4 + j * 8, 0.9, 7.9, j + side);
    for (const z of [8, 24]) {
      const x = side * 15.35;
      b.box(x, 0.44, z, 0.5, 0.06, 1.8, 0xb07a4a);
      b.box(x + side * 0.24, 0.72, z, 0.06, 0.5, 1.8, 0xb07a4a, "paint", side * 0.12);
      for (const e of [-0.75, 0.75]) b.box(x, 0.22, z + e, 0.46, 0.44, 0.06, IRON, "alloy");
    }
    for (const z of [3.5, 19.5]) {
      const x = side * 15.2;
      b.rod(x, 1.9, z, 0.06, 3.8, IRON);
      b.box(x, 0.15, z, 0.3, 0.3, 0.3, IRON, "alloy");
      b.box(x, 3.95, z, 0.36, 0.5, 0.36, 0xfff0d8, "lit", 0, 0, true);
      b.box(x, 4.25, z, 0.46, 0.1, 0.46, IRON, "alloy", 0, 0, true);
    }
    bed(side * 8.5, -0.55, 10.9, 0.9, side + 3);
  }
  for (let i = 0; i < 4; i++) bike(b, 6.2 + i * 0.75, -1.8, 0, [0x3a6a9a, 0xe8e4dc, 0xc8404a, 0x2a2a2a][i]!);
  b.box(8.3, 0.35, -1.8, 3.4, 0.05, 0.05, 0x9a9a9a, "alloy");
  // Canal railing: stone base, iron balusters, a rail capped in timber.
  b.box(0, 0.2, 32.3, 28.4, 0.4, 0.5, 0x9a9486);
  for (let x = -14; x <= 14.01; x += 0.16) b.box(x, 0.78, 32.3, 0.03, 0.76, 0.03, IRON, "alloy");
  b.box(0, 1.18, 32.3, 28.3, 0.07, 0.14, 0x8a5a36);
  b.box(0, 0.52, 32.3, 28.2, 0.04, 0.04, IRON, "alloy");
  for (let x = -14; x <= 14.01; x += 3.5) b.box(x, 0.7, 32.3, 0.14, 1.0, 0.14, IRON, "alloy");
}

// The hero: a granite-rimmed pool with a red arched footbridge across it,
// a weeping cherry behind, rocks, irises and a small stone lantern.
function y12Island(s: Square) {
  const b = s.kit,
    granite = 0x9a948a,
    cap = 0xb8b2a6,
    red = 0xc8301e;
  for (const z of [9.15, 18.85]) {
    b.box(0, 0.275, z, 7.2, 0.55, 0.3, granite);
    b.box(0, 0.57, z, 7.2, 0.04, 0.3, cap);
  }
  for (const x of [-3.45, 3.45]) {
    b.box(x, 0.275, 14, 0.3, 0.55, 9.4, granite);
    b.box(x, 0.57, 14, 0.3, 0.04, 9.4, cap);
  }
  for (const [x, z, w, h, d] of [
    [-2.6, 10.2, 0.8, 0.36, 0.7],
    [2.75, 17.9, 0.9, 0.3, 0.8],
    [0.2, 17.2, 1.8, 0.42, 1.3],
    [2.9, 10.1, 0.5, 0.2, 0.5],
  ] as const)
    b.box(x, 0.42, z, w, h, d, 0x7a766c, "paint", 0, x, true);
  stoneLantern(b, -2.6, 10.2, 0.6, 0.55);
  for (const [x, z] of [
    [-2.95, 17.9],
    [2.9, 10.1],
    [-2.9, 12.4],
    [2.95, 15.6],
  ] as const)
    for (let i = 0; i < 7; i++) {
      const a = i * 0.9;
      b.box(x + 0.12 * Math.cos(a), 0.75, z + 0.12 * Math.sin(a), 0.03, 0.62, 0.01, 0x4a7a2a, "paint", 0.15 * Math.cos(a), a);
      if (i % 3 === 0) b.box(x + 0.16 * Math.cos(a), 1.08, z + 0.16 * Math.sin(a), 0.09, 0.08, 0.09, 0x6a4ab0, "paint", 0, a, true);
    }
  // Arched footbridge along x: planks, girders, posts, rails and finials.
  const n = 16,
    deck = (x: number) => 0.62 + 1.12 * (1 - (x / 3.45) ** 2);
  for (let j = 0; j < n; j++) {
    const x0 = -3.45 + (j * 6.9) / n,
      x1 = x0 + 6.9 / n;
    const y0 = deck(x0),
      y1 = deck(x1);
    beam(b, [x0, y0, 13.4], [x1, y1, 13.4], 1.3, 0.08, 0x8a3a22);
    for (const z of [12.72, 14.08]) {
      beam(b, [x0, y0 - 0.16, z], [x1, y1 - 0.16, z], 0.1, 0.28, red);
      for (const dy of [0.45, 0.85]) beam(b, [x0, y0 + dy, z], [x1, y1 + dy, z], 0.06, 0.06, red);
    }
  }
  for (let j = 0; j <= n; j += 2) {
    const x = -3.45 + (j * 6.9) / n,
      y = deck(x);
    const end = j === 0 || j === n || j === n / 2;
    for (const z of [12.72, 14.08]) {
      b.box(x, y + 0.45, z, end ? 0.12 : 0.08, 0.9, end ? 0.12 : 0.08, red);
      if (end) b.box(x, y + 0.98, z, 0.13, 0.16, 0.13, BRASS, "alloy", 0, 0, true);
    }
  }
  // Weeping cherry on its rock: crown, then strands drooping to the water.
  const cx = 0.2,
    cz = 16.9;
  strut(b, [0.2, 0.5, 17.2], [0.45, 3.6, 16.95], 0.17, 0x3a2e28);
  for (const a of [0.4, 2.2, 4.1]) strut(b, [0.45, 3.4, 16.95], [cx + Math.cos(a) * 0.7, 4.2, cz + Math.sin(a) * 0.5], 0.07, 0x3a2e28);
  for (let i = 0; i < 4; i++) s.leaf(cx + Math.cos(i * 1.6) * 0.6, 4.25 + 0.15 * (i % 2), cz + Math.sin(i * 1.6) * 0.45, 0.95, 0.55, 0.8, BLOSSOM[i]!);
  const strands = s.low ? 10 : 16,
    blobs = s.low ? 3 : 5;
  for (let i = 0; i < strands; i++) {
    const a = (i / strands) * Math.PI * 2 + 0.2;
    for (let k = 1; k <= blobs; k++) {
      const t = k / blobs;
      const r = 0.9 + 1.0 * Math.sin((t * Math.PI) / 2);
      const sz = 0.36 - 0.1 * t;
      s.leaf(cx + Math.cos(a) * r * 1.3, 4.3 - 3.0 * t * t, cz + Math.sin(a) * r * 0.85, sz, sz * 1.3, sz, BLOSSOM[(i + k) % BLOSSOM.length]!);
    }
  }
  s.trees.push(new T.Vector4(cx, cz, 2.4, 3.5));
  s.sign(0, 0.33, 8.99, 1.5, 0.2, Math.PI, (g, h) => {
    fill(g, "#7a766c", 0, 0, 1000, h);
    write(g, "花見橋  ·  HANAMI-BASHI  ·  しだれ桜", 500, h / 2, 64, "#f4eee4", "center", true);
  }, 384);
}

// The canal: near promenade with a lantern string and cherries leaning over
// the water, the far embankment and its cherries, a road bridge, the town
// and the wooded hill beyond.
function y12Vista(s: Square, hang: Hang[]) {
  const b = s.kit,
    k = s.skyline,
    stone = 0x9a948a;
  b.box(0, 0.25, 35.25, 150, 0.5, 0.5, stone);
  b.box(0, 0.52, 35.25, 150, 0.04, 0.56, 0xb8b2a6);
  b.box(0, 1.3, 60.75, 150, 2.6, 6.5, 0x8a8478);
  b.box(0, 2.62, 61.2, 150, 0.04, 5.6, 0xb0a894);
  for (let x = -66; x <= 66; x += 9) {
    b.box(x, 1.1, 57.46, 0.5, 0.06, 0.5, 0x2a2824, "paint", 0, 0, true, Math.PI / 2);
    b.box(x + 0.1, 0.7, 57.47, 0.6, 0.8, 0.02, 0x3a4a2a);
  }
  for (let y = 0.5; y < 2.6; y += 0.3) b.box(12.3, y, 57.45, 0.5, 0.04, 0.04, 0x6a6a66, "alloy");
  for (let x = -70; x <= 70; x += 2) b.box(x, 3.1, 57.8, 0.06, 1.0, 0.06, IRON, "alloy");
  for (const y of [3.55, 3.0]) b.box(0, y, 57.8, 140, 0.05, 0.05, IRON, "alloy");
  // Lantern string over the near promenade.
  const posts = [-25.5, -15, -4.5, 4.5, 15, 25.5];
  for (const x of posts) {
    b.rod(x, 1.8, 33.2, 0.06, 3.6, IRON);
    b.box(x, 3.62, 33.2, 0.12, 0.12, 0.12, BRASS, "alloy", 0, 0, true);
  }
  for (let p = 0; p + 1 < posts.length; p++) {
    const xa = posts[p]!,
      xb = posts[p + 1]!;
    const m = Math.max(2, Math.round((xb - xa) / 1.05));
    let prev: V3 = [xa, 3.5, 33.2];
    for (let i = 1; i <= m; i++) {
      const t = i / m,
        x = xa + (xb - xa) * t,
        y = 3.5 - 0.4 * Math.sin(Math.PI * t);
      const cur: V3 = [x, y, 33.2];
      beam(b, prev, cur, 0.015, 0.015, 0x2a2420);
      prev = cur;
      if (i < m) hang.push({ x, y: y - 0.32, z: 33.2, r: 0.15, h: 0.36, color: i % 2 ? 0xfff0e0 : 0xf6a8bc, cord: 0.12 });
    }
  }
  for (const x of [-21, -9.8, 9.8, 20.5, 31]) sakura(s, x, 34.2, 7, 3.2, 0, Math.round(Math.abs(x) * 1.7) + (x > 0 ? 3 : 0), 0, Math.abs(x) < 12);
  for (let x = -63; x <= 63; x += s.low ? 10.5 : 7) {
    sakura(s, x + 1.3 * Math.sin(x), 59.8, 7.5, 3.4, Math.PI, Math.round(Math.abs(x)), 2.6, false);
    b.rod(x + 3.5, 3.6, 58.3, 0.05, 2, 0x6a5a4a);
    b.box(x + 3.5, 4.8, 58.3, 0.3, 0.5, 0.3, (x / 7) % 2 ? 0xfff0e0 : 0xf28aa0, "lit");
  }
  // The road bridge on the right, its name cast on the parapet.
  const bx = -34;
  b.box(bx, 1.6, 34.2, 10, 3.2, 2.4, stone);
  b.box(bx, 2.9, 46.5, 10, 0.6, 23, 0xb8b0a0);
  for (let j = 0; j < 10; j++) {
    const z0 = 35.5 + j * 2.2,
      z1 = z0 + 2.2;
    const arc = (z: number) => 0.6 + 1.95 * (1 - ((z - 46.5) / 11) ** 2);
    beam(b, [bx + 5.05, arc(z0), z0], [bx + 5.05, arc(z1), z1], 0.2, 0.35, 0x6a8a7a);
  }
  for (const x of [bx - 4.9, bx + 4.9]) {
    for (let z = 35.6; z <= 57.4; z += 1.1) b.box(x, 3.65, z, 0.08, 0.9, 0.08, IRON, "alloy");
    b.box(x, 4.1, 46.5, 0.12, 0.08, 22, IRON, "alloy");
  }
  s.sign(bx + 5.02, 3.0, 45, 2.4, 0.42, Math.PI / 2, (g, h) => {
    fill(g, "#6a5030", 0, 0, 1000, h);
    border(g, h, "#c8a050", 10, 8);
    write(g, "江戸川橋", 330, h / 2, 90, "#f0d28a", "center", true);
    write(g, "EDOGAWA-BASHI", 740, h / 2, 54, "#f0d28a");
  }, 384);
  // Town on the far bank, the wooded hill and distant towers.
  for (let i = 0; i < 12; i++) {
    const x = -66 + i * 12 + ((i * 5.3) % 4),
      h = 9 + ((i * 7.7) % 15);
    k.add(x, 0, 70 + ((i * 3.1) % 6), 10 + (i % 3) * 1.5, h, 10, [0xd8c8b4, 0xb8a898, 0xe8dccb, 0x9a8a80][i % 4]!, i % 3 ? 0 : 1);
  }
  b.box(0, 6, 115, 170, 12, 40, 0x3a4a26);
  for (let i = 0; i < (s.low ? 24 : 42); i++) {
    const x = -80 + ((i * 37.3) % 160),
      z = 96 + ((i * 11.7) % 34);
    const r = 5 + ((i * 2.3) % 3);
    s.leaf(x, 11 + ((i * 3.7) % 8), z, r, r * 0.7, r, i % 7 === 0 ? 0xe8b8c4 : [0x3e5a22, 0x4a6a28, 0x34501e, 0x56702a][i % 4]!);
  }
  k.add(22, 12, 124, 40, 16, 14, 0xd8d0c0, 0);
  k.add(22, 28, 124, 40.5, 1, 14.5, 0xe2d3b8, 1);
  for (const [x, z, w, d, h, c] of [
    [-46, 170, 18, 16, 58, 0x8a8f98],
    [-18, 178, 22, 18, 44, 0x9a8a7a],
    [52, 168, 20, 18, 50, 0x7a8590],
  ] as const)
    k.add(x, 0, z, w, h, d, c, 0);
  for (const side of [-1, 1]) {
    k.add(side * 31, 0, 6, 12, 18, 16, 0xa89484, 0);
    k.add(side * 34, 0, 26, 12, 24, 14, side < 0 ? 0x9a8f90 : 0x8e9a9e, 0);
    k.add(side * 15, 0, -10, 18, 12, 12, 0xb8a896, 0);
  }
  k.add(0, 0, -24, 22, 18, 12, 0x9f9088, 0);
}

// A bunch of flowers in a zinc bucket.
function bucket(s: Square, x: number, y: number, z: number, color: number, tall = false) {
  s.kit.box(x, y + 0.14, z, 0.24, 0.28, 0.24, 0x9aa0a4, "alloy", 0, 0, true);
  if (tall) {
    for (let i = 0; i < 3; i++) {
      const a = i * 2.1;
      const top: V3 = [x + 0.25 * Math.cos(a), y + 1.3 + 0.15 * i, z + 0.25 * Math.sin(a)];
      strut(s.kit, [x, y + 0.25, z], top, 0.012, 0x4a3a30);
      s.leaf(top[0], top[1], top[2], 0.18, 0.14, 0.18, color);
      s.leaf(x + 0.13 * Math.cos(a), y + 0.85, z + 0.13 * Math.sin(a), 0.12, 0.1, 0.12, color);
    }
  } else s.leaf(x, y + 0.42, z, 0.2, 0.16, 0.2, color);
}

// West: taiyaki stand, the canal-side florist, a retro coffee house.
function y12West(s: Square) {
  const b = s.kit;
  // Taiyaki: a hot counter under a red curtain and a fish-shaped sign.
  {
    const f = frontage(s, -1),
      zc = 3;
    massing(s, -1, -1.5, 7.5, 7.6, 0xd8b890, { trim: 0x6a3a22, pitch: 1.8, bay: 1.8, lit: 0.5, boxes: 1 });
    f.box(-0.05, 1.8, zc, 0.1, 3.6, 9, 0x3a2418);
    f.box(-0.1, 1.75, zc, 0.03, 1.5, 5, 0xffd0a0, "lit");
    f.box(-0.4, 0.5, zc, 0.8, 1.0, 5.2, 0x8a4a2a);
    f.box(-0.4, 1.02, zc, 0.86, 0.04, 5.3, 0xc8c0b0, "alloy");
    for (let k = 0; k < 4; k++) {
      const z = zc - 1.8 + k * 1.2;
      f.box(-0.45, 1.08, z, 0.6, 0.06, 0.9, 0x2a2a2a, "alloy");
      // Fish on the griddle sit at a slight angle: frontage boxes only tilt, so yaw them on the kit.
      for (let q = 0; q < 3; q++) b.box(f.X(-0.45), 1.13, z - 0.28 + q * 0.28, 0.32, 0.04, 0.16, 0xc8803a, "paint", 0, 0.3);
    }
    f.box(-0.3, 2.9, zc, 0.04, 0.04, 5.4, 0x2a2420);
    f.sign(-0.3, 2.55, zc, 5.2, 0.7, noren("たい焼き", "#c0281e", "#fff4e4", 4));
    f.sign(-0.12, 3.25, zc, 4.2, 0.42, (g, h) => {
      fill(g, "#f6ecd8", 0, 0, 1000, h);
      write(g, "一匹 ¥200   あんこ · カスタード · 白玉", 500, h / 2, h * 0.5, "#6a3a22", "center", true);
    }, 384);
    for (const [dz, ry] of [
      [0.012, 0],
      [-0.012, Math.PI],
    ] as const)
      s.sign(f.X(-1.0), 4.6, 6.9 + dz, 1.3, 0.75, ry, (g, h) => {
        g.fillStyle = "#c8803a";
        g.beginPath();
        g.ellipse(430, h / 2, 380, h * 0.36, 0, 0, Math.PI * 2);
        g.moveTo(760, h / 2);
        g.lineTo(990, h * 0.12);
        g.lineTo(940, h / 2);
        g.lineTo(990, h * 0.88);
        g.closePath();
        g.fill();
        g.strokeStyle = "#8a4a1e";
        g.lineWidth = 10;
        for (let i = 0; i < 4; i++) {
          g.beginPath();
          g.arc(420 + i * 80, h / 2, 60, -1, 1);
          g.stroke();
        }
        g.fillStyle = "#2a1a10";
        g.beginPath();
        g.arc(150, h * 0.42, 22, 0, Math.PI * 2);
        g.fill();
        write(g, "たいやき", 470, h * 0.62, 120, "#fff4e4", "center", true);
      }, 192);
    f.box(-0.5, 5.0, 6.9, 1.0, 0.05, 0.05, 0x2a2420, "alloy");
  }
  // The florist: green steel and glass, crates of buckets, cherry boughs.
  {
    const f = frontage(s, -1),
      zc = 13.25,
      wz = 11.5,
      green = 0x2a3a30;
    massing(s, -1, 7.5, 19, 10.5, 0x3e5a4a, { trim: 0xe8e0cc, bay: 1.6, lit: 0.45, boxes: 1 });
    f.box(-0.05, 1.8, zc, 0.1, 3.6, wz, 0x24342c);
    f.box(-0.12, 1.5, zc, 0.02, 2.6, wz - 0.6, 0xfff4dc, "lit");
    for (let i = 0; i < 12; i++) s.leaf(f.X(-0.2), 0.5 + (i % 3) * 0.75, zc - 4.6 + i * 0.84, 0.16, 0.14, 0.12, [0x4a7a2a, 0xf2b3c6, 0xf6e070, 0xe83a4a][i % 4]!);
    f.box(-0.42, 1.5, zc, 0.03, 2.7, wz - 0.4, 0xb7c6c4, "glass");
    for (let z = zc - wz / 2 + 0.2; z <= zc + wz / 2; z += 1.42) f.box(-0.44, 1.5, z, 0.06, 2.8, 0.08, green);
    f.box(-0.2, 3.25, zc, 0.12, 0.5, wz - 0.4, green);
    f.sign(-0.27, 3.25, zc, wz - 0.6, 0.44, (g, h) => {
      fill(g, "#2a3a30", 0, 0, 1000, h);
      write(g, "川辺の花屋  みずべ", 400, h * 0.52, h * 0.56, "#f6efdc", "center", true);
      write(g, "MIZUBE FLOWERS", 860, h * 0.52, h * 0.26, "#e8c46a");
      for (let i = 0; i < 5; i++) {
        g.fillStyle = "#f2b3c6";
        g.beginPath();
        g.ellipse(60 + Math.cos((i * Math.PI * 2) / 5) * 14, h / 2 + Math.sin((i * Math.PI * 2) / 5) * 14, 11, 7, (i * Math.PI * 2) / 5, 0, Math.PI * 2);
        g.fill();
      }
    }, 768);
    f.box(-0.85, 2.95, zc, 1.3, 0.08, wz - 1, 0xe8e0cc, "paint", 0.06);
    for (const dz of [-4, -1.4, 1.4, 4]) {
      f.box(-1.2, 2.72, zc + dz, 0.02, 0.4, 0.02, 0x2a2420);
      f.round(-1.2, 2.45, zc + dz, 0.16, 0.14, 0x8a5a36);
      s.leaf(f.X(-1.2), 2.4, zc + dz, 0.26, 0.3, 0.26, 0x4a7a2a);
      s.leaf(f.X(-1.25), 2.2, zc + dz + 0.1, 0.1, 0.14, 0.1, 0xf08ab0);
    }
    const colors = [0xe83a4a, 0xf6e070, 0xf4f0e8, 0x9a5ac0, 0xf08a60, 0xf2b3c6, 0xc8304a];
    for (let t = 0; t < 3; t++) {
      const d = -1.45 + t * 0.38,
        y = 0.12 + t * 0.26;
      for (const [za, zb] of [
        [zc - 3.8, zc - 0.85],
        [zc + 0.85, zc + 4.5],
      ] as const) {
        f.box(d, y / 2 + 0.06, (za + zb) / 2, 0.38, y + 0.12, zb - za, t % 2 ? 0xb89a6a : 0xa8865a);
        for (let z = za + 0.25, i = 0; z < zb - 0.1; z += 0.42, i++) bucket(s, f.X(d), y + 0.12, z, colors[(i + t * 2) % colors.length]!, t === 2 && i % 3 === 1);
      }
    }
    // A chalk easel and a bicycle with a flower basket.
    f.box(-1.5, 0.65, 18.45, 0.04, 1.3, 0.6, 0x5a4030);
    for (const e of [-0.26, 0.26]) f.box(-1.35, 0.6, 18.45 + e, 0.3, 0.03, 0.03, 0x5a4030);
    f.sign(-1.53, 0.72, 18.45, 0.52, 0.8, (g, h) => {
      fill(g, "#1e2a24", 0, 0, 1000, h);
      write(g, "本日のおすすめ", 500, 160, 110, "#f6efdc", "center", true);
      write(g, "桜の枝", 500, 520, 190, "#f2b3c6", "center", true);
      write(g, "¥980", 500, 820, 170, "#f6e070");
      write(g, "ミモザ  ·  チューリップ", 500, 1180, 90, "#f6efdc", "center", true);
    }, 128);
    bike(b, f.X(-1.3), 8.2, 0, 0xe8e4dc);
    b.box(f.X(-1.3), 1.0, 8.82, 0.36, 0.22, 0.3, 0xb8945a);
    for (let i = 0; i < 3; i++) s.leaf(f.X(-1.3) + (i - 1) * 0.1, 1.18, 8.82, 0.12, 0.1, 0.12, colors[i + 2]!);
  }
  // Coffee house: teal tile, lace and a food sample case, a lit blade sign.
  {
    const f = frontage(s, -1),
      zc = 25.75;
    massing(s, -1, 19, 32.5, 8.8, 0x4a6a74, { trim: 0xe8dcc0, bay: 1.8, lit: 0.4, boxes: 2 });
    f.box(-0.05, 1.8, zc, 0.1, 3.6, 13.5, 0x3a2418);
    for (const dz of [-3.6, 3.2]) {
      f.box(-0.1, 1.6, zc + dz, 0.03, 2.0, 3.4, 0xfff0e0, "lit");
      for (let q = -1.6; q <= 1.6; q += 0.2) f.box(-0.13, 2.35, zc + dz + q, 0.02, 0.5, 0.1, 0xf6f2ea);
      f.box(-0.34, 1.6, zc + dz, 0.03, 2.1, 3.5, 0xb7c6c4, "glass");
      f.box(-0.2, 0.7, zc + dz, 0.2, 0.06, 3.4, 0x6a4a32);
    }
    // Sample case: cream sodas, a pudding, a coffee jelly.
    for (let k = 0; k < 5; k++) {
      const z = zc - 4.8 + k * 0.55;
      const soda = k % 2 === 0;
      b.box(f.X(-0.2), 0.92, z, 0.14, 0.38, 0.14, soda ? 0x3ac87a : 0xe8c06a, "glass", 0, 0, true);
      f.round(-0.2, soda ? 1.15 : 0.82, z, 0.07, 0.08, soda ? 0xfaf6ee : 0x8a4a1e);
      f.round(-0.2, soda ? 1.22 : 0.88, z, 0.025, 0.03, 0xd8202a);
    }
    f.box(-0.1, 1.3, zc + 0.6, 0.06, 2.4, 1.0, 0x6a3a22);
    f.box(-0.14, 1.6, zc + 0.6, 0.03, 0.7, 0.6, 0xffd8a0, "lit");
    f.box(-0.55, 2.75, zc + 0.6, 1.0, 0.06, 1.6, 0xa8281e, "paint", 0.12);
    f.sign(-0.2, 3.2, zc, 6, 0.5, (g, h) => {
      fill(g, "#e8dcc0", 0, 0, 1000, h);
      write(g, "純喫茶  花筏", 380, h * 0.52, h * 0.62, "#3a2418", "center", true);
      write(g, "HANAIKADA COFFEE · 1968", 820, h * 0.52, h * 0.2, "#a8281e");
    }, 768);
    blade(s, f, 31.4, 5.2, 2.4, (g, h) => {
      fill(g, "#fff4e0", 0, 0, 1000, h);
      fill(g, "#a8281e", 0, 0, 1000, 220);
      write(g, "COFFEE", 500, 110, 170, "#fff4e0");
      vertical(g, "喫茶花筏", 500, 560, 560, 500, "#3a2418", true);
    });
    f.box(-1.3, 0.45, 20.2, 0.3, 0.9, 0.3, 0x3a2418);
    f.box(-1.3, 0.55, 20.2, 0.32, 0.5, 0.26, 0xfff4e0, "lit");
    f.sign(-1.47, 0.55, 20.2, 0.24, 0.44, (g) => vertical(g, "珈琲", 500, 420, 900, 760, "#a8281e", true), 48);
  }
}

// East: a ceramics shop, the patisserie and the public bath.
function y12East(s: Square) {
  const b = s.kit;
  // Ceramics: a timber house, glazes laid out on low tables.
  {
    const f = frontage(s, 1),
      zc = 3;
    massing(s, 1, -1.5, 7.5, 7.0, 0xb8a080, { trim: 0x4a3426, pitch: 2.0, bay: 2.0, lit: 0.5, boxes: 0 });
    f.box(-0.05, 1.8, zc, 0.1, 3.6, 9, 0x4a3426);
    f.box(-0.1, 1.5, zc, 0.03, 2.4, 7.4, 0xffe8c8, "lit");
    for (let z = zc - 3.6; z <= zc + 3.7; z += 0.9) f.box(-0.14, 1.5, z, 0.05, 2.5, 0.06, 0x4a3426);
    f.box(-0.3, 2.86, zc - 2, 0.04, 0.04, 1.4, 0x4a3426);
    f.sign(-0.3, 2.45, zc - 2, 1.3, 0.8, noren("器", "#e8e0cc", "#2a3a4a", 2));
    f.sign(-0.12, 3.25, zc, 3.4, 0.5, (g, h) => {
      fill(g, "#4a3426", 0, 0, 1000, h);
      rtl(g, "ひより", 380, h * 0.5, h * 0.62, "#f4ead8");
      write(g, "器と暮らしの道具", 800, h * 0.5, h * 0.24, "#e8c46a", "center", true);
    }, 512);
    const glazes = [0x8aa89a, 0xe8e0d0, 0x2a4a7a, 0xc86a3a, 0x5a4a3a, 0xd8c8a8];
    for (const [z0, n] of [
      [zc - 3.9, 5],
      [zc + 0.4, 5],
    ] as const) {
      f.box(-1.0, 0.25, z0 + 1.6, 1.0, 0.5, 3.4, 0x8a6a4a);
      for (let i = 0; i < n; i++)
        for (let r = 0; r < 2; r++) {
          const c = glazes[(i + r * 2) % glazes.length]!;
          const plate = (i + r) % 2 === 0;
          f.round(-0.8 - r * 0.4, plate ? 0.52 : 0.58, z0 + 0.25 + i * 0.66, plate ? 0.17 : 0.11, plate ? 0.03 : 0.14, c);
        }
    }
  }
  // Patisserie: cream walls, a slate mansard with dormers, mint shopfront.
  {
    const f = frontage(s, 1),
      zc = 13.25,
      wz = 11.5,
      mint = 0x7fb8a4,
      cream = 0xf3e9d6,
      slate = 0x3a3c44;
    f.box(4.5, 4.25, zc, 9, 8.5, wz, cream);
    slope(f, 7.5, 19, 8.5, 0.35, 2.6, 2.6, slate);
    for (const dz of [-3.5, 0, 3.5]) {
      const z = zc + dz;
      f.box(0.3, 9.45, z, 1.1, 1.3, 1.2, cream);
      f.box(-0.27, 9.4, z, 0.04, 0.8, 0.7, 0xffe0b0, "lit");
      f.box(-0.3, 9.4, z, 0.04, 0.9, 0.06, 0xf6f2ea);
      for (const [e, rx] of [
        [-0.33, -0.7],
        [0.33, 0.7],
      ] as const)
        b.box(f.X(0.3), 10.3, z + e, 1.25, 0.06, 0.82, slate, "paint", 0, 0, false, rx);
    }
    f.box(-0.06, 1.8, zc, 0.12, 3.6, wz, mint);
    f.box(-0.1, 3.7, zc, 0.2, 0.22, wz + 0.1, 0xf6f2ea);
    for (const dz of [-3.2, 3.2]) {
      const z = zc + dz;
      f.box(-0.14, 1.7, z, 0.03, 2.3, 3.4, 0xfff2e0, "lit");
      f.box(-0.4, 1.7, z, 0.03, 2.4, 3.6, 0xc0cccc, "glass");
      f.box(-0.28, 0.4, z, 0.3, 0.8, 3.6, cream);
      for (let t = 0; t < 3; t++)
        for (let i = 0; i < 4; i++) {
          const cz = z - 1.2 + i * 0.8;
          f.round(-0.27, 0.86 + t * 0.42, cz, 0.13 - t * 0.02, 0.15, [0xf5d3dc, 0xf6efe4, 0x8a4a2a, 0xe8c06a][(i + t) % 4]!);
          f.round(-0.27, 0.97 + t * 0.42, cz, 0.03, 0.04, 0xd8202a);
          f.round(-0.27, 0.79 + t * 0.42, cz, 0.16, 0.02, 0xe8e4dc, "alloy");
        }
    }
    f.box(-0.1, 1.35, zc, 0.06, 2.7, 1.3, mint);
    f.box(-0.14, 1.45, zc, 0.03, 2.1, 0.9, 0xffe8c8, "lit");
    f.box(-0.18, 1.3, zc - 0.3, 0.04, 0.3, 0.04, BRASS, "alloy");
    f.box(-0.75, 3.05, zc, 1.4, 0.05, wz - 0.6, mint, "paint", 0.14);
    f.sign(-1.47, 2.86, zc, wz - 0.7, 0.26, (g, h) => {
      fill(g, "#f6f2ea", 0, 0, 1000, h);
      write(g, "GÂTEAUX  ·  CHOCOLAT  ·  焼き菓子  ·  季節のタルト", 500, h / 2, h * 0.5, "#4a7a6a");
    }, 768);
    f.sign(-0.21, 3.7, zc, wz - 0.8, 0.2, (g, h) => {
      fill(g, "#f6f2ea", 0, 0, 1000, h);
      write(g, "洋菓子  リヴィエール   ·   Pâtisserie Rivière   ·   depuis 1979", 500, h / 2, h * 0.62, "#8a6a2a", "center", true);
    }, 768);
    // French windows with railings and geraniums on the first floor.
    for (const dz of [-3.5, 0, 3.5]) {
      const z = zc + dz;
      f.box(-0.03, 5.6, z, 0.06, 2.2, 1.1, Math.abs(dz) < 1 ? 0xffe0b0 : 0x4a5a66, Math.abs(dz) < 1 ? "lit" : "glass");
      f.box(-0.07, 5.6, z, 0.04, 2.3, 0.08, 0xf6f2ea);
      f.box(-0.08, 6.8, z, 0.16, 0.16, 1.4, 0xf6f2ea);
      f.box(-0.3, 4.62, z, 0.5, 0.06, 1.5, 0xf6f2ea);
      for (let q = -0.7; q <= 0.71; q += 0.14) f.box(-0.53, 4.95, z + q, 0.02, 0.62, 0.02, 0x2a2a2a, "alloy");
      f.box(-0.53, 5.27, z, 0.04, 0.04, 1.44, 0x2a2a2a, "alloy");
      for (let i = 0; i < 4; i++) s.leaf(f.X(-0.3), 4.78, z - 0.5 + i * 0.33, 0.16, 0.12, 0.14, i % 2 ? 0xe84a6a : 0x4a7a2a);
    }
    // Oval hanging sign and a café table outside.
    f.box(-0.55, 4.25, 18.3, 1.1, 0.05, 0.05, 0x2a2a2a, "alloy");
    for (const [dz, ry] of [
      [0.012, 0],
      [-0.012, -Math.PI],
    ] as const)
      s.sign(f.X(-0.85), 3.85, 18.3 + dz, 0.8, 0.6, ry, (g, h) => {
        g.fillStyle = "#7fb8a4";
        g.beginPath();
        g.ellipse(500, h / 2, 490, h * 0.48, 0, 0, Math.PI * 2);
        g.fill();
        g.fillStyle = "#f6f2ea";
        g.beginPath();
        g.ellipse(500, h / 2, 440, h * 0.42, 0, 0, Math.PI * 2);
        g.fill();
        write(g, "Rivière", 500, h * 0.45, 170, "#4a7a6a", "center", true);
        write(g, "洋菓子", 500, h * 0.72, 90, "#8a6a2a", "center", true);
      }, 192);
    b.rod(f.X(-1.3), 0.36, 9.0, 0.03, 0.72, 0x2a2a2a);
    b.box(f.X(-1.3), 0.73, 9.0, 0.6, 0.03, 0.6, 0xf6f2ea, "alloy", 0, 0, true);
    for (const e of [-0.45, 0.45]) {
      b.box(f.X(-1.3), 0.45, 9.0 + e, 0.38, 0.04, 0.38, mint, "paint", 0, 0, true);
      for (const q of [-0.14, 0.14]) b.box(f.X(-1.3) + q, 0.22, 9.0 + e, 0.03, 0.44, 0.03, 0x2a2a2a, "alloy");
      b.box(f.X(-1.3), 0.7, 9.0 + e * 1.4, 0.36, 0.5, 0.03, mint);
    }
    f.round(-1.3, 0.78, 9.05, 0.05, 0.07, 0xf6f2ea);
  }
  // Public bath: gable to the street, a cusped porch, a tall chimney.
  {
    const f = frontage(s, 1),
      zc = 25.75,
      wood = 0x4a3426;
    f.box(4.7, 3, zc, 9.4, 6, 12.5, 0xe8e0d0);
    f.box(-0.03, 0.45, zc, 0.06, 0.9, 12.4, wood);
    roof(s, { x: f.X(4.7), y: 6, z: zc, hw: 5.2, hd: 6.6, rise: 3.6, ridge: 5.2, sweep: 0.25, tile: TILE, step: 0.4 });
    for (let k = 0; k < 10; k++) {
      const t = (k + 0.5) / 10;
      f.box(-0.74, 6 + t * 3.6, zc, 0.08, 0.37, 13.2 * (1 - t) * 0.94, PLASTER);
    }
    f.box(-0.82, 9.2, zc, 0.1, 0.5, 0.36, wood);
    f.box(-0.86, 7.0, zc, 0.08, 0.8, 3.4, wood);
    f.sign(-0.91, 7.0, zc, 3.2, 0.68, (g, h) => {
      fill(g, "#f4ead8", 0, 0, 1000, h);
      border(g, h, "#4a3426", 10, 8);
      rtl(g, "川波湯", 500, h * 0.5, h * 0.66, "#1e3050");
    }, 512);
    for (const dz of [-4, 4]) {
      f.box(-0.03, 4.3, zc + dz, 0.04, 1.0, 3, 0xfff0d8, "lit");
      for (let q = -1.4; q <= 1.41; q += 0.2) f.box(-0.07, 4.3, zc + dz + q, 0.04, 1.02, 0.04, wood);
    }
    for (const dz of [-1.6, 1.6]) {
      f.box(-1.35, 1.6, zc + dz, 0.22, 3.2, 0.22, wood);
      f.box(-1.35, 0.08, zc + dz, 0.4, 0.16, 0.4, STONE);
    }
    f.box(-0.75, 3.15, zc, 1.5, 0.2, 3.6, wood);
    // Cusped porch roof: a rising bow with flicked ends, copper, white bargeboard.
    const n = 12,
      prof = (u: number) => 3.35 + 0.6 * Math.cos((u * Math.PI) / 2) ** 1.5 + 0.2 * u ** 8;
    for (let i = 0; i < n; i++) {
      const u0 = -1 + (2 * i) / n,
        u1 = u0 + 2 / n;
      const z0 = zc + u0 * 2.1,
        z1 = zc + u1 * 2.1;
      const y0 = prof(u0),
        y1 = prof(u1);
      const rx = -Math.atan2(y1 - y0, z1 - z0),
        len = Math.hypot(z1 - z0, y1 - y0) + 0.02;
      b.box(f.X(-0.85), (y0 + y1) / 2, (z0 + z1) / 2, 1.8, 0.12, len, 0x5f8a78, "paint", 0, 0, false, rx);
      b.box(f.X(-1.77), (y0 + y1) / 2 - 0.13, (z0 + z1) / 2, 0.06, 0.24, len, PLASTER, "paint", 0, 0, false, rx);
    }
    f.box(-0.3, 2.9, zc, 0.04, 0.04, 2.6, wood);
    f.sign(-0.3, 2.35, zc, 2.4, 1.05, (g, h) => {
      waves(g, h, 70, "#2c4a78", "#1e3050");
      g.clearRect(492, h * 0.08, 16, h);
      write(g, "ゆ", 500, h * 0.56, h * 0.6, "#f6f0e4");
    });
    f.box(-0.05, 1.4, zc, 0.03, 2.5, 2.6, 0xffd8a0, "lit");
    // Chimney with its name down the street side.
    const cx = f.X(7.5);
    b.box(cx, 11, 31.2, 1.1, 22, 1.1, 0xa49e94);
    for (const y of [16, 21.6]) b.box(cx, y, 31.2, 1.2, 0.3, 1.2, 0x5a5650);
    b.box(cx, 22.1, 31.2, 1.3, 0.2, 1.3, 0x3a3836);
    f.sign(7.5 - 0.56, 13.5, 31.2, 0.8, 5.2, (g, h) => {
      fill(g, "#f4f0e8", 0, 0, 1000, h);
      vertical(g, "川波湯", 500, 700, 1950, 780, "#a8281e", true);
    }, 96);
    bike(b, f.X(-1.2), 21.1, 0, 0x3a6a9a);
    bike(b, f.X(-1.2), 30.6, 0, 0xc8a040);
  }
}

export function edogawabashi(s: Square) {
  s.root.name = "arrival · Edogawabashi";
  const hang: Hang[] = [];
  y12Exit(s);
  y12Boundary(s);
  y12Island(s);
  y12West(s);
  y12East(s);
  y12Vista(s, hang);
  water(s);
  lanterns(s, hang);
  for (const side of [-1, 1])
    for (const z of [side < 0 ? 4.5 : 7.9, 28]) sakura(s, side * 15.6, z, 7, 2.6, side > 0 ? -Math.PI / 2 : Math.PI / 2, Math.round(z) + (side > 0 ? 4 : 0));
  const r = (i: number, v: number) => {
    const q = Math.sin(i * 12.9898 + v * 78.233) * 43758.5453;
    return q - Math.floor(q);
  };
  const petals = [0xfbe0e8, 0xf6c6d2, 0xfff4f6, 0xf2b3c6];
  drift(s, [
    { shape: 1, count: 220, at: (i) => [-32 + r(i, 1) * 64, 6.5, 31.5 + r(i, 2) * 7], fall: 6.5, wind: 0.6, wrap: 18, size: 0.06, speed: 0.75, colors: petals },
    { shape: 1, count: 80, at: (i) => [(i % 2 ? 1 : -1) * (13.6 + r(i, 3) * 2), 6.5, r(i, 4) * 32], fall: 6.5, wind: 0.15, wrap: 3, size: 0.06, speed: 0.7, colors: petals },
    { shape: 1, count: 60, at: (i) => [(r(i, 5) - 0.5) * 4.6, 4.4, 15.2 + r(i, 6) * 3.4], fall: 3.9, wind: 0.08, wrap: 1, size: 0.05, speed: 0.55, colors: petals },
    { shape: 1, count: 120, at: (i) => [-50 + r(i, 7) * 100, 9.5, 55 + r(i, 8) * 7], fall: 9, wind: 0.5, wrap: 30, size: 0.08, speed: 0.8, colors: petals },
  ]);
  s.walk([[-11.5, 5], [-5.2, 4.6], [-5.4, 26.5], [-11.8, 27.2]], s.low ? 2 : 4);
  s.walk([[5.4, 6], [11.6, 5.4], [11.3, 28], [5.2, 26.2]], s.low ? 2 : 3);
  s.walk([[-12, 7.6], [12, 7.6], [12.2, 30.2], [-12.2, 30.2]], s.low ? 1 : 3, 0, 1.1);
  s.walk([[-27, 33.55], [27, 33.55], [27, 33.85], [-27, 33.85]], s.low ? 2 : 4, 0, 1.0);
  s.walk([[-60, 60.6], [60, 60.6], [60, 61.6], [-60, 61.6]], s.low ? 2 : 5, 2.64, 1.15);
}
