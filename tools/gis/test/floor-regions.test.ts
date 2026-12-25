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
import { floorRegions } from '../src/floor-regions.js';

type Box = [left: number, top: number, width: number, height: number];
type Point = [x: number, y: number];
type Colour = [r: number, g: number, b: number];
type Json = Record<string, any>;
type Print = [text: string, box: Box];
const digest = (data: string | Buffer) => createHash('sha256').update(data).digest('hex');

const INK: Colour = [40, 40, 40], WHITE: Colour = [255, 255, 255];
const rect = (left: number, top: number, right: number, bottom: number): Point[] => [[left, top], [right, top], [right, bottom], [left, bottom]];

/** Even-odd test of a point against closed rings. */
function within(rings: Point[][], x: number, y: number): boolean {
  let odd = false;
  for (const ring of rings) ring.forEach(([ax, ay], i) => {
    const [bx, by] = ring[(i + 1) % ring.length];
    if (ay > y !== by > y && x < ax + (y - ay) / (by - ay) * (bx - ax)) odd = !odd;
  });
  return odd;
}
/** How far a point lies from the segment. */
function away([ax, ay]: Point, [bx, by]: Point, x: number, y: number): number {
  const dx = bx - ax, dy = by - ay, t = Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(ax + t * dx - x, ay + t * dy - y);
}

/** A synthetic plan with smooth edges, as a drawing program exports it. */
class Drawing {
  readonly image: PNG;
  constructor(readonly width: number, readonly height: number, paper = WHITE) {
    this.image = new PNG({ width, height });
    for (let i = 0; i < width * height; i++) this.image.data.set([...paper, 255], 4 * i);
  }
  paint(holds: (x: number, y: number) => boolean, [left, top, right, bottom]: number[], colour: Colour): this {
    for (let y = Math.max(0, top); y < Math.min(this.height, bottom); y++) for (let x = Math.max(0, left); x < Math.min(this.width, right); x++) {
      let share = 0;
      for (let k = 0; k < 16; k++) if (holds(x + (k % 4 + 0.5) / 4, y + ((k >> 2) + 0.5) / 4)) share += 1 / 16;
      const at = 4 * (y * this.width + x);
      for (let c = 0; c < 3; c++) this.image.data[at + c] = Math.round(this.image.data[at + c] * (1 - share) + colour[c] * share);
    }
    return this;
  }
  fill(ring: Point[], colour: Colour): this {
    const [[left, top], , [right, bottom]] = ring;
    if (String(ring) === String(rect(left, top, right, bottom))) {
      for (let y = top; y < bottom; y++) for (let x = left; x < right; x++) this.image.data.set(colour, 4 * (y * this.width + x));
      return this;
    }
    const xs = ring.map(([x]) => x), ys = ring.map(([, y]) => y);
    return this.paint((x, y) => within([ring], x, y), [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)].map(Math.floor), colour);
  }
  /** Lines from point to point, back to the first one unless `open`. */
  stroke(points: Point[], { size = 5, colour = INK, open = false } = {}): this {
    points.slice(0, open ? -1 : undefined).forEach((a, i) => {
      const b = points[(i + 1) % points.length];
      const box = [Math.min(a[0], b[0]) - size, Math.min(a[1], b[1]) - size, Math.max(a[0], b[0]) + size, Math.max(a[1], b[1]) + size].map(Math.round);
      this.paint((x, y) => away(a, b, x, y) <= size / 2, box, colour);
    });
    return this;
  }
  /** Square letters with four closed counters each, like 田. */
  write([left, top, width, height]: Box, colour = INK): this {
    const bar = Math.max(2, Math.round(height / 9)), step = height + bar;
    for (let x = left; x + height <= left + width; x += step) for (const at of [0, Math.round((height - bar) / 2), height - bar]) {
      this.fill(rect(x + at, top, x + at + bar, top + height), colour).fill(rect(x, top + at, x + height, top + at + bar), colour);
    }
    return this;
  }
}

const SCOPE = { station: '架空駅', store: '架空百貨店', buildingId: null, floor_label: 'B1' };
const shop = (name_ja: string, latin_names: string[] = []) => ({ ...SCOPE, name_ja, latin_names, categories: [], sources: [] });
// 1 and 2 share a Latin name.
const LISTING = JSON.stringify({
  navigation_use: 'NOT_FOR_ROUTING', notice: 'Synthetic listing', stores: [],
  records: [shop('喫茶コトリ', ['Kotori']), shop('パン工房', ['Bakery']), shop('麦の音', ['Bakery']), shop('花屋リリー', ['Lily'])],
});
const ENGINE = { name: 'Fixture engine', revision: 1, languages: ['ja-JP', 'en-US'] };

