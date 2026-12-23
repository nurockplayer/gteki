// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors

import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { NodeIO } from '@gltf-transform/core';
import { expect, it, vi } from 'vitest';
import { buildStation } from '../src/station-build.js';

const digest = (data: string | Buffer) => createHash('sha256').update(data).digest('hex');
const xml = `<b:Room xmlns:b="http://www.opengis.net/citygml/building/2.0" xmlns:g="http://www.opengis.net/gml">
  <b:FloorSurface><g:Polygon srsName="EPSG:6697"><g:exterior><g:LinearRing><g:posList>
  35.7 139.7 -4 35.7 139.7001 -4 35.7001 139.7001 -4 35.7001 139.7 -4 35.7 139.7 -4
  </g:posList></g:LinearRing></g:exterior></g:Polygon></b:FloorSurface></b:Room>`;

const cwd = fileURLToPath(new URL('..', import.meta.url));
const command = (args: string[], env = process.env) => promisify(execFile)(join(cwd, 'node_modules/.bin/tsx'), ['src/cli.ts', ...args], { cwd, env });
/** What the real command prints, or its error output when it fails. */
const gis = (...args: string[]) => command(args).then(({ stdout }) => stdout, ({ stderr }) => String(stderr));

it('publishes only reproducible private packages with provenance and a usable floor', async () => {
  const temp = await mkdtemp(join(tmpdir(), 'station-build-'));
  const profile = join(temp, 'profile.json'), input = join(temp, 'test.gml');
  const store = join(temp, 'store'), parent = join(store, 'out', 'stations');
  const mask = process.umask();
  vi.stubEnv('GTEKI_GIS_STORE', store);
  try {
    const pin = async (data: string) => writeFile(profile, JSON.stringify({
      id: 'example', title: 'Station', origin: { lat: 35.7, lon: 139.7 }, member: 'test.gml',
      source: 'https://example.org/source', license: 'https://example.org/license', credit: 'Fixture', sha256: digest(data),
    }));
    await pin(xml);
    await writeFile(input, xml + ' ');
    await expect(buildStation(profile, input)).rejects.toThrow(/SHA-256 mismatch/);
    const walls = xml.replaceAll('FloorSurface', 'InteriorWallSurface');
    await pin(walls);
    await writeFile(input, walls);
    await expect(buildStation(profile, input)).rejects.toThrow(/No usable floor/);
    expect(await readdir(parent)).toEqual([]);

    await pin(xml);
    await writeFile(input, xml);
    const first = await buildStation(profile, input), second = await buildStation(profile, input);
    expect(first.output).not.toBe(second.output);
    expect(await readdir(first.output).then(files => files.sort())).toEqual(['features.json', 'report.json', 'station.glb']);
    const glb = await readFile(join(first.output, 'station.glb'));
    expect(digest(glb)).toBe(second.model.sha256);
    const report = JSON.parse(await readFile(join(first.output, 'report.json'), 'utf8'));
    expect(report).toMatchObject({ inventory: { rooms: 1 }, stats: { floor: 2 }, model: second.model });
    expect(report.walk.entry.clearMetres).toBeGreaterThanOrEqual(2);
    expect(report.walk.entry.spawn[1]).toBeCloseTo(-4);
    expect(report.walk.analysis).toEqual(second.walk.analysis);
    expect(report.walk.analysis).toMatchObject({ flights: [], links: [], rejected: [], reach: { components: 1 } });
    expect(report.walk.analysis.reach.reachable).toBeGreaterThan(0);
    const root = (await new NodeIO().readBinary(glb)).getRoot();
    expect(root.getExtras()).toMatchObject({
      sourceSha256: digest(xml), navigation_use: 'NOT_FOR_ROUTING', geometry_status: 'UNVERIFIED_RAW_CONVERSION',
    });

    // Asking for repair batches adds their receipt and changes nothing else.
    const { walk } = JSON.parse(await gis('station-build', profile, input, '--repair-batches', '2'));
    const { repairBatches, ...reach } = walk.analysis.reach;
    expect(repairBatches).toEqual([{ tried: 0, merges: 0, probes: 0, remaining: 0 }]);
    expect(reach).toEqual(report.walk.analysis.reach);
  } finally {
    process.umask(mask);
    vi.unstubAllEnvs();
    await rm(temp, { recursive: true, force: true });
  }
}, 60_000);

