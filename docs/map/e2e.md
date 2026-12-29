---
area: e2e
owner: gteki-fa
updated: 2026-12-30 JST
---
# Browser e2e harness (tests/e2e)

## What it does
Standalone Lane F Playwright harness (@gteki/e2e, @playwright/test 1.64.1). It is not a workspace member and has its own pnpm-lock.yaml. It drives a GTEki checkout named by GTEKI_ROOT (serving built apps/web with `vite preview` on GTEKI_PORT, default 5270) or a running server named by GTEKI_BASE_URL. One worker, no retries. Chromium projects use ego-lite on the dev Mac (`tools/browser.ts`; GTEKI_BROWSER overrides; never Chrome) and Playwright's bundled Chromium where ego-lite is not installed. ego-lite reports the screen size a project asks for, so a desktop screen under 700 px gets the low tier. CI=1 selects software WebGL (SwiftShader) and a 960x600 desktop screen. Specs assert DOM and HUD state, and measurement specs are observation only.

## Main files and functions
- `tests/e2e/playwright.config.ts:11-13` — port, baseURL and GTEKI_ROOT from the environment.
- `tests/e2e/playwright.config.ts:32-49` — defineConfig: testDir specs, workers 1, timeout 240 s, artifacts under artifacts/.
- `tests/e2e/playwright.config.ts:50-57` — webServer: vite preview of GTEKI_ROOT apps/web (skipped when GTEKI_BASE_URL is set).
- `tests/e2e/playwright.config.ts:58-90` — projects: desktop-chromium, phone-webkit, phone-chromium, phone-iphone15-chromium.
- `tests/e2e/lib/gteki.ts:76-86` — openStation(): opens a station URL and waits for the phase.
- `tests/e2e/lib/gteki.ts:66-73` — watch(): collects console, page errors and failed requests.
- `tests/e2e/lib/gteki.ts:99-117` — hooks: window test hooks used by specs.
- `tests/e2e/lib/gteki.ts:222-230` — stationData(): reads a station's JSON from GTEKI_ROOT for comparison.
- `tests/e2e/lib/gteki.ts:308-335` — routeWaypoints(): turns route steps into waypoints.
- `tests/e2e/lib/cues.ts:89-111` — cuesAlong(): sign, junction and fence cues along a route; `tests/e2e/lib/cues.ts:73-79` loadFences().
- `tests/e2e/lib/camera.ts:272-297` — toSample(); `tests/e2e/lib/camera.ts:357-378` summarise(); `tests/e2e/lib/camera.ts:428-448` analyseFovEase(): follow-camera metrics.
- `tests/e2e/lib/footSlide.ts:47-80` — stancePhases(); `tests/e2e/lib/footSlide.ts:108-120` summarize(): foot-slide metrics.
- `tests/e2e/lib/overview.ts:21-41` — labelBoxes(); `tests/e2e/lib/overview.ts:44` overlapPairs(): label overlap checks.
- `tests/e2e/fixtures/scenarios.json` — per-station routing scenarios (id, from, to, expect ok/fail/record, walk).
- `tests/e2e/specs/__goldens__/02-navigation.spec.ts/` — route goldens (ikebukuro-routes.json, shinjuku-routes.json).

## Data flow
- Config reads GTEKI_ROOT → serves the built apps/web → specs open each station through lib/gteki.ts openStation → the explorer reports state through hooks and the probe script → specs compare it with stationData (station JSON on disk) and the goldens.
- Output: artifacts/results.json (JSON reporter), artifacts/html (HTML report, local only), artifacts/evidence and artifacts/test-results (per-test JSON, screenshots). Rows with a Central 2, ride or search shard upload evidence and test-results even on success. Other smoke runners upload failure evidence only.

