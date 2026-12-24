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
import { floorLandmarks } from '../src/floor-landmarks.js';

type Box = [left: number, top: number, width: number, height: number];
type Colour = [red: number, green: number, blue: number, alpha?: number];
const digest = (data: string | Buffer) => createHash('sha256').update(data).digest('hex');

/** Pictograms drawn for this test only, as ink over a unit square. */
const ART: Record<string, (u: number, v: number) => boolean> = {
  stairs: (u, v) => u > 0.12 && u < 0.88 && v < 0.88 && v > 0.88 - 0.19 * (Math.floor((u - 0.12) / 0.19) + 1),
  elevator: (u, v) => {
    const edge = Math.max(Math.abs(u - 0.5), Math.abs(v - 0.5)), beside = Math.abs(u - 0.5);
    return (edge < 0.4 && edge > 0.31) || (v > 0.26 && v < 0.45 && beside < v - 0.26) || (v > 0.55 && v < 0.74 && beside < 0.74 - v);
  },
  escalator: (u, v) => Math.hypot(u - 0.3, v - 0.27) < 0.12
    || (Math.abs(v - Math.min(0.78, Math.max(0.3, 1.08 - u))) < 0.075 && u > 0.1 && u < 0.92),
  gate: (u, v) => (v > 0.15 && v < 0.85 && (Math.abs(u - 0.18) < 0.07 || Math.abs(u - 0.82) < 0.07))
    || (Math.abs(v - 0.5) < 0.06 && u > 0.3 && u < 0.55) || (u > 0.5 && u < 0.7 && Math.abs(v - 0.5) < 0.7 - u),
};
const KINDS = Object.keys(ART), INK: Colour = [25, 35, 60], TILE: Colour = [250, 250, 245], FLOOR: Colour = [226, 230, 226];

class Sheet {
  image: PNG;
  constructor(width: number, height: number, floor = FLOOR) {
    this.image = new PNG({ width, height });
    this.rect([0, 0, width, height], floor);
  }
  dot(x: number, y: number, [red, green, blue, alpha = 255]: Colour) {
    this.image.data.set([red, green, blue, alpha], 4 * (y * this.image.width + x));
  }
  rect([left, top, width, height]: Box, colour: Colour) {
    for (let y = top; y < top + height; y++) for (let x = left; x < left + width; x++) this.dot(x, y, colour);
  }
  /** One light tile with its pictogram, drawn anew at this size. `samples` across a pixel smooth its edges; 1 leaves them hard. */
  icon(kind: string, [left, top]: number[], size: number, { ink = INK, tile = TILE, samples = 4 } = {}) {
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      let covered = 0;
      for (let i = 0; i < samples * samples; i++) {
        if (ART[kind]((x + (i % samples + 0.5) / samples) / size, (y + (Math.floor(i / samples) + 0.5) / samples) / size)) covered++;
      }
      const share = covered / samples ** 2;
      this.dot(left + x, top + y, ink.map((value, i) => Math.round(value! * share + (tile[i] ?? 255) * (1 - share))) as Colour);
    }
  }
}

interface Icon { kind: string; at: [left: number, top: number]; size: number }
const LEGEND: Box = [0, 0, 180, 52];
const legendBox = (i: number): Box => [10 + 42 * i, 10, 32, 32];
/** A plan with the legend in its corner and these icons on it. */
function drawn(width: number, height: number, icons: Icon[], style = {}, below: (sheet: Sheet) => void = () => {}) {
  const sheet = new Sheet(width, height);
  below(sheet);
  sheet.rect(LEGEND, [240, 240, 240]);
  KINDS.forEach((kind, i) => sheet.icon(kind, legendBox(i), 32));
  for (const { kind, at, size } of icons) sheet.icon(kind, at, size, style);
  return sheet;
}
/** Twelve icons, three of each kind and four of each size, at places that share no grid. */
const SPOTS: [number, number][] = [
  [31, 77], [118, 91], [203, 70], [301, 83], [366, 141], [58, 163], [149, 178], [246, 159], [35, 249], [127, 262], [222, 243], [329, 238],
];
const ICONS: Icon[] = SPOTS.map((at, i) => ({ kind: KINDS[i % 4], at, size: [32, 24, 40][i % 3] }));

