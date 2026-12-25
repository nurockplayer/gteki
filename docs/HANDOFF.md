# GTEki — Engineering Handoff

Updated: 2026-12-25 15:00 JST. This page says where the live state is kept. It holds no status of its own beyond the order of work, so it cannot drift from the sources below. The kickoff version (2026-10-20) is in git history.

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

On hold: the Oedo line's Shinjuku station, except its escalator ride. The v1.0 journey runs through that station, so its failing rows (J10, J11) wait too.

## Rules that do not change

- Route correctness and redistribution rights come before visual polish. Never invent station geometry; an unknown connection is not routable.
- The repository is public: no unlicensed station diagrams, map images, photographs, scraped POIs or meshes derived from them.
- An accepted slice is not a finished station. Whole-station coverage and L3 fidelity stay long-term goals.
