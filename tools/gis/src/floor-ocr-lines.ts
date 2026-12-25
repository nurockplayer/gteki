// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors

// Makes one list of printed lines from several readings of the same plan at different scales. Every letter comes from a
// reading. Where the readings leave a doubt, the pieces stay as they were read.

import { fold, type Box, type Line } from './floor-ocr-regions.js';
import { MIN_IOU, overlap } from './floor-ocr-score-pairs.js';

// Gaps in line heights. Letters of one word stand closer than TIGHT. A gap above WIDE, more than one full-width space,
// parts two labels whatever else speaks for one line. Boxes of neighbouring pieces can overlap by OVERLAP.
const TIGHT = 0.15, WIDE = 1.25, OVERLAP = 0.25;
/** How much higher a confidence must be to count against the native reading. */
const CLEAR = 0.15;

/**
 * What decided about a line: its only observation, more scales, more of the line than fragments show, a name of the
 * directory, pieces that stand close, a clearly higher confidence, or nothing, so that it stays as it was read. Where
 * several of them bear on one line, the last in this order is given.
 */
const REASONS = ['single', 'agreement', 'whole', 'directory', 'joined', 'confidence', 'tie'] as const;
type Reason = typeof REASONS[number];

type Reading = Line & { pass: number };
/** A reading and its place in the list of all of them. */
type Listed = Reading & { index: number };
/** The readings of all passes, the lines made of them and, for each line, why and by which readings, rivals included. */
export interface Arbitration { readings: Reading[]; lines: Line[]; decisions: { reason: Reason; readingIndices: number[] }[] }

/** One place with print: the line that stands for it, its folded text, how many passes read that text there and which, and the pass of the line. */
interface Place { line: Line; text: string; votes: number; scales: Set<number>; pass: number; disputed: boolean; reason: Reason; evidence: Set<number> }

const compare = (a: string | number, b: string | number) => a < b ? -1 : a > b ? 1 : 0;
/** From the top, then from the left. Only equal lines are left in the order they came in. */
const inOrder = <L extends Line>(lines: L[]) => lines.toSorted(({ box: a, ...one }, { box: b, ...other }) =>
  a[1] - b[1] || a[0] - b[0] || a[3] - b[3] || a[2] - b[2] || compare(one.text, other.text) || other.confidence - one.confidence);

const long = ({ box }: Line) => Math.max(box[2], box[3]);
const centreIn = ([x, y, w, h]: Box, [left, top, width, height]: Box) => x + w / 2 >= left && x + w / 2 <= left + width && y + h / 2 >= top && y + h / 2 <= top + height;
function union(boxes: Box[]): Box {
  const left = Math.min(...boxes.map(box => box[0])), top = Math.min(...boxes.map(box => box[1]));
  return [left, top, Math.max(...boxes.map(box => box[0] + box[2])) - left, Math.max(...boxes.map(box => box[1] + box[3])) - top];
}

/** Whether two passes read the same print: the same letters around the same middle, or boxes that end at the same letters. */
function samePlace({ text, box: a }: Line, { text: other, box: b }: Line): boolean {
  if (fold(text) === fold(other) && centreIn(a, b) && centreIn(b, a)) return true;
  const room = Math.min(a[2], a[3], b[2], b[3]) / 2;
  return overlap(a, b) >= MIN_IOU && [0, 1].every(axis => Math.abs(a[axis] - b[axis]) <= room && Math.abs(a[axis] + a[axis + 2] - b[axis] - b[axis + 2]) <= room);
}

/** Whether `line` reads all of `other` and more, and is longer by room for at least half of the further letters. */
function fuller(line: Line, other: Line): boolean {
  const all = fold(line.text), some = fold(other.text);
  return all.length > some.length && all.includes(some) && long(line) - long(other) >= long(line) * (1 - some.length / all.length) / 2;
}

type Voted = Pick<Place, 'line' | 'votes'>;
/** What speaks for one reading of some print against another one. */
const against = (a: Voted, b: Voted): Reason => a.votes > b.votes ? 'agreement' : a.line.confidence > b.line.confidence + CLEAR ? 'confidence' : 'tie';
/** Adds to a place what else bears on it. */
function weigh(place: Place, reason: Reason, evidence: Iterable<number>): void {
  if (REASONS.indexOf(reason) > REASONS.indexOf(place.reason)) place.reason = reason;
  for (const index of evidence) place.evidence.add(index);
}

