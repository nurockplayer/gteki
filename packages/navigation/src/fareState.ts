import type { Edge } from "@gteki/schema";
import type { RouteFailure } from "./index.ts";

/** Fare side of a place: true inside the paid area, false outside, null UNKNOWN. */
export type FareSide = boolean | null;

/**
 * Fare state a partial ticketed route carries (#2255 A10): the side it stands on, and whether it entered the paid
 * area through a fare boundary on this route. Once entered it may not leave by a boundary again: with no ride edges
 * in the graph, an entry then an exit is a tap in and tap out used as a passage, never a journey.
 */
export interface FareState {
  side: FareSide;
  entered: boolean;
  /**
   * The operator whose paid area a paid start left through a boundary (#2259 REENTRY), tracked by strict searches only
   * (null otherwise): leaving voids the ticket, so walking back into that operator's paid area is not a way round.
   */
  left: string | null;
}

/** Operators on both ends of a traversal (their floors'); passed to `fareStep` only by a strict search. */
export interface FareOperators {
  from: string | null;
  to: string | null;
}

/** The state of a route that never tracks fares (unpaid_only, or a bundle without an evidenced boundary). */
export const NO_FARE_STATE: FareState = { side: null, entered: false, left: null };

/** Stable discriminant on a `no_path` whose only routes enter the paid area and leave it again. */
export const FARE_PASS_THROUGH = "fare_pass_through" as const;
export type FarePassThroughFailure = RouteFailure & { reason: "no_path"; detail: typeof FARE_PASS_THROUGH };
export const farePassThroughFailure = (): FarePassThroughFailure => ({
  ok: false, reason: "no_path", detail: FARE_PASS_THROUGH,
  message: "The only mapped connection would cut through a paid area without a ride. This is a gap in the map, not proof that no other route exists.",
});

/** An evidenced fare-boundary crossing (any mode; the schema warns on non-gate ones). */
export const crossesBoundary = (edge: Edge): boolean => edge.accessEvidence !== null && edge.crossesFareBoundary === true;

/** The side an edge evidences: only an evidenced, non-crossing, non-gate edge with a known paid flag says one. */
const sideVote = (edge: Edge): FareSide =>
  edge.accessEvidence !== null && edge.crossesFareBoundary === false && edge.mode !== "gate" ? edge.paid : null;

/**
 * Each node's side from the side votes of every usable edge touching it in either direction (inbound-only and closed
 * edges included: a closure or a one-way escalator does not move the fare line). Mixed votes give null; nodes without
 * a vote (gate-only landings, unevidenced approaches) are absent, i.e. UNKNOWN too.
 */
export function nodeSides(edges: readonly Edge[], usable: (edge: Edge) => boolean): Map<string, FareSide> {
  const sides = new Map<string, FareSide>();
  for (const edge of edges) {
    const vote = usable(edge) ? sideVote(edge) : null;
    if (vote !== null) for (const id of [edge.from, edge.to]) sides.set(id, sides.has(id) && sides.get(id) !== vote ? null : vote);
  }
  return sides;
}

/**
 * The fare state after traversing `edge` into a node of side `to`, or null when that traversal is refused: it leaves
 * the paid area after this route entered it. Off a boundary, the side follows the node, else the edge's own vote, else
 * carries over a known non-crossing and is otherwise UNKNOWN; a paid walk alone never counts as entering. On a boundary,
 * an UNKNOWN side on either end is read as the opposite of the known one (two crossings around a gate-only landing are
 * in, then out); with both UNKNOWN nothing is decided. Known paid→paid (transfer) and unpaid→unpaid crossings keep the
 * state; leaving from a paid start, or between two entries (paid→unpaid→paid), stays allowed. Strict (`ops` given): a
 * paid start that left records the operator, and standing in that same operator's paid area again is refused, whether
 * through its gate or by way of another operator's paid area; another operator's (a true transfer) stays allowed.
 */
export function fareStep(s: FareState, edge: Edge, to: FareSide | undefined, ops?: FareOperators): FareState | null {
  const back = (side: FareSide) => side === true && ops !== undefined && s.left !== null && s.left === ops.to;
  if (!crossesBoundary(edge)) {
    const side = to ?? sideVote(edge) ?? (edge.accessEvidence !== null && edge.crossesFareBoundary === false ? s.side : null);
    if (back(side)) return null;
    return side === s.side ? s : { ...s, side };
  }
  const before = s.side ?? (to == null ? null : !to);
  const after = to ?? (s.side === null ? null : !s.side);
  if (before === true && after === false) return s.entered ? null : { side: false, entered: false, left: ops ? s.left ?? ops.from : null };
  if (back(after)) return null;
  return { side: after, entered: s.entered || (before === false && after === true), left: s.left };
}

/** `x` can do whatever `y` can: same side, `x` entered only if `y` did, and `x` left an operator only if `y` left the same. */
export const fareCovers = (x: FareState, y: FareState): boolean =>
  x.side === y.side && (!x.entered || y.entered) && (x.left === null || x.left === y.left);

/** Untimed best-cost keys of every state that covers `fare` (itself first). */
export const fareCoverKeys = (nodeId: string, fare: FareState): string[] => {
  const keys: string[] = [];
  for (const entered of fare.entered ? [true, false] : [false])
    for (const left of fare.left === null ? [null] : [fare.left, null]) keys.push(`${nodeId}|${fare.side}|${entered}|${left}`);
  return keys;
};
