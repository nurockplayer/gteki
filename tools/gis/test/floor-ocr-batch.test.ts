// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors

import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PNG } from 'pngjs';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { floorOcr, type Pixels, type ReadText } from '../src/floor-ocr.js';
import { readScales } from '../src/floor-ocr-scales.js';
import { readTextOffline, withVision } from '../src/floor-ocr-vision.js';

vi.mock('node:child_process', async load => {
  const real = await load<typeof import('node:child_process')>();
  return { ...real, spawn: vi.fn(real.spawn) };
});
const { spawn: realSpawn } = await vi.importActual<typeof import('node:child_process')>('node:child_process');

const digest = (data: string | Buffer) => createHash('sha256').update(data).digest('hex');
const ENGINE = { name: 'Fixture', revision: 3, languages: ['ja-JP', 'en-US'] };

/** Stands in for the Swift helper. It logs every start and every image, and its last argument says how it goes wrong. */
const FAKE = `
import { appendFileSync, readSync, writeSync } from 'node:fs';
import { createHash } from 'node:crypto';
const [log, fault] = process.argv.slice(2);
const take = size => {
  const data = Buffer.alloc(size);
  let at = 0;
  for (let got = 1; at < size && got; at += got) got = readSync(0, data, at, size - at, null);
  return data.subarray(0, at);
};
const write = data => { for (let at = 0; at < data.length;) at += writeSync(1, data, at); };
const numbers = data => Array.from({ length: data.length / 4 }, (_, i) => data.readUInt32LE(4 * i));
appendFileSync(log, 'start\\n');
for (let frame = 1; ; frame++) {
  const head = take(12);
  if (!head.length) break;
  const [width, height, count] = numbers(head), regions = numbers(take(16 * count)), pixels = take(4 * width * height);
  const sha256 = createHash('sha256').update(pixels).digest('hex');
  appendFileSync(log, JSON.stringify([width, height, regions, sha256]) + '\\n');
  if (frame === 3 && fault === 'complains') { writeSync(2, 'Text recognition failed: no memory\\n'); process.exit(1); }
  if (frame === 3 && fault === 'exits') process.exit(3);
  if (frame === 3 && fault === 'is killed') process.kill(process.pid, 'SIGKILL');
  if (frame === 3 && fault === 'chatters') { write(Buffer.from('Reading the plan')); continue; }
  const seen = Array.from({ length: count }, () => [{ text: sha256.slice(0, 8), confidence: 0.5, box: [0.4, 0.4, 0.2, 0.2] }]);
  const json = Buffer.from(JSON.stringify({ engine: ${JSON.stringify(ENGINE)}, regions: seen })), size = Buffer.alloc(4);
  size.writeUInt32LE(json.length);
  if (frame === 3 && fault === 'cuts its answer') { write(Buffer.concat([size, json.subarray(0, 9)])); process.exit(0); }
  write(Buffer.concat([size, json]));
}
if (fault === 'answers too much') write(Buffer.from([2, 0, 0, 0, 123, 125]));
if (fault === 'fails at the end') process.exit(4);
if (fault === 'stays') setInterval(() => {}, 1000);
`;

const host = Object.getOwnPropertyDescriptor(process, 'platform')!;
const setPlatform = (value: string) => Object.defineProperty(process, 'platform', { ...host, value });
let temp: string, log: string;
beforeAll(async () => {
  temp = await mkdtemp(join(tmpdir(), 'floor-ocr-batch-'));
  log = join(temp, 'log');
  vi.stubEnv('GTEKI_GIS_STORE', join(temp, 'store'));
  await writeFile(join(temp, 'helper.mjs'), FAKE);
});
afterAll(async () => {
  vi.unstubAllEnvs();
  await rm(temp, { recursive: true, force: true });
});
beforeEach(() => writeFile(log, ''));
afterEach(() => {
  Object.defineProperty(process, 'platform', host);
  vi.mocked(spawn).mockReset().mockImplementation(realSpawn);
});

/** From here on, this host is a Mac whose /usr/bin/swift is the stand-in. */
function pretend(fault = '') {
  setPlatform('darwin');
  vi.mocked(spawn).mockImplementation(((command: string, _: string[], options: object) => {
    expect(command).toBe('/usr/bin/swift');
    return realSpawn(process.execPath, [join(temp, 'helper.mjs'), log, fault], options);
  }) as typeof spawn);
}
const children = () => vi.mocked(spawn).mock.results.map(({ value }) => value as ChildProcess);
/** How every started helper ended. One that still runs has neither a code nor a signal. */
const ends = () => children().map(({ exitCode, signalCode }) => exitCode ?? signalCode);
const logged = async () => (await readFile(log, 'utf8')).trim().split('\n').filter(Boolean).map(line => line === 'start' ? line : JSON.parse(line));

