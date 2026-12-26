// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors

import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { assertPathWithinStore, ensurePrivateStore, writeJson } from './common.js';
import { digest } from './floor-ocr.js';
import { MARKERS } from './floor-ocr-score.js';
import { landingSurvey } from './station-landings.js';
import { surveyReadings, surveySheet } from './station-survey.js';
import { auditVertical, stationInput, verticalModel } from './station-vertical.js';

type Station = Pick<Awaited<ReturnType<typeof stationInput>>['identity'],'origin'|'id'|'graphSha256'>;
type End = {id:string; floorId:string; operatorId:string; ordinal:number|null; x:number; y:number; z:number|null};
type Link = {id:string; mode:string; from:End; to:End; closed:boolean; direction:string; riseM:number|null; verification:string};
type Range = {low:number; high:number};
const absolute='EPSG:6697';
const range=(h:number,e=0):Range=>({low:h-e,high:h+e});
const difference=(a:Range,b:Range):Range=>({low:a.low-b.high,high:a.high-b.low});
const mid=(a:Range)=>(a.low+a.high)/2;
const radius=(a:Range)=>(a.high-a.low)/2;

// Each value is a bounded observation, not a statistical weight. Repeating a row adds no precision.
function common(a:Range[]) {
  if (!a.length) return null;
  const low=Math.max(...a.map(v=>v.low)), high=Math.min(...a.map(v=>v.high));
  if (low>high+1e-9) return null;
  return low>high ? range((low+high)/2) : {low,high};
}

