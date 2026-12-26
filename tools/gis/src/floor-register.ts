// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors

// Fits the plan image of one floor to the frame of one station-build model, from landmarks that a person matched by hand.
// Pixel y runs down and north runs up, so the fit has exactly one flip. Besides that it only turns, scales evenly and moves
// the plan: it cannot stretch, shear or mirror it. No landmark is guessed, matched, snapped or dropped.
//
// `accepted` is about numbers only: the declared landmarks agree. The result has no height, is no route and places no store.

import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { crc32 } from 'node:zlib';
import { assertPathWithinStore, ensurePrivateStore, writeJson } from './common.js';
import { readStationReport } from './station-shells.js';

const LIMIT = 1; // metres, the largest residual of an accepted landmark
const SHARE = 0.1; // of the RMS distance of the fit landmarks from their centre: a lower limit where they are within 10 m of it
const ROUNDING = 1e-6; // metres or pixels, absorbs rounding only
const SAME_PIXEL = 1, SAME_PLACE = 0.01; // pixels and metres; two landmarks closer than this are one
const LINE = 0.02; // spread across the fit landmarks over the spread along them; below it they are as good as on one line
const REACH = 10_000; // metres from the station origin; a landmark farther away is in another frame, such as a projected CRS

type Point = [number, number];
interface Rights { source: string; license: string; credit: string; usage: 'geometry' }
/** The floor and the plan image that a landmark was confirmed on. The review page writes it; a landmark written by hand has none. */
interface Binding { floorId: string; planSha256: string }
interface Landmark { id: string; pixel: Point; en: Point; role: 'fit' | 'check'; binding?: Binding }
interface Feature { id: string; kind: 'point' | 'polygon'; pixels: Point[]; paid: boolean | null; restriction: string | null }
interface Manifest {
  stationId: string; stationSha256: string; floorId: string;
  plan: Rights & { file: string; sha256: string; width: number; height: number };
  references: Rights; landmarks: Landmark[]; features: Feature[];
}

/** What a field must be, in words and as a test. */
type Rule = [expected: string, holds: (value: unknown) => boolean];
const isPoint = (value: unknown): value is Point => Array.isArray(value) && value.length === 2 && value.every(Number.isFinite);
const TEXT: Rule = ['text that is not blank', value => typeof value === 'string' && value.trim() !== ''];
const SHA256: Rule = ['a SHA-256 of 64 lowercase hex digits', value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value)];
const PIXELS: Rule = ['a whole number of pixels', value => Number.isInteger(value) && (value as number) > 0];
const LIST: Rule = ['a list', Array.isArray];
const OBJECT: Rule = ['an object', value => typeof value === 'object' && value !== null];
const oneOf = (...values: unknown[]): Rule => [values.map(value => JSON.stringify(value)).join(' or '), value => values.includes(value)];
const RIGHTS = { source: TEXT, license: TEXT, credit: TEXT, usage: ['"geometry". No other use, such as facts-only, lets you take positions from it', value => value === 'geometry'] as Rule };
const MANIFEST = {
  stationId: TEXT, stationSha256: SHA256,
  floorId: ['the operator and its floor, such as "example-metro:B1"', value => typeof value === 'string' && /[\p{L}\p{N}][^\p{L}\p{N}]+[\p{L}\p{N}]/u.test(value)] as Rule,
  plan: OBJECT, references: OBJECT, landmarks: LIST, features: LIST,
};
const PLAN = { file: TEXT, sha256: SHA256, width: PIXELS, height: PIXELS, ...RIGHTS };
const LANDMARK = {
  id: TEXT, pixel: ['[x, y] in pixels', isPoint] as Rule, role: oneOf('fit', 'check'),
  // Within this reach every sum below stays finite too.
  en: [`[east, north] in metres, within ${REACH} m of the station origin`, value => isPoint(value) && Math.hypot(...value) <= REACH] as Rule,
  binding: ['an object with floorId and planSha256, or left out', value => value === undefined || OBJECT[1](value)] as Rule,
};
const BINDING = { floorId: TEXT, planSha256: SHA256 };
const FEATURE = {
  id: TEXT, kind: oneOf('point', 'polygon'), pixels: ['a list of [x, y] in pixels', value => Array.isArray(value) && value.every(isPoint)] as Rule,
  paid: oneOf(true, false, null), restriction: ['text or null', value => value === null || typeof value === 'string'] as Rule,
};

