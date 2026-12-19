// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { describe, expect, it } from "vitest";
import { Vector3 } from "three";
import { measure, where } from "./surveyMeasure.ts";
import { badgeSpots, pickBox, pickText, planOf, surveyPick } from "./surveyPinPlan.ts";

describe("surveyPick", () => {
  it("copies the pin or tape A/B once, frozen, and ignores later 3D changes", () => {
    const pin = new Vector3(12.5, 27.91, -430.25), a = new Vector3(1, 2, 3), b = new Vector3(4, 5, 6);
    const one = surveyPick(false, [a, b], pin)!;
    expect(one).toEqual({ tape: false, pts: [{ x: 12.5, y: 27.91, z: -430.25 }] });
    pin.set(0, 0, 0);
    expect(one.pts[0]).toEqual({ x: 12.5, y: 27.91, z: -430.25 });
    expect(Object.isFrozen(one.pts) && Object.isFrozen(one.pts[0])).toBe(true);
    expect(surveyPick(true, [a, b, pin], pin)!.pts).toEqual([{ x: 1, y: 2, z: 3 }, { x: 4, y: 5, z: 6 }]);
    expect(surveyPick(true, [a], null)!.pts).toHaveLength(1);
    expect([surveyPick(true, [], pin), surveyPick(false, [a], null), surveyPick(false, [], new Vector3(NaN, 0, 0))]).toEqual([null, null, null]);
  });
  it("projects E = x and N = −z exactly, as the 3D readout does", () => {
    const p = { x: -63.47, y: 28.1, z: -411.25 };
    expect(planOf(p)).toEqual([-63.47, 411.25]);
    expect(where(p, null)).toBe("E -63.5  N 411.3  TP 28.1 m");
  });
});

describe("plan layout", () => {
  it("frames the selection with world context", () => {
    expect(pickBox({ tape: false, pts: [{ x: 10, y: 0, z: -20 }] })).toEqual({ x0: -20, y0: -10, x1: 40, y1: 50 });
    const box = pickBox({ tape: true, pts: [{ x: 0, y: 0, z: 0 }, { x: 400, y: 0, z: -100 }] });
    expect(box).toEqual({ x0: -100, y0: -100, x1: 500, y1: 200 });
    expect(pickBox({ tape: false, pts: [{ x: 5, y: 0, z: -5 }] }, 0)).toEqual({ x0: 5, y0: 5, x1: 5, y1: 5 });
  });
  it("lifts badges above far marks and splits close or identical ones without moving the marks", () => {
    const far = [[100, 100], [200, 160]] as const;
    expect(badgeSpots(far)).toEqual([[100, 74], [200, 134]]);
    for (const pair of [[[150, 120], [150, 120]], [[150, 120], [158, 112]], [[158, 120], [150, 125]]] as const) {
      const before = JSON.stringify(pair), [a, b] = badgeSpots(pair);
      expect(JSON.stringify(pair)).toBe(before);
      expect(Math.hypot(b![0] - a![0], b![1] - a![1])).toBeGreaterThanOrEqual(22);
      for (const s of [a!, b!]) for (const m of pair) expect(Math.hypot(s[0] - m[0], s[1] - m[1])).toBeGreaterThan(11 + 4);
      expect(Math.sign(b![0] - a![0])).toBe(pair[1][0] >= pair[0][0] ? 1 : -1); // A keeps its side
    }
  });
});

describe("pickText", () => {
  it("reports the straight plan distance and TP change from surveyMeasure, never a route", () => {
    const a = { x: 0, y: 28, z: -410 }, b = { x: 30, y: 30.004, z: -450 }, m = measure(a, b);
    const en = pickText({ tape: true, pts: [a, b] }, "en"), ja = pickText({ tape: true, pts: [a, b] }, "ja");
    expect(m.plan).toBe(50);
    expect(en.ruler).toBe("Straight plan distance 50.00 m · TP change +2.00 m");
    expect(en.route).toMatch(/not a route/);
    expect(en.lines).toEqual([`A  ${where(a, null)}`, `B  ${where(b, null)}`]);
    expect(ja.ruler).toBe("直線距離（平面） 50.00 m · TP 差 +2.00 m");
    expect(ja.route).toContain("経路ではありません");
    expect(pickText({ tape: true, pts: [b, a] }, "en").ruler).toContain("TP change −2.00 m");
    expect(pickText({ tape: true, pts: [a, a] }, "en").ruler).toBe("Straight plan distance 0.00 m · TP change ±0.00 m");
  });
  it("gives a single pin its place, one fit action and no ruler", () => {
    const pin = pickText({ tape: false, pts: [{ x: 1, y: 27.9, z: -2 }] }, "ja");
    expect(pin).toMatchObject({ head: "3D で選んだ地点", lines: ["E 1.0  N 2.0  TP 27.9 m"], ruler: null, route: null, fit: "この地点を表示" });
    const half = pickText({ tape: true, pts: [{ x: 1, y: 27.9, z: -2 }] }, "en");
    expect(half).toMatchObject({ lines: ["A  E 1.0  N 2.0  TP 27.9 m"], ruler: null, fit: "Fit selection" });
    expect(half.note).toMatch(/No level or access/);
  });
});
