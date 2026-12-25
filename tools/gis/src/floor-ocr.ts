// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors

// Reads the text of one floor plan and suggests shops of one private directory listing whose whole name a line repeats.
// A line is ink on the image. Where it is printed says nothing about where a shop, gate or exit is in the station.

import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { PNG } from 'pngjs';
import { assertPathWithinStore, ensurePrivateStore, writeJson } from './common.js';
import { arbitrate, type Arbitration } from './floor-ocr-lines.js';
import { fold, joinRegions, regionsOf, type Box, type Line, type Seen } from './floor-ocr-regions.js';
import { readScales } from './floor-ocr-scales.js';
import { readTextOffline } from './floor-ocr-vision.js';

const PIXELS = 40e6;

/** Opaque pixels, four bytes each, rows from the top. */
export interface Pixels { width: number; height: number; data: Buffer }
/** The lines of each region, in the order of the regions. */
export interface Reading { engine: { name: string; revision: number; languages: string[] }; regions: Seen[][] }
export type ReadText = (plan: Pixels, regions: Box[]) => Promise<Reading>;
export type { Seen };

interface Scope { station: string; store: string; buildingId: string | null; floor_label: string }
interface Manifest {
  floorId: string;
  plan: { file: string; sha256: string; width: number; height: number; source: string; credit: string; license: string; usage: 'geometry' };
  directory?: Scope & { file: string; sha256: string };
}
interface Shop extends Scope { name_ja: string; latin_names: string[] }

/** What a field must be, in words and as a test. */
export type Rule = [expected: string, holds: (value: unknown) => boolean];
const isText = (value: unknown): value is string => typeof value === 'string' && value.trim() !== '';
const isObject = (value: unknown) => typeof value === 'object' && value !== null;
export const TEXT: Rule = ['text that is not blank', isText];
export const OBJECT: Rule = ['an object', isObject];
export const LIST: Rule = ['a list', Array.isArray];
const SHA256: Rule = ['a SHA-256 of 64 lowercase hex digits', value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value)];
const SIZE: Rule = ['a whole number of pixels', value => Number.isInteger(value) && (value as number) > 0];
const SCOPE = { station: TEXT, store: TEXT, buildingId: ['text that is not blank, or null', value => value === null || isText(value)] as Rule, floor_label: TEXT };
const MANIFEST = {
  floorId: ['the operator and its floor, such as "example-metro:B1"', value => typeof value === 'string' && /^\s*[^\s:][^:]*:.*\S/s.test(value)] as Rule,
  plan: OBJECT, directory: ['an object, or left out', value => value === undefined || isObject(value)] as Rule,
};
const PLAN = {
  file: TEXT, sha256: SHA256, width: SIZE, height: SIZE, source: TEXT, credit: TEXT, license: TEXT,
  usage: ['"geometry". No other use, such as facts-only, lets you take positions from it', value => value === 'geometry'] as Rule,
};
const LISTING = { navigation_use: ['"NOT_FOR_ROUTING"', value => value === 'NOT_FOR_ROUTING'] as Rule, notice: TEXT, stores: LIST, records: LIST };
const SHOP = { ...SCOPE, name_ja: TEXT, latin_names: ['a list of names', value => Array.isArray(value) && value.every(isText)] as Rule, categories: LIST, sources: LIST };

export function requireFields(value: unknown, rules: Record<string, Rule>, name: string, at = name + '.'): void {
  if (!isObject(value)) throw new Error(`${name} must be an object`);
  for (const [key, [expected, holds]] of Object.entries(rules)) if (!holds((value as Record<string, unknown>)[key])) throw new Error(`${at}${key} must be ${expected}`);
}
/** Exactly these fields. */
export function requireOnly(value: object, rules: Record<string, Rule>, at = '', of = 'an OCR manifest'): void {
  for (const key of Object.keys(value)) if (!Object.hasOwn(rules, key)) throw new Error(`${at}${key} is not a field of ${of}`);
}