/** Exactly these fields. Any other could be a floor, a unit or a spelling that would go unnoticed. */
function requireFields(value: unknown, rules: Record<string, Rule>, path = ''): void {
  if (!OBJECT[1](value)) throw new Error(`${path || 'The manifest'} must be an object`);
  const fields = value as Record<string, unknown>, at = path && path + '.';
  for (const key of Object.keys(fields)) if (!Object.hasOwn(rules, key)) throw new Error(`${at}${key} is not a field of a floor manifest`);
  for (const [key, [expected, holds]] of Object.entries(rules)) if (!holds(fields[key])) throw new Error(`${at}${key} must be ${expected}`);
}

const gap = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const digest = (data: Buffer) => createHash('sha256').update(data).digest('hex');

function readManifest(text: string): Manifest {
  const manifest = JSON.parse(text) as Manifest;
  requireFields(manifest, MANIFEST);
  const { plan, references, landmarks, features } = manifest;
  requireFields(plan, PLAN, 'plan');
  requireFields(references, RIGHTS, 'references');
  landmarks.forEach((landmark, i) => {
    requireFields(landmark, LANDMARK, `landmarks[${i}]`);
    const { binding } = landmark, at = `landmarks[${i}].binding`;
    if (!binding) return;
    requireFields(binding, BINDING, at);
    // Plans of two floors can have one size, and landmarks pasted from the other floor still agree with each other.
    if (binding.floorId !== manifest.floorId) throw new Error(`${at}.floorId is ${binding.floorId}, but this manifest is for ${manifest.floorId}. Confirm the landmark on this floor`);
    if (binding.planSha256 !== plan.sha256) throw new Error(`${at}.planSha256 is that of another plan image. Confirm the landmark on the plan of this manifest`);
  });
  features.forEach((feature, i) => requireFields(feature, FEATURE, `features[${i}]`));

  const inside = ([x, y]: Point, where: string) => {
    if (x < 0 || y < 0 || x >= plan.width || y >= plan.height) throw new Error(`${where} [${x}, ${y}] is outside the plan of ${plan.width} x ${plan.height} pixels`);
  };
  landmarks.forEach(({ pixel }, i) => inside(pixel, `landmarks[${i}].pixel`));
  features.forEach(({ id, kind, pixels }, i) => {
    pixels.forEach((pixel, n) => inside(pixel, `features[${i}].pixels[${n}]`));
    if (kind === 'point' ? pixels.length !== 1 : new Set(pixels.map(String)).size < 3) throw new Error(`features[${i}] must have one pixel for a point, or three or more different corners for a polygon`);
    if (features.findIndex(other => other.id === id) < i) throw new Error('Feature id is repeated: ' + id);
  });
  landmarks.forEach((one, i) => {
    for (const other of landmarks.slice(0, i)) {
      if (one.id === other.id) throw new Error('Landmark id is repeated: ' + one.id);
      if (gap(one.pixel, other.pixel) < SAME_PIXEL || gap(one.en, other.en) < SAME_PLACE) {
        throw new Error(`Landmarks ${other.id} and ${one.id} are at one place. Every landmark, and above all a check, needs its own`);
      }
    }
  });
  const count = (role: Landmark['role']) => landmarks.filter(landmark => landmark.role === role).length;
  if (count('fit') < 3 || !count('check')) throw new Error('A floor needs at least three fit landmarks and one check that the fit does not use');
  return manifest;
}

/** Width and height in the IHDR chunk, which must come first and match its checksum. */
function pngSize(image: Buffer): Point {
  const start = Buffer.from('\x89PNG\r\n\x1a\n\0\0\0\rIHDR', 'latin1');
  if (image.length < 33 || !image.subarray(0, 16).equals(start) || crc32(image.subarray(12, 29)) !== image.readUInt32BE(29)) {
    throw new Error('plan.file is not a PNG image with an intact header');
  }
  return [image.readUInt32BE(16), image.readUInt32BE(20)];
}

