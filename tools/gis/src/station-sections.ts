// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors

// Upright sections through the failed crossings (`reach.breaks`) of one private station-build model. glTF metres, Y up.
// They show the model's geometry, UNVERIFIED, and never say that a passage is open, shut, allowed or missing in reality.
//
// From either end the station-ground body walks the straight line in steps of at most STEP, each from the foot it reached.
// stationGround only tells that a step fails. What is there is then measured without it, on the original triangles:
//   obstacle  part of a triangle is inside the body: nearer to its axis than RADIUS, above the floor and below the head
//   steep     the floor under the body is steeper than the body walks
//   step      the floor under the body is higher or lower than the floor it stands on
//   gap       the model has no floor under part of the body, over a measured length and width
//   seam      the same, but narrower than SEAM: more likely two surveyed pieces that do not quite meet
// More than one can hold. Where none does, the reason stays `unresolved`, whatever stands near.
// On a slope the head reaches above BODY. There stationGround is asked again: a face up there is an obstacle if the body takes
// the step on the floors alone, but not with that face added.
// `between` holds the triangles that are inside the body somewhere on the line at every height that a walkable floor
// from one end to the other could have, so they do not depend on the model having that floor.

import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { NodeIO } from '@gltf-transform/core';
import { assertPathWithinStore, ensurePrivateStore, readJson } from './common.js';
import { stationGround, type Part, type Vec } from './station-ground.js';
import { sectionsHtml } from './station-sections-html.js';
import { readStationReport } from './station-shells.js';

const RADIUS = 0.22, BODY = 1.75, CONTACT = 0.01, GRADE = 0.25; // the station-ground body and its limits
const GRADE_EPS = 1e-5; // as in station-ground
const REACH = 2, LANDED = 0.01; // station-reach: the longest break, and how close to the other end's height a sweep must end
const STEP = 0.05; // metres, the longest step on the line
const SEAM = 0.005; // metres; floors that come this close, in plan and in height, are taken for one surface
const LEVEL = 0.35; // metres; a floor further up or down than station-reach's largest break is another level
const UPRIGHT = 100; // a floor face steeper than this has no plan area to stand on
const EPS = 1e-6; // metres, absorbs rounding only
const TOUCH = RADIUS + 2 * EPS;
const MARGIN = 1.2, BELOW = 0.6, ABOVE = 2.6; // metres shown around the line, below its lower and above its higher end
const DETAILS = 400; // longest list of triangles in one section or of one stop; the totals are always complete

type Category = Part['kind'];
/** Triangle n, from 0, of the category's GLB primitive, and the row in features.json of the object that owns its polygon. */
interface Source { category: Category; triangle: number; feature: number | null }
export interface Finding {
  kind: 'obstacle' | 'steep' | 'step' | 'gap' | 'seam' | 'unresolved';
  category?: Category; feature?: number | null; triangles?: number[];
  /** Plan distance from the body's axis to its nearest part, which is at `at`. */
  distance?: number; at?: Vec;
  /** For each triangle, its part in the space of the body. For a gap or seam, one bare part of the footprint. */
  parts?: Vec[][];
  /** Rise over run, or null for an upright face. */
  grade?: number | null;
  /** Height above the floor the body stands on. */
  rise?: number;
  /** Free length in the direction of the line and across it, or null where no floor ends it nearby. */
  along?: number | null; across?: number | null;
}
/** Where one plane cuts the triangles, nearest to the body first: two points, or more for a face that lies in the plane. */
export interface Cut { total: number; lines: (Source & { points: Vec[] })[] }
export interface Stop {
  /** The first centre the body cannot take, at the height of the floor it stands on. */
  centre: Vec;
  support: Source & { grade: number };
  /** The nearest geometry other than floor at the height of the body, touching it or not. */
  clearance: (Source & { distance: number; at: Vec }) | null;
  findings: Finding[];
  /** Triangles left out of the findings of a very crowded place. */
  omitted: number;
}
/** `foot` is the last accepted foot. Without a stop it is at the other end. */
export interface Walk { steps: number; foot: Vec; stopped: Stop | null }
export interface Section {
  a: Vec; b: Vec;
  between: Finding[];
  /** From a and from b. */
  walks: [Walk, Walk];
  longitudinal: Cut;
  /** Planes square to the line: one through what stops each walk and one through what is between, where they differ. */
  transverse: (Cut & { of: ('a' | 'b' | 'between')[]; origin: Vec })[];
}

