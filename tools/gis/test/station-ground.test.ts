// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors

import { describe, expect, it } from 'vitest';
import { stationGround, type Part, type Vec } from '../src/station-ground.js';

type Kind = Part['kind'];
type Range = [number, number];
/** A quad in scene-local metres, Y up; `world` moves it to the frame under test. */
interface Quad { kind: Kind; corners: Vec[]; flip: boolean }

const BLOCKERS: Kind[] = ['wall', 'ceiling', 'door', 'window', 'fitment'];

/** Horizontal or sloped rectangle; unflipped triangles face up. */
const sheet = (kind: Kind, [x0, x1]: Range, [z0, z1]: Range, height: number | ((x: number, z: number) => number) = 0, flip = false): Quad => {
  const corners = ([[x0, z0], [x0, z1], [x1, z1], [x1, z0]] as const)
    .map(([x, z]): Vec => [x, typeof height === 'number' ? height : height(x, z), z]);
  return { kind, corners, flip };
};
/** Zero-thickness vertical panel at one x, facing along x. */
const panel = (kind: Kind, x: number, [z0, z1]: Range, [y0, y1]: Range, flip = false): Quad =>
  ({ kind, corners: [[x, y0, z0], [x, y0, z1], [x, y1, z1], [x, y1, z0]], flip });
const floor = (y = 0, flip = false): Quad => sheet('floor', [-3, 3], [-3, 3], y, flip);

const part = ({ kind, corners, flip }: Quad, [ox, oy, oz]: Vec = [0, 0, 0]): Part => ({
  kind,
  positions: new Float32Array(corners.flatMap(([x, y, z]) => [x + ox, y + oy, z + oz])),
  indices: new Uint32Array(flip ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3]),
});

function world([ox, oy, oz]: Vec, ...quads: Quad[]) {
  const ground = stationGround(quads.map((quad) => part(quad, [ox, oy, oz])));
  const place = ([x, y, z]: Vec): Vec => [x + ox, y + oy, z + oz];
  const local = (point: Vec | null): Vec | null => point && [point[0] - ox, point[1] - oy, point[2] - oz];
  return {
    stand: (...point: Vec) => local(ground.stand(place(point))),
    move: (foot: Vec, dx: number, dz: number) => local(ground.move(place(foot), dx, dz)),
  };
}

/** Horizontal tolerance covers float32 spacing (about 4 mm) at projected coordinates. */
function expectAt(actual: Vec | null, [x, y, z]: Vec) {
  expect(actual).not.toBeNull();
  expect(actual![0]).toBeCloseTo(x, 2);
  expect(actual![1]).toBeCloseTo(y, 3);
  expect(actual![2]).toBeCloseTo(z, 2);
}

/** Both ends are safe, so a null move can only come from what lies between them. */
function expectBlockedBetween(scene: ReturnType<typeof world>, from: Vec, to: Vec) {
  expectAt(scene.stand(...from), from);
  expectAt(scene.stand(...to), to);
  expect(scene.move(from, to[0] - from[0], to[2] - from[2])).toBeNull();
  expect(scene.move(to, from[0] - to[0], from[2] - to[2])).toBeNull();
}

