// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors

import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { assertPathWithinStore, ensurePrivateStore, writeJson } from './common.js';
import { MARKERS } from './floor-ocr-score.js';
import { LANDING_LIMITS as limits, stationGround, type Part } from './station-ground.js';
import { auditVertical, stationInput, verticalModel } from './station-vertical.js';

type Point = { x:number; y:number; z:number };
type Foot = { x:number; y:number; z:number|null };
const {snapM,epsM}=limits;
const cross=(a:Point,b:Point,c:Foot)=>(b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x);
const between=(a:Point,b:Point,t:number)=>({x:a.x+t*(b.x-a.x),y:a.y+t*(b.y-a.y),z:a.z+t*(b.z-a.z)});

// Clip the actual triangle to the foot's height band before measuring the horizontal gap.
// A ramp can meet the band well inside the face, even with no vertex in the band.
function clip(poly:Point[],z:number,above:boolean) {
  const result:Point[]=[];
  poly.forEach((a,i)=>{
    const b=poly[(i+1)%poly.length];
    const inside=(p:Point)=>above ? p.z>=z : p.z<=z;
    if (inside(a)) result.push(a);
    if (inside(a)!==inside(b)) result.push(between(a,b,(z-a.z)/(b.z-a.z)));
  });
  return result;
}

function boundaryDistance(p:Foot,poly:Point[]) {
  let best=Infinity;
  poly.forEach((a,i)=>{
    const b=poly[(i+1)%poly.length], dx=b.x-a.x, dy=b.y-a.y;
    const t=((p.x-a.x)*dx+(p.y-a.y)*dy)/(dx*dx+dy*dy || 1);
    const q=between(a,b,Math.max(0,Math.min(1,t)));
    best=Math.min(best,Math.hypot(p.x-q.x,p.y-q.y));
  });
  return best;
}

export function landingSurvey(parts:Part[]) {
  const ground=stationGround(parts);
  const floors=parts.filter(p=>p.kind==='floor');
  const bare=stationGround(floors);
  const faces:{poly:Point[]; area:number; grade:number; low:number; high:number; mesh:number; triangle:number}[]=[];
  let west=Infinity,east=-Infinity,south=Infinity,north=-Infinity;
  for (const [mesh,{kind,positions,indices}] of parts.entries()) {
    if (kind!=='floor') continue;
    const point=(i:number)=>{
      const k=3*indices[i];
      return {x:positions[k],y:-positions[k+2],z:positions[k+1]};
    };
    for (let i=0;i<indices.length;i+=3) {
      const a=point(i),b=point(i+1),c=point(i+2), area=cross(a,b,c);
      if (!area) continue;
      const dx=((b.z-a.z)*(c.y-a.y)-(c.z-a.z)*(b.y-a.y))/area;
      const dy=((b.x-a.x)*(c.z-a.z)-(c.x-a.x)*(b.z-a.z))/area;
      const grade=Math.hypot(dx,dy);
      const poly=[a,b,c], heights=poly.map(p=>p.z);
      for (const p of poly) {
        west=Math.min(west,p.x); east=Math.max(east,p.x);
        south=Math.min(south,p.y); north=Math.max(north,p.y);
      }
      faces.push({poly,area,grade,low:Math.min(...heights),high:Math.max(...heights),
        mesh,triangle:i/3});
    }
  }
  return (p:Foot)=>{
    const {x,y,z}=p;
    const hits:{heightM:number; grade:number; mesh:number; triangle:number}[]=[];
    let planGap=Infinity, coverageGap=Infinity;
    for (const {poly,area,low,high,grade,mesh,triangle} of faces) {
      const [a,b,c]=poly;
      const u=cross(c,a,p)/area, v=cross(a,b,p)/area;
      const inside=u>=-1e-9 && v>=-1e-9 && u+v<=1+1e-9;
      const h=a.z+u*(b.z-a.z)+v*(c.z-a.z);
      if (inside) hits.push({heightM:h,grade,mesh,triangle});
      if (coverageGap) coverageGap=inside ? 0 : Math.min(coverageGap,boundaryDistance(p,poly));
      if (z===null || !planGap || grade>limits.grade+limits.gradeEps || high<z-snapM-epsM || low>z+snapM+epsM) continue;
      if (inside && Math.abs(h-z)<=snapM+epsM) planGap=0;
      else planGap=Math.min(planGap,boundaryDistance(p,clip(clip(poly,z-snapM,true),z+snapM,false)));
    }
    hits.sort((a,b)=>a.heightM-b.heightM);
    const surfaces=hits.filter((a,i)=>!i || a.heightM-hits[i-1].heightM>epsM);
    // A hit may snap to a different supporting face. Count the floor actually reached.
    const supportedHeights=surfaces.flatMap(({heightM})=>{
      const foot=ground.stand([x,heightM,-y]);
      return foot ? [foot[1]] : [];
    }).sort((a,b)=>a-b);
    const candidatesM=supportedHeights.filter((h,i)=>!i || h-supportedHeights[i-1]>epsM);
    const nearest=z===null ? undefined : hits.slice().sort((a,b)=>Math.abs(a.heightM-z)-Math.abs(b.heightM-z))[0];
    const deltaM=z===null || !nearest ? null : nearest.heightM-z;
    const supported=z===null ? null : ground.stand([x,z,-y])!==null;
    const outside=x<west || x>east || y<south || y>north;
    const status=supported ? 'supported' : outside ? 'outside' : !hits.length ? 'hole'
      : z===null ? (candidatesM.length>1 ? 'ambiguous' : 'unmeasured')
      : Math.abs(deltaM!)>snapM+epsM ? 'height-gap' : planGap!==0 ? 'slope'
      : bare.stand([x,z,-y]) ? 'obstruction' : 'footprint';
    return {status,supported,deltaM,planGapM:Number.isFinite(planGap)?planGap:null,
      coverageGapM:Number.isFinite(coverageGap)?coverageGap:null,candidatesM,surfaces};
  };
}

