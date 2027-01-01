// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
// Compressed LOOK street. The old corner café and its north-facing sign stay in look-junction.
import { neutral, rng, shopfront, text, tree, type Blocks, type Signs } from "../../../stations/shared/plateau-city/parts.ts";
import type { Drawing } from "../gteki/scene.ts";

type Three = Drawing["T"];
type Mesh = InstanceType<Three["Mesh"]>;

const east = Math.PI / 2, iron = 0x2c3235, brass = 0xc99d57, porcelain = 0xefe8d7, glow = 0xffebbe;
const timber = 0x714937, glass = 0x526474, berry = 0xa83456, teal = 0x24655f, stone = 0xa39483;
// South end of LOOK street: asphalt pavement to the Ome-kaido kerb (z 118.55),
// kerb stones, roadway with lane lines, far kerb and pavement to the far row of
// buildings at z 137.5. Colours are the on-screen values the art director asked
// for; joints and markings fade by pixel footprint so distance stays calm.
const SOUTH_GLSL = `
  float h1(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
  float n1(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h1(i),h1(i+vec2(1,0)),f.x),mix(h1(i+vec2(0,1)),h1(i+1.),f.x),f.y);}
  float ln(float x,float w){float d=abs(fract(x)-.5);float a=fwidth(x);return 1.-smoothstep(w*.5,w*.5+a,.5-d);}
  float lz(float z,float c,float w){float d=abs(z-c);return 1.-smoothstep(w*.5,w*.5+fwidth(z),d);}
  float sdRect(vec2 p, vec2 a, vec2 b){vec2 d=abs(p-(a+b)*.5)-(b-a)*.5;return max(d.x,d.y);}`;
const PAVE_SOUTH = (high: boolean) => `
  vec2 p=vGroundP.xz; vec3 sc;
  // Measured on-screen gains per tier (high desktop / low phone) toward the
  // south-corner targets: pavement 88,90,95, roadway 66,68,73, tactile 205,165,60.
  const vec3 KPAVE=${high ? "vec3(.75,.72,.73)" : "vec3(.92,.95,.95)"};
  const vec3 KROAD=${high ? "vec3(.56,.53,.55)" : "vec3(1.29,1.32,1.26)"};
  const vec3 KTACT=${high ? "vec3(1.23,.95,.78)" : "vec3(1.43,1.30,2.00)"};
  if(p.y<118.55){
    vec3 a=mix(vec3(.052,.064,.086),vec3(.066,.078,.100),n1(p*vec2(.5,.7)));
    a*=.94+.12*n1(p*vec2(1.3,.8));
    float sd1=sdRect(p,vec2(-28.9,106.),vec2(-25.1,109.2));
    // Patch base: the surrounding cool grey a touch lighter; thin soft seam.
    if(sd1<0.) a=mix(a,a*1.08,.85);
    a=mix(a,vec3(.020,.024,.030),(1.-smoothstep(.009,.011+fwidth(sd1),abs(sd1)))*.35);
    float sd2=sdRect(p,vec2(-21.6,112.2),vec2(-18.4,115.4));
    if(sd2<0.) a=mix(a,a*1.08,.85);
    a=mix(a,vec3(.020,.024,.030),(1.-smoothstep(.009,.011+fwidth(sd2),abs(sd2)))*.35);
    float sm=ln((p.x+60.)/7.5,.012);
    if(p.y<112.6||p.y>113.1) sm*=.25;
    a=mix(a,vec3(.022,.026,.032),sm*.7);
    float ty=abs(p.y-116.4)-.15;
    float ta=1.-smoothstep(.15,.15+fwidth(p.y)+.001,abs(p.y-116.4));
    if(ta>0.){
      float gb=step(.30,fract((p.y-116.25)/.075));
      vec3 t=vec3(.352,.258,.032)*(0.74+.26*gb)*KTACT;
      t*=.93+.14*n1(p*vec2(2.1,9.));
      t=mix(t,vec3(.11,.09,.03),ln((p.x+60.)/.3,.035)*.8);
      t=mix(t,vec3(.035,.035,.035),1.-smoothstep(0.,.022,abs(ty)));
      a=mix(a,t,ta);
    }
    float sg=min(sdRect(p,vec2(-28.87,118.14),vec2(-28.23,118.52)),sdRect(p,vec2(-24.07,118.14),vec2(-23.43,118.52)));
    if(sg<.01){
      float slot=ln(p.x/.085,.55);
      vec3 gr=mix(vec3(.020,.021,.024),vec3(.082,.083,.088),slot);
      gr=mix(gr,vec3(.10,.10,.105),smoothstep(-.03,-.008,sg));
      a=mix(a,gr,1.-smoothstep(0.,fwidth(sg)+.004,sg));
    }
    float m1=length(p-vec2(-24.3,114.2))-.33, m2=length(p-vec2(-29.,112.1))-.33;
    float mh=min(m1,m2);
    if(mh<.01){
      vec2 c=p-((m1<m2)?vec2(-24.3,114.2):vec2(-29.,112.1));
      float rr=length(c);
      vec3 m=mix(vec3(.036,.037,.041),vec3(.066,.067,.072),ln(rr/.07,.32));
      m=mix(m,vec3(.09,.09,.095),smoothstep(.275,.295,rr));
      a=mix(a,m,1.-smoothstep(0.,fwidth(mh)+.004,mh));
    }
    sc=a*KPAVE;
  }else if(p.y<118.85){
    float seg=(p.x+60.)/.9, far=smoothstep(.3,1.,fwidth(seg));
    vec3 k=mix(vec3(.285,.28,.268),vec3(.345,.338,.322),mix(h1(vec2(floor(seg),3.)),.5,far));
    k*=.93+.13*n1(p*vec2(2.2,1.4));
    sc=mix(k,vec3(.045,.045,.047),mix(ln(seg,.035),.02,far)*.85);
  }else if(p.y<132.65){
    vec3 r=mix(vec3(.032,.041,.057),vec3(.044,.054,.070),n1(p*vec2(.45,.9)));
    r*=.93+.14*n1(p*vec2(1.1,.7));
    float sr=sdRect(p,vec2(-27.5,121.4),vec2(-20.5,126.));
    if(sr<0.) r=mix(r,r*1.08,.85);
    r=mix(r,vec3(.013,.016,.021),(1.-smoothstep(.01,.012+fwidth(sr),abs(sr)))*.35);
    float wear=.62+.38*smoothstep(.2,.75,n1(p*vec2(1.7,.7)));
    // Low tier: wider and brighter lines, so they survive the thin phone band.
    const float LW=${high ? ".13" : ".23"};
    const float LG=${high ? "1." : "1.35"};
    float line=0.;
    line=max(line,lz(p.y,119.55,LW));
    line=max(line,lz(p.y,122.65,LW)*step(fract(p.x/8.+.18),.5));
    line=max(line,lz(p.y,125.75,LW+.02));
    line=max(line,lz(p.y,128.85,LW)*step(fract(p.x/8.+.18),.5));
    line=max(line,lz(p.y,132.,LW));
    r=mix(r,vec3(.33,.335,.32)*LG*(.82+.18*n1(p*vec2(1.1,2.3))),line*wear);
    sc=r*KROAD;
  }else if(p.y<132.95){
    float seg=(p.x+60.)/.9, far=smoothstep(.3,1.,fwidth(seg));
    vec3 k=mix(vec3(.255,.25,.24),vec3(.31,.303,.289),mix(h1(vec2(floor(seg),9.)),.5,far));
    k*=.92+.14*n1(p*vec2(2.2,1.4));
    sc=mix(k,vec3(.045,.045,.047),mix(ln(seg,.035),.02,far)*.85);
  }else{
    vec2 b=vec2((p.x+60.)/.3,(p.y-132.95)/.3); b.x+=.5*mod(floor(b.y),2.);
    float far=smoothstep(.35,1.15,max(fwidth(b.x),fwidth(b.y)));
    float j=mix(max(ln(b.x,.035),ln(b.y,.035)),.03,far);
    vec3 g=mix(vec3(.20,.198,.188),vec3(.255,.25,.236),mix(h1(floor(b)+5.1),.5,far));
    sc=mix(g,vec3(.055,.055,.055),j*.7);
    float tf=1.-smoothstep(.15,.15+fwidth(p.y)+.001,abs(p.y-133.8));
    if(tf>0.){
      float gb=step(.30,fract((p.y-133.65)/.075));
      vec3 t=vec3(.352,.258,.032)*(0.74+.26*gb)*KTACT;
      sc=mix(sc,t,tf);
    }
  }`;

