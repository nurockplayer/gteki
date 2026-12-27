// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { describe, expect, it } from "vitest";
import { compare, comparison, exitCode, parseList, checkRenderer, resultRows } from "./perf-replay.mjs";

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
