// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import floorData from "../../data/depato-floors.json";
import type { DepatoInput, PlanPoint } from "./layout.ts";

// 2026-12-17 JST. Rows are the official B1F floor-guide order (read 2026-12-11 JST, see depato-tenants/SOURCES.md),
// imported by tools/depato/import-slot-order.mjs. Ordinals and sides are relative to travel away from the
// station-side door; the guide gives no coordinates. Where a run sits is authored: each entry is only a preferred
// start, [column k out from the main aisle on the run's side, grid row] in layout.ts's grid (rows front+12 every 7 m,
// columns aisle ± (2.3 + 4k)). fitSlotRuns then takes existing bays only, so rows dropped by the 1F door row, the
// escalator bank or a path move a run instead of breaking it. Left bays stand east of the aisle facing west, right
// bays west facing east. The 5 GAP rows (no official side or order) are withheld from the 3D storefronts, not the directory. gate-to-yodobashi-right and gate-bakery-left are anchored by pilot.ts's showcases.
const starts: Record<string, readonly [number, number]> = {
  "gate-seibu-passage-right": [0, 0], "gate-seibu-passage-left": [0, 0],
  "gate-to-yodobashi-right": [0, 5], "gate-to-yodobashi-left": [1, 0],
  "gate-bakery-left": [0, 5],
  "sweets-inner-east-right": [1, 0], "sweets-inner-east-left": [2, 0],
  "sweets-inner-west-right": [2, 0], "sweets-inner-west-left": [2, 8],
  "sweets-middle-east-right": [4, 0], "sweets-middle-east-left": [3, 0],
  "sweets-middle-west-right": [5, 0], "sweets-middle-west-left": [3, 9],
  "sweets-wall-east-right": [3, 0], "sweets-wall-east-left": [1, 4],
  "sweets-wall-west-right": [6, 0], "sweets-wall-west-left": [4, 0],
};

export function seibuB1SlotOrder(footprint: PlanPoint[]): NonNullable<DepatoInput["slotOrders"]>[string] {
  const xs = footprint.map(([x]) => x), front = Math.min(...footprint.map(([, z]) => z));
  const aisleX = (Math.min(...xs) + Math.max(...xs)) / 2;
  const rows = floorData.slotOrders["seibu-ikebukuro-B1F"];
  const runs = Object.fromEntries(Object.entries(starts).map(([run, [k, row]]) => {
    const side = run.endsWith("-left") ? "left" as const : "right" as const;
    const near: PlanPoint = [aisleX + (side === "left" ? 1 : -1) * (2.3 + 4 * k), front + 12 + 7 * row];
    return [run, { side, near }];
  }));
  return { rows, runs, withholdGaps: true };
}
