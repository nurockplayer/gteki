// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
/** The South Gate hall reaches platforms 12 and 8 on foot; the two Yamanote tracks keep their own tests. */
import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";
import { Kit } from "./kit.ts";
import { BODY, Nav, type Spot } from "./nav.ts";
import { BELT, EXPLORER_SOUTH, HALF, HALL, S, SOUTH_PLATFORM_START, STAIR, WELL, Y, southApproach, southFlight, southTransfer, type SouthTrain } from "./plan.ts";
import { buildSouthHall } from "./station.ts";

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

/** One sign face the South hall builder emits, in plan (u, y, w), with the text it draws. */
interface HallFace { key: string; w: number; h: number; texts: string[]; centre: [number, number, number]; normal: [number, number, number]; corners: [number, number, number][] }
/** A ceiling-hung board: its front and back face, and the box they span in plan (u, y, w). */
interface HallBoard { key: string; faces: HallFace[]; u: [number, number]; y: [number, number]; w: [number, number] }

let hallCache: HallBoard[] | null = null;
/** Build the Explorer's South hall once, recording every sign face instead of painting a canvas. */
function hangingBoards(): HallBoard[] {
  if (hallCache) return hallCache;
  const faces: HallFace[] = [];
  const toPlan = (p: THREE.Vector3): [number, number, number] => { const [u, w] = S.from(p.x, p.z); return [u, p.y, w]; };
  const dirPlan = (v: THREE.Vector3): [number, number, number] => [v.x * S.cos - v.z * S.sin, v.y, v.x * S.sin + v.z * S.cos];
  const spy = vi.spyOn(Kit.prototype, "sign").mockImplementation(function (this: Kit, x, y, z, w, h, ry, key, draw, o = {}) {
    const m = new THREE.Matrix4().multiplyMatrices(this.top, new THREE.Matrix4().compose(
      new THREE.Vector3(x, y, z),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(o.pitch ?? 0, ry, 0, "YXZ")),
      new THREE.Vector3(w, h, 1)));
    const texts: string[] = [];
    const ctx: unknown = new Proxy(function () {}, { get: (_, k) => k === "measureText" ? () => ({ width: 10 })
      : k === "createLinearGradient" || k === "createRadialGradient" ? () => ({ addColorStop() {} })
      : k === "fillText" ? (s: string) => { texts.push(String(s)); } : () => undefined, apply: () => undefined, set: () => true });
    draw(ctx as never, 1000, 1000 * h / w);
    const at = (px: number, py: number, pz: number) => toPlan(new THREE.Vector3(px, py, pz).applyMatrix4(m));
    faces.push({ key, w, h, texts, centre: at(0, 0, 0), normal: dirPlan(new THREE.Vector3(0, 0, 1).transformDirection(m)),
      corners: [at(-.5, -.5, 0), at(.5, -.5, 0), at(.5, .5, 0), at(-.5, .5, 0)] });
  });
  try { buildSouthHall(1, EXPLORER_SOUTH, null); } finally { spy.mockRestore(); }
  // A hanging board draws its front at local z +0.074 and its back at -0.074, facing the other way.
  const used = new Set<number>(), boards: HallBoard[] = [];
  for (let i = 0; i < faces.length; i++) {
    if (used.has(i)) continue;
    const a = faces[i]!;
    const j = faces.findIndex((b, k) => k !== i && !used.has(k) && Math.abs(b.w - a.w) < 1e-6 && Math.abs(b.h - a.h) < 1e-6 &&
      a.normal[0] * b.normal[0] + a.normal[1] * b.normal[1] + a.normal[2] * b.normal[2] < -0.999 &&
      (b.centre[0] - a.centre[0] + 0.148 * a.normal[0]) ** 2 + (b.centre[1] - a.centre[1] + 0.148 * a.normal[1]) ** 2 + (b.centre[2] - a.centre[2] + 0.148 * a.normal[2]) ** 2 < 1e-6);
    if (j < 0) continue;
    used.add(i); used.add(j);
    const both = [a, faces[j]!], pts = both.flatMap(f => f.corners), box = (k: number): [number, number] => [Math.min(...pts.map(p => p[k]!)), Math.max(...pts.map(p => p[k]!))];
    boards.push({ key: a.key, faces: both, u: box(0), y: box(1), w: box(2) });
  }
  return (hallCache = boards);
}

