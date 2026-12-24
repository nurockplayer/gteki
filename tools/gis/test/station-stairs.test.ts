// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors

import { describe, expect, it } from 'vitest';
import type { Part, Vec } from '../src/station-ground.js';
import { stationStairs, type Flight } from '../src/station-stairs.js';
import { triangulate } from '../src/triangulate.js';

/** Horizontal rectangle; at angle 0 its width runs along x and its depth along z. */
interface Rect { at: Vec; angle: number; width: number; depth: number }

const mm = (v: number) => Math.round(v * 1000) / 1000;
const RISERS = 0.15;

/** Tread i is `spacing` further uphill than tread i-1. Uphill is +z at angle 0. */
function stair(options: {
  at?: Vec; angle?: number; count?: number; width?: number; depth?: number; spacing?: number; rise?: number;
} = {}): Rect[] {
  const { at: [x, y, z] = [12.3, -8.4, 45.6], angle = 0, count = 6, width = 2.4, depth = 0.3, rise = RISERS } = options;
  const spacing = options.spacing ?? depth;
  return Array.from({ length: count }, (_, i): Rect => ({
    at: [x - Math.sin(angle) * i * spacing, y + i * rise, z + Math.cos(angle) * i * spacing], angle, width, depth,
  }));
}

const moved = (rects: Rect[], dx: number, dy: number, dz: number) =>
  rects.map((rect): Rect => ({ ...rect, at: [rect.at[0] + dx, rect.at[1] + dy, rect.at[2] + dz] }));

/** One buffer with mm-rounded corners, no shared vertices, mixed winding and diagonals, and halves far apart. */
function part(rects: Rect[], kind: Part['kind'] = 'fitment', halves = [0, 1]): Part {
  const positions: number[] = [];
  for (const half of halves) {
    rects.forEach(({ at: [x, y, z], angle, width, depth }, i) => {
      const cos = Math.cos(angle), sin = Math.sin(angle);
      const corners = ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as const).map(([w, d]): Vec => {
        const a = w * width / 2, b = d * depth / 2;
        return [mm(x + a * cos - b * sin), mm(y), mm(z + a * sin + b * cos)];
      });
      const diagonals = [[[0, 1, 2], [0, 2, 3]], [[1, 2, 3], [1, 3, 0]]];
      const triangle = [...diagonals[i % 2]![half]!];
      if (i % 3 === 0) triangle.reverse();
      for (const corner of triangle) positions.push(...corners[corner]!);
    });
  }
  return { kind, positions: new Float32Array(positions), indices: Uint32Array.from({ length: positions.length / 3 }, (_, i) => i) };
}

/** Rings of points on a 2.4 x 0.3 m tread, in metres along its width and depth from one end of the front edge. */
type Polygon = [number, number][][];
const FRONT: Polygon = [[[0, 0], [0.01, 0], [2.39, 0], [2.4, 0], [2.4, 0.3], [0, 0.3]]];
const sides = (from: number, to: number): Polygon => [[[from, 0], [to, 0], [to, 0.05], [to, 0.3], [from, 0.3], [from, 0.05]]];
const strip = (from: number, to: number): Polygon => [[[0, from], [2.4, from], [2.4, to], [0, to]]];

/** Treads drawn as polygons and cut by the generator's own triangulation. Every polygon has its own mm-rounded vertices. */
function drawn(rects: Rect[], shape: (i: number) => Polygon[]): Part {
  const positions: number[] = [], indices: number[] = [];
  rects.forEach(({ at: [x, y, z], angle }, i) => {
    const cos = Math.cos(angle), sin = Math.sin(angle);
    for (const polygon of shape(i)) {
      const cut = triangulate(polygon.map((ring) => [...ring, ring[0]!].map(([w, d]): Vec => {
        const a = w - 1.2, b = d - 0.15;
        return [mm(x + a * cos - b * sin), mm(y), mm(z + a * sin + b * cos)];
      })))!;
      indices.push(...cut.indices.map((v) => positions.length / 3 + v));
      positions.push(...cut.positions.flat());
    }
  });
  return { kind: 'fitment', positions: new Float32Array(positions), indices: new Uint32Array(indices) };
}

