// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors

import { NodeIO, type Document } from '@gltf-transform/core';
import { expect, it } from 'vitest';
import { stationMesh } from '../src/station-mesh.js';
import type { Category, Face, Point } from '../src/station-types.js';

const KINDS: Category[] = ['floor', 'wall', 'ceiling', 'door', 'window', 'fitment'];
const close = (...points: Point[]): Point[] => [...points, points[0]];
const square = (east: number, height: number, size = 4): Point[] =>
  close([east, 0, height], [east + size, 0, height], [east + size, size, height], [east, size, height]);
const floor: Face = { kind: 'floor', rings: [square(0, 0)] };

async function build(faces: Face[]) {
  const mesh = stationMesh();
  for (const face of faces) mesh.add(face);
  const { glb, stats } = await mesh.finish();
  return { document: await new NodeIO().readBinary(glb), stats };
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
