// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors

import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { assertPathWithinStore, ensurePrivateStore, writeJson } from './common.js';
import { digest, LIST, requireFields, requireOnly, TEXT, type Rule } from './floor-ocr.js';
import { MARKERS, readFileJson, requireNoFolder } from './floor-ocr-score.js';
import { compareFloors } from './floor-shops-diff.js';
import { evaluateShopFloor, writeShopScore, type ShopScore } from './floor-shops-score.js';

type Input = {floorId:string; manifest:string; report:string; space:string; truth:string; saved?:string};
const hash = (value:unknown) => digest(Buffer.from(JSON.stringify(value)));

async function destination(command:string) {
  const store = ensurePrivateStore(), parent = join(store,'out',command);
  await mkdir(parent,{recursive:true});
  await assertPathWithinStore(store,parent);
  return mkdtemp(join(parent,'run-'));
}

async function dashboard(output:string,name:string,data:object) {
  await writeJson(join(output,name),data);
  const page = await readFile(new URL('../floor-shops-batch.html',import.meta.url),'utf8');
  await writeFile(join(output,'index.html'),page.replace('/*REPORT*/null',() => JSON.stringify(data).replaceAll('<','\\u003c')));
}

function floorSummary(s:ShopScore,number:number,scoreSha256:string) {
  const {floorId,status,verdict,manifestSha256,truthSha256,spaceSha256,reportSha256,shops,openings,access} = s;
  const counts = ({tp,fp,fn}:Pick<typeof shops,'tp'|'fp'|'fn'>) => ({tp,fp,fn});
  const max = (values:(number|undefined)[]) => values.reduce<number|null>((m,x) =>
    x==null ? m : m==null ? x : Math.max(x,m),null);
  return {floorId,number,status,verdict,scoreSha256,manifestSha256,truthSha256,spaceSha256,reportSha256,
    planSha256:s.plan.sha256,modelSha256:s.model?.sha256 ?? null,
    shops:counts(shops),openings:counts(openings),areaPercent:max(shops.pairs.map(p => p.areaErrorPercent)),
    wallM:max(shops.pairs.map(p => p.wall.maxM)),centerM:max(openings.pairs.map(p => p.centerM)),
    widthM:max(openings.pairs.map(p => p.widthErrorM)),falseOpen:access.falseOpen,
    falseBlocked:access.falseBlocked,untestable:access.untestable};
}
type Measured = ReturnType<typeof floorSummary>;
type Floor = Measured | {floorId:string; verdict:'error'; error:string};

function summary(floors:Floor[]) {
  function total(status:ShopScore['status']) {
    const rows = floors.filter((f):f is Measured => f.verdict!=='error' && f.status===status);
    const sum = (get:(r:Measured)=>number) => rows.reduce((a,r) => a+get(r),0);
    function objects(k:'shops'|'openings') {
      return {tp:sum(r=>r[k].tp),fp:sum(r=>r[k].fp),fn:sum(r=>r[k].fn)};
    }
    function rate(k:'falseOpen'|'falseBlocked') {
      const count=sum(r=>r[k].count), of=sum(r=>r[k].of);
      return {count,of,rate:of ? count/of : null};
    }
    return {pass:sum(r=>+(r.verdict==='pass')),fail:sum(r=>+(r.verdict==='fail')),
      incomplete:sum(r=>+(r.verdict==='incomplete')),shops:objects('shops'),openings:objects('openings'),
      falseOpen:rate('falseOpen'),falseBlocked:rate('falseBlocked'),untestable:sum(r=>r.untestable)};
  }
  const errors = floors.filter(f => f.verdict==='error').length;
  const verdict = errors ? 'error' : floors.some(f=>f.verdict==='fail') ? 'fail' :
    floors.some(f=>f.verdict==='incomplete') ? 'incomplete' : 'pass';
  return {verdict,errors,totals:{final:total('final'),control:total('control')}};
}

function unique(floors:{floorId:string}[]) {
  if (!floors.length) throw new Error('Expected at least one floor');
  if (new Set(floors.map(f=>f.floorId)).size!==floors.length) throw new Error('Duplicate floorId');
}

