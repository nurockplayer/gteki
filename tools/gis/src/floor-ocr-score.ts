// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors

// Compares one ocr-report.json with the lines that a person transcribed from the same plan without seeing it. The result
// says how well this plan was read. It confirms no shop, position or route, and no engine runs here.

import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { assertPathWithinStore, ensurePrivateStore, writeJson } from './common.js';
import { digest, LIST, OBJECT, readInputs, requireFields, requireOnly, suggest, TEXT, type Rule } from './floor-ocr.js';
import { fold, type Box } from './floor-ocr-regions.js';
import { scoreHtml } from './floor-ocr-score-html.js';
import { MIN_IOU, pairBoxes } from './floor-ocr-score-pairs.js';

type Inputs = Awaited<ReturnType<typeof readInputs>>;
interface Label { id: string; text: string; box: Box; records: number[] | null }
interface Truth { edition: string; area: Box; lines: Label[]; attested: { blind: true; complete: true } }
export interface Reading { id: string; text: string; box: Box; confidence: number; status: string; matches: { recordIndex: number }[] }
interface Report { engine: { name: string; revision: number; languages: string[] }; lines: Reading[] }

const exactly = (value: unknown): Rule => [JSON.stringify(value), other => other === value];
export const MARKERS = { geometry_status: 'UNVERIFIED', navigation_use: 'NOT_FOR_ROUTING', routable: false } as const;
const MARKED = { geometry_status: exactly(MARKERS.geometry_status), navigation_use: exactly(MARKERS.navigation_use), routable: exactly(MARKERS.routable) };
const STATED: Rule = ['true, as stated by the person who made it', value => value === true];
const ENGINE = {
  name: TEXT, revision: ['a number', Number.isFinite] as Rule,
  languages: ['a list of languages', value => Array.isArray(value) && value.every(TEXT[1])] as Rule,
};

const inside = ([left, top, width, height]: Box, [x, y, w, h]: Box) => left >= x && top >= y && left + width <= x + w && top + height <= y + h;
const boxIn = (outer: Box, name: string): Rule => [`[left, top, width, height] in whole pixels inside the ${name}`,
  value => Array.isArray(value) && value.length === 4 && value.every(Number.isInteger) && value[2] > 0 && value[3] > 0 && inside(value as Box, outer)];

/** What both files must repeat from the manifest, letter for letter. */
const boundTo = (inputs: Inputs) => Object.fromEntries((['manifestSha256', 'floorId', 'plan', 'directory'] as const)
  .map((key): [string, Rule] => [key, ['the same as in this ocr.json. The file belongs to another or an older manifest', value => isDeepStrictEqual(value, inputs[key])]]));

