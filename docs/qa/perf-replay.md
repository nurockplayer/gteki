# Performance replay of several commits

`tools/qa/perf-replay.mjs` plays the same walks and the same station changes on one or more commits and measures what a player gets: frame times, freezes and the time until the visitor can move. With two or more commits it compares them. It measures; it does not fix, and it sets no limits.

## Run it

```bash
job-run --id perf-main --artifact /private/tmp/gteki-2328/main -- \
  tachi-run --heavy --host --est 30m -- \
  caffeinate -d node tools/qa/perf-replay.mjs docs/qa/perf-replay.main.json /private/tmp/gteki-2328/main
```

The Ikebukuro walk to Exit 35, at one commit:

```bash
git fetch origin main
job-run --id perf-ike --artifact /private/tmp/gteki-perf-ike/main -- \
  tachi-run --heavy --host --est 25m -- \
  caffeinate -d node tools/qa/perf-replay.mjs docs/qa/perf-replay.ikebukuro.json /private/tmp/gteki-perf-ike/main
```

- 25 minutes is an estimate for the Ikebukuro list (1 commit, 2 devices, 3 repeats), not a measurement: about 3 minutes a run and 6 runs, plus one build.
- 30 minutes is an estimate for `perf-replay.main.json` (2 commits, 3 scenarios, 3 repeats), not a measurement: about 70 s a run and 18 runs, plus two builds. The software trial (one repeat) took 30 minutes on 2026-12-25 JST and says nothing about the GPU.
- It runs with no visible browser window by default, like `pnpm measure:gpu-fps`. `--headed` opens one when asked for explicitly on the command line; there the display must be on and the window must stay visible: a hidden page draws no natural frames, and its run is reported missing.
- Fetch the commits first. Each one is built in a temporary worktree. One commit is served to one browser at a time, and servers, browsers and worktrees are gone afterwards.
- When the Owner comes back, `tachi-run` stops the run and later starts it again. The second start is refused, because the directory already holds results of the first: start it by hand with a new directory. The worktrees of a stopped run are gone a few seconds after it.
- Results go to a new directory under `/private/tmp/gteki-<issue or PR number>/`, never into the repository.
- `--trial` tries the tool out on a software renderer, with a few steps instead of the walks, few pixels and the low quality tier. Its output is marked as not for judging. Without it a software renderer is refused before anything is built. ego-lite reports the screen size it is given, so a desktop trial gets the low tier in it as in Playwright's Chromium.

## The list

[perf-replay.main.json](perf-replay.main.json) is the list of the first command above, [perf-replay.ikebukuro.json](perf-replay.ikebukuro.json) that of the second.

- **commits**: one or more, written as in [capture-compare.md](capture-compare.md). The first one is the baseline of the others. One commit alone gives its numbers without a verdict column.
- **scenarios** (optional, default all, which includes `movement-ikebukuro` since 2026-12-27 JST):
  - `movement`: Shinjuku from ticket gate 1. Stand 5 s, walk 10 m by hand, turn, stop 3 s, then the first 60 m of the landing's guided walk.
  - `movement-ikebukuro`: Ikebukuro from JR Central 2 Gate, at the default address. The same stand, walk, turn and stop, then the guide all the way to Exit 35 on the street. The first step by hand replaces the landing and its "Guide to Exit 35" button with the card of that walk, so the tool presses the card's button, as a visitor has to. The guide first goes back along the way walked by hand, so it covers about 206 m (196 m without that detour; the route in the graph has 199.1 m).
  - `station-menu`: Shinjuku to Ikebukuro and back, twice, with the station list in the "…" menu. The page stays open. This is the change measured in #2165.
  - `station-link`: the same with the station names in the header. They load a new page.
- **devices** (optional, default `desktop`): `desktop`, `phone` and `phone-low` of capture-compare, all at two pixels per point. `phone-low` uses touch, the low quality tier and a processor slowed down four times. It stands in for a phone and is not one.
- **repeats** (optional, default 5): runs of each scenario. The order of the commits is reversed every other time. Fewer than 3 give no verdict.

## What you get

- `comparison.md`: one table per part of a scenario.
- `result.json`: the same numbers with the commits, browser, renderer, device settings and cache state.
- `runs/<scenario>--<device>--<commit>--<repeat>.json`: the raw data. Every frame has its time, draw calls, triangles and the walker's position; long tasks and the app's loading phases are there too.

Exit code 0 means every scenario ran on every commit, 1 that at least one is missing, 2 that the command refused to start.

## How to read it

- **Values** are the middle of the repeats, with the lowest and highest beside it. The spread is the distance between those two.
- **no clear difference**: the middle values differ by no more than the larger spread of the two commits, or by no more than 1 %. Otherwise the verdict is `better` or `worse`. Lower is better for every metric.
- **unavailable**: the browser or the commit did not give the number. It is never written as 0.
- **missing**: a commit could not run the scenario, or not the same way: another start, another route, another quality tier. One failed repeat makes the row missing and stops its further repeats.
- **where the walk to Exit 35 freezes**: `frame max` of a part is its longest freeze. The guided walk has two parts, "B1 passage" and "stairs to the street"; the second begins at the foot of the last stairs. The parts of `movement-ikebukuro` join without a gap: a freeze across two of them counts in the later one. In `movement` such a gap is in neither part, as in its older results.
- **Exit 35 not reached**: the run is missing, and the reason says how many metres the guide got. The time limit is four times what the guide needs at its own speeds, because its clock gains at most 0.05 s a frame: enough for 5 frames a second. A `--trial` stops after the guide's first steps and its part is named so.
- **until the visitor can move**: from choosing the station to the first frame that shows the walker in another place. After `station-menu` the visitor is in the overview, so this includes the clicks for a start, a destination and "Walk freely", and one on the 3D view: the clicked button keeps the keyboard focus and takes the walk keys until then. The tool makes them without a pause, so a person needs longer.
- **longest freeze**: the longest time without a new frame in that wait. After a header link it includes the wait for the new page's first frame.
- **draw calls and triangles**: the middle frame, all render passes together. For a station change, the frame in which the visitor moves.
- **app phase**: the loading steps the app times itself (`sceneInfo().loadTimings`). `total` ends before the first frame of the new station is drawn, so it is shorter than the wait the visitor has.
- **Cache**: every run gets a new browser, so the first station always opens with empty browser caches. "first visit" and "repeat visit" are the first and second change to that station in the same tab. In the station changes Shinjuku was already open before the first change, so only the first Ikebukuro is new.

Crowds, trains and escalators run as in the game; the light is `morning`. Frame times cannot go below the refresh rate of the display.

Traces and profiles slow the game down and are not part of this command. Record them in a separate session and do not mix their timings with these.