## Tests CI runs
.github/workflows/e2e-smoke.yml, job e2e-smoke (ubuntu, Node 24, 50 min timeout). Triggers: pull_request with no path filter, daily on main at about 04:30 JST, and workflow_dispatch. `tools/ci-scope.mjs` picks the jobs: a plain draft gets only the golden cameras (`docs/ci-limits.md`). `e2e-full`, which reports whether the jobs passed, is a required check on `main` since 2026-12-25 JST. Steps in order:
- At the repo root: `pnpm install --frozen-lockfile`, then `pnpm build`.
- In tests/e2e: `pnpm install --ignore-workspace --frozen-lockfile`, then `pnpm exec playwright install --with-deps chromium`.
- In tests/e2e with GTEKI_ROOT set to the workspace and GTEKI_GUIDE_FLOW_ONLY=1: `pnpm exec playwright test specs/01-smoke.spec.ts specs/03-guided-walkthrough.spec.ts --project=desktop-chromium --trace=off` (10 min cap).
- Group `walk-hud`: 32 and 34 on desktop and phone, then 35 on `phone-chromium` only. 35 runs daily, by hand, and in the full set of a PR that changes the spec or the store directory code (#2383).
- `ROWS` in `tools/ci-scope.mjs` assigns the cold-open, Central 2 and search shards. From the root with root and E2E dependencies installed, run `tachi-run --allow-light --host --cpu -- node tools/qa/check-shards.mjs` to compare each split against Playwright's full list. This is collection only. Use the real browser to verify behaviour.
- For a local rerun of a return leg in 42, select both legs of the serial journey (grep `Fountain Plaza` or `Seibu Annex`). The second test continues on the page left by the first.
Local runs of the full suite need a real GPU for 05 and the visual specs. Run them through tachi-run (`tachi-run --heavy --host -- <command>` for GPU work).

## Selected specs
- 01-smoke — each station opens at phone width, renders its scene and states its limits; switching stations drops the previous state. (CI)
- 02-navigation — route regression through the real explorer for both stations, checked against the goldens.
- 03-guided-walkthrough — guided walk through the "fast" tier per scenario; in CI only the UI flow, arrival is not checked. (CI)
- 04-free-walk — collision-honest free walk along a route, versus the rail-based guide.
- 05-performance — observed frame and performance numbers on this host, not a pass/fail budget; GPU only.
- 06-repros — regression tests for reported Lane F defects (e.g. Ikebukuro Exit 18 U-stair walkable both ways).
- 07-lane-apps — each station lane's own client (Shinjuku lane app, Ikebukuro lane preview), served by tools/qa/run-candidate.sh.
- 08-step-probe — re-walks each routed step alone to confirm a "blocked" free-walk result by eye.
- 09-label-fade — POI label fade probe over the CSS2D label layer.
- 10-ikebukuro-context-budget — draw-call and triangle budget for the Ikebukuro street-context layer (#110), phone tier.
- 10-look-compare — look-gap tracker against the Lane E Blender reference renders (#94).
- 11-ikebukuro-repeater-signs — screenshots and atlas-size probe of the five repeater signs (#108, #180).
- 11-overview — overview of the slice: framing, label clarity and decluttering on long guided walks.
- 12-wayfinding-cues — wayfinding cues (signs, junctions, fences) along guided legs, sampled.
- 13-follow-camera — follow-camera acceptance (#49, #70, #94, #136 lens trial).
- 13-ikebukuro-vantage-shots — vantage shots of gates, rails and street exits (#94, #181).
- 14-rail-ride — JR ride demo from the Ride train button: Ikebukuro to Shinjuku and back (#240), from a Central 2 platform, and around the four stations in both directions. CI runs one direction and the platform 1 ride on `ikebukuro-central-desktop` and the platform 6 ride on `cold-open-phone`; the other direction, and the phone rounds, are extra rows (`rail-one-way`, `ikebukuro-central-phone-2`). Each uses a separate output directory.
- 15-credit-bar — the persistent credit line (#187) at 375 px in English and Japanese.
- 16-webkit-gpu-repro — minimal repro for the WebKit GPU-process spike, idle 20 s, phone-webkit.
- 17-shinjuku-sign-read — Shinjuku hanging-sign readability on the phone tier after the atlas was halved (#276, #279).
- 18-reduced-motion-lens — follow lens changes in one frame under prefers-reduced-motion (#136).
- 19-avatar-baseline — #339 F0 avatar baseline: foot slide, captures and frame time.
- 20-recognition — #342 Q5 recognition-proxy captures (OCR, proxy table).
- 21-vertical-shots — vertical transport before/after: Shinjuku escalator bank and Exit 1 stairs at fixed cameras, both tiers, plus a walk down and up the bank (`docs/visual/vertical-gap.md`).
- 30-journey — Shinjuku cold open and guided-walk reel, with per-sample metrics and contact sheets.
- 32-gpu-fps — `pnpm measure:gpu-fps` builds production and runs the default morning journey in GPU Chromium with no visible window (`headless: true`; Playwright `--headed` opens one) via `tests/e2e/playwright.gpu-fps.config.ts`: desktop 960×600 on a 1280×800 screen (high tier) and phone 412×839 (low tier), both scale 2, phone touch/mobile with CDP 4× CPU throttling. Raw rAF deltas, route distances/steps, median/p5 fps, worst sliding 1 s window and below-target stretches go to `tests/e2e/artifacts/gpu-fps/{desktop,phone}.{json,md}`. Run through `job-run --id gpu-fps-j12 --artifact tests/e2e/artifacts/gpu-fps -- tachi-run --heavy --host -- pnpm measure:gpu-fps` after installing root and standalone e2e dependencies. Phone is a Mac GPU stand-in, not phone hardware; J12 scoring stays with the lead.
- 35-store-atlas — Store floors: pick a store and floor, close, reopen, route to an exit, and search after closing. (CI: daily and store directory PRs, phone)
- 42-ikebukuro-central — Central 2 return journeys, including the B1 plaza and 1F–RF Aquarium lift, bilingual train search and directed checks between every enabled stop in the loaded station. CI splits each viewport by test. Desktop runs on `ikebukuro-overview`, `smoke` and `ikebukuro-central-desktop`; phone on the extra rows `ikebukuro-central-phone` and `ikebukuro-central-phone-2`. The sweep checks high and low respectively. See `docs/qa/ikebukuro-delivery.md`.
- 44-grand — board at Shinjuku, visit the Tokyo and Ikebukuro Explorer pages and ride back. Walk to Marui Men and Takashimaya South, enter Isetan and use its escalator and floor directory. CI runs one desktop-chromium worker with software WebGL, with 12 minutes for the spec step and 18 minutes for the `grand` job.
- 43-search-route-walk and 44-gate-notice — desktop in two shards on `walk-hud` and `cold-open-phone-2`, phone on the extra row `ikebukuro-central-phone-2`.
- journey (shinjuku) CI job — runs the reel on desktop and phone Chromium and uploads it whenever the full set runs. PRs run the current walk (`next`); the old walk behind `next=0` runs daily and by hand.
- walkscan — opt-in GPU route-wide player-view floor scan, with ray measurements and contact sheets (#1032).

## Pitfalls
- SwiftShader numbers are invalid for performance or visuals; CI checks flow only.
- `e2e-full` is a required check on `main` since 2026-12-25 JST. It reports on every PR; the browser jobs behind it are not required one by one.
- Specs 01 and 03 skip screenshots in CI (#76, #118, #246).
- Goldens (02) must be regenerated whenever route wording changes (#262, #258).
- webServer serves the root build: run `pnpm build` first, or the preview is stale. reuseExistingServer is false.
- Trace is on locally: long guided walks fill the disk (QA disk headroom is 1–4 GB). Specs 11-overview and 12 set trace off.
- Harness is not a workspace member: install with --ignore-workspace.

## Related PRs and issues
- #20 Lane F reproducible browser QA harness (origin of the suite).
- #91 non-required e2e-smoke job (01 + 03, SwiftShader).
- #76, #118, #246 CI flow-only and no screenshots in CI; #266 frame-rate independent 03 check.
- #61 Shinjuku E27 stage 2 QA fixes; #111 no_path refusal with relax (#4).
- #126 repeater signs; #180 wayfinding cues every ~30 m on B1 (#108).
- #141 acceptance harness for #94, #61, #109/#108, #49/#136.
- #320 QA tooling gaps; #340 F0 avatar baseline; #343 Q5 recognition proxy; #380 F0/Q5 follow-ups.
- #346 station identity loading card and overview (#342 Q4).
- Commits 85306867 and 6bcd1a84 regenerated the 02 goldens (no PR number in the log).
