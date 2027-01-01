# CI and review limits

What limits the GitHub checks and the review bots put on a PR, and how to work within them. The review policy itself lives on Issue #6; this page records the hard limits behind it. Review-bot limits last checked 2026-10-22; browser jobs updated 2026-12-27 JST; required checks and merge rules read from GitHub 2026-12-25 JST.

## Rules for every PR

- **At most 100 changed files per PR** (Owner rule, #6). CodeRabbit skips anything larger, so split big work into stacked PRs. Check before opening or pushing: `git diff --name-only origin/main...HEAD | wc -l`. #61 is grandfathered.
- **Push once, when the PR is ready.** Each push to an open PR costs a CodeRabbit review event (see below). Squash local fix-ups into one push.
- **Run `pnpm prepush` before pushing.** It checks the current worktree for a stale project map, a map note naming a missing file, a sign character missing from the font, and type errors. Each of these otherwise costs a full `root-test` run.
- **Required checks on `main`:** `test`, `root-test`, `e2e-full` and `review-gate`. Since 2026-12-25 16:40 JST a PR no longer has to be up to date with `main` to merge, only free of conflicts (Owner decision).
- **Review before the full browser run (Owner, 2026-12-28 JST).** In the day before, 28% of the browser runner time went to runs that a newer push cancelled.
  1. Open the PR as a draft (`gh pr create --draft`). Push fixes while it is a draft.
  2. The lead reviews the draft: `review-bundle -C <repo> N`, then `review-run --provider <name> <bundle>`. The reviewer is another model than the author: `codex` for Claude's work, `fable` for Codex's (`docs` if `meta.json` says `docs_only`). For a visible change that runs the golden cameras, wait for them first, so the bundle has their images. `fable` does not get them, so look at them yourself. A PR that only touches the grand page has none; give the review its own screenshots. Do not start `lead-wait pr N` on a draft: it waits for checks that only a ready PR runs.
  3. Once the review passes, run `gh pr ready N`, then `lead-wait pr N`. It reuses the review of the same head and merges after CI.
  4. If a ready PR needs another change, run `gh pr ready --undo N` before pushing, and start again at step 2.
- **Do not merge `main` into a PR that has no conflict with it.** It only runs CI again.
- **The pre-push check stops two pushes:** one that only merges `main` without a conflict, and one to a PR that is already ready. `CI_RERUN_OK=1 git push` lets either through, for example when the PR needs something new from `main`. The hook runs only in worktrees with `node_modules`.
- **Use the project review gate for the current head.** The lead runs `lead-wait pr N`. A new push needs a new review. A direct merge bypasses the lead workflow.

## GitHub checks

| Check | Workflow | Runs on | Timeout | Required | Notes |
| --- | --- | --- | --- | --- | --- |
| `test` | `gis-test.yml` | every PR; push to `main` (paths) | 15 min | yes | GIS tools tests, Node 26 |
| `root-test` | `root-test.yml` | every PR; push to `main` | 30 min | yes | frozen install, workspace typecheck, default vitest with four workers on an Arm runner (`*.heavy.test.ts` excluded) |
| browser jobs and `e2e-full` | `e2e-smoke.yml` | every PR; daily on `main` at about 04:30 JST; by hand | 12–50 min per job | yes (`e2e-full`) | see "Which browser jobs run" |
| `start` | `e2e-full-start.yml` | PR marked ready; label `full-ci` on a draft | 15 min | no | re-runs the browser jobs in full |
| `reuse` | `reuse.yml` | PRs; push | 15 min | no | REUSE licence lint |
| deploy | `deploy-pages.yml` | push to `main` | — | — | Cloudflare Pages; every merge to `main` deploys |

- **A stalled checkout ends itself (#2441).** Every workflow sets `GIT_HTTP_LOW_SPEED_LIMIT` / `GIT_HTTP_LOW_SPEED_TIME`, so git drops a connection that has stalled for a minute and `actions/checkout` retries it, three tries in all; each checkout step also has `timeout-minutes: 10`. A new workflow needs both.
- **Heavy suites never run in CI.** `*.heavy.test.ts` (Shinjuku fare replay, Ikebukuro walker replay, ray BVH) run locally in an OrbStack box via `pnpm test:heavy:box`.
- **A PR opened before a workflow existed has no run of it.** Push or merge `main` into the branch to trigger it; a required check that never reports blocks the merge.
- **`e2e-smoke` runs WebGL on SwiftShader (software GL, about 7 fps).**
  - Under `CI=1` the desktop project uses 960×600, which puts the explorer on its low-quality path, and records no video.
  - Guided walks run flow-only (`GTEKI_GUIDE_FLOW_ONLY=1`): no screenshots or image statistics inside the walk loop (#118). Screenshots under SwiftShader time out at 15 s.
  - Arrival, distance and visual checks belong to GPU runs (local ego-lite/WebKit), not CI.
  - Its result reaches the PR as the required status `e2e-full`.

## Which browser jobs run

The account has 20 concurrent GitHub jobs. A full run can occupy all of them (9 core and 3 extra smoke groups, two golden runners, two journeys, WebKit and the optional grand page). So `e2e-smoke.yml` runs the full set only when it is needed (since 2026-12-24 JST). `tools/ci-scope.mjs` decides, and `tools/ci-scope.test.mjs` tests it.

| When | What runs |
| --- | --- |
| Daily on `main`, about 04:30 JST (19:30 UTC), or by hand with "Run workflow" | everything |
| Push to `main` | nothing |
| Draft PR | the golden cameras |
| Draft PR with the label `full-ci` | everything |
| Ready PR: when it is marked ready, and on every push | everything |
| PR to `main` whose files are all on the list below, draft or ready | nothing |
| PR to `main` that only touches files exclusive to the grand Shinjuku page, besides files that need no browser job | `grand`, the dedicated browser spec |
| PR to `main` that only touches `stations/ikebukuro/gteki/` or only `stations/shinjuku/` | as above, without the other station's golden cameras and journey |
| Draft PR from a fork | everything, because a fork's token cannot start the full set later |

- **Files that need no browser job:** `docs/`, `.claude/`, `LICENSES/`, `AGENTS.md`, `README.md`, `tools/gis/`, `tools/map/`, `tools/plan/`, `tools/coverage-matrix/`, `tools/qa/` (except `golden-diff*` and `check-shards*`), workflows whose name does not start with `e2e-`, `stations/shinjuku/test/`, `stations/ikebukuro/test/`, and `*.test.ts` or `*.test.mjs` files that Vitest runs.
- **The grand page** is `apps/web/grand.html`, `apps/web/src/grand/`, and `tests/e2e/specs/44-grand.spec.ts`. The Explorer also loads `southWalk.ts` and its dependencies here. Changes to those shared files run the usual jobs plus `grand`, even on their own. When a PR changes a Grand-only file along with other app files, `grand` runs beside the usual jobs, on a draft too. The usual jobs also include `grand` when a PR changes the Explorer return link (`apps/web/src/ui/grandReturn.ts`, `apps/web/src/ui/app.ts` or `apps/web/src/styles.css`) or one of the five files the page imports from `stations/shinjuku/data/` (`department-stores.json`, `depato-floors.json`, `depato-rollout.json`, `surface.json` and `survey-city.json`). This applies on drafts too. The one-station rules still apply. Its link on `index.html` and its entry in `vite.config.ts` count as the main site.
- **Only a PR to `main` skips jobs because of its files.** `e2e-full` belongs to the commit, so a skip that was right for another base would stay green after a retarget to `main`. With any other base, a ready PR or a `full-ci` draft runs everything.
- **Not on the list:** `REUSE.toml` (read by the site build) and, although under `docs/`, `docs/research/field/ikebukuro-route.md` and `docs/research/field/shinjuku-route.md` (built into the field recorder page) and `docs/assets/img/` (read by the look-compare spec). If the site starts to import something else from the list, take it off the list in the same PR.
- An unknown path, an empty or incomplete file list, or an API error runs everything. A rename counts under both names.
- **Store floors (`35-store-atlas.spec.ts`, phone)** is a step of `e2e-smoke (walk-hud)`. It runs daily and by hand. In the full set of a PR to `main` it runs only when the PR changes that spec or the store directory code (`apps/web/src/explorer/storeAtlas*`, `apps/web/src/ui/storeAtlasPanel*`, without unit tests), or when the file list is incomplete. With any other base it always runs in the full set.
- **The old Shinjuku walk (`next=0`)** has its two journeys in the daily and by-hand runs only, never on a PR (Owner, 2026-12-27 JST). A PR that changes that walk should run the workflow by hand on its branch.
- **The extra rows** repeat the ride around the four stations, the Central 2 walks, the searches and the ticket gate notice on the phone, and that ride in its second direction, which no core row covers. A PR runs them when no newer browser run waits for a slot at the moment its own run starts, when it changes one of those specs, or when the queue cannot be read. They always run daily, by hand and with `full-ci`. In the 73 failed runs from 2026-12-12 to 2026-12-27 JST none of them was the only one to fail.
- **A failed daily run** opens the issue "Daily browser run failed on main", or comments on it while it is open.
- **To test a draft in full,** add the label `full-ci`. Other labels do nothing. Removing `full-ci` takes effect at the next push.

**When changing browser groups**, keep one WebGL worker per runner. `ROWS` in `tools/ci-scope.mjs` names each shard explicitly. Run the [collection check](map/e2e.md#tests-ci-runs) before pushing. For groups that run several specs, keep each Playwright invocation under a separate subdirectory of `artifacts/test-results/` so a later invocation cannot clear an earlier failure. Search and ticket gate screenshots are in the evidence of the four rows with `search`. Put new specs on the core row with the least work: the slowest row holds up every merge.

**`e2e-full` says whether the full set this commit needs has passed.** It is a commit status on every PR head:

- green: the full set passed, or the files need no browser job;
- pending: jobs are still running, the run was cancelled, or a draft ran only the golden cameras;
- red: a needed job failed, was cancelled or timed out, or the list of changed files could not be read.

On a PR from a fork a job named `e2e-full` reports the same thing, because a fork's token cannot write a status.

Marking a draft ready, or adding `full-ci`, re-runs the browser run of the same commit. The new attempt replaces the draft's results, so an old failure does not block the merge. If the commit's full set already passed or is still running, nothing starts again. If `start` itself fails, re-run that job. GitHub allows a re-run for 30 days; after that, push a commit.

## CodeRabbit (free OSS plan)

gteki is a public repository with 0 stars, so it gets the **lowest open-source tier**. The limits below are from CodeRabbit's docs ([plans](https://docs.coderabbit.ai/management/plans), [review limits](https://docs.coderabbit.ai/management/rate-limits)) and from what the bot actually posted on this repo.

| Limit | Value for gteki | Source |
| --- | --- | --- |
| Auto review | **off**: public repos under 10 stars must trigger reviews by hand with `@coderabbitai review` | docs |
| PR reviews | **about 1 per hour per developer** (OSS range is 1–10, by star count) | docs; observed "Review limit reached … Next included review available in 59 minutes" (#118) |
| Files per review | **100**; larger PRs are skipped entirely | observed "This PR contains 111 files, which is 11 over the limit of 100" (#61) |
| Chat (`@coderabbitai` questions) | 25 | docs (OSS table) |
| IDE / CLI reviews | 1 / 3 per hour | docs (OSS table) |
| Refill | rolling window: an allowance comes back as an earlier review ages out, not at a fixed reset | docs |
| Adaptive throttling | heavy users get a slower refill; on paid plans "1 review/hour, one review at a time" after 60–80 reviews in 7 days | docs |

What counts as one review event:

- opening a PR;
- **each push** to an open PR, however many commits it carries (three commits in one push = 1; pushed one at a time = 3);
- `@coderabbitai review` or `@coderabbitai full review`;
- a GitHub web-UI edit, branch update (including "Update branch"), conflict resolution, force-push, rebase, reopen, or marking a draft ready.

**All lanes share one quota.** The limit is per developer, and every session pushes and comments as `nurockplayer`, so the whole project has about one CodeRabbit review an hour.

How we use it (#6):

1. The Codex review bot is the primary reviewer; CodeRabbit is the second opinion.
2. Trigger CodeRabbit **once, at the final head**, after Codex is clean and CI is green, and only for core/web, routing/walkability, rights/attribution or large station PRs. Skip docs, evidence, config and test-only PRs.
3. If it answers "Review limit reached" or "Review skipped", merge on the Codex result and say so in the PR. Do not re-trigger in a loop.
4. A P0/P1 from either bot blocks the merge; P2/P3 may become follow-ups.
5. CodeRabbit's run summary may say "Plan: Advanced"; the open-source review limits above still apply.

## Codex review bot

- It reviews automatically on PRs. Its state is in the `codex-review-state` marker in the PR comments; merge only when its `commit_sha` is the PR head and `has_unresolved_findings` is false (or the only open findings are accepted P2/P3 follow-ups).
- Re-trigger with `@codex review` only after fixing a P0/P1.
- If it is stuck for about 30 minutes, an independent read-only Claude review by a subagent that did not write the code may stand in, labelled as such on the PR.