export async function stationLandings(dir:string,modelDir:string) {
  const {bundle,identity}=await stationInput(dir);
  const horizontal=bundle.station.origin.hM===null;
  const model=await verticalModel(modelDir,bundle.station,horizontal?'horizontal':'measured');
  const probe=landingSurvey(model.parts);
  const edges=auditVertical(bundle).rows.map(row=>row.current!);
  type End=typeof edges[number]['from'];
  const nodes=new Map<string,End & ReturnType<typeof probe> & {edges:string[]}>();
  function inspect(end:End,id:string) {
    const found=nodes.get(end.id) ?? {...end,...probe(end),edges:[] as string[]};
    found.edges.push(id);
    nodes.set(end.id,found);
    return found;
  }
  const connections=edges.map(({id,mode,direction,closed,from,to,riseM})=>{
    const a=inspect(from,id), b=inspect(to,id);
    // Keep absolute survey candidates separate from graph elevations. Never choose between stacked floors.
    const inferred=(p:typeof a)=>p.z===null ? (p.candidatesM.length===1?p.candidatesM[0]:null) : p.supported?p.z:null;
    const za=inferred(a),zb=inferred(b);
    const ordered=from.operatorId===to.operatorId && from.ordinal!==null && to.ordinal!==null &&
      za!==null && zb!==null && (to.ordinal-from.ordinal)*(zb-za)>0;
    const candidateRiseM=riseM===null && ordered ? zb-za : null;
    return {id,mode,direction,closed,from:a.id,to:b.id,riseM,candidateRiseM};
  });
  const landings=[...nodes.values()].sort((a,b)=>a.id.localeCompare(b.id,'en'));
  const checks=landings.flatMap(p=>p.edges.map(()=>p.supported));
  const summary={connections:connections.length,landings:landings.length,checks:checks.length,
    supported:checks.filter(Boolean).length,rejected:checks.filter(x=>x===false).length,
    missingHeight:checks.filter(x=>x===null).length,candidateRises:connections.filter(e=>e.candidateRiseM!==null).length};
  const report={format:'station-landings/1',...MARKERS,station:identity,model:model.identity,
    limits,summary,connections,landings};
  const store=ensurePrivateStore(),parent=join(store,'out','station-landings');
  await mkdir(parent,{recursive:true});
  await assertPathWithinStore(store,parent);
  const output=await mkdtemp(join(parent,'run-'));
  const page=await readFile(new URL('../station-landings.html',import.meta.url),'utf8');
  await writeJson(join(output,'landings.json'),report);
  await writeFile(join(output,'index.html'),page.replace('/*REPORT*/null',()=>JSON.stringify(report).replaceAll('<','\\u003c')));
  return {output,...MARKERS,...summary};
}
