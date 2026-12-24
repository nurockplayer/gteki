// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors

import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cp, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { NodeIO } from '@gltf-transform/core';
import { SaxesParser } from 'saxes';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { buildStation } from '../src/station-build.js';
import type { Part, Vec } from '../src/station-ground.js';
import { crossSections, stationSections } from '../src/station-sections.js';

type Kind = Part['kind'];
type Pair = [number, number];
interface Quad { kind: Kind; corners: Vec[] }
const KINDS: Kind[] = ['floor', 'wall', 'ceiling', 'door', 'window', 'fitment'];
const RADIUS = 0.22, BODY = 1.75;

/** A panel over a rectangle in plan. Its height may change along x. */
const sheet = (kind: Kind, [x0, x1]: Pair, y: (x: number) => number = () => 0, [z0, z1]: Pair = [-2, 2]): Quad =>
  ({ kind, corners: [[x0, y(x0), z0], [x0, y(x0), z1], [x1, y(x1), z1], [x1, y(x1), z0]] });
/** An upright panel over a line in plan. */
const panel = (kind: Kind, [xa, za]: Pair, [xb, zb]: Pair, [y0, y1]: Pair = [0, 2.5]): Quad =>
  ({ kind, corners: [[xa, y0, za], [xb, y0, zb], [xb, y1, zb], [xa, y1, za]] });
const across = (kind: Kind, x: number, heights?: Pair) => panel(kind, [x, -2], [x, 2], heights);

const FRAMES = [
  { frame: 'at the origin', place: (p: Vec): Vec => p, back: (p: Vec): Vec => p },
  {
    frame: 'turned, underground and far from the origin',
    place: ([x, y, z]: Vec): Vec => [0.6 * x - 0.8 * z + 350, y - 12.5, 0.8 * x + 0.6 * z - 420],
    back: ([x, y, z]: Vec): Vec => [0.6 * (x - 350) + 0.8 * (z + 420), y + 12.5, 0.6 * (z + 420) - 0.8 * (x - 350)],
  },
];

