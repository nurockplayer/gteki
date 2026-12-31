// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
// K4: the arcade roof ends at z = 45.5. An illustrative, compressed open-air
// crossing follows, then the uncovered street with an original corner café.
// Nothing here is surveyed. look-south.ts carries the street on from z = 61.1.
import { neutral, rng, text, type Blocks, type Signs } from "../../../stations/shared/plateau-city/parts.ts";
import { lookIzakaya } from "./look-izakaya.ts";
import { lookSouth } from "./look-south.ts";
import type { Drawing } from "../gteki/scene.ts";

const east = Math.PI / 2, white = 0xf5f3e9, steel = 0x899599, red = 0xc92135;
const dark = 0x38322f, wood = 0x6b4a33, plaster = 0xe9dfcd, oak = 0xb98550, green = 0x2f5a4a, warm = 0xffd392;
type Bay = (x: number, z: number, yaw: number, w: number, index: number, label: string, tone: number, blade?: boolean) => void;

type GroundKind = "crossing" | "street";
// Procedural paving in world XZ: light grey-beige blocks across the crossing,
// dark red 10 x 20 cm brick with white edge lines and small grey blocks down the
// street. Joints and per-brick variation fade to the average colour once a pixel
// covers several bricks, so distance and the phone tier stay calm.
const PAVE_GLSL = `
  float h1(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
  float n1(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h1(i),h1(i+vec2(1,0)),f.x),mix(h1(i+vec2(0,1)),h1(i+1.),f.x),f.y);}
  float ln(float x,float w){float d=abs(fract(x)-.5);float a=fwidth(x);return 1.-smoothstep(w*.5,w*.5+a,.5-d);}
  vec3 brickRed(vec2 p, vec2 b) {
    float far=smoothstep(.35,1.15,max(fwidth(b.x),fwidth(b.y)));
    float j=mix(max(ln(b.x,.05),ln(b.y,.09)),.06,far);
    vec3 r=mix(vec3(.301,.183,.174),vec3(.339,.207,.196),mix(h1(floor(b)+3.1),.5,far));
    r*=.96+.08*n1(p*1.7);
    return r*(1.-.18*j)*PAVE_BRICK;
  }
  vec3 paleBlocks(vec2 p, vec2 b) {
    float far=smoothstep(.35,1.15,max(fwidth(b.x),fwidth(b.y)));
    float j=mix(max(ln(b.x,.02),ln(b.y,.04)),.04,far);
    vec3 s=mix(vec3(.49,.45,.387),vec3(.578,.533,.456),mix(h1(floor(b)+7.3),.5,far));
    s*=.94+.10*n1(p*1.1);
    return mix(s,vec3(.15,.14,.125),j*.72);
  }`;
const PAVE_CROSSING = `
  vec2 p=vGroundP.xz;
  vec2 b=vec2(p.x/.3,p.y/.15); b.x+=.5*mod(floor(b.y),2.);
  vec3 pc=paleBlocks(p,b);
  if(p.x<-33.5||p.x>-18.5){
    float az=abs(p.y-48.6);
    if(az>0.75&&az<0.95){
      vec2 e=vec2(p.x/.2,(p.y-48.6+0.95)/.1); e.x+=.5*mod(floor(e.y),2.);
      pc=brickRed(p,e);
    }else if(az>=0.95){
      pc=mix(vec3(.075,.058,.042),vec3(.05,.048,.032),n1(p*2.6));
    }
  }
  diffuseColor.rgb=pc;`;