const mask = process.umask();
let temp: string;
beforeAll(async () => {
  temp = await mkdtemp(join(tmpdir(), 'floor-landmarks-'));
  vi.stubEnv('GTEKI_GIS_STORE', join(temp, 'store'));
});
afterAll(async () => {
  process.umask(mask);
  vi.unstubAllEnvs();
  await rm(temp, { recursive: true, force: true });
});

const RIGHTS = { source: 'Synthetic drawing, sheet 3', license: 'Letter of 2026-12-01, file 12', credit: 'Fixture Metro', usage: 'geometry' };
const draft = (image: Buffer, width: number, height: number) => ({
  floorId: 'fixture-metro:B1',
  plan: { file: 'floor.png', sha256: digest(image), width, height, ...RIGHTS },
  samples: KINDS.map((kind, i) => ({ kind, box: legendBox(i) })),
  exclude: [LEGEND], scales: [0.75, 1, 1.25],
});
type Manifest = ReturnType<typeof draft>;
async function save(sheet: Sheet, edit: (manifest: Manifest) => unknown = () => {}) {
  const image = PNG.sync.write(sheet.image), manifest = draft(image, sheet.image.width, sheet.image.height), path = join(temp, 'samples.json');
  edit(manifest);
  await writeFile(join(temp, 'floor.png'), image);
  await writeFile(path, JSON.stringify(manifest));
  return path;
}
const read = async (output: string) => JSON.parse(await readFile(join(output, 'candidates.json'), 'utf8'));
interface Candidate { id: string; kind: string; box: Box; pixel: [number, number]; score: number; status: string; alternative: null | { kind: string; score: number }; alternatives?: { kind: string; score: number }[] }
const find = async (sheet: Sheet, edit?: (manifest: Manifest) => unknown): Promise<Candidate[]> => (await read((await floorLandmarks(await save(sheet, edit))).output)).candidates;
const outputs = () => readdir(join(temp, 'store', 'out', 'floor-landmarks')).catch(() => []);
const near = ({ at: [left, top], size }: Icon) => ({ pixel: [x, y] }: Candidate) => Math.hypot(x - left - size / 2, y - top - size / 2) <= 2;
/** Every icon once, with its kind and within two pixels, and nothing else. */
function expectIcons(found: Candidate[], icons: Icon[]) {
  expect(icons.map(icon => found.filter(near(icon)).map(({ kind, status, alternative }) => ({ kind, status, alternative }))))
    .toEqual(icons.map(({ kind }) => [{ kind, status: 'candidate', alternative: null }]));
  expect(found).toHaveLength(icons.length);
}

const cwd = fileURLToPath(new URL('..', import.meta.url));
/** The real command: its exit code and what it prints. */
const gis = (args: string[], store = join(temp, 'store')) =>
  promisify(execFile)(join(cwd, 'node_modules/.bin/tsx'), ['src/cli.ts', ...args], { cwd, env: { ...process.env, GTEKI_GIS_STORE: store } })
    .then(({ stdout, stderr }) => ({ code: 0, stdout, stderr }), ({ code, stdout, stderr }) => ({ code, stdout, stderr }));

it.each([['smooth', 4], ['hard', 1]])('finds repeated icons of three sizes with %s edges', async (_, samples) => {
  const found = await find(drawn(420, 300, ICONS, { samples }));
  expectIcons(found, ICONS);
  for (const icon of ICONS) expect(found.find(near(icon))!.box.slice(2)).toEqual([icon.size, icon.size]);
});

it('gives one hit per icon when more scales and samples of one kind describe it', async () => {
  const found = await find(drawn(420, 300, ICONS), manifest => {
    manifest.scales = [0.7, 0.75, 0.8, 0.9, 1, 1.1, 1.2, 1.25, 1.3];
    manifest.samples.push(...structuredClone(manifest.samples));
  });
  expectIcons(found, ICONS);
});

it('keeps icons apart that touch each other', async () => {
  const row = (size: number, top: number) => [0, 1, 2, 3, 4].map((i): Icon => ({ kind: KINDS[i >> 1], at: [60 + i * size, top], size }));
  const icons = [...row(24, 80), ...row(32, 104), ...row(40, 170)];
  expectIcons(await find(drawn(420, 300, icons)), icons);
});

