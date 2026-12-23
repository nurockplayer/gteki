// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors

import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { NodeIO } from '@gltf-transform/core';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { buildStation } from '../src/station-build.js';
import { stationEnuProjector } from '../src/station-enu.js';
import { stationGround, type Part, type Vec } from '../src/station-ground.js';
import { stationReach } from '../src/station-reach.js';
import { replayStation } from '../src/station-replay.js';

type Range = [number, number];
type Quad = { surface: string; corners: Vec[] };

const digest = (data: string | Uint8Array) => createHash('sha256').update(data).digest('hex');
const gap = (a: Vec, b: Vec) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

// Models in glTF metres: x east, y up, z south.
const sheet = (surface: string, [x0, x1]: Range, [z0, z1]: Range, y0: number, y1 = y0): Quad =>
  ({ surface, corners: [[x0, y0, z0], [x0, y0, z1], [x1, y1, z1], [x1, y1, z0]] });
const floor = (x: Range, z: Range, y0 = 0, y1 = y0) => sheet('FloorSurface', x, z, y0, y1);
/** A 3 m high wall across the x axis. */
const wall = (x: number, [z0, z1]: Range): Quad =>
  ({ surface: 'InteriorWallSurface', corners: [[x, 0, z0], [x, 0, z1], [x, 3, z1], [x, 3, z0]] });
/** Six steps up along +x, from a floor at height 0 that ends at x. The floor they lead to starts at x + 1.8. */
const steps = (x: number, z: number) => Array.from({ length: 6 }, (_, i) =>
  sheet('IntBuildingInstallation', [x + 0.3 * i, x + 0.3 * (i + 1)], [z - 1, z + 1], 0.15 * (i + 1)));
const stairs = (x: number, z: number) => [...steps(x, z), floor([x + 1.8, x + 6], [z - 2, z + 2], 1.05)];

const origin = { lat: 35.7, lon: 139.7 };
const project = stationEnuProjector({ ...origin, hM: 0 });
const [east] = project(origin.lat, origin.lon + 1e-4, 0), [, north] = project(origin.lat + 1e-4, origin.lon, 0);
const position = ([x, y, z]: Vec) => `${origin.lat - z / north * 1e-4} ${origin.lon + x / east * 1e-4} ${y}`;

let temp: string, mask: number;
beforeAll(async () => {
  temp = await mkdtemp(join(tmpdir(), 'station-replay-'));
  mask = process.umask();
  vi.stubEnv('GTEKI_GIS_STORE', join(temp, 'store'));
});
afterAll(async () => {
  process.umask(mask);
  vi.unstubAllEnvs();
  await rm(temp, { recursive: true, force: true });
});

/** The output directory of a real station build of these faces. */
async function build(quads: Quad[], repairBatches?: number) {
  const input = join(temp, 'source.gml'), profile = join(temp, 'profile.json');
  const xml = `<b:Room xmlns:b="http://www.opengis.net/citygml/building/2.0" xmlns:g="http://www.opengis.net/gml">${
    quads.map(({ surface, corners }) => `<b:${surface}><g:Polygon srsName="EPSG:6697"><g:exterior><g:LinearRing><g:posList>${
      [...corners, corners[0]].map(position).join(' ')
    }</g:posList></g:LinearRing></g:exterior></g:Polygon></b:${surface}>`).join('')}</b:Room>`;
  await writeFile(input, xml);
  await writeFile(profile, JSON.stringify({
    id: 'example', title: 'Station', origin, member: 'source.gml', sha256: digest(xml),
    source: 'https://example.org/source', license: 'https://example.org/license', credit: 'Fixture',
  }));
  return (await buildStation(profile, input, false, repairBatches)).output;
}
const read = async (dir: string) => JSON.parse(await readFile(join(dir, 'report.json'), 'utf8'));
const rewrite = (dir: string, report: unknown) => writeFile(join(dir, 'report.json'), JSON.stringify(report));
const files = async (dir: string) => Promise.all((await readdir(dir)).sort().map(async (name) => [name, digest(await readFile(join(dir, name)))]));

