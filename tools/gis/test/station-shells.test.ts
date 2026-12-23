// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors

import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { NodeIO, type Mesh } from '@gltf-transform/core';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { buildStation } from '../src/station-build.js';
import { stationShells } from '../src/station-shells.js';

const digest = (data: string | Buffer) => createHash('sha256').update(data).digest('hex');
/** GRS80 metres per degree at 35.7 N, worked out apart from the projector under test. */
const NORTH = 110953.449, EAST = 90503.939;

type Corner = [lat: number, lon: number];
/** Counter-clockwise from above; a courtyard runs the other way. */
const box = (south: number, west: number, north: number, east: number): Corner[] => [[south, west], [south, east], [north, east], [north, west]];
const polygon = (rings: number[][][]) => `<g:surfaceMember><g:Polygon>${rings.map((ring, i) => {
  const side = i ? 'interior' : 'exterior';
  return `<g:${side}><g:LinearRing><g:posList>${[...ring, ring[0]].flat().join(' ')}</g:posList></g:LinearRing></g:${side}>`;
}).join('')}</g:Polygon></g:surfaceMember>`;
/** Floor, roof and one wall per footprint edge, facing outwards, as PLATEAU extrudes a LOD1 solid. */
const faces = (footprint: Corner[][], bottom: number, top: number) => {
  const at = (height: number) => footprint.map(ring => ring.map(corner => [...corner, height]));
  return [
    polygon(at(bottom).map(ring => ring.reverse())), polygon(at(top)),
    ...footprint.flatMap(ring => ring.map((a, i) => {
      const b = ring[(i + 1) % ring.length];
      return polygon([[[...a, bottom], [...b, bottom], [...b, top], [...a, top]]]);
    })),
  ];
};
const lod1 = (members: string[]) => `<b:lod1Solid><g:Solid><g:exterior><g:CompositeSurface>${members.join('')}</g:CompositeSurface></g:exterior></g:Solid></b:lod1Solid>`;
/** The footprint at zero and the detailed roof are other LODs: neither belongs to the shell. */
const building = (id: string, geometry: string) => `<c:cityObjectMember><b:Building g:id="${id}"><g:name>SOURCE WORDS</g:name>
  <b:lod0RoofEdge><g:MultiSurface>${polygon([box(35.7, 139.7, 35.7001, 139.7001).map(corner => [...corner, 0])])}</g:MultiSurface></b:lod0RoofEdge>
  ${geometry}
  <b:lod2MultiSurface><g:MultiSurface>${polygon([box(35.7, 139.7, 35.7001, 139.7001).map(corner => [...corner, 99])])}</g:MultiSurface></b:lod2MultiSurface>
</b:Building></c:cityObjectMember>`;
const city = (members: string[], crs = 'http://www.opengis.net/def/crs/EPSG/0/6697') => `<c:CityModel xmlns:c="http://www.opengis.net/citygml/2.0"
  xmlns:b="http://www.opengis.net/citygml/building/2.0" xmlns:g="http://www.opengis.net/gml" xmlns:x="http://www.w3.org/1999/xlink" xmlns:a="http://www.opengis.net/citygml/appearance/2.0">
  <g:boundedBy><g:Envelope srsName="${crs}" srsDimension="3"><g:lowerCorner>35.6 139.6 0</g:lowerCorner><g:upperCorner>35.8 139.8 99</g:upperCorner></g:Envelope></g:boundedBy>
  <a:appearanceMember><a:Appearance><a:surfaceDataMember><a:ParameterizedTexture><a:imageURI>missing/photo.jpg</a:imageURI></a:ParameterizedTexture></a:surfaceDataMember></a:Appearance></a:appearanceMember>
  ${members.join('')}</c:CityModel>`;

