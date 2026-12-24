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
import { floorOcr, type ReadText, type Seen } from '../src/floor-ocr.js';
import { joinRegions, regionsOf } from '../src/floor-ocr-regions.js';
import { readTextOffline } from '../src/floor-ocr-vision.js';

type Box = [left: number, top: number, width: number, height: number];
const digest = (data: string | Buffer) => createHash('sha256').update(data).digest('hex');

const WIDTH = 400, HEIGHT = 300;
function sheet(width = WIDTH, height = HEIGHT, paper = [250, 250, 245, 255]) {
  const image = new PNG({ width, height });
  for (let i = 0; i < image.data.length; i += 4) image.data.set(paper, i);
  return image;
}
const BLANK = PNG.sync.write(sheet());

const SCOPE = { station: '架空駅', store: '架空百貨店', buildingId: 'bldg-1' as string | null, floor_label: 'B1' };
const record = (name_ja: string, latin_names: string[] = [], scope = {}) => ({ ...SCOPE, ...scope, name_ja, latin_names, categories: ['cafe'], sources: [] as unknown[] });
const RECORDS = [
  record('喫茶コトリ', ['Kissa Kotori'], { floor_label: 'B2' }),
  record('喫茶コトリ', ['Kissa Kotori', 'KOTORI']),
  record('パン工房ＡＢＣ', ['ABC Bakery']),
  record('麦の音', ['ABC BAKERY', 'abc bakery']),
  record('書房ミナモ', ['Minamo'], { station: '別駅' }),
  record('花屋リリー', ['Lily'], { store: '別の店' }),
  record('薬のハル', ['Haru'], { buildingId: 'bldg-2' }),
  record('時計のアオ', ['Ao'], { buildingId: null }),
];
const listing = () => ({ navigation_use: 'NOT_FOR_ROUTING', notice: 'Synthetic listing', stores: [] as unknown[], records: structuredClone(RECORDS) });
type Listing = ReturnType<typeof listing>;

const RIGHTS = { source: 'Synthetic drawing, sheet 3', license: 'Own work', credit: 'Fixture Metro', usage: 'geometry' };
const draft = () => ({
  floorId: 'fixture-metro:annex:B1',
  plan: { file: 'floor.png', sha256: digest(BLANK), width: WIDTH, height: HEIGHT, ...RIGHTS },
  directory: { file: 'directory.json', sha256: '', ...SCOPE } as undefined | { file: string; sha256: string } & typeof SCOPE,
});
type Manifest = ReturnType<typeof draft>;

const mask = process.umask();
let temp: string;
beforeAll(async () => {
  temp = await mkdtemp(join(tmpdir(), 'floor-ocr-'));
  vi.stubEnv('GTEKI_GIS_STORE', join(temp, 'store'));
});
afterAll(async () => {
  process.umask(mask);
  vi.unstubAllEnvs();
  await rm(temp, { recursive: true, force: true });
});

/** Writes the plan, the directory and the manifest. `edit` runs after the digests are filled in. */
async function save({ edit = () => {}, list = () => {}, image = BLANK }: { edit?: (manifest: Manifest) => unknown; list?: (listing: Listing) => unknown; image?: Buffer } = {}) {
  const manifest = draft(), directory = listing(), path = join(temp, 'ocr.json');
  list(directory);
  const text = JSON.stringify(directory);
  manifest.plan.sha256 = digest(image);
  manifest.directory!.sha256 = digest(text);
  edit(manifest);
  await writeFile(join(temp, 'floor.png'), image);
  await writeFile(join(temp, 'directory.json'), text);
  await writeFile(path, JSON.stringify(manifest));
  return path;
}
const read = async (output: string) => JSON.parse(await readFile(join(output, 'ocr-report.json'), 'utf8'));
const outputs = () => readdir(join(temp, 'store', 'out', 'floor-ocr')).catch(() => []);

const ENGINE = { name: 'Fixture engine', revision: 7, languages: ['ja-JP', 'en-US'] };
/** An engine that read these texts, one below the other. */
const says = (...texts: string[]): ReadText => async () => ({
  engine: ENGINE,
  regions: [texts.map((text, i): Seen => ({ text, confidence: 0.5, box: [0.1, 0.9 - 0.05 * i, 0.2, 0.04] }))],
});
interface Line { id: string; text: string; box: Box; confidence: number; status: string; matches: { recordIndex: number; name_ja: string; matchedName: string }[] }
async function lines(engine: ReadText, input: Parameters<typeof save>[0] = {}): Promise<Line[]> {
  return (await read((await floorOcr(await save(input), engine)).output)).lines;
}

