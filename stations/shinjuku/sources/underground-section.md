# Shinjuku underground survey section

Local comparison on 2026-12-17 JST. [The official 2025 Shinjuku release](https://www.geospatial.jp/ckan/dataset/plateau-13104-shinjuku-ku-2025/resource/c4071a71-19e9-4453-9787-100fcf3319dd)
lists this [CityGML v5 archive](https://assets.cms.plateau.reearth.io/assets/db/2866b9-e3c2-4bc4-83d3-b7b42e9b85a1/13104_shinjuku-ku_pref_2025_citygml_1_op.zip).
The underground geometry comes from the 2023 survey.

- The 772,888,884-byte ZIP has exactly one `udx/ubld/53394536_ubld_6697_op.gml` member.
  Reading the directory and compressed member by HTTP ranges consumed 6,913,894 bytes.
  The member is 4,073,262 bytes compressed, 43,830,765 bytes uncompressed, CRC32 `f2ba2063`.
- The member passed the ZIP CRC and a byte-for-byte comparison with the standalone
  [catalogue file](../../../docs/gis/acquisitions/plateau-13104-ubld-53394536.json).
  SHA-256 `013e81b5798027387a2fdd4d4cac4d7cd25f9d0816afde2a40710c4bb7b6f977`.
  This answers the [identity question](../../../docs/gis/decisions/owner-rights-questions.md#8-catalog-api-plateau-files-versus-the-ckan-listed-upload)
  only for that member. It says nothing about other meshes.
- 出典：国土交通省 Project PLATEAU（3D都市モデル）を加工して作成
  ([CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)).
  Reprojected to Shinjuku ENU and triangulated floors, interior walls, installations and opening faces.
  The shell contributes 1,364 Door polygons (2,867 triangles) and 62 Window polygons
  (132 triangles). These are faces on the surveyed shell. A face alone identifies neither
  a passable doorway nor a route to E27. Adding those faces preserves all 26,309 original
  vertices and the original triangle indices in their initial order.
  The material palette and section lines are interpretive.

The optional last argument writes a second, independently indexed mesh. It keeps 7,387 surveyed ceiling
polygons (18,269 triangles) and 425 closure polygons (890 triangles) in the same millimetre frame.
Only the interior inspection camera uses this mesh. Closure faces stop the camera at the survey limit.
The blue hatch denotes that limit without asserting a physical wall. The lighting, finishes and initial viewpoint are interpretive. No room
use, entrance identity or public access can be inferred from this view.

From the repo root, with the extracted member available inside the container, run

```sh
tachi-run --out stations/shinjuku/data -- node stations/shared/build-plateau-section.mjs shinjuku path/to/53394536_ubld_6697_op.gml stations/shinjuku/data/plateau-section.json stations/shinjuku/data/plateau-envelope.json
```

The preview keeps orthometric heights in metres above Tokyo Peil and the station's JGD2011 origin.
The height bands are cuts through the mesh. They do not denote official storeys or public access.
The [E27 source extents are disjoint](../../../docs/gis/overlap/shinjuku.md).
The viewer contributes no floors, route links, entrances, accessibility claims or names to the station graph.

## Optional above-ground context

The survey view reuses the 529 LOD1 building parts in `data/surface.json` and adds
`data/survey-city.json` on request. [The surface manifest](surface-manifest.json) pins
the 2025 Shinjuku building tiles 53394525, 53394526, 53394535 and 53394536 and
their catalogue licence. The ZIP identity check above concerns only the underground member.
The E27 street view still uses a flat street. The survey view retains each source base height
in metres above Tokyo Peil. Both use the JGD2011 horizontal origin (35.687, 139.6994).

`tools/import-survey-city.ts` selects whole simplified footprints at most 130 m in plan
from a projected underground floor triangle. It removes the parts already in the E27
selection by ID. The four tiles contribute 682 additional parts with one interior
ring, bringing the combined view to 1,211 parts. The importer simplifies rings at 0.12 m and rounds to 0.1 m. The view
extrudes them to the recorded height or the LOD1 solid height and preserves courtyards.
These approximate volumes cover only part of the surrounding streets. They cannot be
picked for measurements and add no access, routing or street geometry to the walk.

With the four pinned GML files under `$GTEKI_RAW_SHINJUKU/plateau-bldg` in the container,
regenerate from the repo root. Append `--check` to verify the committed file.

```sh
tachi-run --out stations/shinjuku/data -- pnpm exec tsx stations/shinjuku/tools/import-survey-city.ts
```

### Building labels

The optional surface layer identifies five LOD1 parts using the direct `gml:name`
of their own `bldg:Building` in the four pinned building tiles. The allowlist in
`scene/surveyCityNames.ts` records the tile, exact `gml:id`, part suffix, Japanese
source name and English rendering. Six source buildings share the name 新宿駅.
Only one of those parts is labelled, with 一部 added. These names come from the
building files themselves. No PLATEAU related landmark or station layer is used.

The importer checks the exact names before writing geometry. A name or tile
mismatch stops the import. The labels use area-weighted centres of the rendered
flat roofs at the modelled top height. A missing roof, a centre outside the roof
or a centre in a courtyard gets no label. These positions are building references
only. They identify no entrance, gate, level, measurement target or walking link.

出典：国土交通省 Project PLATEAU（3D都市モデル）を加工して作成
([PLATEAU Site Policy](https://www.mlit.go.jp/plateau/site-policy/)).
