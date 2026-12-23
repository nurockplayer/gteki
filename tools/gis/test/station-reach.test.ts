// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors

import { expect, it } from 'vitest';
import { stationGround, type Part, type Vec } from '../src/station-ground.js';
import { stationReach } from '../src/station-reach.js';

const range = (n: number) => Array.from({ length: n + 1 }, (_, i) => i);

/** Floor tiles between the given grid lines. Tiles share exact corners, so the kept ones are welded. */
function tiles(xs: number[], zs: number[], y = 0, keep: (x: number, z: number) => boolean = () => true): Part {
  const positions: number[] = [], indices: number[] = [];
  for (let i = 0; i + 1 < xs.length; i++) {
    for (let j = 0; j + 1 < zs.length; j++) {
      if (!keep(xs[i], zs[j])) continue;
      const v = positions.length / 3;
      for (const [x, z] of [[xs[i], zs[j]], [xs[i], zs[j + 1]], [xs[i + 1], zs[j + 1]], [xs[i + 1], zs[j]]]) {
        positions.push(x, y, z);
      }
      indices.push(v, v + 1, v + 2, v, v + 2, v + 3);
    }
  }
  return { kind: 'floor', positions: new Float32Array(positions), indices: new Uint32Array(indices) };
}

/** A 3 m high panel across the x axis. */
const wall = (x: number, z0: number, z1: number): Part => ({
  kind: 'fitment',
  positions: new Float32Array([x, 0, z0, x, 0, z1, x, 3, z1, x, 3, z0]),
  indices: new Uint32Array([0, 1, 2, 0, 2, 3]),
});

const reach = (parts: Part[], spawn: Vec | null, links: { flight: number; low: Vec; high: Vec }[] = []) =>
  stationReach(parts, stationGround(parts), spawn, links);
/** Every lattice sample plus the spawn. */
const all = (cells: number) => ({ samples: cells + 1, components: 1, reachable: cells + 1 });

it('reaches a whole open room without calling its corners dead ends', () => {
  const report = reach([tiles(range(10), range(10))], [5, 0, 5]);
  expect(report).toMatchObject({ ...all(100), isolated: [], deadEnds: [], breaks: [], spawnStands: true });
  expect(JSON.parse(JSON.stringify(report))).toEqual(report);
});

it('reports a narrow floor gap as a break and never crosses it', () => {
  const parts = [tiles([...range(6), 6.3, 7.3, 8.3, 9.3, 10.3, 11.3, 12.3], range(4), 0, x => x !== 6)];
  const report = reach(parts, [2, 0, 2]);
  expect(report.components).toBe(2);
  expect(report.reachable).toBe(6 * 4 + 1);
  expect(report.isolated).toHaveLength(1);
  expect(report.isolated[0][0]).toBeGreaterThan(6.3);
  expect(report.breaks.length).toBeGreaterThan(0);
  expect(report.fromStart.breaks).toBe(report.breaks.length);
  const noStart = reach(parts, null);
  expect(noStart.breaks.length).toBeGreaterThan(0);
  expect(noStart.fromStart.breaks).toBe(0);
  const ground = stationGround(parts);
  for (const { a, b } of report.breaks) {
    expect(a[0]).toBeLessThan(6);
    expect(b[0]).toBeGreaterThan(6.3);
    expect(ground.stand(a)).not.toBeNull();
    expect(ground.stand(b)).not.toBeNull();
    expect(ground.move(a, b[0] - a[0], b[2] - a[2])).toBeNull();
  }
});

it('separates rooms at a solid wall without listing the wall as a break', () => {
  const report = reach([tiles(range(10), range(6)), wall(5, 0, 6)], [2, 0, 3]);
  expect(report).toMatchObject({ components: 2, reachable: 5 * 6 + 1, breaks: [] });
  expect(report.totals.walledGaps).toBeGreaterThan(0);
});

it('finds a door that lies beside the lattice centre line', () => {
  // The body clears this door only for z between 2.62 and 3.08; the sample rows run at 2.5 and 3.5.
  const report = reach([tiles(range(10), range(6)), wall(5, 0, 2.4), wall(5, 3.3, 6)], [2, 0, 3]);
  expect(report).toMatchObject({ ...all(60), isolated: [], breaks: [] });
});

it('keeps stacked floors apart until stair links join them, across a landing between two flights', () => {
  const parts = [
    tiles(range(8), range(8)), tiles(range(2), range(2), 2.5), tiles(range(8), range(8), 5),
    tiles(range(8), range(8), 10), tiles(range(8), range(8), 15),
  ];
  const spawn: Vec = [6, 0, 6];
  const apart = reach(parts, spawn);
  expect(apart).toMatchObject({ components: 5, reachable: 65, breaks: [] });
  expect(apart.isolated.map(([, y]) => y).sort((a, b) => a - b)).toEqual([2.5, 5, 10, 15]);

  const links = [
    { flight: 0, low: [4, 0, 1] as Vec, high: [1.5, 2.5, 0.5] as Vec },
    { flight: 1, low: [1.5, 2.5, 1.5] as Vec, high: [4, 5, 4] as Vec },
    { flight: 2, low: [4, 10, 4] as Vec, high: [4, 15, 1] as Vec },
    { flight: 3, low: [4, 0, 6] as Vec, high: [20, 5, 20] as Vec }, // the upper end has no floor
  ];
  const joined = reach(parts, spawn, links);
  expect(joined.components).toBe(2);
  expect(joined.isolated).toHaveLength(1);
  expect(joined.isolated[0][1]).toBeGreaterThanOrEqual(10);
  expect(joined.links).toEqual([
    { flight: 0, low: true, high: true, reachable: true },
    { flight: 1, low: true, high: true, reachable: true },
    { flight: 2, low: true, high: true, reachable: false },
    { flight: 3, low: true, high: false, reachable: false },
  ]);
  // The same flights walked down: starting on the upper floor reaches the ground floor.
  expect(reach(parts, [6, 5, 6], links).reachable).toBe(joined.reachable);
});

it('marks the tip of a cul-de-sac once, unless a stair leaves from it', () => {
  const lower = tiles(range(24), range(12), 0, (x, z) => x < 12 || z === 5 || z === 6);
  const upper = tiles(range(10), range(10), 5);
  const spawn: Vec = [3, 0, 3];
  const { deadEnds } = reach([lower, upper], spawn);
  expect(deadEnds).toHaveLength(1);
  expect(deadEnds[0][0]).toBeGreaterThan(22);
  const elsewhere = reach([lower, upper], [5, 5, 5]);
  expect(elsewhere.deadEnds).toHaveLength(1);
  expect(elsewhere.fromStart.deadEnds).toBe(0);
  const link = { flight: 0, low: [23, 0, 6] as Vec, high: [5, 5, 5] as Vec };
  expect(reach([lower, upper], spawn, [link]).deadEnds).toEqual([]);
});

it('reaches nothing without a usable spawn', () => {
  const parts = [tiles(range(6), range(6))];
  for (const spawn of [null, [0, 0, 0] as Vec]) {
    expect(reach(parts, spawn)).toMatchObject({
      samples: 36, components: 1, reachable: 0, deadEnds: [], breaks: [], spawnStands: false,
    });
    expect(reach(parts, spawn).isolated).toHaveLength(1);
  }
});
