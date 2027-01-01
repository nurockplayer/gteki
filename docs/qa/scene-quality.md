# Check gate signs and route labels

Run this from the repository root. It uses the browser installed for the E2E harness, the same Chromium launcher as capture-compare and a software renderer. Install the harness once with `pnpm -C tests/e2e install --ignore-workspace --frozen-lockfile` and, if neither ego-lite nor Chromium is available, `pnpm -C tests/e2e exec playwright install chromium`.

```sh
tachi-run --host --cpu --memory 3g -- pnpm qa:scene /private/tmp/gteki-scene-01
```

Each run needs a new output directory. Open its `index.html` to filter findings, open each full frame or inspect the measurements. Keep the directory together. `results.json` records the URL, version, JST time, viewport in CSS pixels, quality tier, observations and any errors. The default is the public site. Set `GTEKI_BASE_URL` to test another deployment that serves a 40-character Git SHA at `version.txt`. A changed version invalidates the run.

For an incomplete batch, open the error cards in the daily report. `captureError` records the stage and message separately from any measured `problems`. A screenshot failure keeps those findings but does not update the daily baseline or trigger a product notification.

- At the 300 s ready timeout, `snapshot` gives the last observed phase, its first observation in milliseconds from the start of navigation and the number of open requests. A null phase means none was observed.
- At the 420 s settle timeout, `snapshot` gives the last resource key (textures/geometries/programs/fonts), font status, frames since reset, open request count and the last reset reason. `resetMs` is measured from the start of settling.

## Cases

The default run uses Japanese, an empty browser context for each scenario and the ordinary landing camera. It leaves the UI and labels visible. Desktop is 1280 × 800. The phone is Chromium touch emulation at 390 × 844.

| Case | What must hold |
| --- | --- |
| `shinjuku` | Project the four corners and centre of the actual E27 lightbox above the gate. Its printed face must be inside the frame, front facing, clear of controls and visible to five rays. The station identity board behind the viewer is a separate object. |
| `ikebukuro` | The JR Central 2 gate sign is front facing. Its centre and four corners are in frame. Rays 4 cm inside the rim and at the centre must hit the sign face. The projected bounds must clear controls. |
| `20a`, `return` | On the phone, the requested gate and Exit 20a remain the route endpoints before and after tapping Search, without panning. Each label stays in frame and receives all five hit tests. |
| `exit35` | Tap the Central 2 guide, sample the walking card in the last 2.5 m before each sharp turn and five E5 bends, and arrive within 0.4 m of x35 (154, 18.5, 31.268) with the stair-top message. |
| `escalator` | Guide from gate 1 to the Oedo platform. Compare avatar translation against the nearest rendered tread across consecutive steps in both flights. Inspect the full flights by disabling guide time cuts as in J7. |
| `store` | Select Tobu B1 in the store atlas, open the first listed entrance and its source, then enter the selected floor's interior. The entrance can be a reference on another floor. This does not certify a walk to the door. |

Pass a case name or `all` after the output directory, optionally followed by `desktop` or `phone-low`. Desktop only checks the two gate signs. For example, to revisit the phone opening:

```sh
tachi-run --host --cpu --memory 3g -- pnpm qa:scene /private/tmp/gteki-scene-02 shinjuku phone-low
```

Exit 0 means all selected checks passed. Exit 1 means a measured condition failed. Exit 2 means incomplete evidence, including an unavailable browser, missing version, load timeout or changed deployment. Inspect the frame before filing a product issue. Rectangles can overlap in transparent corners. A few rays cannot see every occlusion. A hit test does not activate a destination. Review legibility, route correctness, movement, performance and actual phone behaviour separately. This report does not update release gates.

## Journey evidence

The walker advances by simulation steps without seeking or teleporting. Frames are held, so the final screenshot documents arrival and the JSON records intermediate observations. Sharp turns are derived from the path in the ground plane. The four E5 observations use 72, 88.5, 122.5 and 164.25 m on the Central 2 pilot. The step around the pillar at 92 to 96 m takes no cue: #2640 left it out on purpose and the art review in #2738 found the way clear. Derive each direction from the path three metres before and after the bend (+Z south). Only the immediate Japanese cue (ここを) counts. A distance announcement can refer to a later bend. Recheck these positions against the walk if its alignment changes. The cue check measures text and direction, not the readability of the entire sign.

On each escalator, sample the first, middle and final thirds at simulated 60, 30 and 15 FPS. Use the app's simulation time cap and elapsed time. Report peak accumulated relative translation while tracking a tread within each section. This is a regression probe with a 5 cm diagnostic limit, not a physical paw measurement or a device FPS benchmark. Review missing treads and drift separately.

## Daily local patrol on macOS

Run `node tools/qa/install-scene-patrol.mjs` once from the repository root with Playwright Chromium installed. The installer copies the runner and its locked dependencies into `~/.local/share/gteki-scene-patrol`. A LaunchAgent runs at 10:15 local time, in the logged-in user's session. It uses the normal tachi-run queue and CPU rendering. No agent, review service or GitHub write is involved.

Open `~/.local/state/gteki-scene-patrol/latest/index.html`. Each case records its deployed revision. The first valid observation of each case sets its baseline silently. Only new or recurring failures create a local notification, grouped once per patrol. Successful checks clear their findings. Incomplete runs are recorded locally and never clear prior findings. Check `run.log` for launch or rendering errors.

To disable, run `launchctl bootout gui/$(id -u)/com.gteki.scene-patrol` and move `~/Library/LaunchAgents/com.gteki.scene-patrol.plist` out of LaunchAgents. To update the installed copy, disable it and rerun the installer. Existing reports and baselines remain in the state directory.
