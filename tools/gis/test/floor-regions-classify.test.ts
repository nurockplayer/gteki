// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors

import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { PNG } from 'pngjs';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { digest, floorOcr } from '../src/floor-ocr.js';
import { floorRegionsClassify } from '../src/floor-regions-classify.js';
import { floorRegionsScore } from '../src/floor-regions-score.js';
import { MARKERS } from '../src/floor-ocr-score.js';
import type { Box } from '../src/floor-ocr-regions.js';

const mask = process.umask();
let root: string;
beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), 'region-classes-'));
  vi.stubEnv('GTEKI_GIS_STORE', join(root, 'store'));
});
afterAll(async () => {
  process.umask(mask);
  vi.unstubAllEnvs();
  await rm(root, { recursive: true, force: true });
});

const scope = { station:'架空駅', store:'百貨店', buildingId:null, floor_label:'B1' };
const names = ['喫茶青空','南口','出口珈琲','花屋','花屋','茶舗'];
const listing = Buffer.from(JSON.stringify({ navigation_use:'NOT_FOR_ROUTING', notice:'Test', stores:[],
  records:names.map(name_ja => ({ ...scope, name_ja, latin_names:[], categories:[], sources:[] })) }));
const outer = [[20,20],[220,20],[220,200],[20,200]], hole = [[55,55],[155,55],[155,130],[55,130]];
type Print = [text:string, box:Box, confidence?:number];
const label: Print = ['喫茶青空',[50,150,90,22]];

async function fixture(prints: Print[], options: { kiosk?:boolean; tint?:boolean; small?:boolean; noList?:boolean; logo?:boolean; halves?:boolean } = {}) {
  const dir = await mkdtemp(join(root,'fixture-')), width = 420, height = 230;
  const image = new PNG({ width,height });
  image.data.fill(255);
  function fill(x:number,y:number,w:number,h:number,red:number) {
    for (let j=y; j<y+h; j++) for (let i=x; i<x+w; i++) image.data[(j*width+i)*4]=red;
  }
  fill(20,20,200,180,120);
  fill(240,20,160,180,180);
  fill(55,55,options.small?24:100,options.small?24:75,options.tint?205:255);
  if (options.kiosk) fill(84,74,36,34,160);
  if (options.logo) for (const x of [69,89,109,129]) {
    for (let y=70; y<120; y++) for (let i=x; i<x+6; i++) image.data.fill(20, 4*(y*width+i), 4*(y*width+i)+3);
  }
  if (options.halves) {
    fill(20,20,190,180,120);
    fill(210,20,190,180,180);
  }
  const png = PNG.sync.write(image), plan = {file:'floor.png',width,height,sha256:digest(png),usage:'geometry',source:'Test',credit:'Fixture',license:'Own work'};
  const manifest = Buffer.from(JSON.stringify({floorId:'fixture:B1',plan,
    directory:options.noList?undefined:{...scope,file:'directory.json',sha256:digest(listing)} }));
  const input = join(dir,'ocr.json');
  await writeFile(input,manifest);
  await writeFile(join(dir,plan.file),png);
  await writeFile(join(dir,'directory.json'),listing);
  const ocr = await floorOcr(input, async () => ({
    engine:{name:'Test',revision:1,languages:['ja-JP']},
    regions:[prints.map(([text,[x,y,w,h],confidence=1]) => ({text,box:[x/width,1-(y+h)/height,w/width,h/height],confidence}))],
  }));
  const report = join(ocr.output,'ocr-report.json');
  const result = await floorRegionsClassify(input,report);
  const path = join(result.output,'region-classes.json');
  const data = JSON.parse(await readFile(path,'utf8'));
  const truth = join(dir,'region-control.json');
  await writeFile(truth,JSON.stringify({...MARKERS,format:'floor-regions-truth/1',status:'control',edition:'v1',floorId:'fixture:B1',
    manifestSha256:digest(manifest),planSha256:plan.sha256,attested:{blind:false,complete:true},regions:[{id:'shop',outer,holes:[hole]}]}));
  return {input,report,path,data,result,truth,kinds:data.regions.map((r:any) => r.classification.kind)};
}

it('keeps every id, excludes an enclosed paper-colour void, and leaves a blank kiosk in it for review', async () => {
  const {data,result,kinds} = await fixture([label,['通路',[280,70,60,20]]],{kiosk:true});
  expect(data).toMatchObject({...MARKERS,format:'floor-regions-classes/1'});
  // The raw detector flags the outer shop as ambiguous because it encloses two regions.
  expect(data.regions[0].status).toBe('ambiguous');
  expect(kinds).toEqual(['review','non-shop','non-shop','review']);
  expect(result).toMatchObject({shop:0,nonShop:2,review:2});
  expect(data.regions.map((r:any) => r.id)).toEqual(['region-1','region-2','region-3','region-4']);
  expect(data.regions[2].classification).toMatchObject({reason:'courtyard',parentId:'region-1'});
  expect(data.regions[2].holes).toHaveLength(1);
  expect(data.regions[3].lineIds).toEqual([]);
});

