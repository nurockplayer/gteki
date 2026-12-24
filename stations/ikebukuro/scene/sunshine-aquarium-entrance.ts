// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import type { SceneContext } from "@gteki/scene-api";
import type { BufferGeometry } from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

// The concession, tiled hall and glass cascade are illustrative. Counters on
// the right leaving the lift, with the visitor stop outside admission.
// https://sunshinecity.jp/file/official/barrierfree/facility/aquarium.html
// https://capuca.jp/tavi-que/spot/activity/tokyo-sunshine_suizokukan/
// https://over40tokyo.com/2018/06/18/ikebukuro-sunshine-aquarium/
type Cell = readonly [number,number,number,number];
const title = [6,6,1012,160] as const, entry = [6,178,436,144] as const;
const tickets = [454,178,400,144] as const, plaque = [866,178,152,144] as const;
const paving = [6,334,1012,684] as const;

function paint(c: CanvasRenderingContext2D) {
  const sign = ([x,y,w,h]:Cell, ja:string, en:string, light=false) => {
    const bg = c.createLinearGradient(x,y,x,y+h);
    bg.addColorStop(0,light?"#f9f7ec":"#135678");
    bg.addColorStop(1,light?"#c4d9da":"#0b2747");
    c.fillStyle=bg;
    c.fillRect(x-4,y-4,w+8,h+8);
    c.textAlign="center";
    c.textBaseline="middle";
    c.fillStyle=light?"#143858":"#fcfbec";
    c.font='600 '+h*.43+'px "GTEki Sign JP","Hiragino Sans",sans-serif';
    c.fillText(ja,x+w/2,y+h*.33,w*.91);
    c.font='600 '+h*.29+'px system-ui,sans-serif';
    c.fillStyle=light?"#135884":"#ade6f3";
    c.fillText(en,x+w/2,y+h*.76,w*.91);
  };
  sign(title,"サンシャイン水族館","Sunshine Aquarium");
  sign(entry,"入場口","Entrance",true);
  sign(tickets,"チケット","Tickets");
  sign(plaque,"水族館","Aquarium",true);

  // The checker inlays follow the queue. Bake the daylight, lamp pools and
  // contact at both edges into the tile atlas, leaving the host floor intact.
  const [x,y,w,h] = paving;
  c.fillStyle="#756958";
  c.fillRect(x-4,y-4,w+8,h+8);
  let seed=231;
  const rand=()=> (seed=seed*16807%2147483647)/2147483647;
  for(let i=0;i<30;i++) for(let j=0;j<30;j++){
    const u=x+i*w/30,v=y+j*h/30;
    const t=rand()*23 + (i<6?18:0);
    c.fillStyle=`rgb(${156+t},${139+t},${116+t})`;
    c.fillRect(u+.46,v+.33,w/30-.92,h/30-.66);
    if (j%5===2 && i%3!==2 && i>3) {
      c.fillStyle="#dccba9";
      for (const k of [0,1]) c.fillRect(u+.46+k*w/60,v+.33+k*h/60,w/60-.92,h/60-.66);
    }
  }
  const fade=c.createLinearGradient(x,y,x+w,y);
  for (const [t,color] of [[0,"#271f1aca"],[.057,"#372820b0"],[.09,"#809b9800"],[.15,"#d4f8ff70"],[.4,"#97846500"],[.57,"#180d0c86"],[1,"#39271f66"]] as const) fade.addColorStop(t,color);
  c.fillStyle=fade;
  c.fillRect(x,y,w,h);
  const pool=(u:number,v:number,r:number,color:string)=>{
    const g=c.createRadialGradient(u,v,0,u,v,r);
    g.addColorStop(0,color);
    g.addColorStop(1,"rgba(64,48,40,0)");
    c.fillStyle=g;
    c.fillRect(u-r,v-r,2*r,2*r);
  };
  c.save(); c.beginPath(); c.rect(x,y,w,h); c.clip();
  for (let j=0;j<6;j++){
    pool(x+414,y+60+j*113,100,"#ffcd815a");
    for(const u of [378,520]) pool(x+u,y+174+j*81,29,"#251d1887");
  }
  pool(x+196,y,134,"#102028be");
  c.restore();
}

