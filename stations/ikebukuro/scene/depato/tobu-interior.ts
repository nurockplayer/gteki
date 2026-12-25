import type * as T from "three";
import type { InteractableSpec, SceneContext } from "@gteki/scene-api";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { buildEscalatorSteps, solidSteps, type EscalatorSteps } from "../escalator-steps.ts";
import { buildEscalator } from "../../../../apps/web/src/explorer/greyboxConnectors.ts";
import type { buildCrowd } from "../crowd.ts";
import { buildRetailShoppers, colliderBoxes, retailReservations, retailStretches, storeContact } from "./retail-shoppers.ts";
import { depatoDirectories, depatoFrontages, retailShell, type DepatoLayout, type PlanPoint } from "./layout.ts";
import { buildFrontageDisplay, fasciaHeight, retailStyle } from "./frontage-display.ts";
import { buildTenantSigns } from "./tenant-signs.ts";
import { guardDepatoLoad } from "./load-interior.ts";
import { TOBU_JR_LEVEL, tobuJrReservation } from "./tobu-jr-reservation.ts";
import { finishTobuCore } from "./tobu-core.ts";
import { tobuZonePlaques } from "./tobu-arrival.ts";
import { buildTobuDisplay, tobuDisplayMaterial } from "./tobu-display.ts";
import { buildTobuWares } from "./tobu-wares.ts";
import { buildTobuJewels } from "./tobu-jewels.ts";
import { LANDMARK_FACADE, LANDMARK_STREET_BAND, LANDMARK_SIGN } from "../landmark-style.ts";

