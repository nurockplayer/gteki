<!-- SPDX-FileCopyrightText: GTEki contributors -->
<!-- SPDX-License-Identifier: Apache-2.0 -->

# 上野広小路 01 ｜ 都営 上野御徒町 E09・A4 側

[平面・展開断面を開く](preview.svg)　｜　[改札・店名を検索](destinations.json)　｜　[計測記録](receipt.json)

**A は階段途中の踊り場。** 北へ下り、B を越えて西へ曲がる。C の先は幅約 4.2 m の階段を二つ下る。
D から下部ホールに入り、柱を避けて東へ進む。E で同じ線を戻る。
片道は水平 101.746 m、三次元 104.117 m。往復の三次元長は 208.235 m。
PLATEAU モデル内の連続計測で、現地踏査・開通確認・無障害経路の案内ではない。

| 記号 | 位置（原本の Room 番号） | 水平累計 m | 標高 m |
| --- | --- | ---: | ---: |
| A | 9 の上部踊り場 | 0.000 | +2.881 |
| B | 9 → 6 | 26.166 | −2.490 |
| C | 6 → 0 | 37.870 | −2.542 |
| D | 0 → 8 | 56.858 | −7.577 |
| E | 8 の床端手前 | 101.746 | −7.444 |

- A より上の最高踏面中心（+4.305 m）は水平 2.916 m、高さ 1.424 m 離れる。上端の立脚床がなく、
  標準のリンク判定と最高踏面の立位判定がともに不成立。A から上段側へ約 2 cm の移動も拒否された。
- E は選択した床の境界から 0.235 m。外向きに約 2 cm 進むと半径 0.22 m の足元を支え切れない。
  その先が壁か通路かは断定できない。両端の拒否座標は limitsENU に収録した。
- 街路、改札、店舗入口は未到達。Door を出入口と数えず、扉を横切らない。図の濃線は各室の壁の水平断面。
  階段室は進行に沿って切断標高を帯ごとに切り替える（survey.mts の cut）。線の切れ目は通行の根拠にならない。
  床色や手すりの仕上げは不明。段鼻は実形状で、展開断面は計測軸と段鼻の交点で高さを切り替えた。

## 駅名と改札の照合

都営 **E09 上野御徒町** の A4 は、交通局の冊子で「しのばずの池方面改札」と同じ側。
「JR御徒町駅方面改札」付近の ATM は B1 改札外。東京メトロ **G15 上野広小路** は
「上野広小路交差点方面改札」「松坂屋方面改札」。松坂屋の直結案内は G15 が対象。
E09 の計測線からは案内しない。店名・階・出典は destinations.json にまとめた。

A4 側という呼称は、同じ公開 ZIP の `udx/frn/53394641_frn_6697_op.gml`
（SHA-256 `01086ca4bfa08c3557f0834de546ac574b4505e511f7e9956c29132e1ac21b3f`）の
`frn_28a592f7-aa7f-40d9-ba4e-47bde7a0e0f2` に対応する
`udx/frn/53394641_frn_6697_appearance/4020_0021.jpg` で、lead が駅名「上野御徒町駅」と A4 を目視照合したことによる。
入口構造の概略範囲（東 −22.14～−18.33、北 −24.48～−13.25、標高 3.85～8.87 m）に最高踏面が含まれる。
最近頂点の三次元差約 0.50 m は補足情報に限る。入口構造や画像は作図・通行判定に使用していない。

lead 確認日 2026-12-26 JST。事業者未検証。OD-34/35 の公開非商用の事実整理のみ（recheck-at-C）。
各提供者に権利留保。サイト内容の転載や商業再利用を認めるものではない。営業・通行・設備は現地で確認すること。

## 原資料と再現

