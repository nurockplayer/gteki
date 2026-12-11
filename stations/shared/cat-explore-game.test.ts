// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { describe, expect, it } from "vitest";
import {
  DISCOVERY_SPOTS, createExploreState, getExploreSummary, loadExploreProgress,
  serializeExploreProgress, stepExploreDiscovery,
} from "./cat-explore-game.ts";

describe.each(["shinjuku", "ikebukuro"] as const)("%s stamp passport", (station) => {
  const spots = DISCOVERY_SPOTS.filter((spot) => spot.station === station);

  it("collects at least eight unique stamps exactly once and reaches 100%", () => {
    expect(spots.length).toBeGreaterThanOrEqual(8);
    expect(new Set(spots.map(({ id }) => id)).size).toBe(spots.length);
    let state = createExploreState(station);
    for (const spot of spots) {
      expect(stepExploreDiscovery(state, { ...spot, z: spot.z + 50 }).newlyDiscovered).toBeNull();
      const result = stepExploreDiscovery(state, spot);
      expect(result.newlyDiscovered).toBe(spot);
      expect(stepExploreDiscovery(result.state, spot).newlyDiscovered).toBeNull();
      state = result.state;
    }
    expect(getExploreSummary(state)).toEqual({
      collected: spots.length, total: spots.length, completionPct: 100, allCollected: true,
    });
  });

  it("keeps a shop reaction active after collection and clears it when leaving", () => {
    const shop = spots.find((spot) => spot.category === "shop")!;
    const state = createExploreState(station);
    const first = stepExploreDiscovery(state, shop);
    expect(first.nearbyShopHint).toBe(shop);
    expect(stepExploreDiscovery(first.state, shop)).toMatchObject({ newlyDiscovered: null, nearbyShopHint: shop });
    const boundary = { ...shop, x: shop.x + shop.radiusM + 0.25 };
    expect(stepExploreDiscovery(state, boundary).nearbyShopHint).toBeNull();
    expect(stepExploreDiscovery(first.state, boundary).nearbyShopHint).toBe(shop);
    expect(stepExploreDiscovery(first.state, { ...shop, z: shop.z + 100 }).nearbyShopHint).toBeNull();
  });

  it("round-trips progress and handles missing, corrupt and blocked storage", () => {
    const id = spots[0]!.id;
    const progress = serializeExploreProgress(createExploreState(station, [id, id, "stale"]));
    expect(loadExploreProgress({ getItem: () => progress }, station).collectedIds).toEqual([id]);
    for (const value of [null, "{", '{}', '[8]']) {
      expect(loadExploreProgress({ getItem: () => value }, station).collectedIds).toEqual([]);
    }
    expect(loadExploreProgress({ getItem: () => { throw new Error("Denied"); } }, station).collectedIds).toEqual([]);
    expect(loadExploreProgress(null, station).collectedIds).toEqual([]);
  });
});
