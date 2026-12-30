# 高円寺「月と魚」短暖簾と提灯

2026-12-30 JST. One original neighborhood pub entrance. Short indigo curtains, dyed cream fish and moon, hand-drawn 居酒屋 and vermilion round stamp. A red ribbed paper lantern on the approach side, dark end caps, brass fittings and a timber rod. No reference images, typefaces, operator identity or actual shop logos in either GLB.

## Reuse and scale

Adapt the four-panel rhythm and width of stations/shared/plateau-city/parts.ts (dining), the long lantern profile of stations/ikebukuro/scene/depato/gallery-screen.ts (neck .55 and belly .5), and the lower/upper shade falloff of seibuRetailWalk.ts. Those pieces are flat distant fabric, a display behind glazing, and an indoor pendant. A close-up doorway needs a player-height opening, both cloth faces, stitching, visible suspension, street-facing lettering and a side silhouette when approached along the arcade. The Blender catalog, family index, inventory, other station scenes and shared GLB manifests had no street lantern and split curtain for this use. Keep placement, wall and collisions with the shop. Reuse the PAL record-case Sculta → Blender → full and mobile catalog workflow. Hardware in metres. The new component is a model for the original illustrative interior. Inspection targets are at most 11,000 and 4,600 triangles, 0.65 and 0.32 MB per tier respectively, and at least 1.88 m clear at the centre.

Storefront proportions only, consulted 2026-12-30 JST. [Blue noren and light at the top rail](https://tabelog.com/tokyo/A1319/A131904/13243926/dtlphotolst/4/smp2/) and [red lantern offset from the opening](https://tabelog.com/tokyo/A1319/A131904/13125337/). [Size reference](https://www.order-chochin.com/detail/size.html). The stylised prop is not a particular commercial size.

## Reproduction and placement

Run from the project root. The tools are ImageMagick 7, Sculta 0.5.1 and Blender 5.3.1. The two SVG files contain original paths. No font files are needed. Both commands use the same output directory, by default `.qa/pal-k7-noren`. Set `OUT` on both commands to change it. Set `BLEND=1` on the second command to also save working files.

```sh
tachi-run --light --host --cpu --memory 768m -- sh tools/blender/sculta/pub-noren/prints.sh
tachi-run --light --host --cpu --memory 2048m -- blender -b --factory-startup -t 2 --python-exit-code 1 -P tools/blender/sculta/pub-noren/build.py
```

The two `gteki_pub_noren-<tier>.glb` files contain all print textures. `report.json` records the actual bounds, clearances, counts and checksums. Each version uses six material groups, no light or collision nodes. The top fasteners and both ends of the rod intentionally intersect at their joints.

The origin is the foot of the doorway at the centre of its rear mounting surface. In the game the front faces +Z. Place once at (-23.5, 0, 67.1) with yaw −π/2 on the east side of LOOK. The lantern hangs on the north pier. The opening is 1.60 m wide. Cloth clears the floor by 1.925 m. The shop supplies its floor and wall collisions, including both piers. The hardware sits outside the clear opening or over the player's head.