const cwd = fileURLToPath(new URL('..', import.meta.url));
/** Exit code and output of the real command. */
const command = (dir: string) => new Promise<{ code: unknown; stdout: string; stderr: string }>((resolve) => {
  execFile(join(cwd, 'node_modules/.bin/tsx'), ['src/station-replay.ts', dir], { cwd },
    (error, stdout, stderr) => resolve({ code: error ? error.code : 0, stdout, stderr }));
});

it('walks a stair from the spawn and back, and tells unreachable stairs from those without a link', async () => {
  const dir = await build([
    floor([-9, 0], [-2, 2]), ...stairs(0, 0),
    floor([-6, 0], [18, 22]), ...stairs(0, 20), // a second storey pair that no floor connects to the first
    floor([-3, 0], [38, 42]), ...steps(0, 40), // steps that end in the air
  ], 2);
  const before = await files(dir), report = await read(dir), { entry, analysis } = report.walk;
  const { code, stdout, stderr } = await command(dir);
  expect({ code, stderr }).toEqual({ code: 0, stderr: '' });
  expect(await files(dir)).toEqual(before);

  const replay = JSON.parse(stdout);
  expect(replay).toMatchObject({
    schema: 'gteki.station-replay/1', id: 'example', frame: report.frame, navigation_use: 'NOT_FOR_ROUTING',
    modelSha256: report.model.sha256, sourceSha256: report.sourceSha256, repairBatches: 1,
    samples: analysis.reach.samples, reachable: analysis.reach.reachable,
    totals: { links: 2, verified: 1, failed: 0, unreachable: 1, skipped: 0 }, rejected: 1,
  });
  expect(stdout).not.toContain(temp);
  const near = analysis.links.findIndex(({ low }: { low: Vec }) => low[2] < 10), { flight, low, high } = analysis.links[near];
  expect(replay.routes[1 - near]).toEqual({ flight: analysis.links[1 - near].flight, status: 'unreachable' });
  const route = replay.routes[near];
  expect(route).toMatchObject({ flight, status: 'verified', up: true });
  expect(route.failure).toBeUndefined();
  // Both ways, in steps of at most 5 cm.
  expect(route.floorMetres).toBeGreaterThanOrEqual(2 * gap(entry.spawn, low) - 0.01);
  expect(route.steps).toBeGreaterThanOrEqual(route.floorMetres / 0.05 - 1);
  expect(route.stairSteps).toBeGreaterThanOrEqual(2 * gap(low, high) / 0.05);
}, 60_000);

it('skips the stairs of a model without a spawn instead of calling them unreachable', async () => {
  const dir = await build([floor([-1.2, 0], [-1, 1]), ...steps(0, 0), floor([1.8, 3], [-1, 1], 1.05)]);
  expect((await read(dir)).walk.entry).toBeNull();
  expect(await replayStation(dir)).toMatchObject({
    totals: { links: 1, verified: 0, failed: 0, unreachable: 0, skipped: 1 }, routes: [{ status: 'skipped' }],
  });
}, 60_000);

it('follows the bent ways through doors that no straight line between samples clears', async () => {
  // The first door lies on a lattice lane beside the centre line. The second lies between the lanes and needs a repair.
  const dir = await build([
    floor([0, 12], [0, 6]), floor([12, 16], [0, 6]), floor([16, 20], [0, 6]),
    wall(12, [0, 2.4]), wall(12, [3.3, 6]), wall(16, [0, 2.33]), wall(16, [3.02, 6]), ...stairs(20, 3),
  ]);
  const { entry, analysis } = (await read(dir)).walk;
  expect(entry.spawn[0]).toBeLessThan(12);
  expect(analysis.reach.repairs).toHaveLength(1);
  expect(await replayStation(dir)).toMatchObject({
    totals: { links: 1, verified: 1, failed: 0 }, routes: [{ status: 'verified', up: true }],
  });
}, 60_000);

