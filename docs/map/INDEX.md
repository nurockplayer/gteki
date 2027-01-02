---
area: index
owner: gteki-fa
updated: 2026-12-26 JST
---
# GT-Eki project map

Read this first, then open the note for your area, then open exactly the files and line ranges it names. Don't scan the repo.

- Symbols: `docs/map/symbols.tsv` lists every exported function, class, type, interface, enum and const, plus every package.json script, as `symbol, kind, path`, with no line numbers, so moving code does not make it stale. Look a name up with grep, e.g. `grep -P '^createRouter\t' docs/map/symbols.tsv`. Regenerate it with `pnpm map:gen`. This includes new, non-ignored source files before staging. Keep local experiments under the ignored `.qa` directory, and stage the intended sources and their map together. CI (root-test, `tools/map/map.test.ts`) fails when it's stale, and also when a backtick path or a double-bracket wikilink in `docs/map/` doesn't exist.
- Rule: a PR that moves files or changes the architecture updates the map in the same PR: the note, this index, and `pnpm map:gen`.
- Obsidian: open `docs/map/` as a vault. Its .obsidian folder is git-ignored.

## Areas

- Yoyogi (JY18), 2026-12-29 JST · ordinary Explorer west exit, track 2 to street to track 1. Poses and references in `stations/yoyogi/README.md`, bundle writer `stations/yoyogi/pipeline/data.ts`, scene `stations/yoyogi/gteki/scene.ts`, physical walk `stations/yoyogi/test/station.test.ts`.
- Grand Shinjuku, `grand.html` (2026-12-25 JST): walkable JR station, district, 13 department stores and rides to Ikebukuro and Tokyo; illustrative interiors · `apps/web/src/grand/main.ts` · [[web-grand]]
- JR Koenji (JB06 / JC07), 2026-12-30 JST · illustrative elevated islands, M2F, public walk and south square to PAL · `pilots/koenji/README.md`, `pilots/koenji/gteki/scene.ts`, `pilots/koenji/scene/route.ts`, the rapid E233s and the door positions its platform doors follow `pilots/koenji/scene/rapid-line.ts` (ten-car set shared with Shinjuku South as `stations/shared/rolling-stock/rapid.ts`), `pilots/koenji/scene/south-pal.ts`, the walk-in vintage shop on PAL `pilots/koenji/scene/pal-vintage.ts`, the record shop up the stairs on PAL `pilots/koenji/scene/pal-records.ts`, the open crossing and corner café south of the roof `pilots/koenji/scene/look-junction.ts`, the walk-in izakaya on LOOK `pilots/koenji/scene/look-izakaya.ts`, LOOK street on to the railing at its south end `pilots/koenji/scene/look-south.ts`, the PAL vintage rack `assets/library/vintage-rack/`, the PAL record shop sign and case `assets/library/record-sign/`, `assets/library/record-case/`, the izakaya noren and lantern `assets/library/pub-noren/` and shared JR slit doors `stations/shared/plateau-city/slit-gate.ts`
- Shin-koenji (M03) link-only trial at `?station=shin-koenji`: illustrative free walk, 120 m platforms, no guidance and no rolling stock yet (2026-12-27 JST) · allowlist `apps/web/trials.ts`, scene `pilots/shin-koenji/gteki/scene.ts`, kit placements `pilots/shin-koenji/scene/kit.ts`, instanced ceiling bays, queue marks and gate readers `stations/shared/plateau-city/platform-finish.ts`, shared track values and the train hook `pilots/shin-koenji/scene/train.ts` · no note (see `pilots/shin-koenji/README.md`)
- Tokyo and Shibuya stations, Tokyo E5, E7 and N700S formations and rides among the four stations (2026-12-25 JST) · `stations/tokyo/`, `stations/shibuya/`, `stations/shared/plateau-city/`, `apps/web/src/ui/ridePicker.ts` · [[station-tokyo-shibuya]]

