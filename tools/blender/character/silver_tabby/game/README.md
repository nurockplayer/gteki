# Game cat

These scripts rebuild `apps/web/public/avatars/cat.glb`, the protagonist, from its painted mesh. From the repository root, with uv:

```sh
uv run --no-project --python 3.12 --with numpy==2.5.5 --with scipy==1.18.1 --with pillow==13.0.0 --with mozjpeg-lossless-optimization==1.3.3 tools/blender/character/silver_tabby/game/build.py
```

It takes about 20 seconds and writes `cat.glb` and `cat-motion-preview.html` to `tools/blender/out/silver-tabby/game/`. With these versions `cat.glb` is byte-identical to the shipped file. Pass a folder to write somewhere else; the intermediate files (`cat.npz`, `clips.npz` and so on) go there too and replace files of the same name. The inputs are read in place and never copied.

| To change | Edit |
|---|---|
| Joint places | `bones.py` |
| Walk, trot, run, turns | `gaits.py`, `build_gaits.py` |
| Sitting, idle | `sit_motion.py`, `sit_clips.py` |
| Triangle budget and where detail stays | `reduce_mesh.py` |
| Fullness of the thigh and the back of the haunch | `round_haunch.py` |
| How far haunch and shoulder skin follow the legs | `join_legs.py` |
| Mouth opening | `add_jaw.py` |
| File size: JPEG quality, motion error in mm | the last line of `build.py`, `encode_glb.py` |
| Preview page text and languages | `preview.html` |

After a change, copy `cat.glb` over the shipped file and update `sha256`, `bytes` and `texture_bytes` in `cat.provenance.json`.

## Inputs

They live in `assets/library/source/silver-tabby/game/`:

- `mesh.npz`, `mesh-weights.npz`: the cat before the last triangle reduction, with texture coordinates and skin weights for 30 joints.
- `coat.png`: the painted 1024 px coat.
- `mouth.npy`: the line of the lips.
- `skeleton.npz`: joint names, parents and bind frames of the earlier cat, adapted from the Fripouille model (CC BY 4.0, see `NOTICE`).

The sculpting and painting steps before `mesh.npz` and `coat.png` are not here, so changing the head shape or repainting the coat starts from these files.
