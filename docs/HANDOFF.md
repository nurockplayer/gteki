# GTEki — Engineering Handoff

Updated 2026-12-26 JST. This page says where the live state is kept. It holds no status of its own beyond the order of work, so it cannot drift from the sources below. The kickoff version (2026-10-20) is in git history.

## Where to look

| Question | Source |
| --- | --- |
| What is in the repo, and where | [Project map](map/INDEX.md) |
| What "done" means for v1.0, and what passes today | [Release journey](release/journey.md), generated in part from [plan.yaml](release/plan.yaml) |
| Station contract, G0–G4 | [Acceptance](acceptance.md) |
| Which lines, stores and places are covered, routed or missing | [Coverage matrix](research/coverage-matrix.md) |
| Which facts are due for a re-read | [Freshness checklist](research/freshness-checklist.md) |
| Rights for each source | [Source register](research/source-register.md), [NOTICE](../NOTICE) |
| Look and hero targets | [Visual direction](visual/direction.md) |
| Checks, required statuses and review limits | [CI limits](ci-limits.md) |
| Paused work that must stay recoverable | [#2335](https://github.com/nurockplayer/gteki/issues/2335) |

## Order of work

Owner decisions, 2026-12-25 JST. Finishing the project comes first.

**Direction**

- **Quality:** the look and detail built from the Yamanote work onward is the standard. Versions from before it are phased out step by step, and some are dropped without further work. Don't polish or fix an old version that is due to go.
- **Escalators:** make the ride shorter to watch while everything stays true to reality. Length, slope and step speed are not changed.
- **Passages:** close off as few as possible.

**Order**

1. Make the newer look the default ([#2255](https://github.com/nurockplayer/gteki/issues/2255)), starting with Ikebukuro, and fix the stutter ([#2162](https://github.com/nurockplayer/gteki/issues/2162), [#2165](https://github.com/nurockplayer/gteki/issues/2165)).
2. Connect places that search finds but no route reaches: exits, gates, toilets.
3. Crowd variety, wall detail, and an Ikebukuro opening that starts in the scene.
4. Tokyo and Shibuya ([#2400](https://github.com/nurockplayer/gteki/pull/2400), then [#2404](https://github.com/nurockplayer/gteki/pull/2404)) merge after step 1.

The Owner paused work on the Oedo line at Shinjuku, except for its escalator ride. Keep J10 on hold. Read the individual [journey rows](release/journey.md#the-table) for current verdicts. The release candidate needs J1–J14 at one commit on desktop and phone.

## One change, one owner, one reproducer

Choose a journey or a data gap from the sources above. Check current holds and open work before assigning it. In the brief give the starting SHA, the files one agent owns, a player action with its expected result, the evidence that would disprove success, and the smallest test command. Assign shared UI, generated outputs and the final walkthrough to one integrator. Each worker returns its commit, the exact command and result, and what remains unknown. Combine the changes before recording final evidence.

- **Fresh worktree.** Use the pinned pnpm. A normal container run installs the root lockfile. For repeated host work in a trusted worktree, use `tachi-run --host --cpu -- pnpm install --frozen-lockfile` once and repeat after lockfile changes. Use Node 24 for root, Node 26 for the separate GIS project. Never share a writable dependency tree or build outputs between candidates.
- **While editing.** Give Vitest the exact test paths. Use `tachi-run --host --cpu -- pnpm exec vitest run --maxWorkers=1 tools/map/map.test.ts` for an installed host tree, or drop `--host --cpu` for a disposable container. For GIS, use Node 26 in `tools/gis` with its own frozen lockfile. Group its install, targeted test and typecheck into one `tachi-run` call to queue once. Browser-only collection is documented in the [E2E map](map/e2e.md#tests-ci-runs). Keep real browser runs in the heavy queue.
- **Before integration.** Run `pnpm map:gen` after public exports or scripts change. Inspect the diff for unintended files. Run `tachi-run --host --cpu --memory 3g -- pnpm prepush` on the installed tree. Add `pnpm plan:check` for release changes and each affected station's own typecheck. The push hook can skip a worktree without dependencies. These fast checks do not replace the required checks, review or visual acceptance.
- **Handoff.** Identify the tested SHA and mode, station, locale, viewport and route endpoints. Record each direction and fare profile separately. Keep real-device, GPU, art and Owner judgements distinct from software-rendered flow checks. Attach only redistributable evidence. On a new SHA repeat affected checks before carrying a verdict forward.

## Destination audit

After the frozen install, save the JSON for exits, ticket gates, platforms and toilets in all four public station bundles. To reproduce a gap, give the next agent the station, POI ID, query, route state and peer IDs from one row. For example, to list searchable Ikebukuro toilets with no connector from a saved report, use

```sh
tachi-run --host --cpu -- sh -ec 'mkdir -p .qa && pnpm coverage:destinations > .qa/destinations.json'
jq '.stations[] | select(.station == "ikebukuro") | .rows[] |
    select(.category == "toilet" and .rank and .route == "missing_connector")' .qa/destinations.json
```

- `rank` is the POI's position in the first eight results of the search index for its first Japanese name, falling back to its first name. A null rank tells you to check ambiguous names or ranking. Aliases, UI overrides and nearby-exit suggestions can give different results.
- `from` and `to` name a peer that can reach this POI and one it can reach, using the default ticketed profile. Gates are checked against exits, other destinations against gates. A round trip needs the same peer both ways. Different peers, a one-way route, no eligible peer and a search budget limit remain distinct.
- `missing_connector` calls for checking entrance evidence. A `geometryOnly` graph can support an illustrative scene while withholding directions. Never enable a route based only on geometric proximity. Confirm any candidate with the existing journey and guide checks, then exercise the player flow. The report gives no field, accessibility or art approval.
- Run `pnpm coverage:matrix --check` through the same runner to check the two-station research table. Run without `--check` for all blocked step-free pairs. Preserve hand-written rights and field evidence when refreshing counts.

## Rules that do not change

- Route correctness and redistribution rights come before visual polish. Never invent station geometry; an unknown connection is not routable.
- The repository is public: no unlicensed station diagrams, map images, photographs, scraped POIs or meshes derived from them.
- An accepted slice is not a finished station. Whole-station coverage and L3 fidelity stay long-term goals.