/** A model triangle in the frame of one line: s along it, y up, t to the right. */
interface Face {
  category: Category; triangle: number; corners: Vec[];
  grade: number;
  height(s: number, t: number): number;
  /** Signed plan distance inward from each side. */
  sides: ((p: Vec) => number)[];
}
interface Hit { kind: Finding['kind']; face?: Face; distance: number; point: Vec; part: Vec[]; facts?: Partial<Finding> }

const sub = (p: Vec, q: Vec): Vec => [p[0] - q[0], p[1] - q[1], p[2] - q[2]];
const mix = (p: Vec, q: Vec, f: number): Vec => [p[0] + f * (q[0] - p[0]), p[1] + f * (q[1] - p[1]), p[2] + f * (q[2] - p[2])];
const mean = (poly: Vec[]) => [0, 1, 2].map(d => poly.reduce((sum, p) => sum + p[d], 0) / poly.length) as Vec;
const micro = (v: number) => Math.round(v * 1e6) / 1e6; // printed to 1 µm, finer than the GLB stores

/** The part of a convex polygon where an affine function of position is not negative. */
function keep(poly: Vec[], value: (p: Vec) => number): Vec[] {
  const out: Vec[] = [];
  poly.forEach((p, i) => {
    const q = poly[(i + 1) % poly.length], a = value(p), b = value(q);
    if (a >= 0) out.push(p);
    if ((a >= 0) !== (b >= 0)) out.push(mix(p, q, a / (a - b)));
  });
  return out;
}
const slab = (poly: Vec[], axis: 0 | 1 | 2, lo: number, hi: number) => keep(keep(poly, p => p[axis] - lo), p => hi - p[axis]);

function faceOf(category: Category, triangle: number, corners: Vec[]): Face {
  const [a, b, c] = corners, [us, uy, ut] = sub(b, a), [vs, vy, vt] = sub(c, a);
  const area = us * vt - ut * vs, gs = (uy * vt - vy * ut) / area, gt = (us * vy - vs * uy) / area;
  return {
    category, triangle, corners,
    grade: area ? Math.hypot(gs, gt) : Infinity,
    height: (s, t) => a[1] + (s - a[0]) * gs + (t - a[2]) * gt,
    sides: corners.map((p, i) => {
      const [ds, , dt] = sub(corners[(i + 1) % 3], p), scale = Math.sign(area) / Math.hypot(ds, dt);
      return ([s, , t]) => (ds * (t - p[2]) - dt * (s - p[0])) * scale;
    }),
  };
}

/** What the faces leave bare of some convex plan regions. */
function outside(regions: Vec[][], faces: Face[]) {
  for (const { sides } of faces) {
    regions = regions.flatMap(region => {
      if (!sides.reduce((poly, side) => keep(poly, p => side(p) + EPS), region).length) return [region];
      const rest: Vec[][] = [];
      for (const side of sides) {
        rest.push(keep(region, p => -side(p) - EPS));
        region = keep(region, p => side(p) + EPS);
      }
      return rest.filter(poly => poly.length);
    });
  }
  return regions;
}

