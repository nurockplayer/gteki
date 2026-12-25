// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors

import { expect, it } from 'vitest';
import { arbitrate, recomposeLines } from '../src/floor-ocr-lines.js';
import type { Line } from '../src/floor-ocr-regions.js';

/** A line that is 20 pixels high and starts 100 pixels from the top, unless `rest` says otherwise. */
const at = (text: string, left: number, width: number, { top = 100, height = 20, confidence = 0.5 } = {}): Line => ({ text, confidence, box: [left, top, width, height] });
const texts = (passes: Line[][], names?: string[]) => recomposeLines(passes, names).map(({ text }) => text);
/** Every line with its reason and the readings it refers to, as scale and text. */
function decided(passes: Line[][], names?: string[]) {
  const { readings, lines, decisions } = arbitrate(passes, names);
  expect(lines).toEqual(recomposeLines(passes, names));
  expect(decisions).toHaveLength(lines.length);
  return lines.map(({ text }, i) => [text, decisions[i].reason, ...decisions[i].readingIndices.map(k => `${readings[k].pass + 1}x ${readings[k].text}`)]);
}

it('gives back a single pass from the top, and nothing for no pass', () => {
  expect(recomposeLines([])).toEqual([]);
  expect(recomposeLines([[at('改札', 300, 40), at('花屋リリー', 100, 100), at('出口', 100, 40, { top: 20 })]]))
    .toEqual([at('出口', 100, 40, { top: 20 }), at('花屋リリー', 100, 100), at('改札', 300, 40)]);
});

it('keeps one reading of a place in its own pixels, without a larger box or a higher confidence', () => {
  const native = at('ミナモ', 100, 60, { confidence: 0.6 });
  expect(recomposeLines([[native], [at('ﾐﾅﾓ', 98, 66, { top: 97, height: 26, confidence: 0.7 })], [at('ミナモ', 102, 57, { top: 101, height: 17 })]])).toEqual([native]);
});

it('keeps small labels that only a closer reading shows', () => {
  expect(texts([[at('花屋リリー', 100, 100)], [at('花屋リリー', 101, 98), at('WC', 104, 12, { top: 126, height: 7 }), at('2F', 230, 10, { top: 104, height: 8 })]]))
    .toEqual(['花屋リリー', '2F', 'WC']);
});

it('settles two spellings of one place by agreement, then by the native reading unless it is clearly weaker', () => {
  const read = (...confidences: [string, number][]) => texts(confidences.map(([text, confidence]) => [at(text, 100, 60, { confidence })]));
  expect(read(['ミナミ', 1], ['ミナモ', 0.5], ['ミナモ', 0.5])).toEqual(['ミナモ']);
  expect(read(['ミナモ', 0.95], ['ミナミ', 1])).toEqual(['ミナモ']);
  expect(read(['ミナミ', 0.3], ['ミナモ', 0.5])).toEqual(['ミナモ']);
  expect(read(['ミナモ', 0.5], ['ミナミ', 0.5], ['ミナソ', 0.5])).toEqual(['ミナモ']);
});

it('does not prefer a cut native reading, but takes no letters that have no room of their own', () => {
  const whole = at('KOTORI', 100, 72), cut = at('KOTOR', 100, 62, { confidence: 1 });
  expect(recomposeLines([[cut], [whole]])).toEqual([whole]);
  expect(recomposeLines([[at('コト', 100, 40, { confidence: 1 })], [at('喫茶コトリ', 60, 100)]])).toEqual([at('喫茶コトリ', 60, 100)]);
  expect(recomposeLines([[cut], [at('KOTORI', 100, 63)]])).toEqual([cut]);
});

it('gives each printed name one reading, also where the same name stands nearby', () => {
  const native = [at('コトリ', 100, 60), at('コトリ', 400, 60), at('コトリ', 100, 60, { top: 124 })];
  expect(recomposeLines([native, [at('コトリ', 103, 58, { top: 103 }), at('コトリ', 101, 60, { top: 126 }), at('コトリ', 401, 60)]], ['コトリ'])).toEqual(native);
});

