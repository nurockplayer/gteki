// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors

import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cp, mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { crc32, deflateSync } from 'node:zlib';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { floorRegister } from '../src/floor-register.js';
import { buildStation } from '../src/station-build.js';

type Point = [number, number];
const digest = (data: string | Buffer) => createHash('sha256').update(data).digest('hex');

/** A plain greyscale image. */
function png(width: number, height: number, fill = 0) {
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type, 'latin1'), data]), size = Buffer.alloc(4), crc = Buffer.alloc(4);
    size.writeUInt32BE(data.length);
    crc.writeUInt32BE(crc32(body));
    return Buffer.concat([size, body, crc]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  return Buffer.concat([
    Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'), chunk('IHDR', header),
    chunk('IDAT', deflateSync(Buffer.alloc((width + 1) * height, fill))), chunk('IEND', Buffer.alloc(0)),
  ]);
}

/** Where a drawing puts its pixels when it is turned counter-clockwise about its top left corner. Apart from the code under test. */
const drawn = (scale: number, degrees: number, corner: Point) => ([x, y]: Point): Point => {
  const turn = degrees * Math.PI / 180, right = scale * x, up = -scale * y;
  return [corner[0] + right * Math.cos(turn) - up * Math.sin(turn), corner[1] + right * Math.sin(turn) + up * Math.cos(turn)];
};
const PLACE = drawn(0.1, 126, [40, -25]);
const PLAN = png(1000, 800), OTHER_PLAN = png(1000, 800, 1);
// Local evidence in words, not links: the tool must neither fetch nor judge it.
const DRAWING = { source: 'Synthetic drawing, sheet 3', license: 'Letter of 2026-12-01, file 12', credit: 'Fixture Metro', usage: 'geometry' };
const SURVEY = { source: 'Synthetic survey', license: 'Own work', credit: 'Fixture Team', usage: 'geometry' };
/** The corners of a square, and two places inside it. */
const FIT: Point[] = [[200, 100], [800, 100], [800, 700], [200, 700]], CHECK: Point[] = [[500, 250], [650, 550]];
const FEATURES: { id: string; kind: string; pixels: Point[]; paid: boolean | null; restriction: string | null }[] = [
  { id: 'gate', kind: 'point', pixels: [[200, 100]], paid: true, restriction: null },
  { id: 'shop', kind: 'polygon', pixels: [[300, 200], [400, 200], [400, 300], [300, 300]], paid: false, restriction: 'Staff only' },
  { id: 'hall', kind: 'polygon', pixels: [[700, 600], [900, 600], [700, 650]], paid: null, restriction: null },
];

const mask = process.umask();
let temp: string, station: string, report: Awaited<ReturnType<typeof buildStation>>;
beforeAll(async () => {
  temp = await mkdtemp(join(tmpdir(), 'floor-register-'));
  vi.stubEnv('GTEKI_GIS_STORE', join(temp, 'store'));
  const room = `<b:Room xmlns:b="http://www.opengis.net/citygml/building/2.0" xmlns:g="http://www.opengis.net/gml"><b:FloorSurface>
    <g:Polygon srsName="EPSG:6697"><g:exterior><g:LinearRing><g:posList>35.7 139.7 -4 35.7 139.7001 -4 35.7001 139.7001 -4 35.7001 139.7 -4 35.7 139.7 -4
    </g:posList></g:LinearRing></g:exterior></g:Polygon></b:FloorSurface></b:Room>`;
  await writeFile(join(temp, 'station.gml'), room);
  await writeFile(join(temp, 'profile.json'), JSON.stringify({
    id: 'example', title: 'Station', origin: { lat: 35.7, lon: 139.7 }, member: 'station.gml', sha256: digest(room),
    source: 'https://example.org/city', license: 'https://example.org/terms', credit: 'Fixture City',
  }));
  report = await buildStation(join(temp, 'profile.json'), join(temp, 'station.gml'));
  station = report.output;
  await writeFile(join(temp, 'plan.png'), PLAN);
}, 60_000);
afterAll(async () => {
  process.umask(mask);
  vi.unstubAllEnvs();
  await rm(temp, { recursive: true, force: true });
});

