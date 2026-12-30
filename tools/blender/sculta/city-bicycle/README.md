# city-bicycle — gteki_city_bicycle (full and mobile)

Parked Japanese city bicycle (ママチャリ) on its two-legged stand, for street
placement (issue #2527). Two tiers share the origin, axis, size, materials and
per-copy frame colour: `full` (≤ 6000 triangles, ≤ 120 KiB) and `mobile`
(≤ 2800 triangles, ≤ 64 KiB), selected by quality tier like the vintage rack.
Shipped copies live under `assets/library/city-bicycle/{full,mobile}/`.

## References (public pages, ordinary requests, nothing stored in the repo)

Looked at on 2026-12-30 (JST) via Wikimedia Commons:

- https://commons.wikimedia.org/wiki/File:City_bike_1.jpg — silver step-through
  side: double curved down tubes, full chain cover with round chainring boss,
  chrome wire basket, front/rear mudguards, rear carrier, two-leg stand.
- https://commons.wikimedia.org/wiki/File:City_bike_2.jpg — front quarter:
  wire basket, mudguard, chain cover, front caliper, stand.
- https://commons.wikimedia.org/wiki/File:Japanese_CityCycle_BasicType.jpg —
  black mamachari front quarter, parked on a street.
- https://commons.wikimedia.org/wiki/File:Momo_chari_at_Okayama_sta.jpg — row of
  parked rental bikes (spacing, yaw and colour variety for the six-in-a-row view).

## Dimensions taken

Manufacturer specs for 26-inch mamachari, matched by the brief and the build:

| measure | real range | model |
| --- | --- | --- |
| length | 1730–1840 mm | 1.848 m (basket front to rear mudguard) |
| width | 550–595 mm | 0.571 m (grip to grip) |
| handlebar height | 970–1080 mm | 1.054 m |
| wheels | 26 × 1-3/8 (660 mm) | outer diameter 0.660 m, tyre section 48 mm |
| wheelbase | 1050–1100 mm | 1.100 m |
| crank | 165 mm | 165 mm |

Origin on the ground under the wheelbase middle, front toward glTF +Z (Blender
−Y), Y up; tyres and stand feet touch Z = 0. Bounds in `.qa/bicycle/audit.json`.

## Build

```
blender -b --factory-startup -t 2 --python-exit-code 1 \
  -P tools/blender/sculta/city-bicycle/build.py
```

`BICYCLE_PREVIEW=1` renders half size at 6 samples; `BICYCLE_NORENDER=1`
skips rendering and only writes the two GLBs and `audit.json`. The build writes
`.qa/bicycle/` (git-ignored): `full.glb`, `mobile.glb`, `audit.json`,
`solids*.obj`, `solids*.txt`, panel PNGs, `sheet.jpg` (full only, 1900 px wide:
side, front quarter, rear quarter, wheel+basket close-up, row of six) and
`sheet2.jpg` (1900 px wide: full and mobile beside each other, side and front
quarter at 1.5 m and 6 m, and the row of six in each tier) and `sheet3.jpg`
(1900 px wide: mobile side and front quarter at 1.5 m and the row of six, beside
the full version). It asserts budgets
per tier (full ≤ 6000 triangles and ≤ 120 KiB; mobile ≤ 2800 triangles and
≤ 64 KiB), matching bounds between tiers, the ground contact and the Sculta
strict checks `WT=ok NM=0 B=0` for every solid.

| GLB | Bytes | Triangles | Primitives (parts / frame) | Width × length × height (m) |
| --- | ---: | ---: | ---: | --- |
| full | 117,620 | 5,420 | 2 (4532 / 888) | 0.5712 × 1.8475 × 1.0539 |
| mobile | 61,156 | 2,468 | 2 (1844 / 624) | 0.5698 × 1.8483 × 1.0539 |

Mobile thins the detail so nothing flickers on a phone: 8 spokes per wheel
(3.8 mm radius rods) instead of 28, an 8-vertical basket with one rim and two
mid rings, 6 thicker carrier wires, 28-segment tyres and rims, 10/11-segment
mudguards on the full 8-point profile, step-through frame tubes sampled at 5
points and 4-point fork blades, single-rod brake levers and no flanges, axles,
chain boss, pedal axles, bell base, lamp arm, stem clamp, chain stays, stand
pivot or carrier tubes.

- `hardware.py` — Sculta solids (wheels, frame, fork, handlebar, grips, saddle,
  chain cover, cranks, pedals, lamp, bell, reflector, carrier tubes, stand).
- `wires.py` — closed 3/4-sided Python prisms: spokes, mudguards, fender stays,
  basket, brake levers/caliper, carrier platform wires.
- `build.py` — Blender assembly, materials, GLB export and post-processing,
  audit, Cycles studio panels, sheet composition with ImageMagick.

## Materials and per-copy frame colour

Two materials only:

- `bike_frame` — white vertex colour × `baseColorFactor` mid silver grey
  `#8d9499` (metallic 0.35, roughness 0.30). Covers frame tubes, fork,
  mudguards and chain cover. The frame is its own primitive (888 triangles full,
  624 mobile, material `bike_frame`), so a copy is recoloured without another
  file: set the material colour per copy, or for an `InstancedMesh` set
  `material.color` to white and pass absolute colours through `setColorAt`
  (the frame's vertex colour is white, so `instanceColor` is the whole frame
  colour).
- `bike_parts` — vertex colours (`COLOR_0`, normalised u8 RGBA), metallic 0.35,
  roughness 0.42: tyres, rims, hubs, spokes, handlebar, grips, saddle, basket,
  carrier, stand, cranks, pedals, lamp, lens, bell, red reflector. Bare metal
  is mid silver grey (`#868d92`–`#a9b0b4`, darker than the pale paving) so the
  frame and hardware still read in daylight.

GLB post-processing: frame `baseColorFactor` patched to the silver default;
`COLOR_0` compressed to normalised u8 VEC4 and `NORMAL` to normalised i8 VEC3
(both core glTF 2.0), which brings the full file from 142 KB to 117 KB and
the mobile export to 61 KB.

## Row of six

Positions 0.78 m apart, yaw −7°..+8°, frame colours silver, black, dark blue,
red, silver, dark blue (silver `#8d9499`, black `#1b1c1e`, dark blue `#1f3a5f`,
red `#a8231d`). The same row runs on both tiers in `sheet2.jpg` and
`sheet3.jpg`.
