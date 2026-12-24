// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors

import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { PNG } from 'pngjs';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { floorOcr } from '../src/floor-ocr.js';
import { floorOcrScore } from '../src/floor-ocr-score.js';
import { overlap, pairBoxes } from '../src/floor-ocr-score-pairs.js';

type Box = [left: number, top: number, width: number, height: number];
const digest = (data: string | Buffer) => createHash('sha256').update(data).digest('hex');

const WIDTH = 400, HEIGHT = 300;
const sheet = (grey: number) => {
  const image = new PNG({ width: WIDTH, height: HEIGHT });
  image.data.fill(grey);
  for (let i = 3; i < image.data.length; i += 4) image.data[i] = 255;
  return PNG.sync.write(image);
};
const PLAN = sheet(250), OTHER_PLAN = sheet(240);

const SCOPE = { station: '架空駅', store: '架空百貨店', buildingId: null as string | null, floor_label: 'B1' };
const shop = (name_ja: string, latin_names: string[] = [], scope = {}) => ({ ...SCOPE, ...scope, name_ja, latin_names, categories: [], sources: [] });
// Records 0 and 5 belong to another floor and another building. 2 and 3 share a Latin name, and all but 4 share Arcade.
const RECORDS = [
  shop('喫茶コトリ', ['Arcade'], { floor_label: 'B2' }), shop('喫茶コトリ', ['Kotori', 'Arcade']), shop('パン工房', ['Bakery', 'ARCADE']),
  shop('麦の音', ['BAKERY', 'Ａｒｃａｄｅ']), shop('花屋リリー', ['Lily']), shop('薬のハル', ['Haru', 'Arcade'], { buildingId: 'bldg-2' }),
];
const LISTING = JSON.stringify({ navigation_use: 'NOT_FOR_ROUTING', notice: 'Synthetic listing', stores: [], records: RECORDS });
const ENGINE = { revision: 7, name: 'Fixture engine', languages: ['ja-JP', 'en-US'], os: 'Fixture OS 1' };

const mask = process.umask();
let temp: string;
beforeAll(async () => {
  temp = await mkdtemp(join(tmpdir(), 'floor-ocr-score-'));
  vi.stubEnv('GTEKI_GIS_STORE', join(temp, 'store'));
  await writeFile(join(temp, 'floor.png'), PLAN);
  await writeFile(join(temp, 'directory.json'), LISTING);
});
afterAll(async () => {
  process.umask(mask);
  vi.unstubAllEnvs();
  await rm(temp, { recursive: true, force: true });
});

type Label = [text: string, box: Box, records?: number[] | null];
type Print = [text: string, box: Box];
type Json = Record<string, any>;
interface Case {
  labels?: Label[]; prints?: Print[]; area?: Box; listed?: boolean;
  /** Changes to the finished files. */
  truth?: (truth: Json) => unknown; report?: (report: Json) => unknown;
}

/** Writes a manifest, the report that the real floor-ocr makes of these prints, and a truth for the same manifest, beside the plan and the listing. */
async function save({ labels = [], prints = [], area = [0, 0, WIDTH, HEIGHT], listed = true, truth: editTruth = () => {}, report: editReport = () => {} }: Case, folder = temp) {
  const paths = ['ocr.json', 'truth.json', 'report.json'].map(name => join(folder, name)) as [string, string, string];
  const plan = { sha256: digest(PLAN), width: WIDTH, height: HEIGHT, source: 'Synthetic drawing', credit: 'Fixture Metro', license: 'Own work', usage: 'geometry' };
  const directory = { sha256: digest(LISTING), ...SCOPE };
  const manifest = JSON.stringify({ floorId: 'fixture-metro:B1', plan: { file: 'floor.png', ...plan }, ...(listed ? { directory: { file: 'directory.json', ...directory } } : {}) });
  await writeFile(paths[0], manifest);
  const { output } = await floorOcr(paths[0], async () => ({
    engine: ENGINE,
    regions: [prints.map(([text, [x, y, w, h]]) => ({ text, confidence: 0.5, box: [x / WIDTH, 1 - (y + h) / HEIGHT, w / WIDTH, h / HEIGHT] }))],
  }));
  const report = JSON.parse(await readFile(join(output, 'ocr-report.json'), 'utf8'));
  editReport(report);
  await writeFile(paths[2], JSON.stringify(report));
  const truth = {
    format: 'floor-ocr-truth/1', status: 'final', floorId: 'fixture-metro:B1', manifestSha256: digest(manifest), plan, directory: listed ? directory : null,
    edition: '2026 winter leaflet', area, lines: structuredClone(labels).map(([text, box, records = null], i) => ({ id: `label-${i + 1}`, text, box, records })),
    attested: { blind: true, complete: true }, geometry_status: 'UNVERIFIED', navigation_use: 'NOT_FOR_ROUTING', routable: false,
  };
  editTruth(truth);
  await writeFile(paths[1], JSON.stringify(truth));
  return paths;
}
const outputs = () => readdir(join(temp, 'store', 'out', 'floor-ocr-score')).catch(() => []);
async function score(input: Case): Promise<Json> {
  const { output } = await floorOcrScore(...await save(input));
  return JSON.parse(await readFile(join(output, 'score.json'), 'utf8'));
}

