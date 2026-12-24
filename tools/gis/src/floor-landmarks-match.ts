// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors

// Finds copies of small pictures in a large grey one by normalized correlation. That compares shapes: a paler ink or another
// tile colour changes nothing, plain areas match nothing, and an inverted picture does not match. The search starts on halved
// copies of the image and follows every local peak back to whole pixels. A sample such as stripes can vanish on a halved copy
// when it lies between the cells. It is searched on copies halved from other pixels too.

export type Box = [left: number, top: number, width: number, height: number];
export interface Grey { width: number; height: number; data: ArrayLike<number> }
export interface Sample { kind: string; box: Box }
/** `alternatives` are the other kinds that this symbol may be: each kind once with its best score, best first. */
export interface Hit { kind: string; box: Box; score: number; alternatives: { kind: string; score: number }[] }

const ACCEPT = 0.8; // least score of a hit
const TIE = 0.05; // two kinds whose scores are closer than this at one symbol cannot be told apart
const PARTS = 3; // each way; a frame without its picture correlates well as a whole, but not in the part where the picture is
const PEAK = 0.5; // least correlation on the halved copies, where an icon can lie half a cell off the grid
const STEADY = 0.7; // least correlation of a sample with itself half a cell off the grid. Other samples are searched between the cells
const FAINT = 0.3; // least contrast of a place, as a share of the contrast of the sample
const FLAT = 5; // of 255 grey levels, the standard deviation below which a sample shows nothing
const SHARED = 0.4; // of the smaller box; two hits that share more are one symbol
const FEWEST = 8, COARSE = 12; // pixels across a sample at any scale, and across its copy on the halved image where the search starts
const WORK = 60e9; // pixel comparisons, a minute or two
const LARGEST = 4e6, TOGETHER = 24e6; // pixels of one scaled sample and of all; with their halved copies all patterns take at most 256 MB

/** Averages a part of an image into cells of a new size, each over exactly the area that it covers. */
function resized({ width, data }: Grey, [left, top, w, h]: Box, columns: number, rows: number): Grey {
  /** For each new cell the old cells below it and the share that each one has. */
  const shares = (from: number, to: number) => Array.from({ length: to }, (_, i) => {
    const start = i * from / to, end = (i + 1) * from / to, cells: [number, number][] = [];
    for (let cell = Math.floor(start); cell < Math.min(from, Math.ceil(end)); cell++) cells.push([cell, (Math.min(end, cell + 1) - Math.max(start, cell)) / (end - start)]);
    return cells;
  });
  const across = shares(w, columns), down = shares(h, rows), result = new Float64Array(columns * rows);
  down.forEach((ys, y) => across.forEach((xs, x) => {
    for (const [cy, sy] of ys) for (const [cx, sx] of xs) result[y * columns + x] += sy * sx * data[(top + cy) * width + left + cx];
  }));
  return { width: columns, height: rows, data: result };
}

/** Sixteen times the image, softened over 3 x 3 pixels. That evens out hard, smooth and shifted edges. */
function softened({ width, height, data }: Grey, into: Float64Array | Uint16Array): Grey {
  for (let y = 0; y < height; y++) {
    const above = Math.max(0, y - 1) * width, row = y * width, below = Math.min(height - 1, y + 1) * width;
    const column = (x: number) => data[above + x] + 2 * data[row + x] + data[below + x];
    let before = column(0), here = before;
    for (let x = 0; x < width; x++) {
      const after = x + 1 < width ? column(x + 1) : here;
      into[row + x] = before + 2 * here + after;
      before = here;
      here = after;
    }
  }
  return { width, height, data: into };
}

const floats = (length: number) => new Float64Array(length), shorts = (length: number) => new Uint16Array(length);

/** The image from this pixel on at half its size. An odd last row or column is left out. */
function halved({ width, height, data }: Grey, create: (length: number) => Float64Array | Uint16Array, left = 0, top = 0): Grey {
  const columns = (width - left) >> 1, rows = (height - top) >> 1, result = create(columns * rows);
  for (let y = 0; y < rows; y++) for (let x = 0; x < columns; x++) {
    const at = (top + 2 * y) * width + left + 2 * x;
    result[y * columns + x] = (data[at] + data[at + 1] + data[at + width] + data[at + width + 1]) / 4;
  }
  return { width: columns, height: rows, data: result };
}

