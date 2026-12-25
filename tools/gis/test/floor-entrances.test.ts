// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors

import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { PNG } from 'pngjs';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { digest, floorOcr } from '../src/floor-ocr.js';
import { floorEntrances } from '../src/floor-entrances.js';
import { MARKERS } from '../src/floor-ocr-score.js';

const mask = process.umask();
let root: string;
beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), 'entrances-'));
  vi.stubEnv('GTEKI_GIS_STORE', join(root, 'store'));
});
afterAll(async () => {
  process.umask(mask);
  vi.unstubAllEnvs();
  await rm(root, { recursive:true, force:true });
});

async function plan(gaps: [number,number][], other='通路', turn=false, reverse=false, shop='喫茶青空', variant='plain') {
  const dir = await mkdtemp(join(root,'plan-')), size = 240, image = new PNG({width:size,height:size});
  image.data.fill(255);
  // Horizontal 5px wall, then transpose and reflect the whole drawing, including the labels.
  for (let y=20; y<220; y++) for (let x=20; x<220; x++) {
    const v = reverse ? size-1-y : y, offset = 4*(turn ? x*size+v : v*size+x);
    const opening = gaps.some(([a,b]) => a<=x && x<b);
    if (variant==='inside' && (x<40 || x>=200 || y<120 || y>=200)) image.data[offset] = 135;
    else if (variant==='inside' && (x<45 || x>=195 || y>=195)) image.data.fill(36,offset,offset+3);
    else if (y<120) image.data[offset] = 135;
    else if (variant.startsWith('dark') && (y>=125 || opening)) image.data.set([104,108,115],offset);
    else if (y>=125 || opening) image.data[offset+2] = 150;
    else image.data.fill(36,offset,offset+3);
  }
  if (variant==='bar' || variant==='dark-letter') {
    // The nearby OCR box causes the original detector to restore the mark to the passage.
    for (let y=variant==='bar'?121:125; y<126; y++) for (let x=96; x<124; x++) {
      const p = 4*(y*size+x);
      image.data.fill(22,p,p+3);
    }
  }
  const scope = {station:'架空駅',store:'百貨店',buildingId:null,floor_label:'B1'};
  const listing = Buffer.from(JSON.stringify({navigation_use:'NOT_FOR_ROUTING',notice:'Test',stores:[],
    records:['喫茶青空','茶舗'].map(name_ja => ({...scope,name_ja,latin_names:[],categories:[],sources:[]}))}));
  const png = PNG.sync.write(image), input = join(dir,'ocr.json');
  await writeFile(join(dir,'floor.png'),png);
  await writeFile(join(dir,'directory.json'),listing);
  await writeFile(input,JSON.stringify({floorId:'test:B1',
    plan:{file:'floor.png',width:size,height:size,sha256:digest(png),usage:'geometry',source:'Test',credit:'Test',license:'Own work'},
    directory:{...scope,file:'directory.json',sha256:digest(listing)}}));
  const report = await floorOcr(input,async () => ({
    engine:{name:'Test',revision:1,languages:['ja-JP']},
    regions:[[shop,other].map((text,i) => {
      const y = (i===0)!==reverse ? 55 : 155;
      const [x0,y0] = i && (variant==='bar' || variant==='dark-letter') ? [85,124] : turn ? [y,65] : [65,y];
      return {text,confidence:1,box:[x0/size,1-(y0+20)/size,50/size,20/size]};
    })],
  }));
  const result = await floorEntrances(input,join(report.output,'ocr-report.json'));
  const data = JSON.parse(await readFile(join(result.output,'entrances.json'),'utf8'));
  expect(data).toMatchObject({...MARKERS,format:'floor-entrances/1',plan:{sha256:digest(png)}});
  return data;
}

it.each([[false,false],[false,true],[true,false],[true,true]])('locates both bounded gaps in image coordinates (transpose %s, reflect %s)', async (turn,reverse) => {
  const data = await plan([[56,86],[142,166]],'通路',turn,reverse);
  const seam = reverse ? 115 : 120;
  expect(data.entrances).toEqual([[56,30],[142,24]].map(([start,width]) => expect.objectContaining({
    shopId:reverse?'region-2':'region-1', passageId:reverse?'region-1':'region-2',
    box:turn?[seam,start,5,width]:[start,seam,width,5], widthPx:width,
  })));
});

it('does not invent a door on a solid wall, an unlined frontage, a narrow nick or an open corner', async () => {
  for (const gaps of [[],[[20,220]],[[50,53]],[[20,75],[196,220]]] as [number,number][][]) {
    const data = await plan(gaps);
    expect(data.entrances).toEqual([]);
    expect(data.regions.some((r:any) => r.classification.kind==='shop')).toBe(true);
  }
});

it('does not connect a second shop, exit, courtyard or shop without directory evidence', async () => {
  for (const other of ['茶舗','出口','中庭']) expect((await plan([[60,90]],other)).entrances).toEqual([]);
  expect((await plan([[60,90]],'通路',false,false,'未知店名')).entrances).toEqual([]);
});

it.each(['dark','inside'])('recognizes an opening facing a %s passage', async variant => {
  const data = await plan([[95,125]],'通路',false,false,'喫茶青空',variant);
  expect(data.regions.map((r:any) => r.classification.reason)).toEqual(['directory','passage']);
  expect(data.entrances.map((e:any) => e.box)).toEqual([[95,120,30,5]]);
});

it('distinguishes a masked obstruction from lettering just beyond a dark opening', async () => {
  const boxes = [];
  for (const variant of ['bar','dark-letter']) {
    const data = await plan([[95,125]],'通路',false,false,'喫茶青空',variant);
    expect(data.regions.map((r:any) => r.classification.reason)).toEqual(['directory','passage']);
    boxes.push(data.entrances.map((e:any) => e.box));
  }
  expect(boxes).toEqual([[],[[95,120,30,5]]]);
});
