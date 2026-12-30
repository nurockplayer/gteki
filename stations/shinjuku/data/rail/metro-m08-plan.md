# Shinjuku M08 preview scene plan

2026-11-26 JST

Tracks 1 and 2 are opposite boarding edges of one B2F island. Both B1F gate groups reach both edges. The source supports the East paid stairs, lift and up-only escalator at the Ikebukuro end and the West paid stairs at the Ogikubo end. Street lifts and the B11 escalator are on the public side.

`metro-m08.json` uses one public and one paid endpoint per gate group. Its connectors express reachability to both boarding edges through the same equipment at each end. In the scene, use one shared B2 landing per end and walk links to each edge. Before adding positions, wire those landings and the up-only escalator direction into navigation. The representative model uses a single 120 m deck with two 4 m boarding sides. Use the existing B1 render height of −7.8 m as the preview datum and start the island at −12 m. These heights describe preview geometry. Choose the centerlines and gate coordinates against the station frame when the public seam is placed. Keep S03 search POI matches as candidates until field item 31 supplies a tie.

| Run | Platforms | Build | Time budget |
| --- | --- | --- | --- |
| SJ-M2 | Public approach only | Coordinate with `rail-scaffold-shinjuku` on the seam from the existing public concourse to the two B1 gates. Build the M08 public approaches and separate fare crossings in lane-owned files. Use original preview geometry with the west gate toward Ogikubo and the east gate toward Ikebukuro. | 40 min |
| SJ-M3 | 1, Ogikubo side | Build the shared B2 island, both stairs, the East lift and the up-only escalator. Add track 1, tactile, screen doors, collision and bilingual wayfinding using the E27 platform edge as the implementation reference. Walk from both gates to track 1 and back, including an East step-free route. | 50 min |
| SJ-M4 | 2, Ikebukuro side | Add track 2 and its boarding edge, barrier and signs on the same deck. Walk from both gates to both edges and back on desktop and phone. Check that unpaid routing rejects each boarding edge and that the escalator routes from B2 to B1 only. | 45 min |

Load M08 geometry on approach under `?next=1`. The integration lane owns the shared scene, graph and sign wiring. Keep the baseline routes and golden cameras identical and use the existing E27 route as the baseline comparator. Measure the phone frame at the gate-to-platform transition against ≤30 draws per visible floor and ≤60,000 added triangles per slice. Check the 1,500 ms phone load budget with M08 off the initial station path. Running trains come after this programme's walking acceptance.

## East gate hall, public side (#2527, round 1)

2026-12-29 JST. Built by `stations/shinjuku/scene/rail/metro-m08.ts`. Illustrative, outside navigation. No photo is committed.

