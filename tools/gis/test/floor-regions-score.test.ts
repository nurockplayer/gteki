// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors

import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PNG } from 'pngjs';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { digest } from '../src/floor-ocr.js';
import { MARKERS } from '../src/floor-ocr-score.js';
import { floorRegionsScore, measure } from '../src/floor-regions-score.js';
import type { Ring } from '../src/floor-regions-shapes.js';

const rect = (x: number, y: number, w: number, h: number): Ring => [[x,y],[x+w,y],[x+w,y+h],[x,y+h]];
const shape = (id: string, outer: Ring, ...holes: Ring[]) => ({ id, outer, holes });
const full = shape('a', rect(0,0,40,40));
const half = shape('b', rect(0,0,20,40));

it('counts pixel centres, not bounding boxes, including concavities, diagonals and courtyards', () => {
  const l = shape('L', [[0,0],[40,0],[40,20],[20,20],[20,40],[0,40]]);
  const hole = shape('ring', full.outer, rect(10,10,20,20));
  for (const mark of [l, hole]) {
    const { scores } = measure([mark], [full], 40, 40);
    expect(scores.map(s => s.tp)).toEqual([1,1,0]);
    expect(scores[1].meanIoU).toBe(.75);
  }
  const triangle = shape('t', [[0,0],[40,0],[0,40]]);
  expect(measure([triangle], [full], 40, 40).scores[0].tp).toBe(0);
  expect(measure([hole], [shape('inner', hole.holes[0])], 40, 40).overlaps).toEqual([]);
});

it('pairs once at inclusive thresholds and retains split and merge evidence', () => {
  const right = shape('c', rect(20,0,20,40));
  const split = measure([full], [half, right], 40, 40);
  expect(split.scores[0]).toMatchObject({tp:1, fp:1, fn:0, precision:.5, recall:1, f1:2/3, extra:['c']});
  expect(split.overlaps).toHaveLength(2);
  expect(measure([half, right], [full], 40, 40).scores[0]).toMatchObject({tp:1, fp:0, fn:1, missed:['c']});
  expect(measure([], [], 40, 40).scores[0]).toMatchObject({precision:null, recall:null, f1:null, meanIoU:null});
});

it('rejects crossings, backtracks, misplaced or touching holes, overlaps and out-of-range coordinates', () => {
  for (const marks of [
    [shape('x', [[0,0],[40,40],[0,40],[30,0]])], [shape('x', [[0,0],[40,0],[20,0],[0,10]])],
    [shape('x', half.outer, rect(21,1,5,5))], [shape('x', full.outer, rect(0,1,3,4))],
    [shape('x', full.outer, rect(2,2,12,12), rect(3,3,4,4))], [half, full],
    [shape('x', rect(-1,0,10,10))], [shape('x', rect(.1,0,10,10))],
  ]) expect(() => measure(marks, [], 40, 40)).toThrow();
});

let dir: string;
const mask = process.umask();
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'shop-score-'));
  vi.stubEnv('GTEKI_GIS_STORE', join(dir, 'store'));
});
afterAll(async () => {
  vi.unstubAllEnvs();
  process.umask(mask);
  await rm(dir, {recursive:true, force:true});
});

it('binds a final, complete truth to the exact plan, manifest and report and writes a private, inert score', async () => {
  const image = new PNG({ width:100, height:100 });
  image.data.fill(255);
  for (let y=20; y<60; ++y) for (let x=20; x<60; ++x) image.data[4*(y*100+x)] = 50;
  const png = PNG.sync.write(image), floorId = 'fixture:B1';
  const plan = {width:100,height:100,usage:'geometry',license:'Own work',credit:'Test',source:'Fixture',sha256:digest(png)};
  const manifest = JSON.stringify({floorId,plan:{...plan,file:'floor.png'}});
  const manifestSha256 = digest(Buffer.from(manifest));
  const report = {floorId,manifestSha256,plan,directory:null,engine:{name:'Test',revision:1,languages:[]},...MARKERS,lines:[]};
  const truth = {format:'floor-regions-truth/1',status:'final',floorId,manifestSha256,planSha256:plan.sha256,
    edition:'<img onerror=bad>',attested:{blind:true,complete:true},...MARKERS,regions:[shape('S1',rect(20,20,40,40))]};
  const paths = ['ocr.json','region-truth.json','ocr-report.json'].map(f => join(dir,f)) as [string,string,string];
  await writeFile(join(dir,'floor.png'),png);
  await writeFile(paths[0],manifest);
  await writeFile(paths[2],JSON.stringify(report));
  for (const patch of [{status:'draft'}, {attested:{blind:false,complete:true}}, {attested:{blind:true,complete:false}},
    {floorId:'fixture:2F'}, {manifestSha256:'0'.repeat(64)}, {planSha256:'1'.repeat(64)}, {routable:true},
    {regions:[full, {...half, id:full.id}]}, {lines:[]}]) {
    await writeFile(paths[1],JSON.stringify({...truth,...patch}));
    await expect(floorRegionsScore(...paths)).rejects.toThrow();
  }
  await writeFile(paths[1],JSON.stringify(truth));
  const { output } = await floorRegionsScore(...paths);
  const score = JSON.parse(await readFile(join(output,'score.json'),'utf8'));
  expect(score).toMatchObject({...MARKERS,manifestSha256,truthSha256:digest(Buffer.from(JSON.stringify(truth)))});
  expect(score.scores[2]).toMatchObject({tp:1,fp:0,fn:0,meanIoU:1});
  expect(await readFile(join(output,'score.html'),'utf8')).not.toContain('<img onerror=bad>');
  await expect(floorRegionsScore(...paths, paths[2])).rejects.toThrow(/region-candidates/);
  const control = {...truth, status:'control', attested:{blind:false,complete:true}, regions:[]};
  await writeFile(paths[1],JSON.stringify(control));
  const result = await floorRegionsScore(...paths);
  expect(result.status).toBe('control');
  expect(result.scores[0]).toMatchObject({tp:0,fp:1,fn:0});
  await writeFile(paths[2], JSON.stringify({...report, floorId:'other:B1'}));
  await expect(floorRegionsScore(...paths)).rejects.toThrow(/floorId/);
});
