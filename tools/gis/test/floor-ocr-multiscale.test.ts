// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors

import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { PNG } from 'pngjs';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { floorOcr, type ReadText } from '../src/floor-ocr.js';
import type { Box } from '../src/floor-ocr-regions.js';
import { floorOcrScore } from '../src/floor-ocr-score.js';

const digest = (data: string | Buffer) => createHash('sha256').update(data).digest('hex');
const WIDTH = 400, HEIGHT = 300, PLAN = PNG.sync.write(new PNG({ width: WIDTH, height: HEIGHT }));

const SCOPE = { station: '架空駅', store: '架空百貨店', buildingId: 'bldg-1' as string | null, floor_label: 'B1' };
const shop = (name_ja: string, latin_names: string[] = [], scope = {}) => ({ ...SCOPE, ...scope, name_ja, latin_names, categories: [], sources: [] });
const RECORDS = [
  shop('パン工房', ['Pan Kobo'], { floor_label: 'B2' }), shop('喫茶コトリ', ['Kissa Kotori']), shop('麦の音', ['ABC Bakery']), shop('粉屋', ['abc bakery']),
  shop('書房ミナモ', [], { station: '別駅' }), shop('花屋リリー', [], { store: '別の店' }), shop('薬局ハル', [], { buildingId: 'bldg-2' }), shop('時計アオ', [], { buildingId: null }),
];
const draft = () => ({
  floorId: 'fixture-metro:B1',
  plan: { file: 'floor.png', sha256: digest(PLAN), width: WIDTH, height: HEIGHT, source: 'Synthetic drawing', credit: 'Fixture Metro', license: 'Own work', usage: 'geometry' },
  directory: { file: 'directory.json', sha256: '', ...SCOPE } as undefined | { file: string; sha256: string } & typeof SCOPE,
});

const mask = process.umask();
let temp: string;
beforeAll(async () => {
  temp = await mkdtemp(join(tmpdir(), 'floor-ocr-multiscale-'));
  vi.stubEnv('GTEKI_GIS_STORE', join(temp, 'store'));
});
afterAll(async () => {
  process.umask(mask);
  vi.unstubAllEnvs();
  await rm(temp, { recursive: true, force: true });
});

/** Writes the plan, the directory and the manifest. `edit` runs after the digests are filled in. */
async function save(edit: (manifest: ReturnType<typeof draft>) => unknown = () => {}, use = 'NOT_FOR_ROUTING') {
  const manifest = draft(), path = join(temp, 'ocr.json'), listing = JSON.stringify({ navigation_use: use, notice: 'Synthetic listing', stores: [], records: RECORDS });
  manifest.directory!.sha256 = digest(listing);
  edit(manifest);
  await writeFile(join(temp, 'floor.png'), PLAN);
  await writeFile(join(temp, 'directory.json'), listing);
  await writeFile(path, JSON.stringify(manifest));
  return path;
}
const read = (output: string) => readFile(join(output, 'ocr-report.json'), 'utf8');
const candidates = (output: string) => readFile(join(output, 'ocr-candidates.json'), 'utf8');
const outputs = () => readdir(join(temp, 'store', 'out', 'floor-ocr')).catch(() => []);

type Print = [text: string, box: Box];
const ENGINE = { name: 'Fixture engine', revision: 7, languages: ['ja-JP', 'en-US'] };
/** An engine that reads these labels, in pixels of the plan, at 1x, 2x and 3x. The last list also counts for the larger scales. */
const reads = (...scales: Print[][]) => vi.fn<ReadText>(async ({ width }) => ({
  engine: ENGINE,
  regions: [scales[Math.min(width / WIDTH, scales.length) - 1].map(([text, [x, y, w, h]]) => ({ text, confidence: 0.5, box: [x / WIDTH, 1 - (y + h) / HEIGHT, w / WIDTH, h / HEIGHT] }))],
}));
/** Two pieces of one row, too far apart to be joined by their distance. */
const split = (top: number, first: string, second: string): Print[] => [[first, [40, top, 60, 20]], [second, [108, top, 60, 20]]];
const multiscale = async (path: string, engine: ReadText) => JSON.parse(await read((await floorOcr(path, engine, { multiscale: true })).output));
type Line = { id: string; text: string; box: Box; status: string; matches: { recordIndex: number }[] };
const found = (lines: Line[]) => lines.map(({ text, status, matches }) => [text, status, matches.map(({ recordIndex }) => recordIndex)]);

const EXIT: Print = ['出口', [40, 200, 40, 20]];
const BROKEN = [[...split(100, '喫茶', 'コトリ'), EXIT], [['喫茶コトリ', [39, 99, 130, 22]], EXIT]] satisfies Print[][];