/** The point of a convex polygon nearest in plan to the body's axis, which moves on the line from lo to hi. */
function nearest(poly: Vec[], lo: number, hi: number, height: Face['height']) {
  let best = { distance: Infinity, point: poly[0] };
  let left = false, right = false, s0 = Infinity, s1 = -Infinity, t0 = Infinity, t1 = -Infinity;
  poly.forEach((p, i) => {
    const q = poly[(i + 1) % poly.length], [ds, , dt] = sub(q, p), length2 = ds * ds + dt * dt;
    // On an edge, that point is an end, or it faces an end of the axis' way, or the two cross there.
    for (const f of [0, ((lo - p[0]) * ds - p[2] * dt) / length2, ((hi - p[0]) * ds - p[2] * dt) / length2, p[2] / (p[2] - q[2])]) {
      if (!(f >= 0 && f <= 1)) continue;
      const point = mix(p, q, f), distance = Math.hypot(point[0] - Math.min(hi, Math.max(lo, point[0])), point[2]);
      if (distance < best.distance) best = { distance, point };
    }
    const turn = dt * (p[0] - lo) - ds * p[2];
    if (turn > 0) left = true;
    if (turn < 0) right = true;
    s0 = Math.min(s0, p[0]); s1 = Math.max(s1, p[0]);
    t0 = Math.min(t0, p[2]); t1 = Math.max(t1, p[2]);
  });
  // Under or over a polygon the axis can be far from every edge. The bounds rule out points in line with an upright one.
  const within = left !== right && s0 <= lo && lo <= s1 && t0 <= 0 && t1 >= 0;
  return within && best.distance > EPS ? { distance: 0, point: [lo, height(lo, 0), 0] as Vec } : best;
}

/**
 * Everything under or in the body on the step from an accepted foot to a rejected centre, both on the line.
 * `takes` tells whether station-ground accepts that step where the model has only the given faces.
 */