describe.each(FRAMES)('crossSections $frame', ({ place, back }) => {
  /** One line through one part per category, as in the GLB. Quad n of a category is its triangles 2n and 2n + 1. */
  function inspect(quads: Quad[], b: Vec = [1.78, 0, 0], a: Vec = [0, 0, 0]) {
    const parts = KINDS.flatMap((kind): Part[] => {
      const own = quads.filter((quad) => quad.kind === kind);
      return own.length ? [{
        kind, positions: new Float32Array(own.flatMap(({ corners }) => corners.flatMap(place))),
        indices: new Uint32Array(own.flatMap((_, n) => [0, 1, 2, 0, 2, 3].map((k) => 4 * n + k))),
      }] : [];
    });
    return crossSections(parts, [{ a: place(a), b: place(b) }])[0]!;
  }
  type Walk = ReturnType<typeof inspect>['walks'][number];
  const facts = ({ stopped }: Walk) => stopped!.findings.map(({ kind, category, triangles }) => [kind, category, triangles]);
  /** Plan distance the body still had to `x` at the last accepted foot and at the first rejected centre. */
  const left = ({ foot, stopped }: Walk, x: number) => [foot, stopped!.centre].map((p) => Math.abs(back(p)[0] - x));

  it('proves which wall is inside the body at the first rejected centre, from either end', () => {
    const { walks, between, longitudinal, transverse } = inspect([sheet('floor', [-2, 4]), across('wall', 1)]);
    for (const walk of walks) {
      const [before, after] = left(walk, 1), { findings, clearance, centre } = walk.stopped!;
      expect(before).toBeGreaterThan(RADIUS);
      expect(after).toBeLessThanOrEqual(RADIUS);
      expect(before! - after!).toBeLessThanOrEqual(0.05 + 1e-6);
      expect(back(centre)[1]).toBeCloseTo(0, 5);
      expect(facts(walk)).toEqual([['obstacle', 'wall', [0, 1]]]);
      expect(findings[0]!.distance).toBeCloseTo(after!, 3);
      expect(back(findings[0]!.at!)[0]).toBeCloseTo(1, 3);
      expect(back(findings[0]!.at!)[2]).toBeCloseTo(0, 3);
      expect(clearance).toMatchObject({ category: 'wall', distance: findings[0]!.distance });
      // Only what is inside the body counts as evidence.
      for (const [x, y, z] of findings[0]!.parts!.flat().map(back)) {
        expect(x).toBeCloseTo(1, 3);
        expect(y).toBeGreaterThan(0.0099);
        expect(y).toBeLessThan(BODY + 1e-4);
        expect(Math.abs(z)).toBeLessThan(RADIUS + 1e-4);
      }
    }
    expect(between.map(({ kind, category, triangles }) => [kind, category, triangles])).toEqual([['obstacle', 'wall', [0, 1]]]);

    // The upright plane through the line cuts the wall in a plumb line and the floor in a level one.
    const lines = (category: Kind) => longitudinal.lines.filter((line) => line.category === category);
    expect(lines('wall').map(({ triangle }) => triangle).sort()).toEqual([0, 1]);
    for (const [x, , z] of lines('wall').flatMap(({ points }) => points.map(back))) {
      expect(x).toBeCloseTo(1, 3);
      expect(z).toBeCloseTo(0, 3);
    }
    expect(lines('floor').length).toBeGreaterThan(0);
    for (const [, y, z] of lines('floor').flatMap(({ points }) => points.map(back))) expect([y, z].map((v) => Math.abs(v) < 1e-3)).toEqual([true, true]);
    // Both ends stop at one face, so one transverse plane shows it, and shows it whole.
    expect(transverse.map(({ of }) => of)).toEqual([['a', 'b', 'between']]);
    expect(back(transverse[0]!.origin)[0]).toBeCloseTo(1, 3);
    expect(transverse[0]!.lines.filter(({ category }) => category === 'wall').every(({ points }) => points.length > 2)).toBe(true);
  });

  it.each<{ wall: string; quad: Quad; distance: number }>([
    { wall: 'beside the line', quad: panel('wall', [-2, 0.3], [4, 0.3]), distance: 0.3 },
    // Its bounding box overlaps the body, and the section through the line cuts it.
    { wall: 'running askew across the gap', quad: panel('wall', [0.6, -0.5], [1.6, 0.5]), distance: 0.4 * Math.SQRT1_2 },
  ])('blames only the missing floor when a wall $wall stays clear of the body', ({ quad, distance }) => {
    const { walks } = inspect([sheet('floor', [-2, 0.9]), sheet('floor', [1.3, 4]), quad]);
    walks.forEach((walk, n) => {
      const [before, after] = left(walk, n ? 1.3 : 0.9);
      expect(before).toBeGreaterThan(RADIUS);
      expect(after).toBeLessThanOrEqual(RADIUS);
      expect(walk.stopped!.findings).toHaveLength(1);
      const [gap] = walk.stopped!.findings;
      expect(gap).toMatchObject({ kind: 'gap', across: null });
      expect(gap!.along).toBeCloseTo(0.4, 3);
      expect(gap).not.toHaveProperty('category');
      expect(walk.stopped!.clearance!.category).toBe('wall');
      expect(walk.stopped!.clearance!.distance).toBeGreaterThan(RADIUS);
      expect(Math.abs(walk.stopped!.clearance!.distance - distance)).toBeLessThan(0.05);
    });
  });

  it('names a floor that is too steep, uphill and downhill, instead of a gap or an obstacle', () => {
    const height = (x: number) => Math.min(0.1, Math.max(0, 0.5 * (x - 0.9)));
    const { walks, between } = inspect([sheet('floor', [-2, 0.9]), sheet('floor', [0.9, 1.1], height), sheet('floor', [1.1, 4], () => 0.1)], [1.78, 0.1, 0]);
    expect(walks.map(facts)).toEqual([[['steep', 'floor', [2]]], [['steep', 'floor', [3]]]]);
    for (const walk of walks) {
      expect(walk.stopped!.findings[0]!.grade).toBeCloseTo(0.5, 2);
      expect(walk.stopped!.support.grade).toBeCloseTo(0, 5);
    }
    expect(between).toEqual([]);
  });

  it('measures a step between two level floors with its sign', () => {
    const { walks, between } = inspect([sheet('floor', [-2, 1]), sheet('floor', [1, 4], () => 0.12)], [1.78, 0.12, 0]);
    expect(walks.map((walk) => walk.stopped!.findings.map(({ kind }) => kind))).toEqual([['step'], ['step']]);
    expect(walks[0].stopped!.findings[0]!.rise).toBeCloseTo(0.12, 3);
    expect(walks[1].stopped!.findings[0]!.rise).toBeCloseTo(-0.12, 3);
    expect(between).toEqual([]);
  });

  it('keeps a bare sill and the door behind it apart', () => {
    const { walks, between, transverse } = inspect([
      sheet('floor', [-2, 0.9]), sheet('floor', [1.1, 4]), panel('door', [1, -0.5], [1, 0.5], [0, 2.1]),
      panel('wall', [1, -2], [1, -0.5]), panel('wall', [1, 0.5], [1, 2]),
    ]);
    for (const walk of walks) {
      // The floor ends first. The door is close by, but not yet inside the body.
      expect(walk.stopped!.findings.map(({ kind }) => kind)).toEqual(['gap']);
      expect(walk.stopped!.findings[0]!.along).toBeCloseTo(0.2, 3);
      expect(walk.stopped!.clearance).toMatchObject({ category: 'door' });
      expect(walk.stopped!.clearance!.distance).toBeGreaterThan(RADIUS);
    }
    // On the way to the other end it is, whatever floor there may be. The walls beside it are not.
    expect(between.map(({ kind, category, triangles }) => [kind, category, triangles])).toEqual([['obstacle', 'door', [0, 1]]]);
    expect(transverse.flatMap(({ of }) => of).sort()).toEqual(['a', 'b', 'between']);
  });

  it.each<{ part: string; quad: Quad }>([
    { part: 'a low kerb', quad: across('fitment', 1, [0.1, 0.2]) },
    { part: 'a beam at head height', quad: across('fitment', 1, [1.6, 1.7]) },
    { part: 'a soffit over the line', quad: sheet('ceiling', [0.9, 1.2], () => 1.6) },
    { part: 'a short floor above', quad: sheet('floor', [0.9, 1.1], () => 1) },
  ])('proves $part inside the body', ({ quad }) => {
    const { walks } = inspect([sheet('floor', [-2, 4]), quad], [1.78, 0, 0]);
    expect(walks[0].stopped!.findings.map(({ kind, category }) => [kind, category])).toEqual([['obstacle', quad.kind]]);
  });

  // Downhill of the foot a slope is lower, so in station-ground the head reaches grade * RADIUS further above it.
  const SLOPE = 0.2, HEAD = BODY + SLOPE * RADIUS;
  const ramp = (x: number) => SLOPE * x;
  const rise = (x: number) => SLOPE * (Math.min(1.25, Math.max(0.625, x)) - 0.625);

  it.each<{ floor: string; height: (x: number) => number; floors: Quad[] }>([
    { floor: 'a ramp', height: ramp, floors: [sheet('floor', [-2, 4], ramp)] },
    // At either end two strips of the ramp meet one long edge of a level floor. That is where the body meets the ceiling too.
    { floor: 'a ramp between level floors', height: rise, floors: [
      sheet('floor', [-2, 0.625], rise, [-2.5, 2.5]), sheet('floor', [1.25, 4], rise, [-2.5, 2.5]),
      sheet('floor', [0.625, 1.25], rise, [-2.5, 0]), sheet('floor', [0.625, 1.25], rise, [0, 2.5]),
    ] },
    // station-ground walks up the ramp, which shares the whole edge of the level floor, and not on below it.
    { floor: 'a ramp with another floor on from part of its lower edge', height: rise, floors: [
      sheet('floor', [-2, 0.625], rise), sheet('floor', [0.625, 1.25], rise), sheet('floor', [1.25, 4], rise), sheet('floor', [0.625, 1.25], () => 0, [-1, 1]),
    ] },
  ])('proves a low ceiling over $floor inside the body as far up as the head reaches, from either end', ({ height, floors }) => {
    const under = (clear: number) => inspect([...floors, sheet('ceiling', [0.625, 1.25], (x) => height(x) + clear)], [1.78, height(1.78), 0]);
    for (const clear of [BODY + 0.002, HEAD - 0.002]) {
      const { walks, between } = under(clear);
      for (const { stopped } of walks) expect(stopped!.findings.map(({ kind, category }) => [kind, category])).toEqual([['obstacle', 'ceiling']]);
      // This list assumes no floor, so no slope either.
      expect(between).toEqual([]);
    }
    expect(() => under(HEAD + 0.002)).toThrow(/does not reproduce/);
  });

  it.each<{ floor: string; height: (x: number) => number; clear: number }>([
    { floor: 'a ramp', height: ramp, clear: HEAD + 0.002 },
    { floor: 'a level floor', height: () => 0, clear: BODY + 0.002 },
  ])('blames only the wall when a ceiling over $floor is just above the head', ({ height, clear }) => {
    const { walks } = inspect([sheet('floor', [-2, 4], height), sheet('ceiling', [-2, 4], (x) => height(x) + clear), across('wall', 1)], [1.78, height(1.78), 0]);
    for (const walk of walks) {
      expect(facts(walk)).toEqual([['obstacle', 'wall', [0, 1]]]);
      expect(walk.stopped!.clearance!.category).toBe('wall');
    }
  });

  it.each<{ joint: string; beyond: Quad[]; end: number; kind: string }>([
    { joint: 'a slit of 1 mm', beyond: [sheet('floor', [0.901, 4], (x) => SLOPE * (x - 0.901))], end: SLOPE * (1.78 - 0.901), kind: 'seam' },
    { joint: 'a step of 1 mm', beyond: [sheet('floor', [0.9, 4], (x) => SLOPE * (x - 0.9) + 0.001)], end: SLOPE * (1.78 - 0.9) + 0.001, kind: 'unresolved' },
    { joint: 'floors that overlap', beyond: [sheet('floor', [0.8, 1]), sheet('floor', [1, 4], (x) => SLOPE * (x - 1))], end: SLOPE * (1.78 - 1), kind: 'unresolved' },
  ])('keeps the head at its height on a level floor when the ramp ahead is behind $joint', ({ beyond, end, kind }) => {
    // The body cannot walk on to that ramp, and it fits under this ceiling where it stands.
    const { walks } = inspect([sheet('floor', [-2, 0.9]), ...beyond, sheet('ceiling', [0.4, 0.7], () => BODY + 0.02)], [1.78, end, 0]);
    for (const { stopped } of walks) expect(stopped!.findings.map((finding) => finding.kind)).toEqual([kind]);
    expect(left(walks[0], 0.7)[1]).toBeLessThan(RADIUS);
  });

  it.each<{ share: string; sides: Pair }>([{ share: 'the whole edge', sides: [-2, 2] }, { share: 'part of the edge', sides: [-1, 1] }])(
    'blames only the wall where a ramp goes down from $share between two level floors', ({ sides }) => {
      const quads = [sheet('floor', [-2, 1]), sheet('floor', [1, 4]), sheet('floor', [1, 4], (x) => SLOPE * (1 - x), sides), sheet('ceiling', [-2, 4], () => BODY + 0.02)];
      // The body stays on the level floors and crosses under this ceiling.
      expect(() => inspect(quads)).toThrow(/does not reproduce/);
      const { walks } = inspect([...quads, across('wall', 1)]);
      for (const walk of walks) {
        expect(facts(walk)).toEqual([['obstacle', 'wall', [0, 1]]]);
        expect(walk.stopped!.clearance!.category).toBe('wall');
      }
    });

  it('calls a slit of 1 mm a seam of the model, not a gap', () => {
    const { walks } = inspect([sheet('floor', [-2, 1]), sheet('floor', [1.001, 4])]);
    for (const { stopped } of walks) {
      expect(stopped!.findings.map(({ kind }) => kind)).toEqual(['seam']);
      expect(stopped!.findings[0]!.along).toBeCloseTo(0.001, 3);
    }
  });

  it('claims nothing where the floors look continuous and no triangle is in the way', () => {
    // Two sloped floors overlap by less than the body and share no edge, so stationGround cannot join them.
    const slope = (x: number) => 0.125 * x;
    const { walks, between } = inspect([sheet('floor', [-2, 1.1], slope), sheet('floor', [0.9, 4], slope, [-1.5, 1.5])], [1.78, slope(1.78), 0]);
    for (const { stopped } of walks) expect(stopped!.findings).toEqual([{ kind: 'unresolved' }]);
    expect(between).toEqual([]);
  });

  it('says so when small steps pass where the single sweep did not', () => {
    // Level floors that overlap carry a sweep only while all of it is level, and this one runs on to a gentle ramp.
    const { walks, between } = inspect([
      sheet('floor', [-2, 0.5]), sheet('floor', [-0.5, 1.2], () => 0, [-1.5, 1.5]), sheet('floor', [1.2, 4], (x) => 0.1 * (x - 1.2), [-1.5, 1.5]),
    ], [1.5, 0.03, 0], [-0.4, 0, 0]);
    expect(walks.map(({ stopped }) => stopped)).toEqual([null, null]);
    expect(back(walks[0].foot)[0]).toBeCloseTo(1.5, 4);
    expect(back(walks[1].foot)[0]).toBeCloseTo(-0.4, 4);
    expect(between).toEqual([]);
  });

  it('refuses a line that the model does not break, or whose ends it does not carry', () => {
    const floor = sheet('floor', [-2, 4]), high = sheet('ceiling', [0.9, 4], () => 1.9);
    expect(() => inspect([floor, high])).toThrow(/does not reproduce/);
    expect(() => inspect([floor, across('wall', 1)], [1.78, 0.02, 0])).toThrow(/does not reproduce/);
    expect(() => inspect([floor, across('wall', 1)], [4.5, 0, 0], [3, 0, 0])).toThrow(/does not reproduce/);
  });
});

