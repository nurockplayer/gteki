// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors

import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cp, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { NodeIO } from '@gltf-transform/core';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { buildStation } from '../src/station-build.js';
import { stationEnuProjector } from '../src/station-enu.js';
import { stationGround, type Part, type Vec } from '../src/station-ground.js';
import { stairImpact, stationImpact } from '../src/station-impact.js';
import type { Link } from '../src/station-links.js';
import { stationReach, type Graph } from '../src/station-reach.js';

// The real analysis, with less to spend on each repair batch, so that a small model can need a second one.
vi.mock('../src/station-reach.js', async (original) => {
  const real = await original<typeof import('../src/station-reach.js')>();
  const reach: typeof stationReach = (parts, ground, spawn, links, batches, probes = 8_000, observe) =>
    real.stationReach(parts, ground, spawn, links, batches, probes, observe);
  return { stationReach: reach };
});

// Hand-made graphs.

/**
 * Rooms of so many cells in a row, the spawn beside the first cell of the first room, and a stair with two landings of
 * its own between each given pair of rooms. All samples stand on one spot, so only their ids tell them apart.
 */
function sampled(rooms: number[], stairs: [number, number][]) {
  const cells = rooms.reduce((sum, size) => sum + size, 0);
  const adjacent = Array.from({ length: cells + 1 + 2 * stairs.length }, (): number[] => []);
  const join = (a: number, b: number) => { adjacent[a].push(b); adjacent[b].push(a); };
  const first = rooms.map((_, room) => rooms.slice(0, room).reduce((sum, size) => sum + size, 0));
  rooms.forEach((size, room) => { for (let n = 1; n < size; n++) join(first[room] + n - 1, first[room] + n); });
  join(cells, 0);
  const ends = stairs.map(([below, above], n): [number, number] => {
    const low = cells + 1 + 2 * n, high = low + 1;
    join(low, first[below]);
    join(high, first[above]);
    join(low, high);
    return [low, high];
  });
  return { cells, graph: { feet: adjacent.map((): Vec => [0, 0, 0]), adjacent, start: cells, ends, bends: new Map() } satisfies Graph };
}
const link = (flight: number, upper?: number): Link =>
  ({ flight, low: [0, 0, 0], high: [0, 0, 0], ...(upper === undefined ? {} : { flights: [flight, upper] }) });

it('counts the grid cells behind a single stair, and neither its landings nor the spawn', () => {
  const { cells, graph } = sampled([5, 3], [[0, 1]]);
  expect(stairImpact(graph, [link(7)], cells)).toEqual({
    grid: { cells: 8, reachable: 8 },
    stairs: [{ flight: 7, flights: [7], lostCells: 3, bypassed: false, alternatives: [] }],
    pairs: [], group: undefined, unreached: [],
  });
});

it('sets the joint outage of two replacements against the union of single losses, not their sum', () => {
  // Stairs 1 and 2 replace each other. Behind them, 3 and 4 follow one another, so what 4 loses 3 loses too.
  const { cells, graph } = sampled([5, 3, 2, 4, 6], [[0, 1], [0, 1], [1, 2], [2, 3]]), before = structuredClone(graph);
  graph.adjacent.forEach(Object.freeze);
  const impact = stairImpact(graph, [1, 2, 3, 4].map((flight) => link(flight)), cells, [1, 2, 3]);
  expect(graph).toEqual(before);
  expect(impact.grid).toEqual({ cells: 20, reachable: 14 });
  expect(impact.stairs).toEqual([
    { flight: 3, flights: [3], lostCells: 6, bypassed: false, alternatives: [] },
    { flight: 4, flights: [4], lostCells: 4, bypassed: false, alternatives: [] },
    { flight: 1, flights: [1], lostCells: 0, bypassed: true, alternatives: [2] },
    { flight: 2, flights: [2], lostCells: 0, bypassed: true, alternatives: [1] },
  ]);
  expect(impact.pairs).toEqual([
    { links: [1, 2], lostCells: 9, incrementalCells: 9 },
    { links: [1, 3], lostCells: 6, incrementalCells: 0 },
    { links: [2, 3], lostCells: 6, incrementalCells: 0 },
    { links: [3, 4], lostCells: 6, incrementalCells: 0 },
    { links: [1, 4], lostCells: 4, incrementalCells: 0 },
    { links: [2, 4], lostCells: 4, incrementalCells: 0 },
  ]);
  expect(impact.group).toEqual({ links: [1, 2, 3], flights: [1, 2, 3], lostCells: 9, incrementalCells: 3 });
  // The last room has no stair at all. What it would add is never part of a loss.
  expect(impact.unreached).toEqual([{ theoreticalCells: 6, at: [0, 0, 0], stairs: [] }]);
});