const PAVE_STREET = `
  vec2 p=vGroundP.xz; float dx=p.x+26., ax=abs(dx); vec3 sc; float paveRough=1.;
  if(ax<1.8){
    vec2 b=vec2((dx+1.8)/.2,p.y/.1); b.x+=.5*mod(floor(b.y),2.);
    sc=brickRed(p,b);
    float far=smoothstep(.35,1.15,max(fwidth(b.x),fwidth(b.y)));
    float j=mix(max(ln(b.x,.05),ln(b.y,.09)),.06,far);
    paveRough=mix(.90,.98,j);
  }else if(ax<1.9){
    float seg=p.y/.6, far=smoothstep(.35,1.15,fwidth(seg));
    float j=mix(ln(seg,.016),.01,far);
    sc=mix(vec3(.694,.570,.397),vec3(.086,.091,.095),j*.7);
    paveRough=mix(.83,.98,j);
  }else{
    vec2 b=vec2((ax-1.9)/.1,p.y/.2); b.y+=.5*mod(floor(b.x),2.);
    float far=smoothstep(.35,1.15,max(fwidth(b.x),fwidth(b.y)));
    float j=mix(max(ln(b.x,.08),ln(b.y,.04)),.055,far);
    vec3 g=mix(vec3(.309,.262,.212),vec3(.366,.296,.227),mix(h1(floor(b)+11.7+step(dx,0.)*5.),.5,far));
    sc=mix(g,vec3(.086,.091,.095),j*.75);
    paveRough=mix(.87,.98,j);
  }
  diffuseColor.rgb=sc;`;