it('follows an icon that moves and leaves the others where they were', async () => {
  const before = await find(drawn(420, 300, ICONS)), moved = ICONS.with(5, { ...ICONS[5], at: [71, 196] });
  const after = await find(drawn(420, 300, moved));
  expectIcons(after, moved);
  const others = (found: Candidate[], icon: Icon) => found.filter(candidate => !near(icon)(candidate));
  expect(others(after, moved[5])).toEqual(others(before, ICONS[5]));
});

it('accepts paler ink, another tile and transparent paper', async () => {
  expectIcons(await find(drawn(420, 300, ICONS, { ink: [90, 90, 105], tile: [235, 240, 250] })), ICONS);
  const sheet = drawn(420, 300, ICONS), { data } = sheet.image;
  // The same ink as opacity over nothing, and nothing at all, as black with alpha 0, where the floor was.
  for (let i = 0; i < data.length; i += 4) data.set([0, 0, 0, Math.max(0, 226 - data[i])], i);
  expectIcons(await find(sheet), ICONS);
});

it('names both kinds of one drawing and calls it ambiguous', async () => {
  const icons = ICONS.filter(({ kind }) => kind === 'gate' || kind === 'stairs');
  const found = await find(drawn(420, 300, icons), manifest => manifest.samples.push({ kind: 'ticket gate', box: legendBox(3) }));
  for (const icon of icons) {
    const hits = found.filter(near(icon));
    expect(hits).toHaveLength(1);
    const [{ kind, score, status, alternative }] = hits;
    if (icon.kind === 'stairs') expect({ kind, status, alternative }).toEqual({ kind: 'stairs', status: 'candidate', alternative: null });
    else {
      expect({ status, kinds: [kind, alternative!.kind].sort() }).toEqual({ status: 'ambiguous', kinds: ['gate', 'ticket gate'] });
      expect(alternative!.score).toBe(score);
    }
  }
  expect(found).toHaveLength(icons.length);
});

it('lists every kind of one drawing once, however often its samples repeat', async () => {
  const icons = ICONS.filter(({ kind }) => kind === 'gate' || kind === 'stairs');
  const found = await find(drawn(420, 300, icons), manifest => {
    for (const kind of ['gate', 'gate', 'ticket gate', 'ticket gate', 'fare gate', 'gate', 'barrier']) manifest.samples.push({ kind, box: legendBox(3) });
  });
  expect(found).toHaveLength(icons.length);
  for (const icon of icons) {
    const [{ kind, score, status, alternative, ...rest }] = found.filter(near(icon));
    if (icon.kind === 'stairs') {
      expect({ kind, status, alternative }).toEqual({ kind: 'stairs', status: 'candidate', alternative: null });
      expect(rest).not.toHaveProperty('alternatives');
    } else {
      expect({ kind, status, alternative }).toEqual({ kind: 'gate', status: 'ambiguous', alternative: { kind: 'ticket gate', score } });
      expect(rest.alternatives).toEqual(['ticket gate', 'fare gate', 'barrier'].map(other => ({ kind: other, score })));
    }
  }
});

/** A sheet whose legend has a clean gate and two with a blot, listed from the worst to the best, and the gates on it. */
async function blotted() {
  const icons = ICONS.filter(({ kind, size }) => kind === 'gate' && size === 32), sheet = drawn(420, 300, icons);
  const blots: [string, Box, Box][] = [['large blot', [200, 10, 32, 32], [214, 13, 3, 2]], ['small blot', [242, 10, 32, 32], [256, 13, 2, 2]]];
  for (const [, box, blot] of blots) {
    sheet.icon('gate', box, 32);
    sheet.rect(blot, INK);
  }
  const path = await save(sheet, manifest => {
    manifest.samples = [...blots, ...blots].map(([kind, box]) => ({ kind, box }));
    manifest.samples.push({ kind: 'clean', box: legendBox(3) });
  });
  return { icons, report: await read((await floorLandmarks(path)).output) };
}

