# Station asset inventory

[Reuse workflow](reuse.md) · [Main snapshot f8c67624](https://github.com/nurockplayer/gteki/tree/f8c676240efb34724efbeec3462aa8fb61d482dd) · 2026-12-26 JST

Start with the player-facing references below. The tables index existing sources for #2325. The Blender catalogs own variant definitions. Placement files own station coordinates. This inventory adds no duplicate binaries.

**Evidence.** Source and manifest review only. A reference describes a usable implementation or design technique. A catalog entry shows availability for generation. Neither guarantees that the asset ships, loads successfully or passes close-up review on a particular device. The Astra train is the owner-selected benchmark. Other entries need visual verification for their intended placement. This is a family index, excluding individual generated meshes, textures, tenant records and offline exports.

## Coverage by entry point

- **池袋** — JR, station kit, shops, department-store previews, landmarks and ambience. [Main scene](../../stations/ikebukuro/scene/scene.ts).
- **新宿** — E27, JR, vertical circulation, shops and shared crowd. [Scene](../../stations/shinjuku/gteki/scene.ts). [Kit role switch](../../stations/shinjuku/scene/kit/config.ts#L20) defaults to escalators only. Other roles can have independent detail, including the gate cabinet.
- **東京 / 渋谷** — shared city renderer, live islands, station-specific façades and plazas. [Shared station assembly](../../stations/shared/plateau-city/station.ts). Inspect adjacent tracks separately.
- **Rally network** — [service definitions](../../apps/web/src/yamanote/network.ts). Shared models are listed once. E01 新宿西口 · E02 東新宿 · E03 若松河田 · E04 牛込柳町 · E05 牛込神楽坂 · E06 飯田橋 · E27 新宿 · E28 都庁前 · E29 西新宿五丁目 · E30 中野坂上 · Y09 池袋 · Y10 東池袋 · Y11 護国寺 · Y12 江戸川橋 · Y13 飯田橋. 飯田橋 has two codes.
- **Independent previews** — [浅草](../../stations/asakusa/README.md) has a separate walk. [京成上野](../../stations/ueno/README.md) and [上野広小路 / 上野御徒町](../../stations/ueno-hirokoji/README.md) provide measured route references. Do not treat these plans as deployable station kits.

## Runtime sources by family

| Family | Search terms | Source or integration | Reuse boundary |
| --- | --- | --- | --- |
| Fare control | 改札機 · JR array | [kit.ts](../../stations/ikebukuro/scene/kit.ts) · [scene.ts](../../stations/ikebukuro/scene/scene.ts#L1340) | 池袋 · representative two-aisle layout. Fit to local centerlines. |
| Fare control | 改札機 · close cabinet | [gate-cabinet.ts](../../stations/shinjuku/scene/gate-cabinet.ts) · [build.ts](../../stations/shinjuku/scene/build.ts#L1413) | 新宿 · chamfered deck, recessed base, seams and inset readers. Adapt the cabinet when the full array does not fit. |
| Fare control | IC lanes and arrows | [destination.ts](../../apps/web/src/yamanote/destination.ts#L1121) · [remote.ts](../../apps/web/src/yamanote/remote.ts) | Away halls · retain lane direction and obstacle positions. |
| Rail | 山手線 · train and doors | [train.ts](../../stations/shared/yamanote/train.ts) · [platform.ts](../../stations/shared/yamanote/platform.ts) | Astra reference #2191. Keep moving doors, gate timing and service data together. |
| Rail | Platform integration | [jr.ts](../../stations/ikebukuro/scene/rail/jr.ts#L467) · [jr-yamanote.ts](../../stations/shinjuku/scene/rail/jr-yamanote.ts#L88) · [platforms.ts](../../stations/shared/plateau-city/platforms.ts) | 池袋 6, 新宿 14, 東京 and 渋谷 islands. Check entry mode and quality tier. |
| Rail | E233 · 埼京線, 中央線快速, 京浜東北線 | [bodies.ts](../../stations/shared/rolling-stock/bodies.ts) · [e233.provenance.json](../../apps/web/public/trains/e233.provenance.json) · [series.ts](../../stations/shared/rolling-stock/series.ts) · [doors.ts](../../stations/shared/rolling-stock/doors.ts) | Grand Shinjuku · outer shell per series, livery by material role. Keep the game's interior and door leaves; read door positions from the series table. #2611. |
| Rail | E235 · 山手線 (Grand Shinjuku) | [bodies.ts](../../stations/shared/rolling-stock/bodies.ts) · [e235.provenance.json](../../apps/web/public/trains/e235.provenance.json) · [series.ts](../../stations/shared/rolling-stock/series.ts) · [doors.ts](../../stations/shared/rolling-stock/doors.ts) | Grand Shinjuku 14 and 15 · same loader as the E233; the line colour is on the door leaves and the panel over each door. The shared Yamanote train above is separate. |
| Rail | 大江戸線 E27 | [train-geometry.ts](../../stations/shinjuku/scene/train-geometry.ts) · [build.ts](../../stations/shinjuku/scene/build.ts) | Openings, trim, sliding leaves and interior. Preserve fleet geometry. |
| Rail | 有楽町線 / 大江戸線 | [metro.ts](../../apps/web/src/yamanote/metro.ts#L111) · [network.ts](../../apps/web/src/yamanote/network.ts) | Rally carriage and service definitions. Compare to E27 before sharing parts. |
| Signs | 発車標 / 駅名標 / 売店 | [graphics.ts](../../stations/shared/yamanote/graphics.ts) | Nameplates, overheads, dot matrix, line guides, posters and kiosk. |
| Signs | Lightboxes and frames | [kit_signs.ts](../../stations/ikebukuro/scene/kit_signs.ts) · [exit-look.ts](../../stations/shinjuku/scene/exit-look.ts) | Fitted frames in 池袋 and B1 wayfinding in 新宿. Keep text and locale separate. |
| Architecture | Column cladding / barriers | [kit_columns.ts](../../stations/ikebukuro/scene/kit_columns.ts) · [kit.json](../../stations/ikebukuro/scene/kit/kit.json) | Round and square wraps, fence rail. Preserve circulation envelopes. |
| Vertical | Surveyed stairs and escalators | [surveyedStairs.ts](../../stations/ikebukuro/scene/surveyedStairs.ts) · [kit_catalog_loader.ts](../../stations/ikebukuro/scene/kit_catalog_loader.ts) | Use measured anchors and matching dressing. See tier coverage below. |
| Vertical | Stair profile and escalator finish | [stairProfile.ts](../../stations/shinjuku/scene/stairProfile.ts) · [exit-look.ts](../../stations/shinjuku/scene/exit-look.ts) | 新宿 · rise/run logic, exit and shaft finishes, platform bake. Rebuild lightmaps for new geometry. |
| Vertical | Lift cab and escalator gallery | [seibuCab.ts](../../stations/ikebukuro/scene/depato/seibuCab.ts) · [seibuFlight.ts](../../stations/ikebukuro/scene/depato/seibuFlight.ts) | 西武 · illustrative interiors. Physical service and buttons are unverified. |
| Vertical | Procedural connectors | [greyboxConnectors.ts](../../apps/web/src/explorer/greyboxConnectors.ts) · [interior.ts](../../stations/ikebukuro/scene/depato/interior.ts#L342) | Includes treads, nosings and glass. Inspect the actual result before judging by the filename. |
| Retail | Shop modules and shutters | [kit_shops.ts](../../stations/ikebukuro/scene/kit_shops.ts) · [shuttered-bay.ts](../../stations/shared/shuttered-bay.ts) · [scene.ts](../../stations/shinjuku/gteki/scene.ts#L29) | 池袋 and 新宿 · fitted openings, glazing, doors and shutters. Keep unknown tenants unnamed. |
| Retail | Counter strips and bays | [kit_shop_strip.ts](../../stations/ikebukuro/scene/kit_shop_strip.ts) · [parts.ts](../../stations/shared/plateau-city/parts.ts#L178) | 池袋 preview counters and 東京 / 渋谷 shallow displays. Match available depth. |
| Retail | Gallery fittings and showcases | [gallery-stock.ts](../../stations/ikebukuro/scene/depato/gallery-stock.ts) · [frontage-display.ts](../../stations/ikebukuro/scene/depato/frontage-display.ts) · [lower-wares.ts](../../stations/ikebukuro/scene/depato/lower-wares.ts) | 西武・PARCO・P’PARCO・Esola・LUMINE. Lower-floor stock is high tier only. |
| Retail | Food, sweets and eyewear | [gallery-dining.ts](../../stations/ikebukuro/scene/depato/gallery-dining.ts) · [seibu-patisserie.ts](../../stations/ikebukuro/scene/depato/seibu-patisserie.ts) · [gallery-eyewear.ts](../../stations/ikebukuro/scene/depato/gallery-eyewear.ts) | Reuse display components within compatible shops. |
| Retail | 東武 food and upper floors | [tobu-display.ts](../../stations/ikebukuro/scene/depato/tobu-display.ts) · [tobu-wares.ts](../../stations/ikebukuro/scene/depato/tobu-wares.ts) | B1/B2 kiosk merchandise and 2F–10F counter goods. |
| Retail | Floor plans and interiors | [depato.ts](../../stations/tokyo/scene/depato.ts) · [interior.ts](../../stations/ikebukuro/scene/depato/interior.ts) | Separate verified directory data from illustrative layouts. |
| Furniture | 自販機 / kiosk placements | [wall-props.ts](../../stations/ikebukuro/scene/wall-props.ts) · [wall-props.ts](../../stations/shinjuku/scene/wall-props.ts) | Shared wall-prop system. Depth differs by site. Keep interaction IDs. |
| Exterior | Landmarks and exits | [landmarks.ts](../../stations/ikebukuro/scene/landmarks.ts) · [exit-look.ts](../../stations/shinjuku/scene/exit-look.ts) | Preview landmarks and Exit 1 canopy. Transfer construction methods, keep local identity. |
| Exterior | 丸の内 / 八重洲 / ハチ公前 | [scene.ts](../../stations/tokyo/gteki/scene.ts) · [scene.ts](../../stations/shibuya/gteki/scene.ts) | Brick façade, domes, wave canopy, square and scramble crossing. Site-specific references. |
| Exterior | Blocks and streets | [city.ts](../../stations/shared/plateau-city/city.ts) · [chunks.ts](../../stations/shared/plateau-city/chunks.ts) · [arrivalSquare.ts](../../apps/web/src/yamanote/arrivalSquare.ts) | City chunks and rally plazas. Preserve source attribution. |
| Surface | Lighting, wear and reflections | [station-look-v2.ts](../../stations/shared/station-look-v2.ts) · [station-wear-kit.ts](../../stations/shared/station-wear-kit.ts) · [reflection-probes.ts](../../stations/shared/reflection-probes.ts) · [film-grade.ts](../../stations/shared/film-grade.ts) | Shared rendering components. Check scale and local light before comparing models. |
| Surface | Measured preview interior | [interior.js](../../stations/asakusa/interior.js) · [walk.js](../../stations/asakusa/walk.js) | 浅草 · level-aware contact masks, stone shading and fittings. Separate preview. |
| Life | Crowds and cat selection | [crowd.ts](../../stations/ikebukuro/scene/crowd.ts) · [cat-roster.ts](../../stations/shared/cat-roster.ts) | Crowd system and character lookup only. Character animation acceptance stays separate. |
| Audio | Acoustics and ambience | [acoustic-zones.ts](../../stations/shared/acoustic-zones.ts) · [station-sound.ts](../../stations/ikebukuro/scene/station-sound.ts) · [street-ambience.ts](../../stations/ikebukuro/scene/street-ambience.ts) | Zoning, station cues and street ambience. Check local triggers. |

## Shared Blender variants

[Kit catalog](../../tools/blender/catalog/kit_v0_1.json) · [Build and validation](../../tools/blender/README.md). Prefix each suffix with `gteki_`. All 91 IDs appear once across 12 categories.

| Family | IDs | Variant suffixes |
| --- | ---: | --- |
| Passages · 通路 | 10 | `passage_straight_w4_l6`, `passage_straight_w4_l2p4`, `passage_straight_w4_l6_tile`, `passage_straight_w8_l6`, `passage_straight_w8_l6_open`, `passage_end_w4`, `passage_corner_w4`, `passage_tee_w4`, `passage_end_w8`, `passage_cross_w4` |
| Fare control · 改札 / 券売機 | 6 | `gate_array_4w1`, `gate_array_6w1`, `gate_array_2`, `gate_array_3w1_oneway`, `gate_array_1w`, `ticket_kiosk` |
| Vertical circulation · 階段 / エスカレーター / EV | 12 | `stairs_straight_w2400_r3000`, `stairs_landing_w2400_r4000`, `escalator_s1000_r5000_up`, `escalator_s600_r3500_down`, `lift_portal_w1000`, `escalator_s1000_r5000_down`, `escalator_dress_s1000_r4000_glass`, `escalator_dress_s1000_r4000_comb_newel`, `escalator_dress_s1000_r4000_glass_treads`, `escalator_dress_s600_r3500_panel`, `stair_nosing_w2400_n18`, `stair_rails_w2400_n18_both` |
| Wayfinding · 案内 | 11 | `sign_hanging_navy_left`, `sign_hanging_exit_yellow_up`, `sign_hanging_black_right`, `sign_hanging_white_none`, `sign_frame_9slice_h480_d80`, `sign_wall_black`, `sign_wall_navy_long`, `sign_totem`, `sign_totem_dark`, `sign_blade_navy`, `sign_blade_yellow_up` |
| Furniture · ベンチ / 自販機 | 8 | `bench_4seat`, `bench_3seat_slat`, `bin_trio`, `poster_lightbox_01`, `poster_lightbox_04`, `poster_lightbox_08`, `vending_machine`, `vending_machine_sand` |
| Structure and finishes · 柱 / 巾木 | 9 | `column_round_d600`, `column_square_600`, `column_round_d600_h3200`, `column_square_800_accent`, `trim_chair_rail_3000_steel`, `trim_skirting_3000_steel`, `trim_skirting_3000_granite`, `column_sleeve_600x600_h2800`, `column_sleeve_900x600_h3200_accent` |
| Access and edges · 点字 / 柵 | 8 | `tactile_strip_dots_3m`, `tactile_strip_bars_3m`, `barrier_rail_3600_glass`, `barrier_rail_2400_solid`, `barrier_rail_2400_rails`, `railing_run_glass_h1100_l4000`, `railing_run_steel_h1100_l3000x2000`, `fare_fence_glass_h1150` |
| Lighting · 照明 | 3 | `luminaire_linear_1200`, `luminaire_panel_600`, `luminaire_downlight_d150` |
| Facilities · トイレ | 6 | `toilet_entrance_male`, `toilet_entrance_female`, `toilet_entrance_unisex`, `toilet_entrance_accessible`, `toilet_entrance_pair`, `toilet_entrance_male_maze` |
| Platform · ホーム | 4 | `platform_edge_l6000_dots`, `platform_edge_l3000_innerline`, `platform_edge_l6000_gap`, `platform_screen_door_l5600` |
| Retail · 店舗 | 5 | `shopfront_glazing_w2400`, `shopfront_door_w2000`, `shopfront_shutter_w2400_closed`, `shopfront_shutter_w2400_half`, `shopfront_fascia_w4800` |
| Street · 駅前 | 9 | `street_canopy_w3000_d3000_posts`, `street_canopy_w4500_d3000_cantilever_curved`, `street_bollard_fixed_d114_h900`, `street_bollard_removable_d114_h900`, `street_guard_rail_3000`, `street_guard_rail_l_3000x2000_stainless`, `street_lamp_h5000_arm900`, `street_planter_box_1200x600_h600`, `street_planter_round_d800_h500` |

[Finish catalog](../../tools/blender/catalog/finishes_v0_1.json) · 8 material samples. `gteki_finish_floor_terrazzo`, `gteki_finish_floor_granite_tile`, `gteki_finish_floor_tile600`, `gteki_finish_wall_enamel_panel`, `gteki_finish_wall_wainscot_blue`, `gteki_finish_wall_kick_plate`, `gteki_finish_ceiling_spandrel`, `gteki_finish_band_line_accent`.

## 池袋 placement coverage

The [local kit manifest](../../stations/ikebukuro/scene/kit/kit.json) references nine shared pieces. Do not count them as nine additional designs. The [vertical catalog](../../stations/ikebukuro/scene/kit_catalog.json) holds 127 local variants. [Placement data](../../stations/ikebukuro/scene/kit_placements.json) covers 69 of 71 stair flights and all five escalator lanes. Dimensions repeat across flights.

| Part | Unique IDs | Placement tier declarations |
| --- | ---: | --- |
| Escalator dressing | 5 | 5 on low and high |
| Stair nosing | 61 | 69 on low and high |
| Stair rails | 61 | 22 high only, 47 without an enabled tier |

Empty tiers describe this dressing layer only. Verify underlying geometry before filing a missing-handrail defect. Regenerate local variants using the target station’s anchors. Preserve the source credits.

## Review queue

See [cross-station audit #2524](https://github.com/nurockplayer/gteki/issues/2524), #2522 for gates and #2518 for rolling stock. Check close views in the default game, then compare the preview and low tier using the same camera. Keep distance-only LOD, load fallbacks and station-specific variants separate from redundant close-up implementations. Update the source links and placement evidence whenever a family changes.
