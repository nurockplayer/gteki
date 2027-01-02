// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
//
// Decides which browser jobs `.github/workflows/e2e-smoke.yml` runs, and reports `e2e-full` on the PR's head:
// green only when the full set that head needs has passed. See docs/ci-limits.md, "Which browser jobs run".
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import { pathToFileURL } from "node:url";

export const CHECK = "e2e-full";
export const FULL_LABEL = "full-ci";
export const WAITING = "Waiting for the browser jobs this commit needs";
export const DRAFT = `Draft: only the golden cameras ran. Mark it ready or add ${FULL_LABEL}`;

// Nothing here may be imported by the site, served by it, or read by the browser suite.
const NO_BROWSER = ["docs/", ".claude/", "LICENSES/", "tools/gis/", "tools/map/", "tools/plan/", "tools/coverage-matrix/", "stations/shinjuku/test/", "stations/ikebukuro/test/"];
const UNIT_TEST = /^(apps\/[^/]+\/src|packages\/[^/]+\/src|stations|tools|tests\/e2e\/lib)\/(.+\/)?[^/]+\.test\.(ts|mjs)$/;
// Agent rules and the README at the root, and every workflow but the two that run the browser suite.
const NO_BROWSER_FILE = /^((AGENTS|README)\.md|\.github\/workflows\/(?!e2e-)[^/]+\.yml)$/;
// Local QA tools. The golden cameras job runs golden-diff.mjs, and check-shards.mjs guards the smoke matrix.
const QA_TOOL = /^tools\/qa\/(?!golden-diff|check-shards)/;
// Under docs/, but bundled into field.html (first two) or read by tests/e2e/specs/10-look-compare.spec.ts.
const BROWSER_DOCS = ["docs/research/field/ikebukuro-route.md", "docs/research/field/shinjuku-route.md", "docs/assets/img/"];

// Only Grand's private modules can use the single-spec shortcut. The Explorer loads the south walk on demand.
export const GRAND = ["apps/web/grand.html", "apps/web/src/grand/", "tests/e2e/specs/44-grand.spec.ts"];
const isGrand = (file) => GRAND.some((entry) => entry.endsWith("/") ? file.startsWith(entry) : file === entry);
const GRAND_MODEL = /^apps\/web\/public\/(?:trains|commuter-variants\/(?:low|high))\/[^/]+\.glb$/;
const GRAND_SHARED = [
  ...["southWalk.ts", "station.ts", "nav.ts", "plan.ts", "kit.ts", "trains.ts", "rolling.ts",
    "frontages.ts", "blocks.ts", "marui-men.json", "city.ts", "street.ts", "traffic.ts", "east-district.json", "crowd.ts",
    "people.ts", "themes.ts"].map((file) => "apps/web/src/grand/" + file),
  "stations/shared/finish.ts",
  ...["bodies.ts", "doors.ts", "series.ts"].map((file) => "stations/shared/rolling-stock/" + file),
  "apps/web/src/ui/grandReturn.ts",
  "apps/web/src/ui/app.ts",
  "apps/web/src/styles.css",
  "stations/shinjuku/data/department-stores.json",
  "stations/shinjuku/data/depato-floors.json",
  "stations/shinjuku/data/depato-rollout.json",
  "stations/shinjuku/data/surface.json",
  "stations/shinjuku/data/survey-city.json",
];

// The Store floors spec and the store directory code it drives (#2383).
const STORE_ATLAS = ["tests/e2e/specs/35-store-atlas.spec.ts", "apps/web/src/explorer/storeAtlas", "apps/web/src/ui/storeAtlasPanel"];

/**
 * The runners of the e2e-smoke job, one WebGL worker each; check them with tools/qa/check-shards.mjs. Each core row
 * carries 9-12 min of specs (medians of ten runs, 2026-12-27 JST): the slowest row holds up every merge.
 * `extra` rows repeat on the phone, or in the other direction, what a core row walks. None of them was the only one to
 * fail in the 73 failed runs from 2026-12-12 to 2026-12-27, so a PR runs them only when no newer run is waiting.
 */
export const ROWS = [
  { group: "smoke", project: "desktop-chromium", central: "2/3" },
  { group: "cold-open-desktop", project: "desktop-chromium", cold: "1/2" },
  { group: "cold-open-desktop-2", project: "desktop-chromium", cold: "2/2" },
  { group: "cold-open-phone", project: "phone-chromium", cold: "1/2", face: 6 },
  { group: "cold-open-phone-2", project: "phone-chromium", cold: "2/2", search: "2/2", searchProject: "desktop-chromium" },
  { group: "walk-hud", search: "1/2", searchProject: "desktop-chromium" },
  { group: "boot-card" },
  { group: "ikebukuro-overview", project: "desktop-chromium", central: "1/3" },
  { group: "ikebukuro-central-desktop", project: "desktop-chromium", central: "3/3", face: 1, round: "the other way", roundProjects: "--project=desktop-chromium" },
  { group: "ikebukuro-central-phone", project: "phone-chromium", central: "1/2", extra: true },
  { group: "ikebukuro-central-phone-2", project: "phone-chromium", central: "2/2", round: "the other way", roundProjects: "--project=phone-chromium", search: "1/1", searchProject: "phone-chromium", extra: true },
  { group: "rail-one-way", round: "one way", roundProjects: "--project=desktop-chromium --project=phone-chromium", extra: true },
];
/** What the extra rows run. A PR that changes one of these always runs them. */
const EXTRA_SPECS = ["14-rail-ride", "42-ikebukuro-central", "43-search-route-walk", "44-gate-notice"].map((name) => `tests/e2e/specs/${name}.spec.ts`);

