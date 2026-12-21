// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import type { SceneContext } from "@gteki/scene-api";
import type { BufferGeometry } from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { ALPA_WINDOWS as windows, buildAlpaWindows } from "./sunshine-alpa-windows.ts";
import { sunshinePoint as point } from "./sunshine-observatory-arcade.ts";

// Only the preview uses these simulated directions. The two desks, aisle
// and atrium are landmarks, while the hanging signs are a game overlay.
export function buildAlpaWay(T: SceneContext["THREE"], low: boolean) {
  const root = new T.Group();
  root.name = "sunshine-alpa-way";
  root.visible = false;
  const base = windows.floor;
  const pieces: BufferGeometry[] = [], faces: BufferGeometry[] = [];
  const shade = (g: BufferGeometry,tint: number) => {
    const n = g.getAttribute("normal"), rgb = new T.Color(tint), colors = new Float32Array(n.count*3);
    for (let i=0;i<n.count;i++) {
      const light = .86+.14*n.getY(i)+.10*n.getX(i);
      colors.set([light*rgb.r,light*rgb.g,light*rgb.b],3*i);
    }
    g.setAttribute("color",new T.BufferAttribute(colors,3));
    pieces.push(g);
  };
  const block = (x: number,z: number,y: number,w: number,h: number,d: number,yaw: number,tint: number) =>
    shade(new T.BoxGeometry(w,h,d).rotateY(yaw).translate(x,base+y,z),tint);
  const plusV = Math.atan2(.835,.55), plusU = plusV-Math.PI/2;
  const solids = [windows.left,windows.right].map(([a,b]) => {
    const [s,t] = windows.v;
    const [x,z] = point((a+b)/2,(s+t)/2);
    const scale = Math.hypot(.55,.835);
    const h = windows.top-base;
    return new T.BoxGeometry((b-a)*scale,h,(t-s)*scale).rotateY(plusV).translate(x,base+h/2,z);
  });
  // A decorative lightbox across the view at the turn, well back from
  // both walking lines. No door, shop identity or access implied.
  const [cx,cz] = point(-17,94);
  const [mx,mz] = point(-17,101);
  solids.push(new T.BoxGeometry(16,3.4,1.2).rotateY(plusV).translate(mx,base+1.7,mz));
  block(mx,mz,1.7,16,3.4,1.2,plusV,0x564439);
  for(const side of [-1,1]) {
    const at = (u:number,v:number,y:number,w:number,h:number,d:number,color:number) => {
      const [x,z]=point(-17+u,101+side*v);
      block(x,z,y,w,h,d,plusV,color);
    };
    at(0,.58,.27,16,.43,.06,0xcaa377);
    at(0,.58,3.12,16,.48,.06,0xbc9567);
    for(const y of [.48,2.89]) at(0,.6,y,15.96,.04,.025,0xffefc0);
    for(let k=0;k<23;k++) {
      for(const a of [-1,1]) at(a*(6.02+k*.088),.6,1.69,.049,2.34,.03,0xb48861);
    }
    const art = new T.PlaneGeometry(11.96,2.33);
    const [x,z]=point(-17,101+side*.608);
    art.rotateY(plusV+(side<0?Math.PI:0)).translate(x,base+1.69,z);
    const uv=art.getAttribute("uv");
    for(let i=0;i<uv.count;i++) uv.setY(i,(.02+.96*uv.getY(i))/7);
    faces.push(art);
    for(let j=-2;j<=2;j++) at(j*2.39,.62,1.69,.025,2.33,.015,0xa98350);
  }
  // Two nested luminaires frame the decision point in either direction.
  for(const radius of [2.55,3.2]) {
    const ring=(r:number,y:number,tint:number)=>shade(new T.TorusGeometry(radius,r,8,low?40:72)
      .rotateX(Math.PI/2).translate(cx,base+y,cz),tint);
    ring(.108,3.17,0xa87f54);
    ring(.063,3.075,0xfff3cc);
    for(let i=0;i<6;i++) {
      const a=i*Math.PI/3;
      block(cx+Math.cos(a)*radius,cz+Math.sin(a)*radius,3.52,.025,.56,.025,a,0x51402c);
    }
  }
  const collider = new T.Mesh(mergeGeometries(solids),new T.MeshBasicMaterial({side:T.DoubleSide}));
  collider.name = "alpa-display-solids";
  collider.visible = false;
  solids.forEach(g=>g.dispose());
  root.add(collider);

  // Two-way blades, one atlas. The round arrow sits on the side of the
  // turn and the English destination stays readable from the cat camera.
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = low ? 1024 : 2048;
  const c = canvas.getContext("2d");
  c?.scale(canvas.width/2048,canvas.width/2048);
  const board = ([x,z]:readonly number[], heading:number, out:number, back:number, ceiling=3.8) => {
    const yaw = heading+Math.PI, width=3.54, y=2.56;
    block(x!,z!,y,width+.065,.74,.102,yaw,0x292a2c);
    block(x!,z!,y-.376,width,.022,.106,yaw,0xfff3ce);
    for(const side of [-1,1]) {
      const u=side*1.24;
      block(x!+Math.cos(yaw)*u,z!-Math.sin(yaw)*u,(ceiling+2.9)/2,.043,ceiling-2.9,.043,yaw,0x45484a);
    }
    for (const [r,i] of [out,back].entries()) {
      const g = new T.PlaneGeometry(width,.68);
      const face = yaw+r*Math.PI;
      g.rotateY(face).translate(x!+Math.sin(face)*.053,base+y,z!+Math.cos(face)*.053);
      const uv=g.getAttribute("uv");
      for(let j=0;j<uv.count;j++) uv.setXY(j,.003+.994*uv.getX(j),1-(i+.98-.96*uv.getY(j))/7);
      faces.push(g);
    }
  };
  board([584,-33.95],Math.PI,2,3,3.36);
  board([592.55,-37.5],Math.PI/2,0,4,3.36);
  board(point(-17,10.5),plusV,0,3,3.36);
  board(point(-17,windows.v[0]+4),plusV,0,3);
  board(point(-17,88),plusV,2,3);
  board(point(-17,98.8),plusV,2,3);
  board(point(-6,94),plusU,0,4);
  board(point(8,94),plusU,1,3);
  // A timber halo over the shop run, with two lines of recessed light.
  for (const u of [windows.left[1]+.32,windows.right[0]-.32]) {
    const [x,z]=point(u,(windows.v[0]+windows.v[1])/2);
    block(x,z,3.44,1.02,.64,21.1,plusV,0xb38d66);
    block(x,z,3.112,.82,.025,21.1,plusV,0xffedc7);
    for (let k=0;k<42;k++) {
      const [a,b]=point(u,windows.v[0]+.25+k*.5);
      block(a,b,3.08,1.04,.06,.12,plusV,0x956f52);
    }
  }
  const texture = new T.CanvasTexture(canvas);
  texture.colorSpace = T.SRGBColorSpace;
  const frame = new T.Mesh(mergeGeometries(pieces),new T.MeshBasicMaterial({vertexColors:true,toneMapped:false}));
  const signs = new T.Mesh(mergeGeometries(faces),new T.MeshBasicMaterial({map:texture,toneMapped:false,fog:false}));
  pieces.concat(faces).forEach(g=>g.dispose());
  frame.userData.astraSkin = signs.userData.astraSkin = false;
  root.add(frame,signs);
  let displays: ReturnType<typeof buildAlpaWindows> | undefined;
  let painted = false;
  function paint() {
    if (!c) return;
    c.textBaseline="middle";
    for (let i=0;i<6;i++) {
      const y=(i+.5)*2048/7, home=i>=3;
      c.fillStyle=home ? "#193951" : "#203941";
      c.fillRect(0,y-148,2048,296);
      c.fillStyle=home ? "#b4e5ff" : "#ffdc84";
      c.beginPath();c.arc(190,y,119,0,2*Math.PI);c.fill();
      c.fillStyle="#152d37";c.textAlign="center";c.font="bold 196px sans-serif";
      c.fillText(["↑","←","→"][i%3]!,190,y-4);
      c.textAlign="left";c.fillStyle="#fff";c.font="bold 144px 'GTEki Sign JP', sans-serif";
      c.fillText(home ? "西入口・池袋駅方面" : "噴水広場",385,y-53,1340);
      c.font="88px sans-serif";c.fillStyle="#f5f2e7";
      c.fillText(home ? "West Entrance · Ikebukuro Sta." : "Fountain Plaza",390,y+83,1320);
      c.font="bold 150px sans-serif";c.fillStyle="#ffdc84";c.fillText("B1",1788,y);
    }
    // Original abstract water study, sharing the sign atlas and draw.
    c.save();
    c.translate(0,2048*6/7);
    c.scale(1,2048/7/400);
    c.fillStyle="#194556";
    c.fillRect(0,0,2048,400);
    c.fillStyle="#ffcb81";
    c.beginPath();c.arc(1280,193,144,0,Math.PI*2);c.fill();
    for(let k=0;k<6;k++) {
      c.fillStyle=["#699c9c","#e3ddbf","#478e9c","#256175","#15384b","#112e3f"][k]!;
      c.beginPath();c.moveTo(0,400);
      for(let x=0;x<=2048;x+=4) {
        const y=164+k*41+55*Math.cos(x/167+k*.73)+37*Math.sin(x/255-k*.4);
        c.lineTo(x,y);
      }
      c.lineTo(2048,400);c.fill();
    }
    c.restore();
    texture.needsUpdate=true;
  }
  return { root, collider,
    approach(eye:{x:number;y:number;z:number}) {
      root.visible = eye.y<31.5 && eye.x>551 && eye.x<730 && eye.z>-58 && eye.z<100;
      if(!root.visible)return;
      if(!painted){paint();painted=true;}
      if(!displays && eye.x>590){displays=buildAlpaWindows(T,low);root.add(displays.root);}
    },
    dispose() {
      root.removeFromParent();
      displays?.dispose();
      for (const m of [frame,signs,collider]) {m.geometry.dispose();m.material.dispose();}
      texture.dispose();
    },
  };
}