| Reference | Author, date, licence | Seen | Used for |
| --- | --- | --- | --- |
| [東改札, front](https://commons.wikimedia.org/wiki/File:Tokyo-Metro_Shinjuku-STA_East-Gate.jpg) | MaedaAkihiko, 2022-10-26, CC BY-SA 4.0 | Viewed 2026-12-29 JST | Banks of 4 and 3 cabinets either side of the marked column, blue end panel with a screen, white header boards, brown slat ceiling with linear lights, speckled beige tiles, yellow exit signs (B9–B12 to the right), a round column and more gates behind on the right |
| [東改札, from the left](https://ekimeguri.com/lines/private-kanto/metro-marunouchi/8/27.jpg), on [日本駅巡り紀行](https://ekimeguri.com/lines/private-kanto/metro-marunouchi/8.html) | Site author. Visits 2021-12-26 and 2026-02-28, page updated 2026-09-06; the gate photo is from the earlier visit. No licence stated (all rights assumed) | Viewed 2026-12-29 JST | Blue panel at the west end of the line, column mark, header boards, yellow A8–A9 sign and a second gate line seen through the paid area, tactile line on the left |
| [東改札](https://wadattsu261.com/content/shinjuku-metromarunouchihome-info/), わだっつログ | Updated 2025-10-06. All rights reserved | GAP: the photo is an inline image and was not viewed | Text only: the gate is on B1 and serves A6–A9 and B9–B13 |
| [Exit A9 at the street](https://ekimeguri.com/lines/private-kanto/metro-marunouchi/8/21.jpg), same page | Visit 2026-02-28. No licence stated | Viewed 2026-12-29 JST | Not the gate. Confirms A9 is signed toward the JR east exit and Lumine Est |

Added 2026-12-29 16:20 JST, after the pre-review:

| Reference | Author, date, licence | Seen | Used for |
| --- | --- | --- | --- |
| [東改札, front](https://xn--cck0a4ah6349a9b5a.com/wp-content/uploads/2022/06/20220623_013129469_iOS-scaled.jpg), on [ＪＲから丸ノ内線へのアクセス](https://xn--cck0a4ah6349a9b5a.com/archives/22679) | Site author. File name dates the photo 2022-06-23; page posted 2022-06-09, updated 2026-05-17. No licence stated (© site, all rights assumed) | Viewed 2026-12-29 JST | Front view: 3 and 2 lanes either side of a round stone column with the mark on two faces, a second gate line straight behind across a shallow paid area, B13 and B9–B12 signs beyond it, staffed window on the right, tan slat ceiling |
| [東改札, from the side](https://tabidan.tokyo/wp/wp-content/uploads/2022/09/shinjuku-marunouchi8.jpg), on [東京一人旅男子](https://tabidan.tokyo/shinjuku-station-marunouchi-line/) | Site author. Published 2022-09-24, updated 2022-12-28; the screen in the photo shows a notice dated June 30th, 2022. All rights reserved | Viewed 2026-12-29 JST | Side view: blue end panel with a screen, header boards, column mark, cabinet row |
| [Hall outside, from the side](https://1rankup.jp/shinjuku/ml-ee.html) (third photo), 行き方.jp | Site author. No date on the page (© 2020). [Terms](https://1rankup.jp/about-photo.html): use allowed with a link to the page, no resale, no direct links to the image | Viewed 2026-12-29 JST | Long hall beside the line, lockers, blue panel, tactile line parallel to the gates |
| [Paid area, from inside](https://1rankup.jp/shinjuku/ml-ee.html) (second photo), 行き方.jp | As above | Viewed 2026-12-29 JST | The escalator arrives between two gate lines; passengers leave to either side |

GAP: no photo from 2026 was found. The newest dated views of the gate are from 2022 (front 2022-06-23 and 2022-10-26, side about 2022-06 to 2022-09). Whether the finish changed since is not known.

Facing, inferred from `evidence/underground.json`: floor `979911ab` (−7.55 m) has a slit along ENU x through the gate centre, between x 164.1 and 171.0, and the measured opening `bdry_7e5c8373` is 8.16 m wide there. The gate line is therefore taken to run east–west. The only level change next to it (`652f266a`, `0cd141c0`, down to −8.75 m at x 159.6–162.5, y 584.5–586.6) is north-west of the slit, toward the platform, so north is taken as the paid side and south as the public side. A second slit at y 589, 7.15 m north, and the 2022 photos (a second gate line straight behind, the escalator arriving between the two) place a rear bank on that slit, facing north.

Guessed: the public hall's 16 m by 14.4 m size and its closing walls (the surveyed floor south of the line is only about 4.8 m deep), the 2.35 m ceiling (set just above the header boards, by proportion), column positions, cabinet spacing, the lane count of the rear bank, the wall 2.45 m behind it, sign positions and the arrow directions for B13, A8 and A9.

## B2 island platform (#2527, H3)

2026-12-30 JST. Built by `stations/shinjuku/scene/areas/m08-platform.area.ts`. Illustrative, outside navigation, preview only. No photo is committed.

| Reference | Author, date, licence | Seen | Used for |
| --- | --- | --- | --- |
| [Platforms 1 and 2, toward Ogikubo](https://commons.wikimedia.org/wiki/File:Tokyo-Metro_Shinjuku-STA_Platform1-2_2022.jpg) | MaedaAkihiko, 2022-12-21, CC BY-SA 4.0 | Viewed 2026-12-30 06:22 JST | Two rows of white round columns, grey speckled tiles with loose dark ones, ribbed ceiling with a centre light row, navy hanging boards with the destinations, silver half-height doors, yellow strip, track 1 on the left |
| [Platform, toward Ikebukuro](https://commons.wikimedia.org/wiki/File:Shinjuku-Sta-Marunouchi-Line-Platform.JPG) | Nyao148, 2012-04-28, CC BY-SA 3.0 | Viewed 2026-12-30 06:22 JST | Benches along the middle, column rows, red band on the track wall, track 2 on the left |
| [Track 2 edge](https://ekimeguri.com/lines/private-kanto/metro-marunouchi/8/45.jpg) and [track 1 edge](https://ekimeguri.com/lines/private-kanto/metro-marunouchi/8/46.jpg), on [日本駅巡り紀行](https://ekimeguri.com/lines/private-kanto/metro-marunouchi/8.html) | Site author. Visits 2021-12-26 and 2026-02-28, page updated 2026-09-06; the platform photos are from the earlier visit. No licence stated (all rights assumed) | Viewed 2026-12-30 06:22 JST | Ochre wall panels with a dark red band, light over the edge, queue marks, dark trough over the track |
| [Ogikubo end](https://ekimeguri.com/lines/private-kanto/metro-marunouchi/8/47.jpg), same page | As above | Viewed 2026-12-30 06:22 JST | Stairs at the end of the deck in two flights, exit signs, dark tunnel beside them |
| [Station name on the track wall](https://ekimeguri.com/lines/private-kanto/metro-marunouchi/8/48.jpg), same page | As above | Viewed 2026-12-30 06:22 JST | Three-part name sign: last stop, M08 新宿, next stop |

GAP: no dated platform photo from 2026 was found, and the Ikebukuro end was not seen in any photo.

Placed on the line between the two recorded gate points, centred between them. The south edge is track 1. That is inferred from left-hand running and agrees with the photos.

Clearances, measured by `stations/shinjuku/test/m08-platform.test.ts` from everything drawn (126 m by 16.8 m, tunnels and stairwells included): Oedo station 344.9 m in plan; JR floors below street level 86.6 m in plan; East gate hall 4.1 m in plan, with the top of the drawing 0.10 m under its floor. Each gate point is 15.8 m beyond its end of the deck.

Guessed: the 10 m deck width, 2.9 m ceiling, column spacing, stair footprints, bench and sign positions, and the finish of the Ikebukuro end. The East lift and the up-only escalator are not drawn; H11 has to fit them in the closed East footprint or beside it. Both stairwells are closed at the foot until then.

## H11 · East stair and paid hall (#2527)

2026-12-30 JST. Illustrative preview only, outside real navigation. This supersedes the closed East footprint in H3. The West stair, both East escalators and the lift stay closed. Only the centre stairs are walkable.

The H3 player view from u=38 shows a bar across the whole flight. The [わだっつログ transfer sequence](https://wadattsu261.com/content/shinjuku-metromarunouchi-bustashinjuku-transfer-information/) (site author, files dated 2022-08, capture date unknown) shows stairs between two escalators, yellow directions on the left column, tactile paving on the right and, above, a lift ahead between banks with the JR side on the right. [行き方.jp](https://1rankup.jp/shinjuku/ml-ee.html) also describes this turn. Compared the supplied reference views locally for shape only. No reference image or logo ships. [Tokyo Metro station plan](https://www.tokyometro.jp/station/shinjuku/yardmap/index_print.html) loaded in the browser but direct image access returned 403. [Route video](https://www.youtube.com/watch?v=4caB588z3yE) starts at the gate, not at the platform. No distances or lane assignments were taken from it.

Reuse the island's Blocks and Signs batches with the existing stair finish and Grand flight's steel balustrade and dark belt profile, the station's gate-cabinet generator and the hall's panel and tile finishes. The stair width, central rail, landing, offset passage, lift position, gate spacing and directions are illustrative. Follow the yellow signs from platform 2, doubling back to u=48.5 from u=51. Turn right (+z) in the paid hall. The preview ends inside the public hall.

The B2 envelope remains 86.6 m from below-street JR floors in plan. The new landing and passage clear them by 92.8 m and the East hall envelope by 79.6 m (Grand floor outlines, `m08-platform.test.ts`). The earlier 4.1 m gap is between the B2 envelope and the hall only. A 4.45 m rise and a level link now bridge them. The platform area mounts the complete collision on approach. The hall drawing loads separately within 24 m of a gate.
