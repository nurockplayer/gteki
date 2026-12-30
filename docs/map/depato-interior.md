---
area: depato-interior
owner: depato-interior-pilot
updated: 2026-12-30 JST
---
# Department-store interior preview

Ikebukuro sales floors (2026-12-23 JST). `gallery-stock.ts` supplies merchandise and fittings for selected display categories in the detached upper galleries of Seibu Main, PARCO, P’PARCO, Esola and LUMINE. The counter batch in `frontage-display.ts` skips separately stocked displays. On the lower floors of those five buildings, `lower-wares.ts` adds high-detail goods inside existing counter and back-wall volumes. Seibu B1 retains its own cases. Tobu’s full-detail counters use `tobu-display.ts` on B1/B2 and `tobu-wares.ts` on 2F–10F. Display choices illustrate a directory category. They do not verify a tenant location, stock or hours.


Annex floor simulation (2026-12-23 JST). The B1 walk at the bookshop and the Annex interior viewer both open `apps/web/src/ui/annexVisit.ts`. The dialog owns its renderer in `apps/web/src/explorer/annexView.ts`. The local section joins the B1 aisle to two retail floors using `stations/ikebukuro/scene/depato/seibuFlight.ts` and `stations/ikebukuro/scene/depato/seibuRetailWalk.ts`. The camera follows `apps/web/src/explorer/annexRide.ts`. The lift in `stations/ikebukuro/scene/depato/seibuCab.ts` switches rooms behind closed doors. See [source limits and walk checks](../qa/ikebukuro-delivery.md).

Seibu B1 walk (2026-12-23 JST). Only the live pilot passes `seibuLink.ts` into the main hall. `seibuLinkPlan.ts` locates the aperture on its south wall. The door and fixed collision shell outlive the lazy `seibuPassage.ts` and `seibuArrival.ts` visuals. `centralWalk.ts` checks both directions with the explorer in an isolated synthetic model. The station graph, detached rooms and plate stay unchanged. See [walk checks](../qa/ikebukuro-delivery.md).

