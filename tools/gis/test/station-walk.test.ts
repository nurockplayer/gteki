// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors

import { expect, it } from 'vitest';
import { stationGround, type Vec } from '../src/station-ground.js';
import { stationMesh } from '../src/station-mesh.js';
import { stationWalk } from '../src/station-walk.js';

async function corridor(length: number, height: number) {
  const mesh = stationMesh();
  for (const kind of ['floor', 'ceiling'] as const) {
    const h = kind === 'floor' ? 5 : 5 + height;
    // ENU with two separate floor plates and a narrow strip missing between them.
    for (const x of [0, length + .05]) {
      mesh.add({ kind, rings: [[[x, 0, h], [x + length, 0, h], [x + length, 1.8, h], [x, 1.8, h], [x, 0, h]]] });
    }
  }
  return (await mesh.finish()).parts;
}

it('chooses a repeatable start facing along a clear floor, with reversible movement', async () => {
  const parts = await corridor(33, 3);
  const report = stationWalk(parts);
  expect(stationWalk(parts)).toEqual(report);
  const { spawn, direction, clearMetres } = report.entry!;
  expect(clearMetres).toBeGreaterThanOrEqual(20);
  expect(Math.hypot(...direction)).toBeCloseTo(1);
  const ground = stationGround(parts);
  let foot: Vec = spawn;
  for (const sign of [1, -1]) {
    for (let i = 0; i < clearMetres * 10; ++i) {
      foot = ground.move(foot, direction[0] * sign / 10, direction[1] * sign / 10)!;
      expect(foot[1]).toBeCloseTo(5, 5);
      expect(foot[0] < 33).toBe(spawn[0] < 33);
    }
  }
  foot.forEach((v, i) => expect(v).toBeCloseTo(spawn[i], 5));
});

it('keeps a model inspection-only when every starting patch is obstructed or too short', async () => {
  expect(stationWalk(await corridor(30, 1.4)).entry).toBeNull();
  expect(stationWalk(await corridor(1.2, 3)).entry).toBeNull();
});