function examine(faces: Face[], foot: Vec, target: number, takes: (model: Face[]) => boolean) {
  const lo = Math.min(foot[0], target), hi = Math.max(foot[0], target);
  const footprint = (poly: Vec[]) => slab(slab(poly, 0, lo - TOUCH, hi + TOUCH), 2, -TOUCH, TOUCH);
  const flat = () => 0, touches = (poly: Vec[]) => poly.length > 0 && nearest(poly, lo, hi, flat).distance <= TOUCH;
  const floors = faces.filter(({ category, grade }) => category === 'floor' && grade < UPRIGHT);
  const gentle = floors.filter(({ grade }) => grade <= GRADE + GRADE_EPS);

  const off = ({ height }: Face) => Math.abs(height(foot[0], foot[2]) - foot[1]);
  const [support] = gentle.filter(({ sides }) => sides.every(side => side(foot) >= -SEAM)).sort((p, q) => off(p) - off(q));
  const above = ([s, y, t]: Vec) => y - support.height(s, t);
  // The surface the body stands on, followed under the body over edges that meet within SEAM.
  const joined = [support];
  for (const from of joined) {
    for (const to of gentle) {
      if (joined.includes(to)) continue;
      const contact = from.sides.reduce((poly, side) => keep(poly, p => side(p) + SEAM), footprint(to.corners));
      const rises = contact.map(p => p[1] - from.height(p[0], p[2]));
      if (touches(contact) && Math.min(...rises) <= SEAM && Math.max(...rises) >= -SEAM) joined.push(to);
    }
  }
  // That surface may bend. Stay clear of it by its highest and lowest place, so that nothing is claimed too early.
  const bend = joined.flatMap(({ corners }) => footprint(corners).map(above));
  const lowest = CONTACT + Math.max(0, ...bend), highest = BODY + Math.min(0, ...bend);
  // Downhill of the foot a slope is lower, so in station-ground the head reaches further above it, by the steepest floor that the
  // body walks on there. Where floors meet, end or overlap, only station-ground can tell which those are. So a face higher than
  // `highest` counts if it alone stops the step: the body takes it on the floors of this storey, but not with that face added.
  const raised = highest + Math.max(...joined.map(({ grade }) => grade)) * RADIUS;
  const storey = gentle.filter(({ corners }) => footprint(corners).every(p => above(p) <= LEVEL));
  const stops = (face: Face) => takes(storey) && !takes([...storey, face]);
  // An edge just inside RADIUS stopped the body, and the bare floor beyond it must still show.
  const reach = TOUCH + EPS;
  const bare = outside([[[lo - reach, 0, -reach], [lo - reach, 0, reach], [hi + reach, 0, reach], [hi + reach, 0, -reach]]], joined).filter(touches);

  const hits: Hit[] = [], covers: Face[] = [];
  let clearance: Omit<Hit, 'kind'> | null = null;
  for (const face of faces) {
    if (joined.includes(face)) continue;
    const { category, corners, grade, height, sides } = face, floor = category === 'floor';
    const claim = (part: Vec[], distance: number, point: Vec) => {
      const rise = above(point);
      if (!floor || rise > LEVEL) hits.push({ kind: 'obstacle', face, distance, point, part });
      else if (gentle.includes(face)) hits.push({ kind: 'step', face, distance, point, part, facts: { rise } });
      else hits.push({ kind: 'steep', face, distance, point, part, facts: { grade: grade < UPRIGHT ? grade : null } });
    };
    // Floor under a part of the body that its own surface leaves bare.
    const over = floor && grade < UPRIGHT ? bare.map(piece => sides.reduce(keep, piece)).filter(touches) : [];
    const [first] = over.map(poly => ({ poly, ...nearest(poly, lo, hi, height) })).sort((p, q) => p.distance - q.distance);
    if (first) {
      const raise = ([s, , t]: Vec): Vec => [s, height(s, t), t], point = raise(first.point), rise = above(point);
      if (Math.abs(rise) <= LEVEL) {
        covers.push(face);
        // Past a gap the floor often goes on level. That is no reason to stop.
        if (Math.abs(rise) > SEAM || !gentle.includes(face)) claim(first.poly.map(raise), first.distance, point);
        continue;
      }
    }
    const under = (top: number) => keep(keep(corners, p => above(p) - lowest), p => top - above(p));
    const part = !touches(under(highest)) && touches(under(raised)) && stops(face) ? under(raised) : under(highest);
    if (!part.length) continue;
    const { distance, point } = nearest(part, lo, hi, height);
    if (!floor && distance < (clearance?.distance ?? Infinity)) clearance = { face, distance, point, part };
    if (distance <= TOUCH) claim(footprint(part), distance, point);
  }

  /** Free length through a point along one plan axis, up to any floor of this level. */
  function opening(at: Vec, axis: 0 | 2) {
    const side = axis ? 0 : 2;
    let from = -Infinity, to = Infinity;
    for (const { corners } of floors) {
      for (const p of keep(slab(corners, side, at[side] - EPS, at[side] + EPS), q => LEVEL - Math.abs(above(q)))) {
        if (p[axis] <= at[axis]) from = Math.max(from, p[axis]);
        else to = Math.min(to, p[axis]);
      }
    }
    return to - from;
  }
  const empty = outside(bare, covers).filter(touches).map((poly): Hit => {
    const [along, across] = ([0, 2] as const).map(axis => opening(mean(poly), axis));
    const part = poly.map(([s, , t]): Vec => [s, support.height(s, t), t]), { distance, point } = nearest(part, lo, hi, support.height);
    return { kind: Math.min(along, across) < SEAM ? 'seam' : 'gap', distance, point, part, facts: { along, across } };
  }).sort((p, q) => Number(p.kind === 'seam') - Number(q.kind === 'seam') || p.distance - q.distance);
  hits.push(...empty.slice(0, 1)); // the pieces of one opening
  return { support, hits, clearance: clearance as Omit<Hit, 'kind'> | null, centre: [target, support.height(target, 0), 0] as Vec };
}

/** Triangles inside the body on the way, for every height of a floor of at most GRADE from one end to the other. */
function obstructions(faces: Face[], length: number, a: number, b: number): Hit[] {
  const middle = (a + b) / 2, slack = GRADE * length / 2;
  const lowest = Math.max(a, b, middle + slack) + CONTACT, highest = Math.min(a, b, middle - slack) + BODY;
  return faces.flatMap((face): Hit[] => {
    const part = slab(face.corners, 1, lowest, highest);
    if (!part.length) return [];
    const { distance, point } = nearest(part, 0, length, face.height);
    return distance <= TOUCH ? [{ kind: 'obstacle', face, distance, point, part: slab(slab(part, 0, -TOUCH, length + TOUCH), 2, -TOUCH, TOUCH) }] : [];
  });
}