const mask = process.umask();
let temp: string;
beforeAll(async () => {
  temp = await mkdtemp(join(tmpdir(), 'floor-regions-'));
  vi.stubEnv('GTEKI_GIS_STORE', join(temp, 'store'));
  await writeFile(join(temp, 'directory.json'), LISTING);
});
afterAll(async () => {
  process.umask(mask);
  vi.unstubAllEnvs();
  await rm(temp, { recursive: true, force: true });
});

interface Options { listed?: boolean; ink?: boolean; manifest?: (manifest: Json) => void; report?: (report: Json) => void }
/** Writes the plan with its lettering, a manifest and the report that the real floor-ocr makes of these prints. */
async function save(drawing: Drawing, prints: Print[], { listed = true, ink = true, manifest: editManifest = () => {}, report: editReport = () => {} }: Options = {}) {
  const { width, height, image } = drawing;
  if (ink) for (const [, box] of prints) drawing.write(box);
  const png = PNG.sync.write(image), paths = ['ocr.json', 'ocr-report.json'].map(name => join(temp, name)) as [string, string];
  const manifest: Json = {
    floorId: 'fixture-metro:B1',
    plan: { file: 'floor.png', sha256: digest(png), width, height, source: 'Synthetic drawing', credit: 'Fixture Metro', license: 'Own work', usage: 'geometry' },
    ...(listed ? { directory: { file: 'directory.json', sha256: digest(LISTING), ...SCOPE } } : {}),
  };
  await writeFile(join(temp, 'floor.png'), png);
  await writeFile(paths[0], JSON.stringify(manifest));
  const { output } = await floorOcr(paths[0], async (_, regions) => ({
    engine: ENGINE,
    regions: regions.map((_, i) => i ? [] : prints.map(([text, [x, y, w, h]]) => ({ text, confidence: 0.5, box: [x / width, 1 - (y + h) / height, w / width, h / height] }))),
  }));
  const report = JSON.parse(await readFile(join(output, 'ocr-report.json'), 'utf8'));
  editReport(report);
  await writeFile(paths[1], JSON.stringify(report));
  editManifest(manifest);
  await writeFile(paths[0], JSON.stringify(manifest));
  return paths;
}
async function find(drawing: Drawing, prints: Print[] = [], options: Options = {}): Promise<Json> {
  const { output } = await floorRegions(...await save(drawing, prints, options));
  return JSON.parse(await readFile(join(output, 'region-candidates.json'), 'utf8'));
}
const outputs = () => readdir(join(temp, 'store', 'out', 'floor-regions')).catch(() => []);

/** 1 for every pixel whose middle lies inside the rings. Each side flips the pixels on its right. */
function raster({ width, height }: Drawing, rings: Point[][]): Uint8Array {
  const inside = new Uint8Array(width * height);
  for (const ring of rings) ring.forEach(([ax, ay], i) => {
    const [bx, by] = ring[(i + 1) % ring.length];
    for (let y = Math.ceil(Math.min(ay, by) - 0.5); y + 0.5 < Math.max(ay, by); y++) {
      const x = Math.ceil(ax + (y + 0.5 - ay) / (by - ay) * (bx - ax) - 0.5);
      if (x < width) inside[y * width + x] ^= 1;
    }
  });
  for (let i = 0; i < inside.length; i++) if (i % width) inside[i] ^= inside[i - 1];
  return inside;
}
function measure(drawing: Drawing, { outer, holes }: Json, ring: Point[]) {
  const found = raster(drawing, [outer, ...holes]), wanted = raster(drawing, [ring]);
  let pixels = 0, both = 0, either = 0;
  found.forEach((a, i) => { pixels += a; both += a & wanted[i]; either += a | wanted[i]; });
  return { pixels, iou: both / either };
}
/** The one line with this text, or the first of several. */
const lineOf = (result: Json, text: string): Json => result.lines.find((line: Json) => line.text === text);
const regionOf = (result: Json, text: string): Json => result.regions.find(({ id }: Json) => id === lineOf(result, text).regions[0].regionId);

