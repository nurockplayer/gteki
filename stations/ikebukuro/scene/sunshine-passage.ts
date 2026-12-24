// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import type { SceneContext } from "@gteki/scene-api";
import type { CutRegion } from "../../../apps/web/src/explorer/portalCut.ts";
import { buildSunshineEntry } from "./sunshine-entry.ts";
import { buildSunshineGallery } from "./sunshine-gallery.ts";
import { passage, westDoor } from "./sunshine-passage-plan.ts";

type XZ = [number, number];
type XYZ = [number, number, number];
const { at, grade, level, galleryX, galleryZ, length } = passage;

// The context has a 31 m backing sheet above B1. Restrict the cut to
// the bank inside the headhouse, leaving the rest of the street intact.
export function passageCut(T: SceneContext["THREE"]): CutRegion {
  const [x,z] = at(0,0);
  const bounds = new T.Box3();
  for (const u of [-3.45,3.45]) for (const v of [9.05,23]) {
    const [a,b] = at(u,v);
    for (const y of [level,grade+3.5]) bounds.expandByPoint(new T.Vector3(a,y,b));
  }
  const across = (p: {x:number;z:number}) => (3*(p.x-x)-(p.z-z))/Math.sqrt(10);
  const depth = (p: {x:number;z:number}) => ((p.x-x)+3*(p.z-z))/Math.sqrt(10);
  return { bounds, key: {}, clip: null, accepts: () => true,
    planes: [p => 3.45+across(p), p => 3.45-across(p), p => depth(p)-9.05, p => 23-depth(p),
      p => p.y-level, p => grade+3.5-p.y] };
}

