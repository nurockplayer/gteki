# Ticket machine coin inlet · offline study

Use Sculta for a quick solid preview before committing to a kit build.
This [study catalog](kiosk.json) selects the existing [ticket_kiosk](../gteki_assets/families/props.py)
with one front detail changed. It has no station placement. The standard kit
continues to build without Sculta. See [#2325](https://github.com/nurockplayer/gteki/issues/2325)
and [#2524](https://github.com/nurockplayer/gteki/issues/2524).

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

## Rebuild from the repository root

Use the native Sculta 0.5.1 CLI on PATH. With the official MCP, inspect
`patterns` and `curves`, then evaluate [coin.sculta](coin.sculta) in a clean
session with strict and scene enabled. The CLI below is the reproducible path.
Use a fresh directory. A full catalog build prunes assets missing from that
catalog, so always keep OUT away from the shipping library.

```sh
set -eu
study="$PWD/tools/blender/sculta"
out=$(mktemp -d "${TMPDIR:-/tmp}/kiosk.XXXXXX")
echo "$out"
sculta eval --strict --no-fs --critique --profile visual --scene \
  --render "$out/frame.png" --size 680 --view quad --out "$out/frame.stl" "$study/coin.sculta"
sculta inspect "$out/frame.stl"
for tier in full mobile; do
  for pass in 1 2; do
    dest="$out/$tier$pass"
    tachi-run --light --host --cpu -- env PROFILE="$tier" OUT="$dest" \
      CATALOG="$study/kiosk.json" ONLY= tools/blender/build.sh build
    tachi-run --light --host --cpu -- python3 -I tools/blender/validate_glb.py \
      --require-occlusion "$dest"/glb/*.glb
  done
  cmp "$out/${tier}1/glb/gteki_ticket_kiosk_funnel.glb" "$out/${tier}2/glb/gteki_ticket_kiosk_funnel.glb"
done
```

For each profile, use the same OUT and CATALOG with the factory's
`validate`, `godot` and `web` commands. The last uses the preview's pinned
pnpm and frozen lockfile. Inspect manifest.json and the two shots.
The [layout](layout.json) is relative to the generated library.
For the original, change the filename to gteki_ticket_kiosk.glb and use the
same cameras in assets/library or assets/library/mobile.

```sh
preview="$PWD/tools/blender/render_preview.py"
for tier in full mobile; do
  (cd "$out/${tier}1"
   for shot in approach detail; do
     case "$shot" in approach) res=420x650 ;; detail) res=620x350 ;; esac
     blender -b --factory-startup --python-exit-code 1 -P "$preview" -- \
       --layout "$study/layout.json" --camera "$shot" --engine cycles \
       --samples 8 --res "$res" --out "$shot.png"
   done)
done
```

## Handoff

The CLI generates a single binary STL in a temporary directory. Its millimetres
and local +Z map to metres and Blender -Y. The kit assigns steel, the dark stop
and the indicator, then applies its UVs, baking, material packing, collision,
rights and export. Never place the raw preview GLB in the kit. It lacks the
kit hierarchy, collision and UV sets. Keep the direct Blender path for ordinary
primitives and batch builds. Reassess mobile cost before any runtime adoption.

## Observations · 2026-12-28 JST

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
