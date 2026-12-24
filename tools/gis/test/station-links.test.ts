// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors

import { describe, expect, it } from 'vitest';
import { stationGround, type Part, type Vec } from '../src/station-ground.ts';
import { stationWalk } from '../src/station-walk.ts';
import { stationLinks } from '../src/station-links.ts';

type Range = [number, number];
type Quad = { kind: Part['kind']; corners: Vec[] };
type Frame = { yaw: number; origin: Vec };

const RUN = 0.3, RISE = 0.17, STEPS = 10, END = STEPS * RUN;
const HOME: Frame = { yaw: 0, origin: [0, 0, 0] };

const sheet = (kind: Quad['kind'], [x0, x1]: Range, [z0, z1]: Range, y0: number, y1 = y0): Quad =>
  ({ kind, corners: [[x0, y0, z0], [x0, y0, z1], [x1, y1, z1], [x1, y1, z0]] });
/** Zero-thickness vertical panel across the stairs. */
const across = (kind: Quad['kind'], x: number, [z0, z1]: Range, [y0, y1]: Range): Quad =>
  ({ kind, corners: [[x, y0, z0], [x, y0, z1], [x, y1, z1], [x, y1, z0]] });
/** Zero-thickness vertical panel beside the stairs. */
const beside = (z: number, [x0, x1]: Range, [y0, y1]: Range): Quad =>
  ({ kind: 'wall', corners: [[x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]] });

// Ten steps climb along +x from the riser at x = 0. Tread i lies between x = 0.3i and 0.3(i + 1).
const height = (i: number) => (i + 1) * RISE;
const tread = (i: number, z: Range = [-0.6, 0.6]) => sheet('fitment', [i * RUN, (i + 1) * RUN], z, height(i));
const riser = (i: number) => across('fitment', i * RUN, [-0.6, 0.6], [i * RISE, height(i)]);
/** The top of a finish laid over the whole of tread i. */
const finish = (i: number, thickness: number) => sheet('fitment', [i * RUN, (i + 1) * RUN], [-0.6, 0.6], height(i) + thickness);
const lower = (y = 0, end = 0) => sheet('floor', [-3, end], [-2, 2], y);
const upper = (y = height(STEPS), start = END) => sheet('floor', [start, END + 3], [-2, 2], y);
const steps = Array.from({ length: STEPS }, (_, i) => i);
const stairs = [...steps.map((i) => tread(i)), ...steps.map(riser)];
const without = (i: number) => stairs.filter((_, n) => n !== i);

function place([x, y, z]: Vec, { yaw, origin }: Frame): Vec {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  return [origin[0] + c * x - s * z, origin[1] + y, origin[2] + s * x + c * z];
}
const flightAt = (frame: Frame) => ({
  treads: steps.map((i) => place([(i + 0.5) * RUN, height(i), 0], frame)), width: 1.2, run: RUN, rise: RISE,
});
/** Merge the quads into one part per kind, as station-mesh does. */
function partsOf(quads: Quad[], frame = HOME): Part[] {
  return [...new Set(quads.map(({ kind }) => kind))].map((kind) => {
    const own = quads.filter((quad) => quad.kind === kind);
    return {
      kind,
      positions: new Float32Array(own.flatMap(({ corners }) => corners.flatMap((corner) => place(corner, frame)))),
      indices: new Uint32Array(own.flatMap((_, n) => [0, 1, 2, 0, 2, 3].map((v) => 4 * n + v))),
    };
  });
}
function run(parts: Part[], flights = [flightAt(HOME)]) {
  return stationLinks(parts, stationGround(parts), flights);
}
function expectAt(actual: Vec, expected: Vec) {
  actual.forEach((value, axis) => expect(value).toBeCloseTo(expected[axis], 3));
}
function expectRejected(quads: Quad[], reason: RegExp) {
  const { links, rejected } = run(partsOf(quads));
  expect(links).toEqual([]);
  expect(rejected).toEqual([{ flight: 0, reason: expect.stringMatching(reason) }]);
}

