// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors

import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { PNG } from 'pngjs';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { digest, floorOcr } from '../src/floor-ocr.js';
import { MARKERS } from '../src/floor-ocr-score.js';
import { floorShops } from '../src/floor-shops.js';
import { stationGround, type Part } from '../src/station-ground.js';
import { stationMesh } from '../src/station-mesh.js';

const mask = process.umask(), floorId = 'demo:2F';
let dir:string;
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(),'shop-build-'));
  vi.stubEnv('GTEKI_GIS_STORE',join(dir,'store'));
});
afterAll(async () => {
  process.umask(mask);
  vi.unstubAllEnvs();
  await rm(dir,{recursive:true,force:true});
});

async function fixture(extended=false) {
  const root = await mkdtemp(join(dir,'floor-'));
  const width=400, height=300, image=new PNG({width,height});
  image.data.fill(255);
  const fill = (x:number,y:number,w:number,h:number,rgb:number[]) => {
    for (let v=y;v<y+h;v++) for (let u=x;u<x+w;u++) image.data.set(rgb,4*(v*width+u));
  };
  const shop=[150,240,240], hall=[244,232,205];
  fill(20,20,180,140,shop);
  fill(60,85,48,36,[255,255,255]);
  fill(200,20,180,140,[244,180,200]);
  fill(20,160,360,6,[25,36,40]);
  fill(20,166,360,94,hall);
  for (const x of [65,141]) fill(x,160,34,6,extended?shop:hall);
  const png=PNG.sync.write(image), scope={station:'架空駅',store:'百貨店',buildingId:null,floor_label:'2F'};
  const listing=Buffer.from(JSON.stringify({navigation_use:'NOT_FOR_ROUTING',notice:'Test',stores:[],
    records:['茶屋','花店'].map(name_ja=>({...scope,name_ja,latin_names:[],categories:[],sources:[]}))}));
  const plan={file:'floor.png',width,height,sha256:digest(png),usage:'geometry',source:'Test',credit:'Test',license:'Own work'};
  const manifest=join(root,'ocr.json'), settings=join(root,'space.json');
  await writeFile(join(root,'floor.png'),png);
  await writeFile(join(root,'directory.json'),listing);
  await writeFile(manifest,JSON.stringify({floorId,plan,directory:{...scope,file:'directory.json',sha256:digest(listing)}}));
  const ocr=await floorOcr(manifest,async()=>({
    engine:{name:'Test',revision:1,languages:['ja-JP']},
    regions:[['茶屋','花店','通路'].map((text,i)=>({text,confidence:1,box:[[72,265,140][i]/width,1-([45,45,200][i]+20)/height,50/width,20/height]}))],
  }));
  const report=join(ocr.output,'ocr-report.json');
  const dimensions={floorId,planSha256:plan.sha256,baseM:-4,wallHeightM:3.2,openingHeightM:2.2,source:'Test dimensions'};
  const build=async (spec:object) => {
    await writeFile(settings,JSON.stringify(spec));
    const {output}=await floorShops(manifest,report,settings);
    const data=JSON.parse(await readFile(join(output,'shops.json'),'utf8'));
    const glb=await readFile(join(output,'shops.glb'));
    expect(data).toMatchObject({...MARKERS,model:{sha256:digest(glb)}});
    const model=(await new NodeIO().readBinary(glb)).getRoot();
    expect(model.getExtras()).toMatchObject({...MARKERS,floorId});
    const parts=model.listMeshes().map(mesh=>{
      const primitive=mesh.listPrimitives()[0];
      return {kind:mesh.getName(),positions:primitive.getAttribute('POSITION')!.getArray(),indices:primitive.getIndices()!.getArray()} as Part;
    });
    return {data,parts};
  };
  return {root,plan,dimensions,build};
}

