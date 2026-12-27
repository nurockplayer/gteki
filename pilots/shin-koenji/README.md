# 新高円寺駅 · M03 · opt-in Explorer pilot

2026-12-27 JST · #2527 / #2324. This is an illustrative free walk. It provides no verified navigation, train service, lift ride or accessibility guarantee. The default station roster excludes pilots.

From the workspace root after pnpm install --frozen-lockfile, extract the two files pinned in pipeline/city.json under a local source directory, preserving udx/bldg. Use the [Suginami 2025 V5 CityGML archive](https://www.geospatial.jp/ckan/dataset/plateau-13115-suginami-ku-2025). Keep generated files local.

```sh
uv run stations/shared/plateau-city/build.py pilots/shin-koenji/pipeline/city.json "$SOURCE_DIR"
pnpm exec tsx pilots/shin-koenji/pipeline/data.ts
GTEKI_STATION_ROOTS="$PWD/pilots" pnpm --dir apps/web exec vite --host 127.0.0.1 --port 5257 --strictPort
```

Open [the walk](http://127.0.0.1:5257/?station=shin-koenji). Walk straight down from exit 1, through the wide gate aisle to platform 1. Turn right, then back toward the gate. Follow the platform 2 signs around the stair enclosure, descend and cross below the tracks. Ascend, turn right toward platform 2 and take exit 2. Reverse the trip. Use WASD, drag to steer and Shift to run.

- The [operator](https://www.tokyometro.jp/station/shin-koenji/index.html) and [walking reference](https://walkingnavi.com/station/text_map.php?area=1&lang=ja&rno=370) inform names and topology only. All local dimensions, scene placements, shops and heights are illustrative. No OSM geometry or map artwork is included.
- 国土交通省 Project PLATEAU 東京都杉並区 3D都市モデル（加工）. Station centre from the related station GeoJSON. LOD1 solids are levelled individually to zero, with the central 64 × 104 m rectangle excluded for the authored scene. The generator writes counts and a digest in data/city.json. No surveyed underground mesh.
- 東京都 [2024 airborne LiDAR](https://www.geospatial.jp/ckan/dataset/tokyopc-23ku-2024), CC BY, tile 09LD1518. In a 44 m wide strip about the station centre, 4 m bands around 32–36 m north and south show return P90 minus Class 2 median of roughly 12 and 33 m. These informed the contrasting street silhouettes only. No individual building, ground elevation or entrance location inferred.
- The desktop and mobile library IDs and transforms live in scene/kit.ts. Stations can share stations/shared/catalog-placement.ts, the exterior-only builder and the indexed sign faces. In a dev tab import scene/route.ts and tools/qa/explorer-walk.mjs via the Vite /@fs/ absolute paths. Call replayWalk(window.__gteki, route, blocked) in walk mode. Expect two uninterrupted arrivals, four stopped probes and ok=true. The fixed-step replay measures physical clearance only. Record natural frame times separately.

## Visual evidence
Use the [shared reference workflow](../../docs/visual/station-references.md) and [M03 view library](references.json). The ten first-person links use the local preview above. The archive contains no third-party media. The two gate banks and platform doors are shared game components. Half-height barriers and a separate non-operating lift gate are illustrative. See the remaining differences beside each camera.
