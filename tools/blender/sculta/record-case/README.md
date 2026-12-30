# PAL K3 record case

A shallow lit case for the wall beside the narrow door to the upstairs record
shop in the Koenji PAL arcade (K3, option A, art direction of 2026-12-29
12:16 JST). One glance should say "records upstairs": four lit cells, five
original geometric sleeves and one black record half out of its sleeve. It
is not a record wall and not a street stall. Local first version of
2026-12-29 JST. Not placed in any scene, not in a catalog and not classified
yet; the integrator owns classification and the PR.

## Build

Sculta 0.5.1 evaluates [frame.sculta](frame.sculta): the carcass with four
cells, the retaining rails, two wall brackets, two hanging tabs and, on the
full tier, six screw caps. Blender imports that GLB and
[build.py](build.py) adds the lit panels and lamps, the sleeves and the
record, runs the fit checks and exports both tiers.

```sh
tachi-run --light --host --cpu --memory 3g -- blender -b --factory-startup -t 2 \
  --python-exit-code 1 -P tools/blender/sculta/record-case/build.py
```

Output goes to `.qa/pal-k3-case/` (`OUT=<dir>` to change): the two GLBs and
`report.json`. `RENDER=1` adds eight Cycles CPU previews at 800 × 600 and 16 samples; it took
18 minutes under `tachi-run --light`, so start it through `job-run`.
`RENDER=draft` writes the same eight at 400 × 300 and 6 samples in about
three minutes.

Built with Blender 5.3.1 and Sculta 0.5.1. The kiosk in the parent directory
documents Blender 5.2.2 LTS; this case has not been built with it.

## Placement

- Metres. Blender Z-up; in the GLB Y is up and the front faces +Z.
- Origin: on the wall plane (the back face), at the bottom centre of the
  case body. The two brackets hang 75 mm below the origin and the tabs rise
  40 mm above the body.
- Hang the origin 0.85 m above the floor. The upper cells then centre at
  1.5 m and the top of the body is at 1.735 m.
- The body is 1.000 × 0.885 × 0.110 m and stands 110 mm off the wall (113 mm
  with the full tier's screw caps). No collision data is included.
- The cells are open at the front; there is no glass.
- The light is emissive only (`glow`, warm white, strength 1): a rear panel
  per cell and a 22 × 12 mm lamp under each cell's ceiling, behind the
  frame's edge. The GLB carries no light sources, so nothing outside the
  cells is lit.

## Reuse

Checked before modelling, following [asset reuse](../../../../docs/assets/reuse.md):
the Blender catalog, the family index and the two department-store sources
named in the brief. None has a record, a sleeve or a wall case.

- `stations/ikebukuro/scene/depato/gallery-stock.ts`: `spread` (even centres
  along a shelf) sets the sleeve spacing, and `board` (a lit edge 22 × 12 mm
  that stops 30 mm short of each end) gives the lamp its size.
- `stations/ikebukuro/scene/depato/lower-wares.ts`: `wheel` (a disc on edge
  facing the shopper) is the construction of the record. It is rebuilt here
  with 64 segments, a closed back and groove rings; the original has 12
  segments and one open side.

Both are TypeScript scene builders that write straight into a station's
merged geometry, so their code cannot be called from Blender. The numbers
and constructions are carried over by hand.

## Measurements

From `report.json`, 2026-12-29 18:51 JST.

| | Full | Mobile |
| --- | ---: | ---: |
| Size, m (w × h × d) | 1.000 × 1.000 × 0.113 | 1.000 × 1.000 × 0.110 |
| Triangles | 5532 | 640 |
| Vertices | 10398 | 1176 |
| Materials | 11 | 10 |
| Bytes | 291732 | 40256 |
| SHA256 | `0f544a9716922300add00c56bc3494cb5cbed7e55c3330ab36d25ad5e7a2b733` | `c0b2e031695cec9391d7807bc9c2d47adee2e2acb789cacf68cee0d19dffcff1` |

The height includes the brackets and tabs. No textures; every material is a
flat colour. Record 0.300 m, sleeve 0.315 m, label 0.100 m, 0.150 m (half)
of the record outside the sleeve, on both tiers.

- Full: the hero sleeve is two boards and three spine strips, 6.5 mm thick,
  with a pocket open to the right; the record stands in the pocket. 14
  groove rings cut 0.4 mm into the face, label with a cream eye and a
  spindle dot.
- Mobile: solid sleeves, no grooves, no screw caps, fixings in the frame's
  colour. Only the exposed half of the record is built; its cut face lies on
  the sleeve's edge. The teal label and its cream eye stay.

Colours: sleeves cream `d9d0bd`, blue `6f8796`, sage `8a9a82`, plum `7a6672`,
ochre `b9a47a`; prints in those and ink `2b2b30`; label teal `3d7f82`. All
are less saturated than PAL red `c92135`, and none is the orange of the K2
patch. No covers, lettering, shop names, photographs or marks.

## Checks

build.py stops with a non-zero exit when one fails:

- the Sculta carcass has the expected bounds, back on y = 0;
- every sleeve, print, record part and light stays inside its cell and clear
  of the retaining rail;
- no part's box passes through another's (0.1 mm tolerance);
- every part touches the cell or a part that does, so nothing hangs;
- record 0.30 m, label 0.10 m, exactly half the record outside the sleeve.

Limits of these checks: they compare bounding boxes, which is exact for the
boxes and conservative for the round and triangular parts. Prints on the
same sleeve and the label stack on the record are laid out by hand and are
not compared with each other. Sculta reports every frame part watertight.

## Known gaps

- Judged only on CPU previews with a stand-in wall, doorway and 1.7 m
  figure. Not seen in the game, on a phone or under the arcade's lighting.
  This is not release evidence.
- 11 and 10 flat-colour materials mean as many draw calls per case. A
  palette texture or vertex colours would bring that to three.
- No LOD beyond the two tiers, no collision, no catalog entry.