describe('stationLinks', () => {
  it.each<Frame>([HOME, { yaw: 0.7, origin: [120, -14, -340] }, { yaw: Math.PI, origin: [-60, 3, 25] }])(
    'links the landings of an enclosed flight at yaw $yaw', (frame) => {
      const parts = partsOf([lower(), ...stairs, upper(),
        beside(-0.6, [-3, END + 3], [-0.2, 5]), beside(0.6, [-3, END + 3], [-0.2, 5]),
        // A soffit parallel to the stairs, and the underside of the steps.
        sheet('ceiling', [0, END], [-0.6, 0.6], 2.3, 2.3 + STEPS * RISE),
        sheet('fitment', [0, END], [-0.6, 0.6], -0.2, STEPS * RISE - 0.2)], frame);
      const { links, rejected } = run(parts, [flightAt(frame)]);
      expect(rejected).toEqual([]);
      expect(links).toHaveLength(1);
      expect(links[0].flight).toBe(0);
      expectAt(links[0].low, place([-0.35, 0, 0], frame));
      expectAt(links[0].high, place([END + 0.35, height(STEPS), 0], frame));
    });

  it('accepts landings level with the first and last steps', () => {
    const { links } = run(partsOf([lower(height(0)), ...stairs, upper(height(STEPS - 1))]));
    expect(links).toHaveLength(1);
    expect(links[0].low[1]).toBeCloseTo(height(0), 3);
    expect(links[0].high[1]).toBeCloseTo(height(STEPS - 1), 3);
  });

  it('uses the nearer landing where two floor edges meet without matching endpoints', () => {
    const { links } = run(partsOf([lower(0, -0.3), sheet('floor', [-0.3, 0], [-1, 1], 0), ...stairs, upper()]));
    expect(links).toHaveLength(1);
    expectAt(links[0].low, [-0.35, 0, 0]);
  });

  it('stands further out when only the stair assembly supports the end of the approach', () => {
    // Fitments can support a checked stair crossing, but never a free-standing foot.
    const { links } = run(partsOf([lower(0, -0.3), sheet('fitment', [-0.3, 0], [-1, 1], 0), ...stairs, upper()]));
    expect(links).toHaveLength(1);
    expectAt(links[0].low, [-0.6, 0, 0]);
    expectRejected([lower(0, -0.3), ...stairs, upper()], /unsupported at the lower landing/);
  });

  it.each<[string, Quad[]]>([
    ['a rail just outside the body', [beside(0.25, [-1, END + 1], [-0.5, 4])]],
    ['a beam with headroom', [sheet('ceiling', [1.5, 1.8], [-1, 1], height(5) + 2.1)]],
    ['a slab below the steps', [sheet('ceiling', [1.5, 1.8], [-1, 1], height(5) - 0.1)]],
  ])('ignores %s', (_, extra) => {
    expect(run(partsOf([lower(), ...stairs, upper(), ...extra])).links).toHaveLength(1);
  });

  it.each([0, -21.35, -40])('accepts a 30 mm finish that float32 stores slightly high, on stairs up from y = %d', (y) => {
    const frame: Frame = { yaw: 0, origin: [0, y, 0] }, exact = flightAt(frame);
    // Tread heights are measured from the same float32 vertices.
    const treads = exact.treads.map(([x, h, z]): Vec => [x, Math.fround(h), z]);
    expect(treads.some(([, h], i) => Math.fround(y + (height(i) + 0.03)) - h > 0.03)).toBe(true);
    const parts = partsOf([lower(), ...stairs, upper(), ...steps.map((i) => finish(i, 0.03))], frame);
    const { links, rejected } = run(parts, [{ ...exact, treads }]);
    expect(rejected).toEqual([]);
    expect(links).toHaveLength(1);
  });

  it.each<[string, Quad]>([
    ['a barrier across a tread', across('wall', 1.62, [-0.6, 0.6], [0, 4])],
    ['a thin post between tread centres', across('fitment', 1.52, [0.1, 0.11], [height(5), height(5) + 1])],
    ['a wall inside the body radius', beside(0.2, [1.6, 2], [0, 4])],
    ['a rail across at chest height', across('fitment', 2, [-0.6, 0.6], [height(6) + 1, height(6) + 1.05])],
    ['a low beam', sheet('ceiling', [1.5, 1.8], [-1, 1], height(5) + 1.6)],
    ['a kerb on a tread', across('fitment', 1.6, [-0.1, 0.1], [height(5), height(5) + 0.06])],
    ['a 31 mm finish on a tread', finish(5, 0.031)],
  ])('rejects %s', (_, barrier) => {
    expectRejected([lower(), ...stairs, upper(), barrier], /^blocked at tread [4-6]$/);
  });

  it('passes an obstacle on the centreline of a broad flight only where two lines side by side are clear', () => {
    const climb = (...barriers: Range[]) => run(partsOf([lower(), ...steps.map((i) => tread(i, [-2, 2])), upper(),
      ...barriers.map((z) => across('wall', 1.6, z, [0, 4]))]), [{ ...flightAt(HOME), width: 4 }]);
    const { links, rejected } = climb([-1.4, 0.8]);
    expect(rejected).toEqual([]);
    expect(links).toHaveLength(1);
    expectAt(links[0].low, [-0.35, 0, 1.25]);
    expectAt(links[0].high, [END + 0.35, height(STEPS), 1.25]);
    // A clear centreline stays in use.
    expectAt(climb([0.5, 2]).links[0].low, [-0.35, 0, 0]);
    // From side to side, and with a slot that only one line fits.
    for (const barriers of [[[-2, 2]], [[-1.4, 0.8], [1.5, 2]]] as Range[][]) {
      expect(climb(...barriers)).toEqual({ links: [], rejected: [{ flight: 0, reason: 'blocked at tread 5' }] });
    }
  });

  it('rejects a door between the standing point and the first step', () => {
    expectRejected([lower(), ...stairs, upper(), across('door', -0.1, [-0.6, 0.6], [0, 2])], /^blocked at the lower landing$/);
  });

  it('rejects a missing tread, a hole in one, and a tread narrower than the body', () => {
    expectRejected([lower(), ...without(5), upper()], /^unsupported at tread [45]$/);
    const holed = [tread(5, [-0.6, -0.1]), tread(5, [0, 0.6])];
    expectRejected([lower(), ...without(5), ...holed, upper()], /^unsupported at tread [45]$/);
    expectRejected([lower(), ...without(5), tread(5, [-0.15, 0.15]), upper()], /^unsupported at tread [45]$/);
  });

  it('does not let overlapping treads hide a hole', () => {
    const half = tread(5, [-0.6, 0]);
    expectRejected([lower(), ...without(5), half, half, half, upper()], /^unsupported at tread [45]$/);
  });

  it('rejects a gap between a landing and the steps', () => {
    expectRejected([lower(0, -0.1), ...stairs, upper()], /^unsupported at the lower landing$/);
    expectRejected([lower(), ...stairs, upper(undefined, END + 0.1)], /^unsupported at (tread 9|the upper landing)$/);
  });

  it('rejects missing floors and floors on another level', () => {
    expectRejected([...stairs, upper()], /lower end/);
    expectRejected([lower(), ...stairs], /upper end/);
    expectRejected([lower(-2 * RISE), ...stairs, upper()], /lower end/);
    expectRejected([lower(), ...stairs, upper(height(STEPS + 1))], /upper end/);
    // Something flat that is not floor does not make a landing.
    expectRejected([lower(), ...stairs, { ...upper(), kind: 'fitment' }], /upper end/);
  });

  it('rejects a flight whose measured treads skip a step, change height or turn', () => {
    const parts = partsOf([lower(), ...stairs, upper()]), flight = flightAt(HOME);
    const bent = (change: Vec) => ({
      ...flight, treads: flight.treads.map((t, i): Vec => i === 5 ? [t[0] + change[0], t[1] + change[1], t[2] + change[2]] : t),
    });
    const { links, rejected } = run(parts, [
      { ...flight, treads: flight.treads.filter((_, i) => i !== 5) }, bent([0, 0.1, 0]), bent([0, 0, 0.2]),
      { ...flight, treads: flight.treads.slice(0, 1) }, flight,
    ]);
    expect(rejected.map((entry) => entry.flight)).toEqual([0, 1, 2, 3]);
    expect(links.map((link) => link.flight)).toEqual([4]);
  });

  it('keeps separate flights apart and reports their own indices', () => {
    const far: Frame = { yaw: 1.2, origin: [40, 6, -25] }, blocked: Frame = { yaw: 0, origin: [0, 0, 30] };
    const parts = [
      ...partsOf([lower(), ...stairs, upper()]),
      ...partsOf([lower(), ...stairs, upper(), across('wall', 1.62, [-0.6, 0.6], [0, 4])], blocked),
      ...partsOf([lower(), ...stairs, upper()], far),
    ];
    const { links, rejected } = run(parts, [HOME, blocked, far].map(flightAt));
    expect(links.map(({ flight }) => flight)).toEqual([0, 2]);
    expect(rejected.map(({ flight }) => flight)).toEqual([1]);
    expectAt(links[1].high, place([END + 0.35, height(STEPS), 0], far));
  });
});

