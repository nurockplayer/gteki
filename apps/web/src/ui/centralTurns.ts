// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import type { PolylinePoint, RouteStep } from "@gteki/navigation";

/** One corner to announce. `at` and `from` are metres still to walk: the cue shows while from >= left > at. */
export type CentralTurn = { side: "left" | "right"; at: number; from: number;
  /** Use “bear” for a gentle bend or a shallow fork. */
  slight?: boolean };

/** Announce a corner this far ahead, unless a stair, gate or earlier corner comes first. */
const AHEAD_M = 25;
/** Compare the 4 m walked before a place with the 4 m after it. Bends closer together than this count as one. */
const SPAN_M = 4;
/** A bend on its own must also hold over 8 m, or it is only a dip toward a graph node on a straight walk. */
const CHECK_M = 8;
const SAMPLE_M = 0.25;
const TURN_DEG = 45;
/** A gentler bend still leaves the way ahead, so it is announced too, in softer words. */
const BEAR_DEG = 35;
/** Beyond this the line doubles back, which is neither a left nor a right. */
const BACK_DEG = 150;
/** Steeper than this is a flight. The level hall inside the Exit 35 stair edge is not. */
const FLIGHT_SLOPE = 0.25;

/** Segments, by end point index, where a corner is never announced: gates, and each flight with its landings. */
function connectors(points: readonly PolylinePoint[], steps: readonly Pick<RouteStep, "mode">[]) {
  const blocked = points.map(p => (steps[p.stepIndex]?.mode ?? "walk") !== "walk");
  for (let i = 1; i < points.length;) {
    const step = points[i]!.stepIndex;
    let end = i;
    while (points[end + 1]?.stepIndex === step) end++;
    if (steps[step]?.mode === "stairs") {
      const steep = (k: number) => {
        const a = points[k - 1]!, b = points[k]!;
        return Math.abs(b.z - a.z) > FLIGHT_SLOPE * Math.hypot(b.x - a.x, b.y - a.y);
      };
      let low = i, high = end;
      while (low <= end && !steep(low)) blocked[low++] = false;
      while (high > low && !steep(high)) blocked[high--] = false;
    }
    i = end + 1;
  }
  return blocked;
}

type TurnStep = Pick<RouteStep, "mode"> & Partial<Pick<RouteStep, "fromNodeId" | "toNodeId">>;

/**
 * The corners of one leg, in walking order. Run once per leg: `meters[i]` is what is left to walk at points[i].
 * Sides come from the line itself in ENU (x east, y north), so they hold whichever way the walker or camera faces.
 */
