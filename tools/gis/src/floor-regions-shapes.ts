// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors

// Finds the closed areas of one colour on a floor plan and follows their edges from pixel corner to pixel corner. An area
// is what the image shows between other colours. It is not a shop, a room or a floor that somebody can walk on.

import type { Pixels } from './floor-ocr.js';
import type { Box } from './floor-ocr-regions.js';

export type Ring = [x: number, y: number][];
export interface Shape {
  outer: Ring; holes: Ring[];
  /** Square pixels inside the outer ring and outside the holes. */
  area: number;
  /** Why the outline may not be that of one place. */
  doubts: string[];
}

/** How far a pixel may be from the colour of its area, in each of red, green and blue. */
const DRIFT = 8;
/** Neighbours this close in colour show no edge between two areas. */
const NO_EDGE = 2;
/** The least area, and the least mean width: twice the area by the length of all edges. A square is twice as wide as that. */
const LEAST_AREA = 256, LEAST_WIDTH = 8;
/** Dark areas below this mean width are thick lines. */
const DARK = 128, LEAST_DARK_WIDTH = 20;
/** Smaller holes are noise. */
const SPECK = 64;
/** An area that spans this share of the image in both directions is the sheet. */
const SHEET = 0.9;
const MOST_SHAPES = 5000, MOST_CORNERS = 500_000;

interface Edge { start: number; area: number; length: number; box: Box }
interface Part { id: number; colour: number[]; box: Box; open: boolean; dark: boolean; noEdge: number; outer?: Edge; holes: Edge[] }

/** Gives every pixel of a flat area the number of its part. Each part is 4-connected and stays near one colour. 0 is no part. */
function split({ width, height, data }: Pixels): { labels: Int32Array; parts: Part[] } {
  const labels = new Int32Array(width * height), parts: Part[] = [];
  const near = (at: number, [r, g, b]: number[], most: number) => Math.abs(data[4 * at] - r) <= most && Math.abs(data[4 * at + 1] - g) <= most && Math.abs(data[4 * at + 2] - b) <= most;
  const colourAt = (at: number) => [data[4 * at], data[4 * at + 1], data[4 * at + 2]];
  /** A 3 x 3 patch can still fit beside the lettering of a small booth. */
  const flatAt = (at: number): number[] | null => {
    const middle = colourAt(at), sum = [0, 0, 0];
    for (let y = -1; y <= 1; y++) for (let x = -1; x <= 1; x++) {
      const i = at + y * width + x;
      if (!near(i, middle, DRIFT)) return null;
      for (let c = 0; c < 3; c++) sum[c] += data[4 * i + c];
    }
    return sum.map(value => value / 9);
  };
  const flood = (seed: number, colour: number[]) => {
    const id = parts.length + 1, stack = [seed], joins = (at: number) => labels[at] === 0 && near(at, colour, DRIFT);
    let noEdge = 0, left = width, top = height, right = 0, bottom = 0;
    const meet = (at: number, other: number) => { if (labels[other] !== id && near(other, colourAt(at), NO_EDGE)) noEdge++; };
    // Whole runs of a row at a time, so the stack stays far smaller than the image.
    while (stack.length) {
      const at = stack.pop()!;
      if (labels[at]) continue;
      const y = Math.floor(at / width), row = y * width;
      let from = at, to = at;
      while (from > row && joins(from - 1)) from--;
      while (to < row + width - 1 && joins(to + 1)) to++;
      labels.fill(id, from, to + 1);
      left = Math.min(left, from - row); right = Math.max(right, to - row + 1);
      top = Math.min(top, y); bottom = Math.max(bottom, y + 1);
      if (from > row) meet(from, from - 1);
      if (to < row + width - 1) meet(to, to + 1);
      for (const step of [y > 0 ? -width : 0, y < height - 1 ? width : 0]) if (step) {
        let run = false;
        for (let i = from; i <= to; i++) {
          const joined = joins(i + step);
          if (joined && !run) stack.push(i + step);
          if (!joined) meet(i, i + step);
          run = joined;
        }
      }
    }
    parts.push({
      id, colour, box: [left, top, right - left, bottom - top], open: left === 0 || top === 0 || right === width || bottom === height,
      dark: 0.299 * colour[0] + 0.587 * colour[1] + 0.114 * colour[2] < DARK, noEdge, holes: [],
    });
  };
  for (let y = 1; y < height - 1; y++) for (let x = 1; x < width - 1; x++) {
    const at = y * width + x, colour = labels[at] ? null : flatAt(at);
    if (colour) flood(at, colour);
  }
  return { labels, parts };
}