it('joins pieces that another scale reads as one line, in the box of the pieces', () => {
  const whole = at('Kissa KOTORI', 98, 154, { top: 98, height: 24, confidence: 0.9 });
  const joined = [at('Kissa KOTORI', 100, 150, { top: 99, height: 21, confidence: 0.6 })];
  const pieces = [at('KOTORI', 170, 80, { top: 99, confidence: 0.6 }), at('Kissa', 100, 60, { confidence: 0.8 })];
  expect(recomposeLines([pieces, [whole]])).toEqual(joined);
  // A native line needs no help from pieces.
  expect(recomposeLines([[whole], pieces])).toEqual([whole]);
});

it('joins pieces that spell a whole name of the directory', () => {
  expect(recomposeLines([[at('ＡＢＣ', 175, 40, { confidence: 0.4 }), at('パン工房', 100, 70)]], ['パン工房 abc'])).toEqual([at('パン工房ＡＢＣ', 100, 115, { confidence: 0.4 })]);
  expect(texts([[at('Dean', 100, 40), at('&', 146, 12), at('Kotori', 164, 60)]], ['DEAN & KOTORI'])).toEqual(['Dean & Kotori']);
  // Two scales split the same line in different places.
  expect(texts([[at('喫茶コ', 100, 60), at('トリ', 164, 40)], [at('喫茶', 100, 40), at('コトリ', 144, 60)]], ['喫茶コトリ'])).toEqual(['喫茶コトリ']);
  // Near spellings and parts of a name are no evidence.
  expect(texts([[at('喫茶', 100, 40), at('コトソ', 150, 60)]], ['喫茶コトリ', '喫茶コトソ本店'])).toEqual(['喫茶', 'コトソ']);
});

it('joins the same name in each place where it is printed', () => {
  const pieces = (left: number, top: number) => [at('喫茶', left, 40, { top }), at('コトリ', left + 48, 60, { top })];
  expect(recomposeLines([[...pieces(100, 100), ...pieces(500, 100), ...pieces(100, 130)]], ['喫茶コトリ']).map(({ text, box }) => [text, ...box]))
    .toEqual([['喫茶コトリ', 100, 100, 108, 20], ['喫茶コトリ', 500, 100, 108, 20], ['喫茶コトリ', 100, 130, 108, 20]]);
});

it('joins without a directory only what stands as close as letters do', () => {
  expect(recomposeLines([[at('喫茶', 100, 40), at('KOTORI', 142, 70, { top: 101, height: 19, confidence: 0.3 })]])).toEqual([at('喫茶KOTORI', 100, 112, { confidence: 0.3 })]);
  expect(texts([[at('花屋', 100, 40), at('薬局', 150, 40)]])).toEqual(['花屋', '薬局']);
  expect(texts([[at('花屋', 100, 40), at('薬局', 141, 26, { height: 13, top: 103 })]])).toEqual(['花屋', '薬局']);
  expect(texts([[at('花屋', 100, 40), at('薬局', 141, 40, { top: 106 })]])).toEqual(['花屋', '薬局']);
});

it('joins nothing without a directory where another reading lies across the joint or two pieces claim the next', () => {
  const pieces = [at('喫茶', 100, 40), at('コトリ', 142, 60)];
  expect(texts([pieces])).toEqual(['喫茶コトリ']);
  expect(texts([pieces, [at('茶ユ', 122, 40)]])).toEqual(['喫茶', '茶ユ', 'コトリ']);
  expect(texts([pieces, [at('花屋リリー', 41, 100)]])).toEqual(['花屋リリー', '喫茶', 'コトリ']);
});

it('keeps neighbouring shops apart, even where one reading runs across them', () => {
  const shops = [at('花屋リリー', 100, 100), at('麦の音', 202, 60)], across = at('花屋リリー 麦の音', 100, 162, { confidence: 1 });
  for (const passes of [[shops], [shops, [across]], [[across], shops]]) expect(recomposeLines(passes, ['花屋リリー', '麦の音'])).toEqual(shops);
  // One known name is enough: the rest is another label.
  expect(texts([shops, [across]], ['麦の音'])).toEqual(['花屋リリー', '麦の音']);
  // The name of a third shop consists of the names of the two, and only a whole reading can tell.
  const names = ['花屋リリー', '麦の音', '花屋リリー麦の音'];
  expect(texts([shops], names)).toEqual(['花屋リリー', '麦の音']);
  expect(texts([shops, [across]], names)).toEqual(['花屋リリー 麦の音']);
});