describe.each<{ frame: string; origin: Vec }>([
  { frame: 'near the origin', origin: [0, 0, 0] },
  { frame: 'at Japanese plane-rectangular magnitudes', origin: [-11000, -12.5, 35000] },
])('stationGround $frame', ({ origin }) => {
  it.each([false, true])('stands and walks on a wide floor (flipped winding: %s)', (flip) => {
    const scene = world(origin, floor(0, flip));
    expectAt(scene.stand(0, 0, 0), [0, 0, 0]);
    expectAt(scene.stand(0.5, 0.02, -1), [0.5, 0, -1]);
    expectAt(scene.stand(0.5, -0.02, -1), [0.5, 0, -1]);
    expectAt(scene.move([-1, 0, 1], 1.5, -1), [0.5, 0, 0]);
  });

  it('crosses exact shared edges between separate parts of mixed winding', () => {
    const scene = world(origin,
      sheet('floor', [-3, 0], [-3, 0]), sheet('floor', [0, 3], [-3, 0], 0, true),
      sheet('floor', [-3, 0], [0, 3], 0, true), sheet('floor', [0, 3], [0, 3]));
    expectAt(scene.stand(0, 0, 0), [0, 0, 0]);
    expectAt(scene.stand(0, 0, 1), [0, 0, 1]);
    expectAt(scene.move([-0.8, 0, 1], 1.6, 0), [0.8, 0, 1]);
    expectAt(scene.move([-0.6, 0, -0.6], 1.2, 1.2), [0.6, 0, 0.6]);
    expectAt(scene.move([0, 0, -0.8], 0, 1.6), [0, 0, 0.8]);
  });

  it('rejects a narrow slit under any part of the footprint', () => {
    const scene = world(origin, sheet('floor', [-3, -0.03], [-3, 3]), sheet('floor', [0.03, 3], [-3, 3]));
    expect(scene.stand(0, 0, 0)).toBeNull();
    expect(scene.stand(0.15, 0, 0)).toBeNull();
    expect(scene.move([0.15, 0, -0.5], 0, 1)).toBeNull();
    expectBlockedBetween(scene, [-0.8, 0, 0], [0.8, 0, 0]);
  });

  it('rejects a small hole beside the centre line', () => {
    const scene = world(origin,
      sheet('floor', [-3, 3], [-3, -0.05]), sheet('floor', [-3, 3], [0.05, 3]),
      sheet('floor', [-3, -0.05], [-0.05, 0.05]), sheet('floor', [0.05, 3], [-0.05, 0.05]));
    expectAt(scene.stand(0, 0, 1.5), [0, 0, 1.5]);
    expect(scene.stand(0.1, 0, 0.1)).toBeNull();
    // Travel along z, so both ends stay clear of the seams around the hole.
    expectBlockedBetween(scene, [0.1, 0, -0.9], [0.1, 0, 0.9]);
  });

  it('keeps the whole footprint inside floor edges and off missing corners', () => {
    const scene = world(origin, floor());
    expectAt(scene.stand(2.5, 0, 0), [2.5, 0, 0]);
    for (const [x, z] of [[2.9, 0], [2.85, 2.85], [4, 0]]) expect(scene.stand(x, 0, z)).toBeNull();
    expect(scene.move([2, 0, 0], 0.9, 0)).toBeNull();
    expect(scene.move([2, 0, 0], 1.5, 0)).toBeNull();
    expect(scene.move([2.9, 0, 0], -1, 0)).toBeNull();

    const bend = world(origin, sheet('floor', [-3, 0], [-3, 3]), sheet('floor', [0, 3], [0, 3]));
    expectBlockedBetween(bend, [-0.5, 0, -0.7], [0.7, 0, 0.5]);
  });

  it('never jumps a gap or a step between disconnected floors', () => {
    const gap = world(origin, sheet('floor', [-3, -0.2], [-3, 3]), sheet('floor', [0.2, 3], [-3, 3]));
    expectBlockedBetween(gap, [-0.8, 0, 0], [0.8, 0, 0]);
    const step = world(origin, sheet('floor', [-3, 0], [-3, 3]), sheet('floor', [0, 3], [-3, 3], 0.12));
    expectBlockedBetween(step, [-0.8, 0, 0], [0.8, 0.12, 0]);
  });

  it('keeps stacked levels apart', () => {
    const scene = world(origin, floor(), floor(-4), panel('wall', 0.5, [-3, 3], [-4, -1]));
    expectAt(scene.stand(0, 0, 0), [0, 0, 0]);
    expectAt(scene.stand(0, -4, 0), [0, -4, 0]);
    for (const y of [0.2, -0.2, -2, -3.8]) expect(scene.stand(0, y, 0)).toBeNull();
    expectAt(scene.move([0, 0, 0], 1, 0), [1, 0, 0]);
    expectAt(scene.move([0, -4, 0], -1, 0), [-1, -4, 0]);
    expectBlockedBetween(scene, [0, -4, 0], [1, -4, 0]);
  });

  it('treats another floor inside the body as a blocker', () => {
    for (const y of [0.1, 1]) {
      const scene = world(origin, floor(), floor(y));
      expect(scene.stand(0, 0, 0)).toBeNull();
      expectAt(scene.stand(0, y, 0), [0, y, 0]);
    }
    const shelf = world(origin, floor(), sheet('floor', [0.6, 1], [-3, 3], 1));
    expectBlockedBetween(shelf, [0, 0, 0], [1.6, 0, 0]);
  });

  describe.each(BLOCKERS)('%s', (kind) => {
    it.each<{ part: string; heights: Range }>([
      { part: 'full height', heights: [0, 2.5] },
      { part: 'low', heights: [0.1, 0.2] },
      { part: 'head height', heights: [1.5, 1.65] },
    ])('blocks as a zero-thickness $part panel, either winding, without sliding', ({ heights }) => {
      for (const flip of [false, true]) {
        const scene = world(origin, floor(), panel(kind, 0, [-3, 3], heights, flip));
        expect(scene.stand(0.1, 0, 0)).toBeNull();
        expectBlockedBetween(scene, [-0.8, 0, 0], [0.8, 0, 0]);
        expect(scene.move([-0.5, 0, 0], 0.4, 1)).toBeNull();
        expectAt(scene.move([-0.5, 0, -0.5], 0, 1), [-0.5, 0, 0.5]);
      }
    });

    it('limits headroom only when it is lower than the body', () => {
      const low = world(origin, floor(), sheet(kind, [-3, 3], [-3, 3], 1.5));
      expect(low.stand(0, 0, 0)).toBeNull();
      const high = world(origin, floor(), sheet(kind, [-3, 3], [-3, 3], 2.25));
      expectAt(high.move([0, 0, 0], 1, 0), [1, 0, 0]);
      const beam = world(origin, floor(), sheet(kind, [-0.1, 0.1], [-3, 3], 1.5));
      expectBlockedBetween(beam, [-0.8, 0, 0], [0.8, 0, 0]);
    });

    it('is never support', () => {
      expect(world(origin, sheet(kind, [-3, 3], [-3, 3])).stand(0, 0, 0)).toBeNull();
    });
  });

  it('does not tunnel past a 2 cm sliver anywhere along the sweep', () => {
    for (const x of [0.3, 0.47, 0.71, 0.95, 1.13, 1.38, 1.6]) {
      const beside = (z: number) => world(origin, floor(), panel('fitment', x, [z, z + 0.02], [1, 1.02]));
      expectBlockedBetween(beside(0.13), [0, 0, 0], [1.9, 0, 0]);
      expectBlockedBetween(beside(-0.15), [0, 0, 0], [1.9, 0, 0]);
      expectAt(beside(0.5).move([0, 0, 0], 1.9, 0), [1.9, 0, 0]);
    }
  });

  it('detects a sliver wholly inside the body', () => {
    expect(world(origin, floor(), panel('fitment', 0.1, [0.04, 0.06], [1, 1.02])).stand(0, 0, 0)).toBeNull();
  });

  it('walks up, down and across gentle ramps, in either winding', () => {
    for (const flip of [false, true]) {
      const ramp = world(origin, sheet('floor', [-3, 3], [-3, 3], (x) => 0.1 * x, flip));
      expectAt(ramp.stand(1, 0.11, 0), [1, 0.1, 0]);
      expectAt(ramp.move([-0.8, -0.08, 0], 1.6, 0), [0.8, 0.08, 0]);
      expectAt(ramp.move([0.8, 0.08, 0], -1.6, 0), [-0.8, -0.08, 0]);
      expectAt(ramp.move([1, 0.1, -0.5], 0, 1), [1, 0.1, 0.5]);
    }
  });

  it('rejects excessive grade, including grade split across both axes', () => {
    for (const height of [(x: number) => 0.5 * x, (x: number, z: number) => 0.22 * x + 0.22 * z]) {
      const scene = world(origin, sheet('floor', [-3, 3], [-3, 3], height));
      expect(scene.stand(0, 0, 0)).toBeNull();
      expect(scene.move([0, 0, 0], 0.5, 0)).toBeNull();
    }
    const hump = world(origin,
      sheet('floor', [-3, -0.4], [-3, 3]), sheet('floor', [-0.4, 0], [-3, 3], (x) => 0.5 * (x + 0.4)),
      sheet('floor', [0, 0.4], [-3, 3], (x) => 0.5 * (0.4 - x)), sheet('floor', [0.4, 3], [-3, 3]));
    expectBlockedBetween(hump, [-0.8, 0, 0], [0.8, 0, 0]);
  });

  it('rejects unsupported starts and sweeps longer than 2 m', () => {
    const scene = world(origin, floor());
    expect(scene.move([0, 0.5, 0], 1, 0)).toBeNull();
    expect(scene.move([4, 0, 0], -1.5, 0)).toBeNull();
    expect(scene.move([-1.5, 0, 0], 3, 0)).toBeNull();
    expect(scene.move([0, 0, 1.5], 0, -3)).toBeNull();
  });

  it('returns null for non-finite points and displacements', () => {
    const scene = world(origin, floor());
    for (const bad of [NaN, Infinity, -Infinity]) {
      for (const point of [[bad, 0, 0], [0, bad, 0], [0, 0, bad]] as Vec[]) {
        expect(scene.stand(...point)).toBeNull();
        expect(scene.move(point, 0.5, 0)).toBeNull();
      }
      expect(scene.move([0, 0, 0], bad, 0)).toBeNull();
      expect(scene.move([0, 0, 0], 0, bad)).toBeNull();
    }
  });
});

