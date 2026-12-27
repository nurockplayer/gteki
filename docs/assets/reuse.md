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
| Rolling stock / 電車 / 山手線 / JY | [Astra train](../../stations/shared/yamanote/train.ts) and [platform](../../stations/shared/yamanote/platform.ts) | Ikebukuro 6 and Shinjuku 14 · visual reference. Preserve fleet differences. [Other placements under review #2518](https://github.com/nurockplayer/gteki/issues/2518). |
| Rolling stock / 電車 / E233 / 埼京線 JA / 中央線快速 JC / 京浜東北線 JK | [e233-lead.glb and e233-mid.glb](../../apps/web/public/trains/e233.provenance.json) (outer shell from the CAD model, one lead and one middle car) loaded by [rolling.ts](../../apps/web/src/grand/rolling.ts) · liveries `saikyo`, `chuo` and `keihin` are colour tables by material role (`gteki_train_<role>`), so a new line needs no re-export · door positions and cab depth per series in [plan.ts](../../apps/web/src/grand/plan.ts) | Grand Shinjuku Saikyō and Chūō Rapid tracks · `?livery=keihin` for the third livery, `?train=classic` for the built-in boxes. Decision: the Astra train is the Yamanote fleet with its own doors and timetable, and the Grand Shinjuku trains were boxes with no E233 face, so a per-series shell was built and the game's interior and moving door leaves were kept. Evidence: in-game before and after on desktop and the low tier in [#2611](https://github.com/nurockplayer/gteki/pull/2611). Open: door-leaf band darker than the body band, glass almost clear, skirt, nose lean, roof antennas, no view into the cab, no gangway; files not yet optimized. Other stations still need a loader outside `grand/`. |
