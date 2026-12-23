// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors

// What each stair link of a finished station build carries: the floor that is lost to a body from the spawn when the
// link is closed, alone, in pairs or as a group. Then the floor that nothing in the model leads to. With an earlier
// build of the same source, also what changed since. Offline, and it only reads the output directories.
//
// Everything is counted in cells, the grid samples of the reachability analysis: at most one per metre square and level.
// The spawn and the stair landings are samples but no cells, so one more stair on floor that was reached adds nothing.
//
// Both graphs come from running the analysis again, never from the numbers in a report. A baseline from other analysis
// rules is therefore an error. All of this describes the unverified model. It is not a route, and grants no passage.

import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual, parseArgs } from 'node:util';
import type { Vec } from './station-ground.js';
import type { Link } from './station-links.js';
import type { Graph } from './station-reach.js';
import { loadStation } from './station-replay.js';

/**
 * The impact of closing stair links, each named by its first flight. The first `cells` samples of the graph are the grid.
 * Nothing in the graph changes.
 */
export function stairImpact({ feet, adjacent, start, ends }: Graph, links: Link[], cells: number, group?: number[]) {
  // The connections of each landing without its stair. Just one goes: another to the same sample is floor, and stays.
  const beside = new Map<number, number[]>();
  for (const [low, high] of ends) {
    if (low === null || high === null) continue;
    for (const [id, other] of [[low, high], [high, low]]) {
      const floor = beside.get(id) ?? [...adjacent[id]];
      floor.splice(floor.indexOf(other), 1);
      beside.set(id, floor);
    }
  }

  // Areas of floor that hold together without any stair. A closed stair takes whole areas, so each closure is a walk over
  // the few areas and links instead of all samples.
  const areas: { cells: number; at: Vec; stairs: { n: number; to: number }[] }[] = [];
  const areaOf = new Int32Array(adjacent.length).fill(-1);
  for (let first = 0; first < adjacent.length; first++) {
    if (areaOf[first] >= 0) continue;
    const found = [first];
    areaOf[first] = areas.length;
    for (const id of found) {
      for (const next of beside.get(id) ?? adjacent[id]) {
        if (areaOf[next] >= 0) continue;
        areaOf[next] = areas.length;
        found.push(next);
      }
    }
    areas.push({ cells: found.filter((id) => id < cells).length, at: feet[first], stairs: [] });
  }
  ends.forEach(([low, high], n) => {
    if (low === null || high === null) return;
    areas[areaOf[low]].stairs.push({ n, to: areaOf[high] });
    areas[areaOf[high]].stairs.push({ n, to: areaOf[low] });
  });
  const size = (list: Iterable<number>) => [...list].reduce((sum, area) => sum + areas[area].cells, 0);
  /** The areas that a body gets to from this one while some links are closed. */
  function reached(from: number, closed: number[] = []) {
    const found = new Set([from]);
    for (const area of found) for (const { n, to } of areas[area].stairs) if (!closed.includes(n)) found.add(to);
    return found;
  }

  const home = start === null ? new Set<number>() : reached(areaOf[start]);
  const open = links.flatMap((_, n) => ends[n].every((id) => id !== null && home.has(areaOf[id])) ? [n] : []);
  function lost(closed: number[]) {
    const left = reached(areaOf[start!], closed);
    return [...home].filter((area) => !left.has(area));
  }
  const alone = new Map(open.map((n) => [n, lost([n])]));
  /** Whether both landings stay reachable without the link. */
  const spare = (n: number) => !alone.get(n)!.length;
  /** `incrementalCells` are lost only because the links are closed together: no single one of them loses these cells. */
  function close(closed: number[]) {
    const lostCells = size(lost(closed)), single = size(new Set(closed.flatMap((n) => alone.get(n)!)));
    return { links: closed.map((n) => links[n].flight), lostCells, incrementalCells: lostCells - single };
  }
  /** A link and every flight it crosses. */
  const named = (n: number) => ({ flight: links[n].flight, flights: links[n].flights ?? [links[n].flight] });

  const pairs = open.flatMap((n, i) => open.slice(i + 1).map((other) => close([n, other])))
    .sort((p, q) => q.incrementalCells - p.incrementalCells || q.lostCells - p.lostCells);
  const wanted = group?.map((flight) => {
    const n = open.find((id) => links[id].flight === flight);
    if (n === undefined) throw new Error(`No reachable stair link has ${flight} as its first flight`);
    return n;
  });

  const unreached: { theoreticalCells: number; at: Vec; stairs: ReturnType<typeof named>[] }[] = [], seen = new Set(home);
  areas.forEach(({ at }, area) => {
    if (seen.has(area)) return;
    const found = reached(area);
    for (const one of found) seen.add(one);
    unreached.push({
      theoreticalCells: size(found), at,
      stairs: links.flatMap((_, n) => ends[n].some((id) => id !== null && found.has(areaOf[id])) ? [named(n)] : []),
    });
  });

  return {
    grid: { cells, reachable: size(home) },
    /** The reachable links, those that lose the most first. */
    stairs: open.map((n) => ({
      ...named(n), lostCells: size(alone.get(n)!), bypassed: spare(n),
      /** The links that the other way round a bypassed one depends on. None if there is more than one other way. */
      alternatives: open.filter((other) => spare(n) && spare(other) && lost([n, other]).length).map((other) => links[other].flight),
    })).sort((p, q) => q.lostCells - p.lostCells),
    /** Every two reachable links, those that replace each other first. */
    pairs,
    group: wanted && { ...close(wanted), flights: wanted.flatMap((n) => named(n).flights) },
    /** What no reachable floor or stair leads to, largest first: the cells a way in would add if there were one. */
    unreached: unreached.sort((p, q) => q.theoreticalCells - p.theoreticalCells),
  };
}

