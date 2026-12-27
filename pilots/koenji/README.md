# 高円寺 · JB06 / JC07
2026-12-28 JST · #2527 / #2324. Link-only weekday free walk at `?station=koenji`. No operational trains, real guidance, step-free route or accessibility claim. Private builds exclude both trials even with the pilots directory mounted as an extra station root.

## Walk and replay
From the south square walk north along x 0 through the passage to the hotel and back. Facing west take the wide left gate at z 1.85 or the ordinary lane at −0.835. At x −8.5 turn toward the middle and climb west. On M2F turn left for 1/2 and climb west, right for 3/4 and climb east. Reverse to transfer or leave. The two lane centres further across the bank are −2.065 and 0.395.

In a development build import scene/route.ts and tools/qa/explorer-walk.mjs. Run replayWalk(window.__gteki, path, blocked) for each Object.values(paths) entry. Passage, route, rapidRoute, transfer, localDeck and rapidDeck each run both ways. The U-shaped deck paths use both sides to within 1 m of each end. Expect two arrivals and every probe stopped. These are game coordinates only. See [camera links and visual decisions](references.json) for port 5257. Unmatched poses are explicit.

Public [paid hall](https://www.eki-kanban.com/east/advertising/26703.html) and [gate approach](https://www.eki-kanban.com/east/advertising/54279.html) photos by ニューアド社, reviewed 2026-12-27 JST, image dates unknown, rights reserved. They inform the navy pillar jackets, poster cases and transverse floor bands. Placements and artwork are illustrative.

## Rebuild
Use the [2025 Suginami PLATEAU archive](https://www.geospatial.jp/ckan/dataset/plateau-13115-suginami-ku-2025) with the two pinned files under SOURCE_DIR/udx/bldg.

```sh
uv run stations/shared/plateau-city/build.py pilots/koenji/pipeline/city.json "$SOURCE_DIR"
pnpm exec tsx pilots/koenji/pipeline/data.ts
```

国土交通省 Project PLATEAU 東京都杉並区 3D都市モデル（加工）. Levelled LOD1 shells only, excluding the central 278 × 68 m rectangle. See data/city.json for counts and hashes. [東京都 2024 airborne laser data](https://www.geospatial.jp/ckan/dataset/tokyopc-23ku-2024), CC BY, 09LD0588 and 09LD0598. Ground median about 41.6 m and upper returns around 49.6 and 55 m inform the silhouette. No point clouds or photographs included. Game dimensions are inferred, with the shallow rail angle straightened, floors at 0/4/8 m, 204/240 m islands and 6 m door pitch. The hotel, shops, structure, stair directions and lighting are authored. Closed lift fronts are scenery.

## Asset reuse
scene/kit.ts lists both tiers. Stairs retain the landing kit ramps. The four-aisle gate is scaled across by 1.5 for body clearance. JR platform slit variant in stations/shared/plateau-city/slit-gate.ts adapts the platform-half L6000 cabinet at both tiers. The full-height L5600 and the stock red solid leaves obscure the gaps seen on both islands. Reuse the JR trackbed without its train, shared queue marks, ceiling, readers, commercial bays, wear pieces and crowd kit. No new binary model beyond the public city shell.