export function buildSunshinePassage(ctx: Pick<SceneContext, "THREE" | "quality">) {
  const T = ctx.THREE, low = ctx.quality === "low";
  const root = new T.Group();
  root.name = "sunshine-passage";
  let entry: ReturnType<typeof buildSunshineEntry> | undefined;
  let gallery: ReturnType<typeof buildSunshineGallery> | undefined;
  const [x,z] = at(0,0);
  // Keep the physics available for path checks. Paint the two large
  // atlases on separate approaches, well before each opening is in view.
  function approach(eye: {x: number; y: number; z: number}) {
    root.visible = eye.x > 335 && eye.x < 680 && eye.z > -140 && eye.z < 95 && eye.y < grade+21;
    if (!root.visible) return;
    if (!entry) {
      entry = buildSunshineEntry(T, low);
      entry.root.position.set(x,grade,z);
      entry.root.rotation.y = Math.atan(1/3);
      root.add(entry.root);
    }
    if (!gallery && eye.x > 425) {
      gallery = buildSunshineGallery(T, low);
      gallery.root.position.set(galleryX,level,galleryZ);
      root.add(gallery.root);
    }
    daylight.visible = passage.byFlight(eye.x,eye.y,eye.z);
    if (gallery) gallery.root.visible = daylight.visible || eye.y < grade;
  }
  // The outdoor sky fades to black below grade. Keep a patch of daylight
  // beyond the elevated road when looking back out of the passage.
  const daylight = new T.Mesh(new T.PlaneGeometry(130,75),
    new T.MeshBasicMaterial({ color: 0xffe0b9, fog: false, toneMapped: false }));
  const [dx,dz] = at(0,-56);
  daylight.position.set(dx,grade+31,dz);
  daylight.rotation.y = Math.atan(1/3);
  daylight.visible = false;
  root.add(daylight);

  // Detached collision surfaces always stay in renderer coordinates, even
  // during the street context's visibility change partway down the ride.
  const ground: number[] = [], walls: number[] = [], roofs: number[] = [];
  const positions: number[] = [], colors: number[] = [];
  const p = ([x,z]: XZ, y: number): XYZ => [x,y,z];
  const quad = (dst: number[], a: XYZ,b: XYZ,c: XYZ,d: XYZ, tint?: number, top = tint) => {
    dst.push(...a,...b,...c,...a,...c,...d);
    if (tint !== undefined) {
      const l = new T.Color(tint).toArray(), h = new T.Color(top).toArray();
      colors.push(...l,...l,...h,...l,...h,...h);
    }
  };
  const plane = (dst: number[], a: XZ,b: XZ, base: number, roof: number, tint?: number, top = tint) =>
    quad(dst,p(a,base),p(b,base),p(b,roof),p(a,roof),tint,top);
  const slab = (dst: number[], x0: number,x1: number,z0: number,z1: number,y: number,tint?: number) =>
    quad(dst,[x0,y,z0],[x0,y,z1],[x1,y,z1],[x1,y,z0],tint);
  const flight = (dst: number[], half: number, v0: number,v1: number,y0: number,y1: number) =>
    quad(dst,p(at(-half,v0),y0),p(at(-half,v1),y1),p(at(half,v1),y1),p(at(half,v0),y0));
  flight(ground,3.38,0,10.35,grade,grade);
  flight(ground,.85,10.35,12,grade,grade);
  flight(ground,.85,12,21,grade,level);
  flight(ground,.85,21,23,level,level);
  flight(roofs,3.45,8.7,12,grade+3.3,grade+3.3);
  flight(roofs,3.45,12,21,grade+3.3,level+3.3);
  flight(roofs,3.45,21,23,level+3.3,level+3.3);
  // One continuous simulated lane, independent of the operating direction
  // or closures of any individual real escalator.
  for (const s of [-1,1]) {
    plane(walls,at(.79*s,10.35),at(.79*s,23),level,grade+1.25);
    plane(walls,at(.79*s,10.35),at(3.45*s,10.35),grade,grade+1);
    plane(walls,at(.79*s,23),at(3.45*s,23),level,level+1);
    plane(walls,at(3.45*s,8.6),at(3.45*s,23),level,grade+3.6);
    plane(positions,at(3.45*s,9.1),at(3.45*s,23),grade,grade+5.2,0x706966,0xe7ded0);
    for (let v=9.2;v<23;v+=1.38)
      plane(positions,at(3.46*s,v),at(3.46*s,v+.055),grade,grade+5.2,0x575450);
  }
  quad(positions,p(at(-3.45,9.1),grade+5.2),p(at(-3.45,23),grade+5.2),
    p(at(3.45,23),grade+5.2),p(at(3.45,9.1),grade+5.2),0xc7bfb4);
  plane(positions,at(-3.45,23),at(3.45,23),grade,grade+5.2,0x6d6a65,0xe7ded0);

  const end = galleryX+length, left = galleryZ-5.2, right = galleryZ+5.2, ceiling = level+3.36;
  const panel = (a: XZ,b: XZ) => {
    plane(walls,a,b,level,ceiling);
    for (const [lo,hi,c,d] of [[0,.12,0x625d56,0x928574],[.12,.89,0xbfb4a5,0xf9f1e5],
      [.89,.99,0x02648d,0x049ac4],[.99,1.04,0xaad4df,0xf6ffff],[1.04,2.91,0xeadfce,0xfffbf4],
      [2.91,3.07,0xffffef,0xfff9d2],[3.07,3.36,0x756b60,0x9a9388]] as const)
      plane(positions,a,b,level+lo,level+hi,c,d);
  };
  // Convex turning hall. Its two openings exactly match the descent and
  // the ten-metre passage, including the skew at the foot of the escalator.
  const hall: XZ[] = [at(-3.45,23),at(3.45,23),[galleryX,left],[galleryX,right],[480.5,right]];
  for (let i=1;i<hall.length-1;i++) {
    const a=hall[0]!, b=hall[i]!, c=hall[i+1]!;
    for (const [dst,y,tint] of [[ground,level,undefined],[roofs,ceiling,undefined],
      [positions,level,0xc9c0b2],[positions,ceiling,0xdcd5ca]] as const)
      quad(dst,p(a,y),p(c,y),p(b,y),p(a,y),tint);
  }
  for (const i of [1,3,4]) panel(hall[i]!,hall[(i+1)%hall.length]!);
  // The central strip is the walking surface. The adjacent moving walks
  // have no speed or boarding assumption in the rehearsal.
  slab(ground,galleryX,end+1,galleryZ-2.65,galleryZ+2.65,level);
  slab(roofs,galleryX,end+5,left,right,ceiling);
  for (const s of [-1,1]) {
    const side = galleryZ+2.64*s;
    const stop = s < 0 ? end-4 : end+1;
    plane(walls,[galleryX,side],[stop,side],level,level+1.1);
    plane(roofs,[galleryX,galleryZ+5.19*s],[s < 0 ? stop : end+5,galleryZ+5.19*s],level,ceiling);
  }
  plane(walls,[end+1,left],[end+1,right],level,ceiling);
  slab(positions,end,end+5,left,right,level,0xc4bdad);
  slab(positions,end,end+5,left,right,ceiling,0xc3b9a9);
  panel([end,left],[end+5,left]);
  panel([end+5,right],[end,right]);
  panel([end+5,left],[end+5,right]);
  for (const start of [481,end]) {
    for (let i=0;i<(start===481 ? 6 : 3);i++) {
      const xx=start+i*1.5;
      slab(positions,xx,xx+.42,galleryZ-2.4,galleryZ+3.25,ceiling-.035,0x736b63);
      slab(positions,xx+.035,xx+.385,galleryZ-2.35,galleryZ+3.2,ceiling-.05,0xfffae7);
    }
  }

  // Open only the last left bay, beyond the final moving-walk comb.
  // A mitred return meets the 4 m opening in the rotated Alpa perimeter.
  slab(ground,end-4,end,left,galleryZ-2.65,level);
  // Close the return beside the counter. Its last metre was visible
  // beyond the walking slab and had no side wall to stop the walker.
  panel([end,galleryZ-2.64],[end+1,galleryZ-2.64]);
  for (const x of [end-4,end]) panel([x,left],[x,galleryZ-2.64]);
  const [wx,wz] = westDoor;
  // Ground-only lip under the Alpa floor. The two independently rounded
  // mesh edges cannot leave a gap, even off centre at the jambs.
  const lip: XZ = [.835*.05,.55*.05];
  const l: XZ = [wx+1.1,wz-1.67], r: XZ = [wx-1.1,wz+1.67];
  quad(ground,p(l,level),p([l[0]+lip[0],l[1]+lip[1]],level),
    p([r[0]+lip[0],r[1]+lip[1]],level),p(r,level));
  const sections: [XZ,XZ][] = [
    [[582,left],[586,left]], [[582,-39.5],[586,-35.5]],
    [[595.415,-39.5],[594.215,-35.5]],
    [l,r],
  ];
  for (let i=1;i<sections.length;i++) {
    const [a,b]=sections[i-1]!, [c,d]=sections[i]!;
    panel(a,c);
    panel(d,b);
    for (const [dst,y,tint] of [[ground,level,undefined],[roofs,ceiling,undefined],
      [positions,level,0xc8bbaa],[positions,ceiling,0xf5e9d7]] as const)
      quad(dst,p(a,y),p(c,y),p(d,y),p(b,y),tint);
    const span = (u:number,v:number):XZ => [
      (a[0]*(1-v)+c[0]*v)*(1-u)+(b[0]*(1-v)+d[0]*v)*u,
      (a[1]*(1-v)+c[1]*v)*(1-u)+(b[1]*(1-v)+d[1]*v)*u,
    ];
    // Continuous bronze borders, lit coffers and a fine tile grid.
    const stripe=(u:number,w:number,v:number,l:number,h:number,tint:number) =>
      quad(positions,p(span(u,v),h),p(span(u,v+l),h),p(span(u+w,v+l),h),p(span(u+w,v),h),tint);
    const count = [0,4,9,17][i]!;
    for (const u of [.04,.925]) {
      stripe(u,.035,0,1,level+.003,0x847264);
      stripe(u,.035,0,1,ceiling-.012,0xfffdec);
    }
    for (let j=1;j<5;j++) stripe(j/5,.002,0,1,level+.002,0xa69b8a);
    for (let j=0;j<count;j++) {
      stripe(0,1,j/count,.01/count,level+.0025,0xab9e8c);
      stripe(.08,.84,j/count,.06/count,ceiling-.01,0x9c876f);
      for (const u of [.23,.69]) stripe(u,.08,(j+.32)/count,.33/count,ceiling-.014,0xfffef3);
    }
  }
  // The desk remains a solid end stop in the forward direction.
  const box = (x0: number,x1: number,w: number,lo: number,hi: number,front: number,top: number) => {
    const a=galleryZ-w,b=galleryZ+w;
    plane(positions,[x0,a],[x0,b],level+lo,level+hi,front,top);
    for (const zz of [a,b]) plane(positions,[x0,zz],[x1,zz],level+lo,level+hi,front,top);
    slab(positions,x0,x1,a,b,level+hi,top);
  };
  box(end+1.1,end+2,2.7,0,.13,0x514536,0x877969);
  box(end+1.05,end+2,2.8,.13,1,0xb29777,0xf5ebdb);
  // Fluted ash facing, recessed skirting, a narrow shadow under the stone.
  for (const s of [-1,1]) for (let i=0;i<18;i++) {
    const z0=galleryZ+s*(1.42+i*.077);
    plane(positions,[end+1.04,z0],[end+1.04,z0+s*.022],level+.14,level+.96,0x69513e,0xc2a58a);
  }
  box(end+1.035,end+1.05,2.8,.94,.999,0xe1c7a8,0x766759);
  box(end+1.028,end+1.04,1.35,.26,.895,0x544a43,0xd7c7ad);
  box(end+1,end+2,2.88,1,1.09,0x494443,0x877f71);
  box(end+1.28,end+1.41,.38,1.09,1.49,0x353434,0x191c24);
  box(end+1.26,end+1.29,.35,1.13,1.46,0x163451,0x52819a);
  for (const s of [-1,1]) {
    const o = galleryZ+s*1.85;
    for (let i=0;i<4;i++) {
      const z0 = o+(i-2)*.122;
      plane(positions,[end+1.12,z0],[end+1.12,z0+.117],level+1.09,level+1.32,
        [0x005995,0x92897c,0xc35236,0x296a74][i],0xfffdf6);
    }
    plane(positions,[end+1.1,o-.27],[end+1.1,o+.27],level+1.09,level+1.17,0x283840,0x61747c);
  }
  box(end+.9,end+2.1,2.85,2.19,3.36,0x063864,0x1a6c9c);
  box(end+.88,end+2.12,2.88,2.15,2.19,0xfffbea,0xfffffb);

  const mesh = (vertices: number[], name: string, visual = false) => {
    const g = new T.BufferGeometry();
    g.setAttribute("position",new T.Float32BufferAttribute(vertices,3));
    if (visual) g.setAttribute("color",new T.Float32BufferAttribute(colors,3));
    g.computeVertexNormals();
    const m = new T.Mesh(g,new T.MeshBasicMaterial({ side:T.DoubleSide,vertexColors:visual,toneMapped:false }));
    m.name = "sunshine-passage-"+name;
    m.visible = visual;
    m.userData.astraSkin = false;
    root.add(m);
    return m;
  };
  const floor = mesh(ground,"floor"), collider = mesh(walls,"walls"), roof = mesh(roofs,"ceiling");
  const finish = mesh(positions,"hall",true);
  const canvas = document.createElement("canvas");
  canvas.width=1024; canvas.height=160;
  const c=canvas.getContext("2d");
  if (c) {
    c.fillStyle="#084d79"; c.fillRect(0,0,1024,160);
    c.fillStyle="#fff"; c.font="bold 88px sans-serif"; c.fillText("i",48,112);
    c.strokeStyle="#fff"; c.lineWidth=5; c.beginPath(); c.arc(60,80,52,0,2*Math.PI); c.stroke();
    c.font="bold 58px sans-serif"; c.fillText("B1 西入口案内所",150,71);
    c.font="43px sans-serif"; c.fillText("West Entrance Information",150,133,832);
  }
  const tex = new T.CanvasTexture(canvas);
  tex.colorSpace=T.SRGBColorSpace;
  const sign = new T.Mesh(new T.PlaneGeometry(5.6,.875),new T.MeshBasicMaterial({map:tex,toneMapped:false}));
  sign.rotation.y=-Math.PI/2;
  sign.position.set(end+.89,level+2.77,galleryZ);
  sign.userData.astraSkin=false;
  const plaque = sign.clone();
  plaque.scale.setScalar(.46);
  plaque.position.set(end+1.015,level+.59,galleryZ);
  root.add(sign,plaque);
  return { root, approach, walkable:[floor], colliders:[collider], cameraBlockers:[roof],
    dispose() {
      root.removeFromParent();
      for (const m of [floor,collider,roof,finish,sign,daylight]) { m.geometry.dispose(); m.material.dispose(); }
      tex.dispose();
      gallery?.dispose();
      entry?.dispose();
    } };
}
