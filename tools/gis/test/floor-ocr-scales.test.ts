// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors

import { expect, it } from 'vitest';
import type { Pixels, ReadText, Seen } from '../src/floor-ocr.js';
import { joinRegions, regionsOf, type Box } from '../src/floor-ocr-regions.js';
import { readScales } from '../src/floor-ocr-scales.js';

const ENGINE = { name: 'Fixture', revision: 3, languages: ['ja-JP', 'en-US'] };
type Print = { text: string; box: Box };

/** White paper with a solid mark for each label. Its green value says which text it stands for. */
function draw(width: number, height: number, labels: Print[]): Pixels {
  const data = Buffer.alloc(4 * width * height, 255);
  labels.forEach(({ box: [left, top, w, h] }, i) => {
    for (let y = top; y < top + h; y++) for (let x = left; x < left + w; x++) data.set([0, 20 * i, 0], 4 * (y * width + x));
  });
  return { width, height, data };
}

/** Finds the marks in the pixels that it is given, as an engine would: it knows neither the plan nor the scale. */
function reader(labels: Print[]) {
  const calls: { plan: Pixels; regions: Box[]; seen: Seen[][] }[] = [];
  const readText: ReadText = async (plan, regions) => {
    // Beside a straight edge the red value is at most 75 inside a mark and at least 179 outside. At 3x a corner inside has 129.
    const dark = (x: number, y: number) => plan.data[4 * (y * plan.width + x)] < 160;
    const seen = regions.map(([left, top, width, height]) => {
      const marks: Box[] = [], right = left + width, bottom = top + height;
      for (let y = top; y < bottom; y++) for (let x = left; x < right; x++) {
        if (!dark(x, y)) continue;
        const known = marks.find(mark => x >= mark[0] && x < mark[0] + mark[2] && y < mark[1] + mark[3]);
        if (known) { x = known[0] + known[2] - 1; continue; }
        let w = 1, h = 1;
        while (x + w < right && dark(x + w, y)) w++;
        while (y + h < bottom && dark(x, y + h)) h++;
        marks.push([x, y, w, h]);
        x += w - 1;
      }
      return marks.map(([x, y, w, h]): Seen => {
        const green = plan.data[4 * ((y + (h >> 1)) * plan.width + x + (w >> 1)) + 1];
        return { text: labels[Math.round(green / 20)].text, confidence: 0.5, box: [(x - left) / width, 1 - (y + h - top) / height, w / width, h / height] };
      });
    });
    calls.push({ plan, regions, seen });
    return { engine: ENGINE, regions: seen };
  };
  return { calls, readText };
}
const printed = (pass: Print[]) => pass.map(({ text, box }) => ({ text, box }));

it('reads the original pixels first, in the same regions and with the same lines as without scales', async () => {
  const labels: Print[] = [{ text: 'A', box: [30, 20, 60, 12] }, { text: 'B', box: [2300, 150, 40, 10] }];
  const plan = draw(2400, 200, labels), before = Buffer.from(plan.data), { calls, readText } = reader(labels);
  const { engine, passes } = await readScales(plan, readText);
  expect(calls[0].plan).toBe(plan);
  expect(calls[0].regions).toEqual(regionsOf(2400, 200));
  expect(passes[0]).toEqual(joinRegions(calls[0].regions, calls[0].seen));
  expect(printed(passes[0])).toEqual(labels);
  expect(engine).toEqual({ ...ENGINE, name: 'Fixture, 1x/2x/3x' });
  expect([plan.width, plan.height, plan.data.equals(before)]).toEqual([2400, 200, true]);
}, 60_000);

it('finds every label once per scale, at its place on the original plan', async () => {
  const labels: Print[] = [
    { text: 'corner', box: [0, 0, 41, 9] },
    { text: 'on a seam', box: [600, 31, 47, 7] }, // At 3x the first tile ends at 666 and the second starts at 533.
    { text: 'longer than the overlap', box: [450, 201, 301, 11] },
    { text: 'below the seam', box: [777, 703, 35, 7] },
    { text: 'far corner', box: [1161, 891, 39, 9] },
  ];
  const { calls, readText } = reader(labels), { passes } = await readScales(draw(1200, 900, labels), readText);
  expect(passes.map(printed)).toEqual([labels, labels, labels]);
  const reads = calls.flatMap(call => call.seen).flat();
  expect(reads.filter(({ text }) => text === 'on a seam').length).toBeGreaterThan(passes.length);
}, 60_000);

