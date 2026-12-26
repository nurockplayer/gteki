// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors

import { mkdir, mkdtemp, readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { assertPathWithinStore, ensurePrivateStore, writeJson } from './common.js';
import { readEntranceTruth, scoreOpenings } from './floor-entrances-score.js';
import { LIST, OBJECT, readInputs, requireFields, requireOnly, TEXT, type Rule } from './floor-ocr.js';
import { MARKERS, readFileJson, requireNoFolder } from './floor-ocr-score.js';
import { measure, readRegionTruth } from './floor-regions-score.js';
import { buildShops } from './floor-shops.js';
import { compareOpening, compareShop, crossings, openingFace, readMesh, wallEdges } from './floor-shops-metrics.js';

interface Reference {
  status:'control'|'final'; edition:string; source:string; referenceMPerPx:number;
  limits:{areaPercent:number; wallM:number; centerM:number; widthM:number};
  probes:Parameters<typeof crossings>[0];
  regions:ReturnType<typeof readRegionTruth>;
  entrances:ReturnType<typeof readEntranceTruth>;
}

function exact(value:unknown, fields:Record<string,Rule>, name:string) {
  requireFields(value,fields,name);
  requireOnly(value as object,fields,name+'.','shop-truth.json');
}

function checkReference(inputs:Awaited<ReturnType<typeof readInputs>>, value:unknown) {
  const {floorId,plan,manifestSha256} = inputs;
  const ref = value as Reference;
  const same = (v:unknown):Rule => ['the expected binding or declaration', x => isDeepStrictEqual(x,v)];
  const limit:Rule = ['a nonnegative number',x => typeof x==='number' && Number.isFinite(x) && x>=0];
  const point:Rule = ['a point on the original plan',p =>
    Array.isArray(p) && p.length===2 && p.every(Number.isFinite) &&
    p[0]>=0 && p[0]<=plan.width && p[1]>=0 && p[1]<=plan.height];
  exact(ref,{format:same('floor-shops-truth/1'),floorId:same(floorId),manifestSha256:same(manifestSha256),
    planSha256:same(plan.sha256),status:['final or control',s => s==='final'||s==='control'],
    attested:same({blind:ref?.status==='final',complete:true}),edition:TEXT,source:TEXT,
    referenceMPerPx:['a positive reference scale within a 10 km plan',s => typeof s==='number' && s>0 &&
      s*Math.max(plan.width,plan.height)<=10000 && s*s>0],
    limits:OBJECT,probes:LIST,regions:OBJECT,entrances:OBJECT,geometry_status:same(MARKERS.geometry_status),
    navigation_use:same(MARKERS.navigation_use),routable:same(false)},'shop-truth.json');
  exact(ref.limits,{areaPercent:limit,wallM:limit,centerM:limit,widthM:limit},'limits');
  const regions = readRegionTruth(inputs,ref.regions), entrances = readEntranceTruth(inputs,ref.entrances);
  if (ref.status==='final' && (regions.status!=='final' || entrances.status!=='final'))
    throw new Error('A control annotation cannot be promoted to a blind evaluation');
  const ids = new Set<string>(), segments = new Set<string>();
  for (const probe of ref.probes) {
    exact(probe,{id:TEXT,a:point,b:point,expect:['open or blocked',x => x==='open'||x==='blocked']},'probe');
    const {a,b,id} = probe, segment = [a.join(','),b.join(',')].sort().join('/');
    if (ids.has(id) || segments.has(segment) || a.join(',')===b.join(',')) throw new Error('Duplicate or empty probe');
    ids.add(id);
    segments.add(segment);
  }
  requireNoFolder([ref.source,ref.edition,ref.probes],'Survey fields');
  return ref;
}

export async function evaluateShopFloor(manifest:string, reportPath:string, settings:string, truthPath:string, savedDir?:string) {
  const inputs = await readInputs(manifest);
  const truth = await readFileJson(truthPath,'shop-truth.json'), ref = checkReference(inputs,truth.value);
  const build = await buildShops(inputs,reportPath,settings), {result:model,bytes} = build;
  const saved = savedDir ? await readFileJson(join(savedDir,'shops.json'),'shops.json') : null;
  if (saved && savedDir) {
    if (!isDeepStrictEqual(saved.value,JSON.parse(JSON.stringify(model)))) throw new Error('shops.json differs from this build');
    if (bytes ? !bytes.equals(await readFile(join(savedDir,'shops.glb'))) : (await readdir(savedDir)).includes('shops.glb'))
      throw new Error('shops.glb differs from this build');
  }
  const {floorId,plan,manifestSha256,reportSha256,spaceSha256,scaleMPerPx:scale} = model;
  const {status,edition,limits,source,referenceMPerPx:reference} = ref;
  const {areas,ground} = await readMesh(build);
  const byShop = wallEdges(model), spaces = new Map(model.spaces.map(space => [space.id,space]));
  const shapes = model.regions.filter(r => spaces.has(r.id)).map(({id,outer,holes}) => ({id,outer,holes}));
  const outlines = ref.regions.regions, marks = ref.entrances.entrances;
  // Match from all eligible annotations before examining any error budget.
  const [overlap] = measure(outlines,shapes,plan.width,plan.height).scores;
  const shops = {...overlap,pairs:overlap.pairs.map(pair => {
    const space = spaces.get(pair.candidate)!;
    const error = compareShop(outlines.find(r => r.id===pair.truth)!,byShop.get(space.id)!.walls,
      areas.get(space.id)!,reference,scale);
    return {...pair,name:space.name,extrapolated:space.extrapolated,...error,
      exceeds:error.areaErrorPercent>limits.areaPercent || error.wall.maxM>limits.wallM};
  })};
  const gaps = model.entrances.map((g,i) => ({...g,id:'C'+(i+1),face:openingFace(g.box,byShop.get(g.shopId)!.guards)}));
  const pairing = scoreOpenings(marks,gaps).at(-1)!;
  const openings = {...pairing,pairs:pairing.pairs.map(pair => {
    const {face,shopId} = gaps.find(g => g.id===pair.candidate)!;
    const error = face && compareOpening(marks.find(m => m.id===pair.truth)!,face,reference,scale);
    return {...pair,shopId,...error,exceeds:!error || error.centerM>limits.centerM || error.widthErrorM>limits.widthM};
  })};
  const access = crossings(ref.probes,model,ground);
  const fail = shops.fp || shops.fn || shops.pairs.some(p => p.exceeds) || openings.fp || openings.fn ||
    openings.pairs.some(p => p.exceeds) || access.falseOpen.count || access.falseBlocked.count;
  const incomplete = !shops.tp || shops.pairs.some(p => p.extrapolated) || access.untestable ||
    !access.falseOpen.of || !access.falseBlocked.of;
  const verdict = fail ? 'fail' : incomplete ? 'incomplete' : 'pass';
  return {format:'floor-shops-score/1',...MARKERS,status,edition,verdict,source,limits,floorId,plan,
    manifestSha256,reportSha256,spaceSha256,truthSha256:truth.sha256,savedSha256:saved?.sha256 ?? null,model:model.model,
    referenceMPerPx:reference,scaleMPerPx:scale,mode:model.mode,dimensionsSource:model.source,registration:model.registration,
    regionsEdition:ref.regions.edition,entrancesEdition:ref.entrances.edition,shops,openings,access,outlines,shapes,marks,gaps} as const;
}

export type ShopScore = Awaited<ReturnType<typeof evaluateShopFloor>>;

export async function writeShopScore(output:string, score:ShopScore) {
  const template = await readFile(new URL('../floor-shops-audit.html',import.meta.url),'utf8');
  const html = template.replace('/*REPORT*/null',() => JSON.stringify(score).replaceAll('<','\\u003c'));
  await writeJson(join(output,'score.json'),score);
  await writeFile(join(output,'score.html'),html);
}

export async function floorShopsScore(manifest:string, reportPath:string, settings:string, truthPath:string, savedDir?:string) {
  const score = await evaluateShopFloor(manifest,reportPath,settings,truthPath,savedDir);
  const {floorId,status,verdict,shops,openings,access} = score;
  const store = ensurePrivateStore(), parent = join(store,'out','floor-shops-score');
  await mkdir(parent,{recursive:true});
  await assertPathWithinStore(store,parent);
  const output = await mkdtemp(join(parent,'plan-'));
  await writeShopScore(output,score);
  return {output,floorId,status,verdict,matchedShops:shops.tp,matchedEntrances:openings.tp,
    falseOpen:access.falseOpen,falseBlocked:access.falseBlocked,untestable:access.untestable,...MARKERS};
}