const CELLS: [text: string, box: Box, ring: Point[], fill: Colour][] = [
  ['喫茶コトリ', [110, 145, 140, 24], rect(60, 60, 300, 260), [255, 224, 224]],
  ['パン工房', [350, 145, 115, 24], rect(300, 60, 520, 260), [224, 240, 255]],
  ['麦の音', [640, 105, 90, 24], [[600, 60], [1040, 60], [1040, 180], [800, 180], [800, 330], [600, 330]], [226, 246, 226]],
  ['花屋リリー', [110, 460, 140, 24], [[60, 340], [300, 340], [420, 600], [60, 600]], [255, 246, 214]],
  ['Bakery', [530, 500, 160, 24], rect(500, 400, 720, 620), [240, 228, 250]],
  ['化粧室', [860, 500, 90, 24], rect(780, 400, 1040, 620), [230, 230, 230]],
];
const OUTSIDE: Print[] = [['Lily', [880, 268, 110, 24]], ['出口', [500, 670, 55, 24]]];

it.each(['dark borders on white paper', 'fills without borders'] as const)('finds six cells drawn as %s and what is printed in them', async style => {
  const drawing = new Drawing(1120, 720), lined = style.startsWith('dark');
  for (const [, , ring, colour] of CELLS) if (lined) drawing.stroke(ring); else drawing.fill(ring, colour);
  // A cell with a gap in its border is no closed area.
  if (lined) drawing.stroke([[860, 300], [860, 350], [1040, 350], [1040, 210], [860, 210], [860, 260]], { open: true });
  const result = await find(drawing, [...CELLS.map(([text, box]): Print => [text, box]), ...OUTSIDE]);
  expect(result.regions).toHaveLength(6);
  for (const [text, , ring] of CELLS) {
    const line = lineOf(result, text), region = regionOf(result, text), { pixels, iou } = measure(drawing, region, ring);
    expect(iou, text).toBeGreaterThan(0.93);
    expect(region.area, text).toBe(pixels);
    expect(region.holes, text).toEqual([]);
    expect(region.lineIds, text).toEqual([line.id]);
    // Two records are called Bakery.
    const assignment = text === 'Bakery' ? 'ambiguous' : 'candidate';
    expect([line.assignment, region.status], text).toEqual([assignment, assignment]);
    expect(line.regions, text).toEqual([{ regionId: region.id, coverage: 1 }]);
  }
  expect(new Set(CELLS.map(([text]) => regionOf(result, text).id)).size).toBe(6);
  for (const [text] of OUTSIDE) expect(lineOf(result, text), text).toMatchObject({ assignment: 'unassigned', regions: [], reasons: [expect.stringMatching(/\p{Script=Han}/u)] });
  expect(lineOf(result, '化粧室')).toMatchObject({ status: 'text', matches: [] });
  expect(lineOf(result, 'Bakery').matches).toHaveLength(2);
});

it('writes one private file with the declared fields and nothing of this computer', async () => {
  const drawing = new Drawing(300, 200).stroke(rect(50, 50, 250, 150)), paths = await save(drawing, [['Kotori', [80, 90, 110, 20]]]);
  const { output, ...counts } = await floorRegions(...paths);
  expect(counts).toEqual({ floorId: 'fixture-metro:B1', regions: 1, lines: 1, candidate: 1, ambiguous: 0, unassigned: 0 });
  expect(await readdir(output)).toEqual(['region-candidates.json']);
  expect((await stat(join(output, 'region-candidates.json'))).mode & 0o777).toBe(0o600);

  const [manifest, report, text] = await Promise.all([...paths, join(output, 'region-candidates.json')].map(path => readFile(path, 'utf8')));
  const { plan, directory, lines: [line] } = JSON.parse(report), reasons = [expect.stringMatching(/\p{Script=Han}/u)];
  expect(JSON.parse(text)).toEqual({
    format: 'floor-regions/1', floorId: 'fixture-metro:B1', plan, directory, manifestSha256: digest(manifest), reportSha256: digest(report),
    geometry_status: 'UNVERIFIED', navigation_use: 'NOT_FOR_ROUTING', routable: false,
    regions: [{ id: 'region-1', outer: expect.any(Array), holes: [], area: expect.any(Number), status: 'candidate', lineIds: ['line-1'], reasons }],
    lines: [{ ...line, assignment: 'candidate', regions: [{ regionId: 'region-1', coverage: 1 }], reasons }],
  });
  expect(plan).not.toHaveProperty('file');
  expect(text).not.toContain(temp);

  const again = await floorRegions(...paths);
  expect(again.output).not.toBe(output);
  expect(await readFile(join(again.output, 'region-candidates.json'), 'utf8')).toBe(text);
});

