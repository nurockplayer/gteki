// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors

// Walks from the spawn of a finished station build through every stair link that its report calls reachable, and back
// again. Offline, and it only reads the output directory.
//
// The way comes from the graph behind the report: the reachability analysis runs again on the model and the links in the
// report, and must give the reported result exactly. The walk itself trusts none of it. It takes small steps on the
// ground, each from where the last one ended, and crosses stairs with the code of the offline viewer. So it catches what
// the longer sweeps of the analysis pass and a visitor cannot follow.
//
// `verified` means that the unverified model lets a body through. It is not a route, and grants no passage.

import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { NodeIO } from '@gltf-transform/core';
import { readJson } from './common.js';
import type { buildStation } from './station-build.js';
import { advanceCrossing, nearbyLink, startCrossing, type Crossing } from './station-crossing.js';
import { stationGround, type Part, type Vec } from './station-ground.js';
import type { Link } from './station-links.js';
import { stationReach, type Graph } from './station-reach.js';

const STEP = 0.05; // metres, the longest step
const ROUNDING = 1e-6; // metres
const LANDED = 0.001; // metres; the body must end this close to each sample on its way, height included

type Report = Awaited<ReturnType<typeof buildStation>>;
/** The last place the body stood, and the point it could not reach. `from` and `to` are samples of the graph. */
type Failure = { reason: string; trip: 'out' | 'back'; from: number; to: number; at: Vec; toward: Vec };
/** Both trips together, or what came before the failure. */
type Walk = { steps: number; stairSteps: number; floorMetres: number; failure?: Failure };
/** `up`: the way out climbs the stair. `samples`: how many the way out visits, the spawn and both landings included. */
type Route = { flight: number; status: 'verified' | 'failed' | 'unreachable' | 'skipped'; up?: boolean; samples?: number } & Partial<Walk>;

const gap = (a: Vec, b: Vec) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** The source notes in a station.glb, and its geometry as station-mesh handed it to the analysis. */
export async function readModel(glb: Uint8Array) {
  const root = (await new NodeIO().readBinary(glb)).getRoot();
  const parts = root.listMeshes().map((mesh) => {
    const [primitive] = mesh.listPrimitives();
    return {
      kind: mesh.getName(), positions: primitive.getAttribute('POSITION')!.getArray(), indices: primitive.getIndices()!.getArray(),
    } as Part;
  });
  return { provenance: root.getExtras(), parts };
}

/**
 * A station-build output directory and the graph behind its report. Throws when its report and model do not belong
 * together or to this code.
 */
export async function loadStation(dir: string) {
  const report = await readJson<Report>(join(dir, 'report.json')), glb = await readFile(join(dir, 'station.glb'));
  if (report.schema !== 'gteki.station-build/1' || !report.walk?.analysis?.reach) {
    throw new Error('report.json is not from a station build with a walk analysis');
  }
  const modelSha256 = createHash('sha256').update(glb).digest('hex');
  if (modelSha256 !== report.model.sha256) throw new Error('station.glb does not have the SHA-256 in report.json');

  const { entry, analysis: { links, reach } } = report.walk, spawn = entry?.spawn ?? null;
  const { provenance, parts } = await readModel(glb), ground = stationGround(parts);
  let graph!: Graph;
  // The report has one receipt per repair batch that ran, so as many batches search exactly as far again.
  const again = stationReach(parts, ground, spawn, links, reach.repairBatches?.length, undefined, (found) => { graph = found; });
  const { feet, start } = graph;
  const reproduced = JSON.parse(JSON.stringify({ reach: again, spawn: start === null ? null : feet[start] }));
  if (!isDeepStrictEqual(reproduced, { reach, spawn })) {
    throw new Error('This code does not reproduce the analysis in report.json: build the station again');
  }
  return { report, provenance, modelSha256, ground, again, graph };
}