- Scene inspector overlay, `?inspect=1` (2026-12-24 JST) · `apps/web/src/explorer/sceneInspector.ts` · [[web-explorer]]

- Stairs, lifts and escalators across station floors, checked against another graph and optional 3D landings (2026-12-26 JST) · `tools/gis/src/station-vertical.ts` · [[gis]]
- Street landing, floor coverage and missing height candidates (2026-12-26 JST) · `tools/gis/src/station-landings.ts` · [[gis]]
- Vertical registration of field measurements, uncertainty and signed rises (2026-12-27 JST) · `tools/gis/src/station-elevation.ts` · [[gis]]
- Offline stair and connectivity diagnostics, crossing sections and stair impact for generated underground models (2026-12-24 JST) · [[gis]]
- Symbols of a private floor plan found from legend samples, as unverified pixel candidates (2026-12-24 JST) · `tools/gis/src/floor-landmarks.ts` · [[gis]]
- Text and shop names of a private floor plan read offline on a Mac, as unverified pixel lines (2026-12-24 JST) · `tools/gis/src/floor-ocr.ts` · [[gis]]
- Single-floor shop audits, multi-floor batches and version comparisons (2026-12-26 JST) · `tools/gis/src/floor-shops-score.ts` and `tools/gis/src/floor-shops-batch.ts` · [[gis]]
- Metric shop spaces and offline collision inspection from private plans (2026-12-26 JST) · `tools/gis/src/floor-shops.ts` · [[gis]]
- Blind labelling and one-to-one evaluation of shop entrances (2026-12-26 JST) · `tools/gis/floor-entrances-truth.html` · [[gis]]
- Shop entrance candidates from interrupted wall strokes on private plans (2026-12-25 JST) · `tools/gis/src/floor-entrances.ts` · [[gis]]
- Classify private floor plan regions as shop, non-shop or review (2026-12-25 JST) · `tools/gis/src/floor-regions-classify.ts` · [[gis]]
- Blind shop outlines and pixel overlap on private floor plans (2026-12-25 JST) · `tools/gis/floor-regions-truth.html` and `tools/gis/src/floor-regions-score.ts` · [[gis]]
- How well that text was read, scored against a blind human transcription (2026-12-25 JST) · `tools/gis/src/floor-ocr-score.ts` · [[gis]]
- Private floor plans fitted to a generated station model from hand-matched landmarks (2026-12-24 JST) · `tools/gis/src/floor-register.ts` · [[gis]]

- Private store directory with optional offline station pages and a train reference (2026-12-24 JST) · `tools/depato/station-directory.mjs`, `apps/web/tools/yamanote-formation.mjs` · [[depato-interior]]

- Seibu Annex floor simulation (2026-12-23 JST) · `apps/web/src/ui/annexVisit.ts`, `apps/web/src/explorer/annexView.ts` · [[depato-interior]]

- Seibu Main B1 → Annex rehearsal · `stations/ikebukuro/scene/depato/seibuLink.ts`, `apps/web/src/ui/centralWalk.ts` · [[depato-interior]]
- Seibu Annex and former Book Wing (2026-12-23 JST) · `apps/web/src/explorer/seibuInterior.ts`, `apps/web/src/ui/seibuAnnex.ts` · [[depato-interior]]

- Ikebukuro Apple Road, Tobu 1F and Seibu B1 displays (2026-12-23 JST) · [[web-ui]], [[web-explorer]], [[depato-interior]]

- Ikebukuro Central 2 round trips, B1 junctions, trains and shopping (2026-12-22 JST) · `docs/qa/ikebukuro-delivery.md`, `apps/web/src/ui/centralPicker.ts`, `apps/web/src/ui/centralWalk.ts` · [[web-ui]], [[ikebukuro-rail]], [[depato-interior]]

One line per area: what it owns · where it lives · its note. "no note yet" means the owning lead hasn't written one.