/** A sample at one scale and size, with mean 0 and square sum 1. `least` is the square sum of the faintest place that counts. */
interface Pattern { width: number; height: number; cells: Float64Array; deviation: number; least: number }
function pattern({ width, height, data }: Grey): Pattern {
  const count = width * height, cells = Float64Array.from(data), mean = cells.reduce((sum, value) => sum + value, 0) / count;
  const squares = cells.reduce((sum, value) => sum + (value - mean) ** 2, 0), length = Math.sqrt(squares) || 1;
  return { width, height, cells: cells.map(value => (value - mean) / length), deviation: Math.sqrt(squares / count), least: squares * FAINT ** 2 };
}

/** Width and height of a sample at one scale. */
const sized = ([, , width, height]: Box, scale: number) => [Math.round(width * scale), Math.round(height * scale)];

/** Refuses samples that would take too much memory. This runs before any pattern is made. */
function requireBounded(samples: Sample[], scales: number[]): void {
  let together = 0;
  samples.forEach(({ box }, i) => scales.forEach(scale => {
    const [width, height] = sized(box, scale);
    if (width * height > LARGEST) throw new Error(`samples[${i}] is ${width} x ${height} pixels at scale ${scale}, more than ${LARGEST / 1e6} million. Draw a smaller box around one symbol, or use a smaller scale`);
    together += width * height;
  }));
  if (together > TOGETHER) throw new Error(`The samples have ${Math.ceil(together / 1e6)} million pixels together at all scales, more than ${TOGETHER / 1e6} million. Use fewer samples or scales, or smaller boxes`);
}

/** The least correlation of a sample, halved this many times, with the same sample moved by one pixel in any direction before that. */
function steadiness({ width, height, data }: Grey, shape: Pattern, times: number): number {
  let least = 1;
  for (const down of [-1, 0, 1]) for (const right of [-1, 0, 1]) {
    const cells = floats(width * height);
    for (let y = 0, i = 0; y < height; y++) for (let x = 0; x < width; x++, i++) {
      cells[i] = data[Math.min(height - 1, Math.max(0, y + down)) * width + Math.min(width - 1, Math.max(0, x + right))];
    }
    let moved: Grey = { width, height, data: cells };
    for (let i = 0; i < times; i++) moved = halved(moved, floats);
    least = Math.min(least, compare(moved, shape, 0, 0));
  }
  return least;
}

/** The same sample on the image itself, then on each halved copy that still shows it. The search starts on the last one, with `step` pixels from place to place. */
interface Shape { levels: Pattern[]; step: number }
function shaped(image: Grey, { box }: Sample, scale: number, name: string): Shape {
  const [width, height] = sized(box, scale);
  if (Math.min(width, height) < FEWEST) throw new Error(`${name} is only ${width} x ${height} pixels at scale ${scale}. It needs at least ${FEWEST} each way`);
  const whole = softened(resized(image, box, width, height), floats(width * height)), levels = [pattern(whole)];
  if (levels[0].deviation < FLAT * 16) throw new Error(`${name} is flat at scale ${scale}. Choose a box around a symbol that stands out in brightness`);
  let grey = whole, steady = true;
  while (Math.min(grey.width, grey.height) >= 2 * COARSE) {
    const half = halved(grey, floats), next = pattern(half);
    if (next.deviation < levels[0].deviation / 2) break;
    steady &&= steadiness(grey, next, 1) >= STEADY; // one cell here is half a cell of `next`
    levels.push(next);
    grey = half;
  }
  const start = levels.length - 1;
  return { levels, step: steady ? 2 ** start : steadiness(whole, levels[start], start) >= STEADY ? 2 : 1 };
}

