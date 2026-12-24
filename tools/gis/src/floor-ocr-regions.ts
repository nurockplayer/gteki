// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors

export type Box = [left: number, top: number, width: number, height: number];
/** One line of text. Its box is [x, y, width, height] in shares of the region it was read in, from the bottom left corner. */
export interface Seen { text: string; confidence: number; box: [x: number, y: number, width: number, height: number] }
export interface Line { text: string; confidence: number; box: Box }

// Vision shrinks what it reads. On a synthetic plan of 4000 x 3000 it misread most letters of 14 to 18 pixels in the whole
// image and none in regions of this size.
const TILE = 2000, OVERLAP = 400;

/** Where regions start along one side: evenly, and at least OVERLAP pixels into the one before. */
function starts(size: number): number[] {
  const count = Math.max(1, Math.ceil((size - OVERLAP) / (TILE - OVERLAP)));
  return Array.from({ length: count }, (_, i) => i && Math.round(i * (size - TILE) / (count - 1)));
}

/** The regions to read: overlapping tiles, then the whole plan for lines that no tile holds. A small plan is one region. */
export function regionsOf(width: number, height: number): Box[] {
  const tiles = starts(height).flatMap(top => starts(width).map((left): Box => [left, top, Math.min(TILE, width), Math.min(TILE, height)]));
  return tiles.length > 1 ? [...tiles, [0, 0, width, height]] : tiles;
}

/** One spelling for full and half width, any case and any spaces. Upper case first folds letters such as ß. */
export const fold = (text: string) => text.normalize('NFKC').replace(/\s/g, '').toUpperCase().toLowerCase();

/** Whole pixels that cover the shares `from` to `to` of a region, inside that region. */
function span(from: number, to: number, start: number, size: number): [start: number, length: number] {
  const rounding = 1e-6, first = Math.min(size - 1, Math.max(0, Math.floor(from * size + rounding)));
  return [start + first, Math.min(size, Math.max(first + 1, Math.ceil(to * size - rounding))) - first];
}

/** Whether the region shows this box with room to spare. A line that comes closer to a cut than it is high may go on beyond it. */
function holds([left, top, width, height]: Box, [x, y, w, h]: Box, [planWidth, planHeight]: number[]): boolean {
  const room = Math.min(w, h);
  return (left === 0 || x - left >= room) && (top === 0 || y - top >= room)
    && (left + width === planWidth || left + width - x - w >= room) && (top + height === planHeight || top + height - y - h >= room);
}
const centreIn = ([x, y, w, h]: Box, [left, top, width, height]: Box) => x + w / 2 >= left && x + w / 2 <= left + width && y + h / 2 >= top && y + h / 2 <= top + height;

/** How many pixels two boxes share along one axis. */
const shared = (a: Box, b: Box, axis: number) => Math.min(a[axis] + a[axis + 2], b[axis] + b[axis + 2]) - Math.max(a[axis], b[axis]);
/** The shared part of the area that two boxes cover together. */
function agreement(a: Box, b: Box): number {
  const both = shared(a, b, 0) * shared(a, b, 1);
  return both / (a[2] * a[3] + b[2] * b[3] - both);
}
const apart = (a: Box, b: Box, axis: number) => Math.abs(a[axis] + a[axis + 2] / 2 - b[axis] - b[axis + 2] / 2);
/** Whether the middle of `box` is at least as near to the middle of `twin` as to the middle of the row of `line`. */
const nearerTo = (twin: Box, box: Box, line: Box) => Math.hypot(apart(box, twin, 0), apart(box, twin, 1)) <= apart(box, line, line[2] >= line[3] ? 1 : 0);

/** Whether `part` is printed in the row of `line`, about as high, and `line` goes on beyond it. A row runs along the longer side. */
function pieceOf(part: Box, line: Box): boolean {
  const along = line[2] >= line[3] ? 0 : 1, across = 1 - along;
  return shared(part, line, along) >= 0.75 * part[along + 2] && shared(part, line, across) >= 0.75 * Math.max(part[across + 2], line[across + 2])
    && line[along + 2] - part[along + 2] >= line[across + 2];
}

