# Astra IV silver tabby coat

![Astra IV flank and shoulder markings](../../../../docs/assets/img/astra-iv-silver-coat.jpg)

This is an offline character study. It leaves the in-game cat and avatar bundle unchanged.
The body has no locomotion rig or game LODs.

## Build the body and fur

From the repository root, run the following with Python 3.12 and uv. The numerical
dependencies are isolated from Blender's Python.

```sh
uv run --no-project --python 3.12 --with numpy==2.5.5 --with scipy==1.18.1 tools/blender/character/silver_tabby/build.py
```

Open `tools/blender/out/silver-tabby/Astra-IV-Coat.glb` in Blender or a glTF viewer.
It contains two meshes. Hide `Mantle` to inspect the markings on `Rowan` alone.
The reference build has 387,484 body triangles and 192,548 tapered tufts
(577,644 triangles). Pass `--out DIR` for a different output directory.

The [fitted Astra IV body](../../../../assets/library/source/silver-tabby/astra-iv.npz)
is the original GTEki procedural sculpt after collar fitting. It stores body positions
`v` in millimetres (+Y toward the tail, +Z up), normals `n`, triangle indices `f` and
a 4×4 placement matrix `head` for the collar area. Vertex order matters for the groom.
The source mesh and detail render are credited to GTEki contributors under CC BY 4.0.

- `coat.py` paints the shoulder, flank and dorsal strokes in surface coordinates.
  Tail rings use distance along the curved tail. The GLB stores linear vertex colours.
- `groom.py` follows the coat direction over the shoulders, chest, legs and tail.
  It saves triangle IDs and barycentric weights for each root in `groom.npz`.
- `build.py` writes the GLB and the intermediate `color.npy` and `groom.npz` files.

## Optional local Birch assembly

The separate Birch head started from a Hunyuan3D-2mini reconstruction. Keep the head,
its source scene and the assembled output local given the [territorial restrictions
in the model licence](https://huggingface.co/tencent/Hunyuan3D-2mini/blob/main/LICENSE#L182).
The default build needs none of these files.

With the original neutral Astra IV scene, append `--base-glb /path/to/astra4.glb` to
the build command. This writes `Astra-IV-Silver.glb` while retaining the existing head,
collar and animation tracks. The input must use the original fitted geometry and packed
buffer layout. To apply the same colours and fur to the neutral Blender master, run
this after building to the default output directory (tested with Blender 5.3.1).

```sh
blender --background --factory-startup --disable-autoexec --python-exit-code 1 /path/to/astra4.blend -P tools/blender/character/silver_tabby/apply_blender.py
```

The coloured copy is written to `tools/blender/out/silver-tabby/Astra-IV-Silver.blend`.
