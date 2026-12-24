// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors

import { NodeIO, type Document } from '@gltf-transform/core';
import { expect, it } from 'vitest';
import { stationGround } from '../src/station-ground.js';
import { stationMesh } from '../src/station-mesh.js';
import { stationStairs } from '../src/station-stairs.js';
import type { Category, Face, Point } from '../src/station-types.js';
import { triangulate } from '../src/triangulate.js';

const KINDS: Category[] = ['floor', 'wall', 'ceiling', 'door', 'window', 'fitment'];
const close = (...points: Point[]): Point[] => [...points, points[0]];
const square = (east: number, height: number, size = 4): Point[] =>
  close([east, 0, height], [east + size, 0, height], [east + size, size, height], [east, size, height]);
const floor: Face = { kind: 'floor', rings: [square(0, 0)] };

async function build(faces: Face[]) {
  const mesh = stationMesh();
  for (const face of faces) mesh.add(face);
  const { glb, ...rest } = await mesh.finish();
  return { document: await new NodeIO().readBinary(glb), ...rest };
}

/** Triangles of one category as [corners, stored normal of the first corner], in glTF axes. */
function triangles(document: Document, kind: Category) {
  const node = document.getRoot().listNodes().find((candidate) => candidate.getName() === kind)!;
  const primitive = node.getMesh()!.listPrimitives()[0];
  const positions = primitive.getAttribute('POSITION')!, normals = primitive.getAttribute('NORMAL')!, indices = primitive.getIndices()!;
  return Array.from({ length: indices.getCount() / 3 }, (_, triangle) => {
    const corners = [0, 1, 2].map((corner) => indices.getScalar(triangle * 3 + corner));
    return { corners: corners.map((index) => positions.getElement(index, [0, 0, 0])), normal: normals.getElement(corners[0], [0, 0, 0]) };
  });
}
/** Area signed by agreement between the winding and the stored normal. */
function signedArea({ corners: [a, b, c], normal }: ReturnType<typeof triangles>[number]) {
  const u = b.map((value, i) => value - a[i]), v = c.map((value, i) => value - a[i]);
  const cross = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  return cross.reduce((sum, value, i) => sum + value * normal[i], 0) / 2;
}

it('writes one exactly named node, mesh and double-sided material per category', async () => {
  const { document, stats } = await build(KINDS.map((kind, i) => ({ kind, rings: [square(i * 10, i)] })));
  const root = document.getRoot();
  expect(root.getDefaultScene()!.listChildren().map((node) => node.getName())).toEqual(KINDS);
  expect(root.listMeshes().map((mesh) => mesh.getName())).toEqual(KINDS);
  expect(root.listMeshes().every((mesh) => mesh.listPrimitives().length === 1)).toBe(true);
  expect(root.listMaterials().every((material) => material.getDoubleSided())).toBe(true);
  expect(new Set(root.listMaterials().map((material) => material.getBaseColorFactor().join())).size).toBe(KINDS.length);
  expect(stats).toEqual({ triangles: 12, rejected: 0, duplicates: 0, degenerate: 0, floor: 2, wall: 2, ceiling: 2, door: 2, window: 2, fitment: 2 });
});

it('converts station east, north, TP metres to glTF axes', async () => {
  const { document } = await build([{ kind: 'floor', rings: [close([10, 20, 3], [12, 20, 3], [10, 25, 3])] }]);
  const [{ corners, normal }] = triangles(document, 'floor');
  expect(corners).toEqual(expect.arrayContaining([[10, 3, -20], [12, 3, -20], [10, 3, -25]]));
  normal.forEach((value, i) => expect(value).toBeCloseTo([0, 1, 0][i], 6));
});

it('keeps an opening in a vertical wall, with normals that match the winding', async () => {
  const wall: Face = { kind: 'wall', rings: [
    close([0, 0, 0], [6, 0, 0], [6, 0, 3], [0, 0, 3]),
    close([2, 0, 1], [2, 0, 2], [4, 0, 2], [4, 0, 1]),
  ] };
  const { document } = await build([floor, wall]);
  const faces = triangles(document, 'wall');
  expect(faces.every((face) => signedArea(face) > 0)).toBe(true);
  expect(faces.reduce((sum, face) => sum + signedArea(face), 0)).toBeCloseTo(16, 5);
  for (const { corners, normal } of faces) {
    expect(Math.abs(normal[2])).toBeCloseTo(1, 6);
    const x = corners.reduce((sum, corner) => sum + corner[0], 0) / 3, y = corners.reduce((sum, corner) => sum + corner[1], 0) / 3;
    expect(x > 2 && x < 4 && y > 1 && y < 2).toBe(false);
  }
});

