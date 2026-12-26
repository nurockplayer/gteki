// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors

// Read-only comparison of direct cross-floor edges. A landing can have local graph neighbours
// without being reachable from a station entrance. Neither check grants access.
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { parseHm, parseStationFiles, type Edge, type Node, type StationBundle } from '../../../packages/schema/src/index.ts';
import { assertPathWithinStore, ensurePrivateStore, writeJson } from './common.js';
import { digest } from './floor-ocr.js';
import { MARKERS, readFileJson } from './floor-ocr-score.js';
import { stationGround } from './station-ground.js';
import { readModel } from './station-replay.js';
import { readStationReport } from './station-shells.js';

type Ground = ReturnType<typeof stationGround>;
// Same endpoint tolerances as the station contract. Coordinates are ENU metres, never renderZ.
const tolerance = { horizontalM: 1, verticalM: 0.10 };
const xy = (a: { x:number; y:number }, b: { x:number; y:number }) => Math.hypot(a.x-b.x, a.y-b.y);
const vertical = (e: Edge) => e.mode==='stairs' || e.mode==='escalator' || e.mode==='elevator';

function inventory(b: StationBundle, ground?: Ground) {
  const floors = new Map(b.floors.map(f=>[f.id,f]));
  const nodes = new Map(b.nodes.map(n=>[n.id,n]));
  function landing(n: Node) {
    const { id, floorId, position:{x,y} } = n;
    const { operatorId, ordinal, intermediate } = floors.get(floorId)!;
    const z = b.station.origin.hM===null ? null : n.position.z;
    const supported = !ground || z===null ? null : ground.stand([x,z,-y])!==null;
    return {id,floorId,operatorId,ordinal,intermediate,x,y,z,supported};
  }

  // A non-terminal landing needs an approach on its level. At a mezzanine the
  // next flight can itself be the continuation. Check each allowed direction.
  function incident(id:string, arriving:boolean, self:Edge) {
    const node = nodes.get(id)!;
    if (node.kind==='exit' || node.kind==='platform') return true;
    return b.edges.some(e=>{
      if (e===self || e.closed || (e.from!==id && e.to!==id)) return false;
      if (e.direction==='forward' && (arriving ? e.to : e.from)!==id) return false;
      const other = nodes.get(e.from===id ? e.to : e.from)!;
      return other.floorId===node.floorId || (floors.get(node.floorId)!.intermediate && vertical(e)
        && other.id!==self.from && other.id!==self.to);
    });
  }
  const rows = b.edges.filter(vertical).map(e=>{
    const from=landing(nodes.get(e.from)!), to=landing(nodes.get(e.to)!);
    const {id,mode,direction,closed,paid,crossesFareBoundary,wheelchair,steps,verification,geometryEvidence,accessEvidence}=e;
    const way = (a:string,b:string) => ({from:a,to:b,entry:incident(a,true,e),exit:incident(b,false,e)});
    const directions = closed ? [] : [way(e.from,e.to), ...(direction==='both'?[way(e.to,e.from)]:[])];
    const riseM = from.z===null || to.z===null ? null : to.z-from.z;
    const endpointM = e.geometry ? Math.max(xy(from,e.geometry[0]),xy(to,e.geometry.at(-1)!)) : 0;
    const hours = e.hours?.kind==='window' ? {kind:e.hours.kind,open:e.hours.open,close:e.hours.close,
      days:[...new Set(e.hours.days ?? ['mon','tue','wed','thu','fri','sat','sun'])].sort()} : e.hours?.kind ?? null;
    return {id,mode,from,to,direction,directions,closed,paid,crossesFareBoundary,wheelchair,steps,hours,
      verification,geometryEvidence,accessEvidence,spanM:xy(from,to),riseM,endpointM};
  });
  const sameFloor=rows.filter(e=>e.from.floorId===e.to.floorId);
  const cross=new Map(rows.filter(e=>e.from.floorId!==e.to.floorId).map(e=>[e.id,e]));
  return {sameFloor,cross};
}