it('joins two broken names side by side to their own shops', () => {
  expect(texts([[at('喫茶', 100, 40), at('コトリ', 146, 60), at('花屋', 212, 40), at('リリー', 258, 60)]], ['喫茶コトリ', '花屋リリー'])).toEqual(['喫茶コトリ', '花屋リリー']);
});

it('leaves a name open when the line may go on or its pieces fit two names', () => {
  const row = [at('喫茶', 100, 40), at('コトリ', 146, 60), at('本店', 212, 40)];
  expect(texts([row], ['喫茶コトリ'])).toEqual(['喫茶', 'コトリ', '本店']);
  expect(texts([row], ['喫茶コトリ', 'コトリ本店'])).toEqual(['喫茶', 'コトリ', '本店']);
  // Nor does it help that one of the two names stands closer together.
  expect(texts([[row[0], row[1], at('本店', 226, 40)]], ['喫茶コトリ', 'コトリ本店'])).toEqual(['喫茶', 'コトリ', '本店']);
  expect(texts([row], ['喫茶コトリ', '喫茶コトリ本店'])).toEqual(['喫茶コトリ本店']);
  expect(texts([row], ['喫茶コトリ', '本店'])).toEqual(['喫茶コトリ', '本店']);
});

it('never makes one number of two', () => {
  expect(texts([[at('101', 100, 34), at('102', 136, 34)], [at('101 102', 100, 70)]])).toEqual(['101', '102']);
  expect(texts([[at('A1', 100, 24), at('A2', 126, 24)], [at('A1 A2', 100, 50)]])).toEqual(['A1', 'A2']);
  expect(texts([[at('10', 100, 24), at('9', 126, 12)]], ['109'])).toEqual(['10', '9']);
  // A number next to a word can be a label of its own, so it takes a whole reading.
  expect(texts([[at('出口', 100, 40), at('35', 141, 24)]])).toEqual(['出口', '35']);
  expect(texts([[at('出口', 100, 40), at('35', 141, 24)], [at('出口35', 100, 65)]])).toEqual(['出口35']);
});

it('joins nothing whose letters are in dispute', () => {
  const pieces = [at('喫茶', 100, 40), at('コトリ', 142, 60)], names = ['喫茶コトリ'];
  // A whole line that spells the pieces in another way, then one piece with two spellings.
  expect(texts([pieces, [at('喫茶コトソ', 100, 102)]], names)).toEqual(['喫茶', 'コトリ']);
  expect(texts([pieces, [at('喫茶', 100, 40), at('コトソ', 142, 60)]], names)).toEqual(['喫茶', 'コトリ']);
  // More scales settle it.
  expect(texts([pieces, pieces, [at('喫茶コトソ', 100, 102)]], names)).toEqual(['喫茶コトリ']);
  expect(texts([pieces, [at('喫茶コトソ', 100, 102)], [at('喫茶コトソ', 100, 102)]])).toEqual(['喫茶コトソ']);
  // A scrap of the line does not outweigh a reading of all of it.
  expect(texts([[at('トソ', 162, 40, { confidence: 1 })], [at('喫茶コトリ', 100, 102)]])).toEqual(['喫茶コトリ']);
});

it('joins nothing across another label, a column or a row', () => {
  const pieces = [at('喫茶', 100, 40), at('コトリ', 162, 60)], names = ['喫茶コトリ'];
  expect(texts([pieces], names)).toEqual(['喫茶コトリ']);
  expect(texts([[...pieces, at('B1', 144, 14, { top: 104, height: 12 })], [at('喫茶コトリ', 100, 122)]], names)).toEqual(['喫茶', 'コトリ', 'B1']);
  const far = [at('喫茶', 100, 40), at('コトリ', 180, 60)];
  expect(texts([far, [at('喫茶 コトリ', 100, 140)]], names)).toEqual(['喫茶', 'コトリ']);
  expect(texts([[at('喫茶', 100, 40), at('コトリ', 100, 60, { top: 121 })]], names)).toEqual(['喫茶', 'コトリ']);
  expect(texts([[at('喫茶', 100, 40), at('コトリ', 141, 60, { top: 111 })]], names)).toEqual(['喫茶', 'コトリ']);
});

