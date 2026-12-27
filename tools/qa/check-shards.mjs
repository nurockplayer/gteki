// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
// Check the CI matrix against Playwright's own collection, without building or launching a browser.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { parse } from "yaml";

const root = new URL("../../", import.meta.url);
const workflow = parse(readFileSync(new URL(".github/workflows/e2e-smoke.yml", root), "utf8"));
const rows = workflow.jobs["e2e-smoke"].strategy.matrix.include;
assert.ok(rows?.length, "Expected explicit e2e-smoke matrix rows");
assert.equal(new Set(rows.map(row => row.group)).size, rows.length, "Duplicate runner name");

function list(specs, projects, shard) {
  const args = ["exec", "playwright", "test", ...specs, ...projects.map(p => `--project=${p}`),
    "--list", "--reporter=list", ...(shard ? ["--fully-parallel", `--shard=${shard}`] : [])];
  const output = execFileSync("pnpm", args, {
    cwd: new URL("tests/e2e/", root), encoding: "utf8", env: { ...process.env, CI: "1" },
  });
  const tests = output.split("\n").map(line => line.trim()).filter(line => line.startsWith("[") && line.includes(" › "));
  assert.ok(tests.length, `No cases collected for ${args.join(" ")}`);
  return tests;
}

const both = ["desktop-chromium", "phone-chromium"];
for (const [field, specs] of [
  ["cold", ["specs/31-cold-open.spec.ts"]],
  ["central", ["specs/42-ikebukuro-central.spec.ts"]],
  ["search", ["specs/43-search-route-walk.spec.ts", "specs/44-gate-notice.spec.ts"]],
]) {
  const expected = list(specs, both);
  const actual = rows.filter(row => row[field]).flatMap(row => {
    const cases = list(specs, field === "search" ? both : [row.project], row[field]);
    console.log(`${row.group} ${field} ${row[field]}: ${cases.length}`);
    return cases;
  });
  // Keep multiplicity: a repeated test must not compensate for a missing one.
  assert.deepEqual(actual.sort(), expected.sort(), `${field}: different sharded and unsharded selections`);
  console.log(`${field}: ${expected.length} cases match`);
}