/**
 * Follows one ring of pixel edges with the part on the right-hand side, from the top edge of the pixel `start`. Its area is
 * positive around the part and negative around a hole. Where two pixels of the part touch only at a corner, the ring stays
 * with the first one. The part must not reach the edge of the image, so that every pixel beside it exists.
 */
function follow(labels: Int32Array, width: number, start: number, onTop?: (at: number) => void, onCorner?: (x: number, y: number) => void): Edge {
  // East, south, west and north: the step along the edge, and the pixels ahead on both sides, all from a pixel's top left corner.
  const steps = [1, width, -1, -width], onRight = [0, -1, -1 - width, -width], onLeft = [-width, 0, -1, -1 - width];
  const id = labels[start];
  let at = start, x = start % width, y = Math.floor(start / width), direction = 0, area = 0, length = 0;
  let left = x, top = y, right = x, bottom = y;
  do {
    if (direction === 0) onTop?.(at);
    at += steps[direction];
    if (direction === 0) x++;
    else if (direction === 1) { y++; area += x; }
    else if (direction === 2) x--;
    else { y--; area -= x; }
    length++;
    left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = Math.max(bottom, y);
    const turn = labels[at + onRight[direction]] !== id ? 1 : labels[at + onLeft[direction]] === id ? 3 : 0;
    if (turn) onCorner?.(x, y);
    direction = (direction + turn) % 4;
  } while (at !== start || direction !== 0);
  return { start, area, length, box: [left, top, right - left, bottom - top] };
}

/** Whether the lines of text cover nearly all of the box. */
function isText([x, y, width, height]: Box, lines: Box[]): boolean {
  const near = lines.filter(([left, top, w, h]) => left < x + width && left + w > x && top < y + height && top + h > y), least = 0.9 * width * height;
  if (near.reduce((sum, [, , w, h]) => sum + w * h, 0) < least) return false;
  let covered = 0;
  for (let v = y; v < y + height; v++) for (let u = x; u < x + width; u++) {
    if (near.some(([left, top, w, h]) => u >= left && u + 1 <= left + w && v >= top && v + 1 <= top + h)) covered++;
  }
  return covered >= least;
}
const grown = ([left, top, width, height]: Box): Box => {
  const by = Math.min(width, height) / 4;
  return [left - by, top - by, width + 2 * by, height + 2 * by];
};

/** Even-odd test of the middle of a pixel. */
function holds(ring: Ring, x: number, y: number): boolean {
  let odd = false;
  ring.forEach(([ax, ay], i) => {
    const [bx, by] = ring[(i + 1) % ring.length];
    if (ax === bx && ax > x && ay > y !== by > y) odd = !odd;
  });
  return odd;
}

const areaOf = ({ outer, holes }: Part) => holes.reduce((sum, { area }) => sum + area, outer!.area);
const lengthOf = ({ outer, holes }: Part) => holes.reduce((sum, { length }) => sum + length, outer!.length);
const meanWidth = (part: Part) => 2 * areaOf(part) / lengthOf(part);

/**
 * The areas of the plan from the top, and how many pixels of a box lie in each of them, by index. The boxes of the text tell
 * letters from holes. Letters inside an area belong to it.
 */