it('keeps a floor connection between the very landings of a closed stair', () => {
  const { cells, graph } = sampled([5, 3], [[0, 1]]), [[low, high]] = graph.ends;
  graph.adjacent[low].unshift(high);
  graph.adjacent[high].unshift(low);
  expect(stairImpact(graph, [link(7)], cells).stairs).toEqual([
    { flight: 7, flights: [7], lostCells: 0, bypassed: true, alternatives: [] },
  ]);
});

it('closes a link over two flights as one and names both', () => {
  const { cells, graph } = sampled([5, 3], [[0, 1], [0, 1]]), links = [link(58, 61), link(59, 60)];
  const { stairs, pairs, group } = stairImpact(graph, links, cells, [59, 58]);
  expect(stairs).toEqual([
    { flight: 58, flights: [58, 61], lostCells: 0, bypassed: true, alternatives: [59] },
    { flight: 59, flights: [59, 60], lostCells: 0, bypassed: true, alternatives: [58] },
  ]);
  expect(pairs).toEqual([{ links: [58, 59], lostCells: 3, incrementalCells: 3 }]);
  expect(group).toEqual({ links: [59, 58], flights: [59, 60, 58, 61], lostCells: 3, incrementalCells: 3 });
  expect(() => stairImpact(graph, links, cells, [58, 61])).toThrow(/61/); // the upper flight names no link
});

// Real builds of small models in glTF metres: x east, y up, z south.

type Range = [number, number];
type Quad = { surface: string; corners: Vec[] };
const sheet = (surface: string, [x0, x1]: Range, [z0, z1]: Range, y: number): Quad =>
  ({ surface, corners: [[x0, y, z0], [x0, y, z1], [x1, y, z1], [x1, y, z0]] });
const floor = (x: Range, z: Range, y = 0) => sheet('FloorSurface', x, z, y);
/** Six steps up along +x from height y. What they lead to starts at x + 1.8, 1.05 m higher. */
const steps = (x: number, z: number, y = 0) => Array.from({ length: 6 }, (_, i) =>
  sheet('IntBuildingInstallation', [x + 0.3 * i, x + 0.3 * (i + 1)], [z - 1, z + 1], y + 0.15 * (i + 1)));
/** Two such flights with a platform between them that is no floor. */
const climb = (z: number) => [
  ...steps(0, z), sheet('IntBuildingInstallation', [1.8, 3.6], [z - 1, z + 1], 1.05), ...steps(3.6, z, 1.05),
];

const STATION = [
  floor([-9, 0], [-4, 4]), // 9 x 8 cells, with the spawn
  ...climb(-2), ...climb(2), floor([5.4, 12], [-4, 4], 2.1), // 7 x 8 cells
  ...steps(12, 0, 2.1), floor([13.8, 18], [-2, 2], 3.15), // 4 x 4 cells
  floor([-6, 0], [18, 22]), ...steps(0, 20), floor([1.8, 6], [18, 22], 1.05), // 6 x 4 and 4 x 4 cells with no way in
];

const digest = (data: string | Uint8Array) => createHash('sha256').update(data).digest('hex');
const origin = { lat: 35.7, lon: 139.7 };
const project = stationEnuProjector({ ...origin, hM: 0 });
const [east] = project(origin.lat, origin.lon + 1e-4, 0), [, north] = project(origin.lat + 1e-4, origin.lon, 0);
const position = ([x, y, z]: Vec) => `${origin.lat - z / north * 1e-4} ${origin.lon + x / east * 1e-4} ${y}`;

let temp: string, mask: number, station: string;
beforeAll(async () => {
  temp = await mkdtemp(join(tmpdir(), 'station-impact-'));
  mask = process.umask();
  vi.stubEnv('GTEKI_GIS_STORE', join(temp, 'store'));
  station = await build(STATION);
}, 60_000);
afterAll(async () => {
  process.umask(mask);
  vi.unstubAllEnvs();
  await rm(temp, { recursive: true, force: true });
});

