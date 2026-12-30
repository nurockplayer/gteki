import { createHash } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { loadShinjukuBundle } from "../data/bundle.ts";
import planJson from "../data/plan.json";
import { buildLayout, type Layout, type Plan } from "../scene/layout.ts";

/** Preserve the original physical layout; visible shaft sheets have their own regression test. */
export function layoutHash(layout: Layout): string {
  const { shaftFinishes: _visual, shaftFascias: _fascias, cornerFills: _corners, shaftCeilingPreview: _render, ...physical } = layout;
  return createHash("sha256").update(JSON.stringify(physical, (_key, value: unknown) => {
    if (value instanceof Map) return [...value];
    return typeof value === "number" ? Math.round(value * 1000) / 1000 : value;
  })).digest("hex");
}

describe("layout equivalence", () => {
  let digest: string;
  beforeAll(() => {
    const { bundle } = loadShinjukuBundle();
    digest = layoutHash(buildLayout(bundle, planJson as unknown as Plan));
  }, 60_000);
  it("preserves the pre-optimization physical layout at millimetre precision", () => {
    // #789 intentionally repairs eight display rises; preserve that physical layout.
    // #1000 carries the shell of the three shafts with a near-street landing (c3fe6342
    // at -1.6, 636c6fc9 and 0564105d at -1.68) up to their own roofs, and (fix 1) cuts
    // that shell only where a passage crosses it. Includes the merge with main's
    // cornerFills changes (#1170/#1188). #1192 restores the B3 concourse source wall.
    // #1667 fits the Exit 1 shaft enclosure to the B1 partition.
    // 2026-12-16 JST: the measured Shinjuku B2 B022 opening moves the physical layout hash only through B2
    // (previous hash 283f4c01…); no other level changed.
    // 2026-12-16 JST: the stacked landing pitch (#2258) changes only wall and fascia pieces in its own column (previous hash 60c7c16b…).
    // 2026-12-24 JST: the flights above exit 2's lower shafts cut those shafts' end walls (#2258): 13 B1 walls become 10, and one fascia plane closes the cut (previous hash fce1156d…).
    // 2026-12-26 JST: one lintel height per landing opening (#2378): B1 and B5 walls and the shaft fascias beside them change; every other list is identical (previous hash f50904ff…).
    // 2026-12-29 JST: the B3 escalator mouth under sign 453ea111 opens to 2.85 m (#1976): the bottoms of five B3 header pieces rise 0.4 m; nothing else changes (previous hash aabae732…).
    expect(digest).toBe("8d16746a6bd8b58358f33f8674cb1fda1e4b757befe4c2914bbb85307ccbef0e");
  });
});
