# Yoyogi · JY18 · west exit

Illustrative Explorer walk for #2682. At 7bd8375a2 the ordinary Shinjuku picker lists 代々木 only as a via on the Shibuya ride (checked the supplied shinjuku-choices.png). Ride selection and boarding UI belong to the integration work.

## Reference and asset decision · 2026-12-29 JST, before modeling

- [JR East](https://www.jreast.co.jp/estation/stations/1654.html) identifies a 1F–2F plan. The [PNG](https://www.jreast.co.jp/estation/stations/img/floormap/1654_1f-2f.png) returned HTTP 403 on direct access. Used the [Ecomo diagram](https://www.ecomo-rakuraku.jp/ja/station_map/YOYOGI/) dated October 2016 for relative layout. Tracks 1 and 2 face each other, 2 shares an island with 3. Separate stairs near the southern end lead down to a transverse passage. The east gate is distinct.
- [Ekimeguri](https://www.ekimeguri.com/lines/jr-e/yamanote/18.html) descriptions and photos 1 and 15 show a small southwest street entrance with tall pale fins and offset lettering, old rail arches above the tracks, light half-height screens and yellow edge paving. [Tensho](https://www.tensho-office.com/blog/yoyogi14/) first photo shows metal fare machines, green surround and parallel lights opening onto the street. [I-tenpo](https://www.i-tenpo.com/news/town/10378) describes the scramble intersection. [Video](https://www.youtube.com/watch?v=Y9hwbjvOYzo) unavailable to the web reader.
- Reference only. No images, logos, traced plans, commercial names or verified directions imported. Dimensions, origin, train length, doors, stair runs, street geometry and surroundings are illustrative. East and north exits, other platforms beyond the island, subway and step-free connections are outside this walk. No operating or accessibility claims.
- Reuse the Koenji library placements as a sizing reference for the 4 m landing stairs, four-lane gate with reader caps, tactile platform edge, half gates and street furniture on both tiers. Use the shared Yamanote trackbed and parkedTrain with 4.8 m door pitch. The rally buildPlatform includes hub-specific signs and an uncut deck. Use the catalog parts around real stair voids instead, with slitCabinets for open doors. The catalog street canopies lack the deep fin screen, offset name and open soffit. Compose this frontage and the arched roof locally with shared Blocks, Signs and platformBay.

## Platform cycle references and reuse · 2026-12-29 JST

Rechecked the [JR East plan page](https://www.jreast.co.jp/estation/stations/1654.html) (no readable detail in the direct PNG) and [Ecomo plan](https://www.ecomo-rakuraku.jp/static/stationmap/pdf/23043.pdf). Track 1 serves Shinjuku and Ikebukuro, track 2 Harajuku and Shibuya. Ekimeguri's [south](https://www.ekimeguri.com/lines/jr-e/yamanote/18/15.jpg) and [north](https://www.ekimeguri.com/lines/jr-e/yamanote/18/16.jpg) views show the facing light cabinets, low glazed gates with green bands, tactile edges and steel arches over the tracks. The linked video remained inaccessible. The ordinary Shinjuku chooser shows only a via, with no view of this landing.

Keep the existing three-car Yamanote formation, locked far doors, signs, queue marks and L6000 cabinets. Move the formation's own near leaves and the glazed JR slit leaves together. The rally deck's fixed screens do not match these cabinets. No new asset or image import. Door locations, pitch, train length, approach distances and timing are illustrative, with no surveyed stop marks or real timetable.

## Explorer handoff

Generate from the repository root with `pnpm exec tsx stations/yoyogi/pipeline/data.ts`. The station key is `yoyogi`. The graph is geometry-only. No published route reaches any part of this walk.

Positions are ENU metres (east, north, up), headings clockwise from north. Renderer coordinates are (east, up, −north). The local −X axis faces southwest, +Z runs toward the southern stair ends. Door positions are on the platform, 1.1 m from the edge. The track collider stays closed throughout the cycle. Only an explicit ride action can transfer the player.

| Point | East | North | Up | Heading |
| --- | ---: | ---: | ---: | ---: |
| platform-2 arrival | −3.46 | 10.68 | 4 | 104° toward the yellow west exit sign, 45° straight inland |
| approach-2 | −1.41 | 12.73 | 4 | 135° down the stairs |
| west-gate paid side | −3.04 | −15.06 | 0 | 225° out |
| west threshold | −8.13 | −20.15 | 0 | 225° out |
| crossing turnaround | −13.08 | −25.10 | 0 | 45° in |
| approach-1 | −12.73 | 1.41 | 4 | 45° toward train |
| platform-1 boarding | −10.68 | 3.46 | 4 | 45° into open door |

1. From the track 2 train, move inland to the centre of the 2/3 island. Turn toward the yellow 西口 sign, descend both flights, then turn right onto the yellow strip. Pass the track 1 stairs and walk through the reader aisle on the strip. Continue out beneath the fins to the zebra crossing.
2. Turn around to see 代々木駅 西口. Follow the strip back through the gates, turn left at the **first** stair marked 1 新宿・池袋, and climb both flights. Continue about 5 m beyond the top tread, then turn right to the door mark. Wait for both sets of doors to open.

### Ride integration · 2026-12-29 JST

Use a type-only import of `YoyogiScene` from `gteki/scene.ts`. Call `scene.yoyogi.alight()` once when releasing the rider at platform 2, before revealing the landing. This starts a full open dwell at the latest scene time, even after loading updates. Track 1 keeps running independently.

`scene.yoyogi.boardingAt({ x: east, y: north, z: up })` takes the avatar's feet in station ENU. It returns `null` or `{ platform: 1 | 2, door: number, service: symbol }`. Re-query on deliberate activation and compare all three fields with the prompt, including the opaque service token by identity. Discard the prompt on scene change. Each stop has its own token.

Doors count 1–12 from the cab. Local centres at height 4 are X = −5.1, Z = −43.6 + 4.8 × (door − 1) on 1, and X = 5.1, Z = 9.2 − 4.8 × (door − 1) on 2. The listed poses are doors 8 and 5 respectively. Stand 0.23–1.5 m inland, within 0.65 m along the doorway centre and 0.1 m of deck height.

Each 60 s cycle starts with 30 s fully open, 1.5 s closing, 0.5 s shut, 12 s accelerating away, 2 s out of view, 12 s decelerating, 0.5 s shut and 1.5 s opening. At scene time zero track 2 is open and track 1 starts its approach. These clocks describe platform scenery only. The rider's choice aboard a through service belongs to the ride UI.

CPU geometry previews at eye height covered the island, descent, gates, frontage, crossing and track 1. They omit texture lettering, actual lighting and browser camera behaviour. The lead checks the integrated ride, signs, phone and desktop framing in Explorer.

## West hall · 2027-01-02 JST

The [Tensho west exit photo](https://www.tensho-office.com/wp/wp-content/uploads/2023/05/yoyogi_sta_ac1_1000.jpg) shows a green booth surround, metal gates with dark decks and long ceiling lights. Reference only. Keep the existing illustrative 4w1 centres, tactile route and collision. Use [shared equipment](../../docs/assets/reuse.md) on both tiers: two paper and three IC cabinets, two local inserts and one recharge insert on the 0.973 m counter, and the window scaled to 90% width inside the 1.94 m booth. The machine mix is illustrative. No new GLBs, fares or routing claims.

ChatGPT Image (image_gen) finish study only, not shipped. Prompt:
Create a compact 1024 by 680 material reference sheet based on this Yoyogi West Exit photo. Three closely framed realistic studies: stainless dark-deck fare reader seen obliquely, front view of a jade green staffed counter with intercom and lit desk, and three Japanese commuter ticket machines recessed into one continuous metal counter with small ledges and glass screens in the same environment. No annotations, no logos, no people. Reference for finish only.