Seibu Annex and Book Wing (2026-12-23 JST). In the Ikebukuro next preview, `seibuAnnex.ts` takes only unique annex rows of the official guide. `seibuInterior.ts` lazily builds a detached room from `seibuBooks.ts`, `seibuLiving.ts`, `seibuGarage.ts` or `seibuCollege.ts`. Keep these outside the main building plates. The Book Wing is an archive on B1 and 1F only. The closure dates come from [Sanseido](https://ikebukuro.books-sanseido.co.jp/news/7510). Neither a camera nor an illustration establishes a door, address, opening hours, spatial connection or measured layout.

Counter close-ups (2026-12-23 JST). `tobu-jewels.ts` and `seibu-patisserie.ts` dress matching 1F and B1 cases respectively. `apps/web/src/explorer/storeInterior.ts` pairs each safe camera with its own directory row. On phones, `phone-case.ts` dresses just the selected case inside the separate viewer.

Upper-floor displays (2026-12-23 JST). `storeGalleryViews.ts` checks room for the viewer and rays to each facade before adding a Display choice in PARCO, P’PARCO, Esola and LUMINE. On a selected beauty bay, `gallery-beauty.ts` replaces the matching shelf stock and restores it on leaving the view. Esola 4F and LUMINE 6F optical shelves use `gallery-eyewear.ts`. PARCO main 8F uses the directory categories to choose sample dishes in `gallery-dining.ts`. Each floor shares a single mesh for its special stock. The detached viewer loads one extra batch on PARCO main 8F (`gallery-screen.ts`, behind the sample dishes) or LUMINE 10F (`gallery-reception.ts`, above service counters). P’PARCO loads `storeMusic.ts` only for the record and instrument cases on 6F and 7F. These fittings leave the collision and navigation models unchanged. All remain detached illustrations.

## Central 2 shopping directory · 2026-12-21 JST

The next preview adds 20 detached rooms, with 238 guide listings. `stations/ikebukuro/scene/depato/upper-gallery.ts` uses the complete main building rows for Seibu 2F–7F and the two PARCO guides for 2F–8F. Both the source URL and the wing label must distinguish Seibu’s annex. Its repeated levels stay in the directory. PARCO M2F lacks a measured mezzanine and Esola 9F has partial coverage. The guide snapshot is dated, and layouts, fixture choices and heights are estimates.

Keep all 3.8 m of each room inside its PLATEAU shell. PARCO main uses a 4.25 m storey estimate so the 7F ceiling clears the sloping cap and 8F stays in the taller part. The other halls retain 4.5 m. `stations/ikebukuro/scene/depato/upper-gallery-envelope.test.ts` clips the entire plate against the original mesh. `apps/web/src/explorer/storeAtlas.parco.test.ts` and `apps/web/src/explorer/storeAtlas.seibu.test.ts` check listings and sightlines. These rooms have no live graph entries or floor links.


`tools/depato/import-tenants.mjs` imports the tenant-directory TSVs. Relative slot-order TSVs are stored in `stations/ikebukuro/data/depato-slot-order/` and `stations/shinjuku/data/depato-slot-order/`. Updated 2026-12-12 JST.

Private store directory (2026-12-24 JST). `tools/depato/station-directory.mjs` turns tenant-directory TSVs into a standalone offline page and `directory.json`, in a new folder outside Git. The optional third argument adds offline station pages:

```sh
node tools/depato/station-directory.mjs /path/outside/repo/manifest.json /path/outside/repo/new-folder
node tools/depato/station-directory.mjs /path/outside/repo/manifest.json /path/outside/repo/new-folder /path/outside/repo/collection.json
```

```json
[
  { "station": "Example Station", "store": "Example Store", "buildingId": "bldg_EXAMPLE-1", "file": "main.tsv", "sourceTier": "S" },
  { "station": "Example Station", "store": "Example Store", "buildingId": "bldg_EXAMPLE-2", "file": "annex.tsv", "sourceTier": "S" },
  { "station": "Other Station", "store": "Other Store", "buildingId": null, "file": "other.tsv", "sourceTier": "P" }
]
```

`file` is relative to the manifest, `buildingId` is a recorded source building or null, and `sourceTier` is `S` or `P`. The page is in Traditional Chinese and searches station, store, Japanese and Latin names. HTTPS sources are links. HTTP sources keep their exact address in `directory.json` as unlinked, unverified history, and the page shows only the host with a warning. The tool fetches nothing. Records are `NOT_FOR_ROUTING` guide listings. They verify no shop, position, door, route or opening status, and a building ID names the shell, not a tenant location. The app does not load this output. Test: `tools/depato/station-directory.test.mjs`.

One TSV lists one building, because all of its rows go to the `buildingId` of its entry. Split a table that covers two buildings first. Two tables need it: in `stations/ikebukuro/data/depato-tenants/ikebukuro-parco.tsv`, rows whose guide address has `ft=type2` are P’PARCO, and in `stations/shinjuku/data/depato-tenants/takashimaya-shinjuku.tsv`, floors starting with `南館` are the south building. The run stops when either pair shares a building, or when one TSV is listed for two buildings. It notices no other mix and no wrong `buildingId`. Problems in a listing are reported as `file:line`. Any problem, also in the collection, stops the run before anything is written.

A record is one name on one floor of one building, as the guide writes it. Rows marked `[kind=brand]` are left out, so a brand sold at a counter has no record, and a count of records is no count of shops.

The collection copies finished pages into the new folder. Its paths are relative to the collection file and must stay inside its folder, also through links. `$GTEKI_GIS_STORE/out` already holds the `station-shells` outputs, so the file can go there:

```json
{
  "stations": [{ "station": "Example Station", "id": "example", "dir": "station-shells/example-AbC123" }],
  "train": "yamanote/index.html"
}
```

- `station` is a station of the manifest and `id` the `stationId` in `shells.json`. `dir` is a `station-shells` output whose `index.html` was made by `apps/web/tools/station-view-build.mjs`, see `tools/gis/README.md`. List each station once. The page must hold exactly the models that `shells.json` names. A page from before building links has to be built again.
- A listing links to a building only when the shells of its own station hold exactly its `buildingId`. The same ID under another station gives no link. The link opens the station page at `#building=<id>` and marks that building in red. It shows the outside of a whole building, never a shop, door or route. No link means no recorded ID, no page for the station or a building that was not put in its shells. It does not mean that the shop is missing.
- `train` is optional. `node apps/web/tools/yamanote-formation.mjs /path/outside/repo/yamanote` writes the page into a new folder, with `formation.glb` and `formation.json`. It is one reference train of the Yamanote Line, tied to no station, track, stopping position or service. `formation.json` keeps the published sizes apart from the assumptions and omissions.

The copied pages embed whole station models, so keep the new folder private.

`stations/ikebukuro/scene/depato/layout.ts` generates circulation, counter positions and a preview bundle from a store, renderer-space footprint, known elevations and entrances. It accepts any number of floors, uses 4.5 m spacing when elevations are absent, and connects successive floors by paired station-family escalators. Aisles, counter placements and entrance ties are authored preview geometry, not surveyed navigation.

`stations/ikebukuro/scene/depato/interior.ts` builds collision geometry and loads within 40 m of an entrance, unloads on departure and keeps both floor shells visible around the active floor and escalator landing. A floor may end short of the building (`floorFootprint`), and `lowerBank` in `layout.ts` then moves the flights below one floor to another place; without it nothing changes (2026-12-30 JST). The shared preview kit instances counter bodies and fronts, food and downlights. Tenant signs wrap at a fixed text size on 1024 px aisle-section atlas pages, with one merged mesh per page. The floor directory reports any gap between listings and available bays. The phone tier simplifies food and lights and omits showcase glass and shoppers. Shallow ceiling bays, a main-aisle cove, warm showcases and contrasting escalator finishes share baked materials without scene lights. Camera-only well covers keep the follow boom above the upper landing. It uses the shared landmark sign and door palette. Updated 2026-11-27 JST.

`stations/ikebukuro/scene/depato/pilot.ts` selects B2/B1/1F from `stations/ikebukuro/data/depato-floors.json`, supplies the south-wing context footprint in `stations/ikebukuro/data/depato-footprint.json`, opens the station/context shells, and attaches the kit through `stations/ikebukuro/gteki/scene.ts`. Only the next preview loads it. `stations/ikebukuro/data/depato-rollout.json` adds the source-backed Tobu and PARCO footprints, instance circulation and entrance directions; B2/B1/1F use the same kit. The Lumine preview uses an Exit 15 street path and a 1F door in the Metropolitan Plaza west facade to reach its B1/1F hall. The scene hook selects across both the Ikebukuro and Sunshine wrappers by avatar occupancy within the modeled floors, then by entrance distance. It releases the previous store before loading the winner. Esola uses the same kit on B1/1F, with a preview street strip that joins no station exit (the store is at Exit 5, which has no node; #2361, 2026-12-24 JST) and a west-facing 1F door based on the operator’s access diagram. The three Sunshine stores are skipped with entrance/coverage reasons in that file. The floor file is the authoritative version-1 contract from the parallel data run; the adapter selects the first occurrence of each modeled level because the annex repeats those levels. The sign-font subset includes the shared floor files.

The station module’s optional `previewBundle` export is applied in `apps/web/src/registry.ts` when `StationEntry.load(true)` is requested. The scene and the guided walks use that full preview (`guideBundle`); search and the planner use `apps/web/src/publicBundle.ts`, which keeps an added link only when its access evidence names a public source (2026-12-26 JST). The UI passes its existing next flag. Default loads use the original bundle and scene.

`stations/ikebukuro/scene/depato/frontage-display.ts` builds one instanced batch of dressed counters per floor for the shared interior and Tobu. Store colors and entrance treatments are keyed by store ID. `stations/ikebukuro/scene/depato/tenant-signs.ts` mounts the paged name panels on the corresponding fascias. Updated 2026-12-03 JST.

Tobu food counters (2026-12-22 JST). `stations/ikebukuro/scene/depato/tobu-display.ts` builds illustrative merchandise at existing B1 and B2 kiosks on high quality. The directory category selects the display. The aisle geometry, mobile counters and restrictions on B1 routing remain in force.

Tobu JR notch (2026-12-16 JST): `stations/ikebukuro/scene/depato/tobu-jr-reservation.ts` computes, from `stations/ikebukuro/data/rail/jr.json`, a walled notch in Tobu's 2F plate (`TOBU_JR_LEVEL`) for the JR `?next=1` deck, gate threshold, landing and top of the public stair. `pilot.ts` applies it to the 2F footprint only (`tobuFloorFootprint`) and `tobu-interior.ts` imports it for the matching well and walls. The plate is the PLATEAU building outline, not a surveyed sales floor. The notch has no door, every side except the crossed perimeter edge is a plate wall, and it is not a store passage. It does not add a tenant, route or public guarantee. Rail-side details are in [[ikebukuro-rail]].

Tobu (2026-11-28 JST) uses the existing 1F store doorway and a preview sidewalk from Exit 18. Its searchable B2–15F floor plates use two escalator banks with an 8F transfer beside the Sky Deck. The signed No. 1 lift connects 1F with 11F–15F. Circulation and floor outlines are authored preview geometry. The B1 station tie remains skipped.

Sunshine City (2026-11-26 JST) lives in `stations/ikebukuro/scene/sunshine.ts`. The next preview follows Exit 35 via Sunshine 60 Street to the three exterior doors. The street mesh and graph share the authored centreline, and the existing PLATEAU shaft supplies the Sunshine 60 skyline. The recorded public floors of ALPA, World Import Mart and Sunshine 60 have searchable concourses, directory signs and authored vertical connections. World Import Mart’s 10F and RF destinations share a rooftop plate. Signed lifts use the explorer interaction button or E to move between landings in free walk.

Fountain Plaza (2026-12-02 JST) lives in `stations/ikebukuro/scene/sunshine-fountain-plaza.ts`. The next preview routes through Alpa's west door and escalator to the B1 Ōdōri arcade, dry audience floor and indoor atrium.

Shinjuku's `stations/shinjuku/scene/depato.ts` uses the same kit and routes searches to PLATEAU-fitted 1F doors. NEWoMan uses Exit 3, Takashimaya uses Exit 4, and the other nine stores use Exit 1. The approaches and entrance sources are recorded in `stations/shinjuku/data/depato-rollout.json`. Shinjuku's surface layer opens the preview doors and clears guard rails along the routes. Updated 2026-11-25 JST.

Atlas view (2026-12-15 JST): `apps/web/src/explorer/storeAtlas.ts` reads these layouts on demand (floor plates, elevations, tenant lists, approach exits for Ikebukuro and Shinjuku) for the floor directory and cutaway. It adds no routes or tenants; confidence limits and the exit route contract are in [[web-explorer]] (Store atlas).

Store visit (2026-12-15 JST): the same layouts also feed the atlas doors and authored approaches (`apps/web/src/explorer/storeAccess.ts`, `apps/web/src/explorer/storeAccessView.ts`), the validated official-gate handoff (`apps/web/src/explorer/storeGates.ts`) and the eye-level room (`apps/web/src/explorer/storeInterior.ts`, `apps/web/src/explorer/storeInteriorViews.ts`, `apps/web/src/explorer/storeInteriorGoods.ts`), which builds `buildDepatoInterior` (`buildTobuInterior` for Tobu) in a private canvas. Doors, thresholds, floors and counters stay authored/approximate; no tenant is placed. See [[web-explorer]] (Store visit).

Upper gallery preview (2026-12-17 JST) · `stations/ikebukuro/scene/depato/upper-gallery.ts` builds separate illustrations of Esola 2F–8F and LUMINE Ikebukuro 2F–10F. Published guide rows supply names and categories. Bay placement and elevations are illustrative. Only the preview atlas can show these rooms, with no gate or exit actions. `apps/web/src/explorer/astraFootwear.ts` replaces matching shoe-display blocks with instanced footwear, including Keio 1F.