it('fails a stair behind a floor that whole sweeps cross but small steps cannot', async () => {
  // The long floor falls 1 mm per metre from x = 0. A short level floor on top of it ends 0.4 m further on, and a body
  // in small steps stays on that one.
  const dir = await build([
    floor([-12, 0], [-2, 2]), floor([0, 6], [-2, 2], 0, -0.006), floor([-12, 0.4], [-2, 2]), ...stairs(6, 0),
  ]);
  const { entry, analysis } = (await read(dir)).walk;
  expect(entry.spawn[0]).toBeLessThan(0);
  expect(analysis.reach.links).toMatchObject([{ reachable: true }]);
  const { code, stdout } = await command(dir), { totals, routes: [{ status, failure }] } = JSON.parse(stdout);
  expect(code).toBe(1);
  expect(totals).toMatchObject({ links: 1, verified: 0, failed: 1 });
  expect(status).toBe('failed');
  expect(failure).toMatchObject({ reason: 'blocked', trip: 'out' });
  expect(failure.at[0]).toBeGreaterThan(0.1);
  expect(failure.at[0]).toBeLessThan(0.4 - 0.22 + 0.001); // the edge of the short floor, less the body's radius
  expect(failure.toward[0]).toBeGreaterThan(0.4);
}, 60_000);

it('fails a way that ends 5 mm below its sample, exactly on it in plan', async () => {
  // Two whole floors 5 mm apart. The spawn is on the lower one, the stair and every sample on the upper one.
  const dir = await build([floor([-12, 0], [-2, 2], -0.005), floor([-12, 0], [-2, 2]), ...stairs(0, 0)]);
  const { entry, analysis } = (await read(dir)).walk;
  expect(entry.spawn[1]).toBeCloseTo(-0.005, 6);
  expect(analysis.reach.links).toMatchObject([{ reachable: true }]);
  const { totals, routes: [{ failure }] } = await replayStation(dir);
  expect(totals).toMatchObject({ verified: 0, failed: 1 });
  expect(failure).toMatchObject({ reason: 'missed the sample', trip: 'out' });
  const { at, toward } = failure!;
  expect(Math.hypot(at[0] - toward[0], at[2] - toward[2])).toBeLessThan(0.001);
  expect(toward[1] - at[1]).toBeCloseTo(0.005, 6);
}, 60_000);

it('fails a stair when the viewer offers another one on its landing', async () => {
  const dir = await build([floor([-9, 0], [-2, 2]), ...stairs(0, 0)]), report = await read(dir);
  const root = (await new NodeIO().readBinary(await readFile(join(dir, 'station.glb')))).getRoot();
  const parts = root.listMeshes().map((mesh) => {
    const [primitive] = mesh.listPrimitives();
    return { kind: mesh.getName(), positions: primitive.getAttribute('POSITION')!.getArray(), indices: primitive.getIndices()!.getArray() } as Part;
  });
  const { entry, analysis } = report.walk;
  // The same crossing twice, so the first link always comes first.
  analysis.flights.push(analysis.flights[0]);
  analysis.links.push({ ...analysis.links[0], flight: 1 });
  analysis.reach = stationReach(parts, stationGround(parts), entry.spawn, analysis.links);
  await rewrite(dir, report);
  expect(await replayStation(dir)).toMatchObject({
    totals: { links: 2, verified: 1, failed: 1 },
    routes: [{ flight: 0, status: 'verified' }, { flight: 1, status: 'failed', failure: { reason: 'stair not offered' } }],
  });
}, 60_000);

it('refuses a model that is not the reported one, and a report that this code does not reproduce', async () => {
  const dir = await build([floor([-9, 0], [-2, 2]), ...stairs(0, 0)]), report = await read(dir);
  const { walk } = report, { entry, analysis } = walk, { reach } = analysis, [x, y, z] = entry.spawn;
  for (const [changed, message] of [
    [{ ...walk, analysis: { ...analysis, reach: { ...reach, links: [{ ...reach.links[0], reachable: false }] } } }, /reproduce/],
    [{ ...walk, analysis: { ...analysis, reach: { ...reach, totals: { ...reach.totals, probes: 1 } } } }, /reproduce/],
    [{ ...walk, entry: { ...entry, spawn: [x, y + 0.01, z] } }, /reproduce/], // the body would start on the floor below it
    [undefined, /walk analysis/],
  ] as const) {
    await rewrite(dir, { ...report, walk: changed });
    await expect(replayStation(dir)).rejects.toThrow(message);
  }
  await rewrite(dir, report);
  const model = join(dir, 'station.glb');
  await writeFile(model, Buffer.concat([await readFile(model), Buffer.alloc(4)]));
  const { code, stdout, stderr } = await command(dir);
  expect({ code, stdout }).toEqual({ code: 1, stdout: '' });
  expect(stderr).toMatch(/SHA-256/);
}, 60_000);