/** The text that most passes agree on. Without a majority a cut reading gives way to a fuller one, and the first pass stays unless a later one is clearly surer. */
function settle(readings: Listed[]): Place {
  const surer = (best: Listed, next: Listed) => next.confidence > best.confidence + CLEAR ? next : best;
  const spellings = [...Map.groupBy(readings, ({ text }) => fold(text))].map(([text, same]) => ({ text, votes: same.length, line: same.reduce(surer), same }));
  const best = spellings.reduce((a, b) => {
    if (a.votes !== b.votes) return a.votes > b.votes ? a : b;
    if (fuller(a.line, b.line) || fuller(b.line, a.line)) return fuller(a.line, b.line) ? a : b;
    return surer(a.line, b.line) === a.line ? a : b;
  });
  const { text, votes, line, same } = best, others = spellings.filter(other => other !== best);
  const place: Place = {
    text, votes, line, pass: line.pass, scales: new Set(same.map(({ pass }) => pass)), reason: votes > 1 ? 'agreement' : 'single', evidence: new Set(readings.map(({ index }) => index)),
    disputed: others.some(other => other.votes >= votes && !fuller(line, other.line)),
  };
  for (const other of others) weigh(place, other.votes === votes && fuller(line, other.line) ? 'whole' : against(best, other), []);
  return place;
}

/** Every place once. A reading belongs to one place and a place has one reading of each pass, those that overlap most first. */
function placesOf(readings: Listed[]): Place[] {
  const places: Listed[][] = [];
  for (const lines of Map.groupBy(readings, ({ pass }) => pass).values()) {
    const free = new Set(lines), open = new Set(places);
    const pairs = places.flatMap(place => lines.flatMap(line => {
      const again = place.filter(reading => samePlace(reading, line));
      return again.length ? [{ place, line, iou: Math.max(...again.map(({ box }) => overlap(box, line.box))) }] : [];
    }));
    for (const { place, line } of pairs.sort((a, b) => b.iou - a.iou)) if (open.has(place) && free.has(line)) {
      place.push(line);
      open.delete(place);
      free.delete(line);
    }
    for (const line of free) places.push([line]);
  }
  return places.map(settle);
}

const upright = ({ text, box: [, , width, height] }: Line) => [...text].length > 1 && height > 1.5 * width;
/** Whether two boxes stand in one row: about as high, and level at the top, the middle or the bottom. */
function sameRow(a: Box, b: Box, alike = 0.6): boolean {
  const high = Math.max(a[3], b[3]);
  return Math.min(a[3], b[3]) >= alike * high && Math.abs(a[1] + a[3] / 2 - b[1] - b[3] / 2) <= high * (1 - alike) / 2;
}
/** From the end of one box to the start of the next, in line heights. */
const gap = (a: Place, b: Place) => (b.line.box[0] - a.line.box[0] - a.line.box[2]) / Math.max(a.line.box[3], b.line.box[3]);
const follows = (a: Place, b: Place, reach: number, alike?: number) => b.line.box[0] > a.line.box[0] && gap(a, b) >= -OVERLAP && gap(a, b) <= reach
  && !upright(a.line) && !upright(b.line) && sameRow(a.line.box, b.line.box, alike);

/** Whether `part` is print of the row of `whole`. A column is a row on its side. */
function pieceOf({ line: { box } }: Place, { line: whole }: Place): boolean {
  const [a, b] = [box, whole.box].map(([x, y, w, h]): Box => upright(whole) ? [y, x, h, w] : [x, y, w, h]);
  return sameRow(a, b) && Math.min(a[0] + a[2], b[0] + b[2]) - Math.max(a[0], b[0]) >= 0.75 * a[2];
}

/** Every way to spell the text with places that follow each other in one row. */
function spell(text: string, places: Place[], reach: number, before?: Place): Place[][] {
  return places.filter(place => text.startsWith(place.text) && (!before || follows(before, place, reach)))
    .flatMap(place => place.text === text ? [[place]] : spell(text.slice(place.text.length), places, reach, place).map(rest => [place, ...rest]));
}

const someNext = (run: Place[], holds: (a: Place, b: Place) => boolean) => run.some((place, i) => i > 0 && holds(run[i - 1], place));
/** Two numbers side by side, such as those of two units. Joined, they would be a number that nobody printed. */
const numbers = (run: Place[]) => someNext(run, ({ text: a }, { text: b }) => /\d/.test(a) && /\d/.test(b) && /[\p{L}\p{N}]$/u.test(a) && /^[\p{L}\p{N}]/u.test(b));
/** Whether the run is also a row of two or more whole names. */
const severalNames = (run: Place[], names: Set<string>): boolean => run.some((_, i) => i > 0 && names.has(run.slice(0, i).map(({ text }) => text).join(''))
  && (names.has(run.slice(i).map(({ text }) => text).join('')) || severalNames(run.slice(i), names)));

const FULL_WIDTH = /[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}ー]/u;
/** The run as one line, no surer than its least sure piece. Only Latin words that stand apart get a space. */
function joined(run: Place[]): Line {
  const text = run.map(({ line }, i) => {
    const apart = i > 0 && gap(run[i - 1], run[i]) > TIGHT && !FULL_WIDTH.test(run[i - 1].line.text.slice(-1) + line.text[0]);
    return (apart ? ' ' : '') + line.text;
  }).join('');
  return { text, confidence: Math.min(...run.map(({ line }) => line.confidence)), box: union(run.map(({ line }) => line.box)) };
}