it('reads a split shop whole when asked to, and only then', async () => {
  const path = await save(), engine = reads(...BROKEN), { output, ...summary } = await floorOcr(path, engine);
  expect(engine.mock.calls.map(([{ width }]) => width)).toEqual([WIDTH]);
  expect(summary).toEqual({ floorId: 'fixture-metro:B1', lines: 3, suggested: 0, ambiguous: 0 });
  expect(await readdir(output)).toEqual(['ocr-report.json']);
  const plain = JSON.parse(await read(output));
  expect(plain.engine).toEqual(ENGINE);
  expect(found(plain.lines)).toEqual([['喫茶', 'text', []], ['コトリ', 'text', []], ['出口', 'text', []]]);

  engine.mockClear();
  const { output: other, ...counts } = await floorOcr(path, engine, { multiscale: true });
  expect(engine.mock.calls.map(([{ width }]) => width)).toEqual([WIDTH, 2 * WIDTH, 3 * WIDTH]);
  expect(counts).toEqual({ floorId: 'fixture-metro:B1', lines: 2, suggested: 1, ambiguous: 0 });
  expect((await readdir(other)).sort()).toEqual(['ocr-candidates.json', 'ocr-report.json']);
  // Digests, rights and flags are the same, and no field is new.
  expect(JSON.parse(await read(other))).toEqual({
    ...plain, engine: { ...ENGINE, name: 'Fixture engine, 1x/2x/3x, recomposed lines' },
    lines: [
      { id: 'line-1', text: '喫茶コトリ', box: [40, 100, 128, 20], confidence: 0.5, status: 'suggested', matches: [{ recordIndex: 1, name_ja: '喫茶コトリ', matchedName: '喫茶コトリ' }] },
      { id: 'line-2', text: '出口', box: [40, 200, 40, 20], confidence: 0.5, status: 'text', matches: [] },
    ],
  });
  expect(plain).toMatchObject({ manifestSha256: digest(await readFile(path)), plan: { sha256: digest(PLAN), license: 'Own work', usage: 'geometry' }, geometry_status: 'UNVERIFIED', navigation_use: 'NOT_FOR_ROUTING', routable: false });
});

it('joins pieces by the names of this floor only, and lists every shop of that name', async () => {
  const others = [split(10, 'パン', '工房'), split(40, 'Pan', 'Kobo'), split(70, '書房', 'ミナモ'), split(100, '花屋', 'リリー'), split(130, '薬局', 'ハル'), split(160, '時計', 'アオ')].flat();
  const engine = reads([...others, ...split(200, 'KISSA', 'Kotori'), ...split(230, 'ABC', 'Bakery')]);
  const untouched = others.map(([text]) => [text, 'text', []]);
  expect(found((await multiscale(await save(), engine)).lines)).toEqual([...untouched, ['KISSA Kotori', 'suggested', [1]], ['ABC Bakery', 'ambiguous', [2, 3]]]);
  // Without a directory there is no name to go by.
  const bare = await multiscale(await save(manifest => { delete manifest.directory; }), engine);
  expect([bare.directory, found(bare.lines)]).toEqual([null, [...untouched, ...['KISSA', 'Kotori', 'ABC', 'Bakery'].map(text => [text, 'text', []])]]);
});

it('writes the same bytes for the same readings in another order', async () => {
  const path = await save(), { name, revision, languages } = ENGINE, engine = reads(...BROKEN);
  const reversed: ReadText = async (plan, regions) => ({ regions: (await engine(plan, regions)).regions.map(seen => seen.toReversed()), engine: { languages, revision, name } });
  const [first, second] = [await floorOcr(path, engine, { multiscale: true }), await floorOcr(path, reversed, { multiscale: true })];
  expect(await read(second.output)).toBe(await read(first.output));
  expect(await candidates(second.output)).toBe(await candidates(first.output));
});

it('writes every reading and what each line rests on beside the report, bound to its bytes', async () => {
  const { output } = await floorOcr(await save(), reads(...BROKEN), { multiscale: true }), report = await readFile(join(output, 'ocr-report.json')), text = await candidates(output);
  const pieces = { confidence: 0.5, scale: 1 }, [whole, exit] = BROKEN[1];
  // The box of the larger scales covers whole pixels of the plan.
  expect(JSON.parse(text)).toEqual({
    format: 'floor-ocr-candidates/1', reportSha256: digest(report), geometry_status: 'UNVERIFIED', navigation_use: 'NOT_FOR_ROUTING', routable: false,
    readings: [
      { ...pieces, text: '喫茶', box: [40, 100, 60, 20] }, { ...pieces, text: 'コトリ', box: [108, 100, 60, 20] }, { ...pieces, text: '出口', box: exit[1] },
      ...[2, 3].flatMap(scale => [whole, exit].map(([label, box]) => ({ scale, text: label, box, confidence: 0.5 }))),
    ],
    decisions: [{ lineId: 'line-1', reason: 'agreement', readingIndices: [0, 1, 3, 5] }, { lineId: 'line-2', reason: 'agreement', readingIndices: [2, 4, 6] }],
  });
  expect(JSON.parse(report.toString()).lines.map(({ id }: Line) => id)).toEqual(['line-1', 'line-2']);
  expect(text).not.toContain(temp);
});

