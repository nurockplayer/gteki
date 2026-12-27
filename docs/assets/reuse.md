# Reusable game assets

Owner decision, 2026-12-26 JST. Apply this sequence to every player-visible asset across stations and game modes.

1. **Search before modeling.** Check the family index below, the [Blender catalog](../../tools/blender/catalog/kit_v0_1.json), [shared station code](../../stations/shared/) and relevant station examples via the [project map](../map/INDEX.md). Search by function and aliases. An empty index row does not establish that no asset exists.
2. **Reuse or adapt.** Compare the best existing in-game example at player distance. Reuse its model or generator. Parameterize genuine differences such as dimensions, signage and operator-specific appearance. Keep placement, access and collision data local. If the asset is station-local, expose the reusable part for other stations.
3. **Create only for a verified gap.** Record which candidates were checked and why adaptation fails. Build a reusable, high-quality version following the [style guide](style.md). Check silhouette, materials, functional details and scale in the game on desktop and phone. A separate simplified lookalike cannot serve as the finished close-up model. Distant LODs may simplify geometry while preserving the intended appearance on approach.
4. **Classify before completion.** In the same PR, register new models and variants in their owning catalog and update the family entry here. Link the source instead of copying generated data. For reuse without a new variant, cite the existing entry in the PR. Include the decision, in-game evidence and unresolved gaps.

## Family index

Start with the [station inventory](station-inventory.md) for runtime references, Blender IDs, material samples and placement tiers. Track duplicate implementations in [#2524](https://github.com/nurockplayer/gteki/issues/2524).

Add a row for a missing family. Include category, searchable aliases, canonical source or candidate, variants, example locations, constraints and review evidence. Keep unverified candidates labeled.

| Family and aliases | Source and variants | Example and limits |
| --- | --- | --- |
| Fare control / 改札機 / IC gate | [gate_array catalog](../../tools/blender/catalog/kit_v0_1.json#L16-L20) · standard, wide and one-way configurations | [Ikebukuro JR placement](../../stations/ikebukuro/scene/kit.ts) · representative layout. Check aisle fit before reuse. [Shibuya and Tokyo review #2522](https://github.com/nurockplayer/gteki/issues/2522). |
| Transfer hall / 連絡通路 / 階段 / エスカレーター / 小田急改札 | [Grand station generators](../../apps/web/src/grand/station.ts) · `flight`, `movingSteps`, `gateMachines`, `staffedWindow`, `hang` | Shinjuku B1 to JR South Gate uses the existing moving treads, paired belts, stair rails, IC readers and signs. The Odakyu frontage shares the JR machine geometry with a blue stripe. This is an illustrative public-side landmark. [Layout and source](../map/web-grand.md). |
| Rolling stock / 電車 / 山手線 / JY | [Astra train](../../stations/shared/yamanote/train.ts) and [platform](../../stations/shared/yamanote/platform.ts) | Ikebukuro 6 and Shinjuku 14 · visual reference. Preserve fleet differences. [Other placements under review #2518](https://github.com/nurockplayer/gteki/issues/2518). |
| Shinkansen / 新幹線 / E5 / はやぶさ | [Tokyo E5](../../stations/tokyo/scene/e5.ts) · [asset manifest](../../stations/tokyo/pipeline/data.ts) · near, mid, far | The JY commuter and generic coach lack the E5 nose, glazing and Green car. Both Tokyo tiers use the ten-car formation. [Inspection notes](../map/station-tokyo-shibuya.md#tokyo-e5). Static scenery only. |
| E7 / かがやき / N700S / のぞみ | [Tokyo express](../../stations/tokyo/scene/express.ts) · [parts and hashes](../../stations/tokyo/pipeline/data.ts) · near, mid, far | Reuse E5 spacing and LOD distances. The JY, generic express and long E5 cab cannot supply the E7 copper shoulders or the N700S wing profile. Each series shares its own cab, coach, Green car and collector geometry across its sets. Check both quality tiers in Tokyo. |