type SouthFace = readonly [number, number, number, number, string, number, number, string, string, string, number, number, number, number, number];
export const SOUTH_ROW: readonly SouthFace[] = [
  // x0, x1, storeys, tone, finish, trim, awning, vertical name, sign ground, sign ink, sign on,
  // awning on (0 = bare fascia), fascia height, door offset from centre (× width), shutter down
  [-58.0, -52.6, 7, 0xd8c9ad, "paint", 0x4b4f55, 0xb0282f, "くぬぎ", "#f3ead2", "#3b2e22", 1, 1, 3.62, 0.24, 0],
  [-52.6, -46.8, 5, 0xc2b6a3, "wallTiles", 0x6b4a33, 0x2e6a48, "つばき", "#1f5a3a", "#fff6dc", 1, 1, 3.36, -0.27, 0],
  [-46.8, -41.2, 9, 0xd6cbb8, "paint", 0x3d4a55, 0x2e6a48, "わかな", "#b3362f", "#fff3d6", 1, 0, 3.96, 0.1, 0],
  [-41.2, -36.0, 6, 0xc7a88f, "wallTiles", 0x55585c, 0xb0282f, "ひばり", "#f0e4c6", "#2c3f52", 1, 1, 3.96, 0.3, 0],
  [-36.0, -29.4, 8, 0xcfc4b0, "paint", 0x5a5f63, 0x2e6a48, "やまね", "#f3ead2", "#3b2e22", 1, 1, 3.36, -0.22, 0],
  [-29.4, -23.6, 5, 0xe0cfae, "wallTiles", 0x7a3b2c, 0xb0282f, "こもれび", "#f6ecd4", "#5a2a1e", 1, 0, 3.62, 0.14, 1],
  [-23.6, -17.9, 9, 0xbfc3c4, "paint", 0x3d4a55, 0x2e6a48, "あおば", "#1f5a3a", "#fff6dc", 1, 1, 3.62, 0.31, 0],
  [-17.9, -12.2, 6, 0xbd8f74, "wallTiles", 0x4a3a2e, 0xb0282f, "すみれ", "#b3362f", "#fff3d6", 1, 1, 3.36, -0.3, 0],
  [-12.2, -6.4, 7, 0xd9cbb0, "paint", 0x6b4a33, 0x2e6a48, "ひだまり堂", "#f0e4c6", "#2c3f52", 1, 0, 3.96, 0.2, 1],
  [-6.4, 0.0, 5, 0xc9c0b4, "wallTiles", 0x55585c, 0xb0282f, "かざぐるま", "#f4f1e6", "#1f4a38", 0, 1, 3.62, -0.18, 0],
  [0.0, 4.0, 8, 0xd3c6ae, "wallTiles", 0x4a3a2e, 0x2e6a48, "しおかぜ", "#1f5a3a", "#fff6dc", 1, 0, 3.36, 0.25, 0],
];
export function lookSouth({ floor, wall, put, T, root, quality }: Pick<Drawing, "floor" | "wall" | "put" | "T" | "root" | "quality">, b: Blocks, signs: Signs) {
  const box = b.box.bind(b), rod = b.rod.bind(b), random = rng(2718), rnew = rng(2731);
  const canvas = typeof document !== "undefined", high = quality === "high";
  // The visible K4 stone courses already extend through z=73. Their floor ends at z=61.1.
  floor(-26, 0, 86.55, 5, 50.9);
  for (const s of [-1, 1]) put("planter", -26 + s * 2.055, 0, 61.35, east);
  // The street paving from the crossing to the arch (z 51.1..104.2) is drawn by
  // lookJunction. Its old brick, edge-line and grey-paver boxes drew 12 random
  // values per row (52 rows); keep those draws so the shopfront heights and the
  // lane tree below stay as they were.
  for (let k = 0; k < 52 * 12; k++) random();

  // The east side opens onto a short side lane between a confectioner and a bookseller.
  floor(-20.9, 0, 85.3, 5.2, 4.2);
  box(-20.9, -0.055, 85.3, 5.2, 0.11, 4.2, 0x756e66, "stone");
  for (const z of [83.38, 87.22]) box(-20.9, -0.009, z, 5.2, 0.02, 0.086, porcelain);
  for (const z of [83.13, 87.47]) {
    wall(-20.9, 1.5, z, 5.2, 3, 0.14);
    box(-20.9, 1.54, z, 5.2, 3.08, 0.14, 0xc0b39f, "wallTiles");
    box(-20.8, 1.56, z, 2.54, 1.36, 0.19, glass);
    for (const x of [-22.05, -21.22, -20.39, -19.56]) box(x, 1.56, z, 0.055, 1.36, 0.23, porcelain, "metal");
  }
  for (let i = -1; i <= 1; i++) put("planter", -18.62, 0, 85.3 + 1.24 * i, east);
  wall(-18.36, 0.58, 85.3, 0.12, 1.16, 4.2);
  tree(b, -17.52, 0, 85.3, random);
  box(-16, -0.12, 85.3, 4.6, 0.2, 4.2, stone, "paving");

  // Independently chosen shopfront seeds. The side walls close the cut ends of the lane.
  for (const [a, end, index, height, tone, trim] of [
    [70.1, 74.6, 12, 6.42, 0xe4c494, teal], [74.6, 79.65, 18, 7.11, 0xbb9c87, 0x9b483b],
    [79.65, 83.2, 1, 5.96, 0xe3dad1, timber], [87.4, 91.9, 0, 7.4, 0xd3ba98, 0x274866],
    [91.9, 96.6, 4, 6.34, 0x9c775b, iron], [96.6, 100.55, 16, 6.89, 0xf1dbbb, 0xa65034],
    [100.55, 104.2, 3, 7.58, 0xbca08b, teal],
  ] as const) {
    const z = (a + end) / 2, w = end - a;
    wall(-23.11, 1.53, z, 0.78, 3.06, w);
    if (canvas) shopfront(b, signs, { x: -22.88, y: 0, z, yaw: -east, w }, index);
    box(-20.59, height / 2, z, 4.58, height, w, tone, "wallTiles");
    box(-23.1, (height + 3.06) / 2, z, 0.44, height - 3.06, w, tone);
    box(-23.4, 3.19, z, 0.78, 0.24, w, trim);
    box(-23.64, 3.05, z, 0.095, 0.038, w - 0.26, glow, "lit");
    for (const s of [-1, 1]) {
      const u = z + s * w * 0.22;
      box(-23.36, 4.56, u, 0.087, 1.41, w * 0.36, iron, "metal");
      box(-23.41, 4.56, u, 0.036, 1.29, w * 0.36 - 0.12, index % 3 ? glass : 0xa09682);
      box(-23.442, 4.56, u, 0.032, 1.29, 0.041, porcelain, "metal");
    }
    if (height > 6.5) {
      box(-23.55, 3.88, z, 0.51, 0.092, w - 0.49, porcelain);
      for (let i = -6; i <= 6; i++) box(-23.78, 4.25, z + i * (w - 0.64) / 12, 0.034, 0.74, 0.034, iron, "metal");
      box(-23.78, 4.62, z, 0.05, 0.045, w - 0.56, iron, "metal");
    }
  }
  // At z=78 the PLATEAU wall lies only 24 cm behind the kerb. Use shallow
  // shop windows on this side and vary the lintels, awnings and upstairs windows.
  wall(-28.495, 1.6, 86.65, 0.28, 3.2, 35.1);
  for (const [a, end, name, tone, trim, closed] of [
    [69.1, 73.3, "くつ修理", 0xbaa991, timber, true], [73.3, 78.9, "布と糸", 0xd9c9ae, 0x344f6a, false],
    [78.9, 83.2, "写真室", 0xb8c0b7, iron, true], [83.2, 87.4, "花と鉢", 0xdfba8f, teal, false],
    [87.4, 93.2, "小さな古書店", 0xb19a84, 0x814335, false], [93.2, 99.1, "仕立て", 0xc8c3ad, timber, true],
    [99.1, 104.2, "うつわ", 0xdeceb3, 0x414559, false],
  ] as const) {
    const w = end - a, h = 5.62 + random() * 1.32;
    b.at(-28.62, 0, (a + end) / 2, east, () => {
      box(0, h / 2, 0, w, h, 0.094, tone, "wallTiles");
      box(0, 1.142, 0.059, w - 0.2, 2.284, 0.022, closed ? 0x918e82 : 0xe9d9b6, closed ? "metal" : "lit");
      for (const s of [-1, 1]) {
        box(s * (w / 2 - 0.082), 1.44, 0.132, 0.164, 2.88, 0.25, trim);
        box(s * w * 0.205, 4.28, 0.082, w * 0.35, 1.38, 0.083, glass);
        box(s * w * 0.205, 4.28, 0.129, 0.046, 1.38, 0.032, iron, "metal");
      }
      box(0, 3.54, 0.164, w * 0.83, 0.085, 0.193, trim);
      if (closed) {
        for (let j = 0; j < 17; j++) box(0, 0.09 + j * 0.13, 0.088, w - 0.32, 0.018, 0.042, 0xb6b2a4, "metal");
        box(0, 0.069, 0.121, w - 0.32, 0.118, 0.043, iron);
      } else {
        box(0, 0.294, 0.137, w - 0.31, 0.588, 0.181, trim);
        for (const y of [0.618, 1.153, 1.688]) {
          box(0, y, 0.153, w - 0.26, 0.044, 0.195, timber);
          for (let k = 0; k < 11; k++) {
            const x = (k - 5) * (w - 0.75) / 10, height = 0.132 + random() * 0.223;
            const color = [berry, porcelain, teal, brass, glass][(k + Math.floor(10 * y)) % 5]!;
            if (name === "花と鉢" || name === "うつわ") {
              rod(x, y + height * 0.31 + 0.023, 0.144, 0.086, height * 0.62, color, "paint");
              rod(x, y + height * 0.62 + 0.024, 0.144, 0.094, 0.024, color, "paint");
              if (name === "花と鉢") b.ball(x, y + height * 0.62 + 0.115, 0.15, 0.178, 0.233, 0.15, 0x54704c, "leaf");
            } else {
              box(x, y + 0.022 + height / 2, 0.147, 0.185, height, 0.119, color);
              box(x, y + 0.074, 0.211, 0.145, 0.021, 0.011, porcelain);
            }
          }
        }
        box(0, 1.397, 0.238, w - 0.32, 1.606, 0.016, 0xcedeef, "glass");
        for (const u of [-1, 0, 1]) box(u * w * 0.239, 1.403, 0.25, 0.041, 1.65, 0.039, iron, "metal");
      }
      box(0, 2.567, 0.139, w, 0.62, 0.194, trim);
      if (canvas) signs.add("look-west-" + name, w - 0.27, 0.515, 0, 2.547, 0.241, 0, 126, (g, W, H) => {
        g.fillStyle = "#" + trim.toString(16); g.fillRect(0, 0, W, H);
        text(g, name, W / 2, H * 0.51, H * 0.735, "#fff5db", "center", W * 0.8, 800);
      });
      if (!closed) {
        box(0, 3.056, 0.488, w - 0.027, 0.068, 0.915, trim, "paint", 0.38);
        box(0, 2.819, 0.909, w - 0.02, 0.168, 0.044, trim);
        box(0, 2.763, 0.94, w - 0.15, 0.025, 0.023, porcelain);
        box(0, 2.875, 0.501, w - 0.49, 0.045, 0.106, glow, "lit");
      }
    });
  }
  // LOOK's west edge, beside the shutter jamb. Reuse the street lamps' metal batch.
  const px = -28.13, pz = 79.08, cable = 0x191b20;
  wall(px, 1.21, pz, 0.32, 2.42, 0.32);
  rod(px, 3.83, pz, 0.15, 7.66, 0x908b80);
  rod(px, 0.18, pz, 0.164, 0.36, 0x635f59);
  rod(px, 1.36, pz, 0.155, 1.92, porcelain);
  rod(px, 1.13, pz, 0.157, 0.37, 0x306348);
  for (const y of [0.4, 2.32, 3.37, 4.45, 5.22, 5.5, 6.07, 6.81, 7.28])
    rod(px, y, pz, 0.163, 0.049, iron);
  box(px + 0.42, 6.07, pz, 0.95, 0.09, 0.29, iron, "metal");
  rod(px + 0.54, 6.47, pz, 0.268, 0.72, 0x747b7d);
  for (const y of [6.15, 6.79]) rod(px + 0.54, y, pz, 0.289, 0.052, iron);
  box(px + 0.61, 7.28, pz, 1.87, 0.083, 0.09, iron, "metal");

  // Sag each run between the pole and a façade, with thinner drops across LOOK.
  function span(x: number, y: number, endX: number, endY: number, endZ: number, sag: number, width: number) {
    const dx = endX - x, dz = endZ - pz, run = Math.hypot(dx, dz) / 8;
    let prev = y;
    for (let i = 1; i <= 8; i++) {
      const t = i / 8, mid = t - 1 / 16;
      const next = y + (endY - y) * t - 4 * sag * t * (1 - t);
      box(x + dx * mid, (prev + next) / 2, pz + dz * mid, width, width, Math.hypot(run, next - prev) + 0.01,
        cable, "metal", Math.atan2(prev - next, run), Math.atan2(dx, dz));
      prev = next;
    }
  }
  for (const offset of [0.23, 0.81, 1.39]) {
    rod(px + offset, 7.43, pz, 0.069, 0.24, porcelain);
    for (const z of [69.8, 101.7]) span(px + offset, 7.54, -28.61, 5.44, z, 0.55, 0.034);
  }
  for (const y of [5.22, 5.5]) {
    for (const z of [70.6, 98.6]) span(px + 0.14, y, -28.61, y - 0.3, z, 0.42, 0.055);
    span(px + 0.14, y, -23.2, 4.91, y === 5.22 ? 72.6 : 89.5, 0.57, 0.037);
  }

  // Offset pairs of square lanterns and hanging cloth carry the rhythm of the street.
  for (const [s, z] of [[-1, 71.7], [1, 79.5], [-1, 86.6], [1, 94.5]] as const) {
    const x = -26 + s * 2.112;
    wall(x, 1.21, z, 0.27, 2.42, 0.27);
    box(x, 2.54, z, 0.144, 5.08, 0.144, iron, "metal");
    box(x, 0.38, z, 0.25, 0.76, 0.25, iron, "metal");
    for (const y of [0.745, 2.24, 3.38]) box(x, y, z, 0.18, 0.058, 0.18, brass, "metal");
    for (const [offset, y] of [[0.289, 4.635], [0.632, 3.943]] as const) {
      const u = x - s * offset;
      box(x - s * offset / 2, y + 0.399, z, offset + 0.068, 0.077, 0.065, iron, "metal");
      box(u, y + 0.317, z, 0.042, 0.16, 0.042, iron, "metal");
      box(u, y, z, 0.294, 0.455, 0.28, glow, "lit");
      for (const a of [-1, 1]) {
        box(u, y + a * 0.246, z, 0.348, 0.055, 0.33, iron, "metal");
        for (const c of [-1, 1]) box(u + a * 0.142, y, z + c * 0.14, 0.025, 0.452, 0.026, iron, "metal");
      }
    }
    box(x - s * 0.363, 3.307, z, 0.777, 0.041, 0.046, brass, "metal");
    box(x - s * 0.412, 2.816, z, 0.55, 0.965, 0.023, berry);
    if (canvas) for (const d of [-1, 1]) {
      signs.add("look-pennant", 0.534, 0.946, x - s * 0.412, 2.816, z + d * 0.014, d < 0 ? Math.PI : 0, 138, (g, W, H) => {
        g.fillStyle = "#a83456"; g.fillRect(0, 0, W, H);
        g.fillStyle = "#f1cc9e"; g.fillRect(W * 0.1, H * 0.084, W * 0.8, H * 0.023);
        text(g, "LOOK", W / 2, H * 0.286, H * 0.202, "#fff9e7", "center", W * 0.89, 800);
        for (const [i, c] of [..."高円寺"].entries()) text(g, c, W / 2, H * (0.484 + i * 0.18), H * 0.158, "#fff9e7", "center");
      });
    }
  }

  // A see-through frame: the sunlit pavement beyond stays visible at cat height.
  for (const s of [-1, 1]) {
    const x = -26 + s * 2.117;
    box(x, 2.568, 102.58, 0.265, 5.136, 0.318, iron, "metal");
    box(x, 0.269, 102.58, 0.399, 0.538, 0.427, stone, "stone");
    wall(x, 2.56, 102.58, 0.4, 5.12, 0.43);
    for (const y of [0.592, 1.845, 3.526, 4.931]) box(x, y, 102.58, 0.29, 0.055, 0.354, brass, "metal");
    for (const d of [-1, 1]) box(x, 2.678, 102.58 + d * 0.162, 0.168, 1.343, 0.021, glow, "lit");
    box(-26, 4.412 + s * 0.554, 102.58, 4.493, 0.09, 0.28, iron, "metal");
    for (let i = 1; i <= 3; i++) box(-26 + s * (1.28 + i * 0.174), 4.412, 102.58, 0.022, 1.055, 0.055, brass, "metal");
  }
  for (let i = -1; i <= 1; i++) box(-26, 4.412 + i * 0.257, 102.58, 4.194, 0.023, 0.043, brass, "metal");
  box(-26, 4.412, 102.58, 2.832, 1.025, 0.17, iron, "metal");
  if (canvas) for (const d of [-1, 1]) {
    signs.add("look-arch", 2.68, 0.91, -26, 4.412, 102.58 + d * 0.091, d < 0 ? Math.PI : 0, 185, (g, w, h) => {
      g.fillStyle = "#253034"; g.fillRect(0, 0, w, h);
      text(g, "高円寺ルック商店街", w / 2, h * 0.222, h * 0.263, "#ffe5a8", "center", w * 0.96, 800);
      text(g, "L O O K", w / 2, h * 0.664, h * 0.61, "#fff8de", "center", w * 0.95, 800);
    });
  }

  // Repeat the direction below the arch sightline, on both approaches.
  for (const [x, z] of [[-27.939, 74.34], [-24.061, 100.1]] as const) {
    wall(x, 0.864, z, 1.008, 1.728, 0.205);
    for (const dx of [-0.375, 0.375]) box(x + dx, 0.773, z, 0.064, 1.546, 0.09, iron, "metal");
    box(x, 1.327, z, 1.008, 0.767, 0.205, iron);
    if (canvas) for (const d of [-1, 1]) {
      const metro = d < 0;
      signs.add("look-guide-" + d, 0.951, 0.706, x, 1.327, z + d * 0.108, metro ? Math.PI : 0, 273, (g, W, H) => {
        g.fillStyle = "#fff8e1"; g.fillRect(0, 0, W, H);
        g.fillStyle = metro ? "#b22d41" : "#296048"; g.fillRect(0, 0, W, H * 0.329);
        text(g, metro ? "丸ノ内線 ↑" : "JR ↑", W / 2, H * 0.168, H * 0.234, "#ffffff", "center", W * 0.925, 800);
        text(g, metro ? "新高円寺駅" : "高円寺駅", W / 2, H * 0.532, H * 0.278, "#282224", "center", W * 0.937, 800);
        text(g, metro ? "2番出入口" : "パル商店街", W / 2, H * 0.827, H * 0.192, "#393632", "center", W * 0.924, 700);
      });
    }
  }

  // End of the shops. Leave a 2.70 m mouth opposite Exit 2. The side railings,
  // both side colliders and the middle piece remain when the connecting world
  // is ready; the city pavement runs on south under them to the Ome-kaido kerb.
  for (const s of [-1, 1]) {
    const x = -26 + 2.414 * s;
    wall(x, 0.56, 108.1, 0.172, 1.12, 7.8);
    for (let i = 0; i < 3; i++) put("rail", x, 0, 112 - i * 2.6, 0, 1, 2.6 / 3);
    // Ordinary tubular rail where the planters stood; the collider is unchanged.
    put("rail", -26 + s * 1.95 - 0.6, 0, 111.695, -east, 1, 0.4);
    wall(-26 + s * 1.95, 0.317, 111.695, 1.2, 0.634, 0.61);
  }
  put("light", -28.035, 0, 105.07, east);
  put("light", -23.965, 0, 105.07, -east);
  // The two corner fronts on the mouth walls nearest the fence. They stand just
  // outside the side railings, at most 0.50 m deep, so the walkway and every
  // collider (but the new lamp pole, outside the walkway) stay as they were.
  {
    const w = 6.0, zc = 107.8, h = 4.3, trim = 0x5b3a2e, awn = 0xb0483a;
    b.at(-23.48, 0, zc, -east, () => {
      box(0, h / 2, -0.2, w, h, 0.4, 0xd6c7ad, "wallTiles");
      box(0, h + 0.05, -0.2, w + 0.06, 0.1, 0.46, 0x8a867c);
      box(0, 1.45, 0.04, w - 0.44, 2.9, 0.08, 0x1d1f21);
      // Half-closed shutter: lit glazing below, slats down to the rail.
      box(-0.6, 0.72, 0.09, 3.6, 1.3, 0.05, 0xe9d6a8, "lit");
      if (canvas) {
        signs.add("koharu-shelves", 3.6, 1.3, -0.6, 0.72, 0.118, 0, 200, (g, W, H) => {
          g.scale(W / 720, H / 260);
          const light = g.createLinearGradient(0, 0, 0, 130);
          light.addColorStop(0, "#59311f"); light.addColorStop(1, "#ffda87");
          for (let row = 0; row < 2; row++) {
            g.fillStyle = light; g.fillRect(0, 0, 720, 130);
            g.fillStyle = "#542e21"; g.fillRect(0, 114, 720, 16);
            g.fillStyle = "#bf7642"; g.fillRect(0, 114, 720, 4);
            for (let i = 0; i < 18; i++) {
              const group = Math.floor(i / 3) + row, h = [92, 76, 101, 85][group % 4]!;
              g.save(); g.translate(20 + i * 40, 114);
              g.fillStyle = ["#295044", "#a3401e", "#553122", "#647030"][group % 4]!;
              g.beginPath(); g.roundRect(-15, 24 - h, 30, h - 24, [12, 12, 3, 3]); g.fill();
              g.fillRect(-6, -h, 12, 28);
              g.fillStyle = group % 2 ? "#ffe399" : "#fff4da";
              g.fillRect(-8, -h, 16, 6); g.fillRect(-15, -44, 30, 32);
              g.fillStyle = group % 2 ? "#457335" : "#ce4420";
              g.beginPath(); g.arc(0, -29, 10, 0, Math.PI * 2); g.fill();
              g.fillStyle = "#ffffff55"; g.fillRect(-11, 30 - h, 3, h - 36);
              g.restore();
            }
            g.translate(0, 130);
          }
          g.translate(0, -260);
          for (const x of [200, 465]) {
            g.save(); g.translate(x, 116); g.rotate(x === 200 ? -0.065 : 0.045);
            g.fillStyle = "#fff2ba"; g.fillRect(-60, -24, 120, 48);
            g.fillStyle = "#ae3023"; g.font = 'bold italic 36px "HanziPen SC", cursive';
            g.textAlign = "center"; g.fillText(x === 200 ? "¥180" : "¥250", 0, 12);
            g.restore();
          }
        });
        signs.add("koharu-board", 1.05, 0.39, 0, 1.75, 0.14, 0, 300, (g, W, H) => {
          g.fillStyle = "#963a25"; g.fillRect(0, 0, W, H);
          text(g, "こはる商店", W / 2, H * 0.36, H * 0.54, "#fff6dc", "center", W * 0.94);
          text(g, "地 サ イ ダ ー", W / 2, H * 0.8, H * 0.29, "#ffe597", "center");
        });
      }
      box(-0.6, 0.72, 0.115, 0.05, 1.3, 0.04, iron, "metal");
      for (let j = 0; j < 10; j++) box(-0.6, 1.56 + j * 0.125, 0.09, 3.64, 0.018, 0.042, 0xc9c4b6, "metal");
      box(-0.6, 1.51, 0.095, 3.8, 0.1, 0.045, iron);
      for (const [jx, jw] of [[-2.5, 0.16], [1.35, 0.26], [2.65, 0.24]] as const) box(jx, 1.45, 0.07, jw, 2.9, 0.14, trim);
      box(2.05, 1.1, 0.09, 0.96, 2.16, 0.05, 0x1f2224);
      box(2.05, 1.5, 0.118, 0.6, 1.0, 0.03, glass);
      box(1.68, 1.1, 0.125, 0.04, 0.22, 0.03, brass, "metal");
      box(0, 3.48, 0.1, w - 0.2, 0.62, 0.2, trim);
      if (canvas) signs.add("look-mouth-east", w - 0.5, 0.52, 0, 3.48, 0.202, 0, 126, (g, W, H) => {
        g.fillStyle = "#f0e4c6"; g.fillRect(0, 0, W, H);
        g.strokeStyle = "#5b3a2e"; g.lineWidth = Math.max(2, W * 0.006); g.strokeRect(W * 0.012, H * 0.08, W * 0.976, H * 0.84);
        text(g, "こはる商店", W / 2, H * 0.52, H * 0.58, "#5b3a2e", "center", W * 0.9, 800);
      });
      box(0.25, 2.86, 0.27, 5.1, 0.06, 0.46, awn, "paint", 0.35);
      box(0.25, 2.74, 0.48, 5.1, 0.2, 0.03, awn);
      box(0.25, 2.80, 0.29, 4.5, 0.04, 0.08, glow, "lit");
    });
  }
  {
    const w = 6.0, zc = 107.8, h = 4.3, trim = 0x274866, blue = 0x2f6fa8;
    b.at(-28.55, 0, zc, east, () => {
      box(0, h / 2, -0.2, w, h, 0.4, 0xd8c8ab, "wallTiles");
      box(0, h + 0.05, -0.2, w + 0.06, 0.1, 0.46, 0x8a867c);
      for (const s of [-1, 1]) box(s * (w / 2 - 0.14), 1.5, 0.05, 0.28, 3.0, 0.1, trim);
      // Door and a small lit window under the blue awning.
      box(-1.7, 1.12, 0.055, 1.16, 2.28, 0.07, 0x2c2b29);
      box(-1.7, 1.08, 0.09, 0.92, 2.16, 0.05, timber);
      box(-1.7, 1.52, 0.118, 0.6, 0.9, 0.03, glass);
      box(-1.18, 1.05, 0.125, 0.05, 0.24, 0.03, brass, "metal");
      box(0.9, 1.75, 0.06, 1.8, 1.3, 0.07, 0x2c2b29);
      box(0.9, 1.75, 0.1, 1.6, 1.1, 0.05, 0xffe6b5, "lit");
      if (canvas) {
        signs.add("tsukikage-counter", 1.6, 1.1, 0.9, 1.75, 0.13, 0, 200, (g, W, H) => {
          g.scale(W / 320, H / 220);
          const light = g.createLinearGradient(0, 0, 0, 220);
          light.addColorStop(0, "#613a2b"); light.addColorStop(0.72, "#ffcb79"); light.addColorStop(1, "#9b552f");
          g.fillStyle = light; g.fillRect(0, 0, 320, 220);
          for (const x of [79, 241]) {
            g.fillStyle = "#332827"; g.fillRect(x - 2, 0, 4, 36);
            g.beginPath(); g.arc(x, 66, 36, Math.PI, 2 * Math.PI); g.fill();
            g.fillStyle = "#fff2b8"; g.beginPath(); g.ellipse(x, 66, 35, 7, 0, 0, Math.PI * 2); g.fill();
            g.fillStyle = "#573224"; g.beginPath(); g.ellipse(x, 187, 63, 9, 0, 0, Math.PI * 2); g.fill();
            text(g, "☕︎", x, 145, 112, "#442d25", "center", 130);
          }
          g.fillStyle = "#532c21"; g.fillRect(0, 199, 320, 21);
        });
        signs.add("tsukikage-board", 0.84, 0.41, -0.14, 1.97, 0.14, 0, 320, (g, W, H) => {
          g.fillStyle = "#183650"; g.fillRect(0, 0, W, H);
          text(g, "喫　茶", W / 2, H * 0.23, H * 0.29, "#ffd681", "center");
          text(g, "つきかげ", W / 2, H * 0.66, H * 0.49, "#fff3d4", "center", W * 0.93);
        });
        for (const [i, item] of ["珈琲", "トースト"].entries()) {
          signs.add("tsukikage-" + item, 0.43, 0.59, -0.795 + i * 0.49, 1.4, 0.008, 0, 240, (g, W, H) => {
            g.fillStyle = i ? "#b74b2f" : "#fff0ca"; g.fillRect(0, 0, W, H);
            const ink = i ? "#fff3cb" : "#63321f";
            text(g, item, W / 2, H * 0.2, H * 0.22, ink, "center", W * 0.9);
            text(g, i ? "厚切り" : "深煎り", W / 2, H * 0.48, H * 0.16, ink, "center");
            text(g, i ? "¥350" : "¥450", W / 2, H * 0.78, H * 0.22, ink, "center");
          });
        }
      }
      box(0.9, 1.75, 0.128, 0.05, 1.1, 0.05, iron, "metal");
      box(0.9, 1.06, 0.11, 1.9, 0.07, 0.14, trim);
      box(0, 3.48, 0.1, w - 0.2, 0.62, 0.2, trim);
      if (canvas) signs.add("look-mouth-west", w - 0.5, 0.52, 0, 3.48, 0.202, 0, 126, (g, W, H) => {
        g.fillStyle = "#274866"; g.fillRect(0, 0, W, H);
        g.strokeStyle = "#f3ead2"; g.lineWidth = Math.max(2, W * 0.006); g.strokeRect(W * 0.012, H * 0.08, W * 0.976, H * 0.84);
        text(g, "つきかげ", W / 2, H * 0.52, H * 0.58, "#f3ead2", "center", W * 0.9, 800);
      });
      // Local x runs toward -Z here, so the awning stops at z 105.6, clear of the lamp.
      box(-0.3, 2.86, 0.27, 5.0, 0.06, 0.46, blue, "paint", 0.35);
      box(-0.3, 2.74, 0.48, 5.0, 0.2, 0.03, blue);
      box(-0.3, 2.80, 0.29, 4.4, 0.04, 0.08, glow, "lit");
    });
  }
  // Temporary central rail only. Remove at handover to the M03 world change.
  put("rail", -27.35, 0, 112, -east, 1, 0.9);
  // The notice hangs on that rail and goes away with it.
  box(-26, 0.8, 111.934, 0.92, 0.68, 0.02, iron, "metal");
  if (canvas) signs.add("look-notice", 0.9, 0.66, -26, 0.8, 111.922, Math.PI, 420, (g, W, H) => {
    g.fillStyle = "#fff8e1"; g.fillRect(0, 0, W, H);
    text(g, "この先は", W / 2, H * 0.21, H * 0.27, "#282224", "center", W * 0.92, 800);
    text(g, "準備中です", W / 2, H * 0.52, H * 0.27, "#282224", "center", W * 0.92, 800);
    text(g, "Not open yet", W / 2, H * 0.83, H * 0.19, "#b22d41", "center", W * 0.92, 700);
  });

  // One plane carries the whole south corner at today's ground height (y 0),
  // flush with the red brick at z 104.2 and running on under the far row.
  // It reaches past the east-view corner (x 10) to the backplate building at
  // x 36.4 and past the west buildings (x -60.7/-63.4/-64.6), and south to
  // z 150 behind the far row, so the road, kerbs and pavements end at a wall,
  // not in open air.
  {
    const x0 = -70, x1 = 40, z0 = 104.2, z1 = 150;
    const geo = new T.PlaneGeometry(x1 - x0, z1 - z0);
    geo.rotateX(-Math.PI / 2);
    const mat = new T.MeshStandardMaterial({ roughness: 1 });
    mat.onBeforeCompile = (shader) => {
      shader.vertexShader = "varying vec3 vGroundP;\n" + shader.vertexShader.replace("#include <project_vertex>",
        "#include <project_vertex>\n vGroundP=(modelMatrix*vec4(transformed,1.)).xyz;");
      shader.fragmentShader = "varying vec3 vGroundP;\n" + SOUTH_GLSL + "\n" + shader.fragmentShader.replace("#include <color_fragment>",
        `#include <color_fragment>\n${PAVE_SOUTH(high)}\n diffuseColor.rgb=sc;`);
    };
    mat.customProgramCacheKey = () => "koenji-pave-south";
    neutral(mat);
    const mesh = new T.Mesh(geo, mat);
    mesh.name = "paving south corner";
    mesh.position.set((x0 + x1) / 2, 0, (z0 + z1) / 2);
    mesh.receiveShadow = true;
    mesh.userData.gteki_shadow = "none";
    root.add(mesh);
  }
  // Kerb guard rail of its own, in short runs with wide gaps so the road shows through.
  for (const x of [-37.35, -31.35, -21.35, -15.35]) put("rail", x, 0, 118.25, -east);
  // Bare winter street trees at the kerb, clear of the mouth and the road view.
  const bark = 0x3b2f27;
  for (const x of [-28.6, -23.4, -16.5]) {
    const z = 117.2, h = 2.9 + rnew() * 0.5;
    box(x, 0.004, z, 1.0, 0.008, 1.0, 0x2e2f33, "metal");
    rod(x, h / 2, z, 0.105, h, bark, "paint");
    for (let i = 0; i < 7; i++) {
      const a = i * 2.399 + rnew() * 0.6, t = 0.5 + rnew() * 0.55, len = 0.7 + rnew() * 0.75;
      const ux = Math.sin(t) * Math.cos(a), uy = Math.cos(t), uz = Math.sin(t) * Math.sin(a);
      const y0 = h - 0.12 - rnew() * 0.45;
      rod(x + ux * len / 2, y0 + uy * len / 2, z + uz * len / 2, 0.032 + 0.012 * rnew(), len, bark, "paint", Math.atan2(uz, uy), -Math.asin(ux));
    }
  }
  // Far side of the road: eleven different fronts, 5 to 9 storeys, shops at
  // street level. Awnings are missing on four fronts, the fascias sit at three
  // heights, doors are in different places, two shutters are down, and the
  // vertical signs carry invented names only.
  {
    const F = 137.5, deep = 12;
    for (const [i, [x0, x1, storeys, tone, finish, trim, awn, name, sBg, sInk, onSign, awnOn, bandY, door, shutter]] of SOUTH_ROW.entries()) {
      const w = x1 - x0, cx = (x0 + x1) / 2, h = 3.7 + (storeys - 1) * 3.05;
      box(cx, h / 2, F + deep / 2, w - 0.08, h, deep, tone, finish as "paint" | "wallTiles");
      box(cx, h + 0.06, F + deep / 2 + 0.1, w - 0.12, 0.12, deep - 0.6, 0x8a867c);
      box(cx, h + 0.32, F - 0.06, w, 0.64, 0.5, trim);
      if (i % 2) box(cx + (i % 4 < 2 ? -1 : 1) * w * 0.2, h + 1.25, F + 4.6, 2.2, 1.8, 2.6, 0xbdb6a8);
      // Street-level shop: recessed dark frame up to the fascia, lit interior or
      // a closed shutter, door, mullions, plinth; fascia, awning and door place
      // differ by front.
      const frameH = bandY - 0.45;
      box(cx, 0.2 + frameH / 2, F - 0.05, w - 0.5, frameH, 0.2, 0x2c2b29);
      if (shutter) {
        box(cx, 1.62, F - 0.16, w - 0.9, 2.15, 0.06, 0x8f8c82, "metal");
        for (let j = 0; j < 17; j++) box(cx, 0.6 + j * 0.125, F - 0.2, w - 0.95, 0.018, 0.042, 0xc9c4b6, "metal");
        box(cx, 0.56, F - 0.19, w - 0.95, 0.1, 0.05, 0x2c2b29, "metal");
      } else {
        box(cx, 1.62, F - 0.16, w - 0.9, 2.15, 0.06, i % 3 === 1 ? 0xd9e4e6 : 0xffdfa2, "lit");
        box(cx + w * door, 1.15, F - 0.175, 0.95, 2.3, 0.06, 0x1f2224);
        for (const u of [-0.2, 0.02]) box(cx + u * (w - 1), 1.62, F - 0.17, 0.07, 2.15, 0.09, 0x2c2b29, "metal");
      }
      box(cx, 0.22, F - 0.14, w - 0.5, 0.44, 0.28, 0x55524d, "stone");
      box(cx, bandY, F - 0.06, w - 0.4, 0.55, 0.18, trim);
      if (awnOn) {
        box(cx, bandY - 0.64, F - 0.62, w - 0.9, 0.09, 1.12, awn, "paint", -0.3);
        box(cx, bandY - 0.82, F - 1.16, w - 0.9, 0.30, 0.05, awn);
      }
      // Upper storeys: regular windows, a few lit, balconies on every other
      // floor of the even fronts.
      const n = Math.max(2, Math.round((w - 1.6) / 1.8)), sp = (w - 1.6) / n;
      for (let f = 0; f < storeys - 1; f++) {
        const y = 3.7 + f * 3.05 + 1.5;
        for (let k = 0; k < n; k++) {
          const wx = cx - (w - 1.6) / 2 + (k + 0.5) * sp;
          if (rnew() < 0.12) box(wx, y, F - 0.05, 1.06, 1.5, 0.12, 0xffe2a6, "lit");
          else box(wx, y, F - 0.05, 1.06, 1.5, 0.12, 0x5d6d75, "glass");
          box(wx, y - 0.82, F - 0.09, 1.25, 0.08, 0.16, 0xd9d2c4);
        }
        if (i % 2 === 0 && f % 2 === 1) {
          box(cx, y - 0.85, F - 0.38, w - 1.1, 0.12, 0.72, 0xcdc6b6);
          box(cx, y - 0.35, F - 0.72, w - 1.1, 0.86, 0.06, 0x747c80, "metal");
        }
      }
      if (onSign && canvas) {
        const vx = cx + (i % 2 ? -1 : 1) * w * 0.3;
        box(vx, 6.4, F - 0.13, 0.68, 2.8, 0.16, 0x2b2e31, "metal");
        signs.add("south-sign-" + name, 0.58, 2.66, vx, 6.4, F - 0.215, Math.PI, 300, (g, W, H) => {
          g.fillStyle = sBg; g.fillRect(0, 0, W, H);
          g.strokeStyle = sInk; g.lineWidth = Math.max(2, W * 0.03); g.strokeRect(W * 0.05, H * 0.015, W * 0.9, H * 0.97);
          const chars = [...name], step = (H * 0.86) / chars.length;
          for (const [c, ch] of chars.entries()) text(g, ch, W / 2, H * 0.07 + step * (c + 0.5), Math.min(W * 0.74, step * 0.86), sInk, "center", W * 0.86, 800);
        });
      }
    }
  }
  buildLookShade(T, root, b);
}