type Connection = ReturnType<typeof inventory>['sameFloor'][number];

function unknownAccess(c: Connection) {
  return !c.accessEvidence || (c.verification!=='verified' && c.verification!=='synthetic')
    || [c.paid,c.crossesFareBoundary,c.steps,c.wheelchair].includes(null);
}

// Compare validated windows on the service day, keeping the original notation in the report.
function serviceWindow(hours: Connection['hours']) {
  if (!hours || typeof hours==='string') return hours;
  const open=parseHm(hours.open)!;
  let close=parseHm(hours.close)!;
  while (close<open) close+=1440;
  return {open,close,days:hours.days};
}

function compare(current: Connection, reference: Connection, failures: string[], unknown: string[]) {
  const {from:a,to:b} = current, {from:c,to:d} = reference;
  const swapped = (a.id===d.id && b.id===c.id) || (a.floorId===d.floorId && b.floorId===c.floorId);
  const ends = swapped ? [d,c] : [c,d];
  if (current.direction!==reference.direction || (swapped && current.direction==='forward')) failures.push('direction');
  for (const key of ['mode','paid','crossesFareBoundary','wheelchair','steps','closed','verification'] as const) {
    if (!isDeepStrictEqual(current[key],reference[key])) failures.push(key);
  }
  if (!isDeepStrictEqual(serviceWindow(current.hours),serviceWindow(reference.hours))) failures.push('hours');
  const offsets = [a,b].map((p,i)=>{
    const q=ends[i];
    if (p.floorId!==q.floorId || p.operatorId!==q.operatorId) failures.push('floor');
    if (p.id!==q.id) failures.push('node');
    const horizontalM=xy(p,q), verticalM=p.z===null || q.z===null ? null : Math.abs(p.z-q.z);
    if (horizontalM>tolerance.horizontalM) failures.push('landingXY');
    if (verticalM===null) unknown.push('height');
    else if (verticalM>tolerance.verticalM+1e-9) failures.push('landingZ');
    return {horizontalM,verticalM};
  });
  return {swapped,offsets};
}

export function auditVertical(bundle: StationBundle, baseline?: StationBundle, ground?: Ground) {
  const s=bundle.station, old=baseline?.station;
  if (old && (s.id!==old.id || s.synthetic!==old.synthetic || !isDeepStrictEqual(s.origin,old.origin))) {
    throw new Error('Reference must use the same station and ENU frame');
  }
  const {cross,sameFloor}=inventory(bundle,ground), before=baseline && inventory(baseline).cross;
  const ids=[...new Set([...cross.keys(), ...before?.keys() ?? []])].sort();
  const rows=ids.map(id=>{
    const current=cross.get(id) ?? null, reference=before?.get(id) ?? null;
    const failures:string[]=[], unknown:string[]=[];
    if (!before) unknown.push('reference');
    else if (!current) failures.push('missing');
    else if (!reference) failures.push('extra');
    const delta=current && reference ? compare(current,reference,failures,unknown) : null;
    if (current) {
      const {from,to,riseM,mode,directions}=current;
      if (riseM===null) unknown.push('height');
      else if (!riseM || (from.operatorId===to.operatorId && from.ordinal!==null && to.ordinal!==null
        && (to.ordinal-from.ordinal)*riseM<0)) failures.push('rise');
      if (mode!=='elevator' && !current.spanM) {
        // Navigation snaps both endpoints to the landings. Only interior points can add a turn.
        const line=bundle.edges.find(e=>e.id===id)!.geometry;
        if (!line?.slice(1,-1).some(p=>xy(p,from)>0)) failures.push('span');
      }
      if (current.endpointM>tolerance.horizontalM) failures.push('endpointXY');
      if (from.supported===false || to.supported===false) failures.push('support');
      if (directions.some(d=>!d.entry)) failures.push('entry');
      if (directions.some(d=>!d.exit)) failures.push('exit');
      if (mode==='escalator' && current.direction==='both') unknown.push('runningDirection');
      if (unknownAccess(current) || (reference && unknownAccess(reference))) unknown.push('access');
      if (current.hours===null) unknown.push('hours');
    }
    return {id,current,reference,delta,failures:[...new Set(failures)],unknown:[...new Set(unknown)],
      verdict:failures.length?'fail':unknown.length?'incomplete':'pass'};
  });
  const count=(status:string)=>rows.filter(r=>r.verdict===status).length;
  const pass=count('pass'), fail=count('fail'), incomplete=count('incomplete');
  const verdict=fail?'fail':incomplete || !rows.length?'incomplete':'pass';
  return {summary:{verdict,pass,fail,incomplete,connections:cross.size,sameFloor:sameFloor.length},tolerance,rows,sameFloor};
}

