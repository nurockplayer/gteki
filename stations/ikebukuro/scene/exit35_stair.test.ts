// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
// The short surveyed flights inside the station, first the one on the way to Exit 35, as the explorer shows them (#2364).
import { expect, it } from "vitest";
import { checkFlights, type Flight } from "../test/drawn-stairs.ts";

const FLIGHTS: Flight[] = [
  ["e_hall_stair_top__e_hall_stair_foot", "stair016"],
  ["s41_stair_foot__s41_stair_top", "stair001"],
  ["s38_j__s41_j", "stair002"],
  ["sp_e__s38_w", "stair024"],
];

it.each(["high", "low"] as const)("keeps the flights inside the station whole and clear of rails (%s)", async (tier) => {
  const checks = await checkFlights(tier, FLIGHTS);
  for (const [id, { blocked, holes, points }] of Object.entries(checks)) {
    expect.soft(blocked, `${id} walking line`).toEqual([]);
    expect.soft(points, id).toBeGreaterThan(500);
    expect.soft(holes, `${id} floor`).toEqual([]);
  }
}, 600_000);
