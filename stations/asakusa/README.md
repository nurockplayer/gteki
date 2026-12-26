<!-- SPDX-FileCopyrightText: GTEki contributors -->
<!-- SPDX-License-Identifier: Apache-2.0 -->

# 浅草 01 ｜ 西側開口から B1 までの往復計測

[平面・展開断面](preview.svg) を単独で開く。A は東武浅草駅の西扉の内側。
柱を避けて北に進み、右に回り込んで B から階段を下る。C の踊り場を経て
D から地下通路を南にたどり、E で折り返す。E の先、南西の設備周辺の
工事状況、通行権、営業時の扉の開閉は未確認。地下鉄ホーム、改札、
出口番号、売場までの接続やバリアフリー経路は示さない。非公式の資料。

## 原資料と加工

出典：国土交通省 Project PLATEAU（3D都市モデル）
[台東区 2025](https://www.geospatial.jp/ckan/dataset/plateau-13106-taito-ku-2025)
を GTEki が抽出・座標変換・断面化し、往復を計測して作図。
[利用条件](https://www.mlit.go.jp/plateau/site-policy/)・[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)。
[対象駅の確認](https://www.mlit.go.jp/toshi/daisei/content/001997812.pdf#page=71)。
[原 ZIP](https://assets.cms.plateau.reearth.io/assets/80/45b2b1-5a88-40ab-9877-70b540b8707e/13106_taito-ku_city_2025_citygml_1_op.zip)
から次の順でローカルの展開済みファイルを指定する。

| ZIP 内の末尾パス | bytes | 対応する選択済みファイル |
| --- | ---: | --- |
| udx/bldg/53394653_bldg_6697_op.gml | 142672806 | 13106-bldg-28543.gml |
| udx/ubld/53394653_ubld_6697_op.gml | 11292588 | 13106-ubld-6.gml |

[取込スクリプト](survey.mts) の sources は順に ID、原本サイズ、原本と抽出後の
SHA-256。原本では先頭から gml:boundedBy 終端までと指定 ID を含む唯一の
core:cityObjectMember 全体を空白を挟まず連結し、LF と CityModel 終了タグを
付ける。末尾改行なし。抽出済み入力も ID とハッシュを照合する。原本は同梱しない。

## 再現

上記の公開 ZIP をダウンロードし、リポジトリ直下で ZIP のパスを指定して実行。
GIS 標準は Node 26、作成時は Node 24.22.3。
最後のコマンドから --check を外すと SVG と JSON を再生成する。

```sh
pnpm --dir tools/gis install --frozen-lockfile
ZIP=13106_taito-ku_city_2025_citygml_1_op.zip
DIR="$(mktemp -d)"
unzip -p "$ZIP" 'udx/bldg/53394653_bldg_6697_op.gml' > "$DIR/bldg.gml"
unzip -p "$ZIP" 'udx/ubld/53394653_ubld_6697_op.gml' > "$DIR/ubld.gml"
tools/gis/node_modules/.bin/tsx stations/asakusa/survey.mts --check \
  "$DIR/bldg.gml" "$DIR/ubld.gml"
```

## 3D プレビューをオフラインで見る

上の手順に続けて、同じ端末で実行する。既存のファイルは上書きできないため、
再度作成する場合は出力名を変える。

```sh
tools/gis/node_modules/.bin/tsx stations/asakusa/survey.mts \
  --preview "$DIR/asakusa.html" "$DIR/bldg.gml" "$DIR/ubld.gml"
printf '%s\n' "$DIR/asakusa.html"
```

表示されたパスの HTML をブラウザで開く。持ち出す場合はこの 1 ファイルだけを
保存する。閲覧にサーバーや通信は不要。WebGL 2 が使えない場合は計測図が開く。

- 初期位置は B（1F 階段上）。「歩く」で B1 へ下り、「停止」で一時停止する。
  端では「戻る」で折り返す。途中でも ⇄ で向きを変えられる。
- 距離は計測点 A 起算。俯瞰の測線は全長約 44.94 m のまま、A・E ボタンと
  歩行・スライダーは両端を見渡せる 5.1〜39.3 m の区間を使う。
  薄紫色の面は計測範囲の端を示す。扉や通路の表示ではない。
- A〜E またはスライダーで移動し、ドラッグで見回す。照準で正面に戻り、
  重なった面のボタンで俯瞰表示に切り替える。
- 「目的地」で「7番出口」「改札」「松屋」などを検索すると、松屋浅草 B1 の
  店舗を含む名称や出典を読める。位置と接続は未確認で、検索しても視点は移動しない。
- 照明、手すり、仕上げ、金属枠と取っ手のある両開き扉を閉じた描写は演出。実際の通行可否は現地で確認する。
  左上の「東武浅草」から操作方法と出典を開ける。

### 表示の確認

- B で B1 向きのまま A を選ぶ。次に 1F 向きで E を選ぶ。どちらも薄紫の面が
  見え、A +5.1 m と A +39.3 m で「戻る」を一度押すと折り返す。B・C・D は向きを保つ。
- 全 9 件。「正面口」は 1F の案内所だけ、「正面改札口」は東武 2F だけ。
  「改札口」は東京メトロと東武の計 3 件。「5番線」は東武 1F 北改札口から
  直接行けない旨のみ確認する。「正面改札口 1F」「北改札口 2F」は該当なし。
- 案内所の周辺の目印は [Tokyo Tourist Information](https://tokyotouristinfo.com/detail/M0153)
  掲載の名称との照合用。改札の階は [東武鉄道](https://www.tobu.co.jp/railway/guide/station/insidemap/?stationId=1102)
  による。測線の A・E やモデル内の位置に対応付けない。

## [計測記録](receipt.json) の読み方

- rooms と floors は 1F、階段、B1 の順。FloorSurface の ID 数を数える。
  EPSG:6697 から GRS80 の局所東・北・原高程へ変換し、glTF では東・高さ・負の北。
  ENU は下りの折れ線（m）、上りは逆順。segments の添字は 0 始まり、両端を含む。
  plan は水平長、space は踏面中心を通る三次元折れ線長。図の断面は各段鼻と
  軸の交点で蹴上げを描く。図の B・D はリンクの立脚点で、階段の縁とは異なる。
- 平面図は 1F の標高 4.9 m、B1 の 1.1 m で壁・扉・設備を切り、内環を保持。
  床三角形との区間交差で一般部の被覆を確認する。joins は面の接合中央の水平差と
  下りの標高差。maxNoseOffset は各段鼻中央から次の支持辺までの最大水平差。
  微小なずれも原形のまま残した。南端の床辺までの距離は E からの垂線長。
- minHead は実測断面上で 2 cm 以下の間隔で上向きに交差を調べた最小値。
  階段室の踏面・蹴上げ・床斜面はこの上空測定の対象外。centeredWidth は
  足元から 0.15、0.90、1.74 m の壁・扉・窓・設備断面までの最短距離の 2 倍
  （階段本体を除く）。床幅や通路全幅の保証には使えない。
- 原生判定には全ての面を渡す。stationStairs の自動抽出は部分列のみで、
  automatic に不採用理由を残す。実測の設置物別に最上面を踊り場端として残し、
  他の踏面中心を共通軸に投影。両側の短い方に合わせた幅で stationLinks が
  採用した 2 本だけを nearbyLink、startCrossing、advanceCrossing で渡る。
  grouped と linkIndicesENU の対応は下段・上段と、下り順の B・C 着・C 発・D。
  一般部・踊り場は ground.move。半径 0.22 m、高さ 1.75 m、一般床の勾配上限
  0.25 を変更せず、両方向とも途中で再配置しない。southProbe は折返し点からの
  追加確認であり、実際の通行止めを意味しない。

[目的地の事実](destinations.json) は Lead が各一次情報を確認した記録
（2026-12-26 JST、OD-34/35）。座標や図面との対応なし。公開前に recheck-at-C。