type Pair = Pick<Landmark, 'pixel' | 'en'>;
interface Transform { a: number; b: number; tx: number; ty: number }
export const place = ({ a, b, tx, ty }: Transform, [x, y]: Point): Point => [a * x + b * y + tx, b * x - a * y + ty];
const centre = (points: Point[]): Point => [0, 1].map(axis => points.reduce((sum, point) => sum + point[axis], 0) / points.length) as Point;

/** Least squares over all of these pairs, each with the same weight. */
function similarity(pairs: Pair[]): Transform {
  const [x0, y0] = centre(pairs.map(({ pixel }) => pixel)), [e0, n0] = centre(pairs.map(({ en }) => en));
  let a = 0, b = 0, square = 0;
  for (const { pixel, en } of pairs) {
    const x = pixel[0] - x0, y = pixel[1] - y0, e = en[0] - e0, n = en[1] - n0;
    a += x * e - y * n;
    b += x * n + y * e;
    square += x * x + y * y;
  }
  a /= square;
  b /= square;
  return { a, b, tx: e0 - a * x0 - b * y0, ty: n0 - b * x0 + a * y0 };
}

/** RMS distance of the points from their centre, and their spread across their longest direction over the spread along it. */
function spread(points: Point[]) {
  const [u0, v0] = centre(points);
  let uu = 0, vv = 0, uv = 0;
  for (const [u, v] of points) {
    uu += (u - u0) ** 2;
    vv += (v - v0) ** 2;
    uv += (u - u0) * (v - v0);
  }
  const mean = (uu + vv) / 2, lean = Math.hypot((uu - vv) / 2, uv);
  return { radius: Math.sqrt((uu + vv) / points.length), thinness: Math.sqrt(Math.max(0, mean - lean) / (mean + lean)) };
}

const measure = (errors: number[]) => ({ rmsM: Math.sqrt(errors.reduce((sum, error) => sum + error * error, 0) / errors.length), maxM: Math.max(...errors) });