const cwd = fileURLToPath(new URL('..', import.meta.url));
/** The real command: its exit code and what it prints. */
const gis = (args: string[]) =>
  promisify(execFile)(join(cwd, 'node_modules/.bin/tsx'), ['src/cli.ts', ...args], { cwd, env: { ...process.env, GTEKI_GIS_STORE: join(temp, 'store') } })
    .then(({ stdout, stderr }) => ({ code: 0, stdout, stderr }), ({ code, stdout, stderr }) => ({ code, stdout, stderr }));

const A: Box = [20, 20, 100, 20], B: Box = [20, 80, 100, 20], C: Box = [20, 140, 100, 20], D: Box = [220, 200, 100, 20];
const BASIC: Case = { labels: [['喫茶コトリ', A, [1]], ['中央改札', B], ['花屋リリー', C, [4]]], prints: [['喫茶コトリ', A], ['中央政札', B], ['出口', D]] };

it('scores one good, one wrong, one missed and one extra line', async () => {
  const paths = await save(BASIC), { output, ...counts } = await floorOcrScore(...paths);
  expect(counts).toEqual({
    references: 3, predictions: 3, matched: 2, missed: 1, extra: 1, outside: 0, crossing: 0, exactRaw: 1, exactNormalized: 1,
    suggested: 1, correctShops: 1, falseSuggestions: 0, missedShops: 1,
  });
  expect((await readdir(output)).sort()).toEqual(['score.html', 'score.json']);
  for (const name of ['score.html', 'score.json']) expect((await stat(join(output, name))).mode & 0o777).toBe(0o600);

  const [manifest, truth, report] = await Promise.all(paths.map(path => readFile(path)));
  const { plan, directory } = JSON.parse(truth.toString()), text = await readFile(join(output, 'score.json'), 'utf8');
  const reading = (id: string, text: string, box: Box, records: number[] = []) => ({ id, text, box, confidence: 0.5, status: records.length ? 'suggested' : 'text', records });
  expect(JSON.parse(text)).toEqual({
    format: 'floor-ocr-score/1', floorId: 'fixture-metro:B1', plan, directory, edition: '2026 winter leaflet', area: [0, 0, WIDTH, HEIGHT],
    attested: { blind: true, complete: true, basis: 'STATED_BY_ANNOTATOR_NOT_VERIFIED' }, engine: ENGINE,
    geometry_status: 'UNVERIFIED', navigation_use: 'NOT_FOR_ROUTING', routable: false,
    inputs: { manifestSha256: digest(manifest), truthSha256: digest(truth), reportSha256: digest(report), planSha256: digest(PLAN), directorySha256: digest(LISTING) },
    method: { minIou: 0.45, pairing: expect.any(String), normalization: expect.any(String) },
    lines: {
      references: 3, predictions: 3, matched: 2, missed: 1, extra: 1, outside: 0, crossing: 0, exactRaw: 1, exactNormalized: 1,
      precision: { count: 2, of: 3, rate: 2 / 3 }, recall: { count: 2, of: 3, rate: 2 / 3 }, f1: { count: 4, of: 6, rate: 2 / 3 },
      exactOfAll: { count: 1, of: 3, rate: 1 / 3 }, exactOfMatched: { count: 1, of: 2, rate: 1 / 2 },
    },
    // One letter misread, five missed, two read where nothing is printed.
    characters: { inPairs: 1, missed: 5, extra: 2, errorRate: { count: 8, of: 14, rate: 8 / 14 } },
    shops: {
      references: { unique: 2, ambiguous: 0, unlisted: 0 }, suggested: 1, correct: 1, falseSuggestions: 0, suggestedForAmbiguous: 0,
      precision: { count: 1, of: 1, rate: 1 }, recall: { count: 1, of: 2, rate: 1 / 2 },
      candidateSets: { total: 0, same: 0, partial: 0, wrong: 0 }, missed: { unique: 1, ambiguous: 0 },
    },
    pairs: [
      { truth: { id: 'label-1', text: '喫茶コトリ', box: A, records: [1] }, reading: reading('line-1', '喫茶コトリ', A, [1]), iou: 1, text: 'same', characterErrors: 0, shop: 'correct' },
      { truth: { id: 'label-2', text: '中央改札', box: B, records: null }, reading: reading('line-2', '中央政札', B), iou: 1, text: 'different', characterErrors: 1, shop: null },
    ],
    missed: [{ truth: { id: 'label-3', text: '花屋リリー', box: C, records: [4] }, characterErrors: 5, shop: 'missed' }],
    extra: [{ reading: reading('line-3', '出口', D), characterErrors: 2, shop: null }],
  });
  expect(text).not.toContain(temp);

  const again = await floorOcrScore(...paths);
  expect(again.output).not.toBe(output);
  for (const name of ['score.html', 'score.json']) expect(await readFile(join(again.output, name), 'utf8')).toBe(await readFile(join(output, name), 'utf8'));
});

