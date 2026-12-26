// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors

import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PNG } from 'pngjs';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { digest, floorOcr } from '../src/floor-ocr.js';
import { MARKERS } from '../src/floor-ocr-score.js';
import { floorShops } from '../src/floor-shops.js';
import { floorShopsScore } from '../src/floor-shops-score.js';

const mask = process.umask();
let dir:string;
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(),'shop-score-'));
  vi.stubEnv('GTEKI_GIS_STORE',join(dir,'store'));
});
afterAll(async () => {
  process.umask(mask);
  vi.unstubAllEnvs();
  await rm(dir,{recursive:true,force:true});
});

async function fixture() {
  const root = await mkdtemp(join(dir,'case-'));
  const width=260, height=220, png=new PNG({width,height});
  png.data.fill(255);
  const fill = (x:number,y:number,w:number,h:number,rgb:number[]) => {
    for (let v=y;v<y+h;v++) for (let u=x;u<x+w;u++) png.data.set(rgb,4*(v*width+u));
  };
  const hall=[240,224,194];
  fill(20,20,220,108,[130,232,235]);
  fill(64,77,48,33,[255,255,255]);
  fill(20,128,220,6,[22,33,40]);
  fill(20,134,220,66,hall);
  fill(136,128,40,6,hall);
  const image=PNG.sync.write(png), floorId='test:2F';
  const scope={station:'Test',store:'Test',buildingId:null,floor_label:'2F'};
  const listing=Buffer.from(JSON.stringify({notice:'Test',navigation_use:MARKERS.navigation_use,stores:[],
    records:[{...scope,name_ja:'茶屋',latin_names:[],categories:[],sources:[]}]}));
  const plan={file:'floor.png',width,height,sha256:digest(image),usage:'geometry',source:'Test',credit:'Test',license:'Own'};
  const manifest=join(root,'ocr.json'), spec=join(root,'space.json'), file=join(root,'shop-truth.json');
  const json=JSON.stringify({floorId,plan,directory:{...scope,file:'directory.json',sha256:digest(listing)}});
  await writeFile(manifest,json);
  await writeFile(join(root,plan.file),image);
  await writeFile(join(root,'directory.json'),listing);
  const generated=await floorOcr(manifest,async()=>({
    engine:{name:'test',revision:1,languages:['ja-JP']},
    regions:[['茶屋','通路'].map((text,i)=>({text,confidence:1,box:[90/width,1-([42,155][i]+20)/height,54/width,20/height]}))],
  }));
  const report=join(generated.output,'ocr-report.json');
  await writeFile(spec,JSON.stringify({floorId,planSha256:plan.sha256,baseM:-4,wallHeightM:3.2,openingHeightM:2.2,
    source:'Test',scaleMPerPx:.05}));
  const bound={...MARKERS,status:'final',attested:{blind:true,complete:true},edition:'v1',floorId,
    planSha256:plan.sha256,manifestSha256:digest(Buffer.from(json))};
  const regions={...bound,format:'floor-regions-truth/1',regions:[{id:'S',outer:[[20,20],[240,20],[240,128],[20,128]],
    holes:[[[64,77],[112,77],[112,110],[64,110]]]}]};
  const entrances={...bound,format:'floor-entrances-truth/1',entrances:[{id:'E',a:[176,131],b:[136,131]}]};
  const probes=[{id:'A',a:[156,115],b:[156,147],expect:'blocked'},{id:'B',a:[75,166],b:[102,166],expect:'open'}];
  const truth={...bound,format:'floor-shops-truth/1',regions,entrances,probes,referenceMPerPx:.05,
    source:'Survey </script><img onerror=bad>',limits:{areaPercent:1,wallM:.02,centerM:.16,widthM:.01}};
  const run=async(patch:object={},saved?:string)=>{
    await writeFile(file,JSON.stringify({...truth,...patch}));
    const {output}=await floorShopsScore(manifest,report,spec,file,saved);
    const score=JSON.parse(await readFile(join(output,'score.json'),'utf8'));
    return {output,score};
  };
  return {run,truth,spec,manifest,report};
}