/** The passes that read every piece of the run. */
const inAll = (run: Place[]) => [...run[0].scales].filter(scale => run.every(({ scales }) => scales.has(scale)));
const together = (run: Place[]) => new Set(run.flatMap(({ evidence }) => [...evidence]));

/** The runs that spell one whole name of the directory and leave no doubt that this is the whole label. */
function namedRuns(places: Place[], names: Set<string>): Place[][] {
  const runs = [...names].flatMap(name => spell(name, places, WIDE)).filter(run => run.length > 1);
  const clash = (a: Place[], b: Place[]) => a.some(place => b.includes(place)) && !samePlace(joined(a), joined(b));
  return runs.filter(run => {
    if (run.some(({ disputed }) => disputed) || numbers(run) || severalNames(run, names)) return false;
    // Runs that share a piece are two ways to read the row, unless one holds all of the other.
    if (runs.some(other => clash(run, other) && !(other.length < run.length && other.every(place => run.includes(place))))) return false;
    const { text, box } = joined(run), whole = fold(text), votes = Math.min(...run.map(place => place.votes));
    const reach = Math.max(TIGHT, ...run.slice(1).map((place, i) => gap(run[i], place)));
    return places.every(place => {
      if (run.includes(place)) return true;
      // Another label in between, or another reading of the same letters.
      if (centreIn(place.line.box, box) && !whole.includes(place.text) && place.votes >= votes) return false;
      // A neighbour as close as the pieces are to each other may belong to the label, unless it is known to be another one.
      return !follows(run.at(-1)!, place, reach) && !follows(place, run[0], reach)
        || names.has(place.text) || runs.some(other => other.includes(place) && !clash(run, other));
    });
  });
}

/** Whether the pieces cover at least three quarters of the length of `whole`. */
function covers(pieces: Place[], { line: whole }: Place): boolean {
  const axis = upright(whole) ? 1 : 0, end = whole.box[axis] + whole.box[axis + 2];
  let covered = 0, from = whole.box[axis];
  for (const { line: { box } } of pieces.toSorted((a, b) => a.line.box[axis] - b.line.box[axis])) {
    const to = Math.min(end, box[axis] + box[axis + 2]);
    covered += Math.max(0, to - Math.max(from, box[axis]));
    from = Math.max(from, to);
  }
  return covered >= 0.75 * whole.box[axis + 2];
}
/** Whether a piece with other letters counts for more than the whole line: more passes read it, or as many and an earlier one. */
const outweighs = (piece: Place, whole: Place) => piece.votes !== whole.votes ? piece.votes > whole.votes
  : piece.pass < whole.pass ? whole.line.confidence <= piece.line.confidence + CLEAR : piece.line.confidence > whole.line.confidence + CLEAR;