function readManifest(text: string): Manifest {
  const manifest = JSON.parse(text) as Manifest;
  requireFields(manifest, MANIFEST, 'The manifest', '');
  requireOnly(manifest, MANIFEST);
  const { plan, directory } = manifest;
  requireFields(plan, PLAN, 'plan');
  requireOnly(plan, PLAN, 'plan.');
  if (plan.width * plan.height > PIXELS) throw new Error(`The plan has more than ${PIXELS / 1e6} megapixels. Export it smaller`);
  if (directory) {
    const rules = { file: TEXT, sha256: SHA256, ...SCOPE };
    requireFields(directory, rules, 'directory');
    requireOnly(directory, rules, 'directory.');
  }
  return manifest;
}

export const digest = (data: Buffer) => createHash('sha256').update(data).digest('hex');

/** The plan on white paper, as Vision takes transparent parts for black. The header must agree with the manifest before anything is unpacked. */
function readPlan(image: Buffer, { width, height }: Manifest['plan']): Pixels {
  if (image.length < 33 || !image.subarray(0, 16).equals(Buffer.from('\x89PNG\r\n\x1a\n\0\0\0\rIHDR', 'latin1'))) throw new Error('plan.file is not a PNG image');
  const size = [image.readUInt32BE(16), image.readUInt32BE(20)];
  if (size[0] !== width || size[1] !== height) throw new Error(`The plan image is ${size.join(' x ')} pixels, not ${width} x ${height}. It is never rescaled`);
  // pngjs limits what it unpacks to the declared size, except in an interlaced image.
  if (image[28] !== 0) throw new Error('plan.file is an interlaced PNG image. Export it without interlacing');
  let data: Buffer;
  try {
    data = PNG.sync.read(image).data;
  } catch (error) {
    throw new Error('plan.file is a damaged PNG image: ' + (error instanceof Error ? error.message : error));
  }
  for (let at = 0; at < data.length; at += 4) {
    const alpha = data[at + 3];
    if (alpha === 255) continue;
    for (let i = at; i < at + 3; i++) data[i] = Math.round(255 - (255 - data[i]) * alpha / 255);
    data[at + 3] = 255;
  }
  return { width, height, data };
}

/** The listing's shops of exactly this scope, each with its place in `records`. */
function readShops(text: string, scope: Scope) {
  const listing = JSON.parse(text) as { records: Shop[] };
  requireFields(listing, LISTING, 'directory.json');
  listing.records.forEach((shop, i) => requireFields(shop, SHOP, `directory.json records[${i}]`));
  const keys = Object.keys(SCOPE) as (keyof Scope)[];
  const shops = listing.records.map((shop, recordIndex) => ({ shop, recordIndex })).filter(({ shop }) => keys.every(key => shop[key] === scope[key]));
  if (!shops.length) throw new Error(`The directory has no record for ${keys.map(key => `${key} ${JSON.stringify(scope[key])}`).join(', ')}`);
  return shops;
}

/** Every shop whose whole name the text repeats, and what that makes of the line. */
export function suggest(text: string, shops: ReturnType<typeof readShops>) {
  const whole = fold(text), matches = shops.flatMap(({ shop: { name_ja, latin_names }, recordIndex }) => {
    const matchedName = [name_ja, ...latin_names].find(name => fold(name) === whole);
    return matchedName === undefined ? [] : [{ recordIndex, name_ja, matchedName }];
  });
  return { status: (['text', 'suggested'] as const)[matches.length] ?? 'ambiguous', matches };
}