it('suggests no shop for the first word of a line that two scales read whole (#2415)', async () => {
  const path = await save(), whole: Print[] = [['麦の音 本店', [16, 48, 84, 16]]], pieces: Print[] = [['麦の音', [16, 48, 48, 16]], ['本店', [68, 48, 32, 16]]];
  for (const scales of [[pieces, whole, whole], [whole, pieces, whole], [whole, whole, pieces]]) {
    const { lines } = await multiscale(path, reads(...scales));
    expect(lines).toEqual([{ id: 'line-1', text: '麦の音 本店', box: [16, 48, 84, 16], confidence: 0.5, status: 'text', matches: [] }]);
  }
});

it('gives floor-ocr-score a report that it accepts', async () => {
  const path = await save(), { output } = await floorOcr(path, reads(...BROKEN), { multiscale: true }), report = JSON.parse(await read(output));
  const { floorId, plan, manifestSha256, directory, engine, geometry_status, navigation_use, routable } = report, truth = join(temp, 'truth.json');
  await writeFile(truth, JSON.stringify({
    format: 'floor-ocr-truth/1', status: 'final', floorId, manifestSha256, plan, directory, edition: 'Synthetic sheet', area: [0, 0, WIDTH, HEIGHT],
    lines: [{ id: 'label-1', text: '喫茶コトリ', box: [40, 100, 128, 20], records: [1] }], attested: { blind: true, complete: true }, geometry_status, navigation_use, routable,
  }));
  const score = await floorOcrScore(path, truth, join(output, 'ocr-report.json'));
  expect(score).toMatchObject({ matched: 1, missed: 0, extra: 1, exactRaw: 1, correctShops: 1 });
  expect(JSON.parse(await readFile(join(score.output, 'score.json'), 'utf8')).engine).toEqual(engine);
});

it.each<[string, Parameters<typeof save>, RegExp]>([
  ['a facts-only plan', [m => { m.plan.usage = 'facts-only'; }], /plan\.usage.*geometry/],
  ['a blank license', [m => { m.plan.license = ' '; }], /plan\.license/],
  ['a changed plan', [m => { m.plan.sha256 = digest('other'); }], /plan.*SHA-256/],
  ['a changed directory', [m => { m.directory!.sha256 = digest('other'); }], /directory.*SHA-256/],
  ['a directory for routing', [undefined, 'ROUTING'], /navigation_use/],
  ['a floor that is not listed', [m => { m.directory!.floor_label = 'B9'; }], /no record.*B9/],
])('refuses %s before the first of the readings and writes nothing', async (_, input, reason) => {
  const before = await outputs(), engine = reads([EXIT]);
  await expect(floorOcr(await save(...input), engine, { multiscale: true })).rejects.toThrow(reason);
  expect(engine).not.toHaveBeenCalled();
  expect(await outputs()).toEqual(before);
});

const cwd = fileURLToPath(new URL('..', import.meta.url));
/** What the real command says: its help, or why it stopped. */
const gis = (...args: string[]) =>
  promisify(execFile)(join(cwd, 'node_modules/.bin/tsx'), ['src/cli.ts', ...args], { cwd, env: { ...process.env, GTEKI_GIS_STORE: join(temp, 'store') } })
    .then(({ stdout }) => stdout, ({ stderr }) => JSON.parse(stderr).error as string);

it('takes --multiscale before or after the manifest, and for no other command', async () => {
  const path = await save(manifest => { manifest.plan.usage = 'facts-only'; });
  expect(await gis('--help')).toContain('| floor-ocr <ocr.json> [--multiscale] |');
  for (const args of [[path, '--multiscale'], ['--multiscale', path]]) expect(await gis('floor-ocr', ...args)).toMatch(/plan\.usage.*geometry/);
  expect(await gis('floor-ocr', path, '--multiscale', '--offline')).toBe('floor-ocr <ocr.json> [--multiscale]');
  for (const args of [['floor-ocr-score', path, path, path], ['sources']]) expect(await gis(...args, '--multiscale')).toBe('--multiscale is for floor-ocr only');
}, 120_000);