it('keeps a unique shop around a blank courtyard and retains an independent unlabelled unit', async () => {
  const {result,kinds} = await fixture([label]);
  expect(kinds).toEqual(['shop','review','non-shop']);
  expect(result).toMatchObject({shop:1,nonShop:1,review:1});
});

it('does not reject a small opening, a different fill, or a labelled unit as a courtyard', async () => {
  for (const opt of [{small:true},{tint:true}]) expect((await fixture([label],opt)).kinds[2]).toBe('review');
  expect((await fixture([label,['茶舗',[68,75,50,18]]])).kinds[2]).toBe('shop');
  expect((await fixture([])).kinds).toEqual(['review','review','review']);
});

it('distinguishes whole facility labels, names and conflicts without assigning an identity', async () => {
  for (const [text,kind] of [['出口珈琲','shop'],['ＥＡＳＴ　ＥＸＩＴ','non-shop'],['お手洗い','non-shop'],
    ['凡例','non-shop'],['南口','review'],['花屋','review'],['42','review'],['新宿通路店','review']]) {
    expect((await fixture([[text,[260,80,100,22]]])).kinds[1],text).toBe(kind);
  }
  for (const lines of [[['出口',[260,80,100,22],.2]], [['茶舗',[260,80,100,22],.2]],
    [['通路',[190,80,98,20]]], [['茶舗',[260,80,100,22]],['階段',[260,120,80,22]]]] as Print[][]) {
    expect((await fixture(lines)).kinds[1]).toBe('review');
  }
});

it('keeps an unread logo inside a paper-coloured unit when the strokes have no region of their own', async () => {
  const {input,report,path,data,kinds,truth} = await fixture([label],{logo:true});
  expect(data.regions).toHaveLength(3);
  expect(data.regions[2].holes).toHaveLength(4);
  expect(kinds[2]).toBe('review');
  const control = JSON.parse(await readFile(truth,'utf8'));
  control.regions.push({id:'inner',outer:hole,holes:[]});
  await writeFile(truth,JSON.stringify(control));
  const {output} = await floorRegionsScore(input,truth,report,path);
  const score = JSON.parse(await readFile(join(output,'score.json'),'utf8'));
  expect(score.classified.retained[1]).toMatchObject({tp:2,fn:0});
});

it('reassigns equal halves when the baseline winner is excluded', async () => {
  const {input,report,path,kinds,truth} = await fixture([['通路',[50,80,100,20]],['茶舗',[250,80,90,20]]],{halves:true});
  expect(kinds).toEqual(['non-shop','shop']);
  const control = JSON.parse(await readFile(truth,'utf8'));
  control.regions = [{id:'whole',outer:[[20,20],[400,20],[400,200],[20,200]],holes:[]}];
  await writeFile(truth,JSON.stringify(control));
  const {output} = await floorRegionsScore(input,truth,report,path);
  const score = JSON.parse(await readFile(join(output,'score.json'),'utf8'));
  expect(score.scores[0].pairs).toEqual([{truth:'whole',candidate:'region-1',iou:.5}]);
  for (const subset of [score.classified.retained,score.classified.shopsOnly]) {
    expect(subset[0].pairs).toEqual([{truth:'whole',candidate:'region-2',iou:.5}]);
  }
});

it('replays classifications before scoring, keeps the raw baseline and counts abstentions separately', async () => {
  const {input,report,path,data,truth,kinds} = await fixture([label,['WC',[305,88,45,20]]],{noList:true});
  expect(kinds).toEqual(['review','non-shop','non-shop']);
  const {output} = await floorRegionsScore(input,truth,report,path);
  const score = JSON.parse(await readFile(join(output,'score.json'),'utf8'));
  expect(score.scores[2]).toMatchObject({tp:1,fp:2,fn:0});
  expect(score.classified.retained[2]).toMatchObject({tp:1,fp:0,fn:0});
  expect(score.classified.shopsOnly[2]).toMatchObject({tp:0,fp:0,fn:1});
  expect(score.classified.sha256).toBe(digest(await readFile(path)));
  data.regions[0].classification.kind='shop';
  await writeFile(path,JSON.stringify(data));
  await expect(floorRegionsScore(input,truth,report,path)).rejects.toThrow(/region-classes/);
});