/** The manifest of a floor whose landmarks are exactly where `place` puts them. */
const draft = (place = PLACE, fit = FIT, check = CHECK) => ({
  stationId: 'example', stationSha256: report.model.sha256, floorId: 'fixture-metro:B1',
  plan: { file: 'plan.png', sha256: digest(PLAN), width: 1000, height: 800, ...DRAWING }, references: { ...SURVEY },
  landmarks: [
    ...fit.map((pixel, i) => ({ id: `fit-${i}`, pixel: [...pixel] as Point, en: place(pixel), role: 'fit' })),
    ...check.map((pixel, i) => ({ id: `check-${i}`, pixel: [...pixel] as Point, en: place(pixel), role: 'check' })),
  ],
  features: structuredClone(FEATURES),
});
type Manifest = ReturnType<typeof draft>;
async function save(manifest: Manifest | string) {
  const path = join(temp, 'manifest.json');
  await writeFile(path, typeof manifest === 'string' ? manifest : JSON.stringify(manifest));
  return path;
}
const read = async (output: string) => JSON.parse(await readFile(join(output, 'registration.json'), 'utf8'));
const register = async (manifest: Manifest) => read((await floorRegister(station, await save(manifest))).output);
const outputs = () => readdir(join(temp, 'store', 'out', 'floor-register')).catch(() => []);

const cwd = fileURLToPath(new URL('..', import.meta.url));
/** The real command: its exit code and what it prints. */
const gis = (args: string[], store = join(temp, 'store')) =>
  promisify(execFile)(join(cwd, 'node_modules/.bin/tsx'), ['src/cli.ts', ...args], { cwd, env: { ...process.env, GTEKI_GIS_STORE: store } })
    .then(({ stdout, stderr }) => ({ code: 0, stdout, stderr }), ({ code, stdout, stderr }) => ({ code, stdout, stderr }));
const close = (value: number) => expect.closeTo(value, 7);

it.each([0, 37, 90, 126, -150])('places a plan turned by %d degrees to within a micrometre', async (degrees) => {
  const place = drawn(0.08, degrees, [12.5, -40]);
  const { status, transform: { a, b, tx, ty }, scaleMPerPx, rotationDeg, features } = await register(draft(place));
  expect(status).toBe('accepted');
  expect(scaleMPerPx).toBeCloseTo(0.08, 9);
  expect(rotationDeg).toBeCloseTo(degrees, 7);
  expect(features).toHaveLength(FEATURES.length);
  FEATURES.forEach(({ pixels }, i) => pixels.forEach(([x, y], n) => {
    const [east, north] = features[i].coordinates[n], truth = place([x, y]);
    expect(Math.hypot(east - truth[0], north - truth[1])).toBeLessThan(1e-6);
    // The published transform alone gives the published coordinates.
    expect([a * x + b * y + tx, b * x - a * y + ty]).toEqual([close(east), close(north)]);
  }));
});

