---
area: web-grand
owner: unassigned
updated: 2026-12-26 JST
---
# Grand Shinjuku (`apps/web/grand.html`)

A separate page. The Explorer also uses the south hall and approach for one illustrative walk. Not for wayfinding.

- `plan.ts` is the layout: JR frame, tracks, flights, gates, exits, deck, store doors, named places. `nav.ts` walks it (floors, thin walls, A*). The guide and the train barriers use the same door positions. Neither imports three.js.
- `grand.html?at=south-hall` starts the illustrative B1 walk outside the gates. Two climbs with escalators, a short descent and the public side of the Odakyu gates lead into the west side of the 2F hall. `SOUTH_APPROACH` in `plan.ts` supplies the runs and elevations for both navigation and `station.ts`. The landmark sequence reverses the [JR East photo guide](https://media.jreast.co.jp/articles/5644). Dimensions, belt directions and the match to the Explorer gate are unverified. The B1-only option still links to this page.
- In the Shinjuku Explorer, choose the Oedo platform and JR South Gate, then the continuous 3D preview. `southWalk.ts` aligns the approach with the public walk returned by `stationCrossing`. The guide keeps every escalator segment. The Explorer handles the gate and the first six metres beyond it, then the same avatar can follow the guide or walk using Grand's floors and walls. The public graph ends at B1. The preview ends outside the JR gates and is unavailable with step-free or outside-only filtering.
- `kit.ts` holds instanced parts, procedural materials and the shared sign atlas. `stage.ts` holds the renderer, the light for each zone, and post.
- `station.ts` builds platforms, B1, gates and the south hall. `trains.ts` builds trains and runs the timetable. `people.ts` poses commuters on the GPU.
- `city.ts` draws the district using the same `cityBlocks()` as the walking map. `blocks.ts` deduplicates the store shells, surface and survey buildings, and the extra PLATEAU footprints in `east-district.json` and `marui-men.json`.
- `frontages.ts` adds the two modeled storefronts to the eleven rollout entrances. `store.ts` fits interiors to the same outlines. `themes.ts` gives each store its own palette. The [South Building guide](https://www.takashimaya.co.jp/shinjuku/timessquare/) places Nitori on 1F–5F. The [NEWoMan directory](https://www.newoman.jp/shinjuku/floorguide/?area=area02nman01&floor=101f) separates the shops, food hall and two station areas at 2F. Each has the same escalator destinations. The [Southern Theatre](https://store.kinokuniya.co.jp/store/kinokuniya-southern-theatre-takashimaya/) is on 7F above the South Building bookshop.
- The seven rooftop gardens reuse the street meshes at the orientation of the store. Named garden facilities have their own approach points in the floor directory.
- `ride.ts` runs the in-train scene. `links.ts` connects the Chūō ride to `index.html?station=tokyo&via=grand` and both Ikebukuro rides to `index.html?station=ikebukuro&via=grand`. Old `grand.html?tokyo=b1` links open the same Tokyo Explorer. See [[station-tokyo-shibuya]].
- In the Explorer, `apps/web/src/ui/app.ts` uses `apps/web/src/ui/grandReturn.ts` to offer the return trip only at the matching Grand arrival. Chūō returns to Shinjuku track 12 and Yamanote to track 14.
- `main.ts` runs worlds, boarding, the guide, the panel and input. `window.grand` is the hook for checks.
- Tests: `plan.test.ts` (tracks, gates, store doors, boarding), `worlds.test.ts` (every store floor), `links.test.ts` (rides and station-specific returns).

The platform assignments follow the [JR East station guide](https://www.jreast.co.jp/estation/stations/866.html). The station is an interpretation. The canopies give the axes and spacing of tracks 7–16. The exits, gates, platforms, shop positions inside each floor and scenery along the railway are illustrative. The source matches and doors of Marui Men and Times Square South are also illustrative.

The additional street geometry comes from the 2025 Shinjuku LOD1 building and road files in `stations/shinjuku/sources/surface-manifest.json` for tiles 53394526 and 53394536. Use `parseBuildings` and `parseRoads` from `stations/shinjuku/tools/import-surface.ts` on the hash-checked files. Keep features with bounding-box centres 180–755 m east and −185–740 m north of the station origin. Drop IDs already present in the surface, survey city and department stores. Keep the ID, rings and building height, sorted by ID. The Marui Men footprint is stored separately with its ring reversed so its chosen frontage points inwards. Road markings and paving between surveyed roads are drawn for the scene.