/** One pass over the model: for each box (x, y, z minima, then maxima), the triangles whose own box meets it. */
function gather(parts: Part[], boxes: number[][]) {
  const found = boxes.map((): { part: Part; triangle: number }[] => []);
  for (const part of parts) {
    const { positions: p, indices } = part;
    for (let n = 0; n < indices.length; n += 3) {
      const a = 3 * indices[n], b = 3 * indices[n + 1], c = 3 * indices[n + 2];
      const x0 = Math.min(p[a], p[b], p[c]), x1 = Math.max(p[a], p[b], p[c]);
      const y0 = Math.min(p[a + 1], p[b + 1], p[c + 1]), y1 = Math.max(p[a + 1], p[b + 1], p[c + 1]);
      const z0 = Math.min(p[a + 2], p[b + 2], p[c + 2]), z1 = Math.max(p[a + 2], p[b + 2], p[c + 2]);
      for (let i = 0; i < boxes.length; i++) {
        const box = boxes[i];
        if (x1 < box[0] || x0 > box[3] || z1 < box[2] || z0 > box[5] || y1 < box[1] || y0 > box[4]) continue;
        found[i].push({ part, triangle: n / 3 });
      }
    }
  }
  return found;
}

const ORDER: Finding['kind'][] = ['obstacle', 'steep', 'step', 'gap', 'seam'];

