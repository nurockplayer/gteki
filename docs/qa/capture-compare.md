# Before/after frames of several commits

`tools/qa/capture-compare.mjs` takes the same views of two or more commits on the Mac's GPU and puts them side by side. It does not judge them: people do.

## Run it

```bash
job-run --id x39-frames --artifact /private/tmp/gteki-2337/frames -- \
  tachi-run --heavy --host --est 5m -- \
  node tools/qa/capture-compare.mjs docs/qa/capture-compare.x39.json /private/tmp/gteki-2337/frames
```

- The software trial of this list (2 commits, 1 view, 2 devices) took 3 minutes on 2026-12-24 JST. The same list on the GPU (Apple M2 Pro) took 1 minute on 2026-12-24 JST with a warm pnpm store, so 5 minutes leaves room.
- Frames go to a new directory under `/private/tmp/gteki-<issue or PR number>/`, never into the repository. The command refuses a directory that is not empty.
- Fetch the commits first. The command builds each one in a temporary worktree of its own, one after the other, and removes it. It never checks anything out in the clone it is started from; it only installs `tests/e2e` there if that is missing.
- `--trial` tries the tool out on a software renderer. Every frame, sheet and manifest row is then marked as not for judging. Without it a software renderer is refused before anything is built.

## The list

[capture-compare.x39.json](capture-compare.x39.json) is the exit 39 stairwell of PR #2337, main against the PR. A longer one:

```json
{
  "commits": ["origin/main", { "ref": "137444e21", "label": "pr-2337" }],
  "devices": ["desktop", "phone", "phone-low"],
  "views": [
    { "golden": "ike-x39" },
    { "name": "ramp foot", "link": "http://127.0.0.1:5173/?station=ikebukuro&inspect=1&view=walk,..." }
  ]
}
```

- **commits**: two or more. The label names the files and the columns of the sheet. Labels, like view names, must differ in more than upper and lower case.
- **views**: a golden camera from `tests/e2e/golden-cameras.json` of the checkout you start from, or a link with a name.
- **devices** (optional): `desktop` is 1280x800 and `phone` 390x844, both on the high quality tier, and they are the default. `phone-low` is the same phone screen on the low tier, which is what a real phone gets.

To copy a link: open the explorer with `?inspect=1`, go to the view, click a shape and press **Copy**. The link is the `URL:` line of the copied text. Its host does not matter.

## What you get

- `frames/<view>/<device>--<commit>.jpg`: the frames, without the inspector, the minimap and the search panel. The walker stays in the picture. The outline of the selected shape is not drawn.
- `sheet-<view>.jpg`: one contact sheet per view, commits side by side.
- `manifest.tsv`: one row per view, device and commit, with the viewport, camera pose, walker, quality tier, renderer, time and, for a missing frame, the reason.

Exit code 0 means every frame is there, 1 that at least one is missing, 2 that the command refused to start.

## Missing instead of nearby

A frame is kept only when the scene has settled, the quality tier is the device's, and the camera is within 1 cm and about 0.1 degree of the pose. For a link that is the pose in the link. For a golden camera it is the pose of the first commit in the list that has the frame. Otherwise the row says `missing` and why. Typical reasons:

- The commit is older than #2331. Restoring a link needs the inspector's own code in that commit: it sets the walker, the camera and the level section and then holds the follow camera still. Use a golden camera for such commits.
- The change moved the ground or a wall, and the follow camera of a golden view with it. Use a link instead: its camera does not depend on the walls.

Passers-by are off, the light is `morning` and Shinjuku's escalators stand still unless a link says otherwise. Trains and the walker's idle movement are not frozen and can differ between frames.