it('drops coincident faces whatever their winding, start vertex or category', async () => {
  const [a, b, c, d] = square(0, 0);
  const { stats } = await build([
    floor,
    { kind: 'floor', rings: [close(b, c, d, a)] },
    { kind: 'ceiling', rings: [close(d, c, b, a)] },
    { kind: 'wall', rings: [close([0, 0, 0], [4, 0, 0], [0, 0, 3])] },
    { kind: 'wall', rings: [close([0, 0, 3], [4, 0, 0], [0, 0, 0])] },
  ]);
  expect(stats).toMatchObject({ triangles: 3, floor: 2, ceiling: 0, wall: 1, duplicates: 5, rejected: 0 });
});

it('gives every kept triangle to the object of its polygon, through partial and total duplicates', async () => {
  const [a, b, c, d] = square(0, 0);
  // The ids are all the same: they are source data and identify nothing here.
  const room = { type: 'Room', id: '__proto__', name: 'room', parent: null };
  const object = (name: string | null) => ({ type: 'Surface', id: '__proto__', name, parent: room });
  const corners = object('corners'), wall = object('wall'), partial = object('partial'), unnamed = object(null);
  const faces: Face[] = [
    { kind: 'floor', rings: [close(a, b, c)], feature: corners },
    { kind: 'wall', rings: [close([0, 0, 0], [4, 0, 0], [4, 0, 3], [0, 0, 3])], feature: wall },
    { kind: 'floor', rings: [close(b, c, d)], feature: corners },
    // Whichever way this square is cut, one of its halves is a corner above.
    { kind: 'floor', rings: [close(a, b, c, d)], feature: partial },
    { kind: 'ceiling', rings: [close(d, c, b, a)], feature: object('copy of the square') },
    { kind: 'floor', rings: [close(c, a, b)], feature: object('copy of a corner') },
    { kind: 'floor', rings: [close([0, 0, 0], [1, 0, 0], [2, 0, 0])], feature: object('no area') },
    { kind: 'floor', rings: [square(10, 0)] },
    { kind: 'floor', rings: [square(20, 0)], feature: unnamed },
  ];
  const { document, stats, spans, features } = await build(faces);
  expect(stats).toMatchObject({ triangles: 9, floor: 7, wall: 2, ceiling: 0, duplicates: 4, rejected: 1 });
  expect(spans).toEqual([
    { category: 'floor', first: 0, count: 2, feature: 1 },
    { category: 'floor', first: 2, count: 1, feature: 2 },
    { category: 'floor', first: 3, count: 2, feature: null },
    { category: 'floor', first: 5, count: 2, feature: 3 },
    { category: 'wall', first: 0, count: 2, feature: 4 },
  ]);
  expect(features).toEqual([{ ...room, parent: null }, ...[corners, partial, unnamed, wall].map((feature) => ({ ...feature, parent: 0 }))]);
  // The corners of the GLB triangles themselves, not only their number, are those of the named object's polygons.
  const sources = [corners, partial, undefined, unnamed, wall];
  spans.forEach(({ category, first, count }, i) => {
    const owned = faces.filter(({ feature }) => feature === sources[i]).map(({ rings }) => rings[0].map(([east, north, height]) => `${east},${height},${-north}`));
    for (const triangle of triangles(document, category).slice(first, first + count)) {
      const keys = triangle.corners.map(([x, y, z]) => `${x},${y},${z}`);
      expect(owned.some((polygon) => keys.every((key) => polygon.includes(key)))).toBe(true);
    }
  });
});

it('rejects unclosed, zero-area, non-finite and float32-collapsed faces and keeps the rest', async () => {
  const { document, stats } = await build([
    floor,
    { kind: 'wall', rings: [] },
    { kind: 'wall', rings: [[[0, 0, 0], [1, 0, 0], [0, 0, 1]]] },
    { kind: 'wall', rings: [close([0, 0, 0], [1, 0, 0], [2, 0, 0])] },
    { kind: 'wall', rings: [close([0, 0, 0], [1, 0, 0], [0, 0, Number.NaN])] },
    { kind: 'wall', rings: [close([1000, 0, 0], [1000.000001, 0, 0], [1000, 0, 5])] },
  ]);
  expect(stats).toMatchObject({ triangles: 2, floor: 2, wall: 0, rejected: 5, degenerate: 1 });
  expect(document.getRoot().listNodes().map((node) => node.getName())).toEqual(['floor']);
});

it('keeps every face when the batch outgrows its first allocation', async () => {
  const { document, stats } = await build(Array.from({ length: 2000 }, (_, i): Face => ({ kind: 'floor', rings: [square(i * 5, 0)] })));
  expect(stats).toMatchObject({ triangles: 4000, floor: 4000, rejected: 0 });
  const faces = triangles(document, 'floor');
  expect(faces).toHaveLength(4000);
  expect(faces.reduce((sum, face) => sum + signedArea(face), 0)).toBeCloseTo(32000, 3);
});