it('takes --repair-batches for station-build only, as a whole number from 1 to 16', async () => {
  const refusal = '--repair-batches is for station-build and takes a whole number from 1 to 16';
  for (const value of ['17', '2.5']) {
    expect(await gis('station-build', 'none.json', 'none.gml', '--repair-batches', value)).toContain(refusal);
  }
  expect(await gis('sources', '--repair-batches', '2')).toContain(refusal);
}, 60_000);

/** Corners of a 9 by 11 m square as [north, east] steps of 1e-4 degrees. */
const CORNERS: Record<string, [number, number]> = { a: [0, 0], b: [0, 1], c: [1, 1], d: [1, 0] };
const faces = (...polygons: [corners: string, height: number][]) => `<b:lod4MultiSurface><g:MultiSurface>${polygons.map(([corners, height]) =>
  `<g:surfaceMember><g:Polygon><g:exterior><g:LinearRing><g:posList>${[...corners, corners[0]].map((key) =>
    `${35.7 + CORNERS[key][0] * 1e-4} ${139.7 + CORNERS[key][1] * 1e-4} ${height}`).join(' ')}</g:posList></g:LinearRing></g:exterior></g:Polygon></g:surfaceMember>`).join('')}</g:MultiSurface></b:lod4MultiSurface>`;
const surface = (type: string, attributes: string, content: string) => `<b:boundedBy><b:${type} ${attributes}>${content}</b:${type}></b:boundedBy>`;
const named = `<c:CityModel xmlns:c="http://www.opengis.net/citygml/2.0" xmlns:b="http://www.opengis.net/citygml/building/2.0" xmlns:g="http://www.opengis.net/gml"
  xmlns:u="https://www.geospatial.jp/iur/uro/3.2" xmlns:grp="http://www.opengis.net/citygml/cityobjectgroup/2.0" xmlns:x="http://www.w3.org/1999/xlink">
  <g:boundedBy><g:Envelope srsName="EPSG:6697" srsDimension="3"/></g:boundedBy>
  <c:cityObjectMember><u:UndergroundBuilding g:id="storey"><g:name>Storey label</g:name><grp:groupMember x:href="#__proto__"/></u:UndergroundBuilding></c:cityObjectMember>
  <c:cityObjectMember><u:UndergroundBuilding g:id="station">
    <b:interiorRoom><b:Room g:id="__proto__"><g:name>Room label &lt;/script&gt;&amp;"1"</g:name>
      ${surface('FloorSurface', 'g:id="floor"', `<u:name>ADE label</u:name>${faces(['abcd', -4], ['abc', -5], ['bcd', -5])}`)}
      <b:roomInstallation><b:IntBuildingInstallation g:id="stair"><g:name>Stair label</g:name>${surface('WallSurface', '', faces(['abcd', -6]))}</b:IntBuildingInstallation></b:roomInstallation>
    </b:Room></b:interiorRoom>
    <b:interiorRoom><b:Room g:id="other"><g:name>Other label</g:name>
      ${surface('FloorSurface', 'g:id="floor"', `<g:name>Floor label</g:name>${faces(['dcba', -4], ['abcd', -5], ['abcd', -7])}`)}
      ${surface('CeilingSurface', 'g:id="copy"', `<g:name>Copy label</g:name>${faces(['bcda', -4])}`)}
    </b:Room></b:interiorRoom>
    ${surface('WallSurface', '', faces(['abcd', -8]))}
  </u:UndergroundBuilding></c:cityObjectMember></c:CityModel>`;
