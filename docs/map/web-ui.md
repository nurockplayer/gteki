---
area: web-ui
owner: gteki-fa
updated: 2026-10-26 JST
---
# Web UI (app shell, search, minimap, cards, rail)

JR ride (2026-12-23 JST). `centralPicker.ts` filters trains to Shinjuku. `exit35Walk.ts` offers boarding only at ticketed arrivals recognized by `platformRide`. `railRideDemo.ts` owns the modal and `railRideScene.ts` owns its two render passes. Cancellation before station loading keeps the walk in place. See [[ikebukuro-rail]].


Apple Road (2026-12-23 JST). `centralJunctions.ts` checks the three public B1 links at the North Passage end. `ikebukuroTrips.test.ts` covers both directions from JR Central 2.

West concourse (2026-12-22 JST). `apps/web/src/ui/centralWest.ts` checks the public B1 run against both bundles. `apps/web/src/ui/westSheet.ts` lists walking distances from the current stop and repeats the selected transfer sign at Central Passage. Open it from B1 halls at JR Central 2 or from the western arrival card. In the preview, Search & route can also reopen the directory before the visitor moves or selects an endpoint at Central 2.

## What it does

- Text directory (2026-12-27 JST). `apps/web/index.html` sends `?directory=1` to `startDirectory` in `apps/web/src/directorySearch.ts` before the App is imported. It loads the chosen station with `loadDirectory` and searches it with `createSearchIndex`, so it must never import the App, three or a scene. `#boot-directory` in the same page links to it during boot and on the startup error; the search panel's `.directory-link` does so afterwards, including when a station fails to load.
- Tokyo directory cards (2026-12-28 JST). `apps/web/src/tokyoDirectory.ts` pairs only the printed 1F Starbucks listings in KITTE Marunouchi and First Avenue Tokyo Station with official mall access information. The starting point is manual. Signs are landmarks, not routes. Keep the station graph, ranking and 3D independent.

- Aquarium walk (2026-12-22 JST). `planAquarium` in `apps/web/src/ui/centralWalk.ts` joins the illustrative B1 and rooftop paths to the Mart's existing directed escalators and dedicated 1F lift. `exit35Walk.ts` stops the walking guide at the lift and continues from the destination landing. Only the preview minimap receives the two additional paths.

- ALPA B1 (2026-12-22 JST). `planPassage` checks the illustrated entry and original plaza links in both directions. `exit35Walk.ts` continues from the west desk to the audience floor, then returns to the desk and underground passage. The rehearsal adds nothing to public search.
- Ikebukuro B1 west (2026-12-22 JST). `centralWalk.ts` checks the street handoff and plans the passage separately. `exit35Walk.ts` keeps the simulation and works note visible on both legs. Only the preview minimap receives the extra level from `sunshine-passage-plan.ts`.

- Ikebukuro Sunshine 60-dori (2026-12-21 JST). `apps/web/src/ui/centralWalk.ts` checks the full preview edges for the shopping street and clips both directions to the same entrance and station-side stop under the expressway. `app.ts` hands over from the current feet. `exit35Walk.ts` offers the return via the entrance, Exit 35 and Central 2.

- Ikebukuro East five-way (2026-12-21 JST). At Exit 35, `apps/web/src/ui/exit35Walk.ts` offers a separate street preview. `planSunshineWalk` in `apps/web/src/ui/centralWalk.ts` checks the five outdoor links in each direction, trims the displayed walk to the first pair of buildings and sweeps it against the loaded scene. The entrance view is not a public search destination.

- JR gate notice (2026-12-25 JST). On a free walk in the Ikebukuro preview, `createGateNotice` in `apps/web/src/explorer/gateNotice.ts` reads the `rail:jr:` gate edges and `app.ts` shows the guided card's own text as a toast, once per entry. A guide, or a card whose line runs through the gate, keeps it silent. Metro, Seibu and Tobu gates have no position in the lane data, so they give none.

