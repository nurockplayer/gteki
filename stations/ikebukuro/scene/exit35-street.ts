// Green-dori, first frontage from the Exit 35 stairs. See docs/qa/ikebukuro-delivery.md for the dated
// directory / PLATEAU cross-check. These are illustrative, closed fronts. No entrance, POI or walking surface.
import type * as Three from "three";
import { buildExit35Finish } from "./exit35-finish.ts";

type Rect = readonly [x: number, y: number, width: number, height: number];
const white: Rect = [472, 24, 1, 1], leaves: Rect = [260, 260, 248, 248];
const glass: Rect = [4, 260, 116, 248], arcade: Rect = [132, 260, 116, 248];
const reflection: Rect = [302, 4, 122, 244];
const boards = [
  ["GiGO", "池袋 3号館", "#294c66"], ["大黒屋", "DAIKOKUYA", "#ac4c22"],
  ["高村ビル", "TAKAMURA", "#464952"], ["ガスト", "GUSTO   7F", "#793d3c"],
  ["デニーズ", "Denny’s   3F", "#564935"],
] as const;
const label = (i: number): Rect => [3, 3 + i * 50, 198, 44];

/** One sheet, including massed foliage. Plain typeset names, no brand artwork or photography. */
function streetAtlas(THREE: typeof Three, low: boolean, random: () => number) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = low ? 512 : 1024;
  const ctx = canvas.getContext("2d")!;
  const scale = canvas.width / 512;
  const rect = (x: number, y: number, w: number, h: number, colour: string) => {
    ctx.fillStyle = colour;
    ctx.fillRect(x * scale, y * scale, w * scale, h * scale);
  };
  const text = (s: string, x: number, y: number, size: number, w: number, colour: string) => {
    ctx.fillStyle = colour;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = '700 ' + size * scale + 'px "GTEki Sign JP", sans-serif';
    ctx.fillText(s, x * scale, y * scale, w * scale);
  };
  rect(0, 0, 512, 256, "#ffffff");
  boards.forEach(([ja, en, colour], i) => {
    const y = i * 50;
    rect(0, y, 205, 50, colour);
    text(ja, 102, y + 19, 26, 188, "#fff5d9");
    text(en, 102, y + 39, 11, 186, "#eee3d6");
  });
  // Tall upright panel on the narrow centre bay, set between the two deeper facades.
  rect(214, 0, 78, 252, "#bd6131");
  rect(221, 6, 64, 240, "#783c29");
  [..."大黒屋"].forEach((c, i) => text(c, 253, 51 + 72 * i, 54, 58, "#ffedd0"));
  // Reflected storeys and the dark sill behind the display glass.
  rect(299, 0, 128, 252, "#3c4b52");
  for (let j = 0; j < 128; j++) {
    rect(299+j, 0, 1, 35+j*.45, "#a2abad");
    for (let k = 0; k < 3; k++) rect(299+j, 41+j*.45+29*k, 1, 11, "#738087");
  }
  for (const x of [308,365,416]) rect(x, 0, 3, 251, "#283a42");
  for (const y of [23,187]) rect(299,y,128,3,"#ceb990");
  // Receding ceiling lights, shelves behind glazing and crane cabinets.
  for (const x of [0, 128]) {
    rect(x, 256, 128, 256, x ? "#263452" : "#39434c");
    for (let j = 0; j < 5; j++) {
      rect(x + 4 + j * 4, 270 + j * 7, 82 - 14 * j, 4, x ? "#8ee8f0" : "#ffe3ae");
      if (x) continue;
      rect(x + 12, 335 + j * 31, 104, 4, "#99816d");
      for (let k = 0; k < 7; k++) rect(x + 14 + 14 * k, 324 + j * 31, 11, 11,
        ["#ebbc7b", "#c17961", "#e3dbb4", "#70909d", "#936462"][Math.floor(random() * 5)]!);
    }
    if (x) {
      for (const u of [x+27,x+83]) {
        rect(u,300,2,37,"#9faeb8");
        rect(u-7,334,16,10,"#f7f4e0");
        for (const side of [-1,1]) for (let i = 0; i < 14; i++) rect(u+side*(8+Math.sin(i*.2)*5),343+i,2,2,"#b8c9c6");
        for (let j = 0; j < 6; j++) {
          const a = u-13+random()*32, b = 388+random()*27;
          const col = ["#df997e", "#f3cc75", "#fff7cf", "#b0b7dc"][j%4]!;
          rect(a-6,b-9,13,16,col);
          rect(a-9,b-5,18,9,col);
          for (const s of [-1,1]) rect(a+s*4,b-4,2,2,"#343844");
        }
      }
      rect(x+5,426,116,7,"#81e5ee");
      rect(x+5,437,116,9,"#e5c2ce");
    }
    rect(x + 7, 262, 109, 202, x ? "#599bc337" : "#8d78614a");
    for (const a of [8, 56, 111]) rect(x + a, 256, 4, 254, x ? "#d7dfe3" : "#242e36");
    rect(x + 8, 465, 108, 37, x ? "#738ba6" : "#4e4944");
    rect(x + 9, 466, 105, 2, "#ded9cf");
    for (let j = 0; j < 95; j++) rect(x + 9 + j, 258, 1, 50 + j, "#cde7ff20");
  }
  // Tufts have broken edges, gaps for the sky and a sunlit top. Crossed in 3D on individual branches.
  for (let i = 0; i < 110; i++) {
    const a = random() * 6.28, r = Math.sqrt(random()) * 99;
    const x = 384 + r * Math.cos(a), y = 384 + r * Math.sin(a);
    for (let j = 0; j < 48; j++) {
      const h = random() * 34 - 17;
      const palette = y + h < 345 ? ["#c5be65", "#8c9843", "#a6aa52"] :
        h < 0 ? ["#637633", "#7e913b", "#879947"] : ["#364b2a", "#4c622e", "#667739"];
      rect(x + random() * 34 - 17, y + h, 3 + random() * 5, 3 + random() * 4, palette[Math.floor(random() * 3)]!);
    }
  }
  const atlas = new THREE.CanvasTexture(canvas);
  atlas.colorSpace = THREE.SRGBColorSpace;
  atlas.anisotropy = low ? 2 : 4;
  return atlas;
}