export function lookJunction({ floor, wall, put, T, root, quality }: Drawing, b: Blocks, signs: Signs, bay: Bay) {
  const box = b.box.bind(b), random = rng(2714), canvas = typeof document !== "undefined", high = quality === "high";

  // South mouth of the arcade: portal posts close the cut shopfront ends, and
  // the name board faces the open street so the roof reads from the café.
  for (const x of [-29.2, -22.8]) {
    box(x, 2.6, 45.62, 0.7, 5.2, 0.24, white);
    box(x, 0.2, 45.62, 0.76, 0.4, 0.3, steel, "metal");
    wall(x, 2.6, 45.62, 0.7, 5.2, 0.24);
  }
  box(-26, 5.12, 45.6, 5.7, 0.12, 0.12, white);
  box(-26, 5.55, 45.6, 2.68, 0.66, 0.1, white);
  if (canvas) signs.add("PAL 商店街 南", 2.63, 0.62, -26, 5.55, 45.66, 0, 200, (g, w, h) => {
    g.fillStyle = "#fff9e9"; g.fillRect(0, 0, w, h);
    text(g, "PAL 商店街", w / 2, h * 0.53, h * 0.84, "#c31526", "center", w * 0.95, 900);
  });

  function ground(x0: number, x1: number, z0: number, z1: number, kind: GroundKind) {
    const geo = new T.PlaneGeometry(x1 - x0, z1 - z0);
    geo.rotateX(-Math.PI / 2);
    const mat = new T.MeshStandardMaterial({ roughness: 1 });
    mat.onBeforeCompile = (shader) => {
      shader.vertexShader = "varying vec3 vGroundP;\n" + shader.vertexShader.replace("#include <project_vertex>",
        "#include <project_vertex>\n vGroundP=(modelMatrix*vec4(transformed,1.)).xyz;");
      const pave = kind === "crossing" ? PAVE_CROSSING : PAVE_STREET;
      shader.fragmentShader = "varying vec3 vGroundP;\nconst vec3 PAVE_BRICK = " + (high ? "vec3(.56,.58,.62)" : "vec3(.52,.52,.585)") + ";\n" + PAVE_GLSL + "\n" + shader.fragmentShader.replace("#include <color_fragment>",
        `#include <color_fragment>\n${pave}`);
      if (kind === "street") shader.fragmentShader = shader.fragmentShader.replace("#include <roughnessmap_fragment>",
        "#include <roughnessmap_fragment>\n roughnessFactor=paveRough;");
    };
    mat.customProgramCacheKey = () => "koenji-pave-" + kind;
    neutral(mat);
    const mesh = new T.Mesh(geo, mat);
    mesh.name = "paving " + kind;
    mesh.position.set((x0 + x1) / 2, 0, (z0 + z1) / 2);
    mesh.receiveShadow = true;
    mesh.userData.gteki_shadow = "none";
    root.add(mesh);
  }
  // Ground: a dark granite band under the last truss, light grey-beige block
  // paving across the crossing and both greenway mouths, then red brick from
  // the crossing south edge to the arch (z 104.2, where look-south's stone
  // walk resumes).
  floor(-26, 0, 48.3, 15, 5.6);
  floor(-26, 0, 56.1, 5, 10);
  box(-26, -0.06, 45.8, 6, 0.12, 0.6, 0x6f5b52, "stone");
  ground(-39.7, -12.3, 46.1, 51.1, "crossing");
  ground(-28.5, -23.5, 51.1, 104.2, "street");
  // The removed grey-beige paver boxes drew one random value per tile; keep
  // those draws so the flank windows below stay as they were.
  for (let j = 0; j < 73; j++) for (let i = 0; i < 10 + j % 2; i++) {
    const start = Math.max(0, i * 0.5 - (j % 2) * 0.25), end = Math.min(5, (i + 1) * 0.5 - (j % 2) * 0.25);
    if (Math.abs(-28.5 + (start + end) / 2 + 26) >= 0.3) random();
  }

  // Flank walls behind the thin arcade fronts, with lit upper windows.
  function sideWall(x0: number, x1: number, face: number, facing: number, tone: number) {
    const x = (x0 + x1) / 2, w = x1 - x0;
    box(x, 3.6, face - facing * 0.3, w, 7.2, 0.6, tone, "wallTiles");
    wall(x, 3.6, face - facing * 0.3, w, 7.2, 0.6);
    for (let u = x0 + 1.5; u < x1 - 0.8; u += 2.6) {
      box(u, 4.6, face + facing * 0.01, 1.1, 1.3, 0.04, dark, "metal");
      box(u, 4.6, face + facing * 0.03, 0.98, 1.18, 0.02, random() > 0.6 ? warm : 0x45535a, random() > 0.6 ? "lit" : "paint");
    }
  }
  // Corner shop window: lit back, three garments or goods, glass and a frame.
  function display(x: number, face: number, facing: number, w: number, goods: readonly number[]) {
    box(x, 1.6, face + facing * 0.02, w, 1.8, 0.04, 0xf1ead9, "lit");
    for (const [k, color] of goods.entries())
      box(x + (k - (goods.length - 1) / 2) * w / goods.length, 1.45, face + facing * 0.08, 0.42, 0.9, 0.08, color);
    box(x, 1.6, face + facing * 0.14, w, 1.8, 0.03, 0xd8eef2, "glass");
    for (const y of [0.66, 2.54]) box(x, y, face + facing * 0.1, w + 0.12, 0.08, 0.2, dark, "metal");
    for (const s of [-1, 1]) box(x + s * (w / 2 + 0.03), 1.6, face + facing * 0.1, 0.06, 1.96, 0.2, dark, "metal");
  }
  sideWall(-39.7, -29.7, 46.1, 1, 0xc49979);
  sideWall(-22.3, -12.3, 46.1, 1, 0xc7a98b);
  display(-20.6, 46.1, 1, 2.8, [0x374057, 0xad5c43, 0xe5c897, 0x47655f]);
  sideWall(-39.7, -29.2, 51.1, -1, 0xd9c2a0);
  display(-31, 51.1, -1, 2.6, [0x8fb1b8, 0xd7b58b, 0xb16e6a]);
  sideWall(-16.5, -12.3, 51.1, -1, 0xa59480);

  // The greenway mouths stay closed at the old stopping line, now by short
  // stone bollards. Behind them the narrow path (z 47.85..49.35) runs about
  // 5 m between low troughs of front shrubs (under 0.7 m, so the camera at
  // 0.95 m looks over them), with taller bushes only at the far end and the
  // two sides and trees at the sides, leaving the path and the sky above
  // its end in view.
  // Greens matched to the photographs on both tiers: the desktop
  // RoomEnvironment lifts them about twice as bright as the phone's SH probe.
  const plant = rng(2731), leaves = high ? [0x4e6651, 0x566b56, 0x4a614f, 0x5d7159] : [0x44584b, 0x4c614f, 0x3f5044, 0x546a59];
  const leaf = (x: number, y: number, z: number, w: number, h: number, d: number) =>
    b.ball(x, y, z, w, h, d, leaves[Math.floor(plant() * leaves.length)]!, "leaf");
  function greenTree(x: number, z: number) {
    const h = 5.2 + plant() * 1.2;
    b.rod(x, h * 0.24, z, 0.14, h * 0.48, 0x5b4a3d, "paint");
    b.box(x, 0.02, z, 1.2, 0.05, 1.2, 0x54514a);
    for (let i = 0; i < 5; i++) {
      const a = i * 2.4 + plant(), q = i ? 0.95 : 0;
      leaf(x + Math.cos(a) * q, h * (0.62 + 0.09 * (i % 3)), z + Math.sin(a) * q, 2.7 * (0.8 + 0.3 * plant()), 2.3, 2.7 * (0.8 + 0.3 * plant()));
    }
  }
  function mouth(x0: number, side: number) {
    for (const z of [46.75, 47.9, 49.3, 50.45]) {
      b.rod(x0, 0.26, z, 0.15, 0.52, 0x8f8a80, "stone");
      b.rod(x0, 0.54, z, 0.12, 0.06, 0x7a766d, "stone");
    }
    // Low troughs on the soil strips either side of the path, with front
    // shrubs kept under 0.7 m (tops 0.65..0.69 m).
    for (const z of [46.98, 50.22]) {
      box(x0 + side * 1.95, 0.13, z, 3.1, 0.26, 1.02, 0x8d867a, "stone");
      box(x0 + side * 1.95, 0.285, z, 2.94, 0.05, 0.86, 0x3f352c);
      for (let s = 0.7; s < 3.35; s += 0.42)
        leaf(x0 + side * (s + (plant() - 0.5) * 0.1), 0.4 + plant() * 0.04, z + (plant() - 0.5) * 0.12, 0.6 + plant() * 0.14, 0.5, 0.64 + plant() * 0.1);
    }
    // Taller bushes only along the two sides behind the troughs and across
    // the far end, so the path paving stays in view between them.
    for (let s = 3.7; s < 5.35; s += 0.55) for (const z of [46.62, 50.58])
      leaf(x0 + side * s, 0.72 + plant() * 0.3, z, 1.15 + plant() * 0.3, 1.35 + plant() * 0.35, 1.15);
    for (let k = 0; k < 5; k++)
      leaf(x0 + side * (5.5 + (k % 2) * 0.36), 0.82 + (k % 2) * 0.32, 46.95 + k * 0.82, 1.35, 1.5 + (k % 2) * 0.42, 1.25);
    greenTree(x0 + side * 5.55, 46.45);
    greenTree(x0 + side * 5.7, 50.7);
  }
  mouth(-33.5, -1);
  mouth(-18.5, 1);
  for (const x of [-33.5, -18.5]) wall(x, 0.6, 48.6, 0.5, 1.2, 5);

  // Uncovered shops. The street is a metre narrower than the arcade.
  bay(-29.12, 54.1, east, 6, 12, "雑貨", 0xd9c2a0);
  bay(-29.12, 60.1, east, 6, 16, "パン", 0xdfba92);
  bay(-29.12, 66.1, east, 6, 4, "洋服", 0xb9a48c);
  bay(-22.88, 61.1, -east, 6, 38, "軽食", 0xa4705d);
  lookIzakaya({ floor, wall }, b, signs);
  lookSouth({ floor, wall, put, T, root, quality }, b, signs);

  cafe();

  // Original corner café, x -23.5..-16.5 and z 51.1..58.1. Glazed toward the
  // crossing and the street, door on the street side, counter along the back.
  function cafe() {
    for (const [x, z, w, d] of [
      [-23.4, 53.2, 0.2, 4.2], [-23.4, 57.4, 0.2, 1.4], [-20, 51.2, 7, 0.2], [-16.6, 54.6, 0.2, 7], [-20, 58, 7, 0.2],
    ] as const) wall(x, 1.5, z, w, 3, d);
    floor(-20, 0, 54.6, 6.6, 6.6);
    floor(-23.4, 0, 56, 0.4, 1.4);
    box(-20, 5.1, 54.6, 7, 4.2, 7, 0xb9a48c, "wallTiles");
    box(-20, 2.98, 54.6, 6.6, 0.04, 6.6, 0xf3ead8);
    for (let j = 0; j < 22; j++) box(-20, -0.03, 51.45 + j * 0.3, 6.6, 0.06, 0.3, j % 2 ? 0x9c7350 : 0xa97f5a);
    box(-23.4, -0.03, 56, 0.24, 0.07, 1.4, 0x4a4541, "stone");
    box(-16.6, 1.5, 54.6, 0.2, 3, 7, plaster);
    box(-20, 1.5, 58, 7, 3, 0.2, plaster);
    for (const u of [52.4, 54.6, 56.8]) {
      box(-23.52, 4.6, u, 0.04, 1.3, 1.1, dark, "metal");
      box(-23.54, 4.6, u, 0.02, 1.18, 0.98, 0x45535a);
      box(u - 74.6, 4.6, 51.08, 1.1, 1.3, 0.04, dark, "metal");
      box(u - 74.6, 4.6, 51.06, 0.98, 1.18, 0.02, u > 56 ? warm : 0x45535a, u > 56 ? "lit" : "paint");
    }

    // Street face: window, open doorway, menu wall.
    box(-23.4, 0.35, 53.3, 0.2, 0.7, 4, wood);
    box(-23.4, 1.6, 53.3, 0.05, 1.8, 4, 0xd8eef2, "glass");
    for (const z of [52.63, 53.97]) box(-23.4, 1.6, z, 0.08, 1.8, 0.06, dark, "metal");
    box(-23.4, 2.75, 54.6, 0.2, 0.5, 7, dark);
    box(-23.4, 1.5, 51.2, 0.24, 3, 0.24, dark);
    for (const z of [55.3, 56.7]) box(-23.42, 1.25, z, 0.26, 2.5, 0.12, oak);
    box(-23.42, 2.44, 56, 0.26, 0.12, 1.4, oak);
    box(-24.05, 0.006, 56, 0.8, 0.012, 1.2, green);
    box(-23.4, 1.25, 57.4, 0.2, 2.5, 1.3, plaster);
    // The leaf stands open inside, a little off the menu wall so its glass shows.
    box(-22.87, 1.2, 56.58, 1, 2.3, 0.05, oak, "paint", 0, 0.3);
    box(-22.87, 1.45, 56.58, 0.7, 1.3, 0.06, 0xd8eef2, "glass", 0, 0.3);
    wall(-22.85, 1.2, 56.78, 1, 2.4, 0.12);
    // Crossing face.
    box(-20.9, 0.35, 51.2, 4.8, 0.7, 0.2, wood);
    box(-20.9, 1.6, 51.2, 4.8, 1.8, 0.05, 0xd8eef2, "glass");
    for (const x of [-21.7, -20.1]) box(x, 1.6, 51.2, 0.06, 1.8, 0.08, dark, "metal");
    box(-17.5, 1.25, 51.2, 2, 2.5, 0.2, plaster);
    box(-20, 2.75, 51.2, 7, 0.5, 0.2, dark);
    // Awnings and the trade boards above them.
    box(-23.95, 2.72, 54, 1, 0.08, 5.6, green);
    box(-24.43, 2.6, 54, 0.04, 0.26, 5.6, green);
    box(-20.9, 2.72, 50.7, 5.2, 0.08, 0.9, green);
    box(-20.9, 2.6, 50.27, 5.2, 0.26, 0.04, green);
    box(-23.53, 3.5, 54, 0.06, 0.7, 3.4, dark, "metal");
    box(-20.9, 3.5, 51.07, 3.4, 0.7, 0.06, dark, "metal");
    // Cup with a handle and two wisps of steam.
    function cup(g: CanvasRenderingContext2D, c: number, m: number, r: number, color: string) {
      g.fillStyle = color; g.fillRect(c - r, m - r * 0.7, r * 2, r * 1.6);
      g.lineWidth = r * 0.3; g.strokeStyle = color;
      g.beginPath(); g.arc(c + r * 1.15, m, r * 0.5, -Math.PI / 2, Math.PI / 2); g.stroke();
      for (const e of [-0.4, 0.4]) { g.beginPath(); g.moveTo(c + e * r, m - r * 0.95); g.lineTo(c + e * r + r * 0.2, m - r * 1.7); g.stroke(); }
    }
    function board(g: CanvasRenderingContext2D, W: number, H: number) {
      g.fillStyle = "#f6ecd8"; g.fillRect(0, 0, W, H);
      cup(g, H * 0.6, H * 0.58, H * 0.2, "#5b3a26");
      text(g, "珈琲と焼菓子", W * 0.6, H * 0.4, H * 0.42, "#32211a", "center", W * 0.7, 900);
      text(g, "COFFEE & BAKES", W * 0.6, H * 0.78, H * 0.2, "#2f5a4a", "center", W * 0.7, 700);
    }
    if (canvas) {
      signs.add("look-cafe", 3.3, 0.62, -23.57, 3.5, 54, -east, 200, board);
      signs.add("look-cafe", 3.3, 0.62, -20.9, 3.5, 51.03, Math.PI, 200, board);
      for (const [x, z, yaw] of [[-23.51, 57.4, -east], [-16.71, 55.9, -east]] as const)
        signs.add("look-cafe-menu", 1.1, 1.3, x, 1.55, z, yaw, 240, (g, W, H) => {
          g.fillStyle = "#2b3330"; g.fillRect(0, 0, W, H);
          text(g, "MENU", W / 2, H * 0.12, H * 0.11, "#f6ecd8", "center", W * 0.8, 800);
          for (const [k, row] of ["ブレンド 480", "カフェラテ 560", "紅茶 500", "スコーン 380", "チーズケーキ 520"].entries())
            text(g, row, W * 0.1, H * (0.3 + k * 0.14), H * 0.085, "#f6ecd8", "left", W * 0.82, 600);
        });
    }

    // Blade of the arcade's hanging family. It faces the roof end, where both
    // trade boards are edge-on or too high to read, and hangs far enough down
    // the street to stay below the top bar there.
    box(-24.6, 3.42, 53.6, 2.2, 0.08, 0.06, steel, "metal");
    for (const x of [-25.4, -24.8]) b.rod(x, 3.3, 53.6, 0.019, 0.24, steel);
    box(-25.1, 2.68, 53.6, 1.06, 1.06, 0.12, 0x334343, "metal");
    if (canvas) for (const s of [-1, 1])
      signs.add("look-cafe-blade", 1, 1, -25.1, 2.68, 53.6 + s * 0.065, s < 0 ? Math.PI : 0, 320, (g, W, H) => {
        g.fillStyle = "#fff3d5"; g.fillRect(0, 0, W, H);
        g.fillStyle = "#2f5a4a"; g.fillRect(0, 0, W, H * 0.34);
        cup(g, W * 0.47, H * 0.2, H * 0.1, "#fff3d5");
        text(g, "珈琲", W / 2, H * 0.56, H * 0.4, "#32211a", "center", W * 0.92, 900);
        text(g, "と焼菓子", W / 2, H * 0.86, H * 0.21, "#32211a", "center", W * 0.92, 900);
      });

    // Counter with a cake case and machine, shelves and three pendants.
    box(-18.9, 0.5, 55.9, 0.8, 1, 3.4, wood);
    box(-18.95, 1.02, 55.9, 0.95, 0.05, 3.5, 0xd9c7a8, "stone");
    wall(-18.9, 0.55, 55.9, 0.9, 1.1, 3.4);
    box(-18.8, 1.28, 57, 0.5, 0.46, 0.7, 0xb7bcc0, "metal");
    box(-18.8, 1.53, 57, 0.4, 0.05, 0.6, dark, "metal");
    box(-18.95, 1.25, 55.1, 0.6, 0.4, 1, 0xd8eef2, "glass");
    for (const [k, color] of [0xf4e3c8, 0xc6663f, 0x7b4a2b, 0xf0d9a8].entries())
      box(-18.95, 1.1, 54.77 + k * 0.22, 0.4, 0.1, 0.16, color);
    box(-18.9, 1.13, 56.1, 0.3, 0.16, 0.34, dark, "metal");
    for (const y of [1.5, 1.95]) {
      box(-16.86, y, 55.9, 0.3, 0.04, 3.2, wood);
      if (y < 1.6) for (let k = 0; k < 9; k++) b.rod(-16.86, y + 0.08, 54.5 + k * 0.35, 0.045, 0.11, k % 3 ? 0xf3ead8 : 0x8fb1b8, "paint");
    }
    for (const z of [54.7, 55.9, 57.1]) {
      b.rod(-18.95, 2.55, z, 0.008, 0.86, dark);
      b.ball(-18.95, 2.05, z, 0.28, 0.22, 0.28, warm, "lit");
    }
    // Window bar toward the arcade, with the middle left free to stand at.
    box(-20.9, 1, 51.55, 4.4, 0.05, 0.42, 0x8a5a3a);
    box(-20.9, 0.5, 51.4, 4.4, 1, 0.06, wood);
    wall(-20.9, 0.5, 51.54, 4.4, 1, 0.48);
    for (const x of [-22.5, -19.3]) {
      b.rod(x, 0.33, 52, 0.02, 0.66, steel);
      b.rod(x, 0.03, 52, 0.16, 0.03, steel);
      b.rod(x, 0.68, 52, 0.17, 0.05, 0x8a5a3a, "paint");
      wall(x, 0.35, 52, 0.36, 0.7, 0.36);
    }
    b.rod(-20.3, 1.07, 51.55, 0.04, 0.09, 0xf3ead8, "paint");
    // Table for two at the street window; the lane to the bar passes it.
    b.rod(-22.7, 0.36, 53.2, 0.03, 0.72, steel);
    b.rod(-22.7, 0.02, 53.2, 0.2, 0.03, steel);
    box(-22.7, 0.74, 53.2, 0.7, 0.04, 0.7, 0x8a5a3a);
    for (const s of [-1, 1]) {
      box(-22.7, 0.44, 53.2 + s * 0.68, 0.4, 0.04, 0.4, wood);
      box(-22.7, 0.66, 53.2 + s * 0.87, 0.4, 0.44, 0.03, wood);
      for (const u of [-0.17, 0.17]) for (const v of [0.51, 0.85]) b.rod(-22.7 + u, 0.22, 53.2 + s * v, 0.015, 0.44, dark);
    }
    wall(-22.7, 0.45, 53.2, 0.8, 0.9, 1.9);
    // Plant in the back corner.
    b.rod(-17.2, 0.22, 57.4, 0.2, 0.44, 0xb16e4a, "paint");
    b.ball(-17.2, 0.95, 57.4, 0.8, 1.1, 0.8, 0x587b3f, "leaf");
    wall(-17.2, 0.5, 57.4, 0.5, 1, 0.5);
  }
}
