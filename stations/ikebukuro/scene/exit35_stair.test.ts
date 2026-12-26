// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
// The short surveyed flights inside the station, first the one on the way to Exit 35, as the explorer shows them (#2364).
import type { Mesh } from "three";
import { expect, it } from "vitest";
import { checkFlights, type Flight } from "../test/drawn-stairs.ts";

const FLIGHTS: Flight[] = [
  ["e_hall_stair_top__e_hall_stair_foot", "stair016"],
  ["s41_stair_foot__s41_stair_top", "stair001"],
  ["s38_j__s41_j", "stair002"],
  ["sp_e__s38_w", "stair024"],
];

it.each(["high", "low"] as const)("keeps the flights inside the station whole and clear of rails (%s)", async (tier) => {
  const checks = await checkFlights(tier, FLIGHTS, ({ walls, finish }) => {
    const inside = (x: number, z: number) => {
      const along = -0.792 * (x - 154) - 0.611 * (z + 18.5);
      const across = 0.611 * (x - 154) - 0.792 * (z + 18.5);
      return along >= 0 && along <= 10.4 && across >= -4.15 && across <= 1.7;
    };
    expect(walls.filter(w => inside(w.ax, w.az) && inside(w.bx, w.bz) && Math.abs(w.yMin - 31.268) < 0.01)).toHaveLength(3);
    finish!.traverseVisible(o => {
      if (!/^greybox-stairwell-(rail|glass)/.test(o.name)) return;
      const geometry = (o as Mesh).geometry, position = geometry.getAttribute("position");
      let visible = 0;
      for (let i = 0; i < (geometry.index?.count ?? position.count); i++) {
        const j = geometry.index?.getX(i) ?? i;
        if (position.getY(j) >= 31.26 && inside(position.getX(j), position.getZ(j))) visible++;
      }
      expect.soft(visible, `x35 ${o.name} vertices`).toBe(0);
    });
  });
  for (const [id, { blocked, holes, points }] of Object.entries(checks)) {
    expect.soft(blocked, `${id} walking line`).toEqual([]);
    expect.soft(points, id).toBeGreaterThan(500);
    expect.soft(holes, `${id} floor`).toEqual([]);
  }
}, 600_000);
