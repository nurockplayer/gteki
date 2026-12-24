// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors

/** Streams semantic station faces into one GLB: one node, mesh, primitive and material per category. */
import { Document, NodeIO } from '@gltf-transform/core';
import { toGltf, type Point3 } from './crs.js';
import type { Part } from './station-ground.js';
import type { Category, Face } from './station-types.js';
import { triangulate } from './triangulate.js';

/** Linear RGBA and roughness. Display colours only: the source carries no finish information. */
const MATERIALS: Record<Category, { color: [number, number, number, number]; roughness: number }> = {
  floor: { color: [0.42, 0.39, 0.34, 1], roughness: 0.7 },
  wall: { color: [0.76, 0.73, 0.66, 1], roughness: 0.9 },
  ceiling: { color: [0.88, 0.89, 0.9, 1], roughness: 0.95 },
  door: { color: [0.08, 0.22, 0.3, 1], roughness: 0.45 },
  window: { color: [0.4, 0.68, 0.78, 0.35], roughness: 0.1 },
  fitment: { color: [0.55, 0.25, 0.08, 1], roughness: 0.6 },
};
const CATEGORIES = Object.keys(MATERIALS) as Category[];

type Floats = Float32Array<ArrayBuffer>;
type Uints = Uint32Array<ArrayBuffer>;
type Feature = NonNullable<Face['feature']>;
interface Batch {
  positions: Floats; normals: Floats; indices: Uints; vertexCount: number; indexCount: number;
  /** Runs of kept triangles from one source object, end to end over the whole batch. */
  runs: { first: number; count: number; feature?: Feature }[];
}
/** Triangles `first` to `first + count - 1` of one category's GLB primitive. `feature` and `parent` are positions in the feature list. */
interface Span { category: Category; first: number; count: number; feature: number | null }
type FeatureRow = Omit<Feature, 'parent'> & { parent: number | null };

/** Typed columns keep the largest station to tens of bytes per vertex, unlike arrays of points. */
function reserve<T extends Floats | Uints>(column: T, length: number): T {
  if (length <= column.length) return column;
  const grown = new (column.constructor as new (length: number) => T)(Math.max(length, column.length * 2));
  grown.set(column);
  return grown;
}