const hall = faces([box(35.701, 139.7005, 35.7012, 139.7008), box(35.70105, 139.70058, 35.70115, 139.70072).reverse()], 3.2, 27.45);
const annex = faces([box(35.6994, 139.699, 35.6996, 139.6993)], -1.5, 12.25);
const HALL = city([building('bldg_hall', lod1(hall)), building('bldg_neighbour', lod1(annex))]);
const ANNEX = city([building('bldg_annex', lod1(annex))]);
const terms = { source: 'https://example.org/city', license: 'https://example.org/terms', credit: 'Fixture City', member: 'udx/bldg/hall.gml' };

const mask = process.umask();
let temp: string, store: string, station: string;
beforeAll(async () => {
  temp = await mkdtemp(join(tmpdir(), 'station-shells-'));
  store = join(temp, 'store');
  vi.stubEnv('GTEKI_GIS_STORE', store);
  const room = `<b:Room xmlns:b="http://www.opengis.net/citygml/building/2.0" xmlns:g="http://www.opengis.net/gml"><b:FloorSurface>
    <g:Polygon srsName="EPSG:6697"><g:exterior><g:LinearRing><g:posList>35.7 139.7 -4 35.7 139.7001 -4 35.7001 139.7001 -4 35.7001 139.7 -4 35.7 139.7 -4
    </g:posList></g:LinearRing></g:exterior></g:Polygon></b:FloorSurface></b:Room>`;
  await writeFile(join(temp, 'station.gml'), room);
  await writeFile(join(temp, 'profile.json'), JSON.stringify({ ...terms, id: 'example', title: 'Station', origin: { lat: 35.7, lon: 139.7 }, sha256: digest(room) }));
  station = (await buildStation(join(temp, 'profile.json'), join(temp, 'station.gml'))).output;
}, 60_000);
afterAll(async () => {
  process.umask(mask);
  vi.unstubAllEnvs();
  await rm(temp, { recursive: true, force: true });
});

const cwd = fileURLToPath(new URL('..', import.meta.url));
/** What the real command prints, or its error output when it fails. */
const gis = (...args: string[]) => promisify(execFile)(join(cwd, 'node_modules/.bin/tsx'), ['src/cli.ts', ...args], { cwd })
  .then(({ stdout }) => stdout, ({ stderr }) => String(stderr));
const outputs = () => readdir(join(store, 'out', 'station-shells')).catch(() => []);
async function manifest(...entries: object[]) {
  const path = join(temp, 'manifest.json');
  await writeFile(path, JSON.stringify(entries));
  return path;
}
/** One source file and its manifest entry, pinned to the bytes written unless `patch` says otherwise. */
async function source(name: string, xml: string, ids: string[], patch: object = {}) {
  await writeFile(join(temp, name), xml);
  return { file: name, ...terms, sha256: digest(xml), ids, ...patch };
}

const corners = (mesh: Mesh) => {
  const [primitive] = mesh.listPrimitives(), position = primitive.getAttribute('POSITION')!;
  return Array.from(primitive.getIndices()!.getArray()!, index => position.getElement(index, [0, 0, 0]));
};
/** Closed, outward and unmirrored shells enclose their real volume; anything else does not. */
const volume = (points: number[][]) => {
  let sum = 0;
  for (let i = 0; i < points.length; i += 3) {
    const [a, b, c] = points.slice(i, i + 3);
    sum += a[0] * (b[1] * c[2] - b[2] * c[1]) + a[1] * (b[2] * c[0] - b[0] * c[2]) + a[2] * (b[0] * c[1] - b[1] * c[0]);
  }
  return sum / 6;
};