it('orders kinds that nearly tie from the best to the worst', async () => {
  const { icons, report } = await blotted(), found: Candidate[] = report.candidates;
  expect(icons.length).toBeGreaterThan(0);
  expect(found).toHaveLength(icons.length);
  for (const { kind, score, status, alternative, alternatives } of found) {
    expect([kind, ...alternatives!.map(other => other.kind)]).toEqual(['clean', 'small blot', 'large blot']);
    expect({ status, alternative }).toEqual({ status: 'ambiguous', alternative: alternatives![0] });
    const [small, large] = alternatives!.map(other => other.score);
    expect(score).toBeGreaterThan(small);
    expect(small).toBeGreaterThan(large);
    expect(large).toBeGreaterThanOrEqual(score - 0.05);
  }
});

interface Entry { kind: string; x: string; y: string; east: string; north: string; role: string }
interface Item { labels: { kind: string; score: number }[]; entry: Entry; landmark: null; excluded: boolean }
interface Page {
  readReport(file: { text(): Promise<string> }): Promise<{ plan: unknown; items: Omit<Item, 'entry' | 'landmark' | 'excluded'>[] }>;
  blank(): Entry; gaps(item: Item): [field: string, reason: string][]; nameOf(item: Item): string;
}
/** The review page's own code up to its drawing. That part needs no browser. */
async function reviewPage(shown: { plan?: unknown }): Promise<Page> {
  const page = await readFile(new URL('../floor-landmarks-review.html', import.meta.url), 'utf8');
  const code = page.slice(page.indexOf('"use strict";'), page.indexOf('// ---- Drawing ----'));
  return new Function('shown', code + 'return { readReport, blank, gaps, nameOf };')(shown);
}
const asFile = (report: unknown) => ({ text: async () => JSON.stringify(report) });

it('lets a person settle any of the tied kinds on the review page, and nothing before that', async () => {
  const { report } = await blotted(), shown: { plan?: unknown } = {}, page = await reviewPage(shown);
  const { plan, items } = await page.readReport(asFile(report)), kinds = ['clean', 'small blot', 'large blot'];
  shown.plan = plan;
  for (const { labels } of items) {
    expect(labels.map(({ kind }) => kind)).toEqual(kinds);
    const item: Item = { labels, entry: { ...page.blank(), x: '130', y: '90', east: '1.5', north: '-2', role: 'fit' }, landmark: null, excluded: false };
    expect(page.nameOf(item)).toBe('clean 或 small blot 或 large blot');
    expect(page.gaps(item).map(([field]) => field)).toEqual(['kind']);
    for (const kind of kinds) expect(page.gaps({ ...item, entry: { ...item.entry, kind } })).toEqual([]);
  }
});

it('opens reports that name two kinds only, and refuses kinds that contradict each other', async () => {
  const { report } = await blotted(), page = await reviewPage({});
  const edited = (edit: (candidate: Candidate) => unknown) => {
    const copy = structuredClone(report);
    edit(copy.candidates[0]);
    return page.readReport(asFile(copy));
  };
  expect((await edited(candidate => { delete candidate.alternatives; })).items[0].labels.map(({ kind }) => kind)).toEqual(['clean', 'small blot']);
  for (const edit of [
    (candidate: Candidate) => candidate.alternatives!.shift(),
    (candidate: Candidate) => candidate.alternatives!.push(candidate.alternatives![1]),
    (candidate: Candidate) => candidate.alternatives!.push({ kind: candidate.kind, score: candidate.score }),
    (candidate: Candidate) => { candidate.alternatives = []; },
    (candidate: Candidate) => Object.assign(candidate, { status: 'candidate', alternative: null }),
  ]) await expect(edited(edit)).rejects.toThrow(/candidates\.0\.alternatives/);
});