const cwd = fileURLToPath(new URL('..', import.meta.url));
/** The real command: its exit code and what it prints. */
const gis = (args: string[]) =>
  promisify(execFile)(join(cwd, 'node_modules/.bin/tsx'), ['src/cli.ts', ...args], { cwd, env: { ...process.env, GTEKI_GIS_STORE: join(temp, 'store') } })
    .then(({ stdout, stderr }) => ({ code: 0, stdout, stderr }), ({ code, stdout, stderr }) => ({ code, stdout, stderr }));

it('writes one private report that keeps the raw text and places nothing', async () => {
  const path = await save(), { output, ...summary } = await floorOcr(path, says('喫茶　コトリ', 'ａｂｃ bakery', '中央改札'));
  expect(summary).toEqual({ floorId: 'fixture-metro:annex:B1', lines: 3, suggested: 1, ambiguous: 1 });
  expect(await readdir(output)).toEqual(['ocr-report.json']);
  expect((await stat(join(output, 'ocr-report.json'))).mode & 0o777).toBe(0o600);

  const manifest = JSON.parse(await readFile(path, 'utf8')), { file: _, ...plan } = manifest.plan, { file: __, ...directory } = manifest.directory;
  expect(await read(output)).toEqual({
    floorId: 'fixture-metro:annex:B1', plan, manifestSha256: digest(await readFile(path)), directory, engine: ENGINE,
    geometry_status: 'UNVERIFIED', navigation_use: 'NOT_FOR_ROUTING', routable: false,
    lines: [
      { id: 'line-1', text: '喫茶　コトリ', box: [40, 18, 80, 12], confidence: 0.5, status: 'suggested', matches: [{ recordIndex: 1, name_ja: '喫茶コトリ', matchedName: '喫茶コトリ' }] },
      { id: 'line-2', text: 'ａｂｃ bakery', box: [40, 33, 80, 12], confidence: 0.5, status: 'ambiguous', matches: [
        { recordIndex: 2, name_ja: 'パン工房ＡＢＣ', matchedName: 'ABC Bakery' }, { recordIndex: 3, name_ja: '麦の音', matchedName: 'ABC BAKERY' },
      ] },
      { id: 'line-3', text: '中央改札', box: [40, 48, 80, 12], confidence: 0.5, status: 'text', matches: [] },
    ],
  });
  expect(await readFile(join(output, 'ocr-report.json'), 'utf8')).not.toMatch(/"file"|floor\.png|directory\.json|floor-ocr-/);
});

it('matches whole names only, whatever their width, case and spaces', async () => {
  const found = await lines(says('KISSA  kotori', 'ｋｏｔｏｒｉ', 'ﾊﾟﾝ工房 abc', '喫茶コトリ 本店', '喫茶', 'Kotorl', 'cafe'));
  expect(found.map(({ matches }) => matches.map(({ matchedName }) => matchedName))).toEqual([['Kissa Kotori'], ['KOTORI'], ['パン工房ＡＢＣ'], [], [], [], []]);
});

it('never suggests a record of another station, store, building or floor', async () => {
  const others = ['書房ミナモ', 'Minamo', '花屋リリー', 'Lily', '薬のハル', 'Haru', '時計のアオ', 'Ao'];
  expect((await lines(says(...others))).map(({ status, matches }) => [status, matches])).toEqual(others.map(() => ['text', []]));
  // The same shop is listed on two floors, and only the declared one counts.
  expect((await lines(says('喫茶コトリ')))[0].matches.map(({ recordIndex }) => recordIndex)).toEqual([1]);
});

it('takes a null building as that one scope, not as any building', async () => {
  const found = await lines(says('時計のアオ', '喫茶コトリ', '薬のハル'), { edit: m => { m.directory!.buildingId = null; } });
  expect(found.map(({ status, matches }) => [status, matches.map(({ recordIndex }) => recordIndex)])).toEqual([['suggested', [7]], ['text', []], ['text', []]]);
});

it('reads a plan without a directory and then suggests nothing', async () => {
  const path = await save({ edit: m => { delete m.directory; } }), { output } = await floorOcr(path, says('喫茶コトリ', 'EXIT'));
  const report = await read(output);
  expect(report.directory).toBeNull();
  expect(report.lines.map(({ text, status, matches }: Line) => [text, status, matches])).toEqual([['喫茶コトリ', 'text', []], ['EXIT', 'text', []]]);
});