type Reading = Line & { region: Box };
/** Pairs as many words as it can, each with one partner, and the first of `pairs` where it can. The map holds both directions. */
function pairUp(pairs: [line: Reading, again: Reading][]): Map<Reading, Reading> {
  const twins = new Map<Reading, Reading>(), join = (line: Reading, again: Reading) => twins.set(line, again).set(again, line);
  for (const [line, again] of pairs) if (!twins.has(line) && !twins.has(again)) join(line, again);
  /** Finds a line for this word: a free one, or else one whose own word can move to another line. */
  const place = (again: Reading, tried: Set<Reading>): boolean => {
    const lines = pairs.filter(pair => pair[1] === again).map(([line]) => line);
    const found = lines.find(line => !twins.has(line)) ?? lines.find(line => !tried.has(line) && place(twins.get(line)!, tried.add(line)));
    if (found) join(found, again);
    return found !== undefined;
  };
  for (const again of new Set(pairs.map(pair => pair[1]))) if (!twins.has(again)) place(again, new Set());
  return twins;
}

/** Every line of the plan once, from the top. The whole plan must be the last region: a closer reading of the same place wins. */
export function joinRegions(regions: Box[], seen: Seen[][]): Line[] {
  const [, , ...plan] = regions.at(-1)!;
  let kept: Reading[] = [];
  regions.forEach((region, i) => {
    const [regionLeft, regionTop, regionWidth, regionHeight] = region, earlier = kept;
    const read = seen[i].map(({ text, confidence, box: [x, y, w, h] }): Reading => {
      const [left, width] = span(x, x + w, regionLeft, regionWidth), [top, height] = span(1 - y - h, 1 - y, regionTop, regionHeight);
      return { text, confidence, box: [left, top, width, height], region };
    }).filter(({ text, box }) => text.trim() && holds(region, box, plan));
    const at = (box: Box) => earlier.filter(line => centreIn(line.box, box) || centreIn(box, line.box));
    const sameText = (a: Line, b: Line) => fold(a.text) === fold(b.text);
    // The regions before saw a new line only in part, so what they read there can be a piece of it. Two readings can spell the
    // same letters differently, so the place counts as well as the text.
    const pieceIn = (part: Line, line: Line) => pieceOf(part.box, line.box) || centreIn(part.box, line.box) && fold(line.text).includes(fold(part.text));
    /** What the regions before that show this whole place read there. */
    const heldAt = (box: Box) => at(box).filter(line => holds(line.region, box, plan));
    const longer = read.filter(({ box }) => !heldAt(box).length);
    /** Pairs earlier lines with lines of this region at the same place, those that agree most first. */
    const pairWhere = (fits: (line: Reading, again: Reading) => boolean) => pairUp(read
      .flatMap(again => heldAt(again.box).filter(line => fits(line, again)).map((line): [Reading, Reading] => [line, again]))
      .sort(([a, b], [c, d]) => agreement(c.box, d.box) - agreement(a.box, b.box)));
    // A word read again belongs to one earlier reading of it at most, and the closer reading stays. A piece that lies nearer to
    // the row of a new line than to the word is no reading of that word.
    const twins = pairWhere((line, again) => sameText(line, again) && longer.every(other => !pieceIn(line, other) || nearerTo(again.box, line.box, other.box)));
    // Any other earlier line can be another spelling of one word at most, and of none that agrees more with an earlier reading
    // of its own text.
    const respelled = pairWhere((line, again) => !sameText(line, again) && !twins.has(line) && !twins.has(again)
      && !heldAt(again.box).some(other => sameText(other, again) && agreement(other.box, again.box) > agreement(line.box, again.box)));
    for (const line of read) {
      if (twins.has(line) || respelled.has(line)) continue;
      const pieces = at(line.box).filter(part => !twins.has(part) && pieceIn(part, line));
      kept = [...kept.filter(other => !pieces.includes(other)), line];
    }
  });
  return kept.sort((a, b) => a.box[1] - b.box[1] || a.box[0] - b.box[0]);
}
