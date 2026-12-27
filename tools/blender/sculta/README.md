# Rally ticket machines

The [catalog](kiosk.json) selects the existing [ticket_kiosk](../gteki_assets/families/props.py)
with a different coin inlet. The standard kit builds without Sculta. The
Rally game imports only the selected GLB on first use of an away station.
One bank moves with the platform. Each visible primitive is instanced four
times, independent of the individual station roots released after each ride.
The header belongs to the stop and follows its line colour.

## Production profiles · 2026-12-28 JST

Use Blender 5.2.2 LTS and the native Sculta 0.5.1 CLI on PATH. Set BLENDER
to the executable if the system default differs. From the repository root
build into a fresh directory and compare with the committed files. Never
point this single-entry catalog at assets/library. A full build removes
entries missing from the catalog.

```sh
set -eu
out=$(mktemp -d "${TMPDIR:-/tmp}/rally.XXXXXX")
for tier in full mobile; do
  res=512
  if [ "$tier" = mobile ]; then res=256; fi
  tachi-run --light --host --cpu -- env CATALOG=tools/blender/sculta/kiosk.json \
    OUT="$out/$tier" PROFILE="$tier" TEX_RES="$res" ONLY= tools/blender/build.sh build
  cmp "$out/$tier/glb/gteki_ticket_kiosk_funnel.glb" \
    "assets/library/rally/$tier/glb/gteki_ticket_kiosk_funnel.glb"
done
tachi-run --light --host --cpu -- python3 -I tools/blender/sculta/check_kiosk.py
```

For an intentional update regenerate into each dedicated assets/library/rally tier
after reviewing the comparison. Keep its manifest alongside the GLB.
Run the factory's `godot` and `web` commands with the same CATALOG,
PROFILE and OUT per tier. For a studio view use [layout.json](layout.json)
relative to the tier directory with render_preview.py.

| Tier | Kit → Rally bytes | Estimated GPU textures, MiB | Triangles per machine | Primitives per bank |
| --- | ---: | ---: | ---: | ---: |
| Full | 171812 → 148008 | 8.000 → 3.000 | 872 | 17 |
| Mobile | 107924 → 58316 | 5.729 → 0.729 | 314 | 2 |

The reference is one original kit kiosk of the same tier. The old Rally
boxes had no GLB download. [check_kiosk.py](check_kiosk.py) checks the
actual deliveries against that kit asset's download, unique embedded image
and estimated GPU texture costs, plus manifest hashes, texture plans and
the required AO contract. A generic kit budget check alone skips totals for
a different catalog. These limits apply only to the bank. The 91-asset
authoring library remains over its separate budget (35.20/22 MiB full and
8.84/6.2 MiB mobile). Its mobile non-image bytes alone exceed 6.2 MiB.
No authoring budget or canonical kit file changed.

The positive Z kit front is rotated toward negative Z. Recessing the back
230 mm into the 300 mm wall clears the wainscot. Each machine projects at
most 425 mm into the hall. Use the same footprint for the player and camera.
For a visual check enter Rally at Ikebukuro, ride one stop to Higashi-ikebukuro,
take Exit to street and look toward the B1 end wall. Check the four machines,
gold headers, and clear paths between them on both profiles.

## Visual brief

The [Tochigi guide, printed p. 6](https://www.pref.tochigi.lg.jp/h03/town/koukyoukoutsuu/documents/20260617174227.pdf#page=7)
shows the coin pocket beside the bill acceptor.
[Charging an ICOCA card, around 26 s](https://www.youtube.com/watch?v=cUGLVF3MjJE&t=26s)
shows the narrow left throat, long right slope and indicator above it.
The light changes during operation. This study keeps a static amber accent.
No source pixels, text, logos or measured dimensions are used. The 160 mm
width and 650 mm centre height follow the synthetic kit slot. They do not
establish real equipment heights. The original generator (9d48ca43f) also
has a separate beverage machine with a different coin slot.

## Solid preview

With the official MCP inspect patterns and curves and evaluate [coin.sculta](coin.sculta)
with strict and scene enabled. To inspect the same full-detail frame locally:

```sh
sculta eval --strict --no-fs --critique --profile visual --scene \
  --render "$out/frame.png" --size 680 --view quad --out "$out/frame.stl" tools/blender/sculta/coin.sculta
sculta inspect "$out/frame.stl"
```

## Handoff

The CLI generates a single binary STL in a temporary directory. Its millimetres
and local +Z map to metres and Blender -Y. The kit assigns steel, the dark stop
and the indicator, then applies its UVs, baking, material packing, collision,
rights and export. Never place the raw preview GLB in the kit. It lacks the
kit hierarchy, collision and UV sets. Keep the direct Blender path for ordinary
primitives and batch builds. Mobile reduces the frame to 64 faces before import.

## Earlier offline study · 2026-12-28 JST

Base 31fc4dbce, native Sculta 0.5.1, Blender 5.3.1. Original and candidate
were rebuilt with the same exporter, 1024 texture setting and default AO.
These hashes are local comparison evidence. The repository pins Blender 5.2
for shipping byte comparisons.

| Tier | Original → study triangles | Original → study bytes | Visible glTF primitives | Study SHA-256 |
| --- | ---: | ---: | ---: | --- |
| Full | 752 → 872 | 179640 → 190336 | 17 → 17 | eb387a1262609b4d0e7995a9507c52cf94c1be80a3bd8a727aae7f1575bde778 |
| Mobile | 250 → 314 | 110732 → 118376 | 2 → 2 | 5f95839393c438323410a4ca41fdd5adc2ba30ac1be99ceb1ea9d38dffa1ca2c |

- The kit's two similar flat slits were hard to distinguish. In the Cycles
  round-trip, the right pocket and light separate the two at the approach
  camera. Mobile first reached 418 triangles and 125928 bytes. Reducing the
  frame from 168 to 64 triangles retained the left opening and long ramp.
  The outer corners look more angular at the detail camera.
- Both profiles repeated byte-for-byte, passed required AO and per-image
  checks, and loaded in Godot 4.7.2 and Three.js. The Node load test checks
  image headers. Blender re-imports supplied the pixel check. Both mobile
  exports (control and study) warn about multiple texture nodes sharing a sampler.
  Collision position/index bytes matched the corresponding shipping GLBs and
  local controls. Bounds, wall anchor, sockets, light hints and rights matched.
- A separate Blender control built seven rings with the kit's rounded_rect.
  Both frames were watertight with 84 vertices and 168 triangles. Their
  volumes differed by about 0.002%. In seven runs, Sculta process start
  through STL took a median 15.25 ms, GLB 20.29 ms, quad PNG 16.10 ms.
  Inside an already running Blender, mesh creation alone took 0.12 ms median.
  These cover different operations. Full kit builds varied from 77 to 123 s
  for the candidate, including AO and textures. No end-to-end speedup claim.
- This qualifies the optional solid preview and kit handoff. No runtime,
  device frame time, station fit, library publication or art approval is implied.
