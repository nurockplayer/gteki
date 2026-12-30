# city-bicycle — gteki_city_bicycle (full, step 1)

Parked Japanese city bicycle (ママチャリ) on its two-legged stand, for street
placement (issue #2527). Step 1 delivers the full version and the QA sheet;
mobile, manifest, catalog row and the reuse.md line follow the lead's yes.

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

`BICYCLE_PREVIEW=1` renders half size at 6 samples. The build writes
`.qa/bicycle/` (git-ignored): `full.glb`, `audit.json`, `solids.obj`,
`solids.txt`, panel PNGs and `sheet.jpg` (1900 px wide: side, front quarter,
rear quarter, wheel+basket close-up at 1.5 m and 0.95 m camera height, row of
six). It asserts budgets (≤ 6000 triangles, ≤ 120 KiB, 2 materials), the
ground contact and the Sculta strict checks `WT=ok NM=0 B=0` for every solid.

- `hardware.py` — Sculta solids (wheels, frame, fork, handlebar, grips, saddle,
  chain cover, cranks, pedals, lamp, bell, reflector, carrier tubes, stand).
- `wires.py` — closed 3/4-sided Python prisms: spokes, mudguards, fender stays,
  basket, brake levers/caliper, carrier platform wires.
- `build.py` — Blender assembly, materials, GLB export and post-processing,
  audit, Cycles studio panels, sheet composition with ImageMagick.

## Materials and per-copy frame colour

Two materials only:

- `bike_frame` — white vertex colour × `baseColorFactor` silver `#b4b9bd`
  (metallic 0.35, roughness 0.30). Covers frame tubes, fork, mudguards and
  chain cover. The frame is its own primitive (888 triangles, material
  `bike_frame`), so a copy is recoloured without another file: set the
  material colour per copy, or for an `InstancedMesh` set `material.color`
  to white and pass absolute colours through `setColorAt` (the frame's
  vertex colour is white, so `instanceColor` is the whole frame colour).
- `bike_parts` — vertex colours (`COLOR_0`, normalised u8 RGBA), metallic 0.35,
  roughness 0.42: tyres, rims, hubs, spokes, handlebar, grips, saddle, basket,
  carrier, stand, cranks, pedals, lamp, lens, bell, red reflector.

GLB post-processing: frame `baseColorFactor` patched to the silver default;
`COLOR_0` compressed to normalised u8 VEC4 and `NORMAL` to normalised i8 VEC3
(both core glTF 2.0), which brings the file from 142 KB to 106 KB.

## Row of six

Positions 0.78 m apart, yaw −7°..+8°, frame colours silver, black, dark blue,
red, silver, dark blue (silver `#b4b9bd`, black `#1b1c1e`, dark blue `#1f3a5f`,
red `#a8231d`).