it('scores a plan without a directory', async () => {
  const { directory, inputs, lines, shops } = await score({ listed: false, labels: [['喫茶コトリ', A, []], ['出口', B]], prints: [['喫茶コトリ', A], ['出口', B]] });
  expect([directory, inputs.directorySha256, lines.exactOfAll.rate]).toEqual([null, null, 1]);
  expect(shops).toMatchObject({ references: { unique: 0, ambiguous: 0, unlisted: 1 }, precision: { count: 0, of: 0, rate: null }, recall: { count: 0, of: 0, rate: null } });
});

it('pairs by place only, so swapped words are found and wrong, in any order of the files', async () => {
  const input: Case = { labels: [['喫茶コトリ', A, [1]], ['花屋リリー', B, [4]]], prints: [['花屋リリー', A], ['喫茶コトリ', B]] };
  const swapped = await score(input);
  expect(swapped.lines).toMatchObject({ matched: 2, missed: 0, extra: 0, exactNormalized: 0, precision: { rate: 1 }, recall: { rate: 1 } });
  expect(swapped.shops).toMatchObject({ suggested: 2, correct: 0, falseSuggestions: 2, precision: { count: 0, of: 2, rate: 0 }, missed: { unique: 2 } });
  const { inputs: _, ...turned } = await score({ ...input, truth: t => t.lines.reverse(), report: r => r.lines.reverse() }), { inputs: __, ...straight } = swapped;
  expect(turned).toEqual(straight);
});

it('counts a name at every place where it is printed, and a second reading of one place as extra', async () => {
  const { lines, pairs, missed, extra } = await score({
    labels: [['HOTEL', A], ['HOTEL', B], ['HOTEL', C]],
    // The better placed reading of A is wrong. It stays paired, as the text plays no part.
    prints: [['HOTEL', [20, 20, 100, 18]], ['MOTEL', A], ['HOTEL', C]],
  });
  expect(lines).toMatchObject({ references: 3, predictions: 3, matched: 2, missed: 1, extra: 1, exactNormalized: 1 });
  expect(pairs.map(({ truth, reading }: Json) => [truth.box, reading.text])).toEqual([[A, 'MOTEL'], [C, 'HOTEL']]);
  expect([missed[0].truth.box, extra[0].reading.box]).toEqual([B, [20, 20, 100, 18]]);
});

it('gives the first id to a place that was read twice in the same box, whatever the texts and the order', async () => {
  const input: Case = { labels: [['HOTEL', A]], prints: [['MOTEL', A], ['HOTEL', A]] };
  for (const report of [() => {}, (r: Json) => r.lines.reverse()]) expect((await score({ ...input, report })).pairs[0].reading).toMatchObject({ id: 'line-1', text: 'MOTEL' });
});