it.each([false,true])('holds entrances at either edge of a wall and preserves the courtyard (extended shop %s)',async extended=>{
  const {build,dimensions}=await fixture(extended);
  const {data,parts}=await build({...dimensions,scaleMPerPx:.05});
  expect(data.spaces.map((s:any)=>s.name)).toEqual(['茶屋','花店']);
  expect(data.spaces[0].areaM2).toBeCloseTo((180*140-48*36+(extended?408:0))*.05**2);
  expect(data.spaces[1].entrances).toEqual([]);
  expect(data.spaces[0].entrances).toHaveLength(2);
  expect(data.collisions.filter((s:any)=>s.role==='held')).toHaveLength(2);
  expect(data.collisions.filter((s:any)=>s.role==='lintel')).toHaveLength(2);
  expect(data.collisions.filter((s:any)=>s.a.x===10 && s.b.x===10)).toHaveLength(1);
  const ground=stationGround(parts), open=stationGround(parts.filter(p=>p.kind!=='door'));
  expect(ground.stand([4,-4,5])).toBeNull();
  expect(ground.stand([2,-4,5])).not.toBeNull();
  expect(open.move([2,-4,7.5],0,1.5)).toBeNull();
  for (const x of [4,8]) {
    expect(ground.move([x,-4,7.5],0,1.5)).toBeNull();
    expect(open.move([x,-4,7.5],0,1.5)).not.toBeNull();
  }
});

it('uses the pinned station fit once, retains restrictions and refuses a rejected check or an unrelated floor',async()=>{
  const {root,plan,build,dimensions}=await fixture();
  const provenance={source:'Test',member:'s.gml',sourceSha256:'0'.repeat(64),license:'Test',credit:'Test',
    geometry_status:'UNVERIFIED',navigation_use:'NOT_FOR_ROUTING',frame:{crs:'EPSG:6697',origin:[35.7,139.7,0],units:'m',gltfAxes:['east','height','-north']}};
  const model=stationMesh(provenance);
  model.add({kind:'floor',rings:[[[0,0,0],[0,10,0],[10,0,0],[0,0,0]]]});
  const glb=Buffer.from((await model.finish()).glb);
  await writeFile(join(root,'station.glb'),glb);
  await writeFile(join(root,'report.json'),JSON.stringify({schema:'gteki.station-build/1',id:'test',...provenance,model:{file:'station.glb',sha256:digest(glb)}}));
  const landmarks=[[0,0],[350,0],[350,290],[0,290],[100,100]].map(([x,y],i)=>({pixel:[x,y],en:[10+y*.05,-22+x*.05],role:i===4?'check':'fit',id:'P'+i}));
  const registration={stationId:'test',stationSha256:digest(glb),plan,floorId,references:{source:'Test',license:'Own',credit:'Test',usage:'geometry'},
    landmarks,features:[{id:'paid',kind:'point',pixels:[[70,70]],paid:true,restriction:'Staff only'}]};
  const fit=join(root,'fit.json'), spec={...dimensions,stationDir:'.',registrationManifest:'fit.json'};
  await writeFile(fit,JSON.stringify(registration));
  const {data,parts}=await build(spec);
  expect(data.registration.features[0]).toMatchObject({paid:true,restriction:'Staff only'});
  expect(data.spaces.map((s:any)=>s.extrapolated)).toEqual([false,true]);
  expect(stationGround(parts).stand([12,-4,20])).not.toBeNull();
  await expect(build({...spec,scaleMPerPx:.1})).rejects.toThrow();
  await writeFile(fit,JSON.stringify({...registration,floorId:'demo:3F'}));
  await expect(build(spec)).rejects.toThrow(/floor/i);
  landmarks[4].en[0]+=3;
  await writeFile(fit,JSON.stringify(registration));
  await expect(build(spec)).rejects.toThrow(/reject/i);
});

it('requires bound heights and an explicit scale without a station fit',async()=>{
  const {build,dimensions}=await fixture();
  for (const change of [{scaleMPerPx:undefined},{scaleMPerPx:0},{openingHeightM:4},{floorId:'demo:1F'},{planSha256:'0'.repeat(64)}])
    await expect(build({...dimensions,scaleMPerPx:.05,...change})).rejects.toThrow();
});