it('writes only the selected LOD1 solids at their real place and height, bound to the station model', async () => {
  const before = await readdir(station);
  const entries = [
    await source('hall.gml', HALL, ['bldg_hall']),
    { ...await source('annex.gml', ANNEX, ['bldg_annex'], { credit: 'Fixture Ward', member: 'udx/bldg/annex.gml' }), file: join(temp, 'annex.gml') },
  ];
  const { output, ...receipt } = JSON.parse(await gis('station-shells', station, await manifest(...entries)));
  expect(await readdir(output).then(files => files.sort())).toEqual(['shells.glb', 'shells.json']);
  expect(await readdir(station)).toEqual(before);

  const report = JSON.parse(await readFile(join(station, 'report.json'), 'utf8'));
  const glb = await readFile(join(output, 'shells.glb'));
  const shells = JSON.parse(await readFile(join(output, 'shells.json'), 'utf8'));
  expect(receipt).toEqual(shells);
  expect(shells).toEqual({
    schema: 'gteki.station-shells/1', stationId: 'example', stationSha256: report.model.sha256, frame: report.frame,
    navigation_use: 'NOT_FOR_ROUTING', geometry_status: 'UNVERIFIED', model: { file: 'shells.glb', sha256: digest(glb) },
    sources: [
      { ...terms, sha256: digest(HALL) },
      { ...terms, credit: 'Fixture Ward', member: 'udx/bldg/annex.gml', sha256: digest(ANNEX) },
    ],
    buildings: [
      // Two capped rings of eight triangles and eight walls; then a plain box.
      { id: 'bldg_hall', sourceIndex: 0, triangles: 32, lod: 1 },
      { id: 'bldg_annex', sourceIndex: 1, triangles: 12, lod: 1 },
    ],
  });

  const root = (await new NodeIO().readBinary(glb)).getRoot();
  expect(root.listMeshes().map(mesh => mesh.getName())).toEqual(['bldg_hall', 'bldg_annex']);
  expect(root.listNodes().map(node => node.getMatrix().join())).toEqual(Array(2).fill('1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1'));
  expect(root.getExtras()).toMatchObject({ sources: shells.sources, frame: report.frame, navigation_use: 'NOT_FOR_ROUTING', geometry_status: 'UNVERIFIED' });
  expect(glb.toString('latin1')).not.toMatch(/SOURCE WORDS|photo/);

  const [north, south] = root.listMeshes().map(corners);
  const bounds = (points: number[][]) => [0, 1, 2].flatMap(axis => [Math.min(...points.map(p => p[axis])), Math.max(...points.map(p => p[axis]))]);
  // East is +x, TP height is +y and north is -z, so the north-east hall has a negative z and the south-west annex a negative x.
  [0.0005 * EAST, 0.0008 * EAST, 3.2, 27.45, -0.0012 * NORTH, -0.001 * NORTH].forEach((value, i) => expect(bounds(north)[i]).toBeCloseTo(value, 2));
  [-0.001 * EAST, -0.0007 * EAST, -1.5, 12.25, 0.0004 * NORTH, 0.0006 * NORTH].forEach((value, i) => expect(bounds(south)[i]).toBeCloseTo(value, 2));
  const area = (lat: number, lon: number) => lat * NORTH * lon * EAST;
  expect(volume(north) / ((area(0.0002, 0.0003) - area(0.0001, 0.00014)) * 24.25)).toBeCloseTo(1, 3);
  expect(volume(south) / (area(0.0002, 0.0003) * 13.75)).toBeCloseTo(1, 3);
}, 60_000);

it('refuses unverified, missing, ambiguous or incomplete selections and leaves nothing behind', async () => {
  const before = await outputs();
  const refuse = async (reason: RegExp, ...entries: object[]) => expect(stationShells(station, await manifest(...entries))).rejects.toThrow(reason);
  const one = (geometry: string, crs?: string) => source('one.gml', city([building('bldg_one', geometry)], crs), ['bldg_one']);

  await refuse(/manifest/);
  await refuse(/SHA-256 mismatch/, await source('hall.gml', HALL, ['bldg_hall'], { sha256: digest(ANNEX) }));
  await refuse(/HTTPS/, await source('hall.gml', HALL, ['bldg_hall'], { license: 'http://example.org/terms' }));
  await refuse(/credit/, await source('hall.gml', HALL, ['bldg_hall'], { credit: ' ' }));
  await refuse(/bldg_absent/, await source('hall.gml', HALL, ['bldg_hall', 'bldg_absent']));
  await refuse(/bldg_hall/, await source('hall.gml', HALL, ['bldg_hall']), await source('hall.gml', HALL, ['bldg_hall']));
  await refuse(/bldg_annex/, await source('twice.gml', city([building('bldg_annex', lod1(annex)), building('bldg_annex', lod1(annex))]), ['bldg_annex']));
  await refuse(/CRS/, await one(lod1(annex), 'http://www.opengis.net/def/crs/EPSG/0/6677'));
  await refuse(/bldg_one/, await one(''));
  // A wall that is only a reference, or that cannot be drawn, would leave a gap in the shell.
  await refuse(/bldg_one/, await one(lod1([...annex.slice(1), '<g:surfaceMember x:href="elsewhere.gml#wall"/>'])));
  await refuse(/bldg_one/, await one(lod1([...annex.slice(1), annex[0].replace(/ [^ ]+ [^ ]+ [^ ]+<\/g:posList>/, '</g:posList>')])));
  expect(await outputs()).toEqual(before);
}, 60_000);