it('needs no directory', async () => {
  const result = await find(new Drawing(300, 200).stroke(rect(50, 50, 250, 150)), [['Kotori', [80, 90, 110, 20]]], { listed: false });
  expect(result).toMatchObject({ directory: null, regions: [{ status: 'candidate' }], lines: [{ status: 'text', matches: [], assignment: 'candidate' }] });
});

it('follows pixel edges around corners and holes', async () => {
  const drawing = new Drawing(200, 160).fill([[20, 20], [160, 20], [160, 80], [100, 80], [100, 140], [20, 140]], [230, 240, 255]).fill(rect(40, 40, 70, 60), WHITE);
  const { regions } = await find(drawing);
  // The hole is an area of its own.
  expect(regions).toMatchObject([
    { id: 'region-1', outer: [[20, 20], [160, 20], [160, 80], [100, 80], [100, 140], [20, 140]], area: 13_200 - 600, status: 'unassigned', lineIds: [] },
    { id: 'region-2', outer: [[40, 40], [70, 40], [70, 60], [40, 60]], holes: [], area: 600 },
  ]);
  expect(regions[0].holes.map((hole: Point[]) => hole.toSorted((a, b) => a[1] - b[1] || a[0] - b[0]))).toEqual([[[40, 40], [70, 40], [40, 60], [70, 60]]]);
});

it('keeps areas apart that touch only at a corner', async () => {
  const { regions } = await find(new Drawing(120, 120).fill(rect(20, 20, 60, 60), [255, 220, 220]).fill(rect(60, 60, 100, 100), [255, 220, 220]));
  expect(regions.map(({ outer }: Json) => outer)).toEqual([rect(20, 20, 60, 60), rect(60, 60, 100, 100)]);
});

it('takes letters for part of the area, but not a hole with letters in it', async () => {
  const drawing = new Drawing(500, 300).fill(rect(38, 38, 462, 262), INK).fill(rect(42, 42, 458, 258), WHITE).fill(rect(297, 97, 423, 203), INK).fill(rect(302, 102, 418, 198), WHITE);
  const result = await find(drawing, [['喫茶コトリ', [70, 120, 200, 36]], ['階段', [325, 138, 60, 24]]]);
  expect(result.regions).toHaveLength(2);
  const room = regionOf(result, '喫茶コトリ'), stairs = regionOf(result, '階段');
  expect(room).toMatchObject({ status: 'candidate', holes: [expect.any(Array)] });
  expect(stairs).toMatchObject({ status: 'candidate', holes: [], lineIds: [lineOf(result, '階段').id] });
  expect(room.area).toBe(416 * 216 - 126 * 106);
});

it('makes no areas of large letters, strokes, specks or an empty sheet', async () => {
  const drawing = new Drawing(700, 300).stroke([[20, 220], [680, 220], [500, 280]], { open: true, size: 7 }).fill(rect(600, 40, 612, 52), INK);
  const result = await find(drawing, [['喫茶コトリ', [40, 40, 500, 90]]]);
  expect(result).toMatchObject({ regions: [], lines: [{ status: 'suggested', assignment: 'unassigned', regions: [] }] });
});

it('closes nothing that the image leaves open', async () => {
  // One cell runs into the edge of the image, one has a gap of three pixels.
  const drawing = new Drawing(500, 200).fill(rect(0, 40, 150, 160), [255, 220, 220]).stroke([[300, 101], [300, 160], [450, 160], [450, 40], [300, 40], [300, 93]], { open: true });
  const result = await find(drawing, [['Kotori', [20, 90, 100, 20]], ['Lily', [320, 90, 100, 20]]]);
  expect(result.regions).toEqual([]);
  expect(result.lines.map(({ assignment }: Json) => assignment)).toEqual(['unassigned', 'unassigned']);
});

