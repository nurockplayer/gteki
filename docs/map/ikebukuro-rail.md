---
area: ikebukuro-rail
owner: rail-scaffold-ikebukuro
updated: 2026-12-22 JST
---
# Ikebukuro rail preview

The five non-JR models share `apps/web/src/explorer/ikebukuroStock.ts`. Each room adds one static train on its own track, built only when the model opens and disposed on close. Car counts, positions, paint and fittings are illustrations. The train never supplies a destination, schedule, collision surface or boarding action. The sign list in `ikebukuroTrips.ts` takes Japanese names from public-side rail records and adds English translations for comparison. Its rows contain text only. Check the separate station connectors before offering a walk.

West Central Passage (2026-12-22 JST). The M25 West and TJ01 Central 2 cards in `apps/web/src/ui/centralTransfer.ts` resolve to one public B1 junction. See `stations/ikebukuro/docs/tobu-central-printed-tie.md` for the printed relationship. They confer no gate or platform access. The train room remains a separate model.

Central 2 (2026-12-21 JST). The preview offers a ticketed walk to eight JR faces only. It requires a single Central 2 fare crossing and the loaded geometry to support the full walk. The unpaid bake ends at the gates. The added JR leg uses the lane edges, swept against ground, walls and colliders every 25 cm or less. Both the JR geometry and in-scene distances are illustrative. The public routes and default station graph are unchanged.

`apps/web/src/ui/platformRoom.ts` loads an independent eye-level scene on request. `apps/web/src/explorer/ikebukuroMetro.ts` draws three island models with the six faces from the line data. `apps/web/src/explorer/ikebukuroTerminals.ts` builds separate Tobu and Seibu terminals. Keep the boarding restrictions on Tobu 5 and Seibu’s unnumbered limited express and the alighting-only signs on Seibu 1, 4 and 6. The Seibu 7 and limited express pairing is inferred. Local dimensions, sides, doors, pillars and finishes are illustrations.

The five models have separate wall and roof treatments (2026-12-22 JST). `apps/web/src/ui/platformPassengers.ts` keeps the travellers on the open decks, away from the tracks and restricted pens. It reuses the survey rig with the room’s own lights. Check the entire length of each deck with its movement function. Respect reduced motion and pause in the room. These scenes supply no station positions, routes, transfers or boarding permission.

`stations/ikebukuro/gteki/scene.ts` applies the rail bundle after the department-store pilot when the web registry loads `?next=1`. Each `stations/ikebukuro/data/rail/<lane>.json` with a matching `stations/ikebukuro/scene/rail/<lane>.ts` contributes floors, graph edges and paid platform POIs. Lane identifiers must be unique across the station. A public gate with a routable POI uses its first connector node. Unplaced endpoints and platforms stay out of routing. For positioned gates, set `level` or match a level's elevation. Use `waypoints` for intermediate nodes and `via` for bends between nodes, in station ENU.

Ikebukuro and Shinjuku share the lane schema, filename matching and chunk lifecycle in `packages/scene-api/src/rail-registry.ts`. The scene module's default builder receives the context, lane data and base scene. It returns a root, walkable meshes, optional colliders and camera blockers, and a disposer. In Ikebukuro the registry loads the chunk when the walker comes within 12 m of a lane node. The explorer generates the public seam to North Gate with the existing concourse and uses the lane's walkable meshes for the rest of the JR extension.

At JR load, `stations/ikebukuro/scene/rail/jr.ts` opens the B1 ceiling panels, wash and both sets of fixtures with the stairs. Trace the visible geometry as well as the collision layers. On unload, restore the ceiling above the concourse (2026-12-22 JST).

The JR lane is `stations/ikebukuro/data/rail/jr.json`. It joins eight numbered platform faces on four islands to Central 1, Central 2, South, North and Metropolitan. Central 1 and South share a paid hall with a lift to each island. The preview approaches use existing public graph anchors, with authored geometry between the anchors and the North and Metropolitan thresholds.

JR lane load triggers (2026-12-16 JST): `buildRailScene` in `stations/ikebukuro/scene/rail.ts` keeps the original 12 m node-anchor radius for every lane. For the JR lane only it adds a second trigger, `onWalk`, from `stations/ikebukuro/scene/rail/approach.ts`: `walkSegments` takes the geometry points of the lane's own `rail:jr:` walk edges and `walkProximity` loads the chunk when the walker is within `WALK_TRIGGER_M` (2 m) of one of those segments. This only decides when the chunk loads. It adds no node, edge or route, and segments with a missing or non-finite coordinate or zero length are skipped.

JR Metropolitan deck (2026-12-16 JST): `stations/ikebukuro/scene/rail/metropolitan-deck.ts` is an authored, generic finish for the existing paid 2F deck from the Metropolitan gate to the four island stair heads. `stations/ikebukuro/scene/rail/jr.ts` builds it from the lane's own walk and stair edges, with guard shells, colliders and a corner fill inside the existing tread width. `stations/ikebukuro/scene/depato/tobu-jr-reservation.ts` lets Tobu's authored 2F plate give up a walled notch where that deck and the top of the public stair cross it. Boundary: these deck and stair openings belong only to the `?next=1` authored JR route. They are not a store passage (the notch has no door, and no source places a retail-to-JR connection), and they do not guarantee that a public passage exists. The geometry is unsurveyed, not a new station or passenger area, and not approved. Real graph, heights and routing are unchanged.

Each lane supplies a `publication` record with the usual station data-file fields except `path`, which the web build derives from the lane's location. The build checks the lane record under the same rights rules as any other station data file.
