// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { describe, expect, it } from "vitest";
import { DRAFT, WAITING, decideScope, needsFullRun, pickRun, runsStoreAtlas, verdict } from "./ci-scope.mjs";

const EVERYTHING = { full: true, golden: true, ikebukuro: true, shinjuku: true };
const NOTHING = { full: false, golden: false, ikebukuro: false, shinjuku: false };
const GOLDEN_ONLY = { full: false, golden: true, ikebukuro: true, shinjuku: true };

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
    expect(pr([APP], { draft: true, labels: ["bug", "full-ci"] })).toEqual(EVERYTHING);
  });

  it("runs everything on a fork's draft, whose token could not start the full set later", () => {
    expect(pr([APP], { draft: true, fork: true })).toEqual(EVERYTHING);
  });

  it("runs everything on a ready PR with app code or a workflow change", () => {
    expect(pr([APP])).toEqual(EVERYTHING);
    expect(pr([".github/workflows/reuse.yml"])).toEqual(EVERYTHING);
  });

  it.each([
    ["docs", ["docs/ci-limits.md", "docs/map/INDEX.md"]],
    ["agent files and licence texts", [".claude/skills/blender-core/SKILL.md", "LICENSES/MIT.txt"]],
    ["unit tests (#2014, #2054)", ["stations/shinjuku/test/tenant-dedupe.test.ts", "stations/shinjuku/test/escalator-foot.test.ts"]],
    ["GIS tools", ["tools/gis/src/station-build.ts"]],
  ])("runs nothing on a ready PR with only %s", (_, files) => {
    expect(pr(files)).toEqual(NOTHING);
  });

  it("keeps the one-station rules", () => {
    expect(pr(["stations/ikebukuro/gteki/graph.json"])).toEqual({ ...EVERYTHING, shinjuku: false });
    expect(pr(["stations/shinjuku/scene/layout.ts"])).toEqual({ ...EVERYTHING, ikebukuro: false });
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
    expect(pr([".claude/skills/blender-core/SKILL.md", "LICENSES/MIT.txt", "REUSE.toml"])).toEqual(EVERYTHING);
  });

  it("runs everything when one file is off the list", () => {
    expect(pr(["docs/ci-limits.md", APP])).toEqual(EVERYTHING);
  });

  it.each([
    "tools/blender/character/commuter-variants.provenance.json",
    "docs/research/field/ikebukuro-route.md",
    "docs/research/field/shinjuku-route.md",
    "docs/assets/img/hero.jpg",
  ])("runs everything for %s, which the site or the browser suite reads", (file) => {
    expect(pr([file])).toEqual(EVERYTHING);
  });

  it("counts both names of a rename", () => {
    expect(pr([["docs/main.ts", APP]])).toEqual(EVERYTHING);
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

describe("what e2e-full reports", () => {
  const passed = { changes: "success", "e2e-smoke": "success", "golden-cameras": "success", journey: "success", "e2e-smoke-webkit": "success" };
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
