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
import { scanContextFeatures } from '../src/context-scan.js';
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

const [south, middle, north, west, east] = [35.701, 35.7011, 35.7012, 139.7005, 139.7008];
type Part = [kind: string, face: string];
/** Eaves at 12 m and a ridge at 20 m over the plot of the hall: seven faces, all facing outwards. */
const GABLE = ([
  ['GroundSurface', [[south, west, 3.2], [north, west, 3.2], [north, east, 3.2], [south, east, 3.2]]],
  ['RoofSurface', [[south, west, 12], [south, east, 12], [middle, east, 20], [middle, west, 20]]],
  ['RoofSurface', [[north, east, 12], [north, west, 12], [middle, west, 20], [middle, east, 20]]],
  ['WallSurface', [[south, west, 3.2], [south, east, 3.2], [south, east, 12], [south, west, 12]]],
  ['WallSurface', [[north, east, 3.2], [north, west, 3.2], [north, west, 12], [north, east, 12]]],
  ['WallSurface', [[south, east, 3.2], [north, east, 3.2], [north, east, 12], [middle, east, 20], [south, east, 12]]],
  ['WallSurface', [[north, west, 3.2], [south, west, 3.2], [south, west, 12], [middle, west, 20], [north, west, 12]]],
] as [string, number[][]][]).map(([kind, ring]): Part => [kind, polygon([ring])]);
/** The hall with its light well, whose floor and roof have an interior ring. */
const COURT = hall.map((face, i): Part => [['GroundSurface', 'RoofSurface'][i] ?? 'WallSurface', face]);

const refer = (id: string) => `<g:surfaceMember x:href="#${id}"/>`;
const declare = (kind: string, id: string, face: string) => `<b:boundedBy><b:${kind}><b:lod2MultiSurface><g:MultiSurface>${
  face.replace('<g:Polygon>', `<g:Polygon g:id="${id}">`)}</g:MultiSurface></b:lod2MultiSurface></b:${kind}></b:boundedBy>`;
/** As PLATEAU writes it: the solid holds references only, and the surfaces declare the polygons further on, here in another order. */
const lod2 = (name: string, parts: Part[]) => lod1(parts.map((_, i) => refer(`${name}_${i}`))).replaceAll('lod1Solid', 'lod2Solid')
  + parts.map(([kind, face], i) => declare(kind, `${name}_${i}`, face)).reverse().join('');
/** The same plot as a plain box: what a silent fallback would draw. */
const PLAIN = lod1(faces([box(south, west, north, east)], 3.2, 18));
/** Polygons at 60 m that no solid refers to. */
const UNUSED = ['RoofSurface', 'ClosureSurface', 'BuildingInstallation']
  .map((kind, i) => declare(kind, `unused_${i}`, polygon([box(south, west, north, east).map(corner => [...corner, 60])]))).join('');

it('draws exactly the faces a LOD2 solid refers to, and LOD1 for an entry without a lod', async () => {
  const xml = city([
    building('bldg_gable', PLAIN + lod2('gable', GABLE) + UNUSED), building('bldg_court', PLAIN + lod2('court', COURT)),
    building('bldg_plain', PLAIN + lod2('plain', GABLE)),
  ]);
  const { output } = await stationShells(station, await manifest(
    await source('detail.gml', xml, ['bldg_gable', 'bldg_court'], { lod: 2 }), await source('detail.gml', xml, ['bldg_plain'])));
  const glb = await readFile(join(output, 'shells.glb')), shells = JSON.parse(await readFile(join(output, 'shells.json'), 'utf8'));
  expect(shells.buildings).toEqual([
    // Five quadrilaterals and two five-sided gable walls; the two capped rings and eight walls of the hall; a plain box.
    { id: 'bldg_gable', sourceIndex: 0, triangles: 16, lod: 2, faces: 7 },
    { id: 'bldg_court', sourceIndex: 0, triangles: 32, lod: 2, faces: 10 },
    { id: 'bldg_plain', sourceIndex: 1, triangles: 12, lod: 1 },
  ]);
  const { frame, model } = JSON.parse(await readFile(join(station, 'report.json'), 'utf8'));
  const provenance = { frame, navigation_use: 'NOT_FOR_ROUTING', geometry_status: 'UNVERIFIED', sources: Array(2).fill({ ...terms, sha256: digest(xml) }) };
  expect(shells).toMatchObject({ ...provenance, schema: 'gteki.station-shells/1', stationSha256: model.sha256, model: { sha256: digest(glb) } });

  const root = (await new NodeIO().readBinary(glb)).getRoot();
  expect(root.getExtras()).toEqual(provenance);
  expect(root.listMeshes().map(mesh => mesh.getName())).toEqual(['bldg_gable', 'bldg_court', 'bldg_plain']);
  const [gable, court, plain] = root.listMeshes().map(corners);
  const ends = [0, 1, 2].flatMap(axis => [Math.min(...gable.map(p => p[axis])), Math.max(...gable.map(p => p[axis]))]);
  [0.0005 * EAST, 0.0008 * EAST, 3.2, 20, -0.0012 * NORTH, -0.001 * NORTH].forEach((value, i) => expect(ends[i]).toBeCloseTo(value, 2));
  const plot = 0.0002 * NORTH * 0.0003 * EAST, well = 0.0001 * NORTH * 0.00014 * EAST;
  expect(volume(gable) / (plot * (8.8 + 8 / 2))).toBeCloseTo(1, 3);
  expect(volume(court) / ((plot - well) * 24.25)).toBeCloseTo(1, 3);
  expect(volume(plain) / (plot * 14.8)).toBeCloseTo(1, 3);
}, 60_000);