// The sun in pilots/koenji/gteki/scene.ts stands at (-6, 14, 10): light comes from
// the south-west, so a point at height h casts to (+6/14 h east, -10/14 h north).
const SHADE_X = 6 / 14, SHADE_Z = -10 / 14;
// Strongest single shade on the street (the west shop roofs). Every caster is at
// most this dark, and where casters overlap the ground takes the strongest shade
// covering it, never the product of several.
const SHADE = 0.34, SHADE_SIGN = 0.30, SHADE_FRONT = 1 - SHADE;
// Ground that may carry shade: LOOK street, the side lane and its tree strip, the
// walkway past the arch, and the open south pavement and road short of the far row.
const SHADE_GROUND: readonly [number, number, number, number][] = [
  [-28.5, -23.5, 51.1, 104.2],
  [-23.5, -13.7, 83.2, 87.4],
  [-28.4, -23.6, 104.2, 111.95],
  [-40, 20, 111.95, 137.45],
];
// Slice the baked ground shade into vertical slabs of this tolerance (metres) and
// emit the exact covered bands between polygons inside each slab.
const SHADE_EPS = 1e-5;
type ShadePoint = { x: number; z: number; a: number };
type ShadePiece = { poly: ShadePoint[]; c0: number; c1: number; x0: number; x1: number; z0: number; z1: number };
type ShadeLine = { za: number; zb: number; piece: number };
function shadeArea(poly: ShadePoint[]): number {
  let s = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]!, b = poly[(i + 1) % poly.length]!;
    s += a.x * b.z - b.x * a.z;
  }
  return s / 2;
}
/** Clip a convex shade polygon to one axis-aligned ground rect. */
function clipShadeRect(poly: ShadePoint[], rx0: number, rx1: number, rz0: number, rz1: number): ShadePoint[] {
  const cut = (pts: ShadePoint[], inside: (q: ShadePoint) => boolean, t: (a: ShadePoint, b: ShadePoint) => number) => {
    const out: ShadePoint[] = [];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i]!, b = pts[(i + 1) % pts.length]!;
      const ia = inside(a), ib = inside(b);
      if (ia) out.push(a);
      if (ia !== ib) {
        const f = t(a, b);
        out.push({ x: a.x + (b.x - a.x) * f, z: a.z + (b.z - a.z) * f, a: a.a + (b.a - a.a) * f });
      }
    }
    return out;
  };
  let p = poly;
  if (p.length) p = cut(p, q => q.x >= rx0, (a, b) => (rx0 - a.x) / (b.x - a.x));
  if (p.length) p = cut(p, q => q.x <= rx1, (a, b) => (rx1 - a.x) / (b.x - a.x));
  if (p.length) p = cut(p, q => q.z >= rz0, (a, b) => (rz0 - a.z) / (b.z - a.z));
  if (p.length) p = cut(p, q => q.z <= rz1, (a, b) => (rz1 - a.z) / (b.z - a.z));
  return p;
}
/** Every caster's alpha varies along x only, so it is the affine line c0 + c1 * x. */
function shadeAffine(poly: ShadePoint[]): [number, number] {
  let lo = poly[0]!, hi = poly[0]!;
  for (const q of poly) { if (q.x < lo.x) lo = q; if (q.x > hi.x) hi = q; }
  const c1 = Math.abs(hi.x - lo.x) < 1e-9 ? 0 : (hi.a - lo.a) / (hi.x - lo.x);
  return [lo.a - c1 * lo.x, c1];
}
/** Vertical cross-section of a convex piece at x, as its z interval. */
function shadeZAt(poly: ShadePoint[], x: number): [number, number] | null {
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]!, b = poly[(i + 1) % poly.length]!;
    if (Math.abs(a.x - b.x) < 1e-12) {
      if (Math.abs(a.x - x) < 1e-9) { lo = Math.min(lo, a.z, b.z); hi = Math.max(hi, a.z, b.z); }
      continue;
    }
    if ((a.x - x) * (b.x - x) <= 1e-12) {
      const t = (x - a.x) / (b.x - a.x);
      if (t >= -1e-9 && t <= 1 + 1e-9) {
        const z = a.z + (b.z - a.z) * t;
        if (z < lo) lo = z;
        if (z > hi) hi = z;
      }
    }
  }
  return lo <= hi ? [lo, hi] : null;
}
/** X of the crossing between two segments, or null when they do not cross. */
function shadeSegX(a: ShadePoint, b: ShadePoint, c: ShadePoint, d: ShadePoint): number | null {
  const den = (a.x - b.x) * (c.z - d.z) - (a.z - b.z) * (c.x - d.x);
  if (Math.abs(den) < 1e-12) return null;
  const px = ((a.x * b.z - a.z * b.x) * (c.x - d.x) - (a.x - b.x) * (c.x * d.z - c.z * d.x)) / den;
  const pz = ((a.x * b.z - a.z * b.x) * (c.z - d.z) - (a.z - b.z) * (c.x * d.z - c.z * d.x)) / den;
  if (px < Math.min(a.x, b.x) - 1e-9 || px > Math.max(a.x, b.x) + 1e-9 ||
      px < Math.min(c.x, d.x) - 1e-9 || px > Math.max(c.x, d.x) + 1e-9) return null;
  if (pz < Math.min(a.z, b.z) - 1e-9 || pz > Math.max(a.z, b.z) + 1e-9 ||
      pz < Math.min(c.z, d.z) - 1e-9 || pz > Math.max(c.z, d.z) + 1e-9) return null;
  return px;
}
/**
 * Fixed shade baked once as one vertex-coloured overlay on the ground: the west
 * shop roofs cast east and north along the sun vector, overhangs and signs shade
 * the ground beneath them, wall feet and counters get contact shade, and the real
 * trees cast from their own leaves and branches. Overlapping casters take the
 * strongest shade (max), so one sun never doubles. The same shade also darkens the
 * unlit fronts standing in it on the west side; lit strips and sign faces keep
 * their own light. Same result on both tiers.
 */
