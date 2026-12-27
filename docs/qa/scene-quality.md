# Check gate signs and route labels

Run this from the repository root. It uses the browser installed for the E2E harness, the same Chromium launcher as capture-compare and a software renderer. Install the harness once with `pnpm -C tests/e2e install --ignore-workspace --frozen-lockfile` and, if neither Brave nor Chromium is available, `pnpm -C tests/e2e exec playwright install chromium`.

```sh
tachi-run --host --cpu --memory 3g -- pnpm qa:scene /private/tmp/gteki-scene-01
```

Each run needs a new output directory. Open its `index.html` to filter findings, open each full frame or inspect the measurements. Keep the directory together. `results.json` records the URL, version, JST time, viewport in CSS pixels, quality tier, observations and any errors. The default is the public site. Set `GTEKI_BASE_URL` to test another deployment that serves a 40-character Git SHA at `version.txt`. A changed version invalidates the run.

## Cases

The default run uses Japanese, an empty browser context for each scenario and the ordinary landing camera. It leaves the UI and labels visible. Desktop is 1280 × 800. The phone is Chromium touch emulation at 390 × 844.

| Case | What must hold |
| --- | --- |
| `shinjuku` | The name on the Oedo Line gate 1 identity board is in frame, front facing, clear of chips and controls and unobstructed according to the existing identity probe. |
| `ikebukuro` | The JR Central 2 gate sign is front facing. Its centre and four corners are in frame. Rays 4 cm inside the rim and at the centre must hit the sign face. The projected bounds must clear controls. |
| `20a`, `return` | On the phone, the requested gate and Exit 20a remain the route endpoints before and after tapping Search, without panning. Each label stays in frame and receives all five hit tests. |

Pass a case name or `all` after the output directory, optionally followed by `desktop` or `phone-low`. Desktop only checks the two gate signs. For example, to revisit the phone opening:

```sh
tachi-run --host --cpu --memory 3g -- pnpm qa:scene /private/tmp/gteki-scene-02 shinjuku phone-low
```

Exit 0 means all selected checks passed. Exit 1 means a measured condition failed. Exit 2 means incomplete evidence, including an unavailable browser, missing version, load timeout or changed deployment. Inspect the frame before filing a product issue. Rectangles can overlap in transparent corners. A few rays cannot see every occlusion. A hit test does not activate a destination. Review legibility, route correctness, movement, performance and actual phone behaviour separately. This report does not update release gates.
