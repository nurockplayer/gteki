// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { describe, expect, it, vi } from "vitest";
import sceneQuality, { signProblems, routeProblems, exitStatus } from "./scene-quality.mjs";

const rect = { x0: 10, y0: 20, x1: 90, y1: 40 };
const sign = { inFrame: true, frontFacing: true, occluded: "none", coveredByChip: false, nameRect: rect };
const ids = ["jr-central-gate-2", "exit-20a"];
const route = { from: ids[0], to: ids[1], panel: "open", labels: ids.map(id => ({ id, hits: 5, inFrame: true })) };

describe("scene quality on the ordinary station page", () => {
  it("requires the actual sign and a visible front face", () => {
    expect(signProblems(null, [])).toEqual(["missing sign"]);
    expect(signProblems(sign, [])).toEqual([]);
    expect(signProblems({ ...sign, inFrame: false, nameRect: null }, [])).toContain("out of frame");
    expect(signProblems({ ...sign, frontFacing: false, occluded: "wall", coveredByChip: true }, [])).toEqual(
      ["back facing", "occluded: wall", "covered by label"]);
  });
  it("detects a control over just the arrow but allows edge contact", () => {
    const edge = { ...rect, x0: 90, x1: 100, name: "preview" };
    expect(signProblems(sign, [edge])).toEqual([]);
    expect(signProblems(sign, [{ ...edge, x0: 89 }])).toEqual(["covered by preview"]);
  });
  it("requires both requested endpoints, search state and five hits per marker", () => {
    expect(routeProblems(route, ids, "open")).toEqual([]);
    expect(routeProblems({ ...route, labels: [{ ...route.labels[1], hits: 4 }] }, ids, "folded"))
      .toEqual(["expected folded search", "jr-central-gate-2 missing", "exit-20a 4/5 hits"]);
    expect(routeProblems(route, [...ids].reverse(), "open")).toContain("wrong route");
    expect(routeProblems({ ...route, labels: route.labels.map(l => ({ ...l, inFrame: false })) }, ids, "open"))
      .toContain("exit-20a out of frame");
  });
  it("distinguishes product findings from incomplete evidence", () => {
    expect(exitStatus([{ status: "pass" }])).toBe(0);
    expect(exitStatus([{ status: "fail" }])).toBe(1);
    expect(exitStatus([{ status: "fail" }, { status: "error" }])).toBe(2);
    expect(exitStatus([])).toBe(2);
  });
});

import { settle } from "./commit-run.mjs";

it("reports the last settle sample when frames stall", async () => {
  vi.useFakeTimers();
  try {
    const page = { evaluate: async () => ({ key: "1/2/3/loaded", fonts: "loaded", frames: 17 }) };
    const rejection = expect(settle(page, new Set(), true)).rejects.toMatchObject({
      snapshot: { key: "1/2/3/loaded", fonts: "loaded", framesSinceReset: 0, openRequests: 0,
        resetReason: "key", resetMs: 0 },
    });
    await vi.advanceTimersByTimeAsync(0);
    vi.setSystemTime(Date.now() + 419_750);
    await Promise.all([rejection, vi.advanceTimersByTimeAsync(250)]);
  } finally { vi.useRealTimers(); }
});

it("keeps sign findings when the screenshot fails", async () => {
  vi.useFakeTimers();
  try {
    let frames = 0;
    const page = {
      setDefaultTimeout() {}, on() {}, addInitScript() {}, exposeFunction() {},
      goto: async () => ({ ok: () => true }), waitForFunction() {},
      evaluate: async (fn, target) => target ? { sign: null, controls: [] }
        : frames <= 8 ? { key: "stable", fonts: "loaded", frames: frames++ } : "high",
      screenshot: async () => { throw new Error("screenshot timeout"); },
    };
    const browser = { newContext: async () => ({ newPage: async () => page, close() {} }) };
    const run = { url: "https://gteki.pages.dev/", rows: [] };
    const result = sceneQuality.capture(browser, run, ".", { id: "ikebukuro", station: "ikebukuro", sign: "gate" }, "desktop");
    await vi.advanceTimersByTimeAsync(2000);
    await result;
    expect(run.rows[0]).toMatchObject({ status: "error", problems: ["missing sign"],
      captureError: { stage: "screenshot", message: "screenshot timeout" } });
  } finally { vi.useRealTimers(); }
});