it('writes the same bytes for the same reading, in whatever order the engine names its fields', async () => {
  // Swift encodes an object in another order in every process.
  const first = { name: 'Fixture engine', revision: 7, os: 'Version 1', languages: ['ja-JP', 'en-US'] };
  const second = { languages: ['ja-JP', 'en-US'], name: 'Fixture engine', os: 'Version 1', revision: 7 };
  const path = await save(), bytes: string[] = [];
  for (const engine of [first, second]) {
    const { output } = await floorOcr(path, async () => ({ engine, regions: (await says('喫茶コトリ', '出口')({ width: 1, height: 1, data: BLANK }, [])).regions }));
    expect((await read(output)).engine).toEqual(first);
    bytes.push(await readFile(join(output, 'ocr-report.json'), 'utf8'));
  }
  expect(bytes[1]).toBe(bytes[0]);
});

it('keeps every repeated label apart, from the top, and leaves out blank lines', async () => {
  const at = (x: number, y: number): Seen => ({ text: '出口', confidence: 1, box: [x, y, 0.1, 0.05] });
  const found = await lines(async () => ({ engine: ENGINE, regions: [[at(0.5, 0.2), at(0.7, 0.8), at(0.1, 0.8), at(0.5, 0.2)]] }));
  expect(found.map(({ id, text, box }) => [id, text, ...box.slice(0, 2)])).toEqual([['line-1', '出口', 40, 45], ['line-2', '出口', 280, 45], ['line-3', '出口', 200, 225], ['line-4', '出口', 200, 225]]);
  expect(await lines(says())).toEqual([]);
  expect((await lines(says('　 ', 'EXIT'))).map(({ id, text }) => [id, text])).toEqual([['line-1', 'EXIT']]);
});

it('turns the shares from the bottom left into whole pixels inside the plan', async () => {
  const boxes: Seen['box'][] = [[0.101, 0.5, 0.2, 0.1], [-0.01, -0.02, 0.5, 0.1], [0.9, 0.95, 0.2, 0.1], [0.5, 0.25, 0.0001, 0.0001], [0, 0, 1, 1]];
  const found = await lines(async () => ({ engine: ENGINE, regions: [boxes.map((box, i) => ({ text: `label ${i}`, confidence: 1, box }))] }));
  expect(Object.fromEntries(found.map(({ text, box }) => [text, box]))).toEqual({
    'label 0': [40, 120, 81, 30], 'label 1': [0, 276, 196, 24], 'label 2': [360, 0, 40, 15], 'label 3': [200, 224, 1, 1], 'label 4': [0, 0, 400, 300],
  });
});

it('gives the engine the pixels of the plan, with white paper where it is transparent', async () => {
  const image = sheet(WIDTH, HEIGHT, [0, 0, 0, 0]);
  image.data.set([200, 10, 30, 255, 0, 0, 0, 128], 4 * (2 * WIDTH + 5));
  const engine = vi.fn(says());
  await lines(engine, { image: PNG.sync.write(image) });
  const [{ width, height, data }, regions] = engine.mock.calls[0];
  expect(regions).toEqual([[0, 0, WIDTH, HEIGHT]]);
  expect([width, height, data.length]).toEqual([WIDTH, HEIGHT, 4 * WIDTH * HEIGHT]);
  expect([...data.subarray(4 * (2 * WIDTH + 4), 4 * (2 * WIDTH + 8))]).toEqual([255, 255, 255, 255, 200, 10, 30, 255, 127, 127, 127, 255, 255, 255, 255, 255]);
});

const WIDE = 4300, HIGH = 2700, LARGE = PNG.sync.write(sheet(WIDE, HIGH));
interface Print { text: string; box: Box }
/** An engine that sees these labels in every region. One that crosses the edge of a region loses the letters beyond it. */
const prints = (labels: Print[]): ReadText => async (_, regions) => ({
  engine: ENGINE,
  regions: regions.map(([left, top, width, height]) => labels.flatMap(({ text, box: [x, y, w, h] }): Seen[] => {
    const letter = w / text.length, first = Math.max(0, Math.ceil((left - x) / letter)), end = Math.min(text.length, Math.floor((left + width - x) / letter));
    if (first >= end || y < top || y + h > top + height) return [];
    return [{ text: text.slice(first, end), confidence: 1, box: [(x + first * letter - left) / width, 1 - (y + h - top) / height, (end - first) * letter / width, h / height] }];
  })),
});
const large = (labels: Print[]) => lines(prints(labels), { image: LARGE, edit: m => { Object.assign(m.plan, { width: WIDE, height: HIGH }); } });
const printed = (found: Line[]) => found.map(({ text, box }) => ({ text, box }));
const inOrder = (labels: Print[]) => labels.toSorted((a, b) => a.box[1] - b.box[1] || a.box[0] - b.box[0]);

