# Ikebukuro underground survey section

Compared on 2026-12-17 JST. The Ministry of Land, Infrastructure, Transport and Tourism
[2025 Toshima release](https://www.geospatial.jp/ckan/dataset/plateau-13116-toshima-ku-2025/resource/691b49ec-5794-419f-a0cc-e6ebea69fa63)
includes [the open CityGML archive](https://assets.cms.plateau.reearth.io/assets/32/d726d2-f749-431e-9c0e-f7f9fad2cd3a/13116_toshima-ku_pref_2025_citygml_1_op.zip).
The underlying survey is from 2023.

- The 1,175,377,232-byte archive holds `udx/ubld/53394576_ubld_6697_op.gml`.
  Reading the ZIP directory and compressed member by HTTP ranges used 5,951,453 bytes.
  The member was 3,392,210 bytes compressed and 35,427,963 bytes extracted, CRC32 `d5d55e8b`.
- The CRC passed and the member matched the [catalogue file](../../../docs/gis/acquisitions/plateau-13116-ubld-53394576.json)
  byte for byte. SHA-256 `38f17964f0f6e2a41534aad8f6f5c83a3b083bc1d035946442fb52b1c901ac09`.
  This check only covers the named member of this archive.
- 出典：国土交通省 Project PLATEAU（3D都市モデル）を加工して作成
  ([CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)).
  The converter triangulates the three rooms' floors and interior walls and includes
  installation surfaces. The rooms also contain three Door features (93 triangle faces) and
  one Window feature (236 triangle faces). They are shown as surveyed infill. A face does
  not establish access or identify a public exit. The original 22,635 vertices and the
  floor, wall and installation indices retain their original order.
  The palette and edge lines are illustrative.

The optional last argument writes a second, independently indexed mesh. It keeps 7,042 surveyed ceiling
polygons (7,042 triangles) and 700 closure polygons (700 triangles) in the same millimetre frame.
Only the interior inspection camera uses this mesh. Closure faces stop the camera at the survey limit.
The blue hatch denotes that limit without asserting a physical wall. The lighting, finishes and initial viewpoint are interpretive. No room
use, entrance identity or public access can be inferred from this view.

From the repository root, with the extracted member available in the container, run

```sh
tachi-run --out stations/ikebukuro/data -- node stations/shared/build-plateau-section.mjs ikebukuro path/to/53394576_ubld_6697_op.gml stations/ikebukuro/data/plateau-section.json stations/ikebukuro/data/plateau-envelope.json
```

The viewer preserves the station's JGD2011 origin and orthometric heights above Tokyo Peil.
A selected elevation band makes no claim about storey names, accessible paths, entrances or fare boundaries.
The section is independent of navigation and contributes no geometry to the stairwell bake.