/** Sections through breaks of the model the parts come from. Throws for a line that this model does not break. */
export function crossSections(parts: Part[], breaks: { a: Vec; b: Vec }[], owner: (category: Category, triangle: number) => number | null = () => null): Section[] {
  const ground = stationGround(parts);
  const lines = breaks.map(({ a, b }) => {
    const length = Math.hypot(b[0] - a[0], b[2] - a[2]), us = (b[0] - a[0]) / length, ut = (b[2] - a[2]) / length;
    const local = ([x, y, z]: Vec): Vec => [(x - a[0]) * us + (z - a[2]) * ut, y, (z - a[2]) * us - (x - a[0]) * ut];
    const world = ([s, y, t]: Vec) => [a[0] + s * us - t * ut, y, a[2] + s * ut + t * us].map(micro) as Vec;
    const low = Math.min(a[1], b[1]) - BELOW, high = Math.max(a[1], b[1]) + ABOVE;
    const plan = [-MARGIN, length + MARGIN].flatMap(s => [-MARGIN, MARGIN].map(t => world([s, 0, t])));
    const bound = (pick: typeof Math.min, axis: 0 | 2) => pick(...plan.map(p => p[axis]));
    return { a, b, length, local, world, low, high, box: [bound(Math.min, 0), low, bound(Math.min, 2), bound(Math.max, 0), high, bound(Math.max, 2)] };
  });
  for (const { a, b, length } of lines) {
    const stands = [a, b].every(p => Math.abs((ground.stand(p)?.[1] ?? Infinity) - p[1]) <= LANDED / 10);
    const crosses = [[a, b], [b, a]].every(([p, q]) => Math.abs((ground.move(p, q[0] - p[0], q[2] - p[2])?.[1] ?? Infinity) - q[1]) <= LANDED);
    if (!(length > 0 && length <= REACH + EPS) || !stands || crosses) {
      throw new Error(`The break from ${a.join(', ')} to ${b.join(', ')} does not reproduce on this model`);
    }
  }
  const found = gather(parts, lines.map(({ box }) => box));
  /** The body in a model of these triangles alone, exactly as the parts hold them. */
  const only = (model: Face[]) => stationGround(model.map(({ category, triangle }): Part => {
    const { positions, indices } = parts.find(({ kind }) => kind === category)!;
    return { kind: category, positions, indices: indices.slice(3 * triangle, 3 * triangle + 3) };
  }));

  return lines.map(({ a, b, length, local, world, low, high }, n) => {
    const faces = found[n].map(({ part: { kind, positions: p, indices }, triangle }) => faceOf(kind, triangle,
      [0, 1, 2].map(k => { const v = 3 * indices[3 * triangle + k]; return local([p[v], p[v + 1], p[v + 2]]); })));
    const source = ({ category, triangle }: Face): Source => ({ category, triangle, feature: owner(category, triangle) });

    /** One finding per kind and source object. */
    function report(hits: Hit[]) {
      const listed = hits.sort((p, q) => ORDER.indexOf(p.kind) - ORDER.indexOf(q.kind) || p.distance - q.distance).slice(0, DETAILS);
      const groups = new Map<string, Hit[]>();
      for (const hit of listed) {
        const key = hit.kind + (hit.face ? ' ' + hit.face.category + ' ' + source(hit.face).feature : '');
        groups.set(key, [...groups.get(key) ?? [], hit]);
      }
      return [...groups.values()].map((group): Finding => {
        const [{ kind, face, distance, point, facts }] = group;
        const sorted = group.sort((p, q) => (p.face?.triangle ?? 0) - (q.face?.triangle ?? 0));
        return {
          kind, ...(face && { category: face.category, feature: source(face).feature, triangles: sorted.map(hit => hit.face!.triangle) }),
          distance: micro(distance), at: world(point),
          ...Object.fromEntries(Object.entries(facts ?? {}).map(([key, value]) => [key, typeof value === 'number' && Number.isFinite(value) ? micro(value) : null])),
          parts: sorted.map(({ part }) => part.map(world)),
        };
      });
    }

    const planes: { s: number; y: number; of: ('a' | 'b' | 'between')[] }[] = [];
    function plane(of: 'a' | 'b' | 'between', s: number, y: number) {
      const same = planes.find(other => Math.abs(other.s - s) <= SEAM);
      if (same) same.of.push(of);
      else planes.push({ s, y, of: [of] });
    }
    function walk(from: Vec, to: Vec, of: 'a' | 'b'): Walk {
      const total = Math.ceil(length / STEP);
      let foot = ground.stand(from)!;
      for (let steps = 0; steps < total; steps++) {
        const dx = (to[0] - foot[0]) / (total - steps), dz = (to[2] - foot[2]) / (total - steps);
        const next = ground.move(foot, dx, dz);
        if (next) { foot = next; continue; }
        const target = local([foot[0] + dx, 0, foot[2] + dz])[0];
        const takes = (model: Face[]) => only(model).move(foot, dx, dz) !== null;
        const { support, hits, clearance, centre } = examine(faces, local(foot), target, takes), findings = report(hits);
        plane(of, hits.length ? mean(hits[0].part)[0] : target, centre[1]);
        return { steps, foot: foot.map(micro) as Vec, stopped: {
          centre: world(centre), support: { ...source(support), grade: micro(support.grade) },
          clearance: clearance && { ...source(clearance.face!), distance: micro(clearance.distance), at: world(clearance.point) },
          findings: findings.length ? findings : [{ kind: 'unresolved' }], omitted: Math.max(0, hits.length - DETAILS),
        } };
      }
      return { steps: total, foot: foot.map(micro) as Vec, stopped: null };
    }
    const walks: [Walk, Walk] = [walk(a, b, 'a'), walk(b, a, 'b')];
    const obstructing = obstructions(faces, length, a[1], b[1]), between = report(obstructing);
    if (obstructing.length) plane('between', mean(obstructing[0].part)[0], (a[1] + b[1]) / 2);

    /** Where a plane at one s or t cuts the triangles in the window. A face within SEAM of the plane is shown whole. */
    function cut(axis: 0 | 2, at: number, middle: Vec): Cut {
      const all = faces.flatMap(face => {
        const poly = slab(slab(slab(face.corners, 0, -MARGIN, length + MARGIN), 2, -MARGIN, MARGIN), 1, low, high);
        const points = poly.every(p => Math.abs(p[axis] - at) <= SEAM) ? poly : poly.flatMap((p, i) => {
          const q = poly[(i + 1) % poly.length], d = p[axis] - at, e = q[axis] - at;
          return (d >= 0) !== (e >= 0) ? [mix(p, q, d / (d - e))] : [];
        });
        return points.length ? [{ face, points, distance: Math.hypot(...sub(mean(points), middle)) }] : [];
      }).sort((p, q) => p.distance - q.distance);
      return { total: all.length, lines: all.slice(0, DETAILS).map(({ face, points }) => ({ ...source(face), points: points.map(world) })) };
    }
    return {
      a, b, between, walks,
      longitudinal: cut(2, 0, [length / 2, (a[1] + b[1] + BODY) / 2, 0]),
      transverse: planes.sort((p, q) => p.s - q.s).map(({ s, y, of }) => ({ of, origin: world([s, y, 0]), ...cut(0, s, [s, y + BODY / 2, 0]) })),
    };
  });
}

