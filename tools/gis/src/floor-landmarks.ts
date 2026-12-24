// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors

// Finds the symbols of a floor plan that look like samples a person boxed in its legend. A candidate is a place on the
// image and the kind it resembles. It says nothing about the station: a symbol can be drawn beside what it stands for.
// Nothing here measures, calibrates or matches a position; `floor-register` takes landmarks that a person checked.

import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { PNG } from 'pngjs';
import { assertPathWithinStore, ensurePrivateStore, writeJson } from './common.js';
import { findSymbols, type Box, type Grey, type Sample } from './floor-landmarks-match.js';

const PIXELS = 40e6, SAMPLES = 100, SCALES = 20, KIND = 80;

interface Manifest {
  floorId: string;
  plan: { file: string; sha256: string; width: number; height: number; source: string; credit: string; license: string; usage: 'geometry' };
  samples: Sample[]; exclude: Box[]; scales: number[];
}

/** What a field must be, in words and as a test. */
type Rule = [expected: string, holds: (value: unknown) => boolean];
const isText = (value: unknown): value is string => typeof value === 'string' && value.trim() !== '';
const TEXT: Rule = ['text that is not blank', isText];
const SIZE: Rule = ['a whole number of pixels', value => Number.isInteger(value) && (value as number) > 0];
const listOf = (what: string, least: number, most: number): Rule => [`a list of ${least} to ${most} ${what}`, value => Array.isArray(value) && value.length >= least && value.length <= most];
const BOX: Rule = ['[left, top, width, height] in whole pixels', value => Array.isArray(value) && value.length === 4 && value.every(Number.isInteger) && value[2] > 0 && value[3] > 0];
const SCALE: Rule = ['a number from 0.1 to 10', value => typeof value === 'number' && value >= 0.1 && value <= 10];
const MANIFEST = {
  floorId: ['the operator and its floor, such as "example-metro:B1"', value => isText(value) && value.includes(':') && value.split(':').every(isText)] as Rule,
  plan: ['an object', () => true] as Rule, samples: listOf('samples', 1, SAMPLES), exclude: listOf('boxes', 0, 1000), scales: listOf('scales', 1, SCALES),
};
const PLAN = {
  file: TEXT, sha256: ['a SHA-256 of 64 lowercase hex digits', value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value)] as Rule,
  width: SIZE, height: SIZE, source: TEXT, credit: TEXT, license: TEXT,
  usage: ['"geometry". No other use, such as facts-only, lets you take positions from it', value => value === 'geometry'] as Rule,
};
const SAMPLE = { kind: [`text of at most ${KIND} characters that is not blank`, value => isText(value) && value.length <= KIND] as Rule, box: BOX };

function check([expected, holds]: Rule, value: unknown, path: string): void {
  if (!holds(value)) throw new Error(`${path} must be ${expected}`);
}
/** Exactly these fields. */
function requireFields(value: unknown, rules: Record<string, Rule>, path = ''): void {
  if (typeof value !== 'object' || value === null) throw new Error(`${path || 'The manifest'} must be an object`);
  const at = path && path + '.';
  for (const key of Object.keys(value)) if (!Object.hasOwn(rules, key)) throw new Error(`${at}${key} is not a field of a sample manifest`);
  for (const [key, rule] of Object.entries(rules)) check(rule, (value as Record<string, unknown>)[key], at + key);
}

function readManifest(text: string): Manifest {
  const manifest = JSON.parse(text) as Manifest;
  requireFields(manifest, MANIFEST);
  const { plan, samples, exclude, scales } = manifest;
  requireFields(plan, PLAN, 'plan');
  if (plan.width * plan.height > PIXELS) throw new Error(`The plan has more than ${PIXELS / 1e6} megapixels. Export it smaller`);
  const inside = ([left, top, width, height]: Box, path: string) => {
    if (left < 0 || top < 0 || left + width > plan.width || top + height > plan.height) throw new Error(`${path} is outside the plan of ${plan.width} x ${plan.height} pixels`);
  };
  samples.forEach((sample, i) => {
    requireFields(sample, SAMPLE, `samples[${i}]`);
    inside(sample.box, `samples[${i}].box`);
  });
  exclude.forEach((box, i) => {
    check(BOX, box, `exclude[${i}]`);
    inside(box, `exclude[${i}]`);
  });
  scales.forEach((scale, i) => check(SCALE, scale, `scales[${i}]`));
  return manifest;
}

const digest = (data: Buffer) => createHash('sha256').update(data).digest('hex');

/** The brightness of every pixel on white paper. The header must agree with the manifest before anything is unpacked. */
function readPlan(image: Buffer, { width, height }: Manifest['plan']): Grey {
  if (image.length < 33 || !image.subarray(0, 16).equals(Buffer.from('\x89PNG\r\n\x1a\n\0\0\0\rIHDR', 'latin1'))) throw new Error('plan.file is not a PNG image');
  const size = [image.readUInt32BE(16), image.readUInt32BE(20)];
  if (size[0] !== width || size[1] !== height) throw new Error(`The plan image is ${size.join(' x ')} pixels, not ${width} x ${height}. It is never rescaled`);
  // pngjs limits what it unpacks to the declared size, except in an interlaced image.
  if (image[28] !== 0) throw new Error('plan.file is an interlaced PNG image. Export it without interlacing');
  let pixels: Buffer;
  try {
    pixels = PNG.sync.read(image).data;
  } catch (error) {
    throw new Error('plan.file is a damaged PNG image: ' + (error instanceof Error ? error.message : error));
  }
  const data = new Uint8Array(width * height);
  for (let i = 0, at = 0; i < data.length; i++, at += 4) {
    const ink = 255 - (0.299 * pixels[at] + 0.587 * pixels[at + 1] + 0.114 * pixels[at + 2]);
    data[i] = Math.round(255 - ink * pixels[at + 3] / 255);
  }
  return { width, height, data };
}

/** Write candidates.json to a new private directory. The plan is only read. */
export async function floorLandmarks(manifestPath: string) {
  const text = await readFile(manifestPath), manifest = readManifest(text.toString());
  const { floorId, plan: { file, ...plan }, samples, exclude, scales } = manifest;
  const image = await readFile(resolve(dirname(manifestPath), file));
  if (digest(image) !== plan.sha256) throw new Error('The plan image does not match its SHA-256. The file has ' + digest(image));
  const hits = findSymbols(readPlan(image, manifest.plan), samples, scales, [...samples.map(({ box }) => box), ...exclude]);
  const candidates = hits.map(({ kind, box, score, alternatives }) => {
    const [left, top, width, height] = box;
    return {
      id: `at-${left}-${top}-${width}x${height}`, kind, box, pixel: [left + width / 2, top + height / 2], score,
      // `alternative` is the first of `alternatives`. Older reports have only that one.
      ...(alternatives.length ? { status: 'ambiguous' as const, alternative: alternatives[0], alternatives } : { status: 'candidate' as const, alternative: null }),
    };
  });
  const store = ensurePrivateStore(), parent = join(store, 'out', 'floor-landmarks');
  await mkdir(parent, { recursive: true });
  await assertPathWithinStore(store, parent);
  const output = await mkdtemp(join(parent, 'plan-'));
  await writeJson(join(output, 'candidates.json'), {
    floorId, plan, manifestSha256: digest(text), samples, exclude, scales,
    geometry_status: 'UNVERIFIED', navigation_use: 'NOT_FOR_ROUTING', routable: false, candidates,
  });
  return { output, floorId, candidates: candidates.length, ambiguous: candidates.filter(({ status }) => status === 'ambiguous').length };
}