/** Correlation of the pattern with the image at one place, from -1 to 1, and 0 where the image is too faint. */
function compare({ width, data }: Grey, { width: w, height: h, cells, least }: Pattern, left: number, top: number): number {
  let product = 0, sum = 0, squares = 0;
  for (let y = 0, i = 0; y < h; y++) for (let x = 0, at = (top + y) * width + left; x < w; x++, i++, at++) {
    const value = data[at];
    product += cells[i] * value;
    sum += value;
    squares += value * value;
  }
  const spread = squares - sum * sum / (w * h);
  return spread < least ? 0 : product / Math.sqrt(spread);
}

/** A halved copy of the image whose first cell starts at this pixel. */
interface Copy { image: Grey; left: number; top: number }

/** The copies halved this many times that start `step` pixels apart, one at a time. Together they have a cell at every such place. */
function* copies(image: Grey, times: number, step: number, cell = 1, left = 0, top = 0): Generator<Copy> {
  if (times === 0) return yield { image, left, top };
  const starts = cell < step ? [0] : [0, 1];
  for (const y of starts) for (const x of starts) yield* copies(halved(image, shorts, x, y), times - 1, step, 2 * cell, left + x * cell, top + y * cell);
}

/** Calls `found` with the correlation at every place that is not too faint. */
function correlate(image: Grey, { width: w, height: h, cells, least }: Pattern, spend: (work: number) => void, found: (left: number, top: number, score: number) => void): void {
  const { width, data } = image, columns = width - w + 1, rows = image.height - h + 1;
  if (columns < 1 || rows < 1) return;
  // Sums over h rows of each column. All values are whole numbers, so nothing drifts.
  const sums = new Float64Array(width), squares = new Float64Array(width);
  const add = (row: number, sign: number) => {
    for (let x = 0, at = row * width; x < width; x++, at++) {
      sums[x] += sign * data[at];
      squares[x] += sign * data[at] * data[at];
    }
  };
  for (let y = 0; y < h - 1; y++) add(y, 1);
  for (let top = 0; top < rows; top++) {
    add(top + h - 1, 1);
    let sum = 0, square = 0, compared = 0;
    for (let x = 0; x < w - 1; x++) { sum += sums[x]; square += squares[x]; }
    for (let left = 0; left < columns; left++) {
      sum += sums[left + w - 1];
      square += squares[left + w - 1];
      const spread = square - sum * sum / (w * h);
      if (spread >= least) {
        let product = 0;
        for (let y = 0, i = 0; y < h; y++) for (let x = 0, at = (top + y) * width + left; x < w; x++, i++, at++) product += cells[i] * data[at];
        found(left, top, product / Math.sqrt(spread));
        compared++;
      }
      sum -= sums[left];
      square -= squares[left];
    }
    add(top, -1);
    spend(width + compared * w * h);
  }
}

/** Every place on a grid of `step` pixels whose correlation on the halved copies reaches PEAK and is the highest around it, in whole pixels. */
function peaks({ width, height }: Grey, halves: Iterable<Copy>, shape: Pattern, cell: number, step: number, spend: (work: number) => void): [number, number][] {
  const columns = Math.floor((width - shape.width * cell) / step) + 1, rows = Math.floor((height - shape.height * cell) / step) + 1, found: [number, number][] = [];
  if (columns < 1 || rows < 1) return found;
  const scores = new Float32Array(columns * rows);
  for (const { image, left, top } of halves) {
    correlate(image, shape, spend, (x, y, score) => { scores[(top + y * cell) / step * columns + (left + x * cell) / step] = score; });
  }
  for (let y = 0; y < rows; y++) for (let x = 0; x < columns; x++) {
    const score = scores[y * columns + x];
    if (score < PEAK) continue;
    let highest = true;
    for (let j = Math.max(0, y - 1); highest && j <= Math.min(rows - 1, y + 1); j++) for (let i = Math.max(0, x - 1); i <= Math.min(columns - 1, x + 1); i++) {
      const other = scores[j * columns + i];
      if (other > score || (other === score && (j < y || (j === y && i < x)))) highest = false;
    }
    if (highest) found.push([x * step, y * step]);
  }
  return found;
}

