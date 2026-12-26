# Tokyo’s 23 wards · which station can help a lost visitor first?

**Start with an Asakusa preview.** A visitor looking for a 松屋浅草 B1 shop needs to recognise where to descend and where the evidence ends.
Asakusa has two specific geometric joins to test. Ueno-hirokoji has more detail but no identified chain of doors on the right side of the gate.
Keep Ikebukuro, Shinjuku, Tokyo and Shibuya unchanged. This recommendation for [#2302](https://github.com/nurockplayer/gteki/issues/2302), [#165](https://github.com/nurockplayer/gteki/issues/165) and [#10](https://github.com/nurockplayer/gteki/issues/10) grants no publication exception.

## What can support a preview today?

The lead checked the linked sources **2026-12-26 11:17–11:43 JST**. Other dates below describe the sources.
Evidence grades describe kind only — **S** measured LOD4, **A** indoor GIS, **B** primary facts, **C** survey. Access and rights are separate checks.
Rank uses available, usable evidence only. Cost estimates cover the work to verify a first preview. Confidence concerns that choice, never route safety.

| Rank / area | Street anchor | Concourse evidence | Gate evidence | Platform evidence | Gates / exits / stores | Cost · confidence |
|---|---|---|---|---|---|---|
| 1 Asakusa TS01 / G19 · S+B | Exit 7 vicinity | Ground hall, stairs, B1 passage | Metro direction only | G19 unknown | 1+ / 1+ / 3+ | Lower · high for bounded geometry |
| 2 Ueno-hirokoji G15 / Ueno-okachimachi E09 · S+B | A1 | 12 rooms, B1 link named | G15 direction only | Platform 1 reference only | 1+ / 1+ / 5+ | Medium · moderate until doors identified |
| 3 Ueno · S+B | 5a | Two tiles, room roles unknown | Two Metro directions | Unknown | 2+ / 1+ / 2+ | High · low until rooms assigned |
| 4 Kokuritsu-kyogijo E25 · B | A1–A5 | A on hold | Two Toei directions | Unknown | 2+ / 5+ / 0 listed | High · low for indoor preview |

Counts are minimum documented directions, exit identifiers and shop examples within the cited scopes. They count neither positioned objects nor station totals.
Street anchors are names only. No row establishes a street path, accessible journey, paid crossing or platform route. No grade C observations supplied.

## Measured evidence · DR-2302-Taito

MLIT [PLATEAU 13106 Taito FY2025 (JST)](https://www.geospatial.jp/ckan/dataset/plateau-13106-taito-ku-2025), open CityGML ZIP, JGD2011 + height (EPSG:6697).
To repeat the lead’s check, read the ZIP directory and selected members by anonymous byte ranges, decompress, verify CRC and hash the uncompressed GML.
Filter by object ID before counting rooms, FloorSurface objects and doors. Compare floor vertices in metres across candidate joins.
Source code 118 denotes LiDAR SLAM, not a public survey. Absolute Z is an elevation. Floor labels require separate evidence.

| Member | Selection and counts | Bytes | SHA-256 |
|---|---|---:|---|
| `udx/bldg/53394653_bldg_6697_op.gml` | `13106-bldg-28543` · 1 LOD4.1 room, 6 FloorSurface | 142672806 | `57e8a933ccf054d5e1eece56ebe23ff38392522d8f7037c467cd81d792f6f644` |
| `udx/ubld/53394653_ubld_6697_op.gml` | Only `13106-ubld-6` · 2 rooms, 48 FloorSurface | 11292588 | `f938dcc3c270677989b329e2bcd4863d37d0d0298d1389602e486766ebf63e72` |
| `udx/ubld/53394641_ubld_6697_op.gml` | `13106-ubld-14` · 12 rooms, 607 FloorSurface, 140 door elements | 25169855 | `bd9811fbb6fefea1b33c7e35ff9e998498d2c50f12b34113252b474ba1b736d6` |

[PLATEAU §3](https://www.mlit.go.jp/plateau/site-policy/) “コンテンツを利用する際は出典を記載してください”. CC BY 4.0 compatible.
Commercial use, modification and redistribution of the open model require source credit and disclosure of edits. Credit MLIT Project PLATEAU, Taito FY2025 (JST), link the dataset and describe any extraction or transformation. No implied endorsement or third-party content.

**Negative controls, same FY2025 (JST) release.** For Shinagawa, the checked 13103 Minato archive lacked a ubld member.
For Otemachi, 13101 Chiyoda had only the Tokyo B1 member 53394611. Neither finding rules out coverage elsewhere.

## 1 · Asakusa — DR-2302-TS01 / G19

[MLIT FY2025 (JST), p. 71](https://www.mlit.go.jp/toshi/daisei/content/001997812.pdf#page=71) and [Tobu TS01](https://www.tobu.co.jp/railway/guide/station/info/1102.html) identify the building as **Tobu Asakusa**. It does not model the Metro G19 platform.
The nearest hall and stair floor vertices are about 0.0005 m apart at source +4.047 m. Stair and passage share a vertex at +0.330 m.
This measures agreement in the files. It establishes neither survey accuracy nor walkability. Leave all other buildings separate.

**Preview hypothesis, unverified** — Exit 7 area → ground hall → stair → B1 passage → measured boundary → return.
On import, verify clear width, breaks, distance and the exact stopping point in both directions. Mark the limit visibly. No positioned gate, retail door, counter or paid passage.
[Metro Ginza progress](https://www.tokyometro.jp/safety/barrierfree/progress/ginza/index.html) names 松屋、隅田公園方面改札.
[Metro G19](https://www.tokyometro.jp/station/asakusa/index.html?stationYardmap=Transit) lists 松屋浅草 and access. [EKIMISE](https://ekimise.jp/) independently identifies Metro Exit 7.

| 松屋浅草 B1 fact from tenant | Rights evidence on linked page or terms |
|---|---|
| [北野エース](https://www.ace-group.co.jp/store/182_92.html) | “Copyright © ACE Group Co.,Ltd. All Rights Reserved.” |
| [キャピタルコーヒー](https://www.capital-coffee.co.jp/?page_id=606) | “Copyright © CAPITAL. All rights reserved.” |
| [崎陽軒](https://kiyoken.com/shop/matsuya_asakusa.html) | [Kiyoken terms](https://kiyoken.com/terms/) “私的利用など法律によって認められる範囲を超えて” |

The first two pages had no other use clause. EKIMISE showed “Copyright ©EKIMISE All rights reserved” with no other terms link located. OD-34 facts only for all four.
Exclude the Matsuya directory entirely under [its terms](https://www.matsuyaginza.com/jp/ginza/terms) “無断転用・無断転載をお断りしております”.

## 2 · Ueno-hirokoji — DR-2302-G15

Coincident vertex pairs connect the 12 rooms as a set. No measured sequence identifies A1 → gate → shop on the required side.
[Metro access](https://www.tokyometro.jp/station/ueno-hirokoji/accessibility/index.html) associates A1 with the platform 1 gate. [Metro p. 3](https://www.tokyometro.jp/news/images_h/metroNews240910_g31.pdf#page=3) names 松坂屋方面改札.
Keep Toei E09 separate from Metro G15. Do not transfer identifiers between operators.

Matsuzakaya Ueno describes [direct access](https://www.matsuzakaya.co.jp/ueno/access.html) and a [B1 station link](https://www.matsuzakaya.co.jp/ueno/floor/b1f.html).
Its [295 search results](https://brand.dmdepart.jp/search?shop_nm=90) span the entire store and cannot count distinct B1 doors.
[Five B1 examples](https://www.matsuzakaya.co.jp/ueno/topics/26107_20_ueno_kinrin_think.html) are 井泉本店, みはし, 天長商店, 浅草今半 and 湯島丸赤.
[みはし](https://www.mihashi.co.jp/shop/) distinguishes its B1 café from its 1F sales counter (copyright footer, facts only). Count it once.
Use only the store’s own facts under [Daimaru Matsuzakaya terms](https://dmdepart.jp/siteinfo/) “「私的使用」または「引用」など著作権法上認められた場合を除き”.
These are dated examples without live status. Hold the [PAOPAO announcement](https://paopao.mj-sangyo.co.jp/news/detail/1109) outside the count pending terms review.

## 3 · Ueno — DR-2302-Ueno

Taito `53394651_ubld` and `53394652_ubld` total 22 + 10 rooms across the tiles. No specific shop, paid area or platform coverage established.
MLIT [nwd_ueno_station](https://ckan.hokonavi.go.jp/dataset/nwd_ueno_station) (2019-03-29 JST) supplies area context only.
[Metro access](https://www.tokyometro.jp/station/ueno/accessibility/index.html) and Ginza progress above support JR上野駅方面, 上野公園方面 and 5a.
The two atré examples ([1939](https://www.atre.co.jp/ueno/shop/1939/), [1951](https://www.atre.co.jp/ueno/shop/1951/)) are facts only under [atré terms](https://www.atre.co.jp/company/site/) “私的利用など法律によって認められる範囲を超えて”. No JR East source.

## 4 · Kokuritsu-kyogijo — DR-2302-E25

[Toei station](https://www.kotsu.metro.tokyo.jp/subway/stations/kokuritsu-kyogijo.html) and [Oedo guide](https://www.kotsu.metro.tokyo.jp/subway/kanren/pdf/barrierfree_guide_oedo.pdf) support two gate directions and A1–A5.
Zero applies only to shops in the [Toei facility list](https://www.kotsu.metro.tokyo.jp/other/kanren/stores/kokuritsu-kyogijo.html). Nearby retail remains unknown.
Apply OD-01 A, [Toei terms](https://www.kotsu.metro.tokyo.jp/terms/) and the [DR-MR-08 precedent](../gaps/DR-merchant-sources.md) for plain facts only.

| MLIT Hokonavi package | Scope and availability |
|---|---|
| [station_oedo_kokuritsu-kyogijo](https://ckan.hokonavi.go.jp/dataset/station_oedo_kokuritsu-kyogijo) | Indoor map and walking network, JGD2011 GeoJSON and CSV links. Updated 2026-09-17 JST, publication limited to 2027-03-12 JST. |
| [nwd_national_stadium](https://ckan.hokonavi.go.jp/dataset/nwd_national_stadium) | 2021-05-26 JST, New National Stadium surroundings in Shinjuku, Tokyo. Separate from the station package and unrelated to Yokohama. |

Both list `pdl-jp-1.0` at package level. [PDL 1.0](https://www.digital.go.jp/resources/open_data/public_data_license_v1.0) “第三者の権利を侵害しないようにしてください”.
Source credit and change notices alone cannot clear individual resources. Hold geometry for modification, redistribution and commercial use. No gate or route from either package.
The E27 #16 exception stops at E27. See [DR-NS-09/10](../gaps/DR-new-3d-indoor-sources.md) for other station precedents.

## Use limits across the comparison

These DR labels are local citations under the [existing register](../source-register.md). Apply [OD-35](../use-tiers.md) public non-commercial tier S independently of evidence grade S.
[Tobu §8](https://www.tobu.co.jp/sitepolicy/) “営利を目的とした利用” restricts profit-making use. OD-35 permits facts only here, superseding OD-01 B (**recheck-at-C**).
[Metro terms](https://www.tokyometro.jp/terms/index.html) “著作権法上の「私的使用」や「引用」の範囲を超えて” apply across Metro entries ([DR-RT-27](../gaps/DR-retry-unread-sources.md)).
For all facts-only entries retain provider, URL and check date. Label names, floors and directions UNVERIFIED by operator. No licence inferred to modify, redistribute or commercially reuse site material.
Exclude hours, artwork, drawings, layouts, photos, logos, JR sources, restricted ODPT content, Hokonavi geometry, t-navi, third-party guides and off-site directions.
Never assign an entrance, accessibility or route from polygons, drawings, tenant facts or licence status alone.
