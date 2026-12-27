// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
//
// The root-test failures that take seconds to find here and a full CI run to find there: a stale project map,
// a map note naming a missing file, a sign character missing from the font, and type errors.
// It reads the working tree, not the pushed commits. `git push --no-verify` skips it.
// First it stops two pushes that only make CI run again; `CI_RERUN_OK=1 git push` lets them through.
import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { assertGlyphCoverage, requiredGlyphs } from "./fonts/sign-glyphs.mjs";
import { brokenReferences } from "./map/check-refs.mjs";
import { generateSymbols, repoRoot } from "./map/gen-symbols.mjs";
import { needlessPush } from "./push-rules.mjs";

const read = (file) => fs.readFileSync(path.join(repoRoot, file), "utf8");

const needless = process.env.CI_RERUN_OK ? null : needlessPush(repoRoot);
if (needless) {
  console.error(`pre-push check failed:\n\n${needless}\nIf CI has to run again anyway, or you are pushing another branch than the one checked out: CI_RERUN_OK=1 git push`);
  process.exit(1);
}

const typecheck = new Promise((resolve) => {
  execFile("pnpm", ["typecheck"], { cwd: repoRoot, maxBuffer: 1 << 26 }, (error, stdout, stderr) => {
    resolve(error ? `typecheck failed:\n${stdout}${stderr}` : null);
  });
});

const failures = [];
if (generateSymbols(repoRoot) !== read("docs/map/symbols.tsv")) {
  failures.push("docs/map/symbols.tsv is stale. Run `pnpm map:gen` and commit it.");
}
const broken = brokenReferences(repoRoot);
if (broken.length) failures.push(`docs/map names files that do not exist:\n  ${broken.join("\n  ")}`);
try {
  assertGlyphCoverage(requiredGlyphs(), read("assets/fonts/noto-sans-jp/glyphs.txt").trimEnd());
} catch (error) {
  failures.push(error.message);
}
const types = await typecheck;
if (types) failures.push(types);

if (failures.length) {
  console.error(`pre-push check failed:\n\n${failures.join("\n\n")}`);
  process.exit(1);
}
console.log("pre-push check passed: project map, sign font, types");
