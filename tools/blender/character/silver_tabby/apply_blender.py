"""Restore original Birch colours in the saved Astra IV studio. Only the
Rowan pigment attribute and a separate, removable short coat are added."""

from pathlib import Path

import bpy
import numpy as np

D = Path(__file__).resolve().parent
O = D.parents[1] / "out/silver-tabby"
s = bpy.context.scene
obs = s.objects
body = obs["Rowan"]
assert s.frame_current == 61 and len(body.data.polygons) == 387484


def xyz(m):
    coords = np.empty((len(m.vertices), 3), "f")
    m.vertices.foreach_get("co", coords.ravel())
    return coords


src = np.load(D.parents[3] / "assets/library/source/silver-tabby/astra-iv.npz")
assert np.max(abs(xyz(body.data) * 1000 + [0, 240, 0] - src["v"])) < 0.0002


def shader(m):
    return next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")


def pigment(attr, rgb):
    c = rgb / 255.0
    lin = np.where(c < 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)
    rgba = np.c_[lin, np.ones(len(c), "f")].astype("f")
    attr.data.foreach_set("color", rgba.ravel())


def make():
    # Restore the link to each original Birch map/strand colour, bypassing
    # the neutral wash applied to the clay study.
    seen = set()
    for name in ["Tabby", "Velvet", "Down", "EarSilk", "Blink.L", "Blink.R"]:
        mat = obs[name].active_material
        if mat.name in seen:
            continue
        seen.add(mat.name)
        p = shader(mat)
        color = p.inputs["Base Color"]
        wash = color.links[0].from_node
        assert wash.type == "MIX_RGB"
        mat.node_tree.links.new(wash.inputs[2].links[0].from_socket, color)
        p.inputs["Sheen Weight"].default_value = 0.045
        p.inputs["Roughness"].default_value = 0.94
    pigment(body.data.color_attributes["col_silver"], np.load(O / "color.npy"))
    mat = body.active_material
    mat.name = "Silver undercoat"
    shader(mat).inputs["Sheen Weight"].default_value = 0.055
    m = bpy.data.meshes.new("Short coat | classic silver")
    data = np.load(O / "groom.npz")
    v = (data["v"] - [0, 240, 0]).astype("f") * 0.001
    f = data["f"].astype("i")
    m.vertices.add(len(v))
    m.vertices.foreach_set("co", v.ravel())
    m.loops.add(f.size)
    m.loops.foreach_set("vertex_index", f.ravel())
    m.polygons.add(len(f))
    m.polygons.foreach_set("loop_start", np.arange(0, f.size, 3, dtype="i"))
    m.update(calc_edges=True)
    m.polygons.foreach_set("use_smooth", np.ones(len(f), bool))
    pigment(m.color_attributes.new(name="col_silver", type="FLOAT_COLOR", domain="POINT"), data["c"])
    m.normals_split_custom_set_from_vertices(data["n"].tolist())
    m.update()
    guard = mat.copy()
    guard.name = "Silver guard hairs"
    shader(guard).inputs["Roughness"].default_value = 0.94
    m.materials.append(guard)
    coat = bpy.data.objects.new("Mantle", m)
    body.users_collection[0].objects.link(coat)
    coat.visible_shadow = False
    coat["Root count"] = len(v) // 5
    bpy.context.view_layer.update()
    print("restored", seen, "Astra IV", len(v) // 5, "tufts", flush=True)
    for sp in [a.spaces.active for a in bpy.context.screen.areas if a.type == "VIEW_3D"]:
        sp.shading.color_type = "TEXTURE"
    s.render.filepath = "//Silver-Three.png"
    s.render.use_persistent_data = False
    s.cycles.samples = 8
    bpy.ops.wm.save_as_mainfile(filepath=str(O / "Astra-IV-Silver.blend"), copy=True, compress=True)


if __name__ == "__main__":
    if "Mantle" in obs or Path(bpy.data.filepath).resolve() == (O / "Astra-IV-Silver.blend").resolve():
        raise ValueError("Open the neutral Astra IV master first")
    make()