export function findShapes(pixels: Pixels, lines: Box[]): { shapes: Shape[]; matchesFill: (shape:number, pixel:number) => boolean; count: (box: Box) => Map<number, number> } {
  const { width, height } = pixels, { labels, parts } = split(pixels), around = lines.map(grown);
  // The bounding box is an upper bound. Measure the actual area only after restoring the lettering.
  const kept = parts.map(({ box: [, , w, h], open }) => !open && w * h >= LEAST_AREA && !(w >= SHEET * width && h >= SHEET * height));
  /** Gives a hole to the part around it, from one pixel of the hole. Holes are 8-connected. */
  const fill = (id: number, from: number) => {
    const stack = [from];
    while (stack.length) {
      const at = stack.pop()!;
      if (labels[at] === id) continue;
      labels[at] = id;
      for (const row of [-width, 0, width]) for (const by of [-1, 0, 1]) if (labels[at + row + by] !== id) stack.push(at + row + by);
    }
  };
  // Trace first. A thin border must not claim its interior just because the label nearly fills the cell.
  // An enclosing part starts above its contents, so restoring holes in reverse order processes the inside first.
  const traced: Part[] = [];
  const seen = new Uint8Array(labels.length), see = (at: number) => { seen[at] = 1; };
  for (let at = 0; at < labels.length; at++) {
    const id = labels[at];
    if (!id || !kept[id - 1] || seen[at] || labels[at - width] === id) continue;
    const part = parts[id - 1], edge = follow(labels, width, at, see);
    if (!part.outer) {
      part.outer = edge;
      traced.push(part);
    } else part.holes.push(edge);
  }
  const insideCaption = (box: Box) => isText(box, lines.filter(([, , w, h]) => w * h > 1.5 * box[2] * box[3]));
  const candidates = new Map<Part, string[]>();
  // Scan each vertical run of a hole from its lower boundary. The first pixel can be an
  // antialiased fringe with no part of its own. Never cross the surrounding part into a neighbour.
  const hasFill = (hole: Edge, id: number) => {
    let found = false;
    follow(labels, width, hole.start, bottom => {
      for (let at = bottom - width; !found && labels[at] !== id; at -= width) {
        found = candidates.has(parts[labels[at] - 1]);
      }
    });
    return found;
  };
  for (const part of traced.reverse()) {
    const { box, holes, dark, id } = part;
    // Measure connected walls as one component. Leave every room-sized opening out of the wall
    // and restore only thin/small printed strokes before deciding whether the remainder is a rim.
    const openings = holes.filter(hole => -hole.area >= LEAST_AREA && -2 * hole.area >= LEAST_WIDTH * hole.length);
    // A thin sign stroke can itself enclose a large counter (ロ). Measure its width with the counter
    // excluded, but restore narrow strokes (e.g. white H on navy) before classifying the background.
    const letter = dark && insideCaption(box) && meanWidth({ ...part, holes: openings }) < LEAST_DARK_WIDTH;
    // A label can span several rooms. A fill already traced inside the rim is evidence of an opening
    // even when the entire hole is inside a caption. A glyph with no such fill is restored as ink.
    const rooms = openings.filter(hole => !insideCaption(hole.box) || hasFill(hole, id));
    const rim = meanWidth({ ...part, holes: rooms }) < (dark ? LEAST_DARK_WIDTH : LEAST_WIDTH);
    const preserve = new Set(rim && !letter ? rooms : []);
    part.holes = holes.filter(hole => {
      if (preserve.has(hole)) return true;
      if (-hole.area >= SPECK && !isText(hole.box, around)) return true;
      fill(id, hole.start - width);
      return false;
    });
    if (!letter && areaOf(part) >= LEAST_AREA && meanWidth(part) >= LEAST_WIDTH) candidates.set(part, []);
  }
  const wide = [...candidates.keys()];

  /** Parts that were taken for letters of another part have no pixels left. */
  const owner = ({ outer }: Part) => parts[labels[outer!.start] - 1];
  let corners = 0;
  const found = wide.filter(part => owner(part) === part).map(part => {
    const [outer, ...holes] = [part.outer!, ...part.holes].map(({ start }) => {
      const ring: Ring = [];
      follow(labels, width, start, undefined, (x, y) => {
        if (++corners > MOST_CORNERS) throw new Error(`The areas of the plan have more than ${MOST_CORNERS} corners. Export it smaller or without noise`);
        ring.push([x, y]);
      });
      // The last corner is the one where the ring starts.
      return [ring.at(-1)!, ...ring.slice(0, -1)];
    });
    return { part, outer, holes };
  });
  if (found.length > MOST_SHAPES) throw new Error(`The plan has more than ${MOST_SHAPES} closed areas. Export it smaller or without noise`);
  const enclosed = new Map(found.map(({ part, holes }) => [part, found.filter(other => {
    const { start, box: [left, top, w, h] } = other.part.outer!;
    return part.holes.some(({ box: [x, y, a, b] }, i) => left >= x && top >= y && left + w <= x + a && top + h <= y + b && holds(holes[i], start % width, Math.floor(start / width)));
  }).map(other => other.part)]));
  /** Borders and walls: dark and narrow, or dark around other areas, or very narrow around them. */
  const isLine = (part: Part) => {
    const mean = meanWidth(part), encloses = enclosed.get(part)!.length > 0, [, , w, h] = part.outer!.box;
    return part.dark && (mean < LEAST_DARK_WIDTH || encloses) || encloses && mean < 0.02 * Math.min(w, h);
  };
  for (const part of wide) if (owner(part) !== part) candidates.get(owner(part))?.push('文字外另有緊貼的外框，可能是標籤，也可能是獨立的小區域');

  const places = found.filter(({ part }) => !isLine(part)).sort((a, b) => a.part.outer!.start - b.part.outer!.start);
  const index = new Map(places.map(({ part }, i) => [part.id, i]));
  return {
    shapes: places.map(({ part, outer, holes }) => {
      const area = areaOf(part), reasons = [...new Set(candidates.get(part))], inner = enclosed.get(part)!.filter(other => !isLine(other)).length;
      if (inner > 1 || inner > 0 && part.outer!.area > 2 * area) reasons.push('圍住其他區域，可能是通道或底圖');
      if (part.noEdge > 0.1 * lengthOf(part)) reasons.push('顏色漸變，部分邊界在圖上看不到');
      return { outer, holes, area, doubts: reasons };
    }),
    // Keep the initial flat colour independent of any ink restored by the text mask.
    matchesFill: (shape,pixel) => places[shape].part.colour.every((v,c) => Math.abs(pixels.data[4*pixel+c]-v) <= DRIFT),
    count: ([left, top, w, h]) => {
      const counts = new Map<number, number>();
      for (let y = top; y < top + h; y++) for (let x = left; x < left + w; x++) {
        const shape = index.get(labels[y * width + x]);
        if (shape !== undefined) counts.set(shape, (counts.get(shape) ?? 0) + 1);
      }
      return counts;
    },
  };
}

// Crossings on each pixel-centre scan line. Include the left edge and exclude the right, independent of winding.
export function visitRegion({outer, holes, id}: {outer: Ring; holes: Ring[]; id: string}, width: number, pixel: (offset: number) => void) {
  const rows = new Map<number, number[]>();
  for (const ring of [outer, ...holes]) ring.forEach((p,i) => {
    const q = ring[(i+1)%ring.length], [[x,y],[u,v]] = p[1]<q[1] ? [p,q] : [q,p];
    for (let row=y; row<v; row++) {
      const cuts = rows.get(row) ?? [];
      cuts.push(Math.ceil(x + (u-x)*(row+.5-y)/(v-y) - .5));
      rows.set(row,cuts);
    }
  });
  let area = 0;
  for (const [row,cuts] of rows) {
    cuts.sort((a,b) => a-b);
    for (let i=0; i<cuts.length; i+=2) {
      area += cuts[i+1]-cuts[i];
      for (let x=cuts[i]; x<cuts[i+1]; x++) pixel(row*width+x);
    }
  }
  if (!area) throw new Error('No pixel centres in ' + id);
  return area;
}