function noise(width: number, height: number): Pixels {
  const data = Buffer.alloc(4 * width * height, 255);
  for (let i = 0; i < data.length; i++) if (i % 4 < 3) data[i] = (i * 2_654_435_761 >>> 0) >>> 24;
  return { width, height, data };
}
/** Read whole at 1x, and in two tiles and as a whole at 2x and at 3x. */
const WIDTH = 1100, HEIGHT = 100, FRAMES = 7;

const outputs = () => readdir(join(temp, 'store', 'out', 'floor-ocr')).catch(() => []);
async function manifest(usage = 'geometry') {
  const image = new PNG({ width: WIDTH, height: HEIGHT }), path = join(temp, 'ocr.json');
  image.data.set(noise(WIDTH, HEIGHT).data);
  const plan = PNG.sync.write(image);
  await writeFile(join(temp, 'floor.png'), plan);
  await writeFile(path, JSON.stringify({
    floorId: 'fixture-metro:B1',
    plan: { file: 'floor.png', sha256: digest(plan), width: WIDTH, height: HEIGHT, source: 'Synthetic noise', credit: 'Fixture Metro', license: 'Own work', usage },
  }));
  return path;
}

describe('with a stand-in for the helper', { timeout: 60_000 }, () => {
  it('starts the engine once for the plan and every enlarged region, and gets the answers in order', async () => {
    pretend();
    const plan = noise(WIDTH, HEIGHT), asked: unknown[] = [];
    const inject: ReadText = async ({ width, height, data }, regions) => {
      asked.push([width, height, regions.flat(), digest(data)]);
      return { engine: ENGINE, regions: regions.map(() => [{ text: digest(data).slice(0, 8), confidence: 0.5, box: [0.4, 0.4, 0.2, 0.2] }]) };
    };
    const expected = await readScales(plan, inject);
    expect(asked).toHaveLength(FRAMES);
    expect(spawn).not.toHaveBeenCalled();
    expect(await readScales(plan)).toEqual(expected);
    expect(await logged()).toEqual(['start', ...asked]);
    expect(ends()).toEqual([0]);
  });

  it('starts once for floor-ocr with and without --multiscale', async () => {
    pretend();
    const path = await manifest();
    await floorOcr(path);
    expect((await logged()).map(line => line === 'start' ? line : line.slice(0, 2))).toEqual(['start', [WIDTH, HEIGHT]]);
    await floorOcr(path, undefined, { multiscale: true });
    const lines = (await logged()).slice(2);
    expect([lines[0], lines.length, lines.lastIndexOf('start')]).toEqual(['start', 1 + FRAMES, 0]);
    expect(ends()).toEqual([0, 0]);
  });

  it.each<[string, RegExp, number | string]>([
    ['complains', /did not read the plan: Text recognition failed: no memory\n.*xcode-select --install/, 1],
    ['exits', /did not read the plan: .*exit code 3\n/, 3],
    ['is killed', /did not read the plan: .*SIGKILL\n/, 'SIGKILL'],
    ['cuts its answer', /did not read the plan: .*inside an answer\n/, 0],
    ['chatters', /did not read the plan: .*not an answer\n/, 0],
    ['answers too much', /did not read the plan: .*more than it was asked\n/, 0],
    ['fails at the end', /did not read the plan: .*exit code 4\n/, 4],
  ])('reports a helper that %s, and writes nothing', async (fault, reason, end) => {
    pretend(fault);
    const path = await manifest(), before = await outputs();
    await expect(floorOcr(path, undefined, { multiscale: true })).rejects.toThrow(reason);
    expect(ends()).toEqual([end]);
    expect(await outputs()).toEqual(before);
  });

  it('stops a helper that stays after its last image', async () => {
    pretend('stays');
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const reading = expect(readTextOffline(noise(8, 8), [[0, 0, 8, 8]])).rejects.toThrow(/did not read the plan: .*did not stop/);
      await vi.waitFor(() => expect(vi.getTimerCount()).toBe(1), { timeout: 20_000 });
      vi.runAllTimers();
      await reading;
    } finally {
      vi.useRealTimers();
    }
    expect(ends()).toEqual(['SIGKILL']);
  });

  it('leaves no helper behind when the caller fails between two images', async () => {
    pretend();
    const error = new Error('No room for the next region');
    await expect(withVision(async readText => {
      await readText(noise(8, 8), [[0, 0, 8, 8]]);
      throw error;
    })).rejects.toBe(error);
    expect(ends()).toEqual(['SIGKILL']);
  });

  it('says why when there is no swift to start', async () => {
    setPlatform('darwin');
    vi.mocked(spawn).mockImplementation(((_: string, args: string[], options: object) => realSpawn(join(temp, 'no-swift'), args, options)) as typeof spawn);
    await expect(readTextOffline(noise(8, 8), [[0, 0, 8, 8]])).rejects.toThrow(/did not read the plan: .*ENOENT\n.*xcode-select --install/);
  });

  it('starts nothing for bad input or on another system', async () => {
    pretend();
    const before = await outputs();
    await expect(floorOcr(await manifest('facts-only'), undefined, { multiscale: true })).rejects.toThrow(/plan\.usage.*geometry/);
    await expect(readTextOffline({ width: 10, height: 10, data: Buffer.alloc(4) }, [[0, 0, 10, 10]])).rejects.toThrow(/did not read the plan.*do not make an image of 10 x 10\n/);
    setPlatform('linux');
    await expect(floorOcr(await manifest(), undefined, { multiscale: true })).rejects.toThrow(/macOS.*linux/);
    expect(spawn).not.toHaveBeenCalled();
    expect(await outputs()).toEqual(before);
  });
});