function buildLookShade(T: Three, root: InstanceType<Three["Object3D"]>, b: Blocks) {
  const polys: ShadePoint[][] = [];
  const add = (poly: ShadePoint[]) => polys.push(poly);
  const rect = (x0: number, x1: number, z0: number, z1: number, a0: number, a1: number) =>
    add([{ x: x0, z: z0, a: a0 }, { x: x1, z: z0, a: a1 }, { x: x1, z: z1, a: a1 }, { x: x0, z: z1, a: a0 }]);
  const v = new T.Vector3();
  const bounds = (m: InstanceType<Three["Matrix4"]>) => {
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const x of [-0.5, 0.5]) for (const y of [-0.5, 0.5]) for (const z of [-0.5, 0.5]) {
      v.set(x, y, z).applyMatrix4(m);
      x0 = Math.min(x0, v.x); x1 = Math.max(x1, v.x);
      y0 = Math.min(y0, v.y); y1 = Math.max(y1, v.y);
      z0 = Math.min(z0, v.z); z1 = Math.max(z1, v.z);
    }
    return { x0, x1, y0, y1, z0, z1 };
  };
  const placed = b.placed();
  for (const p of placed) {
    const r = bounds(p.m);
    // West fronts stand in the shade their own roofs cast over the street: darken
    // every unlit piece standing there, pots and plants included; lit strips keep
    // their light.
    if (p.finish !== "lit" && r.x0 > -29.5 && r.x1 < -27.6 && r.z0 >= 51.1 && r.z1 <= 111.95) p.c.multiplyScalar(SHADE_FRONT);
    if (p.shape !== "box") continue;
    if ((p.finish === "wallTiles" || p.finish === "paint") && r.z0 >= 51.1 && r.z1 <= 111 && r.y1 >= 4 && r.y1 <= 10 && r.y1 - r.y0 >= 2 && r.z1 - r.z0 >= 0.8) {
      // West shop front: its real roof line casts east and north along the sun.
      if (r.x1 > -29.0 && r.x1 < -28.4) {
        const x = r.x1, h = r.y1;
        add([
          { x, z: r.z0, a: SHADE }, { x, z: r.z1, a: SHADE },
          { x: x + SHADE_X * h, z: r.z1 + SHADE_Z * h, a: SHADE },
          { x: x + SHADE_X * h, z: r.z0 + SHADE_Z * h, a: SHADE },
        ]);
        // Wall foot contact.
        const foot = Math.max(x, -28.5);
        rect(foot, foot + 0.22, r.z0, r.z1, 0.32, 0.04);
      }
    }
    // Under awnings, signs and eaves: shade the ground directly beneath each overhead piece that meets a shop front.
    // Lamp banners hang clear of the fronts; their shade would float on the paving.
    if ((r.x0 < -28.3 || r.x1 > -23.7) && p.finish !== "lit" && p.finish !== "glass" && p.finish !== "leaf" &&
        r.y0 >= 1.9 && r.y0 <= 3.8 && r.y1 - r.y0 <= 1.4 &&
        r.z1 > 51.2 && r.z0 < 111.8 && r.x1 > -28.51 && r.x0 < -23.49 && r.x0 > -29.3 && r.x1 < -22.7) {
      if ((r.x0 + r.x1) / 2 < -26) rect(r.x0, r.x1, r.z0, r.z1, 0.30, 0.10);
      else rect(r.x0, r.x1, r.z0, r.z1, 0.10, 0.30);
    }
  }
  // Wall feet along the street edges, the mouth fronts and their counters.
  rect(-23.72, -23.5, 51.1, 83.2, 0.03, 0.30);
  rect(-23.72, -23.5, 87.4, 104.2, 0.03, 0.30);
  rect(-28.4, -28.18, 104.8, 110.8, 0.30, 0.03);
  rect(-23.82, -23.6, 104.8, 110.8, 0.03, 0.30);
  rect(-28.4, -28.18, 106.1, 107.7, 0.30, 0.03);
  rect(-23.84, -23.6, 105.4, 109.0, 0.03, 0.30);
  // The two 新高円寺駅 guide signs stand 1.71 m tall; each casts its footprint east and north.
  for (const [x, z] of [[-27.939, 74.34], [-24.061, 100.1]] as const) {
    const xa = x - 0.504, xb = x + 0.504, za = z - 0.1025, zb = z + 0.1025;
    const dx = SHADE_X * 1.7105, dz = SHADE_Z * 1.7105;
    add([
      { x: xa, z: zb, a: SHADE_SIGN }, { x: xb, z: zb, a: SHADE_SIGN },
      { x: xb + dx, z: zb + dz, a: SHADE_SIGN }, { x: xb + dx, z: za + dz, a: SHADE_SIGN },
      { x: xa + dx, z: za + dz, a: SHADE_SIGN }, { x: xa, z: za, a: SHADE_SIGN },
    ]);
  }
  // Trees: the side-street tree's real leaves and trunk, and the winter trees' bare rods.
  for (const p of placed) {
    if (p.shape === "ball" && p.finish === "leaf") {
      const r = bounds(p.m);
      const cx = (r.x0 + r.x1) / 2, cy = (r.y0 + r.y1) / 2, cz = (r.z0 + r.z1) / 2;
      if (cx < -22 || cx > -13 || cz < 80 || cz > 90 || cy < 1.5) continue;
      const rx = (r.x1 - r.x0) / 2, ry = (r.y1 - r.y0) / 2, rz = (r.z1 - r.z0) / 2;
      const gx = cx + SHADE_X * cy, gz = cz + SHADE_Z * cy;
      const hl = Math.hypot(6, 10), ux = 6 / hl, uz = -10 / hl;
      const su = Math.hypot(rx * ux, rz * uz) + ry * (hl / 14);
      const sv = Math.hypot(rx * -uz, rz * ux);
      const poly: ShadePoint[] = [];
      for (let i = 0; i < 16; i++) {
        const t = (i / 16) * Math.PI * 2, c = Math.cos(t), s = Math.sin(t);
        poly.push({ x: gx + c * su * ux + s * sv * -uz, z: gz + c * su * uz + s * sv * ux, a: 0.17 });
      }
      add(poly);
    } else if (p.shape === "rod" && p.finish === "paint") {
      const r = bounds(p.m), m = p.m.elements;
      const cx = (r.x0 + r.x1) / 2, cz = (r.z0 + r.z1) / 2;
      const green = cx > -22 && cx < -13 && cz > 80 && cz < 90 && r.y1 > 0.3;
      const winter = cx > -30 && cx < -15 && cz > 115 && cz < 119.5 && r.y1 > 0.1;
      if (!green && !winter) continue;
      const c = { x: m[12]!, y: m[13]!, z: m[14]! };
      const hy = { x: m[4]! * 0.5, y: m[5]! * 0.5, z: m[6]! * 0.5 };
      const radius = Math.max(Math.hypot(m[0]!, m[1]!, m[2]!), Math.hypot(m[8]!, m[9]!, m[10]!)) * 0.5;
      const a0 = { x: c.x - hy.x, y: c.y - hy.y, z: c.z - hy.z }, a1 = { x: c.x + hy.x, y: c.y + hy.y, z: c.z + hy.z };
      const g0 = { x: a0.x + SHADE_X * a0.y, z: a0.z + SHADE_Z * a0.y };
      const g1 = { x: a1.x + SHADE_X * a1.y, z: a1.z + SHADE_Z * a1.y };
      const dx = g1.x - g0.x, dz = g1.z - g0.z, len = Math.hypot(dx, dz);
      if (len < 1e-3) continue;
      const w = radius * 1.6, px = (-dz / len) * w, pz = (dx / len) * w;
      const a = winter && radius < 0.05 ? 0.34 : 0.30;
      add([
        { x: g0.x - px, z: g0.z - pz, a }, { x: g0.x + px, z: g0.z + pz, a },
        { x: g1.x + px, z: g1.z + pz, a }, { x: g1.x - px, z: g1.z - pz, a },
      ]);
    }
  }
  // Draw the strongest shade as one exact, disjoint layer: split each ground rect
  // along every polygon vertex, edge crossing and alpha-crossing x, then emit the
  // covered bands between polygons in each vertical slab. Edges stay on their true
  // lines (no grid steps), pieces thinner than a cell survive, and the bands never
  // overlap, so the overlay darkens any ground point once, by its strongest shade.
  const pos: number[] = [], col: number[] = [];
  const pushTri = (ax: number, az: number, aa: number, bx: number, bz: number, ba: number, cx: number, cz: number, ca: number) => {
    if ((bz - az) * (cx - ax) - (bx - ax) * (cz - az) < 0) {
      const tx = bx, tz = bz, ta = ba;
      bx = cx; bz = cz; ba = ca; cx = tx; cz = tz; ca = ta;
    }
    pos.push(ax, 0.02, az, bx, 0.02, bz, cx, 0.02, cz);
    col.push(0, 0, 0, aa, 0, 0, 0, ba, 0, 0, 0, ca);
  };
  for (const [rx0, rx1, rz0, rz1] of SHADE_GROUND) {
    const pieces: ShadePiece[] = [];
    for (const poly of polys) {
      let px0 = Infinity, px1 = -Infinity, pz0 = Infinity, pz1 = -Infinity;
      for (const p of poly) {
        px0 = Math.min(px0, p.x); px1 = Math.max(px1, p.x);
        pz0 = Math.min(pz0, p.z); pz1 = Math.max(pz1, p.z);
      }
      if (px1 <= rx0 || px0 >= rx1 || pz1 <= rz0 || pz0 >= rz1) continue;
      let clipped = clipShadeRect(poly, rx0, rx1, rz0, rz1);
      if (clipped.length < 3) continue;
      const ar = shadeArea(clipped);
      if (Math.abs(ar) < 1e-7) continue;
      if (ar < 0) clipped = clipped.slice().reverse();
      let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
      for (const q of clipped) {
        x0 = Math.min(x0, q.x); x1 = Math.max(x1, q.x);
        z0 = Math.min(z0, q.z); z1 = Math.max(z1, q.z);
      }
      const [c0, c1] = shadeAffine(clipped);
      pieces.push({ poly: clipped, c0, c1, x0, x1, z0, z1 });
    }
    if (!pieces.length) continue;
    const events: number[] = [rx0, rx1];
    for (const pc of pieces) for (const q of pc.poly) events.push(q.x);
    for (let i = 0; i < pieces.length; i++) {
      const a = pieces[i]!;
      for (let j = i + 1; j < pieces.length; j++) {
        const b = pieces[j]!;
        if (a.x1 < b.x0 - SHADE_EPS || b.x1 < a.x0 - SHADE_EPS || a.z1 < b.z0 - SHADE_EPS || b.z1 < a.z0 - SHADE_EPS) continue;
        const slope = a.c1 - b.c1;
        if (Math.abs(slope) > 1e-12) {
          const xc = (b.c0 - a.c0) / slope;
          if (xc > Math.max(a.x0, b.x0) - SHADE_EPS && xc < Math.min(a.x1, b.x1) + SHADE_EPS) events.push(xc);
        }
        for (let ea = 0; ea < a.poly.length; ea++) {
          const a0 = a.poly[ea]!, a1 = a.poly[(ea + 1) % a.poly.length]!;
          for (let eb = 0; eb < b.poly.length; eb++) {
            const x = shadeSegX(a0, a1, b.poly[eb]!, b.poly[(eb + 1) % b.poly.length]!);
            if (x !== null && x > rx0 - SHADE_EPS && x < rx1 + SHADE_EPS) events.push(x);
          }
        }
      }
    }
    events.sort((p, q) => p - q);
    const xs: number[] = [];
    for (let x of events) {
      x = Math.max(rx0, Math.min(rx1, x));
      if (!xs.length || x - xs[xs.length - 1]! > SHADE_EPS) xs.push(x);
    }
    xs[0] = rx0; xs[xs.length - 1] = rx1;
    for (let k = 0; k + 1 < xs.length; k++) {
      const xa = xs[k]!, xb = xs[k + 1]!;
      if (xb - xa < 1e-6) continue;
      const xm = (xa + xb) / 2, frac = (xm - xa) / (xb - xa);
      const active: number[] = [], sees: [number, number][] = [], lines: ShadeLine[] = [];
      for (let i = 0; i < pieces.length; i++) {
        const pc = pieces[i]!;
        if (pc.x1 < xb - SHADE_EPS || pc.x0 > xa + SHADE_EPS) continue;
        const sa = shadeZAt(pc.poly, xa), sm = shadeZAt(pc.poly, xm), sb = shadeZAt(pc.poly, xb);
        if (!sa || !sm || !sb || sm[1] - sm[0] < 1e-9) continue;
        active.push(i); sees.push(sm);
        lines.push({ za: sa[0], zb: sb[0], piece: i });
        lines.push({ za: sa[1], zb: sb[1], piece: i });
      }
      if (!active.length) continue;
      const zmid = (l: ShadeLine) => l.za + (l.zb - l.za) * frac;
      lines.sort((p, q) => zmid(p) - zmid(q));
      const uniq: ShadeLine[] = [];
      for (const l of lines) {
        const prev = uniq[uniq.length - 1];
        if (prev && Math.abs(l.za - prev.za) < SHADE_EPS && Math.abs(l.zb - prev.zb) < SHADE_EPS) continue;
        uniq.push(l);
      }
      for (let l = 0; l + 1 < uniq.length; l++) {
        const bot = uniq[l]!, top = uniq[l + 1]!;
        const zl = zmid(bot), zh = zmid(top);
        if (zh - zl < 1e-7) continue;
        const zm = (zl + zh) / 2;
        let win = -1, best = 0;
        for (let n = 0; n < active.length; n++) {
          const sec = sees[n]!;
          if (zm < sec[0] - 1e-6 || zm > sec[1] + 1e-6) continue;
          const pc = pieces[active[n]!]!;
          const a = pc.c0 + pc.c1 * xm;
          if (a > best) { best = a; win = active[n]!; }
        }
        if (win < 0 || best <= 1e-9) continue;
        const { c0, c1 } = pieces[win]!;
        const aa = c0 + c1 * xa, ab = c0 + c1 * xb;
        const ba = bot.za, bb = bot.zb, ta = top.za, tb = top.zb;
        const hA = ta - ba, hB = tb - bb;
        if (hA < 1e-7 && hB < 1e-7) continue;
        if (hA < 1e-7) pushTri(xa, ba, aa, xb, bb, ab, xb, tb, ab);
        else if (hB < 1e-7) pushTri(xa, ba, aa, xb, bb, ab, xa, ta, aa);
        else {
          pushTri(xa, ba, aa, xb, bb, ab, xb, tb, ab);
          pushTri(xa, ba, aa, xb, tb, ab, xa, ta, aa);
        }
      }
    }
  }
  const geo = new T.BufferGeometry();
  geo.setAttribute("position", new T.Float32BufferAttribute(pos, 3));
  geo.setAttribute("color", new T.Float32BufferAttribute(col, 4));
  const mat = new T.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  mat.name = "look shade";
  const mesh = new T.Mesh(geo, mat);
  mesh.name = "look shade";
  mesh.renderOrder = 1;
  mesh.userData.gteki_shadow = "none";
  root.add(mesh);
}