it('writes one private, reproducible registration that keeps the floor, the frame and every source', async () => {
  const path = await save(draft()), before = await readdir(station);
  const run = await gis(['floor-register', station, path]);
  expect(run).toMatchObject({ code: 0, stderr: '' });
  const { output, ...printed } = JSON.parse(run.stdout);
  expect(printed).toMatchObject({ stationId: 'example', floorId: 'fixture-metro:B1', status: 'accepted', reasons: [], mapped: 3, extrapolated: 1 });
  expect(await readdir(output)).toEqual(['registration.json']);
  expect(await outputs()).toContain(output.split('/').at(-1));
  expect((await stat(join(output, 'registration.json'))).mode & 0o777).toBe(0o600);
  expect(await readdir(station)).toEqual(before);

  const { source, member, sourceSha256, license, credit, frame, model } = report;
  expect(await read(output)).toEqual({
    schema: 'gteki.floor-registration/1', stationId: 'example', stationSha256: model.sha256, floorId: 'fixture-metro:B1', frame,
    stationSource: { source, member, sourceSha256, license, credit },
    manifestSha256: digest(await readFile(path)), plan: { sha256: digest(PLAN), width: 1000, height: 800, ...DRAWING }, references: SURVEY,
    geometry_status: 'UNVERIFIED', navigation_use: 'NOT_FOR_ROUTING', routable: false, status: 'accepted', reasons: [],
    transform: { a: close(0.1 * Math.cos(126 * Math.PI / 180)), b: close(0.1 * Math.sin(126 * Math.PI / 180)), tx: close(40), ty: close(-25) },
    scaleMPerPx: close(0.1), rotationDeg: close(126), toleranceM: 1,
    residuals: draft().landmarks.map(({ id, role, pixel, en }) => ({ id, role, pixel, en, predicted: en.map(close), errorM: close(0) })),
    fit: { rmsM: close(0), maxM: close(0) }, check: { rmsM: close(0), maxM: close(0) },
    // Paid, free and unknown stay apart. One corner of the hall is outside the four fit landmarks; the gate is on one of them.
    features: FEATURES.map((feature) => ({
      ...feature, extrapolated: feature.id === 'hall', coordinates: feature.pixels.map(pixel => PLACE(pixel).map(close)),
    })),
    limits: expect.arrayContaining([expect.stringMatching(/synthetic.*field/)]),
  });

  const other = JSON.parse((await gis(['floor-register', station, path], join(temp, 'other-store'))).stdout).output;
  expect(other).not.toBe(output);
  const text = await readFile(join(output, 'registration.json'), 'utf8');
  expect(await readFile(join(other, 'registration.json'), 'utf8')).toBe(text);
  expect(text).not.toMatch(/plan\.png|floor-register-/);
}, 60_000);

/** Moves the corners of the square by turns east and west. No shift, turn or scale can follow, so least squares leaves all of it. */
const shake = (manifest: Manifest, metres: number) => {
  for (const [i, { en }] of manifest.landmarks.slice(0, 4).entries()) en[0] += i % 2 ? -metres : metres;
  return manifest;
};

it('leaves the checks out of the fit and keeps a report without coordinates when one is off', async () => {
  const noisy = await register(shake(draft(), 0.4));
  expect(noisy).toMatchObject({ status: 'accepted', fit: { rmsM: close(0.4), maxM: close(0.4) }, check: { rmsM: close(0), maxM: close(0) } });
  expect(noisy.transform).toEqual((({ a, b, tx, ty }) => ({ a: close(a), b: close(b), tx: close(tx), ty: close(ty) }))((await register(draft())).transform));

  const moved = shake(draft(), 0.4);
  moved.landmarks[5].en[0] += 3;
  moved.landmarks[5].en[1] -= 4;
  const run = await gis(['floor-register', station, await save(moved)]);
  expect(run.code).toBe(1);
  const { output, ...printed } = JSON.parse(run.stdout), rejected = await read(output);
  expect(printed).toMatchObject({ status: 'rejected', reasons: rejected.reasons, mapped: 0 });
  expect(rejected).toMatchObject({ status: 'rejected', transform: noisy.transform, fit: noisy.fit, check: { rmsM: close(5 / Math.SQRT2), maxM: close(5) } });
  expect(rejected.residuals.slice(0, 5)).toEqual(noisy.residuals.slice(0, 5));
  expect(rejected.residuals[5]).toMatchObject({ id: 'check-1', role: 'check', predicted: noisy.residuals[5].predicted, errorM: close(5) });
  expect(rejected.reasons).toEqual([expect.stringMatching(/check-1.* 5 m/)]);
  expect(rejected).not.toHaveProperty('features');
}, 60_000);