it('folds width, case and spaces and counts letters as code points', async () => {
  const { lines, characters, pairs } = await score({
    labels: [['ＡＢＣ　カフェ', A], ['𠮷野家', B], ['出口', C]], prints: [['abc ｶﾌｪ', A], ['吉野家', B], ['出口', C]],
  });
  expect(lines).toMatchObject({ matched: 3, exactRaw: 1, exactNormalized: 2, exactOfAll: { count: 2, of: 3 } });
  expect(pairs.map(({ text }: Json) => text)).toEqual(['equivalent', 'different', 'same']);
  expect(characters).toEqual({ inPairs: 1, missed: 0, extra: 0, errorRate: { count: 1, of: 11, rate: 1 / 11 } });
});

it('accepts an overlap of exactly 0.45 and nothing below', async () => {
  // Two boxes of 29 pixels, 11 apart, share 18 of 40. 12 apart they share 17 of 41.
  const shifted = (by: number): Case => ({ labels: [['出口', [40, 40, 29, 10]]], prints: [['出口', [40 + by, 40, 29, 10]]] });
  const edge = await score(shifted(11));
  expect([edge.lines.matched, edge.pairs[0].iou]).toEqual([1, 0.45]);
  expect((await score(shifted(12))).lines).toMatchObject({ matched: 0, missed: 1, extra: 1 });
});

it('gives up a better overlap where that makes one more pair, and then takes the largest total', () => {
  // The second reading fits only the first truth, which agrees most with the first reading.
  const truth: Box[] = [[0, 0, 100, 10], [30, 0, 100, 10]], readings: Box[] = [[5, 0, 100, 10], [-30, 0, 100, 10]];
  expect(overlap(truth[0], readings[0])).toBeGreaterThan(overlap(truth[1], readings[0]));
  expect(pairBoxes(truth, readings).map(({ truth: t, reading }) => [t, reading])).toEqual([[0, 1], [1, 0]]);

  // Against every possible pairing of small crowded plans.
  let seed = 7;
  const random = (below: number) => (seed = seed * 48271 % 2147483647) % below;
  const crowd = (): Box[] => Array.from({ length: 1 + random(5) }, () => [random(30), random(8), 30 + random(20), 10 + random(6)]);
  let conflicts = 0;
  for (let round = 0; round < 300; round++) {
    const some = crowd(), others = crowd(), found = pairBoxes(some, others);
    const best = (t: number, free: number[]): [count: number, total: number] => t === some.length ? [0, 0] : [undefined, ...free].map((r): [number, number] => {
      const iou = r === undefined ? 0 : overlap(some[t], others[r]);
      if (r !== undefined && iou < 0.45) return [-1, 0];
      const [count, total] = best(t + 1, free.filter(other => other !== r));
      return r === undefined ? [count, total] : [count + 1, total + iou];
    }).reduce((a, b) => b[0] > a[0] || b[0] === a[0] && b[1] > a[1] ? b : a);
    const [count, total] = best(0, others.map((_, i) => i));
    expect(found).toHaveLength(count);
    expect(new Set(found.map(({ truth: t }) => t)).size + new Set(found.map(({ reading }) => reading)).size).toBe(2 * count);
    expect(found.reduce((sum, { iou }) => sum + iou, 0)).toBeCloseTo(total, 6);
    if (count > 1) conflicts++;
  }
  expect(conflicts).toBeGreaterThan(50);
});

it('pairs thousands of labels, also where a hundred of them overlap in one chain', () => {
  const apart = Array.from({ length: 3000 }, (_, i): Box => [60 * (i % 60), 20 * Math.floor(i / 60), 50, 12]);
  const chain = Array.from({ length: 100 }, (_, i): Box => [6 * i, 5000, 50, 12]);
  const found = pairBoxes([...apart, ...chain], [...apart, ...chain].map(([x, y, w, h]): Box => [x + 2, y, w, h]));
  expect(found).toHaveLength(3100);
  expect(found.every(({ truth, reading }) => truth === reading)).toBe(true);
});