describe('stationGround input geometry', () => {
  it('has no ground without parts', () => {
    const ground = stationGround([]);
    expect(ground.stand([0, 0, 0])).toBeNull();
    expect(ground.move([0, 0, 0], 1, 0)).toBeNull();
  });

  const wall = part(panel('wall', 2.5, [-3, 3], [0, 2]));
  const good = part(floor());

  it('accepts the intact wall used by the malformed cases', () => {
    expectAt(stationGround([good, wall]).move([0, 0, 0], 1, 0), [1, 0, 0]);
  });

  // Throwing and returning null are both closed; dropping the broken part and walking on is not.
  it.each<{ defect: string; broken: Part }>([
    { defect: 'a non-finite vertex', broken: { ...wall, positions: wall.positions.with(0, NaN) } },
    { defect: 'an out-of-range index', broken: { ...wall, indices: wall.indices.with(1, 99) } },
    { defect: 'an incomplete triangle', broken: { ...wall, indices: wall.indices.slice(0, 5) } },
    { defect: 'an incomplete vertex', broken: { ...wall, positions: wall.positions.slice(0, 11) } },
  ])('fails closed on $defect', ({ broken }) => {
    let result: Vec | null = null;
    try {
      result = stationGround([good, broken]).move([0, 0, 0], 1, 0);
    } catch { /* closed */ }
    expect(result).toBeNull();
  });
});