it('keeps a known shop that the native pass read when a longer line covers it', () => {
  const shop = at('コトリ', 100, 60), longer = at('コトリ 東口', 100, 120);
  expect(texts([[shop], [longer]], ['コトリ'])).toEqual(['コトリ', 'コトリ 東口']);
  expect(texts([[shop], [longer]])).toEqual(['コトリ 東口']);
  expect(texts([[longer], [shop]], ['コトリ'])).toEqual(['コトリ 東口']);
});

it('leaves vertical lines whole and joins nothing to them', () => {
  const column = at('喫茶', 100, 20, { height: 40 }), next = at('コトリ', 100, 20, { top: 141, height: 60 }), beside = at('花屋', 121, 20, { height: 40 });
  expect(recomposeLines([[column, beside, next]], ['喫茶コトリ', '喫茶花屋'])).toEqual([column, beside, next]);
  const whole = at('喫茶コトリ', 100, 20, { height: 101 });
  expect(recomposeLines([[column, next], [whole]])).toEqual([whole]);
});

it('gives the same lines for any order inside a pass and any order of names, and changes no input', () => {
  const passes = [
    [at('喫茶', 100, 40), at('コトリ', 146, 60), at('花屋', 300, 40), at('薬', 341, 20), at('ミナモ', 100, 60, { top: 200 })],
    [at('喫茶コ', 100, 62), at('トリ', 166, 40), at('ミナミ', 100, 60, { top: 200 }), at('ミナソ', 100, 60, { top: 200 }), at('WC', 500, 12, { height: 7 })],
  ], names = ['花屋', '喫茶コトリ', 'コトリ本店'], before = structuredClone({ passes, names });
  const lines = recomposeLines(passes, names);
  expect({ passes, names }).toEqual(before);
  expect(recomposeLines(passes.map(pass => pass.toReversed()), names.toReversed())).toEqual(lines);
  const inputs = new Set<unknown>(passes.flat().flatMap(line => [line, line.box]));
  expect(lines.some(line => inputs.has(line) || inputs.has(line.box))).toBe(false);
  for (const { box: [left, top, width, height] } of lines) expect(left >= 100 && top >= 100 && left + width <= 512 && top + height <= 220).toBe(true);
});

/** The passes with `dissent` in place of the reading of one scale. */
const except = (scale: number, common: Line[], dissent: Line[]) => [1, 2, 3].map(other => other === scale ? dissent : common);

it.each([1, 2, 3])('keeps a line that two scales read whole when %ix splits off the name of a shop (#2415)', scale => {
  const line = (text: string, left: number, width: number) => at(text, left, width, { top: 48, height: 16, confidence: 1 });
  const whole = line('コトリ 本店', 16, 84), pieces = [line('コトリ', 16, 48), line('本店', 68, 32)];
  expect(recomposeLines(except(scale, [whole], pieces), ['コトリ'])).toEqual([whole]);
  expect(decided(except(scale, [whole], pieces), ['コトリ'])[0].slice(0, 2)).toEqual(['コトリ 本店', 'agreement']);
  expect(arbitrate(except(scale, [whole], pieces), ['コトリ']).decisions[0].readingIndices).toEqual([0, 1, 2, 3]);
  // Nor does the name alone, a second copy of the pieces or a scale that reads both ways count for more.
  expect(texts(except(scale, [whole], [pieces[0]]), ['コトリ'])).toEqual(['コトリ 本店']);
  expect(texts(except(scale, [whole], [...pieces, line('コトリ', 17, 47), line('本店', 69, 31)]), ['コトリ'])).toEqual(['コトリ 本店']);
  expect(texts(except(scale, [whole], pieces).map((pass, i) => i === scale % 3 ? [whole, ...pieces] : pass), ['コトリ'])).toEqual(['コトリ 本店']);
});

it('lets the name of a shop part a line that only one scale reads whole', () => {
  const whole = at('コトリ 本店', 100, 100), pieces = [at('コトリ', 100, 60), at('本店', 165, 35)];
  expect(decided([[whole], pieces], ['コトリ'])).toEqual([['コトリ', 'directory', '1x コトリ 本店', '2x コトリ'], ['本店', 'tie', '1x コトリ 本店', '2x 本店']]);
  expect(decided([[whole], pieces, pieces], ['コトリ'])).toEqual([
    ['コトリ', 'agreement', '1x コトリ 本店', '2x コトリ', '3x コトリ'], ['本店', 'agreement', '1x コトリ 本店', '2x 本店', '3x 本店'],
  ]);
});

