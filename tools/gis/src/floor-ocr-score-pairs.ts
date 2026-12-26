// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors

// Pairs the lines a person marked with the lines an engine read, by their boxes alone.

import type { Box } from './floor-ocr-regions.js';

/** Two boxes can be the same printed line from this overlap up. */
export const MIN_IOU = 0.45;

/** One marked line and one reading, by their places in the lists. */
export interface Pair { truth: number; reading: number; iou: number }
/** The weight is the overlap as a whole number, so sums are exact and equal totals compare as equal. */
interface Candidate extends Pair { weight: number }

/** The shared part of the area that two boxes cover together. */
export function overlap([ax, ay, aw, ah]: Box, [bx, by, bw, bh]: Box): number {
  const width = Math.min(ax + aw, bx + bw) - Math.max(ax, bx), height = Math.min(ay + ah, by + bh) - Math.max(ay, by);
  return width > 0 && height > 0 ? width * height / (aw * ah + bw * bh - width * height) : 0;
}

/** Candidates split into groups that share no box, so that each group can be settled alone. */
function groupsOf(candidates: Candidate[]): Candidate[][] {
  const byTruth = Map.groupBy(candidates, ({ truth }) => truth), byReading = Map.groupBy(candidates, ({ reading }) => reading);
  const groups: Candidate[][] = [];
  while (byTruth.size) {
    const group: Candidate[] = [], truths = new Set([byTruth.keys().next().value!]);
    // The set grows while it is walked.
    for (const truth of truths) {
      for (const candidate of byTruth.get(truth)!) {
        group.push(candidate);
        for (const other of byReading.get(candidate.reading) ?? []) truths.add(other.truth);
        byReading.delete(candidate.reading);
      }
      byTruth.delete(truth);
    }
    groups.push(group);
  }
  return groups;
}

/**
 * As many pairs as a group allows and, among those, the largest total overlap. The truths join one by one. Each takes the best
 * chain of swaps that ends at a free reading or, if there is none, one that leaves out a truth and still adds to the total.
 */
function settle(group: Candidate[]): Candidate[] {
  const byTruth = Map.groupBy(group, ({ truth }) => truth), pairs = new Map<number, Candidate>(), holders = new Map<number, Candidate>();
  for (const start of byTruth.keys()) {
    // For each reading, the best chain that ends by giving it to a truth, and what the chain adds to the total.
    const chains = new Map<number, { gain: number; last: Candidate }>(), open = new Set([start]);
    // The set grows while it is walked. A truth comes back when a better chain reaches it.
    for (const truth of open) {
      open.delete(truth);
      const held = pairs.get(truth), before = held ? chains.get(held.reading)!.gain - held.weight : 0;
      for (const last of byTruth.get(truth)!) {
        const gain = before + last.weight;
        if (last === held || gain <= (chains.get(last.reading)?.gain ?? -Infinity)) continue;
        chains.set(last.reading, { gain, last });
        const holder = holders.get(last.reading);
        if (holder) open.add(holder.truth);
      }
    }
    const ends = [...chains.values()].map(({ gain, last }) => {
      const left = holders.get(last.reading);
      return { last, left, gain: gain - (left?.weight ?? 0) };
    });
    const free = ends.filter(({ left }) => !left), choices = free.length ? free : ends.filter(({ gain }) => gain > 0);
    if (!choices.length) continue;
    let { last, left } = choices.reduce((best, other) => other.gain > best.gain ? other : best);
    for (;;) {
      const held = pairs.get(last.truth);
      pairs.set(last.truth, last);
      holders.set(last.reading, last);
      if (!held) break;
      ({ last } = chains.get(held.reading)!);
    }
    if (left) pairs.delete(left.truth);
  }
  return [...pairs.values()];
}

/** One-to-one pairs in the order of `truth`. Where several choices are equally good, the order of the two lists decides. */
export function pairBoxes(truth: Box[], readings: Box[]): Pair[] {
  const candidates: Pair[] = [];
  truth.forEach((box, t) => readings.forEach((other, reading) => {
    const iou = overlap(box, other);
    if (iou >= MIN_IOU) candidates.push({ truth: t, reading, iou });
  }));
  return pairOverlaps(candidates);
}

/** Same assignment for boxes and masks. Each caller supplies the eligible edges and its own IoU cutoff. */
export function pairOverlaps(edges: Pair[]): Pair[] {
  const candidates = edges.map(edge => ({ ...edge, weight: Math.round(edge.iou * 1e9) }));
  return groupsOf(candidates).flatMap(settle).map(({ truth, reading, iou }) => ({ truth, reading, iou })).sort((a, b) => a.truth - b.truth);
}
