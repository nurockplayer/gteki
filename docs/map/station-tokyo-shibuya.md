---
area: stations/tokyo, stations/shibuya
owner: gteki-lead
updated: 2026-12-26 JST
---

# Tokyo and Shibuya stations

## What it does

Two stations built from PLATEAU 2025 buildings and underground passages, with halls, gates, platforms and shops drawn by GTEki. Only the building shells and the underground passages are data. Everything inside the stations is illustrative, and each `station.json` says so in its coverage. The walk graph's links are geometry only, so the planner never offers them as verified routes.

## Main files

| Path | Role |
| --- | --- |
| `stations/shared/plateau-city/build.py` | Reads CityGML tiles and the underground GLB named in a station's city config (`stations/tokyo/pipeline/city.json`, `stations/shibuya/pipeline/city.json`); writes the GLBs and ground picture to `stations/tokyo/gteki/assets/` or `stations/shibuya/gteki/assets/`, and `stations/tokyo/data/city.json` or `stations/shibuya/data/city.json` (store outlines, doors, trees, wall runs). Raw inputs are not committed |
| `stations/shared/plateau-city/contract.ts` | Shared writer for `station.json`, `graph.json`, `pois.json` |
| `stations/shared/plateau-city/{city,chunks,parts,platforms,plan,station}.ts` | Scene kit: façades, merged blocks, shopfronts, gates, stairs, islands, hall outlines; `startStation()` is the entry |
| `stations/shared/gate-cabinet.ts` | Shinjuku cabinet template. Tokyo and Shibuya instance its four parts in gateLine, with the original gateLayout and wall spans. |
| `stations/shared/plateau-city/cut.ts` | Takes a station's `cuts` out of the wall shell's triangles, so the walker passes where the shader shows an opening |
| `stations/{tokyo,shibuya}/pipeline/data.ts` | Station data generator: `pnpm exec tsx stations/<id>/pipeline/data.ts` |
| `stations/{tokyo,shibuya}/scene/layout.ts` | Station-local plan: halls, gates, platforms, axis |
| `stations/{tokyo,shibuya}/gteki/scene.ts` | `buildScene` and `openingPose` |
| `stations/tokyo/data/shops.tsv` | Public shop rows (name, floor, category). `data.ts` turns it into `stations/tokyo/data/directory.json` and `stations/tokyo/gteki/tenants.json` |
| `stations/tokyo/scene/depato.ts` | `tokyoAtlasLayouts`: atlas floors on each building's real outline. `tokyoLayouts`: illustrative interiors, turned to the building's long side and sized to the number of shops |

## Rights

Shop rows are facts only (OD-34). GRANSTA and Yaechika lists are private-only and must not appear in these folders; `stations/tokyo/test/station.test.ts` checks this. See [[data-rights]].

## Rides

`apps/web/src/ui/railRoutes.ts` (loaded on request, to keep the first page load within its 6 MB budget) holds one ride per pair of stations and the platform it arrives at. `ridePicker.ts` asks for the destination when a station has more than one ride. Shibuya's track numbers are not stated: no public source confirms them since the 2023 island change.

## Tests

`stations/tokyo/test/`, `stations/shibuya/test/`, `stations/shared/plateau-city/{plan,station}.test.ts` (`station.test.ts` walks both built scenes with the Explorer's body: stairs, street entrances, walls beside them), `apps/web/src/ui/{railTravel,ridePicker}.test.ts`, `tests/e2e/specs/14-rail-ride.spec.ts`.

## Tokyo E5

`stations/tokyo/gteki/scene.ts` awaits `stations/tokyo/scene/e5.ts` before the station finishes. The E5 group is in station coordinates, at x 34.75 and y 8.2. Its ten car centres run from z −97.5 (E514 car 10, facing north) to 127.5 (E523 car 1, facing south). Each car is a Three.js LOD. High switches at 22 and 48 metres with 10% hysteresis. Low starts at mid detail and switches at 48 metres. The car number follows the E5- prefix. Check the red tail lamps, Green car 9, the raised collector on 3 and the folded collector on 7.

The E5 game models were built from the E5-Blender master (E5.py and E5.glb, based on Claude-E5-v3.3mf). Its build.mjs uses meshoptimizer and embeds nearest-filter material palettes. The three unchanged outputs live in `stations/tokyo/gteki/assets/E5-near.glb`, `stations/tokyo/gteki/assets/E5-mid.glb` and `stations/tokyo/gteki/assets/E5-far.glb`. `stations/tokyo/pipeline/data.ts` declares their paths and hashes for station packaging. [JR East E5](https://www.jreast.co.jp/train/shinkan/e5.html) is the formation reference. The 25 m spacing and coach variations are illustrative.

Retain the four ordered primitives and palette indices when replacing the master. The intermediate coaches extrude the rear ring and reuse its windows, vestibules, undercarriage and grilles. The reverse cab replaces the molded number, fleet inscription and active optics. Check the production GLBs in `stations/shared/plateau-city/station.test.ts` on both tiers after changes.

## Tokyo E7 and N700S

`stations/tokyo/scene/express.ts` assembles one [E7](https://www.jreast.co.jp/train/shinkan/e7.html) and three [N700S](https://jr-central.co.jp/news/release/_pdf/000030982.pdf) sets on the existing scenic tracks. E7 has twelve cars with Green car 11 and collectors on 3 and 7. N700S has sixteen cars with Green cars 8–10 and collectors on 5 and 12. The three Tokaido decks span 420 m. The 25 m pitch, door layouts, indicator graphics and roof equipment are illustrative. These are static trains.

The original Blender models are exported to `stations/tokyo/gteki/kit/express/` as separate GLB parts libraries. Select named nodes, never the entire overlapping library. Keep vertex colours, separate headlamp and marker materials, and the blank navy plates for the runtime number atlas. The cab faces +Z before rotation. Only car 1 uses the red marker material. As for E5, low quality omits near assets but keeps every car. Run the shared station spec and inspect both ends and the coach joints in each tier after re-export.
