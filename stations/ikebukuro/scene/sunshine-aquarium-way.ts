// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import type { SceneContext } from "@gteki/scene-api";
import type { BufferGeometry } from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { aquariumWay, passage, sunshinePoint } from "./sunshine-passage-plan.ts";

// An illustrative pair of shopping aisles between the plaza and the Mart.
// Doors, prices and tenant identities cannot be inferred from the visitor diagram.
type P = readonly [number, number];
export function buildAquariumWay(T: SceneContext["THREE"], low: boolean) {
  const root = new T.Group();
  root.name = "aquarium-b1-gallery";
  root.visible = false;
  const solids: BufferGeometry[] = [], pieces: BufferGeometry[] = [], labels: BufferGeometry[] = [];
  const base = passage.level;
  const {aisle} = aquariumWay;
  const stone = 0xe0d8c7, oak = 0xa37753, metal = 0x3c4d53, lamp = 0xfff7d2;
  function run(a:P,b:P) {
    const length=Math.hypot(b[0]-a[0],b[1]-a[1]);
    const yaw=Math.atan2(b[0]-a[0],b[1]-a[1]), sin=Math.sin(yaw), cos=Math.cos(yaw);
    const place=(g:BufferGeometry,x:number,y:number,z:number)=>
      g.rotateY(yaw).translate(a[0]+x*cos+z*sin,base+y,a[1]-x*sin+z*cos);
    function box(x:number,y:number,z:number,w:number,h:number,d:number,tone:number,solid=false) {
      const g=place(new T.BoxGeometry(w,h,d),x,y,z);
      if(solid) solids.push(g.clone());
      const c=new T.Color(tone),n=g.getAttribute("normal"),v=new Float32Array(3*n.count);
      for(let i=0;i<n.count;i++){
        const l=tone===lamp ? 1 : .86+.11*n.getX(i)+.17*n.getY(i)-.065*n.getZ(i);
        v.set([l*c.r,l*c.g,l*c.b],i*3);
      }
      g.setAttribute("color",new T.BufferAttribute(v,3));
      pieces.push(g);
    }
    function blade(z:number, out:number, back:number) {
      box(0,2.56,z,3.54,.72,.116,metal);
      for(const side of [-1,1]) box(side*1.38,3.25,z,.036,.72,.036,metal);
      for(const [i,row] of [out,back].entries()){
        const g = new T.PlaneGeometry(3.5,.67).rotateY(i?0:Math.PI);
        const uv=g.getAttribute("uv");
        for(let k=0;k<uv.count;k++) uv.setXY(k,.004+.864*uv.getX(k),1-(row+.97-.94*uv.getY(k))/6);
        labels.push(place(g,0,2.56,z+(i?.06:-.06)));
      }
    }
    // Recessed display cases, brushed kick plates, warm scalloped soffits
    // and stone piers. Their opaque backs also bound the free walk.
    function cases(n:number, offset:number) {
      const pitch=length/n;
      for(const s of [-1,1]) {
        const at=(x:number,y:number,z:number,w:number,h:number,d:number,c:number,solid=false)=>
          box(s*(offset+x),y,z,w,h,d,c,solid);
        at(.68,1.86,length/2,.18,3.72,length,stone);
        at(.26,.32,length/2,.88,.64,length,oak,true);
        at(-.165,.16,length/2,.06,.24,length,metal);
        at(-.195,.55,length/2,.032,.035,length,lamp);
        at(.08,3.18,length/2,1.55,1.02,length,s>0?metal:oak);
        at(-.44,2.66,length/2,.27,.04,length,lamp);
        at(-.66,2.87,length/2,.08,.025,length,0xe8c598);
        at(-.48,.009,length/2,.56,.012,length,0xbdb2a4);
        for(let j=0;j<n;j++){
          const z=(j+.5)*pitch;
          for(const edge of [-1,1]) at(.1,1.64,z+edge*(pitch/2-.09),1,2.08,.175,stone,true);
          const dark=(s+j+offset)%3<1;
          const bottles=(j+s+Math.floor(offset))%3===1;
          at(.56,1.66,z,.06,2.04,pitch-.35,dark?0x32505a:0xefdbb2);
          for(let k=0;k<3;k++) {
            const y=.7+.59*k;
            at(.23,y,z,.68,.06,pitch-.29,0x745947);
            const colors=[0xe27652,0x7da297,0xc4a876,0xebe3cd,0x3f5868,0x83484c];
            for(let i=0;i<(low?5:8);i++){
              const t=(i+.5)/(low?5:8)-.5, v=Math.abs(j*7+k*4+i*5+s);
              const h=.21+(v%5)*.048, w=(pitch-.44)/(low?5:8);
              const dz=z+t*(pitch-.44);
              if(bottles){
                // Colour-coordinated toiletry sets, cap and paper band.
                const radius=Math.min(w*.34,.13);
                const bottle=place(new T.CylinderGeometry(radius*.9,radius,h*.78,low?6:10),s*(offset+.12),y+.03+h*.39,dz);
                const tone=new T.Color([0x66a6a4,0xd5a778,0xefe7dd][(j+k+Math.floor(i/3))%3]!);
                const normal=bottle.getAttribute("normal"), tint=new Float32Array(3*normal.count);
                for(let r=0;r<normal.count;r++){
                  const a=.82+.21*normal.getX(r)+.23*normal.getZ(r);
                  tint.set([a*tone.r,a*tone.g,a*tone.b],r*3);
                }
                bottle.setAttribute("color",new T.BufferAttribute(tint,3));
                pieces.push(bottle);
                at(.12,y+.03+.87*h,dz,.106,.18*h,.106,metal);
                at(.115-radius,y+.03+.4*h,dz,.012,.095,radius*1.1,0xf4e9d5);
              }else{
                at(.2,y+.03+h/2,dz,.38,h,w*.84,colors[v%6]!);
                at(-.003,y+.03+.66*h,dz,.014,.047,.43*w,0xffecbd);
              }
            }
          }
          at(-.1,2.6,z,.2,.07,pitch-.56,lamp);
        }
      }
      box(0,3.69,length/2,offset*2,.12,length,0xe4dacd);
      for(let i=0;i<2*n;i++){
        const z=(i+.5)*pitch/2;
        box(0,3.59,z,offset*1.52,.085,.27,0x998b79);
        box(0,3.54,z,offset*1.45,.02,.17,lamp);
      }
    }
    return {box,blade,cases,length};
  }
  // Plaza side passage, out to the visitor-map junction and on to 1F.
  const side=run(aisle[0],aisle[1]);
  side.blade(7.8,1,3);
  const cross=run(sunshinePoint(-.2,124),sunshinePoint(-13,124));
  cross.cases(3,3.6);
  cross.blade(9.7,2,5);
  const nearCount=pieces.reduce((n,g)=>n+g.index!.count,0);
  const south=run(sunshinePoint(-17,128),sunshinePoint(-17,161));
  south.cases(7,4);
  south.blade(5,0,4);
  south.blade(30,0,3);
  const threshold=run(aisle[3],aisle[5]);
  // A narrow stone transition across the streaming boundary. The adjacent
  // halls own the collision and the level paving under the inlay.
  threshold.box(0,.002,5,3.94,.006,2.1,0xbcae98);
  for(const s of [-1,1]){
    threshold.box(0,.006,5+s,3.94,.003,.04,metal);
    threshold.box(s*1.97,1.38,5,.05,2.76,.48,metal);
    threshold.box(s*1.936,1.38,5,.015,2.76,.032,lamp);
    threshold.box(0,2.74,5+s*.21,3.94,.04,.06,lamp);
  }
  threshold.box(0,2.8,5,4,.1,.5,metal);
  const hall=run(aisle[5],aisle[6]);
  hall.cases(3,3.45);
  hall.blade(7,0,3);
  const east=run(aisle[6],aisle[7]);
  east.cases(5,3.4);
  east.blade(16,2,3);
  const end=run(aisle[7],aisle[8]);
  end.blade(6,2,4);
  // The information counter is off the escalator approach, under the i marker.
  end.box(3.42,.51,4.2,1.2,1.02,4.9,oak,true);
  end.box(3.42,1.05,4.2,1.31,.07,5,stone);
  end.box(2.811,.83,4.2,.032,.04,4.9,lamp);
  for(const z of [3.1,5.3]) {
    end.box(3.37,1.28,z,.07,.42,.05,metal);
    end.box(3.38,1.49,z,.08,.4,.68,0x232b2f);
  }
  end.box(3.53,1.74,7,1.28,3.48,.31,metal,true);
  const info=new T.PlaneGeometry(.84,.84).rotateY(Math.PI);
  const uv=info.getAttribute("uv");
  for(let k=0;k<uv.count;k++) uv.setXY(k,.87+.13*uv.getX(k),1-(.97-.94*uv.getY(k))/6);
  labels.push(info.rotateY(Math.PI/2).translate(774.83,base+2.02,30.47));

  const combine=(parts:BufferGeometry[])=>{
    const mesh=mergeGeometries(parts);
    parts.forEach(g=>g.dispose());
    return mesh;
  };
  const canvas=document.createElement("canvas");
  canvas.width=canvas.height=low?768:1536;
  const texture=new T.CanvasTexture(canvas);
  texture.colorSpace=T.SRGBColorSpace;
  const fit=new T.Mesh(combine(pieces),new T.MeshBasicMaterial({vertexColors:true,toneMapped:false}));
  const signs=new T.Mesh(combine(labels),new T.MeshBasicMaterial({map:texture,toneMapped:false,fog:false}));
  const blocker=new T.Mesh(combine(solids),new T.MeshBasicMaterial({side:T.DoubleSide}));
  blocker.visible=false;
  fit.userData.astraSkin=signs.userData.astraSkin=false;
  const portalView=new T.Group();
  root.add(fit,signs,blocker,portalView);
  // An opaque right-angle turn hides the second aisle and the Mart from
  // the centre of the plaza. Keep the near cases and the blades in view.
  const [bendX,bendZ]=sunshinePoint(7,124);
  const [ux,uz]=sunshinePoint(8,124);
  let painted=false;
  return {root,blocker,portalView,approach({x,y,z}:{x:number;y:number;z:number}){
    root.visible=x>632 && x<845 && y<32.5 && z>0 && z<115;
    if(!root.visible)return;
    const pastBend=(x-bendX)*(ux-bendX)+(z-bendZ)*(uz-bendZ)<0 || x>710;
    fit.geometry.setDrawRange(0,pastBend?Infinity:nearCount);
    portalView.visible=pastBend;
    if(painted)return;
    const c=canvas.getContext("2d");
    if(!c)return;
    c.scale(canvas.width/1536,canvas.height/1536);
    c.textBaseline="middle";
    for(let i=0;i<6;i++){
      const cy=128+256*i, out=i<3;
      c.fillStyle=out?"#0e3854":"#173636";c.fillRect(0,cy-128,1536,256);
      c.fillStyle=out?"#86e9fa":"#ffdf8e";c.beginPath();c.arc(142,cy,98,0,Math.PI*2);c.fill();
      c.textAlign="center";c.fillStyle="#0c293a";c.font="bold 159px sans-serif";
      c.fillText(["↑","←","→"][i%3]!,142,cy);
      c.textAlign="left";c.fillStyle="white";c.font="600 111px 'GTEki Sign JP',sans-serif";
      c.fillText(out?"水族館":"噴水広場",311,cy-44);
      c.font="600 69px sans-serif";c.fillText(out?"Aquarium · Via 1F":"Fountain Plaza",313,cy+66);
      c.fillStyle="#bbdfdf";c.font="bold 100px sans-serif";c.fillText("B1",1200,cy);
    }
    c.textAlign="center";c.font="italic bold 152px serif";c.fillStyle="#fff";c.fillText("i",1436,128);
    texture.needsUpdate=true;painted=true;
  },dispose(){
    root.removeFromParent();
    for(const m of [fit,signs,blocker]){m.geometry.dispose();m.material.dispose()}
    texture.dispose();
  }};
}