it('reads a large plan in overlapping regions that together miss no place, and once as a whole', async () => {
  const engine = vi.fn(prints([]));
  await lines(engine, { image: LARGE, edit: m => { Object.assign(m.plan, { width: WIDE, height: HIGH }); } });
  const regions = engine.mock.calls[0][1], tiles = regions.slice(0, -1);
  expect(regions.at(-1)).toEqual([0, 0, WIDE, HIGH]);
  for (const [left, top, width, height] of tiles) {
    expect([left, top, width, height].every(Number.isInteger)).toBe(true);
    expect([left >= 0, top >= 0, left + width <= WIDE, top + height <= HIGH, width <= 2000, height <= 2000]).not.toContain(false);
  }
  // Every spot of 400 x 400 pixels lies inside one tile, so a label of that size is read whole there.
  for (let y = 0; y <= HIGH - 400; y += 50) for (let x = 0; x <= WIDE - 400; x += 50) {
    expect(tiles.some(([left, top, width, height]) => x >= left && y >= top && x + 400 <= left + width && y + 400 <= top + height), `${x}, ${y}`).toBe(true);
  }
});

it('gives each label of a large plan once and whole, also where regions meet', async () => {
  const labels: Print[] = [];
  for (let y = 7; y < HIGH - 30; y += 61) for (let x = 5 + y % 97; x < WIDE - 320; x += 331) labels.push({ text: 'GREEN LEAF CAFE', box: [x, y, 300, 20] });
  const found = await large(labels);
  expect(printed(found)).toEqual(inOrder(labels));
  expect(new Set(found.map(({ id }) => id)).size).toBe(labels.length);
});

it('takes a line that is longer than the overlap from the whole plan, without its pieces', async () => {
  const labels: Print[] = [
    { text: 'FIXTURE METRO UNDERGROUND SHOPPING FLOOR GUIDE', box: [300, 40, 3680, 80] },
    { text: 'KOTORI SHOPPING STREET', box: [1660, 900, 1100, 50] }, { text: 'KOTORI', box: [1500, 960, 180, 30] },
  ];
  const found = await large(labels);
  expect(printed(found)).toEqual(labels);
  // One region ends after the first word, which is a name in the directory. That piece must not become the shop.
  expect(found.map(({ status }) => status)).toEqual(['text', 'text', 'suggested']);
});

it('prefers the closer reading and keeps what only the whole plan shows', async () => {
  const seen = (text: string, [x, y, w, h]: Box, [left, top, width, height]: Box): Seen => ({ text, confidence: 1, box: [(x - left) / width, 1 - (y + h - top) / height, w / width, h / height] });
  const found = await lines(async (_, regions) => ({
    engine: ENGINE,
    regions: regions.map((region, i) => {
      if (i === 0) return [seen('KOTORI', [430, 240, 130, 30], region), seen('MINAMO', [600, 1200, 1200, 100], region)];
      if (i < regions.length - 1) return [];
      return [seen('「KOTORI】', [410, 230, 170, 50], region), seen('EXIT', [430, 600, 130, 30], region), seen('MINAMO PLAZA', [600, 1200, 2800, 100], region)];
    }),
  }), { image: LARGE, edit: m => { Object.assign(m.plan, { width: WIDE, height: HIGH }); } });
  expect(printed(found)).toEqual([
    { text: 'KOTORI', box: [430, 240, 130, 30] }, { text: 'EXIT', box: [430, 600, 130, 30] }, { text: 'MINAMO PLAZA', box: [600, 1200, 2800, 100] },
  ]);
});

