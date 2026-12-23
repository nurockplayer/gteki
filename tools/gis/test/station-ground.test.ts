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

  it('crosses a seam whose two sides are divided at different points', () => {
    for (const flip of [false, true]) {
      const scene = world(origin,
        sheet('floor', [-3, 0], [-3, 3], 0, flip),
        sheet('floor', [0, 3], [-3, 0.5]), sheet('floor', [0, 3], [0.5, 3], 0, true));
      expectAt(scene.stand(0, 0, 0.5), [0, 0, 0.5]);
      expectAt(scene.move([-0.8, 0, 0.5], 1.6, 0), [0.8, 0, 0.5]);
      expectAt(scene.move([0.8, 0, 0.5], -1.6, 0), [-0.8, 0, 0.5]);
      expectAt(scene.move([0, 0, -0.5], 0, 1.8), [0, 0, 1.3]);
    }
    const staggered = world(origin,
      sheet('floor', [-3, 0], [-3, -0.25]), sheet('floor', [-3, 0], [-0.25, 3]),
      sheet('floor', [0, 3], [-3, 0.25]), sheet('floor', [0, 3], [0.25, 3]));
    expectAt(staggered.move([-0.8, 0, -0.5], 1.6, 1), [0.8, 0, 0.5]);
    expectAt(staggered.move([0.8, 0, 0.5], -1.6, -1), [-0.8, 0, -0.5]);
  });

  it('crosses a divided seam that is diagonal in plan and sloped', () => {
    // u runs along the seam and v across it, on a 3-4-5 basis whose corners are exact in float32.
    const tile = ([u0, u1]: Range, [v0, v1]: Range): Quad => ({
      kind: 'floor', flip: false,
      corners: ([[u0, v0], [u0, v1], [u1, v1], [u1, v0]] as const)
        .map(([u, v]): Vec => [3 * u - 4 * v, 0.25 * u, 4 * u + 3 * v]),
    });
    const scene = world(origin, tile([-1, 1], [-0.5, 0]), tile([-1, 0], [0, 0.5]), tile([0, 1], [0, 0.5]));
    expectAt(scene.stand(0, 0, 0), [0, 0, 0]);
    expectAt(scene.move([0.8, 0, -0.6], -1.6, 1.2), [-0.8, 0, 0.6]);
    expectAt(scene.move([-0.8, 0, 0.6], 1.6, -1.2), [0.8, 0, -0.6]);
  });

  it('crosses only the opposed part of a divided seam', () => {
    const scene = world(origin, sheet('floor', [-3, 0], [-3, 3]),
      sheet('floor', [0, 3], [-3, -0.5]), sheet('floor', [0, 3], [0.5, 3]));
    expectAt(scene.move([-0.8, 0, 1.5], 1.6, 0), [0.8, 0, 1.5]);
    expectAt(scene.move([-0.8, 0, -1.5], 1.6, 0), [0.8, 0, -1.5]);
    expectBlockedBetween(scene, [-0.8, 0, 0.6], [0.8, 0, 0.8]);
    expect(scene.stand(0, 0, 0.65)).toBeNull();
    expect(scene.stand(-0.1, 0, 0)).toBeNull();
  });

  it('crosses a divided seam where level floors overlap, but not past their common edge', () => {
    const long = sheet('floor', [-3, 0], [-3, 3]);
    const tiles = [sheet('floor', [0, 3], [-3, 0.5]), sheet('floor', [0, 3], [0.5, 3])];
    for (const extra of [sheet('floor', [0, 3], [-1, 1]), sheet('floor', [-3, 0], [-1, 1])]) {
      const scene = world(origin, long, ...tiles, extra);
      expectAt(scene.move([-0.8, 0, 0], 1.6, 0), [0.8, 0, 0]);
      expectAt(scene.move([0.8, 0, 0], -1.6, 0), [-0.8, 0, 0]);
    }
    // Both floors lie on the same side of the seam.
    const sameSide = world(origin, long, sheet('floor', [-2, 0], [-1, 1]));
    expect(sameSide.stand(0, 0, 0)).toBeNull();
    expect(sameSide.move([-0.8, 0, 0], 0.8, 0)).toBeNull();
  });

  /** The same quad divided along its other diagonal. */
  const recut = (quad: Quad): Quad => ({ ...quad, corners: [...quad.corners.slice(1), quad.corners[0]!] });
  /** Two differently divided floors that overlap for x in -0.5..0.5 and share no edge. */
  const overlap = (height: number | ((x: number) => number) = 0) => [
    sheet('floor', [-3, 0.5], [-3, 3], height), recut(sheet('floor', [-0.5, 3], [-2.5, 2.5], height, true))];

  it('crosses partly overlapping level floors in any direction', () => {
    const scene = world(origin, ...overlap());
    for (const [x, z] of [[0, 0], [0.5, 0.25], [-0.5, -1]] as const) expectAt(scene.stand(x, 0, z), [x, 0, z]);
    for (const [x, z] of [[0.8, 0], [0.7, 0.7], [0.6, -0.75], [0, 0.9]] as const) {
      expectAt(scene.move([-x, 0, -z], 2 * x, 2 * z), [x, 0, z]);
      expectAt(scene.move([x, 0, z], -2 * x, -2 * z), [-x, 0, -z]);
    }
    // Past z = 2.5 only the first floor remains, so its edge at x = 0.5 is an outer edge again.
    expect(scene.move([0, 0, 2.7], 0.8, 0)).toBeNull();
    expect(scene.stand(0.4, 0, 2.4)).toBeNull();
    expect(scene.stand(2.9, 0, 0)).toBeNull();
  });

  it('crosses overlapping level floors turned against each other', () => {
    // A 5 m square on a 3-4-5 basis, laid over the end of a straight floor.
    const turned: Quad = { kind: 'floor', flip: false, corners: [[0, 0, -3], [-3, 0, 1], [1, 0, 4], [4, 0, 0]] };
    const scene = world(origin, sheet('floor', [-4, 0], [-3, 3]), turned);
    // Each end is on one of the floors only.
    expectAt(scene.move([-1.4, 0, -1.5], 1.8, 0), [0.4, 0, -1.5]);
    expectAt(scene.move([0.4, 0, -1.5], -1.8, 0), [-1.4, 0, -1.5]);
    // Nearer the turned corner at 0, -3 the body leaves the straight floor beside it.
    expect(scene.move([-1.4, 0, -2.6], 1.8, 0)).toBeNull();
  });

  it('never joins overlapping floors that are sloped or at other heights', () => {
    expectBlockedBetween(world(origin, ...overlap((x) => 0.125 * x)), [-0.8, -0.1, 0], [0.8, 0.1, 0]);
    const [first, second] = [sheet('floor', [-3, 0.5], [-3, 3]), sheet('floor', [-0.5, 3], [-3, 3], 0.005)];
    expectBlockedBetween(world(origin, first, second), [-0.8, 0, 0], [0.8, 0.005, 0]);
  });

  it.each(BLOCKERS)('keeps clearance from a %s over overlapping level floors', (kind) => {
    for (const heights of [[0, 2.5], [0.1, 0.2], [1.5, 1.65]] as Range[]) {
      expectBlockedBetween(world(origin, ...overlap(), panel(kind, 0, [-3, 3], heights)), [-0.8, 0, 0], [0.8, 0, 0]);
    }
    expectBlockedBetween(world(origin, ...overlap(), sheet(kind, [-0.1, 0.1], [-3, 3], 1.5)), [-0.8, 0, 0], [0.8, 0, 0]);
    expectAt(world(origin, ...overlap(), sheet(kind, [-3, 3], [-3, 3], 2.25)).move([-0.8, 0, 0], 1.6, 0), [0.8, 0, 0]);
  });

  it('is blocked by a higher floor over overlapping level floors', () => {
    for (const y of [0.05, 1]) {
      const scene = world(origin, ...overlap(), sheet('floor', [-0.1, 0.1], [-3, 3], y));
      expectBlockedBetween(scene, [-0.8, 0, 0], [0.8, 0, 0]);
    }
  });

  it('keeps clearance and grade limits at a divided seam', () => {
    const tiles = (height: (x: number) => number = () => 0) => [sheet('floor', [-3, 0], [-3, 3], (x) => height(x)),
      sheet('floor', [0, 3], [-3, 0.5], (x) => height(x)), sheet('floor', [0, 3], [0.5, 3], (x) => height(x))];
    for (const x of [0, 0.4]) {
      expectBlockedBetween(world(origin, ...tiles(), panel('wall', x, [-3, 3], [0, 2.5])), [-0.8, 0, 0.5], [0.8, 0, 0.5]);
    }
    expectBlockedBetween(world(origin, ...tiles(), sheet('ceiling', [0.2, 0.4], [-3, 3], 1.5)), [-0.8, 0, 0.5], [0.8, 0, 0.5]);
    expectAt(world(origin, ...tiles((x) => Math.max(0, 0.125 * x))).move([-0.8, 0, 0.5], 1.6, 0), [0.8, 0.1, 0.5]);
    const steep = world(origin, ...tiles((x) => Math.max(0, 0.5 * x)));
    expectAt(steep.stand(-0.8, 0, 0.5), [-0.8, 0, 0.5]);
    expect(steep.move([-0.8, 0, 0.5], 1.6, 0)).toBeNull();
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

  /** One long floor edge at x = 0 facing two tiles that meet at z = 0.5. */
  const divided = (edit: (corner: Vec, tile: number) => Vec) => stationGround([
    sheet('floor', [-3, 0], [-3, 3]), sheet('floor', [0, 3], [-3, 0.5]), sheet('floor', [0, 3], [0.5, 3]),
  ].map((quad, tile) => part({ ...quad, corners: quad.corners.map((corner) => edit(corner, tile)) })));

  it('crosses a divided seam rotated off the axes, within float32 rounding', () => {
    const cos = Math.cos(0.4), sin = Math.sin(0.4);
    const turn = ([x, y, z]: Vec): Vec => [x * cos - z * sin, y, x * sin + z * cos];
    const [from, to] = [turn([-0.8, 0, 0.5]), turn([0.8, 0, 0.5])];
    expectAt(divided(turn).move(from, to[0] - from[0], to[2] - from[2]), to);
  });

  it('reports divided seams apart from whole ones', () => {
    // Whole seams: three quad diagonals and the edge between the two tiles.
    expect(divided((corner) => corner).stats).toMatchObject({
      floorTriangles: 6, floorSeams: 4, openFloorEdges: 10, partialSeamEdges: 3, closedSeamEdges: 3,
    });
  });

  it.each<{ defect: string; edit: (corner: Vec, tile: number) => Vec }>([
    { defect: 'a 0.1 mm slit', edit: ([x, y, z], tile) => [tile && x === 0 ? 1e-4 : x, y, z] },
    { defect: 'a 0.1 mm step', edit: ([x, y, z], tile) => [x, tile ? 1e-4 : y, z] },
    { defect: 'a middle vertex 0.1 mm off the line', edit: ([x, y, z], tile) => [tile && x === 0 && z === 0.5 ? 1e-4 : x, y, z] },
    { defect: 'a 0.1 mm gap between the tiles', edit: ([x, y, z], tile) => [x, y, tile === 2 && z === 0.5 ? 0.5001 : z] },
  ])('blocks a divided seam with $defect', ({ edit }) => {
    const ground = divided(edit);
    expect(ground.stand([-0.8, 0, 0.5])).not.toBeNull();
    expect(ground.move([-0.8, 0, 0.5], 1.6, 0)).toBeNull();
    expect(ground.move([0.8, 0, 0.5], -1.6, 0)).toBeNull();
  });

  it('crosses a divided seam whose tiles overlap by 0.1 mm', () => {
    const ground = divided(([x, y, z], tile) => [x, y, tile === 2 && z === 0.5 ? 0.4999 : z]);
    expectAt(ground.move([-0.8, 0, 0.5], 1.6, 0), [0.8, 0, 0.5]);
    expectAt(ground.move([0.8, 0, 0.5], -1.6, 0), [-0.8, 0, 0.5]);
  });

  it('finds a 0.1 mm slit or pinhole that overlapping level floors leave bare', () => {
    const sides = [sheet('floor', [-3, 0], [-3, 3]), sheet('floor', [1e-4, 3], [-3, 3])];
    const before = sheet('floor', [-1, 1], [-3, 0]), after = sheet('floor', [-1, 1], [1e-4, 3]);
    const slit = stationGround([...sides, before].map((quad) => part(quad)));
    const pinhole = stationGround([...sides, before, after].map((quad) => part(quad)));
    for (const ground of [slit, pinhole]) {
      expectAt(ground.move([-0.8, 0, -1], 1.6, 0), [0.8, 0, -1]);
      for (const z of [0, 0.2, -0.2]) {
        expect(ground.stand([0.05, 0, z])).toBeNull();
        expect(ground.move([-0.8, 0, z], 1.6, 0)).toBeNull();
        expect(ground.move([0.8, 0, z], -1.6, 0)).toBeNull();
      }
    }
    expect(slit.move([-0.8, 0, 1], 1.6, 0)).toBeNull();
    expectAt(pinhole.move([-0.8, 0, 1], 1.6, 0), [0.8, 0, 1]);
  });

  it.each([1e-4, -1e-4])('does not bridge a gap with a floor %d m off its height', (y) => {
    const scene = (height: number) => stationGround([sheet('floor', [-3, -0.1], [-3, 3]), sheet('floor', [0.1, 3], [-3, 3]),
      sheet('floor', [-0.5, 0.5], [-3, 3], height)].map((quad) => part(quad)));
    expectAt(scene(0).move([-0.8, 0, 0], 1.6, 0), [0.8, 0, 0]);
    expect(scene(y).move([-0.8, 0, 0], 1.6, 0)).toBeNull();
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
