// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { describe, expect, it, vi } from "vitest";
import { compare, comparison, exitCode, parseList, checkRenderer, parts, recorder, resultRows } from "./perf-replay.mjs";

const list = { commits: ["main", "HEAD"], devices: ["desktop"], repeats: 3 };
const runs = (commit, scenario, values) => values.map((p95, i) => ({
  commit, scenario, device: "desktop", repeat: i + 1, segments: [{ name: "walk", metrics: { p95, heapMB: null } }],
}));

describe("perf-replay", () => {
  it("refuses an unknown scenario by name", () => {
    expect(() => parseList({ ...list, scenarios: ["movement", "teleport"] })).toThrow(/unknown scenario "teleport"/);
    expect(parseList({ ...list, scenarios: ["movement"] }).scenarios).toEqual(["movement"]);
  });

  it("takes the Ikebukuro walk and a list with one commit, and gives its numbers without a verdict", () => {
    const report = (commits) => {
      const plan = parseList({ ...list, commits, scenarios: ["movement-ikebukuro"] });
      const rows = resultRows(plan, commits.flatMap((c) => runs(c, "movement-ikebukuro", [18, 19, 20])));
      expect(rows.map((r) => r.status)).toEqual(commits.map(() => "ok"));
      return comparison(plan, rows, {});
    };
    expect(report(["main"])).toContain("| | main |\n|---|---:|\n| frame p95, ms | 19 (18–20) |\n");
    expect(report(["main", "HEAD"])).toContain("| | main | HEAD | against main |\n|---|---:|---:|---|\n| frame p95, ms | 19 (18–20) | 19 (18–20) | no clear difference |\n");
    expect(() => parseList({ ...list, commits: [] })).toThrow(/one or more commits/);
  });

  it.for(["recorder first", "game first"])("counts the first stair frame gap in the climb despite a late poll (%s)", async (order, { onTestFinished }) => {
    onTestFinished(() => vi.unstubAllGlobals());
    const queue = [];
    let distance;
    const guide = { steps: [0, 1, 1], pts: [{ y: 27 }, { y: 27 }, { y: 31 }], cum: [0, 10, 20], spans: [], routeNodes: ["c_g2", "x35"] };
    vi.stubGlobal("location", { protocol: "http:", search: "?qaTimeBand=morning" });
    vi.stubGlobal("document", { addEventListener() {} });
    vi.stubGlobal("window", { __gteki: { scanProbe: () => ({ explorer: { guide } }), guideControls: () => ({ speed: 2 }) } });
    vi.stubGlobal("PerformanceObserver", { supportedEntryTypes: [] });
    vi.stubGlobal("requestAnimationFrame", (cb) => queue.push(cb));
    const game = () => { guide.s = distance; requestAnimationFrame(game); };
    if (order === "game first") requestAnimationFrame(game);
    recorder();
    if (order === "recorder first") requestAnimationFrame(game);
    const page = { evaluate: (f, arg) => f(arg), waitForFunction: async (f, arg) => expect(f(arg)).toBe(true) };
    const walk = parts({ page, cdp: { send: async () => ({ usedSize: 0 }) }, size: { stepMs: 1000 } }, true);
    const frame = (t, s) => { distance = s; for (const callback of queue.splice(0)) callback(t); };
    frame(952, 5);
    await walk.begin("B1");
    window.__replay.guide();
    frame(968, 6); frame(984, 8); frame(1000, 9.9);
    frame(1280, 10); frame(1296, 10.1);
    await walk.begin("stairs", window.__replay.guide().climbFrom);
    frame(1312, 10.2); frame(1328, 10.3); frame(1344, 10.4);
    await walk.begin("end");
    const [b1, stairs] = await walk.segments();
    expect([b1.metrics.max, stairs.metrics.max]).toEqual([16, 280]);
    expect(stairs.raw.frames[0][0]).toBe(280);
  });

  it("refuses a software renderer without --trial", () => {
    const software = "ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)";
    expect(() => checkRenderer(software, false)).toThrow(/software renderer/);
    expect(checkRenderer(software, true)).toBe("trial: not for judging");
  });

  it("marks a scenario a commit cannot run as missing and exits non-zero", () => {
    const plan = parseList({ ...list, scenarios: ["movement", "station-menu"] });
    const all = plan.commits.flatMap((c) => plan.scenarios.flatMap((s) => runs(c.label, s, [18, 19, 20])));
    expect(exitCode(resultRows(plan, all))).toBe(0);
    const failed = { commit: "HEAD", scenario: "station-menu", device: "desktop", repeat: 1, reason: "no station menu" };
    const rows = resultRows(plan, [...all.filter((r) => r.commit !== "HEAD" || r.scenario !== "station-menu"), failed]);
    expect(rows).toHaveLength(4);
    expect(rows.filter((r) => r.status === "missing")).toMatchObject([{ commit: "HEAD", scenario: "station-menu", reason: expect.stringContaining("no station menu") }]);
    expect(exitCode(rows)).not.toBe(0);
  });

  it("reads a metric the browser did not give as unavailable, not as 0", () => {
    const [row] = resultRows(parseList({ ...list, scenarios: ["movement"] }), runs("main", "movement", [18, 19, 20]));
    expect(row.segments.walk).toEqual({ p95: { mid: 19, min: 18, max: 20, runs: 3 }, heapMB: "unavailable" });
  });

  it("calls a change inside the spread no clear difference, and a clear one better or worse", () => {
    const metric = (...values) => {
      const plan = parseList({ ...list, scenarios: ["movement"] });
      return resultRows(plan, runs("main", "movement", values))[0].segments.walk.p95;
    };
    const main = metric(18, 20, 23);
    expect(compare(main, metric(19, 23, 24))).toBe("no clear difference");
    expect(compare(main, metric(30, 31, 33))).toBe("worse");
    expect(compare(metric(30, 31, 33), main)).toBe("better");
    expect(compare(main, "unavailable")).toBe("unavailable");
  });
});