/** One verified build, without its geometry. */
async function readBuild(dir: string) {
  const { report, provenance, modelSha256, again, graph } = await loadStation(dir);
  // The digest covers what the model says about its source and frame. The report must say the same.
  for (const [key, value] of Object.entries(provenance)) {
    if (!isDeepStrictEqual(value, report[key as keyof typeof report])) throw new Error(`report.json and station.glb differ in ${key}`);
  }
  return {
    report, modelSha256, graph, cells: again.totals.gridSamples,
    settings: { repairBatches: again.repairBatches?.length ?? 1, untriedRepairs: again.totals.untriedRepairs },
  };
}
type Build = Awaited<ReturnType<typeof readBuild>>;

/** What a comparison needs of a build. Samples go by their exact position, as ids change with every new link. */
function survey({ report, modelSha256, graph: { feet, adjacent, start, ends }, cells, settings }: Build) {
  const reached = new Set(start === null ? [] : [start]), at = (id: number) => feet[id].join();
  for (const id of reached) for (const next of adjacent[id]) reached.add(next);
  return {
    source: report.sourceSha256, frame: report.frame, spawn: report.walk.entry?.spawn ?? null, settings, modelSha256,
    cells: new Map(feet.slice(0, cells).map((_, id) => [at(id), reached.has(id)])),
    landings: new Set(ends.flat().filter((id) => id !== null).map(at)),
  };
}
type Survey = ReturnType<typeof survey>;

/** What changed since a baseline build of the same source. Throws when the difference could come from anything but the code. */
function compare(before: Survey, now: Survey) {
  for (const key of ['source', 'frame', 'spawn'] as const) {
    if (!isDeepStrictEqual(before[key], now[key])) throw new Error(`The baseline has another ${key}, so the two builds cannot be compared`);
  }
  // More repair batches find more floor. A search with nothing left to try is as good as any longer one.
  const [a, b] = [before.settings, now.settings], shorter = a.repairBatches < b.repairBatches ? a : b;
  if (a.repairBatches !== b.repairBatches && shorter.untriedRepairs) {
    throw new Error(`The baseline ran ${a.repairBatches} repair batches and this build ${b.repairBatches}: build both with the same --repair-batches`);
  }
  const count = (cells: Survey['cells'], test: (reached: boolean, at: string) => boolean) => {
    let sum = 0;
    for (const [at, reached] of cells) if (test(reached, at)) sum++;
    return sum;
  };
  const absent = (from: Set<string>, other: Set<string>) => [...from].filter((at) => !other.has(at)).length;
  const only = (one: Survey, other: Survey) => ({
    cells: count(one.cells, (_, at) => !other.cells.has(at)),
    reachable: count(one.cells, (reached, at) => reached && !other.cells.has(at)),
  });
  return {
    /** The baseline itself. */
    modelSha256: before.modelSha256, ...before.settings,
    grid: { cells: before.cells.size, reachable: count(before.cells, (reached) => reached) },
    /** Cells at exactly the same place in both builds, and those of them that the body gets to in only one. */
    keptCells: count(now.cells, (_, at) => before.cells.has(at)),
    gainedCells: count(now.cells, (reached, at) => reached && before.cells.get(at) === false),
    lostCells: count(now.cells, (reached, at) => !reached && before.cells.get(at) === true),
    onlyHere: only(now, before), onlyBaseline: only(before, now),
    /** Stair landings where the other build has none. They are no cells, and no gain by themselves. */
    landings: { added: absent(now.landings, before.landings), removed: absent(before.landings, now.landings) },
  };
}

/** The impact of the stairs in one station-build output directory, optionally against an earlier build of the same source. */
export async function stationImpact(dir: string, baseline?: string, group?: number[]) {
  // One build at a time, so that only one model is in memory.
  const before = baseline === undefined ? undefined : await readBuild(baseline).then(survey, (error: Error) => {
    throw new Error(`Baseline: ${error.message}`, { cause: error });
  });
  const build = await readBuild(dir), { report, graph, cells } = build, { links, rejected } = report.walk.analysis;
  const comparison = before && compare(before, survey(build)), impact = stairImpact(graph, links, cells, group);
  return {
    schema: 'gteki.station-impact/1', id: report.id,
    navigation_use: 'NOT_FOR_ROUTING', evidence: 'MODEL_ONLY', geometry_status: report.geometry_status,
    source: report.source, member: report.member, license: report.license, credit: report.credit,
    frame: report.frame, spawn: report.walk.entry?.spawn ?? null,
    sourceSha256: report.sourceSha256, modelSha256: build.modelSha256, ...build.settings,
    totals: { links: links.length, reachable: impact.stairs.length },
    /** Flights for which station-build found no link, so nothing is known about what they lead to. */
    rejected: rejected.length,
    ...impact, comparison,
  };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const { values, positionals: [dir, baseline, ...rest] } = parseArgs({ allowPositionals: true, options: { group: { type: 'string' } } });
    if (!dir || rest.length || (values.group !== undefined && !/^\d+(,\d+)*$/.test(values.group))) {
      throw new Error('station-impact <station-build output directory> [baseline output directory] [--group <first flight>,<first flight>...]');
    }
    console.log(JSON.stringify(await stationImpact(dir, baseline, values.group?.split(',').map(Number))));
  } catch (error) {
    console.error(JSON.stringify({ status: 'FAIL', error: error instanceof Error ? error.message : String(error) }));
    process.exitCode = 1;
  }
}