it('accepts residuals up to one metre, for the fit and for the checks', async () => {
  const off = (metres: number) => {
    const manifest = draft();
    manifest.landmarks[4].en[1] += metres;
    return manifest;
  };
  for (const manifest of [shake(draft(), 1), off(1)]) expect(await register(manifest)).toMatchObject({ status: 'accepted', reasons: [] });
  expect(await register(off(1.01))).toMatchObject({ status: 'rejected', reasons: [expect.stringMatching(/check-0/)] });
  const { reasons, ...loose } = await register(shake(draft(), 1.01));
  expect(reasons).toEqual([expect.stringMatching(/fit-\d/)]);
  expect(loose).not.toHaveProperty('features');
});

/** A strip of 18 by 0.6 m. Its mirror image is only 0.6 m off anywhere, and not at all on its middle line. */
const STRIP: [Point[], Point[]] = [[[200, 400], [800, 400], [800, 420], [200, 420]], [[500, 410]]];
it.each<[string, number, Point[], Point[]]>([
  ['60 m', 0.1, FIT, CHECK], ['30 cm', 0.0005, FIT, CHECK], ['a narrow strip', 0.03, ...STRIP],
])('tells a plan from its mirror image over %s', async (_, scale, fit, check) => {
  const place = drawn(scale, 20, [3, 8]);
  expect(await register(draft(place, fit, check))).toMatchObject({ status: 'accepted', reasons: [] });
  const swapped = draft(place, fit, check), upward = draft(place, fit, check);
  for (const landmark of swapped.landmarks) landmark.en.reverse();
  for (const landmark of upward.landmarks) landmark.pixel[1] = 799 - landmark.pixel[1];
  for (const mirrored of [swapped, upward]) {
    const registration = await register(mirrored);
    expect(registration).toMatchObject({ status: 'rejected', reasons: expect.arrayContaining([expect.stringMatching(/mirror/)]) });
    expect(registration).not.toHaveProperty('features');
  }
});

it('refuses noise that hides which way up a narrow strip is', async () => {
  // Across the strip, by turns to either side, and always within the limit of 0.9 m.
  const noisy = (metres: number) => register(shake(draft(drawn(0.03, 90, [3, 8]), ...STRIP), metres));
  expect(await noisy(0.2)).toMatchObject({ status: 'accepted', reasons: [] });
  expect(await noisy(0.4)).toMatchObject({ status: 'rejected', reasons: [expect.stringMatching(/mirror/)] });
});

it('judges landmarks within a metre of each other by their own size', async () => {
  const mixed = draft(drawn(0.0005, 20, [3, 8])), [first, second] = mixed.landmarks;
  [first.en, second.en] = [second.en, first.en];
  const { status, fit, toleranceM } = await register(mixed);
  expect(fit.maxM).toBeLessThan(1);
  expect(toleranceM).toBeCloseTo(0.1 * 300 * Math.SQRT2 * 0.0005, 9);
  expect(status).toBe('rejected');
});

/** Marks landmarks as the review page exports them: with the floor and the plan that a person confirmed them on. */
const bind = (landmarks: Manifest['landmarks'], change: object = {}) => {
  for (const landmark of landmarks) Object.assign(landmark, { binding: { floorId: 'fixture-metro:B1', planSha256: digest(PLAN), ...change } });
};

it('fits landmarks bound to this floor and plan like those written by hand', async () => {
  const { manifestSha256, ...byHand } = await register(draft());
  const all = draft(), mixed = draft();
  bind(all.landmarks);
  bind([mixed.landmarks[0], mixed.landmarks[2], mixed.landmarks[5]]);
  for (const manifest of [all, mixed]) {
    const { manifestSha256: own, ...bound } = await register(manifest);
    expect(own).not.toBe(manifestSha256);
    expect(bound).toEqual(byHand);
  }
});