- B1 recovery (2026-12-22 JST). `exit35Walk.ts` records public hall detours in `centralTrail.ts` and checks the walked return with `previewWalkLeg`. `centralRetrace.ts` shows the distance back to the route separately from the distance to the destination.

- M25 planner search (2026-12-22 JST). `app.ts` pairs all three indexed Central Passage gate names with Japanese signs in English results. They remain search-only.

- West transfers (2026-12-22 JST). `apps/web/src/ui/centralTransfer.ts` pairs M25 West and TJ01 Central 2 sign cards with the shared public stop checked by `centralJunctions.ts`. The picker offers a separate West Exit hall walk for Hope Center. See [[ikebukuro-rail]] for the limits on paid access.

- Ikebukuro train search and turns (2026-12-21 JST). `apps/web/src/ui/centralTrainFind.ts` filters the existing train directory by bilingual labels, service codes and inventory platform numbers. Matching an unplaced gate sign never grants a route. `apps/web/src/ui/centralTurns.ts` computes left and right from the selected ENU polyline once per direction. The walk card gives gate, stair, off-route and arrival messages priority over the next bend. See `tests/e2e/specs/42-ikebukuro-central.spec.ts` for the loaded-scene sweep and train-to-exit journey.

- Ikebukuro B1 and shopping (2026-12-22 JST). `apps/web/src/ui/centralJunctions.ts` checks the existing public stair links and Orange Road before offering B1 endpoints. `centralPicker.ts` lets a visitor search by passage or exit number and choose the underground junction separately from the stair top. `centralArcades.ts` adds the station shop directories and shows which zones each publisher actually names. These listings have no walk button. `centralServices.ts` searches the unlocated facilities and shows the operator wording to a member of staff.
- Ikebukuro onward journeys (2026-12-21 JST). `apps/web/src/ui/exit35Walk.ts` keeps both endpoint selections. `apps/web/src/ui/centralPicker.ts` starts the next trip at the current arrival. `apps/web/src/ui/centralWalk.ts` routes each direction independently, keeps public walks unpaid and checks JR preview geometry in the scene. JR transfers stay inside the gates. The opening uses Central 2. Other mixed journeys may cross once at North, South, Central 1 or Central 2 in the preview. ISP ends at the B1 foot of stair 36.

The Explorer home (2026-12-23 JST) defaults to Japanese. Use `?lang=en` for English. Bare `/`, language and tracking links, and `?station=ikebukuro` land at Ikebukuro JR Central 2 Gate (`c_g2`) with the planner folded. Explicit `?station=shinjuku`, legacy `?open=world` and stationless `look` links retain Shinjuku B1 gate 1 and the Oedo sample route. The preview `?next=1` keeps the same real-gate landings (`landingFor` in `apps/web/src/ui/stationLinks.ts`). Explicit older URLs keep their own view: `from`, `to`, `open=search` and `jump=sunshine` are not landings. The cold-open card's overview button opens the actual 3D overview mode and its search button opens the real planner. The stamp rally is retained for compatibility on explicit `?play=ikebukuro` or `?play=shinjuku` (e2e rally specs use these URLs). Station-specific HUD only; no stores, tenants or times are invented, and preview floors keep their verified-versus-preview limits. Tests: `tests/e2e/specs/31-cold-open.spec.ts` (`real Explorer`). The shell in `apps/web/index.html` imports the game or the explorer according to the URL. The game menu in `apps/web/src/yamanote/stage.html` links to station walks, route planning and search. The explorer's station menu returns to the selected platform. See [[web-explorer]].
`apps/web/src/ui/app.ts` is the shell: one `App` class that builds the DOM, owns the state object `s` (station, router, search index, origin, destination, route, guide), and wires the search panel, route sheet, HUD, credit line and coverage dialog around the `Explorer`. Each small module beside it is a pure helper (keyboard rules for comboboxes, minimap geometry, card models, live-region text) with its own test. Language switching (ja and en) and the URL state (`station`, `from`, `to`) are handled here too.