describe("South hall boards for platform 15", () => {
  // Where a stair flight lands its player at the top, in plan (u, w).
  const head = (no: 8 | 12 | 15) => {
    const { island, flight } = southFlight(no);
    return { u: island.u + (STAIR[0] + STAIR[1]) / 2, w: flight.w1 };
  };

  it.each([12, 8] as const)("shows a platform 15 board from the top of the %i stairs with the turn toward 15", no => {
    const boards = hangingBoards(), at = head(no), to15 = head(15), t15 = southFlight(15).t;
    // Facing +w at the stair head, the player's right hand points west (−u), toward platform 15.
    const facing = [0, 1] as const, right = [-1, 0] as const;
    const du = to15.u - at.u, dw = to15.w - at.w;
    const along = du * facing[0] + dw * facing[1], side = du * right[0] + dw * right[1];
    const arrow = along > Math.abs(side) ? "↑" : side > 0 ? "→" : "←";
    // The board ahead faces the stair head (−w) and spans the stair's width; the nearest one naming 15 is its board.
    const facingHead = (b: HallBoard) => b.faces.find(f => f.normal[2] < -0.9 && Math.abs(f.normal[0]) < 0.1 && f.texts.includes(t15.ja));
    const ahead = boards.filter(b => { const f = facingHead(b); return f && f.centre[2] > at.w && b.u[0] <= at.u && at.u <= b.u[1]; })
      .sort((a, b) => a.w[0] - b.w[0]);
    expect(ahead.length, "a platform 15 board ahead of the stair head").toBeGreaterThan(0);
    expect(facingHead(ahead[0]!)!.texts.slice(0, 4), "the 15 board's arrow, line and name").toEqual([arrow, "15", t15.ja, t15.en]);
  });

  it("hangs no two boards in the hall that touch, cross or hide one another", () => {
    const inHall = hangingBoards().filter(b => b.y[1] > Y.south && b.y[0] < Y.southCeil && b.w[1] > 85 && b.w[0] < 116 && b.u[1] > -45 && b.u[0] < 45);
    // The down boards (w 88), the 15 boards at the stair heads and on the way west, the turn boards and the gate board.
    expect(inHall.map(b => b.key)).toEqual(expect.arrayContaining(["down-4", "turn-8", "p15-8"]));
    const cross: string[] = [];
    for (let i = 0; i < inHall.length; i++) for (let j = i + 1; j < inHall.length; j++) {
      const a = inHall[i]!, b = inHall[j]!;
      const overlap = (Math.min(a.u[1], b.u[1]) - Math.max(a.u[0], b.u[0]) > 1e-6
        && Math.min(a.y[1], b.y[1]) - Math.max(a.y[0], b.y[0]) > 1e-6
        && Math.min(a.w[1], b.w[1]) - Math.max(a.w[0], b.w[0]) > 1e-6);
      if (overlap) cross.push(`${a.key} × ${b.key} in u ${Math.max(a.u[0], b.u[0]).toFixed(2)}, w ${Math.max(a.w[0], b.w[0]).toFixed(2)}`);
    }
    expect(cross).toEqual([]);
  });

  it("exposes protectOnly panels for the five Track 15 boards so desktop Explorer shifts them below the top bar (#2869)", async () => {
    const ctx: unknown = new Proxy(function () {}, { get: (_, k) => (k === "then" ? undefined : ctx), apply: () => ctx, set: () => true });
    vi.stubGlobal("document", { createElement: () => ({ getContext: () => ctx, width: 1, height: 1 }) });
    try {
      const { Explorer } = await import("../explorer/explorer.ts");
      const hall = buildSouthHall(1, EXPLORER_SOUTH, null);
      const scene = new THREE.Scene();
      scene.add(hall);
      hall.updateMatrixWorld(true);
      const panels: THREE.Object3D[] = [];
      hall.traverse(o => { if (o.userData.gteki_identity?.protectOnly) panels.push(o); });
      expect(panels).toHaveLength(10);

      // Stand at the top of platform 12 stairs at the follow camera's height and downward pitch, where p15-12 sits behind the top bar.
      const at = head(12), [cx, cz] = S.to(at.u, at.w), [tx, tz] = S.to(at.u, 92);
      const camera = new THREE.PerspectiveCamera(55, 1440 / 900, 0.1, 200);
      camera.position.set(cx, Y.south + 0.9, cz);
      camera.lookAt(tx, Y.south + 0.1, tz);
      camera.updateMatrixWorld(true);
      const explorer = Object.assign(Object.create(Explorer.prototype), {
        scene, camera, mode: "walk", viewSize: { w: 1440, h: 900 },
        host: { parentElement: { style: { getPropertyValue: (k: string) => k === "--topbar-bottom" ? "72" : "" } } },
        platformPanels: [], southPlatformPanels: panels, panelShift: 0, declutterDirty: false,
      });
      explorer.clearPlatformPanels();
      expect(explorer.panelShift).toBeGreaterThan(0);
      // Hidden hall (player away from South walk) does not shift the camera.
      hall.visible = false;
      explorer.clearPlatformPanels();
      expect(explorer.panelShift).toBe(0);
      // Detached hall (after clearRoute disposes the walk) does not shift even if left visible.
      hall.visible = true;
      scene.remove(hall);
      explorer.clearPlatformPanels();
      expect(explorer.panelShift).toBe(0);
    } finally { vi.unstubAllGlobals(); }
  });
});