/** Exactly the fields of the rules. */
function requireExactly(value: unknown, rules: Record<string, Rule>, name: string, file = name): void {
  requireFields(value, rules, name);
  requireOnly(value as object, rules, name + '.', file);
}
function requireDistinct(values: string[], file: string, what: string): void {
  const again = values.findIndex((value, i) => values.indexOf(value) !== i);
  if (again >= 0) throw new Error(`${file} lines[${again}] has the same ${what} as an earlier line`);
}
/** Refuses a folder of this computer in words that the score repeats. Web addresses are fine. The review page has the same test. */
export function requireNoFolder(value: unknown, name: string): void {
  JSON.stringify(value, (_, text) => {
    if (typeof text === 'string' && /(?:^|[\s"'(（「:：=,，、])(?:file:\/\/|~[\\/]|[a-z]:[\\/]|\\\\|[\\/][^\\/\s]+[\\/])/i.test(text.replace(/https?:\/\/\S*/gi, ''))) {
      throw new Error(`${name} names a folder of this computer. Describe it without the path`);
    }
    return text;
  });
}

/** The parsed file and its digest. A problem never quotes the file, as it holds the words of a private plan. */
export async function readFileJson(path: string, name: string) {
  const data = await readFile(path);
  try {
    return { sha256: digest(data), value: JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(data)) as unknown };
  } catch {
    throw new Error(`${name} is not valid JSON`);
  }
}

function readTruth(value: unknown, inputs: Inputs): Truth {
  const file = 'truth.json', { width, height } = inputs.plan, truth = value as Truth, listed = new Set(inputs.shops.map(({ recordIndex }) => recordIndex));
  requireExactly(value, {
    format: exactly('floor-ocr-truth/1'), status: ['"final". A draft gives no score', status => status === 'final'], ...boundTo(inputs),
    edition: TEXT, area: boxIn([0, 0, width, height], 'plan'), lines: LIST, attested: OBJECT, ...MARKED,
  }, file);
  requireExactly(truth.attested, { blind: STATED, complete: STATED }, `${file}.attested`, file);
  requireNoFolder(truth.edition, `${file}.edition`);
  const label = {
    id: TEXT, text: TEXT, box: boxIn(truth.area, 'area'),
    records: ['null, or a list of different record numbers of this station, store, building and floor',
      records => records === null || Array.isArray(records) && new Set(records).size === records.length && records.every(record => listed.has(record))] as Rule,
  };
  truth.lines.forEach((line, i) => requireExactly(line, label, `${file}.lines[${i}]`, file));
  requireDistinct(truth.lines.map(({ id }) => id), file, 'id');
  requireDistinct(truth.lines.map(({ box }) => box.join()), file, 'box');
  return truth;
}

export function readReport(value: unknown, inputs: Inputs): Report {
  const file = 'ocr-report.json', { width, height } = inputs.plan, report = value as Report;
  requireExactly(value, { ...boundTo(inputs), engine: OBJECT, ...MARKED, lines: LIST }, file);
  // Engines may describe themselves with more fields.
  requireFields(report.engine, ENGINE, `${file}.engine`);
  requireNoFolder(report.engine, `${file}.engine`);
  const reading = {
    id: TEXT, text: TEXT, box: boxIn([0, 0, width, height], 'plan'),
    confidence: ['a number from 0 to 1', confidence => typeof confidence === 'number' && confidence >= 0 && confidence <= 1] as Rule,
  };
  report.lines.forEach((line, i) => {
    const name = `${file}.lines[${i}]`;
    requireFields(line, reading, name);
    const { status, matches } = suggest(line.text, inputs.shops);
    requireExactly(line, {
      ...reading,
      // In any order. No two of the expected records are equal, so a repeated one leaves another out.
      matches: ['every record of this scope with the name in the line, and no other',
        found => Array.isArray(found) && found.length === matches.length && matches.every(match => found.some(other => isDeepStrictEqual(other, match)))],
      status: exactly(status),
    }, name, file);
  });
  requireDistinct(report.lines.map(({ id }) => id), file, 'id');
  return report;
}

/** How many letters to change, drop or add to turn one text into the other. */
function distance(a: string[], b: string[]): number {
  let row = [0, ...b.map((_, i) => i + 1)];
  a.forEach((letter, i) => {
    const next = [i + 1];
    b.forEach((other, j) => next.push(Math.min(row[j] + (letter === other ? 0 : 1), row[j + 1] + 1, next[j] + 1)));
    row = next;
  });
  return row.at(-1)!;
}
const letters = (text: string) => [...fold(text)];

type ShopResult = 'correct' | 'false' | 'one-of-several' | 'candidates-same' | 'candidates-partial' | 'candidates-wrong' | 'missed';
/** What the suggested records are worth against those a person accepts. Null: no record on either side. */
function shopResult(accepted: number[] | null, suggested: number[]): ShopResult | null {
  const right = accepted ?? [], hits = suggested.filter(record => right.includes(record)).length;
  if (!suggested.length) return right.length ? 'missed' : null;
  if (suggested.length === 1) return !hits ? 'false' : right.length === 1 ? 'correct' : 'one-of-several';
  return !hits ? 'candidates-wrong' : hits === suggested.length && hits === right.length ? 'candidates-same' : 'candidates-partial';
}

const rate = (count: number, of: number) => ({ count, of, rate: of ? count / of : null });
/** From the top, then from the left. Lines in the same box keep the order of their ids, so the order of a file plays no part. */
const inOrder = <Line extends { id: string; box: Box }>(lines: Line[]) => lines.toSorted((a, b) =>
  a.box[1] - b.box[1] || a.box[0] - b.box[0] || a.box[3] - b.box[3] || a.box[2] - b.box[2] || (a.id < b.id ? -1 : 1));

function compare({ area, lines }: Truth, report: Report) {
  const labels = inOrder(lines).map(({ id, text, box, records }) => ({ id, text, box, records }));
  const all = inOrder(report.lines).map(({ id, text, box, confidence, status, matches }) => ({ id, text, box, confidence, status, records: matches.map(({ recordIndex }) => recordIndex).toSorted((a, b) => a - b) }));
  const readings = all.filter(({ box }) => inside(box, area));
  const touching = all.filter(({ box: [x, y, w, h] }) => x < area[0] + area[2] && x + w > area[0] && y < area[1] + area[3] && y + h > area[1]);

  const places = pairBoxes(labels.map(({ box }) => box), readings.map(({ box }) => box));
  const pairs = places.map(({ truth: t, reading: r, iou }) => {
    const truth = labels[t], reading = readings[r], characterErrors = distance(letters(truth.text), letters(reading.text));
    return { truth, reading, iou, text: truth.text === reading.text ? 'same' : characterErrors ? 'different' : 'equivalent', characterErrors, shop: shopResult(truth.records, reading.records) };
  });
  const pairedTruth = new Set(places.map(({ truth }) => truth)), pairedReading = new Set(places.map(({ reading }) => reading));
  const missed = labels.filter((_, i) => !pairedTruth.has(i)).map(truth => ({ truth, characterErrors: letters(truth.text).length, shop: shopResult(truth.records, []) }));
  const extra = readings.filter((_, i) => !pairedReading.has(i)).map(reading => ({ reading, characterErrors: letters(reading.text).length, shop: shopResult(null, reading.records) }));

  const exactRaw = pairs.filter(({ text }) => text === 'same').length, exactNormalized = pairs.filter(({ text }) => text !== 'different').length;
  const errors = (rows: { characterErrors: number }[]) => rows.reduce((sum, { characterErrors }) => sum + characterErrors, 0);
  const inPairs = errors(pairs), missedLetters = errors(missed), extraLetters = errors(extra);
  const results = [...pairs, ...missed, ...extra].map(({ shop }) => shop), count = (result: ShopResult) => results.filter(found => found === result).length;
  const unique = labels.filter(({ records }) => records?.length === 1).length, ambiguous = labels.filter(({ records }) => records && records.length > 1).length;
  const suggested = readings.filter(({ status }) => status === 'suggested').length, correct = count('correct');
  /** Labels with this many accepted records, none of which was offered. A wrong suggestion in the place of a shop counts here too. */
  const unnamed = (fits: (accepted: number) => boolean) => [...pairs, ...missed]
    .filter(({ truth: { records }, shop }) => records && fits(records.length) && (shop === 'missed' || shop === 'false' || shop === 'candidates-wrong')).length;
  return {
    lines: {
      references: labels.length, predictions: readings.length, matched: pairs.length, missed: missed.length, extra: extra.length,
      outside: all.length - touching.length, crossing: touching.length - readings.length, exactRaw, exactNormalized,
      precision: rate(pairs.length, readings.length), recall: rate(pairs.length, labels.length), f1: rate(2 * pairs.length, labels.length + readings.length),
      exactOfAll: rate(exactNormalized, labels.length), exactOfMatched: rate(exactNormalized, pairs.length),
    },
    characters: { inPairs, missed: missedLetters, extra: extraLetters, errorRate: rate(inPairs + missedLetters + extraLetters, labels.reduce((sum, { text }) => sum + letters(text).length, 0)) },
    shops: {
      references: { unique, ambiguous, unlisted: labels.filter(({ records }) => records?.length === 0).length },
      suggested, correct, falseSuggestions: count('false'), suggestedForAmbiguous: count('one-of-several'),
      precision: rate(correct, suggested), recall: rate(correct, unique),
      candidateSets: { total: readings.filter(({ status }) => status === 'ambiguous').length, same: count('candidates-same'), partial: count('candidates-partial'), wrong: count('candidates-wrong') },
      missed: { unique: unnamed(accepted => accepted === 1), ambiguous: unnamed(accepted => accepted > 1) },
    },
    pairs, missed, extra,
  };
}

async function readScore(manifestPath: string, truthPath: string, reportPath: string) {
  const inputs = await readInputs(manifestPath), { floorId, plan, directory, manifestSha256 } = inputs;
  requireNoFolder([plan.source, plan.credit, plan.license], 'The source, credit or license in ocr.json');
  const truthFile = await readFileJson(truthPath, 'truth.json'), truth = readTruth(truthFile.value, inputs);
  const reportFile = await readFileJson(reportPath, 'ocr-report.json'), report = readReport(reportFile.value, inputs);
  return {
    format: 'floor-ocr-score/1', floorId, plan, directory, edition: truth.edition, area: truth.area,
    attested: { ...truth.attested, basis: 'STATED_BY_ANNOTATOR_NOT_VERIFIED' }, engine: report.engine, ...MARKERS,
    inputs: { manifestSha256, truthSha256: truthFile.sha256, reportSha256: reportFile.sha256, planSha256: plan.sha256, directorySha256: directory?.sha256 ?? null },
    method: {
      minIou: MIN_IOU, pairing: 'One to one by box only: the most pairs, then the largest total overlap',
      normalization: 'NFKC, without white space, upper case then lower case. Letters are Unicode code points',
    },
    ...compare(truth, report),
  };
}
export type Score = Awaited<ReturnType<typeof readScore>>;

/** Write score.json and score.html to a new private directory. All inputs are only read. */
export async function floorOcrScore(manifestPath: string, truthPath: string, reportPath: string) {
  const score = await readScore(manifestPath, truthPath, reportPath), page = scoreHtml(score);
  const store = ensurePrivateStore(), parent = join(store, 'out', 'floor-ocr-score');
  await mkdir(parent, { recursive: true });
  await assertPathWithinStore(store, parent);
  const output = await mkdtemp(join(parent, 'score-'));
  await writeJson(join(output, 'score.json'), score);
  await writeFile(join(output, 'score.html'), page);
  const { references, predictions, matched, missed, extra, outside, crossing, exactRaw, exactNormalized } = score.lines, { suggested, correct, falseSuggestions, missed: unnamed } = score.shops;
  return {
    output, references, predictions, matched, missed, extra, outside, crossing, exactRaw, exactNormalized,
    suggested, correctShops: correct, falseSuggestions, missedShops: unnamed.unique + unnamed.ambiguous,
  };
}