/** Whether a pixel is on or within the convex hull of these points. */
export function hullOf(points: Point[]) {
  /** Distance of c to the left of the line from a to b. */
  const left = (a: Point, b: Point, c: Point) => ((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / gap(a, b);
  // A side of the hull has none of the points on its right.
  const sides = points.flatMap(a => points.filter(b => b !== a && points.every(c => left(a, b, c) >= -ROUNDING)).map(b => [a, b]));
  return (pixel: Point) => sides.every(([a, b]) => left(a, b, pixel) >= -ROUNDING);
}

/** The numbers of a registration. A rejected one keeps them for diagnosis, but has no features. */
function fitFloor({ landmarks, features }: Manifest) {
  const fits = landmarks.filter(({ role }) => role === 'fit');
  for (const key of ['pixel', 'en'] as const) {
    if (spread(fits.map(fit => fit[key])).thinness < LINE) throw new Error(`The fit landmarks are on one line, or nearly, in ${key}. Add one well beside it`);
  }
  const transform = similarity(fits);
  const residuals = landmarks.map(({ id, role, pixel, en }) => {
    const predicted = place(transform, pixel);
    return { id, role, pixel, en, predicted, errorM: gap(predicted, en) };
  });
  // One metre says nothing about landmarks that are hardly farther apart themselves.
  const toleranceM = Math.min(LIMIT, SHARE * spread(fits.map(({ en }) => en)).radius);
  const short = (metres: number) => Number(metres.toPrecision(3)) + ' m';
  const reasons: string[] = [];
  const judge = (role: Landmark['role']) => {
    const rows = residuals.filter(row => row.role === role), result = measure(rows.map(({ errorM }) => errorM));
    if (result.maxM > toleranceM + ROUNDING) {
      const worst = rows.find(({ errorM }) => errorM === result.maxM)!;
      reasons.push(`${role} landmark ${worst.id} is off by ${short(worst.errorM)}. The limit is ${short(toleranceM)}`);
    }
    return result;
  };
  const fit = judge('fit'), held = judge('check');
  // The same fit without the flip. Landmarks on a narrow strip can stay within the limit although the plan is mirrored.
  const mirrored = fits.map(({ pixel: [x, y], en }): Pair => ({ pixel: [x, -y], en })), mirror = similarity(mirrored);
  if (fit.rmsM * 2 > measure(mirrored.map(({ pixel, en }) => gap(place(mirror, pixel), en))).rmsM) {
    reasons.push('The fit landmarks do not tell the plan from its mirror image. Check that en is [east, north] and that pixel y runs down');
  }
  const within = hullOf(fits.map(({ pixel }) => pixel));
  return {
    status: reasons.length ? 'rejected' as const : 'accepted' as const, reasons,
    transform, scaleMPerPx: Math.hypot(transform.a, transform.b), rotationDeg: Math.atan2(transform.b, transform.a) * 180 / Math.PI,
    toleranceM, residuals, fit, check: held,
    ...(!reasons.length && {
      features: features.map(feature => ({
        ...feature, extrapolated: !feature.pixels.every(within), coordinates: feature.pixels.map(pixel => place(transform, pixel)),
      })),
    }),
  };
}

/** Validate the source files and recompute the fit, including its independent checks. */
export async function readRegistration(stationDir: string, manifestPath: string) {
  const report = await readStationReport(stationDir);
  const text = await readFile(manifestPath), manifest = readManifest(text.toString());
  if (manifest.stationId !== report.id) throw new Error(`stationId is ${manifest.stationId}, but this station-build output is ${report.id}`);
  if (manifest.stationSha256 !== report.model.sha256) throw new Error('stationSha256 does not match station.glb, which has ' + report.model.sha256);
  const { file, ...plan } = manifest.plan, image = await readFile(resolve(dirname(manifestPath), file));
  if (digest(image) !== plan.sha256) throw new Error('The plan image does not match its SHA-256. The file has ' + digest(image));
  const [width, height] = pngSize(image);
  if (width !== plan.width || height !== plan.height) throw new Error(`The plan image is ${width} x ${height} pixels, not ${plan.width} x ${plan.height}. It is never rescaled`);

  const { source, member, sourceSha256, license, credit, frame } = report;
  return {
    schema: 'gteki.floor-registration/1',
    stationId: report.id, stationSha256: report.model.sha256, floorId: manifest.floorId, frame,
    stationSource: { source, member, sourceSha256, license, credit },
    manifestSha256: digest(text), plan, references: manifest.references,
    geometry_status: 'UNVERIFIED', navigation_use: 'NOT_FOR_ROUTING', routable: false,
    ...fitFloor(manifest),
    limits: [
      'accepted means only that the declared landmarks agree within toleranceM. The plan, the floor, the landmarks and the rights are not verified.',
      'Whoever wrote the manifest declares that a check is independent. A synthetic check, or one derived from the plan or the fit, is no evidence of accuracy in the field.',
      'An extrapolated feature reaches outside the convex hull of the fit landmarks, where nothing limits its error.',
      'coordinates are [east, north] in metres in frame. They have no height and give no route, entrance or store position.',
    ],
  };
}

/** Write registration.json to a new private directory. The station package and the plan are only read. */
export async function floorRegister(stationDir: string, manifestPath: string) {
  const registration = await readRegistration(stationDir, manifestPath);
  const store = ensurePrivateStore();
  const parent = join(store, 'out', 'floor-register');
  await mkdir(parent, { recursive: true });
  await assertPathWithinStore(store, parent);
  const output = await mkdtemp(join(parent, registration.stationId + '-'));
  await writeJson(join(output, 'registration.json'), registration);
  const { stationId, floorId, status, reasons, toleranceM, fit, check: held, features = [] } = registration;
  return {
    output, stationId, floorId, status, reasons, toleranceM, fit, check: held,
    mapped: features.length, extrapolated: features.filter(({ extrapolated }) => extrapolated).length,
  };
}
