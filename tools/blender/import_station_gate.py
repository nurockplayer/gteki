"""Bake the CC0 Japanese gate into the existing two-aisle kit footprint (Python + Pillow)."""
import hashlib
import io
import json
from pathlib import Path
import struct
import sys

from PIL import Image, ImageDraw

library = Path(__file__).resolve().parents[2] / "assets/library"
dest = library / "jp-station"
source = next(item for item in json.loads((dest / "catalog.json").read_text())["models"]
              if item["id"] == "town-station-ticket-gate-kit")


class Glb:
    """The two pinned inputs use tightly packed, uncompressed primitives."""
    def __init__(self, path, expected=None):
        data = Path(path).read_bytes()
        if expected and hashlib.sha256(data).hexdigest() != expected:
            raise ValueError("Gate kit does not match the catalog")
        length = struct.unpack_from("<I", data, 12)[0]
        self.doc = json.loads(data[20:20 + length])
        self.bin = data[28 + length:]

    def view(self, i):
        view = self.doc["bufferViews"][i]
        start = view.get("byteOffset", 0)
        return self.bin[start:start + view["byteLength"]]

    def attribute(self, i, fmt):
        a = self.doc["accessors"][i]
        rows = list(struct.iter_unpack("<" + fmt, self.view(a["bufferView"])))
        assert len(rows) == a["count"]
        return rows


kit = Glb(sys.argv[1], source["sha256"])
base = Glb(library / "glb/gteki_gate_array_2.glb")
# Preserve the reader and arrow UVs. The remaining strip holds a dot-matrix IC
# legend and flat swatches, keeping the whole bank on one small sRGB atlas.
face = Image.open(io.BytesIO(kit.view(kit.doc["images"][0]["bufferView"]))).convert("RGB")
atlas = Image.new("RGB", (1024, 512), "#10141a")
atlas.paste(face.resize((680, 272), Image.Resampling.LANCZOS))
draw = ImageDraw.Draw(atlas)
for y, row in enumerate(["11110011110", "01100110011", "01100110000", "01100110000",
                         "01100110000", "01100110011", "11110011110"]):
    for x, bit in enumerate(row):
        if bit == "1":
            cx, cy = 706 + x * 16, 86 + y * 16
            draw.ellipse((cx, cy, cx + 13, cy + 13), fill="#ff9b21")
# Project one face onto each curved nose. Brushed returns frame the green
# insert. The small caution badge has no operator mark or invented lane number.
draw.rectangle((904, 0, 1023, 511), fill="#b9bfbc")
draw.rounded_rectangle((916, 17, 1011, 485), 10, fill="#535b55")
draw.rounded_rectangle((918, 19, 1009, 483), 9, fill="#79c63b")
draw.rectangle((918, 166, 1009, 168), fill="#478128")
draw.rectangle((935, 275, 992, 317), fill="#24292d")
draw.rectangle((937, 277, 990, 312), fill="#efc538")
draw.polygon([(963, 280), (951, 307), (975, 307)], fill="#292c2a")
draw.line((963, 288, 963, 298), fill="#efc538", width=3)
draw.rectangle((962, 301, 964, 303), fill="#efc538")
swatches = ["#626160", "#c3c6c4", "#a4aaa8", "#24292d", "#101419", "#4f5456",
            "#73be38", "#159745", "#f3c432"]
for i, color in enumerate(swatches):
    draw.rectangle((i * 100, 312, i * 100 + 99, 511), fill=color)

# Colours are per physical part. Read the bank from each approaching passenger.
def surface(part, side):
    if part == "floor":
        return 1, 0
    if part.endswith("DirectionArtwork"):
        # The right end is mounted backwards. The graph uses the same aisle in
        # both directions, so its right-hand arrow changes cabinets on return.
        outside = part.startswith("Front") != (side == 1)
        faces = ("contactless", "display", "ic") if outside else ("display", "ic", "contactless")
        return 2, faces[side + 1]
    if part.endswith(("ReaderPad", "StatusArtwork")):
        return 2, "display"
    if part.endswith("Nose"):
        return 1, "nose"
    if part.endswith("PocketBack"):
        return 1, 7
    if part.endswith(("TicketRim", "TicketFunnel")):
        return 1, 8
    if part.endswith(("SideSkin", "PlainSide", "Body", "ServicePanel", "PocketLips")):
        return 0, 2 if part.endswith("ServicePanel") else 1
    if part.endswith(("Plinth", "Deck", "ReaderHood")):
        return 1, 3
    if part.endswith(("Pin", "ReaderBezel")):
        return 1, 5
    return 1, 4


batches = [([], [], [], []) for _ in range(3)]


