// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
/** The South Gate hall reaches platforms 12 and 8 on foot; the two Yamanote tracks keep their own tests. */
import { describe, expect, it, vi } from "vitest";
import { BODY, Nav, type Spot } from "./nav.ts";
import { BELT, EXPLORER_SOUTH, HALF, HALL, S, SOUTH_PLATFORM_START, STAIR, WELL, Y, southApproach, southFlight, southTransfer, type SouthTrain } from "./plan.ts";

// Walking the real plan data is CPU-bound; a busy host runs it over ten times slower.
vi.setConfig({ testTimeout: 60_000 });

const { frame, du, dw } = EXPLORER_SOUTH;

/** The Explorer's south walk as the player walks it: approach, public hall, gates, paid hall and stairs. */
function southNav(standing: () => readonly SouthTrain[] = () => []) {
  const nav = new Nav();
  southApproach(nav, true, 0.5, EXPLORER_SOUTH);
  nav.slab("south-hall", "south", frame, HALL.u0, HALL.u1, HALL.w0, 152, Y.south);
  southTransfer(nav, 0.5, EXPLORER_SOUTH, standing);
  return nav;
}
const spot = (u: number, w: number, y: number): Spot => { const [x, z] = S.to(u, w); return { x, y, z }; };

/** Walk to (u, w) at height y with the player's own movement, with a floor under every step. */
function go(nav: Nav, p: Spot, u: number, w: number, y: number, reach = 0.02) {
  const [tx, tz] = S.to(u, w);
  let i = 0;
  for (; i < 4000; i++) {
    const d = Math.hypot(tx - p.x, tz - p.z);
    if (d <= reach) break;
    const k = Math.min(0.08, d) / d, bx = p.x, bz = p.z;
    expect(nav.move(p, (tx - p.x) * k, (tz - p.z) * k), `moved at ${u}, ${w}`).toBeTruthy();
    expect(nav.at(p.x, p.z, p.y), `floor at ${u}, ${w}`).toBeTruthy();
    expect(Math.hypot(p.x - bx, p.z - bz), `blocked on the way to ${u}, ${w}`).toBeGreaterThan(1e-4);
  }
  expect(i, `reach ${u}, ${w}`).toBeLessThan(4000);
  expect(Math.hypot(p.x - tx, p.y - y, p.z - tz), `${u}, ${w}`).toBeLessThan(0.03);
}