it('interpolates between the pixels of the plan', async () => {
  const labels: Print[] = [{ text: 'A', box: [0, 0, 8, 8] }], { calls, readText } = reader(labels);
  await readScales(draw(16, 16, labels), readText);
  expect(calls).toHaveLength(3);
  for (const [i, scale] of [2, 3].entries()) {
    const { plan, regions } = calls[i + 1], size = 16 * scale, edge = 8 * scale;
    expect([plan.width, plan.height, regions]).toEqual([size, size, [[0, 0, size, size]]]);
    const along = Array.from({ length: size }, (_, at) => at), middle = edge / 2;
    // From the black mark to the white paper, over its right and its lower edge. Any smooth kernel will do.
    for (const places of [along.map(x => [x, middle]), along.map(y => [middle, y])]) {
      const colours = places.map(([x, y]) => [...plan.data.subarray(4 * (size * y + x), 4 * (size * y + x) + 3)]);
      expect(colours).toEqual(colours.map(([red]) => [red, red, red]));
      const shades = colours.map(([red]) => red), near = shades.slice(edge - scale, edge + scale);
      expect(Math.max(...shades.slice(0, edge - 2 * scale))).toBeLessThan(32);
      expect(Math.min(...shades.slice(edge + 2 * scale))).toBeGreaterThan(223);
      expect(near).toEqual(near.toSorted((a, b) => a - b));
      expect(shades[edge - 1]).toBeLessThan(128);
      expect(shades[edge]).toBeGreaterThan(127);
      // Repeated pixels would jump from 0 to 255 at once.
      expect(Math.max(...shades.slice(1).map((shade, at) => Math.abs(shade - shades[at])))).toBeLessThan(192);
    }
  }
});

it('covers a line that ends inside a pixel, and stays on the plan', async () => {
  const seen = (left: number, top: number, right: number, bottom: number): Seen =>
    ({ text: `${left}`, confidence: 1, box: [left / 100, 1 - bottom / 60, (right - left) / 100, (bottom - top) / 60] });
  const readText: ReadText = async () => ({ engine: ENGINE, regions: [[seen(10.4, 5.7, 30.1, 12.2), seen(-1, 40.9, 101, 61)]] });
  const { passes } = await readScales(draw(100, 60, []), readText);
  expect(passes.map(pass => pass.map(({ box }) => box))).toEqual(Array(3).fill([[10, 5, 21, 8], [0, 40, 100, 20]]));
});

it('leaves out the scales of a large plan that cost too much, and says so', async () => {
  const sizes: number[] = [], readText: ReadText = async ({ width, height }, regions) => {
    sizes.push(width * height);
    return { engine: ENGINE, regions: regions.map(() => []) };
  };
  const large = await readScales({ width: 4300, height: 3400, data: Buffer.alloc(4 * 4300 * 3400) }, readText);
  expect([large.engine.name, large.passes.length]).toEqual(['Fixture, 1x/2x', 2]);
  const enlarged = sizes.splice(0).slice(1);
  expect(Math.max(...enlarged)).toBeLessThanOrEqual(16e6);
  expect(enlarged.reduce((sum, size) => sum + size)).toBeLessThanOrEqual(300e6);

  const huge = await readScales({ width: 20_000, height: 4000, data: Buffer.alloc(4 * 20_000 * 4000) }, readText);
  expect([huge.engine.name, huge.passes, sizes]).toEqual(['Fixture, 1x', [[]], [80e6]]);
}, 60_000);

it.each([1, 2, 3])('passes on an engine error of read %i', async failing => {
  const error = new Error('Apple Vision did not read the plan');
  let reads = 0;
  const readText: ReadText = async (_, regions) => {
    if (++reads === failing) throw error;
    return { engine: ENGINE, regions: regions.map(() => []) };
  };
  await expect(readScales(draw(100, 60, []), readText)).rejects.toBe(error);
  expect(reads).toBe(failing);
});