const DETAIL = lod2('gable', GABLE), WALL = GABLE[3][1], DECLARED = declare('WallSurface', 'gable_3', WALL);
it.each(Object.entries<[geometry: string, reason: RegExp]>({
  'the building has LOD1 only': ['', /No LOD2 solid to draw: bldg_one/],
  'its surfaces have no solid': [DETAIL.replace(/<b:lod2Solid>.*<\/b:lod2Solid>/, ''), /No LOD2 solid to draw: bldg_one/],
  'the solid lacks a face': [DETAIL.replace(refer('gable_3'), ''), /LOD2 solid is not closed: bldg_one/],
  'a face is in another file': [DETAIL.replace('"#gable_3"', '"elsewhere.gml#gable_3"'), /LOD2 solid is not closed: bldg_one/],
  // The seven faces are closed without it, so only the reference itself shows that something is missing.
  'one more face is in another file': [DETAIL.replace(refer('gable_3'), refer('gable_3') + '<g:surfaceMember x:href="elsewhere.gml#more"/>'), /other files.*bldg_one/],
  // The solid refers to this wall only by its id. The reference to another file is inside the wall.
  'a hole in a face is in another file': [DETAIL.replace(DECLARED, DECLARED.replace('</g:Polygon>', '<g:interior x:href="elsewhere.gml#hole"/></g:Polygon>')), /other files.*bldg_one/],
  'a target is missing': [DETAIL.replace(DECLARED, ''), /LOD2 solid of bldg_one .*gable_3/],
  'a target belongs to another building': [DETAIL.replace(refer('gable_3'), refer('other_3')), /LOD2 solid of bldg_one .*other_3/],
  'a target is a virtual closure': [DETAIL.replace(DECLARED, declare('ClosureSurface', 'gable_3', WALL)), /LOD2 solid of bldg_one .*gable_3/],
  'a target is a face of another LOD': [DETAIL.replace(DECLARED, DECLARED.replaceAll('lod2', 'lod3')), /LOD2 solid of bldg_one .*gable_3/],
  'two polygons have the id of a target': [DETAIL + DECLARED, /LOD2 solid of bldg_one .*gable_3/],
  'the solid holds a face itself': [DETAIL.replace(refer('gable_3'), WALL), /LOD2 solid of bldg_one /],
  'a target cannot be drawn': [DETAIL.replace(DECLARED, DECLARED.replace(/ [^ ]+ [^ ]+ [^ ]+<\/g:posList>/, '</g:posList>')), /LOD2 solid face cannot be drawn: bldg_one/],
}))('never falls back to LOD1 or leaves a face out when %s', async (_, [geometry, reason]) => {
  const before = await outputs();
  const xml = city([building('bldg_one', PLAIN + geometry), building('bldg_other', PLAIN + lod2('other', GABLE))]);
  await expect(stationShells(station, await manifest(await source('one.gml', xml, ['bldg_one'], { lod: 2 })))).rejects.toThrow(reason);
  expect(await outputs()).toEqual(before);
}, 60_000);

/** The same solid with one more face, in another file that no test writes. */
const extend = (solid: string) => solid.replace('</g:CompositeSurface>', '<g:surfaceMember x:href="elsewhere.gml#more"/></g:CompositeSurface>');
it.each(Object.entries<string[]>({
  'other buildings': [building('bldg_before', extend(lod2('before', GABLE))), building('bldg_one', PLAIN + DETAIL), building('bldg_after', extend(lod2('after', GABLE)))],
  'other LODs of the building': [building('bldg_one', extend(PLAIN) + extend(PLAIN).replaceAll('lod1Solid', 'lod3Solid') + DETAIL)],
}))('draws a closed LOD2 solid when only %s refer to other files', async (_, members) => {
  const entry = await source('mixed.gml', city(members), ['bldg_one'], { lod: 2 });
  // The summary covers the whole file, whatever is selected.
  const { external_href_count } = await scanContextFeatures(join(temp, 'mixed.gml'), { kind: 'bldg', mode: 'collect', retain: id => id === 'bldg_one', onFeature: () => undefined });
  expect(external_href_count).toBe(2);
  const { buildings } = await stationShells(station, await manifest(entry));
  expect(buildings).toEqual([{ id: 'bldg_one', sourceIndex: 0, triangles: 16, lod: 2, faces: 7 }]);
}, 60_000);

it('takes an explicit lod 1 as the default and refuses any lod but 1 and 2', async () => {
  const entry = await source('detail.gml', city([building('bldg_gable', PLAIN + lod2('gable', GABLE))]), ['bldg_gable']);
  const drawn = async (patch: object) => stationShells(station, await manifest({ ...entry, ...patch }));
  const [unset, one] = [await drawn({}), await drawn({ lod: 1 })];
  expect(unset.buildings).toEqual([{ id: 'bldg_gable', sourceIndex: 0, triangles: 12, lod: 1 }]);
  expect({ ...one, output: '' }).toEqual({ ...unset, output: '' });
  const before = await outputs();
  for (const lod of [0, 3, '2', null]) await expect(drawn({ lod })).rejects.toThrow(/lod/);
  expect(await outputs()).toEqual(before);
}, 60_000);
