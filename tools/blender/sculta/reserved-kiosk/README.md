# Reserved-seat module · sample B · 2027-01-01 JST

Local candidate for a single 1.04 m bay. Bottom back centre, metres, glTF +Z toward passenger, +Y up. Place at 0.97 m counter height, replace the existing block face and cladding within the bay. Do not overlay solids. Retain station signage, counters, collision and access locally. The 1.036 × 1.030 × 0.614 m envelope leaves 4 mm per pitch and 6 mm to the specified front limit. Kōenji uses two inserts around the ticket counter.

Reference by observation only [Mister0124, Kōenji](https://commons.wikimedia.org/wiki/File:JR_East_Kōenji_Station_Vending_Machine,_Suginami.jpg). Original shell, artwork and illustrative bilingual interface. No imported photograph, logo, generated image or font file. Dimensions inferred from pilots/koenji/scene/hall.ts, not manufacturer measurements. The ordinary kiosk and funnel do not cover this integrated reserved-seat profile. Variant labels and colours live in atlas.py. Keep UV cell boundaries and tier geometry aligned. Do not modify boarding guidance based on the sample UI.

From this directory on macOS with Pillow 12.3, Hiragino Kaku Gothic W6, Arial Bold, Sculta 0.5.1 and Blender 5.3.1:

```sh
python3 atlas.py
sculta eval --scene --out body.glb housing.sculta
blender -b -t 3 --factory-startup --python-exit-code 1 -P build.py -- full
blender -b -t 3 --factory-startup --python-exit-code 1 -P build.py -- mobile
```

The full run saves master.blend with its image packed. Edit the scripts to regenerate parts before joining. Both outputs and their manifests are in assets/library/reserved-kiosk. Local three.js preview with a neutral counter at 1200×800 and 390×844 in ego-lite only. Check real station placement and the passenger route before rollout.

## B2 · 2027-01-01 JST
Replaces the three identical outlets with separate ticket and change openings, a right service panel and an illustrative IC pad. Controls are illustrative, not a claim about individual machines or payments. Geometry, anchor and atlas cells are shared by the two tiers. The packed master retains separate parts and live bevels before the export join. For a display variant, preserve the 1536px layout and edit only the header, status strip and screen. Never cover keypad cells at x >= 1100 below row 568. Use the base GLBs with the corresponding embedded atlas replaced. The pickup skin is an optional sample.