/** Numbers from 0 to 1 that are the same in every run. */
function random(seed: number) {
  return () => (seed = (seed * 48271) % 2147483647) / 2147483647;
}
/** Walls, rooms, lettering, and tiles that are blank or hold a plain shape. */
function clutter(sheet: Sheet, seed: number) {
  const { width, height } = sheet.image, next = random(seed), upTo = (n: number) => Math.floor(next() * n);
  for (let i = 0; i < 60; i++) {
    const w = 40 + upTo(200), h = 30 + upTo(120), left = upTo(width - w), top = upTo(height - h), line = 1 + upTo(4);
    sheet.rect([left, top, w, h], [60, 70, 80]);
    sheet.rect([left + line, top + line, w - 2 * line, h - 2 * line], [205 + upTo(45), 205 + upTo(45), 205 + upTo(45)]);
  }
  for (let i = 0; i < 120; i++) {
    const left = upTo(width - 90), top = upTo(height - 14);
    for (let letter = 0; letter < 8; letter++) for (let stroke = 0; stroke < 4; stroke++) {
      sheet.rect([left + letter * 10 + upTo(6), top + upTo(8), ...(stroke % 2 ? [2, 5] : [5, 2])] as Box, INK);
    }
  }
  for (let i = 0; i < 40; i++) {
    const size = [24, 32, 40][i % 3], left = upTo(width - 40), top = upTo(height - 40), inset = 4 + upTo(5);
    sheet.rect([left, top, size, size], TILE);
    if (i % 4 === 1) sheet.rect([left + inset, top + inset, size - 2 * inset, size - 2 * inset], INK);
    if (i % 4 === 2) sheet.rect([left + inset, top + size / 2 - 2, size - 2 * inset, 4], INK);
    if (i % 4 === 3) for (const side of [0, 1]) sheet.rect([left + inset + side * (size - 2 * inset - 4), top + inset, 4, size - 2 * inset], INK);
  }
}

it('finds nothing on blank paper or among walls, lettering and plain tiles', async () => {
  for (const below of [() => {}, (sheet: Sheet) => clutter(sheet, 7)]) {
    const path = await save(drawn(900, 640, [], {}, below)), { output, ...summary } = await floorLandmarks(path);
    expect(summary).toEqual({ floorId: 'fixture-metro:B1', candidates: 0, ambiguous: 0 });
    expect((await read(output)).candidates).toEqual([]);
  }
}, 60_000);

it('finds the icons of a crowded sheet of 1800 x 1280', async () => {
  const next = random(11), icons: Icon[] = [];
  while (icons.length < 48) {
    const size = [24, 32, 40][icons.length % 3], at: Icon['at'] = [Math.floor(next() * (1800 - size)), 60 + Math.floor(next() * (1220 - size))];
    if (icons.every(other => Math.max(Math.abs(at[0] - other.at[0]), Math.abs(at[1] - other.at[1])) > 44)) icons.push({ kind: KINDS[icons.length % 4], at, size });
  }
  expectIcons(await find(drawn(1800, 1280, icons, {}, sheet => clutter(sheet, 23))), icons);
}, 60_000);

/** A crossing of 48 x 48 pixels: stripes this wide, with three plain pixels around them. */
function crossing(sheet: Sheet, [left, top]: number[], stripe: number, across: boolean) {
  sheet.rect([left, top, 48, 48], TILE);
  for (let i = 0; i < 42; i += 2 * stripe) {
    const wide = Math.min(stripe, 42 - i);
    sheet.rect(across ? [left + 3, top + 3 + i, 42, wide] : [left + 3 + i, top + 3, wide, 42], INK);
  }
}
/** Sixteen places, one for each distance from the cells of an image at a quarter of its size. */
const BETWEEN: [number, number][] = Array.from({ length: 16 }, (_, i) => [88 + 80 * (i % 4) + i % 4, 80 + 80 * (i >> 2) + (i >> 2)]);
const CROSSING: Box = [10, 10, 48, 48];
/** Finds the copies of one crossing in the legend and expects each of them once, at its very pixel. */
async function expectCrossings(sheet: Sheet, at: number[][], stripe: number, across: boolean) {
  sheet.rect([0, 0, 68, 68], [240, 240, 240]);
  for (const place of [CROSSING, ...at]) crossing(sheet, place, stripe, across);
  const found = await find(sheet, manifest => {
    manifest.samples = [{ kind: 'crossing', box: CROSSING }];
    manifest.exclude = [[0, 0, 68, 68]];
  });
  const boxes = (all: Box[]) => all.map(box => box.join()).sort();
  expect(boxes(found.map(({ box }) => box))).toEqual(boxes(at.map(([left, top]) => [left, top, 48, 48])));
  for (const { kind, box: [left, top], pixel, score, status } of found) {
    expect({ kind, pixel, status }).toEqual({ kind: 'crossing', pixel: [left + 24, top + 24], status: 'candidate' });
    expect(score).toBeGreaterThan(0.99);
  }
}