it('leaves out readings that cross the edge of the area or lie outside it', async () => {
  const { area, lines, characters, extra } = await score({
    area: [100, 100, 100, 100], labels: [['出口', [100, 100, 40, 10]]],
    prints: [['出口', [100, 100, 40, 10]], ['改札', [160, 190, 40, 10]], ['売店', [180, 150, 40, 10]], ['便所', [60, 150, 40, 10]], ['時計', [300, 20, 40, 10]]],
  });
  expect(area).toEqual([100, 100, 100, 100]);
  expect(lines).toMatchObject({ references: 1, predictions: 2, matched: 1, extra: 1, crossing: 1, outside: 2, precision: { count: 1, of: 2 } });
  expect([extra.length, extra[0].reading.text, characters.extra]).toEqual([1, '改札', 2]);
});

it('gives no rate where there is nothing to divide by', async () => {
  const none = { count: 0, of: 0, rate: null };
  const blank = await score({});
  expect(blank.lines).toMatchObject({ precision: none, recall: none, f1: none, exactOfAll: none, exactOfMatched: none });
  expect([blank.characters.errorRate, blank.shops.precision, blank.shops.recall]).toEqual([none, none, none]);

  const unread = await score({ labels: [['出口', A]] });
  expect(unread.lines).toMatchObject({ precision: none, recall: { count: 0, of: 1, rate: 0 }, f1: { count: 0, of: 1, rate: 0 }, exactOfMatched: none });
  expect(unread.characters.errorRate).toEqual({ count: 2, of: 2, rate: 1 });

  const imagined = await score({ prints: [['出口', A]] });
  expect(imagined.lines).toMatchObject({ precision: { count: 0, of: 1, rate: 0 }, recall: none, f1: { count: 0, of: 1, rate: 0 } });
  expect(imagined.characters.errorRate).toEqual({ count: 2, of: 0, rate: null });
});

it('credits a shop only for a single suggestion of the single right record', async () => {
  const at = (i: number): Box => [20, 20 + 25 * i, 100, 15];
  const cases: [label: string, records: number[] | null, print: string | null, result: string | null][] = [
    ['喫茶コトリ', [1], '喫茶コトリ', 'correct'],
    ['花屋リリー', [4], 'KOTORI', 'false'], // another shop's name was read
    ['Lily', null, 'Lily', 'false'], // a person says that this is no shop
    ['Lily', [], 'Lily', 'false'], // a shop that is not in the listing
    ['Kotori', [1, 4], 'Kotori', 'one-of-several'],
    ['Bakery', [2, 3], 'Bakery', 'candidates-same'],
    ['Bakery', [3], 'Bakery', 'candidates-partial'],
    ['Lily', [4], 'Bakery', 'candidates-wrong'],
    ['パン工房', [2], 'パン工场', 'missed'],
    ['麦の音', [2, 3], null, 'missed'],
    ['出口', null, '出口', null],
  ];
  const { shops, pairs, missed } = await score({
    labels: cases.map(([text, records], i) => [text, at(i), records]), prints: [...cases.flatMap(([, , print], i): Print[] => print ? [[print, at(i)]] : []), ['Lily', D]],
  });
  expect([...pairs, ...missed].sort((a: Json, b: Json) => a.truth.box[1] - b.truth.box[1]).map(({ shop }: Json) => shop)).toEqual(cases.map(([, , , result]) => result));
  expect(shops).toEqual({
    references: { unique: 5, ambiguous: 3, unlisted: 1 },
    // The extra Lily is a false suggestion too.
    suggested: 6, correct: 1, falseSuggestions: 4, suggestedForAmbiguous: 1,
    precision: { count: 1, of: 6, rate: 1 / 6 }, recall: { count: 1, of: 5, rate: 1 / 5 },
    candidateSets: { total: 3, same: 1, partial: 1, wrong: 1 }, missed: { unique: 3, ambiguous: 1 },
  });
});