it('leaves out the sheet inside a page frame', async () => {
  const drawing = new Drawing(600, 400).stroke(rect(12, 12, 588, 388), { size: 3 }).stroke(rect(80, 80, 280, 280));
  const result = await find(drawing, [['Kotori', [120, 150, 110, 20]], ['Lily', [360, 150, 110, 20]]]);
  expect(result.regions).toHaveLength(1);
  expect(lineOf(result, 'Kotori').assignment).toBe('candidate');
  expect(lineOf(result, 'Lily').assignment).toBe('unassigned');
});

it('evens out a slightly noisy fill, but calls a gradient uncertain', async () => {
  const noisy = new Drawing(300, 200).fill(rect(50, 50, 250, 150), [235, 225, 245]);
  for (let i = 0, seed = 7; i < noisy.image.data.length; i++) if (i % 4 !== 3) {
    seed = seed * 1_103_515_245 + 12_345 & 0x7fffffff;
    noisy.image.data[i] = Math.min(255, noisy.image.data[i] + (seed >> 16) % 7 - 3);
  }
  expect(await find(noisy, [['Kotori', [80, 90, 110, 20]]])).toMatchObject({ regions: [{ outer: rect(50, 50, 250, 150), status: 'candidate' }] });

  const gradient = new Drawing(300, 200);
  for (let x = 50; x < 250; x++) gradient.fill(rect(x, 50, x + 1, 150), [255 - (x >> 2), 240, 240]);
  const { regions, lines } = await find(gradient, [['Kotori', [80, 90, 110, 20]]]);
  expect(regions.length).toBeGreaterThan(1);
  expect(regions.every(({ status }: Json) => status !== 'candidate')).toBe(true);
  expect(lines).toMatchObject([{ assignment: 'ambiguous' }]);
});

const HALVES = () => new Drawing(600, 200).fill(rect(50, 40, 300, 160), [255, 220, 220]).fill(rect(300, 40, 550, 160), [220, 235, 255]);
const LEFT: Box = [80, 60, 110, 20], LEFT_TOO: Box = [80, 110, 110, 20], RIGHT: Box = [380, 60, 110, 20], ACROSS: Box = [245, 110, 110, 20], EDGE: Box = [450, 110, 130, 20];
type Outcome = [text: string, assignment: string, regions: string[]];
it.each<[string, Print[], Outcome[], regions: string[]]>([
  ['two names of one shop', [['喫茶コトリ', LEFT], ['Kotori', LEFT_TOO]], [['喫茶コトリ', 'candidate', ['region-1']], ['Kotori', 'candidate', ['region-1']]], ['candidate', 'unassigned']],
  ['a shop and other words', [['Kotori', LEFT], ['営業中', LEFT_TOO]], [['Kotori', 'candidate', ['region-1']], ['営業中', 'candidate', ['region-1']]], ['candidate', 'unassigned']],
  ['two shops in one area', [['Kotori', LEFT], ['Lily', LEFT_TOO]], [['Kotori', 'ambiguous', ['region-1']], ['Lily', 'ambiguous', ['region-1']]], ['ambiguous', 'unassigned']],
  ['one shop in two areas', [['Kotori', LEFT], ['喫茶コトリ', RIGHT]], [['Kotori', 'ambiguous', ['region-1']], ['喫茶コトリ', 'ambiguous', ['region-2']]], ['ambiguous', 'ambiguous']],
  ['a name that two shops share', [['Bakery', LEFT]], [['Bakery', 'ambiguous', ['region-1']]], ['ambiguous', 'unassigned']],
  ['a shared name beside one that settles it', [['Bakery', LEFT], ['パン工房', LEFT_TOO]], [['Bakery', 'ambiguous', ['region-1']], ['パン工房', 'ambiguous', ['region-1']]], ['ambiguous', 'unassigned']],
  ['a name across two areas', [['Lily', ACROSS]], [['Lily', 'ambiguous', ['region-1', 'region-2']]], ['ambiguous', 'ambiguous']],
  ['a shop beside a name that it shares with another', [['パン工房', LEFT], ['Bakery', RIGHT]], [['パン工房', 'candidate', ['region-1']], ['Bakery', 'ambiguous', ['region-2']]], ['candidate', 'ambiguous']],
  ['a name across the area of another shop', [['Kotori', LEFT], ['Lily', ACROSS]], [['Kotori', 'ambiguous', ['region-1']], ['Lily', 'ambiguous', ['region-1', 'region-2']]], ['ambiguous', 'ambiguous']],
  ['other words across the area of a shop', [['Kotori', LEFT], ['中央通路', ACROSS]], [['Kotori', 'candidate', ['region-1']], ['中央通路', 'ambiguous', ['region-1', 'region-2']]], ['candidate', 'ambiguous']],
  ['a name that runs out of an area', [['Lily', EDGE]], [['Lily', 'ambiguous', ['region-2']]], ['unassigned', 'ambiguous']],
])('assigns %s', async (_, prints, outcomes, statuses) => {
  const { regions, lines } = await find(HALVES(), prints);
  expect(regions.map(({ status }: Json) => status)).toEqual(statuses);
  for (const [text, assignment, ids] of outcomes) {
    const line = lineOf({ lines }, text);
    expect([line.assignment, line.regions.map(({ regionId }: Json) => regionId).sort()], text).toEqual([assignment, ids]);
    expect(line.regions.every(({ coverage }: Json) => coverage >= 0.1 && coverage <= 1)).toBe(true);
  }
  for (const { id, lineIds, reasons } of regions) {
    expect(lineIds).toEqual(lines.filter((line: Json) => line.regions.some(({ regionId }: Json) => regionId === id)).map((line: Json) => line.id));
    expect(reasons).not.toEqual([]);
  }
});

