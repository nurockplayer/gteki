# Japanese station models

Search [catalog.json](catalog.json) by Japanese, Chinese or English name. The 17 records describe **source packages**, not the cost of a placed instance. Source metadata reflects the downloadable GLB. For example, drawing both sides of the escalator glass submitted 34,320 triangles in the preview for 33,128 source triangles. Only [silver-green.glb](silver-green.glb) is an integrated game variant here. Other entries are candidates. Compare the [existing station inventory](../../../docs/assets/station-inventory.md) before importing.

## Fetch a source

From the repository root, choose one ID. Python 3 fetches its current download URL from the [official API](https://3d.freegameui.net/ai), then checks CC0, size and SHA-256 against the catalog before writing a new local file. The game never fetches from the provider.

```sh
python3 assets/library/jp-station/fetch.py town-station-ticket-gate-kit
python3 tools/blender/import_station_gate.py .qa/jp-station/town-station-ticket-gate-kit.glb
```

The second command rebuilds the game variant using Pillow and the stock GTEki floor plate. Use a clean destination or pass a different directory to the first command with `--out`. The importer is specific to the pinned gate. Keep source kits outside the game bundle.

## Central 2 variant

[Free Game 3D Assets gate kit](https://3d.freegameui.net/models/town-station-ticket-gate-kit) supplies a centre case, two end cases, IC pads, arrows and ticket hardware. The import drops the fence, repeated cases and extended flaps. It fits those three cabinets to the standard two-aisle frame, adds the existing GTEki plate and uses a shared atlas for the control faces, green inserts, silver returns and amber IC legend. It has 7,088 triangles including 30 for the plate, three draws and one 1024 × 512 PNG atlas on either quality setting.

Place in metres, Y up, front at Z = 0, travel along −Z. The plate is 1.96 × 1.90 m. Aisle centres are at X = ±0.41 m, mid-depth Z = −0.95 m. Use the placement label, camera envelope and fare state from the host. This is a visual model without collision or route authority. The passenger's right-hand cabinet on the modelled route shows the forward arrow. Reading from left to right, the outside view shows the contactless icon, arrow and IC. Looking out from the paid side, it shows the contactless icon, IC and arrow. The opposite outer end has a contactless symbol, not an extra aisle. These are illustrative displays. Never infer an accessible, open or permanently one-way lane from them.

From outside, [Mister0124, 2019-09-18](https://commons.wikimedia.org/wiki/File:JR_Ikebukuro_Station_Central_Gates_2.jpg) and [Mister0124, 2022-12-03](https://commons.wikimedia.org/wiki/File:JR_East_Ikebukuro_Station_Central_Gate_2_20221203.jpg) show an arrow on the 4/5 case, IC displays and red no-entry signs farther right. The 7/8 display differs between dates. From inside, [Central 2 platform guide](https://xn--cck0a4ah6349a9b5a.com/archives/71951) (published 2026-09-01 JST, capture date unknown) shows outward arrows and IC readers. [JR East](https://www.jreast.co.jp/estation/station/info.aspx?StationCD=108) lists this gate and [describes the exit to Central Passage](https://media.jreast.co.jp/articles/4813). These sources establish use in both directions at gate level. They do not give current per-lane settings. Checked 2026-12-31 JST. No photos, logos or timetable data were imported.

## Rights and use

Free Game 3D Assets describes its models as AI-generated and human-approved. Its [licence](https://3d.freegameui.net/license) and [terms](https://3d.freegameui.net/terms), checked 2026-12-31 05:00 JST, state “商用利用・改変・再配布ができ、クレジット表記はいりません。” Source assets are CC0 1.0. Retain provenance. Use the public API for individual downloads, avoid bulk scraping and never hotlink files. Check each publishing platform's AI disclosure rules. The adapted GLB combines CC0 input and the GTEki CC BY 4.0 plate. Credit **GTEki contributors** for the adaptation under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

## Candidate index

Source sizes are decimal MB. Review labels, operational signs, materials, licence, fit and both rendering tiers before placement.

| ID | Subject | Triangles | MB |
| --- | --- | ---: | ---: |
| [town-station-ticket-gate-kit](https://3d.freegameui.net/models/town-station-ticket-gate-kit) | 駅の自動改札機（通常・端・仕切り柵） | 14,918 | 4.16 |
| [town-station-ticket-machine-kit](https://3d.freegameui.net/models/town-station-ticket-machine-kit) | 駅の券売機（タッチパネル式） | 44,774 | 3.53 |
| [railway-departure-display-kit](https://3d.freegameui.net/models/railway-departure-display-kit) | 発車標・案内表示器（天井吊り下げ型） | 11,336 | 15.30 |
| [railway-platform-bench-kit](https://3d.freegameui.net/models/railway-platform-bench-kit) | ホームのベンチ | 14,804 | 5.36 |
| [railway-station-name-sign-kit](https://3d.freegameui.net/models/railway-station-name-sign-kit) | 駅名標（自立型） | 9,372 | 13.15 |
| [railway-platform-door-kit](https://3d.freegameui.net/models/railway-platform-door-kit) | ホームドア・可動柵（腰高） | 95,980 | 9.61 |
| [railway-platform-slab-kit](https://3d.freegameui.net/models/railway-platform-slab-kit) | ホームの床・縁石・点字ブロックのモジュール | 1,392 | 61.25 |
| [railway-station-kiosk-kit](https://3d.freegameui.net/models/railway-station-kiosk-kit) | 構内の売店（キオスク型・無銘） | 30,012 | 10.74 |
| [railway-platform-canopy-kit](https://3d.freegameui.net/models/railway-platform-canopy-kit) | ホーム上屋（屋根と柱） | 15,520 | 25.34 |
| [railway-platform-waiting-room-kit](https://3d.freegameui.net/models/railway-platform-waiting-room-kit) | ホームの待合室 | 39,568 | 47.22 |
| [railway-elevator-tower-kit](https://3d.freegameui.net/models/railway-elevator-tower-kit) | 駅のエレベーター塔（ガラス張り） | 78,840 | 8.12 |
| [vehicle-escalator-kit](https://3d.freegameui.net/models/vehicle-escalator-kit) | エスカレーター（商業施設のガラス欄干型・駅のステンレス欄干型） | 33,128 | 5.19 |
| [vehicle-passenger-elevator-kit](https://3d.freegameui.net/models/vehicle-passenger-elevator-kit) | 乗用エレベーター（かごと乗り場） | 25,360 | 6.86 |
| [town-vending-machine](https://3d.freegameui.net/models/town-vending-machine) | 屋外飲料自動販売機（白・赤・青） | 13,512 | 8.16 |
| [railway-footbridge-kit](https://3d.freegameui.net/models/railway-footbridge-kit) | 跨線橋（屋根付き階段・通路） | 59,396 | 26.91 |
| [railway-signal-kit](https://3d.freegameui.net/models/railway-signal-kit) | 鉄道用信号機（色灯式） | 11,588 | 16.30 |
| [tokyo-commuter-train-kit](https://3d.freegameui.net/models/tokyo-commuter-train-kit) | 通勤電車の車両（無銘） | 260,438 | 52.52 |
