# 高円寺 · JB06 / JC07
2026-12-28 JST · #2527 / #2324. Link-only weekday free walk at `?station=koenji`. No operational trains, real guidance, step-free route or accessibility claim. Private builds exclude both trials even with the pilots directory mounted as an extra station root.

## Walk and replay
From the south square walk north along x 0 through the passage to the hotel and back. Facing west take the wide left gate at z 1.85 or the ordinary lane at −0.835. At x −8.5 turn toward the middle and climb west. On M2F turn left for 1/2 and climb west, right for 3/4 and climb east. Reverse to transfer or leave. The two lane centres further across the bank are −2.065 and 0.395.

In a development build import scene/route.ts and tools/qa/explorer-walk.mjs. Run replayWalk(window.__gteki, path, blocked) for each Object.values(paths) entry. Passage, route, rapidRoute, transfer, localDeck and rapidDeck each run both ways. The U-shaped deck paths use both sides to within 1 m of each end. Expect two arrivals and every probe stopped. These are game coordinates only. See [camera links and visual decisions](references.json) for port 5257. Unmatched poses are explicit.

Public [paid hall](https://www.eki-kanban.com/east/advertising/26703.html) and [gate approach](https://www.eki-kanban.com/east/advertising/54279.html) photos by ニューアド社, reviewed 2026-12-27 JST, image dates unknown, rights reserved. They inform the navy pillar jackets, poster cases and transverse floor bands. Placements and artwork are illustrative.

## South square to PAL · K1
Link-only free walk, reviewed 2026-12-29 JST. At player height the ordinary opening faces the south station sign. Turning west from the square previously led to furniture, a rail and the end of the floor at x −12. Replay `paths.southPal` in both directions with the same blocked probes. At y 0 the (x, z) waypoints are public passage (0, 1.85), right turn (0, 24.5), across the stripes to the welcome gate (−17.5, 24.5), left under the red arch at (−26, 24.5) and turnaround (−26, 32). The shop windows and gate posts are solid. This compressed bend and its shop order, crossing, heights and end of walk are illustrative. No verified route or shop access.

References checked 2026-12-29 JST. The station-facing view is [Kakidai, September 2018](https://commons.wikimedia.org/wiki/File:Koenji_station_southgate_2018.jpg) (CC BY-SA 4.0, view S). The remaining photos are rights reserved with capture years unknown. The [association's access page](https://www.koenji-pal.jp/access) supplies the right turn and [arcade photo and description](https://www.koenji-pal.jp/about) the white supports, exposed truss, granite and projecting lights. [ケムリバ photos 1–3](https://kemuriba.jp/access.html) show daylight from the passage, the recessed gate across the crossing with the viaduct on the right, then the red arch and left turn. [街てく。](https://machiteku.com/kobetsu/koenjipal/) (top4, top1/3, sub1–4/7) and [勝手に高円寺。](https://katteni-kouenji.com/pal-street/) (02/03) inform the pale vault, warm pink-brown paving, varied upper windows and clothing racks. The threshold has no calibrated west view. No photos, logos or tenant identities are used in game.

Reuse the square's street kit and the shared `shopfront` displays, `Blocks` and `Signs` on both tiers. The catalog's pitched and curved exit canopies cover 3 m of depth without an open space truss. The Yamanote indoor arcade ends at a mural. [The local variant](scene/south-pal.ts) adapts the shared parts for the paired round supports, curved lattice and turning skylight. Plain red PAL 商店街 lettering and generic trade panels only.

## PAL extension · K3

2026-12-29 JST. The side street runs 12 m further to the relocated bookshop; the walk turns back at (-26, 0, 43.5). On the east side, between two clothes shops, a stair door, a dark floor lightbox, a two-sided hanging sign and a shallow record case announce a record shop upstairs under a coined name. A plate over the door reads 「レコード 2F ↑」 and the hanging sign carries 「2F」. The stairs and the upper floor followed in K6 below. Still inside PAL; LOOK is not reached. Illustrative frontage, not the real shops or their position. [References and decisions](../../docs/assets/reuse.md#family-index).

## PAL entrance sign · K2

2026-12-30 JST. From the gate the side street opens about 9 m to the left, outside the phone's first view. A two-sided lightbox reading 「古着 ←」 hangs on the centre line at x −24.5, from the truss frame before the turn, with its underside at 3.07 m, above the ramen sign and below the truss. Its far face reads 「古着 →」. For the desktop a second vintage rack stands at the inner corner, flat against the 雑貨 front and inside the gate posts' line, with its own collider. The arrow is a street sign, allowed by the lead; no HUD or guidance.

References checked 2026-12-30 00:14 JST, rights reserved, capture dates unknown. [街てく。](https://machiteku.com/kobetsu/koenjipal/) top1 and [勝手に高円寺。](https://katteni-kouenji.com/pal-street/) 01/02 show box signs hung on two thin rods under the eaves on both sides, undersides at about 3 m and tops near 4 m, and plain bold arrows on floor plates such as 「2F」. Unknown: no photo shows a sign hung on the centre line or one that points into a side street, so the position and wording are illustrative. No photos, logos or tenant names are used in game.

Reuse only: the blade family's body, rods, cream face and red band from [south-pal.ts](scene/south-pal.ts), the red block of the record door plate with a drawn arrow, and a second instance of `gteki_vintage_rack` on both tiers. No new model.

## Walk-in vintage shop · K5

2026-12-30 JST. The west 「古着」 bay at z 31.9 is open. Under its unchanged upper storey and lit blade, an indigo front with a persimmon patch, 「古着 継ぎめ」, leads through a 1.45 m wide opening at x −29.1 into a room 6 m deep that widens behind the two neighbours. Replay `paths.palVintage`: in from (−26, 31.9), round the south end of the rack to (−34.7, 32.8), where the blue coat with the same patch faces the back room, then round the north end and out. The rack stands south of the door axis so the way out stays in view, and a second one stands on the street beside the door. Door frame, both racks, side shelves, curtain, workbench and back wall are solid. The coined name, goods, layout and depth are illustrative, not a real shop. [Code](scene/pal-vintage.ts).

Reference: the entrance depth, dense display and warm light of [STEP AHEAD](https://www.koenji-pal.jp/shop/037), rights reserved, used only for checking. Reuse: two more `gteki_vintage_rack` instances on both tiers and the folded and hat forms of [gallery stock](../../stations/ikebukuro/scene/depato/gallery-stock.ts), adapted with shared `Blocks`. No new model.

## Open crossing and café · K4

2026-12-30 JST. The bookshop moves from the old end wall to the last bay on the west side, and the roof now stops at z 45.5 with a red end frame, two portal posts and a south-facing name board. An illustrative, compressed open-air crossing follows: a dark granite band, 5 m of asphalt with side streets closed by planters at x −33.5 and −18.5, then grey-beige pavers with a brick centre course running south into LOOK street (K8 below). On the south-east corner an original café under a descriptive board, 「珈琲と焼菓子」, has a doorway on the street side at (−23.4, 56), a counter along the back, a table for two and a window bar facing the arcade mouth; the walk ends at the bar, (−21, 0, 52.4). [Code](scene/look-junction.ts). The stretch is illustrative and not to scale.

References: only the pages already listed in the K4 junction survey were used (arcade ends, daylight returns, first crossing). No new photographs were inspected in this run, so the crossing layout, the paving south of the roof, the corner windows and the café are authored, not observed. No photos, logos or tenant names are used in game.

Reuse: `bay`, the vault end frame and the name board from [south-pal.ts](scene/south-pal.ts), `gteki_street_planter_box_1200x600_h600` from the station kit, shared `Blocks` and `Signs`. Gap: the library has no café table, chair, stool, counter or espresso machine; they are drawn with `Blocks` for now and listed in the [family index](../../docs/assets/reuse.md#family-index) as pending a shared model. The city backdrop is only cleared to z 34; the street volumes were placed clear of the remaining PLATEAU shells.

## Record shop upstairs · K6

2026-12-30 JST. The false door and its eight false steps are gone. An open doorway at (−22.9, 38.75) leads up real stairs, 0 to 1.92 to 4 m, past a landing into a room of 5.2 × 5.5 m. Replay `paths.palRecords` and, back down to the street, `paths.recordReturn`: from (−26, 38.75) to the stair head at x −13, then round the middle bins by z 36.95, the window aisle at x −8.5 and z 40.7. A record half out of its sleeve faces the stairs; divider cards stand in every bin. Three 1F signs show the way down: over the stair head, beside it, and inside the street door, where it is in view when turning back at the middle bins. Lightbox, display case, stair sides, walls beside the stair head and both rows of bins are solid. The K3 sign, lightbox and case have not moved. Turning back in front of the middle bins puts them behind the follow camera, so their collider carries `gtekiCameraLevel`, like the railing at the end of LOOK street. The north and south walls carry it too, for the window aisle in both directions. The 「新着盤 / NEW IN」 label on the bins is its own mesh outside the `signs` group, so the near-camera cut for hanging signs leaves it whole. Layout, depth, sleeves and labels are illustrative, not a real shop. [Code](scene/pal-records.ts).

References: the waist-high timber bins, divider cards and square wall displays of [BE-IN RECORDS](https://www.koenji-pal.jp/shop/038) and [UNIVERSOUNDS](https://www.koenji-pal.jp/shop/058), rights reserved, used only for checking. Reuse: `gteki_stairs_landing_w2400_r4000` at 75 % width on both tiers with its own ramps and landing, shared `Blocks` and `Signs`. No new model.

## Izakaya on LOOK · K7

2026-12-30 JST. The flat front on the east side at z 67.1 is now an open counter pub under a coined name, 「月と魚」. A lantern and a short noren hang over a 1.6 m opening between two lattice windows. Replay `paths.lookPub` and, back out to the street, `paths.pubReturn`: from (−26, 67.1) through the door at x −23.5, along the counter at x −20.6 from z 68.6 to z 66.4, then to the free place between the seats at (−20.6, 67.1), in front of the handwritten menu. Windows, side walls, back wall, stools and counter are solid. The counter and side walls carry `gtekiCameraLevel` and the stool colliders stay under the camera boom, so the view stays level with the cat and the way out in frame while turning back at the menu. Name, dishes, prices and layout are illustrative, not a real shop. [Code](scene/look-izakaya.ts).

Reuse: shared `Blocks` and `Signs`. New model: `gteki_pub_noren`, the curtain and lantern, on both tiers. [Source](../../tools/blender/sculta/pub-noren/README.md).

## LOOK street south · K8

2026-12-30 JST. The planters and the false shop front that closed the street south of the café are gone. Replay `paths.lookStreet` and `paths.lookReturn`: from (−26, 60) past the izakaya at z 67.1 (K7 above), into the side lane at (−20, 85.3) and back, under the street arch at z 102.58 and on to (−26, 110.75). Guide signs at z 74.34 and z 100.1 read 丸ノ内線 新高円寺駅 2番出入口 southbound and JR 高円寺駅 northbound. The street ends at a railing at z 112 with a road beyond it. A notice on the middle rail reads この先は準備中です / Not open yet. Rail and notice are temporary and go together: the link to Shin-koenji is a later step, and both stations still load separately. The side lane ends at planters. Distances, shops, lane and corner are illustrative and compressed, not surveyed. [Code](scene/look-south.ts).

References checked 2026-12-30 JST, rights reserved unless stated, used only for checking. The [LOOK association's street photo](https://koenjilook.com/wp-content/uploads/2023/01/20201205street.jpg) shows the red-brown paving, narrow grey edges, dark posts with two offset square lamps and pink pennants. [街てく。](https://machiteku.com/kobetsu/koenjilook/) shows the small varied shops, awnings and low roofline. The [2009 Ome-kaido entrance photo](https://commons.wikimedia.org/wiki/File:Koenji_look_entrance_suginami_tokyo_2009.JPG) shows an open lattice arch, since repainted, so the arch here is an original light frame. No photos, logos or tenant names are used in game.

Reuse: `shopfront`, `tree`, `Blocks` and `Signs`, and the station kit's planter, guard rail and `gteki_street_lamp_h5000_arm900` on both tiers. The twin lanterns, pennants, arch and guide signs are drawn with `Blocks` and `Signs`. No new model.

## Rebuild
Use the [2025 Suginami PLATEAU archive](https://www.geospatial.jp/ckan/dataset/plateau-13115-suginami-ku-2025) with the two pinned files under SOURCE_DIR/udx/bldg.

```sh
uv run stations/shared/plateau-city/build.py pilots/koenji/pipeline/city.json "$SOURCE_DIR"
pnpm exec tsx pilots/koenji/pipeline/data.ts
```

国土交通省 Project PLATEAU 東京都杉並区 3D都市モデル（加工）. Levelled LOD1 shells only, excluding the central 278 × 68 m rectangle. See data/city.json for counts and hashes. [東京都 2024 airborne laser data](https://www.geospatial.jp/ckan/dataset/tokyopc-23ku-2024), CC BY, 09LD0588 and 09LD0598. Ground median about 41.6 m and upper returns around 49.6 and 55 m inform the silhouette. No point clouds or photographs included. Game dimensions are inferred, with the shallow rail angle straightened, floors at 0/4/8 m, 204/240 m islands and 6 m door pitch on the local island. The rapid platform doors take their positions from `rapidDoors` in [rapid-line.ts](scene/rapid-line.ts). The hotel, shops, structure, stair directions and lighting are authored. Closed lift fronts are scenery.

## Asset reuse
scene/kit.ts lists both tiers. Stairs retain the landing kit ramps. The four-aisle gate is scaled across by 1.5 for body clearance. JR platform slit variant in stations/shared/plateau-city/slit-gate.ts adapts the platform-half L6000 cabinet at both tiers on the local island. The rapid island uses the same leaves between short white cabinets, and the shared glass fare fence between doors and out to the platform ends. The full-height L5600 and the stock red solid leaves obscure the gaps seen on both islands. Reuse the JR trackbed without its train, shared queue marks, ceiling, readers, commercial bays, wear pieces and crowd kit. The east garment rack at the PAL turn is the [vintage rack](../../tools/blender/sculta/vintage-rack/README.md) from assets/library/vintage-rack, full on high and mobile on low. The west rack of boxes gave way to the open shop front of K5. No other new binary model beyond the public city shell.