// Local metres from the existing top tread. x runs down the boulevard, l is to the left.
// The three storefront spans are the common vertical faces in both context GLBs, rounded inward.
export function buildExit35Street(THREE: typeof Three, low: boolean) {
  let seed = 35;
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  const atlas = streetAtlas(THREE, low, random);
  const group = new THREE.Group();
  group.name = "ikebukuro-x35-street";
  group.userData = { visual_only: true, navigation_use: "NOT_FOR_ROUTING" };
  const finish = buildExit35Finish(THREE, low);
  group.add(finish.group);
  const vertices: number[] = [], colors: number[] = [], uv: number[] = [], indices: number[] = [];
  const tint = new THREE.Color();
  type P = [number, number, number];
  const quad = (a: P, b: P, c: P, d: P, colour: number, rect = white, shade = 1) => {
    const i = vertices.length / 3;
    tint.set(colour).multiplyScalar(shade);
    for (const [x, y, l] of [a,b,c,d]) {
      vertices.push(154 + .792*x + .611*l, 31.2+y, -18.5 + .611*x - .792*l);
      colors.push(tint.r, tint.g, tint.b);
    }
    const [x, y, w, h] = rect, u = x/512, v = 1-y/512, s = (x+w)/512, t = 1-(y+h)/512;
    uv.push(u,t, s,t, s,v, u,v);
    indices.push(i,i+1,i+2, i,i+2,i+3);
  };
  // Front, returns, soffit and cap of each wall-mounted object. The back is buried in the source wall.
  function box(x: number, y: number, l: number, w: number, h: number, depth: number, colour: number, tex = white, end = white) {
    const a = x-w/2, b = x+w/2, c = y+h, r = l+depth;
    quad([a,y,l],[b,y,l],[b,c,l],[a,c,l],colour,tex);
    quad([a,y,r],[a,y,l],[a,c,l],[a,c,r],colour,end,.91);
    quad([b,y,l],[b,y,r],[b,c,r],[b,c,l],colour,end,.86);
    quad([a,c,l],[b,c,l],[b,c,r],[a,c,r],colour,white,1.17);
    quad([a,y,r],[b,y,r],[b,y,l],[a,y,l],colour,white,.46);
  }
  const graphite = 0x343942;
  function facade(start: number, stop: number, l: number, id: number, bays: number, stone: number) {
    const w = stop-start, x = start+w/2;
    box(x,-.24,l,w,4.96,.58,stone);
    box(x,.08,l-.05,w-.2,3.1,.08,graphite);
    const pitch = (w-.44)/bays;
    for (let i = 0; i < bays; i++) {
      const mid = start+.22+pitch*(i+.5);
      const pane = id === 2 || (id === 0 && (i === 3 || i === 4)) ? reflection : id === 0 ? arcade : glass;
      box(mid,.16,l-.08,pitch-.09,2.92,.05,i%3 === 0 ? 0xdce1e3 : 0xffffff,pane);
      if (pane === reflection) box(mid,1.03,l-.15,pitch-.08,.048,.09,0xc8b9a3);
      box(mid-pitch/2,.05,l-.16,.065,3.15,.15,0xbdb6a9);
      box(mid,3.19,l-.42,pitch*.74,.04,.28,0xffe4aa);
    }
    box(x,3.23,l-.56,w,.18,.62,graphite);
    box(x,3.37,l-.58,w,.045,.08,0xe8dbc0);
    box(x,3.42,l-.28,w-.12,.98,.35,id === 0 ? 0x364f62 : stone);
    box(x,3.43,l-.31,Math.min(4.4,w-.2),.95,.07,0xffffff,label(id));
    box(x,4.42,l-.36,w,.08,.42,graphite);
    for (const at of [start+.09,stop-.09]) box(at,-.16,l-.24,.18,3.4,.32,stone);
  }
  facade(6.34,18.33,10.91,0,8,0xd1c9b5);
  facade(18.64,22.62,10.99,1,2,0xac5831);
  facade(22.91,32.52,10.88,2,5,0xbeb7ab);
  for (const [a,b] of [[32.64,37.41],[37.98,46.1]] as const) {
    const mid = (a+b)*.5;
    box(mid,-.25,10.95,b-a,4.5,.58,0xb6ab99);
    for (let j = 0; j < 4; j++) box(a+(j+.5)*(b-a)/4,.06,10.88,(b-a)/4-.08,3.21,.1,0xede1d4,reflection);
    box(mid,3.27,10.29,b-a,.25,.78,graphite);
    box(mid,3.27,10.27,b-a-.2,.041,.08,0xffddb3);
  }
  box(20.63,4.52,10.91,3.91,8.9,.65,0xaa572c);
  box(20.63,4.73,10.75,2.72,8.51,.18,0xffffff,[217,3,72,246]);
  for (const x of [19.13,22.13]) box(x,4.57,10.72,.085,8.8,.23,graphite);
  // Two-sided projecting directories read in both walking directions. No new doorways.
  for (const [x, rows] of [[8,[0]], [22.42,[1]], [31.98,[4,3]]] as const) {
    box(x,3.85,10.53,.18,1.8+rows.length,.83,graphite);
    rows.forEach((id, i) => {
      const y = 4.11+i*.99;
      box(x,y,9.64,.24,.98,1.52,graphite);
      box(x,y+.055,9.69,.27,.86,1.4,0xffffff,white,label(id));
    });
  }
  // A broken row of street trees on the road side. Each crown has distinct limbs and overlapping
  // clusters seen from either direction. The tree pits sit outside the walk strip and the two small PLATEAU boxes.
  function limb(a: P, b: P, r: number, tip: number, colour: number) {
    const ring = (p: P, t: number, radius: number): P => [p[0]+radius*Math.cos(t),p[1],p[2]+radius*Math.sin(t)];
    for (let i = 0; i < 6; i++) {
      const t = i*Math.PI/3, next = (i+1)*Math.PI/3;
      quad(ring(a,t,r),ring(a,next,r),ring(b,next,tip),ring(b,t,tip),colour,white,.82+.28*Math.sin(t));
    }
  }
  for (const x of [12,23,34,45,56,67]) {
    const l = -4.32, y = x < 46 ? .059 - .00156*x : x === 56 ? -.04 : -.022;
    const top = 3.21+random()*1.33;
    box(x,y-.2,l-.72,2.7,.27,1.44,0x706f67);
    box(x,y+.07,l-.64,2.56,.035,1.28,0x574c3c);
    const fork: P = [x+random()*.42-.29,top,l];
    limb([x,y,l],[x-.08,2.5,l+.12],.22,.17,0x56463a);
    limb([x-.08,2.5,l+.12],fork,.17,.14,0x665343);
    const count = low ? 8 : 13;
    for (let j = 0; j < count; j++) {
      const a = j*2.4+x, radius = .52+random()*2.13;
      const u = x+Math.cos(a)*radius, v = l+Math.sin(a)*radius;
      const h = top+3.68-radius*.89+random()*.84;
      limb(fork,[u,h-.27,v],.075,.026,0x514336);
      for (let k = 0; k < (low ? 2 : 3); k++) {
        const theta = a + k*1.29, dx = 1.95*Math.cos(theta), dz = 1.95*Math.sin(theta);
        const slope = (k-1)*.6;
        quad([u-dx,h-1.66,v-dz-slope],[u+dx,h-1.66,v+dz-slope],
          [u+dx,h+1.64,v+dz+slope],[u-dx,h+1.64,v-dz+slope],0xffffff,leaves,.69+random()*.58);
      }
    }
  }
  // Slender lamp heads and metalwork along the planted side. Keep every post off the street walk.
  for (const x of [17.2,39,61]) {
    limb([x,-.15,-4.26],[x,5.45,-4.26],.087,.053,0x374045);
    limb([x,4.85,-4.26],[x,5.21,-3.52],.036,.036,0x525555);
    box(x,5.16,-3.76,.46,.13,.45,0x343940);
    box(x,5.05,-3.72,.37,.11,.37,0xffeac7);
  }
  // Finish the existing pair of narrow masses. Their use is unknown, so no access signs or openings.
  for (const [x, l, end, height] of [[39.91,-1.68,44.51,2.68],[65.41,-1.65,69.98,2.48]] as const) {
    // Relative to the pedestrian face l the mass extends AWAY from the walk.
    // box starts at the road-side edge and extrudes toward increasing l.
    const w = end-x, rear = l-1.8;
    box(x+w/2,-.23,l,w,height+.23,.012,0x535a5b);
    box(x+.06,-.23,rear,.16,height+.23,1.81,0x626968);
    box(x+w/2,height,rear-.04,w+.08,.095,1.88,0xb0ada3);
    for (let n=0;n<4;n++) box(x+(n+.5)*w/4,.16,l+.015,w/4-.04,height-.38,.012,0x858a85);
    for (let n=0;n<9;n++) box(x-.024,.9+n*.14,rear+.17,.04,.065,1.46,0x393f41);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const material = new THREE.MeshBasicMaterial({
    vertexColors: true, map: atlas, side: THREE.DoubleSide, alphaTest: .42, toneMapped: false,
  });
  const street = new THREE.Mesh(geometry, material);
  street.name = "exit35-green-dori";
  street.raycast = () => {};
  group.add(street);
  return {
    group,
    dispose() {
      group.removeFromParent();
      finish.dispose();
      geometry.dispose();
      material.dispose();
      atlas.dispose();
    },
  };
}
