# GTEki GLB web preview

This standalone Vite app reads `assets/library/manifest.json`, lists the kit assets, and renders the selected GLB with Three.js. The toolbar toggles the 1 m grid, reveals collision-only meshes as translucent wireframes, and shows axes at `SOCKET_*` nodes. Add `?asset=<id>` to select an asset or `?mode=gallery` to lay out the full manifest.

Run it from this directory:

```sh
pnpm install --frozen-lockfile
pnpm dev
```

The development server serves the library at `/library/`. Set `GTEKI_LIBRARY_DIR` to a different library root when testing; that directory must contain `manifest.json` and the manifest-relative GLB files. For example:

```sh
GTEKI_LIBRARY_DIR=/path/to/library pnpm dev
GTEKI_LIBRARY_DIR=/path/to/library pnpm run load-test
```

`pnpm run build` creates the static app in `dist/`. The Node load test parses every `.glb` in `<library>/glb` through Three.js `GLTFLoader` and reports scene node counts and original collision node names. In Node it checks embedded PNG/JPEG signatures and dimensions through an image-decoder stub, and fails if Three.js reports a resource load error. It does not decode pixels or test GPU rendering. Use a browser for visual checks.

## Load-strategy bench

`/bench.html` loads a showcase layout (`tools/blender/showcase/<layout>.json`) the same way under three strategies:

- `per_instance`: one fetch and parse per placed item, as a loader without a URI cache would do.
- `per_asset`: each distinct GLB once, then `clone()`.
- `bundle`: one `bundle_kit.py` GLB, then `clone()`.

It reports requests, bytes, load and first-frame time, `renderer.info`, texture, material and geometry counts, an estimate of GPU texture memory, JS heap (Chromium only), and render+GPU frame time measured with a 1-pixel readback. The results go to `window.__bench` and an on-page panel.

```sh
python3 ../bundle_kit.py bundle --library ../../../assets/library --layout ../showcase/concourse_demo.json --out ../out/bundles/kit_concourse.glb
GTEKI_COMPARE_LIBRARY_DIR=/path/to/old/library pnpm dev
# /bench.html?layout=concourse_demo&strategy=bundle            (&lib=compare, &bundle=<file>, &frames=N, &ktx2=1)
```

`ktx2=1` registers `KTX2Loader` (with the transcoder from `three/examples/jsm/libs/basis`), so a KTX2 variant of a bundle can be measured. The kit does not ship KTX2.

## Verification

With the Blender-generated throwaway fixtures, the verified commands were:

```sh
GTEKI_LIBRARY_DIR=/private/tmp/.../scratchpad/codex/testglb pnpm run load-test
pnpm exec vite build
```

The two fixtures parsed as six scene nodes each. The Vite app served the fixture manifest and both GLBs over HTTP, and the browser check opened an individual asset, exercised the collision and socket toggles, and loaded gallery mode.

The browser smoke check predates the final improvements to original node-name
handling, grid controls, framing, load races, and resource cleanup. The final
code passed install/build/Node load checks, but has not had a second visual
browser check. The `/library/` middleware is development-only; a static host
must separately serve the library at that URL.

## NPC Workbench

Open the **NPC Workbench** link in the library or visit `/npc.html` on the local development server. Use Node 24 and the pnpm version in package.json. Install the root workspace dependencies as well as this viewer's dependencies. Both use `pnpm install --frozen-lockfile`.

- **人物** edits the display name, inclusion, outfit class and accessory. Choose a tote or briefcase in the right hand, a backpack on both shoulders or no bag. Fixed glasses are part of the head mesh. Assigning a class affects casting. The actual clothes are built in [Blender](../character/npc/README.md). Drag to orbit, zoom, pause, or compare face, body and group poses.
- **人群組成** selects a station, area and time. The origin label shows which profile is inherited. Moving a slider creates a local override and balances the other weights to 100%. Remove that override to inherit again. Every class with non-zero weight needs an enabled person.
- **LOD** sets the full and mobile distances and the simultaneous rig limit independently for desktop and phone. The distance slider reports when the station returns to instanced walkers.

**儲存至資產庫** updates only `npc/crowd.json` under the library root. It requires the local development server and rejects a stale copy, invalid IDs, unknown props, duplicate profiles and invalid weights. Rebuild the station web app to distribute a changed profile. Static and offline copies exchange JSON files. From this viewer directory, run the following commands to inspect settings, apply a reviewed export or package an offline viewer.

```sh
node scripts/npc-settings.mjs show
node scripts/npc-settings.mjs apply /path/to/crowd.json
node scripts/npc-export.mjs /path/to/NPC-Workbench.html
```

The portable viewer includes the meshes, portraits, shared motion banks, settings and licences. Open the HTML file directly in a WebGL-enabled browser. Export JSON before closing it to keep edits.