const PROVENANCE = ['source', 'member', 'sourceSha256', 'license', 'credit', 'navigation_use', 'geometry_status', 'frame'] as const;
type Provenance = Record<Exclude<(typeof PROVENANCE)[number], 'frame'>, string> & Pick<Awaited<ReturnType<typeof readStationReport>>, 'frame'>;
interface Report extends Provenance {
  id: string; title: string; stats: Record<string, number>; model: { file: string; bytes: number; sha256: string };
  walk: { analysis: { reach: { breaks: { a: Vec; b: Vec }[]; totals: { breaks: number } } } };
}
interface Index extends Provenance {
  schema: string; id: string; model: Report['model'];
  spans: { category: Category; first: number; count: number; feature: number | null }[];
  features: { type: string; id: string | null; parent: number | null }[];
}

/** The model of a station-build package with its report and index, once all three are shown to belong together. */
async function readPackage(dir: string) {
  const report = await readStationReport(dir) as unknown as Report;
  const glb = await readFile(join(dir, 'station.glb'));
  if (report.model.file !== 'station.glb' || report.model.bytes !== glb.byteLength) throw new Error('The report does not describe this station.glb');
  const root = (await new NodeIO().readBinary(glb)).getRoot();
  const same = (other: object) => PROVENANCE.every(key => isDeepStrictEqual((other as Provenance)[key], report[key]));
  if (report.navigation_use !== 'NOT_FOR_ROUTING' || !same(root.getExtras())) throw new Error('station.glb carries another source or frame than its report');
  // The same arrays in the same order as station-build indexed, so stationGround answers as it did there.
  const parts = root.listNodes().map((node): Part => {
    const [primitive] = node.getMesh()!.listPrimitives();
    return { kind: node.getName() as Category, positions: primitive.getAttribute('POSITION')!.getArray() as Float32Array, indices: primitive.getIndices()!.getArray() as Uint32Array };
  });

  const index = await readJson<Index>(join(dir, 'features.json')), { spans, features } = index;
  const check = (ok: boolean, problem: string) => { if (!ok) throw new Error('features.json does not index this station.glb: ' + problem); };
  check(index.schema === 'gteki.station-features/1' && index.id === report.id, 'another station');
  check(isDeepStrictEqual(index.model, report.model) && same(index), 'another model, source or frame');
  const row = (value: number | null, end: number) => value === null || (Number.isInteger(value) && value >= 0 && value < end);
  check(features.every(({ parent }, n) => row(parent, n)) && spans.every(({ feature }) => row(feature, features.length)), 'an object is missing');
  // Every triangle in exactly one range.
  const owners = new Map(parts.map(({ kind, indices }) => {
    const own = new Int32Array(indices.length / 3);
    let end = 0;
    for (const { first, count, feature } of spans.filter(({ category }) => category === kind)) {
      check(first === end && Number.isInteger(count) && count > 0, 'broken ranges');
      own.fill(feature ?? -1, first, end += count);
    }
    check(end === own.length && end === report.stats[kind], 'triangle counts differ');
    return [kind, own];
  }));
  check(spans.every(({ category }) => owners.has(category)), 'an unknown category');
  return { report, parts, features, owners };
}

