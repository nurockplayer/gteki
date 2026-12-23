# Ikebukuro delivery

Updated 2026-12-23 JST. Begin at `?station=ikebukuro&next=1&lang=en`. Maintain one playable journey through Central 2 across changes. The standard station and the opt-in illustration have separate access rules.

## South Passage to Seibu Annex · 2026-12-23 JST

Choose Shopping → Seibu → South Passage. At the station stop choose Preview Seibu Main → Annex. Walk past the food counters, beside the escalators, through the display gallery and into the bookshop. Take over manually in the passage and resume. Return via the same floor to South Passage and Central 2. Check both directions on phone and desktop. The [access diagram, page 2](https://www.tjk.gr.jp/app/uploads/golftirasi.pdf#page=2) supports the connection order. [Sanseido](https://ikebukuro.books-sanseido.co.jp/shop) identifies the B1 bookshop. The simulation represents December 2026. The door location, alignment, length, decoration, hours and accessibility are unverified. No continuation to the closed Book Wing. Do not offer the model under strict hours or step-free requirements.

## Apple Road and department stores · 2026-12-23 JST

Check the [Seibu annex and book wing guide](https://www.sogo-seibu.jp/ikebukuro/floor-guide/annex-bookstore) (read 2026-12-23 JST). The [Sanseido notice](https://ikebukuro.books-sanseido.co.jp/news/7510) takes precedence over the older directory. The Book Wing closed on 4 October 2026, with 31 December 2026 announced as the final day for the remaining Annex bookshop. Search 書籍館 and open the 1F archive. Page down to B1, switch to Detail, close and open Annex on the same 1F row. Confirm the independent sequence B2, B1, 1F–6F, 8F, 9F, RF. No 7F is listed. The illustration covers representative uses. Aisles, furnishings, cars, views and exact locations are unverified. Verify both desktop and phone in English and Japanese. Try DOJINDO-PHARMACY or TAX REFUND COUNTER on 2F and IKEBUKURO COMMUNITY COLLEGE on 8F. These directory rows must not open a main-building model or borrow its route. The guide establishes the floor only.

From outside JR Central 2, choose B1 halls → Apple Road · North Passage end. Follow the 142 m preview to the junction and return to Central 2. The [Toshima underground map](https://www.city.toshima.lg.jp/documents/55769/1_toshimafun_ja.pdf) supplies the passage name. The destination uses the existing public B1 junction at `n_west`. Keep the three adjoining links open in both bundles or withhold the choice. The length is the model path. The vaulted stretch follows the station geometry. Display cases, pictures, colours and passers-by are interpretations. They establish no shops, doors or opening hours.

Open Shopping → Floor guide & interiors → Look inside → Display. Select a different case, look around, return to Aisle and close the guide. Check [Tobu 1F](https://www.tobu-dept.jp/ikebukuro/search/floor/1F) and [Seibu B1](https://www.sogo-seibu.jp/ikebukuro/floor-guide) separately. Only listings with matching cases get a close-up. The directories inform the categories. Neither the merchandise nor the counter positions are verified against current store displays. No choice here moves the station avatar.

In the upper galleries, compare PARCO main 8F with P’PARCO 6F. Look for dishes in the first and records in the second. Select the opticians on Esola 4F and LUMINE 6F. Check that both shelves have glasses. On LUMINE 2F move between a fragrance shop and a different category, then return to the aisle. Check that the shoppers return and the detail disappears. On PARCO main 8F, switch through all ten restaurants and check each screen behind the dishes. Then repeat on LUMINE 10F. Check all eleven reception desks, ending with the salon. On P’PARCO 6F and 7F compare the record and guitar displays. Merchandise and layouts are illustrative. Close the guide and check the station position and route against the initial state. Replay with `36-store-interior.spec.ts` on both viewports.

## Work in parallel

- **Antigravity** checks one proposed connection against the operator, the dated directory and georeferenced station surfaces. Record the URLs, read dates with zones, floor, paid side, uncertainty and contradicting observations. A diagram alone cannot establish an ENU coordinate.
- **Codex** owns integration. Give each builder one geometry or UI area with its paired tests. Keep one writer per branch. Build the full trip before polishing individual meshes. Test on the public side and through each permitted gate in both directions.
- **Claude** reviews the candidate commit independently. Try a missing floor, a closed gate, a blocked return and a repeated annex label. Cite the affected line and a way to reproduce each finding. Recheck the changed commit after fixes.

Every lane hands back the exact scope, tests run, evidence, uncertainties and remaining work. Start the draft PR while development continues. The public PR runs root, GIS, licensing and desktop and phone browser checks. Review the latest head before merging. After deployment compare the production version with the merge commit and exercise the release URL. Never publish credentials, scratch logs or licensed raw imagery.

### Visitor walk and recorded replay

On an English-language cold start, ask the independent visitor to reach the M25 west approach, explore away from the line and return to Central 2. Give them only the rendered site and normal controls. Record where they stopped, what they believed they reached and any ambiguous wording. An `agy-exec` visual review can cover this step. A screenshot review alone does not demonstrate a walk.

Replay the West Gate journey in `42-ikebukuro-central.spec.ts` on desktop and phone. Start with Search & route. Search for Marunouchi, confirm the West Gate is search-only and select it. The directory should open with the staff question and the limit of the walk, without moving. Confirm a pause and manual takeover keep the avatar in place, the return distance falls and the prompt disappears on rejoining. The endpoint remains the public passage, with the gate position unverified.

From JR Central 2 choose B1 halls and Explore B1 west. Use the West Exit hall, Exit 13 stair foot, west end and JR return in sequence. Check the current row, focus after Escape, and no jump on each selection. The spur at Exit 13 ends below ground. The Hope Center approach ends in the station hall. After a train approach match the Japanese question to the selected operator. No gate coordinates are inferred.

### Shorten the feedback loop

Start route cues and destination search from the same main commit in separate worktrees. The cue owner changes the walking card and its tests. The search owner changes the picker and its tests. One integrator owns the browser journey, generated map and release. Each handoff includes a failing example, a passing example and one change that would shorten the next cycle. Combine the two features before the last full run so both exercise the same browser build. Use an independent reviewer who wrote neither change.

Give each owner the relevant test file and a type check in the brief. For this pair of changes, run `pnpm exec vitest run apps/web/src/ui/centralTrainFind.test.ts apps/web/src/ui/centralTurns.test.ts apps/web/src/ui/ikebukuroTrips.test.ts` and `pnpm typecheck` in the test container. On a snapshot without Git metadata, pass the source commit in `GITHUB_SHA` for the web build. Keep the worktree clean when recording a candidate. A tool installation failure calls for checking the runner log before making a product change.

The root test checks fares and endpoints across all ordered pairs. The browser test in `tests/e2e/specs/42-ikebukuro-central.spec.ts` collects enabled stops from the picker, adds the opening pose and checks each direction against the loaded scene. It reuses a sweep only for the same start, incoming height, planned heights and destination in that frozen scene. Inspect the `[ikebukuro-walks]` line for the renderer tier, pair count, distinct segments and maximum height differences along the path and at the landing. A failure identifies the endpoints and segment. Select `--grep 'sweep onward'` to run that check and the platform 6 journey together without loading a second station.

CI runs the Central 2 journeys in parallel. Look for the desktop sweep on high in `ikebukuro-overview` and the phone sweep on low in `ikebukuro-central-phone`. Each checks the actual tier before measuring the scene. The first journey still exercises the default quality on each device. A geometric sweep does not evaluate camera views, legibility or real-world access. Use a GPU for visual checks and performance measurements.

Before handoff, check a pair of nearby names with different permissions. For example, search for `Tobu Central 1` and verify that the button toward Central 2 is absent. Repeat with the operator omitted and with the number after “Gate”. Press Enter on a single match and on an empty result. Focus may move, but the query and route must not change. Use the same cases in the independent review.

For station changes add `pnpm -C stations/ikebukuro typecheck` and `pnpm -C stations/shinjuku typecheck` to that same run. The workspace check alone misses type errors in station test fixtures.

If the change touches `packages/scene-api/src/index.ts`, run `pnpm --filter ./stations/shinjuku bake:layout --check` early. Shinjuku fingerprints the entire file, including optional fields used only by Ikebukuro. For a type-only edit, rebuild with `bake:layout` if needed and compare the decompressed snapshots. Only the source key should change. Preserve the cold-start size by recompressing the decoded file with `zopfli --gzip --i5` as in 5d7b8f4ec. Check decoded byte equality and rerun `bake:layout --check`.

## Exit 35 and the first Green-dori frontage (2026-12-21 JST)

In the preview, walk from Central 2 to the top of Exit 35 and leave the guide. Walk on to the apron and along Green-dori, turn round and return to the stairs. Check that the number on the portal stays legible without distant exits or JR platforms superimposed. Repeat on desktop and phone. This is a visual continuation on the existing preview strip. The guided endpoint remains the top tread.

Evidence read 2026-12-21 JST:

- [Sunshine City's access photographs](https://sunshinecity.jp/file/official/barrierfree/access.html) show the paved sidewalk, shops and street trees. That itinerary uses an elevator. It does not establish step-free access through the staircase or the exact location of each tree.
- [Daikokuya's directions](https://kaitori.e-daikoku.com/jewelry/shop/ikebukuro-kaitori/) put the shop on the left by Exit 35, next to GiGO. The [street photo](https://shichi.e-daikoku.com/images/shop/ikebukuro-kaitori/route/jr7.jpg) shows their relative order with the Denny’s sign. [GiGO’s directory](https://www.gigo.co.jp/shops/ikebukuro3) and its [opening announcement](https://prtimes.jp/main/html/rd/p/000000367.000034930.html) differ on the building number. We omit it.
- [Denny’s](https://shop.dennys.jp/map/21964/) and [Gusto](https://store-info.skylark.co.jp/gusto/map/018994/) list Takamura Building, floors 3 and 7 respectively. These are upper-floor directory signs only.

At the stair top, use the existing canopy axis and measure outbound from renderer (154, −18.5). Both PLATEAU context tiers have shop-side wall spans about 6.3–18.4, 18.6–22.7 and 22.9–32.6 m along this axis. Assigning the three frontages to those spans is an interpretation. The graphics, dimensions, interiors behind glazing, trees, people, lamps and portal finish are illustrative. The two small roadside structures have unknown uses. No new shop entrance, destination, crossing, through route or change in access is implied. The photos are references only.

## East five-way and Sunshine 60-dori entrance (2026-12-21 JST)

In the Ikebukuro preview select **Guide to Exit 35** and then **Continue to Sunshine 60 St**. Take over on Green-dori, resume from the same feet and follow the bend across the first intersection. The route preview ends between the two corner buildings. Choose **Back to Exit 35**, then **Return to Central 2**. Repeat the street leg on foot in both directions, with the guide dismissed.

The [Sunshine City access photos and map](https://sunshinecity.jp/file/official/barrierfree/access.html) identify 東口五差路 and the diagonal left turn. The map pin represents the junction, not a surveyed kerb. The [Prince Hotel directions](https://www.princehotels.co.jp/file.jsp?id=394873) show the approach from 35 but use the older Lotteria name. [ZETTERIA's directory](https://maps.zetteria.jp/shop/shop2313.html) and the [March 2026 reopening photos](https://ikebukuro-times.com/archives/zetteria-open.html) place the new shop at the left corner. [Milky Way](https://milkyway-cafe.sakura.ne.jp/access.html) identifies the second-floor glass frontage on the right. Read 2026-12-21 JST. No photographs or logos are shipped.

The preview uses the same unpaid links from x35. The node at renderer (231, 24) is still in the crossing. The displayed walk ends one fifth along the next link at (255, 17), within the first block. Both directions require a permitted route and continuous ground. The street scene is illustrative. The stripe count, signal housings, façades, interior lighting, waiting areas and simulated people are inferred. The lights do not show a live phase. This adds no shop access, measured kerb positions, step-free claim or new graph link.

## Sunshine City underground passage (2026-12-22 JST)

From the stop under the expressway, choose **Preview Sunshine City passage**. Stay on the station side, enter beside Sunshine Vision, descend to B1 and turn left. Walk between the moving sidewalks to the West Entrance information desk. Take over, leave the guide line and use **Guide me back**. Reverse at the desk, go up and return via the shopping street entrance and Exit 35 to Central 2. Check both quality levels and verify that the avatar stays at the same coordinates when handing off.

- [Sunshine City access](https://sunshinecity.jp/information/access_train.html) and [English directions](https://sunshinecity.jp/en/information/access.html) identify the entrance next to the screen. Usual passage hours are 07:00–23:30 JST. The [escalator renewal notice](https://sunshinecity.jp/news/entry-32868.html) gives a planned end in late December 2026 JST. Check the actual service on site.
- The [operator's illustrated directions](https://co.sunshinecity.co.jp/file/pdf/conference/access-conference-road_i.pdf) show the descent, moving sidewalks and west desk. The [hotel directions](https://www.princehotels.co.jp/file.jsp?id=394873) show the turn after descending. These references establish the sequence only.
- The connecting offsets, grade change, length, lane choice, signs, artwork and fixtures are illustrative. The guide rehearses one lane in both directions, with no claim about which escalators operate. The moving sidewalks are static scenery. The separate existing surface route is unchanged.

## West Entrance to Fountain Plaza (2026-12-22 JST)

At the desk choose **Continue to Fountain Plaza**. Turn left before the counter, then follow the B1 shopping aisle. Pass the window displays and turn toward the opening at the stage. Stop on the audience floor. Use **Back to West Entrance**, then **Back to the overpass**. Check free walking and recovery on both sides of the entrance. The direct return at the desk remains available.

The [operator's illustrated visitor route](https://co.sunshinecity.co.jp/file/pdf/conference/access-conference-road_i.pdf) shows the turn before the west information desk. The [B1 floor map](https://sunshinecity.jp/information/floor_map/b1f.html) shows the aisle and fountain relative to the information counters. The [venue page](https://sunshinecity.jp/facility/fountain.html) identifies the destination. Read 2026-12-22 JST. Dimensions, door placement, signs, displays and turn distances are illustrative. Tenant positions, current event barriers, opening hours and step-free access are unverified. Only the rehearsal and its minimap have the additional approach. Check on-site signs before travelling.

## Fountain Plaza to the Aquarium entrance (2026-12-22 JST)

Choose **Continue to Sunshine Aquarium** on the audience floor. Follow the B1 gallery past the information counter, ride up to 1F and choose **Ride to RF · 10F** at the black glass lift hall. The rooftop walk passes the ticket counter on the right and ends before admission. Return to the plaza via the same lift and the opposite escalator, then choose **Back to West Entrance**. Check both guide and walking controls. Stepping away from the route must allow recovery from the current position.

- The [operator's route diagram](https://sunshinecity.jp/file/official/resource/information/floor_map/images/img_floor_map_08.png) and [aquarium instructions](https://sunshinecity.jp/aquarium/access/) show a 1F transfer. The [floor guide](https://sunshinecity.jp/information/floor_map/) cautions that a dedicated service can skip B1. The [works notice](https://sunshinecity.jp/news/entry-32868.html) concerns, among other equipment, the escalators behind the stage. The simulation keeps the rear bank closed. It uses the Mart's paired escalators and the dedicated aquarium car, never the planetarium car. No live service, hours or step-free eligibility are asserted.
- The [entrance description](https://sunshinecity.jp/file/official/barrierfree/facility/aquarium.html) locates the ticket counter to the right leaving the lift lobby. The [lift photo](https://sunshinecity.jp/file/aquarium/resource/access/images/img_access_01.jpg) and [earlier entry photographs](https://capuca.jp/tavi-que/spot/activity/tokyo-sunshine_suizokukan/) inform the illustrative finishes. Corridor geometry, queue, counter and entrance positions, lift speed and game signs are illustrative. These links are absent from the public router.
- The [venue elevation](https://co.sunshinecity.co.jp/file/pdf/fountain/fountain_202607.pdf#page=17) supplies the LED dimensions and placement. The [stage photo](https://co.sunshinecity.co.jp/file/resource/fountain/images/index_visual_01.jpg) informs the water, lights and finish. The animation and light response are illustrative. ALPA display treatments reference store photos for [INGNI](https://sunshinecity.jp/shop/shop_list/entry-497.html), [Lattice](https://sunshinecity.jp/shop/shop_list/entry-558.html) and [niko and ...](https://sunshinecity.jp/shop/shop_list/entry-606.html). No tenant is assigned to an illustrative window. Sources checked 2026-12-22 JST.

## Sunshine 60-dori to the Shuto Expressway (2026-12-21 JST)

At the entrance choose **Continue to the overpass**. Walk freely or use the guide. Take over at the bend and rejoin. Look for the screen on the right, then stop under the near edge of the elevated road. Return via the entrance, Exit 35 and Central 2. Check the side of the corner landmark on the way back. The Japanese and English cues end before the road. The underground rehearsal is a separate choice here.

Evidence consulted 2026-12-21 JST

- [Sunshine City's directions](https://sunshinecity.jp/information/access_train.html) identify the large Sunshine Vision screen on the right. The [photo sequence and map](https://sunshinecity.jp/file/official/barrierfree/access.html) show the screen, blue lettering and the approach. A point where a photo was taken cannot establish a building corner or a kerb.
- [Nitori's store directory](https://shop.nitori-net.jp/nitori/spot/detail?code=0000005754) identifies the Sunshine 60-dori location. The [walking photographs](https://tabidan.tokyo/ikebukuro-station-to-sunshine/) help place the shop in relation to the screen. The old Tokyu Hands signage in the access photos is historical.
- The [shopping street listing](https://omise.info/street/31ec6411ec594569) places the end of the street at the intersection under the elevated expressway. Deck dimensions, piers, lights, kerbs, unnamed building fronts, the exact screen and shop positions, display artwork and passer-by movements are illustrative. No third-party photo, video or artwork is included.

The entrance at renderer (255, 17) and the stop at (480.53, −56.51) are cuts along existing preview links at the authored 31.6 m grade. The latter is 27% of the way from the west to east expressway nodes, about 1.55 m inside the modelled deck. It is neither a surveyed waiting area nor an access point. Check the entire links in both directions for policy and the displayed section against the scene before starting. Keep the public graph, fare boundaries, hours, accessibility and POIs unchanged.

## What can move into navigation

From any reached stop, choose the next destination. The new leg starts at the current feet. The reverse action returns to the preceding stop, and B1 halls offers a direct route back to the Central 2 opening. The same choice is available after closing a shop guide. This tracks the simulated walker only.

Check the opening, six public halls, two ends of Orange Road, 16 B1 exit junctions, five west passage points, four JR gate approaches, 26 stair endpoints and eight JR platform faces in both directions. With the default preview profile this gives 68 distinct stops and 4,556 ordered trips per quality tier. Count both transfer directions at the same west passage point. Keep the printed [ISP access instructions](https://www.web-isp.co.jp/access/) separate from the 3D route. They describe a turn after descending stair 36. A visitor arriving along B1 faces a different direction, so use the overhead mall sign as the landmark and stop at the stair foot (2026-12-21 JST).

On B1 (2026-12-22 JST), search Trains for M25 or TJ01. The [Toshima plan, page 2](https://www.city.toshima.lg.jp/documents/17300/undergroundmap_202201.pdf#page=2) places the Marunouchi Central Passage West Gate beside Tobu Central Gate 2. Both walks stop at the existing public junction `c_w`. Compare the [Tokyo Metro map](https://www.tokyometro.jp/station/ikebukuro/yardmap/index_print.html) and [Tobu station guide](https://www.tobu.co.jp/railway/guide/station/info/7105.html) to the Japanese sign names. Neither opening nor the paid paths are measured. Check that the other line shows the current position here. Choose Shopping and Hope Center, follow the [mall's westward approach](https://tobuhopecenter.jp/info/access/) to the West Exit hall, then reverse. The directory, food hall and platform models do not establish doors, floor changes or fare access.

The B1 halls tab uses six named public areas from the existing station bundle. Walk to the junction inside Central, North or South Passage, or the underground East, West or West (South) exit hall. Check both directions against the real scene. The hall names do not locate a fare gate, storefront or street entrance.

Search for 35 in both B1 halls and Exits. Check the shared 34/35 junction and the separate 35 stair top, then walk back down. Search for Orange Road and walk from the Central Passage end to the South Passage end. The North Passage floor treatment follows the existing sloping floor to 20a and 20c. Check the overhead fixtures at the vaults. Keep the public graph unchanged.

Facilities lists 95 unlocated records across six categories. Search for lost property or an exit number, then open a listing to show the original Japanese to staff. Keep printed hours, dates and operator wording separate from current availability, step-free routing and measured positions.

Shopping adds 139 unplaced listings from seven station directories alongside the six building guides. Use the published hall or zone when available and keep the Japanese wording visible. ISP’s separately mapped approach still ends at stair 36. No tenant in this list gains a location or route.

The Central 2 exit directory (2026-12-21 JST) has 57 numbered entries. Of these, 31 have no verified position. The preview offers 22 upper stair landings and four B1 stair feet (4, 13, 20c and 36) subject to the selected profile. A landing does not establish an outdoor route or current opening hours. Check both walking directions using `Explorer.previewWalkLeg` on high and low with the actual preview loaded. The public path bake alone misses the additional store and railway structures.

For 25, 26, 28, 32 and 33, follow the level strip south of the PARCO escalator at `n_c__n_e`. The illustrative B1 perimeter leaves the existing public stair clear at `n_e__ne_j`. It supplies no shop entrance. Check 26 against the top tread at 32.246 m TP, since the final two public bake samples double back below it. At the shared stair and at 26 and 27, check the merged shell as well as the standalone camera probe at each joint.

| Connection | What is available | Evidence needed to go further |
| --- | --- | --- |
| JR platforms 1–8 | Ticketed preview with four B1 gate approaches and transfers inside JR. The dedicated opening uses Central 2 | Surveyed platform approaches and paid-side alignment for real directions |
| Tobu, Seibu and Metro | Separate platform illustrations. Public guidance toward Tobu stops in Central Passage | Operator gate identity tied to the public floor, paid boundary, accessible link, rail floor and a continuous measured path |
| Department stores | Six directories and selected 3D rooms. Guidance ends at the named exit or gate | Identified entrance, opening state and floor connection. Keep guide order separate from shop coordinates |
| Missing store coverage | PARCO M2F, Esola 9F and Seibu annex remain directory entries | Mezzanine envelope, complete tenant row or wing-specific geometry respectively |

Run the fast Ikebukuro checks in the root workflow before treating an area as covered. The browser job additionally walks from Central 2 to Yamanote 6 and back, verifies boarding warnings and checks shopping at the Exit 4 stair foot. Verify the actual sightlines and movement on both viewport sizes, then compare timings on the same renderer. A diagram, isolated room or camera cut cannot count as a through walk. Record gaps explicitly and continue an independent area when evidence is missing.