it.each([1, 2, 3, 4, 6].flatMap(stripe => [['upright', stripe, false], ['level', stripe, true]] as const))('finds every copy of a crossing with %s stripes %i px wide, on and between the coarse cells', async (_, stripe, across) => {
  await expectCrossings(new Sheet(420, 420), BETWEEN, stripe, across);
  await expectCrossings(new Sheet(320, 200, [255, 255, 255]), [[176, 16], [175, 98]], stripe, across);
}, 60_000);

it('finds crossings among walls, lettering and plain tiles', async () => {
  const sheet = new Sheet(900, 640);
  clutter(sheet, 7);
  await expectCrossings(sheet, BETWEEN, 4, false);
}, 60_000);

it('writes one private, reproducible report that places nothing', async () => {
  const sheet = drawn(420, 300, ICONS), path = await save(sheet), run = await gis(['floor-landmarks', path]);
  expect(run).toMatchObject({ code: 0, stderr: '' });
  const { output, ...printed } = JSON.parse(run.stdout);
  expect(printed).toEqual({ floorId: 'fixture-metro:B1', candidates: ICONS.length, ambiguous: 0 });
  expect(await readdir(output)).toEqual(['candidates.json']);
  expect(await outputs()).toContain(output.split('/').at(-1));
  expect((await stat(join(output, 'candidates.json'))).mode & 0o777).toBe(0o600);

  const manifest = JSON.parse(await readFile(path, 'utf8')), report = await read(output), { file, ...plan } = manifest.plan;
  const candidates: Candidate[] = report.candidates;
  expect(report).toEqual({
    floorId: 'fixture-metro:B1', plan, manifestSha256: digest(await readFile(path)),
    samples: manifest.samples, exclude: manifest.exclude, scales: manifest.scales,
    geometry_status: 'UNVERIFIED', navigation_use: 'NOT_FOR_ROUTING', routable: false, candidates,
  });
  for (const { id, kind, box: [left, top, width, height], pixel, score, status, alternative, ...rest } of candidates) {
    expect(rest).toEqual({});
    expect({ kind, status, alternative }).toEqual({ kind: expect.toBeOneOf(KINDS), status: 'candidate', alternative: null });
    expect([left, top, width, height].every(Number.isInteger)).toBe(true);
    expect(pixel).toEqual([left + width / 2, top + height / 2]);
    expect(score).toBeGreaterThan(0.5);
    expect(score).toBeLessThanOrEqual(1);
    expect(id).toMatch(/\S/);
  }
  expect(new Set(candidates.map(({ id }) => id)).size).toBe(ICONS.length);

  const other = JSON.parse((await gis(['floor-landmarks', path], join(temp, 'other-store'))).stdout).output;
  const text = await readFile(join(output, 'candidates.json'), 'utf8');
  expect(await readFile(join(other, 'candidates.json'), 'utf8')).toBe(text);
  expect(text).not.toMatch(/"(en|role|features|file)"|floor\.png|floor-landmarks-/);
}, 60_000);