it('connects two surveyed floors in the generated analysis only when their stairs are clear', () => {
  const plates = [lower(), ...stairs, upper()];
  const { analysis } = stationWalk(partsOf(plates));
  expect(analysis.flights).toHaveLength(1);
  expect(analysis.links).toHaveLength(1);
  expect(analysis.reach.components).toBe(1);
  expect(analysis.reach.links).toEqual([{ flight: 0, low: true, high: true, reachable: true }]);
  const barrier = across('wall', 1.5, [-.6, .6], [0, 4]);
  const blocked = stationWalk(partsOf([...plates, barrier])).analysis;
  expect(blocked.flights).toHaveLength(1);
  expect(blocked.links).toEqual([]);
  expect(blocked.rejected[0].reason).toMatch(/blocked/);
  expect(blocked.reach.components).toBe(2);
  expect(blocked.reach.isolated).toHaveLength(1);
});

describe('a 4 m stair of which only a strip is cut into plain treads', () => {
  /** The rest of step i on one side: two slanted pieces, which make a rectangle only together with the strip. */
  const slanted = (i: number, [inner, outer]: Range): Quad[] => {
    const at = (end: number, part: number): Vec => [(i + end) * RUN, height(i), inner + part * (outer - inner)];
    return [[at(0, 0), at(1, 0), at(1, 0.4), at(0, 0.6)], [at(0, 0.6), at(1, 0.4), at(1, 1), at(0, 1)]]
      .map((corners) => ({ kind: 'fitment', corners }));
  };
  const mixed = (i: number, [from, to]: Range = [-0.4, 0.4]) =>
    [tread(i, [from, to]), ...slanted(i, [from, -2]), ...slanted(i, [to, 2])];
  const analyse = (step: (i: number) => Quad[], barriers: Range[], frame = HOME) => stationWalk(partsOf([
    lower(), ...steps.flatMap((i) => step(i)), upper(), ...barriers.map((z) => across('wall', 1.6, z, [0, 4]))], frame)).analysis;

  it('is crossed once beside equipment that blocks the strip', () => {
    const { flights, links, rejected, reach } = analyse(mixed, [[-0.6, 0.6]]);
    expect(flights).toHaveLength(1);
    expect(flights[0].treads).toEqual(analyse((i) => [tread(i, [-0.4, 0.4])], []).flights[0].treads);
    expect(flights[0].width).toBeCloseTo(0.8, 3);
    expect(rejected).toEqual([]);
    expect(links).toHaveLength(1);
    expect(links[0].flight).toBe(0);
    expectAt(links[0].low, [-0.35, 0, 1]);
    expectAt(links[0].high, [END + 0.35, height(STEPS), 1]);
    expect(reach.components).toBe(1);
  });

  it('is crossed once along a clear strip', () => {
    const { links, rejected } = analyse(mixed, [[0.5, 2]]);
    expect(rejected).toEqual([]);
    expect(links).toHaveLength(1);
    expectAt(links[0].low, [-0.35, 0, 0]);
  });

  it.each<[string, Range[]]>([
    ['a barrier from side to side', [[-2, 2]]],
    ['barriers on the strip and on both sides', [[-0.6, 0.6], [-2, -1], [1, 2]]],
    ['slots that just fit the body', [[-1.4, 1.4]]],
  ])('is not crossed past %s', (_, barriers) => {
    const { flights, links, rejected } = analyse(mixed, barriers);
    expect(flights).toHaveLength(1);
    expect(links).toEqual([]);
    expect(rejected).toEqual([{ flight: 0, reason: 'blocked at tread 5' }]);
  });

  it('is crossed only where every step reaches', () => {
    const broken = (...sections: Range[]) => (i: number) =>
      i === 7 ? [tread(i, [-0.4, 0.4]), ...sections.flatMap((section) => slanted(i, section))] : mixed(i);
    const { links } = analyse(broken([-0.4, -2]), [[-0.6, 0.6]]);
    expect(links).toHaveLength(1);
    expectAt(links[0].low, [-0.35, 0, -1]);
    expect(analyse(broken(), [[-0.6, 0.6]]).links).toEqual([]);
    expect(analyse(broken([-0.4, -1.3], [0.4, 1.3]), [[-0.6, 0.6]]).links).toEqual([]);
  });

  it('does not reach over a gap beside the strip, or over the underside of its steps', () => {
    // Sections apart from the strip are flights of their own.
    const apart = analyse((i) => [tread(i, [-0.4, 0.4]), ...slanted(i, [-0.41, -2]), ...slanted(i, [0.41, 2])], [[-0.6, 0.6]]);
    expect(apart.flights).toHaveLength(3);
    expect(apart.links.map(({ flight }) => flight)).toEqual([1, 2]);
    expect(apart.rejected).toEqual([{ flight: 0, reason: 'blocked at tread 5' }]);
    const under = (i: number) => mixed(i).map(({ kind, corners }): Quad =>
      ({ kind, corners: corners.map(([x, y, z]): Vec => [x, y - 0.1, z]) }));
    const raised = analyse((i) => [tread(i, [-0.4, 0.4]), ...under(i)], [[-0.6, 0.6]]);
    expect(raised.flights).toHaveLength(1);
    expect(raised.links).toEqual([]);
  });

  it('is not crossed again where a plain section beside the strip has a crossing', () => {
    const sections = (i: number) => [tread(i, [-2, -0.4]), tread(i, [-0.4, 0.4]), ...slanted(i, [0.4, 2])];
    const { flights, links, rejected } = analyse(sections, [[-0.6, 0.6]]);
    expect(flights.map(({ width }) => Math.round(width * 10))).toEqual([16, 8]);
    expect(links.map(({ flight }) => flight)).toEqual([0]);
    expectAt(links[0].low, [-0.35, 0, -1.2]);
    expect(rejected.map(({ flight }) => flight)).toEqual([1]);
    // With that section blocked as well, the one crossing keeps the body on the open side.
    const other = analyse(sections, [[-2, 0.6]]).links;
    expect(other).toHaveLength(1);
    expect(other[0].low[2]).toBeGreaterThan(0.6 + 0.22);
    expect(other[0].low[2]).toBeLessThan(2 - 0.22);
  });

  it.each<Frame>([HOME, { yaw: 0.7, origin: [120, -14, -340] }])('measures both sides from a strip off the middle at yaw $yaw', (frame) => {
    const { flights, links } = analyse((i) => mixed(i, [-0.1, 0.7]), [[-0.9, 2]], frame);
    expect(flights).toHaveLength(1);
    expect(links).toHaveLength(1);
    expectAt(links[0].low, place([-0.35, 0, -1.2], frame));
  });
});