/** A plan of two tiles and the whole. The engine reads exactly these labels, in pixels of the plan, in each region in turn. */
const strip = (labels: Print[][], [wide, high] = [3600, 900]) => lines(async (_, regions) => ({
  engine: ENGINE,
  regions: regions.map(([left, top, width, height], i) => labels[i].map(({ text, box: [x, y, w, h] }): Seen =>
    ({ text, confidence: 1, box: [(x - left) / width, 1 - (y + h - top) / height, w / width, h / height] }))),
}), {
  image: PNG.sync.write(sheet(wide, high)), edit: m => { Object.assign(m.plan, { width: wide, height: high }); },
  list: l => { l.records[2].latin_names = ['Hotel']; },
});
const HEADING: Print = { text: 'H0TEL SHOPPING STREET', box: [1510, 220, 1110, 50] };

it.each<[string, (box: Box) => Box, [number, number]]>([
  ['across', box => box, [3600, 900]], ['down', ([x, y, w, h]) => [y, x, h, w], [900, 3600]],
])('drops the piece of a line %s the plan that the whole plan spells otherwise, not the shop of that name beside it', async (_, turn, size) => {
  const [heading, piece, shop] = [HEADING, { text: 'HOTEL', box: [1510, 220, 260, 50] as Box }, { text: 'HOTEL', box: [1510, 340, 260, 50] as Box }]
    .map(({ text, box }) => ({ text, box: turn(box) }));
  const found = await strip([[piece, shop], [], [heading, shop]], size);
  expect(printed(found)).toEqual([heading, shop]);
  expect(found.map(({ status }) => status)).toEqual(['text', 'suggested']);
});

it('keeps separate labels around such a line', async () => {
  const before: Print = { text: 'HOTEL', box: [1230, 220, 260, 50] }, after: Print = { text: 'HOTEL', box: [2630, 220, 260, 50] };
  const small: Print = { text: 'EXIT', box: [1800, 232, 100, 26] }, below: Print = { text: 'HOTEL', box: [1510, 245, 260, 50] };
  expect(printed(await strip([[before, small, below], [after], [HEADING]]))).toEqual(inOrder([before, small, below, after, HEADING]));
});

it('keeps the closer reading of a whole label that the whole plan sees a little nearer to the cut', async () => {
  const label: Print = { text: 'HOTEL', box: [1680, 220, 260, 50] };
  expect(printed(await strip([[label], [], [{ text: 'H0TEL', box: [1680, 220, 275, 50] }]]))).toContainEqual(label);
});

/** Both ways a line can run, each with the labels of the whole plan as they are and in reverse. */
const WAYS = [
  ['across, heading first', box => box, [3600, 900], false], ['across, shop first', box => box, [3600, 900], true],
  ['down, heading first', ([x, y, w, h]) => [y, x, h, w], [900, 3600], false], ['down, shop first', ([x, y, w, h]) => [y, x, h, w], [900, 3600], true],
] satisfies [string, (box: Box) => Box, [number, number], boolean][];
/** What the first tile and the whole plan join to, without an image. */
function joined(tile: Print[], whole: Print[], [, turn, size, reversed]: typeof WAYS[number]) {
  const regions = regionsOf(...size), read = (labels: Print[], [left, top, width, height]: Box) => labels.map(({ text, box }): Seen => {
    const [x, y, w, h] = turn(box);
    return { text, confidence: 1, box: [(x - left) / width, 1 - (y + h - top) / height, w / width, h / height] };
  });
  return joinRegions(regions, [read(tile, regions[0]), [], read(reversed ? whole.toReversed() : whole, regions[2])]).map(({ text, box }) => ({ text, box: turn(box) }));
}

it.each(WAYS)('keeps a shop that the whole plan reads apart from the larger heading over it: %s', (...way) => {
  // The upright box of a slanted heading covers the shorter word, which is no part of its text.
  const heading: Print = { text: 'SHOPPING STREET', box: [650, 200, 1740, 168] }, near: Print = { text: 'HOTEL', box: [650, 200, 170, 126] };
  expect(joined([near], [heading, { text: 'HOTEL', box: [646, 198, 178, 130] }], way)).toEqual([near, heading]);
  // Without a reading of its own in the whole plan, the same word is a piece of the heading.
  expect(joined([near], [heading], way)).toEqual([heading]);
});

it.each(WAYS)('takes no other label of the whole plan for a second reading of a piece: %s', (...way) => {
  const piece: Print = { text: 'HOTEL', box: [1510, 220, 260, 50] }, below: Print = { text: 'HOTEL', box: [1510, 245, 260, 50] };
  expect(joined([piece, below], [HEADING, below], way)).toEqual([HEADING, below]);
  expect(joined([piece], [HEADING, { ...piece, text: 'HOSTEL' }], way)).not.toContainEqual(piece);
});

