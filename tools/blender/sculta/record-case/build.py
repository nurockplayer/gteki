"""PAL K3 record case: a shallow lit case beside the narrow door.

Sculta evaluates the frame and fixings (frame.sculta). Blender adds the lit
cells, original geometric sleeves and one half-exposed record, checks the
fit, and writes a full and a mobile GLB with measurements. Metres. Blender
Z-up with the back on y=0 and the front toward -y (glTF +Z).

  blender -b --factory-startup --python-exit-code 1 -P build.py
  OUT=<dir>   output directory (default <repo>/.qa/pal-k3-case)
  RENDER=1    also write the eight Cycles CPU previews (RENDER=draft: small and coarse)
"""
import hashlib
import json
import math
import os
import subprocess
import sys
from pathlib import Path

import bmesh
import bpy
from mathutils import Matrix, Vector

HERE = Path(__file__).resolve().parent
OUT = Path(os.environ.get("OUT") or HERE.parents[3] / ".qa" / "pal-k3-case")
RENDER = os.environ.get("RENDER", "")

# Frame constants, the same as frame.sculta.
W, H, D, BACK = 1.0, 0.885, 0.11, 0.012
ZA, ZB, ZC, ZD = 0.03, 0.43, 0.455, 0.855
CELLS = {"hero": (-0.47, 0.07, ZC, ZD), "top": (0.10, 0.47, ZC, ZD),
         "low": (-0.47, -0.10, ZA, ZB), "pair": (-0.07, 0.47, ZA, ZB)}
MOUNT = 0.85  # origin above the finished floor

SLEEVE, DISC_R, LABEL_R = 0.315, 0.15, 0.05
SLEEVE_T, DISC_T = 0.0065, 0.0025
Y0 = -0.030  # back of the first sleeve layer

# Low-saturation paper tones, all below PAL red (0xc92135); no K2 orange.
PALETTE = {
    "paper_cream": (0xd9d0bd, 0.85), "paper_blue": (0x6f8796, 0.85), "paper_sage": (0x8a9a82, 0.85),
    "paper_plum": (0x7a6672, 0.85), "paper_ochre": (0xb9a47a, 0.85), "ink": (0x2b2b30, 0.8),
    "vinyl": (0x08080a, 0.28), "label_teal": (0x3d7f82, 0.6),
}


def srgb(hex_):
    def lin(c):
        c /= 255
        return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
    return (lin(hex_ >> 16 & 255), lin(hex_ >> 8 & 255), lin(hex_ & 255), 1.0)