export async function floorShopsBatch(path:string) {
  const input = await readFileJson(path,'batch manifest');
  const spec = input.value as {format:string;version:string;floors:Input[]};
  const top = {format:TEXT,version:TEXT,floors:LIST};
  requireFields(spec,top,'batch manifest');
  requireOnly(spec,top,'','batch manifest');
  if (spec.format!=='floor-shops-batch/1') throw new Error('Expected floor-shops-batch/1');
  const fields = {floorId:TEXT,manifest:TEXT,report:TEXT,space:TEXT,truth:TEXT,
    saved:['a model directory or omitted',v=>v===undefined||TEXT[1](v)] as Rule};
  for (const [i,f] of spec.floors.entries()) {
    requireFields(f,fields,'floors['+i+']');
    requireOnly(f,fields,'floors['+i+'].','batch manifest');
  }
  unique(spec.floors);
  requireNoFolder([spec.version,...spec.floors.map(f=>f.floorId)],'Batch labels');
  const output = await destination('floor-shops-batch'), floors:Floor[] = [];
  const file = (p:string) => resolve(dirname(path),p);
  for (const [i,f] of spec.floors.entries()) {
    const {floorId}=f;
    let score:ShopScore;
    try {
      score = await evaluateShopFloor(file(f.manifest),file(f.report),file(f.space),file(f.truth),f.saved && file(f.saved));
    } catch (e) {
      if (!(e instanceof Error)) throw e;
      // Keep the actionable diagnostic on this machine. Never copy a local input path to the dashboard.
      console.error('Floor '+(i+1)+': '+e.message);
      const error = (e as NodeJS.ErrnoException).code==='ENOENT' ? 'missing-file' :
        /shops\.(glb|json)/.test(e.message) ? 'saved-model' : 'invalid-input';
      floors.push({floorId,verdict:'error',error});
      continue;
    }
    if (score.floorId!==floorId) {
      floors.push({floorId,verdict:'error',error:'floor-mismatch'});
      continue;
    }
    const folder = join(output,'floor-'+(i+1));
    await writeShopScore(folder,score);
    floors.push(floorSummary(score,i+1,digest(await readFile(join(folder,'score.json')))));
  }
  const header = {format:'floor-shops-batch-report/1',...MARKERS,version:spec.version,
    inputSha256:input.sha256,...summary(floors)};
  const body = {...header,floors};
  await dashboard(output,'batch.json',{...body,checksum:hash(body)});
  return {output,...header};
}

async function snapshot(folder:string) {
  const file = await readFileJson(join(folder,'batch.json'),'batch.json');
  const {checksum,...body} = file.value as Awaited<ReturnType<typeof floorShopsBatch>> & {checksum:string;floors:Floor[]};
  const {version,totals,verdict,errors,floors} = body;
  if (body.format!=='floor-shops-batch-report/1' || checksum!==hash(body) || !Array.isArray(floors) ||
      !Object.entries(MARKERS).every(([k,v])=>body[k as keyof typeof MARKERS]===v))
    throw new Error('Invalid or changed batch.json');
  unique(floors);
  const entries = new Map(floors.map((f,i)=>[f.floorId,{floor:f,number:i+1}]));
  async function read(id:string,output:string) {
    const entry = entries.get(id);
    if (!entry || entry.floor.verdict==='error') return {row:entry?.floor ?? null,score:null};
    const {floor:row,number} = entry, sub = 'floor-'+number;
    const data = await readFileJson(join(folder,sub,'score.json'),'score.json'), score = data.value as ShopScore;
    if (data.sha256!==row.scoreSha256 || score.format!=='floor-shops-score/1' ||
        !Object.entries(MARKERS).every(([k,v])=>score[k as keyof typeof MARKERS]===v) ||
        !isDeepStrictEqual(floorSummary(score,number,data.sha256),row))
      throw new Error('Invalid or changed '+sub+'/score.json');
    // Recreate portable detail pages from the checked data, never from a supplied HTML file.
    await writeShopScore(join(output,sub),score);
    return {row,score};
  }
  return {header:{version,sha256:file.sha256,totals,verdict,errors},entries,read};
}

export async function floorShopsDiff(beforeDir:string,afterDir:string) {
  const before = await snapshot(beforeDir), after = await snapshot(afterDir);
  const output = await destination('floor-shops-diff'), floors = [];
  const counts = {regressed:0,improved:0,unchanged:0,added:0,removed:0,incomparable:0,error:0};
  for (const floorId of new Set([...after.entries.keys(),...before.entries.keys()])) {
    const a=await before.read(floorId,join(output,'before')), b=await after.read(floorId,join(output,'after'));
    let change:keyof typeof counts, changes:ReturnType<typeof compareFloors>['changes']=[];
    if (a.row?.verdict==='error' || b.row?.verdict==='error') change='error';
    else if (!a.score) change='added';
    else if (!b.score) change='removed';
    else if (a.score.truthSha256!==b.score.truthSha256 || a.score.manifestSha256!==b.score.manifestSha256 ||
      a.score.plan.sha256!==b.score.plan.sha256 || a.score.status!==b.score.status) change='incomparable';
    else ({change,changes}=compareFloors(a.score,b.score));
    counts[change]++;
    floors.push({floorId,change,changes,before:a.row,after:b.row});
  }
  const verdict = counts.regressed ? 'regressed' :
    counts.error||counts.added||counts.removed||counts.incomparable ? 'incomplete' :
    counts.improved ? 'improved' : 'unchanged';
  const header={format:'floor-shops-diff/1',...MARKERS,before:before.header,after:after.header,verdict,counts};
  await dashboard(output,'comparison.json',{...header,floors});
  return {output,...header};
}