export function centralTurns(points: readonly PolylinePoint[], steps: readonly TurnStep[],
  meters: readonly number[]): CentralTurn[] {
  const plan = [0];
  for (let i = 1; i < points.length; i++)
    plan.push(plan[i - 1]! + Math.hypot(points[i]!.x - points[i - 1]!.x, points[i]!.y - points[i - 1]!.y));
  const samples: { x: number; y: number; left: number; end: number }[] = [];
  for (let i = 1, k = 0; i < points.length; i++) {
    const a = points[i - 1]!, b = points[i]!, length = plan[i]! - plan[i - 1]!;
    // Repeated points and risers have no plan length, so they carry no heading.
    for (; length > 0 && k * SAMPLE_M <= plan[i]!; k++) {
      const t = (k * SAMPLE_M - plan[i - 1]!) / length;
      samples.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t,
        left: meters[i - 1]! + (meters[i]! - meters[i - 1]!) * t, end: i });
    }
  }
  const span = SPAN_M / SAMPLE_M, check = CHECK_M / SAMPLE_M;
  /** Degrees turned between arriving at sample i and leaving sample j, + = left. */
  const turned = (i: number, j: number, reach: number) => {
    // Without walked line on both sides there is no "coming from", only a pose.
    if (i < span || j + span >= samples.length) return 0;
    const a = samples[Math.max(0, i - reach)]!, p = samples[i]!;
    const q = samples[j]!, b = samples[Math.min(samples.length - 1, j + reach)]!;
    const ix = p.x - a.x, iy = p.y - a.y, ox = b.x - q.x, oy = b.y - q.y;
    if (Math.min(Math.hypot(ix, iy), Math.hypot(ox, oy)) < SPAN_M / 4) return 180;
    return Math.atan2(ix * oy - iy * ox, ix * ox + iy * oy) * 180 / Math.PI;
  };
  const isTurn = (deg: number, least = BEAR_DEG) => Math.abs(deg) >= least && Math.abs(deg) <= BACK_DEG;
  const size = samples.map((_, i) => Math.abs(turned(i, i, span)));
  const groups: { first: number; last: number }[] = [];
  for (let i = 0; i < size.length; i++) {
    if (size[i]! < BEAR_DEG) continue;
    let peak = true;
    for (let k = 1; k <= span / 2 && peak; k++) peak = (size[i - k] ?? 0) < size[i]! && (size[i + k] ?? 0) <= size[i]!;
    if (!peak) continue;
    const group = groups.at(-1);
    if (group && i - group.last < span) group.last = i;
    else groups.push({ first: i, last: i });
  }
  const sides = new Map<number, Pick<CentralTurn, "side" | "slight">>();
  groups.forEach(({ first, last }, g) => {
    const deg = turned(first, last, span), wide = turned(first, last, check);
    const near = first - (groups[g - 1]?.last ?? -Infinity) < check || (groups[g + 1]?.first ?? Infinity) - last < check;
    if (isTurn(deg) && (near || (isTurn(wide, Math.abs(deg) < TURN_DEG ? BEAR_DEG : TURN_DEG) && wide * deg > 0)))
      sides.set(first, { side: deg > 0 ? "left" : "right", ...(Math.abs(deg) < TURN_DEG && { slight: true }) });
  });
  // At the forks in the east passage a column can smooth the bend below the
  // threshold or shift its peak. Announce the choice at the junction itself.
  // Both the local line and its longer chord must agree on which side to take.
  const fork = (step: number) => {
    const at = plan[points.findLastIndex(p => p.stepIndex === step)];
    if (at === undefined) return;
    const i = Math.ceil(at / SAMPLE_M);
    const deg = turned(i, i, span), wide = turned(i, i, check);
    if (deg * wide > 0 && Math.abs(deg) <= BACK_DEG && Math.abs(wide) <= BACK_DEG)
      sides.set(i, { side: deg > 0 ? "left" : "right", ...(Math.abs(wide) < TURN_DEG && { slight: true }) });
  };
  steps.forEach(({ fromNodeId: from, toNodeId: to }, i) => {
    const before = steps[i - 1]?.fromNodeId, after = steps[i + 1]?.toNodeId;
    if ((before === "c_e1" && from === "c_n" && to === "c_e2" && after === "e_27j")
      || (before === "e_27j" && from === "c_e2" && to === "c_n" && after === "c_e1")) {
      fork(i - 1);
      fork(i);
    }
    if (to === "e_hall" && ((from === "e_27j" && after === "e_hall_stair_top")
      || (from === "e_hall_stair_top" && after === "e_27j"))) fork(i);
  });
  const blocked = connectors(points, steps), turns: CentralTurn[] = [];
  let open = meters[0] ?? 0;
  samples.forEach((p, i) => {
    // A corner right where a gate or flight begins may peak on its first sample, and is still walked up to.
    const closed = blocked[p.end]!, inside = closed && (i === 0 || blocked[samples[i - 1]!.end]!);
    const side = inside ? undefined : sides.get(i);
    if (side) {
      const from = Math.min(p.left + AHEAD_M, open);
      // A corner right at the foot of a flight or on the heels of another has no approach to announce it in.
      if (from - p.left >= 1) turns.push({ ...side, at: p.left, from });
    }
    if (side || closed) open = p.left;
  });
  return turns;
}

/** The corner to announce with `left` metres to go, if any. */
export function turnAhead(turns: readonly CentralTurn[], left: number) {
  return turns.find(t => left > t.at && left <= t.from);
}

/** Rounded to 5 m, so the live region speaks a few times per corner instead of at every metre. */
export function turnText({ side, at, slight }: CentralTurn, left: number, ja: boolean): string {
  const m = Math.round((left - at) / 5) * 5;
  if (slight) {
    const arrow = side === "left" ? "↖" : "↗";
    if (ja) return (m ? "約" + m + "m先を" : "ここを") + "斜め" + (side === "left" ? "左" : "右") + "へ " + arrow;
    return "Bear " + side + (m ? " in about " + m + " m " : " here ") + arrow;
  }
  const arrow = side === "left" ? "←" : "→";
  if (ja) return (m ? "約" + m + "m先を" : "ここを") + (side === "left" ? "左" : "右") + "に曲がる " + arrow;
  return "Turn " + side + (m ? " in about " + m + " m " : " here ") + arrow;
}