const line = (edit: (line: Json) => unknown) => (file: Json) => edit(file.lines[0]);
/** A line with three candidates, listed from the last to the first and then changed. */
const turned = (edit: (line: Json) => unknown): Case => ({ labels: [['Arcade', A, [1, 2, 3]]], prints: [['Arcade', A]], report: line(l => { l.matches.reverse(); edit(l); }) });
it.each(Object.entries<[input: Case, reason: RegExp]>({
  'a draft': [{ truth: t => { t.status = 'draft'; } }, /truth\.json\.status.*final/],
  'a truth made with the readings in sight': [{ truth: t => { t.attested.blind = false; } }, /attested\.blind/],
  'a truth that is not complete': [{ truth: t => { t.attested.complete = 'yes'; } }, /attested\.complete/],
  'another truth format': [{ truth: t => { t.format = 'floor-ocr-truth/2'; } }, /truth\.json\.format/],
  'a truth without an edition': [{ truth: t => { t.edition = ' '; } }, /edition/],
  'an edition that names a local folder': [{ truth: t => { t.edition = 'scan /Users/someone/plan.pdf'; } }, /edition.*folder/],
  'a truth for routing': [{ truth: t => { t.routable = true; } }, /truth\.json\.routable/],
  'an unknown field': [{ truth: t => { t.score = 1; } }, /score is not a field/],
  'a truth of another manifest': [{ truth: t => { t.manifestSha256 = digest('other'); } }, /truth\.json\.manifestSha256/],
  'a truth of another floor': [{ truth: t => { t.floorId = 'fixture-metro:B2'; } }, /truth\.json\.floorId/],
  'a truth of another building': [{ truth: t => { t.directory.buildingId = 'bldg-2'; } }, /truth\.json\.directory/],
  'a truth with other rights': [{ truth: t => { t.plan.license = 'CC0'; } }, /truth\.json\.plan/],
  'a truth without the directory': [{ truth: t => { t.directory = null; } }, /truth\.json\.directory/],
  'an area beyond the plan': [{ area: [1, 0, WIDTH, HEIGHT] }, /truth\.json\.area/],
  'a label beyond the area': [{ area: [0, 0, 100, 100] }, /truth\.json\.lines\[0\]\.box/],
  'a box between two pixels': [{ truth: line(l => { l.box[0] = 20.5; }) }, /lines\[0\]\.box/],
  'an empty box': [{ truth: line(l => { l.box[2] = 0; }) }, /lines\[0\]\.box/],
  'a blank label': [{ truth: line(l => { l.text = '　'; }) }, /lines\[0\]\.text/],
  'a label id used twice': [{ truth: line(l => { l.id = 'label-2'; }) }, /truth\.json.*same id/],
  'a label box used twice': [{ truth: line(l => { l.box = B; }) }, /truth\.json.*same box/],
  'a label for a shop of another floor': [{ truth: line(l => { l.records = [0]; }) }, /lines\[0\]\.records/],
  'a label for a shop of another building': [{ truth: line(l => { l.records = [5]; }) }, /lines\[0\]\.records/],
  'a label for a record that does not exist': [{ truth: line(l => { l.records = [6]; }) }, /lines\[0\]\.records/],
  'a label that lists a shop twice': [{ truth: line(l => { l.records = [1, 1]; }) }, /lines\[0\]\.records/],
  'a label for a record without a directory': [{ listed: false }, /lines\[0\]\.records/],
  'a report of another manifest': [{ report: r => { r.manifestSha256 = digest('other'); } }, /ocr-report\.json\.manifestSha256/],
  'a report of another plan': [{ report: r => { r.plan.sha256 = digest('other'); } }, /ocr-report\.json\.plan/],
  'a report of another floor': [{ report: r => { r.directory.floor_label = 'B2'; } }, /ocr-report\.json\.directory/],
  'a verified report': [{ report: r => { r.geometry_status = 'VERIFIED'; } }, /ocr-report\.json\.geometry_status/],
  'a report without an engine': [{ report: r => { delete r.engine; } }, /engine/],
  'an engine that names a local folder': [{ report: r => { r.engine.model = '/opt/models/ja.bin'; } }, /engine.*folder/],
  'a confidence above 1': [{ report: line(l => { l.confidence = 1.5; }) }, /lines\[0\]\.confidence/],
  'a reading beyond the plan': [{ report: line(l => { l.box = [390, 0, 20, 10]; }) }, /lines\[0\]\.box/],
  'a reading id used twice': [{ report: line(l => { l.id = 'line-2'; }) }, /ocr-report\.json.*same id/],
  'a status that disagrees with its matches': [{ report: line(l => { l.status = 'text'; }) }, /lines\[0\]\.status/],
  'a match of another floor': [{ report: line(l => { l.matches[0].recordIndex = 0; }) }, /lines\[0\]\.matches/],
  'a match with another name': [{ report: line(l => { l.matches[0].name_ja = '花屋リリー'; }) }, /lines\[0\]\.matches/],
  'a match for another text': [{ report: line(l => { l.text = '出口'; }) }, /lines\[0\]\.matches/],
  'a match that was left out': [{ report: line(l => { l.matches = []; l.status = 'text'; }) }, /lines\[0\]\.matches/],
  'candidates with one left out': [turned(l => l.matches.pop()), /lines\[0\]\.matches/],
  'candidates with one more': [turned(l => l.matches.push({ recordIndex: 4, name_ja: '花屋リリー', matchedName: 'Lily' })), /lines\[0\]\.matches/],
  'candidates with one listed again': [turned(l => l.matches.push(l.matches[0])), /lines\[0\]\.matches/],
  'candidates with one in the place of another': [turned(l => { l.matches[1] = l.matches[0]; }), /lines\[0\]\.matches/],
  'candidates with a null': [turned(l => { l.matches[1] = null; }), /lines\[0\]\.matches/],
  'candidates with a bare record number': [turned(l => { l.matches[1] = 2; }), /lines\[0\]\.matches/],
  'no list of candidates': [turned(l => { l.matches = null; }), /lines\[0\]\.matches/],
  'candidates in an object': [turned(l => { l.matches = { ...l.matches, length: 3 }; }), /lines\[0\]\.matches/],
  'a candidate with an unknown field': [turned(l => { l.matches[1].score = 1; }), /lines\[0\]\.matches/],
  'a candidate without its matched name': [turned(l => { delete l.matches[1].matchedName; }), /lines\[0\]\.matches/],
  'a candidate with another name': [turned(l => { l.matches[1].name_ja = '花屋リリー'; }), /lines\[0\]\.matches/],
  'a candidate with the matched name in other letters': [turned(l => { l.matches[1].matchedName = 'Arcade'; }), /lines\[0\]\.matches/],
  'a candidate with another record number': [turned(l => { l.matches[1].recordIndex = 4; }), /lines\[0\]\.matches/],
  'a candidate of another floor': [turned(l => { l.matches[2].recordIndex = 0; }), /lines\[0\]\.matches/],
  'a candidate of another building': [turned(l => { l.matches[1] = { recordIndex: 5, name_ja: '薬のハル', matchedName: 'Arcade' }; }), /lines\[0\]\.matches/],
  'candidates with the status of a single suggestion': [turned(l => { l.status = 'suggested'; }), /lines\[0\]\.status/],
  'candidates in a report of another manifest': [{ ...turned(() => {}), report: r => { r.lines[0].matches.reverse(); r.manifestSha256 = digest('other'); } }, /ocr-report\.json\.manifestSha256/],
}))('refuses %s and writes no score', async (_, [input, reason]) => {
  const paths = await save({ ...BASIC, ...input }), before = await outputs();
  await expect(floorOcrScore(...paths)).rejects.toThrow(reason);
  expect(await outputs()).toEqual(before);
});