it('keeps a small neighbouring fill even when a longer label covers the entire booth', async () => {
  const drawing = new Drawing(300, 150)
    .fill(rect(20, 20, 230, 130), [250, 214, 203])
    .fill(rect(230, 60, 260, 90), [198, 224, 248]);
  const result = await find(drawing, [['Lily', [40, 60, 220, 30]]], { ink: false });
  expect(result.regions.map((r: Json) => r.area)).toEqual([210 * 110, 30 * 30]);
  expect(result.lines[0].assignment).toBe('ambiguous');
  expect(result.lines[0].regions.map((p: Json) => p.coverage)).toEqual([190 / 220, 30 / 220]);
});

it('counts a dark booth under a label crossing the adjacent cell', async () => {
  const drawing = new Drawing(400, 200)
    .fill(rect(30, 20, 300, 180), [250, 214, 203])
    .fill(rect(300, 60, 348, 108), [20, 46, 95]);
  const result = await find(drawing, [['Lily', [48, 60, 300, 48]]], { ink: false });
  expect(result.regions.map((r: Json) => r.area)).toEqual([270 * 160, 48 * 48]);
  expect(result.lines[0].assignment).toBe('ambiguous');
  expect(result.lines[0].regions.map((p: Json) => p.coverage)).toEqual([0.84, 0.16]);
});

it('restores white lettering on a dark booth under the crossing line', async () => {
  const drawing = new Drawing(400, 200)
    .fill(rect(30, 20, 300, 180), [250, 214, 203])
    .fill(rect(300, 60, 348, 108), [20, 46, 95])
    .fill(rect(306, 62, 311, 106), WHITE).fill(rect(337, 62, 342, 106), WHITE).fill(rect(311, 81, 337, 86), WHITE);
  const result = await find(drawing, [['Lily', [48, 60, 300, 48]]], { ink: false });
  expect(result.regions.map((r: Json) => r.area)).toEqual([270 * 160, 48 * 48]);
  expect(result.lines[0].assignment).toBe('ambiguous');
  expect(result.lines[0].regions.map((p: Json) => p.coverage)).toEqual([0.84, 0.16]);
});

it('keeps both rooms of a shared thin frame with a tight label in one room', async () => {
  const drawing = new Drawing(240, 80).fill(rect(30, 20, 207, 50), INK)
    .fill(rect(33, 23, 117, 47), WHITE).fill(rect(120, 23, 204, 47), WHITE);
  const result = await find(drawing, [['Lily', [35, 25, 80, 20]]]);
  expect(result.regions).toMatchObject([{ area: 84 * 24, status: 'candidate' }, { area: 84 * 24, status: 'unassigned' }]);
  expect(result.lines[0].regions).toEqual([{ regionId: 'region-1', coverage: 1 }]);
});

