// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { beforeAll, describe, expect, it } from "vitest";
import rollout from "../../../../stations/shinjuku/data/depato-rollout.json";
import { GUIDE_REACH, Nav, type Spot } from "./nav.ts";
import { CAR, LINES, S, TRACKS, Y, buildNav, cabDepth, places, storeDoors, trackNo } from "./plan.ts";
import { cityBlocks } from "./city.ts";

const doors = storeDoors(rollout.stores), spots = new Map(places(doors).map(p => [p.id, p]));
let nav: Nav;
beforeAll(() => { nav = new Nav(); buildNav(nav, cityBlocks()); });

/** Walk a route with the player's own movement, not the planner's lattice. */
function walk(from: string, to: string, reach = 0.12, step = 0.2): number | null {
  const a = spots.get(from)!.at, b = spots.get(to)!.at, path = nav.route(S, a, b);
  if (!path) return null;
  const p: Spot = { ...a };
  for (const q of path.slice(1)) for (let i = 0; Math.hypot(q.x - p.x, q.z - p.z) > reach; i++) {
    if (i === 4000) return null;
    const d = Math.hypot(q.x - p.x, q.z - p.z), k = Math.min(step, d) / d;
    nav.move(p, (q.x - p.x) * k, (q.z - p.z) * k);
  }
  return Math.hypot(p.x - b.x, p.z - b.z) + Math.abs(p.y - b.y);
}

describe("grand Shinjuku plan", () => {
  it("walks across the public south hall to the outside of the JR gates", () => {
    const end = spots.get("south-meeting")!.at;
    expect(S.from(end.x, end.z)[1]).toBeGreaterThan(119);
    expect(walk("south-hall", "south-meeting", GUIDE_REACH)).toBeLessThan(1.5);
  });
  it("walks the south approach both ways between B1 and the public JR meeting point", () => {
    expect(walk("south-b1", "south-meeting", GUIDE_REACH)).toBeLessThan(1.5);
    expect(walk("south-meeting", "south-b1", GUIDE_REACH)).toBeLessThan(1.5);
  });
  it.each([139, 142])("walks the south approach through both climbs at w=%i without entering a gate", w => {
    const [x, z] = S.to(-81, w), p = { x, z, y: -5.4 };
    const seen = new Set<string>();
    for (let i = 0; i < 460; i++) {
      const f = nav.move(p, 0.2 * S.cos, -0.2 * S.sin);
      expect(f).toBeTruthy();
      seen.add(f!.id);
      if (f!.flow) expect(f!.flow[0]).toBeGreaterThan(0);
    }
    expect([...seen]).toEqual(["south-b1", "south-rise-1-" + (w === 139 ? "belt" : "stairs"), "south-landing",
      "south-rise-2-" + (w === 139 ? "belt" : "stairs"), "south-top", "south-short", "odakyu-front", "south-hall"]);
    expect(p.y).toBeCloseTo(7);
  });
  it("numbers sixteen tracks once each", () => {
    expect(TRACKS.map(t => t.no).sort((a, b) => a - b)).toEqual(Array.from({ length: 16 }, (_, i) => i + 1));
  });
  it.each(TRACKS.map(t => t.no))("walks from the east plaza through a gate to track %i and back", no => {
    expect(walk("east-plaza", `track-${no}`)).toBeLessThan(2.5);
    expect(walk(`track-${no}`, "south-gate")).toBeLessThan(2.5);
  });
  it.each(["west-plaza", "west-gate", "south-gate"])("walks from the east plaza to %s", id => { expect(walk("east-plaza", id)).toBeLessThan(2.5); });
  const added = ["door-shinjuku-marui-men", "door-takashimaya-shinjuku-south"];
  it("offers thirteen distinct street/deck doors and both B1 approaches", () => {
    const ids = places(doors).map(p => p.id).filter(id => id.startsWith("door-"));
    expect(ids.filter(id => id.endsWith("-b1")).sort()).toEqual(["door-keio-shinjuku-b1", "door-lumine-est-shinjuku-b1"]);
    expect(ids.filter(id => !id.endsWith("-b1")).sort()).toEqual([...rollout.stores.map(s => `door-${s.id}`), ...added].sort());
  });
  it.each(doors.map(d => `door-${d.id}${d.level === "B1" ? "-b1" : ""}`))("walks from the station to %s", id => { expect(walk("passage", id)).toBeLessThan(2.5); });
  it.each(added)("walks the guide from the east plaza to %s and back", id => {
    expect(spots.get(id)?.at.y).toBe(0);
    expect(walk("east-plaza", id, 0.35)).toBeLessThan(2.5);
    expect(walk(id, "east-plaza", 0.35)).toBeLessThan(2.5);
  });
  it.each(TRACKS.filter(t => t.dest).map(t => t.no))("faces an open door when choosing track %i on the map", no => {
    const t = trackNo(no), { at, face } = spots.get(`track-${no}`)!;
    const walkForward = () => {
      const p = { ...at };
      for (let i = 0; i < 16; i++) nav.move(p, -Math.sin(face) * 0.155, -Math.cos(face) * 0.155);
      return nav.at(p.x, p.z, p.y)?.floor.zone;
    };
    expect(walkForward()).toBe("platform");
    t.state.open = true;
    try { expect(walkForward()).toBe(`train-${no}`); }
    finally { t.state.open = false; }
  });

  it.each(TRACKS.filter(t => t.dest && cabDepth(t.line)).map(t => t.no))("keeps a passenger of the train at track %i out of both cabs", no => {
    const t = trackNo(no), half = (LINES[t.line].cars * CAR) / 2, cab = cabDepth(t.line);
    t.state.open = true;
    try {
      for (const e of [-1, 1]) {
        // Start in the aisle 2 m inside the cab wall and walk 4 m toward the end of the train.
        const wall = t.wc + e * (half - 0.25 - cab), [x, z] = S.to(t.u, wall - e * 2), p = { x, y: Y.train, z };
        expect(nav.at(p.x, p.z, p.y)?.floor.zone).toBe(`train-${no}`);
        const [tx, tz] = S.to(t.u, wall + e * 2), k = 0.1 / Math.hypot(tx - x, tz - z);
        for (let i = 0; i < 40; i++) nav.move(p, (tx - x) * k, (tz - z) * k);
        expect((S.from(p.x, p.z)[1] - wall) * e, `end ${e}`).toBeLessThan(0);
      }
    } finally { t.state.open = false; }
  });

  it("rounds the edge of the south deck on the walk to and from Lumine 2", () => {
    for (const from of ["passage", "east-plaza"]) {
      expect(walk(from, "door-lumine-2-shinjuku", GUIDE_REACH)).toBeLessThan(2.5);
      expect(walk("door-lumine-2-shinjuku", from, GUIDE_REACH)).toBeLessThan(2.5);
    }
  });
  it("walks from the east plaza to Lumine 2 at 60 Hz without stepping across a gap in the deck", () => {
    expect(walk("east-plaza", "door-lumine-2-shinjuku", GUIDE_REACH, 3.4 / 60)).toBeLessThan(2.5);
  });

  it("does not send the Lumine 2 guide through a train that can leave before the walker arrives", () => {
    const t = trackNo(8);
    t.state.open = true;
    try {
      const path = nav.route(S, spots.get("east-plaza")!.at, spots.get("door-lumine-2-shinjuku")!.at)!;
      t.state.open = false;
      expect(path.filter(p => !nav.at(p.x, p.z, p.y))).toEqual([]);
    } finally { t.state.open = false; }
  });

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