it.each(WAYS)('keeps the closer reading of a shop under a heading, though the whole plan sees a smaller word: %s', (...way) => {
  const heading: Print = { text: 'SHOPPING STREET', box: [650, 200, 1740, 28] }, near: Print = { text: 'HOTEL', box: [650, 200, 70, 21] };
  expect(joined([near], [heading, { text: 'HOTEL', box: [651, 203, 68, 15] }], way)).toEqual([near, heading]);
});

it.each(WAYS)('lets one word of the whole plan stand for one word of a tile, the one it agrees with most: %s', (...way) => {
  const piece: Print = { text: 'HOTEL', box: [1510, 230, 260, 50] }, shop: Print = { text: 'HOTEL', box: [1450, 242, 260, 50] };
  for (const tile of [[piece, shop], [shop, piece]]) {
    expect(inOrder(joined(tile, [HEADING, shop], way))).toEqual([HEADING, shop]);
    // Two words of the whole plan stand for both.
    expect(inOrder(joined(tile, [HEADING, piece, shop], way))).toEqual([HEADING, piece, shop]);
  }
  // A shop that the tile missed is neither lost with the piece nor moved to its place.
  expect(inOrder(joined([piece], [HEADING, shop], way))).toEqual([HEADING, shop]);
  expect(inOrder(joined([piece], [HEADING, piece, shop], way))).toEqual([HEADING, piece, shop]);
});

it.each(WAYS)('pairs as many repeated words as it can, also where one agrees more with the word beside its own: %s', (...way) => {
  const words = (count: number, y: number) => Array.from({ length: count }, (_, i): Print => ({ text: 'HOTEL', box: [650 + 15 * i, y + 12 * i, 70, 21] }));
  for (const count of [2, 5]) {
    // The whole plan sees each word a little higher, so all but the first agree most with the word before their own.
    const near = words(count, 200), whole: Print[] = [{ text: 'HOTEL', box: [650, 195, 68, 15] }, ...words(count, 192).slice(1)];
    for (const tile of [near, near.toReversed()]) expect(inOrder(joined(tile, whole, way))).toEqual(near);
  }
});

it.each(WAYS)('gives no repeated word to a piece of a heading to make more pairs: %s', (...way) => {
  const heading: Print = { text: 'SHOPPING STREET', box: [650, 200, 1740, 28] }, over: Print = { text: 'HOTEL', box: [650, 200, 70, 21] }, under: Print = { text: 'HOTEL', box: [665, 212, 70, 21] };
  const piece: Print = { text: 'HOTEL', box: [1510, 230, 260, 50] }, shop: Print = { text: 'HOTEL', box: [1450, 242, 260, 50] }, missed: Print = { text: 'HOTEL', box: [1400, 262, 260, 50] };
  for (const turned of [false, true]) {
    const tile = (...labels: Print[]) => turned ? labels.toReversed() : labels;
    expect(inOrder(joined(tile(over, under), [heading, { text: 'HOTEL', box: [665, 204, 70, 21] }], way))).toEqual([heading, under]);
    expect(inOrder(joined(tile(piece, shop), [HEADING, shop, missed], way))).toEqual([HEADING, shop, missed]);
  }
});

it.each(WAYS)('lets an earlier line stand for one word of the whole plan, not for another word that touches it: %s', (...way) => {
  const heading: Print = { text: 'SHOPPING STREET', box: [1160, 196, 930, 38] }, exit: Print = { text: 'EXIT', box: [1293, 231, 40, 10] };
  const near: Print = { text: 'HOTEL', box: [1250, 200, 70, 30] }, again: Print = { text: 'HOTEL', box: [1250, 203, 70, 34] };
  for (const tile of [[near, exit], [exit, near]]) {
    expect(inOrder(joined(tile, [heading, again, exit], way))).toEqual([heading, again, exit]);
    // The exit does not stand for the shop either where the whole plan misses the exit.
    expect(inOrder(joined(tile, [heading, again], way))).toEqual([heading, again, exit]);
  }
  expect(inOrder(joined([exit], [heading, again, exit], way))).toEqual([heading, again, exit]);
  // A closer reading still wins over another spelling of the same word, and over that word only.
  expect(inOrder(joined([again], [{ ...near, text: 'H0TEL' }, exit], way))).toEqual([again, exit]);
});