const digest = (data: string | Buffer) => createHash('sha256').update(data).digest('hex');
/** GRS80 metres per degree at 35.7 N, as in station-shells.test.ts. */
const NORTH = 110953.449, EAST = 90503.939;
const DOOR = 'door&quot;&gt;&lt;script src=&apos;https://example.org/x.js&apos;&gt;';
const DOOR_ID = `door"><script src='https://example.org/x.js'>`;
type Corner = [east: number, north: number, height: number];
const polygon = (corners: Corner[]) => `<g:surfaceMember><g:Polygon srsName="EPSG:6697"><g:exterior><g:LinearRing><g:posList>${
  [...corners, corners[0]!].map(([e, n, h]) => `${35.7 + n / NORTH} ${139.7 + e / EAST} ${h}`).join(' ')
}</g:posList></g:LinearRing></g:exterior></g:Polygon></g:surfaceMember>`;
const surface = (type: string, id: string, polygons: Corner[][], inner = '') => `<b:${type} g:id="${id}"><g:name>PRIVATE NAME</g:name>
  <b:lod4MultiSurface><g:MultiSurface>${polygons.map(polygon).join('')}</g:MultiSurface></b:lod4MultiSurface>${inner}</b:${type}>`;
const FLOOR = -4.2;
const slab = (e0: number, e1: number): Corner[] => [[e0, 0, FLOOR], [e1, 0, FLOOR], [e1, 4, FLOOR], [e0, 4, FLOOR]];
const upright = (n0: number, n1: number, h0: number, h1: number): Corner[] => [[4, n0, h0], [4, n1, h0], [4, n1, h1], [4, n0, h1]];
/** Two rooms with a shut door between them, and a third floor beyond a gap of 0.3 m. */
const hall = (room: string) => `<b:Room xmlns:b="http://www.opengis.net/citygml/building/2.0" xmlns:g="http://www.opengis.net/gml" g:id="${room}"><g:name>PRIVATE NAME</g:name>
  <b:boundedBy>${surface('FloorSurface', 'floor', [slab(0, 4), slab(4, 8), slab(8.3, 12)])}</b:boundedBy>
  <b:boundedBy>${surface('InteriorWallSurface', 'partition', [upright(0, 2, FLOOR, -1.7), upright(3, 4, FLOOR, -1.7), upright(2, 3, -2.1, -1.7)],
    `<b:opening>${surface('Door', DOOR, [upright(2, 3, FLOOR, -2.1)])}</b:opening>`)}</b:boundedBy></b:Room>`;