### Repo root
- Bounded contexts, contracts and shared file ownership · [ownership map](../architecture/bounded-contexts.md)
- Worker rules: what Codex and other workers read first (map first, brief scope, tachi-run, times with zone, no checkout in the shared clone, no big files) · `AGENTS.md` · no note (the file is the rules)
- Private preview deployment: local-only deployment of the private overlay to the Pages `private` branch · `scripts/deploy-private.sh`

### App (`apps/web`)
- Which walk an address opens (2026-12-25 JST): the next walk by default, `?next=0` the old one · `apps/web/src/next.ts`, repeated in `apps/web/index.html` · [[web-ui]]
- What the planner may route in the preview, and what only a guided walk may use (2026-12-26 JST) · `apps/web/src/publicBundle.ts`, `offeredWalk` in `apps/web/src/ui/app.ts` · [[depato-interior]]
- Underground surveys in both stations (2026-12-17 JST) · pick measured floor heights in plan and enter the separate eye-level viewer with optional scale figures · `apps/web/src/ui/surveySection.ts` · [[web-ui]]

- Yamanote stamp rally, JR gates, shopping arcades, west streets, and a Metro network linking both hubs (Y09–Y13, Oedo E27–E30 and its north run E28–E06; walk Y13 ⇄ E06 at Iidabashi, platform change at E28) with a network map, guided multi-leg trips, halts on the way and a hall and square at every away stop, each with a guided loop and a return to JR (2026-12-14 JST) · explicit `?play=` entry in `apps/web/index.html` (bare `/` is the real Explorer since 2026-12-15 JST; bare `/` opens Ikebukuro Central 2 in Japanese since 2026-12-23 JST, and `?station=shinjuku` opens Shinjuku gate 1), alternate entry in `apps/web/play.html` and `apps/web/src/yamanote/` (network, junctions and trip planner in `apps/web/src/yamanote/network.ts`, ride service in `apps/web/src/yamanote/service.ts`, away floors and routing in `apps/web/src/yamanote/remote.ts`, per-stop concourse in `apps/web/src/yamanote/destination.ts`, street square base in `apps/web/src/yamanote/arrivalSquare.ts`, #2213 tap picking in `apps/web/src/yamanote/pick.ts`), shared meshes and train cycle in `stations/shared/yamanote/` · [[web-explorer]]
- Station audio · [[web-explorer]] · VOICEVOX Nemo production in `tools/audio/voice/README.md`, shared playback in `stations/shared/voice.ts`, gate taps, chime and station announcements in `stations/ikebukuro/scene/station-sound.ts`; Shinjuku's train-cycle rumble and cues in `stations/shinjuku/gteki/train-sound.ts` and escalator motor/clatter in `stations/shinjuku/gteki/escalator-sound.ts`, routed through zone acoustics. Shinjuku uses the six picked recordings in `apps/web/src/audio/youtube-cc/`, with 250 ms loop crossfades and attribution in the existing credits dialog. Updated 2027-01-02 JST.
- Store atlas (2026-12-15 JST): on-demand department-store floor directory and cutaway from each station's own preview layouts; routes only to a verified station exit or an official ticket gate (gate only); level-change chips on the route card · `apps/web/src/explorer/storeAtlas.ts`, `apps/web/src/explorer/storeAtlasView.ts`, `apps/web/src/ui/storeAtlasPanel.ts`, `apps/web/src/ui/levelChanges.ts` · [[web-explorer]], [[web-ui]]
- Store visit (2026-12-15 JST): entrances and authored approaches (schematic), validated official-gate handoff, eye-level illustrative room, e2e · `apps/web/src/explorer/storeGates.ts`, `apps/web/src/explorer/storeAccess.ts`, `apps/web/src/explorer/storeAccessView.ts`, `apps/web/src/explorer/storeInterior.ts`, `apps/web/src/explorer/storeInteriorViews.ts`, `apps/web/src/explorer/storeInteriorGoods.ts`, `apps/web/src/ui/storeInteriorDialog.ts`, `tests/e2e/specs/36-store-interior.spec.ts` · [[web-explorer]], [[web-ui]], [[depato-interior]]
- Station levels (2026-12-16 JST) · Show the base station’s public levels and zoom to a place. Use the explicit endpoint buttons to send an eligible gate, exit or platform to the planner. · `apps/web/src/explorer/stationLevels.ts`, `apps/web/src/ui/stationLevelPanel.ts`, `apps/web/src/ui/stationLevelPanel.css` · [[web-explorer]], [[web-ui]]
- Explorer: the 3D station view. Scene load (including precompressed GLBs), walk/camera, route rendering, POI labels, minimap hookup, model-derived connector guards · `apps/web/src/explorer/` · [[web-explorer]]
- UI shell: app frame, search combobox, minimap, identity/merchant cards, rail travel, live region · `apps/web/src/ui/` · [[web-ui]]
- Field recorder: phone walk, offline notes, public/private receipt JSON and optional private-stop overlay · `apps/web/src/field/` · [[web-field]]
- Merchant form: the merchant submission form and payload · `apps/web/src/merchant/` · [[web-merchant]]
- Text directory, `?directory=1` (2026-12-27 JST): search shops, gates and exits without the 3D view or WebGL · `apps/web/src/directorySearch.ts` · [[web-ui]]
- App root: entry `apps/web/src/main.ts`, station registry `apps/web/src/registry.ts`, hours/credits/i18n/no-path helpers · `apps/web/src/` · covered in [[web-explorer]] and [[web-ui]]

### Packages (`packages/`)
- navigation: `createRouter` over a validated bundle (Dijkstra, or a time-dependent Pareto search when hours matter), polyline + ja/en instructions, no-path explanation, shared snap-only guide assembly. The Shinjuku and Ikebukuro routes run through it · `packages/navigation/` · [[pkg-navigation]]
- search: Japanese-aware name/alias search over one station's POIs and tenant brands; marks hits routable or search-only · `packages/search/` · [[pkg-search]]
- schema: the gteki.station/0.1 data contract. `parseStationFiles` composes station/graph/pois/tenants JSON into a `StationBundle` and fails closed · `packages/schema/` · [[pkg-schema]]
- scene-api: the contract between a station's `buildScene` and its hosts (explorer, walk/replay tools, Godot export): `StationScene`, `WALKER_BODY` · `packages/scene-api/` · [[pkg-scene-api]]
- geo: WGS84 ↔ station ENU ↔ renderer frame conversions · `packages/geo/` · [[pkg-geo]]
- cli: `route.ts` (one route as JSON, also called by Godot) and `export-fixture.ts` (synthetic demo station) · `packages/cli/` · [[pkg-cli]]
- godot: Godot HQ client fed by exported GLB + sidecar snapshots; routes/searches by calling the TS CLIs. `src/*.test.ts` runs in root vitest, the GDScript suites in `packages/godot/tests/` run in no CI · `packages/godot/` · [[pkg-godot]]

### Stations (`stations/`)
- Sunshine Aquarium (2026-12-22 JST) · B1 side gallery, World Import Mart, 1F express lift and rooftop entrance rehearsal · [[web-ui]], [[web-explorer]], [[e2e]], `docs/qa/ikebukuro-delivery.md`

- Ikebukuro ALPA B1 (2026-12-22 JST) · West Entrance to Fountain Plaza and back · [[web-ui]], [[web-explorer]], `docs/qa/ikebukuro-delivery.md`
- Ikebukuro Sunshine City passage (2026-12-22 JST) · Underpass entrance, B1 west desk and guided return · [[web-ui]], [[web-explorer]], `docs/qa/ikebukuro-delivery.md`
- Ikebukuro Sunshine 60-dori (2026-12-21 JST) · Shopping street from the five-way entrance to the station side of the expressway and back · [[web-ui]], [[web-explorer]], `docs/qa/ikebukuro-delivery.md`
- Ikebukuro East five-way (2026-12-21 JST) · Exit 35 preview continuation to the Sunshine 60-dori entrance, corner buildings and crossing · [[web-ui]], [[web-explorer]], `docs/qa/ikebukuro-delivery.md`
- Shared acoustic zones (2026-12-06 JST) · reverb profiles, spatial crossfades and emitter gain in `stations/shared/acoustic-zones.ts`.
- Department-store interiors: reusable footprint/floor/entrance generator, near-store instanced kit and Ikebukuro B1/1F next preview · `stations/ikebukuro/scene/depato/` · [[depato-interior]] (2026-11-22 JST)
- Department-store tenant import and relative slot-order data · [[depato-interior]] (2026-12-12 JST)
- Shinjuku: E27-derived station data (`stations/shinjuku/gteki/`), scene build (`stations/shinjuku/scene/`), importers (`stations/shinjuku/tools/`), fare/replay tests (`stations/shinjuku/test/`) · data generation and raw-data runs: [[data-stations]]; vertical kit and shared stair profile: [[shinjuku-kit]]; prepared-layout bake and explorer integration: [[web-explorer]]; other scene areas: no note yet (station lead)
- Ikebukuro Exit 35 preview (2026-12-21 JST) · Green-dori storefronts, portal, pavement and walkers in `stations/ikebukuro/scene/exit35-street.ts` and [[web-explorer]]. Source limits in `docs/qa/ikebukuro-delivery.md`.
- Shinjuku rail preview (`?next=1`, 2026-11-26 JST): graph registry and approach-loaded lane scene modules in `stations/shinjuku/scene/rail-registry.ts` · [[web-explorer]]
- Shinjuku episode preview (`?next=1`, 2026-12-01 JST): the Exit 1 commuter and mat in `stations/shinjuku/gteki/shinjuku-episode.ts` load after first control · [[web-explorer]]
- Hero-zone lightmaps (2026-12-03 JST): approach-loaded preview GLBs and UV1 lightmaps · [streaming contract](../assets/hero-zone-streaming.md) · [[pkg-scene-api]]
- Shinjuku V2 look (2026-11-29 JST): default presentation from Exit 1 to the Oedo platform in `stations/shinjuku/scene/exit-look.ts`, with `?look=legacy` as the opt-out · [[shinjuku-kit]]
- StationLookV2 (2026-12-03 JST): station-coordinate fixture fill and wall contact fields, crease sampling and satin sheen in `stations/shared/station-look-v2.ts` · [[shinjuku-kit]]. Ikebukuro Central B1 derives its preview fill and contact from the lit GLB, fitted signs and column footprints in `stations/ikebukuro/scene/central-look.ts`.
- NPC Asset & Crowd Pipeline · JP-02 (2027-01-02 JST) · [JP commuter build and source rights](../../tools/blender/character/npc/README.md), [Workbench](../../tools/blender/web_preview/README.md), `stations/shared/npc/runtime.ts`, `assets/library/npc/crowd.json` · [[web-explorer]]
- Shared cat camera (2026-12-06 JST): opt-in low-angle follow rig, spring damping, reduced-motion framing and obstacle pull-in · `stations/shared/cat-camera-rig.ts`.
- Shared texture streaming (2026-12-06 JST) · desktop and phone VRAM budgets, prioritized KTX2 and image fallbacks, and asset audits in `stations/shared/ktx2-budget.ts`.
- Shared rolling stock (2026-12-29 JST) · E233 and E235 car bodies, liveries, door leaves and door positions, loaded on demand; used by Grand, by Shinjuku 14 and 15 in the Explorer (E235) and since 2026-12-31 JST by Shinjuku South 12 and 8 (E233, shared ten-car set in `stations/shared/rolling-stock/rapid.ts`) · `stations/shared/rolling-stock/`, with the finishes in `stations/shared/finish.ts` · [[web-grand]]
- Shared film grade (2026-12-05 JST): per-zone ACES exposure, fog transitions and tier-aware bloom presets in `stations/shared/film-grade.ts`.
- Shared WebGPU readiness (2026-12-05 JST) · Material audit, opt-in backend detection and PBR normalization in `stations/shared/webgpu-compat.ts`.
- Shared reflection probes (2026-12-05 JST): procedural zone palettes, offline PMREM baking and a next-preview material helper · `stations/shared/reflection-probes.ts`
- Shared station wear kit (2026-12-05 JST) · PBR wall, column and steel wear with instanced conduits, vents, poster frames and stair nosings · `stations/shared/station-wear-kit.ts`.
- Shared hero cat roster (2026-12-06 JST) · localized profiles, URL and storage selection, and station cameo assignments in `stations/shared/cat-roster.ts`.
- Shinjuku department-store exteriors (2026-11-22 JST): `stations/shinjuku/scene/department-stores.ts`, `stations/shinjuku/data/department-stores.json`, `stations/shinjuku/tools/import-department-stores.ts`; nearest-exit evidence in `tests/e2e/specs/31-shinjuku-department-stores.spec.ts` · [[web-explorer]]. Entrance mappings remain with the data lead.
- Station navigation (2026-12-16 JST) · Fare boundaries and route search in [[pkg-navigation]], floor controls and the S2 walk in [[web-ui]], and the surveyed Ikebukuro Exit 18 stair opening in [[web-explorer]].
- Ikebukuro: data (`stations/ikebukuro/gteki/`), scene (`stations/ikebukuro/scene/`), pipeline (`stations/ikebukuro/pipeline/`), lane docs (`stations/ikebukuro/docs/`), entry point `stations/ikebukuro/README.md` · data generation and receipts: [[data-stations]]; scene: no note yet (station lead)
- Ikebukuro shop kit (2026-12-14 JST): shared shopfront kit, signs and `loadShopKit` in `stations/ikebukuro/scene/kit_shops.ts` (Shinjuku imports it, so it stays in its cold open); the `?next=1` counter strips in `stations/ikebukuro/scene/kit_shop_strip.ts`, imported only by the Ikebukuro scene; shops with no verified tenant at their bay use the shared shuttered-bay kit in `stations/shared/shuttered-bay.ts` (2026-12-16 JST) · [[web-explorer]]
- Ikebukuro rail preview (2026-11-26 JST): next-only rail data and approach-loaded scene lanes · `stations/ikebukuro/scene/rail.ts` · [[ikebukuro-rail]]
- Street ambience (#861): synthesized traffic bed and pedestrian-signal chirp, crossfaded by acoustic zone and wired into both explorer stations · `stations/ikebukuro/scene/street-ambience.ts` · no note yet (station lead)
- Shinjuku explorer crowd (#938): the graph's verified walk, stairs, ramp and gate edges adapted for Ikebukuro's `buildCrowd`, wired into the explorer scene as instanced commuters; no escalator or lift riders, no gate queues here · `stations/shinjuku/gteki/explorer-crowd.ts` · no note yet (station lead)

### Tools (`tools/`)
- Field-run ingest: recorder JSON validation, dry run and station importer dispatch · `tools/field-ingest/ingest.ts` · [[data-stations]]
- Store data age: public store/mall hours, tenant and verified entrance read dates, oldest first; Markdown or JSON (`pnpm data:age`) · `tools/data-age/report.ts` · this index
- Destination audit (2026-12-26 JST) · `pnpm coverage:destinations` checks the top eight name results and two-way graph routes in four public bundles. See `tools/coverage-matrix/destinations.ts` and the [handoff](../HANDOFF.md#destination-audit).
- Coverage matrix: hand-kept public row ownership, derived POI/tenant counts, router reachability and report-only Markdown drift (`pnpm coverage:matrix --check`) · `tools/coverage-matrix/rows.ts`, `tools/coverage-matrix/report.ts` · this index. The journey report (2026-12-16 JST) compares two-way public graph reachability with continuous 3D guides via the closest eligible gate. Run `tachi-run -- pnpm exec tsx tools/coverage-matrix/journeys.ts`.
- GIS: its own pnpm workspace. Source acquisition, CRS conversion, offline station models (station-build), S03 nav graph, publish path into the stations · `tools/gis/` · [[gis]]
- Map generator: `tools/map/gen-symbols.mjs` and its test `tools/map/map.test.ts` · this index
- Private overlay builder: `tools/private-overlay/build-overlay.ts` · builds station contract overlays from private additions for local builds/dev only
- S03 private seam drape: `packages/godot/src/drape-edges.ts` · optional second generator stage snaps nodes and routes walk edges over the scene floor.
- Route clip audit: `packages/godot/src/route-clip-audit.ts` · headless check of a private build's added edges against the real station scene (floor within ±0.3 m, no wall crossing); `--route <from> <to>` audits one route
- Geometry scan (2026-12-24 JST): `tools/qa/geometry-scan.ts` (`pnpm scan:geometry <shinjuku|ikebukuro>`) · lists suspected coplanar overlaps and detached parts in the headless live scene, ranked by apparent size from the routes; diagnostic only, without the `?next=1` layer. Detector: `packages/godot/src/geometry-defects.ts` · [[pkg-godot]]
- Stair scan (2026-12-25 JST): `tools/qa/stair-scan.ts` (`pnpm scan:stairs <shinjuku|ikebukuro>`) · walks every stair and escalator with the visitor's body and lists what blocks it, missing floor and openings to the void, with a clearance table; diagnostic only, without the `?next=1` layer. Detector: `packages/godot/src/stair-defects.ts` · [[pkg-godot]]
- Entrance-to-platform replay (2026-12-26 JST) · `pnpm replay:trip <station>` from `tools/qa/station-trip.ts`. Independent journeys in both directions, plus controller traces for Shinjuku E27. See `docs/qa/station-trip.md`.
- Navmesh floor splits: `packages/godot/src/navmesh-floors.ts` partitions bundle and physical scene inputs for `navmesh-bake.ts` / `navmesh-audit.ts`; `--split-plan` prints floor groups without baking · [[pkg-godot]]
- Greybox stats: `packages/godot/src/greybox-stats.ts` · headless runtime passage statistics for public stations or local private overlays; JSON is printed to stdout.
- Scene quality (2026-12-28 JST) · `pnpm qa:scene <new-dir>` checks gate signs and route endpoints on the ordinary site. Guided trips and store entry use `tools/qa/scene-journey.mjs`. The local daily job uses `tools/qa/scene-patrol.mjs` and `tools/qa/install-scene-patrol.mjs`, tested by `tools/qa/scene-journey.test.mjs`. See `docs/qa/scene-quality.md`, runner `tools/qa/scene-quality.mjs`, measurements `tools/qa/scene-probes.mjs`, report `tools/qa/scene-quality-report.mjs` and tests `tools/qa/scene-quality.test.mjs`.
- Before/after frames (2026-12-24 JST): `tools/qa/capture-compare.mjs` · the same golden cameras or inspector links on two or more commits, with a manifest and one contact sheet per view; how-to and list format in `docs/qa/capture-compare.md`, test `tools/qa/capture-compare.test.mjs`
- Performance replay (2026-12-27 JST): `tools/qa/perf-replay.mjs` · the same walks (Shinjuku, and Ikebukuro Central 2 to Exit 35) and station changes on one or more commits with natural frames; raw runs, one JSON and one comparison; how-to in `docs/qa/perf-replay.md`, test `tools/qa/perf-replay.test.mjs`. It shares worktrees, server, browser and clean-up with capture-compare through `tools/qa/commit-run.mjs`
- QA: L2 acceptance pack, avatar baseline, recognition and Shinjuku B checks · `tools/qa/` · no note yet (visual lead); the protocol is in `docs/qa/protocol.md`
- Blender: asset build, GLB validation, texture budget, Godot import · `tools/blender/` · no note yet (visual lead); start at `tools/blender/README.md`
- Fonts: the sign-font subset (`pnpm fonts:subset`) · `tools/fonts/` · no note yet
- Test box: `tools/test-box.mjs` (`pnpm test:heavy:box`) and `tools/box-idle.mjs` · no note yet

### Tests
- E2E: Playwright smoke and guided walkthrough, run against the built app · `tests/e2e/` · [[e2e]]
- Unit: co-located `*.test.ts`, collected by the root `vitest.config.ts`. `*.heavy.test.ts` runs only under `pnpm test:heavy`.

### Docs, CI, deploy
- Architecture and product: `docs/architecture.md`, `docs/product-vision.md`, `docs/acceptance.md`, `docs/ci-limits.md`
- Plan and acceptance: canonical `docs/release/plan.yaml`, generated journey and mobile /plan page · `tools/plan/build.mjs`, `tools/plan/page.html`; schema and editing: `docs/release/plan-schema.md`
- Release journey: the v1.0 acceptance table (rows J1–J14, in playhead order) and the working method; a PR names the row it moves · `docs/release/journey.md`
- Core contracts: `docs/core/contract.md`, `docs/core/merchant-submission-format.md`
- GIS records (acquisitions, decisions, rights, S03): `docs/gis/`; start at `docs/gis/README.md` · data-lane view: [[data-gis]]
- Research and source register: `docs/research/`; start at `docs/research/source-register.md` · lines, gap table, field run and receipts (#533): [[data-research-lines]]
- Data rights: OD-34 precedents and per-source rights classes · `docs/research/owner-decisions-pending.md` · [[data-rights]]
- Assets and visual: `docs/assets/`, `docs/visual/`, `assets/`
- CI: `.github/workflows/root-test.yml` (typecheck + root vitest, the merge gate together with `test`), `.github/workflows/gis-test.yml`, `.github/workflows/e2e-smoke.yml` (browser jobs: all of them on ready PRs, drafts labelled `full-ci` and daily on `main` at about 04:30 JST; only the golden cameras on other drafts; none when no changed file can affect the site; chosen by `tools/ci-scope.mjs`, reported as `e2e-full`, see `docs/ci-limits.md`), `.github/workflows/e2e-full-start.yml` (starts the full set when a draft becomes ready or gets `full-ci`), `.github/workflows/reuse.yml`, `.github/workflows/deploy-pages.yml`
- Deploy: `deploy/cloudflare-pages/`
- Player feedback (J14): menu form, automatic game snapshot, Pages Function/KV and local triage command · `apps/web/src/ui/feedback.ts`, `functions/api/feedback.ts`, `tools/feedback/list.mjs` · setup: `deploy/cloudflare-pages/feedback.md`
- Licensing: `REUSE.toml`, `LICENSES/`, `NOTICE`

## Common commands
- Root types and default tests (the private-overlay test imports the separate GIS package) · `tachi-run --heavy -- sh -ec "pnpm --dir tools/gis install --frozen-lockfile && pnpm typecheck && pnpm vitest run --maxWorkers=2 --testTimeout=15000 --hookTimeout=30000"`. The station checks and data pipeline steps in `.github/workflows/root-test.yml` are separate.
- GIS on Node 26 · from the root with Node 26 on PATH, `tachi-run --heavy --host --cpu -- sh -ec "cd tools/gis && pnpm install --frozen-lockfile && pnpm typecheck && pnpm test"`
- Dev server: `pnpm dev`. Build: `pnpm build`
- Regenerate symbols: `pnpm map:gen`