def add(asset, node, side):
    part = node["name"].split("_")[-1]
    group, tile = surface(part, side)
    pos, norm, uv, indices = batches[group]
    prim, = asset.doc["meshes"][node["mesh"]]["primitives"]
    attr = prim["attributes"]
    offset = len(pos)
    # Reverse the end cabinet as in the source. The stock plate, camera
    # envelopes and aisle centres at +/-0.41 m stay in their original places.
    reverse = -1 if side == 1 else 1
    positions = asset.attribute(attr["POSITION"], "3f")
    for x, y, z in positions:
        if asset is not base:
            x = side * .82 + reverse * (x - (.725 if side == 0 else 0)) * 1.10
            y = .006 + y * .907
            z = -.95 + reverse * z * (1.3 / 1.616)
        pos.append((x, y, z))
    for x, y, z in asset.attribute(attr["NORMAL"], "3f"):
        if asset is not base:
            x, y, z = reverse * x / 1.10, y / .907, reverse * z * 1.616 / 1.3
            length = (x*x + y*y + z*z) ** .5
            x, y, z = x / length, y / length, z / length
        norm.append((x, y, z))
    for (u, v), (x, y, _) in zip(asset.attribute(attr["TEXCOORD_0"], "2f"), positions, strict=True):
        if tile == "display":
            uv.append((u * 680 / 1024, v * 272 / 512))
        elif tile == "nose":
            uv.append(((964 + 625 * (x - (.725 if not side else 0))) / 1024, (490 - (y - .058) * 594) / 512))
        elif tile == "contactless":
            uv.append(((226 + u * 800) / 1024, (2 + v * 268) / 512))
        elif tile == "ic":
            uv.append(((680 + u * 680) / 1024, v * 272 / 512))
        else:
            uv.append(((tile * 100 + 50) / 1024, 412 / 512))
    indices.extend((offset + i,) for i, in asset.attribute(prim["indices"], "H"))


for node in kit.doc["nodes"]:
    if "Flap" in node["name"]:
        continue
    for prefix, side in [("AGE_", -1), ("AGC_", 0), ("RPT_End_AGE_", 1)]:
        if node["name"].startswith(prefix):
            add(kit, node, side)
add(base, next(n for n in base.doc["nodes"] if n["name"] == "VIS_floor"), 0)

binary = bytearray()
views, accessors, meshes, materials, nodes = [], [], [], [], []


def buffer(payload):
    views.append({"buffer": 0, "byteOffset": len(binary), "byteLength": len(payload)})
    binary.extend(payload)
    binary.extend(bytes(-len(binary) % 4))
    return len(views) - 1


def attribute(values, fmt, kind, bounds=False):
    pack = struct.Struct("<" + fmt).pack
    view = buffer(b"".join(pack(*row) for row in values))
    entry = {"bufferView": view, "count": len(values), "type": kind,
             "componentType": 5123 if fmt == "H" else 5126}
    if bounds:
        for key, op in [("min", min), ("max", max)]:
            entry[key] = [op(axis) for axis in zip(*values)]
    accessors.append(entry)
    return len(accessors) - 1


for i, name in enumerate(["gteki_gate_body", "gteki_gate_accent", "gteki_gate_display"]):
    pos, norm, uv, indices = batches[i]
    attrs = {"POSITION": attribute(pos, "3f", "VEC3", True),
             "NORMAL": attribute(norm, "3f", "VEC3"), "TEXCOORD_0": attribute(uv, "2f", "VEC2")}
    meshes.append({"primitives": [{"attributes": attrs, "indices": attribute(indices, "H", "SCALAR"), "material": i}]})
    nodes.append({"name": "VIS_" + name, "mesh": i})
    mat = {"name": name, "pbrMetallicRoughness": {"baseColorTexture": {"index": 0},
           "metallicFactor": .65 if i == 0 else 0, "roughnessFactor": .42 if i == 0 else .72}}
    if i == 2:
        mat.update(emissiveTexture={"index": 0}, emissiveFactor=[.85, .85, .85])
    materials.append(mat)
    print(name, len(indices) // 3, "triangles")
png = io.BytesIO()
atlas.save(png, format="PNG")
image = buffer(png.getvalue())
nodes.append({"name": "silver-green", "children": [0, 1, 2],
              "extras": {"family": "gate", "variant": "silver-green", "placement": "linear",
                         "aisleCenters": [-.41, .41], "visualOnly": True}})
gltf = {"asset": {"version": "2.0", "generator": "GTEki import_station_gate.py",
                  "copyright": "GTEki contributors CC BY 4.0. Adapted from Free Game 3D Assets CC0 1.0.",
                  "extras": {"source": source["page"], "sha256": source["sha256"]}},
        "scene": 0, "scenes": [{"nodes": [3]}], "nodes": nodes, "meshes": meshes,
        "materials": materials, "textures": [{"source": 0}], "images": [{"mimeType": "image/png", "bufferView": image}],
        "accessors": accessors, "bufferViews": views, "buffers": [{"byteLength": len(binary)}]}
header = json.dumps(gltf, separators=(",", ":")).encode()
header += b" " * (-len(header) % 4)
out = struct.pack("<4sIII4s", b"glTF", 2, 28 + len(header) + len(binary), len(header), b"JSON")
out += header + struct.pack("<I4s", len(binary), b"BIN\0") + binary
(dest / "silver-green.glb").write_bytes(out)
print(len(out), hashlib.sha256(out).hexdigest())
