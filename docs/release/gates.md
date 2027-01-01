# Quality gates

**Status: PILOT, approved by the Owner on 2026-12-27 JST.** In force for one route only: [pilot-ikebukuro-exit35.md](pilot-ikebukuro-exit35.md). Everything else keeps its current rules until the pilot ends and the Owner decides.

One slice (a route, a store, a train) goes through five gates in order. A gate is passed on the running product at a named commit, never because a PR merged or CI is green.

| Gate | Passes when | Evidence | Who decides |
|---|---|---|---|
| **1. Scope** | One sentence says what the visitor gets. 3–12 acceptance cases, reference pictures and a "not in this slice" list exist | The slice's acceptance page | Owner |
| **2. Greybox** | The whole route walks both ways, guided and by hand. No hole, no camera inside geometry, no walking through walls. **No materials or props before this passes** | Named tests, plus frames at every decision point | Project lead |
| **3. Sample** | The hardest 20–30 m of the slice looks and moves at final quality, on desktop and phone. **No roll-out before this passes** | One clip per device, beside the reference | Owner, after the art director |
| **4. Roll-out** | Every PR shows the same cameras before and after, matches the sample, and is not slower than the baseline | Frames of the PR head; `perf-replay` when the PR can affect speed | Reviewer who did not write it; art director for looks |
| **5. Delivery** | Every acceptance case passes at one commit. No open P0 or P1 on the slice. Played in the mobile version in ego-lite | Clip from first open to arrival, results table with the commit | Owner |

A small fix to a slice that already passed enters at gate 4.

## Severity

- **P0:** the visitor is stuck, falls, is sent the wrong way, sees a hole or torn geometry, or the page crashes.
- **P1:** a visitor would notice it without being told: a covered sign, a hidden cat, a cut-off panel, a search for a visible label that finds nothing, a panel that does not respond.
- **P2:** everything else. It never blocks a gate.

A finding is P0 or P1 only after someone has seen it in the product. A wrong test camera is a test defect.

## Three rules

1. **Second break, stop patching.** When a defect returns at the same place, the next PR names the root cause and adds a test that fails when the old defect is put back. The issue closes only with both.
2. **A PASS belongs to a commit.** Each row stores its `verified_sha`. A change to the default scene, the follow camera, the cat or a shared kit turns the affected rows to RECHECK, in the same PR.
3. **Limited work in progress.** At most two slices are open. With any open P0, or more than five open P1s on open slices, only fixes start.

A golden camera counts as evidence only if its test fails when the named subject leaves the frame.

## Walk evidence

Keep the original full frames at matching starts and headings for the base and candidate. For the Shin-koenji example, run [walk-clips](../../tools/qa/walk-clips.mjs) on the GPU queue with the deployed commit, once per version. The second command follows the cat from the side on both flights, up and down.

```sh
tachi-run --heavy --host --gpu -- node tools/qa/walk-clips.mjs "$out" "$sha" desktop,phone-low
tachi-run --heavy --host --gpu -- node tools/qa/walk-clips.mjs "$out" "$sha" desktop,phone-low --side
```

For another station, import `walkClips` with its `station` and `legs` (label, Three.js x/y/z in metres, heading in degrees, distance in metres). Keep the MP4, start frame and JSON together. Check distance, camera coverage, frame times and errors alongside the bidirectional [walk replay](../../tools/qa/explorer-walk.mjs). The art director judges motion from the full clips, including paw contact, shimmer, occlusion and changes of detail. Emulated phone and variable-rate browser captures can reveal defects. Use a physical device or a 60 fps screen recording to confirm shimmer is gone. Measure performance separately below.

## Speed targets (recorded in the pilot, not blocking)

| What | Target |
|---|---|
| Station change, until the visitor can move | first visit ≤ 3 s, repeat ≤ 1 s (proposed in #2165) |
| Longest freeze while walking or changing station | ≤ 0.5 s |

Measured with `tools/qa/perf-replay.mjs` on a real GPU, median of at least three runs. On 2026-12-25 JST a station change took 3.9–4.9 s, repeat visits included, so the targets are far off. In the pilot a miss is recorded and does not fail a gate. The Owner sets binding limits from the pilot's measurements. Phone checks use the mobile version in ego-lite; no physical phone is needed (Owner, 2026-12-31 JST). Results name ego-lite and are never reported as a physical-phone result.

## If the Owner keeps the gates after the pilot

- This page replaces the pass and fail rules in [acceptance.md](../acceptance.md), [l2-acceptance.md](../qa/l2-acceptance.md) and [journey.md](journey.md). Their source, rights and safety rules (G0) and the capture instructions stay.
- Binding speed limits come from the pilot's measurements, because [acceptance.md](../acceptance.md) forbids ungrounded thresholds.
- "Majors become follow-up issues" (fleet lead rules) gets one exception here: a P1 is fixed before gate 5.
- `plan.yaml` stays the only place where row status is stored.