// Five LOD1 shells of the shared backplate stand on Ome-kaido where it crosses in
// front of LOOK street. Koenji loads the city as a visual backdrop only (no
// colliders, no walk surfaces), so dropping their triangles changes nothing the
// player touches and leaves the road open to both sides. Triangle ranges are from
// pilots/koenji/gteki/assets/city.glb; extents x/z in metres:
//   walls 2026..2042  x -56.7..-45.1  z 116.5..125.7   roofs 751..757
//   walls 2948..2960  x -11.4..  0.9  z 132.0..143.6   roofs 1096..1100
//   walls 3330..3412  x -61.6..-29.7  z 125.1..159.1   roofs 1245..1284
//   walls 3558..3576  x -47.4..-29.0  z 118.5..134.0   roofs 1345..1352
//   walls 4344..4356  x  -8.1.. 24.6  z 115.5..133.4   roofs 1604..1608
const SOUTH_SHELLS: Readonly<Record<string, readonly (readonly [number, number])[]>> = {
  walls: [[2026, 2042], [2948, 2960], [3330, 3412], [3558, 3576], [4344, 4356]],
  roofs: [[751, 757], [1096, 1100], [1245, 1284], [1345, 1352], [1604, 1608]],
};
const SOUTH_SHELL_TRIANGLES: Readonly<Record<string, number>> = { walls: 4380, roofs: 1616 };