const PLAIN = drawn(420, 300, []), GOOD = PNG.sync.write(PLAIN.image);
/** The good file with one byte of its pixels changed, without its end, and marked as interlaced. */
const DAMAGED = Buffer.from(GOOD), CUT = GOOD.subarray(0, GOOD.length - 200), INTERLACED = Buffer.from(GOOD).fill(1, 28, 29);
DAMAGED[GOOD.indexOf('IDAT') + 40] ^= 1;
const use = (name: string, data: Buffer) => (manifest: Manifest) => Object.assign(manifest.plan, { file: name, sha256: digest(data) });
it.each(Object.entries<[edit: (manifest: Manifest) => unknown, reason: RegExp]>({
  'a floor without its operator': [m => { m.floorId = 'B1'; }, /floorId.*operator/],
  'a blank operator': [m => { m.floorId = ' :B1'; }, /floorId.*operator/],
  'a changed plan': [m => { m.plan.sha256 = digest('other'); }, /plan.*SHA-256/],
  'a plan of another size': [m => { m.plan.width = 421; }, /420 x 300/],
  'a plan too large to search': [m => { m.plan.width = m.plan.height = 100_000; }, /megapixels/],
  'a facts-only plan': [m => { m.plan.usage = 'facts-only'; }, /plan\.usage.*geometry/],
  'a blank licence': [m => { m.plan.license = ' '; }, /plan\.license/],
  'a file that is no PNG': [use('floor.jpg', Buffer.from('ffd8ffe000104a464946', 'hex')), /PNG/],
  'damaged pixels': [use('damaged.png', DAMAGED), /PNG/],
  'a file that stops early': [use('cut.png', CUT), /PNG/],
  'an interlaced file': [use('interlaced.png', INTERLACED), /interlac/],
  'a role': [m => Object.assign(m, { role: 'check' }), /role is not a field/],
  'a position on a sample': [m => Object.assign(m.samples[1], { en: [1, 2] }), /samples\[1\]\.en is not a field/],
  'no sample': [m => { m.samples = []; }, /samples/],
  'a blank kind': [m => { m.samples[2].kind = ' '; }, /samples\[2\]\.kind/],
  'a kind of many words': [m => { m.samples[2].kind = 'gate '.repeat(40); }, /samples\[2\]\.kind/],
  'half a pixel': [m => { m.samples[0].box[0] = 10.5; }, /samples\[0\]\.box/],
  'a sample beyond the edge': [m => { m.samples[0].box = [400, 10, 32, 32]; }, /samples\[0\]\.box.*outside/],
  'a sample of plain floor': [m => { m.samples[3].box = [200, 100, 32, 32]; }, /samples\[3\].*flat/],
  'an excluded box beyond the edge': [m => { m.exclude[0] = [0, 290, 50, 11]; }, /exclude\[0\].*outside/],
  'an excluded box without height': [m => { m.exclude[0] = [0, 0, 50, 0]; }, /exclude\[0\]/],
  'no scale': [m => { m.scales = []; }, /scales/],
  'a scale of zero': [m => { m.scales = [1, 0]; }, /scales\[1\]/],
  'a negative scale': [m => { m.scales = [-1]; }, /scales\[0\]/],
  'a scale as text': [m => { m.scales = ['1' as never]; }, /scales\[0\]/],
  'a scale that leaves a few pixels': [m => { m.samples[0].box = [10, 10, 12, 32]; m.scales = [0.5]; }, /samples\[0\].*pixels/],
}))('refuses %s and writes nothing', async (_, [edit, reason]) => {
  for (const [name, data] of Object.entries({ 'floor.jpg': Buffer.from('ffd8ffe000104a464946', 'hex'), 'damaged.png': DAMAGED, 'cut.png': CUT, 'interlaced.png': INTERLACED })) await writeFile(join(temp, name), data);
  const before = await outputs();
  await expect(floorLandmarks(await save(PLAIN, edit))).rejects.toThrow(reason);
  expect(await outputs()).toEqual(before);
});

const tenths = (from: number) => Array.from({ length: 20 }, (_, i) => (from + i) / 10);
const hundred = (manifest: Manifest) => { manifest.samples = Array.from({ length: 100 }, (_, i) => manifest.samples[i % 4]); };
it.each<[string, (manifest: Manifest) => unknown, RegExp]>([
  ['refuses one huge sample', m => { m.samples = [{ kind: 'legend', box: [300, 100, 1200, 1000] }]; m.scales = [10]; }, /samples\[0\] is 12000 x 10000 pixels at scale 10\b.*smaller/],
  ['refuses many samples that are huge together', m => { hundred(m); m.scales = tenths(81); }, /samples.*together.*fewer/],
  ['allows a hundred icons at twenty scales', m => { hundred(m); m.scales = tenths(7); }, /^A pattern was allocated$/],
])('%s before it allocates any pattern', async (_, edit, reason) => {
  const path = await save(drawn(1800, 1280, []), edit), before = await outputs();
  // Patterns are the only Float64Arrays here. None is ever made, so this test needs no memory even without the limits.
  vi.stubGlobal('Float64Array', class { constructor() { throw new Error('A pattern was allocated'); } });
  try {
    await expect(floorLandmarks(path)).rejects.toThrow(reason);
  } finally {
    vi.unstubAllGlobals();
  }
  expect(await outputs()).toEqual(before);
});

it('refuses a wrong command line', async () => {
  const run = await gis(['floor-landmarks']);
  expect(run).toMatchObject({ code: 1, stdout: '' });
  expect(run.stderr).toContain('floor-landmarks <samples.json>');
}, 60_000);
