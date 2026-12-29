# PAL K3 · upstairs record shop lightbox and hanging sign

2026-12-29 JST. Source and notes only. Nothing is placed in a scene, no
GLB is committed, and the asset is not yet in a catalog or the
[family index](../../../../docs/assets/reuse.md). The integrator installs
and judges it together with the stair door and the shallow display case.

## Rebuild

Run at the worktree root with native Sculta 0.5.1 and Blender 5.3.1 on
PATH, the versions installed on this Mac. No texture input.

```sh
tachi-run --heavy --host --cpu --est 20m -- blender -b --factory-startup -t 2 --python-exit-code 1 -P tools/blender/sculta/record-sign/build.py
```

The six previews took 16 minutes on efficiency cores. A `--light` run of the
same command hit the 30 minute cap after three frames.

Everything generated stays in the ignored `.qa/pal-k3-sign/`: `full.glb`,
`mobile.glb`, `audit.json`, the strict Sculta solids and reports per tier,
and six CPU Cycles previews (`<tier>-out.png`, `-back.png`, `-near.png`).
Rebuilding overwrites the same named files.

## Reuse check

Checked before modelling, per the 12:16 JST art decision:

- `Signs` and `SignSheet` in `stations/shared/plateau-city/parts.ts` draw
  flat canvas faces with no housing, bracket or base.
- The lit blades in `pilots/koenji/scene/south-pal.ts` are a plain box on two
  rods under the eave with a text face. Their rhythm is kept by hanging this
  sign the same way, from a projecting arm.
- Kit `gteki_sign_totem` and `gteki_sign_totem_dark` (0.6 × 0.3 × 2.2 m
  wayfinding totems), `gteki_sign_blade_*` (arrow themes),
  `gteki_sign_hanging_*` (ceiling drop rods) and `gteki_poster_lightbox_01/04/08`
  (wall-mounted, fixed 2:3 artwork) in `tools/blender/catalog/kit_v0_1.json`.
  None is a 1.2–1.5 m floor lightbox with a tether, a wall-arm sign or a
  shop identity, and their faces are textures rather than a shared graphic.

Gap built here: one shop identity shared by a floor lightbox and a
two-sided projecting sign, with their fixings.

## Design

Coined name NEKOMIZO RECORDS and an original mark: a cream square sleeve
with a teal band and two circles, and a black record half out of its top
with lit grooves and a teal label. The hanging sign shows the whole record
on a lit halo with the name under it, the same on both faces. No photo,
shop logo, cover art, arrow, floor number or opening hours. No orange.
[BE-IN RECORDS on the PAL site](https://www.koenji-pal.jp/shop/038) and the
private K3 reference notes informed only the narrow doorway with a small
upstairs shop sign beside it.

One mesh, two materials, both coloured by the `Palette` vertex colours:
`body` (roughness 0.5) and `glow` (the same plus emissive 1.0, 0.86, 0.62
at strength 1). Two draw calls on both tiers, no textures. Lettering is
Sculta `text3d` geometry.

## Frame and fixings

Blender: Z up, floor Z=0, wall plane Y=0, street toward −Y, lightbox centred
on X=0. In the GLB (Y up) the wall plane is Z=0, the lightbox front faces
+Z and the hanging faces look along −X and +X, toward both walking
directions. Origin is the floor point on the wall behind the lightbox.

- Lightbox: 0.42 × 0.16 × 1.30 m cabinet on a 0.50 × 0.30 m steel base,
  1.37 m to the cap, face 0.2125 m from the wall. Four levelling feet
  touch Z=0 at (±0.21, −0.27) and (±0.21, −0.05). An anti-tip stay runs from
  the cabinet back to a 0.10 × 0.06 m wall plate centred 1.20 m up.
- Hanging sign: 0.076 × 0.46 × 0.46 m panel, underside 2.27 m, on two
  straps under a 30 mm arm reaching 0.668 m from the wall. The arm and a
  diagonal brace meet a 0.09 × 0.34 m wall plate centred 2.70 m up.

`build.py` asserts that the feet sit on the floor, both plates sit on the
wall and each member overlaps the next one in its load path. The GLB has
no collision node.

## Costs

Measured by the build on 2026-12-29 21:59 JST (`.qa/pal-k3-sign/audit.json`).

| GLB | Bytes | Triangles | Materials / primitives | Sculta solids | SHA-256 |
| --- | ---: | ---: | ---: | ---: | --- |
| full | 588,968 | 10,200 | 2 / 2 | 58 | `b3b7ec5553384120240210424d7767a337fa41405352937f273e2307d877dc4c` |
| mobile | 411,124 | 5,952 | 2 / 2 | 49 | `42bf4fb65629c19082749b74978e9446c7865d1bb8e0e05ffab9f7662bf050b0` |

Both tiers span 0.50 m along the wall, 0.668 m out from it and 2.87 m up.
Two builds gave the same bytes. Mobile uses 16-sided discs, two groove rings
per record, three vent slots, no bolts and no cabinet bevel. About half of
its triangles are lettering, which keeps hidden back faces.

## Preview

A dark 0.8 × 2.0 m door opening, centred 0.75 m to the right of the
lightbox, and a 1.7 m figure give scale. Eye height 1.5 m, 20 mm lens,
810 × 1000, 12 samples, CPU. `out` and `back` look from 3.0 m on either
side along the street. `near` is 0.8 m from the sleeve. The build fails
if 0.2 % or more of any frame reaches 250/255 on all channels.

Read on the six frames of this build:

- Both walking directions show the record on the hanging sign with its lit
  halo, rings and teal label, and NEKOMIZO reads the right way round on
  each face. From 3 m the lightbox face is seen at a slant. The sleeve,
  record and the two name lines still read. RECORDS reads only from near.
- No frame clips: peak 0.93 at 3 m and 0.95 near, clipped fraction 0.
  The studio is daylight, so the lit parts look like cream print. How
  they glow under the arcade is not shown here.
- The lightbox is 1.37 m against the 2.0 m door and about half its width.
  It stands clear of the opening.
- The arm, brace, wall plate and both straps are visible at 3 m, and the
  base plate near. The levelling feet under the plate and the anti-tip
  stay behind the cabinet are hidden in all three views. Only the build
  assertions cover them.
- Mobile near shows faceted discs on the record and sleeve circles.

Not checked: the game renderer, a phone, the arcade lighting, and the
view from directly below the hanging sign.