const under = (prefixes) => (file) => prefixes.some((prefix) => file.startsWith(prefix));
const needsNoBrowser = (file) => (under(NO_BROWSER)(file) || UNIT_TEST.test(file) || NO_BROWSER_FILE.test(file) || QA_TOOL.test(file)) && !under(BROWSER_DOCS)(file);

/** `files` as the pull request files API lists them, or null when it could not be read. */
export function decideScope({ event, base, draft, fork, labels, files, changedFiles }) {
  const everything = { full: true, golden: true, ikebukuro: true, shinjuku: true, grand: true };
  if (event !== "pull_request") return everything;
  if (files === null) return { ...everything, unreadable: true };

  const names = files.flatMap((file) => [file.filename, file.previous_filename]).filter(Boolean);
  // e2e-full belongs to the commit, not the PR: after a retarget to main, a skip that was right for another base
  // would still count. So only a PR to main may skip jobs because of its files.
  const known = base === "main" && files.length > 0 && files.length === changedFiles;
  const all = (test) => known && names.every(test);
  const nothing = { full: false, golden: false, ikebukuro: false, shinjuku: false, grand: false };
  if (all(needsNoBrowser)) return nothing;
  if (all((file) => needsNoBrowser(file) || (isGrand(file) && !GRAND_SHARED.includes(file)))) return { ...nothing, grand: true };
  // A fork's token may not re-run a workflow, so a fork cannot catch up later.
  const full = !draft || fork || labels.includes(FULL_LABEL);
  return {
    full,
    golden: true,
    ikebukuro: !all(under(["stations/shinjuku/"])),
    shinjuku: !all(under(["stations/ikebukuro/gteki/"])),
    grand: names.some((file) => GRAND_SHARED.includes(file) || GRAND_MODEL.test(file) || (isGrand(file) && !UNIT_TEST.test(file))) || (full && !known),
  };
}

/** Whether the full set includes the Store floors spec. Only a PR to main may skip it because of its files, as in decideScope. */
export function runsStoreAtlas({ event, base, files, changedFiles }) {
  if (event !== "pull_request" || base !== "main" || files === null || files.length === 0 || files.length !== changedFiles) return true;
  return files.flatMap((file) => [file.filename, file.previous_filename]).filter(Boolean)
    .some((file) => under(STORE_ATLAS)(file) && !UNIT_TEST.test(file));
}

/** Whether the extra rows run. `waiting`: how many newer runs wait for a job slot, or null when that could not be read. */
export function runsExtra({ event, base, labels, files, changedFiles }, waiting) {
  if (event !== "pull_request" || base !== "main" || files === null || files.length === 0 || files.length !== changedFiles) return true;
  if (labels.includes(FULL_LABEL) || files.some((file) => EXTRA_SPECS.includes(file.filename) || EXTRA_SPECS.includes(file.previous_filename))) return true;
  return waiting === null || waiting === 0;
}

/**
 * Runs of this workflow that started after run `id` and still wait for a slot. A re-run counts from its latest start.
 * `hasQueuedJob` tells whether a run that is already in progress has a job without a runner.
 */
export function countWaiting(runs, id, hasQueuedJob) {
  const own = runs.find((run) => run.id === id);
  if (!own) return null;
  return runs.filter((run) => run.id !== id && run.status !== "completed" && run.run_started_at > own.run_started_at
    && (run.status !== "in_progress" || hasQueuedJob(run.id))).length;
}

/** The commit status for a finished run; `results` maps each job id to its `needs.<id>.result`. */
export function verdict(scope, results) {
  const needed = ["changes", ...(scope.golden ? ["golden-cameras"] : []), ...(scope.full ? ["e2e-smoke", "journey", "e2e-smoke-webkit"] : []), ...(scope.grand ? ["grand"] : [])];
  const bad = needed.filter((job) => results[job] !== "success");
  if (bad.length) return { state: "failure", description: `Did not pass: ${bad.join(", ")}` };
  if (scope.unreadable) return { state: "failure", description: "Could not read the changed files. Re-run all jobs" };
  if (scope.golden && !scope.full) return { state: "pending", description: DRAFT };
  return { state: "success", description: scope.full ? scope.extra ? "The full browser set passed" : "The core browser set passed; newer runs were waiting, so the extra rows run daily" : scope.grand ? "The grand page spec passed; nothing else is affected" : "These files need no browser job" };
}

/** Whether a PR that now needs the full set must have its head's run started again. */
export function needsFullRun(status, runActive) {
  // No status: the run has not looked at the PR yet and will see its new state, or it predates this check and ran everything.
  if (!status || status.state === "success") return false;
  return !(runActive && status.description === WAITING);
}

