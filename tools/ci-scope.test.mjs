// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { DRAFT, GRAND, ROWS, WAITING, countWaiting, decideScope, needsFullRun, pickRun, runsExtra, runsStoreAtlas, verdict } from "./ci-scope.mjs";

const EVERYTHING = { full: true, golden: true, ikebukuro: true, shinjuku: true, grand: true };
/** The full set on a PR to main that leaves the grand page alone. */
const FULL = { ...EVERYTHING, grand: false };
const NOTHING = { full: false, golden: false, ikebukuro: false, shinjuku: false, grand: false };
const GOLDEN_ONLY = { ...FULL, full: false };

/** A ready PR to main from this repository; `files` are names or [new name, old name] for a rename. */
function pr(files, more = {}) {
  const list = files.map((file) => ({ filename: [file].flat()[0], previous_filename: [file].flat()[1] }));
  return decideScope({ event: "pull_request", base: "main", draft: false, fork: false, labels: [], files: list, changedFiles: list.length, ...more });
}
const APP = "apps/web/src/main.ts";

describe("which browser jobs run", () => {
  it("runs everything on the daily and the manual run", () => {
    expect(decideScope({ event: "schedule" })).toEqual(EVERYTHING);
    expect(decideScope({ event: "workflow_dispatch" })).toEqual(EVERYTHING);
  });

  it("runs only the golden cameras on a draft, and everything once it carries full-ci", () => {
    expect(pr([APP], { draft: true })).toEqual(GOLDEN_ONLY);
    expect(pr([APP], { draft: true, labels: ["bug"] })).toEqual(GOLDEN_ONLY);
    expect(pr([APP], { draft: true, labels: ["bug", "full-ci"] })).toEqual(FULL);
  });

  it("runs everything on a fork's draft, whose token could not start the full set later", () => {
    expect(pr([APP], { draft: true, fork: true })).toEqual(FULL);
  });

  it("runs everything on a ready PR with app code or a workflow change", () => {
    expect(pr([APP])).toEqual(FULL);
    expect(pr([".github/workflows/e2e-smoke.yml"])).toEqual(FULL);
    expect(pr([".github/workflows/e2e-full-start.yml"])).toEqual(FULL);
  });

  it.each([
    ["docs", ["docs/ci-limits.md", "docs/map/INDEX.md"]],
    ["agent files and licence texts", [".claude/skills/blender-core/SKILL.md", "LICENSES/MIT.txt"]],
    ["unit tests (#2014, #2054)", ["stations/shinjuku/test/tenant-dedupe.test.ts", "stations/shinjuku/test/escalator-foot.test.ts"]],
    ["GIS tools", ["tools/gis/src/station-build.ts"]],
    ["map, plan and coverage tools", ["tools/map/build.mjs", "tools/plan/build.mjs", "tools/coverage-matrix/report.ts"]],
    ["local QA tools", ["tools/qa/depato-capture.mjs"]],
    ["agent rules and the README", ["AGENTS.md", "README.md"]],
    ["another workflow", [".github/workflows/glb-report.yml", ".github/workflows/reuse.yml"]],
  ])("runs nothing on a ready PR with only %s", (_, files) => {
    expect(pr(files)).toEqual(NOTHING);
  });

  it("keeps the one-station rules", () => {
    expect(pr(["stations/ikebukuro/gteki/graph.json"])).toEqual({ ...FULL, shinjuku: false });
    expect(pr(["stations/shinjuku/scene/layout.ts"])).toEqual({ ...FULL, ikebukuro: false });
  });

  it("skips nothing for its files on a PR to another branch, whose green would outlive a retarget to main", () => {
    const stacked = { base: "claude/feature" };
    expect(pr(["docs/ci-limits.md"], stacked)).toEqual(EVERYTHING);
    expect(pr(["docs/ci-limits.md"], { ...stacked, draft: true, labels: ["full-ci"] })).toEqual(EVERYTHING);
    expect(pr(["docs/ci-limits.md"], { ...stacked, draft: true })).toEqual(GOLDEN_ONLY);
    expect(pr(["stations/ikebukuro/gteki/graph.json"], stacked)).toEqual(EVERYTHING);
    expect(pr(["stations/shinjuku/scene/layout.ts"], stacked)).toEqual(EVERYTHING);
  });

  it("runs everything for the shape of #1670, because the site build reads REUSE.toml", () => {
    expect(pr([".claude/skills/blender-core/SKILL.md", "LICENSES/MIT.txt", "REUSE.toml"])).toEqual(FULL);
  });

  it("runs everything when one file is off the list", () => {
    expect(pr(["docs/ci-limits.md", APP])).toEqual(FULL);
  });

  it.each([
    "tools/blender/character/commuter-variants.provenance.json",
    "docs/research/field/ikebukuro-route.md",
    "docs/research/field/shinjuku-route.md",
    "docs/assets/img/hero.jpg",
    "tools/qa/golden-diff.mjs",
    "tools/qa/check-shards.mjs",
    "tools/ci-scope.mjs",
  ])("runs everything for %s, which the site or the browser suite reads", (file) => {
    expect(pr([file])).toEqual(FULL);
  });

  it("runs only the grand page's spec when a PR touches nothing else, draft or ready", () => {
    const files = ["apps/web/src/grand/main.ts", "docs/map/web-grand.md"];
    expect(pr(files)).toEqual({ ...NOTHING, grand: true });
    expect(pr(files, { draft: true })).toEqual({ ...NOTHING, grand: true });
    expect(pr(["apps/web/src/grand/plan.test.ts"])).toEqual(NOTHING);
    expect(pr([...files, APP])).toEqual(EVERYTHING);
    expect(pr([...files, APP], { draft: true })).toEqual({ ...GOLDEN_ONLY, grand: true });
    expect(pr([["apps/web/src/grand/main.ts", APP]])).toEqual(EVERYTHING);
    expect(pr(files, { base: "claude/feature" })).toEqual(EVERYTHING);
  });

  it("runs everything for the E233 model update in #2670", () => {
    expect(pr([
      "apps/web/public/trains/e233-lead.glb",
      "apps/web/public/trains/e233-mid.glb",
      "apps/web/public/trains/e233.provenance.json",
    ])).toEqual(EVERYTHING);
  });

  it("leaves grand out for train provenance alone", () => {
    expect(pr(["apps/web/public/trains/e233.provenance.json"])).toEqual(FULL);
  });

  it.each([
    "apps/web/public/trains/new-series.glb",
    "apps/web/public/commuter-variants/low/person.glb",
    "apps/web/public/commuter-variants/high/person.glb",
    "apps/web/src/grand/southWalk.ts",
    "apps/web/src/grand/station.ts",
    "apps/web/src/grand/plan.ts",
    "apps/web/src/grand/marui-men.json",
    "apps/web/src/grand/city.ts",
    "apps/web/src/ui/grandReturn.ts",
    "apps/web/src/ui/app.ts",
    "apps/web/src/styles.css",
    "stations/shinjuku/data/department-stores.json",
    "stations/shinjuku/data/depato-floors.json",
    "stations/shinjuku/data/depato-rollout.json",
    "stations/shinjuku/data/surface.json",
    "stations/shinjuku/data/survey-city.json",
  ])("adds grand to the usual jobs for %s", (file) => {
    const ikebukuro = !file.startsWith("stations/shinjuku/");
    expect(pr([file])).toEqual({ ...EVERYTHING, ikebukuro });
    expect(pr([file], { draft: true })).toEqual({ ...GOLDEN_ONLY, ikebukuro, grand: true });
    expect(pr([file], { draft: true, fork: true })).toEqual({ ...EVERYTHING, ikebukuro });
    expect(pr([["docs/old.ts", file]])).toEqual(EVERYTHING);
  });

  it("only treats the exact grand entry and spec as grand-only files", () => {
    for (const file of ["apps/web/grand.html", "tests/e2e/specs/44-grand.spec.ts"]) {
      expect(pr([file])).toEqual({ ...NOTHING, grand: true });
      expect(pr([file + ".bak"])).toEqual(FULL);
    }
  });

  it("never runs just the grand spec for a module another page imports, even indirectly", () => {
    const root = path.resolve(import.meta.dirname, ".."), src = path.join(root, "apps/web/src");
    const files = fs.readdirSync(src, { recursive: true }).map((file) => path.join(src, file)).filter((file) => /\.(ts|css)$/.test(file));
    expect(files.length).toBeGreaterThan(100);
    // Check shared modules as importers too, so the boundary holds through every dependency.
    for (const file of files) {
      const name = path.relative(root, file);
      if (name.startsWith("apps/web/src/grand/") && !pr([name]).full) continue;
      for (const [, specifier] of fs.readFileSync(file, "utf8").matchAll(/["'`(](\.{1,2}\/[^"'`()\n?#]+)/g)) {
        const target = path.relative(root, path.resolve(path.dirname(file), specifier));
        if (target.startsWith("apps/web/src/grand/")) expect(pr([target]), name + " imports " + target).toEqual(EVERYTHING);
      }
    }
    for (const file of GRAND) expect(fs.existsSync(path.resolve(import.meta.dirname, "..", file)), file).toBe(true);
  });

  it("may skip the tool folders because the site and the browser suite import none of them", () => {
    const root = path.resolve(import.meta.dirname, "..");
    const files = fs.globSync("{apps/web,packages,stations,tests/e2e}/**/*.{ts,mjs,js,html,css}", { cwd: root, exclude: (file) => /(^|\/)(node_modules|dist|artifacts)$/.test(file) })
      .map((file) => path.join(root, file)).filter((file) => !/\.test\.(ts|mjs)$/.test(file) && fs.statSync(file).isFile());
    expect(files.length).toBeGreaterThan(300);
    expect(files.filter((file) => /["'`(][^"'`()\n]*\/tools\/(qa|map|plan|coverage-matrix)\//.test(fs.readFileSync(file, "utf8")))).toEqual([]);
  });

  it("counts both names of a rename", () => {
    expect(pr([["docs/main.ts", APP]])).toEqual(FULL);
  });

  it("runs everything when the file list is empty, cut short or unreadable", () => {
    expect(pr([])).toEqual(EVERYTHING);
    expect(pr(["docs/ci-limits.md"], { changedFiles: 3001 })).toEqual(EVERYTHING);
    expect(pr([], { files: null })).toEqual({ ...EVERYTHING, unreadable: true });
  });
});

describe("whether a PR runs the Store floors spec (#2383)", () => {
  const selected = (file, base = "main") => runsStoreAtlas({ event: "pull_request", base, files: [{ filename: file }], changedFiles: 1 });

  it("does when it changes the spec or the store directory code", () => {
    expect(selected("tests/e2e/specs/35-store-atlas.spec.ts")).toBe(true);
    expect(selected("apps/web/src/explorer/storeAtlas.ts")).toBe(true);
    expect(selected("apps/web/src/ui/storeAtlasPanel.ts")).toBe(true);
  });

  it("does not when it changes something else", () => {
    expect(selected("docs/ci-limits.md")).toBe(false);
    expect(selected("stations/ikebukuro/scene/sunshine.ts")).toBe(false);
  });

  it("does for any file on a PR to another branch, whose green would outlive a retarget to main", () => {
    expect(selected("stations/ikebukuro/scene/sunshine.ts", "claude/feature")).toBe(true);
  });
});

describe("whether a run includes the extra rows", () => {
  const ask = (waiting, more = {}, file = APP) => runsExtra({ event: "pull_request", base: "main", labels: [], files: [{ filename: file }], changedFiles: 1, ...more }, waiting);

  it("does only when no newer run waits, or the queue could not be read", () => {
    expect([ask(0), ask(1), ask(null)]).toEqual([true, false, true]);
  });

  it("always does daily, by hand, with full-ci, off main, without a full file list, and for the specs it runs", () => {
    expect(runsExtra({ event: "schedule", files: null }, 9)).toBe(true);
    for (const more of [{ labels: ["full-ci"] }, { base: "claude/feature" }, { files: null }, { changedFiles: 2 }]) expect(ask(9, more)).toBe(true);
    expect(ask(9, {}, "tests/e2e/specs/42-ikebukuro-central.spec.ts")).toBe(true);
    expect(ask(9, {}, "tests/e2e/specs/11-overview.spec.ts")).toBe(false);
  });

  it("counts only the newer runs that wait, a re-run from its latest start", () => {
    const run = (id, minute, status) => ({ id, status, run_started_at: `2026-12-28T00:${minute}:00Z` });
    const runs = [run(5, "50", "pending"), run(4, "40", "queued"), run(3, "30", "in_progress"), run(2, "20", "in_progress"), run(1, "10", "queued")];
    const placed = () => false;
    expect(countWaiting(runs, 2, placed)).toBe(2);
    expect(countWaiting(runs, 2, (id) => id === 3)).toBe(3);
    expect(countWaiting(runs, 5, placed)).toBe(0);
    expect(countWaiting([...runs.slice(0, 4), run(1, "45", "in_progress")], 1, placed)).toBe(1);
    expect(countWaiting([run(6, "55", "completed"), run(1, "10", "in_progress")], 1, () => true)).toBe(0);
    expect(countWaiting(runs, 99, placed)).toBe(null);
  });

  it("keeps the platform rides, one round and every desktop shard on core rows", () => {
    const core = ROWS.filter((row) => !row.extra);
    expect(core.length).toBe(9);
    const shards = (field, project) => core.filter((row) => row[field] && (field === "search" ? row.searchProject : row.project) === project).map((row) => row[field]).sort();
    expect(shards("central", "desktop-chromium")).toEqual(["1/3", "2/3", "3/3"]);
    expect(shards("search", "desktop-chromium")).toEqual(["1/2", "2/2"]);
    // Each platform ride checks its own stops, so neither is a repeat.
    expect(core.flatMap((row) => row.face ?? []).sort()).toEqual([1, 6]);
    expect(core.flatMap((row) => row.round ?? [])).toEqual(["the other way"]);
  });
});

describe("what e2e-full reports", () => {
  const passed = { changes: "success", "e2e-smoke": "success", "golden-cameras": "success", journey: "success", "e2e-smoke-webkit": "success", grand: "success" };

  it("needs the grand page's spec whenever it was chosen", () => {
    const only = { ...NOTHING, grand: true }, skipped = { changes: "success", "e2e-smoke": "skipped", "golden-cameras": "skipped", journey: "skipped", "e2e-smoke-webkit": "skipped" };
    expect(verdict(only, { ...skipped, grand: "success" }).state).toBe("success");
    expect(verdict(only, { ...skipped, grand: "failure" }).state).toBe("failure");
    expect(verdict(EVERYTHING, { ...passed, grand: "failure" }).state).toBe("failure");
  });
  const skipped = { changes: "success", "e2e-smoke": "skipped", "golden-cameras": "skipped", journey: "skipped", "e2e-smoke-webkit": "skipped" };

  it("is green when the full set passed or was validly skipped", () => {
    expect(verdict(EVERYTHING, passed).state).toBe("success");
    expect(verdict(NOTHING, skipped).state).toBe("success");
  });

  it("stays pending on a draft that ran only the golden cameras", () => {
    expect(verdict(GOLDEN_ONLY, { ...skipped, "golden-cameras": "success" })).toEqual({ state: "pending", description: DRAFT });
  });

  it.each(["failure", "cancelled", "skipped"])("is red when a needed job ended as %s", (result) => {
    expect(verdict(EVERYTHING, { ...passed, journey: result }).state).toBe("failure");
    expect(verdict(GOLDEN_ONLY, { ...skipped, "golden-cameras": result }).state).toBe("failure");
  });

  it("is red when the scope job failed or could not read the file list", () => {
    expect(verdict({}, { ...skipped, changes: "failure" }).state).toBe("failure");
    expect(verdict({ ...EVERYTHING, unreadable: true }, passed).state).toBe("failure");
  });
});

describe("whether ready for review or full-ci re-runs the head's run", () => {
  it("re-runs after a partial or failed run", () => {
    expect(needsFullRun({ state: "pending", description: DRAFT }, true)).toBe(true);
    expect(needsFullRun({ state: "pending", description: DRAFT }, false)).toBe(true);
    expect(needsFullRun({ state: "failure", description: "" }, false)).toBe(true);
    expect(needsFullRun({ state: "pending", description: WAITING }, false)).toBe(true);
  });

  it("leaves a green head, a running full set and a run that has not decided yet alone", () => {
    expect(needsFullRun({ state: "success", description: "" }, false)).toBe(false);
    expect(needsFullRun({ state: "pending", description: WAITING }, true)).toBe(false);
    expect(needsFullRun(undefined, true)).toBe(false);
  });
});

describe("which run of the commit is re-run", () => {
  const run = (id, ...prs) => ({ id, pull_requests: prs.map((number) => ({ number })) });

  it("is the newest one that belongs to the PR, not another PR's on the same commit", () => {
    expect(pickRun([run(3, 20), run(2, 10), run(1, 10)], 10).id).toBe(2);
  });

  it("is none when only another PR has a run", () => {
    expect(pickRun([run(3, 20), run(2)], 10)).toBeUndefined();
  });
});