it('writes no scene without a valid floor', async () => {
  const { document, stats } = await build([{ kind: 'wall', rings: [close([0, 0, 0], [4, 0, 0], [0, 0, 3])] }]);
  expect(document.getRoot().listScenes()).toHaveLength(0);
  expect(document.getRoot().listNodes()).toHaveLength(0);
  expect(stats).toMatchObject({ triangles: 1, floor: 0, wall: 1 });
});

/** Every start corner and both windings of a ring: earcut's diagonals depend on them. */
const variants = (...corners: Point[]): Point[][] => [corners, [...corners].reverse()]
  .flatMap((ring) => ring.map((_, i) => close(...ring.slice(i), ...ring.slice(0, i))));
/** Steepest triangle of the plain cut, as rise over plan distance. */
const steepest = (rings: Point[][]) => {
  const { positions, indices } = triangulate(rings)!;
  return Math.max(...Array.from({ length: indices.length / 3 }, (_, i) => {
    const [a, b, c] = indices.slice(3 * i, 3 * i + 3).map((index) => positions[index]);
    const u = b.map((value, k) => value - a[k]), v = c.map((value, k) => value - a[k]);
    return Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2]) / Math.abs(u[0] * v[1] - u[1] * v[0]);
  }));
};

it('walks both ways past a false steep needle, and keeps every corner, ring edge and hole', async () => {
  // The plate fills the south half of the opening. One corner of their seam is 0.2 mm out of line and 2 mm high.
  const outline = close([0, 0, 4.998], [9, 0, 4.998], [9, 5, 5], [0, 5, 5]), bent: Point = [4.5, 1.0002, 5.002];
  const plate: Face = { kind: 'floor', rings: [close([2, 1, 5], bent, [7, 1, 5], [7, 2, 5], [2, 2, 5])] };
  let needles = 0;
  for (const opening of variants([2, 1, 5], bent, [7, 1, 5], [7, 3, 5], [2, 3, 5])) {
    const rings = [outline, opening], corners = rings.flatMap((ring) => ring.slice(0, -1));
    if (steepest(rings) > 9) needles++;
    const { parts: [{ positions, indices }], parts } = await build([{ kind: 'floor', rings }, plate]);
    const ground = stationGround(parts);
    for (const x of [2.5, 4.5, 6.5]) {
      const there = ground.move([x, 5, -0.5], 0, -1), back = there && ground.move(there, 0, 1);
      expect(there?.[1]).toBeCloseTo(5, 2);
      expect(back?.[1]).toBeCloseTo(5, 2);
      // The north half of the opening is still a hole.
      expect(ground.stand([x, 5, -2.5])).toBeNull();
      expect(ground.move(there!, 0, -1.9)).toBeNull();
      expect(ground.move([x, 5, -3.4], 0, 1.9)).toBeNull();
    }

    expect(positions.slice(0, 3 * corners.length)).toEqual(new Float32Array(corners.flatMap(([e, n, h]) => [e, h, -n])));
    const uses = new Map<string, number>();
    let area = 0;
    for (let i = 0; i < 3 * corners.length; i += 3) { // nine corners and one hole make nine triangles
      const [a, b, c] = indices.subarray(i, i + 3);
      for (const edge of [[a, b], [b, c], [c, a]]) {
        const key = edge.sort((p, q) => p - q).join('-');
        uses.set(key, (uses.get(key) ?? 0) + 1);
      }
      area += Math.abs((corners[b][0] - corners[a][0]) * (corners[c][1] - corners[a][1]) -
        (corners[b][1] - corners[a][1]) * (corners[c][0] - corners[a][0])) / 2;
    }
    expect(area).toBeCloseTo(45 - 10 + 2.5 * 0.0002, 9);
    expect([...uses].filter(([, count]) => count === 1).map(([key]) => key).sort())
      .toEqual(['0-1', '1-2', '2-3', '0-3', '4-5', '5-6', '6-7', '7-8', '4-8'].sort());
  }
  expect(needles).toBeGreaterThan(0);
});

