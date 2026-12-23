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

const reach = (parts: Part[], spawn: Vec | null, links: { flight: number; low: Vec; high: Vec }[] = [],
  batches?: number, probes?: number) => stationReach(parts, stationGround(parts), spawn, links, batches, probes);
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

it('prioritises distinct target rooms by sample count before repeated gaps and detours', () => {
  const parts = [tiles([0, 3, 3.2, 8, 8.2, 14], [0, 12], 0, x => x !== 3 && x !== 8)];
  const report = reach(parts, [6, 0, 6]);
  expect(report.isolatedSamples).toEqual([72, 36]);
  expect(report.fromStart).toMatchObject({ targets: 2, targetSamples: 108 });
  expect(report.fromStart.breaks).toBeGreaterThan(2);
  expect(report.breaks.slice(0, 2).map(g => [g.target, g.targetSamples])).toEqual([[1, 72], [2, 36]]);
  expect(reach(parts, null).fromStart).toMatchObject({ targets: 0, targetSamples: 0 });

  const detour = reach([tiles([0, 5, 5.2, 10], [0, 10, 14], 0, (x, z) => x !== 5 || z === 10)], [2, 0, 2]);
  expect(detour.breaks.length).toBeGreaterThan(0);
  expect(detour.breaks.every(g => g.target === null && !g.targetSamples)).toBe(true);
  expect(detour.fromStart.targets).toBe(0);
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

/** Walk every repair both ways on a fresh index, standing at each waypoint. */
function replay(parts: Part[], { repairs }: ReturnType<typeof reach>) {
  const ground = stationGround(parts);
  for (const { path } of repairs) {
    for (const point of path) expect(ground.stand(point)![1]).toBeCloseTo(point[1], 6);
    for (let i = 1; i < path.length; i++) {
      for (const [p, q] of [[path[i - 1], path[i]], [path[i], path[i - 1]]]) {
        expect(ground.move(p, q[0] - p[0], q[2] - p[2])![1]).toBeCloseTo(q[1], 2);
      }
    }
  }
}

it('repairs a door between the lattice lanes with a bent path, without adding samples', () => {
  // The body clears this door only for z between 2.55 and 2.80; the lanes run at 2.5 and 2.83.
  const parts = [tiles(range(10), range(6)), wall(5, 0, 2.33), wall(5, 3.02, 6)];
  const report = reach(parts, [2, 0, 3]);
  expect(report).toMatchObject({ ...all(60), isolated: [], breaks: [] });
  expect(report.repairs).toHaveLength(1);
  expect(report.repairs[0].sizes).toEqual([30, 31]);
  expect(report.repairs[0].path.length).toBeGreaterThan(2);
  replay(parts, report);
  expect(reach(parts, [2, 0, 3])).toEqual(report);
});

it('repairs a diagonal passage between two rooms that only meet at a corner', () => {
  const lines = [0, 1, 2, 3, 4, 4.65, 5, 5.35, 6, 7, 8, 9, 10], middle = (v: number) => v >= 4.65 && v < 5.35;
  const parts = [tiles(lines, lines, 0, (x, z) => x < 5 === z < 5 || (middle(x) && middle(z)))];
  const report = reach(parts, null);
  expect(report).toMatchObject({ samples: 50, components: 1 });
  expect(report.repairs).toHaveLength(1);
  expect(report.repairs[0].sizes).toEqual([25, 25]);
  expect(report.repairs[0].path.flat().map(v => Math.round(v * 100) / 100)).toEqual([4.5, 0, 4.5, 5.5, 0, 5.5]);
  replay(parts, report);
});

it('reports each merge of a chain of offset doors with the sizes before any repair', () => {
  const parts = [
    tiles(range(10), range(6)), wall(5, 0, 2.33), wall(5, 3.02, 6), wall(6, 0, 3.33), wall(6, 4.02, 6),
  ];
  const report = reach(parts, [2, 0, 3]);
  expect(report).toMatchObject(all(60));
  expect(report.repairs.map(({ sizes }) => sizes).sort((p, q) => p[1] - q[1])).toEqual([[6, 24], [6, 31]]);
  replay(parts, report);
});

it.each([[4, 1], [1, 2]])('prioritises a large hall through a vestibule (start width %i, vestibule %i)', (start, width) => {
  const door = (x: number) => [wall(x, 0, 2.33), wall(x, 3.02, 6)];
  const far = [tiles(range(12), range(6)), ...door(6)];
  for (const part of far) for (let i = 1; i < part.positions.length; i += 3) part.positions[i] += 5;
  const length = start + width + 12;
  // Keep the exact spawn out of sight of the doorway, so its initial
  // attachment cannot connect the first two rooms before the repair pass.
  const report = reach([tiles(range(length), range(6)), ...door(start), ...door(start + width), ...far], [0.5, 0, 0.5]);
  expect(report.reachable).toBe(length * 6 + 1);
  expect(report.repairs).toHaveLength(3);
  expect(report.repairs[2].sizes).toEqual([36, 36]);
});

it.each<[string, Part[]]>([
  ['a door narrower than the body', [tiles(range(10), range(6)), wall(5, 0, 2.46), wall(5, 2.86, 6)]],
  ['a solid wall', [tiles(range(10), range(6)), wall(5, 0, 6)]],
  ['a narrow floor gap', [tiles(range(5), range(6)), tiles([5.05, 6, 7, 8, 9, 10], range(6))]],
  ['a step', [tiles(range(5), range(6)), tiles([5, 6, 7, 8, 9, 10], range(6), 0.1)]],
])('never repairs across %s', (_, parts) => {
  const blocked = { components: 2, reachable: 31, repairs: [] };
  expect(reach(parts, [2, 0, 3])).toMatchObject(blocked);
  const batched = reach(parts, [2, 0, 3], [], 16, 1);
  expect(batched).toMatchObject(blocked);
  expect(batched.repairBatches!.length).toBeGreaterThan(1);
  expect(batched.repairBatches!.at(-1)).toMatchObject({ merges: 0, remaining: 0 });
});

it('never repairs a way that whole sweeps pass but small steps cannot follow', () => {
  // Beyond the door the long floor falls 1 mm per metre, and a short level floor on top of it ends after 0.4 m.
  // A sweep from the door passes along the long floor. A body in small steps stays on the short one and is blocked.
  const long = tiles(range(10), range(6));
  for (let i = 0; i < long.positions.length; i += 3) long.positions[i + 1] = Math.min(0, 5 - long.positions[i]) / 1000;
  const parts = [long, tiles([0, 5.4], [0, 6]), wall(5, 0, 2.33), wall(5, 3.02, 6)];
  expect(stationGround(parts).move([5, 0, 8 / 3], 0.5, -1 / 6)![1]).toBeCloseTo(-0.0005, 6);
  expect(reach(parts, [8, 0, 3])).toMatchObject({ components: 2, reachable: 31, repairs: [] });
});

it.each<[string, number]>([
  ['there', 1], ['back', -1],
])('never joins samples along a side lane that small steps cannot follow %s, but tries the next one', (_, way) => {
  // A post closes the centre line of the only open row, which leaves the lanes on either side of it. The floors are
  // those of the case above. Mirrored, the first sample of the pair is on the low side, so only the way back is blocked.
  const rooms = (depth: number) => {
    const long = tiles(range(10), range(6));
    for (let i = 0; i < long.positions.length; i += 3) long.positions[i + 1] = Math.min(0, 5 - long.positions[i]) / 1000;
    const parts = [long, tiles([0, 5.4], [0, depth]), wall(5, 0, 1.9), wall(5, 2.45, 2.55), wall(5, 3.1, 6)];
    if (way < 0) for (const { positions: p } of parts) for (let i = 0; i < p.length; i += 3) p[i] = 10 - p[i];
    return parts;
  };
  const ground = stationGround(rooms(6));
  const height = (foot: Vec | null, dx: number, steps: number) => {
    for (let n = 0; n < steps && foot; n++) foot = ground.move(foot, dx / steps, 0);
    return foot && foot[1];
  };
  for (const lane of [13 / 6, 17 / 6]) {
    const level: Vec = [5 - way / 2, 0, lane], low: Vec = [5 + way / 2, -0.0005, lane];
    expect(height(level, way, 1)).toBeCloseTo(-0.0005, 6);
    expect(height(low, -way, 1)).toBeCloseTo(0, 6);
    expect(height(low, -way, 20)).toBeCloseTo(0, 6);
    expect(height(level, way, 20)).toBeNull();
  }
  expect(reach(rooms(6), [2, 0, 3])).toMatchObject({ components: 2, reachable: 31, repairs: [] });
  // With the short floor under the first lane only, the second lane joins the rooms, without a repair.
  expect(reach(rooms(2.5), [2, 0, 3])).toMatchObject({ ...all(60), repairs: [] });
});

it('never joins samples along a side lane that small steps leave on another floor', () => {
  // A level and a tilted floor cross just past a door beside the centre line, so the upper one differs on either side.
  // Whole sweeps end 4 mm from the sample's floor, close enough for a sweep. A body in small steps stays that far off.
  const tilted = tiles(range(10), range(6));
  for (let i = 0; i < tilted.positions.length; i += 3) tilted.positions[i + 1] = (tilted.positions[i] - 5.02) / 125;
  const parts = [tiles(range(10), range(6)), tilted, wall(5, 0, 2.4), wall(5, 3.3, 6)];
  expect(stationGround(parts).move([4.5, 0, 17 / 6], 1, 0)).toEqual([5.5, 0, 17 / 6]);
  expect(stationGround(parts).stand([5.5, 0.004, 17 / 6])![1]).toBeCloseTo(0.00384, 6);
  expect(reach(parts, [2, 0, 3])).toMatchObject({ samples: 61, components: 2, reachable: 31, repairs: [] });
});

it('continues the same repair queue in later batches and searches each pair once', () => {
  // A 5 cm floor gap parts the medium room from the hall. The small room has a door between the lattice lanes, and
  // its turn in the queue comes second. A budget of one probe makes every batch a single search.
  const parts = [
    tiles([...range(13), 13.05, 14.05, 15.05, 16.05, 17.05, 18.05], range(6), 0, x => x !== 13),
    wall(3, 0, 2.33), wall(3, 3.02, 6),
  ];
  const [one, two, full] = [1, 2, 16].map(batches => reach(parts, null, [], batches, 1));
  expect(one).toMatchObject({ components: 3, repairs: [], totals: { untriedRepairs: 23 } });
  expect(two).toMatchObject({ components: 2, repairs: [{ sizes: [18, 60] }], totals: { untriedRepairs: 11 } });
  expect(two.repairBatches).toMatchObject([
    { tried: 1, merges: 0, remaining: 23 }, { tried: 1, merges: 1, remaining: 11 },
  ]);
  expect(one.repairBatches).toEqual(two.repairBatches!.slice(0, 1));
  // It stops at the end of the queue, before the sixteenth batch, and never joins the medium room.
  expect(full.repairBatches!.map(({ remaining }) => remaining)).toEqual([23, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1, 0]);
  replay(parts, full);
  // A single pass within the default budget agrees down to the probe count: nothing was sampled or searched again.
  const { repairBatches, ...rest } = full;
  expect(rest).toEqual(reach(parts, null));
});