/** The same polygons in document order. A triangle belongs to the first with all its corners, seen here with the names around it. */
const sources: [corners: string, height: number, category: string, owner: string][] = [
  ['abcd', -4, 'floor', 'floor / Room label </script>&"1"'], ['abc', -5, 'floor', 'floor / Room label </script>&"1"'], ['bcd', -5, 'floor', 'floor / Room label </script>&"1"'],
  ['abcd', -6, 'wall', 'null / Stair label / Room label </script>&"1"'],
  ['abcd', -5, 'floor', 'floor / Floor label / Other label'], ['abcd', -7, 'floor', 'floor / Floor label / Other label'],
  ['abcd', -8, 'wall', 'null'],
];

it('keeps source names in a private index that resolves every triangle of the model', async () => {
  const temp = await mkdtemp(join(tmpdir(), 'station-features-'));
  try {
    const profile = join(temp, 'profile.json'), input = join(temp, 'named.gml');
    await writeFile(input, named);
    await writeFile(profile, JSON.stringify({
      id: 'example', title: 'Station', origin: { lat: 35.7, lon: 139.7 }, member: 'named.gml',
      source: 'https://example.org/source', license: 'https://example.org/license', credit: 'Fixture', sha256: digest(named),
    }));
    const { stdout, stderr } = await command(['station-build', profile, input], { ...process.env, GTEKI_GIS_STORE: join(temp, 'store') });
    const { output } = JSON.parse(stdout);
    const [glb, report, text] = await Promise.all(['station.glb', 'report.json', 'features.json'].map((file) => readFile(join(output, file))));
    for (const data of [stdout, stderr, glb, report]) expect(data.includes('label')).toBe(false);

    const index = JSON.parse(text.toString());
    expect(index).toMatchObject({
      schema: 'gteki.station-features/1', id: 'example', verification: 'UNVERIFIED',
      navigation_use: 'NOT_FOR_ROUTING', geometry_status: 'UNVERIFIED_RAW_CONVERSION',
      source: 'https://example.org/source', license: 'https://example.org/license', credit: 'Fixture',
      sourceSha256: digest(named), model: { file: 'station.glb', bytes: glb.length, sha256: digest(glb) },
    });
    // The source says which room this storey holds, but nothing about where the storey is.
    expect(index.unlocated).toEqual([{ type: 'UndergroundBuilding', id: 'storey', name: 'Storey label' }]);

    let triangles = 0;
    for (const node of (await new NodeIO().readBinary(glb)).getRoot().listNodes()) {
      const category = node.getName(), primitive = node.getMesh()!.listPrimitives()[0];
      const positions = primitive.getAttribute('POSITION')!, indices = primitive.getIndices()!;
      for (let triangle = 0; triangle < indices.getCount() / 3; triangle++, triangles++) {
        const points = [0, 1, 2].map((corner) => positions.getElement(indices.getScalar(triangle * 3 + corner), []));
        const corners = points.map(([x, , z]) => (z > -5 ? 'ab' : 'dc')[x > 4 ? 1 : 0]);
        const source = sources.find(([keys, height]) => height === points[0][1] && corners.every((key) => keys.includes(key)))!;
        const spans = index.spans.filter((span: { category: string; first: number; count: number }) =>
          span.category === category && span.first <= triangle && triangle < span.first + span.count);
        expect(spans).toHaveLength(1);
        const owner = index.features[spans[0].feature], names: string[] = [String(owner.id)];
        for (let object = owner; object; object = index.features[object.parent]) if (object.name !== null) names.push(object.name);
        expect([category, names.join(' / ')]).toEqual(source.slice(2));
      }
    }
    // No range reaches past the model, and what lost all its triangles as a copy is not listed.
    expect(index.spans.reduce((sum: number, { count }: { count: number }) => sum + count, 0)).toBe(triangles);
    expect(triangles).toBe(JSON.parse(report.toString()).stats.triangles);
    expect(text.includes('Copy label')).toBe(false);
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}, 60_000);
