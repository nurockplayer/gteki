"""Build the Astra IV body study or add its coat to the local animated scene."""

import argparse
import json
import struct
from pathlib import Path

import numpy as np
from coat import colors
from groom import groom

D = Path(__file__).resolve().parent
SOURCE = D.parents[3] / "assets/library/source/silver-tabby/astra-iv.npz"
OUT = D.parents[1] / "out/silver-tabby"


def read_base(path, vertices, faces):
    # Only the original Astra IV export uses this packed, single-buffer layout.
    with path.open("rb") as f:
        magic, version, total, n, kind = struct.unpack("<4sIII4s", f.read(20))
        if (magic, version, kind) != (b"glTF", 2, b"JSON") or total != path.stat().st_size:
            raise ValueError("Expected the neutral Astra IV GLB")
        d = json.loads(f.read(n))
        size, tag = struct.unpack("<I4s", f.read(8))
        blob = bytearray(size)
        if tag != b"BIN\0" or f.readinto(blob) != size or size + n + 28 != total:
            raise ValueError("Invalid Astra IV binary chunk")

    def accessor(i):
        at = d["accessors"][i]
        view = d["bufferViews"][at["bufferView"]]
        return np.frombuffer(
            blob,
            {5126: "<f4", 5125: "<u4"}[at["componentType"]],
            count=view["byteLength"] // 4,
            offset=view["byteOffset"],
        ).copy()

    if any(node.get("name") == "Mantle" for node in d["nodes"]):
        raise ValueError("This scene already has a coat")
    node = next(node for node in d["nodes"] if node.get("name") == "Rowan")
    body = d["meshes"][node["mesh"]]["primitives"][0]
    if not np.array_equal(faces.ravel(), accessor(body["indices"])) or not np.allclose(
        vertices, accessor(body["attributes"]["POSITION"]).reshape(-1, 3), rtol=0, atol=1e-7
    ):
        raise ValueError("Different body geometry, expected the fitted Astra IV pose")
    return d, blob, body


def export(file, a, pigment, hair, base):
    def add(v, typ=5126):
        b = np.ascontiguousarray(v, dtype={5126: "<f4", 5125: "<u4", 5123: "<u2"}[typ])
        assert np.isfinite(b).all() and len(blob) % 4 == 0
        at = {
            "bufferView": len(d["bufferViews"]),
            "componentType": typ,
            "count": len(b),
            "type": "SCALAR" if b.ndim == 1 else "VEC" + str(b.shape[1]),
        }
        if typ == 5123:
            at["normalized"] = True
        else:
            at.update(min=np.atleast_1d(b.min(0)).tolist(), max=np.atleast_1d(b.max(0)).tolist())
        d["accessors"].append(at)
        d["bufferViews"].append(
            {
                "buffer": 0,
                "byteOffset": len(blob),
                "byteLength": b.nbytes,
                "target": 34963 if b.ndim == 1 else 34962,
            }
        )
        blob.extend(b.tobytes())
        return len(d["accessors"]) - 1

    def palette(rgb):
        srgb = rgb / 255.0
        c = np.where(srgb > 0.04045, ((srgb + 0.055) / 1.055) ** 2.4, srgb / 12.92)
        return add(np.rint(np.c_[c, np.ones(len(c), "f")] * 65535), 5123)

    def gl(v):
        return v[:, [0, 2, 1]] * np.array([1, 1, -1], "f")

    def rest(v):
        return gl(v - [0, 240, 0]) * 0.001

    if base:
        d, blob, body = read_base(base, rest(a["v"]), a["f"])
    else:
        # A clean checkout can inspect the torso, paws and tail on their own.
        blob = bytearray()
        d = {
            "asset": {"version": "2.0"},
            "scene": 0,
            "scenes": [{"nodes": [0]}],
            "nodes": [{"name": "Rowan", "mesh": 0}],
            "buffers": [{}],
            "bufferViews": [],
            "accessors": [],
            "materials": [{"pbrMetallicRoughness": {"roughnessFactor": 0.89, "metallicFactor": 0.0}}],
        }
        body = {
            "attributes": {"POSITION": add(rest(a["v"])), "NORMAL": add(gl(a["n"]))},
            "indices": add(a["f"].ravel(), 5125),
            "material": 0,
        }
        d["meshes"] = [{"name": "Rowan", "primitives": [body]}]
    body["attributes"]["COLOR_0"] = palette(pigment)
    stone = d["materials"][body["material"]]
    stone["name"] = "Silver undercoat"
    stone["pbrMetallicRoughness"]["baseColorFactor"] = [1.0, 1.0, 1.0, 1.0]
    r = hair["v"].reshape(-1, 5, 3)[:, :2].mean(1)
    v = np.einsum("ijk,ij->ik", a["v"][a["f"][hair["triangle"]]], hair["weights"])
    assert abs(np.linalg.norm(r - v, axis=1) - 0.12).max() < 0.001
    att = {"POSITION": add(rest(hair["v"])), "NORMAL": add(gl(hair["n"])), "COLOR_0": palette(hair["c"])}
    pr = {"attributes": att, "indices": add(hair["f"].ravel(), 5125), "material": len(d["materials"])}
    d["materials"].append(
        {
            "name": "Silver guard hairs",
            "doubleSided": True,
            "pbrMetallicRoughness": {"roughnessFactor": 0.94, "metallicFactor": 0.0},
        }
    )
    d["scenes"][0]["nodes"].append(len(d["nodes"]))
    d["nodes"].append({"name": "Mantle", "mesh": len(d["meshes"])})
    d["meshes"].append({"name": "Mantle", "primitives": [pr]})
    d["asset"]["generator"] = "GTEki / Astra IV / Silver classic tabby"
    d["buffers"][0]["byteLength"] = len(blob)
    text = json.dumps(d, separators=(",", ":")).encode()
    text += b" " * (-len(text) % 4)
    with file.open("wb") as f:
        f.write(struct.pack("<4sIII4s", b"glTF", 2, 28 + len(text) + len(blob), len(text), b"JSON"))
        f.write(text)
        f.write(struct.pack("<I4s", len(blob), b"BIN\0"))
        f.write(blob)
    assert file.stat().st_size == 28 + len(text) + len(blob)
    print(file, file.stat().st_size, "bytes")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--base-glb", type=Path, help="Optional local neutral astra4.glb with Birch and its animation"
    )
    parser.add_argument("--out", type=Path, default=OUT)
    args = parser.parse_args()
    args.out.mkdir(parents=True, exist_ok=True)
    output = args.out / ("Astra-IV-Silver.glb" if args.base_glb else "Astra-IV-Coat.glb")
    if args.base_glb and args.base_glb.resolve() == output.resolve():
        parser.error("Choose an output directory separate from the input")
    with np.load(SOURCE) as mesh:
        a = {key: mesh[key] for key in ("v", "f", "n", "head")}
    pigment = colors(a["v"])
    hair = groom(a["v"], a["f"], a["n"], a["head"])
    export(output, a, pigment, hair, args.base_glb)
    np.save(args.out / "color.npy", pigment)
    np.savez(args.out / "groom.npz", **hair)


if __name__ == "__main__":
    main()