/** The output directory of a real station build of these faces. */
async function build(quads: Quad[], frame = origin) {
  const input = join(temp, 'source.gml'), profile = join(temp, 'profile.json');
  const xml = `<b:Room xmlns:b="http://www.opengis.net/citygml/building/2.0" xmlns:g="http://www.opengis.net/gml">${
    quads.map(({ surface, corners }) => `<b:${surface}><g:Polygon srsName="EPSG:6697"><g:exterior><g:LinearRing><g:posList>${
      [...corners, corners[0]].map(position).join(' ')
    }</g:posList></g:LinearRing></g:exterior></g:Polygon></b:${surface}>`).join('')}</b:Room>`;
  await writeFile(input, xml);
  await writeFile(profile, JSON.stringify({
    id: 'example', title: 'Station', origin: frame, member: 'source.gml', sha256: digest(xml),
    source: 'https://example.org/source', license: 'https://example.org/license', credit: 'Fixture',
  }));
  return (await buildStation(profile, input)).output;
}
const read = async (dir: string) => JSON.parse(await readFile(join(dir, 'report.json'), 'utf8'));
const rewrite = (dir: string, report: unknown) => writeFile(join(dir, 'report.json'), JSON.stringify(report));
const files = async (dir: string) => Promise.all((await readdir(dir)).sort().map(async (name) => [name, digest(await readFile(join(dir, name)))]));

/** The same model as another version would report it, from other stair links or another spawn. The report is a genuine one. */
async function version(dir: string, change: { links?: (link: Link) => boolean; spawn?: Vec; batches?: number }) {
  const copy = await mkdtemp(join(temp, 'version-')), report = await read(dir), { entry, analysis } = report.walk;
  await cp(dir, copy, { recursive: true });
  const parts = (await new NodeIO().readBinary(await readFile(join(dir, 'station.glb')))).getRoot().listMeshes().map((mesh) => {
    const [primitive] = mesh.listPrimitives();
    return { kind: mesh.getName(), positions: primitive.getAttribute('POSITION')!.getArray(), indices: primitive.getIndices()!.getArray() } as Part;
  });
  entry.spawn = change.spawn ?? entry.spawn;
  analysis.links = analysis.links.filter(change.links ?? (() => true));
  analysis.reach = stationReach(parts, stationGround(parts), entry.spawn, analysis.links, change.batches);
  await rewrite(copy, report);
  return copy;
}
/** Whether a link starts near this point in plan. */
const from = (x: number, z: number) => ({ low }: Link) => Math.hypot(low[0] - x, low[2] - z) < 1;

const cwd = fileURLToPath(new URL('..', import.meta.url));
/** Exit code and output of the real command. */
const command = (...args: string[]) => new Promise<{ code: unknown; stdout: string; stderr: string }>((resolve) => {
  execFile(join(cwd, 'node_modules/.bin/tsx'), ['src/station-impact.ts', ...args], { cwd },
    (error, stdout, stderr) => resolve({ code: error ? error.code : 0, stdout, stderr }));
});

it('measures the stairs of a real build, apart from what no stair reaches', async () => {
  const before = await files(station), report = await read(station), { entry, analysis } = report.walk;
  const named = (x: number, z: number) => {
    const { flight, flights = [flight] } = analysis.links.find(from(x, z));
    return { flight, flights };
  };
  const a = named(0, -2), b = named(0, 2), above = named(12, 0), apart = named(0, 20);
  expect(entry.spawn[0]).toBeLessThan(0);
  expect([a.flights, b.flights].map(({ length }) => length)).toEqual([2, 2]);
  expect(analysis.reach.reachable).toBe(144 + 1 + 3 * 2); // the spawn and six landings are samples too

  const { code, stdout, stderr } = await command(station, '--group', `${a.flight},${b.flight}`);
  expect({ code, stderr }).toEqual({ code: 0, stderr: '' });
  expect(stdout).not.toContain(temp);
  expect(await files(station)).toEqual(before);
  const impact = JSON.parse(stdout);
  expect(impact).toMatchObject({
    schema: 'gteki.station-impact/1', id: 'example', navigation_use: 'NOT_FOR_ROUTING', evidence: 'MODEL_ONLY',
    geometry_status: report.geometry_status, frame: report.frame, spawn: entry.spawn,
    sourceSha256: report.sourceSha256, modelSha256: report.model.sha256,
    source: report.source, license: report.license, credit: report.credit,
    totals: { links: 4, reachable: 3 }, grid: { cells: 184, reachable: 144 },
  });
  expect(impact.stairs).toEqual([
    { ...above, lostCells: 16, bypassed: false, alternatives: [] },
    ...[{ ...a, lostCells: 0, bypassed: true, alternatives: [b.flight] }, { ...b, lostCells: 0, bypassed: true, alternatives: [a.flight] }]
      .sort((p, q) => p.flight - q.flight),
  ]);
  expect(impact.pairs).toHaveLength(3);
  expect(impact.pairs[0]).toMatchObject({ lostCells: 72, incrementalCells: 72 });
  expect(impact.group).toEqual({
    links: [a.flight, b.flight], flights: [...a.flights, ...b.flights], lostCells: 72, incrementalCells: 72,
  });
  expect(impact.unreached).toEqual([{ theoreticalCells: 40, at: expect.any(Array), stairs: [apart] }]);
  expect(impact.comparison).toBeUndefined();
}, 60_000);

