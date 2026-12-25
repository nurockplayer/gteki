// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors

import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PNG } from 'pngjs';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { digest, floorOcr } from '../src/floor-ocr.js';
import { MARKERS } from '../src/floor-ocr-score.js';
import { floorShopsBatch, floorShopsDiff } from '../src/floor-shops-batch.js';

let dir:string;
const mask=process.umask();
beforeAll(async()=>{
  dir=await mkdtemp(join(tmpdir(),'shop-batch-'));
  vi.stubEnv('GTEKI_GIS_STORE',join(dir,'store'));
});
afterAll(async()=>{
  process.umask(mask);
  vi.unstubAllEnvs();
  await rm(dir,{recursive:true,force:true});
});
const json=async (folder:string,name:string)=>JSON.parse(await readFile(join(folder,name),'utf8'));
async function batch(version:string,floors:object[]){
  const spec=join(dir,'run.json');
  await writeFile(spec,JSON.stringify({format:'floor-shops-batch/1',version,floors}));
  return floorShopsBatch(spec);
}

async function floor(label:string,control=false,wrong=false){
  const path=await mkdtemp(join(dir,'floor-')), floorId='mall:'+label;
  const save=async(name:string,value:object)=>{
    await writeFile(join(path,name),JSON.stringify(value));
    return path.slice(dir.length+1)+'/'+name;
  };
  const png=new PNG({width:260,height:220});
  png.data.fill(255);
  for(let y=20;y<200;y++) for(let x=20;x<240;x++)
    png.data.set(y<128?[130,232,235]:y<134&&(x<136||x>=176)?[22,33,40]:[240,224,194],4*(y*260+x));
  const data=PNG.sync.write(png), planSha256=digest(data);
  await writeFile(join(path,'floor.png'),data);
  const scope={station:'Test',store:'Test',buildingId:null,floor_label:label};
  const listing={notice:'Test',navigation_use:MARKERS.navigation_use,stores:[],
    records:[{...scope,name_ja:'茶屋',latin_names:[],categories:[],sources:[]}]};
  await save('directory.json',listing);
  const ocr={floorId,plan:{file:'floor.png',width:260,height:220,usage:'geometry',source:'Test',credit:'Test',
    license:'Own',sha256:planSha256},directory:{...scope,file:'directory.json',sha256:digest(Buffer.from(JSON.stringify(listing)))}};
  const manifest=await save('ocr.json',ocr);
  const {output}=await floorOcr(join(dir,manifest),async()=>({
    engine:{name:'test',revision:1,languages:['ja-JP']},
    regions:[['茶屋','通路'].map((text,i)=>({text,confidence:1,box:[90/260,1-([42,155][i]+20)/220,54/260,20/220]}))],
  }));
  const bound={...MARKERS,floorId,manifestSha256:digest(Buffer.from(JSON.stringify(ocr))),planSha256,
    status:control?'control':'final',attested:{blind:!control,complete:true},edition:'v1'};
  const ref={...bound,format:'floor-shops-truth/1',source:'Survey',referenceMPerPx:.05,
    limits:{areaPercent:1,wallM:.02,centerM:.16,widthM:.01},
    regions:{...bound,format:'floor-regions-truth/1',regions:[{id:'S',outer:[[20,20],[240,20],[240,128],[20,128]],holes:[]}]},
    entrances:{...bound,format:'floor-entrances-truth/1',entrances:[{id:'E',a:[176,131],b:[136,131]}]},
    probes:[{id:'A',a:[156,115],b:[156,147],expect:'blocked'},{id:'B',a:[75,166],b:[102,166],expect:'open'},
      ...(wrong?[{id:'C',a:[120,166],b:[142,166],expect:'blocked'}]:[])]};
  const space=(scaleMPerPx:number)=>save('space.json',{floorId,planSha256,scaleMPerPx,baseM:-4,
    wallHeightM:3.2,openingHeightM:2.2,source:'Test'});
  const row={floorId,manifest,report:join(output,'ocr-report.json'),space:await space(.05),truth:await save('shop-truth.json',ref)};
  return {row,ref,save,space,path};
}

it('scores the actual floors, pools directions within each evidence class and isolates broken inputs',async()=>{
  const a=await floor('1F'), b=await floor('2F',false,true), c=await floor('B1',true);
  const run=await batch('R1</script><img onerror=bad>',[a.row,b.row,c.row,{...a.row,floorId:'wrong:1F'},
    {...a.row,floorId:'lost:1F',manifest:'absent.json'}]);
  expect(run).toMatchObject({...MARKERS,verdict:'error',errors:2,totals:{
    final:{pass:1,fail:1,falseOpen:{count:2,of:6,rate:1/3},falseBlocked:{count:0,of:4,rate:0}},
    control:{pass:1,falseOpen:{count:0,of:2,rate:0}}}});
  const html=await readFile(join(run.output,'index.html'),'utf8');
  expect(html).not.toContain(dir);
  expect(html).not.toContain('<img onerror=bad>');
  expect((await json(run.output,'floor-1/score.json')).verdict).toBe('pass');
  await expect(batch('bad',[a.row,a.row])).rejects.toThrow(/duplicate/i);
  await expect(batch('empty',[])).rejects.toThrow(/floor/i);
});

it('finds simultaneous regressions and repairs by floor with frozen evidence even when totals tie',async()=>{
  const a=await floor('3F'), b=await floor('4F');
  await b.space(.07);
  const first=await batch('r1',[a.row,b.row]);
  await b.space(.05);await a.space(.07);
  const second=await batch('r2',[b.row,a.row]);
  expect(first.totals).toEqual(second.totals);
  await rm(a.path,{recursive:true});
  const diff=await floorShopsDiff(first.output,second.output);
  expect(diff).toMatchObject({...MARKERS,verdict:'regressed',counts:{regressed:1,improved:1}});
  const {floors}=await json(diff.output,'comparison.json');
  const regressed=floors.find((v:{floorId:string})=>v.floorId==='mall:3F');
  expect(regressed.changes).toContainEqual(expect.objectContaining({metric:'wallM',id:'S',change:'new'}));
  expect(regressed.changes).toContainEqual(expect.objectContaining({metric:'widthM',id:'E',change:'new'}));
  expect(regressed.changes.filter((x:{change:string})=>x.change==='lost')).toHaveLength(2);
  expect((await floorShopsDiff(first.output,first.output)).verdict).toBe('unchanged');
  await writeFile(join(first.output,'floor-1','score.json'),'{}');
  await expect(floorShopsDiff(first.output,second.output)).rejects.toThrow(/score.json/);
});

it('keeps added, removed, failed and re-labelled floors out of measured deltas',async()=>{
  const a=await floor('5F'), b=await floor('6F'), c=await floor('7F'), d=await floor('8F');
  const first=await batch('r1',[a.row,b.row,c.row]);
  await a.save('shop-truth.json',{...a.ref,limits:{...a.ref.limits,wallM:2}});
  const second=await batch('r2',[a.row,{...b.row,saved:'missing'},d.row]);
  expect(await floorShopsDiff(first.output,second.output)).toMatchObject({
    verdict:'incomplete',counts:{added:1,removed:1,error:1,incomparable:1,regressed:0,improved:0}});
  const index=await json(first.output,'batch.json');
  index.floors.pop();
  await writeFile(join(first.output,'batch.json'),JSON.stringify(index));
  await expect(floorShopsDiff(first.output,second.output)).rejects.toThrow(/batch.json/);
});
