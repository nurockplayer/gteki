// @vitest-environment jsdom
// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { afterEach, describe, expect, it, vi } from "vitest";
import { parseStationFiles } from "@gteki/schema";
import { createRouter, type PolylinePoint, type RouteResult } from "@gteki/navigation";
import manifest from "../../../../stations/ikebukuro/gteki/station.json";
import graph from "../../../../stations/ikebukuro/gteki/graph.json";
import pois from "../../../../stations/ikebukuro/gteki/pois.json";
import tenants from "../../../../stations/ikebukuro/gteki/tenants.json";
import { navmeshPaths, previewBundle } from "../../../../stations/ikebukuro/gteki/scene.ts";
import type { Explorer } from "../explorer/explorer.ts";
import { centralTurns, turnAhead, turnText } from "./centralTurns.ts";
import { planCentralWalk, sunshineAquarium, sunshineFountain, sunshineWest, type CentralStop } from "./centralWalk.ts";
import { Exit35Walk } from "./exit35Walk.ts";

const parsed = parseStationFiles(manifest, graph, pois, tenants);
if (!parsed.ok) throw new Error(JSON.stringify(parsed.issues));
const bundle = await previewBundle(parsed.bundle), router = createRouter(bundle), nav = await navmeshPaths();
const plan = (id: string, back = false) => planCentralWalk(bundle, router, { fare: "ticketed", stepFree: false }, id, back, {
  navmeshRoutePaths: () => nav, connectorRoutePaths: () => new Map(), previewWalkLeg: (_start, path) => path.slice(),
})!;

type Mode = "walk" | "stairs" | "gate";
type XYZ = [number, number, number?];
function metersLeft(points: PolylinePoint[]) {
  const meters = points.map(() => 0);
  for (let i = points.length - 2; i >= 0; i--) {
    const a = points[i]!, b = points[i + 1]!;
    meters[i] = meters[i + 1]! + Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
  }
  return meters;
}
/** Legs of [mode, ...points]. Each continues from the last point of the one before. */
function turnsOf(...legs: [Mode, ...XYZ[]][]) {
  const points = legs.flatMap(([, ...path], stepIndex) => path.map(([x, y, z = 0], i): PolylinePoint =>
    ({ x, y, z, zKnown: true, floorId: "b1", stepIndex: stepIndex === 0 && i === 0 ? -1 : stepIndex })));
  const meters = metersLeft(points);
  return centralTurns(points, legs.map(([mode]) => ({ mode })), meters)
    .map(t => ({ side: t.side, walked: Math.round(meters[0]! - t.at), notice: Math.round(t.from - t.at) }));
}
const sides = (...path: XYZ[]) => turnsOf(["walk", ...path]).map(t => t.side);
const reversed = (path: XYZ[]) => path.slice().reverse();