/** The newest run that belongs to this PR; another PR can share the commit. `runs` as the API lists them, newest first. */
export const pickRun = (runs, pr) => runs.find((run) => run.pull_requests.some(({ number }) => number === pr));

const { GH_REPO, PR, HEAD_SHA, RUN_URL } = process.env;
const fork = process.env.FORK === "true";
const gh = (path, ...args) => execFileSync("gh", ["api", `repos/${GH_REPO}/${path}`, ...args], { encoding: "utf8", maxBuffer: 2 ** 26 });
const readPr = () => JSON.parse(gh(`pulls/${PR}`));

function post({ state, description }) {
  gh(`statuses/${HEAD_SHA}`, "-f", `state=${state}`, "-f", `context=${CHECK}`, "-f", `description=${description}`, "-f", `target_url=${RUN_URL}`);
}

/** First job. Reads the PR as it is now, not as it was at the event, so a re-run sees "ready" and new labels. */
function scope() {
  const event = process.env.GITHUB_EVENT_NAME;
  let input = { event, files: null };
  if (event === "pull_request") {
    try {
      const pr = readPr();
      const files = gh(`pulls/${PR}/files?per_page=100`, "--paginate", "--jq", ".[] | {filename, previous_filename} | @json");
      input = { event, base: pr.base.ref, draft: pr.draft, fork, labels: pr.labels.map((label) => label.name), files: files.split("\n").filter(Boolean).map((line) => JSON.parse(line)), changedFiles: pr.changed_files };
    } catch (error) {
      console.log(`::warning::could not read the pull request, running everything (gh exit ${error.status})`);
    }
  }
  let waiting = null;
  if (event === "pull_request") {
    try {
      waiting = countWaiting(JSON.parse(gh("actions/workflows/e2e-smoke.yml/runs?per_page=100")).workflow_runs, Number(process.env.GITHUB_RUN_ID),
        (id) => JSON.parse(gh(`actions/runs/${id}/jobs?per_page=100`)).jobs.some((job) => job.status === "queued"));
    } catch (error) {
      console.log(`::warning::could not read the queue, running the extra rows (gh exit ${error.status})`);
    }
  }
  const extra = runsExtra(input, waiting);
  const decided = { ...decideScope(input), storeAtlas: runsStoreAtlas(input), extra };
  console.log(`newer runs waiting: ${waiting ?? "unknown"}`);
  console.log(decided);
  fs.appendFileSync(process.env.GITHUB_OUTPUT, Object.entries({ ...decided, rows: JSON.stringify(ROWS.filter((row) => extra || !row.extra)) }).map(([key, value]) => `${key}=${value}\n`).join(""));
  if (event === "pull_request" && !fork) post({ state: "pending", description: decided.golden && !decided.full ? DRAFT : WAITING });
}

/** Last job. A fork's token may not write a status; there the job itself is named e2e-full and passes or fails. */
function report() {
  const needs = JSON.parse(process.env.NEEDS);
  const decided = Object.fromEntries(Object.entries(needs.changes.outputs).map(([key, value]) => [key, value === "true"]));
  const result = verdict(decided, Object.fromEntries(Object.entries(needs).map(([job, { result }]) => [job, result])));
  console.log(result);
  if (!fork) post(result);
  else if (result.state !== "success") process.exitCode = 1;
}

/**
 * On "ready for review" and on the full-ci label. Re-runs the head's own run instead of starting another one:
 * a new attempt replaces the draft's failed or cancelled jobs, which would otherwise stay on the commit for good.
 */
async function start() {
  const status = JSON.parse(gh(`commits/${HEAD_SHA}/status?per_page=100`)).statuses.find((entry) => entry.context === CHECK);
  let run = pickRun(JSON.parse(gh(`actions/workflows/e2e-smoke.yml/runs?event=pull_request&head_sha=${HEAD_SHA}&per_page=100`)).workflow_runs, Number(PR));
  const active = run !== undefined && run.status !== "completed";
  if (!needsFullRun(status, active)) return console.log("nothing to start", { status: status?.state, active });
  if (!run) throw new Error(`no "E2E smoke" run of ${HEAD_SHA} belongs to PR #${PR}. Push a commit to get one`);
  if (active) {
    try { gh(`actions/runs/${run.id}/cancel`, "-X", "POST"); } catch { /* it finished just now; the loop below sees that */ }
    for (let tries = 0; run.status !== "completed"; tries++) {
      if (tries === 120) throw new Error(`run ${run.id} did not stop within 10 minutes`);
      await sleep(5000);
      run = JSON.parse(gh(`actions/runs/${run.id}`));
    }
  }
  if (readPr().head.sha !== HEAD_SHA) return console.log("the PR has a newer commit, which has its own run");
  // Posted before the re-run, so it can never overwrite that run's own result.
  post({ state: "pending", description: WAITING });
  gh(`actions/runs/${run.id}/rerun`, "-X", "POST");
  console.log(`re-running ${run.html_url}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await { scope, report, start }[process.argv[2]]();
