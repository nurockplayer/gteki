// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
//
// Pushes that only make CI run again (docs/ci-limits.md, "Rules for every PR"). Anything that cannot be read passes.
import { execFileSync } from "node:child_process";

/** Why the push of HEAD is needless, or null. It cannot see the pushed refs: the hook gives this check no input. */
export function needlessPush(cwd, prOf = readyPr) {
  const run = (...args) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  const ok = (...args) => { try { run(...args); return true; } catch { return false; } };
  try {
    const branch = run("symbolic-ref", "--short", "HEAD");
    const remote = `refs/remotes/origin/${branch}`;
    if (branch === "main" || !ok("rev-parse", "--verify", remote)) return null;
    const added = run("rev-list", "--first-parent", "HEAD", "--not", remote).split("\n").filter(Boolean);
    if (!added.length) return null;
    // `git merge-tree` exits 0 when the two sides merge without a conflict.
    const cleanMain = (commit) => ok("rev-parse", "--verify", `${commit}^2`) && ok("merge-base", "--is-ancestor", `${commit}^2`, "refs/remotes/origin/main") && ok("merge-tree", "--write-tree", `${commit}^1`, `${commit}^2`);
    if (added.every(cleanMain)) return "This push only merges main, which had no conflict. A PR need not be up to date with main to merge.";
    const pr = prOf(cwd, branch);
    if (pr) return `PR #${pr} is ready, so this push runs the full browser set before its review.\nRun \`gh pr ready --undo ${pr}\`, push, have it reviewed, then \`gh pr ready ${pr}\`.`;
  } catch { /* not a normal checkout: nothing to say */ }
  return null;
}

/** The number of the branch's open PR when it is not a draft. */
function readyPr(cwd, branch) {
  try {
    const out = execFileSync("gh", ["pr", "list", "--head", branch, "--state", "open", "--json", "number,isDraft"], { cwd, encoding: "utf8", timeout: 10_000, stdio: ["ignore", "pipe", "ignore"] });
    return JSON.parse(out).find((pr) => !pr.isDraft)?.number ?? null;
  } catch { return null; }
}