it('tells floor that a new stair opens from the mere landings of one more stair', async () => {
  const now = (await read(station)).walk.analysis;
  // An older version that had not found one of the two replacements. The report counts its landings as reachable samples.
  const spare = await version(station, { links: (link) => !from(0, 2)(link) }), older = (await read(spare)).walk.analysis;
  expect(now.reach.reachable - older.reach.reachable).toBe(2);
  const same = { keptCells: 184, onlyHere: { cells: 0, reachable: 0 }, onlyBaseline: { cells: 0, reachable: 0 } };
  expect((await stationImpact(station, spare)).comparison).toMatchObject({
    ...same, gainedCells: 0, lostCells: 0, landings: { added: 2, removed: 0 },
  });
  // One that had not found the only stair to the top floor, compared both ways round.
  const short = await version(station, { links: (link) => !from(12, 0)(link) });
  expect((await stationImpact(station, short)).comparison).toMatchObject({
    ...same, gainedCells: 16, lostCells: 0, landings: { added: 2, removed: 0 }, baseline: { grid: { cells: 184, reachable: 128 } },
  });
  expect((await stationImpact(short, station)).comparison).toMatchObject({
    ...same, gainedCells: 0, lostCells: 16, landings: { added: 0, removed: 2 }, baseline: { grid: { cells: 184, reachable: 144 } },
  });
}, 60_000);

it('compares no builds of another source, frame or spawn, and none that this code cannot reproduce', async () => {
  const [x, y, z] = (await read(station)).walk.entry.spawn;
  const stale = await version(station, {}), report = await read(stale);
  report.walk.analysis.reach.reachable -= 1;
  await rewrite(stale, report);
  for (const [baseline, message] of [
    [await build(STATION.slice(0, -1)), /source/],
    [await build(STATION, { ...origin, lat: origin.lat + 1e-5 }), /frame/],
    [await version(station, { spawn: [x + 1, y, z] }), /spawn/],
    [stale, /baseline.*reproduce/i],
  ] as const) await expect(stationImpact(station, baseline)).rejects.toThrow(message);

  // The model carries its own source and frame, so a report cannot claim others.
  const moved = await version(station, {}), claim = await read(moved);
  claim.frame.origin[0] += 1e-5;
  await rewrite(moved, claim);
  const { code, stdout, stderr } = await command(moved);
  expect({ code, stdout }).toEqual({ code: 1, stdout: '' });
  expect(JSON.parse(stderr)).toMatchObject({ status: 'FAIL', error: expect.stringMatching(/frame/) });
}, 60_000);

it('compares no search for repairs that stopped short with a longer one', async () => {
  // Walled lanes, each with a stair to one upper floor. Without the stairs, the search for ways between the lanes takes
  // a second batch.
  const lanes = [0, 2, 4, 6];
  const dir = await build([
    floor([-10, 0], [0, 8]), floor([1.8, 6], [0, 8], 1.05), ...lanes.flatMap((z) => steps(0, z + 1)),
    ...lanes.slice(1).map((z): Quad => ({ surface: 'InteriorWallSurface', corners: [[-10, 0, z], [0, 0, z], [0, 3, z], [-10, 3, z]] })),
  ]);
  const none = () => false, batches = async (from: string) => (await read(from)).walk.analysis.reach.repairBatches.length;
  const short = await version(dir, { links: none, batches: 1 }), whole = await version(dir, { links: none, batches: 3 });
  expect([await batches(short), await batches(whole)]).toEqual([1, 2]);
  await expect(stationImpact(whole, short)).rejects.toThrow(/repair/);
  // With its stairs the same model leaves nothing to search. Its single batch is as good as three.
  const joined = await version(dir, { batches: 3 });
  expect(await batches(joined)).toBe(1);
  expect((await stationImpact(joined, whole)).comparison).toMatchObject({ lostCells: 0, landings: { added: 8, removed: 0 } });
}, 60_000);