出典：国土交通省 Project PLATEAU（3D都市モデル）[台東区 2025](https://www.geospatial.jp/ckan/dataset/plateau-13106-taito-ku-2025)。
GTEki が 13106-ubld-14 の四室を抽出し、座標変換、往復計測、断面化、作図を行った。
[利用条件](https://www.mlit.go.jp/plateau/site-policy/)・[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)。
幾何はこの ubld のみ。Hokonavi、第三者地図、写真、ロゴの使用なし。

[公開 ZIP](https://assets.cms.plateau.reearth.io/assets/80/45b2b1-5a88-40ab-9877-70b540b8707e/13106_taito-ku_city_2025_citygml_1_op.zip)
をリポジトリ外の /tmp に保存する。リポジトリ直下、Node 26、pnpm 12.11.2 を想定。Cloud での生成は Node 24.22.3。
初回のみ `pnpm --dir tools/gis install --frozen-lockfile` で準備する。

1. ZIP から対象 GML 一つだけを取り出す。

```sh
unzip -p /tmp/13106_taito-ku_city_2025_citygml_1_op.zip '*udx/ubld/53394641_ubld_6697_op.gml' > /tmp/53394641_ubld_6697_op.gml
```

2. [CLI](survey.mts) で JSON 計測記録と SVG のバイト一致を確認する。再生成には --check を外す。

```sh
tools/gis/node_modules/.bin/tsx stations/ueno-hirokoji/survey.mts --check /tmp/53394641_ubld_6697_op.gml
```

原本 25,169,855 bytes と抽出後 2,412,786 bytes の SHA-256 は receipt.json の original と selected。
先頭から gml:boundedBy 終了まで、対象の core:cityObjectMember 開始から uro:UndergroundBuilding 開始タグ末尾まで、
12 室中 0・6・8・9（0 起算）の bldg:interiorRoom 要素全体を順に空白なしで連結。
建物と member の終了タグ、LF、CityModel 終了タグを加え、末尾改行なし。抽出済みの場合も同じ長さ・ハッシュを検証する。

## 計測記録の読み方

- readStation で EPSG:6697 から局所東・北・原標高（ENU、m）に変換。原点は北緯 35.7079、東経 139.7731。
  9・6・0・8 の FloorSurface は 31・9・18・34。全 3,441 面を stationMesh に入力し、同じ parts で全行程を検証。
- automatic は四室だけの stationStairs と stationLinks の初回結果。stairs は A4 側からの別の配列で、
  0 は未通過、1～5 が図の階段。自動検出で通った幅 1.013 m・24 踏面の併設部はエスカレーターの可能性があり除外した。
  形状は残し、0 室では幅 4.234 m と 4.205 m の二つの階段だけを採用した。
- 9 室の inst_c8e0ff7b は下端二面が不整形で自動検出は 12 面止まり。下端の立脚判定に失敗した。
  同じ設備の蹴上げ面の上辺 14 本を標高順に並べ、内部の段鼻に直交する軸に投影。
  隣接する段鼻の間にある 13 踏面を元の高さで復元した。最後の段鼻は上の床と同高の縁。
  幅は全段鼻の端までの最小横距離の 2 倍。全形状で stationLinks を再実行した。
- stationGround は半径 0.22 m、身長 1.75 m、一般床の勾配上限 0.25 のまま。A で一度立ち、
  床上移動は move、階段は nearbyLink の選択と向きを照合し startCrossing・advanceCrossing で進む。
  E で立ち直さず逆順に A へ戻った。両方向とも最大約 2 cm 刻み。接合部 joins は共通辺と実際の横断点。
- segments の from/to は ENU の両端添字（0 起算）。metres は区間末の水平累計、plan は水平長、
  space は踏面中心を通る三次元折れ線長、dz は標高変化。地面は床三角形の境界でも折れ点を採った。
  小数 7 桁への丸めは再現用で、測量精度を表さない。
- 連続した支持・頭上・側方の判定は標準の床掃引と階段セルに従う。補助値は各辺を 2 cm 以下に分割した標本。
  head は真上の天井までの最小鉛直距離（有効標本で 2.174 m）、missing は天井に当たらない標本数（端点重複あり）。
  A 付近には天井の欠測があり全欠測は null。side は足元から 0.15・0.90・1.74 m 上で壁・扉・窓・
  階段六設備以外の設置物までの最小水平距離（全体 0.518 m）。どちらも通行判定の代用にはしない。