it.each([['floor.png', PLAN, OTHER_PLAN, /plan.*SHA-256/], ['directory.json', LISTING, LISTING + ' ', /directory.*SHA-256/]] as const)('refuses a changed %s', async (name, original, changed, reason) => {
  const paths = await save(BASIC), before = await outputs();
  await writeFile(join(temp, name), changed);
  try {
    await expect(floorOcrScore(...paths)).rejects.toThrow(reason);
  } finally {
    await writeFile(join(temp, name), original);
  }
  expect(await outputs()).toEqual(before);
});

it('shows every error on a page that runs and loads nothing', async () => {
  const { output } = await floorOcrScore(...await save({
    labels: [['<script>alert(1)</script>', A], ['"><img src=x>', C]], prints: [["<b onclick='x'>&amp;", A], ['出口', D]],
    truth: t => { t.edition = '<style>*{}</style>'; },
  }));
  const page = await readFile(join(output, 'score.html'), 'utf8');
  expect(page).toContain('<html lang="zh-Hant">');
  expect(page).toContain("default-src 'none'");
  for (const text of ['讀錯', '漏讀', '多讀', '&#60;script&#62;alert(1)', '&#60;b onclick=&#39;x&#39;&#62;&#38;amp;', '出口', '20, 20, 100, 20', 'UNVERIFIED', 'NOT_FOR_ROUTING']) expect(page).toContain(text);
  expect(page).not.toMatch(/<script|<img|<b |<link|\bsrc=["']|href=|url\(|https?:/i);
  expect(page.match(/<style>/g)).toHaveLength(1);
});

it('scores through the real command, exits with 0 for a low score and prints no words', async () => {
  const paths = await save({ labels: [['喫茶コトリ', A, [1]]], prints: [['出口', A]] }), run = await gis(['floor-ocr-score', ...paths]);
  expect(run).toMatchObject({ code: 0, stderr: '' });
  expect(JSON.parse(run.stdout)).toMatchObject({ output: expect.stringContaining('floor-ocr-score'), matched: 1, exactNormalized: 0, correctShops: 0 });
  expect(run.stdout).not.toMatch(/喫茶|出口/);
}, 60_000);

it('refuses a wrong command line', async () => {
  const paths = await save(BASIC), before = await outputs();
  for (const args of [[], paths.slice(0, 2), [...paths, '--offline']]) {
    const run = await gis(['floor-ocr-score', ...args]);
    expect(run).toMatchObject({ code: 1, stdout: '' });
    expect(run.stderr).toContain('floor-ocr-score <ocr.json> <truth.json> <ocr-report.json>');
  }
  expect(await outputs()).toEqual(before);
}, 60_000);

it('refuses a draft and a damaged file through the real command', async () => {
  const paths = await save({ ...BASIC, truth: t => { t.status = 'draft'; } }), before = await outputs();
  const run = await gis(['floor-ocr-score', ...paths]);
  expect(run).toMatchObject({ code: 1, stdout: '' });
  expect(JSON.parse(run.stderr).error).toMatch(/truth\.json\.status.*final/);
  await writeFile(paths[1], '{"text":"喫茶コトリ"');
  const damaged = await gis(['floor-ocr-score', ...paths]);
  expect(damaged).toMatchObject({ code: 1, stdout: '' });
  expect(JSON.parse(damaged.stderr).error).toBe('truth.json is not valid JSON');
  expect(await outputs()).toEqual(before);
}, 60_000);

// Has its own files and comes last, as it goes on writing files and scores if it runs out of time.
it('gives the same score for the candidates of a line in any order, and changes neither report', async () => {
  const folder = await mkdtemp(join(temp, 'orders-'));
  await writeFile(join(folder, 'floor.png'), PLAN);
  await writeFile(join(folder, 'directory.json'), LISTING);
  const paths = await save({ labels: [['Arcade', A, [1, 2, 3]], ['Arcade', B, [3]], ['Lily', C, [4]]], prints: [['Arcade', A], ['Arcade', B], ['Arcade', C], ['Arcade', D]] }, folder);
  const report = JSON.parse(await readFile(paths[2], 'utf8'));
  expect(report.lines[0]).toMatchObject({ status: 'ambiguous', matches: [{ recordIndex: 1 }, { recordIndex: 2 }, { recordIndex: 3 }] });
  const results = [];
  for (const order of [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]]) {
    const bytes = JSON.stringify({ ...report, lines: report.lines.map((l: Json) => ({ ...l, matches: order.map(i => l.matches[i]) })) });
    await writeFile(paths[2], bytes);
    const { output, ...counts } = await floorOcrScore(...paths);
    expect(await readFile(paths[2], 'utf8')).toBe(bytes);
    const { inputs: { reportSha256, ...inputs }, ...scored } = JSON.parse(await readFile(join(output, 'score.json'), 'utf8'));
    expect(reportSha256).toBe(digest(bytes));
    results.push({ reportSha256, same: { counts, inputs, scored, page: (await readFile(join(output, 'score.html'), 'utf8')).replaceAll(reportSha256, '') } });
  }
  expect(new Set(results.map(({ reportSha256 }) => reportSha256)).size).toBe(6);
  for (const { same } of results) expect(same).toEqual(results[0].same);
  const { shops, pairs, extra } = results[0].same.scored;
  expect(shops.candidateSets).toEqual({ total: 4, same: 1, partial: 1, wrong: 2 });
  expect([...pairs, ...extra].map(({ reading }: Json) => reading.records)).toEqual(Array(4).fill([1, 2, 3]));
});