/** HOTEL in block letters of straight strokes, as [left, top, width, height] in tenths of their height. */
const STROKES = [
  [[0.5, 0, 1.4, 10], [5.6, 0, 1.4, 10], [0.5, 4.3, 6.5, 1.4]], [[0.5, 0, 1.4, 10], [5.6, 0, 1.4, 10], [0.5, 0, 6.5, 1.4], [0.5, 8.6, 6.5, 1.4]],
  [[0, 0, 7, 1.4], [2.8, 0, 1.4, 10]], [[0.5, 0, 1.4, 10], [0.5, 0, 5.5, 1.4], [0.5, 4.3, 5, 1.4], [0.5, 8.6, 5.5, 1.4]], [[0.5, 0, 1.4, 10], [0.5, 8.6, 5.5, 1.4]],
];
function sign(width: number, height: number, left: number, top: number, size: number): Pixels {
  const data = Buffer.alloc(4 * width * height, 255);
  STROKES.forEach((strokes, letter) => {
    for (const [x, y, w, h] of strokes.map(stroke => stroke.map(tenths => Math.round(tenths * size / 10)))) {
      for (let row = top + y; row < top + y + h; row++) data.fill(0, 4 * (row * width + left + letter * size + x), 4 * (row * width + left + letter * size + x + w));
    }
  });
  return { width, height, data };
}
const HELPER = fileURLToPath(new URL('../src/floor-ocr-vision.swift', import.meta.url));

describe.runIf(process.platform === 'darwin')('with the real helper on a Mac', () => {
  it('reads each image as a helper of its own would', async () => {
    const wide = sign(900, 300, 100, 100, 50), tall = sign(500, 700, 60, 600, 60);
    // The regions of one image must not carry over to the next one.
    const images: Parameters<ReadText>[] = [
      [wide, [[0, 0, 900, 300], [0, 200, 900, 100]]], [tall, [[0, 500, 500, 200]]], [tall, [[0, 0, 500, 700]]], [wide, [[0, 0, 900, 300], [0, 200, 900, 100]]],
    ];
    const together = await withVision(async readText => {
      const readings = [];
      for (const image of images) readings.push(await readText(...image));
      return readings;
    });
    expect(ends()).toEqual([0]);
    expect(together.map(({ regions }) => regions.map(lines => lines.map(({ text }) => text)))).toEqual([[['HOTEL'], []], [['HOTEL']], [['HOTEL']], [['HOTEL'], []]]);
    expect(together[3]).toEqual(together[0]);
    expect(await readTextOffline(...images[1])).toEqual(together[1]);
  }, 240_000);

  it.each<[string, number[], RegExp]>([
    ['half a header', [8, 8], /ended inside a frame/],
    ['an image that is cut off', [8, 8, 1, 0, 0, 8, 8, 0], /ended inside a frame/],
    ['an image without pixels', [0, 8, 0], /no image of 0 x 8/],
  ])('refuses %s', (_, numbers, reason) => {
    const run = spawnSync('/usr/bin/swift', [HELPER], { input: Buffer.from(Uint32Array.from(numbers).buffer), encoding: 'utf8' });
    expect([run.status, run.stdout]).toEqual([1, '']);
    expect(run.stderr).toMatch(reason);
  }, 120_000);
});