export function stationMesh(provenance: Record<string, unknown> = {}): { add(face: Face): void; finish(): Promise<{ glb: Uint8Array; parts: Part[]; stats: Record<string, number>; spans: Span[]; features: FeatureRow[] }> } {
  const batches = Object.fromEntries(CATEGORIES.map((kind) => [kind, {
    positions: new Float32Array(3072), normals: new Float32Array(3072), indices: new Uint32Array(1024), vertexCount: 0, indexCount: 0, runs: [] as Batch['runs'],
  }])) as Record<Category, Batch>;
  const vertexIds = new Map<string, number>(), seen = new Set<string>();
  let rejected = 0, duplicates = 0, degenerate = 0;

  /** Vertices are the same when they are equal at the float32 precision the GLB stores. */
  const vertexId = (point: Point3): number => {
    const key = point.map(Math.fround).join(',');
    let id = vertexIds.get(key);
    if (id === undefined) vertexIds.set(key, id = vertexIds.size);
    return id;
  };
  const claim = (key: string): boolean => {
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  };

  return {
    add({ kind, rings, feature }) {
      const mesh = triangulate(rings, kind === 'floor');
      if (!mesh) { rejected++; return; }
      const ids = mesh.positions.map(vertexId);

      // The same polygon can triangulate along other diagonals when its winding or start differs, so compare its edges first.
      if (ids.length > 3) {
        const edges: string[] = [];
        let start = 0;
        for (const ring of rings) {
          const size = ring.length - 1;
          for (let i = 0; i < size; i++) {
            const a = ids[start + i], b = ids[start + (i + 1) % size];
            edges.push(a < b ? `${a}-${b}` : `${b}-${a}`);
          }
          start += size;
        }
        if (!claim(edges.sort().join(','))) { duplicates += mesh.indices.length / 3; return; }
      }

      const kept: number[] = [];
      let collapsed = 0;
      for (let i = 0; i < mesh.indices.length; i += 3) {
        const corners = mesh.indices.slice(i, i + 3), [a, b, c] = corners.map((index) => ids[index]);
        if (a === b || b === c || c === a) collapsed++;
        else if (claim([a, b, c].sort((x, y) => x - y).join(','))) kept.push(...corners);
        else duplicates++;
      }
      degenerate += collapsed;
      if (!kept.length) { if (collapsed * 3 === mesh.indices.length) rejected++; return; }

      const batch = batches[kind], normal = toGltf(mesh.normal), base = batch.vertexCount;
      const run = batch.runs.at(-1);
      if (run && run.feature === feature) run.count += kept.length / 3;
      else batch.runs.push({ first: batch.indexCount / 3, count: kept.length / 3, feature });
      batch.vertexCount += mesh.positions.length;
      batch.positions = reserve(batch.positions, batch.vertexCount * 3);
      batch.normals = reserve(batch.normals, batch.vertexCount * 3);
      batch.indices = reserve(batch.indices, batch.indexCount + kept.length);
      mesh.positions.forEach((point, i) => {
        batch.positions.set(toGltf(point), (base + i) * 3);
        batch.normals.set(normal, (base + i) * 3);
      });
      for (const index of kept) batch.indices[batch.indexCount++] = base + index;
    },

    async finish() {
      const stats: Record<string, number> = { triangles: 0, rejected, duplicates, degenerate };
      for (const kind of CATEGORIES) {
        stats[kind] = batches[kind].indexCount / 3;
        stats.triangles += stats[kind];
      }
      const parts: Part[] = [];
      const document = new Document();
      if (stats.floor > 0) {
        const buffer = document.createBuffer(), scene = document.createScene('station');
        document.getRoot().setDefaultScene(scene).setExtras(provenance);
        for (const kind of CATEGORIES) {
          const batch = batches[kind];
          if (!batch.indexCount) continue;
          // Collision uses the same float32 vertices and triangle order as the GLB.
          parts.push({ kind, positions: batch.positions.subarray(0, batch.vertexCount * 3),
            indices: batch.indices.subarray(0, batch.indexCount) });
          const { color, roughness } = MATERIALS[kind];
          const material = document.createMaterial(kind).setBaseColorFactor(color).setMetallicFactor(0).setRoughnessFactor(roughness)
            .setDoubleSided(true).setAlphaMode(color[3] < 1 ? 'BLEND' : 'OPAQUE');
          const vectors = (values: Floats) => document.createAccessor().setBuffer(buffer).setType('VEC3').setArray(values.subarray(0, batch.vertexCount * 3));
          const indices = document.createAccessor().setBuffer(buffer).setType('SCALAR').setArray(batch.indices.subarray(0, batch.indexCount));
          const primitive = document.createPrimitive().setAttribute('POSITION', vectors(batch.positions)).setAttribute('NORMAL', vectors(batch.normals))
            .setIndices(indices).setMaterial(material);
          scene.addChild(document.createNode(kind).setMesh(document.createMesh(kind).addPrimitive(primitive)));
        }
      }

      const features: FeatureRow[] = [], rows = new Map<Feature, number>();
      /** Parents come first. Source ids can repeat, so an object is known by itself and never by its id. */
      const rowOf = (feature: Feature | null | undefined): number | null => {
        if (!feature) return null;
        let row = rows.get(feature);
        if (row === undefined) {
          const parent = rowOf(feature.parent);
          rows.set(feature, row = features.length);
          features.push({ type: feature.type, id: feature.id, name: feature.name, parent });
        }
        return row;
      };
      const spans = CATEGORIES.flatMap((category) => batches[category].runs
        .map(({ first, count, feature }): Span => ({ category, first, count, feature: rowOf(feature) })));
      return { glb: await new NodeIO().writeBinary(document), parts, stats, spans, features };
    },
  };
}
