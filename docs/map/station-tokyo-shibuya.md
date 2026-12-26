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