it.each([1, 2, 3])('keeps two listed shops, two numbers and far labels apart when only %ix reads them apart', scale => {
  const apart = (first: string, second: string, names: string[], gap = 4) =>
    texts(except(scale, [at(`${first} ${second}`, 100, 120 + gap)], [at(first, 100, 60), at(second, 160 + gap, 60)]), names);
  expect(apart('コトリ', 'リリー', ['コトリ', 'リリー'])).toEqual(['コトリ', 'リリー']);
  expect(apart('コトリ', 'コトリ', ['コトリ'])).toEqual(['コトリ', 'コトリ']);
  expect(apart('101', '102', [])).toEqual(['101', '102']);
  expect(apart('花屋店', '薬局店', [], 30)).toEqual(['花屋店', '薬局店']);
  expect(apart('花屋店', '薬局店', [])).toEqual(['花屋店 薬局店']);
});

it.each([1, 2, 3])('keeps labels apart that two scales read apart, whatever %ix reads across them', scale => {
  const pieces = [at('花屋', 100, 40), at('薬局', 150, 40)], across = at('花屋 薬局', 100, 90, { confidence: 1 });
  expect(texts(except(scale, pieces, [across]))).toEqual(['花屋', '薬局']);
  expect(texts(except(scale, pieces, [across]), ['花屋薬局'])).toEqual(['花屋 薬局']);
  expect(decided(except(scale, pieces, [across])).map(([, reason, ...readings]) => [reason, readings.length])).toEqual([['agreement', 3], ['agreement', 3]]);
});

it('counts two scales that agree with each other, also where only one of them fits the box of the first', () => {
  const passes = [[at('ミナミ', 100, 60, { confidence: 1 })], [at('ミナモ', 96, 68)], [at('ミナモ', 89, 79)]];
  expect(decided(passes)).toEqual([['ミナモ', 'agreement', '1x ミナミ', '2x ミナモ', '3x ミナモ']]);
});

it('keeps a shop that two scales read beside a longer line that one scale reads', () => {
  const shop = at('コトリ', 100, 60), longer = at('コトリ 東口', 100, 120);
  expect(decided([[longer], [shop], [shop]], ['コトリ'])).toEqual([
    ['コトリ', 'agreement', '1x コトリ 東口', '2x コトリ', '3x コトリ'], ['コトリ 東口', 'tie', '1x コトリ 東口', '2x コトリ', '3x コトリ'],
  ]);
});

