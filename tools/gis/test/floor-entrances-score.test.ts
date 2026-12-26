// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors

import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PNG } from 'pngjs';
import { expect, it, vi } from 'vitest';
import { digest } from '../src/floor-ocr.js';
import { MARKERS } from '../src/floor-ocr-score.js';
import { floorEntrances } from '../src/floor-entrances.js';
import { floorEntrancesScore, scoreOpenings } from '../src/floor-entrances-score.js';

const mark = (id:string,x:number,y:number,end:number) => ({id,a:[x,y],b:[end,y]});
const gap = (x:number,y:number,w=30) => ({shopId:'shop',passageId:'hall',box:[x,y-2,w,4]});

it('pairs a reversed opening and reports centre displacement, width and endpoint errors', () => {
  const scores = scoreOpenings([mark('A',40,10,10)], [gap(10,14,36)]);
  expect(scores[0]).toMatchObject({tp:0,fp:1,fn:1,meanCenterPx:null});
  expect(scores[1]).toMatchObject({tp:1,fp:0,fn:0,meanCenterPx:5,meanWidthErrorPx:6});
  expect(scores[1].pairs[0].maxEndpointPx).toBeCloseTo(Math.hypot(6,4));
});

it('reassigns a contested candidate for maximum cardinality at each inclusive tolerance', () => {
  const [strict,normal] = scoreOpenings([mark('A',20,20,50),mark('B',20,28,50)],[gap(20,22),gap(20,12)]);
  expect(strict).toMatchObject({tp:1,fn:1,fp:1,missed:['B'],extra:['C2'],precision:.5,recall:.5,f1:.5});
  expect(normal.pairs.map(p => p.candidate)).toEqual(['C2','C1']);
});

it('keeps diagonal and adjacent openings in the denominator and only pairs compatible orientations', () => {
  const marks = [{id:'V',a:[10,22],b:[10,10]},{id:'D',a:[25,25],b:[35,35]},mark('H',44,30,54)];
  const vertical = {...gap(0,0),box:[8,10,4,12]};
  expect(scoreOpenings(marks,[vertical,gap(25,30,10),gap(54,30,10)])[2]).toMatchObject({tp:1,fn:2,fp:2,missed:['D','H']});
  expect(scoreOpenings([],[])[0]).toMatchObject({precision:null,recall:null,f1:null,meanWidthErrorPx:null});
});

it('accepts only complete bound annotations, separates controls and checks saved candidates', async () => {
  const dir = await mkdtemp(join(tmpdir(),'entrance-score-')), mask = process.umask();
  vi.stubEnv('GTEKI_GIS_STORE',join(dir,'store'));
  try {
    const image = new PNG({width:100,height:100});
    image.data.fill(255);
    const png = PNG.sync.write(image), floorId='fixture:B1';
    const plan = {width:100,height:100,usage:'geometry',license:'Own work',credit:'Test',source:'Fixture',sha256:digest(png)};
    const manifest = JSON.stringify({floorId,plan:{...plan,file:'floor.png'}}), manifestSha256=digest(Buffer.from(manifest));
    const report = {floorId,manifestSha256,plan,directory:null,engine:{name:'Test',revision:1,languages:[]},...MARKERS,lines:[]};
    const a = mark('A',12,15,32);
    const truth = {format:'floor-entrances-truth/1',status:'final',floorId,manifestSha256,planSha256:plan.sha256,
      edition:'<img onerror=bad>',attested:{blind:true,complete:true},...MARKERS,entrances:[a]};
    const paths = ['ocr.json','entrance-truth.json','ocr-report.json'].map(f=>join(dir,f)) as [string,string,string];
    await writeFile(join(dir,'floor.png'),png);
    await writeFile(paths[0],manifest);
    await writeFile(paths[2],JSON.stringify(report));
    for (const patch of [{status:'draft'},{attested:{blind:false,complete:true}},{attested:{blind:true,complete:false}},
      {manifestSha256:'x'},{planSha256:'x'},{floorId:'other:B1'},{routable:true},{regions:[]},
      {entrances:[a,mark('A',55,15,78)]},{entrances:[a,mark('B',32,15,12)]},{entrances:[mark('B',12,15,12)]},
      {entrances:[mark('B',-1,20,45)]},{entrances:[mark('B',1.2,20,45)]}]) {
      await writeFile(paths[1],JSON.stringify({...truth,...patch}));
      await expect(floorEntrancesScore(...paths)).rejects.toThrow();
    }
    await writeFile(paths[1],JSON.stringify(truth));
    const {output} = await floorEntrancesScore(...paths);
    const json = JSON.parse(await readFile(join(output,'score.json'),'utf8'));
    expect(json).toMatchObject({...MARKERS,status:'final',truthSha256:digest(Buffer.from(JSON.stringify(truth)))});
    expect(json.scores[0]).toMatchObject({tp:0,fp:0,fn:1,missed:['A']});
    expect(await readFile(join(output,'score.html'),'utf8')).not.toContain('<img onerror=bad>');
    const run = await floorEntrances(paths[0],paths[2]);
    const saved = join(run.output,'entrances.json');
    const verified = await floorEntrancesScore(...paths,saved);
    expect(JSON.parse(await readFile(join(verified.output,'score.json'),'utf8'))).toEqual({...json,candidatesSha256:digest(await readFile(saved))});
    await expect(floorEntrancesScore(...paths,paths[2])).rejects.toThrow(/entrances.json/);
    await writeFile(paths[1],JSON.stringify({...truth,status:'control',attested:{blind:false,complete:true},entrances:[]}));
    expect((await floorEntrancesScore(...paths)).status).toBe('control');
    await writeFile(paths[2],JSON.stringify({...report,manifestSha256:'0'.repeat(64)}));
    await expect(floorEntrancesScore(...paths)).rejects.toThrow(/manifestSha256/);
  } finally {
    process.umask(mask);
    vi.unstubAllEnvs();
    await rm(dir,{recursive:true,force:true});
  }
});