it('refuses a station package whose model or axes do not match its report', async () => {
  const before = await outputs();
  const path = await manifest(await source('hall.gml', HALL, ['bldg_hall']));
  const file = join(station, 'report.json'), original = await readFile(file, 'utf8'), report = JSON.parse(original);
  for (const [patch, reason] of [
    [{ model: { ...report.model, sha256: digest('other') } }, /station\.glb/],
    [{ frame: { ...report.frame, gltfAxes: ['east', 'height', 'north'] } }, /frame/],
    [{ frame: { ...report.frame, origin: [35.7, 139.7, 5] } }, /frame/],
    [{ schema: 'gteki.station-build/2' }, /report/],
  ] as [object, RegExp][]) {
    await writeFile(file, JSON.stringify({ ...report, ...patch }));
    await expect(stationShells(station, path)).rejects.toThrow(reason);
  }
  await writeFile(file, original);
  expect(await outputs()).toEqual(before);
  expect(await gis('station-shells', station)).toContain('station-shells <station-build-output-dir> <manifest.json>');
}, 60_000);

/** The built package again with this model and these report edits. The report always has the digest of its model. */
async function repackage(glb: Buffer, edits: object = {}) {
  const dir = await mkdtemp(join(temp, 'package-'));
  const report = JSON.parse(await readFile(join(station, 'report.json'), 'utf8'));
  await writeFile(join(dir, 'station.glb'), glb);
  await writeFile(join(dir, 'report.json'), JSON.stringify({ ...report, model: { ...report.model, sha256: digest(glb) }, ...edits }));
  return dir;
}

it.each(Object.entries({
  // Valid by itself, but it would put the shells over a kilometre from where the model was built.
  frame: { crs: 'EPSG:6697', origin: [35.71, 139.71, 0], gltfAxes: ['east', 'height', '-north'], units: 'm' },
  source: 'https://example.org/other',
  member: 'udx/bldg/other.gml',
  sourceSha256: digest('other'),
  license: 'https://example.org/other-terms',
  credit: 'Other City',
  navigation_use: 'ROUTABLE',
  geometry_status: 'VERIFIED',
}))('refuses a report whose %s is not the one embedded in its unchanged station.glb', async (field, value) => {
  const before = await outputs();
  const path = await manifest(await source('hall.gml', HALL, ['bldg_hall']));
  const dir = await repackage(await readFile(join(station, 'station.glb')), { [field]: value });
  await expect(stationShells(dir, path)).rejects.toThrow(/station\.glb does not embed/);
  expect(await outputs()).toEqual(before);
}, 60_000);

it('accepts a station.glb with everything its build embedded and refuses the same model without its frame', async () => {
  const path = await manifest(await source('hall.gml', HALL, ['bldg_hall']));
  const io = new NodeIO(), model = await io.readBinary(await readFile(join(station, 'station.glb'))), root = model.getRoot();
  const shells = async () => stationShells(await repackage(Buffer.from(await io.writeBinary(model))), path);
  const { frame, ...others } = root.getExtras();
  expect((await shells()).frame).toEqual(frame);

  const before = await outputs();
  root.setExtras(others);
  await expect(shells()).rejects.toThrow(/station\.glb does not embed/);
  expect(await outputs()).toEqual(before);
}, 60_000);