function expectFlight(flight: Flight | undefined, rects: Rect[], rise = RISERS) {
  expect(flight).toBeDefined();
  expect(flight!.treads).toHaveLength(rects.length);
  rects.forEach(({ at }, i) => at.forEach((v, k) => expect(flight!.treads[i]![k]).toBeCloseTo(v, 2)));
  expect(flight!.width).toBeCloseTo(rects[0]!.width, 2);
  expect(flight!.run).toBeCloseTo(rects[0]!.depth, 2);
  expect(flight!.rise).toBeCloseTo(rise, 2);
}

/** Matches flights to expected stairs by their lowest tread, in any order. */
function expectFlights(flights: Flight[], ...stairs: Rect[][]) {
  expect(flights).toHaveLength(stairs.length);
  for (const rects of stairs) {
    expectFlight(flights.find(({ treads }) => {
      const near = (tread: Vec, at: Vec) => Math.hypot(...tread.map((v, k) => v - at[k]!)) < 0.01;
      return near(treads[0]!, rects[0]!.at) && near(treads.at(-1)!, rects.at(-1)!.at);
    }), rects);
  }
}

describe('stationStairs', () => {
  it.each([0, 37, 90, 143, 180, 266.5])('finds one flight, low to high, at %s degrees', (degrees) => {
    const rects = stair({ angle: degrees * Math.PI / 180 });
    expectFlights(stationStairs([part(rects)]), rects);
    expectFlights(stationStairs([part([...rects].reverse())]), rects);
  });

  it('needs four treads', () => {
    expect(stationStairs([part(stair({ count: 3 }))])).toEqual([]);
    expect(stationStairs([part(stair({ count: 4 }))])).toHaveLength(1);
  });

  it('reads floor and fitment, together or apart, and reports a repeated surface once', () => {
    const rects = stair({ angle: 0.4 });
    expectFlights(stationStairs([part(rects, 'floor')]), rects);
    expectFlights(stationStairs([part(rects, 'floor'), part(rects)]), rects);
    expectFlights(stationStairs([
      part(rects.filter((_, i) => i % 2 === 0), 'floor'), part(rects.filter((_, i) => i % 2 === 1)),
    ]), rects);
    expect(stationStairs([part(rects, 'wall'), part(rects, 'ceiling')])).toEqual([]);
  });

  it('separates interleaved side-by-side, opposite, crossing and stacked flights', () => {
    const base = stair({ count: 5 });
    const beside = moved(base, 2.4, 0, 0);
    const opposite = stair({ at: [7.5, -8.4, 46.8], angle: Math.PI, count: 5 });
    const crossing = stair({ at: [12.3, -8.4, 46.8], angle: Math.PI, count: 5 }); // shares the middle tread of base
    const above = moved(base, 0, 3, 0);
    const all = [base, beside, opposite, crossing, above];
    const mixed = base.flatMap((_, i) => all.map((rects) => rects[i]!));
    expectFlights(stationStairs([part(mixed)]), ...all);
  });

  it('splits at a landing instead of bridging it', () => {
    const lower = stair({ count: 5 });
    const landing: Rect = { at: [12.3, -7.65, 47.7], angle: 0, width: 2.4, depth: 1.5 };
    const upper = stair({ at: [12.3, -7.5, 48.6], count: 5 });
    expectFlights(stationStairs([part([...lower, landing, ...upper])]), lower, upper);
  });

  it.each([0.04, RISERS])('ignores the underside of steps %s m thick', (thickness) => {
    const rects = stair({ angle: 1.1 }), solid = [...moved(rects, 0, -thickness, 0), ...rects];
    expectFlights(stationStairs([part(solid)]), rects);
    expectFlights(stationStairs([drawn(solid, () => [sides(0, 2.4)])]), rects);
  });

  it.each<[string, Rect[]]>([
    ['stacked shelves', stair({ spacing: 0 })],
    ['level benches', stair({ rise: 0 })],
    ['tiered seating', stair({ rise: 0.4 })],
    ['gaps between treads', stair({ spacing: 0.35 })],
    ['overlapping treads', stair({ spacing: 0.2 })],
    ['a missing tread', stair({ count: 7 }).filter((_, i) => i !== 3)],
    ['uneven risers', stair().map((rect, i) => moved([rect], 0, i % 2 ? 0.03 : 0, 0)[0]!)],
    ['uneven widths', stair().map((rect, i) => ({ ...rect, width: i % 2 ? 2.4 : 2 }))],
    ['sideways drift', stair().map((rect, i) => moved([rect], i * 0.05, 0, 0)[0]!)],
    ['turning treads', stair().map((rect, i) => ({ ...rect, angle: i * 0.1 }))],
    ['narrow ledges', stair({ width: 0.4 })],
  ])('rejects %s', (_, rects) => {
    expect(stationStairs([part(rects)])).toEqual([]);
  });

  it.each<[string, Polygon[]]>([
    ['two points on the front edge', [FRONT]],
    ['a front strip joined to the rest', [strip(0, 0.1), strip(0.1, 0.3)]],
  ])('finds treads cut into four triangles by %s', (_, tread) => {
    const rects = stair({ angle: 0.4 }), treads = drawn(rects, () => tread);
    expect(treads.indices).toHaveLength(rects.length * 4 * 3);
    expectFlights(stationStairs([treads]), rects);
  });

  it.each<[string, Polygon[]]>([
    ['a missing patch', [[[[0, 0], [1, 0], [1, 0.1], [1.4, 0.1], [1.4, 0], [2.4, 0], [2.4, 0.3], [0, 0.3]]]]],
    ['a hole', [[...strip(0, 0.3), [[1, 0.1], [1, 0.2], [1.4, 0.2], [1.4, 0.1]]]]],
    ['a 5 mm slit', [strip(0, 0.1), strip(0.105, 0.3)]],
  ])('does not count a tread with %s', (_, broken) => {
    const rects = stair({ angle: 0.4, count: 7 });
    expect(stationStairs([drawn(rects, (i) => i === 3 ? broken : [FRONT])])).toEqual([]);
  });

  it('keeps the flights of plain treads as they are and adds each longer one once', () => {
    const angle = 0.4, left = stair({ angle, count: 8 });
    const right = moved(left, 2.4 * Math.cos(angle), 0, 2.4 * Math.sin(angle)); // every tread shares an edge with left
    const plain = part([...left.slice(0, 5), ...right.slice(0, 5)]);
    const flights = stationStairs([plain, drawn([...left.slice(5), ...right.slice(5)], () => [FRONT])]);
    expect(flights.slice(0, 2)).toEqual(stationStairs([plain]));
    expectFlights(flights.slice(2), left, right);
    expectFlights(stationStairs([part(left), drawn(left, () => [FRONT])]), left);
    // Only the lower treads are divided, so neither half is a flight of its own.
    expectFlights(stationStairs([drawn(left, (i) => i < 5 ? [sides(0, 1.2), sides(1.2, 2.4)] : [FRONT])]), left);
  });

  it('measures how far the steps go on beside a flight that covers part of their width', () => {
    // A plain strip between two slanted pieces: only all three together make another rectangle.
    const whole: Polygon[] = [
      [[[1, 0], [1.8, 0], [1.8, 0.3], [1, 0.3]]],
      [[[0, 0], [1, 0], [1, 0.3], [0.4, 0.3]]], [[[0, 0], [0.4, 0.3], [0, 0.3]]],
      [[[1.8, 0], [2.4, 0], [2.2, 0.3], [1.8, 0.3]]], [[[2.4, 0], [2.4, 0.3], [2.2, 0.3]]],
    ];
    const rects = stair({ angle: 0.4 }), [flight, ...others] = stationStairs([drawn(rects, () => whole)]);
    expect(others).toEqual([]);
    expect(flight!.width).toBeCloseTo(0.8, 2);
    // The width runs from right to left, seen going up.
    expect(flight!.sides![0]).toBeCloseTo(1, 2);
    expect(flight!.sides![1]).toBeCloseTo(1.4, 2);
    // The shortest step counts, and a flight over the whole width has nothing beside it.
    const [short] = stationStairs([drawn(rects, (i) => i === 2 ? whole.slice(0, 3) : whole)]);
    expect(short!.sides![0]).toBeCloseTo(0.4, 2);
    expect(short!.sides![1]).toBeCloseTo(1.4, 2);
    expect(stationStairs([part(rects)])[0]!.sides).toBeUndefined();
  });

  it('rejects half treads and sloped treads', () => {
    expect(stationStairs([part(stair(), 'fitment', [0])])).toEqual([]);
    const sloped = part(stair());
    // Tilt every tread by 5% across its width.
    for (let i = 0; i < sloped.positions.length; i += 3) sloped.positions[i + 1]! += sloped.positions[i]! * 0.05;
    expect(stationStairs([sloped])).toEqual([]);
  });
});
