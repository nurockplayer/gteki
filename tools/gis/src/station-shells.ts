// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors

/** Measured LOD1 building shells around one station-build model: spatial context only, never walkable or routable. */
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { copyFile, mkdir, mkdtemp, readFile, rename, rm, unlink, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { Document, NodeIO } from '@gltf-transform/core';
import { assertPathWithinStore, ensurePrivateStore, readJson, safeSourceId, writeJson } from './common.js';
import { scanContextFeatures, type ContextFeatureRecord } from './context-scan.js';
import { assertAxis, toGltf } from './crs.js';
import { stationEnuProjector } from './station-enu.js';
import { triangulate } from './triangulate.js';

/** One local .gml, relative to the manifest or absolute, and the exact bldg:Building gml:ids to take from it. */
interface ShellSource { file: string; source: string; license: string; credit: string; member: string; sha256: string; ids: string[] }
interface StationReport {
  schema: string; id: string;
  frame: { crs: string; origin: [number, number, number]; gltfAxes: string[]; units: string };
  source: string; member: string; sourceSha256: string; license: string; credit: string;
  navigation_use: string; geometry_status: string;
  model: { file: string; sha256: string };
}
interface Shell { positions: number[]; normals: number[]; indices: number[] }

async function sha256(file: string): Promise<string> {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
}

/** The report, once its model has the recorded digest and its frame is the one station-build writes. */
export async function readStationReport(dir: string): Promise<StationReport> {
  const report = await readJson<StationReport>(join(dir, 'report.json'));
  if (report?.schema !== 'gteki.station-build/1' || typeof report.id !== 'string') throw new Error('Not a station-build report: ' + dir);
  safeSourceId(report.id);
  const [lat, lon] = report.frame?.origin ?? [];
  if (!isDeepStrictEqual(report.frame, { crs: 'EPSG:6697', origin: [lat, lon, 0], gltfAxes: ['east', 'height', '-north'], units: 'm' })) {
    throw new Error('Unsupported station frame ' + JSON.stringify(report.frame));
  }
  assertAxis([lat, lon, 0]);
  const glb = await readFile(join(dir, 'station.glb'));
  if (report.model?.sha256 !== createHash('sha256').update(glb).digest('hex')) throw new Error('station.glb does not match the SHA-256 in its report');
  // station-build writes these fields into both files. The digest covers the model only, so an edited report could move or relabel it.
  const { source, member, sourceSha256, license, credit, navigation_use, geometry_status, frame } = report;
  const embedded = (await new NodeIO().readBinary(glb)).getRoot().getExtras();
  if (!isDeepStrictEqual(embedded, { source, member, sourceSha256, license, credit, navigation_use, geometry_status, frame })) {
    throw new Error('station.glb does not embed the frame and provenance in its report: ' + JSON.stringify(embedded));
  }
  return report;
}

async function readManifest(path: string): Promise<ShellSource[]> {
  const entries = await readJson<ShellSource[]>(path);
  if (!Array.isArray(entries) || !entries.length) throw new Error('The shell manifest must list at least one source');
  const seen = new Set<string>();
  for (const entry of entries) {
    for (const key of ['file', 'source', 'license', 'credit', 'member'] as const) {
      if (typeof entry[key] !== 'string' || !entry[key].trim()) throw new Error('Shell source needs ' + key);
    }
    for (const url of [entry.source, entry.license]) {
      if (new URL(url).protocol !== 'https:') throw new Error('Shell sources and licences must use HTTPS');
    }
    if (!Array.isArray(entry.ids) || !entry.ids.length) throw new Error('Shell source needs ids: ' + entry.member);
    for (const id of entry.ids) {
      if (typeof id !== 'string' || !id.trim()) throw new Error('Shell source needs gml:id strings: ' + entry.member);
      if (seen.has(id)) throw new Error('Building is listed more than once: ' + id);
      seen.add(id);
    }
  }
  return entries;
}

type Project = ReturnType<typeof stationEnuProjector>;

/** The whole measured solid or nothing: a missing or undrawable face would show an opening the building does not have. */
function shellOf(record: ContextFeatureRecord, project: Project): Shell {
  const shell: Shell = { positions: [], normals: [], indices: [] };
  const edges = new Map<string, number>();
  for (const { lod_property, rings } of record.polygons!) {
    if (lod_property !== 'lod1Solid') continue;
    const mesh = triangulate(rings.map(ring => ring.map(([lat, lon, height]) => project(lat, lon, height))));
    if (!mesh) throw new Error('A LOD1 solid face cannot be drawn: ' + record.gml_id);
    const base = shell.positions.length / 3, normal = toGltf(mesh.normal);
    for (const point of mesh.positions) {
      shell.positions.push(...toGltf(point));
      shell.normals.push(...normal);
    }
    for (const index of mesh.indices) shell.indices.push(base + index);
    for (const ring of rings) {
      ring.slice(1).forEach((point, i) => {
        const edge = [ring[i].join(), point.join()].sort().join(' ');
        edges.set(edge, (edges.get(edge) ?? 0) + 1);
      });
    }
  }
  if (!shell.indices.length) throw new Error('No LOD1 solid to draw: ' + record.gml_id);
  // In a closed solid every edge joins two faces. This also catches faces the scanner cannot hand over, such as references.
  if ([...edges.values()].some(uses => uses % 2)) throw new Error('The LOD1 solid is not closed: ' + record.gml_id);
  return shell;
}

async function readShells(file: string, ids: string[], project: Project): Promise<Map<string, Shell>> {
  const wanted = new Set(ids), shells = new Map<string, Shell>();
  await scanContextFeatures(file, {
    kind: 'bldg', mode: 'collect', retain: id => wanted.has(id),
    onFeature: record => {
      if (!record.polygons) return;
      if (shells.has(record.gml_id!)) throw new Error('Source repeats building ' + record.gml_id);
      shells.set(record.gml_id!, shellOf(record, project));
    },
  });
  const missing = ids.filter(id => !shells.has(id));
  if (missing.length) throw new Error('Source has no building ' + missing.join(', '));
  return shells;
}

/** Same axes, origin and scale as station.glb, with one node and mesh per building named by its gml:id. */
async function writeShells(shells: Map<string, Shell>, provenance: Record<string, unknown>): Promise<Uint8Array> {
  const document = new Document();
  const buffer = document.createBuffer(), scene = document.createScene('station-shells');
  document.getRoot().setDefaultScene(scene).setExtras(provenance);
  const material = document.createMaterial('shell').setBaseColorFactor([0.7, 0.69, 0.67, 1]).setMetallicFactor(0).setRoughnessFactor(1).setDoubleSided(true);
  for (const [id, { positions, normals, indices }] of shells) {
    const vectors = (values: number[]) => document.createAccessor().setBuffer(buffer).setType('VEC3').setArray(new Float32Array(values));
    const primitive = document.createPrimitive().setAttribute('POSITION', vectors(positions)).setAttribute('NORMAL', vectors(normals))
      .setIndices(document.createAccessor().setBuffer(buffer).setType('SCALAR').setArray(new Uint32Array(indices))).setMaterial(material);
    scene.addChild(document.createNode(id).setMesh(document.createMesh(id).addPrimitive(primitive)));
  }
  return new NodeIO().writeBinary(document);
}

export async function stationShells(stationDir: string, manifestPath: string) {
  const report = await readStationReport(stationDir);
  const entries = await readManifest(manifestPath);
  const [lat, lon] = report.frame.origin;
  const project = stationEnuProjector({ lat, lon, hM: 0 });
  const store = ensurePrivateStore();
  const parent = join(store, 'out', 'station-shells');
  await mkdir(parent, { recursive: true });
  await assertPathWithinStore(store, parent);
  const dir = await mkdtemp(join(parent, '.building-'));
  try {
    const shells = new Map<string, Shell>();
    const buildings: { id: string; sourceIndex: number; triangles: number; lod: 1 }[] = [];
    const staged = join(dir, 'source.gml');
    for (const [sourceIndex, entry] of entries.entries()) {
      // Hash the same private snapshot the parser reads, and keep only one of these large files at a time.
      await copyFile(resolve(dirname(manifestPath), entry.file), staged);
      if (await sha256(staged) !== entry.sha256) throw new Error('Shell source SHA-256 mismatch for ' + entry.member);
      const found = await readShells(staged, entry.ids, project);
      await unlink(staged);
      for (const id of entry.ids) {
        const shell = found.get(id)!;
        shells.set(id, shell);
        buildings.push({ id, sourceIndex, triangles: shell.indices.length / 3, lod: 1 });
      }
    }
    const provenance = {
      frame: report.frame, navigation_use: 'NOT_FOR_ROUTING', geometry_status: 'UNVERIFIED',
      sources: entries.map(({ source, license, credit, sha256, member }) => ({ source, license, credit, sha256, member })),
    };
    const glb = await writeShells(shells, provenance);
    const receipt = {
      schema: 'gteki.station-shells/1', stationId: report.id, stationSha256: report.model.sha256, ...provenance,
      model: { file: 'shells.glb', sha256: createHash('sha256').update(glb).digest('hex') }, buildings,
    };
    await writeFile(join(dir, receipt.model.file), glb);
    await writeJson(join(dir, 'shells.json'), receipt);
    const output = join(parent, report.id + '-' + dir.slice(-6));
    await rename(dir, output);
    return { output, ...receipt };
  } catch (error) {
    await rm(dir, { recursive: true, force: true });
    throw error;
  }
}