describe("corners of a drawn line", () => {
  it("reads left and right in ENU, for every heading and both directions", () => {
    const right: XYZ[] = [[0, 0], [0, 20], [20, 20]];
    for (const quarter of [0, 1, 2, 3]) {
      const path = right.map(([x, y]): XYZ => quarter === 0 ? [x, y] : quarter === 1 ? [-y, x] : quarter === 2 ? [-x, -y] : [y, -x]);
      expect(sides(...path)).toEqual(["right"]);
      expect(sides(...reversed(path))).toEqual(["left"]);
    }
    expect(turnsOf(["walk", ...right])).toEqual([{ side: "right", walked: 20, notice: 20 }]);
  });

  it("finds one corner through jitter and repeated points", () => {
    const north = Array.from({ length: 60 }, (_, i): XYZ => [i % 2 ? .08 : -.08, i / 3]);
    const east = Array.from({ length: 60 }, (_, i): XYZ => [i / 3, 20 + (i % 2 ? .08 : -.08)]);
    const path = [...north, [0, 20], [0, 20], [0, 20], ...east] as XYZ[];
    expect(sides(...path)).toEqual(["right"]);
    expect(sides(...reversed(path))).toEqual(["left"]);
    // A rounded corner is still a single instruction.
    expect(sides([0, 0], [0, 18], [.6, 19.4], [2, 20], [20, 20])).toEqual(["right"]);
  });

  it("stays quiet on veers, sidesteps, dips, reversals and the opening pose", () => {
    const quiet: XYZ[][] = [
      [[0, 0], [0, 20], [10, 37]],                      // 30 degrees
      [[0, 0], [0, 15], [1.5, 15], [1.5, 30]],          // round a pillar
      [[0, 0], [20, 0], [24, -2], [44, 6]],             // dip to a graph node
      [[0, 0], [0, 20], [0, 0]],                        // there and back
      [[0, 0], [0, 20], [2.4, 20], [2.4, 0]],           // back alongside a stair
      [[0, 0], [1.5, 0], [1.5, 30]],                    // no walked line to turn from
    ];
    for (const path of quiet) {
      expect(sides(...path)).toEqual([]);
      expect(sides(...reversed(path))).toEqual([]);
    }
  });

  it("keeps both halves of a wide zigzag and never announces the second early", () => {
    expect(turnsOf(["walk", [0, 0], [0, 30], [6, 30], [6, 60]])).toEqual([
      { side: "right", walked: 30, notice: 25 }, { side: "left", walked: 36, notice: 6 },
    ]);
  });

  it("does not announce past stairs or gates, nor turns on a landing", () => {
    const flight: XYZ[] = [[0, 20], [6, 20, 3], [12, 20, 3], [12, 26, 6]];
    // Right onto the stairs, an unannounced landing, then a corner 10 m beyond the top.
    expect(turnsOf(["walk", [0, 0], [0, 20]], ["stairs", ...flight], ["walk", [12, 26, 6], [12, 36, 6], [30, 36, 6]])).toEqual([
      { side: "right", walked: 20, notice: 20 }, { side: "right", walked: 49, notice: 10 },
    ]);
    expect(turnsOf(["walk", [0, 0], [0, 10]], ["gate", [0, 10], [0, 14]], ["walk", [0, 14], [0, 20], [-20, 20]]))
      .toEqual([{ side: "left", walked: 20, notice: 6 }]);
  });

  it("says bear, not turn, for a bend of 35 to 45 degrees", () => {
    const turns = [{ side: "left" as const, at: 40, from: 65, slight: true }];
    expect(turnText(turns[0]!, 51, false)).toBe("Bear left in about 10 m ↖");
    expect(turnText(turns[0]!, 41, true)).toBe("ここを斜め左へ ↖");
    expect(turnText({ ...turns[0]!, side: "right" }, 41, false)).toBe("Bear right here ↗");
  });

  it("rounds the distance and drops the corner once reached", () => {
    const turns = [{ side: "left" as const, at: 40, from: 65 }];
    const text = (left: number, ja = false) => { const t = turnAhead(turns, left); return t && turnText(t, left, ja); };
    expect([66, 64, 51, 41, 40, 30].map(m => text(m))).toEqual([
      undefined, "Turn left in about 25 m ←", "Turn left in about 10 m ←", "Turn left here ←", undefined, undefined]);
    expect([51, 41].map(m => text(m, true))).toEqual(["約10m先を左に曲がる ←", "ここを左に曲がる ←"]);
  });
});

/** Corners of a real journey, with the place on the line where each happens. */
function corners(id: string, back = false) {
  const { points, route } = plan(id, back), meters = metersLeft(points);
  return centralTurns(points, route.steps, meters).map(t => {
    const i = meters.findIndex(m => m <= t.at + 1e-6), a = points[Math.max(0, i - 1)]!, b = points[i]!;
    const f = (t.at - meters[i]!) / (meters[i - 1]! - meters[i]! || 1);
    return { side: t.side, slight: t.slight, x: b.x + (a.x - b.x) * f, y: b.y + (a.y - b.y) * f };
  });
}

