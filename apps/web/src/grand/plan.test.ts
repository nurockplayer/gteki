// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { beforeAll, describe, expect, it } from "vitest";
import departments from "../../../../stations/shinjuku/data/department-stores.json";
import rollout from "../../../../stations/shinjuku/data/depato-rollout.json";
import surface from "../../../../stations/shinjuku/data/surface.json";
import city from "../../../../stations/shinjuku/data/survey-city.json";
import { Nav, type Spot } from "./nav.ts";
import { S, TRACKS, buildNav, places, storeDoors, trackNo } from "./plan.ts";
import { blocksFrom } from "./blocks.ts";

const doors = storeDoors(rollout.stores), spots = new Map(places(doors).map(p => [p.id, p]));
let nav: Nav;
beforeAll(() => { nav = new Nav(); buildNav(nav, blocksFrom(departments.buildings, surface.buildings, city.buildings)); });

/** Walk a route with the player's own movement, not the planner's lattice. */
function walk(from: string, to: string): number | null {
  const a = spots.get(from)!.at, b = spots.get(to)!.at, path = nav.route(S, a, b);
  if (!path) return null;
  const p: Spot = { ...path[0]! };
  for (const q of path.slice(1)) for (let i = 0; i < 4000 && Math.hypot(q.x - p.x, q.z - p.z) > 0.12; i++) {
    const d = Math.hypot(q.x - p.x, q.z - p.z), k = Math.min(0.2, d) / d;
    nav.move(p, (q.x - p.x) * k, (q.z - p.z) * k);
  }
  return Math.hypot(p.x - b.x, p.z - b.z) + Math.abs(p.y - b.y);
}

describe("grand Shinjuku plan", () => {
  it("numbers sixteen tracks once each", () => {
    expect(TRACKS.map(t => t.no).sort((a, b) => a - b)).toEqual(Array.from({ length: 16 }, (_, i) => i + 1));
  });
  it.each(TRACKS.map(t => t.no))("walks from the east plaza through a gate to track %i and back", no => {
    expect(walk("east-plaza", `track-${no}`)).toBeLessThan(2.5);
    expect(walk(`track-${no}`, "south-gate")).toBeLessThan(2.5);
  });
  it.each(["west-plaza", "west-gate", "south-gate"])("walks from the east plaza to %s", id => { expect(walk("east-plaza", id)).toBeLessThan(2.5); });
  it.each(doors.map((d, i) => `door-${d.id}${i > 10 ? "-b1" : ""}`))("walks from the station to %s", id => { expect(walk("passage", id)).toBeLessThan(2.5); });
  it("lets riders board only while the doors are open", () => {
    for (const no of [15, 8, 7, 4]) {
      const t = trackNo(no), [x, z] = S.to(t.u - t.side * 3, t.wc + 2.5), side = S.to(t.side * 3.2, 0), o = S.to(0, 0);
      const board = () => { const p = { x, y: 1.1, z }; return nav.move(p, side[0] - o[0], side[1] - o[1])?.zone; };
      t.state.open = false; expect(board()).toBe("platform");
      t.state.open = true; expect(board()).toBe(`train-${no}`);
      t.state.open = false;
    }
  });
});
