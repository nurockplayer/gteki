// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { beforeAll, describe, expect, it, vi } from "vitest";
import rollout from "../../../../stations/shinjuku/data/depato-rollout.json";
import odakyu from "../../../../stations/shinjuku/data/rail/odakyu.json";
import { positions } from "../../../../stations/shinjuku/data/rail/positions.ts";
import surface from "../../../../stations/shinjuku/data/surface.json";
import { GUIDE_REACH, Nav, inside, type P2, type Spot } from "./nav.ts";
import { AREAS, CAR, EXPLORER_SOUTH, GATES, GRAND_SOUTH, HALF, HALL, LINES, S, SOUTH_PLATFORM_START, SOUTH_TRACKS, STAIR, TRACKS, Y, buildNav, cabDepth, carCentres, doorOffsets, places, southApproach, southFlight, southTransfer, southTurn, storeDoors, streetNav, trackNo } from "./plan.ts";
import { cityBlocks } from "./city.ts";

const doors = storeDoors(rollout.stores), spots = new Map(places(doors).map(p => [p.id, p]));
let nav: Nav;
// The walks are CPU-bound and bounded by steps; a busy host runs them over ten times slower.
vi.setConfig({ testTimeout: 60_000 });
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
    const [x, z] = S.to(-81, w), p = { x, z, y: -4.4 };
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
  it("puts B1 and both of its gates where P1 measured them", () => {
    for (const id of ["west", "east"] as const) {
      const g = GATES.find(g => g.id === id)!, [e, n] = positions.find(p => p.id === `jr-${id}-gate`)!.enu!, [x, z] = S.to((g.u0 + g.u1) / 2, g.w);
      expect(Math.hypot(x - e, -z - n), id).toBeLessThanOrEqual(0.5);
      expect(Math.abs(nav.at(x + S.cos / 2, z - S.sin / 2, Y.b1)!.floor.c + 4.4), id).toBeLessThanOrEqual(0.05);
    }
    expect(Y.b1Ceil - Y.b1).toBeGreaterThanOrEqual(2.9);
  });
  it("builds each area on its own, and the areas add up to the station", () => {
    const alone = (build: (nav: Nav) => void) => { const n = new Nav(); build(n); return n; };
    const whole = alone(n => buildNav(n, [])), street = alone(n => streetNav(n, [])), parts = AREAS.map(a => alone(a.nav));
    for (const [i, p] of parts.entries()) expect(p.floors.length * p.walls.length, AREAS[i]!.id).toBeGreaterThan(0);
    const ids = [...parts, street].flatMap(p => p.floors.map(f => f.id)).sort();
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toEqual(whole.floors.map(f => f.id).sort());
    expect([...parts, street].reduce((n, p) => n + p.walls.length, 0)).toBe(whole.walls.length);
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
  it("blocks the seven locker fronts but leaves the B1 aisle clear beside Keio", () => {
    for (let i = 0; i < 7; i++) {
      const u = -98.6 + i * 1.52;
      expect(nav.clear(...S.to(u, -36.76), Y.b1)).toBe(false);
      expect(nav.clear(...S.to(u, -37.76), Y.b1)).toBe(true);
    }
  });
  it.each(doors.map(d => `door-${d.id}${d.level === "B1" ? "-b1" : ""}`))("walks from the station to %s", id => { expect(walk("passage", id)).toBeLessThan(2.5); });
  it.each(added)("walks the guide from the east plaza to %s and back", id => {
    expect(spots.get(id)?.at.y).toBe(0);
    expect(walk("east-plaza", id, 0.35)).toBeLessThan(2.5);
    expect(walk(id, "east-plaza", 0.35)).toBeLessThan(2.5);
  });
  it.each(TRACKS.map(t => t.no))("faces an open door when choosing track %i on the map", no => {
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

  it.each(TRACKS.filter(t => cabDepth(t.line)).map(t => t.no))("keeps a passenger of the train at track %i out of both cabs", no => {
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
    for (const { no } of TRACKS) {
      const t = trackNo(no), door = carCentres(t)[1]! + doorOffsets(t.line)[0]!, [x, z] = S.to(t.u - t.side * 3, door), side = S.to(t.side * 3.2, 0), o = S.to(0, 0);
      const board = () => { const p = { x, y: 1.1, z }; return nav.move(p, side[0] - o[0], side[1] - o[1])?.zone; };
      t.state.open = false; expect(board()).toBe("platform");
      t.state.open = true; expect(board()).toBe(`train-${no}`);
      t.state.open = false;
    }
  });
});

describe("the south hall at its recorded place", () => {
  const { frame, runs, du, dw } = EXPLORER_SOUTH;
  const enu = (id: string) => positions.find(p => p.id === id)!.enu!;
  const heightAt = (u: number) => { const r = runs.find(r => u <= r.b)!; return r.low + (r.high - r.low) * (u - r.a) / (r.b - r.a); };

  it("puts both South Gates where positions.ts records them and climbs no steeper than 27 degrees", () => {
    const g = GATES[2];
    for (const [id, u, w] of [["jr-south-gate", (g.u0 + g.u1) / 2, g.w], ["odakyu-south-gate", -14.5, 132]] as const) {
      const [x, z] = frame.to(u, w), [e, n, y] = enu(id);
      expect(Math.hypot(x - e, -z - n), id).toBeLessThanOrEqual(0.01);
      expect(y).toBe(Y.south);
    }
    expect(runs[0]!.low).toBe(-7.8);
    for (const r of runs.slice(0, 4)) expect(Math.atan2(r.high - r.low, r.b - r.a) * 180 / Math.PI).toBeLessThanOrEqual(27);
  });

  it("clears every Odakyu platform by 2.5 m of height", () => {
    const over = new Set<number>();
    for (let u = -86.75; u < HALL.u0; u += 0.5) for (let w = 137.25; w < 143; w += 0.5) {
      const [x, z] = frame.to(u, w);
      for (const p of odakyu.platforms) {
        const [[x0, y0], [x1, y1]] = p.centerline as [[number, number], [number, number]], L = Math.hypot(x1 - x0, y1 - y0);
        const along = ((x - x0) * (x1 - x0) + (-z - y0) * (y1 - y0)) / L, off = ((x - x0) * (y1 - y0) - (-z - y0) * (x1 - x0)) / L;
        if (along < 0 || along > L || Math.abs(off) > p.width_m / 2) continue;
        over.add(p.number);
        expect(Math.abs(heightAt(u) - odakyu.levels.find(l => l.id === p.level)!.z_m), `platform ${p.number}`).toBeGreaterThanOrEqual(2.5);
      }
    }
    expect(over.size).toBe(9);
  });

  it.each([[14, "4712e66f"], [15, "b1a6073a"]] as const)("keeps the deck of track %i under its surveyed canopy", (no, canopy) => {
    const { island, flight } = southFlight(no), [e, n] = enu(`jr-platform-${no}`);
    const ring = surface.buildings.find(b => b.id.startsWith(`bldg_${canopy}`))!.rings[0]!.map(([x, y]) => S.from(x!, -y!) as P2);
    let all = 0, under = 0;
    for (let u = island.u - HALF + 0.25; u < island.u + HALF; u += 0.5) for (let w = SOUTH_PLATFORM_START + 0.25; w < flight.w1; w += 0.5) {
      all++; if (inside(ring, u, w)) under++;
    }
    expect(under / all).toBeGreaterThanOrEqual(0.95);
    const [u, w] = S.from(e, -n), across: number[] = [];
    expect(Math.abs(u - island.u)).toBeLessThan(0.01);
    for (let x = u - 12; x <= u + 12; x += 0.01) if (inside(ring, x, w)) across.push(x);
    const residual = Math.abs((across[0]! + across.at(-1)!) / 2 - u);
    expect(residual).toBeCloseTo((positions.find(p => p.id === `jr-platform-${no}`) as { residualM: number }).residualM, 1);
  });

  it("points straight on for 14 and left for 15, and left for both in Grand", () => {
    expect(SOUTH_TRACKS.map(no => southTurn(no, EXPLORER_SOUTH))).toEqual(["↑", "←"]);
    expect(SOUTH_TRACKS.map(no => southTurn(no, GRAND_SOUTH))).toEqual(["←", "←"]);
  });

  it.each(SOUTH_TRACKS)("walks from the E27 floor height through the hall and gates to a door on track %i", no => {
    const nav = new Nav();
    southApproach(nav, true, 0.5, EXPLORER_SOUTH);
    nav.slab("south-hall", "south", frame, HALL.u0, HALL.u1, HALL.w0, 152, Y.south);
    southTransfer(nav, 0.5, EXPLORER_SOUTH);
    const { t, island, flight, doors } = southFlight(no), stair = island.u + (STAIR[0] + STAIR[1]) / 2, door = doors.findLast(w => w < flight.w0 - 1)!;
    const [x, z] = frame.to(-86, 141.5), p: Spot = { x, z, y: -7.8 };
    const walk = (u: number, w: number, y: number) => {
      const [tx, tz] = S.to(u, w), n = Math.ceil(Math.hypot(tx - p.x, tz - p.z) / 0.08), dx = (tx - p.x) / n, dz = (tz - p.z) / n;
      for (let i = 0; i < n; i++) nav.move(p, dx, dz);
      expect(Math.hypot(p.x - tx, p.y - y, p.z - tz), `${u}, ${w}`).toBeLessThan(0.01);
    };
    walk(25 + du, 141.5 + dw, Y.south);
    walk(25 + du, 123 + dw, Y.south);
    walk(25 + du, 102, Y.south);
    walk(stair, 102, Y.south);
    walk(stair, flight.w1, flight.y1);
    walk(stair, flight.w0, flight.y0);
    walk(stair, door, Y.platform);
    walk(island.u + t.side * 2.6, door, Y.platform);
  });
});