/** The manifest without its local paths, and the files that it names, which must match it. */
export async function readInputs(manifestPath: string) {
  const text = await readFile(manifestPath), manifest = readManifest(text.toString()), { floorId } = manifest;
  const open = async (name: 'plan' | 'directory', { file, sha256 }: { file: string; sha256: string }) => {
    const data = await readFile(resolve(dirname(manifestPath), file));
    if (digest(data) !== sha256) throw new Error(`The ${name} file does not match its SHA-256. The file has ${digest(data)}`);
    return data;
  };
  const { file: _plan, ...plan } = manifest.plan;
  const pixels = readPlan(await open('plan', manifest.plan), manifest.plan);
  let directory: Omit<NonNullable<Manifest['directory']>, 'file'> | null = null, shops: ReturnType<typeof readShops> = [];
  if (manifest.directory) {
    const { file: _directory, ...rest } = manifest.directory;
    directory = rest;
    shops = readShops((await open('directory', manifest.directory)).toString(), rest);
  }
  return { manifestSha256: digest(text), floorId, plan, directory, pixels, shops };
}

type Printed = { engine: Reading['engine']; printed: Line[]; arbitration?: Arbitration };
async function readOnce(pixels: Pixels, readText: ReadText): Promise<Printed> {
  const regions = regionsOf(pixels.width, pixels.height), { engine, regions: seen } = await readText(pixels, regions);
  return { engine, printed: joinRegions(regions, seen) };
}
/** One list of lines from several scales. Pieces may be joined to a name of these shops. */
async function readMultiscale(pixels: Pixels, readText: ReadText, shops: ReturnType<typeof readShops>): Promise<Printed> {
  const { engine, passes } = await readScales(pixels, readText);
  const names = shops.flatMap(({ shop: { name_ja, latin_names } }) => [name_ja, ...latin_names]);
  const arbitration = arbitrate(passes, names);
  return { engine: { ...engine, name: `${engine.name}, recomposed lines` }, printed: arbitration.lines, arbitration };
}

/** Write ocr-report.json to a new private directory, with ocr-candidates.json for several scales. The plan and the directory are only read. */
export async function floorOcr(manifestPath: string, readText: ReadText = readTextOffline, { multiscale = false } = {}) {
  const { manifestSha256, floorId, plan, directory, pixels, shops } = await readInputs(manifestPath);
  const { engine, printed, arbitration } = multiscale ? await readMultiscale(pixels, readText, shops) : await readOnce(pixels, readText);
  const lines = printed.map(({ text, box, confidence }, i) => ({ id: `line-${i + 1}`, text, box, confidence, ...suggest(text, shops) }));

  const store = ensurePrivateStore(), parent = join(store, 'out', 'floor-ocr');
  await mkdir(parent, { recursive: true });
  await assertPathWithinStore(store, parent);
  const output = await mkdtemp(join(parent, 'plan-')), report = join(output, 'ocr-report.json');
  const unverified = { geometry_status: 'UNVERIFIED', navigation_use: 'NOT_FOR_ROUTING', routable: false };
  await writeJson(report, {
    floorId, plan, manifestSha256, directory,
    // Swift names the fields in another order each time. Reviews bind to the digest of this file, so the order is fixed here.
    engine: Object.fromEntries(Object.entries(engine).sort(([a], [b]) => a < b ? -1 : 1)),
    ...unverified, lines,
  });
  // The report keeps its shape for floor-ocr-score. What its lines rest on goes into a file of its own.
  if (arbitration) await writeJson(join(output, 'ocr-candidates.json'), {
    format: 'floor-ocr-candidates/1', reportSha256: digest(await readFile(report)), ...unverified,
    // readScales reads 1x, 2x and 3x in this order and leaves out only the last ones.
    readings: arbitration.readings.map(({ pass, text, box, confidence }) => ({ scale: pass + 1, text, box, confidence })),
    decisions: arbitration.decisions.map((decision, i) => ({ lineId: lines[i].id, ...decision })),
  });
  const count = (status: string) => lines.filter(line => line.status === status).length;
  return { output, floorId, lines: lines.length, suggested: count('suggested'), ambiguous: count('ambiguous') };
}