const DAMAGED = Buffer.from(BLANK), INTERLACED = Buffer.from(BLANK).fill(1, 28, 29);
DAMAGED[BLANK.indexOf('IDAT') + 40] ^= 1;
it.each(Object.entries<[input: Parameters<typeof save>[0], reason: RegExp]>({
  'a floor without its operator': [{ edit: m => { m.floorId = 'B1'; } }, /floorId.*operator/],
  'a blank floor': [{ edit: m => { m.floorId = 'fixture-metro: '; } }, /floorId.*operator/],
  'a blank operator': [{ edit: m => { m.floorId = ' :annex:B1'; } }, /floorId.*operator/],
  'a changed plan': [{ edit: m => { m.plan.sha256 = digest('other'); } }, /plan.*SHA-256/],
  'a digest in capitals': [{ edit: m => { m.plan.sha256 = m.plan.sha256.toUpperCase(); } }, /plan\.sha256.*lowercase/],
  'a plan of another size': [{ edit: m => { m.plan.width = 401; } }, /400 x 300/],
  'a plan too large to read': [{ edit: m => { m.plan.width = m.plan.height = 100_000; } }, /megapixels/],
  'a facts-only plan': [{ edit: m => { m.plan.usage = 'facts-only'; } }, /plan\.usage.*geometry/],
  'a blank credit': [{ edit: m => { m.plan.credit = ' '; } }, /plan\.credit/],
  'an unknown field': [{ edit: m => Object.assign(m, { words: ['出口'] }) }, /words is not a field/],
  'a file that is no PNG': [{ image: Buffer.from('ffd8ffe000104a464946', 'hex') }, /PNG/],
  'damaged pixels': [{ image: DAMAGED }, /PNG/],
  'an interlaced plan': [{ image: INTERLACED }, /interlac/],
  'a directory that is null': [{ edit: m => { m.directory = null as never; } }, /directory must be an object/],
  'a changed directory': [{ edit: m => { m.directory!.sha256 = digest('other'); } }, /directory.*SHA-256/],
  'a blank station': [{ edit: m => { m.directory!.station = ' '; } }, /directory\.station/],
  'a blank building': [{ edit: m => { m.directory!.buildingId = ''; } }, /directory\.buildingId/],
  'a missing building': [{ edit: m => { delete (m.directory as Partial<typeof SCOPE>).buildingId; } }, /directory\.buildingId/],
  'a station that is not listed': [{ edit: m => { m.directory!.station = '架空'; } }, /no record.*架空/],
  'a floor that only another store has': [{ edit: m => { m.directory!.floor_label = 'B2'; m.directory!.store = '別の店'; } }, /no record/],
  'a null building that is not listed': [{ edit: m => { m.directory!.buildingId = null; }, list: l => { l.records.pop(); } }, /no record/],
  'a directory for routing': [{ list: l => { l.navigation_use = 'ROUTING'; } }, /directory\.json.*navigation_use/],
  'a directory without records': [{ list: l => { delete (l as Partial<Listing>).records; } }, /directory\.json.*records/],
  'a record without a name': [{ list: l => { l.records[6].name_ja = ''; } }, /records\[6\]\.name_ja/],
  'a record with one alias as text': [{ list: l => { l.records[0].latin_names = 'Kotori' as never; } }, /records\[0\]\.latin_names/],
}))('refuses %s before the engine starts and writes nothing', async (_, [input, reason]) => {
  const before = await outputs(), engine = vi.fn(says('出口'));
  await expect(floorOcr(await save(input), engine)).rejects.toThrow(reason);
  expect(engine).not.toHaveBeenCalled();
  expect(await outputs()).toEqual(before);
});

it('writes nothing when the engine fails', async () => {
  const before = await outputs();
  await expect(floorOcr(await save(), async () => { throw new Error('The engine stopped'); })).rejects.toThrow('The engine stopped');
  expect(await outputs()).toEqual(before);
});

it('refuses a wrong command line and a bad manifest through the real command', async () => {
  const path = await save({ edit: m => { m.plan.usage = 'facts-only'; } });
  for (const args of [[], [path, path], [path, '--offline']]) {
    const run = await gis(['floor-ocr', ...args]);
    expect(run).toMatchObject({ code: 1, stdout: '' });
    expect(run.stderr).toContain('floor-ocr <ocr.json>');
  }
  const run = await gis(['floor-ocr', path]);
  expect(run).toMatchObject({ code: 1, stdout: '' });
  expect(JSON.parse(run.stderr).error).toMatch(/plan\.usage.*geometry/);
}, 60_000);

