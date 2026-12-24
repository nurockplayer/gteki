// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
// The surveyed flight to the Central gates (stair025) as the explorer shows it (#2351).
import { expect, it } from "vitest";
import { checkFlights } from "../test/drawn-stairs.ts";

it.each(["high", "low"] as const)("keeps the flight to the Central gates clear of rails and its floors whole (%s)", async (tier) => {
  const { blocked, holes, points } = (await checkFlights(tier, [["n_top__n_low", "stair025"]])).n_top__n_low!;
  expect.soft(blocked).toEqual([]);
  expect(points).toBeGreaterThan(1000);
  expect(holes).toEqual([]);
  // About 10 s of CPU per tier, but a shared host under load gave one tier 246 s of wall time.
}, 600_000);
