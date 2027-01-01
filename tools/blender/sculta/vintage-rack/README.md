# PAL turn · rolling vintage rack

2026-12-29 JST. Run at the worktree root with native Sculta 0.5.1 and
Blender 5.3.1 on PATH. The kit's pinned Blender 5.2.2 was unavailable.
No catalog build or texture input.

## In game

`pilots/koenji/gteki/scene.ts` loads one tier for the eastern rack of the
PAL turn: `assets/library/vintage-rack/full` on high, `mobile` on low. Each
tier has `glb/gteki_vintage_rack.glb`, a byte copy of the reviewed export from
dfaaa3d2c, and a `manifest.json` with its SHA-256, size and licence (CC BY 4.0,
GTEki contributors). Placement is (−23.54, 0, 29.3) with yaw −π/2. The GLBs
have no `COL_` node. The only collider is the K1 box in
`pilots/koenji/scene/south-pal.ts`.

## Rebuild

```sh
tachi-run --light --host --cpu --memory 3g -- blender -b --factory-startup -t 2 --python-exit-code 1 -P tools/blender/sculta/vintage-rack/build.py
```

All generated files stay in this tree's ignored `.qa/pal-k2/`. Rebuilding
writes the same named files and never clears a directory. `hardware.py`
generates strict Sculta solids (OBJ and reports per tier). `cloth.py` shapes
the garments and repair in Blender. `build.py` exports `full.glb` and
`mobile.glb` with vertex colours, records costs and contacts in `audit.json`,
then renders each at near and street distance in CPU Cycles. The
`k1-local-reproduction-*.png` pair reproduces the first PAL rack's boxes,
pins, palette and seeded heights locally for comparison only.

| GLB | Bytes | Triangles | Materials / primitives | Length × depth × height (m) | Lowest hem (m) |
| --- | ---: | ---: | ---: | --- | ---: |
| full | 667,616 | 18,228 | 3 / 3 | 1.5400 × 0.6359 × 1.501 | 0.2945 |
| mobile | 454,580 | 10,224 | 3 / 3 | 1.5400 × 0.6328 × 1.501 | 0.2947 |

Both use 50 closed Sculta source solids. The 32 mm rail runs at 1.48 m.
All eleven hook crowns touch the rail and all four tyres touch the floor
to the measured precision of 0.001 mm. Mesh checks cover edge continuity
and zero-area triangles. They do not test collisions between sewn layers.
Sleeves extend beyond the 0.62 m base depth by up to 16 mm in total.
The work coat measures 0.757 m from the high shoulder to the lowest
point of the hem in both tiers. The chrome end faces sit 2 mm inside
the rolled rim.

Metres, floor centre, long axis X, negative X end toward the approaching
player, Y up in glTF. Position the coat end north for the eastern rack.
The left upright moves inboard to clear the coat. The original K1 collision
envelope is unchanged.

Adapted from `pilots/koenji/scene/south-pal.ts` at 3892174a3 and
`stations/ikebukuro/scene/depato/gallery-stock.ts`. [Street hardware](https://machiteku.com/wp-content/uploads/koenjipal_sub3.jpg),
[STEP AHEAD entrance](https://www.koenji-pal.jp/shop/037),
[TREFAC hanging coat, frames 01–03](https://www.trefac.jp/store/3081001673162452/c4675039/)
and [Creema pocket repairs](https://www.creema.jp/item/14819933/detail)
informed proportions and construction only. Original colour blocking,
stitches and geometry. No photo, logo or label in the asset.

The installed build was compared on desktop and a simulated phone, and
[accepted by the art director](https://github.com/nurockplayer/gteki/pull/2734#issuecomment-8180991870), on 2026-12-29 JST.
Not tried on a physical phone.
