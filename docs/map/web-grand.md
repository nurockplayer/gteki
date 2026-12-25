---
area: web-grand
owner: unassigned
updated: 2026-12-26 JST
---
# Grand Shinjuku (`apps/web/grand.html`)

A separate page. It shares station data and commuter GLBs with the Explorer, and no scene code. Not for wayfinding.

- `plan.ts` is the layout: JR frame, tracks, flights, gates, exits, deck, store doors, named places. `nav.ts` walks it (floors, thin walls, A*). Neither imports three.js.
- `kit.ts` holds instanced parts, procedural materials and the shared sign atlas. `stage.ts` holds the renderer, the light for each zone, and post.
- `station.ts` builds platforms, B1, gates and the south hall. `trains.ts` builds trains and runs the timetable. `people.ts` poses commuters on the GPU.
- `city.ts` builds the district from `department-stores.json`, `surface.json` and `survey-city.json`; `blocks.ts` merges their outlines.
- `store.ts` generates every floor in `depato-floors.json` inside the outline in `depato-rollout.json`. `themes.ts` has each store's colours.
- `ride.ts` runs the in-train scene. `links.ts` connects the Chūō ride to `index.html?station=tokyo&via=grand` and both Ikebukuro rides to `index.html?station=ikebukuro&via=grand`. Old `grand.html?tokyo=b1` links open the same Tokyo Explorer. See [[station-tokyo-shibuya]].
- `apps/web/src/ui/app.ts` offers a return only at the matching Grand arrival. Chūō returns to Shinjuku track 12 and Yamanote to track 14.
- `main.ts` runs worlds, boarding, the guide, the panel and input. `window.grand` is the hook for checks.
- Tests: `plan.test.ts` (tracks, gates, store doors, boarding), `worlds.test.ts` (every store floor), `links.test.ts` (rides and station-specific returns).

From data: building outlines and heights, roads, store street doors, tenants per floor, the axes and spacing of tracks 7–16. Everything else is drawn.
