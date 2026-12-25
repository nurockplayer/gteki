// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors

// Reads one floor plan as it is and again enlarged, because Vision misses text of a few pixels. Every scale keeps its own
// lines, in pixels of the original plan. Enlarged pixels stay in memory, one region at a time.

import type { Pixels, Reading, ReadText } from './floor-ocr.js';
import { joinRegions, regionsOf, type Box, type Line, type Seen } from './floor-ocr-regions.js';
import { readTextOffline, withVision } from './floor-ocr-vision.js';

const SCALES = [2, 3];
/** The largest enlarged region to hold at once. Every tile fits, and the whole of a plan up to about 1300 x 1300 at 3x. */
const REGION_PIXELS = 16e6;
/** The most enlarged pixels to read for one plan, overlaps included. All but long strips get 2x at the 40 megapixels that floor-ocr accepts. */
const TOTAL_PIXELS = 300e6;

/** For `count` enlarged pixels from `start`: the four source pixels around each, and their Catmull-Rom weights. */
function samples(start: number, count: number, scale: number, size: number) {
  const at = new Int32Array(4 * count), weights = new Float64Array(4 * count);
  for (let i = 0; i < count; i++) {
    const place = (start + i + 0.5) / scale - 0.5, before = Math.floor(place), t = place - before;
    for (let k = 0; k < 4; k++) at[4 * i + k] = Math.min(size - 1, Math.max(0, before - 1 + k));
    weights.set([t * (t * (2 - t) - 1) / 2, (t * t * (3 * t - 5) + 2) / 2, t * (t * (4 - 3 * t) + 1) / 2, t * t * (t - 1) / 2], 4 * i);
  }
  return { at, weights };
}

/** One region of the plan enlarged `scale` times, without the rest of it. The region is in enlarged pixels. */
function enlarge(plan: Pixels, scale: number, [left, top, width, height]: Box): Pixels {
  const { at, weights } = samples(left, width, scale, plan.width), rows = samples(top, height, scale, plan.height), source = plan.data;
  const first = 4 * at[0], end = 4 * at[4 * width - 1] + 4;
  const data = new Uint8ClampedArray(4 * width * height).fill(255), row = new Float64Array(4 * plan.width);
  for (let y = 0; y < height; y++) {
    const [a, b, c, d] = rows.at.subarray(4 * y, 4 * y + 4).map(line => 4 * line * plan.width), [p, q, r, s] = rows.weights.subarray(4 * y, 4 * y + 4);
    for (let i = first; i < end; i++) row[i] = p * source[a + i] + q * source[b + i] + r * source[c + i] + s * source[d + i];
    for (let x = 0; x < width; x++) {
      const k = 4 * x, to = 4 * y * width + k;
      const e = 4 * at[k], f = 4 * at[k + 1], g = 4 * at[k + 2], h = 4 * at[k + 3], t = weights[k], u = weights[k + 1], v = weights[k + 2], w = weights[k + 3];
      for (let i = 0; i < 3; i++) data[to + i] = t * row[e + i] + u * row[f + i] + v * row[g + i] + w * row[h + i];
    }
  }
  return { width, height, data: Buffer.from(data.buffer) };
}

/** The whole pixels of the plan that an enlarged box touches. */
function original([x, y, width, height]: Box, scale: number): Box {
  const left = Math.floor(x / scale), top = Math.floor(y / scale);
  return [left, top, Math.ceil((x + width) / scale) - left, Math.ceil((y + height) / scale) - top];
}

/** The lines of the plan at 1x, then at each larger scale that TOTAL_PIXELS allows. The engine's name ends with the scales read. */
export async function readScales(pixels: Pixels, readText: ReadText = readTextOffline): Promise<{ engine: Reading['engine']; passes: Line[][] }> {
  // On its own, readTextOffline starts the engine for every call. All scales can share one.
  if (readText === readTextOffline) return withVision(shared => readScales(pixels, shared));
  const native = regionsOf(pixels.width, pixels.height), { engine, regions: seen } = await readText(pixels, native);
  const passes = [joinRegions(native, seen)], read = ['1x'];
  let budget = TOTAL_PIXELS;
  for (const scale of SCALES) {
    const regions = regionsOf(scale * pixels.width, scale * pixels.height), area = ([, , width, height]: Box) => width * height;
    // The whole of a large plan is left out. A line that is too long for every tile then has its reading at 1x only.
    const fits = (region: Box) => area(region) <= REGION_PIXELS;
    budget -= regions.filter(fits).reduce((sum, region) => sum + area(region), 0);
    if (budget < 0) break;
    const found: Seen[][] = [];
    for (const region of regions) {
      const [, , width, height] = region;
      found.push(fits(region) ? (await readText(enlarge(pixels, scale, region), [[0, 0, width, height]])).regions[0] : []);
    }
    passes.push(joinRegions(regions, found).map(line => ({ ...line, box: original(line.box, scale) })));
    read.push(`${scale}x`);
  }
  return { engine: { ...engine, name: `${engine.name}, ${read.join('/')}` }, passes };
}