export function buildAquariumEntrance(T: SceneContext["THREE"], low: boolean) {
  // Local origin at the waiting point. Look toward -Z. X increases to the right.
  const root=new T.Group();
  root.name="sunshine-aquarium-entrance";
  root.position.set(795,79.6,40);
  const pieces:BufferGeometry[]=[], printed:BufferGeometry[]=[], solids:BufferGeometry[]=[];
  function tint(g:BufferGeometry,hex:number) {
    const n=g.getAttribute("normal"),p=g.getAttribute("position"),rgb=new T.Color(hex);
    const colors=new Float32Array(3*n.count);
    for(let i=0;i<n.count;i++){
      const floor=Math.min(1,.61+Math.max(0,p.getY(i))*.62);
      const l=(.83+.17*n.getY(i)-.1*n.getX(i)+.09*n.getZ(i))*floor;
      colors[3*i]=rgb.r*l;
      colors[3*i+1]=rgb.g*l;
      colors[3*i+2]=rgb.b*l;
    }
    g.setAttribute("color",new T.BufferAttribute(colors,3));
    pieces.push(g);
  }
  const box=(x:number,y:number,z:number,w:number,h:number,d:number,color:number,yaw=0)=>
    tint(new T.BoxGeometry(w,h,d).rotateY(yaw).translate(x,y,z),color);
  const solid=(x:number,y:number,z:number,w:number,h:number,d:number)=>
    solids.push(new T.BoxGeometry(w,h,d).translate(x,y,z));
  const disc=(x:number,y:number,z:number,r:number,h:number,color:number)=>
    tint(new T.CylinderGeometry(r,r,h,low?8:16).translate(x,y,z),color);
  const face=(cell:Cell,x:number,y:number,z:number,w:number,h:number,yaw=0,flat=false)=>{
    const g=new T.PlaneGeometry(w,h),uv=g.getAttribute("uv");
    for(let i=0;i<4;i++)uv.setXY(i,(cell[0]+cell[2]*uv.getX(i))/1024,1-(cell[1]+cell[3]*(1-uv.getY(i)))/1024);
    printed.push(g.rotateX(flat?-Math.PI/2:0).rotateY(yaw).translate(x,y,z));
  };
  const stone=0xe2d7bf, wood=0x8c5b38, bronze=0x4c392e, alloy=0xa79780, lamp=0xfff2ca, belt=0x163d67;
  // Even viewed from the open deck, the counter block has a back and end caps.
  box(4.05,3.6,1.78,13.44,.28,17.3,0xc0ad94);
  solid(4.05,3.6,1.78,13.44,.28,17.3);
  box(4.05,1.73,-6.76,13.44,3.46,.22,0xb9c5bd);
  box(-2.59,1.73,1.79,.14,3.46,17.28,stone);
  solid(-2.59,1.73,1.79,.14,3.46,17.28);
  box(8.05,1.73,1.3,5.4,3.46,16.22,stone);
  solid(8.05,1.73,1.3,5.4,3.46,16.22);
  box(8.04,.21,9.44,5.4,.42,.08,bronze);
  for(let i=0;i<12;i++) box(10.758,1.88,-6.46+i*1.39,.02,3.1,.038,alloy);
  face(paving,4.05,.012,3.75,13.44,13.36,0,true);

  // Shallow curve of the cove. Narrow timber strips run out to the daylight
  // at the edge of the roof. The other side has recessed warm downlights.
  const cove=(z:number)=>1.46+.042*(z-4)**2;
  for(let i=0;i<26;i++){
    const z=-2.84+i*.51, end=cove(z);
    box((end-2.66)/2,3.38,z,end+2.66,.16,.074,wood);
    const yaw=Math.atan2(cove(z+.255)-cove(z-.255),.51);
    box(end,3.32,z,.1,.28,.52/Math.cos(yaw),0x826544,yaw);
    box(end+.064,3.37,z,.038,.106,.52/Math.cos(yaw),lamp,yaw);
    if(i%4===1)for(const x of [-.64,3.67]){
      disc(x,3.439,z,.112,.04,bronze);
      disc(x,3.41,z,.082,.024,lamp);
    }
  }
  for(const z of [-1.92,8.96]){
    box(-2.21,1.74,z,.68,3.48,.72,stone);
    box(-2.21,.16,z,.71,.32,.76,alloy);
    for(let j=0;j<8;j++)box(-2.21,.41+j*.38,z,.69,.01,.73,0xbfb098);
    box(-1.84,2.19,z,.08,.55,.28,bronze);
    box(-1.82,2.19,z,.034,.44,.23,lamp);
  }
  solid(-2.24,1.73,3.67,.86,3.46,13.46);
  // Cascade along the left wall. The basin and the falling water share one
  // shader. UV.y in [0,1] is the glazing, [1,2] is the horizontal pool.
  box(-2.23,.22,3.64,.82,.44,7.04,0xa79d86);
  box(-1.89,.43,3.64,.14,.11,7.06,stone);
  for(const z of [.14,7.14])box(-2.23,.43,z,.82,.11,.13,stone);
  for(let i=0;i<8;i++) {
    const z=.21+i*.98;
    box(-2.43,1.69,z,.065,2.59,.028,0x637b78);
    box(-2.40,2.89,z,.085,.07,.11,0xaec6bf);
  }
  box(-2.43,3.02,3.64,.1,.08,6.94,0x6e9490);
  const sheet=new T.PlaneGeometry(6.86,2.55).rotateY(Math.PI/2).translate(-2.43,1.705,3.64);
  const pool=new T.PlaneGeometry(6.86,.49).rotateX(-Math.PI/2).rotateY(Math.PI/2).translate(-2.19,.441,3.64);
  const uv=pool.getAttribute("uv");
  for(let i=0;i<4;i++) uv.setY(i,2-uv.getY(i));
  const clock={value:0};
  const water=new T.Mesh(mergeGeometries([sheet,pool]),new T.ShaderMaterial({
    uniforms:{uTime:clock},toneMapped:false,
    vertexShader:`varying vec2 vUv;
      void main(){vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader:`varying vec2 vUv; uniform float uTime;
      void main(){
        float u=vUv.x, v=fract(vUv.y), t=uTime;
        float drift=sin(21.*u+4.*v+t)+sin(51.*u-12.*v+t*.81);
        float dash=sin(76.*v+14.*drift+8.*t);
        float streak=sin(375.*u+drift+sin(v*4.+2.*t));
        float pool=step(1.,vUv.y);
        float light=.47+.21*drift+.17*streak+.09*dash;
        vec3 glass=mix(vec3(.10,.27,.26),vec3(.44,.77,.72),clamp(v*.7+.25*light,0.,1.));
        float crest=sin(75.*u+21.*v+t*2.+drift)+sin(144.*u-9.*v-t*3.);
        vec3 blue=mix(vec3(.034,.14,.26),vec3(.14,.47,.63),light);
        vec3 c=mix(glass,blue,pool);
        float foam=(1.-smoothstep(.0,.13,v))*(.28+light*.46);
        c+=vec3(.84,.98,1.)*(foam+mix(.24*smoothstep(.48,1.1,light),.4*smoothstep(1.2,1.9,crest),pool));
        gl_FragColor=vec4(c,1.);
        #include <colorspace_fragment>
      }`,
  }));
  sheet.dispose();pool.dispose();
  water.name="aquarium-entrance-cascade";
  root.add(water);
  // Warm limestone planters, folded fronds and broad leaves by the water.
  for(const [x,z,r] of [[-2.22,-.64,.35],[-2.22,7.94,.35],[-2.22,9.87,.35],[3.9,-1.24,.7],[6.82,9.94,.45]] as const) {
    disc(x,.28,z,r,.54,0xbaa689);
    disc(x,.56,z,r,.06,stone);
    disc(x,.597,z,r*.89,.02,0x403632);
    if(x>0)solid(x,.37,z,2*r,.74,2*r);
    const count=low?20:40;
    for(let i=0;i<count;i++){
      const a=2.4*i, s=i/count, reach=r*(.88-.49*s), rise=.2+(.8+r)*s;
      const leaf=new T.PlaneGeometry(.042+r*.24,1,2,4), p=leaf.getAttribute("position");
      for(let j=0;j<p.count;j++){
        const f=p.getY(j)+.5, u=p.getX(j);
        p.setXYZ(j,u*(.12+.88*Math.sin(Math.PI*f)),rise*Math.sin(f*2),reach*f-Math.abs(u)*.56);
      }
      leaf.computeVertexNormals();
      tint(leaf.rotateY(a).translate(x,.55,z),[0x37694c,0x718d45,0x90b753,0x438367,0x305741][i%5]!);
    }
  }

  // Brushed steel ticket stanchions, blue webbing and three recessed tills.
  for(const x of [2.46,4.27]){
    for(let i=0;i<6;i++){
      const z=.46+i*1.55;
      disc(x,.053,z,.164,.082,0x8d8f87);
      disc(x,.525,z,.031,.93,0xb7bdb8);
      disc(x,.944,z,.047,.103,0x384450);
      if(i)box(x,.92,z-.775,.024,.067,1.535,belt);
    }
    solid(x,.5,4.335,.19,1,7.97);
  }
  box(5.18,.52,3.79,.52,1.04,8.65,wood);
  box(5.06,1.056,3.79,.66,.096,8.73,stone);
  solid(5.09,.55,3.79,.72,1.1,8.72);
  box(5.1,2.93,3.79,.76,.81,8.84,bronze);
  box(4.71,2.59,3.79,.047,.056,8.76,lamp);
  for(let i=0;i<3;i++){
    const z=.92+2.87*i;
    box(5.32,1.87,z,.07,1.5,2.66,0x385363);
    for(let j=0;j<6;j++)box(5.273,2.35-j*.13,z,.024,.054,2.62,0x526773);
    for(const s of [-1,1])box(5.16,1.86,z+s*1.31,.34,1.57,.11,alloy);
    box(5.16,1.28,z-.62,.05,.36,.44,0x212f36);
    box(5.12,1.28,z-.62,.035,.29,.388,0x89b5bf);
    box(4.96,1.15,z+.55,.18,.12,.12,0x283c45);
    face(tickets,4.707,2.961,z,1.53,.54,-Math.PI/2);
  }
  box(5.83,2.49,9.493,2.11,.808,.17,0x3a403d);
  face(tickets,5.83,2.49,9.584,2,.711);
  for(let i=0;i<19;i++)box(8.746+i*.103,1.86,9.442,.053,2.88,.075,wood);
  face(plaque,7.79,1.98,9.431,1.37,1.29);

  // The covered entry beyond the ticket desks. A wood-slatted reception
  // island sits under the ribs of the white vaulted passage. The navy
  // admission belts stop the preview short of the interior.
  box(1.39,1.68,-6.592,7.8,3.35,.05,0xacc1be);
  for(let j=0;j<6;j++){
    const z=-6.38+j*.66;
    for(const x of [-2.39,2.39])disc(x,1.077,z,.068,2.154,0xece6d6);
    tint(new T.TorusGeometry(1,.026,6,low?14:24,Math.PI).scale(2.39,1.13,2.2).translate(0,2.14,z),0xf8f6e5);
  }
  for(const x of [-2.36,2.36])box(x,1.074,-4.93,.07,2.15,3.37,0xd3d4c5);
  for(const x of [-1.82,1.82])box(x,3.33,-2.99,.065,.3,.063,bronze);
  box(0,2.795,-2.99,4.9,.89,.18,0x264055);
  face(title,0,2.795,-2.894,4.74,.744);
  box(0,1.66,-2.98,2.08,1.68,.24,0xe1d5b8);
  face(entry,0,1.84,-2.854,1.88,.618);
  box(0,.508,-2.74,2.13,1.01,.72,bronze);
  for(let i=0;i<31;i++)box((i-15)*.068,.555,-2.369,.046,.858,.04,i%3?0xa46a44:wood);
  box(0,.093,-2.74,2.17,.18,.764,alloy);
  box(0,1.037,-2.74,2.23,.104,.86,stone);
  for(const side of [-1,1]){
    box(.736*side,1.18,-2.656,.255,.181,.13,0x30404b);
    box(.736*side,1.19,-2.587,.22,.128,.018,0x8cd4d9);
    box(1.736*side,.914,-2.68,1.41,.089,.031,belt);
    disc(2.378*side,1.73,-2.68,.107,3.46,alloy);
  }
  // Finish the rear corner with recessed metal lockers. No amounts or
  // machine availability are implied.
  box(3.88,1.73,-2.97,2.94,3.46,.24,0x4e504c);
  for(let i=0;i<6;i++)for(let j=0;j<4;j++){
    const x=2.703+i*.473,y=.354+.53*j;
    box(x,y,-2.831,.455,.51,.051,0xb4bcb7);
    box(x+.145,y+.09,-2.794,.055,.14,.039,0x566161);
  }
  solid(1.39,1.73,-4.55,7.85,3.46,4.49);

  function batch(parts:BufferGeometry[]) {
    const merged=mergeGeometries(parts);
    for(const g of parts) g.dispose();
    return merged;
  }
  const cladding=new T.Mesh(batch(pieces),new T.MeshBasicMaterial({
    vertexColors:true,side:T.DoubleSide,fog:false,toneMapped:false,
  }));
  cladding.name="aquarium-entrance-canopy";
  const canvas=document.createElement("canvas");
  canvas.width=canvas.height=low?1024:1536;
  const atlas=new T.CanvasTexture(canvas);
  atlas.colorSpace=T.SRGBColorSpace;
  const signs=new T.Mesh(batch(printed),new T.MeshBasicMaterial({map:atlas,fog:false,toneMapped:false}));
  signs.name="aquarium-entrance-lettering";
  const blocker=new T.Mesh(batch(solids),new T.MeshBasicMaterial({side:T.DoubleSide}));
  blocker.name="aquarium-entrance-solids";
  blocker.visible=false;
  cladding.userData.astraSkin=signs.userData.astraSkin=false;
  root.add(cladding,signs,blocker);
  root.updateMatrixWorld(true);
  let painted=false;
  return {
    root,colliders:[blocker],
    update(elapsed:number){
      clock.value=elapsed;
      if(painted||!root.visible)return;
      const c=canvas.getContext("2d");
      if(c){
        c.scale(canvas.width/1024,canvas.height/1024);
        paint(c);
        atlas.needsUpdate=true;
      }
      painted=true;
    },
    dispose(){
      root.removeFromParent();
      atlas.dispose();
      for(const mesh of [water,cladding,signs,blocker]){mesh.geometry.dispose(); mesh.material.dispose();}
    },
  };
}
