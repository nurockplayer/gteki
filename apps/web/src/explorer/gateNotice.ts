// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import type { StationBundle } from "@gteki/schema";

type Position = { x: number; y: number; z: number };

/** The guided card and the free-walk notice say the same thing. */
export const jrGateText = { ja: "JR 改札 · 乗車券が必要です", en: "JR gates · Ticket required" };

/** Half of the 2.6 m walk that the preview opens through each JR gate. */
const HALF = 1.3;
/** Step back this far before the same gate can speak again. */
const MARGIN = .5;

/**
 * Tells a free walker once per entry that they passed a JR gate. The gates are the station's own fare edges, public
 * end first: the line is the last point before the paid end (North has its measured opening there). Entering from the
 * side counts, since the hall floor continues beside the machines. Coming back from the platforms does not.
 */
export function createGateNotice(bundle: StationBundle) {
  const gates = bundle.edges.filter(e => e.mode === "gate" && e.id.startsWith("rail:jr:")).map(e => {
    const [line, paid] = e.geometry!.slice(-2) as [Position, Position];
    const length = Math.hypot(paid.x - line.x, paid.y - line.y);
    // Beyond the gate the paid walks turn off within their own half width of the paid end.
    return { line, dx: (paid.x - line.x) / length, dy: (paid.y - line.y) / length, depth: length - HALF, inside: false };
  });
  let last: Position | null = null;
  /** True on the step into a paid area. A guide speaks for itself, so what it walks through is forgotten. */
  return (here: Position, guided: boolean): boolean => {
    const from = guided ? null : last;
    last = guided ? null : { ...here };
    let entered = false;
    for (const gate of gates) {
      const { line, dx, dy, depth } = gate;
      const along = (p: Position) => (p.x - line.x) * dx + (p.y - line.y) * dy;
      const s = along(here), aside = Math.abs((here.x - line.x) * dy - (here.y - line.y) * dx);
      const within = (margin: number) => s >= -margin && s <= depth + margin && aside <= HALF + margin
        && Math.abs(here.z - line.z) < .5;
      if (!within(MARGIN)) gate.inside = false;
      else if (!gate.inside && within(0)) {
        gate.inside = true;
        entered ||= from !== null && along(from) < depth;
      }
    }
    return entered;
  };
}
