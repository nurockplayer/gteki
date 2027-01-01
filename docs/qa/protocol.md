# GTEki — Lane F browser QA protocol

**Owner:** Lane F ([#12](https://github.com/nurockplayer/gteki/issues/12)). This protocol feeds the joint release gate in [#6](https://github.com/nurockplayer/gteki/issues/6). It produces evidence. It does not grant acceptance. Passing automated checks never substitutes for a reviewer watching the recordings and judging L2 ([acceptance.md](../acceptance.md)).

## What is under test

- **Product entry point:** the shared explorer (`apps/web`), opened with `?station=<key>`. It is what a user loads, so G1–G3 verdicts are judged here first.
- **Lane clients:** the Shinjuku lane app (`stations/shinjuku/app`) and the Ikebukuro preview (`stations/ikebukuro`) are captured as secondary evidence. A visual that exists only in a lane client is reported as such. It is never credited to the product.
- **Exact code:** `tools/qa/run-candidate.sh` builds a detached local worktree from exact refs, merges stacked PRs locally (never pushed) and records every SHA in `manifest.json`. A report without that manifest is not evidence.

## How to run

```bash
tools/qa/run-candidate.sh "$TMPDIR/gteki-qa" origin/main
```

For stacked PRs, pass the base ref followed by each ref to merge:

```bash
tools/qa/run-candidate.sh "$TMPDIR/gteki-qa" origin/claude/gteki-shinjuku-station-on-core origin/feat/ikebukuro-g0-slice -- --project=desktop-chromium
```

Phone projects only run tests tagged `@phone`:

```bash
tools/qa/run-candidate.sh "$TMPDIR/gteki-qa" <base> <refs...> -- --project=phone-webkit --project=phone-chromium
```

First-time setup is `pnpm install --ignore-workspace` in `tests/e2e`. The harness is deliberately not a workspace member, so Lane F never edits root workspace files owned by Lane C. The `desktop-chromium` and `phone-chromium` projects drive ego-lite on the dev Mac (the machine's browser policy rules out Chrome), or the executable in `GTEKI_BROWSER`; without either they fall back to Playwright's bundled Chromium. WebKit comes from Playwright's cache. `manifest.json` records the browser used.

Outputs go to `tests/e2e/artifacts/`, which is git-ignored:

- `evidence/<project>/`: PNG frames and JSON measurements.
- `test-results/`: one `.webm` per test, plus traces on failure.
- `html/`: the Playwright report.

`tools/qa/contact-sheet.sh` tiles frames for review.

## Browsers and windows

- Walking checks and screenshots done by an agent use the Owner's running ego-lite in the background, in the agent's own task space (the `ego-browser` skill). They start no second browser.
- Tests and measurements in this repo (`run-candidate.sh`, `l2-pack.sh`, `shinjuku-b-checks.sh`, `pnpm measure:gpu-fps`, `perf-replay.mjs`, `capture-compare.mjs`, `scene-quality.mjs`) start their own ego-lite with a temporary profile, with no visible window (`headless: true`), and close it at the end. GPU runs pass `--use-angle=metal` and stop with a clear message on a software renderer.
- A visible window opens only when someone asks for it explicitly on the command line: `--headed` on `pnpm --dir tests/e2e exec playwright test --config=playwright.gpu-fps.config.ts --headed` or `node tools/qa/perf-replay.mjs <list> <out> --headed`.
- Without a window, frames are capped at 60 Hz and read easier than on a 120 Hz screen: on 2026-12-30 JST, at the same commit, the phone whole walk had a p5 of 59.5 fps without a window and 38.2 fps with one. Use runs without a window to compare commits, and compare only runs of the same mode. They do not prove a frame-rate row such as J12: that takes a `--headed` run on an idle host. The limits are the same in both modes.

## Suites

| Spec | Interaction | What it shows | Hard asserts | Recorded only |
|---|---|---|---|---|
| `01-smoke` | URL open, station switching | Scene loads (not the L0 fallback). Honest banner. Coverage dialog. Station switch drops the old state. | Page errors, failed requests, labels painted over UI | Load time, image exposure stats, label clutter |
| `02-navigation` | `__gteki` hooks, then visible search UI | Per-scenario route goldens: length, floors, unknowns, edge modes, narration. Fail-closed cases. Deep-link reload. Search → card → instruction preview → provenance. | Expected ok/fail, step-free uses no stairs, unpaid-only crosses no fare line, unknown badges visible | Goldens in `specs/__goldens__` (diff = review) |
| `03-guided-walkthrough` | Real clicks: search fields, Start guide, HUD speed | Recorded guided walk on the HUD's fast tier (6.8 m/s; ×4 before #64). A frame every 3–4 s with the HUD instruction, avatar position, exposure and label overlap. | Ends at the destination, arrival feedback, several instructions shown | FPS / draw calls during the walk |
| `04-free-walk` | Real mouse-look drags + `W` via `simulate()` | Can a player physically walk each verified route under the explorer's own walls, colliders and ground rules? Wall probe from each spawn. | No blocks, no off-surface height (also on approximate arrivals), reaches the goal, a 30 s run ends inside the scene bounds and either within 15 m of a walkable edge on its level or inside a mapped, unrestricted plan space on its level | Blocked positions with screenshots. Lift rides are logged as simulated jumps. |
| `05-performance` | Hooks + held `W` | Load, overview, guide and walk frame times. Draw calls per frame. Heap. Transfer size. The actual WebGL renderer string. | none | Everything. No FPS threshold is asserted (acceptance forbids ungrounded thresholds). |
| `06-repros` | Hooks + real drags + fixed keys | Minimal reproductions of reported defects, independent of the autopilot | The defect's own condition | Stop positions, 3rd/1st-person frames |
| `07-lane-apps` | Lane hooks | Lane client frames for side-by-side visual comparison | none | Frames, stats |
| `08-step-probe` | Real drags + `W`, opt-in via `GTEKI_PROBE=<station>:<from>><to>` (several, comma-separated, give one test and one `<station>-step-probe-<from>-<to>.json` each) | Re-walks each routed step alone from its from-node along the exact edge geometry, with no nudges. Separates autopilot steering from scene geometry before a free-walk block is filed. | Steps ending > 1 m short | Per-step end position, screenshots of short steps |
| `09-label-fade` | Real drags + `simulate()`, 8 poses per walking route | POI label fade evidence for human review. Per pose: live frame (a), same frame with labels hidden (b), and (b) annotated with a box per visible label, red = faded by occlusion, amber = a selected route endpoint faded only for being on another floor (not occlusion evidence), green = shown, + at the CSS2D anchor (the rect's centre) (c). A red label with no drawn geometry in its sight line in (b) is the defect (e.g. a hidden camera-only cap). | Soft only: at least half the poses show a visible label | Per-pose label list (text, rect, anchor, occluded, selected, opacity), `__gteki.labels()` counts, avatar, camera, total faded / off-floor / shown |
| `10-look-compare` | Dev-only look harness (`apps/web/qa/look.html`), no interaction | Tracks #94: the game's baseline look vs Lane E's Blender renders at the same camera (vertical_demo/`hero`, concourse_demo/`gates_closed`), 1600×900 at DPR 1. Tiers: desktop (`quality=high&tier=full`, desktop project only), phone (`quality=low&tier=full`) and phone-kit (`quality=low&tier=mobile`); the phone tiers also run in the phone projects. Per case: screenshot, side-by-side (reference left, game right) and RMSE against the reference JPG in `docs/assets/img`. RMSE is relative evidence from a desktop GPU, never a gate, and does not replace human visual review. `run-candidate.sh` starts a Vite dev server on port+1 for it (`GTEKI_LOOK_URL`; `pnpm build` does not emit `look.html`); the spec skips without it. | Soft only: harness reached ready, screenshot and reference exist for every case | RMSE, draw calls and median frame ms per case (`look-compare.json`), screenshots, side-by-sides |
| `11-overview` | Open each station, no interaction (`@phone`) | Tracks #109: the opening overview against its acceptance numbers. Screenshot, image stats, label rects from the DOM. Framing is a proxy (no hook exposes the camera or the routable bounds): the spread of routable label anchors as a share of the viewport's shorter side, plus `labelSpread` from `labelUiOverlaps`; a direct measure is recorded as null until a hook exists. Exits: on screen, and a hidden exit (declutter, #114) is chosen through the search UI and must show as a selected label. | Soft: near-black <= 30 %, mean luminance 40-200/255, 0 overlaps among visible non-faded labels, C1 (no label over UI), overview mode on open, an exit label on screen, routable label spread 50-80 % of the shorter side | `<station>-overview.json`: stats, full label list with rects and classes, faded-label overlaps, counts per category, `__gteki.labels()`, exit reachability. Screenshot `<station>-11-overview.png`. Does not replace human review. |
| `12-wayfinding-cues` | Same UI path as 03 (search fields, Start guide, HUD fast tier), `@phone`, Ikebukuro `westb1-exit4` and `jrc2-exit35` | Tracks #108: cue spacing along the guided leg. Cues come from the route geometry and `scene/signage.json` (signs within 8 m of the route, incl. #126's `sign-rep-*` when present), graph junctions (interior nodes of degree >= 3) and, listed apart, the access-unverified fences; no hook says what is on screen. A sample every ~2 s (~3 s on phones) of HUD instruction, avatar progress and the cues within 25 m ahead (a rough proxy for what is on screen). | Soft: route exists, fast tier, several HUD instructions, largest gap between sign/junction cues <= 30 m (the route geometry, not the screen, decides it; also asserted in flow-only CI runs) | `ikebukuro-cues-<walk>.json`: every cue with arc length, gaps (also with fences, and for front-facing signs only), per-sample record, stagnant runs (same instruction and cues ahead over > 30 m), up to 8 frames. Facts-only sourcing and the phone-tier check stay with the side-by-side review. |
| `13-follow-camera` | Real clicks as in `03` (search fields, Start guide, fast tier); First person / End guide / Overview HUD buttons for the lens test | Follow camera on the walks with hanging signs, stairs, escalators and tight corridors (Shinjuku exit1-platform, platform-exit2 = #70's exit:2 street stair; Ikebukuro jrc2-exit35, westb1-exit4), sampled in-page every 500 ms (`GTEKI_CAM_SAMPLE_MS`): camera and avatar position, camera-to-head distance, at the minimum-distance clamp (`FOLLOW.minDistance` read from the candidate source), route step mode, vertical/horizontal FOV, aspect and the avatar's height share of the viewport (exact projection of the matrices the renderer uploads, so no app hook is needed). Screenshots only every 3rd loop or when a metric crosses a threshold, for near-black stats; flagged frames are saved. A second test per station records the FOV on every animation frame around Start guide, First person on/off, End guide and Overview (#94/#136 lens trial). JSON carries the candidate SHA, so two runs (main vs a PR) can be diffed. | Soft only: worst near-black frame per walk <= 0.10 (#49); camera not held at the clamp for more than about 1 s; whole route sampled and arrival shown; lens ease: no FOV change > 5 deg between consecutive frames (First person, End guide, Start guide) and final FOV matches the source's declared value (Overview is a snap by design in #136, recorded) | Fraction of samples at the clamp, frames with camera-to-head < 1.0 m ("crowded", #70 is open), overhead-blocker presence (always null: not exposed), FOV curves, per-step-mode summaries (`<station>-camera-<walk>.json`, `<station>-camera-fov-ease.json`) |

### CI smoke

The full browser set runs on ready PRs, on drafts with the label `full-ci`, and once a day on `main` at about 04:30 JST. A plain draft runs only the golden cameras, and a PR whose files cannot affect the site runs no browser job. The status `e2e-full` is green only when the full set a commit needs has passed; the rules are in [CI limits](../ci-limits.md#which-browser-jobs-run).

In the full set, the `e2e-smoke (smoke)` job runs `01-smoke` and `03-guided-walkthrough` on `desktop-chromium`, on a GitHub runner with software WebGL (SwiftShader, selected by `CI=1` in the config, at 960×600 on the explorer's low-quality path). There, `03` runs flow-only (`GTEKI_GUIDE_FLOW_ONLY=1`): it checks that the guide starts, the fast tier is selected and the HUD instructions advance, then stops. It takes no screenshots, since under SwiftShader a screenshot can wait past its 15 s timeout. At about 7 fps, with the explorer's 0.05 s frame cap, no walk can arrive within the job, so arrival and distance are judged only on GPU runs. It starts as a non-required check and becomes required after about a week of stable runs ([#76](https://github.com/nurockplayer/gteki/issues/76)). It catches regressions in scene loading and the guide flow. Visual and performance verdicts still come only from GPU runs on the dev Mac: a SwiftShader run is never evidence for them.

### Shinjuku B-checks

`tools/qa/shinjuku-b-checks.sh <workdir> <base-ref> [merge-ref ...]` is the one-command acceptance run for a Shinjuku candidate ([#61](https://github.com/nurockplayer/gteki/pull/61)): B1–B8, C3 ([#70](https://github.com/nurockplayer/gteki/issues/70)) and phone speed. It wraps `run-candidate.sh` (exact candidate, manifest) and runs only the Shinjuku-relevant tests on all three projects, with one worker and traces off: `01` (opens), `02` (scenario goldens), `03` (both guided walks), `04` (the wall probe, not the long free walks), `05` (performance) and `08` with the S1 and S2 probes (`GTEKI_PROBE`, desktop only). It then runs `tools/qa/summarize-b-checks.mjs`, which writes `tests/e2e/artifacts/b-checks.md` and `b-checks.json` (one row per metric, so later runs can be diffed). The summarizer also runs on its own: `node tools/qa/summarize-b-checks.mjs <evidence-dir> [--candidate <dir>]`.

Run it on an idle host. `05` reports the phone walk fps, and a replay or another heavy job lowers it (the `b511263` iPhone 15 emulation read 40.2 fps under load).

| Item | Source | Rule | Verdict |
|---|---|---|---|
| B2 black voids | `03` per-frame near-black | max over both walks ≤ 0.10 on every project. Clipped white is listed, not judged | PASS / FAIL |
| B3 north switchback | `08` S1 probe | every step ends ≤ 1 m from its end and \|dz\| ≤ 0.6 m (the asserts in `08`) | PASS / FAIL |
| B7 second walkable surface | `08` S2 probe | same thresholds | PASS / FAIL |
| B4 overview draw calls | `05` overview max | no regression past `b511263` (279 desktop / 127 phone); above main (913 / 314) is FAIL | PASS / GAP / FAIL |
| B5 exit display names | `pois.json` of the candidate | no two exit POIs share a display name. Without `--candidate` only the `09` labels are available and the result is GAP, never PASS | PASS / GAP / FAIL |
| B6 step-free Exit 1 → platform | `02` summary | the step-free scenario is `ok:false`, reason `no_path` | PASS / FAIL |
| B8 B3 containment | `04` wall probe | `04`'s own rule: run < 95 m, inside the scene bounds, and < 15 m from a walkable edge or inside a mapped unrestricted space | PASS / GAP / FAIL |
| Phone speed | `05` walk fps | ≥ 55 fps on every project, valid GPU renderer. Below that is GAP: rerun on an idle host before judging | PASS / GAP |

A row whose evidence is missing says `n/a (not run)`; the script never prints PASS without the data.

**Still needs human eyes:** B1 (camera above the slabs: the `exit1-platform` frames must be interior views under lit ceilings) and C3 (the camera crowding the avatar on the exit:2 street stair: the last frames of `platform-exit2`, around `-10` on desktop). The summarizer lists those frame files and the `sceneInfo` camera-blocker count but marks both `needs eyes`. A passing table is evidence for the reviewer, not acceptance.

### Real vs simulated, stated per run

- Search, clicks, HUD buttons and keyboard are real browser input.
- Guided playback advances in real time.
- Free walk advances the explorer's own deterministic 60 Hz step (`__gteki.simulate`). It uses the same `stepWalk` collision code as real input. Mouse-look is real pointer drags.
- Elevator rides are not walkable in the explorer. The autopilot jumps to the far node and logs it.
- Phone projects are Playwright device emulation: an iPhone 15 profile on WebKit and a Pixel 7 profile on Chromium, both with touch. **This is not a physical device.** Physical-device checks stay a GAP until someone runs them on hardware.
- Headless ego-lite (Chromium 160 on 2026-12-30 JST) is launched with `--use-angle=metal`. The probe records the WebGL renderer, and any run reporting SwiftShader is invalid for performance.

## L2 review (human / independent model)

Automated checks only gate regressions. For each station, the reviewer:

1. Watches the guided-walk recordings end to end on desktop and phone.
2. Scores the frames against the L2 list in acceptance.md: believable scale, station-specific landmarks, materials and light, wayfinding, movement feedback, readable UI, sound.
3. Separates the shared explorer from the lane client.
4. Lists deliberate simplifications versus defects.
5. Records the reviewer's model and effort, only if that model actually ran.

The per-station rubric (criteria, the four required evidence items, which row is automated and which is human, how the independent review is run) is in [l2-acceptance.md](l2-acceptance.md). `tools/qa/l2-pack.sh <station> <workdir> <base-ref> [merge-ref ...] [-- <playwright args>]` runs one station's tests from `01`-`05`, `09` and `11`-`13` (the `04` wall probe only; `12` is Ikebukuro's) on `desktop-chromium` and `phone-webkit`, then `tools/qa/l2-pack.mjs` writes `tests/e2e/artifacts/l2-pack-<station>/l2-review.md` and `l2-pack.json` (rubric with automated rows filled in, human rows `needs eyes`, contact sheets). It reports evidence and never says PASS for a human row.

## Verdict vocabulary

G0–G4 use **PASS / GAP / HOLD / FAIL** per [acceptance.md](../acceptance.md):

- **GAP:** missing evidence or scope.
- **HOLD:** blocked on an Owner, rights or field decision.
- **FAIL:** demonstrated defect against the gate.

Lane F reports. The Owner decides merges and releases.