export function cutSouthShells(T: Three, root: InstanceType<Three["Object3D"]>): void {
  const meshes: { mesh: Mesh; ranges: readonly (readonly [number, number])[] }[] = [];
  root.traverse((o) => {
    const mesh = o as Mesh;
    if (!mesh.isMesh) return;
    const ranges = SOUTH_SHELLS[mesh.name || mesh.parent?.name || ""];
    if (ranges) meshes.push({ mesh, ranges });
  });
  // The ranges hold only for the backplate they were measured on: a rebuilt
  // asset skips the whole cut rather than taking a wrong building.
  const same = (Object.entries(SOUTH_SHELL_TRIANGLES) as [string, number][]).every(([name, tris]) => {
    const hit = meshes.filter((m) => (m.mesh.name || m.mesh.parent?.name) === name);
    return hit.length === 1 && hit[0]!.mesh.geometry.index?.count === tris * 3;
  });
  if (!same) return;
  for (const { mesh, ranges } of meshes) {
    const index = mesh.geometry.index!;
    const kept: number[] = [];
    for (let i = 0; i < index.count; i++) {
      const tri = Math.floor(i / 3);
      if (!ranges.some(([a, b]) => tri >= a && tri < b)) kept.push(index.getX(i));
    }
    mesh.geometry.setIndex(new T.BufferAttribute(new Uint32Array(kept), 1));
  }
}
