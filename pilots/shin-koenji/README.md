# 新高円寺駅 · M03 · link-only trial

2026-12-27 JST · #2527 / #2324. This is an illustrative free walk. It provides no verified navigation, train service, lift ride or accessibility guarantee. The public site opens it only from [its exact address](https://gteki.pages.dev/?station=shin-koenji), with a notice that stays on screen. No menu, search or other page lists or loads it. `apps/web/trials.ts` names this folder, and private builds leave it out.

The generated station files and building shells are committed, so an ordinary build or `pnpm dev` needs no preparation. To rebuild them, from the workspace root after pnpm install --frozen-lockfile, extract the two files pinned in pipeline/city.json under a local source directory, preserving udx/bldg. Use the [Suginami 2025 V5 CityGML archive](https://www.geospatial.jp/ckan/dataset/plateau-13115-suginami-ku-2025). Keep the source archive local and commit the regenerated files. The last line below lists the station in the local menu too.

```sh
uv run stations/shared/plateau-city/build.py pilots/shin-koenji/pipeline/city.json "$SOURCE_DIR"
pnpm exec tsx pilots/shin-koenji/pipeline/data.ts
GTEKI_STATION_ROOTS="$PWD/pilots" pnpm --dir apps/web exec vite --host 127.0.0.1 --port 5257 --strictPort
```

Open [the walk](http://127.0.0.1:5257/?station=shin-koenji). Walk straight down from exit 1, through the wide gate aisle to platform 1. Turn right, then back toward the gate. Follow the platform 2 signs around the stair enclosure, descend and cross below the tracks. Ascend, turn right toward platform 2 and take exit 2. Reverse the trip. The platforms carry on well past the stairs in both directions. Use WASD, drag to steer and Shift to run.

- The [operator](https://www.tokyometro.jp/station/shin-koenji/index.html) and [walking reference](https://walkingnavi.com/station/text_map.php?area=1&lang=ja&rno=370) inform names and topology only. All local dimensions, scene placements, shops and heights are illustrative. No OSM geometry or map artwork is included.
- 国土交通省 Project PLATEAU 東京都杉並区 3D都市モデル（加工）. Station centre from the related station GeoJSON. LOD1 solids are levelled individually to zero, with the central 64 × 104 m rectangle excluded for the authored scene. The generator writes counts and a digest in data/city.json. No surveyed underground mesh.
- 東京都 [2024 airborne LiDAR](https://www.geospatial.jp/ckan/dataset/tokyopc-23ku-2024), CC BY, tile 09LD1518. In a 44 m wide strip about the station centre, 4 m bands around 32–36 m north and south show return P90 minus Class 2 median of roughly 12 and 33 m. These informed the contrasting street silhouettes only. No individual building, ground elevation or entrance location inferred.
- The desktop and mobile library IDs and transforms live in scene/kit.ts. Stations can share stations/shared/catalog-placement.ts, the exterior-only builder and the indexed sign faces. In a dev tab import scene/route.ts and tools/qa/explorer-walk.mjs via the Vite /@fs/ absolute paths. Call replayWalk(window.__gteki, route, blocked) in walk mode. Expect two uninterrupted arrivals, four stopped probes and ok=true. The fixed-step replay measures physical clearance only. Record natural frame times separately.

## Track and trains
Shared game values, agreed in [#2527](https://github.com/nurockplayer/gteki/issues/2527#issuecomment-8115425917) and kept in scene/train.ts. They are design assumptions, not measurements: a 120 m deck at y -4, rail top at -5.065, track centre 1.5 m from the platform edge, and 18 door openings a side at ±3, ±9 … ±51 m. The support pitch (5 m), tunnel bend, line map spacing, staff windows and notices are invented for play. The underpass ceiling is at -5.55, which leaves 2.45 m.

No train is shown. Every 60 s, on alternating sides, an unseen one goes by beyond the bend of the arrival tunnel: a light moves over the tunnel lining and a synthesized rumble comes from the same direction. There is no chime, brake or door sound, and the platform gates stay shut and solid.

To put the 2000 series on the platform, once its model is delivered:
1. Load it in scene/kit.ts, one copy per side. Its origin goes at x 0, y TRACK.railTop, z TRACK.z, and platform 2 uses the same frame turned half round. Trains run from local +x to -x.
2. Replace passAt with the train position on the same 120 s cycle. The train sound tool brakes at 8 s, opens doors at 16 s, closes them at 35 s and leaves from 40 to 54 s. The nose should stop by 14 s. Pass heardAt the real cycle time and chimeAt will then play the approach motif.
3. Split the red leaves from the cabinets in gteki_platform_half_gate_l6000. They are one mesh today on both tiers, so they cannot slide. The generator's open_mm and Asset.pivot are the places to start.
4. Open the edge collider only at the 18 doors, and only while a train stands there. Boarding stays off until then.

## Visual evidence
Use the [shared reference workflow](../../docs/visual/station-references.md) and [M03 view library](references.json). The eleven first-person links use the local preview above. The archive contains no third-party media. The two gate banks and platform doors are shared game components. Half-height barriers and a separate non-operating lift gate are illustrative. See the remaining differences beside each camera.

### Shared finish recipe · 2026-12-27 JST

Use [platform-finish.ts](../../stations/shared/plateau-city/platform-finish.ts) with the PLATEAU city Blocks batch. Set the local X axis along the deck and centre each platformBay at the underside of its ceiling. M03 uses six 18 m bays with 6 m end sections. Turn the complete frame half a turn for the other side. Place paired queueMark decals off each existing door centre. Keep the track clearance, slab and walking surfaces in the station. All pitches and markings are illustrative.

These are finish overlays. The catalog half gates and coping remain in place. The tactile bars and dots are flat in the library, so kit.ts instances relief on their transforms. The gate_array_4w1 supplies the cabinet and open flaps. Centre gateReader on each cabinet base, keeping the widened aisle layout. The existing wear kit supplies grilles and conduit runs, and the crowd kit supplies shop staff. Panel artwork is original. No photo texture is distributed.

For each station visit load each catalog key once at the selected tier. Share its geometry and materials across the independent east, centre and west instance groups. Apply the same tint to all sections and dispose the root together. The focused shin-koenji-kit test checks resource identity and the number of supports on both tiers.

### Exit 1 and the two halls · 2027-01-02 JST

The [exit photograph](https://commons.wikimedia.org/wiki/File:Shin-koenji-station-Exit1.jpg) shows a photo booth and drinks beside the stairs. Keep the game's two illustrative street positions and both hall positions. Reuse the existing full and mobile drink-bank cabinets and original artwork, with the old 1 × 1.83 × 0.772 m collision boxes and independent visibility groups. The placement and product selection do not describe current services.
