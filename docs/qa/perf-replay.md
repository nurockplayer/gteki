# Performance replay of several commits

`tools/qa/perf-replay.mjs` plays the same walk and the same station changes on two or more commits and compares what a player gets: frame times, freezes and the time until the visitor can move. It measures; it does not fix, and it sets no limits.

## Run it

```bash
job-run --id perf-main --artifact /private/tmp/gteki-2328/main -- \
  tachi-run --heavy --host --est 30m -- \
  caffeinate -d node tools/qa/perf-replay.mjs docs/qa/perf-replay.main.json /private/tmp/gteki-2328/main
```

- 30 minutes is an estimate for this list (2 commits, 3 scenarios, 3 repeats), not a measurement: about 70 s a run and 18 runs, plus two builds. The software trial (one repeat) took 30 minutes on 2026-12-25 JST and says nothing about the GPU.
- It opens a visible browser window, like `pnpm measure:gpu-fps`. The display must be on and the window must stay visible: a hidden page draws no natural frames, and its run is reported missing.
- Fetch the commits first. Each one is built in a temporary worktree. One commit is served to one browser at a time, and servers, browsers and worktrees are gone afterwards.
- When the Owner comes back, `tachi-run` stops the run and later starts it again. The second start is refused, because the directory already holds results of the first: start it by hand with a new directory. The worktrees of a stopped run are gone a few seconds after it.
- Results go to a new directory under `/private/tmp/gteki-<issue or PR number>/`, never into the repository.
- `--trial` tries the tool out on a software renderer, with a few steps instead of the walks, few pixels and the low quality tier. Its output is marked as not for judging. Without it a software renderer is refused before anything is built.

## The list

[perf-replay.main.json](perf-replay.main.json) is the list of the command above.

- **commits**: two or more, as in [capture-compare.md](capture-compare.md). The first one is the baseline.
- **scenarios** (optional, default all):
  - `movement`: Shinjuku from ticket gate 1. Stand 5 s, walk 10 m by hand, turn, stop 3 s, then the first 60 m of the landing's guided walk.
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
- **until the visitor can move**: from choosing the station to the first frame that shows the walker in another place. After `station-menu` the visitor is in the overview, so this includes the clicks for a start, a destination and "Walk freely", and one on the 3D view: the clicked button keeps the keyboard focus and takes the walk keys until then. The tool makes them without a pause, so a person needs longer.
- **longest freeze**: the longest time without a new frame in that wait. After a header link it includes the wait for the new page's first frame.
- **draw calls and triangles**: the middle frame, all render passes together. For a station change, the frame in which the visitor moves.
- **app phase**: the loading steps the app times itself (`sceneInfo().loadTimings`). `total` ends before the first frame of the new station is drawn, so it is shorter than the wait the visitor has.
- **Cache**: every run gets a new browser, so Shinjuku always opens with empty browser caches. "first visit" and "repeat visit" are the first and second change to that station in the same tab. Shinjuku was already open before the first change, so only the first Ikebukuro is new.

Crowds, trains and escalators run as in the game; the light is `morning`. Frame times cannot go below the refresh rate of the display.

Traces and profiles slow the game down and are not part of this command. Record them in a separate session and do not mix their timings with these.
