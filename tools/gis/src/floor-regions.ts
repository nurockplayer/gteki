// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors

// Lists the closed areas of one private floor plan and which lines of its ocr-report.json are printed in them. That is where
// ink lies on an image. It assigns no shop, and no area here is a room, a position in the station or a place to walk.

import { mkdir, mkdtemp } from 'node:fs/promises';
import { join } from 'node:path';
import { assertPathWithinStore, ensurePrivateStore, writeJson } from './common.js';
import { readInputs } from './floor-ocr.js';
import { MARKERS, readFileJson, readReport, requireNoFolder, type Reading } from './floor-ocr-score.js';
import { findShapes } from './floor-regions-shapes.js';

/** The share of a line's box that must lie in one area, and the share from which another area counts at all. */
const CREDIBLE = 0.8, TOUCHES = 0.1;
type Assignment = 'candidate' | 'ambiguous' | 'unassigned';

/** Adds a value to the set of a key. */
const note = <Key>(sets: Map<Key, Set<number>>, key: Key, value: number) => void sets.set(key, (sets.get(key) ?? new Set()).add(value));

function associate(lines: Reading[], { shapes, count }: ReturnType<typeof findShapes>) {
  const placed = lines.map(line => ({
    line, at: [...count(line.box)].map(([shape, pixels]) => ({ shape, coverage: pixels / (line.box[2] * line.box[3]) }))
      .filter(({ coverage }) => coverage >= TOUCHES).sort((a, b) => b.coverage - a.coverage || a.shape - b.shape),
  }));
  // Uncertain places count too: a shop that may be printed in another area is not settled in this one. A name that several
  // records share says nothing about where one of them is, but it leaves its own area open.
  const shopsIn = new Map<number, Set<number>>(), areasOf = new Map<number, Set<number>>();
  for (const { line, at } of placed) for (const { recordIndex } of line.matches) for (const { shape } of at) {
    note(shopsIn, shape, recordIndex);
    if (line.matches.length === 1) note(areasOf, recordIndex, shape);
  }
  const assigned = placed.map(({ line, at }) => {
    const reasons: string[] = [], [first] = at;
    if (at.length > 1) reasons.push('文字框跨越多個區域');
    else if (first && first.coverage < CREDIBLE) reasons.push('文字框有一部分在區域外');
    if (line.matches.length > 1 && first) reasons.push('名稱對到名單上的多筆店家');
    if (line.matches.length === 1 && at.some(({ shape }) => shopsIn.get(shape)!.size > 1)) reasons.push('同一區域可能有多家店');
    if (line.matches.some(({ recordIndex }) => (areasOf.get(recordIndex)?.size ?? 0) > 1)) reasons.push('同一家店可能在多個區域');
    for (const doubt of new Set(at.flatMap(({ shape }) => shapes[shape].doubts))) reasons.push(`所在區域：${doubt}`);
    const assignment: Assignment = !first ? 'unassigned' : reasons.length ? 'ambiguous' : 'candidate';
    if (!first) reasons.push('文字框不在任何封閉區域內');
    else if (!reasons.length) reasons.push(line.matches.length ? '店名印在這個區域內，僅為位置上的候選' : '一般文字印在這個區域內，沒有對到店家');
    return { line, at, assignment, reasons };
  });

  const regions = shapes.map(({ outer, holes, area, doubts }, shape) => {
    const here = assigned.filter(({ at }) => at.some(place => place.shape === shape)), shops = here.filter(({ line }) => line.matches.length);
    const unsure = shops.filter(({ assignment }) => assignment === 'ambiguous');
    const status: Assignment = !here.length ? 'unassigned' : unsure.length || here.every(({ assignment }) => assignment === 'ambiguous') ? 'ambiguous' : 'candidate';
    const reasons = status === 'ambiguous' ? new Set((unsure.length ? unsure : here).flatMap(line => line.reasons))
      : [...doubts, !here.length ? '沒有文字印在這個區域內' : shops.length ? '區域內只有一家店的名稱，僅為位置上的候選' : '區域內只有一般文字，沒有對到店家'];
    return { id: `region-${shape + 1}`, outer, holes, area, status, lineIds: here.map(({ line }) => line.id), reasons: [...reasons] };
  });
  return {
    regions,
    lines: assigned.map(({ line: { id, text, box, confidence, status, matches }, at, assignment, reasons }) => ({
      id, text, box, confidence, status, matches, assignment, regions: at.map(({ shape, coverage }) => ({ regionId: `region-${shape + 1}`, coverage })), reasons,
    })),
  };
}

/** The evaluator must see exactly the same candidates as the review page. */
export async function regionCandidates(inputs: Awaited<ReturnType<typeof readInputs>>, reportPath: string) {
  return (await detectRegions(inputs,reportPath)).candidates;
}

export async function detectRegions(inputs: Awaited<ReturnType<typeof readInputs>>, reportPath: string) {
  const { floorId, plan, directory, manifestSha256, pixels } = inputs;
  requireNoFolder([plan.source, plan.credit, plan.license], 'The source, credit or license in ocr.json');
  const { value, sha256: reportSha256 } = await readFileJson(reportPath, 'ocr-report.json'), report = readReport(value, inputs);
  const shapes = findShapes(pixels, report.lines.map(({ box }) => box));
  const { regions, lines } = associate(report.lines, shapes);

  const candidates = { format: 'floor-regions/1', floorId, plan, directory, manifestSha256, reportSha256, ...MARKERS, regions, lines };
  return { candidates, matchesFill: shapes.matchesFill };
}

/** Write region-candidates.json to a new private directory. All inputs are only read. */
export async function floorRegions(manifestPath: string, reportPath: string) {
  const result = await regionCandidates(await readInputs(manifestPath), reportPath);
  const { floorId, regions, lines } = result;
  const store = ensurePrivateStore(), parent = join(store, 'out', 'floor-regions');
  await mkdir(parent, { recursive: true });
  await assertPathWithinStore(store, parent);
  const output = await mkdtemp(join(parent, 'plan-'));
  await writeJson(join(output, 'region-candidates.json'), result);
  const having = (assignment: Assignment) => lines.filter(line => line.assignment === assignment).length;
  return { output, floorId, regions: regions.length, lines: lines.length, candidate: having('candidate'), ambiguous: having('ambiguous'), unassigned: having('unassigned') };
}