def material(name, hex_, rough, glow=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    p = m.node_tree.nodes["Principled BSDF"]
    p.inputs["Base Color"].default_value = srgb(hex_)
    p.inputs["Roughness"].default_value = rough
    if glow:
        p.inputs["Emission Color"].default_value = srgb(hex_)
        p.inputs["Emission Strength"].default_value = glow
    return m


class Goods:
    """Everything Blender adds, in one mesh, with a box per part for the checks."""

    def __init__(self, mobile):
        self.mobile = mobile
        self.bm = bmesh.new()
        self.mats = []
        self.parts = []  # name, lo, hi, cell, kind

    def slot(self, name):
        if name not in self.mats:
            self.mats.append(name)
        return self.mats.index(name)

    def face(self, pts, want, mat, smooth=False):
        vs = [self.bm.verts.new(p) for p in pts]
        f = self.bm.faces.new(vs)
        f.normal_update()
        if f.normal.dot(want) < 0:
            f.normal_flip()
        f.material_index = self.slot(mat)
        f.smooth = smooth
        return f

    def prism(self, name, outline, y_back, y_front, mat, cell, kind):
        """A convex outline in (x, z), extruded from y_back to y_front (front is smaller)."""
        front = [Vector((x, y_front, z)) for x, z in outline]
        rear = [Vector((x, y_back, z)) for x, z in outline]
        mid = sum(front, Vector()) / len(front)
        self.face(front, Vector((0, -1, 0)), mat)
        self.face(rear, Vector((0, 1, 0)), mat)
        for i in range(len(outline)):
            j = (i + 1) % len(outline)
            side = [front[i], front[j], rear[j], rear[i]]
            self.face(side, (front[i] + front[j]) / 2 - mid, mat)
        xs, zs = [p[0] for p in outline], [p[1] for p in outline]
        self.parts.append((name, (min(xs), y_front, min(zs)), (max(xs), y_back, max(zs)), cell, kind))

    def box(self, name, x0, x1, y_back, y_front, z0, z1, mat, cell, kind):
        self.prism(name, [(x0, z0), (x1, z0), (x1, z1), (x0, z1)], y_back, y_front, mat, cell, kind)

    def arc(self, cx, cz, r, a0=0.0, a1=360.0, seg=None):
        seg = seg or (12 if self.mobile else 32)
        n = max(3, round(seg * (a1 - a0) / 360))
        last = n if a1 - a0 < 360 else n - 1
        return [(cx + r * math.cos(math.radians(a0 + (a1 - a0) * i / n)),
                 cz + r * math.sin(math.radians(a0 + (a1 - a0) * i / n))) for i in range(last + 1)]


def sleeve(g, name, cell, cx, z0, y_back, paper, open_right=False):
    """A 315 mm sleeve standing on the cell floor. Returns its front y."""
    x0, x1, z1, y_front = cx - SLEEVE / 2, cx + SLEEVE / 2, z0 + SLEEVE, y_back - SLEEVE_T
    if open_right and not g.mobile:
        # Two boards and three spine strips leave a pocket open toward +x.
        g.box(name + " back", x0, x1, y_back, y_back - 0.0015, z0, z1, paper, cell, "sleeve")
        g.box(name + " front", x0, x1, y_front + 0.0015, y_front, z0, z1, paper, cell, "sleeve")
        ya, yb = y_back - 0.0015, y_front + 0.0015
        g.box(name + " floor", x0, x1, ya, yb, z0, z0 + 0.004, paper, cell, "sleeve")
        g.box(name + " roof", x0, x1, ya, yb, z1 - 0.004, z1, paper, cell, "sleeve")
        g.box(name + " spine", x0, x0 + 0.004, ya, yb, z0 + 0.004, z1 - 0.004, paper, cell, "sleeve")
    else:
        g.box(name, x0, x1, y_back, y_front, z0, z1, paper, cell, "sleeve")
    return y_front


def record(g, cell, cx, cz, y_back):
    """A 300 mm record on edge, centred at (cx, cz); +x of cx is outside the sleeve."""
    yf = y_back - DISC_T
    if g.mobile:
        # The half inside the solid sleeve is left out; the cut sits on the sleeve edge.
        g.prism("record", g.arc(cx, cz, DISC_R, -90, 90, 28), y_back, yf, "vinyl", cell, "record")
        g.prism("label", g.arc(cx, cz, LABEL_R, -90, 90, 20), yf, yf - 0.001, "label_teal", cell, "label")
        g.prism("label eye", g.arc(cx, cz, 0.018, -90, 90, 12), yf - 0.001, yf - 0.002, "paper_cream", cell, "label")
        return
    seg, want = 64, Vector((0, -1, 0))
    ring = [(math.cos(2 * math.pi * i / seg), math.sin(2 * math.pi * i / seg)) for i in range(seg + 1)]

    def at(r, h, i):
        return Vector((cx + r * ring[i][0], yf - h, cz + r * ring[i][1]))

    # Front: dead wax, 14 groove bands cut 0.4 mm into the face, outer bead.
    radii = [(LABEL_R, 0.0), (0.057, 0.0)]
    for k in range(14):
        r = 0.057 + (0.146 - 0.057) * k / 14
        radii += [(r + 0.0032, -0.0004), (r + 0.0064, 0.0)]
    radii.append((DISC_R, 0.0))
    for (r0, h0), (r1, h1) in zip(radii, radii[1:]):
        for i in range(seg):
            g.face([at(r0, h0, i), at(r1, h1, i), at(r1, h1, i + 1), at(r0, h0, i + 1)], want, "vinyl", smooth=True)
    g.face([at(LABEL_R, 0, i) for i in range(seg)], want, "vinyl")
    g.face([at(DISC_R, -DISC_T, i) for i in range(seg)], -want, "vinyl")
    for i in range(seg):
        rim = [at(DISC_R, 0, i), at(DISC_R, 0, i + 1), at(DISC_R, -DISC_T, i + 1), at(DISC_R, -DISC_T, i)]
        g.face(rim, Vector((ring[i][0], 0, ring[i][1])), "vinyl", smooth=True)
    g.parts.append(("record", (cx - DISC_R, yf, cz - DISC_R), (cx + DISC_R, y_back, cz + DISC_R), cell, "record"))
    g.prism("label", g.arc(cx, cz, LABEL_R, seg=48), yf, yf - 0.0003, "label_teal", cell, "label")
    g.prism("label eye", g.arc(cx, cz, 0.018, seg=24), yf - 0.0003, yf - 0.0004, "paper_cream", cell, "label")
    g.prism("spindle", g.arc(cx, cz, 0.0036, seg=12), yf - 0.0004, yf - 0.0005, "ink", cell, "label")


def stock(g):
    """Sleeves spaced like gallery-stock's `spread` (even centres on the shelf length);
    the record stands on edge facing the shopper like lower-wares' `wheel`."""
    lift = 0.001 if g.mobile else 0.0005  # prints stand proud of the paper

    def printed(name, cell, outline, y, ink):
        g.prism(name, outline, y, y - lift, ink, cell, "print")

    # Hero cell: sleeve at the left, the record half out of its open right edge.
    x0, x1, z0, _ = CELLS["hero"]
    cx = x0 + 0.03 + SLEEVE / 2
    y = sleeve(g, "hero sleeve", "hero", cx, z0, Y0, "paper_cream", open_right=True)
    pocket_back = Y0 - 0.0015 - 0.0005
    record(g, "hero", cx + SLEEVE / 2, z0 + 0.004 + DISC_R, pocket_back)
    sx, sz = cx - SLEEVE / 2, z0
    printed("hero triangle", "hero", [(sx + 0.03, sz + 0.03), (sx + 0.2, sz + 0.03), (sx + 0.03, sz + 0.2)], y, "paper_blue")
    printed("hero dot", "hero", g.arc(sx + 0.215, sz + 0.235, 0.045), y, "paper_ochre")

    # Top right: stepped bars.
    x0, x1, z0, _ = CELLS["top"]
    cx = (x0 + x1) / 2
    y = sleeve(g, "bars sleeve", "top", cx, z0, Y0, "paper_blue")
    sx = cx - SLEEVE / 2
    for i in range(2 if g.mobile else 4):
        step = 0.11 if g.mobile else 0.06
        printed(f"bar {i}", "top", [(sx + 0.035, z0 + 0.04 + i * step), (sx + 0.28 - i * 0.055, z0 + 0.04 + i * step),
                                    (sx + 0.28 - i * 0.055, z0 + 0.075 + i * step), (sx + 0.035, z0 + 0.075 + i * step)], y, "paper_cream")

    # Lower left: a grid of squares, one picked out.
    x0, x1, z0, _ = CELLS["low"]
    cx = (x0 + x1) / 2
    y = sleeve(g, "grid sleeve", "low", cx, z0, Y0, "paper_sage")
    sx, n = cx - SLEEVE / 2, 2 if g.mobile else 3
    pitch = (SLEEVE - 0.07) / n
    for i in range(n * n):
        u, v = sx + 0.035 + (i % n) * pitch, z0 + 0.035 + (i // n) * pitch
        printed(f"square {i}", "low", [(u + 0.01, v + 0.01), (u + pitch - 0.01, v + 0.01), (u + pitch - 0.01, v + pitch - 0.01), (u + 0.01, v + pitch - 0.01)],
                y, "paper_cream" if i == n + 1 or (g.mobile and i == 0) else "ink")

    # Lower right: two sleeves overlapping, the front one 1.5 mm clear of the rear prints.
    x0, x1, z0, _ = CELLS["pair"]
    cx = x0 + 0.03 + SLEEVE / 2
    y = sleeve(g, "sun sleeve", "pair", cx, z0, Y0, "paper_plum")
    printed("sun", "pair", g.arc(cx - 0.04, z0 + 0.06, 0.1, 0, 180), y, "paper_ochre")
    cx += 0.165
    y = sleeve(g, "wedge sleeve", "pair", cx, z0, y - 0.0015, "paper_ochre")
    sx = cx - SLEEVE / 2
    printed("wedge", "pair", [(sx + 0.04, z0 + 0.04), (sx + 0.275, z0 + 0.04), (sx + 0.275, z0 + 0.275)], y, "ink")
    printed("wedge dot", "pair", g.arc(sx + 0.095, z0 + 0.22, 0.04), y, "paper_plum")

    # Lit cells: a glowing rear panel and, like gallery-stock's `board`, a lamp
    # 22 x 12 mm that stops 30 mm short of each end, tucked under the cell's ceiling.
    for cell, (x0, x1, z0, z1) in CELLS.items():
        g.box(cell + " glow", x0 + 0.01, x1 - 0.01, -BACK, -BACK - 0.002, z0 + 0.01, z1 - 0.01, "glow", cell, "light")
        g.box(cell + " lamp", x0 + 0.03, x1 - 0.03, -0.083, -0.105, z1 - 0.012, z1, "glow", cell, "light")


def frame(tier):
    """Evaluates frame.sculta and brings its parts in at identity."""
    text = (HERE / "frame.sculta").read_text()
    if tier == "mobile":
        text = text.split("# --- full only ---")[0]
    glb = OUT / f"frame-{tier}.glb"
    subprocess.run(["sculta", "eval", "--strict", "--scene", "--out", str(glb)], input=text, text=True, check=True, stdout=subprocess.DEVNULL)
    bpy.ops.import_scene.gltf(filepath=str(glb))
    glb.unlink()
    parts = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    for o in parts:
        o.data.transform(o.matrix_world)
    for o in list(bpy.context.scene.objects):
        if o.type != "MESH":
            bpy.data.objects.remove(o)
    for o in parts:
        o.parent = None
        o.matrix_world = Matrix.Identity(4)
    return parts


def bounds(o):
    xs = [o.matrix_world @ v.co for v in o.data.vertices]
    return tuple(min(p[i] for p in xs) for i in range(3)), tuple(max(p[i] for p in xs) for i in range(3))


def check(g, shell, tier):
    """No part through another, none hanging in the air, sizes as briefed."""
    eps, errors = 1e-4, []
    lo, hi = bounds(shell["carcass"])
    if max(abs(a - b) for a, b in zip(lo + hi, (-W / 2, -D, 0, W / 2, 0, H))) > eps:
        errors.append(f"carcass bounds {lo} {hi}")
    solid = [(n, lo, hi, c, k) for n, lo, hi, c, k in g.parts]
    for name, lo, hi, cell, kind in solid:
        x0, x1, z0, z1 = CELLS[cell]
        if lo[0] < x0 - eps or hi[0] > x1 + eps or lo[2] < z0 - eps or hi[2] > z1 + eps or hi[1] > -BACK + eps or lo[1] < -D - eps:
            errors.append(f"{name} leaves cell {cell}")
        if lo[1] < -0.046 - eps and hi[1] > -0.050 + eps and lo[2] < z0 + 0.012:
            errors.append(f"{name} runs through the retaining rail")

    def overlap(a, b, grow):
        return all(a[1][i] - grow < b[2][i] and b[1][i] - grow < a[2][i] for i in range(3))

    for i, a in enumerate(solid):
        for b in solid[i + 1:]:
            if a[4] == b[4] == "print" or (a[4] == "label" and b[4] in ("record", "label")) or (b[4] == "label" and a[4] == "record"):
                continue  # prints on one sheet are laid out apart by eye; the label stack shares its disc
            if overlap(a, b, -eps):
                errors.append(f"{a[0]} passes through {b[0]}")
    # Standing: every part touches the cell (floor, back or ceiling) or another part that does.
    held = set()
    for n, lo, hi, cell, _ in solid:
        _, _, z0, z1 = CELLS[cell]
        if abs(lo[2] - z0) < eps or abs(hi[1] + BACK) < eps or abs(hi[2] - z1) < eps:
            held.add(n)
    grew = True
    while grew:
        grew = False
        for a in solid:
            if a[0] not in held and any(b[0] in held and overlap(a, b, eps) for b in solid):
                held.add(a[0])
                grew = True
    errors += [f"{n} hangs in the air" for n, *_ in solid if n not in held]

    by = {n: (lo, hi) for n, lo, hi, _, _ in solid}
    rec, label = by["record"], by["label"]
    edge = by["hero sleeve front" if tier == "full" else "hero sleeve"][1][0]
    out = rec[1][0] - edge
    measures = {
        "record_diameter_m": round(rec[1][2] - rec[0][2], 4), "sleeve_side_m": SLEEVE,
        "label_diameter_m": round(label[1][2] - label[0][2], 4), "record_exposed_m": round(out, 4),
        "record_exposed_share": round(out / (2 * DISC_R), 3),
    }
    if abs(measures["record_diameter_m"] - 0.30) > eps or abs(measures["label_diameter_m"] - 0.10) > eps or abs(out - DISC_R) > eps:
        errors.append(f"record sizes {measures}")
    if errors:
        raise SystemExit("record case check failed:\n  " + "\n  ".join(errors))
    return measures


def build(tier):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    shell = {o.name.split(".")[0]: o for o in frame(tier)}
    g = Goods(tier == "mobile")
    stock(g)
    measures = check(g, shell, tier)

    me = bpy.data.meshes.new("goods")
    g.bm.to_mesh(me)
    g.bm.free()
    for name in g.mats:
        me.materials.append(material(name, *PALETTE[name]) if name in PALETTE else material("glow", 0xffe9c4, 0.5, 1.0))
    goods = bpy.data.objects.new("goods", me)
    bpy.context.scene.collection.objects.link(goods)
    if tier == "mobile":  # fixings take the frame's paint: one material fewer
        paint = shell["carcass"].data.materials[0]
        for o in shell.values():
            o.data.materials[0] = paint
    bpy.ops.object.select_all(action="DESELECT")
    for o in [goods, *shell.values()]:
        o.select_set(True)
    bpy.context.view_layer.objects.active = shell["carcass"]
    bpy.ops.object.join()
    case = bpy.context.view_layer.objects.active
    case.name = case.data.name = "pal_record_case"
    for i in reversed(range(len(case.material_slots))):  # merge the imported duplicates by name
        base = case.material_slots[i].material.name.split(".")[0]
        if case.material_slots[i].material.name != base:
            case.material_slots[i].material = bpy.data.materials[base]
    bpy.ops.object.material_slot_remove_unused()
    case.data.materials.update()

    glb = OUT / f"pal-record-case-{tier}.glb"
    bpy.ops.export_scene.gltf(filepath=str(glb), export_format="GLB", use_selection=True, export_yup=True,
                              export_cameras=False, export_lights=False, export_animations=False)
    case.data.calc_loop_triangles()
    lo, hi = bounds(case)
    data = glb.read_bytes()
    report = {
        "glb": glb.name, "bytes": len(data), "sha256": hashlib.sha256(data).hexdigest(),
        "size_m": {"width_x": round(hi[0] - lo[0], 4), "depth": round(hi[1] - lo[1], 4), "height": round(hi[2] - lo[2], 4)},
        "bounds_blender_m": [[round(v, 4) for v in lo], [round(v, 4) for v in hi]],
        "triangles": len(case.data.loop_triangles), "vertices": len(case.data.vertices),
        "materials": sorted({s.material.name for s in case.material_slots}), **measures,
    }
    if RENDER:
        render(case, tier)
    return report


def render(case, tier):
    """Same four cameras for both tiers: 3 m and 0.8 m, straight on and oblique."""
    scene = bpy.context.scene
    case.location.z = MOUNT

    def block(name, centre, size, mat):
        bpy.ops.mesh.primitive_cube_add(size=1, location=centre)
        o = bpy.context.object
        o.name, o.scale = name, size
        o.data.materials.append(mat)
        return o

    wall, floor = material("wall", 0xbdb7aa, 0.9), material("floor", 0x8c8377, 0.8)
    dark, figure = material("door", 0x2a2422, 0.7), material("figure", 0x9a9a9a, 0.8)
    for x0, x1 in ((-4, -1.6), (-0.8, 4)):  # wall with a 0.8 x 2.0 m doorway left of the case
        block("wall", ((x0 + x1) / 2, 0.1, 1.6), (x1 - x0, 0.2, 3.2), wall)
    block("wall over door", (-1.2, 0.1, 2.6), (0.8, 0.2, 1.2), wall)
    block("door recess", (-1.2, 0.5, 1.0), (0.8, 0.05, 2.0), dark)
    for x in (-1.63, -0.77):
        block("jamb", (x, -0.02, 1.0), (0.06, 0.08, 2.0), dark)
    block("head", (-1.2, -0.02, 2.03), (0.92, 0.08, 0.06), dark)
    block("floor", (0, -3, -0.05), (8, 8, 0.1), floor)
    # 1.7 m stand-in for scale, beside the door.
    bpy.ops.mesh.primitive_cylinder_add(radius=0.17, depth=1.48, location=(-2.1, -0.35, 0.74))
    bpy.context.object.data.materials.append(figure)
    bpy.ops.mesh.primitive_uv_sphere_add(radius=0.11, location=(-2.1, -0.35, 1.59))
    bpy.context.object.data.materials.append(figure)

    world = bpy.data.worlds.new("arcade")
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs[0].default_value = (0.8, 0.82, 0.9, 1)
    world.node_tree.nodes["Background"].inputs[1].default_value = 0.22
    scene.world = world
    light = bpy.data.lights.new("skylight", "AREA")
    light.energy, light.size = 140, 3
    lamp = bpy.data.objects.new("skylight", light)
    lamp.location = (0, -2.2, 3.4)
    scene.collection.objects.link(lamp)

    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = 6 if RENDER == "draft" else 16
    scene.cycles.use_denoising = True
    scene.cycles.max_bounces = 4
    scene.render.resolution_x, scene.render.resolution_y = (400, 300) if RENDER == "draft" else (800, 600)
    cam = bpy.data.objects.new("camera", bpy.data.cameras.new("camera"))
    scene.collection.objects.link(cam)
    scene.camera = cam
    hero = Vector((-0.1, -0.05, MOUNT + 0.62))
    shots = {
        "3m-front": ((-0.4, -3.0, 1.5), Vector((-0.4, 0, 1.3)), 35),
        "3m-oblique": ((1.9, -2.32, 1.5), Vector((-0.35, 0, 1.3)), 35),
        "0.8m-front": ((0.0, -0.8, 1.5), Vector((0, 0, MOUNT + 0.45)), 20),
        "0.8m-oblique": ((0.52, -0.66, 1.5), hero, 24),
    }
    for name, (eye, target, lens) in shots.items():
        cam.location, cam.data.lens = eye, lens
        cam.rotation_euler = (target - Vector(eye)).to_track_quat("-Z", "Y").to_euler()
        scene.render.filepath = str(OUT / f"render-{tier}-{name}.png")
        bpy.ops.render.render(write_still=True)


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    report = {
        "units": "metres", "origin": "back face on the wall, bottom centre of the case body (brackets hang 75 mm below)",
        "front": "Blender -Y, glTF +Z", "mount_height_m": MOUNT,
        "tools": {"blender": bpy.app.version_string, "sculta": subprocess.run(["sculta", "--version"], capture_output=True, text=True).stdout.strip()},
        "tiers": {tier: build(tier) for tier in ("full", "mobile")},
    }
    (OUT / "report.json").write_text(json.dumps(report, indent=2) + "\n")
    print(json.dumps(report, indent=2))


main()