## Main files and functions
- Ikebukuro exits (2026-12-21 JST). `ikebukuroTrips.ts` matches public connector identity, position and floor before `centralPicker.ts` offers directions. `centralWalk.ts` rejects missing or misaligned routes. `centralExitPaths.ts` fits selected preview segments without changing the shared bake. With `qaSceneQuery=1`, `scanProbe().centralExitPath(id, back)` supplies the planned points for independent body and ground checks against the loaded scene. A matched public shop can carry its directory selection through a station walk and back into its floor guide.
- Ikebukuro shop search (2026-12-21 JST). The Shopping tab in `apps/web/src/ui/centralPicker.ts` searches all six building guides. It uses the same text normalization, repeated floor names and listing order as `apps/web/src/ui/storeAtlasPanel.ts`. A selection checks the store, guide source, row, level and tenant again in the preview before highlighting. A match opens the directory without starting a route. An annex row cannot select a main-building plate.
- Ikebukuro, Trains & shopping (2026-12-21 JST) · In the public build’s next preview, `apps/web/src/ui/centralPicker.ts` shows the eight line codes and six station stores assembled in `apps/web/src/ui/ikebukuroTrips.ts`. Enter from the B1 Central 2 opening or after the return leg. For directions, `apps/web/src/ui/centralWalk.ts` replans each way using the current profile. A public store handoff ends at the named station location. [Tokyo Metro’s exit list](https://www.tokyometro.jp/station/ikebukuro/yardmap/index_print.html) groups PARCO under 22 without resolving its buildings. The same page’s station map (as of 2026.10, read 2026-12-24 JST) prints Exit 5 beside Esola. That exit has no node, so the list and the floor guide name it and say that no walk leads there (`namedExitPoiId` in `apps/web/src/explorer/storeAtlas.ts`). The directory can open a store directly. Closing it returns to the same station position and restores the return button. Choosing a different destination in the planner ends the previous walk. No door, opening time or tenant position is inferred. The separate platform viewer preserves the station avatar. See `tests/e2e/specs/42-ikebukuro-central.spec.ts`.
- Ikebukuro Central 2 → Exit 35 (2026-12-20 JST) · `?station=ikebukuro&next=1&lang=en` offers free walking and a guided round trip. `app.ts` plans each direction with unpaid-only access and the current accessibility and opening-hours settings. `exit35Walk.ts` starts at the public-side opening pose, follows the existing navigation geometry, and checks walked ground before retracing a detour. Off-route distance describes the simulated avatar, with no device positioning. The two stairs exclude a step-free journey.
  - [JR East's illustrated guide](https://media.jreast.co.jp/articles/4813) supports the East Exit direction, yellow 35 signs, short descent and final ascent. Its departure photo is from Central 1. Do not transfer that gate's turn to Central 2. The starting offset, in-scene distances, rails, storefronts, sign placements and street backdrop are model details, not survey claims. No field check of present tenants, temporary restrictions or hours. This walk ends at the top of Exit 35.
- Survey preview (2026-12-17 JST) · `apps/web/src/ui/surveyLocator.ts` calls `sectionAt` in `apps/web/src/ui/surveyColumn.ts` for the centre of the plan. A selection returns to `apps/web/src/ui/surveySection.ts` at the measured height. Measuring a distance disables this action. The detached viewer in `apps/web/src/ui/surveyEye.ts` can show illustrative people on clear, continuous floor patches checked by `apps/web/src/ui/surveyEyeGround.ts` and `apps/web/src/ui/surveyScaleSpans.ts`. The switch starts off. `apps/web/src/ui/surveyFigures.ts` follows the measured floor and releases its scene on exit. The live route and station avatar stay in place.
- `apps/web/src/ui/stationLevelPanel.ts` with `apps/web/src/ui/stationLevelPanel.css` (2026-12-16 JST) — A side panel on desktop and short landscape screens, and a swipeable floor selector on portrait phones. On short touch screens the planner folds when the floor panel opens. The route stays selected. The current storey determines each lift’s focus point. Toilet locations mark reference areas. Only the explicit From here / To here buttons on an eligible gate, exit or platform change a planner endpoint. The station, place and connector positions must still match the live bundle. See [[web-explorer]] for level rendering and route evidence.
- Overview display aids (2026-12-16 JST) — the compass and scale plaque and the level section view are explorer render features (`apps/web/src/explorer/overviewCompass.ts`, `apps/web/src/explorer/stationSection.ts`); see [[web-explorer]]. The level panel above does not change planner state for them. For journey coverage (graph reachability against continuous 3D guides), run `tachi-run -- pnpm exec tsx tools/coverage-matrix/journeys.ts`; the script is `tools/coverage-matrix/journeys.ts`.
- `apps/web/src/ui/guideCard.ts` (2026-12-16 JST) — `countdownCard()`: the preview guide card's stated distance ("~306 m", "約306m") counts down within its instruction, scaled from guide progress onto the stated figure. It opens on that figure, never shows more and reads ~1 m at the boundary. Only the figure changes; the detail keeps the full instruction text.
- `apps/web/src/ui/staleBuild.ts` (2026-12-24 JST) — `watchStaleBuild()`, started in `apps/web/src/main.ts`, hears every failed on-demand import (`vite:preloadError`) and offers a reload when the site now serves another build. Call sites keep their own message for other failures. `apps/web/public/assets/404.html` makes Cloudflare Pages answer 404 for a missing file under `/assets/` only.
- `apps/web/src/ui/feedback.ts` — feedback dialog, Turnstile widget and payload builder; Send captures the explorer's canvas/pose/time, with localized strings from i18n. `apps/web/src/ui/feedbackUrl.ts` allowlists game URL parameters on client/server. `functions/api/feedback.ts` verifies Turnstile before storing reports in KV for 90 days; `tools/feedback/list.mjs` downloads new entries and screenshots for triage. Setup: `deploy/cloudflare-pages/feedback.md`.
- `apps/web/src/ui/interactionPrompt.ts` — simulated interaction button, status and session-held item.
- `apps/web/src/ui/app.ts:83-1479` — class App, the whole shell.
- `apps/web/src/ui/app.ts:131-161` — start(): builds the Explorer (click and guide callbacks), sets the panel, minimap and sheet elements, lists stations, opens the station named in the URL or the first real one.
- `apps/web/src/ui/app.ts:165-215` — layout(): the DOM tree (viewport, panel, sheet, HUD, minimap, toast, credit footer).
- `apps/web/src/ui/firstRun.ts:3-26` — FIRST_RUN_KEY, shouldShowFirstRun(), markFirstRunDone(), DEMO_PAIRS and demoPair().
- `apps/web/src/ui/app.ts:233-266` — field(): one search combobox (from or to) with its note and results list.
- `apps/web/src/ui/app.ts:283-353` — openStation(): loads a station through the registry, creates the router and search index, calls `Explorer.loadStation`, then restores from and to.
- `apps/web/src/ui/app.ts:594-682` — renderResults(): typed hits or grouped, routable empty-query suggestions, recent picks, hints and tenant tags.
- `apps/web/src/ui/app.ts:694-710` — setCombo(): combobox open state and ARIA.
- `apps/web/src/ui/app.ts:720-734` — syncPanelMascot(): shares the start_hint visibility condition with the first-visit guide card.
- `apps/web/src/ui/app.ts:675-702` — setOrigin(), setDestination(), swap().
- `apps/web/src/ui/app.ts:775-801` — computeRoute(): `routeBetween`, then the explorer's showRoute and the minimap's setRoute.
- `apps/web/src/ui/app.ts:803-951` — renderSheet(), fillSheet(): the route sheet (steps, no-route text, hours, credits).
- `apps/web/src/ui/app.ts:963-978` — onMode(), renderIdentity().
- `apps/web/src/ui/app.ts:980-1067` — renderHud(): HUD for the current mode.
- `apps/web/src/ui/app.ts:1165-1215` — startGuide(), jumpGuide().
- `apps/web/src/ui/app.ts:1227-1279` — bindGuideKeys(), onGuideStop(), onGuideProgress().
- `apps/web/src/ui/app.ts:1332-1424` — renderCredit(), openCoverage() (coverage dialog).
- `apps/web/src/ui/app.ts:356-379` — startRailRide(): the rail demo entry.
- `apps/web/src/ui/app.ts:1439-1478` — exposeTestHooks(): the `window.__gteki` test hooks.
- `apps/web/src/ui/combobox.ts:22-41` — comboboxKeys(): arrow and enter behaviour; `58-62` isImeKeydown() ignores IME confirm keys; `83-105` inputAria(), optionAria(), applyAria().
- `apps/web/src/ui/minimap.ts:41-736` — class Minimap: circular minimap, floor picker, full-width overlay on tap. `129-187` constructor; `253-293` setStation(); `302-319` setRoute(); `421-486` refresh(); `585-663` renderOverlay(); `666-687` updateMarkers().
- `apps/web/src/ui/minimapGeometry.ts:12-22` — currentFloorId(); `25-40` floorWalkGraph(); `43-47` toMinimap(); `58-84` routeOnFloor(); `102-118` floorTransitions(); `201-214` advanceRouteSeg(); `223-230` rimBearing().
- `apps/web/src/ui/identityCard.ts:54-111` — class StationIdentityView: station identity card and overview; `66-77` showCard(); `81-103` renderOverview().
- `apps/web/src/ui/merchantCard.ts:19-26` — merchantPrecision() (point, area or search); `45-60` merchantCardModel(); `70-96` merchantCardEl().
- `apps/web/src/ui/railTravel.ts` — hasRailRides(), railStationName(), platformRide(). `railRoutes.ts` lists every ride of a station (`railRides()`) and `ridePicker.ts` chooses one; both load on request, as do `feedback.ts` and `approxAreaDraw.ts`, to keep the first page load within 6 MB ([[station-tokyo-shibuya]]).
- `apps/web/src/ui/railRideDemo.ts` — RailRideDemo offers keyed intermediate stops when its optional seventh argument `canAlight(to, arrivalNode)` confirms availability. `onArrival(to, arrivalNode)` receives the selected stop or original endpoint. Shinjuku → Shibuya and South 14 → Tokyo share Yoyogi 2. Only `railRoutes.ts`’s `yoyogiReturnRide("platform-1")` returns to Shinjuku South 15 (2026-12-29 JST).
- `apps/web/src/ui/labels.ts` — poiLabel(); createLabelSearch(), the station search that also knows those labels (#2570); nodeLabel().
- `apps/web/src/ui/live.ts:25-36` — routeLiveMessage(); `39-41` searchLiveMessage(); `49-71` class LiveRegion, announce().
- `apps/web/src/ui/mascot.ts:51-82` — mascotLine(); `141-224` class MascotSlot.
- `apps/web/src/ui/categoryFilter.ts:13-16` — categoriesIn(), the shop category filter's options.
- `apps/web/src/ui/emptySuggestions.ts:3-8` — SuggestGroup types and from/to category order; `11-41` emptySuggestions(); `44-58` pushRecent(), readRecent(), writeRecent(); `64-69` exampleQueries().
- `apps/web/src/ui/tenantDisplay.ts:11-27` — tenantLabel(), tenantResultTags().
- `apps/web/src/ui/noRouteText.ts:6-28` — isUnlocatedShop(), poiNoteText(), noRouteText().
- `apps/web/src/ui/firstDirection.ts` (2026-12-27 JST) — firstDirection(): signs to start with from the Oedo platform to five search-only places in Shinjuku, never a route.
- `apps/web/src/ui/onwardTrip.ts` (2026-12-27 JST) — onwardTrip(): the card for a destination at another station, with signs to JR platform 15 only from the Oedo platform to Ikebukuro. `setOnward`, `openOtherStation` and `returnToDeparture` in `apps/web/src/ui/app.ts` keep the departure and the way back; the state is not in the URL. With 改札外のみ on, both first directions and this card give the fare conflict instead of signs.
- `apps/web/src/ui/unverifiedSteps.ts` — `unverifiedSources()`: source titles for unverified edges in a route or instruction.
- `apps/web/src/ui/motion.ts:11` — watchReducedMotion(), the reduced-motion query.
- `apps/web/src/hours.ts:15-23` — printedHours(): a shop's printed hours, hidden when older than 180 days.
- `apps/web/src/ui/farePassThroughText.ts` (2026-12-16 JST) explains a gap in the mapped paths outside the gates. An option that unlocks a legal alternative keeps its own explanation. `stationWalks.ts` keeps the existing S2 stamp for the walk from Shinjuku B1 north to the northwest street exit.
- `apps/web/src/noPath.ts:20-50` — noPathView(): the wording for a no-path cause.
- `apps/web/src/credits.ts:26-34` — sourceCredit(); `57-67` dataFileCredits(); `98-116` overrideCredits(); `119-127` rightsLabel().
- `apps/web/src/i18n.ts:435-458` — strings(), pick(), initialLang(). The Strings type is the ja dictionary's shape.

## Data flow
- Search: a keystroke in `field()` calls `this.s.search.search(q, ...)` (search index from @gteki/search, created in `openStation`). Hits go to `renderResults`, then the chosen one to `setOrigin` or `setDestination`.
- Route: `computeRoute` runs `routeBetween` from @gteki/navigation. A success goes to `Explorer.showRoute`, `minimap.setRoute` and `renderSheet`. A failure goes to `noRouteText` and `explainNoPathBetween`, then to the sheet and the mascot.
- Guide: `startGuide` passes the polyline and stop points to `Explorer.startGuide`; progress comes back through `onGuideProgress`, which updates the HUD and the live region.
- Minimap: `Minimap` reads `Explorer.getPose()` every frame and draws through `minimapGeometry`. Its floor picker uses `currentFloorId` and the station bundle.
- Credits: `renderCredit` and `openCoverage` read the bundle's sources through `credits.ts`.
- Language: a language change re-renders through `refreshAll` (406-425) and `layoutText`. Strings come from `i18n.ts`.

## Tests CI runs
- Root test job: `pnpm typecheck`, then `pnpm vitest run --maxWorkers=4`. Vitest picks up every the tests in apps/web/src/ui.
- Local, one area only: `pnpm vitest run apps/web/src/ui`. Run the full CI command first.
- Through the container: `tachi-run --heavy -- sh -c "pnpm typecheck && pnpm vitest run --maxWorkers=2"`.
- e2e-smoke runs the browser flow in `tests/e2e`. The spec list is in [[e2e]].

## Pitfalls
- `app.ts` is 1479 lines and holds all the state. Put pure logic in a helper module with a test (the folder is built that way) rather than in App.
- IME: Enter during Japanese composition must not select a result. Keep `isImeKeydown` in the key path (`compositionEndMs`).
- The minimap stops jumping on a stray floor reading (#220 follow-up). Floor changes need the connector hint.
- Shop listings: a shop's own point is not a verified entrance (#213), and a search-only listing's point is not verified with a connector (#525). Do not label those as entrances.
- Hours are hidden when the reading date is in the future or older than 180 days (OD-32, `hours.ts`, fix 6625fb80).
- Route evidence: endpoint name evidence is kept out of the path's sources (#491).
- The phone sheet is an occluder for the explorer's overview (#385). Changing the sheet's size refits the overview.
- Test hooks in `exposeTestHooks` are used by QA specs. Changing their names breaks them.

## Related PRs and issues
- #213 — shop category filter and merchant card (PR #480, first slice); the card's point is not an entrance.
- #220 — circular minimap, player-up or north-up (PR #422); floor picker, full-width overlay (`4fdc4a84`, `bb538faf`); stray floor reading fix (`e5059694`).
- #240 — rail demo review items (PR #247).
- #385 — phone route sheet sets the overview's free area (`c7c24e43`).
- #400 — POI chips and identity nudge (PR #483).
- #419 — department-store brand search end to end (`5669a828`); tenant display.
- #121 — list declared data files in the Coverage dialog (`121144d6`, `894eb7d1`).
- #297 — credit wording in ja (`941209b9`).
- OD-32 — printed shop hours (`d42dece0`, fix `6625fb80`).
- #525 — search-only listing is not verified with a connector (`3568e2c5`).
- #491 — endpoint name evidence out of the path's sources (`9761ac83`).
- See [[web-explorer]] for the Explorer the shell drives, [[web-merchant]] for the merchant form, [[pkg-search]] and [[pkg-navigation]] for the engines, and [[INDEX]].

## Store atlas panel and level-change chips (2026-12-15 JST)
- `apps/web/src/ui/storeAtlasPanel.ts` (`StoreAtlasPanel`, CSS `apps/web/src/ui/storeAtlasPanel.css`): store and floor picker, per-store brand search (`findTenants`), zone badge, paid-gate badge, coverage notes and per-floor sources, loading/error/empty states with retry, and a floor close-up toggle (`.atlas-zoom`, aria-pressed, off on every store change; test `apps/web/src/ui/storeAtlasPanel.closeUp.test.ts`, 2026-12-16 JST). It takes the search panel's place as the overview occluder. Data, exit contract and limits: [[web-explorer]] (Store atlas); doors, gate handoff and room: [[web-explorer]] (Store visit). Test: `apps/web/src/ui/storeAtlasPanel.test.ts`.
- `apps/web/src/ui/levelChanges.ts` (`levelChanges`, `appendLevelChanges`, CSS `apps/web/src/ui/levelChanges.css`): chips under the route actions, one per stairs, escalator, elevator or ramp change in walking order. Each comes from the route's own steps (explicit connector mode and from/to floor ids); a tap only frames that connector, entry junction included, via `explorer.focusPoints`, and never starts the guide, changes the route or moves the avatar. Left out: synthetic routes, unverified or synthetic edges, floor changes inside a walk, connectors with no drawn points. Up/down shows only when the route's instructions evidence it. Called from `apps/web/src/ui/app.ts`. Test: `apps/web/src/ui/levelChanges.test.ts`.
- Store visit UI (2026-12-15 JST): the atlas entrance card shows each store's modeled doors and approach (schematic) with an approach fit toggle, a gate-only action (`onGate`: a station route to the official ticket gate, none past it; the store's official onward wording (`advice`) is shown only once that gate is the handed-off destination, `kind: "gate"` in `app.ts`) and a look-inside action that opens `apps/web/src/ui/storeInteriorDialog.ts` (`openStoreInterior`, CSS `apps/web/src/ui/storeInteriorDialog.css`): a full-screen illustrative room, "not a measured or located scene", viewpoints aisle/display/landing/entrance, loaded only on that click. Wiring in `apps/web/src/ui/app.ts` (`openAtlasInterior`, `routeToAtlasGate`). Data tiers: [[web-explorer]] (Store visit). Tests: `apps/web/src/ui/storeAtlasPanel.test.ts`, `apps/web/src/ui/storeInteriorDialog.test.ts`, `apps/web/src/ui/app.store-floors.test.ts`.