export type SectionsDocument = Awaited<ReturnType<typeof inspect>>;
async function inspect(stationDir: string, indexes: number[]) {
  const { report, parts, features, owners } = await readPackage(stationDir);
  const { breaks, totals } = report.walk.analysis.reach;
  const selected = indexes.length ? [...new Set(indexes)] : breaks.map((_, n) => n);
  for (const n of selected) if (!breaks[n]) throw new Error(`No break ${n}: this report keeps ${breaks.length}, counted from 0`);
  // The objects that own the triangles listed, and those around them. Their names stay in features.json.
  const rows = new Set<number>();
  const owner = (category: Category, triangle: number) => {
    const feature = owners.get(category)![triangle];
    for (let row: number | null = feature; row !== null && row >= 0 && !rows.has(row); row = features[row].parent) rows.add(row);
    return feature < 0 ? null : feature;
  };
  const sections = crossSections(parts, selected.map(n => breaks[n]), owner).map((section, n) => ({ break: selected[n], ...section }));
  return {
    schema: 'gteki.station-sections/1', id: report.id, title: report.title,
    ...Object.fromEntries(PROVENANCE.map(key => [key, report[key]])) as unknown as Provenance,
    verification: 'UNVERIFIED', model: report.model,
    body: { radius: RADIUS, height: BODY, contact: CONTACT, grade: GRADE, step: STEP, seam: SEAM },
    limits: [
      'triangles are positions, from 0, in the GLB primitive of their category in exactly this model. They are not source identifiers.',
      'feature is the row in features.json of the object that owns the polygon. id is the gml:id of that object, not of the polygon, which the index does not record.',
      'A triangle that several source objects share is listed under the first of them only.',
      'The model does not record whether a door opens, is locked or staffed, its opening hours, or who may pass.',
      'gap means that the model has no face classified as floor there. References, unclassified faces and unsurveyed places are not converted, so reality may have a floor.',
    ],
    breaks: { inspected: sections.length, retained: breaks.length, total: totals.breaks },
    objects: [...rows].sort((p, q) => p - q).map(feature => ({ feature, type: features[feature].type, id: features[feature].id, parent: features[feature].parent })),
    sections,
  };
}

/** Write sections.json and index.html to a new private directory. The station package is only read. */
export async function stationSections(stationDir: string, indexes: number[] = []) {
  const document = await inspect(stationDir, indexes);
  const store = ensurePrivateStore();
  const parent = join(store, 'out', 'station-sections');
  await mkdir(parent, { recursive: true });
  await assertPathWithinStore(store, parent);
  const dir = await mkdtemp(join(parent, '.building-'));
  try {
    await writeFile(join(dir, 'sections.json'), JSON.stringify(document) + '\n');
    await writeFile(join(dir, 'index.html'), sectionsHtml(document));
    const output = join(parent, document.id + '-' + dir.slice(-6));
    await rename(dir, output);
    /** Walks, two per break, that report each kind of finding or pass in small steps. */
    const findings: Record<string, number> = {};
    for (const { stopped } of document.sections.flatMap(({ walks }) => walks)) {
      for (const kind of new Set(stopped ? stopped.findings.map(finding => finding.kind) : ['passes'])) findings[kind] = (findings[kind] ?? 0) + 1;
    }
    return { output, id: document.id, breaks: document.breaks, findings, between: document.sections.filter(({ between }) => between.length).length };
  } catch (error) {
    await rm(dir, { recursive: true, force: true });
    throw error;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [stationDir, ...indexes] = process.argv.slice(2);
  try {
    if (!stationDir || !indexes.every(index => /^\d+$/.test(index))) throw new Error('station-sections.ts <station-build-output-dir> [break-index...]');
    console.log(JSON.stringify(await stationSections(stationDir, indexes.map(Number)), null, 2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}