/** Tobu’s accepted tower plates, transfer and directory rendering (2026-11-28 JST). */
export function buildTobuInterior(ctx: SceneContext, plan: DepatoLayout, envMap?: T.Texture) {
  const THREE = ctx.THREE, root = new THREE.Group(), connectorRoot = new THREE.Group(); root.name = `depato-interior:${plan.input.store.id}`;
  const depthTwins:{mesh:T.Mesh;twin:T.Material;original:T.Material}[]=[];
  root.userData.gteki_gtao_depth_twins=depthTwins;
  const style=retailStyle(plan.input.store.id);
  const walkable: T.Mesh[] = [], colliders: T.Mesh[] = [], cameraBlockers: T.Mesh[] = [];
  const physicalGeometry: T.BufferGeometry[] = [];
  const collisionMaterial = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  const physical = (g: T.BufferGeometry, target: T.Mesh[], support = false) => {
    const mesh = new THREE.Mesh(g, collisionMaterial); mesh.visible = false;
    mesh.userData.gteki_role = target === walkable ? "floor" : "collider";
    if (support) mesh.userData.gtekiStairWalkSupport = true;
    physicalGeometry.push(g); target.push(mesh);
  };
  const shape = (footprint: PlanPoint[], y: number, holes: PlanPoint[][], ceiling = false) => {
    const s = new THREE.Shape(footprint.map(([x,z]) => new THREE.Vector2(x,-z)));
    for (const hole of holes) s.holes.push(new THREE.Path(hole.map(([x,z]) => new THREE.Vector2(x,-z))));
    const g = new THREE.ShapeGeometry(s).toNonIndexed(); g.rotateX(-Math.PI/2); g.translate(0,y,0);
    if(ceiling){
      // GTAO's front-face depth pass must see the underside, just like the main render.
      g.setIndex(Array.from({length:g.getAttribute("position").count},(_,i)=>i%3===0?i:i%3===1?i+1:i-1));
      const down=g.toNonIndexed();g.dispose();down.computeVertexNormals();return down;
    }
    return g;
  };
  const cube = (x:number,y:number,z:number,w:number,h:number,d:number,yaw=0) => {
    const g = new THREE.BoxGeometry(w,h,d).toNonIndexed(); g.rotateY(yaw); g.translate(x,y,z); return g;
  };
  const walls = (footprint:PlanPoint[], level:string, y:number, clear:number) => {
    const pieces:T.BufferGeometry[]=[];
    for (let i=0;i<footprint.length;i++) {
      const a=footprint[i]!, b=footprint[(i+1)%footprint.length]!;
      const length=Math.hypot(b[0]-a[0],b[1]-a[1]);
      const cuts=plan.input.entrances.filter(e=>e.level===level).flatMap(e=>{
        const t=((e.point[0]-a[0])*(b[0]-a[0])+(e.point[1]-a[1])*(b[1]-a[1]))/length**2;
        return t>=0 && t<=1 && Math.hypot(e.point[0]-a[0]-t*(b[0]-a[0]),e.point[1]-a[1]-t*(b[1]-a[1]))<0.1 ? [t*length] : [];
      }).sort((a,b)=>a-b);
      const part=(from:number,to:number,bottom=y,height=clear)=>{
        const t=(from+to)/2/length;
        pieces.push(cube(a[0]+(b[0]-a[0])*t,bottom+height/2,a[1]+(b[1]-a[1])*t,to-from,height,0.16,-Math.atan2(b[1]-a[1],b[0]-a[0])));
      };
      let start=0;
      for(const door of cuts){part(start,door-2);part(door-2,door+2,y+2.8,clear-2.8);start=door+2;}
      part(start,length);
    }
    const merged=mergeGeometries(pieces); pieces.forEach(g=>g.dispose()); return merged;
  };
  const well = ({x,from,to,width}:typeof plan.stair):PlanPoint[] =>
    [[x-width/2,from],[x+width/2,from],[x+width/2,to],[x-width/2,to]];
  const lift = plan.input.tobuLift;
  const tobu = plan.input.store.id==="tobu-ikebukuro";
  // The JR Metropolitan deck notch (tobu-jr-reservation.ts). pilot.ts cuts it into the 2F plate; this file walls,
  // floors and roofs it. Refuse a plate and a channel that disagree: that mismatch would leave an opening.
  const jr = tobu && plan.floors.some(f=>f.level===TOBU_JR_LEVEL) ? tobuJrReservation(plan.input.footprint) : undefined;
  if(jr){
    const plate=plan.plate(jr.level).footprint, y=plan.height(jr.level);
    if(plate.length!==jr.plate.length || plate.some(([x,z],i)=>x!==jr.plate[i]![0] || z!==jr.plate[i]![1]))
      throw new Error(`Tobu ${jr.level} plate lacks the JR Metropolitan deck notch`);
    // The slab must sit inside the deck beam, so the deck covers it and the stair well clears it.
    if(y<jr.deckUnderside || y>jr.deckTop) throw new Error(`Tobu ${jr.level} floor no longer meets the JR Metropolitan deck`);
  }
  const interactables:InteractableSpec[] = [];
  const levels=plan.floors.map((floor,index)=>{
    const y=plan.height(floor.level), food=floor.category==="food-hall" || floor.category==="sweets", clear=food?3.1:3.8;
    const plate=plan.plate(floor.level), bank=plan.bank(floor.level), below=plan.floors[index-1], above=plan.floors[index+1];
    const incoming=below && plan.bank(below.level), outgoing=above && bank;
    const wallHeight=above?plan.height(above.level)-y:clear;
    const roof:PlanPoint[]|undefined=plan.input.upperBank?.transfer===floor.level ?
      [[-114,-103],[-106,-103],[-106,-81],[-114,-81]] : undefined;
    // Under the notch the Metropolitan stair climbs through this floor in its own walled well (tobu-jr-reservation.ts).
    const stairwell=jr && above?.level===jr.level ? jr.stairwell(y,y+clear,plan.height(above.level)) : undefined;
    const ceilingHoles=outgoing?[well(outgoing)]:[];
    if(roof)ceilingHoles.push(roof);
    if(stairwell)ceilingHoles.push(stairwell.hole);
    const floorG=shape(plate.footprint,y,[...(incoming?[well(incoming)]:[]),...(stairwell?[stairwell.hole]:[])]);
    const ceilingG=shape(plate.footprint,y+clear,ceilingHoles,true);
    const wallG=walls(plate.footprint,floor.level,y,wallHeight);
    physical(floorG.clone(),walkable); physical(ceilingG.clone(),colliders); physical(wallG.clone(),colliders);
    // The notch walls come from the plate edges above. Its own slab carries the deck edges and gate posts,
    // except over the stair, and its own ceiling closes it under the next floor.
    const reserved=jr?.level===floor.level?jr:undefined;
    const channel=reserved && (()=>{
      const pieces=reserved.floor.map(piece=>shape(piece,y,[]));
      const slab=mergeGeometries(pieces)!;pieces.forEach(g=>g.dispose());
      return {slab,lid:shape(reserved.outline,y+clear,[],true)};
    })();
    if(channel){physical(channel.slab.clone(),walkable);physical(channel.lid.clone(),colliders);}
    const shaft=stairwell && (()=>{
      const {box:{x0,x1,z0,z1},sideBottom,endBottom,top}=stairwell, cx=(x0+x1)/2, cz=(z0+z1)/2;
      const pieces=[...[x0,x1].map(x=>cube(x,(sideBottom+top)/2,cz,0.16,top-sideBottom,z1-z0+0.16)),
        ...[z0,z1].map(z=>cube(cx,(endBottom+top)/2,z,x1-x0+0.16,top-endBottom,0.16))];
      const enclosure=mergeGeometries(pieces)!, lid=shape(stairwell.lid.plan,stairwell.lid.y,[],true), soffit=shape(stairwell.soffit.plan,stairwell.soffit.y,[],true);
      physical(enclosure.clone(),colliders);physical(lid.clone(),colliders);
      // Station finish on faces toward the stair, the retail wall colour on faces toward the shop floor.
      const station=new THREE.Color("#c6c9c4"), shop=new THREE.Color("#776c60"), p=enclosure.getAttribute("position"), n=enclosure.getAttribute("normal"), colors:number[]=[];
      for(let i=0;i<p.count;i++)colors.push(...((cx-p.getX(i))*n.getX(i)+(cz-p.getZ(i))*n.getZ(i)>0?station:shop).toArray());
      enclosure.setAttribute("color",new THREE.Float32BufferAttribute(colors,3));
      for(const g of [lid,soffit])g.setAttribute("color",new THREE.Float32BufferAttribute(Array.from({length:g.getAttribute("position").count},()=>station.toArray()).flat(),3));
      const visual=mergeGeometries([enclosure,lid,soffit])!;[...pieces,enclosure,lid,soffit].forEach(g=>g.dispose());
      return visual;
    })();
    if(incoming){
      const {x,from,to,width}=incoming;
      // The follow boom must clear the upper floor even while its endpoint is over the well.
      physical(cube(x,y+0.08,(from+to)/2,width,0.16,to-from),cameraBlockers);
      cameraBlockers.at(-1)!.userData.gtekiCameraTargetOnly=true;
      for(const side of [-1,1])physical(cube(x+side*2.13,y+0.55,(from+to)/2,0.025,1.1,to-from),colliders);
    }
    const directoryBanks = incoming && incoming !== bank ? [incoming, bank] : [bank];
    const { directories, clearsDirectory } = depatoDirectories(ctx, plan, floor.level, directoryBanks.flatMap(({ x, from, to }) => [
      { x: x - 3, z: from - 2, yaw: 0 }, { x: x - 3, z: to + 2, yaw: Math.PI },
    ]), incoming);
    const directoryRowHeight = Math.min(1, 2 / plan.floors.length);
    const directoryTop = 2.3 + 0.475 * directoryRowHeight + 0.0375;
    for (const { x, z } of directories) physical(cube(x,y+directoryTop/2,z,1.56,directoryTop,0.085),colliders);
    const palette = plan.input.floorTreatments?.[floor.level]?.palette;
    const { width:counterWidth, counters, capacity } = depatoFrontages(plan,floor,ctx.bundle,plate.counters,
      (point, width) => {
        const [x, z] = point;
        // A counter body (with its 0.5 m palette offset) and its shopper lane 1.3 ± 0.2 m out stay clear of the channel.
        const across = Math.max(width/2, 1.3);
        return (!roof || x > -104 || z < -105 || z > -79) && clearsDirectory(point, width) &&
          !reserved?.overlaps(x-1.6,x+1.6,z-across,z+across) && !stairwell?.overlaps(x-1.6,x+1.6,z-across,z+across);
      });
    // Authored bays (Tobu 1F) skip that filter, so refuse any that reach the stairwell instead of moving them.
    const across=Math.max(counterWidth/2,1.3);
    if(stairwell && counters.some(({x,z})=>stairwell.overlaps(x-1.6,x+1.6,z-across,z+across)))
      throw new Error(`Tobu ${floor.level} counters or shopper lanes reach the JR Metropolitan stairwell`);
    for(const {x,z,facing} of counters) physical(cube(x-(palette?facing*0.5:0),y+0.475,z,palette?2.1:1.1,0.95,counterWidth),colliders);
    if(lift && (floor.level===lift.entrance || lift.destinations.includes(floor.level))){
      const destinations=floor.level===lift.entrance?lift.destinations:[lift.entrance];
      destinations.forEach((level,i)=>{
        const x=lift.x+(i-(destinations.length-1)/2)*1.12;
        interactables.push({id:`${plan.input.store.id}-lift-${floor.level}-${level}`,kind:"lift",layer:"fictional",simulated:true,
          anchor:{x,y,z:lift.z-0.75},radiusM:0.55,steps:[],lift:{level,arrival:{x:lift.x,y:plan.height(level),z:lift.z-2}}});
      });
      physical(cube(lift.x,y+1.1,lift.z,2+(destinations.length-1)*1.12,2.2,0.12),colliders);
    }
    return {floor,index,y,food,clear,floorG,ceilingG,wallG,channel,stairwell,shaft,plate,bank,incoming,outgoing,roof,counters,counterWidth,capacity,directories,directoryBanks,directoryRowHeight,palette};
  });
  const jrLevel=jr && levels.find(l=>l.floor.level===jr.level);
  const jrTop=jrLevel ? levels[jrLevel.index+1]?.y ?? jrLevel.y+jrLevel.clear : -Infinity;
  const jrWell=levels.find(l=>l.stairwell)?.stairwell;
  /** The JR deck, landing and stair top inside the notch, and the stair in its well below, are station, not store. */
  const inJrChannel=({x,y,z}:{x:number;y:number;z:number})=>(Boolean(jr) && y>=jr!.wellFloor && y<jrTop && jr!.inside([x,z])) ||
    (Boolean(jrWell) && y<jrWell!.top && jrWell!.inside([x,z]));
  // Astra dresser hook (apps/web/src/explorer/astraDepato.ts), as in interior.ts: the plan and each floor's display colours, look only.
  root.userData.astraDepato={aisleX:plan.aisleX,stair:{...plan.stair},levels:levels.map(l=>{
    const p=l.palette;
    return {level:l.floor.level,y:l.y,clear:l.clear,rooftop:false,colors:{accent:p?.accent??style[0],trim:p?.accent??style[2],band:p?.band??null,counter:p?retailShell.wall:style[1]},categories:l.floor.tenants.map(t=>t.category??null)};
  })};
  const flights=levels.slice(1).flatMap((upper,i)=>{
    const lower=levels[i]!, {x,from,to}=lower.bank;
    return [-1,1].map(side=>{
      const a=new THREE.Vector3(x+side*0.95,side<0?lower.y:upper.y,from);
      const b=new THREE.Vector3(x+side*0.95,side<0?upper.y:lower.y,to);
      const parts=buildEscalator(a,b,ctx.quality);
      for(const part of parts.filter(p=>p.role)) {
        const g=new THREE.BufferGeometry(); g.setAttribute("position",new THREE.Float32BufferAttribute(part.position,3)); g.computeVertexNormals();
        physical(g,part.role==="walkable"?walkable:colliders,part.walkableOnly===true);
        if(part.role==="walkable"){
          const mesh=walkable.at(-1)!; mesh.userData.gteki_role="escalator"; connectorRoot.add(mesh);
        }
      }
      // The shared family supplies steps, skirts, glass and rubber. Yellow nosings are store-neutral.
      return {lower:i,upper:i+1,a,b,parts};
    });
  });
  const bridges:T.BufferGeometry[]=[];
  for(const e of plan.input.entrances){
    const n=ctx.bundle.nodes.find(n=>n.id===e.outsideNode)!;
    const a=new THREE.Vector3(...ctx.enuToRenderer({...n.position,z:n.position.z!})), b=new THREE.Vector3(e.point[0],plan.height(e.level),e.point[1]);
    // Overlap the footprint: an entrance point rounded off the sloping edge must not leave a floor crack.
    b.add(new THREE.Vector3(b.x-a.x,0,b.z-a.z).normalize().multiplyScalar(0.5));
    const normal=new THREE.Vector3(b.z-a.z,0,a.x-b.x).normalize().multiplyScalar(2);
    const corners=[a.clone().add(normal),a.clone().sub(normal),b.clone().sub(normal),b.clone().add(normal)];
    const g=new THREE.BufferGeometry();g.setAttribute("position",new THREE.Float32BufferAttribute([0,1,2,0,2,3].flatMap(i=>corners[i]!.toArray()),3));g.computeVertexNormals();
    physical(g.clone(),walkable);bridges.push(g);
  }
  let geometries:T.BufferGeometry[]=[], materials:T.Material[]=[], textures:T.Texture[]=[];
  let groups:T.Group[]=[], shells:T.Mesh[][]=[], landingGroups:T.Group[]=[], flightGroups:T.Group[]=[], loaded=false;
  let steps:{moving:EscalatorSteps;group:T.Group}[]=[];
  let avatar:{x:number;y:number;z:number}|null=null;
  const atlasPx=2048;
  let crowds:(ReturnType<typeof buildCrowd>|null)[]=[];
  const retailContact=storeContact();
  const retain=<G extends T.BufferGeometry>(g:G)=>{geometries.push(g);return g;};
  const basic=(color:string)=>{const m=new THREE.MeshBasicMaterial({color,side:THREE.DoubleSide,fog:false});materials.push(m);return m;};
  const standard=(color:string,roughness:number,emissive=0)=>{
    const m=new THREE.MeshStandardMaterial({color,roughness,envMap,envMapIntensity:0.8,emissive:color,emissiveIntensity:emissive,side:THREE.DoubleSide,fog:false});materials.push(m);return m;
  };
  const glass=()=>{const m=standard("#b4c4c0",0.32);m.transparent=true;m.opacity=0.28;m.depthWrite=false;m.metalness=0.08;return m;};
  const load=()=>{
    const compactFoodCounters=ctx.quality==="low";
    // Allowed interim baked gradient: same 4.4 m tile as the downlight grid, no runtime pool lights.
    const pixels=new Uint8Array(64*64*4);
    for(let z=0;z<64;z++)for(let x=0;x<64;x++){
      const pool=Math.exp(-((x-32)**2+(z-32)**2)/170), value=0.70+0.30*pool;
      const at=(z*64+x)*4;pixels.set([255*value,252*value,246*value,255],at);
    }
    const pool=new THREE.DataTexture(pixels,64,64);pool.colorSpace=THREE.SRGBColorSpace;pool.wrapS=pool.wrapT=THREE.RepeatWrapping;pool.repeat.set(1/4.4,1/4.4);pool.offset.set(0.5,0.5);pool.needsUpdate=true;textures.push(pool);
    const counterMat=basic("#e6ddcd"), glassMat=glass(), bronze=standard(LANDMARK_FACADE.F4_darkBronze,0.5,0.12), glow=basic(LANDMARK_STREET_BAND.glow);
    counterMat.color.multiplyScalar(0.9);
    // Tobu's food-hall kiosks carry merchandise by their own directory category (tobu-display.ts): one more draw
    // on a food floor, off the phone tier, whose arrival budget stays as it was. 2F-10F share the material (tobu-wares.ts).
    const goodsMat=tobu&&!compactFoodCounters?tobuDisplayMaterial(THREE,envMap):null;
    if(goodsMat)materials.push(goodsMat);
    const boards=levels.map(l=>({ja:`${plan.input.store.name.ja} ${l.floor.level}`,en:l.floor.label.en}));
    const directoryStart=boards.length;
    boards.push(...levels.map(({floor:f,capacity:{gap,incomplete}})=>({
      ja:`${f.level} ${f.label.ja}`+(gap?` / 未配置 ${gap} 件`:""),
      en:`${f.level} ${f.label.en}`+(gap?` / ${gap} without bays`:"")+(incomplete?" / Directory incomplete":""),
    })));
    const liftStart=boards.length;
    if(lift)boards.push(...[...lift.destinations,lift.entrance].map(level=>({ja:`1番地 エレベーター ${level}`,en:`No. 1 lift • ${level}`})));
    const roofRow=boards.length;
    if(levels.some(l=>l.roof))boards.push({ja:"8F 屋上 スカイデッキ広場",en:"8F Sky Deck"});
    // Directory-zone plaques for the 1F arrival bays (tobu-arrival.ts): grouping is sourced, placement is schematic.
    const retailEntry=tobu?levels.find(l=>l.floor.level==="1F"):undefined, plaques=retailEntry?tobuZonePlaques(retailEntry.floor.tenants):[];
    const plaqueStart=boards.length;boards.push(...plaques);
    const fontPx=18, rowHeight=40;
    const canvas=typeof document!=="undefined"?document.createElement("canvas"):null;
    const slots:{x:number;y:number;width:number;height:number}[]=[];
    let atlas:T.CanvasTexture|null=null;
    const parcoB1Row=plan.input.store.id==="ikebukuro-parco" ? levels.findIndex(l=>l.floor.level==="B1") : -1;
    if(canvas){
      canvas.width=canvas.height=atlasPx;const paint=canvas.getContext("2d")!;
      paint.fillStyle="#EFE9DD";paint.fillRect(0,0,atlasPx,atlasPx);paint.textAlign="center";
      let x=0,y=0,lineHeight=0;
      boards.forEach((b,i)=>{
        const nameBoard=i<directoryStart, large=i===parcoB1Row;
        const directory=lift && (nameBoard || i>=directoryStart);
        const px=large?36:directory?18:fontPx, height=large?80:directory?40:rowHeight;
        paint.font=`600 ${px}px "GTEki Sign JP"`;const ja=paint.measureText(b.ja).width;
        paint.font=`600 ${px*LANDMARK_SIGN.enScale}px "GTEki Sign JP"`;const en=paint.measureText(b.en).width;
        const width=Math.min(atlasPx,Math.ceil(Math.max(ja,en))+rowHeight*0.3);
        if(x+width>atlasPx){x=0;y+=lineHeight;lineHeight=0;}
        if(y+height>atlasPx)throw new Error(`Department-store board atlas exceeds ${atlasPx}px: ${plan.input.store.id}`);
        slots.push({x,y,width,height});lineHeight=Math.max(lineHeight,height);const door=nameBoard;
        paint.fillStyle=door?LANDMARK_SIGN.band:"#EFE9DD";paint.fillRect(x,y,width,height);paint.fillStyle=door?LANDMARK_SIGN.letters:LANDMARK_SIGN.band;
        paint.font=`600 ${px}px "GTEki Sign JP"`;paint.fillText(b.ja,x+width/2,y+height/2,width-rowHeight*0.3);
        paint.font=`600 ${px*LANDMARK_SIGN.enScale}px "GTEki Sign JP"`;paint.fillText(b.en,x+width/2,y+height*0.825,width-rowHeight*0.3);
        x+=width;
      });
      atlas=new THREE.CanvasTexture(canvas);atlas.colorSpace=THREE.SRGBColorSpace;textures.push(atlas);
    } else {
      boards.forEach(() => slots.push({x:0,y:0,width:80,height:40}));
    }
    const boardMaterial=basic("#ffffff");boardMaterial.map=atlas;boardMaterial.side=THREE.FrontSide;
    const instance=(group:T.Group,g:T.BufferGeometry,m:T.Material,positions:{x:number;y:number;z:number;scale?:[number,number,number]}[])=>{
      retain(g);const mesh=new THREE.InstancedMesh(g,m,positions.length),matrix=new THREE.Matrix4();
      positions.forEach((p,i)=>{matrix.compose(new THREE.Vector3(p.x,p.y,p.z),new THREE.Quaternion(),new THREE.Vector3(...(p.scale??[1,1,1])));mesh.setMatrixAt(i,matrix);});mesh.computeBoundingSphere();group.add(mesh);return mesh;
    };
    const matteNormal=new THREE.MeshNormalMaterial({side:THREE.DoubleSide,blending:THREE.NoBlending,transparent:true,opacity:0});
    matteNormal.allowOverride=false;
    materials.push(matteNormal);
    const matte=(mesh:T.Mesh)=>{depthTwins.push({mesh,twin:matteNormal,original:mesh.material as T.Material});return mesh;};
    for(const l of levels){
      const {bounds,footprint,contains}=l.plate, {x:aisleX}=l.bank;
      const {counters,counterWidth,index:label}=l;
      const group=new THREE.Group(), landing=new THREE.Group();groups.push(group);landingGroups.push(landing);root.add(group,landing);
      const fm=basic("#d6cfc2");fm.map=pool;
      const floorPositions=l.floorG.getAttribute("position");
      l.floorG.setAttribute("uv",new THREE.Float32BufferAttribute(Array.from({length:floorPositions.count},(_,i)=>[floorPositions.getX(i),floorPositions.getZ(i)]).flat(),2));
      const shell=[l.ceilingG.clone(),l.wallG.clone()];
      shell.forEach((g,i)=>{
        const positions=g.getAttribute("position"), normals=g.getAttribute("normal"), colors:number[]=[];
        for(let v=0;v<positions.count;v++){
          // Keep the concourse-facing portal wall at its original station value.
          const stationSide=i===1 && positions.getZ(v)<bounds.front && normals.getZ(v)<-0.9;
          const c=new THREE.Color(i===0?"#fff2dc":stationSide?"#9daaa7":"#776c60");colors.push(c.r,c.g,c.b);
        }
        g.setAttribute("color",new THREE.Float32BufferAttribute(colors,3));
      });
      // Finish the slab's well reveals between the lower ceiling and upper floor.
      if(l.outgoing){
        const top=levels[l.index+1]!.y,bottom=l.y+l.clear,h=top-bottom,{x,from,to,width}=l.outgoing;
        const reveals=[...[-1,1].map(side=>cube(x+side*(width/2+0.04),(top+bottom)/2,(from+to)/2,0.08,h,to-from)),
          ...[from-0.04,to+0.04].map(z=>cube(x,(top+bottom)/2,z,width+0.16,h,0.08))];
        for(const g of reveals){const c=new THREE.Color("#c1b9aa");g.setAttribute("color",new THREE.Float32BufferAttribute(Array.from({length:g.getAttribute("position").count},()=>[c.r,c.g,c.b]).flat(),3));shell.push(g);}
      }
      const shellG=retain(mergeGeometries(shell));shell.forEach(g=>g.dispose());const shellMat=basic("#ffffff");shellMat.vertexColors=true;
      shellMat.fog=false; // The station's 90 m fog must not turn the aisle end walls black.
      // Both store shells remain visible through the well and behind the landing camera.
      const floorMesh=matte(new THREE.Mesh(l.floorG,fm)),shellMesh=new THREE.Mesh(shellG,shellMat);
      floorMesh.name=`retail-floor-${l.floor.level}`;shellMesh.name=`retail-shell-${l.floor.level}`;
      // The channel takes the JR deck and canopy finishes from scene/rail/jr.ts, not the retail shell.
      const channel=l.channel?[matte(new THREE.Mesh(l.channel.slab,basic("#b6b1a2"))),new THREE.Mesh(l.channel.lid,basic("#c6c9c4"))]:[];
      channel.forEach((mesh,i)=>{mesh.name=`jr-reservation-${i?"ceiling":"floor"}-${l.floor.level}`;});
      const shaft=l.shaft?[new THREE.Mesh(l.shaft,Object.assign(basic("#ffffff"),{vertexColors:true}))]:[];
      shaft.forEach(mesh=>{
        mesh.name=`jr-stairwell-${l.floor.level}`;
        if(l.floor.level==="1F" && l.stairwell)finishTobuCore(THREE,mesh,l.stairwell);
      });
      shells.push([floorMesh,shellMesh,...channel,...shaft]);
      root.add(floorMesh,shellMesh,...channel,...shaft);
      const arrival=l.incoming??l.bank;
      const pad=cube(arrival.x,l.y-0.035,arrival.to+1,5,0.07,2);retain(pad);landing.add(matte(new THREE.Mesh(pad,fm)));
      const discs:{x:number;y:number;z:number}[]=[];
      for(let z=Math.ceil(bounds.front/4.4)*4.4;z<bounds.back;z+=4.4)for(let x=Math.ceil(bounds.left/4.4)*4.4;x<bounds.right;x+=4.4){
        const sky=l.roof && x>l.roof[0]![0] && x<l.roof[2]![0] && z>l.roof[0]![1] && z<l.roof[2]![1];
        if(!sky && contains([x,z]) && !(Math.abs(x-l.bank.x)<2.3 && z>l.bank.from && z<l.bank.to) && !l.stairwell?.overlaps(x-0.12,x+0.12,z-0.12,z+0.12))discs.push({x,y:l.y+l.clear-0.025,z});
      }
      instance(group,compactFoodCounters?new THREE.CircleGeometry(0.12,8).rotateX(Math.PI/2):new THREE.CylinderGeometry(0.12,0.12,0.025,8),glow,discs).name=`retail-downlights-${l.floor.level}`;
      if(counters.length){
        const display=buildFrontageDisplay(THREE,style,l.floor,l.y,l.clear,counterWidth,counters,Boolean(l.palette)&&compactFoodCounters,l.palette);
        retain(display.geometry);materials.push(display.material);display.name=`retail-display-${l.floor.level}`;group.add(display);
        // Only the plain food counters (no palette, showcase or bay treatment) have the top and back board it stocks.
        const stock=goodsMat&&!l.palette&&l.floor.category!=="restaurants"?
          (l.food?buildTobuDisplay:buildTobuWares)(THREE,goodsMat,l.floor.level,l.floor.tenants,l.y,counterWidth,counters):null;
        if(stock){retain(stock.geometry);group.add(stock);}
        if(tobu&&compactFoodCounters&&l.floor.level==="1F")display.userData.phoneCases={counters};
        // The 1F jewellery bays take busts, ring trays and lit cases over their low vitrines (tobu-jewels.ts): two draws.
        if(tobu&&!compactFoodCounters&&l.floor.level==="1F")for(const mesh of buildTobuJewels(THREE,l.floor.level,l.floor.tenants,l.y,counters,envMap)){
          retain(mesh.geometry);materials.push(mesh.material);group.add(mesh);
        }
      }
      const accents:T.BufferGeometry[]=[], detail:T.BufferGeometry[]=[], frames:T.BufferGeometry[]=[], signs:T.BufferGeometry[]=[], glassPieces:T.BufferGeometry[]=[], bays:T.BufferGeometry[]=[], lit:T.BufferGeometry[]=[];
      // Repeated shallow bays and a warm cove frame the main aisle without runtime lights.
      if(!plan.input.entrances.some(e=>e.inward)) {
      for(const axis of [0,1] as const){
        const cross=axis===0?1:0, lo=axis===0?plan.bounds.front:plan.bounds.left, hi=axis===0?plan.bounds.back:plan.bounds.right;
        for(let v=Math.ceil(lo/4.4)*4.4-2.2;v<hi;v+=4.4){
          if(v<=lo)continue;
          const ends=footprint.flatMap((a,i)=>{
            const b=footprint[(i+1)%footprint.length]!;
            return (a[cross]<=v&&b[cross]>v)||(b[cross]<=v&&a[cross]>v)?[a[axis]+(b[axis]-a[axis])*(v-a[cross])/(b[cross]-a[cross])]:[];
          }).sort((a,b)=>a-b);
          for(let i=0;i<ends.length;i+=2){
            const from=ends[i]!,to=ends[i+1]!, cut=axis===0?[plan.stair.x-plan.stair.width/2,plan.stair.x+plan.stair.width/2]:[plan.stair.from,plan.stair.to];
            const overWell=axis===0?v>plan.stair.from&&v<plan.stair.to:Math.abs(v-plan.stair.x)<plan.stair.width/2;
            const spans=l.index+1<levels.length&&overWell?[[from,Math.min(to,cut[0]!)],[Math.max(from,cut[1]!),to]]:[[from,to]];
            for(const [a,b] of spans)if(b!>a!)bays.push(cube(axis===0?(a!+b!)/2:v,l.y+l.clear-0.08,axis===0?v:(a!+b!)/2,axis===0?b!-a!:0.1,0.16,axis===0?0.1:b!-a!));
          }
        }
      }
      for(const side of [-1,1])for(const [from,to] of [[plan.bounds.front+0.5,plan.stair.from],[plan.stair.to,plan.bounds.back-0.5]]){
        bays.push(cube(plan.aisleX+side*1.6,l.y+l.clear-0.18,(from!+to!)/2,0.18,0.36,to!-from!));
        lit.push(cube(plan.aisleX+side*1.48,l.y+l.clear-0.13,(from!+to!)/2,0.08,0.05,to!-from!));
      }
      }
      const board=(x:number,y:number,z:number,row:number,yaw=0,width=3.8,height=0.6,backText=true)=>{
        // The B1 approach sees PARCO's header at a steep angle from the guide.
        const slot=slots[row]!, labelHeight=height*(row===parcoB1Row?0.9:0.6);
        const labelWidth=slot.width/slot.height*labelHeight, scale=Math.min(1,(width-0.1)/labelWidth);
        for(const face of backText?[0,1,-1]:[0,1]){
          const text=face!==0;
          const g=new THREE.PlaneGeometry(text?labelWidth*scale:width,text?labelHeight*scale:height).toNonIndexed(),uv=g.getAttribute("uv");
          for(let i=0;i<uv.count;i++){
            uv.setX(i,(slot.x+(text?uv.getX(i)*slot.width:1))/atlasPx);
            uv.setY(i,1-(slot.y+(text?(1-uv.getY(i))*slot.height:1))/atlasPx);
          }
          g.rotateY(yaw+(face<0?Math.PI:0));g.translate(x+Math.sin(yaw)*face*0.002,y,z+Math.cos(yaw)*face*0.002);signs.push(g);
        }
      };
      const fascia=l.y+fasciaHeight(l.clear);
      const showcaseFascia=l.palette?l.y+fasciaHeight(l.clear,true):fascia;
      for(const sign of buildTenantSigns(THREE,l.floor.level,fascia,counterWidth,counters,l.floor.tenants,showcaseFascia)){
        retain(sign.geometry);materials.push(sign.material);
        if(sign.material.map)textures.push(sign.material.map);
        group.add(sign);
      }
      for(const e of plan.input.entrances.filter(e=>e.level===l.floor.level)){
        if(e.inward){
          const [nx,nz]=e.inward,yaw=Math.atan2(nx,nz),tx=nz,tz=-nx;
          board(e.point[0],l.y+2.45,e.point[1],label,yaw,3.8,0.6);
          accents.push(cube(e.point[0],l.y+2.76,e.point[1],4,0.12,0.3,yaw));
          for(const side of [-1,1]){
            frames.push(cube(e.point[0]+tx*side*1.85,l.y+1.35,e.point[1]+tz*side*1.85,0.08,2.7,0.3,yaw));
            glassPieces.push(cube(e.point[0]+nx*0.65+tx*side*1.8,l.y+1.3,e.point[1]+nz*0.65+tz*side*1.8,0.025,2.6,1.3,yaw));
          }
          continue;
        }
        const front=e.point[1]===plan.bounds.front,yaw=front?0:Math.PI/2;
        board(e.point[0],l.y+2.45,e.point[1],label,yaw,3.8,0.6);
        // Identical bronze lintel/reveals on every entrance, inside and outside.
        accents.push(cube(e.point[0],l.y+2.76,e.point[1],front?4:0.3,0.12,front?0.3:4));
        // Bronze double doorway; clear centre remains walkable in either direction.
        for(const side of [-1,1])frames.push(cube(e.point[0]+(front?side*1.85:0),l.y+1.35,e.point[1]+(front?0:side*1.85),front?0.08:0.3,2.7,front?0.3:0.08));
        // Glazed leaves stand open against the jambs, never across the walk line.
        for(const side of [-1,1])glassPieces.push(cube(e.point[0]+(front?side*1.8:-0.65),l.y+1.3,e.point[1]+(front?0.65:side*1.8),front?0.025:1.3,2.6,front?1.3:0.025));
      }
      // Non-emissive floor directory.
      for(const { x, z, yaw } of l.directories){
        const rowHeight=l.directoryRowHeight;
        plan.floors.forEach((_,i)=>board(x,l.y+2.3-i*rowHeight,z!,directoryStart+i,yaw!,1.56,0.95*rowHeight,!tobu));
        const bottom=2.3-(plan.floors.length-1)*rowHeight-0.475*rowHeight;
        for(const side of [-1,1])frames.push(cube(x+side*0.75,l.y+bottom/2,z!,0.055,bottom,0.08));
        accents.push(cube(x,l.y+2.3+0.475*rowHeight,z!,1.56,0.075,0.085));
        const underline=l.y+2.3-(l.index+0.25)*rowHeight;
        if(tobu){
          const top=2.3+0.475*rowHeight, front=Math.cos(yaw!);
          // Close the gaps behind the plates, with the lower rail projecting past the back.
          detail.push(cube(x,l.y+(top+bottom)/2,z!-front*0.02,1.56,top-bottom,0.024));
          frames.push(cube(x,l.y+bottom+0.02,z!,1.52,0.04,0.13));
        }else frames.push(cube(x,underline,z!+0.01,1.52,0.025,0.025));
      }
      // Place the Tobu sign in the diagonal walk off the up escalator, below the HUD.
      const seibuB2=plan.input.store.id==="seibu-ikebukuro" && l.floor.level==="B2";
      for(const bank of l.directoryBanks){
        const tobuB1=tobu && l.floor.level==="B1";
        const signZ=tobuB1?bounds.back-0.5:bank.to+(seibuB2?6:5);
        if(tobuB1)board(bank.x,l.y+l.clear-0.48,signZ,label,Math.PI,3.4,0.45,false);
        else if(tobu && l.index>=3)board(bank.x+3.3,l.y+2.45,bank.to+7.2,label,0,3.4,0.45);
        else board(bank.x,l.y+l.clear-(seibuB2?0.83:0.48),signZ,label,0,3.4,0.45);
        accents.push(cube(bank.x,l.y+l.clear-0.24,signZ,3.4,0.08,0.075));
      }
      if(l.incoming){
        const {x,from,to}=l.incoming;
        for(const side of [-1,1])glassPieces.push(cube(x+side*2.13,l.y+0.55,(from+to)/2,0.025,1.1,to-from));
      }
      if(lift && (l.floor.level===lift.entrance || lift.destinations.includes(l.floor.level))){
        const entrance=l.floor.level===lift.entrance, doors=entrance?lift.destinations.length:1;
        for(let i=0;i<doors;i++){
          const x=lift.x+(i-(doors-1)/2)*1.12;
          frames.push(cube(x,l.y+1.1,lift.z,1.1,2.2,0.12));
          detail.push(cube(x,l.y+1.02,lift.z-0.065,0.009,2.04,0.01));
          board(x,l.y+2.4,lift.z-0.07,liftStart+(entrance?i:lift.destinations.length),Math.PI,1.1,0.38);
        }
      }
      // Restrained plaques hang above the fascias (no collider), parallel to their bays, in the existing atlas draw.
      if(l===retailEntry)plaques.forEach((p,i)=>{board(p.x,l.y+l.clear-0.42,p.z,plaqueStart+i,p.facing*Math.PI/2,1.2,0.34);accents.push(cube(p.x,l.y+l.clear-0.235,p.z,0.06,0.03,1.2));});
      if(l.roof){
        const [[left,front],,[right,back]]=l.roof as [PlanPoint,PlanPoint,PlanPoint,PlanPoint];
        const deck=retain(cube((left+right)/2,l.y,(front+back)/2,right-left,0.025,back-front));
        group.add(new THREE.Mesh(deck,basic("#aa9a85")));
        board((left+right)/2,l.y+2.2,front,roofRow,0,3.4,0.5);
      }
      if(bays.length){const g=retain(mergeGeometries(bays));bays.forEach(g=>g.dispose());group.add(new THREE.Mesh(g,basic("#e5d9c4")));}
      if(accents.length){const g=retain(mergeGeometries(accents));accents.forEach(g=>g.dispose());const mesh=new THREE.Mesh(g,basic(style[0]));mesh.name=`retail-board-${l.floor.level}-trim`;group.add(mesh);}
      if(lit.length){const g=retain(mergeGeometries(lit));lit.forEach(g=>g.dispose());group.add(new THREE.Mesh(g,glow));}
      // Browsing shoppers on the counter-side lanes, one per safe stretch, spaced and clear of circulation, the JR notch
      // and the Metropolitan stairwell (retail-shoppers.ts). Phones keep their cap of 4 and no contact texture. Every floor
      // keeps someone: where no lane fits (the tower plates) a window shopper stands at a real counter (keepPresence).
      const crowd=buildRetailShoppers(THREE,retailStretches({counters,aisleX,y:l.y,cap:ctx.quality==="low"?4:8,keepPresence:true,contains,supports:(x,z)=>contains([x,z]),
        obstacles:colliderBoxes(colliders,l.y),...retailReservations(plan,l.floor.level,ctx.bundle),
        blocked:(x0,x1,z0,z1)=>(jr?.level===l.floor.level&&jr.overlaps(x0,x1,z0,z1))||Boolean(l.stairwell?.overlaps(x0,x1,z0,z1))}),
        envMap??null,ctx.quality==="low"?undefined:retailContact.get);
      crowds.push(crowd);if(crowd)group.add(crowd.group);
      if(detail.length){const g=mergeGeometries(detail);retain(g);detail.forEach(g=>g.dispose());group.add(new THREE.Mesh(g,counterMat));}
      if(frames.length){const g=mergeGeometries(frames);retain(g);frames.forEach(g=>g.dispose());const mesh=new THREE.Mesh(g,bronze);mesh.name=`retail-board-${l.floor.level}-frame`;group.add(mesh);}
      if(glassPieces.length){const g=mergeGeometries(glassPieces);retain(g);glassPieces.forEach(g=>g.dispose());group.add(new THREE.Mesh(g,glassMat));}
      if(signs.length){const g=mergeGeometries(signs);retain(g);signs.forEach(g=>g.dispose());const mesh=new THREE.Mesh(g,boardMaterial);mesh.name=`retail-board-${l.floor.level}-atlas`;group.add(mesh);}
    }
    for(const lower of levels.slice(0,-1)){
      const pair=flights.filter(f=>f.lower===lower.index);
      const group=new THREE.Group();flightGroups.push(group);root.add(group);
      const solids:T.BufferGeometry[]=[], glasses:T.BufferGeometry[]=[];
      for(const flight of pair)for(const p of flight.parts.filter(p=>!p.walkableOnly&&!p.soffit&&p.material!=="escStep")){
        const g=new THREE.BufferGeometry();g.setAttribute("position",new THREE.Float32BufferAttribute(p.position,3));g.setAttribute("normal",new THREE.Float32BufferAttribute(p.normal,3));
        const finish={tread:"#30383c",riser:"#30383c",nosing:"#f2c94c",escStep:"#30383c",rubber:"#2d3032",escTruss:"#a6b2b5",steel:"#889fa4",glass:"#b4ccd1",light:"#ffe0a1",lampOk:"#89a37b",lampNo:"#b27565"}[p.material];
        const c=new THREE.Color(finish),colors=Array.from({length:p.position.length/3},()=>[c.r,c.g,c.b]).flat();
        g.setAttribute("color",new THREE.Float32BufferAttribute(colors,3));(p.material==="glass"?glasses:solids).push(g);
      }
      // Closely spaced steel panel joints finish the underside, rather than isolated light rectangles.
      for(const flight of pair){
        const dz=flight.b.z-flight.a.z,dy=flight.b.y-flight.a.y,angle=Math.atan2(dy,dz),length=Math.hypot(dz,dy);
        for(let d=0.6;d<length;d+=0.9){
          const g=new THREE.BoxGeometry(1.5,0.018,0.025).toNonIndexed();g.rotateX(-angle);
          g.translate(flight.a.x,flight.a.y+Math.sin(angle)*d-1.15*Math.cos(angle)**2,flight.a.z+Math.cos(angle)*d+1.15*Math.cos(angle)*Math.sin(angle));
          g.deleteAttribute("uv");const c=new THREE.Color("#72878b");g.setAttribute("color",new THREE.Float32BufferAttribute(Array.from({length:g.getAttribute("position").count},()=>[c.r,c.g,c.b]).flat(),3));solids.push(g);
        }
      }
      let bindSteps:((position:T.BufferAttribute)=>void)|undefined;
      const escalators=pair;
      if(escalators.length){
        const runs=escalators.map(f=>({from:f.a,to:f.b}));
        let moving:EscalatorSteps;
        if(ctx.quality==="low"){const low=solidSteps(THREE,runs,1.12);solids.push(low.geometry);bindSteps=low.bind;moving=low;}
        else{const high=buildEscalatorSteps(THREE,runs,1.12);high.mesh.name=`retail-steps-${lower.floor.level}`;group.add(high.mesh);moving=high;}
        steps.push({moving,group});ctx.movingSteps?.add(moving);
      }
      const solid=mergeGeometries(solids),glassG=mergeGeometries(glasses);bindSteps?.(solid.getAttribute("position") as T.BufferAttribute);retain(solid);retain(glassG);solids.forEach(g=>g.dispose());glasses.forEach(g=>g.dispose());
      const steel=basic("#ffffff");steel.vertexColors=true;const finishMesh=new THREE.Mesh(solid,steel);finishMesh.name=`retail-escalators-${lower.floor.level}`;
      group.add(finishMesh,new THREE.Mesh(glassG,glassMat));
    }
    bridges.forEach((g,i)=>groups[levels.findIndex(l=>l.floor.level===plan.input.entrances[i]!.level)]!.add(new THREE.Mesh(g,basic("#bdb5a7"))));
    root.userData.depato={atlasPx,boardContrast:10.625628349541163,floorRoughness:[0.85,0.85],clearHeights:levels.map(l=>l.clear),drawCallsPerFloor:groups.map((g,i)=>g.children.length+(ctx.quality==="low"?2:3)*levels.slice(0,-1).filter(l=>l.index===i||l.index+1===i).length),font:'GTEki Sign JP',jaCapHeightM:0.15,capacity:levels.map(l=>l.capacity)};
  };
  const unload=()=>{for(const {moving} of steps){ctx.movingSteps?.delete(moving);moving.dispose();}steps=[];depthTwins.length=0;crowds.forEach(c=>c?.dispose());crowds=[];retailContact.dispose();root.clear();geometries.forEach(g=>g.dispose());materials.forEach(m=>m.dispose());textures.forEach(t=>t.dispose());geometries=[];materials=[];textures=[];groups=[];shells=[];landingGroups=[];flightGroups=[];loaded=false;};
  const loadVisuals=guardDepatoLoad(root.name,load,unload);
  const occupies = ({x,y,z}:NonNullable<typeof avatar>) =>
    plan.contains([x,z]) && y>=levels[0]!.y-1 && y<=levels.at(-1)!.y+levels.at(-1)!.clear && !inJrChannel({x,y,z});
  const entranceDistance = ({x,y,z}:NonNullable<typeof avatar>) =>
    Math.min(...plan.input.entrances.map(e=>Math.hypot(x-e.point[0],z-e.point[1],y-plan.height(e.level))));
  return {root,connectorRoot,walkable,colliders,cameraBlockers,interactables,occupies,entranceDistance,setAvatar(p:typeof avatar){avatar=p;},
    update(camera:T.Camera,dt=0,elapsed=0,active=true){
      if(!active){if(loaded)unload();return;}
      const cameraP=camera.getWorldPosition(new THREE.Vector3()),p=avatar??{x:cameraP.x,y:cameraP.y-2,z:cameraP.z};
      const near=(plan.contains([p.x,p.z]) && p.y>=levels[0]!.y-1 && p.y<=levels.at(-1)!.y+levels.at(-1)!.clear) || plan.input.entrances.some(e=>Math.hypot(p.x-e.point[0],p.z-e.point[1],p.y-plan.height(e.level))<40);
      if(!near){if(loaded)unload();return;}
      if(!loaded){loaded=loadVisuals();if(!loaded)return;}
      let floor=0;for(const l of levels)if(l.y<=p.y+0.2)floor=l.index;
      groups.forEach((g,i)=>{g.visible=i===floor;if(g.visible)crowds[i]?.update(dt,elapsed);});landingGroups.forEach(g=>g.visible=false);
      const riding=p.y>levels[floor]!.y+0.25 && floor+1<levels.length;
      if(riding)landingGroups[floor+1]!.visible=true;
      if(plan.input.upperBank)shells.forEach((meshes,i)=>meshes.forEach(mesh=>{mesh.visible=Math.abs(i-floor)<=1;}));
      flightGroups.forEach((g,i)=>g.visible=i===floor || i+1===floor);
      for(const {moving,group} of steps)if(group.visible)moving.update(elapsed);
    },
    dispose(){unload();for(const g of physicalGeometry)g.dispose();for(const l of levels){l.floorG.dispose();l.ceilingG.dispose();l.wallG.dispose();l.channel?.slab.dispose();l.channel?.lid.dispose();l.shaft?.dispose();}bridges.forEach(g=>g.dispose());collisionMaterial.dispose();},
  };
}
