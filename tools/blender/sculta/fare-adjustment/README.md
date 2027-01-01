# Fare adjustment / のりこし精算機

Blue Japanese-first or English-first header. The existing ticket insert lacks a freestanding body, return slots and inclined fare controls. Place against the paid-side barrier, clear of gate lanes. Static scenery. Dimensions W × H × D in mm, 630 × 1725 × 620. Origin at floor on rear centreline, +Z toward passenger. Host supplies collision. The graphics material uses a 1536 square atlas (768 mobile). Only the first 425 rows change before downsampling.

On macOS with Pillow and Hiragino, run from this folder

```sh
python3 atlas.py
sculta eval --scene --out body.glb housing.sculta
for tier in full mobile; do blender -b -t 3 --factory-startup --python-exit-code 1 -P build.py -- "$tier"; done
python3 english/make.py
python3 pack.py
```

2027-01-01 JST. ChatGPT Image via image_gen, study.png, top fare, bottom staffed window. Photos https://www.signal.co.jp/wordpress/wp-content/themes/signal_2021/images/products/afc/pdf/13_AX-7.pdf and https://commons.wikimedia.org/wiki/File:JR_East_K%C5%8Denji_Station_Gate,_Suginami_20240122.jpg . Reuse existing station glass, agent, collision and shared equipment loader. Missing shared adjustment cabinet and counter fixtures. Keep blue sloped console, metal window and notices. No source pixels or generated measurements in game.
Make an industrial design reference sheet with two clearly separated horizontal rows, three views in each row (straight-on, 3/4 angle, hands-height detail). Upper row: isolated Japanese fare adjustment machine based on the cabinet in the first reference, tall pale grey metal, blue illuminated のりこし精算 header, recessed inclined touchscreen, two yellow-lipped ticket and cash ports, green indicator lights, cantilever shelf and recessed kick. Lower row: isolated Japanese staffed station window inspired by the left booth in reference 2, straight brushed steel frame, dark graphite 駅員窓口 header, clear glass above grey metal counter, small round speaker grille, tray, blue help button, yellow notice, opening below glass. No people, no advertisements, no branding, no trains, no gates. Photorealistic PBR product studies on pale neutral backgrounds for 3D artists, consistent scale within each family.
