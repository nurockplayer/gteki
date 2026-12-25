---
area: web-grand
owner: unassigned
updated: 2026-12-25 JST
---
# Grand Shinjuku (`apps/web/grand.html`)

A separate page. It shares station data and commuter GLBs with the Explorer, and no scene code. Not for wayfinding.

- `plan.ts` is the layout: JR frame, tracks, flights, gates, exits, deck, store doors, named places. `nav.ts` walks it (floors, thin walls, A*). Neither imports three.js.
- `kit.ts` holds instanced parts, procedural materials and the shared sign atlas. `stage.ts` holds the renderer, the light for each zone, and post.
- `station.ts` builds platforms, B1, gates and the south hall. `trains.ts` builds trains and runs the timetable. `people.ts` poses commuters on the GPU.
- `city.ts` builds the district from `department-stores.json`, `surface.json` and `survey-city.json`; `blocks.ts` merges their outlines.
- `store.ts` generates every floor in `depato-floors.json` inside the outline in `depato-rollout.json`. `themes.ts` has each store's colours.
- `ride.ts` is the in-train scene. The Ikebukuro ride ends at `index.html?station=ikebukuro&via=grand`, which offers a link back.
- `tokyo.ts` joins an illustrative Chūō platform, concourse, dome and front to `apps/web/public/grand/tokyo-b1.glb`, the PLATEAU basement.
- `main.ts` runs worlds, boarding, the guide, the panel and input. `window.grand` is the hook for checks.
- Tests: `plan.test.ts` (tracks, gates, store doors, boarding), `worlds.test.ts` (every store floor, Tokyo, basement).

From data: building outlines and heights, roads, store street doors, tenants per floor, the axes and spacing of tracks 7–16. Everything else is drawn.