export async function stationInput(dir:string) {
  const [manifest,graph,pois]=await Promise.all(['station.json','graph.json','pois.json'].map(name=>readFileJson(join(dir,name),name)));
  const result=parseStationFiles(manifest.value,graph.value,pois.value);
  if (!result.ok) throw new Error('Invalid station files: '+result.issues.filter(i=>i.level==='error')
    .map(i=>[i.code,i.ref].filter(Boolean).join(' ')).join(', '));
  const {station,sources}=result.bundle;
  return {bundle:result.bundle,identity:{id:station.id,version:station.datasetVersion,origin:station.origin,synthetic:station.synthetic,
    stationSha256:manifest.sha256,graphSha256:graph.sha256,poisSha256:pois.sha256,
    sources:sources.map(({id,attribution,license,rights})=>({id,attribution,license,rights}))}};
}

export async function verticalModel(dir:string, {id,origin}:StationBundle['station'], projection:'measured'|'horizontal') {
  const report=await readStationReport(dir);
  const horizontal=projection==='horizontal' && origin.hM===null && origin.crs==='EPSG:6668' && origin.datum==='JGD2011';
  if (report.id!==id || (!horizontal && origin.crs!==report.frame.crs) || report.navigation_use!=='NOT_FOR_ROUTING' ||
    !isDeepStrictEqual(report.frame.origin,[origin.lat,origin.lon,horizontal ? 0 : origin.hM])) {
    throw new Error('Model must use the same station and '+projection+' ENU frame');
  }
  const glb=await readFile(join(dir,'station.glb'));
  if (digest(glb)!==report.model.sha256) throw new Error('Model changed while reading station.glb');
  const {parts}=await readModel(glb);
  return {parts,identity:{sha256:report.model.sha256,frame:report.frame,
    source:report.source,credit:report.credit,license:report.license}};
}

export async function stationVertical(dir:string, reference?:string, model?:string) {
  const now=await stationInput(dir), before=reference===undefined ? null : await stationInput(reference);
  const terrain=model===undefined ? null : await verticalModel(model,now.bundle.station,'measured');
  const report={format:'station-vertical/1',...MARKERS,station:now.identity,reference:before?.identity ?? null,
    model:terrain?.identity ?? null,...auditVertical(now.bundle,before?.bundle,terrain ? stationGround(terrain.parts) : undefined)};
  const store=ensurePrivateStore(), parent=join(store,'out','station-vertical');
  await mkdir(parent,{recursive:true});
  await assertPathWithinStore(store,parent);
  const output=await mkdtemp(join(parent,'run-'));
  const page=await readFile(new URL('../station-vertical.html',import.meta.url),'utf8');
  await writeJson(join(output,'vertical.json'),report);
  await writeFile(join(output,'index.html'),page.replace('/*REPORT*/null',()=>JSON.stringify(report).replaceAll('<','\\u003c')));
  return {output,...MARKERS,...report.summary};
}