it('measures the GLB floor around a hole, the actual held face and two-way collision evidence',async()=>{
  const {run,manifest,report,spec}=await fixture();
  const model=await floorShops(manifest,report,spec);
  const {score,output}=await run({},model.output);
  expect(score).toMatchObject({...MARKERS,status:'final',verdict:'pass',model:{sha256:model.model!.sha256},
    access:{falseOpen:{count:0,of:2,rate:0},falseBlocked:{count:0,of:2,rate:0},untestable:0}});
  expect(score.shops.pairs[0].areaM2).toBeCloseTo(55.44);
  expect(score.shops.pairs[0].referenceAreaM2).toBeCloseTo(55.44);
  expect(score.shops.pairs[0].wall.maxM).toBeCloseTo(0);
  expect(score.openings.pairs[0].centerM).toBeCloseTo(.15); // guard is at y=128, ink centre at y=131
  expect(score.openings.pairs[0].widthErrorM).toBeCloseTo(0);
  const html=await readFile(join(output,'score.html'),'utf8');
  expect(html).not.toContain('<img onerror=bad>');
  expect(html).not.toContain(dir);
  await writeFile(join(model.output,'shops.glb'),'stale');
  await expect(run({},model.output)).rejects.toThrow(/shops.glb/);
  await writeFile(join(model.output,'shops.json'),'{}');
  await expect(run({},model.output)).rejects.toThrow(/shops.json/);
});

it('distinguishes wrong permissions, unsupported endpoints, missing evidence and non-blind controls',async()=>{
  const {run,truth}=await fixture();
  const [a,b]=truth.probes;
  const voidProbe={id:'C',a:[80,90],b:[80,68],expect:'blocked'};
  const {score}=await run({probes:[{...a,expect:'open'},{...b,expect:'blocked'},voidProbe]});
  expect(score).toMatchObject({verdict:'fail',access:{falseOpen:{count:2,of:2,rate:1},
    falseBlocked:{count:2,of:2,rate:1},untestable:2}});
  expect((await run({probes:[voidProbe]})).score).toMatchObject({verdict:'incomplete',
    access:{falseOpen:{of:0,rate:null},falseBlocked:{of:0,rate:null}}});
  expect((await run({status:'control',attested:{blind:false,complete:true}})).score.status).toBe('control');
  const missing=await run({entrances:{...truth.entrances,entrances:[]},regions:{...truth.regions,regions:[]}});
  expect(missing.score).toMatchObject({verdict:'fail',shops:{fp:1,tp:0},openings:{fp:1,tp:0}});
});

it('uses an independent scale and both directed boundary distances including holes',async()=>{
  const {run,truth}=await fixture();
  const {score}=await run({referenceMPerPx:.04});
  expect(score.verdict).toBe('fail');
  expect(score.shops.pairs[0].areaErrorPercent).toBeCloseTo(56.25);
  expect(score.openings.pairs[0].widthErrorM).toBeCloseTo(.4);
  expect(score.shops.pairs[0].wall.maxM).toBeGreaterThan(2);
  const regions=structuredClone(truth.regions);
  regions.regions[0].holes=[];
  const omitted=await run({regions});
  expect(omitted.score.shops.pairs[0].wall.maxM).toBeGreaterThan(2);
  expect(omitted.score.verdict).toBe('fail');
});

it('rejects mixed floors, falsely promoted controls, draft and invalid or duplicate tests',async()=>{
  const {run,truth}=await fixture();
  const {regions,entrances,probes:[a]}=truth;
  for(const change of [{status:'draft'},{attested:{blind:true,complete:false}},{planSha256:'0'.repeat(64)},
    {regions:{...regions,status:'control',attested:{blind:false,complete:true}}},
    {entrances:{...entrances,floorId:'test:B1'}},{entrances:{...entrances,status:'draft'}},
    {limits:{...truth.limits,wallM:-1}},{referenceMPerPx:0},{probes:[a,{...a,id:'D',a:a.b,b:a.a}]},
    {probes:[{...a,b:a.a}]},{probes:[{...a,b:[-1,50]}]},{probes:[{...a,expect:'maybe'}]}])
    await expect(run(change)).rejects.toThrow();
});