describe('stationSections', () => {
  const mask = process.umask();
  let temp: string, store: string, station: string, other: string;
  const terms = { source: 'https://example.org/source', license: 'https://example.org/license', credit: 'Fixture <b>& City</b>', member: 'udx/ubld/hall.gml' };
  async function build(id: string, room: string) {
    const xml = hall(room), input = join(temp, id + '.gml'), profile = join(temp, id + '.json');
    await writeFile(input, xml);
    await writeFile(profile, JSON.stringify({ ...terms, id, title: '駅 <i>', origin: { lat: 35.7, lon: 139.7 }, sha256: digest(xml) }));
    return (await buildStation(profile, input)).output;
  }
  beforeAll(async () => {
    temp = await mkdtemp(join(tmpdir(), 'station-sections-'));
    store = join(temp, 'store');
    vi.stubEnv('GTEKI_GIS_STORE', store);
    station = await build('example', 'room');
    other = await build('example-b1', 'other-room');
  }, 60_000);
  afterAll(async () => {
    process.umask(mask);
    vi.unstubAllEnvs();
    await rm(temp, { recursive: true, force: true });
  });

  const cwd = fileURLToPath(new URL('..', import.meta.url));
  const command = (...args: string[]) => promisify(execFile)(join(cwd, 'node_modules/.bin/tsx'), ['src/station-sections.ts', ...args], { cwd });
  const json = async (...path: string[]) => JSON.parse(await readFile(join(...path), 'utf8'));
  const outputs = () => readdir(join(store, 'out', 'station-sections')).catch(() => []);

  it('writes every retained break of a real build with exact triangles, their objects and the attribution', async () => {
    const before = await readdir(station);
    const { stdout } = await command(station);
    const receipt = JSON.parse(stdout), sections = await json(receipt.output, 'sections.json');
    expect(await readdir(receipt.output).then((files) => files.sort())).toEqual(['index.html', 'sections.json']);
    expect(basename(receipt.output)).toMatch(/^example-\w{6}$/);
    expect(await outputs()).toEqual([basename(receipt.output)]);
    expect(await readdir(station)).toEqual(before);

    const report = await json(station, 'report.json'), index = await json(station, 'features.json');
    const { breaks, totals } = report.walk.analysis.reach;
    expect(breaks.length).toBeGreaterThan(1);
    expect(receipt).toMatchObject({ id: 'example', breaks: { inspected: breaks.length, retained: breaks.length, total: totals.breaks } });
    expect(sections).toMatchObject({
      schema: 'gteki.station-sections/1', id: 'example', ...terms, sourceSha256: report.sourceSha256, frame: report.frame, model: report.model,
      navigation_use: 'NOT_FOR_ROUTING', geometry_status: 'UNVERIFIED_RAW_CONVERSION', verification: 'UNVERIFIED',
    });
    expect(sections.sections.map((s: { break: number; a: Vec; b: Vec }) => [s.break, s.a, s.b])).toEqual(breaks.map((b: { a: Vec; b: Vec }, n: number) => [n, b.a, b.b]));
    // Heights stay those of the source, and names stay in the private index.
    for (const { a } of sections.sections) expect(a[1]).toBeCloseTo(FLOOR, 5);
    const html = await readFile(join(receipt.output, 'index.html'), 'utf8');
    for (const text of [stdout, JSON.stringify(sections), html]) expect(text).not.toContain('PRIVATE NAME');

    const objects = new Map(sections.objects.map((object: { feature: number }) => [object.feature, object]));
    const kinds = (s: any) => new Set([s.between, ...s.walks.map((walk: any) => walk.stopped.findings)].flat().map((f: any) => f.category ?? f.kind));
    const door = sections.sections.find((s: any) => kinds(s).has('door')), gap = sections.sections.find((s: any) => kinds(s).has('gap'));
    expect([...kinds(door)]).toEqual(['door']);
    expect([...kinds(gap)]).toEqual(['gap']);
    expect(objects.get(door.between[0].feature)).toEqual({ feature: door.between[0].feature, type: 'Door', id: DOOR_ID, parent: expect.any(Number) });
    expect(receipt.findings).toMatchObject({ obstacle: 2, gap: 2 * (breaks.length - 1) });

    // Each index leads back to its own triangle of the model, and each object to its own range in the index.
    const glb = (await new NodeIO().readBinary(await readFile(join(station, 'station.glb')))).getRoot();
    const primitives = new Map(glb.listNodes().map((node) => [node.getName(), node.getMesh()!.listPrimitives()[0]!]));
    const check = (category: string, triangle: number, feature: number, points: Vec[]) => {
      const primitive = primitives.get(category)!, [a, b, c] = [0, 1, 2].map((k) => primitive.getAttribute('POSITION')!.getElement(primitive.getIndices()!.getScalar(3 * triangle + k), []));
      const [u, v] = [b!, c!].map((p) => p.map((value, d) => value - a![d]!)), n = [u![1]! * v![2]! - u![2]! * v![1]!, u![2]! * v![0]! - u![0]! * v![2]!, u![0]! * v![1]! - u![1]! * v![0]!];
      const length = Math.hypot(...n);
      for (const p of points) {
        expect(Math.abs(p.reduce((sum, value, d) => sum + (value - a![d]!) * n[d]!, 0) / length)).toBeLessThan(1e-3);
        for (const d of [0, 1, 2]) {
          expect(p[d]).toBeGreaterThan(Math.min(a![d]!, b![d]!, c![d]!) - 1e-3);
          expect(p[d]).toBeLessThan(Math.max(a![d]!, b![d]!, c![d]!) + 1e-3);
        }
      }
      expect(index.spans.find((span: any) => span.category === category && span.first <= triangle && triangle < span.first + span.count).feature).toBe(feature);
      expect(objects.has(feature)).toBe(true);
    };
    let checked = 0;
    for (const s of sections.sections) {
      for (const { lines, total } of [s.longitudinal, ...s.transverse]) {
        expect(lines.length).toBe(total);
        for (const { category, triangle, feature, points } of lines) { check(category, triangle, feature, points); checked++; }
      }
      for (const finding of [s.between, ...s.walks.map((walk: any) => walk.stopped.findings)].flat()) {
        finding.triangles?.forEach((triangle: number, n: number) => check(finding.category, triangle, finding.feature, finding.parts[n]));
      }
    }
    expect(checked).toBeGreaterThan(10);
  }, 60_000);

  it('makes a page that loads nothing, runs nothing and shows source strings only as text', async () => {
    const { output } = await stationSections(station, [1, 0]);
    const html = await readFile(join(output, 'index.html'), 'utf8'), { sections } = await json(output, 'sections.json');
    expect(sections.map((s: { break: number }) => s.break)).toEqual([1, 0]);

    // The markup is well-formed XML, so a strict parser sees exactly the elements a browser does.
    const elements: { name: string; attributes: Record<string, string> }[] = [];
    let text = '';
    const parser = new SaxesParser();
    parser.on('error', (error) => { throw error; });
    parser.on('opentag', (tag) => elements.push({ name: tag.name, attributes: tag.attributes as Record<string, string> }));
    parser.on('text', (value) => { text += value; });
    parser.write(html).close();
    expect(elements.filter(({ name }) => /^(script|img|image|link|iframe|object|embed|video|audio|use|form|b|i)$/i.test(name))).toEqual([]);
    const attributes = elements.flatMap((element) => Object.entries(element.attributes));
    expect(attributes.filter(([name]) => /^(src|srcset|on.*|style|action|data|poster)$/i.test(name))).toEqual([]);
    expect(attributes.filter(([name, value]) => /href$/i.test(name) && !value.startsWith('#'))).toEqual([]);
    expect(html).not.toMatch(/url\(|@import|javascript:/i);
    for (const shown of [DOOR_ID, terms.credit, terms.source, terms.license, '駅 <i>', 'NOT_FOR_ROUTING', '営業時間']) expect(text).toContain(shown);

    const ids = elements.flatMap(({ attributes: { id } }) => id ?? []);
    expect(elements.flatMap(({ name, attributes: { href } }) => name === 'a' ? href! : [])).toEqual(['#break-1', '#break-0']);
    expect(ids).toEqual(expect.arrayContaining(['break-1', 'break-0']));
    expect(elements.filter(({ name }) => name === 'svg').length).toBe(sections.reduce((sum: number, s: any) => sum + 1 + s.transverse.length, 0));
  }, 60_000);

  it('refuses files that do not belong together and leaves nothing behind', async () => {
    const before = await outputs();
    let copies = 0;
    /** A copy of the station package with some of its files taken from the other station or edited. */
    async function broken(from: string[], edits: Record<string, (value: any) => void> = {}) {
      const dir = join(temp, 'broken-' + copies++);
      await cp(station, dir, { recursive: true });
      for (const file of from) await cp(join(other, file), join(dir, file));
      for (const [file, edit] of Object.entries(edits)) {
        const value = await json(dir, file);
        edit(value);
        await writeFile(join(dir, file), JSON.stringify(value));
      }
      return dir;
    }
    const refuse = async (reason: RegExp, dir: string, indexes: number[] = []) => expect(stationSections(dir, indexes)).rejects.toThrow(reason);

    // The two stations differ only in one source id, as two releases of one tile could.
    await refuse(/features\.json/, await broken(['features.json']));
    await refuse(/features\.json/, await broken(['station.glb', 'report.json']));
    const { model } = await json(station, 'report.json');
    await refuse(/station\.glb/, await broken([], { 'report.json': (report) => { report.model.sha256 = digest('other'); } }));
    await refuse(/station\.glb/, await broken(['station.glb']));
    await refuse(/station\.glb/, await broken(['station.glb', 'features.json'], { 'report.json': (report) => { report.model = { ...model }; } }));
    // Only station.glb is checked against the receipts, so only that file may be read, whatever name they give.
    const renamed = (value: any) => { value.model.file = 'other.glb'; };
    const elsewhere = await broken([], { 'report.json': renamed, 'features.json': renamed });
    await cp(join(other, 'station.glb'), join(elsewhere, 'other.glb'));
    await refuse(/station\.glb/, elsewhere);
    await refuse(/features\.json/, await broken([], { 'features.json': (index) => { index.model.bytes++; } }));
    await refuse(/features\.json/, await broken([], { 'features.json': (index) => { index.spans[0].count--; } }));
    await refuse(/features\.json/, await broken([], { 'features.json': (index) => { index.spans.pop(); } }));
    await refuse(/features\.json/, await broken([], { 'features.json': (index) => { index.spans[0].feature = index.features.length; } }));
    await refuse(/features\.json/, await broken([], { 'features.json': (index) => { index.frame.origin[0] += 0.001; } }));
    // Both receipts agree with each other here, but not with what the model itself carries.
    const moved = (value: any) => { value.frame.origin[0] += 0.001; };
    await refuse(/station\.glb/, await broken([], { 'report.json': moved, 'features.json': moved }));
    await refuse(/does not reproduce/, await broken([], { 'report.json': (report) => { const { a, b } = report.walk.analysis.reach.breaks[0]; b[0] = a[0] - (b[0] - a[0]) / 2; } }));
    await refuse(/No break 99/, station, [0, 99]);
    expect(await outputs()).toEqual(before);

    const failure = (...args: string[]) => command(...args).then(() => '', ({ stderr }) => String(stderr));
    for (const args of [[], [station, 'first'], [station, '-1']]) expect(await failure(...args)).toContain('station-sections.ts <station-build-output-dir> [break-index...]');
    expect(await outputs()).toEqual(before);
  }, 60_000);
});
