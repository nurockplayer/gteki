# Local tickets · 2027-01-01 JST

Kōenji ticket bank, illustrative. The existing gteki_ticket_kiosk and Rally funnel are freestanding, with a different screen and no service plate above the sloped face. Adapt the B2 bevel, panel, printed atlas and funnel construction to a narrower insert with two cutouts. Retain 620 mm pitch and the existing counter and collider. Back-bottom centre, +Z forward, Y up. Body 500 × 1010 × 603 mm. Mount at 973 mm. Original static interface. No ticketing functionality or factual fare claims.

Reference [Mister0124, 2024-01-22, CC BY-SA 4.0](https://commons.wikimedia.org/wiki/File:JR_East_Kōenji_Station_Vending_Machine,_Suginami.jpg), [JR East](https://www.jreast.co.jp/press/2018/tokyo/20190326_t01.pdf#page=3). ChatGPT Image study used for finishes only, discarded duplicate keypad and generated text. No reference pixels in runtime assets.

Use macOS, Pillow, Hiragino W6 and Arial Bold, Sculta 0.5.1 and Blender 5.3.1 here.

```sh
python3 atlas.py
sculta eval --scene --out body.glb housing.sculta
for tier in full mobile; do
  blender -b -t 3 --factory-startup --python-exit-code 1 -P build.py -- "$tier"
done
python3 variants/make.py
python3 pack.py
```

Full atlas 1536 square. Change only the first 1024 columns (header above row 768, UI below). Keep the hardware labels and geometry fixed. Downsample the entire sheet to 768 square for mobile.
2027-01-01 JST · ChatGPT Image / image_gen · reference only · source Mister0124, https://commons.wikimedia.org/wiki/File:JR_East_Kōenji_Station_Vending_Machine,_Suginami.jpg (see original license). Cross-check https://www.jreast.co.jp/press/2018/tokyo/20190326_t01.pdf#page=3
Produce a photorealistic industrial finish reference sheet for the SMALL ordinary railway ticket machines at RIGHT of the attached Koenji photo, not the left reserved machine or ATM. Three aligned photographic studies in one landscape frame: large straight-on elevation of one complete counter-mounted narrow ivory green-header きっぷ Tickets machine, oblique close-up of same angled touchscreen console with coin bowl, yellow edged ticket outlet, brushed metal change tray and payment controls, and right-hand view of pink チャージ Charge and black header alternatives side by side. Use the source photo as authoritative layout, keep its narrow sloped console and upper green fascia separate from overhead map. Real Japan station fluorescent soft light, restrained wear, neutral white balance. No logos, no people, no diagram labels, no watermarks, no fantasy features. Finish study only.
Accept green/pink/black group rhythm, satin ivory shell, charcoal glass and yellow outlet contrast. Ignore duplicated keypads, generated lettering, implied functions and changed proportions. Use actual 620 mm pitch, 970 mm counter. Static artwork only.