it('preserves both openings under one caption spanning a shared wall', async () => {
  const drawing = new Drawing(240, 80).fill(rect(30, 20, 207, 50), INK)
    .fill(rect(33, 23, 117, 47), WHITE).fill(rect(120, 23, 204, 47), WHITE);
  const result = await find(drawing, [['Lily', [33, 23, 171, 24]]], { ink: false });
  expect(result.regions).toHaveLength(2);
  expect(result.lines[0].assignment).toBe('ambiguous');
  expect(result.lines[0].regions.map((p: Json) => p.coverage)).toEqual([84 / 171, 84 / 171]);
});

it('preserves differently filled rooms sharing a light wall under a single line', async () => {
  const drawing = new Drawing(100, 70, [140, 140, 140]).fill(rect(20, 20, 73, 40), WHITE)
    .fill(rect(23, 23, 45, 37), [255, 200, 200]).fill(rect(48, 23, 70, 37), [200, 220, 255]);
  const result = await find(drawing, [['Lily', [23, 23, 47, 14]]], { ink: false });
  expect(result.regions.map((r: Json) => r.area)).toEqual([308, 308]);
  expect(result.lines[0].assignment).toBe('ambiguous');
  expect(result.lines[0].regions.map((p: Json) => p.coverage)).toEqual([22 / 47, 22 / 47]);
});

it.each([INK, WHITE].map(rim => ({ rim })))('looks through antialiasing on the inside of a shared $rim wall', async ({ rim }) => {
  const gray: Colour = [128, 128, 128];
  const drawing = new Drawing(240, 80, [170, 170, 170]).fill(rect(30, 20, 207, 50), rim)
    .fill(rect(33, 23, 117, 47), gray).fill(rect(120, 23, 204, 47), gray)
    .fill(rect(34, 24, 116, 46), [255, 201, 201]).fill(rect(121, 24, 203, 46), [200, 220, 255]);
  const result = await find(drawing, [['Lily', [33, 23, 171, 24]]], { ink: false });
  expect(result.regions.map((r: Json) => r.area)).toEqual([1804, 1804]);
  expect(result.lines[0].assignment).toBe('ambiguous');
  expect(result.lines[0].regions.map((p: Json) => p.coverage)).toEqual([1804 / 4104, 1804 / 4104]);
});

it('leaves a caption on open paper unassigned even when its glyph encloses a large counter', async () => {
  const drawing = new Drawing(220, 110).fill(rect(45, 30, 85, 70), INK).fill(rect(48, 33, 82, 67), WHITE);
  const result = await find(drawing, [['ロビー', [45, 30, 130, 40]]], { ink: false });
  expect(result).toMatchObject({ regions: [], lines: [{ assignment: 'unassigned', regions: [] }] });
});

it.each([1, 3])('keeps the inside of a thin frame (%i px) when the label reaches the border', async thickness => {
  const inside = rect(30 + thickness, 20 + thickness, 120 - thickness, 50 - thickness);
  const drawing = new Drawing(150, 80).fill(rect(30, 20, 120, 50), INK).fill(inside, WHITE);
  const result = await find(drawing, [['Lily', [35, 25, 80, 20]]]);
  expect(result.regions).toMatchObject([{ area: (90 - 2 * thickness) * (30 - 2 * thickness), outer: inside, status: 'candidate' }]);
  expect(result.lines[0].assignment).toBe('candidate');
});

it('keeps a filled region that touches lettering above its top edge', async () => {
  const drawing = new Drawing(300, 180).fill(rect(50, 45, 230, 140), [250, 214, 203]).fill(rect(50, 25, 70, 45), INK);
  const result = await find(drawing, [['Sign', [48, 24, 95, 21]], ['Lily', [80, 75, 80, 20]]], { ink: false });
  expect(regionOf(result, 'Lily')).toMatchObject({ area: 180 * 95, status: 'candidate' });
});

it('measures the minimum area after restoring bold letters inside a small fill', async () => {
  // A 13 by 15 H covers 165 pixels, leaving 235 visible pixels of the 400-pixel booth.
  const drawing = new Drawing(100, 100).fill(rect(20, 20, 40, 40), [220, 238, 250])
    .fill(rect(23, 22, 28, 37), INK).fill(rect(31, 22, 36, 37), INK).fill(rect(28, 27, 31, 32), INK);
  const result = await find(drawing, [['H', [23, 22, 13, 15]]], { ink: false });
  expect(result.regions).toMatchObject([{ area: 400, holes: [], status: 'candidate' }]);
  expect(result.lines[0].regions).toEqual([{ regionId: 'region-1', coverage: 1 }]);
});


