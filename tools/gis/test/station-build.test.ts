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
/** What the real command prints, or its error output when it fails. */
const gis = (...args: string[]) => promisify(execFile)(join(cwd, 'node_modules/.bin/tsx'), ['src/cli.ts', ...args], { cwd })
  .then(({ stdout }) => stdout, ({ stderr }) => String(stderr));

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
    expect(await readdir(first.output).then(files => files.sort())).toEqual(['report.json', 'station.glb']);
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
  for (const value of ['0', '17', '2.5', '1e1']) {
    expect(await gis('station-build', 'none.json', 'none.gml', '--repair-batches', value)).toContain(refusal);
  }
  expect(await gis('sources', '--repair-batches', '2')).toContain(refusal);
}, 60_000);