/** The best place within two pixels of this one. */
function nearby(image: Grey, shape: Pattern, [left, top]: [number, number]) {
  let score = 0, place: [number, number] = [left, top];
  for (let y = Math.max(0, top - 2); y <= Math.min(image.height - shape.height, top + 2); y++) {
    for (let x = Math.max(0, left - 2); x <= Math.min(image.width - shape.width, left + 2); x++) {
      const other = compare(image, shape, x, y);
      if (other > score) { score = other; place = [x, y]; }
    }
  }
  return { score, place };
}

/** How much this place looks like the pattern, from 0 to 1: as a whole, or in the worst of its parts if that is less. */
function likeness(image: Grey, shape: Pattern, [left, top]: [number, number], correlation: number): number {
  const { width: w, height: h, cells } = shape, { cells: seen } = pattern(resized(image, [left, top, w, h], w, h)), parts = new Float64Array(PARTS * PARTS);
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) {
    parts[Math.floor(y * PARTS / h) * PARTS + Math.floor(x * PARTS / w)] += (seen[i] - cells[i]) ** 2;
  }
  // Over all parts these differences add up to 2 - 2 * correlation.
  return Math.min(1, correlation, 1 - 2 * Math.max(...parts));
}

/** Pixels that two boxes share. */
const shared = (a: Box, b: Box) => [0, 1].map(i => Math.max(0, Math.min(a[i] + a[i + 2], b[i] + b[i + 2]) - Math.max(a[i], b[i]))).reduce((w, h) => w * h);
const area = ([, , width, height]: Box) => width * height;

/** One hit for each symbol that looks like a sample at one of the scales, in reading order. None touches an excluded box. */
export function findSymbols(grey: Grey, samples: Sample[], scales: number[], excluded: Box[]): Hit[] {
  let work = 0;
  const spend = (more: number) => {
    if ((work += more) > WORK) throw new Error('This search takes too long. Use fewer samples or scales, a smaller plan, or samples with more detail');
  };
  requireBounded(samples, scales);
  const shapes = samples.flatMap((sample, i) => scales.map(scale => ({ kind: sample.kind, ...shaped(grey, sample, scale, `samples[${i}]`) })));
  const images = [softened(grey, new Uint16Array(grey.width * grey.height))];
  while (images.length < Math.max(...shapes.map(({ levels }) => levels.length))) images.push(halved(images.at(-1)!, shorts));

  const hits: Omit<Hit, 'alternatives'>[] = [];
  for (const { kind, levels, step } of shapes) {
    const start = levels.length - 1, cell = 2 ** start, between = step < cell, [{ width, height }] = levels;
    const halves = between ? copies(images[0], start, step) : [{ image: images[start], left: 0, top: 0 }];
    for (let peak of peaks(images[0], halves, levels[start], cell, step, spend)) {
      let score = 0;
      // A place between the cells is within a pixel already, and the copies on the way could miss it.
      for (let level = between ? 0 : Math.max(0, start - 1); level >= 0; level--) {
        const near = nearby(images[level], levels[level], [peak[0] / 2 ** level, peak[1] / 2 ** level]);
        score = near.score;
        peak = [near.place[0] * 2 ** level, near.place[1] * 2 ** level];
        spend(25 * levels[level].cells.length);
        if (score < PEAK) break;
      }
      const box: Box = [...peak, width, height];
      if (score < ACCEPT - TIE || excluded.some(other => shared(box, other))) continue;
      score = Number(likeness(images[0], levels[0], peak, score).toFixed(4));
      if (score >= ACCEPT - TIE) hits.push({ kind, box, score });
    }
  }
  // The best hit takes its symbol. Sorting is stable, so equal scores keep the order of the samples, the scales and the places.
  const kept: Hit[] = [];
  for (const hit of hits.sort((a, b) => b.score - a.score)) {
    const holder = kept.find(({ box }) => shared(box, hit.box) > SHARED * Math.min(area(box), area(hit.box)));
    if (!holder) {
      if (hit.score >= ACCEPT) kept.push({ ...hit, alternatives: [] });
    } else if (hit.score >= holder.score - TIE && [holder, ...holder.alternatives].every(({ kind }) => kind !== hit.kind)) {
      holder.alternatives.push({ kind: hit.kind, score: hit.score });
    }
  }
  return kept.sort(({ box: a }, { box: b }) => a[1] - b[1] || a[0] - b[0]);
}