describe("corners from Central 2", () => {
  const near = (c: { side: string; x: number; y: number }, side: string, x: number, y: number) => {
    expect(c.side).toBe(side);
    expect(Math.hypot(c.x - x, c.y - y)).toBeLessThan(1);
  };
  it("turns right then left into the east passage, and the same coming back", () => {
    for (const [back, a, b] of [[false, [4.5, 63], [4.33, 56.5]], [true, [4.33, 56.5], [4.5, 63]]] as const) {
      const found = corners("exit-35", back).filter(c => !c.slight);
      expect(found).toHaveLength(2);
      near(found[0]!, "right", a[0], a[1]);
      near(found[1]!, "left", b[0], b[1]);
    }
  });
  it("keeps the four bearings at the actual choices on the way to 35 and back", () => {
    const forks = [["right", 46, 42], ["left", 60, 34], ["left", 92, 27], ["right", 131, 34.5]] as const;
    for (const back of [false, true]) {
      const found = corners("exit-35", back).filter(c => c.slight);
      expect(found).toHaveLength(forks.length);
      forks.forEach(([side, x, y], i) => {
        const reverse = side === "right" ? "left" : "right";
        near(found[back ? forks.length - 1 - i : i]!, back ? reverse : side, x, y);
      });
    }
  });
  it.each(["exit-27", "exit-34", "exit-42", "exit-43"])("keeps the shared forks in both directions for %s", id => {
    for (const back of [false, true]) {
      const found = corners(id, back);
      const fork = (x: number, y: number, side: string) => {
        const here = found.filter(c => Math.hypot(c.x - x, c.y - y) < 1);
        expect(here.map(c => c.side)).toEqual([side]);
      };
      fork(46, 42, back ? "left" : "right");
      fork(60, 34, back ? "right" : "left");
      if (id === "exit-34") fork(92, 27, back ? "right" : "left");
      if (id === "exit-42" || id === "exit-43") fork(92, 27, back ? "left" : "right");
    }
  });
  it("keeps the turn toward 36 and the direct walk to East Exit B1", () => {
    for (const back of [false, true]) {
      const to36 = corners("exit-36", back);
      expect(to36).toHaveLength(3);
      near(to36[back ? 0 : 2]!, back ? "left" : "right", 60, 34);
      expect(corners("east-exit-b1", back)).toHaveLength(2);
    }
  });
  it("turns left at the North Passage junction and right on the way back", () => {
    near(corners("north-passage")[2]!, "left", 46, 42);
    near(corners("north-passage", true)[0]!, "right", 46, 42);
  });
  it("turns right onto the platform 1 stairs, with no left or right for doubling back at the top", () => {
    const out = corners("jr-platform-1");
    expect(out).toHaveLength(1);
    near(out[0]!, "right", -55.1, 84);
  });
});