const JPEG = Buffer.from('ffd8ffe000104a46494600010100000100010000ffd9', 'hex');
/** The plan with another width in its header, and after a transfer that cleared the top bit of its first byte. */
const DAMAGED = png(1000, 800).fill(1, 19, 20), STRIPPED = png(1000, 800).fill(9, 0, 1);
it.each(Object.entries<[edit: (manifest: Manifest) => unknown, reason: RegExp]>({
  'another station': [m => { m.stationId = 'other'; }, /stationId.*example/],
  'another station model': [m => { m.stationSha256 = digest('other'); }, /stationSha256/],
  'a floor label without its operator': [m => { m.floorId = 'B1'; }, /floorId.*operator/],
  'a second floor label': [m => Object.assign(m.features[1], { floor: 'B2' }), /features\[1\]\.floor/],
  'a changed plan': [m => { m.plan.sha256 = digest('other'); }, /plan.*SHA-256/],
  'a plan of another size': [m => { m.plan.width = 2000; }, /1000 x 800/],
  'a plan that is no PNG': [m => Object.assign(m.plan, { file: 'plan.jpg', sha256: digest(JPEG) }), /PNG/],
  'a damaged PNG header': [m => Object.assign(m.plan, { file: 'damaged.png', sha256: digest(DAMAGED) }), /PNG/],
  'a damaged PNG signature': [m => Object.assign(m.plan, { file: 'stripped.png', sha256: digest(STRIPPED) }), /PNG/],
  'a facts-only plan': [m => { m.plan.usage = 'facts-only'; }, /plan\.usage.*geometry/],
  'facts-only positions': [m => { m.references.usage = 'facts-only'; }, /references\.usage.*geometry/],
  'a blank licence': [m => { m.references.license = ' '; }, /references\.license/],
  'two fit landmarks': [m => m.landmarks.splice(0, 2), /three fit/],
  'no check': [m => m.landmarks.splice(4), /one check/],
  'an unknown role': [m => { m.landmarks[0].role = 'control'; }, /landmarks\[0\]\.role/],
  'a repeated id': [m => { m.landmarks[5].id = 'fit-0'; }, /repeated.*fit-0/],
  'a check on the pixel of a fit landmark': [m => { m.landmarks[4].pixel = [200.5, 100]; }, /fit-0 and check-0/],
  'a check at the position of a fit landmark': [m => { m.landmarks[4].en = m.landmarks[1].en; }, /fit-1 and check-0/],
  'the same fit landmark twice': [m => m.landmarks.push({ ...m.landmarks[2], id: 'again' }), /fit-2 and again/],
  'fit landmarks nearly on one line': [m => { m.landmarks.splice(0, 4, ...draft(PLACE, [[100, 100], [300, 301], [700, 700]], []).landmarks); }, /line/],
  'fit landmarks on one line of the plan': [m => m.landmarks.slice(0, 4).forEach(({ pixel }, i) => { pixel[0] = pixel[1] = 100 + 150 * i; }), /line/],
  'fit landmarks on one line of the station': [m => m.landmarks.slice(0, 4).forEach(({ en }, i) => { en[0] = en[1] = 10 * i; }), /line/],
  'a landmark left of the plan': [m => { m.landmarks[0].pixel[0] = -1; }, /landmarks\[0\]\.pixel.*outside/],
  'a feature below the plan': [m => { m.features[1].pixels[2][1] = 800; }, /features\[1\]\.pixels\[2\].*outside/],
  'a position as text': [m => { m.landmarks[1].en = ['1', '2'] as never; }, /landmarks\[1\]\.en/],
  'a position with a height': [m => { m.landmarks[1].en = [1, 2, 3] as never; }, /landmarks\[1\]\.en/],
  'a position in a projected frame': [m => { m.landmarks[1].en = [-12_000, -34_000]; }, /landmarks\[1\]\.en.*origin/],
  'positions too large to add up': [m => m.landmarks.forEach(({ en }) => { en[0] *= 1e305; }), /landmarks\[0\]\.en/],
  'landmarks of another floor on the same image': [m => { bind(m.landmarks); m.floorId = 'fixture-metro:B2'; }, /landmarks\[0\]\.binding\.floorId.*B1.*B2/],
  'landmarks of another image of the same floor': [m => { bind(m.landmarks); Object.assign(m.plan, { file: 'other.png', sha256: digest(OTHER_PLAN) }); }, /landmarks\[0\]\.binding\.planSha256.*another plan/],
  'one check of another floor among bound and manual landmarks': [m => { bind(m.landmarks.slice(0, 2)); bind([m.landmarks[5]], { floorId: 'fixture-metro:B2' }); }, /landmarks\[5\]\.binding\.floorId.*B2.*B1/],
  'one check of another image among manual landmarks': [m => bind([m.landmarks[4]], { planSha256: digest(OTHER_PLAN) }), /landmarks\[4\]\.binding\.planSha256.*another plan/],
  'a binding without its plan': [m => bind([m.landmarks[1]], { planSha256: undefined }), /landmarks\[1\]\.binding\.planSha256 must/],
  'a binding without its floor': [m => bind([m.landmarks[5]], { floorId: undefined }), /landmarks\[5\]\.binding\.floorId must/],
  'a binding of null': [m => Object.assign(m.landmarks[0], { binding: null }), /landmarks\[0\]\.binding must/],
  'a binding with another field': [m => bind([m.landmarks[0]], { file: 'plan.png' }), /landmarks\[0\]\.binding\.file is not/],
  'no word on payment': [m => Reflect.deleteProperty(m.features[2], 'paid'), /features\[2\]\.paid.*null/],
  'a point with two pixels': [m => m.features[0].pixels.push([5, 5]), /features\[0\]/],
  'a polygon with two corners': [m => { m.features[1].pixels[2] = m.features[1].pixels[3] = [300, 200]; }, /features\[1\]/],
  'a repeated feature': [m => { m.features[2].id = 'gate'; }, /repeated.*gate/],
}))('refuses %s and writes nothing', async (_, [edit, reason]) => {
  for (const [name, data] of Object.entries({ 'other.png': OTHER_PLAN, 'plan.jpg': JPEG, 'damaged.png': DAMAGED, 'stripped.png': STRIPPED })) await writeFile(join(temp, name), data);
  const before = await outputs(), manifest = draft();
  edit(manifest);
  await expect(floorRegister(station, await save(manifest))).rejects.toThrow(reason);
  expect(await outputs()).toEqual(before);
});

it('refuses a number that JSON reads as infinite, a changed station.glb and a wrong command line', async () => {
  const before = await outputs(), manifest = draft();
  manifest.landmarks[3].en = [123.25, 7];
  const infinite = await save(JSON.stringify(manifest).replace('123.25', '1e999'));
  const run = await gis(['floor-register', station, infinite]);
  expect(run).toMatchObject({ code: 1, stdout: '' });
  expect(JSON.parse(run.stderr)).toMatchObject({ status: 'FAIL', error: expect.stringMatching(/landmarks\[3\]\.en/) });

  const copy = join(temp, 'changed'), path = await save(draft());
  await cp(station, copy, { recursive: true });
  await writeFile(join(copy, 'station.glb'), Buffer.concat([await readFile(join(copy, 'station.glb')), Buffer.alloc(4)]));
  await expect(floorRegister(copy, path)).rejects.toThrow(/station\.glb does not match/);
  expect((await gis(['floor-register', station])).stderr).toContain('floor-register <station-build-output-dir> <manifest.json>');
  expect(await outputs()).toEqual(before);
}, 60_000);