it('says what is missing on a host without Apple Vision', async () => {
  const host = Object.getOwnPropertyDescriptor(process, 'platform')!;
  Object.defineProperty(process, 'platform', { ...host, value: 'linux' });
  try {
    await expect(readTextOffline({ width: 1, height: 1, data: Buffer.alloc(4) }, [[0, 0, 1, 1]])).rejects.toThrow(/macOS.*linux/);
  } finally {
    Object.defineProperty(process, 'platform', host);
  }
});

it.runIf(process.platform === 'darwin')('passes on why the helper stopped', async () => {
  await expect(readTextOffline({ width: 10, height: 10, data: Buffer.alloc(4) }, [[0, 0, 10, 10]])).rejects.toThrow(/did not read the plan.*do not make an image of 10 x 10[^]*xcode-select --install/);
}, 120_000);

/** Block letters of straight strokes, as [left, top, width, height] in tenths of their height. No font is involved. */
const STROKES: Record<string, Box[]> = {
  出: [[4.5, 0, 1, 9.6], [1.4, 1.2, 1, 3.6], [7.6, 1.2, 1, 3.6], [1.4, 3.9, 7.2, 1], [0.6, 5.8, 1, 4.2], [8.4, 5.8, 1, 4.2], [0.6, 9, 8.8, 1]],
  口: [[1, 1, 1.1, 9], [7.9, 1, 1.1, 9], [1, 1, 8, 1], [1, 8.4, 8, 1]],
  H: [[0.5, 0, 1.4, 10], [5.6, 0, 1.4, 10], [0.5, 4.3, 6.5, 1.4]], O: [[0.5, 0, 1.4, 10], [5.6, 0, 1.4, 10], [0.5, 0, 6.5, 1.4], [0.5, 8.6, 6.5, 1.4]],
  T: [[0, 0, 7, 1.4], [2.8, 0, 1.4, 10]], E: [[0.5, 0, 1.4, 10], [0.5, 0, 5.5, 1.4], [0.5, 4.3, 5, 1.4], [0.5, 8.6, 5.5, 1.4]], L: [[0.5, 0, 1.4, 10], [0.5, 8.6, 5.5, 1.4]],
};
function write(image: PNG, text: string, left: number, top: number, size: number) {
  for (const letter of text) {
    for (const [x, y, w, h] of STROKES[letter]) {
      for (let py = Math.round(top + y * size / 10); py < top + (y + h) * size / 10; py++) for (let px = Math.round(left + x * size / 10); px < left + (x + w) * size / 10; px++) image.data.set([30, 35, 60, 255], 4 * (py * image.width + px));
    }
    left += size * (letter > 'z' ? 1.1 : 0.85);
  }
}
it.runIf(process.platform === 'darwin')('reads drawn Japanese and English with the real command on a Mac', async () => {
  const image = sheet(900, 600);
  write(image, '出口', 120, 90, 60);
  write(image, 'HOTEL', 500, 400, 50);
  const path = await save({ image: PNG.sync.write(image), edit: m => { Object.assign(m.plan, { width: 900, height: 600 }); }, list: l => { l.records[2].latin_names = ['Hotel']; } });
  const run = await gis(['floor-ocr', path]);
  expect(run).toMatchObject({ code: 0, stderr: '' });
  const { output, ...summary } = JSON.parse(run.stdout);
  expect(summary).toEqual({ floorId: 'fixture-metro:annex:B1', lines: 2, suggested: 1, ambiguous: 0 });
  const report = await read(output), [exit, hotel] = report.lines as Line[];
  expect(report.engine).toMatchObject({ name: expect.stringContaining('Vision'), revision: 3, languages: ['ja-JP', 'en-US'] });
  expect([exit.text, hotel.text, hotel.matches]).toEqual(['出口', 'HOTEL', [{ recordIndex: 2, name_ja: 'パン工房ＡＢＣ', matchedName: 'Hotel' }]]);
  for (const [{ box: [left, top, width, height] }, [x, y, right, bottom]] of [[exit, [126, 90, 240, 150]], [hotel, [502, 400, 700, 450]]] as const) {
    for (const off of [left - x, top - y, left + width - right, top + height - bottom]) expect(Math.abs(off)).toBeLessThan(20);
  }
}, 120_000);