export function registerElevations(station:Station, links:Link[], csv?:Buffer,
    probe?:ReturnType<typeof landingSurvey>, symbolic=new Set<string>()) {
  const targets=new Map<string,End & {edges:string[]; sourceHeightM:number|null}>();
  for (const link of links) for (const p of [link.from,link.to]) {
    const t=targets.get(p.id) ?? {...p,edges:[] as string[],sourceHeightM:null};
    const o=station.origin;
    if ((link.verification==='verified' || link.verification==='synthetic') && !symbolic.has(p.floorId) &&
        p.z!==null && o.hM!==null && o.crs===absolute) t.sourceHeightM=p.z+o.hM;
    t.edges.push(link.id);
    targets.set(p.id,t);
  }
  const points=[...targets.values()].sort((a,b)=>a.id.localeCompare(b.id,'en'));
  const readings=csv ? surveyReadings(station,points,csv) : [];
  const datums=[...new Set(readings.map(r=>r.datum).filter(d=>d!==absolute))].sort();
  const observations=points.map(p=>{
    const rows=readings.filter(r=>r.id===p.id);
    const bounds=new Map<string,Range>();
    const conflicts:string[]=[];
    for (const datum of [absolute,...new Set(rows.map(r=>r.datum).filter(d=>d!==absolute))]) {
      const intervals=rows.filter(r=>r.datum===datum).map(r=>range(r.heightM,r.errorM));
      if (datum===absolute && p.sourceHeightM!==null) intervals.push(range(p.sourceHeightM));
      if (!intervals.length) continue;
      const match=common(intervals);
      if (match) bounds.set(datum,match);
      else conflicts.push(datum);
    }
    return {p,rows,bounds,conflicts};
  });

  // Fit only a translation. Preserve conflicts instead of dropping a disagreeing control.
  const alignments=datums.map(datum=>{
    const controls=observations.flatMap(({p,bounds})=>{
      const ref=bounds.get(absolute), local=bounds.get(datum);
      if (!ref || !local) return [];
      return [{id:p.id,offset:difference(ref,local)}];
    });
    const invalid=observations.some(({bounds,conflicts})=>
      (conflicts.includes(datum) && (bounds.has(absolute) || conflicts.includes(absolute))) ||
      (conflicts.includes(absolute) && bounds.has(datum)));
    const offset=common(controls.map(c=>c.offset));
    const status=invalid || (controls.length && !offset) ? 'conflict' : controls.length<2 ? 'insufficient' : 'aligned';
    const fit=status==='aligned' ? offset : null;
    return {datum,status,offsetM:fit && mid(fit),errorM:fit && radius(fit),fit,
      controls:controls.map(c=>({...c,residualM:fit && mid(c.offset)-mid(fit)}))};
  });
  const resolved=observations.map(({p,rows,bounds,conflicts})=>{
    const direct=bounds.get(absolute), estimates=direct?[direct]:[];
    for (const {datum,fit,status} of alignments) {
      const local=bounds.get(datum);
      if (!local) continue;
      if (status==='conflict') conflicts.push(datum);
      if (fit) estimates.push({low:local.low+fit.low,high:local.high+fit.high});
    }
    const measured=common(estimates);
    if (estimates.length && !measured) conflicts.push('inconsistent-datums');
    const value=conflicts.length?null:measured;
    const heightM=value && mid(value);
    const survey=probe?.({x:p.x,y:p.y,z:heightM===null?null:heightM-(station.origin.hM??0)});
    const model=survey ? {status:survey.status,supported:survey.supported,
      coverageGapM:survey.coverageGapM,heightsM:survey.candidatesM.map(h=>h+(station.origin.hM??0))} : null;
    const candidate=!rows.length && !value && model?.heightsM.length===1 ? model.heightsM[0] : null;
    const status=conflicts.length?'conflict':p.sourceHeightM!==null?'existing':direct?'survey':value?'registered':
      rows.length?'relative':candidate!==null?'model':model && model.heightsM.length>1?'ambiguous':'missing';
    const landing={...p,status,heightM,errorM:value && radius(value),candidateHeightM:candidate,model,
      observations:rows,conflicts};
    return {landing,bounds,value:value ?? (candidate===null?null:range(candidate))};
  });
  const byId=new Map(resolved.map(r=>[r.landing.id,r]));
  const connections=links.map(({from,to,id,mode,direction,closed,riseM,verification})=>{
    const link={id,mode,direction,closed,verification,from:from.id,to:to.id,riseM};
    const a=byId.get(from.id)!, b=byId.get(to.id)!;
    const states=[a.landing.status,b.landing.status];
    const skip=(basis:string,reason:string)=>({...link,basis,reason,candidateRiseM:null,errorM:null});
    if (states.includes('conflict')) return skip('conflict','observations');
    if (a.landing.status==='existing' && b.landing.status==='existing') return skip('existing','source-height');
    const intervals:Range[]=[];
    const aligned=a.value && b.value;
    if (a.value && b.value) intervals.push(difference(b.value,a.value));
    // Subtract observations in the same raw datum first. Its common zero cancels exactly.
    for (const [datum,x] of a.bounds) {
      const y=b.bounds.get(datum);
      if (datum!==absolute && y) intervals.push(difference(y,x));
    }
    if (!intervals.length) return skip('unresolved',states.includes('ambiguous')?'stacked':
      states.includes('relative')?'different-datums':'missing-height');
    const rise=common(intervals);
    if (!rise) return skip('conflict','incompatible-rises');
    if (from.operatorId!==to.operatorId || from.ordinal===null || to.ordinal===null || from.ordinal===to.ordinal) {
      return skip('unresolved','unknown-order');
    }
    if (rise.low<=0 && rise.high>=0) return skip('unresolved','uncertain-sign');
    if ((to.ordinal-from.ordinal)*mid(rise)<0) return skip('conflict','floor-order');
    const basis=!aligned?'relative':states.includes('model')?'model':states.includes('registered')?'registered':'survey';
    return {...link,basis,reason:null,candidateRiseM:mid(rise),errorM:basis==='model'?null:radius(rise)};
  });
  const summary={landings:points.length,observations:readings.length,connections:connections.length,
    candidates:connections.filter(e=>e.candidateRiseM!==null).length,existing:connections.filter(e=>e.basis==='existing').length,
    unresolved:connections.filter(e=>e.basis==='unresolved').length,conflicts:connections.filter(e=>e.basis==='conflict').length};
  return {alignments,landings:resolved.map(r=>r.landing),connections,summary};
}

export async function stationElevation(dir:string, survey?:string, modelDir?:string) {
  const {bundle,identity}=await stationInput(dir);
  const model=modelDir ? await verticalModel(modelDir,bundle.station,identity.origin.hM===null?'horizontal':'measured') : null;
  const data=survey ? await readFile(survey) : undefined;
  const links=auditVertical(bundle).rows.map(row=>row.current!);
  const symbolic=new Set(bundle.floors.filter(f=>f.elevationSource==='symbolic').map(f=>f.id));
  const result=registerElevations(identity,links,data,model?landingSurvey(model.parts):undefined,symbolic);
  const report={format:'station-elevation/1',...MARKERS,station:identity,model:model?.identity??null,
    surveySha256:data?digest(data):null,datum:absolute,...result};
  const store=ensurePrivateStore(), parent=join(store,'out','station-elevation');
  await mkdir(parent,{recursive:true});
  await assertPathWithinStore(store,parent);
  const output=await mkdtemp(join(parent,'run-'));
  const page=await readFile(new URL('../station-elevation.html',import.meta.url),'utf8');
  await writeJson(join(output,'elevation.json'),report);
  await writeFile(join(output,'targets.csv'),surveySheet(identity,result.landings));
  await writeFile(join(output,'index.html'),page.replace('/*REPORT*/null',()=>JSON.stringify(report).replaceAll('<','\\u003c')));
  return {output,...MARKERS,...result.summary};
}