/** Replay one station-build output directory. */
export async function replayStation(dir: string) {
  const { report, modelSha256, ground, again, graph } = await loadStation(dir);
  const { flights, links, rejected, reach } = report.walk.analysis, { feet, adjacent, start, ends, bends } = graph;

  // Breadth first: reading the map also visits the samples added on the way. Each sample leads to the one before it.
  const before = new Map<number, number | null>(start === null ? [] : [[start, null]]);
  for (const [id] of before) for (const next of adjacent[id]) if (!before.has(next)) before.set(next, id);
  /** The samples on a shortest way from the spawn, or null when there is none. */
  function way(end: number | null) {
    if (end === null || !before.has(end)) return null;
    const ids: number[] = [];
    for (let id: number | null = end; id !== null; id = before.get(id) ?? null) ids.push(id);
    return ids.reverse();
  }

  const stairs = new Map<string, { link: Link; up: boolean }>();
  ends.forEach(([low, high], n) => stairs
    .set(`${low}:${high}`, { link: links[n], up: true }).set(`${high}:${low}`, { link: links[n], up: false }));

  /** Walk the samples out and back, up to the first step that fails. */
  function walk(path: number[]): Walk {
    let foot = feet[path[0]], steps = 0, stairSteps = 0, floorMetres = 0;
    const done = () => ({ steps, stairSteps, floorMetres: Math.round(floorMetres * 100) / 100 });
    for (const trip of ['out', 'back'] as const) {
      const ids = trip === 'out' ? path : [...path].reverse();
      for (let n = 1; n < ids.length; n++) {
        const from = ids[n - 1], to = ids[n], stair = stairs.get(`${from}:${to}`);
        const failed = (reason: string, toward: Vec) => ({ ...done(), failure: { reason, trip, from, to, at: foot, toward } });
        if (stair) {
          const offered = nearbyLink(ground, links, foot);
          if (offered?.link !== stair.link || offered.up !== stair.up) return failed('stair not offered', feet[to]);
          let crossing: Crossing | null = startCrossing(flights, offered.link, offered.up), blocked = false;
          while (crossing) {
            const last = foot, [toward] = crossing.path;
            ({ foot, crossing, blocked } = advanceCrossing(ground, foot, crossing, STEP));
            if (blocked) return failed('blocked', toward);
            if (gap(last, foot) > STEP + ROUNDING) return failed('jumped', toward);
            stairSteps++;
          }
        } else {
          for (const point of bends.get(`${from}:${to}`)?.slice(1) ?? [feet[to]]) {
            const metres = Math.hypot(point[0] - foot[0], point[2] - foot[2]);
            for (let left = Math.max(1, Math.ceil(metres / STEP)); left > 0; left--) {
              const next = ground.move(foot, (point[0] - foot[0]) / left, (point[2] - foot[2]) / left);
              if (!next) return failed('blocked', point);
              foot = next;
              steps++;
            }
            floorMetres += metres;
          }
        }
        if (gap(foot, feet[to]) > LANDED) return failed('missed the sample', feet[to]);
      }
    }
    return done();
  }

  const routes = links.map(({ flight }, n): Route => {
    const [low, high] = ends[n], below = way(low), above = way(high);
    if (!!(below && above) !== reach.links[n].reachable) throw new Error(`The graph contradicts the report on flight ${flight}`);
    if (!below || !above) return { flight, status: start === null ? 'skipped' : 'unreachable' };
    const up = below.length <= above.length, path = up ? [...below, high!] : [...above, low!], walked = walk(path);
    return { flight, status: walked.failure ? 'failed' : 'verified', up, samples: path.length, ...walked };
  });
  const count = (status: Route['status']) => routes.filter((route) => route.status === status).length;
  return {
    schema: 'gteki.station-replay/1', id: report.id,
    navigation_use: 'NOT_FOR_ROUTING', geometry_status: report.geometry_status, frame: report.frame,
    modelSha256, sourceSha256: report.sourceSha256, repairBatches: again.repairBatches?.length ?? 1,
    samples: again.samples, reachable: again.reachable,
    /** Links by status. `skipped` ones had no spawn to walk from. */
    totals: {
      links: links.length, verified: count('verified'), failed: count('failed'),
      unreachable: count('unreachable'), skipped: count('skipped'),
    },
    /** Flights for which station-build found no link, so there was nothing to walk. */
    rejected: rejected.length,
    routes,
  };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [dir, ...rest] = process.argv.slice(2);
  try {
    if (!dir || rest.length) throw new Error('station-replay <station-build output directory>');
    const replay = await replayStation(dir);
    console.log(JSON.stringify(replay));
    if (replay.totals.failed) process.exitCode = 1;
  } catch (error) {
    console.error(JSON.stringify({ status: 'FAIL', error: error instanceof Error ? error.message : String(error) }));
    process.exitCode = 1;
  }
}
