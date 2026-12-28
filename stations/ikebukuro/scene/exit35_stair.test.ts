// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
// The short surveyed flights inside the station, first the one on the way to Exit 35, as the explorer shows them (#2364).
import { Raycaster, Vector3, type Mesh } from "three";
import { expect, it } from "vitest";
import { checkFlights, type Flight } from "../test/drawn-stairs.ts";
import { exit35Enu } from "./exit35-finish.ts";

const FLIGHTS: Flight[] = [
  ["e_hall_stair_top__e_hall_stair_foot", "stair016"],
  ["s41_stair_foot__s41_stair_top", "stair001"],
  ["s38_j__s41_j", "stair002"],
  ["sp_e__s38_w", "stair024"],
];

it.each(["high", "low"] as const)("keeps the flights inside the station whole and clear of rails (%s)", async (tier) => {
  const checks = await checkFlights(tier, FLIGHTS, ({ walls, finish }, root) => {
    // At 32 m the sloping stair roof is below the street here. Only the low
    // enclosure should stop these sightlines, leaving the actual entrance open.
    const enclosure = root.getObjectByName("ikebukuro-exit-stair-enclosures")!;
    enclosure.updateWorldMatrix(true, false);
    const point = (a: number, b: number) => {
      const [east, north, height] = exit35Enu(a, b, 32);
      return new Vector3(east, height, -north);
    };
    const closed = (from: Vector3, to: Vector3) =>
      new Raycaster(from, to.clone().sub(from).normalize(), 0, from.distanceTo(to)).intersectObject(enclosure, false).length > 0;
    for (const a of [6.6, 8.5, 10.3]) {
      expect(closed(point(a, -4.6), point(a, -3.7))).toBe(true);
      expect(closed(point(a, 2.25), point(a, 1.4))).toBe(true);
    }
    expect(closed(point(11, 0), point(10, 0))).toBe(true);
    expect(closed(point(-4, 0), point(-0.4, 0))).toBe(false);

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
