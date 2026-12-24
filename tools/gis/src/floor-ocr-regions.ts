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
const samePlace = (a: Box, b: Box) => [0, 1].every(axis => shared(a, b, axis) >= 0.75 * Math.max(a[axis + 2], b[axis + 2]));

/** Whether `part` is printed in the row of `line`, about as high, and `line` goes on beyond it. A row runs along the longer side. */
function pieceOf(part: Box, line: Box): boolean {
  const along = line[2] >= line[3] ? 0 : 1, across = 1 - along;
  return shared(part, line, along) >= 0.75 * part[along + 2] && shared(part, line, across) >= 0.75 * Math.max(part[across + 2], line[across + 2])
    && line[along + 2] - part[along + 2] >= line[across + 2];
}

/** Every line of the plan once, from the top. The whole plan must be the last region: a closer reading of the same place wins. */
export function joinRegions(regions: Box[], seen: Seen[][]): Line[] {
  const [, , ...plan] = regions.at(-1)!;
  let kept: (Line & { region: Box })[] = [];
  regions.forEach((region, i) => {
    const [regionLeft, regionTop, regionWidth, regionHeight] = region, earlier = kept;
    const read = seen[i].map(({ text, confidence, box: [x, y, w, h] }) => {
      const [left, width] = span(x, x + w, regionLeft, regionWidth), [top, height] = span(1 - y - h, 1 - y, regionTop, regionHeight), box: Box = [left, top, width, height];
      return { text, confidence, box, region, there: earlier.filter(line => centreIn(line.box, box) || centreIn(box, line.box)) };
    }).filter(({ text, box }) => text.trim() && holds(region, box, plan));
    const again = read.filter(({ box, there }) => there.some(line => holds(line.region, box, plan)));
    for (const { there, ...line } of read.filter(line => !again.includes(line))) {
      // The regions before saw this line only in part, so what they read there can be a piece of it. Two readings can spell the
      // same letters differently, so the place counts as well as the text. What this region reads there again, apart from this
      // line, is a label of its own.
      const pieces = there.filter(part => (pieceOf(part.box, line.box) || centreIn(part.box, line.box) && fold(line.text).includes(fold(part.text)))
        && !again.some(({ text, box }) => fold(text) === fold(part.text) && samePlace(box, part.box)));
      kept = [...kept.filter(line => !pieces.includes(line)), line];
    }
  });
  return kept.sort((a, b) => a.box[1] - b.box[1] || a.box[0] - b.box[0]);
}