/** Where one place holds others, either the whole line stays or its pieces, the longest lines first. */
function resolve(places: Place[], names: Set<string>): Place[] {
  const kept = new Set(places.toSorted((a, b) => long(b.line) - long(a.line)));
  const isName = ({ text }: Place) => names.has(text);
  for (const whole of kept) {
    const all = [...kept], inside = all.slice(all.indexOf(whole) + 1).filter(place => pieceOf(place, whole));
    const same = inside.filter(({ text }) => whole.text.includes(text));
    // Other letters: half of them in the line make another reading of it, fewer make a label of its own.
    const rivals = inside.filter(place => !same.includes(place) && [...place.text].filter(letter => whole.text.includes(letter)).length * 2 >= place.text.length);
    const covered = covers([...same, ...rivals], whole), runs = spell(whole.text, same, Infinity).filter(run => run.length > 1);
    const label = (a: Place, b: Place) => {
      const [, top, , height] = whole.line.box, left = a.line.box[0] + a.line.box[2];
      return all.some(place => !whole.text.includes(place.text) && centreIn(place.line.box, [left, top, b.line.box[0] - left, height]));
    };
    /** How many scales read these pieces only. One that reads the whole line too, as tiles can, does not speak against it. */
    const apart = (run: Place[]) => inAll(run).filter(scale => !whole.scales.has(scale)).length;
    const agreed = (run: Place[]) => whole.votes > 1 && whole.votes > apart(run);
    // Two shops of the directory are two labels. One can be the first word of a line that more scales read whole.
    const doubtful = (run: Place[]) => numbers(run) || apart(run) > whole.votes || run.filter(isName).length > (agreed(run) ? 1 : 0);
    const separate = runs.some(run => someNext(run, (a, b) => gap(a, b) > WIDE || !agreed(run) && label(a, b)) || !isName(whole) && doubtful(run));
    const print = [...whole.evidence];
    if (separate) {
      kept.delete(whole);
      for (const place of inside) weigh(place, place.votes > whole.votes ? 'agreement' : isName(place) ? 'directory' : 'tie', print);
    } else if (rivals.length && covered && (rivals.some(({ votes }) => votes > whole.votes) || rivals.every(place => outweighs(place, whole)))) {
      kept.delete(whole);
      for (const place of inside) {
        place.disputed = true;
        weigh(place, rivals.includes(place) ? against(place, whole) : place.votes > whole.votes ? 'agreement' : 'tie', print);
      }
    } else {
      // A known shop stays beside a longer line that is no known name if more passes read it alone, or as many and an earlier one.
      const known = (place: Place) => isName(place) && !isName(whole) && (apart([place]) > whole.votes || apart([place]) === whole.votes && place.pass < whole.pass);
      for (const place of inside) {
        if (!same.includes(place) && !rivals.includes(place) || known(place)) {
          weigh(whole, whole.votes > place.votes ? 'agreement' : 'tie', place.evidence);
          weigh(place, place.votes > whole.votes ? 'agreement' : 'tie', print);
          continue;
        }
        kept.delete(place);
        const fragment = isName(whole) && runs.some(doubtful) ? 'directory' : whole.votes > 1 ? 'agreement' : 'whole';
        weigh(whole, same.includes(place) ? fragment : covered || whole.votes > place.votes ? against(whole, place) : 'whole', place.evidence);
      }
      if (rivals.length) whole.disputed = true;
      const run = runs.find(pieces => pieces.every(({ pass }) => pass < whole.pass));
      if (run) whole.line = { ...joined(run), text: whole.line.text, confidence: Math.min(whole.line.confidence, joined(run).confidence) };
    }
  }
  return [...kept];
}

/** Joins words without digits that stand as close as letters do, where each has one such neighbour on that side. */
function joinTight(places: Place[], names: Set<string>): (Line & Pick<Place, 'reason' | 'evidence'>)[] {
  const after = new Map(places.map(place => [place, places.filter(other => follows(place, other, TIGHT))]));
  const next = new Map<Place, Place>(), joins = new Set<Place>();
  for (const [a, [b, ...others]] of after) {
    if (!b || others.length || places.some(place => place !== a && after.get(place)!.includes(b))) continue;
    if (!follows(a, b, TIGHT, 0.75) || [a, b].some(({ text, disputed }) => disputed || names.has(text) || /\d/.test(text))) continue;
    const across = places.filter(place => place !== a && place !== b && centreIn(place.line.box, joined([a, b]).box));
    if (across.length) {
      const joint = [a, b].map(({ evidence }) => [...evidence]);
      for (const place of across) {
        for (const piece of [a, b]) weigh(piece, 'tie', place.evidence);
        for (const evidence of joint) weigh(place, 'tie', evidence);
      }
      continue;
    }
    next.set(a, b);
    joins.add(b);
  }
  return places.filter(place => !joins.has(place)).map(place => {
    const run = [place];
    for (let last = next.get(place); last; last = next.get(last)) run.push(last);
    return { ...joined(run), reason: run.length > 1 ? 'joined' : place.reason, evidence: together(run) };
  });
}

/**
 * The printed lines of a plan that was read several times, the native scale first, all in pixels of the plan. Pieces of one
 * row become one line where another pass reads them as one, where they spell a whole name in `names`, the shops of this
 * floor, or where they stand as close as letters do.
 */
export const recomposeLines = (passes: Line[][], names?: string[]): Line[] => arbitrate(passes, names).lines;

/** The lines of `recomposeLines`, all readings by pass and place, and what each line rests on. */
export function arbitrate(passes: Line[][], names: string[] = []): Arbitration {
  const readings = passes.flatMap((lines, pass) => inOrder(lines).map((line): Reading => ({ ...line, pass })));
  const listed = new Set(names.map(fold).sort()), places = placesOf(readings.map((reading, index) => ({ ...reading, index })));
  for (const run of namedRuns(places, listed)) {
    const line = joined(run), text = fold(line.text);
    if (places.some(place => place.text === text && samePlace(place.line, line))) continue;
    places.push({
      line, text, votes: Math.min(...run.map(({ votes }) => votes)), scales: new Set(inAll(run)),
      pass: Math.max(...run.map(({ pass }) => pass)), disputed: false, reason: 'directory', evidence: together(run),
    });
  }
  const lines = inOrder(joinTight(resolve(places, listed), listed));
  return {
    readings, lines: lines.map(({ text, confidence, box }) => ({ text, confidence, box })),
    decisions: lines.map(({ reason, evidence }) => ({ reason, readingIndices: [...evidence].sort((a, b) => a - b) })),
  };
}