it('reports how much of a line lies in each area', async () => {
  const { lines: [line] } = await find(HALVES(), [['Lily', [270, 110, 100, 20]]], { ink: false });
  expect(line.regions).toEqual([{ regionId: 'region-2', coverage: 0.7 }, { regionId: 'region-1', coverage: 0.3 }]);
});

it('gives no shop to a passage around other areas', async () => {
  const drawing = new Drawing(800, 500).stroke(rect(60, 60, 740, 440)).stroke(rect(100, 100, 300, 240)).stroke(rect(500, 100, 700, 240));
  const result = await find(drawing, [['Kotori', [140, 160, 110, 20]], ['Lily', [340, 340, 110, 20]]]);
  expect(result.regions).toHaveLength(3);
  expect(lineOf(result, 'Kotori').assignment).toBe('candidate');
  expect([lineOf(result, 'Lily').assignment, regionOf(result, 'Lily').status]).toEqual(['ambiguous', 'ambiguous']);
  expect(regionOf(result, 'Lily').holes).toHaveLength(2);
});

it('cannot tell a tight label from a small stand', async () => {
  const drawing = new Drawing(400, 300).fill(rect(50, 50, 350, 250), [255, 220, 220]).fill(rect(136, 136, 254, 164), WHITE);
  const result = await find(drawing, [['Kotori', [140, 140, 110, 20]]]);
  expect(result).toMatchObject({ regions: [{ holes: [], area: 60_000, status: 'ambiguous' }], lines: [{ assignment: 'ambiguous' }] });
});

it.each<[string, Options, RegExp]>([
  ['a plan without the right to its geometry', { manifest: m => { m.plan.usage = 'facts-only'; } }, /plan\.usage/],
  ['another plan', { manifest: m => { m.plan.sha256 = digest('other'); } }, /plan file does not match/],
  ['another listing', { manifest: m => { m.directory.sha256 = digest('other'); } }, /directory file does not match/],
  ['a manifest that changed after the report', { manifest: m => { m.floorId = 'fixture-metro:B2'; } }, /ocr-report\.json\.manifestSha256/],
  ['a credit that names a local folder', { manifest: m => { m.plan.credit = '/Users/someone/plans/'; } }, /folder/],
  ['a report with a verified position', { report: r => { r.routable = true; } }, /ocr-report\.json\.routable/],
  ['a report with another shop', { report: r => { r.lines[0].matches[0].recordIndex = 3; } }, /lines\[0\]\.matches/],
  ['a line beyond the plan', { report: r => { r.lines[0].box[0] = 290; } }, /lines\[0\]\.box/],
])('refuses %s and writes nothing', async (_, options, reason) => {
  const paths = await save(new Drawing(300, 200).stroke(rect(50, 50, 250, 150)), [['Kotori', [80, 90, 110, 20]]], options), before = await outputs();
  await expect(floorRegions(...paths)).rejects.toThrow(reason);
  expect(await outputs()).toEqual(before);
});

it('runs as a command and refuses a wrong one', async () => {
  const cwd = fileURLToPath(new URL('..', import.meta.url)), env = { ...process.env, GTEKI_GIS_STORE: join(temp, 'store') };
  const gis = (args: string[]) => promisify(execFile)(join(cwd, 'node_modules/.bin/tsx'), ['src/cli.ts', 'floor-regions', ...args], { cwd, env })
    .then(({ stdout, stderr }) => ({ code: 0, stdout, stderr }), ({ code, stdout, stderr }) => ({ code, stdout, stderr }));
  const paths = await save(new Drawing(300, 200).stroke(rect(50, 50, 250, 150)), [['Kotori', [80, 90, 110, 20]]]), run = await gis(paths);
  expect(run).toMatchObject({ code: 0, stderr: '' });
  expect(JSON.parse(run.stdout)).toMatchObject({ output: expect.stringContaining('floor-regions'), regions: 1, candidate: 1 });
  const before = await outputs();
  for (const refused of await Promise.all([paths.slice(0, 1), [...paths, '--offline']].map(gis))) {
    expect(refused).toMatchObject({ code: 1, stdout: '' });
    expect(refused.stderr).toContain('floor-regions <ocr.json> <ocr-report.json>');
  }
  expect(await outputs()).toEqual(before);
}, 60_000);
