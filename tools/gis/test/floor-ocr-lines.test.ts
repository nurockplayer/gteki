// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors

import { expect, it } from 'vitest';
import { recomposeLines } from '../src/floor-ocr-lines.js';
import type { Line } from '../src/floor-ocr-regions.js';

/** A line that is 20 pixels high and starts 100 pixels from the top, unless `rest` says otherwise. */
const at = (text: string, left: number, width: number, { top = 100, height = 20, confidence = 0.5 } = {}): Line => ({ text, confidence, box: [left, top, width, height] });
const texts = (passes: Line[][], names?: string[]) => recomposeLines(passes, names).map(({ text }) => text);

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