describe("the walk card", () => {
  afterEach(() => { document.body.replaceChildren(); vi.unstubAllGlobals(); });
  function mount(id: string, stop?: CentralStop, origin?: CentralStop) {
    const proceed = vi.fn();
    vi.stubGlobal("matchMedia", () => ({ matches: false }));
    const lang = { now: "en" as "en" | "ja" }, legs = { out: plan(id), back: plan(id, true) };
    const explorer = { currentMode: "walk", guidePaused: false, avatarEnu: legs.out.points[0]!, startGuide: vi.fn(),
      stopGuide: vi.fn(), clearRoute: vi.fn(), previewWalkLeg: (_: unknown, path: unknown[]) => path };
    const walk = new Exit35Walk(document.body, explorer as unknown as Explorer, legs.out, () => lang.now,
      back => back ? legs.back : legs.out, vi.fn(), vi.fn(), stop, vi.fn(), vi.fn(), origin, proceed);
    walk.open(false);
    /** Stand `walked` metres along a leg, `aside` metres north of it. */
    const at = (leg: { points: PolylinePoint[]; route: RouteResult }, walked: number, aside = 0) => {
      const meters = metersLeft(leg.points), left = Math.max(0, meters[0]! - walked);
      const i = Math.max(1, meters.findIndex(m => m <= left)), a = leg.points[i - 1]!, b = leg.points[i]!;
      const f = (left - meters[i]!) / (meters[i - 1]! - meters[i]! || 1), mix = (k: "x" | "y" | "z") => b[k] + (a[k] - b[k]) * f;
      explorer.avatarEnu = { ...b, x: mix("x"), y: mix("y") + aside, z: mix("z") };
      walk.update();
      return document.querySelector(".exit35-cue")!.textContent;
    };
    return { at, legs, lang, proceed, action: document.querySelector<HTMLButtonElement>(".exit35-action")!,
      onward: document.querySelector<HTMLButtonElement>(".exit35-onward")! };
  }
  /** Journey buttons in keyboard order. */
  const choices = () => [...document.querySelectorAll<HTMLButtonElement>(".exit35 button:not([hidden], .exit35-close)")]
    .map(b => b.textContent);
  const hall: CentralStop = { poiId: "north-passage", hall: true, label: { ja: "北通路", en: "North Passage" } };

  it("announces each corner ahead, clears it once passed, and works on the way back", () => {
    const { at, legs, lang, action } = mount("north-passage", hall);
    expect(at(legs.out, 1)).toBe("Turn right in about 20 m →");
    expect(at(legs.out, 11)).toBe("Turn right in about 10 m →");
    lang.now = "ja";
    expect(at(legs.out, 11)).toBe("約10m先を右に曲がる →");
    lang.now = "en";
    expect(at(legs.out, 20)).toBe("Turn right here →");
    expect(at(legs.out, 22)).toBe("Turn left in about 5 m ←");
    expect(at(legs.out, 29)).toBe("B1 · 北通路");
    expect(at(legs.out, 62)).toBe("Turn left in about 10 m ←");
    expect(at(legs.out, 1000)).toBe("Arrived on B1 · 北通路");
    action.click();
    expect(at(legs.back, 66)).toBe("Turn right in about 10 m →");
    expect(at(legs.back, 78)).toBe("Follow the highlighted path");
  });

  it.each(["en", "ja"] as const)("announces the next choice, never the column detour, in %s", locale => {
    const { at, legs, lang, action } = mount("exit-35");
    lang.now = locale;
    // Exit 35 is only an offer until the visitor asks for the guide.
    const cue = document.querySelector<HTMLElement>(".exit35-cue")!;
    expect(cue.hidden).toBe(true);
    action.click();
    expect(cue.hidden).toBe(false);
    const right = locale === "ja" ? "ここを斜め右へ ↗" : "Bear right here ↗";
    const left = locale === "ja" ? "ここを斜め左へ ↖" : "Bear left here ↖";
    expect(at(legs.out, 71)).toBe(right);
    expect(at(legs.out, 74)).toBe(locale === "ja" ? "約15m先を斜め左へ ↖" : "Bear left in about 15 m ↖");
    expect(at(legs.out, 87)).toBe(left);
    for (const m of [91.97, 92.75, 95.75]) expect(at(legs.out, m)).not.toMatch(/[↖↗←→]/);
    expect(at(legs.out, 121)).toBe(left);
    at(legs.out, 1000);
    action.click();
    expect(at(legs.back, 71.8)).toBe(right);
    expect(at(legs.back, 105.5)).toBe(right);
    expect(at(legs.back, 122.46)).toBe(left);
  });

  it("gives no side off the route or to someone walking back along it", () => {
    const { at, legs } = mount("north-passage", hall);
    expect(at(legs.out, 62)).toContain("Turn left");
    expect(at(legs.out, 62, 6)).toBe("Off route · retrace your steps");
    // Cutting across to a later part of the line and back is a detour, not walking backwards.
    expect(at(legs.out, 95, 6)).toBe("Off route · retrace your steps");
    expect(at(legs.out, 62)).toContain("Turn left");
    expect(at(legs.out, 58)).toBe("B1 · 北通路");
    expect(at(legs.out, 50)).toBe("B1 · 北通路");
    expect(at(legs.out, 52)).toBe("Turn left in about 20 m ←");
  });

  // The plaza card depends on its two stops, so any drawn line will do here.
  it("leads with the Aquarium on reaching Fountain Plaza, and only there", () => {
    const { at, legs, lang, proceed, action, onward } = mount("north-passage", sunshineFountain, sunshineWest);
    action.focus();
    at(legs.out, 1000);
    expect(choices()).toEqual(["Continue to Sunshine Aquarium →", "Back to West Entrance"]);
    expect(document.activeElement).toBe(action);
    onward.focus();
    const moves = new MutationObserver(() => {});
    moves.observe(action.parentElement!, { childList: true });
    lang.now = "ja";
    at(legs.out, 1000);
    expect(choices()).toEqual(["サンシャイン水族館入口へ →", "西入口に戻る"]);
    expect(moves.takeRecords()).toEqual([]);
    expect(document.activeElement).toBe(onward);
    lang.now = "en";
    onward.click();
    expect(proceed).toHaveBeenCalledExactlyOnceWith(sunshineAquarium);
    action.click();
    at(legs.back, 1000);
    expect(choices()).toEqual(["Visit Fountain Plaza again", "Back to the overpass"]);
  });

  it("leads with the West Entrance on returning to Fountain Plaza from the Aquarium", () => {
    const { at, legs, proceed, action, onward } = mount("north-passage", sunshineAquarium, sunshineFountain);
    at(legs.out, 1000);
    expect(choices()).toEqual(["Back to Fountain Plaza"]);
    action.click();
    at(legs.back, 1000);
    expect(choices()).toEqual(["Back to West Entrance", "Visit the Aquarium again"]);
    onward.click();
    expect(proceed).toHaveBeenCalledExactlyOnceWith(sunshineWest);
  });

  it("leaves the gate and stair cues in charge", () => {
    const { at, legs } = mount("jr-platform-1", { poiId: "jr-platform-1", label: { ja: "1番線", en: "Platform 1" } });
    const seen: string[] = [];
    for (let m = 0; m < 116; m += .5) {
      const cue = at(legs.out, m)!.replace(/ in about.*| here.*/, "");
      if (seen.at(-1) !== cue) seen.push(cue);
    }
    expect(seen).toEqual(["Follow the highlighted path", "JR gates · Ticket required", "Follow the highlighted path",
      "Turn right", "Take the stairs up ↑", "Follow the highlighted path", "Platform · Illustrative layout"]);
  });
});
