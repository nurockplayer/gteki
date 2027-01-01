# Japanese commuter pack JP-01

This pack supplies ordinary people for station scenes. The source recipes, shared library and Workbench all refer to the same immutable person IDs. Edit names, outfit classes, bag assignments and crowd composition in [NPC Workbench](../../web_preview/README.md#npc-workbench).

## Build from the project root

The checked-in [catalog](../../../../assets/library/npc/catalog.json) and [published GLBs](../../../../apps/web/public/avatars/jp01/) are enough to run the game and the editor. Rebuilding uses Python 3, Blender 5.3.1 with its bundled NumPy, and the Sculta CLI on the Blender process's PATH. Both source directories can live outside Git. The example uses an ignored local directory.

    python3 tools/blender/character/npc/sources.py .qa/npc-source/studio .qa/npc-source/avatars
    blender -b --factory-startup -t 3 --python-exit-code 1 -P tools/blender/character/npc/build.py -- .qa/npc-source/studio .qa/npc-source/avatars

The downloader verifies cached files as well as new downloads. A checksum mismatch stops the build. Point the second argument at an existing Rocketbox Assets/Avatars tree to reuse it. To inspect a candidate before replacing the tracked library, append `--out .qa/npc-candidate/npc` to the Blender command. Copy the existing crowd.json and portraits folder alongside the candidate catalog and point GTEKI_LIBRARY_DIR at the parent directory.

The generator reads [recipes.json](recipes.json). Each row names one base GLB, one garment set and an optional head donor with all required maps. Height is in metres. The six individual face offsets in millimetres affect jaw width, cheek width, bridge depth, cheek depth, chin depth and brow height. They are relative to the source facial landmarks. The Japanese names are fictional. No appearance or name is used to infer anyone's ethnicity.

- Blender keeps the selected outfit and its matching exposed skin. Where the head changes, the import checks the head and neck bind positions, remaps skin weights by bone name and transfers the original hair cutouts. Shoulder adjustments for two collars are local to their recipes.
- The full body has a 1024 px atlas, normal map and separate alpha-cut hair. The mobile body derives from the same rest mesh, with simplified geometry, a 512 px atlas and no normal map. Each has the same 80 named joints. Check hand closure, neck seams and hair under motion in both tiers.
- Two compatible rest skeletons use two shared GLB motion banks. The first recipe for each bank supplies Walk and Idle. The build subtracts horizontal net travel from Walk. The runtime combines the bank stride with the person's height scale and advances the pose from distance travelled. Keep the bank and body together when reusing a look. A body GLB alone opens in its bind pose.
- [Briefcase](briefcase.sculta) and [tote](tote.sculta) are original Sculta solids using millimetres. Their grip centres are at the origin. Blender joins each into a single vertex-coloured mesh. The runtime binds the grip to the right hand, curves the fingers and holds the bag upright.
- Portraits are separate 128 px JPEGs from the rendered full-detail faces. Re-capture the frontal face view after a change to a head or hair. When adding a person, add their settings row and portrait with the recipe and regenerated files. When adding a new outfit source, document its donor in `wardrobe`. Use a new motion bank for an incompatible bind pose.

## Station contract

[Shared cast](../../../../stations/shared/npc/runtime.ts) overlays the existing walker simulation in Ikebukuro and Shinjuku. Supply a station key, gate node IDs and the station's Tokyo time band. Edges touching a gate select the gate profile. A `street:` edge selects the street profile. Remaining edges use concourse. The clock is read when the scene loads. Profile priority is station, then area, then time. Every scope can inherit via `*`. The three weights are percentages in formal, smart and casual order. The seeded choice is independent of path simulation. The editor samples six walkers, so counts in that small sample can differ from percentages.

The station retains routes, slope IK, arrivals, contact shadows, camera exclusions, cat replies, staged people and the distant instanced crowd. A rig replaces the proxy only after loading and stays on the same person across detail transitions. The library shares geometries, textures and clips within a scene. Poses and mixer state belong to each walker. Geometry limits and transitions come from [crowd.json](../../../../assets/library/npc/crowd.json). A 0.7 m exit margin avoids rapid toggling. The phone policy uses the light tier only by default. No station carries a copy of the pack. Like the cat avatar, the shared GLBs live under the web app’s public avatar directory. The catalog records their URL base. Workbench mounts them at `/library/npc/glb/`. Production loads the compressed siblings emitted by the web build.

## Source and rights

Checked 2027-01-02 JST. [Microsoft Rocketbox](https://github.com/microsoft/Microsoft-Rocketbox/tree/0943055db6ec570bcef9f2c8b41c9e5467c808f9) supplies the rigged originals, materials and motions. [Avatar Studio](https://github.com/memoriesrohit/avatar-studio/tree/2fd9ec82fbe1613d40ae38aadcca3f410725f740) supplies clothed and animated GLBs. See its [third-party notice](https://github.com/memoriesrohit/avatar-studio/blob/2fd9ec82fbe1613d40ae38aadcca3f410725f740/THIRD_PARTY_NOTICES.md). Joint names follow the converted rig. No Adobe animation download is used. Seven heads come directly from the pinned Microsoft FBX and TGA inputs.

Keep [both MIT notices](../../../../apps/web/public/avatars/jp01/LICENSES.txt) with the character and motion assets, including redistributed adaptations and portraits. Character and bank GLBs embed the notices. The original Sculta props are CC BY 4.0, credit GTEki contributors. Code is Apache-2.0. Recipe hashes cover source files. Catalog hashes cover the generated GLBs.

The design reference is the [Ikebukuro station guide](https://123a.jp/archives/23154) showing the adjacent central passage. It informed bag types and clothing contrast. No photograph was used as texture or geometry. The earlier six commuter variants and the soft commuter sample do not provide compatible weighted hands. The [Mint bag collection](https://mint.gg/free-3d-models/collection/bags-and-backpacks) included a briefcase with more triangles than a walker. The [suitcase kit](https://3d.freegameui.net/models/room-suitcase-kit) depicts travel luggage. JP-01 uses original lightweight hand props with fixed grip anchors.

## Verification

    tachi-run --host --cpu --light -- pnpm exec vitest run stations/shared/npc
    tachi-run --host --cpu --light -- pnpm typecheck

Check the ordinary Ikebukuro walk from JR Central 2 toward the east aisle at desktop and phone width. Check a turn and return, foreground clearance, sign visibility, grip, planted feet, a tier crossover and the Shinjuku label masks. The tests verify data and transition behaviour. Whole-scene visual review remains separate.