const KISSA = at('喫茶', 100, 40), KOTORI = at('コトリ', 146, 60), WHOLE = at('喫茶コトリ', 100, 106);
it.each<[string, Line[][], string[], string[][]]>([
  ['one reading', [[KISSA]], [], [['喫茶', 'single', '1x 喫茶']]],
  ['a third reading that is surer than two that agree', [[KISSA], [at('喫荼', 100, 40, { confidence: 1 })], [KISSA]], [], [['喫茶', 'agreement', '1x 喫茶', '2x 喫荼', '3x 喫茶']]],
  ['a clearly surer reading', [[KISSA], [at('喫荼', 100, 40, { confidence: 0.9 })]], [], [['喫荼', 'confidence', '1x 喫茶', '2x 喫荼']]],
  ['two readings that are about as sure', [[KISSA], [at('喫荼', 100, 40, { confidence: 0.6 })]], [], [['喫茶', 'tie', '1x 喫茶', '2x 喫荼']]],
  ['a cut reading', [[at('KOTOR', 100, 62)], [at('KOTORI', 100, 72)]], [], [['KOTORI', 'whole', '1x KOTOR', '2x KOTORI']]],
  ['fragments', [[KISSA, KOTORI], [WHOLE]], [], [['喫茶コトリ', 'whole', '1x 喫茶', '1x コトリ', '2x 喫茶コトリ']]],
  ['fragments with a listed name in a longer listed name', [[KISSA, KOTORI], [WHOLE]], ['コトリ', '喫茶コトリ'], [['喫茶コトリ', 'directory', '1x 喫茶', '1x コトリ', '2x 喫茶コトリ']]],
  ['fragments that only the directory joins', [[KISSA, KOTORI]], ['喫茶コトリ'], [['喫茶コトリ', 'directory', '1x 喫茶', '1x コトリ']]],
  ['fragments that stand close', [[KISSA, at('コトリ', 142, 60)]], [], [['喫茶コトリ', 'joined', '1x 喫茶', '1x コトリ']]],
  ['a reading across the joint', [[KISSA, at('コトリ', 142, 60)], [at('茶ユ', 122, 40)]], [], [
    ['喫茶', 'tie', '1x 喫茶', '2x 茶ユ'], ['茶ユ', 'tie', '1x 喫茶', '1x コトリ', '2x 茶ユ'], ['コトリ', 'tie', '1x コトリ', '2x 茶ユ'],
  ]],
  ['a whole line with other letters', [[KISSA, KOTORI], [at('喫茶コトソ', 100, 106)]], [], [['喫茶', 'tie', '1x 喫茶', '2x 喫茶コトソ'], ['コトリ', 'tie', '1x コトリ', '2x 喫茶コトソ']]],
  ['fragments that are clearly less sure and read other letters', [[at('喫茶コトソ', 100, 106, { confidence: 0.9 })], [KISSA, KOTORI]], [], [['喫茶コトソ', 'confidence', '1x 喫茶コトソ', '2x 喫茶', '2x コトリ']]],
  ['a label of its own under a longer line', [[at('花屋リリー', 100, 100)], [KISSA]], [], [['喫茶', 'tie', '1x 花屋リリー', '2x 喫茶'], ['花屋リリー', 'tie', '1x 花屋リリー', '2x 喫茶']]],
])('says what decided about %s, with the readings on both sides', (_, passes, names, lines) => {
  expect(decided(passes, names)).toEqual(lines);
});

it('refers only to the readings of the same place where a label is printed more than once', () => {
  const [near, far, below] = [at('コトリ', 100, 60), at('コトリ', 170, 60), at('コトリ', 100, 60, { top: 130 })];
  const { readings, decisions } = arbitrate([[below, far, near], [far, near], [near, at('コトソ', 170, 60)]]);
  expect(decisions.map(({ reason, readingIndices }) => [reason, readingIndices.map(k => [readings[k].pass, ...readings[k].box.slice(0, 2)])])).toEqual([
    ['agreement', [[0, 100, 100], [1, 100, 100], [2, 100, 100]]], ['agreement', [[0, 170, 100], [1, 170, 100], [2, 170, 100]]], ['single', [[0, 100, 130]]],
  ]);
});

it('lists every reading once, by scale and place, and decides the same for any order of them', () => {
  const passes = [
    [KISSA, KOTORI, at('花屋', 300, 40), at('薬', 341, 20), at('ミナモ', 100, 60, { top: 200 }), at('ミナモ', 100, 60, { top: 200 })],
    [WHOLE, at('ミナミ', 100, 60, { top: 200 }), at('花屋 薬', 300, 61), at('WC', 500, 12, { height: 7 })], [at('喫茶コ', 100, 62), at('トリ', 166, 40), at('屋薬', 320, 40)],
  ], names = ['花屋', 'コトリ', '喫茶コトリ', '薬'], result = arbitrate(passes, names);
  expect(result.readings.map(({ pass, text }) => `${pass + 1}x ${text}`)).toEqual([
    '1x 喫茶', '1x コトリ', '1x 花屋', '1x 薬', '1x ミナモ', '1x ミナモ', '2x 喫茶コトリ', '2x 花屋 薬', '2x WC', '2x ミナミ', '3x 喫茶コ', '3x トリ', '3x 屋薬',
  ]);
  expect(arbitrate(passes.map(pass => pass.toReversed()), names.toReversed())).toEqual(result);
  for (const { readingIndices } of result.decisions) {
    expect(readingIndices.length).toBeGreaterThan(0);
    expect(readingIndices).toEqual([...new Set(readingIndices)].sort((a, b) => a - b));
    expect(readingIndices.every(k => k in result.readings)).toBe(true);
  }
});
