---
area: gis
owner: gteki-fa
updated: 2026-12-26 JST
---
# GIS data factory (tools/gis)

## What it does
Isolated TypeScript/ESM package with its own pnpm workspace (Node 26). It acquires bounded public sources, inspects them, and converts them into private outputs: station-frame GLBs, candidate graphs, and public receipts under docs/gis. Every normalized object is UNVERIFIED; candidate graphs are `routable: false`. Nothing it produces reaches stations/** today: the app reads only the station JSON (station.json, graph.json, pois.json under stations/<id>/gteki), which GIS reads read-only and hashes. Entry point is `pnpm gis` (tools/gis/src/cli.ts). The private store is outside the repo (env GTEKI_GIS_STORE, default under the home directory).

## Private underground models

`station-build` uses pinned profiles in `tools/gis/sources/stations/`. The CLI passes a local GML or ZIP to `tools/gis/src/station-build.ts`. The streaming reader (`station-reader.ts`) sends closed ENU rings to the GLB writer (`station-mesh.ts`). The optional viewer is bundled by `apps/web/tools/station-view-build.mjs` from `station-view.js`. Artifacts stay outside the repository. See `tools/gis/README.md` for inputs and limits.

Each build also writes a private `features.json` that maps triangle spans in the GLB to source objects. `station-reader.ts` supplies the objects and `station-mesh.ts` the spans. Source names stay out of the report and viewer.

`station-shells` (`tools/gis/src/station-shells.ts`) writes the LOD1 solids of explicitly listed buildings as a separate model, bound by SHA-256 to one `station-build` output and to pinned local GML files. Pass its output as the second argument of `station-view-build.mjs` to add optional outlines (`apps/web/tools/station-shells.js`), which are hidden during a walk. They are `NOT_FOR_ROUTING`, locate no tenant and reach no public station. Credits are declared in the manifest, not verified. Tests: `tools/gis/test/station-shells.test.ts`, `tools/station-shell-view.test.mjs`.

`floor-landmarks` (`tools/gis/src/floor-landmarks.ts`) comes before `floor-register`. From one private PNG and boxes around legend symbols it writes `candidates.json` to the store: pixel boxes, kinds and similarity scores, `ambiguous` where kinds tie, with all of them in `alternatives`, best first (`alternative` is the first one). The search (`tools/gis/src/floor-landmarks-match.ts`) is normalized correlation on halved copies, refined to whole pixels, with the worst ninth of the box limiting the score. Samples that do not resemble themselves half a cell off the grid, such as stripes, are also searched between the cells. It gives no station position, role or feature; a person measures those. Tests: `tools/gis/test/floor-landmarks.test.ts`.

`floor-register` (`tools/gis/src/floor-register.ts`) fits the PNG plan of one operator's floor to the frame of one `station-build` output. A private manifest pins both by SHA-256, declares the rights (`geometry` use only) and lists the landmarks matched by hand. A landmark from `tools/gis/floor-landmarks-review.html` carries a `binding` (floor ID and plan SHA-256) that must match the manifest. The fit is a least squares similarity with one y flip. Checks stay out of it. `registration.json` in the store gives residuals, reasons and, only when accepted, `[east, north]` for each feature, marked `extrapolated` outside the hull of the fit landmarks. `accepted` is numeric only: no height, route or store assignment. It shares `readStationReport` with `station-shells`. Tests: `tools/gis/test/floor-register.test.ts`.

`floor-ocr` (`tools/gis/src/floor-ocr.ts`) reads the Japanese and English text of one private PNG plan and writes `ocr-report.json` to the store: raw text, pixel boxes and confidence. With an optional `directory.json` ([[depato-interior]]) pinned by SHA-256, a line equal to a whole name of one exact station, store, building and floor lists every such record as `suggested` or `ambiguous`. `tools/gis/src/floor-ocr-vision.ts` pipes the pixels to `tools/gis/src/floor-ocr-vision.swift`, which runs Apple Vision offline and only on macOS. One Swift process and one Vision request serve all scales of a plan, one frame at a time (tested in `tools/gis/test/floor-ocr-batch.test.ts`). Large plans are read in overlapping regions, joined in `tools/gis/src/floor-ocr-regions.ts`. The opt-in `--multiscale` also reads the plan at 2x and 3x (`tools/gis/src/floor-ocr-scales.ts`) and makes one list of the readings (`tools/gis/src/floor-ocr-lines.ts`), with the shop names of the declared scope as evidence for joining pieces; `engine.name` says so. A whole name that two scales read wins over one split, even if its first piece is a listed name; signs of a neighbouring label still part them. Only `--multiscale` also writes `ocr-candidates.json` beside the report: every raw reading of every scale, and for each line a reason and the readings behind it, bound to the exact report by `reportSha256`. The report keeps its format, so the scorer does not need it. It gives no position, store assignment or route. The local page `tools/gis/floor-ocr-review.html` prepares the input and exports only the lines a person confirms in `reviewed-text.json`. There the candidates are optional: choosing one changes only the text being edited, never the box, the confirmation or a shop match. Tests: `tools/gis/test/floor-ocr.test.ts`, with the real engine on macOS only, and `tools/gis/test/floor-ocr-multiscale.test.ts`.

`floor-regions` (`tools/gis/src/floor-regions.ts`) uses the same manifest and strict OCR report checks as the scorer. `tools/gis/src/floor-regions-shapes.ts` traces filled regions and closed stroke interiors with holes in the PNG. The command pairs text by pixel coverage and writes private `region-candidates.json`. Open `tools/gis/floor-regions-review.html` locally with this file and the original PNG to inspect overlaps and conflicts. These are image coordinates only, with no promotion to a shop, entrance or route. Tests in `tools/gis/test/floor-regions.test.ts`.

`floor-regions-classify` (`tools/gis/src/floor-regions-classify.ts`) adds shop, non-shop or review evidence to every region, using the scoped directory, whole public labels and paper-coloured holes. The region viewer filters these candidates. Supplying `region-classes.json` to the scorer adds separate retained and shop-only scores while keeping the baseline. Tests in `tools/gis/test/floor-regions-classify.test.ts`.

`floor-entrances` (`tools/gis/src/floor-entrances.ts`) checks breaks in aligned wall strokes between classified shops and labelled passages. The region viewer displays the unverified pixel boxes in private `entrances.json`. No routes are added.

`floor-shops` (`tools/gis/src/floor-shops.ts`) rebuilds shop floors, walls, closed candidate openings and collision segments from the original OCR inputs and explicit dimensions. Use a local scale or a fresh accepted floor registration. The optional offline `floor-shops-view.html` and `floor-shops-view.js` bundle loads the generated GLB and tests it with `stationGround`. No station data or routes are written.

`tools/gis/floor-shops-audit.html` combines the two bound annotations, independent scale, error limits and movement probes. `floor-shops-score` in `tools/gis/src/floor-shops-score.ts` rebuilds the model and optionally checks a saved package. `floor-shops-metrics.ts` compares decoded floor area, walls, openings and actual bidirectional collision outcomes. Private reports reuse the HTML for an image overlay.

`tools/gis/src/floor-shops-batch.ts` runs these audits per floor. `floor-shops-diff` checks two saved runs and uses `tools/gis/src/floor-shops-diff.ts` to compare the same annotations and directed steps. `tools/gis/floor-shops-batch.html` presents both kinds of report and links to their local single-floor evidence.

`tools/gis/floor-entrances-truth.html` records blind endpoint pairs without predictions. `floor-entrances-score` (`tools/gis/src/floor-entrances-score.ts`) reruns detection and reports matched geometry, misses and extras at three tolerances. Controls stay separate. Tests in `tools/gis/test/floor-entrances-score.test.ts`.

`tools/gis/floor-regions-truth.html` accepts only the original PNG, OCR manifest and optional matching draft. After annotation, `floor-regions-score` (`tools/gis/src/floor-regions-score.ts`) checks the declarations and bindings, repeats the detector and scores complete shop masks, holes excluded. The OCR assignment solver pairs by pixel IoU. Private score files keep non-blind controls separate. Tests in `tools/gis/test/floor-regions-score.test.ts`.

`floor-ocr-score` (`tools/gis/src/floor-ocr-score.ts`) measures one `ocr-report.json` against a `truth.json` that a person transcribed from the same plan without seeing any reading, on any host and without an engine. It shares `readInputs` and `suggest` with `floor-ocr` and refuses drafts, missing statements, changed files and anything bound to another manifest. `tools/gis/src/floor-ocr-score-pairs.ts` pairs lines by box only: IoU of at least 0.45, the most pairs, then the largest total. `score.json` in the store has counts, rates and every line, `score.html` (`tools/gis/src/floor-ocr-score-html.ts`) the mistakes in Traditional Chinese. There is no total score, and nothing is promoted. The annotation page `floor-ocr-truth.html` lies beside the review page. Tests: `tools/gis/test/floor-ocr-score.test.ts`.

The GLB buffers also feed `tools/gis/src/station-ground.ts` for continuous floor and clearance checks. `tools/gis/src/station-walk.ts` selects a reversible preview start. The offline viewer shares the kernel and connects controls in `apps/web/tools/station-walk.js`. The preview supplies no navigation edges.

The same build detects straight flights in `tools/gis/src/station-stairs.ts`, checks the landings and body corridor in `tools/gis/src/station-links.ts` and samples bidirectional floor connectivity in `tools/gis/src/station-reach.ts`. The report's `walk.analysis` feeds the offline inspector in `apps/web/tools/station-diagnostics.js`. Only checked flights offer a first-person crossing. Findings are model diagnostics, never station routing or accessibility data.

Continuous evidence in `station-reach.ts` covers bent connections only. A side lane or a repair joins two samples after a walk of its whole path, there and back, in steps of at most 5 cm that each start where the last one ended. Straight connections are swept whole, and no chain of connections is walked. The report lists repairs but not side lanes. The waypoints of both go to the optional `observe` callback of `stationReach`.

`pnpm --dir tools/gis --silent station-replay <output directory>` (`tools/gis/src/station-replay.ts`, a package script outside `pnpm gis`) walks whole ways. It repeats the analysis of a finished build, requires the reported result exactly, then walks from the start over each reachable stair link and back in the same small steps. It writes no file and exits with 1 on a failed route. The viewer and the replay share `tools/gis/src/station-crossing.ts` for stairs. `verified` covers one way through the unverified model, never a public route. Tests: `tools/gis/test/station-reach.test.ts`, `tools/gis/test/station-replay.test.ts`.

Two more tools read a finished build. Run them with `tsx` as shown in `tools/gis/README.md`: they have neither a `pnpm gis` command nor a package script. `tools/gis/src/station-sections.ts` measures what stops the body at each failed crossing in `reach.breaks` and writes a private page (`tools/gis/src/station-sections-html.ts`) and `sections.json` to the store. It checks the package with `readStationReport` from `tools/gis/src/station-shells.ts`. `tools/gis/src/station-impact.ts` closes reachable stair links alone, in pairs or as a group and counts the grid cells lost. With an earlier build of the same source it also compares the two. It prints JSON only and shares `loadStation` with the replay. A replay walks one build in small steps, a comparison walks nothing. Findings, cells and alternatives are inferred from the model's faces. They say nothing about access, real position or parts the source leaves out. Tests: `tools/gis/test/station-sections.test.ts`, `tools/gis/test/station-impact.test.ts`.

`station-vertical` (`tools/gis/src/station-vertical.ts`) reads the validated station graph and checks directed stair, elevator and escalator connections. An optional reference graph binds comparisons to edge IDs and the same station frame. A matching station-build model enables landing checks with stationGround. Same-floor pieces stay separate. The offline `tools/gis/station-vertical.html` report grants no access. Tests in `tools/gis/test/station-vertical.test.ts`.

`station-landings` (`tools/gis/src/station-landings.ts`) compares those ends with floor triangles using the same walking limits. It reports signed height and horizontal gaps, body support and unambiguous height candidates. `tools/gis/station-landings.html` is the offline viewer. Tests in `tools/gis/test/station-landings.test.ts`. Journey replay is a separate workspace tool documented in `docs/qa/station-trip.md`.

`station-elevation` (`tools/gis/src/station-elevation.ts`) binds private survey rows to those ends via `tools/gis/src/station-survey.ts`. Shared controls constrain vertical translations. A local difference can survive an unknown absolute elevation. Floor model candidates, unresolved heights and conflicts stay separate in `tools/gis/station-elevation.html`. Tests in `tools/gis/test/station-elevation.test.ts`.

The finished station pages can be collected with private store listings, see [[depato-interior]].

## Main files and functions
- `tools/gis/src/cli.ts:56-196` — command switch; S03 cases at 132-171 (s03-nav-graph at 146-149, route at 150-154, publish at 167-171).
- `tools/gis/src/common.ts:78-80` — getStoreRoot(): private store location.
- `tools/gis/src/common.ts:146-168` — getStoredSource(): returns a stored file only after its sha256 matches the acquisition record.
- `tools/gis/src/acquire.ts:38-56` — loadSources(): reads the manifest (tools/gis/sources/sources.yaml).
- `tools/gis/src/acquire.ts:67-134` — downloadUrl(): streaming download into the store, raw/<sha256>/<filename>.
- `tools/gis/src/acquire.ts:270-331` — acquireSources(): entry for the acquire command.
- `tools/gis/src/rights.ts:19-52` — evaluateRights(): CLEARED_WITH_CONDITIONS / RESTRICTED / UNKNOWN per source.
- `tools/gis/src/citygml.ts:201-475` — scanCityGml(): CityGML inventory (bldg, tran).
- `tools/gis/src/convert.ts:38-133` — convertCityGmlFile(): CityGML to GLB in the store.
- `tools/gis/src/station-enu.ts:63-74` — stationEnuProjector(): horizontal ENU projection; `tools/gis/src/station-enu.ts:137-185` createStationEnuFrame() writes frames.
- `tools/gis/src/context-window.ts:148-166` — buildContextWindow(): union of discs around the station origin and exit nodes of stations/<id>/gteki/graph.json.
- `tools/gis/src/context.ts:242-475` — buildContextGlb(); `tools/gis/src/context.ts:561-632` contextGlb(): context-glb entry.
- `tools/gis/src/context-overlay.ts:168-231` — selectLayer(); `tools/gis/src/context-overlay.ts:270-333` writeOverlayGlb(): 2D railway/border overlays.
- `tools/gis/src/literals.ts:323-347` — checkLiterals(): guards against leaking source values into committed docs.
- `tools/gis/src/s03-transform.ts:551-597` — checkInternal(): Check A/B of the S03 drawing transform.
- `tools/gis/src/s03-transform.ts:767-788` — mutualNearest(): E27 to S03 floor-compatible matching; `tools/gis/src/s03-transform.ts:820-834` loadS03Inputs() is the one S03 load (ZIP, station origin checks, projector); `tools/gis/src/s03-transform.ts:837-937` s03TransformCheck() is the entry.
- `tools/gis/src/s03-paths.ts:106-170` — buildPaths(); `tools/gis/src/s03-paths.ts:223-280` s03Paths(): path segments, CRS UNKNOWN.
- `tools/gis/src/s03-positions.ts:90-142` — joinS03Pois(); `tools/gis/src/s03-positions.ts:242-263` representativePoint(); `tools/gis/src/s03-positions.ts:360-437` s03Positions().
- `tools/gis/src/s03-nav-graph.ts:178-262` — buildNavGraph(): held walk graph from v5_nav nodes and links, with a reason code on each edge.
- `tools/gis/src/s03-nav-graph.ts:96-105` — writeHeldDocument(): writes only under the store's out/s03 and refuses paths that escape the store.
- `tools/gis/src/s03-nav-graph.ts:359-420` — s03NavGraph(): entry; private document plus public receipt.
- `tools/gis/src/s03-nav-graph-route.ts:81-88` — loadHeldGraph(); `tools/gis/src/s03-nav-graph-route.ts:121-147` shortestPath(); `tools/gis/src/s03-nav-graph-route.ts:241-276` s03NavGraphRoute(): held diagnostic routing, `--held-diagnostic` only.
- `tools/gis/src/s03-private-seam.ts:14-151` — buildPrivateSeam() / s03PrivateSeam(): PRIVATE-tier additions and E27 stitches; renderElevationFor() (:23) and the exported privateOutput() guard (:108); writes only to the private repo via --out, refuses output under this git repo, and emits no public receipt.
- `tools/gis/src/s03-levels.ts:16-53` — s03OnlyLevels() / buildS03Levels() / s03Levels(): the footprint polygons of each S03 floor the public scene does not model, written as a private-tier levels file with no public receipt.
- `tools/gis/src/s03-nav-graph-publish.ts:14-26` — publishBlockers(): lists every blocker (reason-code counts, floor tie not VERIFIED, missing or malformed HOLD sign-off, sign-off for another run).
- `tools/gis/src/s03-nav-graph-publish.ts:33-41` — s03NavGraphPublish(): refuses without `--publish`, then always throws. Even with every gate clear it says the station-graph merge (S03 to E27 seam) is not built.

## Data flow
- Sources: tools/gis/sources/sources.yaml (manifest, about 89 sources) and tools/gis/sources/context/<station>.json (window configs) → acquire → store raw bytes → scan/convert → store out/ (GLB, provenance, candidate graph, inventory). Shared inputs: tools/gis/frames/*.json (ENU frames), tools/gis/codebooks/*.json (walk-network and POI-literal allowlist).
- S03 chain: tokyo-s03-zip (ZIP, sha-checked) → readNavGraphMembers (s03-nav-graph.ts:78; Path GeoJSON members excluded) → buildNavGraph → private held document under out/s03 + public receipt in docs/gis/s03. Route: loadHeldGraph → s03NavGraphRoute → private route document + receipt in docs/gis/s03.
- Publish: s03NavGraphPublish → loadHeldGraph → publishBlockers, with readSignoff (docs/gis/s03/hold-signoff.json, currently absent) → throws. Nothing writes stations/**; the only output the app would use is stations/shinjuku/gteki/graph.json and related files, read through the package exports in stations/shinjuku/package.json. The E27 base data is built by stations/shinjuku/tools/import-e27.ts, not by GIS.
- Station reads: station-enu, context-window, osm-coverage and s03-* read stations/<id>/gteki/station.json and graph.json. A mismatched origin or z fails the run.

## Tests CI runs
From tools/gis (gis-test.yml, Node 26; PRs with no path filter, push to main on tools/gis/**):
- `pnpm install --frozen-lockfile`
- `pnpm typecheck`
- `pnpm test`
Local equivalent through the host rule: `tachi-run --heavy -- sh -c "cd tools/gis && pnpm install --frozen-lockfile && pnpm typecheck && pnpm test"`.
Not in CI: `pnpm test:real` (GTEKI_GIS_REAL=1, reads the multi-GB external store, single worker). Run commands one at a time; concurrent pnpm invocations relinked node_modules.

## Pitfalls
- The S03 publish gate always refuses (#557). A malformed sign-off file or a null `reason_codes` throws instead of being listed as a blocker; it still fails closed (oracle review P1s, follow-up noted in the PR).
- The sign-off needs a role slug, a +09:00 timestamp, an https record URL and the same run id. The file does not exist yet.
- Path GeoJSON members are never read: their frame is UNKNOWN, and passing them through the affine pair would transform them twice.
- S03 CRS is UNKNOWN and floor labels are UNVERIFIED. compatibleFloors() treats E27 ordinal 0 as matching S03 ordinal 1.
- tools/gis/test/context.test.ts is about 120 KB: use grep -n and sed -n ranges, not a full read.
- Real-data runs write to the external store; never commit store contents. Receipts in docs/gis hold hashes and counts only (literal guard).
- Ikebukuro street z 32.5 and Shinjuku z 0 are re-read from station.json on every run.

## Related PRs and issues
- #557 S03 publish gate (refuses on any reason code, unsigned HOLD or unverified floor tie).
- #553 S03 floor order from level id and printed z.
- #548 S03 nav graph Check A per node.
- #550 S03 nav graph reason codes (CRS, device, one-way, self-loop); #547 S03 v5_nav CRS verified.
- #546 and #544 S03 reason-code desk pass and gap table.
- #543 held S03 route behind --held-diagnostic (PR B); #542 held walk graph from v5_nav (PR A).
- #510 s03-paths segment transform (WP7); #505 S03 CRS evidence and path handoff.
- #463 approximate S03 gate and transfer positions (WP8).
- #430 S03 drawing-transform evidence check (WP7); #171 Shinjuku POI next gaps.
- #59 CI for tools/gis; #45 bounded vitest workers and real-store gating.
- #18 Lane D PLATEAU/Hokonavi ingestion and GLB factory; #34 rights evidence S10, S03, related layers.
- #147 non-POI source literals; #508 Toei CSV rights and POI mapping; #392 Shinjuku landmarks; #328 KSJ N02 railway overlay.
- Docs: docs/gis/README.md, docs/gis/HANDOFF.md, docs/gis/s03/paths-import-contract.md, docs/gis/s03/positions-import-contract.md, docs/gis/decisions/2026-10-24-s03-positions-ruling.md, docs/gis/rights/README.md.