describe('two flights in line', () => {
  // Four 0.23 m treads, a 2.8 m platform level with the fourth and six 0.3 m treads. No floor lies between them.
  const DECK = 4 * RISE, TOP = DECK + 6 * RISE, FAR = 0.92 + 2.8;
  const climb = (x: number, y: number, count: number, depth: number, z: Range = [-0.6, 0.6]) =>
    Array.from({ length: count }, (_, i) => sheet('fitment', [x + i * depth, x + (i + 1) * depth], z, y + (i + 1) * RISE));
  const deck = (x: Range, z: Range = [-0.6, 0.6]) => sheet('fitment', x, z, DECK);
  const first = [lower(), ...climb(0, 0, 4, 0.23)];
  const second = (x = FAR, z?: Range, floor: Part['kind'] = 'floor') =>
    [...climb(x, DECK, 6, 0.3, z), sheet(floor, [x + 1.8, x + 4.8], [-2, 2], TOP)];

  it('are one crossing over the measured platform between them', () => {
    const beam = sheet('ceiling', [1.2, 3.1], [-1, 1], DECK + 1.8);
    const { analysis } = stationWalk(partsOf([...first, deck([0.92, FAR]), ...second(), beam]));
    expect(analysis.flights.map(({ treads }) => treads.length)).toEqual([4, 6]);
    expect(analysis.rejected).toEqual([]);
    expect(analysis.links).toHaveLength(1);
    const [{ flight, flights, low, high, landing }] = analysis.links;
    expect({ flight, flights }).toEqual({ flight: 0, flights: [0, 1] });
    expectAt(low, [-0.35, 0, 0]);
    expectAt(landing![0], [0.92 + 0.115, DECK, 0]);
    expectAt(landing![1], [FAR - 0.15, DECK, 0]);
    expectAt(high, [FAR + 1.8 + 0.35, TOP, 0]);
    expect(analysis.reach.components).toBe(1);
    expect(analysis.reach.links).toEqual([{ flight: 0, low: true, high: true, reachable: true }]);
  });

  it.each<[string, Quad[]]>([
    ['a gap in the platform', [deck([0.92, 2.2]), deck([2.3, FAR]), ...second()]],
    ['a barrier on the platform', [deck([0.92, FAR]), ...second(), across('door', 2.3, [-0.6, 0.6], [DECK, DECK + 2])]],
    ['a low beam over the platform', [deck([0.92, FAR]), ...second(), sheet('ceiling', [2.2, 2.5], [-1, 1], DECK + 1.7)]],
    ['no floor at the top', [deck([0.92, FAR]), ...second(FAR, undefined, 'fitment')]],
    // A 10 mm slit down the middle keeps the detector from finding this step.
    ['one step the detector missed',
      [deck([0.92, 1.22], [-0.6, -0.005]), deck([0.92, 1.22], [0.005, 0.6]), ...second(1.22)]],
    ['a sideways offset', [deck([0.92, FAR]), ...second(FAR, [-0.54, 0.66])]],
  ])('stay apart with %s', (_, rest) => {
    const { analysis } = stationWalk(partsOf([...first, ...rest]));
    expect(analysis.flights).toHaveLength(2);
    expect(analysis.links).toEqual([]);
    expect(analysis.rejected).toEqual([
      { flight: 0, reason: 'no standable floor at the upper end' }, { flight: 1, reason: 'no standable floor at the lower end' },
    ]);
  });

  it('stay apart beside the longer flight that a step of two joined halves makes', () => {
    const analyse = (...step: Quad[]) => stationWalk(partsOf([...first, ...step, ...second(1.22)])).analysis;
    const { flights, links, rejected } = analyse(deck([0.92, 1.22], [-0.6, 0]), deck([0.92, 1.22], [0, 0.6]));
    expect(flights.map(({ treads }) => treads.length)).toEqual([4, 6, 7]);
    // The first two are the flights found without the step. The third is the step and then the upper flight.
    expect(flights.slice(0, 2)).toEqual(analyse().flights);
    expectAt(flights[2].treads[0], [0.92 + 0.15, DECK, 0]);
    expect(flights[2].treads.slice(1)).toEqual(flights[1].treads);
    expect(links).toEqual([]);
    expect(rejected).toEqual([
      { flight: 0, reason: 'no standable floor at the upper end' },
      { flight: 1, reason: 'no standable floor at the lower end' },
      { flight: 2, reason: 'no standable floor at the lower end' },
    ]);
  });
});