describe("South Gate hall to platforms 12 and 8", () => {
  // From the rail on the stair's west side to the divider against the escalator, one body clear.
  const usable = [WELL[0] + BODY, -1.5, -1.0, -0.5, (STAIR[1] + BELT[0]) / 2 - BODY];

  it.each([12, 8] as const)("walks from the hall through the gate to platform %i and back over the full stair width", no => {
    const nav = southNav(), { t, island, flight, doors } = southFlight(no), axis = island.u;
    const door = doors.findLast(w => w < flight.w0 - 1)!;
    for (const off of usable) {
      const p = spot(25 + du, 123 + dw, Y.south);
      const route: [number, number, number][] = [
        [25 + du, 102, Y.south],
        [axis - 1, 102, Y.south],
        [axis + off, flight.w1 + 0.3, Y.south],
        [axis + off, flight.w0 - 0.3, Y.platform],
        [axis + t.side * 2.6, door, Y.platform],
        [axis + off, flight.w0 - 0.3, Y.platform],
        [axis + off, flight.w1 + 0.3, Y.south],
        [axis - 1, 102, Y.south],
        [25 + du, 102, Y.south],
        [25 + du, 123 + dw, Y.south],
      ];
      for (const [u, w, y] of route) go(nav, p, u, w, y, 0.015);
    }
  });

  it("puts the six door places of track 12 on the open platform, each reachable on foot", () => {
    const nav = southNav(), { t, island, flight, doors } = southFlight(12), axis = island.u;
    const recorded = [57.41, 62.59, 67.53, 72.47, 77.41, 82.59], foot = flight.w0 - 0.3;
    expect(doors).toHaveLength(6);
    for (const [i, d] of doors.entries()) {
      expect(d, `door ${i}`).toBeCloseTo(recorded[i]!, 2);
      expect(d).toBeGreaterThanOrEqual(SOUTH_PLATFORM_START);
      expect(d).toBeLessThan(flight.w1);
      const [x, z] = S.to(axis + t.side * 2.6, d), f = nav.at(x, z, Y.platform), edge = axis + t.side * 2.6;
      expect(f?.floor.id, `door ${d}`).toBe("platform-12-11");
      expect(f?.y, `door ${d}`).toBeCloseTo(Y.platform, 6);
      const p = spot(axis - 1, foot, Y.platform);
      go(nav, p, edge, foot, Y.platform);
      go(nav, p, edge, d, Y.platform);
      go(nav, p, edge, foot, Y.platform);
      go(nav, p, axis - 1, foot, Y.platform);
    }
  });

  it.each([12, 8] as const)("keeps both platform edges of track %i closed with no train there, even with the E235 at 14 and 15", no => {
    const { t, island, flight } = southFlight(no), axis = island.u, id = `platform-${island.faces[0].no}-${island.faces[1].no}`;
    const ws = [SOUTH_PLATFORM_START + 0.5, 57.41, 60, 62.59, 65, 67.53, 70, 72.47, 75, 77.41, 80, 82.59, 85];
    for (const standing of [[], ["e235"]] as const) {
      const nav = southNav(() => standing), [ox, oz] = S.to(0, 0);
      for (const w of ws) for (const dir of [1, -1] as const) {
        // dir = t.side walks to this track's edge at 3.82; the other way to the far platform edge at HALF.
        const limit = (dir === t.side ? 3.82 : HALF) - BODY, [bx, bz] = S.to(dir, 0), ux = bx - ox, uz = bz - oz;
        const p = spot(axis + dir * 2.6, w, Y.platform);
        expect(nav.at(p.x, p.z, p.y)?.floor.id, `start ${w} ${dir}`).toBe(id);
        let across = 0;
        for (let i = 0; i < 20; i++) {
          expect(nav.move(p, ux * 0.1, uz * 0.1), `move ${w} ${dir}`).toBeTruthy();
          across = (S.from(p.x, p.z)[0] - axis) * dir;
          expect(across, `edge at w=${w}, dir=${dir}, standing=${standing}`).toBeLessThanOrEqual(limit + 0.02);
          expect(p.y, `floor at w=${w}, dir=${dir}`).toBeCloseTo(Y.platform, 6);
        }
        expect(across, `reaches the edge at w=${w}, dir=${dir}`).toBeGreaterThan(limit - 0.05);
        expect(nav.at(p.x, p.z, p.y)?.floor.id, `end floor ${w} ${dir} ${standing}`).toBe(id);
      }
    }
    expect(flight.w1).toBe(86);
  });

  it.each([12, 8] as const)("opens the platform edge of track %i at each of its six E233 doors and nowhere else", no => {
    const { t, island, flight, doors } = southFlight(no), axis = island.u, id = `platform-${island.faces[0].no}-${island.faces[1].no}`;
    const nav = southNav(() => ["e233"]), [ox, oz] = S.to(0, 0);
    const walk = (w: number, dir: 1 | -1, steps: number) => {
      const [bx, bz] = S.to(dir, 0), ux = bx - ox, uz = bz - oz, p = spot(axis + dir * 2.6, w, Y.platform);
      for (let i = 0; i < steps; i++) expect(nav.move(p, ux * 0.1, uz * 0.1), `move ${w} ${dir} ${i}`).toBeTruthy();
      return { across: (S.from(p.x, p.z)[0] - axis) * dir, floor: nav.at(p.x, p.z, p.y)?.floor.id, y: p.y, p };
    };
    expect(doors).toHaveLength(6);
    // Between the doors and beyond the ends the edge stays shut; so does the far platform edge.
    for (const w of [SOUTH_PLATFORM_START + 0.5, 60, 65.06, 70, 75, 80, 85]) for (const dir of [1, -1] as const) {
      const limit = (dir === t.side ? 3.82 : HALF) - BODY, { across, floor, y } = walk(w, dir, 20);
      expect(across, `closed edge w=${w} dir=${dir}`).toBeLessThanOrEqual(limit + 0.02);
      expect(across, `closed edge reaches w=${w} dir=${dir}`).toBeGreaterThan(limit - 0.05);
      expect(floor, `closed floor w=${w} dir=${dir}`).toBe(id);
      expect(y).toBeCloseTo(Y.platform, 6);
    }
    // At every E233 door a player walks from the platform into the car and back onto the same floor.
    for (const w of doors) {
      const inside = walk(w, t.side, 32);
      expect(inside.across, `into car at ${w}`).toBeGreaterThan(5.2);
      expect(inside.floor, `car floor at ${w}`).toBe(`train-${no}`);
      expect(inside.y).toBeCloseTo(Y.train, 6);
      for (let i = 0; i < 32; i++) {
        expect(nav.move(inside.p, -((S.to(t.side, 0)[0] - ox)) * 0.1, -((S.to(t.side, 0)[1] - oz)) * 0.1), `back ${w} ${i}`).toBeTruthy();
      }
      const across = (S.from(inside.p.x, inside.p.z)[0] - axis) * t.side;
      expect(across, `back to platform at ${w}`).toBeLessThan(2.8);
      expect(nav.at(inside.p.x, inside.p.z, inside.p.y)?.floor.id, `platform floor at ${w}`).toBe(id);
      expect(inside.p.y).toBeCloseTo(Y.platform, 6);
    }
    expect(flight.w1).toBe(86);
  });
});