it('leaves every other steep triangle exactly as it was cut', async () => {
  const seam: Point[] = [[0, 0, 5], [4.7, -0.0002, 5.002], [9.6, 0, 5], [9.6, 4, 4.998], [0, 4, 4.998]];
  const cases: [Category, Point[]][] = [
    // A source triangle 12 m long, up to 0.4 m wide and 0.12 m high: 30%.
    ['floor', [[0, 0, 5.12], [12, 0, 5.12], [12.1, -0.4, 5]]],
    // A 2 cm lip across the room. Its short source edges rise 100%, so no cut avoids a steep face.
    ['floor', [[0, 0, 4.998], [4, 0, 4.998], [4.3, 2, 5], [4.3, 2.02, 5.02], [4, 4, 5.022], [0, 4, 5.022], [0, 2.02, 5.02], [0, 2, 5]]],
    // A shallow bay, 31% over 8 cm: no needle.
    ['floor', [[0, 0, 5], [1, 0, 5], [2.5, -0.08, 5.025], [4, 0, 5], [5, 0, 5], [5, 4, 4.998], [0, 4, 4.998]]],
    // A needle, but the floor's corners are up to 10 cm out of level.
    ['floor', seam.map(([e, n, h]): Point => e && n > 0 ? [e, n, h + 0.1] : [e, n, h])],
    // A needle beside exactly level floor, which other level floors may overlap.
    ['floor', seam.map(([e, n, h]): Point => [e, n, n > 0 ? 5 : h])],
    // A needle that is not in a floor.
    ['ceiling', seam],
  ];
  for (const [kind, corners] of cases) {
    let steep = 0;
    for (const ring of variants(...corners)) {
      if (steepest([ring]) > 0.25) steep++;
      const { indices } = triangulate([ring])!, { parts } = await build([{ kind, rings: [ring] }, floor]);
      expect(Array.from(parts.find((part) => part.kind === kind)!.indices.subarray(0, indices.length))).toEqual(indices);
    }
    expect(steep).toBeGreaterThan(0);
  }
});

it('leaves stair treads in the two halves that flights are found by', async () => {
  // Each front edge has the same bent corner, which earcut cuts off from this start, and the back is 1 mm higher.
  const treads = Array.from({ length: 5 }, (_, i): Face => {
    const north = 0.3 * i, height = 5 + 0.15 * i;
    return { kind: 'floor', rings: [close([1.2, north, height], [1.2, north + 0.3, height + 0.001], [0, north + 0.3, height + 0.001],
      [0, north, height], [0.6, north - 0.0002, height + 0.002])] };
  });
  expect(steepest(treads[0].rings)).toBeGreaterThan(9);
  const flights = stationStairs((await build(treads)).parts);
  expect(flights.map((flight) => flight.treads.length)).toEqual([5]);
});

/** The walker over floors added in the given order, or in reverse. */
async function groundOver(reverse: boolean, ...rings: Point[][]) {
  const faces = rings.map((ring): Face => ({ kind: 'floor', rings: [ring] }));
  return stationGround((await build(reverse ? faces.reverse() : faces)).parts);
}

it.each([false, true])('walks both ways off a plate level with the room under it (plate added first: %s)', async (plateFirst) => {
  // The room is cut exactly level under the plate. Past the plate's edge it falls towards its one low corner.
  const room = close([2.3, -0.0002, 5], [0, 0, 5], [0, 5.2, 5], [8.6, 5.2, 5], [8.6, 0, 5], [8, 0, 4.9935]);
  const plate = close([-0.6, 1.5, 5], [0.51, 1.5, 5], [0.51, 3.6, 5], [-0.6, 3.6, 5]);
  const ground = await groundOver(plateFirst, room, plate);
  // At 3.55 the falling part is already under the standing body.
  for (const [height, north] of [[5, 3.5], [4.98, 3.5], [5, 3.55]]) {
    const foot = ground.stand([0.5, height, -north]);
    expect(foot).toEqual([0.5, 5, -north]);
    const there = ground.move(foot!, 1, 0);
    expect(there?.[1]).toBeCloseTo(4.999, 3);
    expect(ground.move(there!, -1, 0)).toEqual(foot);
  }
});

it.each([false, true])('is stopped both ways by a plate 11 mm above the room under it (plate added first: %s)', async (plateFirst) => {
  const room = close([0, 6, 5], [10, 0, 5], [10.0001, 0.3, 4.9835], [9.9999, 4.5, 4.9977], [10, 6, 5]);
  const plate = close([9.5, 1, 5], [10.6, 1, 5], [10.6, 3, 5], [9.5, 3, 5]);
  const ground = await groundOver(plateFirst, room, plate);
  for (const height of [5, 4.98]) {
    const foot = ground.stand([8.5, height, -2]);
    expect(foot?.[1]).toBeCloseTo(4.9888, 4);
    expect(ground.move(foot!, 1, 0)).toBeNull();
    expect(ground.move([9.5, height, -2], -1, 0)).toBeNull();
  }
});

it.each([false, true])('stays on one of two floors 4 mm apart (higher added first: %s)', async (higherFirst) => {
  // The foot is exactly as near to both. Each floor goes on one way only, so a way out on both sides changes level.
  const ground = await groundOver(higherFirst, square(0, 0), square(2, 2 ** -8));
  expect([-2, 2].filter((east) => ground.move([3, 2 ** -9, -2], east, 0))).toHaveLength(1);
});
